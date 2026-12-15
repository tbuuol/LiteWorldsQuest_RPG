#!/usr/bin/env python3
"""Plans and bakes Genesis, the town that those who live in it will build: content/core/places/genesis.json.

    python3 tools/bake/genesis.py            (plans, checks, then bakes through tools/bake/site.py)
    python3 tools/bake/genesis.py --plan     (plans and checks only: prints the numbers)

The town as the user ordered it (2026-12-13, /state/log/lwq-genesis-ausbau-plan-2026-12-13.md): a grown town, a
rectangular core with three quarters, each in its own walls, reached only through the core (no outer gates, no bridge;
the core's west gate is the one way out). The ground is shaped for it by tools/bake/shape_genesis.py:

  core      x 554..1026, z -200..120, flat at 7.0: the town's wall (`wall`, 3 m thick, 9 m high) with four gates in the
            middles of its sides (north into the noble quarter, east into the lower town, south into the harbour, west
            out to the stables and the road); towers (r 4.5, 14 m) at the corners and every 60 m or less
  noble     x 554..1026, z -350..-200, flat at 11.0 ("Noble Quarter"): its own wall on three sides (the north one a
            retaining wall on the river's bank); the ramp up from the north gate (x 782..798, z -203..-240) between two
            stone cheeks; the cathedral on its podium (top 14.0) with the stair down to the avenue; noble estates
            (about 20 x 30 m) and shops near the axis: everything there paid in tBTC
  lower     the polygon (1026,-350) (1180,-350) (1212,-318) (1222,-50) (1196,10) (1150,50) (1026,50), flat at 4.0
            ("Lower Town"), between the wall and the river: the ramp down from the east gate (z -48..-32, x 1029..1060)
            between stone cheeks; a grid of workshops (14 x 18)
  outside   by the west gate: the stables, south of the road Sir Aldric's lists with his tent, north of it the fields
            with the mill (the user: the lists stand outside the walls, never in a quarter)
  harbour   x 580..1000, z 120..198 ("Harbour"), the ground falling from 7 to 2 m: walls west and east down into the sea,
            open to the water; homes up the slope, shops on the quay; the quay's stone edge, four piers, two cogs at anchor,
            fishers' boats

Plots: four kinds, home (about 10 x 14), shop (about 12 wide, along the main axes gate -> fountain in the core, near
the axis in the noble quarter, on the quay), workshop (about 14 x 18: the lower town, and a few in the core along its
wall), noble (about 20 x 30, the noble quarter only). Every plot on a street, its front (-z) on it; blocks two plots
deep, back to back; widths fitted so that every row fills its stretch (within a fifth of the kind's width); neighbours
share full sides; each plot says its quarter and the coin it will be paid in (tBTC in the noble quarter, else tLTC).
Nobody can buy yet.

Turns as everywhere: a thing's own -z is its front; deg 0 looks north (-z), 90 west, 180 south, 270 east. A gate's
"dir" is such a turn, its front looking OUT of the town.

Checks, on any of which nothing is written: the core's ground inside its wall at 7.0; every plot at least 10 m inside
its quarter's walls, in no street, square, hall, lodging, podium, ramp, the tourney or the fields, in no other plot, its
front on its street, on its quarter's level (within 0.3 m; the harbour's plots lie on its slope: reported); every
street joined to a gate; then site.py's own (nothing in anything else, nothing floating, no tree or rock in a thing,
everybody's day walkable)."""
import importlib.util, json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import places as P

CX, CZ = 790, -40                 # the fountain
LEVEL = {'core': 7.0, 'noble': 11.0, 'lower': 4.0, 'harbour': None}
COIN = {'core': 'tLTC', 'noble': 'tBTC', 'lower': 'tLTC', 'harbour': 'tLTC'}
QUARTERS = {'core': ('Genesis', [(554, -200), (1026, -200), (1026, 120), (554, 120)]),
            'noble': ('Noble Quarter', [(554, -350), (1026, -350), (1026, -200), (554, -200)]),
            'lower': ('Lower Town', [(1026, -350), (1180, -350), (1212, -318), (1222, -50), (1196, 10), (1150, 50), (1026, 50)]),
            'harbour': ('Harbour', [(580, 120), (1000, 120), (1000, 198), (580, 198)])}
A, B = 236, 160                   # the core's half sizes (from the fountain)
WALL = [(CX + A, CZ - B), (CX + A, CZ + B), (CX - A, CZ + B), (CX - A, CZ - B)]      # east side southwards, then west, north, east
WALL_H, WALL_T, TOWER_R, TOWER_H, TOWER_OUT, TOWER_EVERY = 9, 3, 4.5, 14, 2.0, 60
GATE_W, GATE_H = 6, 6
GATE_FLANK, GATE_DEEP = 3.6, WALL_T + 2.2      # the client's gate (city.js): two flanking towers of this radius, centred GATE_W / 2 + GATE_FLANK
                                             # along the wall from the gate's middle; a block this deep with the passage through it
QW_H, QW_T, QT_R, QT_OUT = 7, 2.5, 3.5, 1.25   # the quarters' walls (`walls`): height over the higher side, thickness; their towers
                                             # (r, how far outside the line: so that they reach no more than 2.25 m inside)
FRONT_GAP = 0.5                              # between a plot's front and its street's edge: the corner stones, the cord, the board with its number
INSET = 10.0                                 # plots begin this far inside a quarter's wall line
RING_MID, RING_W = 6.5, 7
SQUARE_R, GATE_SQ = 30, 8
KIND = {'home': (10, 14), 'shop': (12, 18), 'workshop': (14, 18), 'noble': (20, 30)}
HALL = {'townhall': (22, 14, 2.4, 7.0), 'guild': (18, 12, 2.0, 6.0), 'stables': (16, 8, None, 3.5), 'cathedral': (44, 30, None, 30.0)}   # width, depth, door, eaves
HALL_WALL = {'townhall': 0.6, 'guild': 0.5, 'stables': 0.3}
STAND = {'townhall': (6.2, 4.6), 'guild': (4.2, 4.7)}         # where the clerk stands behind the counter, in the hall's own frame (the client's halls.js)
# the cathedral (halls.js): where it stands, its podium and stair; the building's own extent and its porch (from the client)
CATH = {'c': (790, -307), 'deg': 180, 'podium': (752, -335, 828, -280), 'top': 14.0, 'stair': (772, -280, 808, -264), 'from': 11.0}
CATH_BODY, CATH_PORCH = (767.7, -322.7, 812.3, -292.0), (785.0, -292.0, 795.0, -290.5)
RAMP_N = (782, -240, 798, -203)            # x0, z0, x1, z1: from 7.0 at z -203 up to 11.0 at z -240
RAMP_E = (1029, -48, 1060, -32)            # from 7.0 at x 1029 down to 4.0 at x 1060
TOURNEY, TOURNEY_GATE = [524, 12, 544, 44], [535, 541]      # outside the west gate, south of the caravan's camp (x 512..532, z -20..-2) and
                                                            # clear of its people's day (the user: never in a quarter); its gate on the north side
