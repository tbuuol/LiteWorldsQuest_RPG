// wear.js — what a person wears, built by code on the body's own field: every piece is the body's surface moved out by
// the cloth's looseness, cut where the piece ends (neck, cuffs, hems), turned in at its edges (a hem: cloth has two
// sides), then thrown into folds. It follows the skeleton by the body's own weights there and the creator's sliders by
// the same fields the body uses (sliders.js), so one piece fits thin and stout alike. The skin under a piece is not
// drawn (hides): nothing can poke through, and nothing is drawn twice.
//
// A look says what is worn as { wear: { piece: '#rrggbb', ... } } (the game's kit.json names: shirt, tunic, pants,
// woolpants, skirt, robe, hood, shoes, boots, gloves).
let THREE = null;   // (given by model.js: this file is also read by a worker, which has no three.js)
export function useThree(T) { THREE = T; }
import { F3 as BODY } from './shape.js';
import { mesh, decimate, smin, smax, sstep, clamp, mix, noise3, ell, cap, uniform, profile, section } from './sdf.js';
import { weightsAt } from './weights.js';
import { KEYS, keyWeights, point } from './sliders.js';
import { HY, HZ } from './head.js';

const TAU = Math.PI * 2;
const bump = (d, w) => Math.exp(-(d * d) / (w * w));
// a fold's profile: round ridges, narrower valleys (0..1)
const fold = t => Math.pow(0.5 + 0.5 * Math.sin(t), 1.5);
// materials (the shader's kinds)
const LINEN = 0, WOOL = 1, LEATHER = 2, METAL = 3, ROPE = 4;
// parts of a piece (which dye a vertex takes): the cloth, its trim, fixed leather, fixed metal, rope
const MAIN = 0, TRIM = 1, BELT = 2, BUCKLE = 3, CORD = 4, SOLE = 5;

// ---------------------------------------------------------------- the tools
const stepped = (a, h, b) => { const o = []; for (let x = a; ; x += h) { o.push(x); if (x >= b) break; } return new Float64Array(o); };

// keep the part of a mesh where c <= 0 (c: one value per vertex), cutting the triangles that cross exactly at c = 0
function clip(m, c) {
  const P = Array.from(m.pos), N = Array.from(m.nrm), C = Array.from(c), I = [], made = new Map(), nv0 = m.pos.length / 3;
  const cross = (a, b) => {
    const k = a < b ? a * nv0 + b : b * nv0 + a; let v = made.get(k); if (v !== undefined) return v;
    const t = C[a] / (C[a] - C[b]); v = P.length / 3;
    for (let i = 0; i < 3; i++) { P.push(P[a * 3 + i] + (P[b * 3 + i] - P[a * 3 + i]) * t); N.push(N[a * 3 + i] + (N[b * 3 + i] - N[a * 3 + i]) * t); }
    C.push(0); made.set(k, v); return v;
  };
  for (let t = 0; t < m.idx.length; t += 3) {
    const v = [m.idx[t], m.idx[t + 1], m.idx[t + 2]], inn = v.map(i => C[i] <= 0), n = inn[0] + inn[1] + inn[2];
    if (n === 3) I.push(v[0], v[1], v[2]);
    else if (n === 1) { const k = inn.indexOf(true), a = v[k], b = v[(k + 1) % 3], d = v[(k + 2) % 3]; I.push(a, cross(a, b), cross(a, d)); }
    else if (n === 2) { const k = inn.indexOf(false), a = v[k], b = v[(k + 1) % 3], d = v[(k + 2) % 3], ab = cross(b, a), ad = cross(d, a); I.push(ab, b, d, ab, d, ad); }
  }
  // compact
  const used = new Int32Array(P.length / 3).fill(-1); let n = 0; for (const i of I) if (used[i] < 0) used[i] = n++;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), cut = new Float32Array(n);
  for (let i = 0; i < used.length; i++) { const u = used[i]; if (u < 0) continue; for (let k = 0; k < 3; k++) { pos[u * 3 + k] = P[i * 3 + k]; nrm[u * 3 + k] = N[i * 3 + k]; } cut[u] = C[i]; }
  return { pos, nrm, cut, idx: Uint32Array.from(I, i => used[i]) };
}

// the half (x >= 0, its middle vertices at x = 0) made whole
function mirror(h) {
  const nv = h.pos.length / 3, map = new Int32Array(nv); let n = nv;
  for (let v = 0; v < nv; v++) map[v] = h.pos[v * 3] === 0 ? v : n++;
  const o = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), cut: new Float32Array(n), idx: new Uint32Array(h.idx.length * 2) };
  for (let v = 0; v < nv; v++) for (const [w, s] of [[v, 1], [map[v], -1]]) {
    o.pos[w * 3] = h.pos[v * 3] * s; o.pos[w * 3 + 1] = h.pos[v * 3 + 1]; o.pos[w * 3 + 2] = h.pos[v * 3 + 2];
    o.nrm[w * 3] = h.nrm[v * 3] * s; o.nrm[w * 3 + 1] = h.nrm[v * 3 + 1]; o.nrm[w * 3 + 2] = h.nrm[v * 3 + 2]; o.cut[w] = h.cut ? h.cut[v] : -1;
  }
  const ni = h.idx.length; o.idx.set(h.idx);
  for (let t = 0; t < ni; t += 3) { o.idx[ni + t] = map[h.idx[t]]; o.idx[ni + t + 1] = map[h.idx[t + 2]]; o.idx[ni + t + 2] = map[h.idx[t + 1]]; }
  return o;
}

