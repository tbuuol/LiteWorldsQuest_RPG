// The trees of content/core/flora, placed as content. Three levels of detail (LOD), chosen by what the camera
// really sees, not only by distance:
//   L0  the real tree (ez-tree: branches with bark, leaf cards, wind), for the first trees one sees;
//   L1  the same tree, lighter, made from L0 itself (every second branch ring, half the sides, every second leaf
//       card, grown): the same shape, so nothing jumps; for trees mostly hidden behind one other crown, small on
//       screen, or just outside the view (they still cast shadows into it);
//   L2  impostors: pictures of each variant from VIEWS sides, rendered once at load from the real tree; a card
//       facing the camera shows the side one really looks at (of this tree, turned as it stands), mixed from the
//       two nearest pictures; for trees hidden behind two crowns or more, tiny on screen, or beyond the near ring.
// The choice works front to back over a coarse coverage map of the screen: each crown, once drawn, covers its part
// of the map, and a tree behind it gets the level of the part of it that is still free. How far the near ring
// reaches and how dense the forest is follow the quality level.
// A tree that changes its level does not switch: for FADE seconds both levels are drawn, each pixel belonging to
// exactly one of them (a dither pattern), the new one taking over.
// The levels are laid for more than the picture: a rim around it (edge, by the quality level) counts as seen, so a
// tree has its level before one looks there. A tree that comes from outside even that (a fast turn) switches at
// once, without the fade: nobody was looking. The nearest trees all around (around) are real trees always; they
// cast shadows into the view, too.
// Shadows do not follow the view: which tree throws one is a matter of the sun and the land, not of where one looks.
// So the trees shown throw none themselves; a set of its own does (the light shape of every tree within reach of the
// shadow picture, whatever level it is shown at), drawn into the shadow picture only (shadowPass).

import * as THREE from 'three';
import { Tree } from '../vendor/ez-tree/index.js';
import { TreePreset } from '../vendor/ez-tree/presets/index.js';
import { wind } from './wind.js';
import { treeSeasonGLSL } from './seasons.js';

// the season for every tree material and impostor: year fraction and how much snow lies (see seasons.js)
export const seasonU = { uYear: { value: 0 }, uSnow: { value: 0 } };
// a built-in material (already moved by the wind) follows the season too:
//   'leaves'  deciduous leaves: thin out as the tree drops them (and back in spring), take their autumn colour
//   'cut'     the same thinning only (the leaves' depth pass and shadow)
//   'snow'    a breath of snow on bark in winter
//   'needles' flecks of snow in conifer needles
// each tree has a tone of its own (h: its treeHash): darker or lighter, a little towards blue-green or yellow-green
const TREE_TINT = `
  vec3 treeTint(float h) {
    return mix(vec3(0.76, 0.80, 0.74), vec3(1.16, 1.13, 0.92), h) * mix(vec3(0.93, 1.0, 1.07), vec3(1.09, 1.02, 0.84), fract(h * 7.31));
  }`;

export function seasonPatch(mat, mode) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.onBeforeCompile = (sh) => {
    prev(sh);
    Object.assign(sh.uniforms, seasonU);
    sh.vertexShader = 'uniform float uYear;\nvarying vec4 vSeas; varying vec3 vLeafP;\n' + treeSeasonGLSL + sh.vertexShader.replace(
      'gl_Position = projectionMatrix * mvPosition;',
      'gl_Position = projectionMatrix * mvPosition;\n      { float th = treeHash(windRoot.xz); vSeas = vec4(treeSeason(uYear, th), th, 0.0); vLeafP = transformed; }');
    let f = 'uniform float uYear, uSnow;\nvarying vec4 vSeas; varying vec3 vLeafP;\n' + treeSeasonGLSL +
      'float sHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }\n' + TREE_TINT + '\n' + sh.fragmentShader;
    if (mode === 'leaves' || mode === 'cut') {
      // a bare tree drops its leaves bunch by bunch (pieces of a third of a metre), not all at once
      f = f.replace('#include <alphatest_fragment>', 'if (vSeas.x < 0.999 && sHash(floor(vLeafP * 3.0)) > vSeas.x) discard;\n#include <alphatest_fragment>');
    }
    if (mode === 'leaves') {
      f = f.replace('#include <color_fragment>', `#include <color_fragment>
        { float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          float a = vSeas.y * (0.75 + 0.25 * sHash(floor(vLeafP * 2.0) + 5.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, autumnColour(vSeas.z) * lum * 3.4, a);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(1.15, 1.2, 0.85), smoothstep(0.25, 0.0, uYear) * step(uYear, 0.25)); }`);
    }
    if (mode === 'snow') {   // bark: only a cold breath of snow
      f = f.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), uSnow * 0.12);`);
    }
    if (mode === 'needles' || mode === 'leaves') {   // needles and leaves: fine flecks of snow caught in them
      f = f.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= treeTint(vSeas.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), uSnow * 0.5 * smoothstep(0.35, 0.75, sHash(floor(vLeafP * 14.0) + 9.0)));`);
    }
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => prevKey + ':season:' + mode;
  mat.needsUpdate = true;
  return mat;
}

// how much the trees bend (metres per metre height squared, at gust strength 1) and how far leaves flutter
const BEND = 0.0022, FLUTTER = 0.07;

