// sliders.js — every slider of the character creator as a displacement field over the rest pose: where a point of the
// body (or of anything worn on it) goes when the slider stands at +1 (and, where the two ends differ, at -1).
// A field is evaluated once per vertex at load (one delta per slider, like a shape key) and at the joints.
import { sstep, clamp } from './sdf.js';
import { SH, EL, WR, HIP, ANK, armW, toSculpt } from './rig.js';
import { HY, HZ, FLINES, fline } from './head.js';

const g = (d2, r) => Math.exp(-d2 / (r * r));
const g3 = (x, y, z, cx, cy, cz, r) => { x -= cx; y -= cy; z -= cz; return Math.exp(-(x * x + y * y + z * z) / (r * r)); };
const ge = (x, y, z, cx, cy, cz, rx, ry, rz) => { x = (x - cx) / rx; y = (y - cy) / ry; z = (z - cz) / rz; return Math.exp(-(x * x + y * y + z * z)); };

// P: { x, y, z (rest position), ax, sx (|x| and its sign), nx, ny, nz (unit normal, 0 at joints), a (the arm's share),
//      qx, qy, qz (the place in the sculpt pose, left side), hx, hy, hz (head coordinates) }
export function point(P, x, y, z, nx, ny, nz) {
  P.x = x; P.y = y; P.z = z; P.sx = x < 0 ? -1 : 1; P.ax = Math.abs(x); P.nx = nx; P.ny = ny; P.nz = nz;
  const q = toSculpt(P.ax, y, z); P.qx = q[0]; P.qy = q[1]; P.qz = q[2]; P.a = q[3];
  P.hx = P.ax; P.hy = y - HY; P.hz = z - HZ;
  // "outward" there, without the surface's small features: away from the axis of the trunk, the leg, the arm
  const tl = sstep(0.96, 0.84, y), a = P.a;
  let rx = P.ax * (1 - tl) + (P.ax - 0.105) * tl, ry = 0, rz = z + 0.01 * (1 - tl) + 0.005 * tl;
  let l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l;
  if (a > 0) { let uy = y - 1.42, uz = z + 0.02; l = Math.hypot(uy, uz) || 1; rx *= 1 - a; ry = a * uy / l; rz = rz * (1 - a) + a * uz / l; l = Math.hypot(rx, ry, rz) || 1; rx /= l; ry /= l; rz /= l; }
  P.rx = rx * P.sx; P.ry = ry; P.rz = rz;
  return P;
}
const along = (P, o, k) => { o[0] += P.nx * k; o[1] += P.ny * k; o[2] += P.nz * k; };
// on the face: outward from the middle of the head (the lids, the lips and the nostrils have normals that point anywhere)
const faceOut = (P, o, k) => { const x = P.hx, y = (P.hy + 0.04) * 0.6, z = Math.max(P.hz, 0) + 0.01, l = Math.hypot(x, y, z) || 1; o[0] += P.sx * x / l * k; o[1] += y / l * k; o[2] += z / l * k; };
// outward from the axis of trunk, leg or arm (the trunk grows round, not tall)
const round = (P, o, k) => { o[0] += P.rx * k; o[1] += P.ry * k; o[2] += P.rz * k; };