// cloth has two sides: along every open edge the sheet is turned in (its thickness, then a band of its inside)
function hem(m, thick, deep) {
  const nv = m.pos.length / 3, idx = m.idx, edge = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + (e + 1) % 3]; edge.set(a * nv + b, 1); }
  const open = []; for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + (e + 1) % 3]; if (!edge.has(b * nv + a)) open.push(a, b); }
  if (!open.length) return m;
  // the band: every triangle with all its corners within `deep` of the cut
  const dup = new Int32Array(nv).fill(-1), P = Array.from(m.pos), N = Array.from(m.nrm), I = Array.from(idx), inner = [];
  const twin = v => { if (dup[v] < 0) { dup[v] = P.length / 3; for (let k = 0; k < 3; k++) { P.push(m.pos[v * 3 + k] - m.nrm[v * 3 + k] * thick); N.push(-m.nrm[v * 3 + k]); } inner.push(v); } return dup[v]; };
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; if (m.cut[a] > -deep && m.cut[b] > -deep && m.cut[c] > -deep) I.push(twin(a), twin(c), twin(b)); }
  for (let i = 0; i < open.length; i += 2) { const a = open[i], b = open[i + 1]; if (dup[a] < 0 || dup[b] < 0) continue; I.push(a, twin(a), b, b, twin(a), twin(b)); }
  const n = P.length / 3, o = { pos: Float32Array.from(P), nrm: Float32Array.from(N), cut: new Float32Array(n), in: new Uint8Array(n), idx: Uint32Array.from(I) };
  o.cut.set(m.cut); for (const v of inner) { o.cut[dup[v]] = m.cut[v]; o.in[dup[v]] = 1; }
  return o;
}

// area-weighted vertex normals
function normals(P, I) {
  const out = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    out[a] += nx; out[a + 1] += ny; out[a + 2] += nz; out[b] += nx; out[b + 1] += ny; out[b + 2] += nz; out[c] += nx; out[c + 1] += ny; out[c + 2] += nz;
  }
  for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
  return out;
}

// ---------------------------------------------------------------- shapes shared by the pieces
// round the trunk's axis: the angle a fold is counted by
const round = (x, z) => Math.atan2(x, z + 0.012);
// the line a collar is cut along: a cone about the neck (higher at the back), with a slit down the front
const neckline = (ax, y, z, at, notch) => {
  const r = Math.hypot(ax, (z + 0.018) * 0.9);
  let c = y - (at + 1.15 * Math.max(0, r - 0.062) + 0.012 * sstep(0.03, -0.06, z));
  if (notch && z > 0) c = Math.max(c, Math.min(y - (at - notch), (0.009 + 0.2 * (y - (at - notch))) - ax));
  return c;
};
// folds falling from a gathering line (a belt, a waistband): counted round the body, wandering, deeper the further down
const falling = (x, y, z, n, seed) => fold(n * round(x, z) + 2.6 * noise3(x * 4 + seed, y * 1.6, z * 4) + 1.2 * noise3(x * 11, y * 5 + seed, z * 11));

// The trunk and legs as cloth meets them: at each height the furthest the body reaches to the side, to the front and
// to the back, without its muscles and hollows. Cloth hangs from where the body is widest above.
const HULL_Y0 = 0.04, HULL_DY = 0.01, HULL = [];
{
  const root = (g, a, b) => { for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (g(m) < 0) a = m; else b = m; } return (a + b) / 2; };
  let lastSide = 0.17;
  for (let y = HULL_Y0; y < 1.475; y += HULL_DY) {
    const legs = y < 0.84, x0 = legs ? 0.11 : 0;
    let side = y > 1.35 ? lastSide : root(x => BODY(x, y, -0.008), x0, 0.34), fr = -1, bk = 1;
    if (y <= 1.35) lastSide = side;
    for (const x of legs ? [0.07, 0.1, 0.13, 0.15] : [0, 0.035, 0.07, 0.1]) {
      const zc = legs ? -0.03 + 0.03 * sstep(0.1, 0.5, y) : -0.01;
      if (BODY(x, y, zc) >= 0) continue;
      fr = Math.max(fr, root(z => BODY(x, y, z), zc, 0.3)); bk = Math.min(bk, -root(z => BODY(x, y, -z), -zc, 0.3));
    }
    HULL.push([y, side, fr, bk]);
  }
  const raw = HULL.map(r => r.slice());
  for (let i = 0; i < HULL.length; i++) if (HULL[i][0] > 0.88) for (let c = 1; c < 4; c++) { let a = 0, n = 0; for (let k = -5; k <= 5; k++) { const r = raw[i + k]; if (r && r[0] > 0.84) { const w = 6 - Math.abs(k); a += r[c] * w; n += w; } } HULL[i][c] = Math.max(a / n, raw[i][c] - 0.004); }
}
/** a garment's cross-sections from the hull: `rule(y, [side, front, back] of the body, the row above as draped)` -> the cloth's row */
function drape(yTop, yBot, rule) {
  const rows = []; let above = null;
  for (let i = HULL.length - 1; i >= 0; i--) { const h = HULL[i]; if (h[0] > yTop + 1e-6 || h[0] < yBot - 0.03) continue; above = rule(h[0], [h[1], h[2], -h[3]], above); rows.unshift([h[0], above[0], above[1], above[2]]); }
  const P = profile(rows, 0.005), o = [0, 0, 0];
  // distance to the cloth hanging so (ax across, z front to back)
  return (ax, y, z) => { P(y, o); const cz = (o[1] - o[2]) / 2, hd = (o[1] + o[2]) / 2; return section(ax, z - cz, o[0], o[0], hd, hd, 2.5); };
}
// hanging freely: off the body by `off`, coming back towards it by at most `slope` per metre down
const hang = (off, slope) => (y, b, up) => b.map((v, i) => Math.max(v + off, up ? up[i] - slope * HULL_DY : 0));

