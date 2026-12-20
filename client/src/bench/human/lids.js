// lids.js — the lids as a clean band of their own round each eye, laid on the face: from the ball's surface over the
// lid's edge and (above) its fold out to where it sinks into the skin. And the lashes, as thin blades of two triangles.
import { HY, HZ, EYE_C, EYE_R, lidEdge, setLids, headCore, EW } from './head.js';

const LID_R = EYE_R + 0.0021;
// the skin's height (hz) at a place seen from the front, without the opening and the fold
function skinZ(ax, hy) { let z = 0.09; for (let i = 0; i < 40; i++) { const d = headCore(ax, hy, z); z -= d * 0.8; if (Math.abs(d) < 2e-6 || z < 0.03) break; } return z; }

export function lidBand(segs, rowsN) {
  setLids(false);
  // the outline, once round: upper lid from the inner to the outer corner, lower lid back
  const line = [], half = segs / 2;
  for (let i = 0; i < segs; i++) { const up = i < half, k = up ? i / half : (segs - i) / half, t = -Math.cos(k * Math.PI) * 0.5 + (2 * k - 1) * 0.5; const e = lidEdge(Math.max(-0.995, Math.min(0.995, t)), up); line.push({ x: e[0], y: e[1], t, up, q: Math.max(0, 1 - t * t) }); }
  const pos = [], idx = [];
  const R = rowsN;
  line.forEach((p, i) => {
    const a = line[(i + segs - 1) % segs], b = line[(i + 1) % segs]; let nx = -(b.y - a.y), ny = b.x - a.x; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const cx = EYE_C[0] - 0.0004; if (nx * (p.x - cx) + ny * (p.y - EYE_C[1]) < 0) { nx = -nx; ny = -ny; }
    p.nx = nx; p.ny = ny;
    const cr = p.up ? 0.0013 + 0.0021 * p.q : 0.0022, soft = Math.sqrt(p.q);
    // rows: distance from the edge, push outward
    const rows = p.up
      ? [[0, -1], [0.00005, -0.00035], [0.0005, 0.0001], [cr * 0.62, 0.0002], [cr * 0.95, 0.0001], [cr + 0.0002, -0.0006 * soft], [cr + 0.0006, 0.0002 + 0.00055 * soft], [cr + 0.0018, 0.0002 + 0.0008 * soft], [cr + 0.0036, 0.0002 + 0.0003 * soft], [cr + 0.0054, -0.0005]]
      : [[0, -1], [0.00005, -0.0003], [0.0006, 0.00015], [0.0013, 0.00035], [0.0021, 0.0004], [0.0029, 0.0003], [0.0037, 0.0001], [0.0046, 0.0001], [0.0056, 0.0001], [0.0068, -0.0005]];
    for (let r = 0; r < R; r++) {
      const [d, o] = rows[R === 10 ? r : [0, 1, 3, 6, 9][r]], x = p.x + nx * d, y = p.y + ny * d; let z;
      if (o === -1) { const s = (EYE_R - 0.0009) ** 2 - (x - EYE_C[0]) ** 2 - (y - EYE_C[1]) ** 2; z = EYE_C[2] + Math.sqrt(Math.max(1e-6, s)); } else z = skinZ(x, y) + o * 1.15;
      pos.push(x, y + HY, z + HZ);
    }
  });
  for (let i = 0; i < segs; i++) for (let r = 0; r < R - 1; r++) { const a = i * R + r, b = ((i + 1) % segs) * R + r; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  // facing outward?
  { const A = idx.slice(R * 6, R * 6 + 3).map(i => pos.slice(i * 3, i * 3 + 3)), ux = A[1][0] - A[0][0], uy = A[1][1] - A[0][1], vx = A[2][0] - A[0][0], vy = A[2][1] - A[0][1]; if (ux * vy - uy * vx < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; } }
  setLids(true);
  // normals: the band's own, at its outer rows the face's
  const n = pos.length / 3, nrm = new Float32Array(n * 3), P = pos;
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const v of [a, b, c]) { nrm[v] += x; nrm[v + 1] += y; nrm[v + 2] += z; } }
  const e = 0.0005;
  setLids(false);
  for (let v = 0; v < n; v++) {
    let l = Math.hypot(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]) || 1; for (let k = 0; k < 3; k++) nrm[v * 3 + k] /= l;
    const r = v % R, w = r >= R - 1 ? 1 : r === R - 2 ? 0.75 : r === R - 3 ? 0.3 : 0; if (!w) continue;
    const x = P[v * 3], y = P[v * 3 + 1] - HY, z = P[v * 3 + 2] - HZ, gx = headCore(x + e, y, z) - headCore(x - e, y, z), gy = headCore(x, y + e, z) - headCore(x, y - e, z), gz = headCore(x, y, z + e) - headCore(x, y, z - e); l = Math.hypot(gx, gy, gz) || 1;
    const N = [nrm[v * 3] * (1 - w) + gx / l * w, nrm[v * 3 + 1] * (1 - w) + gy / l * w, nrm[v * 3 + 2] * (1 - w) + gz / l * w]; l = Math.hypot(...N); for (let k = 0; k < 3; k++) nrm[v * 3 + k] = N[k] / l;
  }
  setLids(true);
  return { pos, nrm: Array.from(nrm), idx, line };
}
export { LID_R };
