// Skeleton (31 bones, all with identity rest rotation, so a bone's rotation is a rotation about world axes)
// and the skin weights as a function of the rest position.
import { sstep } from './shape.js';

export const BONES = [
  ['root', null, 0, 0, 0],
  ['hips', 'root', 0, 0.64, -0.44],
  ['spine1', 'hips', 0, 0.64, -0.22],
  ['spine2', 'spine1', 0, 0.64, 0.0],
  ['chest', 'spine2', 0, 0.64, 0.20],
  ['neck', 'chest', 0, 0.66, 0.38],
  ['head', 'neck', 0, 0.68, 0.50],
  ['snout', 'head', 0, 0.50, 0.80],
  ['ear_L', 'head', 0.078, 0.772, 0.515],
  ['ear_R', 'head', -0.078, 0.772, 0.515],
  ['tail1', 'hips', 0, 0.715, -0.645],
  ['tail2', 'tail1', 0, 0.63, -0.70],
  ['tail3', 'tail2', 0, 0.54, -0.712],
];
export const LEGS = {};   // name -> { side, front, joints: [[y,z]...], x, toe: [y,z] }
for (const [sd, sg] of [['L', 1], ['R', -1]]) {
  BONES.push(['thigh_' + sd, 'hips', 0.115 * sg, 0.60, -0.44], ['shank_' + sd, 'thigh_' + sd, 0.115 * sg, 0.42, -0.34],
    ['hock_' + sd, 'shank_' + sd, 0.115 * sg, 0.255, -0.54], ['hfoot_' + sd, 'hock_' + sd, 0.115 * sg, 0.085, -0.52]);
  BONES.push(['scap_' + sd, 'chest', 0.11 * sg, 0.80, 0.20], ['hum_' + sd, 'scap_' + sd, 0.11 * sg, 0.55, 0.33],
    ['fore_' + sd, 'hum_' + sd, 0.11 * sg, 0.42, 0.225], ['carp_' + sd, 'fore_' + sd, 0.11 * sg, 0.228, 0.265], ['ffoot_' + sd, 'carp_' + sd, 0.11 * sg, 0.085, 0.27]);
  LEGS['H' + sd] = { front: false, x: 0.115 * sg, bones: ['thigh_' + sd, 'shank_' + sd, 'hock_' + sd, 'hfoot_' + sd], toe: [0, -0.475] };
  LEGS['F' + sd] = { front: true, x: 0.11 * sg, bones: ['scap_' + sd, 'hum_' + sd, 'fore_' + sd, 'carp_' + sd, 'ffoot_' + sd], toe: [0, 0.312] };
}
export const BI = {}; BONES.forEach((b, i) => BI[b[0]] = i);
export const NB = BONES.length;

function segd(x, y, z, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  let t = (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz); t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - dx * t, py - dy * t, pz - dz * t);
}
// leg chains (left side): [bone, ay, az, by, bz, r0, r1, max]
const HIND = [['thigh', 0.60, -0.44, 0.42, -0.34, 0.06, 0.165, 1], ['shank', 0.42, -0.34, 0.255, -0.54, 0.075, 0.14, 1],
  ['hock', 0.255, -0.54, 0.085, -0.52, 0.06, 0.11, 1], ['hfoot', 0.085, -0.52, 0.0, -0.49, 0.06, 0.11, 1]];
const FRONT = [['scap', 0.80, 0.20, 0.55, 0.33, 0.03, 0.14, 0.5], ['hum', 0.55, 0.33, 0.42, 0.225, 0.05, 0.135, 1],
  ['fore', 0.42, 0.225, 0.228, 0.265, 0.075, 0.13, 1], ['carp', 0.228, 0.265, 0.085, 0.27, 0.06, 0.11, 1], ['ffoot', 0.085, 0.27, 0.0, 0.30, 0.06, 0.11, 1]];
