// The world's map (key K, or the small button). The land is drawn from its own data when the map is first opened:
// its heights (shaded as by a low sun from the north-west, a faint line every 25 m), what covers it (the ground's own
// layers: grass, forest floor, earth, moss, rock, road, sand, each in its average colour) and the sea. Over it,
// everything there is in the world, each kind of mark shown or hidden in the list beside it: the places and the
// named stretches, the villagers (a mark beside those with a task to give), the benches to craft at, where the
// creatures live and how many, the bosses, the veins of ore and stone, the trees by their wood, the herbs by their
// kind, oneself (an arrow: the way one looks) and the players near. Wheel or two fingers: nearer and farther; drag:
// move it; the button "Me" (or Space) brings one back to the middle. All of it is the game's own data
// (content/core: world, rules, places, flora); nothing is drawn by hand.

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const readable = id => String(id).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const sRGB = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

// the colours of the marks
const TREE = { oak: '#4f8a34', pine: '#2c6a46', swamp: '#6f7a3a', dead: '#9a8a74', palm: '#a8c85a', fey: '#c290f0' };
const HERB = ['#f4f0e0', '#f0e08a', '#e8d0e8', '#9ab08a', '#e2463a', '#f2c43a', '#c86ad0', '#d8a0c8', '#6a3a8a', '#e85a3a', '#8ac0e8', '#f09a2a', '#7aa0f0'];
const VEIN = { stone: '#c8c4bc', copper: '#e08a4a', iron: '#b86a5a', tin: '#a8c0d0' };
const LAYERS = [
  ['places', 'Places and lands'], ['people', 'Villagers'], ['benches', 'Workbenches'], ['creatures', 'Creatures'], ['bosses', 'Bosses'],
  ['veins', 'Ore and stone'], ['trees', 'Trees'], ['herbs', 'Herbs'], ['players', 'Players'],
];

/**
 * ground: loadGround()'s land; places: loadPlaces()'s (npcs, benches); me(): {x, z, dx, dz} (where one stands, the
 * way one looks) or null; others(): [{x, z, name}] (the players near); blocked(): true while something else is open.
 */
