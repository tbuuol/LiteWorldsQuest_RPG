// sdf.js — signed distance helpers and a surface-nets mesher on a rectilinear (non-uniform) grid.
// Everything here runs once at module load.

export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const sstep = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

export function sph(x, y, z, cx, cy, cz, r) { x -= cx; y -= cy; z -= cz; return Math.sqrt(x * x + y * y + z * z) - r; }
// ellipsoid (good first-order bound)
export function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  x -= cx; y -= cy; z -= cz;
  const ax = x / rx, ay = y / ry, az = z / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  return k0 * (k0 - 1) / k1;
}
// capsule with two radii (tapered)
export function cap(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const px = x - ax, py = y - ay, pz = z - az;
  let t = (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = px - dx * t, qy = py - dy * t, qz = pz - dz * t;
  return Math.sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * t);
}
// rounded box
export function rbox(x, y, z, cx, cy, cz, hx, hy, hz, r) {
  const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
// rotated ellipsoid: returns a function. Rotation given as Euler XYZ (radians) of the ellipsoid's own axes.
export function rotEll(cx, cy, cz, rx, ry, rz, ex, ey, ez) {
  const cxx = Math.cos(ex), sxx = Math.sin(ex), cyy = Math.cos(ey), syy = Math.sin(ey), czz = Math.cos(ez), szz = Math.sin(ez);
  // R = Rz * Ry * Rx ; we need R^T * p
  const m00 = czz * cyy, m01 = czz * syy * sxx - szz * cxx, m02 = czz * syy * cxx + szz * sxx;
  const m10 = szz * cyy, m11 = szz * syy * sxx + czz * cxx, m12 = szz * syy * cxx - czz * sxx;
  const m20 = -syy, m21 = cyy * sxx, m22 = cyy * cxx;
  return (x, y, z) => {
    x -= cx; y -= cy; z -= cz;
    const lx = m00 * x + m10 * y + m20 * z, ly = m01 * x + m11 * y + m21 * z, lz = m02 * x + m12 * y + m22 * z;
    return ell(lx, ly, lz, 0, 0, 0, rx, ry, rz);
  };
}

// cheap value noise (deterministic)
function hash3(i, j, k) { let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; h ^= h >>> 16; return (h >>> 0) / 4294967295; }
export function noise3(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let fx = x - i, fy = y - j, fz = z - k;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const a = hash3(i, j, k), b = hash3(i + 1, j, k), c = hash3(i, j + 1, k), d = hash3(i + 1, j + 1, k);
  const e = hash3(i, j, k + 1), f = hash3(i + 1, j, k + 1), g = hash3(i, j + 1, k + 1), h = hash3(i + 1, j + 1, k + 1);
  const ab = a + (b - a) * fx, cd = c + (d - c) * fx, ef = e + (f - e) * fx, gh = g + (h - g) * fx;
  const u = ab + (cd - ab) * fy, v = ef + (gh - ef) * fy;
  return (u + (v - u) * fz) * 2 - 1;
}
export const fbm = (x, y, z) => noise3(x, y, z) * 0.6 + noise3(x * 2.1 + 5.2, y * 2.1 + 1.3, z * 2.1 + 9.7) * 0.3 + noise3(x * 4.3 + 2.2, y * 4.3 + 7.1, z * 4.3 + 3.3) * 0.15;

// axis: a list of [position, cellSize] knots -> non-uniform coordinates whose spacing follows the knots (linear in between)
export function axis(knots, scale = 1) {
  const out = [knots[0][0]];
  let x = knots[0][0], seg = 0;
  const end = knots[knots.length - 1][0];
  while (x < end - 1e-9) {
    while (seg < knots.length - 2 && x >= knots[seg + 1][0]) seg++;
    const a = knots[seg], b = knots[seg + 1];
    const t = clamp((x - a[0]) / (b[0] - a[0]), 0, 1);
    const h = (a[1] + (b[1] - a[1]) * t) * scale;
    x += h; out.push(x);
  }
  return new Float64Array(out);
}
export function uniform(a, b, h) { const n = Math.max(2, Math.ceil((b - a) / h) + 1); const o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = a + (b - a) * i / (n - 1); return o; }

// Surface nets. f(x,y,z) -> distance (negative inside). Returns {pos: Float32Array, nrm: Float32Array, idx: Uint32Array}
export function mesh(f, X, Y, Z, opt = {}) {
  const nx = X.length, ny = Y.length, nz = Z.length, nxy = nx * ny;
  const F = new Float32Array(nx * ny * nz);
  // Evaluate along the longest axis and step over nodes that the last value proves to be on the same side
  // (the field never changes faster than 1/skip per metre).
  const SK = opt.skip == null ? 0.5 : opt.skip;
  const A = nx >= ny && nx >= nz ? 0 : (ny >= nz ? 1 : 2);
  const C = [X, Y, Z], N = [nx, ny, nz], ST = [1, nx, nxy], Ain = C[A], nIn = N[A], sIn = ST[A];
  const B1 = (A + 1) % 3, B2 = (A + 2) % 3, p = [0, 0, 0];
  for (let b2 = 0; b2 < N[B2]; b2++) for (let b1 = 0; b1 < N[B1]; b1++) {
    p[B1] = C[B1][b1]; p[B2] = C[B2][b2];
    const base = b1 * ST[B1] + b2 * ST[B2];
    let i = 0;
    while (i < nIn) {
      const a0 = Ain[i]; p[A] = a0;
      const v = f(p[0], p[1], p[2]); F[base + i * sIn] = v;
      const reach = Math.abs(v) * SK; let k = i + 1;
      if (v > 0) while (k < nIn && Ain[k] - a0 < reach) { F[base + k * sIn] = v - (Ain[k] - a0); k++; }
      else while (k < nIn && Ain[k] - a0 < reach) { F[base + k * sIn] = v + (Ain[k] - a0); k++; }
      i = k;
    }
  }
  // vertices
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const P = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = i + nx * j + nxy * k;
    const v0 = F[o], v1 = F[o + 1], v2 = F[o + nx], v3 = F[o + nx + 1], v4 = F[o + nxy], v5 = F[o + nxy + 1], v6 = F[o + nxy + nx], v7 = F[o + nxy + nx + 1];
    const s = v0 + v1 + v2 + v3 + v4 + v5 + v6 + v7; if (s !== s) continue;
    const m = (v0 < 0) + (v1 < 0) + (v2 < 0) + (v3 < 0) + (v4 < 0) + (v5 < 0) + (v6 < 0) + (v7 < 0);
    if (m === 0 || m === 8) continue;
    let n = 0, sx = 0, sy = 0, sz = 0, t;
    // x edges
    if ((v0 < 0) !== (v1 < 0)) { t = v0 / (v0 - v1); sx += t; n++; }
    if ((v2 < 0) !== (v3 < 0)) { t = v2 / (v2 - v3); sx += t; sy += 1; n++; }
    if ((v4 < 0) !== (v5 < 0)) { t = v4 / (v4 - v5); sx += t; sz += 1; n++; }
    if ((v6 < 0) !== (v7 < 0)) { t = v6 / (v6 - v7); sx += t; sy += 1; sz += 1; n++; }
    // y edges
    if ((v0 < 0) !== (v2 < 0)) { t = v0 / (v0 - v2); sy += t; n++; }
    if ((v1 < 0) !== (v3 < 0)) { t = v1 / (v1 - v3); sy += t; sx += 1; n++; }
    if ((v4 < 0) !== (v6 < 0)) { t = v4 / (v4 - v6); sy += t; sz += 1; n++; }
    if ((v5 < 0) !== (v7 < 0)) { t = v5 / (v5 - v7); sy += t; sx += 1; sz += 1; n++; }
    // z edges
    if ((v0 < 0) !== (v4 < 0)) { t = v0 / (v0 - v4); sz += t; n++; }
    if ((v1 < 0) !== (v5 < 0)) { t = v1 / (v1 - v5); sz += t; sx += 1; n++; }
    if ((v2 < 0) !== (v6 < 0)) { t = v2 / (v2 - v6); sz += t; sy += 1; n++; }
    if ((v3 < 0) !== (v7 < 0)) { t = v3 / (v3 - v7); sz += t; sx += 1; sy += 1; n++; }
    sx /= n; sy /= n; sz /= n;
    cell[o] = P.length / 3;
    P.push(X[i] + (X[i + 1] - X[i]) * sx, Y[j] + (Y[j + 1] - Y[j]) * sy, Z[k] + (Z[k + 1] - Z[k]) * sz);
  }
  const nv = P.length / 3, pos = new Float32Array(P), nrm = new Float32Array(nv * 3);
  // project onto the surface, normals from the gradient
  const e = opt.eps || 0.0012, iters = opt.project == null ? 2 : opt.project;
  for (let v = 0; v < nv; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], gx = 0, gy = 1, gz = 0;
    for (let it = 0; it <= iters; it++) {
      gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
      const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      if (it === iters) break;
      const d = clamp(f(x, y, z) * (2 * e / gl), -0.004, 0.004);
      x -= gx * d; y -= gy * d; z -= gz * d;
    }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nrm[v * 3] = gx; nrm[v * 3 + 1] = gy; nrm[v * 3 + 2] = gz;
  }
  // quads
  const I = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (!flip) { const t = b; b = d; d = t; }
    // shorter diagonal
    const ac = dist2(pos, a, c), bd = dist2(pos, b, d);
    if (ac <= bd) I.push(a, b, c, a, c, d); else I.push(a, b, d, b, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = i + nx * j + nxy * k, v = F[o]; if (v !== v) continue;
    const s = v < 0;
    const vx = F[o + 1], vy = F[o + nx], vz = F[o + nxy];
    if (vx === vx && (vx < 0) !== s) quad(cell[o - nx - nxy], cell[o - nxy], cell[o], cell[o - nx], s);
    if (vy === vy && (vy < 0) !== s) quad(cell[o - 1 - nxy], cell[o - 1], cell[o], cell[o - nxy], s);
    if (vz === vz && (vz < 0) !== s) quad(cell[o - 1 - nx], cell[o - nx], cell[o], cell[o - 1], s);
  }
  return { pos, nrm, idx: new Uint32Array(I) };
}
function dist2(p, a, b) { const x = p[a * 3] - p[b * 3], y = p[a * 3 + 1] - p[b * 3 + 1], z = p[a * 3 + 2] - p[b * 3 + 2]; return x * x + y * y + z * z; }

