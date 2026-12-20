// The spider cave: what the house and the walking need of it, reckoned from the plan in the place's file ("cave":
// {mouth {at, dir, into}, rooms [{id, name, rect, y, h}], tunnels [{id, rect, y | [y0, y1], along, h}]}; the rock is
// drawn by cave.js). The house has the same in server/src/plan_cave.rs. Written into the place:
//   cave.mouth.hole  the stretch of the way down that is open to the sky (until its roof is under the ground)
//   cave.joins       where two parts meet
//   floors  the rooms flat, the tunnels as ramps
//   holes   the mouth's hole in the ground
//   solids  with a height range each: the rock round every room and tunnel, open exactly where two of them join
import { pyr } from './plan_base.js';

const COVER = 0.3;     // rock over the way down where the open hole ends
const T = 0.6;         // a wall's thickness
const SEG = 2.0;       // a ramp's walls are cut into stretches of this length (their height ranges follow the ramp)

export function cavePlan(p, world) {
  const cave = p.cave, G = world.G, r2 = v => pyr(v, 2), MOUTH = cave.mouth.at;
  const parts = (cave.rooms || []).map(r => ({ id: r.id, rect: r.rect, y: [r.y, r.y], along: 'x', h: r.h, room: true }))
    .concat((cave.tunnels || []).map(t => ({ id: t.id, rect: t.rect, y: Array.isArray(t.y) ? t.y : [t.y, t.y], along: t.along, h: t.h, room: false })));
  const height = (q, x, z) => {
    const [x0, z0, x1, z1] = q.rect, [y0, y1] = q.y, t = q.along === 'x' ? (x - x0) / (x1 - x0) : (z - z0) / (z1 - z0);
    return y0 + (y1 - y0) * Math.min(1, Math.max(0, t));
  };
  // ---- the hole: the way down is open to the sky until its roof is under the ground by COVER
  const down = parts.find(q => q.id === 'down');
  let hole = null;
  if (down) {
    const [dx0, dz0, dx1, dz1] = down.rect;
    let z = dz0;
    while (z < dz1 && Math.max(...[dx0, (dx0 + dx1) / 2, dx1].map(x => height(down, x, z) + down.h - G(x, z))) > -COVER) z += 0.1;
    hole = [dx0, dz0, dx1, r2(z)];
  }
  // ---- the walls: along every edge of every part, but where another part joins it
  const solids = [], joins = [];
  const wall = (x0, z0, x1, z1, lo, hi) => {
    if (x1 - x0 < 0.02 || z1 - z0 < 0.02 || hi - lo < 0.05) return;
    solids.push([r2((x0 + x1) / 2), r2((z0 + z1) / 2), r2((x1 - x0) / 2), r2((z1 - z0) / 2), 0, r2(hi - lo), [r2(lo), r2(hi)]]);
  };
  for (const q of parts) {
    const [x0, z0, x1, z1] = q.rect;
    for (const side of 'wens') {
      const we = side === 'w' || side === 'e';
      const fixed = { w: x0, e: x1, n: z0, s: z1 }[side], [a0, a1] = we ? [z0, z1] : [x0, x1];
      const gaps = [];
      for (const o of parts) {
        if (o === q) continue;
        const [qx0, qz0, qx1, qz1] = o.rect;
        const other = { w: qx1, e: qx0, n: qz1, s: qz0 }[side], [b0, b1] = we ? [qz0, qz1] : [qx0, qx1];      // o's edge that would meet this one
        if (Math.abs(other - fixed) < 1e-6 && Math.min(a1, b1) - Math.max(a0, b0) > 0.5) {
          gaps.push([Math.max(a0, b0), Math.min(a1, b1)]);
          if (q.id < o.id) joins.push([q.id, o.id, side, Math.max(a0, b0), Math.min(a1, b1)]);
        }
      }
      if (q.id === 'down' && side === 'n') continue;                         // the mouth itself
      const cuts = []; let at = a0;
      gaps.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      for (const [g0, g1] of gaps) { if (g0 > at) cuts.push([at, g0]); at = Math.max(at, g1); }
      if (at < a1) cuts.push([at, a1]);
      for (const [c0, c1] of cuts) {
        const n = q.y[0] !== q.y[1] && (we === (q.along === 'z')) ? Math.max(1, Math.ceil((c1 - c0) / SEG)) : 1;
        for (let k = 0; k < n; k++) {
          const s0 = c0 + (c1 - c0) * k / n, s1 = c0 + (c1 - c0) * (k + 1) / n;
          let pts, box;
          if (we) { pts = [[fixed, s0], [fixed, s1]]; box = side === 'w' ? [fixed - T, s0, fixed, s1] : [fixed, s0, fixed + T, s1]; }
          else { pts = [[s0, fixed], [s1, fixed]]; box = side === 'n' ? [s0, fixed - T, s1, fixed] : [s0, fixed, s1, fixed + T]; }
          const ys = pts.map(([x, zz]) => height(q, x, zz));
          let top = Math.max(ys[0], ys[1]) + q.h;
          if (q.id === 'down') top = Math.min(top, Math.min(G(pts[0][0], pts[0][1]), G(pts[1][0], pts[1][1])));   // beside the open way down the rock ends at the ground
          wall(box[0], box[1], box[2], box[3], Math.min(ys[0], ys[1]) - 0.2, top);
        }
      }
    }
  }
  const floors = parts.map(q => ({ id: 'cave_' + q.id, rect: q.rect.slice(), ...(q.y[0] === q.y[1] ? { y: r2(q.y[0]) } : { y: [r2(q.y[0]), r2(q.y[1])], along: q.along }) }));
  if (hole) cave.mouth.hole = hole;
  cave.joins = joins.map(([a, b, side, f, t]) => ({ a, b, side, from: r2(f), to: r2(t) }));
  p.floors = (p.floors || []).concat(floors);
  if (hole) p.holes = (p.holes || []).concat([hole]);
  p.solids = (p.solids || []).concat(solids);
  p.level = r2(G(MOUTH[0], MOUTH[1]));
  return p;
}
