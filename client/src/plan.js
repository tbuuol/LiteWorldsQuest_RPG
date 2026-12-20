// What a place needs beyond what its author writes down, reckoned here when the place is built (the user
// 2026-12-18: nothing is baked any more, everything comes from code). The house reckons the same for itself
// (server/src/plan.rs: both must agree to the centimetre; tools/plancheck.sh holds them against each other), and
// more: everyone's day, which only the house needs.
//
// A place file says where its houses, its well, its smithy and its props stand; from that completePlace() makes
//   huts[i].layout   the furnishing of each house ([kind, x, z, turn_deg] in the house's own frame: x across, z from
//                    the door (-z) to the back wall (+z))
//   solids, doors, switches, spawn, benches, and (where the place has a "life") seats, stores, clips
// and writes them into the place's object; what an author writes of these lists himself stays, what is reckoned comes
// after it. Beyond a village's parts a place may have (the sites of the wild; everything from the ground's heights):
//   fire_benches [deg, ...]   a bench by the fire at that bearing from it (0 = +z, 90 = +x), three seats each
//   shelters     [{pos, rot | to}]   an open shelter (four posts, a roof of thatch, a back wall of bark, a plank bed)
//   blocks       [{box: [cx, cz, hx, hz, deg], up: [lo, hi] | y: [lo, hi], mat}]   boxes the client simply draws
//   docks        [{id, rect, y}]   a pier: planks on piles, a floor to walk on
//   people       who lives there (the house makes their day: bed, work, the meal by the fire, the evening on a bench)
//   ship, cave, plan: "genesis"   the pirates' ship, the spider cave, the town: plan_ship.js, plan_cave.js, plan_town.js
// For these completePlace() needs the world: {G(x, z): the ground's height as the house reads it, sea}.
//
// A spot of a "life" or a prop may stand in the frame of a house, the smithy ("forge"), the well or the fire:
// {"of": "<hut id>" | "forge" | "well" | "fire", "at": [x, z]}: move the house and what belongs to it moves along.
// (No three.js here: numbers only.)

const WALL = 0.32, WALL_H = 2.7, DOOR = 1.3;
const SEAT_GAP = 0.70;       // from a table's edge (a hearth's front) to the middle of the bench or stool before it
const BENCH_HALF = 0.11;     // half the depth of a bench's solid
const DUMMY_R = 0.35, DUMMY_H = 1.7;
const ANVIL = [0.6, -0.9];   // the anvil's middle in the smithy's frame (places.js: smithy)
// what the clips say: how long sitting down and getting up take, how far before a seat one stands, where the hands
// let go of a bucket (to the figure's left, ahead) or of logs
const SIT_S = 1.6, STAND_S = 1.3, SIT_AHEAD = 0.16, W_LIES = 0.56;
const OFF = { bucket: [-0.31, 0.17], wood: [0.0, W_LIES] };
const SEAT_LIFT = -0.025, SEAT_EACH = 0.6, HIPS = 0.33;

import { rot, rn, pyr, mod, dist, pt, boxed, roundSolid, corners } from './plan_base.js';
import { shipPlan } from './plan_ship.js';
import { cavePlan } from './plan_cave.js';
import { townPlan } from './plan_town.js';
export { rot, rn };

// ---- the sites of the wild
const FIRE_BENCH = 3.1;      // a bench by the fire: its middle this far from the fire's
const SEAT_IN = 0.28;        // a seat on it: this far from the plank's middle towards the fire
const SINK = 0.06;           // a block that stands on the ground starts this far under its lowest corner
// the pieces drawn for any place beyond a village's: what each takes on the ground (half x, half z: a thing's own -z is
// its front) and its solid (half x, half z, height; none: the prop's "h")
const MORE = { tent: [1.6, 1.8, 1.5, 1.7, 2.0], banner: [0.15, 0.15, 0.1, 0.1, 3.2], signpost: [0.12, 0.12, 0.1, 0.1, 2.3], standing_stone: [0.45, 0.3, 0.45, 0.3, null],
  wagon: [1.0, 2.1, 0.95, 2.0, 2.2], tower: [2.0, 2.0, 2.0, 2.0, 9.0], boat: [0.8, 2.3, 0.8, 2.3, 0.6], net_rack: [1.2, 0.2, 1.2, 0.12, 1.7],
  crab_pot: [0.35, 0.35, 0.33, 0.33, 0.45], windmill: [3.0, 3.0, 3.0, 3.0, 11.0] };
