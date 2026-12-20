// The boar's body as a signed distance field (metres, +y up, faces +z), symmetric in x.
// Trunk, skull and lower jaw are "lofts": a cross-section (super-ellipse, narrower at the top) swept along an
// axis, with the top line, the bottom line and the half width drawn as splines -> the silhouette is drawn, not guessed.
// Legs and muscle masses are round cones and ellipsoids, joined with smooth unions.
const abs = Math.abs, sqrt = Math.sqrt, min = Math.min, max = Math.max, pow = Math.pow;

export const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return max(a, b) + h * h * k * 0.25; };
export const sstep = (a, b, x) => { const t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// head frame: origin at the skull base, s along the snout axis (forward and down), t perpendicular (up)
export const HS = 1.07, HY = 0.70, HZ = 0.42, ESY = -0.495, ESZ = 0.869, ETY = 0.869, ETZ = 0.495;
export const headToWorld = (x, t, s) => [x * HS, HY + (s * ESY + t * ETY) * HS, HZ + (s * ESZ + t * ETZ) * HS];

function lut(rows, col, N = 200) {
  const n = rows.length, t0 = rows[0][0], t1 = rows[n - 1][0], m = [];
  for (let i = 0; i < n; i++) { const a = rows[max(i - 1, 0)], b = rows[min(i + 1, n - 1)]; m.push((b[col] - a[col]) / (b[0] - a[0])); }
  const tab = new Float32Array(N + 2); let seg = 0;
  for (let q = 0; q <= N; q++) {
    const t = t0 + (t1 - t0) * q / N; while (seg < n - 2 && t > rows[seg + 1][0]) seg++;
    const a = rows[seg], b = rows[seg + 1], h = b[0] - a[0], u = (t - a[0]) / h, u2 = u * u, u3 = u2 * u;
    tab[q] = (2 * u3 - 3 * u2 + 1) * a[col] + (u3 - 2 * u2 + u) * h * m[seg] + (-2 * u3 + 3 * u2) * b[col] + (u3 - u2) * h * m[seg + 1];
  }
  tab[N + 1] = tab[N]; const sc = N / (t1 - t0);
  return t => { const q = (t - t0) * sc; if (q <= 0) return tab[0]; if (q >= N) return tab[N]; const i = q | 0; return tab[i] + (tab[i + 1] - tab[i]) * (q - i); };
}

// rows: [s, top, bottom, halfWidth]; p = super-ellipse exponent, k = taper (narrower at the top), capA/capB = end depth
function loft(rows, p, k, capA, capB) {
  const s0 = rows[0][0], s1 = rows[rows.length - 1][0], T = lut(rows, 1), B = lut(rows, 2), W = lut(rows, 3), ip = 1 / p;
  return (x, t, s) => {
    let q = 0, sc = s;
    if (s < s0) { q = (s0 - s) / capA; sc = s0; } else if (s > s1) { q = (s - s1) / capB; sc = s1; }
    const top = T(sc), bot = B(sc), w = W(sc), ry = (top - bot) * 0.5, v = (t - (top + bot) * 0.5) / ry;
    const u = x / (w * (1 - k * max(-1.4, min(1.4, v))));
    let n = pow(pow(abs(u), p) + pow(abs(v), p), ip);
    if (q > 0) n = sqrt(n * n + q * q);
    return (n - 1) * min(ry, w);
  };
}

function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k0 = sqrt(a * a + b * b + c * c);
  if (k0 < 1e-6) return -min(rx, ry, rz);
  const a1 = a / rx, b1 = b / ry, c1 = c / rz; return k0 * (k0 - 1) / sqrt(a1 * a1 + b1 * b1 + c1 * c1);
}
function rc(x, y, z, ax, ay, az, bx, by, bz, r1, r2) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  let t = (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz); t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = px - dx * t, qy = py - dy * t, qz = pz - dz * t;
  return sqrt(qx * qx + qy * qy + qz * qz) - (r1 + (r2 - r1) * t);
}
const sph = (x, y, z, cx, cy, cz, r) => sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy) + (z - cz) * (z - cz)) - r;

