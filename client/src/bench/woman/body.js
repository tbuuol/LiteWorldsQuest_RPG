// body.js — meshes the field once: four grids (head, body, hand, foot) over the left half, sewn together at the
// neck, the wrist and the ankle, thinned to the triangle budget, put back on the surface. The right half is the mirror.
//
// Round 5: the body is frozen. Part A below is round 3's code, unchanged, with round 3's head field (F3): it gives
// round 3's man. Of him everything that has a vertex below the neck cut is kept as it is (positions, normals,
// triangles). Part B meshes this round's head (F: round 3's face with round 4's lids and ear), cuts it along the open
// edge of the kept part, joins it there vertex to vertex and thins it to what round 3's head and ears had.
import { axis, uniform, mesh, concat, openChains, zip, decimate, finish, cullTris } from './sdf.js';
import { F, F3 } from './shape.js';
import { HY, HZ, EYE_C, EYE_R, lidOpening } from './head.js';
import { WR, ANK } from './rig.js';
import { lidBand } from './lids.js';

const BH = 0.009;                                   // body grid
const stepped = (a, h, b) => { const o = []; for (let x = a; ; x += h) { o.push(x); if (x >= b) break; } return new Float64Array(o); };
// finer on the trunk: collar bones, the belly's fields, the saw muscle
const runs = (...r) => { const o = [r[0]]; for (let i = 1; i < r.length; i += 2) { const a = o[o.length - 1], b = r[i + 1], n = Math.max(1, Math.round((b - a) / r[i])); for (let k = 1; k <= n; k++) o.push(a + (b - a) * k / n); } return new Float64Array(o); };
const BX = runs(-0.00275, 0.0055, 0.20075, 0.009, 0.66425), XW = BX[BX.length - 1];          // the wrist cut
const YA = 0.146, YN = 1.5;                                             // the ankle cut, the neck cut
const BY = runs(YA, BH, 1.02, 0.0055, YN), BZ = runs(-0.19, BH, -0.13, 0.0065, 0.13, BH, 0.2);
const HX0 = 0.0034;
export const GRIDS = {
  head: {
    X: axis([[-HX0 / 2, HX0], [0.012, 0.003], [0.016, 0.0024], [0.052, 0.0024], [0.058, 0.002], [0.104, 0.002], [0.107, 0.006], [0.135, 0.01]]),
    Y: axis([[YN, 0.007], [1.53, 0.0055], [1.55, 0.0032], [1.56, 0.0024], [1.57, 0.002], [1.6, 0.002], [1.625, 0.0019], [1.646, 0.0019], [1.652, 0.002], [1.666, 0.002], [1.676, 0.004], [1.7, 0.009], [1.77, 0.011]]),
    Z: axis([[-0.1, 0.012], [-0.02, 0.009], [-0.006, 0.002], [0.064, 0.002], [0.068, 0.003], [0.075, 0.0045], [0.1, 0.0038], [0.118, 0.0026], [0.175, 0.0026]]),
  },
  body: { X: BX, Y: BY, Z: BZ, skip: 0.62 },
  ear: { X: uniform(0.058, 0.104, 0.0017), Y: uniform(HY - 0.09, HY + 0.006, 0.0017), Z: uniform(HZ - 0.052, HZ + 0.012, 0.0017) },
  hand: { X: uniform(XW, 0.9, 0.0023), Y: uniform(1.35, 1.452, 0.0023), Z: axis([[-0.1, 0.003], [-0.088, 0.0019], [0.012, 0.0019], [0.018, 0.003], [0.068, 0.003]]) },
  foot: { X: uniform(0.036, 0.184, 0.004), Y: uniform(-0.008, YA, 0.004), Z: uniform(-0.125, 0.178, 0.004) },
};
// this round's head: fine where the eyes and the ear are (the rim of a lid is 2 mm thick), the forehead fine enough to
// carry the furrows of age; it starts below the neck cut, so that the cut of part B lies well inside it
const HX5 = 0.0012;   // (the woman: nose and mouth meshed at about a millimetre; a nostril is five across)
const HEAD5 = {
  X: axis([[-HX5 / 2, HX5], [0.028, 0.0011], [0.031, 0.0016], [0.049, 0.0016], [0.054, 0.002], [0.06, 0.0015], [0.1, 0.0015], [0.104, 0.002], [0.107, 0.006], [0.135, 0.01]]),
  Y: axis([[YN - 0.024, 0.004], [1.53, 0.004], [1.544, 0.003], [1.55, 0.0011], [1.612, 0.0011], [1.618, 0.0014], [1.652, 0.0015], [1.668, 0.002], [1.68, 0.003], [1.712, 0.0036], [1.72, 0.008], [1.77, 0.011]]),
  Z: axis([[-0.1, 0.006], [-0.02, 0.005], [-0.006, 0.0022], [0.006, 0.0016], [0.054, 0.0016], [0.064, 0.002], [0.07, 0.0026], [0.096, 0.0026], [0.102, 0.0016], [0.118, 0.0016], [0.122, 0.0011], [0.162, 0.0011], [0.166, 0.0018], [0.175, 0.0024]]),
};
export const T = {};
const time = (name, fn) => { const t = performance.now(); const r = fn(); T[name] = Math.round(performance.now() - t); return r; };

