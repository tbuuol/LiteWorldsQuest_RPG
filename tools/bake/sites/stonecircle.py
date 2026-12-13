"""The stone circle (the old game's place `stonecircle`): nine standing stones on a ring of 8 m about [380, -150],
each with its broad face to the middle, of differing heights. Nobody lives there. Baked by tools/bake/site.py."""
import math
C, R, N = [380, -150], 8, 9
H = [2.9, 2.3, 3.2, 2.5, 2.1, 3.0, 2.6, 2.2, 2.8]
SITE = {
    'id': 'stonecircle', 'title': 'Stone Circle', 'origin': [0, 0],
    'note': "the old game's stone circle; baked by tools/bake/site.py from tools/bake/sites/stonecircle.py",
    'props': [{'kind': 'standing_stone', 'pos': [round(C[0] + R * math.sin(math.tau * i / N), 2), round(C[1] + R * math.cos(math.tau * i / N), 2)],
               'rot': round(360 * i / N, 1), 'h': H[i]} for i in range(N)],
}
