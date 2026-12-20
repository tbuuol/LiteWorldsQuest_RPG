// What Blockshire is built of, wholly from code: no pictures. Each material is a small piece of GLSL that says, for a
// point of one repeat, how high the surface stands there (in metres) and what colour it has; the graphics card paints
// it once into two canvases (colour, and the normals reckoned from the heights). Every pattern repeats without a seam.
// The grain of wood, the straws of thatch and the furrows of bark run along v; courses of stone and rows of shingles
// along u (as the pictures of content/core/assets/building do, so build.js's geometry fits both).
// The canvases are ordinary pictures to three.js: atlas.js joins them like any other.
import * as THREE from 'three';
import { tinted } from './build.js';

const SIZE = 1024;

const COMMON = `#version 300 es
precision highp float;
uniform int uMode;      // 0: colour, 1: normal
uniform float uPx;      // one pixel in uv
uniform float uBump;    // 1 / the metres one repeat covers
out vec4 o;
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// a whole number within its period (the card's own mod() may be one off at the period itself)
vec2 wrap(vec2 i, vec2 per) { return floor(mod(i + .5, per)); }
float wrap(float i, float per) { return floor(mod(i + .5, per)); }
// value noise that repeats after per (whole numbers)
float vn(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h1(wrap(i, per)), h1(wrap(i + vec2(1, 0), per)), f.x), mix(h1(wrap(i + vec2(0, 1), per)), h1(wrap(i + vec2(1, 1), per)), f.x), f.y);
}
float fbm(vec2 p, vec2 per, int n) { float s = 0., a = .5; for (int i = 0; i < n; i++) { s += a * vn(p, per); p = p * 2. + 17.; per *= 2.; a *= .5; } return s; }
// cells: (distance to the nearest point, to the second, the nearest's own number)
vec3 vor(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p); float d1 = 9., d2 = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), c = wrap(i + g, per), r = g + h2(c) - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = h1(c + 7.3); } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
float sat(float x) { return clamp(x, 0., 1.); }
// wood along v: (the year rings 0..1, the fibres 0..1). p.x across the grain, repeating after px; p.y in repeats
vec2 wood(vec2 p, float px, float seed) {
  float slow = fbm(vec2(p.x + seed * 13., p.y), vec2(px, 1.), 3), wave = fbm(vec2(p.x * 3. + seed * 3., p.y * 2.), vec2(px * 3., 2.), 3);
  float rings = .5 + .5 * sin((p.x * 9. + slow * 2.6 + wave * .7) * 6.2832);
  float fibre = .45 * vn(vec2(p.x * 90. + seed * 31., p.y * 3.), vec2(px * 90., 3.)) + .35 * vn(vec2(p.x * 260. + seed * 7., p.y * 8.), vec2(px * 260., 8.)) + .2 * vn(vec2(p.x * 40. + seed, p.y * 1.), vec2(px * 40., 1.));
  return vec2(rings * rings * (3. - 2. * rings), fibre);
}
vec4 mat(vec2 uv);
void main() {
  vec2 uv = gl_FragCoord.xy * uPx; vec4 m = mat(uv);
  if (uMode == 0) o = vec4(pow(clamp(m.rgb, 0., 1.), vec3(1. / 2.2)), 1.);
  else {
    float e = uPx, hx = mat(uv + vec2(e, 0)).a - mat(uv - vec2(e, 0)).a, hy = mat(uv + vec2(0, e)).a - mat(uv - vec2(0, e)).a;
    o = vec4(normalize(vec3(-hx * uBump, -hy * uBump, 2. * e)) * .5 + .5, 1.);
  }
}
`;

