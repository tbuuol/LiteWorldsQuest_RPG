// core service "boot": the engine, quality, the frame
// Shape: docs/neubau/CORE.md. Phase 0: an empty shell; built in phase 2 (prototype) and 3 (core).

const later = (what) => () => { throw new Error('boot.' + what + ': not built yet (phase 3)'); };

export function createBoot(core) {
  return {
    quality: Object.freeze({ tier: 'medium' }),
    env: { set: later('env.set') },
    lights: { point: later('lights.point') },
    particles: later('particles'),
    time: 0,
    frame: 0,
  };
}
