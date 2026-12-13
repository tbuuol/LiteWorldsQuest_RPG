#!/usr/bin/env python3
"""The ability bar and the runes as data: content/core/rules/runes.json, carried over unchanged from the old game
(tools/bake/old/rpg-e467c82.js: ABILITIES, abilities(), RUNE_MAX, BAR_SLOTS, runeNeed, runeUsed, fuse, salve, RUNE_PARTS;
how an ability was resolved is from the old engine.js houseAbility / blowFor / dotTick and combat.js pick / pickAll /
stun / taunt, whose numbers are written down here because those files are not kept beside this script).
Re-runnable; aborts if a rune is no rune thing of items.json, or if the old code no longer reads as this script says.
    python3 tools/bake/runes.py"""
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
RULES = os.path.join(HERE, '..', '..', 'content', 'core', 'rules')
raw = open(os.path.join(HERE, 'old', 'rpg-e467c82.js'), encoding='utf-8').read()
src = re.sub(r'/\*.*?\*/', '', raw, flags=re.S)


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


def must(text, what):
    """the old code still reads so (the numbers below are copied from these lines)"""
    if text not in raw:
        raise SystemExit('runes.py: the old code no longer says: %s (%s)' % (text, what))


# the formulas whose numbers are written into the file by hand
must('const RUNE_MAX = 10, BAR_SLOTS = 6;', 'ranks and places')
must('const runeNeed = rk => Math.round(8 * Math.pow(rk, 1.6));', 'uses to the next rank')
must('up = 1 + 0.06 * (rk - 1), quick = 1 - 0.03 * (rk - 1)', 'what a rank does')
must('cd: Math.round(base.cd * quick * 10) / 10', 'the cooldown is rounded to a tenth')
must('if (base.mul) a.mul = base.mul * up;', 'rank scales the damage')
must('if (base.stun) a.stun = base.stun * up;', 'rank scales the stun')
must('if (base.buff) a.buff = { mul: 1 + (base.buff.mul - 1) * up, s: base.buff.s };', 'rank scales the buff')
must('x.rx = (x.rx || 0) + 1;', 'a use counts one')
must('const rk = Math.min(RUNE_MAX, Math.max((e[2] || {}).rk || 1, (other[2] || {}).rk || 1) + 1);', 'fusing')
must("learn(r, { runecraft: 4, int: 0.3 }, 1);", 'what fusing teaches')
must("learn(r, { herbalism: 0.6, int: 0.2 }, 1);", 'what the salve teaches')
must('heal: Math.round(20 + 4 * s.prof.herbalist + (s.attrs.int - 10) * 1.5)', 'what the salve heals')
must('d = Math.max(1, Math.round((roll + s.bonus) * (mul || 1)) - (targetDef || 0))', 'a blow with a multiplier')

items = json.load(open(os.path.join(RULES, 'items.json'), encoding='utf-8'))
skills = json.load(open(os.path.join(RULES, 'skills.json'), encoding='utf-8'))
abilities = {a['key']: a for a in take('ABILITIES')}
parts = take('RUNE_PARTS')
MAX = 10

# what each old ability is, in the house's terms: [kind, target]
KIND = {'heavy': ('strike', 'foe'), 'cleave': ('sweep', 'none'), 'crush': ('strike', 'foe'), 'bash': ('strike', 'foe'),
        'taunt': ('taunt', 'none'), 'salve': ('heal', 'friend'), 'webshot': ('strike', 'foe'), 'venom': ('strike', 'foe'),
        'battlecry': ('buff', 'self'), 'whirlwind': ('sweep', 'none')}
# what the house of G1 to G6 cannot do yet
WAIT = {}

runes = {}
for item_id, it in items.items():
    if not it.get('rune'):
        continue
    key = it['rune']
    if key not in abilities:
        raise SystemExit('runes.py: %s names the ability %s, which the old game does not have' % (item_id, key))
    a = abilities.pop(key)
    kind, target = KIND[key]
    r = {'name': a['name'], 'key': key, 'icon': a['icon'], 'text': a['text'], 'kind': kind, 'target': target, 'cd': a['cd'],
         'range': a.get('range', a.get('radius'))}
    if 'mul' in a: r['mul'] = a['mul']
    if kind == 'sweep':
        r['most'] = a['most']; r['around'] = bool(a.get('around'))
    if 'stun' in a: r['stun'] = a['stun']
    if 'dot' in a: r['dot'] = {'share': a['dot']['d'], 'ticks': a['dot']['n'], 'every': 1.0}
    if 'buff' in a: r['buff'] = {'mul': a['buff']['mul'], 'last': a['buff']['s']}
    if kind == 'taunt': r['last'] = a['last']
    if kind == 'heal': r['heal'] = {'base': 20, 'perLevel': 4, 'prof': 'herbalist', 'perInt': 1.5, 'learn': {'herbalism': 0.6, 'int': 0.2}}
    r['needs'] = {'weapons': a.get('weapons'), 'shield': bool(a.get('shield')), 'prof': a.get('req') or {},
                  'cost': [[m, n] for m, n in (a.get('cost') or {}).items()]}
    r['parts'] = [[m, n] for m, n in parts[key].items()]
    if key in WAIT: r['wait'] = WAIT[key]
    for w in r['needs']['weapons'] or []:
        if w not in skills['weapon']: raise SystemExit('runes.py: %s: no weapon skill %s' % (item_id, w))
    for p in r['needs']['prof']:
        if p not in ('hit', 'dmg') and p not in skills['profs']: raise SystemExit('runes.py: %s: no profession %s' % (item_id, p))
    for m, _ in r['needs']['cost'] + r['parts']:
        if not items.get(m, {}).get('material'): raise SystemExit('runes.py: %s: %s is no material' % (item_id, m))
    runes[item_id] = r
