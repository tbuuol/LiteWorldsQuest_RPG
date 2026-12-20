// hair.js — hair, beard, brows and lashes: narrow bands of painted strands that grow out of the rest pose's skin and
// lie along it (one mesh, one draw call per person, the body's skeleton). Everything here is made once per style.
let THREE = null;   // (given by model.js: this file is also read by a worker, which has no three.js)
export function useThree(T) { THREE = T; }
import { HY, HZ, headCore, setEar, setLids, MOUTH_W, mouthLine, lipTop, EAR_O } from './head.js';
import { setEar as setEar3 } from './head3.js';
import { F } from './shape.js';
import { sstep, clamp, mix, noise3, smin, ell } from './sdf.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ---------------------------------------------------------------- the strands' texture (1024²)
// columns of 160 px: 0..3 hair from dense to thin, 4 beard; the column at the right: lashes (top), brow hairs (below)
const TN = 1024, COL = 160;
export function strandTexture() {
  if (typeof document === 'undefined') { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.needsUpdate = true; return t; }
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = TN; return [c, c.getContext('2d', { willReadFrequently: true })]; };
  const [, col] = mk(), [, al] = mk(), r = rng(4711);
  col.fillStyle = 'rgb(86,86,86)'; col.fillRect(0, 0, TN, TN); al.fillStyle = '#000'; al.fillRect(0, 0, TN, TN);
  const stroke = (pts, w, br, a = 1) => { for (const [g, st] of [[col, br], [al, a]]) { const k = Math.round(255 * st); g.strokeStyle = `rgb(${k},${k},${k})`; g.lineWidth = g === col ? w + 1.2 : w; g.lineCap = 'round'; g.beginPath(); g.moveTo(pts[0], pts[1]); g.bezierCurveTo(pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]); g.stroke(); } };
  const clip = (x, y, w, h, f) => { for (const g of [col, al]) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); } f(); for (const g of [col, al]) g.restore(); };
  [[190, 7, 1.5], [125, 6, 1.5], [75, 5, 1.4], [34, 4, 1.3]].forEach(([n, clumps, w0], c) => clip(c * COL + 2, 0, COL - 4, TN, () => {
    const cx = Array.from({ length: clumps }, (_, i) => COL * (0.14 + 0.72 * (i + 0.5 * r() + 0.25) / clumps)), cl = cx.map(() => 0.72 + 0.27 * r()), cs = cx.map(() => (r() - 0.5) * 34);
    for (let i = 0; i < n; i++) {
      const k = Math.floor(r() * clumps), x0 = COL * (0.5 + (r() - 0.5) * (0.55 + 0.4 * r())), x1 = cx[k] + (r() - 0.5) * 20 * (1 - 0.3 * r()), y0 = TN * 0.3 * r() * r(), y1 = TN * Math.min(0.99, cl[k] * (0.72 + 0.3 * r())), o = c * COL, dep = i / n;
      stroke([o + x0, y0, o + mix(x0, x1, 0.2) + cs[k] * 0.5 + (r() - 0.5) * 16, mix(y0, y1, 0.33), o + mix(x0, x1, 0.75) + cs[k] * -0.4 + (r() - 0.5) * 14, mix(y0, y1, 0.66), o + x1, y1], w0 * (0.8 + 0.6 * r()), 0.16 + 0.3 * dep + 0.5 * dep * r());
    }
  }));
  clip(4 * COL + 2, 0, COL - 4, TN, () => { for (let i = 0; i < 46; i++) { const x0 = COL * (0.5 + (r() - 0.5) * (0.5 + 0.42 * r())), x1 = x0 + (r() - 0.5) * 70, y0 = TN * 0.4 * r(), y1 = TN * (0.5 + 0.48 * r()), o = 4 * COL, b = (r() - 0.5) * 60; stroke([o + x0, y0, o + x0 + b, mix(y0, y1, 0.35), o + x1 - b * 0.7, mix(y0, y1, 0.7), o + x1, y1], 1.7 + 1.1 * r(), 0.2 + 0.28 * i / 46 + 0.5 * r() * i / 46); } });
  // lashes: one tile across is a whole lid, root at the bottom of the tile's y = 0
  clip(816, 0, 208, 200, () => { for (let i = 0; i < 52; i++) { const t = (i + r() * 0.7) / 52, x = 820 + 200 * t, l = 190 * (0.55 + 0.45 * r()) * (0.6 + 0.4 * Math.sin(Math.min(1, t * 1.25) * 2.6)), lean = (t - 0.35) * 34 + (r() - 0.5) * 14; stroke([x, 0, x + lean * 0.1, l * 0.4, x + lean * 0.5, l * 0.75, x + lean, l], 1.5, 0.12 + 0.1 * r()); } });
  clip(816, 210, 208, 800, () => { for (let i = 0; i < 17; i++) { const x = 826 + 186 * r(), y = 214 + 250 * r(), l = 330 + 380 * r(), b = (r() - 0.5) * 50; stroke([x, y, x + b, y + l * 0.35, x + b, y + l * 0.7, x + b * 0.2 + (r() - 0.5) * 24, y + l], 3.0, 0.2 + 0.5 * r()); } });
  const a = col.getImageData(0, 0, TN, TN).data, b = al.getImageData(0, 0, TN, TN).data, d = new Uint8Array(a.buffer.slice(0));
  for (let i = 0; i < TN * TN; i++) d[i * 4 + 3] = b[i * 4];
  const t = new THREE.DataTexture(d, TN, TN, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- the material
export function hairMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.42 });
  m.alphaToCoverage = true;
  // (the soft alpha only chooses the samples; the picture's own alpha stays 1, else the page would shine through)
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.ZeroFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneFactor;
  m.userData.hair = { value: new THREE.Color(0.06, 0.04, 0.025) };
  m.onBeforeCompile = function (sh) {
    sh.uniforms.uHair = this.userData.hair;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 strand;\nattribute vec3 tint;\nvarying vec3 vStrand;\nvarying vec3 vTint;')
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nvTint = tint; vec3 st = strand;\n#ifdef USE_SKINNING\nst = vec4( skinMatrix * vec4( st, 0.0 ) ).xyz;\n#endif\nvStrand = normalMatrix * st;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHair;\nvarying vec3 vStrand;\nvarying vec3 vTint;   // x: how deep it lies (0 at the root of the lowest layer .. 1), y: this band\'s own shade, z: 1 = black (lashes)\nfloat hairB;')
      .replace('#include <map_fragment>', `
  vec4 hs = texture2D( map, vMapUv );
  vec2 tp = vMapUv * ${TN}.0; vec2 ddx = dFdx( tp ), ddy = dFdy( tp ); float lod = max( 0.0, 0.5 * log2( max( dot( ddx, ddx ), dot( ddy, ddy ) ) ) );
  hs.a *= 1.0 + lod * 0.1 + 0.06 * max( 0.0, lod - 1.5 );                       // thin strands must not melt away in the smaller mips
  hs.a *= 1.0 - 0.3 * vTint.z;
  float fw = max( fwidth( hs.a ) * 1.3, 0.02 );
  diffuseColor.a = clamp( ( hs.a - 0.42 ) / fw + 0.5, 0.0, 1.0 ) ; if ( hs.a < 0.2 ) discard;
  hairB = hs.r;
  float dp = mix( 0.34, 1.0, vTint.x );
  vec3 hc = uHair * ( 0.45 + 1.5 * hs.r ) * ( 0.78 + 0.44 * vTint.y );
  hc = mix( hc, hc * vec3( 1.16, 0.98, 0.8 ), vTint.y * hs.r );
  diffuseColor.rgb = mix( hc * dp, vec3( 0.006, 0.004, 0.003 ), vTint.z );`)
      .replace('#include <alphatest_fragment>', 'if ( diffuseColor.a < 0.04 ) discard;')
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment + `
// a strand is a thin cylinder: its shine runs as a band across the hair (Kajiya, Kay / Marschner's two lobes: a clear
// one from the surface, a coloured one from inside, shifted along the strand)
float lobe( float th, float p ) { return pow( sqrt( max( 0.0, 1.0 - th * th ) ), p ); }
void RE_Direct_Hair( const in IncidentLight L, const in vec3 gp, const in vec3 N, const in vec3 V, const in vec3 gc, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 T = normalize( vStrand ); float nl = dot( N, L.direction );
  float df = saturate( ( nl + 0.28 ) / 1.28 ) * mix( 0.72, 1.0, sqrt( max( 0.0, 1.0 - pow2( dot( T, L.direction ) ) ) ) );
  reflectedLight.directDiffuse += df * L.color * material.diffuseColor * RECIPROCAL_PI;
  vec3 H = normalize( L.direction + V ); float sh = ( hairB - 0.4 ) * 0.22, vis = saturate( nl * 1.4 + 0.25 ) * vTint.x * ( 1.0 - vTint.z );
  float s1 = lobe( dot( normalize( T + N * ( sh - 0.1 ) ), H ), 90.0 ), s2 = lobe( dot( normalize( T + N * ( sh + 0.12 ) ), H ), 22.0 );
  reflectedLight.directSpecular += vis * L.color * ( s1 * 0.05 * hairB + s2 * 0.9 * material.diffuseColor * hairB );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Hair
`)
      .replace('#include <lights_fragment_end>', 'irradiance *= mix( 0.58, 1.0, vTint.x );\n#include <lights_fragment_end>');
  };
  return m;
}

