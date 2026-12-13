"""The wayside inn (the old game's place `wayside`): the inn halfway between Blockshire and Genesis, its fire, the
cart, the barrels, the lamp, the signpost. Changed: the inn's door looks to its yard (south: the fire, the benches, the
signpost; the old house turned its back on them), and the bench by the fire lies across the way to it, so that one
sits facing the fire. Baked by tools/bake/site.py."""
FIRE = [225, 6]
SITE = {
    'id': 'wayside', 'title': 'Wayside Inn', 'origin': [0, 0],
    'note': "the old game's wayside inn; baked by tools/bake/site.py from tools/bake/sites/wayside.py",
    'huts': [{'id': 'wayside_inn', 'pos': [232, 0], 'size': [9, 6], 'rot': 180, 'chimney': True, 'lit': True, 'trim': '#6a4a2e',
              'inside': ['bed', 'table', 'barrel', 'rug'], 'rug': '#7a3a22', 'blanket': '#5a4a2a', 'door': {'id': 'door_wayside_inn', 'label': 'Inn door', 'opens': 'hand'}}],
    'fire': {'pos': FIRE},
    'fire_benches': [90],
    'paths': {'circles': [[FIRE[0], FIRE[1], 4.5]], 'strips': [[232, 3.2, 233.5, 11, 2.2], [228.5, 6, 232.5, 6, 1.6]]},
    'props': [{'kind': 'bench', 'pos': [236, 6], 'rot': 0}, {'kind': 'barrel', 'pos': [238, -2]}, {'kind': 'barrel', 'pos': [238.6, -1.2]},
              {'kind': 'lamppost', 'pos': [237.5, 4.4]}, {'kind': 'cart', 'pos': [223, -2], 'rot': 90},
              {'kind': 'signpost', 'pos': [234, 12], 'text': ['Genesis', 'Blockshire'], 'signs': [['Genesis', -5], ['Blockshire', -177]]}],
    'people': [{
        'id': 'hennick', 'name': 'Old Hennick', 'pos': [233, 5], 'lookAt': [233, 10], 'talkTurn': True, 'role': 'innkeeper',
        'look': {'person': 'm', 'skin': '#e8c09c', 'pants': '#3b2f25', 'shirt': '#5a4a2a', 'hair': '#d8d8d8', 'beard': '#e6e6e6'},
        'lines': ['Halfway between Blockshire and Genesis -- a good place for a rest, and a better one for news.',
                  'The spiders have a cave under Greenwood Deep, they say. Far to the west, by the black trees.',
                  "At night the raiders come up from their camp south of the village. You'll see their fire from the cliff."],
        'body': {'gender': 1.0, 'age': 0.9, 'muscle': 0.3, 'weight': 0.6, 'height': 0.4, 'skin': 'old_caucasian_male', 'hair': 'short01', 'beard': 'short'},
        'wear': [{'piece': 'tunic', 'color': '#5a4a2a'}, {'piece': 'pants', 'color': '#3b2f25'}, {'piece': 'shoes', 'color': '#3b2f25'}],
        'bed': {'hut': 'wayside_inn'}, 'noon': 0, 'sit': 0, 'hours': [6.4, 12.8, 19.2, 22.0],
    }],
}