// ================================================================ part A: round 3, unchanged
function raw() {
  const parts = [];
  for (const k of ['head', 'body', 'hand', 'foot']) {
    const g = GRIDS[k];
    const m = time('mesh ' + k, () => mesh(F3, g.X, g.Y, g.Z, { project: -1, skip: g.skip }));
    if (k === 'head' || k === 'body') { const lim = (g.X[1] - g.X[0]) * 0.3; for (let v = 0; v < m.pos.length; v += 3) if (m.pos[v] < lim) m.pos[v] = 0; }
    parts.push(m);
  }
  const m = concat(parts), P = m.pos, base = m.base, nv = P.length / 3;
  const piece = v => v >= base[3] ? 3 : v >= base[2] ? 2 : v >= base[1] ? 1 : 0;
  const extra = [];
  let chains;
  // the run of a piece's open edge that lies in the cut
  const run = (pc, pred) => {
    let best = null;
    for (const c of chains) {
      if (piece(c[0]) !== pc) continue;
      const n = c.length; let s0 = -1;
      for (let i = 0; i < n; i++) if (!pred(c[i])) { s0 = i; break; }
      if (s0 < 0) { if (pred(c[0]) && (!best || n > best.length)) { best = c.slice(); best.closed = true; } continue; }
      for (let i = 1, cur = []; i <= n; i++) { const v = c[(s0 + i) % n]; if (pred(v)) cur.push(v); else { if (cur.length > 1 && (!best || cur.length > best.length)) best = cur; cur = []; } }
    }
    return best;
  };
  const sew = (pred, pa, pb, key) => {
    // (of the vertices in the mirror plane only the corner one belongs to the cut)
    const trim = c => { if (!c || c.closed) return c; while (c.length > 2 && P[c[0] * 3] === 0 && P[c[1] * 3] === 0) c.shift(); while (c.length > 2 && P[c[c.length - 1] * 3] === 0 && P[c[c.length - 2] * 3] === 0) c.pop(); return c; };
    const A = trim(run(pa, pred)), B = trim(run(pb, pred));
    if (!A || !B || !!A.closed !== !!B.closed) throw new Error('sew: no edge ' + pa + '/' + pb);
    const dir = c => { let s = 0; for (let i = 1; i < c.length; i++) { let d = key(c[i]) - key(c[i - 1]); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; s += d; } return s; };
    const tri = dir(A) > 0 ? zip(A, B, key, A.closed) : zip(B, A, key, A.closed);
    for (const i of tri) extra.push(i);
  };
  time('sew', () => {
    chains = openChains(m);
    sew(v => Math.abs(P[v * 3 + 1] - YN) < 0.0085 && P[v * 3] < 0.13, 0, 1, v => Math.atan2(P[v * 3], P[v * 3 + 2] - 0.012));
    sew(v => Math.abs(P[v * 3] - XW) < 0.0085, 1, 2, v => Math.atan2(P[v * 3 + 1] - WR[1], P[v * 3 + 2] - WR[2]));
    sew(v => Math.abs(P[v * 3 + 1] - YA) < 0.0098 && P[v * 3] > 0.03, 1, 3, v => Math.atan2(P[v * 3] - ANK[0], P[v * 3 + 2] - ANK[2]));
  });
  const idx = new Uint32Array(m.idx.length + extra.length); idx.set(m.idx); idx.set(extra, m.idx.length);
  return { pos: P, idx };
}

