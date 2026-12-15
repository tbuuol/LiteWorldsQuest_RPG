"""Two maps of the game world as pictures (for planning, not for the game): the whole world with where everything
lies, and Genesis with the land about it. Everything is read from content/core (ground, zones, places, creatures,
foes, veins); nothing is drawn by hand. North is -z (up), east is +x (right), as the place files say.

  python3 tools/bake/maps.py <content dir> <out dir>
"""
import json, math, os, sys
from PIL import Image, ImageDraw, ImageFont

CONTENT, OUT = (sys.argv[1], sys.argv[2]) if len(sys.argv) > 2 else (os.environ['LWQ_CONTENT'], os.environ['LWQ_OUT'])
R = CONTENT.rstrip('/') + '/core/'
os.makedirs(OUT, exist_ok=True)
F = '/usr/share/fonts/dejavu/'
def font(sz, bold=False): return ImageFont.truetype(F + ('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf'), sz)

meta = json.load(open(R + 'world/ground.json'))
NX, NZ, ST, BASE, SEA = meta['nx'], meta['nz'], meta['step'], meta['base'], meta['sea']
X0, Z0, X1, Z1 = meta['extent']
HB = open(R + 'world/ground.bin', 'rb').read(); LB = open(R + 'world/land.bin', 'rb').read()
KINDS = meta['kinds']
def H(ix, iz):
    ix = min(NX - 1, max(0, ix)); iz = min(NZ - 1, max(0, iz)); i = (iz * NX + ix) * 2
    return BASE + (HB[i] | (HB[i + 1] << 8)) / 100

KIND_COL = {'green': (126, 160, 88), 'valley': (150, 170, 96), 'troll': (128, 128, 104), 'fey': (112, 150, 120),
            'ruins': (150, 140, 112), 'cemetery': (118, 120, 104), 'swamp': (92, 112, 80), 'mountain': (150, 146, 138),
            'road': (178, 156, 118)}

def relief(x0, z0, x1, z1, ppm):
    """the land between (x0, z0) and (x1, z1) at ppm pixels a metre: colour by kind, shaded, water blue"""
    W, Hh = int((x1 - x0) * ppm), int((z1 - z0) * ppm)
    img = Image.new('RGB', (W, Hh)); px = img.load()
    for j in range(Hh):
        z = z0 + j / ppm; fz = (z - Z0) / ST; iz = int(round(fz))
        for i in range(W):
            x = x0 + i / ppm; ix = int(round((x - X0) / ST))
            if not (0 <= ix < NX and 0 <= iz < NZ): px[i, j] = (60, 60, 60); continue
            h = H(ix, iz)
            if h < SEA:
                d = min(1.0, (SEA - h) / 9.0)
                px[i, j] = (int(110 - 60 * d), int(160 - 70 * d), int(200 - 50 * d)); continue
            k = (iz * NX + ix) * 2
            c = KIND_COL.get(KINDS[LB[k]] if LB[k] < len(KINDS) else 'green', KIND_COL['green'])
            road = LB[k + 1] / 255
            if road > 0.25: c = tuple(int(a * (1 - road) + b * road) for a, b in zip(c, KIND_COL['road']))
            if h < SEA + 1.6: s = (SEA + 1.6 - h) / 1.6; c = tuple(int(a * (1 - s) + b * s) for a, b in zip(c, (214, 200, 160)))
            # light from the north-west, with height tint (higher: paler)
            dx = H(ix + 1, iz) - H(ix - 1, iz); dz = H(ix, iz + 1) - H(ix, iz - 1)
            sh = max(0.45, min(1.35, 1 + (-dx * 0.7 - dz * 0.7) / (2 * ST) * 1.6))
            up = min(1.0, max(0.0, h / 300)) * 0.35
            px[i, j] = tuple(min(255, int((a * (1 - up) + 230 * up) * sh)) for a in c)
    return img