// what each kind of the content is drawn as: presets, the height in metres, leaf tint and share of leaves
const KINDS = {
  pine:  { presets: ['Pine Medium', 'Pine Large'], height: 17, leaves: 0.9, third: true },
  oak:   { presets: ['Oak Medium', 'Oak Large'], height: 13, leaves: 0.95, third: true },
  fey:   { presets: ['Aspen Medium', 'Aspen Large'], height: 11, tint: 0xf3a8e2, leaves: 1.0, third: true },
  swamp: { presets: ['Ash Large'], height: 12, tint: 0x9aa36a, leaves: 0.85, droop: true, third: true },
  dead:  { presets: ['Oak Medium'], height: 10, leaves: 0 },
  palm:  { presets: ['Ash Medium'], height: 9, tint: 0xb9d77a, leaves: 0.8 },
};
const NEAR_CAP = 900;     // most real trees of one variant and level drawn at once
// how light the real tree (L0) is against the preset: branch rings, branch sides, leaf cards, leaf size
// (light enough for an integrated GPU already)
const DETAIL = { sections: 0.55, segments: 0.6, leaves: 0.4, size: 1.55 };
// L1 keeps every second leaf card of L0; the kept ones grow by this (about the same leaf area in half the cards)
const LIGHT_GROW = 2.1 / 1.55;
// how long a tree takes to change its level, in seconds
const FADE = 0.45;
const fadeU = { uFadeNow: { value: 0 } };   // the trees' clock, in seconds

// A built-in material whose instances fade between levels. The instance attribute aFade says how: 0 stands,
// t > 0 comes in since time t, t < 0 goes out since time -t. The coming and the going level test the same noise
// from opposite sides, so together they fill every pixel once.
const FADE_NOISE = 'float fadeNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }\n';
const FADE_VERT = `{ float fp = aFade == 0.0 ? 1.0 : clamp((uFadeNow - abs(aFade)) / ${FADE.toFixed(3)}, 0.0, 1.0); vFade = aFade < 0.0 ? -1.0 - fp : fp; }`;
const FADE_FRAG = '{ float fn = fadeNoise(gl_FragCoord.xy); if (vFade >= 0.0 ? fn >= vFade : fn < -1.0 - vFade) discard; }';
function fadePatch(mat) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.onBeforeCompile = (sh) => {
    prev(sh);
    Object.assign(sh.uniforms, fadeU);
    sh.vertexShader = 'attribute float aFade; uniform float uFadeNow; varying float vFade;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + FADE_VERT);
    sh.fragmentShader = 'varying float vFade;\n' + FADE_NOISE + sh.fragmentShader.replace('void main() {', 'void main() {\n' + FADE_FRAG);
  };
  mat.customProgramCacheKey = () => prevKey + ':fade';
  mat.needsUpdate = true;
  return mat;
}
// the coverage map: bins across and up the screen
const BW = 96, BH = 40;

function makeVariant(kind, preset, seed) {
  const k = KINDS[kind], D = DETAIL;
  const t = new Tree();
  // where each branch lies in the branch geometry: first vertex, rings - 1, sides (lightBranches thins by these)
  const spans = [], grow = t.generateBranch.bind(t);
  t.generateBranch = (b) => { spans.push([t.branches.verts.length / 3, b.sectionCount, b.segmentCount]); grow(b); };
  const json = JSON.parse(JSON.stringify(TreePreset[preset]));
  json.seed = seed;
  if (k.tint) json.leaves.tint = k.tint;
  // light enough for an integrated GPU (tbuuol's box: about 1.4 M triangles at once is the limit): fewer rings and
  // sections on the branches, fewer but larger leaf cards, one card per leaf instead of a cross
  for (const lvl in json.branch.sections) json.branch.sections[lvl] = Math.max(1, Math.round(json.branch.sections[lvl] * D.sections));
  for (const lvl in json.branch.segments) json.branch.segments[lvl] = Math.max(3, Math.round(json.branch.segments[lvl] * D.segments));
  json.leaves.count = Math.max(0, Math.round((json.leaves.count || 1) * k.leaves * D.leaves));
  if (k.leaves > 0) json.leaves.count = Math.max(1, json.leaves.count);
  json.leaves.size = (json.leaves.size || 2.5) * D.size;
  json.leaves.billboard = 'single';
  if (k.droop) json.branch.force.strength = -0.03;
  t.options.copy(json);   // (not loadFromJson: that grows the tree, and generate() would grow it a second time)
  t.generate();
  t.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(t);
  return { tree: t, height: bb.max.y - bb.min.y, width: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z), base: bb.min.y,
           branches: t.branchesMesh, leaves: t.leavesMesh, leafless: k.leaves === 0, spans };
}

// L1's branches from L0's: of every branch every second ring (the last always), and every second side where there
// are six or more. Kept vertices stay where they are.
function lightBranches(g, spans) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array;
  const pos = [], nor = [], uvs = [], idx = [];
  for (const [off, sec, seg] of spans) {
    const rings = []; for (let i = 0; i < sec; i += 2) rings.push(i); rings.push(sec);
    const step = seg >= 6 && seg % 2 === 0 ? 2 : 1, cols = [];
    for (let j = 0; j <= seg; j += step) cols.push(j);
    const base = pos.length / 3, M = cols.length;
    for (const i of rings) for (const j of cols) {
      const v = off + i * (seg + 1) + j;
      pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); nor.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
      uvs.push(U[v * 2], i);   // the bark runs on at L0's density (L0 alternates 0 and 1 from ring to ring)
    }
    for (let a = 0; a < rings.length - 1; a++) for (let b = 0; b < M - 1; b++) {
      const v1 = base + a * M + b, v2 = v1 + 1, v3 = v1 + M, v4 = v2 + M;
      idx.push(v1, v3, v2, v2, v3, v4);
    }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  o.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  o.setIndex(idx);
  o.computeBoundingSphere();
  return o;
}

