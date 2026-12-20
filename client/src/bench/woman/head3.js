// head.js — the head and the neck as a signed distance field, in the head's own coordinates:
// ax = |x|, hy = y - HY (0 at about the top of the ears' root), hz = z - HZ (0 at about the ear hole's plane + 2 cm).
import { smin, smax, sph, ell, cap, rotEll, sstep, clamp } from './sdf.js';

export const HY = 1.659, HZ = 0.05;
// landmarks (head coordinates)
export const EYE_C = [0.0322, -0.0245, 0.0595], EYE_R = 0.0122;      // eyeball
export const EYE = [EYE_C[0], HY + EYE_C[1], HZ + EYE_C[2], EYE_R];
export const MOUTH_Y = -0.0905, MOUTH_W = 0.0246;
export const mouthLine = ax => MOUTH_Y - 3.0 * ax * ax;   // height of the line between the lips
const bump = (d, w) => Math.exp(-(d * d) / (w * w));
// the red of the lips: how far it reaches above and below the line of the mouth
export const lipTop = ax => { const w = Math.max(0, 1 - (ax / (MOUTH_W - 0.0005)) ** 2); return 0.0064 * Math.pow(w, 0.75) * (1 - 0.2 * Math.exp(-((ax / 0.004) ** 2))) + 0.0006; };
export const lipBot = ax => { const w = Math.max(0, 1 - (ax / (MOUTH_W - 0.003)) ** 2); return 0.0096 * Math.pow(w, 0.8) + 0.0004; };

// the opening between the lids, seen from the front: a lens between two arcs, tilted a little (outer corner higher)
const TILT = 0.06, CT = Math.cos(TILT), ST = Math.sin(TILT);
const EW = 0.0152, UP = 0.0042, DN = 0.0038, LSX = 0.0004, LSY = 0.0011;
const R1 = (EW * EW + UP * UP) / (2 * UP), R2 = (EW * EW + DN * DN) / (2 * DN);
export function lidOpening(ax, hy) {   // < 0 inside the opening
  const u0 = ax - EYE_C[0] - LSX, v0 = hy - EYE_C[1] + LSY;
  const u = u0 * CT + v0 * ST, v = -u0 * ST + v0 * CT;
  const a = Math.sqrt(u * u + (v - UP + R1) * (v - UP + R1)) - R1, b = Math.sqrt(u * u + (v + DN - R2) * (v + DN - R2)) - R2;
  return Math.max(a, b);
}
// a point on the edge of the upper (up = true) or lower lid, t = -1 (inner corner) .. 1 (outer corner): [ax, hy]
export function lidEdge(t, up) {
  const u = t * EW, v = up ? UP - R1 + Math.sqrt(R1 * R1 - u * u) : -DN + R2 - Math.sqrt(R2 * R2 - u * u);
  return [u * CT - v * ST + EYE_C[0] + LSX, u * ST + v * CT + EYE_C[1] - LSY];
}

