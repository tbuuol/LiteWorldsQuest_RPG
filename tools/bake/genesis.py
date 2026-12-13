#!/usr/bin/env python3
"""Plans and bakes Genesis, the town that those who live in it will build: content/core/places/genesis.json.

    python3 tools/bake/genesis.py            (plans, checks, then bakes through tools/bake/site.py)

The town stands on the old game's flat ground (middle [790, -40], 7.0 m). What the user ordered: FEW buildings (the
town hall, where plots will be had; the adventurers' guild, for the day's work), everything else outside the wall
(stables, the tourney ground, the fields with the mill); a wall wide enough for many plots; plots laid out thriftily
AND so that the town can look good: every plot on a street, blocks two plots deep, back to back; three kinds
(home about 10 x 14 m, workshop about 14 x 18 m along the main street, large about 20 x 24 m at the square and where
the avenue meets the first street); neighbours share full sides (who owns two side by side may build one great
building). Nobody can buy yet.

The plan, in the town's own numbers (x, z from the middle; the bake adds [790, -40]):
  wall      twelve corners, 3 m thick, 9 m high; towers (r 4.5, 14 m) 2 m outside its middle line at every corner and
            at the middle of the longer stretches; four gates where the axes cross it, each in the middle of a straight
            stretch (the client builds a gate with two flanking towers of its own: their solids are written here)
  ring      a street of 7 m, its middle 6.5 m inside the wall's line: 3 to 10 m; the plots begin at 10 m
  axes      the main street (z = 0) and the avenue (x = 0), 12 m; the fountain square (r 30) where they cross
  streets   7 m: z = +-48.5, +-83.5, +-118.5 and x = +-49.5; lanes of 4 m: x = +-139.5; two short lanes from the
            halls' doors to the square; a small square (r 8) inside every gate
  blocks    between the streets, two rows each: along the main street workshops (19.5 deep), behind them three
            blocks of homes (14 deep); widths fitted so that every row fills its stretch (within a fifth of the
            kind's width); where the wall's slanting sides cut a row it ends there
  middle    [-46, 46] x [-45, 45]: the square, the two halls north of it (fronts to the square), two large plots
            in its southern corners, two homes on its east and west sides, two small lodgings for the clerks

Turns as everywhere: a thing's own -z is its front; deg 0 looks north (-z), 90 west, 180 south, 270 east. A gate's
"dir" is such a turn, its front looking OUT of the town. A plot's front (-z) lies on its street.

Checks, on any of which nothing is written: the wall, the towers and everything inside on the flat ground (within
1 m of 7.0 along the wall, within 0.3 m under every plot), 12 m and more inside the old pad's rim; no plot in a
street, a square, a hall, a lodging, the wall's lane or another plot; every plot's front on its street; every
street joined to a gate; then site.py's own (nothing in anything else, nothing floating, no tree or rock in a
thing, everybody's day walkable)."""
import importlib.util, json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import places as P

CX, CZ, LEVEL = 790, -40, 7.0
PAD = (270, 190)                 # the old pad's half axes; the wall keeps RIM inside it
RIM = 12
A, Z1, D1, X1, B = 236, 54, (182, 112), 82, 160
WALL = [(A, -Z1), (A, Z1), D1, (X1, B), (-X1, B), (-D1[0], D1[1]), (-A, Z1), (-A, -Z1), (-D1[0], -D1[1]), (-X1, -B), (X1, -B), (D1[0], -D1[1])]
WALL_H, WALL_T, TOWER_R, TOWER_H, TOWER_OUT = 9, 3, 4.5, 14, 2.0
GATE_W, GATE_H = 6, 6
GATE_FLANK, GATE_DEEP = 3.6, WALL_T + 2.2      # the client's gate (city.js): two flanking towers of this radius, centred GATE_W / 2 + GATE_FLANK
                                             # along the wall from the gate's middle; a block this deep with the passage through it; the wall's
                                             # own run ends at the flanking towers' middles
FRONT_GAP = 0.5                              # between a plot's front and its street's edge: the corner stones, the cord, the board with its number
RING_MID, RING_W, INSET = 6.5, 7, 10.0
SQUARE_R, GATE_SQ = 30, 8
R0 = (46, 45)                    # the middle block's half sizes
KIND = {'home': (10, 14), 'workshop': (14, 18), 'large': (20, 24)}
HALL = {'townhall': (22, 14, 2.4, 7.0), 'guild': (18, 12, 2.0, 6.0), 'stables': (16, 8, None, 3.5)}   # width, depth, door, eaves
HALL_WALL = {'townhall': 0.6, 'guild': 0.5, 'stables': 0.3}   # (the stables: back and ends; the client adds the boxes' fronts and partitions)
STAND = {'townhall': (6.2, 4.6), 'guild': (4.2, 4.7)}         # where the clerk stands behind the counter, in the hall's own frame (the client's halls.js)
W = lambda x, z: [round(CX + x, 2), round(CZ + z, 2)]


def edges(poly): return list(zip(poly, poly[1:] + poly[:1]))

