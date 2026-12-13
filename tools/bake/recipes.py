#!/usr/bin/env python3
"""The crafting rules as data: content/core/rules/recipes.json, carried over unchanged from the old game's rpg.js
(tools/bake/old/rpg-e467c82.js: RECIPES, STATIONS, the blueprint drop, gradeOf / qualityRoll, craft, salvage).
Re-runnable; aborts if a recipe names a thing, a profession or a skill the rules do not have.
    python3 tools/bake/recipes.py"""
import json, os, re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
RULES = os.path.join(ROOT, 'content', 'core', 'rules')
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'old', 'rpg-e467c82.js'), encoding='utf-8').read()
src = re.sub(r'/\*.*?\*/', '', src, flags=re.S)

TIME = 3.0   # seconds a craft takes: OWN CHOICE (the old game made things at once)


def take(name):
    """a constant's literal (objects, arrays, strings, numbers, true/false) as JSON"""
    i = src.index('const ' + name + ' = ') + len('const ' + name + ' = ')
    depth, j, q = 0, i, None
    while True:
        c = src[j]
        if q:
            if c == '\\': j += 1
            elif c == q: q = None
        elif c in '"\'': q = c
        elif c in '[{': depth += 1
        elif c in ']}': depth -= 1
        elif c == ';' and depth == 0: break
        j += 1
    t, out, k = src[i:j], [], 0
    while k < len(t):
        c = t[k]
        if c in '"\'':
            e, s = k + 1, ''
            while t[e] != c:
                if t[e] == '\\': s += t[e + 1]; e += 2
                else: s += t[e]; e += 1
            out.append(json.dumps(s)); k = e + 1; continue
        out.append(c); k += 1
    parts = re.split(r'("(?:[^"\\]|\\.)*")', ''.join(out))
    for n in range(0, len(parts), 2):
        parts[n] = re.sub(r'([{,]\s*)([A-Za-z_0-9][A-Za-z0-9_]*)\s*:', r'\1"\2":', parts[n])
    return json.loads(''.join(parts))


def a_set(name):
    m = re.search(r'const ' + name + r' = new Set\(\[(.*?)\]\)', src, re.S)
    return set(re.findall(r"'([^']+)'", m.group(1)))


def number(pattern):
    return float(re.search(pattern, src).group(1))


items = json.load(open(os.path.join(RULES, 'items.json')))
skills = json.load(open(os.path.join(RULES, 'skills.json')))
OLD, STATIONS, SALVAGE, CRAFT_AT, MASTER, TIERS = (take(n) for n in ('RECIPES', 'STATIONS', 'SALVAGE', 'CRAFT_AT', 'MASTER', 'BP_TIERS'))
REFINED, PARTS = a_set('REFINED'), a_set('PARTS')
# the rules that are code in the old game, checked to still read as they are carried over here
for must in ("0.75 * clamp((lv - rc.level) / (masterOf(rc) - rc.level), 0, 1) + 0.25 * (qr || 0) / 100",
             "Math.round((35 + 90 * grade * Math.pow(rnd(), 1.8)) * 10) / 10", "rnd() >= 0.35 + 0.6 * grade",
             "rc.master || MASTER[rc.level] || rc.level + 6", "sk[rc.skill] = 6 + rc.level * 2", "effortOf(rc.level, lv) * 0.4",
             "if (rnd() < 0.42) x.qr = Math.min(100, Math.round((qr + 0.05 + rnd() * 0.15) * 100) / 100)",
             "Math.max(1, Math.floor(rc.needs[m] / 2))", "] = 2; learn(r, sk, 0.5)", "1 + Math.floor(grade * 2.99)"):
    assert must in src, 'the old rule changed: ' + must

bad = []
station_of = lambda skill: next((k for k, s in STATIONS.items() if s['skill'] == skill), 'forge')
recipes = {}
for rid, rc in OLD.items():
    it = items.get(rid)
    if not it: bad.append(f'{rid}: makes a thing the rules do not have'); continue
    if rc['prof'] not in skills['profs']: bad.append(f"{rid}: no profession '{rc['prof']}'")
    if rc['skill'] not in skills['skills']: bad.append(f"{rid}: no skill '{rc['skill']}'")
    for m in rc['needs']:
        if not items.get(m, {}).get('material'): bad.append(f'{rid}: needs {m}, which is no material of the rules')
    r = {'name': it['name'], 'makes': rid, 'n': rc.get('yields', 1) if it.get('material') else 1, 'station': station_of(rc['skill']),
         'prof': rc['prof'], 'skill': rc['skill'], 'level': rc['level'], 'master': rc.get('master'),
         'needs': [[m, n] for m, n in rc['needs'].items()], 'time': TIME, 'blueprint': True,
         'kind': 'refine' if rid in REFINED else 'part' if rid in PARTS else 'item'}
    # (the old table's mark 'known' is dropped: every recipe needs its blueprint, user 2026-12-12)
    if it.get('rune'): r['rune'] = True
    recipes[rid] = r
# Runes come only from bosses (user 2026-12-12): nobody makes one, there is no rune table. Out go every recipe that
# makes a rune, every recipe of the rune table, and then, again and again, every part or refined material that only
# such recipes needed (the blank rune and what else served nothing but runes).
before = len(recipes)
gone = {rid: 'makes a rune' for rid, r in recipes.items() if r.get('rune') or r['station'] == 'rune'}
while True:
    left = {rid: r for rid, r in recipes.items() if rid not in gone}
    used = {m for r in left.values() for m, _ in r['needs']}
    was = {m for rid in gone for m, _ in recipes[rid]['needs']}
    more = [rid for rid, r in left.items() if r['kind'] in ('part', 'refine') and rid in was and rid not in used]
    if not more: break
    for rid in more: gone[rid] = 'served only the making of runes'
