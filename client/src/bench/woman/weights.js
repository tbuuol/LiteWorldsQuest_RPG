// weights.js — the skin weights as a function of the rest position (any point on or near the body: the skin, and
// later whatever is worn over it). Fills up to four bone indices and weights.
import { sstep, clamp } from './sdf.js';
import { NB, BI, JOINT as J, SH, EL, WR, HIP, KNEE, ANK, BALL, armW } from './rig.js';
import { HY, HZ, headCore, FINGERS } from './shape.js';

const acc = new Float64Array(NB);
const used = [];
const add = (i, w) => { if (w > 1e-5) { if (acc[i] === 0) used.push(i); acc[i] += w; } };
const B = (n, s) => BI[n + (s ? '_l' : '_r')];
const FB = ['index', 'middle', 'ring', 'pinky', 'thumb'].map(n => [1, 2, 3].map(k => [BI[`${n}_0${k}_r`], BI[`${n}_0${k}_l`]]));
// between which fingers a point lies (z, the hand flat and palm down), per finger its middle line at x
const fz = (f, x) => { const a = f.p[1], c = f.p[3]; return a[2] + (c[2] - a[2]) * (x - a[0]) / (c[0] - a[0]); };

function handW(ax, y, z, s, wHand) {
  // the thumb: by the distance from its line
  const T = FINGERS[4];
  let dt = 1e9, tt = 0, acc0 = 0;
  for (let i = 1; i < 4; i++) {
    const a = T.p[i], b = T.p[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l2 = dx * dx + dy * dy + dz * dz;
    let t = ((ax - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / l2; const tc = clamp(t, i === 1 ? -0.6 : 0, 1);
    const ex = ax - a[0] - dx * tc, ey = y - a[1] - dy * tc, ez = z - a[2] - dz * tc, d = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (d < dt) { dt = d; tt = i - 1 + tc; }
  }
  const below = y - (1.4195 - 0.004);                                  // the thumb lies under the palm's plane
  let th = sstep(0.026, 0.013, dt) * sstep(-0.5, 0.25, tt);
  if (tt < 1) th *= sstep(0.012, -0.006, below - 0.35 * (z - 0.0)) * 0.999 + 0.001;
  // fingers
  let fi = 3;
  const zb = [0, 0, 0];
  for (let i = 0; i < 3; i++) zb[i] = (fz(FINGERS[i], ax) + fz(FINGERS[i + 1], ax)) / 2;
  const soft = 0.0045 * sstep(0.02, 0.004, ax - FINGERS[1].p[1][0]) + 0.0004;
  const m = [0, 0, 0, 0];
  const s0 = sstep(zb[0] - soft, zb[0] + soft, z), s1 = sstep(zb[1] - soft, zb[1] + soft, z), s2 = sstep(zb[2] - soft, zb[2] + soft, z);
  m[0] = s0; m[1] = (1 - s0) * s1; m[2] = (1 - s1) * s2 * (1 - s0); m[3] = (1 - s2) * (1 - s1) * (1 - s0);
  let rest = wHand * (1 - th), palm = 0;
  for (let i = 0; i < 4; i++) {
    if (m[i] <= 0) continue;
    const f = FINGERS[i], u = f.u;
    const t = (ax - f.p[1][0]) * u[0] + (y - f.p[1][1]) * u[1] + (z - f.p[1][2]) * u[2];
    const l1 = Math.hypot(f.p[2][0] - f.p[1][0], f.p[2][1] - f.p[1][1], f.p[2][2] - f.p[1][2]), l2 = l1 + Math.hypot(f.p[3][0] - f.p[2][0], f.p[3][1] - f.p[2][1], f.p[3][2] - f.p[2][2]);
    // the knuckle bends at the root joint: the back of the hand stays, the pad of the finger goes along
    const dn = y - f.p[1][1];
    const w1 = sstep(-0.013, 0.009, t - 0.25 * dn), w2 = sstep(l1 - 0.008, l1 + 0.008, t), w3 = sstep(l2 - 0.007, l2 + 0.007, t);
    const k = rest * m[i];
    palm += k * (1 - w1); add(FB[i][0][s], k * w1 * (1 - w2)); add(FB[i][1][s], k * w1 * w2 * (1 - w3)); add(FB[i][2][s], k * w1 * w2 * w3);
  }
  add(B('hand', s), palm);
  if (th > 0) {
    const k = wHand * th, w2 = sstep(1 - 0.22, 1 + 0.22, tt), w3 = sstep(2 - 0.18, 2 + 0.18, tt), w1 = sstep(-0.55, 0.3, tt);
    add(B('hand', s), k * (1 - w1)); add(FB[4][0][s], k * w1 * (1 - w2)); add(FB[4][1][s], k * w1 * w2 * (1 - w3)); add(FB[4][2][s], k * w1 * w2 * w3);
  }
}

/** weights at a rest-pose point: outI[o..o+3], outW[o..o+3] */
export function weightsAt(x, y, z, outI, outW, o = 0) {
  for (const i of used) acc[i] = 0; used.length = 0;
  const s = x >= 0 ? 1 : 0, ax = Math.abs(x);
  const a = armW(ax, y, z);
  if (a > 0) {
    const e = sstep(EL[0] - 0.055, EL[0] + 0.055, ax + 0.35 * (z - EL[2])), h = 0.55 * clamp((ax - WR[0] + 0.2) / 0.18, 0, 1) * sstep(WR[0] - 0.2, WR[0] - 0.1, ax) + 0.45 * sstep(WR[0] - 0.045, WR[0] + 0.02, ax);   // (a long way, so that a turn of the hand spreads over the forearm)
    add(B('upperarm', s), a * (1 - e));
    add(B('lowerarm', s), a * e * (1 - h));
    if (h > 0) handW(ax, y, z, s, a * h);
  }
  if (a < 1) {
    const r = 1 - a;
    // head and neck
    const hq = y - 0.3 * (z - HZ);
    let th = y > 1.5 ? sstep(1.545, 1.605, hq) : 0;
    if (y > 1.5 && th < 1) th = Math.max(th, 1 - sstep(0.0, 0.012, headCore(ax, y - HY, z - HZ)));
    const tn = sstep(1.43, 1.515, y - 0.15 * z) * (1 - 0.7 * sstep(0.06, 0.12, ax));
    add(BI.Head, r * th); add(BI.neck_01, r * (1 - th) * tn);
    const body = r * (1 - th) * (1 - tn);
    if (body > 0) {
      // legs
      const c = 0.905 + 0.3 * (ax - 0.09) + 0.3 * clamp(z, -0.1, 0.1);
      const tl = sstep(c + 0.075, c - 0.075, y);
      if (tl > 0) {
        const sl = sstep(-0.025, 0.025, x);
        for (let k = 0; k < 2; k++) {
          const w = body * tl * (k ? sl : 1 - sl); if (w <= 0) continue;
          const tk = sstep(KNEE[1] + 0.07, KNEE[1] - 0.07, y + 0.3 * (z - KNEE[2]));
          const tf = sstep(0.15, 0.065, y - 0.6 * Math.max(0, z - ANK[2] - 0.02));
          const tb = sstep(BALL[2] - 0.016, BALL[2] + 0.02, z) * sstep(0.1, 0.06, y);
          add(B('thigh', k), w * (1 - tk)); add(B('calf', k), w * tk * (1 - tf)); add(B('foot', k), w * tk * tf * (1 - tb)); add(B('ball', k), w * tk * tf * tb);
        }
      }
      const t0 = body * (1 - tl);
      if (t0 > 0) {
        const t1 = sstep(0.975, 1.075, y), t2 = sstep(1.05, 1.14, y), t3 = sstep(1.11, 1.21, y);
        const cl = sstep(0.045, 0.15, ax) * sstep(1.33, 1.41, y + 0.4 * Math.abs(z + 0.02));
        add(BI.pelvis, t0 * (1 - t1)); add(BI.spine_01, t0 * t1 * (1 - t2)); add(BI.spine_02, t0 * t2 * (1 - t3));
        add(BI.spine_03, t0 * t3 * (1 - cl)); add(B('clavicle', s), t0 * t3 * cl);
      }
    }
  }
  // the four strongest
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    let bi = -1, bw = 1e-4;
    for (const i of used) if (acc[i] > bw) { bw = acc[i]; bi = i; }
    if (bi < 0) { outI[o + k] = k ? outI[o] : 0; outW[o + k] = 0; continue; }
    outI[o + k] = bi; outW[o + k] = bw; sum += bw; acc[bi] = -acc[bi];
  }
  for (const i of used) acc[i] = Math.abs(acc[i]);
  if (sum <= 0) { outW[o] = 1; sum = 1; }
  for (let k = 0; k < 4; k++) outW[o + k] /= sum;
}
