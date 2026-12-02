// Entry: starts the seven services, then the modules. Phase 2 (prototype): the services that exist load one baked
// test area and show it with the camera ride; there are no modules yet.
import { createBoot } from './boot.js';
import { createAssets } from './assets.js';
import { createStream } from './stream.js';
import { createNet } from './net.js';
import { createInput } from './input.js';
import { createTarget } from './target.js';
import { createRegistry } from './registry.js';

export function createCore() {
  const core = {};
  core.boot = createBoot(core);
  core.assets = createAssets(core);
  core.stream = createStream(core);
  core.net = createNet(core);
  core.input = createInput(core);
  core.target = createTarget(core);
  core.registry = createRegistry(core);
  return Object.freeze(core);
}

// prototype: what the engine and the page complain about, kept for a look from outside (window.lwqLog)
const log = [];
if (typeof window !== 'undefined') {
  window.lwqLog = log;
  for (const k of ['error', 'warn']) {
    const was = console[k].bind(console);
    console[k] = (...a) => { if (log.length < 60) log.push(k + ': ' + a.map((x) => String(x && x.stack ? x.stack : x)).join(' ').slice(0, 1500)); was(...a); };
  }
  window.addEventListener('error', (e) => log.push('page: ' + e.message + ' @' + e.filename + ':' + e.lineno));
  window.addEventListener('unhandledrejection', (e) => log.push('promise: ' + String(e.reason && e.reason.stack ? e.reason.stack : e.reason).slice(0, 1500)));
}

/** The prototype's start: called by the page. */
export async function start({ canvas, ui, loading }) {
  const say = (t) => { loading.querySelector('span').textContent = t; };
  try {
    const core = createCore();
    window.lwq = core;
    await core.assets.start();
    core.boot.start(canvas);
    const tick = setInterval(() => {
      const p = core.assets.progress;
      say(`Lade … ${(p.loaded / 1048576).toFixed(1)} von ${(p.total / 1048576).toFixed(1)} MB`);
    }, 150);
    const world = await core.stream.load('proto');
    clearInterval(tick); say('Bereite die Grafik vor …');
    await core.boot.run(world, ui, () => { loading.hidden = true; });
  } catch (e) {
    say('Fehler: ' + (e && e.message ? e.message : e));
    window.lwqError = String(e && e.stack ? e.stack : e);
    throw e;
  }
}

if (typeof document !== 'undefined' && document.getElementById('view')) {
  start({ canvas: document.getElementById('view'), ui: document.getElementById('ui'), loading: document.getElementById('loading') });
}