// ---------------------------------------------------------------- the pieces
// Each piece: parts [{ f, cut, box, cell, tris, hem, folds(x, y, z), part(ax, y, z, cut) -> [PART, KIND], skirt }] and
// hides(ax, y, z): the skin there is not drawn. o = options from the whole outfit (what else is worn).
const sleeveFolds = (x, y, z, k) => {
  const ax = Math.abs(x);
  return 0.005 * k * bump(ax - 0.425, 0.08) * (fold(115 * ax + 5 * Math.atan2(y - 1.42, z + 0.02) + 3 * noise3(x * 8, y * 8, z * 8)) - 0.4)                // the elbow
    + 0.005 * bump(Math.hypot(ax - 0.2, y - 1.33), 0.09) * (fold(7 * Math.atan2(y - 1.33, ax - 0.2) + 2 * noise3(x * 7, y * 7, z * 7)) - 0.4)              // from the armpit
    + 0.003 * k * sstep(0.3, 0.38, ax) * (fold(46 * ax + 3 * Math.atan2(y - 1.42, z + 0.02) + 2.5 * noise3(x * 5, y * 5, z * 5)) - 0.45);                  // along the arm
};
const PIECES = {
  shirt: o => {
    const hemY = o.tucked ? 1.03 : 0.83;
    const loose = drape(1.47, hemY - 0.03, (y, b, up) => { const r = hang(0.012 + ((o.legs || 0) + 0.005) * sstep(1.05, 0.96, y), 0.1)(y, b, up); if (o.tucked) { const t = sstep(1.2, 1.06, y); return r.map((v, i) => mix(v, b[i] + 0.009, t)); } return r; });
    const cloth = (ax, y, z) => { const d = BODY(ax, y, z) - (0.011 + 0.004 * sstep(0.24, 0.6, ax)); return ax < 0.34 && y < 1.47 ? smin(d, loose(ax, y, z) + 0.16 * sstep(1.33, 1.46, y), 0.03) : d; };
    return {
      cloth,
      parts: [{
        box: [0.69, hemY - 0.03, 1.53, -0.22, 0.2], cell: 0.0065, hem: 0.014, tris: [7000, 2400, 480],
        f: cloth,
        cut: (ax, y, z) => Math.max(neckline(ax, y, z, 1.462, 0.085), ax - 0.652, hemY - y),
        folds: (x, y, z) => {
          const ax = Math.abs(x); let d = 0.0028 * noise3(x * 9, y * 9, z * 9) + sleeveFolds(x, y, z, 1);
          d += (o.tucked ? 0.007 * bump(y - 1.15, 0.035) : 0.008 * sstep(1.2, 0.9, y)) * sstep(0.3, 0.2, ax) * (falling(x, y, z, 9, 3) - 0.45);
          if (o.tucked) d *= sstep(1.095, 1.125, y);   // (smooth where the skirt's band lies on it)   // the loose lower part (bloused where it is tucked in)
          d += 0.003 * sstep(0.56, 0.64, ax) * (fold(150 * ax + 2 * noise3(x * 9, y * 9, z * 9)) - 0.4);                                        // gathered at the cuff
          return d;
        },
        trim: 0.012, part: () => [MAIN, LINEN],
      }],
      hides: (ax, y, z) => y > hemY + 0.035 && y < 1.44 - 0.2 * Math.max(0, 0.1 - ax) && ax < 0.615 && !(ax < 0.05 && z > 0 && y > 1.35),
    };
  },
  tunic: o => {
    const hemY = 0.66, beltY = 1.068;
    const loose = drape(1.47, hemY - 0.03, (y, b, up) => {
      if (y > beltY) { const r = hang(0.016, 0.1)(y, b, up), t = bump(y - beltY, 0.035); return r.map((v, i) => mix(v, b[i] + 0.008, t)); }
      return b.map((v, i) => Math.max(v + 0.016 + (o.legs || 0), up[i] + (y > beltY - 0.05 ? 0.5 : 0.13) * HULL_DY));                                           // the skirt: out from the belt, then falling ever wider
    });
    const cloth = (ax, y, z) => { const d = BODY(ax, y, z) - (0.012 + 0.006 * sstep(0.3, 0.6, ax)); return ax < 0.36 && y < 1.47 ? smin(d, loose(ax, y, z) + 0.16 * sstep(1.33, 1.46, y), 0.03) : d; };
    return {
      cloth,
      parts: [{
        box: [0.69, hemY - 0.03, 1.53, -0.26, 0.24], cell: 0.0065, hem: 0.014, tris: [9000, 3000, 600], skirt: 0.86,
        f: cloth,
        cut: (ax, y, z) => Math.max(neckline(ax, y, z, 1.468, 0.055), ax - 0.6, hemY - y),
        folds: (x, y, z) => {
          const ax = Math.abs(x); let d = 0.003 * noise3(x * 8, y * 8, z * 8) + sleeveFolds(x, y, z, 1);
          d += 0.016 * sstep(beltY - 0.01, 0.82, y) * (falling(x, y, z, 10, 1) - 0.42);                                                           // the skirt of the tunic
          d += sstep(0.3, 0.2, ax) * 0.008 * bump(y - beltY - 0.055, 0.04) * (0.5 + 0.5 * falling(x, y, z, 15, 5));                               // bloused over the belt
          return d;
        },
        trim: 0.026, part: () => [MAIN, WOOL],
      }, {   // the belt
        box: [0.22, beltY - 0.04, beltY + 0.04, -0.17, 0.17], cell: 0.0045, tris: [700, 260, 80],
        f: (ax, y, z) => smax(cloth(ax, y, z) - 0.0056, Math.abs(y - beltY) - 0.019, 0.004),
        part: () => [BELT, LEATHER],
      }, {   // its buckle
        box: [0.03, beltY - 0.04, beltY + 0.04, 0.05, 0.17], cell: 0.003, whole: true, tris: [300, 120, 0],
        f: (ax, y, z) => { const d = cloth(0.02, y, z) - 0.0056; return smax(Math.max(Math.abs(Math.max(Math.abs(ax) - 0.0105, Math.abs(y - beltY) - 0.0165)) - 0.0034, -0.02), Math.abs(d - 0.003) - 0.0028, 0.002); },
        part: () => [BUCKLE, METAL],
      }],
      hides: (ax, y, z) => y > hemY + 0.04 && y < 1.445 - 0.2 * Math.max(0, 0.1 - ax) && ax < 0.56 && !(ax < 0.04 && z > 0 && y > 1.38),
    };
  },
  robe: o => {
    const hemY = 0.075, beltY = 1.075;
    const loose = drape(1.47, hemY - 0.03, (y, b, up) => {
      if (y > beltY) { const r = hang(0.02, 0.08)(y, b, up), t = 0.75 * bump(y - beltY, 0.04); return r.map((v, i) => mix(v, b[i] + 0.012, t)); }
      return b.map((v, i) => Math.max(v + 0.02, up[i] + (y > beltY - 0.06 ? 0.4 : y > 0.8 ? 0.11 : 0.085) * HULL_DY));
    });
    const cloth = (ax, y, z) => {
      let d = BODY(ax, y, z) - 0.014;
      if (y > 1.25 && ax > 0.15) d = smin(d, cap(ax, y, z, 0.2, 1.418, -0.02, 0.67, 1.405, -0.019, 0.058, 0.082), 0.03);   // the wide sleeve
      return ax < 0.4 && y < 1.47 ? smin(d, loose(ax, y, z) + 0.16 * sstep(1.33, 1.46, y), 0.035) : y < 1.2 ? 1 : d;
    };
    return {
      cloth,
      parts: [{
        box: [0.7, hemY - 0.03, 1.53, -0.34, 0.32], cell: 0.008, hem: 0.014, tris: [12000, 4000, 800], skirt: 0.86,
        f: cloth,
        cut: (ax, y, z) => Math.max(neckline(ax, y, z, 1.472, 0.04), ax - 0.655, hemY - y),
        folds: (x, y, z) => {
          const ax = Math.abs(x); let d = 0.003 * noise3(x * 7, y * 7, z * 7) + sleeveFolds(x, y, z, 1.6) + 0.006 * sstep(0.3, 0.6, ax) * (fold(8 * Math.atan2(y - 1.41, z + 0.02) + 9 * ax + 2 * noise3(x * 4, y * 4, z * 4)) - 0.45);
          d += 0.02 * sstep(beltY - 0.01, 0.75, y) * (falling(x, y * 0.6, z, 11, 2) - 0.42);
          d += sstep(0.3, 0.2, ax) * 0.008 * bump(y - beltY - 0.06, 0.045) * (0.5 + 0.5 * falling(x, y, z, 14, 6));
          return d;
        },
        trim: 0.02, part: () => [MAIN, WOOL],
      }, {   // the cord round the waist
        box: [0.24, beltY - 0.03, beltY + 0.03, -0.19, 0.19], cell: 0.004, tris: [900, 300, 80],
        f: (ax, y, z) => Math.hypot(cloth(ax, y, z) - 0.004, y - beltY) - 0.0075,
        part: () => [CORD, ROPE],
      }],
      hides: (ax, y, z) => y > hemY + 0.07 && y < 1.45 - 0.2 * Math.max(0, 0.1 - ax) && ax < 0.61 && !(ax < 0.035 && z > 0 && y > 1.4),
    };
  },
  skirt: o => {
    const hemY = 0.15, top = 1.095;
    const loose = drape(top + 0.02, hemY - 0.03, (y, b, up) => !up || y > top - 0.04 ? b.map(v => v + 0.021) : b.map((v, i) => Math.max(v + 0.016, up[i] + (y > 0.86 ? 0.2 : 0.12) * HULL_DY)));
    return {
      parts: [{
        box: [0.42, hemY - 0.03, top + 0.03, -0.36, 0.34], cell: 0.008, hem: 0.014, tris: [8000, 2600, 520], skirt: 0.86,
        f: (ax, y, z) => loose(ax, y, z),
        cut: (ax, y, z) => Math.max(y - top, hemY - y),
        folds: (x, y, z) => 0.003 * noise3(x * 7, y * 7, z * 7) + 0.024 * sstep(top - 0.03, 0.72, y) * (falling(x, y * 0.5, z, 13, 4) - 0.42) + 0.004 * bump(y - top + 0.02, 0.016),
        trim: 0.03, part: () => [MAIN, WOOL],
      }],
      hides: (ax, y, z) => y < top - 0.04 && y > hemY + 0.08 && ax < 0.3,
    };
  },
  hood: o => {
    const head = (ax, y, z) => ell(ax, y, z, 0, HY + 0.012, HZ - 0.028, 0.108, 0.132, 0.137);
    const under = o.torso ? PIECES[o.torso](o).cloth : null;
    const f = (ax, y, z) => {
      let d = smin(smin(BODY(ax, y, z) - (0.012 + 0.012 * sstep(1.5, 1.42, y)), head(ax, y, z), 0.035), ell(ax, y, z, 0, HY + 0.07, HZ - 0.15, 0.05, 0.05, 0.07), 0.07);
      if (under && y < 1.5) d = smin(d, under(ax, y, z) - 0.011, 0.02);
      return d;
    };
    return {
      parts: [{
        box: [0.29, 1.3, 1.87, -0.3, 0.22], cell: 0.0065, hem: 0.014, tris: [5000, 1700, 360],
        f,
        cut: (ax, y, z) => Math.max(Math.min((1 - Math.hypot(ax / 0.082, (y - (HY - 0.05)) / 0.122)) * 0.08, z - (HZ + 0.012)), (1.33 + 2.6 * ax * ax + 0.03 * sstep(0.02, -0.08, z)) - y, Math.hypot(ax, z + 0.02) - 0.27),
        folds: (x, y, z) => 0.0028 * noise3(x * 9, y * 9, z * 9) + 0.007 * bump(y - 1.49, 0.045) * (fold(9 * round(x, z) + 2 * noise3(x * 6, y * 3, z * 6)) - 0.4) + 0.004 * sstep(1.46, 1.38, y) * (falling(x, y, z, 12, 7) - 0.1),
        trim: 0.018, part: () => [MAIN, WOOL],
      }],
      hides: (ax, y, z) => (y > 1.385 && y < 1.5 && Math.hypot(ax, z + 0.02) < 0.19) || (y >= 1.5 && (z < HZ - 0.012 || y > HY + 0.105 || (ax > 0.075 && z < HZ + 0.005))),
    };
  },
  gloves: o => ({
    parts: [{   // the cuff; the hand itself is the body's, dyed (model.js)
      box: [0.7, 1.34, 1.5, -0.1, 0.07], cell: 0.004, hem: 0.014, x0: 0.585, tris: [900, 320, 80],
      f: (ax, y, z) => BODY(ax, y, z) - (0.0045 + 0.012 * sstep(0.672, 0.6, ax)),
      cut: (ax, y, z) => Math.max(0.602 - ax, ax - 0.684),
      folds: (x, y, z) => 0.0012 * noise3(x * 30, y * 30, z * 30),
      trim: 0.01, part: () => [MAIN, LEATHER],
    }],
    hides: () => false, gloves: true,
  }),
  pants: o => legs(o, 0.011, LINEN, false),
  woolpants: o => legs(o, 0.019, WOOL, true),
  boots: o => shoe(0.36, true),
  shoes: o => shoe(0.118, false),
};

