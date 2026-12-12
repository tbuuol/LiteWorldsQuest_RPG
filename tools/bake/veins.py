#!/usr/bin/env python3
"""Ore veins and quarry stone at the land's real rock (its big boulders) -> content/core/world/veins.json (world metres).
   python3 tools/bake/veins.py          place them anew (the same every time) and check
   python3 tools/bake/veins.py check    only check the file as it is
A vein stands at the edge of a big boulder of the clutter (content/core/flora), on ground one can stand on. Stone is
the most common and nearest, then copper, iron; tin the rarest and furthest out. Aborts on a bad vein."""
import json, math, os, struct, sys
from array import array

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'content', 'core', 'world', 'veins.json')
VILLAGE = (0.0, 0.0)
FAR = (100.0, 500.0)
RAID = (-55.0, 10.0, 55.0, 110.0)     # the field before the main gate (tools/bake/creatures.py)
APART = 25.0
DRY, GENTLE = 0.5, 0.45               # over the sea (m); rise per metre where one stands
ROCK = {'boulder': 1.0, 'cliff': 1.5}  # the room a rock takes by size 1 (m), as client/src/clutter.js takes it (ROOM)
BIG = 2.0                              # only a boulder of at least this size carries a vein (a cliff is a tilted slab: its edge is not known here)
STAND = 0.4                            # the vein's middle from the boulder's edge (m)
# kind: (how many, from the village at least, at most) -- tin the rarest and furthest
WANT = [('tin', 3, 330, 500), ('iron', 4, 240, 470), ('copper', 7, 140, 400), ('stone', 9, 100, 330)]

