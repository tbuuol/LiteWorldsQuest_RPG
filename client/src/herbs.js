// The herbs: the meadow's and the wood's small plants, many of them, standing among the grass (not picked: they are
// the ground's cover, as the grass; the plants one picks for alchemy come later, as things of their own).
// Made as the grass of the old games is: a tuft (a few plants of one kind standing together) is a picture on three
// crossed, upright cards. The pictures are not files: every plant is drawn here, once, at load (stems, leaves with
// ribs, blossoms petal by petal), two tufts a kind, all on one sheet. Where which grows, rules decide (the same on every machine): each kind of ground has its
// plant communities, some of one kind alone (a drift of daisies), some mixed; which community holds a stretch, and
// how thick it stands, wide noise decides; much of the land has none. All over the map.
// They move in the one wind (wind.js): they lean with the gust that passes over them, as the grass beside them does.

import * as THREE from 'three';
import { wind } from './wind.js';

const CELL = 30, PLOT = 5, REACH = 60, CAP = 3000;
const LEAN = 0.45;            // how far a tuft's top leans in a full gust, of its height (the grass: about as much)
const TW = 384, TH = 384;    // one tuft on the sheet

// ---- the drawings ---------------------------------------------------------------------------------------------------
// A drawing is made in the plant's own measure: x from -1/3 (left) to 1/3, y from 0 (the ground) to 1 (its height).
function pen(g, seed) {
  let s = seed >>> 0;
  const rnd = (a = 0, b = 1) => { s = (s * 1664525 + 1013904223) >>> 0; return a + (b - a) * s / 4294967296; };
  const X = x => TW / 2 + x * TH, Y = y => TH - 4 - y * (TH - 10);
  const P = {
    rnd,
    /** a stem from (x0, y0) to (x1, y1), bowed by bow, w wide (in the plant's measure) */
    stem(x0, y0, x1, y1, w, col, bow = 0) {
      g.strokeStyle = col; g.lineWidth = Math.max(2.2, w * TH); g.lineCap = 'round';
      g.beginPath(); g.moveTo(X(x0), Y(y0)); g.quadraticCurveTo(X((x0 + x1) / 2 + bow), Y((y0 + y1) / 2), X(x1), Y(y1)); g.stroke();
    },
    /** a leaf from (x, y) at angle a (0 right, 90 up), len long, wid wide: two colours along it, a rib, a dark edge */
    leaf(x, y, a, len, wid, c1, c2, rib = 'rgba(255,255,230,0.35)') {
      g.save(); g.translate(X(x), Y(y)); g.rotate(-a * Math.PI / 180); const L = len * TH, W = wid * TH;
      const gr = g.createLinearGradient(0, 0, L, 0); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(L * 0.25, -W * 0.75, L * 0.7, -W * 0.6, L, 0); g.bezierCurveTo(L * 0.7, W * 0.6, L * 0.25, W * 0.75, 0, 0); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 1; g.stroke();
      g.strokeStyle = rib; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(L * 0.92, 0); g.stroke();
      g.restore();
    },
    /** a feathered leaf: a rib with small leaves to both sides */
    feather(x, y, a, len, c1, c2, pairs = 6, wid = 0.02) {
      const r = a * Math.PI / 180; P.stem(x, y, x + Math.cos(r) * len, y + Math.sin(r) * len, 0.004, c1);
      for (let i = 1; i <= pairs; i++) { const t = i / (pairs + 0.5), px = x + Math.cos(r) * len * t, py = y + Math.sin(r) * len * t, l = len * 0.36 * (1 - t * 0.55);
        P.leaf(px, py, a + 62, l, wid, c1, c2); P.leaf(px, py, a - 62, l, wid, c1, c2); }
      P.leaf(x + Math.cos(r) * len * 0.93, y + Math.sin(r) * len * 0.93, a, len * 0.2, wid, c1, c2);
    },
    /** a blossom of petals round a middle, seen a little from the side (squash: 1 from above .. 0.3 nearly edge on) */
    star(x, y, r, n, petal, pc, pc2, mid, mc, squash = 0.6, turn = 0) {
      g.save(); g.translate(X(x), Y(y)); g.rotate(turn); g.scale(1, squash); const R = r * TH;
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + 0.2; g.save(); g.rotate(a);
        const gr = g.createLinearGradient(0, 0, R, 0); gr.addColorStop(0, pc2); gr.addColorStop(0.45, pc); gr.addColorStop(1, pc);
        g.fillStyle = gr; g.beginPath(); g.ellipse(R * 0.55, 0, R * 0.5, R * petal, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = 0.8; g.stroke(); g.restore(); }
      if (mid > 0) { const gm = g.createRadialGradient(-R * mid * 0.3, -R * mid * 0.3, 0, 0, 0, R * mid); gm.addColorStop(0, 'rgba(255,255,255,0.55)'); gm.addColorStop(0.35, mc); gm.addColorStop(1, mc);
        g.fillStyle = mc; g.beginPath(); g.arc(0, 0, R * mid, 0, Math.PI * 2); g.fill(); g.fillStyle = gm; g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 0.8; g.stroke(); }
      g.restore();
    },
    /** a cushion of tiny blossoms (an umbel seen from the side) */
    cushion(x, y, rx, ry, col, col2, n = 40) {
      for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), d = Math.sqrt(rnd()), px = X(x + Math.cos(a) * rx * d), py = Y(y + Math.sin(a) * ry * d + ry * 0.4);
        g.fillStyle = rnd() < 0.3 ? col2 : col; g.beginPath(); g.arc(px, py, rnd(1.6, 2.9), 0, 6.283); g.fill(); }
    },
    /** a bell hanging at angle a (270 straight down), with a lighter, spotted mouth */
    bell(x, y, a, len, wid, c1, c2, spots = null) {
      g.save(); g.translate(X(x), Y(y)); g.rotate(-a * Math.PI / 180); const L = len * TH, W = wid * TH;
      const gr = g.createLinearGradient(0, 0, L, 0); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, -W * 0.25); g.bezierCurveTo(L * 0.3, -W * 0.5, L * 0.75, -W * 0.55, L, -W * 0.7); g.quadraticCurveTo(L * 1.08, 0, L, W * 0.7);
      g.bezierCurveTo(L * 0.75, W * 0.55, L * 0.3, W * 0.5, 0, W * 0.25); g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 0.9; g.stroke();
      if (spots) { g.fillStyle = spots; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(L * rnd(0.6, 0.95), W * rnd(-0.35, 0.35), 1.1, 0, 6.283); g.fill(); } }
      g.restore();
    },
    /** a round berry or bud with a light on it */
    ball(x, y, r, col, shine = 'rgba(255,255,255,0.6)') {
      g.fillStyle = col; g.beginPath(); g.arc(X(x), Y(y), r * TH, 0, 6.283); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 0.8; g.stroke();
      g.fillStyle = shine; g.beginPath(); g.arc(X(x) - r * TH * 0.3, Y(y) - r * TH * 0.3, r * TH * 0.28, 0, 6.283); g.fill();
    },
    raw: { g, X, Y },
  };
  return P;
}

