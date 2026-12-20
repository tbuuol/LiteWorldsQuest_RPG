// Blockshire, built anew (2026-12-18): what its houses have that no other place's do. A timber frame filled with
// daub on a footing of field stones (walls: "frame" in the place file), its gables framed the same way, and the
// carved heads on the hall's barge boards (finials: "dragon"). houses.js calls these from its own house(): the
// openings, the door, the roof and the furniture stay its contract with the bake (tools/bake/places.py).
import * as THREE from 'three';
import { stoneG, halo, prismG } from './build.js';

/**
 * The four walls of a framed house. c: houses.js's own tools for a wall --
 *   k (the kit), M (materials), R (its random numbers), SIDES, holes, cut(side, a0, a1, y0, y1, pad), wbox(side, u0, u1,
 *   y0, y1, depth, thick, mat), wy (the walls' top)
 */
export function frameWalls(c) {
  const { k, M, R, SIDES, holes, cut, wbox, wy } = c;
  const yb = 0.72, sill = 0.22, plate = 0.26, T = 0.3, DP = 0.13;       // the footing's top; sill and plate; the timbers' depth and where their middle lies
  const yr = yb + sill + (wy - plate - yb - sill) * 0.5;                // the rail half way up
  // No two timbers lie in each other with a face in one plane (such faces flicker): where two walls meet, the front and
  // back walls' footing, sill and plate run through and the side walls' butt against them; one post stands at a corner
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(T, wy - plate - yb - sill, T, M.timber, sx * (SIDES.f.len / 2 - DP), (yb + sill + wy - plate) / 2, sz * (SIDES.l.len / 2 - DP));
  for (const side of ['f', 'b', 'l', 'r']) {
    const S = SIDES[side], half = S.len / 2, fb = side === 'f' || side === 'b';
    // the footing: laid field stones, a hand proud of the frame outside (inside it stands back behind the sill: what
    // stands at the wall does not stand in it), bigger ones along its foot
    for (const [a, b] of cut(side, fb ? -half - 0.16 : -half + 0.26, fb ? half + 0.16 : half - 0.26, 0, yb, 0)) {
      wbox(side, a, b, -0.3, yb, 0.05, 0.42, M.stone);
      for (let u = a + 0.18; u < b - 0.1; u += 0.36) {
        const [x, y, z] = S.P(u + R(-0.05, 0.05), R(0.08, 0.3), -0.12);
        k.put(stoneG(R(0.14, 0.21), M.stone), M.stone, x, y, z, R(0, 3), R(0, 3), R(0, 3), 1.2, 0.8, 1.2);
      }
    }
    // sill and top plate
    const e = fb ? half + 0.03 : half - 0.29;
    for (const [a, b] of cut(side, -e, e, yb, yb + sill)) wbox(side, a, b, yb, yb + sill, DP, T + 0.02, M.timber);
    wbox(side, -e, e, wy - plate, wy, DP, T + 0.02, M.timber);
    // posts: at the corners, beside every opening, and between them (no more than 1.5 m apart)
    const posts = new Set([-half + 0.14, half - 0.14]);
    for (const [u0, u1] of holes[side]) { posts.add(u0 - 0.13); posts.add(u1 + 0.13); }
    let sorted = [...posts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < sorted.length; i++) {
      const gap = sorted[i + 1] - sorted[i], m = Math.floor(gap / 1.5);
      if (holes[side].some(([u0, u1]) => sorted[i] < u1 && sorted[i + 1] > u0)) continue;   // (no post in an opening)
      for (let j = 1; j <= m; j++) posts.add(sorted[i] + gap * j / (m + 1));
    }
    sorted = [...posts].sort((a, b) => a - b);
    for (const u of sorted) if (Math.abs(Math.abs(u) - (half - 0.14)) > 1e-6) wbox(side, u - 0.12, u + 0.12, yb + sill, wy - plate, DP, T, M.timber);   // (the corners' stand already)
    // the rail between the posts, the openings left out; over and under a window its own short rails
    for (const [a, b] of cut(side, -half + (fb ? 0.27 : 0.2), half - (fb ? 0.27 : 0.2), yr - 0.09, yr + 0.09, 0)) wbox(side, a, b, yr - 0.09, yr + 0.09, DP + 0.005, T - 0.03, M.timber);
    for (const [u0, u1, v0, v1] of holes[side]) {
      if (v0 > yb + sill + 0.2) wbox(side, u0 - 0.02, u1 + 0.02, v0 - 0.16, v0, DP + 0.005, T - 0.03, M.timber);
      if (v1 < wy - plate - 0.2) wbox(side, u0 - 0.02, u1 + 0.02, v1, v1 + 0.16, DP + 0.005, T - 0.03, M.timber);
    }
    // braces: in the bay at either corner, from the sill up into the corner post (where the bay has no opening)
    for (const [i0, i1, dir] of [[0, 1, 1], [sorted.length - 1, sorted.length - 2, -1]]) {
      const a = sorted[i0], b = sorted[i1], wdt = Math.abs(b - a);
      if (wdt < 0.7 || wdt > 1.9 || holes[side].some(([u0, u1]) => Math.min(a, b) < u1 && Math.max(a, b) > u0)) continue;
      const u0 = b - dir * 0.1, y0 = yb + sill + 0.05, u1 = a + dir * 0.1, y1 = yr - 0.12, len = Math.hypot(u1 - u0, y1 - y0), ang = Math.atan2(y1 - y0, u1 - u0);
      const [x, y, z] = S.P((u0 + u1) / 2, (y0 + y1) / 2, DP + 0.01);
      if (S.along === 'x') k.box(len, 0.15, T - 0.08, M.timber, x, y, z, 0, 0, ang); else k.box(T - 0.08, 0.15, len, M.timber, x, y, z, -ang, 0, 0);   // (thinner than rail and post it runs into)
    }
    // the daub between the timbers: set back from their faces outside and inside (flush it would lie in their plane); the openings left out
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = sorted[i] + 0.1, b = sorted[i + 1] - 0.1; if (b - a < 0.05) continue;
      const lo = yb + sill - 0.02, hi = wy - plate + 0.02;
      const hole = holes[side].find(([u0, u1]) => b > u0 + 0.005 && a < u1 - 0.005);
      if (!hole) wbox(side, a, b, lo, hi, 0.155, 0.13, M.plaster);
      else {
        if (hole[2] > lo + 0.05) wbox(side, a, b, lo, hole[2], 0.155, 0.13, M.plaster);
        if (hole[3] < hi - 0.05) wbox(side, a, b, hole[3], hi, 0.155, 0.13, M.plaster);
      }
    }
  }
}

