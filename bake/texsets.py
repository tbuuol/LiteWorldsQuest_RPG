"""Texture sets: sources/_tex/<name>/tex.json -> bake/cache/tex/<name>/{color,normal,orm}.png (full size).

A set comes from ambientCG (CC0) as it is, or is made from one by the set's make.py (a function
make(src: dict of PIL images, out: Path) that writes color.png, normal.png, orm.png and may write extra.json).
orm = occlusion (R), roughness (G), metal (B). Normals are OpenGL style (+Y up)."""
import hashlib, json, subprocess, sys, zipfile, importlib.util
from pathlib import Path
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
SETS = ROOT / "sources/_tex"
CACHE = ROOT / "bake/cache"
MAPS = {"color": "Color", "normal": "NormalGL", "rough": "Roughness", "ao": "AmbientOcclusion",
        "metal": "Metalness", "opacity": "Opacity"}


def fetch(asset, res):
    """The ambientCG zip, downloaded once."""
    z = CACHE / "dl" / f"{asset}.zip"
    if not z.is_file():
        z.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["curl", "-sS", "-L", "-f", "-m", "600", "-A", "asset-bake/1.0", "-o", str(z) + ".part",
                        f"https://ambientcg.com/get?file={asset}_{res}.zip"], check=True)
        Path(str(z) + ".part").rename(z)
    return z


def load(asset, res):
    z = zipfile.ZipFile(fetch(asset, res))
    out = {}
    for key, suffix in MAPS.items():
        name = f"{asset}_{res}_{suffix}.png"
        if name in z.namelist():
            out[key] = Image.open(z.open(name)); out[key].load()
    return out


def pack_orm(src, size):
    one = lambda v: Image.new("L", size, v)
    ao = src["ao"].convert("L").resize(size) if "ao" in src else one(255)
    rough = src["rough"].convert("L").resize(size) if "rough" in src else one(200)
    metal = src["metal"].convert("L").resize(size) if "metal" in src else one(0)
    return Image.merge("RGB", (ao, rough, metal))


def grade(img, g):
    """tex.json "grade": {"sat": 0..1 keeps that much colour, "mul": [r, g, b]} - e.g. fresh wood to weathered."""
    if not g: return img
    import numpy as np
    a = np.asarray(img).astype(np.float32)
    grey = a @ np.array([0.299, 0.587, 0.114], np.float32)
    a = grey[..., None] + (a - grey[..., None]) * g.get("sat", 1.0)
    a *= np.array(g.get("mul", [1, 1, 1]), np.float32)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def prepare(name):
    """Returns (folder with color.png, normal.png, orm.png[, extra.json], the set's tex.json)."""
    d = SETS / name
    spec = json.loads((d / "tex.json").read_text())
    make = d / spec["make"] if spec.get("make") else None
    key = hashlib.sha256((d / "tex.json").read_bytes() + (make.read_bytes() if make else b"") +
                         Path(__file__).read_bytes()).hexdigest()[:16]
    out = CACHE / "tex" / name
    if (out / "key").is_file() and (out / "key").read_text() == key:
        return out, spec
    out.mkdir(parents=True, exist_ok=True)
    src = load(spec["from"]["ambientcg"], spec["from"]["res"])
    if make:
        m = importlib.util.spec_from_file_location(f"make_{name}", make)
        mod = importlib.util.module_from_spec(m); m.loader.exec_module(mod)
        mod.make(src, out)
    else:
        color = grade(src["color"].convert("RGB"), spec.get("grade"))
        color.save(out / "color.png")
        src["normal"].convert("RGB").save(out / "normal.png")
        pack_orm(src, color.size).save(out / "orm.png")
    (out / "key").write_text(key)
    return out, spec


if __name__ == "__main__":
    for n in sys.argv[1:] or sorted(p.name for p in SETS.iterdir() if p.is_dir()):
        d, _ = prepare(n)
        print(n, "->", d, {p.name: Image.open(p).size for p in sorted(d.glob("*.png"))})
