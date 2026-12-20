// The own body, seen from its eyes: the same person the others see (figure.js, by the own id or the chosen look),
// playing the first-person clips (fp_*: trunk upright, head steady). The camera rides the head: it sits at the eyes
// of the animated body (its bob damped), so body and view always agree. The body faces where one looks (figure.js:
// sideways the hips turn into the way, the chest stays to the front); looking down bends neck and upper back a little,
// as a body does. The head itself (and the
// hair, eyes, brows on it) is not drawn from inside; its shadow is, the whole body's.

import * as THREE from 'three';
import { personFor, createBody } from './figure.js';
import { CODE_PEOPLE } from './people.js';

const EYES_UP = 0.075, EYES_FWD = 0.11;   // the eyes from the head bone's root: up, and forward along the look
const SWAY = 2.5;                         // how quickly the camera follows the head fore, aft and sideways (1/s)
const BOB = 2;                            // how quickly the camera follows the head up and down (1/s): damps the bob
const NEAR = 0.05;
const SEATED = 10;                        // seated (sitting down, standing up) the camera keeps to the head closely (1/s)
const GLIDE = 0.35;                       // seconds the camera takes to the seat one sits down on

/** a share (0..1) per vertex of the head bone, and a material of its own that does not draw it (shadows still do) */
function headless(mesh) {
  const g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bones = mesh.skeleton.bones;
  if (!si || !sw) return;
  const head = new Float32Array(si.count);
  let any = false;
  // (hair grown from code hangs on more bones than the head: none of it is drawn from inside, long as it may be)
  const whole = mesh.name === 'hair';
  for (let i = 0; i < si.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (bones[si.getComponent(i, k)]?.name === 'Head') w += sw.getComponent(i, k);
    if (whole) w = 1;
    head[i] = w; if (w > 0.35) any = true;
  }
  if (!any) return;
  const geo = g.clone();   // the others' copies keep theirs
  geo.setAttribute('fpHead', new THREE.BufferAttribute(head, 1));
  mesh.geometry = geo;
  const mat = mesh.material.clone();
  mat.userData = mesh.material.userData;   // (a person's own values for its shader live there: the very same, not a copy)
  const prev = mesh.material.onBeforeCompile, prevKey = mesh.material.customProgramCacheKey?.() || '';
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.vertexShader = 'attribute float fpHead;\nvarying float vFpHead;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFpHead = fpHead;');
    sh.fragmentShader = 'varying float vFpHead;\n' +
      sh.fragmentShader.replace('void main() {', 'void main() {\nif (vFpHead > 0.35) discard;');
  };
  mat.customProgramCacheKey = () => 'fp-headless' + prevKey;
  mesh.material = mat;
}

