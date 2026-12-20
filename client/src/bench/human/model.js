// model.js — a village man without clothes, built entirely by code (signed distance field -> surface nets -> thinned,
// skinned mesh) on the game's skeleton, with the character creator's sliders as load-time deltas.
import * as THREE from 'three';
import { buildHalf, T as TIMES } from './body.js';
import { BONE_ROT, REST, PARENT, NB, BI } from './rig.js';
import { weightsAt } from './weights.js';
import { surfaceAt, CH, eyeGeo, TONES, personColour, hairColour, irisOf } from './skin.js';
import { detailTexture, detailMaterial, tileFromData } from './detail.js';
import { atlasTexture, atlasFromData } from './atlas.js';
import { buildKey, load, save } from './cache.js';
import { SLIDERS, KEYS, keyWeights, point } from './sliders.js';
import { F } from './shape.js';
import { EYE } from './head.js';
import { growHair, strandTexture, hairMaterial, hairMissing, growParts, hairRestore, hairStore, useThree as useThreeHair } from './hair.js';
import { outfit, wearGeometry, shownIndex, wearMaterial, wearStore, wearRestore, buildPieces, wearMissing, useThree } from './wear.js';
import { bakeBody, geoNormals, fitData } from './bake.js';
useThree(THREE); useThreeHair(THREE);

// The long reckoning (the body: some seconds; a piece of clothing: one to three) is done by a worker, so the page goes
// on drawing and answering the house meanwhile; where no worker can be had, here.
const POOL = Math.max(1, Math.min(3, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) >> 1));
const pool = []; let jobId = 0, noWorker = typeof Worker === 'undefined', served = 0;
function ask(job, data) {
  return new Promise((ok, no) => {
    if (noWorker) return no(new Error('no worker'));
    let w = pool.find(w => !w.jobs.size);
    if (!w && pool.length < POOL) {
      w = { jobs: new Map(), idle: 0 };
      w.w = new Worker(new URL('./bake-worker.js', import.meta.url), { type: 'module' });
      const drop = () => { const i = pool.indexOf(w); if (i >= 0) pool.splice(i, 1); w.w.terminate(); };
      w.w.onmessage = e => {
        const j = w.jobs.get(e.data.id); if (!j) return; w.jobs.delete(e.data.id); served++;
        if (e.data.err) j.no(new Error(e.data.err)); else j.ok(e.data.ok);
        clearTimeout(w.idle); if (!w.jobs.size) w.idle = setTimeout(() => { if (!w.jobs.size) drop(); }, 20000);
      };
      w.w.onerror = e => { if (!served) noWorker = true; for (const j of w.jobs.values()) j.no(new Error('worker: ' + (e.message || 'failed'))); w.jobs.clear(); drop(); };
      pool.push(w);
    }
    if (!w) w = pool.reduce((a, b) => (b.jobs.size < a.jobs.size ? b : a));
    clearTimeout(w.idle);
    const id = ++jobId; w.jobs.set(id, { ok, no }); w.w.postMessage({ id, job, ...data });
  });
}
export const info = { task: 'HUMAN2' };

// the skeleton at rest: world rotation of every bone from the chain of rest rotations, its place from the joints
const restQ = [];
BONE_ROT.forEach(([, , r], i) => { const par = PARENT[i], lq = new THREE.Quaternion(r[0], r[1], r[2], r[3]).normalize(); restQ.push(par < 0 ? lq.clone() : restQ[par].clone().multiply(lq)); });
const restQi = restQ.map(q => q.clone().invert()), ONE = new THREE.Vector3(1, 1, 1);
function joints(rest) {   // world positions per bone -> local positions and inverse bind matrices
  const local = [], inv = [];
  for (let i = 0; i < NB; i++) {
    const par = PARENT[i], p = new THREE.Vector3(rest[i][0], rest[i][1], rest[i][2]);
    inv.push(new THREE.Matrix4().compose(p, restQ[i], ONE).invert());
    if (par < 0) local.push(p); else local.push(p.clone().sub(new THREE.Vector3(rest[par][0], rest[par][1], rest[par][2])).applyQuaternion(restQi[par]));
  }
  return { local, inv };
}

