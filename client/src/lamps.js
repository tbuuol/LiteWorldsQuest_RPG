// The lights of the places (fires, lanterns, windows, torches) as the grass and the ground see them. Real point
// lights (three.js) light the huts, the props and the people, but every point light costs in every lit shader, so
// there are only a few, and the grass (its own shader) does not see them at all. Here every light of a place is a
// row of two small uniform arrays that the grass shader and the ground read: a cheap diffuse light, no shadows,
// with the same fall-off as three's point lights.
//   rows 0 .. uLampV-1   "virtual": lights with no point light of their own (window spill, ...): grass and ground
//   rows uLampV .. N-1   the point lights: grass only (the ground has them from three already)
// A box (centre x, z, radius) around all of them: outside it the shaders do not look at the rows at all.

import * as THREE from 'three';

export const MAX_LAMPS = 16;

const uniforms = {
  uLampP: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4()) },   // x, y, z, range (m)
  uLampC: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector3()) },   // colour * intensity
  uLampN: { value: 0 }, uLampV: { value: 0 },
  uLampBox: { value: new THREE.Vector3(0, 0, -1) },
};

export const lamps = {
  uniforms,
  glsl: `
    uniform vec4 uLampP[${MAX_LAMPS}]; uniform vec3 uLampC[${MAX_LAMPS}]; uniform int uLampN, uLampV; uniform vec3 uLampBox;
    // the light of the first 'count' lamps at p with normal n (a soft wrap: blades and bumps are never quite away)
    vec3 lampLight(vec3 p, vec3 n, int count) {
      vec3 sum = vec3(0.0);
      if (count == 0 || distance(p.xz, uLampBox.xy) > uLampBox.z) return sum;
      for (int i = 0; i < ${MAX_LAMPS}; i++) {
        if (i >= count) break;
        vec3 d = uLampP[i].xyz - p; float r2 = dot(d, d), R = uLampP[i].w;
        if (r2 >= R * R) continue;
        float q = r2 / (R * R), w = 1.0 - q * q; w *= w;            // three's window: (1 - (d/R)^4)^2
        float nl = clamp((dot(n, d * inversesqrt(r2)) + 0.3) / 1.3, 0.0, 1.0);
        sum += uLampC[i] * nl * w / max(r2, 0.25);
      }
      return sum * 0.3183099;
    }`,
  /** list: [{ pos: Vector3, range, virtual }] (once, when the places are built) */
  place(list) {
    const rows = [...list.filter(l => l.virtual), ...list.filter(l => !l.virtual)].slice(0, MAX_LAMPS);
    rows.forEach((l, i) => { l.row = i; uniforms.uLampP.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.range); });
    uniforms.uLampN.value = rows.length; uniforms.uLampV.value = rows.filter(l => l.virtual).length;
    if (!rows.length) return;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, R = 0;
    for (const l of rows) { x0 = Math.min(x0, l.pos.x); x1 = Math.max(x1, l.pos.x); z0 = Math.min(z0, l.pos.z); z1 = Math.max(z1, l.pos.z); R = Math.max(R, l.range); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    uniforms.uLampBox.value.set(cx, cz, Math.hypot(x1 - cx, z1 - cz) + R);
  },
  /** how bright row i is now (colour already times intensity) */
  set(i, r, g, b) { if (i != null && i < MAX_LAMPS) uniforms.uLampC.value[i].set(r, g, b); },
};
