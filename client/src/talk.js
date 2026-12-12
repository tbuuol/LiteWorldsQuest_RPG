// A conversation with a villager: the house speaks for it ({t: 'talk', id, name, text, options}) and offers what one
// may answer; this shows it at the bottom of the view (the middle stays free) and sends the choice ({t: 'choose', id,
// k}). A new 'talk' of the same villager replaces what is shown; one without options ends the conversation. Escape (or
// Leave) says 'bye'. The house decides everything said and given (quests: rules/quests.json).

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function createTalk({ net, touch = false, onOpen, onClose }) {
  const panel = el('div'); panel.id = 'talk';
  const name = el('div', 'head'), text = el('div', 'text'), opts = el('div', 'opts');
  const leave = el('button', 'leave', touch ? 'Leave' : 'Leave (Esc)');
  panel.append(name, text, opts, leave);
  document.body.appendChild(panel);

  let open = false, who = null, keys = [];
  function shut(say) {
    if (!open) return;
    if (say && who !== null) net.choose(who, 'bye');
    open = false; who = null; keys = []; panel.classList.remove('on');
    if (onClose) onClose();
  }
  function choose(k) { if (open && who !== null) net.choose(who, k); }
  leave.addEventListener('click', () => shut(true));

  return {
    get open() { return open; },
    /** whom one speaks with now (its id), or null */
    get who() { return who; },
    /** the house's word: what the villager says and what may be answered; no options: the conversation is over */
    show(m) {
      const list = Array.isArray(m.options) ? m.options.filter(o => o && o.k != null) : [];
      if (!list.length) { if (open && who === m.id) shut(false); return false; }
      who = m.id; keys = list.map(o => o.k);
      name.textContent = m.name || ''; text.textContent = m.text || '';
      opts.replaceChildren();
      list.forEach((o, i) => {
        const b = el('button', 'opt');
        if (!touch && i < 9) b.appendChild(el('i', '', String(i + 1)));
        b.appendChild(el('span', '', o.label != null ? String(o.label) : String(o.k)));
        b.addEventListener('click', () => choose(o.k));
        opts.appendChild(b);
      });
      if (!open) { open = true; panel.classList.add('on'); if (onOpen) onOpen(); }
      return true;
    },
    /** key 1 to 9: that answer */
    digit(n) { if (open && n >= 1 && n <= keys.length) choose(keys[n - 1]); },
    /** Escape: say goodbye and go */
    leave() { shut(true); },
    /** shut without a word (one fell, the villager went) */
    close() { shut(false); },
  };
}