// each: [metres one repeat covers, roughness, GLSL of mat(uv) -> (colour, height in metres)]
const KINDS = {
  // sawn boards, weathered: eight to a repeat, each its own tree; gaps, checks, knots, a butt joint here and there
  planks: [1.4, 0.86, `vec4 mat(vec2 uv) {
    float bx = uv.x * 8., id = floor(bx), fx = fract(bx), rb = h1(vec2(id, 3.)), rc = h1(vec2(id, 11.)), rd = h1(vec2(id, 23.));
    vec2 w = wood(vec2(fx * .55 + rb * 9., uv.y + rb * 7.), 4096., id);
    float edge = min(fx, 1. - fx), gap = smoothstep(0., .028, edge);
    float jv = fract(uv.y + rc), joint = (rc > .45 ? smoothstep(.004, .0, abs(jv - .5)) : 0.);
    vec3 k = vor(vec2(fx * 1.3 + id * 3.7, (uv.y + rb) * 2.), vec2(4096., 2.));
    float knot = k.z > .86 ? smoothstep(.13, .03, k.x) : 0.;
    float ring = mix(w.x, .5 + .5 * sin(k.x * 110.), knot);
    float cl = abs(vn(vec2(fx * 7. + id * 5., (uv.y + rb) * 2.), vec2(4096., 2.)) - .5), check = smoothstep(.012, .0, cl) * smoothstep(.45, .7, fbm(uv * vec2(3., 2.) + rd * 4., vec2(3., 2.), 3));
    float pore = smoothstep(.62, .9, vn(vec2(fx * 60. + id * 9., uv.y * 40.), vec2(4096., 40.)));
    float grey = sat(fbm(uv * vec2(3., 2.) + rb * 3., vec2(3., 2.), 4) * 1.5 - .3 + (1. - smoothstep(0., .2, edge)) * .25 + (rd - .5) * .5);
    vec3 c = mix(vec3(.23, .14, .075), vec3(.47, .33, .19), .15 + .6 * rb + .25 * w.y) * mix(vec3(1.08, .96, .9), vec3(.95, 1., 1.04), rd);
    c *= .66 + .34 * ring; c *= .9 + .2 * w.y; c *= 1. - .22 * pore;
    c = mix(c, vec3(.41, .39, .35) * (.62 + .5 * w.y) * (.8 + .2 * ring), grey * .7);
    c *= 1. - .6 * knot - .65 * check; c *= mix(.2, 1., gap) * (1. - .75 * joint);
    float h = .0011 * w.y + .0006 * ring - .0003 * pore - .0018 * check - .007 * (1. - gap) - .004 * joint + .0015 * knot + .0025 * (rb - .5) - .0015 * (1. - smoothstep(0., .5, edge));
    return vec4(c, h);
  }`],
  // hewn beams and logs: one long grain, the adze's facets, deep checks, darker where the weather sat
  timber: [1.6, 0.88, `vec4 mat(vec2 uv) {
    vec2 w = wood(vec2(uv.x * 3., uv.y), 3., 3.);
    vec3 f = vor(vec2(uv.x * 5., uv.y * 3.), vec2(5., 3.));
    float facet = (f.z - .5) * smoothstep(0., .3, f.y - f.x);
    float cl = abs(vn(vec2(uv.x * 26., uv.y * 2.), vec2(26., 2.)) - .5), check = smoothstep(.02, .0, cl) * smoothstep(.42, .62, fbm(uv * vec2(4., 2.) + 3., vec2(4., 2.), 3));
    float pore = smoothstep(.6, .9, vn(vec2(uv.x * 190., uv.y * 34.), vec2(190., 34.)));
    float weather = fbm(uv * vec2(4., 2.), vec2(4., 2.), 5), stain = fbm(vec2(uv.x * 9., uv.y * 2.) + 7., vec2(9., 2.), 4);
    vec3 c = mix(vec3(.17, .10, .055), vec3(.41, .28, .16), .12 + .5 * w.y + .3 * stain);
    c *= .64 + .36 * w.x; c *= 1. - .25 * pore;
    c = mix(c, vec3(.36, .34, .31) * (.6 + .55 * w.y), sat(weather * 1.9 - .85) * .65);
    c *= 1. - .7 * check; c *= .92 + .22 * facet;
    float h = .0013 * w.y + .0007 * w.x - .0004 * pore - .005 * check + .0035 * facet + .002 * weather;
    return vec4(c, h);
  }`],
  // the bark of a trunk: ridges and furrows running up it, lichen grey on the ridges, a breath of moss in the furrows
  bark: [1.2, 0.96, `vec4 mat(vec2 uv) {
    vec2 q = vec2(uv.x * 18. + 2.4 * fbm(uv * vec2(4., 2.), vec2(4., 2.), 3) + .5 * fbm(uv * vec2(9., 14.), vec2(9., 14.), 2), uv.y * 2.);
    vec3 v = vor(q, vec2(18., 2.));
    float e = v.y - v.x, furrow = smoothstep(.26, .02, e), plate = smoothstep(.05, .6, e);
    float flake = fbm(vec2(uv.x * 30., uv.y * 55.) + v.z * 9., vec2(30., 55.), 4), fine = fbm(vec2(uv.x * 140., uv.y * 30.), vec2(140., 30.), 3);
    float cross = smoothstep(.55, .62, vn(vec2(uv.x * 9. + v.z * 5., uv.y * 26.), vec2(9., 26.))) * plate;
    vec3 c = mix(vec3(.17, .14, .115), vec3(.37, .34, .30), .25 * v.z + .55 * flake + .2 * fine);
    c = mix(c, vec3(.045, .035, .03), furrow); c *= 1. - .45 * cross;
    c = mix(c, vec3(.20, .24, .10), furrow * sat(fbm(uv * vec2(3., 3.), vec2(3.), 3) * 3. - 1.7) * .5);
    c = mix(c, vec3(.47, .49, .44), (1. - furrow) * sat(fbm(uv * 7. + 3., vec2(7.), 3) * 4. - 2.7) * .5);
    float h = .013 * plate + .004 * flake * plate + .0015 * fine - .003 * cross;
    return vec4(c, h);
  }`],
  // straw laid in courses: thousands of stalks down the slope, each course's ragged butts over the one below
  thatch: [2.0, 1.0, `vec4 mat(vec2 uv) {
    float rows = 4., ry = uv.y * rows, lift = .07 * vn(vec2(uv.x * 46., floor(ry)), vec2(46., rows)) + .05 * vn(vec2(uv.x * 190., floor(ry) * 16. + 8.), vec2(190., 64.));
    float t = fract(ry - lift), row = wrap(floor(ry - lift), rows);
    float s1 = vn(vec2(uv.x * 420. + row * 17., uv.y * 3.), vec2(420., 3.)), s2 = vn(vec2(uv.x * 170. + row * 5., uv.y * 2. + 3.), vec2(170., 2.)), s3 = vn(vec2(uv.x * 800., uv.y * 11.), vec2(800., 11.));
    float straw = .45 * s1 + .3 * s2 + .25 * s3, butt = smoothstep(.0, .16, t), over = smoothstep(1., .8, t);
    float age = fbm(uv * vec2(3., 2.), vec2(3., 2.), 4), band = vn(vec2(uv.x * 5., uv.y * 2.) + 3., vec2(5., 2.));
    vec3 c = mix(vec3(.30, .24, .14), vec3(.74, .62, .36), straw * straw * (3. - 2. * straw));
    c = mix(c, vec3(.40, .37, .30) * (.55 + .85 * straw), sat(age * 1.6 - .45) * .8); c *= .88 + .24 * band;
    c *= mix(.5, 1., butt) * mix(.8, 1., over); c *= 1. - .35 * smoothstep(.75, .95, s3) * (1. - butt * .5);
    float h = .03 * (1. - t) * butt + .008 * straw + .003 * s3;
    return vec4(c, h);
  }`],
  // field stones laid in rough courses in lime mortar: every stone its own size, tint and face; lichen on some
  stone: [1.6, 0.9, `vec4 mat(vec2 uv) {
    float rows = 6., vy = uv.y * rows + .3 * (vn(uv * vec2(3., 6.), vec2(3., 6.)) - .5), row = wrap(floor(vy), rows), fy = fract(vy);
    float n = 3. + floor(h1(vec2(row, 5.)) * 4.), sx = uv.x * n + h1(vec2(row, 9.)) + .12 * (vn(uv * vec2(5., 12.), vec2(5., 12.)) - .5), id = wrap(floor(sx), n), fx = fract(sx);
    vec2 cell = vec2(id, row * 7. + 1.); float r1 = h1(cell), r2 = h1(cell + 3.1), r3 = h1(cell + 6.7), r4 = h1(cell + 9.2);
    vec2 asp = vec2(rows / n, 1.), lo = vec2(.02 + .05 * r1, .03 + .14 * r2 * r2), hi = vec2(.98 - .05 * r3, .97 - .14 * r4 * r4);
    vec2 p = vec2(fx, fy), ctr = (lo + hi) * .5, half_ = (hi - lo) * .5, dd = (abs(p - ctr) - half_) * asp;
    float wob = .10 * (fbm(uv * vec2(11., 11.) + r1 * 3., vec2(11.), 3) - .5) + .035 * (fbm(uv * vec2(50., 50.), vec2(50.), 2) - .5);
    float rad = .12 + .12 * r2, d = length(max(dd + rad, 0.)) + min(max(dd.x, dd.y) + rad, 0.) - rad + wob;   // < 0 inside the stone
    float inside = smoothstep(.015, -.03, d), dome = smoothstep(0., -.25, d);
    float grainS = fbm(uv * vec2(70., 70.) + r1 * 9., vec2(70.), 4), big = fbm(uv * vec2(10., 10.) + r2 * 5., vec2(10.), 3), chip = fbm(uv * 24. + r3 * 7., vec2(24.), 3);
    vec3 tone = r3 < .4 ? vec3(.42, .40, .37) : r3 < .75 ? vec3(.47, .41, .33) : r3 < .9 ? vec3(.33, .33, .34) : vec3(.50, .44, .32);
    vec3 cs = tone * (.6 + .5 * r4) * (.72 + .56 * grainS) * (.8 + .4 * big);
    cs = mix(cs, vec3(.52, .52, .36), step(.8, r1) * sat(fbm(uv * 14. + r2, vec2(14.), 3) * 3. - 1.3) * .5);
    cs = mix(cs, vec3(.25, .30, .14), sat(fbm(uv * 5. + 1., vec2(5.), 3) * 3. - 1.9) * .35);
    float sand = fbm(uv * 200., vec2(200.), 3);
    vec3 cm = vec3(.47, .42, .33) * (.65 + .5 * sand) * (.8 + .2 * big);
    vec3 c = mix(cm, cs, inside) * mix(.5, 1., smoothstep(.06, -.07, d));
    float h = inside * (.006 + .014 * dome + .005 * grainS + .008 * (r2 - .5) * dome + .006 * (chip - .5) * dome) + (1. - inside) * (.0025 * sand);
    return vec4(c, h);
  }`],
  // clay daub under a lime wash: the trowel's sweep, fine sand, hair cracks, the weather's streaks
  plaster: [2.0, 0.95, `vec4 mat(vec2 uv) {
    float sweep = fbm(uv * vec2(4., 9.) + 2. * fbm(uv * 3., vec2(3.), 3), vec2(4., 9.), 4), sand = fbm(uv * 220., vec2(220.), 3), cloud = fbm(uv * 3., vec2(3.), 5);
    vec3 v = vor(uv * 5. + .6 * fbm(uv * 8., vec2(8.), 3), vec2(5.));
    float crack = smoothstep(.02, .0, v.y - v.x) * smoothstep(.52, .66, fbm(uv * 2. + 5., vec2(2.), 3));
    float patch_ = sat(fbm(uv * 5. + 11., vec2(5.), 4) * 2.2 - 1.1);
    float streak = sat(fbm(vec2(uv.x * 22., uv.y * 2.), vec2(22., 2.), 4) * 1.8 - .8);
    vec3 c = mix(vec3(.62, .55, .43), vec3(.80, .75, .64), .35 + .65 * cloud);
    c *= .93 + .14 * sand; c = mix(c, vec3(.44, .39, .30), streak * .45); c = mix(c, vec3(.58, .50, .38), patch_ * .5); c *= 1. - .55 * crack; c *= .94 + .1 * sweep;
    float h = .0035 * sweep + .0007 * sand - .0025 * crack + .002 * cloud;
    return vec4(c, h);
  }`],
  // split wooden shingles: rows along u, each shingle's butt over the row below; silvered by the weather
  shingle: [1.6, 0.9, `vec4 mat(vec2 uv) {
    float rows = 8., ry = uv.y * rows, row = wrap(floor(ry), rows), t = fract(ry);
    float n = 10., sx = uv.x * n + .5 * mod(row, 2.) + .35 * h1(vec2(row, 2.)), id = wrap(floor(sx), n), fx = fract(sx);
    vec2 cell = vec2(id, row * 5. + 2.); float r1 = h1(cell), r2 = h1(cell + 4.4);
    float drop = .16 * r1, tt = t - drop;                                       // (each butt ends a little higher or lower)
    float gap = smoothstep(0., .05, min(fx, 1. - fx)), butt = smoothstep(.0, .07, tt + .02);
    vec2 w = wood(vec2(fx * .7 + r1 * 9., uv.y * 2. + r2 * 5.), 4096., id + row * 3.);
    float age = fbm(uv * vec2(4., 5.) + r2, vec2(4., 5.), 4);
    vec3 c = mix(vec3(.26, .19, .12), vec3(.44, .36, .26), .3 + .5 * r2 + .2 * w.y);
    c = mix(c, vec3(.44, .43, .40) * (.7 + .4 * w.y), sat(.35 + age * 1.1 - r1 * .5)); c *= .8 + .2 * w.x;
    c = mix(c, vec3(.20, .25, .10), sat(age * 2.6 - 1.7) * .45 * (1. - t));
    c *= mix(.22, 1., gap) * mix(.3, 1., butt) * mix(.78, 1., smoothstep(1., .75, t));
    float h = (.016 * (1. - t) + .0012 * w.y + .003 * (r2 - .5)) * butt * mix(.55, 1., gap) - .004 * (1. - gap);
    return vec4(c, h);
  }`],
  // cloth: a plain weave of spun thread, a little uneven; dyed by the material's colour
  weave: [0.5, 1.0, `vec4 mat(vec2 uv) {
    float F = 120., X = uv.x * F, Y = uv.y * F, ix = floor(X), iy = floor(Y);
    float over = mod(ix + iy, 2.), thick = .8 + .4 * vn(vec2(ix, uv.y * 9.), vec2(F, 9.)), thick2 = .8 + .4 * vn(vec2(uv.x * 9., iy), vec2(9., F));
    float a = sin(fract(X) * 3.1416) * thick, b = sin(fract(Y) * 3.1416) * thick2, t = over > .5 ? a : b, u = over > .5 ? b : a;
    float slub = fbm(uv * vec2(6., 40.), vec2(6., 40.), 3), cloud = fbm(uv * 4., vec2(4.), 4);
    vec3 c = vec3(.80, .78, .73) * (.62 + .38 * t) * (.9 + .2 * cloud) * (.93 + .14 * slub);
    float h = .00045 * t + .00015 * u + .0002 * slub;
    return vec4(c, h);
  }`],
};

