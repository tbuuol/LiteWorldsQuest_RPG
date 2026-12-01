"""Our own garments for the folk kit, made on the core's base bodies (Quaternius Universal Base Characters: the same
skeleton as every piece of the kit), so they follow every clip the kit plays.

    blender -b --factory-startup -noaudio --python tools/bake/garments.py [-- --check]

How a garment is made: the body's region it covers (by the bones that move it and by height) is lifted off the body
(smoothed, so it hangs like cloth rather than showing muscles), pushed out by the garment's ease, given a little
thickness and hems; skirts (tunic, robe) are their own flared shape; hats sit on the head bone. Every garment takes
the body's skinning (data transfer, nearest face), so it moves with the body. The arms keep the body's own hands.
UVs: projected and scaled so one repeat of a fabric is 0.45 m everywhere (the fabrics tile; they are tinted in play).

Out: tools/core/people/own/<base>_<garment>.glb (the core of our own pieces; tools/bake/folk.py bakes them into the kit
like the Quaternius pieces) and own.json (which slot each fills, its fabric, what it hides).
--check: the fit check: idle, walk, run, jump, talk played on body and garment; how often and how deep the body
pokes through each garment (numbers, no pictures)."""
import bpy, bmesh, math, os, sys, json
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
UBC = '/root/dl/quaternius/ubc/Universal Base Characters[Standard]/Base Characters/Godot - UE/'
OUT = os.path.join(ROOT, 'tools', 'core', 'people', 'own')
ANIM = os.path.join(ROOT, 'tools', 'core', 'people', 'std', 'anim.glb')
CHECK = '--check' in sys.argv
TILE = 0.45   # metres per repeat of a fabric

# garment: slot, fabric, how far it stands off the body (ease), and its shape
GARMENTS = {
    'shirt':     dict(slot='torso', fabric='linen',   ease=0.026, top='neck', bottom=0.99),
    'tunic':     dict(slot='torso', fabric='wool',    ease=0.030, top='neck', bottom=0.99, skirt=(0.60, 0.07)),
    'robe':      dict(slot='torso', fabric='wool',    ease=0.030, top='neck', bottom=0.99, skirt=(0.10, 0.20), hides=['legs']),
    'longsleeve': dict(slot='arms', fabric='linen',   ease=0.016, to='wrist'),
    'shortsleeve': dict(slot='arms', fabric='linen',  ease=0.016, to='elbow'),
    'trousers':  dict(slot='legs',  fabric='wool',    ease=0.020, top=1.08, bottom=0.12),
    'breeches':  dict(slot='legs',  fabric='linen',   ease=0.022, top=1.08, bottom=0.40),
    'boots':     dict(slot='feet',  fabric='leather', ease=0.022, top=0.40, cuff=0.03),
    'shoes':     dict(slot='feet',  fabric='leather', ease=0.016, top=0.13, cuff=0.0),
    'apron':     dict(slot='apron', fabric='linen',   ease=0.035, sheet=(1.25, 0.21, 0.42)),
    'smithapron': dict(slot='apron', fabric='leather', ease=0.040, sheet=(1.38, 0.23, 0.45)),
    'cloak':     dict(slot='cloak', fabric='wool',    ease=0.060, cape=(1.47, 0.42)),
    'cap':       dict(slot='hat',   fabric='wool',    ease=0.012, hat='cap', hides=['hair']),
    'cowl':      dict(slot='hat',   fabric='wool',    ease=0.030, hat='hood', hides=['hair']),
    'scarf':     dict(slot='hat',   fabric='linen',   ease=0.010, hat='scarf', hides=['hair']),
    'brimhat':   dict(slot='hat',   fabric='leather', ease=0.012, hat='brim', hides=['hair']),
}

def load(sex):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=UBC + f'Superhero_{sex}_FullBody.gltf')
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    body = next(o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith('SuperHero') or o.name.startswith('Superhero'))
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and o is not body: bpy.data.objects.remove(o)
    return arm, body

def bone_pos(arm, name, tail=False):
    b = arm.data.bones[name]; return arm.matrix_world @ (b.tail_local if tail else b.head_local)