const G1 = '#3f6b22', G2 = '#6f9a3a', G3 = '#8fb24c', GD = '#2c5219', GG = '#6d8a5a', ST = '#5d7a32';
// each kind: a plant's height in metres, how many stand in a tuft (n) and how large a plant is in the tuft's picture
// (z: 1 would fill its height), the colour the picture's empty parts take (so the edges do not darken), its shape
const KINDS = [
  { id: 'daisy', name: 'Margerite', h: 0.5, z: 0.7, n: 4, fill: G2, draw(P) {
    const n = Math.round(P.rnd(3, 5.4));
    for (let i = 0; i < n; i++) { const x0 = P.rnd(-0.05, 0.05), x1 = (i - (n - 1) / 2) * 0.13 + P.rnd(-0.03, 0.03), y1 = P.rnd(0.62, 0.9);
      P.stem(x0, 0, x1, y1, 0.008, ST, P.rnd(-0.05, 0.05));
      for (let j = 0; j < 4; j++) { const t = 0.1 + j * 0.17; P.leaf(x0 + (x1 - x0) * t, y1 * t, j % 2 ? 150 + P.rnd(-15, 15) : 30 + P.rnd(-15, 15), 0.11, 0.028, G1, G2); }
      P.star(x1, y1, 0.085, 17, 0.2, '#ffffff', '#e9e6d6', 0.3, '#f2b90f', P.rnd(0.5, 0.85), P.rnd(-0.4, 0.4)); } } },
  { id: 'chamomile', name: 'Kamille', h: 0.36, z: 0.5, n: 5, fill: G3, draw(P) {
    for (let i = 0; i < 9; i++) { const x1 = P.rnd(-0.27, 0.27), y1 = P.rnd(0.5, 0.92); P.stem(P.rnd(-0.04, 0.04), 0, x1, y1, 0.005, G2, P.rnd(-0.06, 0.06));
      for (let j = 0; j < 3; j++) P.feather(x1 * (0.2 + j * 0.25), y1 * (0.2 + j * 0.24), j % 2 ? 140 : 40, 0.1, G2, G3, 4, 0.008);
      P.star(x1, y1, 0.052, 13, 0.22, '#fdfdf6', '#e4e2d0', 0.36, '#e8c21c', P.rnd(0.45, 0.8), P.rnd(-0.5, 0.5)); } } },
  { id: 'yarrow', name: 'Schafgarbe', h: 0.55, z: 0.7, n: 3, fill: GG, draw(P) {
    for (let i = 0; i < 3; i++) { const x0 = (i - 1) * 0.04, x1 = (i - 1) * 0.17 + P.rnd(-0.03, 0.03), y1 = P.rnd(0.72, 0.9); P.stem(x0, 0, x1, y1 - 0.04, 0.008, ST, P.rnd(-0.04, 0.04));
      for (let j = 0; j < 5; j++) { const t = 0.08 + j * 0.16; P.feather(x0 + (x1 - x0) * t, y1 * t, j % 2 ? 155 : 25, 0.17 * (1 - t * 0.5), GG, '#8aa372', 9, 0.007); }
      for (let k = -2; k <= 2; k++) P.stem(x1, y1 - 0.06, x1 + k * 0.035, y1 - 0.005, 0.003, ST);
      P.cushion(x1, y1 - 0.01, 0.105, 0.03, '#f6f4ea', '#d9d5c2', 70); } } },
  { id: 'sage', name: 'Wiesensalbei', h: 0.55, z: 0.7, n: 3, fill: G1, draw(P) {
    for (let i = 0; i < 6; i++) P.leaf(P.rnd(-0.03, 0.03), 0.01, i < 3 ? 150 - i * 22 + P.rnd(-8, 8) : 30 + (i - 3) * 22 + P.rnd(-8, 8), P.rnd(0.24, 0.32), 0.1, GD, G1);
    for (let i = 0; i < 3; i++) { const x1 = (i - 1) * 0.15 + P.rnd(-0.03, 0.03), y1 = P.rnd(0.8, 0.96); P.stem((i - 1) * 0.03, 0, x1, y1, 0.008, '#5a5a3a', P.rnd(-0.03, 0.03));
      for (let w = 0; w < 9; w++) { const t = 0.48 + w * 0.058, x = (i - 1) * 0.03 + (x1 - (i - 1) * 0.03) * t, y = y1 * t, k = 1 - w * 0.05;
        for (const sd of [-1, 1]) { P.bell(x, y, 90 - sd * 62, 0.055 * k, 0.03 * k, '#4a2f9c', '#7a5fd8'); P.bell(x, y, 90 - sd * 105, 0.035 * k, 0.022 * k, '#5b3fb0', '#8f78e0'); } } } } },
  { id: 'poppy', name: 'Klatschmohn', h: 0.55, z: 0.7, n: 3, fill: G2, draw(P) {
    for (let i = 0; i < 4; i++) { const x1 = (i - 1.5) * 0.15 + P.rnd(-0.03, 0.03), y1 = P.rnd(0.6, 0.86); P.stem(P.rnd(-0.04, 0.04), 0, x1, y1, 0.006, G2, P.rnd(-0.08, 0.08));
      for (let j = 0; j < 3; j++) P.feather(x1 * (0.15 + j * 0.2), y1 * (0.12 + j * 0.2), j % 2 ? 150 : 30, 0.14, G1, G2, 4, 0.016);
      if (i === 3) { P.ball(x1, y1, 0.026, G2, 'rgba(255,255,255,0.25)'); continue; }
      const R = P.raw, r = 0.1 * TH, cx = R.X(x1), cy = R.Y(y1);
      for (const [dx, dy, rx, ry, c] of [[0, -0.25, 1, 0.75, '#b81d0e'], [-0.55, 0.1, 0.7, 0.85, '#d42a16'], [0.55, 0.1, 0.7, 0.85, '#dc3a20'], [0, 0.3, 0.95, 0.6, '#e64a2a']]) {
        const gr = R.g.createRadialGradient(cx, cy, 0, cx + dx * r, cy + dy * r, r * 1.1); gr.addColorStop(0, '#7a0f08'); gr.addColorStop(0.35, c); gr.addColorStop(1, c);
        R.g.fillStyle = gr; R.g.beginPath(); R.g.ellipse(cx + dx * r, cy + dy * r, rx * r, ry * r, 0, 0, 6.283); R.g.fill(); R.g.strokeStyle = 'rgba(60,0,0,0.3)'; R.g.lineWidth = 0.8; R.g.stroke(); }
      P.ball(x1, y1 + 0.004, 0.02, '#17150f', 'rgba(255,255,255,0.2)'); } } },
  { id: 'stjohns', name: 'Johanniskraut', h: 0.6, z: 0.7, n: 3, fill: G2, draw(P) {
    for (let i = 0; i < 3; i++) { const x0 = (i - 1) * 0.03, x1 = (i - 1) * 0.16 + P.rnd(-0.02, 0.02), y1 = P.rnd(0.74, 0.86); P.stem(x0, 0, x1, y1, 0.008, '#6b5a2e', P.rnd(-0.02, 0.02));
      for (let j = 0; j < 9; j++) { const t = 0.08 + j * 0.09, x = x0 + (x1 - x0) * t, y = y1 * t; P.leaf(x, y, 20, 0.07, 0.03, G1, G2); P.leaf(x, y, 160, 0.07, 0.03, G1, G2); }
      for (let k = 0; k < 6; k++) { const fx = x1 + P.rnd(-0.1, 0.1), fy = y1 + P.rnd(0.0, 0.12); P.stem(x1, y1 - 0.03, fx, fy, 0.003, ST);
        P.star(fx, fy, 0.04, 5, 0.34, '#f2cb1c', '#d49a10', 0.2, '#f7e06a', P.rnd(0.55, 0.95), P.rnd(0, 1)); } } } },
  { id: 'foxglove', name: 'Fingerhut', h: 1.0, z: 0.8, n: 3, fill: G1, draw(P) {
    for (let i = 0; i < 7; i++) P.leaf(P.rnd(-0.02, 0.02), 0.005, i < 4 ? 168 - i * 20 : 12 + (i - 4) * 20, P.rnd(0.18, 0.25), 0.075, GD, G2);
    const x1 = P.rnd(-0.04, 0.04); P.stem(0, 0, x1, 0.97, 0.011, '#5c6a3a', P.rnd(-0.03, 0.03));
    for (let j = 0; j < 4; j++) P.leaf(x1 * (0.1 + j * 0.08), 0.12 + j * 0.08, j % 2 ? 140 : 40, 0.13, 0.045, G1, G2);
    for (let i = 0; i < 16; i++) { const t = 0.44 + i * 0.032, k = 1 - i * 0.04, sd = i % 3 === 2 ? -1 : 1;
      P.bell(x1 * t, 0.97 * t, sd > 0 ? 315 - P.rnd(0, 20) : 225 + P.rnd(0, 20), 0.085 * k, 0.045 * k, '#a8358c', '#e59ad0', '#6a1050'); }
    for (let i = 0; i < 4; i++) P.ball(x1 * (0.95 + i * 0.012), 0.955 + i * 0.012, 0.009 - i * 0.001, G3, 'rgba(255,255,255,0.2)'); } },
  { id: 'valerian', name: 'Baldrian', h: 0.8, z: 0.75, n: 3, fill: G2, draw(P) {
    for (let st = 0; st < 2; st++) { const x0 = (st - 0.5) * 0.05, x1 = (st - 0.5) * 0.22 + P.rnd(-0.03, 0.03), y1 = P.rnd(0.78, 0.9); P.stem(x0, 0, x1, y1, 0.009, '#66803f', P.rnd(-0.03, 0.03));
      for (let j = 0; j < 5; j++) { const t = 0.08 + j * 0.15; P.feather(x0 + (x1 - x0) * t, y1 * t, j % 2 ? 150 : 30, 0.2 * (1 - t * 0.5), G1, G2, 5, 0.022); }
      for (const [dx, dy, r] of [[0, 0.03, 0.07], [-0.08, -0.02, 0.05], [0.08, -0.02, 0.05]]) { P.stem(x1, y1 - 0.06, x1 + dx, y1 + dy - 0.01, 0.004, ST); P.cushion(x1 + dx, y1 + dy, r, r * 0.45, '#f4d5e0', '#fbeef2', 46); } } } },
  { id: 'nightshade', name: 'Tollkirsche', h: 0.7, z: 0.75, n: 2, fill: G1, draw(P) {
    for (let br = 0; br < 4; br++) { const x1 = (br - 1.5) * 0.17 + P.rnd(-0.03, 0.03), y1 = P.rnd(0.7, 0.95); P.stem(0, 0, x1, y1, 0.01, '#5a4a3a', P.rnd(-0.05, 0.05));
      for (let j = 0; j < 6; j++) { const t = 0.25 + j * 0.14, x = x1 * t, y = y1 * t, a = j % 2 ? 150 + P.rnd(-20, 10) : 30 + P.rnd(-10, 20);
        P.leaf(x, y, a, 0.17, 0.085, j % 2 ? GD : G1, G2);
        if (j % 2 === 0) { if (P.rnd() < 0.6) { P.star(x + 0.01, y - 0.03, 0.03, 5, 0.3, G3, G2, 0, G2, 0.9); P.ball(x + 0.01, y - 0.03, 0.021, '#0e0b12'); }
          else P.bell(x, y - 0.005, 265, 0.05, 0.03, '#5a3550', '#8a6a4a'); } } } } },
  { id: 'flyagaric', name: 'Fliegenpilz', h: 0.2, z: 0.45, n: 3, fill: '#b9a98a', draw(P) {
    const R = P.raw;
    for (const [x, hh, r] of [[-0.14, 0.52, 0.17], [0.13, 0.82, 0.25], [0.02, 0.3, 0.1]]) {
      const gs = R.g.createLinearGradient(R.X(x - 0.05), 0, R.X(x + 0.05), 0); gs.addColorStop(0, '#fbf8ee'); gs.addColorStop(1, '#cfc7b0');
      R.g.fillStyle = gs; R.g.beginPath(); R.g.moveTo(R.X(x - r * 0.2), R.Y(0)); R.g.quadraticCurveTo(R.X(x - r * 0.12), R.Y(hh * 0.5), R.X(x - r * 0.16), R.Y(hh)); R.g.lineTo(R.X(x + r * 0.16), R.Y(hh));
      R.g.quadraticCurveTo(R.X(x + r * 0.12), R.Y(hh * 0.5), R.X(x + r * 0.22), R.Y(0)); R.g.closePath(); R.g.fill();
      R.g.fillStyle = '#efe9d6'; R.g.fillRect(R.X(x - r * 0.24), R.Y(hh * 0.72), r * 0.48 * TH, 3.5);   // the ring
      const cx = R.X(x), cy = R.Y(hh), rr = r * TH; const gc = R.g.createRadialGradient(cx - rr * 0.3, cy - rr * 0.45, 2, cx, cy, rr); gc.addColorStop(0, '#f0452c'); gc.addColorStop(1, '#a8160d');
      R.g.fillStyle = gc; R.g.beginPath(); R.g.moveTo(cx - rr, cy + rr * 0.1); R.g.bezierCurveTo(cx - rr * 0.95, cy - rr * 0.75, cx + rr * 0.95, cy - rr * 0.75, cx + rr, cy + rr * 0.1);
      R.g.quadraticCurveTo(cx, cy + rr * 0.3, cx - rr, cy + rr * 0.1); R.g.fill(); R.g.strokeStyle = 'rgba(60,0,0,0.35)'; R.g.lineWidth = 1; R.g.stroke();
      R.g.fillStyle = '#fffdf2'; for (let i = 0; i < 13; i++) { const a = P.rnd(3.5, 5.9), d = P.rnd(0.15, 0.9); R.g.beginPath(); R.g.ellipse(cx + Math.cos(a) * rr * d, cy + Math.sin(a) * rr * d * 0.6 + rr * 0.05, P.rnd(1.6, 3.8), P.rnd(1.2, 2.6), 0, 0, 6.283); R.g.fill(); }
    } } },
  { id: 'comfrey', name: 'Beinwell', h: 0.6, z: 0.7, n: 2, fill: G1, draw(P) {
    for (let i = 0; i < 7; i++) P.leaf(P.rnd(-0.03, 0.03), 0.01, i < 4 ? 160 - i * 22 : 20 + (i - 4) * 22, P.rnd(0.36, 0.48), 0.13, GD, G2);
    for (let st = 0; st < 2; st++) { const x1 = (st - 0.5) * 0.24 + P.rnd(-0.03, 0.03), y1 = P.rnd(0.8, 0.94); P.stem(0, 0, x1, y1, 0.011, '#5f7a3a', P.rnd(-0.04, 0.04));
      for (let j = 0; j < 3; j++) P.leaf(x1 * (0.35 + j * 0.2), y1 * (0.35 + j * 0.2), j % 2 ? 145 : 35, 0.2, 0.07, G1, G2);
      const sd = st ? 1 : -1; for (let i = 0; i < 7; i++) P.bell(x1 + sd * i * 0.02, y1 - i * i * 0.0035, 270 + sd * (8 + i * 4), 0.06, 0.03, '#6a2f8c', '#a67ac4'); } } },
  { id: 'marigold', name: 'Sumpfdotterblume', h: 0.34, z: 0.5, n: 4, fill: '#3f8030', draw(P) {
    const R = P.raw;
    for (let i = 0; i < 9; i++) { const x = P.rnd(-0.26, 0.26), y = P.rnd(0.2, 0.55); P.stem(P.rnd(-0.03, 0.03), 0, x, y, 0.006, G2, P.rnd(-0.04, 0.04));
      const gr = R.g.createRadialGradient(R.X(x) - 4, R.Y(y) - 4, 1, R.X(x), R.Y(y), 0.085 * TH); gr.addColorStop(0, '#5fa040'); gr.addColorStop(1, '#2a6020');
      R.g.fillStyle = gr; R.g.beginPath(); R.g.ellipse(R.X(x), R.Y(y), 0.085 * TH, 0.06 * TH, P.rnd(-0.3, 0.3), 0, 6.283); R.g.fill(); R.g.strokeStyle = 'rgba(0,0,0,0.25)'; R.g.lineWidth = 0.8; R.g.stroke(); }
    for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.12 + P.rnd(-0.03, 0.03), y = P.rnd(0.62, 0.92); P.stem(P.rnd(-0.03, 0.03), 0, x, y, 0.007, G2, P.rnd(-0.04, 0.04));
      P.star(x, y, 0.075, 5, 0.42, '#f9cc0c', '#e09a08', 0.24, '#e8a80a', P.rnd(0.55, 0.9), P.rnd(0, 1)); } } },
  // flax (G4: picked for its fibre): slender stalks with narrow leaves, small blue blossoms at the tips
  { id: 'flax', name: 'Flachs', h: 0.7, z: 0.8, n: 5, fill: G2, draw(P) {
    for (let i = 0; i < 4; i++) { const x0 = (i - 1.5) * 0.03, x1 = (i - 1.5) * 0.12 + P.rnd(-0.03, 0.03), y1 = P.rnd(0.78, 0.95); P.stem(x0, 0, x1, y1, 0.005, ST, P.rnd(-0.03, 0.03));
      for (let j = 1; j < 9; j++) { const t = j / 10; P.leaf(x0 + (x1 - x0) * t, y1 * t, j % 2 ? 140 + P.rnd(-10, 10) : 40 + P.rnd(-10, 10), 0.075, 0.012, G1, G3); }
      P.star(x1, y1, 0.04, 5, 0.42, '#5f8fe0', '#3a5fb8', 0.2, '#f2e9a0', P.rnd(0.6, 0.9), P.rnd(0, 1)); } } },
];
const KI = Object.fromEntries(KINDS.map((k, i) => [k.id, i]));

