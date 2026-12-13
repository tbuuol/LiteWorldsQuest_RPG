#!/usr/bin/env python3
"""Bakes one place from its description: content/core/places/<id>.json from tools/bake/sites/<id>.py.

    python3 tools/bake/site.py raidercamp [another ...]     (each place on its own; one that fails its checks is not
                                                             written, is taken out of index.json, and the next goes on)

A description is a Python file with SITE = {...}: the place as an author writes it, with the parts places.py knows
(origin, fence with gates, huts, fire, well, forge, props, paths) and

  shelters   [{pos: [x, z], rot: deg}]: an open shelter built of "blocks" (four timber posts, a roof of thatch, a back
             wall of bark, a plank bed), turned by "rot" or so that its open front looks to the point "to": a roof
             and a bed where there is no house (a tent is a prop of its own, see props)
  blocks     [{box: [cx, cz, hx, hz, deg], y: [lo, hi], mat}]: boxes the client simply draws, at absolute heights; an
             author may give y as heights above the ground at the box ("up": [lo, hi]) and this script makes them absolute
  foes       [{id, kind, at: [x, z], leash, back}]: who stands there to be fought (kinds: rules/foes.json "kinds")
  props      besides places.py's kinds the pieces the client draws for any place (MORE below: tent, banner, signpost,
             standing_stone, wagon, mine_mouth, tower), each with its footprint and its solid
  fire_benches [deg, ...]: a bench by the fire at that bearing from it (0 = +z, 90 = +x), FIRE_BENCH off its middle,
             turned to it; each gives three seats ("seats", as Blockshire's benches round its fire)
  people     who lives there: [{id, name, look, lines, body, wear, role, pos, lookAt (where they work, by day),
             bed: {hut: id, n} | {tent: i} | {shelter: i}, noon: deg (they eat standing by the fire at that bearing),
             sit: i (the evening on the i-th fire bench), hours: [up, noon, evening, bed]}]: becomes "npcs" with a "day"
             as tools/bake/days.py writes Blockshire's (sleep, work, the meal, work, the evening by the fire, sleep)
  raids      {"place": "<id>", "out": m}: the raids on that place start outside this place's main gate; its file's
             raid.from / raid.camp are set here (then run places.py and days.py for that place)

What it does beyond copying: the solids (places.py: parts(), plus what of the blocks stands on the ground, each with its
height range as a 7th element), every height from the ground (content/core/world/ground.bin), and the checks, on any
of which nothing is written:
  - nothing in anything else: houses, props, fire, shelters, blocks, the palisade, where a foe stands
  - nothing floating: the ground under a thing's foot differs by no more than FLAT; a block's foot is at or under it
  - nothing in what grows or lies there: no tree's trunk, no boulder, rock face or log (flora.json solid) in a thing,
    in the palisade's line or in a gate; no fern or bush under a shelter or block (the client's mask clears them only
    under houses, props, the fire, the well, the smithy)
  - every foe is of a known kind, stands free inside the palisade, apart from the next
  - nobody who lives there stands in a thing or in a tree or rock; between the spots of their day there is a way (on
    the grid the house walks them on: 0.25 m cells, a body's 0.3 m off every solid) and no trunk or rock stands on it
The place's file says "baked_by": "site.py": places.py leaves such a file alone."""
import importlib.util, json, math, os, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import places as P

ROOT = os.path.join(HERE, '..', '..')
PLACES = os.path.join(ROOT, 'content', 'core', 'places')
FLAT = 0.12            # the ground under one thing's foot differs by no more than this (m)
SINK = 0.06            # a block that stands on the ground starts this far under its lowest corner
BODY = 0.45            # the room a foe takes where it stands
APART = 1.2            # foes stand at least this far from each other
TRUNK_ROOM = 0.3       # so much stays free round a trunk or a rock
# the pieces the client draws for any place beyond places.py's: what each takes on the ground ([centre], half x, half z:
# a thing's own -z is its front, as a house's door) and its solid (half x, half z, height)
MORE = {'tent': (1.6, 1.8, 1.5, 1.7, 2.0),            # 3.2 across, 3.6 along its ridge (its own z); the opening at -z
        'banner': (0.15, 0.15, 0.1, 0.1, 3.2),
        'signpost': (0.12, 0.12, 0.1, 0.1, 2.3),
        'standing_stone': (0.45, 0.3, 0.45, 0.3, None),   # its height: the prop's "h"
        'wagon': (1.0, 2.1, 0.95, 2.0, 2.2),              # its length along its own z
        'tower': (2.0, 2.0, 2.0, 2.0, 9.0),
        'boat': (0.8, 2.3, 0.8, 2.3, 0.6),                # a fisher's boat, 1.6 x 4.6, its length along its own z: afloat (no solid)
        'net_rack': (1.2, 0.2, 1.2, 0.12, 1.7),           # nets hung to dry: 2.4 x 0.4
        'crab_pot': (0.35, 0.35, 0.33, 0.33, 0.45),
        'windmill': (3.0, 3.0, 3.0, 3.0, 11.0)}             # a tower mill: round, r 3, 11 m to its cap (its sails turn above head height)
