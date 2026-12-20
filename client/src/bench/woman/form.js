// form.js — the head's large form: one smooth surface through measured points (landmarks of a skull with its flesh),
// seen from a point inside the head. The distance R from that middle is interpolated over all directions (radial basis
// functions, |d|^3 + linear), then kept in a table. Coordinates: head.js' own (x = half breadth, hy, hz), millimetres here.
const C = [0, -0.03, 0.005];
const PTS = [
  // the middle line: crown, forehead, glabella, root of the nose, (under the nose), lips, chin, throat, nape, back
  [0, 91, -14], [0, 86, 18], [0, 76, 43], [0, 61, 62.5], [0, 43, 75], [0, 26, 81], [0, 12, 84], [0, -2, 87], [0, -15, 82.5], [0, -30, 80], [0, -45, 82], [0, -58, 86.5],
  [0, -67, 91.5], [0, -77, 92.5], [0, -85, 92], [0, -91, 91], [0, -98, 89.5], [0, -108, 86], [0, -116, 89], [0, -123, 91], [0, -131, 88], [0, -137.5, 78], [0, -135, 60], [0, -128, 40], [0, -122, 18],
  [0, 81, -58], [0, 61, -89], [0, 32, -106], [0, 6, -110], [0, -19, -105], [0, -40, -94], [0, -60, -80], [0, -85, -66], [0, -112, -50],
  // beside it
  [15, 90, -14], [20, 73, 41], [17, 59, 61.5], [17, 42, 73.5], [17, 25, 79.5], [16, 8, 82.5], [13, -4, 86.5], [14, -13, 80.5], [15, -24, 73.5], [17, -37, 75], [17.5, -50, 79.5], [18, -61, 84],
  [17, -75, 88], [17, -85, 87.5], [17, -98, 85], [16, -108, 82.5], [15, -122, 87], [16, -131, 82], [14, -135.5, 72],
  // over and under the eye, the cheek, the chin's side
  [33, 50, 60.5], [33, 28, 71.5], [32, 11, 77], [30, -3, 82.5], [32, -10.5, 78], [32, -17, 71.5], [32, -25, 69], [32, -34, 69.5], [31, -42, 73], [32, -51, 76.5], [32, -62, 75.5], [32, -75, 75],
  [31, -88, 76], [31, -100, 73], [30, -112, 71.5], [27, -123, 70], [25.5, -131, 62],
  // the outer side of the eye, the cheekbone, down to the jaw
  [49, 40, 46], [50, 22, 56], [49, 8, 63.5], [46.5, -4, 70.5], [49, -12, 64], [50, -21, 59], [50, -30, 59.5], [49, -39, 64], [49, -47, 65.5], [50, -56, 60.5], [48, -67, 57], [46, -79, 55],
  [45, -91, 52], [44, -103, 48], [42, -113, 45], [37, -122, 45],
  // temple, side of the face
  [61, 24, 36], [62.5, 6, 40.5], [61.5, -9, 42], [62, -22, 42], [63.5, -35, 41], [64.5, -45, 38], [63, -56, 33], [59.5, -70, 29], [57, -84, 25], [55, -97, 21], [51, -108, 20], [44, -117, 22],
  [75.5, 25, 0], [75, 5, 0], [72.5, -15, 2], [70, -34, 8], [68, -47, 5], [64, -63, 2], [60.5, -79, -1], [57.5, -93, -4], [51, -103, -3], [40, -109, 2],
  // behind
  [77, 20, -25], [76.5, 0, -30], [73, -20, -30], [67, -40, -28], [60, -60, -22], [54, -80, -19], [48, -100, -18],
  [61.5, 59, -18], [37, 82, -14], [41, 67, 25], [52, 49, 29], [67, 38, 4], [67, 30, -62], [68, 5, -64], [62, -20, -66], [53, -42, -62], [47, -62, -52], [44, -85, -45],
  [39, 59, -76], [42, 31, -94], [42, 3, -97], [38, -22, -92], [34, -42, -82], [30, -62, -70], [30, -90, -56],
  // under the jaw
  [20, -130, 55], [30, -121, 35], [20, -125, 30], [35, -112, 15], [20, -118, 5],
];
// ---- the woman: the same measured points, moved (mm): less brow, rounder forehead, narrower jaw, smaller and
// shorter chin, fuller cheeks
const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, gs = (d, w) => Math.exp(-(d * d) / (w * w));
for (const p of PTS) {
  let [x, y, z] = p;
  z -= 5.0 * gs(y - 2, 13) * ss(50, 72, z) * (0.7 + 0.3 * ss(0, 30, x));                    // the ridge over the eyes
  z += 2.2 * gs(y - 50, 22) * ss(20, 45, z); x += 0.8 * gs(y - 45, 25) * ss(30, 50, x) * ss(0, 30, z);   // forehead
  const jaw = ss(-52, -105, y);
  x *= 1 - 0.12 * jaw * ss(-70, -20, z) - 0.03 * jaw;                                         // jaw (and the nape with it)
  if (z > 20) { const c = ss(-80, -124, y); x *= 1 - 0.15 * c; z -= 2.2 * ss(-98, -122, y) * ss(55, 80, z); }    // chin: narrower, less forward
  if (y < -100) y = -100 + (y + 100) * 0.86;                                                   // ... and shorter
  { const c = gs(y + 62, 28) * gs(x - 45, 24) * ss(15, 40, z), n = Math.hypot(x, z) || 1; x += 3.2 * c * x / n; z += 3.2 * c * z / n; }
  z += 1.5 * gs(y + 48, 16) * gs(x - 33, 16) * ss(55, 70, z);                                  // ... and under the eye   // cheeks
  { const c = gs(y + 78, 14) * gs(x - 49, 12) * ss(25, 45, z); x += 2.5 * c; z += 2.5 * c; }  // the hollow under the cheekbone, filled
  { const c = gs(y + 78, 22) * gs(x - 42, 18) * ss(25, 45, z); x += 0.6 * c; z += 2 * c; }      // the lower cheek, round
  p[0] = x; p[1] = y; p[2] = z;
}
const N = 176, LIM = 1.06, ST = 2 * LIM / (N - 1), T = new Float32Array(N * N);
(() => {
  const D = [], V = [], L = [];
  for (const [x, y, z] of PTS) for (const s of x ? [1, -1] : [1]) { const a = s * x / 1000 - C[0], b = y / 1000 - C[1], c = z / 1000 - C[2], r = Math.hypot(a, b, c); D.push([a / r, b / r, c / r]); V.push(r); L.push(y > 15 || z < -10 ? 4e-3 : 2e-4); }
  const n = D.length, m = n + 4, A = Array.from({ length: m }, () => new Float64Array(m + 1));
  const phi = (p, q) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); return d * d * d; };
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] = phi(D[i], D[j]); A[i][i] += L[i]; const q = [1, ...D[i]]; for (let k = 0; k < 4; k++) A[i][n + k] = A[n + k][i] = q[k]; A[i][m] = V[i]; }   // (a trace of smoothing: hand-set points are never quite even)
  for (let c = 0; c < m; c++) { let p = c; for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; for (let r = c + 1; r < m; r++) { const f = A[r][c] / A[c][c]; if (f) for (let k = c; k <= m; k++) A[r][k] -= f * A[c][k]; } }
  const W = new Float64Array(m); for (let r = m - 1; r >= 0; r--) { let s = A[r][m]; for (let k = r + 1; k < m; k++) s -= A[r][k] * W[k]; W[r] = s / A[r][r]; }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const p = -LIM + i * ST, q = -LIM + j * ST, s = p * p + q * q, k = 2 / (1 + s), u = [k - 1, p * k, q * k];
    let v = W[n] + W[n + 1] * u[0] + W[n + 2] * u[1] + W[n + 3] * u[2]; for (let i2 = 0; i2 < n; i2++) v += W[i2] * phi(u, D[i2]);
    T[j * N + i] = v;
  }
})();
// the distance to that surface (negative inside), divided by its slope
export function headForm(ax, hy, hz) {
  const x = ax - C[0], y = hy - C[1], z = hz - C[2], r = Math.sqrt(x * x + y * y + z * z); if (r < 0.02) return r - 0.07;
  const k = 1 / (r + x), p = y * k, q = z * k, u = (p + LIM) / ST, v = (q + LIM) / ST;
  let i = Math.floor(u), j = Math.floor(v); i = i < 1 ? 1 : i > N - 3 ? N - 3 : i; j = j < 1 ? 1 : j > N - 3 ? N - 3 : j;
  const a = u - i, b = v - j, a2 = a * a, a3 = a2 * a, b2 = b * b, b3 = b2 * b;   // cubic B-spline: smooth to the second derivative
  const w0 = (1 - 3 * a + 3 * a2 - a3) / 6, w1 = (4 - 6 * a2 + 3 * a3) / 6, w2 = (1 + 3 * a + 3 * a2 - 3 * a3) / 6, w3 = a3 / 6, d0 = -(1 - 2 * a + a2) / 2, d1 = (-4 * a + 3 * a2) / 2, d2 = (1 + 2 * a - 3 * a2) / 2, d3 = a2 / 2;
  const e0 = (1 - 3 * b + 3 * b2 - b3) / 6, e1 = (4 - 6 * b2 + 3 * b3) / 6, e2 = (1 + 3 * b + 3 * b2 - 3 * b3) / 6, e3 = b3 / 6, f0 = -(1 - 2 * b + b2) / 2, f1 = (-4 * b + 3 * b2) / 2, f2 = (1 + 2 * b - 3 * b2) / 2, f3 = b2 / 2;
  const o = (j - 1) * N + i - 1;
  let R = 0, gu = 0, gv = 0;
  for (let t = 0; t < 4; t++) { const s = o + t * N, c0 = T[s], c1 = T[s + 1], c2 = T[s + 2], c3 = T[s + 3], l = c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3, E = t === 0 ? e0 : t === 1 ? e1 : t === 2 ? e2 : e3; R += l * E; gu += (c0 * d0 + c1 * d1 + c2 * d2 + c3 * d3) * E; gv += l * (t === 0 ? f0 : t === 1 ? f1 : t === 2 ? f2 : f3); }
  const g = (1 + p * p + q * q) / 2 / ST / r;
  return (r - R) / Math.sqrt(1 + (gu * gu + gv * gv) * g * g);
}
