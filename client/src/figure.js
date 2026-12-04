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
  const hipsAsPlayed = new THREE.Quaternion(), spineAsPlayed = new THREE.Quaternion();
  const last = new THREE.Vector3(), vel = new THREE.Vector3();
  let have = false;
  const v = new THREE.Vector3();   // the measured velocity, smoothed (positions come in steps)
  const bones = {};
  body.traverse(o => { if (o.isBone) bones[o.name] = o; });

  function play(name, scale) {
    if (fp && acts['fp_' + name]) name = 'fp_' + name;   // the own body: its first-person variant
    const a = acts[name] || acts.idle;
    if (!a) return;
    if (name !== cur) {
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
      play(clip, scale);
      mixer.update(dt);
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
