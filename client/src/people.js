// The villagers as people built wholly from code (bench/human: the man, bench/woman: the woman): no model files, no
// pictures; body, face, hair and clothes come out of the modules' own fields. A villager's look is the kit's look
// (kit.js lookForNpc: base, age, tone, hair, beard, shape, height, wear), translated here to what the code people
// understand. They stand on the game's skeleton and play the game's clips (kit.js kitClips), fitted to their hips.
// Each of the two bodies is built once (some seconds on the very first visit, then kept in the browser), each piece
// of clothing likewise; a person made from them costs milliseconds.
import * as THREE from 'three';
import { kitClips, seatUpFor, kitCatalogue } from './kit.js';

// the people are built from code; ?people=kit shows them from the kit as before
export const CODE_PEOPLE = !/[?&]people=kit\b/.test(globalThis.location ? location.search : '');
// the eye colours by name (the kit's catalogue names them; its later ones carry their colour themselves: eyesMore)
export const EYE_COLOURS = { blue: '#4a78b0', bluegreen: '#3f8a8a', brown: '#5a3a22', brownlight: '#8a6238', deepblue: '#2a4a8a', green: '#4a7a3a',
  grey: '#7a8288', ice: '#a8c4d8', lightblue: '#7aa8d0' };
const built = {};
export const TIMES = []; globalThis.LWQ_PEOPLE = { TIMES, built };
const mod = b => (b === 'f' ? import('./bench/woman/model.js') : import('./bench/human/model.js'));
const model = b => built[b] || (built[b] = mod(b).then(M => M.build()));

// the kit's hair and beards, as the code people grow them
const HAIR = { short01: 'short', short02: 'swept', short03: 'short', short04: 'swept', bob01: 'swept', bob02: 'swept', long01: 'long', ponytail01: 'long', braid01: 'long', afro01: 'short' };
const HAIR_F = { short01: 'short', short02: 'short', short03: 'short', short04: 'short', bob01: 'long', bob02: 'long', long01: 'long', ponytail01: 'long', braid01: 'long', afro01: 'short' };
const BEARD = { stubble: 'short', short: 'full', moustache: 'moustache', goatee: 'goatee' };
// a place's hair colours were chosen for the kit's light hair pictures: on strands they are this much darker
const darker = hex => /^#[0-9a-f]{6}$/i.test(hex || '') ? '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.62).toString(16).padStart(2, '0')).join('') : undefined;

/** how a look's hair is grown: 'short' | 'swept' | 'long' | null */
export const hairStyle = l => (l.hair ? (l.base === 'f' ? HAIR_F : HAIR)[l.hair] || 'short' : null);
/** the styles there are for a body, each with the kit's name a look keeps it under: [[kit name, style]] */
export const HAIR_CHOICES = { m: [['short01', 'short'], ['short02', 'swept'], ['long01', 'long']], f: [['short01', 'short'], ['long01', 'long']] };

/** the kit's look (format 3) as the code people's look; eyes: the catalogue's later eye colours (a player's own eye colour is shown) */
export function codeLook(l, eyes = null) {
  const shape = { ...(l.shape || {}) }, age = shape.age || 0; delete shape.age;
  const o = { age: l.age, tone: l.tone, hair: hairStyle(l), hairColour: darker(l.hairColor),
    beard: l.base === 'f' ? null : BEARD[l.beard] || null, shape, height: l.height || 0, wear: l.wear && Object.keys(l.wear).length ? { ...l.wear } : null };
  if (age < -0.2) {   // a child: small, the head large for the body, a soft face, narrow shoulders
    const k = Math.min(1, Math.max(0, (age + 1) / 0.6));
    Object.assign(shape, { child: 1, shoulders: -0.7, legs_long: -0.5, muscle: -0.9, jaw_wide: -0.5, chin_long: -0.5, cheeks: 0.6, nose_long: -0.7, eyes_big: 0.8, nose_hump: -0.5 });
    o.scale = 0.62 + 0.26 * k; o.beard = null; o.age = 'young';
  }
  if (eyes && l.eyes !== 'brown') o.eyes = EYE_COLOURS[l.eyes] || eyes[l.eyes];
  return o;
}

/**
 * a person ready for figure.js's createBody(): { scene, animations, tall }. player: one who chose its look (its eye
 * colour is shown); lod: a stage of detail that stays (0: seen from near all the time, as one's own body is)
 */
export async function codePerson(base, look, { player = false, lod = null } = {}) {
  const t0 = performance.now(), cl = codeLook(look, player ? (await kitCatalogue(base)).eyesMore || {} : null);
  if (lod != null) { cl.lod = lod; cl.ready = true; }
  const fac = await model(look.base), t1 = performance.now();
  if (fac.prepare) await fac.prepare(cl);
  const t2 = performance.now(), one = fac.make(cl), body = one.near, scene = new THREE.Group();
  TIMES.push([Math.round(t1 - t0), Math.round(t2 - t1), Math.round(performance.now() - t2)]);   // (dev: waiting for the body, for the clothes, making the person)
  scene.add(body);
  const hips = body.getObjectByName('pelvis').position.clone();
  const animations = await kitClips(base, hips);
  scene.userData.seatUp = seatUpFor(body.scale.y, hips);
  return { scene, animations, tall: 1.78 * body.scale.y };
}
