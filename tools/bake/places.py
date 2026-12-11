#!/usr/bin/env python3
"""Bakes what the places of content/core/places need beyond what an author writes down:

  huts[i].layout   the furnishing of each house, from its "inside" list and its style ([kind, x, z, turn_deg] in the
                   house's own frame: x across, z from the door (-z) to the back wall (+z))
  doors            every house door: where it is (for "E: open") and the box it fills when closed
  spawn            where a new traveller first stands (the house marked "spawn": true): [x, z, yaw]
  solids           what nobody walks through: walls with their door gaps, the palisade with its gates, the well, the
                   smithy, heavy furniture, porch posts, solid props, the fire's ring of stones, the benches round it

The house walks players against the solids (and the closed doors), the client predicts the same; neither derives
them itself. The client builds every house and its furniture from the same numbers.

    python3 tools/bake/places.py
A solid: [cx, cz, half_x, half_z, turn_deg, height] -- a box on the ground, turned about y (as three.js rotation.y)."""
import json, math, os, glob

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
WALL, WALL_H = 0.32, 2.7      # wall thickness and height (a hall: its own "wallH")
DOOR = 1.3                    # door gap (a hall: its own "doorW")

def rot(x, z, deg):
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    return x * c + z * s, -x * s + z * c          # three.js: rotation.y by a turns (x, z) like this

SEAT_GAP = 0.70               # from a table's edge (a hearth's front) to the middle of the bench or stool before it
BENCH_HALF = 0.11             # half the depth of a bench's solid

def round_solid(x, z, r, h):
    """something round as two boxes, one turned by 45 degrees: eight corners"""
    return [[x, z, r, r, 0, h], [x, z, r, r, 45, h]]

def box(ox, oz, deg, lx, lz, hx, hz, h):
    """a box at local (lx, lz) of a thing at (ox, oz) turned by deg"""
    dx, dz = rot(lx, lz, deg)
    return [round(ox + dx, 3), round(oz + dz, 3), round(hx, 3), round(hz, 3), deg % 360, h]

# furniture: footprint half sizes (x, z) before its own turn, and whether one bumps into it
FURN = {
    'bed': (1.0, 0.5, True), 'table': (0.75, 0.42, True), 'longtable': (1.6, 0.5, True), 'bench': (0.9, 0.18, False),
    'longbench': (1.6, 0.18, False), 'stool': (0.2, 0.2, False), 'shelf': (0.6, 0.2, True), 'chest': (0.45, 0.28, True),
    'barrel': (0.34, 0.34, True), 'crate': (0.4, 0.4, True), 'sacks': (0.4, 0.3, False), 'rug': (1.0, 0.7, False),
    'hearth': (0.75, 0.5, True), 'firepit': (1.6, 0.65, True), 'throne': (0.45, 0.4, True), 'post': (0.16, 0.16, True),
    'rack': (0.6, 0.15, True), 'cupboard': (0.5, 0.25, True), 'counter': (1.0, 0.3, True), 'pot': (0.2, 0.2, False),
    'chandelier': (0.1, 0.1, False), 'candlestand': (0.2, 0.2, False), 'shields': (0.6, 0.05, False), 'herbs': (0.6, 0.1, False), 'firewood': (0.5, 0.25, True),
}

