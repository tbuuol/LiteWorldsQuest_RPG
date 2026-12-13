"""Writes the days of Blockshire's people into content/core/places/blockshire.json (their "day", see
server/src/places.rs): who works where, who sleeps in which bed, the watch at the three gates and its changes, the
boy's two rounds with the food basket, the cook's two ways to the well, the woodcutter's three armfuls of logs (to
the kitchen, the smithy, the fire) with a few words where he brings them, the evening on the benches round the fire.
And what the house keeps for all of them: "seats" (every place on a bench by the fire, the elder's seat), "clips" (how
long sitting down and getting up take) and "stores" (where a bucket stands or logs lie when they are set down, how
many there are in the morning, when the pile grows or burns away); a stage that sets down or takes up names its store.
Run after places.py (it reads the beds from the baked layouts):

    python3 tools/bake/days.py

The watch: six guards, four posts (two at the main gate, one at the north and one at the east gate), two rest in the
guardhouse; every six hours two rested ones go out. Who comes fresh from the bed is at the post a little before the
hour and waits a step behind it; who is relieved goes on to the next post (and relieves there a little later) or to
bed. So no gate is ever without a guard."""
import heapq, json, math, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import places as furniture     # (what the furniture takes on the floor)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PATH = os.path.join(ROOT, 'content', 'core', 'places', 'blockshire.json')
d = json.load(open(PATH, encoding='utf-8'))
huts = {h['id']: h for h in d['huts']}
BED_LIFT = 0.68    # what one lies on above the ground outside: the floor and the bed


def rot(x, z, deg):
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    return x * c + z * s, -x * s + z * c


def bed(hut, n=0):
    """the n-th bed of a house: its middle and a point beyond its foot (one lies facing from head to foot)"""
    h = huts[hut]
    k, x, z, r = [l for l in h['layout'] if l[0] == 'bed'][n]
    px, pz = rot(x, z, h.get('rot', 0)); fx, fz = rot(*rot(1, 0, r), h.get('rot', 0))
    at = [round(h['pos'][0] + px, 2), round(h['pos'][1] + pz, 2)]
    return {'at': at, 'face': [round(at[0] + fx * 5, 2), round(at[1] + fz * 5, 2)], 'do': 'sleep', 'lift': BED_LIFT}


def st(frm, **kw):
    return {'from': round(frm % 24, 3), **kw}


people = {n['id']: n for n in d['npcs']}

# what the clips say (tools/bake/work.py; read, not run: it needs Blender): how long sitting down and getting up
# take, how far before a seat one stands, where the hands let go of a bucket (to the figure's left, ahead) or of logs
WORK = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work.py'), encoding='utf-8').read()
num = lambda pattern: [float(x) for x in re.search(pattern, WORK, re.M).groups()]
SIT_S, STAND_S = num(r'^SIT_S, STAND_S = ([\d.]+), ([\d.]+)')
SIT_AHEAD, = num(r'^SIT_AHEAD = ([\d.]+)')
W_LIES, = num(r'^W_LIES = ([\d.]+)')
_bx, _by, _ = num(r'^B_UP, B_DOWN = Vector\(\(.*?\)\), Vector\(\(([-\d.]+), ([-\d.]+), ([-\d.]+)\)\)')
OFF = {'bucket': (_bx, -_by), 'wood': (0.0, W_LIES)}      # (to its left, ahead) of where the figure stands
PUT_AT, LIFT_AT = {'bucket': 1.25, 'wood': 1.5}, {'bucket': 1.2, 'wood': 1.4}   # seconds into the clip (client/src/figure.js)


def yaw_of(at, face):
    """the house's yaw of one who stands at `at` and looks to `face`"""
    return math.atan2(face[0] - at[0], face[1] - at[1])


def set_down(kind, at, face):
    """where the thing is when one who stands at `at` and looks to `face` lets go of it"""
    y = yaw_of(at, face); fx, fz = math.sin(y), math.cos(y); l, a = OFF[kind]
    return [round(at[0] + fx * a + fz * l, 2), round(at[1] + fz * a - fx * l, 2)]


def stand_for(kind, thing, yaw):
    """where one stands, looking along yaw, whose hands then are at the thing"""
    fx, fz = math.sin(yaw), math.cos(yaw); l, a = OFF[kind]
    return [round(thing[0] - fx * a - fz * l, 2), round(thing[1] - fz * a + fx * l, 2)]


STORES = {}


def store(i, kind, at, yaw, start, most, grow=(), burn=()):
    STORES[i] = {'id': i, 'kind': kind, 'at': at, 'yaw': round(yaw, 4), 'start': start, 'max': most, 'grow': list(grow), 'burn': list(burn)}
    return i

# ---------------------------------------------------------------- the villagers
# their work is the stage that is not sleep (the file may already hold days written here)
JOB = {'bram': 'sit', 'tobin': 'chop', 'odo': 'forge'}
work = {i: next({k: v for k, v in s.items() if k != 'from'} for s in people[i]['day'] if s.get('do') == JOB[i] and 'talk' not in s and s.get('lift', 0) >= 0) for i in JOB}
cook = next({k: v for k, v in s.items() if k != 'from'} for s in people['mara']['day'] if s.get('do') == 'cook')
ring = next(s['round'] for s in people['pip']['day'] if s.get('round'))

BEDTIME = {'bram': 21.5, 'tobin': 20.5, 'odo': 20.8, 'mara': 21.2, 'pip': 20.6}
bram = [st(0, **bed('elder', 0)), st(6.5, **work['bram']), st(21.5, **bed('elder', 0))]
tobin = [st(0, **bed('woodcutter')), st(6.0, **work['tobin']), st(20.5, **bed('woodcutter'))]
odo = [st(0, **bed('guest')), st(6.2, **work['odo']), st(20.8, **bed('guest'))]

