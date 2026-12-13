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
The Greenwood's own (wolf, spider, boar) keep the rules of the first bake (120 to 400 m from Blockshire, 5 to 7 areas of
wolves and spiders). The kinds of the wider world (tools/bake/tune.py sets them and their areas; `python3
tools/bake/creatures.py wide` proposes places near the old game's) are checked more loosely: on land (a kind with
"water": true may reach into the shallows), not too steep, clear of every place and of the other areas, at most 6 a kind.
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
# PLACEHOLDERS (user 2026-12-12: "look for models, otherwise build simple dummies for now"): free comic-style models
# and one made here, so that places, bosses and quests can run; none of them is the beta's look. Their files lie in
# FOUND (the model search's folder, /state/log/lwq-modelle-2026-12-12.md); more keys than above:
#   file: the model's path; size ('height', None, m): over all; sure: it looks along -y (no check by its head);
#   speed: {clip: m/s} where no foot tells it; drop: materials whose faces go; tint: {material: colour};
#   horn: (at, towards, length, radius, colour) in the model's own measure, a cone on the Head bone;
#   die: ('topple', bone, degrees) makes the missing death: it falls on its side; build: it is made here (no file);
#   toward: a bone at its front: if its clips turn it away from -y it is turned back; hover: it flies this high (m)
FOUND = os.environ.get('CREATURES_FOUND', '/root/lwq-models-1212')
QUAT = 'CC0 1.0 (as stated on the model page at poly.pizza, fetched 2026-12-12; see /state/log/lwq-modelle-2026-12-12.md)'
_spider = MODELS['spider']
MODELS.update({
    'goblin': dict(file='goblin/goblin.glb', size=('height', None, 1.25), sure=True, placeholder=True,
                   clips={'idle': 'Idle', 'walk': 'Walk', 'run': 'Run', 'attack': 'Attack', 'hit': 'HitRecieve', 'die': 'Death'},
                   feet=['Leg.L_end', 'Leg.R_end'], reach=['Arm.L_end', 'Arm.R_end'],
                   source='https://poly.pizza/m/OdCOFSmEhl (Goblin, by Quaternius)', note=QUAT),
    'troll': dict(file='orc/orc.glb', size=('height', None, 2.6), sure=True, placeholder=True,          # an orc with a club, made a troll's size
                  clips={'idle': 'Idle', 'walk': 'Walk', 'run': 'Run', 'attack': 'Weapon', 'hit': 'HitReact', 'die': 'Death'},
                  feet=['Foot.L', 'Foot.R'], reach=['Middle1.R', 'Middle1.L'],
                  source='https://poly.pizza/m/5vO2YJsPEf (Orc, by Quaternius): an orc stands in for the troll', note=QUAT),
    'unicorn': dict(file='horse-white/horse-white.glb', size=('height', None, 2.45), sure=True, placeholder=True,   # over the horn's tip; the back about 1.5 m
                    clips={'idle': 'Idle', 'walk': 'Walk', 'run': 'Gallop', 'attack': 'Attack_Headbutt', 'hit': 'Idle_HitReact_Left', 'die': 'Death'},
                    feet=['FF.L', 'FF.R', 'FFB.L', 'FFB.R'], reach=['Head'],
                    tint={'Main': (0.86, 0.86, 0.84, 1), 'Main_Light': (0.93, 0.93, 0.92, 1), 'Hair': (0.9, 0.88, 0.8, 1)},
                    horn=((0.0, -2.72, 4.42), (0.0, -0.45, 0.9), 0.85, 0.085, (0.85, 0.72, 0.35, 1)),
                    source='https://poly.pizza/m/bEdE4rmZy9 (White Horse, by Quaternius): a horse with a horn set on here', note=QUAT),
    'boar': dict(file='bull/bull.glb', size=('height', None, 1.1), sure=True, placeholder=True,       # the back about 1.0 m. A BULL, not a boar: no free boar was found
                 clips={'idle': 'Idle', 'walk': 'Walk', 'run': 'Gallop', 'attack': 'Attack_Headbutt', 'hit': 'Idle_HitReact_Left', 'die': 'Death'},
                 feet=['FF.L', 'FF.R', 'FFB.L', 'FFB.R'], reach=['Head'], drop=['Horns'],
                 tint={'Main': (0.14, 0.07, 0.035, 1), 'Main_Light': (0.2, 0.12, 0.07, 1), 'Muzzle': (0.1, 0.05, 0.04, 1)},
                 source='https://poly.pizza/m/a8PIIYwF7r (Bull, by Quaternius): a bull without its horns, dyed brown, stands in for the boar', note=QUAT),
    'naga': dict(file='snake/snake.glb', size=('height', None, 2.8), sure=True, placeholder=True,       # a whole snake, about 4 m along its body
                 clips={'idle': 'Snake_Idle', 'walk': 'Snake_Walk', 'attack': 'Snake_Attack'}, die=('topple', 'Root', 82), toward='Tongue3',
                 feet=[], reach=['Head'], speed={'walk': 1.0},
                 source='https://poly.pizza/m/x9x0viZs8V (Snake, by Quaternius): a snake stands in for the naga; its death is made here', note=QUAT),
    'harpy': dict(file='demon/demon.glb', size=('height', None, 1.9), sure=True, placeholder=True,      # a winged demon; it only flies
                  clips={'idle': 'Flying_Idle', 'run': 'Fast_Flying', 'attack': 'Punch', 'hit': 'HitReact', 'die': 'Death'},
                  feet=[], reach=['Middle1.R', 'Middle1.L'], speed={'run': 4.0}, hover=0.9,
                  source='https://poly.pizza/m/Mo2ky6vkf8 (Demon, by Quaternius): a flying demon stands in for the harpy', note=QUAT),
    'crab': dict(build='build_crab', size=('none', None, 1.0), sure=True, placeholder=True,
                 clips={'idle': 'Crab_Idle', 'walk': 'Crab_Walk', 'run': 'Crab_Run', 'attack': 'Crab_Attack', 'hit': 'Crab_Hit', 'die': 'Crab_Die'},
                 feet=[], reach=['ClawTip.L', 'ClawTip.R'], speed={'walk': 0.6, 'run': 1.6},
                 source='made in tools/bake/creatures.py (build_crab) from simple shapes', note='made for this game: CC0'),
    'broodmother': dict(src=_spider['src'], size=('width', None, 3.75), placeholder=True,              # the spider, two and a half times as big
                        clips=_spider['clips'], feet=_spider['feet'], reach=_spider['reach'],
                        source=_spider['source'] + ': the forest spider at 2.5 times its size'),
})
# THE BOSSES of the wider world (world plan round 5): each the stand-in of its kind made bigger, a file of its own as
# the broodmother is (creatures.json has no scale of a kind: a model's size is baked). A model's own speeds grow with it.
def _bigger(of, height, what, **more):
    M = dict(MODELS[of], size=('height', None, height), source=MODELS[of]['source'] + ': ' + what)
    f = height / MODELS[of]['size'][2]
    if M.get('speed'): M['speed'] = {k: round(v * f, 2) for k, v in M['speed'].items()}
    if M.get('hover'): M['hover'] = round(M['hover'] * f, 2)
    M.update(more)
    return M
