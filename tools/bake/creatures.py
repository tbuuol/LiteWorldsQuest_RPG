"""Bakes the creatures of the Greenwood and checks where they live.

    blender -b --factory-startup --disable-autoexec -noaudio --python tools/bake/creatures.py     the models, then the check
    python3 tools/bake/creatures.py            only the check of content/core/rules/creatures.json (aborts on a bad area)
    python3 tools/bake/creatures.py find       proposes areas (prints them; the rules file is written by hand)
    python3 tools/bake/creatures.py slim       packs the baked files anew (the bake does it itself)

THE MODELS (content/core/creatures/<model>.glb and creatures.json beside them): free models with their own clips, taken
as they are (CC0; each source and its licence note lie in SRC/<name>/, outside the repository: downloaded files are
not trusted, Blender runs without their scripts). What is done to them here: only the clips the game plays are kept
and named idle, walk, run, attack, hit, die (a clip the model has not is left out: no copy of another one is made); the
flat colours of the model's materials become colours of the corners, so one model is one mesh with one material (one
draw call); it is scaled to its real size, stands with its feet on y = 0 and looks along +z.
creatures.json: {model: {height, length, width, tris, clips: {clip: {dur, impact (attack: when the bite lands),
speed (walk, run: metres per second over the ground at scale 1, measured at the feet while they stand)}}, source, licence}}.

THE AREAS (content/core/rules/creatures.json, "areas": [{kind, at: [x, z], r, n}], world metres): each lies on land,
on mostly gentle ground, wolves and spiders among trees, away from the village and its raid field, apart from each other.
"""
import os, sys, json, math, struct

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'content', 'core', 'creatures')
RULES = os.path.join(ROOT, 'content', 'core', 'rules')
SRC = os.environ.get('CREATURES_SRC', '/work/creatures-src')
try:
    import bpy
except ImportError:
    bpy = None

# model: where it comes from, how big it is made (the height of a bone's head, or the width over all, in metres), which
# of its clips is which, the bones of its feet (their stride gives the walk's speed) and what reaches out in a bite
MODELS = {
    'wolf': dict(src='wolf_a', size=('bone', 'Torso3', 0.75),   # the back over the shoulders: 0.75 m (the withers a little above)
                 clips={'idle': 'Idle', 'walk': 'Walk', 'run': 'Gallop', 'attack': 'Attack', 'hit': 'Idle_HitReact_Left', 'die': 'Death'},
                 feet=['FF.L', 'FF.R', 'FFB.L', 'FFB.R'], reach=['Head'],
                 source='https://poly.pizza/m/P1gU3Qkr9r (Wolf, by Quaternius)'),
    'spider': dict(src='spider', size=('width', None, 1.5),     # 1.5 m across the legs (0.5 m high)
                   clips={'idle': 'Spider_Idle', 'walk': 'Spider_Walk', 'attack': 'Spider_Attack', 'die': 'Spider_Death'},
                   feet=['FrontFoot.L', 'FrontFoot2.R', 'BackFoot.L', 'BackFoot.R', 'MidFrontFoot.L', 'MidFrontFoot.R', 'MidBackFoot.L', 'MidBackFoot.R'],
                   reach=['Head', 'FrontFoot.L', 'FrontFoot2.R'],
                   source='https://poly.pizza/m/yRYJiAJyiM (Spider, by Quaternius)'),
}
CLIP_NAMES = ('idle', 'walk', 'run', 'attack', 'hit', 'die')


