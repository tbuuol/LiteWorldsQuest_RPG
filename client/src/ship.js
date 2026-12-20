// The pirates' galleon, built here from its lines (no model file): a hull lofted from stations (keel, a round
// bilge, tumblehome, a sheer that steps up to the quarterdeck and the forecastle, a raked stem, a square transom with
// windows and a gallery), carvel planking with wales, a second skin inside (the hull has thickness), gun ports cut
// through both skins with their lids raised, five decks to the plan of the place's file (hold, gun deck, main deck,
// quarterdeck over the cabin, forecastle), their beams and knees, stairs with real steps, three masts with tops,
// yards and furled sails, shrouds with ratlines, stays, a bowsprit over the beakhead, a figurehead, an anchor cable
// down into the water, lanterns, the wheel, a capstan, cannon on carriages, hammocks, barrels, crates and ballast.
// Its own frame: the origin midships on the waterline, x across, y up, z along, the bow at +z.
//
// It lies to its anchor and moves as a heavy ship does: the sea's height (water.js) is read at points of the hull;
// what the water would do with it (lift it, trim it, heel it) is followed slowly, as a mass on a spring does, and the
// gusts lean on the rigging. Only the picture moves: walking and what stops one are reckoned in the ship at rest, and
// whoever is aboard is carried by the same motion (carry()).

import * as THREE from 'three';
import { boxG, cylG, latheG, discG, stoneG, rng, kit, halo, row, barrelG, tinted, K } from './build.js';
import { wind } from './wind.js';

const ZB = 8, D0 = 3.2, HB = 5.2, TW = 0.22;          // where the bow begins to close; draught; half beam; the side's thickness
const DECK = { hold: -1.6, gun: 0.9, main: 3.4, quarter: 6.0, fore: 5.2 };
const MASTS = [{ z: -15, r: 0.45, k: 0.76, name: 'mizzen' }, { z: 0, r: 0.5, k: 1, name: 'main' }, { z: 13, r: 0.4, k: 0.9, name: 'fore' }];
const PORTS = [-18, -13.5, -9, -4.5, 3, 7.5];         // the gun ports' middles along the ship (each side)
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- the lines ------------------------------------------------------------------------------------------------------
const zEnd = y => 21.5 + 2.5 * Math.pow(Math.max(0, y + D0) / D0, 0.7);                         // the stem: how far forward the hull reaches at a height
const sheer = zn => 4.5 + 2.6 * (1 - sm(-12.2, -11.8, zn)) + 1.7 * sm(13.78, 14.2, zn) + 0.3 * (zn / 24) * (zn / 24);   // the rail's height
const nomOf = (y, z) => z <= ZB ? z : ZB + 17 * Math.min(1, (z - ZB) / (zEnd(y) - ZB));          // a spot's place along the ship as the sheer counts it
/** half the hull's breadth (its outside) at height y, z along; zn: its place as the sheer counts it */
function half(y, z, zn = nomOf(y, z)) {
  let pf = 1;
  if (z > ZB) { const u = Math.min(1, (z - ZB) / (zEnd(y) - ZB)), pb = y <= 1 ? 1.5 : y >= 3.4 ? 2.5 : 1.5 + (y - 1) / 2.4; pf = Math.pow(Math.max(0, 1 - Math.pow(u, pb)), 1 / pb); }   // (a fine entrance: the decks narrow so)
  else if (z < -8) pf = 1 - 0.07 * Math.pow((-z - 8) / 16, 2);
  const ym = 0.5; let f;
  if (y <= ym) {
    const t = Math.max(0, Math.min(1, (y + D0) / (ym + D0))), n = 1.8;   // (a rising floor: the hold is narrow)
    f = Math.pow(1 - Math.pow(1 - t, n), 1 / n);
    if (z < -6 && y < 0) f *= 1 - 0.75 * Math.pow(Math.min(1, (-z - 6) / 18), 2) * Math.pow(Math.min(1, -y / D0), 0.7);   // the run aft, under water
  } else {
    const th = z > 10 ? 0.08 * Math.max(0, 1 - (z - 10) / 4) : 0.08, S = sheer(zn);
    f = 1 - th * Math.pow(Math.max(0, Math.min(1.2, (y - ym) / (S - ym))), 1.6);                  // tumblehome (none at the bow: it flares)
  }
  return HB * pf * f;
}
const inside = (y, z) => Math.max(0, half(y, z) - TW);   // half the breadth inside the planking

// the stations (fixed places aft of the bow's closing, shares of the way to the stem forward of it) and the rows
function stations(gate) {
  let st = [];
  for (let z = -24; z <= ZB + 1e-6; z += 1.5) {
    const zz = Math.round(z * 100) / 100;
    if (PORTS.includes(zz)) { st.push({ z: zz - 0.45, zn: zz - 0.45 }, { z: zz + 0.45, zn: zz + 0.45, port: false }); st[st.length - 2].port = true; }
    else if (zz === -12) st.push({ z: -12.2, zn: -12.2 }, { z: -11.8, zn: -11.8 });
    else st.push({ z: zz, zn: zz });
  }
  if (st[st.length - 1].z < ZB - 1e-6) st.push({ z: ZB, zn: ZB });
  if (gate) { for (const z of gate) if (z > -23 && z < ZB - 0.2 && !st.some(q => Math.abs(q.z - z) < 0.2)) st.push({ z, zn: z }); st.sort((a, b) => a.z - b.z); }   // the entry port's edges
  for (const q of [0.09, 0.18, 0.27, 0.34, 0.365, 0.45, 0.55, 0.65, 0.74, 0.82, 0.88, 0.93, 0.965, 0.985, 1]) st.push({ q, zn: ZB + 17 * q });
  return st;
}
const ROW_PORT = 8;   // the row at a port's sill (the port is the cell above it)
function rowsOf(zn) {
  const S = sheer(zn), ys = [];
  for (let k = 0; k <= 6; k++) ys.push(-D0 + (D0 + 0.2) * Math.pow(k / 6, 0.85));
  ys.push(0.9, 1.45, 2.25, 2.9, 3.4, 3.4 + (S - 3.4) / 3, 3.4 + (S - 3.4) * 2 / 3, S);
  return ys;
}
const zOf = (s, y) => s.q == null ? s.z : ZB + (zEnd(y) - ZB) * s.q;

// ---- small helpers for meshes made point by point ---------------------------------------------------------------------
/** quads gathered as flat-shaded triangles: quad(a, b, c, d) with a..d [x, y, z], seen from where they run anticlockwise */
function sheet(mat) {
  const pos = [], uv = [], k = K(mat);
  const tri = (a, b, c) => { for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); uv.push((p[3] ?? p[0]) * k, (p[4] ?? p[2]) * k); } };
  return {
    mat, tri,
    quad(a, b, c, d) { tri(a, b, c); tri(a, c, d); },
    /** a quad whose face must look towards (nx, ny, nz): turned if it does not */
    face(a, b, c, d, nx, ny, nz) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
      if (dot >= 0) this.quad(a, b, c, d); else this.quad(a, d, c, b);
    },
    get empty() { return pos.length === 0; },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    },
  };
}
const meshOf = (g, mat, shadow = true) => { const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; return m; };

/**
 * def: the place's `ship` ({at: [x, z], sea, len, beam}); p: the place's file (its floors tell where the gangway
 * lies, its docks where the ship is made fast); M: the places' materials; lights: the places' light sources;
 * ground: the land (the sea's level). Returns { group, extras (what joins ship and shore), solids, waterline,
 * update(t, dt, sea, eye), carry(obj), weight(x, y, z) }.
 */