def world():
    W, F = os.path.join(ROOT, 'content', 'core', 'world'), os.path.join(ROOT, 'content', 'core', 'flora')
    g = json.load(open(os.path.join(W, 'ground.json')))
    h = array('H'); h.fromfile(open(os.path.join(W, 'ground.bin'), 'rb'), g['nx'] * g['nz'])
    fl = json.load(open(os.path.join(F, 'flora.json')))
    trees = [(x / 10, z / 10) for x, z, _s, _k in struct.iter_unpack('<hhBB', open(os.path.join(F, fl['trees']['file']), 'rb').read())]
    kinds = fl['clutter']['kinds']
    rocks = [(x / 10, z / 10, sz / 20, kinds[k]) for x, z, sz, k, _t in struct.iter_unpack('<hhBBB', open(os.path.join(F, fl['clutter']['file']), 'rb').read())
             if kinds[k] in ROCK]
    areas = json.load(open(os.path.join(ROOT, 'content', 'core', 'rules', 'creatures.json'))).get('areas', [])
    # (a grid of 16 m cells, so a spot only asks what is near it)
    grid = {}
    for i, (x, z, s, k) in enumerate(rocks): grid.setdefault(('r', int(x // 16), int(z // 16)), []).append(i)
    for i, (x, z) in enumerate(trees): grid.setdefault(('t', int(x // 16), int(z // 16)), []).append(i)
    return dict(g=g, h=h, trees=trees, rocks=rocks, areas=areas, grid=grid)

def near(w, what, x, z):
    cx, cz = int(x // 16), int(z // 16); src = w['rocks'] if what == 'r' else w['trees']
    return [src[i] for a in (-1, 0, 1) for b in (-1, 0, 1) for i in w['grid'].get((what, cx + a, cz + b), ())]

def ground_at(w, x, z):
    g = w['g']; st = g['step']
    fx, fz = (x - g['extent'][0]) / st, (z - g['extent'][1]) / st
    ix, iz = min(max(int(fx), 0), g['nx'] - 2), min(max(int(fz), 0), g['nz'] - 2)
    tx, tz = fx - ix, fz - iz
    v = lambda i, j: g['base'] + w['h'][j * g['nx'] + i] / 100.0
    return (v(ix, iz) * (1 - tx) + v(ix + 1, iz) * tx) * (1 - tz) + (v(ix, iz + 1) * (1 - tx) + v(ix + 1, iz + 1) * tx) * tz

def bad(w, v, others):
    """what is wrong with a vein (empty: nothing)"""
    g = w['g']; x, z = v['at']; out = []
    d = math.hypot(x - VILLAGE[0], z - VILLAGE[1])
    if not FAR[0] <= d <= FAR[1]: out.append(f'{d:.0f} m from the village')
    if not (g['extent'][0] + 5 < x < g['extent'][2] - 5 and g['extent'][1] + 5 < z < g['extent'][3] - 5): out.append('outside the world')
    if RAID[0] <= x <= RAID[2] and RAID[1] <= z <= RAID[3]: out.append('in the raid field')
    if ground_at(w, x, z) - g['sea'] < DRY: out.append('too near the sea')
    slope = math.hypot(ground_at(w, x + 1, z) - ground_at(w, x - 1, z), ground_at(w, x, z + 1) - ground_at(w, x, z - 1)) / 2
    if slope > GENTLE: out.append(f'steep ground ({slope:.2f})')
    # at real rock: a big one whose edge is where the vein stands; no other rock or tree in it
    by = [(math.hypot(x - rx, z - rz) - s * ROCK[k], s, k) for rx, rz, s, k in near(w, 'r', x, z)]
    if not any(abs(e - STAND) < 0.3 and s >= BIG and k == 'boulder' for e, s, k in by): out.append('no big rock beside it')
    if any(e < 0.2 for e, _s, _k in by): out.append('inside a rock')
    if any(math.hypot(x - tx, z - tz) < 1.0 for tx, tz in near(w, 't', x, z)): out.append('in a tree')
    for a in w['areas']:
        if math.hypot(x - a['at'][0], z - a['at'][1]) < a['r'] / 2: out.append(f'inside the inner half of the {a["kind"]} area at {a["at"]}')
    for o in others:
        if math.hypot(x - o['at'][0], z - o['at'][1]) < APART: out.append(f'only {math.hypot(x - o["at"][0], z - o["at"][1]):.0f} m from {o["id"]}')
    return out

def place(w):
    # every big rock, each with the first of eight sides where one can stand; nearest the village first
    spots = []
    for rx, rz, s, k in sorted(w['rocks'], key=lambda r: (round(math.hypot(r[0], r[1]), 1), r[0], r[1])):
        if k != 'boulder' or s < BIG or not FAR[0] - 5 <= math.hypot(rx, rz) <= FAR[1] + 5: continue
        home = math.atan2(-rx, -rz)   # the side toward the village first: the way one comes
        for i in range(8):
            a = home + (i + 1) // 2 * (math.pi / 4) * (1 if i % 2 else -1)
            r = s * ROCK[k] + STAND
            v = {'at': [round(rx + math.sin(a) * r, 1), round(rz + math.cos(a) * r, 1)], 'yaw': round(a, 3)}
            if not bad(w, v, []): spots.append(v); break
    out = []
    for kind, n, lo, hi in WANT:
        # spread round the village: the ring cut in n sectors, in each the nearest free spot of the ring
        got = 0
        for sector in range(n * 3):
            if got == n: break
            a0 = (sector % n + (0.37 if kind in ('tin', 'copper') else 0.0) + (sector // n) * 0.5) / n * 2 * math.pi
            best = None
            for v in spots:
                x, z = v['at']; d = math.hypot(x, z)
                if not lo <= d <= hi or bad(w, v, out): continue
                off = abs((math.atan2(x, z) - a0 + math.pi) % (2 * math.pi) - math.pi)
                if off > math.pi / n: continue
                if best is None or d < best[0]: best = (d, v)
            if best:
                out.append({'id': '', 'kind': kind, **best[1]}); got += 1
        if got < n: print(f'veins: only {got} of {n} {kind} (too little rock there)')
    out.sort(key=lambda v: (['stone', 'copper', 'iron', 'tin'].index(v['kind']), math.hypot(*v['at'])))
    for i, v in enumerate(out): v['id'] = f'v{i + 1}'
    return [{'id': v['id'], 'kind': v['kind'], 'at': v['at'], 'yaw': v['yaw']} for v in out]

def main():
    w = world()
    if len(sys.argv) > 1 and sys.argv[1] == 'check':
        veins = json.load(open(OUT))
    else:
        veins = place(w)
    wrong = 0
    for i, v in enumerate(veins):
        b = bad(w, v, veins[:i])
        if v['kind'] not in ('stone', 'copper', 'iron', 'tin'): b.append('unknown kind')
        d = math.hypot(*v['at'])
        print(f'{v["id"]:>4} {v["kind"]:<6} at {v["at"]}: {d:.0f} m out, {ground_at(w, *v["at"]) - w["g"]["sea"]:.1f} m over the sea' + (': ' + '; '.join(b) if b else ''))
        wrong += bool(b)
    if wrong: sys.exit(f'veins: {wrong} bad, nothing written')
    print('veins:', {k: sum(1 for v in veins if v['kind'] == k) for k in ('stone', 'copper', 'iron', 'tin')}, 'of', sum(1 for r in w['rocks'] if r[2] >= BIG and r[3] == 'boulder'), 'big boulders')
    if len(sys.argv) == 1:
        json.dump(veins, open(OUT, 'w'), indent=1); os.chmod(OUT, 0o644)

if __name__ == '__main__':
    main()