// what is kept in the browser from earlier visits (the clothes built, the hair grown): read once, before anything is built anew
let cacheKey = null, cachesRead = null;
const caches = () => cachesRead || (cachesRead = (async () => {
  cacheKey = await buildKey();
  const [w, h] = await Promise.all([load(cacheKey, 'human-wear'), load(cacheKey, 'human-hair')]);
  if (w) wearRestore(w);
  if (h) hairRestore(h);
})());
let saving = 0, newWear = false, newHair = false;
const later = () => { clearTimeout(saving); saving = setTimeout(() => { if (newWear) save(cacheKey, 'human-wear', wearStore()); if (newHair) save(cacheKey, 'human-hair', hairStore()); newWear = newHair = false; }, 4000); };
// each piece of clothing and each part of hair is built once, by the workers (several at a time)
const coming = new Map();
const once = (id, job, data, here, take) => {
  if (!coming.has(id)) coming.set(id, ask(job, data).then(take, e => { console.info(job + ': built here', e.message); here(); }).finally(() => { coming.delete(id); later(); }));
  return coming.get(id);
};
const wearOf = look => wearMissing(look).map(([k, o]) => once('w|' + k + '|' + JSON.stringify(o), 'wear', { list: [[k, o]] }, () => { buildPieces([[k, o]]); newWear = true; }, got => { wearRestore(got); newWear = true; }));
/** start building what this look wears, before its body is there (the workers have time for it meanwhile) */
export async function prepareWear(look) { await caches(); return Promise.all(wearOf(look)).catch(e => console.warn('prepare', e)); }