MODELS.update({
    'goblin_chief': _bigger('goblin', 1.65, 'the goblin at 1.65 m for its chief'),
    'troll_elder': _bigger('troll', 3.6, 'the troll\'s orc at 3.6 m for the troll elder'),
    'harpy_matriarch': _bigger('harpy', 2.7, 'the harpy\'s demon at 2.7 m for the matriarch'),
    'naga_queen': _bigger('naga', 4.0, 'the naga\'s snake at 4 m for the queen'),
})
CLIP_NAMES = ('idle', 'walk', 'run', 'attack', 'hit', 'die')


def bake_model(name, M):
    from mathutils import Vector
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if M.get('build'): globals()[M['build']]()
    else: bpy.ops.import_scene.gltf(filepath=os.path.join(FOUND, M['file']) if M.get('file') else os.path.join(SRC, M['src'], 'model.glb'))
    rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    for o in list(bpy.data.objects):   # the importer's bone shape and the bones' end marks
        if o is not rig and not (o.type == 'MESH' and o.parent is rig):
            if o is rig.parent: continue
            bpy.data.objects.remove(o)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    meshes.sort(key=lambda o: -len(o.data.polygons))   # the body first: what is joined to it takes its skin
    for o in meshes:
        co = [o.matrix_world @ v.co for v in o.data.vertices]
        print(f'PART {name}: {o.name}, {len(o.data.polygons)} faces, x {min(c.x for c in co):.2f}..{max(c.x for c in co):.2f}, y {min(c.y for c in co):.2f}..{max(c.y for c in co):.2f}, z {min(c.z for c in co):.2f}..{max(c.z for c in co):.2f}')
    if M.get('drop'):
        import bmesh
        for o in meshes:
            idx = {i for i, mt in enumerate(o.data.materials) if mt and mt.name in M['drop']}
            if not idx: continue
            bm = bmesh.new(); bm.from_mesh(o.data)
            gone = [f for f in bm.faces if f.material_index in idx]
            bmesh.ops.delete(bm, geom=gone, context='FACES'); bm.to_mesh(o.data); bm.free()
            print(f'DROP {name}: {len(gone)} faces of {sorted(M["drop"])}')
    for mn, col in M.get('tint', {}).items():
        mt = bpy.data.materials.get(mn)
        assert mt and mt.node_tree, f'{name}: no material {mn}'
        mt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = col
    if M.get('horn'):
        at, to, length, r, col = M['horn']
        d = Vector(to).normalized()
        bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=r, radius2=0.0, depth=length)
        horn = bpy.context.active_object; horn.name = 'Horn'
        horn.rotation_mode = 'QUATERNION'; horn.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
        horn.location = Vector(at) + d * (length / 2)
        hm = bpy.data.materials.new('Horn'); hm.use_nodes = True
        hm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = col
        horn.data.materials.append(hm)
        bpy.context.view_layer.update()
        mw = horn.matrix_world.copy(); horn.parent = rig; horn.matrix_world = mw
        horn.vertex_groups.new(name='Head').add(list(range(len(horn.data.vertices))), 1.0, 'REPLACE')
        meshes.append(horn)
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
    for c, a in acts.items(): assert a, f'{name}: no clip {M["clips"][c]}'
    if M.get('die') and not acts.get('die'):
        # the death it has not: from where its idle begins it falls on its side (about the axis it looks along) and lies
        import math as _m
        from mathutils import Matrix
        _how, bone, deg = M['die']
        use(acts['idle']); scene.frame_set(int(acts['idle'].frame_range[0])); bpy.context.view_layer.update()
        pose = {pb.name: (pb.location.copy(), pb.rotation_quaternion.copy(), pb.rotation_euler.copy(), pb.scale.copy()) for pb in rig.pose.bones}
        fall = bpy.data.actions.new(name + '_die'); ad.action = fall
        def key(f):
            for pb in rig.pose.bones:
                pb.keyframe_insert('location', frame=f)
                pb.keyframe_insert('rotation_quaternion' if pb.rotation_mode == 'QUATERNION' else 'rotation_euler', frame=f)
        for pb in rig.pose.bones: pb.location, pb.rotation_quaternion, pb.rotation_euler, pb.scale = pose[pb.name]
        key(0)
        for f, part in ((6, 0.25), (12, 0.8), (16, 1.0), (20, 1.0)):
            for pb in rig.pose.bones: pb.location, pb.rotation_quaternion, pb.rotation_euler, pb.scale = pose[pb.name]
            bpy.context.view_layer.update()
            pb = rig.pose.bones[bone]
            pb.matrix = Matrix.Rotation(_m.radians(deg * part), 4, 'Y') @ pb.matrix
            bpy.context.view_layer.update()
            key(f)
        acts['die'] = fall
    missing = [c for c in CLIP_NAMES if not acts.get(c)]
    acts = {c: a for c, a in acts.items() if a}
    # its size: as it stands in the first moment of its idle
    use(acts['idle']); scene.frame_set(int(acts['idle'].frame_range[0]))
    lo, hi = bounds()
    if M.get('toward'):
        # its clips may hold it turned (the rest pose looks along -y, the played one not): turned back by quarter turns
        import math as _m
        from mathutils import Matrix
        d = head(M['toward']) - (lo + hi) / 2
        quarter = round(_m.degrees(_m.atan2(d.x, -d.y)) / 90) * 90      # 0: it looks along -y
        if quarter % 360:
            top = rig.parent or rig
            top.matrix_world = Matrix.Rotation(_m.radians(quarter), 4, 'Z') @ top.matrix_world
            bpy.context.view_layer.update(); scene.frame_set(scene.frame_current)
            lo, hi = bounds()
        print(f'TURN {name}: its front lay at ({d.x:.2f}, {d.y:.2f}) of its middle: turned by {quarter} degrees')
    hd = head('Head'); print(f'FACE {name}: head at ({hd.x:.2f}, {hd.y:.2f}, {hd.z:.2f}), body x {lo.x:.2f}..{hi.x:.2f}, y {lo.y:.2f}..{hi.y:.2f}, z {lo.z:.2f}..{hi.z:.2f} (it must look along -y)')
    how, bone, want = M['size']
    k = want / (head(bone).z - lo.z if how == 'bone' else hi.z - lo.z if how == 'height' else hi.x - lo.x) if how != 'none' else 1.0
    rig.scale = rig.scale * k
    bpy.context.view_layer.update(); scene.frame_set(scene.frame_current)
    lo, hi = bounds()
    rig.location.z -= lo.z - M.get('hover', 0.0)
    bpy.context.view_layer.update(); scene.frame_set(scene.frame_current)
    lo, hi = bounds()
    # it looks along -y here (+z in the file): the head lies before the body's middle
    assert M.get('sure') or head('Head').y < (lo.y + hi.y) / 2 - 0.02 * (hi.y - lo.y) or 'Abdomen' in rig.pose.bones and head('Head').y < head('Abdomen').y, 'which way does it look?'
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
        if c in M.get('speed', {}): rec['speed'] = M['speed'][c]   # (no foot tells it: set by hand)
        info['clips'][c] = rec

    # one mesh, one material: the materials' flat colours go to the corners
    bpy.ops.object.select_all(action='DESELECT')
    for m in meshes: m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    mesh = bpy.context.view_layer.objects.active
    me = mesh.data
    cols = []
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    for mt in me.materials:
        bsdf = mt.node_tree.nodes.get('Principled BSDF') if mt and mt.node_tree else None
        img = next((nd.image for nd in mt.node_tree.nodes if nd.type == 'TEX_IMAGE' and nd.image), None) if mt and mt.node_tree else None
        if img:   # a material with a picture (a colour atlas): each corner takes the picture's colour where it lies
            w, h = img.size; px = list(img.pixels)
            cols.append(('img', w, h, px))
        else: cols.append(tuple(bsdf.inputs['Base Color'].default_value) if bsdf else (0.5, 0.5, 0.5, 1.0))
    uv = me.uv_layers.active.data if me.uv_layers.active else None
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for poly in me.polygons:
        c = cols[poly.material_index]
        for li in poly.loop_indices:
            if c[0] == 'img':
                _t, w, h, px = c; u, v = uv[li].uv
                i = (min(h - 1, max(0, int((v % 1.0) * h))) * w + min(w - 1, max(0, int((u % 1.0) * w)))) * 4
                ca.data[li].color = (lin(px[i]), lin(px[i + 1]), lin(px[i + 2]), 1.0)
            else: ca.data[li].color = c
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
    if M.get('placeholder'): info['placeholder'] = True
    lic = os.path.join(SRC, M['src'], 'LICENCE.txt') if M.get('src') else None
    text = open(lic).read() if lic and os.path.exists(lic) else f"Source: {M['source']}\nLicence: {M.get('note', 'CC0')}\n" if M.get('note') else None
    if text and M.get('placeholder'): text += 'A placeholder: it stands in until the game has a model of its own look.\n'
    if text:
        open(os.path.join(OUT, name + '.licence.txt'), 'w').write(text); os.chmod(os.path.join(OUT, name + '.licence.txt'), 0o644)
    print(f'MODEL {name}: scale {k:.4f}, {info["height"]} m high, {info["length"]} long, {info["width"]} wide, {info["tris"]} triangles, '
          f'{os.path.getsize(path)} bytes; clips {info["clips"]}; missing {missing}')
    return info


