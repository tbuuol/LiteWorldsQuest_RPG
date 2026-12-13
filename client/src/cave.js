// A cave under the land (a place's `cave`: {mouth: {at, dir, hole}, rooms: [{id, rect, y, h}], tunnels: [{id, rect,
// y | [h0, h1], along, h}]}; all rects lie along the axes, heights are the world's). What one walks on and what stops
// one is the place's own (floors, holes, solids: the bake's); here is what is seen: the rock about every room and
// tunnel as one skin (walls, roof and floor pushed by one noise of the place in the world, so where two pieces meet
// their rims are the same points: no gap to look out through), the roof vaulted, the corners round, the floor all but
// flat (one walks on the flat floor of the data); behind the rock a black shell. Dripstones, rubble, bones; the
// spiders' webs, egg sacs and wrapped bundles, in the largest room a great web; glowing fungus, a few of its patches
// real lights (four in the whole cave). At the mouth, where the land is cut open, rocks lie about the cut, a slab
// hangs over where the way goes under, roots hang from it.
// Under the land there is no sun: `underground.update(eye, dt)` says how far below one is (0 .. 1, coming and going
// over a moment, as the eye gets used to it); the sky takes its light away by that (sky.setUnder), no rain falls.
// A cave is only built when one comes within 150 m of its mouth, and only drawn there or inside.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wind } from './wind.js';

const OFF = 0.3;      // the rock stands this far behind the edge of what one walks on (its noise never reaches in)
const CELL = 0.75;    // the skin's grain
const AMP = 0.3;      // how far the noise pushes the rock
const SH = 0.6;       // the black shell lies this far behind the rock
const EPS = 0.06;
const NEAR = 150;     // metres from the mouth within which the cave is there

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rng = (s) => { let a = s >>> 0; return (lo = 0, hi = 1) => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return lo + (hi - lo) * (((t ^ (t >>> 14)) >>> 0) / 4294967296); }; };
const hash3 = (x, y, z, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683) ^ Math.imul(s | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
function vnoise(x, y, z, s) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t, h = (a, b, c) => hash3(ix + a, iy + b, iz + c, s);
  return L(L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v), L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v), w);
}
const fbm = (x, y, z, s) => vnoise(x * 0.33, y * 0.33, z * 0.33, s) * 0.6 + vnoise(x * 0.9, y * 0.9, z * 0.9, s + 1) * 0.3 + vnoise(x * 2.1, y * 2.1, z * 2.1, s + 2) * 0.1 - 0.5;

// ---- the plan: the pieces, where they meet --------------------------------------------------------------------------
const SIDES = [{ s: 'x0', opp: 'x1', ax: 'x', o: 'z', sign: -1 }, { s: 'x1', opp: 'x0', ax: 'x', o: 'z', sign: 1 },
               { s: 'z0', opp: 'z1', ax: 'z', o: 'x', sign: -1 }, { s: 'z1', opp: 'z0', ax: 'z', o: 'x', sign: 1 }];

function floorAt(pc, x, z) {
  if (pc.flat) return pc.ya;
  const k = pc.along === 'x' ? (x - pc.rx0) / (pc.rx1 - pc.rx0) : (z - pc.rz0) / (pc.rz1 - pc.rz0);
  return pc.ya + (pc.yb - pc.ya) * Math.max(0, Math.min(1, k));
}

function pieces(cv, ox, oz) {
  const out = [];
  const add = (e, tunnel) => {
    const r = e && e.rect; if (!Array.isArray(r) || r.length < 4 || e.y == null) return;
    const x0 = Math.min(r[0], r[2]) + ox, x1 = Math.max(r[0], r[2]) + ox, z0 = Math.min(r[1], r[3]) + oz, z1 = Math.max(r[1], r[3]) + oz;
    if (!(x1 - x0 > 0.5) || !(z1 - z0 > 0.5)) return;
    const slope = Array.isArray(e.y);
    out.push({ id: e.id || `${tunnel ? 't' : 'r'}${out.length}`, name: String(e.name || ''), tunnel, rx0: x0, rz0: z0, rx1: x1, rz1: z1, w: { x0, z0, x1, z1 }, p: {},
      flat: !slope, ya: slope ? Number(e.y[0]) : Number(e.y), yb: slope ? Number(e.y[1]) : Number(e.y), along: e.along === 'z' ? 'z' : 'x',
      h: Math.max(2.2, Number(e.h) || 3), open: [] });
  };
  for (const e of Array.isArray(cv.rooms) ? cv.rooms : []) add(e, false);
  for (const e of Array.isArray(cv.tunnels) ? cv.tunnels : []) add(e, true);
  // two that lie over one another: the tunnel of them is cut back to where the other begins
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const A = out[i], B = out[j];
    if (Math.min(A.w.x1, B.w.x1) - Math.max(A.w.x0, B.w.x0) < EPS || Math.min(A.w.z1, B.w.z1) - Math.max(A.w.z0, B.w.z0) < EPS) continue;
    const t = B.tunnel ? B : A.tunnel ? A : null, o = t === B ? A : B; if (!t) continue;
    const ax = t.w.x1 - t.w.x0 >= t.w.z1 - t.w.z0 ? 'x' : 'z', a0 = ax + '0', a1 = ax + '1';
    if (t.w[a0] < o.w[a0] && t.w[a1] > o.w[a0] && t.w[a1] <= o.w[a1] + EPS) t.w[a1] = o.w[a0];
    else if (t.w[a1] > o.w[a1] && t.w[a0] < o.w[a1] && t.w[a0] >= o.w[a0] - EPS) t.w[a0] = o.w[a1];
  }
  const ps = out.filter(q => q.w.x1 - q.w.x0 > 0.5 && q.w.z1 - q.w.z0 > 0.5);
  for (const q of ps) q.p = { x0: q.w.x0 - OFF, x1: q.w.x1 + OFF, z0: q.w.z0 - OFF, z1: q.w.z1 + OFF };
  // where two touch: the smaller comes into the larger, and ends at the larger's wall
  const joints = [];
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) for (const d of SIDES) {
    const A = ps[i], B = ps[j], o0 = d.o + '0', o1 = d.o + '1';
    if (Math.abs(B.w[d.opp] - A.w[d.s]) > EPS) continue;
    if (Math.min(A.w[o1], B.w[o1]) - Math.max(A.w[o0], B.w[o0]) < 0.4) continue;
    const la = A.w[o1] - A.w[o0], lb = B.w[o1] - B.w[o0];
    if (la >= lb) B.p[d.opp] = A.w[d.s] + d.sign * OFF; else A.p[d.s] = B.w[d.opp] - d.sign * OFF;
    joints.push({ A, B, d });
  }
  for (const { A, B, d } of joints) {
    const o0 = d.o + '0', o1 = d.o + '1', a = Math.max(A.p[o0], B.p[o0]), b = Math.min(A.p[o1], B.p[o1]), m = (a + b) / 2;
    const x = d.ax === 'x' ? A.w[d.s] : m, z = d.ax === 'x' ? m : A.w[d.s];
    const fa = floorAt(A, x, z), fb = floorAt(B, x, z), lo = Math.max(fa, fb), hi = Math.min(fa + A.h, fb + B.h);
    if (hi - lo < 1 || b - a < 0.5) continue;
    A.open.push({ side: d.s, ax: d.ax, a, b, lo, hi }); B.open.push({ side: d.opp, ax: d.ax, a, b, lo, hi });
  }
  for (const q of ps) {
    const wmin = Math.min(q.p.x1 - q.p.x0, q.p.z1 - q.p.z0);
    q.R = Math.min(0.9, 0.3 * q.h, 0.3 * wmin); q.R2 = Math.min(0.8, 0.25 * wmin); q.half = wmin / 2; q.vault = Math.min(0.22 * q.h, 0.7);
  }
  return ps;
}