const TENT_SIDE = 1.25, TENT_DOOR = 1.4;   // a tent is hollow: its sides' solids stand this far from its ridge line; its opening at -z is this wide
const MINE = [1.7, 1.5];                   // a mine's mouth: 3.4 wide, 3 deep, open at its front (-z)
// where a prop's room on the ground has its middle, in the prop's own frame (all others: at the prop)
const PROP_MID = { lamppost: [0.2, 0], cart: [0.95, 0] };
const PROP_KNOWN = new Set(['barrel', 'crate', 'bench', 'stump', 'haystack', 'logpile', 'lamppost', 'cart', 'stall', 'runestone', 'mine_mouth', ...Object.keys(MORE)]);

/** the point d from c at the bearing deg (0 = +z, 90 = +x) */
function bearing(c, deg, d) { const a = deg * (Math.PI / 180); return [pyr(c[0] + Math.sin(a) * d, 2), pyr(c[1] + Math.cos(a) * d, 2)]; }
/** an open shelter as blocks: [box, up lo, up hi, mat, stands on the ground] */
function shelterBlocks(pos, deg) {
  const W = 1.5, D = 1.2, H = 2.1, out = [];          // half width, half depth, the posts' height
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push([sx * (W - 0.1), sz * (D - 0.1), 0.09, 0.09, 0, H, 'timber', true]);
  out.push([0, 0, W + 0.25, D + 0.25, H, H + 0.2, 'thatch', false]);            // the roof
  out.push([0, D - 0.1, W - 0.22, 0.05, 0, 1.7, 'bark', true]);                 // the back wall, between the back posts
  out.push([-0.45, D - 0.72, 0.95, 0.42, 0, 0.32, 'planks', true]);             // a plank bed along it
  return out.map(([lx, lz, hx, hz, lo, hi, mat, ground]) => [boxed(pos, deg, lx, lz, hx, hz, 0).slice(0, 5), lo, hi, mat, ground]);
}
/** the solids of the props a village does not have */
function moreSolids(props) {
  const S = [];
  for (const q of props) {
    const at = pt(q.pos), k = q.kind, r = q.rot || 0; if (!at) continue;
    if (k === 'tent') {            // hollow: its two cloth sides, its back, and the front beside the opening
      for (const [lx, lz, hx, hz] of [[-TENT_SIDE, 0, 0.35, 1.7], [TENT_SIDE, 0, 0.35, 1.7], [0, 1.66, 1.6, 0.06],
        [-(TENT_DOOR / 2 + 1.6) / 2, -1.66, (1.6 - TENT_DOOR / 2) / 2, 0.06], [(TENT_DOOR / 2 + 1.6) / 2, -1.66, (1.6 - TENT_DOOR / 2) / 2, 0.06]]) S.push(boxed(at, r, lx, lz, hx, hz, 2.0));
    } else if (k === 'boat') { /* in the water: nobody walks there */ }
    else if (k === 'windmill') S.push(...roundSolid(at, MORE[k][2], MORE[k][4]));
    else if (MORE[k]) { const [, , hx, hz, h] = MORE[k]; S.push(boxed(at, r, 0, 0, hx, hz, h !== null ? h : (typeof q.h === 'number' ? q.h : 2.5))); }
    else if (k === 'mine_mouth') {   // its two cheeks and its back; between them one stands in its mouth
      for (const [lx, lz, hx, hz] of [[-MINE[0] + 0.2, 0, 0.2, MINE[1]], [MINE[0] - 0.2, 0, 0.2, MINE[1]], [0, MINE[1] - 0.25, MINE[0], 0.25]]) S.push(boxed(at, r, lx, lz, hx, hz, 2.8));
    }
  }
  return S;
}

// furniture: footprint half sizes (x, z) before its own turn, and whether one bumps into it
const FURN = {
  bed: [1.0, 0.5, true], table: [0.75, 0.42, true], longtable: [1.6, 0.5, true], bench: [0.9, 0.18, false], longbench: [1.6, 0.18, false],
  stool: [0.2, 0.2, false], shelf: [0.6, 0.2, true], chest: [0.45, 0.28, true], barrel: [0.34, 0.34, true], crate: [0.4, 0.4, true],
  sacks: [0.4, 0.3, false], rug: [1.0, 0.7, false], hearth: [0.75, 0.5, true], firepit: [1.6, 0.65, true], throne: [0.45, 0.4, true],
  post: [0.16, 0.16, true], rack: [0.6, 0.15, true], cupboard: [0.5, 0.25, true], counter: [1.0, 0.3, true], pot: [0.2, 0.2, false],
  chandelier: [0.1, 0.1, false], candlestand: [0.2, 0.2, false], shields: [0.6, 0.05, false], herbs: [0.6, 0.1, false], firewood: [0.5, 0.25, true],
};
// a prop nobody walks through: its box's half sizes
const PROP_SOLID = { barrel: [0.35, 0.35], crate: [0.45, 0.45], cart: [1.0, 0.7], haystack: [1.0, 1.0], logpile: [1.4, 0.6], stall: [1.3, 0.7], runestone: [0.45, 0.3] };

