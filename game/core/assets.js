// core service "assets": files in, things on screen
// Shape: docs/neubau/CORE.md. Phase 0: an empty shell; built in phase 2 (prototype) and 3 (core).

const later = (what) => () => { throw new Error('assets.' + what + ': not built yet (phase 3)'); };

export function createAssets(core) {
  return {
    json: later('json'),
    model: later('model'),
    sound: later('sound'),
    progress: { loaded: 0, total: 0 },
  };
}
