// Wild boar (Sus scrofa, adult male) for LWQ. Pure three.js r170, everything built once from code.
// shape.js: the body as a distance field   mesher.js: field -> mesh   rig.js: bones + skin weights
// anim.js: the six clips   model.js (this): small parts, bristle cards, textures, materials, instances.
import * as THREE from 'three';
import { makeSDF, bodyColor, headToWorld, EYE, sstep, HY, HZ, ESY, ESZ, ETY, ETZ } from './shape.js';
import { axis, surfaceNets } from './mesher.js';
import { BONES, BI, NB, skinMesh, skinAt } from './rig.js';
import { buildClips, SPEED } from './anim.js';

export const info = { task: 'BOAR', speeds: { walk: SPEED.walk, run: SPEED.run } };

const PI = Math.PI;
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const bone = (n, w = 1) => ({ si: [BI[n], 0, 0, 0], sw: [w, 0, 0, 0] });
const bone2 = (a, b, w) => ({ si: [BI[a], BI[b], 0, 0], sw: [1 - w, w, 0, 0] });

// ---- a growing mesh ----------------------------------------------------------------------------------------
class MB {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.si = []; this.sw = []; this.i = []; }
  get nv() { return this.p.length / 3; }
  vert(p, c, uv, sk, n) {
    this.p.push(p[0], p[1], p[2]); this.c.push(c[0], c[1], c[2], c.length > 3 ? c[3] : 1); this.uv.push(uv[0], uv[1]);
    this.si.push(sk.si[0], sk.si[1], sk.si[2], sk.si[3]); this.sw.push(sk.sw[0], sk.sw[1], sk.sw[2], sk.sw[3]);
    if (n) this.n.push(n[0], n[1], n[2]); else this.n.push(0, 0, 0);
    return this.nv - 1;
  }
  fn(a, b, c) {
    const p = this.p, ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2], vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  }
  triDir(a, b, c, d) { const n = this.fn(a, b, c); if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0) this.i.push(a, c, b); else this.i.push(a, b, c); }
  triFrom(a, b, c, o) { const p = this.p; this.triDir(a, b, c, [(p[a * 3] + p[b * 3] + p[c * 3]) / 3 - o[0], (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3 - o[1], (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3 - o[2]]); }
  // smooth normals for the vertices from v0 on, from the triangles from i0 on
  normals(v0, i0) {
    const n = this.n;
    for (let v = v0 * 3; v < n.length; v++) n[v] = 0;
    for (let t = i0; t < this.i.length; t += 3) { const a = this.i[t], b = this.i[t + 1], c = this.i[t + 2], f = this.fn(a, b, c); for (const v of [a, b, c]) { n[v * 3] += f[0]; n[v * 3 + 1] += f[1]; n[v * 3 + 2] += f[2]; } }
    for (let v = v0; v < this.nv; v++) { const l = Math.hypot(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]) || 1; n[v * 3] /= l; n[v * 3 + 1] /= l; n[v * 3 + 2] /= l; }
  }
  // the left-side part from v0/i0 on, once more on the right
  mirror(v0, i0) {
    const nv = this.nv, ni = this.i.length, d = nv - v0;
    for (let v = v0; v < nv; v++) {
      this.p.push(-this.p[v * 3], this.p[v * 3 + 1], this.p[v * 3 + 2]); this.n.push(-this.n[v * 3], this.n[v * 3 + 1], this.n[v * 3 + 2]);
      this.c.push(this.c[v * 4], this.c[v * 4 + 1], this.c[v * 4 + 2], this.c[v * 4 + 3]); this.uv.push(this.uv[v * 2], this.uv[v * 2 + 1]);
      for (let k = 0; k < 4; k++) { this.si.push(MIRROR[this.si[v * 4 + k]]); this.sw.push(this.sw[v * 4 + k]); }
    }
    for (let t = i0; t < ni; t += 3) this.i.push(this.i[t] + d, this.i[t + 2] + d, this.i[t + 1] + d);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.nv > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0.1), 1.5); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1.2, -0.1, -1.4), new THREE.Vector3(1.2, 1.3, 1.6));
    return g;
  }
}
const MIRROR = BONES.map((b, i) => { const n = b[0]; return n.endsWith('_L') ? BI[n.slice(0, -1) + 'R'] : n.endsWith('_R') ? BI[n.slice(0, -1) + 'L'] : i; });