def layout(h):
    """the furnishing of one house in its own frame (door at -z), from its style and its "inside" list"""
    w, d = h['size']; hw, hd = w / 2, d / 2; m = 0.36          # m: off the inside of the walls
    ins = set(h.get('inside', [])); L = []
    add = lambda k, x, z, r=0: L.append([k, round(x, 2), round(z, 2), r])
    if h.get('style') == 'hall':
        # the elder's hall: a long fire pit in the middle, tables and benches either side of it, the elder's seat at
        # the back with a rug before it, beds in the back corners, posts carrying the roof beams, shelves, chests,
        # a rack of weapons and shields on the walls, a ring of candles over the fire
        add('firepit', 0, 0.5)
        add('chandelier', 0, 0.5)
        for s in (-1, 1):
            # (a bench stands SEAT_GAP off its table's edge: who sits down or gets up stands between the two)
            add('longtable', s * 4.4, -1.2); add('longbench', s * 4.4, -1.71 - SEAT_GAP); add('longbench', s * 4.4, -0.69 + SEAT_GAP)
            add('post', s * 2.6, -2.2); add('post', s * 2.6, 2.4)
            add('bed', s * (hw - m - 1.0), hd - m - 0.55)
            add('chest', s * (hw - m - 1.0), hd - m - 1.45, 180)
            add('shelf', s * (hw - m - 0.2), 0.9, -s * 90)
            add('barrel', s * (hw - m - 0.4), -hd + m + 0.45); add('barrel', s * (hw - m - 1.15), -hd + m + 0.4)
            add('shields', s * (hw - 0.3), -0.85, -s * 90)   # between the two windows
        add('throne', 0, hd - m - 0.5, 180); add('rug', 0, hd - m - 1.9)
        add('rack', -2.0, hd - m - 0.15, 180); add('herbs', 2.0, hd - 0.4, 180)
        add('rug', 0, -hd + m + 1.2)
        return L
    # the smaller houses, each laid out on its own (inside the walls 0.3 m thick, the doorway free, nothing tall before
    # a window in the side walls; check() below holds every layout to that). A hearth stands against the back wall
    # with its chimney through the roof; furniture faces +z in its own frame, so what stands at the back is turned 180.
    iw, idp = hw - 0.3, hd - 0.3                                 # the inside: x within +-iw, z within +-idp
    hearth = lambda: add('hearth', hw - 1.2, hd - 0.82, 180)
    if h['id'] == 'kitchen':
        hearth(); add('pot', hw - 1.2, hd - 1.10);   # at the hearth's front, where the cook reaches it
        add('firewood', hw - 2.48, idp - 0.45, 90)
        add('table', 0, 0); add('stool', -0.76 - SEAT_GAP, -0.3); add('stool', -0.76 - SEAT_GAP, 0.3); add('stool', 0.45, 0.43 + SEAT_GAP);   # (none before the door, where the boy stops by the table or the cook at her wood) add('rug', 0, 0.2)
        add('counter', iw - 0.33, -0.6, -90); add('barrel', iw - 0.37, -idp + 0.37)
        add('shelf', -iw + 0.2, -idp + 0.62, 90); add('sacks', 1.7, -idp + 0.36)
        # the cook's bed along the back wall, the boy's along the side wall
        add('bed', -iw + 1.04, idp - 0.53); add('bed', -iw + 0.53, -0.15, 90)
        add('herbs', 0, hd - 0.4, 180)
    elif h['id'] == 'woodcutter':
        add('bed', -iw + 1.04, idp - 0.53); add('candlestand', 0.31, idp - 0.3)
        add('rack', iw - 0.13, idp - 0.62, -90); add('barrel', iw - 0.37, -idp + 0.42)
        add('chest', -iw + 0.3, -0.1, 90)
    elif h['id'] == 'guest':
        add('bed', -iw + 1.04, idp - 0.53); hearth(); add('firewood', iw - 0.37, 0.46, 90)
        add('chest', -iw + 1.04, idp - 1.4, 180); add('stool', hw - 1.5, hd - 0.82 - 0.5 - SEAT_GAP); add('rug', -0.3, 0.2)   # the stool before the hearth
    elif h['id'] == 'guard':
        # the guardhouse: two beds for the two who rest, their weapons on the wall
        add('bed', -iw + 1.04, idp - 0.53); add('bed', iw - 1.04, idp - 0.53)
        add('rack', -iw + 0.13, -1.3, 90); add('chest', iw - 0.31, -0.5, 90); add('barrel', iw - 0.37, -idp + 0.42)
    elif h['id'] == 'store':
        add('shelf', -1.3, idp - 0.2, 180); add('shelf', 0.0, idp - 0.2, 180)
        add('crate', iw - 0.42, idp - 0.42); add('crate', -iw + 0.52, -idp + 0.62, 15)
        add('sacks', iw - 0.52, -0.3); add('barrel', iw - 0.37, -idp + 0.42); add('counter', 0, -0.2)
    else:   # any other house: a bed, a table, a barrel, from its "inside" list
        if 'bed' in ins: add('bed', -iw + 1.04, idp - 0.53)
        if h.get('chimney'): hearth()
        if 'table' in ins: add('table', 0.6 if 'bed' in ins else 0, -0.2)
        if 'barrel' in ins: add('barrel', iw - 0.37, -idp + 0.42)
        if 'rug' in ins: add('rug', 0, 0.2)
    return L