// ---- the drawn profiles -------------------------------------------------------------------------------------
const TRUNK = [  // z, top, bottom, half width
  [-0.60, 0.745, 0.500, 0.130],
  [-0.48, 0.800, 0.440, 0.165],
  [-0.33, 0.815, 0.400, 0.178],
  [-0.14, 0.825, 0.365, 0.188],
  [0.05, 0.865, 0.350, 0.188],
  [0.20, 0.915, 0.350, 0.178],
  [0.32, 0.910, 0.375, 0.165],
  [0.44, 0.850, 0.425, 0.140],
  [0.52, 0.790, 0.470, 0.118],
];
const SKULL = [  // s, top, bottom, half width (head frame)
  [0.00, 0.120, -0.100, 0.112],
  [0.10, 0.122, -0.095, 0.114],
  [0.20, 0.104, -0.070, 0.098],
  [0.30, 0.082, -0.040, 0.066],
  [0.40, 0.063, -0.022, 0.049],
  [0.50, 0.052, -0.022, 0.043],
];
const JAW = [
  [0.02, -0.055, -0.150, 0.092],
  [0.12, -0.048, -0.146, 0.088],
  [0.22, -0.038, -0.112, 0.068],
  [0.32, -0.026, -0.076, 0.048],
  [0.42, -0.018, -0.054, 0.037],
  [0.462, -0.016, -0.050, 0.034],
];
const trunk = loft(TRUNK, 2.35, 0.24, 0.05, 0.06);
const skull = loft(SKULL, 2.3, 0.22, 0.06, 0.010);
const jaw = loft(JAW, 2.2, -0.05, 0.05, 0.022);
export const EYE = { x: 0.090, t: 0.058, s: 0.185 };

// far = the LOD shape: legs a little thicker and down to the ground (no separate hooves there)
export function makeSDF(far) {
  const e = far ? 0.011 : 0, py = far ? 0.036 : 0.04;
  return function f(x, y, z) {
    x = abs(x);
    let d = 1e3;
    if (z < 0.70) d = trunk(x, y, z);
    if (z > 0.30) {
      const dy = (y - HY) / HS, dz = (z - HZ) / HS, s = dy * ESY + dz * ESZ, t = dy * ETY + dz * ETZ, xw = x; x /= HS;
      let h = skull(x, t, s);
      h = smin(h, ell(x, t, s, 0.0, 0.016, 0.497, 0.050, 0.046, 0.016), 0.010);        // snout disc
      h = smin(h, ell(x, t, s, 0.050, -0.012, 0.345, 0.017, 0.022, 0.034), 0.014);     // flange over the upper canine
      h = smin(h, jaw(x, t, s), 0.016);
      h = smin(h, ell(x, t, s, 0.040, -0.040, 0.365, 0.016, 0.018, 0.024), 0.012);     // root of the lower tusk
      h = smin(h, ell(x, t, s, 0.078, -0.040, 0.075, 0.048, 0.090, 0.090), 0.035);     // jowl
      h = smin(h, ell(x, t, s, 0.058, 0.101, 0.165, 0.030, 0.019, 0.050), 0.025);      // brow
      h = smax(h, -sph(x, t, s, EYE.x + 0.004, EYE.t, EYE.s, 0.019), 0.012);          // eye socket
      d = smin(d, h * HS, 0.05); x = xw;
    }
    if (z < -0.10 && y < 0.92) {
      const dy = y - 0.60, dz = z + 0.44, ly = dy * 0.905 - dz * 0.426, lz = dy * 0.426 + dz * 0.905;
      let g = ell(x, ly, lz, 0.092, 0, 0, 0.092, 0.200, 0.150);                        // ham
      g = smin(g, rc(x, y, z, 0.115, 0.43, -0.35, 0.115, 0.265, -0.535, 0.078, 0.034 + e), 0.05);   // gaskin
      let l = rc(x, y, z, 0.115, 0.255, -0.54, 0.115, 0.09, -0.52, 0.031 + e, 0.027 + e);
      l = smin(l, sph(x, y, z, 0.115, 0.275, -0.562, 0.024 + e), 0.02);                // point of the hock
      l = smin(l, sph(x, y, z, 0.115, 0.085, -0.52, 0.033 + e), 0.015);
      l = smin(l, rc(x, y, z, 0.115, 0.085, -0.52, 0.115, py, -0.497, 0.030 + e, 0.029 + e), 0.012);
      g = smin(g, l, 0.022);
      g = smin(g, ell(x, y, z, 0, 0.495, -0.595, 0.050, 0.058, 0.048), 0.03);
      d = smin(d, g, 0.05);
    }
    if (z > 0.0 && z < 0.55 && y < 0.95) {
      const dy = y - 0.61, dz = z - 0.275, ly = dy * 0.905 - dz * 0.426, lz = dy * 0.426 + dz * 0.905;
      let g = ell(x, ly, lz, 0.105, 0, 0, 0.075, 0.200, 0.115);                        // shoulder
      g = smin(g, rc(x, y, z, 0.11, 0.55, 0.32, 0.11, 0.43, 0.235, 0.085, 0.062), 0.05);
      let l = rc(x, y, z, 0.11, 0.43, 0.235, 0.11, 0.235, 0.265, 0.060, 0.036 + e);    // forearm
      l = smin(l, sph(x, y, z, 0.11, 0.415, 0.195, 0.036), 0.03);                      // elbow
      l = smin(l, sph(x, y, z, 0.11, 0.228, 0.268, 0.038 + e), 0.02);                  // carpus
      l = smin(l, rc(x, y, z, 0.11, 0.228, 0.265, 0.11, 0.09, 0.27, 0.030 + e, 0.027 + e), 0.015);
      l = smin(l, sph(x, y, z, 0.11, 0.085, 0.27, 0.032 + e), 0.015);
      l = smin(l, rc(x, y, z, 0.11, 0.085, 0.27, 0.11, py, 0.288, 0.030 + e, 0.029 + e), 0.012);
      g = smin(g, l, 0.03);
      d = smin(d, g, 0.05);
    }
    return d;
  };
}

