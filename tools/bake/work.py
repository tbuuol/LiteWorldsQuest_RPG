"""Bakes what villagers do in their day: tools/core/people/std/work.glb.

    blender -b --factory-startup -noaudio --python tools/bake/work.py

Made here from the skeleton's rest (no library has them). A clip says, for every moment, what the whole body does:
where the hips are, how the back bends and twists, where the feet stand, where the hands or the tool's head are and
where the eyes go (solve()); arms and legs follow, so the feet stay on the ground while the weight shifts. The tool
is put into the right hand by the client (figure.js).
  forge     two full blows, a light one, the work turned over and looked at              (4 s)
  chop      two strokes, then upright, the axe at the side, a wipe across the brow       (6.4 s)
  cook      three rounds in the pot, the ladle lifted, looked at, smelled                (6 s)
  eat       a bite off the loaf, chewing, the eyes over the land, the weight changing    (6 s)
  give      the basket held out, a nod, a little lift, and back                          (4 s)
  carry     one pose, the right forearm held forward for a basket (laid over the arm of one who walks)
  sleep     lying on the back, breathing; lie_down, get_up: from sitting on the bed and back (once)
            (their place is the middle of the bed, facing from its head to its foot; the ground is what one lies on)
  draw      at the well's crank, both fists on its handle: two turns with the whole body, a breath   (5 s)
            (the handle goes round 0.44 m ahead, 1.22 m up, 0.18 m out; crank() here is crank() in figure.js)
  put_bucket, lift_bucket: down beside the right foot with a bent back and knees, and up again (once, 2.4 / 2.5 s)
  put_wood, lift_wood: a deep squat, the armful let down off the forearms, the hands dusted; and up with it (once)
  carry_low, carry_wood: one pose each, the arm that holds a bucket, both arms round an armful of logs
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
        kw() if callable(kw) else pose(**kw)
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

# ---------------------------------------------------------------- the whole body at work
# A clip is a function of time that says what the body does (solve() below): where the hips are and how they are
# turned, how the back bends and twists, where the feet stand, where the hands (or the tool's head) are, where the
# eyes go. The legs and arms follow by themselves (two bones to a point), so the feet stay on the ground while the
# weight shifts and the knees give. Every frame is keyed.
rest()
REST = {pb.name: pb.matrix.copy() for pb in P}
LEN.update({'bread': 0.04}); TILT.update({'bread': 0})
Y, Z = Vector((0, 1, 0)), Vector((0, 0, 1))
deg = math.radians


def ease(u, how='s'):
    u = min(1.0, max(0.0, u))
    if how == 'l': return u
    if how == 'i': return u ** 2.4                            # gathering speed: a blow
    if how == 'o': return 1 - (1 - u) ** 2.4                  # running out
    if how == 'b': return 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2   # a little beyond and back
    return u * u * (3 - 2 * u)


def tr(t, keys):
    """a track: keys [(time, value, how it gets there)], value a number or a tuple"""
    if t <= keys[0][0]:
        return keys[0][1]
    for (t0, v0, *_), (t1, v1, *h) in zip(keys, keys[1:]):
        if t <= t1:
            u = ease((t - t0) / (t1 - t0), h[0] if h else 's')
            if isinstance(v0, (int, float)):
                return v0 + (v1 - v0) * u
            return tuple(a + (b - a) * u for a, b in zip(v0, v1))
    return keys[-1][1]


def two_bone(root, mid, end, target, pole):
    """root and mid turned so that `end` comes to the target (as near as the limb reaches), the joint bending toward the pole"""
    H = head_of(root); T = Vector(target)
    l1 = (REST[mid].translation - REST[root].translation).length; l2 = (REST[end].translation - REST[mid].translation).length
    v = T - H; d = max(0.05, min(v.length, l1 + l2 - 0.002)); n = v.normalized()
    a = (l1 * l1 - l2 * l2 + d * d) / (2 * d); h = math.sqrt(max(l1 * l1 - a * a, 0.0))
    pp = Vector(pole) - n * Vector(pole).dot(n)
    pp = pp.normalized() if pp.length > 1e-5 else n.orthogonal().normalized()
    J = H + n * a + pp * h
    aim(root, mid, J - H)
    aim(mid, end, (H + n * d) - head_of(mid))


def roll_to(s, thumb, wrist_only=False):
    """the hand of side s rolled about its own length until the fist's thumb side looks the way asked"""
    f = (head_of(f'middle_01_{s}') - head_of(f'hand_{s}')).normalized()
    a = head_of(f'index_01_{s}') - head_of(f'pinky_01_{s}'); a = (a - f * a.dot(f)).normalized()
    d = Vector(thumb); d = d - f * d.dot(f)
    if d.length < 1e-4:
        return
    d.normalize(); ang = math.atan2(a.cross(d).dot(f), a.dot(d))
    # most of the roll is the forearm's, as an arm does it; the rest the wrist's
    fa = (head_of(f'hand_{s}') - head_of(f'lowerarm_{s}')).normalized()
    if not wrist_only:
        turn(f'lowerarm_{s}', Quaternion(fa, ang * 0.7 * max(0.0, fa.dot(f))))
    f = (head_of(f'middle_01_{s}') - head_of(f'hand_{s}')).normalized()
    a = head_of(f'index_01_{s}') - head_of(f'pinky_01_{s}'); a = (a - f * a.dot(f)).normalized()
    d = Vector(thumb); d = (d - f * d.dot(f)).normalized()
    turn(f'hand_{s}', Quaternion(f, math.atan2(a.cross(d).dot(f), a.dot(d))))


