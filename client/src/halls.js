// The great houses of a town, built here from their measures (no model files), and two things of the fields:
//   townhall  22 x 14 m, walls 0.6, door 2.4 m in the middle of the front, eaves 7 m: a stone ground storey, a timber-
//             framed upper wall, a steep slate roof with a bell turret; inside one hall open to the roof: the clerk's
//             counter, the plan table with the town's plan on it, shelves of ledgers, benches, a chandelier, wall lamps
//   guild     18 x 12 m, door 2.0 m, eaves 6 m: a boarded timber hall on a stone footing under thatch, a stone chimney
//             with a hearth, the notice board, long tables, a weapon rack, the guild master's counter, a hanging sign
//   stables   16 x 8 m, the front open, eaves 3.5 m: six boxes with half doors, hay, troughs, a tack wall
//   windmill  a tower mill (a prop): 3 m wide at the foot, 11 m to the cap, four lattice sails with cloth
//   rail_fence  a low post-and-rail fence round a field (a prop with a rect)
//   cathedral 44 x 30 m on a podium (the hall's `podium` {rect, top} and `stair` {rect, from, to}, rects in the place's
//             frame, the stair rising to -z): two west towers with spires, a nave with clerestory under a steep lead
//             roof, aisles with buttresses and flying buttresses, an apse, a rose window, the portal's doors shut;
//             seen from outside only (what one walks on, the podium and the stair, is the place's floors and solids)
// A hall's own frame: the origin in its middle on the ground, x along its length, the front with the door at -z (as a
// house's). The place's file gives where it stands ({id, kind, c: [x, z], deg}); its walls are solids of the file
// (the bake writes them from the same measures); what stands inside stops one by solids made here (as ship.js does).
// Nothing here moves of itself: the mill's sails turn with the wind (wind.js: its strength, and the cap slowly faces
// it), the guild's sign swings in the gusts, the hearth burns.

import * as THREE from 'three';
import { boxG, prismG, cylG, latheG, discG, stoneG, rng, kit, halo, row, tinted, K, flameMaterial } from './build.js';
import { wind } from './wind.js';

const RAD = Math.PI / 180;
const HALLS = {
  townhall: { w: 22, d: 14, t: 0.6, door: 2.4, eaves: 7 },
  guild: { w: 18, d: 12, t: 0.5, door: 2.0, eaves: 6 },
  stables: { w: 16, d: 8, t: 0.3, door: 0, eaves: 3.5 },
  cathedral: { w: 44, d: 30, t: 1.2, door: 5, eaves: 22 },
};
/** how much ground a hall covers: [half width, half depth] (nothing grows there) */
export const hallGround = kind => { const h = HALLS[kind]; return h ? [h.w / 2 + 0.6, h.d / 2 + 0.6] : null; };

// ---- shapes ---------------------------------------------------------------------------------------------------------
/** a gable: a triangle w wide (along z), h high, t thick (along x), its base on y = 0 */
function gableG(w, h, t, m) {
  const k = K(m), a = [-w / 2, 0], b = [w / 2, 0], c = [0, h], P = [], U = [];
  const tri = (x, p, q, r) => { for (const v of [p, q, r]) { P.push(x, v[1], v[0]); U.push(v[0] * k, v[1] * k); } };
  tri(t / 2, a, c, b); tri(-t / 2, a, b, c);                                  // the two faces (+x looks out along +x)
  const quad = (p, q) => {                                                    // an edge, as a band t wide
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) * k;
    const A = [-t / 2, p[1], p[0]], B = [t / 2, p[1], p[0]], C = [t / 2, q[1], q[0]], D = [-t / 2, q[1], q[0]];
    for (const [v, u] of [[A, [0, 0]], [B, [t * k, 0]], [C, [t * k, len]], [A, [0, 0]], [C, [t * k, len]], [D, [0, len]]]) { P.push(...v); U.push(...u); }
  };
  quad(c, a); quad(b, c); quad(a, b);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeVertexNormals();
  return g;
}
/** a ring (a chandelier's, a bridle's) */
function ringG(r, tube, m, seg = 20) {
  const g = new THREE.TorusGeometry(r, tube, 5, seg), uv = g.attributes.uv, k = K(m);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r * k, uv.getY(i) * Math.PI * 2 * tube * k);
  return g;
}

/**
 * A wall with openings. along: 'x' (it runs along x at z = c) or 'z' (along z at x = c); from a0 to a1, y0 to y1,
 * t thick; holes: [{a, b, lo, hi}] along it (the wall is left out there between lo and hi).
 */
function wall(k, m, along, c, t, a0, a1, y0, y1, holes = []) {
  const seg = (p, q, lo, hi) => {
    if (q - p < 0.01 || hi - lo < 0.01) return;
    if (along === 'x') k.box(q - p, hi - lo, t, m, (p + q) / 2, (lo + hi) / 2, c);
    else k.box(t, hi - lo, q - p, m, c, (lo + hi) / 2, (p + q) / 2);
  };
  let a = a0;
  for (const h of [...holes].sort((p, q) => p.a - q.a)) {
    seg(a, h.a, y0, y1); seg(h.a, h.b, y0, Math.max(y0, h.lo)); seg(h.a, h.b, Math.min(y1, h.hi), y1); a = h.b;
  }
  seg(a, a1, y0, y1);
}
/**
 * a window in such a wall: a timber frame in the opening (head and sill rail from side to side, the stiles between
 * them), a cross of bars between those (the upright one whole, the level one in two), four panes between frame and
 * bars (their own kit: they glow at night). No part runs into another.
 */
function windowIn(k, kg, M, glass, along, c, t, mid, lo, hi, w) {
  const f = 0.09, d = t + 0.06, h = hi - lo, yc = (lo + hi) / 2, b = 0.05, pw = (w - 2 * f - b) / 2, ph = (h - 2 * f - b) / 2;
  const put = (kk, m, wa, hh, dd, a, y) => (along === 'x' ? kk.box(wa, hh, dd, m, a, y, c) : kk.box(dd, hh, wa, m, c, y, a));
  put(k, M.timber, w, f, d, mid, lo + f / 2); put(k, M.timber, w, f, d, mid, hi - f / 2);
  for (const s of [-1, 1]) put(k, M.timber, f, h - 2 * f, d, mid + s * (w / 2 - f / 2), yc);
  put(k, M.timber, b, h - 2 * f, 0.07, mid, yc);
  for (const s of [-1, 1]) put(k, M.timber, pw, b, 0.07, mid + s * (b / 2 + pw / 2), yc);
  for (const s of [-1, 1]) for (const u of [-1, 1]) put(kg, glass, pw, ph, 0.03, mid + s * (b / 2 + pw / 2), yc + u * (b / 2 + ph / 2));
  put(k, M.stone, w + 0.3, 0.08, t + 0.24, mid, lo - 0.04);                   // the sill
}
/**
 * a roof over a hall w long (x), d deep (z), from the eaves up at pitch p: one body from eave over the ridge to eave
 * (two slabs would lie in each other at the ridge), the eaves cut square to the slope; returns the ridge's height
 */
function roof(k, m, w, d, eaves, pitch, over = 0.6, thick = 0.24, endOver = 0.5) {
  const run = d / 2 + over, rise = Math.tan(pitch), yLow = eaves - over * rise, ridge = eaves + d / 2 * rise;
  const c = Math.cos(pitch), s = Math.sin(pitch), h = thick / 2, ex = run + 0.05 * c, ey = yLow + h - 0.05 * s, mid = yLow + h + run * rise, v = h / c;
  const pts = [[-ex + s * h, ey - c * h], [0, mid - v], [ex - s * h, ey - c * h], [ex + s * h, ey + c * h], [0, mid + v], [-ex - s * h, ey + c * h]];
  k.put(prismG(pts, w + 2 * endOver, m), m, 0, 0, 0, 0, Math.PI / 2, 0);
  return ridge;
}
/** a table: top w x d at height h on four legs (and a stretcher) */
function table(k, M, x, z, w, d, h = 0.78, ry = 0) {
  k.frame(x, 0, z, ry, () => {
    k.box(w, 0.07, d, M.planks, 0, h - 0.035, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(0.1, h - 0.07, 0.1, M.timber, sx * (w / 2 - 0.14), (h - 0.07) / 2, sz * (d / 2 - 0.12));
    k.box(w - 0.3, 0.07, 0.07, M.timber, 0, 0.22, 0);
  });
}
/** a bench w long: a board on two trestle ends */
function bench(k, M, x, z, w, ry = 0, back = false) {
  k.frame(x, 0, z, ry, () => {
    k.box(w, 0.06, 0.36, M.planks, 0, 0.47, 0);
    for (const s of [-1, 1]) k.box(0.07, 0.44, 0.32, M.timber, s * (w / 2 - 0.2), 0.22, 0);
    k.box(w - 0.4, 0.06, 0.06, M.timber, 0, 0.2, 0);
    if (back) { k.box(w, 0.3, 0.05, M.planks, 0, 0.85, 0.19); for (const s of [-1, 1]) k.box(0.06, 0.6, 0.06, M.timber, s * (w / 2 - 0.05), 0.72, 0.19); }
  });
}
/** a counter: a boarded front, a thick top, a shelf behind */
function counter(k, M, x, z, w, ry = 0) {
  k.frame(x, 0, z, ry, () => {
    k.box(w, 1.0, 0.08, M.planks, 0, 0.5, -0.3);
    for (const s of [-1, 1]) k.box(0.08, 1.0, 0.62, M.planks, s * (w / 2 - 0.04), 0.5, 0);
    k.box(w + 0.16, 0.08, 0.8, M.timber, 0, 1.04, 0);
    k.box(w - 0.16, 0.05, 0.5, M.planks, 0, 0.5, 0.04);
    for (let i = 1; i < Math.round(w / 1.2); i++) k.box(0.06, 1.0, 0.1, M.timber, -w / 2 + i * w / Math.round(w / 1.2), 0.5, -0.33);
  });
}
/** a lantern's body about (0, 0, 0) of the frame: iron, and its glass in kg */
function lanternBody(k, kg, M, glassM, s = 1) {
  k.cyl(0.11 * s, 0.13 * s, 0.04 * s, M.iron, 6, 0, -0.2 * s, 0); k.cyl(0.14 * s, 0.03 * s, 0.12 * s, M.iron, 6, 0, 0.24 * s, 0);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; k.cyl(0.01, 0.01, 0.38 * s, M.iron, 4, Math.sin(a) * 0.11 * s, 0, Math.cos(a) * 0.11 * s); }
  kg.cyl(0.095 * s, 0.095 * s, 0.34 * s, glassM, 6, 0, 0, 0);
}