class Map:
    def __init__(self, x0, z0, x1, z1, ppm, legend_w):
        self.x0, self.z0, self.ppm = x0, z0, ppm
        land = relief(x0, z0, x1, z1, ppm)
        self.W, self.H = land.size
        self.img = Image.new('RGB', (self.W + legend_w, self.H), (245, 240, 228)); self.img.paste(land, (0, 0))
        self.d = ImageDraw.Draw(self.img, 'RGBA'); self.labels = []
    def p(self, x, z): return ((x - self.x0) * self.ppm, (z - self.z0) * self.ppm)
    def inside(self, x, z, pad=0): a, b = self.p(x, z); return -pad <= a <= self.W + pad and -pad <= b <= self.H + pad
    def text(self, x, z, s, sz=14, col=(20, 20, 20), bold=False, halo=(255, 255, 255, 210), anchor='mm', dy=0):
        a, b = self.p(x, z); f = font(sz, bold)
        self.d.text((a, b + dy), s, font=f, fill=col, anchor=anchor, stroke_width=3, stroke_fill=halo)
    def ptext(self, a, b, s, sz=14, col=(20, 20, 20), bold=False, anchor='la'):
        self.d.text((a, b), s, font=font(sz, bold), fill=col, anchor=anchor)
    def rect(self, r, outline, width=2, fill=None, dash=False):
        a = self.p(r[0], r[1]); b = self.p(r[2], r[3])
        if dash:
            for (u, v), (s, t) in [((a[0], a[1]), (b[0], a[1])), ((b[0], a[1]), (b[0], b[1])), ((b[0], b[1]), (a[0], b[1])), ((a[0], b[1]), (a[0], a[1]))]:
                L = math.hypot(s - u, t - v); n = max(1, int(L / 12))
                for k in range(0, n, 2): self.d.line([(u + (s - u) * k / n, v + (t - v) * k / n), (u + (s - u) * min(n, k + 1) / n, v + (t - v) * min(n, k + 1) / n)], fill=outline, width=width)
            if fill: self.d.rectangle([a, b], fill=fill)
        else: self.d.rectangle([a, b], outline=outline, width=width, fill=fill)
    def circle(self, x, z, r_m, outline, fill=None, width=2, r_px=None):
        a, b = self.p(x, z); r = r_px if r_px is not None else r_m * self.ppm
        self.d.ellipse([a - r, b - r, a + r, b + r], outline=outline, fill=fill, width=width)
    def poly(self, pts, fill=None, outline=None, width=1):
        self.d.polygon([self.p(x, z) for x, z in pts], fill=fill, outline=outline, width=width)
    def line(self, pts, col, width):
        self.d.line([self.p(x, z) for x, z in pts], fill=col, width=int(width), joint='curve')
    def star(self, x, z, r, col):
        a, b = self.p(x, z); pts = []
        for k in range(10):
            ang = -math.pi / 2 + k * math.pi / 5; rr = r if k % 2 == 0 else r * 0.45
            pts.append((a + rr * math.cos(ang), b + rr * math.sin(ang)))
        self.d.polygon(pts, fill=col, outline=(0, 0, 0), width=2)
    def scale_and_north(self, metres):
        x, y = 24, self.H - 40; L = metres * self.ppm
        self.d.rectangle([x - 8, y - 28, x + L + 60, y + 22], fill=(255, 255, 255, 200))
        self.d.line([(x, y), (x + L, y)], fill=(0, 0, 0), width=4)
        for t in (x, x + L / 2, x + L): self.d.line([(t, y - 7), (t, y + 7)], fill=(0, 0, 0), width=2)
        self.ptext(x, y - 26, f'0', 13); self.ptext(x + L, y - 26, f'{metres} m', 13, anchor='ma')
        a, b = self.W - 50, 70
        self.d.polygon([(a, b - 40), (a - 16, b + 8), (a, b - 4), (a + 16, b + 8)], fill=(30, 30, 30))
        self.d.text((a, b + 26), 'N', font=font(22, True), fill=(30, 30, 30), anchor='mm', stroke_width=3, stroke_fill=(255, 255, 255))

# ---------------------------------------------------------------- the data
zones = json.load(open(R + 'world/zones.json'))
creat = json.load(open(R + 'rules/creatures.json'))
foes = json.load(open(R + 'rules/foes.json'))
veins = json.load(open(R + 'world/veins.json'))
places = {}
for pid in json.load(open(R + 'places/index.json'))['places']:
    places[pid] = json.load(open(R + f'places/{pid}.json'))