// ---------------------------------------------------------------- growing
const e = 0.0008, G = [0, 0, 0];
// long hair lies over the ear: the body without its ears, and in their place a smooth mound the locks glide over (an ear itself folds them)
const overEar = (x, y, z) => smin(F(x, y, z), ell(Math.abs(x), y - HY, z - HZ, EAR_O[0] - 0.004, EAR_O[1] + 0.002, EAR_O[2] - 0.004, 0.017, 0.04, 0.03), 0.03);
const bare = (x, y, z) => headCore(Math.abs(x), y - HY, z - HZ);   // (with ears and lids switched off while growing)
function grad(f, x, y, z) { const d = f(x, y, z); G[0] = f(x + e, y, z) - d; G[1] = f(x, y + e, z) - d; G[2] = f(x, y, z + e) - d; const l = Math.hypot(G[0], G[1], G[2]) || 1; G[0] /= l; G[1] /= l; G[2] /= l; return d; }
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; return v; };
// a point of the skin in a direction from the middle of the head
function skinAt(dx, dy, dz) { let t = 0.13; for (let i = 0; i < 30; i++) { const d = bare(dx * t, HY - 0.03 + dy * t, HZ + 0.005 + dz * t); t -= d * 0.9; if (Math.abs(d) < 1e-5) break; } return [dx * t, HY - 0.03 + dy * t, HZ + 0.005 + dz * t]; }
// the hairline (as skin.js paints the cropped hair): > 0 inside
export function scalpAt(x, y, z) {
  const ax = Math.abs(x), hy = y - HY, hz = z - HZ, tb = sstep(0.02, -0.035, hz), g = (d, w) => Math.exp(-(d * d) / (w * w));
  const thr = mix(0.05 - 0.55 * (0.07 - hz) + 0.012 * g(ax - 0.04, 0.015) * sstep(0.03, 0.06, hz), -0.088, tb);
  return hy - thr + 0.003 * noise3(x * 90, y * 90, z * 90);
}