// trousers: off the skin by `off`, tied at the waist; in boots they end inside the shaft, else at the ankle; under a
// shirt or tunic they begin below its hem's reach (two cloths over one another would only cut through each other)
function legs(o, off, kind, wraps) {
  const hemY = o.boots ? 0.3 : 0.095, top = o.over ? 0.93 : 1.04;
  return {
    parts: [{
      box: [0.28, hemY - 0.03, top + 0.03, -0.22, 0.18], cell: 0.0065, hem: 0.014, tris: [6000, 2000, 400],
      f: (ax, y, z) => BODY(ax, y, z) - (off * (1 - 0.3 * sstep(0.85, 0.95, y)) + 0.004 * sstep(0.8, 0.5, y) - (wraps ? (off - 0.004) * sstep(0.44, 0.38, y) : 0) - (o.boots ? (off - 0.005) * sstep(0.44, 0.34, y) : 0)),
      cut: (ax, y, z) => Math.max(y - top, hemY - y),
      folds: (x, y, z) => {
        const ax = Math.abs(x); let d = 0.0022 * noise3(x * 9, y * 9, z * 9);
        d += (wraps ? 0.007 : 0.0045) * bump(y - 0.5, 0.1) * (fold(75 * y + 3 * noise3(x * 6, y * 2, z * 6) + 14 * ax) - 0.4) * (0.5 + 0.5 * sstep(0.03, -0.03, z));   // the knee
        d += 0.005 * bump(Math.hypot(ax - 0.04, y - 0.83), 0.13) * (fold(55 * (y + 0.9 * ax) + 2 * noise3(x * 6, y * 6, z * 6)) - 0.4);                                // from the crotch
        d += (wraps ? 0.006 : 0.003) * sstep(0.9, 0.6, y) * sstep(0.44, 0.56, y) * (fold(9 * Math.atan2(ax - 0.11, z) + 2.5 * noise3(x * 5, y * 2.5, z * 5)) - 0.45);   // down the thigh
        if (wraps) d += 0.0028 * sstep(0.4, 0.37, y) * (fold(210 * y + 6 * Math.atan2(ax - 0.11, z)) - 0.5) + 0.008 * bump(y - 0.425, 0.03);                            // leg wraps, the cloth bagging over them
        else d += 0.005 * sstep(hemY + 0.2, hemY + 0.04, y) * (fold(95 * y + 3 * noise3(x * 7, y * 3, z * 7)) - 0.4);                                                  // bunched above the foot
        if (!o.over) d += 0.003 * bump(y - top + 0.02, 0.02);                                                                                                           // the waist cord's channel
        return d;
      },
      part: (ax, y, z, c) => [wraps && y < 0.395 ? TRIM : MAIN, kind],
    }],
    hides: (ax, y, z) => y < top - 0.035 && y > hemY + 0.035 && ax < 0.3,
  };
}