recipes = {rid: r for rid, r in recipes.items() if rid not in gone}
STATIONS.pop('rune', None)
assert not any(r['station'] == 'rune' or r.get('rune') for r in recipes.values())
print('runes only from bosses:', before, 'recipes before,', len(recipes), 'after; out:', ', '.join(f'{k} ({v})' for k, v in gone.items()))
for sid, parts in SALVAGE.items():
    for m in parts:
        if not items.get(m, {}).get('material'): bad.append(f'salvage {sid}: gives {m}, which is no material of the rules')
if bad:
    print('\n'.join(bad)); raise SystemExit('recipes: nothing written')

NAME = {'forge': 'Forge', 'bench': "Carpenter's Bench", 'loom': 'Loom', 'jewel': "Jeweler's Bench", 'rune': 'Rune Table'}
out = {
    'about': ("Crafting, carried over from the old game (rpg.js at e467c82) by tools/bake/recipes.py. "
              "recipes: each makes n of 'makes' (a material or part: n into the materials; a thing to wear: one into the bag with its quality q; "
              "no recipe makes a rune: runes come only from bosses, user 2026-12-12, and there is no rune table) at its station, from 'needs', by one whose profession 'prof' is at least 'level'. "
              "blueprint true: the maker must hold the bag entry 'bp:<recipe id>' ({qr: 0..100}); the best one held is used. Every recipe needs one (user 2026-12-12; "
              "the old table's mark 'known' is not carried over). 'time': seconds a craft takes (own choice; the old game made things at once). "
              "quality: master = recipe.master, else quality.master[level], else level + masterPlus. grade = skillShare * clamp((prof level - level) / (master - level), 0, 1) "
              "+ qrShare * qr / 100. A craft succeeds if roll < successMin + successSpan * grade. A thing to wear gets q = round((min + span * grade * roll^power) * 10) / 10 "
              "(per cent; its dmg and def are scaled by q / 100, at least 1). A failure takes failLoss of each need (floor, at least 1) and teaches failLearn of the effort. "
              "A craft teaches learnBase + learnPerLevel * level points of the recipe's skill plus quality.at[skill] attribute points, by the effort of the recipe's level against one's own. "
              "blueprint: drop = chance that a successful craft finds a blueprint (qr 0): with chance 'own' of the craft's own profession, else of another one, "
              "its recipe's level drawn from tiers [[levels from the crafted recipe's, weight], ...] (only levels that profession has; none near: its nearest level below); "
              "one already held can drop too. qrChance: chance per use (success or failure) that the used blueprint's qr rises by qrStep[0] + roll * (qrStep[1] - qrStep[0]), up to qrMax, two decimals. "
              "salvage: a thing of the bag (not worn) is taken apart at its station: a thing a recipe makes gives 'back' of each need (floor, at least 1); "
              "a found thing gives salvage.found[item]; a rune cannot be taken apart (salvage.runes is empty, runeBlueprint 0: nobody makes runes). "
              "It teaches 'learn' points at effort 'effort' of the recipe's skill ('skill' for a found thing, runecraft for a rune). "
              "salvage.at: the station for a found thing by its slot or model (a made thing: its recipe's station)."),
    'stations': {k: {'name': NAME.get(k, k), 'skill': s['skill']} for k, s in STATIONS.items()},
    'recipes': recipes,
    'quality': {'master': MASTER, 'masterPlus': 6, 'skillShare': 0.75, 'qrShare': 0.25, 'successMin': 0.35, 'successSpan': 0.6, 'min': 35, 'span': 90,
                'power': 1.8, 'failLoss': 0.5, 'failLearn': 0.4, 'learnBase': 6, 'learnPerLevel': 2, 'at': CRAFT_AT},
    'blueprint': {'drop': number(r'const RECIPE_DROP = ([0-9.]+);'), 'own': number(r'const BP_OWN = ([0-9.]+);'), 'tiers': TIERS,
                  'qrChance': 0.42, 'qrStep': [0.05, 0.2], 'qrMax': 100, 'prefix': 'bp:'},
    'salvage': {'back': 0.5, 'found': {k: [[m, n] for m, n in v.items()] for k, v in SALVAGE.items() if k in items}, 'runes': {}, 'runeBlueprint': 0,
                'learn': 2, 'effort': 0.5, 'skill': 'smithing',
                'at': {'ring': 'jewel', 'amulet': 'jewel', 'trinket': 'jewel', 'shield': 'bench', 'main': 'forge', 'else': 'loom'}},
}
path = os.path.join(RULES, 'recipes.json')
json.dump(out, open(path, 'w'), indent=1, ensure_ascii=False)
os.chmod(path, 0o644)
count = {}
for r in recipes.values(): count[(r['station'], r['kind'])] = count.get((r['station'], r['kind']), 0) + 1
print(len(recipes), 'recipes:', ', '.join(f'{s} {k} {n}' for (s, k), n in sorted(count.items())))
print('runes:', sum(1 for r in recipes.values() if r.get('rune')),
      '; with a master of their own:', sum(1 for r in recipes.values() if r['master']))
print('salvage of found things:', len(out['salvage']['found']), 'of', len(SALVAGE), '(the rest are things the rules do not have)')