def build_crab():
    """A shore crab made from simple shapes (no free model was found): a flat shell 0.6 m wide, eight legs, two claws,
    two eyes on stalks; it looks along -y. Bones: Root, Body, Head, Leg1..4.L/R, Claw.L/R (+ ClawTip). Its clips are
    made here too: it idles, walks and runs SIDEWAYS (the body turned a quarter while its legs step), strikes with
    both claws, flinches, and dies on its back with the legs drawn in."""
    import math as m
    from mathutils import Vector, Quaternion, Matrix
    arm = bpy.data.armatures.new('CrabArmature'); rig = bpy.data.objects.new('CrabArmature', arm)
    bpy.context.scene.collection.objects.link(rig); bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    def bone(n, a, b, parent=None):
        e = arm.edit_bones.new(n); e.head, e.tail = a, b
        if parent: e.parent = arm.edit_bones[parent]
        return e
    bone('Root', (0, 0, 0), (0, 0, 0.1)); bone('Body', (0, 0, 0.14), (0, 0, 0.3), 'Root'); bone('Head', (0, -0.15, 0.16), (0, -0.25, 0.16), 'Body')
    LEGY = [-0.12, -0.04, 0.05, 0.14]
    for side, s in (('L', 1), ('R', -1)):
        for i, y in enumerate(LEGY): bone(f'Leg{i + 1}.{side}', (s * 0.26, y, 0.15), (s * 0.56, y * 1.4, 0.0), 'Body')
        bone(f'Claw.{side}', (s * 0.2, -0.18, 0.15), (s * 0.31, -0.43, 0.14), 'Body')
        bone(f'ClawTip.{side}', (s * 0.31, -0.5, 0.14), (s * 0.31, -0.56, 0.14), f'Claw.{side}')
    bpy.ops.object.mode_set(mode='OBJECT')
    mats = {}
    def mat(n, col):
        if n not in mats:
            mt = bpy.data.materials.new(n); mt.use_nodes = True
            mt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = col; mats[n] = mt
        return mats[n]
    SHELL, LEG, PALE, BLACK = mat('Shell', (0.55, 0.09, 0.03, 1)), mat('Leg', (0.33, 0.05, 0.02, 1)), mat('Pale', (0.72, 0.5, 0.36, 1)), mat('Black', (0.01, 0.01, 0.01, 1))
    def done(o, group, mt):
        o.data.materials.append(mt)
        o.vertex_groups.new(name=group).add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
        o.parent = rig; md = o.modifiers.new('Armature', 'ARMATURE'); md.object = rig
        for p in o.data.polygons: p.use_smooth = True
    def ball(at, size, group, mt, seg=12, rings=8):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=1.0, location=at)
        o = bpy.context.active_object; o.scale = size
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); done(o, group, mt); return o
    def limb(a, b, r0, r1, group, mt):
        a, b = Vector(a), Vector(b); d = b - a
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=r0, radius2=r1, depth=d.length, location=(a + b) / 2)
        o = bpy.context.active_object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False); done(o, group, mt); return o
    ball((0, 0, 0.17), (0.30, 0.22, 0.09), 'Body', SHELL, 16, 10)          # the shell: 0.6 m wide
    ball((0, 0.01, 0.135), (0.25, 0.18, 0.06), 'Body', PALE, 12, 8)        # its pale underside
    for s in (1, -1):
        limb((s * 0.07, -0.19, 0.2), (s * 0.08, -0.215, 0.275), 0.012, 0.01, 'Body', LEG)       # an eye's stalk
        ball((s * 0.08, -0.217, 0.283), (0.02, 0.02, 0.02), 'Body', BLACK, 8, 6)
    for side, s in (('L', 1), ('R', -1)):
        for i, y in enumerate(LEGY):
            hip, knee, foot = (s * 0.24, y, 0.16), (s * 0.42, y * 1.2, 0.24), (s * 0.56, y * 1.4, 0.0)
            limb(hip, knee, 0.024, 0.017, f'Leg{i + 1}.{side}', LEG); limb(knee, foot, 0.017, 0.004, f'Leg{i + 1}.{side}', LEG)
        limb((s * 0.19, -0.16, 0.16), (s * 0.29, -0.35, 0.15), 0.032, 0.028, f'Claw.{side}', LEG)       # the claw's arm
        ball((s * 0.305, -0.42, 0.145), (0.062, 0.095, 0.05), f'Claw.{side}', SHELL, 10, 8)             # its hand
        limb((s * 0.33, -0.47, 0.15), (s * 0.315, -0.56, 0.145), 0.022, 0.003, f'Claw.{side}', SHELL)   # the fixed finger
        limb((s * 0.275, -0.47, 0.14), (s * 0.3, -0.555, 0.14), 0.018, 0.003, f'Claw.{side}', PALE)     # the thumb
    # ---- the clips
    rig.animation_data_create(); ad = rig.animation_data
    P = rig.pose.bones
    for pb in P: pb.rotation_mode = 'QUATERNION'
    rest = {pb.name: pb.bone.matrix_local.to_quaternion() for pb in P}
    X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
    def turn(n, *turns):
        """the bone's rotation for turns (axis, degrees) given in the body's own frame, the first applied first"""
        q = Quaternion()
        for axis, deg in turns: q = Quaternion(axis, m.radians(deg)) @ q
        return rest[n].inverted() @ q @ rest[n]
    def shift(n, v): return rest[n].inverted() @ Vector(v)
    LEGS = [f'Leg{i}.{sd}' for sd in 'LR' for i in (1, 2, 3, 4)]
    def clip(name, frames):
        """frames: {frame: {bone: (quaternion, location or None)}}; a bone not named at a frame rests there"""
        a = bpy.data.actions.new(name); ad.action = a
        for f, poses in sorted(frames.items()):
            for pb in P:
                q, loc = poses.get(pb.name, (Quaternion(), None))
                pb.rotation_quaternion = q; pb.location = loc if loc is not None else Vector((0, 0, 0))
                pb.keyframe_insert('rotation_quaternion', frame=f); pb.keyframe_insert('location', frame=f)
        return a
    side = lambda n: 1 if n.endswith('.L') else -1
    # idle: the shell rises and sinks a little, the claws open and close
    idle = {}
    for f, up, open_ in ((0, 0, 0), (12, 0.008, 5), (24, 0, 0), (36, 0.008, -4), (48, 0, 0)):
        idle[f] = {'Body': (Quaternion(), shift('Body', (0, 0, up))), **{c: (turn(c, (Z, side(c) * -open_)), None) for c in ('Claw.L', 'Claw.R')}}
    clip('Crab_Idle', idle)
    # walk and run: the body a quarter turn to its left, the legs stepping out and in, the two neighbours of a leg against it
    def gait(name, n, swing, lift):
        fr = {}
        for k in range(9):
            f = round(k * n / 8); ph = 2 * m.pi * k / 8
            pose = {'Body': (turn('Body', (Z, 90)), shift('Body', (0, 0, 0.006 * m.sin(2 * ph))))}
            for L in LEGS:
                i = int(L[3]); a = ph + m.pi * (i % 2) + (0 if side(L) > 0 else m.pi)
                pose[L] = (turn(L, (Y, side(L) * (swing * m.sin(a) - lift * max(0.0, m.cos(a))))), None)
            for c in ('Claw.L', 'Claw.R'): pose[c] = (turn(c, (Z, side(c) * -18)), None)
            fr[f] = pose
        clip(name, fr)
    gait('Crab_Walk', 16, 14, 10); gait('Crab_Run', 8, 20, 14)
    # attack: back and wide open, then forward and shut
    att = {0: {}, 16: {}}
    att[5] = {'Body': (turn('Body', (X, -8)), shift('Body', (0, 0.03, 0.02))), **{c: (turn(c, (Z, side(c) * -38), (X, -14)), None) for c in ('Claw.L', 'Claw.R')}}
    att[8] = {'Body': (turn('Body', (X, 6)), shift('Body', (0, -0.1, 0.0))), **{c: (turn(c, (Z, side(c) * 24)), None) for c in ('Claw.L', 'Claw.R')}}
    att[11] = {'Body': (Quaternion(), shift('Body', (0, -0.05, 0.0))), **{c: (turn(c, (Z, side(c) * 10)), None) for c in ('Claw.L', 'Claw.R')}}
    clip('Crab_Attack', att)
    # hit: it ducks
    clip('Crab_Hit', {0: {}, 3: {'Body': (turn('Body', (X, 10)), shift('Body', (0, 0.03, -0.035))), **{L: (turn(L, (Y, side(L) * 12)), None) for L in LEGS}}, 8: {}})
    # die: it goes over on its back, the legs drawn in
    die = {0: {}}
    for f, roll, up, curl in ((7, 90, 0.13, -15), (13, 180, 0.03, -35), (20, 180, -0.02, -62)):
        die[f] = {'Body': (turn('Body', (Y, roll)), shift('Body', (0, 0, up))), **{L: (turn(L, (Y, side(L) * curl)), None) for L in LEGS},
                  **{c: (turn(c, (Z, side(c) * 30)), None) for c in ('Claw.L', 'Claw.R')}}
    clip('Crab_Die', die)
    ad.action = None
    for pb in P: pb.rotation_quaternion = Quaternion(); pb.location = Vector((0, 0, 0))
    return rig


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