// remove triangles for which keep(i0,i1,i2) is false, and compact the vertices
export function cullTris(m, keep) {
  const I = [], used = new Int32Array(m.pos.length / 3).fill(-1);
  for (let t = 0; t < m.idx.length; t += 3) if (keep(m.idx[t], m.idx[t + 1], m.idx[t + 2])) I.push(m.idx[t], m.idx[t + 1], m.idx[t + 2]);
  let n = 0; for (const i of I) if (used[i] < 0) used[i] = n++;
  const out = {};
  for (const key of Object.keys(m)) {
    if (key === 'idx') continue;
    const src = m[key], sz = src.length / (m.pos.length / 3), dst = new src.constructor(n * sz);
    for (let i = 0; i < used.length; i++) if (used[i] >= 0) for (let c = 0; c < sz; c++) dst[used[i] * sz + c] = src[i * sz + c];
    out[key] = dst;
  }
  out.idx = new Uint32Array(I.map(i => used[i]));
  return out;
}

// project the vertices onto the surface f = 0 and take the normals from the gradient.
// A vertex only moves if none of its triangles turns over by the move.
export function finish(m, f, iters = 2, e = 0.0008, lock = null) {
  const nv = m.pos.length / 3, pos = m.pos, nrm = new Float32Array(nv * 3), idx = m.idx;
  const start = new Int32Array(nv + 1);
  for (let i = 0; i < idx.length; i++) start[idx[i] + 1]++;
  for (let v = 0; v < nv; v++) start[v + 1] += start[v];
  const fill = start.slice(0, nv), adj = new Int32Array(idx.length);
  for (let i = 0; i < idx.length; i++) adj[fill[idx[i]]++] = i;
  for (let v = 0; v < nv; v++) {
    const ox = pos[v * 3], oy = pos[v * 3 + 1], oz = pos[v * 3 + 2];
    let x = ox, y = oy, z = oz;
    for (let it = 0; it < (lock && lock[v] ? 0 : iters); it++) {
      const f0 = f(x, y, z);
      let gx = f(x + e, y, z) - f0, gy = f(x, y + e, z) - f0, gz = f(x, y, z + e) - f0;
      const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      const d = clamp(f0 * (e / gl), -0.006, 0.006);
      if (ox === 0) gx = 0;
      x -= gx * d; y -= gy * d; z -= gz * d;
    }
    // would a triangle turn over?
    let ok = true;
    for (let k = start[v]; k < start[v + 1] && ok; k++) {
      const c = adj[k], t = c - c % 3, i1 = idx[t + (c + 1) % 3] * 3, i2 = idx[t + (c + 2) % 3] * 3;
      const ex = pos[i2] - pos[i1], ey = pos[i2 + 1] - pos[i1 + 1], ez = pos[i2 + 2] - pos[i1 + 2];
      const ax = ox - pos[i1], ay = oy - pos[i1 + 1], az = oz - pos[i1 + 2], bx = x - pos[i1], by = y - pos[i1 + 1], bz = z - pos[i1 + 2];
      const n0x = ey * az - ez * ay, n0y = ez * ax - ex * az, n0z = ex * ay - ey * ax, n1x = ey * bz - ez * by, n1y = ez * bx - ex * bz, n1z = ex * by - ey * bx;
      const dot = n0x * n1x + n0y * n1y + n0z * n1z;
      if (dot <= 0 || dot * dot < 0.04 * (n0x * n0x + n0y * n0y + n0z * n0z) * (n1x * n1x + n1y * n1y + n1z * n1z)) ok = false;
    }
    if (!ok) { x = ox; y = oy; z = oz; }
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    if (x === 0) gx = 0;
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (l > 0) { gx /= l; gy /= l; gz /= l; } else { gx = 0; gy = 1; gz = 0; }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nrm[v * 3] = gx; nrm[v * 3 + 1] = gy; nrm[v * 3 + 2] = gz;
  }
  m.nrm = nrm; return m;
}