# the meals: the boy comes to the cook, she hands him the basket, he carries it to the main gate, the east gate, the
# north gate and back; the guards eat when he has been there
MEALS = (12.35, 18.35)
BY_COOK = [-13.2, -0.7]
POST = {'SL': ([-2.4, 25], [-2.4, 40]), 'SR': ([2.4, 25], [2.4, 40]), 'N': ([11.0, -22.2], [11.0, -40]), 'E': ([22.2, -0.8], [40, -0.8])}
WAIT = {'SL': [-2.4, 23.4], 'SR': [2.4, 23.4], 'N': [11.0, -20.6], 'E': [20.6, -0.8]}
SERVE = [('S', [0, 24.4], [0, 40], 0.10), ('E', [21.3, 0.4], POST['E'][0], 0.20), ('N', [12.1, -21.5], POST['N'][0], 0.30)]   # where the boy stands, whom he faces, when he sets out
EATS = {'SL': 0.13, 'SR': 0.13, 'E': 0.23, 'N': 0.33}    # hours after the meal's begin; they eat for 0.22

mara = [st(0, **bed('kitchen', 0)), st(5.8, **cook)]
pip = [st(0, **bed('kitchen', 1)), st(6.3, round=ring, speed=3.0)]
for m in MEALS:
    mara += [st(m + 0.03, at=cook['at'], face=BY_COOK, do='give'), st(m + 0.10, **cook)]
    pip.append(st(m, at=BY_COOK, face=cook['at'], speed=3.0))
    for _, at, face, t in SERVE:
        pip.append(st(m + t, at=at, face=face, do='give', carry=True, speed=1.8))
    pip += [st(m + 0.40, at=BY_COOK, face=cook['at'], carry=True, speed=1.8), st(m + 0.47, round=ring, speed=3.0)]
mara.append(st(21.2, **bed('kitchen', 0)))
pip.append(st(20.6, **bed('kitchen', 1)))


def words(t, a, b, turns=4, each=0.02):
    """a and b ((day, where, do) each) stand face to face from t and talk in turns, a first; gives when they are done"""
    (da, pa), (db, pb) = a, b
    for k in range(turns):
        da.append(st(t + k * each, at=pa, face=pb, talk=(k % 2 == 0)) if k % 2 == 0 else st(t + k * each, at=pa, face=pb))
        db.append(st(t + k * each, at=pb, face=pa, talk=True) if k % 2 else st(t + k * each, at=pb, face=pa))
    return t + turns * each


# water: the cook takes the bucket from beside the barrel, sets it down at the well, turns the crank, carries it
# home; on the way she stops at the smith's for a few words
WATER = (8.0, 15.0)
AT_WELL = ([-2.87, 10.24], [-5.59, 5.53])          # before the crank (client/src/places.js: well())
BY_SMITHY = [-11.6, 5.0]
# the bucket's place at home: on the kitchen floor between the counter and the sacks, the barrel behind them; she
# stands west of it and looks east
BUCKET_HOME = [-11.55, -0.05]
_at = stand_for('bucket', BUCKET_HOME, math.pi / 2)
BY_BARREL = (_at, [_at[0] + 3.0, _at[1]])
store('barrel', 'bucket', BUCKET_HOME, yaw_of(*BY_BARREL), 1, 1)
store('well', 'bucket', set_down('bucket', *AT_WELL), yaw_of(*AT_WELL), 0, 1)
store('odo', 'bucket', set_down('bucket', BY_SMITHY, work['odo']['at']), yaw_of(BY_SMITHY, work['odo']['at']), 0, 1)
for T in WATER:
    mara += [st(T, at=BY_BARREL[0], face=BY_BARREL[1], do='lift_bucket', store='barrel'),
             st(T + 0.012, at=AT_WELL[0], face=AT_WELL[1], do='put', carry='bucket', speed=1.2, store='well'),
             st(T + 0.042, at=AT_WELL[0], face=AT_WELL[1], do='draw'),
             st(T + 0.105, at=AT_WELL[0], face=AT_WELL[1], do='lift_bucket', store='well'),
             st(T + 0.113, at=BY_SMITHY, face=work['odo']['at'], do='put', carry='bucket', speed=1.2, store='odo')]
    odo.append(st(T + 0.126, at=work['odo']['at'], face=BY_SMITHY))
    end = words(T + 0.130, (mara, BY_SMITHY), (odo, work['odo']['at']), turns=3)
    odo.append(st(end, **work['odo']))
    mara += [st(end, at=BY_SMITHY, face=work['odo']['at'], do='lift_bucket', store='odo'),
             st(end + 0.010, at=BY_BARREL[0], face=BY_BARREL[1], do='put', carry='bucket', speed=1.2, store='barrel'),
             st(end + 0.040, **cook)]

# wood: the woodcutter takes an armful up beside his block, carries it where it is wanted, lets it down
# (the piles: what he has split is piled round the corner of his house, north of the block, clear of the wall's
# stones, of the block and of the other stump; he grows it while he chops. The kitchen's (south of the firewood rack,
# off the cook's way from her bed) and the smithy's (before the quench tub) burn down by one a day and get his one
# armful, so does the fire's, which lies before the gap between two benches. Every pile ends its day as it began it.
# One who sets down or takes up stands W_LIES before the pile's middle and looks along its yaw.)
def pile(i, at, yaw, start, most, **kw):
    """a pile of logs and where one stands at it: (the store's id, where, a point he looks to)"""
    by = stand_for('wood', at, yaw)
    return store(i, 'wood', at, yaw, start, most, **kw), by, [round(by[0] + 3.0 * math.sin(yaw), 2), round(by[1] + 3.0 * math.cos(yaw), 2)]


_, *BY_BLOCK = pile('block', [10.75, -7.95], 0.0, 2, 3, grow=(9, 14, 17))            # he looks south, to his house
_, BY_RACK, _rack = pile('kitchen', [-15.05, -2.25], -math.pi / 2, 2, 3, burn=(12,))
_, BY_TUB, _tub = pile('smithy', [-12.98, 3.6], -math.pi / 2, 2, 3, burn=(11,))
for T, at, face, who, day in ((10.5, BY_RACK, _rack, 'mara', mara), (16.0, BY_TUB, _tub, 'odo', odo)):
    theirs = cook if who == 'mara' else work['odo']
    into = 'kitchen' if who == 'mara' else 'smithy'
    tobin += [st(T, at=BY_BLOCK[0], face=BY_BLOCK[1], do='lift', store='block'), st(T + 0.008, at=at, face=face, do='put', carry='wood', speed=1.2, store=into)]
    day.append(st(T + 0.046, at=theirs['at'], face=at))
    end = words(T + 0.050, (tobin, at), (day, theirs['at']))
    tobin.append(st(end, **work['tobin'])); day.append(st(end, **theirs))