# what the furniture really takes (half sizes x, z as built by client/src/houses.js) and how tall it stands
REAL = {
    'bed': (1.04, 0.52, 1.05), 'table': (0.76, 0.43, 0.8), 'longtable': (1.61, 0.51, 0.8), 'bench': (0.8, 0.15, 0.48),
    'longbench': (1.55, 0.15, 0.48), 'stool': (0.2, 0.2, 0.48), 'shelf': (0.62, 0.2, 1.95), 'chest': (0.47, 0.29, 0.6),
    'barrel': (0.36, 0.36, 0.95), 'crate': (0.4, 0.4, 1.35), 'sacks': (0.5, 0.35, 0.45), 'hearth': (0.88, 0.5, 2.4),
    'firepit': (1.72, 0.76, 0.3), 'throne': (0.62, 0.45, 2.45), 'post': (0.16, 0.16, 3.0), 'rack': (0.62, 0.13, 1.95),
    'counter': (1.06, 0.33, 1.1), 'firewood': (0.45, 0.36, 0.45), 'candlestand': (0.25, 0.18, 1.45),
}
FREE = {'rug', 'chandelier', 'herbs', 'shields', 'pot'}   # on the floor, up in the air, on a wall, on the hearth

def corners(x, z, hx, hz, deg):
    return [(x + a, z + b) for a, b in (rot(sx * hx, sz * hz, deg) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)))]

def overlap(A, B, slack=0.01):
    """two turned rectangles (their corners) overlap (more than slack)? separating axes"""
    for P in (A, B):
        for i in range(4):
            (x1, z1), (x2, z2) = P[i], P[(i + 1) % 4]
            nx, nz = z2 - z1, x1 - x2; ln = math.hypot(nx, nz); nx, nz = nx / ln, nz / ln
            pa = [x * nx + z * nz for x, z in A]; pb = [x * nx + z * nz for x, z in B]
            if max(pa) - slack <= min(pb) or max(pb) - slack <= min(pa): return False
    return True

def check(h, L):
    """everything in a house has room: nothing in another, in a wall, in the doorway, tall before a window"""
    w, d = h['size']; hw, hd = w / 2, d / 2; dw = h.get('doorW', DOOR); bad = []
    hall = h.get('style') == 'hall'
    win_bottom = 0.12 + (1.9 if hall else 1.55) - 0.33
    n = h.get('windows', 1); wins = [0.0] if n == 1 else [-d / 2 + (i + 0.5) * d / n for i in range(n)]
    items = [(k, x, z, r, corners(x, z, REAL[k][0], REAL[k][1], r)) for k, x, z, r in L if k not in FREE]
    for i, (k, x, z, r, C) in enumerate(items):
        if any(abs(cx) > hw - 0.3 + 0.02 or abs(cz) > hd - 0.3 + 0.02 for cx, cz in C): bad.append(f'{k} at ({x}, {z}) in a wall')
        door = corners(0, -hd + 0.75, dw / 2 + 0.15, 0.75, 0)
        if overlap(C, door): bad.append(f'{k} at ({x}, {z}) in the doorway')
        if REAL[k][2] > win_bottom:
            for sx in (-1, 1):
                for wz in wins:
                    if overlap(C, corners(sx * (hw - 0.45), wz, 0.45, 0.55, 0)): bad.append(f'{k} at ({x}, {z}) before a window')
        for k2, x2, z2, r2, C2 in items[i + 1:]:
            if overlap(C, C2): bad.append(f'{k} at ({x}, {z}) and {k2} at ({x2}, {z2}) in each other')
    return bad

# outside: what the props, the well, the smithy, the fire take on the ground ([centre x, z in their frame], half x, z)
PROP = {'barrel': ((0, 0), 0.36, 0.36), 'crate': ((0, 0), 0.4, 0.4), 'bench': ((0, 0), 0.95, 0.22), 'stump': ((0, 0), 0.46, 0.46),
        'haystack': ((0, 0), 1.15, 1.15), 'logpile': ((0, 0), 1.45, 0.9), 'lamppost': ((0.2, 0), 0.35, 0.12),
        'cart': ((0.95, 0), 2.1, 0.9)}

