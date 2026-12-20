// atlas.js — the skin's one large texture (2048², painted in code on a canvas) and how the body finds its place in it.
// There are no texture coordinates on the mesh: every chart is a flat view of the REST pose (front of the face, side
// of the head, back of the hand, ...), and the material works out from a point's rest position and normal which
// charts it lies in. So the charts need no seams in the mesh, and the sliders carry the texture along.
// Channels: R = lighter (>0.5) / darker (<0.5), G = more blood, redder (>0.5) / less, bluish (<0.5),
//           B = height (0.5 = the surface; wrinkles, creases, veins, nail edges), A = hair (brows, lashes).
import * as THREE from 'three';
import { HY, HZ, EYE, EYE_C, EYE_R, MOUTH_W, mouthLine, lipTop, lipBot, lidEdge, EAR_O, FLINES, fline, UP as LID_UP, LSY as LID_LSY } from './head.js';
import { FINGERS, TOES } from './shape.js';

export const ATLAS_N = 2048;
// u, v: which rest coordinate runs along the chart's x and y ('x' mirrored = |x|); u0, v0: where the chart starts
// (metres); S: pixels per metre; x, y, w, h: its place in the atlas; wt: its weight there (GLSL), gate: where to look at all
export const CHARTS = {
  face:   { u: 'x', v: 'y', u0: -0.105, v0: 1.49, S: 3800, x: 0, y: 0, w: 798, h: 1026,
            gate: 'P.y > 1.49 && ax < 0.12', wt: 'smoothstep(0.1, 0.5, N3.z) * smoothstep(1.492, 1.52, P.y) * (1.0 - eyeK) * (1.0 - earK)' },
  side:   { u: 'z', v: 'y', u0: -0.07, v0: 1.49, S: 2860, x: 800, y: 0, w: 658, h: 772,
            gate: 'P.y > 1.49 && ax < 0.14', wt: 'max(smoothstep(0.5, 0.85, aN.x), earK) * smoothstep(1.492, 1.52, P.y) * (1.0 - eyeK)' },
  eye:    { u: 'x', mirror: true, v: 'y', u0: EYE[0] - 0.0125, v0: EYE[1] - 0.0125, S: 8000, x: 1790, y: 0, w: 200, h: 200,
            gate: 'eyeK > 0.5', wt: '1.0' },
  foot:   { u: 'x', mirror: true, v: 'z', u0: 0.03, v0: -0.12, S: 2000, x: 1462, y: 0, w: 320, h: 600,
            gate: 'P.y < 0.17', wt: 'smoothstep(0.15, 0.6, N3.y) * smoothstep(0.17, 0.13, P.y)' },
  handT:  { u: 'x', mirror: true, v: 'z', u0: 0.67, v0: -0.1, S: 3700, x: 0, y: 1030, w: 851, h: 629,
            gate: 'ax > 0.67', wt: 'smoothstep(0.05, 0.45, N3.y) * smoothstep(0.672, 0.69, ax)' },
  handB:  { u: 'x', mirror: true, v: 'z', u0: 0.67, v0: -0.1, S: 2400, x: 0, y: 1662, w: 552, h: 384,
            gate: 'ax > 0.67', wt: 'smoothstep(0.05, 0.45, -N3.y) * smoothstep(0.672, 0.69, ax)' },
  torsoF: { u: 'x', v: 'y', u0: -0.2, v0: 0.765, S: 1380, x: 856, y: 1030, w: 552, h: 1014,
            gate: 'ax < 0.2 && P.y < 1.5 && P.y > 0.765', wt: 'smoothstep(0.1, 0.5, N3.z) * smoothstep(0.2, 0.17, ax) * smoothstep(1.5, 1.47, P.y)' },
  torsoB: { u: 'x', v: 'y', u0: -0.2, v0: 0.765, S: 1380, x: 1412, y: 1030, w: 552, h: 1014,
            gate: 'ax < 0.2 && P.y < 1.5 && P.y > 0.765', wt: 'smoothstep(0.1, 0.5, -N3.z) * smoothstep(0.2, 0.17, ax) * smoothstep(1.5, 1.47, P.y)' },
};
for (const c of Object.values(CHARTS)) { c.u1 = c.u0 + c.w / c.S; c.v1 = c.v0 + c.h / c.S; }

const f = v => { const s = (+v).toFixed(5); return s.includes('.') ? s : s + '.0'; };
export function chartGLSL() {
  let s = `  float earK = step(0.06, ax) * smoothstep(${f(HZ + 0.022)}, ${f(HZ + 0.012)}, P.z) * step(1.5, P.y);\n`;
  for (const [name, c] of Object.entries(CHARTS)) {
    const U = c.u === 'x' ? (c.mirror ? 'ax' : 'P.x') : 'P.' + c.u, V = 'P.' + c.v;
    const sg = c.mirror ? '(P.x < 0.0 ? -1.0 : 1.0) * ' : '';
    s += `  if (${c.gate}) {   // ${name}
    float w = ${c.wt};
    if (w > 0.002) {
      vec2 t = (vec2(${U}, ${V}) - vec2(${f(c.u0)}, ${f(c.v0)})) * ${f(c.S)};
      vec2 sz = vec2(${f(c.w)}, ${f(c.h)});
      vec2 e = smoothstep(vec2(1.0), vec2(9.0), t) * smoothstep(vec2(1.0), vec2(9.0), sz - t);
      w *= e.x * e.y;
      t = clamp(t, vec2(1.5), sz - 1.5);
      acc += w * (textureGrad(atlasMap, (vec2(${f(c.x)}, ${f(c.y)}) + t) / ${f(ATLAS_N)}, vec2(${sg}dPx.${c.u}, dPx.${c.v}) * ${f(c.S / ATLAS_N)}, vec2(${sg}dPy.${c.u}, dPy.${c.v}) * ${f(c.S / ATLAS_N)}) - NEUT);
      ws += w;
    }
  }\n`;
  }
  return s;
}

