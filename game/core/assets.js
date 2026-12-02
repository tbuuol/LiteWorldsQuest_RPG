// core service "assets": files in, things on screen
// Shape: docs/neubau/CORE.md. Prototype (phase 2): the manifest, baked data and models with many instances.
// Not yet: single spawn with parts and animation, sounds, the own caches (the browser's cache holds the hash files).
import { readGlb } from './assets/glb.js';
import { createBatch } from './assets/batch.js';
import { createFigures } from './assets/figure.js';

const later = (what) => () => { throw new Error('assets.' + what + ': not built yet (phase 3)'); };

export function createAssets(core) {
  let manifest = null;
  const progress = { loaded: 0, total: 0 };
  const entry = (name) => {
    const f = manifest.files[name];
    if (!f) throw new Error('not in the manifest: ' + name);
    return f;
  };
  const url = (name) => 'a/' + entry(name).hash + name.slice(name.lastIndexOf('.'));
  async function get(name, as) {
    const f = entry(name); progress.total += f.size;
    const r = await fetch(url(name));
    if (!r.ok) throw new Error(name + ': ' + r.status);
    const v = await r[as](); progress.loaded += f.size;
    return v;
  }
  const models = new Map();

  const api = {
    /** Loads the manifest (the only file that is not named by its hash). */
    async start() {
      const r = await fetch('manifest.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error('manifest.json: ' + r.status);
      manifest = await r.json();
    },
    url,
    json: (name) => get(name, 'json'),
    bytes: (name) => get(name, 'arrayBuffer'),
    /** A baked model: `tree/beech`. spawnMany(Float32Array of x, y, z, yaw, scale per instance) -> batch. */
    model(name) {
      if (!models.has(name)) models.set(name, (async () => {
        const meta = await get(`model/${name}/meta.json`, 'json');
        const lods = await Promise.all(meta.lods.map(async (l) => readGlb(await get(l.file, 'arrayBuffer'))));
        return {
          meta,
          spawnMany(transforms) {
            const b = createBatch(core.boot.context(), meta, lods, transforms);
            core.boot.batches.push(b);
            return b;
          },
          spawn: later('model.spawn'),
        };
      })());
      return models.get(name);
    },
    sound: later('sound'),
    progress,
    figures: (spec) => createFigures(core.boot.context(), api, spec),      // prototype only
  };
  return api;
}
