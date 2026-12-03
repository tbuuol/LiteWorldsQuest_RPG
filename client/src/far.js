// The far land: what lies beyond the ground tiles, out to the horizon. Made once at load, from what is there already
// (the heights, the land kinds, the map of the crowns): no files of its own. Two coarse sheets, one material, two draws:
//   the map    every 16 m of the whole map, coloured as its ground is on average, the woods a dark cover lifted to
//              the height of their crowns (so a far wood has a body and an edge against the sky);
//   the rim    beyond the map's border the land goes on (every 64 m, 2.5 km out): the border's own heights run out
//              into hills made of noise, wooded low down, bare rock high up; where the border lies in the sea, sea.
// Near the player the real ground is drawn instead: the sheet is cut out exactly where a ground tile lies (the same
// rule the ground lays its tiles by), so the two never lie over each other (two skins a hand apart, a kilometre
// away, fight for every pixel). Rock on steep and high ground and the snow of the heights are the ground's own rules.
// The haze does the rest: how far one really sees is the quality level's and the weather's matter, not this file's.

import * as THREE from 'three';

const STEP = 16, RIM_STEP = 64, RIM = 2496;        // metres; the rim's width is whole rim steps
const WOOD_HIGH = 9;                                // how high a closed wood's cover lies over its ground (m)
const WOOD = [0.030, 0.050, 0.024], WOOD_PINE = [0.022, 0.040, 0.024];   // a wood from afar (linear), leaf and pine
const LOWER = 0.5;                                  // the sheet lies this much under the real ground (its edge under the tiles' skirts)
const TILE = 64, TILE_REACH = 0.7;                  // the ground's tiles (ground.js): their size, and how far past the view they count
const SNOW = [0.80, 0.83, 0.88];

