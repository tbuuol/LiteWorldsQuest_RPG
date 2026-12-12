#!/usr/bin/env python3
"""Sows the herbs of the core module once, as content (like the trees and the clutter): every tuft of the meadow's and
the wood's small plants gets its place in a file, so that the house and every client know the same plants (each can be
picked, and grows back).

    python3 tools/bake/plants.py      writes content/core/flora/plants.bin and adds "plants" to flora.json
Record: i16 x dm, i16 z dm, u8 scale*100, u8 kind (index into KINDS), u8 turn (0..255 = one turn). One record = one
tuft. No dice: the rule is that of client/src/herbs.js (createHerbs: the communities of each ground, the wide noise
that says which holds a stretch and how thick it stands, the flax fields of G4), ported line by line with the same
hash and noise and the same order (cells of 30 m row by row, in a cell plot by plot, in a plot tuft by tuft, the flax
after the community's). What it needs of the client is rebuilt here: the ground's material weights (ground.js), the
map of the crowns (flora.js) and what is taken by trunks, clutter and the forest floor's things (clutter.js).
One thing cannot be ported: the crowns' width, which the client measures on the trees it grows (ez-tree). CROWN below
holds an estimate per kind; where forest, edge and meadow meet, a tuft may be of another community than before.
Left out beyond the rule: what would stand inside one of the village's solids (blockshire.json)."""
import json, math, os, struct, sys
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
WORLD = os.path.join(ROOT, 'content', 'core', 'world')
FLORA = os.path.join(ROOT, 'content', 'core', 'flora')
PLACE = os.path.join(ROOT, 'content', 'core', 'places', 'blockshire.json')
MAX_COUNT, MAX_BYTES = 1_500_000, 12 * 1024 * 1024

# ---- herbs.js -------------------------------------------------------------------------------------------------------
KINDS = ['daisy', 'chamomile', 'yarrow', 'sage', 'poppy', 'stjohns', 'foxglove', 'valerian', 'nightshade', 'flyagaric',
         'comfrey', 'marigold', 'flax']
KI = {k: i for i, k in enumerate(KINDS)}
CELL, PLOT = 30, 5
COMMUNITIES = {
    'meadow': [(5, [('daisy', 1)]), (4, [('poppy', 1)]), (4, [('chamomile', 0.75), ('poppy', 0.25)]),
               (3, [('yarrow', 0.6), ('sage', 0.4)]),
               (5, [('daisy', 0.3), ('poppy', 0.15), ('yarrow', 0.2), ('sage', 0.15), ('stjohns', 0.1), ('chamomile', 0.1)]),
               (3, [('sage', 0.7), ('stjohns', 0.3)])],
    'edge': [(2, [('foxglove', 1)]), (3, [('stjohns', 0.6), ('foxglove', 0.2), ('yarrow', 0.2)]),
             (2, [('valerian', 0.6), ('nightshade', 0.4)])],
    'forest': [(2, [('flyagaric', 1)]), (1, [('nightshade', 0.7), ('flyagaric', 0.3)]), (0, [])],
    'wet': [(5, [('marigold', 1)]), (3, [('comfrey', 0.6), ('valerian', 0.4)]), (4, [('marigold', 0.6), ('comfrey', 0.4)])],
}
# ---- flora.js: the crown's radius at scale 1 (v.width * unit * 0.5: measured there on the grown tree; here estimated
# from the presets and the kinds' heights), None: leafless ------------------------------------------------------------
CROWN = {'pine': 3.0, 'oak': 5.5, 'fey': 2.6, 'swamp': 5.0, 'dead': None, 'palm': 3.5}
# ---- clutter.js -----------------------------------------------------------------------------------------------------
ROOM = {'stone': 0.4, 'boulder': 1.0, 'fern': 0.5, 'bush': 0.9, 'log': 2.3, 'cliff': 1.5, 'stump': 0.9, 'twigs': 0.7, 'roots': 0.95, 'mosspatch': 0.8}
SPREAD = {'stone': 0.3, 'boulder': 0.7, 'fern': 0.45, 'bush': 0.8, 'stump': 0.6, 'twigs': 0.4, 'roots': 0.6, 'mosspatch': 0.5}
# ---- ground.js ------------------------------------------------------------------------------------------------------
MATS = ['grass', 'forest', 'dirt', 'moss', 'rock', 'road', 'sand']
MIX = {'green': {'grass': 0.75, 'forest': 0.25}, 'valley': {'forest': 0.6, 'grass': 0.4}, 'fey': {'grass': 0.55, 'moss': 0.45},
       'troll': {'rock': 0.55, 'dirt': 0.45}, 'ruins': {'dirt': 0.5, 'moss': 0.5}, 'cemetery': {'dirt': 0.6, 'moss': 0.4},
       'swamp': {'moss': 0.65, 'dirt': 0.35}, 'mountain': {'rock': 0.75, 'forest': 0.25}}

