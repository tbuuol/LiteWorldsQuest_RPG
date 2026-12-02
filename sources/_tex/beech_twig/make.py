"""Beech sprays for leaf cards, composed from ambientCG LeafSet005 (single scanned beech leaves, CC0).

A 2x2 atlas of four different sprays: a zigzag twig with side twigs, leaves alternating left and right as a beech
carries them. Writes color.png (RGBA), normal.png, orm.png and extra.json (per spray: where the twig starts and an
eight-sided outline around the leaves, so a card wastes little fill)."""
import json, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

CELL = 1024                    # one spray; the atlas is 2 x 2 of them
SS = 2                         # drawn at twice the size, then scaled down: smooth edges
TWIG = (58, 46, 36)


def sprites(src):
    """The single leaves of the sheet (the last two sprites from the left), each with its stalk end."""
    color = np.asarray(src["color"].convert("RGB"))
    alpha = np.asarray(src["opacity"].convert("L"))
    normal = np.asarray(src["normal"].convert("RGB"))
    rough = np.asarray(src["rough"].convert("L")) if "rough" in src else np.full(alpha.shape, 150, np.uint8)
    cols = (alpha > 128).sum(axis=0) > 2
    runs, start = [], None
    for x, on in enumerate(list(cols) + [False]):
        if on and start is None: start = x
        if not on and start is not None:
            if x - start > 40: runs.append((start, x))
            start = None
    out = []
    for x0, x1 in runs[-2:]:
        rows = np.where((alpha[:, x0:x1] > 128).sum(axis=1) > 0)[0]
        y0, y1 = rows[0], rows[-1] + 1
        pad = 6
        x0p, x1p, y0p, y1p = x0 - pad, x1 + pad, y0 - pad, y1 + pad
        a = alpha[y0p:y1p, x0p:x1p]
        low = np.where(a[-pad - 8:-pad] > 128)                       # the stalk: the lowest rows
        px = float(low[1].mean()) if len(low[1]) else a.shape[1] / 2
        out.append(dict(color=Image.fromarray(color[y0p:y1p, x0p:x1p]), alpha=Image.fromarray(a),
                        normal=Image.fromarray(normal[y0p:y1p, x0p:x1p]),
                        rough=Image.fromarray(rough[y0p:y1p, x0p:x1p]),
                        pivot=(px, a.shape[0] - pad - 1.0), length=float(y1 - y0)))
    return out


