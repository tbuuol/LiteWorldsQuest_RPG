"""Bakes the people kit: content/core/people/kit/ — two base bodies (m, f) in their underwear, all on one skeleton,
all with the same shape keys, so the game puts any person together from a look (client/src/kit.js).

    blender -b --factory-startup -noaudio --python tools/bake/kit.py -- [m|f ...]

What comes out, per base b:
  b_body.glb       the body (skin from kit/skin/<age>_<sex>.jpg at play time, tinted to the look's tone), eyes, eyelashes, its underwear; the skeleton
  b_<part>.glb     each part alone, skinned to the same skeleton: hair styles, brows
  b.json           the skeleton's joints at rest, how each shape key moves them, the body's zones
and once: kit/skin/*.jpg, kit/eyes/*.jpg, kit/hair/*.png, kit/tex/*.jpg, kit.json (what exists, for whom), and the
clips (anim.glb, strafe.glb: copies of the core's, tools/core/people/std).

The underwear (braies for both; for the woman a top: a band around the bust, a strap over each shoulder) is the
body's own surface there, cut along clean lines and stood a few millimetres off: it lies on the body's surface at
every shape, so it fits them all. The skin well under it is not in the file.

Zones: every vertex of body and underwear says which part of the body it is (attribute _ZONE, the index in ZONES):
what a garment covers is not drawn (clothes come later; the attribute is baked now so the body need not be again).

Shape keys (all meshes): weight_hi, weight_lo, muscle_hi, muscle_lo, age_old, age_young (to a child of ~11),
race_african, race_asian, and face features (one key each, weights -1..1 in play). Height is the figure's scale.
Each key is the same body made by MakeHuman (MPFB 2, CC0) at that setting, every part fitted to it again; so hair
keeps fitting whatever the look says.

The skeleton is the one of Quaternius' Universal Animation Library (CC0), bone for bone (its rest orientations, its
T pose), under the names the clips of the game use (pelvis, spine_01, ..., Head): every body is stood in that T pose
(each limb along the library's bone), and that is its rest; the joints sit where this body has them. So the clips
play on every person as they are."""
import bpy, bmesh, sys, os, json, math, importlib, addon_utils, base64, shutil
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.environ.get('KIT_OUT') or os.path.join(ROOT, 'content', 'core', 'people', 'kit')   # KIT_OUT: a trial bake elsewhere
ASSETS = os.environ.get('MHASSETS', '/root/dl/mhassets/x')
CORE = os.path.join(ROOT, 'tools', 'core', 'people', 'std')   # the clips
TEX = 512

addon_utils.enable("bl_ext.user_default.mpfb", default_set=True, persistent=True)
def imp(pkg, key):
    return getattr(importlib.import_module("bl_ext.user_default." + pkg), key)
HumanService = imp("mpfb.services.humanservice", "HumanService")
AssetService = imp("mpfb.services.assetservice", "AssetService")
TargetService = imp("mpfb.services.targetservice", "TargetService")

HAIR = ['short01', 'short02', 'short03', 'short04', 'bob01', 'bob02', 'long01', 'ponytail01', 'braid01', 'afro01']
BROWS = ['eyebrow001', 'eyebrow003', 'eyebrow006', 'eyebrow009', 'eyebrow010', 'eyebrow012']
# macro settings of the bases, and of each shape key (the change from the base)
BASE = {'m': {'gender': 1.0}, 'f': {'gender': 0.0}}
NEUTRAL = {'age': 0.5, 'muscle': 0.5, 'weight': 0.5, 'height': 0.5, 'proportions': 0.5}
MACRO_KEYS = {
    'weight_hi': {'weight': 0.9}, 'weight_lo': {'weight': 0.12},
    'muscle_hi': {'muscle': 0.9}, 'muscle_lo': {'muscle': 0.15},
    'age_old': {'age': 0.92}, 'age_young': {'age': 0.1875},
    'race_african': {'race': {'african': 1.0, 'asian': 0.0, 'caucasian': 0.0}},
    'race_asian': {'race': {'african': 0.0, 'asian': 1.0, 'caucasian': 0.0}},
    'breast_hi': {'cupsize': 0.9}, 'breast_lo': {'cupsize': 0.1},
}
FACE_KEYS = {
    'nose_wide': ['nose/nose-scale-horiz-incr'], 'nose_long': ['nose/nose-scale-vert-incr'], 'nose_hump': ['nose/nose-hump-incr'],
    'jaw_wide': ['chin/chin-width-incr'], 'chin': ['chin/chin-prominent-incr'],
    'cheekbones': ['cheek/l-cheek-bones-incr', 'cheek/r-cheek-bones-incr'], 'mouth_wide': ['mouth/mouth-scale-horiz-incr'],
    'face_round': ['head/head-fat-incr'], 'eyes_big': ['eyes/l-eye-scale-incr', 'eyes/r-eye-scale-incr'],
    # more of the head and the face (the first nine keep their places: looks rolled from a seed stay as they were)
    'head_oval': ['head/head-oval'], 'head_square': ['head/head-square'], 'forehead': ['forehead/forehead-scale-vert-incr'],
    'ears_big': ['ears/l-ear-scale-incr', 'ears/r-ear-scale-incr'], 'ears_out': ['ears/l-ear-wing-incr', 'ears/r-ear-wing-incr'],
    'eyes_apart': ['eyes/l-eye-trans-out', 'eyes/r-eye-trans-out'], 'eyes_high': ['eyes/l-eye-trans-up', 'eyes/r-eye-trans-up'],
    'eyes_slant': ['eyes/l-eye-corner2-up', 'eyes/r-eye-corner2-up'], 'nose_tip': ['nose/nose-point-up'],
    'nostrils': ['nose/nose-flaring-incr'], 'lip_upper': ['mouth/mouth-upperlip-volume-incr'],
    'lip_lower': ['mouth/mouth-lowerlip-volume-incr'], 'mouth_high': ['mouth/mouth-trans-up'],
    'chin_forward': ['chin/chin-prognathism-incr'], 'chin_long': ['chin/chin-height-incr'],
    'cheeks': ['cheek/l-cheek-volume-incr', 'cheek/r-cheek-volume-incr'],
}
# the build beyond weight and muscle: one MakeHuman target each (or a pair); a slider at -1 is the target taken away
BUILD_KEYS = {
    'belly': ['stomach/stomach-pregnant-incr'], 'hips': ['hip/hip-scale-horiz-incr'], 'bottom': ['buttocks/buttocks-volume-incr'],
    'shoulders': ['torso/measure-shoulder-dist-incr'], 'torso_long': ['torso/torso-scale-vert-incr'],
    'neck_long': ['neck/neck-scale-vert-incr'], 'neck_thick': ['neck/measure-neck-circ-incr'],
    'arms_long': ['arms/measure-upperarm-length-incr', 'arms/measure-lowerarm-length-incr'],
    'legs_long': ['legs/measure-upperleg-height-incr', 'legs/measure-lowerleg-height-incr'],
    'hands': ['hands/l-hand-scale-incr', 'hands/r-hand-scale-incr'], 'feet': ['feet/l-foot-scale-incr', 'feet/r-foot-scale-incr'],
}
TARGET_KEYS = {**FACE_KEYS, **BUILD_KEYS}
KEYS = list(MACRO_KEYS) + list(TARGET_KEYS)
# what is worn: pieces from MakeHuman's asset packs (CC0 each, checked piece by piece in its .mhclo; downloaded to
# PACKS from files.makehumancommunity.org/asset_packs/<pack>/<pack>_cc0.zip, not in the repository):
# name -> (pack, the piece's folder, the colour it has undyed, the places it takes, its picture).
# A piece's number in this list is its bit in the _HIDE attribute (what lies under it is not drawn): new pieces go
# at the end. Places: two pieces that share one are not worn together ('over': what hangs over the hips, so no long
# skirt under the tunic's own). Picture: None its own (grey, wear_<name>.jpg), another piece's name, or 'linen'
# (the kit's plain weave, where the piece's own print is of another age).
PACKS = os.environ.get('MHPACKS', '/root/dl/mhpacks')
WEAR_ALL = {
    'tunic': ('suits02', 'rehmanpolanski_viking_tunic', '#6f747a', ['torso', 'over'], None),
    'pants': ('suits02', 'rehmanpolanski_viking_pants', '#7a5a3c', ['legs'], None),
    'boots': ('suits02', 'rehmanpolanski_viking_boots', '#6a4a30', ['feet'], None),
    'robe': ('suits02', 'donitz_monk_robe', '#4a3020', ['torso', 'over'], None),
    'hood': ('suits02', 'donitz_monk_robe_hood', '#4a3020', ['head'], 'robe'),
    'woolpants': ('pants01', 'toigo_wool_pants', '#3a3a40', ['legs'], None),
    'skirt': ('skirts01', 'toigo_long_full_skirt', '#5a7a3a', ['legs', 'over'], 'linen'),
    'shoes': ('shoes01', 'toigo_ankle_boots_male', '#4a3020', ['feet'], None),
    'gloves': ('gloves01', 'toigo_gloves_short', '#4a3020', ['hands'], None),
    'shirt': ('shirts01', 'toigo_fisherman_sweater', '#b8a888', ['torso'], None),
}
WEAR = {k: v for k, v in WEAR_ALL.items() if k in os.environ.get('KIT_WEAR', ','.join(WEAR_ALL)).split(',')}
# worn over one another, innermost first: what lies under a piece further on is not drawn (as the skin is not)
WEAR_LAYERS = ['gloves', 'shirt', 'pants', 'woolpants', 'shoes', 'boots', 'skirt', 'tunic', 'robe', 'hood']
WEAR_LONG = ['robe', 'skirt']  # they hang free below the hips: nothing down there is hidden under them (legs and boots show under a lifted hem)
                               # (kit.json wearHem: the client carries their cloth below the hips on springs, kit.js)
