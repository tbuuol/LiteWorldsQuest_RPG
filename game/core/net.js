// core service "net": the house: two doors, prediction, interpolation
// Shape: docs/neubau/CORE.md. Phase 0: an empty shell; built in phase 2 (prototype) and 3 (core).

const later = (what) => () => { throw new Error('net.' + what + ': not built yet (phase 3)'); };

export function createNet(core) {
  return {
    state: 'offline',
    door: null,
    me: null,
    entity: later('entity'),
    entities: () => [],
    on: later('on'),
    send: later('send'),
    clock: 0,
  };
}
