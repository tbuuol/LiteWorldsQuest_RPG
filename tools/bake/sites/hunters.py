"""The hunter's camp (the old game's place `hunters`): Wynn's hut in the wood south of Blockshire, his fire before
its door, the chopping stump, the logs. From the old place everything where it stood; the barrel a little further
from the hut's eaves; no table in the hut (in a house of 5 by 4 m it would stand in the doorway). New: a bench by the fire. Baked by tools/bake/site.py."""
FIRE = [-76, -156]
SITE = {
    'id': 'hunters', 'title': "Hunter's Camp", 'origin': [0, 0],
    'note': "the old game's hunters' camp; baked by tools/bake/site.py from tools/bake/sites/hunters.py",
    'huts': [{'id': 'hunter', 'pos': [-80, -163], 'size': [5, 4], 'rot': 180, 'chimney': True, 'lit': True, 'trim': '#6a4a2e',
              'inside': ['bed', 'barrel', 'rug'], 'rug': '#4a5a2a', 'blanket': '#4a5a2a', 'door': {'id': 'door_hunter', 'label': "Hunter's door", 'opens': 'hand'}}],
    'fire': {'pos': FIRE},
    'fire_benches': [90],
    'paths': {'circles': [[FIRE[0], FIRE[1], 4.5]], 'strips': [[-80, -160.6, -77.5, -158, 1.6]]},
    'props': [{'kind': 'stump', 'pos': [-84, -157], 'axe': True}, {'kind': 'logpile', 'pos': [-75, -164], 'rot': 90}, {'kind': 'barrel', 'pos': [-83.9, -165]}],
    'people': [{
        'id': 'hunter_wynn', 'name': 'Wynn the Hunter', 'pos': [-79, -157], 'lookAt': FIRE, 'talkTurn': True, 'role': 'hunter',
        'look': {'person': 'm', 'skin': '#c98b62', 'pants': '#3b2f25', 'shirt': '#4a5a2a', 'hair': '#3a2a1a', 'beard': '#3a2a1a', 'hood': '#3a4a22'},
        'lines': ['Mind the wolves to the north. They hunt in threes, and they do not give up.',
                  "Pelts and fangs, that is what the forest pays with. Bring me some, one day I'll make it worth your while.",
                  "Deeper west the trees turn black with webs. I don't go there any more."],
        'body': {'gender': 1.0, 'age': 0.5, 'muscle': 0.7, 'weight': 0.45, 'height': 0.62, 'skin': 'middleage_caucasian_male', 'hair': 'short02', 'beard': 'short'},
        'wear': [{'piece': 'tunic', 'color': '#4a5a2a'}, {'piece': 'woolpants', 'color': '#3b2f25'}, {'piece': 'boots', 'color': '#3a2a1a'}, {'piece': 'hood', 'color': '#3a4a22'}],
        'bed': {'hut': 'hunter'}, 'noon': 0, 'sit': 0, 'hours': [5.4, 12.2, 18.4, 21.0],
    }],
}