class Spray:
    def __init__(self, leaves, rng):
        n = CELL * SS
        self.n, self.leaves, self.rng = n, leaves, rng
        self.color = Image.new("RGB", (n, n), (70, 96, 52))
        self.alpha = Image.new("L", (n, n), 0)
        self.normal = Image.new("RGB", (n, n), (128, 128, 255))
        self.rough = Image.new("L", (n, n), 150)
        self.jobs = []                                                # leaves, drawn after all twigs

    def twig(self, pts, w0, w1):
        dc, da, dn, dr = (ImageDraw.Draw(i) for i in (self.color, self.alpha, self.normal, self.rough))
        for i in range(len(pts) - 1):
            w = w0 + (w1 - w0) * i / max(1, len(pts) - 2)
            a, b = pts[i], pts[i + 1]
            for d, fill in ((dc, TWIG), (da, 255), (dn, (128, 128, 255)), (dr, 210)):
                d.line([a, b], fill=fill, width=max(2, round(w)))
                d.ellipse([b[0] - w / 2, b[1] - w / 2, b[0] + w / 2, b[1] + w / 2], fill=fill)

    def leaf(self, at, direction, size):
        self.jobs.append((at, direction, size))

    def grow(self, at, heading, length, nodes, width, depth=0):
        """A twig from `at`: zigzags from node to node, a leaf at each node on alternating sides, side twigs (which
        carry twigs of their own) on the way, one leaf at the tip."""
        rng, n = self.rng, self.n
        pts, side = [at], rng.choice((-1, 1))
        step = length / nodes
        leaf = n * (0.100, 0.092, 0.084)[depth]
        for i in range(nodes):
            heading += side * math.radians(rng.uniform(7, 13)) * (1 if i else 0)     # the zigzag
            p = pts[-1]
            pts.append((p[0] + math.sin(heading) * step, p[1] - math.cos(heading) * step))
            t = (i + 1) / nodes
            size = leaf * (1.08 - 0.25 * t) * rng.uniform(0.88, 1.12)
            twig = depth < 2 and 0.06 < t < 0.86 and rng.random() < (0.95 if depth == 0 else 0.6)
            if twig:
                sub = length * ((0.60 - 0.36 * t) if depth == 0 else (0.5 - 0.2 * t)) * rng.uniform(0.85, 1.12)
                self.grow(pts[-1], heading + side * math.radians(rng.uniform(40, 58)), sub,
                          max(2, round(sub / (n * 0.06))), width * 0.6, depth + 1)
                self.leaf(pts[-1], heading - side * math.radians(rng.uniform(45, 65)), size)
            else:
                self.leaf(pts[-1], heading + side * math.radians(rng.uniform(42, 62)), size)
            side = -side
        self.twig(pts, width, max(2.0, width * 0.3))
        self.leaf(pts[-1], heading + math.radians(rng.uniform(-8, 8)), leaf * rng.uniform(0.95, 1.1))

    def stamp(self):
        rng, n = self.rng, self.n
        base_n = np.asarray(self.normal).astype(np.float32)
        col, alp, rgh = (np.asarray(i).astype(np.float32) for i in (self.color, self.alpha, self.rough))
        for at, heading, size in self.jobs:
            L = rng.choice(self.leaves)
            s = size / L["length"]
            flip = rng.choice((-1, 1))
            squash = rng.uniform(0.72, 1.0)                           # a leaf tilted away is narrower
            d = (math.sin(heading), -math.cos(heading))
            r = (-d[1] * flip * squash, d[0] * flip * squash)
            px, py = L["pivot"]
            det = (r[0] * d[1] - r[1] * d[0]) * s
            # sprite (a right, b up) -> out = at + s*(a*r + b*d); invert for PIL's output -> input map
            ia = (d[1] / det, -d[0] / det)                            # a = ia . (out - at)
            ib = (-r[1] / det, r[0] / det)                            # b = ib . (out - at)
            coef = (ia[0], ia[1], px - ia[0] * at[0] - ia[1] * at[1],
                    -ib[0], -ib[1], py + ib[0] * at[0] + ib[1] * at[1])
            reach = size * 1.15
            box = [max(0, int(at[0] - reach)), max(0, int(at[1] - reach)), min(n, int(at[0] + reach)), min(n, int(at[1] + reach))]
            if box[2] <= box[0] or box[3] <= box[1]: continue
            w, h = box[2] - box[0], box[3] - box[1]
            c2 = (coef[0], coef[1], coef[2] + coef[0] * box[0] + coef[1] * box[1],
                  coef[3], coef[4], coef[5] + coef[3] * box[0] + coef[4] * box[1])
            warp = lambda im: np.asarray(im.transform((w, h), Image.AFFINE, c2, resample=Image.BICUBIC)).astype(np.float32)
            a = warp(L["alpha"])[..., None] / 255.0
            tint = np.array([rng.uniform(0.88, 1.06), rng.uniform(0.9, 1.06), rng.uniform(0.72, 0.9)], np.float32)
            c = np.clip(warp(L["color"]) * tint, 0, 255)
            nm = warp(L["normal"]) / 127.5 - 1.0
            rn, dn = np.array(r) / squash, np.array(d)                # unit right and up of the placed leaf
            nx = nm[..., 0] * rn[0] + nm[..., 1] * dn[0]
            ny = -(nm[..., 0] * rn[1] + nm[..., 1] * dn[1])
            nout = np.stack([nx, ny, np.maximum(nm[..., 2], 0.05)], axis=-1)
            nout /= np.linalg.norm(nout, axis=-1, keepdims=True)
            nout = (nout + 1.0) * 127.5
            sl = (slice(box[1], box[3]), slice(box[0], box[2]))
            col[sl] = col[sl] * (1 - a) + c * a
            base_n[sl] = base_n[sl] * (1 - a) + nout * a
            rgh[sl] = rgh[sl] * (1 - a[..., 0]) + warp(L["rough"]) * a[..., 0]
            alp[sl] = np.maximum(alp[sl], a[..., 0] * 255)
        img = lambda arr, mode: Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode).resize((CELL, CELL), Image.LANCZOS)
        return img(col, "RGB"), img(alp, "L"), img(base_n, "RGB"), img(rgh, "L")


