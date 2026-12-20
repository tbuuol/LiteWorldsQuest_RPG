// Places of content/core/places (villages, camps): what stands there, built from its parts with the CC0 building
// materials of content/core/assets/building. Nordic huts (a footing of field stones, round log walls with clay
// chinking and crossed corners, a thick layered thatch with a ridge, plank gables with crossed barge boards, framed
// windows with painted shutters, a battened door), a palisade with its gates (one where each road leaves the village),
// the well with its roof and winch, the fire (stone ring, charred logs, flames, sparks and smoke), the smithy and
// the props. The paths are painted into the ground as earth. Solids (baked by tools/bake/places.py) are what one
// cannot walk through.
// Every thing is put together from many small parts, merged into one mesh per material (kit): few draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shadowWhereSeen } from './seen.js';
import { joinMaterials } from './atlas.js';
import { lamps } from './lamps.js';

import { material, tinted, boxG, prismG, cylG, latheG, discG, stoneG, rng, kit, at, halo, flameSprite, row, smooth, barrelG, flameMaterial, NOISE, K } from './build.js';
import { rockGeometry } from './clutter.js';
import { wind } from './wind.js';
import { house } from './houses.js';
import { codeMaterials } from './matter.js';
import { completePlace } from './plan.js';                       // what a place's author leaves to code: furniture, solids, doors, seats
import { buildShire, stall, runestone } from './shire.js';       // Blockshire's own structures (its file: "shire")   // a place built of materials from code (its file: "matter": "code")
import { createLevels } from './levels.js';
import { buildShip, buildDock, buildBoat, netMaterial } from './ship.js';
import { buildCog } from './cog.js';
import { buildCity } from './city.js';   // city.js
import { buildCave } from './cave.js';   // cave.js
import { buildHalls } from './halls.js';   // halls.js

// ----------------------------------------------------------------------------------------------- the palisade
// "gates": [{ side: n|s|e|w, at: [from, to] (along that side), main }] (or the old single "gate" on the south side)
function palisade(f, ground, M, group, lights) {
  const [x0, z0, x1, z1] = f.rect;
  const gates = f.gates || [{ side: 's', at: f.gate || [0, 0], main: true }];
  const SIDES = { n: [z0, x0, x1, true], s: [z1, x0, x1, true], w: [x0, z0, z1, false], e: [x1, z0, z1, false] };
  const pts = [];
  const line = (ax, az, bx, bz) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 0.42)); for (let i = 0; i <= n; i++) pts.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n]); };
  for (const [side, [c, a0, a1, alongX]] of Object.entries(SIDES)) {
    const cuts = gates.filter(g => g.side === side).map(g => g.at).sort((a, b) => a[0] - b[0]);
    let a = a0;
    for (const [g0, g1] of [...cuts, [a1 + 0.6, a1 + 0.6]]) {
      const b = g0 - 0.6;
      if (b > a) alongX ? line(a, c, b, c) : line(c, a, c, b);
      a = g1 + 0.6;
    }
  }
  const log = new THREE.CylinderGeometry(0.17, 0.2, 3.2, 8, 1); log.translate(0, 1.6, 0);
  const tip = new THREE.ConeGeometry(0.17, 0.45, 8); tip.translate(0, 3.42, 0);
  const geo = mergeGeometries([log.toNonIndexed(), tip.toNonIndexed()]);
  const im = new THREE.InstancedMesh(geo, M.bark, pts.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  pts.forEach(([x, z], i) => {
    e.set((Math.sin(i * 12.9) * 0.04), i * 1.7, Math.cos(i * 7.3) * 0.04); q.setFromEuler(e);
    m4.compose(new THREE.Vector3(x, ground.height(x, z) - 0.25, z), q, new THREE.Vector3(1, 0.9 + (Math.sin(i * 3.1) + 1) * 0.06, 1));
    im.setMatrixAt(i, m4);
  });
  im.castShadow = im.receiveShadow = true; group.add(im);
  // a rail along the inside of the stakes, halfway up (what holds them together)
  const rk = kit();
  for (const [side, [c, a0, a1, alongX]] of Object.entries(SIDES)) {
    const inward = side === 'n' || side === 'w' ? 1 : -1;
    const cuts = gates.filter(g => g.side === side).map(g => g.at).sort((a, b) => a[0] - b[0]);
    let a = a0;
    for (const [g0, g1] of [...cuts, [a1, a1]]) {
      if (g0 - 0.6 > a) for (const y of [1.0, 2.3]) {
        const mid = (a + g0 - 0.6) / 2, hy = ground.height(alongX ? mid : c, alongX ? c : mid) + y;
        alongX ? rk.log(0.08, M.bark, a, hy, c + inward * 0.25, g0 - 0.6, hy, c + inward * 0.25, 6)
          : rk.log(0.08, M.bark, c + inward * 0.25, hy, a, c + inward * 0.25, hy, g0 - 0.6, 6);
      }
      a = g1 + 0.6;
    }
  }
  group.add(rk.build());
  for (const gt of gates) gate(gt, SIDES[gt.side], f, ground, M, group, lights);
}

// one gate: two strong posts, a beam across on top (with the village's sign over the main gate), two leaves open
// inwards, a torch on the outside of each post (lit at night) and one light for both, in front of the gate
function gate(gt, [c, , , alongX], f, ground, M, group, lights) {
  const [g0, g1] = gt.at, mid = (g0 + g1) / 2, half = (g1 - g0) / 2;
  const cx = alongX ? mid : c, cz = alongX ? c : mid, y0 = ground.height(cx, cz);
  const G = new THREE.Group(); G.position.set(cx, y0, cz);
  G.rotation.y = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 }[gt.side];   // local +z points out of the village
  group.add(G);
  const toWorld = (u, v) => new THREE.Vector3(u, 0, v).applyEuler(G.rotation).add(G.position);
  const hAt = (u, v) => { const p = toWorld(u, v); return ground.height(p.x, p.z) - y0; };
  const k = kit(), P = half + 0.32;
  for (const s of [-1, 1]) {
    const y = hAt(s * P, 0);
    k.cyl(0.27, 0.24, 4.6, M.bark, 10, s * P, y + 2.0, 0);
    k.put(new THREE.ConeGeometry(0.25, 0.4, 10), M.bark, s * P, y + 4.5, 0);
    k.log(0.13, M.bark, s * P, y + 1.1, -0.35, s * (P + 0.5), y + 0.05, -0.9, 7);   // a brace on the inside
  }
  const by = Math.max(hAt(-P, 0), hAt(P, 0)) + 3.9;
  k.log(0.2, M.bark, -P - 0.45, by, 0, P + 0.45, by, 0, 10, M.ends);
  k.log(0.14, M.bark, -P - 0.2, by - 0.42, 0.05, P + 0.2, by - 0.42, 0.05, 8);
  if (gt.main && f.sign) {   // the sign: a board hanging from the beam, outside
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const x = cv.getContext('2d');
    x.fillStyle = '#3a2614'; x.fillRect(0, 0, 512, 128);
    x.font = 'bold 72px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#e8c27a';
    x.fillText(f.sign, 256, 68);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    board.position.set(0, by - 0.95, 0.24); G.add(board);
    const back = new THREE.Mesh(boxG(2.5, 0.68, 0.06, M.planks), M.planks); back.position.set(0, by - 0.95, 0.19); back.castShadow = true; G.add(back);
    for (const s of [-1, 1]) k.box(0.02, 0.4, 0.02, M.iron, s * 1.0, by - 0.48, 0.19);
  }
  G.add(k.build());
  // the leaves, open inwards (towards -z), each a set of planks with battens and a brace
  for (const s of [-1, 1]) {
    const lw = half - 0.05, lk = kit(), n = Math.max(3, Math.round(lw / 0.22));
    for (let i = 0; i < n; i++) lk.box(lw / n - 0.012, 2.6, 0.07, M.planks, -s * (i + 0.5) * lw / n, 0, 0);
    // (the brace half as thick as the battens it crosses: its face is not theirs)
    for (const y of [-0.85, 0.85]) lk.box(lw - 0.1, 0.16, 0.07, M.timber, -s * lw / 2, y, -0.07);
    lk.box(0.12, Math.hypot(lw, 1.7) - 0.1, 0.04, M.timber, -s * lw / 2, 0, -0.055, 0, 0, s * Math.atan2(lw - 0.1, 1.7));
    const leaf = lk.build(); const hingeY = hAt(s * (P - 0.25), -0.1);
    leaf.position.set(s * (P - 0.3), hingeY + 1.45, -0.05); leaf.rotation.y = -s * 1.25; G.add(leaf);
  }
  // the torches, outside
  const torch = { kind: 'torch', halos: [], rows: [], flames: [] };
  for (const s of [-1, 1]) {
    const y = hAt(s * P, 0) + 2.35;
    const stick = new THREE.Mesh(cylG(0.035, 0.05, 0.6, M.bark, 6), M.bark); stick.position.set(s * P, y, 0.34); stick.rotation.x = 0.35; G.add(stick);
    const head = new THREE.Mesh(cylG(0.06, 0.05, 0.14, M.bark, 6), M.char); head.position.set(s * P, y + 0.3, 0.44); head.rotation.x = 0.35; G.add(head);
    const fl = flameSprite(); fl.scale.set(0.28, 0.5, 1); fl.position.set(s * P, y + 0.48, 0.48); G.add(fl); torch.flames.push(fl);
    const hl = halo(1.8, 0xff9a40, 0.5); hl.sp.position.set(s * P, y + 0.45, 0.5); G.add(hl.sp); torch.halos.push(hl);
  }
  const tl = new THREE.PointLight(0xff9040, 0, 12, 2); tl.position.set(0, hAt(0, 1) + 2.7, 0.9); G.add(tl);
  torch.light = tl; torch.lightBase = 7; torch.rows.push(row(tl, 12, 0xff9040, 7));
  lights.push(torch);
}

