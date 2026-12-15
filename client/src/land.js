// What of the land stands in one's way, and what one may stand on: the trunks of the trees, boulders, rock faces,
// fallen logs and stones (content/core/flora: trees.bin, clutter.bin; how big each is: flora.json `solid`, else the
// defaults here: the same numbers the house reads, server/src/land.rs). Ferns, bushes and flowers are no obstacle,
// a tree's crown neither (one flies through the leaves). Looked up through a grid; one slides along a thing, and one
// who stands in one is let out the nearest way.
// REAL HEIGHTS (the user 2026-12-13: "echte collider ... damit man auch drüber laufen kann"): each thing is solid
// from its foot (lo) to its top (hi), measured from its model (tools: the probe of 2026-12-13; client/src/clutter.js
// lays them: lowest ground under the spread, sunk by `sink`). A thing no higher than a step above one's feet is
// walked onto (one stands on its top); a higher one stands in the way, unless one is above it (a jump, flying): then
// one stands on it. Its top is flat (it is a solid of r round its middle line), a little lower than the rock's crest.
// A tree is in the way up to most of its trunk's height and never stood on.

const G = 8;   // metres a cell
const STEP = 0.5, TALL = 1.8;   // levels.js STEP; the house's places::TALL
// r, len (half length along its turn), top: its top above the lowest ground under it, sink: how deep it lies in it
// (clutter.js), spread: how far round its middle that ground is looked for (clutter.js SPREAD); all times its size
const DEF = { tree: { default: 0.35 }, treeTop: { pine: 17, oak: 13, fey: 11, swamp: 12, dead: 10, palm: 9 },
  clutter: { boulder: { r: 0.85, top: 0.55, sink: 0.18, spread: 0.7 }, cliff: { r: 0.55, len: 0.55, top: 0.9, sink: 0.45, spread: 0 },
             log: { r: 0.3, len: 1.9, top: 0.42, sink: 0.06 }, stone: { r: 0.35, top: 0.3, sink: 0.1, spread: 0.3, min: 0 } } };
// how much of a tree's least height (its kind's, at its smallest drawn scale) is trunk one cannot pass through
const TRUNK = 0.85 * 0.7;

/** solid: flora.json's `solid` (or nothing: the defaults); flora: the trees; clutter: the things of clutter.bin */
export function createLand(solid, flora, clutter, ground) {
  const T = { ...DEF.tree, ...((solid && solid.tree) || {}) }, TT = { ...DEF.treeTop, ...((solid && solid.treeTop) || {}) };
  const C = {}; for (const k of new Set([...Object.keys(DEF.clutter), ...Object.keys((solid && solid.clutter) || {})])) C[k] = { ...(DEF.clutter[k] || {}), ...((solid && solid.clutter && solid.clutter[k]) || {}) };
  const grid = new Map();
  const add = (e, reach) => {
    for (let j = Math.floor((e.z - reach) / G); j <= Math.floor((e.z + reach) / G); j++) for (let i = Math.floor((e.x - reach) / G); i <= Math.floor((e.x + reach) / G); i++) {
      const k = i + ',' + j; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(e);
    }
  };
  for (const t of flora.trees) {
    const r = (Number(T[t.v.kind]) || Number(T.default) || 0.35) * t.s0;
    const y = t.y != null ? t.y : ground ? ground.height(t.x, t.z) - 0.2 : -Infinity;
    const top = (Number(TT[t.v.kind]) || 10) * Math.max(0.6, Math.min(1.5, t.s0)) * TRUNK;
    if (r > 0) add({ x: t.x, z: t.z, r, t, lo: y - 1, hi: y + top, rise: top }, r + 0.5);
  }
  for (const o of clutter && clutter.things ? clutter.things.values() : []) {
    const c = C[o.kind]; if (!c || !(c.r > 0)) continue;
    if (o.kind === 'stone' && o.s < (c.min ?? 0)) continue;
    if (o.kind !== 'boulder' && o.kind !== 'cliff' && o.kind !== 'log' && o.kind !== 'stone') continue;
    if (clutter.masked(o.x, o.z)) continue;   // not lying there (inside a house)
    const r = c.r * o.s, lo = o.y, hi = o.y + ((c.sink || 0) + (c.top || 0)) * o.s, rise = (c.top || 0) * o.s, stand = true;
    if (c.len != null) { const hl = c.len * o.s, ax = Math.cos(o.r), az = -Math.sin(o.r); add({ x: o.x, z: o.z, r, ax, az, hl, lo, hi, rise, stand }, r + hl + 0.5); }
    else add({ x: o.x, z: o.z, r, lo, hi, rise, stand }, r + 0.5);
  }
  return {
    /** where one of radius r, whose feet are at `feet`, who wants to (x, z) comes to stand: [x, z]. What is no
     *  higher than a step above the feet, or wholly above one's head, is not in the way (feet not given: what
     *  is higher than a step above its own foot). */
    collide(x, z, r = 0.32, feet) {
      for (let pass = 0; pass < 2; pass++) {
        let hit = false;
        const list = grid.get(Math.floor(x / G) + ',' + Math.floor(z / G)); if (!list) break;
        for (const e of list) {
          if (e.t && e.t.gone) continue;   // felled
          if (feet == null ? e.rise <= STEP : !(e.hi > feet + STEP && feet + TALL > e.lo)) continue;
          let cx = e.x, cz = e.z;
          if (e.hl) { const a = Math.max(-e.hl, Math.min(e.hl, (x - e.x) * e.ax + (z - e.z) * e.az)); cx += e.ax * a; cz += e.az * a; }   // the log's nearest point
          const dx = x - cx, dz = z - cz, R = e.r + r, d2 = dx * dx + dz * dz;
          if (d2 >= R * R) continue;
          const d = Math.sqrt(d2); hit = true;
          if (d > 1e-5) { x = cx + dx / d * R; z = cz + dz / d * R; }
          else if (e.hl) { x = cx - e.az * R; z = cz + e.ax * R; }   // on a log's middle line: out to its side
          else x = cx + R;
        }
        if (!hit) break;
      }
      return [x, z];
    },
    /** the highest top of a thing here that one whose feet are at y steps onto (no higher than a step above
     *  them), or null: a rock's, a log's (not a tree's) */
    stand(x, z, y) {
      const list = grid.get(Math.floor(x / G) + ',' + Math.floor(z / G)); if (!list) return null;
      let best = null;
      for (const e of list) {
        if (!e.stand || e.hi > y + STEP || (best !== null && e.hi <= best)) continue;
        let cx = e.x, cz = e.z;
        if (e.hl) { const a = Math.max(-e.hl, Math.min(e.hl, (x - e.x) * e.ax + (z - e.z) * e.az)); cx += e.ax * a; cz += e.az * a; }
        if ((x - cx) ** 2 + (z - cz) ** 2 < e.r * e.r) best = e.hi;
      }
      return best;
    },
  };
}