// how far a point of a piece is from the nearest of its openings (there its own shaping ends, so both sides agree)
function openDist(pc, x, y, z) {
  let best = 1e9;
  for (const o of pc.open) {
    const u = o.ax === 'x' ? z : x, w = o.ax === 'x' ? x - pc.p[o.side] : z - pc.p[o.side];
    const du = Math.max(o.a - u, 0, u - o.b), dy = Math.max(o.lo - y, 0, y - o.hi), d = Math.hypot(w, du, dy);
    if (d < best) best = d;
  }
  return best;
}

// where a point of a piece's box comes to lie: rounded where wall meets roof and wall meets wall, the roof drawn down
// towards the walls, all of it pushed by the noise (none at the floor), and never above the land
function place(pc, x, y, z, T, o) {
  const f = floorAt(pc, x, z), top = f + pc.h, hgt = y - f, dt = top - y;
  const dx0 = x - pc.p.x0, dx1 = pc.p.x1 - x, dz0 = z - pc.p.z0, dz1 = pc.p.z1 - z;
  const dx = Math.min(dx0, dx1), dz = Math.min(dz0, dz1), nx = dx0 <= dx1 ? 1 : -1, nz = dz0 <= dz1 ? 1 : -1;
  let sx = 0, sy = 0, sz = 0;
  const R = pc.R, R2 = pc.R2, b = R - dt;
  let a = R - dx;
  if (a > 0 && b > 0) { const l = Math.hypot(a, b); if (l > R) { const k = R / l; sx += nx * (a - a * k); sy = Math.min(sy, -(b - b * k)); } }
  a = R - dz;
  if (a > 0 && b > 0) { const l = Math.hypot(a, b); if (l > R) { const k = R / l; sz += nz * (a - a * k); sy = Math.min(sy, -(b - b * k)); } }
  a = R2 - dx; const c = R2 - dz;
  if (a > 0 && c > 0) { const l = Math.hypot(a, c); if (l > R2) { const k = R2 / l; sx += nx * (a - a * k); sz += nz * (c - c * k); } }
  sy -= pc.vault * (1 - sm(0, 1, Math.min(dx, dz) / pc.half)) * (1 - sm(0, 0.5 * pc.h, dt));
  const fade = pc.open.length ? sm(0.05, 1.3, openDist(pc, x, y, z)) : 1, k = sm(0, 0.7, hgt), amp = 2 * AMP * k;
  let X = x + sx * fade + fbm(x, y, z, 11) * amp, Y = y + sy * fade + fbm(x, y, z, 23) * amp * 0.8 + (vnoise(x * 1.3, 0, z * 1.3, 5) - 0.5) * 0.06 * (1 - k), Z = z + sz * fade + fbm(x, y, z, 37) * amp;
  const g = T.ground.height(X, Z);
  Y = Math.min(Y, T.inHole(X, Z, 0.3) ? g + 0.12 : g - 0.25);
  o[0] = X; o[1] = Y; o[2] = Z; return o;
}

const uniq = (list, lo, hi) => { const s = list.filter(v => v > lo + 0.02 && v < hi - 0.02).concat([lo, hi]).sort((p, q) => p - q), out = []; for (const v of s) if (!out.length || v - out[out.length - 1] > 0.02) out.push(v); return out; };
const split = (bk, step) => { const out = [bk[0]]; for (let i = 1; i < bk.length; i++) { const n = Math.max(1, Math.ceil((bk[i] - bk[i - 1]) / step)); for (let k = 1; k <= n; k++) out.push(bk[i - 1] + (bk[i] - bk[i - 1]) * k / n); } return out; };

// the skin of all pieces (shell: the plain black one behind it): positions, normals, uvs of loose triangles
function skin(ps, T, shell) {
  const pos = [], uv = [], keys = [], acc = new Map();
  const A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0], D = [0, 0, 0];
  const tri = (p, q, r, n, face) => {
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    let cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-10) return;
    const flip = cx * n[0] + cy * n[1] + cz * n[2] < 0;
    if (flip) { cx = -cx; cy = -cy; cz = -cz; }
    for (const v of flip ? [p, r, q] : [p, q, r]) {
      pos.push(v[0], v[1], v[2]);
      if (face === 0) uv.push(v[0] * 0.4, v[2] * 0.4); else if (face === 1) uv.push(v[2] * 0.4, v[1] * 0.4); else uv.push(v[0] * 0.4, v[1] * 0.4);
      const key = Math.round(v[0] * 400) + ',' + Math.round(v[1] * 400) + ',' + Math.round(v[2] * 400);
      let e = acc.get(key); if (!e) acc.set(key, e = [0, 0, 0]); e[0] += cx; e[1] += cy; e[2] += cz; keys.push(e);
    }
  };
  for (const pc of ps) {
    const P = pc.p, xo = [], zo = [];
    for (const o of pc.open) (o.ax === 'x' ? zo : xo).push(o.a, o.b);
    const xb = uniq(xo, P.x0, P.x1), zb = uniq(zo, P.z0, P.z1), X = shell ? xb : split(xb, CELL), Z = shell ? zb : split(zb, CELL);
    // (the shell: the same box a little larger, its openings where the rock's are)
    const sx = x => shell ? (Math.abs(x - P.x0) < 1e-6 ? x - SH : Math.abs(x - P.x1) < 1e-6 ? x + SH : x) : x;
    const sz = z => shell ? (Math.abs(z - P.z0) < 1e-6 ? z - SH : Math.abs(z - P.z1) < 1e-6 ? z + SH : z) : z;
    const at = (x, v, z, o) => {
      const y = floorAt(pc, x, z) + v * pc.h;
      if (!shell) return place(pc, x, y, z, T, o);
      const X2 = sx(x), Z2 = sz(z), g = T.ground.height(X2, Z2);
      o[0] = X2; o[2] = Z2; o[1] = Math.min(y + (v < 1e-6 ? -SH : v > 1 - 1e-6 ? SH : 0), T.inHole(X2, Z2, 0.3) ? g + 0.05 : g - 0.08); return o;
    };
    // floor and roof
    for (let i = 0; i + 1 < X.length; i++) for (let j = 0; j + 1 < Z.length; j++) {
      const mx = (X[i] + X[i + 1]) / 2, mz = (Z[j] + Z[j + 1]) / 2;
      for (const v of [0, 1]) {
        if (v === 1 && T.inHole(mx, mz, 0.4) && floorAt(pc, mx, mz) + pc.h > T.ground.height(mx, mz) - 0.3) continue;   // open to the sky: the mouth
        at(X[i], v, Z[j], A); at(X[i + 1], v, Z[j], B); at(X[i + 1], v, Z[j + 1], C); at(X[i], v, Z[j + 1], D);
        const n = v ? [0, -1, 0] : [0, 1, 0]; tri(A, B, C, n, 0); tri(A, C, D, n, 0);
      }
    }
    // the four walls
    for (const d of SIDES) {
      const U = d.ax === 'x' ? Z : X, w = P[d.s], ops = pc.open.filter(o => o.side === d.s), n = d.ax === 'x' ? [-d.sign, 0, 0] : [0, 0, -d.sign];
      const vb = [];
      for (const o of ops) { const m = (o.a + o.b) / 2, f = d.ax === 'x' ? floorAt(pc, w, m) : floorAt(pc, m, w); vb.push((o.lo - f) / pc.h, (o.hi - f) / pc.h); }
      const vk = uniq(vb, 0, 1), V = shell ? vk : split(vk, CELL / pc.h);
      for (let i = 0; i + 1 < U.length; i++) for (let j = 0; j + 1 < V.length; j++) {
        const mu = (U[i] + U[i + 1]) / 2, mv = (V[j] + V[j + 1]) / 2, my = (d.ax === 'x' ? floorAt(pc, w, mu) : floorAt(pc, mu, w)) + mv * pc.h;
        if (ops.some(o => mu > o.a && mu < o.b && my > o.lo && my < o.hi)) continue;   // the way through
        if (d.ax === 'x') { at(w, V[j], U[i], A); at(w, V[j], U[i + 1], B); at(w, V[j + 1], U[i + 1], C); at(w, V[j + 1], U[i], D); }
        else { at(U[i], V[j], w, A); at(U[i + 1], V[j], w, B); at(U[i + 1], V[j + 1], w, C); at(U[i], V[j + 1], w, D); }
        const face = d.ax === 'x' ? 1 : 2; tri(A, B, C, n, face); tri(A, C, D, n, face);
      }
    }
  }
  const nor = new Float32Array(pos.length);
  for (let i = 0; i < keys.length; i++) { const e = keys[i], l = Math.hypot(e[0], e[1], e[2]) || 1; nor[i * 3] = e[0] / l; nor[i * 3 + 1] = e[1] / l; nor[i * 3 + 2] = e[2] / l; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  return g;
}