// a turnshoe or a boot: the foot's own shape with the toes under one cap, a sole with a welt and a heel, a shaft up to `top`
function shoe(top, cuff) {
  const upper = (ax, y, z) => {
    let d = BODY(ax, y, z);
    if (y < 0.075) d = smin(d, ell(ax, y, z, 0.108, 0.022, 0.094, 0.037, 0.022, 0.06), 0.026);
    return d - (0.005 + (cuff ? 0.008 * sstep(0.13, 0.3, y) + 0.0045 * sstep(top - 0.062, top - 0.05, y) : 0.0025 * sstep(top - 0.02, top - 0.012, y)));
  };
  const f = (ax, y, z) => {
    let d = upper(ax, y, z);
    if (y < 0.035) { const heel = 0.006 * sstep(-0.012, -0.03, z); d = smin(d, Math.max(upper(ax, 0.028, z) - 0.0038, Math.abs(y - 0.003 - heel) - 0.0065 - heel), 0.0015); }
    return d;
  };
  return {
    parts: [{
      box: [0.2, -0.016, top + 0.02, -0.15, 0.19], cell: 0.004, hem: 0.014, x0: 0.02, tris: cuff ? [4200, 1300, 260] : [2600, 800, 170],
      f, cut: (ax, y, z) => y - top,
      folds: (x, y, z) => 0.003 * bump(y - 0.105, 0.04) * sstep(0.0, 0.05, z) * (fold(170 * y - 70 * z) - 0.4) + (cuff ? 0.004 * sstep(0.14, 0.22, y) * sstep(top - 0.05, top - 0.09, y) * (fold(85 * y + 3 * noise3(x * 9, y * 3, z * 9)) - 0.4) : 0)
        + 0.0016 * bump(Math.abs(x) - 0.11, 0.004) * sstep(-0.05, -0.085, z) * sstep(0.02, 0.05, y)                 // the seam up the back
        + 0.0014 * bump(z - 0.045 - 0.9 * Math.abs(Math.abs(x) - 0.108), 0.004) * sstep(0.1, 0.07, y) * sstep(0.015, 0.03, y),   // the seam of the toe cap
      trim: cuff ? 0.05 : 0.012, part: (ax, y, z) => [y < 0.0105 + 0.012 * sstep(-0.012, -0.03, z) ? SOLE : MAIN, LEATHER],
    }],
    hides: (ax, y, z) => y < top - 0.03 && ax < 0.3,
  };
}

