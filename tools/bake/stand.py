"""Bakes how people stand when nothing is asked of them: tools/core/people/std/stand.glb, the clip 'stand'.

    blender -b --factory-startup -noaudio --python tools/bake/stand.py

The library's idle is a fighter's (knees bent, fists up, the head nodding): that is for a fight. Out of one a person
just stands: upright, the arms hanging at the sides, the elbows a little bent, the hands open and loose, the head
still. The only motion is breath (the chest, four seconds a breath); the neck takes it back out, so the head, and
with it the eyes of whoever looks out of it, stay where they are.

Made from the skeleton's rest (not from any clip). Runs after standard.py (it reads anim.glb for the skeleton)."""
import bpy, os, math
from mathutils import Vector, Matrix, Quaternion

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STD = os.path.join(ROOT, 'tools', 'core', 'people', 'std')
FPS = 30
FRAMES = 120            # one breath
BREATH = math.radians(0.7)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(STD, 'anim.glb'))
rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
bpy.context.scene.render.fps = FPS
ad = rig.animation_data or rig.animation_data_create()
for t in list(ad.nla_tracks):
    ad.nla_tracks.remove(t)
ad.action = None
P = rig.pose.bones
for pb in P:
    pb.rotation_mode = 'QUATERNION'
    pb.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()


def head_of(name):
    return P[name].matrix.translation.copy()


def turn(name, R):
    """turn the bone (and what hangs on it) about its own joint, in the skeleton's space"""
    pb = P[name]; h = pb.matrix.translation.copy()
    pb.matrix = Matrix.Translation(h) @ R.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb.matrix
    bpy.context.view_layer.update()


def aim(name, child, way):
    """turn the bone the short way so that it points (to its child) along `way`"""
    d = (head_of(child) - head_of(name)).normalized()
    turn(name, d.rotation_difference(Vector(way).normalized()))


# the skeleton faces -y, up is z, its left arm is at +x
for s, sg in (('l', 1.0), ('r', -1.0)):
    aim(f'upperarm_{s}', f'lowerarm_{s}', (0.13 * sg, 0.02, -1))       # hanging, a little off the body
    aim(f'lowerarm_{s}', f'hand_{s}', (0.05 * sg, -0.20, -1))          # the elbow a little bent, the forearm ahead
    aim(f'hand_{s}', f'middle_01_{s}', (-0.02 * sg, -0.24, -1))
    for f in ('index', 'middle', 'ring', 'pinky'):
        for k, a in ((1, 14), (2, 20), (3, 12)):                       # loose fingers: curled a little, to the palm
            turn(f'{f}_0{k}_{s}', Quaternion((0, 1, 0), math.radians(a) * sg))
    turn(f'thumb_01_{s}', Quaternion((0, 0, 1), math.radians(-12) * sg))
print('hands at', [tuple(round(x, 3) for x in head_of(f'hand_{s}')) for s in 'lr'], 'pelvis', tuple(round(x, 3) for x in head_of('pelvis')))

base = {pb.name: pb.rotation_quaternion.copy() for pb in P}
# breath: the chest tips back a touch and comes forward again; the neck undoes it for the head
X = Vector((1, 0, 0))
axis = {n: (P[n].matrix.to_3x3().inverted() @ X).normalized() for n in ('spine_02', 'spine_03', 'neck_01', 'clavicle_l', 'clavicle_r')}
act = bpy.data.actions.new('stand')
ad.action = act
if hasattr(ad, 'action_slot') and act.slots:
    ad.action_slot = act.slots[0]
for i in range(0, FRAMES + 1, 5):
    a = BREATH * 0.5 * (1 - math.cos(2 * math.pi * i / FRAMES))
    for pb in P:
        pb.rotation_quaternion = base[pb.name]
    for n, k in (('spine_02', -1.0), ('spine_03', -1.0), ('neck_01', 2.0), ('clavicle_l', -0.6), ('clavicle_r', -0.6)):
        P[n].rotation_quaternion = base[n] @ Quaternion(axis[n], a * k)
    for pb in P:
        pb.keyframe_insert('rotation_quaternion', frame=i + 1)
    P['pelvis'].keyframe_insert('location', frame=i + 1)

ad.action = None
tr = ad.nla_tracks.new(); tr.name = 'stand'
st = tr.strips.new('stand', 1, act)
if hasattr(st, 'action_slot') and act.slots:
    st.action_slot = act.slots[0]
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True)
path = os.path.join(STD, 'stand.glb')
bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=True,
                          export_animation_mode='NLA_TRACKS', export_yup=True, export_skins=True, export_def_bones=False,
                          export_optimize_animation_size=True, export_materials='NONE')
print(f'stand.glb: {os.path.getsize(path) // 1024} kB')