def weights(body):
    """per vertex: {bone: weight}"""
    names = {g.index: g.name for g in body.vertex_groups}
    return [{names[g.group]: g.weight for g in v.groups if g.weight > 0.01} for v in body.data.vertices]

def wsum(w, prefixes):
    return sum(x for b, x in w.items() if any(b.startswith(p) for p in prefixes))

def region(arm, body, keep, name, planes=(), exact=None):
    """a copy of the body with only the vertices keep(co, w) holds; then cut straight along planes ([(point, normal)])
    and trimmed to exact(co): hems as straight as a tailor cuts them, not the body's ragged triangle edges"""
    W = weights(body)
    me = body.data.copy(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.matrix_world = body.matrix_world
    for g in body.vertex_groups: ob.vertex_groups.new(name=g.name)   # the copied weights' groups, in the body's order
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    mw = body.matrix_world
    drop = [v for v in bm.verts if not keep(mw @ v.co, W[v.index])]
    bmesh.ops.delete(bm, geom=drop, context='VERTS')
    for co, no in planes:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_inner=False, clear_outer=False)
    if exact:
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not exact(mw @ v.co)], context='VERTS')
    bm.to_mesh(me); bm.free()
    tidy(ob)
    return ob

def tidy(ob):
    """one UV layer ('UVMap'), no vertex colours: what a garment needs and nothing the body had besides"""
    me = ob.data
    while len(me.uv_layers) > 1: me.uv_layers.remove(me.uv_layers[-1])
    if not me.uv_layers: me.uv_layers.new(name='UVMap')
    me.uv_layers[0].name = 'UVMap'
    for a in [a.name for a in me.color_attributes]: me.color_attributes.remove(me.color_attributes[a])

def apply_mods(ob):
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

BODY_TREE = {}
def body_tree(body):
    """the body's surface (in its own space, which the cut pieces share) for nearest-point questions"""
    k = body.name
    if k not in BODY_TREE:
        me = body.data
        BODY_TREE[k] = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
    return BODY_TREE[k]

def cloth(ob, ease, smooth=8, thick=0.006, body=None):
    """smooth it off the body's detail, push it out by its ease, give it thickness (a hem at every edge)"""
    # cloth goes over the body's detail (no muscles, no crotch): smoothed, its hems held where they were cut
    # each inner point moves toward the mean of its neighbours (the points of the hems stay put); then every point goes
    # back out to at least the ease over the body's surface. In turns, a few times: the cloth bridges the hollows
    # between muscles (as a shirt does) instead of following them, and never sinks into the round of a leg or a chest
    tree = body_tree(body) if body is not None else None
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    inner = [v for v in bm.verts if v.link_edges and not any(e.is_boundary for e in v.link_edges)]
    nbrs = {v: [e.other_vert(v) for e in v.link_edges] for v in inner}
    for turn in range(4 if tree else 1):
        for _ in range(smooth):
            new = {v: sum((u.co for u in nbrs[v]), Vector()) / len(nbrs[v]) for v in inner}
            for v in inner: v.co = v.co.lerp(new[v], 0.6)
        if tree:
            for v in bm.verts:
                loc, nrm, _, _ = tree.find_nearest(v.co)
                if loc is not None:
                    d = (v.co - loc).dot(nrm)
                    if d < ease: v.co = v.co + nrm * (ease - d)
    bm.normal_update(); bm.to_mesh(ob.data); bm.free(); ob.data.update()
    if tree is None:
        for v in ob.data.vertices: v.co += v.normal * ease
    m = ob.modifiers.new('thick', 'SOLIDIFY'); m.thickness = thick; m.offset = -1; m.use_rim = True; m.use_even_offset = False   # (even offset shoots points far out at bad faces)
    apply_mods(ob)

