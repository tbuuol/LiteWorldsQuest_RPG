"""Bakes how people fight: tools/core/people/std/fight.glb (copied into the kit, content/core/people/kit), and beside
it fight.json: for every clip how long it is and when the blow lands.

    blender -b --factory-startup -noaudio --python tools/bake/fight.py

All are clips of Quaternius' Universal Animation Library (CC0) as they are, on its own skeleton, which is every
person's (as tools/bake/sit.py): nothing converted, nothing made by hand.
  attack_sword    Sword_Attack: one stroke of the right hand
  attack_axe      the same stroke (the library has no other one-handed swing)
  attack_mace     the same stroke
  attack_unarmed  Punch_Cross: the right fist straight ahead
  hit_react       Hit_Chest: a short flinch
  die             Death01: falls and stays lying (played once, its last moment held)
  pick            Fixing_Kneeling, its kneeling down and its rising joined: one who takes something from the ground (its
                  impact: the moment the right hand is lowest)
  cast            Spell_Simple_Enter, held, Spell_Simple_Exit: the left hand raised and lowered again, as one who calls a
                  blessing down (from the idle pose and back to it; its impact: the moment the hand is up)
A clip may be cut (CUT: first and last frame kept) where the library's holds a stance longer than a blow may take.
fight.json: {clip: {dur, impact}} in seconds; impact is the moment the blow lands: the right hand, at its fastest,
furthest ahead of the hips (for hit_react and die: none). The numbers printed are the check of each clip as a motion (tools: the animation plan's list):
how far its first and last pose are from the idle's, how far the feet move while they stand, the hand's reach."""
import bpy, os, math, json, shutil
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STD = os.path.join(ROOT, 'tools', 'core', 'people', 'std')
KIT = os.path.join(ROOT, 'content', 'core', 'people', 'kit')
UAL = os.environ.get('UAL', '/root/dl/ual/x/gltf-universal-animation-library-main/glTF/AnimationLibrary_Godot_Standard.gltf')
CLIPS = {'attack_sword': 'Sword_Attack', 'attack_axe': 'Sword_Attack', 'attack_mace': 'Sword_Attack', 'attack_unarmed': 'Punch_Cross',
         'hit_react': 'Hit_Chest', 'die': 'Death01', 'cast': 'Spell_Simple_Enter', 'pick': 'Fixing_Kneeling', 'block': 'Punch_Enter'}
# clip: (first frame, last frame) of the library's clip. The sword stroke stands still in its stance for its first three
# and last five frames (1.5 s in all): without them it is 1.17 s
CUT = {'attack_sword': (3, 31), 'attack_axe': (3, 31), 'attack_mace': (3, 31)}
BLOWS = ('attack_sword', 'attack_axe', 'attack_mace', 'attack_unarmed')
# a clip of two of the library's, one after the other, the first one's last pose held between them (frames)
SEQ = {'cast': ('Spell_Simple_Enter', 8, 'Spell_Simple_Exit')}
# a clip of two stretches of one library clip, the second straight after the first. Fixing_Kneeling kneels down (to
# frame 18), works on the ground for 3.5 s in a round of its own, and rises (from 102): its start and its end, joined
# where the round stands as it began, are one who kneels, takes something up and rises (2.4 s)
# (first frame, where the first stretch may end), (where the second may begin, last frame): of those the two frames whose
# poses are nearest each other are joined
JOIN = {'pick': ((0, (20, 36)), ((88, 102), 124))}
# a clip that goes into a pose, holds it (seconds) and comes back the way it went. The library has no shield: its guard
# is the fighter's (Punch_Enter: both fists raised before the body), the left forearm before the chest is where a shield sits
BACK = {'block': 1.0}
# the blows of the left hand: the right hand's, mirrored (left and right bones swapped, every pose mirrored at the body's middle)
LEFT = {'attack_sword_l': 'attack_sword', 'attack_axe_l': 'attack_axe', 'attack_mace_l': 'attack_mace', 'attack_unarmed_l': 'attack_unarmed'}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=UAL)
rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
FPS = bpy.context.scene.render.fps / bpy.context.scene.render.fps_base
# library bone -> this skeleton's bone (as tools/bake/standard.py names them)
UAL2UE = {'root': 'root', 'DEF-hips': 'pelvis', 'DEF-spine.001': 'spine_01', 'DEF-spine.002': 'spine_02', 'DEF-spine.003': 'spine_03',
          'DEF-neck': 'neck_01', 'DEF-head': 'Head'}
