#!/usr/bin/env python3
"""Bakes the Spider Cave: content/core/places/spidercave.json.

    python3 tools/bake/cave.py

The cave lies under the map, under its own entrance (the user's order): the old game's way down was the hole in
Greenwood at [-290, -20] (tools/bake/old/levels/world.json `links`: "You climb down into the dark"), from where it
carried one off to a place in the mountains. Here the mouth is that very spot, and the rooms lie in the hill behind it.
The ground rises to the south there (21.6 m at the mouth, 24 m sixty metres on) and falls to the west, so the way in
goes south, into the hill, and the rooms lie under the high ground.

What is written (all axis parallel, heights absolute):
  cave    {mouth {at, dir, into, hole}, rooms [{id, rect, y, h}], tunnels [{id, rect, y | [y0, y1], along, h}]}: the
          plan, for whoever draws the rock (the client's cave.js) and puts the creatures (rules/creatures.json)
  floors  the rooms flat, the tunnels as ramps (y0 at the low coordinate, y1 at the high one)
  holes   the mouth: the stretch of the way down that is open to the sky
  solids  with a height range each: the rock round every room and tunnel, open exactly where two of them join

Checks, on any of which nothing is written: every roof at least ROOF under the ground above it at every point (the
way down from the mouth excepted: its roof comes up to the surface by its nature; it must be under the ground by
COVER where the hole ends); every floor a metre over the sea; no floor over another within 2.2 m; everything one
walks on is reached from the ground before the mouth in steps of at most 0.5 m with a body's room, past the solids
(the standing rule replayed on a grid); no trunk or rock at the mouth.

Also written, before the checks, for the one who places the creatures: /tmp/r5-cave.json (in the build chroot)."""
import json, math, os, sys
from collections import deque

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import places as P
import importlib.util
_spec = importlib.util.spec_from_file_location('lwq_site', os.path.join(HERE, 'site.py'))   # tools/bake/site.py: flora()
S = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(S)

ROOT = os.path.join(HERE, '..', '..')
PLACES = os.path.join(ROOT, 'content', 'core', 'places')
SEA = json.load(open(os.path.join(ROOT, 'content', 'core', 'world', 'ground.json')))['sea']
ROOF = 3.0             # rock over every roof, at least
COVER = 0.3            # rock over the way down where the open hole ends
T = 0.6                # a wall's thickness
STEP = 0.5             # the standing rule: onto a surface no higher than this above the feet
SEG = 2.0              # a ramp's walls are cut into stretches of this length (their height ranges follow the ramp)
CELL, BODY = 0.25, 0.3

# ---- the plan --------------------------------------------------------------------------------------------------------
MOUTH = (-290.0, -20.0)            # the old game's hole
# rooms: id, name, x0, z0, x1, z1, floor, clear height
ROOMS = [
    ('ante',    'Antechamber',        -297.0,  4.0, -283.0, 16.0, 14.4, 3.6),
    ('west',    'Web Chamber',        -321.0,  3.0, -307.0, 17.0, 14.4, 3.4),
    ('east',    'Bone Chamber',       -275.0,  4.0, -262.0, 16.0, 14.4, 3.4),
    ('gallery', 'Long Gallery',       -318.0, 24.0, -262.0, 30.0, 12.8, 4.0),
    ('nest',    'Nest Chamber',       -324.0, 38.0, -304.0, 54.0, 11.6, 4.5),
    ('hall',    "Broodmother's Hall", -294.0, 40.0, -272.0, 66.0, 10.8, 8.0),
]
# tunnels: id, x0, z0, x1, z1, height at the low coordinate, at the high one, along, clear height
TUNNELS = [
    ('down',      -291.6, -20.0, -288.4,  4.0, 21.6, 14.4, 'z', 3.0),     # the way down from the mouth: 30 %
    ('to_west',   -307.0,  8.7, -297.0, 11.3, 14.4, 14.4, 'x', 2.6),
    ('to_east',   -283.0,  8.7, -275.0, 11.3, 14.4, 14.4, 'x', 2.6),
    ('to_gallery', -291.5, 16.0, -288.5, 24.0, 14.4, 12.8, 'z', 3.0),     # 20 %
    ('to_nest',   -315.5, 30.0, -312.7, 38.0, 12.8, 11.6, 'z', 2.8),      # 15 %
    ('to_hall',   -281.6, 30.0, -278.4, 40.0, 12.8, 10.8, 'z', 3.0),      # 20 %
    ('nest_hall', -304.0, 46.0, -294.0, 48.8, 11.6, 10.8, 'x', 2.8),      # 8 %: the brood's own way to their mother
]
BROODHALL, NEST = 'hall', 'nest'


def fail(lines):
    print('\n'.join(lines)); raise SystemExit('cave: nothing baked')


