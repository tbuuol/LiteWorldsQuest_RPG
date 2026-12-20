// The building kit of the places (places.js) and houses (houses.js): materials from content/core/assets/building,
// geometry with UVs in metres, a kit that merges many small parts into one mesh per material, the lights' halos and
// flames, the fire's shader.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export async function material(base, name, meters, extra = {}) {
  const L = new THREE.TextureLoader();
  const [c, n] = await Promise.all([L.loadAsync(`${base}/${name}-color.webp`), L.loadAsync(`${base}/${name}-normal.webp`)]);
  for (const t of [c, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
  c.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: c, normalMap: n, roughness: 0.92, metalness: 0, ...extra });
  m.userData.meters = meters;   // one repeat of the texture covers this many metres
  m.name = name;                // (told apart when a place is measured)
  return m;
}
export const tinted = (m, color, extra = {}) => { const c = m.clone(); c.color = new THREE.Color(color); Object.assign(c, extra); c.userData = { ...m.userData }; return c; };

// ---- geometry with UVs in metres / the material's repeat, so every size shows the texture at the same scale ----
export const K = m => 1 / ((m && m.userData && m.userData.meters) || 1);
export function boxG(w, h, d, m) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, k = K(m);
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];   // px nx py ny pz nz
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const j = f * 4 + i; uv.setXY(j, uv.getX(j) * dims[f][0] * k, uv.getY(j) * dims[f][1] * k); }
  return g;
}
/**
 * A prism: the outline pts ([[x, y], ...], counter-clockwise; it need not be convex) drawn out over depth along z, its
 * middle at z = 0. One body where boxes would lie in each other (a stepped thatch, a gable under its roof): nothing of it
 * is hidden a finger under what one sees. UVs in metres like boxG's: the two outlines by x and y; a side that runs
 * mostly along x by its length and z, one that runs mostly along y by z and its length.
 */
export function prismG(pts, depth, m) {
  const k = K(m), h = depth / 2, P = [], N = [], U = [];
  const v = (x, y, z, nx, ny, nz, u, w) => { P.push(x, y, z); N.push(nx, ny, nz); U.push(u * k, w * k); };
  for (const t of THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), [])) {
    const [a, b, c] = t.map(i => pts[i]), f = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? [a, b, c] : [a, c, b];
    for (const p of f) v(p[0], p[1], h, 0, 0, 1, p[0], p[1]);
    for (const p of [f[0], f[2], f[1]]) v(p[0], p[1], -h, 0, 0, -1, p[0], p[1]);
  }
  let run = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy), flat = Math.abs(dx) >= Math.abs(dy);
    for (const [p, t, z] of [[a, 0, h], [b, len, -h], [b, len, h], [a, 0, h], [a, 0, -h], [b, len, -h]])
      v(p[0], p[1], z, dy / len, -dx / len, 0, flat ? run + t : z + h, flat ? z + h : run + t);
    run += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
  return g;
}
export function cylG(r0, r1, h, m, seg = 12, open = false) {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1, open), uv = g.attributes.uv, k = K(m);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * Math.max(r0, r1) * k, uv.getY(i) * h * k);
  return g;
}
/**
 * A turned shape (pots, jugs, bowls, barrels). profile: [[r, y], ...] bottom to top, its outside. wall: an open vessel's
 * thickness; the profile then turns over the rim and runs back down inside, so one sees its inside too (a single
 * skin is invisible from within: a bowl looked into from above is not there).
 */