# the evening: everyone on a bench by the fire (the woodcutter brings the logs for it first); they talk in turns,
# now and then nobody does; each goes to bed at its hour
SEAT_LIFT = -0.025      # the bench's top under the clip's seat
SEATS = {'bram': [0, -2.82], 'tobin': [2.82, 0], 'odo': [-2.82, 0], 'mara': [2.11, 2.2], 'pip': [-2.11, 2.2]}
WOOD_AT_FIRE = [1.81, -0.85]                                # before the gap between the north and the east bench: he comes through it
_, BY_FIRE, _ = pile('fire', WOOD_AT_FIRE, math.atan2(-WOOD_AT_FIRE[0], -WOOD_AT_FIRE[1]), 2, 4, burn=(21,))
EVENING, SLOT = 19.0, 0.04
TURNS = ['bram', 'mara', None, 'tobin', 'odo', 'mara', 'pip', None, 'bram', 'tobin', None, 'odo', 'pip', 'mara', 'bram', None, 'tobin']
seat = lambda i, talk=False: dict(at=SEATS[i], face=[0, 0], do='sit', lift=SEAT_LIFT, **({'talk': True} if talk else {}))
tobin += [st(18.67, at=BY_BLOCK[0], face=BY_BLOCK[1], do='lift', store='block'), st(18.678, at=BY_FIRE, face=[0, 0], do='put', carry='wood', speed=1.2, store='fire'), st(18.72, **seat('tobin'))]
days_of = {'bram': bram, 'tobin': tobin, 'odo': odo, 'mara': mara, 'pip': pip}
for i, day in days_of.items():
    if i != 'tobin':
        day.append(st(EVENING, **seat(i)))
    said = False
    for k in range(int((BEDTIME[i] - EVENING - 0.05) / SLOT)):
        t = EVENING + 0.05 + k * SLOT
        who = TURNS[k % len(TURNS)]
        says = who == i or (who is not None and t >= BEDTIME[who] and TURNS[(k + 3) % len(TURNS)] == i)   # one gone to bed: another has the word
        if says != said:
            day.append(st(t, **seat(i, says))); said = says
    people[i]['day'] = sorted(day, key=lambda s: s['from'])

# nobody may stand in something solid (a place inside one is reached in one step: meant for beds and seats only)
def inside(x, z, r=0.3):
    for cx, cz, hx, hz, a, _ in d['solids']:
        c, s_ = math.cos(math.radians(a)), math.sin(math.radians(a))
        lx, lz = (x - cx) * c - (z - cz) * s_, (x - cx) * s_ + (z - cz) * c
        if math.hypot(max(abs(lx) - hx, 0), max(abs(lz) - hz, 0)) < r:
            return True
    return False
for name, at in (('by the barrel', BY_BARREL[0]), ('at the well', AT_WELL[0]), ('by the smithy', BY_SMITHY), ('by the block', BY_BLOCK[0]), ('wood, kitchen', BY_RACK), ('wood, smithy', BY_TUB), ('by the fire', BY_FIRE)):
    assert not inside(*at), f'{name}: {at} is inside something solid'

# ---------------------------------------------------------------- the seats
# Every place on the benches round the fire, three to a bench (0.6 m each), the villagers' own in the middle; the
# elder's seat in his hall is his alone. A seat's place is the sitting figure's (its hips are 0.33 m behind it), its
# yaw the way the sitter looks.
SEAT_EACH = 0.6
benches = [p for p in d['props'] if p['kind'] == 'bench']
seats = []
for n, b in enumerate(benches, 1):
    mid = min(SEATS.values(), key=lambda s: math.dist(s, b['pos']))
    assert math.dist(mid, b['pos']) < 0.4, f'bench {n}: nobody\'s evening seat is on it'
    # the sitter looks square off the bench, to the fire's side of it (the plank lies along its own x, turned as three.js turns it)
    t = math.radians(b.get('rot', 0)); nx, nz = math.sin(t), math.cos(t)
    if nx * (d['fire']['pos'][0] - b['pos'][0]) + nz * (d['fire']['pos'][1] - b['pos'][1]) < 0:
        nx, nz = -nx, -nz
    yaw = math.atan2(nx, nz)
    assert abs(math.remainder(yaw - yaw_of(mid, d['fire']['pos']), math.tau)) < 0.1, f'bench {n} does not lie across the way to the fire'
    ax, az = math.cos(yaw), -math.sin(yaw)                   # along the bench: to the sitter's left
    for k, c in ((-1, 'a'), (0, 'b'), (1, 'c')):
        at = mid if k == 0 else [round(mid[0] + ax * k * SEAT_EACH, 2), round(mid[1] + az * k * SEAT_EACH, 2)]
        seats.append({'id': f'bench{n}{c}', 'at': at, 'yaw': round(yaw, 4), 'lift': SEAT_LIFT, 'open': True})
