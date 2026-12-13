#!/usr/bin/env python3
"""The quests, as data for the house and the client: content/core/rules/quests.json.

Carried over from the old game (tools/bake/old/levels/world.json: its last quest list, e467c82; the rules for taking,
counting and handing in are rpg.js questState/questTake/questTurn/questKill/questMade). Texts, goals and rewards are
the old ones, but for what the tables below say (a direction that is no longer true, a reward that can no longer be
got). Only what today's beta can hold is taken: the giver lives in one of the places (content/core/places, and the
villagers the place bake announces in /tmp/r2-villagers.json while it is at work), the creatures have an area or are
foes of foes.json, the things can be gathered, looted or made at the forge. What is left out, and why, is printed (and
nothing is invented).

Run in the build chroot:  python3 tools/bake/quests.py
"""
import json, os, sys

R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
C = os.path.join(R, 'content', 'core')
POINTS_DIV = 10   # skill points of a reward: a tenth of the old game's (user 2026-12-12: skills rise slowly now)
load = lambda *p: json.load(open(os.path.join(*p), encoding='utf-8'))

old = load(R, 'tools', 'bake', 'old', 'levels', 'world.json')['data']['quests']
def places():
    idx = os.path.join(C, 'places', 'index.json')
    ids = load(idx)['places'] if os.path.exists(idx) else ['blockshire']
    return [load(C, 'places', i + '.json') for i in ids]
items = load(C, 'rules', 'items.json')
skills = load(C, 'rules', 'skills.json')
recipes = load(C, 'rules', 'recipes.json')['recipes']
creatures = load(C, 'rules', 'creatures.json')
gather_all = load(C, 'rules', 'gather.json')
gather = gather_all['kinds']

# ---- the tables --------------------------------------------------------------------------------------------------
# an old step kind -> the goal as the house reads it (server/src/quests.rs: Goal). THE one place to change a shape.
STEP = {
    'kill':  lambda what, n: {'type': 'kill', 'what': what, 'n': n},              # old need.kill {creature: n}
    'bring': lambda item, n: {'type': 'have', 'item': item, 'n': n, 'take': True},   # old need.bring {thing: n}
    'make':  lambda item: {'type': 'make', 'item': item, 'n': 1},                 # old need.make thing
    # not used by any old quest; the shapes the house has or is to get:
    'gather': lambda kind, n: {'type': 'gather', 'kind': kind, 'n': n},
    'talk':  lambda to: {'type': 'talk', 'to': to},
    'reach': lambda zone: {'do': 'reach', 'zone': zone},                          # provisional (no such goal in the house yet)
}
# an old creature -> what it is in the beta
KILL = {'raider_chief': 'raider_captain', 'captain': 'pirate_captain'}
# texts whose direction is no longer true in the beta's land: (quest, 'offer' | 'done') -> (old words, new words);
# checked below against where things really lie (north is -z, east is +x)
TEXT = {
    ('forge', 'offer'): ('the forge east of the square', 'the forge west of the square'),
    ('wolves', 'offer'): ('in the Greenwood north of the village', 'in the Greenwood north-west of the village'),
    ('spiders', 'offer'): ('West of the village, deep in the Greenwood', 'South-east of the village, deep in the Greenwood'),
    ('gw_camp', 'offer'): ('their camp south of Blockshire', 'their camp south-west of Blockshire'),
    ('gw_chief', 'offer'): ('Their chief is Grimwald.', 'Their captain is Grimwald.'),
    ('gw_brood', 'offer'): ('past the chasm', 'past the long gallery'),      # the beta's cave has no chasm: her hall lies beyond the gallery
}
# a reward's material that can no longer be got -> what is given instead (user 2026-12-12: wild herbs are no longer
# gathered, every plant gives its own; the spiders' quest gives comfrey)
MAT = {('spiders', 'wild_herb'): 'comfrey', ('gw_spiders', 'wild_herb'): 'comfrey'}
# what a text's direction must agree with: (quest, 'offer') -> (from: villager or [x, z], to: [x, z], the word)

where = {}                       # villager -> [x, z] by day
for place in places():
    for n in place.get('npcs', []) + ([place['priest']] if place.get('priest') else []):
        where[n['id']] = n.get('pos')
