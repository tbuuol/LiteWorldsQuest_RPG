// The showcase right outside Blockshire's north gate: the models built wholly from code (bench/human, bench/woman,
// bench/boar), standing on the road facing the gate, each going through its clips on the spot. Only to look at:
// no one speaks to them, they hit no one and the house knows nothing of them.
//
// The man (round 6 of the bench) has no clips of his own: he is on the game's skeleton and plays the game's clips
// (kit.js), fitted to his hips like every person's. He takes some seconds to build on the first visit; after that
// the browser keeps what was built (bench/human/cache.js) and he stands there at once.
// The woman (round 7) is his counterpart: the same skeleton and clips, her own form, a folder and a stored copy of her own.
// Both are built only after the world stands, each with its near model and its far one (beyond FAR metres);
// nothing moves farther than AWAKE from the eye.

import * as THREE from 'three';
import { kitClips } from './kit.js';

const FAR = 28, AWAKE = 140;
// the game's jump clip jumps on the spot: the height is the player's throw (player.js: JUMP 5 m/s up, GRAVITY 14);
// a figure that plays the game's clips (fac.airJump) is thrown the same way while it jumps, and lands after AIR seconds
const JUMP_V = 5.0, GRAVITY = 14, AIR = 2 * JUMP_V / GRAVITY;
const MAN = [13.2, -24.5], WOMAN = [11.4, -24.5], BOAR = [16.8, -25.6];   // on the road, a few steps out of the gate (x 10..15.5, z -20)

const MAN_LOOK = { hair: 'short', beard: 'short', shape: { muscle: 0.5 }, ready: true };
const WOMAN_LOOK = { hair: 'long', ready: true };

/** one figure standing at a spot (facing the gate, +z), playing its clips in turn and again */
function stander(scene, ground, fac, at, program) {
  const one = fac.make(), obj = new THREE.Group();
  obj.add(one.near, one.far); one.far.visible = false;
  for (const o of [one.near, one.far]) o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
  const floor = ground.height(at[0], at[1]);
  obj.position.set(at[0], floor, at[1]);
  scene.add(obj);
  const mixers = [new THREE.AnimationMixer(one.mixerRoot || one.near), new THREE.AnimationMixer(one.far)];
  let step = -1, left = 0, clip = null, useFar = false, wasFar = false;
  const play = name => {
    for (const mx of mixers) {
      const c = fac.clips[name]; if (!c) continue;
      const a = mx.clipAction(c); a.reset();
      if (name === 'idle' || name === 'walk' || name === 'run') a.setLoop(THREE.LoopRepeat, Infinity); else { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      const old = clip && clip !== name && fac.clips[clip] ? mx.existingAction(fac.clips[clip]) : null;
      a.play(); if (old) a.crossFadeFrom(old, 0.3, false);
    }
    clip = name;
  };
  const next = () => { step = (step + 1) % program.length; left = program[step][1]; play(program[step][0]); };
  next();
  return {
    update(dt, eye) {
      const d = Math.hypot(eye.x - at[0], eye.z - at[1]);
      if (d > AWAKE) return;
      left -= dt; if (left <= 0) next();
      if (fac.airJump) {   // in the air while the jump plays: the player's arc from the ground and back
        const t = clip === 'jump' ? program[step][1] - left : 0;
        obj.position.y = floor + Math.max(0, JUMP_V * t - 0.5 * GRAVITY * t * t);
      }
      const far = d > FAR;
      if (far !== useFar) { useFar = far; one.near.visible = !far; one.far.visible = far; }
      mixers[useFar ? 1 : 0].update(dt);
      if (useFar !== wasFar) { wasFar = useFar; const [a, b] = useFar ? [mixers[1], mixers[0]] : [mixers[0], mixers[1]]; a.setTime(b.time); }   // the one now seen takes up the moment of the other
    },
  };
}

/** a person of the bench (bench/human, bench/woman) with the game's clips, fitted to the hips */
async function withKitClips(b, content, look) {
  const probe = b.make(), pel = probe.near.getObjectByName('pelvis');
  const all = await kitClips(content, pel.position.clone()), clips = {};
  for (const c of all) clips[c.name] = c;
  if (b.prepare) await b.prepare(look);   // (its hair, and what it wears, by the workers: not here)
  return { make: () => b.make(look), clips, airJump: true };
}

export function createShowcase(scene, ground, content) {
  const live = [];
  let started = false;
  async function start() {
    try {
      const [H, B] = await Promise.all([import('./bench/human/model.js'), import('./bench/boar/model.js')]);
      const [hf, bf] = [await withKitClips(await H.build(), content, MAN_LOOK), await B.build()];
      live.push(stander(scene, ground, hf, MAN, [['idle', 6], ['walk', 5], ['idle', 3], ['run', 4], ['idle', 3], ['jump', AIR]]));
      live.push(stander(scene, ground, bf, BOAR, [['idle', 6], ['walk', 5], ['run', 4], ['idle', 3], ['attack', 2], ['idle', 2], ['hit', 1.5], ['idle', 3], ['die', 4]]));
    } catch (e) { console.warn('showcase', e); }
    try {   // the woman after the others: her build is the longest, and nothing of theirs waits for it
      const W = await import('./bench/woman/model.js');
      const wf = await withKitClips(await W.build(), content, WOMAN_LOOK);
      live.push(stander(scene, ground, wf, WOMAN, [['idle', 5], ['walk', 5], ['idle', 3], ['run', 4], ['idle', 4], ['jump', AIR]]));
    } catch (e) { console.warn('showcase woman', e); }
  }
  return {
    update(dt, eye) {
      if (!started) { if (Math.hypot(eye.x - 15, eye.z + 25) < 400) { started = true; setTimeout(start, 1500); } return; }
      for (const w of live) w.update(dt, eye);
    },
  };
}
