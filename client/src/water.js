// Water: the sea, the lakes and the rivers at sea level. A wave is moving water, not a pattern on a plate:
//
//   the surface   a net around the eye (fine near, coarse far) that really rises and falls; each bit of water runs
//                 in a circle (forward on the crest, back in the trough), so crests are sharp and troughs flat
//   the swell     waves from far out at sea, there without any wind. They come in from the open sea and feel the
//                 ground: where it gets shallow they slow down, crowd together, turn towards the shore and rise,
//                 and no wave stands higher than the water under it carries. How long the swell takes to every spot
//                 (around headlands, into bays) is worked out once from the baked depths (the field below); behind
//                 land it does not arrive: lakes, rivers and sheltered coves lie still
//   wind waves    made by the one wind (wind.js): they run with it, grow with the open water behind them and with
//                 the gust passing over; between gusts and in the lee the water is smooth as glass
//   the surf      where a wave would stand higher than its water carries it breaks: foam on the crest and its
//                 front, a carpet of foam behind it that fades; white caps on the wind's waves in a strong gust
//   the shore     a beach throws no wave back: the wave runs out, a thin sheet rushes up the sand and drains slowly
//
// Foam is drawn as bubbles (a web of ridges round open cells, matte, thinning from its rims).
// Colour by depth (read from the baked ground), foam on the shore, the sky mirrored by angle (Fresnel), the sun's or
// a moon's glitter and the stars; what a mountain hides from the water is not mirrored. On the levels that have the
// mirror (mirror.js, setMirror) the water shows the mirror's picture of the world instead.

import * as THREE from 'three';
import { wind } from './wind.js';

const G = 9.81;
// the swell: three trains of one sea. Length (m) and height (m, crest over still water) far out; they share one
// travel-time field, made for the middle one
const SWELL = [{ len: 19, amp: 0.20, turn: 0.10 }, { len: 13, amp: 0.13, turn: 0 }, { len: 8.5, amp: 0.07, turn: -0.14 }];
const SWELL_DIR = [0.9439, 0.3304];            // where it runs to (x, z): in from the west-north-west
// the wind's waves: length, how far off the wind's direction they run (rad), how much open water they need (power)
const WINDSEA = [{ len: 4.4, turn: -0.08, need: 2.0 }, { len: 2.4, turn: 0.14, need: 1.3 }, { len: 1.3, turn: -0.27, need: 0.8 }, { len: 0.7, turn: 0.38, need: 0.5 }];
const STEEP = 0.016;                           // a wind wave's height by its length, in a full gust
const FETCH = 300;                             // metres of open water until the wind's waves are fully grown
const CELL = 4;                                // metres per cell of the field
const k0 = Math.PI * 2 / SWELL[1].len, w0 = Math.sqrt(G * k0), C0 = w0 / k0;   // the middle train in deep water

