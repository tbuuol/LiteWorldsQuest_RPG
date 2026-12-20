// The pirates' ship: what the house and the walking need of it, reckoned from the deck plan in the place's file
// ("ship": {at, len, beam, plan, crew}; the hull itself is drawn by ship.js). The house has the same in
// server/src/plan_ship.rs. Written into the place:
//   floors  the decks as rectangles (split round the hatches, narrowing to bow and stern), the stairs as ramps, the
//           pier and the gangway
//   docks   the pier, from the land to a little past the gangway
//   solids  with a height range each: the hull's sides at every deck along the walkable outline, the bulwarks and
//           rails of the open decks, the cabin's bulkhead with its door, the forecastle's bulkhead, the masts through
//           all decks, the rails round the hatches
//   foes    the crew, each at the height of its deck
// The plan is in the ship's own frame: x across, z along (bow +z), heights above the waterline.
import { pyr } from './plan_base.js';

const T = 0.3;                      // a wall's thickness
const RAIL = 1.1;                   // a bulwark's or rail's height
const ABOVE = { hold: 0.9, gun: 3.4 };   // the deck over an enclosed one
const DECKS = ['hold', 'gun', 'main', 'quarter', 'fore'];
const PIER_W = 2.4;

export function shipPlan(p, world) {
  const sh = p.ship, plan = sh.plan, G = world.G, SEA = world.sea, [CX, cz] = sh.at, r2 = v => pyr(v, 2);
  const W = (x, z) => [r2(CX + x), r2(cz + z)], Y = h => r2(SEA + h);       // the ship's frame to the world
  const floors = [], solids = [];
  const flat = (id, x0, z0, x1, z1, h) => { const [a, b] = W(x0, z0), [c, d] = W(x1, z1); floors.push({ id, rect: [a, b, c, d], y: Y(h) }); };
  const ramp = (id, x0, z0, x1, z1, h0, h1, along) => { const [a, b] = W(x0, z0), [c, d] = W(x1, z1); floors.push({ id, rect: [a, b, c, d], y: [Y(h0), Y(h1)], along }); };
  const wall = (x0, z0, x1, z1, lo, hi) => {
    const [a, b] = W(x0, z0), [c, d] = W(x1, z1);
    solids.push([r2((a + c) / 2), r2((b + d) / 2), r2(Math.abs(c - a) / 2), r2(Math.abs(d - b) / 2), 0, r2(hi - lo), [Y(lo), Y(hi)]]);
  };
  const CABIN = plan.cabin.z, DOOR = plan.cabin.door, GANG = plan.gangway, GANG_W = GANG.z[1] - GANG.z[0], px0 = GANG.x[1], px1 = px0 + PIER_W, PIER_UP = GANG.y[1];

  // ---- the decks: their floors (round the hatches) and their walls along the outline
  for (const name of DECKS) {
    const dk = plan.decks[name]; if (!dk) continue;
    const h = dk.y, segs = dk.outline, hatch = plan.hatches[name];
    let n = 0;
    for (const [z0, z1, hw] of segs) {
      const cuts = [z0, z1];
      if (hatch) for (const z of [hatch[1], hatch[3]]) if (z0 < z && z < z1) cuts.push(z);
      cuts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const a = cuts[i], b = cuts[i + 1]; n++;
        if (hatch && a >= hatch[1] && b <= hatch[3]) { flat(`ship_${name}_${n}w`, -hw, a, hatch[0], b, h); flat(`ship_${name}_${n}e`, hatch[2], a, hw, b, h); }   // beside the hatch: a strip on either side
        else flat(`ship_${name}_${n}`, -hw, a, hw, b, h);
      }
    }
    // the walls: what one cannot walk through at this deck's height
    const top = (z0, z1) => (name in ABOVE ? ABOVE[name] : (name === 'main' && z1 <= CABIN[1] ? 6.0 : h + RAIL));
    segs.forEach(([z0, z1, hw], i) => {
      for (const side of [-1, 1]) {
        let parts = [[z0, z1, top(z0, z1)]];
        if (name === 'main' && z1 > CABIN[1]) {              // the open main deck: the bulwark, higher beside the stairs, open at the gangway
          parts = z0 < CABIN[1] ? [[CABIN[1], -8.2, 7.1], [-8.2, -GANG_W / 2 - 0.1, h + RAIL]] : [];
          if (z0 < CABIN[1]) parts.unshift([z0, CABIN[1], 6.0]);
          if (side < 0) parts.push([-GANG_W / 2 - 0.1, 11.0, h + RAIL], [11.0, z1, 6.3]);
          else parts.push([GANG_W / 2 + 0.1, z1, h + RAIL]);
        }
        for (const [a, b, hi] of parts) wall(side * hw, a, side * (hw + T), b, h, hi);
      }
      if (i + 1 < segs.length) {                                  // where the outline steps in or out
        const [nz0, nz1, nhw] = segs[i + 1];
        if (nhw !== hw) {
          const lo = Math.min(hw, nhw), hi = Math.max(hw, nhw), zz = nhw < hw ? z1 : z1 - T;   // the step's wall stands on the narrower stretch's side
          for (const side of [-1, 1]) { const xs = [side * lo, side * (hi + T)].sort((a, b) => a - b); wall(xs[0], zz, xs[1], zz + T, h, name !== 'main' ? Math.max(top(z0, z1), top(nz0, nz1)) : 6.0); }
        }
      }
    });
    const [z0, , hw0] = segs[0], [, z1, hw1] = segs[segs.length - 1];
    if (name === 'fore') wall(-3.2, z0, hw0, z0 + 0.1, h, h + RAIL);             // its after edge: a rail, open where the stair comes up
    else if (name === 'quarter') { wall(-hw0 - T, z0 - T, hw0 + T, z0, h, h + RAIL); wall(-3.2, z1 - 0.2, 3.2, z1 - 0.1, h, h + RAIL); }   // its stern rail; a rail between the two stairs
    else if (name === 'main') {                                                  // the stern (the cabin's windows) and the forecastle's bulkhead
      wall(-hw0 - T, z0 - T, hw0 + T, z0, h, 6.0);
      wall(-3.2, z1, hw1 + T, z1 + T, h, 5.2);                                   // the bulkhead under the back's edge
      wall(-hw1 - T, z1, -3.2, z1 + T, h, 4.6);                                  // under the stair's head: lower, so that who comes up it passes over
    } else { wall(-hw0 - T, z0 - T, hw0 + T, z0, h, top(z0, z0)); wall(-hw1 - T, z1, hw1 + T, z1 + T, h, top(z1, z1)); }
  }
  // ---- the stairs
  for (const [sid, x0, z0, x1, z1, h0, h1] of plan.stairs) ramp(`ship_stair_${sid}`, x0, z0, x1, z1, h0, h1, 'z');
  // ---- the cabin's bulkhead with its door
  const chw = 4.6;
  wall(-chw, CABIN[1] - T, -DOOR / 2, CABIN[1], 3.4, 5.9); wall(DOOR / 2, CABIN[1] - T, chw, CABIN[1], 3.4, 5.9);
  // ---- the rails round the hatches (open where the stair's head is)
  for (const name of ['main', 'gun']) {
    const ht = plan.hatches[name]; if (!ht) continue;
    const [x0, z0, x1, z1] = ht, h = plan.decks[name].y, head = z1;      // both stairs' heads are at the hatch's high z
    wall(x1, z0, x1 + 0.1, z1, h, h + RAIL); wall(x0 - 0.1, z0, x0, z1, h, h + RAIL);
    wall(x0 - 0.1, z0 - 0.1, x1 + 0.1, z0, h, h + RAIL);                 // the low end
    wall(0.1, head, x1 + 0.1, head + 0.1, h, h + RAIL);                  // the head's end, beside the stair
  }
  // ---- the masts, through all decks
  for (const [z, r] of plan.masts) wall(-r, z - r, r, z + r, -2.0, 32.0);

  // ---- the pier (from the land to a little past the gangway) and the gangway
  const pierY = SEA + PIER_UP;
  let z = cz;
  while (Math.min(G(CX + px0, z), G(CX + (px0 + px1) / 2, z), G(CX + px1, z)) < pierY - 0.3 && z >= cz - 150) z -= 0.25;
  const foot = z - 1.0;
  const pier = { id: 'ps_pier', rect: [r2(CX + px0), r2(foot), r2(CX + px1), r2(cz + 3.0)], y: r2(pierY) };
  floors.push({ ...pier });
  ramp('ship_gangway', GANG.x[0], -GANG_W / 2, px0, GANG_W / 2, GANG.y[0], PIER_UP, 'x');
  // ---- the crew
  const foes = [];
  for (const c of sh.crew || []) {
    const dk = plan.decks[c.deck]; if (!dk) continue;
    const [wx, wz] = W(c.at[0], c.at[1]);
    foes.push({ id: c.id, kind: c.kind, at: [wx, wz], y: Y(dk.y), deck: true, leash: 25, back: c.kind === 'pirate_captain' ? 1800 : 600 });
  }
  delete sh.crew;
  sh.sea = SEA;
  p.docks = [pier];
  p.floors = (p.floors || []).concat(floors);
  p.foes = (p.foes || []).concat(foes);
  p.solids = (p.solids || []).concat(solids);
  p.level = r2(SEA);
  return p;
}