// ---- the body: field mesh + colour + uv + weights ------------------------------------------------------------------
function addBody(mb, M, far) {
  const { pos, nor, idx, nv } = M, { si, sw } = skinMesh(pos, idx, nv, 2), c = [0, 0, 0, 0], map = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const x0 = pos[idx[t] * 3], x1 = pos[idx[t + 1] * 3], x2 = pos[idx[t + 2] * 3];
    const cy = (pos[idx[t] * 3 + 1] + pos[idx[t + 1] * 3 + 1] + pos[idx[t + 2] * 3 + 1]) / 3, cz = (pos[idx[t] * 3 + 2] + pos[idx[t + 1] * 3 + 2] + pos[idx[t + 2] * 3 + 2]) / 3, acx = Math.abs(x0 + x1 + x2) / 3, reg = cy < 0.345 && acx > 0.045 && (Math.abs(cz - 0.26) < 0.10 || cz < -0.40) ? 1 : cy < (cz < 0.42 ? 0.62 : 0.62 - (cz - 0.42) * 0.36) && Math.min(x0, x1, x2) < 0 && Math.max(x0, x1, x2) > 0 ? 2 : 0;   // 1 = leg mapping, 2 = across the seam under the belly
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k], key = v * 3 + reg; let o = map.get(key);
      if (o === undefined) {
        const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], ax = Math.abs(x); let uu, vv;
        if (reg === 1) {
          const fr = z > 0, xl = fr ? 0.11 : 0.115, za = fr ? 0.262 : (y > 0.255 ? -0.54 + (y - 0.255) / 0.165 * 0.2 : -0.53);
          uu = Math.abs(Math.atan2(ax - xl, z - za)) / PI; vv = y * 3.5 + 0.37;
        } else { const yc = z < 0.42 ? 0.62 : 0.62 - (z - 0.42) * 0.36; uu = Math.atan2(x, y - yc) / PI * 3 + (reg === 2 && x < 0 ? 6 : 0); vv = z * 3.5; }
        bodyColor(x, y, z, nor[v * 3 + 1], c, far);
        o = mb.vert([x, y, z], c, [uu, vv], { si: si.subarray(v * 4, v * 4 + 4), sw: sw.subarray(v * 4, v * 4 + 4) }, [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]]);
        map.set(key, o);
      }
      mb.i.push(o);
    }
  }
}

// ---- small parts (built on the left, mirrored) ---------------------------------------------------------------------
function catmull(P, n) {   // P: [[x,y,z,r]...] -> n+1 samples
  const out = [], m = P.length - 1;
  for (let q = 0; q <= n; q++) {
    const f = q / n * m, i = Math.min(m - 1, Math.floor(f)), u = f - i, a = P[Math.max(i - 1, 0)], b = P[i], c = P[i + 1], d = P[Math.min(i + 2, m)], u2 = u * u, u3 = u2 * u;
    out.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u2 + (3 * b[k] - 3 * c[k] + d[k] - a[k]) * u3)));
  }
  return out;
}
// a tapered tube along a path, closed with a point
function tube(mb, path, sides, colFn, skFn, up) {
  const v0 = mb.nv, i0 = mb.i.length, rings = [], n = path.length;
  for (let i = 0; i < n - 1; i++) {
    const p = path[i], a = path[Math.max(i - 1, 0)], b = path[i + 1], T = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    let N = norm(cross(up, T)); const Bv = cross(T, N), ring = [];
    for (let s = 0; s < sides; s++) { const an = s / sides * 2 * PI, cs = Math.cos(an) * p[3], sn = Math.sin(an) * p[3], q = [p[0] + N[0] * cs + Bv[0] * sn, p[1] + N[1] * cs + Bv[1] * sn, p[2] + N[2] * cs + Bv[2] * sn]; ring.push(mb.vert(q, colFn(i / (n - 1), q), [q[0] * 4 + i * 0.1, q[1] * 4 + s * 0.05], skFn(q, i / (n - 1)))); }
    rings.push(ring);
  }
  const tp = path[n - 1], tip = mb.vert(tp, colFn(1, tp), [0.5, 0.5], skFn(tp, 1));
  for (let i = 0; i < rings.length; i++) for (let s = 0; s < sides; s++) {
    const a = rings[i][s], b = rings[i][(s + 1) % sides], o = path[i];
    if (i < rings.length - 1) { const c = rings[i + 1][s], d = rings[i + 1][(s + 1) % sides]; mb.triFrom(a, b, c, o); mb.triFrom(b, d, c, o); } else mb.triFrom(a, b, tip, o);
  }
  mb.normals(v0, i0);
}