def bake_model(name, M):
    from mathutils import Vector
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, M['src'], 'model.glb'))
    rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    for o in list(bpy.data.objects):   # the importer's bone shape and the bones' end marks
        if o is not rig and not (o.type == 'MESH' and o.parent is rig):
            if o is rig.parent: continue
            bpy.data.objects.remove(o)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    ad = rig.animation_data
    for t in list(ad.nla_tracks): ad.nla_tracks.remove(t)

    def use(act):
        ad.action = act
        if act and hasattr(ad, 'action_slot') and act.slots: ad.action_slot = act.slots[0]

    def action(lib):
        hits = [a for a in bpy.data.actions if a.name == lib or a.name.endswith('|' + lib)]
        return sorted(hits, key=lambda a: len(a.name))[-1] if hits else None

    def bounds():
        dg = bpy.context.evaluated_depsgraph_get()
        lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
        for m in meshes:
            e = m.evaluated_get(dg); me = e.to_mesh()
            for v in me.vertices:
                w = e.matrix_world @ v.co
                for i in range(3): lo[i] = min(lo[i], w[i]); hi[i] = max(hi[i], w[i])
            e.to_mesh_clear()
        return lo, hi
    head = lambda b: rig.matrix_world @ rig.pose.bones[b].head

    acts = {c: action(lib) for c, lib in M['clips'].items()}
    missing = [c for c in CLIP_NAMES if not acts.get(c)]
    acts = {c: a for c, a in acts.items() if a}
    # its size: as it stands in the first moment of its idle
    use(acts['idle']); scene.frame_set(int(acts['idle'].frame_range[0]))
    lo, hi = bounds()
    how, bone, want = M['size']
    k = want / (head(bone).z if how == 'bone' else hi.x - lo.x)
    rig.scale = rig.scale * k
    bpy.context.view_layer.update(); scene.frame_set(scene.frame_current)
    lo, hi = bounds()
    rig.location.z -= lo.z
    bpy.context.view_layer.update(); scene.frame_set(scene.frame_current)
    lo, hi = bounds()
    # it looks along -y here (+z in the file): the head lies before the body's middle
    assert head('Head').y < (lo.y + hi.y) / 2 - 0.02 * (hi.y - lo.y) or name == 'spider' and head('Head').y < head('Abdomen').y, 'which way does it look?'
    info = {'height': round(hi.z, 3), 'length': round(hi.y - lo.y, 3), 'width': round(hi.x - lo.x, 3), 'clips': {}}

    for c, a in acts.items():
        f0, f1 = int(a.frame_range[0]), int(a.frame_range[1])
        use(a)
        rec = {'dur': round((f1 - f0) / fps, 3)}
        tracks = {b: [] for b in set(M['feet'] + M['reach'])}
        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            for b in tracks: tracks[b].append(head(b).copy())
        if c in ('walk', 'run'):
            # the ground's speed under it: how fast the feet go back while they stand (the lowest third of their lift)
            v = []
            for b in M['feet']:
                p = tracks[b]; zs = [q.z for q in p]; low = min(zs) + (max(zs) - min(zs)) / 3
                v += [(p[i + 1].y - p[i].y) * fps for i in range(len(p) - 1) if p[i].z <= low and p[i + 1].z <= low and p[i + 1].y > p[i].y]
            if v: rec['speed'] = round(sum(v) / len(v), 2)
        if c == 'attack':
            # the bite lands when what reaches out is furthest ahead (of where it began)
            best = max(((tracks[b][0].y - tracks[b][i].y, i) for b in M['reach'] for i in range(len(tracks[b]))))
            rec['impact'] = round(best[1] / fps, 3); rec['reach'] = round(best[0], 3)
        info['clips'][c] = rec

    # one mesh, one material: the materials' flat colours go to the corners
    bpy.ops.object.select_all(action='DESELECT')
    for m in meshes: m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    mesh = bpy.context.view_layer.objects.active
    me = mesh.data
    cols = []
    for mt in me.materials:
        bsdf = mt.node_tree.nodes.get('Principled BSDF') if mt and mt.node_tree else None
        cols.append(tuple(bsdf.inputs['Base Color'].default_value) if bsdf else (0.5, 0.5, 0.5, 1.0))
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for poly in me.polygons:
        for li in poly.loop_indices: ca.data[li].color = cols[poly.material_index]
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = me.color_attributes.find('Color')
    one = bpy.data.materials.new(name)
    one.use_nodes = True
    nt = one.node_tree; bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.9; bsdf.inputs['Metallic'].default_value = 0.0
    cn = nt.nodes.new('ShaderNodeVertexColor'); cn.layer_name = 'Color'
    nt.links.new(cn.outputs['Color'], bsdf.inputs['Base Color'])
    me.materials.clear(); me.materials.append(one)
    for poly in me.polygons: poly.material_index = 0
    info['tris'] = sum(len(p.vertices) - 2 for p in me.polygons)

    # the clips, each a track of its name; every other action goes
    use(None)
    for c, a in acts.items():
        tr = ad.nla_tracks.new(); tr.name = c
        st = tr.strips.new(c, int(a.frame_range[0]), a)
        if hasattr(st, 'action_slot') and a.slots: st.action_slot = a.slots[0]
    keep = set(acts.values())
    for a in list(bpy.data.actions):
        if a not in keep: bpy.data.actions.remove(a)
    if rig.parent:
        mw = rig.matrix_world.copy(); par = rig.parent; rig.parent = None; rig.matrix_world = mw
        bpy.data.objects.remove(par)
    bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); mesh.select_set(True)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=True,
                              export_animation_mode='NLA_TRACKS', export_yup=True, export_skins=True,
                              export_optimize_animation_size=True, export_vertex_color='MATERIAL', export_texcoords=False)
    info['bytes'] = slim(path)
    info.update(source=M['source'], licence='CC0')
    lic = os.path.join(SRC, M['src'], 'LICENCE.txt')
    if os.path.exists(lic):
        open(os.path.join(OUT, name + '.licence.txt'), 'w').write(open(lic).read()); os.chmod(os.path.join(OUT, name + '.licence.txt'), 0o644)
    print(f'MODEL {name}: scale {k:.4f}, {info["height"]} m high, {info["length"]} long, {info["width"]} wide, {info["tris"]} triangles, '
          f'{os.path.getsize(path)} bytes; clips {info["clips"]}; missing {missing}')
    return info


