// People from the folk kit (content/core/people/folk, tools/bake/folk.py): pieces cut from the core (Quaternius' base
// characters and fantasy outfits), each on the same skeleton, put together slot by slot. The Universal Animation
// Library's clips play on them as they are.
//
// A look (format 2):
//   { v: 2, base: 'm'|'f',
//     torso: [set, colour], arms: [set, colour], legs: [set, colour], feet: [set, colour]   (every one: a set of the kit)
//     hood, pauldrons, bracers, belt: [set, colour] | null                                    (extras, where they fit)
//     hair: style | null, beard: bool, hairColor: '#3a2a1a' }
// The old looks (format 1: one outfit for everything, its colours, hood/pauldrons flags) are read as format 2 the way
// they looked: a ranger wore its hood, pauldrons, bracers and belt (they were in the one file).
// Every person who wears the same piece in the same colour shares one material and its textures (made once here).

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
  return {
    f: next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    pick: list => list[Math.floor(next() * list.length) % list.length],
    chance: p => next() < p,
  };
}

const loader = new GLTFLoader();
const files = new Map(), textures = new Map(), materials = new Map();
const gltf = url => { if (!files.has(url)) files.set(url, loader.loadAsync(url)); return files.get(url); };
function texture(url, srgb) {
  if (!textures.has(url)) {
    const t = new THREE.TextureLoader().load(url);
    t.flipY = false; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    textures.set(url, t);
  }
  return textures.get(url);
}

// the slots every look fills (torso, arms, legs, feet) and the extras worn where they fit (hood, pauldrons, bracers,
// belt, apron, cloak, hat): as the catalogue names them
export const SLOTS = ['torso', 'arms', 'legs', 'feet'];
export const extrasOf = cat => Object.keys(cat.slots).filter(s => !cat.slots[s].need);
const K = b => `${b}/core/people/folk`;

/** the material a piece's mesh wears: one per (material, colour, hair colour, vertex colours), shared by everyone.
 *  set: the piece's set (our own fabrics are tinted from its palette) */
function materialFor(cat, F, loaded, colour, hairColor, set) {
  const name = loaded.name, def = cat.materials[name] || {};
  const map = def.set && colour > 1 && cat.sets[def.set]?.maps?.[colour] || def.map;
  const pal = def.tint && cat.sets[set]?.palette ? cat.palettes[cat.sets[set].palette] : null;
  const tint = pal ? pal[(colour - 1) % pal.length] : '';
  const key = [name, map, def.hair ? hairColor : '', tint, loaded.vertexColors ? 'vc' : ''].join('|');
  if (materials.has(key)) return materials.get(key);
  const m = loaded.clone();
  if (map) m.map = texture(`${F}/${map}`, true);
  if (tint) { m.color = new THREE.Color(tint); m.metalness = 0; m.roughness = def.rough ?? 0.9; m.side = THREE.DoubleSide; }
  if (def.mr) { m.roughnessMap = m.metalnessMap = texture(`${F}/${def.mr}`, false); }
  if (def.normal) { m.normalMap = texture(`${F}/${def.normal}`, false); m.normalScale = new THREE.Vector2(1, -1); }
  if (def.hair) {
    m.color = new THREE.Color(hairColor || '#3a2a1a');
    m.alphaTest = Math.max(m.alphaTest || 0, 0.5); m.transparent = false; m.side = THREE.DoubleSide;
  }
  m.needsUpdate = true;
  materials.set(key, m);
  return m;
}