/** the furnishing of one house in its own frame (door at -z), from its style and its "inside" list */
export function furnish(h) {
  const [w, d] = h.size, hw = w / 2, hd = d / 2, m = 0.36;          // m: off the inside of the walls
  const L = [], add = (k, x, z, r = 0) => L.push([k, rn(x, 2), rn(z, 2), r]);
  if (h.style === 'hall') {
    // the elder's hall: a long fire pit in the middle, tables and benches either side of it, the elder's seat at the
    // back with a rug before it, beds in the back corners, posts carrying the roof beams, shelves, chests, a rack of
    // weapons and shields on the walls, a ring of candles over the fire
    add('firepit', 0, 0.5); add('chandelier', 0, 0.5);
    for (const s of [-1, 1]) {
      // (a bench stands SEAT_GAP off its table's edge: who sits down or gets up stands between the two)
      add('longtable', s * 4.4, -1.2); add('longbench', s * 4.4, -1.71 - SEAT_GAP); add('longbench', s * 4.4, -0.69 + SEAT_GAP);
      add('post', s * 2.6, -2.2); add('post', s * 2.6, 2.4);
      add('bed', s * (hw - m - 1.0), hd - m - 0.55);
      add('chest', s * (hw - m - 1.0), hd - m - 1.45, 180);
      add('shelf', s * (hw - m - 0.2), 0.9, -s * 90);
      add('barrel', s * (hw - m - 0.4), -hd + m + 0.45); add('barrel', s * (hw - m - 1.15), -hd + m + 0.4);
      add('shields', s * (hw - 0.3), -0.85, -s * 90);               // between the two windows
    }
    add('throne', 0, hd - m - 0.5, 180); add('rug', 0, hd - m - 1.9);
    add('rack', -2.0, hd - m - 0.15, 180); add('herbs', 2.0, hd - 0.4, 180);
    add('rug', 0, -hd + m + 1.2);
    return L;
  }
  // the smaller houses, each laid out on its own (inside the walls 0.3 m thick, the doorway free, nothing tall before
  // a window in the side walls; the house holds every layout to that when it starts). A hearth stands against the back
  // wall with its chimney through the roof; furniture faces +z in its own frame, so what stands at the back is turned 180.
  const iw = hw - 0.3, idp = hd - 0.3, ins = new Set(h.inside || []);   // the inside: x within +-iw, z within +-idp
  const hearth = () => add('hearth', hw - 1.2, hd - 0.82, 180);
  if (h.id === 'kitchen') {
    hearth(); add('pot', hw - 1.2, hd - 1.10);                       // at the hearth's front, where the cook reaches it
    add('firewood', hw - 2.48, idp - 0.45, 90);
    add('table', 0, 0); add('stool', -0.76 - SEAT_GAP, -0.3); add('stool', -0.76 - SEAT_GAP, 0.3); add('stool', 0.45, 0.43 + SEAT_GAP);
    add('counter', iw - 0.33, -0.6, -90); add('barrel', iw - 0.37, -idp + 0.37);
    add('shelf', -iw + 0.2, -idp + 0.62, 90); add('sacks', 1.7, -idp + 0.36);
    // the cook's bed along the back wall, the boy's along the side wall
    add('bed', -iw + 1.04, idp - 0.53); add('bed', -iw + 0.53, -0.15, 90);
    add('herbs', 0, hd - 0.4, 180);
  } else if (h.id === 'woodcutter') {
    add('bed', -iw + 1.04, idp - 0.53); add('candlestand', 0.31, idp - 0.3);
    add('rack', iw - 0.13, idp - 0.62, -90); add('barrel', iw - 0.37, -idp + 0.42);
    add('chest', -iw + 0.3, -0.1, 90);
  } else if (h.id === 'guest') {
    add('bed', -iw + 1.04, idp - 0.53); hearth(); add('firewood', iw - 0.37, 0.46, 90);
    add('chest', -iw + 1.04, idp - 1.4, 180); add('stool', hw - 1.5, hd - 0.82 - 0.5 - SEAT_GAP); add('rug', -0.3, 0.2);   // the stool before the hearth
  } else if (h.id === 'guard') {
    // the guardhouse: two beds for the two who rest, their weapons on the wall
    add('bed', -iw + 1.04, idp - 0.53); add('bed', iw - 1.04, idp - 0.53);
    add('rack', -iw + 0.13, -1.3, 90); add('chest', iw - 0.31, -0.5, 90); add('barrel', iw - 0.37, -idp + 0.42);
  } else if (h.id === 'store') {
    add('shelf', -1.3, idp - 0.2, 180); add('shelf', 0.0, idp - 0.2, 180);
    add('crate', iw - 0.42, idp - 0.42); add('crate', -iw + 0.52, -idp + 0.62, 15);
    add('sacks', iw - 0.52, -0.3); add('barrel', iw - 0.37, -idp + 0.42); add('counter', 0, -0.2);
  } else {   // any other house: a bed, a table, a barrel, from its "inside" list
    if (ins.has('bed')) add('bed', -iw + 1.04, idp - 0.53);
    if (h.chimney) hearth();
    if (ins.has('table')) add('table', ins.has('bed') ? 0.6 : 0, -0.2);
    if (ins.has('barrel')) add('barrel', iw - 0.37, -idp + 0.42);
    if (ins.has('rug')) add('rug', 0, 0.2);
  }
  return L;
}