// ---- textures drawn here (none where there is no canvas: a plain colour then) -------------------------------------
function canvasMaterial(w, h, draw, fallback) {
  try {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });   // (painted on a board or lying on a table: drawn as on it at every distance)
  } catch (e) { return new THREE.MeshStandardMaterial({ color: fallback, roughness: 1 }); }
}
/** the town's plan as the place's file has it: wall, streets, plots, squares, the fountain; on parchment */
function planMaterial(p) {
  return canvasMaterial(768, 512, (g, W, H) => {
    g.fillStyle = '#d9c79a'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${90 + (i * 37) % 60},${70 + (i * 17) % 40},30,0.05)`; g.fillRect((i * 193) % W, (i * 71) % H, 3 + (i % 5), 2 + (i % 3)); }
    const pts = [];
    for (const q of (p.wall && p.wall.points) || []) pts.push(q);
    for (const w of Array.isArray(p.walls) ? p.walls : []) for (const q of w.points || []) pts.push(q);
    for (const s of p.streets || []) for (const q of s.pts || []) pts.push(q);
    for (const pl of p.plots || []) if (pl.c) pts.push(pl.c);
    g.strokeStyle = '#3a2a16'; g.lineWidth = 3; g.strokeRect(10, 10, W - 20, H - 20);
    if (!pts.length) { g.fillStyle = '#3a2a16'; g.font = '28px Georgia, serif'; g.textAlign = 'center'; g.fillText(String(p.name || p.title || 'The town'), W / 2, H / 2); return; }
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const s = Math.min((W - 60) / Math.max(1, x1 - x0), (H - 60) / Math.max(1, z1 - z0));
    const X = x => W / 2 + (x - (x0 + x1) / 2) * s, Z = z => H / 2 + (z - (z0 + z1) / 2) * s;
    for (const st of p.streets || []) {
      const q = st.pts || []; if (q.length < 2) continue;
      g.strokeStyle = st.kind === 'main' ? '#8a744a' : '#a08a5c'; g.lineWidth = Math.max(1, (st.width || 5) * s); g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(X(q[0][0]), Z(q[0][1])); for (const v of q.slice(1)) g.lineTo(X(v[0]), Z(v[1])); g.stroke();
    }
    for (const sq of p.squares || []) if (sq.at) { g.fillStyle = '#a08a5c'; g.beginPath(); g.arc(X(sq.at[0]), Z(sq.at[1]), (sq.r || 10) * s, 0, 7); g.fill(); }
    const tint = { home: 'rgba(120,70,40,0.28)', shop: 'rgba(170,120,30,0.32)', workshop: 'rgba(60,80,110,0.3)', noble: 'rgba(110,60,130,0.3)', large: 'rgba(90,110,50,0.3)' };
    for (const pl of p.plots || []) {
      if (!pl.c) continue;
      g.save(); g.translate(X(pl.c[0]), Z(pl.c[1])); g.rotate(-(pl.deg || 0) * RAD);
      const w = (pl.w || 8) * s, d = (pl.d || 12) * s;
      g.fillStyle = tint[pl.kind] || tint.home; g.fillRect(-w / 2, -d / 2, w, d); g.strokeStyle = '#3a2a16'; g.lineWidth = 0.7; g.strokeRect(-w / 2, -d / 2, w, d);
      g.restore();
    }
    for (const h of p.halls || []) {
      const m = HALLS[h.kind]; if (!m || !h.c) continue;
      g.save(); g.translate(X(h.c[0]), Z(h.c[1])); g.rotate(-(h.deg || 0) * RAD); g.fillStyle = '#5a2418'; g.fillRect(-m.w * s / 2, -m.d * s / 2, m.w * s, m.d * s); g.restore();
    }
    if (p.fountain && p.fountain.at) { g.fillStyle = '#3c6a86'; g.beginPath(); g.arc(X(p.fountain.at[0]), Z(p.fountain.at[1]), Math.max(2.5, (p.fountain.r || 6) * s), 0, 7); g.fill(); }
    const wp = (p.wall && p.wall.points) || [];
    if (wp.length > 2) {
      g.strokeStyle = '#2a1d10'; g.lineWidth = Math.max(2.5, (p.wall.thick || 3) * s); g.lineJoin = 'miter';
      g.beginPath(); g.moveTo(X(wp[0][0]), Z(wp[0][1])); for (const v of wp.slice(1)) g.lineTo(X(v[0]), Z(v[1])); g.closePath(); g.stroke();
      for (const t of p.wall.towers || []) if (t.at) { g.fillStyle = '#2a1d10'; g.beginPath(); g.arc(X(t.at[0]), Z(t.at[1]), Math.max(3, (t.r || 4.5) * s), 0, 7); g.fill(); }
      for (const gt of p.wall.gates || []) if (gt.at) { g.fillStyle = '#d9c79a'; g.beginPath(); g.arc(X(gt.at[0]), Z(gt.at[1]), Math.max(2.5, (gt.width || 6) * s * 0.6), 0, 7); g.fill(); }
    }
    for (const w of Array.isArray(p.walls) ? p.walls : []) {
      const q = w.points || []; if (q.length < 2) continue;
      g.strokeStyle = '#2a1d10'; g.lineWidth = Math.max(2, (w.thick || 2.5) * s); g.lineJoin = 'miter';
      g.beginPath(); g.moveTo(X(q[0][0]), Z(q[0][1])); for (const v of q.slice(1)) g.lineTo(X(v[0]), Z(v[1])); g.stroke();
      for (const tw of w.towers || []) if (tw.at) { g.fillStyle = '#2a1d10'; g.beginPath(); g.arc(X(tw.at[0]), Z(tw.at[1]), Math.max(2.5, (tw.r || 4) * s), 0, 7); g.fill(); }
    }
    g.fillStyle = '#2a1d10'; g.font = 'italic 26px Georgia, serif'; g.textAlign = 'left'; g.fillText(String(p.name || p.title || ''), 24, 42);
    g.save(); g.translate(W - 46, H - 50); g.strokeStyle = '#2a1d10'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 18); g.lineTo(0, -18); g.moveTo(-6, -10); g.lineTo(0, -18); g.lineTo(6, -10); g.stroke(); g.font = '14px Georgia, serif'; g.textAlign = 'center'; g.fillText('N', 0, -22); g.restore();
  }, 0xd9c79a);
}
/** the guild's sign: crossed swords over a shield, painted on boards */
function signMaterial() {
  return canvasMaterial(256, 192, (g, W, H) => {
    g.fillStyle = '#5a3a1e'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, i * H / 5 - 1, W, 2); }
    g.strokeStyle = '#e2c26a'; g.lineWidth = 6; g.strokeRect(8, 8, W - 16, H - 16);
    g.lineCap = 'round'; g.lineWidth = 9; g.strokeStyle = '#d8d8d2';
    g.beginPath(); g.moveTo(60, 150); g.lineTo(196, 40); g.moveTo(196, 150); g.lineTo(60, 40); g.stroke();
    g.lineWidth = 7; g.strokeStyle = '#8a6a2a';
    g.beginPath(); g.moveTo(66, 122); g.lineTo(94, 150); g.moveTo(190, 122); g.lineTo(162, 150); g.stroke();
    g.fillStyle = '#7a1e1a'; g.beginPath(); g.moveTo(98, 62); g.lineTo(158, 62); g.lineTo(158, 104); g.quadraticCurveTo(128, 146, 128, 146); g.quadraticCurveTo(98, 104, 98, 104); g.closePath(); g.fill();
    g.strokeStyle = '#e2c26a'; g.lineWidth = 4; g.stroke();
  }, 0x5a3a1e);
}

// ---- what all halls share -------------------------------------------------------------------------------------------
function hallKit(def, kind, M, lights, ground, ox, oz) {
  const m = HALLS[kind], cx = ox + def.c[0], cz = oz + def.c[1], deg = def.deg || 0, a = deg * RAD, co = Math.cos(a), si = Math.sin(a);
  const group = new THREE.Group(); group.position.set(cx, ground.height(cx, cz), cz); group.rotation.y = a;
  const solids = [];
  /** a thing inside that stops one: its box in the hall's frame (hx, hz: halves; h: its height) */
  const solid = (x, z, hx, hz, h = 1.1, turn = 0) => solids.push([cx + x * co + z * si, cz - x * si + z * co, hx, hz, deg + turn, h]);
  const world = (x, y, z) => new THREE.Vector3(cx + x * co + z * si, group.position.y + y, cz - x * si + z * co);
  const glass = new THREE.MeshStandardMaterial({ color: 0x1c2a30, roughness: 0.25, metalness: 0.2, emissive: 0xffa850, emissiveIntensity: 0 });
  const lampGlass = new THREE.MeshStandardMaterial({ color: 0x3a2a14, roughness: 0.3, emissive: 0xffb050, emissiveIntensity: 0 });
  lights.push({ kind: 'window', sleeps: kind !== 'guild', mat: glass, matBase: 1.2, halos: [], rows: [] });
  /** a lamp that gives light: at (x, y, z) of the hall's frame */
  const lamp = (x, y, z, I, range, haloSize = 1.8) => {
    const l = new THREE.PointLight(0xffb050, 0, range, 2); l.position.set(x, y, z); group.add(l);
    const hl = halo(haloSize, 0xffb050, 0.5); hl.sp.position.set(x, y, z); group.add(hl.sp);
    const src = { kind: 'lamp', light: l, lightBase: I, mat: lampGlass, matBase: 1.8, halos: [hl], rows: [row(l, range, 0xffb050, I)] };
    lights.push(src); return src;
  };
  /** lamps that only glow (their light is the hall's one lamp's): halos at these points */
  const glows = pts => {
    const src = { kind: 'lamp', mat: null, matBase: 0, halos: [], rows: [] };
    for (const [x, y, z] of pts) { const hl = halo(1.1, 0xffb050, 0.4); hl.sp.position.set(x, y, z); group.add(hl.sp); src.halos.push(hl); }
    lights.push(src);
  };
  return { m, cx, cz, deg, group, solids, solid, world, glass, lampGlass, lamp, glows, tickers: [] };
}

// ---- the town hall --------------------------------------------------------------------------------------------------
function townhall(def, p, ox, oz, M, lights, ground) {
  const H = hallKit(def, 'townhall', M, lights, ground, ox, oz), { m, group, solid } = H;
  const hx = m.w / 2, hz = m.d / 2, T = m.t, E = m.eaves, S = 3.7, PITCH = 48 * RAD;
  const R = rng(2201), k = kit(), kg = kit();
  const slate = tinted(M.stone, new THREE.Color(0.42, 0.44, 0.5), { roughness: 0.85 });
  const ash = tinted(M.stone, new THREE.Color(1.55, 1.5, 1.42));                       // dressed stone: quoins, steps, sills
  const brass = new THREE.MeshStandardMaterial({ color: 0xa8842e, roughness: 0.4, metalness: 0.7 });
  const wax = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.8 });
  const books = [tinted(M.sack, new THREE.Color(0.7, 0.22, 0.16)), tinted(M.sack, new THREE.Color(0.2, 0.34, 0.24)), tinted(M.sack, new THREE.Color(0.3, 0.24, 0.42)), tinted(M.sack, new THREE.Color(0.85, 0.66, 0.36))];

  // the floor (flagstones a hand above the ground), a broad stone apron and a shallow step before the door
  k.box(m.w - 2 * T, 0.06, m.d - 2 * T, ash, 0, 0.0, 0);
  k.box(5.2, 0.06, 2.2, ash, 0, 0.0, -hz - 1.1); k.box(3.6, 0.05, 0.9, ash, 0, 0.055, -hz - 0.45);   // (the step lies on the apron)
  // ---- the stone storey: walls with the door and tall windows
  const dw = m.door / 2, DH = 3.0, lowF = [-7.6, -3.9, 3.9, 7.6], WLO = 1.1, WHI = 3.0, WW = 1.2;
  // (the doorway is left wide and high enough for its surround: the jambs and the lintel stand in the wall, not in its stone)
  const holesF = [{ a: -dw - 0.3, b: dw + 0.3, lo: 0, hi: DH + 0.36 }, ...lowF.map(x => ({ a: x - WW / 2, b: x + WW / 2, lo: WLO, hi: WHI }))];
  wall(k, M.stone, 'x', -hz + T / 2, T, -hx, hx, 0, S, holesF);
  wall(k, M.stone, 'x', hz - T / 2, T, -hx, hx, 0, S, []);
  for (const s of [-1, 1]) wall(k, M.stone, 'z', s * (hx - T / 2), T, -hz + T, hz - T, 0, S, [{ a: -WW / 2, b: WW / 2, lo: WLO, hi: WHI }]);
  for (const x of lowF) windowIn(k, kg, M, H.glass, 'x', -hz + T / 2, T, x, WLO, WHI, WW);
  for (const s of [-1, 1]) windowIn(k, kg, M, H.glass, 'z', s * (hx - T / 2), T, 0, WLO, WHI, WW);
  // quoins at the corners, a plinth, a string course under the upper storey
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i < 6; i++)
    k.box(i % 2 ? 0.9 : 0.6, 0.5, i % 2 ? 0.6 : 0.9, ash, sx * (hx - (i % 2 ? 0.42 : 0.27)) + sx * 0.04, 0.3 + i * 0.6, sz * (hz - (i % 2 ? 0.27 : 0.42)) + sz * 0.04);
  // (the string course: a band on the walls' top all round, a hand proud outside and a finger inside; the hall is open above it)
  for (const sz of [-1, 1]) k.box(m.w + 0.3, 0.16, T + 0.19, ash, 0, S + 0.02, sz * (hz - T / 2 + 0.055));
  for (const sx of [-1, 1]) k.box(T + 0.19, 0.16, m.d - 2 * T - 0.08, ash, sx * (hx - T / 2 + 0.055), S + 0.02, 0);
  // the door: a dressed surround, a heavy lintel, two leaves stood open into the hall
  for (const s of [-1, 1]) k.box(0.3, DH, T + 0.16, ash, s * (dw + 0.15), DH / 2, -hz + T / 2);
  k.box(m.door + 0.9, 0.36, T + 0.2, ash, 0, DH + 0.18, -hz + T / 2);
  for (const s of [-1, 1]) k.frame(s * dw, 0, -hz + T, s * 100 * RAD, () => {
    k.box(dw, DH - 0.06, 0.08, M.planks, -s * dw / 2, DH / 2, 0.04);
    for (const y of [0.5, 1.5, 2.5]) k.box(dw - 0.06, 0.07, 0.03, M.iron, -s * dw / 2, y, 0.095);
  });
  // ---- the upper storey: plaster panels in a timber frame (seen from both sides), windows between the posts
  // (its frame stands 7 cm proud of the plaster on both sides: sill and head plate from corner to corner, the posts
  // between them, a square one at each corner, one between every two windows; braces and struts half as proud. Parts
  // butt, or their faces lie 3 cm and more apart.)
  const U0 = S + 0.1, t2 = 0.42, PF = t2 + 0.14, upX = [-8.4, -4.2, 0, 4.2, 8.4], ULO = 4.5, UHI = 6.3, UW = 1.1;
  const uh = upX.map(x => ({ a: x - UW / 2, b: x + UW / 2, lo: ULO, hi: UHI }));
  for (const sz of [-1, 1]) {
    const c = sz * (hz - t2 / 2);
    wall(k, M.plaster, 'x', c, t2, -hx, hx, U0 + 0.22, E - 0.22, uh);   // (between sill and head plate)
    for (const x of upX) windowIn(k, kg, M, H.glass, 'x', c, t2, x, ULO, UHI, UW);
    for (const x of [-6.3, -2.1, 2.1, 6.3]) k.box(0.2, E - U0 - 0.44, PF, M.timber, x, (U0 + E) / 2, c);
    for (const sx of [-1, 1]) k.box(PF, E - U0 - 0.44, PF, M.timber, sx * (hx - t2 / 2), (U0 + E) / 2, c);
    k.box(m.w + 0.14, 0.22, PF, M.timber, 0, U0 + 0.11, c); k.box(m.w + 0.14, 0.22, PF, M.timber, 0, E - 0.11, c);
    for (const sx of [-1, 1]) k.box(2.9, 0.16, t2 + 0.07, M.timber, sx * (hx - 1.2), (U0 + E) / 2, c, 0, 0, sx * 1.0);   // braces at the corners
  }
  const uz = [-3.2, 3.2].map(z => ({ a: z - UW / 2, b: z + UW / 2, lo: ULO, hi: UHI }));
  for (const sx of [-1, 1]) {
    const c = sx * (hx - t2 / 2);
    wall(k, M.plaster, 'z', c, t2, -hz + t2, hz - t2, U0 + 0.22, E - 0.22, uz);
    for (const h of uz) windowIn(k, kg, M, H.glass, 'z', c, t2, (h.a + h.b) / 2, ULO, UHI, UW);
    for (let i = 1; i < 6; i++) { const z = -hz + i * m.d / 6; k.box(PF, E - U0 - 0.44, 0.2, M.timber, c, (U0 + E) / 2, z); }
    for (const y of [U0 + 0.11, E - 0.11]) k.box(PF, 0.22, m.d - 2 * t2 - 0.14, M.timber, c, y, 0);   // (between the long walls' plates)
    // the gable above: plaster, its frame, a round light under the ridge
    const gh = hz * Math.tan(PITCH);
    k.put(gableG(m.d, gh, t2, M.plaster), M.plaster, c, E, 0);
    k.box(PF, gh - 0.3, 0.22, M.timber, c, E + (gh - 0.3) / 2, 0);
    for (const s of [-1, 1]) {
      k.box(PF, gh * 0.48, 0.18, M.timber, c, E + gh * 0.24, s * hz * 0.5); k.box(t2 + 0.07, 0.16, hz * 0.62, M.timber, c, E + gh * 0.36, s * hz * 0.27, s * 0.55, 0, 0);
      k.box(PF, 0.2, m.d * 0.25 - 0.11, M.timber, c, E + gh * 0.5, s * (0.11 + (m.d * 0.25 - 0.11) / 2));   // the collar: a half on either side of the king post
    }
  }
  // ---- the roof: slate on two slabs, tie beams, king posts and struts, purlins, a ridge board
  const ridge = roof(k, slate, m.w, m.d, E, PITCH, 0.6, 0.26, 0.55);
  k.box(m.w + 1.2, 0.2, 0.5, slate, 0, ridge + 0.2, 0);
  for (const x of [-8.8, -4.4, 0, 4.4, 8.8]) {
    k.box(0.3, 0.3, m.d - 0.3, M.timber, x, E + 0.02, 0);
    k.box(0.24, ridge - E - 0.5, 0.24, M.timber, x, (E + ridge - 0.5) / 2 + 0.1, 0);
    for (const s of [-1, 1]) k.box(0.18, 0.18, 4.4, M.timber, x, E + 2.0, s * 2.1, s * 0.82, 0, 0);
  }
  for (const s of [-1, 1]) for (const f of [0.36, 0.7]) k.log(0.11, M.timber, -hx + 0.2, E + (hz * (1 - f)) * Math.tan(PITCH) - 0.2, s * hz * f, hx - 0.2, E + (hz * (1 - f)) * Math.tan(PITCH) - 0.2, s * hz * f, 7);
  // ---- the bell turret astride the ridge: four posts, a little roof, the bell
  const ty = ridge + 0.1;
  k.box(1.9, 0.5, 1.9, M.timber, 0, ty + 0.05, 0);
  // (the posts end under the head rails, two of those lie on them from post to post, two between; the middle rails
  // stand between the posts; the little roof sits on the head rails)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.16, 1.78, 0.16, M.timber, sx * 0.72, ty + 1.14, sz * 0.72);
  for (const s of [-1, 1]) { k.box(1.6, 0.14, 0.16, M.timber, 0, ty + 2.1, s * 0.72); k.box(0.16, 0.14, 1.28, M.timber, s * 0.72, ty + 2.1, 0); k.box(1.28, 0.1, 0.1, M.timber, 0, ty + 0.95, s * 0.72); k.box(0.1, 0.1, 1.28, M.timber, s * 0.72, ty + 0.95, 0); }
  k.put(cylG(1.4, 0.03, 1.9, slate, 4), slate, 0, ty + 3.12, 0, 0, Math.PI / 4, 0);
  k.cyl(0.03, 0.03, 0.9, M.iron, 5, 0, ty + 4.4, 0); k.put(new THREE.SphereGeometry(0.1, 8, 6), brass, 0, ty + 4.9, 0);
  k.box(0.1, 0.1, 1.5, M.timber, 0, ty + 1.98, 0);   // (the bell's beam, under the head rails)
  k.put(latheG([[0.4, 0], [0.36, 0.08], [0.24, 0.34], [0.2, 0.52], [0.1, 0.6], [0.03, 0.62]], brass, 14, 0.03), brass, 0, ty + 1.25, 0);
  k.cyl(0.015, 0.015, 0.5, M.iron, 4, 0, ty + 1.3, 0); k.put(new THREE.SphereGeometry(0.06, 6, 5), M.iron, 0, ty + 1.07, 0);

  // ---- inside --------------------------------------------------------------------------------------------------
  // the clerk's counter along the back on the right, ledgers and an inkstand on it
  counter(k, M, 6.2, 3.4, 6.0, 0); solid(6.2, 3.4, 3.1, 0.42, 1.1);
  for (let i = 0; i < 4; i++) { const bm = books[i % 4]; k.box(0.34, 0.07 + 0.02 * (i % 2), 0.26, bm, 4.2 + i * 0.5, 1.12 + i * 0.0, 3.5, 0, R(-0.3, 0.3), 0); }
  k.cyl(0.05, 0.04, 0.07, M.iron, 8, 8.3, 1.115, 3.3); k.cyl(0.008, 0.004, 0.3, wax, 4, 8.33, 1.28, 3.3, 0.25, 0, -0.2);
  k.box(0.5, 0.012, 0.36, wax, 7.4, 1.09, 3.42, 0, 0.12, 0);
  // the plan table in the left half, the town's plan spread on it, weights at its corners
  table(k, M, -4.2, -0.2, 3.6, 2.4, 0.92); solid(-4.2, -0.2, 1.8, 1.2, 1.0);
  const plan = planMaterial(p), pg = new THREE.PlaneGeometry(3.2, 2.13); pg.rotateX(-Math.PI / 2);
  const planMesh = new THREE.Mesh(pg, plan); planMesh.position.set(-4.2, 0.935, -0.2); planMesh.receiveShadow = true; group.add(planMesh);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.put(stoneG(0.07, M.stone), M.stone, -4.2 + sx * 1.5, 0.96, -0.2 + sz * 0.96, R(0, 3), R(0, 3), 0, 1, 0.6, 1);
  // shelves of ledgers along the back wall on the left
  for (let u = 0; u < 4; u++) {
    const x = -9.3 + u * 2.7;
    k.frame(x, 0, hz - T - 0.21, 0, () => {
      for (const s of [-1, 1]) k.box(0.06, 2.5, 0.4, M.timber, s * 1.27, 1.25, 0);
      k.box(2.6, 2.5, 0.03, M.planks, 0, 1.25, 0.19);
      for (let j = 0; j < 5; j++) {
        k.box(2.5, 0.05, 0.38, M.planks, 0, 0.1 + j * 0.58, 0);
        if (j === 4) continue;
        let bx = -1.18;
        while (bx < 1.05) { const w = R(0.05, 0.11), h = R(0.3, 0.46); if (R() < 0.85) k.box(w, h, R(0.24, 0.3), books[Math.floor(R(0, 4))], bx + w / 2, 0.125 + j * 0.58 + h / 2, -0.02, 0, 0, R() < 0.12 ? 0.2 : 0); bx += w + 0.008; }
      }
    });
    solid(x, hz - T - 0.21, 1.33, 0.22, 2.5);
  }
  // benches for those who wait: along the left wall and by the door
  bench(k, M, -hx + T + 0.3, -3.6, 2.6, Math.PI / 2, true); solid(-hx + T + 0.3, -3.6, 0.26, 1.3, 0.9);
  bench(k, M, -hx + T + 0.3, 2.6, 2.6, Math.PI / 2, true); solid(-hx + T + 0.3, 2.6, 0.26, 1.3, 0.9);
  bench(k, M, 6.5, -hz + T + 0.3, 2.6, Math.PI, true); solid(6.5, -hz + T + 0.3, 1.3, 0.26, 0.9);
  // the chandelier: an iron ring of candles on a chain from the middle tie beam
  const cy = 4.7;
  k.cyl(0.012, 0.012, E - cy - 0.2, M.iron, 4, 0, (E + cy) / 2, 0);
  k.put(ringG(1.1, 0.035, M.iron, 24), M.iron, 0, cy, 0, Math.PI / 2, 0, 0);
  for (let i = 0; i < 4; i++) { const a2 = i * Math.PI / 2; k.log(0.012, M.iron, Math.cos(a2) * 1.1, cy, Math.sin(a2) * 1.1, 0, cy + 0.9, 0, 4); }
  const flames = [];
  for (let i = 0; i < 8; i++) {
    const a2 = i * Math.PI / 4 + 0.2, x = Math.cos(a2) * 1.1, z = Math.sin(a2) * 1.1;
    k.cyl(0.05, 0.06, 0.03, M.iron, 6, x, cy + 0.04, z); k.cyl(0.022, 0.022, 0.16, wax, 6, x, cy + 0.13, z);
    kg.put(new THREE.SphereGeometry(0.028, 5, 4), H.lampGlass, x, cy + 0.24, z, 0, 0, 0, 1, 1.9, 1); flames.push([x, cy + 0.24, z]);
  }
  H.lamp(0, cy + 0.1, 0, 9, 18, 3.2);
  // wall lamps: lanterns on iron brackets between the windows (they glow; the chandelier lights the hall)
  const wl = [[-5.8, 2.5, -hz + T + 0.32], [5.8, 2.5, -hz + T + 0.32], [-hx + T + 0.32, 2.5, -5.2], [hx - T - 0.32, 2.5, -4.4], [hx - T - 0.32, 2.5, 4.9], [-hx + T + 0.32, 2.5, 5.2]];
  for (const [x, y, z] of wl) {
    k.frame(x, y, z, 0, () => kg.frame(x, y, z, 0, () => lanternBody(k, kg, M, H.lampGlass, 1)));   // (its glass too: the glass has its own kit)
    const nx = Math.abs(x) > hx - 2 ? Math.sign(x) : 0, nz = nx ? 0 : Math.sign(z);
    k.log(0.014, M.iron, x, y + 0.3, z, x + nx * 0.3, y + 0.42, z + nz * 0.3, 4); k.cyl(0.01, 0.01, 0.1, M.iron, 4, x, y + 0.31, z);
  }
  H.glows(wl);

  group.add(k.build()); const gl = kg.build(false); group.add(gl);
  return H;
}

// ---- the adventurers' guild -----------------------------------------------------------------------------------------
function guild(def, p, ox, oz, M, lights, ground) {
  const H = hallKit(def, 'guild', M, lights, ground, ox, oz), { m, group, solid } = H;
  const hx = m.w / 2, hz = m.d / 2, T = m.t, E = m.eaves, PL = 0.9, PITCH = 45 * RAD;
  const R = rng(3307), k = kit(), kg = kit();
  const boards = tinted(M.planks, new THREE.Color(1.05, 0.86, 0.62)), paper = tinted(M.plaster, new THREE.Color(1.5, 1.42, 1.15), { roughness: 1 });
  const leather = tinted(M.sack, new THREE.Color(0.55, 0.33, 0.2)), steel = new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.45, metalness: 0.8 });
  const paint = [tinted(M.planks, new THREE.Color(1.3, 0.3, 0.22)), tinted(M.planks, new THREE.Color(0.3, 0.5, 0.95)), tinted(M.planks, new THREE.Color(0.35, 0.75, 0.35))];

  k.box(m.w - 2 * T, 0.06, m.d - 2 * T, M.planks, 0, 0.0, 0);
  k.box(3.4, 0.06, 1.6, M.stone, 0, 0.0, -hz - 0.8);
  // walls: a stone footing, upright boards above, posts and a middle rail; windows front and left
  const dw = m.door / 2, DH = 2.6, WLO = 1.4, WHI = 2.9, WW = 1.2, fx = [-5.6, 5.6];
  // (the doorway is left wide and high enough for its posts and lintel: they stand in the wall, not in its boards)
  const holesF = [{ a: -dw - 0.26, b: dw + 0.26, lo: 0, hi: DH + 0.3 }, ...fx.map(x => ({ a: x - WW / 2 - 0.26, b: x + WW / 2 + 0.26, lo: WLO, hi: WHI }))];   // (the posts beside a window stand in its hole)
  wall(k, M.stone, 'x', -hz + T / 2, T + 0.1, -hx - 0.05, hx + 0.05, 0, PL, [{ a: -dw - 0.26, b: dw + 0.26, lo: 0, hi: PL }]);
  wall(k, M.stone, 'x', hz - T / 2, T + 0.1, -hx - 0.05, hx + 0.05, 0, PL, []);
  for (const s of [-1, 1]) wall(k, M.stone, 'z', s * (hx - T / 2), T + 0.1, -hz + T + 0.05, hz - T - 0.05, 0, PL, []);   // (between the long footings)
  wall(k, boards, 'x', -hz + T / 2, T - 0.14, -hx, hx, PL, E - 0.24, holesF);   // (the boards end under the head plates)
  wall(k, boards, 'x', hz - T / 2, T - 0.14, -hx, hx, PL, E - 0.24, []);
  const lz = [-2.8, 2.8].map(z => ({ a: z - WW / 2, b: z + WW / 2, lo: WLO, hi: WHI }));
  wall(k, boards, 'z', -(hx - T / 2), T - 0.14, -hz + T - 0.07, hz - T + 0.07, PL, E - 0.24, lz.map(h => ({ ...h, a: h.a - 0.26, b: h.b + 0.26 })));
  wall(k, boards, 'z', hx - T / 2, T - 0.14, -hz + T - 0.07, hz - T + 0.07, PL, E - 0.24, [{ a: -1.0, b: 1.0, lo: PL, hi: 2.2 }]);   // (the hearth's mouth)
  for (const x of fx) windowIn(k, kg, M, H.glass, 'x', -hz + T / 2, T - 0.14, x, WLO, WHI, WW);
  for (const h of lz) windowIn(k, kg, M, H.glass, 'z', -(hx - T / 2), T - 0.14, (h.a + h.b) / 2, WLO, WHI, WW);
  // The frame: posts between the footing and the head plate, a square one at each corner, none in a window or in
  // the doorway (one on either side of a window instead); the head plates of the long walls from corner to corner,
  // the gable walls' between them; the middle rail 3 cm behind the posts' faces, ending in the corner posts. Parts
  // butt, or their faces lie 3 cm and more apart.
  const px = i => -hx + 0.13 + i * (m.w - 0.26) / 6, flank = WW / 2 + 0.13, ph = E - PL - 0.24, py = (PL + E - 0.24) / 2;
  for (const sz of [-1, 1]) {
    const c = sz * (hz - T / 2);
    for (const x of sz < 0 ? [fx[0] - flank, fx[0] + flank, px(2), px(4), fx[1] - flank, fx[1] + flank] : [1, 2, 3, 4, 5].map(px)) k.box(0.26, ph, T + 0.04, M.timber, x, py, c);
    for (const sx of [-1, 1]) k.box(T + 0.04, ph, T + 0.04, M.timber, sx * (hx - T / 2), py, c);
    k.box(m.w + 0.06, 0.24, T + 0.06, M.timber, 0, E - 0.12, c);
    for (const sx of [-1, 1]) { const a = sz < 0 ? dw + 0.26 : 0, b = hx - 0.3; k.box(b - a, 0.16, T - 0.02, M.timber, sx * (a + b) / 2, 3.3, c); }
  }
  for (const s of [-1, 1]) { k.box(0.26, DH, T + 0.08, M.timber, s * (dw + 0.13), DH / 2, -hz + T / 2); }   // (the door's posts, under the lintel)
  k.box(m.door + 0.7, 0.3, T + 0.1, M.timber, 0, DH + 0.15, -hz + T / 2);
  k.frame(-dw, 0, -hz + T, -105 * RAD, () => {                                   // the door, stood open into the hall
    k.box(m.door, DH - 0.05, 0.08, M.planks, m.door / 2, DH / 2, 0.04);
    for (const y of [0.45, 1.3, 2.15]) k.box(m.door - 0.1, 0.08, 0.03, M.iron, m.door / 2, y, 0.095);
  });
  const gh = hz * Math.tan(PITCH);
  for (const sx of [-1, 1]) {
    const c = sx * (hx - T / 2);
    const pz = i => -hz + 0.13 + i * (m.d - 0.26) / 4;   // (the left wall has the windows: posts beside them; the right one the hearth: none in its middle)
    for (const z of sx < 0 ? [lz[0].a - 0.13, lz[0].b + 0.13, 0, lz[1].a - 0.13, lz[1].b + 0.13] : [pz(1), pz(3)]) k.box(T + 0.04, ph, 0.26, M.timber, c, py, z);
    k.box(T + 0.06, 0.24, m.d - 2 * T - 0.06, M.timber, c, E - 0.12, 0);
    k.put(gableG(m.d, gh, T - 0.14, boards), boards, c, E, 0);
    for (const s of [-1, 1]) k.box(T - 0.06, 0.18, hz / Math.cos(PITCH), M.timber, c, E + gh * 0.5 - 0.12, s * hz * 0.5, s * PITCH, 0, 0);   // the verge rafters
    k.box(T, 0.2, m.d * 0.52, M.timber, c, E + gh * 0.48, 0);   // (the collar: 3 cm before the verge rafters it crosses)
  }
  // the roof: thatch, tie beams with king posts, purlins, a ridge roll
  const thick = 0.42, ridge = roof(k, M.thatch, m.w, m.d, E, PITCH, 0.7, thick, 0.6);
  k.put(cylG(0.4, 0.4, m.w + 1.3, M.thatch, 8), M.thatch, 0, ridge + 0.18, 0, 0, 0, Math.PI / 2);
  for (const x of [-6, -2, 2, 6]) {
    k.box(0.28, 0.28, m.d - 0.3, M.timber, x, E + 0.02, 0); k.box(0.22, ridge - E - 0.6, 0.22, M.timber, x, (E + ridge - 0.6) / 2 + 0.1, 0);
    for (const s of [-1, 1]) k.box(0.16, 0.16, 3.6, M.timber, x, E + 1.75, s * 1.8, s * 0.85, 0, 0);
  }
  for (const s of [-1, 1]) k.log(0.1, M.timber, -hx + 0.2, E + hz * 0.5 * Math.tan(PITCH) - 0.3, s * hz * 0.5, hx - 0.2, E + hz * 0.5 * Math.tan(PITCH) - 0.3, s * hz * 0.5, 7);
  // ---- the chimney on the right gable: a stone stack outside from the ground past the ridge, the hearth inside
  const X = hx, stackTop = ridge + 1.6;
  k.box(1.5, 4.2, 3.0, M.stone, X + 0.6, 2.1, 0); k.box(1.3, stackTop - 4.2, 1.5, M.stone, X + 0.6, 4.2 + (stackTop - 4.2) / 2, 0);
  for (const s of [-1, 1]) k.box(1.4, 0.9, 0.9, M.stone, X + 0.6, 4.4, s * 0.95, s * 0.7, 0, 0);       // the shoulders
  k.box(1.5, 0.16, 1.7, M.stone, X + 0.6, stackTop + 0.08, 0);
  for (const s of [-1, 1]) k.box(0.45, 2.2, 0.55, M.stone, X - T - 0.22, 1.1, s * 1.27);              // jambs
  k.box(0.6, 0.34, 3.5, M.stone, X - T - 0.26, 2.37, 0); k.box(0.7, 0.1, 3.8, M.timber, X - T - 0.3, 2.59, 0);   // lintel, mantel shelf
  k.box(0.5, E - 2.64, 2.6, M.stone, X - T - 0.2, 2.64 + (E - 2.64) / 2, 0);                         // the breast up to the tie
  k.box(1.5, 0.12, 2.9, M.stone, X - T - 0.3, 0.06, 0);                                               // the hearth stone
  k.box(1.1, 2.2, 0.1, M.dark, X + 0.0, 1.1, -1.0); k.box(1.1, 2.2, 0.1, M.dark, X + 0.0, 1.1, 1.0); k.box(0.1, 2.2, 2.0, M.dark, X + 0.5, 1.1, 0); k.box(1.1, 0.1, 2.0, M.dark, X, 2.2, 0);   // the fire's own recess, sooted
  for (let i = 0; i < 5; i++) { const z = -0.6 + i * 0.3; k.log(R(0.06, 0.08), M.char, X - 0.45, 0.2, z, X + 0.2, 0.2 + R(0, 0.25), z + R(-0.25, 0.25), 7, M.char); }
  for (const s of [-1, 1]) { k.box(0.6, 0.04, 0.04, M.iron, X - 0.2, 0.16, s * 0.45); for (const u of [-0.45, 0.05]) k.box(0.04, 0.16, 0.04, M.iron, X + u, 0.08, s * 0.45); }
  solid(X - T - 0.3, 0, 0.5, 1.6, 2.6);
  solid(X + 0.62, 0, 0.78, 1.55, 4.2);                                                              // the stack outside the wall
  // the fire: crossed flames, embers, its light (it burns always)
  const ember = new THREE.MeshStandardMaterial({ color: 0x150804, emissive: 0xff5a14, emissiveIntensity: 2, roughness: 1 });
  const ek = kit(); for (let i = 0; i < 12; i++) ek.put(stoneG(R(0.04, 0.07), M.stone), ember, X - 0.15 + R(-0.3, 0.3), 0.15, R(-0.55, 0.55), R(0, 3), R(0, 3), 0, 1, 0.6, 1);
  group.add(ek.build(false));
  const fmats = [];
  for (const [sz2, hgt, sd] of [[1.3, 1.25, 0.21], [0.8, 0.85, 0.63]]) {
    let fm = null; try { fm = flameMaterial(sd); } catch (e) { fm = null; }
    if (!fm) continue; fmats.push(fm);
    const planes = [0, 1].map(i => { const g = new THREE.PlaneGeometry(sz2, hgt); g.translate(0, hgt / 2, 0); g.rotateY(Math.PI / 2 + (i ? 0.7 : -0.7)); return g; });
    for (const g of planes) { const mesh = new THREE.Mesh(g, fm); mesh.position.set(X - 0.15, 0.2, 0); mesh.renderOrder = 5; group.add(mesh); }
  }
  const fl = new THREE.PointLight(0xff8a3a, 0, 15, 2); fl.position.set(X - 1.5, 1.2, 0); group.add(fl);
  const fh = halo(3.2, 0xff8a3a, 0.35); fh.sp.position.set(X - 0.4, 0.9, 0); group.add(fh.sp);
  lights.push({ kind: 'fire', always: true, light: fl, lightBase: 12, mat: ember, matBase: 2.0, halos: [fh], rows: [row(fl, 15, 0xff8a3a, 12)] });
  H.tickers.push(t => { for (const fm of fmats) if (fm.uniforms && fm.uniforms.uT) fm.uniforms.uT.value = t; });

  // ---- the notice board on the back wall: a framed board, papers pinned to it (three larger: the day's orders)
  const bx = -3.2, bz = hz - T - 0.02;
  k.box(4.0, 2.1, 0.05, boards, bx, 2.05, bz - 0.03);
  k.box(4.2, 0.12, 0.1, M.timber, bx, 3.14, bz - 0.06); k.box(4.2, 0.12, 0.1, M.timber, bx, 0.96, bz - 0.06);
  for (const s of [-1, 1]) k.box(0.12, 2.3, 0.1, M.timber, bx + s * 2.04, 2.05, bz - 0.06);
  k.box(4.5, 0.1, 0.5, M.thatch, bx, 3.3, bz - 0.25, 0.3, 0, 0);                                        // a little pent roof over it
  for (let i = 0; i < 3; i++) { k.box(0.56, 0.78, 0.012, paper, bx - 1.1 + i * 1.1, 2.35, bz - 0.07, 0, 0, R(-0.04, 0.04)); k.put(new THREE.SphereGeometry(0.022, 5, 4), paint[0], bx - 1.1 + i * 1.1, 2.69, bz - 0.085); }
  for (let i = 0; i < 9; i++) { const w = R(0.2, 0.34), h = R(0.24, 0.36); k.box(w, h, 0.01, paper, bx - 1.75 + i * 0.44 + R(-0.05, 0.05), 1.4 + R(-0.12, 0.2), bz - 0.065 - (i % 2) * 0.004, 0, 0, R(-0.12, 0.12)); }
  // long tables with benches in the left half
  for (const z of [-2.4, 1.6]) { table(k, M, -3.6, z, 5.0, 0.95); bench(k, M, -3.6, z - 0.78, 4.6); bench(k, M, -3.6, z + 0.78, 4.6); solid(-3.6, z, 2.5, 1.0, 0.8); }
  for (let i = 0; i < 6; i++) { const x = -5.6 + i * 0.85 + R(-0.2, 0.2), z = (i % 2 ? -2.4 : 1.6) + R(-0.25, 0.25); k.put(latheG([[0.045, 0], [0.05, 0.02], [0.055, 0.13]], M.planks, 8, 0.008), M.planks, x, 0.78, z); }
  // the guild master's counter between the board and the hearth
  counter(k, M, 4.2, 3.6, 4.4, 0); solid(4.2, 3.6, 2.3, 0.42, 1.1);
  k.box(0.6, 0.014, 0.42, paper, 3.4, 1.09, 3.6, 0, 0.2, 0); k.box(0.36, 0.09, 0.28, leather, 5.4, 1.125, 3.65, 0, -0.2, 0);
  // a weapon rack on the left wall: spears, two swords, an axe
  const rx = -hx + T + 0.14;
  for (const y of [0.5, 1.6]) k.box(0.1, 0.1, 2.6, M.timber, rx, y, -4.0); for (const s of [-1, 1]) k.box(0.1, 1.9, 0.1, M.timber, rx, 0.95, -4.0 + s * 1.3);
  for (let i = 0; i < 4; i++) { const z = -5.0 + i * 0.4; k.log(0.018, M.timber, rx + 0.12, 0.05, z, rx + 0.07, 2.25, z, 5); k.put(cylG(0.035, 0.002, 0.26, steel, 4), steel, rx + 0.065, 2.38, z); }
  for (let i = 0; i < 2; i++) { const z = -3.3 + i * 0.4; k.box(0.012, 0.85, 0.06, steel, rx + 0.1, 1.05, z, 0, 0, -0.04); k.box(0.03, 0.04, 0.24, M.iron, rx + 0.1, 0.6, z); k.box(0.03, 0.2, 0.035, leather, rx + 0.1, 0.5, z); }
  k.log(0.02, M.timber, rx + 0.12, 0.05, -2.5, rx + 0.08, 1.2, -2.5, 5); k.box(0.02, 0.26, 0.24, steel, rx + 0.08, 1.12, -2.38);
  solid(rx + 0.05, -4.0, 0.24, 1.4, 2.0);
  // trophies: round shields on the back wall, crossed spears over the mantel
  for (let i = 0; i < 3; i++) { const x = 0.6 + i * 1.15; k.put(cylG(0.42, 0.42, 0.05, paint[i], 14), paint[i], x, 2.6 + (i % 2) * 0.35, hz - T - 0.06, Math.PI / 2, 0, 0); k.put(new THREE.SphereGeometry(0.09, 8, 5), M.iron, x, 2.6 + (i % 2) * 0.35, hz - T - 0.1, 0, 0, 0, 1, 1, 0.5); }
  for (const s of [-1, 1]) { k.log(0.016, M.timber, X - T - 0.48, 3.0, -s * 1.1, X - T - 0.48, 4.3, s * 1.1, 5); k.put(cylG(0.03, 0.002, 0.22, steel, 4), steel, X - T - 0.48, 4.36, s * 1.17, s * 0.7, 0, 0); }
  // a lantern from the middle tie beams (the hall's lamp), and one by the door outside
  k.cyl(0.012, 0.012, 1.4, M.iron, 4, -2, E - 0.7, 0); k.frame(-2, E - 1.6, 0, 0, () => kg.frame(-2, E - 1.6, 0, 0, () => lanternBody(k, kg, M, H.lampGlass, 1.5)));
  H.lamp(-2, E - 1.6, 0, 7, 15, 2.6);
  k.log(0.016, M.iron, -dw - 0.5, 2.5, -hz - 0.05, -dw - 0.5, 2.62, -hz - 0.45, 4); k.frame(-dw - 0.5, 2.3, -hz - 0.45, 0, () => kg.frame(-dw - 0.5, 2.3, -hz - 0.45, 0, () => lanternBody(k, kg, M, H.lampGlass, 1)));
  H.glows([[-dw - 0.5, 2.3, -hz - 0.45]]);
  // ---- the sign: an iron bracket over the door's right, a painted board hanging from it (it swings in the gusts)
  const sx0 = dw + 1.1, sy = 3.9;
  k.log(0.03, M.iron, sx0, sy, -hz, sx0, sy, -hz - 1.5, 6); k.log(0.018, M.iron, sx0, sy - 0.7, -hz, sx0, sy, -hz - 1.1, 5);
  const sign = new THREE.Group(), sk = kit(), sm = signMaterial();
  sk.box(0.06, 0.74, 1.04, M.timber, 0, -0.55, 0);
  for (const s of [-1, 1]) sk.cyl(0.008, 0.008, 0.2, M.iron, 4, 0, -0.1, s * 0.4);
  sign.add(sk.build());
  for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(0.96, 0.66); g.rotateY(s * Math.PI / 2); const me = new THREE.Mesh(g, sm); me.position.set(s * 0.032, -0.55, 0); me.castShadow = false; sign.add(me); }
  const sp = H.world(sx0, sy - 0.02, -hz - 0.85); sign.position.copy(sp); sign.rotation.order = 'YXZ'; sign.rotation.y = H.deg * RAD;
  H.loose = [sign];
  let ang = 0, vel = 0, last = 0;
  H.tickers.push(t => {                                                         // a board on two links: pushed by the wind, it swings back
    const dt = Math.min(0.05, Math.max(0, t - (last || t))); last = t;
    const d = wind.uniforms.uWindDir.value, across = d.x * Math.cos(H.deg * RAD) - d.y * Math.sin(H.deg * RAD);
    const push = (wind.gustAt(sp.x, sp.z) || 0) * across * 0.9;
    vel += (push * 6 - ang * 9 - vel * 1.2) * dt; ang += vel * dt; ang = Math.max(-0.6, Math.min(0.6, ang));
    sign.rotation.z = ang;
  });

  group.add(k.build()); group.add(kg.build(false));
  return H;
}

// ---- the stables ----------------------------------------------------------------------------------------------------
function stables(def, p, ox, oz, M, lights, ground) {
  const H = hallKit(def, 'stables', M, lights, ground, ox, oz), { m, group, solid } = H;
  const hx = m.w / 2, hz = m.d / 2, T = m.t, E = m.eaves, PITCH = 32 * RAD, N = 6, BW = m.w / N, FZ = -0.7;
  const R = rng(4409), k = kit(), kg = kit();
  const boards = tinted(M.planks, new THREE.Color(1.0, 0.82, 0.6)), leather = tinted(M.sack, new THREE.Color(0.5, 0.3, 0.18)), straw = M.thatch;

  k.box(m.w - 0.1, 0.05, m.d - 0.1, tinted(M.plaster, new THREE.Color(0.62, 0.5, 0.36), { roughness: 1 }), 0, 0.0, 0);   // trodden earth and chaff
  // back and side walls of boards on a low stone sill; the front stands open on posts
  // (the back sill from corner to corner, the side walls between the front corner posts and the back wall; the boards
  // end under the plates; posts stand on the sill and under the plates: parts butt, none runs into another)
  wall(k, M.stone, 'x', hz - T / 2, T + 0.08, -hx - 0.04, hx + 0.04, 0, 0.4, []); wall(k, boards, 'x', hz - T / 2, T - 0.08, -hx, hx, 0.4, E - 0.2, []);
  for (const s of [-1, 1]) { wall(k, M.stone, 'z', s * (hx - T / 2), T + 0.08, -hz + 0.22, hz - T - 0.04, 0, 0.4, []); wall(k, boards, 'z', s * (hx - T / 2), T - 0.08, -hz + 0.22, hz - T + 0.04, 0.4, E - 0.2, []); }
  for (let i = 0; i <= N; i++) {
    const x = -hx + 0.11 + i * (m.w - 0.22) / N;
    k.box(0.22, E - 0.24, 0.22, M.timber, x, (E - 0.24) / 2, -hz + 0.11);                    // front posts, under their plate
    k.box(0.2, E - 0.6, T + 0.04, M.timber, x, 0.4 + (E - 0.6) / 2, hz - T / 2);             // the back wall's: on the sill, under the plate
    if (i > 0 && i < N) { for (const s of [-1, 1]) k.box(0.9, 0.12, 0.12, M.timber, x + s * 0.3, E - 0.42, -hz + 0.11, 0, 0, s * -0.8); }
  }
  k.box(m.w, 0.24, 0.26, M.timber, 0, E - 0.12, -hz + 0.13); k.box(m.w, 0.2, T + 0.06, M.timber, 0, E - 0.1, hz - T / 2);
  const gh = hz * Math.tan(PITCH);
  for (const s of [-1, 1]) { k.put(gableG(m.d, gh, T - 0.08, boards), boards, s * (hx - T / 2), E, 0); k.box(T + 0.04, 0.2, m.d - 0.59, M.timber, s * (hx - T / 2), E - 0.1, -0.035); }   // (the side beams: between the front plate and the back one)
  const ridge = roof(k, M.thatch, m.w, m.d, E, PITCH, 0.7, 0.36, 0.5);
  k.put(cylG(0.3, 0.3, m.w + 1.1, M.thatch, 8), M.thatch, 0, ridge + 0.14, 0, 0, 0, Math.PI / 2);
  for (let i = 1; i < N; i++) { const x = -hx + 0.11 + i * (m.w - 0.22) / N; k.box(0.18, 0.2, m.d - 0.2, M.timber, x, E + 0.0, 0); k.box(0.16, ridge - E - 0.4, 0.16, M.timber, x, (E + ridge - 0.4) / 2, 0); }
  // the six boxes: partitions, a post at each front, half doors (shut), a rail panel beside each door
  for (let i = 0; i < N; i++) {
    const x0 = -hx + i * BW, xc = x0 + BW / 2;
    if (i > 0) { k.box(0.08, 1.5, hz - T - FZ, boards, x0, 0.75, (FZ + hz - T) / 2); k.box(0.1, 0.1, hz - T - FZ, M.timber, x0, 1.55, (FZ + hz - T) / 2); solid(x0, (FZ + hz - T) / 2, 0.07, (hz - T - FZ) / 2, 1.5); }
    if (i > 0) k.box(0.16, E - 0.1, 0.16, M.timber, x0, (E - 0.1) / 2, FZ);   // (up to under the tie beams)
    const dwid = 1.25, px = BW - dwid - 0.2 - (i === N - 1 ? 0.28 : 0);           // (the last panel ends at the side wall)                                                  // the door at the left of the box's front, a fixed panel right of it
    k.frame(x0 + 0.1, 0, FZ, 0, () => {
      // (the ledges 3 cm proud of the boards on both sides, the brace between them on the boards, the hinges on the ledges)
      k.box(dwid, 1.15, 0.06, boards, dwid / 2, 0.68, 0); k.box(dwid, 0.08, 0.12, M.timber, dwid / 2, 1.28, 0); k.box(dwid, 0.08, 0.12, M.timber, dwid / 2, 0.14, 0);
      k.box(1.44, 0.07, 0.03, M.timber, dwid / 2, 0.71, -0.045, 0, 0, 0.72);
      for (const y of [0.14, 1.28]) k.box(0.3, 0.05, 0.03, M.iron, 0.16, y, -0.075); k.box(0.16, 0.04, 0.03, M.iron, dwid - 0.09, 0.8, -0.045);
      k.box(0.12, 1.4, 0.12, M.timber, dwid + 0.06, 0.7, 0);
      k.box(px, 1.15, 0.06, boards, dwid + 0.12 + px / 2, 0.68, 0); k.box(px, 0.08, 0.12, M.timber, dwid + 0.12 + px / 2, 1.28, 0);
    });
    solid(xc, FZ, BW / 2, 0.07, 1.4);
    // inside: straw on the floor, a hay heap, a trough on the back wall, a hay rack above it
    k.box(BW - 0.2, 0.05, hz - T - FZ - 0.2, straw, xc, 0.03, (FZ + hz - T) / 2);
    k.put(stoneG(0.6, straw), straw, x0 + 0.75 + R(-0.1, 0.1), 0.18, hz - T - 1.0 + R(-0.2, 0.2), R(0, 3), R(0, 3), 0, 1.25, 0.6, 1.1);
    k.frame(xc + 0.5, 0, hz - T - 0.3, 0, () => {
      // (the trough: its sides stand on its bottom, the ends between them, the legs under it)
      k.box(1.2, 0.05, 0.44, boards, 0, 0.55, 0); for (const s of [-1, 1]) { k.box(1.2, 0.28, 0.04, boards, 0, 0.715, s * 0.2); k.box(0.04, 0.28, 0.36, boards, s * 0.58, 0.715, 0); }
      for (const s of [-1, 1]) k.box(0.07, 0.525, 0.07, M.timber, s * 0.5, 0.2625, 0);
      for (let j = 0; j < 7; j++) k.log(0.012, M.timber, -0.54 + j * 0.18, 1.35, 0.22, -0.54 + j * 0.18, 1.95, -0.14, 4);
      k.box(1.2, 0.05, 0.05, M.timber, 0, 1.95, -0.15); k.box(1.2, 0.05, 0.05, M.timber, 0, 1.35, 0.2);
      k.put(stoneG(0.3, straw), straw, 0, 1.72, 0.1, 0.4, 0.2, 0, 1.7, 0.7, 0.5);
    });
  }
  // the tack wall at the left end of the aisle: saddles on pegs, bridles, a broom and a pitchfork, a bucket
  const tx = -hx + T + 0.02;
  k.box(0.05, 0.12, 2.6, M.timber, tx + 0.02, 1.9, -2.4);
  for (let i = 0; i < 3; i++) {
    const z = -3.3 + i * 0.85;
    k.log(0.035, M.timber, tx, 1.2, z, tx + 0.5, 1.26, z, 6);
    k.put(cylG(0.2, 0.2, 0.46, leather, 10), leather, tx + 0.28, 1.36, z, 0, 0, Math.PI / 2, 1, 1, 0.75);
    k.box(0.3, 0.34, 0.03, leather, tx + 0.28, 1.14, z - 0.19); k.box(0.3, 0.34, 0.03, leather, tx + 0.28, 1.14, z + 0.19);
    k.put(ringG(0.13, 0.012, leather, 12), leather, tx + 0.06, 1.72, z + 0.42, 0, Math.PI / 2, 0, 1, 1.5, 1); k.cyl(0.012, 0.012, 0.1, M.timber, 4, tx + 0.05, 1.92, z + 0.42, 0, 0, Math.PI / 2);
  }
  k.log(0.016, M.timber, tx + 0.1, 0.03, -0.95, tx + 0.06, 1.7, -1.0, 5); for (let j = 0; j < 3; j++) k.log(0.008, M.iron, tx + 0.06, 1.7, -1.06 + j * 0.06, tx + 0.05, 2.0, -1.08 + j * 0.08, 4);
  k.put(latheG([[0.13, 0], [0.16, 0.3]], boards, 10, 0.015), boards, tx + 0.35, 0.02, -3.75);
  solid(tx + 0.25, -2.4, 0.3, 1.4, 1.6);
  // a lantern on the middle front post
  k.log(0.014, M.iron, 0.0, 2.75, -hz + 0.22, 0.0, 2.85, -hz + 0.55, 4); k.frame(0.0, 2.55, -hz + 0.55, 0, () => kg.frame(0.0, 2.55, -hz + 0.55, 0, () => lanternBody(k, kg, M, H.lampGlass, 1.1)));
  H.lamp(0.0, 2.55, -hz + 0.55, 5, 12, 1.9);

  group.add(k.build()); group.add(kg.build(false));
  return H;
}

// ---- the cathedral --------------------------------------------------------------------------------------------------
/** a pointed arch's outline w wide, springing at ys, h high in all, from y = 0 */
function arch(s, w, ys, h, x0 = 0) {
  const r = h - ys;
  s.lineTo(x0 - w / 2, ys); s.quadraticCurveTo(x0 - w / 2 * 0.92, ys + r * 0.7, x0, h); s.quadraticCurveTo(x0 + w / 2 * 0.92, ys + r * 0.7, x0 + w / 2, ys);
}
const extrude = (s, depth, m, seg) => {
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: seg });
  g.translate(0, 0, -depth / 2);
  const uv = g.attributes.uv, k = K(m); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k);
  return g;
};
/** a pointed panel w wide, h high (springing at ys), depth thick, its foot on y = 0, its middle on z = 0 */
function pointedG(w, ys, h, depth, m, seg = 5) {
  const s = new THREE.Shape(); s.moveTo(w / 2, 0); s.lineTo(-w / 2, 0); arch(s, w, ys, h); s.lineTo(w / 2, 0);
  return extrude(s, depth, m, seg);
}
/** a block W wide, H high with a pointed opening (w, ys, h) through it from the ground */
function portalG(W, H, w, ys, h, depth, m, seg = 8) {
  const s = new THREE.Shape(); s.moveTo(-W / 2, 0); s.lineTo(-w / 2, 0); arch(s, w, ys, h); s.lineTo(w / 2, 0); s.lineTo(W / 2, 0); s.lineTo(W / 2, H); s.lineTo(-W / 2, H); s.lineTo(-W / 2, 0);
  return extrude(s, depth, m, seg);
}
/** a pyramid / cone of n sides r wide at its foot, h high, its foot on y = 0 */
const spireG = (r, h, m, n) => { const g = cylG(0.04, r, h, m, n); g.translate(0, h / 2, 0); return g; };

function cathedral(def, p, ox, oz, M, lights, ground) {
  const H = hallKit(def, 'cathedral', M, lights, ground, ox, oz), { m, group } = H;
  const outer = new THREE.Group(); H.outer = outer;
  const pod = def.podium && Array.isArray(def.podium.rect) && def.podium.rect.length >= 4 && typeof def.podium.top === 'number' ? def.podium : null;
  if (pod) group.position.y = pod.top;                     // it stands on its podium
  const S = M.stone, ash = tinted(M.stone, new THREE.Color(1.45, 1.4, 1.3));                    // the walls; dressed stone
  const lead = tinted(M.stone, new THREE.Color(0.38, 0.42, 0.46), { roughness: 0.7 });          // the roofs' lead
  const dark = tinted(M.stone, new THREE.Color(0.14, 0.14, 0.15));                               // the belfry's depth
  const gilt = new THREE.MeshStandardMaterial({ color: 0xb8892e, roughness: 0.45, metalness: 0.6 });
  const k = kit(), kg = kit(), f = kit();                  // near (stone and all), near (glass: it glows at night), far
  // the measures in the hall's frame (x along the front, the front at -z): nave, aisles, towers, apse
  const Z0 = -m.d / 2, NX = 8, NW = 1.2, NH = m.eaves, AX = 21, AH = 11, TX = 17, TW = 8, TH = 31, ZT = Z0 + TW, ZA = 7, AR = 8, FT = 2.0;
  const ZS = Z0 + 0.5 + FT;                                // behind the front's screen: the nave and the aisles' roofs begin here
  const PITCH = 55 * RAD, ridge = NH + NX * Math.tan(PITCH);
  const bays = [-4.4, 0, 4.4], butt = [-6.6, -2.2, 2.2, 6.6];
  /** a window on a wall's face: a frame of dressed stone standing out of the wall, the glass in front of it */
  // (the glass has its own kit: it is put in the same frame as the stone, else it would stand at the hall's middle)
  const lancet = (x, z, ry, w, ys, h, y) => k.frame(x, y, z, ry, () => kg.frame(x, y, z, ry, () => {
    k.put(pointedG(w + 0.5, ys, h + 0.45, 0.24, ash), ash, 0, -0.2, 0.12);
    kg.put(pointedG(w, ys, h, 0.06, H.glass), H.glass, 0, 0, 0.27);
  }));

  // ---- the plinth all round
  k.box(2 * AX + 1.2, 0.6, ZA - Z0 + 0.6, ash, 0, 0.3, (Z0 + ZA) / 2);
  // ---- the nave: high walls with the clerestory, the steep roof, the apse's arch gable, the ridge, the flèche
  for (const s of [-1, 1]) {
    wall(k, S, 'z', s * NX, NW, ZS - 0.1, ZA, 0, NH, []);
    for (const z of bays) lancet(s * (NX + NW / 2), z, s * Math.PI / 2, 1.4, 4.4, 6.0, 14.2);
    k.box(NW + 0.5, 0.35, ZA - ZS + 0.4, ash, s * NX, NH + 0.18, (ZS + ZA) / 2);
  }
  k.frame(0, 0, (ZS + ZA) / 2, Math.PI / 2, () => { roof(k, lead, ZA - ZS, 2 * NX, NH, PITCH, 0.7, 0.3, 0.3); });
  k.put(gableG(2 * NX, ridge - NH, NW, S), S, 0, NH, ZA, 0, Math.PI / 2, 0);
  k.box(0.3, 0.3, ZA - ZS + 0.6, lead, 0, ridge + 0.12, (ZS + ZA) / 2);
  k.cyl(0.9, 0.9, 2.6, lead, 8, 0, ridge + 1.0, 2.5); k.put(spireG(1.1, 7, lead, 8), lead, 0, ridge + 2.3, 2.5);
  k.cyl(0.05, 0.05, 1.4, gilt, 4, 0, ridge + 9.9, 2.5); k.box(0.7, 0.08, 0.08, gilt, 0, ridge + 10.2, 2.5);
  // ---- the aisles: walls with tall windows between buttresses, lean-to roofs against the nave, flying buttresses
  for (const s of [-1, 1]) {
    wall(k, S, 'z', s * (AX - 0.5), 1.0, ZT, ZA - 1.0, 0, AH, []);   // (up to the aisle's end wall)
    for (const z of bays) { lancet(s * AX, z, s * Math.PI / 2, 1.6, 4.4, 6.4, 2.2); k.box(0.45, 0.12, 2.3, ash, s * (AX + 0.2), 1.95, z); }
    const run = AX - NX - NW / 2 + 0.6, rise = 2.4, L = Math.hypot(run, rise), ang = Math.atan2(rise, run);
    k.box(L, 0.25, ZA - ZS + 0.4, lead, s * (NX + NW / 2 + run / 2 - 0.3), AH + rise / 2 + 0.15, (ZS + ZA) / 2, 0, 0, -s * ang);
    k.box(1.2, 0.4, ZA - ZT + 0.2, ash, s * (AX - 0.5), AH + 0.2, (ZT + ZA) / 2);
    for (const z of butt) {
      const bx = s * (AX + 0.55);
      k.box(1.3, 7.5, 1.4, S, bx, 3.75, z); k.box(1.0, 5.0, 1.2, S, bx - s * 0.15, 9.5, z);
      k.box(1.5, 0.3, 1.6, ash, bx, 7.6, z, 0, 0, s * 0.4);
      k.cyl(0.42, 0.42, 1.2, ash, 4, bx - s * 0.15, 12.6, z, 0, Math.PI / 4, 0); k.put(spireG(0.55, 2.6, ash, 4), ash, bx - s * 0.15, 13.2, z, 0, Math.PI / 4, 0);
      if (Math.abs(z) < 5) {
        const x0 = bx - s * 0.6, y0 = 11.6, x1 = s * (NX + NW / 2), y1 = 17.2, len = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
        k.box(len, 0.7, 0.8, S, (x0 + x1) / 2, (y0 + y1) / 2, z, 0, 0, a);
        k.box(0.9, 1.6, 1.0, S, s * (NX + NW / 2 + 0.4), y1 - 0.4, z);
      }
    }
    k.box(AX - NX - NW / 2, AH, 1.0, S, s * (NX + NW / 2 + (AX - NX - NW / 2) / 2), AH / 2, ZA - 0.5);   // the aisle's end
  }
  // ---- the apse: a half round of walls with tall windows and buttresses, a half cone of lead
  const NA = 7;
  for (let i = 0; i < NA; i++) {
    const a0 = Math.PI * i / NA, am = a0 + Math.PI / NA / 2, cw = 2 * AR * Math.sin(Math.PI / NA / 2) + 0.12;
    k.frame(Math.cos(am) * (AR - 0.5), 0, ZA + Math.sin(am) * (AR - 0.5), Math.PI / 2 - am, () => k.box(cw, NH, 1.0, S, 0, NH / 2, 0));
    lancet(Math.cos(am) * AR, ZA + Math.sin(am) * AR, Math.PI / 2 - am, 1.3, 7.5, 9.4, 6);
    if (i > 0) { const bx = Math.cos(a0) * (AR + 0.2), bz = ZA + Math.sin(a0) * (AR + 0.2); k.box(1.0, 16, 1.2, S, bx, 8, bz, 0, Math.PI / 2 - a0, 0); k.put(spireG(0.55, 2.4, ash, 4), ash, bx, 16, bz, 0, Math.PI / 4 - a0, 0); }
  }
  { const g = new THREE.CylinderGeometry(0.05, AR + 0.5, ridge - NH + 0.6, 14, 1, false, -Math.PI / 2, Math.PI); g.translate(0, (ridge - NH + 0.6) / 2, 0); k.put(g, lead, 0, NH - 0.4, ZA); }
  k.box(2 * NX + 0.6, 0.35, 0.6, ash, 0, NH + 0.18, ZA);
  // ---- the two towers: string courses, corner buttresses, belfry openings with louvres, lancets, an octagonal spire
  for (const s of [-1, 1]) {
    const tx = s * TX, tz = Z0 + TW / 2;
    k.box(TW, TH, TW, S, tx, TH / 2, tz);
    for (const y of [AH, 19, 26]) k.box(TW + 0.4, 0.35, TW + 0.4, ash, tx, y, tz);
    for (const cx2 of [-1, 1]) for (const cz2 of [-1, 1]) {
      const bx = tx + cx2 * (TW / 2 + 0.2), bz = tz + cz2 * (TW / 2 + 0.2);
      k.box(1.2, 24, 1.2, S, bx, 12, bz); k.box(0.9, 4, 0.9, S, bx, 26, bz);
      k.cyl(0.4, 0.4, 1.4, ash, 4, bx, TH + 1.7, bz, 0, Math.PI / 4, 0); k.put(spireG(0.55, 3.6, ash, 4), ash, bx, TH + 2.4, bz, 0, Math.PI / 4, 0);   // (on the parapet's ring)
    }
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) k.frame(tx + nx * TW / 2, 0, tz + nz * TW / 2, Math.atan2(nx, nz), () => kg.frame(tx + nx * TW / 2, 0, tz + nz * TW / 2, Math.atan2(nx, nz), () => {
      for (const o of [-1.5, 1.5]) {
        k.put(pointedG(2.1, 3.6, 5.6, 0.2, ash), ash, o, 19.8, 0.06);
        k.put(pointedG(1.6, 3.6, 5.2, 0.1, dark), dark, o, 20.0, 0.2);
        for (let j = 0; j < 6; j++) k.box(1.5, 0.08, 0.24, M.timber, o, 20.35 + j * 0.62, 0.32, -0.5, 0, 0);
      }
      kg.put(pointedG(1.1, 3.2, 4.6, 0.06, H.glass), H.glass, 0, 13.0, 0.13);   // (on its stone's face)
      k.put(pointedG(1.6, 3.2, 5.0, 0.2, ash), ash, 0, 12.8, 0.0);
    }));
    k.box(TW + 0.8, 1.0, TW + 0.8, ash, tx, TH + 0.5, tz);
    k.put(spireG(TW / 2 - 0.2, 15, lead, 8), lead, tx, TH + 1.0, tz, 0, Math.PI / 8, 0);
    k.cyl(0.06, 0.06, 2.0, gilt, 4, tx, TH + 16.8, tz); k.box(1.0, 0.1, 0.1, gilt, tx, TH + 17.2, tz);
  }
  // ---- the front between the towers: the screen, its gable and cross, two buttresses with pinnacles, the rose
  const FW = 2 * (TX - TW / 2);
  k.box(FW, NH, FT, S, 0, NH / 2, Z0 + 0.5 + FT / 2);
  k.put(gableG(2 * NX + 0.6, ridge - NH + 0.4, FT, S), S, 0, NH, Z0 + 0.5 + FT / 2, 0, Math.PI / 2, 0);
  k.cyl(0.07, 0.07, 2.4, gilt, 4, 0, ridge + 1.6, Z0 + 1.5); k.box(1.3, 0.12, 0.12, gilt, 0, ridge + 2.1, Z0 + 1.5);
  for (const sx of [-1, 1]) {
    k.box(1.4, NH + 1, 1.6, S, sx * (NX + 0.4), (NH + 1) / 2, Z0 + 0.3);
    k.cyl(0.45, 0.45, 1.4, ash, 4, sx * (NX + 0.4), NH + 1.7, Z0 + 0.3, 0, Math.PI / 4, 0); k.put(spireG(0.6, 3.4, ash, 4), ash, sx * (NX + 0.4), NH + 2.4, Z0 + 0.3, 0, Math.PI / 4, 0);
  }
  k.box(FW + 0.3, 0.35, FT + 0.5, ash, 0, AH, Z0 + 0.5 + FT / 2);
  { const RY = 17.6, RR = 3.4, rz = Z0 + 0.5;          // the rose: a ring, a wheel of tracery, the glass
    k.put(ringG(RR, 0.35, ash, 28), ash, 0, RY, rz); k.put(ringG(0.9, 0.2, ash, 16), ash, 0, RY, rz - 0.1);
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; k.box(0.18, RR - 0.9, 0.24, ash, Math.sin(a) * (RR + 0.9) / 2, RY + Math.cos(a) * (RR + 0.9) / 2, rz - 0.1, 0, 0, -a); }
    kg.put(new THREE.CircleGeometry(RR - 0.1, 24), H.glass, 0, RY, rz - 0.04, 0, Math.PI, 0);
  }
  // ---- the portal: a porch with stepped arches going in, the doors shut under a tympanum, a figure on the trumeau
  { const PW = m.door, PF = Z0 - 1.5, PB = Z0 + 0.9, PD = PB - PF, steps = [[PW + 3.2, 9.4], [PW + 2.4, 8.95], [PW + 1.6, 8.5], [PW + 0.8, 8.05]];
    k.put(portalG(PW + 5.0, 10.6, steps[0][0], 5.6, steps[0][1], PD, S), S, 0, 0, (PF + PB) / 2);
    k.put(gableG(PW + 5.0, 3.2, PD, S), S, 0, 10.6, (PF + PB) / 2, 0, Math.PI / 2, 0);
    for (let j = 1; j < steps.length; j++) k.put(portalG(steps[j - 1][0] + 0.02, steps[j - 1][1] + 0.02, steps[j][0], 5.6, steps[j][1], 0.4, j % 2 ? ash : S), j % 2 ? ash : S, 0, 0, PF + 0.2 + 0.4 * j);
    const [w3, h3] = steps[steps.length - 1];
    k.put(pointedG(w3, 5.6, h3, 0.1, ash), ash, 0, 0, Z0 + 0.45);                      // the tympanum (behind the doors, over them)
    k.box(w3, 0.3, 0.3, ash, 0, 5.45, Z0 + 0.3);                                       // the lintel
    for (const s of [-1, 1]) {
      k.box(PW / 2 - 0.35, 5.3, 0.18, M.planks, s * (PW / 4 + 0.12), 2.65, Z0 + 0.31);
      for (const y of [0.8, 2.5, 4.2]) k.box(PW / 2 - 0.5, 0.12, 0.05, M.iron, s * (PW / 4 + 0.12), y, Z0 + 0.2);
      k.cyl(0.13, 0.13, 0.04, M.iron, 8, s * 0.55, 2.4, Z0 + 0.2, Math.PI / 2, 0, 0);
    }
    k.box(0.5, 5.6, 0.6, ash, 0, 2.8, Z0 + 0.2);                                       // the trumeau
    k.cyl(0.32, 0.32, 1.4, ash, 8, 0, 6.45, Z0 + 0.25); k.put(spireG(0.42, 0.55, ash, 8), ash, 0, 7.15, Z0 + 0.25);
    for (const s of [-1, 1]) k.put(spireG(0.5, 2.8, ash, 4), ash, s * (PW / 2 + 2.3), 10.6, (PF + PB) / 2, 0, Math.PI / 4, 0);
    k.box(PW + 6, 0.06, 3.2, ash, 0, 0.03, Z0 - 1.6);                                  // the threshold's flags (flush)
    for (const s of [-1, 1]) { k.log(0.03, M.iron, s * (PW / 2 + 1.6), 4.2, PF, s * (PW / 2 + 1.6), 4.2, PF - 0.6, 4); k.frame(s * (PW / 2 + 1.6), 3.9, PF - 0.65, 0, () => kg.frame(s * (PW / 2 + 1.6), 3.9, PF - 0.65, 0, () => lanternBody(k, kg, M, H.lampGlass, 1.6))); }
    H.lamp(0, 4.2, PF - 2.0, 6, 16, 2.2);   // one light for both lanterns (the light pool: only the near ones are lit)
    H.glows([[-(PW / 2 + 1.6), 3.9, PF - 0.65], [PW / 2 + 1.6, 3.9, PF - 0.65]]);
  }
  // ---- seen from afar: the masses
  f.box(2 * NX, NH, ZA - ZS, S, 0, NH / 2, (ZS + ZA) / 2);
  f.frame(0, 0, (ZS + ZA) / 2, Math.PI / 2, () => { roof(f, lead, ZA - ZS, 2 * NX, NH, PITCH, 0.6, 0.3, 0.2); });
  for (const s of [-1, 1]) f.box(AX - NX, AH + 1.2, ZA - ZT, S, s * (NX + (AX - NX) / 2), (AH + 1.2) / 2, (ZT + ZA) / 2);
  f.cyl(AR, AR, NH, S, 8, 0, NH / 2, ZA); f.put(spireG(AR + 0.4, ridge - NH, lead, 8), lead, 0, NH, ZA);
  f.box(FW, NH, FT + 0.6, S, 0, NH / 2, Z0 + 0.2 + FT / 2); f.put(gableG(2 * NX, ridge - NH, FT, S), S, 0, NH, Z0 + 0.5 + FT / 2, 0, Math.PI / 2, 0);
  for (const s of [-1, 1]) { f.box(TW + 0.6, TH + 1, TW + 0.6, S, s * TX, (TH + 1) / 2, Z0 + TW / 2); f.put(spireG(TW / 2, 16, lead, 8), lead, s * TX, TH + 1, Z0 + TW / 2, 0, Math.PI / 8, 0); }
  const near = new THREE.Group(); near.add(k.build()); near.add(kg.build(false));
  const lod = new THREE.LOD(); lod.addLevel(near, 0); lod.addLevel(f.build(), 380); group.add(lod);
  // ---- the podium and its stair, in the place's frame (not turned with the hall); what one walks on is the place's
  if (pod) {
    const pk = kit(), G = (x, z) => ground.height(x, z);
    const [x0, z0, x1, z1] = [Math.min(pod.rect[0], pod.rect[2]) + ox, Math.min(pod.rect[1], pod.rect[3]) + oz, Math.max(pod.rect[0], pod.rect[2]) + ox, Math.max(pod.rect[1], pod.rect[3]) + oz];
    let lo = Infinity; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) lo = Math.min(lo, G(x0 + (x1 - x0) * i / 8, z0 + (z1 - z0) * j / 8));
    const yb = Math.min(lo, pod.top) - 0.5, ph = pod.top - yb;
    pk.box(x1 - x0, ph - 0.3, z1 - z0, S, (x0 + x1) / 2, yb + (ph - 0.3) / 2, (z0 + z1) / 2);                      // the mass
    pk.box(x1 - x0 + 0.4, 0.3, z1 - z0 + 0.4, ash, (x0 + x1) / 2, pod.top - 0.15, (z0 + z1) / 2);                   // the coping, flush on top
    for (let x = x0 + 6; x < x1 - 3; x += 8) for (const z of [z0, z1]) pk.box(1.0, ph - 0.6, 0.5, ash, x, yb + (ph - 0.6) / 2, z);   // pilasters (half in the wall)
    for (let z = z0 + 6; z < z1 - 3; z += 8) for (const x of [x0, x1]) pk.box(0.5, ph - 0.6, 1.0, ash, x, yb + (ph - 0.6) / 2, z);
    const st = def.stair && Array.isArray(def.stair.rect) && def.stair.rect.length >= 4 && typeof def.stair.from === 'number' && typeof def.stair.to === 'number' ? def.stair : null;
    if (st) {   // the steps climb to -z: from `from` at the rect's +z edge to `to` at its -z edge; each a block down to the ground
      const [sx0, sz0, sx1, sz1] = [Math.min(st.rect[0], st.rect[2]) + ox, Math.min(st.rect[1], st.rect[3]) + oz, Math.max(st.rect[0], st.rect[2]) + ox, Math.max(st.rect[1], st.rect[3]) + oz];
      const n = Math.max(2, Math.round(Math.abs(st.to - st.from) / 0.16)), run = (sz1 - sz0) / n;
      let slo = Infinity; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 4; j++) slo = Math.min(slo, G(sx0 + (sx1 - sx0) * i / 6, sz0 + (sz1 - sz0) * j / 4));
      const sb = Math.min(slo, st.from) - 0.5, zc = Math.abs(sz0 - z1) < 0.05 ? z1 + 0.2 : sz0;   // (the last step ends at the coping's edge: their tops lie in one plane)
      for (let i = 0; i < n; i++) {
        const top = st.from + (st.to - st.from) * (i + 1) / n, za = Math.max(sz1 - run * (i + 1), zc), zb = sz1 - run * i;
        pk.box(sx1 - sx0, top - sb, run + 0.01, i % 2 ? ash : S, (sx0 + sx1) / 2, (top + sb) / 2, (za + zb) / 2);
      }
    }
    const pg = pk.build(); pg.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    outer.add(pg);
  }
  outer.add(group);
  return H;
}

/**
 * A hall of a place ({id, kind, c: [x, z], deg}), built where it stands. Returns { group (add it to the place's one
 * fixed piece), loose (what moves: add to the scene), solids (what stops one inside, in the world), bare ([cx, cz, hx,
 * hz, deg]: nothing grows there), tickers ((t) => ..., each frame) }, or null for a kind not known here.
 */
export function buildHall(def, p, ox, oz, M, lights, ground) {
  if (!def || !Array.isArray(def.c) || !HALLS[def.kind]) return null;
  const H = def.kind === 'townhall' ? townhall(def, p, ox, oz, M, lights, ground) : def.kind === 'guild' ? guild(def, p, ox, oz, M, lights, ground) : def.kind === 'cathedral' ? cathedral(def, p, ox, oz, M, lights, ground) : stables(def, p, ox, oz, M, lights, ground);
  const g = hallGround(def.kind);
  return { group: H.outer || H.group, loose: H.loose || [], solids: H.solids, bare: [H.cx, H.cz, g[0], g[1], H.deg], tickers: H.tickers };
}

// ---- the windmill ---------------------------------------------------------------------------------------------------
/**
 * A tower mill at (x, z), its door towards its own -z (rot: degrees). Returns { group (fixed: the tower), cap (moves:
 * add to the scene), solids, bare, tick }.
 */
export function buildWindmill(pr, x, z, M, ground) {
  const y0 = ground.height(x, z), a = (pr.rot || 0) * RAD, HT = 11, R0 = 3, R1 = 2.05, R = rng(5501 + Math.round(x * 7 + z * 13));
  const group = new THREE.Group(); group.position.set(x, y0 - 0.05, z); group.rotation.y = a;
  const k = kit(), white = tinted(M.plaster, new THREE.Color(1.25, 1.2, 1.08), { roughness: 1 });
  const rAt = h => R0 + (R1 - R0) * h / HT;
  // the tower: a stone foot, whitewashed above, a band under the cap
  k.put(latheG([[R0 + 0.12, 0], [R0 + 0.12, 0.5], [rAt(0.5), 0.6], [rAt(3.2), 3.2]], M.stone, 20), M.stone, 0, 0, 0);
  k.put(latheG([[rAt(3.2), 3.2], [rAt(HT), HT]], white, 20), white, 0, 0, 0);
  k.put(latheG([[rAt(HT) + 0.06, HT - 0.35], [rAt(HT) + 0.14, HT - 0.2], [rAt(HT) + 0.14, HT], [0.01, HT]], M.timber, 20), M.timber, 0, 0, 0);
  k.put(latheG([[rAt(3.2) + 0.05, 3.1], [rAt(3.2) + 0.09, 3.2], [rAt(3.2) + 0.03, 3.3]], M.stone, 20), M.stone, 0, 0, 0);
  // the door at the front, in a stone frame; small windows up the tower, each set into the wall
  k.frame(0, 0, -R0 + 0.02, 0, () => {
    for (const s of [-1, 1]) k.box(0.22, 2.3, 0.4, M.stone, s * 0.66, 1.15, 0); k.box(1.56, 0.28, 0.4, M.stone, 0, 2.42, 0);
    k.box(1.1, 2.2, 0.1, M.planks, 0, 1.1, -0.06); for (const yy of [0.45, 1.75]) k.box(1.0, 0.07, 0.02, M.iron, 0, yy, -0.12);
    k.put(ringG(0.06, 0.012, M.iron, 8), M.iron, 0.36, 1.1, -0.13); k.box(1.9, 0.08, 0.9, M.stone, 0, 0.04, -0.4);
  });
  for (const [h, turn] of [[4.6, 0.5], [6.9, Math.PI - 0.4], [8.9, 1.9], [4.4, -2.0], [9.2, -0.9]]) k.frame(0, h, 0, turn, () => {
    const r = rAt(h);
    k.box(0.5, 0.75, 0.3, M.dark, 0, 0, -r + 0.12); k.box(0.66, 0.08, 0.34, M.timber, 0, 0.42, -r + 0.08); k.box(0.66, 0.08, 0.34, M.stone, 0, -0.42, -r + 0.06);
    for (const s of [-1, 1]) k.box(0.08, 0.84, 0.3, M.timber, s * 0.29, 0, -r + 0.1); k.box(0.04, 0.75, 0.05, M.timber, 0, 0, -r + 0.02);
  });
  group.add(k.build());
  // the cap: a boarded dome that turns on the tower, the windshaft through it, the four sails on its head
  const cap = new THREE.Group(); cap.position.set(x, y0 - 0.05 + HT, z); cap.rotation.order = 'YXZ';
  const kc = kit(), boards = tinted(M.planks, new THREE.Color(0.9, 0.74, 0.55));
  kc.put(latheG([[R1 + 0.3, 0], [R1 + 0.34, 0.25], [R1 + 0.1, 1.0], [R1 - 0.6, 1.9], [0.7, 2.5], [0.01, 2.7]], boards, 16), boards, 0, 0, 0);
  kc.put(new THREE.SphereGeometry(0.16, 8, 6), M.iron, 0, 2.78, 0);
  kc.box(1.3, 1.1, 0.9, boards, 0, 1.0, R1 + 0.05); kc.box(1.5, 0.1, 1.1, M.timber, 0, 1.58, R1 + 0.05);            // the shaft's little porch at the front
  kc.log(0.07, M.timber, 0, 1.2, -R1 - 0.1, 0, 0.3, -R1 - 3.0, 7); kc.log(0.05, M.timber, 0, 0.3, -R1 - 3.0, 0, -2.2, -R1 - 3.3, 6);   // the tail pole, short
  for (const s of [-1, 1]) kc.log(0.04, M.timber, s * 1.4, 0.6, -R1 + 0.2, 0, 0.35, -R1 - 2.8, 5);
  cap.add(kc.build());
  const TILT = 9 * RAD, shaft = new THREE.Group(); shaft.position.set(0, 1.1, 0); shaft.rotation.x = -TILT; cap.add(shaft);
  const HUB = R1 + 1.35, ks = kit();
  ks.log(0.16, M.timber, 0, 0, -0.6, 0, 0, HUB + 0.25, 8, M.ends);
  const wheel = new THREE.Group(); wheel.position.set(0, 0, HUB); shaft.add(wheel);
  const kw = kit(), cloth = M.cloth ? M.cloth('#b9ad8e') : white, LEN = 7.6, W = 1.7;
  kw.box(0.5, 0.5, 0.6, M.timber, 0, 0, 0); kw.put(cylG(0.3, 0.3, 0.2, M.iron, 10), M.iron, 0, 0, 0.36, Math.PI / 2, 0, 0);
  for (let i = 0; i < 4; i++) {
    const g2 = new THREE.Matrix4().makeRotationZ(i * Math.PI / 2), f = new THREE.Vector3();
    const P = (px, py, pz) => f.set(px, py, pz).applyMatrix4(g2).clone();
    const lg = (r, m2, p, q, seg = 5) => kw.log(r, m2, p.x, p.y, p.z, q.x, q.y, q.z, seg);
    lg(0.085, M.timber, P(0, 0.1, 0.08), P(0, LEN, 0.08), 6);                                   // the stock
    const TW = 0.16;                                                                             // the sail's twist (weather): its outer edge leans back
    lg(0.03, M.timber, P(-W, 1.5, 0.08 - W * TW), P(-W, LEN - 0.1, 0.08 - W * TW)); lg(0.025, M.timber, P(-W / 2, 1.5, 0.08 - W / 2 * TW), P(-W / 2, LEN - 0.1, 0.08 - W / 2 * TW));
    lg(0.025, M.timber, P(0.35, 1.5, 0.08 + 0.35 * TW), P(0.35, LEN - 0.1, 0.08 + 0.35 * TW));
    for (let j = 0; j <= 12; j++) { const yy = 1.5 + j * (LEN - 1.6) / 12; lg(0.02, M.timber, P(-W, yy, 0.08 - W * TW), P(0.35, yy, 0.08 + 0.35 * TW), 4); }
    // the cloth spread over the lattice (a thin slab: it has two faces), reefed a little at the tip
    const cw = W - 0.08, cl = LEN - 2.4, cg = boxG(cw, cl, 0.016, cloth), cm = new THREE.Matrix4().makeRotationY(Math.atan(TW)).setPosition(-W / 2 - 0.02, 1.6 + cl / 2, 0.125 - W / 2 * TW);
    kw.put(cg.applyMatrix4(cm).applyMatrix4(g2), cloth);
  }
  shaft.add(ks.build()); wheel.add(kw.build());
  cap.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // it faces the wind (slowly) and turns as hard as it blows
  const want = () => { const d = wind.uniforms.uWindDir.value; return Math.atan2(-d.x, -d.y); };
  let yaw = want(), spin = R(0, 6), om = 0, last = 0;
  cap.rotation.y = yaw; wheel.rotation.z = spin;
  const tick = t => {
    const dt = Math.min(0.1, Math.max(0, t - (last || t))); last = t;
    let d = want() - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    yaw += Math.max(-0.04 * dt, Math.min(0.04 * dt, d)); cap.rotation.y = yaw;
    const facing = Math.max(0, Math.cos(d)), blow = Math.max(0, wind.gustAt(x, z) || 0);
    const target = Math.min(1.5, blow * 1.6) * facing;                                           // radians a second at the most (a turn in four seconds)
    om += (target - om) * Math.min(1, dt * 0.35); spin += om * dt; wheel.rotation.z = spin;
  };
  const s8 = R0 * 0.93;
  return { group, cap, tick, bare: [x, z, R0 + 0.6], solids: [[x, z, s8, s8 * 0.42, pr.rot || 0, HT], [x, z, s8 * 0.42, s8, pr.rot || 0, HT], [x, z, s8 * 0.72, s8 * 0.72, pr.rot || 0, HT]] };
}

// ---- the rail fence -------------------------------------------------------------------------------------------------
/**
 * A post-and-rail fence 1.1 m high round rect [x0, z0, x1, z1] (in the world, the place's origin added by the caller's
 * ox, oz), posts following the land; gate: [a, b] leaves that stretch open on the side `side` ('s' = z1 as the
 * palisade's; 'n', 'w', 'e'). Returns { group, solids }.
 */
export function buildRailFence(pr, ox, oz, M, ground) {
  const [x0, z0, x1, z1] = [Math.min(pr.rect[0], pr.rect[2]) + ox, Math.min(pr.rect[1], pr.rect[3]) + oz, Math.max(pr.rect[0], pr.rect[2]) + ox, Math.max(pr.rect[1], pr.rect[3]) + oz];
  const side = ['n', 's', 'w', 'e'].includes(pr.side) ? pr.side : 's', gate = Array.isArray(pr.gate) && pr.gate.length >= 2 ? [Math.min(pr.gate[0], pr.gate[1]), Math.max(pr.gate[0], pr.gate[1])] : null;
  const k = kit(), R = rng(6607 + Math.round(x0 * 3 + z0 * 5)), solids = [], H = 1.1;
  const run = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az); if (len < 0.3) return;
    const n = Math.max(1, Math.round(len / 2.3)), pts = [];
    for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; pts.push([x, ground.height(x, z), z]); }
    for (const [x, y, z] of pts) { k.log(0.07, M.timber, x, y - 0.3, z, x + R(-0.02, 0.02), y + H + R(0, 0.06), z + R(-0.02, 0.02), 6, M.ends); }
    for (let i = 0; i < n; i++) for (const h of [0.45, 0.92]) {
      const p = pts[i], q = pts[i + 1], j = R(-0.03, 0.03);
      k.log(0.04, M.timber, p[0], p[1] + h + j, p[2], q[0], q[1] + h - j, q[2], 5, M.ends);
    }
    const deg = -Math.atan2(bz - az, bx - ax) / RAD;
    solids.push([(ax + bx) / 2, (az + bz) / 2, len / 2, 0.08, deg, H]);
  };
  const sides = { n: [x0, z0, x1, z0, true], s: [x0, z1, x1, z1, true], w: [x0, z0, x0, z1, false], e: [x1, z0, x1, z1, false] };
  for (const [name, [ax, az, bx, bz, alongX]] of Object.entries(sides)) {
    if (name !== side || !gate) { run(ax, az, bx, bz); continue; }
    const off = alongX ? ox : oz, g0 = gate[0] + off, g1 = gate[1] + off;
    if (alongX) { run(ax, az, Math.max(ax, g0), az); run(Math.min(bx, g1), bz, bx, bz); } else { run(ax, az, ax, Math.max(az, g0)); run(bx, Math.min(bz, g1), bx, bz); }
  }
  return { group: k.build(), solids };
}

/**
 * All of a place that is made here: its halls, and its props of the kinds 'windmill' and 'rail_fence' (places.js
 * leaves those two to this). What stands still goes into `group` (the place's one fixed piece), what moves into
 * `scene`; solids, bare ground, tickers and lights are added to the lists given.
 */
export function buildHalls(p, ox, oz, M, lights, ground, group, scene, out) {
  for (const h of Array.isArray(p.halls) ? p.halls : []) {
    try {
      const b = buildHall(h, p, ox, oz, M, lights, ground); if (!b) { console.warn('hall of a kind not known:', h && h.kind); continue; }
      group.add(b.group); for (const o of b.loose) scene.add(o);
      out.solids.push(...b.solids); out.bare.push(b.bare); out.tickers.push(...b.tickers);
    } catch (e) { console.warn('hall', h && h.id, e); }
  }
  for (const pr of Array.isArray(p.props) ? p.props : []) {
    try {
      if (pr && pr.kind === 'windmill' && Array.isArray(pr.pos)) {
        const w = buildWindmill(pr, ox + pr.pos[0], oz + pr.pos[1], M, ground);
        group.add(w.group); scene.add(w.cap); out.solids.push(...w.solids); out.bare.push(w.bare); out.tickers.push(w.tick);
      } else if (pr && pr.kind === 'rail_fence' && Array.isArray(pr.rect) && pr.rect.length >= 4) {
        const f = buildRailFence(pr, ox, oz, M, ground); group.add(f.group); out.solids.push(...f.solids);
      }
    } catch (e) { console.warn('prop', pr && pr.kind, e); }
  }
}