seats.append({'id': 'throne', 'at': work['bram']['at'], 'yaw': round(yaw_of(work['bram']['at'], work['bram']['face']), 4), 'lift': work['bram']['lift'], 'open': False})
# In the houses: every stool and five places on each long bench, facing the table or hearth it stands by. The
# sitter's hips are on the seat, its own place HIPS before it (as on the benches by the fire).
HIPS, in_house = 0.33, set()
for h in d['huts']:
    marks = [l for l in h.get('layout', []) if l[0] in ('table', 'longtable', 'hearth')]
    n = 0
    for k, x, z, r in h.get('layout', []):
        if k not in ('stool', 'longbench') or not marks:
            continue
        n += 1
        mk = min(marks, key=lambda m: math.hypot(m[1] - x, m[2] - z))
        dx, dz = mk[1] - x, mk[2] - z
        dx, dz = (math.copysign(1, dx), 0) if abs(dx) > abs(dz) else (0, math.copysign(1, dz))
        wx, wz = rot(dx, dz, h.get('rot', 0)); yaw = math.atan2(wx, wz)
        for j in ((-2, -1, 0, 1, 2) if k == 'longbench' else (0,)):
            px, pz = rot(x + j * SEAT_EACH + dx * HIPS, z + dz * HIPS, h.get('rot', 0))
            s = {'id': f"{h['id']}_{'bench' if k == 'longbench' else 'stool'}{n}" + ('abcde'[j + 2] if k == 'longbench' else ''),
                 'at': [round(h['pos'][0] + px, 2), round(h['pos'][1] + pz, 2)], 'yaw': round(yaw, 4), 'lift': round(0.12 + SEAT_LIFT, 3), 'open': True}
            seats.append(s); in_house.add(s['id'])
for i, at in SEATS.items():
    assert any(s['at'] == at and s['lift'] == SEAT_LIFT and s['open'] for s in seats), f'{i}: its evening seat is no seat'
for i, a in enumerate(seats):
    assert all(math.dist(a['at'], b['at']) >= SEAT_EACH - 0.01 for b in seats[i + 1:]), f"{a['id']}: too near the next seat"
ahead = lambda s: [s['at'][0] + math.sin(s['yaw']) * SIT_AHEAD, s['at'][1] + math.cos(s['yaw']) * SIT_AHEAD]
# who gets up stands before the seat: free of everything solid (the benches are solid), with a player's 0.32 m
# about him (client/src/places.js: collide()), which is more than a villager's on his ways
for s in seats:
    # (indoors one stands between seat and table: room for the body; a player is nudged a hand's width back)
    assert not s['open'] or not inside(*ahead(s), r=0.2 if s['id'] in in_house else 0.32), f"{s['id']}: no room to stand before it {ahead(s)} {[q for q in d['solids'] if math.dist(q[:2], ahead(s)) < 2.5]}"
    assert s['id'] not in in_house or not inside(*s['at'], r=0.05), f"{s['id']}: in something solid"
d['seats'] = seats
d['clips'] = {'sit_down': SIT_S, 'stand_up': STAND_S, 'sit_ahead': SIT_AHEAD}   # (sit_ahead: metres, not a clip's length)
d['stores'] = list(STORES.values())

# ---------------------------------------------------------------- the watch
NEW = [
    ('g3', 'Wulf the Guard', {'gender': 1.0, 'age': 0.55, 'muscle': 0.8, 'weight': 0.6, 'height': 0.7, 'skin': 'middleage_caucasian_male', 'hair': 'short01', 'beard': 'short'}, '#5a4630'),
    ('g4', 'Edda the Guard', {'gender': 0.0, 'age': 0.5, 'muscle': 0.65, 'weight': 0.5, 'height': 0.55, 'skin': 'young_caucasian_female', 'hair': 'ponytail01'}, '#3a2a1a'),
    ('g5', 'Rolf the Guard', {'gender': 1.0, 'age': 0.5, 'muscle': 0.75, 'weight': 0.45, 'height': 0.6, 'skin': 'young_caucasian_male', 'hair': 'short03'}, '#8a6a3a'),
    ('g6', 'Sigrun the Guard', {'gender': 0.0, 'age': 0.6, 'muscle': 0.7, 'weight': 0.55, 'height': 0.6, 'skin': 'middleage_caucasian_female', 'hair': 'braid01'}, '#7a4a2a'),
]
guards = {g['id']: g for g in d['guards']}
for i, name, body, hair in NEW:
    if i not in guards:
        g = {'id': i, 'name': name, 'pos': [0, 0], 'face': [0, 40], 'look': {'skin': '#e0b48e', 'hair': hair}, 'body': body}
        d['guards'].append(g); guards[i] = g

# who is where in each of the four watches (from 0, 6, 12, 18 o'clock); the two not named rest
WATCH = [
    {'SL': 'g3', 'SR': 'g4', 'N': 'g5', 'E': 'g6'},
    {'SL': 'g1', 'SR': 'g2', 'N': 'g5', 'E': 'g6'},
    {'SL': 'g3', 'SR': 'g2', 'N': 'g4', 'E': 'g6'},
    {'SL': 'g1', 'SR': 'g2', 'N': 'g4', 'E': 'g5'},
]
EARLY, STEP = 0.12, 0.10     # the rested set out so long before the hour; a relieved one needs so long to the next post
days = {g: [] for g in guards}
on = lambda post: {'at': POST[post][0], 'face': POST[post][1], 'do': 'guard'}
wait = lambda post: {'at': WAIT[post], 'face': POST[post][1], 'do': 'guard'}
for w in range(4):
    X = w * 6.0
    old, new = WATCH[w - 1], WATCH[w]
    was = {g: p for p, g in old.items()}; now = {g: p for p, g in new.items()}

    def leaves(g):
        """when g leaves the post it had: when its relief steps in"""
        r = new[was[g]]
        return None if r == g else X if r not in was else leaves(r) + STEP

    beds = iter(range(2))
    for g in sorted(guards):
        if was.get(g) == now.get(g):
            continue
        if g not in was:                                   # rested: out before the hour, in when the old one goes
            days[g] += [st(X - EARLY, **wait(now[g])), st(leaves(old[now[g]]) if old[now[g]] != g else X, **on(now[g]))]
        elif g in now:                                     # from post to post
            days[g] += [st(leaves(g), **wait(now[g])), st(leaves(old[now[g]]), **on(now[g]))]
        else:                                              # to bed
            days[g].append(st(leaves(g), **bed('guard', next(beds))))
    for m in MEALS:
        if X <= m < X + 6:
            for p, g in new.items():
                days[g] += [st(m + EATS[p], at=POST[p][0], face=POST[p][1], do='eat'), st(m + EATS[p] + 0.22, **on(p))]