// the plant communities of each kind of ground: what stands together, and how much of each (shares add up to 1);
// thick: tufts to a plot of 5 x 5 m where the community stands thickest
const COMMUNITIES = {
  meadow: [
    { thick: 5, of: { daisy: 1 } },
    { thick: 4, of: { poppy: 1 } },
    { thick: 4, of: { chamomile: 0.75, poppy: 0.25 } },
    { thick: 3, of: { yarrow: 0.6, sage: 0.4 } },
    { thick: 5, of: { daisy: 0.3, poppy: 0.15, yarrow: 0.2, sage: 0.15, stjohns: 0.1, chamomile: 0.1 } },
    { thick: 3, of: { sage: 0.7, stjohns: 0.3 } },
  ],
  edge: [
    { thick: 2, of: { foxglove: 1 } },
    { thick: 3, of: { stjohns: 0.6, foxglove: 0.2, yarrow: 0.2 } },
    { thick: 2, of: { valerian: 0.6, nightshade: 0.4 } },
  ],
  forest: [
    { thick: 2, of: { flyagaric: 1 } },
    { thick: 1, of: { nightshade: 0.7, flyagaric: 0.3 } },
    { thick: 0, of: {} },
  ],
  wet: [
    { thick: 5, of: { marigold: 1 } },
    { thick: 3, of: { comfrey: 0.6, valerian: 0.4 } },
    { thick: 4, of: { marigold: 0.6, comfrey: 0.4 } },
  ],
};