def outline(alpha):
    """Eight sides around everything opaque, as cell coordinates 0..1 (x right, y down)."""
    ys, xs = np.where(np.asarray(alpha) > 24)
    pts = np.stack([xs, ys], axis=1).astype(np.float64)
    planes = []
    for k in range(8):
        ang = math.radians(45 * k)
        nrm = np.array([math.cos(ang), math.sin(ang)])
        planes.append((nrm, float((pts @ nrm).max()) + 3))
    poly = []
    for k in range(8):
        (n1, d1), (n2, d2) = planes[k], planes[(k + 1) % 8]
        p = np.linalg.solve(np.array([n1, n2]), np.array([d1, d2]))
        poly.append([round(float(np.clip(p[0] / CELL, 0, 1)), 4), round(float(np.clip(p[1] / CELL, 0, 1)), 4)])
    return poly


def spread_colour(color, alpha):
    """Leaf colour under the transparent parts too, so small mip levels get no dark rim."""
    c = np.asarray(color).astype(np.float32); a = np.asarray(alpha).astype(np.float32) / 255
    acc, w = c * a[..., None], a.copy()
    for radius in (2, 6, 18, 54):
        blur = lambda arr: np.asarray(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))).astype(np.float32)
        bc, bw = blur(acc), blur(w * 255) / 255
        need = (w < 0.02) & (bw > 0.02)
        acc[need] = (bc / np.maximum(bw[..., None], 1e-3))[need]; w[need] = 1.0
    under = np.where(w[..., None] > 0.02, acc / np.maximum(w[..., None], 1e-3), np.asarray((70, 92, 50), np.float32))
    keep = a[..., None]
    return Image.fromarray(np.clip(c * keep + under * (1 - keep), 0, 255).astype(np.uint8))


def make(src, out):
    leaves = sprites(src)
    atlas = {k: Image.new(m, (CELL * 2, CELL * 2)) for k, m in (("color", "RGB"), ("alpha", "L"), ("normal", "RGB"), ("rough", "L"))}
    extra = {"cells": 2, "sprays": []}
    for i in range(4):
        rng = random.Random(7100 + i)
        s = Spray(leaves, rng)
        n = s.n
        root = (n * 0.5, n * 0.985)
        s.grow(root, math.radians(rng.uniform(-5, 5)), n * 0.70, 13 + i % 3, n * 0.011)
        color, alpha, normal, rough = s.stamp()
        color = spread_colour(color, alpha)
        at = ((i % 2) * CELL, (i // 2) * CELL)
        for k, im in (("color", color), ("alpha", alpha), ("normal", normal), ("rough", rough)):
            atlas[k].paste(im, at)
        extra["sprays"].append({"cell": [i % 2, i // 2], "root": [0.5, 0.985], "outline": outline(alpha),
                                "cover": round(float((np.asarray(alpha) > 128).mean()), 3)})
    rgba = atlas["color"].convert("RGBA"); rgba.putalpha(atlas["alpha"])
    rgba.save(out / "color.png")
    atlas["normal"].save(out / "normal.png")
    Image.merge("RGB", (Image.new("L", rgba.size, 255), atlas["rough"], Image.new("L", rgba.size, 0))).save(out / "orm.png")
    (out / "extra.json").write_text(json.dumps(extra, indent=1))
