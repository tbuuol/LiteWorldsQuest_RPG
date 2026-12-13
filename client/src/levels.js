// What one stands on. Until the places had floors of their own, that was the land alone (ground.height). A place may
// lay floors over or under it (a deck, a hall under the hill: `floors`, rectangles at a height, or sloping along x or
// z: a ramp, a stair) and say where the land is no ground at all (`holes`: a cave's mouth; there it is not drawn
// either). The rule, the same as the house's: one stands on the highest surface (the land outside the holes, or a
// floor) that is no higher than half a metre above one's own feet. So a deck overhead is no ground for who walks
// below it, a step of up to half a metre is climbed, and past an edge one drops to what lies beneath.
// Floors are for walking only: what is seen there is the place's own (places.js).

const STEP = 0.5;

export function createLevels(ground) {
  const floors = [], holes = [];
  const inHole = (x, z) => { for (const h of holes) if (x >= h[0] && z >= h[1] && x <= h[2] && z <= h[3]) return true; return false; };
  const yOf = (f, x, z) => {
    if (f.flat) return f.y0;
    const k = f.along === 'x' ? (x - f.x0) / (f.x1 - f.x0) : (z - f.z0) / (f.z1 - f.z0);
    return f.y0 + (f.y1 - f.y0) * Math.max(0, Math.min(1, k));
  };
  return {
    floors, holes,
    get any() { return floors.length > 0 || holes.length > 0; },
    /** a place's floors and holes (its file's, around its origin) */
    add(p, ox = 0, oz = 0) {
      for (const f of Array.isArray(p.floors) ? p.floors : []) {
        const r = f && f.rect; if (!Array.isArray(r) || r.length < 4 || f.y == null) continue;
        const slope = Array.isArray(f.y);
        floors.push({ id: f.id, x0: Math.min(r[0], r[2]) + ox, z0: Math.min(r[1], r[3]) + oz, x1: Math.max(r[0], r[2]) + ox, z1: Math.max(r[1], r[3]) + oz,
          flat: !slope, y0: slope ? Number(f.y[0]) : Number(f.y), y1: slope ? Number(f.y[1]) : Number(f.y), along: f.along === 'z' ? 'z' : 'x' });
      }
      for (const h of Array.isArray(p.holes) ? p.holes : []) if (Array.isArray(h) && h.length >= 4)
        holes.push([Math.min(h[0], h[2]) + ox, Math.min(h[1], h[3]) + oz, Math.max(h[0], h[2]) + ox, Math.max(h[1], h[3]) + oz]);
    },
    /** is the land no ground here (a hole of a place)? */
    hole: inHole,
    /** the height one stands at here, whose feet are at y: the highest surface not above y + half a metre; null if
     *  there is none (a wall of earth before one who is below the land: no way) */
    stand(x, z, y) {
      const lim = y + STEP; let best = -Infinity;
      if (!inHole(x, z)) { const h = ground.height(x, z); if (h <= lim) best = h; }
      for (const f of floors) if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) { const h = yOf(f, x, z); if (h <= lim && h > best) best = h; }
      return best > -Infinity ? best : null;
    },
    /** the highest surface here at all (the land, or a floor above it; under a hole without a floor: the land's height) */
    top(x, z) {
      let best = inHole(x, z) ? -Infinity : ground.height(x, z);
      for (const f of floors) if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) best = Math.max(best, yOf(f, x, z));
      return best > -Infinity ? best : ground.height(x, z);
    },
    /** is one whose feet are at y on the open land here (among its trees and rocks), not on a deck or under the hill? */
    onLand(x, z, y) { return !inHole(x, z) && Math.abs(y - ground.height(x, z)) < 2.5; },
  };
}
