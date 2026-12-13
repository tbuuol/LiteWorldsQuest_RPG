#!/usr/bin/env python3
"""Bakes the pirate ship's place: content/core/places/pirateship.json.

    python3 tools/bake/ship.py

The ship is drawn by the client from code (no file holds its shape); this script writes what the house and the
client's walking need of it, from the deck plan of the world plan (/state/log/lwq-welt-plan-2026-12-12.md, round 3):

  ship    {at, sea, len, beam, plan}: where it lies (its middle on the waterline; its axis along the world's z, the
          bow to +z), and the plan below in its own frame, for whoever draws the hull to check against
  floors  the decks as rectangles (split round the hatches, narrowing to bow and stern), the stairs as ramps, the
          pier and the gangway
  docks   the pier (the client draws planks on piles)
  solids  with a height range each: the hull's sides at every deck along the walkable outline, the bulwarks and
          rails of the open decks, the cabin's bulkhead with its door, the forecastle's bulkhead, the masts through
          all decks, the rails round the hatches. Cannon and cargo are no solids (the client places them as it likes).
  foes    the pirates and their captain, each with the height of its deck ("y") and "deck": true

Where it lies: beside the old game's place (the pirates' dock ran along x = -40, the ship lay at x = -45), as near the
land as the sea bed allows: under the whole hull's box (beam x length) the bed is at least DEEP under the sea level.
The bay's bed falls slowly there (about 0.13 m a metre), so the pier is long.

Checks, on any of which nothing is written: the depth under the hull; the pier's foot on land, its length over
nothing that stands or lies there (trees, rocks); every foe on a floor of its height, free of every solid, apart from
the next; every ramp's ends meet a floor of that height."""
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import places as P
import importlib.util
_spec = importlib.util.spec_from_file_location('lwq_site', os.path.join(HERE, 'site.py'))   # tools/bake/site.py (not Python's own `site`): flora(), the checks' numbers
S = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(S)

ROOT = os.path.join(HERE, '..', '..')
PLACES = os.path.join(ROOT, 'content', 'core', 'places')
SEA = json.load(open(os.path.join(ROOT, 'content', 'core', 'world', 'ground.json')))['sea']
LEN, BEAM = 48, 11
DEEP = 5.0             # the sea bed under the hull's box: at least this far under the sea level
CX = -50.2             # so that the pier's middle runs along x = -40, as the old dock did
T = 0.3                # a wall's thickness
RAIL = 1.1             # a bulwark's or rail's height
PIER_UP = 1.0          # the pier's planks above the sea
PIER_W, PIER_OFF = 2.4, 9.0      # its width; its inner edge this far from the ship's middle line
GANG_W = 1.4

# ---- the plan, in the ship's own frame (x across, z along, heights above the waterline) ------------------------------
# a deck: its height and its walkable outline as (z from, z to, half width)
DECKS = {
    'hold':    (-1.6, [(-18, -13, 2.8), (-13, 8, 3.4), (8, 12, 2.7), (12, 16, 1.8)]),
    'gun':     (0.9,  [(-21, -15, 3.8), (-15, 9, 4.4), (9, 14, 3.7), (14, 17, 2.8), (17, 19, 1.8)]),
    'main':    (3.4,  [(-23, -16, 4.0), (-16, 14, 4.6)]),          # ends at the forecastle's bulkhead (see the report)
    'quarter': (6.0,  [(-23, -16, 4.0), (-16, -12, 4.4)]),
    'fore':    (5.2,  [(14, 17, 3.6), (17, 19.5, 2.8), (19.5, 21, 1.8)]),
}
ABOVE = {'hold': 0.9, 'gun': 3.4}                 # the deck over an enclosed one
HATCH = {'main': (-1.1, 2.0, 1.1, 6.2), 'gun': (-1.1, -6.2, 1.1, -2.0)}     # the opening in that deck (x0, z0, x1, z1)
# the stairs: (id, x0, z0, x1, z1, height at the low z, at the high z)
STAIRS = [('main_gun', -1.1, 2.0, 0.1, 6.2, 0.9, 3.4), ('gun_hold', -1.1, -6.2, 0.1, -2.0, -1.6, 0.9),
          ('quarter_e', 3.2, -12.0, 4.4, -8.2, 6.0, 3.4), ('quarter_w', -4.4, -12.0, -3.2, -8.2, 6.0, 3.4),
          ('fore', -4.4, 11.0, -3.2, 14.0, 3.4, 5.2)]