for _s, _t in (('L', 'l'), ('R', 'r')):
    UAL2UE.update({f'DEF-shoulder.{_s}': f'clavicle_{_t}', f'DEF-upper_arm.{_s}': f'upperarm_{_t}', f'DEF-forearm.{_s}': f'lowerarm_{_t}',
                   f'DEF-hand.{_s}': f'hand_{_t}', f'DEF-thigh.{_s}': f'thigh_{_t}', f'DEF-shin.{_s}': f'calf_{_t}',
                   f'DEF-foot.{_s}': f'foot_{_t}', f'DEF-toe.{_s}': f'ball_{_t}'})
    for _f in ('index', 'middle', 'pinky', 'ring'):
        for _k in (1, 2, 3):
            UAL2UE[f'DEF-f_{_f}.0{_k}.{_s}'] = f'{_f}_0{_k}_{_t}'
    for _k in (1, 2, 3):
        UAL2UE[f'DEF-thumb.0{_k}.{_s}'] = f'thumb_0{_k}_{_t}'
for b in rig.data.bones:
    if b.name in UAL2UE:
        b.name = UAL2UE[b.name]
ad = rig.animation_data or rig.animation_data_create()
for t in list(ad.nla_tracks):
    ad.nla_tracks.remove(t)
ad.action = None

W = rig.matrix_world
bones = rig.data.bones
right = (W @ bones['thigh_r'].head_local - W @ bones['thigh_l'].head_local).normalized()
up = Vector((0, 0, 1))
fwd = up.cross(right).normalized()
if (W @ bones['ball_l'].head_local - W @ bones['foot_l'].head_local).dot(fwd) < 0:
    fwd = -fwd
BODY = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head'] + [f'{b}_{s}' for s in 'lr' for b in
        ('clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot')]


def play(act):
    ad.action = act
    if hasattr(ad, 'action_slot') and act.slots:
        ad.action_slot = act.slots[0]


def pose(frame):
    bpy.context.scene.frame_set(int(frame))
    bpy.context.view_layer.update()
    return {n: (W @ rig.pose.bones[n].matrix) for n in BODY}


def apart(a, b):
    """how far two poses are apart: the bones' mean turn (degrees), the hips' way (m)"""
    ang = sum(math.degrees(a[n].to_quaternion().rotation_difference(b[n].to_quaternion()).angle) for n in BODY) / len(BODY)
    return ang, (a['pelvis'].translation - b['pelvis'].translation).length


idle = bpy.data.actions['Idle_Loop']
play(idle)
IDLE = pose(idle.frame_range[0])