def check_outside(p):
    """nothing outside stands in anything else, in a house (or its porch, its roof's eaves) or in the palisade"""
    things = []
    for h in p.get('huts', []):
        (x, z), (w, d), r = h['pos'], h['size'], h.get('rot', 0)
        things.append((h['id'], corners(x, z, w / 2 + 0.6, d / 2 + 0.6, r)))
        if h.get('porch'):
            pw, pd = h['porch'] if isinstance(h['porch'], list) else [min(w - 1, 6), 1.9]
            dx, dz = rot(0, -d / 2 - pd / 2 - 0.2, r); things.append((h['id'] + ' porch', corners(x + dx, z + dz, pw / 2 + 0.3, pd / 2 + 0.2, r)))
    if p.get('well'): x, z = p['well']['pos']; things.append(('well', corners(x, z, 1.35, 1.35, 0)))
    if p.get('forge'):
        x, z = p['forge']['pos']; r = p['forge'].get('rot', 0); dx, dz = rot(0, -0.25, r)
        things.append(('smithy', corners(x + dx, z + dz, 2.45, 2.15, r)))
    if p.get('fire'): x, z = p['fire']['pos']; things.append(('fire', corners(x, z, 1.0, 1.0, 0)))
    for i, pr in enumerate(p.get('props', [])):
        if pr['kind'] not in PROP: continue
        (cx, cz), hx, hz = PROP[pr['kind']]; x, z = pr['pos']; r = pr.get('rot', 0); dx, dz = rot(cx, cz, r)
        things.append((f"{pr['kind']} {i} at ({x}, {z})", corners(x + dx, z + dz, hx, hz, r)))
    bad = []
    for i, (a, A) in enumerate(things):
        for b, B in things[i + 1:]:
            if a.split()[0] == b.split()[0] and a.split()[0] in [h['id'] for h in p.get('huts', [])] + ['bench']: continue   # a house and its own porch; benches round the fire
            if overlap(A, B): bad.append(f'{a} and {b} in each other')
    f = p.get('fence')
    if f:
        x0, z0, x1, z1 = f['rect']
        for a, A in things:
            if any(cx < x0 + 0.5 or cx > x1 - 0.5 or cz < z0 + 0.5 or cz > z1 - 0.5 for cx, cz in A): bad.append(f'{a} in the palisade')
    return bad

