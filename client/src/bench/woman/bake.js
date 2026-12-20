// What is worked out once for the body and needs no three.js: the whole mesh from the half, per vertex the surface's
// channels and weights, the sliders' deltas. Its own file so that a worker can do it (bake-worker.js) while the page
// goes on drawing and talking to the house; model.js does it itself where there is no worker.
import { buildHalf, T as TIMES } from './body.js';
import { BI, REST } from './rig.js';
import { weightsAt } from './weights.js';
import { surfaceAt, CH, eyeGeo } from './skin.js';
import { KEYS, point } from './sliders.js';
import { F } from './shape.js';
import { EYE } from './head.js';

const AO_T = [0.004, 0.01, 0.022, 0.045], AO_W = [0.3, 0.3, 0.25, 0.2];
// how much of the sky a point sees: how soon the field says something is near when one walks out along the normal
function openness(x, y, z, nx, ny, nz) { let s = 0; for (let i = 0; i < 4; i++) { const t = AO_T[i]; s += AO_W[i] * Math.min(1, Math.max(0, t - Math.max(0, F(x + nx * t, y + ny * t, z + nz * t))) / t); } return Math.max(0.12, 1 - s); }


// the two halves as one mesh, the eyes added; per vertex: position, normal, surface channels, weights
function whole(h, eyeSegs) {
  const nv = h.pos.length / 3, map = new Int32Array(nv); let n = nv;
  for (let v = 0; v < nv; v++) map[v] = h.pos[v * 3] === 0 ? v : n++;
  const e = { pos: [], nrm: [], ch: [], idx: [], n };
  eyeGeo(e, eyeSegs, 1); eyeGeo(e, eyeSegs, -1);
  const N = e.n, ni = h.idx.length;
  const o = { n: N, nBody: n, nHalf: nv, pos: new Float32Array(N * 3), nrm: new Float32Array(N * 3), nrmD: new Float32Array(N * 3), ch: new Float32Array(N * CH), si: new Uint16Array(N * 4), sw: new Float32Array(N * 4), idx: new Uint32Array(ni * 2 + e.idx.length), mirror: map };
  const c = new Float32Array(CH);
  for (let v = 0; v < nv; v++) {
    const x = h.pos[v * 3], y = h.pos[v * 3 + 1], z = h.pos[v * 3 + 2], nx = h.nrm[v * 3], ny = h.nrm[v * 3 + 1], nz = h.nrm[v * 3 + 2];
    surfaceAt(x, y, z, nx, ny, nz, c);
    for (const [w, sg] of [[v, 1], [map[v], -1]]) {
      if (sg < 0 && w === v) break;
      o.pos[w * 3] = x * sg; o.pos[w * 3 + 1] = y; o.pos[w * 3 + 2] = z; o.nrm[w * 3] = nx * sg; o.nrm[w * 3 + 1] = ny; o.nrm[w * 3 + 2] = nz; o.nrmD[w * 3] = h.nrmD[v * 3] * sg; o.nrmD[w * 3 + 1] = h.nrmD[v * 3 + 1]; o.nrmD[w * 3 + 2] = h.nrmD[v * 3 + 2];
      o.ch.set(c, w * CH);
      weightsAt(x * sg, y, z, o.si, o.sw, w * 4);
    }
  }
  o.pos.set(e.pos, n * 3); o.nrm.set(e.nrm, n * 3); o.ch.set(e.ch, n * CH);
  for (let v = n; v < N; v++) { o.si[v * 4] = BI.Head; o.sw[v * 4] = 1; }
  o.idx.set(h.idx);
  for (let t = 0; t < ni; t += 3) { o.idx[ni + t] = map[h.idx[t]]; o.idx[ni + t + 1] = map[h.idx[t + 2]]; o.idx[ni + t + 2] = map[h.idx[t + 1]]; }
  o.idx.set(e.idx, ni * 2);
  o.geoN = geoNormals(o.pos, o.idx, new Float32Array(N * 3));
  // the detail mix that never changes: weave, grain; the wrinkles' share (times the age, per person)
  // what never changes per person: mat = cloth, fine relief, lines that grow with age, body hair;
  // mat2 = stubble, freckles, eye, creases
  o.mat3 = new Uint8Array(N * 4);
  for (let v = 0; v < N; v++) { if (v >= nv && v < n) continue; const a = openness(o.pos[v * 3], o.pos[v * 3 + 1], o.pos[v * 3 + 2], o.nrm[v * 3], o.nrm[v * 3 + 1], o.nrm[v * 3 + 2]); o.mat3[v * 4] = a * 255; if (v < nv) o.mat3[map[v] * 4] = a * 255; }
  o.mat = new Uint8Array(N * 4); o.mat2 = new Uint8Array(N * 4);
  for (let v = 0; v < N; v++) {
    const c = v * CH;
    o.mat[v * 4] = o.ch[c + 6] * 255; o.mat[v * 4 + 1] = o.ch[c + 7] * 255; o.mat[v * 4 + 2] = o.ch[c + 8] * 255; o.mat[v * 4 + 3] = o.ch[c + 12] * 255;
    o.mat2[v * 4] = o.ch[c + 3] * 255; o.mat2[v * 4 + 1] = o.ch[c + 13] * 255; o.mat2[v * 4 + 2] = o.ch[c] === 3 ? 255 : 0; o.mat2[v * 4 + 3] = o.ch[c + 14] * 255;
  }
  return o;
}
// angle-free, area-weighted vertex normals (not normalised)
export function geoNormals(P, I, out) {
  out.fill(0);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    out[a] += nx; out[a + 1] += ny; out[a + 2] += nz; out[b] += nx; out[b + 1] += ny; out[b + 2] += nz; out[c] += nx; out[c + 1] += ny; out[c + 2] += nz;
  }
  for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
  return out;
}

