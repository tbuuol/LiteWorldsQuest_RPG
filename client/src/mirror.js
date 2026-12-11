// The mirror: what the water shows of the world. The scene is drawn a second time, seen from the eye mirrored at the
// water's surface, into a picture of half the size; the water reads it where the mirrored ray lands and bends it by
// its waves (water.js). Land, trees, sky, clouds, sun, moons and stars all come from this one picture.
// It costs a second pass over the scene, so: only on the levels that have it (main.js), only while water is in the
// picture, without what carries userData.noMirror (grass, herbs, rain, the water itself), and without a new shadow
// picture (the one of the frame is used).

import * as THREE from 'three';

export function createMirror(renderer, scene, camera, ground) {
  const level = ground.meta.sea;
  const [x0, z0, x1, z1] = ground.meta.extent;
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });   // linear, like the look pass's picture
  const eye = new THREE.PerspectiveCamera();
  const matrix = new THREE.Matrix4();          // world to the mirror picture (0..1)
  const state = { value: 0 };                  // 1 while the picture is fresh
  let on = false, seen = false, tick = 0;
  const size = new THREE.Vector2(), look = new THREE.Vector3(), up = new THREE.Vector3(), rot = new THREE.Matrix4();
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), p = new THREE.Vector3();
  const vp = new THREE.Matrix4(), hidden = [];

  // does the land hide that point of the water from the eye? The ground along the line of sight, sixteen places on
  // it: where one of them is higher than the line, yes. (A ridge between two of them is missed, trees and houses are
  // not asked: then the mirror is drawn once too often, never too seldom.)
  function hiddenByLand(cx, cy, cz, x, z) {
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      if (ground.height(cx + (x - cx) * t, cz + (z - cz) * t) > cy + (level - cy) * t + 0.3) return true;
    }
    return false;
  }

  // is there water in the picture? Points of the sea's level all around, near to far: one that lies in the view,
  // over water, and is not behind the land says yes. (Near water is not asked for the land: a bank hides little.)
  function waterInView() {
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    for (let d = 5; d < 3200; d *= 1.5) {
      for (let a = 0; a < 40; a++) {
        const an = a / 40 * Math.PI * 2 + d, x = cx + Math.cos(an) * d, z = cz + Math.sin(an) * d;
        p.set(x, level, z).applyMatrix4(vp);
        if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue;
        if ((x < x0 || z < z0 || x > x1 || z > z1 || ground.height(x, z) < level) && (d < 40 || !hiddenByLand(cx, cy, cz, x, z))) return true;
      }
    }
    return false;
  }

  return {
    texture: target.texture, matrix, state,
    setOn(v) { on = !!v; if (!on) state.value = 0; },
    get on() { return on; }, get drawn() { return state.value > 0; },
    /** draws the mirror picture for this frame (before the scene itself is drawn) */
    render() {
      state.value = 0;
      if (!on || camera.position.y <= level + 0.05) return;
      if (tick++ % 6 === 0) seen = waterInView();
      if (!seen) return;
      renderer.getDrawingBufferSize(size);
      const w = Math.max(2, Math.round(size.x / 2)), h = Math.max(2, Math.round(size.y / 2));
      if (target.width !== w || target.height !== h) target.setSize(w, h);

      // the eye, mirrored at the water
      camera.updateMatrixWorld();
      rot.extractRotation(camera.matrixWorld);
      eye.position.copy(camera.position); eye.position.y = 2 * level - eye.position.y;
      look.set(0, 0, -1).applyMatrix4(rot).add(camera.position); look.y = 2 * level - look.y;
      up.set(0, 1, 0).applyMatrix4(rot); up.y = -up.y;
      eye.up.copy(up); eye.lookAt(look);
      eye.near = camera.near; eye.far = camera.far;
      eye.updateMatrixWorld();
      eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
      eye.projectionMatrix.copy(camera.projectionMatrix);
      matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);

      // nothing from under the water in the picture: the near side of the view is laid into the water's surface
      // (a hand's breadth under it, so the shore closes), by the projection, which holds for every shader
      plane.set(up.set(0, 1, 0), -(level - 0.25)).applyMatrix4(eye.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const P = eye.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + P[8]) / P[0], (Math.sign(clip.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      P[2] = clip.x; P[6] = clip.y; P[10] = clip.z + 1; P[14] = clip.w;
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

      hidden.length = 0;
      for (const o of scene.children) if (o.userData.noMirror && o.visible) { o.visible = false; hidden.push(o); }
      const sm = renderer.shadowMap, need = sm.needsUpdate, was = renderer.getRenderTarget();
      sm.needsUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, eye);
      renderer.setRenderTarget(was);
      sm.needsUpdate = need;
      for (const o of hidden) o.visible = true;
      state.value = 1;
    },
  };
}