/** a person ready for figure.js's createBody: { scene, animations } */
export async function buildStandard(contentBase, look) {
  const F = K(contentBase), cat = await standardCatalogue(contentBase);
  const l = checkStandard(cat, look) || diceStandard(cat, 'fallback');
  const b = l.base;
  // the pieces and the colour each one is worn in (the torso first: its skeleton is the person's)
  // what is hidden: under a hat or a hood the hair, under a robe the legs
  const worn = [...SLOTS, ...extrasOf(cat)].filter(s => l[s]);
  const hidden = new Set(worn.flatMap(s => [...(cat.slots[s].hides || []), ...(cat.sets[l[s][0]]?.hides || [])]));
  const want = [];
  for (const s of worn) if (!hidden.has(s)) want.push([`${b}_${l[s][0]}_${s}`, l[s][1], l[s][0]]);
  want.push([`${b}_head`, 1], [`brows_${cat.brows[b]}`, 1]);
  if (l.hair && !hidden.has('hair')) want.push([`hair_${l.hair}`, 1]);
  if (l.beard && cat.beard.includes(b)) want.push(['beard', 1]);
  const ok = want.filter(([n]) => cat.parts[n]);
  const [anim, side, ...parts] = await Promise.all([gltf(`${F}/anim.glb`), gltf(`${F}/strafe.glb`), ...ok.map(([n]) => gltf(`${F}/${cat.parts[n]}`))]);
  // the first piece's skeleton is the person's skeleton; every other piece's meshes join it, bone by bone (by name)
  const root = cloneSkinned(parts[0].scene);
  root.updateMatrixWorld(true);
  const bones = new Map();
  root.traverse(o => { if (o.isBone) bones.set(o.name, o); });
  const dress = (m, colour, set) => {
    m.castShadow = true; m.frustumCulled = false;
    m.material = materialFor(cat, F, m.material, colour, l.hairColor, set);
  };
  root.traverse(o => { if (o.isSkinnedMesh) dress(o, ok[0][1], ok[0][2]); });
  parts.slice(1).forEach((g, i) => {
    const part = cloneSkinned(g.scene), meshes = [];
    part.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    for (const m of meshes) {
      const sk = m.skeleton;
      const skel = new THREE.Skeleton(sk.bones.map(x => bones.get(x.name) || x), sk.boneInverses);
      m.removeFromParent();
      root.add(m);
      m.bind(skel, m.bindMatrix);
      dress(m, ok[i + 1][1], ok[i + 1][2]);
    }
  });
  // only the clips' rotations and the hips' position (every bone keeps the length it has here); the hips move about
  // this body's rest, scaled by how much higher or lower they are than the library's
  const ours = bones.get('pelvis').position, ual = anim.scene.getObjectByName('pelvis')?.position || ours;
  const k = ours.length() / Math.max(1e-6, ual.length());
  const animations = [...anim.animations, ...side.animations].map(c => new THREE.AnimationClip(c.name, c.duration, c.tracks
    .filter(t => !t.name.endsWith('.scale') && (!t.name.endsWith('.position') || t.name.startsWith('pelvis.')))
    .map(t => {
      if (!t.name.endsWith('.position')) return t;
      const t2 = t.clone();
      for (let i = 0; i < t2.values.length; i += 3) {
        t2.values[i] = ours.x + (t2.values[i] - ual.x) * k;
        t2.values[i + 1] = ours.y + (t2.values[i + 1] - ual.y) * k;
        t2.values[i + 2] = ours.z + (t2.values[i + 2] - ual.z) * k;
      }
      return t2;
    })));
  const outer = new THREE.Group();
  outer.add(root);
  return { scene: outer, animations };
}

// ---------------------------------------------------------------- looks: rolled, from a villager's description, checked
let catP = null;
export const standardCatalogue = base => catP ||= fetch(`${K(base)}/folk.json`).then(r => r.json());


const piece = (cat, R, set) => [set, R.pick(cat.sets[set].colours)];
const has = (cat, slot, set) => cat.slots[slot]?.sets.includes(set);
/** a weighted pick among what the slot has: [[set, weight], ...] */
function among(cat, R, slot, list) {
  const ok = list.filter(([s]) => has(cat, slot, s)), sum = ok.reduce((a, [, w]) => a + w, 0);
  let x = R.f() * sum;
  for (const [s, w] of ok) { if ((x -= w) <= 0) return s; }
  return ok.length ? ok[ok.length - 1][0] : cat.slots[slot].sets[0];
}
// dyes as a village has them: mostly undyed and the browns, now and then a colour, rarely the costly purple
const DYE = [[1, 5], [2, 5], [3, 4], [4, 2], [5, 2], [6, 2], [7, 2], [8, 3], [9, 1.5], [10, 0.4]];
const dye = (cat, R, set) => {
  const cs = cat.sets[set].colours;
  if (cat.sets[set].palette !== 'cloth') return R.pick(cs);
  const ok = DYE.filter(([c]) => cs.includes(c)), sum = ok.reduce((a, [, w]) => a + w, 0);
  let x = R.f() * sum;
  for (const [c, w] of ok) { if ((x -= w) <= 0) return c; }
  return cs[0];
};

