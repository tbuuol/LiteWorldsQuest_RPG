// skin.js — what the surface is made of, per vertex: skin (its tone comes per person), linen, nail, eye; where the
// skin is redder, paler, shaded; where stubble and body hair grow, where freckles; and the eyes.
// (Everything fine — brows, lashes, lines, nails' edges — is in the atlas; here are the broad things.)
import { sstep, clamp, mix, fbm, noise3, cap, ell } from './sdf.js';
import { BI, toSculpt } from './rig.js';
import { HY, HZ, EYE, EYE_C, EYE_R, lidOpening, mouthLine, MOUTH_W, lipTop, lipBot, earOver, EAR_K } from './head.js';
import { WAIST_Y, HEM_Y, FINGERS, TOES, clothAt, BAND_BOT, bandTop } from './shape.js';

const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
export const rgb = hex => [lin((hex >> 16 & 255) / 255), lin((hex >> 8 & 255) / 255), lin((hex & 255) / 255)];
// the game's six skin tones (kit.json "tones")
export const TONES = [0xf2dccb, 0xecc9ae, 0xd6a480, 0xb47f56, 0x80563a, 0x4c3122].map(rgb);
const C_LINEN = rgb(0xb9a988), C_LINEN2 = rgb(0xa39270), C_THREAD = rgb(0x8a7a5c);