meta = json.load(open(os.path.join(WORLD, 'ground.json')))
nx, nz, step, base, sea = meta['nx'], meta['nz'], meta['step'], meta['base'], meta['sea']
x0, z0, x1, z1 = meta['extent']
flora = json.load(open(os.path.join(FLORA, 'flora.json')))

f32, f64 = np.float32, np.float64
Hn = (base + np.fromfile(os.path.join(WORLD, 'ground.bin'), dtype='<u2').astype(f64) / 100).astype(f32).astype(f64)   # a Float32Array there
H = Hn.tolist()
land = np.fromfile(os.path.join(WORLD, 'land.bin'), dtype=np.uint8).reshape(nz * nx, 2)

# the weights, as ground.js paints them (a Float32Array of the seven materials, rounded to bytes)
mixtab = np.zeros((len(meta['kinds']), 7), f32)
for ki, k in enumerate(meta['kinds']):
    for m, v in (MIX.get(k) or MIX['green']).items(): mixtab[ki, MATS.index(m)] += f32(v)
w = mixtab[np.minimum(land[:, 0], len(meta['kinds']) - 1)].copy()
road = land[:, 1].astype(f64) / 255
on = road > 0
w[on] = (w[on].astype(f64) * (1 - road[on])[:, None]).astype(f32)
w[on, 5] = (w[on, 5].astype(f64) + road[on]).astype(f32)
sand = np.clip((sea + 1.6 - Hn) / 1.2, 0, 1)
on = sand > 0
w[on] = (w[on].astype(f64) * (1 - sand[on])[:, None]).astype(f32)
w[on, 6] = (w[on, 6].astype(f64) + sand[on]).astype(f32)
Wb = np.floor(w.astype(f64) * 255 + 0.5).astype(np.uint8)
GRASS, MOSS, ROCK, ROAD, SAND = (Wb[:, i].tolist() for i in (0, 3, 4, 5, 6))
del w, mixtab, road, sand, on, Wb

jsround = lambda v: math.floor(v + 0.5)
frac = lambda v: v - math.floor(v)
sin, floor, hypot = math.sin, math.floor, math.hypot


def at(ix, iz):
    return H[min(nz - 1, max(0, iz)) * nx + min(nx - 1, max(0, ix))]


def height(x, z):
    fx = min(nx - 1, max(0, (x - x0) / step)); fz = min(nz - 1, max(0, (z - z0) / step))
    ix, iz = floor(fx), floor(fz); tx, tz = fx - ix, fz - iz
    a, b, c, d = at(ix, iz), at(ix + 1, iz), at(ix, iz + 1), at(ix + 1, iz + 1)
    return a + (b - a) * tx + (d - b) * tz if tx >= tz else a + (d - c) * tx + (c - a) * tz


def hash2(a, b, s): return frac(sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453)
def hash3(x, y, z, s): return frac(sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.3) * 43758.5453)


def noise(x, z, s):
    ix, iz = floor(x), floor(z); fx, fz = x - ix, z - iz
    u, v = fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)
    a, b, c, d = hash2(ix, iz, s), hash2(ix + 1, iz, s), hash2(ix, iz + 1, s), hash2(ix + 1, iz + 1, s)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v