/**
 * A look rolled from a seed (a new player's first look; villagers without a description). opts.outfit: everything of
 * one set (as the old looks were); else village clothes: our shirts, tunics, trousers, boots mixed with the packs'
 * peasant pieces, each in its own dye, now and then an apron, a cloak, a hat; a ranger's gear seldom.
 */
export function diceStandard(cat, seed, opts = {}) {
  const R = rng(seed);
  const base = opts.base || (R.chance(0.5) ? 'm' : 'f');
  const l = { v: 2, base };
  if (opts.outfit) {
    const c = R.pick(cat.sets[opts.outfit].colours);
    for (const s of SLOTS) l[s] = [opts.outfit, c];
  } else if (R.chance(0.12)) {   // a ranger
    const c = R.pick(cat.sets.ranger.colours);
    for (const s of SLOTS) l[s] = R.chance(0.8) ? ['ranger', c] : piece(cat, R, R.pick(cat.slots[s].sets.filter(x => cat.sets[x].own) || ['peasant']));
  } else {
    const torso = among(cat, R, 'torso', [['shirt', 4], ['tunic', 4], ['peasant', 3], ['robe', 0.6]]);
    l.torso = [torso, dye(cat, R, torso)];
    const arms = torso === 'robe' ? 'longsleeve' : among(cat, R, 'arms', [['longsleeve', 5], ['shortsleeve', 2], ['peasant', 3]]);
    l.arms = [arms, R.chance(0.5) && cat.sets[arms].palette === cat.sets[torso].palette ? l.torso[1] : dye(cat, R, arms)];
    const legs = among(cat, R, 'legs', [['trousers', 5], ['breeches', 2], ['peasant', 3]]);
    l.legs = [legs, dye(cat, R, legs)];
    const feet = among(cat, R, 'feet', [['boots', 5], ['shoes', 3], ['peasant', 2]]);
    l.feet = [feet, dye(cat, R, feet)];
  }
  for (const x of extrasOf(cat)) {
    const slot = cat.slots[x], need = slot.with || {};
    const can = slot.sets.length && Object.entries(need).every(([s, set]) => l[s][0] === set);
    const ranger = l.torso[0] === 'ranger';
    const chance = { hood: 0.45, pauldrons: 0.55, bracers: 0.8, belt: 0.9, apron: 0.15, cloak: 0.12, hat: 0.3 }[x] ?? 0.2;
    const fitsRanger = slot.sets.includes('ranger');
    if (!can || !R.chance(fitsRanger && !ranger ? chance * 0.15 : chance)) { l[x] = null; continue; }
    let set = R.pick(slot.sets);
    if (x === 'hat') set = among(cat, R, 'hat', base === 'f' ? [['scarf', 4], ['cap', 1], ['cowl', 2], ['brimhat', 1]] : [['cap', 3], ['cowl', 2], ['brimhat', 2], ['scarf', 0.3]]);
    l[x] = [set, set === l.torso[0] ? l.torso[1] : dye(cat, R, set)];
  }
  l.hair = R.chance(0.92) ? R.pick(cat.hair[base]) : null;
  l.beard = base === 'm' && R.chance(0.35);
  l.hairColor = R.pick(cat.hairColors.slice(0, 9));
  return checkStandard(cat, l) || l;
}

