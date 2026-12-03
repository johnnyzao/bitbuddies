"""Verify the two release variants in a docker image save archive, layer by layer."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import tarfile


DIST = 'app/bitbuddies-frontend/dist/'
BIN = 'usr/local/bin/bitbuddies-backend'
RUST = DIST + 'THIRD-PARTY-NOTICES/rust/'
GALLERY = DIST + 'identity/'
HISTORICAL_COPYRIGHT = 'Copyright (c) 2026 M\u00e1rcio Junior'.encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_layer(archive, name):
    app = {}
    system_notices = {}
    with tarfile.open(fileobj=archive.extractfile(name), mode='r|*') as layer:
        for item in layer:
            path = item.name.removeprefix('./')
            leaf = PurePosixPath(path).name.casefold()
            require(leaf != 'habblaud-license.txt', f'{name}: historical notice path {path}')
            in_app = path.startswith('app/') or path.startswith('usr/local/bin/')
            if in_app:
                require(not leaf.startswith('.wh.'), f'{name}: application whiteout {path}')
                require(item.isdir() or item.isfile(), f'{name}: unexpected application entry {path}')
            if not item.isfile():
                continue
            data = layer.extractfile(item).read()
            require(HISTORICAL_COPYRIGHT not in data, f'{name}: historical copyright in {path}')
            if in_app:
                require(path not in app, f'{name}: repeated application path {path}')
                app[path] = data
            elif path.startswith('usr/share/doc/') and leaf == 'copyright':
                system_notices[path] = sha(data)
    return app, system_notices


def verify(archive_path, variants, license_bytes, lock_sha):
    report = {}
    cache = {}
    with tarfile.open(archive_path, 'r:*') as archive:
        manifest = json.load(archive.extractfile('manifest.json'))
        for entry in manifest:
            tags = set(entry.get('RepoTags') or []) & variants.keys()
            if not tags:
                continue
            require(tags.isdisjoint(report), f'duplicate manifest entries for {tags}')
            config = archive.extractfile(entry['Config']).read()
            metadata = json.loads(config)
            require(metadata['os'] == 'linux', 'expected a Linux image')
            require(len(entry['Layers']) == len(metadata['rootfs']['diff_ids']), 'layer count mismatch')
            layers, files, system_notices = [], {}, {}
            for name, diff_id in zip(entry['Layers'], metadata['rootfs']['diff_ids']):
                if name not in cache:
                    cache[name] = read_layer(archive, name)
                app, system = cache[name]
                require(files.keys().isdisjoint(app), f'{name}: previous application files overwritten')
                files.update(app)
                system_notices.update(system)
                layers.append({'blob': name, 'diffId': diff_id, 'applicationFiles': len(app),
                               'systemNoticeFiles': len(system)})
            for path in ('app/LICENSE', DIST + 'BITBUDDIES-LICENSE.txt',
                         DIST + 'circuit/assets/BITBUDDIES-LICENSE.txt'):
                require(files[path] == license_bytes, f'wrong application license: {path}')
            require(license_bytes in files[BIN], 'application license not embedded in Linux executable')
            for path in ('circuit/assets/jersey15-OFL.txt', 'circuit/assets/pixelifysans-OFL.txt',
                         'assets/brand/fonts/jersey15-OFL.txt', 'assets/brand/fonts/pixelifysans-OFL.txt',
                         *(f'THIRD-PARTY-NOTICES/{name}' for name in (
                             'antigravity-brand.txt', 'usage-provider-marks.txt',
                             'pixelify-sans-fontsource-OFL.txt', 'xterm-MIT.txt', 'xterm-addon-fit-MIT.txt',
                             'vscode-microsoft-MIT.txt', 'xterm-embedded-sources.txt',
                             'vite-runtime-MIT.txt', 'rolldown-runtime-MIT.txt'))):
                require(files[DIST + path].strip(), f'empty third-party notice: {path}')
            index = json.loads(files[RUST + 'INDEX.json'])
            require(index['binarySha256'] == sha(files[BIN]), 'Rust index belongs to another executable')
            require(index['lockSha256'] == lock_sha, 'Rust index belongs to another Cargo.lock')
            indexed = {RUST + 'INDEX.json'}
            for package in index['notices']:
                for notice in package['noticeFiles']:
                    path = RUST + f'{package["name"]}-{package["version"]}/' + notice['file']
                    require(sha(files[path]) == notice['sha256'], f'Rust notice differs from index: {path}')
                    indexed.add(path)
            require(len(indexed) > 1, 'no Rust notices indexed')
            require(indexed == {p for p in files if p.startswith(RUST)}, 'unexpected Rust notice payload')
            for package in ('ca-certificates', 'libssl3', 'curl'):
                require(f'usr/share/doc/{package}/copyright' in system_notices, f'missing Debian notice: {package}')
            for tag in tags:
                with_gallery = variants[tag]
                require((GALLERY + 'index.html' in files) == with_gallery, f'wrong gallery payload: {tag}')
                if with_gallery:
                    for path in ('assets/brand/fonts/jersey15-OFL.txt', 'assets/brand/fonts/pixelifysans-OFL.txt',
                                 'landing/axial/vendor/LICENSE', 'landing/axial/ferramentas-logos/SIMPLE-ICONS-LICENSE.md'):
                        require(files[GALLERY + path].strip(), f'empty gallery notice: {path}')
                report[tag] = {'imageId': 'sha256:' + sha(config), 'architecture': metadata['architecture'],
                               'layers': layers, 'files': {p: sha(b) for p, b in sorted(files.items())},
                               'systemNotices': system_notices, 'rustPackages': len(index['notices']),
                               'rustNoticeFiles': len(indexed) - 1}
    require(report.keys() == variants.keys(), 'missing release variant')
    runtime, gallery = (report[tag] for tag in variants)
    require(runtime['layers'] == gallery['layers'][:-1], 'variants do not share identical runtime layers')
    require(all(gallery['files'].get(p) == h for p, h in runtime['files'].items()), 'gallery modifies runtime')
    require(all(p.startswith(GALLERY) for p in gallery['files'].keys() - runtime['files'].keys()),
            'gallery adds unexpected files')
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--runtime', required=True)
    parser.add_argument('--with-gallery', required=True)
    parser.add_argument('--manifest', required=True, type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    variants = {args.runtime: False, args.with_gallery: True}
    require(len(variants) == 2, 'expected distinct tags for the two variants')
    try:
        result = verify(args.archive, variants, (root / 'LICENSE').read_bytes(), sha((root / 'Cargo.lock').read_bytes()))
    except (ValueError, KeyError, OSError, tarfile.TarError) as error:
        parser.exit(1, f'{error}\n')
    args.manifest.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    for tag, variant in result.items():
        print(f'{tag}: {len(variant["layers"])} layers, {len(variant["files"])} application files, '
              f'{len(variant["systemNotices"])} system notices')


if __name__ == '__main__':
    main()