/**
 * A framed gable (the triangle over a short wall): daub up to the roof, studs, a collar and a king post over it.
 * sz: -1 the front, +1 the back; roofY(x): the roof's underside over x; hw, hd: half the house's width and depth
 */
export function frameGable(c, sz) {
  const { k, M, wy, hw, hd, roofY } = c;
  // the daub: one piece that follows the roof (a finger up into its boards), not strips that stand out through it
  k.put(prismG([[-hw, wy], [hw, wy], [hw, wy + 0.02], [0, roofY(0) + 0.02], [-hw, wy + 0.02]], 0.2, M.plaster), M.plaster, 0, 0, sz * (hd - 0.19));
  // (the studs' faces a finger behind the collar's, the collar's behind the cross's before them: houses.js)
  const post = (x, top) => { if (top - wy > 0.25) k.box(0.2, top - wy, 0.26, M.timber, x, (wy + top) / 2, sz * (hd - 0.13)); };
  post(0, roofY(0.1) + 0.02);
  for (let x = 1.25; x < hw - 0.5; x += 1.25) for (const a of [-1, 1]) post(a * x, roofY(x + 0.1) - 0.02);
  // a collar two thirds up, as wide as the roof is there
  const yc = wy + (roofY(0) - wy) * 0.58, xc = hw * (1 - 0.58) - 0.05;
  if (xc > 0.4) k.box(xc * 2, 0.18, 0.29, M.timber, 0, yc, sz * (hd - 0.115));
}

