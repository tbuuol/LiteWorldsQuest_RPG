"""The watchtower (the old game's place `watchtower`): the tower on the cliff and Old Ulf before it, where they
stood. New, so that he lives there: a fire with a bench, and an open shelter with his plank bed beside the tower.
Baked by tools/bake/site.py."""
FIRE = [343.5, 133]
SITE = {
    'id': 'watchtower', 'title': 'Watchtower', 'origin': [0, 0],
    'note': "the old game's watchtower; baked by tools/bake/site.py from tools/bake/sites/watchtower.py",
    'fire': {'pos': FIRE},
    'fire_benches': [270],
    'paths': {'circles': [[FIRE[0], FIRE[1], 4.0]], 'strips': [[348, 135.8, 348, 130, 1.8]]},
    'props': [{'kind': 'tower', 'pos': [348, 138], 'rot': 180}, {'kind': 'barrel', 'pos': [351.2, 135.2]}, {'kind': 'crate', 'pos': [345.0, 137.4]}],
    'shelters': [{'pos': [354.0, 139.0], 'to': [350.0, 134.0]}],
    'people': [{
        'id': 'sentry_ulf', 'name': 'Old Ulf', 'pos': [348, 133.5], 'lookAt': [348, 128], 'talkTurn': True, 'role': 'sentry',
        'look': {'person': 'm', 'skin': '#d9a882', 'pants': '#3b2f25', 'shirt': '#5d6470', 'hair': '#9a9a9a', 'helm': '#9aa1ab', 'armor': '#9aa1ab'},
        'lines': ["From up there you see the whole coast: the village on its cliff, the raiders' fire, Genesis' wall.",
                  "Thirty years I've watched this sea. The pirates come from the west, mark my words.",
                  "When the moon is up, the raiders move. I light the beacon, and Blockshire's guards get ready."],
        'body': {'gender': 1.0, 'age': 0.8, 'muscle': 0.55, 'weight': 0.5, 'height': 0.6, 'skin': 'old_caucasian_male', 'hair': 'short03', 'beard': 'moustache'},
        'wear': [{'piece': 'tunic', 'color': '#5d6470'}, {'piece': 'pants', 'color': '#3b2f25'}, {'piece': 'boots', 'color': '#4a3a2a'}, {'piece': 'gloves', 'color': '#5a4a3a'}],
        'bed': {'shelter': 0}, 'noon': 90, 'sit': 0, 'hours': [4.8, 12.4, 19.5, 22.4],
    }],
}
