"""A planning map (a proposal, nothing of it is in the world yet): Genesis grown like an old town, a square core and
three quarters with walls of their own, the river moved east, the land shaped where the quarters need it. Drawn
over the world as it is now (maps.py), the changes on top.

  LWQ_CONTENT=content LWQ_OUT=maps python3 tools/bake/genesis_plan_map.py
"""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import maps as M

OUT = os.environ['LWQ_OUT']
g = M.places['genesis']
W0, N0, E0, S0 = 420, -560, 1340, 330
m = M.Map(W0, N0, E0, S0, 2.0, 560)
d = m.d

def poly(pts, fill=None, outline=None, width=1): m.poly(pts, fill=fill, outline=outline, width=width)
def wall(pts, closed=True, width=4.0, col=(70, 64, 58)):
    q = pts + ([pts[0]] if closed else [])
    m.line(q, col, width * m.ppm)
def gate(x, z, label=None, dy=-20):
    a, b = m.p(x, z); d.rectangle([a - 9, b - 9, a + 9, b + 9], fill=(240, 230, 200), outline=(40, 40, 40), width=3)
    if label: m.text(x, z, label, 13, col=(30, 30, 30), bold=True, dy=dy)

# --- today, for comparison: the round wall (thin, dashed look) and the river's old bed that is filled
old = g['wall']['points']
for i in range(len(old)):
    a, b = old[i], old[(i + 1) % len(old)]
    m.line([a, b], (255, 255, 255, 150), 2)
OLD_BED = [(905, -355), (960, -318), (1012, -276), (1060, -236), (1100, -196), (1124, -150), (1143, -104), (1162, -62),
           (1176, -20), (1173, 20), (1168, 60)]
m.line(OLD_BED, (150, 100, 50, 200), 30 * m.ppm)
m.text(1110, -150, 'alter Flusslauf\nwird zugeschüttet', 13, col=(110, 60, 20), bold=True)

# --- the new river: from today's bed NW of the town east along the hill's foot, south through the low valley at
# x ~1250, back into today's bed above the sea
NEW_RIVER = [(860, -392), (905, -385), (960, -380), (1040, -380), (1120, -382), (1190, -372), (1236, -340), (1252, -280),
             (1254, -200), (1252, -120), (1246, -50), (1228, 10), (1200, 50), (1172, 80), (1162, 120)]
m.line(NEW_RIVER, (70, 120, 200, 235), 24 * m.ppm)
m.text(1255, -230, 'Fluss\nneu', 15, col=(20, 50, 130), bold=True)

# --- the core: a square wall where the round one stands
CORE = [(554, -200), (1026, -200), (1026, 120), (554, 120)]
poly(CORE, fill=(230, 215, 170, 70))
# --- the quarters
NOBLE = [(554, -200), (1026, -200), (1026, -350), (554, -350)]          # north: raised, the cathedral on its podium
LOWER = [(1026, -350), (1180, -350), (1212, -318), (1222, -50), (1196, 10), (1150, 50), (1026, 50)]   # east: between core and river
HARBOUR = [(580, 126), (1000, 126), (1000, 198), (580, 198)]            # south: down to the shore, piers out to sea
poly(NOBLE, fill=(200, 150, 220, 90)); poly(LOWER, fill=(150, 120, 90, 90)); poly(HARBOUR, fill=(120, 170, 210, 90))
wall([(554, -200), (554, -350), (1026, -350), (1026, -200)], closed=False)   # three sides (the fourth is the core's wall)
wall([(1026, -350), (1180, -350), (1212, -318), (1222, -50), (1196, 10), (1150, 50), (1026, 50)], closed=False)
wall([(580, 120), (580, 198), (1000, 198), (1000, 120)], closed=False, width=3.0)
wall(CORE, width=5.0)

# streets: the main ones gate to centre (shops), and on into the quarters
MAIN = [[(554, -40), (1026, -40)], [(790, -200), (790, 120)]]
for s in MAIN: m.line(s, (230, 170, 40, 220), 12 * m.ppm)
m.line([(790, -206), (790, -270)], (230, 190, 90, 220), 10 * m.ppm)          # to the cathedral's stair
m.line([(1026, -40), (1222, -40)], (200, 170, 110, 220), 9 * m.ppm)          # down into the lower town
m.line([(790, 120), (790, 198)], (200, 170, 110, 220), 9 * m.ppm)            # down to the quay
# cathedral on a podium, the stair before it
a0, b0 = m.p(752, -335); a1, b1 = m.p(828, -280); d.rectangle([a0, b0, a1, b1], fill=(225, 220, 205), outline=(60, 60, 60), width=3)
a0, b0 = m.p(768, -322); a1, b1 = m.p(812, -292); d.rectangle([a0, b0, a1, b1], fill=(150, 140, 160), outline=(40, 40, 40), width=2)
for k in range(8):
    z = -280 + k * 1.6; m.line([(772, z), (808, z)], (90, 90, 90), 2)