export function buildShip(def, p, ox, oz, M, lights, ground) {
  const cx = ox + def.at[0], cz = oz + def.at[1], sea = typeof def.sea === 'number' ? def.sea : ground.meta.sea;
  const R = rng(4711);
  const oak = tinted(M.planks, new THREE.Color(1.15, 0.92, 0.66)), tar = tinted(M.planks, new THREE.Color(0.42, 0.33, 0.26));
  const pale = tinted(M.planks, new THREE.Color(1.5, 1.45, 1.3), { roughness: 1 }), wale = tinted(M.timber, new THREE.Color(0.38, 0.3, 0.24));
  const deckM = tinted(M.planks, new THREE.Color(1.75, 1.6, 1.3)), red = tinted(M.planks, new THREE.Color(1.5, 0.3, 0.2));
  const rope = tinted(M.plaster, new THREE.Color(0.2, 0.16, 0.12), { roughness: 1 }), hemp = tinted(M.plaster, new THREE.Color(1.15, 0.95, 0.65), { roughness: 1 });
  const sail = M.cloth('#6a6250'), gilt = new THREE.MeshStandardMaterial({ color: 0xb8892e, roughness: 0.45, metalness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1c2a30, roughness: 0.2, metalness: 0.2, emissive: 0xffa850, emissiveIntensity: 0, side: THREE.DoubleSide });
  const lampGlass = new THREE.MeshStandardMaterial({ color: 0x3a2a14, roughness: 0.3, emissive: 0xffb050, emissiveIntensity: 0 });
  const paper = new THREE.MeshStandardMaterial({ map: chartTexture(), roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });

  const group = new THREE.Group(); group.position.set(cx, sea, cz);
  const far = new THREE.Group(), near = new THREE.Group(), inner = new THREE.Group();   // seen from afar; within 250 m; within 80 m
  group.add(far, near, inner);
  const solids = [];   // what stops one aboard beyond the place's own solids: [cx, cz, hx, hz, deg, h, lo, hi] in the world
  const solid = (x, z, hx, hz, lo, hi) => solids.push([cx + x, cz + z, hx, hz, 0, hi - lo, sea + lo, sea + hi]);

  // the gangway: a sloping floor of the place that reaches from outside the hull onto the main deck
  let gang = null;
  for (const f of Array.isArray(p.floors) ? p.floors : []) {
    if (!f || !Array.isArray(f.rect) || !Array.isArray(f.y)) continue;
    const x0 = Math.min(f.rect[0], f.rect[2]) + ox - cx, x1 = Math.max(f.rect[0], f.rect[2]) + ox - cx, z0 = Math.min(f.rect[1], f.rect[3]) + oz - cz, z1 = Math.max(f.rect[1], f.rect[3]) + oz - cz;
    if (f.along !== 'x' || z1 < -23 || z0 > 21 || !(Math.max(Math.abs(x0), Math.abs(x1)) > 5.6) || Math.min(Math.abs(x0), Math.abs(x1)) > 5.2) continue;
    const side = x0 + x1 > 0 ? 1 : -1, yIn = (side > 0 ? f.y[0] : f.y[1]) - sea, yOut = (side > 0 ? f.y[1] : f.y[0]) - sea;
    gang = { side, z0, z1, xIn: side > 0 ? x0 : x1, xOut: side > 0 ? x1 : x0, yIn, yOut };
    break;
  }
  const gate = gang ? [gang.z0 - 0.15, gang.z1 + 0.15] : null;   // the entry port: the bulwark is open there

  // ---- the hull: two skins, the cells of the gun ports and of the entry port left out ---------------------------------
  const ST = stations(gate), NI = ST.length, NJ = rowsOf(0).length;
  const P = (sx, inn) => {   // the points of one side's skin
    const a = new Float32Array(NI * NJ * 3);
    ST.forEach((s, i) => rowsOf(s.zn).forEach((y, j) => {
      const z = zOf(s, y), h = half(y, z, s.zn), o = (i * NJ + j) * 3;
      a[o] = sx * (inn ? Math.max(0, h - TW) : h); a[o + 1] = y; a[o + 2] = z;
    }));
    return a;
  };
  const gateCell = (i, j) => gate && j >= 11 && ST[i].q == null && ST[i + 1].q == null && ST[i].z >= gate[0] - 0.21 && ST[i + 1].z <= gate[1] + 0.21;
  const skin = (sx, inn) => {
    const pts = P(sx, inn), uv = new Float32Array(NI * NJ * 2), kk = K(oak);
    for (let i = 0; i < NI; i++) { let girth = 0; for (let j = 0; j < NJ; j++) { const o = (i * NJ + j) * 3; if (j) girth += Math.hypot(pts[o] - pts[o - 3], pts[o + 1] - pts[o - 2]); uv[(i * NJ + j) * 2] = girth * kk; uv[(i * NJ + j) * 2 + 1] = pts[o + 2] * kk; } }
    const idx = { low: [], top: [] };
    for (let i = 0; i < NI - 1; i++) for (let j = 0; j < NJ - 1; j++) {
      if (ST[i].port && j === ROW_PORT) continue;
      if (gateCell(i, j) && sx === (gang ? gang.side : 0)) continue;
      const a = i * NJ + j, b = a + 1, c = a + NJ + 1, d = a + NJ, out = (sx > 0) !== inn;
      (j < 6 && !inn ? idx.low : idx.top).push(...(out ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex([...idx.low, ...idx.top]); g.computeVertexNormals();
    const part = list => { const q = new THREE.BufferGeometry(); for (const n of ['position', 'uv', 'normal']) q.setAttribute(n, g.attributes[n]); q.setIndex(list); return q; };
    return { pts, low: idx.low.length ? part(idx.low) : null, top: part(idx.top) };
  };
  const trim = sheet(wale), jamb = sheet(oak), redS = sheet(red);
  for (const sx of [1, -1]) {
    const o = skin(sx, false), n = skin(sx, true);
    if (o.low) far.add(meshOf(o.low, pale)); far.add(meshOf(o.top, tar));
    near.add(meshOf(n.top, oak));
    const at = (pts, i, j) => { const q = (i * NJ + j) * 3; return [pts[q], pts[q + 1], pts[q + 2]]; };
    // the rail on top of the side, from skin to skin and a little over
    for (let i = 0; i < NI - 1; i++) {
      if (gateCell(i, 12) && gang && sx === gang.side) continue;
      const a = at(o.pts, i, NJ - 1), b = at(o.pts, i + 1, NJ - 1), c = at(n.pts, i + 1, NJ - 1), d = at(n.pts, i, NJ - 1);
      if (Math.abs(a[0]) < 0.12 && Math.abs(b[0]) < 0.12) continue;
      const up = q => [q[0], q[1] + 0.07, q[2]], wide = (q, w) => [q[0] + sx * w, q[1], q[2]];
      const A = wide(a, 0.07), B = wide(b, 0.07), C = wide(c, -0.07), D = wide(d, -0.07);
      trim.face(up(A), up(B), up(C), up(D), 0, 1, 0); trim.face(A, B, up(B), up(A), sx, 0, 0); trim.face(D, C, up(C), up(D), -sx, 0, 0); trim.face(A, B, C, D, 0, -1, 0);
    }
    // the wales: two thick strakes round the hull
    for (const yw of [0.62, 2.72]) for (let i = 0; i < NI - 1; i++) {
      const e = k => { const s = ST[k], z = zOf(s, yw); return [sx * half(yw, z, s.zn), z, sx * half(yw + 0.24, z, s.zn)]; };
      const [xa, za, xa2] = e(i), [xb, zb, xb2] = e(i + 1);
      if (Math.abs(xa) < 0.08 && Math.abs(xb) < 0.08) continue;
      const w = 0.07 * sx, a0 = [xa + w, yw, za], b0 = [xb + w, yw, zb], a1 = [xa2 + w, yw + 0.24, za], b1 = [xb2 + w, yw + 0.24, zb];
      trim.face(a0, b0, b1, a1, sx, 0, 0); trim.face([xa2, yw + 0.24, za], [xb2, yw + 0.24, zb], b1, a1, 0, 1, 0); trim.face([xa, yw, za], [xb, yw, zb], b0, a0, 0, -1, 0);
    }
    // the gun ports: their reveals through the side, the lids raised on their hinges, a lanyard to each
    ST.forEach((s, i) => {
      if (!s.port) return;
      const j = ROW_PORT, oa = at(o.pts, i, j), ob = at(o.pts, i + 1, j), oc = at(o.pts, i + 1, j + 1), od = at(o.pts, i, j + 1);
      const ia = at(n.pts, i, j), ib = at(n.pts, i + 1, j), ic = at(n.pts, i + 1, j + 1), id = at(n.pts, i, j + 1);
      jamb.face(oa, ob, ib, ia, 0, 1, 0); jamb.face(od, oc, ic, id, 0, -1, 0); jamb.face(oa, od, id, ia, 0, 0, 1); jamb.face(ob, oc, ic, ib, 0, 0, -1);
      const zc = (oa[2] + ob[2]) / 2, xt = Math.abs(od[0]), yt = od[1], cs = Math.cos(0.3), sn = Math.sin(0.3), L = 0.86;
      const h0 = [sx * (xt + 0.04), yt + 0.03], h1 = [sx * (xt + 0.04 + L * cs), yt + 0.03 + L * sn], t = 0.06;
      const lid = (y0, f) => { const a = [h0[0], h0[1] + y0, zc - 0.47], b = [h0[0], h0[1] + y0, zc + 0.47], c = [h1[0], h1[1] + y0, zc + 0.47], d = [h1[0], h1[1] + y0, zc - 0.47]; redS.face(a, b, c, d, 0, f, 0); return [a, b, c, d]; };
      const lo = lid(0, -1), hi = lid(t, 1);
      for (const [u, v] of [[0, 1], [1, 2], [2, 3], [3, 0]]) redS.face(lo[u], lo[v], hi[v], hi[u], lo[u][0] + lo[v][0] - 2 * (h0[0] + h1[0]) / 2, 0, lo[u][2] + lo[v][2] - 2 * zc);
    });
  }
  far.add(meshOf(trim.build(), wale)); near.add(meshOf(jamb.build(), oak)); near.add(meshOf(redS.build(), red));

  // ---- keel, stem, sternpost, rudder, transom, gallery ----------------------------------------------------------------
  const kf = kit(), kn = kit(), ki = kit();   // far, near, inner
  kf.box(0.32, 0.4, 45.6, wale, 0, -D0 - 0.12, -1.3);
  { // the stem: one round timber along its curve, its top closed (its foot stands in the keel)
    const pts = []; for (let y = -D0; y < 6.6 + 1e-6; y += 0.35) pts.push(new THREE.Vector3(0, y, zEnd(y) + 0.05));
    const c = new THREE.CatmullRomCurve3(pts), L = c.getLength(), g = new THREE.TubeGeometry(c, pts.length * 3, 0.2, 6, false), uv = g.attributes.uv, kk = K(wale);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * L * kk, uv.getY(i) * 2 * Math.PI * 0.2 * kk);
    kf.put(g, wale);
    const e = c.getPoint(1), t = c.getTangent(1), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), t), r = new THREE.Euler().setFromQuaternion(q);
    kf.put(discG(0.2, wale, 6), wale, e.x, e.y, e.z, r.x, r.y, r.z);
  }
  kf.box(0.34, 4.6, 0.36, wale, 0, -D0 + 2.1, -24.12);
  kf.box(0.16, 4.3, 1.25, tar, 0, -D0 + 2.05, -24.9); for (const y of [-2.2, -0.6, 0.6]) kf.box(0.22, 0.09, 0.7, M.iron, 0, y, -24.5);
  {
    // the transom: its planking between the rows, with the cabin's windows left open
    const out = sheet(tar), inn = sheet(oak), gl = sheet(glass), ys = [-D0, -2.2, -1.2, 0.2, 0.9, 2.25, 3.4, 4.25, 5.45, 6.0, sheer(-24)];
    const WIN = [-2.8, -1.4, 0, 1.4, 2.8];
    for (let j = 0; j < ys.length - 1; j++) {
      const y0 = ys[j], y1 = ys[j + 1], w0 = half(y0, -24), w1 = half(y1, -24);
      const spans = j === 7 ? [[-1, WIN[0] - 0.5], ...WIN.slice(0, -1).map((c, i) => [c + 0.5, WIN[i + 1] - 0.5]), [WIN[4] + 0.5, 1]] : [[-1, 1]];
      for (const [a, b] of spans) {
        const xa0 = a === -1 ? -w0 : a, xa1 = a === -1 ? -w1 : a, xb0 = b === 1 ? w0 : b, xb1 = b === 1 ? w1 : b;
        out.face([xa0, y0, -24, xa0, y0], [xb0, y0, -24, xb0, y0], [xb1, y1, -24, xb1, y1], [xa1, y1, -24, xa1, y1], 0, 0, -1);
        if (y0 >= -1.7) inn.face([xa0, y0, -24 + TW, xa0, y0], [xb0, y0, -24 + TW, xb0, y0], [xb1, y1, -24 + TW, xb1, y1], [xa1, y1, -24 + TW, xa1, y1], 0, 0, 1);
      }
      if (j === 7) for (const c of WIN) {
        gl.face([c - 0.5, y0, -23.9, c, y0], [c + 0.5, y0, -23.9, c, y0], [c + 0.5, y1, -23.9, c, y1], [c - 0.5, y1, -23.9, c, y1], 0, 0, -1);
        for (const [dx, dy, w, h] of [[-0.17, 0, 0.035, 1.2], [0.17, 0, 0.035, 1.2], [0, -0.2, 1.0, 0.035], [0, 0.2, 1.0, 0.035]]) kn.box(w, h, 0.07, wale, c + dx, (y0 + y1) / 2 + dy, -23.9);
        for (const sgn of [-1, 1]) { kn.box(0.05, 1.2, TW + 0.06, wale, c + sgn * 0.5, (y0 + y1) / 2, -24 + TW / 2); kn.box(1.05, 0.05, TW + 0.06, wale, c, (y0 + y1) / 2 + sgn * 0.6, -24 + TW / 2); }   // the reveal through the wall
      }
    }
    far.add(meshOf(out.build(), tar)); near.add(meshOf(inn.build(), oak)); near.add(meshOf(gl.build(), glass, false));
    // the gallery under the windows: a ledge on brackets with a balustrade, and the carved board over the stern
    kn.box(9.2, 0.1, 0.95, wale, 0, 4.08, -24.47); kn.box(9.3, 0.07, 0.09, wale, 0, 4.92, -24.9);
    for (let x = -4.5; x <= 4.51; x += 0.3) kn.cyl(0.03, 0.03, 0.8, oak, 6, x, 4.52, -24.9);
    for (const x of [-4.2, -2.1, 0, 2.1, 4.2]) kn.box(0.12, 0.5, 0.7, wale, x, 3.82, -24.35, 0.5);
    for (const s of [-1, 1]) { kn.box(0.07, 0.07, 0.9, wale, s * 4.62, 4.92, -24.47); for (let z = -24.75; z < -24.05; z += 0.3) kn.cyl(0.03, 0.03, 0.8, oak, 6, s * 4.62, 4.52, z); }
    const top = sheer(-24);
    kf.box(2 * half(top, -24) + 0.1, 0.07, TW + 0.14, wale, 0, top + 0.035, -24 + TW / 2);   // the taffrail on the transom's top
    kf.box(8.6, 0.55, 0.14, wale, 0, top + 0.345, -24.02); kf.box(5.2, 0.4, 0.14, wale, 0, top + 0.82, -24.02); kf.box(2.2, 0.3, 0.14, gilt, 0, top + 1.17, -24.02);   // (stacked on the taffrail, each on the one below)
  }

  // ---- the decks --------------------------------------------------------------------------------------------------------
  // a deck: planking from side to side between z0 and z1 (thick: seen from below too), with a hatch left open
  const deck = (y, z0, z1, hole, dest, withBeams = true) => {
    const top = sheet(deckM), th = 0.1, cuts = new Set([z0, z1]);
    for (let z = Math.ceil(z0 / 0.75) * 0.75; z < z1; z += 0.75) cuts.add(Math.round(z * 100) / 100);
    if (hole) { cuts.add(hole[1]); cuts.add(hole[3]); }
    const zs = [...cuts].filter(z => z >= z0 - 1e-6 && z <= z1 + 1e-6).sort((a, b) => a - b);
    for (let i = 0; i < zs.length - 1; i++) {
      const za = zs[i], zb = zs[i + 1], wa = inside(y, za) + 0.02, wb = inside(y, zb) + 0.02;
      if (wa < 0.05 && wb < 0.05) continue;
      const inHole = hole && za >= hole[1] - 1e-6 && zb <= hole[3] + 1e-6;
      for (const [fa, fb] of inHole ? [[-1, hole[0]], [hole[2], 1]] : [[-1, 1]]) {
        const xa0 = fa === -1 ? -wa : fa, xb0 = fa === -1 ? -wb : fa, xa1 = fb === 1 ? wa : fb, xb1 = fb === 1 ? wb : fb;
        top.face([xa0, y, za], [xa1, y, za], [xb1, y, zb], [xb0, y, zb], 0, 1, 0);
        top.face([xa0, y - th, za], [xa1, y - th, za], [xb1, y - th, zb], [xb0, y - th, zb], 0, -1, 0);
      }
    }
    if (hole) {   // the hatch's own edges
      const [x0, hz0, x1, hz1] = hole;
      top.face([x0, y - th, hz0, hz0, y], [x0, y - th, hz1, hz1, y], [x0, y, hz1, hz1, y + th], [x0, y, hz0, hz0, y + th], 1, 0, 0);
      top.face([x1, y - th, hz0, hz0, y], [x1, y - th, hz1, hz1, y], [x1, y, hz1, hz1, y + th], [x1, y, hz0, hz0, y + th], -1, 0, 0);
      top.face([x0, y - th, hz0, x0, y], [x1, y - th, hz0, x1, y], [x1, y, hz0, x1, y + th], [x0, y, hz0, x0, y + th], 0, 0, 1);
      top.face([x0, y - th, hz1, x0, y], [x1, y - th, hz1, x1, y], [x1, y, hz1, x1, y + th], [x0, y, hz1, x0, y + th], 0, 0, -1);
    }
    dest.add(meshOf(top.build(), deckM));
    if (!withBeams) return;
    // the beams under it, a knee at each end; beside a hatch the carlings
    const kk = dest === inner ? ki : kn;
    for (let z = Math.ceil((z0 + 0.4) / 1.5) * 1.5 - 0.75; z < z1 - 0.3; z += 1.5) {
      const w = inside(y - 0.25, z); if (w < 0.6) continue;
      if (hole && z > hole[1] - 0.15 && z < hole[3] + 0.15) { for (const s of [-1, 1]) { const x0 = s < 0 ? -w : hole[2] + 0.17, x1 = s < 0 ? hole[0] - 0.17 : w; kk.box(x1 - x0, 0.2, 0.18, M.timber, (x0 + x1) / 2, y - th - 0.1, z); } }
      else kk.box(2 * w, 0.2, 0.18, M.timber, 0, y - th - 0.1, z);
      for (const s of [-1, 1]) kk.box(0.14, 0.55, 0.14, M.timber, s * (w - 0.24), y - th - 0.36, z, 0, 0, s * 0.62);
    }
    if (hole) for (const x of [hole[0] - 0.09, hole[2] + 0.09]) kk.box(0.16, 0.2, hole[3] - hole[1] + 0.5, M.timber, x, y - th - 0.1, (hole[1] + hole[3]) / 2);
  };
  deck(DECK.hold, -19.5, 17.5, null, inner, false);
  deck(DECK.gun, -22.6, 20.6, [-1.1, -6.2, 1.1, -2], inner);
  deck(DECK.main, -23.9, 24.6, [-1.1, 2, 1.1, 6.2], near);
  deck(DECK.quarter, -23.9, -12, null, near);
  deck(DECK.fore, 14, 25.2, null, near);
  // the keelson and the floors' riders in the hold; the frames along the sides of the lower decks
  ki.box(0.4, 0.3, 36, M.timber, 0, DECK.hold + 0.15, -1);
  for (let z = -22.5; z <= 20; z += 1.5) for (const s of [-1, 1]) {
    let prev = null;
    for (let y = DECK.hold; y <= DECK.main - 0.12 + 1e-6; y += 0.62) { const yy = Math.min(y, DECK.main - 0.12), w = inside(yy, z) - 0.06; if (prev && w > 0.5 && prev[0] > 0.5) ki.log(0.075, M.timber, s * prev[0], prev[1], z, s * w, yy, z, 4); prev = [w, yy]; }
  }

  // ---- bulkheads, the cabin ---------------------------------------------------------------------------------------------
  {
    // the cabin's front (a door 1.1 m wide in its middle) and the forecastle's back, open under the forecastle
    const wq = inside(4.6, -12);
    for (const s of [-1, 1]) kn.box(wq - 0.6, DECK.quarter - 0.1 - DECK.main, 0.14, oak, s * (0.6 + (wq - 0.6) / 2), (DECK.main + DECK.quarter - 0.1) / 2, -12.07);   // (ending in the door's posts)
    kn.box(1.2, 0.5, 0.14, oak, 0, DECK.quarter - 0.35, -12.07);
    for (const s of [-1, 1]) kn.box(0.1, 2.1, 0.18, wale, s * 0.6, DECK.main + 1.05, -12.07); kn.box(1.3, 0.1, 0.18, wale, 0, DECK.main + 2.15, -12.07);   // (the lintel on the posts)
    for (const s of [-1, 1]) { kn.box(0.5, 0.5, 0.04, glass, s * 2.4, DECK.main + 1.5, -11.95); kn.box(0.6, 0.06, 0.16, wale, s * 2.4, DECK.main + 1.78, -12.05); kn.box(0.6, 0.06, 0.16, wale, s * 2.4, DECK.main + 1.22, -12.05); }   // (the pane 3 cm before the bulkhead, between its sill and head)
    // under the forecastle a store, shut: its bulkhead across the deck, a battened door with its bar
    const wf = inside(4.3, 14), hb2 = DECK.fore - 0.1 - DECK.main;
    kn.box(2 * wf, hb2, 0.14, oak, 0, DECK.main + hb2 / 2, 14.08);
    kn.box(2 * wf + 0.1, 0.22, 0.2, wale, 0, DECK.fore - 0.21, 13.91);   // (before the bulkhead, under the deck's edge)
    kn.box(0.95, 1.55, 0.06, tar, 0.6, DECK.main + 0.8, 13.99); for (const yy of [0.3, 0.8, 1.3]) kn.box(0.94, 0.07, 0.03, M.iron, 0.6, DECK.main + yy, 13.945);   // (on the door, between its posts)
    for (const sx of [-1, 1]) kn.box(0.1, 1.68, 0.1, wale, 0.6 + sx * 0.52, DECK.main + 0.84, 13.99); kn.box(1.14, 0.1, 0.1, wale, 0.6, DECK.main + 1.66, 13.99);
    kn.box(1.3, 0.09, 0.07, M.timber, 0.6, DECK.main + 0.95, 13.895);   // (the bar, across the bands)
    // in the cabin: the table with a chart, a chair, the bunk, a chest
    const y = DECK.main;
    kn.box(1.9, 0.07, 1.05, oak, 0, y + 0.78, -19.5); for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) kn.box(0.09, 0.76, 0.09, M.timber, a * 0.82, y + 0.38, -19.5 + b * 0.42);
    kn.put(new THREE.PlaneGeometry(1.1, 0.75), paper, 0.1, y + 0.816, -19.5, -Math.PI / 2, 0, 0.12);   // (on the table: paper drawn as lying on it)
    kn.box(0.5, 0.06, 0.5, oak, 0, y + 0.46, -18.4); for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) kn.box(0.05, 0.46, 0.05, M.timber, a * 0.21, y + 0.23, -18.4 + b * 0.21); kn.box(0.5, 0.6, 0.05, oak, 0, y + 0.78, -18.17);
    const xb = inside(y + 0.5, -20) - 0.55;
    kn.box(0.95, 0.5, 2.1, oak, -xb, y + 0.25, -20.4); kn.box(0.85, 0.14, 1.95, M.sack, -xb, y + 0.57, -20.4); kn.box(0.6, 0.12, 0.4, M.cloth('#5a2a24'), -xb, y + 0.68, -21.1);
    kn.box(1.0, 0.55, 0.6, tar, xb + 0.1, y + 0.28, -21.6); kn.box(1.04, 0.05, 0.64, M.iron, xb + 0.1, y + 0.57, -21.6);
    solid(0, -19.5, 0.95, 0.53, y, y + 0.85); solid(-xb, -20.4, 0.48, 1.05, y, y + 0.7); solid(xb + 0.1, -21.6, 0.5, 0.3, y, y + 0.6); solid(0, -18.4, 0.25, 0.25, y, y + 0.5);
  }

  // ---- stairs (real steps under the place's ramps), rails ---------------------------------------------------------------
  const stair = (kk, x0, x1, zt, yt, zb, yb, rail = 0) => {
    const run = Math.abs(zt - zb), rise = yt - yb, n = Math.max(3, Math.round(rise / 0.21)), dir = Math.sign(zt - zb), w = x1 - x0;
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n, top = yb + rise * (i + 1) / n - 0.02;
      kk.box(w - 0.1, 0.05, run / n + 0.04, oak, (x0 + x1) / 2, top - 0.025, zb + dir * run * f);
      kk.box(w - 0.16, top - 0.05 - yb, run / n, tar, (x0 + x1) / 2, yb + (top - 0.05 - yb) / 2, zb + dir * run * f);   // closed below: a locker under the flight
    }
    // nobody walks in under the flight (each piece stays below the feet of who climbs past it)
    for (let i = 1; i < 8; i++) { const hi = yb + rise * i / 8 - 0.4; if (hi > yb + 0.1) solid((x0 + x1) / 2, zb + dir * run * (i + 0.5) / 8, w / 2, run / 16, yb, hi); }
    const L = Math.hypot(run, rise), a = Math.atan2(-rise, dir * run);
    for (const x of [x0 + 0.05, x1 - 0.05]) kk.box(0.06, 0.26, L + 0.1, M.timber, x, (yt + yb) / 2 - 0.12, (zt + zb) / 2, a);
    if (rail) { const x = rail > 0 ? x1 - 0.05 : x0 + 0.05; kk.box(0.07, 0.07, L, wale, x, (yt + yb) / 2 + 0.95, (zt + zb) / 2, a); for (const f of [0.04, 0.5, 0.96]) kk.box(0.05, 0.95, 0.05, wale, x, yb + rise * f + 0.48, zb + dir * run * f); }   // (posts thinner than stringer and hand rail)
  };
  // a rail from a to b: a post at either end (none where p0 / p1 is false: there it meets another rail's corner post,
  // and its hand rail runs to the side of that one's)
  const rail = (kk, ax, az, bx, bz, y, h = 1.0, p0 = true, p1 = true) => {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 0.32)), ry = Math.atan2(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    const e0 = p0 ? -0.045 : 0.045, e1 = p1 ? L + 0.045 : L - 0.045, m = (e0 + e1) / 2;
    kk.box(0.09, 0.07, e1 - e0, wale, ax + ux * m, y + h, az + uz * m, 0, ry);
    for (let i = 0; i <= n; i++) { if ((i === 0 && !p0) || (i === n && !p1)) continue; const f = i / n, big = i === 0 || i === n; kk.cyl(big ? 0.05 : 0.028, big ? 0.05 : 0.028, big ? h : h - 0.035, big ? wale : oak, 6, ax + (bx - ax) * f, y + (big ? h : h - 0.035) / 2, az + (bz - az) * f); }   // (the balusters end under the hand rail)
  };
  for (const s of [-1, 1]) stair(kn, s > 0 ? 3.2 : -4.4, s > 0 ? 4.4 : -3.2, -12, DECK.quarter, -8.2, DECK.main, -s);
  stair(kn, -4.4, -3.2, 14, DECK.fore, 11, DECK.main, 1);
  stair(kn, -1.1, 0.1, 6.2, DECK.main, 2, DECK.gun);
  stair(ki, -1.1, 0.1, -2, DECK.gun, -6.2, DECK.hold);
  rail(kn, -3.15, -12.05, 3.15, -12.05, DECK.quarter);                               // the quarterdeck's break, between the stairs (on the deck's edge)
  rail(kn, -3.2, 14.05, inside(DECK.fore + 0.5, 14) - 0.05, 14.05, DECK.fore);       // the forecastle's break, beside its stair (on the deck, up to the side)
  // the hatches' rails: each corner one post
  rail(kn, 1.1, 2, 1.1, 6.2, DECK.main); rail(kn, -1.1, 2, 1.1, 2, DECK.main, 1.0, false, false); rail(kn, -1.1, 2, -1.1, 6.2, DECK.main); rail(kn, 0.1, 6.2, 1.1, 6.2, DECK.main, 1.0, true, false);
  rail(ki, 1.1, -6.2, 1.1, -2, DECK.gun); rail(ki, -1.1, -6.2, 1.1, -6.2, DECK.gun, 1.0, false, false); rail(ki, -1.1, -6.2, -1.1, -2, DECK.gun); rail(ki, 0.1, -2, 1.1, -2, DECK.gun, 1.0, true, false);
  if (gang) for (const z of [gang.z0 - 0.1, gang.z1 + 0.1]) kn.box(0.3, 1.25, 0.16, wale, gang.side * (inside(4, z) + 0.11), DECK.main + 0.62, z);

  // ---- on deck: the wheel, the capstan, the bell, bitts, gratings --------------------------------------------------------
  {
    const y = DECK.quarter, zw = -14.2;
    kn.box(0.5, 0.9, 0.34, oak, 0, y + 0.45, zw + 0.3); kn.cyl(0.05, 0.05, 0.48, M.iron, 8, 0, y + 1.0, zw + 0.06, Math.PI / 2);   // (its end in the hub)
    kn.put(new THREE.TorusGeometry(0.55, 0.045, 6, 22), oak, 0, y + 1.0, zw - 0.12); kn.cyl(0.1, 0.1, 0.16, wale, 10, 0, y + 1.0, zw - 0.12, Math.PI / 2);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; kn.box(0.04, 1.42, 0.04, oak, 0, y + 1.0, zw - 0.12, 0, 0, a); }   // (each spoke right through: four make eight handles)
    kn.box(0.42, 1.0, 0.42, oak, 0, y + 0.5, zw - 1.3); kn.box(0.46, 0.05, 0.46, wale, 0, y + 1.02, zw - 1.3);   // the binnacle
    solid(0, zw + 0.1, 0.6, 0.35, y, y + 1.6); solid(0, zw - 1.3, 0.23, 0.23, y, y + 1.05);
    // the capstan on the main deck
    const yc = DECK.main, zc = -5.2;
    kn.put(latheG([[0.42, 0], [0.42, 0.08], [0.24, 0.2], [0.2, 0.75], [0.36, 0.86], [0.36, 1.08], [0.2, 1.14], [0, 1.14]], oak, 14), oak, 0, yc, zc);
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; kn.box(0.07, 0.07, 1.5, M.timber, Math.sin(a) * 0.9, yc + 0.97, zc + Math.cos(a) * 0.9, 0, a); }
    solid(0, zc, 0.45, 0.45, yc, yc + 1.15);
    // gratings beside the hatch's rail (planks set close with dark between), the bell at the forecastle's break
    for (let i = 0; i < 7; i++) kn.box(1.9, 0.035, 0.09, M.timber, 0, DECK.main + 0.0175, -1.6 + i * 0.3); for (let i = 0; i < 7; i++) kn.box(0.09, 0.03, 2.0, M.timber, -0.9 + i * 0.3, DECK.main + 0.05, -0.7);   // (on the deck; the cross pieces on them)
    kn.box(0.08, 0.7, 0.08, wale, -0.25, DECK.fore + 0.35, 14.5); kn.box(0.08, 0.7, 0.08, wale, 0.25, DECK.fore + 0.35, 14.5); kn.box(0.6, 0.08, 0.08, wale, 0, DECK.fore + 0.72, 14.5);
    kn.put(latheG([[0.02, 0.26], [0.07, 0.24], [0.1, 0.1], [0.15, 0], [0.13, 0]], gilt, 10), gilt, 0, DECK.fore + 0.4, 14.5);
    // bitts fore and aft (where the lines are made fast), the cathead beams at the bow
    for (const [x, z, yy] of [[-2.6, 19.5, DECK.fore], [2.6, 19.5, DECK.fore], [-3.6, -21.5, DECK.quarter], [3.6, -21.5, DECK.quarter]]) { kn.box(0.2, 0.7, 0.2, wale, x, yy + 0.35, z); kn.box(0.7, 0.14, 0.14, wale, x, yy + 0.52, z); }
    for (const s of [-1, 1]) kn.box(2.2, 0.26, 0.26, wale, s * (half(6, 20.3) + 0.25), DECK.fore + 0.85, 20.3, 0, s * 0.5, 0);
  }

  // ---- the gun deck: cannon on their carriages, hammocks, casks; the hold: its cargo and ballast -------------------------
  {
    const y = DECK.gun, prof = [[0, 0], [0.1, 0.02], [0.2, 0.1], [0.21, 0.3], [0.19, 0.34], [0.19, 0.9], [0.21, 0.94], [0.17, 0.98], [0.15, 1.7], [0.17, 1.74], [0.13, 1.78], [0.12, 2.2], [0.15, 2.24], [0.15, 2.32], [0.07, 2.32]];
    for (const zc of PORTS) for (const s of [-1, 1]) {
      const xin = inside(y + 0.8, zc), xm = s * (xin - 0.85);
      ki.put(latheG(prof, M.iron, 10), M.iron, s * (xin - 1.75), y + 0.78, zc, 0, 0, -s * Math.PI / 2);
      ki.box(1.5, 0.12, 0.62, M.timber, xm - s * 0.25, y + 0.3, zc);
      for (const dz of [-0.27, 0.27]) { ki.box(1.5, 0.3, 0.09, M.timber, xm - s * 0.25, y + 0.51, zc + dz); ki.box(0.7, 0.2, 0.09, M.timber, xm + s * 0.05, y + 0.76, zc + dz); }   // (on the bed; the steps on the cheeks)
      for (const dx of [-0.75, 0.25]) for (const dz of [-0.35, 0.35]) ki.cyl(0.16, 0.16, 0.08, M.timber, 10, xm + s * dx, y + 0.16, zc + dz, Math.PI / 2);   // (against the bed's sides)
      solid(s * (xin - 1.0), zc, 1.0, 0.45, y, y + 1.1);
    }
    const ham = M.cloth('#7a7460');
    for (const [x, z] of [[-2.6, -15.8], [-2.6, -11.2], [2.6, -15.8], [2.6, -11.2], [-2.6, 11], [2.6, 11], [2.6, 14.6], [-2.6, 14.6]]) {
      const g = clothSheet((u, v) => new THREE.Vector3(x + (u - 0.5) * 0.8 * Math.sin(Math.PI * v) , DECK.main - 0.5 - 0.75 * Math.sin(Math.PI * v) - 0.18 * Math.sin(Math.PI * v) * (1 - Math.pow(2 * u - 1, 2)), z - 1.1 + 2.2 * v), 4, 8, 0.02, ham);
      inner.add(meshOf(g, ham));
      for (const e of [-1.1, 1.1]) ki.log(0.012, hemp, x, DECK.main - 0.5, z + e, x, DECK.main - 0.2, z + e * 1.12, 4);
    }
    for (const [x, z] of [[-3.4, -20.5], [-2.7, -20.9], [3.3, -20.6], [2.2, 16.6], [-2.2, 16.4], [-1.5, 17.3]]) { barrelG(ki, { planks: oak, iron: M.iron, ends: M.ends }, x, y, z); solid(x, z, 0.36, 0.36, y, y + 1); }
    const crate = (kk, x, yy, z, s2, ry = 0) => { kk.box(s2 - 0.04, s2 - 0.04, s2 - 0.04, M.planks, x, yy + s2 / 2, z, 0, ry); for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) kk.box(0.07, s2, 0.07, M.timber, x + (a * Math.cos(ry) + b * Math.sin(ry)) * (s2 / 2 - 0.03), yy + s2 / 2, z + (-a * Math.sin(ry) + b * Math.cos(ry)) * (s2 / 2 - 0.03), 0, ry); };
    crate(ki, 3.2, y, -19.4, 0.8, 0.2); crate(ki, -2.7, y, 15.2, 0.8, -0.3); solid(3.2, -19.4, 0.45, 0.45, y, y + 0.8); solid(-2.7, 15.2, 0.45, 0.45, y, y + 0.8);
    // the hold
    const h = DECK.hold, bm = { planks: oak, iron: M.iron, ends: M.ends };
    for (const [x, z, n] of [[-2.4, -15], [-1.6, -15.2], [-2.0, -14.3], [2.3, -14.6], [2.5, -13.7], [1.6, -14.1], [-2.5, 9.5], [-1.7, 9.9], [-2.2, 10.7], [2.4, 12.5], [1.6, 12.2], [2.2, 13.3], [-2.6, 13.6]]) { barrelG(ki, bm, x, h, z, 1.05, 0.36); solid(x, z, 0.42, 0.42, h, h + 1.1); }
    for (const [x, z, s2, ry, up] of [[2.5, -10, 0.9, 0.1, 0], [2.4, -9, 0.9, -0.15, 0], [2.45, -9.5, 0.8, 0.3, 0.9], [-2.5, -10.5, 0.9, 0.2, 0], [-2.4, 6.5, 0.9, 0, 0], [-2.5, 7.5, 0.9, 0.2, 0], [2.5, 7, 0.9, -0.1, 0], [2.4, 8, 0.8, 0.25, 0]]) { crate(ki, x, h + up, z, s2, ry); if (!up) solid(x, z, 0.5, 0.5, h, h + 1.8); }
    for (const [x, z] of [[-2.3, -8], [-2.6, -7.3], [-2.0, -7.5], [2.4, 3], [2.0, 3.6], [2.6, 3.8], [0.9, 14.5], [0.3, 15]]) ki.put(new THREE.SphereGeometry(0.34, 8, 6), M.sack, x, h + 0.22, z, 0, R(0, 3), 0, 1.25, 0.62, 0.9);
    solid(-2.3, -7.6, 0.6, 0.6, h, h + 0.5); solid(2.3, 3.5, 0.6, 0.6, h, h + 0.5);
    for (let i = 0; i < 46; i++) { const z = R(-17, 15), s = R() < 0.5 ? -1 : 1; ki.put(stoneG(R(0.14, 0.26), M.stone), M.stone, s * R(0.35, 1.0), h + 0.1, z, R(0, 3), R(0, 3), R(0, 3), 1.2, 0.7, 1); }
  }

  // ---- masts, yards, furled sails, the standing rigging ---------------------------------------------------------------
  const mastGroups = [];
  for (const m of MASTS) {
    const fg = new THREE.Group(), ng = new THREE.Group(); fg.position.set(0, DECK.main, m.z); ng.position.copy(fg.position);
    far.add(fg); near.add(ng); mastGroups.push([fg, ng]);
    const kfm = kit(), knm = kit(), Y = v => v - DECK.main;   // (parts are placed in the mast's own frame: its foot at the main deck)
    const lowTop = 3.4 + 17.5 * m.k, topY = lowTop - 1.4, tmTop = topY + 12.5 * m.k, tgTop = tmTop + 6.5 * m.k;
    kfm.cyl(m.r, m.r * 0.76, lowTop + 2.9, M.timber, 12, 0, Y((lowTop - 2.9) / 2), 0);
    for (let y = 5; y < lowTop - 1; y += 2.6) kfm.cyl(m.r * 0.92 + 0.012, m.r * 0.9 + 0.012, 0.07, M.iron, 12, 0, Y(y), 0);
    kfm.cyl(m.r * 0.52, m.r * 0.38, tmTop - topY + 1.2, M.timber, 10, 0, Y((tmTop + topY - 1.2) / 2 + 0.6), m.r * 0.9);
    if (m.name !== 'mizzen') kfm.cyl(m.r * 0.3, m.r * 0.2, tgTop - tmTop + 1.4, M.timber, 8, 0, Y((tgTop + tmTop - 1.4) / 2 + 0.7), m.r * 0.9 + 0.22);
    // the top: a round platform on its trestle trees, a low rail
    kfm.cyl(1.25, 1.35, 0.1, oak, 16, 0, Y(topY), m.r * 0.4); for (const s of [-1, 1]) kfm.box(0.14, 0.2, 2.4, M.timber, s * 0.45, Y(topY - 0.15), m.r * 0.4); kfm.box(2.5, 0.14, 0.14, M.timber, 0, Y(topY - 0.12), m.r * 0.4);   // (under the platform; its foot 6 cm above the trestle trees')
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; knm.cyl(0.02, 0.02, 0.8, wale, 5, Math.sin(a) * 1.28, Y(topY + 0.45), m.r * 0.4 + Math.cos(a) * 1.28); }
    knm.put(new THREE.TorusGeometry(1.28, 0.03, 5, 24), wale, 0, Y(topY + 0.85), m.r * 0.4, Math.PI / 2);
    // the yards, each with its sail furled on it
    const yards = m.name === 'mizzen' ? [[topY + 6.5 * m.k, 9.5]] : [[lowTop - 6.2, 21 * m.k], [topY + 7.8 * m.k, 15 * m.k], [tmTop + 3.9 * m.k, 9.5 * m.k]];
    const yardAt = (y, len, z, tilt = 0) => {
      const r = 0.1 + len * 0.006, fr = new THREE.Matrix4().makeRotationX(tilt);
      kfm.frame(0, Y(y), z, 0, () => {
        const put = (g, mat, x, yy, zz, rx, ry, rz) => { const v = new THREE.Vector3(x, yy, zz).applyMatrix4(fr); kfm.put(g, mat, v.x, v.y, v.z, (rx || 0) + tilt, ry || 0, rz || 0); };
        for (const s of [-1, 1]) put(cylG(r, r * 0.55, len / 2, M.timber, 8), M.timber, s * len / 4, 0, 0, 0, 0, -s * Math.PI / 2);
        put(bundle(len * 0.86, 0.2 + len * 0.004, R, sail), sail, 0, r + 0.12, 0.05);
        for (let x = -len * 0.4; x <= len * 0.4 + 1e-6; x += len * 0.8 / Math.max(4, Math.round(len / 1.5))) put(new THREE.TorusGeometry(r + 0.27, 0.018, 4, 10), hemp, x, r * 0.5 + 0.1, 0.03, 0, Math.PI / 2, 0);
      });
    };
    yards.forEach(([y, len], i) => yardAt(y, len, m.r * (i ? 0.9 : 1) + 0.3 + (i ? 0.25 : 0)));
    if (m.name === 'mizzen') {   // the lateen: a long yard slanting fore and aft, its sail furled along it
      const g = bundle(15, 0.24, R, sail), a = Math.atan2(13, 14), yd = cylG(0.11, 0.11, 19.5, M.timber, 8);
      kfm.put(yd, M.timber, 0.55, Y(14.5), -0.5, Math.PI / 2 - a, 0, 0); kfm.put(g, sail, 0.55, Y(14.72), -0.42, -a, Math.PI / 2, 0);
    }
    // shrouds with their ratlines (to the top, and from the top to the topmast's head), backstays, lifts
    const kr = knm, yCh = z => sheer(nomOf(4, m.z + z)) - DECK.main + 0.02;
    for (const s of [-1, 1]) {
      const feet = []; for (let i = 0; i < 5; i++) { const dz = -2.3 + i * 0.6; feet.push([s * (half(4.4, m.z + dz) + 0.42), yCh(dz), dz]); }
      const headL = [s * 0.5, Y(topY - 0.1), m.r * 0.4];
      for (const f of feet) kr.log(0.022, rope, f[0], f[1], f[2], headL[0], headL[1], headL[2] + (f[2] + 1.1) * 0.12, 4);
      knm.box(0.46, 0.08, 3.3, wale, s * (half(4.4, m.z - 1.1) + 0.2), yCh(-1.1) - 0.06, -1.1);                                   // the channel they stand on
      for (const f of feet) knm.log(0.03, M.iron, f[0], f[1], f[2], s * (half(3.2, m.z + f[2]) + 0.02), f[1] - 1.0, f[2], 4);
      const A = feet[0], B = feet[4], hA = [headL[0], headL[1], headL[2] - 0.15], hB = [headL[0], headL[1], headL[2] + 0.4];
      for (let y = A[1] + 0.6; y < headL[1] - 0.5; y += 0.42) { const t = (y - A[1]) / (headL[1] - A[1]); kr.log(0.012, rope, A[0] + (hA[0] - A[0]) * t, y, A[2] + (hA[2] - A[2]) * t, B[0] + (hB[0] - B[0]) * t, y, B[2] + (hB[2] - B[2]) * t, 3); }
      const tf = [[s * 1.2, Y(topY + 0.05), m.r * 0.4 - 0.55], [s * 1.25, Y(topY + 0.05), m.r * 0.4], [s * 1.2, Y(topY + 0.05), m.r * 0.4 + 0.55]], th = [s * 0.22, Y(tmTop - 0.5), m.r * 0.9];
      for (const f of tf) kr.log(0.018, rope, f[0], f[1], f[2], th[0], th[1], th[2], 4);
      for (let y = tf[0][1] + 0.6; y < th[1] - 1.2; y += 0.42) { const t = (y - tf[0][1]) / (th[1] - tf[0][1]); kr.log(0.01, rope, tf[0][0] + (th[0] - tf[0][0]) * t, y, tf[0][2] + (th[2] - tf[0][2]) * t, tf[2][0] + (th[0] - tf[2][0]) * t, y, tf[2][2] + (th[2] - tf[2][2]) * t, 3); }
      kr.log(0.02, rope, s * (half(4.4, m.z - 3.4) + 0.3), yCh(-3.4), -3.4, s * 0.15, Y(tmTop - 0.3), m.r * 0.9, 4);                 // a backstay
      yards.forEach(([y, len], i) => { const up = i === 0 ? lowTop - 0.4 : i === 1 ? tmTop - 0.4 : tgTop - 0.3; kr.log(0.012, rope, s * len * 0.47, Y(y + 0.1), m.r + 0.4, s * 0.12, Y(up), m.r * 0.9, 3); });
    }
    fg.add(kfm.build()); ng.add(knm.build());
    solid(0, m.z, m.r, m.r, -D0, 40);
  }
  // the stays, mast to mast and down to the bowsprit; the bowsprit, its yard, the head's rails, the figurehead
  {
    const bs0 = [0, 5.6, 23.2], bs1 = [0, 10.4, 37.5];
    kf.log(0.36, M.timber, bs0[0], bs0[1] - 0.5, bs0[2] - 2.2, bs1[0], bs1[1], bs1[2], 10);
    kf.cyl(0.09, 0.05, 8, M.timber, 8, 0, 9.0, 33.4, 0, 0, Math.PI / 2); kf.put(bundle(6.4, 0.18, R, sail), sail, 0, 9.2, 33.45);
    const top = k => 3.4 + 17.5 * k - 1.4, head = k => top(k) + 12.5 * k;
    const st = (a, b, r = 0.024) => kn.log(r, rope, a[0], a[1], a[2], b[0], b[1], b[2], 4);
    st([0, top(0.9) - 0.2, 13.3], [0, 8.6, 32.2], 0.034); st([0, head(0.9) - 0.4, 13.4], bs1, 0.02);
    st([0, top(1) - 0.2, 0.3], [0, 6.6, 12.5], 0.034); st([0, head(1) - 0.4, 0.5], [0, top(0.9) + 0.3, 13.2], 0.02);
    st([0, top(0.76) - 0.2, -14.8], [0, 5.0, -1.2], 0.03); st([0, head(0.76) - 0.4, -14.6], [0, top(1) + 0.3, -0.3], 0.02);
    for (const s of [-1, 1]) { st([s * 0.2, 9.9, 36], [s * (half(3.0, 22.5) + 0.05), 3.0, 22.5], 0.022); st([s * 4, 9.0, 33.4], [s * 0.3, top(0.9), 13.3], 0.012); }
    // the head: a grating out to the stem's knee, rails sweeping up to the figure
    for (let i = 0; i < 8; i++) { const z = 26.7 + i * 0.5, w = 1.5 * (1 - i / 9); kn.box(2 * w, 0.05, 0.12, M.timber, 0, 5.15 + i * 0.07, z); }
    for (const s of [-1, 1]) { const w0 = half(5.9, 24.3) + 0.04; let pv = [s * w0, 5.9, 24.3]; for (let i = 1; i <= 7; i++) { const f = i / 7, q = [s * w0 * (1 - f) * (1 - f * 0.4) + s * 0.25 * f, 5.9 + 0.7 * f * f - 0.3 * Math.sin(Math.PI * f), 24.3 + 6.6 * f]; kn.log(0.07, wale, pv[0], pv[1], pv[2], q[0], q[1], q[2], 6); kn.log(0.04, wale, q[0] * 0.92, q[1] - 0.75, q[2] - 0.1, q[0], q[1], q[2], 5); pv = q; } }
    kn.log(0.22, wale, 0, 3.4, 26.0, 0, 5.3, 31.0, 8);
    kn.put(latheG([[0.16, 0], [0.26, 0.5], [0.3, 0.9], [0.2, 1.15], [0.26, 1.35], [0.22, 1.6], [0.1, 1.72], [0, 1.72]], gilt, 10), gilt, 0, 5.2, 30.9, 0.95);
    kn.put(new THREE.SphereGeometry(0.2, 10, 8), gilt, 0, 6.45, 32.45);
    // the anchor cable from its hawse hole down into the water; the second anchor catted at the other bow
    const hx = -(half(3.9, 22.4) + 0.02);
    kn.cyl(0.22, 0.22, 0.3, M.iron, 10, hx, 3.9, 22.4, 0, 0, Math.PI / 2);
    const c0 = [hx - 0.2, 3.9, 22.45], c1 = [-7.5, -7.5, 33.5], n = 46;
    for (let i = 0; i < n; i++) { const f = (i + 0.5) / n, sag = -1.2 * Math.sin(Math.PI * f); kn.put(new THREE.TorusGeometry(0.11, 0.035, 4, 6), M.iron, c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f + sag, c0[2] + (c1[2] - c0[2]) * f, 0.6, i % 2 ? 0.4 : 0.4 + Math.PI / 2, i % 2 ? 0 : Math.PI / 2); }
    const az = 20.9, ay = 4.3, ax = half(ay + 1.3, az) + 0.22;
    kn.box(0.14, 2.52, 0.14, M.iron, ax, ay - 0.04, az); kn.box(0.16, 0.16, 2.2, M.timber, ax, ay + 1.15, az); kn.put(new THREE.TorusGeometry(0.16, 0.04, 5, 10), M.iron, ax, ay + 1.42, az, 0, Math.PI / 2);
    kn.put(new THREE.TorusGeometry(0.85, 0.07, 5, 12, Math.PI), M.iron, ax, ay - 0.45, az, 0, Math.PI / 2, Math.PI);
    for (const s of [-1, 1]) kn.box(0.05, 0.4, 0.3, M.iron, ax, ay - 0.5, az + s * 0.86, s * 0.5);
    kn.log(0.03, hemp, ax, ay + 1.5, az, ax + 0.5, DECK.fore + 0.8, 20.6, 4);
  }

  // ---- lanterns ---------------------------------------------------------------------------------------------------------
  const swing = [];
  const lantern = (parent, x, y, z, size, range, always, hang) => {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
    const k2 = kit(), s = size;
    if (hang) k2.log(0.012, M.iron, 0, 0, 0, 0, -0.35, 0, 4);
    const y0 = hang ? -0.35 - 0.5 * s : 0;
    k2.cyl(0.16 * s, 0.2 * s, 0.06 * s, M.iron, 6, 0, y0 + 0.03 * s, 0); k2.cyl(0.2 * s, 0.05 * s, 0.16 * s, M.iron, 6, 0, y0 + 0.56 * s, 0);
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; k2.cyl(0.012, 0.012, 0.44 * s, M.iron, 4, Math.sin(a) * 0.18 * s, y0 + 0.27 * s, Math.cos(a) * 0.18 * s); }
    const b = k2.build(false); g.add(b);
    const mat = lampGlass.clone(), gm = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * s, 0.16 * s, 0.42 * s, 6), mat); gm.position.y = y0 + 0.27 * s; g.add(gm);
    const l = new THREE.PointLight(0xffb050, 0, range, 2); l.position.y = y0 + 0.27 * s; g.add(l);
    const hl = halo(1.2 + size, 0xffb050, 0.5); hl.sp.position.y = y0 + 0.27 * s; g.add(hl.sp);
    const src = { kind: 'lamp', light: l, lightBase: always ? 2.6 : 5, mat, matBase: 1.8, halos: [hl], rows: always ? [] : [row(l, range, 0xffb050, 4)] };
    if (always) src.always = true;
    lights.push(src);
    if (hang) swing.push({ g, a: 0, va: 0, b: 0, vb: 0 });
    return src;
  };
  kn.cyl(0.05, 0.05, 1.3, M.iron, 6, 0, sheer(-24) + 1.7, -24.25);
  lantern(near, 0, sheer(-24) + 2.35, -24.25, 1.5, 14, false, false);
  const cab = lantern(near, 0, DECK.quarter - 0.2, -18.2, 0.8, 8, true, true); cab.show = null;
  lights.push({ kind: 'window', mat: glass, matBase: 0.9, halos: [], rows: [], always: true });
  lantern(inner, 0.9, DECK.main - 0.32, -9.5, 0.8, 9, true, true);
  lantern(inner, 0.9, DECK.gun - 0.32, 5, 0.8, 8, true, true);

  far.add(kf.build()); near.add(kn.build()); inner.add(ki.build());

  // ---- what joins ship and shore: the gangway (hinged ashore, its other end lying on the deck) and two lines -------------
  const extras = new THREE.Group(), ties = [];
  let plank = null;
  if (gang) {
    const A = new THREE.Vector3(cx + gang.xOut, sea + gang.yOut, cz + (gang.z0 + gang.z1) / 2), w = gang.z1 - gang.z0;
    const k2 = kit(), L0 = 1;
    k2.box(w - 0.16, 0.06, L0, deckM, 0, -0.03, L0 / 2);   // (between its side pieces)
    for (let i = 1; i < 12; i++) k2.box(w - 0.16, 0.03, 0.05, M.timber, 0, 0.015, i / 12);
    for (const s of [-1, 1]) k2.box(0.08, 0.14, L0, M.timber, s * (w / 2 - 0.04), 0.01, L0 / 2);
    plank = k2.build(); plank.position.copy(A); extras.add(plank);
    plank.userData = { A, B: new THREE.Vector3(gang.xIn - gang.side * 0.5, gang.yIn, (gang.z0 + gang.z1) / 2) };   // B: in the ship's frame
    // the lines: from the shore (the dock's edge, fore and aft of the gangway) to the ship's side
    for (const dz of [-9, 9]) {
      const zs = Math.max(-21, Math.min(19, (gang.z0 + gang.z1) / 2 + dz)), on = new THREE.Vector3(gang.side * (half(4.2, zs) + 0.05), sheer(zs) - 0.15, zs);
      const off = new THREE.Vector3(cx + gang.xOut + gang.side * 0.2, sea + gang.yOut + 0.45, cz + zs + dz * 0.25);
      const t = tie(hemp); extras.add(t.mesh); ties.push({ t, on, off });
      const post = new THREE.Mesh(cylG(0.14, 0.12, 0.8, M.timber, 8), M.timber); post.position.set(off.x, off.y - 0.1, off.z); post.castShadow = true; extras.add(post);
    }
  }

  // ---- the motion -------------------------------------------------------------------------------------------------------
  const pts = []; for (const z of [-21, -14, -7, 0, 7, 14, 20]) for (const x of [-4, 0, 4]) pts.push([x, z]);
  const st = { heave: 0, vh: 0, roll: 0, vr: 0, pitch: 0, vp: 0 };
  const spring = (x, v, want, w, zeta, dt) => { const a = w * w * (want - x) - 2 * zeta * w * v; v += a * dt; return [x + v * dt, v]; };
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), q2 = new THREE.Quaternion();
  const box = { x0: -6.2, x1: 6.2, z0: -26, z1: 39, y0: -4, y1: 45 };
  return {
    group, extras, solids, at: [cx, cz], sea,
    /** the hull's waterline, for the water (it is not drawn inside): half breadths at 17 places from z0 to z0 + len */
    waterline: (() => { const z0 = -24.05, len = 48.3, w = []; for (let i = 0; i < 17; i++) { const z = z0 + len * i / 16; w.push(i === 0 || i === 16 ? 0 : Math.max(0, half(0, Math.max(-24, z)) - 0.12)); } w[0] = w[1]; return { x: cx, z: cz + z0, len, w }; })(),
    /** t: seconds; dt; sea(x, z): how high the water stands over its level there now (water.js), or null; eye: the camera */
    update(t, dt, seaAt, eye) {
      const d = eye ? Math.hypot(eye.x - cx, eye.z - cz) : 0;
      near.visible = d < 250; inner.visible = d < 80;
      if (d > 600 || !(dt > 0)) return;
      // what the water under the hull asks of it: the plane through its heights at the hull's points
      let sh = 0, sxx = 0, szz = 0, sxh = 0, szh = 0;
      if (seaAt) for (const [x, z] of pts) { const h = seaAt(cx + x, cz + z); sh += h; sxx += x * x; szz += z * z; sxh += x * h; szh += z * h; }
      // (a hull answers the sea more than its mean under it: it has its own swing, and the waves find it)
      const n = pts.length, wantH = 7 * sh / n, gust = wind.gustAt(cx, cz), wd = wind.uniforms.uWindDir.value;
      const wantR = 4 * Math.atan(sxx ? sxh / sxx : 0) + 0.02 * gust * wd.x, wantP = -2.5 * Math.atan(szz ? szh / szz : 0);   // (the wind heels her by her rigging)
      for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 0.02) {
        const h = Math.min(0.02, left);
        [st.heave, st.vh] = spring(st.heave, st.vh, wantH, 1.5, 0.32, h);
        [st.roll, st.vr] = spring(st.roll, st.vr, wantR, 1.0, 0.13, h);
        [st.pitch, st.vp] = spring(st.pitch, st.vp, wantP, 1.4, 0.3, h);
        for (const s of swing) { [s.a, s.va] = spring(s.a, s.va, -st.roll, 3.6, 0.12, h); [s.b, s.vb] = spring(s.b, s.vb, -st.pitch, 3.6, 0.12, h); }
      }
      st.heave = THREE.MathUtils.clamp(st.heave, -0.6, 0.6); st.roll = THREE.MathUtils.clamp(st.roll, -0.1, 0.1); st.pitch = THREE.MathUtils.clamp(st.pitch, -0.04, 0.04);
      group.position.y = sea + st.heave; group.rotation.set(st.pitch, 0, st.roll);
      for (const [fg, ng] of mastGroups) { fg.rotation.set(-st.vp * 0.12, 0, -st.vr * 0.12); ng.rotation.copy(fg.rotation); }   // the masts give a little as she turns
      for (const s of swing) s.g.rotation.set(s.b, 0, s.a);
      group.updateMatrixWorld(true);
      if (plank) {
        const B = v3.copy(plank.userData.B).applyMatrix4(group.matrixWorld), A = plank.userData.A;
        plank.lookAt(B); plank.scale.set(1, 1, A.distanceTo(B));
      }
      for (const k2 of ties) k2.t.set(k2.off, v3.copy(k2.on).applyMatrix4(group.matrixWorld));
    },
    /** how much of the ship's motion carries what is at this spot of the world at rest: 1 aboard, rising along the gangway, 0 ashore */
    weight(x, y, z) {
      const lx = x - cx, lz = z - cz, ly = y - sea;
      if (ly < box.y0 || ly > box.y1 || lz < box.z0 || lz > box.z1) return 0;
      if (gang && lz >= gang.z0 - 0.3 && lz <= gang.z1 + 0.3 && gang.side * lx > Math.abs(gang.xIn) - 0.3 && gang.side * lx < Math.abs(gang.xOut) + 0.3) return THREE.MathUtils.clamp((Math.abs(gang.xOut) - gang.side * lx) / Math.max(0.5, Math.abs(gang.xOut) - Math.abs(gang.xIn)), 0, 1);
      if (lz > 26 && Math.abs(lx) > 1.5) return 0;
      return Math.abs(lx) <= half(Math.max(-D0, Math.min(ly, 6)), Math.max(-24, Math.min(24, lz))) + 0.6 ? 1 : 0;
    },
    /** move an object that stands in the ship at rest to where the ship is now (w: weight()); returns what to hand to
     *  restore() after the picture */
    carry(o, w) {
      const keep = { o, p: o.position.clone(), q: o.quaternion.clone() };
      e.set(st.pitch * w, 0, st.roll * w); q.setFromEuler(e);
      o.position.set(keep.p.x - cx, keep.p.y - sea, keep.p.z - cz).applyQuaternion(q); o.position.x += cx; o.position.y += sea + st.heave * w; o.position.z += cz;
      o.quaternion.copy(q2.copy(q).multiply(keep.q));
      return keep;
    },
    restore(k2) { k2.o.position.copy(k2.p); k2.o.quaternion.copy(k2.q); },
  };
}