def skin(ob, arm, body):
    """the body's skinning on the garment (nearest face, interpolated), then bound to the skeleton"""
    for g in body.vertex_groups:
        if g.name not in ob.vertex_groups: ob.vertex_groups.new(name=g.name)
    m = ob.modifiers.new('weights', 'DATA_TRANSFER'); m.object = body
    m.use_vert_data = True; m.data_types_verts = {'VGROUP_WEIGHTS'}; m.vert_mapping = 'POLYINTERP_NEAREST'
    m.layers_vgroup_select_src = 'ALL'; m.layers_vgroup_select_dst = 'NAME'
    apply_mods(ob)
    ob.parent = arm; ob.matrix_parent_inverse = arm.matrix_world.inverted()
    a = ob.modifiers.new('armature', 'ARMATURE'); a.object = arm

def uv_project(ob):
    """UVs at one scale everywhere: smart projection, then sized so TILE metres make one repeat"""
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    me = ob.data; uvl = me.uv_layers.active.data
    a3 = sum(p.area for p in me.polygons)
    a2 = 0.0
    for p in me.polygons:
        pts = [uvl[i].uv for i in p.loop_indices]
        for i in range(1, len(pts) - 1):
            a2 += abs((pts[i] - pts[0]).cross(pts[i + 1] - pts[0])) / 2
    k = math.sqrt(a3 / max(a2, 1e-9)) / TILE
    for l in uvl: l.uv = l.uv * k

def material(ob, name):
    me = ob.data
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    me.materials.clear(); me.materials.append(mat)
    for p in me.polygons: p.material_index = 0