def arm(s, h, hipq):
    sg = 1.0 if s == 'l' else -1.0
    sh = head_of(f'upperarm_{s}')
    if h is None:   # it hangs, a little bent, the palm to the thigh
        h = {'pos': sh + hipq @ Vector((sg * 0.11, -0.05, -0.52)), 'dir': (0, -0.25, -1), 'thumb': hipq @ Vector((0, -1, 0)), 'grip': 16}
    pole = h.get('pole') or hipq @ Vector((sg * 0.55, 0.65, -0.5))
    want = Vector(h['tip'][1]) if 'tip' in h else None
    pos = Vector(h['pos']) if 'pos' in h else want.copy()
    for _ in range(14 if want is not None else 1):
        # (from the rest again: the arm's bones only)
        for n in (f'upperarm_{s}', f'lowerarm_{s}', f'hand_{s}'):
            P[n].matrix_basis = Matrix.Identity(4)
        bpy.context.view_layer.update()
        two_bone(f'upperarm_{s}', f'lowerarm_{s}', f'hand_{s}', pos, pole)
        fore = (head_of(f'hand_{s}') - head_of(f'lowerarm_{s}')).normalized()
        if want is not None and h.get('thumb') is not None:
            # a tool: 'thumb' is the way its helve runs to its head. The helve lies aslant in the fist (TILT), so the
            # fingers and the fist's thumb side are turned until the helve runs that way, the fingers as much along
            # the forearm as that allows
            u = Vector(h['thumb']).normalized(); tl = deg(TILT[h['tip'][0]])
            w = fore - u * fore.dot(u)
            w = w.normalized() if w.length > 1e-4 else u.orthogonal().normalized()
            aim(f'hand_{s}', f'middle_01_{s}', u * math.sin(tl) + w * math.cos(tl))
            roll_to(s, u * math.cos(tl) - w * math.sin(tl), wrist_only=True)
        else:
            aim(f'hand_{s}', f'middle_01_{s}', h.get('dir') or fore)
            if h.get('thumb') is not None:
                roll_to(s, h['thumb'])
        if h.get('wrist'):   # bent to the little finger's side: a tool's head goes forward
            f = head_of(f'middle_01_{s}') - head_of(f'hand_{s}'); a = head_of(f'index_01_{s}') - head_of(f'pinky_01_{s}')
            turn(f'hand_{s}', Quaternion(a.cross(f).normalized(), deg(h['wrist']) * (1 if s == 'r' else -1)))
        if want is None:
            break
        miss = want - tool_tip(h['tip'][0])
        if miss.length < 0.003:
            break
        pos += miss * 0.8
    g = deg(h.get('grip', 14)) * (1 if s == 'l' else -1)
    for f in ('index', 'middle', 'ring', 'pinky'):
        for k in (1, 2, 3):
            n = f'{f}_0{k}_{s}'
            P[n].rotation_quaternion = P[n].rotation_quaternion @ Quaternion(CURL[n], g)
    bpy.context.view_layer.update()


def solve(hip=(0, 0, -0.03), hipr=(0, 0, 0), spine=(0, 0, 0), head=(0, 0, 0), look=None, foot=None, hand=None, after=None):
    """hip: the hips off their rest (x to its left, y back, z up; a little low, so the knees are never locked);
    hipr, spine, head: degrees (turn to its left, bend forward, lean to its left); look: a point the face turns to;
    foot: {'l'|'r': (x, y, z, toe out degrees)} off the rest; hand: {'l'|'r': {pos | tip: (tool, point), dir, thumb,
    wrist, grip, pole}} (none: it hangs); after: called when the right hand is placed, gives the left hand's"""
    rest()
    hq = Quaternion(Z, deg(hipr[0]))
    X1, Y1 = hq @ X, hq @ Y
    turn('pelvis', hq @ Quaternion(X, deg(hipr[1])) @ Quaternion(Y, deg(hipr[2])))
    P['pelvis'].matrix = Matrix.Translation(Vector(hip)) @ P['pelvis'].matrix
    bpy.context.view_layer.update()
    for n in ('spine_01', 'spine_02', 'spine_03'):
        turn(n, Quaternion(Z, deg(spine[0] / 3)) @ Quaternion(X1, deg(spine[1] / 3)) @ Quaternion(Y1, deg(spine[2] / 3)))
    for s, sg in (('l', 1.0), ('r', -1.0)):
        fx, fy, fz, toe = (foot or {}).get(s, (0, 0, 0, 8))
        A = REST[f'foot_{s}'].translation + Vector((fx, fy, fz))
        tq = Quaternion(Z, deg(toe * sg))
        two_bone(f'thigh_{s}', f'calf_{s}', f'foot_{s}', A, hq @ (tq @ Vector((sg * 0.12, -1, 0.1))))
        P[f'foot_{s}'].matrix = Matrix.Translation(head_of(f'foot_{s}')) @ tq.to_matrix().to_4x4() @ REST[f'foot_{s}'].to_3x3().to_4x4()
        bpy.context.view_layer.update()
    hand = dict(hand or {})
    arm('r', hand.get('r'), hq)
    if after:
        hand['l'] = after()
    arm('l', hand.get('l'), hq)
    # the head: upright over a bent back by itself, then where it looks or as told
    q0 = Quaternion(Z, deg(-spine[0] * 0.25)) @ Quaternion(X1, deg(-(spine[1] + hipr[1]) * 0.3))
    for n in ('neck_01', 'Head'):
        turn(n, q0)
    if look is not None:
        for n, part in (('neck_01', 0.35), ('Head', 0.6)):
            fwd = (P['Head'].matrix.to_3x3() @ REST['Head'].to_3x3().inverted()) @ Vector((0, -1, 0))
            q = fwd.rotation_difference((Vector(look) - head_of('Head')).normalized())
            turn(n, Quaternion(q.axis, q.angle * part) if q.angle > 1e-5 else Quaternion())
    hx = Quaternion(Z, deg(head[0] / 2)) @ Quaternion(X1, deg(head[1] / 2)) @ Quaternion(Y1, deg(head[2] / 2))
    for n in ('neck_01', 'Head'):
        turn(n, hx)