// The field: per cell of 4 m  r: when the swell arrives (s)  g: how much of it arrives (0..1)  b: how grown the
// wind's waves are (0..1)  a: how far from the water a spot of land is (m). Land near the water carries its wet
// neighbour's values, so the shore reads cleanly.
function makeField(ground) {
  const [x0, z0, x1, z1] = ground.meta.extent, sea = ground.meta.sea;
  const nx = Math.round((x1 - x0) / CELL) + 1, nz = Math.round((z1 - z0) / CELL) + 1, n = nx * nz;
  const depth = new Float32Array(n), slow = new Float32Array(n);   // slow: seconds the swell needs for one cell
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const h = sea - ground.height(x0 + i * CELL, z0 + j * CELL);
    depth[j * nx + i] = h;
    slow[j * nx + i] = h > 0.02 ? CELL / Math.max(0.9, C0 * Math.sqrt(Math.tanh(k0 * h))) : 0;
  }
  // when it arrives: the shortest time from the open sea (fast sweeping over the eikonal equation)
  const T = new Float64Array(n).fill(1e9);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if ((i && j && i < nx - 1 && j < nz - 1) || !slow[j * nx + i]) continue;
    T[j * nx + i] = (i * CELL * SWELL_DIR[0] + j * CELL * SWELL_DIR[1]) / C0;       // the map's rim: the open sea's plain wave
  }
  for (let round = 0; round < 10; round++) {
    let moved = 0;
    for (let s = 0; s < 4; s++) {
      const di = s & 1 ? -1 : 1, dj = s & 2 ? -1 : 1;
      for (let jj = 0; jj < nz; jj++) { const j = dj > 0 ? jj : nz - 1 - jj;
        for (let ii = 0; ii < nx; ii++) { const i = di > 0 ? ii : nx - 1 - ii, o = j * nx + i, f = slow[o];
          if (!f) continue;
          const a = Math.min(i ? T[o - 1] : 1e9, i < nx - 1 ? T[o + 1] : 1e9), b = Math.min(j ? T[o - nx] : 1e9, j < nz - 1 ? T[o + nx] : 1e9);
          const lo = Math.min(a, b), d = Math.abs(a - b);
          const t = d >= f ? lo + f : (a + b + Math.sqrt(2 * f * f - d * d)) / 2;
          if (t < T[o] - 1e-4) { moved = Math.max(moved, Math.min(T[o] - t, 1e3)); T[o] = t; }
        } }
    }
    if (moved < 0.02) break;
  }
  // what runs with a direction and is stopped by land: carried from cell to cell down that direction, spreading a
  // little sideways (so it creeps round a headland, and dies along a shore it runs beside)
  const carry = (dir, grow) => {
    const out = new Float32Array(n), alongX = Math.abs(dir[0]) >= Math.abs(dir[1]);
    const na = alongX ? nx : nz, nb = alongX ? nz : nx, da = alongX ? dir[0] : dir[1], db = alongX ? dir[1] : dir[0];
    const lean = db / Math.abs(da), add = grow ? CELL * Math.hypot(1, lean) / FETCH : 0;
    const at = (a, b) => alongX ? b * nx + a : a * nx + b;
    const up = (a, b) => { b = Math.max(0, Math.min(nb - 1, b)); const b0 = Math.floor(b), t = b - b0; return out[at(a, b0)] * (1 - t) + out[at(a, Math.min(nb - 1, b0 + 1))] * t; };
    for (let s = 0; s < na; s++) {
      const a = da > 0 ? s : na - 1 - s, prev = da > 0 ? a - 1 : a + 1;
      for (let b = 0; b < nb; b++) {
        const o = at(a, b);
        if (!slow[o]) continue;
        if (!s) { out[o] = 1; continue; }                                             // the rim: open sea behind it
        const u = 0.7 * up(prev, b - lean) + 0.15 * up(prev, b - lean - 1) + 0.15 * up(prev, b - lean + 1);
        out[o] = Math.min(1, u + add);
      }
    }
    return out;
  };
  const data = new Float32Array(n * 4);
  const fill = (E, F) => {
    for (let o = 0; o < n; o++) { data[o * 4] = slow[o] && T[o] < 1e8 ? T[o] : -1e9; data[o * 4 + 1] = E[o]; data[o * 4 + 2] = F[o]; data[o * 4 + 3] = slow[o] ? 0 : 99; }
    for (let pass = 0; pass < 6; pass++) {      // land takes its wet neighbour's values (as far as a wave runs up)
      const got = [];
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const o = j * nx + i; if (data[o * 4] > -1e8) continue;
        let best = -1;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          const p = i + a, q = j + b; if (p < 0 || q < 0 || p >= nx || q >= nz) continue;
          const m = q * nx + p; if (data[m * 4] > -1e8 && (best < 0 || data[m * 4] < data[best * 4])) best = m;
        }
        if (best >= 0) got.push(o, best);
      }
      for (let g = 0; g < got.length; g += 2) { for (let c = 0; c < 3; c++) data[got[g] * 4 + c] = data[got[g + 1] * 4 + c]; data[got[g] * 4 + 3] = (pass + 1) * CELL; }
    }
    for (let o = 0; o < n; o++) if (data[o * 4] < -1e8) data[o * 4] = 0;
  };
  const E = carry(SWELL_DIR, false);
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.FloatType);
  const rewind = dir => { fill(E, carry(dir, true)); tex.needsUpdate = true; };
  return { tex, nx, nz, rewind, data };
}

