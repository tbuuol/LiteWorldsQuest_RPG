// People in the world: who they are (a look), put together from the people kit (kit.js), and moving
// like people move.
//
// The body turns toward where it goes, not where its owner looks (walking sideways or backwards: the legs turn,
// backwards the walk runs in reverse); the clip follows the speed (walk, jog, sprint) and plays as fast as the
// feet must go over the ground, so they do not slide; in the air it jumps.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { buildPerson, kitCatalogue, diceLook, lookForNpc, checkLook } from './kit.js';
import { codePerson } from './people.js';
import { flameMaterial, halo } from './build.js';
import { carry, uncarry } from './lightpool.js';

/**
 * speed (m/s) at which each clip's feet keep pace with the ground, for the standard body (1.75 m tall, its hips
 * HIPS_STD over the ground; one with longer legs strides longer: createBody's size). Reckoned from the clips on the
 * kit's skeletons (both bodies agree within 3 %): how fast the foot that bears goes back under the body, per second
 * of the clip; where a foot always stands (sideways, backwards) the mean of that over the loop, else (walk, where
 * the heel bears first; run and sprint, where the body flies between) the foot's speed while it is flat down
 * (backwards a little more than reckoned: so the feet of the figures in the game stand). The
 * library's run is a long leaping one (2.7 m a step), its sprint more so.
 */
const NATURAL = { walk: 1.09, run: 5.87, sprint: 9.1, side_walk: 0.745, side_run: 1.625, back_walk: 0.85, back_run: 2.13 };
const HIPS_STD = 0.935;
// Which clip: sideways and backwards the fast one for who runs (state.mode 2), ahead by the speed (of the standard
// body: speed / size) and, for the sprint, only who runs. Each bound lies well off the speeds that occur: villagers
// walk at 1 to 1.6, a child trots at 2.4 (walk); players walk at 3.5 to 5.2, a child runs at 4 (run); players run
// at 5.6 to 8.1 (sprint). Between a fast walk (2.4) and a slow run (2.9) nothing fits: no one goes at that but in
// passing. KEEP: who is in a gait stays in it until the speed is past the bound by this much (a speed measured
// from positions wavers). PLAYS: how much slower or faster than made each may play.
const GAIT = { run: 2.9, sprint: 4.6 }, KEEP = 0.06;
const PLAYS = { walk: [0.6, 2.2], run: [0.5, 1.0], sprint: [0.55, 1.4], side_walk: [0.7, 2.0], side_run: [0.7, 2.0], back_walk: [0.7, 2.0], back_run: [0.7, 2.0] };
const played = (clip, n) => Math.min(PLAYS[clip][1], Math.max(PLAYS[clip][0], n / NATURAL[clip]));
const TOOL_IN = 0.03;   // the helve's middle from the knuckles' line into the palm (metres, along the palm's normal)
const UP = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _tw = new THREE.Quaternion();

/**
 * The look of whoever the house names (kit.js): a player by the look it chose (m.look),
 * else a first one rolled from its id; a villager as its place describes it, else rolled from its seed.
 */
export async function recipeFor(base, m, npc = null) {
  const cat = await kitCatalogue(base);
  if (npc) return lookForNpc(cat, npc);
  return (m.look && checkLook(cat, m.look)) || diceLook(cat, m.id);
}

/**
 * a person ready for createBody(), or null if it could not be made; code: built wholly from code (people.js: the
 * villagers and the players), the kit only if that fails; lod: a stage of detail that stays (the own body)
 */
export async function personFor(base, m, npc = null, code = false, { lod = null } = {}) {
  try {
    const look = await recipeFor(base, m, npc);
    if (code) {
      try {
        const p = await codePerson(base, look, { player: !npc, lod });
        // (a player goes as fast as the house reckons for its look: by the height the house knows)
        return npc ? p : { ...p, tall: await tallFor(base, look) };
      } catch (e) { console.warn('code person', m.id, e); }
    }
    return { ...await buildPerson(base, look), tall: await tallFor(base, look) };
  } catch (e) {
    console.warn('person', m.id, e);
    return null;
  }
}

const TALL = new Map(), TALL_STD = 1.75;
/** how tall a look's person stands (metres): its base body's height by the look's own */
export async function tallFor(base, look) {
  const url = `${base}/core/people/kit/${look.base}.json`;
  if (!TALL.has(url)) TALL.set(url, fetch(url).then(r => r.json()).then(j => Number(j.height) || TALL_STD).catch(() => TALL_STD));
  return (await TALL.get(url)) * (1 + 0.08 * Math.max(-1, Math.min(1, look.height || 0)));
}
/** how fast one of this height goes, of what the standard body does (the house reckons the same) */
export const paceOf = tall => Math.min(1.08, Math.max(0.88, Math.sqrt(tall / TALL_STD)));

// the house keeps what is set down (welcome.things): then nothing is laid down here, the hands only let go and take
let housed = false;
export function houseKeepsThings(on) { housed = !!on; }

// work a villager does where it stays (state.act, from the house): its clip (tools/bake/work.py), the tool in its hand
// (also: 6 asleep, 7 eating a loaf, 8 holding the basket out, 9 on its way with the basket over its arm, 11 with a
// bucket, 12 with an armful of logs, 13 at the well's crank; 14 it sets down what it carried, 15 it takes up a
// bucket or logs: clips played once, see update())
const WORK = { 3: ['chop', 'axe'], 4: ['forge', 'hammer'], 5: ['cook', 'ladle'], 6: ['sleep', null], 7: ['eat', 'bread'], 8: ['give', 'basket'], 9: [null, 'basket'],
  11: [null, 'bucket'], 12: [null, 'wood'], 13: ['draw', null] };
const HANGS = { basket: true, bucket: true };   // hangs from the fist by its handle: upright however the hand is turned
// one who carries: the pose (a clip of tools/bake/work.py) whose arm is laid over the walk, and which bones of it
const ARM_R = /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)(_\d+)?_r$/, ARMS = /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)(_\d+)?_[lr]$/;
const CARRY = { 9: ['carry', ARM_R], 11: ['carry_low', ARM_R], 12: ['carry_wood', ARMS] };
// when in its clip the thing leaves the hands (put_*) or is in them (lift_*), seconds; how high a bucket's bail is
const PUT_AT = { bucket: 1.25, wood: 1.5 }, LIFT_AT = { bucket: 1.2, wood: 1.4 };
export const BAIL = 0.37, LOG_R = 0.045;
// with a house that keeps the things: how long before its word the hands may let go (or have it) already, and how
// long after the clip's moment they wait for that word (the clip here and the house's clock differ by a tick or two)
const HAND_EARLY = 0.5, HAND_WAIT = 0.4;
const HEAD_SIDE = 1.75, NOD = 0.8;   // how far a seated one's head turns with its look (as far as its own eyes may), and how much of the look's nod it shows
/** the angle of the well's crank at the time t of the 'draw' clip (crank() in tools/bake/work.py) */
function crankAt(t) {
  const w = Math.min(Math.max(t, 0) / 4.2, 1), a = 0.12, v = 1 / (1 - a);
  const b = w < a ? v * w * w / (2 * a) : w > 1 - a ? 1 - v * (1 - w) ** 2 / (2 * a) : v * (w - a / 2);
  return Math.PI + 2 * Math.PI * (2 * b - 0.05 * Math.sin(4 * Math.PI * b));
}
const TILT = { axe: 30, hammer: 30, ladle: -25, pickaxe: 30 };   // how far the helve lies aslant in the fist, its head toward the fingers (degrees; tools/bake/work.py counts on it)
const TOOL_MAT = {};
const TORCH_TILT = 38;   // how far the torch's head leans from the fist's line toward the wrist (degrees)
const TORCH_LIGHT = 5, TORCH_REACH = 48;   // the torch's light: how strong (falling off as 1/d) and how far it reaches (m)
const WEAPON_MAT = new Map();
const weaponMat = (hex, rough, metal) => {
  const k = hex + '/' + rough + '/' + metal;
  if (!WEAPON_MAT.has(k)) WEAPON_MAT.set(k, new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: rough, metalness: metal }));
  return WEAPON_MAT.get(k);
};
const HEX6 = /^#[0-9a-f]{6}$/i;
/**
 * What a player holds (the house names a model and maybe a colour; rules/items.json), made here. A weapon: its grip
 * at the origin, standing along +y out of the fist's thumb side, its edge along +x (the knuckles' way). A shield: its
 * back at the origin, its face along +z. null: nothing to show (fists).
 */