if abilities:
    raise SystemExit('runes.py: abilities without a rune thing in items.json: %s' % ', '.join(abilities))
if not runes:
    raise SystemExit('runes.py: items.json has no runes')

RANKS = 5   # the user's (the old game's RUNE_MAX was 10)
ABOUT = (
    "CHANGED BY THE USER 2026-12-12 (this goes before everything below that says otherwise): RUNES COME ONLY FROM BOSSES "
    "(foes.json kinds: 'runes' [[rune item id, chance]]); nobody makes one, no quest gives one, there is no rune table "
    "and a rune cannot be taken apart. RANKS: 1 to 5 ('rank'.max). FUSING: the rune scholar (a villager with 'fuses': "
    "true) takes 'fuse'.count (3) runes of the same item id AND the same rank and gives one of the next rank, rank 5 at "
    "most; {'t':'fuse','with':<npc id>,'uid':u} names one of the three, the house takes two more like it, answers "
    "'fused' {rune, rank} and 'rec'. A RUNE NO LONGER GROWS BY USE ('rank'.need is gone, rx is not counted): its rank "
    "rises only by fusing. What follows is the old game's text. "

    "The ability bar and the runes, carried over unchanged from the old game (rpg.js, engine.js, combat.js at e467c82) by "
    "tools/bake/runes.py. EVERY ABILITY IS A THING: a rune, a bag entry [uid, '<rune item id>', {rk, rx}] (rk: its rank, 1 "
    "at least; rx: uses since it reached that rank; an entry without them is rank 1, rx 0). THE BAR: 'bar' places (6); the "
    "book keeps bar: [uid or null, ...] naming bag entries that are runes. Putting a rune into a place takes it out of any "
    "other place it was in and replaces what was there; a place can be emptied; the same kind of rune may sit in two "
    "places but then both share the kind's cooldown. A rune on the bar stays in the bag (it is not worn). In the old game "
    "the plain strike was the mouse or F and the six places were keys 1 to 6. "
    "RANK ('rank'): max 10. A rune of rank rk does up = 1 + perRankEffect * (rk - 1) (perRankEffect 0.06) and quick = 1 - "
    "perRankCooldown * (rk - 1) (perRankCooldown 0.03). Its cooldown is round(cd * quick, 1 decimal) seconds; its 'mul' is "
    "mul * up; its 'stun' is stun * up seconds; its buff.mul is 1 + (buff.mul - 1) * up (buff.last is not scaled); nothing "
    "else is scaled by rank (not range, most, the dot, the taunt, the heal). GROWING BY USE: after every use that the house "
    "carried out (also one that hit nobody because the named foes were out of reach, also a missed blow; not one refused), "
    "the rune used gains rx += 1 unless it is rank max; when rx reaches need[rk - 1] it becomes rk + 1 with rx 0 and the "
    "owner is told '<rune's item name> is rank N now'. 'need' lists the uses from rank 1, 2, ... 9 to the next: "
    "round(needBase * rk ^ needPower) (8 * rk ^ 1.6). FUSING ('fuse'): at a bench of station 'fuse.station' (the rune "
    "table), a rune and the best other rune of the same item id in the bag become one new rune of rank min(max, the "
    "better rank of the two + 1), rx 0; both old entries go; the new one takes the bar place of either old one (the "
    "first such place; a second is emptied); the owner learns fuse.learn (skill and attribute points) at effort 1. Without "
    "a second one: refused ('you need a second <name>'). A rune made at the rune table comes with rank 1 + floor(grade * "
    "2.99) (recipes.json); taking one apart gives each rune's 'parts' (materials), essences (ids beginning 'essence') "
    "plus floor(rk / 3) each (recipes.json: salvage.runes says the same). "
    "WHETHER A RUNE CAN BE USED ('needs'; checked when asked, the refusal says why): weapons: the skill of the weapon in "
    "the main hand (fists: 'unarmed') must be one of the list (null: any) -> 'needs sword or axe'; shield: true -> a shield "
    "(an item whose model is 'shield') must be in the off hand -> 'needs a shield in the left hand'; prof: {key: level}: "
    "key 'hit' is the held weapon's hit profession, 'dmg' its damage profession (skills.json: weapon[skill] = [hit, dmg]), "
    "any other key a profession id; the owner's level of it must be at least the number -> 'needs <Profession name> level "
    "N'; cost: [[material, n]]: the owner must have them -> 'needs a <Material name>'; they are used up when the ability is "
    "carried out (the salve: when it heals). COOLDOWN: per player and per rune KEY ('key', e.g. 'heavy'), starting when the "
    "house carries the ability out; a request that comes while it runs is silently ignored (the old house allowed 0.4 s "
    "of slack for the trip). An ability has no cast time. A player who is down cannot use one. "
    "KINDS. 'strike' (target 'foe'): one foe (a raider or a creature; never a guard, villager or player) the player looks "
    "at: the nearest one within 'range' metres (a creature's body counts: its distance less 0.45 * its scale) and in front "
    "(for a foe further than 0.6 m: the cosine between the look and the way to it at least 0.55); the house accepted a "
    "named foe up to range + 2.5 m. The blow is the ordinary strike of the book with a multiplier: a miss if the hit roll "
    "fails (teaches as a miss does, no stun, no dot); else roll = a whole number from dmg[0] to dmg[1] of the stats, "
    "damage = max(1, round((roll + bonus) * mul * boost) - the foe's defence), where mul is the rune's at its rank and "
    "boost is a running Battle Cry's buff.mul (else 1); it teaches as an ordinary hit does. If the rune has 'stun' and the "
    "blow hit: the foe does nothing for stun seconds (a longer stun already running stays; guards cannot be stunned). If "
    "it has 'dot' and the blow dealt damage: every dot.every seconds, dot.ticks times, the foe takes max(1, round(damage "
    "dealt * dot.share)) more, counted as blows of the same player (they can fell it; each is shown as a blow; no "
    "learning was added for them beyond what the old damage call gave: none). Web Shot is a strike with range 9: thrown, "
    "not a blow of the weapon in sight, but rolled the same. "
    "'sweep' (target 'none'): several foes at once, each struck as in 'strike' with the rune's mul (each its own hit roll "
    "and damage roll, each teaching), the nearest first, at most 'most'. around false (Cleave): foes within range in "
    "front (for one further than 0.6 m: cosine at least 0.3). around true (Whirlwind): every foe within range whichever "
    "way one faces. With no foe in reach nothing happens and no cooldown starts ('No foe in reach.' / 'No foe around "
    "you.'). "
    "'taunt' (target 'none'): every living raider and creature within 'range' metres of the player goes for that player "
    "from now on (as if it had struck them last; a creature going home stops going home). 'last' (6) is what the text "
    "promises; the old house set the target once and did not time it out: it held until the foe's own rules chose "
    "another. The owner is told how many came. "
    "'heal' (target 'friend'): the other player in front (within range metres, cosine at least 0.6, the nearest), else "
    "oneself; the house accepted up to range + 2.5 m, else 'too far away'. Uses up needs.cost; heals round(heal.base + "
    "heal.perLevel * the healer's level of heal.prof + (the healer's int attribute - 10) * heal.perInt) hit points (not "
    "past the maximum); the healer learns heal.learn at effort 1. Rank does not change it. "
    "'buff' (target 'self'): for buff.last seconds every blow of the player (plain strikes and runes) is multiplied by "
    "buff.mul at the rune's rank; a new one replaces a running one. "
    "OTHER KEYS: name (the ability's), icon and text (as the old bar showed them; text gives rank-1 numbers), range "
    "(metres; for 'taunt' the radius; null for 'buff'), cd (seconds at rank 1), parts (what the rune is made of and "
    "gives back). 'wait': a reason why the house cannot do this ability yet; such a rune can be owned and put on the bar "
    "but not used. None waits in this file."
)

out = {
    'about': ABOUT,
    'bar': 6,
    # (user 2026-12-12: ranks 1 to 5; runes come only from bosses; the rune scholar makes one of three alike)
    # (no 'need': a rune no longer grows by use, its rank rises only by fusing)
    'rank': {'max': RANKS, 'perRankEffect': 0.06, 'perRankCooldown': 0.03},
    # ('station' stays as a word only, for a reader that still asks for it: there is no rune table any more)
    'fuse': {'station': 'scholar', 'count': 3, 'by': 'fuses', 'learn': {'runecraft': 4, 'int': 0.3}},
    'runes': runes,
}
path = os.path.join(RULES, 'runes.json')
with open(path, 'w', encoding='utf-8') as f:
    json.dump(out, f, indent=1, ensure_ascii=False)
    f.write('\n')
os.chmod(path, 0o644)
print('runes.json: %d runes, rank %s, fuse %s' % (len(runes), out['rank'], out['fuse']))
for k, r in runes.items():
    print(' ', k, r['kind'], r['target'], 'cd', r['cd'], 'range', r['range'], {x: r[x] for x in ('mul', 'most', 'around', 'stun', 'dot', 'buff', 'last') if x in r}, r['needs'])
