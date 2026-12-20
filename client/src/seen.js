// Shadows only where they can be seen. Each part of the world that throws a shadow is a draw in the shadow picture,
// which covers a square of 90 to 220 m around the player, also behind them. What stands behind the camera or off to
// the side throws nothing anyone sees: such a thing throws no shadow until it comes near the view again (within
// MARGIN metres of it: a shadow falls a few metres, longer at a low sun).
// Registered: a thing (an object; all its meshes), standing still (its middle given) or moving (its own position read
// each frame), and how far it reaches round its middle. Each mesh gives back the shadow it threw when made.

import * as THREE from 'three';

const MARGIN = 10;
const list = [];   // {root, c (fixed middle or null: read the root's), r, cast}
const view = new THREE.Frustum(), vm = new THREE.Matrix4(), ball = new THREE.Sphere(), at = new THREE.Vector3();

/** a mesh or group's shadow as it was made, or none */
export function castShadows(root, on) {
  root.traverse(o => {
    if (!o.isMesh && !o.isPoints) return;
    if (o.userData.cast0 === undefined) o.userData.cast0 = o.castShadow;
    o.castShadow = on && o.userData.cast0;
  });
}

/** root throws its shadow only near the view; centre: its fixed middle (world), or null when it moves; r: its reach */
export function shadowWhereSeen(root, centre, r) {
  list.push({ root, c: centre ? centre.clone() : null, r, cast: null });
}

/** each frame, before the picture: the camera's matrices as they are for this frame */
export function updateSeen(camera) {
  view.setFromProjectionMatrix(vm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (!e.root.parent) { list.splice(i, 1); continue; }   // taken from the world
    ball.set(e.c || e.root.getWorldPosition(at), e.r + MARGIN);
    const cast = view.intersectsSphere(ball);
    if (cast !== e.cast || (!cast && !e.c)) { e.cast = cast; castShadows(e.root, cast); }   // (a moving thing may have gained parts)
  }
}

export const seenCount = () => list.length;
