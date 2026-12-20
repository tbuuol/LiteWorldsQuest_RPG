// head.js — the head and the neck as a signed distance field, in the head's own coordinates:
// ax = |x|, hy = y - HY (0 at about the top of the ears' root), hz = z - HZ (0 at about the ear hole's plane + 2 cm).
import { smin, smax, sph, ell, cap, sstep, clamp, profile } from './sdf.js';
import { headForm } from './form.js';

export const HY = 1.659, HZ = 0.05;
// landmarks (head coordinates)
export const EYE_C = [0.0322, -0.0245, 0.0608], EYE_R = 0.0122;      // eyeball
export const EYE = [EYE_C[0], HY + EYE_C[1], HZ + EYE_C[2], EYE_R];
export const MOUTH_Y = -0.087, MOUTH_W = 0.0238;
export const mouthLine = ax => MOUTH_Y - 1.3 * ax * ax;   // height of the line between the lips
const bump = (d, w) => Math.exp(-(d * d) / (w * w));
// the red of the lips: how far it reaches above and below the line of the mouth
export const lipTop = ax => { const w = Math.max(0, 1 - (ax / (MOUTH_W - 0.0005)) ** 2); return 0.0071 * Math.pow(w, 0.75) * (1 - 0.2 * Math.exp(-((ax / 0.004) ** 2))) + 0.0006; };
export const lipBot = ax => { const w = Math.max(0, 1 - (ax / (MOUTH_W - 0.003)) ** 2); return 0.0104 * Math.pow(w, 0.8) + 0.0004; };

// the opening between the lids, seen from the front: a lens between two arcs, tilted (outer corner higher). The pupil
// is not in its middle: the inner corner lies 14.3 mm from it, the outer one 12.4 mm (there the lid still lies on the
// ball). The upper arc is highest towards the nose, the lower one lowest towards the temple.
const TILT = 0.09, CT = Math.cos(TILT), ST = Math.sin(TILT);
export const EW = 0.0139, LSX = -0.00095, LSY = 0.0013, UP = 0.0047, DN = 0.0037;
const SKU = 0.0018, SKD = 0.0016;
const R1 = (EW * EW + UP * UP) / (2 * UP), R2 = (EW * EW + DN * DN) / (2 * DN);
let LU = 0, LV = 0;     // the last point asked, in the opening's own coordinates
export function lidOpening(ax, hy) {   // < 0 inside the opening
  const u0 = ax - EYE_C[0] - LSX, v0 = hy - EYE_C[1] + LSY;
  const u = u0 * CT + v0 * ST, v = -u0 * ST + v0 * CT, q = Math.max(0, 1 - (u / EW) * (u / EW));
  LU = u; LV = v;
  const uu = u + SKU * q, ul = u - SKD * q;
  const a = Math.sqrt(uu * uu + (v - UP + R1) * (v - UP + R1)) - R1, b = Math.sqrt(ul * ul + (v + DN - R2) * (v + DN - R2)) - R2;
  return Math.max(a, b);
}
// a point on the edge of the upper (up = true) or lower lid, t = -1 (inner corner) .. 1 (outer corner): [ax, hy]
export function lidEdge(t, up) {
  const u = t * EW, q = Math.max(0, 1 - t * t), uu = up ? u + SKU * q : u - SKD * q;
  const v = up ? UP - R1 + Math.sqrt(Math.max(0, R1 * R1 - uu * uu)) : -DN + R2 - Math.sqrt(Math.max(0, R2 * R2 - uu * uu));
  return [u * CT - v * ST + EYE_C[0] + LSX, u * ST + v * CT + EYE_C[1] - LSY];
}