function addEar(mb, nu, nvv) {
  const v0 = mb.nv, i0 = mb.i.length, base = headToWorld(0.074, 0.082, 0.035), dir = norm([0.36, 1, -0.22]);
  let front = norm([0.62, -0.05, 0.78]); const side = norm(cross(dir, front)); front = cross(side, dir);
  const L = 0.135, F = [], Bk = [], cOut = [0.040, 0.029, 0.021, 1], cIn = [0.085, 0.052, 0.045, 1];
  for (let j = 0; j <= nvv; j++) {
    const v = j / nvv * 0.97, w = 0.046 * Math.pow(Math.sin(PI * Math.pow(v * 0.9 + 0.1, 0.72)), 0.85) + 0.002, f = [], b = [];
    for (let i = 0; i <= nu; i++) {
      const u = i / nu * 2 - 1, cup = -0.55 * w * (1 - u * u) - 0.035 * v * v, al = L * v - 0.02;
      const p = [0, 1, 2].map(k => base[k] + dir[k] * al + side[k] * u * w + front[k] * cup), sk = bone2('head', 'ear_L', sstep(0.08, 0.5, v));
      const rim = i === 0 || i === nu || j === nvv, th = 0.004 + 0.013 * (1 - u * u) * Math.pow(1 - v, 0.6);
      const k = sstep(0, 0.25, v) * (1 - 0.5 * Math.abs(u));
      const ci = cOut.map((c, q) => c + (cIn[q] - c) * k * 0.9);
      f.push(mb.vert(p, rim ? cOut : ci, [0.3 + u * 0.1, v * 0.35], sk));
      b.push(rim ? f[i] : mb.vert([0, 1, 2].map(k2 => p[k2] - front[k2] * th), cOut, [0.6 + u * 0.1, v * 0.35], sk));
    }
    F.push(f); Bk.push(b);
  }
  const back = front.map(x => -x);
  for (let j = 0; j < nvv; j++) for (let i = 0; i < nu; i++) {
    mb.triDir(F[j][i], F[j][i + 1], F[j + 1][i], front); mb.triDir(F[j][i + 1], F[j + 1][i + 1], F[j + 1][i], front);
    mb.triDir(Bk[j][i], Bk[j][i + 1], Bk[j + 1][i], back); mb.triDir(Bk[j][i + 1], Bk[j + 1][i + 1], Bk[j + 1][i], back);
  }
  mb.normals(v0, i0); mb.mirror(v0, i0);
}

const HORN = [0.030, 0.026, 0.022, 0.38];
const TOE = [[0.002, -0.020], [0.013, -0.030], [0.026, -0.022], [0.031, 0.000], [0.027, 0.022], [0.015, 0.040], [0.005, 0.044], [0.002, 0.022]];
function addHoof(mb, cx, cz, fetZ, boneName) {
  const v0 = mb.nv, i0 = mb.i.length, sk = bone(boneName);
  for (const sg of [1, -1]) {
    const ctr = [cx + sg * 0.015, 0.025, cz + 0.004], R = [];
    for (const [y, sc, zs] of [[0, 0.93, 0], [0.006, 1, 0], [0.054, 0.74, -0.013]]) R.push(TOE.map(([dx, dz]) => mb.vert([cx + sg * (0.0025 + 0.012 + (dx - 0.012) * sc), y, cz + (dz + 0.006) * sc - 0.006 + zs], y > 0.03 ? [0.05, 0.043, 0.036, 0.45] : HORN, [dx * 8, y * 8], sk)));
    for (let r = 0; r < 2; r++) for (let s = 0; s < 8; s++) { const a = R[r][s], b = R[r][(s + 1) % 8], c = R[r + 1][s], d = R[r + 1][(s + 1) % 8]; mb.triFrom(a, b, c, ctr); mb.triFrom(b, d, c, ctr); }
    const w0 = mb.nv, wi = mb.i.length;
    for (const [r, y] of [[0, 0]]) {
      const cv = mb.vert([ctr[0], y, ctr[2]], HORN, [0, 0], sk, [0, r ? 1 : -1, 0]);
      const ring = R[r].map(v => mb.vert([mb.p[v * 3], y, mb.p[v * 3 + 2]], HORN, [0, 0], sk, [0, r ? 1 : -1, 0]));
      for (let s = 0; s < 8; s++) mb.triDir(cv, ring[s], ring[(s + 1) % 8], [0, r ? 1 : -1, 0]);
    }
    // the dew claw behind the fetlock
    const dir = norm([sg * 0.30, -0.80, -0.52]), o = [cx + sg * 0.019, 0.088, fetZ - 0.024];
    tubeSimple(mb, [[o[0] - dir[0] * 0.012, o[1] - dir[1] * 0.012, o[2] - dir[2] * 0.012, 0.011], [o[0] + dir[0] * 0.014, o[1] + dir[1] * 0.014, o[2] + dir[2] * 0.014, 0.0105], [o[0] + dir[0] * 0.030, o[1] + dir[1] * 0.030, o[2] + dir[2] * 0.030, 0.006], [o[0] + dir[0] * 0.038, o[1] + dir[1] * 0.038, o[2] + dir[2] * 0.038, 0]], 5, sk);
  }
  // wall normals smooth, caps keep theirs
  const keep = mb.n.slice();
  mb.normals(v0, i0);
  for (let v = v0; v < mb.nv; v++) if (keep[v * 3 + 1] === 1 || keep[v * 3 + 1] === -1) { mb.n[v * 3] = 0; mb.n[v * 3 + 1] = keep[v * 3 + 1]; mb.n[v * 3 + 2] = 0; }
  mb.mirror(v0, i0);
}
function tubeSimple(mb, path, sides, sk) { tube(mb, path, sides, () => HORN, () => sk, [1, 0, 0]); }