AFLOAT = {'boat'}      # lies in the water: the sea bed under it does not matter, the water's depth does
TENT_SIDE, TENT_DOOR = 1.25, 1.4    # a tent is hollow: its sides' solids stand this far from its ridge line (inner face at 0.9: where
                                    # the cloth is a metre up); its opening at -z is this wide at the ground
SEA = json.load(open(os.path.join(HERE, '..', '..', 'content', 'core', 'world', 'ground.json')))['sea']
MINE = (1.7, 1.5)                                         # a mine's mouth: 3.4 wide, 3 deep, open at its front (-z)
for _k, _v in MORE.items(): P.PROP[_k] = ((0, 0), _v[0], _v[1])
P.PROP['mine_mouth'] = ((0, 0), MINE[0], MINE[1])
FIRE_BENCH = 3.1       # a bench by the fire: its middle this far from the fire's
SEAT_IN = 0.28         # a seat on it: this far from the plank's middle towards the fire (Blockshire's: 3.1 and 2.82)
SEAT_LIFT = -0.025
BED_LIFT = {'hut': 0.68, 'tent': 0.1, 'shelter': 0.34}   # what one lies on above the ground: floor and bed; a tent's blanket; a shelter's planks
STAND = 0.32           # the room one who stands takes
WAY_CELL, WAY_BODY = 0.25, 0.3
MATS = ('planks', 'stone', 'timber', 'bark', 'thatch', 'plaster', 'iron')   # what the client draws a block of


def fail(lines):
    print('\n'.join(lines)); raise SystemExit('site: nothing baked')


def shelter(pos, rot):
    """an open shelter as blocks in its own frame (x across, -z the open front): [local x, z, half x, half z, up lo, up hi, mat, stands on the ground]"""
    W, D, H = 1.5, 1.2, 2.1          # half width, half depth, the posts' height
    out = [(sx * (W - 0.1), sz * (D - 0.1), 0.09, 0.09, 0, H, 'timber', True) for sx in (-1, 1) for sz in (-1, 1)]
    out.append((0, 0, W + 0.25, D + 0.25, H, H + 0.2, 'thatch', False))            # the roof
    out.append((0, D - 0.1, W - 0.22, 0.05, 0, 1.7, 'bark', True))                 # the back wall, between the back posts
    out.append((-0.45, D - 0.72, 0.95, 0.42, 0, 0.32, 'planks', True))             # a plank bed along it
    return [(P.box(pos[0], pos[1], rot, lx, lz, hx, hz, 0)[:5], lo, hi, mat, ground) for lx, lz, hx, hz, lo, hi, mat, ground in out]


def flora():
    F = os.path.join(ROOT, 'content', 'core', 'flora')
    fl = json.load(open(os.path.join(F, 'flora.json'))); sol = fl.get('solid', {})
    tk, ck = fl['trees']['kinds'], fl['clutter']['kinds']
    trees = [(x / 10, z / 10, sol.get('tree', {}).get(tk[k], 0.35) * s / 50) for x, z, s, k in struct.iter_unpack('<hhBB', open(os.path.join(F, fl['trees']['file']), 'rb').read())]
    rocks, soft = [], []
    for x, z, s, k, t in struct.iter_unpack('<hhBBB', open(os.path.join(F, fl['clutter']['file']), 'rb').read()):
        kind, size = ck[k], s / 20; c = sol.get('clutter', {}).get(kind)
        if kind in ('fern', 'bush'): soft.append((x / 10, z / 10, kind))
        elif c and not (kind == 'stone' and size < c.get('min', 0.8)):
            rocks.append((x / 10, z / 10, (c['r'] + c.get('len', 0)) * size, kind))    # (a capsule: its whole reach, to be safe)
    return trees, rocks, soft


