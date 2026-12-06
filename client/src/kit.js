// People from the kit (content/core/people/kit, baked by tools/bake/kit.py from MakeHuman, CC0): one of two base bodies
// in its underwear, shaped by the look's sliders (shape keys on body, underwear and hair alike, the skeleton's joints
// moved to match), with the look's skin, eyes, hair and brows. The shape is worked into the person's own vertices
// once, when it is made: after that a person is a plain skinned mesh. Files, textures and materials are loaded once
// and shared.
//
// A look (format 3):
//   { v: 3, base: 'm'|'f', age: 'young'|'middleage'|'old', tone: 0..5 (albino .. dark), eyes: 'brown', hair: 'short02' | null, hairColor: '#4a3020',
//     brows: 'eyebrow001', wear: { tunic: '#6f747a', ... },
//     shape: { weight, muscle, african, asian (0..1), nose_wide, ... -1..1 }, height: -1..1 }
// The body's age follows the look's age; only villagers have a shape.age of their own (-1 child .. 1 old).
//
// What is worn: pieces of the kit (kit.json wear), each dyed (its picture is grey). Every piece takes places
// (wearPlaces: head, torso, legs, feet, hands, over): two pieces that share a place are not worn together. What lies
// under a worn piece (skin, underwear, other pieces) is not drawn: the bake marks it (attribute _hide).
// ?skin=2048 in the address takes the skins at MakeHuman's own size (kit/skin2048) instead of the kit's 1024.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

/** a small seeded random (mulberry32): the same seed gives the same person on every screen */
function rng(seed) {
  let a = (typeof seed === 'string' ? [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 7) : seed >>> 0) || 1;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { f: next, pick: list => list[Math.floor(next() * list.length) % list.length], chance: p => next() < p };
}

const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const files = new Map(), textures = new Map(), materials = new Map(), shaped = new Map(), clipsFor = new Map();

const once = (key, make) => { if (!files.has(key)) files.set(key, make()); return files.get(key); };
const gltf = url => once(url, () => loader.loadAsync(url));
const json = url => once(url, () => fetch(url).then(r => r.json()));
const K = base => `${base}/core/people/kit`;
const SKINS = typeof location !== 'undefined' && new URLSearchParams(location.search).get('skin') === '2048' ? 'skin2048' : 'skin';
const HEX = /^#[0-9a-f]{6}$/i;
function texture(url, repeat = 0) {
  const key = url + '|' + repeat;
  if (!textures.has(key)) {
    const t = texLoader.load(url);
    t.flipY = false;   // glTF's UVs
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
    textures.set(key, t);
  }
  return textures.get(key);
}
/**
 * A skin in a tone: the kit has one light skin per age and sex; its colours are moved so that their mean becomes the
 * tone (every pixel by the same factors, so lips, shadows and wrinkles stay what they are to the skin around them).
 * Made once per skin and tone, on a canvas.
 */
function skinTexture(url, tone) {
  const key = url + '|' + tone;
  if (!textures.has(key)) {
    textures.set(key, new THREE.ImageLoader().loadAsync(url).then(img => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
      let r = 0, gg = 0, b = 0, n = 0;
      for (let i = 0; i < p.length; i += 16) {   // the skin's mean: every fourth pixel, not the dark and not the white
        const l = p[i] + p[i + 1] + p[i + 2];
        if (l > 150 && l < 720) { r += p[i]; gg += p[i + 1]; b += p[i + 2]; n++; }
      }
      const t = new THREE.Color(tone).convertLinearToSRGB();
      const f = [t.r * 255 * n / Math.max(1, r), t.g * 255 * n / Math.max(1, gg), t.b * 255 * n / Math.max(1, b)];
      for (let i = 0; i < p.length; i += 4) { p[i] = Math.min(255, p[i] * f[0]); p[i + 1] = Math.min(255, p[i + 1] * f[1]); p[i + 2] = Math.min(255, p[i + 2] * f[2]); }
      g.putImageData(d, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      return tex;
    }));
  }
  return textures.get(key);
}
const material = (key, make) => { if (!materials.has(key)) materials.set(key, make()); return materials.get(key); };