for g in guards:
    guards[g]['day'] = sorted(days[g], key=lambda s: s['from'])
    first = guards[g]['day'][-1]                           # where midnight finds it
    guards[g]['pos'], guards[g]['face'] = first['at'], first['face']

# ---------------------------------------------------------------- the stores: room for them, and never too few or too many
# Brother Anselm: raiders come by night (rules/foes.json raid.hours 20 to 6), so he keeps watch then: from 20 to 6 he
# stands inside the main gate behind the two guards there and heals them; by day he sleeps in the second bed of the
# elder's hall (user 2026-12-12: he must not sleep while the raiders come). He sets out for the post at 19.6 and for bed at 6.
PRIEST_POST = {'at': [0, 22.2], 'face': [0, 40], 'do': 'stand'}
priest = d['priest']
priest['day'] = [st(0, **PRIEST_POST), st(6.0, **bed('elder', 1)), st(19.6, **PRIEST_POST)]
priest['pos'], priest['face'] = priest['day'][0]['at'], priest['day'][0]['face']
priest.setdefault('role', 'priest')
# The rune scholar (user 2026-12-12: runes come only from bosses; the rune scholar makes one stronger rune of three
# alike: "fuses": true, read by the house). The old game had no such man (its runes were fused at a rune table), so he
# is new: Osric, an old man in a dark blue robe. By day he stands in the elder's hall, at the bundles of herbs on the
# back wall beside the elder's seat, and looks into the room. He has no bed of his own: he sleeps in the hall's
# second bed by night, which is Brother Anselm's by day (Anselm is up from 19.6 to 6, Osric lies from 21 to 5.7).
_hall = huts['elder']
_at = lambda lx, lz: [round(_hall['pos'][0] + rot(lx, lz, _hall.get('rot', 0))[0], 2), round(_hall['pos'][1] + rot(lx, lz, _hall.get('rot', 0))[1], 2)]
SCHOLAR_POST = {'at': _at(2.0, 2.9), 'face': _at(0.5, 0.5), 'do': 'stand'}
if 'osric' not in people:
    people['osric'] = {'id': 'osric', 'name': 'Osric the Rune Scholar', 'pos': SCHOLAR_POST['at'], 'lookAt': SCHOLAR_POST['face'], 'talkTurn': True,
                       'look': {'person': 'i', 'skin': '#dcb08c', 'shirt': '#2a3460', 'pants': '#3b2f25', 'hair': '#c8c8c8', 'beard': '#d4d4d4', 'hood': '#3a3a40', 'robe': '#2a3460'},
                       'lines': ['A rune is a word that was never spoken aloud. The great ones of the wild carry them, and nobody else.',
                                 'Bring me three runes that are alike, of one rank, and I will make one of them that is stronger. Five ranks there are; I know no sixth.',
                                 'Nobody makes a rune. Whoever tells you otherwise sells you a pebble.'],
                       'body': {'gender': 1.0, 'age': 0.85, 'muscle': 0.3, 'weight': 0.4, 'height': 0.55, 'skin': 'old_caucasian_male', 'hair': 'long01', 'beard': 'goatee'},
                       'role': 'scholar', 'fuses': True}
    d['npcs'].append(people['osric'])
osric = people['osric']
osric['fuses'] = True
osric['pos'], osric['lookAt'] = SCHOLAR_POST['at'], SCHOLAR_POST['face']
osric['day'] = [st(0, **bed('elder', 1)), st(5.7, **SCHOLAR_POST), st(21.0, **bed('elder', 1))]
assert not inside(*SCHOLAR_POST['at'], r=0.4), f"the rune scholar: {SCHOLAR_POST['at']} is in something solid"
assert all(math.dist(SCHOLAR_POST['at'], q['at']) > 1.2 for i in ('bram',) for q in people[i]['day']), 'the rune scholar stands in the elder'
# (the bed is one man's at a time: the priest lies in it from 6 to 19.6)
assert priest['day'][1]['from'] >= 5.7 + 0.2 and priest['day'][2]['from'] <= 21.0 - 0.2, 'the hall\'s second bed: two in it at once'
everyone = {**{i: people[i]['day'] for i in days_of}, **{g: guards[g]['day'] for g in guards}, priest['id']: priest['day'], 'osric': osric['day']}
R_THING = {'wood': 0.32, 'bucket': 0.17}     # what a thing takes on the ground (as the client walks players round it)
# what is drawn of it (client/src/things.js), half sizes across and along the way its store looks: a pile's logs lie
# across, three deep, between four stakes; a bucket
SHAPE = {'wood': (0.28, 0.17), 'bucket': (0.14, 0.14)}
ROOM = 0.1                                   # so much stays free round it
CLEAR = 0.5                                  # so far from where anybody stands, sits or goes


def footprints():
    """what stands on the ground, solid or not: [name, corners]"""
    out = []
    for h in d['huts']:
        for k, x, z, r in h['layout']:
            if k in furniture.FREE:
                continue
            px, pz = rot(x, z, h.get('rot', 0))
            out.append((f"{h['id']} {k}", furniture.corners(h['pos'][0] + px, h['pos'][1] + pz, *furniture.REAL[k][:2], r + h.get('rot', 0))))
    for p in d['props']:
        if p['kind'] in furniture.PROP:
            (cx, cz), hx, hz = furniture.PROP[p['kind']]; px, pz = rot(cx, cz, p.get('rot', 0))
            out.append((p['kind'], furniture.corners(p['pos'][0] + px, p['pos'][1] + pz, hx, hz, p.get('rot', 0))))
    if d.get('forge'):   # the posts of the smithy's roof (client/src/places.js: smithy())
        for x, z in ((-2.0, -1.65), (2.0, -1.65), (-2.0, 1.2), (2.0, 1.2)):
            px, pz = rot(x, z, d['forge'].get('rot', 0))
            out.append(('smithy post', furniture.corners(d['forge']['pos'][0] + px, d['forge']['pos'][1] + pz, 0.085, 0.085, d['forge'].get('rot', 0))))
    for cx, cz, hx, hz, a, _ in d['solids']:
        out.append((f'solid at {cx}, {cz}', furniture.corners(cx, cz, hx, hz, a)))
    for h in d['huts']:  # outside a house: the stones under its walls, the logs' ends at its corners (client/src/houses.js)
        out.append((h['id'] + ' (outside)', furniture.corners(*h['pos'], h['size'][0] / 2 + 0.36, h['size'][1] / 2 + 0.36, h.get('rot', 0))))
    return out


