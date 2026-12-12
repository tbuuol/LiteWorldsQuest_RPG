#!/usr/bin/env python3
"""The user's decisions of 2026-12-12 on the rule files that no other bake writes (re-runnable: it sets values, it does
not scale what it finds): python3 tools/bake/tune.py

  foes.json       raiders come only by night (raid.hours [20, 6]; 'night' is gone); every raider rolls what it holds
                  (raider.holds) and what it wears (raider.wear, combined here from the kit's pieces in dark and earthy
                  dyes); the fighting values are not touched
  skills.json     learn: an action only has a chance to teach, the amount is rolled between min and max, times mult
                  (the global multiplier: tests, skill events)
  creatures.json  the codex' rewards: a tenth of the old game's
  items.json      the tools one needs in the hand to gather (old_hatchet, old_pickaxe, old_sickle: a new player has
                  them); weapons shaped like an axe fell trees too
  gather.json     tool: axe for trees, pick for stone and ore, sickle for plants
"""
import json, os, random, sys

R = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RULES = os.path.join(R, 'content', 'core', 'rules')
kit = json.load(open(os.path.join(R, 'content', 'core', 'people', 'kit', 'kit.json'), encoding='utf-8'))


def load(name):
    return json.load(open(os.path.join(RULES, name), encoding='utf-8'))


def save(name, data, **kw):
    f = os.path.join(RULES, name)
    json.dump(data, open(f, 'w', encoding='utf-8'), ensure_ascii=False, **kw)
    os.chmod(f, 0o644)


def fail(why):
    sys.exit('tune: ' + why)


# ---------------------------------------------------------------- foes.json
foes = load('foes.json')
foes['raid'].pop('night', None)
foes['raid']['hours'] = [20, 6]
STEEL, RUST, DULL = '#8f9aa6', '#9a6b4b', '#6f747a'
BOARD = ['#6a4a30', '#4a3020', '#7a5a3c']
foes['raider']['holds'] = [
    {'main': {'model': 'axe'}, 'off': None},
    {'main': {'model': 'axe', 'look': RUST}, 'off': None},
    {'main': {'model': 'axe', 'look': DULL}, 'off': {'model': 'shield', 'look': BOARD[0]}},
    {'main': {'model': 'sword', 'look': RUST}, 'off': None},
    {'main': {'model': 'sword', 'look': STEEL}, 'off': None},
    {'main': {'model': 'sword', 'look': DULL}, 'off': {'model': 'shield', 'look': BOARD[1]}},
    {'main': {'model': 'mace'}, 'off': None},
    {'main': {'model': 'mace', 'look': RUST}, 'off': None},
    {'main': {'model': 'mace', 'look': DULL}, 'off': {'model': 'shield', 'look': BOARD[2]}},
]
# what a raider wears: one piece for the torso, one for the legs, one for the feet, some with hood and gloves; a robe
# goes over trousers, a skirt only under a shirt (the kit's places); dark and earthy dyes only, never the guards' grey
DYES = ['#3a3a40', '#4a3020', '#6a4a30', '#7a5a3c', '#8a2a22', '#2f5a4a', '#2a3460', '#5a3a6a']
for c in DYES:
    if c not in kit['wearColors']: fail(f'{c} is no dye of the kit')
rnd = random.Random(20261212)
wear, seen = [], set()
while len(wear) < 28:
    torso = rnd.choice(['tunic', 'tunic', 'shirt', 'shirt', 'robe'])
    legs = rnd.choice(['pants', 'woolpants'] if torso != 'shirt' else ['pants', 'woolpants', 'pants', 'woolpants', 'skirt'])
    pieces = [torso, legs, rnd.choice(['boots', 'boots', 'shoes'])]
    if rnd.random() < 0.4: pieces.append('hood')
    if rnd.random() < 0.35: pieces.append('gloves')
    places = [p for k in pieces for p in kit['wearPlaces'][k] if not (k == 'robe' and p == 'over' and legs != 'skirt')]
    if len(places) != len(set(places)): continue
    v = [{'piece': k, 'color': rnd.choice(DYES)} for k in pieces]
    if v[0]['color'] == v[1]['color']: continue          # torso and legs of one dye look like a uniform
    key = json.dumps(v)
    if key in seen: continue
    seen.add(key); wear.append(v)
foes['raider']['wear'] = wear
for v in wear:
    for w in v:
        if w['piece'] not in kit['wear']: fail(f"{w['piece']} is no piece of the kit")
save('foes.json', foes, indent=1)
print('foes: raid', foes['raid'], '; holds', len(foes['raider']['holds']), '(with a shield:', sum(1 for h in foes['raider']['holds'] if h['off']), ')',
      '; wear variants', len(wear), '(hooded', sum(1 for v in wear if any(w['piece'] == 'hood' for w in v)), ', gloves', sum(1 for v in wear if any(w['piece'] == 'gloves' for w in v)),
      ', robe', sum(1 for v in wear if v[0]['piece'] == 'robe'), ', skirt', sum(1 for v in wear if v[1]['piece'] == 'skirt'), ')')

# ---------------------------------------------------------------- skills.json
skills = load('skills.json')
skills['learn'] = {'chance': 0.3, 'min': 0.002, 'max': 0.1, 'mult': 1}
save('skills.json', skills, indent=1)
print('skills: learn', skills['learn'])