// the net: rings around the eye, half a metre apart near, wider and wider out to the horizon
function net() {
  const radii = [0]; for (let r = 0.5; r <= 48; r += 0.5) radii.push(r);
  for (let r = 48 * 1.1; r < 7600; r *= 1.1) radii.push(r);
  const SEG = 192, pos = new Float32Array(((radii.length - 1) * SEG + 1) * 3), idx = [];
  for (let k = 1; k < radii.length; k++) for (let s = 0; s < SEG; s++) {
    const o = (1 + (k - 1) * SEG + s) * 3, a = s / SEG * Math.PI * 2;
    pos[o] = Math.cos(a) * radii[k]; pos[o + 2] = Math.sin(a) * radii[k];
  }
  const v = (k, s) => 1 + (k - 1) * SEG + (s % SEG);
  for (let s = 0; s < SEG; s++) idx.push(0, v(1, s + 1), v(1, s));
  for (let k = 1; k < radii.length - 1; k++) for (let s = 0; s < SEG; s++) idx.push(v(k, s), v(k, s + 1), v(k + 1, s), v(k, s + 1), v(k + 1, s + 1), v(k + 1, s));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}

const fl = v => { const s = String(Math.round(v * 1e5) / 1e5); return /[.e]/.test(s) ? s : s + '.0'; };
const list = (a, f) => `float[${a.length}](${a.map(x => fl(f(x))).join(', ')})`;
const kOf = w => Math.PI * 2 / w.len, wOf = w => Math.sqrt(G * kOf(w));