export function makeWeapon(model, look, fp = false) {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  const flat = (pts, depth) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
  const steel = weaponMat(HEX6.test(look || '') ? look : '#b8bfc8', 0.35, 0.85), iron = weaponMat('#4a4d52', 0.45, 0.7);
  const wood = weaponMat('#6b4a2c', 0.85, 0), leather = weaponMat('#3a2a1c', 0.9, 0);
  if (model === 'sword') {
    add(new THREE.CylinderGeometry(0.014, 0.015, 0.15, 8), leather, 0, -0.005, 0);
    add(new THREE.SphereGeometry(0.022, 10, 8), iron, 0, -0.095, 0);
    add(new THREE.BoxGeometry(0.17, 0.02, 0.03), iron, 0, 0.08, 0);
    add(flat([[-0.023, 0.085], [0.023, 0.085], [0.02, 0.74], [0, 0.82], [-0.02, 0.74]], 0.008), steel, 0, 0, 0);
  } else if (model === 'axe') {
    add(new THREE.CylinderGeometry(0.015, 0.018, 0.76, 8), wood, 0, 0.26, 0);
    add(new THREE.BoxGeometry(0.055, 0.075, 0.045), iron, 0, 0.56, 0);
    add(flat([[0.02, -0.03], [0.11, -0.085], [0.15, -0.1], [0.15, 0.1], [0.11, 0.07], [0.02, 0.03]], 0.02), steel, 0, 0.56, 0);
  } else if (model === 'mace') {
    add(new THREE.CylinderGeometry(0.015, 0.017, 0.6, 8), wood, 0, 0.18, 0);
    add(new THREE.CylinderGeometry(0.024, 0.024, 0.05, 10), iron, 0, 0.47, 0);
    add(new THREE.IcosahedronGeometry(0.058, 0), steel, 0, 0.53, 0);
  } else if (model === 'shield') {
    const board = weaponMat(HEX6.test(look || '') ? look : '#8a6a42', 0.85, 0);
    add(new THREE.CylinderGeometry(0.29, 0.29, 0.02, 28).rotateX(Math.PI / 2), board, 0, 0, 0.01);
    add(new THREE.TorusGeometry(0.29, 0.012, 6, 28), iron, 0, 0, 0.01);
    add(new THREE.SphereGeometry(0.06, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), iron, 0, 0, 0.02);
  } else if (model === 'torch') {
    return makeTorch(fp);
  } else if (model === 'pick') {
    return makeTool('pickaxe');
  } else if (model === 'sickle') {
    // a short wooden grip, a tang out of it, the blade a flat crescent that comes round over the edge's side (+x)
    add(new THREE.CylinderGeometry(0.014, 0.016, 0.14, 8), wood, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.006, 0.007, 0.05, 6), iron, 0, 0.09, 0);
    const R = 0.105, blade = add(new THREE.TorusGeometry(R, 0.011, 4, 18, Math.PI * 1.05), steel, R, 0.11, 0);
    blade.scale.z = 0.3;
  } else return null;
  return g;
}
/**
 * A torch: a shaft of wood, its head wound with pitch-soaked cloth under two iron bands, the flame over it and its
 * light (carried: the light pool reaches it). userData.fire: what burns (the flame, its glow, the light); lit(on)
 * kindles it or puts it out (rig: it burns while it is held; taken off, it goes out).
 * The light falls off gently (decay 1, not as the square) and reaches far (48 m): the world about one is lit, and
 * what is next to the flame is not drowned in it. fp: one's own torch, seen from one's own eyes: its light stands
 * higher, at the height of the head (not a hand's breadth from the eyes, on the hand and the grass before them),
 * and it has no glow about the flame (that close to the eyes the glow filled the picture); others see it as it is. The flame rises upright however the hand holds the torch, and flickers, and so does the
 * light.
 */
