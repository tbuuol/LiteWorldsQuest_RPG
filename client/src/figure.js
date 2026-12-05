// People in the world: who they are (a look), put together from the people kit (kit.js), and moving
// like people move.
//
// The body turns toward where it goes, not where its owner looks (walking sideways or backwards: the legs turn,
// backwards the walk runs in reverse); the clip follows the speed (walk, jog, sprint) and plays as fast as the
// feet must go over the ground, so they do not slide; in the air it jumps.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { buildPerson, kitCatalogue, diceLook, lookForNpc, checkLook } from './kit.js';

/** speed (m/s) at which each clip's feet keep pace with the ground */
const NATURAL = { walk: 1.45, run: 3.1, sprint: 5.6, side_walk: 0.75, side_run: 1.67, back_walk: 0.79, back_run: 2.05 };
const TOOL_IN = 0.03;   // the helve's middle from the knuckles' line into the palm (metres, along the palm's normal)
const UP = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _tw = new THREE.Quaternion();

/**
 * The look of whoever the house names (kit.js): a player by the look it chose (m.look),
 * else a first one rolled from its id; a villager as its place describes it, else rolled from its seed.
 */
export async function recipeFor(base, m, npc = null) {
  const cat = await kitCatalogue(base);
  if (npc) return lookForNpc(cat, npc);
  return (m.look && checkLook(cat, m.look)) || diceLook(cat, m.id);
}

/** a person ready for createBody(), or null if it could not be made */
export async function personFor(base, m, npc = null) {
  try {
    return await buildPerson(base, await recipeFor(base, m, npc));
  } catch (e) {
    console.warn('person', m.id, e);
    return null;
  }
}

// work a villager does where it stays (state.act, from the house): its clip (tools/bake/work.py), the tool in its hand
// (also: 6 asleep, 7 eating a loaf, 8 holding the basket out, 9 on its way with the basket over its arm)
const WORK = { 3: ['chop', 'axe'], 4: ['forge', 'hammer'], 5: ['cook', 'ladle'], 6: ['sleep', null], 7: ['eat', 'bread'], 8: ['give', 'basket'], 9: [null, 'basket'] };
const HANGS = { basket: true };   // hangs from the fist by its handle: upright however the hand is turned
const CARRY_BONE = /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)(_\d+)?_r$/;
const TILT = { axe: 30, hammer: 30, ladle: -25 };   // how far the helve lies aslant in the fist, its head toward the fingers (degrees; tools/bake/work.py counts on it)
const TOOL_MAT = {};
/** a tool, made here: its grip at the origin, standing along +y out of the fist's thumb side (the ladle hangs down) */
function makeTool(kind) {
  const wood = TOOL_MAT.wood ||= new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.85 });
  const iron = TOOL_MAT.iron ||= new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.45, metalness: 0.7 });
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  if (kind === 'axe') {
    add(new THREE.CylinderGeometry(0.017, 0.02, 0.8, 8), wood, 0, 0.2, 0);
    // the head: the eye round the helve, the cheeks drawn out to a broad thin bit
    add(new THREE.BoxGeometry(0.06, 0.07, 0.045), iron, 0, 0.55, 0);
    const bit = new THREE.Shape([[0.02, -0.03], [0.1, -0.075], [0.135, -0.085], [0.135, 0.085], [0.1, 0.06], [0.02, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)));
    const cheeks = add(new THREE.ExtrudeGeometry(bit, { depth: 0.022, bevelEnabled: false }), iron, 0, 0.55, -0.011);
  } else if (kind === 'hammer') {
    add(new THREE.CylinderGeometry(0.014, 0.016, 0.34, 8), wood, 0, 0.09, 0);
    add(new THREE.BoxGeometry(0.13, 0.055, 0.055), iron, 0, 0.26, 0);
  } else if (kind === 'bread') {
    const crust = TOOL_MAT.crust ||= new THREE.MeshStandardMaterial({ color: 0xa8713a, roughness: 0.9 });
    add(new THREE.SphereGeometry(0.06, 10, 7), crust, 0, 0.035, 0).scale.set(0.8, 1.25, 0.75);
  } else if (kind === 'basket') {
    // the handle's top at the origin (there the fist holds it), the handle across x, the basket hanging under it
    const wicker = TOOL_MAT.wicker ||= new THREE.MeshStandardMaterial({ color: 0x9a7a45, roughness: 0.95, side: THREE.DoubleSide });
    const crust = TOOL_MAT.crust ||= new THREE.MeshStandardMaterial({ color: 0xa8713a, roughness: 0.9 });
    const cloth = TOOL_MAT.cloth ||= new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 1 });
    add(new THREE.TorusGeometry(0.15, 0.011, 6, 16, Math.PI), wicker, 0, -0.15, 0);
    add(new THREE.CylinderGeometry(0.16, 0.12, 0.15, 14, 1, true), wicker, 0, -0.225, 0);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.012, 14), wicker, 0, -0.3, 0);
    add(new THREE.TorusGeometry(0.16, 0.012, 6, 18), wicker, 0, -0.15, 0).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.145, 0.135, 0.02, 14), cloth, 0, -0.19, 0);
    for (const [x, z, r] of [[-0.05, 0.03, 0.4], [0.06, -0.03, -0.9], [0.0, 0.07, 1.6]]) {
      const loaf = add(new THREE.SphereGeometry(0.05, 8, 6), crust, x, -0.165, z);
      loaf.scale.set(1.3, 0.7, 0.8); loaf.rotation.y = r;
    }
  } else {
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.64, 6), wood, 0, -0.28, 0);
    const bowl = add(new THREE.SphereGeometry(0.045, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), iron, 0.03, -0.6, 0);
    bowl.material = TOOL_MAT.bowl ||= Object.assign(iron.clone(), { side: THREE.DoubleSide });
  }
  return g;
}