let built = null; const VP = new THREE.Vector2();
export async function build() {
  if (built) return built;
  const t0 = performance.now();
  // what is worked out once (meshes, slider deltas, the painted textures): kept in the browser after the first visit
  await caches();
  const key = cacheKey, kept = await load(key, 'human');
  let lods, jd, tileTex, atlasTex, lidLine;
  // what a look wears and its hair, built before the person is made: each piece and each part of hair once, by the
  // workers (several at a time), kept for the next visit
  const prepare = look => {
    const worn = outfit(look), hl = worn && worn.noHair ? { ...look, hair: null } : look, todo = wearOf(look);
    if (look.bald !== true) for (const p of hairMissing(...hairKind(hl))) todo.push(once('h|' + p, 'hair', { names: [p], lidLine }, () => { growParts([p], lidLine); newHair = true; }, got => { hairRestore(got); newHair = true; }));
    return Promise.all(todo).catch(e => console.warn('prepare', e));
  };
  const dbg = {};
  if (kept) {
    lods = kept.lods; jd = kept.jd; lidLine = kept.lidLine;
    tileTex = tileFromData(kept.tile.d, kept.tile.n); atlasTex = atlasFromData(kept.atlas.d, kept.atlas.n);
    TIMES.cached = Math.round(performance.now() - t0);
  } else {
    const baked = await ask('body', {}).catch(e => { console.info('body: built here', e.message); return null; }) || bakeBody();
    lods = baked.lods; jd = baked.jd; lidLine = baked.lidLine; Object.assign(TIMES, baked.times);
    await new Promise(r => setTimeout(r, 0));
    let tt = performance.now();
    tileTex = detailTexture(); TIMES.tile = Math.round(performance.now() - tt); await new Promise(r => setTimeout(r, 0)); tt = performance.now();
    atlasTex = atlasTexture(dbg); TIMES.atlas = Math.round(performance.now() - tt);
    save(key, 'human', {
      lods, jd, lidLine,
      tile: { d: tileTex.image.data, n: tileTex.image.width }, atlas: { d: atlasTex.image.data, n: atlasTex.image.width },
    });
  }
  for (const o of lods) {
    o.index = new THREE.BufferAttribute(o.n > 65535 ? o.idx : new Uint16Array(o.idx), 1);
    o.aSI = new THREE.BufferAttribute(o.si, 4); o.aSW = new THREE.BufferAttribute(o.sw, 4);
    o.aRest = new THREE.BufferAttribute(o.pos, 3); o.aMat = new THREE.BufferAttribute(o.mat, 4, true); o.aMat2 = new THREE.BufferAttribute(o.mat2, 4, true); o.aMat3 = new THREE.BufferAttribute(o.mat3, 4, true);
  }
  const fineTex = await new THREE.TextureLoader().loadAsync(new URL('./skin-fine.jpg', import.meta.url).href);
  fineTex.wrapS = fineTex.wrapT = THREE.RepeatWrapping; fineTex.anisotropy = 4;
  const mat = detailMaterial(tileTex, atlasTex, fineTex);
  const strandTex = strandTexture(), hairMat = hairMaterial(strandTex), wearMat = wearMaterial();
  const hairOf = {};   // style|beard -> { geometry parts, fit }
  function hairParts(style, beardKind, lod) {
    const key = style + '|' + beardKind + '|' + lod; if (hairOf[key]) return hairOf[key];
    const C = growHair(style, beardKind, lidLine, lod), f = fit(C.pos, C.fit || null), A = (a, k, T = Float32Array, nn = false) => new THREE.BufferAttribute(T.from(a), k, nn);
    return hairOf[key] = { f, n: C.n, tris: C.idx.length / 3, nrm: A(C.nrm, 3), uv: A(C.uv, 2), strand: A(C.strand, 3), tint: A(C.tint, 3), idx: new THREE.BufferAttribute(C.n > 65535 ? new Uint32Array(C.idx) : new Uint16Array(C.idx), 1), si: new THREE.BufferAttribute(f.skinIndex, 4), sw: new THREE.BufferAttribute(f.skinWeight, 4) };
  }
  const hairKind = look => [look.hair === undefined ? 'short' : look.hair, look.beard === undefined ? null : look.beard];   // the style and the beard this look has
  function hairGeo(look, lod) {
    const h = hairParts(...hairKind(look), lod), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(h.f.morph(look), 3)); g.setAttribute('normal', h.nrm); g.setAttribute('uv', h.uv); g.setAttribute('strand', h.strand); g.setAttribute('tint', h.tint); g.setAttribute('skinIndex', h.si); g.setAttribute('skinWeight', h.sw); g.setIndex(h.idx); g.boundingSphere = sphere; g.boundingBox = box; return g;
  }
  function hairMesh(look, body, colour, lod) {
    const g = hairGeo(look, lod), m = hairMat.clone(); m.onBeforeCompile = hairMat.onBeforeCompile; m.userData = { hair: { value: colour } };
    const s = new THREE.SkinnedMesh(g, m); s.bind(body.skeleton, new THREE.Matrix4()); s.frustumCulled = false; s.castShadow = s.receiveShadow = true; s.name = 'hair'; return s;
  }
  const sphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.9), box = new THREE.Box3(new THREE.Vector3(-1, -0.05, -0.7), new THREE.Vector3(1, 2, 0.7));

  function geometry(o, w, tone, age, hair, fit = null, stage = 1, iris = null) {
    const N = o.n, pos = new Float32Array(o.pos), nrm = new Float32Array(N * 3);
    let moved = false;
    for (const k in w) {
      const key = o.keys[k], s = w[k]; if (!key || !s) continue; moved = true;
      const I = key.i, D = key.d;
      for (let j = 0, n = I.length; j < n; j++) { const v = I[j] * 3, q = j * 3; pos[v] += D[q] * s; pos[v + 1] += D[q + 1] * s; pos[v + 2] += D[q + 2] * s; }
    }
    if (moved) {
      // the modelled normal, turned as the surface turned
      geoNormals(pos, o.idx, nrm);
      const A = o.nrm, B = o.geoN;
      for (let i = 0; i < N * 3; i += 3) {
        const x = nrm[i] + A[i] - B[i], y = nrm[i + 1] + A[i + 1] - B[i + 1], z = nrm[i + 2] + A[i + 2] - B[i + 2], l = Math.hypot(x, y, z) || 1;
        nrm[i] = x / l; nrm[i + 1] = y / l; nrm[i + 2] = z / l;
      }
      nrm.set(A.subarray(o.nBody * 3), o.nBody * 3);
    } else nrm.set(o.nrm);
    const col = new Uint8Array(N * 4), cc = [0, 0, 0, 0], ch = o.ch;
    const lin2byte = LIN;
    for (let v = 0; v < N; v++) {
      personColour(ch, v * CH, tone, age, hair, cc, 0, iris);
      col[v * 4] = lin2byte[Math.min(1023, cc[0] * 4.012 | 0)]; col[v * 4 + 1] = lin2byte[Math.min(1023, cc[1] * 4.012 | 0)]; col[v * 4 + 2] = lin2byte[Math.min(1023, cc[2] * 4.012 | 0)]; col[v * 4 + 3] = cc[3];
    }
    // gloves: the hand's own skin, dyed as leather (the cuff is a piece of the outfit)
    if (fit && fit.gloves) { const gl = fit.gloves; for (let v = 0; v < N; v++) if (Math.abs(o.pos[v * 3]) > 0.684) { const sh = (0.6 + 0.4 * o.mat3[v * 4] / 255) * 255 * 4.012; col[v * 4] = lin2byte[Math.min(1023, gl[0] * sh | 0)]; col[v * 4 + 1] = lin2byte[Math.min(1023, gl[1] * sh | 0)]; col[v * 4 + 2] = lin2byte[Math.min(1023, gl[2] * sh | 0)]; col[v * 4 + 3] = 165; } }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    g.setAttribute('rest', o.aRest); g.setAttribute('skinA', o.aMat); g.setAttribute('skinB', o.aMat2); g.setAttribute('skinC', o.aMat3);
    g.setAttribute('skinIndex', o.aSI); g.setAttribute('skinWeight', o.aSW);
    g.setIndex(fit ? shownIndex(fit, stage, o) : o.index);   // (under what is worn the skin is not drawn)
    g.boundingSphere = sphere; g.boundingBox = box;
    return g;
  }
  function skinned(geo, jt, mat) {
    const bones = BONE_ROT.map(([name, , r], i) => { const b = new THREE.Bone(); b.name = name; b.quaternion.set(r[0], r[1], r[2], r[3]).normalize(); b.position.copy(jt.local[i]); return b; });
    bones.forEach((b, i) => { if (PARENT[i] >= 0) bones[PARENT[i]].add(b); });
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.add(bones[0]);
    mesh.bind(new THREE.Skeleton(bones, jt.inv), new THREE.Matrix4());
    mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  }
  function make(look = {}) {
    const t = performance.now();
    const w = keyWeights(look), age = w.age || 0;
    const ti = Math.max(0, Math.min(5, look.tone == null ? 2 : +look.tone)), t0i = Math.floor(ti), t1i = Math.min(5, t0i + 1), tf = ti - t0i;
    const tone = [0, 1, 2].map(i => TONES[t0i][i] + (TONES[t1i][i] - TONES[t0i][i]) * tf);
    // older skin: a little paler and less even
    tone[0] *= 1 - 0.03 * age; tone[1] *= 1 - 0.06 * age; tone[2] *= 1 - 0.05 * age;
    const hair = hairColour(age, look.hairColour), iris = irisOf(look.eyes);   // (eyes: a colour of the person's own, '#rrggbb')
    const rest = REST.map(r => r.slice());
    for (const k in w) { const d = jd[k]; if (d) for (let i = 0; i < NB; i++) { rest[i][0] += d[i][0] * w[k]; rest[i][1] += d[i][1] * w[k]; rest[i][2] += d[i][2] * w[k]; } }
    const jt = joints(rest);
    // the person's own values for the shared shader: age, how much freckles show (less on dark skin), body hair, hair colour
    const pm = mat.clone(); pm.onBeforeCompile = mat.onBeforeCompile;
    const lum = 0.3 * tone[0] + 0.6 * tone[1] + 0.1 * tone[2];
    pm.userData = { person: { value: new THREE.Vector4(age, Math.min(1, lum * 2.6) * (1 - 0.3 * age), 1 - 0.25 * age, (look.bald || look.hair === null ? 0 : 1) + (look.beard === 'full' || look.beard === 'short' ? 2 : 0)) }, hair: { value: new THREE.Color(hair[0] * Math.min(1, 0.35 + lum * 1.6), hair[1] * Math.min(1, 0.35 + lum * 1.6), hair[2] * Math.min(1, 0.35 + lum * 1.6)) } };
    const fit = outfit(look), hl = fit && fit.noHair ? { ...look, hair: null } : look;   // (under a hood there is no hair to draw; brows, lashes and beard stay)
    const n = skinned(geometry(lods[1], w, tone, age, hair, fit, 1, iris), jt, pm), f = skinned(geometry(lods[2], w, tone, age, hair, fit, 2, iris), jt, pm);
    const hn = look.bald !== true ? hairMesh(hl, n, pm.userData.hair.value, 1) : null; if (hn) { n.add(hn); f.add(hairMesh(hl, f, pm.userData.hair.value, 2)); }
    // what it wears: one mesh on the same bones, its own stages of detail
    const worn = (stage, on) => { const g = wearGeometry(fit, stage, look); g.boundingSphere = sphere; g.boundingBox = box; if (!on) return g; const s = new THREE.SkinnedMesh(g, wearMat); s.bind(on.skeleton, new THREE.Matrix4()); s.frustumCulled = false; s.castShadow = s.receiveShadow = true; s.name = 'wear'; on.add(s); return s; };
    const wn = fit ? worn(1, n) : null, cloth = [null, wn && wn.geometry, null]; if (fit) cloth[2] = worn(2, f).geometry;
    // how much of the model is drawn follows from how tall it stands in the picture: the full one only for who is right
    // in front of the camera. Each stage is made when it is first needed (the full one takes some ms, once).
    const body = [null, n.geometry, null], locks = [null, hn && hn.geometry, null]; let cur = 1, asked = 0;
    if (look.ready) { body[0] = geometry(lods[0], w, tone, age, hair, fit, 0, iris); if (hn) locks[0] = hairGeo(hl, 0); if (wn) cloth[0] = worn(0); }   // (made now, so that stepping up to him does not stutter)
    // a stage that is fixed (look.lod: one's own body seen from its eyes, the creator's figure) is there from the start
    if (look.lod === 0 || look.lod === 2) {
      const L = look.lod;
      if (!body[L]) body[L] = L === 2 ? f.geometry : geometry(lods[L], w, tone, age, hair, fit, L, iris);
      if (hn && !locks[L]) locks[L] = L === 2 ? f.children.find(o => o.name === 'hair').geometry : hairGeo(hl, L);
      if (wn && !cloth[L]) cloth[L] = worn(L);
      n.geometry = body[L]; if (hn) hn.geometry = locks[L]; if (wn) wn.geometry = cloth[L]; cur = L;
    }
    n.onBeforeRender = function (r, scene, cam) {
      if (!cam.isPerspectiveCamera) return;               // (the rain's view from above says nothing about the picture)
      const e = this.matrixWorld.elements, c = cam.matrixWorld.elements, d = Math.hypot(e[12] - c[12], Math.max(0, Math.abs(e[13] + 1 - c[13]) - 0.8), e[14] - c[14]);
      r.getDrawingBufferSize(VP); const px = 0.9 * cam.projectionMatrix.elements[5] * VP.y * 1 / Math.max(0.2, d), hy = cur === 0 ? 0.88 : 1, hy2 = cur === 2 ? 1.12 : 1;
      const want = look.lod != null ? look.lod : px > 470 * hy ? 0 : px > 135 * hy2 ? 1 : 2; const now = performance.now();
      // (more than one camera may look at him in one picture, as the water's mirror: the one that needs most decides)
      if (want <= cur) asked = now; if (want === cur || (want > cur && now - asked < 250)) return; cur = want; asked = now;
      if (!body[want]) body[want] = want === 2 ? f.geometry : geometry(lods[want], w, tone, age, hair, fit, want, iris);
      if (hn && !locks[want]) locks[want] = want === 2 ? f.children.find(o => o.name === 'hair').geometry : hairGeo(hl, want);
      if (wn && !cloth[want]) cloth[want] = worn(want);
      this.geometry = body[want]; if (hn) hn.geometry = locks[want]; if (wn) wn.geometry = cloth[want];      // (seen from the next picture on)
    };
    const hs = look.height != null ? look.height : (look.shape && look.shape.height) || 0;
    const k = (1 + 0.08 * Math.max(-1, Math.min(1, +hs || 0))) * (look.scale > 0 ? +look.scale : 1);   // (scale: a child)
    n.scale.setScalar(k); f.scale.setScalar(k);
    stats.makeMs = +(performance.now() - t).toFixed(2);
    return { near: n, far: f, mixerRoot: n };
  }
  const stats = { trisNear: lods[0].idx.length / 3, trisMid: lods[1].idx.length / 3, trisFar: lods[2].idx.length / 3, bones: NB, drawCallsNear: 1, drawCallsFar: 1, buildMs: 0, makeMs: 0 };
  stats.buildMs = Math.round(performance.now() - t0);
  await prepare({});   // (the hair of the look made first: grown by a worker, not here)
  { const warm = { age: 'old', tone: 1.5, shape: { weight: 0.5, nose_wide: 0.5, belly: 0.3 } }; for (let i = 0; i < 2; i++) make(warm); make(); }
  built = { sliders: SLIDERS.slice(), make, prepare, stats, fit, _dbg: { times: TIMES, lods, tex: dbg } };
  return built;
}
// linear (x/1023) -> sRGB byte: vertex colours are stored in sRGB bytes? No: three reads vertex colours as linear, so
// the table is the identity scaled to bytes; kept as a table so the curve can be changed in one place
const LIN = new Uint8Array(1024); for (let i = 0; i < 1024; i++) LIN[i] = Math.min(255, Math.round(i / 4.012));