let made = null;
/** the textures of every kind: { name: { color: canvas, normal: canvas, meters, roughness } }, or null where the card cannot */
function paintAll() {
  if (made !== null) return made || null;
  made = false;
  try {
    const cv = document.createElement('canvas'); cv.width = cv.height = SIZE;
    const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false, depth: false });
    if (!gl) return null;
    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, '#version 300 es\nvoid main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2. - 1., 0., 1.); }');
    gl.compileShader(vs);
    gl.viewport(0, 0, SIZE, SIZE);
    const out = {};
    for (const [name, [meters, roughness, src]] of Object.entries(KINDS)) {
      const fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, COMMON + src); gl.compileShader(fs);
      const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.warn('matter:', name, gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(pr)); return null; }
      gl.useProgram(pr);
      gl.uniform1f(gl.getUniformLocation(pr, 'uPx'), 1 / SIZE); gl.uniform1f(gl.getUniformLocation(pr, 'uBump'), 1 / meters);
      const shot = mode => {
        gl.uniform1i(gl.getUniformLocation(pr, 'uMode'), mode); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.finish();
        const c = document.createElement('canvas'); c.width = c.height = SIZE; c.getContext('2d').drawImage(cv, 0, 0); return c;
      };
      out[name] = { color: shot(0), normal: shot(1), meters, roughness };
      gl.deleteProgram(pr); gl.deleteShader(fs);
    }
    const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    made = out;
  } catch (e) { console.warn('matter: not painted', e); made = false; }
  return made || null;
}