// ---------------------------------------------------------------- building a piece
const EDGE = [0.03, 0.06, 0.16];   // the longest edge a stage may have (near, mid, far)
const bases = new Map(), made = new Map();
// a part's sheet at full detail: meshed, cut, made whole, thrown into folds
function base(name, o, i, p) {
  const key = name + '|' + i + '|' + JSON.stringify(o); if (bases.has(key)) return bases.get(key);
  const c = p.cell, [x1, y0, y1, z0, z1] = p.box;
  const X = p.whole ? uniform(-x1, x1, c) : stepped(p.x0 != null ? p.x0 : -c / 2, c, x1), Y = uniform(y0, y1, c), Z = uniform(z0, z1, c);
  let m = mesh((x, y, z) => p.f(Math.abs(x), y, z), X, Y, Z, { project: 1, skip: 0.6 });
  if (!p.whole && p.x0 == null) for (let v = 0; v < m.pos.length; v += 3) if (m.pos[v] < c * 0.3) m.pos[v] = 0;
  if (p.cut) { const cv = new Float32Array(m.pos.length / 3); for (let v = 0; v < cv.length; v++) cv[v] = p.cut(Math.abs(m.pos[v * 3]), m.pos[v * 3 + 1], m.pos[v * 3 + 2]); m = clip(m, cv); }
  if (!p.whole) m = mirror(m);
  const P = m.pos;
  if (p.folds) for (let v = 0; v < P.length; v += 3) { const d = p.folds(P[v], P[v + 1], P[v + 2]); P[v] += m.nrm[v] * d; P[v + 1] += m.nrm[v + 1] * d; P[v + 2] += m.nrm[v + 2] * d; }
  const r = { pos: P, idx: m.idx }; bases.set(key, r); return r;
}
/** one piece at one stage of detail: { pos, nrm, idx, part, kind, shade (Uint8), si, sw } in the rest pose */
export function piece(name, lod, o = {}) {
  const key = name + '|' + lod + '|' + JSON.stringify(o); if (made.has(key)) return made.get(key);
  const spec = PIECES[name](o), out = { pos: [], nrm: [], idx: [], part: [], kind: [], shade: [], skirt: [], cutd: [], trim: [] };
  spec.parts.forEach((p, i) => {
    const want = p.tris[lod]; if (!want) return;
    const b = base(name, o, i, p);
    let m = b.idx.length / 3 > want * 1.05 ? decimate({ pos: b.pos, idx: b.idx }, want, { maxEdge: () => EDGE[lod] }) : { pos: b.pos.slice(), idx: b.idx.slice() };
    m.nrm = normals(m.pos, m.idx);
    const nv0 = m.pos.length / 3; m.cut = new Float32Array(nv0);
    if (p.cut) for (let v = 0; v < nv0; v++) m.cut[v] = Math.min(0, p.cut(Math.abs(m.pos[v * 3]), m.pos[v * 3 + 1], m.pos[v * 3 + 2])); else m.cut.fill(-1);
    if (p.hem && p.cut && lod < 2) m = hem(m, 0.0035, p.hem);
    const nv = m.pos.length / 3, P = m.pos, N = m.nrm, at = out.pos.length / 3;
    for (let v = 0; v < nv; v++) {
      const inn = m.in && m.in[v], [pt, kd] = p.part(Math.abs(P[v * 3]), P[v * 3 + 1], P[v * 3 + 2], m.cut[v]);
      out.pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); out.nrm.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]); out.part.push(pt); out.kind.push(kd); out.skirt.push(p.skirt || 0); out.cutd.push(255 * clamp(-m.cut[v] / 0.064, 0, 1)); out.trim.push(255 * (p.trim || 0) / 0.064);
      // darker in the folds' valleys and on the inside
      const d = p.folds && !inn ? p.folds(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) : 0;
      out.shade.push(255 * clamp((inn ? 0.45 : 1) * (0.92 + 24 * Math.min(0, d)), 0.4, 1));
    }
    for (let k = 0; k < m.idx.length; k++) out.idx.push(m.idx[k] + at);
  });
  const n = out.pos.length / 3, r = { n, pos: Float32Array.from(out.pos), nrm: Float32Array.from(out.nrm), idx: Uint32Array.from(out.idx), part: Uint8Array.from(out.part), kind: Uint8Array.from(out.kind), shade: Uint8Array.from(out.shade), cutd: Uint8Array.from(out.cutd), trim: Uint8Array.from(out.trim), si: new Uint16Array(n * 4), sw: new Float32Array(n * 4), hides: spec.hides, gloves: !!spec.gloves };
  const A = { i: new Uint16Array(4), w: new Float32Array(4) }, B2 = { i: new Uint16Array(4), w: new Float32Array(4) };
  for (let v = 0; v < n; v++) {
    const x = r.pos[v * 3], y = r.pos[v * 3 + 1], z = r.pos[v * 3 + 2], sk = out.skirt[v];
    if (!sk || y > sk) { weightsAt(x, y, z, r.si, r.sw, v * 4); continue; }
    // (the cloth hangs away from the legs: its weights are those of the leg's own place at that height)
    const t = sstep(-0.13, 0.13, x), lx = Math.max(0.06, Math.min(Math.abs(x), 0.15)), lz = clamp(z, -0.06, 0.06);
    weightsAt(lx, y, lz, A.i, A.w, 0); weightsAt(-lx, y, lz, B2.i, B2.w, 0);
    const all = new Map(); for (let k = 0; k < 4; k++) { all.set(A.i[k], (all.get(A.i[k]) || 0) + A.w[k] * t); all.set(B2.i[k], (all.get(B2.i[k]) || 0) + B2.w[k] * (1 - t)); }
    const top = [...all].sort((p, q) => q[1] - p[1]).slice(0, 4), sum = top.reduce((a2, p) => a2 + p[1], 0) || 1;
    for (let k = 0; k < 4; k++) { r.si[v * 4 + k] = top[k] ? top[k][0] : 0; r.sw[v * 4 + k] = top[k] ? top[k][1] / sum : 0; }
  }
  made.set(key, r); return r;
}