/**
 * A carved head on the end of a barge board, looking out and up along it: neck, brow, open jaws, a crest.
 * (x, y): where the board ends, z: its plane, s: which slope's board (-1 | 1), pitch: the roof's
 */
let headGeo = null;
export function dragonHead(k, M, x, y, z, s, pitch) {
  if (!headGeo) {
    const sh = new THREE.Shape();
    // the outline, x along the board (0 = its end), y across it; some 0.9 m long
    sh.moveTo(-0.12, -0.16); sh.lineTo(0.1, -0.16);
    sh.bezierCurveTo(0.3, -0.16, 0.42, -0.08, 0.5, 0.06);        // the throat, bending up
    sh.lineTo(0.78, 0.02);                                        // the lower jaw
    sh.lineTo(0.8, 0.07); sh.lineTo(0.56, 0.16);                  // its tip, the mouth's corner
    sh.lineTo(0.86, 0.2);                                         // the upper jaw
    sh.bezierCurveTo(0.9, 0.27, 0.84, 0.33, 0.76, 0.34);          // the snout
    sh.lineTo(0.6, 0.38);                                         // the brow
    sh.lineTo(0.5, 0.56); sh.lineTo(0.44, 0.4);                   // a horn
    sh.lineTo(0.32, 0.5); sh.lineTo(0.3, 0.36);                   // the crest
    sh.lineTo(0.16, 0.42); sh.lineTo(0.16, 0.28);
    sh.bezierCurveTo(0.05, 0.2, -0.05, 0.16, -0.12, 0.16);        // the neck's back
    sh.closePath();
    const eye = new THREE.Path(); eye.absellipse(0.66, 0.28, 0.035, 0.028, 0, Math.PI * 2, true); sh.holes.push(eye);
    headGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1, curveSegments: 6 });
    headGeo.translate(0, 0, -0.045);
  }
  // the board runs up its slope towards the ridge and past it: along (-s cos, sin)
  const g = headGeo.clone();
  if (s > 0) g.scale(-1, 1, 1), g.index && g.setIndex([...g.index.array].reverse());
  if (s > 0 && !g.index) { const p = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv; for (let i = 0; i < p.count; i += 3) for (const a of [p, nrm, uv]) { const n = a.itemSize, t = a.array.slice((i + 1) * n, (i + 2) * n); a.array.copyWithin((i + 1) * n, (i + 2) * n, (i + 3) * n); a.array.set(t, (i + 2) * n); } g.computeVertexNormals(); }
  k.put(g, M.timber, x, y, z, 0, 0, s > 0 ? -pitch : pitch);
}

// ------------------------------------------------------------------------------------- the place's own structures
// one side of a pyramid roof and the like: a triangle or a four-sided face with the picture by its own metres
function face(k, mat, a, b, c, d = null) {
  const g = new THREE.BufferGeometry(), V = d ? [a, b, c, a, c, d] : [a, b, c], s = 1 / ((mat.userData && mat.userData.meters) || 1);
  const u = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a)), ul = u.length(); u.normalize();
  const nrm = new THREE.Vector3().crossVectors(u, new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a))).normalize(), v = new THREE.Vector3().crossVectors(nrm, u);
  const P = [], N = [], U = [];
  for (const p of V) { const q = new THREE.Vector3(...p).sub(new THREE.Vector3(...a)); P.push(...p); N.push(nrm.x, nrm.y, nrm.z); U.push(q.dot(u) * s, q.dot(v) * s); }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
  k.put(g, mat); return ul;
}

