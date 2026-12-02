#!/usr/bin/env python3
"""The bake: sources/<kind>/<name> -> dist/lwq2 (files named by their hash + manifest.json). Run inside the build
chroot (bake/install_tools.sh once before).

  python3 bake/bake.py all                       everything, from scratch (caches make a second run quick)
  python3 bake/bake.py asset tree/beech          one asset into the work folder, no dist
  python3 bake/bake.py preview tree/beech [lod=N] [view=az,el,dist,look ...]   a look at a hero while making it

Steps per asset: the hero is built in Blender once per LOD (bake/blender/run.py: leaf cards thinned, rows of boards
merged, small pieces left out), gltfpack simplifies each within a bounded error and compresses it (meshopt),
textures become KTX2 in three sizes (basisu), trees get an impostor atlas. The bake stops when a check fails."""
import hashlib, json, shutil, subprocess, sys
from pathlib import Path
from PIL import Image
import numpy as np
import glb, texsets, world

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "bake/cache/work"
KTX = ROOT / "bake/cache/ktx"
DIST = ROOT / "dist/lwq2"
CLASSES = json.loads((ROOT / "bake/classes.json").read_text())
PACKS = {"full": 1, "medium": 2, "small": 4}          # texture packs: the divisor of the full size
IMPOSTOR = {"frames": 8, "frame_px": 256}
LIMIT = 32 * 1024 * 1024


def stop(msg):
    print("BAKE STOPPED:", msg); sys.exit(1)


def run(cmd):
    r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True)
    if r.returncode: stop(" ".join(map(str, cmd[:3])) + " ...\n" + (r.stdout + r.stderr)[-2000:])
    return r.stdout


def blender(asset, do, **more):
    src = ROOT / "sources" / asset
    spec = json.loads((src / "asset.json").read_text())
    sets = {}
    for n in spec.get("textures", []):
        d, s = texsets.prepare(n)
        extra = json.loads((d / "extra.json").read_text()) if (d / "extra.json").is_file() else None
        sets[n] = {"dir": str(d), "spec": s, "extra": extra}
    work = WORK / asset; work.mkdir(parents=True, exist_ok=True)
    job = {"src": str(src), "work": str(work), "texsets": sets, "do": do, "class": CLASSES[spec["class"]], **more}
    (work / "job.json").write_text(json.dumps(job))
    r = subprocess.run(["blender", "-b", "--python", str(ROOT / "bake/blender/run.py"), "--", str(work / "job.json")],
                       capture_output=True, text=True)
    if r.returncode or "Traceback" in r.stderr or "Traceback" in r.stdout:
        stop(f"Blender failed on {asset}\n" + r.stdout[-2500:] + r.stderr[-2500:])
    for l in r.stdout.splitlines():
        if l.startswith(("PREVIEW", "EXPORT", "CHECK", "IMPOSTOR")): print("  ", l[:300])
    return work, spec


