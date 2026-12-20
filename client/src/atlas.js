// One draw for many materials. The places' building materials (timber, planks, stone, plaster, thatch, bark and their
// tinted kin: some twenty) differ only in their pictures and a few numbers; joined per material, a village was still
// one draw per material in each cell, in the picture and again in the water's mirror. Here the pictures go into two
// texture arrays (colour, normal), each material's numbers into a little table (tint, roughness, metalness, which
// layer), and every vertex carries the number of its material: the joined meshes of a cell become one.
// The UVs are in metres over the material's repeat already (build.js), so a picture is read with the same UV.
// Left as they are: what has a shader of its own (rock with moss, banners, the city walls), what shines, is seen
// through, is cut out, or has a picture of another kind (DataTexture, a transform of its own).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PROTO = new THREE.MeshStandardMaterial();
const MAX_SIZE = 1024;

const drawable = img => img && img.width > 0 && img.height > 0 && (
  (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) ||
  (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) ||
  (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap));
function texOk(t, srgb) {
  return !!t && drawable(t.image) && t.wrapS === THREE.RepeatWrapping && t.wrapT === THREE.RepeatWrapping &&
    t.offset.x === 0 && t.offset.y === 0 && t.repeat.x === 1 && t.repeat.y === 1 && t.rotation === 0 && t.center.x === 0 && t.center.y === 0 &&
    t.flipY === true && t.channel === 0 && (srgb ? t.colorSpace === THREE.SRGBColorSpace : t.colorSpace !== THREE.SRGBColorSpace);
}
/** a material whose look the shared one gives exactly */
export function joinable(m) {
  return !!m && m.type === 'MeshStandardMaterial' && m.onBeforeCompile === PROTO.onBeforeCompile && m.customProgramCacheKey === PROTO.customProgramCacheKey &&
    Object.keys(m.defines || {}).join() === 'STANDARD' &&
    !m.transparent && m.opacity === 1 && !m.alphaTest && !m.alphaHash && !m.alphaMap && !m.aoMap && !m.lightMap && !m.emissiveMap &&
    m.emissive.r + m.emissive.g + m.emissive.b === 0 && !m.roughnessMap && !m.metalnessMap && !m.bumpMap && !m.displacementMap &&
    !m.envMap && !m.vertexColors && !m.flatShading && !m.wireframe && m.side !== THREE.BackSide && m.envMapIntensity === 1 &&
    m.normalScale.x === 1 && m.normalScale.y === 1 && m.normalMapType === THREE.TangentSpaceNormalMap &&
    !m.polygonOffset && m.depthTest && m.depthWrite && m.colorWrite && m.blending === THREE.NormalBlending && m.fog && m.visible &&
    !m.dithering && !m.clippingPlanes && (!m.map || texOk(m.map, true)) && (!m.normalMap || texOk(m.normalMap, false));
}
const geoOk = g => !!g.attributes.position && !!g.attributes.normal && !Object.keys(g.morphAttributes).length && g.groups.length === 0 &&
  Object.keys(g.attributes).every(k => k === 'position' || k === 'normal' || (k === 'uv' && g.attributes.uv.itemSize === 2));

