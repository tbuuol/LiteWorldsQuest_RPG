// The ground, drawn from the baked data (content/core/world): height tiles with levels of detail, and the land kinds
// blended into seven PBR materials (content/core/assets/ground). The same heights the house walks on: height(x, z)
// splits each 2 m cell along the same diagonal as the house does (server/src/ground.rs).

import * as THREE from 'three';
import { lamps } from './lamps.js';
import { canopyU, canopyGLSL } from './mood.js';

const TILE = 64;                                  // metres per tile
/** up to here a tile is finer (every 8 m) than the far land's sheet (every 16 m, far.js); beyond, the sheet serves */
export const GROUND_REACH = 950;
const SKIRT = Number(new URLSearchParams(location.search).get('skirt') ?? 4);   // a tile's skirt against cracks (m)
// layers 7 .. 14 are the forest floor under the crowns (all CC0, SOURCES.json): four kinds of leaf litter, two of
// needles (under pines), two of moss; which lies where, the shader decides by the trees above and by noise
const MATS = ['grass', 'forest', 'dirt', 'moss', 'rock', 'road', 'sand', 'leaf1', 'leaf2', 'leaf3', 'leaf4', 'needle1', 'needle2', 'moss1', 'moss2'];
// how each land kind (ground.json "kinds") is made of the materials
const MIX = {
  green: { grass: 0.75, forest: 0.25 }, valley: { forest: 0.6, grass: 0.4 }, fey: { grass: 0.55, moss: 0.45 },
  troll: { rock: 0.55, dirt: 0.45 }, ruins: { dirt: 0.5, moss: 0.5 }, cemetery: { dirt: 0.6, moss: 0.4 },
  swamp: { moss: 0.65, dirt: 0.35 }, mountain: { rock: 0.75, forest: 0.25 },
};

async function bytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

async function textureArray(base, kind, size) {
  const data = new Uint8Array(size * size * 4 * MATS.length);
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < MATS.length; i++) {
    const r = await fetch(`${base}/${MATS[i]}_${kind}.webp`);
    const bmp = await createImageBitmap(await r.blob());
    g.drawImage(bmp, 0, 0, size, size);
    data.set(g.getImageData(0, 0, size, size).data, i * size * size * 4);
  }
  const t = new THREE.DataArrayTexture(data, size, size, MATS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  // each layer's colour on average (linear): what the ground looks like from far away (far.js)
  const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  t.userData.means = MATS.map((_, i) => { const c = [0, 0, 0]; let n = 0; for (let p = i * size * size * 4, end = p + size * size * 4; p < end; p += 4 * 37, n++) for (let k = 0; k < 3; k++) c[k] += lin(data[p + k]); return c.map(v => v / n); });
  return t;
}