const hash = (a, b, s) => { const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
function noise(x, z, s) { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
const fbm = (x, z, s) => noise(x, z, s) * 0.55 + noise(x * 2.1, z * 2.1, s + 1) * 0.28 + noise(x * 4.3, z * 4.3, s + 2) * 0.17;
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** ground: heights, land kinds, the ground textures' mean colours; flora: the map of the crowns */
export function createFar(ground, flora, scene) {
  const { nx, step, sea } = ground.meta, [x0, z0, x1, z1] = ground.meta.extent;
  const W0 = ground.weights.image.data, W1 = ground.weights2.image.data, M = ground.means;   // grass forest dirt moss | rock road sand
  const can = flora.canopy.image.data, cw = flora.canopy.image.width, ch = flora.canopy.image.height, [cx0, cz0, cx1, cz1] = flora.canopyExtent;
  // how much crown stands over the 16 m around a spot (and how much of it pine)
  const crowns = (x, z) => {
    const i0 = Math.floor((x - STEP / 2 - cx0) / (cx1 - cx0) * cw), j0 = Math.floor((z - STEP / 2 - cz0) / (cz1 - cz0) * ch), n = Math.round(STEP / ((cx1 - cx0) / cw));
    let r = 0, g = 0;
    for (let j = j0; j < j0 + n; j += 2) for (let i = i0; i < i0 + n; i += 2) { if (i < 0 || j < 0 || i >= cw || j >= ch) continue; const k = (j * cw + i) * 2; r += can[k]; g += can[k + 1]; }
    const cells = (n / 2) * (n / 2) * 200;
    return [Math.min(1, r / cells), r > 0 ? g / r : 0];
  };

  const sheets = [];
  function sheet(gx0, gz0, cols, rows, s, at, keep) {
    const pos = new Float32Array((cols + 1) * (rows + 1) * 3), col = new Float32Array(pos.length), raise = new Float32Array((cols + 1) * (rows + 1)), ind = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const k = j * (cols + 1) + i, x = gx0 + i * s, z = gz0 + j * s, v = at(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = v.h; pos[k * 3 + 2] = z; col.set(v.c, k * 3); raise[k] = v.raise;
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (keep && !keep(gx0 + i * s, gz0 + j * s)) continue;
      const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1; ind.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aRaise', new THREE.BufferAttribute(raise, 1)); g.setIndex(ind); g.computeVertexNormals();
    return g;
  }
  // the ground's own rules for the heights (ground.js): rock on steep ground and more of it the higher, snow above
  // about 210 m where it can lie
  const high = (x, z, h, c, grass) => {
    const gx = (ground.height(x + 8, z) - ground.height(x - 8, z)) / 16, gz = (ground.height(x, z + 8) - ground.height(x, z - 8)) / 16;
    const slope = 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz);
    const rock = Math.min(1, sstep(0.17, 0.40, slope) + sstep(120, 260, h) * 0.55), snow = sstep(195, 235, h + (grass - 0.5) * 20) * (1 - sstep(0.30, 0.55, slope));
    for (let k = 0; k < 3; k++) { c[k] += (M[4][k] - c[k]) * rock; c[k] += (SNOW[k] - c[k]) * snow; }
    return c;
  };
  const wood = (c, pine, into) => { const w = sstep(0.08, 0.6, c); for (let k = 0; k < 3; k++) into[k] += ((pine > 0.5 ? WOOD_PINE : WOOD)[k] - into[k]) * w; return into; };

  // the map: the ground's own mix of materials at each spot, as one colour
  const mapAt = (x, z) => {
    const i = (Math.min(ground.meta.nz - 1, Math.round((z - z0) / step)) * nx + Math.min(nx - 1, Math.round((x - x0) / step))) * 4;
    const w = [W0[i], W0[i + 1], W0[i + 2], W0[i + 3], W1[i], W1[i + 1], W1[i + 2]], sum = w.reduce((a, v) => a + v, 0) || 1, c = [0, 0, 0];
    for (let m = 0; m < 7; m++) for (let k = 0; k < 3; k++) c[k] += M[m][k] * w[m] / sum;
    const [cr, pine] = crowns(x, z), h = ground.height(x, z);
    return { h: h - LOWER, c: wood(cr, pine, high(x, z, h, c, w[0] / 255)), raise: cr * WOOD_HIGH };
  };
  // the rim: the border's heights run out into hills of noise
  const rimAt = (x, z) => {
    const bx = Math.max(x0, Math.min(x1, x)), bz = Math.max(z0, Math.min(z1, z)), out = Math.hypot(x - bx, z - bz), e = ground.height(bx, bz);
    if (out === 0) { const m = mapAt(x, z); if (x > x0 && x < x1 && z > z0 && z < z1) m.h -= 8; return m; }   // under the map's own sheet, one step in
    const land = sstep(-1, 8, e - sea), t = sstep(0, 700, out);
    const hills = sea - 6 + land * (25 + 260 * Math.pow(fbm(x / 1100, z / 1100, 5), 1.4) + 30 * fbm(x / 240, z / 240, 9));
    const h = e + (hills - e) * t;
    const rock = sstep(150, 240, h + 40 * (noise(x / 180, z / 180, 3) - 0.5)), c = [0, 0, 0];
    const snow = sstep(195, 235, h + 20 * (noise(x / 90, z / 90, 7) - 0.5));
    for (let k = 0; k < 3; k++) { c[k] = h < sea + 0.6 ? M[6][k] : M[0][k] * 0.75 + M[1][k] * 0.25 + (M[4][k] - M[0][k] * 0.75 - M[1][k] * 0.25) * rock; c[k] += (SNOW[k] - c[k]) * snow; }
    const cr = h < sea + 1 ? 0 : sstep(0.42, 0.62, fbm(x / 420, z / 420, 14)) * (1 - sstep(130, 200, h)) * t + (1 - t) * crowns(bx, bz)[0];
    return { h: h - LOWER, c: wood(cr, noise(x / 700, z / 700, 21), c), raise: cr * WOOD_HIGH };
  };

  const U = { uFarEye: { value: new THREE.Vector2() }, uFarCut: { value: 500 }, uFarOrg: { value: new THREE.Vector2(x0, z0) }, uFarTrees: { value: 600 }, uFarSnow: { value: 0 }, uFarIn: { value: 1 } };
  const material = (inside, side = THREE.FrontSide) => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side });
    const u = { ...U, uFarIn: { value: inside } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = `attribute float aRaise; uniform vec2 uFarEye, uFarOrg; uniform float uFarTrees, uFarCut, uFarIn; varying float vFarD; varying vec2 vFarXZ;
        // does the ground draw the tile this spot belongs to? (its middle within the view, ground.js)
        float farDrawn(vec2 p) { return step(distance(uFarOrg + (floor((p - uFarOrg) / ${TILE}.0) + 0.5) * ${TILE}.0, uFarEye) - ${(TILE * TILE_REACH).toFixed(1)}, uFarCut); }
` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vFarD = distance(transformed.xz, uFarEye); vFarXZ = transformed.xz;
        // under the ground's own tiles the sheet runs on, sunk beneath them (a seam cut exactly at the tiles' edge
        // showed the sky wherever the sheet's edge stood higher than the tile's); its points on the outer edge stay
        if (uFarIn > 0.5) transformed.y -= 12.0 * farDrawn(transformed.xz + vec2(1.0, 1.0)) * farDrawn(transformed.xz + vec2(-1.0, 1.0)) * farDrawn(transformed.xz + vec2(1.0, -1.0)) * farDrawn(transformed.xz + vec2(-1.0, -1.0));
        // the woods' cover rises where the single trees end (nearer, the trees themselves stand on the ground)
        transformed.y += aRaise * smoothstep(uFarTrees - 140.0, uFarTrees + 40.0, vFarD);`);
      sh.fragmentShader = 'uniform float uFarCut, uFarSnow, uFarIn; uniform vec2 uFarEye, uFarOrg; varying float vFarD; varying vec2 vFarXZ;\n' + sh.fragmentShader
        .replace('void main() {', `void main() {
	// cut out under the ground's tiles, but not under their outermost ring (there the sheet lies sunk beneath them)
	if (uFarIn > 0.5 && distance(uFarOrg + (floor((vFarXZ - uFarOrg) / ${TILE}.0) + 0.5) * ${TILE}.0, uFarEye) - ${(TILE * TILE_REACH).toFixed(1)} <= uFarCut - ${(TILE * 1.5).toFixed(1)}) discard;`)
        .replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.83, 0.88), uFarSnow * 0.9);');
    };
    mat.customProgramCacheKey = () => 'far:3';
    return mat;
  };
  const add = (g, inside, side) => { const m = new THREE.Mesh(g, material(inside, side)); m.frustumCulled = false; m.matrixAutoUpdate = false; scene.add(m); sheets.push(m); };
  add(sheet(x0, z0, Math.round((x1 - x0) / STEP), Math.round((z1 - z0) / STEP), STEP, mapAt), 1);
  const rx0 = x0 - RIM, rz0 = z0 - RIM;
  add(sheet(rx0, rz0, Math.round((x1 - x0 + 2 * RIM) / RIM_STEP), Math.round((z1 - z0 + 2 * RIM) / RIM_STEP), RIM_STEP, rimAt,
    // only the cells that reach the border or lie outside it
    (x, z) => x < x0 + RIM_STEP || x >= x1 - RIM_STEP || z < z0 + RIM_STEP || z >= z1 - RIM_STEP), 0);
  // the curtain: along the border the map knows its heights every ${STEP} m, the rim every ${RIM_STEP} m, so between
  // the rim's points the two edges part (by more than a hundred metres where the border crosses a mountain). A
  // wall along the border, from the map's edge down to the rim's, closes that
  {
    const pos = [], col = [], raise = [], ind = [], q = RIM_STEP / STEP;
    const run = (ax, az, bx, bz) => {
      const n = Math.round(Math.hypot(bx - ax, bz - az) / STEP), first = pos.length / 3;
      const hAt = k => ground.height(ax + (bx - ax) * k / n, az + (bz - az) * k / n);
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, v = mapAt(x, z);
        const k0 = Math.floor(k / q) * q, k1 = Math.min(n, k0 + q), f = (k - k0) / q, rim = hAt(k0) * (1 - f) + hAt(k1) * f - LOWER;
        pos.push(x, v.h, z, x, Math.min(v.h, rim) - 1, z); col.push(...v.c, ...v.c); raise.push(v.raise, 0);
        if (k < n) { const a = first + k * 2; ind.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
      }
    };
    run(x0, z0, x1, z0); run(x1, z0, x1, z1); run(x1, z1, x0, z1); run(x0, z1, x0, z0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aRaise', new THREE.Float32BufferAttribute(raise, 1)); g.setIndex(ind); g.computeVertexNormals();
    add(g, 0, THREE.DoubleSide);
  }

  return {
    /** view: how far the ground tiles reach; trees: how far the single trees (m) */
    configure(view, trees) { U.uFarCut.value = view; U.uFarTrees.value = trees; },
    update(px, pz) { U.uFarEye.value.set(px, pz); },
    /** how much snow lies (0..1) */
    setSnow(v) { U.uFarSnow.value = v; },
    set visible(v) { for (const m of sheets) m.visible = v; },
    get tris() { return sheets.reduce((a, m) => a + m.geometry.index.count / 3, 0); },
  };
}