WEAR_SLIM = ['skirt']           # full skirts made to hang closer about the hips (slim)
WEAR_NO_HAIR = ['hood']        # worn, the hair is not drawn (it would stand through the cloth)
WEAR_START = ['tunic', 'pants', 'boots']   # what a new traveller wears
SKIN_BIG = 2048                # the skins once more at MakeHuman's own size (kit/skin2048): what the client takes (?skin=1024: the smaller set)
WEAR_COLOURS = ['#e8e2d0', '#b8a888', '#6f747a', '#3a3a40', '#7a5a3c', '#6a4a30', '#4a3020', '#8a2a22', '#b8642a', '#c8a83a',
                '#5a7a3a', '#2f5a4a', '#3a5a8a', '#2a3460', '#5a3a6a', '#8a4a6a']
# beards: caps cut from the face's own skin (MakeHuman has none); name -> (the picture, how far over the skin)
BEARDS = {'stubble': ('beard_stubble', 0.0008), 'short': ('beard_full', 0.0025), 'moustache': ('beard_full', 0.0025),
          'goatee': ('beard_full', 0.0025)}
UAL = os.environ.get('UAL', '/root/dl/ual/x/gltf-universal-animation-library-main/glTF/AnimationLibrary_Godot_Standard.gltf')
# MakeHuman game-engine bone -> library bone (the same 53, one each)
MH2UAL = {'Root': 'root', 'pelvis': 'DEF-hips', 'spine_01': 'DEF-spine.001', 'spine_02': 'DEF-spine.002', 'spine_03': 'DEF-spine.003',
          'neck_01': 'DEF-neck', 'head': 'DEF-head'}
for _s, _t in (('L', 'l'), ('R', 'r')):
    MH2UAL.update({f'clavicle_{_t}': f'DEF-shoulder.{_s}', f'upperarm_{_t}': f'DEF-upper_arm.{_s}', f'lowerarm_{_t}': f'DEF-forearm.{_s}',
                   f'hand_{_t}': f'DEF-hand.{_s}', f'thigh_{_t}': f'DEF-thigh.{_s}', f'calf_{_t}': f'DEF-shin.{_s}',
                   f'foot_{_t}': f'DEF-foot.{_s}', f'ball_{_t}': f'DEF-toe.{_s}'})
    for _f in ('index', 'middle', 'pinky', 'ring'):
        for _k in (1, 2, 3):
            MH2UAL[f'{_f}_0{_k}_{_t}'] = f'DEF-f_{_f}.0{_k}.{_s}'
    for _k in (1, 2, 3):
        MH2UAL[f'thumb_0{_k}_{_t}'] = f'DEF-thumb.0{_k}.{_s}'
# the names the game's clips use: MakeHuman's game-engine names, but for the head and the root
OUTNAME = lambda mh: {'Root': 'root', 'head': 'Head'}.get(mh, mh)
# the body's zones (attribute _ZONE holds the index): which bones' skin each is
ZONES = ['head', 'neck', 'chest', 'belly', 'hips', 'upperarm', 'forearm', 'hand', 'thigh', 'calf', 'foot']
ZONE_OF = {'head': 'head', 'neck_01': 'neck', 'spine_03': 'chest', 'spine_02': 'chest', 'clavicle': 'chest', 'spine_01': 'belly',
           'pelvis': 'hips', 'Root': 'hips', 'upperarm': 'upperarm', 'lowerarm': 'forearm', 'hand': 'hand', 'index': 'hand',
           'middle': 'hand', 'ring': 'hand', 'pinky': 'hand', 'thumb': 'hand', 'thigh': 'thigh', 'calf': 'calf', 'foot': 'foot',
           'ball': 'foot'}
# skin tones, albino to dark: the colour the skin's texture is tinted to (its mean becomes this)
TONES = ['#f4e6e0', '#ecc9ae', '#d6a480', '#b47f56', '#80563a', '#4c3122']
AGES = ['young', 'middleage', 'old']
HAIR_COLOURS = ['#141210', '#2a1a10', '#4a3020', '#6a4a2a', '#8a4a1e', '#a0682e', '#c8a060', '#d8c9a0', '#8a8a86', '#d9d6cf',
                # more of nature, then what only dye or magic gives (the dice keep to the first seven)
                '#f0e2b8', '#e8b070', '#c0501c', '#a02818', '#f4f4f4',
                '#d01818', '#7a0c14', '#e07a20', '#e0c030', '#8ac840', '#1e8a4a', '#30a8c0', '#2850c0', '#1a2a6a',
                '#8040c0', '#4a1e7a', '#e060a0', '#f0a0c8']
# eye colours beyond MakeHuman's nine: its iris drawn anew in the colour (name -> colour)
EYES_MORE = {'hazel': '#8a7430', 'amber': '#c8901e', 'gold': '#e6c63c', 'orange': '#d86a1a', 'red': '#c81414', 'crimson': '#7a0a10',
             'pink': '#e070a8', 'violet': '#8a50d0', 'purple': '#4e2088', 'turquoise': '#20b4aa', 'emerald': '#1a9a48', 'lime': '#8ccc48',
             'darkbrown': '#3a2012', 'black': '#18161a', 'silver': '#c4c8cc', 'white': '#f0f0f0'}
WORN = {}      # piece -> its object on the human made last (make_human)
UREST = {}     # library bone -> (world rotation 3x3, length, parent)
UORDER = []    # library bones, parents first


# ---------------------------------------------------------------- scene helpers
def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.actions):
        for x in list(coll):
            if x.users == 0:
                coll.remove(x)


