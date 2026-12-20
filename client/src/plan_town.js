// Genesis, the town that those who live in it will build: its plan, reckoned here from the rules below (the place's
// file says only "plan": "genesis" and who lives there). The house has the same in server/src/plan_town.rs.
//   core     x 554..1026, z -200..120, level at 7: the town's wall (3 m thick, 9 m high) with four gates in the
//            middles of its sides, towers at the corners and every 60 m or less
//   noble    north of it, raised to 11: its own wall on three sides, the ramp up from the north gate between two
//            stone cheeks, the cathedral on its podium with the stair down to the avenue, estates and shops
//   lower    east of it, let down to 4, between the wall and the river: the ramp down from the east gate, workshops
//   harbour  south of it, falling to the quay: homes up the slope, shops on the quay, four piers
//   outside  by the west gate: the stables, the lists with Sir Aldric's tent, the fields with the mill
// Written into the place: wall, walls, quarters, streets, squares, fountain, plots (each with its number, its street,
// its neighbours, its coin), halls, huts, props, blocks, floors, docks, anchored, and where its people stand.
// Turns: a thing's own -z is its front; deg 0 looks north (-z), 90 west, 180 south, 270 east; a gate's dir looks out
// of the town; a plot's front lies on its street.
import { rot, pyr, mod, boxed, roundSolid } from './plan_base.js';

const CX = 790, CZ = -40;                  // the fountain
const COIN = { core: 'tLTC', noble: 'tBTC', lower: 'tLTC', harbour: 'tLTC' };
const QUARTERS = [
  ['core', 'Genesis', [[554, -200], [1026, -200], [1026, 120], [554, 120]]],
  ['noble', 'Noble Quarter', [[554, -350], [1026, -350], [1026, -200], [554, -200]]],
  ['lower', 'Lower Town', [[1026, -350], [1180, -350], [1212, -318], [1222, -50], [1196, 10], [1150, 50], [1026, 50]]],
  ['harbour', 'Harbour', [[580, 120], [1000, 120], [1000, 198], [580, 198]]],
];
const POLY = Object.fromEntries(QUARTERS.map(q => [q[0], q[2]]));
const A = 236, B = 160;                    // the core's half sizes (from the fountain)
const WALL = [[CX + A, CZ - B], [CX + A, CZ + B], [CX - A, CZ + B], [CX - A, CZ - B]];      // east side southwards, then west, north, east
const WALL_H = 9, WALL_T = 3, TOWER_R = 4.5, TOWER_H = 14, TOWER_OUT = 2.0, TOWER_EVERY = 60;
const GATE_W = 6, GATE_H = 6;
const GATE_FLANK = 3.6, GATE_DEEP = WALL_T + 2.2;      // the gate (city.js): two flanking towers of this radius; a block this deep with the passage through it
const QW_H = 7, QW_T = 2.5, QT_R = 3.5, QT_OUT = 1.25;   // the quarters' walls: height over the higher side, thickness; their towers
const FRONT_GAP = 0.5;                     // between a plot's front and its street's edge
const INSET = 10.0;                        // plots begin this far inside a quarter's wall line
const RING_MID = 6.5, RING_W = 7;
const SQUARE_R = 30, GATE_SQ = 8;
const KIND = { home: [10, 14], shop: [12, 18], workshop: [14, 18], noble: [20, 30] };
const HALL = { townhall: [22, 14, 2.4, 7.0], guild: [18, 12, 2.0, 6.0], stables: [16, 8, null, 3.5], cathedral: [44, 30, null, 30.0] };   // width, depth, door, eaves
const HALL_WALL = { townhall: 0.6, guild: 0.5, stables: 0.3 };
const STAND = { townhall: [6.2, 4.6], guild: [4.2, 4.7] };         // where the clerk stands behind the counter, in the hall's own frame (halls.js)
const CATH = { c: [790, -307], deg: 180, podium: [752, -335, 828, -280], top: 14.0, stair: [772, -280, 808, -264], from: 11.0 };
const CATH_BODY = [767.7, -322.7, 812.3, -292.0], CATH_PORCH = [785.0, -292.0, 795.0, -290.5];
const RAMP_N = [782, -240, 798, -203];     // from 7 at z -203 up to 11 at z -240
const RAMP_E = [1029, -48, 1060, -32];     // from 7 at x 1029 down to 4 at x 1060
const TOURNEY = [524, 12, 544, 44], TOURNEY_GATE = [535, 541];      // the lists outside the west gate; their gate on the north side
const FIELD = [528, -98, 544, -66];
const R = v => pyr(v, 2), rc = (x, z) => [CX + x, CZ + z];          // the core's own numbers (from the fountain) into the world's
const DEG = 180 / Math.PI;