// Quadric edge-collapse decimation. m: {pos, idx}. opt.maxEdge(x,y,z) -> longest edge allowed there; opt.imp(x,y,z) -> importance.
export function decimate(m, target, opt = {}) {
  const nv = m.pos.length / 3, nt = m.idx.length / 3;
  const P = Float64Array.from(m.pos), T = Int32Array.from(m.idx);
  const tAlive = new Uint8Array(nt).fill(1), vAlive = new Uint8Array(nv), stamp = new Int32Array(nv);
  const vt = new Array(nv); for (let i = 0; i < nv; i++) vt[i] = [];
  const Q = new Float64Array(nv * 10);
  const maxEdge = opt.maxEdge || (() => 1), imp = opt.imp || null, bw = opt.border == null ? 4 : opt.border;
  const lock = opt.lock ? Uint8Array.from(opt.lock) : null, wide = opt.wide || null;   // (round 5; without them nothing changes)
  const addPlane = (v, a, b, c, d, w) => { const o = v * 10; Q[o] += w * a * a; Q[o + 1] += w * a * b; Q[o + 2] += w * a * c; Q[o + 3] += w * a * d; Q[o + 4] += w * b * b; Q[o + 5] += w * b * c; Q[o + 6] += w * b * d; Q[o + 7] += w * c * c; Q[o + 8] += w * c * d; Q[o + 9] += w * d * d; };
  // edge table (open addressing): key = lo * nv + hi, value = triangle + 1, or -1 when shared
  let cap = 1024; while (cap < nt * 5) cap *= 2;
  const mask = cap - 1, ek = new Float64Array(cap).fill(-1), ev = new Int32Array(cap);
  let alive = 0;
  for (let t = 0; t < nt; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    if (a === b || b === c || a === c) { tAlive[t] = 0; continue; }
    alive++; vt[a].push(t); vt[b].push(t); vt[c].push(t); vAlive[a] = vAlive[b] = vAlive[c] = 1;
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l > 1e-14) {
      nx /= l; ny /= l; nz /= l;
      const d = -(nx * P[a * 3] + ny * P[a * 3 + 1] + nz * P[a * 3 + 2]);
      let w = l * 0.5; if (imp) w *= imp((P[a * 3] + P[b * 3] + P[c * 3]) / 3, (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3);
      addPlane(a, nx, ny, nz, d, w); addPlane(b, nx, ny, nz, d, w); addPlane(c, nx, ny, nz, d, w);
    }
    for (let e = 0; e < 3; e++) {
      const p = T[t * 3 + e], q = T[t * 3 + (e + 1) % 3], key = p < q ? p * nv + q : q * nv + p;
      let h = Math.imul(key, 0x9E3779B1) & mask;
      while (ek[h] !== -1 && ek[h] !== key) h = (h + 1) & mask;
      if (ek[h] === -1) { ek[h] = key; ev[h] = t + 1; } else ev[h] = -1;
    }
  }
  // border constraint planes
  for (let h = 0; h < cap; h++) {
    if (ek[h] < 0 || ev[h] < 0) continue;
    const key = ek[h], t = ev[h] - 1, p = Math.floor(key / nv), q = key - p * nv;
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const ex = P[q * 3] - P[p * 3], ey = P[q * 3 + 1] - P[p * 3 + 1], ez = P[q * 3 + 2] - P[p * 3 + 2];
    let bx = ey * nz - ez * ny, by = ez * nx - ex * nz, bz = ex * ny - ey * nx; const l = Math.sqrt(bx * bx + by * by + bz * bz);
    if (l < 1e-14) continue; bx /= l; by /= l; bz /= l;
    const d = -(bx * P[p * 3] + by * P[p * 3 + 1] + bz * P[p * 3 + 2]), w = bw * (ex * ex + ey * ey + ez * ez);
    addPlane(p, bx, by, bz, d, w); addPlane(q, bx, by, bz, d, w);
  }
  // border vertices: they may only slide along the border; an inner vertex next to one collapses onto it
  const onB = new Uint8Array(nv);
  for (let h = 0; h < cap; h++) { if (ek[h] < 0 || ev[h] < 0) continue; const key = ek[h], p = Math.floor(key / nv), q = key - p * nv; onB[p] = 1; onB[q] = 1; }
  // heap
  let hn = 0, hcap = cap;
  let hc = new Float64Array(hcap), ha = new Int32Array(hcap), hb = new Int32Array(hcap), hs = new Int32Array(hcap);
  const hpush = (c, a, b) => {
    if (hn === hcap) { hcap *= 2; const g = (A, o) => { o.set(A); return o; }; hc = g(hc, new Float64Array(hcap)); ha = g(ha, new Int32Array(hcap)); hb = g(hb, new Int32Array(hcap)); hs = g(hs, new Int32Array(hcap)); }
    let i = hn++; const s = stamp[a] + stamp[b];
    while (i > 0) { const p = (i - 1) >> 1; if (hc[p] <= c) break; hc[i] = hc[p]; ha[i] = ha[p]; hb[i] = hb[p]; hs[i] = hs[p]; i = p; }
    hc[i] = c; ha[i] = a; hb[i] = b; hs[i] = s;
  };
  let pa = 0, pb = 0, ps = 0;
  const hpop = () => {
    pa = ha[0]; pb = hb[0]; ps = hs[0];
    const n = --hn; const c = hc[n], a = ha[n], b = hb[n], s = hs[n];
    let i = 0;
    for (;;) { let l = i * 2 + 1; if (l >= n) break; if (l + 1 < n && hc[l + 1] < hc[l]) l++; if (hc[l] >= c) break; hc[i] = hc[l]; ha[i] = ha[l]; hb[i] = hb[l]; hs[i] = hs[l]; i = l; }
    hc[i] = c; ha[i] = a; hb[i] = b; hs[i] = s;
  };
  let bx0 = 0, by0 = 0, bz0 = 0;
  const cost = (a, b) => {
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
    let l2 = (ax - bx) * (ax - bx) + (ay - by) * (ay - by) + (az - bz) * (az - bz); const L = maxEdge(mx, my, mz);
    if (wide) { const k = wide(mx, my, mz); if (k !== 1) l2 = (ax - bx) * (ax - bx) * k * k + (ay - by) * (ay - by) + (az - bz) * (az - bz); }   // there an edge along x counts shorter: triangles may be wide
    if (l2 > 0.7 * L * L) return -1;
    if (lock && lock[a] && lock[b]) return -1;
    const o = a * 10, p = b * 10;
    const q0 = Q[o] + Q[p], q1 = Q[o + 1] + Q[p + 1], q2 = Q[o + 2] + Q[p + 2], q3 = Q[o + 3] + Q[p + 3], q4 = Q[o + 4] + Q[p + 4], q5 = Q[o + 5] + Q[p + 5], q6 = Q[o + 6] + Q[p + 6], q7 = Q[o + 7] + Q[p + 7], q8 = Q[o + 8] + Q[p + 8], q9 = Q[o + 9] + Q[p + 9];
    const ea = q0 * ax * ax + 2 * q1 * ax * ay + 2 * q2 * ax * az + 2 * q3 * ax + q4 * ay * ay + 2 * q5 * ay * az + 2 * q6 * ay + q7 * az * az + 2 * q8 * az + q9;
    const eb = q0 * bx * bx + 2 * q1 * bx * by + 2 * q2 * bx * bz + 2 * q3 * bx + q4 * by * by + 2 * q5 * by * bz + 2 * q6 * by + q7 * bz * bz + 2 * q8 * bz + q9;
    const em = q0 * mx * mx + 2 * q1 * mx * my + 2 * q2 * mx * mz + 2 * q3 * mx + q4 * my * my + 2 * q5 * my * mz + 2 * q6 * my + q7 * mz * mz + 2 * q8 * mz + q9;
    let e;
    if (lock && (lock[a] || lock[b])) { if (lock[a]) { bx0 = ax; by0 = ay; bz0 = az; e = ea; } else { bx0 = bx; by0 = by; bz0 = bz; e = eb; } }
    else if (onB[a] !== onB[b]) { if (onB[a]) { bx0 = ax; by0 = ay; bz0 = az; e = ea; } else { bx0 = bx; by0 = by; bz0 = bz; e = eb; } }
    else if (em <= ea && em <= eb) { bx0 = mx; by0 = my; bz0 = mz; e = em; }
    else if (ea <= eb) { bx0 = ax; by0 = ay; bz0 = az; e = ea; }
    else { bx0 = bx; by0 = by; bz0 = bz; e = eb; }
    return (e > 0 ? e : 0) + l2 * l2 * 2e-4;
  };
  for (let h = 0; h < cap; h++) { const key = ek[h]; if (key < 0) continue; const p = Math.floor(key / nv), q = key - p * nv; const c = cost(p, q); if (c >= 0) hpush(c, p, q); }
  const mark = new Int32Array(nv).fill(-1); let pass = 0;
  while (alive > target && hn > 0) {
    hpop(); const a = pa, b = pb;
    if (ps !== stamp[a] + stamp[b] || !vAlive[a] || !vAlive[b]) continue;
    if (cost(a, b) < 0) continue;
    const nx0 = bx0, ny0 = by0, nz0 = bz0, la = vt[a], lb = vt[b];
    // link condition
    pass++; let shared = 0, common = 0;
    for (let i = 0; i < la.length; i++) { const t = la[i]; if (!tAlive[t]) continue; mark[T[t * 3]] = pass; mark[T[t * 3 + 1]] = pass; mark[T[t * 3 + 2]] = pass; }
    const seen = pass; pass++;
    for (let i = 0; i < lb.length; i++) {
      const t = lb[i]; if (!tAlive[t]) continue;
      const i0 = T[t * 3], i1 = T[t * 3 + 1], i2 = T[t * 3 + 2];
      if (i0 === a || i1 === a || i2 === a) shared++;
      if (i0 !== a && i0 !== b && mark[i0] === seen) { mark[i0] = pass; common++; }
      if (i1 !== a && i1 !== b && mark[i1] === seen) { mark[i1] = pass; common++; }
      if (i2 !== a && i2 !== b && mark[i2] === seen) { mark[i2] = pass; common++; }
    }
    if (common !== shared || shared === 0 || shared > 2) continue;
    if (onB[a] && onB[b] && shared !== 1) continue;
    // flips and edge lengths
    const L = maxEdge(nx0, ny0, nz0), L2 = L * L, kw = wide ? wide(nx0, ny0, nz0) : 1, kw2 = kw * kw; let ok = true;
    for (let s = 0; s < 2 && ok; s++) {
      const v = s ? b : a, o = s ? a : b, list = s ? lb : la;
      for (let li = 0; li < list.length; li++) {
        const t = list[li]; if (!tAlive[t]) continue;
        let i0 = T[t * 3], i1 = T[t * 3 + 1], i2 = T[t * 3 + 2];
        if (i0 === o || i1 === o || i2 === o) continue;
        if (i1 === v) { const q = i0; i0 = i1; i1 = i2; i2 = q; } else if (i2 === v) { const q = i0; i0 = i2; i2 = i1; i1 = q; }
        const x1 = P[i1 * 3], y1 = P[i1 * 3 + 1], z1 = P[i1 * 3 + 2], x2 = P[i2 * 3], y2 = P[i2 * 3 + 1], z2 = P[i2 * 3 + 2];
        const ex = x2 - x1, ey = y2 - y1, ez = z2 - z1;
        const ox = P[v * 3] - x1, oy = P[v * 3 + 1] - y1, oz = P[v * 3 + 2] - z1, px = nx0 - x1, py = ny0 - y1, pz = nz0 - z1;
        if (px * px * kw2 + py * py + pz * pz > L2 || (nx0 - x2) * (nx0 - x2) * kw2 + (ny0 - y2) * (ny0 - y2) + (nz0 - z2) * (nz0 - z2) > L2) { ok = false; break; }
        const ax = ey * oz - ez * oy, ay = ez * ox - ex * oz, az = ex * oy - ey * ox;
        const bx = ey * pz - ez * py, by = ez * px - ex * pz, bz = ex * py - ey * px;
        const dot = ax * bx + ay * by + az * bz;
        if (dot <= 0 || dot * dot < 0.09 * (ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz)) { ok = false; break; }
      }
    }
    if (!ok) continue;
    // collapse b into a
    let w = 0;
    for (let i = 0; i < la.length; i++) { const t = la[i]; if (!tAlive[t]) continue; if (T[t * 3] === b || T[t * 3 + 1] === b || T[t * 3 + 2] === b) { tAlive[t] = 0; alive--; } else la[w++] = t; }
    la.length = w;
    for (let i = 0; i < lb.length; i++) { const t = lb[i]; if (!tAlive[t]) continue; if (T[t * 3] === b) T[t * 3] = a; else if (T[t * 3 + 1] === b) T[t * 3 + 1] = a; else T[t * 3 + 2] = a; la.push(t); }
    lb.length = 0; vAlive[b] = 0; if (onB[b]) onB[a] = 1; if (lock && lock[b]) lock[a] = 1;
    P[a * 3] = nx0; P[a * 3 + 1] = ny0; P[a * 3 + 2] = nz0;
    for (let i = 0; i < 10; i++) Q[a * 10 + i] += Q[b * 10 + i];
    stamp[a]++;
    pass++;
    for (let i = 0; i < la.length; i++) {
      const t = la[i];
      for (let e = 0; e < 3; e++) {
        const v = T[t * 3 + e];
        if (v !== a && mark[v] !== pass) { mark[v] = pass; const c = cost(a, v); if (c >= 0) hpush(c, a, v); }
      }
    }
  }
  // compact
  const map = new Int32Array(nv).fill(-1), pos = new Float32Array(alive * 9), idx = new Uint32Array(alive * 3); let n = 0, k = 0;
  for (let t = 0; t < nt; t++) { if (!tAlive[t]) continue; for (let e = 0; e < 3; e++) { const v = T[t * 3 + e]; if (map[v] < 0) { map[v] = n; pos[n * 3] = P[v * 3]; pos[n * 3 + 1] = P[v * 3 + 1]; pos[n * 3 + 2] = P[v * 3 + 2]; n++; } idx[k++] = map[v]; } }
  return { pos: pos.slice(0, n * 3), idx };
}