// L1's leaves from L0's: every second card, grown from its stalk end so that the crown stays as full.
function lightLeaves(g, grow) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array;
  const pos = [], nor = [], uvs = [], idx = [];
  for (let q = 0; q < P.length / 12; q += 2) {
    const o = q * 12, base = pos.length / 3;
    // a card is top left, bottom left, bottom right, top right; the stalk end is the middle of its bottom edge
    const sx = (P[o + 3] + P[o + 6]) / 2, sy = (P[o + 4] + P[o + 7]) / 2, sz = (P[o + 5] + P[o + 8]) / 2;
    for (let v = 0; v < 4; v++) {
      const a = o + v * 3;
      pos.push(sx + (P[a] - sx) * grow, sy + (P[a + 1] - sy) * grow, sz + (P[a + 2] - sz) * grow);
      nor.push(N[a], N[a + 1], N[a + 2]); uvs.push(U[(q * 4 + v) * 2], U[(q * 4 + v) * 2 + 1]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  o.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  o.setIndex(idx);
  o.computeBoundingSphere();
  return o;
}

// Leaves are the forest's cost: many alpha-tested cards behind each other, each lit in full (overdraw). So they are drawn
// twice: first only their depth (cheap, with the same wind), then lit, only where they are the front leaf (depth
// test less-or-equal against the first pass, which is pushed back a hair so both passes agree). Every leaf pixel on
// the screen is then lit once.
// (also used for the ferns and bushes of clutter.js, with their own wind numbers)
export function alphaDepthPass(leafMat, bend = BEND, flutter = FLUTTER) {
  const pre = new THREE.MeshBasicMaterial({ map: leafMat.map, alphaTest: leafMat.alphaTest, side: THREE.DoubleSide, colorWrite: false,
                                            polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
  wind.patch(pre, bend, flutter);   // the same wind as the lit leaves, to the bit
  leafMat.depthWrite = false;
  leafMat.depthFunc = THREE.LessEqualDepth;
  return pre;
}

const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

// how many sides of a tree are pictured for its impostor (every 360 / VIEWS degrees around it)
const VIEWS = 8;
// what the pictures are made with, per picture size: a small smoothed picture, copied side by side into the sheet
// (the sheet itself needs no multisampling, which would cost four times its memory for good)
const shots = new Map();
function shotKit(W, H) {
  const key = `${W}x${H}`;
  if (!shots.has(key)) {
    const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ name: 'flora:copy',
      uniforms: { t: { value: rt.texture } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main() { gl_FragColor = texture2D(t, vUv); }' })));
    shots.set(key, { rt, scene, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) });
  }
  return shots.get(key);
}
function dropShotKits() { for (const k of shots.values()) { k.rt.dispose(); k.scene.children[0].geometry.dispose(); k.scene.children[0].material.dispose(); } shots.clear(); }

// pictures of the tree from VIEWS sides, side by side in one sheet, with alpha, lit like the world. Picture k looks
// at the tree from the direction k * 360 / VIEWS degrees around it (0: from +z); the light comes with the camera,
// so every side is lit alike.
function impostorTexture(renderer, v, bare = false, W = 256, H = 512) {
  if (bare && v.leaves) v.leaves.visible = false;
  const aspect = W / H, kit = shotKit(W, H);
  const sheet = new THREE.WebGLRenderTarget(W * VIEWS, H, { depthBuffer: false });
  sheet.scissorTest = true;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xc4d8f0, 0x5c5a3c, 2.0));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.6); scene.add(sun);
  scene.add(v.tree);
  const h = v.height * 1.04, w = h * aspect;
  const cam = new THREE.OrthographicCamera(-w / 2, w / 2, v.base + h, v.base, -1000, 1000);
  const old = renderer.getRenderTarget(), oldAlpha = renderer.getClearAlpha(), oldTone = renderer.toneMapping;
  const oldColor = new THREE.Color(); renderer.getClearColor(oldColor);
  renderer.setClearColor(0x000000, 0); renderer.toneMapping = THREE.NoToneMapping;
  for (let k = 0; k < VIEWS; k++) {
    const a = k / VIEWS * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a);
    cam.position.set(sa * 200, 0, ca * 200); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    sun.position.set(0.4 * ca + 0.8 * sa, 1, 0.8 * ca - 0.4 * sa);   // (0.4, 1, 0.8) as the camera at +z sees it, turned with the camera
    renderer.setRenderTarget(kit.rt); renderer.clear(); renderer.render(scene, cam);
    sheet.viewport.set(k * W, 0, W, H); sheet.scissor.set(k * W, 0, W, H);
    renderer.setRenderTarget(sheet); renderer.render(kit.scene, kit.cam);
  }
  renderer.setRenderTarget(old); renderer.setClearColor(oldColor, oldAlpha); renderer.toneMapping = oldTone;
  scene.remove(v.tree);
  if (v.leaves) v.leaves.visible = true;
  return { texture: sheet.texture, w, h, pad: 0.5 / W };
}