// one delta per key, made once: sparse {i: vertex indices, d: xyz}
function deltas(o) {
  const P = {}, d = [0, 0, 0], out = {}, nk = KEYS.length;
  const I = KEYS.map(() => []), D = KEYS.map(() => []);
  for (let v = 0; v < o.nHalf; v++) {
    point(P, o.pos[v * 3], o.pos[v * 3 + 1], o.pos[v * 3 + 2], o.nrmD[v * 3], o.nrmD[v * 3 + 1], o.nrmD[v * 3 + 2]);
    const mid = o.pos[v * 3] === 0, m = o.mirror[v];
    for (let k = 0; k < nk; k++) {
      d[0] = d[1] = d[2] = 0;
      KEYS[k][1](P, d);
      if (mid) d[0] = 0; else if (d[0] < -0.6 * P.x) d[0] = -0.6 * P.x;   // nothing crosses the middle
      if (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) < 2e-5) continue;
      I[k].push(v); D[k].push(d[0], d[1], d[2]); if (m !== v) { I[k].push(m); D[k].push(-d[0], d[1], d[2]); }
    }
  }
  // the eyeballs move whole, with the point of the face in front of them
  point(P, EYE[0], EYE[1], EYE[2] + EYE[3], 0, 0, 1);
  for (let k = 0; k < nk; k++) {
    d[0] = d[1] = d[2] = 0; KEYS[k][1](P, d);
    if (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) > 2e-5) { const ne = (o.n - o.nBody) / 2; for (let v = o.nBody; v < o.n; v++) { I[k].push(v); D[k].push(v < o.nBody + ne ? d[0] : -d[0], d[1], d[2]); } }
    out[KEYS[k][0]] = { i: Uint32Array.from(I[k]), d: Float32Array.from(D[k]) };
  }
  return out;
}
// the joints under each key that moves them
function jointDeltas() {
  const P = {}, d = [0, 0, 0], out = {};
  for (const [name, f, moves] of KEYS) {
    if (!moves) continue;
    out[name] = REST.map(r => { d[0] = d[1] = d[2] = 0; f(point(P, r[0], r[1], r[2], 0, 0, 0), d); if (r[0] === 0) d[0] = 0; return [d[0], d[1], d[2]]; });
  }
  return out;
}


/** for points on or near the body: the body's weights there and the way out of it (the long part of model.js's fit()) */
export function fitData(positions) {
  const n = positions.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), nr = new Float32Array(n * 3), e = 0.002;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    weightsAt(x, y, z, si, sw, i * 4);
    let gx = F(x + e, y, z) - F(x - e, y, z), gy = F(x, y + e, z) - F(x, y - e, z), gz = F(x, y, z + e) - F(x, y, z - e); const l = Math.hypot(gx, gy, gz) || 1;
    nr[i * 3] = gx / l; nr[i * 3 + 1] = gy / l; nr[i * 3 + 2] = gz / l;
  }
  return { si, sw, nr };
}

const KEEP = ['n', 'nBody', 'pos', 'nrm', 'ch', 'si', 'sw', 'idx', 'geoN', 'mat', 'mat2', 'mat3', 'keys'];
/** the body's three stages, the joints' deltas, the lid's edge: all that a person is made from later */
export function bakeBody() {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const half = buildHalf(26000, 6600, 1500);
  let tt = now();
  const lods = [whole(half.near, 14), whole(half.mid, 8), whole(half.far, 6)], lidLine = half.near.lids[1].line;
  TIMES.whole = Math.round(now() - tt); tt = now();
  for (const o of lods) o.keys = deltas(o);
  TIMES.deltas = Math.round(now() - tt);
  return { lods: lods.map(o => Object.fromEntries(KEEP.map(k => [k, o[k]]))), jd: jointDeltas(), lidLine, times: TIMES };
}
