// Quality: five levels, 0 (lowest) .. 4. The player chooses one in the menu (menu.js); it is kept in the browser.
// Nothing changes the level while the game runs. At the very first start the game proposes one from a short measurement.

// edge: the rim around the picture in which trees already have the level they will have when seen (in half
// pictures); around: the ring of real trees all around the player, also behind (metres).
export const LEVELS = [
  { name: 'low', edge: 0.15, around: 22,     scale: 0.7,  shadows: 0,    view: 260,  near: 35,  grass: 9, soft: 1.6,  clutter: 0.5,  trees: 320, density: 0.35, detail: false, fog: 0.0030, grade: false },
  { name: 'medium', edge: 0.25, around: 22,  scale: 0.8,  shadows: 0,    view: 420,  near: 42,  grass: 14, soft: 1.45, clutter: 0.65,  trees: 480, density: 0.6,  detail: false, fog: 0.0019 },
  { name: 'good', edge: 0.4, around: 26,    scale: 0.85, shadows: 1024, shadowEvery: 2, view: 620,  near: 55,  grass: 22, soft: 1.3, clutter: 0.8, trees: 650, density: 0.8,  detail: true,  fog: 0.0013 },
  { name: 'high', edge: 0.6, around: 32,    scale: 1.0,  shadows: 2048, view: 900,  near: 100, grass: 30, soft: 1.15, clutter: 1.0, rays: 1, trees: 900, density: 1.0,  detail: true,  fog: 0.0009 },
  { name: 'highest', edge: 0.7, around: 38, scale: 1.0,  shadows: 4096, view: 1250, near: 140, grass: 42, clutter: 1.3, rays: 1, trees: 1200, density: 1.0,  detail: true,  fog: 0.0007, dprMax: 1.5 },
];

const KEY = 'lwq.quality';
// the proposal: frames are judged from SETTLE ms after the world stood, for MEASURE ms
const SETTLE = 4000, MEASURE = 6000;

function stored() {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; }
}
function store(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* no storage: holds for this page */ } }

// The level is the player's: chosen in the menu (set), kept in the browser. Nothing changes it at run time.
// Once, at the first start, the game measures itself for a few seconds and proposes a level (onPropose); it does
// not switch to it. start: the level before any choice. forced: a level from the address (?q=), shown, not kept.
// most: the highest level that is proposed (touch devices: 1); the player may still choose any.
const clamp = l => Math.max(0, Math.min(LEVELS.length - 1, Math.round(Number(l))));
/** the level the game starts with (what is made once at load, like the trees' far pictures, is made for it) */
export function firstLevel({ start = 2, forced = null } = {}) {
  const mem = stored();
  return clamp(forced !== null ? forced : Number.isFinite(mem.level) ? mem.level : start);
}
export function createQuality(apply, { start = 2, forced = null, most = LEVELS.length - 1, onPropose = null } = {}) {
  const mem = stored();
  let level = firstLevel({ start, forced });
  let frames = 0, since = performance.now(), fps = 60;
  // the measurement for the proposal: only when the player never chose and was never asked
  let probe = forced === null && !Number.isFinite(mem.level) && !mem.asked ? { from: 0, frames: 0 } : null;
  let proposed = Number.isFinite(mem.proposed) ? mem.proposed : null;
  apply(LEVELS[level], level);
  return {
    get fps() { return fps; },
    get level() { return level; },
    get name() { return LEVELS[level].name; },
    /** the level the game proposed for this device, or null */
    get proposed() { return proposed; },
    /** the player's choice: applied now and kept */
    set(l) {
      l = clamp(l); probe = null;
      store({ ...stored(), level: l, asked: true });
      if (l === level) return;
      level = l; apply(LEVELS[level], level);
    },
    // busy: the world is still loading in around the player (a jump, a portal): such frames say nothing
    frame(now, busy = false) {
      frames++;
      const span = now - since;
      if (span >= 500) { fps = frames * 1000 / span; frames = 0; since = now; }
      if (!probe) return;
      if (busy || !probe.from) { probe.from = now + SETTLE; probe.frames = 0; probe.t0 = 0; return; }
      if (now < probe.from) return;
      if (!probe.t0) { probe.t0 = now; probe.frames = 0; return; }
      probe.frames++;
      if (now - probe.t0 < MEASURE) return;
      const f = probe.frames * 1000 / (now - probe.t0);
      probe = null;
      // under 20: two down; under 30: one down; at the screen's rate: one up (more cannot be known, the rate is capped)
      const to = Math.max(0, Math.min(most, level + (f < 20 ? -2 : f < 30 ? -1 : f >= 55 ? 1 : 0)));
      proposed = to;
      store({ ...stored(), asked: true, proposed: to });
      if (onPropose) onPropose(to, f, level);
    },
  };
}