// a furled sail: cloth bundled along x, lumpy, thinner to its ends (a closed body: no face of it is seen from behind)
function bundle(len, r, R, mat) {
  const nx = Math.max(10, Math.round(len / 0.55)), nr = 8, pos = [], uv = [], k = K(mat), ring = [];
  for (let i = 0; i <= nx; i++) {
    const f = i / nx, x = (f - 0.5) * len, taper = Math.min(1, Math.sin(Math.PI * f) * 3 + 0.25), rr = r * taper * (0.82 + 0.36 * R());
    const row2 = []; for (let j = 0; j < nr; j++) { const a = j / nr * Math.PI * 2, q = rr * (0.9 + 0.2 * R()); row2.push([x, Math.sin(a) * q * 0.85 - (1 - taper) * 0.05, Math.cos(a) * q, f * len, a * r]); }
    ring.push(row2);
  }
  const tri = (a, b, c) => { for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); uv.push(p[3] * k, p[4] * k); } };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nr; j++) { const a = ring[i][j], b = ring[i + 1][j], c = ring[i + 1][(j + 1) % nr], d = ring[i][(j + 1) % nr]; tri(a, b, c); tri(a, c, d); }
  for (const [i, x] of [[0, -len / 2 - 0.05], [nx, len / 2 + 0.05]]) for (let j = 0; j < nr; j++) { const a = ring[i][j], d = ring[i][(j + 1) % nr], tip = [x, 0, 0, i ? len : 0, 0]; if (i) tri(a, tip, d); else tri(a, d, tip); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const gi = mergeSmooth(g);
  return gi;
}
// smooth normals for a mesh given as loose triangles: points at one place share theirs
function mergeSmooth(g) {
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, sum = new Map();
  const key = i => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
  for (let i = 0; i < p.count; i++) { const k = key(i), s = sum.get(k) || [0, 0, 0]; s[0] += n.getX(i); s[1] += n.getY(i); s[2] += n.getZ(i); sum.set(k, s); }
  for (let i = 0; i < p.count; i++) { const s = sum.get(key(i)), l = Math.hypot(s[0], s[1], s[2]) || 1; n.setXYZ(i, s[0] / l, s[1] / l, s[2] / l); }
  return g;
}
/** a cloth through fn(u, v), t thick: two faces, one to each side */
export function clothSheet(fn, nu, nv, t, mat) {
  const k = K(mat), P = [], N = [], e = 1e-3;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv; P.push(fn(u, v));
    const du = fn(Math.min(1, u + e), v).sub(fn(Math.max(0, u - e), v)), dv = fn(u, Math.min(1, v + e)).sub(fn(u, Math.max(0, v - e)));
    const n = du.cross(dv); if (n.lengthSq() < 1e-14) n.set(0, 1, 0); else n.normalize(); N.push(n);
  }
  const W = fn(1, 0.5).distanceTo(fn(0, 0.5)), H = fn(0.5, 1).distanceTo(fn(0.5, 0)), pos = [], nor = [], uv = [];
  const vtx = (i, j, s) => { const q = j * (nu + 1) + i, p = P[q], n = N[q]; pos.push(p.x + n.x * s * t / 2, p.y + n.y * s * t / 2, p.z + n.z * s * t / 2); nor.push(n.x * s, n.y * s, n.z * s); uv.push(i / nu * W * k, j / nv * H * k); };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) for (const s of [1, -1]) {
    const a = [i, j], b = [i + 1, j], c = [i + 1, j + 1], d = [i, j + 1];
    for (const [x, y] of s > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) vtx(x, y, s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
// a line that hangs between two points that move against each other: its shape is laid anew each time
function tie(mat) {
  const N = 9, S = 4, pos = new Float32Array((N + 1) * S * 3), idx = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) { const a = i * S + j, b = i * S + (j + 1) % S, c = a + S, d = b + S; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
  const uv = new Float32Array((N + 1) * S * 2); for (let i = 0; i <= N; i++) for (let j = 0; j < S; j++) { uv[(i * S + j) * 2] = j / S * 0.2; uv[(i * S + j) * 2 + 1] = i * 0.3; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = true;
  const d = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
  let n = 0;
  return {
    mesh,
    set(a, b) {
      d.subVectors(b, a); const len = d.length(), sag = 0.35 + 0.04 * len; d.normalize();
      u.set(0, 1, 0).cross(d); if (u.lengthSq() < 1e-6) u.set(1, 0, 0); u.normalize(); w.crossVectors(d, u);
      for (let i = 0; i <= N; i++) {
        const f = i / N, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f - sag * Math.sin(Math.PI * f), z = a.z + (b.z - a.z) * f;
        for (let j = 0; j < S; j++) { const an = j / S * Math.PI * 2, c = Math.cos(an) * 0.035, s = Math.sin(an) * 0.035, o = (i * S + j) * 3; pos[o] = x + u.x * c + w.x * s; pos[o + 1] = y + u.y * c + w.y * s; pos[o + 2] = z + u.z * c + w.z * s; }
      }
      g.attributes.position.needsUpdate = true;
      if (n++ % 30 === 0) g.computeVertexNormals();
    },
  };
}
// the chart on the cabin's table: a coast, soundings, a rose, drawn here
function chartTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 352; const g = c.getContext('2d');
  g.fillStyle = '#d9c9a0'; g.fillRect(0, 0, 512, 352);
  const R = rng(99);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${90 + R(0, 60) | 0},${70 + R(0, 40) | 0},40,${R(0.02, 0.07)})`; g.fillRect(R(0, 512), R(0, 352), R(2, 30), R(1, 4)); }
  g.strokeStyle = '#4a3520'; g.lineWidth = 2; g.beginPath(); g.moveTo(40, 300);
  for (let x = 40; x <= 470; x += 14) g.lineTo(x, 190 - 90 * Math.sin(x / 70) + R(-12, 12) - (x > 220 && x < 330 ? 70 : 0));
  g.stroke(); g.lineWidth = 1; g.fillStyle = '#4a3520'; g.font = '11px serif';
  for (let i = 0; i < 26; i++) g.fillText(String(2 + (R(0, 14) | 0)), R(60, 440), R(40, 150));
  g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, r = i % 2 ? 26 : 44; g.moveTo(420, 290); g.lineTo(420 + Math.cos(a) * r, 290 + Math.sin(a) * r); } g.stroke();
  g.strokeRect(8, 8, 496, 336);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------------------------------- piers and boats
/** A pier (a place's `docks`: {rect, y}): boards across on stringers and joists, piles down into the sea bed, braces. */
export function buildDock(d, ox, oz, M, ground, k) {
  const r = d.rect, x0 = Math.min(r[0], r[2]) + ox, x1 = Math.max(r[0], r[2]) + ox, z0 = Math.min(r[1], r[3]) + oz, z1 = Math.max(r[1], r[3]) + oz, y = d.y;
  const alongX = x1 - x0 >= z1 - z0, L = alongX ? x1 - x0 : z1 - z0, W = alongX ? z1 - z0 : x1 - x0, R = rng(Math.round(x0 * 7 + z0 * 13) + 5);
  const P = (a, c) => alongX ? [x0 + a, z0 + c] : [x0 + c, z0 + a];   // a along the pier, c across
  const grey = M.planks;
  for (let a = 0.11; a < L - 0.05; a += 0.22) {   // the boards, each a little its own
    const [x, z] = P(a, W / 2), w = W + 0.16 + R(-0.05, 0.05);
    k.box(alongX ? 0.2 : w, 0.05, alongX ? w : 0.2, grey, x, y - 0.025 - R(0, 0.008), z, 0, R(-0.01, 0.01));
  }
  for (const c of [0.12, W / 2, W - 0.12]) { const [xa, za] = P(0, c), [xb, zb] = P(L, c); k.log(0.09, M.timber, xa, y - 0.14, za, xb, y - 0.14, zb, 6); }
  const n = Math.max(1, Math.round(L / 2.6));
  for (let i = 0; i <= n; i++) {
    const a = Math.min(L - 0.15, Math.max(0.15, L * i / n)), ends = [];
    for (const c of [0.1, W - 0.1]) {
      const [x, z] = P(a, c), bed = Math.min(ground.height(x, z), y - 0.3) - 0.5, top = y + (i % 3 === 0 ? 0.75 : 0.12);
      k.log(0.13, M.bark, x, bed, z, x, top, z, 8, M.ends); ends.push([x, z, bed]);
      if (i % 3 === 0) k.put(new THREE.TorusGeometry(0.15, 0.025, 4, 10), M.sack, x, y + 0.45, z, Math.PI / 2);
    }
    const [xa, za] = P(a, 0.1), [xb, zb] = P(a, W - 0.1);
    k.log(0.08, M.timber, xa, y - 0.3, za, xb, y - 0.3, zb, 6);
    const deep = y - Math.max(ends[0][2], ends[1][2]);
    if (deep > 1.8) {   // a cross of braces, one on either side of the piles (in one plane their faces would lie in each other where they cross)
      const lo = y - Math.min(deep - 0.4, 2.6), [ox2, oz2] = alongX ? [0.08, 0] : [0, 0.08];
      k.log(0.05, M.timber, xa - ox2, y - 0.4, za - oz2, xb - ox2, lo, zb - oz2, 5); k.log(0.05, M.timber, xb + ox2, y - 0.4, zb + oz2, xa + ox2, lo, za + oz2, 5);
    }
  }
  return [(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2 + 0.2, (z1 - z0) / 2 + 0.2, 0];
}

/** A clinker-built rowing boat, 4.6 x 1.6 m: its own frame has the bow at -z (its front), the keel at y = -0.28. */
export function buildBoat(M, seed) {
  const R = rng(seed), k = kit(), wood = tinted(M.planks, new THREE.Color(1.25 + R(-0.15, 0.15), 1.05, 0.8)), LEN = 4.6, B = 0.8;
  const hw = (t, v) => {   // half breadth at t (0 stern .. 1 bow), v (0 keel .. 1 gunwale)
    const plan = t < 0.3 ? 0.78 + 0.22 * Math.sin(Math.PI * t / 0.6) : Math.pow(Math.max(0, 1 - Math.pow((t - 0.3) / 0.7, 2.3)), 0.62);
    return B * plan * Math.pow(v, 0.55 - 0.15 * t);
  };
  const yOf = (t, v) => -0.28 + 0.62 * v + 0.16 * Math.pow(Math.abs(t - 0.45) * 2, 2.2) * v, zOf2 = t => (0.5 - t) * LEN;
  const NS = 12, NV = 6, out = sheet(wood);
  for (const s of [1, -1]) for (let j = 0; j < NV; j++) for (let i = 0; i < NS; i++) {
    const t0 = i / NS, t1 = (i + 1) / NS, v0 = j / NV, v1 = (j + 1) / NV, lap = 0.014;
    const pt = (t, v, o, inn) => { const w = Math.max(0, hw(t, v) + o - (inn ? 0.03 : 0)); return [s * w, yOf(t, v) + (inn ? 0.012 : 0), zOf2(t), zOf2(t), v * 0.9]; };
    out.face(pt(t0, v0, lap), pt(t1, v0, lap), pt(t1, v1, 0), pt(t0, v1, 0), s, -0.3, 0);          // a strake: its lower edge stands over the one below
    out.face(pt(t0, v0, lap, 1), pt(t1, v0, lap, 1), pt(t1, v1, 0, 1), pt(t0, v1, 0, 1), -s, 0.4, 0);
    if (j === NV - 1) out.face(pt(t0, 1, 0.03), pt(t1, 1, 0.03), pt(t1, 1, -0.05), pt(t0, 1, -0.05), 0, 1, 0);
  }
  const g = new THREE.Group(); g.add(meshOf(out.build(), wood));
  k.box(0.07, 0.1, LEN - 0.3, M.timber, 0, -0.3, 0.05);
  k.box(0.06, 0.75, 0.08, M.timber, 0, 0.12, -LEN / 2 + 0.06, -0.25); k.box(2 * hw(0, 0.9), 0.5, 0.05, wood, 0, 0.1, LEN / 2 - 0.02);
  for (const t of [0.2, 0.47, 0.72]) k.box(2 * hw(t, 0.72) - 0.04, 0.04, 0.24, M.planks, 0, yOf(t, 0.72), zOf2(t));
  for (let t = 0.12; t < 0.9; t += 0.13) k.box(2 * hw(t, 0.25) - 0.02, 0.025, 0.16, M.planks, 0, yOf(t, 0.2) + 0.03, zOf2(t));
  for (const s of [-1, 1]) { k.log(0.022, M.timber, s * 0.25, yOf(0.47, 0.72) + 0.05, zOf2(0.2) + 0.2, s * 0.3, yOf(0.6, 0.8) + 0.06, zOf2(0.85), 5); k.box(0.12, 0.02, 0.5, M.planks, s * 0.3, yOf(0.6, 0.8) + 0.06, zOf2(0.85) - 0.2, 0.05); k.box(0.05, 0.09, 0.05, M.timber, s * (hw(0.5, 1) - 0.01), yOf(0.5, 1) + 0.05, zOf2(0.5)); }
  g.add(k.build());
  return g;
}

let netTex = null;
/** the mesh of a net, drawn once: knots in a diamond pattern on nothing */
export function netMaterial() {
  if (!netTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.clearRect(0, 0, 128, 128); x.strokeStyle = '#5c4a30'; x.lineWidth = 3.2;
    for (let i = -128; i <= 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 128, 128); x.stroke(); x.beginPath(); x.moveTo(i, 0); x.lineTo(i - 128, 128); x.stroke(); }
    netTex = new THREE.CanvasTexture(c); netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping; netTex.colorSpace = THREE.SRGBColorSpace; netTex.anisotropy = 4;
  }
  const m = new THREE.MeshStandardMaterial({ map: netTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
  m.userData.meters = 0.45;
  return m;
}