// the impostors were drawn once in daylight: they are tinted by the light there is now (dusk, moonlight)
const impostorTint = { value: new THREE.Color(1, 1, 1) };
function impostorMaterial(tex, bareTex, deciduous, pad, leafy) {
  return new THREE.ShaderMaterial({ name: 'flora:147',
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), map: { value: tex }, mapBare: { value: bareTex }, uTint: impostorTint,
                uDecid: { value: deciduous ? 1 : 0 }, uLeafy: { value: leafy ? 1 : 0 }, uPad: { value: pad }, ...seasonU, ...wind.uniforms, ...fadeU },
    fog: true, side: THREE.DoubleSide,
    vertexShader: `
      #include <common>
      #include <fog_pars_vertex>
      varying vec2 vUv; varying vec4 vSeas; varying float vView;
      uniform float uYear;
      attribute float aFade; uniform float uFadeNow; varying float vFade;
      ${wind.glsl}
      ${treeSeasonGLSL}
      void main() {
        vUv = uv;
        ${FADE_VERT}
        vec3 at = instanceMatrix[3].xyz; float sc = length(instanceMatrix[0].xyz);
        float th = treeHash(at.xz); vSeas = vec4(treeSeason(uYear, th), th, 0.0);   // the same as the real tree
        vec2 d = normalize(cameraPosition.xz - at.xz + vec2(1e-4));
        vec3 right = vec3(d.y, 0.0, -d.x);
        // which side of this tree one looks at: the direction to the camera, less the turn the tree stands with
        vView = fract((atan(d.x, d.y) - atan(-instanceMatrix[0].z, instanceMatrix[0].x)) / 6.2831853) * ${VIEWS}.0;
        vec3 p = at + right * position.x * sc + vec3(0.0, position.y * sc, 0.0);
        p += windOffset(at, p, ${BEND}, 0.0);   // the picture leans with the same gust as the real trees
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D map, mapBare; uniform vec3 uTint; uniform float uDecid, uLeafy, uSnow, uPad; varying vec2 vUv; varying vec4 vSeas;
      varying float vFade, vView;
      ${FADE_NOISE}
      ${treeSeasonGLSL}
      ${TREE_TINT}
      void main() {
        ${FADE_FRAG}
        // the two pictures nearest to the side one looks at, mixed by how far between them
        float k0 = mod(floor(vView), ${VIEWS}.0), k1 = mod(k0 + 1.0, ${VIEWS}.0), kf = fract(vView);
        float ux = clamp(vUv.x, uPad, 1.0 - uPad);   // not into the neighbour picture
        vec2 ua = vec2((k0 + ux) / ${VIEWS}.0, vUv.y), ub = vec2((k1 + ux) / ${VIEWS}.0, vUv.y);
        vec4 c = mix(texture2D(map, ua), texture2D(map, ub), kf);
        if (uDecid > 0.5) {
          // the season as on the real trees: leaves (what the bare picture lacks) coloured, thinned, gone
          vec4 b = mix(texture2D(mapBare, ua), texture2D(mapBare, ub), kf);
          float leafy = clamp(c.a - b.a, 0.0, 1.0);
          vec3 lc = c.rgb / max(c.a, 0.001);
          lc *= mix(vec3(1.0), treeTint(vSeas.z), leafy);   // the tree's own tone, on its leaves
          float lum = dot(lc, vec3(0.3, 0.59, 0.11));
          lc = mix(lc, autumnColour(vSeas.z) * lum * 2.7, vSeas.y * leafy);
          float keep = vSeas.x > 0.999 ? 1.0 : step(fract(sin(dot(floor(vUv * vec2(24.0, 48.0)), vec2(12.9898, 78.233))) * 43758.5453), vSeas.x);
          c = mix(b, vec4(lc * c.a, c.a), keep);
        }
        if (c.a < 0.5) discard;
        vec3 col = c.rgb / max(c.a, 0.001);
        if (uDecid < 0.5 && uLeafy > 0.5) col *= treeTint(vSeas.z);   // evergreens: the picture is nearly all needles
        col = mix(col, vec3(0.86, 0.9, 0.95), uSnow * 0.4 * smoothstep(0.3, 0.9, vUv.y));
        gl_FragColor = vec4(col * uTint, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// small: smaller impostor pictures (the two lowest quality levels: a quarter of the memory)
export async function loadFlora(contentBase, ground, scene, renderer, say = () => {}, { small = false } = {}) {
  const IW = small ? 128 : 256, IH = IW * 2;
  const meta = await (await fetch(`${contentBase}/core/flora/flora.json`)).json();
  const raw = new DataView(await (await fetch(`${contentBase}/core/flora/${meta.trees.file}`)).arrayBuffer());
  const kinds = meta.trees.kinds;

  // the variants: a real tree in two weights and its impostor
  const variants = [], byKind = {};
  const instanced = (geo, mat, cap) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false; scene.add(m); return m; };
  for (const kind of kinds) {
    const k = KINDS[kind] || KINDS.oak;
    byKind[kind] = [];
    const list = k.presets.length > 1 ? k.presets.map((p, i) => [p, 11 + i * 4231]) : [[k.presets[0], 11], [k.presets[0], 4242]];
    if (k.third) list.push([k.presets[0], 9001]);   // the common kinds: a third form, grown from another seed
    for (const [preset, seed] of list) {
      say(`Growing the forest… (${kind})`);
      await new Promise(r => setTimeout(r, 0));   // let the page breathe between trees
      const v = makeVariant(kind, preset, seed);
      // the lighter level is L0 thinned, not a tree grown again: the same trunk, the same boughs, the same crown
      const v1 = { branches: { geometry: lightBranches(v.branches.geometry, v.spans) },
                   leaves: v.leafless ? null : { geometry: lightLeaves(v.leaves.geometry, LIGHT_GROW) } };
      const deciduous = kind !== 'pine' && !v.leafless;
      // the bare pictures are only looked at on trees that drop their leaves
      const imp = impostorTexture(renderer, v, false, IW, IH), impBare = deciduous ? impostorTexture(renderer, v, true, IW, IH) : imp;
      const unit = k.height / v.height;           // instance scale 1 = the kind's height
      // both real levels share the L0 materials (one shader, one wind); only the shapes differ
      // the one wind for branches, leaves and their shadows (ez-tree's own sway, leaves only, is replaced)
      fadePatch(seasonPatch(wind.patch(v.branches.material, BEND), 'snow'));
      if (!v.leafless) fadePatch(seasonPatch(wind.patch(v.leaves.material, BEND, FLUTTER), deciduous ? 'leaves' : 'needles'));
      const branchDepth = wind.patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), BEND);
      const pre = v.leafless ? null : alphaDepthPass(v.leaves.material);
      if (pre && deciduous) seasonPatch(pre, 'cut');
      if (pre) fadePatch(pre);   // the depth pass fades with the lit leaves, pixel for pixel
      const lv = [v, v1].map((w) => {
        // how each instance fades: one list for the level's branches and leaves (they hold the same trees)
        const fade = new THREE.InstancedBufferAttribute(new Float32Array(NEAR_CAP), 1);
        w.branches.geometry.setAttribute('aFade', fade);
        if (!v.leafless) w.leaves.geometry.setAttribute('aFade', fade);
        const b = instanced(w.branches.geometry, v.branches.material, NEAR_CAP);
        const l = v.leafless ? null : instanced(w.leaves.geometry, v.leaves.material, NEAR_CAP);
        b.castShadow = true; b.receiveShadow = true; b.customDepthMaterial = branchDepth;
        if (l) {   // leaf shadows cut out like the leaves, not as squares; leaves receive none (costly on alpha cards)
          l.customDepthMaterial = wind.patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: v.leaves.material.map, alphaTest: v.leaves.material.alphaTest }), BEND, FLUTTER);
          if (deciduous) seasonPatch(l.customDepthMaterial, 'cut');   // bare trees cast only their branches' shadow
          l.castShadow = true;
          const d = instanced(w.leaves.geometry, pre, NEAR_CAP);
          d.instanceMatrix = l.instanceMatrix; d.renderOrder = -10; d.castShadow = false; d.receiveShadow = false;
          l.pre = d;
        }
        return { b, l, fade, n: 0, tris: tris(w.branches.geometry) + (l ? tris(w.leaves.geometry) : 0) };
      });
      // the shadow throwers: the light shape, without the fade list (its own count of trees), never in the picture
      const bare = (g) => { const o = new THREE.BufferGeometry(); for (const n in g.attributes) if (n !== 'aFade') o.setAttribute(n, g.attributes[n]); o.setIndex(g.index); return o; };
      const sb = instanced(bare(v1.branches.geometry), v.branches.material, NEAR_CAP); sb.customDepthMaterial = branchDepth; sb.castShadow = true; sb.visible = false;
      let sl = null;
      if (!v.leafless) { sl = instanced(bare(v1.leaves.geometry), v.leaves.material, NEAR_CAP); sl.instanceMatrix = sb.instanceMatrix; sl.customDepthMaterial = lv[1].l.customDepthMaterial; sl.castShadow = true; sl.visible = false; }
      const quad = new THREE.PlaneGeometry(imp.w * unit, imp.h * unit); quad.translate(0, imp.h * unit / 2 + v.base * unit, 0);
      const rec = { kind, unit, lv, sb, sl, sn: 0, leafless: v.leafless, quad, mat: impostorMaterial(imp.texture, impBare.texture, deciduous, imp.pad, !v.leafless), far: null, f: 0, inner: null, i: 0, total: 0,
                    // the crown as the coverage map sees it, at instance scale 1: half width, bottom and top
                    crownR: v.width * unit * 0.5, crownLo: (v.base + v.height * 0.3) * unit, crownHi: (v.base + v.height) * unit };
      variants.push(rec); byKind[kind].push(rec);
    }
  }
  dropShotKits();
  // every tree once: where, how big, which variant; both instance matrices made once here, copied when drawn
  // (the impostor's matrix carries the tree's turn too: its shader picks the picture of the side one looks at)
  const trees = [], byId = new Map();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3();
  for (let i = 0; i < raw.byteLength / 6; i++) {
    const x = raw.getInt16(i * 6, true) / 10, z = raw.getInt16(i * 6 + 2, true) / 10;
    const s0 = raw.getUint8(i * 6 + 4) / 50, kind = kinds[raw.getUint8(i * 6 + 5)];
    const list = byKind[kind]; if (!list) continue;
    const h = (i * 2654435761) >>> 0, v = list[h % list.length];
    v.total++;
    const s = Math.max(0.6, Math.min(1.5, s0)) * (0.85 + (h % 100) / 330), y = ground.height(x, z) - 0.2;
    const t = { id: i, s0, turn: (h % 6283) / 1000, x, y, z, s, v, keep: ((h >>> 10) % 1000) / 1000, lod: 2, mn: new Float32Array(16), mf: new Float32Array(16) };
    p.set(x, y, z);
    q.setFromAxisAngle(up, (h % 6283) / 1000); sc.setScalar(s * v.unit); m4.compose(p, q, sc); m4.toArray(t.mn);
    sc.setScalar(s); m4.compose(p, q, sc); m4.toArray(t.mf);
    trees.push(t); byId.set(i, t);
  }
  // the map of the crowns for the forest floor's shade (mood.js): how much crown stands over each 2 m of the world
  const [ex0, ez0, ex1, ez1] = ground.meta.extent, CM = 2, cw = Math.ceil((ex1 - ex0) / CM), ch = Math.ceil((ez1 - ez0) / CM);
  const crowns = new Uint8Array(cw * ch * 2);   // red: all crowns, green: the pines' among them
  for (const t of trees) {
    if (t.v.leafless) continue;
    const r = Math.max(2.5, t.v.crownR * t.s), i0 = Math.floor((t.x - r - ex0) / CM), i1 = Math.ceil((t.x + r - ex0) / CM);
    const j0 = Math.floor((t.z - r - ez0) / CM), j1 = Math.ceil((t.z + r - ez0) / CM);
    for (let j = Math.max(0, j0); j <= Math.min(ch - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(cw - 1, i1); i++) {
      const d = Math.hypot(ex0 + (i + 0.5) * CM - t.x, ez0 + (j + 0.5) * CM - t.z) / r;
      if (d < 1) { const k = (j * cw + i) * 2, add = Math.round(230 * Math.min(1, (1 - d) * 2.2));
        crowns[k] = Math.min(255, crowns[k] + add); if (t.v.kind === 'pine') crowns[k + 1] = Math.min(255, crowns[k + 1] + add); }
    }
  }
  // softened (1-2-1 across and down, twice): the crowns' edges on the ground fade over a few metres, no steps
  { const tmp = new Uint8Array(crowns.length);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) for (let c = 0; c < 2; c++) {
        const k = (j * cw + i) * 2 + c; tmp[k] = (crowns[k - (i > 0 ? 2 : 0)] + 2 * crowns[k] + crowns[k + (i < cw - 1 ? 2 : 0)] + 2) >> 2; }
      for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) for (let c = 0; c < 2; c++) {
        const k = (j * cw + i) * 2 + c; crowns[k] = (tmp[k - (j > 0 ? cw * 2 : 0)] + 2 * tmp[k] + tmp[k + (j < ch - 1 ? cw * 2 : 0)] + 2) >> 2; }
    } }
  const canopy = new THREE.DataTexture(crowns, cw, ch, THREE.RGFormat, THREE.UnsignedByteType);
  canopy.magFilter = canopy.minFilter = THREE.LinearFilter; canopy.needsUpdate = true;
  for (const rec of variants) {
    // impostors in two sets: beyond the near ring (laid again only every few metres), and inside it (the hidden ones,
    // with the levels)
    rec.far = instanced(rec.quad, rec.mat, Math.max(1, rec.total));
    // (the far set never fades: its list stays 0, "stands")
    rec.quad.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, rec.total)), 1));
    const quad = rec.quad.clone();
    rec.fade = new THREE.InstancedBufferAttribute(new Float32Array(NEAR_CAP), 1);
    quad.setAttribute('aFade', rec.fade);
    rec.inner = instanced(quad, rec.mat, NEAR_CAP);
  }

  let shadowReach = 0, shadowAt = { x: 1e9, z: 0 }, shadowOn = false;
  let nearDist = 120, farDist = 600, density = 1, shadows = true, leafShadows = true, time = 0, dirty = true;
  let edge = 0.1, around = 22;   // the rim around the picture (in half pictures), the ring of real trees all around (m)
  const cov = new Uint8Array(BW * BH);
  const last = { x: 1e9, y: 0, z: 0, dx: 0, dy: 0, dz: 0, at: -1e9, fx: 1e9, fz: 0 };
  let ring = [];   // the trees of the near ring, by the last time the far set was laid
  const vp = new THREE.Matrix4(), dir = new THREE.Vector3(), e = vp.elements;
  const cand = [];
  let shown = [0, 0, 0];
  let refillNo = 0, fadeEnd = 0;   // fadeEnd: when the last running fade is over (the levels are laid once more then)

  // where a world point lands: [ndc x, ndc y, depth w] (w <= 0: behind the camera)
  function proj(x, y, z, out) {
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    out[0] = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w;
    out[1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
    out[2] = w;
  }
  const A = [0, 0, 0], B = [0, 0, 0];

  // one instance of the tree at a level, with how it fades (0 stands, > 0 comes in, < 0 goes out)
  function place(t, lod, fade) {
    const rec = t.v;
    if (lod < 2) {
      const L = rec.lv[lod];
      if (L.n < NEAR_CAP) {
        L.b.instanceMatrix.array.set(t.mn, L.n * 16);
        if (L.l) L.l.instanceMatrix.array.set(t.mn, L.n * 16);
        L.fade.array[L.n] = fade;
        L.n++;
        return;
      }
    }
    if (rec.i < NEAR_CAP) { rec.inner.instanceMatrix.array.set(t.mf, rec.i * 16); rec.fade.array[rec.i] = fade; rec.i++; }
  }
  // snap: the tree was out of sight (or goes there): it takes its level at once
  function put(t, lod, snap = false) {
    const known = !snap && t.stamp === refillNo - 1;   // laid the last time too: it has a level to fade from
    t.stamp = refillNo;
    if (!known) { t.lod = lod; t.t0 = 0; }
    else if (lod !== t.lod && !(t.t0 > 0 && time - t.t0 < FADE)) { t.from = t.lod; t.lod = lod; t.t0 = Math.max(time, 1e-3); }   // one fade at a time
    if (t.t0 > 0 && time - t.t0 < FADE) {
      place(t, t.lod, t.t0); place(t, t.from, -t.t0);
      fadeEnd = Math.max(fadeEnd, t.t0 + FADE);
    } else { t.t0 = 0; place(t, t.lod, 0); }
    shown[t.lod]++;
  }
  // the far set and the list of near-ring trees; only when the camera moved some metres (or the settings changed)
  function layFar(cx, cz) {
    last.fx = cx; last.fz = cz;
    const n2 = (nearDist + 8) ** 2, f2 = farDist * farDist;   // the ring reaches a little further, as the camera moves on
    for (const rec of variants) rec.f = 0;
    ring = [];
    for (const t of trees) {
      if (t.keep > density || (t.gone && !t.anim)) continue;
      const dx = t.x - cx, dz = t.z - cz, d2 = dx * dx + dz * dz;
      if (d2 > f2) continue;
      if (d2 < n2) { ring.push(t); continue; }
      t.v.far.instanceMatrix.array.set(t.mf, t.v.f++ * 16);
    }
    for (const rec of variants) { rec.far.count = rec.f; rec.far.instanceMatrix.needsUpdate = true; rec.far.visible = rec.f > 0; }
  }

  function refill(camera) {
    for (const rec of variants) { rec.i = 0; for (const L of rec.lv) L.n = 0; }
    shown = [0, 0, 0]; refillNo++;
    cov.fill(0);
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const cx = camera.position.x, cz = camera.position.z;
    if (Math.hypot(cx - last.fx, cz - last.fz) > 6) layFar(cx, cz);
    const n2 = nearDist * nearDist;
    cand.length = 0;
    for (const t of ring) {
      if (t.gone && !t.anim) continue;   // felled: it is not there
      if (t.anim) {   // falling, or standing up again: the real tree, whatever stands before it
        t.stamp = refillNo; t.lod = 1; t.t0 = 0; t.out = true;
        place(t, 1, t.anim.fade || 0); shown[1]++; continue;
      }
      const dx = t.x - cx, dz = t.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= n2) { put(t, 2); continue; }
      t.d2 = d2; cand.push(t);
    }
    // the coverage map spans the picture and its rim: -X .. X in both directions (the picture itself is -1 .. 1)
    const X = 1 + edge, KX = BW / (2 * X), KY = BH / (2 * X);
    cand.sort((a, b) => a.d2 - b.d2);   // front to back: the coverage map fills from the front, the GPU draws so too
    for (const t of cand) {
      const rec = t.v, r = rec.crownR * t.s, lo = t.y + rec.crownLo * t.s, hi = t.y + rec.crownHi * t.s;
      const d = Math.sqrt(t.d2);
      if (d < r + 1.5) { put(t, 0, t.out); t.out = false; continue; }   // standing under it
      // the crown as a box on the screen: its top and bottom at the centre, widened by its radius
      proj(t.x, hi, t.z, A); proj(t.x, lo, t.z, B);
      if (A[2] <= 0.5 || B[2] <= 0.5) { put(t, d < around ? 1 : 2, true); t.out = true; continue; }   // behind the camera
      // half width in ndc: the radius seen side-on at that depth (the projection's x scale over w)
      const hw = r * Math.hypot(e[0], e[8]) / Math.min(A[2], B[2]);
      let x0 = Math.min(A[0], B[0]) - hw, x1 = Math.max(A[0], B[0]) + hw, y0 = Math.min(A[1], B[1]), y1 = Math.max(A[1], B[1]);
      if (x1 < -X || x0 > X || y1 < -X || y0 > X) { put(t, d < around ? 1 : 2, true); t.out = true; continue; }   // outside the view and its rim
      // into bins
      const bx0 = Math.max(0, Math.floor((x0 + X) * KX)), bx1 = Math.min(BW - 1, Math.floor((x1 + X) * KX));
      const by0 = Math.max(0, Math.floor((y0 + X) * KY)), by1 = Math.min(BH - 1, Math.floor((y1 + X) * KY));
      const size = (y1 - y0) * 0.5 * BH;   // how tall on screen, in bins
      let all = 0, free0 = 0, free1 = 0;
      for (let by = by0; by <= by1; by++) for (let bx = bx0, o = by * BW + bx0; bx <= bx1; bx++, o++) {
        all++; const c = cov[o]; if (c === 0) free0++; if (c <= 1) free1++;
      }
      // the level of what is still free of it; a little stickiness so trees do not flicker between levels
      const keep0 = t.lod === 0 ? 0.2 : 0.32, keep1 = t.lod <= 1 ? 0.2 : 0.32;
      let lod = all === 0 ? 2 : free0 >= keep0 * all ? 0 : free1 >= keep1 * all ? 1 : 2;
      if (size < 7) lod = Math.max(lod, 1);   // small on screen: the details would not show
      if (size < 2.5) lod = 2;
      put(t, lod, t.out); t.out = false;
      if (rec.leafless) continue;   // bare branches hide nothing
      // the crown covers its inner part (leaf cards have gaps at the rim)
      const ix0 = x0 + (x1 - x0) * 0.15, ix1 = x1 - (x1 - x0) * 0.15, iy0 = y0 + (y1 - y0) * 0.1, iy1 = y1 - (y1 - y0) * 0.05;
      const cx0 = Math.max(0, Math.ceil((ix0 + X) * KX)), cx1 = Math.min(BW - 1, Math.floor((ix1 + X) * KX) - 1);
      const cy0 = Math.max(0, Math.ceil((iy0 + X) * KY)), cy1 = Math.min(BH - 1, Math.floor((iy1 + X) * KY) - 1);
      for (let by = cy0; by <= cy1; by++) for (let bx = cx0, o = by * BW + cx0; bx <= cx1; bx++, o++) if (cov[o] < 255) cov[o]++;
    }
    for (const rec of variants) {
      for (const L of rec.lv) {
        L.fade.needsUpdate = true;
        L.b.count = L.n; L.b.instanceMatrix.needsUpdate = true; L.b.castShadow = false; L.b.visible = L.n > 0;
        if (L.l) { L.l.count = L.l.pre.count = L.n; L.l.instanceMatrix.needsUpdate = true; L.l.castShadow = false; L.l.visible = L.l.pre.visible = L.n > 0; }
      }
      rec.fade.needsUpdate = true;
      rec.inner.count = rec.i; rec.inner.instanceMatrix.needsUpdate = true; rec.inner.visible = rec.i > 0;   // empty: not even a draw call
    }
  }
  // Felled trees (the house: 'gone' / 'back'). One that falls tips over about its foot towards `fall` (FALL seconds,
  // faster and faster), lies, and goes as the levels fade (dithered); one that is back comes in the same way, upright.
  const FALL = 1.2, LIE = 0.35, moving = new Set(), fq = new THREE.Quaternion(), fax = new THREE.Vector3();
  const upright = (t) => { p.set(t.x, t.y, t.z); q.setFromAxisAngle(up, t.turn); sc.setScalar(t.s * t.v.unit); m4.compose(p, q, sc); m4.toArray(t.mn); };
  function step() {
    for (const t of moving) {
      const a = t.anim, at = time - a.t0;
      if (a.back) { if (at > FADE) { t.anim = null; moving.delete(t); } continue; }
      if (at >= FALL + LIE + FADE) { t.anim = null; moving.delete(t); upright(t); shadowAt.x = 1e9; last.fx = 1e9; continue; }
      const k = Math.min(1, at / FALL), ang = 1.5 * k * k;   // (86 degrees: the crown comes to lie on the ground)
      fax.set(Math.cos(a.dir), 0, -Math.sin(a.dir));        // the axis to tip about: level, square to where it falls
      p.set(t.x, t.y, t.z); q.setFromAxisAngle(fax, ang).multiply(fq.setFromAxisAngle(up, t.turn)); sc.setScalar(t.s * t.v.unit);
      m4.compose(p, q, sc); m4.toArray(t.mn);
      if (at >= FALL + LIE && !a.fade) a.fade = -(a.t0 + FALL + LIE);
    }
  }
  function setGone(ids, on, fall, camera) {
    for (const id of ids) {
      const t = byId.get(id); if (!t || !!t.gone === !!on) continue;
      t.gone = !!on;
      const near = camera && Math.hypot(t.x - camera.position.x, t.z - camera.position.z) < Math.min(nearDist, 90) && t.keep <= density;
      if (t.anim) { moving.delete(t); t.anim = null; upright(t); }
      if (near && on && Number.isFinite(fall)) { t.anim = { t0: time, dir: fall, fade: 0 }; moving.add(t); }
      else if (near && !on) { t.anim = { t0: time, back: true, fade: Math.max(time, 1e-3) }; moving.add(t); }
    }
    dirty = true; last.fx = 1e9; shadowAt.x = 1e9;
  }
  return {
    count: trees.length,
    /** the house: these trees (their record numbers in trees.bin) are felled (on) or stand again; fall: where a
     *  single one falls to (radians: towards x + sin, z + cos); camera: only what is near is shown falling */
    setGone,
    /** the tree of that record number */
    tree(id) { return byId.get(id) || null; },
    /** how many of the trees are drawn: those with t.keep <= density (gather.js: no hint for a tree that is not there) */
    get density() { return density; },
    /** every tree: x, y, z, s (scale), v.kind (clutter.js strews the forest floor's things by them) */
    trees,
    /** how much crown stands where: a red texture over the ground's extent, 2 m a texel */
    canopy, canopyExtent: [ex0, ez0, ex0 + cw * CM, ez0 + ch * CM],
    /** the light now relative to the noon it was drawn in (the impostors' tint) */
    setLight(c) { impostorTint.value.copy(c); },
    /** the season: year fraction and how much snow lies (0..1) */
    setSeason(yf, snow) { seasonU.uYear.value = yf; seasonU.uSnow.value = snow; },
    configure(o) { shadowReach = o.shadowReach || 0; shadowAt.x = 1e9;
      nearDist = o.near; farDist = o.dist; density = o.density; shadows = o.shadows; leafShadows = o.leafShadows !== false;
      edge = o.edge ?? 0.1; around = o.around ?? 22; dirty = true; last.fx = 1e9; },
    // camera: the one the world is drawn with (its matrices up to date); the levels follow what it sees
    update(camera, dt = 0, now = performance.now(), force = false) {
      time += dt; fadeU.uFadeNow.value = time;
      if (fadeEnd && time > fadeEnd) { fadeEnd = 0; dirty = true; }   // the fades are over: drop the levels that went
      if (moving.size) { step(); dirty = true; force = true; }
      camera.updateMatrixWorld();
      camera.getWorldDirection(dir);
      const P = camera.position;
      // the shadow throwers: every tree within reach, laid anew when one has walked a few metres (not when one turns)
      if (Math.hypot(P.x - shadowAt.x, P.z - shadowAt.z) > 5) {
        shadowAt.x = P.x; shadowAt.z = P.z;
        for (const rec of variants) rec.sn = 0;
        if (shadows && shadowReach > 0) { const R2 = shadowReach * shadowReach;
          for (const t of trees) { const dx = t.x - P.x, dz = t.z - P.z; if (dx * dx + dz * dz > R2 || t.keep > density || t.gone || t.v.sn >= NEAR_CAP) continue; t.v.sb.instanceMatrix.array.set(t.mn, t.v.sn++ * 16); } }
        for (const rec of variants) { rec.sb.count = rec.sn; rec.sb.instanceMatrix.needsUpdate = true; if (rec.sl) rec.sl.count = leafShadows ? rec.sn : 0; }
      }
      const moved = Math.hypot(P.x - last.x, P.y - last.y, P.z - last.z), turned = dir.x * last.dx + dir.y * last.dy + dir.z * last.dz;
      // look again when the camera moved or turned enough, at most ten times a second
      if (!force && !dirty && ((moved < 0.75 && turned > 0.9986) || now - last.at < 100)) return;
      dirty = false;
      Object.assign(last, { x: P.x, y: P.y, z: P.z, dx: dir.x, dy: dir.y, dz: dir.z, at: now });
      refill(camera);
    },
    /** the shadow throwers are there only while the shadow picture is drawn (sky.js calls with true right before
     *  it; the frame loop with false once the picture is done) */
    shadowPass(on) { if (on === shadowOn) return; shadowOn = on; for (const rec of variants) { rec.sb.visible = on && rec.sn > 0; if (rec.sl) rec.sl.visible = on && rec.sl.count > 0; } },
    get shadowTrees() { return variants.reduce((a, r) => a + r.sn, 0); },
    stats() { return { full: shown[0], light: shown[1], far: shown[2] + variants.reduce((a, r) => a + r.f, 0),
      tris: variants.reduce((a, r) => a + r.lv[0].n * r.lv[0].tris + r.lv[1].n * r.lv[1].tris + (r.f + r.i) * 2, 0) }; },
    // every mesh shown for a moment, so the shaders compile behind the curtain (empty ones are hidden otherwise)
    showAll() { for (const r of variants) { r.far.visible = r.inner.visible = true; for (const L of r.lv) { L.b.visible = true; if (L.l) L.l.visible = L.l.pre.visible = true; } } dirty = true; },
    // (dev) the meshes by level, to switch parts off while measuring
    parts() { return { l0: variants.flatMap(r => [r.lv[0].b, r.lv[0].l]).filter(Boolean), l1: variants.flatMap(r => [r.lv[1].b, r.lv[1].l]).filter(Boolean),
      leaves: variants.flatMap(r => r.lv.map(L => L.l)).filter(Boolean), branches: variants.flatMap(r => r.lv.map(L => L.b)), far: variants.map(r => r.far) }; },
    // (dev) the triangles of one tree per level, per variant
    levels() { return variants.map(r => [r.kind, r.lv[0].tris, r.lv[1].tris]); },
  };
}
