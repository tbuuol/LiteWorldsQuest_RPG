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
// The skins are at MakeHuman's own size (kit/skin2048); ?skin=1024 in the address takes the smaller set (kit/skin).
// The long pieces (kit.json wearHem: robe, long skirt) hang below the hips: a few springs carry their cloth (see
// "hanging hems" below; ?springs=0 leaves them as the skeleton alone carries them). The person's group has
// userData.springs = { update(dt) } (or null): figure.js calls it every frame, after the mixer.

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
const SKINS = typeof location !== 'undefined' && new URLSearchParams(location.search).get('skin') === '1024' ? 'skin' : 'skin2048';
const HEX = /^#[0-9a-f]{6}$/i;
const SEAT_H = 0.5;          // metres: the seat the clips sit down on
const FIGURE_ROUND = 2.6;   // metres about a figure's middle that hold it in every pose (the sphere it is culled by)
const SPRINGS = typeof location === 'undefined' || new URLSearchParams(location.search).get('springs') !== '0';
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
    out.userData = {};   // (a clone has its source's userData itself, not a copy: what is kept there per shape — legs, hem — would be everyone's)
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
let libHips = 0;   // how high the library's hips rest (known once its clips are loaded)
function clips(base, hips) {
  const key = hips.toArray().map(x => x.toFixed(3)).join(',');
  if (!clipsFor.has(key)) {
    clipsFor.set(key, Promise.all([gltf(`${K(base)}/anim.glb`), gltf(`${K(base)}/strafe.glb`), gltf(`${K(base)}/stand.glb`), gltf(`${K(base)}/sit.glb`), gltf(`${K(base)}/work.glb`),
      // blows, a flinch, a fall (tools/bake: fight.glb; fight.json: each clip's length and the moment of its impact): a kit without them shows none
      gltf(`${K(base)}/fight.glb`).catch(() => null), json(`${K(base)}/fight.json`).catch(() => null)]).then(([anim, side, stand, sit, work, fight, fightMeta]) => {
      const ual = anim.scene.getObjectByName('pelvis')?.position || hips;
      const k = hips.length() / Math.max(1e-6, ual.length());
      libHips = ual.length();
      const all = [...[...anim.animations, ...side.animations, ...stand.animations, ...sit.animations, ...work.animations].map(closed), ...(fight ? fight.animations : [])].map(c => new THREE.AnimationClip(c.name, c.duration, c.tracks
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
      all.fight = (fightMeta && typeof fightMeta === 'object' && fightMeta) || {};
      return all;
    }));
  }
  return clipsFor.get(key);
}

/** the game's clips fitted to a body whose hips rest at `hips` (for bodies not made by this kit: bench/human) */
export const kitClips = (base, hips) => clips(base, hips);
/** how much a seated body of this scale and these hips is lifted to sit on the seat, not in it (as buildPerson reckons it; after its clips are loaded) */
export const seatUpFor = (scale, hips) => libHips ? SEAT_H * (1 - scale * hips.length() / libHips) : 0;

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

// ---------------------------------------------------------------- hanging hems (robe, long skirt)
// The cloth of a long piece below the hips hangs: a small lattice of points about the legs (HEM_C around, HEM_R
// down, the top row held at the hips by the skeleton). Each point is drawn to where it would hang under the point
// above it, trails as the person goes, keeps its length, stays above the ground and is pushed outwards (as its
// column lies about the hips) until it is clear of the legs (capsules: thigh, calf, foot, heel): the legs are
// within the cloth. Below the hips the piece's vertices go with the lattice and no longer with the leg bones
// (attribute hem: a vertex's column, row and how near to a leg it lies at rest; uniform hemOff: how far each point
// is from its rest; between the top row and the next the cloth passes from the skeleton to the lattice, hemPart).
// After that each vertex is itself cleared of the capsules in the shader, so no leg shows through between points.
// Where both thighs are lifted (seated, crouched, lying) the cloth is the skeleton's again (uniform hemMix), and
// with the springs off (?springs=0) the piece is as it was baked. No bones, nothing baked for it.
const HEM_C = 16, HEM_R = 5, HEM_N = HEM_C * (HEM_R + 1);
const HEM_STEP = 1 / 60, HEM_STEPS = 6;   // a fixed step, at most so many a frame (a slow frame is not caught up)
const HEM_PULL = 0.07, HEM_DRAG = 0.3;    // how hard a point is drawn to where it hangs, how much of its speed it loses (a step)
const HEM_OFF = 0.03, HEM_SKIN = 0.014;   // a point of the lattice stays this far off a leg, a vertex this far
const HEM_SLOPE = '2.5';                  // beside a leg the cloth runs back no steeper than this (shader)
const HEM_SHOE = 0.02;                    // a shoe is this much thicker than the foot in it
const HEM_TRAIL = 0.035;                  // seconds: the hem trails by as far as the person goes in this time
const LEGS = ['thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
const LEG_CAPS = [['thigh_l', 'calf_l'], ['calf_l', 'foot_l'], ['foot_l', 'ball_l'], ['foot_l', 'heel_l'], ['thigh_r', 'calf_r'], ['calf_r', 'foot_r'], ['foot_r', 'ball_r'], ['foot_r', 'heel_r']];
const CAPS = LEG_CAPS.length;
const HEM_GLSL = `
attribute vec3 hem;
uniform vec3 hemOff[${HEM_N}];
uniform vec3 hemLegA[${CAPS}], hemLegB[${CAPS}];
uniform vec2 hemLegR[${CAPS}];
uniform float hemMix, hemTurn;
float hemPart() { return smoothstep(0.5, 1.5, hem.y) * hemMix; }   // how much of a vertex is the lattice's
vec3 hemAt(vec3 h) {
  float c = floor(h.x), r = floor(h.y);
  int a = int(mod(c, ${HEM_C}.0)), b = int(mod(c + 1.0, ${HEM_C}.0));
  int i = int(r) * ${HEM_C}, j = int(min(r + 1.0, ${HEM_R}.0)) * ${HEM_C};
  return mix(mix(hemOff[i + a], hemOff[i + b], h.x - c), mix(hemOff[j + a], hemOff[j + b], h.x - c), h.y - r);
}
// a vertex with the lattice, then outwards until it is clear of every leg (the lattice is coarse: this keeps each
// vertex off the skin); hem.z: where the cloth lies closer to a leg at rest than the capsules say, they are so much less
vec3 hemHung(vec3 skinned) {
  if (hem.y <= 0.0 || hemMix <= 0.0) return skinned;
  float part = hemPart();
  vec3 p = mix(skinned, position + hemAt(hem), part);
  float turn = hem.x * ${(2 * Math.PI / HEM_C).toFixed(6)} + hemTurn, push = smoothstep(0.0, 0.3, hem.y) * smoothstep(0.0, 0.3, hemMix);
  vec2 o = vec2(sin(turn), cos(turn));
  // where the cloth passes from the skeleton to the lattice it is no further in than the skeleton has it (a thigh
  // that swings forward takes the cloth before it along), and as high
  float held = 1.0 - smoothstep(1.0, 1.7, hem.y);
  p.xz += o * max(0.0, dot(skinned.xz - p.xz, o)) * held;
  p.y = mix(p.y, skinned.y, held * hemMix);
  for (int n = 0; n < 2; n++) for (int k = 0; k < ${CAPS}; k++) {
    vec3 ab = hemLegB[k] - hemLegA[k];
    float t = clamp(dot(p - hemLegA[k], ab) / dot(ab, ab), 0.0, 1.0);
    vec3 w = p - hemLegA[k] - ab * t;
    float far = mix(hemLegR[k].x, hemLegR[k].y, t) * hem.z, b = dot(w.xz, o), side = dot(w, w) - b * b;
    // (beside a leg the cloth runs back from it at a slope, not straight: no step from a vertex before the leg to its neighbour past it)
    float s = sqrt(max(side, 0.0)), deep = s < far ? sqrt(far * far - side) : (far - s) * ${HEM_SLOPE};
    if (far > 0.0) p.xz += o * max(0.0, deep - b) * push;
  }
  return p;
}`;
const HEM_BONES = /^(pelvis|spine_01|thigh|calf|foot|ball)/;
/** where a mesh's bones rest (by name), from its inverse bind matrices */
function restOf(mesh) {
  const out = {};
  mesh.skeleton.bones.forEach((b, i) => { out[b.name] = new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert()); });
  return out;
}

/** nearest point of the stretch a..b to p: how far along (0..1) */
function along(px, py, pz, c, o) {
  const dx = c[o + 3] - c[o], dy = c[o + 4] - c[o + 1], dz = c[o + 5] - c[o + 2];
  const t = ((px - c[o]) * dx + (py - c[o + 1]) * dy + (pz - c[o + 2]) * dz) / Math.max(1e-9, dx * dx + dy * dy + dz * dz);
  return Math.max(0, Math.min(1, t));
}

/**
 * The legs of a body as capsules (thigh, calf, foot, heel on either side), each with a radius at either end: measured
 * on the skin (the bake's zones), so a heavy body has heavy legs.
 * { radii: [ra, rb] per capsule, rest: the capsules at rest, heel: where the heels rest (they go with the feet) }
 */
function legCapsules(mesh) {
  const g = mesh.geometry;
  if (g.userData.legs !== undefined) return g.userData.legs;
  const rest = restOf(mesh), zone = g.attributes._zone, pos = g.attributes.position;
  if (!zone || LEGS.some(n => !rest[n])) return g.userData.legs = null;
  const caps = new Float32Array(48), radii = [];
  // the heel: behind the ankle by half the foot's length, a little above the sole
  for (const s of ['l', 'r']) rest['heel_' + s] = new THREE.Vector3(rest['foot_' + s].x, rest['ball_' + s].y + 0.03, rest['foot_' + s].z - 0.55 * (rest['ball_' + s].z - rest['foot_' + s].z));
  LEG_CAPS.forEach(([a, b], k) => { rest[a].toArray(caps, k * 6); rest[b].toArray(caps, k * 6 + 3); });
  for (const [k, z] of [[0, 8], [1, 9]]) {   // thigh, calf (zones 8, 9): the left leg's; both legs are one shape
    const near = [], far = [];
    for (let i = 0; i < pos.count; i++) {
      if (zone.getX(i) !== z || pos.getX(i) < 0) continue;
      const x = pos.getX(i), y = pos.getY(i), zz = pos.getZ(i), t = along(x, y, zz, caps, k * 6), o = k * 6;
      const d = Math.hypot(x - caps[o] - (caps[o + 3] - caps[o]) * t, y - caps[o + 1] - (caps[o + 4] - caps[o + 1]) * t, zz - caps[o + 2] - (caps[o + 5] - caps[o + 2]) * t);
      if (t < 0.4) near.push(d); else if (t > 0.6) far.push(d);
    }
    const most = list => list.sort((p, q) => p - q)[Math.floor(list.length * 0.9)] || 0.07;
    radii[k] = radii[k + 4] = [most(near), most(far)];
  }
  radii[2] = radii[6] = [0.06, 0.045];
  radii[3] = radii[7] = [0.06, 0.05];
  return g.userData.legs = { radii, rest: caps, heel: [rest.heel_l, rest.heel_r] };
}

/**
 * The legs' radii with what is worn on the feet: the calf as thick as the shaft about it (a boot's is wide; measured
 * beside the calf only, not past its ends), foot and heel thicker by HEM_SHOE.
 */
function shoeRadii(shoes, legs) {
  const radii = legs.radii.map(r => [...r]), c = legs.rest;
  if (shoes.length) for (let k = 0; k < CAPS; k++) if (k % 4 > 1) radii[k] = [radii[k][0] + HEM_SHOE, radii[k][1] + HEM_SHOE];
  for (const m of shoes) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      for (const k of [1, 5]) {
        const o = k * 6, dx = c[o + 3] - c[o], dy = c[o + 4] - c[o + 1], dz = c[o + 5] - c[o + 2], r = legs.radii[k];
        const t = ((x - c[o]) * dx + (y - c[o + 1]) * dy + (z - c[o + 2]) * dz) / (dx * dx + dy * dy + dz * dz);
        if (t < 0.05 || t > 0.95) continue;
        const d = Math.hypot(x - c[o] - dx * t, y - c[o + 1] - dy * t, z - c[o + 2] - dz * t);
        if (d < r[0] + (r[1] - r[0]) * t + 0.08) { const end = t < 0.5 ? 0 : 1; radii[k][end] = Math.max(radii[k][end], d); }
      }
    }
  }
  return radii;
}