FIELD = [528, -98, 544, -66]
R = lambda v: round(v, 2)
rc = lambda x, z: (CX + x, CZ + z)          # the core's own numbers (from the fountain) into the world's


def edges(poly): return list(zip(poly, poly[1:] + poly[:1]))

def area(poly): return sum(p[0] * q[1] - q[0] * p[1] for p, q in edges(poly)) / 2

def normals(poly):
    """each side of a convex polygon with its unit normal into the polygon"""
    s = 1 if area(poly) > 0 else -1; out = []
    for p, q in edges(poly):
        dx, dz = q[0] - p[0], q[1] - p[1]; ln = math.hypot(dx, dz); out.append(((p, q), (-dz / ln * s, dx / ln * s)))
    return out

def depth(poly, x, z):
    """how far inside the polygon's line the point lies (negative: outside)"""
    return min((x - p[0]) * n[0] + (z - p[1]) * n[1] for (p, q), n in normals(poly))

def offset(poly, m):
    """the polygon's line moved m inwards (outwards if negative): its corners"""
    S = normals(poly); out = []
    for i in range(len(poly)):
        (p0, q0), n0 = S[i - 1]; (p1, q1), n1 = S[i]
        a0 = (p0[0] + n0[0] * m, p0[1] + n0[1] * m); d0 = (q0[0] - p0[0], q0[1] - p0[1])
        a1 = (p1[0] + n1[0] * m, p1[1] + n1[1] * m); d1 = (q1[0] - p1[0], q1[1] - p1[1])
        den = d0[0] * d1[1] - d0[1] * d1[0]; t = ((a1[0] - a0[0]) * d1[1] - (a1[1] - a0[1]) * d1[0]) / den
        out.append((a0[0] + d0[0] * t, a0[1] + d0[1] * t))
    return out

def seg_rect(a, b, w):
    """a stretch as a turned rectangle [cx, cz, hx, hz, deg]"""
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, math.dist(a, b) / 2, w / 2, -math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))]

def solid(r, h, y=None):
    return [round(r[0], 3), round(r[1], 3), round(r[2], 3), round(r[3], 3), round(r[4] % 360, 3), round(h, 3)] + ([[round(y[0], 3), round(y[1], 3)]] if y else [])

