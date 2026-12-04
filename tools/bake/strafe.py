"""Sidestep clips for the standard people, made the way an animator would: the feet are placed (when they stand,
when and how they swing), the legs follow by IK, the upper body is the library's idle; then baked into plain clips
(tools/core/people/std/strafe.glb; tools/bake/folk.py copies it into the kit). Two kinds, each to the right and to the left:

  side_walk_r/l   a cross step: going right, the left foot crosses in front of the right one, then the right one
                  steps out into a stand again, and so on. The hips glide at one speed (no stop, hardly a bob), turn a
                  little into the way as the leg crosses; the upper body keeps looking ahead
  back_walk       walking backwards: shorter steps than ahead, the feet a little wider apart, the toes land first and
                  the heel leaves last, the knees lift less, the arms swing half as far
  back_run        the same, running: lower, quicker, a foot on the ground at every moment
  side_run_r/l    the same step, fast: wider, lower, quicker; a foot is on the ground at every moment (no flight)

    blender -b --factory-startup -noaudio --python tools/bake/strafe.py

Runs after standard.py (it reads anim.glb, the library's clips already on this skeleton)."""
import bpy, os, math
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STD = os.path.join(ROOT, 'tools', 'core', 'people', 'std')
FPS = 30
FRONT = 0.15   # cross step: how far ahead of the other foot the crossing foot stands

# (name, frames per cycle, metres the body moves per cycle, stance width, lift lead, lift trail, mode, hip bob)
KINDS = [
    ('side_walk', 24, 0.60, 0.42, 0.06, 0.06, 'cross', 0.008),
    ('side_run', 18, 1.00, 0.62, 0.09, 0.09, 'cross', 0.012),
    ('back_walk', 40, 1.05, 0.14, 0.07, 0.07, 'back', 0.012),
    ('back_run', 22, 1.50, 0.16, 0.12, 0.12, 'back', 0.018),
]
# backwards: the share of the cycle a foot swings, how far the knees stay bent (m the hips are lower), arm swing (deg)
BACK = {'back_walk': (0.40, 0.03, 8.0), 'back_run': (0.50, 0.07, 14.0)}
FOOT = 0.16   # ankle to toes (m): toes down lifts the ankle by that much times the sine


def smooth(t):
    return t * t * (3 - 2 * t)


def foot_offsets(kind, u, S):
    """where each foot is along the way (metres, + = the way it goes, relative to its own base) and how high it is
    lifted (0..1), at phase u of the cycle; the body stays put (the clip is in place), so a standing foot slides back"""
    name, frames, dist, width, lift_lead, lift_trail, mode, bob = kind
    if mode == 'cross':
        # each foot swings 40 % of the cycle and stands 60 % (10 % on both, twice); a standing foot goes back at the
        # body's speed, nothing else. The trail swings first and lands CROSS beyond the lead (which stands a little
        # behind it), then the lead swings out to the stand's width. So the way per cycle is width + cross.
        cross = S - width
        sep = 0.5 * S - cross                    # how far apart the two feet are on average
        def one(mid, s0, ahead, bulge):
            p = (u - s0) % 1
            if p < 0.4:
                q = p / 0.4
                return mid - 0.3 * S + smooth(q) * 0.6 * S, math.sin(math.pi * q), ahead + bulge * math.sin(math.pi * q)
            return mid + 0.3 * S - (p - 0.4) * S, 0.0, ahead
        return one(sep / 2, 0.55, -FRONT / 2, -0.02), one(-sep / 2, 0.05, FRONT / 2, 0.05)
    if mode == 'back':
        sw = BACK[name][0]
        def one(s0):
            p = (u - s0) % 1
            if p < sw:
                q = p / sw
                return -(1 - sw) * S / 2 + smooth(q) * (1 - sw) * S, math.sin(math.pi * q), 0.0
            return (1 - sw) * S / 2 - (p - sw) * S, 0.0, 0.0
        return one(0.5), one(0.0)
    raise ValueError(mode)


def foot_pitch(name, u, s0):
    """backwards, how the foot is turned (radians, + toes up) at phase u, its swing starting at s0: it lands toes
    first, rolls flat, stands, the toes lift before the heel leaves, and in the air it turns toes down again"""
    sw = BACK[name][0]
    p = (u - s0) % 1
    up_, down = math.radians(14), math.radians(-12)
    if p < sw:
        return up_ + (down - up_) * smooth(p / sw)
    r = (p - sw) / (1 - sw)
    if r < 0.2: return down * (1 - smooth(r / 0.2))
    if r > 0.8: return up_ * smooth((r - 0.8) / 0.2)
    return 0.0