def hexcol(h, a=1.0):
    h = h.lstrip('#')
    return tuple((int(h[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)) + (a,)


def target_path(rel):
    d = os.path.join(os.path.dirname(importlib.import_module("bl_ext.user_default.mpfb").__file__), 'data', 'targets')
    for ext in ('.target.gz', '.target'):
        p = os.path.join(d, rel + ext)
        if os.path.exists(p):
            return p
    raise FileNotFoundError(rel)


def make_human(base, key):
    """the human of base b at shape key `key` (None: the base itself), rigged, with eyes, lashes, brows, every hair"""
    clear()
    macro = TargetService.get_default_macro_info_dict()
    macro.update(NEUTRAL); macro.update(BASE[base])
    macro['race'] = {'african': 0.0, 'asian': 0.0, 'caucasian': 1.0}
    if key in MACRO_KEYS:
        for k, v in MACRO_KEYS[key].items():
            macro[k] = dict(v) if isinstance(v, dict) else v
    human = HumanService.create_human(macro_detail_dict=macro, mask_helpers=False)
    if key in TARGET_KEYS:
        for rel in TARGET_KEYS[key]:
            TargetService.load_target(human, target_path(rel), weight=1.0)
    rig = HumanService.add_builtin_rig(human, 'game_engine')
    pose_to_ual(rig)
    for sub, name, kind in [('eyes', 'low-poly', 'Eyes'), ('eyelashes', 'eyelashes01', 'Eyelashes')] + \
            [('eyebrows', b, 'Eyebrows') for b in BROWS] + [('hair', h, 'Hair') for h in HAIR]:
        p = AssetService.find_asset_absolute_path(name + '.mhclo', asset_subdir=sub)
        HumanService.add_mhclo_asset(p, human, asset_type=kind, material_type='GAMEENGINE', subdiv_levels=0)
    WORN.clear()
    for name, (pack, folder, *_r) in WEAR.items():
        d = os.path.join(PACKS, pack, 'x', 'clothes', folder)
        before = set(bpy.data.objects)
        HumanService.add_mhclo_asset(os.path.join(d, folder + '.mhclo'), human, asset_type='Clothes', material_type='GAMEENGINE', subdiv_levels=0)
        new = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
        assert len(new) == 1, (name, [o.name for o in new])
        WORN[name] = new[0]
    return human, rig


def read_ual():
    """the library's skeleton at rest: each bone's world rotation, length, parent; parents first"""
    clear()
    bpy.ops.import_scene.gltf(filepath=UAL)
    arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    W = arm.matrix_world
    def walk(b):
        UORDER.append(b.name)
        for c in b.children:
            walk(c)
    for b in arm.data.bones:
        if not b.parent:
            walk(b)
    for b in arm.data.bones:
        UREST[b.name] = ((W @ b.matrix_local).to_quaternion().to_matrix(), b.length * W.to_scale().x, b.parent.name if b.parent else None)
    clear()


def pose_to_ual(rig):
    """stand the MakeHuman body in the library's T pose: top down, every bone turned (the least turn) to point as the
    library's bone points. Root and hips keep theirs (they only carry the whole and the pelvis' blob)"""
    Rr = rig.matrix_world.to_quaternion().to_matrix()
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    def walk(b):
        yield b
        for c in b.children:
            yield from walk(c)
    for b in [x for r in rig.data.bones if not r.parent for x in walk(r)]:
        if b.name in ('Root', 'pelvis') or MH2UAL.get(b.name) not in UREST:
            continue
        bpy.context.view_layer.update()
        pb = rig.pose.bones[b.name]
        cur = pb.matrix.copy()
        d_now = (cur.to_3x3() @ Vector((0, 1, 0))).normalized()
        d_want = (Rr.inverted() @ (UREST[MH2UAL[b.name]][0] @ Vector((0, 1, 0)))).normalized()
        new = d_now.rotation_difference(d_want).to_matrix() @ cur.to_3x3()
        pb.matrix = Matrix.Translation(cur.translation) @ new.to_4x4()
    bpy.context.view_layer.update()


def ual_rig(J):
    """the export skeleton: the library's bones (names, rest rotations, hierarchy) with this body's joints and lengths"""
    arm = bpy.data.armatures.new('Rig')
    ob = bpy.data.objects.new('Rig', arm)
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    ual2mh = {v: k for k, v in MH2UAL.items()}
    eb_of = {}
    for name in UORDER:
        R, ulen, parent = UREST[name]
        head, length = J[ual2mh[name]]
        eb = arm.edit_bones.new(OUTNAME(ual2mh[name]))
        eb.head = Vector(head)
        eb.tail = Vector(head) + R @ Vector((0, max(length, 0.01), 0))
        eb.align_roll(R @ Vector((0, 0, 1)))
        if parent:
            eb.parent = eb_of[parent]
        eb_of[name] = eb
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def proxies(human, rig):
    """the fitted assets by name: 'hair:short02', 'brows:eyebrow001', 'eyes', 'lashes'"""
    out = {}
    for name, o in WORN.items():
        out['wear:' + name] = o
    for o in set(human.children) | set(rig.children):
        if o.type != 'MESH' or o is human or o in WORN.values():
            continue
        n = o.name.lower()
        for h in HAIR:
            if h in n:
                out['hair:' + h] = o
        for b in BROWS:
            if b in n:
                out['brows:' + b] = o
        if 'low-poly' in n:
            out['eyes'] = o
        if 'eyelashes' in n:
            out['lashes'] = o
    return out


def coords(obj):
    """world coordinates of every vertex as it stands in the T pose (shape keys and the armature applied, nothing else)"""
    mods = [(m, m.show_viewport) for m in obj.modifiers]
    for m, _ in mods:
        m.show_viewport = m.type == 'ARMATURE'
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    for m, v in mods:
        m.show_viewport = v
    M = obj.matrix_world
    a = np.array([tuple(M @ v.co) for v in me.vertices], np.float64)
    bpy.data.meshes.remove(me)
    return a


def joints(rig):
    """each MakeHuman bone in the T pose: its head (world) and its length"""
    W = rig.matrix_world
    sc = W.to_scale().x
    return {b.name: (tuple(W @ rig.pose.bones[b.name].head), b.length * sc) for b in rig.data.bones}


def frozen_copy(obj, name):
    """the object as it stands, without modifiers, keeping its vertex groups and UVs; an int attribute 'src' holds
    each vertex's index in the original (to take the same vertex from another shape)"""
    mods = [(m, m.show_viewport) for m in obj.modifiers]
    for m, _ in mods:
        m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    for m, v in mods:
        m.show_viewport = v
    me.materials.clear()
    if me.shape_keys:
        pass
    a = me.attributes.new('src', 'INT', 'POINT')
    a.data.foreach_set('value', np.arange(len(me.vertices), dtype=np.int32))
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.matrix_world = obj.matrix_world.copy()
    for g in obj.vertex_groups:
        o.vertex_groups.new(name=g.name)
    return o


def src_of(o):
    a = np.zeros(len(o.data.vertices), np.int32)
    o.data.attributes['src'].data.foreach_get('value', a)
    return a


def keep(o, test):
    """keep only vertices where test(world_co, {group_name: weight}) holds"""
    names = {g.index: g.name for g in o.vertex_groups}
    bm = bmesh.new(); bm.from_mesh(o.data)
    dl = bm.verts.layers.deform.active
    M = o.matrix_world
    kill = [v for v in bm.verts if not test(M @ v.co, {names[k]: w for k, w in v[dl].items()} if dl else {})]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(o.data); bm.free()


def set_coords(o, world):
    Mi = o.matrix_world.inverted()
    for v, p in zip(o.data.vertices, world):
        v.co = Mi @ Vector(p)
    o.data.update()


def loosen(o, base, smooth=6, factor=0.5, extra_group=None, extra=0.0):
    """cloth, not paint: out along the normals, plus `extra` where a group pulls (sleeves), then smoothed so the body's
    shapes melt into hanging cloth; the open edges stay"""
    me = o.data; me.update()
    gi = {g.index for g in o.vertex_groups if extra_group and g.name.startswith(extra_group)}
    for v in me.vertices:
        f = sum(g.weight for g in v.groups if g.group in gi) if gi else 0.0
        v.co += v.normal * (base + extra * f)
    bm = bmesh.new(); bm.from_mesh(me)
    inner = [v for v in bm.verts if not v.is_boundary]
    for _ in range(smooth):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=factor, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me); bm.free(); me.update()


def world_coords(o):
    M = o.matrix_world
    return np.array([tuple(M @ v.co) for v in o.data.vertices], np.float64)


# ---------------------------------------------------------------- underwear, zones
def zone_of(groups):
    """the zone a vertex is of: where most of its weight is"""
    z = {}
    for n, w in groups.items():
        k = ZONE_OF.get(n) or ZONE_OF.get(n.rsplit('_', 1)[0]) or ZONE_OF.get(n.split('_')[0])
        if k:
            z[k] = z.get(k, 0.0) + w
    return ZONES.index(max(z, key=z.get)) if z else ZONES.index('hips')


def underwear_cut(b, J, body_world, groups):
    """where the underwear is, as a shape (decided once on the base, in the T pose): f(p) > 0 inside the cloth, its
    zero line the cloth's edge. Braies from under the navel to a hand below the crotch; for the woman a top: closed
    all round from under the bust up to just under the armpits, a rounded neckline, a strap over each shoulder, the
    armhole a curve from the strap down to the side. Returns f and deep(p) for the skin well under the cloth"""
    z = lambda n: J[n][0][2]
    hip = (z('thigh_l') + z('thigh_r')) / 2
    waist, hem = hip + 0.10, hip - 0.17
    cx = (J['thigh_l'][0][0] + J['thigh_r'][0][0]) / 2
    top = None
    if b == 'f':
        arm = lambda g: sum(w for n, w in g.items() if n.startswith(('upperarm_', 'lowerarm_', 'hand_')))
        chest = [i for i, p in enumerate(body_world) if hip + 0.25 < p[2] < z('neck_01') - 0.08 and arm(groups[i]) < 0.2]
        bust = body_world[min(chest, key=lambda i: body_world[i][1])][2]
        sx = abs(J['upperarm_l'][0][0] - cx)                     # the shoulder joint, from the middle
        # the underside of the arms: the side of the top ends a finger under it, so it closes under the armpit
        under_arm = min(p[2] for i, p in enumerate(body_world) if arm(groups[i]) > 0.5 and abs(p[0] - cx) > sx - 0.01)
        lo = bust - 0.075
        side = max(under_arm - 0.012, lo + 0.06)
        S = max(z('upperarm_l') - 0.03, side + 0.02)             # where neckline and armhole run into the strap
        mid = min(bust + 0.065, S - 0.05)                        # the neckline at the middle
        s0 = 0.50 * sx; s1 = s0 + 0.036                          # the strap, from the middle: between neck and shoulder
        w = max(0.03, sx - 0.015 - s1)                           # the armhole's width
        top = (lo, side, S, mid, s0, s1, w, z('head') - 0.02)
        print('top', b, 'bust %.3f lo %.3f side %.3f S %.3f mid %.3f s0 %.3f s1 %.3f w %.3f' % (bust, lo, side, S, mid, s0, s1, w))
    def f(p):
        x, pz = abs(p[0] - cx), p[2]
        v = min(pz - hem, waist - pz)
        if top:
            lo, side, S, mid, s0, s1, w, roof = top
            if x <= s0:      # neckline: a quarter ellipse, upright where it meets the strap
                edge = S - (S - mid) * math.sqrt(max(0.0, 1 - (x / s0) ** 2))
            elif x <= s1:
                edge = S
            else:            # armhole: upright at the strap, level where it reaches the side
                u = min(1.0, (x - s1) / w)
                edge = side + (S - side) * (1 - math.sqrt(max(0.0, 1 - (1 - u) ** 2)))
            v = max(v, min(pz - lo, edge - pz), min(x - s0, s1 - x, roof - pz, pz - (S - 0.01)))
        return v
    def deep(p, m=0.015):
        return all(f((p[0] + dx, p[1], p[2] + dz)) > 0 for dx, dz in ((0, 0), (m, 0), (-m, 0), (0, m), (0, -m), (m, m), (-m, m), (m, -m), (-m, -m)))
    return f, deep


def cut_cloth(body, f):
    """a copy of the body (standing as it stands), cut along the zero line of f, only what is inside kept: every
    edge that crosses the line is parted exactly there, so the cloth's rim is the line itself, not the mesh's steps"""
    o = bpy.data.objects.new('underwear', body.data.copy())
    bpy.context.collection.objects.link(o)
    o.matrix_world = body.matrix_world.copy()
    for g in body.vertex_groups:
        o.vertex_groups.new(name=g.name)
    M = o.matrix_world
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    val = {}
    for v in bm.verts:
        d = f(M @ v.co)
        val[v] = d if abs(d) > 1e-6 else 1e-6
    new = []
    for e in bm.edges[:]:
        v0, v1 = e.verts
        if (val[v0] > 0) == (val[v1] > 0):
            continue
        p0, p1 = M @ v0.co, M @ v1.co
        t0, t1 = 0.0, 1.0                                   # the crossing, halved in on (f is not straight along the edge)
        for _ in range(24):
            t = (t0 + t1) / 2
            if (f(p0.lerp(p1, t)) > 0) == (val[v0] > 0):
                t0 = t
            else:
                t1 = t
        t = min(0.999, max(0.001, (t0 + t1) / 2))
        _e, nv = bmesh.utils.edge_split(e, v0, t)
        val[nv] = 0.0; new.append(nv)
    bmesh.ops.connect_verts(bm, verts=new)
    bmesh.ops.delete(bm, geom=[x for x in bm.faces if f(M @ x.calc_center_median()) <= 0], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(o.data); bm.free(); o.data.update()
    return o


def follow(o, body, body_world):
    """each of the cloth's vertices as a point of the body's surface: the three body vertices of the triangle it lies
    on and its weights there, so it can be put where they are at any other shape"""
    from mathutils.bvhtree import BVHTree
    from mathutils.interpolate import poly_3d_calc
    body.data.calc_loop_triangles()
    tris = [tuple(t.vertices) for t in body.data.loop_triangles]
    pts = [Vector(p) for p in body_world]
    bvh = BVHTree.FromPolygons(pts, tris)
    idx = np.zeros((len(o.data.vertices), 3), np.int64); wts = np.zeros((len(o.data.vertices), 3), np.float64)
    M = o.matrix_world
    for v in o.data.vertices:
        loc, _n, ti, _d = bvh.find_nearest(M @ v.co)
        idx[v.index] = tris[ti]
        wts[v.index] = poly_3d_calc([pts[i] for i in tris[ti]], loc)
    return idx, wts


def keep_off(pts, body, body_world, d, o):
    """the cloth's points, none of them nearer than d over the body's surface (smoothing pulls cloth into hollows and
    through the skin at its rims); puts them on the object too"""
    from mathutils.bvhtree import BVHTree
    body.data.calc_loop_triangles()
    tris = [tuple(t.vertices) for t in body.data.loop_triangles]
    bp = [Vector(p) for p in body_world]
    bvh = BVHTree.FromPolygons(bp, tris)
    out = np.array(pts, np.float64)
    for i, p in enumerate(out):
        loc, _n, ti, _d = bvh.find_nearest(Vector(p))
        a, b, c = (bp[k] for k in tris[ti])
        n = (b - a).cross(c - a).normalized()
        h = (Vector(p) - loc).dot(n)
        if h < d:
            out[i] = tuple(Vector(p) + n * (d - h))
    set_coords(o, out)
    return world_coords(o)


def islands(o):
    """the connected pieces of a mesh, each a list of vertex numbers"""
    n = len(o.data.vertices); par = list(range(n))
    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]; i = par[i]
        return i
    for e in o.data.edges:
        a_, b_ = find(e.vertices[0]), find(e.vertices[1])
        if a_ != b_:
            par[a_] = b_
    out = {}
    for i in range(n):
        out.setdefault(find(i), []).append(i)
    return list(out.values())


def skin_bvh(objs, key):
    """the skin at a shape, as a surface to measure from: the body and its underwear together (the body's own skin
    under the underwear is not in the file, the underwear lies 3 mm over where it was)"""
    from mathutils.bvhtree import BVHTree
    pts, polys = [], []
    for n in ('body', 'underwear'):
        o, keyed = objs[n]
        k = len(pts)
        pts += [Vector(p) for p in keyed[key]]
        polys += [tuple(k + i for i in f.vertices) for f in o.data.polygons]
    return BVHTree.FromPolygons(pts, polys)


def hull2(P):
    """the convex outline of points in the plane (counter-clockwise)"""
    P = sorted(set(map(tuple, np.round(P, 5))))
    if len(P) < 3:
        return P
    cr = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for q in P:
        while len(lo) >= 2 and cr(lo[-2], lo[-1], q) <= 0:
            lo.pop()
        lo.append(q)
    for q in reversed(P):
        while len(up) >= 2 and cr(up[-2], up[-1], q) <= 0:
            up.pop()
        up.append(q)
    return lo[:-1] + up[:-1]


def hull_reach(H, c, d):
    """how far from c (inside) the outline H reaches in direction d"""
    best = 0.0
    for i in range(len(H)):
        a, b = H[i], H[(i + 1) % len(H)]
        ex, ey = b[0] - a[0], b[1] - a[1]
        den = d[0] * ey - d[1] * ex
        if abs(den) < 1e-12:
            continue
        t = ((a[0] - c[0]) * ey - (a[1] - c[1]) * ex) / den
        u = ((a[0] - c[0]) * d[1] - (a[1] - c[1]) * d[0]) / den
        if t > 0 and -1e-9 <= u <= 1 + 1e-9:
            best = max(best, t)
    return best


def slim(objs, name, J_of):
    """a long full skirt, made to hang closer about the hips: the hands hang beside the thighs and lie on them when
    one sits, and wide cloth there would be pierced by them. About the body's outline at each height (the convex
    line round both legs) the cloth keeps a quarter of its distance down to the crotch and more and more of it from
    there to the hem, where it keeps all; as far down as the hands reach it is at most 2.5 cm out. Its folds stay,
    shallower above. Never nearer than 6 mm to that outline."""
    o, keyed = objs[name]
    sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1.0, max(0.0, (x - a) / (b - a))))
    for key, pts in keyed.items():
        J = J_of(key)
        hip = (J['thigh_l'][0][2] + J['thigh_r'][0][2]) / 2
        crotch, reach = hip - 0.10, hip - 0.32
        B = np.concatenate([objs['body'][1][key], objs['underwear'][1][key]])
        B = B[B[:, 2] < hip + 0.25]
        hem = pts[:, 2].min()
        out = pts.copy()
        hulls = {}
        for i, p in enumerate(pts):
            zb = int(round(p[2] / 0.02))
            if zb not in hulls:
                sl = B[np.abs(B[:, 2] - zb * 0.02) < 0.03]
                hulls[zb] = (hull2(sl[:, :2]), ((sl[:, 0].max() + sl[:, 0].min()) / 2, (sl[:, 1].max() + sl[:, 1].min()) / 2)) if len(sl) >= 8 else None
            if not hulls[zb]:
                continue
            H, c = hulls[zb]
            dx, dy = p[0] - c[0], p[1] - c[1]
            r = math.hypot(dx, dy)
            if r < 1e-6:
                continue
            rb = hull_reach(H, c, (dx / r, dy / r))
            if r <= rb - 0.01:
                continue
            f = 0.25 + 0.75 * ((crotch - p[2]) / (crotch - hem)) ** 0.6 if p[2] < crotch else 0.25
            d = max(0.006, min((r - rb) * f, 0.025 + 1.0 * max(0.0, reach - p[2])))
            out[i, 0] = c[0] + dx / r * (rb + d); out[i, 1] = c[1] + dy / r * (rb + d)
        keyed[key] = out