/** wrap an angle to -PI..PI */
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * A figure in the scene: obj (a Group placed and turned by its owner via place()), moved by update().
 * yawBase: the yaw at which the figure faces its owner's "forward" (players look along -Z: PI; villagers 0).
 * own: the person is already its own (personFor), not to be copied; fp: play the first-person clips (the own body).
 */
export function createBody(gltf, { yawBase = 0, own = false, fp = false, faceLook = false } = {}) {
  const obj = new THREE.Group();
  const body = own ? gltf.scene : cloneSkinned(gltf.scene);   // a person from personFor() is already its own
  obj.add(body);
  const mixer = new THREE.AnimationMixer(body);
  const acts = {};
  for (const clip of gltf.animations) acts[clip.name] = mixer.clipAction(clip);
  mixer.setTime(Math.random() * 3);
  let cur = null, bodyYaw = null, twist = 0, turned = false;
  let prevAct = null, shot = null, clock = 0;   // shot: a clip played once (lying down, getting up) until `end` on the clock
  const hipsAsPlayed = new THREE.Quaternion(), spineAsPlayed = new THREE.Quaternion();
  const last = new THREE.Vector3(), vel = new THREE.Vector3();
  let have = false;
  const v = new THREE.Vector3();   // the measured velocity, smoothed (positions come in steps)
  const bones = {};
  body.traverse(o => { if (o.isBone) bones[o.name] = o; });

  // the tool it works with: in the right fist, along the line from the little finger's root to the forefinger's
  let tool = null, toolKind = null;
  function hold(kind) {
    if (kind === toolKind) return;
    if (tool) tool.removeFromParent();
    tool = null; toolKind = kind;
    const hand = bones.hand_r, mid = bones.middle_01_r, idx = bones.index_01_r, pinky = bones.pinky_01_r;
    if (!kind || !hand || !mid || !idx || !pinky) return;
    const F = mid.position.clone().normalize();
    const A = idx.position.clone().sub(pinky.position); A.addScaledVector(F, -A.dot(F)).normalize();
    const N = new THREE.Vector3().crossVectors(F, A);
    tool = makeTool(kind);
    const t = THREE.MathUtils.degToRad(TILT[kind] || 0);
    const Y = A.clone().multiplyScalar(Math.cos(t)).addScaledVector(F, Math.sin(t)), X = F.clone().multiplyScalar(Math.cos(t)).addScaledVector(A, -Math.sin(t));
    tool.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, N));
    tool.position.copy(mid.position).multiplyScalar(0.8).addScaledVector(N, TOOL_IN);
    const s = new THREE.Vector3(); hand.getWorldScale(s); tool.scale.setScalar(1 / (s.x || 1));
    hand.add(tool);
  }

  // the arm of one who carries: the 'carry' pose's right arm, laid over whatever clip plays
  let carryPose = null;
  function carry() {
    if (!carryPose) {
      carryPose = [];
      for (const t of acts.carry ? acts.carry.getClip().tracks : []) {
        const [name, what] = t.name.split('.');
        if (what === 'quaternion' && CARRY_BONE.test(name) && bones[name]) carryPose.push([bones[name], new THREE.Quaternion().fromArray(t.values)]);
      }
    }
    for (const [b, q] of carryPose) b.quaternion.copy(q);
  }

  function play(name, scale, once = false) {
    if (fp && acts['fp_' + name]) name = 'fp_' + name;   // the own body: its first-person variant
    const a = acts[name] || acts.idle;
    if (!a) return;
    if (name !== cur) {
      a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = once;
      a.reset().play();
      if (cur && acts[cur]) acts[cur].crossFadeTo(a, 0.22, false);
      cur = name;
    }
    a.timeScale = scale;
  }

  return {
    obj, body, mixer, bones,
    /**
     * pos: where it stands; look: its owner's yaw (as sent); state: {mode: 0 stand / 1 walk / 2 run, air, talk, act};
     * speed and direction are measured from the positions it is given.
     * faceLook (players): the chest faces where it looks, always; going sideways it does the cross step (slow or
     * fast) to that side (tools/bake/strafe.py); at a slant it walks ahead with the lower body turned into the way;
     * backwards it walks or runs backwards (clips of their own). Else (villagers): the body turns into the way it goes.
     */
    update(pos, look, state, dt) {
      if (have && dt > 0) vel.set((pos.x - last.x) / dt, 0, (pos.z - last.z) / dt);
      v.lerp(vel, Math.min(1, dt * 8));
      last.copy(pos); have = true;
      obj.position.copy(pos);
      const speed = Math.hypot(v.x, v.z);
      const face = look + yawBase;
      // what it does while it stays where it is (state.act, a villager's, from the house): 1 on guard (the fighter's
      // 'idle': ready for a fight), 2 sitting; else it just stands
      let want = face, scale = 1, lower = 0;
      let clip = state.act === 2 && acts.sit ? (state.talk && acts.sit_talk ? 'sit_talk' : 'sit')
        : state.talk ? 'talk' : state.act === 1 || !acts.stand ? 'idle' : 'stand';
      const work = WORK[state.act];
      if (work && work[0] && acts[work[0]] && !state.talk) clip = work[0];
      hold(work ? work[1] : null);
      // into the bed and out of it: one who was seen awake lies down (sitting on the bed, then back); one who gets
      // up (act 10, a moment before the house lets it go) sits up
      clock += dt;
      const act = state.act || 0;
      if (prevAct !== null && act !== prevAct) {
        const name = act === 6 ? 'lie_down' : act === 10 && prevAct === 6 ? 'get_up' : null;
        shot = name && acts[name] ? { name, end: act === 10 ? Infinity : clock + acts[name].getClip().duration - 0.1 } : null;
      }
      prevAct = act;
      const once = !!shot && clock < shot.end;
      if (once) clip = shot.name;
      if (state.air) {
        clip = 'jump';
      } else if (speed > 0.35 && state.mode !== 0) {
        const go = Math.atan2(v.x, v.z);                       // the way it moves, as a figure's yaw
        const rel = wrap(go - face);
        const back = Math.abs(rel) > 1.75;                     // more than ~100 degrees off: walking backwards
        // sideways (more than 60 degrees off ahead and behind): the cross step to the side it goes (rel < 0: its right);
        // at a slant it walks ahead (or back), the lower body turned into the way, the chest still where it looks
        const side = faceLook && Math.abs(Math.sin(rel)) > 0.866 && acts.side_walk_r;
        if (faceLook && !side) lower = Math.max(-0.75, Math.min(0.75, back ? wrap(rel - Math.PI) : rel));
        if (!faceLook) want = back ? go + Math.PI : go;
        if (side) {
          clip = (speed < 1.2 ? 'side_walk_' : 'side_run_') + (rel < 0 ? 'r' : 'l');
          scale = Math.min(2.0, Math.max(0.7, speed / NATURAL[clip.slice(0, -2)]));
        } else if (back && faceLook && acts.back_walk) {
          clip = speed < 1.6 ? 'back_walk' : 'back_run';
          scale = Math.min(2.0, Math.max(0.7, speed / NATURAL[clip]));
        } else {
          clip = speed < 2.0 ? 'walk' : speed < 4.8 ? 'run' : 'sprint';
          if (!acts[clip]) clip = clip === 'sprint' ? 'run' : 'walk';
          scale = Math.min(1.6, Math.max(0.7, speed / NATURAL[clip])) * (back ? -1 : 1);
        }
      }
      if (bodyYaw === null) bodyYaw = want;
      bodyYaw += wrap(want - bodyYaw) * Math.min(1, dt * (faceLook ? 25 : 9));
      obj.rotation.y = bodyYaw;
      // the mixer writes a bone only when its clip moved it: what was turned last time goes back first, else the
      // turn would add up frame by frame (a spine that the clip holds still would spin)
      if (turned) { bones.pelvis.quaternion.copy(hipsAsPlayed); bones.spine_01.quaternion.copy(spineAsPlayed); turned = false; }
      play(clip, scale, once && clip === shot.name);
      mixer.update(dt);
      if (state.act === 9) carry();
      if (tool && HANGS[toolKind]) {
        // upright, its handle across the body
        obj.updateMatrixWorld(true);
        tool.parent.getWorldQuaternion(_q);
        tool.quaternion.copy(_q.invert()).multiply(_tw.setFromAxisAngle(UP, bodyYaw));
      }
      twist += (lower - twist) * Math.min(1, dt * 10);
      if (Math.abs(twist) > 0.005 && bones.pelvis && bones.spine_01) {
        hipsAsPlayed.copy(bones.pelvis.quaternion); spineAsPlayed.copy(bones.spine_01.quaternion); turned = true;
        // the hips (and the legs with them) turn about the upright; the spine turns back by as much
        bones.pelvis.parent.getWorldQuaternion(_q);
        bones.pelvis.quaternion.premultiply(_tw.setFromAxisAngle(_ax.copy(UP).applyQuaternion(_q.invert()), twist));
        bones.pelvis.getWorldQuaternion(_q);
        bones.spine_01.quaternion.premultiply(_tw.setFromAxisAngle(_ax.copy(UP).applyQuaternion(_q.invert()), -twist));
      }
    },
  };
}