def bake_kind(rig, idle, kind, side):
    name, frames, dist, width, lift_lead, lift_trail, mode, bob = kind
    W = rig.matrix_world
    bones = rig.data.bones
    # the body's axes, from its rest: right (thigh_r - thigh_l), up, forward
    right = (W @ bones['thigh_r'].head_local - W @ bones['thigh_l'].head_local).normalized()
    up = Vector((0, 0, 1))
    fwd = up.cross(right).normalized()
    if (W @ bones['ball_l'].head_local - W @ bones['foot_l'].head_local).dot(fwd) < 0:
        fwd = -fwd
    way = -fwd if mode == 'back' else right if side == 'r' else -right
    lead_side, trail_side = ('l', 'r') if side == 'l' else ('r', 'l')
    from mathutils import Quaternion
    holders = {}
    feet0 = {s: W @ bones[f'foot_{s}'].head_local for s in 'lr'}
    hips0 = W @ bones['pelvis'].head_local
    mid = (feet0['l'] + feet0['r']) / 2
    base = {s: mid + (right if s == 'r' else -right) * (0 if mode == 'cross' else width / 2) for s in 'lr'}
    for s in 'lr':
        base[s].z = feet0[s].z
    # targets: a foot target and a knee pole per leg
    targets, poles = {}, {}
    for s in 'lr':
        t = bpy.data.objects.new(f'foot_t_{s}', None); bpy.context.collection.objects.link(t); targets[s] = t
        p = bpy.data.objects.new(f'knee_p_{s}', None); bpy.context.collection.objects.link(p); poles[s] = p
        p.location = W @ bones[f'calf_{s}'].head_local + fwd * 0.6
    # constraints: IK on the shins (two bones), feet keep their rest turn (flat, toes ahead)
    rest_rot = {s: (W @ bones[f'foot_{s}'].matrix_local).to_quaternion() for s in 'lr'}
    for s in 'lr':
        c = rig.pose.bones[f'calf_{s}'].constraints.new('IK')
        c.target = targets[s]; c.pole_target = poles[s]; c.chain_count = 2; c.pole_angle = 0.0
        holder = bpy.data.objects.new(f'foot_r_{s}', None); bpy.context.collection.objects.link(holder)
        holder.rotation_mode = 'QUATERNION'; holder.rotation_quaternion = rest_rot[s]; holders[s] = holder
        cr = rig.pose.bones[f'foot_{s}'].constraints.new('COPY_ROTATION'); cr.target = holder
    ad = rig.animation_data
    ad.action = idle
    if hasattr(ad, 'action_slot') and idle.slots:
        ad.action_slot = idle.slots[0]
    f0 = int(idle.frame_range[0]); idle_len = int(idle.frame_range[1] - idle.frame_range[0])

    def place(u):
        (lx, ll, ly), (tx, tl, ty) = foot_offsets(kind, u, dist)
        for s, (x, l, y, lift) in ((lead_side, (lx, ll, ly, lift_lead)), (trail_side, (tx, tl, ty, lift_trail))):
            targets[s].location = base[s] + way * x + fwd * y + up * (l * lift)
        if mode == 'back':
            for s, s0 in ((lead_side, 0.5), (trail_side, 0.0)):
                a = foot_pitch(name, u, s0)
                holders[s].rotation_quaternion = Quaternion(right, a) @ rest_rot[s]
                targets[s].location += up * (max(0.0, -a) * FOOT)
        return max(ll, tl)

    # the pole angle that bends the knees forward (rigs differ): try the four, keep the one with knees most ahead
    best = None
    for ang in (0.0, math.pi / 2, -math.pi / 2, math.pi):
        for s in 'lr':
            rig.pose.bones[f'calf_{s}'].constraints['IK'].pole_angle = ang
        place(0.25)
        bpy.context.scene.frame_set(f0)
        knee = sum(((W @ rig.pose.bones[f'calf_{s}'].head) - (W @ rig.pose.bones[f'thigh_{s}'].head)).dot(fwd) for s in 'lr')
        if best is None or knee > best[0]:
            best = (knee, ang)
    for s in 'lr':
        rig.pose.bones[f'calf_{s}'].constraints['IK'].pole_angle = best[1]
    # the hips: down as the feet land, up in flight; a little lean into the way
    out = bpy.data.actions.new(name if mode == 'back' else f'{name}_{side}')
    frames_list = []
    for i in range(frames + 1):
        u = (i % frames) / frames
        airborne = place(u)
        bpy.context.scene.frame_set(f0 + (i % max(1, idle_len)))
        frames_list.append((i, airborne))
        pel = rig.pose.bones['pelvis']
        drop = -bob * abs(math.cos(2 * math.pi * u * 2))
        turn = Matrix.Identity(3)
        if mode == 'cross':
            # knees a little bent all the way (the legs reach crossed and wide without the hips going down and up);
            # the hips turn into the way as the trail leg crosses in front (most as it lands), and back
            drop -= 0.03 + max(0.0, width - 0.42) * 0.25
            yaw = math.radians(3.0 + 6.0 * math.cos(2 * math.pi * (u - 0.45)))
            sign = 1 if (Matrix.Rotation(0.1, 3, 'Z') @ fwd).dot(way) > 0 else -1
            Wr = W.to_3x3()
            turn = Wr.inverted() @ Matrix.Rotation(sign * yaw, 3, 'Z') @ Wr
            chest = rig.pose.bones['spine_01'].matrix.to_3x3()
        sway = 0.0
        if mode == 'back':
            sw, flex, arm = BACK[name]
            # lowest as both feet stand, highest over the one that stands alone; the hips go a little to that side,
            # and turn a little with the leg that reaches back
            drop = -flex - bob * (0.5 + 0.5 * math.cos(4 * math.pi * (u - (sw + 0.5) / 2)))
            sway = 0.015 * math.cos(2 * math.pi * (u - sw / 2))            # + to the lead's side: it stands then
            yaw = math.radians(3.0) * math.cos(2 * math.pi * (u - sw))     # the trail has just landed behind
            Wr = W.to_3x3()
            turn = Wr.inverted() @ Matrix.Rotation(yaw, 3, 'Z') @ Wr
            chest = rig.pose.bones['spine_01'].matrix.to_3x3()
        pel.location = pel.location  # keep the idle's
        lead_way = right if lead_side == 'r' else -right
        pel.matrix = Matrix.Translation((W.inverted() @ (hips0 + up * drop + lead_way * sway))) @ (turn @ pel.matrix.to_3x3()).to_4x4()
        bpy.context.view_layer.update()
        if mode == 'back':   # the arms: each goes ahead as its own leg reaches back
            sp = rig.pose.bones['spine_01']
            sp.matrix = Matrix.Translation(sp.matrix.to_translation()) @ chest.to_4x4()
            bpy.context.view_layer.update()
            for s, s0 in ((trail_side, 0.0), (lead_side, 0.5)):
                ab = rig.pose.bones[f'upperarm_{s}']
                ang = math.radians(arm) * math.cos(2 * math.pi * (u - s0 - sw))
                h = W @ ab.matrix.to_translation()
                Rw = Matrix.Translation(h) @ Matrix.Rotation(ang, 4, right) @ Matrix.Translation(-h)
                ab.matrix = W.inverted() @ Rw @ W @ ab.matrix
                bpy.context.view_layer.update()
        if mode == 'cross':   # the upper body keeps the way it looked: only the hips turn under it
            sp = rig.pose.bones['spine_01']
            sp.matrix = Matrix.Translation(sp.matrix.to_translation()) @ chest.to_4x4()
            bpy.context.view_layer.update()
        # bake this frame: every bone's visual pose as keys
        for pb in rig.pose.bones:
            m = pb.matrix.copy()
            pb.keyframe_insert  # noqa
        frames_list[-1] = (i, {pb.name: pb.matrix.copy() for pb in rig.pose.bones})
    # write the keys: local transforms from the visual (armature space) matrices, with no constraints
    for pb in rig.pose.bones:
        for c in list(pb.constraints):
            pb.constraints.remove(c)
    ad.action = out
    if hasattr(ad, 'action_slot') and out.slots:
        ad.action_slot = out.slots[0]
    for i, mats in frames_list:
        for pb in rig.pose.bones:
            pb.rotation_mode = 'QUATERNION'
        # parents first: setting pb.matrix needs the parent's current pose
        for pb in sorted(rig.pose.bones, key=lambda b: len(b.parent_recursive)):
            pb.matrix = mats[pb.name]
            bpy.context.view_layer.update()
        for pb in rig.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=i + 1)
            if pb.name == 'pelvis':
                pb.keyframe_insert('location', frame=i + 1)
    for o in list(targets.values()) + list(poles.values()) + [o for o in bpy.data.objects if o.name.startswith('foot_r_')]:
        bpy.data.objects.remove(o, do_unlink=True)
    print(f'  {out.name}: {frames} frames, {dist / (frames / FPS):.2f} m/s, pole {math.degrees(best[1]):.0f}')
    return out


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(STD, 'anim.glb'))
rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
bpy.context.scene.render.fps = FPS
idle = bpy.data.actions['idle']
ad = rig.animation_data or rig.animation_data_create()
for t in list(ad.nla_tracks):
    ad.nla_tracks.remove(t)
made = []
for kind in KINDS:
    for side in ('b' if kind[6] == 'back' else 'rl'):
        made.append(bake_kind(rig, idle, kind, side))
ad.action = None
for a in made:
    tr = ad.nla_tracks.new(); tr.name = a.name
    st = tr.strips.new(a.name, 1, a)
    if hasattr(st, 'action_slot') and a.slots:
        st.action_slot = a.slots[0]
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True)
path = os.path.join(STD, 'strafe.glb')
bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=True,
                          export_animation_mode='NLA_TRACKS', export_yup=True, export_skins=True, export_def_bones=False,
                          export_optimize_animation_size=True, export_materials='NONE')
print(f'strafe.glb: {os.path.getsize(path) // 1024} kB')
