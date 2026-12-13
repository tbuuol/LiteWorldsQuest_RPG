"""The merchants' caravan before Genesis (the old game's place `caravan`): three tents in their old colours round
the fire, the crates, barrels and the lamp where they stood. Changed: the tents open towards the fire (the old turns
had them look away from it); the two carts are the merchants' covered wagons. New: a bench by the fire.
Baked by tools/bake/site.py."""
import math
FIRE = [522, -11]
to_fire = lambda pos: round(math.degrees(math.atan2(-(FIRE[0] - pos[0]), -(FIRE[1] - pos[1]))), 1)
TENTS = [([515, -10], '#2e4a6a'), ([529, -9], '#6a5a2e'), ([522, -4], '#5a2e5a')]
SITE = {
    'id': 'caravan', 'title': 'Caravan', 'origin': [0, 0],
    'note': "the old game's caravan camp before Genesis; baked by tools/bake/site.py from tools/bake/sites/caravan.py",
    'fire': {'pos': FIRE},
    'fire_benches': [45],
    'paths': {'circles': [[FIRE[0], FIRE[1], 4.5]], 'strips': [[522, -15, 522, -24, 2.4]]},
    'props': [{'kind': 'wagon', 'pos': [512, -18], 'rot': -10, 'color': '#2e4a6a'}, {'kind': 'wagon', 'pos': [532, -18], 'rot': 10, 'color': '#6a5a2e'},
              {'kind': 'crate', 'pos': [519, -17]}, {'kind': 'crate', 'pos': [520, -18]}, {'kind': 'barrel', 'pos': [525, -17]}, {'kind': 'barrel', 'pos': [526, -18]},
              {'kind': 'lamppost', 'pos': [524, -20]}] + [{'kind': 'tent', 'pos': t, 'rot': to_fire(t), 'color': c} for t, c in TENTS],
    'people': [{
        'id': 'merchant_ysolde', 'name': 'Ysolde the Merchant', 'pos': [521, -15], 'lookAt': [522, -24], 'talkTurn': True, 'role': 'merchant',
        'look': {'person': 'f', 'skin': '#c98b62', 'pants': '#3b2f25', 'shirt': '#2e4a6a', 'hair': '#1a1a1a', 'hood': '#5a2e5a'},
        'lines': ['Silks from the coast, iron from the hills, salt from Saltwind -- whatever Genesis needs, we bring it.',
                  "We camp outside the wall. The city's levy is ten in a hundred, and we'd rather keep that tenth.",
                  "Once the shops in town are open, we'll trade with them. Until then, the road is our market."],
        'body': {'gender': 0.0, 'age': 0.4, 'muscle': 0.4, 'weight': 0.45, 'height': 0.5, 'skin': 'young_caucasian_female', 'hair': 'long01'},
        'wear': [{'piece': 'robe', 'color': '#2e4a6a'}, {'piece': 'hood', 'color': '#5a2e5a'}, {'piece': 'shoes', 'color': '#3b2f25'}],
        'bed': {'tent': 2}, 'noon': 270, 'sit': 0, 'hours': [6.6, 13.0, 19.0, 21.8],
    }],
}