m.text(790, -338, 'Kathedrale auf Podest', 14, col=(60, 20, 80), bold=True, dy=28)
# harbour: quay along the shore, piers, ships at anchor, fishers' boats
m.line([(580, 198), (1000, 198)], (110, 100, 90), 4 * m.ppm)
for x in (640, 720, 860, 940):
    m.line([(x, 198), (x, 262)], (150, 110, 60), 5 * m.ppm)
for (x, z) in ((680, 290), (900, 292)):
    a, b = m.p(x, z); d.ellipse([a - 12, b - 36, a + 12, b + 36], fill=(120, 80, 40), outline=(40, 25, 10), width=2)
for (x, z) in ((790, 250), (820, 232), (760, 270)):
    a, b = m.p(x, z); d.ellipse([a - 5, b - 11, a + 5, b + 11], fill=(150, 110, 70), outline=(40, 25, 10))
m.text(790, 312, 'Schiffe vor Anker · Fischerboote', 13, col=(20, 40, 90), bold=True)

# gates
gate(554, -40, 'Westtor (bleibt)', dy=-22)
gate(790, -200, None); gate(1026, -40, None); gate(790, 120, None)

# labels of the quarters and their heights
m.text(790, -235, 'ADELSVIERTEL', 22, col=(90, 30, 110), bold=True)
m.text(660, -255, 'angehoben auf ~11 m\ngroße Adelsgrundstücke\nhochwertige Läden', 13, col=(70, 30, 90))
m.text(1125, -150, 'UNTERSTADT', 22, col=(90, 55, 20), bold=True, dy=60)
m.text(1125, -60, 'abgesenkt auf ~4 m\nHandwerksgrundstücke', 13, col=(80, 50, 20))
m.text(790, 160, 'HAFENVIERTEL', 22, col=(20, 60, 120), bold=True, dy=10)
m.text(690, 150, 'Kai, Stege, Fischer', 13, col=(20, 50, 100))
m.text(790, -60, 'KERNSTADT', 26, col=(80, 60, 20), bold=True, dy=-60)
m.text(700, 40, 'rechtwinklig, 7 m\nLäden an den Hauptstraßen\nHaus-Grundstücke', 13, col=(80, 60, 20))
m.text(480, -20, 'Ställe', 13, col=(110, 30, 20), bold=True)
# what stands in the way
m.circle(1000, -450, 40, outline=(120, 90, 60), fill=(120, 90, 60, 40))
m.text(1000, -450, 'Einhörner ×2\n(jenseits des Flusses)', 12, col=(90, 60, 30), bold=True)

m.scale_and_north(100)
items = [('head', None, 'Vorschlag (noch nicht gebaut)'),
         ('line', (70, 64, 58), 'Neue Mauern (Kernstadt rechtwinklig, Viertel eigene)'),
         ('line', (255, 255, 255), 'Mauer heute (rund)'),
         ('box', (230, 215, 170), 'Kernstadt'), ('box', (200, 150, 220), 'Adelsviertel (Norden)'),
         ('box', (150, 120, 90), 'Unterstadt (Osten)'), ('box', (120, 170, 210), 'Hafenviertel (Süden)'),
         ('line', (230, 170, 40), 'Hauptstraße Tor → Zentrum (Läden)'),
         ('square', (240, 230, 200), 'Tor (Viertel nur über die Kernstadt erreichbar)'),
         ('head', None, 'Gelände'),
         ('line', (70, 120, 200), 'Fluss: neuer Lauf'), ('line', (150, 100, 50), 'Fluss: alter Lauf (zugeschüttet)'),
         ('box', (110, 160, 200), 'Wasser heute')]
y = M.legend(m, m.W + 24, 24, items, 'Genesis – Ausbau (Entwurf)')
m.ptext(m.W + 24, y + 16,
        'Der Fluss bleibt harte Grenze, er wird nur\nverlegt: vom Hügelfuß im Norden nach Osten,\n'
        'dann südlich durch die Senke bei x ≈ 1250\nund oberhalb des Meeres zurück ins alte Bett.\n\n'
        'Höhen: Kernstadt 7 m (wie heute),\nAdelsviertel ~11 m mit Stützmauer,\nUnterstadt ~4 m, Hafen 7 → 2 m zum Kai.\n\n'
        'Unter der Karte liegt die Welt von heute.\nStand: 2026-12-13.', 14)
m.img.save(OUT + '/lwq-genesis-ausbau-entwurf.png', optimize=True)
print('plan', m.img.size)
