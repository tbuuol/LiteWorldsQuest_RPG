"""Saltwind, the fishers' village on the bay (the old game's beach level, at its old place in the world: the flat
ground at [248, -460], the water to the west). The three houses, the fire with its two benches, the lamps, the log
pile and the two piers stand where they stood; the harbourmaster, Old Finn and Marisol with their old looks and lines.
Changed: the harbour office and the fisher's house are turned so that their doors look to the fire (the old turns had
their backs to it); the barrels and crates that stood half on the piers' edges stand on land by the piers' heads;
the harbour office and the inn get a bed each (everybody sleeps somewhere). New, for life: three fishers' boats moored
at the piers, two racks of nets, three crab pots. The signs' bearings: 0 = +x, 90 = +z.
Baked by tools/bake/site.py."""
FIRE = [238, -460]
SITE = {
    'id': 'saltwind', 'title': 'Saltwind', 'origin': [0, 0],
    'note': "the old game's fishing village Saltwind; baked by tools/bake/site.py from tools/bake/sites/saltwind.py",
    'huts': [
        {'id': 'harbour', 'pos': [246, -470], 'size': [6, 5], 'rot': 180, 'lit': True, 'trim': '#2f5d8a', 'inside': ['bed', 'table', 'shelf', 'rug'], 'rug': '#2f5d8a', 'blanket': '#2f5d8a',
         'door': {'id': 'door_harbour', 'label': 'Harbour office door', 'opens': 'hand'}},
        {'id': 'fisher', 'pos': [245, -450], 'size': [5, 4], 'rot': 0, 'chimney': True, 'lit': True, 'trim': '#a83a2e', 'inside': ['bed', 'barrel'], 'blanket': '#3f6f8f',
         'door': {'id': 'door_fisher', 'label': "Fisher's door", 'opens': 'hand'}},
        {'id': 'inn', 'pos': [257, -461], 'size': [7, 5], 'rot': 90, 'chimney': True, 'lit': True, 'trim': '#2f8a6a', 'inside': ['bed', 'table', 'shelf', 'barrel', 'rug'], 'rug': '#8a6a2f', 'blanket': '#8a6a2f',
         'door': {'id': 'door_inn', 'label': 'The Salty Gull', 'opens': 'hand'}},
    ],
    'fire': {'pos': FIRE},
    'fire_benches': [270, 180],
    'docks': [{'id': 'saltwind_dock1', 'rect': [200, -473.2, 227, -470.8], 'y': 0.35}, {'id': 'saltwind_dock2', 'rect': [216, -455, 227, -453], 'y': 0.3}],
    'paths': {'circles': [[FIRE[0], FIRE[1], 4.5]], 'strips': [[234, -462, 228, -471, 2.2], [234, -459, 228, -454.5, 2.0], [241, -463, 245, -466.5, 1.8], [242, -460, 253, -461, 1.8], [241, -457, 244, -452.5, 1.6]]},
    'props': [
        {'kind': 'lamppost', 'pos': [226.5, -470.0]}, {'kind': 'lamppost', 'pos': [226.5, -452.3]},
        {'kind': 'barrel', 'pos': [229.0, -474.8]}, {'kind': 'barrel', 'pos': [229.9, -474.3]}, {'kind': 'crate', 'pos': [228.6, -476.0]},
        {'kind': 'crate', 'pos': [228.4, -456.8]},
        {'kind': 'logpile', 'pos': [251, -446], 'rot': 180},
        {'kind': 'boat', 'pos': [210, -469.7], 'rot': 90}, {'kind': 'boat', 'pos': [205, -474.3], 'rot': 90}, {'kind': 'boat', 'pos': [217, -456.2], 'rot': 90},
        {'kind': 'net_rack', 'pos': [233.0, -451.6], 'rot': 0}, {'kind': 'net_rack', 'pos': [231.5, -465.0], 'rot': 90},
        {'kind': 'crab_pot', 'pos': [231.2, -457.6]}, {'kind': 'crab_pot', 'pos': [231.9, -458.4]}, {'kind': 'crab_pot', 'pos': [228.2, -467.6]},
    ],
    'people': [
        {'id': 'ysolde', 'name': 'Harbourmaster Ysolde', 'pos': [229.5, -469], 'lookAt': [242, -460], 'talkTurn': True, 'role': 'harbourmaster',
         'look': {'person': 'f', 'skin': '#d9a882', 'shirt': '#2f5d8a', 'pants': '#3a3a40', 'hair': '#c9a04a', 'build': 'slim', 'hairStyle': 'long'},
         'lines': ['Welcome to Saltwind. Mind the crabs, and never sing back to the sirens.', 'The tide brings wrecks, and the wrecks bring trouble.'],
         'body': {'gender': 0.0, 'age': 0.45, 'muscle': 0.4, 'weight': 0.35, 'height': 0.55, 'skin': 'young_caucasian_female', 'hair': 'long01'},
         'wear': [{'piece': 'tunic', 'color': '#2f5d8a'}, {'piece': 'pants', 'color': '#3a3a40'}, {'piece': 'boots', 'color': '#2a2420'}],
         'bed': {'hut': 'harbour'}, 'noon': 0, 'sit': 0, 'hours': [5.8, 12.6, 19.0, 21.6]},
        {'id': 'finn', 'name': 'Old Finn', 'pos': [230, -456], 'lookAt': [242, -460], 'talkTurn': True, 'role': 'fisher',
         'look': {'person': 'm', 'skin': '#c98b62', 'shirt': '#e9e2cf', 'pants': '#3a4a6a', 'hair': '#bbbbbb', 'beard': '#d0d0d0'},
         'lines': ["Fifty years I've fished this coast. The cove west of here? I don't fish there no more.", 'Drowned men walk by the old wreck at night. Day too, lately.'],
         'body': {'gender': 1.0, 'age': 0.9, 'muscle': 0.4, 'weight': 0.45, 'height': 0.45, 'skin': 'old_caucasian_male', 'hair': 'short02', 'beard': 'short'},
         'wear': [{'piece': 'shirt', 'color': '#e9e2cf'}, {'piece': 'woolpants', 'color': '#3a4a6a'}, {'piece': 'shoes', 'color': '#3b2f25'}],
         'bed': {'hut': 'fisher'}, 'noon': 60, 'sit': 1, 'hours': [5.2, 12.9, 18.6, 20.9]},
        {'id': 'marisol', 'name': 'Marisol', 'pos': [241, -456.5], 'lookAt': FIRE, 'talkTurn': True, 'role': 'cook',
         'look': {'person': 'f', 'skin': '#a8705a', 'shirt': '#e0a030', 'pants': '#4a3b2a', 'hair': '#1c1410', 'build': 'slim', 'hairStyle': 'bun'},
         'lines': ['Crab stew tonight! If somebody brings me crabs, that is.', 'The Salty Gull pours the best grog on the coast. The only grog, too.'],
         'body': {'gender': 0.0, 'age': 0.4, 'muscle': 0.4, 'weight': 0.4, 'height': 0.45, 'skin': 'young_caucasian_female', 'hair': 'ponytail01'},
         'wear': [{'piece': 'shirt', 'color': '#e0a030'}, {'piece': 'skirt', 'color': '#4a3b2a'}, {'piece': 'shoes', 'color': '#3b2f25'}],
         'bed': {'hut': 'inn'}, 'noon': 110, 'sit': 0, 'hours': [6.2, 13.2, 19.4, 22.2]},
    ],
}
