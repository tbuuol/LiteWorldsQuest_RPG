// detail.js — the tiling detail texture (1024², made in code) and the one material.
// Tile: R = the skin's fine relief (a net of fine lines, pores), G = coarser creases (knuckles, elbows, old skin),
// B = body hair (single hairs, each with a rank so that a density can pick how many show), A = stubble.
// The material lays the tile over the body by the rest position (three planes), the atlas (atlas.js) by its charts,
// and adds what needs no texture: mottled colour, freckles, the linen's weave.
import * as THREE from 'three';
import { chartGLSL, ATLAS_N } from './atlas.js';

export const TILE_M = 0.128;   // metres per repeat
const TN = 1024;

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function detailTexture() {
  const N = TN, data = new Uint8Array(N * N * 4);
  const cv = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (cv) {
    cv.width = cv.height = N;
    const c = cv.getContext('2d', { willReadFrequently: true });
    const r = rng(77), px = N / TILE_M / 1000;   // pixels per millimetre
    const grey = v => { const k = Math.round(255 * v); return `rgb(${k},${k},${k})`; };
    // 'count' strokes in 'levels' batches (one grey and width per batch: v = 0..1 through the batches); gen gives
    // [angle, length, bend]; each stroke is also drawn where it wraps round the tile's edges
    const strokes = (count, levels, style, gen, dots) => {
      c.lineCap = 'butt';
      for (let l = 0; l < levels; l++) {
        const path = new Path2D(), v = levels > 1 ? l / (levels - 1) : 0.5;
        for (let i = 0; i < count / levels; i++) {
          const x = r() * N, y = r() * N, [a, len, bend] = gen(), len2 = dots ? dots[0] + dots[1] * r() : 0;
          const mx = Math.cos(a) * len * 0.5, my = Math.sin(a) * len * 0.5, ex = mx + Math.cos(a + bend) * len * 0.5, ey = my + Math.sin(a + bend) * len * 0.5;
          for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            const X = x + ox * N, Y = y + oy * N;
            if (X < -140 || X > N + 140 || Y < -140 || Y > N + 140) continue;
            if (len < 0.1) { const w = c.lineWidth; path.rect(X, Y, len2, len2); continue; }
            path.moveTo(X, Y); if (bend) path.quadraticCurveTo(X + mx, Y + my, X + ex, Y + ey); else path.lineTo(X + mx * 2, Y + my * 2);
          }
        }
        style(v); if (dots) { c.fillStyle = c.strokeStyle; c.fill(path); } else c.stroke(path);
      }
    };
    const col = (ch, v) => { const k = Math.round(255 * v); return ch === 0 ? `rgb(${k},255,255)` : ch === 1 ? `rgb(255,${k},255)` : ch === 3 ? `rgb(${k},0,0)` : `rgb(0,0,${k})`; };
    const TS = performance.now(); c.fillStyle = 'rgb(158,178,0)'; c.fillRect(0, 0, N, N);
    // --- R: the skin's fine relief: short furrows crossing in three directions (they leave small raised fields), pores
    c.globalCompositeOperation = 'multiply';
    strokes(15000, 6, v => { c.strokeStyle = col(0, 0.62 + 0.25 * v); c.lineWidth = 0.9 + 1.1 * ((v * 3.7) % 1); }, () => [Math.floor(r() * 3) * 1.047 + 0.3 + (r() - 0.5) * 0.5, (0.9 + 2.4 * r()) * px, (r() - 0.5) * 0.6]);
    strokes(7000, 4, v => { c.strokeStyle = col(0, 0.5 + 0.3 * v); }, () => [0, 0.01, 0], [1.6, 1.6]);
    // --- G: creases: longer furrows, mostly one way, some across
    strokes(2600, 5, v => { c.strokeStyle = col(1, 0.5 + 0.35 * v); c.lineWidth = 1.2 + 1.8 * ((v * 2.7) % 1); }, () => { const across = r() < 0.22; return [(across ? 1.57 : 0) + (r() - 0.5) * 0.7, (across ? 2 + 4 * r() : 4 + 9 * r()) * px, (r() - 0.5) * 0.8]; });
    c.globalCompositeOperation = 'lighter';
    strokes(2500, 3, v => { c.strokeStyle = col(3, 0.05 + 0.06 * v); }, () => [0, 0.01, 0], [5, 8]);
    // --- B: body hair: 7–16 mm long, curved, running towards -y of the tile (the shader turns the tile so that this is
    //     "down" on trunk and legs and "towards the hand" on the arms). Each hair has a rank: the density picks how many show.
    c.globalCompositeOperation = 'lighten';
    strokes(3000, 10, v => { c.strokeStyle = col(2, 0.25 + 0.75 * v); c.lineWidth = 1.0 + 0.4 * ((v * 4.3) % 1); }, () => [-Math.PI / 2 + (r() - 0.5) * 1.5, (7 + 9 * r()) * px, (r() - 0.5) * 1.6 + 0.001]);
    const T0 = performance.now(); const rgb3 = c.getImageData(0, 0, N, N).data; const T1 = performance.now();
    // --- A: stubble: 0.8–2.2 mm, any direction but mostly down
    c.globalCompositeOperation = 'source-over'; c.fillStyle = '#000'; c.fillRect(0, 0, N, N); c.globalCompositeOperation = 'lighten';
    strokes(30000, 8, v => { c.strokeStyle = col(3, 0.25 + 0.75 * v); c.lineWidth = 1.0 + 0.6 * ((v * 4.3) % 1); }, () => [-Math.PI / 2 + (r() - 0.5) * 0.9 + (r() - 0.5) * 0.9, (0.4 + 1.0 * r()) * px, (r() - 0.5) * 0.5]);
    const T2 = performance.now(); const stub = c.getImageData(0, 0, N, N).data; globalThis.__tileT = [T0 - TS, T1 - T0, T2 - T1, performance.now() - T2].map(Math.round);
    data.set(rgb3); for (let i = 0; i < N * N; i++) data[i * 4 + 3] = stub[i * 4];
  } else for (let i = 0; i < N * N; i++) { data[i * 4] = 140; data[i * 4 + 1] = 160; }   // (outside a browser: flat)
  return tileFromData(data, N);
}
/** the tile texture from its pixels (painted above, or kept from an earlier visit: see cache.js) */
export function tileFromData(data, N) {
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

const K = (1 / TILE_M).toFixed(4);
export function detailMaterial(tile, atlas, fine) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.userData.person = { value: new THREE.Vector4(0, 1, 1, 0) };      // age, freckles, body hair, -
  m.userData.hair = { value: new THREE.Color(0.06, 0.04, 0.025) };
  m.onBeforeCompile = function (sh) {
    sh.uniforms.tileMap = { value: tile }; sh.uniforms.atlasMap = { value: atlas }; sh.uniforms.fineMap = { value: fine };
    sh.uniforms.uPerson = this.userData.person; sh.uniforms.uHair = this.userData.hair;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 rest;\nattribute vec4 skinA;\nattribute vec4 skinB;\nattribute vec4 skinC;\nvarying vec4 vMat3;\nvarying vec4 vMat;\nvarying vec4 vMat2;\nvarying vec3 vRest;\nvarying vec3 vRestN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = skinA; vMat2 = skinB; vMat3 = skinC; vRest = rest; vRestN = normal;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
#ifdef USE_SKINNING
  // where the hand turns against the forearm, blended bones draw the arm together like a twisted cloth. Here the arm's
  // middle line is blended, and round it the point is turned by its share of the angle between the two bones.
  if ( abs( rest.x ) > 0.46 && abs( rest.x ) < 0.71 && skinWeight.y > 0.002 ) {
    vec3 rad = vec3( 0.0, position.y - 1.4195, position.z + 0.019 ), a = mat3( boneMatX ) * rad, b = mat3( boneMatY ) * rad, ax = normalize( mat3( boneMatX ) * vec3( 1.0, 0.0, 0.0 ) );
    a -= ax * dot( a, ax ); b -= ax * dot( b, ax );
    float t = atan( dot( cross( a, b ), ax ), dot( a, b ) ) * skinWeight.y / ( skinWeight.x + skinWeight.y ), c = cos( t ), s = sin( t );
    // (by the bones' own matrices: they give the place in the world; skinMatrix is already the one in the model)
    vec4 m0 = vec4( position - rad, 1.0 ), m = boneMatX * m0 * skinWeight.x + boneMatY * m0 * skinWeight.y + boneMatZ * m0 * skinWeight.z + boneMatW * m0 * skinWeight.w;
    transformed = ( bindMatrixInverse * vec4( m.xyz / m.w + a * c + cross( ax, a ) * s, 1.0 ) ).xyz;
  }
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tileMap;
uniform sampler2D atlasMap;
uniform sampler2D fineMap;
varying vec4 vMat3;
uniform vec4 uPerson;
uniform vec3 uHair;
varying vec4 vMat;
varying vec4 vMat2;
varying vec3 vRest;
varying vec3 vRestN;
float detailH; float detailR; float detailS; float detailP; float detailW; vec3 skinNg;
// the photographed skin: r = relief (lines, pores), g = lighter / darker, b = redder / paler; three planes
vec4 triFine(vec3 p, vec3 dx, vec3 dy, vec3 bw, float k) {
  vec4 o = vec4(0.0);
  if (bw.x > 0.02) o += bw.x * textureGrad(fineMap, p.zy * k, dx.zy * k, dy.zy * k);
  if (bw.y > 0.02) o += bw.y * textureGrad(fineMap, p.xz * k + 0.31, dx.xz * k, dy.xz * k);
  if (bw.z > 0.02) o += bw.z * textureGrad(fineMap, p.xy * k + 0.67, dx.xy * k, dy.xy * k);
  return o / max(0.001, bw.x * step(0.02, bw.x) + bw.y * step(0.02, bw.y) + bw.z * step(0.02, bw.z));
}
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z) * 2.0 - 1.0;
}
// round spots scattered in space: one per cell at most
float spots(vec3 p, float dens, float rmax) {
  vec3 i = floor(p), f = fract(p); float h = h13(i + 17.0);
  if (h > dens) return 0.0;
  vec3 c = 0.3 + 0.4 * vec3(h13(i + 1.3), h13(i + 2.7), h13(i + 4.1));
  float r = rmax * (0.45 + 0.55 * h13(i + 9.1));
  return (1.0 - smoothstep(r * 0.55, r, length(f - c))) * (0.5 + 0.5 * h13(i + 5.5));
}
vec4 triTile(vec3 p, vec3 dx, vec3 dy, vec3 bw, float arm) {
  const float k = ${K};
  vec4 a, b, c;
  if (arm < 0.5) {
    a = textureGrad(tileMap, p.zy * k, dx.zy * k, dy.zy * k);
    b = textureGrad(tileMap, p.xz * k, dx.xz * k, dy.xz * k);
    c = textureGrad(tileMap, p.xy * k, dx.xy * k, dy.xy * k);
  } else {
    float ax = -abs(p.x); float s = p.x < 0.0 ? 1.0 : -1.0;
    a = textureGrad(tileMap, p.zy * k, dx.zy * k, dy.zy * k);
    b = textureGrad(tileMap, vec2(p.z, ax) * k, vec2(dx.z, dx.x * s) * k, vec2(dy.z, dy.x * s) * k);
    c = textureGrad(tileMap, vec2(p.y, ax) * k, vec2(dx.y, dx.x * s) * k, vec2(dy.y, dy.x * s) * k);
  }
  vec4 o = a * bw.x + b * bw.y + c * bw.z;
  vec3 hw = clamp(bw * 3.0, 0.0, 1.0);
  o.ba = max(max(a.ba * hw.x, b.ba * hw.y), c.ba * hw.z);
  return o;
}
vec3 detailBump(vec3 surf_pos, vec3 surf_norm, float h, float faceDirection) {
  vec2 dH = vec2(dFdx(h), dFdy(h));
  vec3 sx = dFdx(surf_pos), sy = dFdy(surf_pos);
  vec3 r1 = cross(sy, surf_norm), r2 = cross(surf_norm, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 g = sign(det) * (dH.x * r1 + dH.y * r2);
  return normalize(abs(det) * surf_norm - g);
}`)
      .replace('#include <color_fragment>', `
{
  vec3 P = vRest, N3 = normalize(vRestN), aN = abs(N3);
  vec3 dPx = dFdx(P), dPy = dFdy(P);
  float ax = abs(P.x);
  float px = length(dPx) + length(dPy);                 // metres per pixel, about
  vec3 bw = aN * aN; bw *= bw; bw /= (bw.x + bw.y + bw.z + 1e-5);
  float armK = smoothstep(0.2, 0.225, ax) * step(1.2, P.y);
  bool nearK = px < 0.0065;                             // beyond that nothing of the tile is left but its mean
  vec4 tl = !nearK ? vec4(0.52, 0.62, 0.1, 0.17) : armK < 1.0 ? triTile(P, dPx, dPy, bw, 0.0) : vec4(0.0);
  if (nearK && armK > 0.0) tl = mix(tl, triTile(P, dPx, dPy, bw, 1.0), armK);
  float cloth = vMat.x, eyeK = vMat2.z, skinK = (1.0 - cloth) * (1.0 - eyeK);
  // the atlas
  const vec4 NEUT = vec4(0.5, 0.5, 0.5, 0.0);
  vec4 acc = vec4(0.0); float ws = 0.0;
${chartGLSL()}
  vec4 at = NEUT + acc / max(1.0, ws);
  float age = uPerson.x;
  float ageK = mix(1.0, 0.07 + 0.93 * age, vMat.z);
  float hA = (at.b - 0.5) * 2.0 * ageK, val = (at.r - 0.5) * 2.0, bld = (at.g - 0.5) * 2.0;
  vec3 c = vColor.rgb;
  // skin is never one colour: blotches of warmer and cooler, lighter and darker
  float far = clamp(1.6 - px * 500.0, 0.0, 1.0);        // fine things fade where a pixel is wider than they are
  float headK = smoothstep(1.5, 1.53, P.y) * (1.0 - armK);
  vec4 f1 = skinK > 0.0 && px < 0.0016 ? triFine(P, dPx, dPy, bw, mix(27.0, 52.0, headK)) : vec4(0.5);
  vec4 f2 = skinK > 0.0 ? triFine(P, dPx, dPy, bw, 7.3) : vec4(0.5);
  float fr = (f1.r - 0.5) * 2.0 * vMat.y, pit = max(0.0, -fr - 0.35);
  c *= 1.0 + skinK * (0.2 * (f2.g - 0.5) + 0.1 * (f1.g - 0.5) * far + 0.1 * fr * far);
  bld += skinK * (0.55 * (f2.b - 0.5) + 0.3 * (f1.b - 0.5) * far) * (1.0 - 0.3 * age);
  c *= bld > 0.0 ? mix(vec3(1.0), vec3(1.03, 0.64, 0.6), min(1.0, bld)) : mix(vec3(1.0), vec3(0.74, 0.84, 1.02), min(1.0, -bld) * 0.8);
  c = val < 0.0 ? c * mix(vec3(1.0), vec3(0.26, 0.17, 0.13), -val) : mix(c, vec3(0.92, 0.84, 0.76), val * 0.85);
  c *= 1.0 - 0.36 * max(0.0, -hA) + 0.1 * max(0.0, hA);
  // freckles and the odd mole
  float fk = vMat2.y * uPerson.y * skinK;
  if (fk > 0.01) {
    float f = (spots(P * 380.0, fk * 0.6, 0.3) * far + spots(P * 170.0 + 3.7, fk * 0.22, 0.24)) * smoothstep(0.35, 0.7, f2.g);
    c *= mix(vec3(1.0), vec3(0.6, 0.44, 0.33), min(1.0, f) * 0.55);
    c *= mix(vec3(1.0), vec3(0.3, 0.19, 0.14), spots(P * 31.0 + 1.9, 0.1 + fk * 0.12, 0.05));
  }
  // age spots on old skin
  if (age > 0.5 && skinK > 0.5) c *= mix(vec3(1.0), vec3(0.62, 0.47, 0.36), spots(P * 95.0 + 8.2, 0.22, 0.4) * (age - 0.5) * 0.9 * vMat.z);
  // the fine relief shades a little by itself
  float rel = (tl.r - 0.5) * vMat.y * far * 0.5;
  float crs = (tl.g - 0.6) * min(1.0, vMat2.w + 0.55 * age * vMat.z) * clamp(1.6 - px * 250.0, 0.0, 1.0);
  c *= 1.0 + skinK * (0.22 * rel + 0.3 * min(0.0, crs));
  // hair: the atlas's (brows, lashes), single body hairs by their rank against the density, stubble
  float bodyD = vMat.w * uPerson.z, stubD = vMat2.x;
  // (close: each hair by its rank; from further away, where a pixel is wider than a hair: their mean)
  float fineK = clamp(2.0 - px * 6500.0, 0.0, 1.0);
  float hb = mix(min(1.0, tl.b * bodyD * 2.2), smoothstep(1.0 - bodyD * 0.85, 1.12 - bodyD * 0.85, tl.b), fineK);
  float hs = mix(min(1.0, tl.a * stubD * 1.7), smoothstep(1.0 - stubD * 0.8, 1.2 - stubD * 0.8, tl.a), fineK);
  float hair = max(at.a, max(hb * 0.85, hs * 0.8)) * skinK;
  c = mix(c, mix(c, uHair, 0.5) * vec3(0.9, 0.95, 1.0), stubD * 0.42 * skinK);      // the shadow of the hair under the skin
  { float on = mix(floor(uPerson.w * 0.5), mod(uPerson.w, 2.0), smoothstep(1.598, 1.64, P.y)); c = mix(c, uHair * 0.45, smoothstep(0.35, 1.0, stubD) * on * skinK * 0.8); }   // under a head of hair, a beard: its own shade
  c = mix(c, uHair * (0.8 + 0.4 * tl.r), hair);
  // linen: a plain weave
  float wv = 0.0;
  if (cloth > 0.01) {
    vec2 q = (bw.z > bw.x ? P.xy : P.zy) * 2300.0;
    float fw = clamp(1.4 - px * 2300.0 * 0.35, 0.0, 1.0);
    vec2 s = sin(q), t = floor(q / 3.14159265);
    float over = mod(t.x + t.y, 2.0);
    wv = max(abs(s.x) * (0.55 + 0.45 * over), abs(s.y) * (1.0 - 0.45 * over)) * (0.8 + 0.4 * h13(vec3(t, 1.0)));
    wv = (wv - 0.5) * fw + 0.25 * vnoise(P * 240.0);
    c *= 1.0 + cloth * 0.3 * wv;
  }
  float bf = clamp(1.25 - px * 1800.0, 0.0, 1.0);        // relief finer than a pixel is only noise in the light
  detailH = skinK * (fr * 0.00006 * clamp(1.4 - px * 3200.0, 0.0, 1.0) + rel * 0.00018 * bf + crs * 0.0005 * bf + hA * 0.0009 * clamp(1.5 - px * 700.0, 0.0, 1.0)) + cloth * wv * 0.00022 + eyeK * hA * 0.0003;
  detailR = 1.0 - skinK * (rel * 0.5 + max(0.0, -hA) * 0.3) + hair * 0.25;
  detailS = skinK; detailP = pit * far; detailW = max(headK, 0.8 * step(0.67, ax)) * 0.7 + 0.3;
  diffuseColor.rgb *= c;
}`)
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment + `
// Light on skin. It goes in, spreads and comes out again: red spreads the widest, so the red share sees the smooth form
// and reaches round into the shade, blue sees every pore. The shine has two parts: a broad one from the skin, a tighter
// one from the film of oil on it.
void RE_Direct_Skin( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float nl = dot( geometryNormal, directLight.direction ), ng = dot( skinNg, directLight.direction );
  vec3 wrap = vec3( 0.34, 0.13, 0.07 ) * detailS * detailW;
  vec3 n3 = mix( vec3( nl ), vec3( ng ), vec3( 0.75, 0.4, 0.25 ) * detailS );
  vec3 df = saturate( ( n3 + wrap ) / ( 1.0 + wrap ) ); df = pow( df, 1.0 + wrap * 0.9 );
  reflectedLight.directDiffuse += df * directLight.color * BRDF_Lambert( material.diffuseColor );
  float s = saturate( nl );
  if ( s > 0.0 ) {
    vec3 sp = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
    if ( detailS > 0.5 ) { PhysicalMaterial oil = material; oil.roughness = max( 0.2, material.roughness * 0.6 ); sp = sp * 0.8 + 0.13 * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, oil ); }
    reflectedLight.directSpecular += s * directLight.color * sp * ( 1.0 - 0.75 * saturate( detailP * 1.6 ) );
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Skin
`)
      .replace('#include <lights_fragment_end>', `
  {
    // what the form itself shuts out (per vertex, vMat3.r): shade deepens to red on skin, as light still comes through it
    float ao = vMat3.r;
    irradiance *= mix( vec3( ao ), pow( vec3( ao ), vec3( 0.78, 1.06, 1.14 ) ), detailS ) * ( 1.0 - 0.5 * detailP * detailS );
  #include <lights_fragment_end>
  #if NUM_HEMI_LIGHTS > 0
    // the sky mirrored in skin, eye and nail (there is no environment map): Karis' fit for the split sum
    vec3 rf = reflect( - geometryViewDir, geometryNormal );
    float nv = saturate( dot( geometryNormal, geometryViewDir ) ), up = dot( rf, hemisphereLights[0].direction );
    vec3 sky = mix( hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, smoothstep( -0.5 * material.roughness - 0.1, 0.5 * material.roughness + 0.25, up ) );
    vec4 rr = material.roughness * vec4( -1.0, -0.0275, -0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, -0.04 );
    float a004 = min( rr.x * rr.x, exp2( -9.28 * nv ) ) * rr.x + rr.y; vec2 ab = vec2( -1.04, 1.04 ) * a004 + rr.zw;
    reflectedLight.indirectSpecular += sky * RECIPROCAL_PI * 2.2 * ( 0.04 * ab.x + ab.y ) * ao * ao * ( 1.0 - 0.6 * detailP ) * ( 1.0 - 0.7 * vMat.x );
  #endif
  }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness * vColor.a * detailR, 0.04, 1.0);')
      .replace('#include <normal_fragment_maps>', 'skinNg = normal; normal = detailBump(-vViewPosition, normal, detailH, faceDirection);');
  };
  return m;
}
