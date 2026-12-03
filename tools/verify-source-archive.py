"""Verify a Git source archive and optionally write its file manifest."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import stat
import subprocess
import tarfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
REQUIRED = {
    'LICENSE', 'README.md', 'docs/SOURCE-ARCHIVE.md',
    'package.json', 'package-lock.json', 'Cargo.toml', 'Cargo.lock', 'Dockerfile',
    'bitbuddies-backend/Cargo.toml', 'bitbuddies-frontend/package.json',
}
PROVENANCE_REPORTS = {'docs/PROVENIENCIA.md', 'docs/HABBLAUD-AVISOS.md'}
APP_NOTICES = {
    'bitbuddies-frontend/public/BITBUDDIES-LICENSE.txt',
    'circuit/scene/assets/BITBUDDIES-LICENSE.txt',
}
LEGACY_PUBLIC_NOTICE = 'bitbuddies-frontend/public/HABBLAUD-LICENSE.txt'
HISTORICAL_COPYRIGHT = 'Copyright (c) 2026 M\u00e1rcio Junior'.encode()
NOTICE = re.compile(r'(?:^|[-_.])(?:licen[csç][ea]s?|notices?|ofl|copying|copyright)(?:$|[-_.])', re.I)
LOCAL_DIRS = {'.git', '.runtime', 'node_modules', 'target', 'dist', '__pycache__'}


def git(*args, data=None):
    return subprocess.check_output(['git', '-C', str(ROOT), *args], input=data)


def notice(name):
    text_suffixes = {'', '.txt', '.md', '.rst', '.html', '.json'}
    return Path(name).suffix.lower() in text_suffixes and any(NOTICE.search(part) for part in name.split('/'))


def source_paths(ref):
    tree = {}
    for row in git('ls-tree', '-rz', ref).split(b'\0')[:-1]:
        info, path = row.split(b'\t', 1)
        mode, kind, oid = info.decode().split()
        if kind != 'blob' or mode not in {'100644', '100755', '120000'}:
            raise ValueError(f'Unsupported entry in the source tree: {path!r}')
        tree[path.decode()] = (mode, oid)
    paths = {name: {name, *parent_dirs(name)} for name in tree}
    queries = sorted(set().union(*paths.values()))
    records = git('check-attr', f'--source={ref}', '-z', '--stdin', 'export-ignore',
                  data=b''.join(name.encode() + b'\0' for name in queries)).decode().split('\0')[:-1]
    ignored = {name for name, flag in zip(records[::3], records[2::3]) if flag == 'set'}
    excluded = {name for name, ancestry in paths.items() if not ignored.isdisjoint(ancestry)}
    forbidden = {name for name in tree.keys() - excluded
                 if LOCAL_DIRS.intersection(name.split('/')) or name.split('/')[-1] == '.env'}
    if forbidden:
        raise ValueError(f'Local outputs or configuration in the source tree: {sorted(forbidden)}')
    return tree, excluded


def parent_dirs(name):
    return [name[:i] for i, char in enumerate(name) if char == '/']


def members(path):
    if path.suffix == '.zip':
        with zipfile.ZipFile(path) as archive:
            for entry in archive.infolist():
                if not entry.is_dir():
                    mode = entry.external_attr >> 16
                    yield entry.filename, archive.read(entry), stat.S_ISLNK(mode)
    else:
        with tarfile.open(path, 'r:*') as archive:
            for entry in archive:
                if entry.isdir():
                    continue
                if not (entry.isfile() or entry.issym()):
                    raise ValueError(f'Unexpected tar member type: {entry.name}')
                data = entry.linkname.encode() if entry.issym() else archive.extractfile(entry).read()
                yield entry.name, data, entry.issym()


def inspect(path, prefix, ref, *, legacy_habblaud=False):
    tree, excluded = source_paths(ref)
    kept = tree.keys() - excluded
    expected_notices = {LEGACY_PUBLIC_NOTICE} if legacy_habblaud else APP_NOTICES
    missing_required = (REQUIRED | expected_notices) - kept
    if PROVENANCE_REPORTS.isdisjoint(kept):
        missing_required.add('docs/PROVENIENCIA.md')
    missing_notices = {name for name in excluded if notice(name)}
    if missing_required or missing_notices:
        raise ValueError(f'Required paths excluded or missing: {sorted(missing_required | missing_notices)}')
    if not legacy_habblaud and any(Path(name).name.casefold() == 'habblaud-license.txt' for name in kept):
        raise ValueError('Historical Habblaud notice in the current source archive')
    object_format = git('rev-parse', '--show-object-format').decode().strip()
    files = {}
    application = {}
    for member, data, symlink in members(path):
        if not member.startswith(prefix):
            raise ValueError(f'Path outside archive prefix: {member}')
        name = member[len(prefix):]
        if name in files or name not in kept:
            raise ValueError(f'Unexpected or duplicate archive member: {name}')
        mode, expected = tree[name]
        blob = hashlib.new(object_format, f'blob {len(data)}\0'.encode() + data).hexdigest()
        if expected != blob or symlink != (mode == '120000'):
            raise ValueError(f'Archive member differs from the Git tree: {name}')
        if not legacy_habblaud and notice(name) and HISTORICAL_COPYRIGHT in data:
            raise ValueError(f'Historical Habblaud copyright in a current notice: {name}')
        files[name] = {'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data)}
        if name == 'LICENSE' or name in expected_notices:
            application[name] = data.replace(b'\r\n', b'\n')
    if kept - files.keys():
        raise ValueError(f'Missing archive members: {sorted(kept - files.keys())}')
    root_license = application['LICENSE']
    if any(application[name] != root_license for name in expected_notices):
        raise ValueError('Application licenses differ from the root license')
    if legacy_habblaud and HISTORICAL_COPYRIGHT not in root_license:
        raise ValueError('Legacy archive is missing the historical Habblaud copyright notice')
    if not legacy_habblaud and b'Copyright (c) 2026 BitBuddies contributors' not in root_license:
        raise ValueError('Current source archive is missing the BitBuddies copyright notice')
    with path.open('rb') as stream:
        archive_sha256 = hashlib.file_digest(stream, 'sha256').hexdigest()
    return {
        'tree': git('rev-parse', f'{ref}^{{tree}}').decode().strip(),
        'archive_sha256': archive_sha256,
        'file_count': len(files), 'files': dict(sorted(files.items())),
        'excluded': sorted(excluded), 'notices': sorted(name for name in files if notice(name)),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--prefix', default='bitbuddies/')
    parser.add_argument('--ref', default='HEAD', help='Git commit or tree used to create the archive')
    parser.add_argument('--manifest', type=Path)
    parser.add_argument('--legacy-habblaud', action='store_true', help='Verify an older archive using its historical notice layout')
    args = parser.parse_args()
    try:
        manifest = inspect(args.archive, args.prefix, args.ref, legacy_habblaud=args.legacy_habblaud)
    except (ValueError, OSError, tarfile.TarError, zipfile.BadZipFile, subprocess.CalledProcessError) as error:
        parser.exit(1, f'{error}\n')
    if args.manifest:
        args.manifest.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f"Verified {manifest['file_count']} files, {len(manifest['excluded'])} exclusions and "
          f"{len(manifest['notices'])} notice files. SHA-256 {manifest['archive_sha256']}")


if __name__ == '__main__':
    main()
