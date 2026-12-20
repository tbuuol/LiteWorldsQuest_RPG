// shape.js — the man as one signed distance field F(x, y, z) over the REST pose (T-pose, symmetric in x).
// The trunk and legs are modelled where they stand; the arm is modelled in its own straight coordinates and hangs
// 50° down in the "sculpt pose"; F asks the skin's own motion (rig.toSculpt) where a rest point is in that pose.
import { smin, smax, sph, ell, cap, rbox, rotEll, noise3, fbm, sstep, mix, clamp, profile, section } from './sdf.js';
import { JOINT as J, SH, EL, WR, HIP, KNEE, ANK, BALL, toSculpt, toArm } from './rig.js';

const boxd = (x, y, z, x0, x1, y0, y1, z0, z1) => {
  const dx = Math.max(x0 - x, x - x1, 0), dy = Math.max(y0 - y, y - y1, 0), dz = Math.max(z0 - z, z - z1, 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
};

import { HY, HZ, EYE, headCore, headNeck } from './head.js';
import { headNeck as headNeck3 } from './head3.js';
export { HY, HZ, EYE, headCore };

// ================================================================ trunk and legs (sculpt pose = rest pose here)
export const WAIST_Y = 1.035, HEM_Y = 0.635;
const bump = (d, w) => Math.exp(-(d * d) / (w * w));
const o1 = [0, 0, 0, 0, 0, 0], o2 = [0, 0, 0, 0, 0, 0];
// the trunk's cross-sections: height, half width, front, back, boxiness
const TRUNK = profile([
  [0.78, 0.03, 0.02, -0.04, 2.3], [0.82, 0.108, 0.055, -0.088, 2.3], [0.86, 0.154, 0.074, -0.108, 2.3], [0.9, 0.179, 0.083, -0.116, 2.3],
  [0.94, 0.184, 0.087, -0.112, 2.3], [0.98, 0.174, 0.09, -0.102, 2.3], [1.02, 0.156, 0.09, -0.09, 2.25], [1.06, 0.138, 0.088, -0.08, 2.2], [1.1, 0.127, 0.085, -0.075, 2.2],
  [1.13, 0.124, 0.083, -0.074, 2.2], [1.16, 0.126, 0.082, -0.076, 2.25], [1.22, 0.134, 0.082, -0.086, 2.35], [1.28, 0.142, 0.081, -0.097, 2.4], [1.34, 0.15, 0.078, -0.104, 2.4],
  [1.39, 0.158, 0.073, -0.106, 2.3], [1.43, 0.168, 0.066, -0.103, 2.2], [1.455, 0.16, 0.058, -0.095, 2.0], [1.475, 0.115, 0.053, -0.083, 2.0],
  [1.49, 0.08, 0.048, -0.07, 2.0], [1.505, 0.057, 0.044, -0.06, 2.0], [1.53, 0.042, 0.038, -0.046, 2.0]]);
function trunkLoft(ax, y, z, o) {
  TRUNK(y, o);
  const cz = (o[1] + o[2]) / 2, hd = (o[1] - o[2]) / 2;
  return section(ax, z - cz, o[0], o[0], hd, hd, o[3]);
}
// the breast: a full lower half, a long flat slope above it (sculpt pose, left side)
function breastD(ax, y, z) {
  let b = ell(ax, y, z, 0.076, 1.291, 0.077, 0.055, 0.054, 0.044);
  b = smin(b, ell(ax, y, z, 0.081, 1.277, 0.079, 0.047, 0.041, 0.04), 0.02);                          // fuller below and to the outside
  return smin(b, ell(ax, y, z, 0.09, 1.33, 0.06, 0.046, 0.046, 0.027), 0.04);                           // the slope up towards the arm
}
// what trunk() found last: the chest without the breasts, the breasts alone (for the breast band's cloth)
let CHEST = 1e9, BREAST = 1e9;
function trunk(ax, y, z) {
  // (below the last section the trunk closes without a kink: the height it is read at slows down to a stop)
  const ty = y >= 0.8 ? y : y <= 0.76 ? 0.78 : 0.78 + (y - 0.76) * (y - 0.76) / 0.08, y4 = y + 0.004, ty4 = y4 >= 0.8 ? y4 : y4 <= 0.76 ? 0.78 : 0.78 + (y4 - 0.76) * (y4 - 0.76) / 0.08;
  let d = trunkLoft(ax, ty, z, o1);
  const dy = (trunkLoft(ax, ty4, z, o2) - d) * 250;
  d /= Math.sqrt(1 + dy * dy);
  d = smax(d, 0.775 - y, 0.06); d = smax(d, y - 1.528, 0.01);
  if (y > 1.05) {
    d = smin(d, cap(ax, y, z, 0.108, 1.345, 0.054, 0.178, 1.385, 0.015, 0.0185, 0.016), 0.03);          // the fold of the chest's muscle to the arm
    d = smin(d, cap(ax, y, z, 0.128, 1.31, -0.068, 0.178, 1.38, -0.04, 0.024, 0.018), 0.03);            // the fold of the back's muscle to the arm
    d = smin(d, ell(ax, y, z, 0.084, 1.365, -0.085, 0.048, 0.06, 0.022), 0.04);                         // shoulder blade
    d = smin(d, cap(ax, y, z, 0.03, 1.497, -0.04, 0.142, 1.451, -0.036, 0.016, 0.0125), 0.045);         // the muscle from the neck to the shoulder
    d = smin(d, ell(ax, y, z, 0.112, 1.262, -0.044, 0.03, 0.14, 0.044), 0.05);                          // the broad muscle of the back, from the side
    d = smin(d, cap(ax, y, z, 0.02, 1.437, 0.052, 0.082, 1.443, 0.042, 0.0078, 0.007), 0.011); d = smin(d, cap(ax, y, z, 0.082, 1.443, 0.042, 0.158, 1.455, -0.003, 0.007, 0.0076), 0.011);         // collar bone
  }
  if (y < 1.2) d = smin(d, ell(ax, y, z, 0.088, 0.9, -0.07, 0.086, 0.097, 0.08), 0.04);                // buttock
  if (y > 0.9 && y < 1.5) {
    if (z > 0) {
      d += 0.0011 * bump(ax, 0.011) * sstep(1.34, 1.37, y) * sstep(1.43, 1.39, y);                     // the breast bone, over the breasts
      d += 0.001 * bump(ax, 0.008) * sstep(1.215, 1.15, y) * sstep(1.055, 1.08, y);                    // the line down the belly
      { const m = sstep(1.04, 1.08, y) * sstep(1.225, 1.18, y); d -= 0.0015 * m * sstep(0.003, 0.02, ax) * sstep(0.075, 0.05, ax); d += 0.0005 * m * bump(ax - 0.074, 0.014); }   // the belly's muscle: two soft columns, no rows
      d -= 0.0042 * Math.exp(-((ax / 0.075) ** 2 + ((y - 0.985) / 0.055) ** 2)) * sstep(0.9, 0.95, y);                        // the low belly, a little round
      d -= 0.003 * Math.exp(-(((ax - 0.108) / 0.02) ** 2 + ((y - 1.012) / 0.024) ** 2));                // the hip bone's front point
      d += 0.0007 * bump(y - 1.225 + 1.1 * ax, 0.009) * sstep(0.02, 0.05, ax) * sstep(0.11, 0.085, ax) * sstep(1.2, 1.17, y);   // the arch of the ribs
      d = smax(d, -ell(ax, y, z, 0, 1.05, 0.0925, 0.0042, 0.0062, 0.0058), 0.006);                     // navel
      d = smax(d, -sph(ax, y, z, 0, 1.449, 0.0595, 0.011), 0.014);                                     // the pit between the collar bones
    } else {
      d += 0.0042 * bump(ax, 0.012) * sstep(1.0, 1.06, y) * sstep(1.45, 1.38, y);                      // the groove of the spine
      d -= 0.004 * bump(ax - 0.032, 0.02) * sstep(0.98, 1.03, y) * sstep(1.24, 1.12, y);                // the long muscles beside it
      d += 0.0027 * Math.exp(-(((ax - 0.04) / 0.009) ** 2 + ((y - 0.995) / 0.009) ** 2));               // the dimples over the bottom
      d += 0.001 * bump(y - 1.285 + 0.6 * (ax - 0.1), 0.014) * sstep(0.05, 0.08, ax) * sstep(0.16, 0.12, ax);   // under the shoulder blade
    }
  }
  CHEST = d; BREAST = 1e9;
  if (z > -0.03 && y > 1.14 && y < 1.47 && ax < 0.22) {
    BREAST = breastD(ax, y, z);
    // grown on softly above and to the side, with a fold below
    d = smin(d, BREAST, 0.011 + 0.03 * sstep(1.262, 1.33, y) + 0.012 * sstep(0.1, 0.14, ax));
  }
  return d;
}
// the leg's cross-sections: height, centre x and z, radius inward, outward, to the front, to the back
const LEG = profile([
  [0.07, 0.108, -0.04, 0.027, 0.029, 0.032, 0.034], [0.1, 0.108, -0.036, 0.027, 0.029, 0.03, 0.034], [0.15, 0.109, -0.03, 0.028, 0.031, 0.029, 0.036],
  [0.22, 0.11, -0.024, 0.033, 0.037, 0.031, 0.042], [0.3, 0.11, -0.02, 0.044, 0.047, 0.035, 0.054], [0.37, 0.11, -0.018, 0.05, 0.051, 0.038, 0.06],
  [0.42, 0.11, -0.014, 0.049, 0.051, 0.041, 0.056], [0.46, 0.11, -0.008, 0.048, 0.049, 0.047, 0.05], [0.495, 0.11, -0.003, 0.05, 0.05, 0.054, 0.05],
  [0.52, 0.109, -0.002, 0.052, 0.053, 0.056, 0.052], [0.56, 0.108, -0.002, 0.056, 0.058, 0.062, 0.057], [0.62, 0.106, -0.003, 0.062, 0.067, 0.072, 0.066],
  [0.7, 0.103, -0.004, 0.07, 0.077, 0.08, 0.076], [0.78, 0.1, -0.006, 0.075, 0.085, 0.084, 0.085], [0.84, 0.098, -0.008, 0.078, 0.089, 0.085, 0.092],
  [0.92, 0.098, -0.01, 0.077, 0.086, 0.084, 0.096], [0.96, 0.098, -0.01, 0.062, 0.07, 0.066, 0.07], [1.0, 0.098, -0.01, 0.045, 0.045, 0.045, 0.045], [1.04, 0.098, -0.01, 0.03, 0.03, 0.03, 0.03]]);
function legLoft(ax, y, z, o) { LEG(y, o); return section(ax - o[0], z - o[1], o[2], o[3], o[5], o[4], 2); }
function leg(ax, y, z) {
  let d = legLoft(ax, y, z, o1);
  const dy = (legLoft(ax, y + 0.004, z, o2) - d) * 250;
  d /= Math.sqrt(1 + dy * dy);
  d = smax(d, y - 0.955, 0.07); d = smax(d, 0.05 - y, 0.02);
  if (y < 0.62 && y > 0.4) {
    d = smin(d, ell(ax, y, z, 0.11, 0.508, 0.046, 0.024, 0.028, 0.015), 0.02);                          // knee cap
    d = smin(d, ell(ax, y, z, 0.086, 0.57, 0.028, 0.024, 0.05, 0.027), 0.035);                            // the inner thigh muscle over the knee
    d = smin(d, ell(ax, y, z, 0.108, 0.452, 0.033, 0.011, 0.018, 0.008), 0.02);                         // the shin bone's head under the knee cap
    d += 0.0014 * (bump(ax - 0.083, 0.008) + bump(ax - 0.137, 0.008)) * bump(y - 0.5, 0.025) * sstep(0.02, 0.04, z);   // the hollows beside the knee cap
  }
  if (y < 0.46 && y > 0.2) {
    d = smin(d, ell(ax, y, z, 0.094, 0.365, -0.048, 0.027, 0.072, 0.027), 0.032);                         // calf, the inner head
    d = smin(d, ell(ax, y, z, 0.122, 0.38, -0.046, 0.025, 0.068, 0.025), 0.032);                          // ... the outer head
    d -= 0.0015 * bump(ax - 0.106, 0.012) * sstep(-0.01, 0.01, z) * sstep(0.2, 0.26, y) * sstep(0.46, 0.4, y);   // shin bone
  }
  if (y < 0.36) d = smin(d, foot(ax, y, z), 0.02);
  return d;
}
export const TOES = [[0.078, 0.09, 0.142, 0.0145, 0.0125], [0.101, 0.092, 0.146, 0.0095, 0.0085], [0.118, 0.088, 0.137, 0.009, 0.008], [0.133, 0.082, 0.125, 0.0085, 0.0078], [0.146, 0.074, 0.11, 0.0082, 0.0075]];
function foot(x, y, z) {
  let d = sph(x, y, z, 0.107, 0.034, -0.066, 0.036);                                                   // heel
  d = smin(d, cap(x, y, z, 0.108, 0.062, -0.045, 0.108, 0.033, 0.07, 0.04, 0.027), 0.025);             // instep
  d = smin(d, cap(x, y, z, 0.135, 0.02, -0.06, 0.145, 0.018, 0.07, 0.02, 0.02), 0.02);                 // outer edge
  d = smin(d, ell(x, y, z, 0.108, 0.024, 0.078, 0.05, 0.024, 0.035), 0.02);                            // ball
  d = smax(d, -ell(x, y, z, 0.066, 0.0, 0.0, 0.03, 0.022, 0.06), 0.02);                                // arch
  let t = 1e9;
  for (const [tx, z0, z1, r0, r1] of TOES) t = Math.min(t, cap(x, y, z, tx, 0.02, z0, tx + (tx - 0.108) * 0.12, r1 + 0.003, z1, r0, r1));
  d = smin(d, t, 0.008);
  d = smin(d, cap(x, y, z, 0.108, 0.3, -0.03, 0.108, 0.075, -0.042, 0.04, 0.031), 0.025);              // lower shin
  d = smin(d, sph(x, y, z, 0.077, 0.08, -0.04, 0.014), 0.018);                                         // inner ankle bone
  d = smin(d, sph(x, y, z, 0.141, 0.07, -0.05, 0.014), 0.018);                                         // outer ankle bone
  d = smin(d, cap(x, y, z, 0.108, 0.17, -0.068, 0.108, 0.06, -0.085, 0.012, 0.014), 0.02);             // Achilles tendon
  return smax(d, 0.0011 - y, 0.006);
}
// the body under the drawers, smooth
function trunkLegs(ax, y, z) {
  let d = y > 0.64 ? trunk(ax, y, z) : 1e9;   // (as far down as it still rounds the legs' top, else a slit)
  if (y < 1.02) d = smin(d, leg(ax, y, z), 0.055 + 0.045 * sstep(0.92, 0.8, y));   // (wide at the crotch: cloth spans from leg to leg)
  return d;
}
// is the surface there the drawers' cloth? (sculpt pose)
export function clothAt(ax, y, z) {
  if (ax > 0.3) return false;
  if (y < BAND_TOP + 0.02 && y > BAND_BOT - 0.02) { const raw = trunk(ax, y, z); return band(ax, y, z, raw) < raw + 0.0012; }
  if (y > WAIST_Y + 0.02 || y < HEM_Y - 0.01) return false;
  const raw = trunkLegs(ax, y, z);
  return drawers(ax, y, z, raw) < raw + 0.0012;
}
export function drawers(ax, y, z, body) {
  // plain linen drawers: a little off the skin, hemmed at the waist and above the knees
  const top = WAIST_Y + 0.012 * sstep(0.05, -0.08, z), n = noise3(ax * 7, y * 3.5, z * 7);
  let c = body - 0.006 - 0.0016 * n - 0.005 * sstep(HEM_Y + 0.1, HEM_Y, y) - 0.0014 * Math.sin(ax * 60 + z * 34 + y * 12) * sstep(0.92, 0.8, y);
  c -= 0.003 * Math.exp(-(((y - top + 0.016) / 0.014) ** 2));                                         // waistband
  c -= 0.002 * Math.exp(-(((y - HEM_Y - 0.014) / 0.012) ** 2));                                       // leg hems
  c = smax(c, y - top, 0.009); c = smax(c, HEM_Y - y, 0.009);
  return c;
}

// a strip of linen wound round the chest: a little off the skin, spanning from breast to breast and over the fold
// under them (uses what trunk() found at the same place just before)
export const BAND_TOP = 1.349, BAND_BOT = 1.213;
export const bandTop = (ax, z) => BAND_TOP - 0.007 * bump(ax, 0.035) * sstep(0, 0.04, z) + 0.005 * sstep(0.02, -0.06, z);
function band(ax, y, z, skin) {
  const top = bandTop(ax, z), n = noise3(ax * 9, y * 24, z * 9);
  let c = Math.min(skin, smin(smin(CHEST, BREAST, 0.04), ell(ax, y, z, 0, 1.285, 0.074, 0.085, 0.05, 0.039), 0.02)) - 0.004 - 0.0009 * n;   // (taut from breast to breast)
  c -= 0.0015 * Math.exp(-(((y - top + 0.009) / 0.007) ** 2)) + 0.0015 * Math.exp(-(((y - BAND_BOT - 0.009) / 0.007) ** 2));   // the two hems
  c = smax(c, y - top, 0.006); c = smax(c, BAND_BOT - y, 0.006);
  return c;
}

// ================================================================ arm and hand (the arm's own coordinates = rest pose)
// the arm's cross-sections: along the arm, centre y and z, radius up, down, to the front, to the back
const ARM = profile([
  [0.15, 1.418, -0.02, 0.037, 0.037, 0.037, 0.037], [0.18, 1.419, -0.02, 0.044, 0.043, 0.046, 0.046], [0.22, 1.42, -0.02, 0.043, 0.042, 0.045, 0.045], [0.27, 1.42, -0.021, 0.039, 0.038, 0.041, 0.042],
  [0.32, 1.419, -0.022, 0.036, 0.038, 0.042, 0.042], [0.37, 1.419, -0.022, 0.033, 0.035, 0.038, 0.039], [0.41, 1.419, -0.023, 0.032, 0.034, 0.035, 0.038],
  [0.44, 1.419, -0.022, 0.034, 0.035, 0.035, 0.037], [0.48, 1.42, -0.02, 0.036, 0.037, 0.036, 0.036], [0.53, 1.42, -0.019, 0.033, 0.035, 0.034, 0.033],
  [0.58, 1.42, -0.018, 0.028, 0.03, 0.03, 0.03], [0.63, 1.4195, -0.0185, 0.0215, 0.0225, 0.027, 0.027], [0.67, 1.4195, -0.0185, 0.0175, 0.0185, 0.026, 0.027],
  [0.7, 1.4195, -0.019, 0.017, 0.018, 0.028, 0.029], [0.72, 1.4195, -0.019, 0.011, 0.011, 0.023, 0.023]]);
function armLoft(x, y, z, o) { ARM(x, o); return section(y - o[0], z - o[1], o[3], o[2], o[5], o[4], 2); }
function arm(x, y, z) {
  let d = armLoft(x, y, z, o1);
  const dx = (armLoft(x + 0.004, y, z, o2) - d) * 250;
  d /= Math.sqrt(1 + dx * dx);
  d = smax(d, 0.15 - x, 0.02); d = smax(d, x - 0.72, 0.01);
  if (x > 0.38 && x < 0.48) {
    d = smin(d, sph(x, y, z, 0.428, 1.418, -0.044, 0.017), 0.02);                                        // elbow
    d = smin(d, sph(x, y, z, 0.418, 1.39, -0.024, 0.01), 0.02);
  }
  if (x < 0.42 && x > 0.2) {
    d = smin(d, ell(x, y, z, 0.326, 1.42, 0.002, 0.056, 0.024, 0.024), 0.026);                            // biceps
    d = smin(d, ell(x, y, z, 0.3, 1.423, -0.044, 0.056, 0.025, 0.025), 0.024);                            // triceps
    d += 0.0008 * bump(x - 0.283 - 0.5 * Math.abs(z + 0.02), 0.015) * sstep(1.415, 1.435, y);            // the edge of the shoulder muscle
  }
  // from the outer upper arm over the bend to the thumb's side of the forearm: carries the line across the elbow
  if (x > 0.34 && x < 0.56) d = smin(d, ell(x, y, z, 0.447, 1.425, 0.001, 0.08, 0.018, 0.019), 0.024);
  if (x > 0.42 && x < 0.62) d = smin(d, ell(x, y, z, 0.485, 1.427, -0.005, 0.068, 0.018, 0.021), 0.018); if (x > 0.42 && x < 0.64) { d = smin(d, ell(x, y, z, 0.5, 1.41, -0.033, 0.07, 0.018, 0.016), 0.016); d += 0.0005 * bump(y - 1.419 + 0.15 * (x - 0.5), 0.005) * sstep(0.44, 0.48, x) * sstep(0.64, 0.58, x) * sstep(-0.03, -0.045, z); } // the forearm's upper muscle
  if (x > 0.64) {
    d = smin(d, sph(x, y, z, 0.672, 1.428, -0.037, 0.007), 0.014);                                     // the knob of the wrist
    d = smin(d, hand(x, y, z), 0.016);
  }
  return Math.max(d, -0.028);   // (no deeper than an arm is thick: the mesher steps by this)
}
// a finger's back (where the nail is) and its side, square to its line
const frame = (u, want) => { const k = want[0] * u[0] + want[1] * u[1] + want[2] * u[2]; let up = [want[0] - u[0] * k, want[1] - u[1] * k, want[2] - u[2] * k]; const l = Math.hypot(...up); up = up.map(v => v / l); return { up, sd: [u[1] * up[2] - u[2] * up[1], u[2] * up[0] - u[0] * up[2], u[0] * up[1] - u[1] * up[0]] }; };
const fingerOf = (n, r0, r1, tip) => {
  const a = J[n + '_01_l'], b = J[n + '_02_l'], c = J[n + '_03_l'];
  const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2], l = Math.hypot(dx, dy, dz), u = [dx / l, dy / l, dz / l];
  return { p: [[a[0] - u[0] * 0.016, a[1] - u[1] * 0.016, a[2] - u[2] * 0.016], a, b, c, [c[0] + u[0] * tip, c[1] + u[1] * tip, c[2] + u[2] * tip]], r: [r0 * 1.02, r0, mix(r0, r1, 0.45), mix(r0, r1, 0.85), r1], u, ...frame(u, [0, 1, 0]) };
};
// the nail: from t0 to t1 along the last joint (from its root), half width w
const FL = f => { f.L3 = Math.hypot(f.p[4][0] - f.p[3][0], f.p[4][1] - f.p[3][1], f.p[4][2] - f.p[3][2]); const w = f.r[4] * 0.74, t1 = f.L3 + f.r[4] * 0.45; f.nail = { t0: t1 - w * 2.35, t1, w }; return f; };
export const FINGERS = [fingerOf('index', 0.0083, 0.0068, 0.0235), fingerOf('middle', 0.0083, 0.0069, 0.0255), fingerOf('ring', 0.0076, 0.0064, 0.024), fingerOf('pinky', 0.0067, 0.0057, 0.021)];
{ // the thumb: from inside the ball of the thumb
  const a = J.thumb_01_l, b = J.thumb_02_l, c = J.thumb_03_l, dx = c[0] - b[0], dy = c[1] - b[1], dz = c[2] - b[2], l = Math.hypot(dx, dy, dz), u = [dx / l, dy / l, dz / l];
  FINGERS.forEach(FL);
  FINGERS.push(FL({ p: [[0.703, 1.4175, -0.001], a, b, c, [c[0] + u[0] * 0.03, c[1] + u[1] * 0.03, c[2] + u[2] * 0.03]], r: [0.0122, 0.0122, 0.0101, 0.0092, 0.0079], u, ...frame(u, [0.1, 0.55, 0.83]) }));
}
function fingerD(f, x, y, z) {
  let d = 1e9;
  for (let i = 0; i < 4; i++) { const a = f.p[i], b = f.p[i + 1]; d = Math.min(d, cap(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], f.r[i], f.r[i + 1])); }
  d = Math.min(d, sph(x, y, z, f.p[2][0], f.p[2][1], f.p[2][2], f.r[2] * 1.12), sph(x, y, z, f.p[3][0], f.p[3][1], f.p[3][2], f.r[3] * 1.08));   // the joints, a little thicker
  // the nail's bed: the top of the last joint is flat
  const a = f.p[3], b = f.p[4], u = f.u, t = (x - a[0]) * u[0] + (y - a[1]) * u[1] + (z - a[2]) * u[2];
  if (t > 0 && d < 0.004) {
    const L = f.L3, ex = x - a[0] - u[0] * t, ey = y - a[1] - u[1] * t, ez = z - a[2] - u[2] * t, top = ex * f.up[0] + ey * f.up[1] + ez * f.up[2], side = Math.abs(ex * f.sd[0] + ey * f.sd[1] + ez * f.sd[2]);
    const m = sstep(f.nail.t0 - 0.002, f.nail.t0 + 0.0012, t) * sstep(f.r[4] * 0.95, f.r[4] * 0.7, side);
    if (m > 0) d = mix(d, smax(d, top - f.r[4] * (0.9 - 0.08 * sstep(L * 0.5, L + f.r[4] * 0.5, t)), 0.0012), m);
  }
  return d;
}
function hand(x, y, z) {
  const xs = x - 0.36 * (z + 0.035);
  const zt = -0.035 + (z + 0.035) / (0.6 + 0.4 * sstep(0.675, 0.785, xs));                             // (narrower towards the wrist)
  let d = rbox(xs, y, zt, 0.739, 1.4195, -0.035, 0.049, 0.0113, 0.0435, 0.011);                         // palm
  d = smin(d, ell(x, y, z, 0.722, 1.41, 0.003, 0.031, 0.0135, 0.0155), 0.012);                          // ball of the thumb
  d = smin(d, ell(x, y, z, 0.738, 1.412, -0.061, 0.05, 0.0113, 0.0115), 0.024);                         // heel of the hand
  let f = 1e9;
  for (let i = 0; i < 4; i++) f = smin(f, fingerD(FINGERS[i], x, y, z), 0.003);
  for (let i = 0; i < 4; i++) {
    const a = FINGERS[i].p[1];
    d = smin(d, sph(x, y, z, a[0] - 0.004, a[1] + 0.0078, a[2], 0.0073), 0.007);                       // knuckles
    d = smin(d, cap(x, y, z, a[0] - 0.008, a[1] + 0.0088, a[2], 0.706, 1.428, a[2] * 0.4 - 0.012, 0.0026, 0.0024), 0.007);   // the tendon from the knuckle to the wrist
  }
  d = smin(d, f, 0.008);
  d = smin(d, fingerD(FINGERS[4], x, y, z), 0.011);
  return d;
}