TUCK_NEAR = 0.03     # within this of a piece further out, cloth is drawn in under it
TUCK_UNDER = 0.006   # ... to lie this much under it
TUCK_MIN = 0.002     # and never nearer to the skin than this
TUCKED = {}          # piece -> the pieces that meet it and are drawn in under it (found on the base)


def tuck(objs, keys, J_of):
    """pieces worn together do not cut through one another: each piece is drawn in under every piece that is worn
    over it (WEAR_LAYERS; no place shared; not under the hood, whose cape hangs wide). Where a piece is within 3 cm
    of a piece further out and not at least 6 mm nearer to the skin than that piece is there, it is moved towards
    the skin until it is (all of the way within 1.2 cm, less and less out to 3 cm, so a shirt runs smoothly into a
    waistband). First room is made: where a piece has others under it, it stands off the skin by at least 2 mm and
    6 mm for each layer that is under it there (a tight waistband is let out by that little). At every shape,
    since every shape is its own fitting. A piece has one form for all it is worn with: a shirt's hem is as close
    when no trousers are over it."""
    from mathutils.bvhtree import BVHTree
    sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1.0, max(0.0, (x - a) / (b - a))))
    worn = [n for n in WEAR_LAYERS if 'wear:' + n in objs]
    may = lambda me, k: (WEAR_LAYERS.index(k) > WEAR_LAYERS.index(me) and k != 'hood' and not set(WEAR_ALL[k][3]) & set(WEAR_ALL[me][3]))
    tree = lambda n, key: BVHTree.FromPolygons([Vector(p) for p in objs['wear:' + n][1][key]], [tuple(f.vertices) for f in objs['wear:' + n][0].data.polygons])
    for key in keys:
        J = J_of(key)
        free_below = (J['thigh_l'][0][2] + J['thigh_r'][0][2]) / 2 - 0.10
        hangs = lambda k, p: k in WEAR_LONG and p[2] < free_below
        skin = skin_bvh(objs, key)
        def off(q):          # how far over the skin a point is, and from where, in which direction
            loc, nor, _i, _d = skin.find_nearest(q)
            v = q - loc
            t = v.length if v.dot(nor) > 0 else -v.length
            return t, loc, (v.normalized() if t > 0.001 else nor)
        bvh = {n: tree(n, key) for n in worn}
        if key is None:      # which pieces meet at all
            for k in worn:
                TUCKED[k] = [me for me in worn if may(me, k) and any(
                    not hangs(k, p) and bvh[k].find_nearest(Vector(p), TUCK_NEAR)[0] is not None for p in objs['wear:' + me][1][None][::3])]
            print('  under each piece:', TUCKED)
        # room: a piece with others under it stands off the skin enough for them, there where they are (need: how
        # far off the skin each vertex of a piece has to be at least; the innermost first)
        need, kd = {}, {}
        for k in worn:
            pts = np.array(objs['wear:' + k][1][key], np.float64)
            need[k] = np.full(len(pts), TUCK_MIN)
            for i, p in enumerate(pts):
                if not TUCKED[k] or hangs(k, p):
                    continue
                pv = Vector(p)
                d = 9.0
                for me in TUCKED[k]:
                    dm = bvh[me].find_nearest(pv, TUCK_NEAR)[3]
                    if dm is not None:
                        d = min(d, dm)
                        need[k][i] = max(need[k][i], need[me][kd[me].find(pv)[1]] + TUCK_UNDER)
                if d > TUCK_NEAR:
                    continue
                tp, loc, n = off(pv)
                if tp < need[k][i]:
                    pts[i] = tuple(loc + n * (tp + (need[k][i] - tp) * (1 - sm(0.012, TUCK_NEAR, d))))
            objs['wear:' + k][1][key] = pts
            kd[k] = KDTree(len(pts))
            for i, p in enumerate(pts):
                kd[k].insert(p, i)
            kd[k].balance()
        # tuck: the furthest out first, so what a piece is drawn in under is in its final form
        for me in reversed(worn):
            over = [k for k in worn if me in TUCKED[k]]
            pts = np.array(objs['wear:' + me][1][key], np.float64)
            moved = 0
            for k in over:
                for i, p in enumerate(pts):
                    if hangs(k, p):
                        continue
                    pv = Vector(p)
                    q, _n, _i, d = bvh[k].find_nearest(pv, TUCK_NEAR)
                    if q is None:
                        continue
                    tp, loc, n = off(pv)
                    want = max(off(q)[0] - TUCK_UNDER, need[me][i])
                    if tp > want:
                        pts[i] = tuple(loc + n * (tp + (want - tp) * (1 - sm(0.012, TUCK_NEAR, d)))); moved += 1
            objs['wear:' + me][1][key] = pts
            bvh[me] = tree(me, key)
            if key is None and over:
                print(f'  tucked {me} under {over}: {moved} moves')