class Cards {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.strand = []; this.tint = []; this.idx = []; this.n = 0; }
  // pts: [[x, y, z, nx, ny, nz, depth]], width at each, texture column, shade
  add(pts, width, uv, shade, black = 0, round = 0.45) {
    const k = pts.length, b = this.n;
    for (let i = 0; i < k; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], c = pts[Math.min(k - 1, i + 1)], T = norm([c[0] - a[0], c[1] - a[1], c[2] - a[2]]); if (!(T[0] * T[0] + T[1] * T[1] + T[2] * T[2] > 0.5)) { T[0] = 0; T[1] = -1; T[2] = 0; }
      const S = norm([T[1] * p[5] - T[2] * p[4], T[2] * p[3] - T[0] * p[5], T[0] * p[4] - T[1] * p[3]]), w = width(i / (k - 1)) / 2 * WQ, v = mix(uv[1], uv[3], i / (k - 1));
      for (const s of [-1, 1]) { this.pos.push(p[0] + S[0] * w * s, p[1] + S[1] * w * s, p[2] + S[2] * w * s); this.nrm.push(...norm([p[3] + S[0] * s * round, p[4] + S[1] * s * round, p[5] + S[2] * s * round])); this.uv.push((s < 0 ? uv[0] : uv[2]) / TN, v / TN); this.strand.push(...T); this.tint.push(p[6], shade, black); this.n++; }
      if (i) { const q = b + i * 2; this.idx.push(q - 2, q - 1, q, q, q - 1, q + 1); }
    }
  }
}
const colUV = (c, flip, v1 = 1) => flip ? [(c + 1) * COL - 3, 2, c * COL + 3, TN * v1 - 2] : [c * COL + 3, 2, (c + 1) * COL - 3, TN * v1 - 2];

