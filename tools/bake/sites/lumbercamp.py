"""The lumber camp (the old game's place `lumbercamp`): the bunkhouse, the fire, three piles of logs, two chopping
stumps, the cart, all where they stood. New: a bench by the fire. Baked by tools/bake/site.py."""
FIRE = [125, -117]
SITE = {
    'id': 'lumbercamp', 'title': 'Lumber Camp', 'origin': [0, 0],
    'note': "the old game's lumber camp; baked by tools/bake/site.py from tools/bake/sites/lumbercamp.py",
    'huts': [{'id': 'bunkhouse', 'pos': [116, -124], 'size': [7, 5], 'rot': 180, 'chimney': True, 'lit': True, 'trim': '#6a4a2e',
              'inside': ['bed', 'table'], 'blanket': '#7a3a22', 'door': {'id': 'door_bunkhouse', 'label': 'Bunkhouse door', 'opens': 'hand'}}],
    'fire': {'pos': FIRE},
    'fire_benches': [0],
    'paths': {'circles': [[FIRE[0], FIRE[1], 4.5]], 'strips': [[116, -121.1, 122.5, -118.5, 1.8]]},
    'props': [{'kind': 'logpile', 'pos': [126, -126], 'rot': 0}, {'kind': 'logpile', 'pos': [129, -123], 'rot': 90}, {'kind': 'logpile', 'pos': [112, -115], 'rot': 20},
              {'kind': 'stump', 'pos': [122, -113], 'axe': True}, {'kind': 'stump', 'pos': [117, -112], 'axe': True},
              {'kind': 'cart', 'pos': [130, -114], 'rot': 70}, {'kind': 'crate', 'pos': [119, -129]}],
    'people': [{
        'id': 'foreman_tamsin', 'name': 'Foreman Tamsin', 'pos': [122, -119], 'lookAt': FIRE, 'talkTurn': True, 'role': 'foreman',
        'look': {'person': 'f', 'skin': '#e0b48c', 'pants': '#3b2f25', 'shirt': '#7a3a22', 'hair': '#7a3a1a', 'gloves': '#4a3a2a'},
        'lines': ["Every beam in Genesis comes through this camp. Or it will, once there's a city to speak of.",
                  'The oaks round here are good and straight. Take an axe to them if you need logs for your own walls.',
                  'Raiders took two of our carts last week. If you see Grimwald, give him one from me.'],
        'body': {'gender': 0.0, 'age': 0.45, 'muscle': 0.7, 'weight': 0.5, 'height': 0.58, 'skin': 'middleage_caucasian_female', 'hair': 'braid01'},
        'wear': [{'piece': 'shirt', 'color': '#7a3a22'}, {'piece': 'woolpants', 'color': '#3b2f25'}, {'piece': 'boots', 'color': '#4a3020'}, {'piece': 'gloves', 'color': '#4a3a2a'}],
        'bed': {'hut': 'bunkhouse'}, 'noon': 180, 'sit': 0, 'hours': [5.8, 12.5, 18.9, 21.4],
    }],
}
