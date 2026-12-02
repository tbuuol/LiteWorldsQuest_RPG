// core service "input": keys, mouse, touch, camera
// Shape: docs/neubau/CORE.md. Phase 0: an empty shell; built in phase 2 (prototype) and 3 (core).

const later = (what) => () => { throw new Error('input.' + what + ': not built yet (phase 3)'); };

export function createInput(core) {
  return {
    action: later('action'),
    on: later('on'),
    define: later('define'),
    camera: null,
    capture: later('capture'),
  };
}