// per vertex, out: [0 kind (0 skin, 1 cloth, 2 nail, 3 eye), 1 red, 2 pale, 3 stubble, 4 shade, 5 rough, 6 weave, 7 grain,
//                   8 lines grow with age, 9..11 r, g, b (cloth, eye), 12 body hair, 13 freckles, 14 creases, 15 bone under thin skin]
export const CH = 17;
const q = [0, 0, 0, 0];
const g2 = (d, w) => Math.exp(-(d * d) / (w * w));
export function surfaceAt(x, y, z, nx, ny, nz, o) {
  const ax = Math.abs(x);
  let hollow = 0, kind = 0, red = 0, pale = 0, hair = 0, shade = 1, rough = 0.62, weave = 0, grain = 0.8, ageM = 1, body = 0, freck = 0.12, crease = 0, bone = 0;
  o[9] = o[10] = o[11] = 0;
  toSculpt(ax, y, z, q);
  const n1 = fbm(x * 40, y * 40, z * 40), n2 = fbm(x * 13 + 4.1, y * 13 + 1.7, z * 13 + 8.8);
  if (q[3] < 0.5 && clothAt(q[0], q[1], q[2])) {
    kind = 1; rough = 0.94; weave = 1; grain = 0; ageM = 0; freck = 0;
    const n = fbm(x * 18, y * 18, z * 18), c = [0, 0, 0];
    for (let i = 0; i < 3; i++) c[i] = mix(C_LINEN[i], C_LINEN2[i], clamp(0.5 + n * 0.9, 0, 1));
    const top = WAIST_Y - 0.012, st = Math.max(Math.exp(-(((q[1] - bandTop(q[0], q[2]) + 0.0085) / 0.0022) ** 2)), Math.exp(-(((q[1] - BAND_BOT - 0.0085) / 0.0022) ** 2)), Math.exp(-(((q[1] - top + 0.011) / 0.0022) ** 2)), Math.exp(-(((q[1] - HEM_Y - 0.016) / 0.0022) ** 2)));   // the seams of the hems
    for (let i = 0; i < 3; i++) o[9 + i] = mix(c[i], C_THREAD[i], st * 0.5) * (1 + 0.05 * noise3(x * 120, y * 120, z * 120));
  } else if (y > 1.5 && ax < 0.13) {
    const hy = y - HY, hz = z - HZ;
    // warmer cheeks, nose, ears, chin (the atlas adds the blotches)
    red += 0.16 * Math.exp(-((ax - 0.042) ** 2 + (hy + 0.058) ** 2) / 0.0007) * sstep(0.02, 0.06, hz);
    red += 0.1 * Math.exp(-(ax * ax + (hy + 0.054) ** 2) / 0.0003) * sstep(0.09, 0.105, hz);
    red += 0.2 * sstep(0.066, 0.076, ax) * sstep(0.03, 0.0, hz);
    red += 0.08 * Math.exp(-(ax * ax + (hy + 0.122) ** 2) / 0.0005) * sstep(0.06, 0.08, hz);
    red += 0.55 * Math.exp(-((ax - EYE_C[0] + 0.0128) ** 2 + (hy - EYE_C[1] + 0.0026) ** 2) / 0.000006) * sstep(0.055, 0.062, hz);   // the small flesh in the eye's inner corner
    // a little shine on forehead and nose
    rough -= 0.14 * Math.exp(-(ax * ax + (hy - 0.03) ** 2) / 0.0016) * sstep(0.03, 0.07, hz) + 0.16 * Math.exp(-(ax * ax / 0.00012 + (hy + 0.04) ** 2 / 0.0006)) * sstep(0.08, 0.1, hz);
    freck = 0.2 + 0.5 * Math.exp(-((ax - 0.03) ** 2 / 0.0012 + (hy + 0.05) ** 2 / 0.0006)) * sstep(0.03, 0.07, hz) + 0.2 * sstep(0.0, 0.04, hy);
    // where an old face falls in: round the eyes, under the cheekbones, the temples
    hollow = sstep(0.03, 0.06, hz) * (0.9 * Math.exp(-(((ax - 0.031) / 0.02) ** 2 + ((hy + 0.027) / 0.014) ** 2)) + 0.6 * Math.exp(-(((ax - 0.046) / 0.014) ** 2 + ((hy + 0.08) / 0.022) ** 2))) + 0.5 * Math.exp(-(((ax - 0.062) / 0.012) ** 2 + (hy / 0.02) ** 2 + ((hz - 0.045) / 0.02) ** 2));
    if (hz > 0.04 && hy < 0.02) {
      // lips
      const ml = mouthLine(ax), dy = hy - ml;
      const up = lipTop(ax), lo = lipBot(ax);
      const lipT = (dy > 0 ? sstep(up + 0.0009, up - 0.0012, dy) : sstep(lo + 0.0009, lo - 0.0014, -dy)) * sstep(0.066, 0.076, hz) * (ax < MOUTH_W + 0.001 ? 1 : 0);
      red = Math.max(red, lipT * 1.0); if (lipT > 0.3) { rough = 0.4; grain = 0.3; ageM = 1 - lipT; freck = 0; }
      shade *= 1 - 0.35 * sstep(0.0014, 0.0003, Math.abs(dy)) * sstep(MOUTH_W + 0.003, MOUTH_W - 0.003, ax) * sstep(0.066, 0.076, hz);
      // the lids keep their lines at any age
      const lo2 = lidOpening(ax, hy), near = sstep(0.02, 0.012, Math.hypot(ax - EYE_C[0], hy - EYE_C[1]));
      if (lo2 < 0.003 && near > 0) { ageM = Math.min(ageM, 1 - near * sstep(0.003, 0.001, lo2)); freck = 0; }
      // nostril
      shade *= 1 - 0.7 * sstep(0.0012, -0.0006, ell(ax, hy, hz, 0.006, -0.0652, 0.097, 0.0027, 0.0027, 0.005));
    }
    // hair cropped short: the scalp behind a hairline; a beard of some days
    // the hairline: over the forehead, back at the temples, down in front of the ear, round it, to the nape
    const tb = sstep(0.02, -0.035, hz);
    const thr = mix(0.05 - 0.55 * (0.07 - hz) + 0.012 * g2(ax - 0.04, 0.015) * sstep(0.03, 0.06, hz), -0.088 + 0.5 * Math.max(0, -0.03 - hz) * 0, tb);
    let scalp = sstep(thr - 0.004, thr + 0.006, hy + 0.01 * n2);
    if (ax > 0.055 && hz < 0.026 && hz > -0.06 && hy < 0.012 && hy > -0.085 && (ax > 0.066 || earOver(ax, y, z) < EAR_K + 0.003)) scalp = 0;                                   // not on the ear
    hair = Math.max(hair, 0.95 * scalp * (0.9 + 0.2 * n1));
    const sideburn = sstep(0.038, 0.032, hz) * sstep(0.014, 0.022, hz) * sstep(-0.062, -0.045, hy) * (hy < 0.04 ? 1 : 0) * sstep(0.05, 0.06, ax);
    hair = Math.max(hair, 0.3 * sideburn);
    const jawline = sstep(-0.058, -0.088, hy - 0.22 * (hz - 0.07)) * sstep(-0.035, 0.015, hz) * sstep(-0.165, -0.14, hy - 0.25 * hz);
    const lipzone = sstep(0.034, 0.018, ax) * sstep(-0.069, -0.076, hy) * sstep(-0.0905, -0.084, hy) * sstep(0.07, 0.085, hz) * (1 - 0.6 * g2(ax, 0.0035));
    const chin = sstep(-0.1, -0.108, hy) * sstep(0.03, 0.02, ax) * sstep(0.04, 0.07, hz);
    const beard = 0;   // (a woman: no beard)
    hair = Math.max(hair, 0.74 * beard * (0.85 + 0.3 * n2));
    crease = 0.15;
  } else if (ax > 0.67) {
    // hand: the palm paler, the knuckles redder and creased, the nails shine
    pale = sstep(0.2, -0.5, ny) * 0.7; crease = 0.45 * sstep(-0.2, 0.4, ny) + 0.25; freck = 0.3 * sstep(0, 0.5, ny); ageM = 0.55;
    body = 0.0;
    for (let i = 0; i < 5; i++) {
      const f = FINGERS[i], a = f.p[3], b = f.p[4], u = f.u;
      const t = (ax - a[0]) * u[0] + (y - a[1]) * u[1] + (z - a[2]) * u[2], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const ex = ax - a[0] - u[0] * t, ey = y - a[1] - u[1] * t, ez = z - a[2] - u[2] * t, r = Math.hypot(ex, ey, ez);
      if (r > 0.016 || t < -0.04 || t > L + 0.012) continue;
      const up = f.up, side = Math.abs(ex * f.sd[0] + ey * f.sd[1] + ez * f.sd[2]), top = ex * up[0] + ey * up[1] + ez * up[2];
      const w = f.r[4] * 0.74;
      const nail = sstep(f.nail.t0, f.nail.t0 + 0.002, t) * sstep(L + f.r[4] * 0.55, L + f.r[4] * 0.3, t) * sstep(w, w - 0.0016, side) * sstep(0.0, f.r[4] * 0.35, top);
      if (nail > 0.4) { kind = 2; rough = 0.3; grain = 0.05; crease = 0; freck = 0; }
      else if (top > 0) for (const j of [1, 2, 3]) { const tj = (f.p[j][0] - a[0]) * u[0] + (f.p[j][1] - a[1]) * u[1] + (f.p[j][2] - a[2]) * u[2]; const e = Math.exp(-(((t - tj - (j === 1 ? -0.012 : 0)) / 0.006) ** 2)) * sstep(0.0, 0.5, top / (r + 1e-6)); red += 0.34 * e; bone += (j === 1 ? 0.3 : 0.15) * Math.exp(-(((t - tj - (j === 1 ? -0.006 : 0)) / 0.0035) ** 2)) * sstep(0.3, 0.8, top / (r + 1e-6)); }
    }
  } else if (y < 0.13) {
    pale = sstep(0.012, 0.004, y) * 0.75; crease = 0.25; ageM = 0.5;
    red += 0.22 * sstep(0.03, 0.0, y) * sstep(-0.05, -0.09, z) + 0.16 * sstep(0.1, 0.13, z) * sstep(0.03, 0.01, y);
    red += 0.14 * (g2(Math.hypot(ax - 0.077, y - 0.08, z + 0.04), 0.016) + g2(Math.hypot(ax - 0.141, y - 0.07, z + 0.05), 0.016));     // ankle bones
    body = 0.3 * sstep(0.03, 0.06, y) * sstep(0.1, 0.02, z);
    for (const T of TOES) {
      const [tx, z0, z1, r0, r1] = T, zt = z1 + r1;
      const nail = sstep(zt - r1 * 2.3, zt - r1 * 2.0, z) * sstep(zt - r1 * 0.25, zt - r1 * 0.5, z) * sstep(r1 * 0.8, r1 * 0.62, Math.abs(ax - tx - (tx - 0.108) * 0.12)) * sstep(0.2, 0.6, ny);
      if (nail > 0.4) { kind = 2; rough = 0.36; grain = 0.05; crease = 0; }
    }
  } else if (q[3] > 0.5) {
    // arm (its own straight coordinates = rest)
    const el = Math.exp(-(((ax - 0.428) / 0.022) ** 2)) * sstep(-0.025, -0.05, z);
    red += 0.26 * el; rough += 0.12 * el; crease = 0.75 * el + 0.3 * g2(ax - 0.68, 0.015); bone = 0.2 * el;
    const outer = sstep(-0.5, 0.3, ny - 0.5 * nz);                                               // the outer side of the forearm, the back of the upper arm less
    body = (0.62 * sstep(0.44, 0.5, ax) * sstep(0.7, 0.66, ax) * (0.45 + 0.55 * outer) + 0.16 * sstep(0.44, 0.3, ax) * outer) * (0.75 + 0.5 * n2);
    body = Math.max(body, 0.85 * g2(ax - 0.215, 0.03) * sstep(-0.55, -0.9, ny) * g2(z + 0.02, 0.03));   // under the arm
    freck = 0.3 + 0.35 * sstep(0, 0.6, ny); pale = 0.2 * sstep(-0.3, -0.9, ny) * sstep(0.42, 0.5, ax);
    red += 0.1 * sstep(0.2, 0.9, ny) * sstep(0.45, 0.6, ax);                                     // sun on the forearms
  } else {
    // trunk and legs (q: the sculpt pose)
    const qx = q[0], qy = q[1], qz = q[2];
    if (y > 0.46 && y < 0.56 && z > 0.02) { const e = Math.exp(-(((y - 0.508) / 0.03) ** 2)); red += 0.22 * e; rough += 0.1 * e; crease = 0.7 * e; bone = 0.25 * e * g2(ax - 0.11, 0.025); }
    if (y < 0.46 && z > 0.0) bone += 0.22 * g2(ax - 0.106, 0.012) * sstep(0.15, 0.25, y) * sstep(0.46, 0.4, y) * sstep(0.0, 0.03, z);   // shin
    if (y < 0.2) red += 0.1 * sstep(0.2, 0.13, y);
    if (qy > 1.4 && qz > 0.02) bone += 0.3 * g2(cap(qx, qy, qz, 0.022, 1.437, 0.056, 0.165, 1.452, 0.0, 0.0085, 0.0085), 0.006);     // collar bone
    if (y > 1.38 && y < 1.5) red += 0.12 * sstep(1.38, 1.46, y) * sstep(0.2, 0.12, ax);                                                // neck and shoulders have seen the sun
    if (ax < 0.02 && y > 1.02 && y < 1.07 && z > 0.05) shade *= 1 - 0.4 * Math.exp(-(ax * ax + (y - 1.046) ** 2) / 0.00003);
    if (qz > 0 && qy > 0.98) {
      // hair: on the chest, thicker to the middle; a line down the belly, wider round the navel
      const chest = Math.max(g2(Math.hypot((qx - 0.06) / 0.075, (qy - 1.315) / 0.085), 0.9), 0.9 * g2(qx / 0.03, 1) * sstep(1.17, 1.24, qy) * sstep(1.44, 1.38, qy));
      const belly = g2(qx / (0.016 + 0.03 * g2(qy - 1.04, 0.05)), 1) * sstep(1.25, 1.18, qy);
      body = Math.max(0.78 * chest, 0.7 * belly) * (0.7 + 0.6 * n2) * sstep(0.0, 0.05, qz);
    } else if (y < 0.66 && y > 0.1) {
      body = (0.5 + 0.2 * sstep(0.5, 0.4, y)) * (0.7 + 0.6 * n2) * (y > 0.46 && y < 0.56 && z > 0.02 ? 0.35 : 1);
    } else if (qz < 0 && qy > 1.0) body = 0.1 * (0.5 + n2) * sstep(1.2, 1.4, qy);
    body = Math.max(body, 0.3 * sstep(0.72, 0.6, y) * sstep(0.1, 0.2, y) * (0.7 + 0.6 * n2));
    freck = 0.14 + 0.5 * sstep(1.36, 1.45, y) + 0.2 * sstep(1.2, 1.4, y) * sstep(0.0, -0.05, z);
    crease = Math.max(crease, 0.08);
  }
  shade *= 1 + 0.03 * n1;
  o[0] = kind; o[1] = clamp(red, 0, 1); o[2] = pale; o[3] = clamp(hair, 0, 1); o[4] = shade; o[5] = clamp(rough, 0, 1); o[6] = weave; o[7] = grain; o[8] = clamp(ageM, 0, 1);
  o[16] = clamp(hollow, 0, 1); o[12] = clamp(body * 0.12, 0, 1); o[13] = clamp(freck, 0, 1); o[14] = clamp(crease, 0, 1); o[15] = clamp(bone, 0, 1);
}