def box(x0, z0, x1, z1): return [(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, 0]


def plan():
    bad = []
    G = P.ground_at
    sea = json.load(open(os.path.join(HERE, '..', '..', 'content', 'core', 'world', 'ground.json')))['sea']

    # ---- the core's wall: towers, gates, solids
    gates = [('gate_e', rc(A, 0), 270), ('gate_w', rc(-A, 0), 90), ('gate_n', rc(0, -B), 0), ('gate_s', rc(0, B), 180)]
    core = QUARTERS['core'][1]
    SIDES = normals(WALL)
    towers = offset(WALL, -TOWER_OUT)
    wall_solids = []
    for (p, q), n in SIDES:
        ln = math.dist(p, q); u = ((q[0] - p[0]) / ln, (q[1] - p[1]) / ln)
        at = lambda t: (p[0] + u[0] * t - n[0] * TOWER_OUT, p[1] + u[1] * t - n[1] * TOWER_OUT)
        g = next((g for g in gates if abs((g[1][0] - p[0]) * n[0] + (g[1][1] - p[1]) * n[1]) < 0.01 and 0 < (g[1][0] - p[0]) * u[0] + (g[1][1] - p[1]) * u[1] < ln), None)
        if not g: bad.append(f'the wall from {p} to {q}: no gate'); continue
        if abs(math.dist(p, g[1]) - ln / 2) > 0.01: bad.append(f'{g[0]}: not in the middle of its side')
        m = ln / 2 - GATE_W / 2 - GATE_FLANK; k = math.ceil(m / TOWER_EVERY)
        towers += [at(m * i / k) for i in range(1, k)] + [at(ln - m * i / k) for i in range(1, k)]
        for t0, t1 in ((0, m), (ln - m, ln)):
            a, b = (p[0] + u[0] * t0, p[1] + u[1] * t0), (p[0] + u[0] * t1, p[1] + u[1] * t1)
            wall_solids.append(solid(seg_rect(a, b, WALL_T), WALL_H))
        mid = (p[0] + u[0] * ln / 2, p[1] + u[1] * ln / 2); on = lambda t: (mid[0] + u[0] * t, mid[1] + u[1] * t)
        for s in (-1, 1):       # the gate: its two flanking towers, the block's two cheeks, the block over the passage
            c = on(s * (GATE_W / 2 + GATE_FLANK)); wall_solids += P.round_solid(round(c[0], 3), round(c[1], 3), GATE_FLANK, TOWER_H)
            wall_solids.append(solid(seg_rect(on(s * GATE_W / 2), on(s * (GATE_W / 2 + GATE_FLANK)), GATE_DEEP), WALL_H))
        lv = 7.0
        wall_solids.append(solid(seg_rect(on(-GATE_W / 2), on(GATE_W / 2), GATE_DEEP), WALL_H - GATE_H, [lv + GATE_H, lv + WALL_H]))
        # the ground on the inside, 3 m off the wall's face: the core's level all along
        for t in range(4, int(ln) - 3, 2):
            x, z = p[0] + u[0] * t + n[0] * (WALL_T / 2 + 3), p[1] + u[1] * t + n[1] * (WALL_T / 2 + 3)
            if abs(G(x, z) - 7.0) > 0.3: bad.append(f'the core inside its wall at ({x:.0f}, {z:.0f}): ground {G(x, z):.2f}'); break
    for t in towers: wall_solids += P.round_solid(round(t[0], 3), round(t[1], 3), TOWER_R, TOWER_H)
    for gid, (x, z), _ in gates:
        if abs(G(x, z) - 7.0) > 0.15: bad.append(f'{gid}: its passage lies at {G(x, z):.2f}')

    # ---- the quarters' walls: open lines (no gates), towers a little outside
    def qwall(wid, pts, inside, corners, more=()):
        """a quarter's wall along pts (an open line); inside: a point on the quarter's side; towers at the line's points
        listed in corners, every TOWER_EVERY m or less between its points, and at the points in more (on the line)"""
        S, T, nrm = [], [], []
        for p, q in zip(pts, pts[1:]):
            ln = math.dist(p, q); u = ((q[0] - p[0]) / ln, (q[1] - p[1]) / ln); n = (-u[1], u[0])
            if (inside[0] - p[0]) * n[0] + (inside[1] - p[1]) * n[1] < 0: n = (-n[0], -n[1])     # into the quarter
            nrm.append(n); S.append(solid(seg_rect(p, q, QW_T), QW_H + 4))
            k = max(1, math.ceil(ln / TOWER_EVERY))
            T += [(p[0] + u[0] * ln * j / k - n[0] * QT_OUT, p[1] + u[1] * ln * j / k - n[1] * QT_OUT) for j in range(1, k)]
        for i in corners:
            ns = [nrm[j] for j in (i - 1, i) if 0 <= j < len(nrm)]; nx, nz = sum(n[0] for n in ns), sum(n[1] for n in ns); ln = math.hypot(nx, nz)
            T.append((pts[i][0] - nx / ln * QT_OUT, pts[i][1] - nz / ln * QT_OUT))
        for x, z in more: T.append((x - nrm[0][0] * QT_OUT, z - nrm[0][1] * QT_OUT))
        for t in T: S += P.round_solid(round(t[0], 3), round(t[1], 3), QT_R, QW_H + 4)
        return {'id': wid, 'points': [[R(x), R(z)] for x, z in pts], 'h': QW_H, 'thick': QW_T,
                'towers': [{'at': [R(x), R(z)], 'r': QT_R, 'h': QW_H + 4} for x, z in T]}, S
    lowp = QUARTERS['lower'][1]
    walls, quarter_solids = [], []
    for wid, pts, inside, cs, more in (('noble_wall', [(554, -200), (554, -350), (1026, -350), (1026, -200)], (790, -275), (1, 2), ()),
                                       ('lower_wall', lowp, (1120, -150), (1, 2, 3, 4, 5), ()),
                                       ('harbour_wall_w', [(580, 120), (580, 201)], (790, 160), (), [(580, 194)]),     # its last tower on the quay, not in the sea
                                       ('harbour_wall_e', [(1000, 120), (1000, 201)], (790, 160), (), [(1000, 194)])):
        w, S = qwall(wid, pts, inside, cs, more); walls.append(w); quarter_solids += S

    # ---- the ramps' cheeks, the cathedral's podium, rails and the stair's cheeks: blocks (drawn) and solids
    blocks, block_solids = [], []
    def add_block(x0, z0, x1, z1, y0, y1, mat='stone'):
        b = box(x0, z0, x1, z1); blocks.append({'box': [round(v, 3) for v in b], 'y': [round(y0, 3), round(y1, 3)], 'mat': mat})
        block_solids.append(solid(b, y1 - y0, (y0, y1)))
    rn = lambda z: 7.0 + 4.0 * (-203 - z) / 37          # the north ramp's height
    for x0 in (RAMP_N[0] - 4, RAMP_N[2] + 2):          # its cheeks on the noble ground beside it, 2 m clear of its edge
        add_block(x0, -240, x0 + 2, -204, rn(-204) - 0.4, 12.1)
    re = lambda x: 7.0 - 3.0 * (x - 1029) / 31           # the east ramp's height
    for z0 in (RAMP_E[1] - 4, RAMP_E[3] + 2):          # its cheeks on the lower ground beside it, stepped down with it
        for x in range(1030, 1060, 5):
            add_block(x, z0, x + 5, z0 + 2, 3.7, re(x) + 1.1)
    px0, pz0, px1, pz1 = CATH['podium']; top = CATH['top']; sx0, sz0, sx1, sz1 = CATH['stair']
    RT = 0.5                                             # the podium's parapet: 0.5 thick, a metre high, inside its edge
    add_block(px0, pz0, px1, pz0 + RT, top, top + 1.0)
    add_block(px0, pz0 + RT, px0 + RT, pz1, top, top + 1.0); add_block(px1 - RT, pz0 + RT, px1, pz1, top, top + 1.0)
    add_block(px0 + RT, pz1 - RT, sx0 - 1.0, pz1, top, top + 1.0); add_block(sx1 + 1.0, pz1 - RT, px1 - RT, pz1, top, top + 1.0)
    rs = lambda z: CATH['from'] + (top - CATH['from']) * (sz1 - z) / (sz1 - sz0)   # the stair's height
    for x0 in (sx0 - 1.0, sx1):                          # the stair's cheeks: a metre wide, stepped with it, a metre over its steps
        for z in range(int(sz0), int(sz1), 4):
            add_block(x0, z, x0 + 1.0, z + 4, CATH['from'] - 0.3, rs(z) + 1.0)
    podium_solid = solid(box(px0, pz0, px1, pz1), top - CATH['from'] + 0.5, (CATH['from'] - 0.5, top))
    cath_solids = [solid(box(*CATH_BODY), 36, (top - 0.1, top + 36)), solid(box(*CATH_PORCH), 7, (top - 0.1, top + 7))]
    floors = [{'id': 'podium', 'rect': [px0, pz0, px1, pz1], 'y': top},
              {'id': 'cathedral_stair', 'rect': [sx0, sz0, sx1, sz1], 'y': [top, CATH['from']], 'along': 'z'}]

    # ---- streets and squares
    ring = offset(core, RING_MID)
    streets = [{'id': 'main_street', 'pts': [rc(-A - 14, 0), rc(A + 14, 0)], 'width': 12, 'kind': 'main'},
               {'id': 'avenue', 'pts': [(CX, -264), (CX, 191)], 'width': 12, 'kind': 'main'},
               {'id': 'ring', 'pts': ring + ring[:1], 'width': RING_W, 'kind': 'street'}]
    for i, z in enumerate((48.5, 83.5, 118.5), 1):
        for tag, s in (('n', -1), ('s', 1)):
            streets.append({'id': f'street_{tag}{i}', 'pts': [rc(-(A - RING_MID), s * z), rc(A - RING_MID, s * z)], 'width': 7, 'kind': 'street'})
    for tag, s in (('w', -1), ('e', 1)):
        streets.append({'id': f'cross_{tag}1', 'pts': [rc(s * 49.5, -(B - RING_MID)), rc(s * 49.5, B - RING_MID)], 'width': 7, 'kind': 'street'})
        streets.append({'id': f'lane_{tag}2', 'pts': [rc(s * 139.5, -(B - RING_MID)), rc(s * 139.5, B - RING_MID)], 'width': 4, 'kind': 'lane'})
    halls = [{'id': 'townhall', 'kind': 'townhall', 'c': rc(-19, -37), 'deg': 180}, {'id': 'guild', 'kind': 'guild', 'c': rc(17, -37), 'deg': 180},
             {'id': 'stables', 'kind': 'stables', 'c': rc(-254, 20), 'deg': 0},
             {'id': 'cathedral', 'kind': 'cathedral', 'c': CATH['c'], 'deg': CATH['deg']}]
    for h in halls[:2]:
        fz = h['c'][1] + HALL[h['kind']][1] / 2; x = h['c'][0]
        streets.append({'id': 'lane_' + h['id'], 'pts': [(x, fz), (x, CZ - math.sqrt(SQUARE_R ** 2 - (x - CX) ** 2) + 1.5)], 'width': 4, 'kind': 'lane'})
    # the noble quarter: its way across before the cathedral, a way behind, a ring along its walls (not along the core's)
    streets += [{'id': 'noble_way', 'pts': [(560.5, -252), (1019.5, -252)], 'width': 10, 'kind': 'main'},
                {'id': 'noble_way_w', 'pts': [(560.5, -297), (750, -297)], 'width': 8, 'kind': 'street'},
                {'id': 'noble_way_e', 'pts': [(830, -297), (1019.5, -297)], 'width': 8, 'kind': 'street'},
                {'id': 'noble_ring', 'pts': [(560.5, -216), (560.5, -343.5), (1019.5, -343.5), (1019.5, -216)], 'width': RING_W, 'kind': 'street'}]
    # the lower town: its way from the east gate's ramp, one street north-south, streets across, a ring along its walls
    lring = offset(lowp, RING_MID)
    reach = lambda poly, z: max(p[0] + (q[0] - p[0]) * (z - p[1]) / (q[1] - p[1]) for p, q in edges(poly) if p[1] != q[1] and min(p[1], q[1]) <= z <= max(p[1], q[1]))
    LZ = [-305.5, -261.5, -217.5, -173.5, -129.5, -85.5]
    streets += [{'id': 'lower_way', 'pts': [(1029, -40), (reach(lring, -40), -40)], 'width': 10, 'kind': 'main'},
                {'id': 'lower_cross', 'pts': [(1120, -343.5), (1120, 43.5)], 'width': 8, 'kind': 'street'},
                {'id': 'lower_ring', 'pts': [(1040, -343.5)] + lring[1:6] + [(1040, 43.5)], 'width': RING_W, 'kind': 'street'}]
    for i, z in enumerate(LZ + [5.5], 1):
        streets.append({'id': f'lower_street_{i}', 'pts': [(1036, z), (reach(lring, z), z)], 'width': 8, 'kind': 'street'})
    # the harbour: a lane across its slope, the quay
    streets += [{'id': 'harbour_lane', 'pts': [(584, 150), (996, 150)], 'width': 7, 'kind': 'street'},
                {'id': 'quay', 'pts': [(584, 191), (996, 191)], 'width': 10, 'kind': 'main'}]
    squares = [{'id': 'fountain_square', 'at': (CX, CZ), 'r': SQUARE_R}] + [{'id': 'square_' + g[0], 'at': rc((A - INSET) * ((g[1][0] - CX) / A), (B - INSET) * ((g[1][1] - CZ) / B)), 'r': GATE_SQ} for g in gates]
    rects = [(s['id'], seg_rect(a, b, s['width'])) for s in streets for a, b in zip(s['pts'], s['pts'][1:])]

    # ---- plots
    plots = []
    def put(x0, x1, z0, z1, kind, street, front, q):       # front: 'n', 's', 'e', 'w': the side its street lies on
        deg = {'n': 0, 's': 180, 'w': 90, 'e': 270}[front]
        if front == 'n': z0 += FRONT_GAP
        elif front == 's': z1 -= FRONT_GAP
        elif front == 'w': x0 += FRONT_GAP
        else: x1 -= FRONT_GAP
        w, d = (x1 - x0, z1 - z0) if front in 'ns' else (z1 - z0, x1 - x0)
        plots.append({'c': ((x0 + x1) / 2, (z0 + z1) / 2), 'w': w, 'd': d, 'deg': deg, 'kind': kind, 'street': street, 'box': (x0, z0, x1, z1), 'quarter': q})
    def fit(a, b, wn):
        ln = b - a; n = max(1, round(ln / wn))
        if ln / n > wn * 1.2: n += 1
        if ln / n < wn * 0.8: n -= 1
        return [(a + ln * i / n, a + ln * (i + 1) / n) for i in range(n)] if n >= 1 else []
    def row(q, xa, xb, z0, z1, kind, street, front):
        """plots side by side along x from xa to xb in z0..z1, cut where the quarter's inset ends"""
        poly = QUARTERS[q][1]; ok = lambda x: depth(poly, x, z0) >= INSET - 1e-6 and depth(poly, x, z1) >= INSET - 1e-6
        xs = [x / 10 for x in range(int(math.ceil(xa * 10)), int(math.floor(xb * 10)) + 1) if ok(x / 10)]
        if not xs: return
        a, b = xs[0], xs[-1]
        for x0, x1 in fit(a, b, KIND[kind][0]): put(x0, x1, z0, z1, kind, street, front, q)
    def col(q, x0, x1, za, zb, kind, street, front):
        """plots one after another along z from za to zb in x0..x1"""
        for z0, z1 in fit(za, zb, KIND[kind][0]): put(x0, x1, z0, z1, kind, street, front, q)
    # the core, quarter by quarter of it (sx, sz the signs), in its own numbers
    SEG2, SEG3 = (53, 137.5), (141.5, A - INSET)
    for sx in (-1, 1):
        for sz in (-1, 1):
            t = 'n' if sz < 0 else 's'
            def crow(xa, xb, za, zb, front_low, kind, street):
                x0, x1 = (xa, xb) if sx > 0 else (-xb, -xa); z0, z1 = (za, zb) if sz > 0 else (-zb, -za)
                front = ('n' if front_low else 's') if sz > 0 else ('s' if front_low else 'n')
                for a, b in fit(x0, x1, KIND[kind][0]): put(CX + a, CX + b, CZ + z0, CZ + z1, kind, street, front, 'core')
            for xa, xb in (SEG2, (SEG3[0], A - INSET - GATE_SQ)):                 # shops along the main street (gate -> fountain)
                crow(xa, xb, 6, 25.5, True, 'shop', 'main_street')
            for xa, xb in (SEG2, SEG3):
                crow(xa, xb, 25.5, 45, False, 'home', f'street_{t}1')
            for za, zb in ((52, 80), (87, 115), (122, 142)):                     # shops along the avenue (gate -> fountain)
                x0, x1 = (6, 25) if sx > 0 else (-25, -6); z0, z1 = (za, zb) if sz > 0 else (-zb, -za)
                col('core', CX + x0, CX + x1, CZ + z0, CZ + z1, 'shop', 'avenue', 'w' if sx > 0 else 'e')
            for xa, xb in ((25, 46), SEG2, SEG3):
                crow(xa, xb, 52, 66, True, 'home', f'street_{t}1')
                crow(xa, xb, 66, 80, False, 'home', f'street_{t}2')
                crow(xa, xb, 87, 101, True, 'home', f'street_{t}2')
                crow(xa, xb, 101, 115, False, 'home', f'street_{t}3')
                crow(xa, xb, 122, 136, True, 'home', f'street_{t}3')
            for xa, xb, kind in ((25, 46, 'home'), (SEG2[0], SEG2[1], 'home'), (SEG3[0], 184, 'home'), (184, SEG3[1], 'workshop')):   # along the ring: a few workshops by the wall
                crow(xa, xb, 136, 150, False, kind, 'ring')
        # the middle block's south half: a shop on the main street, two homes behind it
        x0, x1 = (32, 46) if sx > 0 else (-46, -32); put(CX + x0, CX + x1, CZ + 6, CZ + 22, 'shop', 'main_street', 'n', 'core')
        for xa, xb in ((26, 36), (36, 46)):
            x0, x1 = (xa, xb) if sx > 0 else (-xb, -xa); put(CX + x0, CX + x1, CZ + 23, CZ + 45, 'home', 'street_s1', 's', 'core')
    # the noble quarter: estates; shops near the axis
    for (xa, xb), shops in (((564, 777.5), 'hi'), ((802.5, 1016), 'lo')):           # south of the noble way, beside the ramp
        cut = xb - 48 if shops == 'hi' else xa + 48
        for a, b, kind in (((xa, cut, 'noble'), (cut, xb, 'shop')) if shops == 'hi' else ((xa, cut, 'shop'), (cut, xb, 'noble'))):
            row('noble', a, b, -247, -217, kind, 'noble_way', 'n')
    for (xa, xb), shops in (((564, 750), 'hi'), ((830, 1016), 'lo')):               # north of it, beside the cathedral's podium
        cut = xb - 36 if shops == 'hi' else xa + 36
        for a, b, kind in (((xa, cut, 'noble'), (cut, xb, 'shop')) if shops == 'hi' else ((xa, cut, 'shop'), (cut, xb, 'noble'))):
            row('noble', a, b, -287, -257, kind, 'noble_way', 's')
        row('noble', xa, xb, -331, -301, 'noble', 'noble_way_w' if xa < 790 else 'noble_way_e', 's')
    # the lower town: workshops between its streets, two deep
    zs = [(-40, 10, 'lower_way')] + [(z, 8, f'lower_street_{6 - i}') for i, z in enumerate(reversed(LZ))]   # from the way northwards
    zs = sorted(zs, key=lambda v: -v[0])
    for (za, wa, sa), (zb, wb, sb) in zip(zs, zs[1:]):                               # za south of zb
        s_edge, n_edge = za - wa / 2, zb + wb / 2; m = (s_edge + n_edge) / 2
        for xa, xb in ((1036, 1116), (1124, 1230)):
            row('lower', 1062 if (sa == 'lower_way' and xa < 1100) else xa, xb, m, s_edge, 'workshop', sa, 's')
            row('lower', xa, xb, n_edge, m, 'workshop', sb, 'n')
    n_edge = zs[-1][0] - zs[-1][1] / 2
    for xa, xb in ((1036, 1116), (1124, 1230)):
        row('lower', xa, xb, n_edge - 18, n_edge, 'workshop', zs[-1][2], 's')
    s_edge, n_edge = -35, 1.5                                                         # south of the way
    m = (s_edge + n_edge) / 2
    for xa, xb in ((1036, 1116), (1124, 1230)):
        row('lower', 1062 if xa < 1100 else xa, xb, s_edge, m, 'workshop', 'lower_way', 'n'); row('lower', xa, xb, m, n_edge, 'workshop', 'lower_street_7', 's')
    for xa, xb in ((1036, 1116), (1124, 1230)):
        row('lower', xa, xb, 9.5, 27.5, 'workshop', 'lower_street_7', 'n')
    # the harbour: homes up the slope, shops on the quay
    for xa, xb in ((590, 784), (796, 990)):
        row('harbour', xa, xb, 130, 146.5, 'home', 'harbour_lane', 's')
        row('harbour', xa, xb, 153.5, 169.75, 'home', 'harbour_lane', 'n')
        row('harbour', xa, xb, 169.75, 186, 'shop', 'quay', 's')
    plots.sort(key=lambda q: (round(q['c'][1], 1), round(q['c'][0], 1)))
    nd = max(3, len(str(len(plots))))
    for i, q in enumerate(plots, 1): q['id'] = f'G-{i:0{nd}d}'
    def sides(q):
        x0, z0, x1, z1 = q['box']; return [((x0, z0), (x1, z0)), ((x1, z0), (x1, z1)), ((x0, z1), (x1, z1)), ((x0, z0), (x0, z1))]
    by = {}
    for q in plots:
        for s in sides(q): by.setdefault(tuple(round(v, 2) for pt in s for v in pt), []).append(q['id'])
    for q in plots:
        q['next'] = sorted({o for s in sides(q) for o in by[tuple(round(v, 2) for pt in s for v in pt)] if o != q['id']})

    # ---- lodgings (two small houses in the middle block), and what else takes room
    huts = [{'id': 'lodging_registrar', 'c': rc(-39, -15), 'size': (5, 4), 'rot': 270}, {'id': 'lodging_guild', 'c': rc(39, -15), 'size': (5, 4), 'rot': 90}]
    taken = [(h['id'], P.corners(h['c'][0], h['c'][1], HALL[h['kind']][0] / 2 + 0.6, HALL[h['kind']][1] / 2 + 0.6, h['deg'])) for h in halls]
    taken += [(h['id'], P.corners(h['c'][0], h['c'][1], h['size'][0] / 2 + 0.6, h['size'][1] / 2 + 0.6, h['rot'])) for h in huts]
    taken += [('the podium', P.corners(*box(px0 - 0.5, pz0 - 0.5, px1 + 0.5, pz1 + 0.5))), ('the stair', P.corners(*box(sx0 - 1.5, sz0, sx1 + 1.5, sz1 + 0.5))),
              ('the north ramp', P.corners(*box(RAMP_N[0] - 4.5, RAMP_N[1], RAMP_N[2] + 4.5, RAMP_N[3]))),
              ('the east ramp', P.corners(*box(RAMP_E[0], RAMP_E[1] - 4.5, RAMP_E[2] + 1.5, RAMP_E[3] + 4.5))),
              ('the tourney', P.corners(*box(TOURNEY[0] - 3, TOURNEY[1] - 4, TOURNEY[2] + 3, TOURNEY[3] + 10))),
              ('the fields', P.corners(*box(FIELD[0] - 3, FIELD[1] - 12, FIELD[2] + 3, FIELD[3] + 10)))]

    # ---- the checks of the plan
    def in_circle(C, c, r):
        (x0, z0), (x1, z1) = (min(p[0] for p in C), min(p[1] for p in C)), (max(p[0] for p in C), max(p[1] for p in C))
        return math.hypot(max(x0 - c[0], 0, c[0] - x1), max(z0 - c[1], 0, c[1] - z1)) < r - 0.01
    off = {k: 0.0 for k in QUARTERS}; slope = 0.0
    for i, q in enumerate(plots):
        x0, z0, x1, z1 = q['box']; C = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
        if min(depth(QUARTERS[q['quarter']][1], x, z) for x, z in C) < INSET - 0.01: bad.append(f"{q['id']}: in the wall's lane of {q['quarter']}")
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
        hs = [G(x, z) for x, z in C + [q['c']]]
        if LEVEL[q['quarter']] is None: slope = max(slope, max(hs) - min(hs))
        else: off[q['quarter']] = max(off[q['quarter']], max(abs(h - LEVEL[q['quarter']]) for h in hs))
        nom = KIND[q['kind']]
        if not (0.79 * nom[0] <= q['w'] <= 1.41 * nom[0]): bad.append(f"{q['id']}: {q['w']:.1f} m wide for a {q['kind']}")
        if min(hs) < sea + 1: bad.append(f"{q['id']}: by the water ({min(hs):.2f})")
    for k, v in off.items():
        if v > 0.3: bad.append(f'a plot in {k} lies {v:.2f} m off its level')
    for n, T in taken[:2] + taken[3:6]:
        for s in squares:
            if in_circle(T, s['at'], s['r']): bad.append(f'{n} in the square {s["id"]}')
        for sid, r in rects:
            if not sid.startswith('lane_' + n) and P.overlap(T, P.corners(*r), 0.02): bad.append(f'{n} in the street {sid}')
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
        print('\n'.join(sorted(set(bad))[:80])); raise SystemExit('genesis: nothing baked')

    # ---- the numbers
    per = {k: {kk: sum(1 for q in plots if q['quarter'] == k and q['kind'] == kk) for kk in KIND} for k in QUARTERS}
    per = {k: {kk: v for kk, v in d.items() if v} for k, d in per.items()}
    sizes = sorted(plots, key=lambda q: q['w'] * q['d'])
    numbers = {
        'wall_m': round(sum(math.dist(p, q) for p, q in edges(WALL))), 'towers': len(towers), 'gates': len(gates),
        'quarter_walls_m': round(sum(math.dist(a, b) for w in walls for a, b in zip(w['points'], w['points'][1:]))), 'quarter_towers': sum(len(w['towers']) for w in walls),
        'streets_m': round(sum(math.dist(a, b) for s in streets for a, b in zip(s['pts'], s['pts'][1:]))),
        'plots': len(plots), **{k: sum(1 for q in plots if q['kind'] == k) for k in KIND}, 'by_quarter': per,
        'tBTC': sum(1 for q in plots if COIN[q['quarter']] == 'tBTC'),
        'smallest': [sizes[0]['id'], R(sizes[0]['w']), R(sizes[0]['d']), sizes[0]['kind']], 'largest': [sizes[-1]['id'], R(sizes[-1]['w']), R(sizes[-1]['d']), sizes[-1]['kind']],
        'widths': {k: [R(min(q['w'] for q in plots if q['kind'] == k)), R(max(q['w'] for q in plots if q['kind'] == k))] for k in KIND},
        'with_neighbour': sum(1 for q in plots if q['next']), 'plots_off_level_m': {k: R(v) for k, v in off.items() if LEVEL[k] is not None},
        'harbour_plot_slope_m': R(slope)}
    return dict(gates=gates, towers=towers, wall_solids=wall_solids + quarter_solids + block_solids + [podium_solid] + cath_solids, walls=walls,
                blocks=blocks, floors=floors, streets=streets, squares=squares, plots=plots, halls=halls, huts=huts, numbers=numbers)


def hall_walls(h):
    """a hall's walls as solids, its door's gap in the front (-z); the stables' front is open; the cathedral's are planned above"""
    if h['kind'] == 'cathedral': return []
    w, d, door, eaves = HALL[h['kind']]; x, z = h['c']; t = HALL_WALL[h['kind']] / 2; S = []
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
    halls = []
    for h in t['halls']:
        e = {'id': h['id'], 'kind': h['kind'], 'c': [R(v) for v in h['c']], 'deg': h['deg']}
        if h['kind'] == 'cathedral':
            e['podium'] = {'rect': list(CATH['podium']), 'top': CATH['top']}; e['stair'] = {'rect': list(CATH['stair']), 'from': CATH['from'], 'to': CATH['top']}
        halls.append(e)
    extra_solids = t['wall_solids'] + [s for h in t['halls'] for s in hall_walls(h)] + P.round_solid(CX, CZ, 5.6, 1.2)
    extra_solids += rail(TOURNEY, TOURNEY_GATE, 'n') + rail(FIELD)
    marks = [[h['id'], [*h['c'], HALL[h['kind']][0] / 2 + 0.6, HALL[h['kind']][1] / 2 + 0.6, h['deg']]] for h in t['halls']]
    marks.append(['the fountain', [CX, CZ, 6, 6, 0]])
    g = next(h for h in t['halls'] if h['kind'] == 'guild'); dx, dz = P.rot(HALL['guild'][0] / 2 + 1.65, 0, g['deg'])     # the guild's chimney stack outside its own +x gable: 2 m kept free
    marks.append(["the guild's chimney", [g['c'][0] + dx, g['c'][1] + dz, 1.0, 1.6, g['deg']]])
    props = []
    def stand(k):
        h = next(h for h in t['halls'] if h['kind'] == k); dx, dz = P.rot(*STAND[k], h['deg']); x, z = h['c']; return [round(x + dx, 2), round(z + dz, 2)]
    for a in range(8):                                       # benches round the fountain, their backs to the square's rim
        ang = math.radians(22.5 + 45 * a); props.append({'kind': 'bench', 'pos': [R(v) for v in rc(10 * math.cos(ang), 10 * math.sin(ang))], 'rot': round(-(math.degrees(ang) + 90) % 360, 1)})
    lamps = [rc(sx * 22.3, sz * 22.3) for sx in (-1, 1) for sz in (-1, 1)]
    lamps += [rc(sx * x, (5.3 if i % 2 else -5.3) * sx) for sx in (-1, 1) for i, x in enumerate((62, 106, 150, 194))]
    lamps += [rc((5.3 if i % 2 else -5.3) * sz, sz * z) for sz in (-1, 1) for i, z in enumerate((64, 100, 136))]
    lamps += [rc(sx * (A - 13), sz * 5.3) for sx in (-1, 1) for sz in (-1, 1)] + [rc(sx * 5.3, sz * (B - 13)) for sx in (-1, 1) for sz in (-1, 1)]
    lamps += [(x, -252 + (4.3 if i % 2 else -4.3)) for i, x in enumerate((610, 690, 890, 970))] + [(768, -260), (812, -260)]          # the noble quarter
    lamps += [(1075, -44.3), (1105, -35.7), (1135, -44.3), (1185, -35.7)]                                                         # the lower town's way
    lamps += [(x, 194.5) for x in (620, 700, 880, 960)]                                                                           # the quay
    props += [{'kind': 'lamppost', 'pos': [R(x), R(z)], 'rot': 0} for x, z in lamps]
    # outside the west gate: the stables (the road from Blockshire), the fields with the mill north of them
    props += [{'kind': 'tent', 'pos': [522, -26.5], 'rot': 270, 'color': '#5a3a22'}, {'kind': 'barrel', 'pos': [546.2, -15.6]}, {'kind': 'haystack', 'pos': [522, -32.5]},
              {'kind': 'windmill', 'pos': [536, -106], 'rot': 150},
              {'kind': 'haystack', 'pos': [532, -92]}, {'kind': 'haystack', 'pos': [540, -86]}, {'kind': 'haystack', 'pos': [532, -78]}, {'kind': 'haystack', 'pos': [540, -72]},
              {'kind': 'cart', 'pos': [530, -58], 'rot': 0}]
    # the lists outside the west gate, south of the road (Sir Aldric's tent: its opening looks at his day spot through the lists' gate)
    tx0, tz0, tx1, tz1 = TOURNEY; tm = (TOURNEY_GATE[0] + TOURNEY_GATE[1]) / 2; zm = (tz0 + tz1) / 2
    props += [{'kind': 'tent', 'pos': [tm, tz0 - 8], 'rot': 180, 'color': '#2f4f7a'},
              {'kind': 'banner', 'pos': [tx0 - 1, tz0 - 1], 'rot': 0, 'color': '#2f4f7a'}, {'kind': 'banner', 'pos': [tx1 + 1, tz0 - 1], 'rot': 0, 'color': '#7a2a2a'},
              {'kind': 'banner', 'pos': [tx0 - 1, tz1 + 1], 'rot': 180, 'color': '#7a2a2a'}, {'kind': 'banner', 'pos': [tx1 + 1, tz1 + 1], 'rot': 180, 'color': '#2f4f7a'},
              {'kind': 'bench', 'pos': [tx0 - 3, zm - 8], 'rot': 90}, {'kind': 'bench', 'pos': [tx0 - 3, zm], 'rot': 90}, {'kind': 'bench', 'pos': [tx0 - 3, zm + 8], 'rot': 90},
              {'kind': 'stump', 'pos': [(tx0 + tx1) / 2, zm - 6]}, {'kind': 'stump', 'pos': [(tx0 + tx1) / 2, zm + 6]}]
    # the harbour: fishers' boats by the piers
    props += [{'kind': 'boat', 'pos': [652, 232], 'rot': 0}, {'kind': 'boat', 'pos': [872, 246], 'rot': 350}, {'kind': 'boat', 'pos': [928, 224], 'rot': 8}]
    blocks = t['blocks'] + [{'box': [790, 197, 200, 1, 0], 'y': [-2.8, 2.02], 'mat': 'stone'}]       # the quay's stone edge
    docks = [{'id': f'pier_{i}', 'rect': [x - 1.5, 198.0, x + 1.5, 262.0], 'y': 2.0} for i, x in enumerate((640, 720, 860, 940), 1)]
    anchored = [{'at': [680, 292], 'deg': 90, 'len': 22}, {'at': [900, 292], 'deg': 270, 'len': 22}]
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
        {'id': 'aldric', **look('aldric'), 'role': 'knight', 'pos': [tm, tz0 + 6], 'lookAt': [tm, tz0 + 14], 'talkTurn': True,
         'body': {'gender': 1.0, 'age': 0.5, 'muscle': 0.85, 'weight': 0.55, 'height': 0.7, 'skin': 'middleage_caucasian_male', 'hair': 'short01', 'beard': 'short'},
         'wear': [{'piece': 'tunic', 'color': '#9aa1ab'}, {'piece': 'pants', 'color': '#3b2f25'}, {'piece': 'boots', 'color': '#3b2f25'}, {'piece': 'gloves', 'color': '#5a4a3a'}],
         'bed': {'tent': 1}, 'hours': [6.0, 12.5, 18.5, 21.5]},
    ]
    tents = [q for q in props if q['kind'] == 'tent']
    for v in people:
        if 'tent' not in v['bed']: continue
        a, b = tents[v['bed']['tent']]['pos'], v['pos']; n = int(math.dist(a, b) / 0.1) + 1
        for i in range(n + 1):
            x, z = a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n
            for s_ in extra_solids:
                if len(s_) == 6 and P.overlap(P.corners(x, z, 0.3, 0.3, 0), P.corners(s_[0], s_[1], s_[2], s_[3], s_[4])): raise SystemExit(f"genesis: {v['id']}: the straight way from the tent to {b} meets the solid {s_}")
    return {
        'id': 'genesis', 'title': 'Genesis', 'origin': [0, 0],
        'note': "the town that those who live in it will build: the core in its wall, the noble quarter (raised, the cathedral on its podium), the lower town (between wall and river), the harbour; streets, plots of four kinds (nobody can buy yet), the town hall, the adventurers' guild; outside the west gate the stables, the lists and the fields with the mill. Planned and baked by tools/bake/genesis.py (through site.py). Turns: a thing's own -z is its front; deg 0 looks north (-z), 90 west, 180 south, 270 east; a gate's dir looks out of the town; a plot's front lies on its street.",
        'numbers': N,
        'wall': {'h': WALL_H, 'thick': WALL_T, 'sense': 'the points run east side southwards, then west along the south, north along the west, east along the north', 'points': [[R(x), R(z)] for x, z in WALL],
                 'towers': [{'at': [R(x), R(z)], 'r': TOWER_R, 'h': TOWER_H} for x, z in t['towers']],
                 'gates': [{'id': i, 'at': [R(v) for v in at], 'dir': d, 'width': GATE_W, 'h': GATE_H} for i, at, d in t['gates']]},
        'walls': t['walls'],
        'quarters': [{'id': k, 'name': v[0], 'poly': [[x, z] for x, z in v[1]]} for k, v in QUARTERS.items()],
        'streets': [{'id': s['id'], 'pts': [[R(x), R(z)] for x, z in s['pts']], 'width': s['width'], 'kind': s['kind']} for s in t['streets']],
        'squares': [{'id': s['id'], 'at': [R(v) for v in s['at']], 'r': s['r']} for s in t['squares']],
        'fountain': {'at': [CX, CZ], 'r': 6},
        'plots': [{'id': q['id'], 'c': [R(v) for v in q['c']], 'w': R(q['w']), 'd': R(q['d']), 'deg': q['deg'], 'kind': q['kind'], 'street': q['street'], 'next': q['next'],
                   'quarter': q['quarter'], 'coin': COIN[q['quarter']]} for q in t['plots']],
        'halls': halls,
        'huts': [{'id': h['id'], 'pos': [R(v) for v in h['c']], 'size': list(h['size']), 'rot': h['rot'], 'lit': True, 'trim': '#2f4f7a' if 'registrar' in h['id'] else '#7a2a2a', 'inside': ['bed', 'shelf'],
                  'blanket': '#2f4f7a' if 'registrar' in h['id'] else '#7a2a2a', 'door': {'id': 'door_' + h['id'], 'label': "The registrar's lodging" if 'registrar' in h['id'] else "The guild master's lodging", 'opens': 'hand'}} for h in t['huts']],
        'props': props,
        'blocks': blocks,
        'floors': t['floors'],
        'docks': docks,
        'anchored': anchored,
        'late_props': [{'kind': 'rail_fence', 'rect': TOURNEY, 'gate': TOURNEY_GATE, 'side': 'n'}, {'kind': 'rail_fence', 'rect': FIELD}],
        'people': people,
        'extra': {'solids': extra_solids, 'marks': marks},
    }


if __name__ == '__main__':
    spec = importlib.util.spec_from_file_location('sitebake', os.path.join(HERE, 'site.py')); sb = importlib.util.module_from_spec(spec); spec.loader.exec_module(sb)
    if '--plan' in sys.argv:
        print(json.dumps(plan()['numbers'], indent=1)); raise SystemExit
    sb.bake('genesis')
    print(json.dumps(json.load(open(os.path.join(HERE, '..', '..', 'content', 'core', 'places', 'genesis.json')))['numbers'], indent=1))
