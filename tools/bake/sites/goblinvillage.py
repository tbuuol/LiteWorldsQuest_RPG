"""The goblin village (the old game's zone "Goblin Village", its "Goblin Camp" about [566, -665]): a rough camp on
the flattest ground by the old middle, 36 m by 34 (the south side drawn in before a tree). The old game had no things here (only the goblins' areas), so the
camp is made of what the client draws: the rectangular palisade with one gate to the south (towards the bridgehead
and Genesis), six tents in dull colours round the fire, the chief's bigger-looking red tent at the north end with two
banners and three standing stones as totems before it, crates, barrels, log piles. The tents stand where the ground
under each is flat (the land falls to the north-west and south-east corners), so they do not form a ring. One fire: a
place has one.
No villagers and no foes: the goblins are creatures (content/core/rules/creatures.json has their areas, set in
tools/bake/tune.py: the warriors outside the gate, the chief by the fire). Baked by tools/bake/site.py."""
import math

C = [578.0, -674.0]                   # the fire
R = 18.0
CHIEF = [576.0, -684.0]               # the chief's tent, its opening to the fire


def to(pos, at=C):
    """the turn (degrees) of a tent at pos whose open front (its own -z) looks to `at`"""
    return round(math.degrees(math.atan2(-(at[0] - pos[0]), -(at[1] - pos[1]))), 1)


TENTS = [([566.0, -680.0], '#4a4a32'), ([590.0, -682.0], '#3e4a3a'), ([564.0, -670.0], '#5a4a34'), ([592.0, -672.0], '#4a3a2e'),
         ([568.0, -662.0], '#3a3a30'), ([586.0, -666.0], '#54452c')]

SITE = {
    'id': 'goblinvillage',
    'title': 'Goblin Village',
    'note': "the old game's goblin camp, made a place (world plan round 5); baked by tools/bake/site.py from tools/bake/sites/goblinvillage.py",
    'origin': [0, 0],
    'fence': {'rect': [C[0] - R, C[1] - R, C[0] + R, C[1] + R - 2.0], 'gates': [{'side': 's', 'at': [575.6, 580.4], 'main': True}]},
    'fire': {'pos': C},
    'paths': {'circles': [[C[0], C[1], 5.0]], 'strips': [[C[0], C[1], 578.0, C[1] + R - 2.0, 2.6], [C[0], C[1], 576.6, -681.0, 2.0]]},
    'props': [
        {'kind': 'tent', 'pos': CHIEF, 'rot': to(CHIEF), 'color': '#5a2a22'},
        {'kind': 'banner', 'pos': [573.2, -681.4], 'rot': 200, 'color': '#5a2a22'}, {'kind': 'banner', 'pos': [579.6, -680.6], 'rot': 160, 'color': '#5a2a22'},
        {'kind': 'standing_stone', 'pos': [571.6, -678.4], 'rot': 20, 'h': 2.4}, {'kind': 'standing_stone', 'pos': [582.4, -678.6], 'rot': -25, 'h': 2.7},
        {'kind': 'standing_stone', 'pos': [584.6, -683.4], 'rot': 80, 'h': 2.1},
        {'kind': 'crate', 'pos': [571.6, -688.4]}, {'kind': 'crate', 'pos': [572.8, -688.6]}, {'kind': 'barrel', 'pos': [581.0, -688.0]},
        {'kind': 'barrel', 'pos': [582.1, -687.6]}, {'kind': 'logpile', 'pos': [593.0, -677.0], 'rot': 85}, {'kind': 'logpile', 'pos': [563.0, -675.2], 'rot': 95},
        {'kind': 'stump', 'pos': [583.4, -669.4]}, {'kind': 'crate', 'pos': [588.6, -660.4]}, {'kind': 'barrel', 'pos': [572.6, -660.6]},
    ] + [{'kind': 'tent', 'pos': t, 'rot': to(t), 'color': c} for t, c in TENTS],
}
