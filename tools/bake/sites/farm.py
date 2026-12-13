"""The farm (the old game's place `farm`): the farmhouse, the barn, the hay, the cart, the barrel where they stood
(the cart a metre further from the barn). Left out, because the client draws no such piece: the windmill and the low
fence round the hay field. New: a fire in the yard with a bench. Baked by tools/bake/site.py."""
FIRE = [146.5, 113.5]
SITE = {
    'id': 'farm', 'title': 'Farm', 'origin': [0, 0],
    'note': "the old game's farm; baked by tools/bake/site.py from tools/bake/sites/farm.py",
    'huts': [{'id': 'farmhouse', 'pos': [144, 104], 'size': [7, 5], 'rot': 180, 'chimney': True, 'lit': True, 'trim': '#6a4a2e',
              'inside': ['bed', 'table'], 'blanket': '#8a7a4a', 'door': {'id': 'door_farmhouse', 'label': 'Farmhouse door', 'opens': 'hand'}},
             {'id': 'barn', 'pos': [156, 103], 'size': [8, 6], 'rot': 180, 'chimney': False, 'lit': False, 'lantern': False, 'trim': '#6a4a2e',
              'inside': ['barrel'], 'door': {'id': 'door_barn', 'label': 'Barn door', 'opens': 'hand'}}],
    'fire': {'pos': FIRE},
    'fire_benches': [180],
    'paths': {'circles': [[FIRE[0], FIRE[1], 4.0]], 'strips': [[144, 106.7, 146, 110, 1.8], [156, 106.2, 149, 111.5, 1.8]]},
    'props': [{'kind': 'haystack', 'pos': [141, 116]}, {'kind': 'haystack', 'pos': [146, 120]}, {'kind': 'haystack', 'pos': [140, 121]},
              {'kind': 'cart', 'pos': [151, 110], 'rot': 30}, {'kind': 'barrel', 'pos': [149.7, 101]}],
    'people': [{
        'id': 'farmer_hal', 'name': 'Farmer Hal', 'pos': [148, 109], 'lookAt': [144, 116], 'talkTurn': True, 'role': 'farmer',
        'look': {'person': 'm', 'skin': '#c98b62', 'pants': '#3b2f25', 'shirt': '#8a7a4a', 'hair': '#8a6a3a', 'beard': '#8a6a3a'},
        'lines': ['The boars get into the fields every night. Every single night.',
                  "Flax and wheat, that's what we grow. Genesis will need bread, once people live there.",
                  'The mill grinds when the wind is up. Listen -- you can hear the sails from the road.'],
        'body': {'gender': 1.0, 'age': 0.6, 'muscle': 0.6, 'weight': 0.68, 'height': 0.5, 'skin': 'middleage_caucasian_male', 'hair': 'short04', 'beard': 'stubble'},
        'wear': [{'piece': 'shirt', 'color': '#8a7a4a'}, {'piece': 'woolpants', 'color': '#3b2f25'}, {'piece': 'boots', 'color': '#4a3a2a'}],
        'bed': {'hut': 'farmhouse'}, 'noon': 90, 'sit': 0, 'hours': [5.0, 12.0, 18.6, 20.8],
    }],
}
