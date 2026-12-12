// Ground clutter of content/core/flora (clutter.bin, placed by tools/bake/clutter.py): stones, boulders, ferns,
// bushes, dead wood. Drawn near the player as instances, refilled as one walks; boulders reach further than ferns.
// Rocks are shaped here (noise on a sphere) and wear the ground's rock texture with moss on top; the fern is a CC0
// model; bushes come from the tree generator; logs are bark-covered trunks.

import * as THREE from 'three';
import { wind } from './wind.js';
import { alphaDepthPass, seasonPatch } from './flora.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Tree } from '../vendor/ez-tree/index.js';
import { TreePreset } from '../vendor/ez-tree/presets/index.js';

const CELL = 64;
// how far each kind is drawn at quality scale 1, and how many of a variant at most
const REACH = { stone: 55, boulder: 260, fern: 34, bush: 70, log: 60, cliff: 240, stump: 90, twigs: 45, roots: 55, mosspatch: 38 };
const CAP = { stone: 3000, boulder: 1500, fern: 6000, bush: 1500, log: 400, cliff: 1400, stump: 300, twigs: 500, roots: 400, mosspatch: 400 };
// how far each kind spreads over the ground (metres at scale 1): it sits at the lowest ground under that
const SPREAD = { stone: 0.3, boulder: 0.7, fern: 0.45, bush: 0.8, stump: 0.6, twigs: 0.4, roots: 0.6, mosspatch: 0.5 };
// the forest floor's things are not in clutter.bin: they are strewn here, by rule, around the trees (the same on every
// machine). How much room each takes (metres at scale 1): nothing lies into anything else
const ROOM = { stone: 0.4, boulder: 1.0, fern: 0.5, bush: 0.9, log: 2.3, cliff: 1.5, stump: 0.9, twigs: 0.7, roots: 0.95, mosspatch: 0.8 };
const STREWN = ['stump', 'twigs', 'roots', 'mosspatch'];

function hash3(x, y, z, s) { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.3) * 43758.5453; return v - Math.floor(v); }
function vnoise(x, y, z, s) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t, h = (a, b, c) => hash3(ix + a, iy + b, iz + c, s);
  return L(L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v), L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v), w);
}

// a rock: a sphere pushed by layered noise, a flat-ish bottom, wider than high; box-projected UVs
function rockGeometry(seed, detail = 4, shape = [1.25, 0.72, 1]) {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, detail));
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = vnoise(v.x * 1.3, v.y * 1.3, v.z * 1.3, seed) * 0.55 + vnoise(v.x * 3.1, v.y * 3.1, v.z * 3.1, seed + 1) * 0.3
            + vnoise(v.x * 7.0, v.y * 7.0, v.z * 7.0, seed + 2) * 0.15;
    v.multiplyScalar(0.72 + n * 0.55);
    v.y = v.y < -0.15 ? -0.15 + (v.y + 0.15) * 0.25 : v.y;   // sits on the ground
    v.x *= shape[0]; v.y *= shape[1]; v.z *= shape[2];
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const [a, b] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = a * 0.6; uv[i * 2 + 1] = b * 0.6;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.translate(0, 0.08, 0);
  return g;
}