def slim(path):
    """Makes a baked file smaller without changing what it shows: animation channels that only repeat the bone's rest
    (most translations and scales) go; corner colours and skin weights are kept as bytes; the data is packed anew."""
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); bin_ = b[20 + n + 8:]
    COMP = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}
    WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
    def read(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; w = WIDTH[a['type']]
        fmt = '<%d%s' % (a['count'] * w, COMP[a['componentType']])
        assert not v.get('byteStride') or v['byteStride'] == struct.calcsize('<%d%s' % (w, COMP[a['componentType']]))
        flat = struct.unpack_from(fmt, bin_, v.get('byteOffset', 0) + a.get('byteOffset', 0))
        return [flat[k:k + w] for k in range(0, len(flat), w)]
    REST = {'translation': (0.0, 0.0, 0.0), 'scale': (1.0, 1.0, 1.0), 'rotation': (0.0, 0.0, 0.0, 1.0)}
    dropped = 0
    for an in j['animations']:
        keep = []
        for c in an['channels']:
            p = c['target']['path']; rest = j['nodes'][c['target']['node']].get(p, REST.get(p))
            vals = read(an['samplers'][c['sampler']]['output'])
            if rest is not None and all(abs(x - r) < 1e-5 for v in vals for x, r in zip(v, rest)): dropped += 1
            else: keep.append(c)
        used = sorted({c['sampler'] for c in keep})
        for c in keep: c['sampler'] = used.index(c['sampler'])
        an['samplers'] = [an['samplers'][i] for i in used]; an['channels'] = keep
    # every accessor still used, written anew (one view each)
    out = bytearray(); views = []; accs = []; done = {}
    def put(i, target=None, as_bytes=None):
        key = (i, as_bytes)
        if key in done: return done[key]
        a = dict(j['accessors'][i]); rows = read(i)
        if as_bytes == 'colour' and a['componentType'] == 5126:
            rows = [tuple(min(255, max(0, round(x * 255))) for x in (r + (1.0,))[:4]) for r in rows]
            a.update(componentType=5121, normalized=True, type='VEC4'); a.pop('min', None); a.pop('max', None)
        if as_bytes == 'weights' and a['componentType'] == 5126:
            q = []
            for r in rows:
                t = sum(r) or 1.0; w = [round(x / t * 255) for x in r]
                w[w.index(max(w))] += 255 - sum(w); q.append(tuple(w))
            rows = q; a.update(componentType=5121, normalized=True); a.pop('min', None); a.pop('max', None)
        data = struct.pack('<%d%s' % (len(rows) * len(rows[0]), COMP[a['componentType']]), *[x for r in rows for x in r])
        while len(out) % 4: out.append(0)
        v = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(data)}
        if target: v['target'] = target
        out.extend(data); views.append(v)
        a['bufferView'] = len(views) - 1; a.pop('byteOffset', None); accs.append(a)
        done[key] = len(accs) - 1
        return done[key]
    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: put(v, 34962, 'colour' if k == 'COLOR_0' else 'weights' if k == 'WEIGHTS_0' else None) for k, v in p['attributes'].items()}
            if 'indices' in p: p['indices'] = put(p['indices'], 34963)
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s: s['inverseBindMatrices'] = put(s['inverseBindMatrices'])
    for an in j['animations']:
        for s in an['samplers']: s['input'] = put(s['input']); s['output'] = put(s['output'])
    assert not j.get('images') and not j.get('textures'), 'a model with pictures: pack them too'
    j['accessors'] = accs; j['bufferViews'] = views
    while len(out) % 4: out.append(0)
    j['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    blob = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(out)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + bytes(out)
    open(path, 'wb').write(blob); os.chmod(path, 0o644)
    print(f'SLIM {os.path.basename(path)}: {len(b)} -> {len(blob)} bytes, {dropped} resting channels dropped')
    return len(blob)


# ---- where they live -------------------------------------------------------------------------------------------
VILLAGE = (0.0, 0.0)            # Blockshire's middle (its place file: origin [0, 0])
FAR = (120.0, 400.0)            # an area's middle lies this far from the village
RADIUS = (25.0, 40.0)
COUNT = (3, 5)
AREAS = (5, 7)
RAID = (-55.0, 10.0, 55.0, 110.0)   # the field before the main gate where the raiders come (x0, z0, x1, z1): no area reaches into it
KEEP = 90.0                     # nothing of an area nearer to the village's middle than this
DRY = 0.5                       # the ground of an area lies this far above the sea (m) ...
GENTLE = (0.45, 0.8)            # ... and at least this share of it rises no more than 0.45 m per m
WOOD = {'wolf': 8, 'spider': 8, 'boar': 2}   # trees in the area, at least (boars: a wood's edge or a clearing)

_w = {}
def world():
    if not _w:
        from array import array
        W, F = os.path.join(ROOT, 'content', 'core', 'world'), os.path.join(ROOT, 'content', 'core', 'flora')
        g = json.load(open(os.path.join(W, 'ground.json')))
        h = array('H'); h.fromfile(open(os.path.join(W, 'ground.bin'), 'rb'), g['nx'] * g['nz'])
        fl = json.load(open(os.path.join(F, 'flora.json')))
        trees = [(x / 10, z / 10) for x, z, _s, _k in struct.iter_unpack('<hhBB', open(os.path.join(F, fl['trees']['file']), 'rb').read())]
        _w.update(g=g, h=h, trees=trees)
    return _w

def ground_at(x, z):
    w = world(); g = w['g']; st = g['step']
    fx, fz = (x - g['extent'][0]) / st, (z - g['extent'][1]) / st
    ix, iz = min(max(int(fx), 0), g['nx'] - 2), min(max(int(fz), 0), g['nz'] - 2)
    tx, tz = fx - ix, fz - iz
    v = lambda i, j: g['base'] + w['h'][j * g['nx'] + i] / 100.0
    return (v(ix, iz) * (1 - tx) + v(ix + 1, iz) * tx) * (1 - tz) + (v(ix, iz + 1) * (1 - tx) + v(ix + 1, iz + 1) * tx) * tz

def measure(x, z, r):
    """an area's ground: its lowest point over the sea, the share of gentle ground, the trees in it"""
    g = world()['g']; lowest, gentle, n = 1e9, 0, 0
    s = 4.0
    i = -r
    while i <= r:
        j = -r
        while j <= r:
            if i * i + j * j <= r * r:
                px, pz = x + i, z + j
                y = ground_at(px, pz); lowest = min(lowest, y - g['sea'])
                slope = math.hypot(ground_at(px + 1, pz) - ground_at(px - 1, pz), ground_at(px, pz + 1) - ground_at(px, pz - 1)) / 2
                gentle += slope <= GENTLE[0]; n += 1
            j += s
        i += s
    trees = sum(1 for tx, tz in world()['trees'] if (tx - x) ** 2 + (tz - z) ** 2 <= r * r)
    return lowest, gentle / n, trees

def bad_area(a, others):
    g = world()['g']
    (x, z), r, kind = a['at'], a['r'], a['kind']
    d = math.hypot(x - VILLAGE[0], z - VILLAGE[1])
    out = []
    if not FAR[0] <= d <= FAR[1]: out.append(f'{d:.0f} m from the village (must be {FAR[0]:.0f} to {FAR[1]:.0f})')
    if d - r < KEEP: out.append(f'reaches within {KEEP:.0f} m of the village')
    if not RADIUS[0] <= r <= RADIUS[1]: out.append(f'radius {r}')
    if not COUNT[0] <= a['n'] <= COUNT[1]: out.append(f'{a["n"]} creatures')
    if not (g['extent'][0] + r < x < g['extent'][2] - r and g['extent'][1] + r < z < g['extent'][3] - r): out.append('outside the world')
    cx, cz = min(max(x, RAID[0]), RAID[2]), min(max(z, RAID[1]), RAID[3])
    if math.hypot(x - cx, z - cz) < r: out.append('reaches into the raid field')
    lowest, gentle, trees = measure(x, z, r)
    if lowest < DRY: out.append(f'ground only {lowest:.2f} m over the sea')
    if gentle < GENTLE[1]: out.append(f'only {gentle:.0%} gentle ground')
    if trees < WOOD.get(kind, 0): out.append(f'only {trees} trees (a {kind} wants {WOOD[kind]})')
    for b in others:
        if math.hypot(x - b['at'][0], z - b['at'][1]) < r + b['r']: out.append(f'overlaps the area at {b["at"]}')
    return out, (d, lowest, gentle, trees)

def check_rules():
    f = os.path.join(RULES, 'creatures.json')
    R = json.load(open(f)); items = json.load(open(os.path.join(RULES, 'items.json')))
    models = json.load(open(os.path.join(OUT, 'creatures.json'))) if os.path.exists(os.path.join(OUT, 'creatures.json')) else {}
    bad = []
    for k, K in R['kinds'].items():
        for it, _p in K['loot']:
            if it not in items: bad.append(f'{k}: loot {it} is no item')
    if abs(sum(m['share'] for m in R['maturity']) - 1) > 1e-6: bad.append('the maturities\' shares do not add up to 1')
    if not AREAS[0] <= len(R['areas']) <= AREAS[1]: bad.append(f'{len(R["areas"])} areas (must be {AREAS[0]} to {AREAS[1]})')
    for i, a in enumerate(R['areas']):
        K = R['kinds'].get(a['kind'])
        if not K: bad.append(f'area {i}: no kind {a["kind"]}'); continue
        if K['model'] not in models or not os.path.exists(os.path.join(OUT, K['model'] + '.glb')): bad.append(f'area {i}: the {a["kind"]} has no model')
        why, (d, lowest, gentle, trees) = bad_area(a, R['areas'][:i])
        print(f'area {i}: {a["kind"]} x{a["n"]} at {a["at"]} r {a["r"]}: {d:.0f} m out, lowest {lowest:.1f} m over the sea, {gentle:.0%} gentle, {trees} trees')
        bad += [f'area {i} ({a["kind"]} at {a["at"]}): {w}' for w in why]
    if bad:
        print('\n'.join(['creatures: ABORT'] + bad)); sys.exit(1)
    print(f'creatures: {len(R["kinds"])} kinds, {len(R["areas"])} areas: ok')

def find():
    """proposes areas: the best places on rings round the village, for each kind in turn"""
    got = []
    for kind, r, n in (('wolf', 35, 4), ('spider', 30, 4), ('wolf', 35, 4), ('spider', 30, 3), ('wolf', 30, 3), ('spider', 35, 5), ('boar', 35, 4), ('boar', 30, 3)):
        best = None
        for d in range(140, 381, 20):
            for deg in range(0, 360, 10):
                a = {'kind': kind, 'at': [round(d * math.sin(math.radians(deg))), round(d * math.cos(math.radians(deg)))], 'r': r, 'n': n}
                why, (dd, lowest, gentle, trees) = bad_area(a, got)
                if why: continue
                # spread: far from the others; woods for the hunters, few trees for boars; not too far to walk
                near = min([math.hypot(a['at'][0] - b['at'][0], a['at'][1] - b['at'][1]) for b in got] or [400])
                score = min(near, 250) / 250 + (min(trees, 30) / 30 if kind != 'boar' else 1 - abs(trees - 8) / 30) + gentle - dd / 800
                if not best or score > best[0]: best = (score, a, (dd, lowest, gentle, trees))
        if best:
            got.append(best[1]); print(json.dumps(best[1]), '  # %.0f m out, lowest %.1f, gentle %.0f%%, %d trees' % (best[2][0], best[2][1], best[2][2] * 100, best[2][3]))
        else: print('no place for a', kind)

if bpy:
    os.makedirs(OUT, exist_ok=True); os.chmod(OUT, 0o755)
    only = [a for a in sys.argv[sys.argv.index('--') + 1:]] if '--' in sys.argv else list(MODELS)
    f = os.path.join(OUT, 'creatures.json')
    out = json.load(open(f)) if os.path.exists(f) else {}
    for name in only: out[name] = bake_model(name, MODELS[name])
    json.dump(out, open(f, 'w'), indent=1); os.chmod(f, 0o644)
    if os.path.exists(os.path.join(RULES, 'creatures.json')): check_rules()
elif len(sys.argv) > 1 and sys.argv[1] == 'find':
    find()
elif len(sys.argv) > 1 and sys.argv[1] == 'slim':
    for name in MODELS: slim(os.path.join(OUT, name + '.glb'))
else:
    check_rules()
