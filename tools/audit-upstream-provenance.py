"""Find content to review against the pinned Habblaud tree, including renamed assets."""

import argparse
from collections import Counter, defaultdict
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess


REVISION = "faa1a012b5fbf632c66dc6801c5383e53a542406"
ROOT = Path(__file__).resolve().parents[1]
TEXT = {".ts", ".tsx", ".js", ".mjs", ".rs", ".py", ".json", ".css", ".html",
        ".md", ".yml", ".yaml", ".toml", ".svg", ".ps1", ".sh", ".txt"}


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])


def upstream_tree(root):
    listing = git(root, "ls-tree", "-rz", REVISION)
    with subprocess.Popen(["git", "-C", str(root), "cat-file", "--batch"],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as cat:
        for entry in listing.split(b"\0"):
            if not entry:
                continue
            metadata, name = entry.split(b"\t", 1)
            _, kind, oid = metadata.split()
            if kind != b"blob":
                continue
            cat.stdin.write(oid + b"\n")
            cat.stdin.flush()
            size = int(cat.stdout.readline().split()[-1])
            yield name.decode(), cat.stdout.read(size)
            cat.stdout.read(1)
        cat.stdin.close()


def scan_lines(data):
    try:
        source = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return []
    significant = []
    for number, line in enumerate(source.splitlines(), 1):
        line = line.strip()
        if line.startswith(("//", "*", "#", "import ")):
            continue
        words = re.sub(r"\s+", "", line)
        if len(words) >= 20:
            significant.append((number, words))
    return significant


def fingerprints(lines):
    for i in range(len(lines) - 3):
        yield tuple(line for _, line in lines[i:i + 4]), (lines[i][0], lines[i + 3][0])


def digest(path, data):
    if Path(path).suffix in TEXT or Path(path).name == "LICENSE":
        data = data.replace(b"\r\n", b"\n")
    return hashlib.sha256(data).hexdigest()


def rgba_fingerprint(image_module, name, data):
    if image_module is None or Path(name).suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
        return None
    with image_module.open(io.BytesIO(data)) as original:
        image = original.convert("RGBA")
        return image.size, hashlib.sha256(image.tobytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", type=Path, default=ROOT.parent / "habblaud")
    parser.add_argument("--client-inventory", type=Path)
    parser.add_argument("--compare-pixels", action="store_true", help="Also compare decoded images using Pillow.")
    options = parser.parse_args()
    image_module = None
    if options.compare_pixels:
        from PIL import Image
        image_module = Image
    client_sources = set()
    if options.client_inventory:
        build = json.loads(options.client_inventory.read_text(encoding="utf-8"))
        for modules in build["chunks"].values():
            client_sources.update(module["source"].split("?", 1)[0] for module in modules)

    hashes = defaultdict(list)
    raw_hashes = defaultdict(list)
    pixels = defaultdict(list)
    phrases = defaultdict(list)
    for name, data in upstream_tree(options.upstream):
        hashes[digest(name, data)].append(name)
        raw_hashes[hashlib.sha256(data).hexdigest()].append(name)
        decoded = rgba_fingerprint(image_module, name, data)
        if decoded:
            pixels[decoded].append(name)
        if Path(name).suffix in TEXT and Path(name).name != "package-lock.json":
            for key, _ in fingerprints(scan_lines(data)):
                phrases[key].append(name)

    exact, raw, pixel_matches, candidates, paths = [], [], [], [], []
    tracked = set(git(ROOT, "ls-files", "-z", "--cached").decode().split("\0")) - {""}
    untracked = set(git(ROOT, "ls-files", "-z", "--others", "--exclude-standard").decode().split("\0")) - {""}
    omitted = sorted(name for name in untracked - tracked - client_sources
                     if ".runtime" in Path(name).parts)
    for name in sorted((tracked | untracked) - set(omitted)):
        path = ROOT / name
        if not path.is_file():
            continue
        data = path.read_bytes()
        sha256 = digest(name, data)
        raw_sha256 = hashlib.sha256(data).hexdigest()
        bundled = name in client_sources or name.startswith("bitbuddies-frontend/public/")
        paths.append({"file": name, "sha256": sha256, "raw_sha256": raw_sha256, "client": bundled})
        if sha256 in hashes:
            exact.append({"file": name, "upstream": hashes[sha256]})
        if raw_sha256 in raw_hashes:
            raw.append({"file": name, "upstream": raw_hashes[raw_sha256]})
        decoded = rgba_fingerprint(image_module, name, data)
        if decoded in pixels:
            pixel_matches.append({"file": name, "upstream": pixels[decoded]})
        if path.suffix not in TEXT or path.name == "package-lock.json":
            continue
        matches = defaultdict(set)
        for key, (first, last) in fingerprints(scan_lines(data)):
            for upstream in phrases.get(key, ()):
                matches[upstream].update(range(first, last + 1))
        if matches:
            top = Counter({name: len(lines) for name, lines in matches.items()})
            evidence = []
            for upstream, count in top.most_common(3):
                lines = sorted(matches[upstream])
                spans = []
                for line in lines:
                    if spans and line == spans[-1][1] + 1:
                        spans[-1][1] = line
                    else:
                        spans.append([line, line])
                evidence.append({"upstream": upstream, "covered_lines": count, "spans": spans})
            candidates.append({"file": name, "client": bundled, "evidence": evidence})
    print(json.dumps({"revision": REVISION, "paths": paths, "exact": exact, "exact_raw": raw,
                      "exact_scope": "Text files normalize CRLF to LF in exact; exact_raw compares untouched bytes.",
                      "untracked_runtime_outputs": omitted,
                      "pixel_matches": pixel_matches, "candidates": candidates}, indent=2))


if __name__ == "__main__":
    main()
