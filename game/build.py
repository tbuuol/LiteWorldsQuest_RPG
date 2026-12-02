#!/usr/bin/env python3
"""The client build: game/ -> dist/lwq2 (next to the baked files, into the same manifest). Run inside the build chroot,
after `bake/bake.py all` and `game/vendor/fetch.sh`.

  app/main.js             the bundled client (esbuild, minified)
  app/ktx2/*              the UASTC texture decoders the engine loads in its workers (from @babylonjs/ktx2decoder)
  index.html              the page; the only file besides manifest.json that is not named by its hash"""
import hashlib, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GAME, DIST = ROOT / "game", ROOT / "dist/lwq2"
MODS = GAME / "vendor/node_modules"
LIMIT = 32 * 1024 * 1024


def esbuild(entry, out, *more):
    env = dict(os.environ, NODE_PATH=str(MODS))
    subprocess.run(["esbuild", str(entry), "--bundle", "--minify", "--target=es2020", "--log-level=warning",
                    f"--outfile={out}", *more], check=True, env=env)


def main():
    if not (DIST / "manifest.json").is_file(): sys.exit("dist/lwq2/manifest.json is missing: run bake/bake.py all first")
    if not (MODS / "@babylonjs/core").is_dir(): sys.exit("the engine is missing: run game/vendor/fetch.sh first")
    manifest = json.loads((DIST / "manifest.json").read_text())
    tmp = Path(tempfile.mkdtemp())
    files = {}
    esbuild(GAME / "core/main.js", tmp / "main.js", "--format=esm")
    files["app/main.js"] = tmp / "main.js"
    esbuild(MODS / "@babylonjs/ktx2decoder/legacy/legacy.js", tmp / "decoder.js", "--format=iife", "--global-name=KTX2DECODER")
    files["app/ktx2/decoder.js"] = tmp / "decoder.js"
    for f in sorted((MODS / "@babylonjs/ktx2decoder/wasm").iterdir()):
        if f.suffix == ".wasm" and not f.name.startswith("msc_"): files[f"app/ktx2/{f.name}"] = f
    for name in [n for n in manifest["files"] if n.startswith("app/")]:
        del manifest["files"][name]
    for name, path in sorted(files.items()):
        data = Path(path).read_bytes()
        if len(data) > LIMIT: sys.exit(f"{name}: over 32 MB")
        h = hashlib.sha256(data).hexdigest()
        (DIST / "a" / (h + Path(name).suffix)).write_bytes(data)
        manifest["files"][name] = {"hash": h, "size": len(data)}
        print(f"{name:40s} {len(data) / 1024:9.0f} kB")
    used = {v["hash"] for v in manifest["files"].values()}
    for f in (DIST / "a").iterdir():                                    # files of an earlier build
        if f.stem not in used: f.unlink()
    (DIST / "manifest.json").write_text(json.dumps(manifest, indent=1))
    main_js = "a/" + manifest["files"]["app/main.js"]["hash"] + ".js"
    (DIST / "index.html").write_text((GAME / "index.html").read_text().replace("__MAIN__", main_js))
    shutil.rmtree(tmp)


if __name__ == "__main__":
    main()