def skirt(arm, body, top, hem, flare, name):
    """a flared skirt from the hips (z top) down to z hem, weighted to the pelvis above and the thighs (and the
    calves, below the knee) on each side below"""
    mw = body.matrix_world; vs = [mw @ v.co for v in body.data.vertices]
    def ring(z):   # the body's girth at height z (the legs and hips, not the hands)
        pts = [v for v in vs if abs(v.z - z) < 0.025 and abs(v.x) < 0.32]
        return (max(abs(p.x) for p in pts), max(p.y for p in pts), min(p.y for p in pts)) if pts else (0.18, 0.12, -0.12)
    hipz = top; rx, ryb, ryf = ring(hipz)
    seg, rows = 28, 9
    bm = bmesh.new(); grid = []
    kneez = bone_pos(arm, 'calf_l').z
    for r in range(rows):
        t = r / (rows - 1); z = hipz + (hem - hipz) * t
        gx, gb, gf = ring(min(z, hipz)) if z > kneez else (rx, ryb, ryf)
        gx = max(gx, rx * (1 - t * 0.1)); gb = max(gb, ryb); gf = min(gf, ryf)
        f = 0.035 + flare * t ** 1.2   # (at the hips already over the trousers, which stand 2 cm off)
        row = []
        for s in range(seg):
            a = s / seg * math.tau
            # more room before and behind (where the legs swing) than at the sides
            fy = f * (1.6 if math.cos(a) < 0 else 1.35) + 0.02 * t
            x = math.sin(a) * (gx + f); y = math.cos(a) * ((gb if math.cos(a) > 0 else -gf) + fy)
            # (front is -y: the girth's front there, the back +y)
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for r in range(rows - 1):
        for s in range(seg):
            bm.faces.new((grid[r][s], grid[r][(s + 1) % seg], grid[r + 1][(s + 1) % seg], grid[r + 1][s]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); tidy(ob)
    m = ob.modifiers.new('thick', 'SOLIDIFY'); m.thickness = 0.006; m.offset = -1; m.use_rim = True
    apply_mods(ob)
    skirt_weights(ob, hipz, kneez)
    ob.parent = arm; ob.matrix_parent_inverse = arm.matrix_world.inverted()
    a = ob.modifiers.new('armature', 'ARMATURE'); a.object = arm
    return ob

def skirt_weights(ob, hipz, kneez, only_below=None):
    """what hangs from the hips (a skirt, an apron's lower part): the pelvis near the hips, soon mostly the thigh of its
    side (the legs carry it forward and back as they swing), the calves a little past the knee. One rule for every such
    layer, so they move together. only_below: leave vertices above this height as they are."""
    for g in ('pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r'):
        if g not in ob.vertex_groups: ob.vertex_groups.new(name=g)
    names = [g.name for g in ob.vertex_groups]
    for v in ob.data.vertices:
        if only_below is not None and v.co.z > only_below: continue
        t = max(0.0, min(1.0, (hipz - v.co.z) / max(1e-6, hipz - kneez)))
        s = max(0.0, min(1.0, (v.co.x + 0.05) / 0.10)); side = s * s * (3 - 2 * s)   # 1: all left (+x), 0: all right
        below = max(0.0, min(1.0, (kneez - v.co.z) / 0.35))
        wp = (1 - t) ** 2.5; wl = (1 - wp) * (1 - below * 0.5)
        for g in names: ob.vertex_groups[g].remove([v.index])
        ob.vertex_groups['pelvis'].add([v.index], wp, 'REPLACE')
        ob.vertex_groups['thigh_l'].add([v.index], wl * side, 'REPLACE'); ob.vertex_groups['thigh_r'].add([v.index], wl * (1 - side), 'REPLACE')
        ob.vertex_groups['calf_l'].add([v.index], (1 - wp) * below * 0.5 * side, 'REPLACE')
        ob.vertex_groups['calf_r'].add([v.index], (1 - wp) * below * 0.5 * (1 - side), 'REPLACE')

def join(obs, name):
    for o in bpy.context.selected_objects: o.select_set(False)
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join(); obs[0].name = name
    return obs[0]

def garment(arm, body, key, spec):
    """one garment as an object bound to the skeleton (materials named; the arms carry the body's hands)"""
    neck = bone_pos(arm, 'neck_01').z; head = bone_pos(arm, 'Head').z
    shx = bone_pos(arm, 'upperarm_l').x; elbow = bone_pos(arm, 'lowerarm_l').x; wrist = bone_pos(arm, 'hand_l').x
    Z = lambda z: (Vector((0, 0, z)), Vector((0, 0, 1)))   # a cutting plane at height z
    X = lambda x: (Vector((x, 0, 0)), Vector((1, 0, 0)))   # ... at x
    slot = spec['slot']; parts = []
    if slot == 'torso':
        bot, nk, sh = spec.get('bottom', 0.93), neck + 0.02, shx + 0.03
        ob = region(arm, body, lambda co, w: abs(co.x) < sh + 0.06 and co.z < nk + 0.04 and co.z > bot - 0.05
                    and wsum(w, ('spine', 'pelvis', 'clavicle', 'neck', 'upperarm', 'thigh')) > 0.5 and not (wsum(w, ('thigh',)) > 0.6 and co.z < 0.98),
                    key, planes=[Z(bot), Z(nk), X(sh), X(-sh)], exact=lambda co: bot - 1e-4 <= co.z <= nk + 1e-4 and abs(co.x) <= sh + 1e-4)
        cloth(ob, spec['ease'], smooth=24, body=body); skin(ob, arm, body); parts.append(ob)
        if 'skirt' in spec:
            parts.append(skirt(arm, body, 1.0, spec['skirt'][0], spec['skirt'][1], key + '_skirt'))
    elif slot == 'arms':
        end = wrist - 0.015 if spec['to'] == 'wrist' else (elbow - 0.02)
        a0 = shx - 0.04
        sleeve = region(arm, body, lambda co, w: abs(co.x) >= a0 - 0.05 and abs(co.x) < end + 0.05 and co.z > 1.2, key,
                        planes=[X(a0), X(-a0), X(end), X(-end)], exact=lambda co: a0 - 1e-4 <= abs(co.x) <= end + 1e-4)
        cloth(sleeve, spec['ease'], smooth=8, body=body); skin(sleeve, arm, body); material(sleeve, 'LWQ_' + spec['fabric']); uv_project(sleeve)
        bare = region(arm, body, lambda co, w: abs(co.x) >= end - 0.08 and co.z > 1.2, key + '_skin',
                      planes=[X(end - 0.03), X(-(end - 0.03))], exact=lambda co: abs(co.x) >= end - 0.03 - 1e-4)
        m = bare.modifiers.new('less', 'DECIMATE'); m.ratio = 0.6; apply_mods(bare)
        skin(bare, arm, body)   # the body's own arm and hand (its skin material, its UVs)
        bare.data.materials.clear(); bare.data.materials.append(bpy.data.materials.get(body.active_material.name))
        return join([sleeve, bare], key)
    elif slot == 'legs':
        top, bot = spec['top'], spec['bottom']
        ob = region(arm, body, lambda co, w: co.z < top + 0.05 and co.z > bot - 0.05 and abs(co.x) < 0.32 and wsum(w, ('pelvis', 'thigh', 'calf', 'spine_01')) > 0.5,
                    key, planes=[Z(top), Z(bot)], exact=lambda co: bot - 1e-4 <= co.z <= top + 1e-4)
        cloth(ob, spec['ease'], smooth=14, body=body); skin(ob, arm, body); parts.append(ob)
    elif slot == 'feet':
        top = spec['top']
        ob = region(arm, body, lambda co, w: co.z < top + 0.05 and abs(co.x) < 0.32 and wsum(w, ('calf', 'foot', 'ball')) > 0.4, key,
                    planes=[Z(top)], exact=lambda co: co.z <= top + 1e-4)
        cloth(ob, spec['ease'], smooth=4, thick=0.01, body=body)
        for v in ob.data.vertices:   # a sole: flat under the foot
            if v.co.z < 0.012: v.co.z = -0.012
        skin(ob, arm, body); parts.append(ob)
    elif slot in ('apron', 'cloak'):
        parts.append(sheet(arm, body, key, spec))
    elif slot == 'hat':
        parts.append(hat(arm, body, key, spec))
    for p in parts:
        material(p, 'LWQ_' + spec['fabric'])   # (a piece cut from the body still wears the body's skin)
    return join(parts, key) if len(parts) > 1 else parts[0]

def sheet(arm, body, key, spec):
    """an apron (in front, chest or waist to the knees) or a cloak (from the shoulders down the back): a curved sheet
    following the body at its ease, weighted like the body behind it"""
    mw = body.matrix_world; W = weights(body)
    trunk = [mw @ v.co for i, v in enumerate(body.data.vertices) if wsum(W[i], ('spine', 'pelvis', 'thigh', 'clavicle')) > 0.6]
    vs = [mw @ v.co for v in body.data.vertices]
    bm = bmesh.new(); grid = []
    if spec['slot'] == 'apron':
        top, half, low = spec['sheet']; hip = 0.95
        zs = [top + (low - top) * i / 14 for i in range(15)]; xs = [-half + 2 * half * i / 10 for i in range(11)]
        front = lambda x, z: min([v.y for v in trunk if abs(v.z - z) < 0.03 and abs(v.x - x) < 0.05] or [-0.12])
        hang = min(front(x, hip) for x in xs)   # below the hips it falls straight from the front-most point
        for z in zs:
            row = []
            for x in xs:
                t = max(0.0, (hip - z) / (hip - 0.6))
                y = front(x, z) + spec['ease'] - (spec['ease'] + 0.035 * max(0.0, min(1.0, (1.15 - z) / 0.15))) if z > hip else hang - ((0.035 + 0.07 * t ** 1.2) * 1.6 + 0.02 * t) - 0.02
                w = 1.0 if z > hip + 0.1 else 1.0 + 0.1 * min(1, (hip + 0.1 - z) / 0.3)
                row.append(bm.verts.new((x * w, y - spec['ease'], z)))
            grid.append(row)
    else:
        top, low = spec['cape']; zs = [top + (low - top) * i / 12 for i in range(13)]; n = 13
        back = lambda x, z: max([v.y for v in vs if abs(v.z - z) < 0.03 and abs(v.x - x) < 0.05] or [0.12])
        for i, z in enumerate(zs):
            half = 0.26 + 0.12 * i / 12
            row = []
            for j in range(n):
                x = -half + 2 * half * j / (n - 1)
                y = back(x * 0.9, max(z, 0.62)) + spec['ease'] + 0.05 * i / 12
                row.append(bm.verts.new((x, y, z - (0.02 if abs(x) > 0.2 and i == 0 else 0))))
            grid.append(row)
    for r in range(len(grid) - 1):
        for s in range(len(grid[0]) - 1):
            bm.faces.new((grid[r][s], grid[r][s + 1], grid[r + 1][s + 1], grid[r + 1][s]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(key); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(key, me); bpy.context.collection.objects.link(ob); tidy(ob)
    m = ob.modifiers.new('thick', 'SOLIDIFY'); m.thickness = 0.006 if spec['fabric'] != 'leather' else 0.01; m.offset = 0; m.use_rim = True
    apply_mods(ob)
    skin(ob, arm, body)
    # below the hips it hangs as a skirt does (the same rule as the skirts it lies over, so the two move together)
    skirt_weights(ob, 1.0, bone_pos(arm, 'calf_l').z, only_below=0.97)
    return ob

def hat(arm, body, key, spec):
    """on the head bone: a cap, a hood (the head's shape, open at the face), a headscarf, a brimmed hat"""
    mw = body.matrix_world; W = weights(body)
    hz = bone_pos(arm, 'Head').z
    headv = [mw @ v.co for i, v in enumerate(body.data.vertices) if W[i].get('Head', 0) > 0.5]
    top = max(v.z for v in headv); cx = 0.0; cy = sum(v.y for v in headv) / len(headv)
    rx = max(abs(v.x) for v in headv); ry = (max(v.y for v in headv) - min(v.y for v in headv)) / 2
    kind = spec['hat']
    if kind in ('hood', 'scarf', 'cap'):
        brow = {'scarf': top - 0.17, 'cap': top - 0.1, 'hood': top - 0.24}[kind]
        ob = region(arm, body, lambda co, w: wsum(w, ('Head', 'neck')) > 0.5 and co.z > brow and not (co.y < cy - 0.02 and co.z < top - 0.06 and abs(co.x) < 0.075), key)
        if kind == 'hood':   # down onto the shoulders too
            sh = region(arm, body, lambda co, w: wsum(w, ('neck', 'spine_03', 'clavicle')) > 0.5 and co.z > 1.40 and abs(co.x) < 0.2, key + '_cowl')
            ob = join([ob, sh], key)
        cloth(ob, spec['ease'], smooth=10, body=body)
        skin(ob, arm, body)
        if kind == 'scarf':   # the knot at the nape
            k = bpy.data.objects.new(key + '_knot', bpy.data.meshes.new(key + '_knot')); bpy.context.collection.objects.link(k)
            kb = bmesh.new(); bmesh.ops.create_uvsphere(kb, u_segments=10, v_segments=6, radius=0.035)
            for v in kb.verts: v.co = Vector((v.co.x * 1.3, v.co.y + cy + ry + 0.01, v.co.z * 0.8 + top - 0.15))
            kb.to_mesh(k.data); kb.free(); tidy(k)
            g = k.vertex_groups.new(name='Head'); g.add(list(range(len(k.data.vertices))), 1.0, 'REPLACE')
            k.parent = arm; k.matrix_parent_inverse = arm.matrix_world.inverted(); k.modifiers.new('armature', 'ARMATURE').object = arm
            ob = join([ob, k], key)
        if kind == 'hood':   # a point at the back
            for v in ob.data.vertices:
                if v.co.z > top - 0.05 and v.co.y > cy: v.co.y += 0.03 * (v.co.z - top + 0.05) / 0.05
        return ob
    bm = bmesh.new()
    if True:   # brimmed hat: a crown and a brim
        bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=rx + 0.012, radius2=rx - 0.01, depth=0.11)
        for v in bm.verts: v.co = Vector((v.co.x, v.co.y * (ry / rx) + cy, v.co.z + top - 0.02))
        brim = bmesh.ops.create_circle(bm, cap_ends=True, segments=28, radius=rx + 0.09)
        for v in brim['verts']: v.co = Vector((v.co.x, v.co.y * ((ry + 0.08) / (rx + 0.09)) + cy, top - 0.065))
    me = bpy.data.meshes.new(key); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(key, me); bpy.context.collection.objects.link(ob); tidy(ob)
    m = ob.modifiers.new('thick', 'SOLIDIFY'); m.thickness = 0.008; m.offset = 0; m.use_rim = True
    apply_mods(ob)
    g = ob.vertex_groups.new(name='Head'); g.add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')
    ob.parent = arm; ob.matrix_parent_inverse = arm.matrix_world.inverted()
    a = ob.modifiers.new('armature', 'ARMATURE'); a.object = arm
    return ob

def export(arm, ob, path):
    for o in bpy.context.selected_objects: o.select_set(False)
    arm.select_set(True); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_animations=False,
                              export_skins=True, export_materials='EXPORT', export_image_format='NONE', export_yup=True)

def fit_check(arm, body, obs):
    """the body played through the clips: how much of it pokes through each garment, and how deep"""
    # what each garment covers: the body's points from which a ray outwards meets the garment (at rest). In a pose a
    # covered point whose outward ray no longer meets it, but whose inward ray does, has gone through the cloth.
    bpy.ops.import_scene.gltf(filepath=ANIM)
    acts = [a for a in bpy.data.actions if a.name.lower() in ('idle', 'walk', 'run', 'jump', 'talk', 'sprint')]
    print('  fit check clips:', [a.name for a in acts])
    arm.animation_data_create()
    dg = bpy.context.evaluated_depsgraph_get()
    def state(ob):
        e = ob.evaluated_get(dg); me = e.to_mesh(); mw = e.matrix_world
        vs = [mw @ v.co for v in me.vertices]; ns = [(mw.to_3x3() @ v.normal).normalized() for v in me.vertices]
        ps = [tuple(p.vertices) for p in me.polygons]; e.to_mesh_clear()
        return vs, ns, ps
    # layer against layer: what lies under another (trousers under a tunic's skirt, in boots; a shirt under an apron,
    # a cloak) must stay under it in every pose; under our garments no body is drawn, so the body itself does not count
    pairs = [(a, b) for a, b in LAYERS if a in obs and b in obs]
    arm.data.pose_position = 'REST'; dg.update()
    covered = {}
    for a, b in pairs:
        iv, inn, _ = state(obs[a]); ov, _, ops = state(obs[b]); tree = BVHTree.FromPolygons(ov, ops)
        covered[(a, b)] = [i for i, (p, n) in enumerate(zip(iv, inn)) if tree.ray_cast(p + n * 0.001, n, 0.12)[0] is not None]
    arm.data.pose_position = 'POSE'
    res = {pr: [0, 0, []] for pr in pairs}
    for act in acts:
        arm.animation_data.action = act
        if hasattr(arm.animation_data, 'action_slot') and getattr(act, 'slots', None): arm.animation_data.action_slot = act.slots[0]
        f0, f1 = act.frame_range
        for f in (f0, f0 + (f1 - f0) * 0.25, (f0 + f1) / 2, f0 + (f1 - f0) * 0.75):
            bpy.context.scene.frame_set(int(f)); dg.update()
            st = {k: state(o) for k, o in obs.items() if any(k in pr for pr in pairs)}
            for a, b in pairs:
                iv, inn, _ = st[a]; ov, _, ops = st[b]; tree = BVHTree.FromPolygons(ov, ops)
                for i in covered[(a, b)]:
                    p, n = iv[i], inn[i]; res[(a, b)][0] += 1
                    if tree.ray_cast(p + n * 0.001, n, 0.15)[0] is not None: continue
                    back = tree.ray_cast(p, -n, 0.1)
                    if back[0] is not None: res[(a, b)][1] += 1; res[(a, b)][2].append(back[3])
    worst = 0.0
    for (a, b), (n, bad, deep) in res.items():
        deep.sort(); p95 = deep[int(len(deep) * 0.95)] if deep else 0
        worst = max(worst, 100 * bad / max(n, 1))
        print(f'  fit {a:11s} under {b:11s} {len(covered[(a, b)]):5d} points; through it in poses: {100 * bad / max(n, 1):5.2f} %'
              f' (95 % within {p95 * 100:.1f} cm, deepest {max(deep or [0]) * 100:.1f} cm)')
    return worst

# what is worn under what
LAYERS = [('trousers', 'tunic'), ('breeches', 'tunic'), ('trousers', 'robe'), ('trousers', 'shirt'), ('breeches', 'shirt'),
          ('trousers', 'boots'), ('breeches', 'boots'), ('shirt', 'apron'), ('tunic', 'apron'), ('trousers', 'apron'),
          ('shirt', 'smithapron'), ('tunic', 'smithapron'), ('shirt', 'cloak'), ('tunic', 'cloak'), ('robe', 'cloak'),
          ('longsleeve', 'cloak')]

def main():
    os.makedirs(OUT, exist_ok=True)
    cat = {}
    for sex, b in (('Male', 'm'), ('Female', 'f')):
        arm, body = load(sex)
        made = {}
        for key, spec in GARMENTS.items():
            ob = garment(arm, body, f'{b}_{key}', spec)
            uv_project(ob) if spec['slot'] != 'arms' else None
            for p in ob.data.polygons: p.use_smooth = True   # cloth is soft, not faceted
            made[key] = ob
            export(arm, ob, os.path.join(OUT, f'{b}_{key}.glb'))
            cat[key] = {k: v for k, v in spec.items() if k in ('slot', 'fabric', 'hides')}
            print(f'{b}_{key}: {len(ob.data.vertices)} vertices')
        if CHECK: fit_check(arm, body, {k: o for k, o in made.items() if GARMENTS[k]['slot'] != 'hat'})
        if RENDER: preview(arm, body, made, b)
    json.dump(cat, open(os.path.join(OUT, 'own.json'), 'w'), indent=1)

# --render: a look at whole outfits while making them (Blender's quick workbench, flat colours: the shapes, not the
# fabrics), front and three-quarter, into tools/core/people/own/preview_<base>.png
RENDER = '--render' in sys.argv
OUTFITS = [('shirt', 'longsleeve', 'trousers', 'boots'), ('tunic', 'longsleeve', 'trousers', 'boots', 'cap'),
           ('robe', 'longsleeve', 'shoes', 'cloak'), ('shirt', 'shortsleeve', 'breeches', 'shoes', 'smithapron'),
           ('tunic', 'longsleeve', 'trousers', 'shoes', 'apron', 'scarf'), ('robe', 'longsleeve', 'shoes', 'cowl')]
TONES = {'linen': (0.78, 0.72, 0.6, 1), 'wool': (0.45, 0.33, 0.24, 1), 'leather': (0.3, 0.2, 0.13, 1)}

def preview(arm, body, made, b):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'
    sc.display.shading.show_shadows = True; sc.render.resolution_x, sc.render.resolution_y = 1800, 700
    sc.render.film_transparent = False; sc.world = sc.world or bpy.data.worlds.new('w')
    for name, col in TONES.items():
        m = bpy.data.materials.get('LWQ_' + name)
        if m: m.diffuse_color = col
    for m in body.data.materials: m.diffuse_color = (0.72, 0.52, 0.42, 1)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0 * 1.8 / 0.7 * 0.7 / 1.8 * 1.9
    import mathutils
    shown = [o for o in made.values()]
    for view, rot in (('front', 0.0), ('side', 0.7)):
        for o in shown: o.hide_render = True
        frames = []
        # each outfit side by side, 0.9 m apart: move copies
        copies = []
        for i, fit in enumerate(OUTFITS):
            dx = (i - (len(OUTFITS) - 1) / 2) * 0.85
            for k in ('__body__',) + fit:
                src = body if k == '__body__' else made[k]
                c = src.copy(); c.data = src.data; sc.collection.objects.link(c)
                c.hide_render = False; c.location.x += dx; copies.append(c)
        cam.data.ortho_scale = 5.4
        cam.location = mathutils.Vector((math.sin(rot) * -6, -6 * math.cos(rot), 0.95)); cam.rotation_euler = (math.radians(90), 0, -rot)
        body.hide_render = True
        sc.render.filepath = os.path.join(OUT, f'preview_{b}_{view}.png'); bpy.ops.render.render(write_still=True)
        for c in copies: bpy.data.objects.remove(c)
        body.hide_render = False

main()