// ---- colour (linear RGB) + fur amount (alpha: 1 = bristly coat, 0 = smooth and glossy) ---------------------------
function hash(i, j, k) { let h = (i * 374761393 + j * 668265263 + k * 1274126177) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
export function vnoise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(hash(i, j, k), hash(i + 1, j, k), u), L(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
    L(L(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), L(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
}
export function bodyColor(x, y, z, ny, out, far) {
  const ax = abs(x) / HS, dy = (y - HY) / HS, dz = (z - HZ) / HS, s = dy * ESY + dz * ESZ, t = dy * ETY + dz * ETZ;
  let r = 0.086, g = 0.066, b = 0.050, a = 1;
  const nz = vnoise(x * 6 + 3.1, y * 6, z * 6) * 0.6 + vnoise(x * 17, y * 17 + 7, z * 17) * 0.4;
  let m = 0.74 + 0.52 * nz;
  // grizzled, lighter flanks; dark along the back
  const fl = sstep(0.75, 0.45, y) * sstep(0.30, 0.42, y) * sstep(-0.7, -0.3, z) * sstep(0.5, 0.3, z);
  r += 0.040 * fl; g += 0.034 * fl; b += 0.027 * fl;
  m *= 1 - 0.36 * (1 - sstep(0.0, 0.13, abs(x))) * sstep(0.2, 0.8, ny) * sstep(0.62, 0.48, z);
  // legs lighter
  let k = sstep(0.44, 0.20, y) * 0.95;
  r += (0.185 - r) * k; g += (0.148 - g) * k; b += (0.112 - b) * k;
  k = sstep(0.075, 0.035, y); r *= 1 - 0.75 * k; g *= 1 - 0.75 * k; b *= 1 - 0.75 * k;   // dark at the coronet
  if (z > 0.4) {
    // cheeks and jaw: a lighter grizzle
    k = sstep(0.02, 0.10, s) * sstep(0.34, 0.16, s) * sstep(0.02, -0.06, t) * 0.55;
    r += (0.150 - r) * k; g += (0.118 - g) * k; b += (0.088 - b) * k;
    // snout tip lighter
    k = sstep(0.30, 0.46, s) * 0.9; r += (0.250 - r) * k; g += (0.200 - g) * k; b += (0.160 - b) * k;
    // the disc: bare, moist skin
    k = sstep(0.489, 0.500, s); r += (0.150 - r) * k; g += (0.082 - g) * k; b += (0.072 - b) * k; a -= 0.6 * k;
    // dark skin round the eye
    const ex = ax - EYE.x, et = t - EYE.t, es = s - EYE.s; k = sstep(0.032, 0.012, sqrt(ex * ex + et * et + es * es));
    r *= 1 - 0.7 * k; g *= 1 - 0.7 * k; b *= 1 - 0.7 * k; a -= 0.3 * k;
    // mouth line
    k = sstep(0.012, 0.003, abs(t + 0.020 - 0.035 * sstep(0.42, 0.20, s))) * sstep(0.18, 0.24, s) * sstep(0.47, 0.44, s) * sstep(0.02, 0.035, ax) * 0.6;
    r *= 1 - k; g *= 1 - k; b *= 1 - k;
  }
  m *= 0.70 + 0.30 * sstep(-0.9, 0.15, ny);           // under side in shade
  if (far) m *= 0.76;
  out[0] = r * m; out[1] = g * m; out[2] = b * m; out[3] = a;
  return out;
}