def film(name, seconds, fn, loop=True):
    """a clip: fn(t) poses the body (it calls solve); a loop's last frame is its first again"""
    frames = round(seconds * FPS)
    act = bpy.data.actions.new(name)
    ad.action = act
    if hasattr(ad, 'action_slot') and act.slots:
        ad.action_slot = act.slots[0]
    last = {}
    for f in range(frames + 1):
        fn(0.0 if loop and f == frames else f / FPS)
        for pb in P:
            q = pb.rotation_quaternion.copy()
            if pb.name in last and last[pb.name].dot(q) < 0:
                q.negate()
            pb.rotation_quaternion = q; last[pb.name] = q
            pb.keyframe_insert('rotation_quaternion', frame=f + 1)
        P['pelvis'].keyframe_insert('location', frame=f + 1)
    ad.action = None
    made.append(act)
    print(name, frames, 'frames')


def pulse(t, hits, fade=0.13):
    """1 at each hit, fading: what a blow sends through the body"""
    return sum(math.exp(-(t - h) / fade) for h in hits if t >= h)


def helve():
    """the right fist's grip and the way the helve runs to the tool's head"""
    h, f = head_of('hand_r'), head_of('middle_01_r') - head_of('hand_r')
    a = head_of('index_01_r') - head_of('pinky_01_r'); fn = f.normalized(); a = (a - fn * a.dot(fn)).normalized()
    return h + f * 0.8, a


# the stance at work: the left foot a little ahead, the right back and turned out
WORK = {'l': (0.04, -0.13, 0, 10), 'r': (-0.07, 0.11, 0, 24)}

# ---- forge: two full blows, a light one, then the work is turned and looked at (4 s)
HIT = (-0.17, -0.64, 0.90)
F_HITS = (0.55, 1.40, 2.15)


def forge(t):
    up, up2, ready = (-0.30, 0.04, 1.80), (-0.27, -0.24, 1.42), (-0.26, -0.44, 1.12)
    bounce = (HIT[0], HIT[1] + 0.03, HIT[2] + 0.08)
    tip = tr(t, [(0, ready), (0.33, up, 's'), (0.55, HIT, 'i'), (0.67, bounce, 'o'), (1.17, up, 's'), (1.40, HIT, 'i'), (1.51, bounce, 'o'),
                 (1.95, up2, 's'), (2.15, HIT, 'i'), (2.25, bounce, 'o'), (2.95, ready, 's'), (4.0, ready)])
    # how far it is wound up (the hips a moment ahead of the shoulders, the shoulders ahead of the arm)
    wind = lambda t: tr(t, [(0, 0.15), (0.33, 1, 's'), (0.55, 0, 'i'), (0.75, 0.2, 'o'), (1.17, 1, 's'), (1.40, 0, 'i'), (1.6, 0.2, 'o'),
                            (1.95, 0.55, 's'), (2.15, 0, 'i'), (2.6, 0.15, 'o'), (4.0, 0.15)])
    wh, ws = wind(t + 0.06), wind(t + 0.02)
    p = pulse(t, F_HITS)
    thumb = tr(t, [(0, (0, -0.8, 0.6)), (0.33, (0, 0.55, 1), 's'), (0.55, (0, -1, -0.45), 'i'), (0.75, (0, -0.9, 0.2), 'o'), (1.17, (0, 0.55, 1), 's'),
                   (1.40, (0, -1, -0.45), 'i'), (1.6, (0, -0.9, 0.2), 'o'), (1.95, (0, -0.3, 1), 's'), (2.15, (0, -1, -0.45), 'i'), (2.6, (0, -0.8, 0.6), 'o'), (4.0, (0, -0.8, 0.6))])
    # the left hand holds the work on the anvil; between the rounds it turns it over
    turnw = tr(t, [(0, 0), (2.55, 0), (2.95, 1, 's'), (3.35, 1), (3.7, 0, 's'), (4.0, 0)])
    breath = math.sin(t / 4.0 * math.tau)
    solve(hip=(0.012 * wh, 0.035 * wh - 0.02 - 0.012 * p, -0.055 + 0.03 * wh - 0.028 * p), hipr=(-9 * wh, 4 + 3 * p, 0),
          spine=(-15 * ws + 5 * p, 15 - 9 * ws + 9 * p + 1.2 * breath, -3 * ws), foot=WORK,
          look=(HIT[0] + 0.12 * turnw, HIT[1] - 0.02, HIT[2] + 0.02 + 0.5 * tr(t, [(0, 0), (3.0, 0), (3.4, 0.25), (3.8, 0), (4.0, 0)])),
          hand={'r': {'tip': ('hammer', tip), 'thumb': thumb, 'grip': 62},
                'l': {'pos': (0.09 - 0.03 * turnw, -0.55, 0.955 + 0.012 * p + 0.03 * math.sin(turnw * math.pi)), 'dir': (-0.75, -0.6, -0.25),
                      'thumb': (-0.3 - 0.5 * turnw, -0.2, 1 - 0.9 * turnw), 'grip': 50, 'pole': (0.8, 0.5, -0.4)}})