function sheet() {
  const cols = 6, rows = Math.ceil(KINDS.length * 2 / cols), cv = document.createElement('canvas'); cv.width = cols * TW; cv.height = rows * TH;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const fills = [];
  KINDS.forEach((k, ki) => [0, 1].forEach(v => {
    const t = ki * 2 + v, tx = (t % cols) * TW, ty = Math.floor(t / cols) * TH;
    g.save(); g.beginPath(); g.rect(tx, ty, TW, TH); g.clip(); g.translate(tx, ty);
    // the tuft: n plants side by side, each its own drawing and size, the small ones behind
    const lay = pen(g, 90 + ki * 57 + v * 311), plants = [];
    for (let i = 0; i < k.n; i++) plants.push({ off: ((i + 0.5) / k.n - 0.5) * 0.7 + lay.rnd(-0.04, 0.04), s: k.z * lay.rnd(0.68, 1), seed: 500 + ki * 131 + v * 977 + i * 71 });
    plants.sort((a, b) => a.s - b.s);
    for (const pl of plants) { g.save(); g.translate(TW / 2 + pl.off * TH, TH - 4); g.scale(pl.s, pl.s); g.translate(-TW / 2, -(TH - 4)); k.draw(pen(g, pl.seed)); g.restore(); }
    g.restore();
    fills.push([tx, ty, new THREE.Color(k.fill).convertLinearToSRGB()]);
  }));
  // the empty parts take the plant's own green (unseen, alpha 0): the edges of leaves do not darken when the picture
  // is read smaller or between its pixels
  const img = g.getImageData(0, 0, cv.width, cv.height), d = img.data;
  for (const [tx, ty, c] of fills) { const r = Math.round(c.r * 255), gg = Math.round(c.g * 255), b = Math.round(c.b * 255);
    for (let y = ty; y < ty + TH; y++) for (let x = tx; x < tx + TW; x++) { const i = (y * cv.width + x) * 4; if (d[i + 3] < 8) { d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 0; } } }
  const tex = new THREE.DataTexture(new Uint8Array(d.buffer), cv.width, cv.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 4; tex.needsUpdate = true;
  return { tex, cols, rows };
}

// three upright cards crossed, three rows high (they bend in the wind), the tile's picture on each; aT: how far up
function cards(h, tile, cols, rows) {
  const w = h * TW / TH, pos = [], uv = [], nor = [], up = [], ind = [], u0 = (tile % cols) / cols, v0 = Math.floor(tile / cols) / rows, du = 1 / cols, dv = 1 / rows, SEG = 3;
  for (let c = 0; c < 3; c++) { const a = c * Math.PI / 3 + 0.3, ca = Math.cos(a), sa = Math.sin(a), base = pos.length / 3;
    for (let r = 0; r <= SEG; r++) for (const sd of [-1, 1]) { const t = r / SEG;
      pos.push(ca * w / 2 * sd, t * h, sa * w / 2 * sd); uv.push(u0 + du * (sd < 0 ? 0.004 : 0.996), v0 + dv * (1 - t * 0.992 - 0.004)); nor.push(-sa * 0.3, 0.95, ca * 0.3); up.push(t); }
    for (let r = 0; r < SEG; r++) { const i = base + r * 2; ind.push(i, i + 1, i + 3, i, i + 3, i + 2); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(up, 1)); g.setIndex(ind);
  return g;
}

const hash = (a, b, s) => { const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
function noise(x, z, s) { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }

/** ground, flora (canopy), clutter (occupied): what the land is like; scene: where they are drawn */
export function createHerbs(ground, flora, clutter, scene, file = null) {
  const { tex, cols, rows } = sheet();
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  // seen from both sides but lit the same from both (the normals lean to the sky): three.js would turn the normal
  // round on the back side, and half of each plant came out dark
  mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n\tnormal = normalize( vNormal ); nonPerturbedNormal = normal;'); };
  // the wind: nothing of their own, they lean as wind.js says low plants do, with the gust passing over them
  wind.patchLow(mat, LEAN);
  const meshes = KINDS.map((k, ki) => [0, 1].map(v => { const im = new THREE.InstancedMesh(cards(k.h / k.z, ki * 2 + v, cols, rows), mat, CAP); im.count = 0; im.frustumCulled = false; im.receiveShadow = true; im.userData.noMirror = true; scene.add(im); return im; }));

  const W0 = ground.weights.image.data, W1 = ground.weights2.image.data, { nx, step, sea } = ground.meta, [x0, z0] = ground.meta.extent;
  const can = flora.canopy.image.data, cw = flora.canopy.image.width, chh = flora.canopy.image.height, [cx0, cz0, cx1, cz1] = flora.canopyExtent;
  const wAt = (x, z) => (Math.round((z - z0) / step) * nx + Math.round((x - x0) / step)) * 4;
  const crown = (x, z) => { const i = Math.floor((x - cx0) / (cx1 - cx0) * cw), j = Math.floor((z - cz0) / (cz1 - cz0) * chh); return i < 0 || j < 0 || i >= cw || j >= chh ? 0 : can[(j * cw + i) * 2] / 255; };
  // what kind of ground a spot is: 'meadow', 'edge', 'forest', 'wet', or none (roads, rock, sand, water, steep ground)
  const place = (x, z) => {
    const i = wAt(x, z); if (W1[i] > 70 || W1[i + 1] > 10) return null;
    const h = ground.height(x, z); if (h < sea + 0.12) return null;
    if (Math.abs(ground.height(x + 1, z) - h) + Math.abs(ground.height(x, z + 1) - h) > 0.9) return null;
    if (h < sea + 1.9) return 'wet';
    if (W1[i + 2] > 40) return null;
    const c = crown(x, z);
    return c > 0.6 ? 'forest' : c > 0.1 ? 'edge' : W0[i + 3] > 150 ? 'wet' : W0[i] > 90 ? 'meadow' : null;   // open moss: the swamp
  };

  const cells = new Map(), counts = KINDS.map(() => 0); let total = 0;
  const [, , x1, z1] = ground.meta.extent, p0 = Math.ceil((x0 + 4) / PLOT), p1 = Math.floor((x1 - 4) / PLOT) - 1, q0 = Math.ceil((z0 + 4) / PLOT), q1 = Math.floor((z1 - 4) / PLOT) - 1;
  // a cell of the land (6 x 6 plots) is sown when the player first comes near it, not the whole map at the start
  // With the file (content/core/flora plants.bin: every tuft once, the house knows them by their record number): the
  // tufts by cell as they are read; where each stands on the ground is looked up when one first comes near.
  const filed = file ? new Map() : null, byId = new Map(), out = new Set();
  if (file) {
    const raw = file.raw, n = Math.floor(raw.byteLength / 7);
    for (let i = 0; i < n; i++) {
      const ki = KI[file.kinds[raw.getUint8(i * 7 + 5)]]; if (ki === undefined) continue;
      const x = raw.getInt16(i * 7, true) / 10, z = raw.getInt16(i * 7 + 2, true) / 10, key = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
      if (!filed.has(key)) filed.set(key, []);
      filed.get(key).push(i);
    }
  }
  const made = (i, j) => {
    const key = i + ',' + j; let got = cells.get(key); if (got) return got;
    got = []; cells.set(key, got); const N = CELL / PLOT;
    if (file) {
      const raw = file.raw;
      for (const id of filed.get(key) || []) {
        const x = raw.getInt16(id * 7, true) / 10, z = raw.getInt16(id * 7 + 2, true) / 10, ki = KI[file.kinds[raw.getUint8(id * 7 + 5)]];
        const o = { id, x, y: ground.height(x, z) - 0.01, z, s: Math.max(0.3, raw.getUint8(id * 7 + 4) / 100), r: raw.getUint8(id * 7 + 6) / 256 * Math.PI * 2, ki, v: ((id * 2654435761) >>> 9) & 1 };
        got.push(o); byId.set(id, o); counts[ki]++; total++;
      }
      return got;
    }
    for (let pj = j * N; pj < (j + 1) * N; pj++) for (let pi = i * N; pi < (i + 1) * N; pi++) {
    if (pi < p0 || pi > p1 || pj < q0 || pj > q1) continue;
    const mx = (pi + 0.5) * PLOT, mz = (pj + 0.5) * PLOT;
    const where = place(mx, mz); if (!where) continue;
    const list = COMMUNITIES[where];
    // which community holds this stretch (wide noise, warped a little: the borders wander), and how thick it stands
    // (wide stretches without herbs between them)
    const wx = mx + (noise(mx * 0.05, mz * 0.05, 11) - 0.5) * 30, wz = mz + (noise(mx * 0.05, mz * 0.05, 12) - 0.5) * 30;
    const com = list[Math.floor(noise(wx * 0.022, wz * 0.022, where.length * 7) * list.length * 0.999)];
    const thick = Math.max(0, (noise(mx * 0.035, mz * 0.035, 21) * 0.7 + noise(mx * 0.13, mz * 0.13, 22) * 0.3 - 0.46) / 0.3);
    const n = Math.round(com.thick * Math.min(1, thick));
    const ids = Object.keys(com.of);
    for (let p = 0; p < n; p++) {
      const x = (pi + hash(pi * 53 + p, pj, 31)) * PLOT, z = (pj + hash(pi, pj * 53 + p, 32)) * PLOT;
      if (place(x, z) !== where) continue;
      let pick = hash(pi + p * 3, pj - p * 5, 33), id = ids[ids.length - 1]; for (const k of ids) { if (pick < com.of[k]) { id = k; break; } pick -= com.of[k]; }
      const ki = KI[id];
      if (clutter.occupied && clutter.occupied(x, z, 0.3)) continue;   // not in a trunk, a stone, a stump
      // patches of a few metres share their height (as the grass's clumps do), each plant differs a little
      const s = (0.72 + 0.4 * noise(x * 0.4, z * 0.4, 41)) * (0.88 + 0.24 * hash(pi - p, pj + p, 34));
      got.push({ x, y: ground.height(x, z) - 0.01, z, s, r: hash(pi + p, pj + p * 7, 35) * Math.PI * 2, ki, v: hash(pi + p * 7, pj, 36) < 0.5 ? 0 : 1 });
      counts[ki]++; total++;
    }
    // flax: sown apart from the communities (their plants stand where they stood before there was flax): small
    // fields of it in open meadow, where a wide noise of its own is high
    if (where === 'meadow' && noise(mx * 0.03, mz * 0.03, 77) * 0.75 + noise(mx * 0.11, mz * 0.11, 78) * 0.25 > 0.66) for (let p = 0; p < 4; p++) {
      const x = (pi + hash(pi * 59 + p, pj, 61)) * PLOT, z = (pj + hash(pi, pj * 59 + p, 62)) * PLOT;
      if (place(x, z) !== 'meadow' || (clutter.occupied && clutter.occupied(x, z, 0.3))) continue;
      if (got.some(o => Math.hypot(o.x - x, o.z - z) < 0.45)) continue;   // not in another tuft
      got.push({ x, y: ground.height(x, z) - 0.01, z, s: 0.85 + 0.3 * hash(pi - p, pj + p, 63), r: hash(pi + p, pj + p * 7, 64) * Math.PI * 2, ki: KI.flax, v: hash(pi + p * 7, pj, 65) < 0.5 ? 0 : 1 });
      counts[KI.flax]++; total++;
    }
    }
    return got;
  };

  let scale = 1, lastX = 1e9, lastZ = 1e9, mask = null, season = 1;
  // what was picked (the house says: spent): not drawn and not to be picked until its time is over
  let gone = [];   // [x, z, until (performance.now)]
  const picked = (x, z) => { for (const g of gone) if (Math.abs(g[0] - x) < 0.6 && Math.abs(g[1] - z) < 0.6 && Math.hypot(g[0] - x, g[1] - z) < 0.6) return true; return false; };
  const masked = (x, z) => { const i = Math.floor((x - mask.x0) / mask.res), j = Math.floor((z - mask.z0) / mask.res); return i >= 0 && j >= 0 && i < mask.w && j < mask.h && mask.data[j * mask.w + i] > 0; };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function refill(px, pz) {
    const n = meshes.map(() => [0, 0]), R = REACH * Math.max(0.5, Math.min(1.4, scale)), cr = Math.ceil(R / CELL), ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL);
    if (scale > 0 && season > 0.05) for (let j = cj - cr; j <= cj + cr; j++) for (let i = ci - cr; i <= ci + cr; i++) for (const o of made(i, j)) {
      const dx = o.x - px, dz = o.z - pz; if (dx * dx + dz * dz > R * R || n[o.ki][o.v] >= CAP) continue;
      if (mask && masked(o.x, o.z)) continue;
      if (out.has(o.id) || (gone.length && picked(o.x, o.z))) continue;
      q.setFromAxisAngle(UP, o.r); p.set(o.x, o.y, o.z); sc.setScalar(o.s);
      meshes[o.ki][o.v].setMatrixAt(n[o.ki][o.v]++, m4.compose(p, q, sc));
    }
    meshes.forEach((two, ki) => two.forEach((im, v) => { im.count = n[ki][v]; im.instanceMatrix.needsUpdate = true; }));
  }
  return {
    /** (of the land sown so far) */
    get total() { return total; }, get kinds() { return KINDS.map((k, i) => ({ id: k.id, name: k.name, count: counts[i] })); }, sheet: tex,
    configure(s) { scale = s; lastX = 1e9; },
    setMask(m) { mask = m; lastX = 1e9; },
    /** the season: no herbs in winter (as the ferns) */
    setSeason(s) { const v = s.fern ?? 1; if ((v > 0.05) !== (season > 0.05)) lastX = 1e9; season = v; },
    update(px, pz) {
      // (what was picked grows back when its time is over: looked at as often as the herbs are sown anew at the latest)
      if (gone.length) { const now = performance.now(), n = gone.length; gone = gone.filter(g => g[2] > now); if (gone.length !== n) lastX = 1e9; }
      if (Math.hypot(px - lastX, pz - lastZ) < 4) return; lastX = px; lastZ = pz; refill(px, pz);
    },
    /** are the tufts those of the file (each with its number: one can pick them), not sown by the rule? */
    get filed() { return !!file; },
    /** the house: these tufts (record numbers in plants.bin) are picked (on) or grown again; near: the player */
    setGone(ids, on) { for (const id of ids) { if (on) out.add(id); else out.delete(id); } lastX = 1e9; },
    /** the house: the plants within 0.6 m of this spot are picked, for so many seconds */
    hide(x, z, seconds) { if (seconds > 0) { gone.push([x, z, performance.now() + seconds * 1000]); lastX = 1e9; } },
    /** the plant the crosshair is on, within reach of the camera (only one that is drawn): { x, z, id, flax } */
    aimed(cam, reach = 3) {
      if (!(scale > 0) || season <= 0.05) return null;
      { const c = cam.position; made(Math.floor(c.x / CELL), Math.floor(c.z / CELL)); }
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), c = cam.position;
      const ci = Math.floor(c.x / CELL), cj = Math.floor(c.z / CELL);
      let best = null, bd = 0.3;
      for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const o of cells.get(i + ',' + j) || []) {
        const vx = o.x - c.x, vz = o.z - c.z; if (vx * vx + vz * vz > reach * reach) continue;
        if ((mask && masked(o.x, o.z)) || out.has(o.id) || (gone.length && picked(o.x, o.z))) continue;
        const vy = o.y + KINDS[o.ki].h * o.s * 0.5 - c.y, along = vx * f.x + vy * f.y + vz * f.z; if (along <= 0.1) continue;
        const d = Math.hypot(vx - f.x * along, vy - f.y * along, vz - f.z * along);
        if (d < bd) { bd = d; best = o; }
      }
      return best && { n: best.id, x: best.x, z: best.z, id: KINDS[best.ki].id, flax: best.ki === KI.flax };
    },
    stats() { return meshes.reduce((a, two) => a + two[0].count + two[1].count, 0); },
    /** (dev) where the nearest plant of a kind stands */
    nearest(id, px, pz) { for (let j = -10; j <= 10; j++) for (let i = -10; i <= 10; i++) made(Math.floor(px / CELL) + i, Math.floor(pz / CELL) + j); let best = null, bd = 1e18; const ki = KI[id]; for (const list of cells.values()) for (const o of list) if (o.ki === ki) { const d = (o.x - px) ** 2 + (o.z - pz) ** 2; if (d < bd) { bd = d; best = [o.x, o.z]; } } return best; },
  };
}