// a gate tower: field stone below, a boarded storey standing out over it on beams, a steep shingled cap, a pennant
function tower(k, M, R, ground, t, cloth) {
  const [x, z] = t.at, w = t.size || 2.6, hw = w / 2, y0 = Math.min(ground.height(x - hw, z - hw), ground.height(x + hw, z - hw), ground.height(x - hw, z + hw), ground.height(x + hw, z + hw));
  const hs = t.stone || 2.5, ht = t.h || 5.4, j = 0.22, uw = hw + j;                 // the stone's height, the walls' top, how far the storey stands out
  k.box(w, hs + 0.6, w, M.stone, x, y0 + hs / 2 - 0.3, z);
  for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let u = -hw + 0.2; u < hw; u += 0.4)
    k.put(stoneG(R(0.15, 0.24), M.stone), M.stone, x + (ax ? ax * (hw + 0.03) : u), y0 + R(0.05, 0.3), z + (az ? az * (hw + 0.03) : u), R(0, 3), R(0, 3), R(0, 3), 1.2, 0.85, 1.2);
  // the beams the storey lies on, their ends out past the stone; the storey's frame and boards; slits to shoot from
  for (const u of [-hw + 0.2, 0, hw - 0.2]) { k.box(w + 2 * j + 0.3, 0.2, 0.2, M.timber, x, y0 + hs + 0.1, z + u); k.box(0.2, 0.2, w + 2 * j + 0.3, M.timber, x + u, y0 + hs + 0.3, z); }
  const yb = y0 + hs + 0.4, yt = y0 + ht;
  // (seen from below, the storey's parts end at three heights: the posts hang lowest, the boards end highest)
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.box(0.22, yt - yb + 0.06, 0.22, M.timber, x + sx * (uw - 0.11), (yb + yt) / 2 - 0.03, z + sz * (uw - 0.11));
  for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const cx = x + ax * (uw - 0.1), cz = z + az * (uw - 0.1), len = 2 * uw - 0.44;
    for (const [a, b] of [[-len / 2, -0.09], [0.09, len / 2]]) {                    // the boards either side of the slit
      if (ax) k.box(0.08, yt - yb - 0.04, b - a, M.planks, cx, (yb + yt) / 2 + 0.02, z + (a + b) / 2); else k.box(b - a, yt - yb - 0.04, 0.08, M.planks, x + (a + b) / 2, (yb + yt) / 2 + 0.02, cz);
    }
    const ys = yb + (yt - yb) * 0.55;                                                // over and under the slit; the dark behind it
    for (const [lo, hi] of [[yb + 0.04, ys - 0.45], [ys + 0.45, yt]]) { if (ax) k.box(0.08, hi - lo, 0.18, M.planks, cx, (lo + hi) / 2, z); else k.box(0.18, hi - lo, 0.08, M.planks, x, (lo + hi) / 2, cz); }
    if (ax) k.box(0.02, 0.9, 0.18, M.char, cx - ax * 0.05, ys, z); else k.box(0.18, 0.9, 0.02, M.char, x, ys, cz - az * 0.05);
    // the rails round it, a finger proud of the posts: two run the whole width, the other two butt between them
    for (const yy of [yb + 0.09, yt - 0.09]) { if (ax) k.box(0.15, 0.18, 2 * uw + 0.06, M.timber, x + ax * (uw - 0.045), yy, z); else k.box(2 * uw - 0.24, 0.18, 0.15, M.timber, x, yy, z + az * (uw - 0.045)); }
  }
  // the cap: four steep sides of shingles out over the walls, a spike, a pennant in the place's colour
  const e = uw + 0.35, ye = yt - 0.12, ya = yt + (t.cap || 2.3), A = [x, ya, z];
  const C = [[x - e, ye, z + e], [x + e, ye, z + e], [x + e, ye, z - e], [x - e, ye, z - e]];
  for (let i = 0; i < 4; i++) face(k, M.shingle, C[i], C[(i + 1) % 4], A);
  face(k, M.planks, C[3], C[2], C[1], C[0]);                                         // (its underside, seen from the road)
  k.cyl(0.035, 0.02, 1.3, M.iron, 6, x, ya + 0.55, z);
  if (cloth) { const g = new THREE.PlaneGeometry(0.7, 0.34); g.translate(0.37, 0, 0); k.put(g, cloth, x, ya + 0.98, z, 0, t.wind || 0.5); }   // (the cloth is drawn from both sides: one sheet, not two in one plane)
}