// ---- small shapes ---------------------------------------------------------------------------------------------------
const loose = g => (g.index ? g.toNonIndexed() : g);
// a rock: a ball pushed by noise, its uvs laid on by its faces' sides
function rockG(seed, detail, sx, sy, sz) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = vnoise(v.x * 1.3 + 7, v.y * 1.3, v.z * 1.3, seed) * 0.6 + vnoise(v.x * 3.1, v.y * 3.1 + 3, v.z * 3.1, seed + 1) * 0.4;
    v.multiplyScalar(0.72 + n * 0.5); p.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
  }
  g.computeVertexNormals();
  const nn = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(nn.getX(i)), ay = Math.abs(nn.getY(i)), az = Math.abs(nn.getZ(i));
    const [a, b] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = a * 0.5; uv[i * 2 + 1] = b * 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
// a dripstone: a cone not quite straight, its point down (hang) or up
function spikeG(len, r, seed, hang) {
  const g = new THREE.CylinderGeometry(r * 0.06, r, len, 7, 4), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / len + 0.5, b = (vnoise(seed, y * 2.3, 0, 3) - 0.5) * r * 0.9 * y, k = 1 + (vnoise(p.getX(i) * 9, y * 5, p.getZ(i) * 9, seed) - 0.5) * 0.35;
    p.setXYZ(i, p.getX(i) * k + b, p.getY(i), p.getZ(i) * k - b * 0.6);
  }
  if (hang) g.rotateX(Math.PI);
  g.translate(0, hang ? -len / 2 : len / 2, 0); g.computeVertexNormals();
  return g;
}
function bins() {
  const b = {}, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3();
  return {
    b,
    put(name, g, x, y, z, ry = 0, s = 1, rx = 0, rz = 0) {
      E.set(rx, ry, rz); Q.setFromEuler(E); S.set(s, s, s); P.set(x, y, z); M4.compose(P, Q, S);
      const q = loose(g).clone(); q.applyMatrix4(M4); (b[name] || (b[name] = [])).push(q);
    },
  };
}

