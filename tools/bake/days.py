"""Writes the days of Blockshire's people into content/core/places/blockshire.json (their "day", see
server/src/places.rs): who works where, who sleeps in which bed, the watch at the three gates and its changes, the
boy's two rounds with the food basket, the cook's two ways to the well, the woodcutter's three armfuls of logs (to
the kitchen, the smithy, the fire) with a few words where he brings them, the evening on the benches round the fire.
Run after places.py (it reads the beds from the baked layouts):

    python3 tools/bake/days.py

The watch: six guards, four posts (two at the main gate, one at the north and one at the east gate), two rest in the
guardhouse; every six hours two rested ones go out. Who comes fresh from the bed is at the post a little before the
hour and waits a step behind it; who is relieved goes on to the next post (and relieves there a little later) or to
bed. So no gate is ever without a guard."""
import json, math, os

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
BY_BARREL = ([-11.0, -0.35], [-11.0, 3.0])
AT_WELL = ([-2.87, 10.24], [-5.59, 5.53])          # before the crank (client/src/places.js: well())
BY_SMITHY = [-11.6, 5.0]
for T in WATER:
    mara += [st(T, at=BY_BARREL[0], face=BY_BARREL[1], do='lift_bucket'),
             st(T + 0.012, at=AT_WELL[0], face=AT_WELL[1], do='put', carry='bucket', speed=1.2),
             st(T + 0.042, at=AT_WELL[0], face=AT_WELL[1], do='draw'),
             st(T + 0.105, at=AT_WELL[0], face=AT_WELL[1], do='lift_bucket'),
             st(T + 0.113, at=BY_SMITHY, face=work['odo']['at'], do='put', carry='bucket', speed=1.2)]
    odo.append(st(T + 0.126, at=work['odo']['at'], face=BY_SMITHY))
    end = words(T + 0.130, (mara, BY_SMITHY), (odo, work['odo']['at']), turns=3)
    odo.append(st(end, **work['odo']))
    mara += [st(end, at=BY_SMITHY, face=work['odo']['at'], do='lift_bucket'),
             st(end + 0.010, at=BY_BARREL[0], face=BY_BARREL[1], do='put', carry='bucket', speed=1.2),
             st(end + 0.040, **cook)]

# wood: the woodcutter takes an armful up beside his block, carries it where it is wanted, lets it down
BY_BLOCK = ([10.63, -6.14], work['tobin']['face'])
for T, at, face, who, day in ((10.5, [-13.75, -1.23], [-16.0, -1.23], 'mara', mara), (16.0, [-12.6, 3.6], [-15.0, 3.6], 'odo', odo)):
    theirs = cook if who == 'mara' else work['odo']
    tobin += [st(T, at=BY_BLOCK[0], face=BY_BLOCK[1], do='lift'), st(T + 0.008, at=at, face=face, do='put', carry='wood', speed=1.2)]
    day.append(st(T + 0.046, at=theirs['at'], face=at))
    end = words(T + 0.050, (tobin, at), (day, theirs['at']))
    tobin.append(st(end, **work['tobin'])); day.append(st(end, **theirs))

# the evening: everyone on a bench by the fire (the woodcutter brings the logs for it first); they talk in turns,
# now and then nobody does; each goes to bed at its hour
SEAT_LIFT = -0.025      # the bench's top under the clip's seat
SEATS = {'bram': [0, -2.82], 'tobin': [2.82, 0], 'odo': [-2.82, 0], 'mara': [2.11, 2.2], 'pip': [-2.11, 2.2]}
BY_FIRE = [0, 2.3]
EVENING, SLOT = 19.0, 0.04
TURNS = ['bram', 'mara', None, 'tobin', 'odo', 'mara', 'pip', None, 'bram', 'tobin', None, 'odo', 'pip', 'mara', 'bram', None, 'tobin']
seat = lambda i, talk=False: dict(at=SEATS[i], face=[0, 0], do='sit', lift=SEAT_LIFT, **({'talk': True} if talk else {}))
tobin += [st(18.67, at=BY_BLOCK[0], face=BY_BLOCK[1], do='lift'), st(18.678, at=BY_FIRE, face=[0, 0], do='put', carry='wood', speed=1.2), st(18.72, **seat('tobin'))]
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
for name, at in (('by the barrel', BY_BARREL[0]), ('at the well', AT_WELL[0]), ('by the smithy', BY_SMITHY), ('by the block', BY_BLOCK[0]), ('wood, kitchen', [-13.75, -1.23]), ('wood, smithy', [-12.6, 3.6]), ('by the fire', BY_FIRE), *SEATS.items()):
    assert not inside(*at), f'{name}: {at} is inside something solid'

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

open(PATH, 'w', encoding='utf-8').write(json.dumps(d, indent=1, ensure_ascii=False) + '\n')
for g in sorted(guards):
    print(g, ' '.join(f"{s['from']:g}:{s['do']}@{s['at'][0]:g},{s['at'][1]:g}" for s in guards[g]['day']))
for i in ('bram', 'tobin', 'odo', 'mara', 'pip'):
    print(i, ' '.join(f"{s['from']:g}:{s.get('do', 'round' if s.get('round') else 'stand')}" for s in people[i]['day']))