GREEN = ('wolf', 'spider', 'boar')     # the Greenwood's own: the first bake's rules
WIDE_R, WIDE_N, WIDE_AREAS = (12.0, 60.0), (1, 8), 6
WIDE_GENTLE = 0.5               # at least this share of gentle ground (a flyer or a wader: 0.3)
WET = -0.45                     # a "water" kind's area may reach this far under the sea's level (the shallows)
CLEAR = 6.0                     # an area keeps this far from every place's things

_boxes = []
UNDER = {}                      # a place under the land (it has a "cave"): what of it is on the land, its mouth's hole [x0, z0, x1, z1]
def place_boxes():
    """the box round everything each place has (its solids, things, floors, people, foes), and the boxes the place bake
    told of (/tmp/r3-boxes.json) while the places were being built"""
    if _boxes: return _boxes
    P = os.path.join(ROOT, 'content', 'core', 'places')
    idx = os.path.join(P, 'index.json')
    for i in (json.load(open(idx))['places'] if os.path.exists(idx) else ['blockshire']):
        f = os.path.join(P, i + '.json')
        if not os.path.exists(f): continue
        p = json.load(open(f)); pts = []
        def walk(v):
            if isinstance(v, dict):
                for k, w in v.items():
                    if k in ('pos', 'at', 'c') and isinstance(w, list) and len(w) >= 2 and all(isinstance(q, (int, float)) for q in w[:2]): pts.append((w[0], w[1]))
                    elif k == 'rect' and isinstance(w, list) and len(w) == 4: pts.extend([(w[0], w[1]), (w[2], w[3])])
                    elif k == 'box' and isinstance(w, list) and len(w) >= 4: pts.extend([(w[0] - w[2], w[1] - w[3]), (w[0] + w[2], w[1] + w[3])])
                    elif k != 'gates': walk(w)      # (a gate's "at" is a stretch along its side, not a point)
            elif isinstance(v, list):
                for w in v: walk(w)
        walk({k: v for k, v in p.items() if k not in ('raid', 'paths', 'level')})
        for s_ in p.get('solids', []):
            if isinstance(s_, list) and len(s_) >= 4 and all(isinstance(q, (int, float)) for q in s_[:4]):
                r_ = math.hypot(s_[2], s_[3]); pts.extend([(s_[0] - r_, s_[1] - r_), (s_[0] + r_, s_[1] + r_)])
        if pts: _boxes.append((i, min(q[0] for q in pts), min(q[1] for q in pts), max(q[0] for q in pts), max(q[1] for q in pts)))
        hole = p.get('cave', {}).get('mouth', {}).get('hole')
        if hole: UNDER[i] = hole
    told = '/tmp/r3-boxes.json'
    if os.path.exists(told):
        for k, b in json.load(open(told)).items():
            if isinstance(b, list) and len(b) == 4: _boxes.append((k + ' (told)', *b))
    return _boxes

