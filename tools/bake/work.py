"""Bakes what villagers do at their work: tools/core/people/std/work.glb, the clips 'chop', 'forge' and 'cook'.

    blender -b --factory-startup -noaudio --python tools/bake/work.py

Made here from the skeleton's rest, pose by pose (no library has them): each pose says where the upper arms, the
forearms and the hands point and how far the back bends; the keys between are the poses' own, Blender rounds the way
from one to the next. The tool is put into the right hand by the client (figure.js).
  chop   the axe in both hands: up over the head, down onto the block, a breath, again        (2.4 s)
  forge  the hammer in the right hand, the work held on the anvil with the left: blow on blow  (1.2 s)
  cook   the ladle in the right hand, stirring the pot in a slow round                         (2.0 s)
Runs after standard.py (it reads anim.glb for the skeleton)."""
import bpy, os, math
from mathutils import Vector, Matrix, Quaternion

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STD = os.path.join(ROOT, 'tools', 'core', 'people', 'std')
FPS = 30

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(STD, 'anim.glb'))
rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
bpy.context.scene.render.fps = FPS
ad = rig.animation_data or rig.animation_data_create()
for t in list(ad.nla_tracks):
    ad.nla_tracks.remove(t)
ad.action = None
P = rig.pose.bones
FINGERS = [f'{f}_0{k}_{s}' for s in 'lr' for f in ('index', 'middle', 'ring', 'pinky') for k in (1, 2, 3)]


def rest():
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
    d = (head_of(child) - head_of(name)).normalized()
    turn(name, d.rotation_difference(Vector(way).normalized()))


# the fingers' own axis of curling, found with the arms hanging (there it is the skeleton's y: to the palm)
rest()
for s, sg in (('l', 1.0), ('r', -1.0)):
    aim(f'upperarm_{s}', f'lowerarm_{s}', (0.13 * sg, 0.02, -1))
    aim(f'lowerarm_{s}', f'hand_{s}', (0.05 * sg, -0.20, -1))
    aim(f'hand_{s}', f'middle_01_{s}', (-0.02 * sg, -0.24, -1))
CURL = {n: (P[n].matrix.to_3x3().inverted() @ Vector((0, 1, 0))).normalized() for n in FINGERS}
HANG = {'l': ((0.13, 0.02, -1), (0.05, -0.20, -1)), 'r': ((-0.13, 0.02, -1), (-0.05, -0.20, -1))}
X = Vector((1, 0, 0))


TILT = {'axe': 30, 'hammer': 30, 'ladle': -25}   # as client/src/figure.js: the helve lies aslant in the fist
LEN = {'axe': 0.55, 'hammer': 0.26, 'ladle': -0.6}


def tool_tip(kind):
    """where the tool's head is, held in the right fist (as the client puts it there)"""
    h, f = head_of('hand_r'), (head_of('middle_01_r') - head_of('hand_r'))
    a = head_of('index_01_r') - head_of('pinky_01_r')
    fn = f.normalized(); a = (a - fn * a.dot(fn)).normalized()
    t = math.radians(TILT[kind])
    return h + f * 0.8 + (a * math.cos(t) + fn * math.sin(t)) * LEN[kind]


def pose(bend=0.0, arms=None, grip=None, wrist=0.0, thumb=None):
    """bend: the back forward (degrees; the head stays up by half of it); arms: {'l'|'r': (upper arm's way, forearm's
    way)}, the skeleton facing -y, up z, its left at +x; grip: {'l'|'r': how far the fingers close, degrees a joint}"""
    rest()
    for n in ('spine_01', 'spine_02', 'spine_03'):
        turn(n, Quaternion(X, math.radians(bend / 3)))
    turn('neck_01', Quaternion(X, math.radians(-bend * 0.5)))
    for s in 'lr':
        up, fore = (arms or {}).get(s) or HANG[s]
        aim(f'upperarm_{s}', f'lowerarm_{s}', up)
        aim(f'lowerarm_{s}', f'hand_{s}', fore)
        aim(f'hand_{s}', f'middle_01_{s}', fore)
        if thumb and s == 'r':   # the forearm rolled until the fist's thumb side looks the way asked: there the tool's head goes
            w = head_of('hand_r'); f = (w - head_of('lowerarm_r')).normalized()
            a = head_of('index_01_r') - head_of('pinky_01_r'); a = (a - f * a.dot(f)).normalized()
            d = Vector(thumb); d = (d - f * d.dot(f)).normalized()
            turn('lowerarm_r', Quaternion(f, math.atan2(a.cross(d).dot(f), a.dot(d))))
        if wrist and s == 'r':   # the right wrist bent to the little finger's side: the tool's head goes forward
            f = head_of('middle_01_r') - head_of('hand_r'); a = head_of('index_01_r') - head_of('pinky_01_r')
            turn('hand_r', Quaternion(a.cross(f).normalized(), math.radians(wrist)))
        g = math.radians((grip or {}).get(s, 14)) * (1 if s == 'l' else -1)
        for f in ('index', 'middle', 'ring', 'pinky'):
            for k in (1, 2, 3):
                n = f'{f}_0{k}_{s}'
                P[n].rotation_quaternion = P[n].rotation_quaternion @ Quaternion(CURL[n], g)
    bpy.context.view_layer.update()