// where triangles may be large, and what counts
const inEar3 = (x, y, z) => x > 0.064 && y > HY - 0.085 && y < HY + 0.006 && z < HZ + 0.02 && z > HZ - 0.055;
function maxEdge3(x, y, z) {
  if (x > 0.66) return 0.022;
  if (y > 1.5 && inEar3(x, y, z)) return 0.011;                        // hand
  if (y < 0.15) return 0.035;                       // foot
  if (y > 1.505) return z > 0.06 && y < 1.69 ? 0.018 : 0.05;     // face / skull
  if (Math.abs(y - 0.635) < 0.03 || Math.abs(y - 1.035) < 0.03 || (x < 0.2 && (Math.abs(y - 1.349) < 0.02 || Math.abs(y - 1.213) < 0.02))) return 0.016;   // the hems
  return y > 1.03 && x < 0.2 ? 0.03 : 0.045;
}
function imp3(x, y, z) {
  if (x > 0.66) return 5;
  if (y > 1.5 && inEar3(x, y, z)) return 9;
  if (y > 1.505 && y < 1.69 && z > 0.06) return z > 0.095 ? 40 : 14;
  if (y > 1.5) return 3;
  if (y < 0.15) return 1.6;
  if (Math.abs(y - 0.635) < 0.02 || Math.abs(y - 1.035) < 0.02 || (x < 0.2 && (Math.abs(y - 1.349) < 0.018 || Math.abs(y - 1.213) < 0.016))) return 5;
  if (y > 1.03 && x < 0.2) return z > 0.02 || y > 1.4 ? 4 : 2;
  if (y < 1.0 && y > 0.66) return y < 0.84 && x < 0.09 ? 2 : 1.2;                  // under the drawers' cloth
  return 1;
}
/** round 3's left half: {near, far}, each {pos, nrm, idx} */
function round3(nearTris, midTris, farTris) {
  const r = raw();
  T.rawTris = r.idx.length / 3;
  let near = time('decimate', () => decimate(r, nearTris, { maxEdge: maxEdge3, imp: imp3 }));
  const keep = { pos: near.pos.slice(), idx: near.idx.slice() };
  time('finish', () => finish(near, F3, 2, 0.0006));
  const mid = decimate({ pos: keep.pos.slice(), idx: keep.idx.slice() }, midTris, { maxEdge: (x, y, z) => maxEdge3(x, y, z) * 2, imp: imp3 }); finish(mid, F3, 1, 0.0006);
  let far = time('decimate far', () => decimate(keep, farTris, { maxEdge: (x, y, z) => maxEdge3(x, y, z) * 4, imp: imp3 }));
  time('finish far', () => finish(far, F3, 1, 0.0006));
  return { near, mid, far };
}

// ================================================================ part B: this round's head
// The lids' edges, made sharp (round 4): surface nets round every edge off by about half a cell, and the rim of a lid is
// only two cells thick. So the vertices that lie on the wall between a lid's front and the eyeball are put exactly on
// the opening's outline (the same curve the lashes are painted on), those at its top exactly on the lid's front edge.
// What lies well inside the opening is behind the eyeball and is removed.
const LID_R = EYE_R + 0.0021;
function sharpenLids(m) {
  const P = m.pos, nv = P.length / 3, e = 0.0002, inside = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) {
    let ax = P[v * 3], hy = P[v * 3 + 1] - HY, hz = P[v * 3 + 2] - HZ;
    if (ax < 0.012 || ax > 0.052 || hy < -0.04 || hy > -0.012 || hz < EYE_C[2]) continue;
    let dx = ax - EYE_C[0], dy = hy - EYE_C[1], dz = hz - EYE_C[2];
    const r = Math.hypot(dx, dy, dz);
    if (r > LID_R + 0.0012 || r < EYE_R - 0.0021) continue;
    let lo = lidOpening(ax, hy);
    if (lo < -0.0011 && r < EYE_R - 0.0002) { inside[v] = 1; continue; }
    if (Math.abs(lo) > 0.001) continue;
    if (lo > 0 && r < LID_R - 0.0011) continue;                 // (the lid's own skin over the ball: not the wall)
    for (let it = 0; it < 3; it++) {
      const gx = (lidOpening(ax + e, hy) - lidOpening(ax - e, hy)) / (2 * e), gy = (lidOpening(ax, hy + e) - lidOpening(ax, hy - e)) / (2 * e), g2 = gx * gx + gy * gy || 1;
      lo = lidOpening(ax, hy); ax -= gx * lo / g2; hy -= gy * lo / g2;
    }
    // keep the distance from the ball's middle: at the top of the wall the lid's front, at its foot just under the ball's surface
    const rr = r > LID_R - 0.001 ? LID_R : r < EYE_R - 0.0002 ? EYE_R - 0.0012 : r;
    dx = ax - EYE_C[0]; dy = hy - EYE_C[1];
    const q = rr * rr - dx * dx - dy * dy; if (q <= 0) continue;
    P[v * 3] = ax; P[v * 3 + 1] = hy + HY; P[v * 3 + 2] = EYE_C[2] + Math.sqrt(q) + HZ;
  }
  return cullTris(m, (a, b, c) => !(inside[a] && inside[b] && inside[c]));
}
function rawHead() {
  const g = HEAD5, m = mesh(F, g.X, g.Y, g.Z, { project: -1 });
  const lim = (g.X[1] - g.X[0]) * 0.3; for (let v = 0; v < m.pos.length; v += 3) if (m.pos[v] < lim) m.pos[v] = 0;
  return { pos: m.pos, idx: m.idx };
}