def ktx2(png, kind, divisor, cap):
    """One texture as KTX2 with mipmaps, UASTC with rate-distortion optimisation and zstd. Cached by content.
    (No ETC1S: its transcoder builds functions from text at run time, which the page's content security policy forbids.)"""
    img = Image.open(png)
    side = min(cap, max(img.size)) // divisor
    key = hashlib.sha256(Path(png).read_bytes() + f"{kind}:{side}:v2".encode()).hexdigest()[:24]
    out = KTX / f"{key}.ktx2"
    if out.is_file(): return out
    KTX.mkdir(parents=True, exist_ok=True)
    tmp = KTX / f"{key}.png"
    if max(img.size) != side: img = img.resize((side * img.size[0] // max(img.size), side * img.size[1] // max(img.size)), Image.LANCZOS)
    img.save(tmp)
    cmd = ["basisu", "-ktx2", "-mipmap", "-file", tmp, "-output_file", out]
    if kind == "color": cmd += ["-uastc", "-uastc_level", "2", "-uastc_rdo_l", "2.0"]
    else: cmd += ["-uastc", "-uastc_level", "2", "-uastc_rdo_l", "1.0", "-linear"] + (["-normal_map"] if kind == "normal" else [])
    run(cmd); tmp.unlink()
    return out


def spread(rgb, alpha, far=(128, 128, 255)):
    """Colour under the empty parts of an atlas too (from its neighbours), so small mip levels get no dark rim.
    far: what is put where no neighbour is near."""
    from PIL import ImageFilter
    c = np.asarray(rgb).astype(np.float32); a = np.asarray(alpha).astype(np.float32) / 255
    acc, w = c * a[..., None], a.copy()
    for radius in (1, 3, 9, 27):
        blur = lambda arr: np.asarray(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))).astype(np.float32)
        bc, bw = blur(acc), blur(w * 255) / 255
        need = (w < 0.02) & (bw > 0.02)
        acc[need] = (bc / np.maximum(bw[..., None], 1e-3))[need]; w[need] = 1.0
    under = np.where(w[..., None] > 0.02, acc / np.maximum(w[..., None], 1e-3), np.asarray(far, np.float32))
    keep = a[..., None]
    return Image.fromarray(np.clip(c * keep + under * (1 - keep), 0, 255).astype(np.uint8))


def stamp(asset, spec):
    h = hashlib.sha256()
    for f in sorted((ROOT / "sources" / asset).iterdir()) + sorted((ROOT / "bake/blender").glob("*.py")) + [ROOT / "bake/classes.json"]:
        if f.is_file(): h.update(f.read_bytes())
    for t in spec.get("textures", []):
        d, _ = texsets.prepare(t); h.update((d / "key").read_bytes())
    h.update(json.dumps(IMPOSTOR).encode())
    return h.hexdigest()[:20]


def bake_asset(asset):
    """Returns {logical name: file} and the asset's meta (also written to the work folder)."""
    print(asset)
    spec = json.loads((ROOT / "sources" / asset / "asset.json").read_text())
    work = WORK / asset; key = stamp(asset, spec)
    cached = lambda step: (work / f"{step}.key").is_file() and (work / f"{step}.key").read_text() == key
    if not cached("export"):
        blender(asset, ["export"]); (work / "export.key").write_text(key)
    pre = json.loads((work / "pre.json").read_text())
    if pre["problems"]: stop(f"{asset}: " + "; ".join(pre["problems"]))
    cls = CLASSES[spec["class"]]
    extent = max(pre["size"])
    files, lods = {}, []
    cards = any(m.startswith("foliage:") for m in pre["materials"])
    for n, L in enumerate(cls["lods"]):
        out = work / f"lod{n}.glb"
        cmd = ["gltfpack", "-i", work / f"lod{n}_pre.glb", "-o", out, "-cc", "-ce", "ext", "-kn", "-km", "-kv", "-vn", "10", "-vtf"]
        if n: cmd += ["-si", L["ratio"], "-se", L["error"]] + (["-slb"] if cards else [])
        run(cmd)
        doc, _ = glb.read(out)
        t = glb.triangles(doc)
        if n and sum(t.values()) >= lods[-1]["tris"]: stop(f"{asset}: LOD {n} is not smaller than LOD {n - 1}")
        name = f"model/{asset}/lod{n}.glb"
        files[name] = out
        lods.append({"file": name, "tris": sum(t.values()), "by_material": t, "error_m": round(L.get("error", 0) * extent, 4)})
    meta = {"name": asset, "class": spec["class"], "size": pre["size"], "min": pre["min"], "max": pre["max"],
            "materials": pre["materials"], "lods": lods, "solids": pre["solids"], "parts": pre["parts"],
            "licences": spec["parts"]}
    if spec.get("impostor"):
        if not cached("impostor"):
            blender(asset, ["impostor"], impostor=IMPOSTOR); (work / "impostor.key").write_text(key)
        imp = json.loads((work / "imp/imp.json").read_text()); N, F = imp["frames"], imp["frame_px"]
        col, nrm = Image.new("RGBA", (N * F, N * F)), Image.new("RGB", (N * F, N * F), (128, 128, 255))
        for j in range(N):
            for i in range(N):
                c = Image.open(work / f"imp/color_{j}_{i}.png").convert("RGBA"); col.paste(c, (i * F, j * F))
                nm = Image.open(work / f"imp/normal_{j}_{i}.png").convert("RGBA")
                a = np.asarray(nm)[..., 3:4].astype(np.float32) / 255              # un-premultiply against the flat normal
                rgb = np.asarray(nm)[..., :3].astype(np.float32)
                nrm.paste(Image.fromarray(np.clip(rgb * a + np.array([128, 128, 255]) * (1 - a), 0, 255).astype(np.uint8)), (i * F, j * F))
        alpha = col.getchannel("A")
        colour = spread(col.convert("RGB"), alpha, far=(70, 90, 50)).convert("RGBA"); colour.putalpha(alpha)
        colour.save(work / "imp_color.png"); spread(nrm, alpha).save(work / "imp_normal.png")
        meta["impostor"] = {"mapping": "hemi-octahedral", "frames": N, "centre": imp["centre"], "radius": imp["radius"],
                            "cover": round(float((np.asarray(alpha) > 128).mean()), 3), "textures": {}}
        for pack, div in PACKS.items():
            for kind, png in (("color", "imp_color.png"), ("normal", "imp_normal.png")):
                name = f"model/{asset}/impostor.{kind}.{pack}.ktx2"
                files[name] = ktx2(work / png, kind, div, N * F); meta["impostor"]["textures"].setdefault(pack, {})[kind] = name
    (work / "meta.json").write_text(json.dumps(meta, indent=1))
    files[f"model/{asset}/meta.json"] = work / "meta.json"
    return files, meta, spec


