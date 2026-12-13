"""The raider camp (the old game's place `raidercamp`, tools/bake/old/levels/world.json): where the raiders of
Blockshire live, a hundred metres south-west of the village on its own flat ground. Baked by tools/bake/site.py.

From the old place: the fire in the middle, the crates, barrels, log pile, the stump with the axe, the cart, all where
they stood, the four tents in their old colours on their old spots, each open towards the fire, the banner.
Changed, because the client draws no such piece: the round palisade (radius 17, a gap towards the village) is the
rectangular one, 34 m square about the old middle, with its one gate in the north side where the old gap's middle
line meets it."""
import math

C = [-60.0, 120.0]                    # the old middle (the fire)
R = 17.0                              # the old palisade's radius
GAP = -1.007                          # the old gap's middle, as an angle (atan2(z, x)): towards Blockshire's gate
# where the gap's middle line leaves the square through its north side
GATE_X = round(C[0] + R * math.cos(GAP) / -math.sin(GAP), 1)
GATE_HALF = 2.2


def to_fire(pos):
    """the turn (degrees) of a shelter at pos whose open front (its own -z) looks to the fire"""
    dx, dz = C[0] - pos[0], C[1] - pos[1]
    return round(math.degrees(math.atan2(-dx, -dz)), 1)


TENTS = [([-50.3, 124.0], '#6a2e24'), ([-56.1, 129.8], '#5a4a3a'), ([-70.4, 121.6], '#4a3a2e'), ([-68.4, 113.6], '#6a2e24')]   # the old tents

SITE = {
    'id': 'raidercamp',
    'title': 'Raider Camp',
    'note': 'the old game\'s raider camp; baked by tools/bake/site.py from tools/bake/sites/raidercamp.py',
    'origin': [0, 0],
    'fence': {'rect': [C[0] - R, C[1] - R, C[0] + R, C[1] + R],
              'gates': [{'side': 'n', 'at': [round(GATE_X - GATE_HALF, 1), round(GATE_X + GATE_HALF, 1)], 'main': True}]},
    'fire': {'pos': C},
    'paths': {'circles': [[C[0], C[1], 5.5]], 'strips': [[C[0], C[1], GATE_X, C[1] - R, 2.6], [GATE_X, C[1] - R, GATE_X + 4.0, C[1] - R - 8.0, 2.6]]},
    'props': [
        {'kind': 'crate', 'pos': [-67.0, 123.9]}, {'kind': 'crate', 'pos': [-68.1, 123.9]},
        {'kind': 'barrel', 'pos': [-60.6, 129.0]}, {'kind': 'barrel', 'pos': [-60.9, 128.1]},
        {'kind': 'logpile', 'pos': [-54.0, 119.4], 'rot': 30},
        {'kind': 'stump', 'pos': [-61.7, 115.3], 'axe': True},
        {'kind': 'cart', 'pos': [-50.5, 112.7], 'rot': 127.7},
        {'kind': 'banner', 'pos': [-56.0, 107.6], 'rot': 147.7, 'color': '#6a2e24'},
    ] + [{'kind': 'tent', 'pos': t, 'rot': to_fire(t), 'color': c} for t, c in TENTS],
    # the captain by the fire, looking to the gate; two raiders inside the gate, one by the log pile, one by the
    # crates, one at the chopping stump
    'foes': [
        {'id': 'rc_captain', 'kind': 'raider_captain', 'at': [-60.0, 122.8], 'leash': 30, 'back': 1800},
        {'id': 'rc_gate1', 'kind': 'camp_raider', 'at': [round(GATE_X - 1.8, 1), 106.6], 'leash': 30, 'back': 600},
        {'id': 'rc_gate2', 'kind': 'camp_raider', 'at': [round(GATE_X + 1.8, 1), 106.6], 'leash': 30, 'back': 600},
        {'id': 'rc_logs', 'kind': 'camp_raider', 'at': [-56.2, 116.6], 'leash': 30, 'back': 600},
        {'id': 'rc_crates', 'kind': 'camp_raider', 'at': [-65.2, 121.8], 'leash': 30, 'back': 600},
        {'id': 'rc_stump', 'kind': 'camp_raider', 'at': [-63.4, 114.4], 'leash': 30, 'back': 600},
    ],
    'raids': {'place': 'blockshire', 'out': 4.0},
}
