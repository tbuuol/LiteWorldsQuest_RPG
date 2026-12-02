"""The world bake for a test area: sources/_world/<name>/world.json -> ground heights, ground mix, tree places, the
camera ride. Game space: metres, Y up, right-handed (the same as the baked models: hero x, y, z -> x, z, -y).

Stops on a collision (RULES.md §5): two trunks in each other, a trunk or a crown in a building, a tree on the trail."""
import json, math
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CELL = 64.0


class Stop(Exception):
    pass


def smooth(t):
    return t * t * (3 - 2 * t)


def noise(rng, size, n, wave):
    """Value noise over a square of `size` metres on n by n points, features about `wave` metres wide."""
    k = int(math.ceil(size / wave)) + 2
    g = rng.random((k, k))
    p = np.linspace(0, size / wave, n)
    i = np.floor(p).astype(int); f = smooth(p - i)
    a = g[i][:, i]; b = g[i][:, i + 1]; c = g[i + 1][:, i]; d = g[i + 1][:, i + 1]
    fx, fz = f[None, :], f[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz - 0.5


def ramp(d, inner, outer):
    """1 inside `inner`, 0 outside `outer`, smooth between."""
    return smooth(np.clip((outer - d) / (outer - inner), 0, 1))


def catmull(pts, per):
    """A closed smooth line through the points; `per` samples per span."""
    P = np.asarray(pts, float); n = len(P); out = []
    for i in range(n):
        p0, p1, p2, p3 = P[i - 1], P[i], P[(i + 1) % n], P[(i + 2) % n]
        for t in np.arange(per) / per:
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return np.array(out)


def bake(name, metas, work):
    spec = json.loads((ROOT / "sources/_world" / name / "world.json").read_text())
    rng = np.random.default_rng(spec["seed"])
    size = spec["cells"] * CELL; step = spec["step_m"]; n = int(round(size / step)) + 1
    xs = np.linspace(0, size, n); X, Z = np.meshgrid(xs, xs)            # [row = z, column = x]
    H = sum(noise(rng, size, n, wave) * amp * 2 for wave, amp in spec["ground"]["hills"])

    def height(x, z):
        fx, fz = np.clip(x / step, 0, n - 1.001), np.clip(z / step, 0, n - 1.001)
        i, j = int(fx), int(fz); a, b = fx - i, fz - j
        return float((H[j, i] * (1 - a) + H[j, i + 1] * a) * (1 - b) + (H[j + 1, i] * (1 - a) + H[j + 1, i + 1] * a) * b)

    mix = np.clip(noise(rng, size, n, 14) * 2.2 - 0.35, 0, 1) * 0.6     # 0 forest floor .. 1 moss and grass
    objects = []
    for o in spec["objects"]:
        meta = metas[o["model"]]; x, z = o["at"]
        d = np.hypot(X - x, Z - z)
        level = height(x, z)
        w = ramp(d, o["pad_m"], o["pad_m"] + 7.0)
        H = H * (1 - w) + level * w                                     # a level pad under the building
        mix = np.maximum(mix, ramp(d, o["clear_m"] - 3, o["clear_m"] + 3))
        half = math.hypot(meta["size"][0], meta["size"][1]) / 2
        if half > o["pad_m"]: raise Stop(f"{o['model']}: its footprint (radius {half:.1f} m) is wider than its pad")
        objects.append({"model": o["model"], "pos": [x, round(level, 3), z], "yaw": math.radians(o["yaw_deg"]), "radius": half})
    for g in spec["glades"]:
        mix = np.maximum(mix, ramp(np.hypot(X - g["at"][0], Z - g["at"][1]), g["radius_m"] - 4, g["radius_m"] + 2))

    ride = spec["ride"]
    line = catmull([(p[0], p[1]) for p in ride["points"]], 24)
    eye = catmull([(p[2], 0) for p in ride["points"]], 24)[:, 0]
    seg = np.hypot(*(np.roll(line, -1, axis=0) - line).T)
    # the trail on the ground: a little moss along it
    for p in line[::3]:
        mix = np.maximum(mix, 0.55 * ramp(np.hypot(X - p[0], Z - p[1]), 0.6, 2.2))

    # trees: an old stand with young growth between; darts with a least distance, not in a clearing, a glade, on the trail or at a building
    T = spec["trees"]; tm = metas[T["model"]]
    trunk = max(s["radius"] for s in tm["solids"] if s["shape"] == "cylinder")
    crown = max(abs(v) for v in tm["min"][:2] + tm["max"][:2])
    cell = T["spacing_m"] * 2 * T["old"]["scale"][1]; grid = {}        # no two trees nearer than spacing * (scale + scale)
    n_old = int(round(T["count"] * T["old"]["share"]))
    trees = []
    tries = 0
    while len(trees) < T["count"] and tries < 1500000:
        tries += 1
        x, z = rng.random(2) * size
        s = float(rng.uniform(*(T["old"] if len(trees) < n_old else T["young"])["scale"]))   # the old stand first, young growth in the gaps
        if any(math.hypot(x - o["pos"][0], z - o["pos"][2]) < oo["clear_m"] for o, oo in zip(objects, spec["objects"])): continue
        if any(math.hypot(x - g["at"][0], z - g["at"][1]) < g["radius_m"] - 1.5 for g in spec["glades"]): continue
        if np.hypot(line[:, 0] - x, line[:, 1] - z).min() < ride["clear_m"]: continue
        gx, gz = int(x / cell), int(z / cell)
        near = [t for a in (-1, 0, 1) for b in (-1, 0, 1) for t in grid.get((gx + a, gz + b), [])]
        if any(math.hypot(x - t[0], z - t[2]) < T["spacing_m"] * (s + t[4]) for t in near): continue
        t = (x, height(x, z) - 0.04, z, float(rng.uniform(0, 2 * math.pi)), s)
        trees.append(t); grid.setdefault((gx, gz), []).append(t)
    if len(trees) < T["count"]: raise Stop(f"only {len(trees)} of {T['count']} trees fit")

    # the checks: what was placed must not collide, however it was placed
    for i, a in enumerate(trees):
        gx, gz = int(a[0] / cell), int(a[2] / cell)
        for da in (-1, 0, 1):
            for db in (-1, 0, 1):
                for b in grid.get((gx + da, gz + db), []):
                    if b is not a and math.hypot(a[0] - b[0], a[2] - b[2]) < trunk * (a[4] + b[4]) + 0.2:
                        raise Stop(f"two trunks in each other at {a[0]:.1f}, {a[2]:.1f}")
        for o in objects:
            if math.hypot(a[0] - o["pos"][0], a[2] - o["pos"][2]) < o["radius"] + crown * a[4]:
                raise Stop(f"a crown reaches into {o['model']} at {a[0]:.1f}, {a[2]:.1f}")
        if np.hypot(line[:, 0] - a[0], line[:, 1] - a[2]).min() < trunk * a[4] + 0.8:
            raise Stop(f"a tree on the trail at {a[0]:.1f}, {a[2]:.1f}")
    for o in objects:                                                   # the building stands on its pad
        r = o["radius"]
        hs = [height(o["pos"][0] + dx, o["pos"][2] + dz) for dx in (-r, 0, r) for dz in (-r, 0, r) if math.hypot(dx, dz) <= r]
        if max(abs(h - o["pos"][1]) for h in hs) > 0.02: raise Stop(f"{o['model']}: the ground under it is not level")

    figures, extra = None, {}
    if spec.get("figures"):
        F = spec["figures"]; src = ROOT / F["from"]; at = []
        for f in F["at"]:
            x, z = f["at"]
            if np.hypot(line[:, 0] - x, line[:, 1] - z).min() < 1.5: raise Stop(f"a figure on the trail at {x}, {z}")
            if any(math.hypot(x - t[0], z - t[2]) < trunk * t[4] + 0.6 for t in trees): raise Stop(f"a figure in a tree at {x}, {z}")
            if any(math.hypot(x - o["pos"][0], z - o["pos"][2]) < o["radius"] for o in objects): raise Stop(f"a figure in a building at {x}, {z}")
            at.append({"parts": [f"figure/{p}" for p in f["parts"]], "pos": [x, round(height(x, z), 3), z],
                       "yaw": round(math.radians(f["yaw_deg"]), 4), "clip": f["clip"]})
            for p in f["parts"]: extra[f"figure/{p}"] = src / p
        extra[f"figure/{F['clips']}"] = src / F["clips"]
        figures = {"clips": f"figure/{F['clips']}", "at": at}

    lo, hi = float(H.min()), float(H.max())
    work.mkdir(parents=True, exist_ok=True)
    ground = work / "ground.bin"
    ground.write_bytes(np.round((H - lo) / (hi - lo) * 65535).astype("<u2").tobytes() + np.round(mix * 255).astype("u1").tobytes())
    (work / "trees.bin").write_bytes(np.asarray(trees, "<f4").tobytes())
    path = [[round(float(p[0]), 2), round(height(p[0], p[1]) + float(e), 2), round(float(p[1]), 2)] for p, e in zip(line, eye)]
    doc = {"name": name, "cells": spec["cells"], "cell_m": CELL, "step_m": step, "points": n,
           "height": {"min": round(lo, 4), "max": round(hi, 4)},
           "ground": {"file": f"world/{name}/ground.bin", "textures": spec["ground"]["textures"]},
           "objects": [{k: o[k] for k in ("model", "pos", "yaw")} for o in objects],
           "trees": {"model": T["model"], "file": f"world/{name}/trees.bin", "count": len(trees)},
           "figures": figures,
           "ride": {"speed_mps": ride["speed_mps"], "length_m": round(float(seg.sum()), 1), "path": path}}
    (work / "world.json").write_text(json.dumps(doc, separators=(",", ":")))
    files = {f"world/{name}/world.json": work / "world.json", f"world/{name}/ground.bin": ground,
             f"world/{name}/trees.bin": work / "trees.bin", **extra}
    return files, {t: spec["ground"]["texture_px"] for t in spec["ground"]["textures"]}, doc
