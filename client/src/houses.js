// The houses of a place, inside and out (places.js calls house() for each of a place's "huts").
// Three kinds, after the Nordic villages of the north:
//   cabin   round logs with clay between them, crossed and standing out at the corners, on field stones
//   plank   a timber frame (corner and wall posts, sill, top plate) filled with upright boards, on a low stone wall
//   hall    a plank house made big: the elder's hall, where travellers first arrive (a long fire pit, tables, the
//           elder's seat, posts carrying the beams, a porch along the front)
// Roofs: thatch (laid in courses, a straw fringe hanging at the eaves, a ridge roll) or wooden shingles; both sit on the
// walls' top plates, close the gables with upright boards, show their beam ends under the eaves and their rafters and
// boards inside, and cross their barge boards over the ridge. Doors open with E (the house keeps them, places.js).
// The furnishing comes baked (tools/bake/places.py: layout), so the house's solids and what one sees agree.
// A house's own frame: x across, z from the door (-z) to the back (+z); furniture faces +z in its own frame.

import * as THREE from 'three';
import { tinted, boxG, prismG, cylG, latheG, discG, stoneG, rng, kit, halo, row, barrelG, flameMaterial, flameSprite } from './build.js';

const FLOOR = 0.12;
import { frameWalls, frameGable, dragonHead, louver } from './shire.js';   // Blockshire's own: framed walls, carved heads

// ------------------------------------------------------------------------------------------- shared materials
let fringeTex = null;
function fringe(M) {   // straw hanging from the eaves: a cut-out texture of strands
  if (M.fringe) return M.fringe;
  if (!fringeTex) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d'), R = rng(77);
    x.fillStyle = 'rgba(150,120,70,1)'; x.fillRect(0, 0, 512, 26);
    for (let i = 0; i < 2600; i++) {
      const px = R(0, 512), len = R(40, 122), w = R(1, 2.6), tone = R(0.55, 1.05);
      x.strokeStyle = `rgba(${Math.round(196 * tone)},${Math.round(164 * tone)},${Math.round(98 * tone)},1)`;
      x.lineWidth = w; x.beginPath(); x.moveTo(px, 0); x.lineTo(px + R(-6, 6), len); x.stroke();
    }
    fringeTex = new THREE.CanvasTexture(c); fringeTex.wrapS = THREE.RepeatWrapping; fringeTex.colorSpace = THREE.SRGBColorSpace; fringeTex.anisotropy = 4;
  }
  M.fringe = new THREE.MeshStandardMaterial({ map: fringeTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1, color: new THREE.Color(1.35, 1.2, 0.95) });
  return M.fringe;
}
// window glass: small greenish panes in a lattice of lead. The panes are mostly clear (one sees into the room, lit or
// dark as it is), a little tinted, smooth, so they catch the sky; the lead is opaque. No light of its own.
let glassTex = null;
function glassMat() {
  if (!glassTex) {
    const draw = (glass, lead, patches) => {
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), R = rng(5);
      x.fillStyle = glass; x.fillRect(0, 0, 128, 128);
      if (patches) for (let i = 0; i < 40; i++) {   // the glass is not even: lighter and darker patches
        x.fillStyle = `rgba(${R() < 0.5 ? '255,255,240' : '0,10,5'},${R(0.03, 0.08)})`; x.beginPath(); x.arc(R(0, 128), R(0, 128), R(6, 22), 0, 7); x.fill();
      }
      x.strokeStyle = lead; x.lineWidth = 5;
      for (const k of [-128, -64, 0, 64, 128]) {
        x.beginPath(); x.moveTo(k, 0); x.lineTo(k + 128, 128); x.stroke();
        x.beginPath(); x.moveTo(k + 128, 0); x.lineTo(k, 128); x.stroke();
      }
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2.4, 2.0); t.anisotropy = 4;
      return t;
    };
    glassTex = { map: draw('#8fa69a', '#1c1d1e', true), alpha: draw('#484848', '#ffffff', false) };
    glassTex.map.colorSpace = THREE.SRGBColorSpace;
  }
  return new THREE.MeshStandardMaterial({ name: 'glass', map: glassTex.map, alphaMap: glassTex.alpha, transparent: true, side: THREE.DoubleSide,
    roughness: 0.06, metalness: 0.15, envMapIntensity: 1.2 });
}
const rugs = new Map();
function rugMat(color) {   // a woven rug: a border, rows of diamonds
  if (rugs.has(color)) return rugs.get(color);
  const c = document.createElement('canvas'); c.width = 256; c.height = 180; const x = c.getContext('2d');
  const base = new THREE.Color(color), light = base.clone().lerp(new THREE.Color('#e9d9b0'), 0.55), dark = base.clone().multiplyScalar(0.55);
  x.fillStyle = '#' + base.getHexString(); x.fillRect(0, 0, 256, 180);
  x.strokeStyle = '#' + light.getHexString(); x.lineWidth = 7; x.strokeRect(10, 10, 236, 160);
  x.strokeStyle = '#' + dark.getHexString(); x.lineWidth = 3; x.strokeRect(22, 22, 212, 136);
  x.fillStyle = '#' + light.getHexString();
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
    const cx = 48 + i * 32, cy = 50 + j * 40; x.beginPath(); x.moveTo(cx, cy - 12); x.lineTo(cx + 10, cy); x.lineTo(cx, cy + 12); x.lineTo(cx - 10, cy); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 1 });
  rugs.set(color, m);
  return m;
}
const paints = new Map();
const paint = (M, color, base = 'planks', k = 1.8) => {
  const key = base + color;
  if (!paints.has(key)) paints.set(key, tinted(M[base], new THREE.Color(color).multiplyScalar(k)));
  return paints.get(key);
};
function extraMats(M) {
  if (M.wax) return;
  M.wax = tinted(M.plaster, new THREE.Color(1.6, 1.5, 1.25), { roughness: 0.6 });
  M.clay = tinted(M.plaster, new THREE.Color(1.15, 0.62, 0.4), { roughness: 0.8 });
  M.fur = tinted(M.sack, new THREE.Color(0.55, 0.47, 0.4), { roughness: 1 });
  M.shingle = tinted(M.planks, new THREE.Color(0.95, 0.88, 0.8));
  M.bone = tinted(M.plaster, new THREE.Color(1.5, 1.42, 1.25), { roughness: 0.7 });
  M.green = tinted(M.sack, new THREE.Color(0.55, 0.75, 0.38), { roughness: 1 });
}