// ================================================================ the whole
// (F: this round's man. F3: the same with round 3's head, unchanged: the body below the neck is meshed and thinned
// exactly as in round 3, see body.js)
const q = [0, 0, 0, 0], pl = [0, 0, 0];
export const F = (x, y, z) => whole(x, y, z, headNeck), F3 = (x, y, z) => whole(x, y, z, headNeck3);
function whole(x, y, z, hn) {
  const ax = Math.abs(x);
  let d = hn(ax, y, z);
  if (y < 1.62) {
    toSculpt(ax, y, z, q);
    let b = 1e9, raw = 1e9;
    if (q[0] < 0.3) {
      raw = trunkLegs(q[0], q[1], q[2]); b = raw;
      if (q[1] < WAIST_Y + 0.04 && q[1] > HEM_Y - 0.03) b = smin(b, drawers(q[0], q[1], q[2], raw), 0.004);
      if (q[1] < BAND_TOP + 0.03 && q[1] > BAND_BOT - 0.03) b = smin(b, band(q[0], q[1], q[2], raw), 0.003);
      b += 0.12 * q[3] * q[3];   // what goes with the arm is not trunk (else the arm's turn would fold the trunk into the space under it)
    }
    if (ax > 0.1 && y > 1.2) {
      const sx = q[0], sy = q[1], sz = q[2];
      toArm(sx, sy, sz, pl); if (pl[0] > 0.1) b = smin(b, arm(pl[0], pl[1], pl[2]), 0.028);
      b = smin(b, ell(sx, sy, sz, 0.18, 1.412, -0.018, 0.046, 0.052, 0.051), 0.024);                    // the shoulder's muscle, over the seam of trunk and arm
    }
    d = smin(d, b, 0.035);
    // under the outstretched arm there is nothing (there the arm's turn would fold the trunk back in)
    { const lim = 0.19 + 0.4 * Math.max(0, 1.12 - y); if (ax > lim && y < 1.3) d = Math.max(d, Math.min(ax - lim, 1.3 - y)); }   // (below the waist the hips may be wider than that)
    // from down there the arm is not seen: say how far it can be at most, else the mesher steps right into it (a hole at the wrist)
    if (ax > 0.19 && y < 1.3) d = Math.min(d, 1.33 - y);
  }
  return d;
}