def bake():
    G = P.ground_at
    r2 = lambda v: round(v, 2)
    bad = []
    parts = [{'id': i, 'rect': (x0, z0, x1, z1), 'y': (y, y), 'along': 'x', 'h': h, 'room': True} for i, _, x0, z0, x1, z1, y, h in ROOMS] + \
            [{'id': i, 'rect': (x0, z0, x1, z1), 'y': (y0, y1), 'along': al, 'h': h, 'room': False} for i, x0, z0, x1, z1, y0, y1, al, h in TUNNELS]

    def height(p, x, z):
        x0, z0, x1, z1 = p['rect']; y0, y1 = p['y']
        t = (x - x0) / (x1 - x0) if p['along'] == 'x' else (z - z0) / (z1 - z0)
        return y0 + (y1 - y0) * min(1, max(0, t))

    # ---- the hole: the way down is open to the sky until its roof is under the ground by COVER
    down = next(p for p in parts if p['id'] == 'down')
    dx0, dz0, dx1, dz1 = down['rect']
    z = dz0
    while z < dz1 and max(height(down, x, z) + down['h'] - G(x, z) for x in (dx0, (dx0 + dx1) / 2, dx1)) > -COVER: z += 0.1
    hole = [dx0, dz0, dx1, r2(z)]
    top = [G(x, dz0) for x in (dx0, (dx0 + dx1) / 2, dx1)]
    if max(abs(t - down['y'][0]) for t in top) > 0.2: bad.append(f"the way down starts at {down['y'][0]}, the ground there is {min(top):.2f} to {max(top):.2f}")
    slope = max(abs(G(x + 1, zz) - G(x - 1, zz)) / 2 for x in (dx0, dx1) for zz in (dz0, hole[3])) , max(abs(G(x, zz + 1) - G(x, zz - 1)) / 2 for x in (dx0, dx1) for zz in (dz0, hole[3]))
    if max(slope) > 0.35: bad.append(f'the ground at the mouth slopes {max(slope) * 100:.0f} %')

    # ---- for the one who places the creatures (early: before the checks)
    xs = [v for p in parts for v in (p['rect'][0], p['rect'][2])]; zs = [v for p in parts for v in (p['rect'][1], p['rect'][3])]
    lo = min(min(p['y']) for p in parts); hi = max(max(p['y']) + p['h'] for p in parts if p['room'])
    revive = [MOUTH[0], MOUTH[1] - 8.0]
    zone = {'rect': [min(xs) - 2, dz1, max(xs) + 2, max(zs) + 2], 'y': [r2(lo - 0.5), r2(hi)]}     # from where the way down ends: the cave proper, by height
    early = {'mouth': list(MOUTH), 'revive': revive, 'zone': zone,
             'rooms': [{'id': i, 'name': n, 'rect': [x0, z0, x1, z1], 'y': y, 'h': h} for i, n, x0, z0, x1, z1, y, h in ROOMS],
             'broodhall': BROODHALL, 'nest': NEST, 'box': [min(xs) - 2, min(zs) - 10, max(xs) + 2, max(zs) + 2]}
    tmp = '/tmp/r5-cave.json'
    open(tmp, 'w').write(json.dumps(early, indent=1) + '\n'); os.chmod(tmp, 0o644)

    # ---- roofs under the ground, floors over the sea, no floor over another
    depth = {}
    for p in parts:
        x0, z0, x1, z1 = p['rect']; least = 99
        nx, nz = int((x1 - x0) / 0.5) + 1, int((z1 - z0) / 0.5) + 1
        for i in range(nx + 1):
            for j in range(nz + 1):
                x, zz = min(x1, x0 + i * 0.5), min(z1, z0 + j * 0.5)
                if p['id'] == 'down' and zz < hole[3]: continue
                least = min(least, G(x, zz) - (height(p, x, zz) + p['h']))
        depth[p['id']] = least
        need = COVER if p['id'] == 'down' else ROOF
        if least < need - 1e-6: bad.append(f"{p['id']}: its roof is only {least:.2f} m under the ground (at least {need})")
        if min(p['y']) < SEA + 1: bad.append(f"{p['id']}: its floor at {min(p['y'])} is not a metre over the sea")
    for i, a in enumerate(parts):
        for b in parts[i + 1:]:
            ax0, az0, ax1, az1 = a['rect']; bx0, bz0, bx1, bz1 = b['rect']
            if min(ax1, bx1) - max(ax0, bx0) > 1e-6 and min(az1, bz1) - max(az0, bz0) > 1e-6: bad.append(f"{a['id']} and {b['id']} lie over each other")

    # ---- the walls: along every edge of every part, but where another part joins it
    solids = []
    def wall(x0, z0, x1, z1, lo, hi):
        if x1 - x0 < 0.02 or z1 - z0 < 0.02 or hi - lo < 0.05: return
        solids.append([r2((x0 + x1) / 2), r2((z0 + z1) / 2), r2((x1 - x0) / 2), r2((z1 - z0) / 2), 0, r2(hi - lo), [r2(lo), r2(hi)]])
    joins = []
    for p in parts:
        x0, z0, x1, z1 = p['rect']
        for side in 'wens':
            fixed = {'w': x0, 'e': x1, 'n': z0, 's': z1}[side]
            a0, a1 = (z0, z1) if side in 'we' else (x0, x1)
            gaps = []
            for q in parts:
                if q is p: continue
                qx0, qz0, qx1, qz1 = q['rect']
                other = {'w': qx1, 'e': qx0, 'n': qz1, 's': qz0}[side]          # q's edge that would meet this one
                b0, b1 = (qz0, qz1) if side in 'we' else (qx0, qx1)
                if abs(other - fixed) < 1e-6 and min(a1, b1) - max(a0, b0) > 0.5:
                    gaps.append((max(a0, b0), min(a1, b1)))
                    if p['id'] < q['id']: joins.append((p['id'], q['id'], side, max(a0, b0), min(a1, b1)))
            if p['id'] == 'down' and side == 'n': continue                        # the mouth itself
            cuts, at = [], a0
            for g0, g1 in sorted(gaps):
                if g0 > at: cuts.append((at, g0))
                at = max(at, g1)
            if at < a1: cuts.append((at, a1))
            for c0, c1 in cuts:
                n = max(1, math.ceil((c1 - c0) / SEG)) if p['y'][0] != p['y'][1] and ((side in 'we') == (p['along'] == 'z')) else 1
                for k in range(n):
                    s0, s1 = c0 + (c1 - c0) * k / n, c0 + (c1 - c0) * (k + 1) / n
                    if side in 'we': pts = [(fixed, s0), (fixed, s1)]; box = (fixed - T, s0, fixed, s1) if side == 'w' else (fixed, s0, fixed + T, s1)
                    else: pts = [(s0, fixed), (s1, fixed)]; box = (s0, fixed - T, s1, fixed) if side == 'n' else (s0, fixed, s1, fixed + T)
                    ys = [height(p, x, zz) for x, zz in pts]
                    top_ = max(ys) + p['h']
                    if p['id'] == 'down':                                          # beside the open way down the rock ends at the ground
                        top_ = min(top_, min(G(x, zz) for x, zz in pts))
                    wall(*box, min(ys) - 0.2, top_)
    # the head wall where the hole ends: the rock over the way down's roof, up to the ground (one cannot walk off the ground into the tunnel's roof)
    # (not needed as a solid: over the tunnel the ground is ground again, and under it the roof is the tunnel's own)

    # ---- the standing rule replayed: from the ground before the mouth, everything walkable is reached
    floors = []
    for p in parts:
        x0, z0, x1, z1 = p['rect']; y0, y1 = p['y']
        floors.append({'id': 'cave_' + p['id'], 'rect': [x0, z0, x1, z1], **({'y': r2(y0)} if y0 == y1 else {'y': [r2(y0), r2(y1)], 'along': p['along']})})
    bx0, bz0, bx1, bz1 = early['box']
    in_hole = lambda x, z: hole[0] <= x <= hole[2] and hole[1] <= z <= hole[3]
    def surfaces(x, z):
        out = [height(p, x, z) for p in parts if p['rect'][0] <= x <= p['rect'][2] and p['rect'][1] <= z <= p['rect'][3]]
        if not in_hole(x, z): out.append(G(x, z))
        return out
    def stand(x, z, y):
        c = [s for s in surfaces(x, z) if s <= y + STEP]
        return max(c) if c else None
    def blocked(x, z, y):
        for s in solids:
            if y + 1.8 <= s[6][0] or y + 0.3 >= s[6][1]: continue
            if math.hypot(max(abs(x - s[0]) - s[2], 0), max(abs(z - s[1]) - s[3], 0)) < BODY: return True
        return False
    start = (round(revive[0] / CELL), round(revive[1] / CELL)); y_start = G(*revive)
    seen = {start: y_start}; todo = deque([start])
    while todo:
        cx, cz = todo.popleft(); y = seen[(cx, cz)]
        for ddx, ddz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            n = (cx + ddx, cz + ddz); x, z = n[0] * CELL, n[1] * CELL
            if n in seen or not (bx0 <= x <= bx1 and bz0 <= z <= bz1): continue
            ny = stand(x, z, y)
            if ny is None or y - ny > STEP or blocked(x, z, ny): continue
            if abs(ny - G(x, z)) < 1e-9 and z > dz0 + 4: continue          # (the ground over the cave: not where this check has to go)
            seen[n] = ny; todo.append(n)
    for p in parts:
        x0, z0, x1, z1 = p['rect']; miss = total = 0
        x = x0 + BODY + 0.2
        while x <= x1 - BODY - 0.2:
            z = z0 + BODY + 0.2
            while z <= z1 - BODY - 0.2:
                total += 1; n = (round(x / CELL), round(z / CELL))
                if n not in seen or abs(seen[n] - height(p, n[0] * CELL, n[1] * CELL)) > 0.3: miss += 1
                z += 0.5
            x += 0.5
        if miss: bad.append(f"{p['id']}: {miss} of {total} spots on it are not reached from the mouth")

    # ---- nothing stands at the mouth
    trees, rocks, _ = S.flora()
    gone = 0                      # what stands in the hole itself goes with the ground (the client leaves out what grows in a hole)
    for x, z, r, *k in [(x, z, r) for x, z, r in trees] + rocks:
        if in_hole(x, z): gone += 1
        elif hole[0] - 0.5 - r < x < hole[2] + 0.5 + r and hole[1] - 3.0 - r < z < hole[3] + 0.5 + r: bad.append(f"a {'tree' if not k else k[0]} at ({x}, {z}) stands at the mouth's edge or in the way to it")
    for x, z, r, *k in [(x, z, r) for x, z, r in trees] + rocks:
        if math.hypot(x - revive[0], z - revive[1]) < r + 0.6: bad.append(f'the waking point {revive} is in a trunk or rock')
    if bad: fail(sorted(set(bad)))

    cave = {'mouth': {'at': list(MOUTH), 'dir': 0, 'into': [0, 1], 'hole': hole,
                      'note': 'dir in degrees, 0 = +z, 90 = +x (as a place\'s `rot` bearing); into = the same as a unit vector [x, z]. One walks in at `at` and down along `into`; the hole is the part of the way down open to the sky'},
            'rooms': [{'id': i, 'name': n, 'rect': [x0, z0, x1, z1], 'y': y, 'h': h} for i, n, x0, z0, x1, z1, y, h in ROOMS],
            'tunnels': [{'id': i, 'rect': [x0, z0, x1, z1], 'y': y0 if y0 == y1 else [y0, y1], 'along': al, 'h': h} for i, x0, z0, x1, z1, y0, y1, al, h in TUNNELS],
            'joins': [{'a': a, 'b': b, 'side': s, 'from': r2(f), 'to': r2(t)} for a, b, s, f, t in joins],
            'broodhall': BROODHALL, 'nest': NEST}
    p = {'id': 'spidercave', 'title': 'Spider Cave', 'origin': [0, 0],
         'note': "the Spider Cave under Greenwood, under its own mouth (the old game's hole at [-290, -20]); baked by tools/bake/cave.py (the client draws the rock from code)",
         'cave': cave, 'floors': floors, 'holes': [hole], 'solids': solids, 'doors': [], 'switches': [],
         'level': r2(G(*MOUTH)), 'baked_by': 'site.py'}
    path = os.path.join(PLACES, 'spidercave.json')
    open(path, 'w', encoding='utf-8').write(json.dumps(p, indent=1, ensure_ascii=False) + '\n'); os.chmod(path, 0o644)
    ipath = os.path.join(PLACES, 'index.json'); idx = json.load(open(ipath))          # read right before writing: others add themselves too
    if 'spidercave' not in idx['places']: idx['places'].append('spidercave')
    open(ipath, 'w', encoding='utf-8').write(json.dumps(idx, indent=1) + '\n'); os.chmod(ipath, 0o644)

    print(f"spidercave.json: mouth at {MOUTH} (ground {G(*MOUTH):.2f}), the hole {hole} ({hole[3] - hole[1]:.1f} m long); {len(floors)} floors, {len(solids)} solids, {len(joins)} joins")
    print(f"  extent x {min(xs)} .. {max(xs)} ({max(xs) - min(xs):.0f} m), z {min(zs)} .. {max(zs)} ({max(zs) - min(zs):.0f} m); floors {lo} .. {max(max(p['y']) for p in parts)}")
    for q in parts:
        x0, z0, x1, z1 = q['rect']; y0, y1 = q['y']
        run = (z1 - z0) if q['along'] == 'z' else (x1 - x0)
        print(f"  {q['id']:11s} {x1 - x0:5.1f} x {z1 - z0:5.1f}  floor {y0 if y0 == y1 else f'{y0} -> {y1} ({abs(y1 - y0) / run * 100:.0f} %)'}  clear {q['h']}  rock over its roof at least {depth[q['id']]:.2f}")
    print(f"  {gone} trees or rocks stood in the hole (they go with the ground)")
    print(f"  waking point {revive} (ground {G(*revive):.2f}); {tmp} written; index.json: {idx['places']}")


if __name__ == '__main__':
    bake()
