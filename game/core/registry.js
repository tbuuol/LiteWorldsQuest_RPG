// core service "registry": the modules, their order, their events and settings
// Shape: docs/neubau/CORE.md. Phase 0: an empty shell; built in phase 3 (core).

const later = (what) => () => { throw new Error('registry.' + what + ': not built yet (phase 3)'); };

export const HOOKS = ['init', 'enterCell', 'leaveCell', 'update', 'setQuality', 'dispose'];
export const TIERS = ['low', 'medium', 'high', 'ultra'];

export function createRegistry(core) {
  return {
    on: later('on'),
    emit: later('emit'),
    has: () => false,
    setting: later('setting'),
    setSetting: later('setSetting'),
    ui: later('ui'),
  };
}
