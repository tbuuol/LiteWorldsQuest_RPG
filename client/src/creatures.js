// The creatures of the wild (boar, wolf, spider ...), as the house sends them: a model per kind
// (content/core/creatures/<model>.glb: a skinned body with the clips idle, walk, run, attack, hit, die; forward +z,
// feet at y 0, its real size at scale 1) and creatures.json beside them ({model: {height, length, clips: {name:
// {dur, impact, speed}}}}). Each creature is its own clone with its own mixer. What a body here can do is what
// remotes.js asks of a person's body (figure.js): update, strike, struck, down. A model that is not there is not
// drawn (its name and its life still are), said once.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const FAR = 60;          // metres: farther than this (or out of view) a creature's mixer rests
const FADE = 0.2;        // seconds from one gait to the next
const PLAYS = [0.5, 2];  // how much slower or faster than made a gait may play to keep pace with the ground
const TURN = 9;          // how quickly the body turns the way it goes (1/s)

export function createCreatures(contentBase, camera) {
  const loader = new GLTFLoader();
  const models = new Map();   // model -> Promise<gltf | null>
  let facts = null;           // creatures.json, once asked for
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), ball = new THREE.Sphere();
  const about = () => (facts ||= fetch(`${contentBase}/core/creatures/creatures.json`).then(r => (r.ok ? r.json() : {})).catch(() => ({})));
  const model = name => {
    if (!models.has(name)) {
      models.set(name, loader.loadAsync(`${contentBase}/core/creatures/${name}.glb`).catch(() => { console.warn('creatures: no model', name); return null; }));
    }
    return models.get(name);
  };

  return {
    /** once a frame, before the bodies are moved: what the camera sees */
    frame() { frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); },
    /** how big a model is ({height, length} in metres at scale 1), as far as it is written; else a guess */
    async size(name) { const f = (await about())[name] || {}; return { height: f.height > 0 ? f.height : 1, length: f.length > 0 ? f.length : 1 }; },
    /**
     * A body for a creature of this model, scaled (m.scale), or null if the model is not there. Like a person's body:
     * { obj, update(pos, yaw, state, dt), strike() -> seconds until the blow lands, struck(), down(on) }.
     */
    async make(name, scale = 1) {
      const [gltf, all] = await Promise.all([model(name), about()]);
      if (!gltf) return null;
      const f = all[name] || {}, told = f.clips || {};
      const obj = new THREE.Group(), body = cloneSkinned(gltf.scene);
      body.scale.multiplyScalar(scale > 0 ? scale : 1);
      obj.add(body);
      // drawn only in view: one sphere about its middle that holds it in every pose
      const round = Math.max(f.height || 1, f.length || 1) * 0.9 + 0.3, mid = (f.height || 1) * 0.5;
      body.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        if (o.isSkinnedMesh) {
          obj.updateMatrixWorld(true);
          const c = new THREE.Vector3(0, mid * (scale || 1), 0); o.worldToLocal(c);
          o.boundingSphere = new THREE.Sphere(c, round * (scale || 1) / (o.matrixWorld.getMaxScaleOnAxis() || 1));
          o.frustumCulled = true;
        }
      });
      const mixer = new THREE.AnimationMixer(body), acts = {};
      for (const clip of gltf.animations) acts[clip.name] = mixer.clipAction(clip);
      for (const n of ['attack', 'hit', 'die']) if (acts[n]) { acts[n].setLoop(THREE.LoopOnce, 1); acts[n].clampWhenFinished = true; }
      mixer.setTime(Math.random() * 2);
      let gait = null, once = null, onceEnd = 0, fallen = false, clock = 0, yawNow = null;
      const last = new THREE.Vector3(); let have = false, speed = 0;
      function go(name) {
        if (!acts[name]) name = acts.idle ? 'idle' : null;
        if (name === gait) return;
        const to = name && acts[name];
        if (to) { to.reset().setEffectiveWeight(1).fadeIn(FADE).play(); }
        if (gait && acts[gait]) acts[gait].fadeOut(FADE);
        gait = name;
      }
      /** lay a clip over the gait once; seconds it lasts (0: there is no such clip) */
      function play(name, hold = false) {
        const a = acts[name]; if (!a) return 0;
        if (once && once !== a) once.fadeOut(0.1);
        a.reset().setEffectiveWeight(1).fadeIn(0.08).play();
        once = a; onceEnd = hold ? Infinity : clock + a.getClip().duration - 0.15;
        return a.getClip().duration;
      }
      go('idle');
      return {
        obj, body, mixer,
        update(pos, yaw, state, dt, span = dt) {
          // how fast it goes over the ground (positions come in steps: smoothed)
          if (have && span > 0) speed += (Math.hypot(pos.x - last.x, pos.z - last.z) / span - speed) * Math.min(1, span * 8);
          last.copy(pos); have = true;
          obj.position.copy(pos);
          if (yawNow === null) yawNow = yaw;
          const d = Math.atan2(Math.sin(yaw - yawNow), Math.cos(yaw - yawNow));
          yawNow += d * Math.min(1, dt * TURN);
          obj.rotation.y = yawNow;
          // far off or out of view it holds its pose
          ball.center.set(pos.x, pos.y + mid * scale, pos.z); ball.radius = round * scale;
          if (camera.position.distanceTo(pos) > FAR || !frustum.intersectsSphere(ball)) return;
          clock += dt;
          if (!fallen) {
            const mode = state.mode | 0, name = mode === 2 ? (acts.run ? 'run' : 'walk') : mode === 1 ? 'walk' : 'idle';
            go(name);
            // the feet keep pace with the ground where the clip's own speed is written
            const made = told[name] && told[name].speed > 0 ? told[name].speed * scale : 0;
            if (acts[name]) acts[name].timeScale = name !== 'idle' && made ? Math.min(PLAYS[1], Math.max(PLAYS[0], speed / made)) : 1;
            if (once && clock >= onceEnd) { once.fadeOut(0.15); once = null; }
          }
          mixer.update(dt);
        },
        /** it bites, gores, strikes: seconds until the blow lands */
        strike() {
          if (fallen) return 0;
          const dur = play('attack'); if (!dur) return 0;
          const t = told.attack && told.attack.impact;
          return t > 0 && t < dur ? t : dur * 0.45;
        },
        struck() { if (!fallen) play('hit'); },
        /** it falls and lies (the last pose held) / it is up again */
        down(on) {
          if (!!on === fallen) return;
          fallen = !!on;
          if (fallen) { if (acts.die) { if (gait && acts[gait]) acts[gait].fadeOut(0.15); gait = null; } play('die', true); }
          else { if (once) { once.fadeOut(0.3); once = null; } go('idle'); }
        },
        // (what a person's body has and a creature has no use for)
        held() {}, cast() { return 0; }, handover() { return null; }, crank() { return null; },
      };
    },
  };
}