// a web's picture: 'fan' (a corner's: threads from the point below up to the upper edge) or 'orb' (the wheel)
function webTexture(kind) {
  if (typeof document === 'undefined') return null;
  const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d'), r = rng(kind === 'fan' ? 71 : 113);
  g.clearRect(0, 0, N, N); g.lineCap = 'round';
  const line = (x0, y0, x1, y1, w, a, sag = 0) => { g.strokeStyle = `rgba(236,240,238,${a})`; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + sag, x1, y1); g.stroke(); };
  if (kind === 'fan') {
    const ax = N / 2, ay = N - 6, n = 11, ends = [];
    for (let i = 0; i < n; i++) { const x = 6 + (N - 12) * (i + r(-0.25, 0.25) * (i > 0 && i < n - 1 ? 1 : 0)) / (n - 1); ends.push(x); line(ax, ay, x, 5, 2.2, 0.85); }
    line(4, 5, N - 4, 5, 3, 0.9, 10);
    for (let k = 1; k <= 13; k++) {
      const t = k / 14 + r(-0.012, 0.012);
      for (let i = 0; i + 1 < n; i++) {
        if (r() < 0.07) continue;   // a torn mesh
        const x0 = ax + (ends[i] - ax) * t, x1 = ax + (ends[i + 1] - ax) * t, y = ay + (5 - ay) * t;
        line(x0, y, x1, y, 1.3, 0.6, 5 + 9 * t);
      }
    }
  } else {
    const cx = N / 2 + r(-20, 20), cy = N / 2 + r(-20, 20), n = 22, ang = [], rad = [];
    for (let i = 0; i < n; i++) {
      const a = (i + r(-0.2, 0.2)) / n * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      const t = Math.min(dx > 0 ? (N - 6 - cx) / dx : dx < 0 ? (6 - cx) / dx : 1e9, dy > 0 ? (N - 6 - cy) / dy : dy < 0 ? (6 - cy) / dy : 1e9);
      ang.push(a); rad.push(t); line(cx, cy, cx + dx * t, cy + dy * t, 2.4, 0.85);
    }
    for (let k = 1; k <= 26; k++) {
      const f = Math.pow(k / 27, 1.15);
      for (let i = 0; i < n; i++) {
        if (r() < 0.06) continue;
        const j = (i + 1) % n, r0 = rad[i] * f, r1 = rad[j] * f;
        const x0 = cx + Math.cos(ang[i]) * r0, y0 = cy + Math.sin(ang[i]) * r0, x1 = cx + Math.cos(ang[j]) * r1, y1 = cy + Math.sin(ang[j]) * r1;
        line(x0, y0, x1, y1, 1.3, 0.55, 3 + 6 * f);
      }
    }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(240,244,242,${r(0.25, 0.6)})`; g.beginPath(); g.arc(cx + r(-1, 1) * N * 0.4, cy + r(-1, 1) * N * 0.4, r(1.5, 5), 0, 7); g.fill(); }   // dust, husks
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
// webs hang in the one wind (wind.js), and barely: under the land little of it comes
function webMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ map: tex, color: 0xdfe6e4, transparent: true, alphaTest: 0.03, depthWrite: false, side: THREE.DoubleSide, roughness: 1, emissive: 0x1c2423 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, wind.uniforms);
    sh.vertexShader = 'attribute float aT;\nattribute vec4 aWind;\n' + wind.glsl + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = modelMatrix * vec4(transformed, 1.0);
      mvPosition.xz += aWind.zw * (windLean(windGust(aWind.xy), dot(aWind.xy, vec2(0.37, 0.91))) * aT * 0.035);
      mvPosition = viewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = () => 'caveweb';
  return m;
}
// a web's sheet: its corners held (aT 0), its middle free (aT 1)
function webG(pts, uvs, nx, nz) {
  const c = [0, 0, 0], cu = [0, 0], n = pts.length;
  for (let i = 0; i < n; i++) { c[0] += pts[i][0] / n; c[1] += pts[i][1] / n; c[2] += pts[i][2] / n; cu[0] += uvs[i][0] / n; cu[1] += uvs[i][1] / n; }
  const pos = [], uv = [], aT = [], aW = [], nor = [], l = Math.hypot(nx, nz) || 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], ua = uvs[i], ub = uvs[(i + 1) % n];
    pos.push(...a, ...b, ...c); uv.push(...ua, ...ub, ...cu); aT.push(0, 0, 1);
    for (let k = 0; k < 3; k++) { aW.push(c[0], c[2], nx / l, nz / l); nor.push(nx / l, 0, nz / l); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(aT), 1));
  g.setAttribute('aWind', new THREE.BufferAttribute(new Float32Array(aW), 4));
  return g;
}

// ---- what lies and hangs in the cave: decided once (the same for everyone), built when the cave is ---------------------
function furnish(c) {
  const { ps, T } = c, r = rng(4201 + Math.round(c.mouth.at[0] * 7 + c.mouth.at[1] * 13)), tmp = [0, 0, 0];
  const things = [], solids = [], glow = [];
  const big = (c.hallId && ps.find(q => q.id === c.hallId && !q.tunnel)) || ps.filter(q => !q.tunnel).sort((a, b) => (b.w.x1 - b.w.x0) * (b.w.z1 - b.w.z0) - (a.w.x1 - a.w.x0) * (a.w.z1 - a.w.z0))[0] || null;
  const roofAt = (pc, x, z) => place(pc, x, floorAt(pc, x, z) + pc.h, z, T, tmp)[1];
  const nearOpen = (pc, x, z, d) => pc.open.some(o => { const u = o.ax === 'x' ? z : x, w = o.ax === 'x' ? x - pc.p[o.side] : z - pc.p[o.side]; return Math.abs(w) < d + 0.6 && u > o.a - d && u < o.b + d; });
  const outside = (x, z) => T.inHole(x, z, 1.2);
  // a spot by a wall of a piece: [x, z, the wall's inward direction]
  const byWall = (pc, lo, hi) => {
    const W = pc.w, d = SIDES[Math.floor(r(0, 4))], t = r(lo, hi), u = d.ax === 'x' ? r(W.z0 + 0.4, W.z1 - 0.4) : r(W.x0 + 0.4, W.x1 - 0.4);
    return d.ax === 'x' ? [W[d.s] - d.sign * t, u, -d.sign, 0] : [u, W[d.s] - d.sign * t, 0, -d.sign];
  };
  for (const pc of ps) {
    const W = pc.w, wx = W.x1 - W.x0, wz = W.z1 - W.z0, area = wx * wz, per = 2 * (wx + wz), long = Math.max(wx, wz);
    const rnd = (m) => [r(W.x0 + m, W.x1 - m), r(W.z0 + m, W.z1 - m)];
    // what the room is, by its name: the webs' chamber, the bones', the nest (the hall is `big`)
    const nm = pc.name.toLowerCase(), isWeb = !pc.tunnel && /web/.test(nm), isBone = !pc.tunnel && /bone/.test(nm), isNest = !pc.tunnel && (pc.id === c.nestId || /nest/.test(nm));
    // dripstones from the roof
    const nHang = pc.tunnel ? (pc.h >= 3 ? Math.floor(long / 5) : 0) : Math.min(40, Math.floor(area / 7));
    for (let i = 0; i < nHang; i++) {
      const [x, z] = rnd(0.5); if (outside(x, z)) continue;
      const f = floorAt(pc, x, z), top = roofAt(pc, x, z), len = Math.min(0.3 + r() * r() * 1.5, top - f - 2.35);
      if (len < 0.25) continue;
      things.push({ k: 'hang', x, y: top + 0.12, z, len: len + 0.12, r: 0.07 + len * 0.11, s: Math.floor(r(1, 999)) });
    }
    // dripstones from the floor: by the walls of a room; in a tunnel only beside its middle two metres
    const nStand = pc.tunnel ? (Math.min(wx, wz) >= 3.6 ? Math.floor(long / 8) : 0) : Math.min(14, Math.floor(per / 5));
    for (let i = 0; i < nStand; i++) {
      const rad = r(0.14, 0.3), q = byWall(pc, rad + 0.15, pc.tunnel ? Math.min(wx, wz) / 2 - 1.0 - rad : 1.3), [x, z] = q;
      if (x < W.x0 + rad || x > W.x1 - rad || z < W.z0 + rad || z > W.z1 - rad || nearOpen(pc, x, z, 2.2) || outside(x, z)) continue;
      if (pc.tunnel) { const off = wx < wz ? Math.abs(x - (W.x0 + W.x1) / 2) : Math.abs(z - (W.z0 + W.z1) / 2); if (off < 1.0 + rad) continue; }
      if (solids.some(s => Math.hypot(s[0] - x, s[1] - z) < 0.9)) continue;
      const f = floorAt(pc, x, z), len = r(0.4, 1.5);
      things.push({ k: 'stand', x, y: f - 0.06, z, len: len + 0.06, r: rad, s: Math.floor(r(1, 999)) });
      solids.push([x, z, rad * 0.8, rad * 0.8, 0, len, f, f + len]);
    }
    // rubble by the walls
    for (let i = 0, n = Math.floor(per / 2.5); i < n; i++) {
      const q = byWall(pc, 0.05, 0.8), [x, z] = q; if (nearOpen(pc, x, z, 0.6) || outside(x, z)) continue;
      const s = r(0.1, 0.3); things.push({ k: 'rubble', x, y: floorAt(pc, x, z) + s * 0.25, z, s, ry: r(0, 6.3), seed: Math.floor(r(1, 60)) });
    }
    // glowing fungus on the walls, low
    for (let i = 0, n = pc.tunnel ? Math.floor(long / 10) : 2 + Math.floor(area / 120) + (pc === big ? 2 : 0); i < n; i++) {
      const q = byWall(pc, -OFF + 0.02, -OFF + 0.03), [x, z, ix, iz] = q; if (nearOpen(pc, x, z, 0.8) || outside(x, z)) continue;
      const y = floorAt(pc, x, z) + r(0.35, 1.5), at = place(pc, x, y, z, T, [0, 0, 0]);
      const caps = []; for (let k = 0, m = Math.floor(r(5, 10)); k < m; k++) caps.push([r(-0.45, 0.45), r(-0.3, 0.35), r(0.05, 0.13)]);
      things.push({ k: 'fungus', x: at[0], y: at[1], z: at[2], ix, iz, caps });
      glow.push({ x: at[0] + ix * 0.55, y: at[1] + 0.35, z: at[2] + iz * 0.55, w: (pc === big ? 3 : pc.tunnel ? 0.5 : 1) * area });
    }
    if (pc.tunnel) {
      // a web across the roof of a high tunnel, now and then
      if (pc.h >= 3.2) for (let t = 4.5; t < long - 3; t += r(7, 11)) {
        const lx = wx >= wz, x = lx ? W.x0 + t : (W.x0 + W.x1) / 2, z = lx ? (W.z0 + W.z1) / 2 : W.z0 + t;
        if (outside(x, z) || nearOpen(pc, x, z, 1.5)) continue;
        const f = floorAt(pc, x, z), top = roofAt(pc, x, z) + 0.1, hw = Math.min(wx, wz) / 2 + OFF * 0.7;
        if (top - f < 3) continue;
        things.push({ k: 'curtain', x, z, lx, hw, top, low: f + 2.45 });
      }
      continue;
    }
    // the spiders': egg sacs by the walls, bundles hanging, webs in the upper corners, bones
    for (let i = 0, got = 0, n = isNest ? 16 : pc === big ? 6 : isWeb ? 3 : isBone ? 1 : 2; i < n * 4 && got < n; i++) {
      const q = byWall(pc, 0.7, isNest ? Math.min(wx, wz) * 0.32 : 1.1), [x, z] = q; if (nearOpen(pc, x, z, 2.2)) continue;
      if (solids.some(s => Math.hypot(s[0] - x, s[1] - z) < 1.9)) continue;   // room to walk between two
      const f = floorAt(pc, x, z), eggs = []; for (let k = 0, m = Math.floor(r(5, isNest ? 14 : 10)); k < m; k++) { const s = r(0.11, 0.24); eggs.push([r(-0.42, 0.42), s * 0.8 + (k > 5 ? r(0.1, 0.3) : 0), r(-0.42, 0.42), s]); }
      things.push({ k: 'eggs', x, y: f, z, eggs }); got++;
      solids.push([x, z, 0.5, 0.5, 0, 0.7, f, f + 0.7]);
    }
    for (let i = 0, n = isWeb ? 12 : Math.min(8, Math.floor(area / 40) + (pc === big ? 3 : 0)); i < n; i++) {
      const [x, z] = rnd(0.9), f = floorAt(pc, x, z), top = roofAt(pc, x, z), len = r(0.9, 1.4), thread = r(0.5, 1.4);
      if (top - thread - len >= f + 2.3) { things.push({ k: 'bundle', x, top: top + 0.1, z, len, thread, ry: r(0, 6.3) }); continue; }
      // (a low room: no room over the heads; there the wrapped ones stand by the wall)
      const q = byWall(pc, 0.4, 0.7), [sx, sz] = q, sf = floorAt(pc, sx, sz), sl = r(1.2, 1.7);
      if (nearOpen(pc, sx, sz, 2.2) || solids.some(s => Math.hypot(s[0] - sx, s[1] - sz) < 1.2)) continue;
      things.push({ k: 'bundle', x: sx, z: sz, len: sl, ry: r(0, 6.3), foot: sf, lean: [q[2], q[3]] });
      solids.push([sx, sz, 0.3, 0.3, 0, sl, sf, sf + sl]);
    }
    for (const cx of [0, 1]) for (const cz of [0, 1]) {
      if (r() < (isWeb || pc === big ? 0 : isNest ? 0.1 : 0.4)) continue;
      const x = cx ? pc.p.x1 : pc.p.x0, z = cz ? pc.p.z1 : pc.p.z0, s = Math.min(r(1.6, 2.7), wx * 0.35, wz * 0.35, pc.h * 0.45);
      if (nearOpen(pc, x + (cx ? -s : s), z, 0.3) || nearOpen(pc, x, z + (cz ? -s : s), 0.3)) continue;
      things.push({ k: 'corner', pc, x, z, dx: cx ? -1 : 1, dz: cz ? -1 : 1, s });
    }
    // webs hung from the roof before the walls (the webs' chamber is full of them)
    for (let i = 0, got = 0, n = isWeb ? 10 : isNest ? 3 : pc === big ? 4 : 1; i < n * 4 && got < n; i++) {
      const q = byWall(pc, 0.5, isWeb ? 3.5 : 1.4), [x, z, ix] = q, f = floorAt(pc, x, z), top = roofAt(pc, x, z) + 0.1;
      if (top - f < 3 || nearOpen(pc, x, z, 1.2)) continue;
      const hw = Math.min(r(1.2, 2.4), (ix ? Math.min(z - W.z0, W.z1 - z) : Math.min(x - W.x0, W.x1 - x)) + OFF * 0.5);
      if (hw > 0.8) { things.push({ k: 'curtain', x, z, lx: !!ix, hw, top, low: Math.max(f + 2.4, top - hw * 1.2) }); got++; }
    }
    for (let i = 0, n = isBone ? 14 : 1 + Math.floor(area / 150) + (pc === big ? 3 : 0); i < n; i++) {
      const q = byWall(pc, 0.4, isBone ? Math.min(wx, wz) * 0.4 : 1.6), [x, z] = q; if (nearOpen(pc, x, z, 1.2)) continue;
      const bones = []; for (let k = 0, m = Math.floor(r(4, 8)); k < m; k++) bones.push([r(-0.5, 0.5), r(-0.5, 0.5), r(0, 3.14), r(0.25, 0.5)]);
      things.push({ k: 'bones', x, y: floorAt(pc, x, z), z, bones, skull: r() < 0.7, ry: r(0, 6.3) });
    }
  }
  // the great web: before the wall of the largest room that lies farthest from its ways in
  if (big) {
    const W = big.w; let ax = 0, az = 0;
    for (const o of big.open) { const m = (o.a + o.b) / 2; if (o.ax === 'x') { ax += big.p[o.side]; az += m; } else { ax += m; az += big.p[o.side]; } }
    const n = big.open.length || 1, mx = big.open.length ? ax / n : (W.x0 + W.x1) / 2, mz = big.open.length ? az / n : W.z0;
    let best = null;
    for (const d of SIDES) { if (big.open.some(o => o.side === d.s)) continue; const dist = Math.abs((d.ax === 'x' ? mx : mz) - W[d.s]); if (!best || dist > best.dist) best = { d, dist }; }
    if (best) {
      const d = best.d, span = d.ax === 'x' ? W.z1 - W.z0 : W.x1 - W.x0, mid = d.ax === 'x' ? (W.z0 + W.z1) / 2 : (W.x0 + W.x1) / 2, w = W[d.s] - d.sign * 0.7;
      const x = d.ax === 'x' ? w : mid, z = d.ax === 'x' ? mid : w, f = floorAt(big, x, z);
      things.push({ k: 'great', x, z, ax: d.ax, hw: span * 0.38, lo: f + 0.5, hi: f + Math.min(big.h * 0.86, big.h - 0.5), sign: -d.sign });
    }
  }
  glow.sort((a, b) => b.w - a.w);
  const lamps = []; for (const g of glow) { if (lamps.length >= 4) break; if (lamps.every(l => Math.hypot(l.x - g.x, l.z - g.z) > 9)) lamps.push(g); }
  return { things, solids, lamps };
}

// ---- the mouth ---------------------------------------------------------------------------------------------------------
function mouthPlan(c) {
  const H = c.hole; if (!H) return null;
  const { ps, T } = c, r = rng(977), rocks = [], solids = [];
  const M = ps.find(q => q.w.x0 < H[2] && q.w.x1 > H[0] && q.w.z0 < H[3] && q.w.z1 > H[1] && !q.flat) || ps.find(q => q.w.x0 < H[2] && q.w.x1 > H[0] && q.w.z0 < H[3] && q.w.z1 > H[1]);
  let ax, sign;   // the way down goes along ax, towards sign
  if (M && !M.flat) { ax = M.along; sign = M.ya > M.yb ? 1 : -1; }
  else { const a = (Number(c.mouth.dir) || 0) * Math.PI / 180, io = c.mouth.into, cx = io ? io[0] : Math.sin(a), cz = io ? io[1] : Math.cos(a); /* dir: 0 = +z, 90 = +x */ ax = Math.abs(cx) >= Math.abs(cz) ? 'x' : 'z'; sign = (ax === 'x' ? cx : cz) >= 0 ? 1 : -1; }
  const u0 = ax === 'x' ? H[0] : H[1], u1 = ax === 'x' ? H[2] : H[3], v0 = ax === 'x' ? H[1] : H[0], v1 = ax === 'x' ? H[3] : H[2];
  const xz = (u, v) => (ax === 'x' ? [u, v] : [v, u]);
  const rock = (u, v, s, flat = 0.85, wide = 1.25, solid = true, lift = -0.18) => {
    const [x, z] = xz(u, v), g = T.ground.height(x, z);
    rocks.push({ x, y: g + lift * s, z, sx: s * wide, sy: s * flat, sz: s, ry: r(0, 6.3), seed: Math.floor(r(1, 90)) });
    if (solid) solids.push([x, z, s * 0.75, s * 0.75, 0, s + 0.6, g - 0.4, g + s + 0.4]);
  };
  // along both sides of the cut
  // (a rim of rocks, close: nobody steps off the land's edge down onto the way; what stops one is one long piece a side)
  const uin = sign > 0 ? u0 : u1, uend = sign > 0 ? u1 : u0, vm = (v0 + v1) / 2, hw = (v1 - v0) / 2;
  for (const side of [-1, 1]) {
    let glo = 1e9, ghi = -1e9;
    for (let u = u0 + 0.3; u < u1 + 0.4; u += r(0.75, 1.05)) {
      const s = r(0.55, 0.85) * (0.6 + 0.4 * sm(0, 3, Math.abs(u - uin))), v = (side < 0 ? v0 : v1) + side * (0.3 + s * 0.3), [x, z] = xz(u, v), g = T.ground.height(x, z);
      rock(u, v, s, r(0.8, 1.1), 1.25, false); glo = Math.min(glo, g); ghi = Math.max(ghi, g);
    }
    const v = (side < 0 ? v0 : v1) + side * 0.75, hu = (u1 - u0) / 2 + 0.3, [x, z] = xz((u0 + u1) / 2, v);
    solids.push(ax === 'x' ? [x, z, hu, 0.65, 0, ghi - glo + 1.8, glo - 0.5, ghi + 1.3] : [x, z, 0.65, hu, 0, ghi - glo + 1.8, glo - 0.5, ghi + 1.3]);
  }
  // beside where one walks in
  for (const side of [-1, 1]) rock(uin - sign * 0.3, (side < 0 ? v0 : v1) + side * 0.7, r(0.5, 0.8));
  // over where the way goes under: a slab across, a lip hanging out over the cut, rocks behind it
  const [ex, ez] = xz(uend + sign * 0.7, vm), [lx, lz] = xz(uend - sign * 0.75, vm), ge = T.ground.height(ex, ez);
  const slab = { x: ex, y: ge + 0.1, z: ez, a: hw + 1.5, b: 0.8, c: 1.6, ax }, lip = { x: lx, y: T.ground.height(lx, lz) + 0.5, z: lz, a: hw + 1.0, b: 0.5, c: 1.5, ax };
  solids.push(ax === 'x' ? [ex, ez, 1.3, hw + 1.2, 0, 1.6, ge - 0.4, ge + 1.6] : [ex, ez, hw + 1.2, 1.3, 0, 1.6, ge - 0.4, ge + 1.6]);
  for (let i = 0; i < 4; i++) rock(uend + sign * r(1.6, 2.6), vm + r(-hw - 1, hw + 1), r(0.6, 1.1), 0.9, 1.2, true);
  for (let i = 0; i < 3; i++) rock(uend + sign * r(0.2, 1.0), vm + r(-hw, hw), r(0.4, 0.7), 0.8, 1.2, false, 1.0);   // on the slab
  // roots from the lip's edge down into the cut
  const roots = [];
  for (let i = 0, n = Math.max(4, Math.round(hw * 2.2)); i < n; i++) {
    const v = vm + (hw + 0.5) * ((i + 0.5) / n * 2 - 1) + r(-0.15, 0.15), u = uend - sign * r(1.3, 1.9), [x, z] = xz(u, v), g = T.ground.height(x, z);
    const edge = Math.abs(v - vm) > hw - 0.5, len = edge ? r(1.2, 2.2) : r(0.4, 0.9);   // long only at the sides: the middle stays free for heads
    roots.push({ x, y: g + 0.35, z, len, bx: r(-0.25, 0.25), bz: r(-0.25, 0.25), r: r(0.018, 0.04) });
  }
  const pad = 2.4;
  return { rocks, solids, slab, lip, roots, bare: [(H[0] + H[2]) / 2, (H[1] + H[3]) / 2, (H[2] - H[0]) / 2 + pad, (H[3] - H[1]) / 2 + pad, 0] };
}

// ---- built -----------------------------------------------------------------------------------------------------------
function materials(contentBase) {
  const browser = typeof document !== 'undefined';
  let c = null, n = null;
  if (browser) {
    const L = new THREE.TextureLoader(), G = `${contentBase}/core/assets/ground`;
    c = L.load(`${G}/rock_color.webp`); n = L.load(`${G}/rock_normal.webp`);
    for (const t of [c, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
    c.colorSpace = THREE.SRGBColorSpace;
  }
  const fan = webTexture('fan'), orb = webTexture('orb');
  return {
    rock: new THREE.MeshStandardMaterial({ map: c, normalMap: n, color: 0x6c7276, roughness: 0.6, envMapIntensity: 0.25 }),   // the land's rock, darker, damp
    rockOut: new THREE.MeshStandardMaterial({ map: c, normalMap: n, color: 0xb9b8b0, roughness: 0.95 }),
    shell: new THREE.MeshBasicMaterial({ color: 0x020303, fog: false }),
    silk: new THREE.MeshStandardMaterial({ color: 0xd8d5c6, roughness: 0.85, emissive: 0x12120f }),
    bone: new THREE.MeshStandardMaterial({ color: 0xcfc8b4, roughness: 0.8 }),
    fungus: new THREE.MeshStandardMaterial({ color: 0x1c3b37, emissive: 0x3fe0c0, emissiveIntensity: 1.5, roughness: 0.7 }),
    root: new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1 }),
    fan: webMaterial(fan), orb: webMaterial(orb),
  };
}

function build(c) {
  const { ps, T } = c, M = c.M || (c.M = materials(c.contentBase)), B = bins(), group = new THREE.Group(), tmp = [0, 0, 0];
  const mesh = (g, m, shadow = false) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = shadow; o.frustumCulled = false; group.add(o); return o; };
  mesh(skin(ps, T, true), M.shell).renderOrder = -1;
  B.b.rock = [skin(ps, T, false)];
  const egg = new THREE.IcosahedronGeometry(1, 1), cap = new THREE.SphereGeometry(1, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), ball = new THREE.IcosahedronGeometry(1, 0);
  const cocoon = new THREE.SphereGeometry(1, 8, 6), webs = { fan: [], orb: [] };
  const thread = (x0, y0, z0, x1, y1, z1, rad = 0.012) => {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dx, dy, dz); if (len < 0.05) return;
    const g = new THREE.CylinderGeometry(rad, rad, len, 4, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len)));
    B.put('silk', g, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  };
  for (const t of c.deco.things) {
    if (t.k === 'hang') B.put('rock', spikeG(t.len, t.r, t.s, true), t.x, t.y, t.z);
    else if (t.k === 'stand') B.put('rock', spikeG(t.len, t.r, t.s, false), t.x, t.y, t.z);
    else if (t.k === 'rubble') B.put('rock', rockG(t.seed, 1, 1.2, 0.7, 1), t.x, t.y, t.z, t.ry, t.s);
    else if (t.k === 'fungus') {
      const px = -t.iz, pz = t.ix;   // along the wall
      for (const [u, v, s] of t.caps) { const g = cap.clone(); g.scale(s, s * 0.6, s); g.rotateX(-0.5); B.put('fungus', g, t.x + px * u + t.ix * 0.03, t.y + v, t.z + pz * u + t.iz * 0.03, Math.atan2(t.ix, t.iz)); }
    } else if (t.k === 'eggs') {
      for (const [dx, dy, dz, s] of t.eggs) { const g = egg.clone(); g.scale(s, s * 1.25, s); B.put('silk', g, t.x + dx, t.y + dy, t.z + dz, dx * 3); }
    } else if (t.k === 'bundle') {
      const g = cocoon.clone(); g.scale(0.26, t.len / 2, 0.26);
      if (t.foot != null) { B.put('silk', g, t.x, t.foot + t.len / 2 - 0.06, t.z, 0, 1, t.lean[1] * -0.12, t.lean[0] * 0.12); thread(t.x, t.foot + t.len - 0.1, t.z, t.x - t.lean[0] * 0.75, t.foot + t.len + 0.5, t.z - t.lean[1] * 0.75, 0.014); continue; }
      const y = t.top - t.thread - t.len / 2;
      B.put('silk', g, t.x, y, t.z, t.ry, 1, 0.08, 0.05); thread(t.x, t.top, t.z, t.x, y + t.len / 2 - 0.05, t.z, 0.014);
    } else if (t.k === 'bones') {
      const cs = Math.cos(t.ry), sn = Math.sin(t.ry);
      for (const [dx, dz, a, len] of t.bones) {
        const g = mergeGeometries([loose(new THREE.CylinderGeometry(0.022, 0.022, len, 5, 1)), ...[-1, 1].map(e => { const k = ball.clone(); k.scale(0.045, 0.04, 0.045); k.translate(0, e * len / 2, 0); return loose(k); })]);
        g.rotateZ(Math.PI / 2); B.put('bone', g, t.x + dx * cs - dz * sn, t.y + 0.035, t.z + dx * sn + dz * cs, a);
      }
      for (let i = 0; i < 4; i++) { const g = new THREE.TorusGeometry(0.15, 0.012, 4, 8, Math.PI); B.put('bone', g, t.x + cs * 0.2 + sn * (i * 0.09 - 0.14), t.y + 0.01, t.z + sn * 0.2 - cs * (i * 0.09 - 0.14), t.ry + 0.1 * i); }
      if (t.skull) { const g = mergeGeometries([(() => { const k = new THREE.IcosahedronGeometry(1, 1); k.scale(0.1, 0.11, 0.125); return loose(k); })(), (() => { const k = new THREE.BoxGeometry(0.11, 0.06, 0.09); k.translate(0, -0.075, 0.07); return loose(k); })()]); B.put('bone', g, t.x - cs * 0.3, t.y + 0.1, t.z - sn * 0.3, t.ry + 1); }
    } else if (t.k === 'corner') {
      // across an upper corner: from a point down in the corner up to the roof along both walls
      const pc = t.pc, f = floorAt(pc, t.x + t.dx, t.z + t.dz), top = f + pc.h;
      const a = place(pc, t.x + t.dx * t.s, top - 0.05, t.z, T, [0, 0, 0]), b = place(pc, t.x, top - 0.05, t.z + t.dz * t.s, T, [0, 0, 0]), q = place(pc, t.x, top - t.s * 1.15, t.z, T, [0, 0, 0]);
      const m = place(pc, t.x + t.dx * t.s * 0.55, top - 0.05, t.z + t.dz * t.s * 0.55, T, tmp);
      a[1] -= 0.12; b[1] -= 0.12; q[0] += t.dx * 0.1; q[2] += t.dz * 0.1;
      webs.fan.push(webG([a, [m[0], m[1] - 0.12, m[2]], b, q], [[0, 1], [0.5, 1], [1, 1], [0.5, 0]], t.dx, t.dz));
    } else if (t.k === 'curtain') {
      const p = (s, y) => (t.lx ? [t.x, y, t.z + s * t.hw] : [t.x + s * t.hw, y, t.z]);
      webs.fan.push(webG([p(-1, t.top), p(0, t.top), p(1, t.top), p(0, t.low)], [[0, 1], [0.5, 1], [1, 1], [0.5, 0]], t.lx ? 1 : 0, t.lx ? 0 : 1));
    } else if (t.k === 'great') {
      const p = (s, y) => (t.ax === 'x' ? [t.x, y, t.z + s * t.hw] : [t.x + s * t.hw, y, t.z]), nx = t.ax === 'x' ? t.sign : 0, nz = t.ax === 'x' ? 0 : t.sign;
      const P = [p(-1, t.lo), p(1, t.lo), p(1, t.hi), p(-1, t.hi)];
      webs.orb.push(webG(P, [[0, 0], [1, 0], [1, 1], [0, 1]], nx, nz));
      for (const [s, y, oy] of [[-1, t.lo, -0.45], [1, t.lo, -0.45], [1, t.hi, 0.6], [-1, t.hi, 0.6], [-1, (t.lo + t.hi) / 2, 0], [1, (t.lo + t.hi) / 2, 0]]) {   // what holds it
        const q = p(s, y), e = p(s * 1.32, y + oy); thread(q[0], q[1], q[2], e[0] - nx * 0.6, e[1], e[2] - nz * 0.6, 0.016);
      }
    }
  }
  const out = {};
  for (const [k, list] of Object.entries(B.b)) { if (!list.length) continue; const g = list.length > 1 ? mergeGeometries(list.map(loose)) : list[0]; if (g) out[k] = mesh(g, M[k]); }
  for (const k of ['fan', 'orb']) if (webs[k].length) { const o = mesh(mergeGeometries(webs[k]), M[k]); o.renderOrder = 2; }
  // the mouth: rocks about the cut (these lie in the daylight: they throw and take shadows)
  if (c.portal) {
    const P = bins(), R = bins(), mp = c.portal;
    for (const q of mp.rocks) P.put('r', rockG(q.seed, 2, q.sx, q.sy, q.sz), q.x, q.y, q.z, q.ry);
    for (const s of [mp.slab, mp.lip]) P.put('r', rockG(s === mp.lip ? 31 : 17, 3, s.ax === 'x' ? s.c : s.a, s.b, s.ax === 'x' ? s.a : s.c), s.x, s.y, s.z);
    mesh(mergeGeometries(P.b.r.map(loose)), M.rockOut, true);
    for (const q of mp.roots) {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(q.x, q.y, q.z), new THREE.Vector3(q.x + q.bx * 0.4, q.y - q.len * 0.35, q.z + q.bz * 0.4), new THREE.Vector3(q.x + q.bx, q.y - q.len * 0.7, q.z + q.bz), new THREE.Vector3(q.x + q.bx * 0.7, q.y - q.len, q.z + q.bz * 0.8)]);
      R.put('t', new THREE.TubeGeometry(curve, 6, q.r, 5, false), 0, 0, 0);
    }
    if (R.b.t) mesh(mergeGeometries(R.b.t.map(loose)), M.root, true);
  }
  let tris = 0, calls = 0; group.traverse(o => { if (o.isMesh) { calls++; tris += o.geometry.attributes.position.count / 3; } });
  c.tris = Math.round(tris); c.calls = calls;
  return group;
}

// ---- the caves of the world; how far under the land one is ------------------------------------------------------------------
const caves = [];
let under = 0;

/** A place's cave, if it has one: planned now (what stops one beside the bake's solids goes into out.solids; where
 *  nothing grows into out.bare), built when one comes near. */
export function buildCave(p, ox, oz, contentBase, ground, scene, out = {}) {
  const cv = p && p.cave; if (!cv) return null;
  const ps = pieces(cv, ox, oz); if (!ps.length) return null;
  const mh = cv.mouth && Array.isArray(cv.mouth.hole) && cv.mouth.hole.length >= 4 ? cv.mouth.hole : null;
  const hole = mh ? [Math.min(mh[0], mh[2]) + ox, Math.min(mh[1], mh[3]) + oz, Math.max(mh[0], mh[2]) + ox, Math.max(mh[1], mh[3]) + oz] : null;
  const holes = (hole ? [hole] : []).concat((Array.isArray(p.holes) ? p.holes : []).filter(h => Array.isArray(h) && h.length >= 4).map(h => [Math.min(h[0], h[2]) + ox, Math.min(h[1], h[3]) + oz, Math.max(h[0], h[2]) + ox, Math.max(h[1], h[3]) + oz]));
  const T = { ground, inHole: (x, z, m = 0) => { for (const h of holes) if (x >= h[0] - m && z >= h[1] - m && x <= h[2] + m && z <= h[3] + m) return true; return false; } };
  const at = cv.mouth && Array.isArray(cv.mouth.at) ? [cv.mouth.at[0] + ox, cv.mouth.at[1] + oz] : hole ? [(hole[0] + hole[2]) / 2, (hole[1] + hole[3]) / 2] : [(ps[0].w.x0 + ps[0].w.x1) / 2, (ps[0].w.z0 + ps[0].w.z1) / 2];
  const c = { id: p.id, ps, T, hole, holes, hallId: cv.broodhall || null, nestId: cv.nest || null, mouth: { at, dir: cv.mouth ? cv.mouth.dir : 0, into: cv.mouth && Array.isArray(cv.mouth.into) ? cv.mouth.into : null }, contentBase, scene, group: null, lights: [], shown: false };
  c.deco = furnish(c); c.portal = mouthPlan(c);
  for (const s of c.deco.solids) out.solids && out.solids.push(s);
  if (c.portal) { for (const s of c.portal.solids) out.solids && out.solids.push(s); out.bare && out.bare.push(c.portal.bare); }
  // its lights are there from the start (dark until one is near): no material has to be made anew when the cave appears
  for (const l of c.deco.lamps) { const pl = new THREE.PointLight(0x58e0c0, 0, 15, 1.7); pl.position.set(l.x, l.y, l.z); if (scene) scene.add(pl); c.lights.push(pl); }
  caves.push(c);
  return c;
}

const within = (c, x, y, z) => { for (const q of c.ps) { if (x < q.p.x0 - 0.6 || x > q.p.x1 + 0.6 || z < q.p.z0 - 0.6 || z > q.p.z1 + 0.6) continue; const f = floorAt(q, x, z); if (y > f - 1 && y < f + q.h + 1.5) return true; } return false; };

export const underground = {
  /** 0 above the land .. 1 under it (as the eye has got used to it) */
  get k() { return under; },
  get caves() { return caves; },
  /** is this point in a cave (in one of its rooms or tunnels)? */
  inside(x, y, z) { return caves.some(c => within(c, x, y, z)); },
  /** each picture: eye = the camera's place; builds and shows the caves near, and says how far under the land the eye is */
  update(eye, dt = 0.016) {
    let want = 0;
    for (const c of caves) {
      const inside = within(c, eye.x, eye.y, eye.z), show = inside || Math.hypot(eye.x - c.mouth.at[0], eye.z - c.mouth.at[1]) < NEAR;
      if (show && !c.group) { try { c.group = build(c); c.scene && c.scene.add(c.group); } catch (e) { console.warn('cave', c.id, e); c.group = new THREE.Group(); } }
      if (show !== c.shown) { c.shown = show; if (c.group) c.group.visible = show; for (const l of c.lights) l.intensity = show ? 5 : 0; }
      if (inside) {
        let open = 1e9; for (const h of c.holes) open = Math.min(open, Math.hypot(Math.max(h[0] - eye.x, 0, eye.x - h[2]), Math.max(h[1] - eye.z, 0, eye.z - h[3])));   // (in the open cut one stands under the sky)
        want = Math.max(want, sm(0.4, 3.0, c.T.ground.height(eye.x, eye.z) - eye.y) * sm(0.3, 6, open));
      }
    }
    under += (want - under) * (1 - Math.exp(-Math.max(0, Math.min(0.2, dt)) / 0.45));
    if (Math.abs(want - under) < 0.002) under = want;
    return under;
  },
};

// (for checks outside the browser)
export const _test = { pieces, skin, furnish, mouthPlan, build, floorAt };