def vertex_normals(pts, polys):
    """each vertex's normal from the faces around it (the points as given, not as the object stands)"""
    n = np.zeros((len(pts), 3), np.float64)
    for poly in polys:
        fn = np.cross(pts[poly[1]] - pts[poly[0]], pts[poly[2]] - pts[poly[0]])
        for i in poly:
            n[i] += fn
    l = np.linalg.norm(n, axis=1); l[l == 0] = 1.0
    return n / l[:, None]


HIDE_REACH = 0.045   # how far over a point cloth may be and still hide it
# hands, head and feet are hidden only by what is worn on them: a sleeve or a trouser leg ends at the joint, and
# when the joint bends, skin that was just under its end shows (left out, it was a hole in the wrist)
HIDE_ENDS = {'hand': 'hands', 'head': 'head', 'foot': 'feet'}
WEAR_SKIRTED = ['tunic']   # its skirt hangs free as the long pieces do: no skin below the crotch is hidden under it
HIDE_RIM = 0.015     # nearer to an open edge of the cloth than this, nothing is hidden (collar, cuff, hem)


def hide_under(objs, joints_now):
    """what lies under which piece: on the body, its underwear and every piece an attribute _HIDE, a bit per piece
    over it (its number in WEAR_ALL). A point is under a piece only if the piece is really over it: a ray from the
    point straight out (the skin's normal; for cloth: away from the body) meets the piece within 4.5 cm, not near
    the piece's open edge, and so do eight rays leaning 45 degrees to every side. (Measuring the nearest point of the
    piece instead took the skin just past a closed cuff for covered: the tunic's sleeve ends in a rolled edge with no
    open rim, the wrist beyond it was 'near and on its inner side', and the hands had holes.) Skin at a collar, a
    cuff or a hem stays; skin under a wide skirt stays too (the cloth is far from it). The rays start a little
    inside (skin 5 mm, cloth 15 mm), so what stands through a piece by that much is under it as well.
    Pieces: only under pieces further out (WEAR_LAYERS) that can be worn with them (no place shared). Under the long
    pieces (WEAR_LONG) nothing below the crotch is hidden: a hem swings and lifts, what is under it is seen."""
    from mathutils.bvhtree import BVHTree
    body_bvh = skin_bvh(objs, None)
    cover = {}
    for name, (c, ckeyed) in objs.items():
        if not name.startswith('wear:'):
            continue
        cp = [Vector(p) for p in ckeyed[None]]
        bvh = BVHTree.FromPolygons(cp, [tuple(p.vertices) for p in c.data.polygons])
        bm = bmesh.new(); bm.from_mesh(c.data)
        edges = [e for e in bm.edges if e.is_boundary]
        rim = KDTree(max(1, 2 * len(edges)))
        for i, e in enumerate(edges):
            a_, b_ = cp[e.verts[0].index], cp[e.verts[1].index]
            rim.insert(a_, 2 * i); rim.insert((a_ + b_) / 2, 2 * i + 1)
        bm.free(); rim.balance()
        cover[name[5:]] = (bvh, rim if edges else None)

    def covered(p, n, bvh, rim, back, edge):
        n = Vector(n); start = Vector(p) - n * back
        loc = bvh.ray_cast(start, n, back + HIDE_REACH)[0]
        if loc is None or (rim and rim.find(loc)[2] < edge):
            return False
        t1 = n.orthogonal().normalized(); t2 = n.cross(t1)
        return all(bvh.ray_cast(start, (n + a_).normalized(), back + HIDE_REACH * 1.6)[0] is not None
                   for a_ in (t1, -t1, t2, -t2, (t1 + t2) * 0.7071, (t1 - t2) * 0.7071, (t2 - t1) * 0.7071, (-t1 - t2) * 0.7071))

    def away(pts):       # for cloth: the direction away from the body
        out = np.zeros((len(pts), 3), np.float64)
        for i, p in enumerate(pts):
            loc, nor, _i, _d = body_bvh.find_nearest(Vector(p))
            v = Vector(p) - loc
            out[i] = tuple(v.normalized() if v.length > 0.002 and v.dot(nor) > 0 else nor)
        return out

    J = joints_now
    free_below = (J['thigh_l'][0][2] + J['thigh_r'][0][2]) / 2 - 0.10      # under the crotch: where long cloth hangs free
    for target, (o, keyed) in objs.items():
        skin = target in ('body', 'underwear')
        if not skin and not target.startswith('wear:'):
            continue
        pts = keyed[None]
        if skin:
            over = list(cover)
        else:
            me = target[5:]
            over = [k for k in cover if k in WEAR_LAYERS and me in WEAR_LAYERS and WEAR_LAYERS.index(k) > WEAR_LAYERS.index(me)
                    and not set(WEAR_ALL[k][3]) & set(WEAR_ALL[me][3])]
            if not over:
                continue
        out = vertex_normals(pts, [tuple(p.vertices) for p in o.data.polygons]) if skin else away(pts)
        mask = np.zeros(len(pts), np.int32)
        if target == 'body':
            zones = np.zeros(len(pts), np.float32); o.data.attributes['_ZONE'].data.foreach_get('value', zones)
        for name in over:
            bvh, rim = cover[name]
            bit = 1 << list(WEAR_ALL).index(name)
            ends = [ZONES.index(z) for z, place in HIDE_ENDS.items() if place not in WEAR_ALL[name][3]] if target == 'body' else []
            for vi, p in enumerate(pts):
                if name in WEAR_LONG + WEAR_SKIRTED and p[2] < free_below:
                    continue
                if ends and zones[vi] in ends:
                    continue
                # cloth under cloth is tucked under it (tuck): it may be hidden close up to the outer piece's edge
                if covered(p, out[vi], bvh, rim, 0.005 if skin else 0.015, HIDE_RIM if skin else 0.004):
                    mask[vi] |= bit
            if target == 'underwear':
                # underwear goes whole or not at all: a piece of it (the briefs, the top) that is mostly under the
                # cloth is hidden entirely, so no band of it looks out over a waist or through a seam
                for comp in islands(o):
                    under = sum(1 for vi in comp if mask[vi] & bit)
                    for vi in comp:
                        if under > 0.4 * len(comp):
                            mask[vi] |= bit
                        else:
                            mask[vi] &= ~bit
            print(f'  under {name}: {int(((mask & bit) != 0).sum())} of {len(pts)} vertices of {target}')
        at = o.data.attributes.get('_HIDE') or o.data.attributes.new('_HIDE', 'INT', 'POINT')
        at.data.foreach_set('value', mask)


