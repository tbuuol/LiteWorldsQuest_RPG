#!/usr/bin/env python3
"""The quests, as data for the house and the client: content/core/rules/quests.json.

Carried over from the old game (tools/bake/old/levels/world.json: its last quest list, e467c82; the rules for taking,
counting and handing in are rpg.js questState/questTake/questTurn/questKill/questMade). Texts, goals and rewards are
the old ones. Only what today's beta can hold is taken: the giver lives in Blockshire, the creatures have an area, the
things can be gathered or made at the forge. What is left out, and why, is printed (and nothing is invented).

Run in the build chroot:  python3 tools/bake/quests.py
"""
import json, os, sys

R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
C = os.path.join(R, 'content', 'core')
POINTS_DIV = 10   # skill points of a reward: a tenth of the old game's (user 2026-12-12: skills rise slowly now)
load = lambda *p: json.load(open(os.path.join(*p), encoding='utf-8'))

old = load(R, 'tools', 'bake', 'old', 'levels', 'world.json')['data']['quests']
place = load(C, 'places', 'blockshire.json')
items = load(C, 'rules', 'items.json')
skills = load(C, 'rules', 'skills.json')
recipes = load(C, 'rules', 'recipes.json')['recipes']
creatures = load(C, 'rules', 'creatures.json')
gather = load(C, 'rules', 'gather.json')['kinds']

villagers = {n['id'] for n in place.get('npcs', [])} | ({place['priest']['id']} if place.get('priest') else set())
with_area = {a['kind'] for a in creatures.get('areas', [])}
forge_makes = {r['makes'] for r in recipes.values() if r['station'] == 'forge'}
# where a material comes from in the beta: gathered, a creature's or a raider's loot, or made at the forge
foes = load(C, 'rules', 'foes.json')
sources = set()
for g in gather.values():
    sources |= {y[0] for y in g['yields']}
for k, c in creatures['kinds'].items():
    if k in with_area:
        sources |= {l[0] for l in c['loot']}
sources |= {l[0] for l in foes['raider']['loot']} | forge_makes

WAIT = 'It is not done yet.'   # (the old game's word when handing in too early; it had no line of the giver's for it)

def fail(msg):
    sys.exit('quests: ' + msg)

out, left = {}, []
for q in old:
    need, rw = q.get('need', {}), q.get('reward', {})
    why = []
    if q['npc'] not in villagers:
        why.append(f"its giver {q.get('giver', q['npc'])} does not live in Blockshire")
    for sp in need.get('kill', {}):
        if sp != 'raider' and sp not in with_area:
            why.append(f"{sp}: no such creature with an area in the beta")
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
            why.append(f"reward {i} is a rune (runes come with G7)")
    for b in rw.get('bp', []):
        if b not in recipes:
            why.append(f"reward blueprint {b}: no such recipe")
    if why:
        left.append((q['id'], q.get('giver', q['npc']), '; '.join(why)))
        continue
    goals = [{'type': 'kill', 'what': sp, 'n': n} for sp, n in need.get('kill', {}).items()]
    goals += [{'type': 'have', 'item': m, 'n': n, 'take': True} for m, n in need.get('bring', {}).items()]
    if mk:
        goals.append({'type': 'make', 'item': mk, 'n': 1})
    e = {'name': q['title'], 'giver': q['npc'], 'after': [q['after']] if q.get('after') else [],
         'offer': q['offer'], 'wait': WAIT, 'done': q['done'], 'goals': goals,
         'reward': {'things': list(rw.get('items', [])), 'mat': [[m, n] for m, n in rw.get('mats', {}).items()],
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
        if g['type'] == 'kill' and g['what'] != 'raider' and g['what'] not in with_area:
            fail(f'{qid}: {g["what"]} has no area')
        if g['type'] == 'kill' and g['what'] != 'raider' and g['what'] not in creatures['kinds']:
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
