#!/usr/bin/env python3
"""Shapes the land for Genesis grown like an old town (tbuuol 2026-12-13; plan /state/log/lwq-genesis-ausbau-plan-
2026-12-13.md, "T Gelände"): a square core at 7 m, the noble quarter raised to 11 m north of it, the lower town
let down to 4 m east of it, the harbour falling from 7 m to a quay at 2 m in the south, the river moved east (its
old slanting bed filled) so that it stays the hard edge of the town. Water is ground below the sea's level.

    python3 tools/bake/shape_genesis.py     rewrites content/core/world/ground.bin, land.bin, content/core/flora/
                                            trees.bin, clutter.bin, plants.bin (filtered from the originals; flora.json's counts), notes itself in ground.json

It always starts from the land as it was before it ever ran (kept once in /root/lwq-shape-bak-1213/), so running it
again gives the same result. clutter.py and plants.py are NOT run again (a new clutter.py run moves every boulder and
the ore veins lose theirs): the originals are filtered here instead."""
import json, os, shutil, struct
import numpy as np
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
WORLD = os.path.join(ROOT, 'content', 'core', 'world')
FLORA = os.path.join(ROOT, 'content', 'core', 'flora')
BAK = '/root/lwq-shape-bak-1213'
FILES = [(WORLD, 'ground.bin'), (WORLD, 'land.bin'), (WORLD, 'ground.json'), (FLORA, 'trees.bin'), (FLORA, 'clutter.bin'),
         (FLORA, 'plants.bin'), (FLORA, 'flora.json')]
if not os.path.isdir(BAK):
    os.makedirs(BAK)
    for d, f in FILES: shutil.copy2(os.path.join(d, f), os.path.join(BAK, f))
    print('kept the land as it was in', BAK)

meta = json.load(open(os.path.join(BAK, 'ground.json')))
nx, nz, step, base, sea = meta['nx'], meta['nz'], meta['step'], meta['base'], meta['sea']
x0, z0 = meta['extent'][0], meta['extent'][1]
H0 = base + np.fromfile(os.path.join(BAK, 'ground.bin'), dtype='<u2').astype(np.float64).reshape(nz, nx) / 100.0
land = np.fromfile(os.path.join(BAK, 'land.bin'), dtype=np.uint8).reshape(nz, nx, 2).copy()
X, Z = np.meshgrid(x0 + np.arange(nx) * step, z0 + np.arange(nz) * step)
M = 1.0 / step   # cells a metre

# ---- the plan's numbers ----------------------------------------------------------------------------------------------
CORE = [(554, -200), (1026, -200), (1026, 120), (554, 120)]
NOBLE = [(554, -350), (1026, -350), (1026, -200), (554, -200)]
LOWER = [(1026, -350), (1180, -350), (1212, -318), (1222, -50), (1196, 10), (1150, 50), (1026, 50)]
HARBOUR = [(580, 120), (1000, 120), (1000, 199), (580, 199)]   # flat 2.0 to z 198 (the quay edge), sea from z 199
UPSTREAM = [(680, -480), (822, -420), (860, -392)]   # the river above the join: stays as it is
NEW_RIVER = [(860, -392), (905, -385), (960, -380), (1040, -380), (1120, -382), (1190, -372), (1236, -340), (1252, -280),
             (1254, -200), (1252, -120), (1246, -50), (1228, 10), (1200, 50), (1172, 80), (1162, 120)]
OLD_BED = [(880, -372), (905, -355), (960, -318), (1012, -276), (1060, -236), (1100, -196), (1124, -150), (1143, -104),
           (1162, -62), (1176, -20), (1173, 20), (1168, 60)]
HALF, BED, BANK = 12.0, -2.5, 3.0          # water half width, its floor, banks 1:3
BLEND = {'core': 15.0, 'noble': 20.0, 'lower': 15.0, 'harbour': 15.0}


def inside(poly):
    """cells inside a polygon (even-odd rule)"""
    res = np.zeros(X.shape, bool)
    n = len(poly)
    for i in range(n):
        (ax, az), (bx, bz) = poly[i], poly[(i + 1) % n]
        if az == bz: continue
        cond = (Z >= min(az, bz)) & (Z < max(az, bz))
        xc = ax + (Z - az) * (bx - ax) / (bz - az)
        res ^= cond & (X < xc)
    return res


def to_line(pts):
    """metres from every cell to a polyline"""
    d = np.full(X.shape, np.inf)
    for (ax, az), (bx, bz) in zip(pts[:-1], pts[1:]):
        vx, vz = bx - ax, bz - az; L2 = vx * vx + vz * vz
        t = np.clip(((X - ax) * vx + (Z - az) * vz) / L2, 0, 1)
        d = np.minimum(d, np.hypot(X - ax - t * vx, Z - az - t * vz))
    return d