export function createMap({ contentBase, ground, places, touch = false, blocked = null, onOpen, onClose, me = () => null, others = () => [] }) {
  const button = el('button', '', touch ? '🗺' : '🗺 Map (K)'); button.id = 'mapbtn';
  const panel = el('div'); panel.id = 'worldmap';
  const cv = el('canvas'), side = el('div', 'side'), tip = el('div', 'tip');
  const head = el('div', 'head', 'The World'), keys = el('div', 'keys'), meBtn = el('button', 'me', touch ? 'Me' : 'Me (Space)'), shut = el('button', 'shut', touch ? 'Close' : 'Close (K)');
  side.append(head, keys, meBtn, shut);
  panel.append(cv, side, tip);
  document.body.append(button, panel);
  const ctx = cv.getContext('2d');

  const show = Object.fromEntries(LAYERS.map(([k]) => [k, k !== 'herbs']));   // (the herbs are many: shown when asked)
  let open = false, dirty = true, data = null, loading = null, land = null, treeImg = null, herbImg = null;
  const { nx, nz, step } = ground.meta, [X0, Z0, X1, Z1] = ground.meta.extent, sea = ground.meta.sea;
  let cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2, s = 0.5;   // the middle of the view (world metres) and how near (pixels a metre)
  const W = () => cv.width, Hh = () => cv.height;
  const toScreen = (x, z) => [(x - cx) * s + W() / 2, (z - cz) * s + Hh() / 2];
  const toWorld = (px, py) => [(px - W() / 2) / s + cx, (py - Hh() / 2) / s + cz];
  const fit = () => Math.min(W() / (X1 - X0), Hh() / (Z1 - Z0)) * 0.95;

  // ---- the land, once: a pixel each sample of the ground (2 m)
  function paintLand() {
    const c = el('canvas'); c.width = nx; c.height = nz;
    const g = c.getContext('2d'), img = g.createImageData(nx, nz), px = img.data;
    const H = ground.heightTex.image.data, w0 = ground.weights.image.data, w1 = ground.weights2.image.data;
    const M = ground.means.slice(0, 7);   // grass forest dirt moss | rock road sand (linear)
    const L = [-0.55, 0.62, -0.55], ll = Math.hypot(...L); for (let k = 0; k < 3; k++) L[k] /= ll;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const n = j * nx + i, h = H[n], o = n * 4;
      if (h < sea) {   // the sea: deeper, darker
        const t = Math.min(1, (sea - h) / 9);
        px[o] = 64 - 44 * t; px[o + 1] = 112 - 60 * t; px[o + 2] = 132 - 46 * t; px[o + 3] = 255; continue;
      }
      const ws = [w0[o], w0[o + 1], w0[o + 2], w0[o + 3], w1[o], w1[o + 1] * 1.6, w1[o + 2]];   // (the roads a little stronger: they are what one follows)
      let sum = 0; for (const v of ws) sum += v;
      const col = [0, 0, 0];
      if (sum > 0) for (let k = 0; k < 7; k++) for (let q = 0; q < 3; q++) col[q] += M[k][q] * ws[k] / sum;
      // the light on the slope
      const hl = H[j * nx + Math.max(0, i - 1)], hr = H[j * nx + Math.min(nx - 1, i + 1)], hu = H[Math.max(0, j - 1) * nx + i], hd = H[Math.min(nz - 1, j + 1) * nx + i];
      const gx = (hr - hl) / (2 * step), gz = (hd - hu) / (2 * step), nl = Math.hypot(gx, 1, gz);
      const lit = Math.max(0, (-gx * L[0] + L[1] - gz * L[2]) / nl), shade = 0.45 + 0.85 * lit;
      // a line every 25 m of height, faint (the coast is the sea's own edge)
      const band = Math.floor(h / 25), line = band !== Math.floor(hr / 25) || band !== Math.floor(hd / 25) ? 0.82 : 1;
      for (let q = 0; q < 3; q++) px[o + q] = Math.min(255, sRGB(Math.min(1, col[q] * 1.35 * shade)) * line);
      px[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  // the trees and the herbs far off: a pixel each where they stand, in their colour (near, each is drawn as a dot)
  function paintDots(list, colour) {
    const c = el('canvas'); c.width = nx; c.height = nz;
    const g = c.getContext('2d'), img = g.createImageData(nx, nz), px = img.data;
    const rgb = colour.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
    for (let r = 0; r < list.n; r++) {
      const i = Math.round((list.x[r] - X0) / step), j = Math.round((list.z[r] - Z0) / step);
      if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
      const o = (j * nx + i) * 4, k = rgb[list.k[r]] || [255, 255, 255];
      px[o] = k[0]; px[o + 1] = k[1]; px[o + 2] = k[2]; px[o + 3] = 230;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ---- the world's data, once, when the map is first opened
  const J = f => fetch(`${contentBase}/core/${f}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const B = f => fetch(`${contentBase}/core/${f}`).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  function load() {
    if (loading) return loading;
    loading = (async () => {
      const [zones, wild, foes, veins, quests, gather, items, flora, index] = await Promise.all([
        J('world/zones.json'), J('rules/creatures.json'), J('rules/foes.json'), J('world/veins.json'), J('rules/quests.json'),
        J('rules/gather.json'), J('rules/items.json'), J('flora/flora.json'), J('places/index.json')]);
      const d = { zones: [], revives: [], areas: [], bosses: [], veins: [], people: [], benches: [], trees: null, herbs: null, treeKinds: [], herbKinds: [] };
      const nameOf = id => (items && items[id] && items[id].name) || readable(id);
      // the named stretches: a small one is a place (a mark and its name), a large one a land (its name, wide)
      for (const z of (zones && zones.zones) || []) {
        if (!Array.isArray(z.rect)) continue;
        const [a, b, c, e] = z.rect, w = Math.abs(c - a), h = Math.abs(e - b);
        d.zones.push({ name: z.name || readable(z.id), x: (a + c) / 2, z: (b + e) / 2, w, h, place: w * h < 300 * 300 });
      }
      for (const r of (zones && zones.revives) || []) if (Array.isArray(r.at)) d.revives.push({ x: r.at[0], z: r.at[1] });
      // where the creatures live; the bosses among them, and those of the places (a raider camp's captain, the ship's)
      const kinds = (wild && wild.kinds) || {};
      for (const a of (wild && wild.areas) || []) {
        const k = kinds[a.kind] || {}, entry = { name: k.name || readable(a.kind), x: a.at[0], z: a.at[1], r: a.r || 20, n: a.n || 1, level: k.level };
        if (k.boss) d.bosses.push(entry); else d.areas.push(entry);
      }
      const foeKinds = (foes && foes.kinds) || {};
      const files = await Promise.all(((index && index.places) || []).map(id => J(`places/${id}.json`)));
      for (const p of files) {
        if (!p) continue;
        // (a place's foes stand from its origin; a ship's crew from the ship's middle: plan_ship.js)
        const o = p.origin || [0, 0], ship = p.ship && Array.isArray(p.ship.at) ? p.ship : null;
        const all = (p.foes || []).map(f => [f, o]).concat(((ship && ship.crew) || []).map(f => [f, ship.at]));
        // (the others of a place's foes: one mark a kind, where they stand on average, how many, how far they spread)
        const group = new Map();
        for (const [f, from] of all) {
          const k = foeKinds[f.kind]; if (!k || !Array.isArray(f.at)) continue;
          const x = from[0] + f.at[0], z = from[1] + f.at[1];
          if (k.boss) { d.bosses.push({ name: k.name || readable(f.kind), x, z, level: k.level }); continue; }
          const gr = group.get(f.kind) || { name: k.name || readable(f.kind), level: k.level, at: [] }; gr.at.push([x, z]); group.set(f.kind, gr);
        }
        for (const gr of group.values()) {
          const x = gr.at.reduce((v, q) => v + q[0], 0) / gr.at.length, z = gr.at.reduce((v, q) => v + q[1], 0) / gr.at.length;
          const r = Math.max(4, ...gr.at.map(q => Math.hypot(q[0] - x, q[1] - z)));
          d.areas.push({ name: gr.name, x, z, r, n: gr.at.length, level: gr.level });
        }
      }
      for (const v of Array.isArray(veins) ? veins : []) if (Array.isArray(v.at)) d.veins.push({ kind: v.kind, name: v.kind === 'stone' ? 'Stone' : readable(v.kind) + ' ore', x: v.at[0], z: v.at[1] });
      // the villagers (those who give a task marked) and the benches, as the places stand
      const givers = new Set(Object.values((quests && quests.quests) || {}).map(q => q.giver));
      for (const n of (places && places.npcs) || []) if (n.name && n.role !== 'guard') d.people.push({ name: n.name, x: n.x, z: n.z, quest: givers.has(n.id) });
      for (const n of (places && places.npcs) || []) if (n.role === 'guard' && n.name) d.people.push({ name: n.name, x: n.x, z: n.z, quest: givers.has(n.id) });
      for (const b of (places && places.benches) || []) d.benches.push({ name: readable(b.kind), x: b.x, z: b.z });
      // the trees (6 bytes each) and the herbs (7): where they stand and their kind
      const [tb, pb] = await Promise.all([flora && flora.trees ? B(`flora/${flora.trees.file}`) : null, flora && flora.plants ? B(`flora/${flora.plants.file}`) : null]);
      const read = (buf, size, kindAt) => {
        if (!buf) return null;
        const v = new DataView(buf), n = Math.floor(buf.byteLength / size), x = new Float32Array(n), z = new Float32Array(n), k = new Uint8Array(n);
        for (let i = 0; i < n; i++) { x[i] = v.getInt16(i * size, true) / 10; z[i] = v.getInt16(i * size + 2, true) / 10; k[i] = v.getUint8(i * size + kindAt); }
        return { n, x, z, k };
      };
      d.trees = read(tb, 6, 5); d.herbs = read(pb, 7, 5);
      const tg = (gather && gather.trees) || {}, pg = (gather && gather.plants) || {};
      d.treeKinds = ((flora && flora.trees && flora.trees.kinds) || []).map(k => ({ id: k, name: readable(k) + (tg[k] ? ` (${nameOf(tg[k].item)})` : ''), colour: TREE[k] || '#6a9a4a' }));
      d.herbKinds = ((flora && flora.plants && flora.plants.kinds) || []).map((k, i) => ({ id: k, name: pg[k] ? nameOf(pg[k].item) : readable(k), colour: HERB[i % HERB.length] }));
      if (d.trees) treeImg = paintDots(d.trees, d.treeKinds.map(t => t.colour));
      if (d.herbs) herbImg = paintDots(d.herbs, d.herbKinds.map(t => t.colour));
      data = d; legend(); dirty = true;
    })().catch(e => console.warn('map: data', e));
    return loading;
  }

  // ---- the list beside the map: each kind of mark on or off; the trees' and herbs' colours
  function legend() {
    keys.textContent = '';
    for (const [k, name] of LAYERS) {
      const row = el('label', 'row'), box = el('input'); box.type = 'checkbox'; box.checked = show[k];
      box.onchange = () => { show[k] = box.checked; dirty = true; };
      row.append(box, el('span', 'sw ' + k), document.createTextNode(' ' + name)); keys.append(row);
      const sub = k === 'trees' ? data && data.treeKinds : k === 'herbs' ? data && data.herbKinds : null;
      if (sub && sub.length) {
        const list = el('div', 'kinds');
        for (const t of sub) { const r = el('div', 'kind'), sw = el('i'); sw.style.background = t.colour; r.append(sw, document.createTextNode(t.name)); list.append(r); }
        keys.append(list);
      }
    }
  }
  legend();

  // ---- drawing
  function resize() {
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; dirty = true; }
    return dpr;
  }
  let dpr = 1, marks = [];   // marks: what the pointer can point at ([x, y (screen), text])
  function draw() {
    dpr = resize();
    const w = W(), h = Hh(); marks = [];
    // (the view stays on the world: no empty edge where there is more of it to show; all of it fits: in the middle)
    const keep = (c, a, b, half) => (b - a <= 2 * half ? (a + b) / 2 : Math.min(b - half, Math.max(a + half, c)));
    cx = keep(cx, X0, X1, w / 2 / s); cz = keep(cz, Z0, Z1, h / 2 / s);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0d1418'; ctx.fillRect(0, 0, w, h);
    if (!land) land = paintLand();
    const img = (c, alpha = 1, smooth = true) => {   // (the land smooth however near; the dots of trees and herbs sharp)
      ctx.save(); ctx.globalAlpha = alpha; ctx.imageSmoothingEnabled = smooth || s * step < 2;
      ctx.setTransform(s * step, 0, 0, s * step, (X0 - cx) * s + w / 2, (Z0 - cz) * s + h / 2); ctx.drawImage(c, 0, 0); ctx.restore();
    };
    img(land);
    const d = data, U = dpr, inView = (x, z, m = 0) => { const [a, b] = toScreen(x, z); return a > -m && b > -m && a < w + m && b < h + m; };
    const near = s > 1.2;   // near enough to draw each tree and herb as a dot
    const dots = (list, colours, size, every = 1) => {
      const [wx0, wz0] = toWorld(0, 0), [wx1, wz1] = toWorld(w, h);
      for (let r = 0; r < list.n; r += every) {
        const x = list.x[r], z = list.z[r]; if (x < wx0 || x > wx1 || z < wz0 || z > wz1) continue;
        const [a, b] = toScreen(x, z); ctx.fillStyle = colours[list.k[r]] || '#fff'; ctx.fillRect(a - size / 2, b - size / 2, size, size);
      }
    };
    if (d && show.trees && d.trees) { if (near) dots(d.trees, d.treeKinds.map(t => t.colour), Math.max(2, 0.9 * s)); else if (treeImg) img(treeImg, 0.85, false); }
    if (d && show.herbs && d.herbs) { if (near) dots(d.herbs, d.herbKinds.map(t => t.colour), Math.max(1.5, 0.35 * s)); else if (herbImg) img(herbImg, 0.9, false); }
    const font = (px, bold = false, italic = false) => `${italic ? 'italic ' : ''}${bold ? '600 ' : ''}${Math.round(px * U)}px Georgia, 'Times New Roman', serif`;
    const label = (text, x, y, px, colour = '#f2ead8', bold = false, italic = false, align = 'center') => {
      ctx.font = font(px, bold, italic); ctx.textAlign = align; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3 * U; ctx.strokeStyle = 'rgba(8,10,12,.85)'; ctx.strokeText(text, x, y); ctx.fillStyle = colour; ctx.fillText(text, x, y);
    };
    if (d && show.creatures) for (const a of d.areas) {
      if (!inView(a.x, a.z, a.r * s + 60)) continue;
      const [x, y] = toScreen(a.x, a.z), r = Math.max(4 * U, a.r * s);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = 'rgba(214,88,60,.16)'; ctx.fill(); ctx.lineWidth = 1.5 * U; ctx.strokeStyle = 'rgba(232,110,80,.75)'; ctx.stroke();
      const t = `${a.name} ×${a.n}`;
      if (s > 0.35) label(t, x, y, 11, '#ffb8a0');
      marks.push([x, y, `${t}${a.level ? ' · level ' + a.level : ''}`, r]);
    }
    if (d && show.veins) for (const v of d.veins) {
      if (!inView(v.x, v.z, 20)) continue;
      const [x, y] = toScreen(v.x, v.z), r = 5 * U;
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.fillStyle = VEIN[v.kind] || '#ddd'; ctx.fill(); ctx.lineWidth = 1.2 * U; ctx.strokeStyle = '#1a1a1a'; ctx.stroke();
      if (s > 1.5) label(v.name, x + 8 * U, y, 10, '#e8e0d0', false, false, 'left');
      marks.push([x, y, v.name, r + 3 * U]);
    }
    if (d && show.benches) for (const b of d.benches) {
      if (!inView(b.x, b.z, 20)) continue;
      const [x, y] = toScreen(b.x, b.z);
      ctx.fillStyle = '#d8b46a'; ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 1.2 * U; ctx.fillRect(x - 4 * U, y - 4 * U, 8 * U, 8 * U); ctx.strokeRect(x - 4 * U, y - 4 * U, 8 * U, 8 * U);
      if (s > 2.5) label(b.name, x + 8 * U, y, 10, '#f0d8a0', false, false, 'left');
      marks.push([x, y, 'Workbench: ' + b.name, 7 * U]);
    }
    if (d && show.people) for (const p of d.people) {
      if (!inView(p.x, p.z, 20)) continue;
      const [x, y] = toScreen(p.x, p.z);
      ctx.beginPath(); ctx.arc(x, y, 3.2 * U, 0, Math.PI * 2); ctx.fillStyle = '#8ad0f0'; ctx.fill(); ctx.lineWidth = 1 * U; ctx.strokeStyle = '#102028'; ctx.stroke();
      if (p.quest) label('!', x, y - 9 * U, 13, '#f0c66a', true);
      if (s > 3) label(p.name, x + 7 * U, y, 10, '#cfe8f4', false, false, 'left');
      marks.push([x, y, p.name + (p.quest ? ' · has a task' : ''), 6 * U]);
    }
    if (d && show.places) for (const z of d.zones) {
      if (!inView(z.x, z.z, 200)) continue;
      const [x, y] = toScreen(z.x, z.z), name = z.name;
      if (z.place) {
        ctx.beginPath(); ctx.arc(x, y, 4.5 * U, 0, Math.PI * 2); ctx.fillStyle = '#f0c66a'; ctx.fill(); ctx.lineWidth = 1.5 * U; ctx.strokeStyle = '#2a1c08'; ctx.stroke();
        label(name, x, y - 13 * U, 13, '#f6e6c0', true);
        marks.push([x, y, name, 8 * U]);
      } else if (Math.min(z.w, z.h) * s > 90 * U) label(name.toUpperCase(), x, y, 15, 'rgba(246,236,214,.72)', false, true);
    }
    if (d && show.bosses) for (const b of d.bosses) {
      if (!inView(b.x, b.z, 40)) continue;
      const [x, y] = toScreen(b.x, b.z);
      label('☠', x, y, 17, '#ff6a5a', true);
      if (s > 0.25) label(b.name, x, y + 15 * U, 11, '#ffc0b0', true);
      marks.push([x, y, `Boss: ${b.name}${b.level ? ' · level ' + b.level : ''}`, 10 * U]);
    }
    if (d && show.places) for (const r of d.revives) {   // where the fallen wake again
      if (!inView(r.x, r.z, 20)) continue;
      const [x, y] = toScreen(r.x, r.z);
      label('✚', x, y, 14, '#9fe08a', true);
      marks.push([x, y, 'Where the fallen wake again', 8 * U]);
    }
    if (show.players) for (const o of others() || []) {
      if (!inView(o.x, o.z, 20)) continue;
      const [x, y] = toScreen(o.x, o.z);
      ctx.beginPath(); ctx.arc(x, y, 4 * U, 0, Math.PI * 2); ctx.fillStyle = '#7ab0ff'; ctx.fill(); ctx.lineWidth = 1.5 * U; ctx.strokeStyle = '#fff'; ctx.stroke();
      if (o.name) label(o.name, x, y - 11 * U, 11, '#cfe0ff', true);
      marks.push([x, y, o.name || 'a player', 7 * U]);
    }
    const m = me();
    if (m) {   // oneself: an arrow the way one looks
      const [x, y] = toScreen(m.x, m.z), a = Math.atan2(m.dz, m.dx), r = 9 * U;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * 0.7, r * 0.65); ctx.lineTo(-r * 0.35, 0); ctx.lineTo(-r * 0.7, -r * 0.65); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 2 * U; ctx.strokeStyle = '#c0392b'; ctx.stroke(); ctx.restore();
      marks.push([x, y, 'You', r]);
    }
    // the scale: a bar of a round length
    const want = 120 * U / s, pow = Math.pow(10, Math.floor(Math.log10(want))), len = [5, 2, 1].map(k => k * pow).find(v => v <= want) || pow;
    const bx = 18 * U, by = h - 22 * U;
    ctx.fillStyle = 'rgba(8,10,12,.7)'; ctx.fillRect(bx - 6 * U, by - 16 * U, len * s + 12 * U, 26 * U);
    ctx.fillStyle = '#f2ead8'; ctx.fillRect(bx, by, len * s, 3 * U);
    label(len >= 1000 ? `${len / 1000} km` : `${len} m`, bx + len * s / 2, by - 7 * U, 11);
    if (!data) label('Reading the world…', w / 2, h / 2, 16);
  }

  // ---- the pointer: drag to move, wheel or two fingers to come nearer, hover to read
  const ptrs = new Map(); let pinch = 0;
  const zoomAt = (k, px, py) => {
    const [wx, wz] = toWorld(px, py);
    s = Math.min(8, Math.max(fit() * 0.9, s * k));
    const [ax, az] = toWorld(px, py); cx += wx - ax; cz += wz - az; dirty = true;
  };
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX * dpr, e.offsetY * dpr); }, { passive: false });
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.offsetX * dpr, e.offsetY * dpr]); pinch = 0; });
  cv.addEventListener('pointerup', e => { ptrs.delete(e.pointerId); pinch = 0; });
  cv.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); pinch = 0; });
  cv.addEventListener('pointermove', e => {
    const p = [e.offsetX * dpr, e.offsetY * dpr], was = ptrs.get(e.pointerId);
    if (was) {
      if (ptrs.size === 1) { cx -= (p[0] - was[0]) / s; cz -= (p[1] - was[1]) / s; dirty = true; }
      ptrs.set(e.pointerId, p);
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) zoomAt(dist / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        pinch = dist;
      }
      tip.style.display = 'none';
      return;
    }
    // what is under the pointer
    let best = null, bd = Infinity;
    for (const [x, y, text, r] of marks) { const dd = Math.hypot(x - p[0], y - p[1]); if (dd <= Math.max(r, 6 * dpr) && dd < bd) { bd = dd; best = text; } }
    if (best) { tip.textContent = best; tip.style.display = 'block'; tip.style.left = `${e.clientX + 14}px`; tip.style.top = `${e.clientY + 10}px`; } else tip.style.display = 'none';
  });
  cv.addEventListener('pointerleave', () => { tip.style.display = 'none'; });

  const centre = () => { const m = me(); if (m) { cx = m.x; cz = m.z; } dirty = true; };
  meBtn.onclick = centre;
  shut.onclick = () => set(false);
  button.onclick = () => { if (!blocked || !blocked()) set(!open); };

  let timer = 0, last = 0;
  function frame(t) {
    if (!open) return;
    if (dirty || t - last > 250) { draw(); dirty = false; last = t; }   // (oneself and the players near move: a few times a second)
    timer = requestAnimationFrame(frame);
  }
  function set(on) {
    if (on === open) return;
    open = on; panel.classList.toggle('on', on); tip.style.display = 'none';
    if (on) {
      load();
      resize(); if (!land) { s = 1; } centre();
      timer = requestAnimationFrame(frame);
      if (onOpen) onOpen();
    } else { cancelAnimationFrame(timer); if (onClose) onClose(); }
  }
  window.addEventListener('resize', () => { if (open) dirty = true; });
  // keys while it is open: K or Escape close it, Space brings one back, + and - nearer and farther
  window.addEventListener('keydown', e => {
    if (!open) return;
    if (e.code === 'Space') { centre(); e.preventDefault(); e.stopPropagation(); }
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') { zoomAt(1.4, W() / 2, Hh() / 2); e.stopPropagation(); }
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') { zoomAt(1 / 1.4, W() / 2, Hh() / 2); e.stopPropagation(); }
  }, true);

  return {
    get open() { return open; },
    toggle() { set(!open); },
    close() { set(false); },
  };
}
