// Quality: four tiers and single settings. The game proposes a tier once; after that only the player changes it.
// Nothing here adapts at run time: a change is stored and the page starts again with it.

export const TIER_NAMES = ['low', 'medium', 'high', 'ultra'];

// lodPx: a model's LOD is used from where its error is under this many pixels. impostorAt: metres from which trees
// are impostors. shadows: cascades (0 = none). aa: 'none', 'fxaa', 'msaa4'. dpr: the most device pixels per CSS pixel.
export const TIERS = {
  low:    { renderScale: 0.6, dpr: 1, aa: 'fxaa',  shadows: 0, shadowSize: 0,    shadowDist: 0,   ao: false, bloom: false, texturePack: 'small',  aniso: 1,  normalMaps: false, lodPx: 14, impostorAt: 28,  groundStep: 4, leafLight: false },
  medium: { renderScale: 0.8, dpr: 1, aa: 'msaa4', shadows: 2, shadowSize: 1024, shadowDist: 45,  ao: false, bloom: false, texturePack: 'medium', aniso: 4,  normalMaps: true,  lodPx: 8.0, impostorAt: 45,  groundStep: 2, leafLight: true },
  high:   { renderScale: 1.0, dpr: 1, aa: 'msaa4', shadows: 3, shadowSize: 2048, shadowDist: 80,  ao: true,  bloom: false, texturePack: 'full',   aniso: 8,  normalMaps: true,  lodPx: 4.0, impostorAt: 80,  groundStep: 1, leafLight: true },
  ultra:  { renderScale: 1.0, dpr: 2, aa: 'msaa4', shadows: 4, shadowSize: 4096, shadowDist: 130, ao: true,  bloom: true,  texturePack: 'full',   aniso: 16, normalMaps: true,  lodPx: 1.6, impostorAt: 130, groundStep: 1, leafLight: true },
};

const KEY = 'lwq2.quality';

export function loadQuality() {
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* no storage: defaults */ }
  // prototype: ?tier=high in the address shows a tier once, without storing it
  const asked = new URLSearchParams(location.search).get('tier');
  if (TIERS[asked]) stored = { tier: asked, own: {} };
  const tier = stored && TIERS[stored.tier] ? stored.tier : 'medium';
  const q = { tier, ...TIERS[tier] };
  const own = (stored && stored.own) || {};
  for (const k of Object.keys(own)) if (k in q) q[k] = own[k];
  q.custom = Object.keys(own).length > 0;
  q.first = !stored;                       // never chosen: the proposal is shown once
  return Object.freeze(q);
}

/** Stores the choice and starts the page again with it. `own` holds only the settings that differ from the tier. */
export function storeQuality(tier, own = {}) {
  const diff = {};
  for (const k of Object.keys(own)) if (TIERS[tier][k] !== own[k]) diff[k] = own[k];
  try { localStorage.setItem(KEY, JSON.stringify({ tier, own: diff })); } catch (e) { /* stays for this page only */ }
}

/** The proposal: from the cost of one frame at the tier that is running (CPU and GPU, measured with a forced finish). */
export function proposeTier(ms, runningTier) {
  const i = TIER_NAMES.indexOf(runningTier);
  if (ms < 4) return TIER_NAMES[Math.min(3, i + 2)];
  if (ms < 9) return TIER_NAMES[Math.min(3, i + 1)];
  if (ms < 24) return runningTier;
  return TIER_NAMES[Math.max(0, i - 1)];
}