export async function loadGround(contentBase, say) {
  const dir = `${contentBase}/core/world`;
  say('Loading the land…');
  const meta = await (await fetch(`${dir}/ground.json`)).json();
  const [hb, lb] = await Promise.all([bytes(`${dir}/ground.bin`), bytes(`${dir}/land.bin`)]);
  const { nx, nz, step, base } = meta, [x0, z0, x1, z1] = meta.extent;
  const H = new Float32Array(nx * nz);
  for (let i = 0; i < nx * nz; i++) H[i] = base + (hb[i * 2] | (hb[i * 2 + 1] << 8)) / 100;
  const at = (ix, iz) => H[Math.min(nz - 1, Math.max(0, iz)) * nx + Math.min(nx - 1, Math.max(0, ix))];

  function height(x, z) {
    const fx = Math.min(nx - 1, Math.max(0, (x - x0) / step)), fz = Math.min(nz - 1, Math.max(0, (z - z0) / step));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const a = at(ix, iz), b = at(ix + 1, iz), c = at(ix, iz + 1), d = at(ix + 1, iz + 1);
    return tx >= tz ? a + (b - a) * tx + (d - b) * tz : a + (d - c) * tx + (c - a) * tz;
  }
  const inside = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  // the height as the place plans reckon with it (plan.js; the house: Ground::plan_height): straight between the four
  // samples about the point, from the file's own centimetres
  const cm = (ix, iz) => base + Math.round((H[iz * nx + ix] - base) * 100) / 100.0;
  function planHeight(x, z) {
    const fx = (x - x0) / step, fz = (z - z0) / step;
    const ix = Math.min(Math.max(Math.trunc(fx), 0), nx - 2), iz = Math.min(Math.max(Math.trunc(fz), 0), nz - 2), tx = fx - ix, tz = fz - iz;
    return (cm(ix, iz) * (1 - tx) + cm(ix + 1, iz) * tx) * (1 - tz) + (cm(ix, iz + 1) * (1 - tx) + cm(ix + 1, iz + 1) * tx) * tz;
  }

  // material weights per sample, two RGBA textures (grass forest dirt moss | rock road sand -)
  say('Painting the land…');
  const kinds = meta.kinds, W0 = new Uint8Array(nx * nz * 4), W1 = new Uint8Array(nx * nz * 4);
  const idx = Object.fromEntries(MATS.map((m, i) => [m, i]));
  const w = new Float32Array(8);
  for (let i = 0; i < nx * nz; i++) {
    w.fill(0);
    const mix = MIX[kinds[lb[i * 2]]] || MIX.green;
    for (const m in mix) w[idx[m]] += mix[m];
    const road = lb[i * 2 + 1] / 255;
    if (road > 0) { for (let k = 0; k < 7; k++) w[k] *= 1 - road; w[idx.road] += road; }
    const h = H[i], sand = Math.max(0, Math.min(1, (meta.sea + 1.6 - h) / 1.2));
    if (sand > 0) { for (let k = 0; k < 7; k++) w[k] *= 1 - sand; w[idx.sand] += sand; }
    for (let k = 0; k < 4; k++) { W0[i * 4 + k] = Math.round(w[k] * 255); W1[i * 4 + k] = Math.round(w[k + 4] * 255); }
  }
  // occlusion baked from the heights: hollows, gullies and valley floors get less sky (alpha of the second weights)
  say('Shading the hollows…');
  const blur = (src, r) => {   // separable box blur, twice (close to a gaussian)
    let a = Float32Array.from(src), b = new Float32Array(src.length);
    for (let pass = 0; pass < 2; pass++) {
      for (let z = 0; z < nz; z++) { let acc = 0; const row = z * nx;
        for (let x = -r; x <= r; x++) acc += a[row + Math.min(nx - 1, Math.max(0, x))];
        for (let x = 0; x < nx; x++) { b[row + x] = acc / (2 * r + 1);
          acc += a[row + Math.min(nx - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; } }
      for (let x = 0; x < nx; x++) { let acc = 0;
        for (let z = -r; z <= r; z++) acc += b[Math.min(nz - 1, Math.max(0, z)) * nx + x];
        for (let z = 0; z < nz; z++) { a[z * nx + x] = acc / (2 * r + 1);
          acc += b[Math.min(nz - 1, z + r + 1) * nx + x] - b[Math.max(0, z - r) * nx + x]; } }
    }
    return a;
  };
  const near = blur(H, 4), wide = blur(H, 24);
  for (let i = 0; i < nx * nz; i++) {
    const cav = Math.max(0, near[i] - H[i]) * 0.35 + Math.max(0, wide[i] - H[i]) * 0.035;
    W1[i * 4 + 3] = Math.round(255 * Math.max(0.35, 1 - Math.min(1, cav) * 0.65));
  }
  const wtex = d => { const t = new THREE.DataTexture(d, nx, nz); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };

  say('Loading the materials…');
  const texBase = `${contentBase}/core/assets/ground`;
  const [colors, normals] = await Promise.all([textureArray(texBase, 'color', 1024), textureArray(texBase, 'normal', 1024)]);

  const uniforms = {
    tColors: { value: colors }, tNormals: { value: normals }, tW0: { value: wtex(W0) }, tW1: { value: wtex(W1) }, uWet: { value: 0 }, uDry: { value: 0 }, uSnowCover: { value: 0 },
    uExt: { value: new THREE.Vector4(x0, z0, x1 - x0, z1 - z0) }, uTile: { value: 1 / 4.5 }, uSoft: { value: 1 },
    uHoles: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },   // where a place says the land is no ground (setHoles)
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  material.defines = { DETAIL: 1, HOLES: 0 };
  material.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms, lamps.uniforms, canopyU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * lampLight(vWP, normalize(vWN), uLampV);   // window light (lamps.js)`)
      .replace('#include <common>', `#include <common>
        ${lamps.glsl}
        ${canopyGLSL}
        precision highp sampler2DArray;
        uniform sampler2DArray tColors, tNormals; uniform sampler2D tW0, tW1; uniform vec4 uExt; uniform float uTile, uSoft, uWet, uDry, uSnowCover;
        #if HOLES > 0
        uniform vec4 uHoles[8];
        #endif
        varying vec3 vWP; varying vec3 vWN;
        float gW[15];
        float flHash(vec2 p) { return fract(sin(dot(p, vec2(269.5, 183.3))) * 43758.5453); }
        float flNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(flHash(i), flHash(i + vec2(1.0, 0.0)), f.x), mix(flHash(i + vec2(0.0, 1.0)), flHash(i + vec2(1.0, 1.0)), f.x), f.y); }
        vec3 s2l(vec3 c) { return pow(c, vec3(2.2)); }
        // explicit gradients: the layers are read inside a loop that skips per pixel, where the GPU's own derivatives
        // are undefined (some GPUs then pick a too sharp mip level here and there: the ground glitters). uSoft > 1
        // reads a little softer (the lower qualities render fewer pixels)
        vec4 layer1(sampler2DArray t, vec2 uv, int i, vec2 gx, vec2 gy) { return textureGrad(t, vec3(uv, float(i)), gx * uSoft, gy * uSoft); }
        vec4 layer(sampler2DArray t, vec2 uv, int i, vec2 gx, vec2 gy) {
          vec4 a = textureGrad(t, vec3(uv, float(i)), gx * uSoft, gy * uSoft);
        #if DETAIL > 0
          vec4 b = textureGrad(t, vec3(uv * 0.23 + vec2(0.37, 0.71), float(i)), gx * 0.23 * uSoft, gy * 0.23 * uSoft);   // a second, larger scale breaks the tiling
          a = mix(a, b, 0.35);
        #endif
          return a;
        }`)
      .replace('#include <map_fragment>', `
        #if HOLES > 0
        for (int hI = 0; hI < HOLES; hI++) { vec4 hR = uHoles[hI]; if (vWP.x > hR.x && vWP.z > hR.y && vWP.x < hR.z && vWP.z < hR.w) discard; }   // a cave's mouth: no land there
        #endif
        vec2 wuv = (vWP.xz - uExt.xy) / uExt.zw;
        vec4 w0 = texture(tW0, wuv), w1 = texture(tW1, wuv);
        float slope = 1.0 - clamp(normalize(vWN).y, 0.0, 1.0);
        // rock on steep ground, and more of it the higher one gets; snow above ~210 m where it can lie
        float rockSlope = clamp(smoothstep(0.17, 0.40, slope) + smoothstep(120.0, 260.0, vWP.y) * 0.55, 0.0, 1.0);
        float snow = smoothstep(195.0, 235.0, vWP.y + (w0.r - 0.5) * 20.0) * (1.0 - smoothstep(0.30, 0.55, slope));
        // the winter's snow: on all but steep ground, patchy while it is thin (hollows and grass tufts show through)
        float patchy = w0.r * 0.3 + w1.a * 0.4 + 0.3;
        snow = max(snow, smoothstep(0.0, 0.35, uSnowCover * 1.3 - (1.0 - patchy) * 0.6) * (1.0 - smoothstep(0.35, 0.6, slope)));
        gW[0] = w0.r; gW[1] = w0.g; gW[2] = w0.b; gW[3] = w0.a; gW[4] = w1.r; gW[5] = w1.g; gW[6] = w1.b;
        // the forest floor: under the crowns grass and bare forest ground give way to litter with patches of moss;
        // the edge frays (the crowns' map is coarse). Needles under pines, leaves under the others; which of the
        // pictures, wide noise decides: the common brown leaves, darker and paler stretches, bright leaves in spots
        for (int i = 7; i < 15; i++) gW[i] = 0.0;
        { vec2 fp = vWP.xz;
          float under = smoothstep(0.05, 0.85, crownOver(fp) + (flNoise(fp * 0.9) - 0.5) * 0.35 + (flNoise(fp * 0.22 + 9.0) - 0.5) * 0.4);
          float fl = gW[0] * under * 0.9, ff = gW[1] * under * 0.85, tot = fl + ff;
          if (tot > 0.004) {
            gW[0] -= fl; gW[1] -= ff;
            float mossy = smoothstep(0.44, 0.76, flNoise(fp * 0.16 + 31.0) * 0.7 + flNoise(fp * 0.55) * 0.3);
            float n1 = flNoise(fp * 0.011 + 5.0) * 0.75 + flNoise(fp * 0.07 + 3.0) * 0.25, n2 = flNoise(fp * 0.027 + 17.0), n3 = flNoise(fp * 0.06 + 41.0);
            float mo = tot * mossy, nd = (tot - mo) * crownPine(fp), lf = tot - mo - nd;
            float nb = smoothstep(0.3, 0.7, n2);
            gW[11] = nd * (1.0 - nb); gW[12] = nd * nb;
            float dark = smoothstep(0.51, 0.72, n1), pale = smoothstep(0.49, 0.28, n1), rest = lf * (1.0 - dark - pale);
            float bright = smoothstep(0.58, 0.82, n3);
            gW[9] = lf * dark; gW[10] = lf * pale; gW[8] = rest * bright; gW[7] = rest * (1.0 - bright);
            float mb = smoothstep(0.3, 0.7, flNoise(fp * 0.035 + 73.0));
            gW[13] = mo * (1.0 - mb); gW[14] = mo * mb;
          }
        }
        for (int i = 0; i < 15; i++) gW[i] *= (1.0 - rockSlope);
        gW[4] += rockSlope;
        float sum = 0.0; for (int i = 0; i < 15; i++) sum += gW[i];
        vec2 tuv = vWP.xz * uTile;
        vec2 gx = dFdx(tuv), gy = dFdy(tuv);
        vec2 uzy = vWP.zy * uTile, uxy = vWP.xy * uTile;
        vec2 gzx = dFdx(uzy), gzy = dFdy(uzy), gxx = dFdx(uxy), gxy = dFdy(uxy);
        // rock is seen from the side on steep ground: projected from three directions, not stretched from above
        vec3 an = abs(normalize(vWN)); an = pow(an, vec3(4.0)); an /= (an.x + an.y + an.z);
        vec3 col = vec3(0.0);
        for (int i = 0; i < 15; i++) {
          float k = gW[i] / max(sum, 1e-3); if (k <= 0.01) continue;
          if (i == 4) col += k * (s2l(layer(tColors, uzy, 4, gzx, gzy).rgb) * an.x + s2l(layer(tColors, tuv, 4, gx, gy).rgb) * an.y + s2l(layer(tColors, uxy, 4, gxx, gxy).rgb) * an.z);
          else col += s2l(layer(tColors, tuv, i, gx, gy).rgb) * k;
        }
        col *= mix(vec3(1.0), mix(vec3(0.82, 0.87, 0.76), vec3(1.0, 0.86, 0.6), uDry * 0.7), gW[0] / max(sum, 1e-3));   // grass: muted, towards olive, as dark as the blades on it seen from afar
        float lum = dot(col, vec3(0.3, 0.6, 0.1));
        col = mix(col, vec3(0.80, 0.84, 0.90) * (0.82 + lum * 0.6), snow);
        col *= w1.a;                                                                // hollows: less sky
        col *= 1.0 - 0.32 * uWet * (1.0 - gW[4] / max(sum, 1e-3) * 0.5);               // wet ground is darker
        // the crowns' shade and the flecks of sun in it (mood.js); not where real leaf shadows fall already: inside
        // the sun's shadow square on the quality levels that have them
        float canK = 1.0;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
        { vec3 sc = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w; vec2 rim = abs(sc.xy - 0.5) * 2.0;
          canK = mix(1.0, smoothstep(0.55, 0.97, length(rim)), uLeafShadow); }
        #endif
        col *= canopyLight(vWP, canK);
        diffuseColor.rgb *= col;`)
      .replace('#include <normal_fragment_maps>', `
        float gdist = length(vWP - cameraPosition);
        if (gdist < 160.0) {   // beyond that the bumps are too small to see: no normal maps read at all
          vec3 tn = vec3(0.0);
          // one read per layer (the larger second scale only matters for the colour's tiling)
          for (int i = 0; i < 15; i++) { float k = gW[i] / max(sum, 1e-3); if (k > 0.01) tn += (layer1(tNormals, tuv, i, gx, gy).xyz * 2.0 - 1.0) * k; }
          // the bumps fade with distance: far off they only glitter
          float bump = 1.1 * (1.0 - smoothstep(25.0, 160.0, gdist));
          vec3 N = normalize(vWN), T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x), B = cross(T, N);
          vec3 wn = normalize(T * tn.x * bump - B * tn.y * bump + N * max(tn.z, 0.2));
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        }`);
  };

  // one tile at a level of detail: TILE << lod metres wide, a sample every step << lod (2, 4, 8 m): every tile has
  // the same 33 x 33 points, the farther the wider; with a skirt against cracks between levels
  function buildTile(tx, tz, lod) {
    const s = step << lod, n = TILE / step + 1, ox = x0 + tx * TILE, oz = z0 + tz * TILE;
    const pos = [], nor = [], ind = [];
    const sample = (x, z) => height(x, z);
    const normalAt = (x, z) => {
      const e = Math.max(step, s / 2);
      const nxv = sample(x - e, z) - sample(x + e, z), nzv = sample(x, z - e) - sample(x, z + e);
      const l = Math.hypot(nxv, 2 * e, nzv); return [nxv / l, 2 * e / l, nzv / l];
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = Math.min(x1, ox + i * s), z = Math.min(z1, oz + j * s);
      pos.push(x, sample(x, z), z); nor.push(...normalAt(x, z));
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      ind.push(a, d, b, a, c, d);
    }
    // skirt: the edge's vertices again, 4 m lower, joined to the edge
    const edge = [];
    for (let i = 0; i < n; i++) edge.push(i);
    for (let j = 1; j < n; j++) edge.push(j * n + n - 1);
    for (let i = n - 2; i >= 0; i--) edge.push((n - 1) * n + i);
    for (let j = n - 2; j > 0; j--) edge.push(j * n);
    edge.push(0);
    const first = pos.length / 3;
    for (const v of edge) { pos.push(pos[v * 3], pos[v * 3 + 1] - SKIRT, pos[v * 3 + 2]); nor.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); }
    for (let k = 0; k < edge.length - 1; k++) {
      const a = edge[k], b = edge[k + 1], c = first + k, d = first + k + 1;
      ind.push(a, b, c, b, d, c, a, c, b, b, c, d);   // both sides: a skirt is seen from wherever the crack is
    }
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), ind: new Uint16Array(ind) };
  }

  // the tiles of one field (TOP_LOD's square) joined into one mesh: one draw for the field, not one per tile
  function joinField(parts) {
    let nv = 0, ni = 0;
    for (const t of parts) { nv += t.pos.length / 3; ni += t.ind.length; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ind = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let v = 0, i = 0;
    for (const t of parts) {
      pos.set(t.pos, v * 3); nor.set(t.nor, v * 3);
      for (let k = 0; k < t.ind.length; k++) ind[i + k] = t.ind[k] + v;
      v += t.pos.length / 3; i += t.ind.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(new THREE.BufferAttribute(ind, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    return m;
  }

  const group = new THREE.Group();
  const TX = Math.ceil((x1 - x0) / TILE), TZ = Math.ceil((z1 - z0) / TILE);
  const tiles = new Map();    // "lod,tx,tz" -> a tile's vertices (buildTile), kept while it is wanted
  const fields = new Map();   // "qx,qz" -> {mesh, sig}: the drawn mesh of a field and which tiles it is made of
  let viewDist = 600, detail = 1, building = 0;

  // the sea and the rivers: water.js

  function lodFor(d) { return d < 260 ? 0 : d < 520 ? 1 : d < GROUND_REACH ? 2 : 3; }

  // tiles near the player at the right detail, others dropped; a few new tiles per frame, so walking never stutters.
  // A tree of tiles: the land in squares of TOP_LOD's size (256 m); a square is split in four while some of it is
  // near enough to want a finer level. So near the player 64 m tiles, then 128 m, beyond 520 m 256 m ones: each a
  // draw call (and again in the water's mirror), about a tenth of what one tile every 64 m out to 950 m was.
  // And the tiles of a square are joined into one mesh (joinField): one draw per square. When a square wants other
  // tiles (one walks), its mesh stays until all the new tiles are built and joined, so no hole opens meanwhile.
  const TOP_LOD = 2;
  const distTo = (px, pz, tx, tz, w) => {   // from the player to the nearest point of a square of tiles
    const ax = x0 + tx * TILE, az = z0 + tz * TILE, bx = ax + w * TILE, bz = az + w * TILE;
    return Math.hypot(Math.max(ax - px, 0, px - bx), Math.max(az - pz, 0, pz - bz));
  };
  function update(px, pz, budget = 4) {
    building = 0;
    const W = 1 << TOP_LOD, r = Math.ceil(viewDist / (TILE * W)) + 1;
    const ctx = Math.floor((px - x0) / (TILE * W)), ctz = Math.floor((pz - z0) / (TILE * W));
    const want = new Map(), wantField = new Map();
    let keys;
    const visit = (tx, tz, lod) => {
      if (tx >= TX || tz >= TZ) return;
      const w = 1 << lod, d = distTo(px, pz, tx, tz, w);
      if (d > viewDist) return;
      if (lod > 0 && lodFor(d) < lod) { const h = w >> 1; visit(tx, tz, lod - 1); visit(tx + h, tz, lod - 1); visit(tx, tz + h, lod - 1); visit(tx + h, tz + h, lod - 1); return; }
      const k = `${lod},${tx},${tz}`;
      want.set(k, [tx, tz, lod, d]); keys.push(k);
    };
    for (let qz = ctz - r; qz <= ctz + r; qz++) for (let qx = ctx - r; qx <= ctx + r; qx++) {
      if (qx < 0 || qz < 0) continue;
      keys = [];
      visit(qx * W, qz * W, TOP_LOD);
      if (keys.length) wantField.set(`${qx},${qz}`, keys);
    }
    for (const k of tiles.keys()) if (!want.has(k)) tiles.delete(k);
    for (const [fk, f] of fields) if (!wantField.has(fk)) { group.remove(f.mesh); f.mesh.geometry.dispose(); fields.delete(fk); }
    const todo = [...want].filter(([k]) => !tiles.has(k)).sort((a, b) => a[1][3] - b[1][3]);
    for (const [k, [tx, tz, lod]] of todo) {
      if (building >= budget) break;
      tiles.set(k, buildTile(tx, tz, lod));
      building++;
    }
    let waiting = 0;
    for (const [fk, ks] of wantField) {
      const sig = ks.join(' '), f = fields.get(fk);
      if (f && f.sig === sig) continue;
      if (!ks.every(k => tiles.has(k))) { waiting++; continue; }
      const mesh = joinField(ks.map(k => tiles.get(k)));
      if (f) { group.remove(f.mesh); f.mesh.geometry.dispose(); }
      group.add(mesh);
      fields.set(fk, { mesh, sig });
    }
    return Math.max(todo.length - building, waiting);   // tiles still to build (and fields still to join)
  }

  // a place's paths and square become trodden earth (the dirt material), softly edged
  const W0tex = uniforms.tW0.value, W1tex = uniforms.tW1.value;
  function paintEarth(paths, ox = 0, oz = 0) {
    if (!paths) return;
    const shapes = [];
    for (const [cx, cz, r] of paths.circles || []) shapes.push(p => Math.hypot(p[0] - cx - ox, p[1] - cz - oz) - r);
    for (const [ax, az, bx, bz, w] of paths.strips || []) shapes.push(p => {
      const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - ax - ox) * vx + (p[1] - az - oz) * vz) / L));
      return Math.hypot(p[0] - ax - ox - vx * t, p[1] - az - oz - vz * t) - w / 2;
    });
    let minx = Infinity, minz = Infinity, maxx = -Infinity, maxz = -Infinity;
    for (const [cx, cz, r] of paths.circles || []) { minx = Math.min(minx, cx - r); maxx = Math.max(maxx, cx + r); minz = Math.min(minz, cz - r); maxz = Math.max(maxz, cz + r); }
    for (const [ax, az, bx, bz, w] of paths.strips || []) { minx = Math.min(minx, ax - w, bx - w); maxx = Math.max(maxx, ax + w, bx + w); minz = Math.min(minz, az - w, bz - w); maxz = Math.max(maxz, az + w, bz + w); }
    const i0 = Math.max(0, Math.floor((minx + ox - 3 - x0) / step)), i1 = Math.min(nx - 1, Math.ceil((maxx + ox + 3 - x0) / step));
    const j0 = Math.max(0, Math.floor((minz + oz - 3 - z0) / step)), j1 = Math.min(nz - 1, Math.ceil((maxz + oz + 3 - z0) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const p = [x0 + i * step, z0 + j * step];
      let d = Infinity; for (const f of shapes) d = Math.min(d, f(p));
      const k = Math.max(0, Math.min(1, 0.5 - d / 1.6));
      if (k <= 0) continue;
      const n = j * nx + i;
      for (let c = 0; c < 4; c++) { W0[n * 4 + c] = Math.round(W0[n * 4 + c] * (1 - k)); if (c < 3) W1[n * 4 + c] = Math.round(W1[n * 4 + c] * (1 - k)); }
      W0[n * 4 + 2] = Math.min(255, W0[n * 4 + 2] + Math.round(255 * k));
    }
    W0tex.needsUpdate = true; W1tex.needsUpdate = true;
  }
  // for the grass: the heights as a texture (read in its vertex shader) and where grass grows
  const heightTex = new THREE.DataTexture(H, nx, nz, THREE.RedFormat, THREE.FloatType);
  heightTex.needsUpdate = true;
  return {
    group, height, planHeight, inside, meta, update, paintEarth, heightTex, means: colors.userData.means, weights: uniforms.tW0.value, weights2: uniforms.tW1.value,
    setViewDist(d) { viewDist = d; },
    setSoft(v) { uniforms.uSoft.value = v; },
    /** where the land is no ground and is not drawn (the places' holes: [x0, z0, x1, z1], at most eight) */
    setHoles(list) {
      const n = Math.min(8, (list || []).length);
      for (let i = 0; i < n; i++) uniforms.uHoles.value[i].set(list[i][0], list[i][1], list[i][2], list[i][3]);
      if (n !== material.defines.HOLES) { material.defines.HOLES = n; material.needsUpdate = true; }
    },
    /** how wet the ground is (0 .. 1): darker, and smoother so it catches the light */
    /** the season: how dry the grassland is, how much snow lies (0..1) */
    setSeason(dry, snow) { uniforms.uDry.value = dry; uniforms.uSnowCover.value = snow; },
    setWet(v) { uniforms.uWet.value = v; material.roughness = 0.92 - 0.35 * v; },
    setDetail(on) { const v = on ? 1 : 0; if (v !== detail) { detail = v; material.defines.DETAIL = v; material.needsUpdate = true; } },
    get tileCount() { return tiles.size; },
    get fieldCount() { return fields.size; },
  };
}