told, made = {}, {}
for name, src in CLIPS.items():
    lib = bpy.data.actions[src]
    f0, f1 = CUT.get(name, (int(lib.frame_range[0]), int(lib.frame_range[1])))
    if name in JOIN:
        (f0, (a0_, a1_)), ((b0_, b1_), j1) = JOIN[name]
        play(lib)
        ends, begins = {f: pose(f) for f in range(a0_, a1_ + 1)}, {f: pose(f) for f in range(b0_, b1_ + 1)}
        f1, j0 = min(((a, b) for a in ends for b in begins), key=lambda ab: apart(ends[ab[0]], begins[ab[1]])[0])
    play(lib)
    frames = [pose(f) for f in range(f0, f1 + 1)]
    parts = [(lib, f0, f1, 1, False)]
    if name in JOIN:
        more = [pose(f) for f in range(j0, j1 + 1)]
        print(f'{name}: at the join the poses are {apart(frames[-1], more[0])[0]:.1f} deg, {apart(frames[-1], more[0])[1]:.3f} m apart')
        frames += more
        parts.append((lib, j0, j1, 1 + (f1 - f0) + 1, False))
    if name in SEQ:
        _, hold, then = SEQ[name]
        lib2 = bpy.data.actions[then]; g0, g1 = int(lib2.frame_range[0]), int(lib2.frame_range[1])
        play(lib2)
        frames += [frames[-1]] * (hold - 1) + [pose(f) for f in range(g0, g1 + 1)]
        parts.append((lib2, g0, g1, 1 + (f1 - f0) + hold, False))
    if name in BACK:
        hold = round(BACK[name] * FPS); up = frames[-1]
        frames += [up] * (hold - 1) + frames[::-1]
        parts.append((lib, f0, f1, 1 + (f1 - f0) + hold, True))
    dur = (len(frames) - 1) / FPS
    reach = [(p['hand_r'].translation - p['pelvis'].translation).dot(fwd) for p in frames]
    a0, h0 = apart(frames[0], IDLE)
    a1, h1 = apart(frames[-1], IDLE)
    # the feet: how far each moves over the ground while it stands (its ankle within 3 cm of its lowest)
    slide = {}
    for s in 'lr':
        z = [p[f'foot_{s}'].translation.z for p in frames]
        down = [p[f'foot_{s}'].translation for p, zz in zip(frames, z) if zz < min(z) + 0.03]
        slide[s] = max(((q - down[0]).to_2d().length for q in down), default=0.0)
    hips = [p['pelvis'].translation for p in frames]
    path = sum((frames[i + 1]['hand_r'].translation - frames[i]['hand_r'].translation).length for i in range(len(frames) - 1))
    step = [(frames[i + 1]['hand_r'].translation - frames[i]['hand_r'].translation).length * FPS for i in range(len(frames) - 1)]
    speed = max(step)
    # the blow lands where the hand, at its fastest, is furthest ahead: from the fastest step on, the first frame after
    # which it comes back (the stroke's recovery may swing further out later: that is not the blow)
    hit = step.index(speed) + 1
    while hit + 1 < len(reach) and reach[hit + 1] > reach[hit]:
        hit += 1
    print(f'{name:15s} {src:13s} frames {f0}..{f1}  {dur:.2f} s  impact {hit / FPS:.2f} s  reach {min(reach):.2f}..{max(reach):.2f} m  '
          f'hand path {path:.2f} m, fastest {speed:.1f} m/s  from idle: first {a0:.0f} deg {h0:.2f} m, last {a1:.0f} deg {h1:.2f} m  '
          f'feet standing move l {slide["l"]:.3f} r {slide["r"]:.3f} m  hips {min(h.z for h in hips):.2f}..{max(h.z for h in hips):.2f} m high, '
          f'{max((h - hips[0]).to_2d().length for h in hips):.2f} m away')
    told[name] = {'dur': round(dur, 3)}
    if name in BLOWS:
        told[name]['impact'] = round(hit / FPS, 3)
    if name in SEQ:   # the moment the raised (left) hand is up: the first frame within 1 cm of its highest
        hz = [p['hand_l'].translation.z for p in frames]
        told[name]['impact'] = round(next(i for i, z in enumerate(hz) if z > max(hz) - 0.01) / FPS, 3)
        print(f'{name:15s} left hand {min(hz):.2f}..{max(hz):.2f} m high, up at {told[name]["impact"]} s, {dur:.2f} s in all')
    if name == 'pick':   # one who gathers from the ground: how low hips and right hand are through the clip, and when the hand is lowest
        hz = [p['hand_r'].translation.z for p in frames]
        told[name]['impact'] = round(hz.index(min(hz)) / FPS, 3)
        print('pick: hips/hand height every 6th frame:', ' '.join(f'{i}:{frames[i]["pelvis"].translation.z:.2f}/{hz[i]:.2f}' for i in range(0, len(frames), 6)))
    if name in BACK:   # the held pose: where the hands are (above the ground, ahead of the hips, left of the body's middle), the chest for comparison
        told[name]['impact'] = round((f1 - f0) / FPS, 3); told[name]['hold'] = BACK[name]
        where = lambda n: (up[n].translation.z, (up[n].translation - up['pelvis'].translation).dot(fwd), -(up[n].translation - up['pelvis'].translation).dot(right))
        print(f'{name:15s} raised in {told[name]["impact"]} s, held {BACK[name]} s, {dur:.2f} s in all; held pose (high, ahead, to the left; m): '
              + '  '.join(f'{n} {where(n)[0]:.2f} {where(n)[1]:+.2f} {where(n)[2]:+.2f}' for n in ('hand_l', 'lowerarm_l', 'hand_r', 'spine_03', 'Head')))
    made[name] = parts

# ---------------------------------------------------------------- the left hand's blows: the right hand's, mirrored
SIDE = {'_l': '_r', '_r': '_l'}
other = lambda n: n[:-2] + SIDE[n[-2:]] if n[-2:] in SIDE else n
S = Matrix.Diagonal((-1, 1, 1, 1))            # the armature's own left/right (checked below on the rest pose)
rest = {b.name: b.matrix_local.copy() for b in bones}
for n in rest:
    if other(n) not in rest:
        raise SystemExit(f'{n} has no bone on the other side')