IN_PLACE_R = 4.0                # an area in a place (its "place": between a camp's tents, in a cave's room) may be this small
ROOM_EDGE = 0.5                 # an area on a floor keeps this far from its room's walls

def bad_floor(a, others):
    """an area on the floors of a place ("y": a cave's room): what is wrong with it. The land above does not matter;
    it lies in one room of its place (the place's "cave".rooms: rect, y), on that room's floor, apart from the other
    areas down there"""
    (x, z), r = a['at'], a['r']
    f = os.path.join(ROOT, 'content', 'core', 'places', str(a.get('place')) + '.json')
    if not a.get('place') or not os.path.exists(f): return [f'an area with "y" names its place; no place {a.get("place")}'], (0, 0, 0, 0)
    out = []
    if not IN_PLACE_R <= r <= WIDE_R[1]: out.append(f'radius {r}')
    if not WIDE_N[0] <= a['n'] <= WIDE_N[1]: out.append(f'{a["n"]} creatures')
    rooms = json.load(open(f)).get('cave', {}).get('rooms', [])
    room = next((q for q in rooms if q['rect'][0] + ROOM_EDGE <= x - r and x + r <= q['rect'][2] - ROOM_EDGE and q['rect'][1] + ROOM_EDGE <= z - r and z + r <= q['rect'][3] - ROOM_EDGE), None)
    if not room: out.append(f'lies in no room of {a["place"]} (with {ROOM_EDGE} m to its walls)')
    elif abs(room['y'] - a['y']) > 0.05: out.append(f'its y {a["y"]} is not the floor of the room {room["id"]} ({room["y"]})')
    for b in others:
        if b.get('y') is not None and math.hypot(x - b['at'][0], z - b['at'][1]) < r + b['r']: out.append(f'overlaps the area at {b["at"]}')
    return out, (math.hypot(x - VILLAGE[0], z - VILLAGE[1]), 0, 1, 0)

