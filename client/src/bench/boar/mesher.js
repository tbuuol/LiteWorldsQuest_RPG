// Surface nets on a rectilinear grid with free spacing per axis (fine where the form is fine), mirrored in x.
// Every vertex is then pulled onto the true surface (Newton steps, kept inside its cell) and gets the normal of
// the field, so the shading is smooth however coarse the cells are.
export function axis(spec) {
  const out = [spec[0][0]];
  for (const [a, b, st] of spec) { const n = Math.max(1, Math.round((b - a) / st)); for (let i = 1; i <= n; i++) out.push(a + (b - a) * i / n); }
  return out;
}

// hxOf(z), ysOf(z): the x lines (half, from 0) and the y lines of the slice at z; their number is fixed, their
// places may drift along z (so the lines gather where the head needs them and spread over the trunk).
export function surfaceNets(f, hxOf, ysOf, zs, iters = 2) {
  const n = hxOf(zs[0]).length, NX = 2 * n - 1, NY = ysOf(zs[0]).length, NZ = zs.length, NXY = NX * NY;
  const XS = new Float64Array(NX * NZ), YS = new Float64Array(NY * NZ);
  const F = new Float32Array(NXY * NZ);
  for (let k = 0; k < NZ; k++) {
    const hx = hxOf(zs[k]), ys = ysOf(zs[k]);
    for (let i = 0; i < n; i++) { XS[k * NX + n - 1 + i] = hx[i]; XS[k * NX + n - 1 - i] = -hx[i]; }
    for (let j = 0; j < NY; j++) { YS[k * NY + j] = ys[j]; const o = k * NXY + j * NX + n - 1; for (let i = 0; i < n; i++) { const v = f(hx[i], ys[j], zs[k]); F[o + i] = v; F[o - i] = v; } }
  }
  const CX = NX - 1, CY = NY - 1, CXY = CX * CY, cellV = new Int32Array(CXY * (NZ - 1)).fill(-1);
  const P = [], cells = [];
  const co = [0, 1, NX, NX + 1, NXY, NXY + 1, NXY + NX, NXY + NX + 1];
  const cdx = [0, 1, 0, 1, 0, 1, 0, 1], cdy = [0, 0, 1, 1, 0, 0, 1, 1], cdz = [0, 0, 0, 0, 1, 1, 1, 1];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v8 = new Float32Array(8);
  for (let k = 0; k < NZ - 1; k++) for (let j = 0; j < CY; j++) for (let i = 0; i < CX; i++) {
    const o = k * NXY + j * NX + i; let mask = 0;
    for (let c = 0; c < 8; c++) { v8[c] = F[o + co[c]]; if (v8[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (let e = 0; e < 12; e++) {
      const a = E[e][0], b = E[e][1]; if ((v8[a] < 0) === (v8[b] < 0)) continue;
      const t = v8[a] / (v8[a] - v8[b]);
      const ka = k + cdz[a], kb = k + cdz[b];
      const xa = XS[ka * NX + i + cdx[a]], xb = XS[kb * NX + i + cdx[b]], ya = YS[ka * NY + j + cdy[a]], yb = YS[kb * NY + j + cdy[b]];
      sx += xa + (xb - xa) * t; sy += ya + (yb - ya) * t; sz += zs[ka] + (zs[kb] - zs[ka]) * t; cnt++;
    }
    cellV[k * CXY + j * CX + i] = P.length / 3;
    P.push(sx / cnt, sy / cnt, sz / cnt);
    cells.push(i, j, k);
  }
  const nv = P.length / 3, pos = new Float32Array(P), nor = new Float32Array(nv * 3);
  const h = 0.0015;
  for (let v = 0; v < nv; v++) {
    const ci = cells[v * 3], cj = cells[v * 3 + 1], ck = cells[v * 3 + 2];
    if (ci < n - 1) continue;
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], gx = 0, gy = 1, gz = 0;
    const xa = XS[ck * NX + ci], xb = XS[ck * NX + NX + ci], xc = XS[ck * NX + ci + 1], xd = XS[ck * NX + NX + ci + 1];
    const ya = YS[ck * NY + cj], yb = YS[ck * NY + NY + cj], yc = YS[ck * NY + cj + 1], yd = YS[ck * NY + NY + cj + 1];
    const z0 = zs[ck], z1 = zs[ck + 1];
    for (let it = 0; it <= iters; it++) {
      const f1 = f(x + h, y - h, z - h), f2 = f(x - h, y - h, z + h), f3 = f(x - h, y + h, z - h), f4 = f(x + h, y + h, z + h);
      gx = f1 - f2 - f3 + f4; gy = -f1 - f2 + f3 + f4; gz = -f1 + f2 - f3 + f4;
      const g2 = gx * gx + gy * gy + gz * gz; if (g2 < 1e-20) break;
      if (it === iters) break;
      const st = (f1 + f2 + f3 + f4) * 0.25 * 4 * h / g2;
      x -= gx * st; y -= gy * st; z -= gz * st;
      z = z < z0 ? z0 : z > z1 ? z1 : z;
      const tz = (z - z0) / (z1 - z0), x0 = xa + (xb - xa) * tz, x1 = xc + (xd - xc) * tz, y0 = ya + (yb - ya) * tz, y1 = yc + (yd - yc) * tz;
      x = x < x0 ? x0 : x > x1 ? x1 : x; y = y < y0 ? y0 : y > y1 ? y1 : y;
    }
    const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nor[v * 3] = gx; nor[v * 3 + 1] = gy; nor[v * 3 + 2] = gz;
    const mv = cellV[ck * CXY + cj * CX + (CX - 1 - ci)];
    pos[mv * 3] = -x; pos[mv * 3 + 1] = y; pos[mv * 3 + 2] = z; nor[mv * 3] = -gx; nor[mv * 3 + 1] = gy; nor[mv * 3 + 2] = gz;
  }
  const idx = [];
  // a quad round a grid edge -> two triangles; facing and diagonal are chosen so that both agree with the field normals
  const tn = (p, q, r) => {
    const ux = pos[q * 3] - pos[p * 3], uy = pos[q * 3 + 1] - pos[p * 3 + 1], uz = pos[q * 3 + 2] - pos[p * 3 + 2], vx = pos[r * 3] - pos[p * 3], vy = pos[r * 3 + 1] - pos[p * 3 + 1], vz = pos[r * 3 + 2] - pos[p * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    return (nx * (nor[p * 3] + nor[q * 3] + nor[r * 3]) + ny * (nor[p * 3 + 1] + nor[q * 3 + 1] + nor[r * 3 + 1]) + nz * (nor[p * 3 + 2] + nor[q * 3 + 2] + nor[r * 3 + 2])) / l;
  };
  const d2 = (p, q) => (pos[p * 3] - pos[q * 3]) ** 2 + (pos[p * 3 + 1] - pos[q * 3 + 1]) ** 2 + (pos[p * 3 + 2] - pos[q * 3 + 2]) ** 2;
  const quad = (a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    let s1 = tn(a, b, c), s2 = tn(a, c, d), s3 = tn(a, b, d), s4 = tn(b, c, d);
    if (s1 + s2 + s3 + s4 < 0) { const t = b; b = d; d = t; const u = s1; s1 = -s2; s2 = -u; s3 = -s3; s4 = -s4; }
    const okA = s1 > 0 && s2 > 0, okB = s3 > 0 && s4 > 0;
    const useA = okA && okB ? d2(a, c) <= d2(b, d) : okA ? true : okB ? false : Math.min(s1, s2) >= Math.min(s3, s4);
    if (useA) idx.push(a, b, c, a, c, d); else idx.push(a, b, d, b, c, d);
  };
  const cv = (i, j, k) => cellV[k * CXY + j * CX + i];
  for (let k = 1; k < NZ - 1; k++) for (let j = 1; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const o = k * NXY + j * NX + i, a = F[o] < 0;
    if (a !== (F[o + 1] < 0)) quad(cv(i, j - 1, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i, j - 1, k));
    if (i > 0 && a !== (F[o + NX] < 0)) quad(cv(i - 1, j, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i - 1, j, k));
    if (i > 0 && a !== (F[o + NXY] < 0)) quad(cv(i - 1, j - 1, k), cv(i, j - 1, k), cv(i, j, k), cv(i - 1, j, k));
  }
  return { pos, nor, idx, nv };
}