// ---------------------------------------------------------------- looks: rolled, from a villager's description, checked
export const kitCatalogue = base => json(`${K(base)}/kit.json`);

/** a look made safe: only what the kit has; null if it is none (old looks of other formats are none) */
export function checkLook(cat, l, { npc = false } = {}) {
  if (!l || l.v !== 3 || !cat.bases.includes(l.base)) return null;
  const b = l.base, out = { v: 3, base: b };
  out.age = cat.ages.includes(l.age) ? l.age : cat.ages[0];
  out.tone = Number.isInteger(l.tone) && l.tone >= 0 && l.tone < cat.tones.length ? l.tone : 1;
  out.eyes = cat.eyes.includes(l.eyes) ? l.eyes : 'brown';
  out.hair = cat.hair[b].includes(l.hair) ? l.hair : null;
  out.hairColor = cat.hairColors.includes(l.hairColor) ? l.hairColor : cat.hairColors[2];
  out.brows = cat.brows.includes(l.brows) ? l.brows : cat.brows[0];
  out.beard = (cat.beards?.[b] || []).includes(l.beard) ? l.beard : null;
  // what it wears: a piece of the kit in one of the kit's dyes (a piece not named is not worn). A look from before
  // there were clothes says nothing of them: it is dressed as a new one is
  // Two pieces that share a place are not worn together: the first in the kit's list stays. A villager's dyes are
  // its place's own (any colour)
  out.wear = {};
  if (!l.wear || typeof l.wear !== 'object') Object.assign(out.wear, cat.wearDefault || {});
  else {
    const taken = new Set();
    for (const k of cat.wear || []) {
      if (!(npc ? HEX.test(l.wear[k] || '') : (cat.wearColors || []).includes(l.wear[k]))) continue;
      const places = wearPlaces(cat, k);
      if (places.some(x => taken.has(x))) continue;
      places.forEach(x => taken.add(x));
      out.wear[k] = l.wear[k];
    }
  }
  // the sliders: each within its range (a villager's as its place says)
  const clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, Number(v) || 0)) * 100) / 100;
  out.shape = {};
  for (const k of [...cat.shape.body, ...(cat.shape.build || []), ...cat.shape.face, ...cat.shape.origin]) {
    if (cat.shape.only?.[k] && cat.shape.only[k] !== b) continue;   // a slider one body alone has
    const r = npc ? [-1, 1] : cat.shape.range[k] || (cat.shape.origin.includes(k) ? [0, 1] : [-1, 1]);
    const v = clamp(l.shape?.[k], r[0], r[1]);
    if (v) out.shape[k] = v;
  }
  if (npc && l.shape?.age != null) out.shape.age = clamp(l.shape.age, -1, 1);
  out.height = clamp(l.height, -1, 1);
  return out;
}

/** the places a piece takes (a kit without places: each piece its own) */
export const wearPlaces = (cat, k) => cat.wearPlaces?.[k] || [k];

// the eye colours nature gives; the others (cat.eyesMore: red, violet ...) are a player's choice, never rolled
const natural = cat => cat.eyes.filter(e => !(cat.eyesMore && e in cat.eyesMore));

/** a look rolled from a seed (a new player's first look; villagers without a description) */
export function diceLook(cat, seed, opts = {}) {
  const R = rng(seed);
  const base = opts.base || (R.chance(0.5) ? 'm' : 'f');
  const l = checkLook(cat, { v: 3, base, age: R.chance(0.7) ? 'young' : 'middleage', tone: Math.floor(R.f() * cat.tones.length), eyes: R.pick(natural(cat)),
    hair: R.chance(0.94) ? R.pick(cat.hair[base]) : null, hairColor: R.pick(cat.hairColors.slice(0, 7)), brows: R.pick(cat.brows),
    // no two alike: a build and a face of its own, nothing extreme
    shape: Object.fromEntries([...cat.shape.body.map(k => [k, (R.f() - 0.5) * 1.1]), ...cat.shape.face.slice(0, 9).map(k => [k, (R.f() - 0.5) * 1.3])]),
    height: (R.f() - 0.5) * 1.5 });
  l.wear = { ...(cat.wearDefault || {}) };   // dressed, undyed
  return more(cat, l, R);
}