# ---- chop: two strokes, then he straightens up, the axe at his side, and wipes his brow (6.4 s)
BLOCK = (-0.18, -0.92, 0.61)
C_HITS = (1.05, 3.45)


def chop(t):
    ready, top, low = (-0.02, -0.50, 1.22), (-0.10, 0.30, 2.22), (-0.42, -0.22, 0.10)
    pull = (BLOCK[0], BLOCK[1] + 0.05, BLOCK[2] + 0.07)
    tip = tr(t, [(0, ready), (0.72, top, 's'), (0.84, top), (1.05, BLOCK, 'i'), (1.5, BLOCK), (1.72, pull, 'o'), (2.35, ready, 's'),
                 (3.1, top, 's'), (3.24, top), (3.45, BLOCK, 'i'), (3.9, BLOCK), (4.1, pull, 'o'), (4.85, low, 's'), (5.75, low), (6.4, ready, 's')])
    thumb = tr(t, [(0, (-0.25, -0.5, 0.85)), (0.72, (0, 0.4, 1), 's'), (0.84, (0, 0.45, 1)), (1.05, (0, -1, -0.55), 'i'), (1.5, (0, -1, -0.55)), (1.72, (0, -1, -0.35)),
                   (2.35, (-0.25, -0.5, 0.85), 's'), (3.1, (0, 0.4, 1), 's'), (3.24, (0, 0.45, 1)), (3.45, (0, -1, -0.55), 'i'), (3.9, (0, -1, -0.55)), (4.1, (0, -1, -0.35)),
                   (4.85, (-0.1, -0.35, -1), 's'), (5.75, (-0.1, -0.35, -1)), (6.4, (-0.25, -0.5, 0.85), 's')])
    # 0 upright with the axe before him, -1 arched back under the raised axe, 1 down over the block
    body = lambda t: tr(t, [(0, 0), (0.72, -1, 's'), (0.86, -1), (1.05, 1, 'i'), (1.5, 0.92), (2.35, 0, 's'), (3.1, -1, 's'), (3.26, -1), (3.45, 1, 'i'), (3.9, 0.92),
                            (4.85, -0.15, 's'), (5.75, -0.1), (6.4, 0, 's')])
    b, bh = body(t), body(t + 0.05)
    dn, upw = max(0.0, b), max(0.0, -b)
    dnh = max(0.0, bh)
    p = pulse(t, C_HITS, 0.16)
    free = tr(t, [(0, 0), (4.55, 0), (4.95, 1, 's'), (5.7, 1), (6.2, 0, 's'), (6.4, 0)])    # the left hand off the helve
    wipe = tr(t, [(0, 0), (5.0, 0), (5.25, 0.2, 's'), (5.6, 1, 's'), (5.75, 1), (6.4, 1)])   # across the brow, from its right to its left
    rest_t = tr(t, [(0, 0), (4.3, 0), (4.9, 1, 's'), (5.75, 1), (6.3, 0, 's'), (6.4, 0)])

    def left():
        g, ax = helve()
        on = g - ax * 0.25
        brow = Vector((-0.10 + 0.17 * wipe, -0.17, 1.66 - 0.05 * rest_t))
        pos = on.lerp(brow, free)
        return {'pos': pos, 'thumb': tuple(Vector(ax).lerp(Vector((-0.3, 0.2, 1)), free)), 'dir': None if free < 0.5 else (-0.9, -0.1, 0.35),
                'grip': 62 - 40 * free, 'pole': tuple(Vector((0.7, 0.45 - 0.5 * free, -0.55)).lerp(Vector((0.75, -0.65, 0.1)), upw))}

    solve(hip=(0.015 * rest_t, 0.10 * dnh - 0.03 * upw + 0.01 * p, -0.04 - 0.17 * dnh + 0.025 * upw - 0.02 * p + 0.01 * rest_t), hipr=(4 * rest_t, 24 * dnh - 4 * upw, -2 * rest_t),
          spine=(3 * rest_t, 6 + 30 * dn - 16 * upw + 3 * p, 0), foot={'l': (0.07, -0.10, 0, 12), 'r': (-0.08, 0.10, 0, 20)},
          look=tuple(Vector((BLOCK[0], BLOCK[1], BLOCK[2])).lerp(Vector((0.3, -3.0, 1.45)), rest_t)),
          head=(0, -8 * wipe * free, 0),
          hand={'r': {'tip': ('axe', tip), 'thumb': thumb, 'grip': 62, 'pole': tuple(Vector((-0.6, 0.5, -0.6)).lerp(Vector((-0.75, -0.65, 0.1)), upw))}}, after=left)