// ---------------------------------------------------------------- joining pieces
// several meshes {pos, idx} into one
export function concat(list) {
  let nv = 0, ni = 0; for (const m of list) { nv += m.pos.length / 3; ni += m.idx.length; }
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni), base = []; let v = 0, i = 0;
  for (const m of list) { base.push(v); pos.set(m.pos, v * 3); for (let k = 0; k < m.idx.length; k++) idx[i++] = m.idx[k] + v; v += m.pos.length / 3; }
  return { pos, idx, base };
}
// the open edges of a mesh, as chains of vertices in the direction of their triangles' edges
export function openChains(m) {
  const nv = m.pos.length / 3, idx = m.idx;
  let cap = 1024; while (cap < idx.length * 2) cap *= 2;
  const mask = cap - 1, keys = new Float64Array(cap).fill(-1);
  const slot = k => { let h = (Math.imul(k % 2147483647 | 0, 0x9E3779B1) ^ (k / 65536 | 0)) & mask; while (keys[h] !== -1 && keys[h] !== k) h = (h + 1) & mask; return h; };
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const k = idx[t + e] * nv + idx[t + (e + 1) % 3]; keys[slot(k)] = k; }
  const next = new Map(), hasPrev = new Set();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + (e + 1) % 3]; if (keys[slot(b * nv + a)] === -1) { next.set(a, b); hasPrev.add(b); } }
  const chains = [], seen = new Set();
  const walk = (s) => { const c = [s]; seen.add(s); let v = s; while (next.has(v)) { v = next.get(v); if (seen.has(v)) { c.closed = v === s; break; } seen.add(v); c.push(v); } return c; };
  for (const a of next.keys()) if (!hasPrev.has(a) && !seen.has(a)) chains.push(walk(a));
  for (const a of next.keys()) if (!seen.has(a)) chains.push(walk(a));
  return chains;
}
// Close the band between two open edges of the same surface. A runs in its edges' direction, B likewise (so it runs
// the other way round); key(v) grows along A. Returns the new triangles.
export function zip(A, B, key, closed) {
  const out = [];
  let a = A.slice(), b = B.slice().reverse();
  let ka = a.map(key), kb = b.map(key);
  if (closed) {
    const turn = (list, ks) => { let m = 0; for (let i = 1; i < ks.length; i++) if (ks[i] < ks[m]) m = i; const l2 = list.slice(m).concat(list.slice(0, m)), k2 = ks.slice(m).concat(ks.slice(0, m)); l2.push(l2[0]); k2.push(k2[0] + Math.PI * 2); return [l2, k2]; };
    [a, ka] = turn(a, ka); [b, kb] = turn(b, kb);
  }
  let i = 0, j = 0;
  while (i < a.length - 1 || j < b.length - 1) {
    const stepA = j >= b.length - 1 || (i < a.length - 1 && (ka[i + 1] + ka[i]) <= (kb[j + 1] + kb[j]));
    if (stepA) { out.push(a[i + 1], a[i], b[j]); i++; } else { out.push(b[j], b[j + 1], a[i]); j++; }
  }
  return out;
}

