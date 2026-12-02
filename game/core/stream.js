// core service "stream": the world in cells of 64 m
// Shape: docs/neubau/CORE.md. Phase 0: an empty shell; built in phase 2 (prototype) and 3 (core).

const later = (what) => () => { throw new Error('stream.' + what + ': not built yet (phase 3)'); };

export function createStream(core) {
  return {
    cellAt: later('cellAt'),
    active: () => [],
    layer: later('layer'),
    height: later('height'),
  };
}