def more_solids(p):
    """the solids of the props places.py does not know"""
    S = []
    for pr in p.get('props', []):
        k, (x, z), r = pr['kind'], pr['pos'], pr.get('rot', 0)
        if k == 'tent':            # hollow: its two cloth sides (as far in as one can stand under them), its back, and the front beside the opening
            for lx, lz, hx, hz in ((-TENT_SIDE, 0, 0.35, 1.7), (TENT_SIDE, 0, 0.35, 1.7), (0, 1.66, 1.6, 0.06),
                                   (-(TENT_DOOR / 2 + 1.6) / 2, -1.66, (1.6 - TENT_DOOR / 2) / 2, 0.06), ((TENT_DOOR / 2 + 1.6) / 2, -1.66, (1.6 - TENT_DOOR / 2) / 2, 0.06)):
                S.append(P.box(x, z, r, lx, lz, hx, hz, 2.0))
        elif k in AFLOAT: pass      # in the water: nobody walks there
        elif k == 'windmill': S += P.round_solid(x, z, MORE[k][2], MORE[k][4])     # round
        elif k in MORE:
            _, _, hx, hz, h = MORE[k]; S.append(P.box(x, z, r, 0, 0, hx, hz, h if h is not None else pr.get('h', 2.5)))
        elif k == 'mine_mouth':      # its two cheeks and its back; between them one stands in its mouth
            for lx, lz, hx, hz in ((-MINE[0] + 0.2, 0, 0.2, MINE[1]), (MINE[0] - 0.2, 0, 0.2, MINE[1]), (0, MINE[1] - 0.25, MINE[0], 0.25)):
                S.append(P.box(x, z, r, lx, lz, hx, hz, 2.8))
    return S


def bearing(c, deg, d):
    a = math.radians(deg); return [round(c[0] + math.sin(a) * d, 2), round(c[1] + math.cos(a) * d, 2)]


def hits(S, x, z, r):
    """the first solid within r of the point"""
    for s in S:
        lx, lz = P.rot(x - s[0], z - s[1], -s[4])
        if math.hypot(max(abs(lx) - s[2], 0), max(abs(lz) - s[3], 0)) < r: return s
    return None