// ------------------------------------------------------------------------------------------------ painting
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const R = v => `rgb(${Math.round(v * 255)},0,0)`, G = v => `rgb(0,${Math.round(v * 255)},0)`, B = v => `rgb(0,0,${Math.round(v * 255)})`, W = v => { const k = Math.round(v * 255); return `rgb(${k},${k},${k})`; };
const RGB = (r, g, b) => `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;

export function atlasTexture(debug) {
  const N = ATLAS_N;
  if (typeof document === 'undefined') {   // outside a browser: a neutral texture
    const d = new Uint8Array(16); for (let i = 0; i < 4; i++) d.set([128, 128, 128, 0], i * 4);
    const t = new THREE.DataTexture(d, 2, 2, THREE.RGBAFormat); t.needsUpdate = true; return t;
  }
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
  const main = mk(), hairC = mk(), sc = document.createElement('canvas');
  const mx = main.getContext('2d', { willReadFrequently: true }), hx = hairC.getContext('2d', { willReadFrequently: true }), sx = sc.getContext('2d');
  mx.fillStyle = 'rgb(128,128,128)'; mx.fillRect(0, 0, N, N);
  hx.fillStyle = '#000'; hx.fillRect(0, 0, N, N);
  // one layer of a chart: draw in metres (rest coordinates) on black, then add to / take from the atlas, blurred
  // op: '+' adds the drawn colour, '-' takes it away; hair: into the hair plane
  function layer(c, op, blur, fn, hair) {
    sc.width = c.w; sc.height = c.h;
    sx.fillStyle = '#000'; sx.fillRect(0, 0, c.w, c.h);
    sx.setTransform(c.S, 0, 0, c.S, -c.u0 * c.S, -c.v0 * c.S);
    sx.lineCap = 'round'; sx.lineJoin = 'round'; sx.globalCompositeOperation = 'lighter';
    fn(sx);
    sx.setTransform(1, 0, 0, 1, 0, 0);
    const t = hair ? hx : mx;
    t.save(); t.beginPath(); t.rect(c.x, c.y, c.w, c.h); t.clip();
    t.filter = blur ? `blur(${blur}px)` : 'none';
    t.globalCompositeOperation = op === '-' ? 'difference' : 'lighter';
    t.drawImage(sc, c.x, c.y); t.restore();
  }
  const line = (g, pts, w, style) => { g.strokeStyle = style; g.lineWidth = w; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke(); };
  // a smooth line through points (Catmull-Rom as Béziers)
  const curve = (g, p, w, style) => {
    g.strokeStyle = style; g.lineWidth = w; g.beginPath(); g.moveTo(p[0][0], p[0][1]);
    for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)]; g.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]); }
    g.stroke();
  };
  const blob = (g, x, y, rx, ry, style, rot = 0) => { g.fillStyle = style; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill(); };
  // a soft blob: a radial fall-off (no blur needed)
  const soft = (g, x, y, rx, ry, ch, amount) => {
    g.save(); g.translate(x, y); g.scale(rx, ry);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, ch(amount)); gr.addColorStop(0.5, ch(amount * 0.6)); gr.addColorStop(1, ch(0));
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore();
  };
  const mm = 0.001;
  const sides = fn => { fn(1); fn(-1); };

  // ============================================================== the face (seen from the front)
  {
    const c = CHARTS.face, r = rng(3);
    const hp = (s, ax, hy) => [s * ax, HY + hy];
    const lid = (s, up, a = -1, b = 1, n = 24) => { const o = []; for (let i = 0; i <= n; i++) { const e = lidEdge(a + (b - a) * i / n, up); o.push(hp(s, e[0], e[1])); } return o; };
    // --- broad colour: shade in the eye sockets, under the lip; light on the bones; warm cheeks, nose, chin
    layer(c, '-', 0, g => sides(s => {
      soft(g, s * 0.032, HY - 0.021, 0.026, 0.017, R, 0.11);
      soft(g, s * 0.018, HY - 0.027, 0.011, 0.012, R, 0.1);
      soft(g, s * 0.031, HY - 0.039, 0.017, 0.0085, G, 0.16);            // bluish under the eye
      soft(g, s * 0.017, HY - 0.03, 0.008, 0.01, G, 0.14);
      soft(g, 0, HY - 0.109, 0.02, 0.0065, R, 0.1);
      soft(g, s * 0.03, HY - 0.118, 0.02, 0.012, R, 0.05);
    }));
    layer(c, '+', 0, g => sides(s => {
      soft(g, s * 0.03, HY - 0.004, 0.022, 0.008, R, 0.07);              // brow ridge
      soft(g, 0, HY - 0.035, 0.006, 0.022, R, 0.08);                     // the bridge of the nose
      soft(g, s * 0.047, HY - 0.046, 0.016, 0.009, R, 0.07);             // cheekbone
      soft(g, 0, HY + 0.035, 0.04, 0.022, R, 0.05);                      // forehead
      soft(g, s * 0.043, HY - 0.06, 0.022, 0.02, G, 0.2);                // cheek
      soft(g, 0, HY - 0.056, 0.014, 0.012, G, 0.12);                     // the tip of the nose
      soft(g, s * 0.012, HY - 0.062, 0.008, 0.007, G, 0.13);              // its wings
      soft(g, 0, HY - 0.122, 0.016, 0.012, G, 0.1);
    }));
    // blotches and small veins on cheeks and nose: no two alike
    layer(c, '+', 1.2, g => { for (let i = 0; i < 520; i++) { const a = r() * 6.283, d = Math.sqrt(r()), s = r() < 0.5 ? -1 : 1, nose = r() < 0.3; const x = nose ? (r() - 0.5) * 0.03 : s * (0.043 + Math.cos(a) * d * 0.024), y = nose ? HY - 0.05 - r() * 0.016 : HY - 0.06 + Math.sin(a) * d * 0.022; blob(g, x, y, (0.25 + 0.7 * r()) * mm, (0.25 + 0.6 * r()) * mm, G(0.06 + 0.16 * r()), r() * 3); } });
    layer(c, '-', 1.5, g => { for (let i = 0; i < 260; i++) blob(g, (r() - 0.5) * 0.17, HY - 0.14 + r() * 0.21, (0.3 + 0.9 * r()) * mm, (0.3 + 0.8 * r()) * mm, R(0.03 + 0.07 * r()), r() * 3); });
    // --- the eyes' edges: the lash line, the lower lid's rim, the corner
    layer(c, '-', 0.7, g => sides(s => {
      curve(g, lid(s, true, -0.98, 1.02), 0.7 * mm, R(0.24));
      curve(g, lid(s, true, -0.5, 1.0), 0.4 * mm, R(0.16));
      curve(g, lid(s, false, -0.5, 1.0), 0.4 * mm, R(0.1));
      curve(g, lid(s, true, -0.9, 0.95).map((p, i, a) => { const t = -0.9 + 1.85 * i / (a.length - 1); return [p[0], p[1] + 0.0011 + 0.0027 * Math.max(0, 1 - t * t)]; }), 0.5 * mm, R(0.17));   // the fold of the upper lid (where the shape has it)
      curve(g, lid(s, true, -0.7, 0.9).map((p, i, a) => { const t = -0.7 + 1.6 * i / (a.length - 1); return [p[0], p[1] + 0.0004 + 0.0012 * Math.max(0, 1 - t * t)]; }), 1.6 * mm, R(0.05));     // the lid itself a little darker
      const e = lidEdge(1, true); line(g, [hp(s, e[0], e[1]), hp(s, e[0] + 0.004, e[1] - 0.0012)], 0.5 * mm, R(0.22));
    }));
    layer(c, '+', 0.8, g => sides(s => { curve(g, lid(s, false, -0.85, 0.9).map(p => [p[0], p[1] - 0.0007]), 0.5 * mm, RGB(0.1, 0.12, 0)); }));   // the wet rim
    // --- nose and mouth
    layer(c, '-', 1.5, g => sides(s => {
      blob(g, s * 0.0074, HY - 0.0672, 0.0034, 0.0022, R(0.42));         // nostril
      curve(g, [hp(s, 0.0155, -0.0565), hp(s, 0.0185, -0.061), hp(s, 0.0175, -0.066), hp(s, 0.013, -0.0685)], 0.7 * mm, R(0.16));   // behind the wing
    }));
    const lipPath = (g, top) => { g.beginPath(); for (let i = 0; i <= 40; i++) { const ax = -MOUTH_W + 2 * MOUTH_W * i / 40, a = Math.abs(ax); const y = HY + mouthLine(a) + (top ? lipTop(a) : -lipBot(a)); if (i) g.lineTo(ax, y); else g.moveTo(ax, y); } for (let i = 40; i >= 0; i--) { const ax = -MOUTH_W + 2 * MOUTH_W * i / 40; g.lineTo(ax, HY + mouthLine(Math.abs(ax))); } g.closePath(); };
    layer(c, '+', 1.6, g => { g.fillStyle = G(0.2); lipPath(g, true); g.fill(); g.fillStyle = G(0.17); lipPath(g, false); g.fill(); });
    layer(c, '-', 1.6, g => { g.fillStyle = R(0.08); lipPath(g, true); g.fill(); });   // the upper lip is the darker one
    layer(c, '+', 2.5, g => { soft(g, 0, HY + mouthLine(0) - 0.0052, 0.011, 0.0032, R, 0.13); });   // the lower lip catches the light
    layer(c, '-', 0.8, g => {
      const pts = []; for (let i = 0; i <= 30; i++) { const ax = -(MOUTH_W + 0.0012) + 2 * (MOUTH_W + 0.0012) * i / 30; pts.push([ax, HY + mouthLine(Math.abs(ax))]); }
      curve(g, pts, 0.75 * mm, R(0.42));
      sides(s => { soft(g, s * (MOUTH_W + 0.0012), HY + mouthLine(MOUTH_W) - 0.0003, 0.003, 0.0026, R, 0.3); });
      // the red's edge, a thin line
      g.strokeStyle = R(0.07); g.lineWidth = 0.4 * mm; lipPath(g, true); g.stroke(); lipPath(g, false); g.stroke();
    });
    // the lips' own fine lines (height), up and down
    layer(c, '-', 0.6, g => { for (let i = 0; i < 64; i++) { const ax = (r() * 2 - 1) * (MOUTH_W - 0.002), a = Math.abs(ax), up = r() < 0.45, y0 = HY + mouthLine(a), h = up ? lipTop(a) : -lipBot(a); line(g, [[ax, y0 + h * 0.12], [ax + (r() - 0.5) * 0.0012 + ax * 0.06, y0 + h * (0.55 + 0.4 * r())]], (0.18 + 0.2 * r()) * mm, B(0.1 + 0.14 * r())); } });
    // --- lines of age (height; the material scales them by the age). Forehead, between the brows, crow's feet,
    //     under the eyes, nose to mouth, mouth to chin, cheeks, over the lip, the neck
    const ageLines = g => {
      // the forehead: the furrows of head.js (the old face has them in its shape, too), each drawn in pieces of
      // changing width and depth, with a finer broken line between two of them
      for (let k = 0; k < FLINES.length; k++) {
        const w0 = FLINES[k][5];
        let x = -w0 + 0.005 * r();
        while (x < w0 - 0.006) {
          const x1 = Math.min(w0, x + 0.014 + 0.03 * r()), n = 12, wd = (0.55 + 0.7 * r()) * mm, dp = 0.16 + 0.16 * r();
          for (let i = 0; i < n; i++) {   // (thin at its ends, widest in its middle)
            const xa = x + (x1 - x) * i / n, xb = x + (x1 - x) * (i + 1) / n, t = (i + 0.5) / n, kk = Math.pow(Math.sin(t * Math.PI), 0.6);
            line(g, [[xa, HY + fline(k, xa) + 0.0003 * Math.sin(xa * 420 + k)], [xb, HY + fline(k, xb) + 0.0003 * Math.sin(xb * 420 + k)]], wd * (0.35 + 0.65 * kk), B(dp * (0.4 + 0.6 * kk)));
          }
          x = x1 + 0.001 + 0.004 * r();
        }
        if (k < FLINES.length - 1) { let x = -w0 * 0.8; while (x < w0 * 0.7) { const x1 = x + 0.006 + 0.012 * r(), pts = []; for (let i = 0; i <= 6; i++) { const xx = x + (x1 - x) * i / 6; pts.push([xx, HY + (fline(k, xx) + fline(k + 1, xx)) / 2 + 0.0008 * Math.sin(xx * 300 + k * 2)]); } curve(g, pts, 0.35 * mm, B(0.07 + 0.06 * r())); x = x1 + 0.004 + 0.012 * r(); } }
      }
      sides(s => {
        curve(g, [hp(s, 0.0055, 0.008), hp(s, 0.0065, -0.002), hp(s, 0.0085, -0.011)], 1.1 * mm, B(0.28));   // frown
        curve(g, [hp(s, 0.0025, -0.014), hp(s, -0.0035, -0.0155)], 0.6 * mm, B(0.15));                          // across the root of the nose
        const e = lidEdge(1, true), cx = e[0] + 0.003, cy = e[1] - 0.0005;
        for (const [a, l] of [[0.75, 0.01], [0.38, 0.0125], [0.05, 0.013], [-0.3, 0.0125], [-0.62, 0.0105], [-0.95, 0.008]]) curve(g, [hp(s, cx + 0.001 * Math.cos(a), cy + 0.001 * Math.sin(a)), hp(s, cx + l * 0.55 * Math.cos(a), cy + l * 0.55 * Math.sin(a) + 0.0006), hp(s, cx + l * Math.cos(a * 1.15), cy + l * Math.sin(a * 1.15))], 0.75 * mm, B(0.26));
        // under the eye: the edge of the bag and a finer line inside it
        curve(g, [hp(s, 0.0165, -0.0305), hp(s, 0.021, -0.0375), hp(s, 0.031, -0.0415), hp(s, 0.042, -0.039), hp(s, 0.049, -0.033)], 1.3 * mm, B(0.24));
        curve(g, [hp(s, 0.02, -0.0315), hp(s, 0.03, -0.0355), hp(s, 0.041, -0.0335)], 0.7 * mm, B(0.2));
        curve(g, [hp(s, 0.022, -0.012), hp(s, 0.032, -0.0095), hp(s, 0.043, -0.0125)], 0.5 * mm, B(0.14));   // the upper lid, hanging
        curve(g, [hp(s, 0.019, -0.0605), hp(s, 0.024, -0.071), hp(s, 0.0305, -0.084), hp(s, 0.0335, -0.097)], 1.5 * mm, B(0.3));          // nose to mouth
        curve(g, [hp(s, 0.0285, -0.094), hp(s, 0.0305, -0.104), hp(s, 0.03, -0.116)], 1.3 * mm, B(0.24));                                // mouth to chin
        curve(g, [hp(s, 0.047, -0.052), hp(s, 0.05, -0.07), hp(s, 0.047, -0.092), hp(s, 0.041, -0.108)], 1.2 * mm, B(0.13));            // down the cheek
        for (let i = 0; i < 5; i++) { const ax = 0.005 + i * 0.0042 + r() * 0.001; line(g, [hp(s, ax, -0.0815 - ax * 0.05), hp(s, ax + 0.0006, -0.0755)], 0.3 * mm, B(0.14)); }   // over the lip
        curve(g, [hp(s, 0.004, -0.111), hp(s, 0.012, -0.1085), hp(s, 0.019, -0.11)], 0.6 * mm, B(0.14));                                   // over the chin
      });
      // the neck: rings, and two cords down from the chin
      for (const [y, w0] of [[1.552, 0.045], [1.533, 0.05], [1.512, 0.05]]) { const pts = []; for (let i = 0; i <= 12; i++) { const x = -w0 + 2 * w0 * i / 12; pts.push([x, y + 0.0015 * Math.sin(x * 90 + y * 50) - 2.2 * x * x]); } curve(g, pts, 1.5 * mm, B(0.1)); }
      sides(s => curve(g, [[s * 0.012, 1.565], [s * 0.014, 1.54], [s * 0.019, 1.51]], 1.4 * mm, B(0.1)));
    };
    layer(c, '-', 2.4, ageLines);
    // fine crossing lines of old skin on the cheeks and under the eyes
    layer(c, '-', 1.2, g => sides(s => { for (let i = 0; i < 70; i++) { const x = s * (0.018 + r() * 0.028), y = HY - 0.035 - r() * 0.07, a = (r() - 0.5) * 1.2 + (r() < 0.5 ? 1.2 : -0.3), l = (2 + 4 * r()) * mm; line(g, [[x, y], [x + Math.cos(a) * l * s, y + Math.sin(a) * l]], 0.4 * mm, B(0.05 + 0.05 * r())); } }));
    // --- moles, a small scar on the brow
    layer(c, '-', 0.8, g => { for (const [x, hy, rr, a] of [[-0.041, -0.077, 0.9, 0.38], [0.022, 0.031, 0.6, 0.3], [0.052, -0.103, 0.7, 0.32], [-0.012, -0.118, 0.5, 0.25], [0.036, -0.049, 0.45, 0.22]]) blob(g, x, HY + hy, rr * mm, rr * 0.9 * mm, R(a)); });
    // --- hair: brows and lashes
    layer(c, '+', 0.45, g => sides(s => {
      // the brow: a spine from the root over the arch to the tail; hairs lean outward, upward at the root, flat at the tail
      const A = [0.0105, -0.0098], Bp = [0.033, -0.0028], C = [0.0565, -0.0092];
      for (let i = 0; i < 380; i++) {
        const t = Math.pow(r(), 0.85), q = 1 - t;
        const px = q * q * A[0] + 2 * q * t * Bp[0] + t * t * C[0], py = q * q * A[1] + 2 * q * t * Bp[1] + t * t * C[1];
        const th = (3.0 - 2.1 * t) * mm * (t < 0.08 ? 0.6 + 5 * t : 1), off = (r() - 0.5) * 2 * th;
        const ang = (1.25 - 1.5 * Math.min(1, t * 1.25)) + (r() - 0.5) * 0.5 - off / th * 0.25;
        const len = (2.6 + 2.6 * r()) * mm * (1 - 0.35 * t), x0 = px - Math.cos(ang) * len * 0.3, y0 = py + off - Math.sin(ang) * len * 0.3;
        const dens = Math.min(1, 0.4 + 3 * t) * (1 - 0.5 * Math.max(0, t - 0.75) * 4);
        g.strokeStyle = W((0.5 + 0.5 * r()) * dens); g.lineWidth = (0.22 + 0.16 * r()) * mm;
        g.beginPath(); g.moveTo(s * x0, HY + y0); g.quadraticCurveTo(s * (x0 + Math.cos(ang) * len * 0.5), HY + y0 + Math.sin(ang) * len * 0.5, s * (x0 + Math.cos(ang - 0.3) * len), HY + y0 + Math.sin(ang - 0.3) * len); g.stroke();
      }
      // stray hairs between and above
      for (let i = 0; i < 26; i++) { const x = 0.004 + r() * 0.05, y = -0.011 + r() * 0.012 + (x > 0.03 ? -(x - 0.03) * 0.2 : 0), a = 0.9 - x * 14 + (r() - 0.5); const l = (1.5 + 1.5 * r()) * mm; line(g, [[s * x, HY + y], [s * (x + Math.cos(a) * l), HY + y + Math.sin(a) * l]], 0.2 * mm, W(0.25 + 0.2 * r())); }
      // lashes: from the lid's edge outward
      for (let i = 0; i < 46; i++) { const t = -0.8 + 1.8 * (i + r() * 0.8) / 46, e = lidEdge(t, true), l = (1.5 + 1.0 * r()) * mm * (0.6 + 0.4 * Math.cos(t * 1.3)), a = 1.57 - (t + 0.15) * 0.85 + (r() - 0.5) * 0.3; g.strokeStyle = W(0.55 + 0.4 * r()); g.lineWidth = 0.24 * mm; g.beginPath(); g.moveTo(s * e[0], HY + e[1]); g.quadraticCurveTo(s * (e[0] + Math.cos(a) * l * 0.5), HY + e[1] + Math.sin(a) * l * 0.35, s * (e[0] + Math.cos(a + 0.25) * l), HY + e[1] + Math.sin(a) * l); g.stroke(); }
      for (let i = 0; i < 22; i++) { const t = -0.5 + 1.45 * (i + r() * 0.8) / 22, e = lidEdge(t, false), l = (0.7 + 0.6 * r()) * mm, a = -1.57 - (t + 0.1) * -0.7 + (r() - 0.5) * 0.4; line(g, [[s * e[0], HY + e[1] - 0.0003], [s * (e[0] + Math.cos(a) * l), HY + e[1] + Math.sin(a) * l]], 0.18 * mm, W(0.35 + 0.3 * r())); }
    }), true);
  }

  // ============================================================== the side of the head (z, y)
  {
    const c = CHARTS.side, r = rng(5);
    const ez = HZ + EAR_O[2], ey = HY + EAR_O[1];
    layer(c, '+', 0, g => { soft(g, ez - 0.004, ey, 0.03, 0.04, G, 0.26); soft(g, ez - 0.002, ey - 0.027, 0.01, 0.01, G, 0.14); });   // the ear is redder, the lobe most
    layer(c, '-', 2, g => {
      blob(g, ez + 0.0012, ey - 0.0045, 0.0046, 0.0072, R(0.3));            // the bowl
      blob(g, ez + 0.0058, ey - 0.004, 0.0022, 0.003, R(0.3));              // ... and the hole
      curve(g, [[ez - 0.006, ey + 0.019], [ez - 0.0105, ey + 0.008], [ez - 0.0095, ey - 0.006]], 1.6 * mm, R(0.2));   // under the rim
      curve(g, [[ez + 0.0145, ey - 0.03], [ez + 0.016, ey - 0.012], [ez + 0.0135, ey + 0.012], [ez + 0.008, ey + 0.028]], 1.3 * mm, R(0.12));   // where the ear meets the cheek
      soft(g, HZ - 0.012, 1.585, 0.02, 0.03, R, 0.08);                      // behind the jaw
    });
    layer(c, '-', 2.2, g => {
      const e = lidEdge(1, true), cy = HY + e[1], cz = HZ + 0.066;
      for (const [a, l] of [[0.6, 0.011], [0.25, 0.014], [-0.1, 0.014], [-0.45, 0.012], [-0.8, 0.009]]) curve(g, [[cz, cy + a * 0.004], [cz - l * 0.4, cy + a * 0.008 + 0.0005], [cz - l * 0.75, cy + a * 0.013]], 0.8 * mm, B(0.17));
      for (const y of [1.552, 1.533, 1.512]) curve(g, [[0.085, y - 0.006], [0.05, y + 0.001], [0.01, y + 0.004], [-0.03, y + 0.002]], 1.5 * mm, B(0.09));
      curve(g, [[HZ + 0.03, HY - 0.05], [HZ + 0.037, HY - 0.075], [HZ + 0.035, HY - 0.1]], 0.7 * mm, B(0.12));
      curve(g, [[HZ + 0.006, HY - 0.035], [HZ + 0.009, HY - 0.06]], 0.6 * mm, B(0.16));   // in front of the ear
    });
    layer(c, '-', 1.2, g => { for (let i = 0; i < 160; i++) blob(g, -0.07 + r() * 0.23, 1.49 + r() * 0.27, (0.3 + 0.9 * r()) * mm, (0.3 + 0.8 * r()) * mm, R(0.03 + 0.07 * r()), r() * 3); blob(g, 0.062, 1.573, 0.8 * mm, 0.7 * mm, R(0.3)); });
  }

  // ============================================================== the eye (the ball itself, from the front)
  {
    const c = CHARTS.eye, r = rng(9), X = EYE[0], Y = EYE[1], ir = EYE_R * Math.sin(0.5), pr = EYE_R * Math.sin(0.19);
    layer(c, '+', 0.6, g => { for (let i = 0; i < 70; i++) { const a = r() * 6.283, r0 = pr * (1.0 + 0.5 * r()), r1 = ir * (0.6 + 0.38 * r()); line(g, [[X + Math.cos(a) * r0, Y + Math.sin(a) * r0], [X + Math.cos(a + (r() - 0.5) * 0.1) * r1, Y + Math.sin(a) * r1]], (0.1 + 0.14 * r()) * mm, R(0.1 + 0.22 * r())); } blob(g, X, Y, pr * 1.9, pr * 1.9, R(0.05)); });
    layer(c, '-', 0.6, g => { for (let i = 0; i < 60; i++) { const a = r() * 6.283, r0 = pr * (1.1 + 0.6 * r()), r1 = ir * (0.7 + 0.3 * r()); line(g, [[X + Math.cos(a) * r0, Y + Math.sin(a) * r0], [X + Math.cos(a) * r1, Y + Math.sin(a) * r1]], (0.1 + 0.14 * r()) * mm, R(0.1 + 0.2 * r())); } });
    layer(c, '-', 1.2, g => { g.strokeStyle = R(0.36); g.lineWidth = 0.9 * mm; g.beginPath(); g.arc(X, Y, ir - 0.0002, 0, 6.3); g.stroke(); blob(g, X, Y, pr, pr, R(0.5)); });
    // the white: veins from the corners, shade towards the lids
    layer(c, '+', 0.7, g => { for (let i = 0; i < 26; i++) { const a = (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 1.7, pts = []; let rr = 0.0118, aa = a; for (let k = 0; k < 6; k++) { pts.push([X + Math.cos(aa) * rr, Y + Math.sin(aa) * rr]); rr -= 0.0008 + 0.0005 * r(); aa += (r() - 0.5) * 0.22; if (rr < ir + 0.0006) break; } if (pts.length > 1) curve(g, pts, (0.08 + 0.1 * r()) * mm, G(0.16 + 0.2 * r())); } });
    // the shade of the lids on the ball: all round, and a band under the upper lid (its edge and lashes stand over the ball)
    layer(c, '-', 5, g => { g.strokeStyle = R(0.14); g.lineWidth = 4 * mm; g.beginPath(); g.arc(X, Y, 0.0125, 0, 6.3); g.stroke(); blob(g, X, Y + LID_UP - LID_LSY + 0.0012, 0.014, 0.0028, R(0.34)); blob(g, X, Y + LID_UP - LID_LSY - 0.0012, 0.012, 0.0022, R(0.12)); });
    layer(c, '+', 5, g => { g.strokeStyle = G(0.1); g.lineWidth = 3 * mm; g.beginPath(); g.arc(X, Y, 0.0118, 0, 6.3); g.stroke(); blob(g, X - 0.0112, Y - 0.0012, 0.003, 0.0026, G(0.4)); });
  }

  // ============================================================== the back of the hand (x, z), palm down
  const fingerFrame = fi => { const F = FINGERS[fi], u = F.u, l = Math.hypot(u[0], u[2]); return { F, ux: u[0] / l, uz: u[2] / l, nx: -u[2] / l, nz: u[0] / l }; };
  {
    const c = CHARTS.handT, r = rng(13);
    const nails = [];
    for (let fi = 0; fi < 5; fi++) {
      const { F, ux, uz, nx, nz } = fingerFrame(fi), p3 = F.p[3], p4 = F.p[4], L = Math.hypot(p4[0] - p3[0], p4[1] - p3[1], p4[2] - p3[2]), r4 = F.r[4];
      const ox = F.up[0] * r4 * 0.8, oz = F.up[2] * r4 * 0.8, k = Math.max(0.35, Math.abs(F.up[1]));   // (the thumb's nail looks forward: seen narrower from above)
      nails.push({ x: p3[0] + ox, z: p3[2] + oz, a: Math.atan2(uz, ux), t0: F.nail.t0, t1: F.nail.t1, w: F.nail.w * k });
    }
    const nailPath = (g, n, grow = 0) => { g.save(); g.translate(n.x, n.z); g.rotate(n.a); g.beginPath(); const w = n.w + grow, t0 = n.t0 - grow, t1 = n.t1 + grow; g.moveTo(t0 + w * 0.6, -w); g.lineTo(t1 - w * 0.75, -w); g.quadraticCurveTo(t1, -w, t1, 0); g.quadraticCurveTo(t1, w, t1 - w * 0.75, w); g.lineTo(t0 + w * 0.6, w); g.quadraticCurveTo(t0, w, t0, 0); g.quadraticCurveTo(t0, -w, t0 + w * 0.6, -w); g.closePath(); g.restore(); };
    // tendons from the knuckles to the wrist, veins across them
    layer(c, '+', 7, g => { for (let fi = 0; fi < 4; fi++) { const a = FINGERS[fi].p[1]; curve(g, [[a[0] - 0.006, a[2]], [0.745, a[2] * 0.75 - 0.008], [0.705, a[2] * 0.45 - 0.014]], 3.2 * mm, B(0.16)); } });
    layer(c, '-', 7, g => { for (let fi = 0; fi < 3; fi++) { const a = FINGERS[fi].p[1], b = FINGERS[fi + 1].p[1]; curve(g, [[(a[0] + b[0]) / 2 - 0.004, (a[2] + b[2]) / 2], [0.75, (a[2] + b[2]) * 0.375 - 0.008]], 3.4 * mm, B(0.12)); } });
    const veins = [[[0.776, -0.014], [0.758, -0.02], [0.741, -0.03], [0.722, -0.033], [0.7, -0.03], [0.68, -0.032]], [[0.77, -0.058], [0.754, -0.05], [0.741, -0.03]], [[0.762, -0.04], [0.75, -0.043], [0.738, -0.052], [0.716, -0.056], [0.69, -0.05]], [[0.722, -0.033], [0.712, -0.045], [0.716, -0.056]], [[0.75, -0.005], [0.735, -0.012], [0.722, -0.01], [0.7, -0.012]]];
    layer(c, '+', 2.6, g => { for (const v of veins) curve(g, v, 1.5 * mm, B(0.3)); });
    layer(c, '-', 3.5, g => { for (const v of veins) curve(g, v, 1.8 * mm, G(0.16)); });
    // the creases over the finger joints
    layer(c, '-', 0.7, g => {
      for (let fi = 0; fi < 5; fi++) {
        const { F, ux, uz, nx, nz } = fingerFrame(fi);
        for (const [j, n, span] of [[2, 5, 3.2], [3, 3, 1.6], [1, fi < 4 ? 4 : 3, 3.2]]) {
          const p = F.p[j], rr = F.r[j] * (j === 1 ? 0.75 : 0.9);
          for (let k = 0; k < n; k++) {
            const t = ((k + 0.5) / n - 0.5) * span * mm * 2 + (r() - 0.5) * 0.4 * mm + (j === 1 ? -0.004 : 0), bow = (0.2 + 0.8 * r()) * 1.5 * t / span, w = rr * (0.3 + 0.65 * r());
            g.strokeStyle = B(0.13 + 0.17 * r()); g.lineWidth = (0.3 + 0.3 * r()) * mm; g.beginPath();
            g.moveTo(p[0] + ux * t - nx * w, p[2] + uz * t - nz * w); g.quadraticCurveTo(p[0] + ux * (t + bow), p[2] + uz * (t + bow), p[0] + ux * t + nx * w, p[2] + uz * t + nz * w); g.stroke();
          }
          // a ring of finer creases round the middle joint
          if (j === 2) for (let k = 0; k < 2; k++) { g.strokeStyle = B(0.1); g.lineWidth = 0.25 * mm; g.beginPath(); g.ellipse(p[0], p[2], (2.2 + k * 1.3) * mm, rr * (0.5 + k * 0.17), Math.atan2(uz, ux), 0, 6.3); g.stroke(); }
        }
      }
      // fine lines across the back of the hand and the wrist
      for (let i = 0; i < 70; i++) { const x = 0.69 + r() * 0.08, z = -0.07 + r() * 0.065, l = (2 + 5 * r()) * mm, a = 1.57 + (r() - 0.5) * 0.9; line(g, [[x, z], [x + Math.cos(a) * l, z + Math.sin(a) * l]], 0.22 * mm, B(0.05 + 0.07 * r())); }
      for (const x of [0.686, 0.692]) curve(g, [[x, -0.05], [x + 0.0015, -0.03], [x, -0.012], [x - 0.002, 0.004]], 0.4 * mm, B(0.14));
    });
    // nails: a plate a little lighter and pinker than the skin, the free edge lightest, a groove round it
    layer(c, '+', 0.8, g => { for (const n of nails) { g.fillStyle = RGB(0.06, 0.13, 0.14); nailPath(g, n); g.fill(); g.save(); nailPath(g, n); g.clip(); g.translate(n.x, n.z); g.rotate(n.a); g.fillStyle = RGB(0.22, 0, 0); g.fillRect(n.t1 - 1.3 * mm, -n.w * 2, 3 * mm, n.w * 4); g.fillStyle = RGB(0.1, 0, 0); g.beginPath(); g.ellipse(n.t0, 0, 1.8 * mm, n.w * 0.7, 0, 0, 6.3); g.fill(); g.restore(); } });
    layer(c, '-', 0.8, g => { for (const n of nails) { g.strokeStyle = RGB(0.2, 0.0, 0.26); g.lineWidth = 0.45 * mm; nailPath(g, n, 0.15 * mm); g.stroke(); g.save(); g.translate(n.x, n.z); g.rotate(n.a); g.strokeStyle = R(0.2); g.lineWidth = 0.3 * mm; g.beginPath(); g.moveTo(n.t1 - 1.3 * mm, -n.w * 0.9); g.quadraticCurveTo(n.t1 - 0.9 * mm, 0, n.t1 - 1.3 * mm, n.w * 0.9); g.stroke(); g.restore(); } });
    layer(c, '+', 1.5, g => { for (const n of nails) { g.save(); g.translate(n.x, n.z); g.rotate(n.a); g.strokeStyle = B(0.16); g.lineWidth = 0.9 * mm; g.beginPath(); g.moveTo(n.t0 - 0.9 * mm, -n.w * 0.8); g.quadraticCurveTo(n.t0 - 1.6 * mm, 0, n.t0 - 0.9 * mm, n.w * 0.8); g.stroke(); g.restore(); } });   // the fold of skin behind the nail
    // hair: on the back of the hand towards the little finger, on the fingers' first joints
    layer(c, '+', 0.4, g => {
      for (let i = 0; i < 150; i++) { const x = 0.69 + r() * 0.075, z = -0.085 + r() * 0.07, l = (3 + 4 * r()) * mm, a = Math.PI * 0.82 + (r() - 0.5) * 0.7; if (z > -0.03 && r() < 0.6) continue; g.strokeStyle = W(0.25 + 0.5 * r()); g.lineWidth = 0.2 * mm; g.beginPath(); g.moveTo(x, z); g.quadraticCurveTo(x - Math.cos(a) * -l * 0.5, z - l * 0.25, x + l * 0.9, z - l * 0.55); g.stroke(); }
      for (let fi = 0; fi < 4; fi++) { const { F, ux, uz, nx, nz } = fingerFrame(fi), a = F.p[1], b = F.p[2]; for (let i = 0; i < 16; i++) { const t = 0.3 + 0.45 * r(), s = (r() - 0.5) * F.r[1] * 1.1, x = a[0] + (b[0] - a[0]) * t + nx * s, z = a[2] + (b[2] - a[2]) * t + nz * s, l = (2 + 2.5 * r()) * mm; line(g, [[x, z], [x + ux * l * 0.8 - nx * l * 0.5, z + uz * l * 0.8 - nz * l * 0.5]], 0.18 * mm, W(0.25 + 0.4 * r())); } }
    }, true);
  }
  // ============================================================== the palm (x, z)
  {
    const c = CHARTS.handB, r = rng(17);
    layer(c, '-', 1, g => {
      curve(g, [[0.782, -0.004], [0.765, -0.022], [0.742, -0.032], [0.715, -0.03], [0.695, -0.022]], 0.8 * mm, B(0.3));       // round the ball of the thumb
      curve(g, [[0.782, -0.002], [0.768, -0.026], [0.757, -0.048], [0.745, -0.07]], 0.75 * mm, B(0.28));                     // across the middle
      curve(g, [[0.778, -0.079], [0.777, -0.055], [0.784, -0.034], [0.794, -0.02]], 0.75 * mm, B(0.28));                     // under the fingers
      curve(g, [[0.69, -0.058], [0.693, -0.04], [0.691, -0.02]], 0.6 * mm, B(0.24)); curve(g, [[0.697, -0.056], [0.7, -0.04], [0.698, -0.022]], 0.45 * mm, B(0.16));   // the wrist
      for (let fi = 0; fi < 5; fi++) {
        const { F, ux, uz, nx, nz } = fingerFrame(fi);
        for (const [j, off] of [[1, 0.011], [2, 0], [3, 0]]) for (const d of j === 3 ? [0] : [-0.9, 0.9]) {
          const p = F.p[j], t = off + d * mm, w = F.r[j] * 0.95;
          curve(g, [[p[0] + ux * t - nx * w, p[2] + uz * t - nz * w], [p[0] + ux * (t - 0.0006), p[2] + uz * (t - 0.0006)], [p[0] + ux * t + nx * w, p[2] + uz * t + nz * w]], 0.5 * mm, B(0.24));
        }
      }
      for (let i = 0; i < 120; i++) { const x = 0.7 + r() * 0.09, z = -0.075 + r() * 0.075, l = (2 + 6 * r()) * mm, a = r() * 3.14; line(g, [[x, z], [x + Math.cos(a) * l, z + Math.sin(a) * l]], 0.25 * mm, B(0.05 + 0.08 * r())); }
    });
    // the pads are a little redder, the hollow of the hand paler
    layer(c, '+', 0, g => { soft(g, 0.725, 0.002, 0.03, 0.017, G, 0.16); soft(g, 0.73, -0.066, 0.03, 0.013, G, 0.14); for (let fi = 0; fi < 4; fi++) { const a = FINGERS[fi].p[1], t = FINGERS[fi].p[4]; soft(g, a[0] - 0.008, a[2], 0.011, 0.009, G, 0.16); soft(g, t[0] - 0.004, t[2], 0.009, 0.007, G, 0.2); } soft(g, 0.75, -0.035, 0.02, 0.018, R, 0.07); });
  }

  // ============================================================== the top of the foot (x, z)
  {
    const c = CHARTS.foot, r = rng(21);
    const toe = T => { const [tx, z0, z1, r0, r1] = T; return { x: tx + (tx - 0.108) * 0.12, z1, r1, tx, z0, r0 }; };
    // tendons to the toes, veins over the instep
    layer(c, '+', 5, g => { for (const T of TOES) { const t = toe(T); curve(g, [[t.tx, t.z0 - 0.004], [0.108 + (t.tx - 0.108) * 0.55, 0.035], [0.108 + (t.tx - 0.108) * 0.2, -0.02]], 3.5 * mm, B(0.15)); } });
    const veins = [[[0.085, 0.07], [0.1, 0.05], [0.118, 0.04], [0.135, 0.02]], [[0.1, 0.05], [0.098, 0.02], [0.09, -0.01], [0.085, -0.04]], [[0.118, 0.04], [0.12, 0.01], [0.128, -0.015]], [[0.135, 0.02], [0.14, -0.01], [0.138, -0.04]]];
    layer(c, '+', 2.2, g => { for (const v of veins) curve(g, v, 2 * mm, B(0.2)); });
    layer(c, '-', 3, g => { for (const v of veins) curve(g, v, 2.4 * mm, G(0.13)); });
    layer(c, '-', 0.7, g => { for (const T of TOES) { const t = toe(T); for (let k = 0; k < 3; k++) { const z = t.z0 + (t.z1 - t.z0) * (0.35 + 0.12 * k) + (r() - 0.5) * mm; curve(g, [[t.x - t.r1 * 0.8, z], [t.x, z + 0.0008], [t.x + t.r1 * 0.8, z]], 0.4 * mm, B(0.18)); } } for (let i = 0; i < 5; i++) curve(g, [[0.075, -0.012 + i * 0.006], [0.108, -0.006 + i * 0.006], [0.14, -0.014 + i * 0.006]], 0.4 * mm, B(0.1)); });
    const nail = (g, t, grow = 0) => { const zt = t.z1 + t.r1, w = t.r1 * 0.72 + grow, a = zt - t.r1 * 2.15 - grow, b = zt - t.r1 * 0.35 + grow; g.beginPath(); g.moveTo(t.x - w, a + w * 0.5); g.lineTo(t.x - w, b - w * 0.5); g.quadraticCurveTo(t.x - w, b, t.x, b); g.quadraticCurveTo(t.x + w, b, t.x + w, b - w * 0.5); g.lineTo(t.x + w, a + w * 0.5); g.quadraticCurveTo(t.x + w, a, t.x, a); g.quadraticCurveTo(t.x - w, a, t.x - w, a + w * 0.5); g.closePath(); };
    layer(c, '+', 0.8, g => { for (const T of TOES) { const t = toe(T); g.fillStyle = RGB(0.12, 0.08, 0.14); nail(g, t); g.fill(); g.save(); nail(g, t); g.clip(); g.fillStyle = R(0.26); g.fillRect(t.x - 0.02, t.z1 + t.r1 * 0.65 - 1.2 * mm, 0.04, 0.01); g.restore(); } });
    layer(c, '-', 0.8, g => { for (const T of TOES) { g.strokeStyle = RGB(0.2, 0, 0.26); g.lineWidth = 0.5 * mm; nail(g, toe(T), 0.2 * mm); g.stroke(); } });
    layer(c, '+', 0.5, g => { for (let i = 0; i < 90; i++) { const x = 0.08 + r() * 0.06, z = -0.03 + r() * 0.1, l = (3 + 4 * r()) * mm, a = 1.57 + (r() - 0.5); line(g, [[x, z], [x + Math.cos(a) * l, z + Math.sin(a) * l]], 0.3 * mm, W(0.2 + 0.4 * r())); } for (const T of TOES.slice(0, 3)) { const t = toe(T); for (let i = 0; i < 8; i++) { const x = t.x + (r() - 0.5) * t.r1, z = t.z0 + (t.z1 - t.z0) * (0.1 + 0.3 * r()); line(g, [[x, z], [x + (r() - 0.5) * mm, z + 3 * mm]], 0.3 * mm, W(0.3 + 0.3 * r())); } } }, true);
  }

  // ============================================================== chest and belly (x, y)
  {
    const c = CHARTS.torsoF, r = rng(31);
    // the muscles' edges as soft shade, the bones as soft light
    layer(c, '-', 0, g => {
      sides(s => {
        for (let i = 0; i <= 10; i++) { const ax = 0.025 + 0.125 * i / 10; soft(g, s * ax, 1.258 + 1.2 * (ax - 0.08) ** 2, 0.022, 0.012, R, 0.015); }          // under the chest muscle
        for (const y of [1.077, 1.137, 1.197]) soft(g, s * 0.04, y, 0.04, 0.009, R, 0.03);                                                                      // between the belly's rows
        for (let i = 0; i <= 6; i++) { const y = 1.06 + 0.16 * i / 6; soft(g, s * (0.08 + 0.25 * (y - 1.08)), y, 0.01, 0.022, R, 0.06); }                      // their outer edge
        for (let i = 0; i < 3; i++) soft(g, s * (0.135 + i * 0.006), 1.235 - i * 0.03, 0.02, 0.008, R, 0.02);                                                  // ribs' muscles
        soft(g, s * 0.095, 1.432, 0.07, 0.008, R, 0.07);                                                                                                         // under the collar bone
        soft(g, s * 0.165, 1.36, 0.014, 0.05, R, 0.06);                                                                                                          // the fold to the arm
      });
      for (let i = 0; i <= 8; i++) soft(g, 0, 1.2 + 0.2 * i / 8, 0.012, 0.022, R, 0.025);        // the breast bone
      for (let i = 0; i <= 6; i++) soft(g, 0, 1.06 + 0.13 * i / 6, 0.008, 0.02, R, 0.025);       // the line down the belly
      soft(g, 0, 1.449, 0.014, 0.012, R, 0.1);
    });
    layer(c, '+', 0, g => sides(s => { soft(g, s * 0.085, 1.33, 0.05, 0.04, R, 0.035); soft(g, s * 0.04, 1.107, 0.022, 0.016, R, 0.03); soft(g, s * 0.04, 1.167, 0.022, 0.016, R, 0.03); }));
    // nipples, the navel
    layer(c, '+', 1.2, g => sides(s => { blob(g, s * 0.097, 1.268, 0.0125, 0.0115, G(0.3)); }));
    layer(c, '-', 1.2, g => { sides(s => { blob(g, s * 0.097, 1.268, 0.0125, 0.0115, R(0.17)); blob(g, s * 0.097, 1.268, 0.0042, 0.004, R(0.14)); for (let i = 0; i < 14; i++) { const a = r() * 6.283, d = 0.006 + r() * 0.005; blob(g, s * 0.097 + Math.cos(a) * d, 1.268 + Math.sin(a) * d, 0.0006, 0.0006, R(0.08)); } }); blob(g, 0, 1.047, 0.0045, 0.0055, R(0.32)); });
    layer(c, '+', 1.2, g => sides(s => blob(g, s * 0.097, 1.268, 0.004, 0.004, B(0.3))));
    // moles and small marks
    layer(c, '-', 1, g => { for (let i = 0; i < 16; i++) blob(g, (r() - 0.5) * 0.34, 0.95 + r() * 0.5, (0.5 + 0.9 * r()) * mm, (0.5 + 0.9 * r()) * mm, R(0.12 + 0.25 * r())); });
    // the hair's lie on the chest and down the belly (the single hairs come from the tile; this gives them a direction)
    layer(c, '+', 0.6, g => {
      for (let i = 0; i < 1500; i++) {
        const k = r(); let x, y, a;
        if (k < 0.6) { const aa = r() * 6.283, d = Math.sqrt(r()); x = (r() < 0.5 ? -1 : 1) * (0.062 + Math.cos(aa) * d * 0.07); y = 1.315 + Math.sin(aa) * d * 0.075; a = -1.57 - Math.sign(x) * (0.5 + 3 * Math.abs(Math.abs(x) - 0.03)) * (y > 1.3 ? 0.6 : -0.2); }
        else if (k < 0.8) { x = (r() - 0.5) * 0.05; y = 1.19 + r() * 0.2; a = -1.57 + x * 14; }
        else { x = (r() - 0.5) * (0.03 + 0.05 * r()); y = 1.0 + r() * 0.2; a = -1.57 + x * 22 * (y > 1.05 ? 1 : -1); }
        a += (r() - 0.5) * 0.7; const l = (5 + 7 * r()) * mm;
        g.strokeStyle = W(0.14 + 0.3 * r()); g.lineWidth = 0.7 * mm; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5, x + Math.cos(a + (r() - 0.5)) * l, y + Math.sin(a + (r() - 0.5)) * l); g.stroke();
      }
    }, true);
  }
  // ============================================================== the back (x, y)
  {
    const c = CHARTS.torsoB, r = rng(37);
    layer(c, '-', 0, g => {
      for (let i = 0; i <= 14; i++) soft(g, 0, 1.0 + 0.45 * i / 14, 0.012, 0.025, R, 0.03);        // the spine's groove
      sides(s => {
        for (let i = 0; i <= 6; i++) { const t = i / 6; soft(g, s * (0.052 + 0.03 * t * t), 1.3 + 0.13 * t, 0.012, 0.02, R, 0.07); }     // the shoulder blade's inner edge
        soft(g, s * 0.1, 1.292, 0.05, 0.012, R, 0.02);                                                                                     // ... its lower end
        soft(g, s * 0.036, 0.992, 0.009, 0.009, R, 0.1);                                                                                  // the dimples over the bottom
        soft(g, s * 0.15, 1.2, 0.012, 0.07, R, 0.04);
      });
    });
    layer(c, '+', 0, g => sides(s => { soft(g, s * 0.095, 1.37, 0.04, 0.05, R, 0.04); soft(g, s * 0.035, 1.1, 0.02, 0.08, R, 0.035); soft(g, 0, 1.44, 0.014, 0.014, R, 0.06); }));
    layer(c, '-', 1, g => { for (let i = 0; i < 26; i++) blob(g, (r() - 0.5) * 0.36, 0.95 + r() * 0.52, (0.5 + 1.0 * r()) * mm, (0.5 + 1.0 * r()) * mm, R(0.12 + 0.25 * r())); });
    layer(c, '+', 1.5, g => { for (let i = 0; i < 40; i++) blob(g, (r() - 0.5) * 0.36, 1.2 + r() * 0.28, (0.6 + 1.0 * r()) * mm, (0.6 + 1.0 * r()) * mm, G(0.1 + 0.15 * r())); });   // small red marks on the shoulders
  }

  // ---- the two canvases into one texture
  const a = mx.getImageData(0, 0, N, N).data, h = hx.getImageData(0, 0, N, N).data;
  const data = new Uint8Array(a.buffer.slice(0));
  for (let i = 0; i < N * N; i++) data[i * 4 + 3] = h[i * 4];
  if (debug) debug.canvases = [main, hairC];
  return atlasFromData(data, N);
}
/** the atlas texture from its pixels (painted above, or kept from an earlier visit: see cache.js) */
export function atlasFromData(data, N) {
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
