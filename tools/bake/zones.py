#!/usr/bin/env python3
"""The world's named stretches and where the fallen wake: content/core/world/zones.json.

Carried over from the old game (tools/bake/old/levels/world.json: zones, zoneElse, revives; e467c82). A zone is a
rectangle [x0, z0, x1, z1] in world metres; where two overlap the earlier one in the list holds (the old game's rule:
the first that contains the point), outside all of them the land is "else". The raider camp is added as a zone of its
own (its palisade's box plus 10 m, from content/core/places/raidercamp.json).
A revive is where one wakes ("at": the old game's spawn point) with what is said; "near" is the old game's point by
whose nearness the revive is chosen. Every "at" is checked: on land (the ground above the sea), not in a tree's trunk
or a rock (trees.bin, clutter.bin with flora.json's solid sizes); one that fails is moved to the nearest spot that
passes (said aloud). Revives of places the beta does not have yet are left out (said aloud).

World plan round 3: the pirate ship's zone is its hull and pier, Saltwind's the old stretch widened to hold the place;
the pirates' dock's revive lies at the pier's foot (TOLD: what the place bake said, 2026-12-12; a
/tmp/r3-boxes.json of a later bake is read instead when it is there).

Run in the build chroot:  python3 tools/bake/zones.py
"""
import json, math, os, re, struct, sys
from array import array

R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
C = os.path.join(R, 'content', 'core')
load = lambda *p: json.load(open(os.path.join(*p), encoding='utf-8'))
old = load(R, 'tools', 'bake', 'old', 'levels', 'world.json')['data']

DRY = 0.3        # a waking place lies at least this far above the sea (m)
CLEAR = 0.6      # and this far from any trunk's or rock's surface (m)
REACH = 80       # a failing point is moved at most this far (m)
NOT_YET = {}     # revives left out: zone they lie in -> why (none since the spider cave is built: world plan round 5)

# ---- the ground and what stands on it
g = load(C, 'world', 'ground.json')
H = array('H'); H.fromfile(open(os.path.join(C, 'world', 'ground.bin'), 'rb'), g['nx'] * g['nz'])
def ground_at(x, z):
    st = g['step']
    fx, fz = (x - g['extent'][0]) / st, (z - g['extent'][1]) / st
    ix, iz = min(max(int(fx), 0), g['nx'] - 2), min(max(int(fz), 0), g['nz'] - 2)
    tx, tz = fx - ix, fz - iz
    v = lambda i, j: g['base'] + H[j * g['nx'] + i] / 100.0
    return (v(ix, iz) * (1 - tx) + v(ix + 1, iz) * tx) * (1 - tz) + (v(ix, iz + 1) * (1 - tx) + v(ix + 1, iz + 1) * tx) * tz

fl = load(C, 'flora', 'flora.json')
S = fl.get('solid', {})
round_things = []   # (x, z, r): a circle that covers the thing (a capsule: its half-length added)
for x, z, sc, k in struct.iter_unpack('<hhBB', open(os.path.join(C, 'flora', fl['trees']['file']), 'rb').read()):
    r = S.get('tree', {}).get(fl['trees']['kinds'][k], 0.35) * sc / 50
    round_things.append((x / 10, z / 10, r))
for x, z, sz, k, _t in struct.iter_unpack('<hhBBB', open(os.path.join(C, 'flora', fl['clutter']['file']), 'rb').read()):
    c = S.get('clutter', {}).get(fl['clutter']['kinds'][k])
    if not c or not c.get('r') or (fl['clutter']['kinds'][k] == 'stone' and sz / 20 < c.get('min', 0.8)):
        continue
    round_things.append((x / 10, z / 10, (c['r'] + c.get('len', 0)) * sz / 20))