const edges = poly => poly.map((p, i) => [p, poly[(i + 1) % poly.length]]);
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function area(poly) { let s = 0; for (const [p, q] of edges(poly)) s += p[0] * q[1] - q[0] * p[1]; return s / 2; }
/** each side of a convex polygon with its unit normal into the polygon */
function normals(poly) {
  const s = area(poly) > 0 ? 1 : -1;
  return edges(poly).map(([p, q]) => { const dx = q[0] - p[0], dz = q[1] - p[1], ln = Math.hypot(dx, dz); return [[p, q], [-dz / ln * s, dx / ln * s]]; });
}
const NORMALS = new Map();
/** how far inside the polygon's line the point lies (negative: outside) */
function depth(poly, x, z) {
  let N = NORMALS.get(poly); if (!N) NORMALS.set(poly, N = normals(poly));
  let m = Infinity; for (const [[p], n] of N) m = Math.min(m, (x - p[0]) * n[0] + (z - p[1]) * n[1]);
  return m;
}
/** the polygon's line moved m inwards (outwards if negative): its corners */
function offset(poly, m) {
  const S = normals(poly), n = poly.length, out = [];
  for (let i = 0; i < n; i++) {
    const [[p0, q0], n0] = S[(i - 1 + n) % n], [[p1, q1], n1] = S[i];
    const a0 = [p0[0] + n0[0] * m, p0[1] + n0[1] * m], d0 = [q0[0] - p0[0], q0[1] - p0[1]];
    const a1 = [p1[0] + n1[0] * m, p1[1] + n1[1] * m], d1 = [q1[0] - p1[0], q1[1] - p1[1]];
    const den = d0[0] * d1[1] - d0[1] * d1[0], t = ((a1[0] - a0[0]) * d1[1] - (a1[1] - a0[1]) * d1[0]) / den;
    out.push([a0[0] + d0[0] * t, a0[1] + d0[1] * t]);
  }
  return out;
}
/** a stretch as a turned rectangle [cx, cz, hx, hz, deg] */
const segRect = (a, b, w) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, far(a, b) / 2, w / 2, -(Math.atan2(b[1] - a[1], b[0] - a[0]) * DEG)];
const m360 = a => mod(a, 360);
const solid = (r, h, y) => { const s = [pyr(r[0], 3), pyr(r[1], 3), pyr(r[2], 3), pyr(r[3], 3), pyr(m360(r[4]), 3), pyr(h, 3)]; if (y) s.push([pyr(y[0], 3), pyr(y[1], 3)]); return s; };
const box = (x0, z0, x1, z1) => [(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, 0];
/** to the nearest whole number, an exact half to the even one */
const whole = v => pyr(v, 0);

/** a hall's walls as solids, its door's gap in the front (-z); the stables' front is open; the cathedral's are planned on their own */
function hallWalls(h) {
  if (h.kind === 'cathedral') return [];
  const [w, d, door, eaves] = HALL[h.kind], t = HALL_WALL[h.kind] / 2, S = [];
  const add = (lx, lz, hx, hz) => S.push(boxed(h.c, h.deg, lx, lz, hx, hz, eaves));
  add(0, d / 2 - t, w / 2, t); add(-(w / 2 - t), 0, t, d / 2); add(w / 2 - t, 0, t, d / 2);
  if (door) { const half = (w / 2 - door / 2) / 2; add(-(door / 2 + half), -(d / 2 - t), half, t); add(door / 2 + half, -(d / 2 - t), half, t); }
  return S;
}
/** a rail fence's solids: four thin lines, 1.1 m high, the gate's gap in its side */
function rail(rect, gate, side) {
  const [x0, z0, x1, z1] = rect, S = [];
  const line = (a, b, gap) => {
    for (const [p, q] of (gap ? [[a, gap[0]], [gap[1], b]] : [[a, b]])) {
      const horiz = p[1] === q[1];
      S.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, horiz ? Math.abs(q[0] - p[0]) / 2 : 0.06, horiz ? 0.06 : Math.abs(q[1] - p[1]) / 2, 0, 1.1]);
    }
  };
  const g = s => gate && side === s;
  line([x0, z0], [x1, z0], g('n') ? [[gate[0], z0], [gate[1], z0]] : null); line([x0, z1], [x1, z1], g('s') ? [[gate[0], z1], [gate[1], z1]] : null);
  line([x0, z0], [x0, z1], g('w') ? [[x0, gate[0]], [x0, gate[1]]] : null); line([x1, z0], [x1, z1], g('e') ? [[x1, gate[0]], [x1, gate[1]]] : null);
  return S;
}

