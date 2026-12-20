// A walled town (a place file with `wall`, `streets`, `squares`, `fountain`, `plots`): the curtain wall with its
// towers and gatehouses, the paved streets and squares, the fountain, and every plot of the town to come marked on
// the ground (boundary stones, a cord, a post with its number). All from code, of the places' own materials.
// What stops one is in the place's solids (the bake writes them); the wall-walk is not walked yet.
// The wall is built in sectors (a stretch of land each): near, everything; beyond 400 m a plain wall and plain towers.
// The town plan (the clerk's part of the talk panel, talk.js) is drawn from the same place file.

import * as THREE from 'three';
import { boxG, cylG, latheG, kit, halo, row, tinted, K } from './build.js';

const RAD = Math.PI / 180;
const FAR = 400, SECTOR = 96;
const HALLS = { townhall: [22, 14], guild: [18, 12], stables: [16, 8], cathedral: [44, 30] };
const KIND = { home: ['#b89a62', 'Home'], shop: ['#d9a441', 'Shop'], workshop: ['#6f8fa8', 'Workshop'], noble: ['#9a6fb0', 'Noble estate'], large: ['#a8604e', 'Large'] };
const KINDS_SHOWN = ['home', 'shop', 'workshop', 'noble'];   // in the plan's counts ('large': an old plan's, shown only if there)
const QUARTER_FILL = ['rgba(154,111,176,.16)', 'rgba(150,110,70,.16)', 'rgba(90,140,190,.16)', 'rgba(200,190,120,.16)'];

/** the towns of the game, for the town plan: [{id, name, ox, oz, wall, streets, squares, fountain, plots, halls}] */
export const cityPlans = [];
const eye = { x: 0, z: 0, set: false };   // where the camera stands (for "you" on the plan)