// ---------------------------------------------------------------- the ear
// ear coordinates: u to the back, v up (leaning back), w out of the ear's plane (outward and a little back)
export const EAR_O = [0.0772, -0.036, -0.018];
const EAR = (() => {
  const yaw = 0.25, lean = -0.2;      // the plane stands off the head by ~14°, the ear leans back by ~11°
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cl = Math.cos(lean), sl = Math.sin(lean);
  const e1 = [sy, 0, -cy], e3 = [cy, 0, sy];
  const e2 = [e1[0] * sl, cl, e1[2] * sl], e1b = [e1[0] * cl, -sl, e1[2] * cl];
  return { e1: e1b, e2, e3 };
})();
export const EAR_K = 0.003;
let withEar = true;
export const setEar = on => { withEar = on; };
// how far the ear is from winning over the head there (below EAR_K the surface is the ear's)
export function earOver(ax, y, z) { const hy = y - HY, hz = z - HZ; withEar = false; const h = headCore(ax, hy, hz); withEar = true; return earD(ax, hy, hz) - h; }
// the ear's outline in its plane: an egg, wider at the top; a pseudo distance to it (negative inside)
const egg = (u, v, a, b) => { const k = 1 + 0.2 * clamp(v / 0.03, -1, 1); u /= k; const k0 = Math.hypot(u / a, v / b); if (k0 < 1e-6) return -Math.min(a, b); return k0 * (k0 - 1) / Math.hypot(u / (a * a), v / (b * b)); };
function earD(ax, hy, hz) {
  const x = ax - EAR_O[0], y = hy - EAR_O[1], z = hz - EAR_O[2];
  const u = x * EAR.e1[0] + y * EAR.e1[1] + z * EAR.e1[2], v = x * EAR.e2[0] + y * EAR.e2[1] + z * EAR.e2[2], w = x * EAR.e3[0] + y * EAR.e3[1] + z * EAR.e3[2];
  const pu = u - 0.003, pv = v - 0.002, e = egg(pu, pv, 0.0142, 0.029), ang = Math.atan2(pv / 0.029, pu / 0.0142);
  // the plate: thin, of one thickness, its edge rounded
  let d = smax(e, Math.abs(w + 0.0002) - 0.0013, 0.0014);
  // the rim: a roll along the edge, standing out of the plate, from the front over the top and down the back; it runs out above the lobe
  const rollK = sstep(-1.35, -0.75, ang) * (ang < 2.75 ? 1 : sstep(3.1, 2.75, ang));
  d = smin(d, Math.hypot(e + 0.0021, w - 0.0002 - 0.0013 * rollK) - (0.0005 + 0.0019 * rollK), 0.0018);
  d += 0.0011 * bump(e + 0.0062, 0.0017) * rollK * sstep(0.0, 0.0012, w);                               // the furrow inside the rim
  d = smin(d, cap(u, v, w, -0.0108, 0.0105, 0.0015, -0.0022, 0.0018, 0.0006, 0.0021, 0.0019), 0.002);     // ... its root, running back into the bowl
  // the inner ridge: a roll along a smaller egg, on the back half; its upper end splits in two
  const e2 = egg(u - 0.0012, v + 0.0025, 0.0085, 0.0165);
  d = smin(d, Math.hypot(e2, w - 0.001) - 0.0023 * sstep(-0.0035, 0.002, u) * sstep(-0.018, -0.012, v) * sstep(0.02, 0.012, v), 0.002);
  d = smin(d, cap(u, v, w, 0.0062, 0.0115, 0.001, -0.004, 0.0128, 0.0008, 0.0021, 0.0018), 0.002);
  // where the ear grows out of the head: behind the bowl
  d = smin(d, ell(u, v, w, 0.0, -0.003, -0.0052, 0.0085, 0.0135, 0.0058), 0.004);
  // the bowl, the hole
  d = smax(d, -ell(u, v, w, 0.0004, -0.0048, 0.0044, 0.0062, 0.0086, 0.0052), 0.0022);
  d = smax(d, -ell(u, v, w, -0.0058, -0.004, 0.001, 0.003, 0.0034, 0.006), 0.002);
  // the flap in front of the hole and the small knob opposite; the lobe, grown on to the cheek at its front
  d = smin(d, ell(u, v, w, -0.0112, -0.0046, 0.0018, 0.0028, 0.0044, 0.0027), 0.003);
  d = smin(d, ell(u, v, w, 0.004, -0.0158, 0.0016, 0.0034, 0.0029, 0.0026), 0.0025);
  d = smin(d, ell(u, v, w, 0.0006, -0.026, 0.0, 0.0062, 0.0072, 0.0026), 0.004);
  d = smin(d, ell(u, v, w, -0.005, -0.0235, -0.0022, 0.0055, 0.0065, 0.0032), 0.004);
  return d;
}