/**
 * The lattice of a long piece: every vertex below the hips gets its place in it (attribute hem: column, row, and how
 * near to the legs it lies at rest), every point of it is one of the piece's vertices (it goes with the bones that
 * vertex goes with). Made once per geometry.
 */
function hemLattice(mesh, legs) {
  const g = mesh.geometry;
  if (g.userData.hem !== undefined) return g.userData.hem;
  const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const rest = restOf(mesh), names = mesh.skeleton.bones.map(b => b.name);
  if (!rest.thigh_l || !si) return g.userData.hem = null;
  const top = rest.thigh_l.y, hangs = [];
  let low = top, cx = 0, cz = 0;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) >= top) continue;
    let best = 0;
    for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
    if (!HEM_BONES.test(names[si.getComponent(i, best)] || '')) continue;   // not a sleeve that hangs so low
    hangs.push(i); low = Math.min(low, pos.getY(i)); cx += pos.getX(i); cz += pos.getZ(i);
  }
  if (hangs.length < 50 || top - low < 0.3) return g.userData.hem = null;
  cx /= hangs.length; cz /= hangs.length;
  const at = new Float32Array(pos.count * 3), col = new Float32Array(pos.count), row = new Float32Array(pos.count), P = [0, 0, 0];
  const wide = new Float32Array(HEM_C * (HEM_R + 1)), out = i => Math.hypot(pos.getX(i) - cx, pos.getZ(i) - cz), cell = i => Math.floor(col[i]) % HEM_C + Math.floor(row[i]) * HEM_C;
  for (const i of hangs) {
    col[i] = (Math.atan2(pos.getX(i) - cx, pos.getZ(i) - cz) / (2 * Math.PI) + 1) % 1 * HEM_C;
    row[i] = Math.min(1, (top - pos.getY(i)) / (top - low)) * HEM_R;
    wide[cell(i)] = Math.max(wide[cell(i)], out(i));
  }
  for (const i of hangs) {
    let near = 1;
    P[0] = pos.getX(i); P[1] = pos.getY(i); P[2] = pos.getZ(i);
    for (let k = 0; k < CAPS; k++) {
      const t = along(P[0], P[1], P[2], legs.rest, k * 6), o = k * 6, c = legs.rest;
      const d = Math.hypot(P[0] - c[o] - (c[o + 3] - c[o]) * t, P[1] - c[o + 1] - (c[o + 4] - c[o + 1]) * t, P[2] - c[o + 2] - (c[o + 5] - c[o + 2]) * t);
      near = Math.min(near, d / (legs.radii[k][0] + (legs.radii[k][1] - legs.radii[k][0]) * t + HEM_SKIN));
    }
    // at every height the piece keeps its cut: a vertex is never cleared further off a leg than it lies at rest (a
    // robe's hem hangs closer to calf and shoe than they are thick; cleared to their full radius it tore into strips)
    at[i * 3] = col[i]; at[i * 3 + 1] = row[i]; at[i * 3 + 2] = near;
    // what closes a piece within, between the thighs (a robe's has such a floor), is not cloth about the legs: no leg pushes it out
    if (row[i] < 1.5 && out(i) < 0.55 * wide[cell(i)]) at[i * 3 + 2] = 0;
    // and at rest nothing is pushed at all (a vertex that lies past a leg's axis would be thrown across it)
    for (let n = 0; n < 8 && at[i * 3 + 2] > 0 && pushedAtRest(i, at[i * 3 + 2]) > 0.001; n++) at[i * 3 + 2] = n < 7 ? at[i * 3 + 2] * 0.7 : 0;
  }
  /** how far the shader (hemHung) would push vertex i at rest, the legs as thick as they may be with a boot on (metres) */
  function pushedAtRest(i, z) {
    const turn = col[i] * 2 * Math.PI / HEM_C, ox = Math.sin(turn), oz = Math.cos(turn), c = legs.rest;
    const push = THREE.MathUtils.smoothstep(row[i], 0, 0.3);
    let x = pos.getX(i), moved = 0;
    const y = pos.getY(i);
    let zz = pos.getZ(i);
    for (let n = 0; n < 2; n++) for (let k = 0; k < CAPS; k++) {
      const o = k * 6, t = along(x, y, zz, c, o), r = legs.radii[k], more = k % 4 === 1 ? 0.08 : k % 4 > 1 ? HEM_SHOE : 0;
      const wx = x - c[o] - (c[o + 3] - c[o]) * t, wy = y - c[o + 1] - (c[o + 4] - c[o + 1]) * t, wz = zz - c[o + 2] - (c[o + 5] - c[o + 2]) * t;
      const far = (r[0] + (r[1] - r[0]) * t + HEM_SKIN + more) * z, b = wx * ox + wz * oz, side = wx * wx + wy * wy + wz * wz - b * b;
      const s = Math.sqrt(Math.max(side, 0)), deep = s < far ? Math.sqrt(far * far - side) : (far - s) * Number(HEM_SLOPE);
      const e = Math.max(0, deep - b) * push;
      x += ox * e; zz += oz * e; moved += e;
    }
    return moved;
  }
  g.setAttribute('hem', new THREE.BufferAttribute(at, 3));
  const lat = { rest: new Float32Array(HEM_N * 3), bone: new Uint16Array(HEM_N * 4), weight: new Float32Array(HEM_N * 4) };
  for (let r = 0; r <= HEM_R; r++) for (let c = 0; c < HEM_C; c++) {
    let best = -1, bd = Infinity;
    for (const i of hangs) {
      let du = Math.abs(col[i] - c); du = Math.min(du, HEM_C - du);
      const dv = row[i] - r, d = du * du + dv * dv * 4;
      if (d < bd) { bd = d; best = i; }
    }
    const n = r * HEM_C + c;
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += sw.getComponent(best, k);
    for (let k = 0; k < 4; k++) { lat.bone[n * 4 + k] = si.getComponent(best, k); lat.weight[n * 4 + k] = sw.getComponent(best, k) / (sum || 1); }
    lat.rest[n * 3] = pos.getX(best); lat.rest[n * 3 + 1] = pos.getY(best); lat.rest[n * 3 + 2] = pos.getZ(best);
  }
  return g.userData.hem = lat;
}