// ---------------------------------------------------------------- build
function fat(P, o, k) {
  const { ax, y, z, a } = P, t = 1 - a;
  if (y > 1.5) {   // face and neck
    const hx = P.hx, hy = P.hy, hz = P.hz;
    faceOut(P, o, k * (0.008 * ge(hx, hy, hz, 0.04, -0.082, 0.04, 0.03, 0.035, 0.04) + 0.004 * ge(hx, hy, hz, 0.03, -0.045, 0.06, 0.03, 0.03, 0.03)));
    const u = k * 0.016 * ge(hx, hy, hz, 0, -0.128, 0.03, 0.045, 0.022, 0.045); o[1] -= u * 0.75; o[2] += u * 0.45;   // under the chin
  }
  if (y > 1.38 && y < 1.62 && ax < 0.12) round(P, o, k * 0.012 * g((y - 1.5) * (y - 1.5), 0.06) * sstep(0.12, 0.07, ax));
  if (t > 0 && y > 0.3 && y < 1.5) {
    let m = 0.05 * g((y - 1.07) * (y - 1.07), 0.15) * sstep(-0.04, 0.07, z);                           // belly
    m += 0.026 * g((y - 1.05) * (y - 1.05), 0.11);                                                    // waist, all round
    m += 0.016 * g((y - 1.3) * (y - 1.3), 0.11) * sstep(1.47, 1.4, y);                                 // chest and back
    m += 0.012 * ge(ax, y, z, 0.085, 1.285, 0.09, 0.07, 0.05, 0.05);                                   // breast
    m += 0.022 * g((y - 0.9) * (y - 0.9), 0.1);                                                       // hips, bottom
    m += 0.02 * g((y - 0.74) * (y - 0.74), 0.16) * (y < 0.84 ? 0.25 + 0.75 * sstep(0.03, 0.1, ax) : 1); // thighs (the inner sides less: they meet)
    m += 0.007 * g((y - 0.4) * (y - 0.4), 0.14);                                                      // knees, calves
    round(P, o, k * m * t);
  }
  if (a > 0) round(P, o, k * a * (0.011 * g((ax - 0.3) * (ax - 0.3), 0.12) + 0.006 * g((ax - 0.5) * (ax - 0.5), 0.1) + 0.0015) * sstep(0.7, 0.66, ax));
  if (y < 0.2) round(P, o, k * 0.002 * sstep(0.09, 0.05, z) * sstep(0.03, 0.08, y));
}
function thin(P, o, k) {   // the other way: less of it everywhere, bones show
  const { ax, y, z, a } = P, t = 1 - a;
  if (y > 1.5) { const hx = P.hx, hy = P.hy, hz = P.hz; faceOut(P, o, -k * (0.004 * ge(hx, hy, hz, 0.04, -0.075, 0.04, 0.03, 0.035, 0.04) + 0.003 * ge(hx, hy, hz, 0, -0.12, 0.03, 0.04, 0.02, 0.04))); }
  if (t > 0 && y > 0.3 && y < 1.5) {
    let m = 0.012 * g((y - 1.08) * (y - 1.08), 0.16) + 0.006 * g((y - 1.3) * (y - 1.3), 0.12) * sstep(1.47, 1.4, y) + 0.008 * g((y - 0.9) * (y - 0.9), 0.1) + 0.009 * g((y - 0.72) * (y - 0.72), 0.16) + 0.004 * g((y - 0.38) * (y - 0.38), 0.12);
    round(P, o, -k * m * t);
  }
  if (a > 0) round(P, o, -k * a * (0.005 * g((ax - 0.3) * (ax - 0.3), 0.12) + 0.003 * g((ax - 0.5) * (ax - 0.5), 0.1)) * sstep(0.7, 0.66, ax));
}
function muscle(P, o, k) {
  const { ax, y, z, a, qx, qy, qz } = P, big = k > 0 ? 1 : 0;   // (the top of the slider is a very muscular man; below zero only less of the same)
  let m = 0;
  if (y > 1.0) {
    m += 0.02 * ge(qx, qy, qz, 0.085, 1.32, 0.085, 0.075, 0.06, 0.05);                                 // pectorals
    m += 0.008 * big * ge(qx, qy, qz, 0.09, 1.288, 0.09, 0.065, 0.026, 0.04);                          // ... their lower edge
    m -= 0.004 * big * ge(qx, qy, qz, 0, 1.31, 0.1, 0.012, 0.09, 0.04);                                // the breast bone's groove between them
    m += 0.02 * ge(qx, qy, qz, 0.075, 1.47, -0.045, 0.085, 0.05, 0.06);                                // trapezius
    m += 0.022 * ge(qx, qy, qz, 0.15, 1.27, -0.06, 0.05, 0.11, 0.07);                                  // the back's broad muscle
    m += 0.008 * ge(qx, qy, qz, 0.07, 1.36, -0.11, 0.06, 0.07, 0.04);                                  // over the shoulder blades
    m += 0.006 * ge(qx, qy, qz, 0.035, 1.1, -0.09, 0.03, 0.12, 0.04);                                  // beside the spine
    m += 0.008 * ge(qx, qy, qz, 0, 1.53, 0, 0.07, 0.06, 0.07) * sstep(1.585, 1.555, qy);                                         // neck
    if (qz > 0 && qy < 1.24 && qy > 1.03 && ax < 0.1) {
      const rows = 0.5 + 0.5 * Math.cos((qy - 1.107) * 104.7);
      m += big * (0.006 * rows * Math.exp(-(((qx - 0.036) / 0.024) ** 2)) - 0.003 * Math.exp(-((qx / 0.008) ** 2))) * sstep(1.03, 1.07, qy) * sstep(1.24, 1.2, qy);   // the belly's rows
    }
    m += 0.005 * big * ge(qx, qy, qz, 0.135, 1.2, 0.04, 0.03, 0.06, 0.05) * (0.5 + 0.5 * Math.cos((qy - 1.2) * 150 + qz * 60));   // the saw muscle on the ribs
    if (ax > 0.12) {
      m += 0.024 * ge(ax, y, z, 0.215, 1.435, -0.02, 0.06, 0.06, 0.065);                               // deltoid
      m += 0.019 * ge(ax, y, z, 0.31, 1.425, 0.012, 0.07, 0.045, 0.045);                               // biceps
      m += 0.017 * ge(ax, y, z, 0.3, 1.41, -0.055, 0.08, 0.045, 0.04);                                 // triceps
      m += 0.012 * ge(ax, y, z, 0.49, 1.42, -0.018, 0.08, 0.06, 0.06);                                 // forearm
    }
  } else {
    m += 0.012 * ge(ax, y, z, 0.085, 0.9, -0.09, 0.08, 0.08, 0.06);                                    // buttock
    m += 0.02 * ge(ax, y, z, 0.115, 0.7, 0.045, 0.07, 0.15, 0.06);                                     // quadriceps
    m += 0.007 * big * ge(ax, y, z, 0.085, 0.575, 0.035, 0.03, 0.05, 0.03);                            // ... its inner head over the knee
    m += 0.012 * ge(ax, y, z, 0.105, 0.7, -0.06, 0.06, 0.14, 0.05);                                    // hamstrings
    m += 0.015 * ge(ax, y, z, 0.11, 0.37, -0.055, 0.06, 0.1, 0.05);                                    // calf
  }
  if (y > 1.0) along(P, o, k * m * (1 - 0.9 * ge(ax, y, z, 0.215, 1.35, -0.04, 0.055, 0.05, 0.06))); else round(P, o, k * m);   // (not into the fold under the arm; the drawers' hems have normals of their own)
}
const fields = {
  weight: { pos: (P, o) => fat(P, o, 1), neg: (P, o) => thin(P, o, 1) },
  muscle: { pos: (P, o) => muscle(P, o, 1), neg: (P, o) => muscle(P, o, -0.3) },
  breast: (P, o) => { if (P.y > 1.15 && P.y < 1.45) along(P, o, 0.014 * ge(P.qx, P.qy, P.qz, 0.085, 1.295, 0.09, 0.065, 0.05, 0.05) * (1 - P.a)); },
  belly: { pos: (P, o) => { if (P.y > 0.85 && P.y < 1.35) round(P, o, 0.06 * ge(P.ax, P.y, P.z, 0, 1.07, 0.1, 0.17, 0.13, 0.12) * sstep(-0.05, 0.05, P.z) * (1 - P.a)); },
    neg: (P, o) => { if (P.y > 0.85 && P.y < 1.35) round(P, o, -0.014 * ge(P.ax, P.y, P.z, 0, 1.07, 0.1, 0.15, 0.12, 0.1) * sstep(-0.05, 0.05, P.z) * (1 - P.a)); } },
  hips: { joints: true, f: (P, o) => { if (P.y > 0.55 && P.y < 1.25) o[0] += P.sx * 0.12 * P.ax * g((P.y - 0.92) * (P.y - 0.92), 0.13) * (1 - P.a); } },
  bottom: (P, o) => { if (P.y > 0.7 && P.y < 1.1) o[2] -= 0.026 * ge(P.ax, P.y, P.z, 0.08, 0.9, -0.1, 0.1, 0.09, 0.08) * sstep(0.02, -0.05, P.z); },
  shoulders: { joints: true, f: (P, o) => { if (P.y > 1.15) o[0] += P.sx * 0.1 * Math.min(P.ax, SH[0]) * sstep(0.03, 0.12, P.ax) * sstep(1.2, 1.38, P.y) * (P.ax < 0.13 ? sstep(1.6, 1.5, P.y) : 1); } },
  torso_long: { joints: true, f: (P, o) => { o[1] += 0.08 * clamp(P.y - 0.95, 0, 0.5); } },
  // a child: the head large for the body (the rest of a child is the other sliders and the person's scale)
  child: { joints: true, f: (P, o) => { if (P.y > 1.46 && P.ax < 0.16) { const m = 0.2 * sstep(1.46, 1.56, P.y); o[0] += P.x * m; o[1] += (P.y - 1.5) * m; o[2] += (P.z - 0.0) * m; } } },
  neck_long: { joints: true, f: (P, o) => { o[1] += 0.25 * clamp(P.y - 1.47, 0, 0.1) * (P.ax < 0.14 || P.y > 1.6 ? 1 : 0); } },
  neck_thick: (P, o) => { if (P.y > 1.4 && P.y < 1.64 && P.ax < 0.12) { const m = 0.18 * g((P.y - 1.525) * (P.y - 1.525), 0.055) * sstep(1.615, 1.56, P.y - 0.35 * (P.z - HZ)) * sstep(0.12, 0.08, P.ax); o[0] += P.x * m; o[2] += (P.z - 0.01) * m; } },
  arms_long: { joints: true, f: (P, o) => { if (P.a > 0 || P.ax > SH[0]) o[0] += P.sx * 0.08 * Math.max(0, P.ax - SH[0]) * (P.ax > 0.27 ? 1 : P.a); } },
  legs_long: { joints: true, f: (P, o) => { o[1] += 0.07 * Math.min(P.y, HIP[1]); } },
  hands: { joints: true, f: (P, o) => { if (P.ax > WR[0] - 0.035) { const m = 0.15 * sstep(WR[0] - 0.035, WR[0] + 0.01, P.ax); o[0] += P.sx * (P.ax - WR[0]) * m; o[1] += (P.y - WR[1]) * m; o[2] += (P.z - WR[2]) * m; } } },
  feet: { joints: true, f: (P, o) => { if (P.y < 0.17) { const m = 0.15 * sstep(0.17, 0.085, P.y); o[0] += P.sx * (P.ax - ANK[0]) * m; o[1] += P.y * m; o[2] += (P.z - ANK[2]) * m; } } },
};