// ---- geometry ----------------------------------------------------------------------------------------------------
// a four-cornered face a-b-c-d (counter-clockwise seen from where its normal points), UVs in metres
function quadG(a, b, c, d, m) {
  const k = K(m), g = new THREE.BufferGeometry();
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), vd = new THREE.Vector3(...d);
  const n = vb.clone().sub(va).cross(vd.clone().sub(va)).normalize();
  const w = vb.distanceTo(va), h = vd.distanceTo(va);
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 2, 3, 4, 5].flatMap(() => [n.x, n.y, n.z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, w * k, 0, w * k, h * k, 0, 0, w * k, h * k, 0, h * k], 2));
  return g;
}
// a piece of paving: a fan/strip of points lying on the ground, UVs from where they lie in the world
function paveG(tris, m) {
  const k = K(m), pos = [], nor = [], uv = [];
  for (const p of tris) { pos.push(p[0], p[1], p[2]); nor.push(0, 1, 0); uv.push(p[0] * k, p[2] * k); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

// the wall's stone: the places' stone, green and dark low down where the damp stands, streaked by the rain
function wallMaterial(stone) {
  const m = tinted(stone, new THREE.Color(1.22, 1.2, 1.15));
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aH;\nvarying float vH;\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = aH;\nvWp = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vH;
varying vec3 vWp;
float cwHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cwNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cwHash(i), cwHash(i + vec2(1.0, 0.0)), f.x), mix(cwHash(i + vec2(0.0, 1.0)), cwHash(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{ float cwN = cwNoise(vWp.xz * 0.33 + vWp.y * 0.21);
  float cwLow = 1.0 - smoothstep(0.15, 1.6 + 2.2 * cwN, vH);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.52, 0.64, 0.40), cwLow * 0.8);
  float cwS = cwNoise(vec2(dot(vWp.xz, vec2(1.7, 1.3)), vWp.y * 0.16));
  diffuseColor.rgb *= 0.84 + 0.24 * cwS; }`);
  };
  m.customProgramCacheKey = () => 'citywall';
  return m;
}

// ---- the town -------------------------------------------------------------------------------------------------------
/**
 * Build what a town has beyond huts and props. p: the place file; (ox, oz): its origin; M: the places' materials;
 * lights: the places' light sources; ground: height(x, z), paintEarth; group: where it is added; bare: where nothing
 * grows (boxes [cx, cz, hx, hz, deg], discs [cx, cz, r]) is pushed here; tickers: f(t) every frame; hang(o, color):
 * hangs a banner's cloth on o (places.js: it moves with the wind alone).
 */
export function buildCity(p, ox, oz, M, lights, ground, group, bare, tickers, hang) {
  if (!p || !(p.wall || p.streets || p.squares || p.fountain || p.plots)) return null;
  const H = (x, z) => ground.height(x, z);
  const stats = { tris: 0, farTris: 0, draws: 0, farDraws: 0, instances: 0 };
  const wallM = wallMaterial(M.stone);
  const roofM = tinted(M.planks, new THREE.Color(0.42, 0.36, 0.34), { roughness: 0.95 });       // dark shingles
  const cobble = tinted(M.stone, new THREE.Color(0.98, 0.95, 0.9), { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  cobble.userData = { ...cobble.userData, meters: 1.1 };
  const kerbM = tinted(M.stone, new THREE.Color(1.3, 1.28, 1.24));
  const darkM = M.dark || tinted(M.stone, new THREE.Color(0.2, 0.2, 0.2));

  // sectors: what stands in a stretch of land, near and far
  const sectors = new Map();
  const sector = (x, z) => {
    const key = `${Math.floor(x / SECTOR)}:${Math.floor(z / SECTOR)}`;
    if (!sectors.has(key)) sectors.set(key, { near: kit(), far: kit(), cx: (Math.floor(x / SECTOR) + 0.5) * SECTOR, cz: (Math.floor(z / SECTOR) + 0.5) * SECTOR, yb: Infinity });
    return sectors.get(key);
  };

  // -- a round tower: battered foot, shaft, a ring of corbels, battlements, a drum and a cone of shingles
  const tower = (x, z, r, h, yb) => {
    const s = sector(x, z), k = s.near; s.yb = Math.min(s.yb, yb);
    const yT = yb + h;
    k.cyl(r * 1.2, r * 1.04, 2.6, wallM, 20, x, yb + 1.3, z);
    k.cyl(r * 1.04, r, h - 3.3, wallM, 20, x, yb + 2.6 + (h - 3.3) / 2, z);
    k.cyl(r, r + 0.5, 0.6, wallM, 20, x, yT - 0.4, z);                 // corbelled out
    k.cyl(r + 0.5, r + 0.5, 1.1, wallM, 20, x, yT + 0.45, z);          // the parapet's ring
    const nM = Math.max(8, Math.round((r + 0.25) * 2 * Math.PI / 2.4));
    for (let i = 0; i < nM; i++) { const a = i / nM * Math.PI * 2; k.box(1.25, 0.9, 0.5, wallM, x + Math.sin(a) * (r + 0.25), yT + 1.45, z + Math.cos(a) * (r + 0.25), 0, a, 0); }
    k.cyl(r - 0.7, r - 0.7, 1.7, wallM, 16, x, yT + 1.85, z);          // the drum the roof sits on
    k.cyl(r + 0.15, 0.03, r * 1.55, roofM, 16, x, yT + 2.7 + r * 0.775, z);
    k.cyl(0.05, 0.02, 1.1, M.iron, 5, x, yT + 2.7 + r * 1.55 + 0.5, z);   // a finial
    for (let i = 0; i < 6; i++) for (const f of [0.42, 0.7]) {         // arrow slits
      const a = (i + (f > 0.5 ? 0.5 : 0)) / 6 * Math.PI * 2, R = r * 1.03 + 0.02;
      k.box(0.16, 1.4, 0.14, darkM, x + Math.sin(a) * R, yb + h * f, z + Math.cos(a) * R, 0, a, 0);
    }
    s.far.cyl(r * 1.12, r + 0.3, h + 1.6, wallM, 8, x, yb + (h + 1.6) / 2, z);
    s.far.cyl(r + 0.15, 0.03, r * 1.55, roofM, 8, x, yT + 2.7 + r * 0.775, z);
    bare.push([x, z, r * 1.2 + 0.5]);
  };

  // -- the wall
  const W = p.wall;
  if (W && Array.isArray(W.points) && W.points.length >= 3) {
    const pts = W.points.map(q => [q[0] + ox, q[1] + oz]), n = pts.length;
    const wh = W.h || 9, th = W.thick || 3;
    let area = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const o = area > 0 ? -1 : 1;   // the own +z of a stretch (left of its run) looks into the town when the wall runs counter-clockwise: outside is then -z
    const FR = 3.6;                // a gate's flanking towers
    // the gates: on which stretch, how far along
    const gates = (W.gates || []).filter(g => g && Array.isArray(g.at)).map(g => {
      const gx = g.at[0] + ox, gz = g.at[1] + oz; let best = null;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n], vx = b[0] - a[0], vz = b[1] - a[1], L = Math.hypot(vx, vz) || 1;
        const t = Math.max(0, Math.min(L, ((gx - a[0]) * vx + (gz - a[1]) * vz) / L)), d = Math.hypot(gx - a[0] - vx / L * t, gz - a[1] - vz / L * t);
        if (!best || d < best.d) best = { d, i, t };
      }
      return { ...g, edge: best.i, t: best.t, w: g.width || 6, gh: g.h || 6 };
    });
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], vx = b[0] - a[0], vz = b[1] - a[1], L = Math.hypot(vx, vz);
      if (L < 0.5) continue;
      const ux = vx / L, uz = vz / L, ry = Math.atan2(-uz, ux), nx = -uz * -o, nz = ux * -o;   // (nx, nz): outward
      // what the gates take out of this stretch
      let runs = [[0, L]];
      for (const g of gates) if (g.edge === i) {
        const c0 = g.t - g.w / 2 - FR, c1 = g.t + g.w / 2 + FR;
        runs = runs.flatMap(([s0, s1]) => c1 <= s0 || c0 >= s1 ? [[s0, s1]] : [[s0, Math.min(s1, c0)], [Math.max(s0, c1), s1]].filter(r => r[1] - r[0] > 0.4));
      }
      for (const [s0, s1] of runs) {
        const nc = Math.max(1, Math.ceil((s1 - s0) / 6)), Lc = (s1 - s0) / nc;
        for (let c = 0; c < nc; c++) {
          const sm = s0 + (c + 0.5) * Lc, mx = a[0] + ux * sm, mz = a[1] + uz * sm;
          let lo = Infinity, sum = 0, cnt = 0;
          for (const ds of [-Lc / 2, 0, Lc / 2]) for (const dn of [-th / 2, th / 2 + 0.7]) { const y = H(mx + ux * ds + nx * dn, mz + uz * ds + nz * dn); lo = Math.min(lo, y); sum += y; cnt++; }
          const yb = lo - 0.3, top = Math.round((sum / cnt + wh) / 0.3) * 0.3, hh = top - yb;
          const s = sector(mx, mz), k = s.near; s.yb = Math.min(s.yb, yb);
          k.frame(mx, yb, mz, ry, () => {
            const Z = v => v * -o;   // own z of a thing v metres outward
            k.box(Lc, hh, th, wallM, 0, hh / 2, 0);   // (the stretches butt: nothing of one lies in the next)
            // the battered foot, outside
            k.put(quadG(...(o < 0
              ? [[-Lc / 2, 0, Z(th / 2 + 0.75)], [Lc / 2, 0, Z(th / 2 + 0.75)], [Lc / 2, 2.4, Z(th / 2)], [-Lc / 2, 2.4, Z(th / 2)]]
              : [[Lc / 2, 0, Z(th / 2 + 0.75)], [-Lc / 2, 0, Z(th / 2 + 0.75)], [-Lc / 2, 2.4, Z(th / 2)], [Lc / 2, 2.4, Z(th / 2)]]), wallM), wallM);
            for (const sd of [-1, 1]) k.box(Lc, 0.22, 0.08, wallM, 0, hh - 0.75, sd * (th / 2 + 0.04));   // (the string course: a band on either face, not a slab through the wall)                      // a string course under the walk
            const nb = Math.max(1, Math.round(Lc / 1.2));
            for (let j = 0; j < nb; j++) k.box(0.32, 0.42, 0.5, wallM, -Lc / 2 + (j + 0.5) * Lc / nb, hh - 0.21, Z(th / 2 + 0.2));   // corbels
            k.box(Lc, 1.05, 0.5, wallM, 0, hh + 0.525, Z(th / 2 + 0.2));               // the parapet, corbelled out
            const nm = Math.max(1, Math.round(Lc / 2.3)), ml = Lc / nm * 0.6;
            for (let j = 0; j < nm; j++) k.box(ml, 0.9, 0.5, wallM, -Lc / 2 + (j + 0.5) * Lc / nm, hh + 1.5, Z(th / 2 + 0.2));   // (on the parapet)       // merlons
            k.box(Lc, 0.9, 0.35, wallM, 0, hh + 0.45, Z(-th / 2 + 0.175));            // the plain parapet inside
          });
          s.far.frame(mx, yb, mz, ry, () => { s.far.box(Lc, hh + 1.2, th + 0.5, wallM, 0, (hh + 1.2) / 2, -o * 0.1); });
          bare.push([mx, mz, Lc / 2 + 0.1, th / 2 + 0.95, ry / RAD]);
        }
      }
    }
    for (const t of W.towers || []) if (t && Array.isArray(t.at)) {
      const x = t.at[0] + ox, z = t.at[1] + oz, r = t.r || 4.5;
      let lo = Infinity; for (let a = 0; a < 8; a++) lo = Math.min(lo, H(x + Math.sin(a * Math.PI / 4) * r * 1.2, z + Math.cos(a * Math.PI / 4) * r * 1.2));
      tower(x, z, r, t.h || 14, lo - 0.3);
    }
    // -- the gatehouses: two towers, between them the gate's block with its pointed arch, the portcullis drawn up,
    // the doors standing open into the town, banners and lamps
    let lampGlass = null;
    for (const g of gates) {
      const a = pts[g.edge], b = pts[(g.edge + 1) % n], vx = b[0] - a[0], vz = b[1] - a[1], L = Math.hypot(vx, vz) || 1;
      const ux = vx / L, uz = vz / L, ry = Math.atan2(-uz, ux), nx = -uz * -o, nz = ux * -o;
      const gx = a[0] + ux * g.t, gz = a[1] + uz * g.t, w = g.w, gh = g.gh;
      let lo = Infinity; for (const ds of [-w / 2 - FR, 0, w / 2 + FR]) for (const dn of [-3, 0, 3]) lo = Math.min(lo, H(gx + ux * ds + nx * dn, gz + uz * ds + nz * dn));
      const yb = lo - 0.3, y0 = H(gx, gz), H1 = wh + 3.2 + (y0 - yb), D = th + 2.2, WB = w / 2 + 1.0;
      const s = sector(gx, gz), k = s.near; s.yb = Math.min(s.yb, yb);
      for (const sg of [-1, 1]) tower(gx + ux * sg * (w / 2 + FR), gz + uz * sg * (w / 2 + FR), FR, wh + 5.2, yb);
      // the block: its face is one shape with the arch cut out of it, as deep as the gate is thick
      const ys = gh * 0.52, rise = gh - ys, f0 = y0 - yb - 0.02;   // the passage's floor lies at the ground
      const sh = new THREE.Shape();
      sh.moveTo(-WB, 0); sh.lineTo(-w / 2, 0); sh.lineTo(-w / 2, f0 + ys);
      sh.quadraticCurveTo(-w / 2 * 0.9, f0 + ys + rise * 0.72, 0, f0 + gh); sh.quadraticCurveTo(w / 2 * 0.9, f0 + ys + rise * 0.72, w / 2, f0 + ys);
      sh.lineTo(w / 2, 0); sh.lineTo(WB, 0); sh.lineTo(WB, H1); sh.lineTo(-WB, H1); sh.lineTo(-WB, 0);
      const eg = new THREE.ExtrudeGeometry(sh, { depth: D, bevelEnabled: false, curveSegments: 10 });
      eg.translate(0, 0, -D / 2);
      { const uv = eg.attributes.uv, kk = K(wallM); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * kk, uv.getY(i) * kk); }
      k.frame(gx, yb, gz, ry, () => {
        const Z = v => v * -o;
        k.put(eg, wallM);
        // battlements of the block, a row of corbels (machicolations) outside
        k.box(WB * 2, 1.05, 0.5, wallM, 0, H1 + 0.525, Z(D / 2 + 0.2)); k.box(WB * 2, 0.9, 0.35, wallM, 0, H1 + 0.45, Z(-D / 2 + 0.175));
        const nm = Math.max(2, Math.round(WB * 2 / 2.3)), ml = WB * 2 / nm * 0.6;
        for (let j = 0; j < nm; j++) k.box(ml, 0.9, 0.5, wallM, -WB + (j + 0.5) * WB * 2 / nm, H1 + 1.5, Z(D / 2 + 0.2));
        const nb = Math.max(2, Math.round(WB * 2 / 1.1));
        for (let j = 0; j < nb; j++) k.box(0.34, 0.5, 0.55, wallM, -WB + (j + 0.5) * WB * 2 / nb, H1 - 0.2, Z(D / 2 + 0.22));
        k.box(WB * 2, 0.24, D + 0.18, wallM, 0, H1 - 0.8, 0);
        // the portcullis, drawn up: its lower end hangs in the arch
        const pz = Z(D / 2 - 1.1);
        for (let x = -w / 2 + 0.3; x <= w / 2 - 0.29; x += 0.5) k.box(0.07, gh * 0.5, 0.07, M.iron, x, f0 + gh * 0.95, pz);
        for (const fy of [0.74, 0.88]) k.box(w - 0.3, 0.07, 0.09, M.iron, 0, f0 + gh * fy, pz);
        for (let x = -w / 2 + 0.3; x <= w / 2 - 0.29; x += 0.5) k.cyl(0.005, 0.05, 0.16, M.iron, 4, x, f0 + gh * 0.7 - 0.08, pz);   // its points
        // the doors: two leaves of planks with iron bands, open into the town
        for (const sg of [-1, 1]) {
          const lx = sg * (w / 2 - 0.07), lw = w / 2 - 0.15;
          k.box(0.13, ys - 0.1, lw, M.planks, lx, f0 + ys / 2, Z(-D / 2 - lw / 2 + 0.05));
          for (const fy of [0.18, 0.5, 0.82]) k.box(0.16, 0.12, lw - 0.1, M.iron, lx, f0 + ys * fy, Z(-D / 2 - lw / 2 + 0.05));
          k.box(0.2, ys, 0.2, M.timber, lx, f0 + ys / 2, Z(-D / 2 + 0.02));   // the hanging post
        }
        // banner arms on the face, lamps beside the arch (outside and inside)
        for (const sg of [-1, 1]) {
          const bx = sg * (w / 2 * 0.62) - 0.6, by = H1 - 0.5;
          k.box(1.3, 0.07, 0.07, M.iron, bx + 0.6, by, Z(D / 2 + 0.3)); k.box(0.06, 0.06, 0.34, M.iron, bx + 0.05, by, Z(D / 2 + 0.15)); k.box(0.06, 0.06, 0.34, M.iron, bx + 1.15, by, Z(D / 2 + 0.15));
          for (const side of [1, -1]) {
            const lz = Z(side * (D / 2 + 0.3)), lxx = sg * (w / 2 + 0.75), ly = f0 + 3.1;
            k.box(0.06, 0.06, 0.4, M.iron, lxx, ly + 0.35, Z(side * (D / 2 + 0.12)));
            k.cyl(0.15, 0.19, 0.06, M.iron, 6, lxx, ly - 0.2, lz); k.cyl(0.19, 0.04, 0.16, M.iron, 6, lxx, ly + 0.28, lz);
            for (let q = 0; q < 6; q++) { const aa = q * Math.PI / 3; k.cyl(0.012, 0.012, 0.42, M.iron, 4, lxx + Math.sin(aa) * 0.17, ly + 0.03, lz + Math.cos(aa) * 0.17); }
          }
        }
      });
      // far: a plain block with a dark mouth
      s.far.frame(gx, yb, gz, ry, () => { s.far.box(WB * 2, H1 + 1.2, D, wallM, 0, (H1 + 1.2) / 2, 0); s.far.box(w, gh, D + 0.3, darkM, 0, f0 + gh / 2, 0); });
      bare.push([gx, gz, WB + 0.2, D / 2 + w / 2 + 0.4, ry / RAD]);
      // what is lit and what waves: the lamps' glass, one light a gate, the banners' cloth
      const c = Math.cos(ry), sn = Math.sin(ry), world = (lx, ly, lz) => new THREE.Vector3(gx + lx * c + lz * sn, yb + ly, gz - lx * sn + lz * c);
      if (!lampGlass) lampGlass = new THREE.MeshStandardMaterial({ color: 0x3a2a14, emissive: 0xffa040, emissiveIntensity: 0, roughness: 0.5 });
      const mat = lampGlass.clone(), halos = [], glassG = new THREE.CylinderGeometry(0.15, 0.15, 0.4, 6);
      for (const sg of [-1, 1]) for (const side of [1, -1]) {
        const gm = new THREE.Mesh(glassG, mat); gm.position.copy(world(sg * (w / 2 + 0.75), f0 + 3.13, -o * side * (D / 2 + 0.3))); group.add(gm);
        const hl = halo(1.9, 0xffb050, 0.5); hl.sp.position.copy(gm.position); group.add(hl.sp); halos.push(hl);
      }
      const l = new THREE.PointLight(0xffb050, 0, 16, 2); l.position.copy(world(0, f0 + 3.6, -o * (D / 2 + 1.6))); group.add(l);
      lights.push({ kind: 'lamp', light: l, lightBase: 6, mat, matBase: 1.8, halos, rows: [row(l, 16, 0xffb050, 4)] });
      stats.draws += 5;
      if (hang) for (const sg of [-1, 1]) {   // the cloth hangs flat before the face, looking out, under its arm
        const sc = 1.5, ob = new THREE.Object3D(), th2 = Math.atan2(nx, nz);
        ob.position.copy(world(sg * (w / 2 * 0.62), H1 - 0.5 - 3.79 * sc - 0.05, -o * (D / 2 + 0.3)));
        ob.position.x -= Math.cos(th2) * 0.45 * sc; ob.position.z += Math.sin(th2) * 0.45 * sc;
        ob.rotation.y = th2; ob.scale.setScalar(sc);
        try { hang(ob, g.color || '#7a2a2a'); stats.draws++; } catch (e) { console.warn('city banner', e); }
      }
    }
  }

  // -- the quarters' walls (`walls`: open lines, no gates, the town's own wall is `wall`): each stretch stands on the
  // lowest ground along it; its top lies h over the HIGHER side, so where the ground differs on the two sides (a raised
  // quarter) it is a retaining wall below and a curtain wall above, seen from both. Its outside (the battered foot,
  // the corbelled parapet) is the lower side; where both sides are level, the side away from the town's middle.
  {
    const mid = (() => { const q = (W && W.points) || []; if (!q.length) return null; let sx = 0, sz = 0; for (const a of q) { sx += a[0]; sz += a[1]; } return [sx / q.length + ox, sz / q.length + oz]; })();
    for (const OW of Array.isArray(p.walls) ? p.walls : []) {
      if (!OW || !Array.isArray(OW.points) || OW.points.length < 2) continue;
      const pts = OW.points.map(q => [q[0] + ox, q[1] + oz]), wh = OW.h || 7, th = OW.thick || 2.5;
      const cen = mid || (() => { let sx = 0, sz = 0; for (const a of pts) { sx += a[0]; sz += a[1]; } return [sx / pts.length, sz / pts.length]; })();
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1], vx = b[0] - a[0], vz = b[1] - a[1], L = Math.hypot(vx, vz);
        if (L < 0.5) continue;
        const ux = vx / L, uz = vz / L, ry = Math.atan2(-uz, ux), lnx = -uz, lnz = ux;   // (lnx, lnz): the stretch's own +z
        const nc = Math.max(1, Math.ceil(L / 6)), Lc = L / nc;
        for (let c = 0; c < nc; c++) {
          const sm = (c + 0.5) * Lc, mx = a[0] + ux * sm, mz = a[1] + uz * sm;
          let lo = Infinity, hi = -Infinity, sP = 0, sN = 0;
          for (const ds of [-Lc / 2, 0, Lc / 2]) for (const dn of [th / 2 + 0.8, th / 2 + 3]) {
            const yp = H(mx + ux * ds + lnx * dn, mz + uz * ds + lnz * dn), yn = H(mx + ux * ds - lnx * dn, mz + uz * ds - lnz * dn);
            lo = Math.min(lo, yp, yn); hi = Math.max(hi, yp, yn); sP += yp; sN += yn;
          }
          let out = sP < sN - 0.9 ? 1 : sN < sP - 0.9 ? -1 : ((mx - cen[0]) * lnx + (mz - cen[1]) * lnz >= 0 ? 1 : -1);   // +1: outside is the own +z
          const yb = lo - 0.3, top = Math.round((hi + wh) / 0.3) * 0.3, hh = top - yb;
          const s = sector(mx, mz), k = s.near; s.yb = Math.min(s.yb, yb);
          const Z = v => v * out;
          k.frame(mx, yb, mz, ry, () => {
            k.box(Lc, hh, th, wallM, 0, hh / 2, 0);   // (the stretches butt: nothing of one lies in the next)
            k.put(quadG(...(out > 0
              ? [[-Lc / 2, 0, Z(th / 2 + 0.75)], [Lc / 2, 0, Z(th / 2 + 0.75)], [Lc / 2, 2.4, Z(th / 2)], [-Lc / 2, 2.4, Z(th / 2)]]
              : [[Lc / 2, 0, Z(th / 2 + 0.75)], [-Lc / 2, 0, Z(th / 2 + 0.75)], [-Lc / 2, 2.4, Z(th / 2)], [Lc / 2, 2.4, Z(th / 2)]]), wallM), wallM);
            for (const sd of [-1, 1]) k.box(Lc, 0.22, 0.08, wallM, 0, hh - 0.75, sd * (th / 2 + 0.04));   // (the string course: a band on either face, not a slab through the wall)
            const nb = Math.max(1, Math.round(Lc / 1.2));
            for (let j = 0; j < nb; j++) k.box(0.32, 0.42, 0.5, wallM, -Lc / 2 + (j + 0.5) * Lc / nb, hh - 0.21, Z(th / 2 + 0.2));
            k.box(Lc, 1.05, 0.5, wallM, 0, hh + 0.525, Z(th / 2 + 0.2));
            const nm = Math.max(1, Math.round(Lc / 2.3)), ml = Lc / nm * 0.6;
            for (let j = 0; j < nm; j++) k.box(ml, 0.9, 0.5, wallM, -Lc / 2 + (j + 0.5) * Lc / nm, hh + 1.5, Z(th / 2 + 0.2));   // (on the parapet)
            k.box(Lc, 0.9, 0.35, wallM, 0, hh + 0.45, Z(-th / 2 + 0.175));
          });
          s.far.frame(mx, yb, mz, ry, () => { s.far.box(Lc, hh + 1.2, th + 0.5, wallM, 0, (hh + 1.2) / 2, out * 0.1); });
          bare.push([mx, mz, Lc / 2 + 0.1, th / 2 + 0.95, ry / RAD]);
        }
      }
      for (const tw of OW.towers || []) if (tw && Array.isArray(tw.at)) {
        const x = tw.at[0] + ox, z = tw.at[1] + oz, r = tw.r || 4;
        let lo = Infinity, hi = -Infinity;
        for (let q = 0; q < 8; q++) { const y = H(x + Math.sin(q * Math.PI / 4) * r * 1.2, z + Math.cos(q * Math.PI / 4) * r * 1.2); lo = Math.min(lo, y); hi = Math.max(hi, y); }
        tower(x, z, r, (tw.h || wh + 4) + (hi - lo), lo - 0.3);   // as high over the higher side as the wall's own towers
      }
    }
  }

  // -- streets and squares: earth painted into the ground under all of them; cobbles on the main streets, the streets
  // and the squares (lying a little over the ground, crowned), kerbs along the main streets; lanes stay trodden earth
  const streets = (p.streets || []).filter(s => s && Array.isArray(s.pts) && s.pts.length >= 2).map(s => ({ ...s, pts: s.pts.map(q => [q[0] + ox, q[1] + oz]), w: s.width || 5, kind: s.kind || 'street' }));
  const squares = (p.squares || []).filter(s => s && Array.isArray(s.at)).map(s => ({ ...s, x: s.at[0] + ox, z: s.at[1] + oz, r: s.r || 10 }));
  if (ground.paintEarth && (streets.length || squares.length)) {
    const strips = [], circles = squares.map(s => [s.x - ox, s.z - oz, s.r + 0.8]);
    for (const s of streets) for (let i = 0; i + 1 < s.pts.length; i++) strips.push([s.pts[i][0] - ox, s.pts[i][1] - oz, s.pts[i + 1][0] - ox, s.pts[i + 1][1] - oz, s.w + (s.kind === 'lane' ? 0.4 : 1.4)]);
    try { ground.paintEarth({ strips, circles }, ox, oz); } catch (e) { console.warn('city earth', e); }
  }
  const paved = (x, z, but) => {   // does a paved way (other than `but`) or a square cover this spot?
    for (const q of squares) if (Math.hypot(x - q.x, z - q.z) < q.r - 0.1) return true;
    for (const s of streets) if (s !== but && s.kind !== 'lane') for (let i = 0; i + 1 < s.pts.length; i++) {
      const a = s.pts[i], b = s.pts[i + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / L2));
      if (Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t) < s.w / 2 - 0.1) return true;
    }
    return false;
  };
  const LIFT = 0.03;
  for (const s of streets) {
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const a = s.pts[i], b = s.pts[i + 1], vx = b[0] - a[0], vz = b[1] - a[1], L = Math.hypot(vx, vz);
      if (L < 0.05) continue;
      const ux = vx / L, uz = vz / L, px = -uz, pz = ux, hw = s.w / 2;
      bare.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, L / 2, hw + 0.1, Math.atan2(-uz, ux) / RAD]);
      bare.push([b[0], b[1], hw + 0.1]); if (i === 0) bare.push([a[0], a[1], hw + 0.1]);
      if (s.kind === 'lane') continue;
      const ns = Math.max(1, Math.ceil(L / 4));
      for (let j = 0; j < ns; j++) {
        const t0 = j / ns * L, t1 = (j + 1) / ns * L, tris = [];
        const P = (t, e) => { const x = a[0] + ux * t + px * e, z = a[1] + uz * t + pz * e; return [x, H(x, z) + LIFT + (e === 0 ? 0.025 : 0), z]; };
        for (const [e0, e1] of [[-hw, 0], [0, hw]]) { const A = P(t0, e0), B = P(t1, e0), C = P(t1, e1), Dd = P(t0, e1); tris.push(A, Dd, C, A, C, B); }
        const k = sector(a[0] + ux * (t0 + t1) / 2, a[1] + uz * (t0 + t1) / 2).near;
        k.put(paveG(tris, cobble), cobble);
        if (s.kind === 'main') for (const sd of [-1, 1]) {   // kerb stones, but not across another paved way
          const tm = (t0 + t1) / 2, kx = a[0] + ux * tm + px * sd * (hw + 0.09), kz = a[1] + uz * tm + pz * sd * (hw + 0.09);
          if (paved(kx, kz, s)) continue;
          k.box(t1 - t0 - 0.04, 0.2, 0.2, kerbM, kx, H(kx, kz) + 0.04, kz, 0, Math.atan2(-uz, ux), 0);
        }
      }
      // the bend: a round of paving at each point where the way turns or ends
      for (const q of i === 0 ? [a, b] : [b]) {
        const tris = [], c = [q[0], H(q[0], q[1]) + LIFT + 0.025, q[1]];
        for (let e = 0; e < 12; e++) { const a0 = e / 12 * Math.PI * 2, a1 = (e + 1) / 12 * Math.PI * 2; const A = [q[0] + Math.sin(a0) * hw, 0, q[1] + Math.cos(a0) * hw], B = [q[0] + Math.sin(a1) * hw, 0, q[1] + Math.cos(a1) * hw]; A[1] = H(A[0], A[2]) + LIFT; B[1] = H(B[0], B[2]) + LIFT; tris.push(c, A, B); }
        sector(q[0], q[1]).near.put(paveG(tris, cobble), cobble);
      }
    }
  }
  for (const q of squares) {
    bare.push([q.x, q.z, q.r + 0.1]);
    const rings = Math.max(2, Math.ceil(q.r / 4)), seg = 28, tris = [];
    const P = (ri, e) => { const r = q.r * ri / rings, a = e / seg * Math.PI * 2, x = q.x + Math.sin(a) * r, z = q.z + Math.cos(a) * r; return [x, H(x, z) + LIFT + 0.02 * (1 - ri / rings), z]; };
    for (let ri = 0; ri < rings; ri++) for (let e = 0; e < seg; e++) {
      const A = P(ri, e), B = P(ri + 1, e), C = P(ri + 1, e + 1), Dd = P(ri, e + 1);
      if (ri === 0) tris.push(A, B, C); else tris.push(A, B, C, A, C, Dd);
    }
    sector(q.x, q.z).near.put(paveG(tris, cobble), cobble);
  }

  // -- the fountain: a basin, a column with two bowls, the water falling from bowl to bowl to basin
  if (p.fountain && Array.isArray(p.fountain.at)) {
    const fx = p.fountain.at[0] + ox, fz = p.fountain.at[1] + oz, r = p.fountain.r || 6, y = H(fx, fz) - 0.05, k = kit();
    bare.push([fx, fz, r + 0.4]);
    k.put(latheG([[r + 0.25, 0], [r + 0.25, 0.14], [r, 0.2], [r, 0.78], [r + 0.12, 0.86], [r + 0.12, 0.95]], kerbM, 36, 0.55), kerbM, fx, y, fz);
    k.cyl(r - 0.4, r - 0.4, 0.22, kerbM, 36, fx, y + 0.11, fz);                                     // the basin's floor
    k.cyl(0.85, 0.6, 0.9, kerbM, 12, fx, y + 0.65, fz); k.cyl(0.5, 0.42, 1.9, kerbM, 12, fx, y + 2.05, fz);
    k.put(latheG([[0.45, 0], [0.7, 0.12], [1.75, 0.42], [1.9, 0.6]], kerbM, 24, 0.14), kerbM, fx, y + 2.35, fz);
    k.cyl(0.34, 0.26, 1.0, kerbM, 10, fx, y + 3.5, fz);
    k.put(latheG([[0.26, 0], [0.4, 0.08], [0.9, 0.26], [1.0, 0.4]], kerbM, 20, 0.1), kerbM, fx, y + 3.75, fz);
    k.cyl(0.14, 0.05, 0.5, kerbM, 8, fx, y + 4.3, fz);
    const b = k.build(); group.add(b); stats.draws += b.children.length;
    for (const m of b.children) stats.tris += m.geometry.attributes.position.count / 3;
    // the water: standing in basin and bowls, falling as thin sheets (streaks running down)
    const still = new THREE.MeshStandardMaterial({ color: 0x4d7f8c, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.82 });
    const disc = (rr, yy) => { const m = new THREE.Mesh(new THREE.CircleGeometry(rr, 32), still); m.rotation.x = -Math.PI / 2; m.position.set(fx, yy, fz); m.receiveShadow = true; group.add(m); stats.draws++; stats.tris += 32; };
    disc(r - 0.02, y + 0.66); disc(1.82, y + 2.9); disc(0.95, y + 4.1);
    let fallT = null;
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const c2 = cv.getContext('2d');
      c2.clearRect(0, 0, 64, 128);
      for (let i = 0; i < 90; i++) { const x = (i * 37) % 64, yy = (i * 53) % 128, len = 18 + (i * 29) % 40; const gr = c2.createLinearGradient(0, yy, 0, yy + len); gr.addColorStop(0, 'rgba(235,245,250,0)'); gr.addColorStop(0.5, `rgba(235,245,250,${0.25 + (i % 5) * 0.09})`); gr.addColorStop(1, 'rgba(235,245,250,0)'); c2.fillStyle = gr; c2.fillRect(x, yy, 1 + (i % 3), len); if (yy + len > 128) c2.fillRect(x, yy - 128, 1 + (i % 3), len); }
      fallT = new THREE.CanvasTexture(cv); fallT.wrapS = fallT.wrapT = THREE.RepeatWrapping; fallT.colorSpace = THREE.SRGBColorSpace;
    }
    const fallM = new THREE.MeshBasicMaterial({ map: fallT, color: 0xdfeef4, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, fog: true });
    for (const [rr, top, bot, rep] of [[1.86, y + 2.93, y + 0.66, 10], [0.98, y + 4.13, y + 2.9, 6]]) {
      const g = new THREE.CylinderGeometry(rr, rr * 1.04, top - bot, 28, 1, true); const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep, uv.getY(i) * (top - bot) / 1.6);
      const m = new THREE.Mesh(g, fallM); m.position.set(fx, (top + bot) / 2, fz); m.renderOrder = 3; group.add(m); stats.draws++; stats.tris += 56;
    }
    if (fallT) tickers.push((t) => { fallT.offset.y = (t * 0.85) % 1; });
  }

  // -- the plots: a stone at each corner, a cord from stone to stone, a post with the plot's number at the street
  const plots = (p.plots || []).filter(q => q && Array.isArray(q.c) && q.w > 0 && q.d > 0);
  if (plots.length) {
    const N = plots.length, mt = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
    const stoneG2 = cylG(0.14, 0.1, 0.46, kerbM, 4), cordM = new THREE.MeshStandardMaterial({ color: 0xcdbf9a, roughness: 1 });
    const stoneAt = [], runs = [];   // (a corner that plots share has one stone, a side they share one cord: gathered first)
    const posts = new THREE.InstancedMesh(cylG(0.05, 0.045, 1.05, M.timber, 5), M.timber, N);
    // the boards: one sheet of all the numbers, each board showing its own
    const cols = 16, rows = Math.ceil(N / cols), cw = 128, ch = 44, tw = cols * cw, thh = Math.max(64, 2 ** Math.ceil(Math.log2(rows * ch)));
    let sheet = null;
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas'); cv.width = tw; cv.height = thh; const c2 = cv.getContext('2d');
      c2.fillStyle = '#8a6d45'; c2.fillRect(0, 0, tw, thh);
      c2.font = '600 26px Georgia, serif'; c2.textAlign = 'center'; c2.textBaseline = 'middle';
      plots.forEach((pl, i) => {
        const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
        c2.fillStyle = (KIND[pl.kind] || KIND.home)[0]; c2.fillRect(x, y, cw, ch);
        c2.strokeStyle = 'rgba(40,28,14,.55)'; c2.lineWidth = 3; c2.strokeRect(x + 2.5, y + 2.5, cw - 5, ch - 5);
        c2.fillStyle = '#2a1c0e'; c2.fillText(String(pl.id || i + 1), x + cw / 2, y + ch / 2 + 1);
      });
      sheet = new THREE.CanvasTexture(cv); sheet.colorSpace = THREE.SRGBColorSpace; sheet.anisotropy = 4;
    }
    const boardM = new THREE.MeshStandardMaterial({ map: sheet, roughness: 0.9 });
    const bp = [], bn = [], bu = [];
    plots.forEach((pl, i) => {
      const a = (pl.deg || 0) * RAD, c = Math.cos(a), s = Math.sin(a), cx = pl.c[0] + ox, cz = pl.c[1] + oz, hw = pl.w / 2, hd = pl.d / 2;
      const Wd = (lx, lz) => { const x = cx + lx * c + lz * s, z = cz - lx * s + lz * c; return [x, H(x, z), z]; };
      const cs = [Wd(-hw, -hd), Wd(hw, -hd), Wd(hw, hd), Wd(-hw, hd)];
      cs.forEach((q, j) => {
        if (!stoneAt.some(e => Math.abs(e[0][0] - q[0]) < 0.08 && Math.abs(e[0][2] - q[2]) < 0.08)) stoneAt.push([q, a + j * 0.7]);
        runs.push([q, cs[(j + 1) % 4]]);
      });
      const f = Wd(0, -hd + 0.35);   // the post: at the middle of the street side, a step inside the plot
      mt.makeRotationY(a).setPosition(f[0], f[1] + 0.5, f[2]); posts.setMatrixAt(i, mt);
      // its board, looking at the street (own -z), read from both sides
      const u0 = (i % cols) / cols, u1 = u0 + 1 / cols, v1 = 1 - Math.floor(i / cols) * ch / thh, v0 = v1 - ch / thh;
      const B = (lx, ly, lz) => { const x = f[0] + lx * c + lz * s, z = f[2] - lx * s + lz * c; return [x, f[1] + ly, z]; };
      for (const side of [-1, 1]) {
        const zz = side * 0.03 - 0.06, n = [side * s, 0, side * c];
        const A = B(-0.28 * -side, 0.78, zz), Bb = B(0.28 * -side, 0.78, zz), C = B(0.28 * -side, 1.0, zz), Dd = B(-0.28 * -side, 1.0, zz);
        for (const [pt, u, v] of [[A, u0, v0], [Bb, u1, v0], [C, u1, v1], [A, u0, v0], [C, u1, v1], [Dd, u0, v1]]) { bp.push(...pt); bn.push(...n); bu.push(u, v); }
      }
    });
    // the cords: every stretch from stone to stone once, however many plots it bounds. The sides are sorted onto
    // their lines (one way along, how far from the middle), each line cut at every stone on it.
    const lines = [], cordAt = [];
    for (const [q, r] of runs) {
      let dx = r[0] - q[0], dz = r[2] - q[2]; const l = Math.hypot(dx, dz); if (l < 0.05) continue;
      dx /= l; dz /= l; if (dx < -1e-6 || (Math.abs(dx) <= 1e-6 && dz < 0)) { dx = -dx; dz = -dz; }
      const off = q[2] * dx - q[0] * dz, t0 = q[0] * dx + q[2] * dz, t1 = r[0] * dx + r[2] * dz;
      let L = lines.find(e => Math.abs(e.dx * dz - e.dz * dx) < 1e-3 && Math.abs(e.off - off) < 0.03);
      if (!L) lines.push(L = { dx, dz, off, spans: [] });
      L.spans.push([Math.min(t0, t1), Math.max(t0, t1)]);
    }
    for (const L of lines) {
      const ts = []; for (const sp of L.spans) for (const t of sp) if (!ts.some(u => Math.abs(u - t) < 0.05)) ts.push(t);
      ts.sort((p, q) => p - q);
      const at = t => { const x = t * L.dx - L.off * L.dz, z = t * L.dz + L.off * L.dx; return [x, H(x, z), z]; };
      for (let j = 0; j < ts.length - 1; j++) { const mid = (ts[j] + ts[j + 1]) / 2; if (L.spans.some(sp => sp[0] < mid && sp[1] > mid)) cordAt.push([at(ts[j]), at(ts[j + 1])]); }
    }
    const stones = new THREE.InstancedMesh(stoneG2, kerbM, stoneAt.length), cords = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.022, 0.022), cordM, Math.max(1, cordAt.length));
    stoneAt.forEach(([q, ry], j) => { mt.makeRotationY(ry).setPosition(q[0], q[1] + 0.16, q[2]); stones.setMatrixAt(j, mt); });
    cordAt.forEach(([q, r], j) => {
      const dx = r[0] - q[0], dy = r[1] - q[1], dz = r[2] - q[2], len = Math.hypot(dx, dy, dz) || 1;
      q4.setFromUnitVectors(v3.set(1, 0, 0), sc.set(dx / len, dy / len, dz / len));
      mt.compose(v3.set((q[0] + r[0]) / 2, (q[1] + r[1]) / 2 + 0.3, (q[2] + r[2]) / 2), q4, sc.set(len, 1, 1)); cords.setMatrixAt(j, mt);
    });
    cords.count = cordAt.length;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2));
    const boards = new THREE.Mesh(bg, boardM); boards.receiveShadow = true;
    for (const im of [stones, cords, posts]) { im.instanceMatrix.needsUpdate = true; if (im.computeBoundingSphere) im.computeBoundingSphere(); im.receiveShadow = true; }
    posts.castShadow = true;
    group.add(stones, cords, posts, boards);
    stats.instances += stoneAt.length + cordAt.length + N; stats.draws += 4;
    stats.tris += stoneAt.length * (stoneG2.attributes.position.count / 3 || 0) + cordAt.length * 12 + N * (posts.geometry.attributes.position.count / 3 || 0) + N * 4;
  }

  // -- the sectors: near and far as one LOD each; the wall's stone knows how high over its foot each point is
  const heights = (mesh, yb) => {
    if (mesh.material !== wallM) return;
    const pos = mesh.geometry.attributes.position, aH = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) aH[i] = pos.getY(i) - yb - 0.3;
    mesh.geometry.setAttribute('aH', new THREE.BufferAttribute(aH, 1));
  };
  for (const s of sectors.values()) {
    const yb = isFinite(s.yb) ? s.yb : H(s.cx, s.cz);
    const lod = new THREE.LOD(); lod.position.set(s.cx, yb, s.cz);
    const near = s.near.empty ? new THREE.Group() : s.near.build(), far = s.far.empty ? new THREE.Group() : s.far.build();
    for (const [gp, isFar] of [[near, false], [far, true]]) {
      gp.position.set(-s.cx, -yb, -s.cz);
      for (const m of gp.children) {
        heights(m, yb); m.geometry.computeBoundingSphere();
        if (m.material === cobble) m.castShadow = false;
        if (isFar) { m.castShadow = false; stats.farTris += m.geometry.attributes.position.count / 3; stats.farDraws++; } else { stats.tris += m.geometry.attributes.position.count / 3; stats.draws++; }
      }
    }
    lod.addLevel(near, 0); lod.addLevel(far, FAR);
    group.add(lod);
  }

  // where the camera stands, for the plan (a thing never seen, asked before each picture)
  const probe = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
  probe.frustumCulled = false; probe.onBeforeRender = (r, sc2, cam) => { if (cam && cam.isPerspectiveCamera && !cam.userData.mirror) { const e = cam.matrixWorld.elements; eye.x = e[12]; eye.z = e[14]; eye.set = true; } };
  group.add(probe);

  cityPlans.push({ id: p.id, name: p.name || p.title || p.id, ox, oz, wall: p.wall, walls: Array.isArray(p.walls) ? p.walls : [], quarters: Array.isArray(p.quarters) ? p.quarters : [], streets: p.streets || [], squares: p.squares || [], fountain: p.fountain, plots, halls: p.halls || [] });
  stats.tris = Math.round(stats.tris); stats.farTris = Math.round(stats.farTris);
  return stats;
}

// ---- the town plan (the clerk's part of the talk panel) -------------------------------------------------------------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/**
 * The clerk's "Town plan": offer(on) shows or hides its button in the talk panel; the plan itself is a sheet over the
 * view: wall, streets, squares, halls and every plot in its kind's colour, where one stands; dragged and zoomed (wheel,
 * two fingers); a tap on a plot tells its number, size and kind. Nothing is sold yet.
 */
export function townPlan(panel, touch = false) {
  const btn = el('button', 'opt plan', 'Town plan'); btn.style.display = 'none';
  const leaveBtn = panel.querySelector('.leave'); if (leaveBtn) panel.insertBefore(btn, leaveBtn); else panel.appendChild(btn);
  const sheet = el('div'); sheet.id = 'townplan';
  const head = el('div', 'head'), title = el('span', 'title', 'Town plan'), counts = el('span', 'counts'), close = el('button', 'x', touch ? 'Close' : 'Close (Esc)');
  head.append(title, counts, close);
  const cv = el('canvas'), info = el('div', 'info', 'Drag to move, wheel or two fingers to zoom. Tap a plot.');
  sheet.append(head, cv, info); document.body.appendChild(sheet);
  const c2 = cv.getContext('2d');
  let plan = null, on = false, zoom = 1, cx = 0, cz = 0, picked = null, fit = 1;
  const pts = new Map(); let moved = 0, pinch = 0;

  const size = () => { const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); const w = Math.max(50, Math.round(r.width * d)), h = Math.max(50, Math.round(r.height * d)); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } return d; };
  const S = (x, z) => [cv.width / 2 + (x - cx) * zoom, cv.height / 2 + (z - cz) * zoom];
  const corners = (c, w, d, deg) => { const a = (deg || 0) * RAD, co = Math.cos(a), s = Math.sin(a); return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([lx, lz]) => [c[0] + lx * co + lz * s, c[1] - lx * s + lz * co]); };
  function bounds() {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    const add = (x, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
    for (const q of (plan.wall && plan.wall.points) || []) add(q[0], q[1]);
    for (const w of plan.walls) for (const q of w.points || []) add(q[0], q[1]);
    for (const qu of plan.quarters) for (const q of qu.poly || []) add(q[0], q[1]);
    for (const s of plan.streets) for (const q of s.pts || []) add(q[0], q[1]);
    for (const pl of plan.plots) add(pl.c[0], pl.c[1]);
    for (const h of plan.halls) if (Array.isArray(h.c)) add(h.c[0], h.c[1]);
    if (!isFinite(x0)) { x0 = z0 = -50; x1 = z1 = 50; }
    return [x0 - 15, z0 - 15, x1 + 15, z1 + 15];
  }
  function draw() {
    if (!on || !plan) return;
    size();
    c2.fillStyle = '#d9cba6'; c2.fillRect(0, 0, cv.width, cv.height);
    const poly = (list, fill, stroke, lw) => { c2.beginPath(); list.forEach((q, i) => { const [x, y] = S(q[0], q[1]); if (i) c2.lineTo(x, y); else c2.moveTo(x, y); }); c2.closePath(); if (fill) { c2.fillStyle = fill; c2.fill(); } if (stroke) { c2.strokeStyle = stroke; c2.lineWidth = lw; c2.stroke(); } };
    const W = plan.wall;
    plan.quarters.forEach((qu, i) => { if (Array.isArray(qu.poly) && qu.poly.length >= 3) poly(qu.poly, '#cfc39c', null, 0); });
    if (W && W.points) poly(W.points, '#cfc39c', null, 0);
    plan.quarters.forEach((qu, i) => { if (Array.isArray(qu.poly) && qu.poly.length >= 3) poly(qu.poly, QUARTER_FILL[i % QUARTER_FILL.length], null, 0); });
    c2.lineCap = 'round'; c2.lineJoin = 'round';
    for (const pass of ['lane', 'street', 'main']) for (const s of plan.streets) if ((s.kind || 'street') === pass && s.pts) {
      c2.beginPath(); s.pts.forEach((q, i) => { const [x, y] = S(q[0], q[1]); if (i) c2.lineTo(x, y); else c2.moveTo(x, y); });
      c2.strokeStyle = pass === 'lane' ? '#b9a67c' : '#a89f8e'; c2.lineWidth = Math.max(1, (s.width || 5) * zoom); c2.stroke();
    }
    for (const q of plan.squares) { const [x, y] = S(q.at[0], q.at[1]); c2.beginPath(); c2.arc(x, y, (q.r || 10) * zoom, 0, Math.PI * 2); c2.fillStyle = '#a89f8e'; c2.fill(); }
    if (plan.fountain && plan.fountain.at) { const [x, y] = S(plan.fountain.at[0], plan.fountain.at[1]); c2.beginPath(); c2.arc(x, y, (plan.fountain.r || 6) * zoom, 0, Math.PI * 2); c2.fillStyle = '#6f9aa8'; c2.fill(); c2.strokeStyle = '#4a4338'; c2.lineWidth = 1; c2.stroke(); }
    for (const pl of plan.plots) poly(corners(pl.c, pl.w, pl.d, pl.deg), (KIND[pl.kind] || KIND.home)[0], pl === picked ? '#1c140a' : 'rgba(60,44,22,.55)', pl === picked ? 3 : 1);
    if (zoom > 5) { c2.fillStyle = '#2a1c0e'; c2.font = `${Math.round(Math.min(15, zoom * 1.6))}px Georgia, serif`; c2.textAlign = 'center'; c2.textBaseline = 'middle'; for (const pl of plan.plots) { const [x, y] = S(pl.c[0], pl.c[1]); if (x > -40 && y > -20 && x < cv.width + 40 && y < cv.height + 20) c2.fillText(String(pl.id), x, y); } }
    for (const h of plan.halls) if (Array.isArray(h.c)) {
      const sz = HALLS[h.kind] || [12, 10]; poly(corners(h.c, sz[0], sz[1], h.deg), '#5a4630', '#2a1c0e', 1.5);
      if (zoom > 1.2) { const [x, y] = S(h.c[0], h.c[1]); c2.fillStyle = '#f3ead6'; c2.font = `${Math.round(Math.max(10, Math.min(16, zoom * 2.4)))}px Georgia, serif`; c2.textAlign = 'center'; c2.textBaseline = 'middle'; c2.fillText(h.kind === 'townhall' ? 'Town hall' : h.kind === 'guild' ? 'Guild' : h.kind === 'stables' ? 'Stables' : h.kind === 'cathedral' ? 'Cathedral' : String(h.kind), x, y); }
    }
    for (const w of plan.walls) if (Array.isArray(w.points) && w.points.length >= 2) {
      c2.beginPath(); w.points.forEach((q, i) => { const [x, y] = S(q[0], q[1]); if (i) c2.lineTo(x, y); else c2.moveTo(x, y); });
      c2.strokeStyle = '#4a4338'; c2.lineWidth = Math.max(1.5, (w.thick || 2.5) * zoom); c2.stroke();
      for (const t of w.towers || []) { const [x, y] = S(t.at[0], t.at[1]); c2.beginPath(); c2.arc(x, y, Math.max(2, (t.r || 4) * zoom), 0, Math.PI * 2); c2.fillStyle = '#4a4338'; c2.fill(); }
    }
    for (const qu of plan.quarters) if (qu.name && Array.isArray(qu.poly) && qu.poly.length && zoom > 0.6) {
      let sx = 0, sz = 0; for (const q of qu.poly) { sx += q[0]; sz += q[1]; }
      const [x, y] = S(sx / qu.poly.length, sz / qu.poly.length);
      c2.font = `italic ${Math.round(Math.max(11, Math.min(22, zoom * 4)))}px Georgia, serif`; c2.textAlign = 'center'; c2.textBaseline = 'middle';
      c2.lineWidth = 3; c2.strokeStyle = 'rgba(243,234,214,.85)'; c2.strokeText(qu.name, x, y); c2.fillStyle = '#3a2a18'; c2.fillText(qu.name, x, y);
    }
    if (W && W.points) {
      poly(W.points, null, '#4a4338', Math.max(2, (W.thick || 3) * zoom));
      for (const t of W.towers || []) { const [x, y] = S(t.at[0], t.at[1]); c2.beginPath(); c2.arc(x, y, Math.max(2.5, (t.r || 4.5) * zoom), 0, Math.PI * 2); c2.fillStyle = '#4a4338'; c2.fill(); }
      for (const g of W.gates || []) { const [x, y] = S(g.at[0], g.at[1]); c2.beginPath(); c2.arc(x, y, Math.max(4, (g.width || 6) * 0.75 * zoom), 0, Math.PI * 2); c2.fillStyle = '#d9cba6'; c2.fill(); c2.strokeStyle = '#4a4338'; c2.lineWidth = 2; c2.stroke(); }
    }
    if (eye.set) { const [x, y] = S(eye.x - plan.ox, eye.z - plan.oz); c2.beginPath(); c2.arc(x, y, 6, 0, Math.PI * 2); c2.fillStyle = '#c0392b'; c2.fill(); c2.strokeStyle = '#fff'; c2.lineWidth = 2; c2.stroke(); }
  }
  function show() {
    plan = cityPlans[0] || null;
    if (cityPlans.length > 1 && eye.set) {   // the town one stands in or nearest to
      let best = Infinity;
      for (const q of cityPlans) { const b = q.wall && q.wall.points && q.wall.points[0] ? q.wall.points[0] : q.plots[0] ? q.plots[0].c : [0, 0]; const d = Math.hypot(eye.x - q.ox - b[0], eye.z - q.oz - b[1]); if (d < best) { best = d; plan = q; } }
    }
    if (!plan) return;
    on = true; sheet.classList.add('on'); picked = null;
    title.textContent = `Town plan${plan.name ? ' · ' + plan.name : ''}`;
    const n = { home: 0, shop: 0, workshop: 0, noble: 0, large: 0 }; for (const pl of plan.plots) n[KIND[pl.kind] ? pl.kind : 'home']++;
    counts.replaceChildren();
    for (const k of [...KINDS_SHOWN, ...(n.large ? ['large'] : [])]) { const s = el('span', 'k'); const sw = el('i'); sw.style.background = KIND[k][0]; s.append(sw, document.createTextNode(`${KIND[k][1]} ${n[k]}`)); counts.appendChild(s); }
    counts.appendChild(el('span', 'k all', `${plan.plots.length} plots`));
    info.textContent = touch ? 'Drag to move, two fingers to zoom. Tap a plot.' : 'Drag to move, wheel to zoom. Click a plot.';
    size();
    const [x0, z0, x1, z1] = bounds(); cx = (x0 + x1) / 2; cz = (z0 + z1) / 2;
    fit = Math.min(cv.width / (x1 - x0), cv.height / (z1 - z0)); zoom = fit;
    draw();
  }
  function hide() { if (!on) return; on = false; sheet.classList.remove('on'); pts.clear(); }
  const at = (e) => { const r = cv.getBoundingClientRect(), d = cv.width / (r.width || 1); return [(e.clientX - r.left) * d, (e.clientY - r.top) * d]; };
  function zoomAt(px, py, f) {
    const wx = cx + (px - cv.width / 2) / zoom, wz = cz + (py - cv.height / 2) / zoom;
    zoom = Math.max(fit * 0.6, Math.min(40, zoom * f));
    cx = wx - (px - cv.width / 2) / zoom; cz = wz - (py - cv.height / 2) / zoom; draw();
  }
  function pick(px, py) {
    const wx = cx + (px - cv.width / 2) / zoom, wz = cz + (py - cv.height / 2) / zoom; picked = null;
    for (const pl of plan.plots) {
      const a = (pl.deg || 0) * RAD, dx = wx - pl.c[0], dz = wz - pl.c[1], lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
      if (Math.abs(lx) <= pl.w / 2 && Math.abs(lz) <= pl.d / 2) { picked = pl; break; }
    }
    if (picked) {
      const nx = Array.isArray(picked.next) ? picked.next.length : 0;
      const qn = picked.quarter && (plan.quarters.find(q => q.id === picked.quarter) || {}).name;
      info.textContent = `Plot ${picked.id} · ${(KIND[picked.kind] || KIND.home)[1]}${qn ? ` · ${qn}` : ''} · ${Math.round(picked.w * 10) / 10} × ${Math.round(picked.d * 10) / 10} m (${Math.round(picked.w * picked.d)} m²)${nx ? ` · borders ${picked.next.join(', ')}` : ''}${picked.coin ? ` · paid in ${picked.coin}` : ''} · not for sale yet`;
    } else info.textContent = 'No plot there.';
    draw();
  }
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture && cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, at(e)); moved = 0; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } e.preventDefault(); });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const was = pts.get(e.pointerId), now = at(e); pts.set(e.pointerId, now);
    if (pts.size === 1) { cx -= (now[0] - was[0]) / zoom; cz -= (now[1] - was[1]) / zoom; moved += Math.abs(now[0] - was[0]) + Math.abs(now[1] - was[1]); draw(); }
    else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch > 0 && d > 0) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch); pinch = d; moved += 99; }
    e.preventDefault();
  });
  const upEv = (e) => { if (!pts.has(e.pointerId)) return; const p0 = pts.get(e.pointerId); pts.delete(e.pointerId); if (pts.size === 0 && moved < 8 * (cv.width / (cv.getBoundingClientRect().width || 1)) && plan) pick(p0[0], p0[1]); pinch = 0; };
  cv.addEventListener('pointerup', upEv); cv.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); pinch = 0; });
  cv.addEventListener('wheel', (e) => { if (!on) return; const [px, py] = at(e); zoomAt(px, py, e.deltaY < 0 ? 1.2 : 1 / 1.2); e.preventDefault(); }, { passive: false });
  close.addEventListener('click', hide);
  btn.addEventListener('click', () => { if (on) hide(); else show(); });
  window.addEventListener('resize', () => { if (on) draw(); });
  window.addEventListener('keydown', (e) => { if (on && e.key === 'Escape') { hide(); e.stopPropagation(); e.preventDefault(); } }, true);

  return {
    /** the villager spoken with keeps the town's plan (the house's talk says so): show the button, or take all away */
    offer(yes) { btn.style.display = yes && cityPlans.length ? '' : 'none'; if (!yes) hide(); },
    get open() { return on; },
    close: hide,
  };
}