def rect_dist(p, at, hx, hz, yaw):
    """from the point p to a box of half sizes hx (across), hz (along) that looks along yaw"""
    dx, dz = p[0] - at[0], p[1] - at[1]; fx, fz = math.sin(yaw), math.cos(yaw)
    return math.hypot(max(abs(dx * fz - dz * fx) - hx, 0), max(abs(dx * fx + dz * fz) - hz, 0))


def seg_dist(p, a, b):
    vx, vz = b[0] - a[0], b[1] - a[1]; l2 = vx * vx + vz * vz
    t = 0 if l2 == 0 else max(0, min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / l2))
    return math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vz * t)


# the ways the villagers go, as the house finds them (server/src/places.rs: grid(), cell_near(), clear(), way())
WAY_CELL, WAY_RIM, WAY_BODY = 0.25, 12.0, 0.3
BOX = [(cx, cz, hx, hz, math.cos(math.radians(a)), math.sin(math.radians(a))) for cx, cz, hx, hz, a, _ in d['solids']]


def hit(b, x, z, r):
    cx, cz, hx, hz, c, s = b
    lx, lz = (x - cx) * c - (z - cz) * s, (x - cx) * s + (z - cz) * c
    return math.hypot(max(abs(lx) - hx, 0), max(abs(lz) - hz, 0)) < r


NEAR = {}
for b in BOX:
    r = math.hypot(b[2], b[3]) + WAY_BODY
    for gx in range(math.floor(b[0] - r), math.floor(b[0] + r) + 1):
        for gz in range(math.floor(b[1] - r), math.floor(b[1] + r) + 1):
            NEAR.setdefault((gx, gz), []).append(b)