# ---------------------------------------------------------------- creatures.json (the old CODEX rewards, a tenth)
OLD_REWARD = [8, 15, 30, 60, 120, 240, 480]
wild = load('creatures.json')
wild['codex']['reward'] = [round(n / 10, 1) for n in OLD_REWARD]
wild['codex']['bonus'] = wild['codex']['reward'][0]
save('creatures.json', wild, indent=1)
print('creatures: codex bonus', wild['codex']['bonus'], 'reward', wild['codex']['reward'])

# ---------------------------------------------------------------- items.json, gather.json: the tools
items = load('items.json')
TOOLS = {
    'old_hatchet': {'name': 'Old Hatchet', 'slot': 'main', 'skill': 'axe', 'model': 'axe', 'tool': 'axe', 'dmg': [3, 6], 'starter': True},
    'old_pickaxe': {'name': 'Old Pickaxe', 'slot': 'main', 'skill': 'mace', 'model': 'pick', 'tool': 'pick', 'dmg': [3, 6], 'starter': True},
    'old_sickle': {'name': 'Old Sickle', 'slot': 'main', 'skill': 'sword', 'model': 'sickle', 'tool': 'sickle', 'dmg': [2, 5], 'starter': True},
}
items.update(TOOLS)
axes = [k for k, v in items.items() if v.get('model') == 'axe']
for k in axes: items[k]['tool'] = 'axe'
save('items.json', items, indent=0, separators=(',', ': '))
gather = load('gather.json')
NEED = {'tree': 'axe', 'herb': 'sickle', 'flax': 'sickle', 'copper': 'pick', 'tin': 'pick', 'iron': 'pick', 'stone': 'pick'}
for k, g in gather['kinds'].items():
    if k not in NEED: fail(f'gather kind {k}: which tool?')
    g['tool'] = NEED[k]
    if not any(v.get('tool') == g['tool'] for v in items.values()): fail(f"no thing is a {g['tool']}")
# one material per kind (the user: every plant, tree, stone and ore gives its own; with skill 0 one kind per profession):
# min = the skill's points from which one can gather the kind, hits = blows until a tree falls, back = seconds until
# it stands again. kinds.tree / kinds.herb / kinds.stone stay the carriers of tool, time, reach, skill and "at".
TREES = [('oak', 'oak_log', 'Oak Log', 0), ('pine', 'pine_log', 'Pine Log', 5), ('swamp', 'swamp_wood', 'Swamp Wood', 15),
         ('dead', 'dead_wood', 'Dead Wood', 30), ('palm', 'palm_wood', 'Palm Wood', 60), ('fey', 'feywood', 'Feywood', 100)]
PLANTS = [('daisy', 'Daisy', 0), ('chamomile', 'Chamomile', 3), ('yarrow', 'Yarrow', 6), ('flax', 'Flax', 10), ('sage', 'Meadow Sage', 15),
          ('poppy', 'Poppy', 20), ('stjohns', "St John's Wort", 30), ('comfrey', 'Comfrey', 40), ('marigold', 'Marsh Marigold', 50),
          ('fern', 'Fern Frond', 60), ('valerian', 'Valerian', 75), ('foxglove', 'Foxglove', 100), ('nightshade', 'Deadly Nightshade', 150),
          ('flyagaric', 'Fly Agaric', 200)]
VEIN_MIN = {'copper': 10, 'tin': 30, 'iron': 60, 'stone': 0}
for _, item, name, _m in TREES: items.setdefault(item, {'name': name, 'material': True})
for item, name, _m in PLANTS: items.setdefault(item, {'name': name, 'material': True})
# (stone_block, the quarry's and the veins' stone, is called "Rough Stone" already: what one breaks off a rock in the
# wild is another thing with another name)
items.setdefault('rough_stone', {'name': 'Fieldstone', 'material': True})
save('items.json', items, indent=0, separators=(',', ': '))
gather['trees'] = {k: {'item': item, 'min': m, 'hits': 3, 'back': 1800} for k, item, _n, m in TREES}
gather['plants'] = {k: {'item': k, 'min': m, 'back': 600} for k, _n, m in PLANTS}
gather['rocks'] = {k: {'item': 'rough_stone', 'min': 0, 'back': 600} for k in ('boulder', 'cliff', 'stone')}
for k, m in VEIN_MIN.items():
    gather['kinds'][k].pop('level', None); gather['kinds'][k]['min'] = m
for part in ('trees', 'plants', 'rocks'):
    for k, g in gather[part].items():
        if g['item'] not in items: fail(f'gather {part} {k}: no item {g["item"]}')
if sorted(gather['trees']) != sorted(json.load(open(os.path.join(RULES, '..', 'flora', 'flora.json')))['trees']['kinds']): fail('gather trees: not the kinds of flora.json')
print('gather: trees', {k: (g['item'], g['min']) for k, g in gather['trees'].items()})
print('gather: plants', {k: g['min'] for k, g in gather['plants'].items()}, '; rocks', sorted(gather['rocks']), '; veins min', VEIN_MIN)
save('gather.json', gather, indent=1)
print('items:', len(items), '; tools', sorted(TOOLS), '; axes that fell trees', axes, '; starters', [k for k, v in items.items() if v.get('starter')])
print('gather: tool', {k: g['tool'] for k, g in gather['kinds'].items()})