// one lock: from a root along a flow field; opt: length, steps, lift(t), dir(p, t) -> wanted direction, body: also keep off neck and shoulders
function lock(root, o) {
  const pts = [], st = o.len / (o.steps - 1); let [x, y, z] = root, dx = 0, dy = 0, dz = 0; const f = o.body ? (o.drape ? overEar : F) : bare;
  for (let i = 0; i < o.steps; i++) {
    const t = i / (o.steps - 1), h = o.lift(t); let d = grad(f, x, y, z), n = [G[0], G[1], G[2]];
    // over the skin by h: always pushed out, drawn in only as far as the lock still clings
    const cl = o.cling ? o.cling(t) : 1, k = d < h ? h - d : (h - d) * cl; x += n[0] * k; y += n[1] * k; z += n[2] * k;
    pts.push([x, y, z, n[0], n[1], n[2], o.deep(t)]);
    const D = o.dir(x, y, z, t); if (o.drape && y < HY - 0.12) { const k = sstep(HY - 0.12, HY - 0.165, y), fz = z - HZ > -0.065 ? 0.9 : -0.2; D[2] += fz * k; D[0] -= (x < 0 ? -1 : 1) * 0.9 * k * sstep(0.05, 0.09, Math.abs(x)); }   // (on the shoulder: over its front or down the back, not out along it)
    const dn = D[0] * n[0] + D[1] * n[1] + D[2] * n[2], on = d < h + 0.012 ? 1 : 0.0; norm(D);
    let v = [D[0] - n[0] * dn * on, D[1] - n[1] * dn * on, D[2] - n[2] * dn * on]; if (Math.hypot(v[0], v[1], v[2]) < 1e-3) v = i ? [dx, dy, dz] : [D[0], D[1], D[2]]; norm(v);  if (i) { const s = o.stiff || 0.35; v = norm([v[0] * (1 - s) + dx * s, v[1] * (1 - s) + dy * s, v[2] * (1 - s) + dz * s]); } [dx, dy, dz] = v;
    x += dx * st; y += dy * st; z += dz * st;
  }
  return pts;
}

// does a lock fold back on itself?
const kinked = p => { for (let i = 2; i < p.length; i++) { let c = 0, a = 0, b = 0; for (let j = 0; j < 3; j++) { const u = p[i - 1][j] - p[i - 2][j], v = p[i][j] - p[i - 1][j]; c += u * v; a += u * u; b += v * v; } if (c < 0.4 * Math.sqrt(a * b)) return true; } return false; };
// ... and where: the number of points before the fold
const kinkAt = p => { for (let i = 2; i < p.length; i++) { let c = 0, a = 0, b = 0; for (let j = 0; j < 3; j++) { const u = p[i - 1][j] - p[i - 2][j], v = p[i][j] - p[i - 1][j]; c += u * v; a += u * u; b += v * v; } if (c < 0.4 * Math.sqrt(a * b)) return i; } return p.length; };
const cutK = p => { p.length = Math.max(3, kinkAt(p)); return p; };

let Q = 1, WQ = 1;   // the far models: fewer, wider bands
function scalpRoots(n0, seed, test) { const n = Math.round(n0 * Q), r = rng(seed), out = []; for (let i = 0; i < n; i++) { const yy = 1 - 1.62 * (i + 0.5) / n, a = i * 2.39996 + r() * 0.5, s = Math.sqrt(Math.max(0, 1 - yy * yy)), p = skinAt(Math.cos(a) * s, yy, Math.sin(a) * s), v = scalpAt(...p), ax = Math.abs(p[0]), hy = p[1] - HY, hz = p[2] - HZ; if (v < 0 || (ax > 0.055 && hz < 0.012 && hz > -0.052 && hy < 0.008)) continue; if (test && !test(p, v)) continue; out.push([p, v, r]); } return out; }