function standard(t, extra = {}) {
  const c = new THREE.CanvasTexture(t.color), n = new THREE.CanvasTexture(t.normal);
  for (const x of [c, n]) { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = 8; }
  c.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: c, normalMap: n, roughness: t.roughness, metalness: 0, ...extra });
  m.userData.meters = t.meters;
  return m;
}

/** the canvases as painted (dev: to look at them) */
export const codeTextures = () => paintAll();

/**
 * The materials a place is built of (the names places.js and houses.js build with), all from code; null where the
 * graphics card cannot paint them (the place then keeps the pictures).
 */
export function codeMaterials() {
  const T = paintAll(); if (!T) return null;
  const C = (r, g, b) => new THREE.Color(r, g, b);
  const timber = standard(T.timber), planks = standard(T.planks), thatch = standard(T.thatch), stone = standard(T.stone), bark = standard(T.bark),
    plaster = standard(T.plaster), shingle = standard(T.shingle), weave = standard(T.weave);
  const M = {
    timber, planks, thatch, stone, bark, plaster, shingle, weave, walls: planks,
    ends: tinted(timber, C(1.45, 1.3, 1.05)),                       // end grain of cut logs
    char: tinted(bark, C(0.3, 0.27, 0.25), { roughness: 1 }),       // charred wood
    iron: new THREE.MeshStandardMaterial({ color: 0x2a2a2d, roughness: 0.55, metalness: 0.75 }),
    sack: tinted(weave, C(0.72, 0.6, 0.42)),                        // sackcloth, rope, leather
    dark: tinted(stone, C(0.3, 0.29, 0.28), { roughness: 1 }),      // rock where no day comes
    rock: stone,
    // (houses.js extraMats: what it would tint from the pictures)
    wax: tinted(plaster, C(1.2, 1.15, 0.98), { roughness: 0.6 }), clay: tinted(plaster, C(0.8, 0.44, 0.29), { roughness: 0.8 }),
    fur: tinted(weave, C(0.34, 0.28, 0.22)), bone: tinted(plaster, C(1.12, 1.07, 0.95), { roughness: 0.7 }), green: tinted(weave, C(0.36, 0.5, 0.24)),
    code: true,
  };
  for (const [k, m] of Object.entries(M)) if (m && m.isMaterial && !m.name) m.name = k;   // (told apart when a place is measured)
  const cloths = new Map();
  M.cloth = color => {
    if (!cloths.has(color)) { let c; try { c = new THREE.Color(color); } catch (e) { c = new THREE.Color('#8a7a5c'); } cloths.set(color, tinted(weave, c.multiplyScalar(1.25))); }
    return cloths.get(color);
  };
  return M;
}