/** For clothes, hair, anything worn: give rest-pose points on or near the body, get what makes them follow it.
 *  fit(positions) -> { skinIndex, skinWeight (4 per point, the body's own weights there),
 *                      morph(look, out) writes the points moved by the look's sliders (the same fields the body uses),
 *                      distance(i) the body's signed distance at point i } */
export function fit(positions, data = null) {   // (data: what bake.js's fitData() gave for these points, if a worker did that already)
  const n = positions.length / 3, { si, sw, nr } = data || fitData(positions), P = {}, d = [0, 0, 0];
  const cache = {};
  const key = name => {
    if (cache[name]) return cache[name];
    const f = KEYS.find(k => k[0] === name)[1], D = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { d[0] = d[1] = d[2] = 0; const x = positions[i * 3]; f(point(P, Math.abs(x), positions[i * 3 + 1], positions[i * 3 + 2], Math.abs(nr[i * 3]) * (x * nr[i * 3] < 0 ? -1 : 1), nr[i * 3 + 1], nr[i * 3 + 2]), d); D[i * 3] = x < 0 ? -d[0] : d[0]; D[i * 3 + 1] = d[1]; D[i * 3 + 2] = d[2]; }
    return cache[name] = D;
  };
  return {
    skinIndex: si, skinWeight: sw,
    morph(look, out = new Float32Array(n * 3)) { out.set(positions); const w = keyWeights(look); for (const k in w) { const D = key(k), s = w[k]; for (let i = 0; i < n * 3; i++) out[i] += D[i] * s; } return out; },
    distance: i => F(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]),
  };
}