// what came later is rolled last, so that what a seed gave before stays as it was: the build's finer sliders, a beard
function more(cat, l, R, { child = false, beard } = {}) {
  for (const k of [...(cat.shape.build || []), ...cat.shape.face.slice(9)]) {
    const r = cat.shape.range[k] || [-1, 1];
    const v = Math.round(Math.max(r[0], Math.min(r[1], (R.f() - 0.5) * 0.9)) * 100) / 100;
    if (v && !(cat.shape.only?.[k] && cat.shape.only[k] !== l.base)) l.shape[k] = v;
  }
  const beards = cat.beards?.[l.base] || [];
  l.beard = beards.length && !child && R.chance(0.4) ? R.pick(beards) : null;
  if (beard !== undefined) l.beard = beards.includes(beard) ? beard : null;   // as its place says
  return l;
}

/**
 * a villager as its place describes it (body: gender, age, muscle, weight, height 0..1, hair, beard; look: skin and
 * hair colour; wear: [{ piece, color }] what it wears, any colour)
 */
export function lookForNpc(cat, n) {
  const b = n.body, look = n.look || {};
  if (!b) { const l = diceLook(cat, n.seed ?? n.id ?? 'npc'); return { ...l, wear: npcWear(cat, l, n) || l.wear }; }
  const base = (b.gender ?? 1) < 0.5 ? 'f' : 'm';
  const R = rng(n.id || 'npc');
  const two = v => Math.max(-1, Math.min(1, ((v ?? 0.5) - 0.5) * 2));
  const age = /^(young|middleage|old)_/.exec(b.skin || '')?.[1] || ((b.age ?? 0.5) > 0.75 ? 'old' : (b.age ?? 0.5) > 0.5 ? 'middleage' : 'young');
  // its skin: the tone nearest to the colour its place gives it
  const want = /^#[0-9a-f]{6}$/i.test(look.skin || '') ? new THREE.Color(look.skin) : null;
  const far = hex => { const c = new THREE.Color(hex); return (c.r - want.r) ** 2 + (c.g - want.g) ** 2 + (c.b - want.b) ** 2; };
  const tone = want ? cat.tones.reduce((best, hex, i) => far(hex) < far(cat.tones[best]) ? i : best, 0) : 1;
  const l = checkLook(cat, { v: 3, base, age, tone, eyes: R.pick(natural(cat)), hair: b.hair || R.pick(cat.hair[base]),
    hairColor: look.hair, brows: R.pick(cat.brows) }, { npc: true });
  // a child's age is the key to a child; grown people only age a little by the key (their skin says the rest)
  l.shape = { ...l.shape, weight: two(b.weight), muscle: two(b.muscle), age: (b.age ?? 0.5) < 0.3 ? -1 + (b.age ?? 0.5) / 0.3 * 0.4 : two(b.age) * 0.7 };
  l.height = two(b.height);
  l.hairColor = /^#[0-9a-f]{6}$/i.test(look.hair || '') ? look.hair : l.hairColor;   // a villager's hair is as its place says
  more(cat, l, R, { child: (b.age ?? 0.5) < 0.3, beard: b.beard });
  // dressed as its place says (wear); a villager whose place says nothing wears what a new traveller wears, each
  // piece in a dye of its own (rolled last of all)
  const rolled = Object.fromEntries(Object.keys(cat.wearDefault || {}).map(k => [k, R.pick(cat.wearColors)]));
  l.wear = npcWear(cat, l, n) || rolled;
  return l;
}

/** what a villager's place says it wears (wear: [{ piece, color }]), made safe; null if the place says nothing */
function npcWear(cat, l, n) {
  if (!Array.isArray(n.wear)) return null;
  const wear = Object.fromEntries(n.wear.filter(w => w && typeof w.piece === 'string').map(w => [w.piece, w.color]));
  return checkLook(cat, { ...l, wear }, { npc: true }).wear;
}

// ---------------------------------------------------------------- the shape: keys, joints, vertices
// how far a slider at its end drives a key: MakeHuman's own range of weight and muscle is mild (its heaviest body is
// a few centimetres rounder), so the keys are driven past it; underwear, hair and joints follow the same keys
const GAIN = { weight_hi: 2.6, weight_lo: 1.2, muscle_hi: 1.8, muscle_lo: 1.2 };