// the edge of the hair: fine single locks in front of the thick ones, and the sideburns
function edge(C, len, dir, seed) {
  for (const [p, v, r] of scalpRoots(2600, seed, (q, w) => w < 0.0065 && q[2] > HZ - 0.02)) {
    const L = r(), pts = lock(p, { len: len * (0.5 + 0.5 * r()), steps: 5, lift: t => 0.0003 + (0.0012 + 0.003 * L) * Math.sin(Math.min(1, t * 1.8) * 1.57), deep: t => 0.45 + 0.5 * t * L, dir });
    C.add(pts, () => 0.009 + 0.004 * r(), colUV(r() < 0.6 ? 3 : 2, r() < 0.5), r());
  }
  const r = rng(seed + 1);
  for (const s of [1, -1]) for (let i = 0; i < 75 * Q; i++) {
    const hy = 0.04 - 0.078 * r(), hz = 0.011 + 0.021 * r() + 0.35 * Math.max(0, hy), a = [s * 0.07, hy + 0.03, hz - 0.005]; norm(a); const p = skinAt(...a), j = (r() - 0.5) * 0.4, L = r();
    C.add(lock(p, { len: 0.013 + 0.005 * r(), steps: 3, lift: t => 0.0003 + (0.001 + 0.0022 * L) * t, deep: t => 0.35 + 0.5 * L * t, dir: () => [0, -1, -0.45 + j] }), () => 0.0055 + 0.003 * r(), colUV(4, r() < 0.5), r());
  }
}
const STYLES = {
  // combed back from the forehead, to the nape
  swept(C) {
    edge(C, 0.055, (x, y, z) => { const sd = sstep(0.045, 0.07, Math.abs(x)); return [0, 0.15 - 0.4 * sd, -1]; }, 71);
    for (let L = 0; L < 3; L++) for (const [p, v, r] of scalpRoots([620, 520, 300][L], 11 + L * 7)) {
      const front = sstep(0.03, 0.0, v) * sstep(0.02, 0.05, p[2] - HZ), off = [0.0018, 0.0042, 0.0062][L] + 0.0016 * r(), len = (0.07 + 0.035 * r()) * (0.75 + 0.25 * sstep(0, 0.03, v)), j = (r() - 0.5) * 0.35, wv = r() * 6.3, up = 0.006 * sstep(-0.02, 0.06, p[2] - HZ) * sstep(0.03, 0.07, p[1] - HY);
      const pts = lock(p, { len, steps: 6, lift: t => 0.0006 + (off + up) * Math.sin(Math.min(1, t * 2.4) * 1.57) * (t > 0.8 ? 1 - (t - 0.8) * 1.5 : 1), deep: t => [0.25, 0.6, 0.9][L] * (0.55 + 0.45 * t) + 0.1 * front,
        dir: (x, y, z, t) => { const hz = z - HZ, b = sstep(-0.02, -0.085, hz), sd = sstep(0.045, 0.07, Math.abs(x)); return [x * -1.2 * b + j * 0.5 + 0.1 * Math.sin(wv + t * 5), mix(0.15 - 0.55 * sd, -1, b), mix(-1, -0.2, b) ]; } });
      C.add(pts, t => (0.017 + 0.005 * r()) * (0.75 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.2))) * (1 - 0.45 * front), colUV(Math.min(3, L + (r() < 0.3 ? 1 : 0) + (front > 0.5 ? 1 : 0)), r() < 0.5), r());
    }
  },
  // short and rough
  short(C) {
    edge(C, 0.02, (x, y, z) => { const sd = sstep(0.045, 0.065, Math.abs(x)); return [x * 3, -0.7, 0.5 - 1.1 * sd]; }, 73);
    for (let L = 0; L < 3; L++) for (const [p, v, r] of scalpRoots([620, 560, 420][L], 31 + L * 5)) {
      const hz0 = p[2] - HZ, side = sstep(0.04, 0.072, Math.abs(p[0])) , low = sstep(0.045, -0.04, p[1] - HY), len = (0.034 + 0.018 * r()) * (1 - 0.5 * Math.max(side, low)), j = (r() - 0.5) * 1.5, jz = (r() - 0.5) * 0.9;
      const lf = (0.004 + 0.0035 * L + 0.004 * r()) * (1 - 0.65 * Math.max(side, low));
      const pts = lock(p, { len, steps: 4, lift: t => 0.0005 + lf * Math.sin(t * 2.0), deep: t => [0.2, 0.5, 0.75][L] * (0.5 + 0.5 * t) + 0.22 * t * (L / 2),
        dir: (x, y, z) => { const f = sstep(-0.05, 0.02, z - HZ), sd = sstep(0.05, 0.072, Math.abs(x)); return [j * (1 - 0.6 * sd) + x * 3, mix(-1, -0.45 * sd, f), mix(-0.25, 0.75, f) * (1 - 0.8 * sd) + jz * 0.6]; } });
      C.add(pts, () => 0.0125 + 0.004 * r(), colUV(Math.min(3, (L ? 1 : 0) + (r() < 0.4 ? 1 : 0) + (v < 0.006 ? 1 : 0)), r() < 0.5, 0.95), r());
    }
  },
  // long, parted in the middle, to the shoulders
  long(C) {
    edge(C, 0.06, (x, y, z) => { const k = sstep(0.045, 0.075, Math.abs(x)); return [(x < 0 ? -1 : 1) * (1 - k), -0.5 - 0.8 * k, -0.8 + 0.5 * k]; }, 75);
    { const r = rng(5); for (const s of [1, -1]) for (let i = 0; i < 112 * Q; i++) { const a = 0.75 + 1.75 * (i + r()) / 112 / Q, bk = sstep(1.85, 2.2, a), p = skinAt(...norm([s * (0.006 + 0.012 * r()), Math.sin(a), Math.cos(a)])); if (scalpAt(...p) < 0) continue; const w = r() * 6, L = r();   // along the parting
      C.add(cutK(lock(p, { len: 0.2 + 0.08 * r(), steps: 10, body: true, drape: true, lift: t => 0.0004 + (0.003 + 0.006 * L) * Math.sin(Math.min(1, t * 2.2) * 1.57), deep: t => 0.5 + 0.45 * t * (0.5 + 0.5 * L), stiff: 0.25, dir: (x, y, z, t) => { const dn = Math.max(sstep(0.075, 0.02, y - HY), sstep(0.06, 0.082, Math.abs(x))); return [s * (1.2 * (1 - dn) * (1 - 0.8 * bk) - 0.35 * sstep(0.084, 0.1, Math.abs(x))) + 0.1 * Math.sin(w + t * 6), -0.2 - 1.3 * dn, -0.55 * (1 - 0.7 * dn) - 0.85 * sstep(0.045, 0.075, Math.abs(x)) * sstep(-0.01, 0.05, z - HZ)]; } })), () => 0.015 + 0.006 * r(), colUV(r() < 0.5 ? 1 : 2, r() < 0.5), 0.3 + 0.4 * r()); } }
    for (let L = 0; L < 3; L++) for (const [p, v, r] of scalpRoots([420, 360, 220][L], 51 + L * 9, (q, vv) => q[1] - HY > -0.05)) {
      const sx = p[0] < 0 ? -1 : 1, hi = sstep(0.0, 0.08, p[1] - HY), len = (0.27 + 0.1 * hi) * (0.85 + 0.3 * r()), off = [0.002, 0.0055, 0.0085][L] + 0.002 * r(), w = r() * 6.3, j = (r() - 0.5) * 0.25;
      const O = { len, steps: 13, body: true, drape: true, stiff: 0.25, cling: t => 0.75 - 0.45 * sstep(0.4, 0.8, t), lift: t => 0.0005 + (off + 0.006 * sstep(0.3, 0.7, t)) * Math.min(1, t * 5), deep: t => [0.25, 0.6, 0.92][L] * (0.6 + 0.4 * t),
        dir: (x, y, z, t) => { const X = Math.abs(x), dn = Math.max(sstep(0.075, 0.01, y - HY), sstep(0.06, 0.084, X), sstep(-0.085, -0.11, z - HZ)), back = sstep(0.06, -0.03, z - HZ); return [sx * ((1 - dn) * 0.9 * (1 - 0.8 * sstep(-0.015, -0.055, z - HZ)) - 0.4 * sstep(0.086, 0.102, X)) + 0.12 * Math.sin(w + t * 7) + j * dn, -0.35 - 1.2 * dn, (1 - dn) * mix(-0.75, -0.6, back) - 0.8 * dn * sstep(-0.01, 0.06, z - HZ) + 0.08 * Math.cos(w + t * 6)]; } };
      let pts = lock(p, O);
      // a lock that folds back is cut there, not dropped (no bald spot)
      { const nk = kinkAt(pts); if (nk < 3) continue; pts.length = nk; }
      C.add(pts, t => (0.018 + 0.006 * r()) * (0.7 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.1))), colUV(Math.min(3, L + (r() < 0.35 ? 1 : 0) + (v < 0.008 ? 1 : 0)), r() < 0.5), 0.3 + 0.4 * r());
    }
  },
};
// where a beard grows: 0..1
function beardAt(x, y, z) {
  const ax = Math.abs(x), hy = y - HY, hz = z - HZ;
  const jaw = sstep(-0.062, -0.086, hy - 0.22 * (hz - 0.07)) * sstep(-0.02, 0.02, hz) * sstep(-0.152, -0.134, hy - 0.1 * hz);
  const side = sstep(0.038, 0.03, hz) * sstep(0.008, 0.016, hz) * sstep(0.0, -0.02, hy) * sstep(-0.1, -0.08, hy) * sstep(0.05, 0.058, ax);
  const lip = sstep(0.036, 0.026, ax) * sstep(-0.0725, -0.0775, hy) * sstep(0.07, 0.08, hz), red = hy - mouthLine(ax);
  const mouth = ax < MOUTH_W + 0.002 && red < lipTop(ax) + 0.0012 && red > -0.0125 && hz > 0.065 ? 0 : 1;
  return { all: Math.max(jaw, side, lip) * mouth, lip: lip * mouth * (hy > -0.088 ? 1 : 0), chin: sstep(0.04, 0.026, ax) * sstep(0.035, 0.05, hz) * mouth };
}
function beard(C, kind) {
  const LEN = { full: 0.026, goatee: 0.03, short: 0.0085 }[kind], S = kind === 'short', r = rng(91), N = Math.round({ full: 11000, goatee: 11000, short: 15000 }[kind] * Q);
  for (let i = 0; i < N; i++) {
    const yy = 0.1 - 1.04 * (i + 0.5) / N, a = i * 2.39996 + r() * 0.6, s = Math.sqrt(Math.max(0, 1 - yy * yy)), d = [Math.cos(a) * s, yy, Math.sin(a) * s]; if (d[2] < -0.1) continue;
    const p = skinAt(...d), m = beardAt(...p), w = kind === 'goatee' ? Math.max(m.lip, m.chin) * m.all : m.all; if (w < 0.15 + (S ? 0.75 : 0.5) * r()) continue;
    const hz = p[2] - HZ, hy = p[1] - HY, ch = sstep(0.03, 0.07, hz) * sstep(-0.09, -0.12, hy), len = LEN * (0.65 + 0.5 * r()) * (m.lip > 0.3 ? 0.62 : 0.55 + 0.75 * ch) * (0.5 + 0.5 * w), sx = p[0] < 0 ? -1 : 1, j = (r() - 0.5) * 0.7, lp = m.lip > 0.3 ? 1 : 0, L = r();
    const pts = lock(p, { len, steps: S ? 3 : 4, stiff: 0.2, cling: () => 0.35, lift: t => 0.0003 + (0.2 + 0.22 * L * (1 - 0.5 * lp)) * len * t * (1 + 0.5 * ch), deep: t => (0.25 + 0.5 * L) * (0.45 + 0.55 * t) + 0.25 * t,
      dir: (x) => lp ? [sx * (0.25 + 22 * Math.abs(x)) + j * 0.4, -1, 0.1] : [x * -4 * ch + j, -1, 0.12 + 0.5 * ch] });
    if (S) C.add(pts, () => 0.0026 + 0.001 * r(), r() < 0.5 ? [826, 214, 1010, 1000] : [1010, 214, 826, 1000], 0.2 + 0.6 * r());   // close-cropped: single hairs, the skin shows through
    else C.add(pts, t => (0.0034 + 0.0022 * r()) * (1 - 0.25 * t), L > 0.45 ? (r() < 0.5 ? [826, 214, 1010, 1000] : [1010, 214, 826, 1000]) : colUV(4, r() < 0.5), r());
  }
}
function brows(C) {
  const r = rng(17), A = [0.0115, -0.007], B = [0.036, 0.0045], D = [0.0555, -0.0064];
  for (const s of [1, -1]) for (let i = 0; i < Math.max(9, 40 * Q); i++) {
    const t = (i + r()) / Math.max(9, 40 * Q), q = 1 - t, x = q * q * A[0] + 2 * q * t * B[0] + t * t * D[0], y = q * q * A[1] + 2 * q * t * B[1] + t * t * D[1] + (r() - 0.5) * 0.0015 * (1 - 0.6 * t);
    let z = 0.1; for (let k = 0; k < 30; k++) z -= headCore(x, y, z) * 0.8;
    const ang = 0.95 - 1.3 * Math.min(1, t * 1.3) + (r() - 0.5) * 0.2, len = 0.0052 * (1 - 0.3 * t) * (0.8 + 0.4 * r());
    const pts = lock([s * x, y + HY, z + HZ], { len, steps: 3, lift: k => 0.0002 + 0.0008 * Math.sin(k * 2.2), deep: k => 0.5 + 0.4 * k, dir: () => [s * Math.cos(ang), Math.sin(ang), -0.35 * t] });
    C.add(pts, () => 0.0022, r() < 0.5 ? [826, 214, 1010, 1000] : [1010, 214, 826, 1000], 0.25 + 0.4 * r());
  }
}
function lashes(C, line) {   // line: the lid's edge (lids.js), first half = the upper lid from the inner to the outer corner
  const up = line.filter(p => p.up && p.t > -0.93), lo = line.filter(p => !p.up && p.t > -0.5 && p.t < 0.97);
  for (const s of [1, -1]) for (const [ps, len, dy] of [[up, 0.0094, 1], [lo, 0.0024, -1]]) {
    const b = C.n;
    ps.forEach((p, i) => {
      const t = (p.t + 1) / 2, hx = p.x, hy = p.y, rr = 0.0143 ** 2 - (hx - 0.0322) ** 2 - (hy + 0.0245) ** 2, z = 0.0608 + Math.sqrt(Math.max(1e-6, rr)) - 0.0002, out = [(p.t + 0.1) * 0.55, dy > 0 ? 0.3 : -0.45, dy > 0 ? 0.85 : 0.7]; norm(out);
      for (let k = 0; k < 3; k++) { const l = len * (0.75 + 0.35 * t) * k / 2, cu = dy * 0.0026 * (k / 2) ** 2 * (len / 0.0088); C.pos.push(s * (hx + out[0] * l), hy + HY + out[1] * l + cu, z + HZ + out[2] * l); C.nrm.push(s * out[0], 0.5 * dy, 0.8); C.uv.push((820 + 200 * t) / TN, (2 + 92 * k) / TN); C.strand.push(s * out[0], out[1], out[2]); C.tint.push(0.8, 0.5, 1); C.n++; }
      if (i) for (let k = 0; k < 2; k++) { const q = b + i * 3 + k; C.idx.push(q - 3, q - 2, q, q, q - 2, q + 1); }
    });
  }
}
/** one person's hair geometry: {pos, nrm, uv, strand, tint, idx}; made once per pair of styles */
const made = {}, parts = {};
const F32 = a => Float32Array.from(a);
// one part of a person's hair ('face': lashes and brows, 's:<style>', 'b:<beard>') at one stage of detail, grown once
function part(name, lidLine, lod) {
  const key = name + '|' + lod; if (parts[key]) return parts[key];
  Q = [1, 0.36, 0.13][lod]; WQ = [1, 1.55, 2.5][lod];
  setEar(false); setLids(false); setEar3(false);
  const C = new Cards();
  if (name === 'face') { if (lod < 2) lashes(C, lidLine); brows(C); } else if (name[0] === 's') STYLES[name.slice(2)](C); else beard(C, name.slice(2));
  setEar(true); setLids(true); setEar3(true);
  return parts[key] = { n: C.n, pos: F32(C.pos), nrm: F32(C.nrm), uv: F32(C.uv), strand: F32(C.strand), tint: F32(C.tint), idx: Uint32Array.from(C.idx) };
}
const partsOf = (style, beardKind) => ['face', ...(STYLES[style] ? ['s:' + style] : []), ...(beardKind && beardKind !== 'stubble' ? ['b:' + beardKind] : [])];
export function growHair(style, beardKind, lidLine, lod = 0) {
  const key = style + '|' + beardKind + '|' + lod; if (made[key]) return made[key];
  const list = partsOf(style, beardKind).map(p => part(p, lidLine, lod)), n = list.reduce((t, p) => t + p.n, 0), out = { n };
  for (const f of ['pos', 'nrm', 'uv', 'strand', 'tint']) { const a = out[f] = new Float32Array(list.reduce((t, p) => t + p[f].length, 0)); let o = 0; for (const p of list) { a.set(p[f], o); o += p[f].length; } }
  { const a = out.idx = new Uint32Array(list.reduce((t, p) => t + p.idx.length, 0)); let o = 0, b = 0; for (const p of list) { for (let i = 0; i < p.idx.length; i++) a[o + i] = p.idx[i] + b; o += p.idx.length; b += p.n; } }
  // (parts grown by the worker bring what fit() needs: model.js)
  if (list.every(p => p.fit)) { out.fit = { si: new Uint16Array(n * 4), sw: new Float32Array(n * 4), nr: new Float32Array(n * 3) }; let b = 0; for (const p of list) { out.fit.si.set(p.fit.si, b * 4); out.fit.sw.set(p.fit.sw, b * 4); out.fit.nr.set(p.fit.nr, b * 3); b += p.n; } }
  return made[key] = out;
}
/** the parts of this hair and beard that are not grown yet (in all three stages) */
export function hairMissing(style, beardKind) { return partsOf(style, beardKind).filter(p => ![0, 1, 2].every(l => parts[p + '|' + l])); }
/** grow these parts in all three stages -> what hairRestore() takes (the worker's part) */
export function growParts(names, lidLine) { const out = {}; for (const p of names) for (const l of [0, 1, 2]) out[p + '|' + l] = part(p, lidLine, l); return out; }
export function hairRestore(o) { for (const k in o) if (!parts[k] && o[k] && o[k].pos) parts[k] = o[k]; }
export const hairStore = () => parts;
export const HAIR_STYLES = Object.keys(STYLES), BEARDS = ['short', 'full', 'goatee'];