function addEye(mb, f) {
  // find the socket floor from outside, set the ball a little into it
  const at = x => { const p = headToWorld(x, EYE.t, EYE.s); return f(p[0], p[1], p[2]); };
  let x = 0.16; while (x > 0.03 && at(x) > 0) x -= 0.001;
  const C = headToWorld(x - 0.0045, EYE.t, EYE.s), r = 0.0125, ax = norm([1, 0.12, 0.30]), e1 = norm(cross([0, 1, 0], ax)), e2 = cross(ax, e1);
  const v0 = mb.nv, i0 = mb.i.length, sk = bone('head'), col = [0.010, 0.007, 0.005, 0];
  const P = (pol, az) => { const s = Math.sin(pol), c = Math.cos(pol), n = [0, 1, 2].map(k => ax[k] * c + (e1[k] * Math.cos(az) + e2[k] * Math.sin(az)) * s); return mb.vert([0, 1, 2].map(k => C[k] + n[k] * r), col, [0, 0], sk, n); };
  const pole = P(0, 0), rings = [0.55, 1.05, 1.6].map(pol => Array.from({ length: 8 }, (_, s) => P(pol, s / 8 * 2 * PI)));
  for (let s = 0; s < 8; s++) {
    mb.triFrom(pole, rings[0][s], rings[0][(s + 1) % 8], C);
    for (let q = 0; q < 2; q++) { const a = rings[q][s], b = rings[q][(s + 1) % 8], c = rings[q + 1][s], d = rings[q + 1][(s + 1) % 8]; mb.triFrom(a, b, c, C); mb.triFrom(b, d, c, C); }
  }
  mb.mirror(v0, i0);
}
function addNostril(mb, f) {
  const v0 = mb.nv, i0 = mb.i.length, sk = bone('snout'), col = [0.016, 0.009, 0.009, 0.15], n = [0, ESY, ESZ];
  const P = (x, t) => { let s = 0.56; for (; s > 0.44; s -= 0.0005) { const p = headToWorld(x, t, s); if (f(p[0], p[1], p[2]) < 0) break; } return mb.vert(headToWorld(x, t, s + 0.0016), col, [0, 0], sk, n); };
  const c = P(0.0165, 0.020), ring = Array.from({ length: 8 }, (_, k) => P(0.0165 + Math.cos(k / 8 * 2 * PI) * 0.0075 + Math.sin(k / 8 * 2 * PI) * 0.003, 0.020 + Math.sin(k / 8 * 2 * PI) * 0.0115));
  for (let k = 0; k < 8; k++) mb.triDir(c, ring[k], ring[(k + 1) % 8], n);
  mb.mirror(v0, i0);
}
function addTusks(mb, far) {
  const v0 = mb.nv, i0 = mb.i.length, sk = bone('head');
  const ivory = (u) => { const k = sstep(0.05, 0.6, u); return [0.30 + 0.38 * k, 0.24 + 0.36 * k, 0.14 + 0.30 * k, 0.30]; };
  const H = P => P.map(([x, t, s, r]) => [...headToWorld(x, t, s), r]);
  tube(mb, catmull(H([[0.036, -0.050, 0.368, 0.0105], [0.058, -0.036, 0.374, 0.0105], [0.071, -0.006, 0.368, 0.0085], [0.072, 0.026, 0.350, 0.0050], [0.066, 0.046, 0.328, 0.0]]), far ? 3 : 6), far ? 3 : 6, ivory, () => sk, [0, 0, 1]);
  if (!far) tube(mb, catmull(H([[0.040, -0.004, 0.338, 0.0085], [0.060, -0.014, 0.338, 0.0085], [0.072, -0.004, 0.330, 0.0060], [0.076, 0.014, 0.318, 0.0]]), 4), 5, ivory, () => sk, [0, 0, 1]);
  mb.mirror(v0, i0);
}
function addTail(mb, far) {
  const coat = [0.050, 0.036, 0.026, 1];
  const sk = (q) => { const y = q[1], h = sstep(0.685, 0.725, y), w2 = sstep(0.67, 0.59, y), w3 = sstep(0.58, 0.50, y), a = [h, (1 - h) * (1 - w2), (1 - h) * w2 * (1 - w3), (1 - h) * w2 * w3]; return { si: [BI.hips, BI.tail1, BI.tail2, BI.tail3], sw: a }; };
  tube(mb, catmull([[0, 0.725, -0.625, 0.020], [0, 0.705, -0.672, 0.016], [0, 0.63, -0.705, 0.012], [0, 0.54, -0.712, 0.009], [0, 0.46, -0.705, far ? 0.014 : 0.007], [0, far ? 0.36 : 0.43, -0.70, 0]], far ? 5 : 8), far ? 3 : 6, () => coat, sk, [1, 0, 0]);
}