// the colour of one vertex for one person: ch = the vertex's channels at offset c; tone: linear rgb; age 0..1
const C_HAIR = rgb(0x3a2a19), C_GREY = rgb(0x9a958e);
export function personColour(ch, c, tone, age, hairCol, out, o, iris = null) {
  const kind = ch[c], shade = ch[c + 4];
  if (kind === 3 && iris) {   // the eye in a colour of the person's own: the iris, its lighter ring round the pupil, its dark rim (eyeGeo's colours 1, 5, 2)
    const r0 = ch[c + 9], k = Math.abs(r0 - 0.16) < 1e-3 ? 0 : Math.abs(r0 - 0.24) < 1e-3 ? 1 : Math.abs(r0 - 0.03) < 1e-3 ? 2 : -1;
    if (k >= 0) { const q = iris[k]; out[o] = q[0] * shade * 255; out[o + 1] = q[1] * shade * 255; out[o + 2] = q[2] * shade * 255; out[o + 3] = ch[c + 5] * 255; return; }
  }
  if (kind === 1 || kind === 3) { out[o] = ch[c + 9] * shade * 255; out[o + 1] = ch[c + 10] * shade * 255; out[o + 2] = ch[c + 11] * shade * 255; out[o + 3] = ch[c + 5] * 255; return; }
  let r = tone[0], g = tone[1], b = tone[2];
  const red = ch[c + 1], pale = ch[c + 2], bone = ch[c + 15];
  if (kind === 2) {   // nail: horn over the pink of the nail bed (the atlas draws its parts)
    out[o] = (r * 0.5 + 0.36) * shade * 255; out[o + 1] = (g * 0.5 + 0.24) * shade * 255; out[o + 2] = (b * 0.5 + 0.2) * shade * 255; out[o + 3] = ch[c + 5] * 255; return;
  }
  // paler: palms, soles (much paler than the rest on dark skin)
  if (pale > 0) { const pr = r * 0.55 + 0.33, pg = g * 0.5 + 0.2, pb = b * 0.45 + 0.15; r += (pr - r) * pale; g += (pg - g) * pale; b += (pb - b) * pale; }
  // lighter and yellower where bone lies under thin skin
  if (bone > 0) { r += (r * 1.1 + 0.03 - r) * bone; g += (g * 1.12 + 0.025 - g) * bone; b += (b * 1.06 + 0.01 - b) * bone; }
  // redder: blood under thin skin
  if (red > 0) { const k = red * (1 - 0.3 * age); r *= 1 - 0.09 * k; g *= 1 - 0.43 * k; b *= 1 - 0.38 * k; }
  const sh = shade * (1 - ch[c + 16] * (0.06 + 0.24 * age));
  out[o] = r * sh * 255; out[o + 1] = g * sh * (1 - 0.04 * ch[c + 16] * age) * 255; out[o + 2] = b * sh * 255; out[o + 3] = ch[c + 5] * 255;
}
export const HAIRS = { brown: 0x4a3420, dark: 0x21170f, black: 0x120e0c, blond: 0xa97f45, red: 0x7d3a1a, grey: 0x9a958e };
export const hairColour = (age, name) => { const c = HAIRS[name] ? rgb(HAIRS[name]) : /^#[0-9a-f]{6}$/i.test(name || '') ? rgb(parseInt(name.slice(1), 16)) : C_HAIR, t = clamp((age - 0.4) / 0.6, 0, 1) * 0.85; return [mix(c[0], C_GREY[0], t), mix(c[1], C_GREY[1], t), mix(c[2], C_GREY[2], t)]; };

/** an eye colour ('#rrggbb') as the iris's three colours (linear): the iris, the ring round the pupil, the rim; none: the eyes as they are built (brown) */
export function irisOf(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return null;
  const c = rgb(parseInt(hex.slice(1), 16)), l = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2];
  const base = c.map(v => (v + (l - v) * 0.12) * 1.3 + 0.004);          // (an iris is a little greyer than its name's colour)
  return [base, base.map((v, i) => Math.min(1, v * 1.45 + [0.03, 0.022, 0.008][i])), base.map(v => v * 0.2)];
}