class Ways:
    """the grid a place's people are walked on (server/src/places.rs, tools/bake/days.py): is there a way from a to b?"""
    def __init__(self, S, pts):
        self.x0, self.z0 = min(q[0] for q in pts) - 10, min(q[1] for q in pts) - 10
        self.w = math.ceil((max(q[0] for q in pts) + 10 - self.x0) / WAY_CELL); self.h = math.ceil((max(q[1] for q in pts) + 10 - self.z0) / WAY_CELL)
        self.free = bytearray(b'\x01') * (self.w * self.h)
        for s in S:
            reach = math.hypot(s[2], s[3]) + WAY_BODY
            for gz in range(max(0, int((s[1] - reach - self.z0) / WAY_CELL)), min(self.h, int((s[1] + reach - self.z0) / WAY_CELL) + 2)):
                for gx in range(max(0, int((s[0] - reach - self.x0) / WAY_CELL)), min(self.w, int((s[0] + reach - self.x0) / WAY_CELL) + 2)):
                    if hits([s], *self.spot(gz * self.w + gx), WAY_BODY): self.free[gz * self.w + gx] = 0

    def spot(self, i): return (self.x0 + (i % self.w + 0.5) * WAY_CELL, self.z0 + (i // self.w + 0.5) * WAY_CELL)

    def cell(self, x, z):
        cx, cz = int((x - self.x0) / WAY_CELL), int((z - self.z0) / WAY_CELL); best = None
        for r in range(24):
            for dz in range(-r, r + 1):
                for dx in range(-r, r + 1):
                    gx, gz = cx + dx, cz + dz
                    if max(abs(dx), abs(dz)) != r or not (0 <= gx < self.w and 0 <= gz < self.h) or not self.free[gz * self.w + gx]: continue
                    dd = math.dist(self.spot(gz * self.w + gx), (x, z))
                    if best is None or dd < best[0]: best = (dd, gz * self.w + gx)
            if best and best[0] <= r * WAY_CELL: break
        return best and best[1]

    def way(self, a, b):
        """the points of a way from a to b (every cell's middle), or None"""
        frm, to = self.cell(*a), self.cell(*b)
        if frm is None or to is None: return None
        prev, todo = {frm: frm}, [frm]
        while todo and to not in prev:
            nxt = []
            for i in todo:
                x, z = i % self.w, i // self.w
                for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                    nx, nz = x + dx, z + dz
                    if not (0 <= nx < self.w and 0 <= nz < self.h): continue
                    j = nz * self.w + nx
                    if j in prev or not self.free[j] or (dx and dz and not (self.free[z * self.w + nx] and self.free[nz * self.w + x])): continue
                    prev[j] = i; nxt.append(j)
            todo = nxt
        if to not in prev: return None
        out, i = [], to
        while i != frm: out.append(self.spot(i)); i = prev[i]
        return [tuple(a)] + out[::-1] + [tuple(b)]


def near(C, x, z, r):
    """is the point within r of the turned rectangle C (its corners)?"""
    if r <= 0: return P.overlap(C, P.corners(x, z, 0.01, 0.01, 0))
    return P.overlap(C, P.corners(x, z, r, r, 0)) or P.overlap(C, P.corners(x, z, r, r, 45))


def bake(sid):
    spec = importlib.util.spec_from_file_location('site_' + sid, os.path.join(HERE, 'sites', sid + '.py'))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    p = json.loads(json.dumps(mod.SITE))
    if p.get('id') != sid: fail([f"{sid}.py describes '{p.get('id')}'"])
    ox, oz = p.get('origin', [0, 0])
    if (ox, oz) != (0, 0): fail(['an origin other than [0, 0] is not baked here yet (every height is read at the place\'s own numbers)'])
    bad = []
    G = P.ground_at
    extra = p.pop('extra', {})              # from a bake that plans more than this one knows (genesis.py): {'solids': [...], 'marks': [[name, [cx, cz, hx, hz, deg]]]}
    late = p.pop('late_props', [])          # props without a place of their own on the ground list (a rail fence: a rect), written as they are

    # ---- shelters and blocks: absolute heights, and what of them stands on the ground
    blocks, marks = [], []          # marks: (name, corners, group) of everything that takes room on the ground
    def add_block(name, box5, up, mat, ground, group):
        if mat not in MATS: bad.append(f'{name}: the client draws no block of {mat}')
        C = P.corners(box5[0], box5[1], box5[2], box5[3], box5[4])
        hs = [G(x, z) for x, z in C] + [G(box5[0], box5[1])]
        if ground:
            if max(hs) - min(hs) > FLAT: bad.append(f'{name}: the ground under it differs by {max(hs) - min(hs):.2f} m')
            lo, hi = min(hs) - SINK, G(box5[0], box5[1]) + up[1]
            marks.append((name, C, group))
        else:
            lo, hi = base[group] + up[0], base[group] + up[1]
        blocks.append({'box': [round(v, 3) for v in box5], 'y': [round(lo, 3), round(hi, 3)], 'mat': mat, **({'solid': True} if ground else {})})
    base = {}
    shelters = p.pop('shelters', [])
    fire_benches = []
    for deg in p.pop('fire_benches', []):
        at = bearing(p['fire']['pos'], deg, FIRE_BENCH)
        p.setdefault('props', []).append({'kind': 'bench', 'pos': at, 'rot': round(deg % 180, 1)}); fire_benches.append((at, deg))
    for n, s in enumerate(shelters, 1):
        if 'to' in s: s['rot'] = round(math.degrees(math.atan2(-(s['to'][0] - s['pos'][0]), -(s['to'][1] - s['pos'][1]))), 1)
        group = f'shelter {n}'; base[group] = G(*s['pos'])
        roof = None
        for box5, lo, hi, mat, ground in shelter(s['pos'], s.get('rot', 0)):
            add_block(f"{group} at {s['pos']}", box5, (lo, hi), mat, ground, group)
            if not ground: roof = P.corners(*box5)
        marks.append((f"{group} at {s['pos']} (under its roof)", roof, group))
    for n, b in enumerate(p.pop('blocks', []), 1):
        if 'up' in b: add_block(f'block {n}', b['box'], b['up'], b['mat'], True, f'block {n}')
        else:
            blocks.append(b); marks.append((f'block {n}', P.corners(*b['box'][:5]), f'block {n}'))
    if blocks: p['blocks'] = blocks

    # ---- the furniture of houses and what stands outside (places.py's own checks)
    for h in p.get('huts', []):
        bad += [f"{h['id']}: {b}" for b in P.check(h, P.layout(h))]
    bad += [f'outside: {b}' for b in P.check_outside(p)]
    S, doors, switches = P.parts(p)
    S += more_solids(p)
    S += extra.get('solids', [])            # (what a larger bake built beside: a town's wall, its halls' walls)

    # ---- everything that takes room on the ground, for the checks that follow
    for h in p.get('huts', []):
        marks.append((h['id'], P.corners(h['pos'][0], h['pos'][1], h['size'][0] / 2 + 0.6, h['size'][1] / 2 + 0.6, h.get('rot', 0)), h['id']))
    for i, pr in enumerate(p.get('props', [])):
        if pr['kind'] not in P.PROP: bad.append(f"prop {pr['kind']}: the client draws no such thing"); continue
        (cx, cz), hx, hz = P.PROP[pr['kind']]; dx, dz = P.rot(cx, cz, pr.get('rot', 0))
        marks.append((f"{pr['kind']} at {pr['pos']}", P.corners(pr['pos'][0] + dx, pr['pos'][1] + dz, hx, hz, pr.get('rot', 0)), f'prop {i}'))
    for n, b in extra.get('marks', []): marks.append((n, P.corners(*b), 'extra ' + n))
    if p.get('fire'): marks.append(('fire', P.corners(*p['fire']['pos'], 1.0, 1.0, 0), 'fire'))
    if p.get('well'): marks.append(('well', P.corners(*p['well']['pos'], 1.35, 1.35, 0), 'well'))
    for i, (a, A, ga) in enumerate(marks):
        hs = [G(x, z) for x, z in A]
        if a.split()[0] in AFLOAT:
            if max(hs) > SEA - 0.6: bad.append(f'{a}: the water under it is only {SEA - max(hs):.2f} m deep')
        elif max(hs) - min(hs) > FLAT and not a.endswith('(under its roof)') and ga not in [h['id'] for h in p.get('huts', [])]:
            bad.append(f'{a}: the ground under it differs by {max(hs) - min(hs):.2f} m (it would float or sink)')
        elif min(hs) < SEA + 0.1 and not a.endswith('(under its roof)'): bad.append(f'{a}: it stands in the water ({min(hs):.2f})')
        for b, B, gb in marks[i + 1:]:
            if ga != gb and P.overlap(A, B): bad.append(f'{a} and {b} in each other')
    for d in p.get('docks', []):       # a pier: planks on piles, a floor to walk on; its foot on land, nothing in it
        dx0, dz0, dx1, dz1 = d['rect']; D = P.corners((dx0 + dx1) / 2, (dz0 + dz1) / 2, (dx1 - dx0) / 2, (dz1 - dz0) / 2, 0)
        hs = [G(x, z) for x, z in D]
        if max(hs) < d['y'] - 0.45: bad.append(f"dock {d['id']}: no end of it is on land (ground {max(hs):.2f}, planks {d['y']})")
        if max(hs) > d['y'] + 0.2: bad.append(f"dock {d['id']}: the ground ({max(hs):.2f}) comes through its planks ({d['y']})")
        if d['y'] < SEA + 0.4: bad.append(f"dock {d['id']}: in the water")
        for a, A, _ in marks:
            if P.overlap(A, D): bad.append(f"{a} in the dock {d['id']}")
        p.setdefault('floors', []).append({'id': d['id'], 'rect': d['rect'], 'y': d['y']})
    f = p.get('fence')
    if f:
        x0, z0, x1, z1 = f['rect']
        for a, A, _ in marks:
            if any(cx < x0 + 0.5 or cx > x1 - 0.5 or cz < z0 + 0.5 or cz > z1 - 0.5 for cx, cz in A): bad.append(f'{a} in the palisade')

    # ---- what grows and lies there
    trees, rocks, soft = flora()
    line = []                       # the palisade's line with its gates, as thin boxes
    if f:
        t = 0.45
        line = [P.corners((x0 + x1) / 2, z0, (x1 - x0) / 2, t, 0), P.corners((x0 + x1) / 2, z1, (x1 - x0) / 2, t, 0),
                P.corners(x0, (z0 + z1) / 2, t, (z1 - z0) / 2, 0), P.corners(x1, (z0 + z1) / 2, t, (z1 - z0) / 2, 0)]
    lo_x = min([c[0] for _, C, _ in marks for c in C] + ([x0] if f else [])) - 4; hi_x = max([c[0] for _, C, _ in marks for c in C] + ([x1] if f else [])) + 4
    lo_z = min([c[1] for _, C, _ in marks for c in C] + ([z0] if f else [])) - 4; hi_z = max([c[1] for _, C, _ in marks for c in C] + ([z1] if f else [])) + 4
    here = lambda x, z: lo_x < x < hi_x and lo_z < z < hi_z
    for what, lst in (('a tree', [(x, z, r, 'tree') for x, z, r in trees]), ('a rock', rocks)):
        for x, z, r, kind in lst:
            if not here(x, z): continue
            for a, A, _ in marks:
                if near(A, x, z, r + TRUNK_ROOM): bad.append(f'{a}: {what} ({kind}) stands in it at ({x}, {z})')
            if any(near(C, x, z, r + TRUNK_ROOM) for C in line): bad.append(f'the palisade: {what} ({kind}) stands in its line at ({x}, {z})')
    under = [(n, C) for n, C, g in marks if g.startswith(('shelter', 'block'))]
    for x, z, kind in soft:
        if here(x, z):
            for a, A in under:
                if near(A, x, z, 0.3): bad.append(f'{a}: a {kind} grows under it at ({x}, {z}) (the client clears none there)')
    inside = lambda x, z: not f or (x0 < x < x1 and z0 < z < z1)
    n_soft = sum(1 for x, z, _ in soft if here(x, z) and inside(x, z))

    # ---- the solids: the parts' and the blocks' that stand on the ground, with their height range
    for b in blocks:
        if b.pop('solid', False):
            cx, cz, hx, hz, deg = b['box']; S.append([cx, cz, hx, hz, deg, round(b['y'][1] - b['y'][0], 3), b['y']])

    # ---- who stands there to be fought
    kinds = json.load(open(os.path.join(ROOT, 'content', 'core', 'rules', 'foes.json'))).get('kinds', {})
    seen = set()
    for i, fo in enumerate(p.get('foes', [])):
        x, z = fo['at']
        if fo['id'] in seen: bad.append(f"foe {fo['id']}: twice")
        seen.add(fo['id'])
        if fo['kind'] not in kinds: bad.append(f"foe {fo['id']}: no kind {fo['kind']} in rules/foes.json")
        if not inside(x, z): bad.append(f"foe {fo['id']}: outside the palisade")
        for s in S:
            lx, lz = P.rot(x - s[0], z - s[1], -s[4])
            if abs(lx) < s[2] + BODY and abs(lz) < s[3] + BODY: bad.append(f"foe {fo['id']} at {fo['at']}: in the solid at ({s[0]}, {s[1]})")
        for a, A, _ in marks:
            if a.endswith('(under its roof)') and near(A, x, z, 0): bad.append(f"foe {fo['id']} at {fo['at']}: under a roof (its head)")
        for x2, z2, r, kind in [(x, z, r, 'tree') for x, z, r in trees] + rocks:
            if math.hypot(x - x2, z - z2) < r + BODY: bad.append(f"foe {fo['id']}: in a {kind}")
        for g in p.get('foes', [])[i + 1:]:
            if math.dist(fo['at'], g['at']) < APART: bad.append(f"foes {fo['id']} and {g['id']}: {math.dist(fo['at'], g['at']):.2f} m apart")
        for k in ('leash', 'back'):
            if not fo.get(k, 0) > 0: bad.append(f"foe {fo['id']}: no {k}")

    # ---- who lives there: seats by the fire, beds, the day, and that every spot and way of it is free
    people = p.pop('people', [])
    seats = []
    for n, (at, deg) in enumerate(fire_benches, 1):
        a = math.radians(deg); fx, fz = -math.sin(a), -math.cos(a)          # towards the fire
        for tag, off in (('a', -0.6), ('b', 0.0), ('c', 0.6)):
            seats.append({'id': f'{sid}_bench{n}{tag}', 'at': [round(at[0] + fx * SEAT_IN + fz * off, 2), round(at[1] + fz * SEAT_IN - fx * off, 2)],
                          'yaw': round(math.atan2(fx, fz), 4), 'lift': SEAT_LIFT, 'open': True})
    if seats:
        p['seats'] = seats
        p['clips'] = json.load(open(os.path.join(PLACES, 'blockshire.json')))['clips']     # (one table for all places: tools/bake/work.py's)
    if people:
        huts = {h['id']: h for h in p.get('huts', [])}
        tents = [pr for pr in p.get('props', []) if pr['kind'] == 'tent']
        def bed_of(v):
            b = v['bed']
            if 'hut' in b:
                h = huts[b['hut']]; k, x, z, r = [l for l in h['layout'] if l[0] == 'bed'][b.get('n', 0)]
                px, pz = P.rot(x, z, h.get('rot', 0)); fx, fz = P.rot(*P.rot(1, 0, r), h.get('rot', 0))
                at = [round(h['pos'][0] + px, 2), round(h['pos'][1] + pz, 2)]; lift = BED_LIFT['hut']
            elif 'tent' in b:
                t = tents[b['tent']]; at = [round(t['pos'][0], 2), round(t['pos'][1], 2)]; fx, fz = P.rot(0, 1, t.get('rot', 0)); lift = BED_LIFT['tent']
            else:
                sh = shelters[b['shelter']]; dx, dz = P.rot(-0.45, 0.48, sh.get('rot', 0)); fx, fz = P.rot(1, 0, sh.get('rot', 0))
                at = [round(sh['pos'][0] + dx, 2), round(sh['pos'][1] + dz, 2)]; lift = BED_LIFT['shelter']
            return {'at': at, 'face': [round(at[0] + fx * 5, 2), round(at[1] + fz * 5, 2)], 'do': 'sleep', 'lift': lift}
        st = lambda frm, **kw: {'from': round(frm % 24, 3), **kw}
        used, npcs, spots = set(), [], []
        for v in people:
            v = dict(v); b = v.pop('bed'); key = json.dumps(b, sort_keys=True)
            if key in used: bad.append(f"{v['id']}: the bed {b} is somebody else's")
            used.add(key)
            lie = bed_of({'bed': b}); work = {'at': v['pos'], 'face': v['lookAt'], 'do': v.pop('do', 'stand')}
            up, noon, eve, night = v.pop('hours', [6.0, 12.5, 18.8, 21.3])
            day = [st(0, **lie), st(up, **work)]
            if 'noon' in v:
                at = bearing(p['fire']['pos'], v.pop('noon'), 2.1)
                day += [st(noon, at=at, face=p['fire']['pos'], do='stand'), st(noon + 0.7, **work)]
            if 'sit' in v:
                s = seats[v.pop('sit') * 3 + 1]
                day.append(st(eve, at=s['at'], face=p['fire']['pos'], do='sit', lift=SEAT_LIFT))
            day.append(st(night, **lie))
            v['day'] = day; npcs.append(v); spots += [q['at'] for q in day]
        ways = Ways(S, spots)
        for v in npcs:
            for q in v['day']:
                x, z = q['at']
                if q.get('do') == 'sleep': continue
                if q.get('do') == 'sit':      # who gets up stands a little before the seat (clips.sit_ahead)
                    d = math.dist(q['at'], q['face']); x += (q['face'][0] - x) / d * 0.16; z += (q['face'][1] - z) / d * 0.16
                s = hits(S, x, z, STAND)
                if s: bad.append(f"{v['id']}: at {q['at']} ({q.get('do')}) in the solid at ({s[0]}, {s[1]})")
                for x2, z2, r, kind in [(a, b, c, 'tree') for a, b, c in trees] + rocks:
                    if math.hypot(x - x2, z - z2) < r + STAND + 0.3: bad.append(f"{v['id']}: at {q['at']} in a {kind}")
            ats = [q['at'] for q in v['day']]
            for a, b in zip(ats, ats[1:]):
                if a == b: continue
                w = ways.way(a, b)
                if w is None: bad.append(f"{v['id']}: no way from {a} to {b}"); continue
                lo_x, hi_x, lo_z, hi_z = min(q[0] for q in w) - 3, max(q[0] for q in w) + 3, min(q[1] for q in w) - 3, max(q[1] for q in w) + 3
                for x2, z2, r, kind in [(a2, b2, c2, 'tree') for a2, b2, c2 in trees] + rocks:
                    if lo_x < x2 < hi_x and lo_z < z2 < hi_z and any(math.hypot(q[0] - x2, q[1] - z2) < r + WAY_BODY for q in w[::2]):
                        bad.append(f"{v['id']}: a {kind} at ({x2}, {z2}) on the way from {a} to {b}")
        p['npcs'] = npcs

    # ---- the raids that start here
    raids = p.pop('raids', None); target = None
    if raids:
        tpath = os.path.join(PLACES, raids['place'] + '.json'); target = json.load(open(tpath))
        gate = next((g for g in (f or {}).get('gates', []) if g.get('main')), None)
        if not gate: bad.append('raids: this place has no main gate to leave by')
        else:
            front, mid = P.gate_front(p)
            out = {'s': (0, 1), 'n': (0, -1), 'e': (1, 0), 'w': (-1, 0)}[gate['side']]; along = (abs(out[1]), abs(out[0]))
            to, _ = P.gate_front(target)
            half = (gate['at'][1] - gate['at'][0]) / 2
            cand = sorted(((abs(u) + 2 * abs(v - raids.get('out', 4.0)), [round(mid[0] + along[0] * u + out[0] * v, 1), round(mid[1] + along[1] * u + out[1] * v, 1)])
                           for u in (0, -half, half, -half * 2, half * 2, -half * 3, half * 3) for v in (raids.get('out', 4.0), raids.get('out', 4.0) + 2, raids.get('out', 4.0) + 4, raids.get('out', 4.0) + 7)),
                          key=lambda c: c[0])
            frm = []
            for _, a in cand:
                if len(frm) == 3: break
                if all(math.dist(a, b) >= 1.5 for b in frm) and not P.way_blocked(a, to, target.get('solids', [])) and not P.way_blocked(mid, a, [s[:6] for s in S]):
                    frm.append(a)
            if len(frm) < 3: bad.append(f'raids: only {len(frm)} points outside the gate have a free way to {raids["place"]} ({to})')
            else:
                new = {**target.get('raid', {}), 'from': frm, 'front': to, 'camp': sid}
                new.pop('way', None)
                if new == target.get('raid'): target = None        # as it is already: that place's file stays untouched
                else: target['raid'] = new
    if bad: fail(sorted(set(bad)))

    p['solids'], p['doors'], p['switches'] = S, doors, switches
    if late: p.setdefault('props', []).extend(late)
    c = [(x0 + x1) / 2, (z0 + z1) / 2] if f else (p.get('fire') or {}).get('pos') or [sum(q[0] for _, C, _ in marks for q in C) / (4 * len(marks)), sum(q[1] for _, C, _ in marks for q in C) / (4 * len(marks))]
    p['level'] = round(G(*c), 2)
    p['baked_by'] = 'site.py'
    path = os.path.join(PLACES, sid + '.json')
    open(path, 'w', encoding='utf-8').write(json.dumps(p, indent=1, ensure_ascii=False) + '\n'); os.chmod(path, 0o644)
    ipath = os.path.join(PLACES, 'index.json')
    idx = json.load(open(ipath)) if os.path.exists(ipath) else {'places': ['blockshire']}
    if sid not in idx['places']: idx['places'].append(sid)
    for i in idx['places']:
        if not os.path.exists(os.path.join(PLACES, i + '.json')): fail([f'index.json names {i}, which has no file'])
    open(ipath, 'w', encoding='utf-8').write(json.dumps(idx, indent=1) + '\n'); os.chmod(ipath, 0o644)
    if target:
        open(tpath, 'w', encoding='utf-8').write(json.dumps(target, indent=1, ensure_ascii=False) + '\n')
        print(f"{raids['place']}: raid from {target['raid']['from']} to {target['raid']['front']} "
              f"({', '.join(f'{math.dist(a, target['raid']['front']):.0f} m' for a in target['raid']['from'])}): now run places.py and days.py")
    hs = [G(x, z) for _, C, _ in marks for x, z in C]
    print(f"{sid}.json: {len(S)} solids, {len(blocks)} blocks, {len(p.get('props', []))} props, {len(p.get('foes', []))} foes, {len(p.get('npcs', []))} people, {len(p.get('seats', []))} seats, level {p['level']}, "
          f"ground under its things {min(hs):.2f} to {max(hs):.2f}; in its bounds {sum(1 for x, z, _ in trees if here(x, z))} trees, "
          f"{sum(1 for x, z, *_ in rocks if here(x, z))} rocks, {n_soft} ferns and bushes inside the palisade (none under a shelter or block)")
    print('index.json:', idx['places'])


if __name__ == '__main__':
    if len(sys.argv) < 2: raise SystemExit(__doc__)
    failed = []
    for sid in sys.argv[1:]:
        try: bake(sid)
        except SystemExit as e:
            if str(e) != 'site: nothing baked': raise
            print(f'{sid}: NOT baked'); failed.append(sid)
            ipath = os.path.join(PLACES, 'index.json')       # a place that does not pass is not in the game
            if os.path.exists(ipath):
                idx = json.load(open(ipath))
                if sid in idx['places']:
                    idx['places'].remove(sid); open(ipath, 'w', encoding='utf-8').write(json.dumps(idx, indent=1) + '\n')
    if failed: raise SystemExit('not baked: ' + ', '.join(failed))
