// core service "input": keys, mouse, touch, camera
// Shape: docs/neubau/CORE.md. Prototype (phase 2): the keys held and the mouse drag, for the camera ride and the free
// walk. Actions, bindings, pad and touch come in phase 3.
const later = (what) => () => { throw new Error('input.' + what + ': not built yet (phase 3)'); };

export function createInput(core) {
  const keys = new Set(), drag = { x: 0, y: 0 }, handlers = new Map();
  let down = false;
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (!keys.has(e.code)) for (const fn of handlers.get(e.code) || []) fn();
      keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => keys.delete(e.code));
    window.addEventListener('blur', () => keys.clear());
    window.addEventListener('pointerdown', (e) => { if (e.target && e.target.tagName === 'CANVAS') down = true; });
    window.addEventListener('pointerup', () => { down = false; });
    window.addEventListener('pointermove', (e) => { if (down) { drag.x += e.movementX; drag.y += e.movementY; } });
  }
  return {
    action: later('action'),
    on: later('on'),
    define: later('define'),
    capture: later('capture'),
    camera: { position: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 }, fov: 1.0472 },
    // prototype only
    keys,
    onKey(code, fn) { if (!handlers.has(code)) handlers.set(code, []); handlers.get(code).push(fn); },
    takeDrag() { const d = { x: drag.x, y: drag.y }; drag.x = 0; drag.y = 0; return d; },
  };
}
