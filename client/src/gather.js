// Gathering: what of the land one can take from, found in the crosshair (rule: only what one looks at): a vein, a tuft
// of flowers, a fern, a tree's trunk, a boulder, rock face or big stone: the single thing, by its number (its record
// in content/core/flora: trees.bin, plants.bin, clutter.bin). The house decides everything (how long it takes, what
// one gets, whether one's skill is enough, when it is there again: 'gone' / 'back'); this finds the target, names what
// it gives (rules/gather.json and items.json) and says when the skill is too low for it.

import * as THREE from 'three';

const G = 8;   // the trees' grid, metres a cell
const SKILL = { trees: ['tree', 'woodcutting'], plants: ['herb', 'herbalism'], rocks: ['stone', 'mining'] };

/** skill: (id) => one's points in it; skillName: (id) => what it is called (the book) */
export function createGather({ contentBase, flora, herbs, clutter, veins, skill = () => 0, skillName = s => s }) {
  let rules = null, items = null;
  const get = f => fetch(`${contentBase}/core/rules/${f}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null);
  get('gather').then(j => { rules = j && (j.kinds || j.trees || j.plants || j.rocks) ? { kinds: j.kinds || {}, trees: j.trees || {}, plants: j.plants || {}, rocks: j.rocks || {} } : null; });
  get('items').then(j => { items = j; });
  let grid = null;
  const trees = () => {
    if (grid) return grid;
    grid = new Map();
    for (const t of flora.trees) { const k = Math.floor(t.x / G) + ',' + Math.floor(t.z / G); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
    return grid;
  };
  const f = new THREE.Vector3();
  /** the standing tree whose trunk the crosshair is on (its lowest 3 m, a cylinder), within reach: { t, along } */
  function treeAimed(cam, reach) {
    f.set(0, 0, -1).applyQuaternion(cam.quaternion);
    const fh = Math.hypot(f.x, f.z); if (fh < 1e-3) return null;
    const c = cam.position, ci = Math.floor(c.x / G), cj = Math.floor(c.z / G);
    let best = null, bs = 1, ba = 0;
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const t of trees().get(i + ',' + j) || []) {
      if (t.gone || t.keep > flora.density) continue;   // felled, or not drawn at this level of the graphics
      const vx = t.x - c.x, vz = t.z - c.z, r = Math.max(0.16, 0.2 * t.s);
      if (Math.hypot(vx, vz) > reach + r) continue;
      const along = (vx * f.x + vz * f.z) / fh; if (along <= 0.1) continue;
      const side = Math.abs(vx * f.z - vz * f.x) / fh;
      const y = c.y + f.y * (along / fh) - (t.y + 0.2);   // over the ground at the trunk (flora.js sets a tree 0.2 m into it)
      const off = Math.max(side / r, y < 0 ? 1 - y : y > 3 ? y - 2 : 0);
      if (off < bs) { bs = off; best = t; ba = along / fh - r; }
    }
    return best && { t: best, along: ba };
  }
  const itemName = id => (items && items[id] && items[id].name) || String(id || '').replace(/_/g, ' ');
  // what a thing of a group gives and asks: { id, kind, name, ask, need (the skill is too low: "<n> <skill>", else null) }
  function thing(group, kind, id, ask) {
    const r = rules[group][kind]; if (!r) return null;
    const sk = (rules.kinds[SKILL[group][0]] || {}).skill || SKILL[group][1], min = Number(r.min) || 0;
    return { id, kind, name: itemName(r.item) || kind, ask, need: skill(sk) < min ? `${min} ${skillName(sk)}` : null };
  }
  // rocks one took from lately (they do not go; the house may say for how long they give nothing): number -> until
  const bare = new Map();
  return {
    /** what a kind is called (rules/gather.json) */
    nameOf(kind) { return (rules && rules.kinds[kind] && rules.kinds[kind].name) || kind; },
    /** is there anything to gather in this game (the rules are there)? */
    get on() { return !!rules; },
    /**
     * What the crosshair is on that one can gather from: { id (for the hint: changes with the target), kind, name
     * (what it gives), ask (what net.gather sends), need (what skill it wants that one has not) }, or null. A vein
     * comes before a tuft, a tuft before a fern, those before the tree or rock behind them (the nearer of the two).
     */
    aimed(cam) {
      if (!rules) return null;
      const v = veins && veins.aimed(cam, 3.5);
      if (v) {
        const r = rules.kinds[v.kind]; if (v.spent || !r) return null;
        const min = Number(r.min) || 0, sk = r.skill || 'mining';
        return { id: 'vein:' + v.id, kind: v.kind, name: r.name || v.name, ask: { on: v.id }, need: skill(sk) < min ? `${min} ${skillName(sk)}` : null };
      }
      const h = herbs.filed ? herbs.aimed(cam, 3) : null;
      if (h && h.n !== undefined) { const g = thing('plants', h.id, 'plant:' + h.n, { plant: h.n }); if (g) return g; }
      const fern = rules.plants.fern && clutter ? clutter.aimed(cam, 3, { fern: true }) : null;
      if (fern) return thing('plants', 'fern', 'fern:' + fern.o.id, { clutter: fern.o.id });
      const t = treeAimed(cam, 3);
      const tg = t && thing('trees', t.t.v.kind, 'tree:' + t.t.id, { tree: t.t.id });
      const want = {}; for (const k of ['boulder', 'cliff', 'stone']) if (rules.rocks[k]) want[k] = true;
      let rk = clutter ? clutter.aimed(cam, 3, want, solidMin) : null;
      if (rk && bare.has(rk.o.id)) { if (bare.get(rk.o.id) > performance.now()) rk = null; else bare.delete(rk.o.id); }
      const rg = rk && thing('rocks', rk.o.kind, 'rock:' + rk.o.id, { clutter: rk.o.id });
      return tg && rg ? (t.along <= rk.along ? tg : rg) : tg || rg || null;
    },
    /** the smallest stone one can take from (flora.json solid.clutter.stone.min) */
    set stoneMin(v) { if (v > 0) solidMin = v; },
    /** the house: this is spent for so many seconds ({on: a vein, or clutter: a rock's number; for}) */
    spent(m) {
      const secs = Number(m && m.for) || 0;
      if (!m || !(secs > 0)) return;
      if (typeof m.on === 'string') { if (veins) veins.spend(m.on, secs); }
      else if (Number.isInteger(m.clutter)) bare.set(m.clutter, performance.now() + secs * 1000);
    },
  };
}
let solidMin = 0.8;