// -------------------------------------------------------------------------------------------- the furniture
function candle(k, M, glow, x, y, z) {
  k.cyl(0.026, 0.028, 0.15, M.wax, 6, x, y + 0.075, z);
  k.cyl(0.003, 0.003, 0.025, M.iron, 3, x, y + 0.162, z);   // the wick
  if (k.flames) k.flames.push({ p: k.where(x, y + 0.19, z), g: k.group });   // the flame just over the wick
}
function crate(k, M, s = 0.78, y0 = 0) {
  // (the uprights whole, the battens round top and bottom butt between them: at a corner no three lie in each other)
  k.box(s - 0.07, s - 0.07, s - 0.07, M.planks, 0, y0 + s / 2, 0);
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    k.box(0.07, s, 0.07, M.timber, a * (s / 2 - 0.03), y0 + s / 2, b * (s / 2 - 0.03));
    k.box(s - 0.13, 0.07, 0.07, M.timber, 0, y0 + s / 2 + a * (s / 2 - 0.035), b * (s / 2 - 0.03));
    k.box(0.07, 0.07, s - 0.13, M.timber, a * (s / 2 - 0.03), y0 + s / 2 + b * (s / 2 - 0.035), 0);
  }
}
function jug(k, M, R, x, y, z) {   // a pot, a jug or a bowl
  const kind = Math.floor(R(0, 3));
  // every one with a wall and an inside (looked into from above, a vessel is there)
  if (kind === 0) k.put(latheG([[0.001, 0], [0.07, 0.01], [0.1, 0.08], [0.08, 0.18], [0.045, 0.22], [0.055, 0.26]], M.clay, 10, 0.012), M.clay, x, y, z);
  else if (kind === 1) k.put(latheG([[0.001, 0], [0.06, 0.01], [0.075, 0.12], [0.05, 0.2], [0.04, 0.24]], M.clay, 10, 0.012), M.clay, x, y, z);
  else k.put(latheG([[0.001, 0], [0.06, 0.005], [0.11, 0.06], [0.12, 0.07]], M.timber, 12, 0.012), M.timber, x, y, z);
}
function tableTop(k, M, R, glow, L, W, H) {   // what lies on a table: plates, mugs, a candle or two
  const n = Math.max(2, Math.round(L / 0.6));
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * L / n, s = i % 2 ? 1 : -1;
    k.put(latheG([[0.001, 0], [0.11, 0.004], [0.13, 0.02]], M.iron, 12, 0.006), M.iron, x, H, s * W * 0.25);
    if (R() < 0.7) k.cyl(0.04, 0.045, 0.11, M.timber, 8, x + 0.18, H + 0.055, s * W * 0.18);
  }
  candle(k, M, glow, 0, H, 0);
  if (L > 2) { candle(k, M, glow, -L * 0.3, H, 0.05); candle(k, M, glow, L * 0.3, H, -0.05); }
  if (R() < 0.6) jug(k, M, R, L * 0.15, H, -W * 0.05);
}
function table(k, M, R, glow, L, W, H = 0.78) {
  for (let i = 0; i < 3; i++) k.box(L, 0.06, W / 3 - 0.012, M.planks, 0, H - 0.03, (i - 1) * W / 3);
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.box(0.12, H - 0.06, 0.12, M.timber, a * (L / 2 - 0.16), (H - 0.06) / 2, b * (W / 2 - 0.12));
  k.box(L - 0.39, 0.08, 0.07, M.timber, 0, 0.2, 0);   // (the long strut butts between the two short ones)
  for (const a of [-1, 1]) k.box(0.07, 0.08, W - 0.24, M.timber, a * (L / 2 - 0.16), 0.2, 0);
  for (const a of [-1, 1]) k.box(L - 0.3, 0.1, 0.05, M.timber, 0, H - 0.11, a * (W / 2 - 0.1));
  tableTop(k, M, R, glow, L, W, H);
}
function bench(k, M, L) {
  for (const z of [-0.07, 0.07]) k.box(L, 0.05, 0.14, M.planks, 0, 0.45, z);
  for (const a of [-1, 1]) { k.box(0.07, 0.42, 0.3, M.timber, a * (L / 2 - 0.22), 0.21, 0); k.box(0.09, 0.08, 0.34, M.timber, a * (L / 2 - 0.22), 0.04, 0); }   // (the foot wider than the leg, not flush with it)
  k.box(L - 0.4, 0.07, 0.05, M.timber, 0, 0.2, 0);
}
function stool(k, M) {
  k.cyl(0.19, 0.19, 0.05, M.planks, 10, 0, 0.46, 0);
  for (let i = 0; i < 3; i++) { const a = i * 2.094; k.log(0.028, M.timber, Math.cos(a) * 0.1, 0.44, Math.sin(a) * 0.1, Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2, 5); }
}
function bed(k, M, blanket) {   // along x, the head at -x
  for (const [x, hh] of [[-0.98, 1.05], [0.98, 0.62]]) for (const z of [-0.47, 0.47]) k.box(0.1, hh, 0.1, M.timber, x, hh / 2, z);
  for (const z of [-0.47, 0.47]) k.box(1.9, 0.16, 0.07, M.timber, 0, 0.32, z);
  for (let i = 0; i < 4; i++) k.box(0.05, 0.62, 0.22, M.planks, -0.98, 0.55, -0.33 + i * 0.22);
  k.box(0.05, 0.3, 0.86, M.planks, 0.98, 0.38, 0);
  k.box(1.86, 0.17, 0.88, M.sack, 0, 0.45, 0);
  k.box(1.25, 0.07, 0.94, blanket, 0.3, 0.55, 0);
  k.box(0.15, 0.05, 0.94, blanket, 0.97, 0.47, 0, 0, 0, 1.3);
  k.put(new THREE.SphereGeometry(0.2, 10, 6), M.sack, -0.72, 0.58, 0, 0, 0, 0, 0.7, 0.35, 1.5);
  k.box(0.7, 0.03, 1.05, M.fur, -0.2, 0.555, 0, 0, 0, 0.02);
}
function shelf(k, M, R) {   // its back at -z
  for (const a of [-1, 1]) k.box(0.05, 1.95, 0.38, M.planks, a * 0.58, 0.975, 0);
  for (const y of [0.12, 0.58, 1.04, 1.5, 1.92]) k.box(1.16, 0.04, 0.36, M.planks, 0, y, 0);
  k.box(1.11, 1.95, 0.02, M.planks, 0, 0.975, -0.18);   // (the back between the two sides)
  for (const y of [0.14, 0.6, 1.06, 1.52]) for (let i = 0; i < 3; i++) if (R() < 0.75) jug(k, M, R, -0.4 + i * 0.4 + R(-0.08, 0.08), y + 0.02, R(-0.05, 0.08));
}
function chest(k, M) {
  k.box(0.9, 0.42, 0.52, M.planks, 0, 0.23, 0);
  k.put(cylG(0.26, 0.26, 0.912, M.planks, 12), M.planks, 0, 0.44, 0, 0, 0, Math.PI / 2, 0.5, 1, 1);   // (the lid a little over the ends: not flush with them)
  for (const a of [-0.32, 0.32]) k.box(0.06, 0.5, 0.56, M.iron, a, 0.27, 0);
  k.box(0.1, 0.12, 0.03, M.iron, 0, 0.38, 0.27);
}
function hearth(k, M, glow) {   // a stone hearth against the back wall (its back at -z), the chimney is the house's
  k.box(1.5, 0.22, 1.0, M.stone, 0, 0.11, 0);
  for (const a of [-1, 1]) k.box(0.32, 1.15, 0.89, M.stone, a * 0.6, 0.68, -0.045);   // (the cheeks a finger proud of base and back: no two faces in one plane)
  k.box(1.48, 1.15, 0.25, M.stone, 0, 0.68, -0.38);   // (narrower than the base: its sides are not the base's)
  k.box(1.62, 0.32, 1.0, M.stone, 0, 1.4, -0.02);
  k.box(1.75, 0.14, 0.22, M.timber, 0, 1.28, 0.45);
  k.put(cylG(0.78, 0.38, 0.85, M.stone, 4), M.stone, 0, 1.98, -0.12, 0, Math.PI / 4, 0, 1.0, 1, 0.72);
  for (let i = 0; i < 3; i++) k.log(0.05, M.char, -0.3 + i * 0.3, 0.27, 0.2, -0.2 + i * 0.25, 0.3, -0.2, 6, M.char);
  for (let i = 0; i < 7; i++) k.put(stoneG(0.05, M.stone), glow, -0.3 + i * 0.1, 0.25, -0.05 + (i % 3) * 0.08, i, i * 2, i * 3, 1, 0.6, 1);
}
function firepit(k, M, R, L, W) {   // the hall's long fire: a rim of stones, ash, logs (flames: the house adds them)
  const n = Math.round((L + W) * 2 / 0.38);
  for (let i = 0; i < n; i++) {
    const t = i / n * 2 * (L + W); let x, z;
    if (t < L) { x = -L / 2 + t; z = -W / 2; } else if (t < L + W) { x = L / 2; z = -W / 2 + t - L; }
    else if (t < 2 * L + W) { x = L / 2 - (t - L - W); z = W / 2; } else { x = -L / 2; z = W / 2 - (t - 2 * L - W); }
    k.put(stoneG(R(0.15, 0.21), M.stone), M.stone, x, 0.12, z, R(0, 3), R(0, 3), R(0, 3), 1.15, R(0.6, 0.85), 1.1);
  }
  k.box(L - 0.2, 0.05, W - 0.2, M.char, 0, 0.04, 0);
  for (let i = 0; i < 7; i++) {
    const x = -L / 2 + 0.4 + i * (L - 0.8) / 6;
    k.log(R(0.06, 0.08), M.char, x - 0.3, 0.1, R(-0.3, 0.3), x + 0.3, 0.16, R(-0.3, 0.3), 7, M.char);
  }
}
function throne(k, M) {   // the elder's seat
  k.box(0.95, 0.14, 0.75, M.timber, 0, 0.5, 0);
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.box(0.13, 0.5, 0.13, M.timber, a * 0.4, 0.25, b * 0.3);
  k.box(1.0, 1.55, 0.14, M.timber, 0, 1.3, -0.33);
  for (const a of [-1, 1]) {
    k.box(0.12, 0.42, 0.7, M.timber, a * 0.47, 0.78, 0); k.box(0.16, 0.08, 0.78, M.timber, a * 0.47, 1.0, 0.02);
    k.put(new THREE.ConeGeometry(0.06, 0.55, 8), M.bone, a * 0.58, 2.2, -0.33, 0, 0, -a * 0.6);   // horns at the top
  }
  k.box(0.82, 0.05, 0.72, M.fur, 0, 0.6, 0.03); k.box(0.8, 1.1, 0.05, M.fur, 0, 1.25, -0.24);
}
function post(k, M, hgt) {   // from the floor up to the tie beam (its own frame starts at the floor)
  k.box(0.3, hgt, 0.3, M.timber, 0, hgt / 2, 0);
  for (const a of [-1, 1]) k.box(0.13, 0.95, 0.13, M.timber, a * 0.38, hgt - 0.42, 0, 0, 0, a * 0.785);
  for (const y of [0.5, hgt - 1.1]) k.put(new THREE.TorusGeometry(0.17, 0.02, 4, 12), M.sack, 0, y, 0, Math.PI / 2);
}
function rack(k, M) {   // weapons on a rack, against the wall (back at -z)
  for (const a of [-1, 1]) k.box(0.08, 1.5, 0.08, M.timber, a * 0.55, 0.75, -0.05);
  for (const y of [0.35, 1.3]) k.box(1.2, 0.06, 0.06, M.timber, 0, y, -0.05);   // (the rails thinner than the posts they cross: not flush with them)
  for (let i = 0; i < 3; i++) { const x = -0.35 + i * 0.35; k.log(0.022, M.timber, x, 0.05, 0.05, x, 1.75, 0.0, 5); k.put(new THREE.ConeGeometry(0.04, 0.2, 4), M.iron, x, 1.85, 0.0); }
  k.box(0.06, 0.95, 0.015, M.iron, -0.17, 0.85, 0.08); k.box(0.2, 0.04, 0.04, M.iron, -0.17, 0.36, 0.08);
  k.box(0.04, 0.9, 0.04, M.timber, 0.18, 0.75, 0.08); k.box(0.2, 0.18, 0.02, M.iron, 0.25, 1.18, 0.08);
}
function shields(k, M, trim) {   // two round shields on the wall (back at -z)
  for (const [x, m] of [[-0.42, trim], [0.42, M.planks]]) {
    k.cyl(0.36, 0.36, 0.04, m, 18, x, 1.95, 0, Math.PI / 2, 0, 0);
    k.put(new THREE.TorusGeometry(0.36, 0.02, 4, 20), M.iron, x, 1.95, 0.02);
    k.put(new THREE.SphereGeometry(0.08, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.iron, x, 1.95, 0.02, Math.PI / 2, 0, 0);
  }
}
function herbs(k, M, R) {   // a pole under the beams with bundles drying
  k.log(0.03, M.timber, -0.75, 2.35, 0, 0.75, 2.35, 0, 5);
  for (let i = 0; i < 6; i++) {
    const x = -0.6 + i * 0.24, m = i % 3 === 2 ? M.wax : M.green;
    k.cyl(0.004, 0.004, 0.2, M.sack, 3, x, 2.25, 0);
    k.put(new THREE.ConeGeometry(0.08, 0.32, 6), m, x, 2.0, 0, Math.PI, R(0, 3), 0);
  }
}
function counter(k, M, R) {
  k.box(2.0, 0.92, 0.58, M.planks, 0, 0.46, 0);
  k.box(2.12, 0.06, 0.66, M.timber, 0, 0.95, 0);
  for (let i = 0; i < 4; i++) if (R() < 0.8) jug(k, M, R, -0.8 + i * 0.5, 0.98, R(-0.1, 0.1));
}
function pot(k, M) {   // an iron pot on a tripod over the hearth
  for (let i = 0; i < 3; i++) { const a = i * 2.094; k.log(0.015, M.iron, Math.cos(a) * 0.32, 0.22, Math.sin(a) * 0.32, 0, 0.95, 0, 4); }
  k.cyl(0.006, 0.006, 0.3, M.iron, 3, 0, 0.8, 0);
  k.put(latheG([[0.001, 0], [0.1, 0.01], [0.17, 0.1], [0.16, 0.24], [0.15, 0.26]], M.iron, 12, 0.012), M.iron, 0, 0.42, 0);
}
function firewood(k, M, R) {
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) {
    const z = (i - (3 - r) / 2) * 0.17, y = 0.08 + r * 0.14;
    k.log(R(0.06, 0.08), M.bark, -0.42, y, z, 0.42, y, z, 7, M.ends);
  }
}
function candlestand(k, M, glow) {   // an iron stand with three candles (their flames: the house adds them)
  k.cyl(0.16, 0.18, 0.04, M.iron, 10, 0, 0.02, 0);
  k.cyl(0.018, 0.022, 1.15, M.iron, 6, 0, 0.6, 0);
  k.box(0.5, 0.025, 0.025, M.iron, 0, 1.17, 0);
  for (const x of [-0.24, 0, 0.24]) { k.cyl(0.04, 0.04, 0.03, M.iron, 8, x, 1.19, 0); candle(k, M, glow, x, 1.2, 0); }
}
function chandelier(k, M, glow, y, top) {   // a ring of iron with candles, on chains from the ridge
  k.put(new THREE.TorusGeometry(0.7, 0.03, 5, 24), M.iron, 0, y, 0, Math.PI / 2);
  for (let i = 0; i < 3; i++) { const a = i * 2.094; k.log(0.008, M.iron, Math.cos(a) * 0.7, y, Math.sin(a) * 0.7, 0, top, 0, 3); }
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; candle(k, M, glow, Math.cos(a) * 0.7, y + 0.02, Math.sin(a) * 0.7); }
}

