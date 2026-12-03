// The graphics menu: the five quality levels, chosen by the player (key G, or the small button under the name).
// The choice applies at once and is kept (quality.js). The game itself only proposes: a note, once, and a mark here.

const LABEL = { low: 'Low', medium: 'Medium', good: 'Good', high: 'High', highest: 'Highest' };
const TELLS = {
  low: 'smaller picture, no shadows, short view',
  medium: 'no shadows, medium view',
  good: 'soft shadows, wide view',
  high: 'sharp shadows, light shafts, far view',
  highest: 'finest shadows, farthest view',
};

export function createMenu({ quality, levels, touch = false, blocked = null, onOpen, onClose }) {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const button = el('button', '', touch ? '⚙' : '⚙ Graphics (G)'); button.id = 'gfx';
  const panel = el('div'); panel.id = 'menu';
  const box = el('div', 'box');
  box.append(el('div', 'head', 'Graphics'), el('div', 'sub', 'You choose. The game never changes this by itself.'));
  const rows = levels.map((L, i) => {
    const b = el('button', 'level');
    const tag = el('i');
    b.append(el('b', '', LABEL[L.name] || L.name), el('span', '', TELLS[L.name] || ''), tag);
    b.addEventListener('click', () => { quality.set(i); paint(); });
    box.appendChild(b);
    return { b, tag };
  });
  const fps = el('div', 'fps');
  const shut = el('button', 'shut', touch ? 'Close' : 'Close (G)');
  box.append(fps, shut);
  panel.appendChild(box);
  document.body.append(button, panel);

  let open = false, note = null, noteTimer = 0;
  function paint() {
    rows.forEach((r, i) => {
      r.b.classList.toggle('on', i === quality.level);
      r.tag.textContent = i === quality.proposed ? 'suggested' : '';
    });
  }
  function set(on) {
    if (on === open || (on && blocked && blocked())) return;   // not over the chat line or the creator
    open = on; panel.classList.toggle('on', on);
    if (on) { paint(); tick(); if (note) { note.remove(); note = null; } if (onOpen) onOpen(); } else if (onClose) onClose();
  }
  function tick() { if (open) fps.textContent = `${quality.fps.toFixed(0)} frames per second now`; }
  button.addEventListener('click', e => { e.stopPropagation(); set(!open); button.blur(); });
  shut.addEventListener('click', () => set(false));
  panel.addEventListener('click', e => { if (e.target === panel) set(false); });   // beside the box: shut

  return {
    get open() { return open; },
    toggle() { set(!open); },
    close() { set(false); },
    tick,
    /** the game's one proposal: said once as a note, never applied */
    propose(to, from) {
      if (to === from || open) return;
      const name = i => LABEL[levels[i].name] || levels[i].name;
      note = el('div', '', `Graphics: “${name(to)}” would suit this device (now “${name(from)}”). ${touch ? 'Tap ⚙ to choose.' : 'Press G to choose.'}`);
      note.id = 'gfxnote'; document.body.appendChild(note);
      clearTimeout(noteTimer); noteTimer = setTimeout(() => { if (note) { note.remove(); note = null; } }, 16000);
    },
  };
}