async function tex(url, srgb) {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// bushes and ferns in the wind: low plants bend more for their height than trees, and flutter less far
const PLANT_BEND = 0.09, PLANT_FLUTTER = 0.025;

function bushVariant(preset, seed) {
  const t = new Tree();
  const json = JSON.parse(JSON.stringify(TreePreset[preset]));
  json.seed = seed;
  for (const l in json.branch.sections) json.branch.sections[l] = Math.max(1, Math.round(json.branch.sections[l] * 0.5));
  for (const l in json.branch.segments) json.branch.segments[l] = Math.max(3, Math.round(json.branch.segments[l] * 0.6));
  json.leaves.count = Math.max(1, Math.round(json.leaves.count * 0.45)); json.leaves.size *= 1.4; json.leaves.billboard = 'single';
  t.loadFromJson(json); t.generate();
  const bb = new THREE.Box3().setFromObject(t);
  seasonPatch(wind.patch(t.branchesMesh.material, PLANT_BEND), 'snow');
  seasonPatch(wind.patch(t.leavesMesh.material, PLANT_BEND, PLANT_FLUTTER), 'leaves');   // bushes colour and drop like the trees
  t.leavesMesh.material.userData.seasonal = true;
  return { parts: [[t.branchesMesh.geometry, t.branchesMesh.material], [t.leavesMesh.geometry, t.leavesMesh.material]], unit: 1 / (bb.max.y - bb.min.y), wind: true };
}

export async function loadClutter(contentBase, ground, scene, say = () => {}, flora = null) {
  say('Scattering stones and ferns…');
  const meta = await (await fetch(`${contentBase}/core/flora/flora.json`)).json();
  const c = meta.clutter; if (!c) return { configure() {}, update() {}, stats: () => ({}) };
  const raw = new DataView(await (await fetch(`${contentBase}/core/flora/${c.file}`)).arrayBuffer());
  const G = `${contentBase}/core/assets/ground`;
  const [rockC, rockN, mossC] = await Promise.all([tex(`${G}/rock_color.webp`, true), tex(`${G}/rock_normal.webp`), tex(`${G}/moss_color.webp`, true)]);

  // rock material: the ground's rock, moss where the top faces the sky
  const rockMat = new THREE.MeshStandardMaterial({ map: rockC, normalMap: rockN, roughness: 0.95 });
  rockMat.onBeforeCompile = sh => {
    sh.uniforms.tMoss = { value: mossC };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = normalize(mat3(modelMatrix) * objectNormal).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMoss; varying float vUp;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float moss = smoothstep(0.45, 0.8, vUp);
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.9, 0.92, 0.95), texture2D(tMoss, vMapUv * 1.7).rgb * vec3(0.8, 0.9, 0.7), moss * 0.85);`);
  };
  const variants = { stone: [], boulder: [], fern: [], bush: [], log: [], cliff: [], stump: [], twigs: [], roots: [], mosspatch: [] };
  // real rocks (Poly Haven CC0, simplified by tools/bake/rocks.py); the shaped ones stay as a fallback
  const rocks = {};
  const loader = new GLTFLoader();
  // (rock_face_01/02 are open surface scans: hollow from behind, not for free-standing rocks)
  await Promise.all(['rock_07', 'rock_09'].map(async n => {
    try {
      const gl = await loader.loadAsync(`${contentBase}/core/assets/rocks/${n}/${n}.gltf`);
      let mesh = null; gl.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
      mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox, size = bb.getSize(new THREE.Vector3());
      mesh.material.roughness = 1; mesh.material.color.setScalar(1.35);   // the scans are dark; lifted to sit with the ground's rock
      rocks[n] = { geo: mesh.geometry, mat: mesh.material, maxDim: Math.max(size.x, size.y, size.z), height: size.y };
    } catch (e) { console.warn('rock', n, e); }
  }));
  const real = (n, by) => rocks[n] && { parts: [[rocks[n].geo, rocks[n].mat]], unit: 1 / (by === 'height' ? rocks[n].height : rocks[n].maxDim) };
  for (const [kind, list, by, tilt] of [['stone', ['rock_07', 'rock_09'], 'max']]) {
    for (const n of list) { const v = real(n, by); if (v) { if (tilt) v.tilt = tilt; variants[kind].push(v); } }
  }
  for (const s of [3, 7, 11]) {   // boulders and rock faces: shaped here (and stones, if the models are missing)
    const g = rockGeometry(s);
    if (!variants.stone.length) variants.stone.push({ parts: [[g, rockMat]], unit: 1 });
    variants.boulder.push({ parts: [[g, rockMat]], unit: 1 });
    variants.cliff.push({ parts: [[rockGeometry(s + 20, 3, [1.35, 1.45, 0.5]), rockMat]], unit: 1, tilt: 0.42 });
  }
  // fern (Poly Haven fern_02, CC0)
  try {
    const gl = await new GLTFLoader().loadAsync(`${contentBase}/core/assets/plants/fern_02/fern_02_1k.gltf`);
    const parts = [];
    gl.scene.updateMatrixWorld(true);
    gl.scene.traverse(o => { if (o.isMesh) { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); parts.push([g, o.material]); } });
    const bb = new THREE.Box3().setFromObject(gl.scene);
    for (const [, m] of parts) { m.side = THREE.DoubleSide; if (m.alphaTest === 0) m.alphaTest = 0.5; wind.patch(m, PLANT_BEND, PLANT_FLUTTER); }
    variants.fern.push({ parts, unit: 1 / Math.max(0.01, bb.max.y - bb.min.y), wind: true });
  } catch (e) { console.warn('fern', e); }
  // bushes
  variants.bush.push(bushVariant('Bush 1', 5), bushVariant('Bush 2', 9));
  // a fallen log: a bark-covered trunk lying on its side
  const [barkC, barkN] = await Promise.all([tex(new URL('../vendor/ez-tree/assets/bark/oak_color_1k.jpg', import.meta.url).href, true),
                                            tex(new URL('../vendor/ez-tree/assets/bark/oak_normal_1k.jpg', import.meta.url).href)]);
  barkC.repeat.set(2, 3); barkN.repeat.set(2, 3);
  const logG = new THREE.CylinderGeometry(0.22, 0.28, 4.5, 10, 4); logG.rotateZ(Math.PI / 2); logG.translate(0, 0.2, 0);
  variants.log.push({ parts: [[logG, new THREE.MeshStandardMaterial({ map: barkC, normalMap: barkN, roughness: 0.95, color: 0x8a8070 })]], unit: 1 });

  // the forest floor's things (Poly Haven, CC0; the scans made light by tools/bake/rocks.py): stumps, dry branches,
  // roots, a dead trunk among the logs, and moss: its tufts of a few centimetres gathered into patches
  const forest = async (n, unit = 1) => {
    const gl = await loader.loadAsync(`${contentBase}/core/assets/forest/${n}/${n}.gltf`);
    let mesh = null; gl.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
    mesh.material.roughness = 1; mesh.material.metalness = 0;
    return { parts: [[mesh.geometry, mesh.material]], unit };
  };
  for (const [kind, n, unit] of [['stump', 'tree_stump_01'], ['stump', 'tree_stump_02'], ['twigs', 'dry_branches_medium_01'], ['roots', 'pine_roots_a'],
                                 ['roots', 'pine_roots_b'], ['log', 'dead_tree_trunk', 1.48]]) {
    try { variants[kind].push(await forest(n, unit)); } catch (e) { console.warn('forest', n, e); }
  }
  try {
    const gl = await loader.loadAsync(`${contentBase}/core/assets/forest/moss_01/moss_01.gltf`);
    const tufts = []; let mat = null;
    gl.scene.traverse(o => { if (o.isMesh) { const g = o.geometry.clone(); g.computeBoundingBox(); const c = g.boundingBox.getCenter(new THREE.Vector3());
      g.translate(-c.x, -g.boundingBox.min.y, -c.z); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      tufts.push(g); mat = o.material; } });
    mat.transparent = false; mat.alphaTest = 0.5; mat.depthWrite = true; mat.side = THREE.DoubleSide; mat.roughness = 1; mat.metalness = 0;
    wind.patch(mat, PLANT_BEND, PLANT_FLUTTER);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (let pv = 0; pv < 3; pv++) {   // three patches: thick in the middle, thinning out to 0.75 m
      const parts = [];
      for (let i = 0; i < 150; i++) {
        const r = 0.75 * Math.pow(hash3(i, pv, 1, 5), 0.7), a = hash3(i, pv, 2, 5) * Math.PI * 2;
        p.set(Math.cos(a) * r, 0, Math.sin(a) * r); q.setFromAxisAngle(up, hash3(i, pv, 3, 5) * Math.PI * 2); s.setScalar(2.0 + 1.8 * hash3(i, pv, 4, 5));
        parts.push(tufts[Math.floor(hash3(i, pv, 6, 5) * tufts.length) % tufts.length].clone().applyMatrix4(m4.compose(p, q, s)));
      }
      variants.mosspatch.push({ parts: [[mergeGeometries(parts), mat]], unit: 1, wind: true });
    }
  } catch (e) { console.warn('forest moss', e); }

  // instanced meshes per variant and part
  const all = [];
  for (const kind of [...c.kinds, ...STREWN]) for (const v of variants[kind] || []) {
    v.meshes = v.parts.map(([g, m]) => {
      const im = new THREE.InstancedMesh(g, m, CAP[kind]);
      im.count = 0; im.frustumCulled = false; im.castShadow = kind === 'boulder' || kind === 'bush' || kind === 'cliff' || kind === 'stump'; im.receiveShadow = true;
      if (m.alphaTest > 0 && m.map) im.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: m.map, alphaTest: m.alphaTest });
      if (v.wind) im.customDepthMaterial = wind.patch(im.customDepthMaterial || new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), PLANT_BEND, m.alphaTest > 0 ? PLANT_FLUTTER : 0);
      if (m.userData.seasonal) seasonPatch(im.customDepthMaterial, 'cut');
      if (kind === 'fern') { m.userData.fern = true; m.userData.base = m.color.clone(); }
      scene.add(im);
      if (m.alphaTest > 0 && m.map) {   // fern fronds and bush leaves: depth first, then each pixel lit once (as the trees' leaves)
        if (!m.userData.pre) { m.userData.pre = alphaDepthPass(m, PLANT_BEND, PLANT_FLUTTER); if (m.userData.seasonal) seasonPatch(m.userData.pre, 'cut'); }
        const d = new THREE.InstancedMesh(g, m.userData.pre, CAP[kind]);
        d.instanceMatrix = im.instanceMatrix; d.count = 0; d.frustumCulled = false; d.renderOrder = -10;
        scene.add(d); im.pre = d;
      }
      return im;
    });
    v.kind = kind; all.push(v);
  }
  // the records into 64 m cells
  const [x0, z0] = ground.meta.extent, cells = new Map(), byId = new Map();
  const n = raw.byteLength / 7;
  for (let i = 0; i < n; i++) {
    const x = raw.getInt16(i * 7, true) / 10, z = raw.getInt16(i * 7 + 2, true) / 10;
    const s = raw.getUint8(i * 7 + 4) / 20, kind = c.kinds[raw.getUint8(i * 7 + 5)], r = raw.getUint8(i * 7 + 6) / 256 * Math.PI * 2;
    const vs = variants[kind]; if (!vs || !vs.length) continue;
    const key = Math.floor((x - x0) / CELL) + ',' + Math.floor((z - z0) / CELL);
    if (!cells.has(key)) cells.set(key, []);
    // on the ground where it lies, not over it: a plant or a stone at the lowest ground under its spread (on a slope
    // it sinks a little on the high side rather than float on the low one); a fallen log follows the slope end to end
    let y, lean = 0;
    if (kind === 'log') {
      const hl = 2.1 * s, ex = Math.cos(r) * hl, ez = -Math.sin(r) * hl;
      const h1 = ground.height(x - ex, z - ez), h2 = ground.height(x + ex, z + ez), hc = ground.height(x, z);
      lean = Math.atan2(h2 - h1, 2 * hl);
      y = Math.min((h1 + h2) / 2, hc) - 0.06 * s;
    } else {
      const spread = (SPREAD[kind] || 0) * s;
      let h = ground.height(x, z);
      if (spread > 0) for (let a = 0; a < 6; a++) h = Math.min(h, ground.height(x + Math.cos(a * 1.047) * spread, z + Math.sin(a * 1.047) * spread));
      y = h - (kind === 'cliff' ? s * 0.45 : kind === 'boulder' ? s * 0.18 : kind === 'stone' ? s * 0.1 : 0.03);
    }
    const o = { id: i, x, y, z, s, r, lean, v: vs[i % vs.length], kind };
    cells.get(key).push(o); byId.set(i, o);
  }

  // the forest floor's things, strewn around the trees: each tree's number decides what lies by it and where; only
  // where there is room (no trunk, nothing of the clutter, nothing strewn before), not on roads, sand, rock or steep
  // ground. The house does not know them (as the clutter: one walks through)
  let occupied = () => false;
  if (flora && flora.trees) {
    const W1 = ground.weights2.image.data, { nx, nz, step } = ground.meta, [, , gx1, gz1] = ground.meta.extent;
    const open = (x, z) => {   // no road, no sand, no rock here
      if (x < x0 + 2 || z < z0 + 2 || x > gx1 - 2 || z > gz1 - 2) return false;
      const i = (Math.round((z - z0) / step) * nx + Math.round((x - x0) / step)) * 4;
      return W1[i] < 60 && W1[i + 1] < 12 && W1[i + 2] < 12;
    };
    const G = 8, taken = new Map(), gk = (x, z) => Math.floor(x / G) + ',' + Math.floor(z / G);
    const take = (x, z, r) => { const k = gk(x, z); if (!taken.has(k)) taken.set(k, []); taken.get(k).push([x, z, r]); };
    const free = (x, z, r) => {
      const ci = Math.floor(x / G), cj = Math.floor(z / G);
      for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const [ox, oz, or] of taken.get(i + ',' + j) || [])
        if (Math.hypot(ox - x, oz - z) < r + or) return false;
      return true;
    };
    occupied = (x, z, r) => !free(x, z, r);
    for (const t of flora.trees) take(t.x, t.z, 0.45 * t.s);
    for (const list of cells.values()) for (const o of list) take(o.x, o.z, (ROOM[o.kind] || 0.5) * o.s);
    const H = (i, k) => hash3(i, k, 7, 3);
    const lay = (kind, i, salt, x, z, s) => {
      const vs = variants[kind]; if (!vs.length) return;
      const room = ROOM[kind] * s; if (!open(x, z) || !free(x, z, room)) return;
      const sp = SPREAD[kind] * s; let h = ground.height(x, z), hi = h;
      for (let a = 0; a < 6; a++) { const e = ground.height(x + Math.cos(a * 1.047) * sp, z + Math.sin(a * 1.047) * sp); h = Math.min(h, e); hi = Math.max(hi, e); }
      if (hi - h > sp * 0.45) return;   // too steep: it would stand in the air on one side
      take(x, z, room);
      const key = Math.floor((x - x0) / CELL) + ',' + Math.floor((z - z0) / CELL);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push({ x, y: h - (kind === 'mosspatch' ? 0.005 : 0.03), z, s, r: H(i, salt + 1) * Math.PI * 2, lean: 0, v: vs[Math.floor(H(i, salt + 2) * vs.length) % vs.length], kind });
    };
    flora.trees.forEach((t, i) => {
      const kind = t.v.kind; if (kind === 'palm') return;
      const around = (salt, d0, d1) => { const a = H(i, salt) * Math.PI * 2, r = (d0 + (d1 - d0) * H(i, salt + 3)) * t.s; return [t.x + Math.cos(a) * r, t.z + Math.sin(a) * r]; };
      if (H(i, 10) < (kind === 'pine' ? 0.16 : kind === 'oak' ? 0.07 : 0)) lay('roots', i, 11, ...around(12, 1.5, 1.9), 0.8 + 0.5 * H(i, 13));
      if (H(i, 20) < 0.05) lay('stump', i, 21, ...around(22, 3, 6.5), 0.75 + 0.55 * H(i, 23));
      if (H(i, 30) < 0.14) lay('twigs', i, 31, ...around(32, 1.6, 4.5), 0.8 + 0.7 * H(i, 33));
      if (H(i, 40) < (kind === 'swamp' || kind === 'fey' ? 0.2 : 0.11)) lay('mosspatch', i, 41, ...around(42, 1.4, 3.2), 0.8 + 0.6 * H(i, 43));
      if (H(i, 50) < 0.05) lay('mosspatch', i, 51, ...around(52, 1.4, 3.5), 0.7 + 0.5 * H(i, 53));
    });
  }

  let scale = 1, lastX = 1e9, lastZ = 1e9, time = 0, fernK = 1, mask = null;
  const masked = (x, z) => {   // inside a house, the smithy, the well, the fire (places.js's mask, as the grass's)
    const i = Math.floor((x - mask.x0) / mask.res), j = Math.floor((z - mask.z0) / mask.res);
    return i >= 0 && j >= 0 && i < mask.w && j < mask.h && mask.data[j * mask.w + i] > 0;
  };
  function showAll() {
    for (const v of all) for (const im of v.meshes) {
      const on = scale > 0 && (v.kind !== 'fern' || fernK > 0.05);
      im.visible = on; if (im.pre) im.pre.visible = on;
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), tq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(1, 0, 0), fwd = new THREE.Vector3(0, 0, 1), p = new THREE.Vector3(), sc = new THREE.Vector3();
  function refill(px, pz) {
    for (const v of all) v.n = 0;
    const reach = Math.max(...Object.values(REACH)) * scale, cr = Math.ceil(reach / CELL);
    const cx = Math.floor((px - x0) / CELL), cz = Math.floor((pz - z0) / CELL);
    for (let j = cz - cr; j <= cz + cr; j++) for (let i = cx - cr; i <= cx + cr; i++) {
      const list = cells.get(i + ',' + j); if (!list) continue;
      for (const o of list) {
        const R = REACH[o.kind] * scale, dx = o.x - px, dz = o.z - pz;
        if (dx * dx + dz * dz > R * R) continue;
        const v = o.v; if (v.n >= CAP[o.kind]) continue;
        if (o.gone || (mask && masked(o.x, o.z))) continue;
        q.setFromAxisAngle(up, o.r); if (o.lean) q.multiply(tq.setFromAxisAngle(fwd, o.lean)); if (v.tilt) q.multiply(tq.setFromAxisAngle(side, v.tilt)); p.set(o.x, o.y, o.z); sc.setScalar(o.s * v.unit);
        m4.compose(p, q, sc);
        for (const im of v.meshes) im.setMatrixAt(v.n, m4);
        v.n++;
      }
    }
    for (const v of all) for (const im of v.meshes) { im.count = v.n; im.instanceMatrix.needsUpdate = true; if (im.pre) im.pre.count = v.n; }
  }
  // the stumps of felled trees (flora.js: the tree is gone, its stump stands where it stood), by the tree's number
  const stumps = new Map();
  const af = new THREE.Vector3();
  // how a thing is met by the crosshair: [the middle's height over where it lies, how wide around that], by its size
  const AIM = { fern: [0.28, 0.32], boulder: [0.35, 0.8], cliff: [0.75, 0.85], stone: [0.2, 0.5] };
  return {
    /** every thing of clutter.bin that is drawn here, by its record number: {id, x, y, z, s (size), r (turn), kind} */
    things: byId,
    /** is the spot one where nothing of the clutter lies (inside a house: places.js's mask)? */
    masked(x, z) { return !!mask && masked(x, z); },
    /** the house: these things (record numbers) are picked (on) or there again */
    setGone(ids, on) { for (const id of ids) { const o = byId.get(id); if (o) o.gone = !!on; } lastX = 1e9; },
    /** a felled tree's stump: stands where the tree t stood (on), or is taken away again */
    stump(t, on) {
      const key = Math.floor((t.x - x0) / CELL) + ',' + Math.floor((t.z - z0) / CELL), had = stumps.get(t.id);
      if (had) { const list = cells.get(key); if (list) { const i = list.indexOf(had); if (i >= 0) list.splice(i, 1); } stumps.delete(t.id); }
      const vs = variants.stump;
      if (on && vs.length) {
        const s = Math.max(0.6, Math.min(1.3, 0.85 * t.s)), sp = SPREAD.stump * s; let h = ground.height(t.x, t.z);
        for (let a = 0; a < 6; a++) h = Math.min(h, ground.height(t.x + Math.cos(a * 1.047) * sp, t.z + Math.sin(a * 1.047) * sp));
        const o = { x: t.x, y: h - 0.03, z: t.z, s, r: t.turn || 0, lean: 0, v: vs[t.id % vs.length], kind: 'stump' };
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(o); stumps.set(t.id, o);
      }
      lastX = 1e9;
    },
    /**
     * The thing the crosshair is on, of those kinds ({fern: true, boulder: true, ...}; a stone only from size
     * minStone), within reach of its rim: { o, along (how far along the look) }, or null. Only what is drawn.
     */
    aimed(cam, reach, kinds, minStone = 0.8) {
      if (!(scale > 0)) return null;
      af.set(0, 0, -1).applyQuaternion(cam.quaternion);
      const c = cam.position, cx = Math.floor((c.x - x0) / CELL), cz = Math.floor((c.z - z0) / CELL);
      let best = null, bd = 1, ba = 0;
      for (let j = cz - 1; j <= cz + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) for (const o of cells.get(i + ',' + j) || []) {
        const A = AIM[o.kind]; if (!A || !kinds[o.kind] || o.gone || o.id === undefined) continue;
        if (o.kind === 'fern' && fernK <= 0.05) continue;
        if (o.kind === 'stone' && o.s < minStone) continue;
        const R = A[1] * (o.kind === 'fern' ? 1 : o.s), vx = o.x - c.x, vz = o.z - c.z;
        if (vx * vx + vz * vz > (reach + R) * (reach + R)) continue;
        if (mask && masked(o.x, o.z)) continue;
        const vy = o.y + A[0] * o.s - c.y, along = vx * af.x + vy * af.y + vz * af.z; if (along <= 0.1) continue;
        const d = Math.hypot(vx - af.x * along, vy - af.y * along, vz - af.z * along) / R;
        if (d < bd) { bd = d; best = o; ba = along - R; }
      }
      return best && { o: best, along: ba };
    },
    configure(s) { scale = s; lastX = 1e9; showAll(); },
    /** where nothing may lie (places.js: houses, the smithy, the well, the fire) */
    setMask(m) { mask = m; lastX = 1e9; },
    /** the season (seasons.js): ferns unroll in spring, brown in autumn, gone in winter */
    setSeason(season) {
      fernK = season.fern;
      for (const v of all) for (const im of v.meshes) if (im.material.userData.fern)
        im.material.color.copy(im.material.userData.base).lerp(new THREE.Color(0.85, 0.45, 0.16), season.fernBrown);
      showAll();
    },
    update(px, pz, dt = 0) {
      time += dt;
      if (scale <= 0 || Math.hypot(px - lastX, pz - lastZ) < 4) return;
      lastX = px; lastZ = pz; refill(px, pz);
    },
    stats() { let n = 0; for (const v of all) n += v.n || 0; return n; },
    /** does a trunk or anything of the clutter stand within r of the spot? (herbs.js) */
    occupied(x, z, r) { return occupied(x, z, r); },
  };
}