/** What p.shire names, into the kit k: the gate towers and the walk between them ({towers: [{at, size, h}], walk}), a roof over each lesser gate (gateRoofs). */
export function buildShire(p, ox, oz, M, ground, k, bare, R) {
  const S = p.shire || {}, out = [];
  if (Array.isArray(S.towers)) {
    const cloth = S.colour && M.cloth ? M.cloth(S.colour) : null; if (cloth) cloth.side = THREE.DoubleSide;
    for (const t of S.towers) { tower(k, M, R, ground, { ...t, at: [t.at[0] + ox, t.at[1] + oz] }, cloth); bare.push([t.at[0] + ox, t.at[1] + oz, (t.size || 2.6) / 2 + 0.35, (t.size || 2.6) / 2 + 0.35, 0]); }
    // the walk between two towers, over the gate: beams, boards, a rail on either side
    if (S.walk && S.towers.length >= 2) {
      const [a, b] = S.towers, hwA = (a.size || 2.6) / 2, x0 = Math.min(a.at[0], b.at[0]) + hwA + ox, x1 = Math.max(a.at[0], b.at[0]) - hwA + ox, z = a.at[1] + oz;
      const y = Math.max(ground.height(x0, z), ground.height(x1, z)) + (S.walk.y || 4.7), wd = S.walk.width || 1.5, len = x1 - x0, cx = (x0 + x1) / 2;
      for (const s of [-1, 1]) k.box(len + 0.5, 0.24, 0.2, M.timber, cx, y - 0.12, z + s * (wd / 2 - 0.1));
      k.box(len + 0.04, 0.07, wd + 0.06, M.planks, cx, y + 0.035, z);   // (the boards out past the rail's posts: their edge is not the posts' face)
      for (const s of [-1, 1]) {
        k.box(len, 0.08, 0.16, M.timber, cx, y + 1.04, z + s * (wd / 2 - 0.05));   // (the hand rail lies on the posts, wider than they)
        const n = Math.max(2, Math.round(len / 1.1));
        for (let i = 0; i <= n; i++) k.box(0.1, 1.0, 0.1, M.timber, x0 + 0.05 + (len - 0.1) * i / n, y + 0.5, z + s * (wd / 2 - 0.05));
        for (let i = 0; i < n; i++) { const xa = x0 + 0.05 + (len - 0.1) * (i + 0.5) / n, l = (len - 0.1) / n; k.box(Math.hypot(l, 0.9) - 0.12, 0.07, 0.04, M.timber, xa, y + 0.5, z + s * (wd / 2 - 0.05), 0, 0, (i % 2 ? 1 : -1) * Math.atan2(0.9, l)); }
      }
    }
  }
  // a little shingled roof over each lesser gate: a block on either post, a purlin, rafters, two slopes
  for (const g of (S.gateRoofs && p.fence && p.fence.gates) || []) {
    if (g.main) continue;
    const f = p.fence.rect, ax = g.side === 'n' || g.side === 's', mid = (g.at[0] + g.at[1]) / 2, P = (g.at[1] - g.at[0]) / 2 + 0.32;
    const cx = (ax ? mid : (g.side === 'e' ? f[2] : f[0])) + ox, cz = (ax ? (g.side === 's' ? f[3] : f[1]) : mid) + oz, y0 = ground.height(cx, cz);
    const B = (u, v, w, h, d, y, mat, rx = 0) => ax ? k.box(w, h, d, mat, cx + u, y0 + y, cz + v, rx, 0, 0) : k.box(d, h, w, mat, cx + v, y0 + y, cz + u, 0, 0, -rx);
    for (const s of [-1, 1]) { const yp = ground.height(ax ? cx + s * P : cx, ax ? cz : cz + s * P) - y0; B(s * P, 0, 0.56, 0.34, 0.56, yp + 4.6, M.timber); B(s * P, 0, 0.16, 0.34, 2.0, yp + 4.86, M.timber); }
    const yr = 5.05, half = P + 0.75, a = 0.62, sl = 1.25;
    B(0, 0, half * 2, 0.16, 0.16, yr + 0.02, M.timber);
    for (const s of [-1, 1]) {
      B(0, s * sl * Math.cos(a) / 2, half * 2 + 0.1 + (s > 0 ? 0.06 : 0), 0.07, sl, yr + 0.16 - sl * Math.sin(a) / 2, M.shingle, s * a);   // (one slope a finger longer: where they cross at the ridge their ends do not lie in one plane)
      B(0, s * (sl * Math.cos(a) - 0.06), half * 2 - 0.1, 0.12, 0.12, yr + 0.08 - sl * Math.sin(a) + 0.02, M.timber);
      for (let i = 0; i <= 3; i++) B(-half + 0.25 + (half * 2 - 0.5) * i / 3, s * sl * Math.cos(a) / 2, 0.1, 0.1, sl - 0.1, yr + 0.08 - sl * Math.sin(a) / 2, M.timber, s * a);
    }
    for (const s of [-1, 1]) B(0, s * 0.1, half * 2 + 0.22 + (s > 0 ? 0.06 : 0), 0.05, 0.3, yr + 0.2, M.shingle, s * 0.5);
  }
  return out;
}