function makeTorch(fp = false) {
  // (held aslant, its head toward the wrist: up and forward, out of the hanging hand; the grip stays at the origin)
  const g = new THREE.Group(), body = new THREE.Group(); body.rotation.z = THREE.MathUtils.degToRad(TORCH_TILT); g.add(body);
  const add = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  const wood = weaponMat('#5a3e26', 0.9, 0), iron = weaponMat('#3e4044', 0.5, 0.7);
  const pitch = TOOL_MAT.pitch ||= new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 1 });
  const ember = TOOL_MAT.ember ||= new THREE.MeshStandardMaterial({ color: 0x1a0d06, emissive: 0xff6a1a, emissiveIntensity: 1.6, roughness: 1 });
  add(new THREE.CylinderGeometry(0.019, 0.016, 0.56, 8), wood, 0, 0.17, 0);                    // the shaft: grip at the origin
  add(new THREE.CylinderGeometry(0.036, 0.028, 0.12, 10), pitch, 0, 0.5, 0);                    // the wound head (its foot in the shaft)
  for (const y of [0.465, 0.53]) add(new THREE.TorusGeometry(0.035, 0.005, 4, 12).rotateX(Math.PI / 2), iron, 0, y, 0);
  const top = add(new THREE.CylinderGeometry(0.031, 0.0345, 0.02, 10), ember, 0, 0.555, 0); top.castShadow = false;   // glowing on top (5 mm out of the head)
  const fire = new THREE.Group(); fire.position.set(0, 0.58, 0); body.add(fire);
  const flame = new THREE.Group(); fire.add(flame);
  const mat = flameMaterial(Math.random() * 10); mat.uniforms.uK.value = 1.15;
  for (const a of [0, Math.PI / 2]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.32).translate(0, 0.15, 0), mat); p.rotation.y = a; p.castShadow = false; p.renderOrder = 5; flame.add(p); }
  if (!fp) { const glow = halo(0.9, 0xffa040, 0.35); glow.sp.position.y = 0.1; glow.sp.material.opacity = 0.35; flame.add(glow.sp); }
  const light = new THREE.PointLight(0xffa04a, 0, TORCH_REACH, 1); light.position.y = fp ? 0.92 : 0.12; flame.add(light);   // (the flame stands upright: y is up)
  const BASE = TORCH_LIGHT, q = new THREE.Quaternion();
  let on = true;
  // each frame it is drawn: the flame's time, the light's flicker, the flame turned upright against the hand
  flame.children[0].onBeforeRender = () => {
    const t = performance.now() / 1000;
    mat.uniforms.uT.value = t;
    light.intensity = on ? BASE * (0.86 + 0.08 * Math.sin(t * 13.1) + 0.06 * Math.sin(t * 7.3 + 1.7)) : 0;
    if (fire.parent) { fire.parent.getWorldQuaternion(q); flame.quaternion.copy(q.invert()); }
  };
  const lit = v => { on = !!v; fire.visible = on; top.material = on ? ember : pitch; light.intensity = on ? BASE : 0; if (on) carry(light); else uncarry(light); };
  lit(true);
  g.userData.fire = { lit, light };
  return g;
}
/** a tool, made here: its grip at the origin, standing along +y out of the fist's thumb side (the ladle hangs down) */
export function makeTool(kind) {
  const wood = TOOL_MAT.wood ||= new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.85 });
  const iron = TOOL_MAT.iron ||= new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.45, metalness: 0.7 });
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  if (kind === 'axe') {
    add(new THREE.CylinderGeometry(0.017, 0.02, 0.8, 8), wood, 0, 0.2, 0);
    // the head: the eye round the helve, the cheeks drawn out to a broad thin bit
    add(new THREE.BoxGeometry(0.06, 0.07, 0.045), iron, 0, 0.55, 0);
    const bit = new THREE.Shape([[0.02, -0.03], [0.1, -0.075], [0.135, -0.085], [0.135, 0.085], [0.1, 0.06], [0.02, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)));
    const cheeks = add(new THREE.ExtrudeGeometry(bit, { depth: 0.022, bevelEnabled: false }), iron, 0, 0.55, -0.011);
  } else if (kind === 'pickaxe') {
    // a miner's pick: the helve, the eye round it, a point drawn out to either side
    add(new THREE.CylinderGeometry(0.017, 0.02, 0.8, 8), wood, 0, 0.2, 0);
    add(new THREE.BoxGeometry(0.06, 0.055, 0.045), iron, 0, 0.56, 0);
    for (const sd of [-1, 1]) add(new THREE.ConeGeometry(0.024, 0.24, 6), iron, sd * 0.14, 0.555, 0).rotation.z = -sd * (Math.PI / 2 - 0.12);
  } else if (kind === 'hammer') {
    add(new THREE.CylinderGeometry(0.014, 0.016, 0.34, 8), wood, 0, 0.09, 0);
    add(new THREE.BoxGeometry(0.13, 0.055, 0.055), iron, 0, 0.26, 0);
  } else if (kind === 'bread') {
    const crust = TOOL_MAT.crust ||= new THREE.MeshStandardMaterial({ color: 0xa8713a, roughness: 0.9 });
    add(new THREE.SphereGeometry(0.06, 10, 7), crust, 0, 0.035, 0).scale.set(0.8, 1.25, 0.75);
  } else if (kind === 'bucket') {
    // a pail of staves with two hoops: the bail's top at the origin, the pail hanging under it, water in it
    const stave = TOOL_MAT.stave ||= new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 0.9, side: THREE.DoubleSide });
    const water = TOOL_MAT.water ||= new THREE.MeshStandardMaterial({ color: 0x1a2a30, roughness: 0.08, metalness: 0.2 });
    add(new THREE.TorusGeometry(0.13, 0.007, 5, 14, Math.PI), iron, 0, -0.13, 0);
    add(new THREE.CylinderGeometry(0.135, 0.11, 0.24, 14, 1, true), stave, 0, -0.25, 0);
    add(new THREE.CylinderGeometry(0.11, 0.11, 0.012, 14), stave, 0, -0.364, 0);
    add(new THREE.CylinderGeometry(0.125, 0.125, 0.006, 14), water, 0, -0.17, 0);
    for (const [y, r] of [[-0.18, 0.131], [-0.32, 0.118]]) add(new THREE.TorusGeometry(r, 0.006, 4, 16), iron, 0, y, 0).rotation.x = Math.PI / 2;
  } else if (kind === 'wood') {
    // an armful of split logs across the body: three side by side, one on top; the origin is the middle one's middle
    // bark round the side, the cut wood on the ends: one material, the colour in the vertices (one draw a log, not three)
    const logMat = TOOL_MAT.log ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const barkC = new THREE.Color(0x5a4532), cutC = new THREE.Color(0xc9a777);
    const logGeo = (r, len) => {
      const g = new THREE.CylinderGeometry(r, r * 0.94, len, 7), n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (const gr of g.groups) for (let k = gr.start; k < gr.start + gr.count; k++) { const v = g.index.getX(k), c = gr.materialIndex === 0 ? barkC : cutC; col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.clearGroups();
      return g;
    };
    for (const [y, z, len, r, sh, tw] of [[0, -0.095, 0.54, 0.044, 0.02, 0.05], [0, 0, 0.5, 0.045, -0.02, -0.04], [0, 0.095, 0.56, 0.043, 0.01, 0.03], [0.078, -0.047, 0.48, 0.042, -0.01, -0.06]]) {
      const log = add(logGeo(r, len), logMat, sh, y, z);
      log.rotation.set(0, tw, Math.PI / 2);
    }
  } else if (kind === 'basket') {
    // the handle's top at the origin (there the fist holds it), the handle across x, the basket hanging under it
    const wicker = TOOL_MAT.wicker ||= new THREE.MeshStandardMaterial({ color: 0x9a7a45, roughness: 0.95, side: THREE.DoubleSide });
    const crust = TOOL_MAT.crust ||= new THREE.MeshStandardMaterial({ color: 0xa8713a, roughness: 0.9 });
    const cloth = TOOL_MAT.cloth ||= new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 1 });
    add(new THREE.TorusGeometry(0.15, 0.011, 6, 16, Math.PI), wicker, 0, -0.15, 0);
    add(new THREE.CylinderGeometry(0.16, 0.12, 0.15, 14, 1, true), wicker, 0, -0.225, 0);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.012, 14), wicker, 0, -0.3, 0);
    add(new THREE.TorusGeometry(0.16, 0.012, 6, 18), wicker, 0, -0.15, 0).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.145, 0.135, 0.02, 14), cloth, 0, -0.19, 0);
    for (const [x, z, r] of [[-0.05, 0.03, 0.4], [0.06, -0.03, -0.9], [0.0, 0.07, 1.6]]) {
      const loaf = add(new THREE.SphereGeometry(0.05, 8, 6), crust, x, -0.165, z);
      loaf.scale.set(1.3, 0.7, 0.8); loaf.rotation.y = r;
    }
  } else {
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.64, 6), wood, 0, -0.28, 0);
    const bowl = add(new THREE.SphereGeometry(0.045, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), iron, 0.03, -0.6, 0);
    bowl.material = TOOL_MAT.bowl ||= Object.assign(iron.clone(), { side: THREE.DoubleSide });
  }
  return g;
}

// Clips played once. kit.js closes every clip that does not end as it begins with one more key, the first pose
// again (right for what loops); played once, such a clip would snap back to its beginning as it ends (one who sat
// down stood for a moment): these are played without that key.
const ONCE = new Set(['sit_down', 'stand_up', 'lie_down', 'get_up', 'put_bucket', 'put_wood', 'lift_bucket', 'lift_wood']);
const UNCLOSED = new WeakMap();
function unclosed(clip) {
  if (UNCLOSED.has(clip)) return UNCLOSED.get(clip);
  let out = clip, end = 0;
  const added = clip.tracks.every(t => {
    const n = t.getValueSize(), v = t.values, last = v.length - n, k = t.times.length;
    if (k < 2 || Math.abs(t.times[k - 1] - clip.duration) > 1e-4) return false;
    for (let i = 0; i < n; i++) if (v[i] !== v[last + i]) return false;
    end = Math.max(end, t.times[k - 2]);
    return true;
  });
  if (added && clip.tracks.length) out = new THREE.AnimationClip(clip.name, end, clip.tracks.map(t =>
    new t.constructor(t.name, t.times.slice(0, -1), t.values.slice(0, -t.getValueSize()))));
  UNCLOSED.set(clip, out);
  return out;
}