def inward(p, q):
    """the unit normal of the wall's side p-q that looks into the town"""
    dx, dz = q[0] - p[0], q[1] - p[1]; ln = math.hypot(dx, dz); nx, nz = -dz / ln, dx / ln
    return (nx, nz) if nx * -p[0] + nz * -p[1] > 0 else (-nx, -nz)

def depth(x, z):
    """how far inside the wall's middle line the point lies (negative: outside)"""
    return min((x - p[0]) * n[0] + (z - p[1]) * n[1] for (p, q), n in SIDES)

SIDES = [((p, q), inward(p, q)) for p, q in edges(WALL)]

def offset(m):
    """the wall's line moved m inwards (outwards if negative): its corners"""
    out = []
    for i in range(len(WALL)):
        (p0, q0), n0 = SIDES[i - 1]; (p1, q1), n1 = SIDES[i]
        a0 = (p0[0] + n0[0] * m, p0[1] + n0[1] * m); d0 = (q0[0] - p0[0], q0[1] - p0[1])
        a1 = (p1[0] + n1[0] * m, p1[1] + n1[1] * m); d1 = (q1[0] - p1[0], q1[1] - p1[1])
        den = d0[0] * d1[1] - d0[1] * d1[0]; t = ((a1[0] - a0[0]) * d1[1] - (a1[1] - a0[1]) * d1[0]) / den
        out.append((a0[0] + d0[0] * t, a0[1] + d0[1] * t))
    return out

def reach(poly, z=None, x=None):
    """how far the polygon reaches along the line z = const (or x = const), on the positive side"""
    best = 0
    for p, q in edges(poly):
        if z is not None and min(p[1], q[1]) <= z <= max(p[1], q[1]) and p[1] != q[1]: best = max(best, p[0] + (q[0] - p[0]) * (z - p[1]) / (q[1] - p[1]))
        if x is not None and min(p[0], q[0]) <= x <= max(p[0], q[0]) and p[0] != q[0]: best = max(best, p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0]))
    return best

def seg_rect(a, b, w):
    """a street's stretch as a turned rectangle [cx, cz, hx, hz, deg]"""
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, math.dist(a, b) / 2, w / 2, -math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))]