// ---------------------------------------------------------------- face (head coordinates)
const H = f => (P, o) => { if (P.y > 1.49 && P.ax < 0.12) f(P, o, P.hx, P.hy, P.hz); };
const noseM = (hx, hy, hz) => ge(hx, hy, hz, 0, -0.05, 0.105, 0.024, 0.03, 0.022) * sstep(0.07, 0.085, hz);
const eyeM = (hx, hy, hz) => ge(hx, hy, hz, 0.0322, -0.0245, 0.075, 0.021, 0.015, 0.02);
const mouthM = (hx, hy, hz) => ge(hx, hy, hz, 0, -0.0905, 0.09, 0.036, 0.014, 0.026);
const chinM = (hx, hy, hz) => ge(hx, hy, hz, 0, -0.124, 0.07, 0.03, 0.02, 0.028);
const earM = (hx, hy, hz) => sstep(0.0725, 0.0775, hx + 0.25 * Math.max(0, -hz - 0.01)) * ge(0, hy, hz, 0, -0.036, -0.02, 1, 0.045, 0.035);
const EAR_IN = 0.2;
const earTurn = (P, o, hx, hy, hz, a) => { const m = earM(hx, hy, hz), u = hx - 0.0735, w = hz + 0.008, c = Math.cos(a * m), s = Math.sin(a * m); o[0] += P.sx * (u * c - w * s - u); o[2] += u * s + w * c - w; };
Object.assign(fields, {
  nose_wide: H((P, o, hx, hy, hz) => { o[0] += P.x * 0.32 * noseM(hx, hy, hz) * sstep(-0.02, -0.05, hy); }),
  nose_long: H((P, o, hx, hy, hz) => { const m = noseM(hx, hy, hz) * sstep(-0.02, -0.062, hy); o[1] -= 0.0045 * m; o[2] += 0.002 * m; }),
  nose_hump: H((P, o, hx, hy, hz) => { o[2] += 0.0032 * ge(hx, hy, hz, 0, -0.036, 0.096, 0.01, 0.011, 0.012); }),
  jaw_wide: H((P, o, hx, hy, hz) => { o[0] += P.sx * 0.0065 * ge(hx, hy, hz, 0.046, -0.1, 0.012, 0.03, 0.03, 0.04); }),
  chin: H((P, o, hx, hy, hz) => { const m = 0.22 * chinM(hx, hy, hz); o[0] += P.x * m; o[1] += (hy + 0.118) * m; o[2] += (hz - 0.058) * m; }),
  cheekbones: H((P, o, hx, hy, hz) => { const m = 0.0038 * ge(hx, hy, hz, 0.05, -0.043, 0.045, 0.02, 0.014, 0.026); o[0] += P.sx * m * 0.8; o[2] += m * 0.6; }),
  mouth_wide: H((P, o, hx, hy, hz) => { o[0] += P.x * 0.17 * mouthM(hx, hy, hz); }),
  face_round: H((P, o, hx, hy, hz) => { faceOut(P, o, 0.0035 * ge(hx, hy, hz, 0.045, -0.085, 0.03, 0.03, 0.04, 0.045) + 0.002 * ge(hx, hy, hz, 0, -0.125, 0.045, 0.05, 0.02, 0.04)); }),
  eyes_big: H((P, o, hx, hy, hz) => { const m = 0.16 * ge(hx, hy, hz, 0.0313, -0.0256, 0.07, 0.017, 0.013, 0.02); o[0] += P.sx * (hx - 0.0313) * m; o[1] += (hy + 0.0256) * m; }),
  head_oval: H((P, o, hx, hy, hz) => { const m = sstep(-0.16, -0.1, hy); o[0] -= P.x * 0.05 * m; o[1] += (hy + 0.03) * 0.045 * sstep(-0.19, -0.14, hy); }),
  head_square: H((P, o, hx, hy, hz) => { o[0] += P.sx * (0.005 * ge(hx, hy, hz, 0.05, -0.1, 0.01, 0.03, 0.03, 0.045) + 0.0035 * ge(hx, hy, hz, 0.055, 0.035, 0.03, 0.03, 0.03, 0.04)); o[1] -= 0.003 * ge(hx, hy, hz, 0.03, -0.132, 0.05, 0.02, 0.015, 0.03); }),
  forehead: H((P, o, hx, hy, hz) => { const m = ge(hx, hy, hz, 0, 0.03, 0.07, 0.06, 0.035, 0.035); o[2] += 0.005 * m; o[1] += 0.003 * m; }),
  ears_big: H((P, o, hx, hy, hz) => { const m = 0.22 * earM(hx, hy, hz); o[0] += P.sx * (hx - 0.0735) * m; o[1] += (hy + 0.036) * m; o[2] += (hz + 0.012) * m; }),
  // (round 5's ear lies closer to the head, so there is less room to press it on: -1 turns it by 0.2, +1 by 0.3 as before)
  ears_out: { pos: H((P, o, hx, hy, hz) => earTurn(P, o, hx, hy, hz, 0.3)), neg: H((P, o, hx, hy, hz) => earTurn(P, o, hx, hy, hz, -EAR_IN)) },
  eyes_apart: H((P, o, hx, hy, hz) => { o[0] += P.sx * 0.003 * eyeM(hx, hy, hz); }),
  eyes_high: H((P, o, hx, hy, hz) => { o[1] += 0.003 * eyeM(hx, hy, hz); }),
  eyes_slant: H((P, o, hx, hy, hz) => { const m = 0.14 * eyeM(hx, hy, hz); o[1] += (hx - 0.0313) * m; o[0] -= P.sx * (hy + 0.0256) * m; }),
  nose_tip: H((P, o, hx, hy, hz) => { o[1] += 0.0035 * ge(hx, hy, hz, 0, -0.058, 0.108, 0.014, 0.011, 0.012); }),
  nostrils: H((P, o, hx, hy, hz) => { o[0] += P.sx * 0.0026 * ge(hx, hy, hz, 0.013, -0.064, 0.097, 0.008, 0.008, 0.011); }),
  lip_upper: H((P, o, hx, hy, hz) => { const m = ge(hx, hy, hz, 0, -0.0845, 0.095, 0.026, 0.0065, 0.014); o[2] += 0.0014 * m; o[1] += 0.0016 * m; }),
  lip_lower: H((P, o, hx, hy, hz) => { const m = ge(hx, hy, hz, 0, -0.098, 0.092, 0.023, 0.0075, 0.014); o[2] += 0.0015 * m; o[1] -= 0.0016 * m; }),
  mouth_high: H((P, o, hx, hy, hz) => { o[1] += 0.0035 * mouthM(hx, hy, hz); }),
  chin_forward: H((P, o, hx, hy, hz) => { o[2] += 0.0055 * ge(hx, hy, hz, 0, -0.122, 0.07, 0.035, 0.022, 0.035); }),
  chin_long: H((P, o, hx, hy, hz) => { o[1] -= 0.0055 * ge(hx, hy, hz, 0, -0.128, 0.06, 0.04, 0.022, 0.045); }),
  cheeks: H((P, o, hx, hy, hz) => { faceOut(P, o, 0.003 * ge(hx, hy, hz, 0.04, -0.072, 0.05, 0.022, 0.024, 0.026)); }),
});