/** wrap an angle to -PI..PI */
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * A figure in the scene: obj (a Group placed and turned by its owner via place()), moved by update().
 * yawBase: the yaw at which the figure faces its owner's "forward" (players look along -Z: PI; villagers 0).
 * own: the person is already its own (personFor), not to be copied; fp: play the first-person clips (the own body).
 */
export function createBody(gltf, { yawBase = 0, own = false, fp = false, faceLook = false, arms = false } = {}) {
  const obj = new THREE.Group();
  const body = own ? gltf.scene : cloneSkinned(gltf.scene);   // a person from personFor() is already its own
  obj.add(body);
  const mixer = new THREE.AnimationMixer(body);
  const acts = {};
  for (const clip of gltf.animations) acts[clip.name] = mixer.clipAction(ONCE.has(clip.name) ? unclosed(clip) : clip);
  mixer.setTime(Math.random() * 3);
  let cur = null, bodyYaw = null, twist = 0, turned = false, gaitNow = null;
  let prevAct = null, shot = null, clock = 0;   // shot: a clip played once (lying down, getting up) until `end` on the clock
  let carried = null;                           // what it carried last ('bucket' | 'wood'): what it sets down
  let logs = null, lying = null;                // the armful in its arms; what it has set down ({mesh, kind, y, fall})
  let released = false, grasped = false;        // the house said: it lies there now / it is gone from there (handover())
  let size = (gltf.tall || TALL_STD) / TALL_STD;     // its stride by its legs (below): the clips' pace over the ground
  const hipsOf = {};                            // sit_down, stand_up: the hips' height standing and seated ([y, y])
  /** how far down on the seat the hips are now (0 standing .. 1 seated), in the clip `name` that sits down or stands up */
  function seated(name) {
    if (!(name in hipsOf)) {
      const t = acts[name].getClip().tracks.find(t => t.name === 'pelvis.position'), v = t && t.values;
      hipsOf[name] = v && Math.abs(v[1] - v[v.length - 2]) > 0.05 ? (name === 'sit_down' ? [v[1], v[v.length - 2]] : [v[v.length - 2], v[1]]) : null;
    }
    const h = hipsOf[name];
    if (h && bones.pelvis) return Math.min(1, Math.max(0, (h[0] - bones.pelvis.position.y) / (h[0] - h[1])));
    const k = Math.min(1, Math.max(0, acts[name].time / acts[name].getClip().duration)), e = k * k * (3 - 2 * k);
    return name === 'sit_down' ? e : 1 - e;
  }
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  const hipsAsPlayed = new THREE.Quaternion(), spineAsPlayed = new THREE.Quaternion();
  const last = new THREE.Vector3(), vel = new THREE.Vector3();
  let have = false;
  const v = new THREE.Vector3();   // the measured velocity, smoothed (positions come in steps)
  const bones = {};
  body.traverse(o => { if (o.isBone) bones[o.name] = o; });
  // how long its legs are: where the hips rest over the feet (a child's are shorter than its height says)
  if (bones.pelvis) { obj.updateMatrixWorld(true); const y = bones.pelvis.getWorldPosition(_a).y; if (y > 0.3 && y < 1.5) size = y / HIPS_STD; }
  // a seated player's look, turned in the upper body: how much of it each bone takes, and how each was played
  const HEAD = [['spine_03', 0.15], ['neck_01', 0.3], ['Head', 0.55]].filter(([n]) => bones[n]).map(([n, k]) => ({ bone: bones[n], k, played: new THREE.Quaternion(), on: false }));
  let headYaw = 0, headPitch = 0;

  // the tool it works with: in the right fist, along the line from the little finger's root to the forefinger's
  let tool = null, toolKind = null;
  function hold(kind) {
    if (kind === toolKind) return;
    if (tool) tool.removeFromParent();
    tool = null; toolKind = kind;
    const hand = bones.hand_r, mid = bones.middle_01_r, idx = bones.index_01_r, pinky = bones.pinky_01_r;
    if (!kind || !hand || !mid || !idx || !pinky) return;
    const F = mid.position.clone().normalize();
    const A = idx.position.clone().sub(pinky.position); A.addScaledVector(F, -A.dot(F)).normalize();
    const N = new THREE.Vector3().crossVectors(F, A);
    tool = makeTool(kind);
    const t = THREE.MathUtils.degToRad(TILT[kind] || 0);
    const Y = A.clone().multiplyScalar(Math.cos(t)).addScaledVector(F, Math.sin(t)), X = F.clone().multiplyScalar(Math.cos(t)).addScaledVector(A, -Math.sin(t));
    tool.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, N));
    tool.position.copy(mid.position).multiplyScalar(0.8).addScaledVector(N, TOOL_IN);
    const s = new THREE.Vector3(); hand.getWorldScale(s); tool.scale.setScalar(1 / (s.x || 1));
    hand.add(tool);
  }

  // what a player holds (the house says: {main, off}, each {model, look} or null): a weapon in the fist, a shield on
  // the left forearm. The fingers close round a grip as the woodcutter's do round the axe (chop's first moment), and
  // the grip lies in the hollow they close round: its axis through the middle of each finger's ring of joints.
  // Put away (drawn: false) the right hand's weapon hangs at the left hip, the left hand's at the right, a shield
  // lies on the back; the hands are open.
  const FINGERS = { r: /^(thumb|index|middle|ring|pinky)(_\d+)?_r$/, l: /^(thumb|index|middle|ring|pinky)(_\d+)?_l$/ };
  const ARM = /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/;
  const restHand = { r: bones.hand_r && bones.hand_r.quaternion.clone(), l: bones.hand_l && bones.hand_l.quaternion.clone() };
  /** the fist closed round a grip, in the hand's space: {grips: [[bone, quaternion]], centre, axis (little finger -> forefinger)} or null */
  function fist(side) {
    const q = {};
    for (const t of acts.chop ? acts.chop.getClip().tracks : []) {
      const [name, what] = t.name.split('.');
      if (what === 'quaternion' && FINGERS[side].test(name) && bones[name]) q[name] = new THREE.Quaternion().fromArray(t.values);
    }
    const mids = {}, centre = new THREE.Vector3();
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      const p = new THREE.Vector3(), r = new THREE.Quaternion(), sum = new THREE.Vector3();
      let last = null;
      for (const k of ['01', '02', '03']) {
        const b = bones[`${f}_${k}_${side}`]; if (!b || !q[b.name]) return null;
        p.add(_a.copy(b.position).applyQuaternion(r)); r.multiply(q[b.name]); sum.add(p); last = b;
      }
      const tip = last.children.find(c => c.isBone);
      p.add((tip ? _a.copy(tip.position) : _a.set(0, 0.025, 0)).applyQuaternion(r)); sum.add(p);
      mids[f] = sum.multiplyScalar(0.25); centre.add(mids[f]);
    }
    return { grips: Object.entries(q).map(([n, v]) => [bones[n], v]), centre: centre.multiplyScalar(0.25), axis: mids.index.clone().sub(mids.pinky).normalize() };
  }
  // where things put away hang (measured once on the body as it stands at rest, its clothes on it): how far out the
  // hips' sides are over the length a weapon hangs down, how far back the back is where a shield lies
  let hang = null;
  if (arms && bones.pelvis && bones.spine_03 && bones.thigh_l && bones.thigh_r) {
    obj.updateMatrixWorld(true);
    const hip = new THREE.Vector3(), back = new THREE.Vector3(), tl = new THREE.Vector3(), tr = new THREE.Vector3(), p = new THREE.Vector3();
    bones.thigh_l.getWorldPosition(tl); bones.thigh_r.getWorldPosition(tr); bones.spine_03.getWorldPosition(back);
    hip.copy(tl).add(tr).multiplyScalar(0.5);
    const k = hip.y / HIPS_STD || 1;
    let xl = tl.x + 0.07 * k, xr = -tr.x + 0.07 * k, zb = back.z - 0.08 * k;
    body.traverse(m => {
      if (!m.isSkinnedMesh || !m.geometry.attributes.position || !m.geometry.attributes.skinIndex) return;
      m.skeleton.update();
      const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, names = m.skeleton.bones.map(b => ARM.test(b.name));
      for (let i = 0; i < pos.count; i++) {
        if (names[si.getX(i)]) continue;   // (the arms hang beside the hips: they are not the hips)
        m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld);
        if (p.y < hip.y + 0.12 * k && p.y > hip.y - 0.8 * k && p.z > hip.z - 0.3 * k && p.z < hip.z + 0.14 * k) { if (p.x > xl) xl = p.x; if (-p.x > xr) xr = -p.x; }
        if (Math.abs(p.y - back.y) < 0.3 * k && Math.abs(p.x) < 0.26 * k && p.z < zb) zb = p.z;
      }
    });
    hang = { k, hip, back, xl, xr, zb, pelvis: bones.pelvis.matrixWorld.clone().invert(), spine: bones.spine_03.matrixWorld.clone().invert() };
  }
  const SLANT = THREE.MathUtils.degToRad(12);   // a weapon at the hip leans back by this much
  /** put away: at the hip across from its hand, or on the back (hang's measures, taken at rest, into the bone's space) */
  function stow(mesh, model, side) {
    const s = new THREE.Vector3(), m4 = new THREE.Matrix4();
    let bone, inv;
    if (model === 'shield') {
      // flat on the back, its face out behind, a finger's width off what is there
      bone = bones.spine_03; inv = hang.spine;
      m4.makeBasis(_a.set(-1, 0, 0), _b.set(0, 1, 0), new THREE.Vector3(0, 0, -1)).setPosition(0, hang.back.y - 0.02 * hang.k, hang.zb - 0.015 * hang.k);
    } else {
      // beside the hip, flat to it: a sword hangs by its hilt, point down and back; what has a head hangs by the head
      bone = bones.pelvis; inv = hang.pelvis;
      const left = side === 'r', out = left ? 1 : -1, x = (left ? hang.xl : hang.xr) + (model === 'mace' ? 0.07 : 0.03) * hang.k;   // (clear of the hip by the thing's own thickness)
      const sword = model === 'sword', drop = sword ? 0 : model === 'sickle' ? 0.12 : 0.5;
      const Y = new THREE.Vector3(0, sword ? -Math.cos(SLANT) : Math.cos(SLANT), sword ? -Math.sin(SLANT) : Math.sin(SLANT));
      const Z = new THREE.Vector3(out, 0, 0), X = new THREE.Vector3().crossVectors(Y, Z);
      m4.makeBasis(X, Y, Z).setPosition(out * x, hang.hip.y + 0.06 * hang.k - drop * Math.cos(SLANT), hang.hip.z + 0.04 * hang.k - drop * Math.sin(SLANT));
    }
    m4.premultiply(inv).decompose(mesh.position, mesh.quaternion, s);
    bone.getWorldScale(s); mesh.scale.setScalar(1 / (s.x || 1));
    bone.add(mesh);
  }
  let heldKey = 'null', heldWhat = null, drawn = true, heldObjs = [], grips = [], shield = null;
  function held(h) { heldWhat = h || null; rig(); }
  /** the weapons out (true) or put away (false) */
  function draw(on) { drawn = !!on; rig(); }
  function rig() {
    const h = heldWhat, out = drawn || !hang;
    const key = JSON.stringify([h, out]);
    if (key === heldKey) return;
    heldKey = key;
    for (const o of heldObjs) { o.removeFromParent(); if (o.userData.fire) o.userData.fire.lit(false); }   // (a torch taken away: its light goes with it)
    heldObjs = []; grips = []; shield = null;
    for (const [place, side] of [['main', 'r'], ['off', 'l']]) {
      const w = h && h[place];
      const hand = bones['hand_' + side], mid = bones['middle_01_' + side], idx = bones['index_01_' + side], pinky = bones['pinky_01_' + side], arm = bones['lowerarm_' + side];
      const mesh = w && hand && mid && idx && pinky && arm ? makeWeapon(w.model, w.look, fp) : null;
      if (!mesh) continue;
      heldObjs.push(mesh);
      // a torch is never put away: it stays in its hand and burns, weapons out or not (one carries it to see by)
      if (mesh.userData.fire) mesh.userData.fire.lit(true);
      if (!out && !mesh.userData.fire) { stow(mesh, w.model, side); continue; }
      const F = mid.position.clone().normalize();
      const A = idx.position.clone().sub(pinky.position); A.addScaledVector(F, -A.dot(F)).normalize();
      const N = new THREE.Vector3().crossVectors(F, A);
      // the way the palm looks, to which the fingers close: F x A on the left hand, the other way on the right
      // (measured on the kit's bodies: the closed fingers' joints lie on that side)
      const palm = side === 'r' ? N.clone().negate() : N;
      const s = new THREE.Vector3();
      if (w.model === 'shield') {
        // strapped to the forearm: its face the way the back of the hand looks, its middle a hand's width above the wrist
        const D = hand.position.clone().normalize(), B = palm.clone().negate().applyQuaternion(restHand[side] || hand.quaternion);
        B.addScaledVector(D, -B.dot(D)).normalize();
        mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(D, B), D, B));
        mesh.position.copy(hand.position).multiplyScalar(0.62).addScaledVector(B, 0.06);
        arm.getWorldScale(s); mesh.scale.setScalar(1 / (s.x || 1));
        arm.add(mesh);
        if (side === 'l') shield = mesh;
        const fs = fist(side); if (fs) grips.push(...fs.grips);   // (its hand holds the strap)
        continue;
      }
      const fi = fist(side);
      if (fi) {
        // in the hollow of the fist: the grip along the line through the fingers' rings, the edge the knuckles' way
        const Y = fi.axis, X = F.clone().addScaledVector(Y, -F.dot(Y)).normalize();
        mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, new THREE.Vector3().crossVectors(X, Y)));
        mesh.position.copy(fi.centre);
        grips.push(...fi.grips);
      } else {
        mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(F, A, N));
        mesh.position.copy(mid.position).multiplyScalar(0.8).addScaledVector(palm, TOOL_IN);
      }
      hand.getWorldScale(s); mesh.scale.setScalar(1 / (s.x || 1));
      hand.add(mesh);
    }
  }

  // The shield arm (the house says: block): raised before the body, the forearm across it, the shield's face to the
  // front; the kit's clip 'block' if it has one, else this pose. A shield blow ('bash') thrusts that arm forward once.
  let blocking = false, blockW = 0, thrust = -1, armOn = false;
  const upPlayed = new THREE.Quaternion(), lowPlayed = new THREE.Quaternion();   // the arm as the clip had it (put back before the next frame, as the hips' turn is)
  const THRUST = 0.42, THRUST_AT = 0.14, _u = new THREE.Vector3(), _f = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Quaternion(), _pq = new THREE.Quaternion();
  /** turn a bone (in the world) so that the line `from` on it comes to lie along `to`, by the share w */
  function swingTo(bone, from, to, w) {
    _d.setFromUnitVectors(from, to); if (w < 1) _d.slerp(_q.identity(), 1 - w);
    bone.parent.getWorldQuaternion(_pq);
    bone.quaternion.premultiply(_q.copy(_pq).invert().multiply(_d).multiply(_pq));
    bone.updateWorldMatrix(false, true);
  }
  function shieldArm(dt) {
    const clip = !!acts.block;
    blockW += ((blocking && !clip ? 1 : 0) - blockW) * Math.min(1, dt * 12);
    let p = 0;
    if (thrust >= 0) { thrust += dt; if (thrust >= THRUST) thrust = -1; else p = thrust < THRUST_AT ? thrust / THRUST_AT : 1 - (thrust - THRUST_AT) / (THRUST - THRUST_AT); }
    const w = Math.max(blockW, Math.min(1, p * 3));
    const up = bones.upperarm_l, low = bones.lowerarm_l, hand = bones.hand_l;
    if (w < 0.01 || !up || !low || !hand) return;
    upPlayed.copy(up.quaternion); lowPlayed.copy(low.quaternion); armOn = true;
    // the upper arm forward by 50 degrees (a thrust: 78), the forearm bent 80 degrees across the body (a thrust: 40)
    const lift = THREE.MathUtils.degToRad(50 + 28 * p), bend = THREE.MathUtils.degToRad(80 - 40 * p);
    _u.set(0.12, -Math.cos(lift), Math.sin(lift)).normalize();
    _c.set(-1, 0.3, 0.25).addScaledVector(_u, -_c.dot(_u)).normalize();
    _f.copy(_u).multiplyScalar(Math.cos(bend)).addScaledVector(_c, Math.sin(bend));
    _u.applyAxisAngle(UP, obj.rotation.y); _f.applyAxisAngle(UP, obj.rotation.y);
    obj.updateMatrixWorld(true);
    swingTo(up, _a.setFromMatrixPosition(low.matrixWorld).sub(_b.setFromMatrixPosition(up.matrixWorld)).normalize(), _u, w);
    swingTo(low, _a.setFromMatrixPosition(hand.matrixWorld).sub(_b.setFromMatrixPosition(low.matrixWorld)).normalize(), _f, w);
    if (shield) {
      // the shield's face to the front: the forearm turned about its own line
      _a.setFromMatrixPosition(hand.matrixWorld).sub(_b.setFromMatrixPosition(low.matrixWorld)).normalize();
      shield.getWorldQuaternion(_q); _c.set(0, 0, 1).applyQuaternion(_q); _c.addScaledVector(_a, -_c.dot(_a));
      _b.set(Math.sin(obj.rotation.y), 0, Math.cos(obj.rotation.y)); _b.addScaledVector(_a, -_b.dot(_a));
      if (_c.lengthSq() > 1e-4 && _b.lengthSq() > 1e-4) swingTo(low, _c.normalize(), _b.normalize(), w);
    }
  }

  // A blow, a flinch, a fall (the kit's fight clips; the house says when): played once, laid over whatever else plays,
  // on the bones its tracks name. One who walks keeps its legs to the walk (a blow in passing); a fall takes all of
  // the body and keeps its last moment until it is let up again.
  const LEGS = /^(pelvis|thigh|calf|foot|ball)/, FIGHT = gltf.animations.fight || {};
  const overTracks = {}, _q = new THREE.Quaternion(), _p = new THREE.Vector3();
  let over = null;   // { list, t, dur, hold, out }
  function overlay(name, hold = false, atOnce = false) {
    const a = acts[name]; if (!a) return 0;
    overTracks[name] ||= a.getClip().tracks.map(t => {
      const [bn, what] = t.name.split('.');
      return bones[bn] && (what === 'quaternion' || what === 'position') ? { bone: bones[bn], what, ip: t.createInterpolant(), legs: LEGS.test(bn) } : null;
    }).filter(Boolean);
    over = { name, list: overTracks[name], t: 0, dur: a.getClip().duration, hold, out: -1, atOnce };
    return over.dur;
  }
  function overlaid(dt, moving) {
    if (!over) return;
    over.t += dt;
    if (over.out >= 0) over.out += dt;
    if ((!over.hold && over.t >= over.dur) || over.out >= 0.4) { over = null; return; }
    const w = (over.atOnce ? 1 : Math.min(1, over.t / 0.08)) * (over.hold ? 1 : Math.min(1, (over.dur - over.t) / 0.15)) * (over.out >= 0 ? 1 - over.out / 0.4 : 1);
    const t = Math.min(over.t, over.dur - 1e-3), walk = moving && (!over.hold || over.name === 'block');
    for (const o of over.list) {
      if (walk && o.legs) continue;
      const val = o.ip.evaluate(t);
      if (o.what === 'quaternion') o.bone.quaternion.slerp(_q.fromArray(val), w); else o.bone.position.lerp(_p.fromArray(val), w);
    }
  }

  // work a player does for a while where it stands (the house says: work): its clip instead of standing, its tool
  // in the fist (a weapon held there is put by for as long)
  const JOBS = { chop: ['chop', 'axe'], mine: ['mine', 'pickaxe'], pick: ['pick', null], forge: ['forge', 'hammer'] };
  let job = null;   // { clip, tool, left }
  function work(what, dur = 0) {
    const j = JOBS[what];
    job = j && dur > 0 ? { clip: acts[j[0]] ? j[0] : what === 'mine' && acts.chop ? 'chop' : null, tool: j[1], left: dur } : null;
  }

  // the arm (or both) of one who carries: the pose's, laid over whatever clip plays
  const carryPose = {};
  function carry(act) {
    const [clip, which] = CARRY[act];
    if (!carryPose[clip]) {
      carryPose[clip] = [];
      for (const t of acts[clip] ? acts[clip].getClip().tracks : []) {
        const [name, what] = t.name.split('.');
        if (what === 'quaternion' && which.test(name) && bones[name]) carryPose[clip].push([bones[name], new THREE.Quaternion().fromArray(t.values)]);
      }
    }
    for (const [b, q] of carryPose[clip]) b.quaternion.copy(q);
  }
  // what lies where it was set down, until it is taken up or carried again
  function lay(kind, x, y, z) {
    unlay();
    const mesh = makeTool(kind), ground = obj.position.y + (kind === 'bucket' ? BAIL : LOG_R);
    mesh.position.set(x, Math.max(y, ground), z); mesh.rotation.y = bodyYaw || 0;
    (obj.parent || obj).add(mesh);
    lying = { mesh, kind, ground };
  }
  function unlay() { if (lying) { lying.mesh.removeFromParent(); lying = null; } }

  function play(name, scale, once = false, from = 0) {
    if (fp && acts['fp_' + name]) name = 'fp_' + name;   // the own body: its first-person variant
    const a = acts[name] || acts.idle;
    if (!a) return;
    if (name !== cur) {
      a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = once;
      a.reset().play();
      if (once && from > 0) a.time = Math.min(from, a.getClip().duration);   // begun a while ago (seen late): where it is by now
      if (cur && acts[cur]) acts[cur].crossFadeTo(a, 0.22, false);
      cur = name;
    }
    a.timeScale = scale;
  }

  return {
    obj, body, mixer, bones,
    /** what the house says this player holds ({main, off}; null: nothing) */
    held,
    /** a blow with what it fights with (sword, axe, mace, unarmed): seconds until it lands; 0: no clip to show */
    /** (hand 'off': the left hand's blow, the clip mirrored if the kit has it: attack_<skill>_l) */
    strike(skill, hand) {
      let name = acts['attack_' + skill] ? 'attack_' + skill : 'attack_unarmed';
      if (hand === 'off' && acts[name + '_l']) name += '_l';
      if (over && over.hold && over.name !== 'block') return 0;
      const dur = overlay(name);
      return dur ? Math.min(dur, FIGHT[name] && FIGHT[name].impact > 0 ? FIGHT[name].impact : dur * 0.45) : 0;
    },
    /** it was struck: it flinches (not in the middle of its own blow or fall) */
    struck() { if (!over) overlay('hit_react'); },
    /** it falls and stays down (true), or gets up again (false) */
    /** (rise: it gets up where it fell, as one gets up from lying, if the kit has that clip; else it is simply up again) */
    down(on, rise = false) {
      if (on) { if (!over || !over.hold || over.name === 'block') overlay('die', true); }
      else if (over && over.hold && over.out < 0) { if (!(rise && overlay('get_up', false, true))) over.out = 0; }
    },
    /** the priest's healing gesture, once (a kit without the clip shows none): its length in seconds, or 0 */
    cast() { return over ? 0 : overlay('cast'); },
    /** the weapons out or put away (players; the house says: drawn) */
    draw,
    /** the shield is held up (true) or let down again (the house says: block) */
    block(on) { blocking = !!on; if (!blocking && over && over.name === 'block' && over.out < 0) over.out = 0; },
    /** a blow with the shield: the shield arm thrusts forward once; seconds until it lands */
    bash() { if (over && over.hold && over.name !== 'block') return 0; thrust = 0; return THRUST_AT; },
    /** it works where it stands for dur seconds ('chop', 'mine', 'pick'); null: it stops */
    work,
    /** (dev) the clip it plays and where in it, what its hands hold */
    playing() { return { clip: cur, time: cur && acts[cur] ? acts[cur].time : 0, scale: cur && acts[cur] ? acts[cur].timeScale : 0, size, hand: toolKind || (logs && logs.visible ? 'wood' : null) }; },
    /** how tall it stands (metres), and how fast it goes for that (1: the standard body) */
    tall: gltf.tall || TALL_STD, pace: paceOf(gltf.tall || TALL_STD),
    /**
     * The house's word that what this one sets down lies there now (put), or that what it takes up is gone from
     * there: the hands let go, or have it, at that moment. Returns where the hands' piece is ({x, y, z, yaw}; true
     * if it has none to show), or null: this one is not at it.
     */
    handover(put, kind) {
      if (prevAct !== (put ? 14 : 15) || carried !== kind || !shot) return null;
      const t = clock - shot.at;
      if (put) {
        if (released || t < PUT_AT[kind] - HAND_EARLY) return null;
        released = true;
        const piece = kind === 'bucket' ? (toolKind === 'bucket' ? tool : null) : logs && logs.visible ? logs : null;
        if (!piece) return true;
        piece.getWorldPosition(_a);
        return { x: _a.x, y: _a.y, z: _a.z, yaw: bodyYaw || 0 };
      }
      if (grasped || t < LIFT_AT[kind] - HAND_EARLY) return null;
      return (grasped = true);
    },
    /** where the handle of the well's crank is while it draws water (else null) */
    crank() { return cur === 'draw' && acts.draw ? crankAt(acts.draw.time) : null; },
    /**
     * pos: where it stands; look: its owner's yaw (as sent); state: {mode: 0 stand / 1 walk / 2 run, air, talk, act};
     * speed and direction are measured from the positions it is given.
     * More of the state, all optional: since (seconds it has been at its act when first seen: what is played once is
     * played from there), seated (first seen rising: from a seat, not a bed), kind (first seen setting down: what),
     * lift (a seat's height over the clip's: the body is carried up to it as the hips go down, and back),
     * head ({yaw, pitch}: where a seated player looks, from the way its body faces).
     * faceLook (players): the chest faces where it looks, always; going sideways it does the cross step (slow or
     * fast) to that side (tools/bake/strafe.py); at a slant it walks ahead with the lower body turned into the way;
     * backwards it walks or runs backwards (clips of their own). Else (villagers): the body turns into the way it goes.
     */
    update(pos, look, state, dt, span = 0) {
      // by the time that really went by (span, where the caller knows it), not by dt: dt is capped for slow
      // pictures, and a walk measured by it would turn into a run
      const real = Math.max(dt, span);
      if (have && real > 0) vel.set((pos.x - last.x) / real, 0, (pos.z - last.z) / real);
      v.lerp(vel, Math.min(1, dt * 8));
      last.copy(pos); have = true;
      obj.position.copy(pos);
      const speed = Math.hypot(v.x, v.z);
      const face = look + yawBase;
      // what it does while it stays where it is (state.act, a villager's, from the house): 1 on guard (the fighter's
      // 'idle': ready for a fight), 2 sitting; else it just stands
      let want = face, scale = 1, lower = 0;
      let clip = state.act === 2 && acts.sit ? (state.talk && acts.sit_talk ? 'sit_talk' : 'sit')
        : state.talk ? 'talk' : state.act === 1 || !acts.stand ? 'idle' : 'stand';
      const work = WORK[state.act];
      if (work && work[0] && acts[work[0]] && !state.talk) clip = work[0];
      if (job) { job.left -= dt; if (job.left <= 0) job = null; else if (job.clip) clip = job.clip; }
      // into the bed and out of it: one who was seen awake lies down (sitting on the bed, then back); one who gets
      // up (act 10, a moment before the house lets it go) sits up
      clock += dt;
      const act = state.act || 0;
      // seen for the first time in the middle of something (the house says since when): as if seen from its start
      const late = prevAct === null && state.since >= 0 ? state.since : null;
      if (prevAct !== null ? act !== prevAct : late !== null) {
        // (setting down and taking up: once, then it stands as the clip ends; sitting down and standing up likewise)
        const lift = state.bucket ? 'bucket' : 'wood', was = prevAct !== null ? prevAct : state.seated ? 2 : 6;
        if (prevAct === null && act === 14) carried = state.kind || null;
        const name = act === 6 ? 'lie_down' : act === 2 ? 'sit_down' : act === 10 ? (was === 2 ? 'stand_up' : was === 6 ? 'get_up' : null)
          : act === 14 && carried ? 'put_' + carried : act === 15 ? 'lift_' + lift : null;
        const at = clock - (late || 0);
        shot = name && acts[name] ? { name, at, end: act === 10 || act === 14 || act === 15 ? Infinity : at + acts[name].getClip().duration - 0.1 } : null;
        if (act === 15) carried = lift;
        released = grasped = false;
      }
      prevAct = act;
      if (act === 11 || act === 12) carried = work[1];
      // what is in its hands now: the tool of its work; while it sets down or takes up, until or from the moment of the clip
      let inHand = work ? work[1] : job ? job.tool : null;
      // (a house that keeps the things says when it lies there or is gone: the hands go by that, within a moment)
      const st = shot ? clock - shot.at : Infinity;
      if (act === 14 && shot && carried && (housed ? !released && st < PUT_AT[carried] + HAND_WAIT : st < PUT_AT[carried])) inHand = carried;
      if (act === 15 && carried && (!shot || (housed ? grasped || st >= LIFT_AT[carried] + HAND_WAIT : st >= LIFT_AT[carried]))) inHand = carried;
      const had = toolKind || (logs && logs.visible ? 'wood' : null);
      if (lying && (housed || inHand === lying.kind)) unlay();     // taken up (or carried again from elsewhere)
      const once = !!shot && clock < shot.end;
      if (once) clip = shot.name;
      if (state.air) {
        clip = 'jump';
      } else if (speed > 0.35 && state.mode !== 0) {
        const go = Math.atan2(v.x, v.z);                       // the way it moves, as a figure's yaw
        const rel = wrap(go - face);
        const back = Math.abs(rel) > 1.75;                     // more than ~100 degrees off: walking backwards
        // sideways (more than 60 degrees off ahead and behind): the cross step to the side it goes (rel < 0: its right);
        // at a slant it walks ahead (or back), the lower body turned into the way, the chest still where it looks
        const side = faceLook && Math.abs(Math.sin(rel)) > 0.866 && acts.side_walk_r;
        if (faceLook && !side) lower = Math.max(-0.75, Math.min(0.75, back ? wrap(rel - Math.PI) : rel));
        if (!faceLook) want = back ? go + Math.PI : go;
        const n = speed / size;                                // as fast as the standard body would go
        // the faster gait `to` from its bound on; in it already, it is kept a little below that, else left a little above
        let rev = 1;
        const fast = to => n >= GAIT[to] * (gaitNow === to ? 1 - KEEP : 1 + KEEP);
        if (side) {
          gaitNow = state.mode === 2 ? 'side_run' : 'side_walk';
          clip = gaitNow + (rel < 0 ? '_r' : '_l');
        } else if (back && faceLook && acts.back_walk) {
          clip = gaitNow = state.mode === 2 ? 'back_run' : 'back_walk';
        } else {
          gaitNow = state.mode === 2 && fast('sprint') ? 'sprint' : fast('run') ? 'run' : 'walk';
          if (!acts[gaitNow]) gaitNow = gaitNow === 'sprint' ? 'run' : 'walk';
          clip = gaitNow;
          if (back) rev = -1;
        }
        scale = played(gaitNow, n) * rev;
      }
      if (bodyYaw === null) bodyYaw = want;
      bodyYaw += wrap(want - bodyYaw) * Math.min(1, dt * (faceLook ? 25 : 9));
      obj.rotation.y = bodyYaw;
      // the mixer writes a bone only when its clip moved it: what was turned last time goes back first, else the
      // turn would add up frame by frame (a spine that the clip holds still would spin)
      if (turned) { bones.pelvis.quaternion.copy(hipsAsPlayed); bones.spine_01.quaternion.copy(spineAsPlayed); turned = false; }
      for (const h of HEAD) if (h.on) { h.bone.quaternion.copy(h.played); h.on = false; }
      if (armOn) { bones.upperarm_l.quaternion.copy(upPlayed); bones.lowerarm_l.quaternion.copy(lowPlayed); armOn = false; }
      const one = once && clip === shot.name;
      play(clip, scale, one, one ? clock - shot.at : 0);
      mixer.update(dt);
      if (CARRY[act]) carry(act);
      for (const [b, q] of grips) b.quaternion.copy(q);
      if (blocking && acts.block && !over) overlay('block', true);
      overlaid(dt, speed > 0.35 && state.mode !== 0);
      shieldArm(dt);
      // a seat higher or lower than the clip's: standing it is on the ground, seated on the seat, between as the hips go
      if (state.lift && shot && (shot.name === 'sit_down' || shot.name === 'stand_up') && (act === 2 || act === 10))
        obj.position.y = pos.y - state.lift * (1 - (cur === shot.name ? seated(shot.name) : shot.name === 'sit_down' ? 1 : 0));
      // a body with shorter or longer legs than the clips' sits on the seat all the same (kit.js: seatUp), not in it
      if (body.userData.seatUp && (act === 2 || act === 10)) {
        const moving = shot && (shot.name === 'sit_down' || shot.name === 'stand_up');
        obj.position.y += body.userData.seatUp * (!moving ? (act === 2 ? 1 : 0) : cur === shot.name ? seated(shot.name) : shot.name === 'sit_down' ? 1 : 0);
      }
      obj.updateMatrixWorld(true);
      // set down this moment: it stays where the hands had it (the logs fall the last of the way)
      if (!housed && act === 14 && had && !inHand && had === carried) {
        if (had === 'bucket' && tool) { tool.getWorldPosition(_a); lay('bucket', _a.x, 0, _a.z); }
        else if (logs) { logs.getWorldPosition(_a); lay('wood', _a.x, _a.y, _a.z); }
      }
      if (lying && lying.mesh.position.y > lying.ground) lying.mesh.position.y = Math.max(lying.ground, lying.mesh.position.y - dt * 1.6);
      hold(inHand === 'wood' ? null : inHand);
      for (const o of heldObjs) if (o.parent === bones.hand_r) o.visible = !tool;   // (no weapon and tool in one fist)
      if (inHand === 'wood' && bones.hand_l && bones.hand_r) {
        // the armful: on the forearms, a little above and behind the wrists' middle, across the body
        if (!logs) { logs = makeTool('wood'); obj.add(logs); }
        logs.visible = true;
        bones.hand_l.getWorldPosition(_a); bones.hand_r.getWorldPosition(_b);
        _a.add(_b).multiplyScalar(0.5); _a.y += 0.065; _a.x -= Math.sin(bodyYaw) * 0.055; _a.z -= Math.cos(bodyYaw) * 0.055;
        logs.position.copy(obj.worldToLocal(_a));
      } else if (logs) logs.visible = false;
      if (tool && HANGS[toolKind]) {
        // upright, its handle across the body
        tool.updateWorldMatrix(true, false);
        tool.parent.getWorldQuaternion(_q);
        tool.quaternion.copy(_q.invert()).multiply(_tw.setFromAxisAngle(UP, bodyYaw));
      }
      twist += (lower - twist) * Math.min(1, dt * 10);
      if (Math.abs(twist) > 0.005 && bones.pelvis && bones.spine_01) {
        hipsAsPlayed.copy(bones.pelvis.quaternion); spineAsPlayed.copy(bones.spine_01.quaternion); turned = true;
        // the hips (and the legs with them) turn about the upright; the spine turns back by as much
        bones.pelvis.parent.getWorldQuaternion(_q);
        bones.pelvis.quaternion.premultiply(_tw.setFromAxisAngle(_ax.copy(UP).applyQuaternion(_q.invert()), twist));
        bones.pelvis.getWorldQuaternion(_q);
        bones.spine_01.quaternion.premultiply(_tw.setFromAxisAngle(_ax.copy(UP).applyQuaternion(_q.invert()), -twist));
      }
      // seated, it looks about (state.head: {yaw, pitch} from the way the body faces): the head most, the neck and
      // the upper back a little, the trunk stays as it sits
      const hd = state.head && act === 2 && cur !== 'sit_down' ? state.head : null;
      headYaw += ((hd ? Math.max(-HEAD_SIDE, Math.min(HEAD_SIDE, hd.yaw)) : 0) - headYaw) * Math.min(1, dt * 8);
      headPitch += ((hd ? Math.max(-0.6, Math.min(0.6, hd.pitch || 0)) : 0) - headPitch) * Math.min(1, dt * 8);
      if (Math.abs(headYaw) > 0.005 || Math.abs(headPitch) > 0.005) {
        let cum = bodyYaw;
        for (const h of HEAD) {
          h.played.copy(h.bone.quaternion); h.on = true;
          h.bone.parent.getWorldQuaternion(_q).invert();
          h.bone.quaternion.premultiply(_tw.setFromAxisAngle(_ax.copy(UP).applyQuaternion(_q), headYaw * h.k));
          cum += headYaw * h.k;
          // (nodding turns about the head's left, where it is turned to by now; a look down is a turn forward)
          h.bone.quaternion.premultiply(_tw.setFromAxisAngle(_ax.set(Math.cos(cum), 0, -Math.sin(cum)).applyQuaternion(_q), -headPitch * h.k * NOD));
        }
      }
      // what swings of itself on this person (kit.js hangs it there, or nothing): after all the bones are set
      body.userData.springs?.update(dt);
    },
  };
}