// what the villagers of a place wear by their work (a place may name a villager's "role"); colours as palette numbers
const ROLES = {
  elder:      { torso: ['robe', 5], arms: ['longsleeve', 5], legs: ['trousers', 3], feet: ['shoes', 4], cloak: ['cloak', 3] },
  priest:     { torso: ['robe', 1], arms: ['longsleeve', 1], legs: ['trousers', 2], feet: ['shoes', 2], hat: ['cowl', 1] },
  cook:       { torso: ['tunic', 4], arms: ['longsleeve', 1], legs: ['trousers', 3], feet: ['shoes', 2], apron: ['apron', 1], hat: ['scarf', 1] },
  smith:      { torso: ['shirt', 2], arms: ['shortsleeve', 2], legs: ['trousers', 3], feet: ['boots', 4], apron: ['smithapron', 2] },
  woodcutter: { torso: ['tunic', 6], arms: ['longsleeve', 1], legs: ['trousers', 2], feet: ['boots', 2], hat: ['cap', 3] },
};

/** a villager as its place describes it: its role's clothes (else its description's, else rolled), its hair */
export function standardForNpc(cat, n) {
  const b = n.body || {}, look = n.look || {};
  const base = (b.gender ?? 1) < 0.5 ? 'f' : 'm';
  const R = rng(n.id || 'npc');
  const guard = n.role === 'guard';
  const old = (b.age ?? 0.5) > 0.8;
  const h = String(b.hair || '');
  const hair = base === 'f'
    ? (/bun/.test(look.hairStyle || '') ? 'buns' : /pony|braid|long/.test(h) ? 'long' : /bob/.test(h) ? 'simpleparted' : R.pick(cat.hair.f))
    : (/long/.test(h) ? 'long' : /short0[34]/.test(h) ? 'buzzed' : h ? 'simpleparted' : R.pick(cat.hair.m));
  const keep = { hair, beard: base === 'm' && (!!look.beard || old), hairColor: look.hair || '#3a2a1a' };
  if (ROLES[n.role]) return checkStandard(cat, { v: 2, base, ...ROLES[n.role], ...keep });
  if (guard) return checkStandard(cat, { base, outfit: 'ranger', colours: 3, hood: true, pauldrons: true, ...keep });
  return checkStandard(cat, { ...diceStandard(cat, n.id || 'npc', { base }), ...keep });
}

/** an old look (one outfit) as a look of the kit, the way it looked */
function fromV1(cat, l) {
  const set = l.outfit, c = l.colours ?? 1, out = { v: 2, base: l.base };
  for (const s of SLOTS) out[s] = [set, c];
  for (const x of extrasOf(cat)) out[x] = cat.slots[x]?.sets.includes(set) ? [set, c] : null;   // all in the one file
  out.hair = l.hair; out.beard = l.beard; out.hairColor = l.hairColor;
  return out;
}

/** a look made safe: only what the kit has (old looks read as new); null if it is none */
export function checkStandard(cat, l) {
  if (!l || !cat.bases.includes(l.base)) return null;
  if (l.v !== 2) { if (!cat.sets[l.outfit]) return null; l = fromV1(cat, l); }
  const out = { v: 2, base: l.base };
  const pc = (p, sets) => {
    if (!Array.isArray(p) || !sets.includes(p[0])) return null;
    const cs = cat.sets[p[0]].colours;
    return [p[0], cs.includes(p[1]) ? p[1] : cs[0]];
  };
  for (const s of SLOTS) { out[s] = pc(l[s], cat.slots[s].sets); if (!out[s]) return null; }
  for (const x of extrasOf(cat)) {
    const p = pc(l[x], cat.slots[x].sets), need = cat.slots[x].with || {};
    out[x] = p && Object.entries(need).every(([s, set]) => out[s][0] === set) ? p : null;
  }
  for (const x of extrasOf(cat)) if (out[x]) for (const e of cat.slots[x].excludes || []) out[e] = null;   // a hat, no hood
  out.hair = cat.hair[l.base].includes(l.hair) ? l.hair : null;
  out.beard = !!l.beard && cat.beard.includes(l.base);
  out.hairColor = cat.hairColors.includes(l.hairColor) ? l.hairColor : cat.hairColors[2];
  return out;
}