const AX = ['hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'snout'].map(n => BI[n]);
const JZ = [-0.22, 0.0, 0.2, 0.38, 0.5, 0.83], JB = [0.10, 0.10, 0.09, 0.07, 0.06, 0.035], JS = [0, 0, 0, 0.2, 0.35, 0];
export function weightsAt(x, y, z, out) {
  out.fill(0);
  // the axial chain, split along z (the head joint plane leans with the skull)
  let cur = 1;
  for (let j = 0; j < 6; j++) {
    const q = z - JS[j] * (y - 0.68), s = sstep(JZ[j] - JB[j], JZ[j] + JB[j], q);
    out[AX[j]] = cur * (1 - s); cur *= s;
  }
  out[AX[6]] = cur;
  let tot = 0; const parts = [];
  for (const [sd, sg] of [['L', 1], ['R', -1]]) for (const [ch, lx] of [[HIND, 0.115], [FRONT, 0.11]]) {
    let m = 0, sum = 0; const ws = [];
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i], d = segd(x, y, z, lx * sg, c[1], c[2], lx * sg, c[3], c[4]);
      m = Math.max(m, c[7] * (1 - sstep(c[5], c[6], d)));
      const w = 1 / (d * d * d * d + 1e-9); ws.push(w); sum += w;
    }
    if (m > 0) { parts.push([m, ch, sd, ws, sum]); tot += m; }
  }
  if (tot > 0) {
    const ax = Math.max(0, 1 - tot), nrm = 1 / (ax + tot);
    for (let i = 0; i < NB; i++) out[i] *= ax * nrm;
    for (const [m, ch, sd, ws, sum] of parts) for (let i = 0; i < ch.length; i++) out[BI[ch[i][0] + '_' + sd]] += m * nrm * ws[i] / sum;
  }
  return out;
}

// dense weights (nv x NB) -> smoothed over the mesh -> the 4 strongest, normalized
export function skinMesh(pos, idx, nv, smoothIters = 2) {
  let W = new Float32Array(nv * NB); const row = new Float32Array(NB);
  for (let v = 0; v < nv; v++) { weightsAt(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], row); W.set(row, v * NB); }
  const nb = Array.from({ length: nv }, () => new Set());
  for (let i = 0; i < idx.length; i += 3) { const a = idx[i], b = idx[i + 1], c = idx[i + 2]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  for (let it = 0; it < smoothIters; it++) {
    const W2 = new Float32Array(nv * NB);
    for (let v = 0; v < nv; v++) {
      const s = nb[v], k = s.size ? 0.5 / s.size : 0, o = v * NB;
      for (let b = 0; b < NB; b++) W2[o + b] = W[o + b] * (s.size ? 0.5 : 1);
      for (const u of s) { const uo = u * NB; for (let b = 0; b < NB; b++) W2[o + b] += W[uo + b] * k; }
    }
    W = W2;
  }
  const si = new Uint8Array(nv * 4), sw = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) top4(W, v * NB, si, sw, v * 4);
  return { si, sw };
}
export function top4(W, o, si, sw, p) {
  let sum = 0; const used = [-1, -1, -1, -1];
  for (let k = 0; k < 4; k++) {
    let best = -1, bw = 1e-5;
    for (let b = 0; b < NB; b++) if (W[o + b] > bw && b !== used[0] && b !== used[1] && b !== used[2]) { bw = W[o + b]; best = b; }
    used[k] = best; if (best < 0) { si[p + k] = 0; sw[p + k] = 0; } else { si[p + k] = best; sw[p + k] = bw; sum += bw; }
  }
  for (let k = 0; k < 4; k++) sw[p + k] /= sum || 1;
}
export function skinAt(x, y, z) {
  const row = weightsAt(x, y, z, new Float32Array(NB)), si = new Uint8Array(4), sw = new Float32Array(4); top4(row, 0, si, sw, 0);
  return { si: Array.from(si), sw: Array.from(sw) };
}