// ---------------------------------------------------------------- age (0 young .. 1 old)
fields.age = { joints: true, f: (P, o) => {
  const { ax, y, z } = P;
  // posture: the back rounds, head and shoulders come forward, the body sinks a little
  const up = sstep(1.1, 1.5, y);
  o[2] += 0.032 * up * up + 0.012 * sstep(1.5, 1.62, y); o[1] -= 0.012 * sstep(1.0, 1.45, y) + 0.008 * sstep(1.5, 1.6, y);
  if (P.nx === 0 && P.ny === 0 && P.nz === 0) return;   // joints: the posture only
  const t = 1 - P.a;
  if (y > 1.49 && ax < 0.12) {
    const hx = P.hx, hy = P.hy, hz = P.hz;
    faceOut(P, o, -0.0022 * ge(hx, hy, hz, 0.04, -0.06, 0.05, 0.02, 0.022, 0.025) - 0.0016 * ge(hx, hy, hz, 0.055, 0.0, 0.035, 0.02, 0.025, 0.03) - 0.0012 * ge(hx, hy, hz, 0.0322, -0.0245, 0.07, 0.02, 0.016, 0.014));   // cheeks, temples and eyes sink (as in round 3: round 4's deeper hollows are not carried over)
    const j = ge(hx, hy, hz, 0.035, -0.114, 0.045, 0.02, 0.017, 0.03); o[1] -= 0.0068 * j; faceOut(P, o, 0.0036 * j);    // jowls
    faceOut(P, o, -0.0016 * ge(hx, hy, hz, 0.02, -0.121, 0.066, 0.006, 0.012, 0.014));                                    // ... and the notch between them and the chin
    faceOut(P, o, 0.0021 * ge(hx, hy, hz, 0.0305, -0.0395, 0.068, 0.012, 0.0052, 0.012) - 0.0011 * ge(hx, hy, hz, 0.031, -0.0475, 0.066, 0.016, 0.0036, 0.012));   // bags under the eyes, the furrow under them
    { const m = ge(hx, hy, hz, 0.04, -0.0135, 0.07, 0.012, 0.0055, 0.012); o[1] -= 0.0024 * m; o[2] += 0.0006 * m; }    // the skin over the upper lids hangs, most at the outside
    o[1] -= 0.0011 * ge(hx, hy, hz, 0.033, -0.0052, 0.075, 0.022, 0.006, 0.014);                                          // the brows sink
    o[1] -= 0.0022 * ge(hx, hy, hz, 0.0275, -0.094, 0.08, 0.007, 0.007, 0.012);                                           // the corners of the mouth, too
    { const t = clamp((-0.062 - hy) / 0.034, 0, 1), fx = 0.0205 + 0.0125 * t + 0.004 * Math.sin(t * 3.14), fm = sstep(0, 0.15, t) * sstep(1.3, 0.8, t) * sstep(0.06, 0.075, hz);
      faceOut(P, o, (-0.002 * Math.exp(-(((hx - fx) / 0.0036) ** 2)) + 0.0012 * Math.exp(-(((hx - fx - 0.0075) / 0.006) ** 2))) * fm); }   // the fold from nose to mouth deepens, the cheek hangs over it
    { const t = clamp((-0.094 - hy) / 0.024, 0, 1), fx = 0.0285 + 0.003 * t; faceOut(P, o, -0.0013 * Math.exp(-(((hx - fx) / 0.003) ** 2)) * sstep(0, 0.2, t) * sstep(1.2, 0.8, t) * sstep(0.055, 0.07, hz)); }   // from the mouth's corner down
    o[1] -= 0.0042 * ge(hx, hy, hz, 0, -0.13, 0.03, 0.028, 0.016, 0.035);                                                 // under the chin
    const n = noseM(hx, hy, hz); o[1] -= 0.0024 * n * sstep(-0.03, -0.06, hy); o[0] += P.x * 0.1 * n;                   // the nose grows
    const e = 0.11 * earM(hx, hy, hz); o[1] += (hy + 0.03) * e; o[2] += (hz + 0.012) * e;                               // so do the ears
    { const lu = ge(hx, hy, hz, 0, -0.0845, 0.095, 0.026, 0.006, 0.014), ll = ge(hx, hy, hz, 0, -0.098, 0.092, 0.023, 0.007, 0.014); o[2] -= 0.0015 * (lu + ll); o[1] -= 0.0009 * lu - 0.0011 * ll; }   // thin lips, drawn in
    // the forehead's furrows (the same lines the paint draws), the skin between them standing up a little
    if (hy > 0.008 && hz > 0.04) { let f = 0; for (let k = 0; k < FLINES.length; k++) { const dq = (hy - fline(k, P.x)) / 0.0022; f += (Math.exp(-dq * dq) - 0.35 * Math.exp(-dq * dq / 5)) * sstep(FLINES[k][5] + 0.004, FLINES[k][5] - 0.008, ax); } faceOut(P, o, -0.00085 * f); }
    faceOut(P, o, -0.0009 * Math.exp(-(((hx - 0.0062 - 0.12 * (hy + 0.002)) / 0.002) ** 2)) * sstep(-0.014, -0.006, hy) * sstep(0.012, 0.003, hy) * sstep(0.07, 0.08, hz));   // the furrow between the brows
  }
  // the neck: thinner, its cords showing; hollow over the collar bones
  if (y > 1.4 && y < 1.6 && ax < 0.1) {
    const k = sstep(1.6, 1.565, y - 0.35 * (z - 0.05)) * sstep(1.42, 1.47, y) * sstep(1.6, 1.575, y) * sstep(0.1, 0.08, z);   // (round 5: it ends before y = 1.6 and before the chin; in round 4 it stopped there at full strength, a step across the cheek)
    round(P, o, -0.0045 * k * sstep(0.1, 0.07, ax));
    const cx = 0.011 + 0.1 * Math.max(0, 1.565 - y), cord = Math.exp(-(((ax - cx) / 0.0045) ** 2)) * sstep(0.02, 0.045, z) * sstep(1.585, 1.56, y) * sstep(1.45, 1.475, y);
    o[2] += 0.0032 * cord; o[2] -= 0.0018 * Math.exp(-((ax / 0.006) ** 2)) * sstep(0.03, 0.05, z) * sstep(1.57, 1.555, y) * sstep(1.5, 1.52, y) * k;
    o[2] -= 0.003 * ge(ax, y, z, 0.05, 1.462, 0.035, 0.03, 0.014, 0.03);
  }
  if (t > 0 && y > 0.85 && y < 1.4) round(P, o, t * (0.018 * ge(ax, y, z, 0, 1.06, 0.1, 0.16, 0.11, 0.1) * sstep(-0.04, 0.05, z) + 0.006 * g((y - 1.04) * (y - 1.04), 0.09)));   // a belly
  muscle(P, o, -0.2);
} };