def beards(body, bodykeyed, keys):
    """beards as caps of the face's own skin, each cut along a shape (as the underwear), following the face through
    every key, a little over the skin. A cap's v runs from 0 at its rim to 1 inside (the picture fades out at v 0),
    its u across the face (the picture's fine grain). Returns {'beard:<name>': (object, {key: coordinates})}"""
    bodyw = bodykeyed[None]
    ztop = bodyw[:, 2].max()
    head = bodyw[bodyw[:, 2] > ztop - 0.25]
    mid = head[np.abs(head[:, 0]) < 0.012]
    nose = mid[(mid[:, 2] > ztop - 0.20) & (mid[:, 2] < ztop - 0.08)]
    yn, zn = nose[nose[:, 1].argmin()][1:]                          # the nose's tip (the face is at -y)
    lip = mid[(mid[:, 2] > zn - 0.045) & (mid[:, 2] < zn - 0.014)]
    zm = lip[lip[:, 1].argmin()][2] - 0.007                         # the mouth's line: just under the upper lip's front
    ch = mid[(mid[:, 2] > zn - 0.095) & (mid[:, 2] < zm - 0.02)]
    zch = ch[ch[:, 1].argmin()][2] - 0.02                           # under the chin
    side = head[(head[:, 2] > zn - 0.03) & (head[:, 2] < zn + 0.04)]
    ear = side[side[:, 0].argmax()]                                 # the ear: what stands out furthest
    ye, zee = ear[1], min(ear[2], zn + 0.008)                       # its middle is about level with the nose
    print('  beard marks: nose %.3f %.3f, mouth %.3f, under chin %.3f, ear %.3f %.3f' % (yn, zn, zm, zch, ye, zee))
    clamp = lambda x: min(1.0, max(0.0, x))
    back = lambda p: clamp((p[1] - yn) / (ye - yn))                 # 0 at the nose's tip, 1 at the ear
    lower = lambda p: zch - 0.012 + (zee - 0.055 - (zch - 0.012)) * back(p)        # along the jaw, a little under it
    def upper(p):                                                   # the cheek's line: from the mouth's corner up to the ear;
        x = abs(p[0])                                               # at the middle up to under the nose (the moustache)
        w = clamp(0.55 * clamp((x - 0.03) / 0.038) + 0.45 * back(p))
        return max(zm + 0.012 + (zee - 0.004 - (zm + 0.012)) * w ** 1.2, zn - 0.014 - 1.2 * max(0.0, x - 0.022))
    # > 0 outside the lips (an oval), counted threefold: the beard comes close to them before it thins out
    lips = lambda p: (math.hypot(p[0] / 0.026, (p[2] - (zm - 0.001)) / 0.010) - 1) * 0.010 * 3
    shapes = {
        'full': lambda p: min(upper(p) - p[2], p[2] - lower(p), (ye - 0.014) - p[1], lips(p)),
        'moustache': lambda p: min((zn - 0.014) - p[2], p[2] - (zm + 0.006) + 0.9 * max(0.0, abs(p[0]) - 0.022), 0.036 - abs(p[0]), (yn + 0.05) - p[1]),
        'goatee': lambda p: min((zn - 0.014) - p[2], p[2] - lower(p), 0.034 - abs(p[0]), (yn + 0.06) - p[1], lips(p)),
    }
    out = {}
    fade = {'moustache': 0.004, 'goatee': 0.006, 'short': 0.006}                    # how far in from its rim a beard is thin
    for name, (_tex, off) in BEARDS.items():
        f = shapes.get(name, shapes['full'])
        set_coords(body, bodyw)
        cap = cut_cloth(body, f)
        cap.name = 'beard_' + name
        idx, wts = follow(cap, body, bodyw)
        keyed = {k: keep_off((bodykeyed[k][idx] * wts[:, :, None]).sum(axis=1), body, bodykeyed[k], off, cap) for k in keys}
        set_coords(cap, keyed[None])
        uvl = cap.data.uv_layers.active.data
        for l in cap.data.loops:
            q = bodyw[idx[l.vertex_index]] * wts[l.vertex_index][:, None]
            q = q.sum(axis=0)
            uvl[l.index].uv = (q[0] * 9.0 + q[2] * 5.0, 0.02 + 0.96 * clamp(f(q) / fade.get(name, 0.016)))
        print(f'  beard {name}: {len(cap.data.vertices)} vertices')
        out['beard:' + name] = (cap, keyed)
    return out