// ---- bristle cards (second draw call, alpha test) --------------------------------------------------------------------
function addCards(cb, body, f) {
  const rnd = rng(77), surfY = (x, z) => { let a = 1.15, b = 0.55; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (f(x, m, z) > 0) a = m; else b = m; } return a; };
  const kfl = (z, k) => { for (let i = 0; i < k.length - 1; i++) if (z <= k[i + 1][0]) { const u = Math.max(0, (z - k[i][0]) / (k[i + 1][0] - k[i][0])); return k[i][1] + (k[i + 1][1] - k[i][1]) * u; } return k[k.length - 1][1]; };
  const maneH = z => kfl(z, [[-0.63, 0.015], [-0.5, 0.04], [-0.25, 0.055], [0.0, 0.09], [0.2, 0.135], [0.36, 0.125], [0.48, 0.09], [0.56, 0.05], [0.62, 0.02]]);
  const cBase = [0.040, 0.029, 0.021, 1], cTip = [0.120, 0.096, 0.074, 1];
  // the mane: five ribbons along the spine, fanned from upright to leaning far out, the bristles raked back
  const zs = []; for (let z = -0.63; z <= 0.641; z += 0.0423) zs.push(z);
  for (const [lean, x0, hk, uo] of [[0, 0, 1, 0], [0.42, 0.010, 0.93, 0.37], [-0.42, -0.010, 0.93, 0.71], [0.9, 0.022, 0.72, 0.19], [-0.9, -0.022, 0.72, 0.53]]) {
    let prev = null;
    for (const z of zs) {
      const yb = surfY(x0, z), h = maneH(z) * hk * (0.9 + 0.2 * rnd()), sk = skinAt(0, yb - 0.06, z), n = norm([Math.sin(lean) * 0.9, 1, -0.15]);
      const a = cb.vert([x0, yb - 0.014, z], cBase, [z / 0.55 + uo, 0.03], sk, n), b = cb.vert([x0 + Math.sin(lean) * h, yb + Math.cos(lean) * h, z - 0.45 * h], cTip, [z / 0.55 + uo - 0.05, 0.96], sk, n);
      if (prev) cb.i.push(prev[0], a, b, prev[0], b, prev[1]);
      prev = [a, b];
    }
  }
  // shaggy coat: cards lying back over flanks, neck, cheeks and upper legs
  const p = body.p, nn = body.n, idx = body.i, col = body.c, cum = [], tris = [];
  let tot = 0;
  for (let t = 0; t < body.bodyTris * 3; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (col[a * 4 + 3] < 0.99 || col[b * 4 + 3] < 0.99) continue;
    const y = p[a * 3 + 1], z = p[a * 3 + 2]; if (y < 0.16 || (z > 0.4 && (y - HY) * ESY + (z - HZ) * ESZ > 0.17)) continue;
    const fnv = body.fn(a, b, c); tot += Math.hypot(fnv[0], fnv[1], fnv[2]) * (y < 0.36 ? 0.5 : 1); cum.push(tot); tris.push(t);
  }
  const N = 200;
  for (let k = 0; k < N; k++) {
    const r = (k + rnd()) / N * tot; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    const t = tris[lo], a = idx[t], b = idx[t + 1], c = idx[t + 2]; let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, B = [0, 1, 2].map(q => p[a * 3 + q] * w + p[b * 3 + q] * u + p[c * 3 + q] * v), Nn = norm([0, 1, 2].map(q => nn[a * 3 + q] * w + nn[b * 3 + q] * u + nn[c * 3 + q] * v));
    const head = B[2] > 0.46, leg = B[1] < 0.36, sgx = B[0] < 0 ? -1 : 1;
    const Fl = leg ? [0, -1, -0.12] : head ? [sgx * 0.15, -0.2 - ESY, -ESZ] : [sgx * 0.05, -0.42 - 0.5 * Math.max(0, 0.6 - B[1]), -1];
    const dn = Fl[0] * Nn[0] + Fl[1] * Nn[1] + Fl[2] * Nn[2]; let D = [Fl[0] - Nn[0] * dn, Fl[1] - Nn[1] * dn, Fl[2] - Nn[2] * dn];
    if (Math.hypot(D[0], D[1], D[2]) < 0.25) continue; D = norm(D);
    const S = cross(Nn, D), len = (head || leg ? 0.035 : 0.06) * (0.8 + 0.7 * rnd()), wd = (head || leg ? 0.022 : 0.034) * (0.8 + 0.5 * rnd()), tilt = 0.30 + 0.2 * rnd();
    const ct = Math.cos(tilt) * len, st = Math.sin(tilt) * len, sk = { si: body.si.slice(a * 4, a * 4 + 4), sw: body.sw.slice(a * 4, a * 4 + 4) };
    const cb0 = [col[a * 4], col[a * 4 + 1], col[a * 4 + 2], 1], ct0 = [cb0[0] * 1.3 + 0.008, cb0[1] * 1.3 + 0.007, cb0[2] * 1.3 + 0.006, 1], u0 = rnd(), du = wd * 2 / 0.55;
    const nC = norm([Nn[0] + D[0] * 0.2, Nn[1] + D[1] * 0.2 + 0.15, Nn[2] + D[2] * 0.2]);
    const q = (s, al, up) => [0, 1, 2].map(i => B[i] + S[i] * s * wd + D[i] * al + Nn[i] * up);
    const v0 = cb.vert(q(-1, -0.012, -0.005), cb0, [u0, 0.05], sk, nC), v1 = cb.vert(q(1, -0.012, -0.005), cb0, [u0 + du, 0.05], sk, nC);
    const v2 = cb.vert(q(1.15, ct, st), ct0, [u0 + du, 0.96], sk, nC), v3 = cb.vert(q(-1.15, ct, st), ct0, [u0, 0.96], sk, nC);
    cb.i.push(v0, v1, v2, v0, v2, v3);
  }
  // tail tuft
  for (let k = 0; k < 3; k++) {
    const an = k / 3 * PI + 0.3, dx = Math.cos(an) * 0.032, dz = Math.sin(an) * 0.032, sk = bone('tail3'), n = norm([Math.sin(an), 0.2, -Math.cos(an)]), u0 = rnd();
    const a = cb.vert([-dx * 0.4, 0.475, -0.705 - dz * 0.4], cBase, [u0, 0.03], sk, n), b = cb.vert([dx * 0.4, 0.475, -0.705 + dz * 0.4], cBase, [u0 + 0.09, 0.03], sk, n);
    const c = cb.vert([dx, 0.335, -0.70 + dz], cTip, [u0 + 0.09, 0.96], sk, n), d = cb.vert([-dx, 0.335, -0.70 - dz], cTip, [u0, 0.96], sk, n);
    cb.i.push(a, b, c, a, c, d);
  }
}