// ---------------------------------------------------------------- lofts: a tube whose cross-section follows profiles
// rows: [t, v1, v2, ...] sorted by t. Returns at(t, out): the values at t (monotone cubic through the rows, from a table).
export function profile(rows, step = 0.002) {
  const n = rows.length, C = rows[0].length - 1, t0 = rows[0][0], t1 = rows[n - 1][0], N = Math.ceil((t1 - t0) / step) + 1, tab = new Float32Array((N + 1) * C);
  for (let c = 0; c < C; c++) {
    const h = [], dl = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) { h.push(rows[i + 1][0] - rows[i][0]); dl.push((rows[i + 1][c + 1] - rows[i][c + 1]) / h[i]); }
    m[0] = dl[0]; m[n - 1] = dl[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = dl[i - 1] * dl[i] <= 0 ? 0 : 3 * (h[i - 1] + h[i]) / ((2 * h[i] + h[i - 1]) / dl[i - 1] + (h[i] + 2 * h[i - 1]) / dl[i]);
    let k = 0;
    for (let j = 0; j <= N; j++) {
      const t = Math.min(t1, t0 + j * step); while (k < n - 2 && t > rows[k + 1][0]) k++;
      const x = (t - rows[k][0]) / h[k], x2 = x * x, x3 = x2 * x;
      tab[j * C + c] = (2 * x3 - 3 * x2 + 1) * rows[k][c + 1] + (x3 - 2 * x2 + x) * h[k] * m[k] + (-2 * x3 + 3 * x2) * rows[k + 1][c + 1] + (x3 - x2) * h[k] * m[k + 1];
    }
  }
  const inv = 1 / step;
  return (t, out) => {
    let f = (t - t0) * inv; if (f < 0) f = 0; else if (f > N - 1) f = N - 1;
    const j = f | 0, a = f - j, o = j * C;
    for (let c = 0; c < C; c++) out[c] = tab[o + c] + (tab[o + C + c] - tab[o + c]) * a;
    return out;
  };
}
// distance (along the ray from the centre) to a cross-section with its own radius to each side; n: 2 = ellipse, more = boxier
export function section(u, v, un, up, vn, vp, n) {
  const a = Math.abs(u) / (u > 0 ? up : un), b = Math.abs(v) / (v > 0 ? vp : vn);
  const rho = n === 2 ? Math.sqrt(a * a + b * b) : Math.pow(Math.pow(a, n) + Math.pow(b, n), 1 / n);
  if (rho < 0.02) return -Math.min(un, up, vn, vp);
  return Math.sqrt(u * u + v * v) * (1 - 1 / rho);
}