print('rest pose: the two sides differ by at most', f'{max(((S @ rest[other(n)]).translation - rest[n].translation).length for n in rest) * 100:.3f} cm')
mirrors = {}


def mirror(lib, f0, f1):
    """an action whose poses f0..f1 are lib's, mirrored; how far (cm) its bones and its left hand are from the mirror image of lib's"""
    if (lib.name, f0, f1) in mirrors:
        return mirrors[(lib.name, f0, f1)]
    play(lib)
    src = {}
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f); bpy.context.view_layer.update()
        src[f] = {pb.name: pb.matrix.copy() for pb in rig.pose.bones}
    act = bpy.data.actions.new(lib.name + '.left')
    ad.action = act
    last = {}
    for f in range(f0, f1 + 1):
        # a bone's turn out of its rest pose (in the armature's space), mirrored, is the turn of the bone on the other side
        M = {n: S @ src[f][other(n)] @ rest[other(n)].inverted() @ S @ rest[n] for n in rest}
        for pb in rig.pose.bones:
            n, p = pb.name, pb.parent
            basis = (rest[p.name].inverted() @ rest[n]).inverted() @ M[p.name].inverted() @ M[n] if p else rest[n].inverted() @ M[n]
            loc, q, sc = basis.decompose()
            if n in last and last[n].dot(q) < 0:
                q.negate()
            last[n] = q.copy()
            pb.rotation_mode = 'QUATERNION'
            pb.location, pb.rotation_quaternion, pb.scale = loc, q, sc
            for prop in ('location', 'rotation_quaternion', 'scale'):
                pb.keyframe_insert(prop, frame=f)
    play(act)
    worst = hand = 0.0
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f); bpy.context.view_layer.update()
        for n in BODY:
            e = (rig.pose.bones[n].matrix.translation - (S @ src[f][other(n)]).translation).length
            worst = max(worst, e)
            if n == 'hand_l':
                hand = max(hand, e)
    mirrors[(lib.name, f0, f1)] = (act, worst * 100, hand * 100)
    return mirrors[(lib.name, f0, f1)]


for name, of in LEFT.items():
    lib = bpy.data.actions[CLIPS[of]]
    f0, f1 = CUT.get(of, (int(lib.frame_range[0]), int(lib.frame_range[1])))
    act, worst, hand = mirror(lib, f0, f1)
    told[name] = dict(told[of]); made[name] = [(act, f0, f1, 1, False)]
    print(f'{name:17s} {of} mirrored, frames {f0}..{f1}  {told[name]["dur"]} s  impact {told[name]["impact"]} s  the left hand is at most {hand:.3f} cm '
          f'from the mirror image of the right hand\'s way, any bone of the body at most {worst:.3f} cm')

ad.action = None
keep = set()
for name, parts in made.items():
    tr = ad.nla_tracks.new(); tr.name = name
    for i, (lib, f0, f1, at, back) in enumerate(parts):
        act = lib.copy(); act.name = name if i == 0 else f'{name}.{i}'; keep.add(act.name)
        st = tr.strips.new(act.name, at, act)
        if hasattr(st, 'action_slot') and act.slots:
            st.action_slot = act.slots[0]
        st.action_frame_start, st.action_frame_end = f0, f1
        st.extrapolation = 'HOLD'
        st.use_reverse = back
for a in list(bpy.data.actions):
    if a.name not in keep:
        bpy.data.actions.remove(a)
for o in list(bpy.data.objects):
    if o.type == 'MESH':
        bpy.data.objects.remove(o)
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True)
path = os.path.join(STD, 'fight.glb')
bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=True,
                          export_animation_mode='NLA_TRACKS', export_yup=True, export_skins=True, export_def_bones=False,
                          export_optimize_animation_size=True, export_materials='NONE')
shutil.copy(path, os.path.join(KIT, 'fight.glb'))
with open(os.path.join(KIT, 'fight.json'), 'w') as f:
    json.dump(told, f, indent=1)
for f in ('fight.glb', 'fight.json'):
    os.chmod(os.path.join(KIT, f), 0o644)
print(f'fight.glb: {os.path.getsize(path) // 1024} kB', json.dumps(told))