# ---- cook: three rounds in the pot, then the ladle is lifted, looked at and smelled, and goes back (6 s)
POT = (-0.19, -0.66, 0.56)


def cook(t):
    lift = tr(t, [(0, 0), (3.6, 0), (4.3, 1, 's'), (5.1, 1), (5.75, 0, 's'), (6.0, 0)])
    a = min(t, 3.6) / 1.2 * math.tau
    stir = Vector((POT[0] + 0.07 * math.cos(a), POT[1] + 0.07 * math.sin(a), POT[2]))
    held = Vector((-0.14, -0.50, 1.00))
    bowl = stir.lerp(held, lift) + Vector((0, 0, 0.10 * math.sin(lift * math.pi)))
    sw = 1 - lift
    sniff = tr(t, [(0, 0), (4.35, 0), (4.6, 1, 's'), (4.9, 1), (5.2, 0, 's'), (6.0, 0)])
    solve(hip=(0.016 * math.cos(a - 0.5) * sw, -0.012 * math.sin(a - 0.5) * sw - 0.02 * sniff, -0.035 - 0.01 * sniff), hipr=(3 * math.cos(a - 0.5) * sw, 3 + 3 * sniff, 0),
          spine=(4 * math.cos(a - 0.3) * sw, 7 + 3 * math.sin(a) * sw + 9 * sniff, 2.5 * math.cos(a - 0.3) * sw), foot={'l': (0.03, -0.05, 0, 10), 'r': (-0.05, 0.05, 0, 18)},
          look=tuple(Vector(POT).lerp(held, lift)),
          hand={'r': {'tip': ('ladle', tuple(bowl)), 'thumb': (-0.12 * math.cos(a) * sw + 0.05, 0.42 - 0.12 * math.sin(a) * sw - 0.12 * lift, 0.9), 'grip': 58, 'pole': (-0.55, 0.6, -0.6)},
                'l': {'pos': (0.21, 0.0, 1.03 - 0.03), 'dir': (-0.2, -0.75, -0.6), 'thumb': (0.3, -0.9, 0.3), 'grip': 30, 'pole': (0.9, 0.55, 0.0)}})


# ---- eat: a bite off the loaf, torn off, chewed while the eyes go over the land and the weight changes legs (6 s)
MOUTH = (0.0, -0.125, 1.565)


def eat(t):
    low = (-0.20, -0.30, 1.10)
    away = (-0.07, -0.24, 1.47)
    tip = tr(t, [(0, low), (0.45, low), (1.0, MOUTH, 's'), (1.35, MOUTH), (1.52, away, 'o'), (2.25, low, 's'), (6.0, low)])
    bite = tr(t, [(0, 0), (0.7, 0), (1.0, 1, 's'), (1.35, 1), (1.5, -0.6, 'o'), (1.9, 0, 's'), (6.0, 0)])
    chew = tr(t, [(0, 0), (1.5, 0), (1.8, 1), (4.6, 1), (5.0, 0), (6.0, 0)]) * math.sin((t - 1.5) * 2.3 * math.tau)
    gaze = tr(t, [(0, 0), (2.3, 0), (3.0, 24, 's'), (3.7, 24), (4.5, -16, 's'), (5.2, -16), (5.9, 0, 's'), (6.0, 0)])
    lean = tr(t, [(0, 0), (2.2, 0), (3.0, 1, 's'), (4.3, 1), (5.2, -0.5, 's'), (6.0, 0, 's')])     # the weight onto its left leg, then the right
    br = math.sin(t / 3.0 * math.tau)
    solve(hip=(0.04 * lean, -0.008 * bite, -0.03 - 0.008 * abs(lean)), hipr=(2 * lean, 1 + 2 * max(0, bite), -3.5 * lean),
          spine=(gaze * 0.2, 2 + 5 * max(0, bite) + 0.8 * br, 3.0 * lean), head=(gaze * 0.8, 7 * bite + 2.2 * chew, 0),
          foot={'l': (0.03, -0.02, 0, 10), 'r': (-0.03, 0.03, 0, 14)},
          hand={'r': {'tip': ('bread', tip), 'thumb': tr(t, [(0, (0.25, -0.3, 1)), (0.45, (0.25, -0.3, 1)), (1.0, (0.45, 0.75, 0.6), 's'), (1.35, (0.45, 0.75, 0.6)), (2.25, (0.25, -0.3, 1), 's'), (6.0, (0.25, -0.3, 1))]),
                      'grip': 46, 'pole': (-0.75, 0.3, -0.55)},
                'l': {'pos': (0.165, -0.085, 1.0), 'dir': (-0.55, -0.35, -0.75), 'thumb': (-0.3, -0.9, 0.2), 'grip': 38, 'pole': (0.9, 0.5, -0.1)}})


