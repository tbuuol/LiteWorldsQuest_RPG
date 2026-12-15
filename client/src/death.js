// The window after one has fallen: the house says 'dead' ({wait: seconds, ways: [...]}) to the fallen player alone;
// after `wait` seconds the ways it offers can be chosen (a click, a tap, or the key of its number); the choice goes to
// the house as 'wake' and the window stays until the house says 'up'. Nothing happens by itself: one lies there until
// one chooses. Ways known now: 'blockshire' (wake in Blockshire); others the house may add later (another player's
// help) are shown by a plain name until they get their own words here.

const WAYS = { blockshire: 'Wake in Blockshire' };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** onWake(way): send the choice to the house. Returns { show(m), hide(), open } */
export function createDeath({ onWake, touch = false } = {}) {
  const box = el('div'); box.id = 'death';
  const head = el('div', 'head', 'You have fallen.'), text = el('div', 'text', ''), opts = el('div', 'opts');
  box.append(head, text, opts); document.body.appendChild(box);
  let on = false, until = 0, timer = 0, ways = [], buttons = [], sent = false;

  const tick = () => {
    const left = Math.ceil((until - performance.now()) / 1000);
    const ready = left <= 0;
    text.textContent = ready ? (sent ? 'You are waking…' : 'Choose what happens.') : `You can rise in ${left} s.`;
    buttons.forEach((b, i) => { b.disabled = !ready || sent; b.classList.toggle('wait', !ready); });
    if (ready && timer) { clearInterval(timer); timer = 0; }
  };
  const choose = (i) => {
    if (!on || sent || performance.now() < until || !ways[i]) return;
    sent = true; tick();
    try { onWake && onWake(ways[i]); } catch (e) { console.warn('wake', e); }
    setTimeout(() => { if (on && sent) { sent = false; tick(); } }, 4000);   // no answer: one may choose again
  };
  window.addEventListener('keydown', (e) => {
    if (!on) return;
    const n = Number(e.key);
    if (n >= 1 && n <= ways.length) { choose(n - 1); e.preventDefault(); e.stopPropagation(); }
  }, true);

  return {
    /** the house's 'dead': show the window with its ways, free after m.wait seconds */
    show(m) {
      ways = (Array.isArray(m && m.ways) && m.ways.length ? m.ways : ['blockshire']).filter(w => typeof w === 'string');
      const wait = Math.max(0, Math.min(60, Number(m && m.wait) || 0));
      until = performance.now() + wait * 1000; sent = false; on = true;
      opts.replaceChildren(); buttons = ways.map((w, i) => {
        const b = el('button', 'opt'); const k = el('i', null, String(i + 1));
        b.append(...(touch ? [] : [k]), document.createTextNode(WAYS[w] || w.replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase())));
        b.addEventListener('click', () => choose(i)); opts.appendChild(b); return b;
      });
      box.classList.add('on');
      if (document.exitPointerLock) document.exitPointerLock();
      if (timer) clearInterval(timer); timer = setInterval(tick, 200); tick();
    },
    /** the house's 'up' (or the connection gone): away with it */
    hide() { if (!on) return; on = false; box.classList.remove('on'); if (timer) { clearInterval(timer); timer = 0; } },
    get open() { return on; },
  };
}