def bad_wide(a, others, K):
    """an area of the wider world: what is wrong with it. One with a "place" (and no "y") lies in or by that place, on
    the land: it need not keep clear of that place (the house lets no creature stand in a solid), and may be small"""
    if a.get('y') is not None: return bad_floor(a, others)
    others = [b for b in others if b.get('y') is None]      # what lies under the land is not in the way
    g = world()['g']
    (x, z), r = a['at'], a['r']
    out = []
    if a.get('place') and not os.path.exists(os.path.join(ROOT, 'content', 'core', 'places', a['place'] + '.json')): out.append(f'no place {a["place"]}')
    if not (IN_PLACE_R if a.get('place') else WIDE_R[0]) <= r <= WIDE_R[1]: out.append(f'radius {r}')
    if not WIDE_N[0] <= a['n'] <= WIDE_N[1]: out.append(f'{a["n"]} creatures')
    if not (g['extent'][0] + r < x < g['extent'][2] - r and g['extent'][1] + r < z < g['extent'][3] - r): return ['outside the world'], (0, 0, 0, 0)
    cx, cz = min(max(x, RAID[0]), RAID[2]), min(max(z, RAID[1]), RAID[3])
    if math.hypot(x - cx, z - cz) < r: out.append('reaches into the raid field')
    lowest, gentle, trees = measure(x, z, r)
    here = ground_at(x, z) - g['sea']
    if here < DRY: out.append(f'its middle lies only {here:.2f} m over the sea')
    if lowest < (WET if K.get('water') else DRY): out.append(f'ground down to {lowest:.2f} m over the sea')
    if gentle < (0.3 if K.get('water') or K.get('fly') else WIDE_GENTLE): out.append(f'only {gentle:.0%} gentle ground')
    for name, x0, z0, x1, z1 in place_boxes():
        if name == a.get('place'): continue
        if name in UNDER: x0, z0, x1, z1 = UNDER[name]       # a cave: only its way down is on the land
        qx, qz = min(max(x, x0), x1), min(max(z, z0), z1)
        if math.hypot(x - qx, z - qz) < r + CLEAR: out.append(f'reaches into {name}')
    for b in others:
        if math.hypot(x - b['at'][0], z - b['at'][1]) < r + b['r']: out.append(f'overlaps the area at {b["at"]}')
    return out, (math.hypot(x - VILLAGE[0], z - VILLAGE[1]), lowest, gentle, trees)