// ---- textures: 1) fur normal map (tiles)  2) rgb = strand shade (tiles), alpha = bristle cut-out for the cards ----------
function makeTextures() {
  const field = (size, count) => {
    const rnd = rng(5), c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true }), k = size / 512;
    g.fillStyle = '#787878'; g.fillRect(0, 0, size, size); g.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const x = rnd() * size, y = rnd() * size, len = (50 + rnd() * 120) * k, dx = (rnd() - 0.5) * 0.2 * len, w = (1.1 + rnd() * 2.4) * k, v = (rnd() * rnd() * 255 + rnd() * 120) | 0;
      g.strokeStyle = `rgba(${v},${v},${v},0.62)`; g.lineWidth = w;
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
        if (x + ox + Math.abs(dx) + w < 0 || x + ox - Math.abs(dx) - w > size || y + oy + len < 0 || y + oy > size) continue;
        g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + dx, y + oy + len); g.stroke();
      }
    }
    return g.getImageData(0, 0, size, size).data;
  };
  const NS = 512, hN = field(NS, 3000), nd = new Uint8Array(NS * NS * 4), H = (u, v) => hN[(((NS - 1 - ((v + NS) % NS)) * NS) + ((u + NS) % NS)) * 4] / 255;
  for (let v = 0; v < NS; v++) for (let u = 0; u < NS; u++) {
    const dx = (H(u + 1, v) - H(u - 1, v)) * 2.6, dy = (H(u, v + 1) - H(u, v - 1)) * 2.6, l = 1 / Math.hypot(dx, dy, 1), o = (v * NS + u) * 4;
    nd[o] = (-dx * l * 0.5 + 0.5) * 255; nd[o + 1] = (-dy * l * 0.5 + 0.5) * 255; nd[o + 2] = (l * 0.5 + 0.5) * 255; nd[o + 3] = 255;
  }
  const AS = 512, hA = hN, ad = new Uint8Array(AS * AS * 4);
  const c = document.createElement('canvas'); c.width = c.height = AS; const g = c.getContext('2d', { willReadFrequently: true }), rnd = rng(9);
  g.fillStyle = '#000'; g.fillRect(0, 0, AS, AS); g.fillStyle = '#fff'; g.fillRect(0, AS * 0.90, AS, AS * 0.1);
  for (let i = 0; i < 125; i++) {
    const x = rnd() * AS, hgt = AS * (0.28 + 0.64 * Math.pow(rnd(), 0.6)), bw = 5 + rnd() * 6.5, lean = (rnd() - 0.5) * 35;
    for (const ox of [-AS, 0, AS]) { g.beginPath(); g.moveTo(x + ox - bw / 2, AS); g.quadraticCurveTo(x + ox - bw * 0.3 + lean * 0.3, AS - hgt * 0.55, x + ox + lean, AS - hgt); g.quadraticCurveTo(x + ox + bw * 0.3 + lean * 0.3, AS - hgt * 0.55, x + ox + bw / 2, AS); g.fill(); }
  }
  const bd = g.getImageData(0, 0, AS, AS).data;
  for (let v = 0; v < AS; v++) for (let u = 0; u < AS; u++) {
    const o = (v * AS + u) * 4, s = ((AS - 1 - v) * AS + u) * 4, L = 105 + hA[s] * 0.59;
    ad[o] = L; ad[o + 1] = L; ad[o + 2] = L; ad[o + 3] = bd[s];
  }
  const tex = (d, s, srgb) => { const t = new THREE.DataTexture(d, s, s, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  return { normal: tex(nd, NS, false), coat: tex(ad, AS, true) };
}

function makeMaterials(tx) {
  const body = new THREE.MeshStandardMaterial({ map: tx.coat, normalMap: tx.normal, normalScale: new THREE.Vector2(0.85, 0.85), vertexColors: true, roughness: 0.93, metalness: 0 });
  // vertex alpha = fur amount: scales the fur shade and the fur normals, and makes bare parts (eye, tusk, hoof, disc) smooth and glossy
  body.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', '#ifdef USE_MAP\n diffuseColor.rgb *= mix( vec3( 1.0 ), texture2D( map, vMapUv ).rgb * 1.45, vColor.a );\n#endif')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.14, roughness, vColor.a );')
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * vColor.a;'));
  };
  const cards = new THREE.MeshStandardMaterial({ map: tx.coat, alphaTest: 0.36, vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  // both faces of a card are lit with the card's own normal (it stands for a tuft, not for a sheet)
  cards.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
      .replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 sampledDiffuseColor = texture2D( map, vMapUv );\n diffuseColor.rgb *= sampledDiffuseColor.rgb * 1.45; diffuseColor.a *= sampledDiffuseColor.a;\n#endif');
  };
  const far = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
  far.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.3, roughness, vColor.a );'); };
  return { body, cards, far };
}