blocked = lambda x, z, r=WAY_BODY - 0.02: any(hit(b, x, z, r) for b in NEAR.get((math.floor(x), math.floor(z)), ()))
_r = [math.hypot(b[2], b[3]) for b in BOX]
GX0, GZ0 = min(b[0] - r for b, r in zip(BOX, _r)) - WAY_RIM, min(b[1] - r for b, r in zip(BOX, _r)) - WAY_RIM
GW = math.ceil((max(b[0] + r for b, r in zip(BOX, _r)) - GX0 + WAY_RIM) / WAY_CELL)
GH = math.ceil((max(b[1] + r for b, r in zip(BOX, _r)) - GZ0 + WAY_RIM) / WAY_CELL)
spot = lambda i: [GX0 + (i % GW + 0.5) * WAY_CELL, GZ0 + (i // GW + 0.5) * WAY_CELL]
FREE = [not blocked(*spot(i), WAY_BODY) for i in range(GW * GH)]


def cell_near(x, z):
    cx, cz = math.floor((x - GX0) / WAY_CELL), math.floor((z - GZ0) / WAY_CELL)
    best = None
    for r in range(24):
        for dz in range(-r, r + 1):
            for dx in range(-r, r + 1):
                gx, gz = cx + dx, cz + dz
                if max(abs(dx), abs(dz)) != r or gx < 0 or gz < 0 or gx >= GW or gz >= GH or not FREE[gz * GW + gx]:
                    continue
                dd = math.dist(spot(gz * GW + gx), (x, z))
                if best is None or dd < best[0]:
                    best = (dd, gz * GW + gx)
        if best and best[0] <= r * WAY_CELL:
            break
    return best and best[1]


def clear(a, b):
    n = max(1, math.ceil(math.dist(a, b) / 0.1))
    return not any(blocked(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1))


def way(a, b):
    """the corners of a villager's way from a to b, a first"""
    a, b = list(a), list(b)
    frm, to = cell_near(*a), cell_near(*b)
    if frm is None or to is None or (not blocked(*a) and not blocked(*b) and clear(a, b)):
        return [a, b]
    far = lambda i: (lambda dx, dz: int((max(dx, dz) + 0.4142 * min(dx, dz)) * 10.0))(abs(i % GW - to % GW), abs(i // GW - to // GW))
    cost, prev, heap = {frm: 0}, {}, [(far(frm), frm)]
    while heap:
        _, i = heapq.heappop(heap)
        if i == to:
            break
        x, z = i % GW, i // GW
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            nx, nz = x + dx, z + dz
            if nx < 0 or nz < 0 or nx >= GW or nz >= GH:
                continue
            j = nz * GW + nx
            if not FREE[j] or (dx and dz and (not FREE[z * GW + nx] or not FREE[nz * GW + x])):
                continue
            c = cost[i] + (14 if dx and dz else 10)
            if c < cost.get(j, 1 << 60):
                cost[j] = c; prev[j] = i
                heapq.heappush(heap, (c + far(j), j))
    if to not in cost:
        return [a, b]
    cells, i = [spot(to)], to
    while i in prev:
        i = prev[i]; cells.append(spot(i))
    cells.reverse()
    if not blocked(*b):
        cells.append(b)
    out = [a]
    at = cells[0] if blocked(*a) else a
    if blocked(*a):
        out.append(at)
    k = 0
    while True:
        f = next((j for j in range(len(cells) - 1, k - 1, -1) if clear(at, cells[j])), k)
        at = cells[f]; out.append(at)
        if f == len(cells) - 1:
            break
        k = f + 1
    if blocked(*b):
        out.append(b)
    return out


# (one who leaves a round is taken to leave it at one of its corners: the boy on his way to the fire in the evening
# may come from anywhere on his round, and as nothing by the fire is solid to a villager his straight way can lead
# over any spot within it)
seat_at = {tuple(s['at']): s for s in seats}


def ends(s):
    """where a stage is done, and from where one leaves it: ([points gone to in order], [points it may be left from])"""
    if s.get('round'):
        return s['round'] + s['round'][:1], s['round']
    if s.get('do') == 'sit':
        a = ahead(seat_at[tuple(s['at'])])
        return [a], [a]
    return [s['at']], [s['at']]


# the day of every store over three days: [(hour, count)] after each change; a put or a lift counts when the clip
# lets go or takes hold (a put a little later still: its way comes first; nothing else happens to its store then)
events = []
for S in STORES.values():
    events += [(h, 0, S['id'], +1) for h in S['grow']] + [(h, 0, S['id'], -1) for h in S['burn']]
for i, day in everyone.items():
    for s in day:
        if 'store' in s:
            S = STORES[s['store']]
            assert s['do'] in ('put', 'lift', 'lift_bucket') and (s['do'] == 'lift_bucket') == (S['kind'] == 'bucket' and s['do'] != 'put'), f"{i} at {s['from']}: {s['do']} and the store {S['id']} do not fit"
            sec = PUT_AT[S['kind']] if s['do'] == 'put' else LIFT_AT[S['kind']]
            events.append((s['from'] + sec / 900, 1, S['id'], +1 if s['do'] == 'put' else -1))
            # its hands are where the store is
            hands = set_down(S['kind'], s['at'], s['face'])
            assert math.dist(hands, S['at']) < 0.03, f"{i} at {s['from']}: its hands are at {hands}, the store {S['id']} at {S['at']}"
        else:
            assert s.get('do') not in ('put', 'lift', 'lift_bucket'), f"{i} at {s['from']}: {s['do']} names no store"
count = {i: S['start'] for i, S in STORES.items()}
course = {i: [(0.0, S['start'])] for i, S in STORES.items()}
for dayno in range(3):
    for h, _, i, by in sorted(events):
        count[i] += by
        assert 0 <= count[i] <= STORES[i]['max'], f"store {i}: {count[i]} at {h:g} o'clock of day {dayno + 1} (0..{STORES[i]['max']})"
        course[i].append((dayno * 24 + h, count[i]))
    assert all(count[i] == S['start'] for i, S in STORES.items()), f'the stores do not end the day as they began it: {count}'
# (a change at the very hour a put or lift begins could fall either way round in the house)
for h, k, i, by in events:
    assert k or all(abs(h - h2) > 0.05 for h2, k2, i2, _ in events if k2 and i2 == i), f"store {i}: grows or burns at {h}, when somebody is at it"


def there(i, t0, t1):
    """is anything in the store between the hours t0 and t1 (of the second day)?"""
    t0, t1 = t0 + 24, t1 + 24
    c = course[i]
    return any(n > 0 and a < t1 and b > t0 for (a, n), (b, _) in zip(c, c[1:] + [(72.0, 0)]))


marks = footprints()
for i, S in STORES.items():
    at, r = S['at'], R_THING[S['kind']]
    assert not inside(*at, r=r), f'store {i}: {at} is inside something solid'
    # what is drawn of it, with room round it, touches nothing: furniture, props, solids, a house's foot from outside
    hx, hz = SHAPE[S['kind']]
    own = furniture.corners(*at, hx + ROOM, hz + ROOM, math.degrees(S['yaw']))
    indoors = [h['id'] for h in d['huts'] if furniture.overlap(furniture.corners(*at, 0.01, 0.01, 0), furniture.corners(*h['pos'], h['size'][0] / 2, h['size'][1] / 2, h.get('rot', 0)))]
    for name, C in marks:
        if name in ('stump', 'bench') or name[:-len(' (outside)')] in indoors:   # (round, see below; the benches are solids)
            continue
        assert not furniture.overlap(own, C, slack=0), f'store {i}: {at} is at the {name}'
    for p in d['props']:
        if p['kind'] == 'stump':   # round: its roots' flare
            assert rect_dist(p['pos'], at, hx, hz, S['yaw']) >= 0.46 + ROOM, f"store {i}: {at} is at the stump at {p['pos']}"
    assert rect_dist(d['fire']['pos'], at, hx, hz, S['yaw']) >= 1.0 + ROOM, f'store {i}: {at} is in the fire'      # (its stones: client/src/places.js)
    # one who squats at a pile (its feet and knees 0.3 m to either side, its hips 0.45 m behind) touches nothing either
    if S['kind'] == 'wood':
        by = stand_for('wood', at, S['yaw'])
        body = furniture.corners(by[0] - 0.1 * math.sin(S['yaw']), by[1] - 0.1 * math.cos(S['yaw']), 0.32, 0.36, math.degrees(S['yaw']))
        for name, C in marks:
            assert name in ('stump', 'bench') or name[:-len(' (outside)')] in indoors or not furniture.overlap(body, C, slack=0), f'store {i}: who stands at it ({by}) is at the {name}'
        for p in d['props']:
            assert p['kind'] != 'stump' or rect_dist(p['pos'], [by[0] - 0.1 * math.sin(S['yaw']), by[1] - 0.1 * math.cos(S['yaw'])], 0.32, 0.36, S['yaw']) >= 0.46, f"store {i}: who stands at it ({by}) is at the stump at {p['pos']}"
    for j, T in STORES.items():
        assert i >= j or math.dist(at, T['at']) >= r + R_THING[T['kind']] + 0.1, f'stores {i} and {j} lie in each other'
    for s in seats:
        assert min(math.dist(at, s['at']), math.dist(at, ahead(s))) >= CLEAR, f"store {i}: {at} is at the seat {s['id']}"
    nearest = (9.0, '')
    stances = {tuple(s['at']) for day in everyone.values() for s in day if s.get('store') == i}    # where one stands who uses it (and may stay: a few words, the crank)
    for who, day in everyone.items():
        for n, s in enumerate(day):
            was, nxt = day[n - 1], day[(n + 1) % len(day)]
            own, left = tuple(s.get('at', ())) in stances, tuple(was.get('at', ())) in stances     # at this very store; coming away from it
            goes, _ = ends(s)
            if not own:
                for p in goes:                                         # where anybody stands, whatever the hour
                    assert math.dist(at, p) >= CLEAR, f"store {i}: {at} is {math.dist(at, p):.2f} m from where {who} is at {s['from']:g}"
            for a in ends(was)[1]:
                line = way(a, goes[0])
                for p in goes[1:]:
                    line += way(line[-1], p)[1:]
                length = sum(math.dist(p, q) for p, q in zip(line, line[1:]))
                until = (nxt['from'] - s['from']) % 24 if s.get('round') else length / (s.get('speed', 1.4) * 0.85) / 900 + 0.01
                if not there(i, s['from'], s['from'] + until):
                    continue
                near = min(seg_dist(at, p, q) for p, q in zip(line, line[1:]))
                # one who comes to the pile or leaves it stands at it, but does not go through what stays of it
                need = (0.0 if S['kind'] == 'bucket' else 0.35) if own or left else CLEAR
                assert near >= need, f"store {i}: {who}'s way at {s['from']:g} o'clock passes {near:.2f} m from {at}"
                if not (own or left):
                    nearest = min(nearest, (near, f"{who} {s['from']:g}"))
    S_ = ' '.join(f'{h % 24:g}:{n}' for h, n in course[i] if 24 <= h < 48)
    print(f"store {i:8} {S['kind']:6} at {at} yaw {S['yaw']:+.2f} start {S['start']} max {S['max']}  day: {S_}  nearest way {nearest[0]:.2f} m ({nearest[1]})")
# the practice dummies (tools/bake/places.py: a solid, DUMMY_R round): nobody stands, sits or goes within DUMMY_ROOM of one
for dm in d.get('dummies', []):
    at, need = dm['at'], furniture.DUMMY_R + furniture.DUMMY_ROOM
    for s in seats:
        assert min(math.dist(at, s['at']), math.dist(at, ahead(s))) >= need, f"dummy {dm['id']}: {at} is at the seat {s['id']}"
    for i, S in STORES.items():
        assert math.dist(at, S['at']) >= need, f"dummy {dm['id']}: {at} is at the store {i}"
    nearest = (99.0, '')
    for who, day in everyone.items():
        for n, s in enumerate(day):
            goes, _ = ends(s)
            for a in ends(day[n - 1])[1]:
                line = way(a, goes[0])
                for p in goes[1:]:
                    line += way(line[-1], p)[1:]
                near = min([math.dist(at, line[0])] + [seg_dist(at, p, q) for p, q in zip(line, line[1:])])
                assert near >= need, f"dummy {dm['id']}: {who}'s way at {s['from']:g} o'clock passes {near:.2f} m from {at}"
                nearest = min(nearest, (near, f"{who} {s['from']:g}"))
    print(f"dummy {dm['id']} at {at} yaw {dm.get('yaw', 0):+.2f}  nearest way {nearest[0]:.2f} m ({nearest[1]})")
print(len(seats), 'seats:', ' '.join(f"{s['id']}@{s['at'][0]:g},{s['at'][1]:g}" for s in seats))
print('clips', d['clips'])

# what everyone wears (kit.js lookForNpc: a list of {piece, color}; the pieces are the kit's, kit.json wear)
WEAR = {
    'bram': [('robe', '#5a3f7a'), ('hood', '#4a3466'), ('shoes', '#3b2f25')],
    'pr': [('robe', '#e9e2cf'), ('hood', '#d8cfb6'), ('shoes', '#6a4a30')],
    'mara': [('shirt', '#9a3b2e'), ('skirt', '#4a3b2a'), ('shoes', '#4a3020')],
    'tobin': [('shirt', '#2f6b3a'), ('woolpants', '#3a2c20'), ('boots', '#5a4030'), ('gloves', '#6b4a2e')],
    'odo': [('shirt', '#4a3a2a'), ('pants', '#2a2620'), ('boots', '#3a2a1a'), ('gloves', '#3a2a1a')],
    'pip': [('shirt', '#d8a630'), ('pants', '#4a6a8a'), ('shoes', '#6a4a30')],
    'osric': [('robe', '#2a3460'), ('hood', '#3a3a40'), ('shoes', '#3b2f25')],
    'g1': [('tunic', '#9aa1ab'), ('pants', '#3a3a40'), ('boots', '#4a3a2a'), ('gloves', '#5a4a3a')],
    'g2': [('tunic', '#9aa1ab'), ('pants', '#33333a'), ('boots', '#4a3a2a'), ('gloves', '#5a4a3a')],
    'g3': [('tunic', '#9aa1ab'), ('pants', '#3a3a40'), ('boots', '#4a3a2a'), ('gloves', '#5a4a3a')],
    'g4': [('tunic', '#9aa1ab'), ('pants', '#3a3a40'), ('boots', '#4a3a2a'), ('gloves', '#5a4a3a')],
    'g5': [('tunic', '#9aa1ab'), ('pants', '#3a3a40'), ('boots', '#4a3a2a'), ('gloves', '#5a4a3a')],
    'g6': [('tunic', '#9aa1ab'), ('pants', '#3a3a40'), ('boots', '#4a3a2a'), ('gloves', '#5a4a3a')],
}
for who in d['npcs'] + d['guards'] + [d['priest']]:
    if who['id'] in WEAR:
        who['wear'] = [{'piece': p, 'color': c} for p, c in WEAR[who['id']]]

open(PATH, 'w', encoding='utf-8').write(json.dumps(d, indent=1, ensure_ascii=False) + '\n')
for g in sorted(guards):
    print(g, ' '.join(f"{s['from']:g}:{s['do']}@{s['at'][0]:g},{s['at'][1]:g}" for s in guards[g]['day']))
for i in ('bram', 'tobin', 'odo', 'mara', 'pip'):
    print(i, ' '.join(f"{s['from']:g}:{s.get('do', 'round' if s.get('round') else 'stand')}" for s in people[i]['day']))