// the sea at a spot, for the net (how far the water there is moved) and for the picture (its slope, its depth)
const SEA = /* glsl */`
  uniform sampler2D uHeight, uField; uniform vec4 uExt; uniform vec2 uSize, uFSize; uniform float uLevel, uTime;
  uniform float uPhS[3], uPhW[4];
  const vec2 SDIR = vec2(${fl(SWELL_DIR[0])}, ${fl(SWELL_DIR[1])});
  const float SA[3] = ${list(SWELL, w => w.amp)};
  const float SL[3] = ${list(SWELL, w => w.len)};
  const float SW[3] = ${list(SWELL, w => wOf(w) * C0 / (wOf(w) / kOf(w)))};      // phase per second of travel time
  const float SP[3] = ${list(SWELL, w => kOf(w) * Math.tan(w.turn))};            // a little across: the trains are not parallel
  const float WL[4] = ${list(WINDSEA, w => w.len)};
  const float WK[4] = ${list(WINDSEA, w => kOf(w))};
  const float WN[4] = ${list(WINDSEA, w => w.need)};
  const float WC[4] = ${list(WINDSEA, w => Math.cos(w.turn))};
  const float WS[4] = ${list(WINDSEA, w => Math.sin(w.turn))};
  float ground(vec2 xz) {
    vec2 f = clamp((xz - uExt.xy) / uExt.zw, 0.0, 1.0) * (uSize - 1.0);
    vec2 i = floor(f), t = f - i;
    float a = texture2D(uHeight, (i + 0.5) / uSize).r, b = texture2D(uHeight, (i + vec2(1.5, 0.5)) / uSize).r;
    float c = texture2D(uHeight, (i + vec2(0.5, 1.5)) / uSize).r, d = texture2D(uHeight, (i + 1.5) / uSize).r;
    return mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
  }
  // eta: how high the water stands over its level; slope: of the surface (for the picture; trains too fine to see
  // at this distance left out); push: how far the water is moved sideways; h0: the still water's depth (30 beyond
  // the map); blow: how much the wind works on the water here; wash: the sheet on the beach (1 at its front), back: 1 while it drains back; surf: how much foam breaking waves leave here (0..1). net: 1 for the net (only what its mesh can carry)
  void sea(vec2 xz, float dist, float net, out float eta, out vec2 slope, out vec2 push, out float h0, out float blow, out float wash, out float back, out float surf) {
    vec2 rel = (xz - uExt.xy) / uExt.zw;
    float inland = 0.0;
    float T = dot(xz - uExt.xy, SDIR) / ${fl(C0)}, E = 1.0, F = 1.0; vec2 gT = SDIR / ${fl(C0)};
    h0 = 30.0;
    if (rel.x > 0.0 && rel.y > 0.0 && rel.x < 1.0 && rel.y < 1.0) {
      h0 = uLevel - ground(xz);
      vec2 f = rel * (uFSize - 1.0), i = min(floor(f), uFSize - 2.0), t = f - i;
      vec4 a = texture2D(uField, (i + 0.5) / uFSize), b = texture2D(uField, (i + vec2(1.5, 0.5)) / uFSize);
      vec4 c = texture2D(uField, (i + vec2(0.5, 1.5)) / uFSize), d = texture2D(uField, (i + 1.5) / uFSize);
      vec4 m = mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
      T = m.r; E = m.g; F = m.b; inland = m.a;
      gT = vec2(mix(b.r - a.r, d.r - c.r, t.y), mix(c.r - a.r, d.r - b.r, t.x)) / ${fl(CELL)};
    }
    float hd = max(h0, 0.0), cap = 0.4 * hd;                       // no wave stands higher than its water carries
    float rise = clamp(pow(4.0 / max(hd, 0.3), 0.25), 1.0, 1.5);   // and it rises as the ground comes up
    float gl = length(gT);
    vec2 dir = gl > 1e-5 ? gT / gl : SDIR;
    gl = clamp(gl, ${fl(0.9 / C0)}, 1.1);
    eta = 0.0; slope = vec2(0.0); push = vec2(0.0); surf = 0.0;
    float across = dot(xz, vec2(-SDIR.y, SDIR.x));
    for (int n = 0; n < 3; n++) {
      float seen = mix(1.0, 1.0 - smoothstep(SL[n] * 2.5, SL[n] * 7.0, dist), net);
      float a = min(SA[n] * E * rise, cap) * seen, k = SW[n] * gl;
      float ph = SW[n] * T - uPhS[n] + across * SP[n], s = sin(ph), c = cos(ph);
      eta += a * s; push += dir * (0.8 * a * c);
      slope += dir * (a * k * c / (1.0 - 0.8 * a * k * s)) / (1.0 + pow(dist / (SL[n] * 90.0), 2.0));
      // the surf: where the wave would stand higher than its water carries, it breaks. Foam on its crest and down
      // its front, and a carpet of foam left behind it that fades until the next one comes (far: how far behind
      // the crest this spot is, 0 at the crest .. 1 just before the next)
      float breaks = smoothstep(0.35, 0.75, SA[n] * E * rise / max(cap, 0.01)) * step(0.001, hd);
      float far = fract((1.5707963 - ph) / 6.2831853);
      surf += breaks * (SA[n] / SA[0]) * (exp(-far * 1.4) + smoothstep(0.82, 1.0, far)) / (1.0 + pow(dist / (SL[n] * 90.0), 2.0));
    }
    // the shore: a beach does not throw a wave back, the wave runs out on it. What is left of each one rushes up the
    // sand as a thin sheet, quickly, and drains back slowly until the next arrives; bigger and smaller ones in turn
    // (the trains now add up, now take from each other)
    float g = windGust(xz);
    blow = smoothstep(0.2, 1.0, g);
    for (int n = 0; n < 4; n++) {
      vec2 wd = vec2(uWindDir.x * WC[n] - uWindDir.y * WS[n], uWindDir.x * WS[n] + uWindDir.y * WC[n]);
      float seen = mix(1.0, 1.0 - smoothstep(WL[n] * 2.5, WL[n] * 7.0, dist), net);
      float a = min(${fl(STEEP)} * WL[n] * blow * pow(F, WN[n]), cap) * seen;
      float ph = dot(xz, wd) * WK[n] - uPhW[n], s = sin(ph), c = cos(ph);
      eta += a * s; push += wd * (0.8 * a * c);
      slope += wd * (a * WK[n] * c / (1.0 - 0.8 * a * WK[n] * s)) / (1.0 + pow(dist / (WL[n] * 90.0), 2.0));
      // white caps: in a strong gust over open water the biggest wind waves' crests spill
      if (n < 2) surf += 0.9 * smoothstep(0.55, 0.95, blow) * pow(F, WN[n]) * smoothstep(0.75, 0.98, s) * step(0.5, hd) / (1.0 + pow(dist / (WL[n] * 90.0), 2.0));
    }
    // the run-up: how high up the beach the water reaches now (m over the still level), and the sheet it lies in:
    // on the land's side the water lies ON the ground, a film a few centimetres thick, up to that height
    float ph1 = SW[1] * T - uPhS[1], u = fract(ph1 / 6.2831853 - 0.25);
    float rush = smoothstep(0.0, 0.22, u) * (1.0 - smoothstep(0.22, 1.0, u));
    float sets = 0.6 + 0.4 * sin(SW[0] * T - uPhS[0] - ph1);
    // (a wave of a few seconds runs some metres up a flat beach, no further: it has no time and the sand drinks it)
    float reach = 0.6 * E * sets * rush * (1.0 - smoothstep(60.0, 120.0, dist)) * (1.0 - smoothstep(2.0, 9.0, inland));
    float film = min(0.08, 0.25 * (reach + min(h0, 0.0)));
    wash = 0.0; back = 0.0;
    if (h0 >= 0.0) eta += max(film, 0.0) * (1.0 - smoothstep(0.0, 0.5, h0));
    else if (h0 > -1.2) {
      // the net lies just over the ground all along the shore, sheet or none (points sunk under the ground tore
      // holes into the sheet); the picture decides where the sheet is. There push tells which way the waves came
      eta = mix(film, 0.05 + dist * 0.003, net) - h0; push = dir * (1.0 - net); slope = vec2(0.0); surf = 0.0;
      if (film > 0.0) wash = 1.0 - 0.6 * smoothstep(0.0, 0.06, film);       // 1 at the sheet's front, 0.4 behind it
      back = smoothstep(0.22, 0.4, u);
    } else eta = 0.0;
    surf = min(surf, 1.0);
  }`;