export async function build() {
  const t0 = performance.now(), T = {};
  // near body
  const f = makeSDF(false);
  // grid lines: spread over the trunk and legs behind z = 0.36, gathered on the head in front of z = 0.46
  const xB = axis([[0, 0.07, 0.035], [0.07, 0.16, 0.015], [0.16, 0.24, 0.04]]), xH = axis([[0, 0.12, 0.01334], [0.12, 0.24, 0.12]]);
  const yB = axis([[-0.02, 0.12, 0.028], [0.12, 0.35, 0.046], [0.35, 0.948, 0.0544], [0.948, 1.0, 0.05]]), yH = axis([[-0.02, 0.36, 0.19], [0.36, 0.82, 0.02706], [0.82, 1.0, 0.06]]);
  if (xB.length !== xH.length || yB.length !== yH.length) throw new Error('grid lines ' + xB.length + '/' + xH.length + ' ' + yB.length + '/' + yH.length);
  const mixA = (a, b) => z => { const w = sstep(0.36, 0.46, z); return w <= 0 ? a : w >= 1 ? b : a.map((v, i) => v + (b[i] - v) * w); };
  const M = surfaceNets(f, mixA(xB, xH), mixA(yB, yH), axis([[-0.705, -0.28, 0.0275], [-0.28, 0.14, 0.07], [0.14, 0.38, 0.024], [0.38, 0.44, 0.02], [0.44, 0.9475, 0.0195]]), 2);
  T.mesh = performance.now() - t0;
  const nb = new MB(); addBody(nb, M, false); nb.bodyTris = nb.i.length / 3;
  addEar(nb, 4, 5); addEye(nb, f); addNostril(nb, f); addTusks(nb, false); addTail(nb, false);
  { const v0 = nb.nv, i0 = nb.i.length; addHoofPair(nb); }
  const cb = new MB(); addCards(cb, nb, f);
  T.parts = performance.now() - t0;
  // far body
  const ff = makeSDF(true);
  const fxB = [0, 0.065, 0.095, 0.125, 0.155, 0.24], fxH = [0, 0.035, 0.07, 0.105, 0.14, 0.24];
  const fyB = [-0.02, 0.07, 0.16, 0.25, 0.34, 0.50, 0.66, 0.80, 0.93, 1.04], fyH = [-0.02, 0.34, 0.42, 0.50, 0.58, 0.66, 0.74, 0.82, 0.90, 1.04];
  const MF = surfaceNets(ff, mixA(fxB, fxH), mixA(fyB, fyH), axis([[-0.72, -0.28, 0.063], [-0.28, 0.14, 0.14], [0.14, 0.39, 0.05], [0.39, 0.95, 0.08]]), 2);
  const fb = new MB(); addBody(fb, MF, true); addEar(fb, 2, 2); addTusks(fb, true); addTail(fb, true); addFarMane(fb, f);
  T.far = performance.now() - t0;
  const tx = makeTextures(), mat = makeMaterials(tx);
  T.tex = performance.now() - t0;
  const { clips, errs } = buildClips();
  T.clips = performance.now() - t0;
  const gBody = nb.geometry(), gCards = cb.geometry(), gFar = fb.geometry();
  const inverses = BONES.map(b => new THREE.Matrix4().makeTranslation(-b[2], -b[3], -b[4])), IDENT = new THREE.Matrix4();
  const sphere = gBody.boundingSphere, bbox = gBody.boundingBox;
  const skeleton = () => {
    const bs = BONES.map(b => { const o = new THREE.Bone(); o.name = b[0]; return o; });
    BONES.forEach((b, i) => { if (b[1] != null) { const p = BI[b[1]]; bs[p].add(bs[i]); bs[i].position.set(b[2] - BONES[p][2], b[3] - BONES[p][3], b[4] - BONES[p][4]); } });
    return { root: bs[0], sk: new THREE.Skeleton(bs, inverses) };
  };
  const skinned = (g, m, s) => { const o = new THREE.SkinnedMesh(g, m); o.bind(s.sk, IDENT); o.boundingSphere = sphere; o.boundingBox = bbox; return o; };
  const buildMs = Math.round(performance.now() - t0);
  const stats = { trisNear: (nb.i.length + cb.i.length) / 3, trisFar: fb.i.length / 3, bones: NB, drawCallsNear: 2, drawCallsFar: 1, buildMs, ikErr: errs, ms: Object.fromEntries(Object.entries(T).map(([k, v]) => [k, Math.round(v)])), body: nb.bodyTris, cards: cb.i.length / 3 };
  return {
    clips, stats,
    make() {
      const a = skeleton(), near = new THREE.Group(); near.name = 'boar'; near.add(a.root, skinned(gBody, mat.body, a), skinned(gCards, mat.cards, a));
      const b = skeleton(), far = new THREE.Group(); far.name = 'boar_far'; far.add(b.root, skinned(gFar, mat.far, b));
      return { near, far, mixerRoot: near };
    },
  };
}
function addHoofPair(mb) { addHoof(mb, 0.11, 0.288, 0.27, 'ffoot_L'); addHoof(mb, 0.115, -0.497, -0.52, 'hfoot_L'); }
function addFarMane(mb, f) {
  const surfY = z => { let a = 1.15, b = 0.55; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (f(0, m, z) > 0) a = m; else b = m; } return a; };
  const c0 = [0.036, 0.026, 0.019, 1], c1 = [0.085, 0.066, 0.05, 1]; let prev = null;
  const H = [[-0.63, 0.012], [-0.5, 0.03], [-0.25, 0.04], [0.0, 0.065], [0.2, 0.095], [0.36, 0.09], [0.48, 0.065], [0.56, 0.035], [0.62, 0.012]];
  for (let z = -0.63; z <= 0.621; z += 0.078) {
    let h = 0; for (let i = 0; i < H.length - 1; i++) if (z >= H[i][0] && z <= H[i + 1][0] + 1e-6) h = H[i][1] + (H[i + 1][1] - H[i][1]) * (z - H[i][0]) / (H[i + 1][0] - H[i][0]);
    const yb = surfY(z), sk = skinAt(0, yb - 0.06, z);
    const cur = [mb.vert([-0.03, yb - 0.02, z], c0, [0, 0], sk, norm([-0.8, 0.6, 0])), mb.vert([0, yb + h, z - 0.3 * h], c1, [0, 0], sk, [0, 1, 0]), mb.vert([0.03, yb - 0.02, z], c0, [0, 0], sk, norm([0.8, 0.6, 0]))];
    if (prev) { mb.triDir(prev[0], cur[0], cur[1], [-1, 0.3, 0]); mb.triDir(prev[0], cur[1], prev[1], [-1, 0.3, 0]); mb.triDir(prev[2], cur[2], cur[1], [1, 0.3, 0]); mb.triDir(prev[2], cur[1], prev[1], [1, 0.3, 0]); }
    prev = cur;
  }
}