// pictures into the layers of one array: all at one size (the largest, at most MAX_SIZE), turned upside down as WebGL
// would have done (an array cannot be flipped on its way up)
function layers(images, srgb) {
  let S = 1; for (const im of images) S = Math.max(S, im.width, im.height);
  S = Math.min(MAX_SIZE, S);
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const data = new Uint8Array(S * S * 4 * images.length);
  images.forEach((im, i) => {
    cx.setTransform(1, 0, 0, -1, 0, S); cx.clearRect(0, 0, S, S); cx.drawImage(im, 0, 0, S, S);
    data.set(cx.getImageData(0, 0, S, S).data, i * S * S * 4);
  });
  const t = new THREE.DataArrayTexture(data, S, S, images.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function sharedMaterial(side, tCol, tNor, tMat, dummyC, dummyN) {
  const m = new THREE.MeshStandardMaterial({ map: dummyC, normalMap: dummyN, roughness: 1, metalness: 0, side });
  m.name = 'joined';
  m.onBeforeCompile = sh => {
    sh.uniforms.tColArr = { value: tCol }; sh.uniforms.tNorArr = { value: tNor }; sh.uniforms.tMat = { value: tMat };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMid;\nflat varying float vMid;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMid = aMid;');
    const nm = THREE.ShaderChunk.normal_fragment_maps
      .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN = texture( tNorArr, vec3( vNormalMapUv, mB.x ) ).xyz * 2.0 - 1.0;')
      .replace('normal = normalize( tbn * mapN );', 'if ( mB.x >= 0.0 ) normal = normalize( tbn * mapN );');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2DArray tColArr;\nuniform sampler2DArray tNorArr;\nuniform sampler2D tMat;\nflat varying float vMid;')
      .replace('#include <map_fragment>', `
        vec4 mA = texelFetch( tMat, ivec2( int( vMid + 0.5 ), 0 ), 0 );   // tint, colour layer
        vec4 mB = texelFetch( tMat, ivec2( int( vMid + 0.5 ), 1 ), 0 );   // normal layer, roughness, metalness
        if ( mA.w >= 0.0 ) diffuseColor *= texture( tColArr, vec3( vMapUv, mA.w ) );
        diffuseColor.rgb *= mA.rgb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mB.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mB.z;')
      .replace('#include <normal_fragment_maps>', nm);
  };
  m.customProgramCacheKey = () => 'placejoined';
  return m;
}

/**
 * meshes: joined meshes of the places (their geometry in world space, the group without a transform of its own);
 * cellOf(mesh): the cell a mesh stands in. Those that can be are joined into one mesh per cell (and side, shadow
 * flags, indexed or not); returns how many draws were saved.
 */
export function joinMaterials(group, meshes, cellOf) {
  const ok = meshes.filter(o => joinable(o.material) && geoOk(o.geometry) && o.parent);
  if (ok.length < 2) return 0;
  // the table: one row pair per material; the layers by picture
  const mats = [...new Set(ok.map(o => o.material))];
  if (mats.length > 255) return 0;
  const colImgs = [], norImgs = [], colAt = new Map(), norAt = new Map();
  const layerOf = (t, imgs, at) => { if (!t) return -1; const k = t.source.uuid; if (!at.has(k)) { at.set(k, imgs.length); imgs.push(t.image); } return at.get(k); };
  const table = new Float32Array(mats.length * 2 * 4), N = mats.length;
  mats.forEach((m, i) => {
    const c = layerOf(m.map, colImgs, colAt), n = layerOf(m.normalMap, norImgs, norAt);
    table.set([m.color.r, m.color.g, m.color.b, c], i * 4);
    table.set([n, m.roughness, m.metalness, 0], (N + i) * 4);
  });
  const white = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
  const flat = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
  { const x = flat.getContext('2d'); x.fillStyle = 'rgb(128,128,255)'; x.fillRect(0, 0, 4, 4); }
  const tCol = layers(colImgs.length ? colImgs : [white], true), tNor = layers(norImgs.length ? norImgs : [flat], false);
  const tMat = new THREE.DataTexture(table, N, 2, THREE.RGBAFormat, THREE.FloatType);
  tMat.minFilter = tMat.magFilter = THREE.NearestFilter; tMat.needsUpdate = true;
  const dummyC = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); dummyC.colorSpace = THREE.SRGBColorSpace; dummyC.needsUpdate = true;
  const dummyN = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); dummyN.needsUpdate = true;
  const shared = new Map();   // side -> the shared material
  const sharedFor = side => { if (!shared.has(side)) shared.set(side, sharedMaterial(side, tCol, tNor, tMat, dummyC, dummyN)); return shared.get(side); };

  const buckets = new Map();
  for (const o of ok) {
    const k = [cellOf(o), o.material.side, !!o.geometry.index, o.castShadow, o.receiveShadow].join('|');
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(o);
  }
  const index = new Map(mats.map((m, i) => [m, i]));
  let saved = 0;
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const parts = list.map(o => {
      const g = new THREE.BufferGeometry(), s = o.geometry, n = s.attributes.position.count;
      g.setAttribute('position', s.attributes.position); g.setAttribute('normal', s.attributes.normal);
      g.setAttribute('uv', s.attributes.uv || new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      g.setAttribute('aMid', new THREE.BufferAttribute(new Uint8Array(n).fill(index.get(o.material)), 1));
      if (s.index) g.setIndex(s.index);
      return g;
    });
    let merged = null;
    try { merged = mergeGeometries(parts); } catch (e) { merged = null; }
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, sharedFor(list[0].material.side));
    mesh.castShadow = list[0].castShadow; mesh.receiveShadow = list[0].receiveShadow; mesh.matrixAutoUpdate = false;
    mesh.userData.mats = mats.map(m => (m.name || 'paint') + '#' + m.color.getHexString());   // (aMid -> what it is made of: for measuring a place)
    for (const o of list) { o.parent.remove(o); o.geometry.dispose(); }
    group.add(mesh); mesh.updateMatrixWorld(true);
    saved += list.length - 1;
  }
  return saved;
}