def beard_texture(path, strength, n=256):
    """a beard's picture: fine grain across (u, repeating), from nothing at the rim (v 0) to `strength` inside"""
    rng = np.random.default_rng(11)
    grain = rng.random((n, n)) * 0.5 + np.repeat(rng.random((n // 4, n)), 4, axis=0) * 0.5      # short streaks along v
    v = ((np.arange(n) + 0.5) / n)[:, None]
    px = np.zeros((n, n, 4), np.float32)
    px[..., :3] = (0.66 + 0.22 * grain)[..., None]
    px[..., 3] = np.clip(strength * np.clip(v / 0.55, 0, 1) ** 1.2 * (0.82 + 0.36 * grain) , 0, 1)
    im = bpy.data.images.new('beard', n, n, alpha=True)
    im.pixels.foreach_set(px.ravel())
    im.filepath_raw = path; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)


# ---------------------------------------------------------------- textures (once)
def save_jpg(src, dst, size, gray=False, alpha_png=False):
    im = bpy.data.images.load(src)
    if im.size[0] > size:
        im.scale(size, max(1, int(im.size[1] * size / im.size[0])))
    if gray:
        px = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(-1, 4)
        lum = px[:, :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        used = px[:, 3] > 0.5
        q = np.round(lum * 255).astype(np.int32); cnt = np.bincount(q, minlength=256)
        if cnt.max() > 0.12 * len(q):        # a flat ground around the pieces (the unused sheet) says nothing of the cloth
            used &= np.abs(q - cnt.argmax()) > 2
        ref = np.percentile(lum[used], 70) if used.any() else 0.5
        v = np.clip(0.82 + 0.4 * (np.clip(lum / max(ref, 1e-4), 0, 1.6) - 1.0), 0.45, 1.15) / 1.15
        px[:, 0] = px[:, 1] = px[:, 2] = v
        im.pixels.foreach_set(px.ravel())
    im.filepath_raw = dst
    im.file_format = 'PNG' if alpha_png else 'JPEG'
    bpy.context.scene.render.image_settings.quality = 85
    im.save()
    bpy.data.images.remove(im)


def eye_recoloured(src, dst, colour, size=256):
    """MakeHuman's eye texture with the iris in another colour: its light and dark kept, the white and the pupil as they are"""
    im = bpy.data.images.load(src)
    if im.size[0] != size:
        im.scale(size, size)
    px = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(size, size, 4)
    rgb = px[..., :3]
    y, x = (np.mgrid[0:size, 0:size] + 0.5) / size
    d = np.minimum(np.hypot(x - 0.703, y - 0.707), np.hypot(x - 0.293, y - 0.297))   # the two irises of the sheet
    mx, mn = rgb.max(axis=2), rgb.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1e-3)
    m = np.clip((sat - 0.12) / 0.14, 0, 1) * np.clip((0.150 - d) / 0.02, 0, 1)
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    ref = np.percentile(lum[m > 0.9], 75)
    c = np.array([int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32) ** 2.2
    gain = np.clip(lum / ref, 0, 1.5) ** 1.3
    new = (c[None, None, :] * gain[..., None] + 0.10 * np.clip(gain - 1, 0, 1)[..., None]) ** (1 / 2.2)
    px[..., :3] = rgb * (1 - m[..., None]) + np.clip(new, 0, 1) * m[..., None]
    im.pixels.foreach_set(px.ravel())
    im.filepath_raw = dst; im.file_format = 'JPEG'
    bpy.context.scene.render.image_settings.quality = 85
    im.save(); bpy.data.images.remove(im)


def cloth_texture(path, n=256, seed=1, leather=False):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:n, 0:n] / n * 2 * np.pi
    def smooth_noise(k):
        f = np.fft.fft2(rng.normal(0, 1, (n, n)))
        fy, fx = np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n), indexing='ij')
        g = np.real(np.fft.ifft2(f * np.exp(-(fx ** 2 + fy ** 2) * k)))
        return (g - g.mean()) / (g.std() + 1e-9)
    if leather:
        v = 0.86 + 0.07 * smooth_noise(20000) + 0.05 * smooth_noise(300000) + 0.02 * rng.normal(0, 1, (n, n))
    else:
        v = 0.86 + 0.06 * (0.5 + 0.5 * np.sin(x * 48)) + 0.04 * (0.5 + 0.5 * np.sin(y * 48)) + 0.04 * smooth_noise(4000) + 0.03 * smooth_noise(60000)
    v = np.clip(v, 0, 1)
    im = bpy.data.images.new('t', n, n, alpha=False)
    px = np.zeros((n, n, 4), np.float32); px[..., 0] = px[..., 1] = px[..., 2] = v; px[..., 3] = 1
    im.pixels.foreach_set(px.ravel())
    im.filepath_raw = path; im.file_format = 'JPEG'; im.save()
    bpy.data.images.remove(im)


def textures():
    for d in ('skin', 'skin' + str(SKIN_BIG), 'eyes', 'tex', 'hair'):
        os.makedirs(os.path.join(OUT, d), exist_ok=True)
    skins = []
    for sd in sorted(os.listdir(os.path.join(ASSETS, 'skins'))):
        mat = os.path.join(ASSETS, 'skins', sd, sd + '.mhmat')
        if not os.path.exists(mat) or 'special' in sd or 'toon' in sd or 'caucasian' not in sd or sd.endswith('2'):
            continue   # one skin per age and sex (the light one): the game tints it to the look's tone
        tex = [l.split(None, 1)[1].strip() for l in open(mat) if l.startswith('diffuseTexture')]
        if not tex:
            continue
        name = sd.replace('_caucasian', '')   # young_male, middleage_female, ...
        save_jpg(os.path.join(ASSETS, 'skins', sd, os.path.basename(tex[0])), os.path.join(OUT, 'skin', name + '.jpg'), 1024)
        save_jpg(os.path.join(ASSETS, 'skins', sd, os.path.basename(tex[0])), os.path.join(OUT, 'skin' + str(SKIN_BIG), name + '.jpg'), SKIN_BIG)
        skins.append(name)
    eyes = []
    for f in sorted(os.listdir(os.path.join(ASSETS, 'eyes', 'materials'))):
        if f.endswith('_eye.png'):
            save_jpg(os.path.join(ASSETS, 'eyes', 'materials', f), os.path.join(OUT, 'eyes', f[:-8] + '.jpg'), 256)
            eyes.append(f[:-8])
    for name, colour in EYES_MORE.items():
        eye_recoloured(os.path.join(ASSETS, 'eyes', 'materials', 'blue_eye.png'), os.path.join(OUT, 'eyes', name + '.jpg'), colour)
        eyes.append(name)
    for h in HAIR:
        d = os.path.join(ASSETS, 'hair', h)
        png = [f for f in os.listdir(d) if f.endswith('_diffuse.png') or (f.endswith('.png') and 'normal' not in f and 'thumb' not in f)]
        save_jpg(os.path.join(d, png[0]), os.path.join(OUT, 'hair', h + '.png'), TEX, gray=True, alpha_png=True)
    for b in BROWS:
        d = os.path.join(ASSETS, 'eyebrows', b)
        png = [f for f in os.listdir(d) if f.endswith('.png') and 'thumb' not in f]
        save_jpg(os.path.join(d, png[0]), os.path.join(OUT, 'hair', b + '.png'), 256, gray=True, alpha_png=True)
    d = os.path.join(ASSETS, 'eyelashes', 'eyelashes01')
    save_jpg(os.path.join(d, 'eyelashes01.png'), os.path.join(OUT, 'hair', 'eyelashes01.png'), 256, alpha_png=True)
    for name, (pack, folder, _c, _places, pic) in WEAR.items():     # a piece's picture in grey: the game dyes it
        if pic:
            continue
        d = os.path.join(PACKS, pack, 'x', 'clothes', folder)
        tex = [l.split(None, 1)[1].strip() for m in os.listdir(d) if m.endswith('.mhmat') for l in open(os.path.join(d, m)) if l.startswith('diffuseTexture')]
        save_jpg(os.path.join(d, os.path.basename(tex[0])), os.path.join(OUT, 'tex', 'wear_' + name + '.jpg'), 1024, gray=True)
    beard_texture(os.path.join(OUT, 'hair', 'beard_stubble.png'), 0.50)
    beard_texture(os.path.join(OUT, 'hair', 'beard_full.png'), 1.0)
    cloth_texture(os.path.join(OUT, 'tex', 'linen.jpg'), seed=3)
    cloth_texture(os.path.join(OUT, 'tex', 'leather.jpg'), seed=5, leather=True)
    return skins, eyes


# ---------------------------------------------------------------- one base, all its keys
def to_gltf(p):
    return [round(p[0], 5), round(p[2], 5), round(-p[1], 5)]