def place_points(p):
    o = p.get('origin') or [0, 0]; pts = []
    for h in p.get('huts', []): pts.append(h['pos'])
    for q in p.get('props', []): pts.append(q['pos'])
    for n in p.get('npcs', []): pts.append(n['pos'])
    for f in p.get('foes', []): pts.append(f['at'])
    for s in p.get('solids', []):
        a = s if isinstance(s, list) else (s.get('box') or [])
        if len(a) >= 2: pts.append(a[:2])
    if p.get('wall'): pts += p['wall']['points']
    if p.get('ship'): pts.append(p['ship']['at'])
    if p.get('fire'): pts.append(p['fire']['pos'])
    return [(x + o[0], z + o[1]) for x, z in pts]

def place_at(p):
    if p.get('cave') and p['cave'].get('mouth'): return tuple(p['cave']['mouth']['at'])
    if p.get('ship'): return tuple(p['ship']['at'])
    if p.get('fountain'): return tuple(p['fountain']['at'])
    pts = place_points(p)
    if not pts: return None
    xs, zs = [a for a, b in pts], [b for a, b in pts]
    return ((min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2)

CAT = {  # what a place is, for its mark
    'blockshire': 'town', 'genesis': 'town', 'saltwind': 'town',
    'hunters': 'camp', 'lumbercamp': 'camp', 'farm': 'camp', 'wayside': 'camp', 'caravan': 'camp', 'watchtower': 'camp',
    'signs': 'sign', 'stonecircle': 'sight', 'mine': 'mine',
    'raidercamp': 'enemy', 'pirateship': 'enemy', 'goblinvillage': 'enemy', 'mermaidcove': 'enemy',
    'spidercave': 'dungeon'}
CAT_COL = {'town': (40, 70, 170), 'camp': (120, 80, 30), 'sign': (90, 90, 90), 'sight': (110, 60, 150),
           'mine': (80, 80, 80), 'enemy': (190, 30, 30), 'dungeon': (0, 0, 0)}
CAT_NAME = {'town': 'Stadt / Dorf', 'camp': 'Lager, Hof, Gasthaus', 'sign': 'Wegweiser', 'sight': 'Sehenswürdigkeit',
            'mine': 'Mine (Eingang)', 'enemy': 'Feindlicher Ort', 'dungeon': 'Dungeon-Eingang'}
KIND_COLS = {}
PALETTE = [(200, 40, 40), (230, 120, 20), (150, 60, 170), (30, 120, 190), (20, 150, 110), (190, 160, 20),
           (120, 70, 30), (220, 60, 140), (70, 70, 200), (0, 150, 160), (150, 150, 40), (90, 40, 90)]
def kcol(k):
    if k not in KIND_COLS: KIND_COLS[k] = PALETTE[len(KIND_COLS) % len(PALETTE)]
    return KIND_COLS[k]
kname = {k: v.get('name', k) for k, v in creat['kinds'].items()}
fname = {k: v.get('name', k) for k, v in foes.get('kinds', {}).items()}
fname.setdefault('camp_raider', 'Raider')
VEIN_COL = {'stone': (120, 120, 120), 'copper': (200, 110, 50), 'tin': (170, 180, 190), 'iron': (110, 60, 50)}

def mark_place(m, pid, p, big):
    at = place_at(p)
    if not at or not m.inside(*at): return
    cat = CAT.get(pid, 'camp'); col = CAT_COL[cat]; a, b = m.p(*at)
    r = 11 if cat == 'town' else 8
    if cat == 'dungeon':
        m.d.polygon([(a, b - 12), (a - 12, b + 9), (a + 12, b + 9)], fill=(20, 20, 20), outline=(255, 255, 255), width=2)
    elif cat == 'enemy':
        m.d.rectangle([a - r, b - r, a + r, b + r], fill=col, outline=(255, 255, 255), width=2)
    else:
        m.d.ellipse([a - r, b - r, a + r, b + r], fill=col, outline=(255, 255, 255), width=2)
    title = p.get('title') or pid
    m.text(at[0], at[1], title, 18 if cat == 'town' else 15, col=col, bold=True, dy=-24)

def mobs(m, label=True, sz=12):
    for a in creat['areas']:
        x, z = a['at']
        if not m.inside(x, z, 40): continue
        k = a['kind']; boss = creat['kinds'].get(k, {}).get('boss')
        if boss:
            m.star(x, z, 16, (255, 210, 0))
            if label: m.text(x, z, kname[k] + (' (Höhle)' if a.get('y') is not None else ''), sz + 1, col=(120, 60, 0), bold=True, dy=26)
            continue
        c = kcol(k)
        m.circle(x, z, a.get('r', 20), outline=c + (255,), fill=c + (55,), width=2)
        if label: m.text(x, z, f"{kname[k]} ×{a.get('n', 1)}" + (' (Höhle)' if a.get('y') is not None else ''), sz + 1, col=tuple(int(v * 0.6) for v in c), bold=True)
    for pid, p in places.items():   # stationed foes: one ring a place, the bosses as stars
        fs = p.get('foes', [])
        if not fs: continue
        o = p.get('origin') or [0, 0]
        groups = {}
        for f in fs: groups.setdefault(f['kind'], []).append((f['at'][0] + o[0], f['at'][1] + o[1]))
        for k, pts in groups.items():
            boss = foes['kinds'].get(k, {}).get('boss')
            cx = sum(x for x, z in pts) / len(pts); cz = sum(z for x, z in pts) / len(pts)
            if not m.inside(cx, cz, 40): continue
            if boss:
                m.star(cx, cz, 16, (255, 210, 0))
                if label: m.text(cx, cz, fname.get(k, k), sz + 1, col=(120, 60, 0), bold=True, dy=26)
            else:
                for x, z in pts: m.circle(x, z, 0, outline=(150, 0, 0), fill=(220, 40, 40), width=1, r_px=max(2, 1.2 * m.ppm))

def veins_and_revives(m, label_rev=True):
    for v in (veins if isinstance(veins, list) else veins.get('veins', [])):
        x, z = v['at']
        if not m.inside(x, z): continue
        a, b = m.p(x, z); c = VEIN_COL.get(v['kind'], (100, 100, 100))
        m.d.polygon([(a, b - 6), (a + 6, b), (a, b + 6), (a - 6, b)], fill=c, outline=(0, 0, 0))
    for r in zones['revives']:
        x, z = r['at']
        if not m.inside(x, z): continue
        a, b = m.p(x, z)
        m.d.rectangle([a - 2, b - 9, a + 2, b + 9], fill=(255, 255, 255), outline=(0, 120, 0))
        m.d.rectangle([a - 7, b - 5, a + 7, b - 1], fill=(255, 255, 255), outline=(0, 120, 0))

def legend(m, x, y, items, title):
    m.ptext(x, y, title, 22, bold=True); y += 36
    for kind, col, text in items:
        if kind == 'head': y += 8; m.ptext(x, y, text, 16, bold=True); y += 26; continue
        if kind == 'circle': m.d.ellipse([x, y, x + 18, y + 18], fill=col, outline=(255, 255, 255), width=2)
        elif kind == 'square': m.d.rectangle([x, y, x + 18, y + 18], fill=col, outline=(255, 255, 255), width=2)
        elif kind == 'tri': m.d.polygon([(x + 9, y), (x, y + 18), (x + 18, y + 18)], fill=col)
        elif kind == 'star':
            pts = [(x + 9 + 10 * math.cos(-math.pi / 2 + k * math.pi / 5) * (1 if k % 2 == 0 else 0.45), y + 9 + 10 * math.sin(-math.pi / 2 + k * math.pi / 5) * (1 if k % 2 == 0 else 0.45)) for k in range(10)]
            m.d.polygon(pts, fill=col, outline=(0, 0, 0))
        elif kind == 'ring': m.d.ellipse([x, y, x + 18, y + 18], outline=col, fill=col + (55,), width=2)
        elif kind == 'diamond': m.d.polygon([(x + 9, y), (x + 18, y + 9), (x + 9, y + 18), (x, y + 9)], fill=col, outline=(0, 0, 0))
        elif kind == 'dot': m.d.ellipse([x + 5, y + 5, x + 13, y + 13], fill=col)
        elif kind == 'line': m.d.line([(x, y + 9), (x + 18, y + 9)], fill=col, width=6)
        elif kind == 'box': m.d.rectangle([x, y + 2, x + 18, y + 16], fill=col, outline=(40, 40, 40))
        elif kind == 'dash': m.d.line([(x, y + 9), (x + 7, y + 9)], fill=col, width=3); m.d.line([(x + 11, y + 9), (x + 18, y + 9)], fill=col, width=3)
        elif kind == 'cross': m.d.rectangle([x + 7, y, x + 11, y + 18], fill=(255, 255, 255), outline=(0, 120, 0)); m.d.rectangle([x + 2, y + 4, x + 16, y + 8], fill=(255, 255, 255), outline=(0, 120, 0))
        m.ptext(x + 28, y, text, 15); y += 26
    return y

def world_map():
    PPM = 1.0
    m = Map(X0, Z0, X1, Z1, PPM, 560)
    for zn in zones['zones']:   # the named stretches (a cave's zone lies under the land: drawn dashed)
        r = zn['rect']; under = zn.get('y') is not None
        m.rect(r, outline=(255, 255, 255, 200), width=2, dash=True)
        if not under and zn['id'] not in ('blockshire', 'raider_camp', 'pirate_ship', 'saltwind', 'genesis'):
            m.text((r[0] + r[2]) / 2, r[1] + 16, zn['name'], 20, col=(40, 40, 40), bold=True, halo=(255, 255, 255, 170))
    mobs(m)
    veins_and_revives(m)
    for pid, p in places.items(): mark_place(m, pid, p, True)
    # planned (Fassung 3 of the rune plan): not built yet
    plan = [((1500, 80), 'geplant: Mausoleum → Unterweltriss (Skelettdrache)'), ((1150, -560), 'geplant: Einhorn-Boss (Mondschrein)')]
    for (x, z), s in plan:
        a, b = m.p(x, z)
        m.d.polygon([(a, b - 12), (a - 12, b + 9), (a + 12, b + 9)], fill=None, outline=(20, 20, 20), width=3)
        m.text(x, z, s, 14, col=(60, 60, 60), bold=True, dy=24)
    m.scale_and_north(500)
    items = [('head', None, 'Orte')] + [('circle' if c in ('town', 'camp', 'sign', 'sight', 'mine') else 'square' if c == 'enemy' else 'tri', CAT_COL[c], CAT_NAME[c]) for c in ('town', 'camp', 'sight', 'sign', 'mine', 'enemy', 'dungeon')]
    items += [('head', None, 'Gegner'), ('star', (255, 210, 0), 'Boss'), ('dot', (220, 40, 40), 'Stationierter Feind (Räuber, Piraten, Sirenen …)')]
    items += [('head', None, 'Wesen-Gebiete (Kreis = Streifgebiet)')] + [('ring', kcol(k), kname[k]) for k in KIND_COLS]
    items += [('head', None, 'Sonstiges'), ('diamond', VEIN_COL['stone'], 'Erzader: Stein'), ('diamond', VEIN_COL['copper'], 'Erzader: Kupfer'),
              ('diamond', VEIN_COL['tin'], 'Erzader: Zinn'), ('diamond', VEIN_COL['iron'], 'Erzader: Eisen'), ('cross', None, 'Aufwachort nach dem Tod'),
              ('dash', (255, 255, 255), 'Gebiet (Name im Spiel)'), ('box', KIND_COL['road'], 'Weg')]
    items += [('head', None, 'Gelände'), ('box', (110, 160, 200), 'Wasser (Meer, Fluss)'), ('box', KIND_COL['green'], 'Grünland'), ('box', KIND_COL['fey'], 'Feenland'),
              ('box', KIND_COL['troll'], 'Trollland'), ('box', KIND_COL['cemetery'], 'Friedhof'), ('box', KIND_COL['swamp'], 'Sumpf'), ('box', KIND_COL['mountain'], 'Gebirge')]
    y = legend(m, m.W + 24, 24, items, 'LiteWorldsQuest – Weltkarte')
    m.ptext(m.W + 24, y + 16, 'Norden oben (−z), Osten rechts (+x).\nRäuber greifen nachts (20–6 Uhr) Blockshire an.\nHöhle: Gebiete unter der Erde (gestrichelt).\nStand: 2026-12-13, aus den Spieldaten erzeugt.', 14)
    m.img.save(OUT + '/lwq-weltkarte.png', optimize=True)
    print('world', m.img.size)


def genesis_map():
    g = places['genesis']
    cx, cz = g['fountain']['at']
    def first_water(dx, dz):
        for r in range(0, 3000, 2):
            x, z = cx + dx * r, cz + dz * r; ix, iz = int(round((x - X0) / ST)), int(round((z - Z0) / ST))
            if not (0 <= ix < NX and 0 <= iz < NZ): return r
            if H(ix, iz) < SEA: return r
    sea_s, river_e = first_water(0, 1), first_water(1, 0)
    south, east = cz + sea_s + 40, cx + river_e + 60          # a strip of the sea, the far bank of the river
    north, west = cz - (south - cz), cx - (east - cx)          # as far to the north and west as the sea and the river lie south and east
    # ... and wherever the town itself reaches further (its quarters, the podium, the piers, the cogs): 40 m beyond it
    ext = [tuple(q) for q in g['wall']['points']] + [tuple(q) for w in g.get('walls', []) for q in w['points']] + [tuple(q) for qu in g.get('quarters', []) for q in qu['poly']]
    ext += [(d['rect'][i], d['rect'][j]) for d in g.get('docks', []) for i, j in ((0, 1), (2, 3))]
    ext += [(a['at'][0] + sx * a.get('len', 22) / 2, a['at'][1] + sz * a.get('len', 22) / 2) for a in g.get('anchored', []) for sx in (-1, 1) for sz in (-1, 1)]
    ext += [(h['podium']['rect'][i], h['podium']['rect'][j]) for h in g.get('halls', []) if h.get('podium') for i, j in ((0, 1), (2, 3))]
    west, north = min(west, min(x for x, _ in ext) - 40), min(north, min(z for _, z in ext) - 40)
    east, south = max(east, max(x for x, _ in ext) + 40), max(south, max(z for _, z in ext) + 40)
    PPG = 2.5
    m = Map(west, north, east, south, PPG, 560)
    QCOL = {'core': (235, 225, 195, 70), 'noble': (190, 160, 215, 80), 'lower': (170, 190, 215, 80), 'harbour': (180, 215, 220, 80)}
    for qu in g.get('quarters', []): m.poly([tuple(q) for q in qu['poly']], fill=QCOL.get(qu['id'], (220, 220, 220, 60)))
    # what lies about the town: other places, creatures, foes
    mobs(m, sz=13)
    veins_and_revives(m)
    # the wall and its towers, the streets, the squares, the plots, the halls
    streets = g.get('streets', [])
    for s in streets:
        w = s.get('width', 6) * PPG
        m.line(s['pts'], (200, 185, 150) if s.get('kind') != 'main' else (230, 200, 120), w)
    for s in streets:
        if s.get('kind') == 'main':
            m.line(s['pts'], (230, 170, 40, 150), s.get('width', 12) * PPG)
    for q in g.get('squares', []): m.circle(q['at'][0], q['at'][1], q['r'], outline=(150, 130, 90), fill=(215, 200, 160))
    PLOT_COL = {'home': (120, 170, 110), 'workshop': (110, 140, 200), 'large': (200, 120, 200), 'shop': (240, 170, 60), 'noble': (160, 100, 190)}
    def turned(c, hw, hd, deg):
        a = math.radians(deg); co, si = math.cos(a), math.sin(a)
        return [(c[0] + lx * co + lz * si, c[1] - lx * si + lz * co) for lx, lz in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]
    # the harbour: the piers, the cogs at anchor; the blocks (the quay's edge, the ramps' cheeks, the podium's parapet)
    for d in g.get('docks', []):
        x0, z0, x1, z1 = d['rect']; m.poly([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], fill=(150, 110, 70), outline=(70, 50, 30), width=1)
    for an in g.get('anchored', []):
        L = an.get('len', 22); a = math.radians(an.get('deg', 0)); co, si = math.cos(a), math.sin(a)
        hull = [(0, -L / 2), (2.6, -L / 4), (3, L / 4), (2.2, L / 2), (-2.2, L / 2), (-3, L / 4), (-2.6, -L / 4)]
        m.poly([(an['at'][0] + lx * co + lz * si, an['at'][1] - lx * si + lz * co) for lx, lz in hull], fill=(120, 80, 45), outline=(40, 25, 10), width=2)
    for h in g.get('halls', []):
        if h.get('podium'):
            x0, z0, x1, z1 = h['podium']['rect']; m.poly([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], fill=(200, 195, 185), outline=(90, 85, 80), width=2)
            if h.get('stair'):
                x0, z0, x1, z1 = h['stair']['rect']; m.poly([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], fill=(225, 220, 210), outline=(90, 85, 80), width=1)
                for k in range(1, 8): zz = z0 + (z1 - z0) * k / 8; m.line([(x0, zz), (x1, zz)], (150, 145, 135), 1)
            m.poly(turned(h['c'], 22, 15, h.get('deg', 0)), fill=(150, 60, 40), outline=(255, 255, 255), width=2)
    for pl in g['plots']:
        a = math.radians(pl.get('deg', 0)); c, s = math.cos(a), math.sin(a); hw, hd = pl['w'] / 2, pl['d'] / 2
        pts = [(pl['c'][0] + lx * c + lz * s, pl['c'][1] - lx * s + lz * c) for lx, lz in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]
        m.poly(pts, fill=PLOT_COL.get(pl['kind'], (180, 180, 180)) + (230,), outline=(60, 60, 60), width=1)
    wp = g['wall']['points']
    m.line(wp + [wp[0]], (90, 85, 80), g['wall'].get('thick', 3) * PPG + 2)
    for t in g['wall'].get('towers', []): m.circle(t['at'][0], t['at'][1], t.get('r', 4), outline=(40, 40, 40), fill=(120, 115, 108), width=2)
    for w in g.get('walls', []):
        m.line([tuple(q) for q in w['points']], (110, 105, 98), w.get('thick', 2.5) * PPG + 2)
        for t in w.get('towers', []): m.circle(t['at'][0], t['at'][1], t.get('r', 3.5), outline=(40, 40, 40), fill=(140, 135, 128), width=2)
    for b in g.get('blocks', []):
        m.poly(turned(b['box'][:2], b['box'][2], b['box'][3], b['box'][4] if len(b['box']) > 4 else 0), fill=(105, 100, 95), outline=None)
    m.circle(g['fountain']['at'][0], g['fountain']['at'][1], g['fountain']['r'], outline=(40, 70, 120), fill=(110, 160, 210), width=2)
    HALL = {'townhall': 'Rathaus (Grundstücke)', 'guild': 'Abenteurergilde (Tagesaufträge)', 'stables': 'Ställe', 'cathedral': 'Kathedrale'}
    for h in g.get('halls', []):
        if not h.get('podium'): a, b = m.p(*h['c']); m.d.rectangle([a - 12, b - 12, a + 12, b + 12], fill=(150, 60, 40), outline=(255, 255, 255), width=2)
        m.text(h['c'][0], h['c'][1], HALL.get(h['kind'], h['kind']), 15, col=(110, 30, 20) if not h.get('podium') else (255, 255, 255), bold=True,
               dy=0 if h.get('podium') else -24 if h['kind'] != 'guild' else 24, halo=(90, 30, 20, 220) if h.get("podium") else (255, 255, 255, 210))
    for qu in g.get('quarters', []):
        if qu['id'] == 'core': continue
        xs, zs = [q[0] for q in qu['poly']], [q[1] for q in qu['poly']]
        m.text((min(xs) + max(xs)) / 2 + (0 if qu['id'] != 'noble' else -150), min(zs) + 14 if qu['id'] != 'harbour' else max(zs) - 6, {'noble': 'Adelsviertel', 'lower': 'Unterstadt', 'harbour': 'Hafenviertel'}.get(qu['id'], qu['name']), 18, col=(50, 40, 70), bold=True)
    for hu in g.get('huts', []):
        a, b = m.p(*hu['pos']); m.d.rectangle([a - 5, b - 5, a + 5, b + 5], fill=(170, 120, 70), outline=(60, 40, 20))
    for gt in g['wall'].get('gates', []): m.text(gt['at'][0], gt['at'][1], 'Tor', 14, col=(30, 30, 30), bold=True)   # only the core's wall has gates
    for pid, p in places.items():
        if pid != 'genesis': mark_place(m, pid, p, False)
    m.text(cx, cz + 40, 'Brunnenplatz', 14, col=(30, 50, 90), bold=True)
    m.text(cx + river_e + 20, cz - 150, 'Fluss', 18, col=(20, 60, 120), bold=True)
    m.text(cx, cz + sea_s + 25, 'Meer', 18, col=(20, 60, 120), bold=True)
    m.scale_and_north(100)
    nums = g.get('numbers', {})
    items = [('head', None, 'Stadt'), ('line', (90, 85, 80), f"Stadtmauer ({nums.get('wall_m', '?')} m, {nums.get('towers', '?')} Türme, 4 Tore)"),
             ('line', (230, 170, 40), 'Hauptstraße Tor → Zentrum (Läden geplant)'), ('line', (200, 185, 150), 'Straße / Gasse'),
             ('circle', (215, 200, 160), 'Platz'), ('square', (150, 60, 40), 'Halle'), ('box', (170, 120, 70), 'Hütte (Unterkunft)')]
    items += [('head', None, f"Grundstücke ({len(g['plots'])})")]
    cnt = {}
    for pl in g['plots']: cnt[pl['kind']] = cnt.get(pl['kind'], 0) + 1
    PN = {'home': 'Haus', 'workshop': 'Werkstatt', 'large': 'groß (fällt weg)', 'shop': 'Laden', 'noble': 'Adel (tBTC)'}
    items += [('box', PLOT_COL.get(k, (180, 180, 180)), f'{PN.get(k, k)}: {n}') for k, n in sorted(cnt.items(), key=lambda a: -a[1])]
    QN = {'core': 'Kernstadt', 'noble': 'Adelsviertel', 'lower': 'Unterstadt', 'harbour': 'Hafenviertel'}
    items += [('head', None, 'Je Viertel')]
    for qu in g.get('quarters', []):
        c = {}
        for pl in g['plots']:
            if pl.get('quarter') == qu['id']: c[pl['kind']] = c.get(pl['kind'], 0) + 1
        items += [('box', QCOL.get(qu['id'], (220, 220, 220))[:3], f"{QN.get(qu['id'], qu['name'])} ({sum(c.values())}): " + ', '.join(f'{PN.get(k, k).split(' (')[0]} {n}' for k, n in sorted(c.items(), key=lambda a: -a[1])))]
    items += [('head', None, 'Bauten'), ('line', (110, 105, 98), f"Viertelmauern ({nums.get('quarter_walls_m', '?')} m, {nums.get('quarter_towers', '?')} Türme)"),
              ('box', (200, 195, 185), 'Podest und Treppe der Kathedrale'), ('box', (150, 110, 70), 'Stege'), ('box', (120, 80, 45), 'Kogge vor Anker'),
              ('box', (105, 100, 95), 'Kaikante, Rampenwangen, Brüstungen')]
    items += [('head', None, 'Umgebung'), ('star', (255, 210, 0), 'Boss'), ('dot', (220, 40, 40), 'Stationierter Feind'),
              ('diamond', VEIN_COL['stone'], 'Erzader'), ('cross', None, 'Aufwachort'), ('box', (110, 160, 200), 'Wasser')]
    items += [('ring', kcol(k), kname[k]) for k in KIND_COLS if any(m.inside(*a['at'], 40) and a['kind'] == k for a in creat['areas'])]
    y = legend(m, m.W + 24, 24, items, 'Genesis und Umgebung')
    m.ptext(m.W + 24, y + 16, f'Grenzen: Süden das Meer ({sea_s} m vom\nBrunnen), Osten der Fluss ({river_e} m);\nNorden und Westen gleich weit.\nNorden oben (−z), Osten rechts (+x).\nStand: 2026-12-13, aus den Spieldaten erzeugt.', 14)
    m.img.save(OUT + '/lwq-genesis-karte.png', optimize=True)
    print('genesis', m.img.size, 'bounds', round(west), round(north), round(east), round(south), 'sea', sea_s, 'river', river_e)


if __name__ == '__main__':
    world_map(); genesis_map()
