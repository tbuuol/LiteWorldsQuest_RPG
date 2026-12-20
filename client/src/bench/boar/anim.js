// The clips, baked once: every frame the body is posed by a few curves, the feet are held on their ground targets
// by an analytic leg IK (so they cannot slide), and the result is stored as quaternion keys.
import * as THREE from 'three';
import { BONES, BI, LEGS } from './rig.js';

const TAU = Math.PI * 2, sin = Math.sin, cos = Math.cos;
const frac = x => x - Math.floor(x), clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const rot2 = (v, a) => [v[0] * cos(a) - v[1] * sin(a), v[0] * sin(a) + v[1] * cos(a)];   // [y,z] turned about +x
const ang = v => Math.atan2(v[1], v[0]), wrap = a => a - TAU * Math.round(a / TAU);
const kf = (t, k) => {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 0; i < k.length - 1; i++) if (t < k[i + 1][0]) { const u = (t - k[i][0]) / (k[i + 1][0] - k[i][0]); return k[i][1] + (k[i + 1][1] - k[i][1]) * u * u * (3 - 2 * u); }
  return k[k.length - 1][1];
};
const pulse = (t, c, w) => Math.exp(-((t - c) / w) * ((t - c) / w));
export const SPEED = { walk: 0.9, run: 5.0 };
const AXIAL = ['hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'snout', 'ear_L', 'ear_R', 'tail1', 'tail2', 'tail3'];

export function buildClips() {
  const bones = BONES.map(b => { const o = new THREE.Bone(); o.name = b[0]; return o; });
  BONES.forEach((b, i) => { if (b[1] != null) { const p = BI[b[1]]; bones[p].add(bones[i]); bones[i].position.set(b[2] - BONES[p][2], b[3] - BONES[p][3], b[4] - BONES[p][4]); } });
  const B = n => bones[BI[n]], hipsRest = B('hips').position.clone();
  const J = n => [BONES[BI[n]][3], BONES[BI[n]][4]], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const legs = {};
  const twoLink = (D, a, b, sign) => {
    const la = Math.hypot(a[0], a[1]), lb = Math.hypot(b[0], b[1]), d0 = Math.hypot(D[0], D[1]);
    const d = clamp(d0, Math.abs(la - lb) + 1e-4, la + lb - 1e-4), g = Math.acos(clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1));
    const aa = ang(D) + sign * g, a2 = [la * cos(aa), la * sin(aa)], b2 = [D[0] * d / d0 - a2[0], D[1] * d / d0 - a2[1]];
    return { A1: wrap(aa - ang(a)), A2: wrap(ang(b2) - ang(b)), err: Math.abs(d0 - d), far: d0 > d };
  };
  for (const key in LEGS) {
    const L = LEGS[key], j = L.bones.map(J), lg = legs[key] = { ...L, parent: B(L.front ? 'chest' : 'hips'), top: B(L.bones[0]) };
    const fet = j[j.length - 1]; lg.toeOff = sub(L.toe, fet); lg.toeZ = L.toe[1];
    if (L.front) { lg.sc = sub(j[1], j[0]); lg.hu = sub(j[2], j[1]); lg.fo = sub(j[3], j[2]); lg.cn = sub(j[4], j[3]); lg.a0 = lg.hu; lg.b0 = add(lg.fo, lg.cn); }
    else { lg.th = sub(j[1], j[0]); lg.sh = sub(j[2], j[1]); lg.cn = sub(j[3], j[2]); lg.a0 = add(lg.th, lg.cn); lg.b0 = lg.sh; }
    const D = add(lg.a0, lg.b0); lg.sign = Math.abs(twoLink(D, lg.a0, lg.b0, 1).A1) < Math.abs(twoLink(D, lg.a0, lg.b0, -1).A1) ? 1 : -1;
  }
  const newPose = () => {
    const P = { pos: [0, 0, 0], r: {}, legs: {} };
    for (const n of AXIAL) P.r[n] = [0, 0, 0];
    for (const k in LEGS) P.legs[k] = { x: 0, y: 0, z: 0, pitch: 0, flex: 0, scap: 0, fk: null };
    return P;
  };
  const eul = new THREE.Euler(), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), v3 = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const qx = a => new THREE.Quaternion().setFromAxisAngle(X, a), qz = a => new THREE.Quaternion().setFromAxisAngle(Z, a);
  const pq = new THREE.Quaternion();
  let maxErr = 0, errAt = "", curT = 0;
  const note = (e, key, s) => { if (e > maxErr) { maxErr = e; errAt = key + "@" + curT.toFixed(3) + (s.far ? " far" : " near"); } };
  function solve(P) {
    B('hips').position.set(hipsRest.x + P.pos[0], hipsRest.y + P.pos[1], hipsRest.z + P.pos[2]);
    for (const n of AXIAL) { const r = P.r[n]; eul.set(r[0], r[1], r[2], 'ZYX'); B(n).quaternion.setFromEuler(eul); }
    bones[0].updateMatrixWorld(true);
    for (const key in legs) {
      const lg = legs[key], L = P.legs[key], bn = lg.bones.map(B), r = rot2(lg.toeOff, L.pitch);
      v3.set(lg.x + L.x, L.y - r[0], lg.toeZ + L.z - r[1]).applyMatrix4(m4.copy(lg.parent.matrixWorld).invert()).sub(lg.top.position);
      const phi = Math.atan2(v3.x, -v3.y) * (L.fk ? 1 - L.fk.k : 1), D = [-Math.hypot(v3.x, v3.y), v3.z];
      lg.parent.getWorldQuaternion(pq);
      const q = [];
      let last;
      if (lg.front) {
        const S = L.scap, s = twoLink(sub(D, rot2(lg.sc, S)), lg.hu, add(lg.fo, rot2(lg.cn, L.flex)), lg.sign);
        if (!L.fk) note(s.err, key, s);
        q.push(qz(phi).multiply(qx(S)), qx(s.A1 - S), qx(s.A2 - s.A1), qx(L.flex)); last = s.A2 + L.flex;
      } else {
        const s = twoLink(D, add(lg.th, rot2(lg.cn, L.flex)), lg.sh, lg.sign);
        if (!L.fk) note(s.err, key, s);
        q.push(qz(phi).multiply(qx(s.A1)), qx(s.A2 - s.A1), qx(s.A1 + L.flex - s.A2)); last = s.A1 + L.flex;
      }
      q.push(pq.clone().multiply(qz(phi)).multiply(qx(last)).invert().multiply(qx(L.pitch)));
      if (L.fk) {
        const f = L.fk.a, k = L.fk.k;
        q.forEach((qq, i) => { const t = i === 0 ? qz(L.fk.rz || 0).multiply(qx(f[0])) : qx(f[i]); qq.slerp(t, k); });
      }
      bn.forEach((b, i) => b.quaternion.copy(q[i]));
    }
  }
  const names = BONES.map(b => b[0]).slice(1);
  const errs = {};
  function bake(name, dur, N, fn, loop) {
    const times = new Float32Array(N + 1), qv = names.map(() => new Float32Array((N + 1) * 4)), pv = new Float32Array((N + 1) * 3);
    maxErr = 0; errAt = "";
    for (let f = 0; f <= N; f++) {
      const t = dur * f / N; times[f] = t;
      const P = newPose(); curT = t; fn(loop && f === N ? 0 : t, P); solve(P);
      names.forEach((n, i) => {
        const q = B(n).quaternion, a = qv[i], o = f * 4;
        if (f > 0 && a[o - 4] * q.x + a[o - 3] * q.y + a[o - 2] * q.z + a[o - 1] * q.w < 0) { a[o] = -q.x; a[o + 1] = -q.y; a[o + 2] = -q.z; a[o + 3] = -q.w; }
        else { a[o] = q.x; a[o + 1] = q.y; a[o + 2] = q.z; a[o + 3] = q.w; }
      });
      const p = B('hips').position; pv[f * 3] = p.x; pv[f * 3 + 1] = p.y; pv[f * 3 + 2] = p.z;
    }
    errs[name] = maxErr > 1e-4 ? maxErr.toFixed(3) + " " + errAt : 0;
    const tracks = names.map((n, i) => new THREE.QuaternionKeyframeTrack(n + '.quaternion', times, qv[i]));
    tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, pv));
    return new THREE.AnimationClip(name, dur, tracks);
  }

  // one leg of a gait: p = phase in its own cycle (0 = touch down), beta = share of the cycle on the ground
  function gait(L, p, beta, stride, o) {
    const stance = stride * beta;
    if (p < beta) {
      const u = p / beta; L.z = o.zc + stance * (0.5 - u); L.y = 0; L.flex = 0;
      L.pitch = o.heel * sstep01((u - 0.70) / 0.30);
    } else {
      const s = (p - beta) / (1 - beta), m = -stride * (1 - beta) * o.carry, s2 = s * s, s3 = s2 * s, a = -stance / 2, b = stance / 2;
      L.z = o.zc + (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * m + (-2 * s3 + 3 * s2) * b + (s3 - s2) * m;
      const w = Math.pow(s, 0.85); L.y = o.lift * (1 - cos(TAU * w)) * 0.5;
      L.pitch = kf(s, [[0, o.heel], [0.28, o.heel * 1.7], [0.8, -0.12], [1, 0]]);
      L.flex = o.flex * Math.pow(sin(Math.PI * Math.pow(s, 0.9)), 1.3);
    }
    if (o.scap) L.scap = -o.scap * (L.z - o.zc);
  }
  const sstep01 = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

  const clips = {};

  // ---- idle: 6 s. Breath, a slow shift of weight, the head looks about, the snout works, ears flick, the tail swishes.
  clips.idle = bake('idle', 6, 144, (t, P) => {
    const w = TAU / 6, br = sin(2 * w * t);
    P.pos[0] = 0.012 * sin(w * t); P.pos[1] = -0.004 + 0.003 * br; P.pos[2] = 0.006 * sin(w * t + 1.3);
    P.r.hips[2] = 0.014 * sin(w * t + 0.4); P.r.hips[1] = 0.012 * sin(w * t + 2);
    P.r.spine1[0] = -0.010 * br; P.r.spine2[0] = 0.006 * br; P.r.chest[0] = 0.010 * br;
    P.r.spine2[1] = 0.02 * sin(w * t - 0.4);
    P.r.neck[1] = 0.13 * sin(w * t - 0.6) + 0.05 * sin(2 * w * t + 0.5); P.r.head[1] = 0.11 * sin(w * t - 0.95);
    P.r.neck[0] = NK + 0.07 * sin(w * t + 2.0) + 0.02 * br; P.r.head[0] = HD + 0.05 * sin(2 * w * t + 1.0); P.r.head[2] = 0.05 * sin(w * t + 0.3);
    const sn = pulse(t, 1.7, 0.45) + pulse(t, 4.5, 0.3);
    P.r.snout[0] = 0.16 * sn * sin(TAU * 3 * t); P.r.snout[1] = 0.10 * sn * sin(TAU * 2 * t + 1);
    const eL = pulse(t, 2.2, 0.07) - 0.6 * pulse(t, 2.36, 0.09) + 0.8 * pulse(t, 5.1, 0.07), eR = pulse(t, 3.6, 0.07) - 0.5 * pulse(t, 3.75, 0.09) + 0.5 * pulse(t, 5.16, 0.07);
    P.r.ear_L[0] = -0.45 * eL + 0.04 * sin(w * t); P.r.ear_L[1] = 0.25 * eL + 0.06 * sin(w * t + 1);
    P.r.ear_R[0] = -0.45 * eR + 0.04 * sin(w * t + 0.7); P.r.ear_R[1] = -0.25 * eR - 0.06 * sin(w * t + 2);
    const sw = 0.35 + 0.65 * (pulse(t, 0.9, 0.6) + pulse(t, 3.9, 0.7));
    P.r.tail1[2] = 0.30 * sw * sin(3 * w * t); P.r.tail2[2] = 0.38 * sw * sin(3 * w * t - 0.7); P.r.tail3[2] = 0.42 * sw * sin(3 * w * t - 1.4);
    P.r.tail1[0] = 0.05 + 0.04 * sin(2 * w * t);
  }, true);

  // ---- walk: lateral sequence (LH, LF, RH, RF), 0.8 s, 0.72 m per cycle
  {
    const T = 0.8, stride = SPEED.walk * T, beta = 0.62, ph0 = { HL: 0, FL: 0.25, HR: 0.5, FR: 0.75 };
    clips.walk = bake('walk', T, 40, (t, P) => {
      const ph = t / T;
      for (const k in ph0) gait(P.legs[k], frac(ph - ph0[k]), beta, stride, k[0] === 'F' ? { zc: -0.03, lift: 0.07, heel: 0.45, flex: 0.85, scap: 0.75, carry: 0.6 } : { zc: 0.02, lift: 0.06, heel: 0.42, flex: 0.15, carry: 0.6 });
      const hy = 0.007 * cos(2 * TAU * (ph - 0.31)), cy = 0.007 * cos(2 * TAU * (ph - 0.56)) - 0.012;
      P.pos[1] = -0.016 + hy; P.r.hips[0] = -(cy - hy) / 0.64;
      P.pos[0] = 0.011 * cos(TAU * (ph - 0.31)); P.r.hips[2] = 0.03 * sin(TAU * (ph - 0.25));
      const yh = -0.055 * cos(TAU * (ph - 0.81)), yc = -0.045 * cos(TAU * (ph - 0.06));
      P.r.hips[1] = yh; P.r.spine1[1] = P.r.spine2[1] = P.r.chest[1] = (yc - yh) / 3;
      P.r.chest[2] = -0.03 * sin(TAU * (ph - 0.5)) - P.r.hips[2];
      P.r.neck[1] = -yc * 0.6; P.r.head[1] = -yc * 0.4 + 0.02 * sin(TAU * ph);
      P.r.neck[0] = 0.05 + 0.04 * cos(2 * TAU * (ph - 0.68)); P.r.head[0] = 0.025 * cos(2 * TAU * (ph - 0.76)); P.r.head[2] = 0.025 * sin(TAU * (ph - 0.3));
      P.r.snout[0] = 0.03 * sin(2 * TAU * ph);
      P.r.ear_L[0] = 0.05 * cos(2 * TAU * (ph - 0.80)); P.r.ear_R[0] = 0.05 * cos(2 * TAU * (ph - 0.85));
      P.r.tail1[2] = 0.22 * sin(TAU * (ph - 0.1)); P.r.tail2[2] = 0.30 * sin(TAU * (ph - 0.25)); P.r.tail3[2] = 0.34 * sin(TAU * (ph - 0.4));
      P.r.tail1[0] = 0.06 + 0.05 * cos(2 * TAU * (ph - 0.45));
    }, true);
  }

  // ---- run: a gallop / charge, 0.4 s, 2.0 m per cycle. Hinds strike together, then the fronts, then it flies gathered.
  {
    const T = 0.4, stride = SPEED.run * T, beta = 0.22, ph0 = { HL: 0, HR: 0.08, FL: 0.42, FR: 0.52 };
    clips.run = bake('run', T, 36, (t, P) => {
      const ph = t / T;
      for (const k in ph0) gait(P.legs[k], frac(ph - ph0[k]), beta, stride, k[0] === 'F' ? { zc: 0.03, lift: 0.17, heel: 0.6, flex: 1.45, scap: 0.9, carry: 0.22 } : { zc: 0.07, lift: 0.15, heel: 0.6, flex: 0.35, carry: 0.22 });
      const th = 0.085 * cos(TAU * (ph - 0.13)), g = cos(TAU * (ph - 0.87)), up = th + 0.10 * g;
      P.pos[1] = -0.030 + 0.032 * g - 0.30 * sin(up);
      P.r.hips[0] = -up; P.r.spine1[0] = 0.09 * g; P.r.spine2[0] = 0.07 * g; P.r.chest[0] = 0.03 * g;
      P.r.hips[2] = 0.025 * sin(TAU * (ph - 0.1)); P.r.chest[2] = -0.04 * sin(TAU * (ph - 0.5)); P.r.hips[1] = 0.02 * sin(TAU * ph);
      const thl = 0.085 * cos(TAU * (ph - 0.21));
      P.r.neck[0] = 0.10 + 0.55 * thl - 0.05 * g; P.r.head[0] = 0.02 + 0.3 * thl; P.r.head[2] = 0.02 * sin(TAU * ph);
      P.r.ear_L[0] = P.r.ear_R[0] = -0.55 + 0.12 * cos(TAU * (ph - 0.25)); P.r.ear_L[2] = -0.15; P.r.ear_R[2] = 0.15;
      P.r.tail1[0] = 1.0 + 0.25 * cos(TAU * (ph - 0.3)); P.r.tail2[0] = 0.45 + 0.25 * cos(TAU * (ph - 0.45)); P.r.tail3[0] = 0.25 + 0.3 * cos(TAU * (ph - 0.6));
      P.r.tail2[2] = 0.1 * sin(TAU * ph);
    }, true);
  }

  // ---- attack: gathers, drops the head, then drives forward and rips upward with the tusks. 0.9 s
  clips.attack = bake('attack', 0.9, 45, (t, P) => {
    P.pos[2] = kf(t, [[0, 0], [0.27, -0.065], [0.40, 0.10], [0.52, 0.09], [0.9, 0]]);
    P.pos[1] = kf(t, [[0, 0], [0.27, -0.045], [0.40, -0.03], [0.52, -0.03], [0.9, 0]]);
    P.r.hips[0] = kf(t, [[0, 0], [0.27, 0.06], [0.41, -0.07], [0.58, -0.03], [0.9, 0]]);
    P.r.spine2[0] = kf(t, [[0, 0], [0.27, 0.06], [0.41, -0.07], [0.9, 0]]);
    P.r.neck[0] = NK + kf(t, [[0, 0], [0.26, 0.50], [0.40, -0.16], [0.50, -0.11], [0.9, 0]]);
    P.r.head[0] = HD + kf(t, [[0, 0], [0.27, 0.34], [0.42, -0.26], [0.54, -0.14], [0.9, 0]]);
    P.r.head[2] = kf(t, [[0, 0], [0.28, 0.10], [0.42, -0.30], [0.9, 0]]);
    P.r.neck[1] = kf(t, [[0, 0], [0.28, -0.12], [0.42, 0.20], [0.9, 0]]);
    P.r.chest[1] = kf(t, [[0, 0], [0.28, -0.04], [0.42, 0.07], [0.9, 0]]);
    P.r.snout[0] = kf(t, [[0, 0], [0.40, -0.12], [0.9, 0]]);
    const e = kf(t, [[0, 0], [0.2, -0.6], [0.55, -0.5], [0.9, 0]]); P.r.ear_L[0] = P.r.ear_R[0] = e;
    P.r.tail1[0] = kf(t, [[0, 0.05], [0.3, 0.9], [0.5, 1.1], [0.9, 0.05]]); P.r.tail2[0] = kf(t, [[0, 0], [0.35, 0.4], [0.9, 0]]); P.r.tail2[2] = 0.3 * pulse(t, 0.5, 0.1);
    // the right fore foot stamps forward with the thrust and comes back
    const L = P.legs.FR, a = kf(t, [[0.26, 0], [0.40, 1], [0.62, 1], [0.82, 0]]);
    L.z = 0.12 * a; L.y = 0.07 * (pulse(t, 0.33, 0.045) + 0.7 * pulse(t, 0.72, 0.06)); L.flex = 0.9 * (pulse(t, 0.32, 0.05) + 0.7 * pulse(t, 0.71, 0.06)); L.pitch = 0.4 * pulse(t, 0.31, 0.04);
    for (const k of ['FL', 'FR']) P.legs[k].scap = kf(t, [[0, 0], [0.27, -0.10], [0.41, 0.22], [0.9, 0]]);
  }, false);

  // ---- hit: a flinch away from the blow, sinking on the hocks, and back. 0.5 s
  clips.hit = bake('hit', 0.5, 30, (t, P) => {
    P.pos[2] = kf(t, [[0, 0], [0.09, -0.075], [0.30, -0.02], [0.5, 0]]);
    P.pos[1] = kf(t, [[0, 0], [0.09, -0.055], [0.28, 0.004], [0.5, 0]]);
    P.pos[0] = kf(t, [[0, 0], [0.10, -0.035], [0.5, 0]]);
    P.r.hips[1] = kf(t, [[0, 0], [0.10, 0.09], [0.5, 0]]); P.r.hips[2] = kf(t, [[0, 0], [0.10, 0.06], [0.5, 0]]);
    P.r.hips[0] = kf(t, [[0, 0], [0.10, -0.07], [0.3, 0.015], [0.5, 0]]);
    P.r.spine1[0] = kf(t, [[0, 0], [0.10, 0.07], [0.5, 0]]); P.r.spine2[1] = kf(t, [[0, 0], [0.10, -0.08], [0.5, 0]]);
    P.r.neck[0] = NK + kf(t, [[0, 0], [0.08, -0.26], [0.28, 0.12], [0.5, 0]]); P.r.neck[1] = kf(t, [[0, 0], [0.10, -0.32], [0.32, 0.05], [0.5, 0]]);
    P.r.head[0] = HD + kf(t, [[0, 0], [0.10, -0.16], [0.3, 0.06], [0.5, 0]]); P.r.head[2] = kf(t, [[0, 0], [0.10, 0.24], [0.5, 0]]);
    const e = kf(t, [[0, 0], [0.07, -0.7], [0.3, -0.3], [0.5, 0]]); P.r.ear_L[0] = P.r.ear_R[0] = e;
    P.r.tail1[0] = kf(t, [[0, 0.05], [0.1, -0.25], [0.28, 0.5], [0.5, 0.05]]); P.r.tail2[2] = kf(t, [[0, 0], [0.12, 0.5], [0.26, -0.4], [0.5, 0]]);
    const L = P.legs.FL; L.y = 0.05 * pulse(t, 0.13, 0.05); L.z = kf(t, [[0.06, 0], [0.2, -0.06], [0.3, -0.06], [0.46, 0]]); L.flex = 0.7 * (pulse(t, 0.13, 0.05) + pulse(t, 0.38, 0.05)); L.y += 0.04 * pulse(t, 0.38, 0.045);
  }, false);

  // ---- die: staggers, the fore legs give way, it goes over on its side, kicks once and lies still. 2.4 s, no loop
  clips.die = bake('die', 2.4, 96, (t, P) => {
    const u = clamp((t - 0.55) / 0.55, 0, 1), bounce = t > 1.1 ? Math.exp(-(t - 1.1) * 9) * sin((t - 1.1) * 22) : 0;
    const roll = Math.PI / 2 * Math.pow(u, 2.1) - 0.05 * bounce;
    const sag = kf(t, [[0, 0], [0.14, 0.045], [0.34, 0.01], [0.85, 0.17]]);
    P.r.hips[2] = roll;
    P.pos[1] = (0.64 - sag) * cos(roll) + DIE_Y * sin(roll) - 0.64 + 0.012 * Math.abs(bounce) + 0.065 * sin(2 * Math.min(roll, Math.PI / 2));
    P.pos[0] = -0.33 * sin(roll) + kf(t, [[0, 0], [0.3, 0.03], [0.6, -0.02]]);
    P.pos[2] = kf(t, [[0, 0], [0.14, -0.05], [0.8, 0.03]]);
    P.r.hips[0] = kf(t, [[0.25, 0], [0.72, 0.10], [1.15, 0.0]]);
    P.r.hips[1] = kf(t, [[0, 0], [0.14, 0.06], [1.1, 0]]);
    P.r.spine1[0] = kf(t, [[0.3, 0], [0.8, -0.08], [1.4, 0.04]]); P.r.spine2[1] = kf(t, [[0.7, 0], [1.3, -0.05]]);
    P.r.neck[0] = NK * kf(t, [[0, 1], [0.5, 0]]) + kf(t, [[0, 0], [0.13, -0.28], [0.45, 0.06], [0.8, -0.20], [1.25, -0.08], [1.6, -0.03]]);
    P.r.head[0] = HD * kf(t, [[0, 1], [0.5, 0]]) + kf(t, [[0, 0], [0.13, -0.2], [0.5, 0.04], [0.85, -0.10], [1.3, -0.06]]);
    const hd = kf(t, [[0.75, 0], [1.22, 1]]) - 0.10 * (t > 1.22 ? Math.exp(-(t - 1.22) * 8) * sin((t - 1.22) * 20) : 0);
    P.r.neck[1] = -0.12 * hd; P.r.head[1] = -0.10 * hd; P.r.head[2] = kf(t, [[0, 0], [0.13, 0.15], [0.6, -0.05], [1.3, 0.06]]);
    const e = kf(t, [[0, 0], [0.1, -0.7], [1.2, -0.5], [2.0, -0.15]]); P.r.ear_L[0] = P.r.ear_R[0] = e; P.r.ear_R[2] = 0.25 * hd;
    P.r.tail1[2] = -0.55 * kf(t, [[0.9, 0], [1.4, 1]]) + 0.3 * pulse(t, 1.75, 0.08); P.r.tail2[2] = -0.15 * kf(t, [[1.0, 0], [1.5, 1]]);
    P.r.tail1[0] = kf(t, [[0, 0.05], [0.12, 0.7], [0.8, 0.2], [1.3, 0.5]]);
    P.r.snout[0] = 0.1 * pulse(t, 1.7, 0.1);
    // legs: planted while it sags, then free; a last kick of the upper hind leg, then slack
    const k = sstep01((roll - 0.35) / 0.75), kick = pulse(t, 1.62, 0.09) - 0.5 * pulse(t, 1.84, 0.10), rel = kf(t, [[1.3, 0], [2.3, 1]]);
    P.legs.HL.fk = { k, rz: -0.30 - 0.03 * rel, a: [-0.12 + 0.55 * kick + 0.05 * rel, 0.50 - 0.6 * kick, -0.45 + 0.5 * kick, 0.45 + 0.2 * rel] };
    const tk = Math.pow(sin(2 * Math.min(roll, Math.PI / 2)), 1.5);   // the legs of the under side fold away while it goes over
    P.legs.HR.fk = { k, rz: -0.10 + 0.25 * tk, a: [0.22 + 0.12 * kick - 0.75 * tk, -0.08 + 1.1 * tk, 0.14 - 0.8 * tk, 0.50 + 0.15 * rel] };
    P.legs.FL.fk = { k, rz: -0.34 - 0.03 * rel, a: [0.05, -0.30 + 0.2 * kick, 0.15 - 0.3 * kick, 0.75 + 0.1 * rel, 0.5] };
    P.legs.FR.fk = { k, rz: -0.09 + 0.25 * tk, a: [0.0, -0.55 + 0.1 * tk, -0.05 - 0.6 * tk, 0.35 + 0.1 * rel + 1.2 * tk, 0.55] };
    const st = kf(t, [[0.05, 0], [0.16, 1], [0.4, 1], [0.55, 0]]);   // the stagger step
    P.legs.FR.x = -0.05 * st; P.legs.FR.y = 0.05 * pulse(t, 0.11, 0.04); P.legs.HL.x = 0.04 * st; P.legs.HL.y = 0.04 * pulse(t, 0.2, 0.04);
  }, false);

  return { clips, errs };
}
const DIE_Y = 0.19, NK = -0.13, HD = -0.05;   // the standing boar carries its head a little raised, watchful