// ------------------------------------------------------------------------------------------------- the house
/**
 * Build one house. h: the hut of the place file (with its baked layout). Returns { group, door, tickers }:
 * door { id, label, leaves: [{ g, s }], open, t } for places.js to swing; tickers: functions of the time (flames).
 */
export function house(h, M, lights, seed) {
  extraMats(M);
  const g = new THREE.Group(), R = rng(seed), k = kit(), tickers = [];
  k.flames = [];   // where the candles' flames burn (candle() notes them)
  const [w, d] = h.size, hw = w / 2, hd = d / 2, style = h.style || 'cabin', hall = style === 'hall';
  const wh = h.wallH || 2.7, dw = h.doorW || 1.3, DH = hall ? 2.55 : 2.15, wy = FLOOR + wh;
  const pitch = hall ? 0.74 : 0.82, over = hall ? 0.75 : 0.6, tp = Math.tan(pitch);
  const ridge = wy + hw * tp, roofY = x => wy + (hw - Math.abs(x)) * tp;   // the roof's underside
  const trim = paint(M, h.trim || '#6b5a48'), doorMat = h.doorColor ? paint(M, h.doorColor) : (hall ? M.planks : trim);
  const roof = h.roof || 'thatch';
  // the light inside and in the windows (warm, at night; by day too where a hearth burns)
  const glow = new THREE.MeshStandardMaterial({ color: 0x241a10, emissive: 0xffa64a, emissiveIntensity: 0 });
  const glass = glassMat();
  const src = { kind: 'window', sleeps: !h.lit, mat: glow, matBase: 1.4, halos: [], rows: [] };

  // ---- openings: the door in the front; windows in the long walls (and either side of a hall's door)
  const WIN_W = 0.8, WIN_H = 0.66, WIN_Y = FLOOR + (hall ? 1.9 : 1.55);
  const holes = { f: [[-dw / 2, dw / 2, -1, FLOOR + DH]], b: [], l: [], r: [] };
  const nWin = h.windows || 1;
  const winAt = nWin === 1 ? [0] : Array.from({ length: nWin }, (_, i) => -d / 2 + (i + 0.5) * d / nWin);
  for (const s of ['l', 'r']) for (const u of winAt) holes[s].push([u - WIN_W / 2, u + WIN_W / 2, WIN_Y - WIN_H / 2, WIN_Y + WIN_H / 2]);
  if (hall) for (const u of [-hw * 0.55, hw * 0.55]) holes.f.push([u - WIN_W / 2, u + WIN_W / 2, WIN_Y - WIN_H / 2, WIN_Y + WIN_H / 2]);
  // a wall's frame: u along it, depth into the house from its outer face
  const SIDES = {
    f: { len: w, P: (u, y, dp) => [u, y, -hd + dp], along: 'x' }, b: { len: w, P: (u, y, dp) => [u, y, hd - dp], along: 'x' },
    l: { len: d, P: (u, y, dp) => [-hw + dp, y, u], along: 'z' }, r: { len: d, P: (u, y, dp) => [hw - dp, y, u], along: 'z' },
  };
  // the pieces of [a0, a1] not inside any hole that overlaps heights [y0, y1]
  const cut = (side, a0, a1, y0, y1, pad = 0.05) => {
    let segs = [[a0, a1]];
    for (const [u0, u1, v0, v1] of holes[side]) {
      if (y1 <= v0 || y0 >= v1) continue;
      segs = segs.flatMap(([s0, s1]) => [[s0, Math.min(s1, u0 - pad)], [Math.max(s0, u1 + pad), s1]]).filter(([s0, s1]) => s1 - s0 > 0.05);
    }
    return segs;
  };
  // a box in a wall's frame: from u0 to u1, y0 to y1, at a depth, this thick
  const wbox = (side, u0, u1, y0, y1, dp, th, mat) => {
    const S = SIDES[side], [x, y, z] = S.P((u0 + u1) / 2, (y0 + y1) / 2, dp);
    if (S.along === 'x') k.box(u1 - u0, y1 - y0, th, mat, x, y, z); else k.box(th, y1 - y0, u1 - u0, mat, x, y, z);
  };
  const wlog = (side, u0, u1, y, dp, r, mat = M.timber) => {
    const S = SIDES[side], a = S.P(u0, y, dp), b = S.P(u1, y, dp);
    k.log(r, mat, ...a, ...b, 9, M.ends);
  };

  // a log wall's courses (the long walls' lie half a step higher: the logs cross at the corners)
  const LOG_R = 0.155, LOG_STEP = 0.29, logN = Math.ceil((wh - 0.05) / LOG_STEP), logTop = { f: 0, b: 0, l: 0, r: 0 };
  const logY = (side, i) => FLOOR + LOG_R + i * LOG_STEP + (SIDES[side].along === 'z' ? LOG_STEP / 2 : 0);

  // ---- walls
  if (style === 'cabin') {
    // field stones under the walls
    k.box(w + 0.1, 0.42, d + 0.1, M.stone, 0, 0.0, 0);
    for (const [len, fx, fz, ax] of [[w + 0.3, 0, -hd - 0.08, 1], [w + 0.3, 0, hd + 0.08, 1], [d + 0.3, -hw - 0.08, 0, 0], [d + 0.3, hw + 0.08, 0, 0]]) {
      const n = Math.round(len / 0.42);
      for (let i = 0; i <= n; i++) {
        const u = -len / 2 + len * i / n;
        if (ax && fz < 0 && Math.abs(u) < dw / 2 + 0.1) continue;   // not in the doorway
        k.put(stoneG(R(0.15, 0.22), M.stone), M.stone, fx + (ax ? u : R(-0.04, 0.04)), R(0.04, 0.12), fz + (ax ? R(-0.04, 0.04) : u), R(0, 3), R(0, 3), R(0, 3), 1.2, R(0.6, 0.9), 1.1);
      }
    }
    // round logs, crossing at the corners and standing out past them, clay between them
    const r = LOG_R, step = LOG_STEP, out = 0.3;
    for (let i = 0; i < logN; i++) for (const side of ['f', 'b', 'l', 'r']) {
      const S = SIDES[side], y = logY(side, i);
      if (y > wy - r * 0.6) continue;
      logTop[side] = Math.max(logTop[side], y + r);
      for (const [a, b] of cut(side, -S.len / 2 - out, S.len / 2 + out, y - r, y + r)) {
        // every other log a finger shorter at both ends, the clay shorter than the logs: at a corner and in an opening
        // the cut ends of neighbours (wider than their step) and the clay's do not lie in one plane
        const st = (i % 2) * 0.014;
        wlog(side, a + st, b - st, y, r, r + R(-0.012, 0.012));
        const ca = Math.max(a + 0.03, -S.len / 2 + 0.1), cb = Math.min(b - 0.03, S.len / 2 - 0.1);
        if (cb > ca) wbox(side, ca, cb, y - step / 2, y + step / 2, r, 0.12, M.plaster);
      }
    }
    // a hewn plate on every wall, from its top log up to where the roof and the gables begin (the courses end
    // short of that, the long walls' by most of a log)
    for (const side of ['l', 'r']) wbox(side, -hd + 0.04, hd - 0.04, logTop[side] - 0.04, wy, 0.155, 0.27, M.timber);   // (their ends in the gable walls' top logs, not at their faces)
    for (const side of ['f', 'b']) wbox(side, -hw + 0.29, hw - 0.29, logTop[side] - 0.04, wy - 0.004, 0.155, 0.27, M.timber);
  } else if (h.walls === 'frame') {
    frameWalls({ k, M, R, SIDES, holes, cut, wbox, wy });   // (shire.js: a timber frame filled with daub)
  } else {
    // a low stone wall, a timber frame on it (posts, sill, top plate), upright boards between
    // No two timbers lie in each other with a face in one plane (such faces flicker): one post stands at a corner,
    // the sills butt between the corner posts, the posts end under the plates, the side walls' stone and plates butt
    // against the front and back walls'
    const yb = 0.55;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.3, wy - 0.24 - yb, 0.3, M.timber, sx * (hw - 0.15), (yb + wy - 0.24) / 2, sz * (hd - 0.15));
    for (const side of ['f', 'b', 'l', 'r']) {
      const S = SIDES[side], fb = side === 'f' || side === 'b';
      for (const [a, b] of cut(side, fb ? -S.len / 2 - 0.06 : -S.len / 2 + 0.27, fb ? S.len / 2 + 0.06 : S.len / 2 - 0.27, 0, yb, 0)) {
        wbox(side, a, b, -0.3, yb, 0.105, 0.33, M.stone);   // (inside it ends with the sill: what stands at the wall does not stand in it)
        for (let u = a + 0.2; u < b - 0.1; u += 0.38) {
          const [x, y, z] = S.P(u + R(-0.05, 0.05), R(0.1, 0.42), -0.04);
          k.put(stoneG(R(0.13, 0.19), M.stone), M.stone, x, y, z, R(0, 3), R(0, 3), R(0, 3), 1.15, 0.8, 1.15);
        }
      }
      // sill and top plate
      for (const [a, b] of cut(side, -S.len / 2 + 0.3, S.len / 2 - 0.3, yb, yb + 0.2)) wbox(side, a, b, yb, yb + 0.2, 0.15, 0.24, M.timber);
      wbox(side, fb ? -S.len / 2 : -S.len / 2 + 0.29, fb ? S.len / 2 : S.len / 2 - 0.29, wy - 0.24, wy, 0.15, 0.28, M.timber);
      // posts: at the corners, beside every opening, and between (no more than 2.2 m apart)
      const posts = new Set([-S.len / 2 + 0.15, S.len / 2 - 0.15]);
      for (const [u0, u1] of holes[side]) { posts.add(u0 - 0.13); posts.add(u1 + 0.13); }
      const sorted = [...posts].sort((a, b) => a - b);
      for (let i = 0; i + 1 < sorted.length; i++) {
        const gap = sorted[i + 1] - sorted[i], m = Math.floor(gap / 2.2);
        for (let j = 1; j <= m; j++) posts.add(sorted[i] + gap * j / (m + 1));
      }
      for (const u of posts) {
        if (holes[side].some(([u0, u1]) => u > u0 && u < u1) || Math.abs(Math.abs(u) - (S.len / 2 - 0.15)) < 1e-6) continue;   // (not in an opening; the corners' stand already)
        wbox(side, u - 0.13, u + 0.13, yb, wy - 0.24, 0.15, 0.3, M.timber);
      }
      // boards: upright, edge to edge, with the openings left out
      const bw = 0.24, u0 = -S.len / 2 + 0.2, u9 = S.len / 2 - 0.2;
      const board = (a, b, dp, th, mat) => {   // one upright piece from a to b, the openings left out
        const hole = holes[side].find(([a0, a1]) => b > a0 + 0.005 && a < a1 - 0.005);   // (any piece reaching into an opening: the posts beside it cover what is left out)
        if (!hole) wbox(side, a, b, yb + 0.18, wy - 0.22, dp, th, mat);
        else {
          if (hole[2] > yb + 0.2) wbox(side, a, b, yb + 0.18, hole[2], dp, th, mat);
          if (hole[3] < wy - 0.24) wbox(side, a, b, hole[3], wy - 0.22, dp, th, mat);
        }
      };
      for (let u = u0; u < u9 - 0.01; u += bw) {
        const u1 = Math.min(u + bw, u9);
        board(u, u1, 0.13, 0.08, R() < 0.3 ? M.timber : M.planks);           // the boards, touching
        if (u1 < u9 - 0.01) board(u1 - 0.035, u1 + 0.035, 0.075, 0.035, M.timber);   // a batten over the joint
      }
      for (let u = u0 - bw / 2; u < u9 - 0.01; u += bw) board(Math.max(u0, u), Math.min(u9, u + bw), 0.235, 0.04, M.planks);   // the lining inside, its joints between the boards'
    }
  }
  // the floor
  k.box(w - 0.3, 0.08, d - 0.3, M.planks, 0, FLOOR - 0.04, 0);

  // ---- the door: frame and lintel in the wall, one leaf or two on hinges (they open inwards)
  // (the jambs a finger proud of all the wall has there, its stone foot too, outside and in; the lintel a finger proud
  // of the jambs: none of their faces is another's)
  const jo = style === 'cabin' ? 0.08 : h.walls === 'frame' ? 0.06 : 0.09;
  for (const a of [-1, 1]) k.box(0.16, DH + 0.1, 0.35 + jo, M.timber, a * (dw / 2 + 0.06), FLOOR + DH / 2, -hd + (0.35 - jo) / 2);
  k.box(dw + 0.55, 0.232, 0.41 + jo, M.timber, 0, FLOOR + DH + 0.104, -hd + (0.35 - jo) / 2);   // (a finger below the opening's top: the wall's boards end there, their cut ends are not the lintel's underside)
  k.box(dw + 0.5, 0.12, 0.6, M.stone, 0, 0.06, -hd - 0.15);
  const door = { id: h.door && h.door.id, label: (h.door && h.door.label) || 'Door', leaves: [], open: false, t: 0, w: dw, mid: FLOOR + DH / 2, half: DH / 2 };
  const nLeaf = dw > 1.6 ? 2 : 1, LW = dw / nLeaf - (nLeaf > 1 ? 0.004 : 0.02);
  for (let li = 0; li < nLeaf; li++) {
    const s = nLeaf === 1 || li === 0 ? 1 : -1;   // +1: the hinge on the left, the leaf reaching +x
    const dk = kit(), nb = Math.max(3, Math.round(LW / 0.2));
    for (let i = 0; i < nb; i++) dk.box(LW / nb, DH - 0.04, 0.06, doorMat, s * (i + 0.5) * LW / nb, 0, 0);
    if (nLeaf > 1 && s < 0) dk.box(0.12, DH - 0.04, 0.03, M.timber, s * (LW - 0.03), 0, -0.045);   // the strip over where they meet
    // (the brace half as thick as the ledges it crosses, the bands well proud of the boards)
    for (const y of [-DH * 0.33, DH * 0.33]) dk.box(LW - 0.12, 0.13, 0.06, M.timber, s * LW / 2, y, 0.06);
    dk.box(0.1, Math.hypot(LW - 0.2, DH * 0.66) - 0.05, 0.03, M.timber, s * LW / 2, 0, 0.045, 0, 0, -s * Math.atan2(LW - 0.2, DH * 0.66));
    for (const y of [-DH * 0.33, DH * 0.33]) dk.box(LW * 0.6, 0.05, 0.03, M.iron, s * LW * 0.3, y, -0.045);
    dk.put(new THREE.TorusGeometry(0.06, 0.012, 5, 12), M.iron, s * (LW - 0.16), 0.05, -0.05);
    const leaf = dk.build();
    const hinge = new THREE.Group(); hinge.position.set(-s * dw / 2, FLOOR + DH / 2 - 0.01, -hd + 0.14); hinge.add(leaf); g.add(hinge);
    door.leaves.push({ g: hinge, s });
  }

  // ---- windows: frame, sill, a cross; light behind at night; painted shutters open against the wall
  for (const side of ['f', 'l', 'r']) for (const [u0, u1, v0, v1] of holes[side]) {
    if (side === 'f' && v0 < 0) continue;   // the door
    const S = SIDES[side], u = (u0 + u1) / 2, W = u1 - u0, H = v1 - v0, yc = (v0 + v1) / 2;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), glass);
    const [px, py, pz] = S.P(u, yc, 0.16);
    pane.position.set(px, py, pz); pane.rotation.y = { f: Math.PI, l: -Math.PI / 2, r: Math.PI / 2 }[side]; g.add(pane);
    // (the frame stands a finger into the opening on every side: its faces there are not the wall posts' and boards')
    wbox(side, u0 - 0.1, u1 + 0.1, v1 - 0.01, v1 + 0.1, 0.02, 0.14, M.timber);   // (and a finger proud of the wall's posts)
    // the sill goes through the wall: the cross and the pane stand on it, inside it is a ledge
    const deep = style === 'cabin' ? 0.34 : 0.285;
    wbox(side, u0 - 0.16, u1 + 0.16, v0 - 0.08, v0 + 0.01, (deep - 0.14) / 2, deep + 0.14, M.timber);
    if (style === 'cabin') {
      // A log wall leaves out every course that reaches into the opening: under the sill a hewn breast down into
      // the next whole log, over the lintel a piece up into the next one, and boards lining the opening through the
      // wall (the cut ends of the logs and the clay are behind them)
      let below = -1, above = -1;
      for (let i = 0; i < logN; i++) { const y = logY(side, i); if (y + LOG_R <= v0) below = y; else if (y - LOG_R >= v1 && above < 0 && y <= wy - LOG_R * 0.6) above = y; }
      if (below > 0 && v0 - 0.07 - below > 0.02) wbox(side, u0 - 0.085, u1 + 0.085, below, v0 - 0.07, 0.155, 0.25, M.timber);
      if (above > 0 && above - (v1 + 0.09) > 0.02) wbox(side, u0 - 0.085, u1 + 0.085, v1 + 0.09, above, 0.155, 0.25, M.timber);
      for (const a of [-1, 1]) wbox(side, a < 0 ? u0 - 0.07 : u1 - 0.006, a < 0 ? u0 + 0.006 : u1 + 0.07, v0, v1, 0.21, 0.24, M.timber);
      wbox(side, u0 - 0.07, u1 + 0.07, v1 - 0.004, v1 + 0.08, 0.21, 0.24, M.timber);
    }
    for (const a of [-1, 1]) wbox(side, a < 0 ? u0 - 0.1 : u1 - 0.012, a < 0 ? u0 + 0.012 : u1 + 0.1, v0, v1 - 0.01, 0.02, 0.14, M.timber);   // (up to the lintel, not into it)
    wbox(side, u - 0.02, u + 0.02, v0, v1, 0.1, 0.04, M.timber);
    wbox(side, u0, u1, yc + 0.03, yc + 0.07, 0.1, 0.03, M.timber);   // (thinner than the upright bar: where they cross no two faces lie in one plane)
    for (const sgn of [-1, 1]) {   // shutters
      const sk = kit(), hw2 = W / 2;
      for (let i = 0; i < 3; i++) sk.box(hw2 / 3 - 0.008, H + 0.06, 0.04, trim, sgn * (i + 0.5) * hw2 / 3, 0, 0);
      for (const y of [-H * 0.3, H * 0.3]) sk.box(hw2 - 0.04, 0.07, 0.03, trim, sgn * hw2 / 2, y, -0.035);
      const sh = sk.build(), [sx, sy, sz] = S.P(sgn > 0 ? u1 + 0.1 : u0 - 0.1, yc, -0.05);
      sh.position.set(sx, sy, sz);
      // the shutter reaches along the wall away from the window (local x -> along the wall), swung a little out
      const a = 0.35;
      sh.rotation.y = side === 'f' ? sgn * a : side === 'l' ? -Math.PI / 2 - sgn * a : -Math.PI / 2 + sgn * a;
      g.add(sh);
    }
  }

  // ---- the roof
  const L = d + 2 * over, slope = (hw + over) / Math.cos(pitch);
  for (const s of [-1, 1]) {
    const E = [s * (hw + over), wy - over * tp], dir = [-s * Math.cos(pitch), Math.sin(pitch)], nrm = [s * Math.sin(pitch), Math.cos(pitch)];
    const P = (along, out) => [E[0] + dir[0] * along + nrm[0] * out, E[1] + dir[1] * along + nrm[1] * out];
    // boards under it all (the ceiling one sees from inside)
    { const [x, y] = P(slope / 2, 0.02); k.box(slope, 0.04, L, M.planks, x, y, 0, 0, 0, -s * pitch); }
    if (roof === 'thatch') {
      // courses: each reaches less far up and is a step thicker. One body a slope, its outline the steps (boxes would
      // lie in each other, their hidden faces a finger under the ones seen: from afar those flicker through); cut
      // upright over the ridge, where the two slopes meet
      const o = c => 0.34 + c * 0.08, f = c => slope * (1 - c * 0.22);
      const tg = prismG([[0, 0.04], [slope + tp * 0.04, 0.04], [slope + tp * o(0), o(0)], [f(1), o(0)], [f(1), o(1)], [f(2), o(1)], [f(2), o(2)], [f(3), o(2)], [f(3), o(3)], [0, o(3)]], L, M.thatch);
      k.put(tg, M.thatch, E[0], E[1], 0, 0, s > 0 ? Math.PI : 0, pitch);
      // the fringe: straw hanging from the eave
      const fr = new THREE.Mesh(new THREE.PlaneGeometry(L + 0.15, 0.5), fringe(M));
      const uv = fr.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (L + 0.15) / 1.6);
      const [fx, fy] = P(0.05, 0.3); fr.position.set(fx + s * 0.03, fy - 0.24, 0); fr.rotation.set(0, s * Math.PI / 2, 0); fr.rotateX(-0.25); g.add(fr);
    } else {
      // shingles: rows of short boards, each lying over the one below (tilted by as much as a row is thick: it lies on
      // the next, not in it)
      const rows = Math.ceil(slope / 0.26);
      for (let i = 0; i < rows; i++) {
        const [x, y] = P(0.16 + i * 0.26, 0.085);
        k.put(boxG(0.38, 0.034, L, M.shingle), M.shingle, x, y, 0, 0, 0, -s * pitch + s * 0.135);
      }
    }
    // rafters inside under the boards, beam ends standing out under the eaves (the tie beams, below)
    for (let z = -hd + 0.3; z <= hd - 0.29; z += hall ? 1.4 : 1.2) {
      const [ax, ay] = P(over, -0.08), [bx, by] = P(slope - 0.1, -0.08);
      k.log(0.07, M.timber, ax, ay, z, bx, by, z, 7);
    }
  }
  // between the top of a long wall and the roof over it a wedge is open (the roof meets the wall at its outer edge,
  // the wall is thick): a board stands on the wall's inner edge up into the roof's boards
  for (const side of ['l', 'r']) wbox(side, -hd + 0.22, hd - 0.22, wy, wy + 0.3 * tp + 0.02, 0.285, 0.03, M.planks);
  // the ridge
  if (roof === 'thatch') k.cyl(0.32, 0.32, L + 0.12, M.thatch, 10, 0, ridge + 0.3 / Math.cos(pitch) + 0.02, 0, Math.PI / 2, 0, 0);
  else for (const s of [-1, 1]) k.box(0.36, 0.05, L + 0.04, M.shingle, s * 0.12, ridge + 0.16, 0, 0, 0, -s * 0.55);
  if (h.louver) louver(k, M, ridge, roof === 'thatch' ? M.thatch : M.shingle);   // (shire.js: where a hall's smoke goes out)
  // tie beams across, their ends out under the eaves; in a hall a ridge beam on king posts with braces
  let tz = [];
  for (let z = -hd + 0.25; z <= hd - 0.24; z += hall ? 2.8 : 2.4) tz.push(z);
  if (tz[tz.length - 1] < hd - 0.6) tz.push(hd - 0.25);
  // a hall's posts carry its beams: one beam over every row of posts and one at either gable; the bay between the
  // rows stays open over the fire, up to the louver
  const rows = hall ? [...new Set((h.layout || []).filter(f => f[0] === 'post').map(f => f[2]))].sort((a, b) => a - b) : [];
  if (rows.length) tz = [-hd + 0.25, ...rows.filter(z => z > -hd + 0.9 && z < hd - 0.9), hd - 0.25];
  const ty = wy - 0.52;   // low enough that the ends stand out under the eaves
  for (const z of tz) k.box(w + 0.7, 0.24, 0.24, M.timber, 0, ty, z);
  if (hall) {
    k.log(0.14, M.timber, 0, ridge - 0.2, -hd - over + 0.1, 0, ridge - 0.2, hd + over - 0.1, 9, M.ends);
    for (const z of tz) {
      const y0 = ty + 0.12, y1 = ridge - 0.2;
      k.box(0.22, y1 - y0, 0.22, M.timber, 0, (y0 + y1) / 2, z);
      for (const a of [-1, 1]) k.box(0.13, 1.7, 0.13, M.timber, a * 0.55, y0 + 0.65, z, 0, 0, a * 0.85);
    }
  }
  // gables: upright boards up to the roof, a cross of timbers, barge boards crossing over the ridge
  for (const side of ['f', 'b']) {
    const sz = side === 'f' ? -1 : 1, nb = Math.ceil(w / 0.24), bwg = w / nb;
    if (h.walls === 'frame') frameGable({ k, M, wy, hw, hd, roofY }, sz);
    else {
      // the boards and the lining inside: each one piece that follows the roof, a finger up into its boards (boards
      // cut square would stand out through a thin roof); a batten over every joint
      const tri = [[-hw, wy], [hw, wy], [hw, wy + 0.02], [0, ridge + 0.02], [-hw, wy + 0.02]];
      k.put(prismG(tri, 0.07, M.planks), M.planks, 0, 0, sz * (hd - 0.12));
      k.put(prismG(tri, 0.04, M.planks), M.planks, 0, 0, sz * (hd - 0.22));
      for (let i = 0; i < nb - 1; i++) { const xe = -hw + (i + 1) * bwg, te = roofY(Math.abs(xe)); if (te - wy > 0.1) k.box(0.07, te - wy, 0.03, M.timber, xe, (wy + te) / 2, sz * (hd - 0.075)); }
    }
    // the timbers before the gable, each a finger before the one it crosses or runs into: a framed gable's studs and
    // collar (shire.js), the cross, the beam along the gable's foot
    const gz = h.walls === 'frame' ? 0.06 : 0;
    const xr = hw * 0.5, yt = wy + (hw - xr) * tp * 0.92;
    for (const a of [-1, 1]) {
      const ax = a * xr, ay = wy + 0.05, bx = -a * xr * 0.15, by = Math.min(yt, roofY(xr * 0.15) - 0.15);
      // (one a little before the other: they cross)
      k.box(Math.hypot(bx - ax, by - ay), 0.16, 0.12, M.timber, (ax + bx) / 2, (ay + by) / 2, sz * (hd - 0.06 + gz + (a > 0 ? 0.03 : 0)), 0, 0, Math.atan2(by - ay, bx - ax));
    }
    k.box(w + 0.3, 0.2, 0.2 + gz, M.timber, 0, wy + 0.04, sz * (hd - 0.04 + gz / 2));
    for (const s of [-1, 1]) {
      // over the roof's cut edge (as thick as the thatch, or the shingles), reaching past the ridge where they cross
      const bl = slope + 0.62, up = roof === 'thatch' ? 0.31 : 0.09, bh = roof === 'thatch' ? 0.68 : 0.24;   // (longer and deeper than the roof's cut end: its faces not the roof's)
      const cx = s * (hw + over) / 2 - s * 0.27 * Math.cos(pitch) + s * Math.sin(pitch) * up;
      const cy = wy - over * tp + (hw + over) * tp / 2 + 0.27 * Math.sin(pitch) + Math.cos(pitch) * up;
      // (the roof's cut end lies against them; one board thicker than the other, out and in: where they cross over
      // the ridge neither's face is the other's)
      const bt = s > 0 ? 0.14 : 0.08, bz = L / 2 + 0.04;
      k.box(bl, bh, bt, M.timber, cx, cy, sz * bz, 0, 0, -s * pitch);
      if (h.finials === 'dragon') dragonHead(k, M, cx - s * Math.cos(pitch) * bl / 2, cy + Math.sin(pitch) * bl / 2, sz * bz, s, pitch);
    }
  }

  // ---- the porch (in front of the door): a deck, two posts, a beam, a little roof
  if (h.porch) {
    const [pw, pd] = Array.isArray(h.porch) ? h.porch : [Math.min(w - 1, 6), 1.9];
    const py = FLOOR + (hall ? 2.95 : 2.55), z0 = -hd, z1 = -hd - pd;
    k.box(pw, 0.1, pd, M.planks, 0, 0.1, (z0 + z1) / 2);
    k.box(pw, 0.12, 0.27, M.planks, 0, 0.04, z1 - 0.135);   // (the step before the deck, not in it)
    for (const a of [-1, 1]) {
      const x = a * (pw / 2 - 0.15);
      k.box(0.24, py, 0.24, M.timber, x, py / 2, z1 + 0.15);
      for (const y of [0.4, py - 0.5]) k.put(new THREE.TorusGeometry(0.14, 0.02, 4, 10), M.sack, x, y, z1 + 0.15, Math.PI / 2);
      k.box(0.12, 0.85, 0.12, M.timber, x, py - 0.35, z1 + 0.45, 0.75 * -1, 0, 0);
      k.box(0.2, 0.2, pd + 0.3, M.timber, x, py + 0.1, (z0 + z1) / 2);
    }
    k.box(pw + 0.4, 0.24, 0.24, M.timber, 0, py + 0.12, z1 + 0.15);
    const hi = py + 0.75, lo = py + 0.22, run = pd + 0.4, a = Math.atan2(hi - lo, run), len = Math.hypot(hi - lo, run);
    const cz = (z0 + (z1 - 0.4)) / 2, cy = (hi + lo) / 2;
    if (roof === 'thatch') {
      // (the thatch lies on the boards, out past them on every side: no face of it is one of theirs)
      k.put(boxG(len + 0.06, 0.32, pw + 0.66, M.thatch), M.thatch, 0, cy + 0.18 * Math.cos(a), cz - 0.18 * Math.sin(a), 0, Math.PI / 2, -a);
      const fr = new THREE.Mesh(new THREE.PlaneGeometry(pw + 0.6, 0.42), fringe(M));
      const uv = fr.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (pw + 0.6) / 1.6);
      fr.position.set(0, lo - 0.05, z1 - 0.42); fr.rotation.x = 0.2; g.add(fr);
    } else {
      for (let i = 0; i * 0.26 < len; i++) {
        const t = (i * 0.26 + 0.13) / len, y = lo + (hi - lo) * t + 0.08, z = (z1 - 0.4) + run * t;
        k.put(boxG(0.38, 0.034, pw + 0.6, M.shingle), M.shingle, 0, y, z, 0, Math.PI / 2, -a + 0.135);
      }
    }
    k.box(pw + 0.6, 0.04, len, M.planks, 0, cy, cz, -a, 0, 0);
  }

  // ---- the furnishing (baked layout)
  const blanket = paint(M, h.blanket || '#6b4a3a', 'plaster', 1.5);
  let hearthAt = null, pitAt = null, standAt = null;
  (h.layout || []).forEach(([kind, x, z, rdeg], idx) => {
    const ry = THREE.MathUtils.degToRad(rdeg || 0);
    // candles here make a group one lights and puts out together (its id as the baker names it)
    k.group = ['table', 'longtable', 'candlestand', 'chandelier'].includes(kind) ? `${h.id}_${kind}_${idx}` : null;
    k.frame(x, FLOOR, z, ry, () => {
      switch (kind) {
        case 'bed': bed(k, M, blanket); break;
        case 'table': table(k, M, R, glow, 1.5, 0.84); break;
        case 'longtable': table(k, M, R, glow, 3.2, 1.0); break;
        case 'bench': bench(k, M, 1.6); break;
        case 'longbench': bench(k, M, 3.1); break;
        case 'stool': stool(k, M); break;
        case 'shelf': shelf(k, M, R); break;
        case 'chest': chest(k, M); break;
        case 'barrel': barrelG(k, M, 0, 0, 0); break;
        case 'crate': crate(k, M); if (R() < 0.5) k.frame(0.05, 0, 0.02, 0.4, () => crate(k, M, 0.55, 0.78)); break;
        case 'sacks': for (const [sx, sz2, sc] of [[-0.18, 0, 1], [0.2, 0.05, 0.9], [0, -0.12, 0.8]]) k.put(new THREE.SphereGeometry(0.3, 10, 8), M.sack, sx, 0.2 * sc, sz2, 0, R(0, 3), 0, 1.0 * sc, 0.7 * sc, 0.8 * sc); break;
        case 'rug': k.box(kind === 'rug' && hall ? 2.6 : 2.0, 0.012, hall ? 1.8 : 1.4, rugMat(h.rug || '#7d2f3c'), 0, 0.006, 0); break;
        case 'hearth': hearth(k, M, glow); hearthAt = [x, z]; break;
        case 'firepit': firepit(k, M, R, 3.2, 1.3); pitAt = [x, z]; break;
        case 'throne': throne(k, M); break;
        case 'post': post(k, M, wh - 0.52 - 0.12); break;
        case 'rack': rack(k, M); break;
        case 'shields': shields(k, M, trim); break;
        case 'herbs': herbs(k, M, R); break;
        case 'counter': counter(k, M, R); break;
        case 'pot': pot(k, M); break;
        case 'firewood': firewood(k, M, R); break;
        case 'chandelier': chandelier(k, M, glow, wy - 0.75 - FLOOR, ridge - 0.3 - FLOOR); break;
        case 'candlestand': candlestand(k, M, glow); standAt = [x, z, ry]; break;
      }
    });
  });
  // a hearth's chimney: from the hood up through the roof
  if (hearthAt) {
    const [x, z] = hearthAt, cz = z + 0.08, top = roofY(x) + 1.0;
    k.box(0.62, top - (FLOOR + 2.35), 0.62, M.stone, x, (top + FLOOR + 2.35) / 2, cz);
    k.box(0.78, 0.1, 0.78, M.stone, x, top + 0.05, cz);
    const fl = flames(0.5, 0.65, 0.31); fl.mesh.position.set(x, FLOOR + 0.22, z + 0.05); g.add(fl.mesh); tickers.push(fl.tick);
    if (!h.lit) src.show = [fl.mesh];   // a fire not kept: lit in the evening with the light, out at bedtime
  }
  // the candles: a flame each, as big as a candle's flame (2.5 cm wide, 6 cm high), and a small light for the group
  const candles = [];
  for (const { p, g: id } of k.flames) {
    if (!id) continue;
    let c = candles.find(e => e.id === id);
    if (!c) { c = { id, flames: [], at: new THREE.Vector3(), on: true }; candles.push(c); }
    const f = flameSprite(); f.userData.base = [0.026, 0.06]; f.position.copy(p); f.scale.set(0.026, 0.06, 1); f.renderOrder = 5; g.add(f);
    c.flames.push(f); c.at.add(p);
  }
  for (const c of candles) {
    c.at.divideScalar(c.flames.length);
    c.r = Math.max(...c.flames.map(f => f.position.distanceTo(c.at))) + 0.15;   // how big a target the group is
    c.light = new THREE.PointLight(0xffa850, 0, 2.6 + c.flames.length * 0.35, 2);
    c.light.position.copy(c.at); c.light.position.y += 0.08; g.add(c.light);
    c.lightBase = 0.5 * c.flames.length;
  }
  // the light inside: by the hearth (or the fire pit), else in the middle
  if (pitAt) {
    const fl = flames(1.0, 1.2, 0.47, 3); fl.mesh.position.set(pitAt[0], FLOOR + 0.06, pitAt[1]); g.add(fl.mesh); tickers.push(fl.tick);
    const l = new THREE.PointLight(0xff8a3a, 0, 14, 2); l.position.set(pitAt[0], FLOOR + 1.3, pitAt[1]); g.add(l);
    lights.push({ kind: 'fire', always: true, light: l, lightBase: 14, halos: [], rows: [row(l, 14, 0xff8a3a, 12)] });
  } else if (h.lit) {
    const l = new THREE.PointLight(0xffa04a, 0, 9, 2);
    if (hearthAt) l.position.set(hearthAt[0], FLOOR + 1.0, hearthAt[1] - 0.6); else l.position.set(0, 1.8, 0);
    g.add(l); src.light = l; src.lightBase = 6; src.rows.push(row(l, 9, 0xffa04a, 6));
  } else if (!h.dark && !standAt) {
    // no fire kept here: a small hearth fire in the evening, out when the people go to bed (candles light themselves)
    const l = new THREE.PointLight(0xffa04a, 0, 7, 2);
    if (standAt) l.position.set(standAt[0], FLOOR + 1.45, standAt[1] - 0.15);
    else if (hearthAt) l.position.set(hearthAt[0], FLOOR + 1.0, hearthAt[1] - 0.6); else l.position.set(0, 1.7, 0);
    g.add(l); src.light = l; src.lightBase = 2.6; src.rows.push(row(l, 7, 0xffa04a, 2.6));
  }
  if (!h.dark) lights.push(src);

  g.add(k.build());
  return { group: g, door, tickers, candles };
}

// flames on crossed planes (the fire's shader, build.js); several sets along x for a long fire
function flames(size, height, seed, sets = 1) {
  const m = flameMaterial(seed), geos = [];
  for (let j = 0; j < sets; j++) for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(size, height); p.translate(0, height / 2, 0); p.rotateY(i * Math.PI / 3 + seed + j);
    p.translate(sets > 1 ? (j - (sets - 1) / 2) * 0.95 : 0, 0, 0); geos.push(p.toNonIndexed());
  }
  const mesh = new THREE.Mesh(mergeGeos(geos), m); mesh.renderOrder = 5;
  return { mesh, tick: t => { m.uniforms.uT.value = t; } };
}
function mergeGeos(list) {
  const n = list.reduce((a, g) => a + g.attributes.position.count, 0), out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const arr = new Float32Array(n * size); let o = 0;
    for (const g of list) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}