/** a piece's material whose vertices below the hips go with the lattice (depth: the one its shadow is drawn with) */
function hemMaterial(src, uniforms, depth) {
  const m = depth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : src.clone();
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    // the normals of what hangs are the rest's (the leg bones do not turn them)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + HEM_GLSL)
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nobjectNormal = mix(objectNormal, normal, hemPart());')
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\ntransformed = hemHung(transformed);');
  };
  m.customProgramCacheKey = () => 'hem' + (depth ? 'd' : '');
  return m;
}

/**
 * The springs of a person's long piece: { update(dt) } (figure.js, after the mixer). shoes: the meshes of what it wears on the feet. The points move when the piece
 * is drawn (the bones are then where the frame has them), in steps of HEM_STEP, the pose led from the last frame's
 * to this one's over the steps (a slow frame does not jolt them).
 */
function hemSprings(mesh, lat, legs, shoes) {
  const N = HEM_N, C = HEM_C, uniforms = { hemOff: { value: new Float32Array(N * 3) }, hemMix: { value: 0 }, hemTurn: { value: 0 },
    hemLegA: { value: new Float32Array(CAPS * 3) }, hemLegB: { value: new Float32Array(CAPS * 3) },
    hemLegR: { value: new Float32Array(CAPS * 2) } };
  // the legs' radii here: below the knee thicker by what is worn on the feet (a boot's shaft)
  const radii = shoeRadii(shoes, legs);
  radii.forEach((r, k) => { uniforms.hemLegR.value[k * 2] = r[0] + HEM_SKIN; uniforms.hemLegR.value[k * 2 + 1] = r[1] + HEM_SKIN; });
  mesh.material = hemMaterial(mesh.material, uniforms);
  mesh.customDepthMaterial = hemMaterial(null, uniforms, true);
  const bones = mesh.skeleton.bones, inverses = mesh.skeleton.boneInverses;
  const used = [...new Set(lat.bone.subarray(0, C * 4))], mats = new Map(used.map(i => [i, new THREE.Matrix4()]));
  const leg = LEGS.map(n => bones.find(b => b.name === n)), foot = [2, 6].map(i => inverses[bones.indexOf(leg[i])]);
  const p = new Float32Array(N * 3), prev = new Float32Array(N * 3);
  const t0 = new Float32Array(C * 3), t1 = new Float32Array(C * 3), t = new Float32Array(C * 3);   // the top row: last frame's, this frame's, this step's
  const c0 = new Float32Array(CAPS * 6), c1 = new Float32Array(CAPS * 6), c = new Float32Array(CAPS * 6);
  const inv = new THREE.Matrix4(), v = new THREE.Vector3(), here = new THREE.Vector3(), was = new THREE.Vector3(), gone = new THREE.Vector3();
  const R = lat.rest, len = new Float32Array(N), room = new Float32Array(N * CAPS), out = new Float32Array(C * 2);
  for (let n = C; n < N; n++) {
    len[n] = Math.hypot(R[n * 3] - R[n * 3 - C * 3], R[n * 3 + 1] - R[n * 3 + 1 - C * 3], R[n * 3 + 2] - R[n * 3 + 2 - C * 3]);
    for (let k = 0; k < CAPS; k++) room[n * CAPS + k] = reach(R, n * 3, legs.rest, k)[0];   // never nearer to a leg than at rest
  }
  let acc = 0, span = 0, due = false, begun = false, ground = 0;
  t.set(R.subarray(0, C * 3)); outwards();
  const turn0 = Math.atan2(out[0], out[1]);   // where the first column lies at rest

  /** how far the point at o of P is from capsule k of caps, how far along it, and the nearest point of its axis (in v) */
  function reach(P, o, caps, k) {
    const q = k * 6, s = along(P[o], P[o + 1], P[o + 2], caps, q);
    v.set(caps[q] + (caps[q + 3] - caps[q]) * s, caps[q + 1] + (caps[q + 4] - caps[q + 1]) * s, caps[q + 2] + (caps[q + 5] - caps[q + 2]) * s);
    return [Math.hypot(P[o] - v.x, P[o + 1] - v.y, P[o + 2] - v.z), s];
  }

  /** this frame's pose: where the skeleton holds the top row (t1), the legs (c1); all in the piece's own space */
  function pose() {
    t0.set(t1); c0.set(c1);
    inv.copy(mesh.matrixWorld).invert();
    for (const [i, m] of mats) m.multiplyMatrices(inv, bones[i].matrixWorld).multiply(inverses[i]);
    for (let n = 0; n < C; n++) {
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < 4; k++) {
        const w = lat.weight[n * 4 + k];
        if (!w) continue;
        v.set(R[n * 3], R[n * 3 + 1], R[n * 3 + 2]).applyMatrix4(mats.get(lat.bone[n * 4 + k]));
        x += v.x * w; y += v.y * w; z += v.z * w;
      }
      t1[n * 3] = x; t1[n * 3 + 1] = y; t1[n * 3 + 2] = z;
    }
    const j = Object.fromEntries(LEGS.map((n, i) => [n, v.setFromMatrixPosition(leg[i].matrixWorld).applyMatrix4(inv).toArray()]));
    [2, 6].forEach((f, i) => { j[i ? 'heel_r' : 'heel_l'] = v.copy(legs.heel[i]).applyMatrix4(foot[i]).applyMatrix4(leg[f].matrixWorld).applyMatrix4(inv).toArray(); });
    LEG_CAPS.forEach(([a, b], k) => { c1.set(j[a], k * 6); c1.set(j[b], k * 6 + 3); });
    // how fast the person goes, in the piece's space (the hem trails); a leap is none
    here.setFromMatrixPosition(mesh.matrixWorld);
    gone.copy(was).applyMatrix4(inv).negate().divideScalar(Math.max(span, 1e-3));
    was.copy(here);
    if (!begun || !span || gone.length() > 8) gone.set(0, 0, 0);
    span = 0;
    ground = 0.02 - (mesh.parent ? mesh.parent.position.y : 0);
  }

  /** how much the cloth is the skeleton's again (0..1): both thighs lifted (seated, crouched, lying) */
  function lifted(caps) {
    let s = 1;
    for (const q of [0, 24]) {
      const down = (caps[q + 1] - caps[q + 4]) / Math.max(1e-6, Math.hypot(caps[q + 3] - caps[q], caps[q + 4] - caps[q + 1], caps[q + 5] - caps[q + 2]));
      const k = Math.max(0, Math.min(1, (0.62 - down) / 0.3));   // from 52 degrees off the upright to 71
      s = Math.min(s, k * k * (3 - 2 * k));
    }
    return s;
  }

  /** outwards for each column: from the middle of the top row (as in t) to its point there, level */
  function outwards() {
    let mx = 0, mz = 0;
    for (let col = 0; col < C; col++) { mx += t[col * 3] / C; mz += t[col * 3 + 2] / C; }
    for (let col = 0; col < C; col++) {
      const x = t[col * 3] - mx, z = t[col * 3 + 2] - mz, l = Math.hypot(x, z) || 1;
      out[col * 2] = x / l; out[col * 2 + 1] = z / l;
    }
  }

  function step() {
    outwards();
    for (let r = 1; r <= HEM_R; r++) for (let col = 0; col < C; col++) {
      const n = r * C + col, o = n * 3, u = o - C * 3, up = r === 1 ? t : p, f = HEM_TRAIL / HEM_R;
      // where it hangs: under the point above it as at rest, trailing when the person goes
      const gx = up[u] + R[o] - R[u] - gone.x * f, gy = up[u + 1] + R[o + 1] - R[u + 1], gz = up[u + 2] + R[o + 2] - R[u + 2] - gone.z * f;
      const vx = (p[o] - prev[o]) * (1 - HEM_DRAG), vy = (p[o + 1] - prev[o + 1]) * (1 - HEM_DRAG), vz = (p[o + 2] - prev[o + 2]) * (1 - HEM_DRAG);
      prev[o] = p[o]; prev[o + 1] = p[o + 1]; prev[o + 2] = p[o + 2];
      p[o] += vx + (gx - p[o]) * HEM_PULL; p[o + 1] += vy + (gy - p[o + 1]) * HEM_PULL; p[o + 2] += vz + (gz - p[o + 2]) * HEM_PULL;
    }
    for (let it = 0; it < 3; it++) for (let r = 1; r <= HEM_R; r++) {
      for (let col = 0; col < C; col++) {
        const n = r * C + col, o = n * 3, u = o - C * 3, up = r === 1 ? t : p;
        // with its neighbours in the ring (a knee lifts a tent, not a spike)
        const a = (r * C + (col + 1) % C) * 3, b = (r * C + (col + C - 1) % C) * 3;
        for (let k = 0; k < 3; k++) p[o + k] += ((p[a + k] - R[a + k] + p[b + k] - R[b + k]) / 2 + R[o + k] - p[o + k]) * 0.4;
        // no longer than it is
        const dx = p[o] - up[u], dy = p[o + 1] - up[u + 1], dz = p[o + 2] - up[u + 2], d = Math.hypot(dx, dy, dz), most = len[n] * 1.03;
        if (d > most) { const k = most / d; p[o] = up[u] + dx * k; p[o + 1] = up[u + 1] + dy * k; p[o + 2] = up[u + 2] + dz * k; }
      }
      for (let col = 0; col < C; col++) {
        const n = r * C + col, o = n * 3;
        // off the legs, and the legs within: outwards (as its column lies about the hips) until it is clear of each
        const ox = out[col * 2], oz = out[col * 2 + 1];
        for (let again = 0; again < 3; again++) {
          let moved = false;
          for (let k = 0; k < CAPS; k++) {
            const w = reach(p, o, c, k)[1], ra = radii[k];
            const far = Math.min(ra[0] + (ra[1] - ra[0]) * w + HEM_OFF, room[n * CAPS + k]);
            const wx = p[o] - v.x, wy = p[o + 1] - v.y, wz = p[o + 2] - v.z, b = wx * ox + wz * oz;
            const side = wx * wx + wy * wy + wz * wz - b * b;   // how far the leg is from the point's way out, squared
            if (side >= far * far) continue;
            const e = Math.sqrt(far * far - side) - b;
            if (e > 1e-4) { p[o] += ox * e; p[o + 2] += oz * e; moved = true; }
          }
          if (!moved) break;
        }
        if (p[o + 1] < ground) p[o + 1] = ground;
      }
    }
  }

  function run() {
    pose();
    if (!begun) {   // hanging as at rest
      begun = true; t0.set(t1); c0.set(c1);
      for (let n = 0; n < N; n++) for (let k = 0; k < 3; k++) p[n * 3 + k] = t1[n % C * 3 + k] + R[n * 3 + k] - R[n % C * 3 + k];
      prev.set(p);
      t.set(t1); c.set(c1);
      for (let i = 0; i < 30; i++) step();   // and settled about the legs as they are
      prev.set(p);
    }
    let n = Math.floor(acc / HEM_STEP);
    acc -= n * HEM_STEP;
    if (n > HEM_STEPS) { n = HEM_STEPS; acc = 0; }
    for (let i = 1; i <= n; i++) {
      const a = i / n;
      for (let k = 0; k < C * 3; k++) t[k] = t0[k] + (t1[k] - t0[k]) * a;
      for (let k = 0; k < CAPS * 6; k++) c[k] = c0[k] + (c1[k] - c0[k]) * a;
      step();
    }
    const o = uniforms.hemOff.value;
    for (let k = 0; k < N * 3; k++) o[k] = (k < C * 3 ? t1[k] : p[k]) - R[k];
    uniforms.hemMix.value = 1 - lifted(c1);
    for (let k = 0; k < CAPS; k++) for (let i = 0; i < 3; i++) { uniforms.hemLegA.value[k * 3 + i] = c1[k * 6 + i]; uniforms.hemLegB.value[k * 3 + i] = c1[k * 6 + 3 + i]; }
    t.set(t1); outwards();
    uniforms.hemTurn.value = Math.atan2(out[0], out[1]) - turn0;
  }
  mesh.onBeforeRender = () => { if (due) { due = false; run(); } };
  return {
    update(dt) { dt = Math.max(0, dt || 0); span += dt; acc += Math.min(0.1, dt); due = true; },
    toJSON() {},   // a copy of the group (userData is copied as JSON) has none
    run, mesh, legs, lat, p, uniforms,   // (dev)
  };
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
  const finish = m => { m.castShadow = true; shapeGeometry(m, weights, share ? wkey : null); rebind(m, bones, inv); };

  let flesh = null, legs = null, hung = null, long = null;   // the skin's mesh, the legs as capsules; the springs of the long piece worn (its mesh and lattice)
  const shoes = [];                                          // the meshes of what is worn on the feet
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
      flesh = o;
    }
    finish(o);
    if (n.includes('eyes') || n.includes('lashes')) o.castShadow = false;   // (too small for a shadow one would see)
    if (o === flesh) legs = legCapsules(o);
    if (hide && !n.includes('eyes') && !n.includes('lashes')) o.geometry = withoutHidden(o.geometry, hide, !share);
  });

  // brows and hair: each one's mesh joins this skeleton (its own bones by name), shaped as the body is
  const kinds = [{ color: l.hairColor, tex: `${F}/hair/${l.brows}.png`, dark: true }];
  if (l.hair) kinds.push({ color: l.hairColor, tex: `${F}/hair/${l.hair}.png` });
  if (l.beard) kinds.push({ color: l.hairColor, tex: `${F}/hair/${cat.beardTex[l.beard]}.png`, repeat: 1, dark: true });
  for (const k of worn) {
    const [file, repeat] = cat.wearTex?.[k] || ['wear_' + k, 0];
    kinds.push({ wear: true, color: l.wear[k], tex: `${F}/tex/${file}.jpg`, repeat, hem: SPRINGS && (cat.wearHem || []).includes(k), feet: wearPlaces(cat, k).includes('feet') });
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
        const lattice = kind.hem && legs && !long ? hemLattice(m, legs) : null;   // before the hidden is left out: its attribute goes along
        if (kind.feet) shoes.push(m);
        if (hide) m.geometry = withoutHidden(m.geometry, hide, !share);
        if (lattice) long = [m, lattice];
        continue;
      }
      const solid = material(['hair', kind.tex, kind.color, kind.dark ? 'd' : ''].join('|'), () => {
        const c = new THREE.Color(kind.color);
        if (kind.dark) c.multiplyScalar(0.75);   // brows a little darker than the hair
        return new THREE.MeshStandardMaterial({ map: texture(kind.tex, kind.repeat || 0), color: c, alphaTest: 0.62, side: THREE.DoubleSide, roughness: 0.75 });
      });
      m.material = solid;
      if (kind !== kinds[1] || !l.hair) m.castShadow = false;   // brows and beard throw none, the hair does
      // the soft fringe over the solid middle: clean edges, not ragged ones
      const soft = material(['fringe', kind.tex, kind.color, kind.dark ? 'd' : ''].join('|'), () => {
        const s = solid.clone(); s.transparent = true; s.alphaTest = 0.08; s.depthWrite = false; s.side = THREE.FrontSide; return s;
      });
      const fringe = new THREE.SkinnedMesh(m.geometry, soft);
      fringe.bind(m.skeleton, m.bindMatrix); fringe.renderOrder = 2;
      root.add(fringe);
    }
  });

  if (long) hung = hemSprings(long[0], long[1], legs, shoes);

  // height: the whole figure scaled (feet stay on the ground: the root is at the feet)
  const outer = new THREE.Group();
  outer.add(root);
  // the soles on the ground, whatever the shape did to the legs
  for (const [k, w] of Object.entries(weights)) root.position.y -= (info.ground?.[k] || 0) * w;
  outer.scale.setScalar(1 + 0.08 * Math.max(-1, Math.min(1, l.height || 0)));
  outer.userData.springs = hung;
  // Out of sight a figure is not drawn (nor out of the sun's sight, for its shadow): every part carries one sphere
  // about the whole figure, wide enough for any pose of it (lying, sitting, an arm stretched out), so all its parts
  // come and go together. (A skinned mesh's own sphere would be reckoned anew from its bones in every frame.)
  outer.updateMatrixWorld(true);
  const about = new THREE.Vector3(0, 0.9, 0).applyMatrix4(outer.matrixWorld);
  outer.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const c = about.clone().applyMatrix4(new THREE.Matrix4().copy(o.matrixWorld).invert());
    o.boundingSphere = new THREE.Sphere(c, FIGURE_ROUND / o.matrixWorld.getMaxScaleOnAxis());
    o.frustumCulled = true;
  });
  const animations = await clips(contentBase, hips);
  // Seated, the hips come down as far as this body's legs are long: one with shorter legs than the library's (a woman,
  // a child) would sink into the seat, one with longer ones hover over it. A seat is SEAT_H high for everyone:
  // figure.js lifts the seated figure by this much (the clips' seat is that high for the library's body).
  outer.userData.seatUp = libHips ? SEAT_H * (1 - outer.scale.y * hips.length() / libHips) : 0;
  return { scene: outer, animations };
}