/** the smoke louver on a hall's ridge: four short posts out of the roof, a little roof of its own over them */
export function louver(k, M, ridge, roofMat) {
  const len = 2.6, a = 0.7, sl = 1.15, top = ridge + 1.45;
  // (the posts end under the plates, the short plates butt between the long ones, the king pieces stand on them)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.13, 1.19, 0.13, M.timber, sx * 0.5, ridge + 0.27, sz * (len / 2 - 0.35));
  for (const sx of [-1, 1]) k.box(0.13, 0.13, len - 0.3, M.timber, sx * 0.5, ridge + 0.93, 0);
  for (const sz of [-1, 1]) k.box(0.87, 0.13, 0.13, M.timber, 0, ridge + 0.93, sz * (len / 2 - 0.35));
  for (const s of [-1, 1]) k.box(sl, 0.2, len + (s > 0 ? 0.06 : 0), roofMat, s * sl * Math.cos(a) / 2, top - sl * Math.sin(a) / 2, 0, 0, 0, -s * a);
  k.box(0.2, 0.2, len + 0.12, roofMat, 0, top + 0.06, 0, 0, 0, Math.PI / 4);
  for (const sz of [-1, 1]) k.box(0.1, top - 0.05 - (ridge + 0.995), 0.1, M.timber, 0, (top - 0.05 + ridge + 0.995) / 2, sz * (len / 2 - 0.35));
}