const BODY_AGE = { young: 0, middleage: 0.35, old: 0.8 };   // the age key a look's age stands for

/** the shape keys' weights from a look's sliders (the body's age from the look's age, if the shape has none) */
function keyWeights(shape = {}, age = 'young') {
  if (shape.age == null) shape = { ...shape, age: BODY_AGE[age] || 0 };
  const w = {};
  const two = (v, hi, lo) => {
    v = Math.max(-1, Math.min(1, v || 0));
    if (v > 0) w[hi] = v * (GAIN[hi] || 1); else if (v < 0) w[lo] = -v * (GAIN[lo] || 1);
  };
  two(shape.weight, 'weight_hi', 'weight_lo');
  two(shape.muscle, 'muscle_hi', 'muscle_lo');
  two(shape.age, 'age_old', 'age_young');
  two(shape.breast, 'breast_hi', 'breast_lo');
  for (const [k, v] of Object.entries(shape)) {
    if (['weight', 'muscle', 'age', 'breast'].includes(k)) continue;
    const x = Math.max(-1, Math.min(1, v || 0));
    if (x) w[k === 'african' ? 'race_african' : k === 'asian' ? 'race_asian' : k] = x;
  }
  return w;
}

/**
 * The mesh's geometry with the shape worked into its vertices (no shape keys left on it): made once per file and
 * shape, shared by everyone of that shape (wkey null: this one's own, to be thrown away with it). The normals stay
 * the base's (the keys carry none).
 */
const unhidden = new Map();
/**
 * The geometry without the skin that lies under what is worn: the bake marks each vertex of body and underwear with
 * the pieces over it (attribute _hide, a bit per piece); a triangle all of whose corners are under a worn piece is
 * left out of the index. The vertices are shared with the full geometry.
 */
const HIDE_MIN = 0;   // triangles: a hidden patch smaller than this stays (see withoutHidden). 40 until the bake of 2026-12-05 marked skin truly under cloth only (kit.py hide_under); 0: nothing stays
function withoutHidden(geom, mask, own) {
  const at = geom.attributes._hide;
  if (!mask || !at || !geom.index) return geom;
  const key = geom.uuid + '|' + mask;
  if (!own && unhidden.has(key)) return unhidden.get(key);
  const src = geom.index.array, keep = [];
  const under = i => (at.getX(i) & mask) !== 0;
  // the hidden triangles in patches (joined by shared corners): only a large patch is skin under cloth. A few lone
  // triangles are skin that merely hung near the cloth when the bake measured (a hand beside the tunic's skirt):
  // left out, they were holes in the hand
  const root = new Map(), find = v => { let r = v; while (root.get(r) !== r) r = root.get(r); root.set(v, r); return r; };
  const hid = [];
  for (let i = 0; i < src.length; i += 3) {
    if (!(under(src[i]) && under(src[i + 1]) && under(src[i + 2]))) { keep.push(src[i], src[i + 1], src[i + 2]); continue; }
    hid.push(i);
    for (let k = 0; k < 3; k++) if (!root.has(src[i + k])) root.set(src[i + k], src[i + k]);
    const r = find(src[i]);
    root.set(find(src[i + 1]), r); root.set(find(src[i + 2]), r);
  }
  const size = new Map();
  for (const i of hid) { const r = find(src[i]); size.set(r, (size.get(r) || 0) + 1); }
  for (const i of hid) if (size.get(find(src[i])) < HIDE_MIN) keep.push(src[i], src[i + 1], src[i + 2]);
  const out = new THREE.BufferGeometry();
  for (const [n, a] of Object.entries(geom.attributes)) out.setAttribute(n, a);
  out.setIndex(keep);
  out.boundingSphere = geom.boundingSphere; out.boundingBox = geom.boundingBox;
  if (own) out.userData.own = true; else unhidden.set(key, out);
  return out;
}