export const SLIDERS = ['height', 'weight', 'muscle', 'breast', 'belly', 'hips', 'bottom', 'shoulders', 'torso_long', 'neck_long', 'neck_thick', 'arms_long', 'legs_long', 'hands', 'feet',
  'nose_wide', 'nose_long', 'nose_hump', 'jaw_wide', 'chin', 'cheekbones', 'mouth_wide', 'face_round', 'eyes_big', 'head_oval', 'head_square', 'forehead', 'ears_big', 'ears_out', 'eyes_apart', 'eyes_high',
  'eyes_slant', 'nose_tip', 'nostrils', 'lip_upper', 'lip_lower', 'mouth_high', 'chin_forward', 'chin_long', 'cheeks', 'young', 'middleage', 'old'];
export const AGE = { young: 0, middleage: 0.42, old: 1 };
// the keys that carry a delta: each [name, field for +1, moves joints]; a slider with two different ends has name and name + '-'
export const KEYS = [];
for (const [name, f] of Object.entries(fields)) {
  if (typeof f === 'function') KEYS.push([name, f, false]);
  else if (f.f) KEYS.push([name, f.f, !!f.joints]);
  else { KEYS.push([name, f.pos, false]); KEYS.push([name + '-', f.neg, false]); }
}
/** the key weights a look stands for: {key: weight} */
export function keyWeights(look = {}) {
  const w = {}, s = look.shape || {};
  for (const [k, v0] of Object.entries(s)) {
    const v = clamp(+v0 || 0, -1, 1); if (!v || !fields[k] || k === 'age') continue;
    if (typeof fields[k] !== 'function' && fields[k].neg) { if (v > 0) w[k] = v; else w[k + '-'] = -v; } else w[k] = v;
  }
  let age = AGE[look.age] != null ? AGE[look.age] : 0;
  for (const k of ['young', 'middleage', 'old']) if (s[k]) age = clamp(age + (AGE[k] - 0.42) * s[k] * (k === 'middleage' ? 0 : 1), 0, 1);
  if (age) w.age = age;
  return w;
}
