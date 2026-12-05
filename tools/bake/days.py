"""Writes the days of Blockshire's people into content/core/places/blockshire.json (their "day", see
server/src/places.rs): who works where, who sleeps in which bed, the watch at the three gates and its changes, the
boy's two rounds with the food basket. Run after places.py (it reads the beds from the baked layouts):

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
work = {i: next({k: v for k, v in s.items() if k != 'from'} for s in people[i]['day'] if s.get('do') != 'sleep') for i in ('bram', 'tobin', 'odo')}
cook = next({k: v for k, v in s.items() if k != 'from'} for s in people['mara']['day'] if s.get('do') == 'cook')
ring = next(s['round'] for s in people['pip']['day'] if s.get('round'))

people['bram']['day'] = [st(0, **bed('elder', 0)), st(6.5, **work['bram']), st(21.5, **bed('elder', 0))]
people['tobin']['day'] = [st(0, **bed('woodcutter')), st(6.0, **work['tobin']), st(20.5, **bed('woodcutter'))]
people['odo']['day'] = [st(0, **bed('guest')), st(6.2, **work['odo']), st(20.8, **bed('guest'))]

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
people['mara']['day'], people['pip']['day'] = mara, pip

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
for i in ('mara', 'pip'):
    print(i, ' '.join(f"{s['from']:g}:{s.get('do', 'round' if s.get('round') else 'stand')}" for s in people[i]['day']))