def plan():
    bad = []
    ring = offset(RING_MID)
    # ---- the wall: towers, gates
    gates = [('gate_e', (A, 0), 270), ('gate_w', (-A, 0), 90), ('gate_n', (0, -B), 0), ('gate_s', (0, B), 180)]
    towers = [c for c in offset(-TOWER_OUT)]
    for (p, q), n in SIDES:
        ln = math.dist(p, q); u = ((q[0] - p[0]) / ln, (q[1] - p[1]) / ln)
        g = next((g for g in gates if abs((g[1][0] - p[0]) * n[0] + (g[1][1] - p[1]) * n[1]) < 0.01 and 0 < (g[1][0] - p[0]) * u[0] + (g[1][1] - p[1]) * u[1] < ln), None)
        at = lambda t: (p[0] + u[0] * t - n[0] * TOWER_OUT, p[1] + u[1] * t - n[1] * TOWER_OUT)
        if g:        # (the gate's own two towers are the client's: not in the list)
            if abs(math.dist(p, g[1]) - ln / 2) > 0.01 or ln < GATE_W + 16: bad.append(f'{g[0]}: not in the middle of a straight stretch of {GATE_W + 16} m or more')
            m = ln / 2 - GATE_W / 2 - GATE_FLANK
            if m > 60: towers += [at(m / 2), at(ln - m / 2)]
        else:
            k = math.ceil(ln / 60); towers += [at(ln * i / k) for i in range(1, k)]
    wall_solids = []
    for (p, q), n in SIDES:
        ln = math.dist(p, q); u = ((q[0] - p[0]) / ln, (q[1] - p[1]) / ln)
        g = next((g for g in gates if abs((g[1][0] - p[0]) * n[0] + (g[1][1] - p[1]) * n[1]) < 0.01 and 0 < (g[1][0] - p[0]) * u[0] + (g[1][1] - p[1]) * u[1] < ln), None)
        parts = [(0, ln)] if not g else [(0, ln / 2 - GATE_W / 2 - GATE_FLANK), (ln / 2 + GATE_W / 2 + GATE_FLANK, ln)]
        for t0, t1 in parts:
            a, b = (p[0] + u[0] * t0, p[1] + u[1] * t0), (p[0] + u[0] * t1, p[1] + u[1] * t1)
            r = seg_rect(a, b, WALL_T); wall_solids.append([round(CX + r[0], 3), round(CZ + r[1], 3), round(r[2], 3), round(r[3], 3), round(r[4] % 360, 3), WALL_H])
        if g:        # the gate: its two flanking towers, the block's two cheeks (the passage of GATE_W free through its whole depth), the block over the passage
            m = (p[0] + u[0] * ln / 2, p[1] + u[1] * ln / 2); on = lambda t: (m[0] + u[0] * t, m[1] + u[1] * t)
            for s in (-1, 1):
                c = on(s * (GATE_W / 2 + GATE_FLANK)); wall_solids += P.round_solid(round(CX + c[0], 3), round(CZ + c[1], 3), GATE_FLANK, TOWER_H)
                r = seg_rect(on(s * GATE_W / 2), on(s * (GATE_W / 2 + GATE_FLANK)), GATE_DEEP)
                wall_solids.append([round(CX + r[0], 3), round(CZ + r[1], 3), round(r[2], 3), round(r[3], 3), round(r[4] % 360, 3), WALL_H])
            r = seg_rect(on(-GATE_W / 2), on(GATE_W / 2), GATE_DEEP)
            wall_solids.append([round(CX + r[0], 3), round(CZ + r[1], 3), round(r[2], 3), round(r[3], 3), round(r[4] % 360, 3), WALL_H - GATE_H, [LEVEL + GATE_H, LEVEL + WALL_H]])
    for t in towers: wall_solids += P.round_solid(round(CX + t[0], 3), round(CZ + t[1], 3), TOWER_R, TOWER_H)
    G = P.ground_at
    sea = json.load(open(os.path.join(HERE, '..', '..', 'content', 'core', 'world', 'ground.json')))['sea']
    lo, hi = 99, -99
    for p, q in edges(WALL):
        ln = math.dist(p, q)
        for t in range(0, int(ln) + 1, 2):
            h = G(CX + p[0] + (q[0] - p[0]) * t / ln, CZ + p[1] + (q[1] - p[1]) * t / ln); lo, hi = min(lo, h), max(hi, h)
    if hi - LEVEL > 1.0 or LEVEL - lo > 1.0 or lo < sea + 1: bad.append(f'the wall: its ground runs from {lo:.2f} to {hi:.2f} (the town lies at {LEVEL})')
    for t in towers + [(x - n[0] * WALL_T / 2, z - n[1] * WALL_T / 2) for (p, q), n in SIDES for x, z in (p, q)]:
        e = (t[0] / (PAD[0] - RIM)) ** 2 + (t[1] / (PAD[1] - RIM)) ** 2
        r = math.hypot(*t); out = r + (TOWER_R if t in towers else 0)
        if (out / r * t[0] / (PAD[0] - RIM)) ** 2 + (out / r * t[1] / (PAD[1] - RIM)) ** 2 > 1.0: bad.append(f'the wall at {W(*t)}: nearer than {RIM} m to the flat ground\'s rim')
    wall_ground = (lo, hi)

    # ---- streets and squares
    streets = [{'id': 'main_street', 'pts': [(-A - 14, 0), (A + 14, 0)], 'width': 12, 'kind': 'main'},
               {'id': 'avenue', 'pts': [(0, -B - 14), (0, B + 14)], 'width': 12, 'kind': 'main'},
               {'id': 'ring', 'pts': ring + ring[:1], 'width': RING_W, 'kind': 'street'}]
    for i, z in enumerate((48.5, 83.5, 118.5), 1):
        for tag, s in (('n', -1), ('s', 1)):
            x = reach(ring, z=z); streets.append({'id': f'street_{tag}{i}', 'pts': [(-x, s * z), (x, s * z)], 'width': 7, 'kind': 'street'})
    for tag, s in (('w', -1), ('e', 1)):
        z = reach(ring, x=49.5); streets.append({'id': f'cross_{tag}1', 'pts': [(s * 49.5, -z), (s * 49.5, z)], 'width': 7, 'kind': 'street'})
        z = reach(ring, x=139.5); streets.append({'id': f'lane_{tag}2', 'pts': [(s * 139.5, -z), (s * 139.5, z)], 'width': 4, 'kind': 'lane'})
    halls = [{'id': 'townhall', 'kind': 'townhall', 'c': (-19, -37), 'deg': 180}, {'id': 'guild', 'kind': 'guild', 'c': (17, -37), 'deg': 180},
             {'id': 'stables', 'kind': 'stables', 'c': (-254, 20), 'deg': 0}]
    for h in halls[:2]:
        fz = h['c'][1] + HALL[h['kind']][1] / 2; x = h['c'][0]
        streets.append({'id': 'lane_' + h['id'], 'pts': [(x, fz), (x, -math.sqrt(SQUARE_R ** 2 - x * x) + 1.5)], 'width': 4, 'kind': 'lane'})
    squares = [{'id': 'fountain_square', 'at': (0, 0), 'r': SQUARE_R}] + [{'id': 'square_' + g[0], 'at': (g[1][0] * (1 - INSET / A) if g[1][0] else 0, g[1][1] * (1 - INSET / B) if g[1][1] else 0), 'r': GATE_SQ} for g in gates]
    rects = [(s['id'], seg_rect(a, b, s['width'])) for s in streets for a, b in zip(s['pts'], s['pts'][1:])]

    # ---- plots
    plots = []
    def put(x0, x1, z0, z1, kind, street, front):       # front: 'n', 's', 'e', 'w': the side its street lies on
        deg = {'n': 0, 's': 180, 'w': 90, 'e': 270}[front]
        if front == 'n': z0 += FRONT_GAP
        elif front == 's': z1 -= FRONT_GAP
        elif front == 'w': x0 += FRONT_GAP
        else: x1 -= FRONT_GAP
        w, d = (x1 - x0, z1 - z0) if front in 'ns' else (z1 - z0, x1 - x0)
        plots.append({'c': ((x0 + x1) / 2, (z0 + z1) / 2), 'w': w, 'd': d, 'deg': deg, 'kind': kind, 'street': street, 'box': (x0, z0, x1, z1)})
    def row(sx, sz, za, zb, front_low, kind, street, xa, xb):
        """one row of plots in a quarter of the town: from xa outwards as far as xb or the wall's lane lets it"""
        wn = KIND[kind][0]
        ok = lambda x: depth(x, za) >= INSET - 1e-6 and depth(x, zb) >= INSET - 1e-6
        if not ok(xa + wn * 0.8): return
        lo, hi = xa, xb
        if not ok(xb):
            for _ in range(40):
                m = (lo + hi) / 2
                if ok(m): lo = m
                else: hi = m
            xb = math.floor(lo * 10) / 10
        ln = xb - xa; n = max(1, round(ln / wn))
        if ln / n > wn * 1.2: n += 1
        if ln / n < wn * 0.8: n -= 1
        if n < 1: return
        w = ln / n
        for i in range(n):
            x0, x1 = xa + w * i, xa + w * (i + 1)
            if sx < 0: x0, x1 = -x1, -x0
            z0, z1 = (za, zb) if sz > 0 else (-zb, -za)
            put(x0, x1, z0, z1, kind, street, ('n' if front_low else 's') if sz > 0 else ('s' if front_low else 'n'))
    SEG2, SEG3 = (53, 137.5), (141.5, 226)
    for sx in (-1, 1):
        for sz in (-1, 1):
            t = 'n' if sz < 0 else 's'
            for xa, xb in (SEG2, (SEG3[0], A - INSET - GATE_SQ)):               # workshops along the main street
                row(sx, sz, 6, 25.5, True, 'workshop', 'main_street', xa, xb)
                row(sx, sz, 25.5, 45, False, 'workshop', f'street_{t}1', xa, xb)
            for xa, xb in ((6, 26), (26, 46)):                                  # large, where the avenue meets the first street
                x0, x1 = (xa, xb) if sx > 0 else (-xb, -xa); z0, z1 = (52, 80) if sz > 0 else (-80, -52)
                put(x0, x1, z0, z1, 'large', f'street_{t}1', 'n' if sz > 0 else 's')
            for xa, xb in (SEG2, SEG3):
                row(sx, sz, 52, 66, True, 'home', f'street_{t}1', xa, xb)
                row(sx, sz, 66, 80, False, 'home', f'street_{t}2', xa, xb)
            for xa, xb in ((6, 46), SEG2, SEG3):
                row(sx, sz, 87, 101, True, 'home', f'street_{t}2', xa, xb)
                row(sx, sz, 101, 115, False, 'home', f'street_{t}3', xa, xb)
                row(sx, sz, 122, 136, True, 'home', f'street_{t}3', xa, xb)
                row(sx, sz, 136, 150, False, 'home', 'ring', 6 + GATE_SQ / 2 if xa == 6 else xa, xb)
        # the middle block: large in its southern corners, a home on its east and west side
        x0, x1 = (26, 46) if sx > 0 else (-46, -26); put(x0, x1, 23, 45, 'large', 'street_s1', 's')
        x0, x1 = (32, 46) if sx > 0 else (-46, -32); put(x0, x1, 8, 22, 'home', f"cross_{'e' if sx > 0 else 'w'}1", 'e' if sx > 0 else 'w')
    plots.sort(key=lambda q: (round(q['c'][1], 1), round(q['c'][0], 1)))
    for i, q in enumerate(plots, 1): q['id'] = f'G-{i:03d}'
    # neighbours: a whole side of the one is a whole side of the other
    def sides(q):
        x0, z0, x1, z1 = q['box']; return [((x0, z0), (x1, z0)), ((x1, z0), (x1, z1)), ((x0, z1), (x1, z1)), ((x0, z0), (x0, z1))]
    by = {}
    for q in plots:
        for s in sides(q): by.setdefault(tuple(round(v, 2) for pt in s for v in pt), []).append(q['id'])
    for q in plots:
        q['next'] = sorted({o for s in sides(q) for o in by[tuple(round(v, 2) for pt in s for v in pt)] if o != q['id']})

    # ---- lodgings (two small houses in the middle block), and what else takes room there
    huts = [{'id': 'lodging_registrar', 'c': (-39, -15), 'size': (5, 4), 'rot': 270}, {'id': 'lodging_guild', 'c': (39, -15), 'size': (5, 4), 'rot': 90}]
    taken = [(h['id'], P.corners(h['c'][0], h['c'][1], HALL[h['kind']][0] / 2 + 0.6, HALL[h['kind']][1] / 2 + 0.6, h['deg'])) for h in halls]
    taken += [(h['id'], P.corners(h['c'][0], h['c'][1], h['size'][0] / 2 + 0.6, h['size'][1] / 2 + 0.6, h['rot'])) for h in huts]

    # ---- the checks of the plan
    def in_circle(C, c, r):
        (x0, z0), (x1, z1) = (min(p[0] for p in C), min(p[1] for p in C)), (max(p[0] for p in C), max(p[1] for p in C))
        return math.hypot(max(x0 - c[0], 0, c[0] - x1), max(z0 - c[1], 0, c[1] - z1)) < r - 0.01
    flat = 0
    for i, q in enumerate(plots):
        x0, z0, x1, z1 = q['box']; C = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
        if min(depth(x, z) for x, z in C) < INSET - 0.01: bad.append(f"{q['id']}: in the wall's lane")
        for sid, r in rects:
            if P.overlap(C, P.corners(*r), 0.02): bad.append(f"{q['id']}: in the street {sid}")
        for s in squares:
            if in_circle(C, s['at'], s['r']): bad.append(f"{q['id']}: in the square {s['id']}")
        for n, T in taken:
            if P.overlap(C, T): bad.append(f"{q['id']}: in {n}")
        for o in plots[i + 1:]:
            a0, b0, a1, b1 = o['box']
            if x0 < a1 - 0.01 and a0 < x1 - 0.01 and z0 < b1 - 0.01 and b0 < z1 - 0.01: bad.append(f"{q['id']} and {o['id']} in each other")
        fx, fz = P.rot(0, -1, q['deg']); m = (q['c'][0] + fx * (q['d'] / 2 + FRONT_GAP + 0.3), q['c'][1] + fz * (q['d'] / 2 + FRONT_GAP + 0.3))
        if not any(sid == q['street'] and P.overlap(P.corners(m[0], m[1], 0.05, 0.05, 0), P.corners(*r), 0) for sid, r in rects):
            bad.append(f"{q['id']}: its front does not lie on {q['street']}")
        hs = [G(CX + x, CZ + z) for x, z in C + [q['c']]]; flat = max(flat, max(abs(h - LEVEL) for h in hs))
        nom = KIND[q['kind']]
        if q['box'] not in () and not (0.79 * nom[0] <= q['w'] <= 1.41 * nom[0]): bad.append(f"{q['id']}: {q['w']:.1f} m wide for a {q['kind']}")
    if flat > 0.3: bad.append(f'a plot lies {flat:.2f} m off the town\'s level')
    for n, T in taken[:2] + taken[3:]:
        for s in squares:
            if in_circle(T, s['at'], s['r']): bad.append(f'{n} in the square {s["id"]}')
        for sid, r in rects:
            if not sid.startswith('lane_' + n) and P.overlap(T, P.corners(*r), 0.02): bad.append(f'{n} in the street {sid}')
    # every street joined to a gate (through the others)
    touch = lambda a, b: any(P.overlap(P.corners(*ra), P.corners(*rb), 0) for ia, ra in rects if ia == a for ib, rb in rects if ib == b)
    ids = [s['id'] for s in streets]; seen, todo = {'main_street', 'avenue'}, ['main_street', 'avenue']
    sq_touch = {s['id']: [i for i, r in rects if in_circle(P.corners(*r), s['at'], s['r'])] for s in squares}
    while todo:
        a = todo.pop()
        for b in ids:
            if b not in seen and (touch(a, b) or any(a in v and b in v for v in sq_touch.values())): seen.add(b); todo.append(b)
    for b in ids:
        if b not in seen: bad.append(f'the street {b} is joined to no gate')
    if bad:
        print('\n'.join(sorted(set(bad))[:60])); raise SystemExit('genesis: nothing baked')

    # ---- the numbers
    area = abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in edges(WALL))) / 2
    nx, nz = 2 * A + 2, 2 * B + 2; cell = bytearray(nx * nz)      # 1 m cells: 1 street, 2 square, 3 plot, 4 hall and lodging
    def paint(x0, z0, x1, z1, v):
        for z in range(max(0, math.floor(z0 + B + 1)), min(nz, math.ceil(z1 + B + 1))):
            for x in range(max(0, math.floor(x0 + A + 1)), min(nx, math.ceil(x1 + A + 1))):
                if x0 <= x - A - 0.5 < x1 and z0 <= z - B - 0.5 < z1: cell[z * nx + x] = v
    count = {0: 0, 1: 0, 2: 0, 3: 0, 4: 0}
    for s in streets:
        if s['id'] == 'ring': continue
        (ax, az), (bx, bz) = s['pts'][0], s['pts'][-1]; h = s['width'] / 2
        paint(min(ax, bx) - (h if ax == bx else 0), min(az, bz) - (h if az == bz else 0), max(ax, bx) + (h if ax == bx else 0), max(az, bz) + (h if az == bz else 0), 1)
    for z in range(nz):
        for x in range(nx):
            px, pz = x - A - 0.5, z - B - 0.5; d = depth(px, pz)
            if d < WALL_T / 2: cell[z * nx + x] = 9; continue                  # the wall itself and outside
            if RING_MID - RING_W / 2 <= d < INSET: cell[z * nx + x] = 1
            if any(math.hypot(px - s['at'][0], pz - s['at'][1]) < s['r'] for s in squares): cell[z * nx + x] = 2
    for q in plots: paint(*q['box'], 3)
    for h in halls[:2]: w, d = HALL[h['kind']][:2]; paint(h['c'][0] - w / 2, h['c'][1] - d / 2, h['c'][0] + w / 2, h['c'][1] + d / 2, 4)
    for h in huts: paint(h['c'][0] - 2, h['c'][1] - 2.5, h['c'][0] + 2, h['c'][1] + 2.5, 4)
    for v in cell:
        if v != 9: count[v] += 1
    inside = sum(count.values())
    kinds = {k: [q for q in plots if q['kind'] == k] for k in KIND}
    sizes = sorted(plots, key=lambda q: q['w'] * q['d'])
    street_len = sum(math.dist(a, b) for s in streets for a, b in zip(s['pts'], s['pts'][1:]))
    numbers = {
        'wall_m': round(sum(math.dist(p, q) for p, q in edges(WALL))), 'towers': len(towers), 'gate_towers': 2 * len(gates), 'gates': len(gates), 'wall_ground': [round(v, 2) for v in wall_ground],
        'walled_m2': round(area), 'inside_the_wall_m2': inside, 'streets_m': round(street_len),
        'plots': len(plots), **{k: len(v) for k, v in kinds.items()},
        'share': {'plots': round(count[3] / inside, 3), 'streets': round(count[1] / inside, 3), 'squares': round(count[2] / inside, 3), 'halls': round(count[4] / inside, 4), 'open': round(count[0] / inside, 3)},
        'smallest': [sizes[0]['id'], round(sizes[0]['w'], 2), sizes[0]['d'], sizes[0]['kind']], 'largest': [sizes[-1]['id'], round(sizes[-1]['w'], 2), sizes[-1]['d'], sizes[-1]['kind']],
        'widths': {k: [round(min(q['w'] for q in v), 2), round(max(q['w'] for q in v), 2)] for k, v in kinds.items()},
        'with_neighbour': sum(1 for q in plots if q['next']), 'plots_off_level_m': round(flat, 2)}
    return dict(gates=gates, towers=towers, wall_solids=wall_solids, streets=streets, squares=squares, plots=plots, halls=halls, huts=huts, numbers=numbers)


