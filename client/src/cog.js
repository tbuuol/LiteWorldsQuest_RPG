// A trading cog lying at anchor off the harbour ({at: [x, z], deg, len} of the place's `anchored`), built here from its
// lines (no model file): a round, deep hull of planks with a flat sheer rising to the ends, a straight raked stem and
// a sternpost with its rudder, a deck behind bulwarks with a rail, a castle aft and a smaller one forward, one mast
// with a fighting top, the yard with its sail furled, shrouds and stays, the anchor cable down into the water, a
// lantern on the sterncastle, a few barrels and crates on deck. Seen from outside only (no one goes aboard).
// Its own frame: the origin midships on the waterline, x across, y up, z along, the bow at +z (as ship.js).
// It rides the water: places.js keeps it among its floaters (the sea's height under it, followed slowly: it is heavy).

import * as THREE from 'three';
import { cylG, kit, halo, row, tinted, K, barrelG } from './build.js';

const RAD = Math.PI / 180;

/** def: {at, deg, len}; returns { group (add to the scene), floater (for places.js' floaters), tris } */
export function buildCog(def, ox, oz, M, lights, ground) {
  const L = Math.max(14, Math.min(32, def.len || 22)), B = L * 0.32, D = L * 0.1, R0 = L * 0.12, RE = L * 0.16;   // length, beam, draught, the rail's height midships / at the ends
  const x0 = ox + def.at[0], z0 = oz + def.at[1], yaw = (def.deg || 0) * RAD, sea = ground.meta.sea;
  const oak = tinted(M.planks, new THREE.Color(0.95, 0.75, 0.55)), tar = tinted(M.planks, new THREE.Color(0.42, 0.33, 0.26));
  const deckM = tinted(M.planks, new THREE.Color(1.55, 1.42, 1.18)), rope = tinted(M.plaster, new THREE.Color(0.24, 0.19, 0.14), { roughness: 1 });
  const sail = tinted(M.plaster, new THREE.Color(1.05, 0.98, 0.84), { roughness: 1 });
  const lampGlass = new THREE.MeshStandardMaterial({ color: 0x3a2a14, roughness: 0.3, emissive: 0xffb050, emissiveIntensity: 0 });

  // ---- the lines: u along (-1 stern .. 1 bow), y up
  const rail = u => R0 + (RE - R0) * Math.pow(Math.abs(u), 2.2);
  const zAt = (u, y) => { const t = Math.max(0, Math.min(1, (y + D) / (RE + D))); return u >= 0 ? u * L / 2 * (0.8 + 0.2 * t) : u * L / 2 * (0.88 + 0.12 * t); };
  const half = (u, y) => { const v = Math.max(0, Math.min(1, (y + D) / D)); return B / 2 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.4)), 0.55) * (1 - Math.pow(1 - v, 2.2)) * (y > 0 ? 1 - 0.012 * y : 1); };
  const deckY = u => rail(u) - 1.1, IN = 0.14;
  const NU = 28, NV = 9;
  const P = [], N = [], U = [], kp = K(oak);
  const tri = (a, b, c) => { P.push(...a, ...b, ...c); const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]], l = Math.hypot(...n) || 1; for (let i = 0; i < 3; i++) N.push(n[0] / l, n[1] / l, n[2] / l); };
  const quad = (a, b, c, d, ua, ub, uc, ud) => { tri(a, b, c); tri(a, c, d); U.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud); };
  const us = Array.from({ length: NU + 1 }, (_, i) => -1 + 2 * i / NU);
  // the outside, keel to rail, both sides
  const pt = (u, j, s) => { const y = -D + (rail(u) + D) * Math.pow(j / NV, 1.25); return [s * half(u, y), y, zAt(u, y)]; };
  for (const s of [-1, 1]) for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = pt(us[i], j, s), b = pt(us[i + 1], j, s), c = pt(us[i + 1], j + 1, s), d = pt(us[i], j + 1, s);
    const uv = q => [q[2] * kp, (q[1] + D) * kp * 1.4];
    if (s > 0) quad(a, d, c, b, uv(a), uv(d), uv(c), uv(b)); else quad(a, b, c, d, uv(a), uv(b), uv(c), uv(d));
  }
  // the bulwarks' inside, the rail's top, the deck
  const inner = (u, y, s) => { const h = half(u, y); return [s * Math.max(0, h - IN), y, zAt(u, y)]; };
  for (let i = 0; i < NU; i++) {
    const ua = us[i], ub = us[i + 1];
    for (const s of [-1, 1]) {
      const a = inner(ua, deckY(ua), s), b = inner(ub, deckY(ub), s), c = inner(ub, rail(ub), s), d = inner(ua, rail(ua), s);
      const uv = q => [q[2] * kp, q[1] * kp];
      if (s > 0) quad(a, b, c, d, uv(a), uv(b), uv(c), uv(d)); else quad(a, d, c, b, uv(a), uv(d), uv(c), uv(b));
      const o1 = pt(ua, NV, s), o2 = pt(ub, NV, s);
      if (s > 0) quad(d, c, o2, o1, [0, 0], [1, 0], [1, 0.1], [0, 0.1]); else quad(d, o1, o2, c, [0, 0], [0, 0.1], [1, 0.1], [1, 0]);
    }
  }
  const hullG = new THREE.BufferGeometry();
  hullG.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); hullG.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); hullG.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  const DP = [], DN = [], DU = [], kd = K(deckM);
  for (let i = 0; i < NU; i++) {
    const ua = us[i], ub = us[i + 1], ya = deckY(ua), yb = deckY(ub);
    const ha = Math.max(0, half(ua, ya) - IN), hb = Math.max(0, half(ub, yb) - IN), za = zAt(ua, ya), zb = zAt(ub, yb);
    const v = [[-ha, ya, za], [ha, ya, za], [hb, yb, zb], [-hb, yb, zb]];
    for (const q of [0, 2, 1, 0, 3, 2]) { DP.push(...v[q]); DN.push(0, 1, 0); DU.push(v[q][0] * kd, v[q][2] * kd); }
  }
  const deckG = new THREE.BufferGeometry();
  deckG.setAttribute('position', new THREE.Float32BufferAttribute(DP, 3)); deckG.setAttribute('normal', new THREE.Float32BufferAttribute(DN, 3)); deckG.setAttribute('uv', new THREE.Float32BufferAttribute(DU, 2));

  const k = kit(), kg = kit(), f = kit();
  k.put(hullG, oak); k.put(deckG, deckM);
  // wales: two dark bands along the sides; the stem and the sternpost with its rudder and tiller
  for (const s of [-1, 1]) for (const yw of [R0 * 0.25, R0 * 0.7]) for (let i = 2; i < NU - 2; i++) {
    const ua = us[i], ub = us[i + 1], a = [s * (half(ua, yw) + 0.06), yw, zAt(ua, yw)], b = [s * (half(ub, yw) + 0.06), yw, zAt(ub, yw)];
    k.log(0.09, tar, ...a, ...b, 5);
  }
  for (let j = 0; j < 6; j++) { const y0 = -D + (RE + D) * j / 6, y1 = -D + (RE + D) * (j + 1) / 6; k.log(0.16, tar, 0, y0, zAt(1, y0) + 0.08, 0, y1, zAt(1, y1) + 0.08, 6); }
  k.log(0.2, tar, 0, -D, zAt(-1, -D) - 0.1, 0, RE + 0.3, zAt(-1, RE) - 0.1, 6);
  { const zr = zAt(-1, 0) - 0.45; k.box(0.22, D + R0 * 0.8, 1.0, tar, 0, (-D + R0 * 0.8) / 2 - 0.2, zr - 0.1, -0.1, 0, 0); k.log(0.07, oak, 0, R0 * 0.75, zr + 0.3, 0, RE - 0.7, zr + 2.6, 5); }
  // the sterncastle: a raised deck on its own walls, crenellated; the forecastle on posts over the bow
  const castle = (uA, uB, lift, w0) => {
    const za = zAt(uA, R0), zb = zAt(uB, R0), y0 = deckY((uA + uB) / 2), y1 = rail((uA + uB) / 2) + lift, w = w0, l = Math.abs(zb - za), zc = (za + zb) / 2;
    k.box(w, y1 - y0, l, oak, 0, (y0 + y1) / 2, zc);
    k.box(w + 0.3, 0.16, l + 0.3, tar, 0, y1, zc);
    const nm = Math.round(l / 0.9), nw = Math.round(w / 0.9);
    for (let i = 0; i < nm; i++) for (const s of [-1, 1]) k.box(0.16, 0.55, l / nm * 0.55, oak, s * (w / 2 + 0.05), y1 + 0.35, zc - l / 2 + (i + 0.5) * l / nm);
    for (let i = 0; i < nw; i++) for (const s of [-1, 1]) k.box(w / nw * 0.55, 0.55, 0.16, oak, -w / 2 + (i + 0.5) * w / nw, y1 + 0.35, zc + s * (l / 2 + 0.05));
    return { y1, zc, l, w };
  };
  const wAft = 2 * Math.max(0.8, half(-0.78, R0) - 0.05), wFore = 2 * Math.max(0.7, half(0.76, R0) - 0.05);
  const aft = castle(-0.92, -0.62, 1.7, wAft), fore = castle(0.62, 0.86, 1.2, wFore);
  // the mast, its top, the yard with the sail furled on it, shrouds and stays
  const zm = L * 0.04, MH = L * 0.86, yd = deckY(0);
  k.cyl(0.26, 0.34, MH - yd, oak, 10, 0, (yd + MH) / 2, zm);
  k.cyl(0.95, 0.75, 0.7, oak, 10, 0, MH - 2.2, zm); k.cyl(0.98, 0.98, 0.08, tar, 10, 0, MH - 1.85, zm);
  const YH = MH - 4, YL = B * 1.75;
  k.log(0.16, oak, -YL / 2, YH, zm + 0.35, YL / 2, YH, zm + 0.35, 6);
  k.put(cylG(0.36, 0.36, YL - 0.8, sail, 10), sail, 0, YH - 0.42, zm + 0.42, 0, 0, Math.PI / 2, 1, 1, 1);
  for (let i = 0; i < 4; i++) { const x = -YL / 2 + 0.8 + i * (YL - 1.6) / 3; k.log(0.03, rope, x, YH - 0.05, zm + 0.42, x, YH - 0.8, zm + 0.42, 4); }
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const zc = zm - 1.4 + i * 1.0, yr = rail(zc / (L / 2)), xr = s * (half(zc / (L / 2), yr) - 0.05);
    k.log(0.035, rope, 0.25 * s, MH - 2.4, zm, xr, yr + 0.05, zc, 4);
  }
  k.log(0.045, rope, 0, MH - 1.6, zm + 0.2, 0, fore.y1 + 0.2, zAt(1, RE) - 0.4, 4);           // the forestay
  k.log(0.04, rope, 0, MH - 1.6, zm - 0.2, 0, aft.y1 + 0.3, aft.zc, 4);                        // the backstay
  // the anchor cable: out of the hawse at the bow, down into the water ahead, and on to the ground under it
  { const yh = rail(0.92) - 0.9, zh = zAt(0.9, yh), xh = 0.55, pts = [[xh, yh, zh], [xh + 0.2, yh - 1.6, zh + 1.8], [xh + 0.35, -0.6, zh + 4.2], [xh + 0.45, -3.5, zh + 7.5], [xh + 0.5, -7, zh + 11]];
    for (let i = 0; i + 1 < pts.length; i++) k.log(0.09, rope, ...pts[i], ...pts[i + 1], 6);
    k.cyl(0.22, 0.22, 0.3, tar, 8, xh, yh, zh, Math.PI / 2 - 0.3, 0, 0); }
  // on deck: barrels and crates, lashed
  const yd0 = deckY(0);
  for (const [x, z] of [[-0.9, -2.2], [-0.3, -2.4], [0.6, -2.1]]) barrelG(k, M, x, yd0, z, 0.95, 0.32);
  for (const [x, z, w] of [[-0.7, 2.6, 1.1], [0.6, 3.0, 0.9], [0.0, -4.0, 1.2]]) k.box(w, 0.8, w * 0.8, tinted(M.planks, new THREE.Color(1.2, 1.05, 0.8)), x, yd0 + 0.4, z, 0, 0.15, 0);
  // the lantern on a post at the sterncastle's back
  const ly = aft.y1 + 2.0, lz = aft.zc - aft.l / 2 + 0.3;
  k.log(0.06, oak, 0, aft.y1, lz, 0, ly - 0.3, lz, 5);
  k.cyl(0.18, 0.22, 0.06, M.iron, 6, 0, ly - 0.28, lz); k.cyl(0.24, 0.05, 0.22, M.iron, 6, 0, ly + 0.32, lz);
  kg.cyl(0.16, 0.16, 0.5, lampGlass, 6, 0, ly, lz);

  // ---- from afar: the hull as a few boxes, the castles, the mast and the yard
  f.box(B * 0.8, D + R0, L * 0.7, oak, 0, (R0 - D) / 2, 0);
  f.box(B * 0.45, D + R0, L * 0.2, oak, 0, (R0 - D) / 2, L * 0.42); f.box(B * 0.5, D + R0, L * 0.16, oak, 0, (R0 - D) / 2, -L * 0.42);
  f.box(aft.w, aft.y1 - yd, aft.l, oak, 0, (aft.y1 + yd) / 2, aft.zc); f.box(fore.w, fore.y1 - yd, fore.l, oak, 0, (fore.y1 + yd) / 2, fore.zc);
  f.cyl(0.3, 0.3, MH - yd, oak, 5, 0, (yd + MH) / 2, zm); f.box(YL, 0.6, 0.6, sail, 0, YH - 0.3, zm + 0.4);

  const group = new THREE.Group(); group.position.set(x0, sea, z0); group.rotation.order = 'YXZ'; group.rotation.y = yaw;
  const near = new THREE.Group(); near.add(k.build()); near.add(kg.build(false));
  const lod = new THREE.LOD(); lod.addLevel(near, 0); lod.addLevel(f.build(), 260); group.add(lod);
  let tris = 0; near.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; tris += o.geometry.attributes.position.count / 3; } });
  // its light: a plain PointLight in the group (the light pool takes it like any other)
  const l = new THREE.PointLight(0xffb050, 0, 14, 2); l.position.set(0, ly, lz); group.add(l);
  const hl = halo(1.8, 0xffb050, 0.5); hl.sp.position.set(0, ly, lz); group.add(hl.sp);
  lights.push({ kind: 'lamp', light: l, lightBase: 4, mat: lampGlass, matBase: 1.8, halos: [hl], rows: [row(l, 14, 0xffb050, 4)] });
  return { group, tris: Math.round(tris), floater: { o: group, x: x0, z: z0, yaw, a: 0, b: 0, l: L * 0.4, w: B * 0.4, k: 0.8 } };
}