def mirror(v):
    return (-v[0], v[1], v[2])


def clip(name, frames, keys):
    """keys: [(frame, pose arguments)]; the last frame is the first again"""
    act = bpy.data.actions.new(name)
    ad.action = act
    if hasattr(ad, 'action_slot') and act.slots:
        ad.action_slot = act.slots[0]
    last = {}
    for f, kw in keys + [(frames, keys[0][1])]:
        pose(**kw)
        for pb in P:
            q = pb.rotation_quaternion.copy()
            if pb.name in last and last[pb.name].dot(q) < 0:
                q.negate()                                   # the short way round from the key before
            pb.rotation_quaternion = q; last[pb.name] = q
            pb.keyframe_insert('rotation_quaternion', frame=f + 1)
        P['pelvis'].keyframe_insert('location', frame=f + 1)
    ad.action = None
    made.append(act)   # onto its track only when all are made: a track that plays would bend the poses made after it


made = []
# chop: both hands on the helve, the right above the left
G = {'l': 62, 'r': 62}
ready = dict(bend=8, grip=G, thumb=(0, -0.3, 1), arms={'r': ((0.12, -0.45, -0.88), (0.42, -0.85, -0.12)), 'l': ((-0.12, -0.45, -0.88), (-0.42, -0.85, -0.30))})
top = dict(bend=-12, grip=G, thumb=(0, 1, 0.3), arms={'r': ((0.08, -0.38, 0.92), (0.30, 0.50, 0.80)), 'l': ((-0.08, -0.38, 0.92), (-0.30, 0.50, 0.72))})
down = dict(bend=46, grip=G, wrist=25, thumb=(0, -1, -0.9), arms={'r': ((0.10, -0.50, -0.86), (0.30, -0.66, -0.69)), 'l': ((-0.10, -0.50, -0.86), (-0.30, -0.66, -0.76))})
for nm, kw in (('chop ready', ready), ('chop top', top), ('chop down', down)):
    pose(**kw); print(nm, 'hand', [round(x, 2) for x in head_of('hand_r')], 'axe head', [round(x, 2) for x in tool_tip('axe')])
clip('chop', 72, [(0, ready), (24, top), (30, down), (42, down), (60, ready)])

# forge: the left holds the work on the anvil, the right strikes
hold = ((-0.10, -0.42, -0.90), (0.14, -0.85, -0.52))
forge = lambda up, fore, wrist=0: dict(bend=20, grip={'l': 50, 'r': 62}, wrist=wrist, arms={'l': hold, 'r': (up, fore)})
for nm, kw in (('forge up', forge((0.20, -0.10, -0.97), (-0.10, -0.45, 0.89))), ('forge blow', forge((0.10, -0.42, -0.90), (-0.15, -0.78, -0.62), 25))):
    pose(**kw); print(nm, 'hand r', [round(x, 2) for x in head_of('hand_r')], 'l', [round(x, 2) for x in head_of('hand_l')], 'hammer head', [round(x, 2) for x in tool_tip('hammer')])
clip('forge', 36, [(0, forge((0.20, -0.10, -0.97), (-0.10, -0.45, 0.89))), (7, forge((0.10, -0.42, -0.90), (-0.15, -0.78, -0.62), 25)),
                   (11, forge((0.12, -0.40, -0.91), (-0.15, -0.88, -0.42), 15)), (24, forge((0.20, -0.20, -0.96), (-0.10, -0.70, 0.60)))])

# cook: the right stirs a round, the left hangs
keys = []
for i in range(8):
    a = i / 8 * math.tau
    keys.append((i * 60 // 8, dict(bend=3, grip={'r': 60}, thumb=(0, 0, 1), wrist=-15, arms={'r': ((0.10 + 0.07 * math.cos(a), -0.72 - 0.20 * math.sin(a), -0.62 + 0.14 * math.sin(a)), (-0.05 + 0.10 * math.cos(a), -1.0, -0.45))})))
for i in (0, 2, 4, 6):
    pose(**keys[i][1]); print('cook', i, 'head', [round(x, 2) for x in head_of('Head')], 'hand', [round(x, 2) for x in head_of('hand_r')], 'ladle bowl', [round(x, 2) for x in tool_tip('ladle')])
clip('cook', 60, keys)

for act in made:
    tr = ad.nla_tracks.new(); tr.name = act.name
    st = tr.strips.new(act.name, 1, act)
    if hasattr(st, 'action_slot') and act.slots:
        st.action_slot = act.slots[0]
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True)
path = os.path.join(STD, 'work.glb')
bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=True,
                          export_animation_mode='NLA_TRACKS', export_yup=True, export_skins=True, export_def_bones=False,
                          export_optimize_animation_size=True, export_materials='NONE')
print(f'work.glb: {os.path.getsize(path) // 1024} kB')