def bake():
    problems = []
    for path in glob.glob(os.path.join(ROOT, 'content', 'core', 'places', '*.json')):
        p = json.load(open(path))
        for h in p.get('huts', []):
            problems += [f"{os.path.basename(path)} {h['id']}: {b}" for b in check(h, layout(h))]
        problems += [f"{os.path.basename(path)} outside: {b}" for b in check_outside(p)]
    if problems:
        print('\n'.join(problems)); raise SystemExit('the furniture does not fit: nothing baked')

    for path in glob.glob(os.path.join(ROOT, 'content', 'core', 'places', '*.json')):
        p = json.load(open(path))
        S, doors, switches = [], [], []
        p.pop('spawn', None)
        for h in p.get('huts', []):
            (x, z), (w, d), r = h['pos'], h['size'], h.get('rot', 0)
            hw, hd, t = w / 2, d / 2, WALL / 2
            wh = h.get('wallH', WALL_H); dw = h.get('doorW', DOOR)
            S.append(box(x, z, r, 0, hd - t, hw, t, wh))                     # back wall (+z local)
            S.append(box(x, z, r, -hw + t, 0, t, hd, wh))                    # left
            S.append(box(x, z, r, hw - t, 0, t, hd, wh))                     # right
            side = (hw - dw / 2) / 2                                           # front (-z local) with the door gap
            S.append(box(x, z, r, -hw + side, -hd + t, side, t, wh))
            S.append(box(x, z, r, hw - side, -hd + t, side, t, wh))
            h['layout'] = layout(h)
            for i, (k, lx, lz, fr) in enumerate(h['layout']):   # candles one can light and put out
                if k in ('table', 'longtable', 'candlestand', 'chandelier'):
                    dx, dz = rot(lx, lz, r); switches.append({'id': f"{h['id']}_{k}_{i}", 'at': [round(x + dx, 3), round(z + dz, 3)]})
            for k, lx, lz, fr in h['layout']:
                fx, fz, solid = FURN[k]
                if solid: S.append(box(x, z, r, lx, lz, fx, fz, 1.0)); S[-1][4] = (r + fr) % 360
            if h.get('porch'):                                                 # the porch: posts at its front corners
                pw, pd = h['porch'] if isinstance(h['porch'], list) else [min(w - 1, 6), 1.9]
                for s in (-1, 1): S.append(box(x, z, r, s * (pw / 2 - 0.15), -hd - pd + 0.15, 0.16, 0.16, 2.6))
            if h.get('door'):
                dx, dz = rot(0, -hd, r)
                doors.append({'id': h['door']['id'], 'label': h['door'].get('label', 'Door'), 'at': [round(x + dx, 3), round(z + dz, 3)],
                              'solid': box(x, z, r, 0, -hd + 0.12, dw / 2, 0.1, wh)})
            if h.get('spawn'):                                                 # inside, two metres in from the door, facing in
                sx, sz = rot(0, -hd + 2.2, r)
                p['spawn'] = [round(x + sx, 3), round(z + sz, 3), round(math.radians(r + 180) % (2 * math.pi), 4)]
        f = p.get('fence')
        if f:
            # the palisade: four sides, each broken by its gates ("gates": [{side n|s|e|w, at: [from, to]}], or the
            # old single "gate" on the south side)
            x0, z0, x1, z1 = f['rect']; t = 0.25
            gates = f.get('gates') or [{'side': 's', 'at': f.get('gate', [0, 0])}]
            sides = {'n': (z0, x0, x1, True), 's': (z1, x0, x1, True), 'w': (x0, z0, z1, False), 'e': (x1, z0, z1, False)}
            for side, (c, a0, a1, along_x) in sides.items():
                cuts = sorted(g['at'] for g in gates if g['side'] == side)
                a = a0
                for g0, g1 in cuts + [[a1, a1]]:
                    if g0 - a > 0.01:
                        m, hh = (a + g0) / 2, (g0 - a) / 2
                        S.append([m, c, hh, t, 0, 3.2] if along_x else [c, m, t, hh, 0, 3.2])
                    a = g1
        if p.get('well'):
            x, z = p['well']['pos']; S.append([x, z, 0.95, 0.95, 0, 1.0])
        if p.get('forge'):
            # the smithy (client places.js forge): hearth and back wall, the anvil on its stump, the quench tub
            x, z = p['forge']['pos']; r = p['forge'].get('rot', 0)
            S.append(box(x, z, r, 0, 0.75, 1.0, 0.6, 2.4))
            S.append(box(x, z, r, 0.6, -0.9, 0.3, 0.3, 0.9))
            S.append(box(x, z, r, -1.1, -0.6, 0.34, 0.34, 0.6))
        SOLID = {'barrel': (0.35, 0.35), 'crate': (0.45, 0.45), 'cart': (1.0, 0.7), 'haystack': (1.0, 1.0), 'logpile': (1.4, 0.6)}
        for pr in p.get('props', []):
            if pr['kind'] in SOLID:
                x, z = pr['pos']; hx, hz = SOLID[pr['kind']]; S.append(box(x, z, pr.get('rot', 0), 0, 0, hx, hz, 1.2))
            elif pr['kind'] == 'bench':
                # its plank's length; of its depth (0.38) only the middle, so that one who gets up off it (who then
                # stands SIT_AHEAD of tools/bake/work.py before the seat, 0.44 m from the plank's middle) stands free
                # of it with a player's 0.32 m about him (tools/bake/days.py holds every seat to that)
                x, z = pr['pos']; S.append(box(x, z, pr.get('rot', 0), 0, 0, 0.95, BENCH_HALF, 0.51))
            elif pr['kind'] == 'stump':
                x, z = pr['pos']; S += round_solid(x, z, 0.3, 0.58)      # its trunk (the roots' flare at the ground is wider)
        if p.get('fire'):
            x, z = p['fire']['pos']; S += round_solid(x, z, 0.9, 0.3)    # the ring of stones (client/src/places.js: campfire())
        p['solids'] = S
        p['doors'] = doors
        p['switches'] = switches
        json.dump(p, open(path, 'w'), indent=1)
        print(os.path.basename(path), len(S), 'solids,', len(doors), 'doors,', len(switches), 'switches, spawn', p.get('spawn'))


if __name__ == '__main__':   # (tools/bake/days.py takes the furniture's sizes from here)
    bake()
