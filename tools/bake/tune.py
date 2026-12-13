#!/usr/bin/env python3
"""The user's decisions of 2026-12-12 on the rule files that no other bake writes (re-runnable: it sets values, it does
not scale what it finds): python3 tools/bake/tune.py

  foes.json       raiders come only by night (raid.hours [20, 6]; 'night' is gone); every raider rolls what it holds
                  (raider.holds) and what it wears (raider.wear, combined here from the kit's pieces in dark and earthy
                  dyes); the fighting values are not touched
  skills.json     learn: an action only has a chance to teach, the amount is rolled between min and max, times mult
                  (the global multiplier: tests, skill events)
  creatures.json  the codex' rewards: a tenth of the old game's; the kinds of the wider world (world plan round 3:
                  boar, crab, goblins, the broodmother from the old game's values; troll, unicorn, harpy, naga with
                  values set here, the old game had none) and where they live; all of them stand-in models
  foes.json       (round 3) the pirates of the black ship, their captain (a boss: runes), the drowned and the sirens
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
# The kinds of foe that stand at a place (a place's "foes": [{id, kind, at, leash, back}]): each has the raider's
# fields. The camp's raiders are raiders. The captain is the first boss (user 2026-12-12: runes come only from bosses):
# about four times a raider's health, 1.6 times its blows, and he may leave a rune ("runes": [[rune item, chance]]).
# (A raider has no "scale" field, so the captain has none either: his body is a raider's.)
runes = load('runes.json')['runes']
raider = foes['raider']
captain = {k: v for k, v in raider.items() if k not in ('holds', 'wear', 'hold')}
captain.update({
    'name': 'Grimwald the Raider Captain', 'boss': True,   # (the old game's name; the watchtower's quest names him)
    'hp': raider['hp'] * 4, 'dmg': [round(raider['dmg'][0] * 1.6), round(raider['dmg'][1] * 1.6)],
    'def': raider['def'] + 2, 'level': raider['level'] + 3, 'skill': 'axe',
    'hold': {'main': {'model': 'axe', 'look': STEEL}, 'off': {'model': 'shield', 'look': '#3a2a20'}},
    'holds': [{'main': {'model': 'axe', 'look': STEEL}, 'off': {'model': 'shield', 'look': '#3a2a20'}}],
    'wear': [[{'piece': 'tunic', 'color': '#3a3a40'}, {'piece': 'pants', 'color': '#4a3020'}, {'piece': 'boots', 'color': '#3a3a40'},
              {'piece': 'hood', 'color': '#8a2a22'}, {'piece': 'gloves', 'color': '#4a3020'}]],
    'loot': [['scrap_iron', 1.0], ['leather_scrap', 0.6], ['torn_cloth', 0.6]],
    'runes': [['rune_heavy', 0.5], ['rune_battlecry', 0.25]],
})
for v in captain['wear']:
    for w in v:
        if w['piece'] not in kit['wear'] or w['color'] not in kit['wearColors']: fail(f"the captain's {w} is not of the kit")
    places = [p for w in v for p in kit['wearPlaces'][w['piece']]]
    if len(places) != len(set(places)): fail("the captain's clothes share a place")
for r, ch in captain['runes']:
    if r not in runes or not 0 < ch <= 1: fail(f'the captain: {r} is no rune')
for m, _ in captain['loot']:
    if m not in load('items.json'): fail(f'the captain: no thing {m}')
foes['kinds'] = {'raider_captain': captain, 'camp_raider': {**raider, 'name': 'Raider'}}

# The black ship's crew and the dead of the strand (world plan round 3; the old game's values for health, blows, level
# and loot: levels/pirateship.json and beach.json "wild"). They are people of the kit like the raiders. A pirate's
# clothes: shirt, trousers, boots or shoes or bare feet, plain dyes (the kit has no headscarf, no striped cloth and no
# sleeveless piece: so no bare arms). The captain is a boss: about five times a deckhand's health (user's brief; the old
# game gave him 900), and he may leave two runes the raider captain does not (runes come only from bosses).
base = {k: v for k, v in raider.items() if k not in ('holds', 'wear', 'hold')}
SLOW = raider['speed'] / 3.0          # the old game's raider went 3.0; the others keep their pace beside it
BRIGHT = '#c8ced6'
rnd = random.Random(20261213)
SHIRT = ['#e8e2d0', '#b8a888', '#8a2a22', '#3a5a8a', '#2a3460', '#b8642a']
BREECH = ['#3a3a40', '#4a3020', '#2a3460', '#6f747a', '#6a4a30']
sailor, seen = [], set()
while len(sailor) < 14:
    v = [{'piece': 'shirt', 'color': rnd.choice(SHIRT)}, {'piece': rnd.choice(['pants', 'pants', 'woolpants']), 'color': rnd.choice(BREECH)}]
    feet = rnd.choice(['boots', 'shoes', 'shoes', None])
    if feet: v.append({'piece': feet, 'color': rnd.choice(['#4a3020', '#3a3a40'])})
    if v[0]['color'] == v[1]['color'] or json.dumps(v) in seen: continue
    seen.add(json.dumps(v)); sailor.append(v)
def people(name, old_hp, old_dmg, old_lvl, old_speed, skill, holds, wear, loot, **more):
    k = dict(base)
    k.update({'name': name, 'hp': old_hp, 'dmg': [old_dmg, old_dmg + 2], 'level': old_lvl, 'speed': round(old_speed * SLOW, 2), 'skill': skill,
              'hold': holds[0], 'holds': holds, 'wear': wear, 'loot': loot})
    k.update(more)
    return k
foes['kinds']['pirate'] = people('Pirate', 130, 12, 11, 3.2, 'sword',
    [{'main': {'model': 'sword', 'look': BRIGHT}, 'off': None}, {'main': {'model': 'sword', 'look': STEEL}, 'off': None},
     {'main': {'model': 'sword', 'look': RUST}, 'off': None}, {'main': {'model': 'axe', 'look': STEEL}, 'off': None},
     {'main': {'model': 'axe', 'look': DULL}, 'off': None}, {'main': {'model': 'sword', 'look': DULL}, 'off': {'model': 'shield', 'look': BOARD[1]}}],
    sailor, [['torn_cloth', 0.3], ['sea_salt', 0.3], ['pearl', 0.05], ['tricorn_hat', 0.03], ['boarding_axe', 0.02]], aggro=8)
foes['kinds']['pirate_bosun'] = people('Pirate Bosun', 170, 14, 12, 3.0, 'axe',
    [{'main': {'model': 'axe', 'look': '#9aa4ae'}, 'off': None}],
    [[{'piece': 'shirt', 'color': '#2a3460'}, {'piece': 'pants', 'color': '#3a3a40'}, {'piece': 'boots', 'color': '#4a3020'}, {'piece': 'gloves', 'color': '#4a3020'}]],
    [['sea_salt', 0.4], ['pearl', 0.08], ['boarding_axe', 0.05], ['tricorn_hat', 0.05]], aggro=8, **{'def': 2})
foes['kinds']['pirate_captain'] = people('Captain Blackgill', foes['kinds']['pirate']['hp'] * 5, 22, 14, 3.0, 'sword',
    [{'main': {'model': 'sword', 'look': '#e8eef4'}, 'off': None}],
    [[{'piece': 'tunic', 'color': '#2a3460'}, {'piece': 'pants', 'color': '#3a3a40'}, {'piece': 'boots', 'color': '#3a3a40'}, {'piece': 'gloves', 'color': '#4a3020'}]],
    [['pirate_cutlass', 0.45], ['tricorn_hat', 0.4], ['captains_coat', 0.25], ['pearl', 1.0]], aggro=9, boss=True,
    runes=[['rune_crush', 0.5], ['rune_whirlwind', 0.25]], **{'def': 3})
# stand-ins: people of the kit where the old game had its own shapes (a drowned sailor: pale, in rags; a siren: a
# woman of the shallows). "skin" and "body" say what they should look like; the house gives every foe a rolled figure
# and does not read them yet.
foes['kinds']['drowned'] = people('Drowned Sailor', 100, 10, 9, 2.2, 'sword',
    [{'main': {'model': 'sword', 'look': '#7a6a5a'}, 'off': None}],
    [[{'piece': 'shirt', 'color': '#6f747a'}, {'piece': 'pants', 'color': '#3a3a40'}], [{'piece': 'shirt', 'color': '#3a3a40'}, {'piece': 'woolpants', 'color': '#6f747a'}],
     [{'piece': 'shirt', 'color': '#2f5a4a'}, {'piece': 'pants', 'color': '#3a3a40'}]],
    [['torn_cloth', 0.4], ['scrap_iron', 0.3], ['sea_salt', 0.3], ['pearl', 0.04]], aggro=7, placeholder=True, skin='#8fa8a0')
foes['kinds']['siren'] = people('Siren', 110, 12, 10, 3.0, 'unarmed',
    [{'main': None, 'off': None}],
    [[{'piece': 'shirt', 'color': '#2f5a4a'}, {'piece': 'skirt', 'color': '#3a5a8a'}], [{'piece': 'shirt', 'color': '#3a5a8a'}, {'piece': 'skirt', 'color': '#2f5a4a'}]],
    [['siren_scale', 0.5], ['coral', 0.35], ['pearl', 0.08]], aggro=8, placeholder=True, body='f')
_items = load('items.json')
for kid, k in foes['kinds'].items():
    for v in k['wear']:
        for w in v:
            if w['piece'] not in kit['wear'] or w['color'] not in kit['wearColors']: fail(f"{kid}: {w} is not of the kit")
        places = [p for w in v for p in kit['wearPlaces'][w['piece']] if not (w['piece'] == 'robe' and p == 'over')]
        if len(places) != len(set(places)): fail(f"{kid}: its clothes share a place: {v}")
    for m, ch in k['loot']:
        if m not in _items or not 0 < ch <= 1: fail(f'{kid}: no thing {m}')
    for r, ch in k.get('runes', []):
        if r not in runes or not 0 < ch <= 1: fail(f'{kid}: {r} is no rune')
        if kid != 'raider_captain' and r in [x for x, _ in captain['runes']]: fail(f'{kid}: {r} is the raider captain\'s rune')
    if k['skill'] not in load('skills.json')['skills']: fail(f"{kid}: no skill {k['skill']}")
save('foes.json', foes, indent=1)
print('foes: kinds', {k: (v['hp'], v['dmg'], v.get('boss', False), v.get('runes')) for k, v in foes['kinds'].items()})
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
# The kinds of the wider world (world plan round 3). From the old game's "wild" (levels/world.json: hp, dmg, lvl, speed
# = its pace after someone, sight = aggro, def, loot, codex) where it had the kind; a blow rolls dmg..dmg+2 and the
# wandering pace is 0.35 of the run, as wolf and spider were taken over. The old game had NO troll, unicorn, harpy or
# naga (their lands were only named): their values are set here ("invented": true) until the user gives them.
# Every model is a stand-in ("placeholder": true; tools/bake/creatures.py): the boar is a bull, the troll an orc, the
# naga a snake, the harpy a flying demon, the unicorn a horse with a horn, the crab is made of simple shapes, the
# goblin a comic goblin, the broodmother the forest spider at 2.5 times its size.
def beast(name, model, hp, dmg, run, level, aggro, loot, codex, **more):
    k = {'name': name, 'model': model, 'hp': hp, 'def': 0, 'dmg': [dmg, dmg + 2], 'hit': 1.0, 'evade': 0.0, 'speed': round(run * 0.35, 2), 'run': run,
         'swing': 1.6, 'reach': 1.5, 'level': level, 'aggro': aggro, 'leash': 20, 'respawn': 25, 'loot': loot, 'codex': codex, 'placeholder': True}
    k.update(more)
    return k
K = wild['kinds']
K['boar']['placeholder'] = True
K['crab'] = beast('Shore Crab', 'crab', 60, 6, 2.4, 5, 0, [['crab_shell', 0.6], ['sea_salt', 0.25], ['pearl', 0.03]], ['toughness', 'evade', 'sta'],
                  water=True, reach=1.0, respawn=30, **{'def': 2})
K['goblin'] = beast('Goblin Scout', 'goblin', 82, 8, 3.4, 7, 7, [['torn_cloth', 0.35], ['scrap_iron', 0.3]], ['melee', 'evade'], reach=1.3, respawn=40)
K['goblin_brute'] = beast('Goblin Warrior', 'goblin', 108, 10, 3.0, 8, 7, [['torn_cloth', 0.3], ['scrap_iron', 0.4]], ['melee', 'toughness'], reach=1.3, respawn=20)
K['broodmother'] = beast('The Broodmother', 'broodmother', 1800, 24, 2.6, 16, 11,
                         [['broodfang', 0.3], ['silkweave_mantle', 0.3], ['venom_ring', 0.3], ['carapace_shield', 0.2], ['brood_carapace', 1.0], ['spider_silk', 1.0], ['venom_sac', 1.0]],
                         ['evade', 'toughness', 'str'], reach=3.2, swing=1.8, respawn=600, leash=28, boss=True, back=1800,
                         runes=[['rune_webshot', 0.5], ['rune_venom', 0.25]], **{'def': 3})
# World plan round 5: THE BOSSES. Runes come only from bosses (user 2026-12-12), so each of the ten runes of runes.json
# falls from at least one: the raider captain (heavy, battlecry) and the pirate captain (crush, whirlwind) are foes
# (foes.json, below); the other six fall from the creatures' bosses here, [rune, chance] with 0.5 and 0.25. A boss
# stands alone in one area and is back after "back" seconds (1800). The Broodmother is the old game's (its values, not
# scaled; her old runes were web shot, venom and salve). The old game had NO goblin chief, troll, harpy or naga boss:
# their names and values are set here ("invented": true) until the user gives them; each is its kind's stand-in model
# made bigger (tools/bake/creatures.py). The cave spider is the old game's (the forest spider's model).
K['cave_spider'] = beast('Cave Spider', 'spider', 95, 11, 3.3, 8, 8, [['spider_silk', 0.6], ['venom_sac', 0.25]], ['evade', 'toughness', 'herbalism'],
                         respawn=60, placeholder=False, **{'def': 1})
del K['cave_spider']['placeholder']
K['goblin_chief'] = beast('Grukk the Goblin Chief', 'goblin_chief', 480, 16, 3.0, 11, 8, [['scrap_iron', 1.0], ['torn_cloth', 0.6], ['pearl', 0.2]],
                          ['melee', 'toughness', 'str'], reach=1.7, respawn=600, leash=24, boss=True, back=1800, invented=True,
                          runes=[['rune_cleave', 0.5], ['rune_taunt', 0.25]], **{'def': 2})
K['troll_elder'] = beast('Stonejaw the Troll Elder', 'troll_elder', 1100, 26, 2.6, 15, 9, [['leather_scrap', 1.0], ['scrap_iron', 0.6], ['pearl', 0.3]],
                         ['toughness', 'str', 'melee'], reach=3.4, swing=2.4, respawn=600, leash=26, boss=True, back=1800, invented=True,
                         runes=[['rune_bash', 0.5], ['rune_cleave', 0.25]], **{'def': 4})
K['harpy_matriarch'] = beast('Shrike the Harpy Matriarch', 'harpy_matriarch', 700, 20, 4.0, 14, 10, [['torn_cloth', 0.6], ['pearl', 0.3]],
                             ['evade', 'dex', 'anatomy'], reach=2.4, evade=0.1, respawn=600, leash=26, boss=True, back=1800, fly=True, invented=True,
                             runes=[['rune_taunt', 0.5], ['rune_salve', 0.25]], **{'def': 1})
K['naga_queen'] = beast('Ssythra the Naga Queen', 'naga_queen', 1300, 24, 3.0, 16, 9, [['venom_sac', 1.0], ['siren_scale', 0.6], ['pearl', 0.4]],
                        ['toughness', 'herbalism', 'evade'], reach=3.0, swing=1.8, respawn=600, leash=26, boss=True, back=1800, water=True, invented=True,
                        runes=[['rune_venom', 0.5], ['rune_salve', 0.25]], **{'def': 3})
K['troll'] = beast('Cliff Troll', 'troll', 260, 18, 2.6, 13, 8, [['leather_scrap', 0.5], ['scrap_iron', 0.3], ['pearl', 0.05]], ['toughness', 'str', 'melee'],
                   reach=2.6, swing=2.2, respawn=90, invented=True, **{'def': 3})
K['unicorn'] = beast('Unicorn', 'unicorn', 140, 10, 4.2, 9, 0, [], ['dex', 'evade', 'int'], reach=1.9, respawn=120, invented=True)
K['harpy'] = beast('Harpy', 'harpy', 120, 12, 4.0, 12, 9, [['torn_cloth', 0.3], ['pearl', 0.04]], ['evade', 'dex', 'anatomy'],
                   reach=1.8, evade=0.1, respawn=60, fly=True, invented=True)
K['naga'] = beast('Naga', 'naga', 200, 15, 3.0, 14, 7, [['venom_sac', 0.4], ['siren_scale', 0.2]], ['toughness', 'herbalism', 'evade'],
                  reach=2.2, respawn=90, water=True, invented=True, **{'def': 2})
_things = load('items.json'); _sk = load('skills.json'); _known = set(_sk['skills']) | set(_sk['attrs'])
for kid, k in K.items():
    for m, ch in k['loot']:
        if m not in _things: fail(f'{kid}: loot {m} is no thing')
    gone = [c for c in k['codex'] if c not in _known]
    if gone: fail(f'{kid}: codex {gone} is no skill or attribute')
# where they live: wolves and spiders as they are; the others near the old game's places on the beta's land (proposed
# by `python3 tools/bake/creatures.py wide`, checked by `python3 tools/bake/creatures.py`): boars in the meadows east
# and south-east of Blockshire and by the farm; crabs on the shores (Saltwind's south strand, the north shore, the bay);
# goblins at their bridgehead and village; trolls on the clifftop, unicorns in the glade, harpies in the heights,
# nagas in the swamp: a first sparse population
WIDE = [
    ('boar', [207, -2], 30, 4), ('boar', [140, -45], 30, 4), ('boar', [88, 147], 30, 3),
    ('crab', [196, -282], 25, 4), ('crab', [138, -599], 25, 4), ('crab', [-10, -200], 25, 3),
    ('goblin', [441, -443], 30, 3), ('goblin', [640, -600], 30, 4),
    ('troll', [995, -1219], 35, 2), ('troll', [1150, -960], 35, 2),
    ('unicorn', [1200, -600], 40, 3), ('unicorn', [1000, -450], 40, 2),
    ('harpy', [2000, -500], 35, 3), ('harpy', [2180, -400], 35, 3),
    ('naga', [2110, 97], 35, 3), ('naga', [2250, 300], 35, 2),
]
# World plan round 5. The goblin village (content/core/places/goblinvillage.json; tools/bake/sites/goblinvillage.py):
# the warriors in its yard between the fire and the gate, the scouts before its gate, the chief before his tent
# ("place": the area lies in or by that place and need not keep clear of it; the house lets none stand in a solid).
# The old warriors' area at [540, -690] is gone: the village stands there now. The far bosses stand by their kind.
IN_PLACE = [
    ('goblin_brute', [578, -665], 7, 4, 'goblinvillage'), ('goblin', [578, -644], 12, 4, 'goblinvillage'), ('goblin_chief', [577, -679], 4, 1, 'goblinvillage'),
]
BOSSES = [('troll_elder', [1098, -1118], 15, 1), ('harpy_matriarch', [2090, -450], 15, 1), ('naga_queen', [2180, 200], 15, 1)]
wild['areas'] = [a for a in wild['areas'] if a['kind'] in ('wolf', 'spider')] + [{'kind': k, 'at': at, 'r': r, 'n': n} for k, at, r, n in WIDE + BOSSES] + [
    {'kind': k, 'at': at, 'r': r, 'n': n, 'place': pl} for k, at, r, n, pl in IN_PLACE]
# The spider cave (content/core/places/spidercave.json, its "cave".rooms; the place bake's): the Broodmother in the
# middle of her hall, the cave spiders in the nest and the two upper side chambers (the old cave had 4, 3, 3, 2, 8, 3
# in six stretches; here 4, 3, 3), each area on its room's floor ("y") with 1.5 m to the walls. Without the cave's
# file there are no such areas (said aloud).
_cave = os.path.join(os.path.dirname(RULES), 'places', 'spidercave.json')
if os.path.exists(_cave):
    _c = json.load(open(_cave))['cave']; _rooms = {q['id']: q for q in _c['rooms']}
    for kind, room, n in (('broodmother', _c.get('broodhall', 'broodhall'), 1), ('cave_spider', _c.get('nest', 'nest'), 4), ('cave_spider', 'west', 3), ('cave_spider', 'east', 3)):
        if room not in _rooms: fail(f'the spider cave has no room {room}')
        x0, z0, x1, z1 = _rooms[room]['rect']
        wild['areas'].append({'kind': kind, 'at': [round((x0 + x1) / 2, 1), round((z0 + z1) / 2, 1)], 'r': round(min(x1 - x0, z1 - z0) / 2 - 1.5, 1), 'n': n,
                              'y': _rooms[room]['y'], 'place': 'spidercave'})
else:
    print('creatures: NO spider cave file: the Broodmother and the cave spiders have no areas')
wild['about'] = wild['about'].split(' The boar has no model yet')[0].split(' PLACEHOLDERS:')[0] + (
    ' PLACEHOLDERS: every kind marked "placeholder" has a stand-in model (the boar is a bull, the troll an orc, the naga a snake, the harpy a flying demon, '
    'the unicorn a horse with a horn, the crab simple shapes); "invented": its values are not the old game\'s (it had no such creature); '
    '"water": it wades the shallows; "fly": it flies (the house walks it over the ground for now). BOSSES ("boss": true): each stands alone in one area, '
    'leaves "runes" [[rune, chance], each rolled by itself] and is back after "back" seconds; runes come from nowhere else. An area with "place" lies in or by '
    'that place; one with "y" lies on that place\'s floors at that height (a cave\'s room), not on the land above.')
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