// ---------------------------------------------------------------- the ear
// ear coordinates: e1 to the back, e2 up (leaning back), e3 out of the ear's plane (outward and a little back)
export const EAR_O = [0.0745, -0.036, -0.018];
const EAR = (() => {
  const yaw = 0.33, lean = -0.17;      // the plane stands off the head by ~24°, the ear leans back by ~10°
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cl = Math.cos(lean), sl = Math.sin(lean);
  // e1: backwards in the plane; e2: up; e3: normal
  const e1 = [sy, 0, -cy], e3 = [cy, 0, sy];
  const e2 = [e1[0] * sl, cl, e1[2] * sl], e1b = [e1[0] * cl, -sl, e1[2] * cl];
  return { e1: e1b, e2, e3 };
})();
// the rim: an arc of an ellipse in the ear's plane, as a chain of capsules
const RIM = [], ANTI = [];
for (let i = 0; i <= 9; i++) { const t = -1.15 + i / 9 * 4.25; RIM.push([0.0035 + 0.0135 * Math.cos(t), 0.004 + 0.027 * Math.sin(t)]); }   // from above the lobe at the back, over the top, to the front root
for (let i = 0; i <= 4; i++) { const t = -0.9 + i / 4 * 2.4; ANTI.push([0.001 + 0.0075 * Math.cos(t), 0.002 + 0.0165 * Math.sin(t)]); }
export const EAR_K = 0.0035;
let withEar = true;
export const setEar = on => { withEar = on; };
// how far the ear is from winning over the head there (below EAR_K the surface is the ear's)
export function earOver(ax, y, z) { const hy = y - HY, hz = z - HZ; withEar = false; const h = headCore(ax, hy, hz); withEar = true; return earD(ax, hy, hz) - h; }
function earD(ax, hy, hz) {
  const x = ax - EAR_O[0], y = hy - EAR_O[1], z = hz - EAR_O[2];
  const u = x * EAR.e1[0] + y * EAR.e1[1] + z * EAR.e1[2], v = x * EAR.e2[0] + y * EAR.e2[1] + z * EAR.e2[2], w = x * EAR.e3[0] + y * EAR.e3[1] + z * EAR.e3[2];
  // the plate
  let d = ell(u, v, w, 0.003, 0.003, -0.0012, 0.0165, 0.03, 0.0023);
  // rim
  let r = 1e9;
  for (let i = 0; i < RIM.length - 1; i++) { const a = RIM[i], b = RIM[i + 1], k = i / (RIM.length - 2); r = Math.min(r, cap(u, v, w, a[0], a[1], 0.0034, b[0], b[1], 0.0034, 0.0027 - 0.0006 * k, 0.0027 - 0.0006 * k)); }
  d = smin(d, r, 0.0035);
  // the inner ridge
  let a2 = 1e9;
  for (let i = 0; i < ANTI.length - 1; i++) { const a = ANTI[i], b = ANTI[i + 1]; a2 = Math.min(a2, cap(u, v, w, a[0], a[1], 0.0026, b[0], b[1], 0.0026, 0.0024, 0.0024)); }
  d = smin(d, a2, 0.003);
  // the shell hollowed, the hole
  d = smax(d, -ell(u, v, w, -0.0035, -0.003, 0.0045, 0.0072, 0.0118, 0.0068), 0.003);
  d = smax(d, -cap(u, v, w, 0.0075, 0.016, 0.0045, 0.0105, -0.002, 0.0045, 0.0022, 0.0018), 0.002);   // the groove between rim and ridge
  // lobe, the flap in front of the hole
  d = smin(d, ell(u, v, w, 0.0015, -0.0275, 0.0, 0.0062, 0.0075, 0.003), 0.005);
  d = smin(d, ell(u, v, w, -0.0105, -0.004, 0.0015, 0.0035, 0.0055, 0.0035), 0.004);
  return d;
}

