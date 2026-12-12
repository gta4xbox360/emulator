#!/usr/bin/env python3
"""Builds the website (site/) from an upstream GTA IV on the Web release.

The release (github.com/itzzace/gta4-web/releases) is the built game page:
the engine (gta4.wasm), its scripts, the WGSL shaders, the hub's art and
fonts. No game files are in it, and none go on the website: each player picks
their own disc image and Title Update 8 in the browser.

This takes that release and makes it a static website:
  - the page's files at the top, the hub's art and fonts in app0/, the RPF
    key at iso/aes_key (where the engine asks for them)
  - hosted/sw.js and hosted/hosted.js added, and the engine's script tags
    taken out of the page (hosted.js loads them once the files are picked)
  - files over 20 MiB split into parts (Cloudflare Pages takes 25 MiB a file,
    GitHub warns over 50 MB), put back together by the service worker
  - files.json, the list the "Save the site for offline" button fetches

Usage:
  python3 build.py                      downloads the release named in RELEASE
  python3 build.py path/to/gta4-web-v0.1.1.zip
"""

import hashlib
import json
import os
import shutil
import sys
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
RELEASE = "v0.1.1"
URL = f"https://github.com/itzzace/gta4-web/releases/download/{RELEASE}/gta4-web-{RELEASE}.zip"
SITE = os.path.join(HERE, "site")
WORK = os.path.join(HERE, ".release")
PART = 20 * 2**20
ENGINE_TAGS = ['<script src="gta4.js"></script>', '<script src="gameinput.js"></script>',
               '<script src="demo.js"></script>']


def main():
    zip_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(WORK, f"gta4-web-{RELEASE}.zip")
    if not os.path.isfile(zip_path):
        os.makedirs(WORK, exist_ok=True)
        print(f"downloading {URL}")
        urllib.request.urlretrieve(URL, zip_path)
    unpacked = os.path.join(WORK, "unpacked")
    shutil.rmtree(unpacked, ignore_errors=True)
    with zipfile.ZipFile(zip_path) as z:
        z.extractall(unpacked)
    tops = [d for d in os.listdir(unpacked) if os.path.isdir(os.path.join(unpacked, d))]
    if len(tops) != 1:
        sys.exit("unexpected release layout: " + ", ".join(tops))
    release = os.path.join(unpacked, tops[0])
    link = os.path.join(release, "web", "build", "link")
    if not os.path.isfile(os.path.join(link, "gta4.wasm")):
        sys.exit("no web/build/link/gta4.wasm in the release")

    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(link, SITE)
    shutil.copytree(os.path.join(release, "ps5", "package", "hub"), os.path.join(SITE, "app0", "hub"))
    shutil.copytree(os.path.join(release, "ps5", "assets", "fonts"), os.path.join(SITE, "app0", "fonts"))
    os.makedirs(os.path.join(SITE, "iso"))
    shutil.copy(os.path.join(release, "LibertyRecompLib", "aes_key.bin"), os.path.join(SITE, "iso", "aes_key"))
    shutil.copy(os.path.join(release, "LICENSE.txt"), os.path.join(SITE, "LICENSE.txt"))

    # The page: hosted.js first, the engine's script tags out.
    page_path = os.path.join(SITE, "index.html")
    page = open(page_path, encoding="utf-8").read()
    for tag in ENGINE_TAGS:
        if tag not in page:
            sys.exit(f"index.html has no {tag}: the release changed, check hosted.js's ENGINE list")
        page = page.replace(tag, "")
    head = "<head>"
    if head not in page:
        sys.exit("index.html has no <head>")
    page = page.replace(head, head + '\n<script src="hosted.js"></script>', 1)
    open(page_path, "w", encoding="utf-8").write(page)

    # Big files in parts.
    split = {}
    types = {".wasm": "application/wasm", ".js": "text/javascript", ".json": "application/json"}
    for folder, _, names in os.walk(SITE):
        for name in names:
            full = os.path.join(folder, name)
            size = os.path.getsize(full)
            if size <= PART:
                continue
            rel = os.path.relpath(full, SITE).replace(os.sep, "/")
            parts = []
            with open(full, "rb") as f:
                for i in range(0, size, PART):
                    part = f"{rel}.part{i // PART:03d}"
                    with open(os.path.join(SITE, part), "wb") as out:
                        out.write(f.read(PART))
                    parts.append(part)
            os.remove(full)
            split[rel] = {"parts": parts, "size": size,
                          "type": types.get(os.path.splitext(name)[1], "application/octet-stream")}
            print(f"split {rel} ({size / 2**20:.0f} MiB) into {len(parts)} parts")
    json.dump(split, open(os.path.join(SITE, "split.json"), "w"), indent=1)

    # The service worker (named after the release and this build's own files,
    # so a new build replaces the cache) and the page script.
    digest = hashlib.sha256()
    for name in ("sw.js", "hosted.js"):
        digest.update(open(os.path.join(HERE, "hosted", name), "rb").read())
    version = f"{RELEASE}-{digest.hexdigest()[:10]}"
    sw = open(os.path.join(HERE, "hosted", "sw.js"), encoding="utf-8").read().replace("__VERSION__", version)
    open(os.path.join(SITE, "sw.js"), "w", encoding="utf-8").write(sw)
    shutil.copy(os.path.join(HERE, "hosted", "hosted.js"), os.path.join(SITE, "hosted.js"))
    # (GitHub Pages: no Jekyll, which would skip some files)
    open(os.path.join(SITE, ".nojekyll"), "w").close()

    files = []
    for folder, _, names in os.walk(SITE):
        for name in names:
            rel = os.path.relpath(os.path.join(folder, name), SITE).replace(os.sep, "/")
            if rel in ("sw.js", "files.json", ".nojekyll") or rel.startswith("uploads/"):
                continue
            files.append(rel)
    files.sort()
    json.dump(files, open(os.path.join(SITE, "files.json"), "w"))
    total = sum(os.path.getsize(os.path.join(SITE, f)) for f in files)
    print(f"site/ ready: {len(files)} files, {total / 2**20:.0f} MiB, version {version}")


if __name__ == "__main__":
    main()