// the frames a spot may stand in: the houses, the smithy, the well, the fire
function frames(p) {
  const F = new Map();
  for (const h of p.huts || []) if (h.id && pt(h.pos)) F.set(h.id, [pt(h.pos), h.rot || 0]);
  if (p.forge && pt(p.forge.pos)) F.set('forge', [pt(p.forge.pos), p.forge.rot || 0]);
  if (p.well && pt(p.well.pos)) F.set('well', [pt(p.well.pos), typeof p.well.rot === 'number' ? p.well.rot : 30]);
  if (p.fire && pt(p.fire.pos)) F.set('fire', [pt(p.fire.pos), 0]);
  const of = v => (v && typeof v.of === 'string' && F.get(v.of)) || null;
  return {
    of,
    /** a point written in v's frame ("of"; none: the place's own), in the place's */
    point(v, l) { const f = of(v); if (!f) return l; const [x, z] = rot(l[0], l[1], f[1]); return [rn(f[0][0] + x, 2), rn(f[0][1] + z, 2)]; },
    /** a yaw written in degrees in v's frame, as radians in the place's (-pi .. pi] */
    yaw(v, deg) { const f = of(v); let d = mod(deg + (f ? f[1] : 0), 360); if (d > 180) d -= 360; return d * (Math.PI / 180); },
  };
}
// somebody's place: where, looking where
function spot(fr, v) {
  const l = v && pt(v.at); if (!l) return null;
  const at = fr.point(v, l), yaw = fr.yaw(v, typeof v.yaw === 'number' ? v.yaw : 0), f = pt(v.face);
  return { at, yaw, face: f ? fr.point(v, f) : [rn(at[0] + 3 * Math.sin(yaw), 2), rn(at[1] + 3 * Math.cos(yaw), 2)], lift: typeof v.lift === 'number' ? v.lift : null };
}
const yawOf = (at, face) => Math.atan2(face[0] - at[0], face[1] - at[1]);
/** where the thing is when one who stands at `at` and looks to `face` lets go of it */
function setDown(off, at, face) { const y = yawOf(at, face), fx = Math.sin(y), fz = Math.cos(y); return [rn(at[0] + fx * off[1] + fz * off[0], 2), rn(at[1] + fz * off[1] - fx * off[0], 2)]; }
/** where one stands, looking along yaw, whose hands then are at the thing */
function standFor(off, thing, yaw) { const fx = Math.sin(yaw), fz = Math.cos(yaw); return [rn(thing[0] - fx * off[1] - fz * off[0], 2), rn(thing[1] - fz * off[1] + fx * off[0], 2)]; }

/**
 * Writes into the place p what its author leaves to code (see the head of this file); gives p. world: {G, sea}, the
 * ground's heights (a village on level ground needs none).
 */