// where this round's head may have large triangles, and what counts (only the head's own triangles are shared out here)
const inEar = (x, y, z) => x > 0.064 && y > HY - 0.085 && y < HY + 0.006 && z < HZ + 0.02 && z > HZ - 0.055;
const inEye = (x, y, z) => x > 0.011 && x < 0.053 && y > HY - 0.046 && y < HY - 0.004 && z > HZ + 0.05;
const inBrow = (x, y, z) => x < 0.05 && y > HY + 0.008 && y < HY + 0.062 && z > HZ + 0.035;      // the forehead, where the furrows of age are
let LODK = 1;   // 2 for the middle model: triangles may be twice as long
const inMouth = (x, y, z) => x < 0.033 && y > HY - 0.106 && y < HY - 0.079 && z > HZ + 0.072;
const inNose = (x, y, z) => x < 0.022 && y > HY - 0.076 && y < HY - 0.05 && z > HZ + 0.083;
function maxEdge(x, y, z) {
  if (inMouth(x, y, z)) return 0.003;
  if (inNose(x, y, z)) return 0.003;
  if (inEar(x, y, z)) return 0.0062;
  if (inEye(x, y, z)) return 0.0055;
  if (inBrow(x, y, z)) return SHARE.brow;
  if (y > 1.505) return z > 0.06 && y < 1.69 ? 0.018 : 0.05;     // face / skull
  return 0.06;
}
function imp(x, y, z) {
  if (inEar(x, y, z)) return SHARE.ear;
  if (inEye(x, y, z)) return SHARE.eye;
  if (inMouth(x, y, z)) return SHARE.mouth;
  if (inNose(x, y, z)) return SHARE.nose;
  if (y > 1.505 && y < 1.69 && z > 0.06) return (z > 0.095 ? 40 : 14) * SHARE.face;
  if (z < HZ + 0.02 || y > 1.7) return SHARE.skull;                  // the back and the top of the skull, the nape: what is seen least
  return 3;
}
// on the forehead a triangle may be wide (an edge along x counts 0.4 of its length): the furrows run across
const wide = (x, y, z) => inBrow(x, y, z) ? SHARE.wide : 1;
const NEAR = { ear: 6, eye: 420, mouth: 520, nose: 520, face: 2.2, skull: 0.6, brow: 0.0052, wide: 0.4 };
export const FAR = { ear: 9, eye: 60, mouth: 40, nose: 40, face: 1, skull: 3, brow: 0.0125, wide: 1 };   // (the far model: as round 3 shared it out)
export let SHARE = NEAR;
export { NEAR };