// the eyeball: a cap of a sphere, the iris and pupil in its colours (the atlas draws the iris's fibres and the veins).
// Appends to out {pos, nrm, ch, idx, n}
export function eyeGeo(out, segs, sgn) {
  const [ex, ey, ez] = EYE, r = EYE_R, cx = ex * sgn;
  const rings = [[0, 0], [0.19, 0], [0.19, 1], [0.34, 5], [0.46, 1], [0.5, 2], [0.5, 3], [0.8, 3], [1.15, 4], [1.5, 4]];   // polar angle, colour id
  const cols = [[0.004, 0.004, 0.004, 0.06], [0.16, 0.085, 0.032, 0.08], [0.03, 0.018, 0.01, 0.08], [0.56, 0.52, 0.47, 0.12], [0.42, 0.28, 0.24, 0.2], [0.24, 0.14, 0.055, 0.08]];
  const base = out.n;
  const push = (th, ph, c) => {
    const s = Math.sin(th), nx = s * Math.cos(ph), ny = s * Math.sin(ph), nz = Math.cos(th);
    out.pos.push(cx + nx * r, ey + ny * r, ez + nz * r); out.nrm.push(nx, ny, nz);
    out.ch.push(3, 0, 0, 0, 1, cols[c][3], 0, 0, 0, cols[c][0], cols[c][1], cols[c][2], 0, 0, 0, 0, 0); out.n++;
  };
  push(0, 0, 0);
  for (let i = 1; i < rings.length; i++) for (let s = 0; s < segs; s++) push(rings[i][0], s / segs * Math.PI * 2, rings[i][1]);
  for (let s = 0; s < segs; s++) out.idx.push(base, base + 1 + s, base + 1 + (s + 1) % segs);
  for (let i = 1; i < rings.length - 1; i++) {
    if (rings[i][0] === rings[i + 1][0]) continue;
    const a = base + 1 + (i - 1) * segs, b = a + segs;
    for (let s = 0; s < segs; s++) { const s1 = (s + 1) % segs; out.idx.push(a + s, b + s, b + s1, a + s, b + s1, a + s1); }
  }
}