def hall_walls(h):
    """a hall's walls as solids, its door's gap in the front (-z); the stables' front is open"""
    w, d, door, eaves = HALL[h['kind']]; x, z = W(*h['c']); t = HALL_WALL[h['kind']] / 2; S = []
    add = lambda lx, lz, hx, hz: S.append(P.box(x, z, h['deg'], lx, lz, hx, hz, eaves))
    add(0, d / 2 - t, w / 2, t); add(-(w / 2 - t), 0, t, d / 2); add(w / 2 - t, 0, t, d / 2)
    if door:
        half = (w / 2 - door / 2) / 2
        add(-(door / 2 + half), -(d / 2 - t), half, t); add(door / 2 + half, -(d / 2 - t), half, t)
    return S


def rail(rect, gate=None, side='s'):
    """a rail fence's solids: four thin lines, 1.1 m high, the gate's gap in its side"""
    x0, z0, x1, z1 = rect; S = []
    def line(a, b, gap):
        for p, q in ([(a, b)] if not gap else [(a, gap[0]), (gap[1], b)]):
            horiz = p[1] == q[1]
            S.append([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, abs(q[0] - p[0]) / 2 if horiz else 0.06, 0.06 if horiz else abs(q[1] - p[1]) / 2, 0, 1.1])
    g = lambda s: gate and side == s
    line((x0, z0), (x1, z0), [(gate[0], z0), (gate[1], z0)] if g('n') else None); line((x0, z1), (x1, z1), [(gate[0], z1), (gate[1], z1)] if g('s') else None)
    line((x0, z0), (x0, z1), [(x0, gate[0]), (x0, gate[1])] if g('w') else None); line((x1, z0), (x1, z1), [(x1, gate[0]), (x1, gate[1])] if g('e') else None)
    return S