// ---------------------------------------------------------------- the skull, the face
function lipU(ax, hy, hz) { return ell(ax, hy, hz, 0, -0.0853 - ax * ax * 5.5, 0.0905 - ax * ax * 10.5, 0.024, 0.0052, 0.0085); }
function lipL(ax, hy, hz) { return ell(ax, hy, hz, 0, -0.0972 + ax * ax * 2.0, 0.0878 - ax * ax * 12, 0.0205, 0.0066, 0.0088); }
export function headCore(ax, hy, hz) {
  let d = ell(ax, hy, hz, 0, 0.014, -0.014, 0.077, 0.077, 0.096);                                      // brain case
  d = smin(d, ell(ax, hy, hz, 0, 0.022, 0.036, 0.061, 0.046, 0.045), 0.03);                            // forehead
  d = smin(d, ell(ax, hy, hz, 0, -0.05, 0.022, 0.058, 0.07, 0.062), 0.03);                             // face
  d = smin(d, cap(ax, hy, hz, 0.033, -0.098, 0.004, 0.012, -0.124, 0.067, 0.0115, 0.0135), 0.024);       // jaw
  d = smin(d, cap(ax, hy, hz, 0.034, -0.095, 0.002, 0.048, -0.05, -0.006, 0.0105, 0.012), 0.024);        // ... its rising branch
  d = smin(d, ell(ax, hy, hz, 0, -0.123, 0.0755, 0.019, 0.016, 0.017), 0.018);                          // chin
  d = smin(d, ell(ax, hy, hz, 0, -0.105, 0.03, 0.028, 0.017, 0.044), 0.024);                           // under the jaw
  d = smin(d, ell(ax, hy, hz, 0.045, -0.044, 0.048, 0.017, 0.012, 0.02), 0.024);                       // cheekbone
  d = smin(d, cap(ax, hy, hz, 0.05, -0.043, 0.04, 0.062, -0.04, 0.0, 0.006, 0.005), 0.032);           // ... its arch to the ear
  d = smin(d, ell(ax, hy, hz, 0.043, -0.076, 0.012, 0.0095, 0.03, 0.02), 0.024);                         // chewing muscle
  d = smin(d, ell(ax, hy, hz, 0.047, -0.064, 0.016, 0.012, 0.022, 0.026), 0.026);                       // the side of the face under the arch
  d = smin(d, cap(ax, hy, hz, 0.0, -0.006, 0.0815, 0.05, -0.003, 0.0665, 0.009, 0.0075), 0.016);       // brow ridge
  d = smin(d, ell(ax, hy, hz, 0, -0.083, 0.061, 0.03, 0.03, 0.032), 0.018);                            // muzzle
  d = smin(d, ell(ax, hy, hz, 0.031, -0.072, 0.045, 0.014, 0.024, 0.021), 0.02);                        // cheek
  d += 0.0022 * Math.exp(-(((ax - 0.047) / 0.014) ** 2 + ((hy + 0.08) / 0.02) ** 2 + ((hz - 0.04) / 0.02) ** 2));   // the hollow of the cheek
  d += 0.0015 * Math.exp(-(((ax - 0.06) / 0.012) ** 2 + (hy / 0.02) ** 2 + ((hz - 0.045) / 0.018) ** 2));              // the temple
  if (hz > 0.02 && hy < 0.03 && ax < 0.07) {
    // eye: socket, the lids as a shell round the eyeball, the opening
    d = smax(d, -sph(ax, hy, hz, 0.0325, -0.0275, 0.0795, 0.0142), 0.012);
    const lid = sph(ax, hy, hz, EYE_C[0], EYE_C[1], EYE_C[2], EYE_R + 0.0021);
    d = smin(d, lid, 0.0055);
    if (lid < 0.012) {
      const lo = lidOpening(ax, hy);
      d += 0.002 * bump(lo - 0.0042, 0.0014) * sstep(-0.004, 0.004, hy - EYE_C[1]) * sstep(0.0, -0.006, lid);   // the fold of the upper lid
      d -= 0.001 * bump(lo - 0.0045, 0.003) * sstep(0.002, -0.004, hy - EYE_C[1]) * sstep(0.004, -0.004, lid); // the lower lid's fullness
      d = smax(d, -Math.max(lo, hz < EYE_C[2] ? EYE_C[2] - hz : 0, -(lid + 0.006)), 0.0012);
    }
    d += 0.0011 * bump(hy + 0.0315 + 0.6 * (ax - 0.016), 0.0032) * sstep(0.011, 0.017, ax) * sstep(0.04, 0.03, ax) * sstep(0.05, 0.062, hz);   // the groove from the eye's corner down the cheek
    // nose
    let n = cap(ax, hy, hz, 0, -0.017, 0.081, 0, -0.04, 0.0975, 0.0068, 0.0072);
    n = smin(n, cap(ax, hy, hz, 0, -0.04, 0.0975, 0, -0.056, 0.109, 0.0072, 0.0082), 0.004);
    n = smin(n, ell(ax, hy, hz, 0, -0.0565, 0.1112, 0.0088, 0.008, 0.0088), 0.006);                    // tip
    n = smin(n, ell(ax, hy, hz, 0.0122, -0.0628, 0.097, 0.0066, 0.0062, 0.0092), 0.009);               // wing
    n = smin(n, cap(ax, hy, hz, 0, -0.064, 0.108, 0, -0.0672, 0.094, 0.0036, 0.004), 0.004);           // the bridge between the nostrils
    d = smin(d, n, 0.011);
    d = smax(d, -ell(ax, hy, hz, 0.0074, -0.0676, 0.0992, 0.0032, 0.003, 0.0052), 0.002);              // nostril
    if (hy < -0.06) {
      // lips
      d = smin(d, Math.min(lipU(ax, hy, hz), lipL(ax, hy, hz)), 0.005);
      const ml = mouthLine(ax);
      d += 0.0014 * bump(ax, 0.0036) * sstep(-0.0835, -0.079, hy) * sstep(-0.068, -0.073, hy) * sstep(0.085, 0.095, hz);   // the groove under the nose
      d += (0.0005 + 0.0016 * sstep(MOUTH_W, 0.006, ax)) * bump(hy - ml, 0.0021) * sstep(MOUTH_W + 0.004, MOUTH_W - 0.002, ax) * sstep(0.06, 0.07, hz);   // the line of the mouth
      d += 0.001 * bump(ax - MOUTH_W - 0.001, 0.005) * bump(hy - ml, 0.005) * sstep(0.06, 0.07, hz);   // the corner
      d += 0.0011 * bump(hy + 0.1085 - ax * ax * 4, 0.0042) * sstep(0.024, 0.012, ax) * sstep(0.07, 0.085, hz);           // the fold over the chin
      // the fold from the nose's wing to the corner of the mouth
      const t = clamp((-0.062 - hy) / 0.034, 0, 1), fx = 0.0205 + 0.0125 * t + 0.004 * Math.sin(t * 3.14);
      d += 0.001 * bump(ax - fx, 0.0035) * sstep(0, 0.12, t) * sstep(1.25, 0.75, t) * sstep(0.06, 0.075, hz);
    }
  }
  if (ax > 0.05 && hz < 0.02 && hz > -0.06 && hy > -0.095 && hy < 0.012) {
    const e = earD(ax, hy, hz);
    if (withEar) d = smin(d, e, EAR_K);
    else d += 0.0016 * sstep(EAR_K * 1.5, EAR_K * 0.6, e - d);   // without the ear: a shallow bed for the ear's patch to lie in
  }
  return d;
}
function neck(ax, y, z) {
  let d = cap(ax, y, z, 0, 1.42, -0.022, 0, 1.6, 0.03, 0.0505, 0.0455);
  d = smin(d, sph(ax, y, z, 0, 1.533, 0.052, 0.01), 0.025);                                             // larynx
  d = smin(d, cap(ax, y, z, 0.012, 1.443, 0.05, 0.059, 1.592, 0.014, 0.0095, 0.009), 0.02);          // the muscle from the collar bone to behind the ear
  return d;
}
const boxd = (x, y, z, x0, x1, y0, y1, z0, z1) => { const dx = Math.max(x0 - x, x - x1, 0), dy = Math.max(y0 - y, y - y1, 0), dz = Math.max(z0 - z, z - z1, 0); return Math.sqrt(dx * dx + dy * dy + dz * dz); };
export function headNeck(ax, y, z) {
  const b = boxd(ax, y, z, 0, 0.1, 1.38, 1.752, HZ - 0.112, HZ + 0.122);
  if (b > 0.04) return b;
  let d = y > 1.45 ? headCore(ax, y - HY, z - HZ) : 1;
  if (y < 1.67) d = smin(d, neck(ax, y, z), 0.02);
  return d;
}