announced = '/tmp/r2-villagers.json'   # (the place bake's list while the places are being built; in the chroot)
if os.path.exists(announced):
    for n in json.load(open(announced)):
        where.setdefault(n['id'], n['at'])
villagers = set(where)
with_area = {a['kind'] for a in creatures.get('areas', [])}
forge_makes = {r['makes'] for r in recipes.values() if r['station'] == 'forge'}
# where a material comes from in the beta: gathered, a creature's or a raider's loot, or made at the forge
foes = load(C, 'rules', 'foes.json')
sources = set()
for g in gather.values():
    sources |= {y[0] for y in g['yields']}
for block in ('trees', 'plants', 'rocks'):
    sources |= {t['item'] for t in gather_all.get(block, {}).values()}
for k, c in creatures['kinds'].items():
    if k in with_area:
        sources |= {l[0] for l in c['loot']}
sources |= {l[0] for l in foes['raider']['loot']} | forge_makes
for k in foes.get('kinds', {}).values():
    sources |= {l[0] for l in k.get('loot', [])}
# a foe one can meet: the raiders of the raids, and every kind that stands at some place (a place's "foes"); a kind
# that only has rules is no goal (the drowned and the sirens stand at Mermaid Cove since world plan round 5; the cave
# spiders and the Broodmother are creatures with areas in the spider cave)
stationed = {f['kind'] for place in places() for f in place.get('foes', [])}
foe_kinds = {'raider'} | (set(foes.get('kinds', {})) & stationed)

WAIT = 'It is not done yet.'   # (the old game's word when handing in too early; it had no line of the giver's for it)

def fail(msg):
    sys.exit('quests: ' + msg)

out, left = {}, []
for q in old:
    need, rw = q.get('need', {}), q.get('reward', {})
    why = []
    if q['npc'] not in villagers:
        why.append(f"its giver {q.get('giver', q['npc'])} lives in no place of the beta yet")
    for sp in need.get('kill', {}):
        if KILL.get(sp, sp) not in foe_kinds and sp not in with_area:
            why.append(f"{sp}: no such creature with an area in the beta" if KILL.get(sp, sp) not in foes.get('kinds', {}) else f"{sp}: the kind has rules, but stands at no place yet")
    for m in need.get('bring', {}):
        if m not in items:
            why.append(f"{m}: no such thing")
        elif m not in sources:
            why.append(f"{m} cannot be got in the beta")
    mk = need.get('make')
    if mk and mk not in forge_makes:
        why.append(f"{mk} is not made at the forge")
    for i in rw.get('items', []):
        if i not in items:
            why.append(f"reward {i}: no such thing")
        elif items[i].get('rune'):
            why.append(f"reward {i} is a rune (runes come only from bosses: user 2026-12-12)")
    for b in rw.get('bp', []):
        if b not in recipes:
            why.append(f"reward blueprint {b}: no such recipe")
    if why:
        left.append((q['id'], q.get('giver', q['npc']), '; '.join(why)))
        continue
    goals = [STEP['kill'](KILL.get(sp, sp), n) for sp, n in need.get('kill', {}).items()]
    goals += [STEP['bring'](m, n) for m, n in need.get('bring', {}).items()]
    if mk:
        goals.append(STEP['make'](mk))
    said = {}
    for part in ('offer', 'done'):
        said[part] = q[part]
        if (q['id'], part) in TEXT:
            a, b = TEXT[(q['id'], part)]
            if a not in q[part]:
                fail(f"{q['id']}: its {part} no longer has the words {a!r}")
            said[part] = q[part].replace(a, b)
    for (qq, m), to in MAT.items():
        if qq == q['id'] and m not in rw.get('mats', {}):
            fail(f'{qq}: its reward has no {m}')
    e = {'name': q['title'], 'giver': q['npc'], 'after': [q['after']] if q.get('after') else [],
         'offer': said['offer'], 'wait': WAIT, 'done': said['done'], 'goals': goals,
         'reward': {'things': list(rw.get('items', [])), 'mat': [[MAT.get((q['id'], m), m), n] for m, n in rw.get('mats', {}).items()],
                    'bp': [[b, 0] for b in rw.get('bp', [])],   # (old giveBp: a blueprint starts at QR 0)
                    'points': [[k, round(n / POINTS_DIV, 1)] for k, n in rw.get('sk', {}).items()]}}
    out[q['id']] = e