// ------------------------------------------------------------------------------------------------------ props
// A cloth (tent side, wagon cover, banner): a sheet through the points fn(u, v) (u, v from 0 to 1), t thick: two
// faces, one to each side (a single skin would be gone from behind). out: roughly where its outside looks (which
// face is the front); flat: every normal is out itself (a sheet that runs to a point has none of its own there);
// one: a single skin (for a material that shows both its sides: a net).
function clothG(fn, nu, nv, t, m, out, flat = false, one = false) {
  const P = [], N = [], k = K(m), e = 1e-3, o = out.clone().normalize();
  // which way round the sheet runs: its normals (and its faces) are turned so that the front looks where out says
  const turn = fn(0.5 + e, 0.5).sub(fn(0.5 - e, 0.5)).cross(fn(0.5, 0.5 + e).sub(fn(0.5, 0.5 - e))).dot(o) < 0;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    P.push(fn(u, v));
    if (flat) { N.push(o); continue; }
    const du = fn(Math.min(1, u + e), v).sub(fn(Math.max(0, u - e), v)), dv = fn(u, Math.min(1, v + e)).sub(fn(u, Math.max(0, v - e)));
    const n = du.cross(dv); if (n.lengthSq() < 1e-12) n.copy(o); else { n.normalize(); if (turn) n.negate(); }
    N.push(n);
  }
  const W = fn(1, 0.5).distanceTo(fn(0, 0.5)), H = fn(0.5, 1).distanceTo(fn(0.5, 0));
  const pos = [], nor = [], uv = [], uvw = [];
  const vtx = (i, j, s) => {
    const q = j * (nu + 1) + i, p = P[q], n = N[q];
    pos.push(p.x + n.x * s * t / 2, p.y + n.y * s * t / 2, p.z + n.z * s * t / 2); nor.push(n.x * s, n.y * s, n.z * s);
    uv.push(i / nu * W * k, j / nv * H * k); uvw.push(i / nu, j / nv);
  };
  const tri = (a, b, c2, s) => { for (const [i, j] of (s > 0) !== turn ? [a, b, c2] : [a, c2, b]) vtx(i, j, s); };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) for (const s of one ? [1] : [1, -1]) {
    tri([i, j], [i + 1, j], [i + 1, j + 1], s); tri([i, j], [i + 1, j + 1], [i, j + 1], s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.userData.uvw = uvw;   // where on the sheet each point lies (the banner: how far down it hangs)
  return g;
}
// a spoked cart wheel standing in the x-y plane (its axle along z)
function wheelK(k, M, x, y, z, r, spokes = 10) {
  k.put(new THREE.TorusGeometry(r - 0.05, 0.05, 6, 22), M.timber, x, y, z);
  k.put(new THREE.TorusGeometry(r - 0.012, 0.018, 4, 26), M.iron, x, y, z);
  k.cyl(0.09, 0.09, 0.22, M.timber, 10, x, y, z, Math.PI / 2);
  for (let i = 0; i < spokes; i++) { const a = i * Math.PI * 2 / spokes, m = (r - 0.05) / 2 + 0.02; k.box(0.045, r - 0.14, 0.04, M.timber, x - Math.sin(a) * m, y + Math.cos(a) * m, z, 0, 0, a); }
}
// The cloth of a banner: it hangs from its arm and is moved by nothing but the wind of wind.js: the gust that passes
// over its pole swings it out, the more the further down a point hangs (aT), across its own face (aWind.zw); its
// hem at the arm stays. Made in the world's own space (aWind.xy: where its pole stands), so joining it with others
// of its colour changes nothing.
function bannerMaterial(base) {
  const m = base.clone(); m.userData = { ...base.userData };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, wind.uniforms);
    sh.vertexShader = 'attribute float aT;\nattribute vec4 aWind;\n' + wind.glsl + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = modelMatrix * vec4(transformed, 1.0);
      float bnS = dot(uWindDir, aWind.zw); bnS = (bnS < 0.0 ? -1.0 : 1.0) * max(abs(bnS), 0.35);
      vec2 bnD = aWind.zw * (bnS * windLean(windGust(aWind.xy), dot(aWind.xy, vec2(0.37, 0.91))) * aT * aT * 0.55);
      mvPosition.xz += bnD; mvPosition.y += 0.3 * dot(bnD, bnD);   // swinging out, not stretching
      mvPosition = viewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = () => 'banner';
  return m;
}
// a net hung over its rack to dry: a sheet of mesh from the rail down, moved as the banners are (by the wind alone)
function netCloth(o, mat) {
  o.updateMatrixWorld(true);
  const g = clothG((u, v) => new THREE.Vector3(-1.2 + 2.4 * u, 1.7 - 1.35 * v * (1 - 0.1 * Math.sin(Math.PI * u)), 0.05 + 0.12 * v), 8, 6, 0, mat, new THREE.Vector3(0, 0, 1), true, true);
  g.applyMatrix4(o.matrixWorld);
  const n = g.attributes.position.count, aT = new Float32Array(n), aW = new Float32Array(n * 4);
  const ax = new THREE.Vector3(0, 0, 1).transformDirection(o.matrixWorld), root = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  for (let i = 0; i < n; i++) { aT[i] = g.userData.uvw[i * 2 + 1] * 0.6; aW.set([root.x, root.z, ax.x, ax.z], i * 4); }
  g.setAttribute('aT', new THREE.BufferAttribute(aT, 1)); g.setAttribute('aWind', new THREE.BufferAttribute(aW, 4));
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = false; mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}
function bannerCloth(o, mat) {
  o.updateMatrixWorld(true);
  const g = clothG((u, v) => new THREE.Vector3(0.1 + 0.7 * u, 3.79 - 1.6 * v * (1 - 0.14 * (1 - Math.abs(2 * u - 1))), 0), 6, 10, 0.012, mat, new THREE.Vector3(0, 0, 1), true);
  g.applyMatrix4(o.matrixWorld);
  const n = g.attributes.position.count, aT = new Float32Array(n), aW = new Float32Array(n * 4);
  const ax = new THREE.Vector3(0, 0, 1).transformDirection(o.matrixWorld), root = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  for (let i = 0; i < n; i++) { aT[i] = g.userData.uvw[i * 2 + 1]; aW.set([root.x, root.z, ax.x, ax.z], i * 4); }
  g.setAttribute('aT', new THREE.BufferAttribute(aT, 1)); g.setAttribute('aWind', new THREE.BufferAttribute(aW, 4));
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}
// the ground's rock with moss where it faces the sky (as the boulders of clutter.js wear it), for standing stones and
// the rock about a mine's mouth
async function rockMaterial(contentBase) {
  const L = new THREE.TextureLoader(), G = `${contentBase}/core/assets/ground`;
  const [c, n, moss] = await Promise.all([L.loadAsync(`${G}/rock_color.webp`), L.loadAsync(`${G}/rock_normal.webp`), L.loadAsync(`${G}/moss_color.webp`)]);
  for (const t of [c, n, moss]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
  c.colorSpace = moss.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: c, normalMap: n, roughness: 0.95 });
  m.userData.meters = 1.67;
  m.onBeforeCompile = sh => {
    sh.uniforms.tMoss = { value: moss };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = normalize(mat3(modelMatrix) * objectNormal).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMoss; varying float vUp;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float moss = smoothstep(0.45, 0.8, vUp);
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.9, 0.92, 0.95), texture2D(tMoss, vMapUv * 1.7).rgb * vec3(0.8, 0.9, 0.7), moss * 0.85);`);
  };
  m.customProgramCacheKey = () => 'placerock';
  return m;
}
// What the props stand on (half sizes along their own x and z, [hx, hz, the middle's z in their own frame]; one number: a
// disc): nothing grows there. The bake's solids are its own; these are the same measures.
export const PROP_GROUND = { barrel: [0.4, 0.4], crate: [0.5, 0.5], cart: [1.05, 0.75], haystack: [1.1, 1.1], logpile: [1.45, 0.65],
  net_rack: [1.3, 0.25], crab_pot: 0.4,
  tent: [1.65, 1.8], wagon: [1.05, 2.9, -0.85], tower: [2.3, 2.3], mine_mouth: [4.6, 2.9, 1.9], standing_stone: 0.55, signpost: 0.22, banner: 0.18, stall: [1.45, 0.95], runestone: 0.7 };
const unknownProps = new Set();
function prop(p, M, seed) {
  const k = kit(), R = rng(seed);
  let extra = null, banner = null, net = false; const extras = [];
  switch (p.kind) {
    case 'bench':   // a thick plank on two split-log trestles
      k.box(1.9, 0.08, 0.38, M.planks, 0, 0.47, 0);
      k.box(1.86, 0.04, 0.02, M.timber, 0, 0.41, -0.17); k.box(1.86, 0.04, 0.02, M.timber, 0, 0.41, 0.17);   // (under the plank and inside its edge, not flush with it)
      for (const s of [-0.72, 0.72]) { k.log(0.12, M.bark, s, 0.2, -0.22, s, 0.2, 0.22, 8, M.ends); k.box(0.1, 0.22, 0.3, M.timber, s, 0.33, 0); }
      break;
    case 'crate': {   // planks and a frame of battens round every edge
      const s = 0.78;
      // (the uprights whole, the battens round top and bottom butt between them: at a corner no three lie in each other)
      k.box(s - 0.07, s - 0.07, s - 0.07, M.planks, 0, s / 2, 0);
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        k.box(0.07, s, 0.07, M.timber, a * (s / 2 - 0.03), s / 2, b * (s / 2 - 0.03));
        k.box(s - 0.13, 0.07, 0.07, M.timber, 0, s / 2 + a * (s / 2 - 0.035), b * (s / 2 - 0.03));
        k.box(0.07, 0.07, s - 0.13, M.timber, a * (s / 2 - 0.03), s / 2 + b * (s / 2 - 0.035), 0);
      }
      k.box(0.05, s * 1.3, 0.06, M.timber, 0, s / 2, s / 2 + 0.005, 0, 0, Math.PI / 4);   // (a slanting batten over one side, proud of the frame)
      break;
    }
    case 'barrel': barrelG(k, M, 0, 0, 0); break;
    case 'logpile':
      for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) {
        const z = (i - (3 - r) / 2) * 0.37, y = 0.18 + r * 0.31, rr = R(0.16, 0.19), sh = R(-0.12, 0.12);
        k.log(rr, M.bark, -1.3 + sh, y, z, 1.3 + sh, y, z, 9, M.ends);
      }
      for (const s of [-1, 1]) k.box(0.12, 1.1, 0.12, M.timber, 0.9 * s, 0.55, s * 0.85);   // stakes holding the pile
      break;
    case 'stump':
      k.put(latheG([[0.46, 0], [0.42, 0.06], [0.34, 0.16], [0.31, 0.4], [0.3, 0.58]], M.bark, 12), M.bark, 0, 0, 0);
      k.put(discG(0.3, M.ends, 12), M.ends, 0, 0.58, 0, -Math.PI / 2);
      if (p.axe) {   // the axe, bitten into the top
        const c = Math.cos(0.75), sn = Math.sin(0.75), s = 0.1 + 0.29;   // (the helve stands on the head's upper end: 0.58 long from there)
        k.box(0.04, 0.17, 0.2, M.iron, 0.05, 0.63, -0.08, -0.75);
        k.box(0.03, 0.05, 0.58, M.timber, 0.05, 0.63 + 0.032 * c + s * sn, -0.08 - 0.032 * sn + s * c, -0.75);
      }
      break;
    case 'haystack': {
      const prof = []; for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push([1.15 * Math.sqrt(Math.max(0, 1 - t * t)) * (1 + 0.04 * Math.sin(t * 25)) + 0.001, t * 1.5]); }
      k.put(latheG(prof, M.thatch, 14), M.thatch, 0, 0, 0);
      k.box(0.05, 1.4, 0.05, M.timber, 0, 1.6, 0);   // the pole through it
      break;
    }
    case 'cart': {   // old Gorm's cart: a slatted bed on two spoked wheels, the shafts down on the ground in front
      const BY = 0.96;
      k.box(2.2, 0.08, 1.2, M.planks, 0, BY, 0);
      for (const s of [-1, 1]) {
        k.box(2.4, 0.1, 0.1, M.timber, 0.05, BY - 0.09, s * 0.45);
        // (the stakes stand against the bed's edge, the side boards against the stakes inside, the tail board between the side boards)
        for (const y of [0.18, 0.4]) k.box(2.2, 0.1, 0.045, M.planks, 0, BY + y, s * 0.5775);
        for (const x of [-1.05, -0.35, 0.35, 1.05]) k.box(0.07, 0.54, 0.07, M.timber, x, BY + 0.23, s * 0.635);
      }
      k.box(0.045, 0.3, 1.11, M.planks, -1.08, BY + 0.19, 0);
      k.log(0.05, M.iron, 0.15, 0.55, -0.85, 0.15, 0.55, 0.85, 8);
      for (const s of [-1, 1]) {
        const z = s * 0.78;
        k.put(new THREE.TorusGeometry(0.5, 0.05, 6, 22), M.timber, 0.15, 0.55, z);
        k.put(new THREE.TorusGeometry(0.535, 0.018, 4, 26), M.iron, 0.15, 0.55, z);
        k.cyl(0.09, 0.09, 0.22, M.timber, 10, 0.15, 0.55, z, Math.PI / 2);
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; k.box(0.045, 0.44, 0.04, M.timber, 0.15 - Math.sin(a) * 0.27, 0.55 + Math.cos(a) * 0.27, z, 0, 0, a); }
        // the shafts: from the front of the bed down to the ground
        k.log(0.045, M.timber, 1.05, BY - 0.1, s * 0.42, 3.0, 0.06, s * 0.38, 7);
      }
      k.log(0.04, M.timber, 2.75, 0.17, -0.38, 2.75, 0.17, 0.38, 6);
      // a load at the back: sacks
      for (const [x, z, sc] of [[-0.75, -0.25, 1], [-0.7, 0.25, 0.9], [-0.35, 0, 0.85]])
        k.put(new THREE.SphereGeometry(0.3, 10, 8), M.sack, x, BY + 0.2 * sc + 0.04, z, 0, R(0, 3), 0, 1.05 * sc, 0.62 * sc, 0.8 * sc);
      break;
    }
    case 'lamppost':
      k.cyl(0.08, 0.06, 2.6, M.bark, 8, 0, 1.3, 0);
      k.box(0.5, 0.05, 0.05, M.bark, 0.22, 2.55, 0);
      k.log(0.025, M.bark, 0.05, 2.25, 0, 0.3, 2.53, 0, 5);
      { // a small iron lantern hanging from the arm: dark frame, warm glass inside
        const iron = M.iron;
        const glow = new THREE.MeshStandardMaterial({ color: 0x221508, emissive: 0xffa848, emissiveIntensity: 0 });
        k.put(new THREE.ConeGeometry(0.1, 0.08, 4), iron, 0.42, 2.36, 0, 0, Math.PI / 4);
        extra = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, 0.1), glow); extra.position.set(0.42, 2.25, 0); extra.userData.glass = glow;
        k.box(0.13, 0.02, 0.13, iron, 0.42, 2.18, 0);
        for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.box(0.012, 0.14, 0.012, iron, 0.42 + a * 0.055, 2.25, b * 0.055);
        k.cyl(0.004, 0.004, 0.12, iron, 4, 0.42, 2.46, 0);
      } break;
    case 'tent': {   // a ridge tent (the ridge along its own z, open at -z): cloth over a ridge pole on two posts, pitched to the ground, the front flaps tied back
      k.frame(0, 0, 0, Math.PI, () => {   // (built with its opening at +z; it opens at its own front, -z)
      const C = M.cloth(p.color || '#8a7a5c'), HW = 1.6, HL = 1.7, RY = 2.2, V = (x, y, z) => new THREE.Vector3(x, y, z);
      for (const s of [-1, 1])   // the two sides: they hang a little between ridge and hem, most between the posts
        k.put(clothG((u, v) => V(s * HW * v, RY * (1 - v) - 0.03 * v - 0.05 * Math.sin(Math.PI * v) * (0.6 + 0.4 * Math.cos(2 * Math.PI * (u - 0.5))), -HL + 2 * HL * u), 8, 6, 0.016, C, V(s, 0.7, 0)), C);
      k.put(clothG((u, v) => V((2 * u - 1) * HW * v, RY * (1 - v) - 0.03 * v, -HL), 4, 6, 0.016, C, V(0, 0, -1), true), C);   // the back
      for (const s of [-1, 1])   // the front: a flap to each side, drawn back along its slope
        k.put(clothG((u, v) => V(s * HW * v * (1 - u * (0.3 + 0.25 * v)), RY * (1 - v) - 0.03 * v, HL + 0.05 * u * Math.sin(Math.PI * v)), 2, 6, 0.016, C, V(0, 0, 1), true), C);
      for (const z of [-1, 1]) k.cyl(0.05, 0.045, RY + 0.3, M.timber, 7, 0, (RY - 0.1) / 2 - 0.15, z * (HL - 0.08));
      k.log(0.035, M.timber, 0, RY - 0.05, -HL + 0.02, 0, RY - 0.05, HL - 0.02, 6);
      for (const z of [-1, 1]) for (const x of [-1, 1]) {   // guy ropes from the ridge's ends to pegs
        k.log(0.012, M.sack, 0, RY - 0.02, z * HL, x * 0.9, 0.1, z * (HL + 0.75), 4);
        k.box(0.045, 0.36, 0.045, M.timber, x * 0.9, 0.08, z * (HL + 0.75), z * -0.45, 0, x * 0.3);
      }
      for (const x of [-1, 1]) for (const z of [-1.55, -0.52, 0.52, 1.55]) k.box(0.04, 0.26, 0.04, M.timber, x * (HW + 0.03), 0.05, z, 0, 0, x * -0.5);   // pegs along the hems
      // (hollow: who sleeps here lies along the ridge in its middle, and walks in and out through the open front)
      });
      break;
    }
    case 'banner':   // a pole with an arm; its cloth is hung by the place (it moves with the wind: bannerCloth)
      k.cyl(0.06, 0.045, 4.3, M.timber, 8, 0, 1.85, 0);
      k.put(new THREE.SphereGeometry(0.07, 8, 6), M.iron, 0, 4.03, 0);
      k.log(0.025, M.timber, -0.05, 3.82, 0, 0.86, 3.82, 0, 6);
      k.log(0.012, M.sack, 0, 3.98, 0, 0.84, 3.84, 0, 4);
      banner = p.color || '#7a2a2a';
      break;
    case 'signpost': {   // a post with an arm board for every line: each pointing where its sign says (signs: [[name, bearing]], 0 = +x, 90 = +z, in the world), else each turned 25 degrees further than the one above
      k.cyl(0.075, 0.06, 2.7, M.timber, 8, 0, 1.05, 0);
      k.put(new THREE.ConeGeometry(0.075, 0.12, 8), M.timber, 0, 2.46, 0);
      const texts = Array.isArray(p.text) ? p.text.slice(0, 6).map(String) : p.text ? [String(p.text)] : Array.isArray(p.signs) ? p.signs.slice(0, 6).map(e => String(Array.isArray(e) ? e[0] : e)) : [];
      texts.forEach((t, i) => {
        const sg = Array.isArray(p.signs) ? p.signs.find(e => Array.isArray(e) && String(e[0]) === t && Number.isFinite(e[1])) : null;
        const y = 2.2 - i * 0.27, ry = sg ? THREE.MathUtils.degToRad(-sg[1] - (p.rot || 0)) : THREE.MathUtils.degToRad(25 * i);
        k.frame(0, y, 0, ry, () => {
          k.box(1.05, 0.2, 0.035, M.planks, 0.5, 0, 0.096);
          k.box(0.1414, 0.1414, 0.03, M.planks, 1.025, 0, 0.096, 0, 0, Math.PI / 4);   // its point
          k.cyl(0.012, 0.012, 0.06, M.iron, 5, 0, 0, 0.1, Math.PI / 2);                // the nail's head
        });
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96; const x = cv.getContext('2d');
        let px = 58; x.font = `bold ${px}px Georgia, serif`;
        while (px > 20 && x.measureText(t).width > 480) { px -= 4; x.font = `bold ${px}px Georgia, serif`; }
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#20140a'; x.fillText(t, 256, 50);
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
        const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });   // (written on the board: drawn as lying on it at every distance)
        const arm = new THREE.Group(); arm.position.y = y; arm.rotation.y = ry;
        for (const s of [1, -1]) {   // read from both sides
          const w = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.176), mat); w.position.set(0.5, 0, 0.096 + s * 0.0185); if (s < 0) w.rotation.y = Math.PI; w.receiveShadow = true; arm.add(w);
        }
        extras.push(arm);
      });
      break;
    }
    case 'standing_stone': {   // an upright stone, weathered: the rock of the land (each its own shape, by where it stands)
      const h = Math.max(2, Math.min(4, Number(p.h) || 3)), sd = Math.abs(Math.floor((p.pos ? p.pos[0] * 7.3 + p.pos[1] * 13.1 : seed))) % 997 + 1;
      const g = rockGeometry(sd, 3, [0.5, h, 0.34]); g.computeBoundingBox(); const b = g.boundingBox;
      g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
      g.scale(0.9 / (b.max.x - b.min.x), (h + 0.35) / (b.max.y - b.min.y), 0.6 / (b.max.z - b.min.z));
      k.put(g, M.rock, 0, -0.35, 0, R(-0.05, 0.05), 0, R(-0.05, 0.05));
      break;
    }
    case 'wagon': {   // a covered wagon (its length along x, the drawbar in front): box on four spoked wheels, hoops, a cloth over them
      k.frame(0, 0, 0, Math.PI / 2, () => {   // (built along x; its length lies along its own z, the drawbar at its front, -z)
      const C = M.cloth(p.color || '#b9ab8c'), BY = 1.0, WR = 0.55, Y0 = BY + 0.53;
      for (const x of [-1.3, 1.3]) { k.log(0.05, M.iron, x, WR, -0.93, x, WR, 0.93, 8); for (const s of [-1, 1]) wheelK(k, M, x, WR, s * 0.9, WR); }
      for (const s of [-1, 1]) k.box(3.9, 0.12, 0.1, M.timber, 0, BY - 0.12, s * 0.5);   // the frame under the bed
      for (const x of [-1.3, 1.3]) k.box(0.14, 0.26, 1.5, M.timber, x, BY - 0.31, 0);    // bolsters on the axles
      k.box(4.0, 0.07, 1.5, M.planks, 0, BY - 0.02, 0);
      for (const s of [-1, 1]) {
        for (const y of [0.14, 0.4]) k.box(4.0, 0.24, 0.045, M.planks, 0, BY + y, s * 0.725);
        for (const x of [-1.9, -0.95, 0, 0.95, 1.9]) k.box(0.07, 0.5, 0.05, M.timber, x, BY + 0.23, s * 0.772);
      }
      k.box(0.045, 0.5, 1.4, M.planks, -1.975, BY + 0.27, 0);
      k.box(0.045, 0.3, 1.4, M.planks, 1.975, BY + 0.17, 0);
      k.box(0.34, 0.05, 1.5, M.planks, 1.86, BY + 0.6, 0);   // the driver's board
      for (const x of [-1.95, -0.975, 0, 0.975, 1.95]) k.put(new THREE.TorusGeometry(0.76, 0.022, 5, 14, Math.PI), M.timber, x * 0.985, Y0, 0, 0, Math.PI / 2, 0, 1, 1.33, 1);
      k.put(clothG((u, v) => { const th = Math.PI * v, r = 0.8 * (1 - 0.03 * Math.abs(Math.sin(Math.PI * 4 * u)));
        return new THREE.Vector3(-1.95 + 3.9 * u, Y0 + r * 1.33 * Math.sin(th), r * Math.cos(th)); }, 16, 12, 0.016, C, new THREE.Vector3(0, 1, 0)), C);
      k.log(0.05, M.timber, 2.0, BY - 0.15, 0, 3.7, 0.12, 0, 7);   // the drawbar, down on the ground
      k.log(0.035, M.timber, 3.55, 0.16, -0.5, 3.55, 0.16, 0.5, 6);
      for (const [x, z, sc] of [[-1.3, -0.3, 1], [-1.25, 0.3, 0.9], [-0.7, 0, 0.95], [0.2, -0.25, 0.85]])
        k.put(new THREE.SphereGeometry(0.3, 10, 8), M.sack, x, BY + 0.2 * sc + 0.03, z, 0, R(0, 3), 0, 1.05 * sc, 0.62 * sc, 0.8 * sc);
      });
      break;
    }
    case 'mine_mouth': {   // a timbered way into the rock (it opens towards +z): a dark recess 3 m deep, rock about and over it
      k.frame(0, 0, 0, Math.PI, () => {   // (built with its mouth at +z; a thing's own front is -z, as a house's door)
      const D = M.dark, Rk = M.rock, sd = Math.abs(Math.floor((p.pos ? p.pos[0] * 3.7 + p.pos[1] * 9.1 : seed))) % 991 + 1;
      k.box(2.72, 0.06, 2.96, M.planks, 0, 0.03, -1.48);
      // the rock about the way in: one body (an arch 3 m deep), the back wall behind it; the dark lining stands in it,
      // its sides beside the floor, its top on them, its back behind all three
      k.put(prismG([[-2.3, -0.5], [-1.4, -0.5], [-1.4, 2.6], [1.4, 2.6], [1.4, -0.5], [2.3, -0.5], [2.3, 3.4], [-2.3, 3.4]], 3.0, Rk), Rk, 0, 0, -1.5);
      k.box(4.6, 3.9, 0.4, Rk, 0, 1.45, -3.2);
      for (const s of [-1, 1]) k.box(0.04, 2.56, 2.96, D, s * 1.38, 1.28, -1.48);
      k.box(2.8, 0.04, 2.96, D, 0, 2.58, -1.48);
      k.box(2.8, 2.6, 0.04, D, 0, 1.3, -2.98);
      for (const s of [-1, 1]) k.put(rockGeometry(sd + (s > 0 ? 1 : 2), 3, [1.1, 3.4, 1.6]), Rk, s * 3.15, -0.4, -1.3);
      k.put(rockGeometry(sd + 3, 3, [2.6, 1.3, 1.5]), Rk, 0, 3.2, -1.5);
      k.put(rockGeometry(sd + 4, 3, [3.0, 3.6, 1.0]), Rk, 0, -0.4, -4.4);
      for (const [z, px, r, top] of [[0.2, 1.55, 0.16, 2.8], [-1.5, 1.2, 0.13, 2.32]]) {   // the timbering: a frame at the mouth, one within
        for (const s of [-1, 1]) {
          k.log(r, M.bark, s * px, -0.3, z, s * px, top, z, 9);
          k.log(r * 0.6, M.bark, s * px, top - 0.8, z, s * (px - 0.62), top - 0.06, z, 6);   // braces
        }
        k.log(r * 1.1, M.bark, -px - 0.4, top + r * 0.6, z, px + 0.4, top + r * 0.6, z, 9, M.ends);
      }
      });
      break;
    }
    case 'tower': {   // a timber watchtower: four legs, braced on every side, a railed floor at 6 m under a small thatch roof, a ladder
      k.frame(0, 0, 0, Math.PI, () => {   // (built with its front at +z; a thing's own front is -z, as a house's door)
      const L = 1.8, PY = 6, TOP = 8.3;
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.log(0.15, M.bark, a * L, -0.4, b * L, a * L, TOP, b * L, 9);
      for (const y of [2.9, 5.62, TOP - 0.1]) for (const s of [-1, 1]) { k.log(0.09, M.bark, -L - 0.2, y, s * L, L + 0.2, y, s * L, 7, M.ends); k.log(0.09, M.bark, s * L, y + 0.17, -L - 0.2, s * L, y + 0.17, L + 0.2, 7, M.ends); }
      for (const [y0, y1] of [[0.3, 2.75], [3.2, 5.45]]) for (const s of [-1, 1]) {   // crossed braces on every side (one outside the legs' line, one inside)
        k.log(0.065, M.bark, -L, y0, s * (L + 0.085), L, y1, s * (L + 0.085), 6); k.log(0.065, M.bark, L, y0, s * (L - 0.085), -L, y1, s * (L - 0.085), 6);
        k.log(0.065, M.bark, s * (L + 0.085), y0, -L, s * (L + 0.085), y1, L, 6); k.log(0.065, M.bark, s * (L - 0.085), y0, L, s * (L - 0.085), y1, -L, 6);
      }
      for (const z of [-0.9, 0, 0.9]) k.log(0.08, M.bark, -L - 0.35, PY - 0.14, z, L + 0.35, PY - 0.14, z, 7, M.ends);   // joists
      for (let i = 0; i < 11; i++) k.box(0.39, 0.06, 4.4, M.planks, -2.0 + 0.4 * i, PY - 0.03, 0);                      // the floor
      for (const y of [PY + 0.5, PY + 0.98]) {   // the rail: all round, open where the ladder comes up (the +z side's middle)
        for (const s of [-1, 1]) { k.log(0.05, M.bark, s * (L + 0.02), y, -L, s * (L + 0.02), y, L, 6); k.log(0.05, M.bark, s * 0.5, y, L + 0.02, s * L, y, L + 0.02, 6); }
        k.log(0.05, M.bark, -L, y, -L - 0.02, L, y, -L - 0.02, 6);
      }
      for (const s of [-1, 1]) {
        for (const t of [-1.2, -0.6, 0, 0.6, 1.2]) { k.box(0.05, 0.98, 0.05, M.timber, s * (L + 0.02), PY + 0.49, t); if (s < 0) k.box(0.05, 0.98, 0.05, M.timber, t, PY + 0.49, -L - 0.02); }
        for (const t of [0.5, 1.1]) k.box(0.05, 0.98, 0.05, M.timber, s * t, PY + 0.49, L + 0.02);
      }
      { // the roof: a low pyramid of thatch on the legs' tops
        const g = new THREE.ConeGeometry(3.3, 1.5, 4, 1), uv = g.attributes.uv, kk = K(M.thatch);
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 18.7 * kk, uv.getY(i) * 2.8 * kk);
        k.put(g, M.thatch, 0, TOP + 0.9, 0, 0, Math.PI / 4);
        k.cyl(0.05, 0.03, 0.5, M.timber, 6, 0, TOP + 1.85, 0);
      }
      for (const s of [-1, 1]) k.log(0.05, M.timber, s * 0.32, -0.1, L + 0.8, s * 0.32, PY + 1.0, L + 0.34, 6);   // the ladder, on the +z side
      for (let i = 1; i <= 20; i++) { const f = i / 21, y = -0.1 + f * (PY + 1.1), z = L + 0.8 - f * 0.46; if (y < PY + 0.9) k.log(0.025, M.timber, -0.32, y, z, 0.32, y, z, 5); }
      });
      break;
    }
    case 'boat': { const b = buildBoat(M, seed); b.userData.boat = true; return b; }   // a rowing boat (ship.js): afloat or drawn up, as the place has it
    case 'net_rack':   // three poles and a rail, a net hung over it to dry (its cloth is hung in the world: it moves with the wind)
      for (const x of [-1.15, 0, 1.15]) k.log(0.05, M.bark, x, -0.25, 0, x, 1.74, 0, 6, M.ends);
      k.log(0.04, M.timber, -1.3, 1.7, 0, 1.3, 1.7, 0, 6, M.ends);
      for (const x of [-1.15, 1.15]) k.log(0.03, M.timber, x, 0.05, -0.18, x, 1.1, 0, 5);
      net = true;
      break;
    case 'windmill': case 'rail_fence': return null;   // halls.js builds these (buildHalls)
    case 'crab_pot': {   // a pot of hoops and laths with a net over it
      if (!M.net) M.net = netMaterial();
      for (const z of [-0.33, 0, 0.33]) k.put(new THREE.TorusGeometry(0.33, 0.018, 5, 14, Math.PI), M.timber, 0, 0.03, z);
      for (const s of [-1, 1]) k.log(0.016, M.timber, s * 0.33, 0.04, -0.36, s * 0.33, 0.04, 0.36, 4);
      k.log(0.016, M.timber, 0, 0.36, -0.36, 0, 0.36, 0.36, 4);
      for (let x = -0.28; x <= 0.281; x += 0.14) k.box(0.08, 0.02, 0.74, M.planks, x, 0.02, 0);
      k.put(new THREE.CylinderGeometry(0.35, 0.35, 0.7, 10, 1, true, Math.PI / 2, Math.PI), M.net, 0, 0.03, 0, Math.PI / 2);   // (lying on the hoops and laths)
      k.log(0.012, M.sack, 0.1, 0.36, 0, 0.45, 0.02, 0.2, 4);
      break;
    }
    case 'stall': stall(k, M, R, p); break;                               // (shire.js)
    case 'runestone': for (const e of runestone(k, M, R, p)) extras.push(e); break;
    default:
      if (!unknownProps.has(p.kind)) { unknownProps.add(p.kind); console.warn('prop kind not known, left out:', p.kind); }
      return null;
  }
  const g = k.build();
  if (extra) { g.add(extra); g.userData.glass = extra.userData.glass; }
  for (const e of extras) g.add(e);
  if (banner) g.userData.banner = banner;
  if (net) g.userData.net = true;
  return g;
}

// ---------------------------------------------------------------------------------------------------- the well
function well(M, R) {
  const k = kit();
  // a round wall of dressed stones in courses (each course turned half a stone), a cap of flat slabs
  for (let c = 0; c < 3; c++) {
    const n = 14, y = 0.14 + c * 0.25;
    for (let i = 0; i < n; i++) {
      const a = (i + (c % 2) * 0.5) / n * Math.PI * 2;
      k.box(0.38, 0.23, 0.3, M.stone, Math.cos(a) * 0.86, y, Math.sin(a) * 0.86, R(-0.03, 0.03), -a + Math.PI / 2 + R(-0.05, 0.05), R(-0.03, 0.03), R(0.92, 1.05), 1, 1);
    }
  }
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; k.box(0.5, 0.09, 0.4, M.stone, Math.cos(a) * 0.88, 0.85 + (i % 2) * 0.012, Math.sin(a) * 0.88, 0, -a + Math.PI / 2, 0); }   // (every other slab a little higher: they overlap)
  k.put(cylG(0.72, 0.72, 1.6, M.stone, 16, true), M.stone, 0, 0.0, 0, 0, 0, 0, -1, 1, 1);   // mirrored: seen from inside
  // posts, the roof (two plank slopes and a ridge), the winch with its crank, the rope and the bucket
  for (const s of [-1, 1]) k.box(0.16, 2.5, 0.16, M.timber, s * 1.05, 1.25, 0);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) k.box(2.6, 0.04, 0.188, M.planks, 0, 2.5 - i * 0.19 * Math.sin(0.62), s * (0.1 + i * 0.19 * Math.cos(0.62)), s * 0.62, 0, 0);
  }
  k.log(0.08, M.timber, -1.35, 2.58, 0, 1.35, 2.58, 0, 8, M.ends);
  // (the winch at the height of one's chest; its crank is a thing of its own: it turns when someone draws water)
  k.log(0.09, M.timber, -1.0, 1.25, 0, 1.0, 1.25, 0, 10, M.ends);
  k.log(0.02, M.iron, 1.0, 1.25, 0, 1.18, 1.25, 0, 5);
  k.cyl(0.012, 0.012, 0.45, M.sack, 4, 0, 1.03, 0.09);
  barrelG(k, M, 0, 0.64, 0.09, 0.26, 0.15, true);
  k.put(new THREE.TorusGeometry(0.16, 0.008, 4, 12), M.iron, 0, 0.9, 0.09, 0, Math.PI / 2, 0);
  const g = k.build();
  const c = kit();
  c.box(0.04, 0.22, 0.04, M.iron, 0, 0.09, 0); c.log(0.022, M.timber, 0.02, 0.18, 0, 0.24, 0.18, 0, 6);
  const crank = c.build(); crank.position.set(1.16, 1.25, 0); crank.rotation.x = Math.PI;
  g.add(crank); g.userData.crank = crank;
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.72, 18), new THREE.MeshStandardMaterial({ color: 0x0a161c, roughness: 0.05, metalness: 0.1 }));
  water.rotation.x = -Math.PI / 2; water.position.y = 0.25; g.add(water);
  return g;
}

// ------------------------------------------------------------------------------------------------- the smithy
// local -z is the front (towards the village): the hearth against a stone back wall with a hood and a chimney,
// a lean-to of thatch on posts, the anvil on its stump, the quench tub, the bellows, tongs on the wall
function smithy(M, lights, R) {
  const g = new THREE.Group(), k = kit();
  k.box(2.1, 3.3, 0.45, M.stone, 0, 1.65, 1.15);
  for (let i = 0; i < 16; i++) k.put(stoneG(R(0.15, 0.22), M.stone), M.stone, R(-1.0, 1.0), R(0.1, 3.1), 0.93, R(0, 3), R(0, 3), R(0, 3), 1, 1, 0.5);
  k.box(1.7, 0.85, 1.15, M.stone, 0, 0.425, 0.4);
  for (let i = 0; i < 10; i++) k.put(stoneG(R(0.14, 0.2), M.stone), M.stone, R(-0.8, 0.8), R(0.1, 0.7), -0.18, R(0, 3), R(0, 3), R(0, 3), 1, 1, 0.5);
  k.box(1.75, 0.08, 1.2, M.stone, 0, 0.87, 0.4);
  k.put(cylG(0.95, 0.42, 0.8, M.stone, 4), M.stone, 0, 2.05, 0.55, 0, Math.PI / 4, 0, 1.25, 1, 0.75);
  k.box(0.62, 2.1, 0.62, M.stone, 0, 3.4, 0.95); k.box(0.78, 0.1, 0.78, M.stone, 0, 4.47, 0.95);
  // the lean-to
  for (const [x, z, h] of [[-2.0, -1.65, 2.5], [2.0, -1.65, 2.5], [-2.0, 1.2, 3.15], [2.0, 1.2, 3.15]]) k.box(0.17, h, 0.17, M.timber, x, h / 2, z);
  k.log(0.1, M.timber, -2.25, 2.48, -1.65, 2.25, 2.48, -1.65, 8, M.ends);
  const tilt = Math.atan2(3.15 - 2.5, 2.85);
  for (const x of [-2.0, 2.0]) k.log(0.08, M.timber, x, 2.45, -1.95, x, 3.2, 1.4, 7);
  k.put(boxG(4.7, 0.24, 3.8, M.thatch), M.thatch, 0, 2.92, -0.25, -tilt);
  k.put(boxG(4.8, 0.14, 0.5, M.thatch), M.thatch, 0, 2.6, -2.05, -tilt * 0.5);
  // anvil on a stump
  k.put(latheG([[0.34, 0], [0.3, 0.1], [0.28, 0.5]], M.bark, 12), M.bark, 0.6, 0, -0.9);
  k.put(discG(0.28, M.ends, 12), M.ends, 0.6, 0.5, -0.9, -Math.PI / 2);
  k.box(0.26, 0.1, 0.2, M.iron, 0.6, 0.55, -0.9); k.box(0.15, 0.13, 0.12, M.iron, 0.6, 0.66, -0.9);
  k.box(0.46, 0.14, 0.2, M.iron, 0.6, 0.79, -0.9);
  k.put(new THREE.ConeGeometry(0.075, 0.3, 8), M.iron, 0.98, 0.8, -0.9, 0, 0, -Math.PI / 2);
  // (the hammer is in the smith's hand)
  // quench tub, bellows, tongs and bars on the wall
  barrelG(k, M, -1.1, 0, -0.6, 0.55, 0.3, true);
  k.box(0.68, 0.16, 0.42, M.sack, -1.12, 0.98, 0.45, 0, 0, 0.12);
  k.box(0.7, 0.04, 0.44, M.timber, -1.12, 1.07, 0.45, 0, 0, 0.18);
  k.log(0.03, M.iron, -0.78, 0.95, 0.45, -0.55, 0.9, 0.45, 5);
  for (let i = 0; i < 4; i++) k.box(0.025, 0.55, 0.02, M.iron, 0.55 + i * 0.12, 1.7, 0.9, 0, 0, R(-0.1, 0.1));
  g.add(k.build());
  const tub = new THREE.Mesh(new THREE.CircleGeometry(0.31, 14), new THREE.MeshStandardMaterial({ color: 0x0a161c, roughness: 0.08 }));
  tub.rotation.x = -Math.PI / 2; tub.position.set(-1.1, 0.5, -0.6); g.add(tub);
  // the coals: glowing, a light over them
  const coals = new THREE.MeshStandardMaterial({ color: 0x1a0a05, emissive: 0xff4a10, emissiveIntensity: 1.6, roughness: 1 });
  const ck = kit(); for (let i = 0; i < 22; i++) ck.put(stoneG(R(0.06, 0.1), M.stone), coals, R(-0.5, 0.5), 0.92, R(0.1, 0.7), R(0, 3), R(0, 3), R(0, 3), 1, 0.6, 1);
  g.add(ck.build(false));
  const fl = new THREE.PointLight(0xff6a20, 6, 7, 2); fl.position.set(0, 1.4, 0.1); g.add(fl);
  const hl = halo(2.4, 0xff5a18, 0.3); hl.sp.position.set(0, 1.25, 0.3); g.add(hl.sp);
  lights.push({ kind: 'forge', always: true, light: fl, lightBase: 6, mat: coals, matBase: 1.6, halos: [hl], rows: [row(fl, 7, 0xff6a20, 6)] });
  return g;
}

function particles(n, kind) {
  const geo = new THREE.BufferGeometry(), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) seed[i] = (i * 0.618034) % 1;
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const spark = kind === 'spark';
  const mat = new THREE.ShaderMaterial({
    name: spark ? 'sparks' : 'smoke', transparent: true, depthWrite: false,
    blending: spark ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uT: { value: 0 }, uWind: { value: new THREE.Vector2(0.3, 0.1) }, uPx: { value: 1 }, uK: { value: 1 } },
    vertexShader: `uniform float uT, uPx, uK; uniform vec2 uWind; attribute float aSeed; varying float vA;
      void main() {
        float speed = ${spark ? '0.55 + 0.5 * fract(aSeed * 7.3)' : '0.09 + 0.05 * fract(aSeed * 3.7)'};
        float life = fract(uT * speed + aSeed);
        float a = aSeed * 40.0;
        vec3 p = vec3(cos(a), 0.0, sin(a)) * ${spark ? '(0.15 + 0.35 * life)' : '(0.1 + 0.9 * life)'};
        p.y = ${spark ? '0.5 + life * (1.8 + 2.0 * fract(aSeed * 13.1))' : '1.2 + life * 5.5'};
        p.xz += uWind * life * life * ${spark ? '1.5' : '4.0'};
        p.x += sin(uT * 3.0 + a) * 0.08 * life;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float size = ${spark ? '0.05 * (1.0 - life)' : '(0.6 + 2.2 * life)'};
        gl_PointSize = max(1.0, size * uPx / -mv.z);
        vA = ${spark ? '(1.0 - life) * step(0.04, life)' : 'smoothstep(0.0, 0.15, life) * (1.0 - life) * 0.22'} * uK;
      }`,
    fragmentShader: `varying float vA;
      void main() {
        vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0;
        if (r > 1.0) discard;
        ${spark ? 'gl_FragColor = vec4(vec3(1.0, 0.6, 0.2) * 2.0, vA * (1.0 - r));'
                : 'gl_FragColor = vec4(vec3(0.28, 0.27, 0.26), vA * (1.0 - r) * (1.0 - r));'}
      }`,
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = spark ? 5 : 6;
  return pts;
}
function campfire(M, lights, group, x, y, z, R) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  const k = kit();
  // a ring of field stones, an ash bed, charred logs leant together
  for (let i = 0; i < 13; i++) {
    const a = i / 13 * Math.PI * 2 + R(-0.1, 0.1), rr = 0.78 + R(-0.04, 0.05);
    k.put(stoneG(R(0.16, 0.23), M.stone), M.stone, Math.cos(a) * rr, 0.08, Math.sin(a) * rr, R(0, 3), R(0, 3), R(0, 3), 1.15, R(0.6, 0.85), 1.1);
  }
  k.put(discG(0.66, M.char, 16), M.char, 0, 0.03, 0, -Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2 + R(-0.2, 0.2);
    k.log(R(0.055, 0.075), M.char, Math.cos(a) * 0.55, 0.06, Math.sin(a) * 0.55, Math.cos(a) * 0.06, 0.62, Math.sin(a) * 0.06, 7, M.char);
  }
  g.add(k.build());
  // embers among the logs: glowing, they pulse with the fire
  const ember = new THREE.MeshStandardMaterial({ color: 0x150804, emissive: 0xff5a14, emissiveIntensity: 2, roughness: 1 });
  const ek = kit(); for (let i = 0; i < 16; i++) { const a = R(0, 6.3), rr = R(0, 0.38); ek.put(stoneG(R(0.04, 0.08), M.stone), ember, Math.cos(a) * rr, 0.07, Math.sin(a) * rr, R(0, 3), R(0, 3), R(0, 3), 1, 0.6, 1); }
  g.add(ek.build(false));
  // the flames: two sets of three crossed planes, an inner one smaller and brighter
  const mats = [];
  for (const [sz, hgt, sd] of [[1.15, 1.7, 0.13], [0.7, 1.15, 0.71]]) {
    const m = flameMaterial(sd); mats.push(m);
    const planes = [0, 1, 2].map(i => { const p = new THREE.PlaneGeometry(sz, hgt); p.translate(0, hgt / 2, 0); p.rotateY(i * Math.PI / 3 + sd); return p; });
    const mesh = new THREE.Mesh(mergeGeometries(planes), m); mesh.position.y = 0.08; mesh.renderOrder = 5; g.add(mesh);
  }
  const sparks = particles(36, 'spark'), smoke = particles(18, 'smoke');
  g.add(sparks); g.add(smoke);
  const light = new THREE.PointLight(0xff8a3a, 16, 16, 2); light.position.y = 1.0; light.castShadow = false; g.add(light);
  const hl = halo(5, 0xff8a3a, 0.35); hl.sp.position.y = 0.9; g.add(hl.sp);
  lights.push({ kind: 'fire', always: true, light, lightBase: 16, mat: ember, matBase: 2.0, halos: [hl], rows: [row(light, 16, 0xff8a3a, 16)] });
  group.add(g);
  return (t, renderer) => {
    for (const m of mats) m.uniforms.uT.value = t;
    const px = renderer ? renderer.domElement.height / (2 * Math.tan(Math.PI * 70 / 360)) : 600;
    for (const p of [sparks, smoke]) { p.material.uniforms.uT.value = t; p.material.uniforms.uPx.value = px; }
  };
}

// --------------------------------------------------------------------------------------------- loading a place
// One draw call per material for all of a place that stands still. Every house, fence and bench was a mesh of its
// own per material (a village: some 250 draw calls, and again for the shadow picture and the water's mirror); what
// does not move is joined into one mesh per material, in the place's own space. Left as they are: the doors'
// leaves (they swing), what is see-through or glows by blending (flames, panes), instanced things.
// Joined only within a cell of the land (MERGE_CELL metres, by where a piece stands): a joined mesh as wide as the
// world is drawn wherever one looks (nothing is left out by the view), and the game has places all over the land now.
// What hangs in an LOD (the town wall's near and far) is left alone: joined, it would leave the LOD empty and both
// its levels would be drawn always.
const MERGE_CELL = 64;
function mergeFixed(group, doors) {
  const moving = new Set();
  for (const d of doors) for (const l of d.leaves || []) l.g.traverse(o => moving.add(o));
  const sets = new Map(), throwers = new Map(), joined = [];   // (throwers: which side the sun sees of them, and the cell -> the joined meshes that throw a shadow)
  const mid = new THREE.Vector3(), cellOf = (o) => {
    const ge = o.geometry; if (!ge.boundingBox) ge.computeBoundingBox();
    ge.boundingBox.getCenter(mid).applyMatrix4(o.matrixWorld);
    return Math.floor(mid.x / MERGE_CELL) + ',' + Math.floor(mid.z / MERGE_CELL);
  };
  group.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || moving.has(o) || o.renderOrder || !o.visible) return;
    const m = o.material, ge = o.geometry;
    if (!m || Array.isArray(m) || m.transparent || m.blending !== THREE.NormalBlending) return;
    if (!ge.attributes.position || Object.keys(ge.morphAttributes).length) return;
    for (let q = o.parent; q && q !== group; q = q.parent) if (!q.visible || q.isLOD) return;
    const key = [m.uuid, o.castShadow, o.receiveShadow, !!ge.index, Object.keys(ge.attributes).sort().join(), cellOf(o)].join('|');
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(o);
  });
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    const parts = list.map(o => o.geometry.clone().applyMatrix4(o.matrixWorld));
    let merged = null;
    try { merged = mergeGeometries(parts); } catch (e) { merged = null; }
    for (const g of parts) g.dispose();
    if (!merged) continue;                       // parts that do not fit together stay as they were
    const mesh = new THREE.Mesh(merged, list[0].material);
    mesh.castShadow = list[0].castShadow; mesh.receiveShadow = list[0].receiveShadow; mesh.matrixAutoUpdate = false;
    for (const o of list) o.parent.remove(o);
    group.add(mesh); mesh.updateMatrixWorld(true); joined.push(mesh);
    const m = mesh.material;
    if (mesh.castShadow && !m.alphaTest && !mesh.customDepthMaterial) {
      const side = m.shadowSide ?? m.side, tk = side + '|' + cellOf(mesh);
      if (!throwers.has(tk)) throwers.set(tk, []);
      throwers.get(tk).push(mesh);
    }
  }
  // The shadow picture asks for the shape alone, not for what a thing is made of: all that was joined above throws
  // its shadow as one mesh (one for each side the sun may see), instead of one draw call per material there too.
  // It is shown for the shadow picture alone (shadowPass, as the trees' throwers: flora.js); not drawn into the
  // picture or the mirror, where it would write nothing.
  const shades = [];
  for (const list of throwers.values()) {
    if (list.length < 2) continue;
    const side = list[0].material.shadowSide ?? list[0].material.side;
    const parts = list.map(o => { const g = new THREE.BufferGeometry(), p = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
      g.setAttribute('position', p.attributes.position.clone()); if (p !== o.geometry) p.dispose(); return g; });
    let merged = null;
    try { merged = mergeGeometries(parts); } catch (e) { merged = null; }
    for (const g of parts) g.dispose();
    if (!merged) continue;
    const shade = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ name: 'shade', colorWrite: false, depthWrite: false, side, shadowSide: list[0].material.shadowSide ?? null }));
    shade.castShadow = true; shade.matrixAutoUpdate = false;
    for (const o of list) o.castShadow = false;
    group.add(shade); shade.updateMatrixWorld(true);
    shade.visible = false; shades.push(shade);
  }
  // and the joined meshes of a cell, whatever their material, into one (atlas.js: the pictures in texture arrays)
  try { joinMaterials(group, joined, cellOf); } catch (e) { console.warn('places: materials not joined', e); }
  return shades;
}

// --------------------------------------------------------------------------------------------- out of sight
// A thing too small to be seen from where the eye is, is not drawn at all: not into the picture, not into the
// shadow, not into the water's mirror (all of them draw layer 0 only; the thing is put on layer 31 meanwhile).
// It goes beyond SIGHT_K times its size (the radius of its hull), at least SIGHT_MIN metres off: a cup 120 m, a
// barrel 70 m.., a joined cell of a place (tens of metres) never. What glows (windows, fires, halos) is seen from
// farther at night: at least SIGHT_GLOW. Its own visible flag is left alone (candles, flames and windows switch that
// themselves); the places' things stand still (doors and flames move a little, within their hull).
// The water's mirror (half the picture's size, rippled) shows the small sooner: beyond MIRROR_K times its size (at
// least MIRROR_MIN off) a thing is on layer SIGHT_MAIN only, which the picture's camera sees (and so the shadow),
// the mirror's not. Nothing is ever looked for along a ray this far off (no raycaster here: layer 0 near the eye).
const SIGHT_K = 120, SIGHT_MIN = 60, SIGHT_GLOW = 450, SIGHT_OFF = 31;
export const SIGHT_MAIN = 30;
const MIRROR_K = 40, MIRROR_MIN = 40;
// a fire's sparks and smoke: [as far as the picture shows them, as far as the mirror does] (metres)
const PARTICLES = { sparks: [90, 40], smoke: [450, 150] };
function sightCull(group) {
  const list = [], c = new THREE.Vector3(), s = new THREE.Vector3();
  group.updateMatrixWorld(true);
  group.traverse(o => {
    if (!(o.isMesh || o.isSprite || o.isPoints)) return;
    // a fire's sparks and smoke (drawn without a hull: they rise out of it): sparks are seen near, smoke from afar
    if (o.frustumCulled === false) {
      const n = o.isPoints && o.material && o.material.name, d = n === 'sparks' ? PARTICLES.sparks : n === 'smoke' ? PARTICLES.smoke : null;
      if (!d) return;
      o.getWorldPosition(c);
      list.push({ o, x: c.x, y: c.y, z: c.z, f2: d[0] * d[0], m2: d[1] * d[1], state: 0 });
      return;
    }
    let r;
    if (o.isSprite) { o.getWorldPosition(c); s.setFromMatrixScale(o.matrixWorld); r = Math.max(s.x, s.y) / 2; }
    else {
      const b = o.isInstancedMesh ? (o.computeBoundingSphere(), o.boundingSphere) : (o.geometry.boundingSphere || (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere));
      c.copy(b.center).applyMatrix4(o.matrixWorld); r = b.radius * o.matrixWorld.getMaxScaleOnAxis();
    }
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    const glows = o.isSprite || o.isPoints || (m && (m.blending === THREE.AdditiveBlending || (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.05) || /fire|flame|ember|glow/i.test(m.name || '')));
    const far = Math.max(SIGHT_MIN, r * SIGHT_K, glows ? SIGHT_GLOW : 0);
    if (!(far < 3000)) return;   // seen from anywhere one can see it from (and a hull that is not a number)
    const mir = Math.min(far, Math.max(MIRROR_MIN, r * MIRROR_K, glows ? SIGHT_GLOW : 0));
    list.push({ o, x: c.x, y: c.y, z: c.z, f2: far * far, m2: mir * mir, state: 0 });
    if (o.castShadow) shadowWhereSeen(o, c, r);   // seen.js: no shadow from what stands behind the camera
  });
  let i = 0;
  const step = Math.ceil(list.length / 8);   // a slice each frame: the whole list in 8 frames
  return {
    count: list.length,
    update(eye) {
      for (let k = 0; k < step && list.length; k++, i = (i + 1) % list.length) {
        const e = list[i], dx = e.x - eye.x, dy = e.y - eye.y, dz = e.z - eye.z, d2 = dx * dx + dy * dy + dz * dz;
        const state = d2 > e.f2 ? 2 : d2 > e.m2 ? 1 : 0;   // 0 everywhere, 1 not in the mirror, 2 nowhere
        if (state !== e.state) { e.state = state; e.o.layers.set(state === 2 ? SIGHT_OFF : state === 1 ? SIGHT_MAIN : 0); }
      }
    },
    get hidden() { let n = 0; for (const e of list) if (e.state === 2) n++; return n; },
    get unmirrored() { let n = 0; for (const e of list) if (e.state === 1) n++; return n; },
  };
}

export async function loadPlaces(contentBase, ground, scene, say = () => {}) {
  say('Raising the places…');
  const wellCranks = [];
  // every place of the game (places/index.json: {"places": [ids]}); a game without that list has Blockshire alone
  let list = ['blockshire'];
  try { const r = await fetch(`${contentBase}/core/places/index.json`); if (r.ok) { const j = await r.json(); if (j && Array.isArray(j.places) && j.places.length) list = j.places.map(String); } } catch (e) { /* no list */ }
  const levels = createLevels(ground);   // floors over and under the land, holes in it (levels.js)
  const masks = [];                      // where nothing grows, one picture a place
  const B = `${contentBase}/core/assets/building`;
  const [timber, planks, thatch, stone, bark, plaster] = await Promise.all([
    material(B, 'timber', 1.6, { color: new THREE.Color(1.55, 1.42, 1.25) }), material(B, 'planks', 1.4, { color: new THREE.Color(1.5, 1.38, 1.2) }),
    material(B, 'thatch', 2.0, { roughness: 1, color: new THREE.Color(1.9, 1.55, 1.0) }),
    material(B, 'stone', 1.6, { color: new THREE.Color(1.35, 1.32, 1.28) }), material(B, 'bark', 1.2, { color: new THREE.Color(1.35, 1.3, 1.2) }),
    material(B, 'plaster', 2.0, { color: new THREE.Color(0.95, 0.85, 0.7), roughness: 1 })]);
  let M = {
    timber, planks, thatch, stone, bark, plaster, walls: planks,
    ends: tinted(timber, new THREE.Color(2.1, 1.75, 1.3)),                                           // end grain of cut logs
    char: tinted(bark, new THREE.Color(0.22, 0.19, 0.17), { roughness: 1 }),                          // charred wood
    iron: new THREE.MeshStandardMaterial({ color: 0x2a2a2d, roughness: 0.55, metalness: 0.75 }),
    sack: tinted(plaster, new THREE.Color(1.25, 1.08, 0.82), { roughness: 1 }),                       // sackcloth, rope, leather
    dark: tinted(stone, new THREE.Color(0.3, 0.29, 0.28), { roughness: 1 }),                          // rock where no day comes (a mine's mouth)
    rock: stone,                                                                                      // (the land's rock, once a place needs it: rockMaterial)
  };
  // cloth of a colour (tents, wagon covers, banners): the plaster's weave, dyed; one material a colour
  const cloths = new Map(), banners = new Map();
  M.cloth = (color) => {
    if (!cloths.has(color)) { let c; try { c = new THREE.Color(color); } catch (e) { c = new THREE.Color('#8a7a5c'); } cloths.set(color, tinted(plaster, c.multiplyScalar(2.2), { roughness: 1 })); }
    return cloths.get(color);
  };
  let rockLoaded = false;
  const M0 = M; let MC;   // the materials from the pictures; those from code (matter.js), made when the first place asks for them
  const group = new THREE.Group(); scene.add(group);
  const lights = [], tickers = [], solids = [], npcs = [], doors = [], rooms = [], candles = [], dummies = [], benches = [];   // rooms: the houses' insides
  const ships = [], floaters = []; let seaAt = null, netMat = null, shipT = 0;   // the ships (ship.js); boats afloat; how high the sea stands at a spot (water.js)
  const seats = [], stores = [], clips = {};   // where one may sit; where things are set down; how long the clips of sitting take
  let fixed = [];   // the solids that never change; solids = these + the doors that are shut
  // a solid of a place file: [cx, cz, hx, hz, deg, height] (optionally a seventh, [lo, hi]) or {box: [...], y: [lo, hi]};
  // with y (heights in the world) it stands only between them: kept as its seventh and eighth number
  const solidOf = (s, ox, oz) => {
    const a = Array.isArray(s) ? s : s && (s.box || s.solid); if (!Array.isArray(a) || a.length < 4) return null;
    const yr = Array.isArray(s) ? (Array.isArray(s[6]) ? s[6] : null) : s.y;
    const o = [a[0] + ox, a[1] + oz, a[2], a[3], a[4] || 0, typeof a[5] === 'number' ? a[5] : 3];
    if (Array.isArray(yr) && yr.length >= 2) { o[6] = Math.min(yr[0], yr[1]); o[7] = Math.max(yr[0], yr[1]); }
    else if (Array.isArray(s) && typeof a[5] === 'number' && a[5] > 0) {
      // only its height (the user 2026-12-13: walls were in the way of flyers far above them): from a metre under
      // the lowest ground under it to its height over the highest (its corners and middle); as the house's places.rs
      const r = THREE.MathUtils.degToRad(o[4]), c = Math.cos(r), sn = Math.sin(r); let lo = Infinity, hi = -Infinity;
      for (const [u, v] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const lx = u * o[2], lz = v * o[3], h = ground.height(o[0] + lx * c + lz * sn, o[1] - lx * sn + lz * c);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      o[6] = lo - 1; o[7] = hi + Math.max(0.5, a[5]);   // (a low one, a fire pit's ring: in the way as ever)
    }
    return o;
  };
  for (const id of list) {
    let p = null;
    try { const r = await fetch(`${contentBase}/core/places/${id}.json`); if (r.ok) p = completePlace(await r.json(), { G: ground.planHeight, sea: ground.meta.sea }); } catch (e) { console.warn('place', id, e); p = null; }
    if (!p) { console.warn('place not there:', id); continue; }
    if (p.matter === 'code' && MC === undefined) { MC = codeMaterials(); if (MC && rockLoaded) MC.rock = M0.rock; }
    M = (p.matter === 'code' && MC) || M0;
    const bare = [];   // where no grass grows: [cx, cz, hx, hz, deg] boxes and [cx, cz, r] discs
    if (!rockLoaded && (p.props || []).some(q => q && (q.kind === 'standing_stone' || q.kind === 'mine_mouth'))) {
      rockLoaded = true;
      try { M0.rock = await rockMaterial(contentBase); if (MC) MC.rock = M0.rock; } catch (e) { console.warn('rock material', e); }
    }
    const [ox, oz] = p.origin || [0, 0];
    levels.add(p, ox, oz);
    for (const h of Array.isArray(p.holes) ? p.holes : []) if (Array.isArray(h) && h.length >= 4)   // nothing grows over a hole
      bare.push([(h[0] + h[2]) / 2 + ox, (h[1] + h[3]) / 2 + oz, Math.abs(h[2] - h[0]) / 2 + 0.3, Math.abs(h[3] - h[1]) / 2 + 0.3, 0]);
    // what a place is built of beyond huts and props: plain blocks of its materials ({box: [cx, cz, hx, hz, deg],
    // y: [lo, hi] in the world, mat}): a deck's planks, a hall's rock; seen only (what stops one is in solids, floors)
    if (Array.isArray(p.blocks) && p.blocks.length) {
      const k = kit();
      for (const b of p.blocks) {
        const a = b && b.box, yr = b && b.y; if (!Array.isArray(a) || !Array.isArray(yr)) continue;
        const m = M[b.mat] || M.planks, lo = Math.min(yr[0], yr[1]), hi = Math.max(yr[0], yr[1]);
        k.put(boxG(a[2] * 2, hi - lo, a[3] * 2, m), m, a[0] + ox, (lo + hi) / 2, a[1] + oz, 0, THREE.MathUtils.degToRad(a[4] || 0), 0);
        bare.push([a[0] + ox, a[1] + oz, a[2] + 0.15, a[3] + 0.15, a[4] || 0]);   // nothing grows under or through it
      }
      const o = k.build ? k.build() : null; if (o) group.add(o);
    }
    if (p.shire) { try { const k = kit(); buildShire(p, ox, oz, M, ground, k, bare, rng(733)); if (!k.empty) group.add(k.build()); } catch (e) { console.warn('shire', p.id, e); } }
    ground.paintEarth && ground.paintEarth(p.paths, ox, oz);
    try { buildCity(p, ox, oz, M, lights, ground, group, bare, tickers, (o, col) => { if (!banners.has(col)) banners.set(col, bannerMaterial(M.cloth(col))); group.add(bannerCloth(o, banners.get(col))); }); } catch (e) { console.warn('city', p.id, e); }   // city.js
    try { const hs = { solids: [], bare, tickers }; buildHalls(p, ox, oz, M, lights, ground, group, scene, hs); for (const o of hs.solids) fixed.push(o); } catch (e) { console.warn('halls', p.id, e); }   // halls.js: town hall, guild, stables, windmill, rail fence
    try { const cs = { solids: [], bare }; buildCave(p, ox, oz, contentBase, ground, scene, cs); for (const o of cs.solids) fixed.push(o); } catch (e) { console.warn('cave', p.id, e); }   // cave.js: the rock of a place's cave, built when one comes near
    // piers: boards on piles out over the water (what one walks on there is in the place's floors)
    if (Array.isArray(p.docks) && p.docks.length) {
      const k = kit();
      for (const d of p.docks) if (d && Array.isArray(d.rect) && typeof d.y === 'number') { try { bare.push(buildDock(d, ox, oz, M, ground, k)); } catch (e) { console.warn('dock', d.id, e); } }
      if (!k.empty) group.add(k.build());
    }
    // a ship lying there (it moves on the water: no part of the place's one fixed piece)
    if (p.ship && Array.isArray(p.ship.at)) {
      try {
        const s = buildShip(p.ship, p, ox, oz, M, lights, ground);
        scene.add(s.group); scene.add(s.extras); s.group.updateMatrixWorld(true); ships.push(s);
        for (const o of s.solids) fixed.push(o);
      } catch (e) { console.warn('ship', p.id, e); }
    }
    // trading cogs at anchor off the harbour (cog.js): they ride the waves with the boats (floaters), only seen from outside
    for (const a of Array.isArray(p.anchored) ? p.anchored : []) if (a && Array.isArray(a.at)) {
      try { const c = buildCog(a, ox, oz, M, lights, ground); scene.add(c.group); floaters.push(c.floater); } catch (e) { console.warn('cog', p.id, e); }
    }
    (p.huts || []).forEach((h, i) => {
      const x = ox + h.pos[0], z = oz + h.pos[1];
      const pd = h.porch ? (Array.isArray(h.porch) ? h.porch[1] : 1.9) + 0.4 : 0;   // a porch: no grass under it either
      bare.push([x, z, h.size[0] / 2 + 0.5, h.size[1] / 2 + 0.5 + pd, h.rot || 0]);
      const hs = house(h, M, lights, 101 + i * 17), o = hs.group;
      o.position.set(x, ground.height(x, z) - 0.04, z); o.rotation.y = THREE.MathUtils.degToRad(h.rot || 0); group.add(o);
      for (const f of hs.tickers) tickers.push(f);
      for (const c of hs.candles) candles.push({ ...c, house: o });
      rooms.push({ x, z, c: Math.cos(o.rotation.y), s: Math.sin(o.rotation.y), hw: h.size[0] / 2 - 0.15, hd: h.size[1] / 2 - 0.1, door: hs.door });
      const dd = (p.doors || []).find(e => e.id === hs.door.id);
      if (dd && hs.door.id) doors.push(Object.assign(hs.door, { y: o.position.y + hs.door.mid, at: [dd.at[0] + ox, dd.at[1] + oz], solid: [dd.solid[0] + ox, dd.solid[1] + oz, dd.solid[2], dd.solid[3], dd.solid[4], dd.solid[5]] }));   // the same door the house (and its shelter) knows
    });
    if (p.fence) {
      const f = p.fence;
      const gates = (f.gates || [{ side: 's', at: f.gate || [0, 0], main: true }]).map(g => ({ ...g, at: (g.side === 'n' || g.side === 's') ? [g.at[0] + ox, g.at[1] + ox] : [g.at[0] + oz, g.at[1] + oz] }));
      palisade({ ...f, rect: [f.rect[0] + ox, f.rect[1] + oz, f.rect[2] + ox, f.rect[3] + oz], gates }, ground, M, group, lights);
    }
    if (p.well) {
      const [x, z] = [ox + p.well.pos[0], oz + p.well.pos[1]];
      bare.push([x, z, 1.3]);
      const o = well(M, rng(7)); if (o.userData.crank) wellCranks.push(o.userData.crank); o.position.set(x, ground.height(x, z) - 0.03, z); o.rotation.y = THREE.MathUtils.degToRad(p.well.rot || 30); group.add(o);
    }
    if (p.forge) {
      const [x, z] = [ox + p.forge.pos[0], oz + p.forge.pos[1]];
      bare.push([x, z, 2.4, 2.1, p.forge.rot || 0]);
      const o = smithy(M, lights, rng(11)); o.position.set(x, ground.height(x, z) - 0.03, z); o.rotation.y = THREE.MathUtils.degToRad(p.forge.rot || 0); group.add(o);
    }
    if (p.fire) { const [x, z] = [ox + p.fire.pos[0], oz + p.fire.pos[1]]; bare.push([x, z, 1.15]); tickers.push(campfire(M, lights, group, x, ground.height(x, z), z, rng(5))); }
    (p.props || []).forEach((pr, i) => {
      const o = prop(pr, M, 300 + i * 13); if (!o) return;
      const [x, z] = [ox + pr.pos[0], oz + pr.pos[1]];
      o.position.set(x, ground.height(x, z), z); o.rotation.y = THREE.MathUtils.degToRad(pr.rot || 0); group.add(o);
      const G = PROP_GROUND[pr.kind];
      if (typeof G === 'number') bare.push([x, z, G]);
      else if (G) { const a = o.rotation.y, lz = G[2] || 0; bare.push([x + lz * Math.sin(a), z + lz * Math.cos(a), G[0], G[1], pr.rot || 0]); }
      if (o.userData.boat) {   // afloat where there is water under it (it rides the waves: update), else drawn up on the sand, lying on its bilge
        const sl = ground.meta.sea;
        if (ground.height(x, z) < sl - 0.12) { group.remove(o); scene.add(o); o.rotation.order = 'YXZ'; o.position.y = sl; floaters.push({ o, x, z, yaw: o.rotation.y, a: 0, b: 0 }); }
        else { o.rotation.order = 'YXZ'; o.position.y = ground.height(x, z) + 0.2; o.rotation.z = 0.24; bare.push([x, z, 0.9, 2.3, pr.rot || 0]); }
      }
      if (o.userData.net) { if (!netMat) netMat = bannerMaterial(netMaterial()); group.add(netCloth(o, netMat)); }
      if (o.userData.banner) {   // its cloth, hung in the world (it moves with the wind)
        const col = o.userData.banner;
        if (!banners.has(col)) banners.set(col, bannerMaterial(M.cloth(col)));
        group.add(bannerCloth(o, banners.get(col)));
      }
      if (pr.kind === 'lamppost') {
        const l = new THREE.PointLight(0xffb050, 0, 10, 2); const r = (pr.rot || 0) * Math.PI / 180; l.position.set(x + 0.42 * Math.cos(r), ground.height(x, z) + 2.2, z - 0.42 * Math.sin(r)); group.add(l);
        const hl = halo(1.7, 0xffb050, 0.55); hl.sp.position.set(l.position.x, l.position.y + 0.05, l.position.z); group.add(hl.sp);
        lights.push({ kind: 'lamp', light: l, lightBase: 4, mat: o.userData.glass, matBase: 1.6, halos: [hl], rows: [row(l, 10, 0xffb050, 4)] });
      }
    });
    for (const s of p.solids || []) { const o = solidOf(s, ox, oz); if (o) fixed.push(o); }
    for (const n of p.npcs || []) npcs.push({ ...n, place: p.id, x: ox + n.pos[0], z: oz + n.pos[1] });
    for (const n of p.guards || []) npcs.push({ ...n, place: p.id, role: n.role || 'guard', x: ox + n.pos[0], z: oz + n.pos[1] });
    if (p.priest) npcs.push({ ...p.priest, place: p.id, role: p.priest.role || 'priest', x: ox + p.priest.pos[0], z: oz + p.priest.pos[1] });
    // seats: yaw is where the one sitting faces (a villager's yaw); y the seat's top (the clips' seat is 0.5 m high)
    for (const s of p.seats || []) if (s.at) {
      const x = ox + s.at[0], z = oz + s.at[1], lift = s.lift || 0;
      seats.push({ id: s.id, x, z, yaw: s.yaw || 0, lift, open: !!s.open, y: (typeof s.y === 'number' ? s.y : ground.height(x, z)) + lift + 0.5 });   // (y: the floor it stands on, if not the land)
    }
    // practice dummies (fight.js draws them; they sway, so they are no part of the place's one fixed piece): each a
    // post one walks round, bare earth about it
    // benches: what stands in the place already (the smithy's anvil ...), marked as a place to craft at: only a target
    for (const b of p.benches || []) if (b.at) {
      const x = ox + b.at[0], z = oz + b.at[1];
      benches.push({ id: b.id, kind: b.kind, x, z, y: typeof b.y === 'number' ? b.y : ground.height(x, z) });
    }
    for (const d of p.dummies || []) if (d.at) {
      const x = ox + d.at[0], z = oz + d.at[1];
      dummies.push({ id: d.id, x, z, y: ground.height(x, z), yaw: d.yaw || 0 });
      fixed.push([x, z, 0.2, 0.2, THREE.MathUtils.radToDeg(d.yaw || 0)]);
      bare.push([x, z, 0.45]);
    }
    for (const s of p.stores || []) if (s.at) stores.push({ id: s.id, kind: s.kind, x: ox + s.at[0], z: oz + s.at[1] });
    Object.assign(clips, p.clips || {});
    const m = grassMask(bare); if (m) masks.push(m);
  }
  ground.setHoles && ground.setHoles(levels.holes);
  // the places' pictures of where nothing grows, as one: at(x, z) asks them all; near(x, z) is the one about a spot
  // (the grass reads one picture at a time: the nearest place's)
  const inMask = (m, x, z) => { const i = Math.floor((x - m.x0) / m.res), j = Math.floor((z - m.z0) / m.res); return i >= 0 && j >= 0 && i < m.w && j < m.h && m.data[j * m.w + i] > 0; };
  const mask = masks.length ? {
    tiles: masks,
    at(x, z) { for (const m of masks) if (inMask(m, x, z)) return true; return false; },
    near(x, z) {
      let best = masks[0], bd = Infinity;
      for (const m of masks) { const dx = Math.max(m.x0 - x, 0, x - (m.x0 + m.w * m.res)), dz = Math.max(m.z0 - z, 0, z - (m.z0 + m.h * m.res)), d = dx * dx + dz * dz; if (d < bd) { bd = d; best = m; } }
      return best;
    },
  } : null;
  // nothing of a place moves (but doors and fires, which do so themselves): no matrix work each frame
  group.updateMatrixWorld(true);
  const shades = mergeFixed(group, doors);
  let shadeOn = false;
  const sight = sightCull(group);   // what is too small to be seen from the eye is not drawn (after the joining: the joined go by their own size)
  // where the lights stand, for lamps.js; each source its own moment to be lit (lanterns first) and its own flicker
  for (const c of candles) c.world = c.house.localToWorld(c.at.clone());
  const rows = [];
  lights.forEach((s, i) => {
    s.ph = (Math.sin(i * 91.7 + 3.1) * 43758.5453) % 1; s.ph = Math.abs(s.ph);
    s.th = s.kind === 'lamp' || s.kind === 'torch' ? 0.12 + 0.22 * s.ph : 0.05 + 0.4 * s.ph;
    s.bed = 0.6 + 1.8 * s.ph;   // the hour the people of this hut go to bed
    for (const r of s.rows || []) { r.pos = r.anchor.getWorldPosition(new THREE.Vector3()); rows.push(r); }
  });
  lamps.place(rows);
  const flicker = (s, t) => {
    const p = s.ph * 40;
    switch (s.kind) {
      case 'fire': return 1 + Math.sin(t * 11 + p) * 0.15 + Math.sin(t * 27 + p) * 0.07;
      case 'torch': return 1 + Math.sin(t * 13 + p) * 0.12 + Math.sin(t * 31 + p) * 0.08;
      case 'forge': return 1 + Math.sin(t * 2.3 + p) * 0.08;
      case 'window': return 1 + Math.sin(t * 3.1 + p) * 0.05 + Math.sin(t * 11 + p) * 0.03;
      default: return 1 + Math.sin(t * 7 + p) * 0.03;
    }
  };
  let renderer = null, lastT = 0;
  // solids as one list the player keeps (its contents change when doors open and shut)
  const refit = () => { solids.length = 0; solids.push(...fixed); for (const d of doors) if (!d.open) solids.push(d.solid); };
  refit();
  return {
    solids, npcs, doors, seats, stores, dummies, clips, mask, levels, ids: list, ships, sight, benches,
    /** how high the sea stands over its level at a spot now (water.js): what floats rides on it */
    setSea(fn) { seaAt = fn; },
    /** the bench the camera looks at (the sight line within 0.6 m of a point 0.8 m above its place), within reach, or null */
    benchAimed(cam, reach = 3.5) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      let best = null, bs = 0.6;
      for (const b of benches) {
        const vx = b.x - cam.position.x, vy = b.y + 0.8 - cam.position.y, vz = b.z - cam.position.z;
        if (Math.hypot(vx, vz) > reach) continue;
        const along = vx * f.x + vy * f.y + vz * f.z; if (along <= 0.1) continue;
        const off = Math.sqrt(Math.max(0, vx * vx + vy * vy + vz * vz - along * along));
        if (off < bs) { bs = off; best = b; }
      }
      return best;
    },
    /** the practice dummy the camera looks at (the crosshair on its body or head), within reach, or null */
    dummyAimed(cam, reach = 3) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      let best = null, bs = 1;
      for (const d of dummies) {
        const vx = d.x - cam.position.x, vz = d.z - cam.position.z;
        if (Math.hypot(vx, vz) > reach) continue;
        // how far the line of sight passes its post between waist and head (0.78 .. 1.74 m), in its widths (0.22 m)
        const fh = Math.hypot(f.x, f.z); if (fh < 1e-3) continue;
        const along = (vx * f.x + vz * f.z) / fh; if (along <= 0.1) continue;
        const side = Math.abs(vx * f.z - vz * f.x) / fh;
        const y = cam.position.y + f.y * (along / fh) - d.y;
        const off = Math.max(side / 0.22, y < 0.78 ? (0.78 - y) / 0.1 + 1 : y > 1.74 ? (y - 1.74) / 0.1 + 1 : 0);
        if (off < bs) { bs = off; best = d; }
      }
      return best;
    },
    /** the seat (one a player may take) the camera looks at (the crosshair on it), within reach, or null */
    seatAimed(cam, reach = 2.2) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      let best = null, bs = 1;
      for (const s of seats) {
        if (!s.open) continue;
        const vx = s.x - cam.position.x, vy = s.y - cam.position.y, vz = s.z - cam.position.z;
        if (Math.hypot(vx, vz) > reach) continue;
        const along = vx * f.x + vy * f.y + vz * f.z; if (along <= 0.1) continue;
        // how far the line of sight passes the middle of the seat's top
        const off = Math.sqrt(Math.max(0, vx * vx + vy * vy + vz * vz - along * along)) / 0.3;
        if (off < bs) { bs = off; best = s; }
      }
      return best;
    },
    /** the well's crank: where its handle is (the angle from the top, as the one who turns it has it) */
    crank(a) { for (const c of wellCranks) c.rotation.x = a; },
    /** the doors as the house says they are (welcome: {id: open}; a door message: one) */
    setDoors(map, instant = false) {
      for (const d of doors) if (map && d.id in map) {
        d.open = !!map[d.id];
        if (instant) { d.t = d.open ? 1 : 0; for (const l of d.leaves) l.g.rotation.y = -l.s * 1.6 * d.t; }
      }
      refit();
    },
    /** how sheltered one is at (x, z) by a house: 1 inside with the door shut, 0.6 with it open, 0 not in a house */
    shelter(x, z) {
      for (const r of rooms) {
        const dx = x - r.x, dz = z - r.z, lx = dx * r.c - dz * r.s, lz = dx * r.s + dz * r.c;   // into the house's frame
        if (Math.abs(lx) < r.hw && Math.abs(lz) < r.hd) return r.door && r.door.t > 0.15 ? 0.6 : 1;
      }
      return 0;
    },
    /** candles as the house says they are ({id: on}) */
    setSwitches(map) { for (const c of candles) if (map && c.id in map) c.on = !!map[c.id]; },
    /** the candles the camera looks at (the crosshair on the group), within reach, or null */
    candlesAimed(cam, reach = 1.4) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), v = new THREE.Vector3();
      let best = null, bs = 1;
      for (const c of candles) {
        v.copy(c.world).sub(cam.position);
        if (v.length() > reach) continue;   // within arm's reach of the flames
        const along = v.dot(f); if (along <= 0.1) continue;
        const off = Math.sqrt(Math.max(0, v.lengthSq() - along * along)) / c.r;
        if (off < bs) { bs = off; best = c; }
      }
      return best;
    },
    /** the door the camera looks at (the crosshair on the doorway), within reach, or null */
    doorAimed(cam, reach = 1.7) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      let best = null, bs = 1;
      for (const d of doors) {
        const vx = d.at[0] - cam.position.x, vy = d.y - cam.position.y, vz = d.at[1] - cam.position.z;
        if (Math.hypot(vx, vz) > reach) continue;   // within arm's reach (from inside: past the wall's thickness)
        const along = vx * f.x + vy * f.y + vz * f.z; if (along <= 0.1) continue;
        // where the line of sight passes the doorway: how far beside it and above or below its middle
        const ox = vx - f.x * along, oy = vy - f.y * along, oz = vz - f.z * along;
        const side = Math.hypot(ox, oz) / (d.w / 2 + 0.15), up = Math.abs(oy) / (d.half + 0.1), s = Math.max(side, up);
        if (s < bs) { bs = s; best = d; }
      }
      return best;
    },
    /** the door one could open or shut from (x, z): the nearest within reach, or null */
    doorNear(x, z, reach = 2.2) {
      let best = null, bd = reach;
      for (const d of doors) { const dist = Math.hypot(d.at[0] - x, d.at[1] - z); if (dist < bd) { bd = dist; best = d; } }
      return best;
    },
    /** for the fire's sparks and smoke: how big a point is on this screen */
    setRenderer(r) { renderer = r; },
    /** the joined shadow throwers: shown for the shadow picture only (on before it, off after the frame) */
    shadowPass(on) { if (on === shadeOn) return; shadeOn = on; for (const m of shades) m.visible = on; },
    /** t: seconds; night: 0 day .. 1 full night (the sky's darkness, dark weather a little); hour: of the game day */
    update(t, night = 0, hour = 12, eye = null) {
      if (eye) sight.update(eye);
      for (const f of tickers) f(t, renderer);
      // the ships on the swell, the boats on the waves (a boat is light: it follows the water under it at once)
      const sdt = Math.min(0.1, Math.max(0, t - (shipT || t))); shipT = t;
      for (const s of ships) { try { s.update(t, sdt, seaAt, eye); } catch (e) { console.warn('ship', e); ships.splice(ships.indexOf(s), 1); break; } }
      if (seaAt) for (const f of floaters) {
        if (eye && Math.hypot(eye.x - f.x, eye.z - f.z) > 200) continue;
        const sn = Math.sin(f.yaw), cs = Math.cos(f.yaw), fl = f.l || 1.6, fw = f.w || 0.6;   // how far apart the water is read (a cog: farther; it is heavy, k slow)
        const a = -Math.atan((seaAt(f.x + sn * fl, f.z + cs * fl) - seaAt(f.x - sn * fl, f.z - cs * fl)) / (2 * fl)), b = Math.atan((seaAt(f.x + cs * fw, f.z - sn * fw) - seaAt(f.x - cs * fw, f.z + sn * fw)) / (2 * fw));
        const k = Math.min(1, sdt * (f.k || 4)); f.a += (a - f.a) * k; f.b += (b - f.b) * k;
        const h = f.k ? (f.h = (f.h == null ? seaAt(f.x, f.z) : f.h + (seaAt(f.x, f.z) - f.h) * k)) : seaAt(f.x, f.z);
        f.o.position.y = ground.meta.sea + h; f.o.rotation.set(f.a, f.yaw, f.b);
      }
      // candles: lit or out (as someone left them), each flame flickering a little on its own
      for (const c of candles) {
        let flick = 0;
        c.flames.forEach((f, i) => {
          f.visible = c.on;
          if (!c.on) return;
          const q = 0.9 + Math.sin(t * 11 + i * 2.7) * 0.06 + Math.sin(t * 23 + i * 1.3) * 0.04, b = f.userData.base;
          f.scale.set(b[0] * q, b[1] * q, 1); flick += q;
        });
        c.light.intensity = c.on ? c.lightBase * flick / c.flames.length : 0;
      }
      // doors swing (inwards) towards how they should be
      const dt = Math.min(0.1, Math.max(0, t - (lastT || t))); lastT = t;
      for (const d of doors) {
        const want = d.open ? 1 : 0;
        if (d.t === want) continue;
        d.t = want > d.t ? Math.min(1, d.t + dt * 1.6) : Math.max(0, d.t - dt * 1.6);
        const e = d.t * d.t * (3 - 2 * d.t);
        for (const l of d.leaves) l.g.rotation.y = -l.s * 1.6 * e;
      }
      for (const s of lights) {
        let on = s.always ? 1 : smooth(s.th, s.th + 0.12, night);
        if (s.kind === 'window' && !s.sleeps) on = Math.max(on, 0.4);   // the hearth burns by day too
        if (s.sleeps && hour < 5.2) on *= 1 - smooth(s.bed, s.bed + 0.15, hour) * (1 - smooth(5.0, 5.2, hour));
        const k = on * flicker(s, t);
        if (s.light) s.light.intensity = s.lightBase * k;
        if (s.mat) s.mat.emissiveIntensity = s.matBase * k;
        for (const h of s.halos) h.sp.material.opacity = h.base * k * (0.1 + 0.9 * night);
        for (const r of s.rows) lamps.set(r.row, r.col.r * r.I * k, r.col.g * r.I * k, r.col.b * r.I * k);
        if (s.flames) s.flames.forEach((f, i) => { const q = (0.85 + Math.sin(t * 9 + i * 2.1 + s.ph * 9) * 0.12) * on, b = f.userData.base || [0.28, 0.5]; f.scale.set(b[0] * q, b[1] * q, 1); f.visible = on > 0.02; });
        if (s.show) for (const m of s.show) m.visible = on > 0.05;
      }
    },
  };
}

/** A texture of where no grass grows (25 cm a texel) over everything the places marked bare. */
function grassMask(bare, res = 0.25) {
  if (!bare.length) return null;
  const ext = s => s.length === 3 ? s[2] : Math.hypot(s[2], s[3]);
  const x0 = Math.min(...bare.map(s => s[0] - ext(s))) - 1, x1 = Math.max(...bare.map(s => s[0] + ext(s))) + 1;
  const z0 = Math.min(...bare.map(s => s[1] - ext(s))) - 1, z1 = Math.max(...bare.map(s => s[1] + ext(s))) + 1;
  const w = Math.ceil((x1 - x0) / res), h = Math.ceil((z1 - z0) / res), data = new Uint8Array(w * h);
  for (const s of bare) {
    const r = ext(s), i0 = Math.max(0, Math.floor((s[0] - r - x0) / res)), i1 = Math.min(w - 1, Math.ceil((s[0] + r - x0) / res));
    const j0 = Math.max(0, Math.floor((s[1] - r - z0) / res)), j1 = Math.min(h - 1, Math.ceil((s[1] + r - z0) / res));
    const a = THREE.MathUtils.degToRad(s[4] || 0), c = Math.cos(a), sn = Math.sin(a);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = x0 + (i + 0.5) * res - s[0], dz = z0 + (j + 0.5) * res - s[1];
      const inside = s.length === 3 ? dx * dx + dz * dz <= s[2] * s[2]
        : Math.abs(dx * c - dz * sn) <= s[2] && Math.abs(dx * sn + dz * c) <= s[3];
      if (inside) data[j * w + i] = 255;
    }
  }
  return { data, w, h, x0, z0, res };
}

/** Push a circle (the player) out of every solid it overlaps; returns the corrected [x, z]. (y: the feet's height;
 *  a solid that stands only between two heights stops only whom it reaches.) */
export function collide(solids, x, z, r = 0.32, y = null) {
  for (const sd of solids) {
    const [cx, cz, hx, hz, deg] = sd;
    if (y !== null && sd.length > 7 && (y + 1.8 <= sd[6] || y + 0.3 >= sd[7])) continue;   // it stands above the head or below the feet
    const a = THREE.MathUtils.degToRad(deg), c = Math.cos(a), s = Math.sin(a);
    const dx = x - cx, dz = z - cz;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;               // into the box's frame (inverse of rotation.y)
    const px = Math.max(-hx, Math.min(hx, lx)), pz = Math.max(-hz, Math.min(hz, lz));
    const ex = lx - px, ez = lz - pz, d = Math.hypot(ex, ez);
    if (d >= r) continue;
    let nx, nz;
    if (d > 1e-6) { nx = px + ex / d * r; nz = pz + ez / d * r; }
    else { const ox = hx - Math.abs(lx), oz = hz - Math.abs(lz);       // inside: out the nearest side
      if (ox < oz) { nx = Math.sign(lx || 1) * (hx + r); nz = lz; } else { nx = lx; nz = Math.sign(lz || 1) * (hz + r); } }
    x = cx + nx * c + nz * s; z = cz - nx * s + nz * c;              // back to the world
  }
  return [x, z];
}