water0 = H0 < sea
d_new = to_line(NEW_RIVER)
d_old = to_line(OLD_BED)
d_up = to_line(UPSTREAM)

# ---- 1. the old bed filled: the water along it (not where the new one runs) and its banks, smoothed in from round
fill = water0 & (d_old < 45) & (d_old < d_up) & (d_new > HALF + 2) & (Z > -400)
fill = ndimage.binary_dilation(fill, iterations=int(10 * M)) & (d_new > HALF + 2) & (d_old < d_up)
H1 = H0.copy()
known = ~fill
H1[fill] = H0[known].mean()
ys, xs = np.nonzero(fill)
j0, j1, i0, i1 = ys.min() - 2, ys.max() + 3, xs.min() - 2, xs.max() + 3
sub, msk = H1[j0:j1, i0:i1], fill[j0:j1, i0:i1]
for _ in range(3000):   # Laplace: what is filled takes the mean of its four neighbours, the rest stays
    avg = 0.25 * (np.roll(sub, 1, 0) + np.roll(sub, -1, 0) + np.roll(sub, 1, 1) + np.roll(sub, -1, 1))
    sub[msk] = avg[msk]
H1[j0:j1, i0:i1] = sub
H1[fill] = np.maximum(H1[fill], sea + 0.6)   # no new puddles where the river was
print('old bed: %d cells filled' % int(fill.sum()))

# ---- 2. the quarters at their heights, the ramps in the gates
quarters = {'core': inside(CORE), 'noble': inside(NOBLE), 'lower': inside(LOWER), 'harbour': inside(HARBOUR)}
quarters['noble'] &= ~quarters['core']; quarters['lower'] &= ~(quarters['core'] | quarters['noble'])
quarters['harbour'] &= ~quarters['core']
T = np.full(X.shape, np.nan); Q = np.full(X.shape, -1, int)
names = list(quarters)
for qi, (q, m) in enumerate(quarters.items()):
    Q[m] = qi
T[quarters['core']] = 7.0
T[quarters['noble']] = 11.0
T[quarters['lower']] = 4.0
hm = quarters['harbour']
T[hm] = np.interp(Z[hm], [120, 123, 190, 199], [7.0, 7.0, 2.0, 2.0])
# north gate: from 7.0 at z -203 up to 11.0 at z -240, level across x 782..798 (and 7.0 in the gate itself)
ng = (X >= 782) & (X <= 798) & (Z <= -200) & (Z >= -240)
T[ng] = np.interp(-Z[ng], [200, 203, 240], [7.0, 7.0, 11.0])
# east gate: from 7.0 at x 1029 down to 4.0 at x 1060, across z -48..-32
eg = (Z >= -48) & (Z <= -32) & (X >= 1026) & (X <= 1060)
T[eg] = np.interp(X[eg], [1026, 1029, 1060], [7.0, 7.0, 4.0])
city = ~np.isnan(T)
# outside: to the land as it was within BLEND metres (the nearest town cell's height, smoothly)
dist, (jj, ii) = ndimage.distance_transform_edt(~city, return_indices=True)
dist = dist * step
edgeH = T[jj, ii]; edgeQ = Q[jj, ii]
B = np.array([BLEND[n] for n in names])[np.clip(edgeQ, 0, len(names) - 1)]
k = np.clip(1 - dist / B, 0, 1); k = k * k * (3 - 2 * k)
H2 = np.where(city, T, H1 + (edgeH - H1) * k)

# ---- 3. the sea before the quay: at least 2.5 m deep from z 199 out to z 270 (its sides fade over 15 m)
fx = np.clip(np.minimum(X - (580 - 15), (1000 + 15) - X) / 15, 0, 1)
qs = (Z >= 199) & (Z <= 270) & (fx > 0)
H3 = H2.copy()
H3[qs] = H2[qs] + (np.minimum(H2[qs], BED) - H2[qs]) * fx[qs]

# ---- 4. the new river: floor -2.5, the banks 1:3 up to where they meet the land; the town keeps its heights (its
# walls hold it), but where the water itself is meant to run, the water wins
bank = BED + np.maximum(0, d_new - (HALF - (sea - BED) * BANK)) / BANK
protect = city   # the bank runs right up to a quarter's edge (the noble's north wall stands on it: a retaining wall)
cut = (~protect) | (d_new <= HALF)
H4 = np.where(cut, np.minimum(H3, bank), H3)
lost = city & (d_new <= HALF)
if lost.any():
    ys, xs = np.nonzero(lost)
    print('NOTE: the river runs through town ground: %d cells, x %.0f..%.0f z %.0f..%.0f (%s)' % (
        lost.sum(), X[ys, xs].min(), X[ys, xs].max(), Z[ys, xs].min(), Z[ys, xs].max(),
        ', '.join(sorted({names[q] for q in Q[ys, xs] if q >= 0}))))