// ---------------------------------------------------------------- the face on the head's form (form.js)
// the nose by height: crest, half width at 16 mm below the crest, how square the crest is. Under the tip the crest
// runs back along the bridge between the nostrils.
const NOSE = profile([[-0.0781, 0.084, 0.0078, 2.0], [-0.0716, 0.0878, 0.008, 2.0], [-0.067, 0.0935, 0.0085, 2.0], [-0.0637, 0.0996, 0.0093, 2.1], [-0.0605, 0.1056, 0.0089, 2.2], [-0.0569, 0.1082, 0.0092, 2.3], [-0.053, 0.1092, 0.0092, 2.3], [-0.0484, 0.1076, 0.0088, 2.25], [-0.0419, 0.1032, 0.0085, 2.2], [-0.0335, 0.0978, 0.0082, 2.15], [-0.0251, 0.0922, 0.008, 2.1], [-0.0167, 0.0872, 0.0082, 2.05], [-0.0093, 0.0852, 0.011, 2.0], [0.0, 0.0838, 0.017, 2], [0.01, 0.0795, 0.02, 2]], 0.0004);
const no = [0, 0, 0], np = [0, 0, 0];
function nose(ax, hy, hz) {
  NOSE(hy, no); NOSE(hy + 0.0008, np);
  const t = ax / no[1], tp = Math.pow(t, no[2]), sl = t > 1e-4 ? 0.016 * no[2] * tp / t / no[1] : 0, sy = (np[0] - no[0]) / 0.0008;
  let n = (hz - no[0] + 0.016 * tp) / Math.sqrt(1 + sl * sl + sy * sy);
  n = smax(n, hy - 0.004, 0.012); n = smax(n, -0.0672 - hy, 0.005); n = smax(n, 0.066 - hz, 0.01);
  n = smin(n, ell(ax, hy, hz, 0.0026, -0.0522, 0.1016, 0.005, 0.0056, 0.0066), 0.008);                // the tip's two small domes
  n = smin(n, ell(ax, hy, hz, 0.0092, -0.0568, 0.0926, 0.0042, 0.0058, 0.0098), 0.009);                // wing
  return n;
}
// one lip as a roll: v = 0 at the line of the mouth, 1 at the edge of the red
const roll = (v, top) => v <= 0 ? 0 : v < top ? Math.sin(v / top * 1.5708) : v < 1.6 ? 0.5 + 0.5 * Math.cos((v - top) / (1.6 - top) * Math.PI) : 0;
let withLids = true;
export const setLids = on => { withLids = on; };   // off: the skin over the eye as if there were no opening (lids.js lays the lids' band on it)
export function headCore(ax, hy, hz) {
  let d = headForm(ax, hy, hz);
  if (d > 0.034 && !(ax > 0.05 && hz < 0.03)) return d;
  if (hz > 0.02 && hy < 0.05 && ax < 0.07) {
    // the brow's muscle, hanging over the socket towards the outside
    d = smin(d, cap(ax, hy, hz, 0.011, -0.004, 0.0752, 0.028, -0.001, 0.0728, 0.003, 0.003), 0.018);
    d = smin(d, cap(ax, hy, hz, 0.028, -0.001, 0.0728, 0.051, -0.0105, 0.0555, 0.003, 0.0022), 0.02);
    // eye: the lids as a shell round the eyeball, the opening
    const er = Math.hypot(ax - EYE_C[0], hy - EYE_C[1], hz - EYE_C[2]), lid = er - (EYE_R + 0.0021);
    d = smin(d, lid, 0.0055);
    if (lid < 0.012) {
      const lo = lidOpening(ax, hy), u = LU, v = LV, q = Math.max(0, 1 - (u / EW) * (u / EW));
      const upM = sstep(-0.0015, 0.0015, v) * sstep(0.008, 0.0, lid), dnM = sstep(0.0015, -0.0015, v) * sstep(0.006, -0.002, lid);
      const cr = 0.0012 + 0.0022 * q;                                                                  // the fold's distance from the lid's edge
      if (false) d += 0.0010 * bump(lo - cr, 0.0013) * upM * sstep(-1.25, -0.9, u / EW) * sstep(1.45, 1.0, u / EW);                    // the fold of the upper lid
      d -= 0.0008 * bump(lo - cr - 0.0046, 0.0036) * upM * (0.55 + 0.75 * sstep(-0.006, 0.008, u));                          // the skin over it, heavier to the outside
      d -= 0.0005 * bump(lo - 0.0018, 0.0016) * dnM;                                                                       // the lower lid's roll
      if (withLids) d = smax(d, -Math.max(lo - 0.0022 * sstep(0.0148, 0.0118, Math.abs(u)), EYE_R - 0.0012 - er, lid - 0.0045, EYE_C[2] + 0.002 - hz), 0.0009);                            // the opening: down to just under the ball's surface
    }
    if (withLids) d = smin(d, ell(ax, hy, hz, EYE_C[0] - 0.0128, EYE_C[1] - 0.0026, EYE_C[2] + 0.0052, 0.0027, 0.0021, 0.0036), 0.0012);   // the small flesh in the inner corner
    // the bag under the eye and the groove that bounds it, from the inner corner outward and down
    { const gy = -0.0345 - 0.0065 * sstep(0.012, 0.03, ax) + 9 * Math.max(0, ax - 0.033) * Math.max(0, ax - 0.033), m = sstep(0.012, 0.018, ax) * sstep(0.048, 0.036, ax) * sstep(0.05, 0.062, hz);
      d += 0.0004 * bump(hy - gy, 0.003) * m; d -= 0.0003 * bump(hy - gy - 0.0045, 0.003) * m; }
    d = smin(d, nose(ax, hy, hz), 0.008);
    const fr = sstep(0.06, 0.068, hz);
    if (hy < -0.035 && hz > 0.06) {
      const wr = Math.hypot((ax - 0.0096) / 0.0072, (hy + 0.0568) / 0.0078) - 1;
      d += 0.0006 * bump(wr, 0.28) * sstep(0.008, 0.0125, ax) * sstep(-0.069, -0.0625, hy) * fr;                                 // the groove round the wing
      d = smax(d, -ell(ax + 0.25 * (hz - 0.098), hy - 0.25 * (hz - 0.098), hz, 0.0056, -0.0658, 0.0972, 0.0026, 0.004, 0.0056), 0.003);   // nostril
    }
    if (hy < -0.05) {
      const ml = mouthLine(ax), e = ax / (MOUTH_W + 0.001), H = Math.pow(Math.max(0, 1 - e * e), 0.6), dy = hy - ml;
      // the lips: two rolls on the form, the upper one drawn down a little in its middle
      if (dy > 0) d -= (0.0038 + 0.0008 * bump(ax, 0.005)) * H * roll(dy / Math.max(lipTop(ax) + 0.0004, 0.0042), 0.5) * fr;
      else d -= (0.0046 - 0.0006 * bump(ax, 0.003)) * H * roll(-dy / Math.max(lipBot(ax) + 0.0004, 0.0048), 0.55) * fr;
      d += 0.0011 * bump(ax, 0.0034) * sstep(-0.081, -0.0765, hy) * sstep(-0.0645, -0.0695, hy) * fr;                    // the groove under the nose
      d -= 0.0005 * bump(ax - 0.0055, 0.0024) * sstep(-0.081, -0.0765, hy) * sstep(-0.0645, -0.0695, hy) * fr;           // ... its two ridges
      d += 0.0007 * bump(dy, 0.0017) * sstep(MOUTH_W + 0.0035, MOUTH_W - 0.003, ax) * fr;                              // the line of the mouth (its dark is painted)
      d += 0.0012 * bump(ax - MOUTH_W - 0.0005, 0.005) * bump(dy + 0.0004, 0.005) * fr;                               // the corner
      d -= 0.0007 * bump(ax - MOUTH_W - 0.0085, 0.006) * bump(dy, 0.011) * fr;                                        // the knot of muscle beside it
      d += 0.0008 * bump(hy + 0.1045 - ax * ax * 5, 0.004) * sstep(0.024, 0.01, ax) * fr;                             // the fold over the chin
      const t = clamp((-0.054 - hy) / 0.038, 0, 1), fx = 0.0195 + 0.0135 * t + 0.0028 * Math.sin(t * 3.14);           // the fold from the nose's wing to the corner of the mouth
      d += 0.0004 * bump(ax - fx, 0.0032) * sstep(0, 0.16, t) * sstep(1.05, 0.55, t) * fr;
      d -= 0.0005 * bump(ax - fx - 0.0065, 0.0055) * sstep(0, 0.2, t) * sstep(1.1, 0.5, t) * fr;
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
  d = smin(d, cap(ax, y, z, 0.012, 1.443, 0.05, 0.057, 1.604, 0.012, 0.0095, 0.007), 0.02);          // the muscle from the collar bone to behind the ear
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

// ---------------------------------------------------------------- the lines of the forehead
// One description for the paint (atlas.js) and for the shape of an old face (sliders.js), so that the furrow in the
// shape and the drawn line are the same line. Each: height at the middle, wave's height, its frequency and phase, tilt,
// half width. x is signed: the lines are not the same left and right.
export const FLINES = [[0.0195, 0.001, 118, 0.4, 0.035, 0.037], [0.03, 0.0012, 96, 2.1, -0.02, 0.04], [0.0408, 0.001, 132, 4.0, 0.028, 0.036], [0.051, 0.0009, 104, 5.3, -0.03, 0.03]];
export const fline = (k, x) => { const L = FLINES[k]; return L[0] + L[4] * x + L[1] * Math.sin(x * L[2] + L[3]) - x * x * (2.2 + 0.9 * k); };