/** a market stall (its front at -z): four posts, a counter, an awning of dyed cloth, goods on the boards */
export function stall(k, M, R, p) {
  const w = 2.5, d = 1.3, hf = 2.05, hb = 2.5;
  // (the posts end under the beams, the side rails butt between the posts: no timber lies in another)
  for (const sx of [-1, 1]) { k.box(0.1, hf - 0.08, 0.1, M.timber, sx * w / 2, (hf - 0.08) / 2, -d / 2); k.box(0.1, hb - 0.08, 0.1, M.timber, sx * w / 2, (hb - 0.08) / 2, d / 2); k.box(0.07, 0.07, d - 0.1, M.timber, sx * w / 2, 0.86, 0); }
  for (const [z, y] of [[-d / 2, hf - 0.04], [d / 2, hb - 0.04]]) k.box(w + 0.3, 0.08, 0.08, M.timber, 0, y, z);
  k.box(w - 0.1, 0.06, 0.74, M.planks, 0, 0.93, -d / 2 + 0.4);                      // the counter, a board under it, a back shelf
  k.box(w - 0.1, 0.5, 0.04, M.planks, 0, 0.62, -d / 2 + 0.05);
  k.box(w - 0.1, 0.05, 0.36, M.planks, 0, 1.45, d / 2 - 0.2);
  // the awning: a cloth from the back beam to the front one and a hand's breadth on, sagging between them
  const cloth = M.cloth(p.color || '#8a2a22'); cloth.side = THREE.DoubleSide;
  const g = new THREE.PlaneGeometry(w + 0.5, 1, 6, 6), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const u = P.getX(i) / (w + 0.5), v = P.getY(i) + 0.5, z = d / 2 + 0.12 - v * (d + 0.55);
    const y = hb + 0.02 - v * (hb - hf + 0.2) - Math.sin(Math.min(1, v * 1.25) * Math.PI) * 0.07 * (1 - 3 * u * u) - (v > 0.9 ? (v - 0.9) * 1.6 : 0);
    P.setXYZ(i, P.getX(i), y, z);
  }
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w + 0.5) / 0.5, uv.getY(i) * (d + 0.6) / 0.5);
  g.computeVertexNormals(); k.put(g, cloth);
  // goods: sacks, a crate, jars, loaves
  for (let i = 0; i < 2; i++) {   // a filled sack: slumped on the board, its neck tied
    const x = -0.85 + i * 0.42, z = -d / 2 + 0.42 + R(-0.05, 0.05);
    k.put(new THREE.SphereGeometry(0.2, 12, 8), M.sack, x, 1.09, z, 0, R(0, 3), 0, 1, 0.72, 0.92);
    k.cyl(0.035, 0.1, 0.1, M.sack, 8, x, 1.25, z); k.cyl(0.06, 0.03, 0.05, M.sack, 8, x, 1.32, z);
  }
  k.box(0.46, 0.26, 0.36, M.planks, 0.1, 1.09, -d / 2 + 0.42, 0, R(-0.2, 0.2), 0);
  for (let i = 0; i < 4; i++) k.put(new THREE.SphereGeometry(0.075, 8, 6), M.clay, 0.0 + i * 0.07 + R(-0.02, 0.02), 1.27, -d / 2 + 0.36 + (i % 2) * 0.1, 0, 0, 0, 1, 0.8, 1);
  for (let i = 0; i < 3; i++) { const x = 0.62 + i * 0.25; k.cyl(0.07, 0.09, 0.22, M.clay, 10, x, 1.07, -d / 2 + 0.4 + R(-0.06, 0.06)); k.cyl(0.045, 0.06, 0.07, M.clay, 8, x, 1.21, -d / 2 + 0.4); }
  for (let i = 0; i < 3; i++) k.cyl(0.1, 0.12, 0.3, M.clay, 10, -0.8 + i * 0.8, 1.63, d / 2 - 0.2);
  k.box(0.5, 0.4, 0.4, M.planks, -0.7, 0.2, 0.25, 0, 0.2, 0); k.put(new THREE.SphereGeometry(0.26, 12, 8), M.sack, 0.6, 0.17, 0.28, 0, 0, 0, 1, 0.7, 1); k.cyl(0.04, 0.13, 0.12, M.sack, 8, 0.6, 0.38, 0.28); k.cyl(0.07, 0.035, 0.06, M.sack, 8, 0.6, 0.46, 0.28);
}