export function latheG(profile, m, seg = 16, wall = 0) {
  if (wall > 0) {
    const top = profile[profile.length - 1], bottom = profile[0][1];
    const inner = profile.slice(1).reverse().map(([r, y]) => [Math.max(0.001, r - wall), Math.max(bottom + wall, y)]);
    profile = [...profile, [Math.max(0.001, top[0] - wall * 0.5), top[1] + wall * 0.3], ...inner, [0.001, bottom + wall]];
  }
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg), uv = g.attributes.uv, k = K(m);
  let len = 0; for (let i = 1; i < profile.length; i++) len += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]);
  const R = Math.max(...profile.map(p => p[0]));
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * R * k, uv.getY(i) * len * k);
  return g;
}
export function discG(r, m, seg = 12) {
  const g = new THREE.CircleGeometry(r, seg), uv = g.attributes.uv, k = K(m);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * r * k, uv.getY(i) * 2 * r * k);
  return g;
}
export function stoneG(r, m) {   // a field stone: a rough polyhedron
  const g = new THREE.DodecahedronGeometry(r, 0), uv = g.attributes.uv, k = K(m);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * r * k, uv.getY(i) * 2 * r * k);
  return g;
}

// a deterministic random stream (the same village for everyone)
export function rng(seed) { let s = (seed * 9301 + 49297) % 233280 || 1; return (a = 0, b = 1) => { s = (s * 16807) % 2147483647; return a + (b - a) * (s / 2147483647); }; }

// A kit: parts per material, merged into one mesh each when built.
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
export function kit() {
  const parts = new Map();
  let base = new THREE.Matrix4();   // frame(): parts of a piece of furniture in the piece's own frame
  const put = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    _e.set(rx, ry, rz); _q.setFromEuler(_e); _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)); _m.premultiply(base);
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(_m);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(g);
  };
  return {
    put,
    box: (w, h, d, mat, ...a) => put(boxG(w, h, d, mat), mat, ...a),
    cyl: (r0, r1, h, mat, seg, ...a) => put(cylG(r0, r1, h, mat, seg), mat, ...a),
    /** a round log from (ax, ay, az) to (bx, by, bz) */
    log(r, mat, ax, ay, az, bx, by, bz, seg = 9, ends = null) {
      const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
      const g = cylG(r, r * 0.95, len, mat, seg, !!ends);
      const dir = new THREE.Vector3(dx, dy, dz).normalize();
      _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      _m.compose(_p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, _s.set(1, 1, 1)); _m.premultiply(base);
      const gg = g.toNonIndexed().applyMatrix4(_m); gg.clearGroups();
      if (!parts.has(mat)) parts.set(mat, []);
      parts.get(mat).push(gg);
      if (ends) for (const [px, py, pz, sgn] of [[ax, ay, az, -1], [bx, by, bz, 1]]) {   // end grain
        const d = discG(r * 0.97, ends, 9);
        const q2 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().multiplyScalar(sgn));
        _m.compose(_p.set(px, py, pz), q2, _s.set(1, 1, 1)); _m.premultiply(base);
        const dg = d.toNonIndexed().applyMatrix4(_m); dg.clearGroups();
        if (!parts.has(ends)) parts.set(ends, []);
        parts.get(ends).push(dg);
      }
    },
    /** put the parts made in fn at (x, y, z), turned by ry (radians), in this frame */
    frame(x, y, z, ry, fn) {
      const keep = base;
      base = keep.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1)));
      try { fn(); } finally { base = keep; }
    },
    /** nothing put yet? */
    get empty() { return parts.size === 0; },
    /** where a point of the current frame is, in the kit's own space */
    where(x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(base); },
    build(shadow = true) {
      const g = new THREE.Group();
      for (const [mat, list] of parts) {
        const mesh = new THREE.Mesh(mergeGeometries(list), mat);
        mesh.castShadow = shadow; mesh.receiveShadow = true; g.add(mesh);
      }
      return g;
    },
  };
}
export const at = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; return o; };