# a quest that waited for one left out is open from the start (said aloud: the chain's link is gone, not the quest)
freed = []
for qid, e in out.items():
    gone = [a for a in e['after'] if a not in out]
    if gone:
        freed.append((qid, gone))
        e['after'] = [a for a in e['after'] if a in out]

# checks: everything named exists, the chain has no loop
skill_ids = set(skills['skills']) | set(skills['attrs'])
for qid, e in out.items():
    if e['giver'] not in villagers:
        fail(f'{qid}: unknown villager {e["giver"]}')
    for g in e['goals']:
        if g['type'] == 'kill' and g['what'] not in foe_kinds and g['what'] not in with_area:
            fail(f'{qid}: {g["what"]} has no area')
        if g['type'] == 'kill' and g['what'] not in foe_kinds and g['what'] not in creatures['kinds']:
            fail(f'{qid}: unknown creature {g["what"]}')
        if g['type'] == 'have' and g['item'] not in items:
            fail(f'{qid}: unknown thing {g["item"]}')
        if g['type'] == 'make' and g['item'] not in forge_makes:
            fail(f'{qid}: no forge recipe makes {g["item"]}')
        if g['type'] == 'gather' and g['kind'] not in gather:
            fail(f'{qid}: unknown gather kind {g["kind"]}')
        if g['type'] == 'talk' and g['to'] not in villagers:
            fail(f'{qid}: unknown villager {g["to"]}')
    for i in e['reward']['things'] + [m for m, _ in e['reward']['mat']]:
        if i not in items:
            fail(f'{qid}: unknown reward {i}')
        if items[i].get('rune'):
            fail(f'{qid}: its reward {i} is a rune')
    for m, _ in e['reward']['mat']:
        if m not in sources:
            print(f'  NOTE {qid}: its reward {m} can be got nowhere else in the beta')
    for b, _ in e['reward']['bp']:
        if b not in recipes:
            fail(f'{qid}: unknown recipe {b}')
    for k, _ in e['reward']['points']:
        if k not in skill_ids:
            fail(f'{qid}: unknown skill {k}')
    for a in e['after']:
        if a not in out:
            fail(f'{qid}: after {a}, which is no quest')
def depth(qid, seen=()):
    if qid in seen:
        fail(f'the chain loops at {qid}')
    return 1 + max([depth(a, seen + (qid,)) for a in out[qid]['after']], default=0)
for qid in out:
    depth(qid)

