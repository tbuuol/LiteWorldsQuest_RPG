// What of the land stands in one's way: the trunks of the trees, boulders, rock faces, fallen logs and the big
// stones (content/core/flora: trees.bin, clutter.bin; how big each is to walk against: flora.json `solid`, the same
// numbers the house reads). Ferns, bushes, flowers, small stones and felled trees are no obstacle. Looked up through
// a grid; one slides along a thing, and one who stands in one is let out the nearest way.

const G = 8;   // metres a cell
const DEF = { tree: { default: 0.35 }, clutter: { boulder: { r: 0.5 }, cliff: { r: 0.6 }, log: { r: 0.3, len: 1.0 }, stone: { r: 0.5, min: 0.8 } } };

/** solid: flora.json's `solid` (or nothing: the defaults); flora: the trees; clutter: the things of clutter.bin */
export function createLand(solid, flora, clutter) {
  const T = { ...DEF.tree, ...((solid && solid.tree) || {}) }, C = { ...DEF.clutter, ...((solid && solid.clutter) || {}) };
  const grid = new Map();
  const add = (e, reach) => {
    for (let j = Math.floor((e.z - reach) / G); j <= Math.floor((e.z + reach) / G); j++) for (let i = Math.floor((e.x - reach) / G); i <= Math.floor((e.x + reach) / G); i++) {
      const k = i + ',' + j; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(e);
    }
  };
  for (const t of flora.trees) {
    const r = (Number(T[t.v.kind]) || Number(T.default) || 0.35) * t.s0;
    if (r > 0) add({ x: t.x, z: t.z, r, t }, r + 0.5);
  }
  for (const o of clutter && clutter.things ? clutter.things.values() : []) {
    const c = C[o.kind]; if (!c || !(c.r > 0)) continue;
    if (o.kind === 'stone' && o.s < (c.min ?? 0.8)) continue;
    if (o.kind !== 'boulder' && o.kind !== 'cliff' && o.kind !== 'log' && o.kind !== 'stone') continue;
    if (clutter.masked(o.x, o.z)) continue;   // not lying there (inside a house)
    const r = c.r * o.s;
    if (c.len != null) { const hl = c.len * o.s, ax = Math.cos(o.r), az = -Math.sin(o.r); add({ x: o.x, z: o.z, r, ax, az, hl }, r + hl + 0.5); }
    else add({ x: o.x, z: o.z, r }, r + 0.5);
  }
  return {
    /** where one of radius r who wants to (x, z) comes to stand: [x, z] */
    collide(x, z, r = 0.32) {
      for (let pass = 0; pass < 2; pass++) {
        let hit = false;
        const list = grid.get(Math.floor(x / G) + ',' + Math.floor(z / G)); if (!list) break;
        for (const e of list) {
          if (e.t && e.t.gone) continue;   // felled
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
  };
}
