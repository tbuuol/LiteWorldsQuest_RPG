// core service "target": what is in the crosshair (the only source of interaction)
// Shape: docs/neubau/CORE.md. Phase 0: an empty shell; built in phase 2 (prototype) and 3 (core).

const later = (what) => () => { throw new Error('target.' + what + ': not built yet (phase 3)'); };

export function createTarget(core) {
  return {
    // metres; a new kind of usable thing gets a row here (RULES.md §4)
    ranges: Object.freeze({ door: 1.7, candle: 1.4, talk: 3.5 }),
    add: later('add'),
    current: null,
    on: later('on'),
  };
}