/** a rune stone: an upright slab of rock, runes cut into both faces that glow (returns what is not part of the kit) */
let runeTex = null;
export function runestone(k, M, R, p) {
  const h = Math.max(1.8, Math.min(3.6, Number(p.h) || 2.8)), rock = M.rock || M.stone;
  const g = new THREE.CylinderGeometry(0.42, 0.62, h + 0.4, 4, 5), P = g.attributes.position;
  g.rotateY(Math.PI / 4);
  for (let i = 0; i < P.count; i++) {   // flattened to a slab, the top slanted, the edges worn
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), t = (y + (h + 0.4) / 2) / (h + 0.4);
    P.setXYZ(i, x + Math.sin(y * 3.1 + z * 5) * 0.025, y + (t > 0.99 ? x * 0.35 : 0), z * 0.42 + Math.sin(y * 2.3 + x * 4) * 0.012);
  }
  g.computeVertexNormals();
  k.put(g, rock, 0, (h + 0.4) / 2 - 0.4, 0);
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + R(0, 0.5); k.put(stoneG(R(0.12, 0.2), M.stone), M.stone, Math.cos(a) * 0.62, 0.05, Math.sin(a) * 0.4, R(0, 3), R(0, 3), R(0, 3), 1.2, 0.7, 1.1); }
  if (!runeTex) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 1024; const x = c.getContext('2d');
    x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round'; x.shadowColor = '#fff'; x.shadowBlur = 10;
    // staves: an upright stroke with branches, as runes are cut; a ring with a knot over them
    const S = (() => { let s = 4711; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    x.lineWidth = 7; x.beginPath(); x.arc(128, 150, 70, 0, Math.PI * 2); x.stroke();
    x.lineWidth = 5; x.beginPath(); for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 - Math.PI / 2; x.moveTo(128 + Math.cos(a) * 70, 150 + Math.sin(a) * 70); x.lineTo(128 + Math.cos(a + 2.1) * 70, 150 + Math.sin(a + 2.1) * 70); } x.stroke();
    x.lineWidth = 8;
    for (let r = 0; r < 6; r++) for (let cI = 0; cI < 2; cI++) {
      const cx = 82 + cI * 92, y0 = 290 + r * 118, y1 = y0 + 84; x.beginPath(); x.moveTo(cx, y0); x.lineTo(cx, y1);
      const n = 1 + Math.floor(S() * 3);
      for (let j = 0; j < n; j++) { const ya = y0 + S() * 60, dir = S() < 0.5 ? -1 : 1, up = S() < 0.5 ? -1 : 1; x.moveTo(cx, ya); x.lineTo(cx + dir * 26, ya + up * 24); if (S() < 0.4) x.lineTo(cx, ya + up * 48); }
      x.stroke();
    }
    runeTex = new THREE.CanvasTexture(c); runeTex.colorSpace = THREE.SRGBColorSpace; runeTex.anisotropy = 4;
  }
  const col = new THREE.Color(p.color || '#58c8ff');
  const m = new THREE.MeshBasicMaterial({ map: runeTex, color: col.clone().multiplyScalar(1.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const out = [];
  for (const s of [-1, 1]) {
    // on the face: the slab leans in towards its top (0.62 -> 0.42 over its height, flattened by 0.42, the square's corner turned to the side)
    const zb = 0.62 * Math.SQRT1_2 * 0.42, zt = 0.42 * Math.SQRT1_2 * 0.42, lean = Math.atan2(zb - zt, h + 0.4);
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.5, h * 0.82), m);
    pl.position.set(0, h * 0.5 + 0.02, s * ((zb + zt) / 2 + 0.012 - 0.2 * (zb - zt) * (0.1))); pl.rotation.order = 'YXZ'; pl.rotation.y = s > 0 ? 0 : Math.PI; pl.rotation.x = -lean;
    pl.matrixAutoUpdate = true; out.push(pl);
  }
  const hl = halo(2.6, col.getHex(), 0.22); hl.sp.material.opacity = 0.22; hl.sp.position.set(0, h * 0.55, 0); out.push(hl.sp);   // (it glows by day and night)
  return out;
}