// The lights of a place are "sources": a point light (or none), a glowing material (window, lantern glass, coals),
// halos (a soft glow around the light, seen from afar at night) and rows in lamps.js (how grass and ground see it).
// Fires and the forge burn always; lanterns, torches and windows are lit at dusk, one after another, and put out at
// dawn; in the huts without a hearth the people go to bed late in the night and the windows go dark until morning.
let haloTex = null, flameTex = null;
export function halo(size, color, base) {
  if (!haloTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); haloTex = new THREE.CanvasTexture(c);
  }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ name: 'halo', map: haloTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true, opacity: 0 }));
  sp.scale.set(size, size, 1); sp.renderOrder = 4;
  return { sp, base };
}
export function flameTexture() {
  if (flameTex) return flameTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x2 = c.getContext('2d');
  const gr = x2.createRadialGradient(32, 96, 2, 32, 80, 60); gr.addColorStop(0, 'rgba(255,240,180,1)'); gr.addColorStop(0.3, 'rgba(255,150,40,0.85)'); gr.addColorStop(1, 'rgba(255,60,0,0)');
  x2.fillStyle = gr; x2.beginPath(); x2.ellipse(32, 80, 26, 48, 0, 0, Math.PI * 2); x2.fill();
  flameTex = new THREE.CanvasTexture(c); flameTex.colorSpace = THREE.SRGBColorSpace;
  return flameTex;
}
export const flameSprite = () => new THREE.Sprite(new THREE.SpriteMaterial({ name: 'flame', map: flameTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true }));
// a row for lamps.js at the anchor (an Object3D: its world position once the place stands)
export const row = (anchor, range, color, I, virtual = false) => ({ anchor, range, col: new THREE.Color(color), I, virtual });
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function barrelG(k, M, x, y, z, h = 0.95, r = 0.3, open = false) {
  const prof = []; for (let i = 0; i <= 8; i++) { const t = i / 8; prof.push([r + 0.055 * Math.sin(Math.PI * t), t * h]); }
  // (closed: the staves rise 3 cm over the head, the chime; the head of end grain closes them, its corners on theirs)
  if (!open) { prof.unshift([0, 0]); prof.push([r - 0.025, h], [r - 0.025, h - 0.03]); }
  k.put(latheG(prof, M.planks, 14, open ? 0.03 : 0), M.planks, x, y, z);   // an open one (a tub, a bucket): staves with an inside
  for (const t of [0.12, 0.38, 0.62, 0.88]) k.put(new THREE.TorusGeometry(r + 0.055 * Math.sin(Math.PI * t) + 0.008, 0.018, 4, 18), M.iron, x, y + t * h, z, Math.PI / 2);
  if (!open) k.put(discG(r - 0.025, M.ends, 14), M.ends, x, y + h - 0.03, z, -Math.PI / 2, 0, -Math.PI / 2);   // (turned so its corners meet the staves')
}

// ------------------------------------------------------------------------------------------------- the fire
// flames: crossed upright planes with a shader of rising noise (they lick and tear); sparks and smoke drawn by the
// graphics chip from the time alone (no work for the CPU)
export const NOISE = `
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }`;
export function flameMaterial(seed) {
  return new THREE.ShaderMaterial({
    name: 'fire', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uT: { value: 0 }, uSeed: { value: seed }, uK: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT, uSeed, uK; varying vec2 vUv; ${NOISE}
      void main() {
        float x = vUv.x - 0.5, y = vUv.y, t = uT + uSeed * 7.0;
        float n = fbm(vec2(vUv.x * 3.2 + uSeed, y * 2.4 - t * 1.9));
        float n2 = fbm(vec2(vUv.x * 6.0 - uSeed, y * 4.0 - t * 3.1));
        float sway = (n - 0.5) * 0.35 * y + sin(t * 2.3 + y * 3.0) * 0.03 * y;
        float wdt = (0.36 - 0.3 * y) * uK * (0.75 + 0.5 * n2);
        float body = 1.0 - smoothstep(wdt * 0.35, wdt, abs(x + sway));
        float f = body * smoothstep(0.02, 0.12, y) * (1.0 - smoothstep(0.35 + 0.5 * n, 0.95, y));
        f *= 0.55 + 0.9 * n2;
        f = clamp(f, 0.0, 1.0);
        vec3 c = mix(vec3(0.9, 0.18, 0.02), vec3(1.0, 0.62, 0.18), smoothstep(0.15, 0.6, f));
        c = mix(c, vec3(1.0, 0.92, 0.7), smoothstep(0.65, 1.0, f) * (1.0 - y));
        gl_FragColor = vec4(c * 1.3, f * 0.9);
      }`,
  });
}