export function completePlace(p, world) {
  if (!p || typeof p !== 'object' || 'baked_by' in p) return p;
  const G = world && typeof world.G === 'function' ? world.G : null;
  if (p.ship && G) shipPlan(p, world);
  if (p.cave && G) cavePlan(p, world);
  const town = p.plan === 'genesis' ? townPlan(p) : null;      // what the town has beside its houses and props: {flat, ranged, mids}
  const fr = frames(p);
  // -- a bench by the fire at each bearing
  const hearth = p.fire && pt(p.fire.pos), fireBenches = [];
  if (hearth) for (const deg of p.fire_benches || []) { const at = bearing(hearth, deg, FIRE_BENCH); (p.props = p.props || []).push({ kind: 'bench', pos: at, rot: pyr(mod(deg, 180), 1) }); fireBenches.push([at, deg]); }
  delete p.fire_benches;
  // -- shelters and blocks: their heights from the ground, and what of them stands on it
  const blocks = [], grounds = [];        // grounds: the middle of everything that takes room on the ground
  const addBlock = (b5, up, mat, ground, base) => {
    const mid = G(b5[0], b5[1]); let lo, hi;
    if (ground) { let m = mid; for (const c of corners([b5[0], b5[1]], b5[2], b5[3], b5[4])) m = Math.min(m, G(c[0], c[1])); lo = m - SINK; hi = mid + up[1]; grounds.push([b5[0], b5[1]]); }
    else { lo = base + up[0]; hi = base + up[1]; }
    blocks.push({ box: b5.map(v => pyr(v, 3)), y: [pyr(lo, 3), pyr(hi, 3)], mat, ...(ground ? { solid: true } : {}) });
  };
  for (const s of p.shelters || []) {
    const at = pt(s.pos); if (!at || !G) continue;
    if (pt(s.to)) s.rot = pyr(Math.atan2(-(s.to[0] - at[0]), -(s.to[1] - at[1])) * (180 / Math.PI), 1);   // its open front (-z) looks there
    const base = G(at[0], at[1]); let roof = null;
    for (const [b5, lo, hi, mat, ground] of shelterBlocks(at, s.rot || 0)) { addBlock(b5, [lo, hi], mat, ground, base); if (!ground) roof = b5; }
    if (roof) grounds.push([roof[0], roof[1]]);
  }
  delete p.shelters;
  for (const b of p.blocks || []) {
    if (Array.isArray(b.up) && G) addBlock(b.box, b.up, b.mat, true, 0);
    else { blocks.push(b); grounds.push([b.box[0], b.box[1]]); }
  }
  if (blocks.length) p.blocks = blocks; else delete p.blocks;
  // -- props that belong to a house stand in its frame
  for (const q of p.props || []) {
    const f = fr.of(q), l = pt(q.pos); if (!f || !l) continue;
    q.pos = fr.point(q, l); q.rot = mod((q.rot || 0) + f[1], 360); delete q.of;
  }
  // -- the houses: walls with the door's gap, furniture, porch posts, door, candles, where one wakes
  const S = [], doors = [], switches = []; let spawn = null;
  const huts = (p.huts || []).filter(h => pt(h.pos) && pt(h.size));
  for (const h of huts) {
    const x = pt(h.pos), [w, d] = h.size, r = h.rot || 0, hw = w / 2, hd = d / 2, t = WALL / 2;
    const wh = typeof h.wallH === 'number' ? h.wallH : WALL_H, dw = typeof h.doorW === 'number' ? h.doorW : DOOR;
    S.push(boxed(x, r, 0, hd - t, hw, t, wh));                       // back wall (+z local)
    S.push(boxed(x, r, -hw + t, 0, t, hd, wh));                      // left
    S.push(boxed(x, r, hw - t, 0, t, hd, wh));                       // right
    const side = (hw - dw / 2) / 2;                                  // front (-z local) with the door gap
    S.push(boxed(x, r, -hw + side, -hd + t, side, t, wh));
    S.push(boxed(x, r, hw - side, -hd + t, side, t, wh));
    h.layout = furnish(h);
    h.layout.forEach(([k, lx, lz], i) => {                           // candles one can light and put out
      if (k === 'table' || k === 'longtable' || k === 'candlestand' || k === 'chandelier') { const [dx, dz] = rot(lx, lz, r); switches.push({ id: `${h.id}_${k}_${i}`, at: [rn(x[0] + dx, 3), rn(x[1] + dz, 3)] }); }
    });
    for (const [k, lx, lz, fr_] of h.layout) {
      const [fx, fz, solid] = FURN[k] || [0.3, 0.3, false];
      if (solid) { const b = boxed(x, r, lx, lz, fx, fz, 1.0); b[4] = mod(r + fr_, 360); S.push(b); }
    }
    if (h.porch) {                                                   // the porch: posts at its front corners
      const [pw, pd] = Array.isArray(h.porch) ? h.porch : [Math.min(w - 1, 6), 1.9];
      for (const s of [-1, 1]) S.push(boxed(x, r, s * (pw / 2 - 0.15), -hd - pd + 0.15, 0.16, 0.16, 2.6));
    }
    if (h.door && typeof h.door === 'object') {
      const [dx, dz] = rot(0, -hd, r);
      doors.push({ id: h.door.id || '', label: typeof h.door.label === 'string' ? h.door.label : 'Door', at: [rn(x[0] + dx, 3), rn(x[1] + dz, 3)], solid: boxed(x, r, 0, -hd + 0.12, dw / 2, 0.1, wh) });
    }
    if (h.spawn) {                                                   // inside, two metres in from the door, facing in
      const [sx, sz] = rot(0, -hd + 2.2, r);
      spawn = [rn(x[0] + sx, 3), rn(x[1] + sz, 3), rn(mod((r + 180) * (Math.PI / 180), 2 * Math.PI), 4)];
    }
  }
  // -- the palisade: four sides, each broken by its gates
  const f = p.fence;
  if (f && Array.isArray(f.rect) && f.rect.length >= 4) {
    const [x0, z0, x1, z1] = f.rect, t = 0.25;
    const gates = Array.isArray(f.gates) && f.gates.length ? f.gates.filter(g => pt(g.at)) : [{ side: 's', at: pt(f.gate) || [0, 0] }];
    for (const [side, c, a0, a1, alongX] of [['n', z0, x0, x1, true], ['s', z1, x0, x1, true], ['w', x0, z0, z1, false], ['e', x1, z0, z1, false]]) {
      const cuts = gates.filter(g => g.side === side).map(g => [g.at[0], g.at[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      cuts.push([a1, a1]);
      let a = a0;
      for (const [g0, g1] of cuts) {
        if (g0 - a > 0.01) { const m = (a + g0) / 2, hh = (g0 - a) / 2; S.push(alongX ? [m, c, hh, t, 0, 3.2] : [c, m, t, hh, 0, 3.2]); }
        a = g1;
      }
    }
  }
  if (p.well && pt(p.well.pos)) S.push([p.well.pos[0], p.well.pos[1], 0.95, 0.95, 0, 1.0]);
  let anvil = null;
  if (p.forge && pt(p.forge.pos)) {
    // the smithy (places.js smithy): hearth and back wall, the anvil on its stump, the quench tub
    const at = pt(p.forge.pos), r = p.forge.rot || 0;
    S.push(boxed(at, r, 0, 0.75, 1.0, 0.6, 2.4));
    S.push(boxed(at, r, 0.6, -0.9, 0.3, 0.3, 0.9));
    S.push(boxed(at, r, -1.1, -0.6, 0.34, 0.34, 0.6));
    const [dx, dz] = rot(ANVIL[0], ANVIL[1], r); anvil = [rn(at[0] + dx, 3), rn(at[1] + dz, 3)];
  }
  for (const q of p.props || []) {
    const at = pt(q.pos), r = q.rot || 0; if (!at) continue;
    if (PROP_SOLID[q.kind]) S.push(boxed(at, r, 0, 0, PROP_SOLID[q.kind][0], PROP_SOLID[q.kind][1], 1.2));
    // a bench: its plank's length; of its depth (0.38) only the middle, so that one who gets up off it stands free of it
    else if (q.kind === 'bench') S.push(boxed(at, r, 0, 0, 0.95, BENCH_HALF, 0.51));
    else if (q.kind === 'stump') S.push(...roundSolid(at, 0.3, 0.58));       // its trunk (the roots' flare at the ground is wider)
  }
  if (p.fire && pt(p.fire.pos)) S.push(...roundSolid(pt(p.fire.pos), 0.9, 0.3));   // the ring of stones (places.js: campfire())
  for (const t of (p.shire && p.shire.towers) || []) {                     // a gate tower (shire.js): its stone foot
    const at = pt(t.at); if (!at) continue;
    const hw = (typeof t.size === 'number' ? t.size : 2.6) / 2 + 0.05; S.push([at[0], at[1], hw, hw, 0, 6.0]);
  }
  for (const d of p.dummies || []) if (pt(d.at)) S.push(...roundSolid(pt(d.at), DUMMY_R, DUMMY_H));   // a practice dummy: one walks round it, not through
  S.push(...moreSolids(p.props || []));
  if (town) S.push(...town.flat);
  // what stands at heights of its own: [.., height, [from, to]]
  const ranged = town ? town.ranged.slice() : [];
  for (const b of blocks) if (b.solid) { delete b.solid; const [cx, cz, hx, hz, deg] = b.box; ranged.push([cx, cz, hx, hz, deg, pyr(b.y[1] - b.y[0], 3), b.y]); }
  S.push(...ranged);
  // -- a pier is a floor to walk on
  for (const d of p.docks || []) { p.floors = p.floors || []; if (!p.floors.some(f => f.id === d.id)) p.floors.push({ id: d.id, rect: d.rect, y: d.y }); }
  // -- the place's level: the ground at the palisade's middle, at the fire, or at the middle of all that stands there
  if (G && p.level === undefined) {
    let c = null; const fe = p.fence;
    if (fe && Array.isArray(fe.rect) && fe.rect.length >= 4) c = [(fe.rect[0] + fe.rect[2]) / 2, (fe.rect[1] + fe.rect[3]) / 2];
    else if (hearth) c = hearth;
    else {
      for (const h of huts) grounds.push(pt(h.pos));
      for (const q of p.props || []) { const at = pt(q.pos); if (!at || !PROP_KNOWN.has(q.kind)) continue; const m = PROP_MID[q.kind] || [0, 0], [dx, dz] = rot(m[0], m[1], q.rot || 0); grounds.push([at[0] + dx, at[1] + dz]); }
      if (town) grounds.push(...town.mids);
      if (p.well && pt(p.well.pos)) grounds.push(pt(p.well.pos));
      if (grounds.length) { let sx = 0, sz = 0; for (const m of grounds) { sx += m[0]; sz += m[1]; } c = [sx / grounds.length, sz / grounds.length]; }
    }
    if (c) p.level = pyr(G(c[0], c[1]), 2);
  }
  // (what the author wrote of these himself stays, what is reckoned comes after it)
  const more = (key, list) => { p[key] = (Array.isArray(p[key]) ? p[key] : []).concat(list); };
  more('solids', S); more('doors', doors); more('switches', switches);
  if (spawn) p.spawn = spawn;
  if (anvil) more('benches', [{ id: 'forge1', kind: 'forge', at: anvil }]);   // the smith's forge is his anvil, which stands there already
  // -- the seats on the benches by the fire, three to a bench, looking to the fire
  if (fireBenches.length) {
    const seats = [];
    fireBenches.forEach(([at, deg], i) => {
      const a = deg * (Math.PI / 180), fx = -Math.sin(a), fz = -Math.cos(a);          // towards the fire
      for (const [tag, off] of [['a', -0.6], ['b', 0.0], ['c', 0.6]]) seats.push({ id: `${p.id}_bench${i + 1}${tag}`, at: [pyr(at[0] + fx * SEAT_IN + fz * off, 2), pyr(at[1] + fz * SEAT_IN - fx * off, 2)], yaw: pyr(Math.atan2(fx, fz), 4), lift: SEAT_LIFT, open: true });
    });
    more('seats', seats);
    p.clips = { sit_down: SIT_S, stand_up: STAND_S, sit_ahead: SIT_AHEAD };
  }
  // -- who lives there (their day is the house's to make; until it says so they stand at their work)
  if (Array.isArray(p.people)) {
    more('npcs', p.people.map(v => { const o = { ...v }; for (const k of ['bed', 'hours', 'noon', 'sit', 'do']) delete o[k]; return o; }));
    delete p.people;
  }

  const life = p.life && typeof p.life === 'object' ? p.life : null;
  if (!life) return p;
  // -- the seats. Every place on the benches round the fire, three to a bench (0.6 m each), the villagers' own in the
  // middle; the elder's seat in his hall is his alone. A seat's place is the sitting figure's (its hips are 0.33 m
  // behind it), its yaw the way the sitter looks.
  const fire = (p.fire && pt(p.fire.pos)) || [0, 0], seats = [];
  const mids = ['bram', 'tobin', 'odo', 'mara', 'pip'].map(w => pt((life.seats || {})[w])).filter(Boolean).map(l => [fire[0] + l[0], fire[1] + l[1]]);
  let n = 0;
  for (const b of p.props || []) {
    if (b.kind !== 'bench') continue;
    n++;
    const at = pt(b.pos); if (!at || !mids.length) continue;
    let mid = mids[0]; for (const m of mids) if (dist(m, at) < dist(mid, at)) mid = m;
    // the sitter looks square off the bench, to the fire's side of it (the plank lies along its own x)
    const t = (b.rot || 0) * (Math.PI / 180); let nx = Math.sin(t), nz = Math.cos(t);
    if (nx * (fire[0] - at[0]) + nz * (fire[1] - at[1]) < 0) { nx = -nx; nz = -nz; }
    const yaw = Math.atan2(nx, nz), ax = Math.cos(yaw), az = -Math.sin(yaw);   // along the bench: to the sitter's left
    for (const [k, c] of [[-1, 'a'], [0, 'b'], [1, 'c']]) seats.push({ id: `bench${n}${c}`, at: k === 0 ? mid : [rn(mid[0] + ax * k * SEAT_EACH, 2), rn(mid[1] + az * k * SEAT_EACH, 2)], yaw: rn(yaw, 4), lift: SEAT_LIFT, open: true });
  }
  const work = life.work || {}, bram = spot(fr, work.bram), odo = spot(fr, work.odo);
  if (bram) seats.push({ id: 'throne', at: bram.at, yaw: rn(yawOf(bram.at, bram.face), 4), lift: bram.lift || 0, open: false });
  // In the houses: every stool and five places on each long bench, facing the table or hearth it stands by. The
  // sitter's hips are on the seat, its own place HIPS before it (as on the benches by the fire).
  for (const h of huts) {
    const marks = h.layout.filter(l => l[0] === 'table' || l[0] === 'longtable' || l[0] === 'hearth'), r = h.rot || 0;
    let m = 0;
    for (const [k, x, z] of h.layout) {
      if ((k !== 'stool' && k !== 'longbench') || !marks.length) continue;
      m++;
      let mk = marks[0]; for (const q of marks) if (Math.hypot(q[1] - x, q[2] - z) < Math.hypot(mk[1] - x, mk[2] - z)) mk = q;
      let dx = mk[1] - x, dz = mk[2] - z;
      const sg = v => (v < 0 || Object.is(v, -0) ? -1 : 1);
      [dx, dz] = Math.abs(dx) > Math.abs(dz) ? [sg(dx), 0] : [0, sg(dz)];
      const [wx, wz] = rot(dx, dz, r), yaw = Math.atan2(wx, wz), long = k === 'longbench';
      for (const j of long ? [-2, -1, 0, 1, 2] : [0]) {
        const [px, pz] = rot(x + j * SEAT_EACH + dx * HIPS, z + dz * HIPS, r);
        seats.push({ id: `${h.id}_${long ? 'bench' : 'stool'}${m}${long ? 'abcde'[j + 2] : ''}`, at: [rn(h.pos[0] + px, 2), rn(h.pos[1] + pz, 2)], yaw: rn(yaw, 4), lift: rn(0.12 + SEAT_LIFT, 3), open: true });
      }
    }
  }
  more('seats', seats);
  p.clips = { sit_down: SIT_S, stand_up: STAND_S, sit_ahead: SIT_AHEAD };
  // -- the stores: the bucket's places (at home, at the well, at the smith's) and the piles of logs
  const stores = [], bucket = spot(fr, life.bucket), well = spot(fr, life.well), bySmithy = spot(fr, life.by_smithy), piles = life.piles || {};
  const store = (id, kind, at, yaw, start, max, grow = [], burn = []) => stores.push({ id, kind, at, yaw: rn(yaw, 4), start, max, grow, burn });
  if (bucket) {
    const by = standFor(OFF.bucket, bucket.at, bucket.yaw), face = [rn(by[0] + 3 * Math.sin(bucket.yaw), 2), rn(by[1] + 3 * Math.cos(bucket.yaw), 2)];
    store('barrel', 'bucket', bucket.at, yawOf(by, face), 1, 1);
  }
  if (well) store('well', 'bucket', setDown(OFF.bucket, well.at, well.face), yawOf(well.at, well.face), 0, 1);
  if (bySmithy && odo) store('odo', 'bucket', setDown(OFF.bucket, bySmithy.at, odo.at), yawOf(bySmithy.at, odo.at), 0, 1);
  const pile = (id, start, max, grow, burn) => { const s = spot(fr, piles[id]); if (s) store(id, 'wood', s.at, id === 'fire' ? Math.atan2(fire[0] - s.at[0], fire[1] - s.at[1]) : s.yaw, start, max, grow, burn); };
  pile('block', 2, 3, [9, 14, 17], []); pile('kitchen', 2, 3, [], [12]); pile('smithy', 2, 3, [], [11]); pile('fire', 2, 4, [], [21]);
  more('stores', stores);
  // (where the villagers stand before the house says so: at their work)
  for (const v of p.npcs || []) { const s = spot(fr, work[v.id]); if (s) { v.pos = s.at; v.lookAt = s.face; } else if (!pt(v.pos)) v.pos = [fire[0], fire[1]]; }
  const gate = spot(fr, life.priest) || { at: [fire[0], fire[1]], face: [fire[0], fire[1] + 1] };
  for (const g of p.guards || []) if (!pt(g.pos)) { g.pos = gate.at; g.face = gate.face; }
  if (p.priest && !pt(p.priest.pos)) { p.priest.pos = gate.at; p.priest.face = gate.face; }
  return p;
}