/** the town's plan written into p; gives what stands there beside its houses and props: {flat, ranged: solids, mids} */
export function townPlan(p) {
  const all = [];                              // every solid, as planned
  // ---- the core's wall: towers, gates, solids
  const gates = [['gate_e', rc(A, 0), 270], ['gate_w', rc(-A, 0), 90], ['gate_n', rc(0, -B), 0], ['gate_s', rc(0, B), 180]];
  const core = POLY.core;
  const towers = offset(WALL, -TOWER_OUT);
  for (const [[pp, q], n] of normals(WALL)) {
    const ln = far(pp, q), u = [(q[0] - pp[0]) / ln, (q[1] - pp[1]) / ln];
    const at = t => [pp[0] + u[0] * t - n[0] * TOWER_OUT, pp[1] + u[1] * t - n[1] * TOWER_OUT];
    const m = ln / 2 - GATE_W / 2 - GATE_FLANK, k = Math.ceil(m / TOWER_EVERY);
    for (let i = 1; i < k; i++) towers.push(at(m * i / k));
    for (let i = 1; i < k; i++) towers.push(at(ln - m * i / k));
    for (const [t0, t1] of [[0, m], [ln - m, ln]]) all.push(solid(segRect([pp[0] + u[0] * t0, pp[1] + u[1] * t0], [pp[0] + u[0] * t1, pp[1] + u[1] * t1], WALL_T), WALL_H));
    const mid = [pp[0] + u[0] * ln / 2, pp[1] + u[1] * ln / 2], on = t => [mid[0] + u[0] * t, mid[1] + u[1] * t];
    for (const s of [-1, 1]) {       // the gate: its two flanking towers, the block's two cheeks, the block over the passage
      const c = on(s * (GATE_W / 2 + GATE_FLANK)); all.push(...roundSolid([pyr(c[0], 3), pyr(c[1], 3)], GATE_FLANK, TOWER_H));
      all.push(solid(segRect(on(s * GATE_W / 2), on(s * (GATE_W / 2 + GATE_FLANK)), GATE_DEEP), WALL_H));
    }
    all.push(solid(segRect(on(-GATE_W / 2), on(GATE_W / 2), GATE_DEEP), WALL_H - GATE_H, [7.0 + GATE_H, 7.0 + WALL_H]));
  }
  for (const t of towers) all.push(...roundSolid([pyr(t[0], 3), pyr(t[1], 3)], TOWER_R, TOWER_H));

  // ---- the quarters' walls: open lines (no gates), towers a little outside
  const lowp = POLY.lower, walls = [];
  const qwall = (id, pts, inside, cornersAt, more) => {
    const S = [], T = [], nrm = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], ln = far(a, b), u = [(b[0] - a[0]) / ln, (b[1] - a[1]) / ln]; let n = [-u[1], u[0]];
      if ((inside[0] - a[0]) * n[0] + (inside[1] - a[1]) * n[1] < 0) n = [-n[0], -n[1]];     // into the quarter
      nrm.push(n); S.push(solid(segRect(a, b, QW_T), QW_H + 4));
      const k = Math.max(1, Math.ceil(ln / TOWER_EVERY));
      for (let j = 1; j < k; j++) T.push([a[0] + u[0] * ln * j / k - n[0] * QT_OUT, a[1] + u[1] * ln * j / k - n[1] * QT_OUT]);
    }
    for (const i of cornersAt) {
      let nx = 0, nz = 0; for (const j of [i - 1, i]) if (j >= 0 && j < nrm.length) { nx += nrm[j][0]; nz += nrm[j][1]; }
      const ln = Math.hypot(nx, nz); T.push([pts[i][0] - nx / ln * QT_OUT, pts[i][1] - nz / ln * QT_OUT]);
    }
    for (const [x, z] of more) T.push([x - nrm[0][0] * QT_OUT, z - nrm[0][1] * QT_OUT]);
    for (const t of T) S.push(...roundSolid([pyr(t[0], 3), pyr(t[1], 3)], QT_R, QW_H + 4));
    walls.push({ id, points: pts.map(([x, z]) => [R(x), R(z)]), h: QW_H, thick: QW_T, towers: T.map(([x, z]) => ({ at: [R(x), R(z)], r: QT_R, h: QW_H + 4 })) });
    all.push(...S);
  };
  qwall('noble_wall', [[554, -200], [554, -350], [1026, -350], [1026, -200]], [790, -275], [1, 2], []);
  qwall('lower_wall', lowp, [1120, -150], [1, 2, 3, 4, 5], []);
  qwall('harbour_wall_w', [[580, 120], [580, 201]], [790, 160], [], [[580, 194]]);     // its last tower on the quay, not in the sea
  qwall('harbour_wall_e', [[1000, 120], [1000, 201]], [790, 160], [], [[1000, 194]]);

  // ---- the ramps' cheeks, the cathedral's podium, rails and the stair's cheeks: blocks (drawn) and solids
  const blocks = [];
  const addBlock = (x0, z0, x1, z1, y0, y1) => { const b = box(x0, z0, x1, z1); blocks.push({ box: b.map(v => pyr(v, 3)), y: [pyr(y0, 3), pyr(y1, 3)], mat: 'stone' }); all.push(solid(b, y1 - y0, [y0, y1])); };
  const rampN = z => 7.0 + 4.0 * (-203 - z) / 37;          // the north ramp's height
  for (const x0 of [RAMP_N[0] - 4, RAMP_N[2] + 2]) addBlock(x0, -240, x0 + 2, -204, rampN(-204) - 0.4, 12.1);   // its cheeks on the noble ground beside it
  const rampE = x => 7.0 - 3.0 * (x - 1029) / 31;           // the east ramp's height
  for (const z0 of [RAMP_E[1] - 4, RAMP_E[3] + 2]) for (let x = 1030; x < 1060; x += 5) addBlock(x, z0, x + 5, z0 + 2, 3.7, rampE(x) + 1.1);   // its cheeks, stepped down with it
  const [px0, pz0, px1, pz1] = CATH.podium, top = CATH.top, [sx0, sz0, sx1, sz1] = CATH.stair, RT = 0.5;   // the podium's parapet: 0.5 thick, a metre high, inside its edge
  addBlock(px0, pz0, px1, pz0 + RT, top, top + 1.0);
  addBlock(px0, pz0 + RT, px0 + RT, pz1, top, top + 1.0); addBlock(px1 - RT, pz0 + RT, px1, pz1, top, top + 1.0);
  addBlock(px0 + RT, pz1 - RT, sx0 - 1.0, pz1, top, top + 1.0); addBlock(sx1 + 1.0, pz1 - RT, px1 - RT, pz1, top, top + 1.0);
  const stairY = z => CATH.from + (top - CATH.from) * (sz1 - z) / (sz1 - sz0);   // the stair's height
  for (const x0 of [sx0 - 1.0, sx1]) for (let z = Math.trunc(sz0); z < Math.trunc(sz1); z += 4) addBlock(x0, z, x0 + 1.0, z + 4, CATH.from - 0.3, stairY(z) + 1.0);   // the stair's cheeks, stepped with it
  all.push(solid(box(px0, pz0, px1, pz1), top - CATH.from + 0.5, [CATH.from - 0.5, top]));
  all.push(solid(box(...CATH_BODY), 36, [top - 0.1, top + 36]), solid(box(...CATH_PORCH), 7, [top - 0.1, top + 7]));
  const floors = [{ id: 'podium', rect: [px0, pz0, px1, pz1], y: top }, { id: 'cathedral_stair', rect: [sx0, sz0, sx1, sz1], y: [top, CATH.from], along: 'z' }];

  // ---- streets and squares
  const ring = offset(core, RING_MID);
  const streets = [{ id: 'main_street', pts: [rc(-A - 14, 0), rc(A + 14, 0)], width: 12, kind: 'main' },
    { id: 'avenue', pts: [[CX, -264], [CX, 191]], width: 12, kind: 'main' },
    { id: 'ring', pts: ring.concat([ring[0]]), width: RING_W, kind: 'street' }];
  [48.5, 83.5, 118.5].forEach((z, i) => { for (const [tag, s] of [['n', -1], ['s', 1]]) streets.push({ id: `street_${tag}${i + 1}`, pts: [rc(-(A - RING_MID), s * z), rc(A - RING_MID, s * z)], width: 7, kind: 'street' }); });
  for (const [tag, s] of [['w', -1], ['e', 1]]) {
    streets.push({ id: `cross_${tag}1`, pts: [rc(s * 49.5, -(B - RING_MID)), rc(s * 49.5, B - RING_MID)], width: 7, kind: 'street' });
    streets.push({ id: `lane_${tag}2`, pts: [rc(s * 139.5, -(B - RING_MID)), rc(s * 139.5, B - RING_MID)], width: 4, kind: 'lane' });
  }
  const halls = [{ id: 'townhall', kind: 'townhall', c: rc(-19, -37), deg: 180 }, { id: 'guild', kind: 'guild', c: rc(17, -37), deg: 180 },
    { id: 'stables', kind: 'stables', c: rc(-254, 20), deg: 0 }, { id: 'cathedral', kind: 'cathedral', c: CATH.c, deg: CATH.deg }];
  for (const h of halls.slice(0, 2)) {
    const fz = h.c[1] + HALL[h.kind][1] / 2, x = h.c[0];
    streets.push({ id: 'lane_' + h.id, pts: [[x, fz], [x, CZ - Math.sqrt(SQUARE_R ** 2 - (x - CX) ** 2) + 1.5]], width: 4, kind: 'lane' });
  }
  // the noble quarter: its way across before the cathedral, a way behind, a ring along its walls (not along the core's)
  streets.push({ id: 'noble_way', pts: [[560.5, -252], [1019.5, -252]], width: 10, kind: 'main' },
    { id: 'noble_way_w', pts: [[560.5, -297], [750, -297]], width: 8, kind: 'street' },
    { id: 'noble_way_e', pts: [[830, -297], [1019.5, -297]], width: 8, kind: 'street' },
    { id: 'noble_ring', pts: [[560.5, -216], [560.5, -343.5], [1019.5, -343.5], [1019.5, -216]], width: RING_W, kind: 'street' });
  // the lower town: its way from the east gate's ramp, one street north-south, streets across, a ring along its walls
  const lring = offset(lowp, RING_MID);
  const reach = (poly, z) => { let m = -Infinity; for (const [a, b] of edges(poly)) if (a[1] !== b[1] && Math.min(a[1], b[1]) <= z && z <= Math.max(a[1], b[1])) m = Math.max(m, a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1])); return m; };
  const LZ = [-305.5, -261.5, -217.5, -173.5, -129.5, -85.5];
  streets.push({ id: 'lower_way', pts: [[1029, -40], [reach(lring, -40), -40]], width: 10, kind: 'main' },
    { id: 'lower_cross', pts: [[1120, -343.5], [1120, 43.5]], width: 8, kind: 'street' },
    { id: 'lower_ring', pts: [[1040, -343.5]].concat(lring.slice(1, 6), [[1040, 43.5]]), width: RING_W, kind: 'street' });
  LZ.concat([5.5]).forEach((z, i) => streets.push({ id: `lower_street_${i + 1}`, pts: [[1036, z], [reach(lring, z), z]], width: 8, kind: 'street' }));
  // the harbour: a lane across its slope, the quay
  streets.push({ id: 'harbour_lane', pts: [[584, 150], [996, 150]], width: 7, kind: 'street' }, { id: 'quay', pts: [[584, 191], [996, 191]], width: 10, kind: 'main' });
  const squares = [{ id: 'fountain_square', at: [CX, CZ], r: SQUARE_R }].concat(gates.map(g => ({ id: 'square_' + g[0], at: rc((A - INSET) * ((g[1][0] - CX) / A), (B - INSET) * ((g[1][1] - CZ) / B)), r: GATE_SQ })));

  // ---- plots
  const plots = [];
  const put = (x0, x1, z0, z1, kind, street, front, q) => {       // front: 'n', 's', 'e', 'w': the side its street lies on
    const deg = { n: 0, s: 180, w: 90, e: 270 }[front];
    if (front === 'n') z0 += FRONT_GAP; else if (front === 's') z1 -= FRONT_GAP; else if (front === 'w') x0 += FRONT_GAP; else x1 -= FRONT_GAP;
    const ns = front === 'n' || front === 's', w = ns ? x1 - x0 : z1 - z0, d = ns ? z1 - z0 : x1 - x0;
    plots.push({ c: [(x0 + x1) / 2, (z0 + z1) / 2], w, d, deg, kind, street, box: [x0, z0, x1, z1], quarter: q });
  };
  const fit = (a, b, wn) => {
    const ln = b - a; let n = Math.max(1, whole(ln / wn));
    if (ln / n > wn * 1.2) n += 1;
    if (ln / n < wn * 0.8) n -= 1;
    const out = []; for (let i = 0; i < n; i++) out.push([a + ln * i / n, a + ln * (i + 1) / n]);
    return out;
  };
  /** plots side by side along x from xa to xb in z0..z1, cut where the quarter's inset ends */
  const row = (q, xa, xb, z0, z1, kind, street, front) => {
    const poly = POLY[q], ok = x => depth(poly, x, z0) >= INSET - 1e-6 && depth(poly, x, z1) >= INSET - 1e-6;
    let a = null, b = null;
    for (let x = Math.ceil(xa * 10), e = Math.floor(xb * 10); x <= e; x++) if (ok(x / 10)) { if (a === null) a = x / 10; b = x / 10; }
    if (a === null) return;
    for (const [x0, x1] of fit(a, b, KIND[kind][0])) put(x0, x1, z0, z1, kind, street, front, q);
  };
  /** plots one after another along z from za to zb in x0..x1 */
  const col = (q, x0, x1, za, zb, kind, street, front) => { for (const [z0, z1] of fit(za, zb, KIND[kind][0])) put(x0, x1, z0, z1, kind, street, front, q); };
  // the core, quarter by quarter of it (sx, sz the signs), in its own numbers
  const SEG2 = [53, 137.5], SEG3 = [141.5, A - INSET];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const t = sz < 0 ? 'n' : 's';
      const crow = (xa, xb, za, zb, frontLow, kind, street) => {
        const [x0, x1] = sx > 0 ? [xa, xb] : [-xb, -xa], [z0, z1] = sz > 0 ? [za, zb] : [-zb, -za];
        const front = sz > 0 ? (frontLow ? 'n' : 's') : (frontLow ? 's' : 'n');
        for (const [a, b] of fit(x0, x1, KIND[kind][0])) put(CX + a, CX + b, CZ + z0, CZ + z1, kind, street, front, 'core');
      };
      for (const [xa, xb] of [SEG2, [SEG3[0], A - INSET - GATE_SQ]]) crow(xa, xb, 6, 25.5, true, 'shop', 'main_street');     // shops along the main street
      for (const [xa, xb] of [SEG2, SEG3]) crow(xa, xb, 25.5, 45, false, 'home', `street_${t}1`);
      for (const [za, zb] of [[52, 80], [87, 115], [122, 142]]) {                        // shops along the avenue
        const [x0, x1] = sx > 0 ? [6, 25] : [-25, -6], [z0, z1] = sz > 0 ? [za, zb] : [-zb, -za];
        col('core', CX + x0, CX + x1, CZ + z0, CZ + z1, 'shop', 'avenue', sx > 0 ? 'w' : 'e');
      }
      for (const [xa, xb] of [[25, 46], SEG2, SEG3]) {
        crow(xa, xb, 52, 66, true, 'home', `street_${t}1`);
        crow(xa, xb, 66, 80, false, 'home', `street_${t}2`);
        crow(xa, xb, 87, 101, true, 'home', `street_${t}2`);
        crow(xa, xb, 101, 115, false, 'home', `street_${t}3`);
        crow(xa, xb, 122, 136, true, 'home', `street_${t}3`);
      }
      for (const [xa, xb, kind] of [[25, 46, 'home'], [SEG2[0], SEG2[1], 'home'], [SEG3[0], 184, 'home'], [184, SEG3[1], 'workshop']]) crow(xa, xb, 136, 150, false, kind, 'ring');   // along the ring: a few workshops by the wall
    }
    // the middle block's south half: a shop on the main street, two homes behind it
    const [x0, x1] = sx > 0 ? [32, 46] : [-46, -32]; put(CX + x0, CX + x1, CZ + 6, CZ + 22, 'shop', 'main_street', 'n', 'core');
    for (const [xa, xb] of [[26, 36], [36, 46]]) { const [a, b] = sx > 0 ? [xa, xb] : [-xb, -xa]; put(CX + a, CX + b, CZ + 23, CZ + 45, 'home', 'street_s1', 's', 'core'); }
  }
  // the noble quarter: estates; shops near the axis
  for (const [[xa, xb], hi] of [[[564, 777.5], true], [[802.5, 1016], false]]) {           // south of the noble way, beside the ramp
    const cut = hi ? xb - 48 : xa + 48;
    for (const [a, b, kind] of (hi ? [[xa, cut, 'noble'], [cut, xb, 'shop']] : [[xa, cut, 'shop'], [cut, xb, 'noble']])) row('noble', a, b, -247, -217, kind, 'noble_way', 'n');
  }
  for (const [[xa, xb], hi] of [[[564, 750], true], [[830, 1016], false]]) {               // north of it, beside the cathedral's podium
    const cut = hi ? xb - 36 : xa + 36;
    for (const [a, b, kind] of (hi ? [[xa, cut, 'noble'], [cut, xb, 'shop']] : [[xa, cut, 'shop'], [cut, xb, 'noble']])) row('noble', a, b, -287, -257, kind, 'noble_way', 's');
    row('noble', xa, xb, -331, -301, 'noble', xa < 790 ? 'noble_way_w' : 'noble_way_e', 's');
  }
  // the lower town: workshops between its streets, two deep
  let zs = [[-40, 10, 'lower_way']].concat(LZ.slice().reverse().map((z, i) => [z, 8, `lower_street_${6 - i}`]));   // from the way northwards
  zs = zs.map((v, i) => [v, i]).sort((a, b) => (b[0][0] - a[0][0]) || (a[1] - b[1])).map(v => v[0]);
  for (let i = 0; i + 1 < zs.length; i++) {                                                // za south of zb
    const [za, wa, sa] = zs[i], [zb, wb, sb] = zs[i + 1], sEdge = za - wa / 2, nEdge = zb + wb / 2, m = (sEdge + nEdge) / 2;
    for (const [xa, xb] of [[1036, 1116], [1124, 1230]]) {
      row('lower', sa === 'lower_way' && xa < 1100 ? 1062 : xa, xb, m, sEdge, 'workshop', sa, 's');
      row('lower', xa, xb, nEdge, m, 'workshop', sb, 'n');
    }
  }
  {
    const last = zs[zs.length - 1], nEdge = last[0] - last[1] / 2;
    for (const [xa, xb] of [[1036, 1116], [1124, 1230]]) row('lower', xa, xb, nEdge - 18, nEdge, 'workshop', last[2], 's');
    const sEdge = -35, nE = 1.5, m = (sEdge + nE) / 2;                                     // south of the way
    for (const [xa, xb] of [[1036, 1116], [1124, 1230]]) { row('lower', xa < 1100 ? 1062 : xa, xb, sEdge, m, 'workshop', 'lower_way', 'n'); row('lower', xa, xb, m, nE, 'workshop', 'lower_street_7', 's'); }
    for (const [xa, xb] of [[1036, 1116], [1124, 1230]]) row('lower', xa, xb, 9.5, 27.5, 'workshop', 'lower_street_7', 'n');
  }
  // the harbour: homes up the slope, shops on the quay
  for (const [xa, xb] of [[590, 784], [796, 990]]) {
    row('harbour', xa, xb, 130, 146.5, 'home', 'harbour_lane', 's');
    row('harbour', xa, xb, 153.5, 169.75, 'home', 'harbour_lane', 'n');
    row('harbour', xa, xb, 169.75, 186, 'shop', 'quay', 's');
  }
  // numbered from the north-west, row by row
  const keyed = plots.map((q, i) => [pyr(q.c[1], 1), pyr(q.c[0], 1), i, q]).sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]));
  plots.length = 0; for (const k of keyed) plots.push(k[3]);
  plots.forEach((q, i) => { q.id = 'G-' + String(i + 1).padStart(Math.max(3, String(plots.length).length), '0'); });
  const sides = q => { const [x0, z0, x1, z1] = q.box; return [[x0, z0, x1, z0], [x1, z0, x1, z1], [x0, z1, x1, z1], [x0, z0, x0, z1]].map(s => s.map(v => pyr(v, 2)).join(',')); };
  const by = new Map();
  for (const q of plots) for (const s of sides(q)) { if (!by.has(s)) by.set(s, []); by.get(s).push(q.id); }
  for (const q of plots) { const set = new Set(); for (const s of sides(q)) for (const o of by.get(s)) if (o !== q.id) set.add(o); q.next = [...set].sort(); }

  // ---- lodgings (two small houses in the middle block)
  const huts = [{ id: 'lodging_registrar', c: rc(-39, -15), size: [5, 4], rot: 270 }, { id: 'lodging_guild', c: rc(39, -15), size: [5, 4], rot: 90 }];

  // ---- what stands there beside houses and props: the halls' walls, the fountain's rim, the rail fences
  for (const h of halls) all.push(...hallWalls(h));
  all.push(...roundSolid([CX, CZ], 5.6, 1.2));
  all.push(...rail(TOURNEY, TOURNEY_GATE, 'n'), ...rail(FIELD, null, 's'));
  const mids = halls.map(h => h.c.slice());
  mids.push([CX, CZ]);
  { const g = halls[1], [dx, dz] = rot(HALL.guild[0] / 2 + 1.65, 0, g.deg); mids.push([g.c[0] + dx, g.c[1] + dz]); }   // the guild's chimney stack outside its own +x gable
  // ---- props
  const props = [];
  const stand = k => { const h = halls.find(v => v.kind === k), [dx, dz] = rot(STAND[k][0], STAND[k][1], h.deg); return [pyr(h.c[0] + dx, 2), pyr(h.c[1] + dz, 2)]; };
  for (let a = 0; a < 8; a++) {                                    // benches round the fountain, their backs to the square's rim
    const ang = (22.5 + 45 * a) * (Math.PI / 180), at = rc(10 * Math.cos(ang), 10 * Math.sin(ang));
    props.push({ kind: 'bench', pos: [R(at[0]), R(at[1])], rot: pyr(m360(-(ang * DEG + 90)), 1) });
  }
  const lamps = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) lamps.push(rc(sx * 22.3, sz * 22.3));
  for (const sx of [-1, 1]) [62, 106, 150, 194].forEach((x, i) => lamps.push(rc(sx * x, (i % 2 ? 5.3 : -5.3) * sx)));
  for (const sz of [-1, 1]) [64, 100, 136].forEach((z, i) => lamps.push(rc((i % 2 ? 5.3 : -5.3) * sz, sz * z)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) lamps.push(rc(sx * (A - 13), sz * 5.3));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) lamps.push(rc(sx * 5.3, sz * (B - 13)));
  [610, 690, 890, 970].forEach((x, i) => lamps.push([x, -252 + (i % 2 ? 4.3 : -4.3)])); lamps.push([768, -260], [812, -260]);      // the noble quarter
  lamps.push([1075, -44.3], [1105, -35.7], [1135, -44.3], [1185, -35.7]);                                                      // the lower town's way
  for (const x of [620, 700, 880, 960]) lamps.push([x, 194.5]);                                                                // the quay
  for (const [x, z] of lamps) props.push({ kind: 'lamppost', pos: [R(x), R(z)], rot: 0 });
  // outside the west gate: the stables (the road from Blockshire), the fields with the mill north of them
  props.push({ kind: 'tent', pos: [522, -26.5], rot: 270, color: '#5a3a22' }, { kind: 'barrel', pos: [546.2, -15.6] }, { kind: 'haystack', pos: [522, -32.5] },
    { kind: 'windmill', pos: [536, -106], rot: 150 },
    { kind: 'haystack', pos: [532, -92] }, { kind: 'haystack', pos: [540, -86] }, { kind: 'haystack', pos: [532, -78] }, { kind: 'haystack', pos: [540, -72] },
    { kind: 'cart', pos: [530, -58], rot: 0 });
  // the lists outside the west gate, south of the road (Sir Aldric's tent: its opening looks at his day spot through the lists' gate)
  const [tx0, tz0, tx1, tz1] = TOURNEY, tm = (TOURNEY_GATE[0] + TOURNEY_GATE[1]) / 2, zm = (tz0 + tz1) / 2;
  props.push({ kind: 'tent', pos: [tm, tz0 - 8], rot: 180, color: '#2f4f7a' },
    { kind: 'banner', pos: [tx0 - 1, tz0 - 1], rot: 0, color: '#2f4f7a' }, { kind: 'banner', pos: [tx1 + 1, tz0 - 1], rot: 0, color: '#7a2a2a' },
    { kind: 'banner', pos: [tx0 - 1, tz1 + 1], rot: 180, color: '#7a2a2a' }, { kind: 'banner', pos: [tx1 + 1, tz1 + 1], rot: 180, color: '#2f4f7a' },
    { kind: 'bench', pos: [tx0 - 3, zm - 8], rot: 90 }, { kind: 'bench', pos: [tx0 - 3, zm], rot: 90 }, { kind: 'bench', pos: [tx0 - 3, zm + 8], rot: 90 },
    { kind: 'stump', pos: [(tx0 + tx1) / 2, zm - 6] }, { kind: 'stump', pos: [(tx0 + tx1) / 2, zm + 6] });
  // the harbour: fishers' boats by the piers
  props.push({ kind: 'boat', pos: [652, 232], rot: 0 }, { kind: 'boat', pos: [872, 246], rot: 350 }, { kind: 'boat', pos: [928, 224], rot: 8 });
  // the rail fences round the lists and the hay field (halls.js draws them)
  props.push({ kind: 'rail_fence', rect: TOURNEY.slice(), gate: TOURNEY_GATE.slice(), side: 'n' }, { kind: 'rail_fence', rect: FIELD.slice() });
  blocks.push({ box: [790, 197, 200, 1, 0], y: [-2.8, 2.02], mat: 'stone' });       // the quay's stone edge

  // ---- who lives there: where they stand by day
  const at = { registrar: stand('townhall'), guildmaster: stand('guild'), stablemaster: [536, -26.5], aldric: [tm, tz0 + 6] };
  const to = { registrar: [at.registrar[0], -60], guildmaster: [at.guildmaster[0], -60], stablemaster: [536, -40], aldric: [tm, tz0 + 14] };
  for (const v of p.people || []) if (at[v.id]) { v.pos = at[v.id]; v.lookAt = to[v.id]; }

  // ---- written into the place
  p.wall = { h: WALL_H, thick: WALL_T, sense: 'the points run east side southwards, then west along the south, north along the west, east along the north',
    points: WALL.map(([x, z]) => [R(x), R(z)]), towers: towers.map(([x, z]) => ({ at: [R(x), R(z)], r: TOWER_R, h: TOWER_H })),
    gates: gates.map(([id, g, dir]) => ({ id, at: [R(g[0]), R(g[1])], dir, width: GATE_W, h: GATE_H })) };
  p.walls = walls;
  p.quarters = QUARTERS.map(([id, name, poly]) => ({ id, name, poly: poly.map(v => v.slice()) }));
  p.streets = streets.map(s => ({ id: s.id, pts: s.pts.map(([x, z]) => [R(x), R(z)]), width: s.width, kind: s.kind }));
  p.squares = squares.map(s => ({ id: s.id, at: [R(s.at[0]), R(s.at[1])], r: s.r }));
  p.fountain = { at: [CX, CZ], r: 6 };
  p.plots = plots.map(q => ({ id: q.id, c: [R(q.c[0]), R(q.c[1])], w: R(q.w), d: R(q.d), deg: q.deg, kind: q.kind, street: q.street, next: q.next, quarter: q.quarter, coin: COIN[q.quarter] }));
  p.halls = halls.map(h => ({ id: h.id, kind: h.kind, c: [R(h.c[0]), R(h.c[1])], deg: h.deg,
    ...(h.kind === 'cathedral' ? { podium: { rect: CATH.podium.slice(), top: CATH.top }, stair: { rect: CATH.stair.slice(), from: CATH.from, to: CATH.top } } : {}) }));
  p.huts = (p.huts || []).concat(huts.map(h => { const reg = h.id.includes('registrar'); return { id: h.id, pos: [R(h.c[0]), R(h.c[1])], size: h.size, rot: h.rot, lit: true, trim: reg ? '#2f4f7a' : '#7a2a2a', inside: ['bed', 'shelf'],
    blanket: reg ? '#2f4f7a' : '#7a2a2a', door: { id: 'door_' + h.id, label: reg ? "The registrar's lodging" : "The guild master's lodging", opens: 'hand' } }; }));
  p.props = (p.props || []).concat(props);
  p.blocks = (p.blocks || []).concat(blocks);
  p.floors = (p.floors || []).concat(floors);
  p.docks = [640, 720, 860, 940].map((x, i) => ({ id: `pier_${i + 1}`, rect: [x - 1.5, 198.0, x + 1.5, 262.0], y: 2.0 }));
  p.anchored = [{ at: [680, 292], deg: 90, len: 22 }, { at: [900, 292], deg: 270, len: 22 }];
  return { flat: all.filter(s => s.length === 6), ranged: all.filter(s => s.length > 6), mids };
}