# ---- give: the basket held out with the body behind it, a nod, a little lift to say "take", and back (4 s)
def give(t):
    out = lambda t: tr(t, [(0, 0), (0.3, 0), (1.1, 1, 's'), (2.7, 1), (3.5, 0, 's'), (4.0, 0)])
    o, oh = out(t), out(t + 0.08)
    offer = tr(t, [(0, 0), (1.5, 0), (1.75, 1, 's'), (2.1, 0, 's'), (4.0, 0)])
    near, far = Vector((-0.25, -0.10, 0.93)), Vector((-0.13, -0.53, 1.10))
    pos = near.lerp(far, o) + Vector((0, 0, 0.05 * math.sin(o * math.pi) + 0.035 * offer))
    solve(hip=(-0.01 * oh, -0.05 * oh, -0.03 - 0.02 * oh), hipr=(5 * oh, 5 * oh, 0), spine=(7 * o, 2 + 9 * o, -2 * o),
          look=(0.05, -1.3, 1.25 + 0.2 * (1 - o)), head=(0, 6 * offer, 0), foot={'l': (0.02, 0.02, 0, 10), 'r': (-0.04, -0.12, 0, 6)},
          hand={'r': {'pos': tuple(pos), 'thumb': (1, 0, 0.1), 'grip': 60, 'pole': (-0.7, 0.5, -0.5)},
                'l': {'pos': (0.20 + 0.02 * o, 0.02 + 0.06 * o, 0.93), 'dir': (0, -0.2, -1), 'thumb': (0, -1, 0), 'grip': 18}})


for name, secs, fn in (('forge', 4.0, forge), ('chop', 6.4, chop), ('cook', 6.0, cook), ('eat', 6.0, eat), ('give', 4.0, give)):
    film(name, secs, fn)
for nm, fn, t, kind in (('forge blow', forge, 0.55, 'hammer'), ('chop down', chop, 1.05, 'axe'), ('cook', cook, 0.0, 'ladle'), ('eat bite', eat, 1.2, 'bread')):
    fn(t); print(nm, kind, 'head', [round(x, 2) for x in tool_tip(kind)], 'hand', [round(x, 2) for x in head_of('hand_r')], 'ankles', [round(x, 2) for x in head_of('foot_l')], [round(x, 2) for x in head_of('foot_r')])
clip('carry', 30, [(0, dict(grip={'r': 60}, thumb=(1, 0, 0), arms={'r': ((-0.10, 0.08, -0.99), (-0.05, -0.92, -0.38))}))])


# ---------------------------------------------------------------- the bed
# Lying on the back: the clip's place is the middle of the bed, it faces from the bed's head to its foot, the clip's
# ground is what it lies on. up: 0 lying .. 1 sitting up with the legs along the bed.
def lying(up=0.0, breath=0.0):
    rest()
    turn('pelvis', Quaternion(X, deg(-90 + 76 * up)))
    P['pelvis'].matrix = Matrix.Translation(Vector((0, 0.06 - 0.10 * up, 0.115)) - head_of('pelvis')) @ P['pelvis'].matrix
    bpy.context.view_layer.update()
    crunch = 34 * math.sin(up * math.pi) ** 0.8 + 10 * up
    for n in ('spine_01', 'spine_02', 'spine_03'):
        turn(n, Quaternion(X, deg(crunch / 3)))
    turn('spine_02', Quaternion(X, deg(breath)))
    for s, sg in (('l', 1.0), ('r', -1.0)):
        bent = 0.12 if s == 'l' else 0.0                        # one knee a little up and out: nobody lies like a board
        two_bone(f'thigh_{s}', f'calf_{s}', f'foot_{s}', (sg * (0.13 + 0.05 * bent / 0.12), -0.77 + bent, 0.14), (sg * (0.25 + 2 * bent), 0, 1))
    lie = {'l': Vector((0.27, 0.03, 0.105)), 'r': Vector((-0.06, 0.25, 0.275 + 0.004 * breath))}     # the left beside it, the right on the belly
    prop = {'l': Vector((0.30, 0.10, 0.03)), 'r': Vector((-0.30, 0.10, 0.03))}                       # sitting: both on the bed beside the hips
    for s, sg in (('l', 1.0), ('r', -1.0)):
        two_bone(f'upperarm_{s}', f'lowerarm_{s}', f'hand_{s}', lie[s].lerp(prop[s], ease(up)), (sg, 0.4 - 0.6 * up, 0.25))
        d = Vector((0.9, 0.3, -0.1) if s == 'r' else (0.0, -1, -0.12)).lerp(Vector((sg * 0.2, -1, -0.1)), ease(up))
        aim(f'hand_{s}', f'middle_01_{s}', d)
        roll_to(s, Vector((0.2, 1, 0.3) if s == 'r' else (-0.6, 0, 0.8)).lerp(Vector((-sg, 0, 0.25)), ease(up)))
        for f in ('index', 'middle', 'ring', 'pinky'):
            for k in (1, 2, 3):
                n = f'{f}_0{k}_{s}'
                P[n].rotation_quaternion = P[n].rotation_quaternion @ Quaternion(CURL[n], deg(16) * sg)
    turn('neck_01', Quaternion(X, deg(13 - breath + 16 * math.sin(up * math.pi))))
    turn('Head', Quaternion(Y, deg(-12 * (1 - up))))            # the face a little to one side on the pillow
    bpy.context.view_layer.update()