# ---- the checks: the new river one water from its upper end to the sea; nothing of the old bed left wet
water = H4 < sea
lab, _ = ndimage.label(water, structure=np.ones((3, 3)))
def cell(x, z): return int(round((z - z0) / step)), int(round((x - x0) / step))
up, mid, down, open_sea = lab[cell(860, -392)], lab[cell(1254, -200)], lab[cell(1162, 120)], lab[cell(790, 300)]
print('river: upper end, middle, lower end, the sea in one water:', up == mid == down == open_sea and up > 0)
wet_old = water & (d_old < 30) & (d_new > HALF + 4) & (Z > -400) & (Z < 60)
print('old bed still wet: %d cells' % int(wet_old.sum()))
for n, m in quarters.items():
    v = H4[m & ~ng & ~eg]
    print(f'{n}: {v.min():.2f} .. {v.max():.2f} m over {m.sum()} cells')
dw = ndimage.distance_transform_edt(~water) * step
print('lower town: nearest water %.1f m from its edge' % float(dw[quarters['lower']].min()))
for x in (600, 700, 800, 860, 900, 960, 1000, 1020):
    j, i = cell(x, -352)
    print(f'  noble north wall x {x}: ground z -352 {H4[j, i]:.2f}, z -351.5 {(0.75 * H4[j, i] + 0.25 * H4[j + 1, i]):.2f}, z -350 {H4[j + 1, i]:.2f}, z -354 {H4[j - 1, i]:.2f}')
for n, (x, z) in {'north gate foot': (790, -204), 'north gate mid': (790, -222), 'north gate top': (790, -240),
                  'east gate top': (1030, -40), 'east gate mid': (1044, -40), 'east gate foot': (1060, -40)}.items():
    j, i = cell(x, z); print(f'  {n} ({x}, {z}): {H4[j, i]:.2f} m')

# ---- write: ground, land (no road under water); trees, clutter, plants filtered from the originals
np.clip(np.round((H4 - base) * 100), 0, 65535).astype('<u2').tofile(os.path.join(WORLD, 'ground.bin'))
land[water, 1] = 0
land.tofile(os.path.join(WORLD, 'land.bin'))
clear3 = ndimage.binary_dilation(city, iterations=int(np.ceil(3 * M)))
flora = json.load(open(os.path.join(BAK, 'flora.json')))   # the counts as they were, then this filter's
REC = {'trees': [('x', '<i2'), ('z', '<i2'), ('s', 'u1'), ('k', 'u1')],
       'clutter': [('x', '<i2'), ('z', '<i2'), ('s', 'u1'), ('k', 'u1'), ('r', 'u1')],
       'plants': [('x', '<i2'), ('z', '<i2'), ('s', 'u1'), ('k', 'u1'), ('r', 'u1')]}
for name, dt in REC.items():   # the originals, filtered: nothing in the water or the town + 3 m, the rest unchanged
    raw = np.fromfile(os.path.join(BAK, name + '.bin'), dtype=np.dtype(dt))
    tj = np.clip(np.round((raw['z'] / 10.0 - z0) / step).astype(int), 0, nz - 1)
    ti = np.clip(np.round((raw['x'] / 10.0 - x0) / step).astype(int), 0, nx - 1)
    keep = ~(clear3[tj, ti] | (H4[tj, ti] < sea + 0.1))
    raw[keep].tofile(os.path.join(FLORA, name + '.bin'))
    flora[name]['count'] = int(keep.sum())
    print('%s: %d of %d kept (%d in the water or the town)' % (name, keep.sum(), len(raw), (~keep).sum()))
json.dump(flora, open(os.path.join(FLORA, 'flora.json'), 'w'), indent=1)

meta['shaped'] = {'tool': 'tools/bake/shape_genesis.py', 'plan': 'lwq-genesis-ausbau-plan-2026-12-13.md',
                  'quarters': {'core': [CORE, 7.0], 'noble': [NOBLE, 11.0], 'lower': [LOWER, 4.0], 'harbour': [HARBOUR, '7 -> 2']},
                  'river': NEW_RIVER, 'old_bed': OLD_BED,
                  'clear': [CORE, NOBLE, LOWER, HARBOUR], 'clear_margin': 3.0}
json.dump(meta, open(os.path.join(WORLD, 'ground.json'), 'w'), indent=1)
for d, f in FILES: os.chmod(os.path.join(d, f), 0o644)