function shapeGeometry(mesh, weights, wkey) {
  const g = mesh.geometry, key = g.uuid + '|' + wkey;
  let made = wkey === null ? null : shaped.get(key);
  if (!made) {
    const out = g.clone();
    const mp = g.morphAttributes.position, d = mesh.morphTargetDictionary;
    if (mp && d) {
      const pos = out.attributes.position.clone();
      for (const [k, w] of Object.entries(weights)) {
        const m = mp[d[k]];
        if (!m || !w) continue;
        for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + m.getX(i) * w, pos.getY(i) + m.getY(i) * w, pos.getZ(i) + m.getZ(i) * w);
      }
      out.setAttribute('position', pos);
    }
    out.morphAttributes = {};
    made = out;
    if (wkey !== null) shaped.set(key, out); else out.userData.own = true;
  }
  mesh.geometry = made;
  mesh.morphTargetInfluences = undefined; mesh.morphTargetDictionary = undefined;
}

/**
 * The skeleton at rest, its joints where the shape keys put them (a child's knees are lower, not just smaller).
 * The rest pose comes from the skin's inverse bind matrices (the bones as loaded may stand in some pose): each joint
 * keeps its rest rotation and moves to its new place; every bone's local position follows from that, and every
 * mesh (body and parts) is bound to these new rests. Returns the new inverse bind matrix per bone name and where the
 * hips rest in their parent's space (for the clips' hip track).
 */
function fitJoints(root, info, weights) {
  root.updateMatrixWorld(true);
  let ref = null;
  root.traverse(o => { if (o.isSkinnedMesh && (!ref || o.skeleton.bones.length > ref.skeleton.bones.length)) ref = o; });
  const W = new Map(), W2 = new Map();
  ref.skeleton.bones.forEach((bone, i) => W.set(bone.name, ref.skeleton.boneInverses[i].clone().invert()));
  const p = new THREE.Vector3();
  for (const [name, m] of W) {
    const j = info.joints[name];
    p.setFromMatrixPosition(m);
    if (j) {
      p.set(...j);
      for (const [k, w] of Object.entries(weights)) {
        const d = info.jointKeys[k]?.[name];
        if (d) p.x += d[0] * w, p.y += d[1] * w, p.z += d[2] * w;
      }
    }
    W2.set(name, m.clone().setPosition(p));
  }
  const inv = new Map([...W2].map(([n, m]) => [n, m.clone().invert()]));
  let hips = new THREE.Vector3();
  for (const bone of ref.skeleton.bones) {
    const parent = bone.parent;
    const pm = parent && W2.has(parent.name) ? W2.get(parent.name) : (parent ? parent.matrixWorld : new THREE.Matrix4());
    const now = new THREE.Vector3().setFromMatrixPosition(W2.get(bone.name)).applyMatrix4(pm.clone().invert());
    bone.position.copy(now);
    if (bone.name === 'pelvis') hips = now.clone();
  }
  root.updateMatrixWorld(true);
  return { inv, hips };
}

/** bind a skinned mesh to the person's bones (by name) at their new rest */
function rebind(mesh, bones, inv) {
  const bs = mesh.skeleton.bones.map(x => bones.get(x.name) || x);
  const is = mesh.skeleton.bones.map((x, i) => inv.get(x.name) || mesh.skeleton.boneInverses[i]);
  mesh.bind(new THREE.Skeleton(bs, is), mesh.bindMatrix);
}

/**
 * The clips (one set for everyone: every person has the skeleton), the hips' track fitted to this body: the library
 * moves its hips about its own rest; here they move about this body's rest, by as much more or less as this body's
 * hips are higher or lower (a child bobs less). Only the hips move bones; every other bone keeps its length.
 */
function clips(base, hips) {
  const key = hips.toArray().map(x => x.toFixed(3)).join(',');
  if (!clipsFor.has(key)) {
    clipsFor.set(key, Promise.all([gltf(`${K(base)}/anim.glb`), gltf(`${K(base)}/strafe.glb`), gltf(`${K(base)}/stand.glb`), gltf(`${K(base)}/sit.glb`), gltf(`${K(base)}/work.glb`)]).then(([anim, side, stand, sit, work]) => {
      const ual = anim.scene.getObjectByName('pelvis')?.position || hips;
      const k = hips.length() / Math.max(1e-6, ual.length());
      return [...anim.animations, ...side.animations, ...stand.animations, ...sit.animations, ...work.animations].map(closed).map(c => new THREE.AnimationClip(c.name, c.duration, c.tracks
        .filter(t => !t.name.endsWith('.scale') && (!t.name.endsWith('.position') || t.name.startsWith('pelvis.')))
        .map(t => {
          if (!t.name.endsWith('.position')) return t;
          const t2 = t.clone();
          for (let i = 0; i < t2.values.length; i += 3) {
            t2.values[i] = hips.x + (t2.values[i] - ual.x) * k;
            t2.values[i + 1] = hips.y + (t2.values[i + 1] - ual.y) * k;
            t2.values[i + 2] = hips.z + (t2.values[i + 2] - ual.z) * k;
          }
          return t2;
        })));
    }));
  }
  return clipsFor.get(key);
}