film('sleep', 4.0, lambda t: lying(0, 1.1 - 1.1 * math.cos(t / 4.0 * math.tau)))
# one who lies down: sits on the bed, lets itself back, the head last; one who gets up: the head first
film('lie_down', 2.4, lambda t: lying(tr(t, [(0, 1), (0.35, 1), (1.9, 0, 's'), (2.4, 0)]), 0), loop=False)
film('get_up', 2.0, lambda t: lying(tr(t, [(0, 0), (0.25, 0), (1.7, 1, 's'), (2.0, 1)]), 0), loop=False)
lying(0); print('sleep', {n: [round(x, 2) for x in head_of(n)] for n in ('pelvis', 'Head', 'hand_r', 'hand_l', 'foot_r', 'foot_l')})
lying(1); print('sat up', {n: [round(x, 2) for x in head_of(n)] for n in ('pelvis', 'Head', 'hand_r', 'hand_l', 'foot_r', 'foot_l')})


# ---------------------------------------------------------------- water and wood
# ---- draw: the well's crank. Its handle lies across the body and goes round in the plane ahead: over the top
# towards the body, down, away, up. Two turns, never at one speed (slower where the full bucket is heaviest), then a
# breath with the handle held low and a look over to the rope.
CRANK = (-0.44, 1.22, 0.18)     # the axle ahead (y) and up (z), the handle's way out from it
DRAW_S, DRAW_TURN = 5.0, 4.2


def crank(t):
    """the handle's angle at t (0: on top; it comes towards the body first); figure.js has the same"""
    w, a = min(max(t, 0.0) / DRAW_TURN, 1.0), 0.12
    v = 1 / (1 - a)
    b = v * w * w / (2 * a) if w < a else 1 - v * (1 - w) ** 2 / (2 * a) if w > 1 - a else v * (w - a / 2)
    return math.pi + math.tau * (2 * b - 0.05 * math.sin(math.tau * 2 * b))


def draw(t):
    ph, lag = crank(t), crank(t - 0.12)
    s, c = math.sin(lag), math.cos(lag)
    H = Vector((0, CRANK[0] + CRANK[2] * math.sin(ph), CRANK[1] + CRANK[2] * math.cos(ph)))
    ease_off = tr(t, [(0, 0), (4.15, 0), (4.5, 1, 's'), (4.75, 1), (5.0, 0, 's')])
    d = Vector((0, -0.9, -0.5 - 0.2 * math.sin(ph))).normalized()        # the fingers over the bar
    hand = {}
    for sd, sg in (('l', 1.0), ('r', -1.0)):
        hand[sd] = {'pos': tuple(H + Vector((sg * 0.05, 0, 0)) - d * 0.07), 'dir': tuple(d), 'thumb': (-sg, 0, 0), 'grip': 72, 'pole': (sg * 0.8, 0.45, -0.55)}
    at_bar = Vector((0, H.y, H.z - 0.12))
    solve(hip=(0.012 * c, -0.03 + 0.05 * s + 0.015 * ease_off, -0.045 + 0.03 * c + 0.012 * ease_off), hipr=(2.5 * c, 4 - 3 * s - 2 * c, 0),
          spine=(3 * c, 11 - 10 * s - 7 * c - 5 * ease_off, 1.5 * s), foot={'l': (0.03, -0.14, 0, 8), 'r': (-0.06, 0.12, 0, 22)},
          look=tuple(at_bar.lerp(Vector((1.0, -0.5, 0.75)), ease_off)), hand=hand)


# ---- the bucket: its bail in the right fist. down: 0 upright .. 1 the bucket stands on the ground beside the right
# foot; held: 1 its weight hangs on the arm (the body leans a little away from it), 0 the hand is empty
B_UP, B_DOWN = Vector((-0.27, -0.02, 0.86)), Vector((-0.31, -0.17, 0.39))


def bucket(down=0.0, held=1.0, grip=70):
    g = B_UP.lerp(B_DOWN, down) + Vector((0, -0.07 * math.sin(down * math.pi), 0))
    l_hang, l_thigh = Vector((0.31, 0.0, 0.90)), Vector((0.19, -0.19, 0.63))
    solve(hip=(-0.04 * down + 0.012 * held * (1 - down), 0.10 * down, -0.03 - 0.30 * down), hipr=(-4 * down, 18 * down, -3 * down),
          spine=(-9 * down, 30 * down, -10 * down + 3.5 * held * (1 - down)), foot={'l': (0.04, -0.06, 0, 10), 'r': (-0.05, 0.05, 0, 16)},
          look=tuple(Vector((-0.1, -1.2, 1.35)).lerp(B_DOWN, ease(down * 1.6))),
          hand={'r': {'pos': tuple(g + Vector((0, 0.01, 0.07))), 'dir': (0, -0.15, -1), 'thumb': (0, -1, 0), 'grip': grip, 'pole': (-0.8, 0.6, -0.2)},
                'l': {'pos': tuple(l_hang.lerp(l_thigh, ease(down))), 'dir': (-0.1 * down, -0.25 - 0.5 * down, -1), 'thumb': (-0.5 * down, -1, 0), 'grip': 16 + 14 * down, 'pole': (0.8, 0.6, -0.3)}})


