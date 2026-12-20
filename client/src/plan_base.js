// The small reckoning every part of the place plans shares (plan.js and its kin; the house has the same in
// server/src/plan.rs). No three.js here: numbers only.

/** three.js: rotation.y by deg turns (x, z) like this */
export function rot(x, z, deg) { const a = deg * (Math.PI / 180), c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; }
/** rounded to n places, halves away from zero (as plan.rs) */
export function rn(v, n) { const k = 10 ** n, r = Math.floor(Math.abs(v) * k + 0.5) / k; return v < 0 ? 0 - r : r; }
/** rounded to n places as the decimal number nearest to v, an exact half to the even digit (as plan.rs: pyr) */
export function pyr(v, n = 0) {
  if (!Number.isFinite(v)) return v;
  const a = Math.abs(v), q = a * 2 ** (n + 1);
  let r;
  if (Number.isInteger(q) && q % 2 === 1) { const j = Math.floor(a * 10 ** n); r = (j % 2 === 0 ? j : j + 1) / 10 ** n; }   // an exact half
  else r = Number(a.toFixed(n));
  return v < 0 ? 0 - r : r;
}
export const mod = (a, n) => { const r = a % n; return r < 0 ? r + n : r; };
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const pt = v => (Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : null);
/** a box at local (lx, lz) of a thing at o turned by deg: [cx, cz, half x, half z, deg, height] */
export function boxed(o, deg, lx, lz, hx, hz, h) { const [dx, dz] = rot(lx, lz, deg); return [rn(o[0] + dx, 3), rn(o[1] + dz, 3), rn(hx, 3), rn(hz, 3), mod(deg, 360), h]; }
/** something round as two boxes, one turned by 45 degrees */
export const roundSolid = (at, r, h) => [[at[0], at[1], r, r, 0, h], [at[0], at[1], r, r, 45, h]];
/** the corners of a turned rectangle */
export function corners(at, hx, hz, deg) { return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => { const [a, b] = rot(sx * hx, sz * hz, deg); return [at[0] + a, at[1] + b]; }); }