/** what was built so far, to keep in the browser (model.js, cache.js), and taking it back */
export function wearStore() { const o = {}; for (const [k, r] of made) o[k] = { n: r.n, pos: r.pos, nrm: r.nrm, idx: r.idx, part: r.part, kind: r.kind, shade: r.shade, cutd: r.cutd, trim: r.trim, si: r.si, sw: r.sw, gloves: r.gloves }; return o; }
export function wearRestore(o) { for (const k in o) if (!made.has(k) && o[k] && o[k].pos) made.set(k, o[k]); }
const FIELDS = ['n', 'pos', 'nrm', 'idx', 'part', 'kind', 'shade', 'cutd', 'trim', 'si', 'sw', 'gloves'];
/** the pieces [name, options] of this look that are not built yet */
export function wearMissing(look) { const fit = outfit(look); return fit ? fit.list.filter(([k, o]) => ![0, 1, 2].every(l => made.has(k + '|' + l + '|' + JSON.stringify(o)))).map(([k, o]) => [k, o]) : []; }
/** build these pieces [name, options] in all three stages -> what wearRestore() takes (the worker's part) */
export function buildPieces(list) {
  const out = {};
  for (const [k, o] of list) { for (const l of [0, 1, 2]) { const r = piece(k, l, o), e = out[k + '|' + l + '|' + JSON.stringify(o)] = {}; for (const f of FIELDS) e[f] = r[f]; } bases.clear(); }
  return out;
}
/** build what this look wears and is not built yet, piece by piece, letting the page breathe in between; -> how many pieces were built */
export async function prepareWear(look) {
  const fit = outfit(look); if (!fit) return 0; let n = 0;
  for (const [k, o] of fit.list) {
    if ([0, 1, 2].every(l => made.has(k + '|' + l + '|' + JSON.stringify(o)))) continue;
    await new Promise(r => setTimeout(r, 0));
    for (const l of [0, 1, 2]) piece(k, l, o);
    bases.clear(); n++;
  }
  return n;
}

// ---------------------------------------------------------------- a whole outfit
const ORDER = ['pants', 'woolpants', 'skirt', 'shoes', 'boots', 'shirt', 'tunic', 'robe', 'gloves', 'hood'];
const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const rgb = hex => { const n = parseInt(String(hex).replace('#', ''), 16) || 0x808080; return [lin((n >> 16 & 255) / 255), lin((n >> 8 & 255) / 255), lin((n & 255) / 255)]; };
const C_LEATHER = rgb('#4a3020'), C_BUCKLE = rgb('#8a7446'), C_SOLE = rgb('#241812'), C_CORD = rgb('#b8a77c');

// what of the rest of the outfit a piece's shape depends on
const USES = { shirt: ['tucked', 'legs'], tunic: ['legs'], robe: [], skirt: [], hood: ['torso', 'tucked', 'legs'], gloves: [], pants: ['boots', 'over'], woolpants: ['boots', 'over'], boots: [], shoes: [] };
/** what a look wears, put in order: { key, list: [[name, options, dye]], hides(ax, y, z), noHair } or null */
export function outfit(look) {
  const w = look && look.wear; if (!w) return null;
  const names = ORDER.filter(k => w[k] && PIECES[k]); if (!names.length) return null;
  const o = { boots: !!w.boots, tucked: !!w.skirt, over: !!(w.shirt || w.tunic) && !w.skirt, legs: w.woolpants ? 0.019 : w.pants ? 0.011 : 0, torso: w.robe ? 'robe' : w.tunic ? 'tunic' : w.shirt ? 'shirt' : null };
  const list = names.map(k => [k, Object.fromEntries(USES[k].map(f => [f, o[f]])), rgb(w[k])]);   // (each piece with only what its shape depends on: built once for all who wear it so)
  const specs = list.map(([k, oo]) => PIECES[k](oo));
  return { key: names.join('+') + '|' + JSON.stringify(o), list, hides: (ax, y, z) => { for (const s of specs) if (s.hides(ax, y, z)) return true; return false; }, noHair: !!w.hood, gloves: w.gloves ? rgb(w.gloves) : null };
}

const morphs = new Map();   // piece key -> { key name -> Float32Array deltas }
function sliderDeltas(pkey, r, name) {
  let m = morphs.get(pkey); if (!m) morphs.set(pkey, m = {});
  if (m[name]) return m[name];
  const f = KEYS.find(k => k[0] === name)[1], D = new Float32Array(r.n * 3), P = {}, d = [0, 0, 0];
  for (let i = 0; i < r.n; i++) { d[0] = d[1] = d[2] = 0; const x = r.pos[i * 3], nx = r.nrm[i * 3]; f(point(P, Math.abs(x), r.pos[i * 3 + 1], r.pos[i * 3 + 2], x < 0 ? -nx : nx, r.nrm[i * 3 + 1], r.nrm[i * 3 + 2]), d); D[i * 3] = x < 0 ? -d[0] : d[0]; D[i * 3 + 1] = d[1]; D[i * 3 + 2] = d[2]; }
  return m[name] = D;
}