CABIN = (-23, -12)     # on the main deck, under the quarterdeck; its door in the bulkhead at z -12, DOOR wide
DOOR = 1.1
MASTS = [(-15, 0.45), (0, 0.5), (13, 0.4)]
# who stands there: (id, kind, x, z, deck)
FOES = [('ps_main1', 'pirate', -3.0, -5.0, 'main'), ('ps_main2', 'pirate', 2.8, 9.5, 'main'), ('ps_main3', 'pirate', -2.4, 8.4, 'main'),
        ('ps_quarter', 'pirate', 2.2, -18.5, 'quarter'),
        ('ps_gun1', 'pirate', -3.0, -12.0, 'gun'), ('ps_gun2', 'pirate', 3.0, 5.0, 'gun'), ('ps_gun3', 'pirate', -2.4, 12.6, 'gun'),
        ('ps_hold1', 'pirate', 2.0, -10.0, 'hold'), ('ps_hold2', 'pirate', -1.6, 6.0, 'hold'),
        ('ps_captain', 'pirate_captain', 0.0, -19.5, 'main')]


def fail(lines):
    print('\n'.join(lines)); raise SystemExit('ship: nothing baked')


def bake():
    G = P.ground_at
    bad = []
    # ---- where it lies: the nearest to the land with DEEP under the whole hull
    deep = lambda cz: max(G(CX + x / 2, cz + z) for x in range(-BEAM, BEAM + 1) for z in range(-LEN // 2, LEN // 2 + 1))
    cz = -640.0
    while deep(cz) > SEA - DEEP:
        cz += 0.5
        if cz > -520: fail(['no water deep enough for the hull'])
    r2 = lambda v: round(v, 2)
    W = lambda x, z: (r2(CX + x), r2(cz + z))            # the ship's frame to the world
    Y = lambda h: r2(SEA + h)

    floors, solids = [], []
    def flat(fid, x0, z0, x1, z1, h):
        (a, b), (c, d) = W(x0, z0), W(x1, z1); floors.append({'id': fid, 'rect': [a, b, c, d], 'y': Y(h)})
    def ramp(fid, x0, z0, x1, z1, h0, h1, along='z'):
        (a, b), (c, d) = W(x0, z0), W(x1, z1); floors.append({'id': fid, 'rect': [a, b, c, d], 'y': [Y(h0), Y(h1)], 'along': along})
    def wall(x0, z0, x1, z1, lo, hi):
        (a, b), (c, d) = W(x0, z0), W(x1, z1)
        solids.append([r2((a + c) / 2), r2((b + d) / 2), r2(abs(c - a) / 2), r2(abs(d - b) / 2), 0, r2(hi - lo), [Y(lo), Y(hi)]])

    # ---- the decks: their floors (round the hatches) and their walls along the outline
    for name, (h, segs) in DECKS.items():
        n = 0
        for z0, z1, hw in segs:
            cuts = [z0, z1]
            hx0 = hz0 = hx1 = hz1 = None
            if name in HATCH:
                hx0, hz0, hx1, hz1 = HATCH[name]
                cuts += [z for z in (hz0, hz1) if z0 < z < z1]
            cuts.sort()
            for a, b in zip(cuts, cuts[1:]):
                n += 1
                if hx0 is not None and a >= hz0 and b <= hz1:      # beside the hatch: a strip on either side
                    flat(f'ship_{name}_{n}w', -hw, a, hx0, b, h); flat(f'ship_{name}_{n}e', hx1, a, hw, b, h)
                else: flat(f'ship_{name}_{n}', -hw, a, hw, b, h)
        # the walls: what one cannot walk through at this deck's height
        top = lambda z0, z1: ABOVE[name] if name in ABOVE else (6.0 if name == 'main' and z1 <= CABIN[1] else h + RAIL)
        for i, (z0, z1, hw) in enumerate(segs):
            for side in (-1, 1):
                parts = [(z0, z1, top(z0, z1))]
                if name == 'main' and z1 > CABIN[1]:              # the open main deck: the bulwark, higher beside the stairs, open at the gangway
                    parts = [(CABIN[1], -8.2, 7.1), (-8.2, -GANG_W / 2 - 0.1, h + RAIL)] if z0 < CABIN[1] else []
                    if z0 < CABIN[1]: parts.insert(0, (z0, CABIN[1], 6.0))
                    if side < 0: parts += [(-GANG_W / 2 - 0.1, 11.0, h + RAIL), (11.0, z1, 6.3)]
                    else: parts += [(GANG_W / 2 + 0.1, z1, h + RAIL)]
                for a, b, hi in parts:
                    wall(side * hw, a, side * (hw + T), b, h, hi)
            if i + 1 < len(segs):                                    # where the outline steps in or out
                nz0, nz1, nhw = segs[i + 1]
                if nhw != hw:
                    lo_w, hi_w = min(hw, nhw), max(hw, nhw)
                    zz = z1 if nhw < hw else z1 - T                  # the step's wall stands on the narrower stretch's side
                    for side in (-1, 1):
                        x0, x1 = sorted((side * lo_w, side * (hi_w + T)))
                        wall(x0, zz, x1, zz + T, h, max(top(z0, z1), top(nz0, nz1)) if name != 'main' else 6.0)
        z0, _, hw0 = segs[0]; _, z1, hw1 = segs[-1]
        if name == 'fore':            # its after edge: a rail, open where the stair comes up (x -4.4 .. -3.2)
            wall(-3.2, z0, hw0, z0 + 0.1, h, h + RAIL)
        elif name == 'quarter':       # its forward edge: a rail between the two stairs; its stern rail
            wall(-hw0 - T, z0 - T, hw0 + T, z0, h, h + RAIL); wall(-3.2, z1 - 0.2, 3.2, z1 - 0.1, h, h + RAIL)
        elif name == 'main':          # the stern (the cabin's windows) and the forecastle's bulkhead
            wall(-hw0 - T, z0 - T, hw0 + T, z0, h, 6.0)
            wall(-3.2, z1, hw1 + T, z1 + T, h, 5.2)                 # the bulkhead under the back's edge
            wall(-hw1 - T, z1, -3.2, z1 + T, h, 4.6)                # under the stair's head: lower, so that who comes up it passes over
        else:
            wall(-hw0 - T, z0 - T, hw0 + T, z0, h, top(z0, z0)); wall(-hw1 - T, z1, hw1 + T, z1 + T, h, top(z1, z1))
    # ---- the stairs
    for sid, x0, z0, x1, z1, h0, h1 in STAIRS: ramp(f'ship_stair_{sid}', x0, z0, x1, z1, h0, h1)
    # ---- the cabin's bulkhead (inside the cabin's end, so that who comes up the stairs before it passes) with its door
    hw = 4.6
    wall(-hw, CABIN[1] - T, -DOOR / 2, CABIN[1], 3.4, 5.9); wall(DOOR / 2, CABIN[1] - T, hw, CABIN[1], 3.4, 5.9)
    # ---- the rails round the hatches (open where the stair's head is)
    for name, (x0, z0, x1, z1) in HATCH.items():
        h = DECKS[name][0]; head = z1                                # both stairs' heads are at the hatch's high z
        wall(x1, z0, x1 + 0.1, z1, h, h + RAIL); wall(x0 - 0.1, z0, x0, z1, h, h + RAIL)
        wall(x0 - 0.1, z0 - 0.1, x1 + 0.1, z0, h, h + RAIL)          # the low end
        wall(0.1, head, x1 + 0.1, head + 0.1, h, h + RAIL)           # the head's end, beside the stair
    # ---- the masts, through all decks
    for z, r in MASTS: wall(-r, z - r, r, z + r, -2.0, 32.0)

    # ---- the pier (from the land to a little past the gangway) and the gangway
    px0, px1 = PIER_OFF, PIER_OFF + PIER_W
    pier_y = SEA + PIER_UP
    z = cz
    while min(G(CX + x, z) for x in (px0, (px0 + px1) / 2, px1)) < pier_y - 0.3:
        z -= 0.25
        if z < cz - 150: fail(['no land for the pier within 150 m'])
    foot = z - 1.0
    pier = {'id': 'ps_pier', 'rect': [r2(CX + px0), r2(foot), r2(CX + px1), r2(cz + 3.0)], 'y': r2(pier_y)}
    floors.append(dict(pier))
    ramp('ship_gangway', 4.6, -GANG_W / 2, px0, GANG_W / 2, 3.4, PIER_UP, along='x')
    length = pier['rect'][3] - pier['rect'][1]
    trees, rocks, _ = S.flora()
    x0, z0, x1, z1 = pier['rect']
    for tx, tz, tr, kind in [(a, b, c, 'tree') for a, b, c in trees] + rocks:
        if x0 - tr - 0.3 < tx < x1 + tr + 0.3 and z0 - tr - 0.3 < tz < z1 + tr + 0.3: bad.append(f'the pier: a {kind} at ({tx}, {tz})')
        if abs(tx - CX) < BEAM / 2 + tr and abs(tz - cz) < LEN / 2 + tr: bad.append(f'the hull: a {kind} at ({tx}, {tz})')
    revive = [r2(CX + (px0 + px1) / 2), r2(foot - 3.0)]
    if G(*revive) < SEA + 0.5: bad.append(f'the waking point {revive} is not on land ({G(*revive):.2f})')
    for tx, tz, tr, kind in [(a, b, c, 'tree') for a, b, c in trees] + rocks:
        if math.hypot(tx - revive[0], tz - revive[1]) < tr + 0.8: bad.append(f'the waking point {revive}: in a {kind}')

    # ---- the checks of the plan itself
    def surface(x, z, h):
        """the floor of height h (within 0.05) under the ship-frame point, if any"""
        wx, wz = W(x, z)
        for f in floors:
            a, b, c, d = f['rect']
            if not (a - 1e-6 <= wx <= c + 1e-6 and b - 1e-6 <= wz <= d + 1e-6): continue
            if isinstance(f['y'], list):
                t = (wz - b) / (d - b) if f['along'] == 'z' else (wx - a) / (c - a); fy = f['y'][0] + (f['y'][1] - f['y'][0]) * t
            else: fy = f['y']
            if abs(fy - Y(h)) < 0.05: return f['id']
        return None
    for sid, x0, z0, x1, z1, h0, h1 in STAIRS:
        xm = (x0 + x1) / 2
        for zz, hh, out in ((z0, h0, -0.2), (z1, h1, 0.2)):
            if not any(surface(xx, zz + out, hh) for xx in (xm, x0 + 0.1, x1 - 0.1)): bad.append(f'stair {sid}: no floor of height {hh} at its end z {zz}')
    if not surface(4.5, 0, 3.4): bad.append('the gangway does not meet the main deck')
    kinds = json.load(open(os.path.join(ROOT, 'content', 'core', 'rules', 'foes.json'))).get('kinds', {})
    foes, missing = [], set()
    for i, (fid, kind, x, z, deck) in enumerate(FOES):
        h = DECKS[deck][0]; wx, wz = W(x, z)
        if kind not in kinds: missing.add(kind)
        if not surface(x, z, h): bad.append(f'foe {fid}: no floor of the {deck} deck under it')
        for s in solids:
            if s[6][0] < Y(h) + 1.8 and s[6][1] > Y(h) and abs(wx - s[0]) < s[2] + S.BODY and abs(wz - s[1]) < s[3] + S.BODY:
                bad.append(f'foe {fid}: in the solid at ({s[0]}, {s[1]})')
        for g in FOES[i + 1:]:
            if g[4] == deck and math.hypot(x - g[2], z - g[3]) < S.APART: bad.append(f'foes {fid} and {g[0]} too near')
        foes.append({'id': fid, 'kind': kind, 'at': [wx, wz], 'y': Y(h), 'deck': True, 'leash': 25, 'back': 1800 if kind == 'pirate_captain' else 600})
    if bad: fail(sorted(set(bad)))

    plan = {'decks': {n: {'y': h, 'outline': [[a, b, hw] for a, b, hw in segs]} for n, (h, segs) in DECKS.items()},
            'hatches': {n: list(v) for n, v in HATCH.items()}, 'stairs': [list(s) for s in STAIRS],
            'cabin': {'z': list(CABIN), 'door': DOOR}, 'masts': [[z, r] for z, r in MASTS],
            'gangway': {'x': [4.6, px0], 'z': [-GANG_W / 2, GANG_W / 2], 'y': [3.4, PIER_UP]},
            'note': "the ship's own frame: x across, z along (bow +z), heights above the waterline; outline = [z from, z to, half width] of what one walks on"}
    p = {'id': 'pirateship', 'title': 'Pirate Ship', 'origin': [0, 0],
         'note': "the pirates' ship in the bay and its pier; baked by tools/bake/ship.py (the client draws the ship from code)",
         'ship': {'at': [r2(CX), r2(cz)], 'sea': SEA, 'len': LEN, 'beam': BEAM, 'plan': plan},
         'docks': [pier], 'floors': floors, 'foes': foes, 'solids': solids, 'doors': [], 'switches': [],
         'level': r2(SEA), 'baked_by': 'site.py'}
    path = os.path.join(PLACES, 'pirateship.json')
    open(path, 'w', encoding='utf-8').write(json.dumps(p, indent=1, ensure_ascii=False) + '\n'); os.chmod(path, 0o644)
    ipath = os.path.join(PLACES, 'index.json'); idx = json.load(open(ipath))
    if 'pirateship' not in idx['places']: idx['places'].append('pirateship')
    open(ipath, 'w', encoding='utf-8').write(json.dumps(idx, indent=1) + '\n'); os.chmod(ipath, 0o644)
    box = [r2(CX - BEAM / 2 - 2), r2(min(foot, cz - LEN / 2) - 2), r2(CX + px1 + 2), r2(cz + LEN / 2 + 2)]
    print(f"pirateship.json: the ship's middle at ({CX}, {cz}), the bed under its hull at most {deep(cz):.2f} (sea {SEA}); {len(floors)} floors, {len(solids)} solids, {len(foes)} foes")
    print(f"  the pier: {pier['rect']} at y {pier['y']}, {length:.1f} m long (its foot's ground {G((x0 + x1) / 2, foot):.2f}); the gangway rises {3.4 - PIER_UP:.1f} m over {px0 - 4.6:.1f} m")
    print(f"  box {box}; waking point on land {revive} (ground {G(*revive):.2f})")
    if missing: print(f"  NOTE: rules/foes.json has no kind {sorted(missing)} yet")
    return box, revive


if __name__ == '__main__':
    bake()