def site():
    """the town as a description for tools/bake/site.py (tools/bake/sites/genesis.py hands it on)"""
    t = plan(); N = t['numbers']
    old = json.load(open(os.path.join(HERE, 'old', 'levels', 'world.json')))['data']['places']
    npc = {n['id']: n for p in old if p.get('id') in ('genesis', 'tourney') for n in p.get('npcs', [])}
    look = lambda i: {k: npc[i][k] for k in ('name', 'look', 'lines')} | ({'greet': npc[i]['greet']} if 'greet' in npc[i] else {})
    halls = [{'id': h['id'], 'kind': h['kind'], 'c': W(*h['c']), 'deg': h['deg']} for h in t['halls']]
    extra_solids = t['wall_solids'] + [s for h in t['halls'] for s in hall_walls(h)] + P.round_solid(CX, CZ, 5.6, 1.2)
    tourney, field = [1084, -50, 1116, -30], [602, 138, 646, 154]
    extra_solids += rail(tourney, [1097, 1103], 's') + rail(field)
    marks = [[h['id'], [*W(*h['c']), HALL[h['kind']][0] / 2 + 0.6, HALL[h['kind']][1] / 2 + 0.6, h['deg']]] for h in t['halls']]
    marks.append(['the fountain', [CX, CZ, 6, 6, 0]])
    g = next(h for h in t['halls'] if h['kind'] == 'guild'); dx, dz = P.rot(HALL['guild'][0] / 2 + 1.65, 0, g['deg'])     # the guild's chimney stack outside its own +x gable: 2 m kept free
    marks.append(["the guild's chimney", [CX + g['c'][0] + dx, CZ + g['c'][1] + dz, 1.0, 1.6, g['deg']]])
    props = []
    def stand(k):
        h = next(h for h in t['halls'] if h['kind'] == k); dx, dz = P.rot(*STAND[k], h['deg']); x, z = W(*h['c']); return [round(x + dx, 2), round(z + dz, 2)]
    for a in range(8):                                       # benches round the fountain, their backs to the square's rim
        ang = math.radians(22.5 + 45 * a); props.append({'kind': 'bench', 'pos': W(10 * math.cos(ang), 10 * math.sin(ang)), 'rot': round(-(math.degrees(ang) + 90) % 360, 1)})
    lamps = [(sx * 22.3, sz * 22.3) for sx in (-1, 1) for sz in (-1, 1)]
    lamps += [(sx * x, (5.3 if i % 2 else -5.3) * sx) for sx in (-1, 1) for i, x in enumerate((62, 106, 150, 194))]
    lamps += [((5.3 if i % 2 else -5.3) * sz, sz * z) for sz in (-1, 1) for i, z in enumerate((64, 100, 136))]
    lamps += [(sx * (A - 13), sz * 5.3) for sx in (-1, 1) for sz in (-1, 1)] + [(sx * 5.3, sz * (B - 13)) for sx in (-1, 1) for sz in (-1, 1)]
    props += [{'kind': 'lamppost', 'pos': W(x, z), 'rot': 0} for x, z in lamps]
    # outside the wall: the stables by the west gate (the road from Blockshire), the lists in the east, the fields in the south-west
    # (a tent's opening looks straight at its sleeper's day spot: Hob's east along z -26.5, Sir Aldric's north through the lists' gate)
    props += [{'kind': 'tent', 'pos': [522, -26.5], 'rot': 270, 'color': '#5a3a22'}, {'kind': 'barrel', 'pos': [546.2, -15.6]}, {'kind': 'haystack', 'pos': [522, -32.5]},
              {'kind': 'tent', 'pos': [1100, -22], 'rot': 0, 'color': '#2f4f7a'},
              {'kind': 'banner', 'pos': [1083, -51], 'rot': 0, 'color': '#2f4f7a'}, {'kind': 'banner', 'pos': [1117, -51], 'rot': 0, 'color': '#7a2a2a'},
              {'kind': 'banner', 'pos': [1083, -29], 'rot': 180, 'color': '#7a2a2a'}, {'kind': 'banner', 'pos': [1117, -29], 'rot': 180, 'color': '#2f4f7a'},
              {'kind': 'bench', 'pos': [1092, -53], 'rot': 0}, {'kind': 'bench', 'pos': [1100, -53], 'rot': 0}, {'kind': 'bench', 'pos': [1108, -53], 'rot': 0},
              {'kind': 'stump', 'pos': [1094, -40]}, {'kind': 'stump', 'pos': [1106, -40]},
              {'kind': 'windmill', 'pos': [592, 144], 'rot': 150},
              {'kind': 'haystack', 'pos': [608, 144]}, {'kind': 'haystack', 'pos': [616, 148]}, {'kind': 'haystack', 'pos': [632, 145]}, {'kind': 'haystack', 'pos': [640, 149]},
              {'kind': 'cart', 'pos': [624, 135], 'rot': 0}]
    people = [
        {'id': 'registrar', **look('registrar'), 'role': 'registrar', 'plots': True, 'pos': stand('townhall'), 'lookAt': [stand('townhall')[0], -60], 'talkTurn': True,
         'body': {'gender': 1.0, 'age': 0.8, 'muscle': 0.35, 'weight': 0.5, 'height': 0.5, 'skin': 'old_caucasian_male', 'hair': 'short02', 'beard': 'short'},
         'wear': [{'piece': 'robe', 'color': '#2f4f7a'}, {'piece': 'pants', 'color': '#2a2a30'}, {'piece': 'shoes', 'color': '#2a2420'}],
         'bed': {'hut': 'lodging_registrar'}, 'hours': [6.4, 12.5, 18.5, 20.6]},
        {'id': 'guildmaster', **look('guildmaster'), 'role': 'guildmaster', 'dailies': True, 'pos': stand('guild'), 'lookAt': [stand('guild')[0], -60], 'talkTurn': True,
         'body': {'gender': 1.0, 'age': 0.55, 'muscle': 0.7, 'weight': 0.55, 'height': 0.6, 'skin': 'middleage_caucasian_male', 'hair': 'short01', 'beard': 'short'},
         'wear': [{'piece': 'tunic', 'color': '#5a3a22'}, {'piece': 'pants', 'color': '#3b2f25'}, {'piece': 'boots', 'color': '#2a2420'}, {'piece': 'hood', 'color': '#7a2a2a'}],
         'bed': {'hut': 'lodging_guild'}, 'hours': [5.6, 12.5, 18.5, 22.4]},
        {'id': 'stablemaster', **look('stablemaster'), 'role': 'stablemaster', 'pos': [536, -26.5], 'lookAt': [536, -40], 'talkTurn': True,
         'body': {'gender': 1.0, 'age': 0.5, 'muscle': 0.65, 'weight': 0.6, 'height': 0.5, 'skin': 'middleage_caucasian_male', 'hair': 'short03', 'beard': 'short'},
         'wear': [{'piece': 'shirt', 'color': '#5a4a2a'}, {'piece': 'woolpants', 'color': '#3a2a1a'}, {'piece': 'boots', 'color': '#3b2f25'}],
         'bed': {'tent': 0}, 'hours': [5.0, 12.5, 18.5, 21.0]},
        {'id': 'aldric', **look('aldric'), 'role': 'knight', 'pos': [1100, -44], 'lookAt': [1100, -36], 'talkTurn': True,
         'body': {'gender': 1.0, 'age': 0.5, 'muscle': 0.85, 'weight': 0.55, 'height': 0.7, 'skin': 'middleage_caucasian_male', 'hair': 'short01', 'beard': 'short'},
         'wear': [{'piece': 'tunic', 'color': '#9aa1ab'}, {'piece': 'pants', 'color': '#3b2f25'}, {'piece': 'boots', 'color': '#3b2f25'}, {'piece': 'gloves', 'color': '#5a4a3a'}],
         'bed': {'tent': 1}, 'hours': [6.0, 12.5, 18.5, 21.5]},
    ]
    # the way from each tent's bed straight to the day spot must be free (the house walks straight where its search finds no way round)
    tents = [q for q in props if q['kind'] == 'tent']
    for v in people:
        if 'tent' not in v['bed']: continue
        a, b = tents[v['bed']['tent']]['pos'], v['pos']; n = int(math.dist(a, b) / 0.1) + 1; T = [q for q in props if q['kind'] in ('tent', 'haystack', 'barrel', 'stump', 'bench')]
        for i in range(n + 1):
            x, z = a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n
            for s_ in extra_solids:
                if len(s_) == 6 and P.overlap(P.corners(x, z, 0.3, 0.3, 0), P.corners(s_[0], s_[1], s_[2], s_[3], s_[4])): raise SystemExit(f"genesis: {v['id']}: the straight way from the tent to {b} meets the solid {s_}")
    return {
        'id': 'genesis', 'title': 'Genesis', 'origin': [0, 0],
        'note': "the town that those who live in it will build: wall, streets, plots (nobody can buy yet), the town hall, the adventurers' guild; outside the wall the stables, the tourney ground, the fields with the mill. Planned and baked by tools/bake/genesis.py (through site.py). Turns: a thing's own -z is its front; deg 0 looks north (-z), 90 west, 180 south, 270 east; a gate's dir looks out of the town; a plot's front lies on its street.",
        'numbers': N,
        'wall': {'h': WALL_H, 'thick': WALL_T, 'sense': 'the points run east side southwards, then west along the south, north along the west, east along the north: seen from above with north (-z) up, clockwise; the town lies to the right of each stretch', 'points': [W(*p) for p in WALL], 'towers': [{'at': W(*c), 'r': TOWER_R, 'h': TOWER_H} for c in t['towers']],
                 'gates': [{'id': i, 'at': W(*at), 'dir': d, 'width': GATE_W, 'h': GATE_H} for i, at, d in t['gates']]},
        'streets': [{'id': s['id'], 'pts': [W(*p) for p in s['pts']], 'width': s['width'], 'kind': s['kind']} for s in t['streets']],
        'squares': [{'id': s['id'], 'at': W(*s['at']), 'r': s['r']} for s in t['squares']],
        'fountain': {'at': [CX, CZ], 'r': 6},
        'plots': [{'id': q['id'], 'c': W(*q['c']), 'w': round(q['w'], 2), 'd': round(q['d'], 2), 'deg': q['deg'], 'kind': q['kind'], 'street': q['street'], 'next': q['next']} for q in t['plots']],
        'halls': halls,
        'huts': [{'id': h['id'], 'pos': W(*h['c']), 'size': list(h['size']), 'rot': h['rot'], 'lit': True, 'trim': '#2f4f7a' if 'registrar' in h['id'] else '#7a2a2a', 'inside': ['bed', 'shelf'],
                  'blanket': '#2f4f7a' if 'registrar' in h['id'] else '#7a2a2a', 'door': {'id': 'door_' + h['id'], 'label': "The registrar's lodging" if 'registrar' in h['id'] else "The guild master's lodging", 'opens': 'hand'}} for h in t['huts']],
        'props': props,
        'late_props': [{'kind': 'rail_fence', 'rect': tourney, 'gate': [1097, 1103], 'side': 's'}, {'kind': 'rail_fence', 'rect': field}],
        'people': people,
        'extra': {'solids': extra_solids, 'marks': marks},
    }


if __name__ == '__main__':
    spec = importlib.util.spec_from_file_location('sitebake', os.path.join(HERE, 'site.py')); sb = importlib.util.module_from_spec(spec); spec.loader.exec_module(sb)
    if '--plan' in sys.argv:
        print(json.dumps(plan()['numbers'], indent=1)); raise SystemExit
    sb.bake('genesis')
    print(json.dumps(json.load(open(os.path.join(HERE, '..', '..', 'content', 'core', 'places', 'genesis.json')))['numbers'], indent=1))