export function createSelf(scene, contentBase, camera = null) {
  let body = null, want = null, loading = Promise.resolve();
  let bones = null, offY = null, offF = null, offS = 0;
  const q = new THREE.Quaternion(), qp = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3();
  const head = new THREE.Vector3();
  const camWas = new THREE.Vector3(), glideFrom = new THREE.Vector3();
  let actWas = 0, glide = 1, pace = 1, holding = null, fallen = false, drawn = true, blocking = false;

  /** turn a bone by a world-space rotation (about its own head) */
  function turn(bone, axis, angle) {
    if (!bone || !angle) return;
    bone.parent.getWorldQuaternion(qp);
    q.setFromAxisAngle(axis, angle);
    const d = qp.clone().invert().multiply(q).multiply(qp);   // the world turn in the bone's parent space
    bone.quaternion.premultiply(d);
    bone.updateMatrixWorld(true);
  }

  return {
    /** one's own figure in the picture, if it is there */
    object() { return body ? body.obj : null; },
    /** the own id is known (welcome), and the look if one was chosen: put on the person the others see */
    set(id, look = null) {
      const key = JSON.stringify([id, look]);
      if (key === want || !contentBase) return;
      want = key;
      // (the own body is always seen from near: its finest stage, and that stays)
      loading = personFor(contentBase, { id, look }, null, CODE_PEOPLE, { lod: 0 }).then(g => {
        if (!g || want !== key) return;
        if (body) scene.remove(body.obj);
        body = createBody(g, { yawBase: Math.PI, own: true, fp: true, faceLook: true, arms: true });
        body.draw(drawn); body.held(holding); body.block(blocking);
        if (fallen) body.down(true);
        pace = body.pace;
        const meshes = [];
        body.body.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
        for (const m of meshes) headless(m);
        bones = {};
        body.body.traverse(o => { if (o.isBone) bones[o.name] = o; });
        scene.add(body.obj);
        if (camera) { camera.near = NEAR; camera.updateProjectionMatrix(); }
      });
    },
    /** the own blow, flinch and fall (figure.js); strike: seconds until the blow lands (0: nothing to show) */
    strike(skill, hand) { return body ? body.strike(skill, hand) : 0; },
    /** the weapons out or put away, the shield up or down, a blow with the shield (figure.js) */
    draw(on) { drawn = !!on; if (body) body.draw(drawn); },
    block(on) { blocking = !!on; if (body) body.block(blocking); },
    bash() { return body ? body.bash() : 0; },
    struck() { if (body) body.struck(); },
    /** the gesture of a rune that is no blow (figure.js cast) */
    cast() { return body ? body.cast() : 0; },
    /** work the house lets one do for a while (figure.js work) */
    work(what, dur) { if (body) body.work(what, dur); },
    down(on) { fallen = !!on; if (body) body.down(fallen); },
    /** what the house says the own hands hold ({main, off}) */
    hold(h) { holding = h || null; if (body) body.held(holding); },
    /** resolves when the own body is in the scene */
    ready() { return loading; },
    /** how fast the own body goes for its height (figure.js paceOf; 1 until it is there) */
    get pace() { return pace; },
    /**
     * pos: the player's feet; yaw, pitch: where it looks; state: {mode, air} (player.js).
     * Puts the camera at the body's eyes (once it has a body).
     */
    update(pos, yaw, state, dt, visible = true, pitch = 0) {
      if (!body) return;
      body.obj.visible = visible;
      if (!visible) return;
      // seated the body faces as the seat does, whatever the head turns to
      const act = state.act || 0;
      body.update(pos, act ? state.face : yaw, state, dt);
      body.obj.updateMatrixWorld(true);
      // looking down (or up) bends the upper back and neck a little
      side.set(-Math.cos(yaw), 0, Math.sin(yaw));   // the left of where it looks: turning about it bends forward
      const bend = Math.max(-0.5, Math.min(0.6, -pitch)) * 0.35;
      turn(bones['spine_03'], side, bend * 0.5);
      turn(bones['neck_01'], side, bend);
      // the eyes: in front of the head bone along the look, a little up; following its bob only slowly
      if (camera && bones['Head']) {
        bones['Head'].getWorldPosition(head);
        // up and down likewise, measured from the feet (the ground and a jump carry the eyes at once): the library's
        // jog lifts and drops the hips 23 cm twice a second; the eyes take a few centimetres of that
        const y = head.y + EYES_UP - pos.y;
        offY = offY === null || Math.abs(y - offY) > 0.5 ? y : offY + (y - offY) * Math.min(1, dt * (act ? SEATED : BOB));
        const eyeY = pos.y + offY;
        // sideways and along the way the eyes do not ride the head's every step: a jog throws the head a few
        // centimetres fore and aft twice a second, and eyes that did the same would see the world come on in jolts.
        // They keep where the head is on the whole (ahead of the chest when the body leans into a run), slowly
        const sn = Math.sin(yaw), cs = Math.cos(yaw), dx = head.x - pos.x, dz = head.z - pos.z;
        const f = -dx * sn - dz * cs, s = dx * cs - dz * sn, k = Math.min(1, dt * (act ? SEATED : SWAY));
        if (offF === null || Math.abs(f - offF) > 0.5) { offF = f; offS = s; } else { offF += (f - offF) * k; offS += (s - offS) * k; }
        camera.position.set(pos.x - sn * (offF + EYES_FWD) + cs * offS, eyeY, pos.z - cs * (offF + EYES_FWD) - sn * offS);
        // the house puts one on the seat at once: the eyes go there in a moment, not in a jump
        if (act === 2 && actWas !== 2) { glideFrom.copy(camWas); glide = 0; }
        if (glide < 1) {
          glide = act ? Math.min(1, glide + dt / GLIDE) : 1;
          camera.position.lerpVectors(glideFrom, camera.position, glide * glide * (3 - 2 * glide));
          // (on the way the eyes are outside the body, which has no head to show: it is not drawn until they are in it)
          if (glide < 1) body.obj.visible = false;
        }
        camWas.copy(camera.position); actWas = act;
      }
    },
  };
}