# ---- the trees (flora.js) and the map of their crowns ---------------------------------------------------------------
raw = open(os.path.join(FLORA, flora['trees']['file']), 'rb').read()
tkinds = flora['trees']['kinds']
trees = []
for i in range(len(raw) // 6):
    xd, zd, s50, k = struct.unpack_from('<hhBB', raw, i * 6)
    h = (i * 2654435761) & 0xffffffff
    trees.append((xd / 10, zd / 10, max(0.6, min(1.5, s50 / 50)) * (0.85 + (h % 100) / 330), tkinds[k]))
CM = 2; cw, ch = math.ceil((x1 - x0) / CM), math.ceil((z1 - z0) / CM)
crowns = np.zeros((ch, cw), np.int32)
for tx, tz, ts, kind in trees:
    if CROWN[kind] is None: continue
    r = max(2.5, CROWN[kind] * ts)
    i0, i1 = max(0, floor((tx - r - x0) / CM)), min(cw - 1, math.ceil((tx + r - x0) / CM))
    j0, j1 = max(0, floor((tz - r - z0) / CM)), min(ch - 1, math.ceil((tz + r - z0) / CM))
    for j in range(j0, j1 + 1):
        for i in range(i0, i1 + 1):
            d = hypot(x0 + (i + 0.5) * CM - tx, z0 + (j + 0.5) * CM - tz) / r
            if d < 1: crowns[j, i] = min(255, crowns[j, i] + jsround(230 * min(1, (1 - d) * 2.2)))
for _ in range(2):   # softened: 1-2-1 across and down, twice
    p = np.pad(crowns, ((0, 0), (1, 1)), mode='edge'); tmp = (p[:, :-2] + 2 * crowns + p[:, 2:] + 2) >> 2
    p = np.pad(tmp, ((1, 1), (0, 0)), mode='edge'); crowns = (p[:-2] + 2 * tmp + p[2:] + 2) >> 2
CAN = crowns.ravel().tolist()


def crown(x, z):
    i, j = floor((x - x0) / (cw * CM) * cw), floor((z - z0) / (ch * CM) * ch)
    return 0 if i < 0 or j < 0 or i >= cw or j >= ch else CAN[j * cw + i] / 255


def place(x, z):
    """what kind of ground a spot is: 'meadow', 'edge', 'forest', 'wet', or None"""
    i = jsround((z - z0) / step) * nx + jsround((x - x0) / step)
    if ROCK[i] > 70 or ROAD[i] > 10: return None
    h = height(x, z)
    if h < sea + 0.12: return None
    if abs(height(x + 1, z) - h) + abs(height(x, z + 1) - h) > 0.9: return None
    if h < sea + 1.9: return 'wet'
    if SAND[i] > 40: return None
    c = crown(x, z)
    return 'forest' if c > 0.6 else 'edge' if c > 0.1 else 'wet' if MOSS[i] > 150 else 'meadow' if GRASS[i] > 90 else None


# ---- what is taken (clutter.js): trunks, the clutter, the forest floor's things -------------------------------------
G = 8; taken = {}


def take(x, z, r): taken.setdefault((floor(x / G), floor(z / G)), []).append((x, z, r))


def free(x, z, r):
    ci, cj = floor(x / G), floor(z / G)
    for j in (cj - 1, cj, cj + 1):
        for i in (ci - 1, ci, ci + 1):
            for ox, oz, orr in taken.get((i, j), ()):
                if hypot(ox - x, oz - z) < r + orr: return False
    return True


def open_(x, z):
    if x < x0 + 2 or z < z0 + 2 or x > x1 - 2 or z > z1 - 2: return False
    i = jsround((z - z0) / step) * nx + jsround((x - x0) / step)
    return ROCK[i] < 60 and ROAD[i] < 12 and SAND[i] < 12


for tx, tz, ts, _ in trees: take(tx, tz, 0.45 * ts)
craw = open(os.path.join(FLORA, flora['clutter']['file']), 'rb').read(); ckinds = flora['clutter']['kinds']
for i in range(len(craw) // 7):
    xd, zd, s20, k, _ = struct.unpack_from('<hhBBB', craw, i * 7)
    take(xd / 10, zd / 10, ROOM.get(ckinds[k], 0.5) * s20 / 20)
Hh = lambda i, k: hash3(i, k, 7, 3)


def lay(kind, x, z, s):
    room = ROOM[kind] * s
    if not open_(x, z) or not free(x, z, room): return
    sp = SPREAD[kind] * s; h = hi = height(x, z)
    for a in range(6):
        e = height(x + math.cos(a * 1.047) * sp, z + math.sin(a * 1.047) * sp); h = min(h, e); hi = max(hi, e)
    if hi - h > sp * 0.45: return
    take(x, z, room)


for i, (tx, tz, ts, kind) in enumerate(trees):
    if kind == 'palm': continue
    def around(salt, d0, d1):
        a = Hh(i, salt) * math.pi * 2; r = (d0 + (d1 - d0) * Hh(i, salt + 3)) * ts
        return tx + math.cos(a) * r, tz + math.sin(a) * r
    if Hh(i, 10) < (0.16 if kind == 'pine' else 0.07 if kind == 'oak' else 0): lay('roots', *around(12, 1.5, 1.9), 0.8 + 0.5 * Hh(i, 13))
    if Hh(i, 20) < 0.05: lay('stump', *around(22, 3, 6.5), 0.75 + 0.55 * Hh(i, 23))
    if Hh(i, 30) < 0.14: lay('twigs', *around(32, 1.6, 4.5), 0.8 + 0.7 * Hh(i, 33))
    if Hh(i, 40) < (0.2 if kind in ('swamp', 'fey') else 0.11): lay('mosspatch', *around(42, 1.4, 3.2), 0.8 + 0.6 * Hh(i, 43))
    if Hh(i, 50) < 0.05: lay('mosspatch', *around(52, 1.4, 3.5), 0.7 + 0.5 * Hh(i, 53))
occupied = lambda x, z, r: not free(x, z, r)

# ---- the village's solids: nothing sown inside a wall, a well, a bench ----------------------------------------------
pl = json.load(open(PLACE)); ox, oz = pl.get('origin', [0, 0])[:2]
boxes = []
for s in pl.get('solids', []):
    a = math.radians(s[4] if len(s) > 4 else 0)
    boxes.append((s[0] + ox, s[1] + oz, s[2] + 0.3, s[3] + 0.3, math.cos(a), math.sin(a)))
bx0, bx1 = min(b[0] - b[2] - b[3] for b in boxes), max(b[0] + b[2] + b[3] for b in boxes)
bz0, bz1 = min(b[1] - b[2] - b[3] for b in boxes), max(b[1] + b[2] + b[3] for b in boxes)


def in_solid(x, z):
    if x < bx0 or x > bx1 or z < bz0 or z > bz1: return False
    for cx, cz, hx, hz, ca, sa in boxes:
        dx, dz = x - cx, z - cz
        if abs(dx * ca - dz * sa) < hx and abs(dx * sa + dz * ca) < hz: return True
    return False


# ---- the sowing (herbs.js: made) ------------------------------------------------------------------------------------
p0, p1 = math.ceil((x0 + 4) / PLOT), floor((x1 - 4) / PLOT) - 1
q0, q1 = math.ceil((z0 + 4) / PLOT), floor((z1 - 4) / PLOT) - 1
N = CELL // PLOT
out = bytearray(); counts = [0] * len(KINDS); meant = placed_cells = 0
per_cell = {}   # (i, j) -> [what the rule means to sow (before the checks of each spot), what stands]
solid_out = 0
for cj in range(floor(q0 / N), floor(q1 / N) + 1):
    for ci in range(floor(p0 / N), floor(p1 / N) + 1):
        got = []; want = 0
        for pj in range(cj * N, (cj + 1) * N):
            for pi in range(ci * N, (ci + 1) * N):
                if pi < p0 or pi > p1 or pj < q0 or pj > q1: continue
                mx, mz = (pi + 0.5) * PLOT, (pj + 0.5) * PLOT
                where = place(mx, mz)
                if not where: continue
                lst = COMMUNITIES[where]
                wx = mx + (noise(mx * 0.05, mz * 0.05, 11) - 0.5) * 30; wz = mz + (noise(mx * 0.05, mz * 0.05, 12) - 0.5) * 30
                thick_of, of = lst[floor(noise(wx * 0.022, wz * 0.022, len(where) * 7) * len(lst) * 0.999)]
                thick = max(0, (noise(mx * 0.035, mz * 0.035, 21) * 0.7 + noise(mx * 0.13, mz * 0.13, 22) * 0.3 - 0.46) / 0.3)
                n = jsround(thick_of * min(1, thick)); want += n
                for p in range(n):
                    x, z = (pi + hash2(pi * 53 + p, pj, 31)) * PLOT, (pj + hash2(pi, pj * 53 + p, 32)) * PLOT
                    if place(x, z) != where: continue
                    pick = hash2(pi + p * 3, pj - p * 5, 33); kid = of[-1][0]
                    for k, share in of:
                        if pick < share: kid = k; break
                        pick -= share
                    if occupied(x, z, 0.3): continue
                    s = (0.72 + 0.4 * noise(x * 0.4, z * 0.4, 41)) * (0.88 + 0.24 * hash2(pi - p, pj + p, 34))
                    got.append((x, z, s, hash2(pi + p, pj + p * 7, 35), KI[kid]))
                if where == 'meadow' and noise(mx * 0.03, mz * 0.03, 77) * 0.75 + noise(mx * 0.11, mz * 0.11, 78) * 0.25 > 0.66:
                    want += 4
                    for p in range(4):
                        x, z = (pi + hash2(pi * 59 + p, pj, 61)) * PLOT, (pj + hash2(pi, pj * 59 + p, 62)) * PLOT
                        if place(x, z) != 'meadow' or occupied(x, z, 0.3): continue
                        if any(hypot(o[0] - x, o[1] - z) < 0.45 for o in got): continue
                        got.append((x, z, 0.85 + 0.3 * hash2(pi - p, pj + p, 63), hash2(pi + p, pj + p * 7, 64), KI['flax']))
        stand = 0
        for x, z, s, turn, ki in got:
            if in_solid(x, z): solid_out += 1; continue
            out += struct.pack('<hhBBB', jsround(x * 10), jsround(z * 10), max(1, min(255, jsround(s * 100))), ki, floor(turn * 256) & 255)
            counts[ki] += 1; stand += 1
        meant += want
        if want: per_cell[(ci, cj)] = (want, len(got), stand)

count = len(out) // 7
print(f'plants: {count} tufts, {len(out)} bytes; the rule meant {meant} before each spot was looked at; {solid_out} left out in the village\'s solids')
print('per kind:', {k: counts[i] for i, k in enumerate(KINDS)})
for want in ((0, 0), (300, -300), (900, -600)):   # three cells for the report: the one that holds the spot
    c = (floor(want[0] / CELL), floor(want[1] / CELL)); print(f'  cell {c} (holds {want}): meant, by the rule, written =', per_cell.get(c, (0, 0, 0)))
best = sorted(per_cell.items(), key=lambda kv: -kv[1][1])[:3]
print('  the three fullest cells:', best)
if count > MAX_COUNT or len(out) > MAX_BYTES: sys.exit('plants: too many; nothing written (thin by a rule the user agrees to)')
f = os.path.join(FLORA, 'plants.bin'); open(f, 'wb').write(out); os.chmod(f, 0o644)
# what stands in the way (the house and the client read the same numbers: one walks round these, through the rest).
# Radii in metres for scale 1 (a tree's scale: flora.js, t.s; the clutter's: the record's size), where a knee meets it.
#   tree     the trunk. The client grows the trees (ez-tree) and scales each kind to its height, so the trunk is not
#            in any file: preset radius (presets/data.js, branch.radius[0]) x kind height (flora.js KINDS) / the
#            grown tree's height (estimated from the preset's branch lengths), the mean of the kind's presets.
#            pine 1.05/52 and 1.27/67 x 17; oak 1.41/50 and 3.0/80 x 13; fey (aspen) 0.72/55 and 1.11/85 x 11;
#            swamp (ash large) 3.03/80 x 12; dead (oak medium) 1.41/50 x 10; palm (ash medium) 2.0/65 x 9
#   boulder  clutter.js rockGeometry: a sphere of radius 0.72 + 0.55 n (n about 0.5: 1.0), 1.25 x 1 wide, sunk 0.18:
#            half-widths 1.25 and 1.0 at the ground; one circle between them
#   cliff    rockGeometry shape [1.35, 1.45, 0.5]: a wall 1.35 to either side along its turn, 0.5 thick: r is half the
#            thickness, len the half-length to its ends (along (cos turn, -sin turn), as the log)
#   log      clutter.js: a cylinder 0.22..0.28 thick, 4.5 long (the scanned trunk: 0.14 x 1.48 thick, 1.52 x 1.48 half)
#   stone    the scans rock_07 / rock_09 at their largest side = size: 0.45 / 0.23 of it high, a tenth sunk; the
#            largest (0.8) stands 0.28 m over the ground: none reaches 0.35 m, so min lies above every size (none blocks)
flora['solid'] = {
    'tree': {'pine': 0.33, 'oak': 0.43, 'fey': 0.15, 'swamp': 0.45, 'dead': 0.28, 'palm': 0.28},
    'clutter': {'boulder': {'r': 1.0}, 'cliff': {'r': 0.5, 'len': 1.35}, 'log': {'r': 0.27, 'len': 2.25}, 'stone': {'r': 0.3, 'min': 1.0}},
    'note': 'metres at scale 1; len: half-length to the ends along (cos turn, -sin turn); tools/bake/plants.py says where each number is from',
}
flora['plants'] = {'file': 'plants.bin', 'count': count, 'kinds': KINDS,
                   'record': 'i16 x dm, i16 z dm, u8 scale*100, u8 kind, u8 turn/256', 'tool': 'tools/bake/plants.py'}
f = os.path.join(FLORA, 'flora.json'); json.dump(flora, open(f, 'w'), indent=1); os.chmod(f, 0o644)