def bake_texset(name, cap):
    d, spec = texsets.prepare(name)
    files = {}
    for pack, div in PACKS.items():
        for kind in ("color", "normal", "orm"):
            files[f"tex/{name}/{kind}.{pack}.ktx2"] = ktx2(d / f"{kind}.png", kind, div, cap)
    if spec.get("alpha"):
        # what the leaves cast as shadow: the same picture with four fifths of it taken out in leaf-sized patches, so
        # that a crown lets flecks of sun through (a closed crown of cards would leave the ground evenly dark)
        img = Image.open(d / "color.png").convert("RGBA")
        rng = np.random.default_rng(int(hashlib.sha256(name.encode()).hexdigest()[:8], 16))
        k = max(8, img.size[0] // 40)
        coarse = Image.fromarray((rng.random((k, k)) * 255).astype(np.uint8)).resize(img.size, Image.BICUBIC)
        keep = (np.asarray(coarse) > np.percentile(np.asarray(coarse), 80)).astype(np.float32)   # a fifth stays
        a = (np.asarray(img)[..., 3].astype(np.float32) * keep).astype(np.uint8)
        thin = Image.merge("RGBA", (Image.new("L", img.size, 0),) * 3 + (Image.fromarray(a),))
        thin.save(d / "shadow.png")
        files[f"tex/{name}/shadow.ktx2"] = ktx2(d / "shadow.png", "color", 1, 512)
    info = {"name": name, "tile_m": spec.get("tile_m"), "alpha": bool(spec.get("alpha")), "licence": spec["licence"],
            "source": spec["source"], "author": spec["author"]}
    if (d / "extra.json").is_file(): info["extra"] = json.loads((d / "extra.json").read_text())
    (d / "info.json").write_text(json.dumps(info, indent=1))
    files[f"tex/{name}/info.json"] = d / "info.json"
    return files


def bake_all():
    assets = sorted(f"{k.name}/{a.name}" for k in (ROOT / "sources").iterdir() if k.is_dir() and not k.name.startswith("_")
                    for a in k.iterdir() if a.is_dir())
    files, metas, sets = {}, [], {}
    for asset in assets:
        f, meta, spec = bake_asset(asset); files.update(f); metas.append(meta)
        for t in spec.get("textures", []): sets[t] = max(sets.get(t, 0), CLASSES[spec["class"]]["texture"])
    worlds = []
    for w in sorted(p.name for p in (ROOT / "sources/_world").iterdir() if p.is_dir()):
        print("world/" + w)
        try:
            f, tex, doc = world.bake(w, {m["name"]: m for m in metas}, WORK / "_world" / w)
        except world.Stop as e:
            stop(f"world/{w}: {e}")
        files.update(f); worlds.append(doc)
        for t, cap in tex.items(): sets[t] = max(sets.get(t, 0), cap)
    for name, cap in sorted(sets.items()):
        print("tex/" + name); files.update(bake_texset(name, cap))
    if DIST.exists(): shutil.rmtree(DIST)
    (DIST / "a").mkdir(parents=True)
    manifest = {"version": 1, "files": {}}
    for name, path in sorted(files.items()):
        data = Path(path).read_bytes()
        if len(data) > LIMIT: stop(f"{name}: {len(data)} bytes, over 32 MB")
        h = hashlib.sha256(data).hexdigest()
        (DIST / "a" / (h + Path(name).suffix)).write_bytes(data)
        manifest["files"][name] = {"hash": h, "size": len(data)}
    (DIST / "manifest.json").write_text(json.dumps(manifest, indent=1))
    report(manifest, metas)


def report(manifest, metas):
    size = lambda prefix, cond=lambda n: True: sum(e["size"] for n, e in manifest["files"].items() if n.startswith(prefix) and cond(n))
    kb = lambda b: f"{b / 1024:.0f} kB" if b < 1024 * 1024 else f"{b / 1024 / 1024:.2f} MB"
    L = ["# Bake report", "", "Sizes as shipped (meshopt and KTX2; the web server compresses the rest on the way).", "",
         "## Models", "", "| Asset | LOD | Triangles | Error | Size |", "|---|---|---|---|---|"]
    for m in metas:
        for i, l in enumerate(m["lods"]):
            L.append(f"| {m['name'] if i == 0 else ''} | {i} | {l['tris']} | {l['error_m'] * 100:.1f} cm | {kb(manifest['files'][l['file']]['size'])} |")
        if "impostor" in m:
            for pack in PACKS:
                L.append(f"| | impostor, {pack} | 2 | {m['impostor']['frames']}x{m['impostor']['frames']} views | {kb(size(f'model/{m['name']}/impostor', lambda n: f'.{pack}.' in n))} |")
    L += ["", "## Texture sets", "", "| Set | full | medium | small |", "|---|---|---|---|"]
    for s in sorted({n.split("/")[1] for n in manifest["files"] if n.startswith("tex/")}):
        L.append(f"| {s} | " + " | ".join(kb(size(f"tex/{s}/", lambda n, p=p: f".{p}." in n)) for p in PACKS) + " |")
    L += ["", "## Download per texture pack (everything baked so far)", "", "| Pack | Size |", "|---|---|"]
    shared = sum(e["size"] for n, e in manifest["files"].items() if not any(f".{p}." in n for p in PACKS))
    for p in PACKS:
        L.append(f"| {p} | {kb(shared + sum(e['size'] for n, e in manifest['files'].items() if f'.{p}.' in n))} |")
    L += ["", f"{len(manifest['files'])} files, largest {kb(max(e['size'] for e in manifest['files'].values()))} (limit 32 MB)."]
    (DIST / "report.md").write_text("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == "preview":
        opts = dict(a.split("=") for a in args[1:] if "=" in a)
        more = {"lod": int(opts.pop("lod", 0))}
        if opts: more["views"] = {k: [float(x) for x in v.split(",")] for k, v in opts.items()}
        blender(args[0], ["preview"], **more)
    elif cmd == "asset":
        bake_asset(args[0])
    elif cmd == "all":
        bake_all()
    else:
        print(__doc__); sys.exit(2)