def bake_base(b):
    print(f'== base {b}')
    # every shape: the full basemesh, every proxy, the joints
    shapes = {}
    for key in [None] + KEYS:
        human, rig = make_human(b, key)
        P = proxies(human, rig)
        shapes[key] = dict(body=coords(human), prox={n: coords(o) for n, o in P.items()}, joints=joints(rig))
        print(f'  shape {key or "base"}: {len(shapes[key]["body"])} vertices, {len(P)} assets')
    # the base again: it stays in the scene and is what gets exported
    human, rig = make_human(b, None)
    P = proxies(human, rig)
    J = shapes[None]['joints']
    objs = {}

    # the body; its underwear: the same surface where it is worn
    body = frozen_copy(human, 'body')
    keep(body, lambda p, g: g.get('body', 0) > 0)
    names = {g.index: g.name for g in body.vertex_groups}
    groups = [{names[g.group]: g.weight for g in v.groups} for v in body.data.vertices]
    src = src_of(body)
    base_w = shapes[None]['body'][src]
    set_coords(body, base_w)                                   # stood in the T pose: the cuts are made there
    cloth, deep = underwear_cut(b, J, base_w, groups)
    under = cut_cloth(body, cloth)
    idx, wts = follow(under, body, base_w)
    def under_at(key):
        B = shapes[key]['body'][src]
        set_coords(under, (B[idx] * wts[:, :, None]).sum(axis=1))
        loosen(under, 0.004, smooth=2)
        return keep_off(world_coords(under), body, B, 0.003, under)
    objs['underwear'] = (under, {k: under_at(k) for k in [None] + KEYS})
    # the skin well under it is not in the file (the cloth's edges lie on skin)
    bm = bmesh.new(); bm.from_mesh(body.data)
    M = body.matrix_world
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(deep(M @ v.co) for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(body.data); bm.free()
    src = src_of(body)
    objs['body'] = (body, {k: shapes[k]['body'][src] for k in [None] + KEYS})
    print(f'  body {len(body.data.vertices)} vertices, underwear {len(under.data.vertices)}')
    # zones
    for o in (body, under):
        nm = {g.index: g.name for g in o.vertex_groups}
        zs = np.array([zone_of({nm[g.group]: g.weight for g in v.groups}) for v in o.data.vertices], np.float32)
        a = o.data.attributes.new('_ZONE', 'FLOAT', 'POINT')
        a.data.foreach_set('value', zs)

    # eyes, lashes, brows, hair: the proxies themselves, at every shape
    for n, o in P.items():
        c = frozen_copy(o, n.replace(':', '_'))
        objs[n] = (c, {k: shapes[k]['prox'][n] for k in [None] + KEYS})
    bodyw = objs['body'][1][None]
    J_of = lambda key: shapes[key]['joints']
    for n in WEAR_SLIM:
        if 'wear:' + n in objs:
            slim(objs, 'wear:' + n, J_of)
    tuck(objs, [None] + KEYS, J_of)

    # the export skeleton; shape keys on everything; rigged to it; exported one file each
    rig = ual_rig(J)
    hide_under(objs, J)
    if b == 'm':
        objs.update(beards(objs['body'][0], objs['body'][1], [None] + KEYS))
    for name, (o, keyed) in objs.items():
        set_coords(o, keyed[None])
        o.shape_key_add(name='Basis', from_mix=False)
        Mi = o.matrix_world.inverted()
        base_co = np.array([tuple(v.co) for v in o.data.vertices], np.float32)
        for key in KEYS:
            sk_ = o.shape_key_add(name=key, from_mix=False)
            d = np.array([tuple(Mi @ Vector(p)) for p in keyed[key]], np.float32)
            # what a key moves by less than a third of a millimetre it does not move: the file keeps only what moves
            still = np.abs(d - base_co).max(axis=1) < 0.0003
            d[still] = base_co[still]
            sk_.data.foreach_set('co', d.ravel())
        for g in list(o.vertex_groups):
            if g.name in MH2UAL:
                g.name = OUTNAME(g.name)
            else:
                o.vertex_groups.remove(g)
        o.parent = rig
        o.matrix_parent_inverse = rig.matrix_world.inverted()
        m = o.modifiers.new('rig', 'ARMATURE'); m.object = rig
        mat = bpy.data.materials.new(name); o.data.materials.clear(); o.data.materials.append(mat)
    # nothing else of MPFB's in the scene but the rig and ours
    for o in list(bpy.data.objects):
        if o is not rig and o.name not in {x[0].name for x in objs.values()}:   # MakeHuman's rig and body go
            bpy.data.objects.remove(o, do_unlink=True)

    def export(path, items):
        bpy.ops.object.select_all(action='DESELECT')
        rig.select_set(True)
        for o in items:
            o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=False,
                                  export_yup=True, export_apply=False, export_skins=True, export_morph=True,
                                  export_morph_normal=False, export_try_sparse_sk=True, export_def_bones=False,
                                  export_attributes=True, export_materials='PLACEHOLDER', export_image_format='NONE')
        return os.path.getsize(path) // 1024
    sizes = {}
    sizes['body'] = export(os.path.join(OUT, f'{b}_body.glb'), [objs['body'][0], objs['eyes'][0], objs['lashes'][0], objs['underwear'][0]])
    for n in objs:
        if n.startswith(('hair:', 'brows:', 'beard:', 'wear:')):
            sizes[n] = export(os.path.join(OUT, f'{b}_{n.replace(":", "_")}.glb'), [objs[n][0]])
    print('  sizes kB', sizes)

    # joints at rest, and how each key moves them (glTF axes)
    jbase = {OUTNAME(n): to_gltf(h) for n, (h, l) in J.items()}
    jkeys = {}
    for key in KEYS:
        d = {}
        for n, (h, l) in shapes[key]['joints'].items():
            dd = [a - c for a, c in zip(to_gltf(h), jbase[OUTNAME(n)])]
            if max(abs(x) for x in dd) > 1e-4:
                d[OUTNAME(n)] = [round(x, 5) for x in dd]
        jkeys[key] = d
    # how far each key takes the soles off the ground (glTF's y): the game puts them back on it
    low = lambda k: float(objs['body'][1][k][:, 2].min())
    ground = {k: round(low(k) - low(None), 5) for k in KEYS if abs(low(k) - low(None)) > 1e-4}
    print('  ground', ground)
    json.dump({'base': b, 'keys': KEYS, 'joints': jbase, 'jointKeys': jkeys, 'ground': ground, 'zones': ZONES,
               'height': round(max(p[2] for p in bodyw) - min(p[2] for p in bodyw), 4)},
              open(os.path.join(OUT, f'{b}.json'), 'w'), indent=1)


argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if 'quick' in argv:        # a look at the base alone, without its shape keys (minutes saved; not for delivery)
    KEYS[:] = []
if os.environ.get('KIT_KEYS'):   # a trial with a few of the keys only (not for delivery)
    KEYS[:] = [k for k in KEYS if k in os.environ['KIT_KEYS'].split(',')]
os.makedirs(OUT, exist_ok=True)
read_ual()
skins, eyes = textures()
print('skins', skins); print('eyes', eyes)
json.dump({'about': 'What people may look like (client/src/kit.js; the house checks players\' looks against it, server/src/look.rs).',
           'v': 3, 'bases': ['m', 'f'], 'ages': AGES, 'tones': TONES, 'eyes': eyes, 'eyesMore': EYES_MORE,
           'hair': {'m': HAIR, 'f': HAIR}, 'brows': BROWS, 'hairColors': HAIR_COLOURS, 'zones': ZONES,
           # the sliders a player has (-1..1, the origins 0..1; 'range' where a slider ends sooner), besides height
           'shape': {'body': ['weight', 'muscle'], 'build': ['breast'] + list(BUILD_KEYS), 'face': list(FACE_KEYS), 'origin': ['african', 'asian'],
                     'range': {'weight': [-0.8, 0.8], 'muscle': [-0.8, 1.0], 'head_oval': [0, 0.6], 'head_square': [0, 0.8],
                               # MakeHuman's targets for lengths and volumes go far: a slider's end is a person still
                               'breast': [-1, 0.6], 'belly': [-0.3, 1], 'legs_long': [-0.4, 0.4], 'arms_long': [-0.5, 0.5],
                               'torso_long': [-0.6, 0.6], 'neck_long': [-0.7, 0.7], 'forehead': [-0.6, 0.6], 'shoulders': [-0.7, 0.7]},
                     'only': {'breast': 'f'}},
           # what is worn: the pieces (a piece's place in the list is its bit in _HIDE), the places each takes (two
           # that share one are not worn together: the first in the list stays), its picture (file in tex/, how often
           # it repeats; 0: once), its colour undyed
           'wear': list(WEAR_ALL), 'wearColors': WEAR_COLOURS, 'wearDefault': {k: WEAR_ALL[k][2] for k in WEAR_START},
           'wearPlaces': {k: v[3] for k, v in WEAR_ALL.items()}, 'wearTex': {k: ['linen', 16] if v[4] == 'linen' else ['wear_' + (v[4] or k), 0] for k, v in WEAR_ALL.items()},
           'wearUndyed': {k: v[2] for k, v in WEAR_ALL.items()}, 'wearNoHair': WEAR_NO_HAIR, 'wearHem': [k for k in WEAR_LONG if k in WEAR_ALL],
           'beards': {'m': list(BEARDS), 'f': []}, 'beardTex': {k: v[0] for k, v in BEARDS.items()}},
          open(os.path.join(OUT, 'kit.json'), 'w'), indent=1)
for f in ('anim.glb', 'strafe.glb', 'stand.glb', 'sit.glb', 'work.glb', 'fight.glb'):   # (fight.glb: tools/bake/fight.py, which also writes fight.json into the kit)
    if not os.environ.get('KIT_NO_CLIPS'):    # KIT_NO_CLIPS: leave the clips in the kit as they are
        shutil.copy(os.path.join(CORE, f), os.path.join(OUT, f))
for b in [x for x in argv if x in ('m', 'f')] or ([] if 'cat' in argv else ['m', 'f']):   # 'cat': only textures and catalogue
    bake_base(b)