/**
 * A clip that loops without a jolt: one whose last key is not its first again (the library's jog ends a frame short:
 * the hips would jump 2 cm at every turn of the loop, and the own eyes with them) gets one more key, a frame later,
 * that is the first again.
 */
function closed(clip) {
  let open = false, step = Infinity;
  for (const t of clip.tracks) {
    const n = t.getValueSize(), v = t.values, last = v.length - n;
    let d = 0;
    for (let i = 0; i < n; i++) d = Math.max(d, Math.abs(v[i] - v[last + i]));
    if (n === 4) { let e = 0; for (let i = 0; i < n; i++) e = Math.max(e, Math.abs(v[i] + v[last + i])); d = Math.min(d, e); }   // q and -q are one turn
    if (d > 0.008) open = true;
    for (let i = 1; i < t.times.length; i++) step = Math.min(step, t.times[i] - t.times[i - 1]);
  }
  if (!open || !isFinite(step)) return clip;
  const end = clip.duration + step;
  const tracks = clip.tracks.map(t => {
    const n = t.getValueSize();
    const times = new Float32Array(t.times.length + 1), values = new Float32Array(t.values.length + n);
    times.set(t.times); times[t.times.length] = end;
    values.set(t.values); values.set(t.values.subarray(0, n), t.values.length);
    return new t.constructor(t.name, times, values);
  });
  return new THREE.AnimationClip(clip.name, end, tracks);
}