// The kept part of round 3 (base: {pos, nrm, idx}, finished) and the new head (H: raw, fine) as one mesh of `total`
// triangles. Kept is every triangle with a vertex below the neck cut. Its open edge towards the head is a chain of
// round-3 vertices; each of them takes the place of the nearest vertex of H, H is cut along the shortest ways between
// them, and what lies between two of them on the cut is drawn onto the nearer one. Then H is thinned with those
// vertices held fast, and put on the surface.
function graft(base, H, total, far) {
  const P = base.pos, I = base.idx, nv = P.length / 3, nt = I.length / 3;
  // --- what is kept
  const inK = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) if (P[I[t * 3] * 3 + 1] < YN || P[I[t * 3 + 1] * 3 + 1] < YN || P[I[t * 3 + 2] * 3 + 1] < YN) inK[t] = 1;
  for (let round = 0; round < 20; round++) {   // (no vertex may touch the open edge twice: take in what lies round such a one)
    const edges = new Set(), out = new Uint8Array(nv);
    for (let t = 0; t < nt; t++) if (inK[t]) for (let e = 0; e < 3; e++) edges.add(I[t * 3 + e] * nv + I[t * 3 + (e + 1) % 3]);
    for (const k of edges) { const a = Math.floor(k / nv), b = k - a * nv; if (!edges.has(b * nv + a)) out[a]++; }
    let n = 0;
    for (let t = 0; t < nt; t++) if (!inK[t] && (out[I[t * 3]] > 1 || out[I[t * 3 + 1]] > 1 || out[I[t * 3 + 2]] > 1)) { inK[t] = 1; n++; }
    if (!n) break;
  }
  let ti = 0; const Km = cullTris({ pos: P, nrm: base.nrm, idx: I }, () => inK[ti++] === 1), KP = Km.pos, kn = KP.length / 3;
  // --- its open edge towards the head: the longest run of vertices not below the cut
  let L = null;
  for (const c of openChains(Km)) {
    const n = c.length; let s0 = -1;
    for (let i = 0; i < n; i++) if (KP[c[i] * 3 + 1] < YN) { s0 = i; break; }
    if (s0 < 0) continue;
    for (let i = 1, cur = []; i <= n; i++) { const v = c[(s0 + i) % n]; if (KP[v * 3 + 1] >= YN) cur.push(v); else { if (cur.length > 1 && (!L || cur.length > L.length)) L = cur; cur = []; } }
  }
  if (!L) throw new Error('graft: no open edge');
  while (L.length > 2 && KP[L[0] * 3] === 0 && KP[L[1] * 3] === 0) L.shift();
  while (L.length > 2 && KP[L[L.length - 1] * 3] === 0 && KP[L[L.length - 2] * 3] === 0) L.pop();
  if (KP[L[0] * 3] !== 0 || KP[L[L.length - 1] * 3] !== 0) throw new Error('graft: the open edge does not end in the middle');
  // --- the same places on H
  const Q = H.pos.slice(), J = H.idx, hn = Q.length / 3, ht = J.length / 3;
  const hv = L.map((v, i) => {
    const x = KP[v * 3], y = KP[v * 3 + 1], z = KP[v * 3 + 2], mid = i === 0 || i === L.length - 1; let best = -1, bd = 1e9;
    for (let w = 0; w < hn; w++) { const dy = Q[w * 3 + 1] - y; if (dy > 0.03 || dy < -0.03) continue; if (mid && Q[w * 3] !== 0) continue; const dx = Q[w * 3] - x, dz = Q[w * 3 + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = w; } }
    return best;
  });
  if (new Set(hv).size !== hv.length) throw new Error('graft: two vertices of the open edge at one place of the head');
  // edges of H: neighbours per vertex
  const deg = new Int32Array(hn + 1);
  for (let i = 0; i < J.length; i++) deg[J[i] + 1] += 2;
  for (let v = 0; v < hn; v++) deg[v + 1] += deg[v];
  const fill = deg.slice(0, hn), nb = new Int32Array(J.length * 2);
  for (let t = 0; t < J.length; t += 3) for (let e = 0; e < 3; e++) { const a = J[t + e], b = J[t + (e + 1) % 3]; nb[fill[a]++] = b; nb[fill[b]++] = a; }
  // the shortest way from one to the next, not over a way already taken
  const taken = new Uint8Array(hn), dist = new Float64Array(hn), prev = new Int32Array(hn), state = new Int32Array(hn); let gen = 0;
  for (const w of hv) taken[w] = 1;
  const to = new Int32Array(hn).fill(-1);      // a vertex on the cut -> the vertex it is drawn onto
  const cut = new Set();
  const len = (a, b) => Math.hypot(Q[a * 3] - Q[b * 3], Q[a * 3 + 1] - Q[b * 3 + 1], Q[a * 3 + 2] - Q[b * 3 + 2]);
  for (let s = 0; s < hv.length - 1; s++) {
    const A = hv[s], B = hv[s + 1]; gen++;
    const heap = [[0, A]]; dist[A] = 0; state[A] = gen; prev[A] = -1; let found = false;
    const done = new Set();
    while (heap.length) {
      let m = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[m][0]) m = i;
      const [d, v] = heap[m]; heap[m] = heap[heap.length - 1]; heap.pop();
      if (done.has(v)) continue; done.add(v);
      if (v === B) { found = true; break; }
      for (let k = deg[v]; k < deg[v + 1]; k++) {
        const w = nb[k]; if (done.has(w) || (taken[w] && w !== B)) continue;
        const nd = d + len(v, w);
        if (state[w] !== gen || nd < dist[w]) { state[w] = gen; dist[w] = nd; prev[w] = v; heap.push([nd, w]); }
      }
    }
    if (!found) throw new Error('graft: no way along the cut');
    const path = []; for (let v = B; v !== -1; v = prev[v]) path.push(v); path.reverse();
    const total = dist[B];
    for (let i = 0; i < path.length; i++) {
      const v = path[i]; taken[v] = 1;
      if (i) cut.add(Math.min(v, path[i - 1]) * hn + Math.max(v, path[i - 1]));
      if (i && i < path.length - 1) to[v] = dist[v] <= total / 2 ? A : B;
    }
  }
  // --- the part of H above the cut: from the crown, over every edge that is not cut
  const first = new Map(), tn = new Int32Array(ht * 3).fill(-1);
  for (let t = 0; t < ht; t++) for (let e = 0; e < 3; e++) {
    const a = J[t * 3 + e], b = J[t * 3 + (e + 1) % 3], k = Math.min(a, b) * hn + Math.max(a, b);
    if (cut.has(k)) continue;
    const o = first.get(k); if (o === undefined) first.set(k, t * 3 + e); else { tn[t * 3 + e] = o / 3 | 0; tn[o] = t; }
  }
  let top = 0; for (let t = 1; t < ht; t++) if (Q[J[t * 3] * 3 + 1] > Q[J[top * 3] * 3 + 1]) top = t;
  const inH = new Uint8Array(ht), stack = [top]; inH[top] = 1;
  while (stack.length) { const t = stack.pop(); for (let e = 0; e < 3; e++) { const u = tn[t * 3 + e]; if (u >= 0 && !inH[u]) { inH[u] = 1; stack.push(u); } } }
  let lowest = 1e9; for (let t = 0; t < ht; t++) if (inH[t]) lowest = Math.min(lowest, Q[J[t * 3] * 3 + 1]);
  if (lowest < YN - 0.012) throw new Error('graft: the cut is not closed');
  // --- the cut drawn onto the kept vertices' places
  hv.forEach((w, i) => { const v = L[i]; Q[w * 3] = KP[v * 3]; Q[w * 3 + 1] = KP[v * 3 + 1]; Q[w * 3 + 2] = KP[v * 3 + 2]; });
  const J2 = [];
  for (let t = 0; t < ht; t++) {
    if (!inH[t]) continue;
    let a = J[t * 3], b = J[t * 3 + 1], c = J[t * 3 + 2];
    if (to[a] >= 0) a = to[a]; if (to[b] >= 0) b = to[b]; if (to[c] >= 0) c = to[c];
    if (a !== b && b !== c && a !== c) J2.push(a, b, c);
  }
  const lock = new Uint8Array(hn); for (const w of hv) lock[w] = 1;
  // --- thinned, the kept vertices held fast
  const kt = Km.idx.length / 3;
  // (the far model in two steps, as round 3 made it: first to about the near model's fineness, then on)
  SHARE = NEAR;
  let thin = decimate({ pos: Q, idx: Uint32Array.from(J2) }, far ? 3500 : total - kt, { maxEdge: (x, y, z) => maxEdge(x, y, z) * LODK, imp, lock, wide });
  if (far) {
    const l2 = new Uint8Array(thin.pos.length / 3), set = new Set(L.map(v => KP[v * 3] + ',' + KP[v * 3 + 1] + ',' + KP[v * 3 + 2]));
    for (let v = 0; v < l2.length; v++) if (set.has(thin.pos[v * 3] + ',' + thin.pos[v * 3 + 1] + ',' + thin.pos[v * 3 + 2])) l2[v] = 1;
    SHARE = FAR; thin = decimate(thin, total - kt, { maxEdge: (x, y, z) => maxEdge(x, y, z) * 4, imp, lock: l2 }); SHARE = NEAR;
  }
  // which of its vertices are the kept ones
  const at = new Map(); L.forEach(v => at.set(KP[v * 3] + ',' + KP[v * 3 + 1] + ',' + KP[v * 3 + 2], v));
  const tp = thin.pos, tnv = tp.length / 3, isL = new Int32Array(tnv).fill(-1); let nl = 0;
  for (let v = 0; v < tnv; v++) { const k = at.get(tp[v * 3] + ',' + tp[v * 3 + 1] + ',' + tp[v * 3 + 2]); if (k !== undefined) { isL[v] = k; nl++; } }
  if (nl !== L.length) throw new Error('graft: kept vertices lost: ' + nl + ' of ' + L.length);
  finish(thin, F, far ? 1 : 2, 0.0006, isL.map(k => k >= 0 ? 1 : 0));
  // --- one mesh: the kept part first, as it was
  const map = new Int32Array(tnv); let n = kn;
  for (let v = 0; v < tnv; v++) map[v] = isL[v] >= 0 ? isL[v] : n++;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), idx = new Uint32Array(Km.idx.length + thin.idx.length);
  pos.set(KP); nrm.set(Km.nrm);
  for (let v = 0; v < tnv; v++) if (isL[v] < 0) { const w = map[v] * 3; pos[w] = tp[v * 3]; pos[w + 1] = tp[v * 3 + 1]; pos[w + 2] = tp[v * 3 + 2]; nrm[w] = thin.nrm[v * 3]; nrm[w + 1] = thin.nrm[v * 3 + 1]; nrm[w + 2] = thin.nrm[v * 3 + 2]; }
  idx.set(Km.idx); for (let i = 0; i < thin.idx.length; i++) idx[Km.idx.length + i] = map[thin.idx[i]];
  return { pos, nrm, idx, kept: kn, keptTris: kt, edge: L.length };
}