# the directions the texts name, against where things lie (north -z, east +x): the word must be the bearing's
import math
def bearing(a, b):
    ang = math.degrees(math.atan2(b[0] - a[0], -(b[1] - a[1]))) % 360      # 0 north, 90 east
    return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][int((ang + 22.5) // 45) % 8]
areas = {}
for a in creatures.get('areas', []):
    areas.setdefault(a['kind'], []).append(a.get('at') or a.get('c') or a)
def nearest(kind, frm):
    pts = [p if isinstance(p, list) else p.get('at') for p in areas[kind]]
    return min(pts, key=lambda p: math.hypot(p[0] - frm[0], p[1] - frm[1]))
camp = next((p for p in places() if p.get('id') == 'raidercamp'), None)
camp_at = [(camp['fence']['rect'][0] + camp['fence']['rect'][2]) / 2, (camp['fence']['rect'][1] + camp['fence']['rect'][3]) / 2] if camp else None
smithy = next((p for p in places() if p.get('id') == 'blockshire'), {})
DIRS = [   # (quest, the words the text must hold, from, to)
    ('wolves', 'north-west of the village', [0, 0], nearest('wolf', [0, 0]) if 'wolf' in areas else None),
    ('spiders', 'South-east of the village', [0, 0], nearest('spider', [0, 0]) if 'spider' in areas else None),
    ('gw_camp', 'south-west of Blockshire', [0, 0], camp_at),
    ('forge', 'west of the square', [0, 0], where.get('odo')),
]
for qid, words, frm, to in DIRS:
    if qid not in out or to is None:
        continue
    b = bearing(frm, to)
    print(f"  direction {qid}: {to} lies {b} of {frm} ({math.hypot(to[0] - frm[0], to[1] - frm[1]):.0f} m); the text says {words!r}")
    if words.lower().split(' of ')[0] != b or words not in out[qid]['offer']:
        fail(f'{qid}: the text says {words!r}, but it lies {b}')

# World plan round 5: the spider cave and the cove. Old Hennick's "in the west" is the cave's mouth from where he stands,
# the Broodmother's hall lies beyond a gallery, Old Finn's drowned lie west of the black ship
def middle(kind):
    pts = [f['at'] for place in places() for f in place.get('foes', []) if f['kind'] == kind]
    return [sum(q[0] for q in pts) / len(pts), sum(q[1] for q in pts) / len(pts)] if pts else None
cave = next((p for p in places() if p.get('id') == 'spidercave'), None)
# the dock: where one wakes on it (content/core/world/zones.json, the revive whose text names it)
_z = os.path.join(C, 'world', 'zones.json')
dock = next((r['at'] for r in (load(_z).get('revives', []) if os.path.exists(_z) else []) if 'dock' in r.get('text', '')), None)
SAID = [   # (quest, the words, the bearing they claim, from, to)
    ('gw_spiders', 'in the west', 'west', where.get('hennick'), cave['cave']['mouth']['at'] if cave else None),
    ('drowned', "west of the black ship's dock", 'west', dock, middle('drowned')),
]
for qid, words, want, frm, to in SAID:
    if qid not in out:
        continue
    if frm is None or to is None:
        fail(f'{qid}: its text names a direction ({words!r}), but one end of it is in no place')
    b = bearing(frm, to)
    print(f"  direction {qid}: {[round(q, 1) for q in to]} lies {b} of {[round(q, 1) for q in frm]} ({math.hypot(to[0] - frm[0], to[1] - frm[1]):.0f} m); the text says {words!r}")
    if b != want or words not in out[qid]['offer']:
        fail(f'{qid}: the text says {words!r}, but it lies {b}')
if 'gw_brood' in out:
    rooms = {q['id'] for q in cave['cave']['rooms']} if cave else set()
    if 'gallery' not in rooms or 'long gallery' not in out['gw_brood']['offer']:
        fail('gw_brood: its text names the long gallery, the cave has none')

about = ('The quests (tools/bake/quests.py, from the old game). A quest is offered by its giver once every quest in '
         '"after" is done; taken, its goals count (kill: creatures or raiders felled by the player from then on; have: '
         'things or materials owned at the moment of handing in, taken away if "take"; make: made by the player from '
         'then on; gather; talk); with every goal met it is handed in to the giver ("turnin" if another), who gives the '
         'reward: things into the bag, materials, blueprints as [recipe, QR], skill points (a tenth of the old game\'s, user 2026-12-12: skills rise slowly now; added as '
         'they are, not through learning). "offer" is said when offering, "wait" while it is open, "done" on handing in.')
f = os.path.join(C, 'rules', 'quests.json')
json.dump({'about': about, 'quests': out}, open(f, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
os.chmod(f, 0o644)

print(f'quests: {len(out)} written, {len(left)} left out')
for qid, e in out.items():
    print(f"  {qid:8} {e['giver']:6} after {e['after']} goals {[(g['type'], g.get('what') or g.get('item'), g['n']) for g in e['goals']]} reward {e['reward']}")
for qid, gone in freed:
    print(f'  OPEN FROM THE START: {qid} (it waited for {gone}, left out)')
for qid, giver, why in left:
    print(f'  left out: {qid} ({giver}): {why}')

# what a new player can make at the forge with the quests' blueprints and the recipes everybody knows
bps = {b for e in out.values() for b, _ in e['reward']['bp']}
have = set(sources) - forge_makes | {m for e in out.values() for m, _ in e['reward']['mat']}
can, grew = set(), True
while grew:
    grew = False
    for rid, r in recipes.items():
        if rid in can or r['station'] != 'forge' or not (r.get('known') or rid in bps):
            continue
        if all(n[0] in have for n in r['needs']):
            can.add(rid); have.add(r['makes']); grew = True
print('makeable at the forge by a new player:', sorted(can))
for rid, r in recipes.items():
    if r['station'] == 'forge' and r.get('known') and rid not in can:
        miss = [n[0] for n in r['needs'] if n[0] not in have]
        print(f"  known but out of reach: {rid} (missing {miss}; " + ', '.join(
            f"{m}: {[ (k, x['station'], 'known' if x.get('known') else 'needs bp') for k, x in recipes.items() if x['makes'] == m] or 'no recipe'}" for m in miss) + ')')