export function createWater(ground, sky, scene) {
  const [x0, z0, x1, z1] = ground.meta.extent;
  const field = makeField(ground);
  const windDir = wind.uniforms.uWindDir.value, fieldDir = new THREE.Vector2(9, 9);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uHeight: { value: null }, uExt: { value: new THREE.Vector4(x0, z0, x1 - x0, z1 - z0) },
    uSize: { value: new THREE.Vector2(ground.meta.nx, ground.meta.nz) }, uLevel: { value: ground.meta.sea },
    uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(0xffe2bc) },
    uZenith: { value: new THREE.Color(0x4a6c96) }, uHorizon: { value: new THREE.Color(0xa7b4c0) },
    uFSize: { value: new THREE.Vector2(field.nx, field.nz) }, uPhS: { value: [0, 0, 0] }, uPhW: { value: [0, 0, 0, 0] },
  }]);
  uniforms.uHeight.value = ground.heightTex; uniforms.uField = { value: field.tex };
  Object.assign(uniforms, wind.uniforms);       // the one wind: its gusts and its direction
  // the water has no light of its own: it mirrors the sky as it is now, and its body and foam are as bright as the
  // light that falls on them (by night it lies dark, with the moon's glitter on it)
  uniforms.uZenith.value = sky.colors.zenith; uniforms.uHorizon.value = sky.colors.horizon; uniforms.uLit = { value: new THREE.Color(1, 1, 1) };
  const sm = sky.starMirror;
  uniforms.uStars = { value: sm ? sm.map : null }; uniforms.uStarEq = sm ? sm.eq : { value: new THREE.Matrix3() };
  uniforms.uStarVis = sm ? sm.vis : { value: 0 };
  uniforms.uHull = { value: new THREE.Vector4(0, 0, 1, 0) }; uniforms.uHullW = { value: new Array(17).fill(0) };   // a ship's hull at the waterline: no water inside it
  uniforms.uMirror = { value: null }; uniforms.uMirrorMat = { value: new THREE.Matrix4() }; uniforms.uMirrorOn = { value: 0 };
  const mat = new THREE.ShaderMaterial({ name: 'water:16',
    uniforms, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `
      #include <common>
      #include <fog_pars_vertex>
      ${wind.glsl}
      ${SEA}
      uniform mat4 uMirrorMat;
      varying vec3 vWP; varying vec4 vMir; varying vec2 vAt;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0); vAt = wp.xz;
        float eta, h0, blow, wash, back, surf; vec2 slope, push;
        sea(wp.xz, distance(wp.xz, cameraPosition.xz), 1.0, eta, slope, push, h0, blow, wash, back, surf);
        vMir = uMirrorMat * wp;                 // the mirror is the still water's
        wp.xyz += vec3(push.x, eta, push.y); vWP = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      ${wind.glsl}
      ${SEA}
      uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uLit;
      uniform sampler2D uStars; uniform mat3 uStarEq; uniform float uStarVis;
      uniform sampler2D uMirror; uniform float uMirrorOn;
      uniform vec4 uHull; uniform float uHullW[17];
      varying vec3 vWP; varying vec4 vMir; varying vec2 vAt;
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      // bubbles: the distances to the nearest and the second nearest of points strewn one per cell, which shift slowly
      vec2 cells(vec2 p) {
        vec2 i = floor(p), f = fract(p); float a = 8.0, b = 8.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y)), q = i + g;
          vec2 o = fract(sin(vec2(dot(q, vec2(127.1, 311.7)), dot(q, vec2(269.5, 183.3)))) * 43758.5453);
          vec2 r = g + 0.5 + 0.38 * sin(uTime * 0.6 + 6.2831853 * o) - f;
          float d = dot(r, r);
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
        return sqrt(vec2(a, b));
      }
      // the finest ripples, too small to count: they run with the wind
      float ripples(vec2 p) {
        return vn(p * 0.22 - uWindDir * (uTime * 0.2)) * 0.6 + vn(p * 0.6 - vec2(uWindDir.x - 0.3 * uWindDir.y, uWindDir.y + 0.3 * uWindDir.x) * (uTime * 0.42)) * 0.4;
      }
      // is the sky free along d, seen from the water at p? (the land of the map only; soft over about half a degree)
      float skyOpen(vec3 p, vec3 d) {
        float run = length(d.xz); if (run < 1e-4) return 1.0;
        vec2 dir = d.xz / run; float rise = d.y / run, s = 1.0, t = 12.0;
        for (int i = 0; i < 18; i++) {
          vec2 q = p.xz + dir * t;
          if (q.x < uExt.x || q.y < uExt.y || q.x > uExt.x + uExt.z || q.y > uExt.y + uExt.w) break;
          s = min(s, 1.0 - smoothstep(-0.008 * t, 0.008 * t, ground(q) - (uLevel + rise * t)));
          if (s <= 0.0) break;
          t *= 1.36;
        }
        return s;
      }
      void main() {
        if (uHull.w > 0.5) {                    // inside a ship's hull there is no sea
          vec2 hp = vWP.xz - uHull.xy; float hu = hp.y / uHull.z;
          if (hu > 0.0 && hu < 1.0) { float hf = hu * 16.0; int hi = int(hf); if (abs(hp.x) < mix(uHullW[hi], uHullW[min(hi + 1, 16)], fract(hf))) discard; }
        }
        float dist = distance(cameraPosition, vWP);
        float eta, h0, blow, wash, back, surf; vec2 slope, push;
        sea(vAt, dist, 0.0, eta, slope, push, h0, blow, wash, back, surf);
        float depth = h0 + eta;                 // the water over the ground, as the wave stands now
        if (depth < 0.0) discard;
        // the surface: the waves' slope, and the ripples on them where the wind blows
        float e = 0.35, w0 = ripples(vAt);
        vec2 fine = vec2(w0 - ripples(vAt + vec2(e, 0.0)), w0 - ripples(vAt + vec2(0.0, e))) * ((0.14 + 0.8 * blow) / (1.0 + dist * dist / 22500.0));
        vec3 n = normalize(vec3(fine.x - slope.x, 1.0, fine.y - slope.y));
        vec3 v = normalize(cameraPosition - vWP);
        float fres = 0.03 + 0.62 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 r = reflect(-v, n);
        vec3 skyc = mix(uHorizon, uZenith, pow(clamp(r.y, 0.0, 1.0), 0.6)) * 0.72;
        bool mirror = uMirrorOn > 0.5 && vMir.w > 0.0;
        if (mirror) {
          // the world's mirror picture, where the mirrored ray lands, pushed about by the waves (less far out,
          // where a wave is smaller than a dot of the picture); and the water mirrors as much as real water does
          vec2 uv = vMir.xy / vMir.w + n.xz * 0.6 * clamp(30.0 / dist, 0.12, 1.0);
          skyc = texture2D(uMirror, clamp(uv, 0.002, 0.998)).rgb;
          fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        }
        vec3 deep = vec3(0.02, 0.06, 0.08), shallow = vec3(0.12, 0.22, 0.20);
        vec3 body = mix(shallow, deep, smoothstep(0.0, 6.0, depth)) * uLit;
        vec3 c = mix(body, skyc, fres);
        float glit = pow(max(dot(r, normalize(uSunDir)), 0.0), 400.0);                   // glitter
        if (glit > 0.002) c += uSunColor * glit * 1.6 * skyOpen(vWP, normalize(uSunDir));
        if (!mirror && uStarVis > 0.0 && r.y > 0.0) {                                    // the stars
          vec3 q = r * uStarEq;                                                           // back to the stars' frame
          vec3 st = texture2D(uStars, vec2(atan(q.y, q.x) / 6.2831853, asin(clamp(q.z, -1.0, 1.0)) / 3.1415927 + 0.5)).rgb;
          if (st.r + st.g + st.b > 0.01) c += st * 3.0 * uStarVis * smoothstep(0.0, 0.2, r.y) * (0.25 + fres) * skyOpen(vWP, r);
        }
        // foam: how much of it lies here (0..1): along the shore's edge, behind the breakers, on the beach's sheet
        float lies = max((1.0 - smoothstep(0.0, 0.45, depth)) * 0.55 * step(0.0, h0), min(1.0, surf * 1.6));
        if (wash > 0.0) {
          // the sheet: foam at its front while it rushes up; while it drains, streaks that run back to the sea
          float along = dot(vAt, push), cross = dot(vAt, vec2(-push.y, push.x));
          lies = max(lies, max(wash * wash * (1.0 - back), back * 0.6 * smoothstep(0.45, 0.8, vn(vec2((along + uTime * 1.3) * 0.6, cross * 2.6)))));
        }
        // Foam is bubbles: a web of ridges round open cells, not a stain. Where much of it lies the web is thick and
        // fine bubbles fill its cells; where little lies the cells open, the web thins to threads and tears: it
        // goes from its rims inwards. It rides the water (the waves' slope pulls the web about, the wind drifts it)
        float cover = 0.0, top = 0.0;
        if (lies > 0.01) {
          lies *= smoothstep(0.2, 0.7, vn(vAt * 0.33 + uTime * 0.05)) * 1.25;                       // in patches
          vec2 fp = vAt + slope * 1.2 - uWindDir * (uTime * 0.04);
          fp += (vec2(vn(fp * 0.9), vn(fp * 0.9 + 17.3)) - 0.5) * 0.7;                                  // no two cells alike
          vec2 big = cells(fp * 2.8), small = cells(fp * 11.0 + 3.7);
          float thick = 0.45 + 1.1 * vn(fp * 1.3 + 5.1);                                                // the web's threads are uneven
          float e1 = big.y - big.x, w1 = lies * 0.2 * thick, e2 = small.y - small.x, w2 = lies * 0.3 * thick, full = smoothstep(0.4, 0.8, lies);
          float c1 = 1.0 - smoothstep(w1 * 0.5, w1, e1), c2 = (1.0 - smoothstep(w2 * 0.5, w2, e2)) * full;
          // too far to tell the bubbles apart: what they cover on average
          c1 = mix(c1, lies * 0.4, smoothstep(60.0, 200.0, dist)); c2 = mix(c2, lies * 0.4 * full, smoothstep(15.0, 60.0, dist));
          // where it lies thickest (a breaking crest) it is closed: bubble on bubble
          float closed = smoothstep(0.75, 1.0, lies) * (0.75 + 0.25 * (1.0 - small.x));
          cover = max(max(c1, c2), closed);
          top = clamp(max(max(c1 * (1.0 - e1 / max(w1, 1e-3)), c2 * 0.6 * (1.0 - e2 / max(w2, 1e-3))), closed * (1.0 - small.x)), 0.0, 1.0);   // 1 on a ridge, 0 at its rim
        }
        // matte: foam scatters the light and mirrors nothing (no sky, no glitter in it); it has body: its ridges
        // stand in the light, its rims lie darker
        c = mix(c, vec3(0.93, 0.95, 0.95) * uLit * (0.8 + 0.34 * top), cover);
        float alpha = max(clamp(smoothstep(0.0, 1.2, depth) * 0.85 + fres * 0.3, 0.0, 0.97), cover * 0.96);
        if (wash > 0.0) alpha = max(alpha, (0.3 + 0.35 * wash) * smoothstep(0.0, 0.012, depth));   // a wet sheet over the sand, thinning out at its edge
        gl_FragColor = vec4(c, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(net(), mat);
  mesh.position.set((x0 + x1) / 2, ground.meta.sea, (z0 + z1) / 2);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1; mesh.userData.noMirror = true;
  scene.add(mesh);
  const TAU = Math.PI * 2;
  return {
    /** the mirror (mirror.js): its picture is used in the frames in which it was drawn */
/** a ship's waterline ({x, z: where it begins, len, w: 17 half breadths along z}): the water is not drawn inside it */
    setHull(h) { uniforms.uHull.value.set(h.x, h.z, h.len, 1); uniforms.uHullW.value = h.w.slice(0, 17); },
    /** how high the water stands over its level at a spot now (the swell and the wind's waves, as the picture has
     *  them; not the sheet on the beach): what floats rides on this */
    height(x, z) {
      let T = ((x - x0) * SWELL_DIR[0] + (z - z0) * SWELL_DIR[1]) / C0, E = 1, F = 1, h0 = 30;
      const rx = (x - x0) / (x1 - x0), rz = (z - z0) / (z1 - z0);
      if (rx > 0 && rz > 0 && rx < 1 && rz < 1) {
        h0 = ground.meta.sea - ground.height(x, z);
        const fx = rx * (field.nx - 1), fz = rz * (field.nz - 1), i = Math.min(Math.floor(fx), field.nx - 2), j = Math.min(Math.floor(fz), field.nz - 2), tx = fx - i, tz = fz - j;
        const at = (a, b, c) => field.data[((j + b) * field.nx + i + a) * 4 + c];
        const mix = c => (at(0, 0, c) * (1 - tx) + at(1, 0, c) * tx) * (1 - tz) + (at(0, 1, c) * (1 - tx) + at(1, 1, c) * tx) * tz;
        T = mix(0); E = mix(1); F = mix(2);
      }
      if (!(h0 > 0)) return 0;
      const cap = 0.4 * h0, rise = Math.max(1, Math.min(1.5, Math.pow(4 / Math.max(h0, 0.3), 0.25))), across = -x * SWELL_DIR[1] + z * SWELL_DIR[0];
      let eta = 0;
      SWELL.forEach((w, n) => { eta += Math.min(w.amp * E * rise, cap) * Math.sin(kOf(w) * C0 * T - uniforms.uPhS.value[n] + across * kOf(w) * Math.tan(w.turn)); });
      const g = wind.gustAt(x, z), bt = Math.max(0, Math.min(1, (g - 0.2) / 0.8)), blow = bt * bt * (3 - 2 * bt);
      WINDSEA.forEach((w, n) => {
        const c = Math.cos(w.turn), s = Math.sin(w.turn), dx = windDir.x * c - windDir.y * s, dz = windDir.x * s + windDir.y * c;
        eta += Math.min(STEEP * w.len * blow * Math.pow(Math.max(0, F), w.need), cap) * Math.sin((x * dx + z * dz) * kOf(w) - uniforms.uPhW.value[n]);
      });
      return eta;
    },
    setMirror(m) { uniforms.uMirror.value = m.texture; uniforms.uMirrorMat.value = m.matrix; uniforms.uMirrorOn = m.state; },
    // t: seconds; light: { dir, color, ambient } of the sky (sun by day, a moon by night); eye: where the camera is
    update(t, light, eye) {
      uniforms.uTime.value = t % 3600;
      SWELL.forEach((w, i) => { uniforms.uPhS.value[i] = (wOf(w) * t) % TAU; });
      WINDSEA.forEach((w, i) => { uniforms.uPhW.value[i] = (wOf(w) * t) % TAU; });
      if (eye) mesh.position.set(eye.x, ground.meta.sea, eye.z);     // the net lies around the eye
      // the wind has turned: how far its waves have grown is counted anew
      if (Math.abs(windDir.x - fieldDir.x) + Math.abs(windDir.y - fieldDir.y) > 0.05) { fieldDir.copy(windDir); field.rewind([windDir.x, windDir.y]); }
      if (!light) return;
      // the glitter is the mirror image of the sun's or the moon's disc: as bright as the disc looks, not as the
      // little light it gives the land (a moon's path on the water shows in the darkest night)
      const c = light.color, top = Math.max(c.r, c.g, c.b, 1e-4);
      uniforms.uSunDir.value.copy(light.dir); uniforms.uSunColor.value.copy(c).multiplyScalar(Math.max(1, 0.5 / top));
      uniforms.uLit.value.copy(light.color).multiplyScalar(Math.max(0, light.dir.y)).add(light.ambient).multiplyScalar(1 / 1.4);
    },
  };
}