CELL = 16
grid = {}
for t in round_things:
    grid.setdefault((int(t[0] // CELL), int(t[1] // CELL)), []).append(t)
def why_not(x, z):
    """None if one can wake here, else what is wrong"""
    if not (g['extent'][0] < x < g['extent'][2] and g['extent'][1] < z < g['extent'][3]):
        return 'outside the map'
    h = ground_at(x, z)
    if h < g['sea'] + DRY:
        return f'in the water (ground {h:.2f}, sea {g["sea"]})'
    cx, cz = int(x // CELL), int(z // CELL)
    for i in range(cx - 2, cx + 3):
        for j in range(cz - 2, cz + 3):
            for tx, tz, r in grid.get((i, j), ()):
                if math.hypot(x - tx, z - tz) < r + CLEAR:
                    return f'in a tree or rock at {tx:.1f}, {tz:.1f}'
    return None

# ---- the zones
slug = lambda n: re.sub(r'[^a-z0-9]+', '_', n.lower().replace('the ', '')).strip('_')
zones = [{'id': slug(z['name']), 'name': z['name'], 'rect': z['rect']} for z in old['zones']]
camp = load(C, 'places', 'raidercamp.json')['fence']['rect']
zones.insert(next(i for i, z in enumerate(zones) if z['id'] == 'blockshire') + 1,
             {'id': 'raider_camp', 'name': 'Raider Camp', 'rect': [camp[0] - 10, camp[1] - 10, camp[2] + 10, camp[3] + 10]})
TOLD = {'pirateship': [-57.7, -657.0, -36.8, -561.0], 'saltwind': [196, -480, 264, -440], 'revive_dock': [-40.0, -658.0], 'ship_middle': [-50.2, -587]}
if os.path.exists('/tmp/r3-boxes.json'):
    TOLD.update({k: v for k, v in json.load(open('/tmp/r3-boxes.json')).items() if isinstance(v, list)})
for z in zones:
    if z['id'] == 'pirate_ship':
        z['rect'] = TOLD['pirateship']
    if z['id'] == 'saltwind':
        b = TOLD['saltwind']
        z['rect'] = [min(z['rect'][0], b[0] - 10), min(z['rect'][1], b[1] - 10), max(z['rect'][2], b[2] + 10), max(z['rect'][3], b[3] + 10)]
# World plan round 4: Genesis is the walled town and its grounds outside (the stables west, the lists east, the fields
# south-west): the wall's box from the town's own file, widened to hold them
town = load(C, 'places', 'genesis.json')
wall_pts = list(town['wall']['points']) + [q for w in town.get('walls', []) for q in w['points']]
wall_pts += [q for d in town.get('docks', []) for q in (d['rect'][:2], d['rect'][2:])] + [a['at'] for a in town.get('anchored', [])]
wx = [p[0] for p in wall_pts]; wz = [p[1] for p in wall_pts]
out = [p['pos'] for p in town['props'] if 'pos' in p] + [h['c'] for h in town['halls']] + [q for p in town['props'] if 'rect' in p for q in (p['rect'][:2], p['rect'][2:])]
GROUNDS = 14        # beyond the outermost thing
for z in zones:
    if z['id'] == 'genesis':
        z['rect'] = [math.floor(min(wx + [q[0] for q in out]) - GROUNDS), math.floor(min(wz + [q[1] for q in out]) - GROUNDS),
                     math.ceil(max(wx + [q[0] for q in out]) + GROUNDS), math.ceil(max(wz + [q[1] for q in out]) + GROUNDS)]
# Genesis expansion (2026-12-13): the town's quarters have names of their own, before the town's (the first zone that
# holds a point names it); the core keeps the name Genesis. Each quarter's zone is the box of its polygon.
gi = next(i for i, z in enumerate(zones) if z['id'] == 'genesis')
for q in reversed([q for q in town.get('quarters', []) if q.get('id') != 'core']):
    xs = [p[0] for p in q['poly']]; zs = [p[1] for p in q['poly']]
    if q.get('id') == 'harbour':   # the piers and the cogs at anchor belong to the harbour
        zs += [z for d in town.get('docks', []) for z in (d['rect'][1], d['rect'][3])] + [a['at'][1] + 15 for a in town.get('anchored', [])]
    zones.insert(gi, {'id': slug('Genesis ' + q['name']), 'name': q['name'], 'rect': [math.floor(min(xs)), math.floor(min(zs)), math.ceil(max(xs)), math.ceil(max(zs))]})
# World plan round 5: the spider cave lies under the Greenwood, under its mouth (content/core/places/spidercave.json;
# the place bake's /tmp/r5-cave.json is read instead while it is there). Its zone is the box of its rooms with the
# heights it holds ("y": [lowest floor, highest ceiling]): one is in it only between them, the land above keeps its
# own name. The old zone lay in the mountains.
CAVE = None
cave_f = os.path.join(C, 'places', 'spidercave.json')
if os.path.exists(cave_f):
    cv = load(cave_f)['cave']
    rs = cv['rooms']
    CAVE = {'rect': [min(q['rect'][0] for q in rs), min(q['rect'][1] for q in rs), max(q['rect'][2] for q in rs), max(q['rect'][3] for q in rs)],
            'y': [min(q['y'] for q in rs), max(q['y'] + q['h'] for q in rs)], 'mouth': cv['mouth']['at'], 'into': cv['mouth'].get('into', [0, 1])}
    if os.path.exists('/tmp/r5-cave.json'):
        told = json.load(open('/tmp/r5-cave.json'))
        if told.get('zone'):
            CAVE.update(rect=told['zone']['rect'], y=told['zone']['y'])
        if told.get('revive'):
            CAVE['revive'] = told['revive']
    for z in zones:
        if z['id'] == 'spider_cave':
            z['rect'] = CAVE['rect']; z['y'] = [round(CAVE['y'][0], 2), round(CAVE['y'][1], 2)]
            if not z['y'][0] < z['y'][1]:
                sys.exit('zones: the spider cave\'s heights are turned round')
            if z['y'][1] > min(ground_at(x, zz) for x in (z['rect'][0], z['rect'][2]) for zz in (z['rect'][1], z['rect'][3])) + 0.01:
                print(f"  NOTE: the spider cave's heights reach to {z['y'][1]}, above the land at one of its corners")
else:
    NOT_YET['Spider Cave'] = 'the cave has no place file'
    zones = [z for z in zones if z['id'] != 'spider_cave']
if len({z['id'] for z in zones}) != len(zones):
    sys.exit('zones: two zones share an id')
for z in zones:
    x0, z0, x1, z1 = z['rect']
    if not (x0 < x1 and z0 < z1):
        sys.exit(f"zones: {z['id']}: its rectangle is turned round")
def zone_of(x, z):
    """the zone of a point on the land (a zone with heights lies under it: not that one)"""
    return next((q['name'] for q in zones if 'y' not in q and q['rect'][0] <= x <= q['rect'][2] and q['rect'][1] <= z <= q['rect'][3]), old['zoneElse'])

# ---- the revives
revives, said = [], []
for r in old['revives']:
    x, z = r['spawn'][0], r['spawn'][2]
    zn = zone_of(*r['at'])
    if 'dock' in r.get('text', ''):      # the pirates' dock: where the pier stands now, chosen by nearness to the ship
        x, z = TOLD['revive_dock']; r = {**r, 'at': TOLD['ship_middle']}
        said.append(f"the pirates' dock: the revive lies at the pier's foot {[x, z]}, near {TOLD['ship_middle']}")
    if 'grotto' in r.get('text', ''):    # the spider cave: one wakes on the land before its mouth, looking to it; chosen by nearness to the cave's middle
        zn = 'Spider Cave'
        if CAVE:
            back = CAVE.get('revive') or [CAVE['mouth'][0] - 8 * CAVE['into'][0], CAVE['mouth'][1] - 8 * CAVE['into'][1]]
            x, z = back
            mid = [round((CAVE['rect'][0] + CAVE['rect'][2]) / 2, 1), round((CAVE['rect'][1] + CAVE['rect'][3]) / 2, 1)]
            r = {**r, 'at': mid, 'yaw': round(math.atan2(-CAVE['into'][0], -CAVE['into'][1]), 4),
                 'text': "You wake in the grass before the cave's mouth. Something skitters away in the dark below."}
            said.append(f"the spider cave: the revive lies before its mouth {[x, z]} (the mouth {CAVE['mouth']}), near the cave's middle {mid}; its text is new (the old one woke in the first grotto)")
    if zn in NOT_YET:
        said.append(f"left out: the revive at {r['at']} ({zn}): {NOT_YET[zn]}")
        continue
    bad = why_not(x, z)
    if bad:
        best = None
        for d in range(1, REACH + 1):                 # rings of 1 m; the first ring with a good point holds the nearest
            n = max(8, int(2 * math.pi * d))
            for k in range(n):
                px, pz = x + d * math.cos(2 * math.pi * k / n), z + d * math.sin(2 * math.pi * k / n)
                if why_not(px, pz) is None:
                    best = (px, pz); break
            if best:
                break
        if not best:
            sys.exit(f'zones: the revive at {x}, {z} is {bad}, and no good spot lies within {REACH} m')
        said.append(f"moved: the revive of {zn} from {[x, z]} ({bad}) to {[round(best[0], 1), round(best[1], 1)]}, {math.hypot(best[0] - x, best[1] - z):.0f} m away")
        x, z = best
    e = {'at': [round(x, 1), round(z, 1)], 'near': r['at'], 'yaw': round(r.get('yaw', 0), 4)}
    if r.get('text'):
        e['text'] = r['text']
    revives.append(e)
# Genesis: one wakes on the main street inside the west gate (the road from Blockshire), looking into the town
gw = next(g for g in town['wall']['gates'] if g['id'] == 'gate_w'); sq = next(q for q in town['squares'] if q['id'] == 'square_gate_w')
at = [sq['at'][0] + 8, sq['at'][1]]
if not any(st['kind'] == 'main' and min(p[0] for p in st['pts']) <= at[0] <= max(p[0] for p in st['pts']) and abs(at[1] - st['pts'][0][1]) < st['width'] / 2 for st in town['streets']):
    sys.exit(f'zones: the revive of Genesis at {at} lies on no main street')
if abs(ground_at(*at) - town['level']) > 0.1:
    sys.exit(f'zones: the revive of Genesis at {at} is not on the town\'s ground')
revives.append({'at': at, 'near': town['fountain']['at'], 'yaw': -1.5708, 'text': 'You wake inside the west gate of Genesis. A watchman nods and walks on.'})
# the user 2026-12-13: one always wakes in Blockshire as long as one has no house of one's own (the house's death window,
# server world.rs WAYS); the other revives are no longer used: only Blockshire's own (no text: the hall) is written
for e in revives:
    if 'text' in e:
        said.append(f"not written (one wakes in Blockshire): the revive at {e['at']}: {e['text']}")
revives = [e for e in revives if 'text' not in e]
if len(revives) != 1:
    sys.exit(f'zones: Blockshire should have exactly one revive, not {len(revives)}')
for e in revives:
    if why_not(*e['at']):
        sys.exit(f"zones: the revive at {e['at']} does not pass after all")

about = ('The named stretches of the world and where the fallen wake (tools/bake/zones.py, from the old game). zones: '
         'rectangles [x0, z0, x1, z1] in world metres; the first in the list that holds a point names it, outside all '
         '"else"; a zone with "y": [lowest, highest] lies under the land (a cave): one is in it only between those heights, and it goes before the zones of the land. revives: since 2026-12-13 only the one of Blockshire: everyone wakes there (no house of their own yet); one wakes at the revive whose "near" is nearest to the hall, at "at" (checked: on '
         'land, in no tree or rock), looking along "yaw", and "text" is said (none: the place has its own way).')
f = os.path.join(C, 'world', 'zones.json')
json.dump({'about': about, 'zones': zones, 'else': old['zoneElse'], 'revives': revives}, open(f, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
os.chmod(f, 0o644)
print(f'zones: {len(zones)} zones, {len(revives)} revives written')
for z in zones:
    print(f"  {z['id']:18} {z['name']:18} {z['rect']}" + (f" y {z['y']}" if 'y' in z else ''))
for e in revives:
    print(f"  revive at {e['at']} (ground {ground_at(*e['at']):.2f}) near {e['near']} in {zone_of(*e['at'])}: {e.get('text', '(no text)')}")
for s in said:
    print('  ' + s)