def wide():
    """proposes areas for the kinds of the wider world: for each wish (kind, the old game's middle, r, n) the nearest
    place that passes, on rings round the wish"""
    R = json.load(open(os.path.join(RULES, 'creatures.json')))
    got = [a for a in R['areas'] if a['kind'] in ('wolf', 'spider')]
    wishes = json.loads(sys.argv[2]) if len(sys.argv) > 2 else []
    for kind, (wx, wz), r, n in wishes:
        K = R['kinds'].get(kind, {}); best = None
        for d in range(0, 261, 10):
            for deg in range(0, 360, 15 if d else 360):
                a = {'kind': kind, 'at': [round(wx + d * math.sin(math.radians(deg))), round(wz + d * math.cos(math.radians(deg)))], 'r': r, 'n': n}
                why, m_ = (bad_area(a, got) if kind in GREEN else bad_wide(a, got, K))
                if not why: best = (a, m_, d); break
            if best: break
        if best:
            got.append(best[0]); print(json.dumps(best[0]), '  # %d m from the wish; %.0f m out, lowest %.1f, gentle %.0f%%, %d trees' % (best[2], best[1][0], best[1][1], best[1][2] * 100, best[1][3]))
        else: print('no place for a', kind, 'near', [wx, wz])

def check_rules():
    f = os.path.join(RULES, 'creatures.json')
    R = json.load(open(f)); items = json.load(open(os.path.join(RULES, 'items.json')))
    models = json.load(open(os.path.join(OUT, 'creatures.json'))) if os.path.exists(os.path.join(OUT, 'creatures.json')) else {}
    bad = []
    for k, K in R['kinds'].items():
        for it, _p in K['loot']:
            if it not in items: bad.append(f'{k}: loot {it} is no item')
    if abs(sum(m['share'] for m in R['maturity']) - 1) > 1e-6: bad.append('the maturities\' shares do not add up to 1')
    hunters = sum(1 for a in R['areas'] if a['kind'] in ('wolf', 'spider'))
    if not AREAS[0] <= hunters <= AREAS[1]: bad.append(f'{hunters} areas of wolves and spiders (must be {AREAS[0]} to {AREAS[1]})')
    for k in R['kinds']:
        if sum(1 for a in R['areas'] if a['kind'] == k) > WIDE_AREAS and k not in ('wolf', 'spider'): bad.append(f'{k}: more than {WIDE_AREAS} areas')
        if R['kinds'][k].get('model') in models and models[R['kinds'][k]['model']].get('placeholder') and not R['kinds'][k].get('placeholder'):
            bad.append(f'{k}: its model is a placeholder, the kind does not say so')
    for i, a in enumerate(R['areas']):
        K = R['kinds'].get(a['kind'])
        if not K: bad.append(f'area {i}: no kind {a["kind"]}'); continue
        if K['model'] not in models or not os.path.exists(os.path.join(OUT, K['model'] + '.glb')): bad.append(f'area {i}: the {a["kind"]} has no model')
        before = R['areas'][:i] if a.get('y') is not None else [b for b in R['areas'][:i] if b.get('y') is None]
        why, (d, lowest, gentle, trees) = bad_area(a, before) if a['kind'] in GREEN else bad_wide(a, before, K)
        print(f'area {i}: {a["kind"]} x{a["n"]} at {a["at"]} r {a["r"]}: {d:.0f} m out, lowest {lowest:.1f} m over the sea, {gentle:.0%} gentle, {trees} trees')
        bad += [f'area {i} ({a["kind"]} at {a["at"]}): {w}' for w in why]
    # the mighty: a boss stands alone in one area, leaves runes that are runes, and every rune comes from some boss
    runes_f = os.path.join(RULES, 'runes.json')
    runes = set(json.load(open(runes_f)).get('runes', {})) if os.path.exists(runes_f) else set()
    foes_f = os.path.join(RULES, 'foes.json')
    given = {r for K in (json.load(open(foes_f)).get('kinds', {}) if os.path.exists(foes_f) else {}).values() if K.get('boss') for r, _c in K.get('runes', [])}
    for k, K in R['kinds'].items():
        if K.get('runes') and not K.get('boss'): bad.append(f'{k}: leaves runes but is no boss')
        if not K.get('boss'): continue
        mine = [a for a in R['areas'] if a['kind'] == k]
        if len(mine) != 1 or mine[0]['n'] != 1: bad.append(f'{k}: a boss stands alone in one area (it has {len(mine)} areas, {sum(a["n"] for a in mine)} of it)')
        if not K.get('runes'): bad.append(f'{k}: a boss without runes')
        for r, c in K.get('runes', []):
            if r not in runes: bad.append(f'{k}: {r} is no rune')
            if not 0 < c <= 1: bad.append(f'{k}: {r} with chance {c}')
            given.add(r)
    if runes - given: bad.append(f'no boss leaves {sorted(runes - given)}')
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
elif len(sys.argv) > 1 and sys.argv[1] == 'wide':
    wide()
elif len(sys.argv) > 1 and sys.argv[1] == 'slim':
    for name in MODELS: slim(os.path.join(OUT, name + '.glb'))
else:
    check_rules()