def put_bucket(t):
    bucket(tr(t, [(0, 0), (0.25, 0), (1.15, 1, 's'), (1.5, 1), (2.25, 0, 's'), (2.4, 0)]), tr(t, [(0, 1), (1.15, 1), (1.3, 0), (2.4, 0)]),
           tr(t, [(0, 70), (1.2, 70), (1.42, 14, 'o'), (2.4, 16)]))


def lift_bucket(t):
    bucket(tr(t, [(0, 0), (0.2, 0), (1.0, 1, 's'), (1.35, 1), (2.3, 0, 's'), (2.5, 0)]), tr(t, [(0, 0), (1.25, 0), (1.5, 1), (2.5, 1)]),
           tr(t, [(0, 16), (0.95, 14), (1.2, 70, 'i'), (2.5, 70)]))


# ---- the armful of logs: across both forearms before the belly, the fingers round the outermost log. down: 0
# upright .. 1 a deep squat with the arms just above the ground; held: 1 the arms carry, 0 they hang; dust: the
# hands knocked against each other
def wood(down=0.0, held=1.0, dust=0.0, clap=0.0):
    hand = {}
    for sd, sg in (('l', 1.0), ('r', -1.0)):
        cradle = Vector((sg * 0.15, -0.31, 1.065)).lerp(Vector((sg * 0.15, -0.50, 0.22)), down)
        hang = Vector((sg * 0.30, 0.0, 0.90)).lerp(Vector((sg * 0.33, -0.33, 0.36)), down)
        pos = hang.lerp(cradle, ease(held)).lerp(Vector((sg * 0.05, -0.29, 1.03 + sg * 0.03 * clap)), ease(dust))
        way = Vector((0, -0.25, -1)).lerp(Vector((0, -1, 0.25)), ease(held)).lerp(Vector((-sg * 0.45, -0.8, 0.35)), ease(dust))
        thumb = Vector((0, -1, 0)).lerp(Vector((sg, 0, 0)), ease(held)).lerp(Vector((0, 0, 1)), ease(dust))
        hand[sd] = {'pos': tuple(pos), 'dir': tuple(way), 'thumb': tuple(thumb), 'grip': 16 + 30 * held, 'pole': (sg * 0.7, 0.55, -0.45)}
    solve(hip=(0, 0.12 * down + 0.015 * held * (1 - down), -0.03 - 0.50 * down), hipr=(0, 22 * down - 2 * held * (1 - down), 0),
          spine=(0, 40 * down - 3 * held * (1 - down), 0), foot={'l': (0.06, -0.04, 0, 16), 'r': (-0.06, 0.04, 0, 16)},
          look=tuple(Vector((0, -1.3, 1.4)).lerp(Vector((0, -0.6, 0.15)), ease(max(down * 1.5, 0.7 * dust)))), hand=hand)


def put_wood(t):
    wood(tr(t, [(0, 0), (0.3, 0), (1.35, 1, 's'), (1.75, 1), (2.6, 0, 's'), (3.6, 0)]), tr(t, [(0, 1), (1.4, 1), (1.75, 0, 's'), (3.6, 0)]),
         tr(t, [(0, 0), (2.45, 0), (2.8, 1, 's'), (3.2, 1), (3.6, 0, 's')]), math.sin((t - 2.8) * math.tau * 2.5) if 2.8 < t < 3.2 else 0)


def lift_wood(t):
    wood(tr(t, [(0, 0), (0.25, 0), (1.2, 1, 's'), (1.65, 1), (2.9, 0, 's'), (3.2, 0)]), tr(t, [(0, 0), (0.9, 0), (1.4, 1, 's'), (3.2, 1)]))


film('draw', DRAW_S, draw)
for name, secs, fn in (('put_bucket', 2.4, put_bucket), ('lift_bucket', 2.5, lift_bucket), ('put_wood', 3.6, put_wood), ('lift_wood', 3.2, lift_wood)):
    film(name, secs, fn, loop=False)
film('carry_low', 0.2, lambda t: bucket(0, 1))
film('carry_wood', 0.2, lambda t: wood(0, 1))
for nm, fn in (('draw top', lambda: draw(0.9)), ('draw far', lambda: draw(1.9)), ('bucket down', lambda: bucket(1, 1)), ('wood down', lambda: wood(1, 1)), ('wood up', lambda: wood(0, 1))):
    fn(); print(nm, {n: [round(x, 2) for x in head_of(n)] for n in ('pelvis', 'hand_r', 'hand_l', 'upperarm_r', 'foot_r', 'Head')}, 'grip', [round(x, 2) for x in helve()[0]])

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