// ================================================================ the normals (round 4)
// What is left after that are small triangles on sharp edges (the wall of the lids, the rim of the ear) that face
// against the sum of their corners' normals and so are lit from the wrong side. Their corners' normals are turned
// towards them, a little at a time, until no triangle faces against its normals. Returns [turned corners, triangles left].
function unfold(m) {
  const P = m.pos, I = m.idx, N = m.nrm, o = [0, 0, 0];
  const bad = () => { const out = [];
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz); if (l < 1e-14) continue;
      if ((nx * (N[a] + N[b] + N[c]) + ny * (N[a + 1] + N[b + 1] + N[c + 1]) + nz * (N[a + 2] + N[b + 2] + N[c + 2])) / l < 0.05) out.push(t, nx / l, ny / l, nz / l);
    } return out; };
  let turned = 0;
  for (let it = 0; it < 40; it++) {
    const B = bad(); if (!B.length) break;
    for (let j = 0; j < B.length; j += 4) for (let k = 0; k < 3; k++) {
      const v = I[B[j] + k] * 3; o[0] = N[v] + 0.35 * B[j + 1]; o[1] = N[v + 1] + 0.35 * B[j + 2]; o[2] = N[v + 2] + 0.35 * B[j + 3];
      if (P[v] === 0) o[0] = 0;
      const l = Math.hypot(o[0], o[1], o[2]) || 1; N[v] = o[0] / l; N[v + 1] = o[1] / l; N[v + 2] = o[2] / l; turned++;
    }
  }
  // (a fold of two triangles back to back cannot have one normal at a shared corner: such a triangle gets corners of its own)
  const B = bad(), left = B.length / 4;
  if (left) {
    const n0 = P.length / 3, P2 = new Float32Array((n0 + left * 3) * 3), N2 = new Float32Array((n0 + left * 3) * 3); P2.set(P); N2.set(N);
    for (let j = 0; j < left; j++) for (let k = 0; k < 3; k++) { const v = I[B[j * 4] + k] * 3, w = (n0 + j * 3 + k) * 3; P2[w] = P[v]; P2[w + 1] = P[v + 1]; P2[w + 2] = P[v + 2]; (m.dupOf || (m.dupOf = [])).push(v / 3); N2[w] = P[v] === 0 ? 0 : B[j * 4 + 1]; N2[w + 1] = B[j * 4 + 2]; N2[w + 2] = B[j * 4 + 3]; I[B[j * 4] + k] = n0 + j * 3 + k; }
    m.pos = P2; m.nrm = N2;
  }
  return [turned, left];
}
// The normals come from the field's slope at each vertex. On thin parts (the ear, the lids, between the fingers) a
// thinned vertex can sit where that slope belongs to the other side: there the triangles' own normal is taken.
function fixNormals(m) {
  const P = m.pos, I = m.idx, N = m.nrm, nv = P.length / 3, G = new Float32Array(nv * 3);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    G[a] += nx; G[a + 1] += ny; G[a + 2] += nz; G[b] += nx; G[b + 1] += ny; G[b + 2] += nz; G[c] += nx; G[c + 1] += ny; G[c + 2] += nz;
  }
  let n = 0;
  for (let v = 0; v < nv * 3; v += 3) {
    if (P[v] === 0) G[v] = 0;
    const l = Math.hypot(G[v], G[v + 1], G[v + 2]); if (l < 1e-12) continue;
    if ((G[v] * N[v] + G[v + 1] * N[v + 1] + G[v + 2] * N[v + 2]) / l < 0.3) { N[v] = G[v] / l; N[v + 1] = G[v + 1] / l; N[v + 2] = G[v + 2] / l; n++; }
  }
  return n;
}