/** the outfit's geometry for one person at one stage: all pieces in one mesh, moved by the look's sliders, dyed */
export function wearGeometry(fit, lod, look) {
  const rs = fit.list.map(([k, o]) => piece(k, lod, o)), n = rs.reduce((s, r) => s + r.n, 0), ni = rs.reduce((s, r) => s + r.idx.length, 0);
  const pos = new Float32Array(n * 3), rest = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Uint8Array(n * 4), wa = new Uint8Array(n * 4), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), idx = new Uint32Array(ni);
  const w = keyWeights(look); let b = 0, bi = 0;
  rs.forEach((r, pi) => {
    const [k, o, dye] = fit.list[pi], pkey = k + '|' + lod + '|' + JSON.stringify(o);
    rest.set(r.pos, b * 3); pos.set(r.pos, b * 3); nrm.set(r.nrm, b * 3); si.set(r.si, b * 4); sw.set(r.sw, b * 4);
    for (const name in w) { const D = sliderDeltas(pkey, r, name), s = w[name]; for (let i = 0; i < r.n * 3; i++) pos[b * 3 + i] += D[i] * s; }
    for (let v = 0; v < r.n; v++) {
      const pt = r.part[v], sh = r.shade[v] / 255, c = pt === MAIN ? dye : pt === TRIM ? [dye[0] * 0.55, dye[1] * 0.52, dye[2] * 0.5] : pt === BELT ? C_LEATHER : pt === BUCKLE ? C_BUCKLE : pt === SOLE ? C_SOLE : C_CORD, q = (b + v) * 4;
      col[q] = Math.min(255, Math.sqrt(c[0] * sh) * 255); col[q + 1] = Math.min(255, Math.sqrt(c[1] * sh) * 255); col[q + 2] = Math.min(255, Math.sqrt(c[2] * sh) * 255); col[q + 3] = 255;
      wa[q] = r.kind[v] * 40; wa[q + 1] = r.shade[v]; wa[q + 2] = r.cutd[v]; wa[q + 3] = r.trim[v];
    }
    for (let i = 0; i < r.idx.length; i++) idx[bi + i] = r.idx[i] + b;
    b += r.n; bi += r.idx.length;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('rest', new THREE.BufferAttribute(rest, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); g.setAttribute('wearA', new THREE.BufferAttribute(wa, 4, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? idx : new Uint16Array(idx), 1));
  return g;
}

const hidden = new Map();
/** the body's triangles that are still drawn under this outfit (o: one stage of the body: pos, idx); kept per outfit */
export function shownIndex(fit, lod, o) {
  const key = fit.key + '|' + lod; if (hidden.has(key)) return hidden.get(key);
  const nv = o.pos.length / 3, hid = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) hid[v] = fit.hides(Math.abs(o.pos[v * 3]), o.pos[v * 3 + 1], o.pos[v * 3 + 2]) ? 1 : 0;
  const I = []; for (let t = 0; t < o.idx.length; t += 3) { const a = o.idx[t], b = o.idx[t + 1], c = o.idx[t + 2]; if (!(hid[a] && hid[b] && hid[c])) I.push(a, b, c); }
  const at = new THREE.BufferAttribute(nv > 65535 ? Uint32Array.from(I) : Uint16Array.from(I), 1);
  hidden.set(key, at); return at;
}

// ---------------------------------------------------------------- the cloth's material
/** one material for everything worn: the dye from the vertex, weave, wool, leather and metal from the shader */
export function wearMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });   // (both sides: one looks into a sleeve, under a hem, into a hood)
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 rest;\nattribute vec4 wearA;\nvarying vec3 vRest;\nvarying vec4 vWear;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest; vWear = wearA;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRest; varying vec4 vWear;
float wh13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float wnoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wh13(i), wh13(i + vec3(1, 0, 0)), f.x), mix(wh13(i + vec3(0, 1, 0)), wh13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wh13(i + vec3(0, 0, 1)), wh13(i + vec3(1, 0, 1)), f.x), mix(wh13(i + vec3(0, 1, 1)), wh13(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
// the cloth's relief at a place of the rest pose: threads over and under (linen), a rougher twill with fluff (wool), grain (leather)
float wearH(vec3 p, float kind, vec3 n) {
  vec3 a = abs(n); vec2 uv = a.x > a.y && a.x > a.z ? p.zy : a.y > a.z ? p.xz : p.xy;
  if (kind < 0.5) { vec2 q = uv * 1400.0; return 0.5 * sin(q.x) * sin(q.y) + 0.35 * sin(q.x * 0.5 + 1.3 * sin(q.y * 0.07)) + 0.5 * wnoise(p * 900.0); }
  if (kind < 1.5) { vec2 q = uv * 620.0; return 0.6 * sin(q.x + q.y) * sin(q.x - q.y * 0.5) + 1.1 * wnoise(p * 700.0) + 0.8 * wnoise(p * 260.0); }
  if (kind < 2.5) return 1.3 * wnoise(p * 420.0) + 0.9 * wnoise(p * 150.0) + 0.5 * wnoise(p * 1100.0);
  if (kind < 3.5) return 0.4 * wnoise(p * 500.0);
  vec2 q = uv * 500.0; return sin(q.x * 1.2 + q.y * 2.2) + 0.5 * wnoise(p * 600.0);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float wKind = floor(vWear.x * 255.0 / 40.0 + 0.5);
  diffuseColor.rgb *= diffuseColor.rgb;   // (the vertex carries the dye's square root: dark dyes keep their steps)
  { // the trim along the edges: a darker band with a woven pattern, a stitched seam above it
    float cd = vWear.z * 0.064, tw = vWear.w * 0.064;
    if (tw > 0.0005) {
      float band = 1.0 - smoothstep(tw - 0.0006, tw + 0.0006, cd);
      float pt = sin(vRest.x * 520.0) * sin(vRest.y * 520.0) * sin(vRest.z * 520.0);
      vec3 braid = mix(diffuseColor.rgb * 0.42, diffuseColor.rgb * 1.5 + 0.06, smoothstep(0.12, 0.3, abs(pt)) * step(tw * 0.22, cd) * step(cd, tw * 0.78) * step(0.009, tw) * step(wKind, 1.5));
      diffuseColor.rgb = mix(diffuseColor.rgb, braid, band);
      float st = (1.0 - smoothstep(0.0003, 0.0011, abs(cd - tw - 0.0035))) * step(0.45, fract(dot(vRest, vec3(210.0))));
      diffuseColor.rgb *= 1.0 - 0.4 * st;
    }
  }
  { float v = wnoise(vRest * 55.0) * 0.6 + wnoise(vRest * 190.0) * 0.4; diffuseColor.rgb *= (0.86 + 0.28 * v) * (gl_FrontFacing ? 1.0 : 0.5); }   // no dye takes evenly
`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = wKind < 0.5 ? 0.9 : wKind < 1.5 ? 0.96 : wKind < 2.5 ? 0.62 : wKind < 3.5 ? 0.42 : 0.9;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor = wKind > 2.5 && wKind < 3.5 ? 0.85 : 0.0;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 dpx = dFdx(vRest), dpy = dFdy(vRest); float foot = max(length(dpx), length(dpy));
    float amp = (wKind < 0.5 ? 0.00018 : wKind < 1.5 ? 0.0004 : wKind < 2.5 ? 0.00025 : 0.0001) * (1.0 - smoothstep(0.0006, 0.004, foot));
    if (amp > 0.0) {
      vec3 gn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
      float h0 = wearH(vRest, wKind, gn), hx = wearH(vRest + dpx, wKind, gn), hy = wearH(vRest + dpy, wKind, gn);
      vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
      vec3 grad = sign(det) * ((hx - h0) * r1 + (hy - h0) * r2) * amp;
      normal = normalize(abs(det) * normal - grad);
    }
  }`)
      .replace('#include <opaque_fragment>', `{ // cloth catches light at its edge: the fluff of the fibres
    float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
    outgoingLight += reflectedLight.directDiffuse * rim * (wKind < 1.5 ? 0.6 : 0.15);
  }
#include <opaque_fragment>`);
  };
  return m;
}