/** a person ready for figure.js's createBody: { scene, animations } */
/** opts.share: false for a figure that is tried and thrown away (the creator): its shape is not kept for others */
export async function buildPerson(contentBase, look, { share = true } = {}) {
  const F = K(contentBase), cat = await kitCatalogue(contentBase);
  const l = checkLook(cat, look, { npc: true }) || diceLook(cat, 'fallback');
  const b = l.base;
  const info = await json(`${F}/${b}.json`);
  const weights = keyWeights(l.shape, l.age);
  const wkey = Object.entries(weights).sort().map(([k, v]) => `${k}:${v.toFixed(3)}`).join(',');
  const want = [gltf(`${F}/${b}_body.glb`), gltf(`${F}/${b}_brows_${l.brows}.glb`)];
  if (l.hair) want.push(gltf(`${F}/${b}_hair_${l.hair}.glb`));
  const worn = (cat.wear || []).filter(k => l.wear?.[k]);
  if (l.hair && worn.some(k => (cat.wearNoHair || []).includes(k))) { l.hair = null; want.pop(); }   // under a hood no hair is drawn
  if (l.beard) want.push(gltf(`${F}/${b}_beard_${l.beard}.glb`));
  for (const k of worn) want.push(gltf(`${F}/${b}_wear_${k}.glb`));
  const hide = worn.reduce((m, k) => m | (1 << cat.wear.indexOf(k)), 0);
  const [skin, body, ...rest] = await Promise.all([skinTexture(`${F}/${SKINS}/${l.age}_${b === 'm' ? 'male' : 'female'}.jpg`, cat.tones[l.tone]), ...want]);
  const root = cloneSkinned(body.scene);
  const { inv, hips } = fitJoints(root, info, weights);
  const bones = new Map();
  root.traverse(o => { if (o.isBone) bones.set(o.name, o); });
  const finish = m => { m.castShadow = true; m.frustumCulled = false; shapeGeometry(m, weights, share ? wkey : null); rebind(m, bones, inv); };

  // the body: skin, eyes, lashes, underwear
  root.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const n = o.name.toLowerCase();
    if (n.includes('eyes')) {
      o.material = material('eyes|' + l.eyes, () => new THREE.MeshStandardMaterial({ map: texture(`${F}/eyes/${l.eyes}.jpg`), roughness: 0.25 }));
    } else if (n.includes('lashes')) {
      o.material = material('lashes', () => new THREE.MeshStandardMaterial({ map: texture(`${F}/hair/eyelashes01.png`), alphaTest: 0.5,
        side: THREE.DoubleSide, color: 0x222222 }));
    } else if (n.includes('underwear')) {
      o.material = material('underwear', () => new THREE.MeshStandardMaterial({ map: texture(`${F}/tex/linen.jpg`, 40), color: 0xd9cfb6,
        roughness: 0.95, side: THREE.DoubleSide }));
    } else {
      o.material = material(`skin|${b}|${l.age}|${l.tone}`, () => new THREE.MeshStandardMaterial({ map: skin, roughness: 0.62 }));
    }
    finish(o);
    if (hide && !n.includes('eyes') && !n.includes('lashes')) o.geometry = withoutHidden(o.geometry, hide, !share);
  });

  // brows and hair: each one's mesh joins this skeleton (its own bones by name), shaped as the body is
  const kinds = [{ color: l.hairColor, tex: `${F}/hair/${l.brows}.png`, dark: true }];
  if (l.hair) kinds.push({ color: l.hairColor, tex: `${F}/hair/${l.hair}.png` });
  if (l.beard) kinds.push({ color: l.hairColor, tex: `${F}/hair/${cat.beardTex[l.beard]}.png`, repeat: 1, dark: true });
  for (const k of worn) {
    const [file, repeat] = cat.wearTex?.[k] || ['wear_' + k, 0];
    kinds.push({ wear: true, color: l.wear[k], tex: `${F}/tex/${file}.jpg`, repeat });
  }
  rest.forEach((g, i) => {
    const kind = kinds[i];
    const part = cloneSkinned(g.scene), meshes = [];
    part.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    for (const m of meshes) {
      m.removeFromParent();
      root.add(m);
      finish(m);
      if (kind.wear) {   // a piece of clothing: its picture is grey, the dye its colour; what is under another piece is not drawn
        m.material = material(['wear', kind.tex, kind.color].join('|'), () => new THREE.MeshStandardMaterial({ map: texture(kind.tex, kind.repeat || 0),
          color: new THREE.Color(kind.color), roughness: 0.9, side: THREE.DoubleSide }));
        if (hide) m.geometry = withoutHidden(m.geometry, hide, !share);
        continue;
      }
      const solid = material(['hair', kind.tex, kind.color, kind.dark ? 'd' : ''].join('|'), () => {
        const c = new THREE.Color(kind.color);
        if (kind.dark) c.multiplyScalar(0.75);   // brows a little darker than the hair
        return new THREE.MeshStandardMaterial({ map: texture(kind.tex, kind.repeat || 0), color: c, alphaTest: 0.62, side: THREE.DoubleSide, roughness: 0.75 });
      });
      m.material = solid;
      // the soft fringe over the solid middle: clean edges, not ragged ones
      const soft = material(['fringe', kind.tex, kind.color, kind.dark ? 'd' : ''].join('|'), () => {
        const s = solid.clone(); s.transparent = true; s.alphaTest = 0.08; s.depthWrite = false; s.side = THREE.FrontSide; return s;
      });
      const fringe = new THREE.SkinnedMesh(m.geometry, soft);
      fringe.bind(m.skeleton, m.bindMatrix); fringe.renderOrder = 2; fringe.frustumCulled = false;
      root.add(fringe);
    }
  });

  // height: the whole figure scaled (feet stay on the ground: the root is at the feet)
  const outer = new THREE.Group();
  outer.add(root);
  // the soles on the ground, whatever the shape did to the legs
  for (const [k, w] of Object.entries(weights)) root.position.y -= (info.ground?.[k] || 0) * w;
  outer.scale.setScalar(1 + 0.08 * Math.max(-1, Math.min(1, l.height || 0)));
  return { scene: outer, animations: await clips(contentBase, hips) };
}