/** the left half: {near, far}, each {pos, nrm, idx}; r3: round 3's half (for the test that the body did not change) */
export function buildHalf(nearTris, midTris, farTris, near3 = 17600, far3 = 1420, mid3 = 4600) {
  const r3 = round3(near3, mid3, far3);
  const H = time('mesh head 5', rawHead);
  T.rawTrisHead5 = H.idx.length / 3;
  const near = time('graft', () => graft(r3.near, H, nearTris, false));
  LODK = 2; const mid = time('graft mid', () => graft(r3.mid, H, midTris, false)); LODK = 1;
  const far = time('graft far', () => graft(r3.far, H, farTris, true));
  T.kept = { near: [near.kept, near.keptTris, near.edge], far: [far.kept, far.keptTris, far.edge] };
  // The sliders move a vertex along its normal: for them (nrmD) the kept part keeps round 3's normals, the head the
  // ones before unfold() turns them for the light.
  T.normalsFixed = []; T.unfolded = [];
  for (const m of [near, mid, far]) {
    const n0 = m.nrm.slice(0, m.kept * 3);
    T.normalsFixed.push(fixNormals(m));
    const D = m.nrm.slice(); D.set(n0);
    T.unfolded.push(unfold(m));
    m.nrmD = new Float32Array(m.pos.length); m.nrmD.set(D);
    (m.dupOf || []).forEach((v, j) => { for (let k = 0; k < 3; k++) m.nrmD[D.length + j * 3 + k] = D[v * 3 + k]; });
  }
  // the lids' band, laid on
  for (const [m, segs, rows] of [[near, 44, 10], [mid, 20, 5], [far, 12, 5]]) {
    const b = lidBand(segs, rows), n0 = m.pos.length / 3, cat = (a, c) => { const o = new Float32Array(a.length + c.length); o.set(a); o.set(c, a.length); return o; };
    m.pos = cat(m.pos, b.pos); m.nrm = cat(m.nrm, b.nrm); m.nrmD = cat(m.nrmD, b.nrm);
    const I = new Uint32Array(m.idx.length + b.idx.length); I.set(m.idx); for (let i = 0; i < b.idx.length; i++) I[m.idx.length + i] = b.idx[i] + n0; m.idx = I; m.lids = [n0, b];
  }
  const count = (m, name) => { const c = { head: 0, ear: 0, hand: 0, foot: 0, body: 0 }; for (let t = 0; t < m.idx.length; t += 3) { const v = m.idx[t], x = m.pos[v * 3], y = m.pos[v * 3 + 1], z = m.pos[v * 3 + 2]; c[x > XW ? 'hand' : y < YA ? 'foot' : y > YN ? (inEar3(x, y, z) ? 'ear' : 'head') : 'body']++; } T[name] = c; };
  count(near, 'trisNearHalf'); count(far, 'trisFarHalf'); count(r3.near, 'trisNearHalf3'); count(r3.far, 'trisFarHalf3');
  return { near, mid, far, r3 };
}
