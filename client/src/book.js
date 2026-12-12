// The player's book (key I or Tab, or the small button): what is worn, what is in the bag, what one can do. The house
// keeps the book and decides (server/src/book.rs); this shows it and asks: a click on a thing in the bag puts it on, a
// click on a thing worn takes it off. The rules are data both read (content/core/rules: skills.json, items.json).

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const PIECE = /^#[0-9a-f]{6}$/i;

export function createBook({ contentBase, net, touch = false, blocked = null, onOpen, onClose }) {
  const button = el('button', '', touch ? '🎒' : '🎒 Character (I)'); button.id = 'bookbtn';
  const panel = el('div'); panel.id = 'book';
  const box = el('div', 'box');
  const head = el('div', 'head', 'Character'), note = el('div', 'note');
  const cols = el('div', 'cols'), worn = el('div', 'col'), bag = el('div', 'col'), can = el('div', 'col');
  const shut = el('button', 'shut', touch ? 'Close' : 'Close (I)');
  cols.append(worn, bag, can);
  box.append(head, note, cols, shut);
  panel.appendChild(box);
  document.body.append(button, panel);

  let open = false, rec = null, rules = null, noteTimer = 0;
  const load = Promise.all(['skills', 'items'].map(f => fetch(`${contentBase}/core/rules/${f}.json`).then(r => r.json())))
    .then(([skills, items]) => { rules = { ...skills, items }; paint(); })
    .catch(e => console.warn('book: rules', e));

  const rank = points => {
    const R = rules.ranks; let i = 0;
    while (i < R.length - 1 && points >= R[i + 1][0]) i++;
    return { name: R[i][1], from: R[i][0], to: i < R.length - 1 ? R[i + 1][0] : null };
  };
  /** what a thing does, in a few words */
  function tells(it) {
    const out = [];
    if (it.dmg) out.push(`damage ${it.dmg[0]}–${it.dmg[1]}`);
    if (it.def) out.push(`armour ${it.def}`);
    for (const k in it.at || {}) out.push(`+${it.at[k]} ${rules.attrs[k] || k}`);
    const need = Object.entries(it.req || {}).map(([k, v]) => `${rules.profs[k] ? rules.profs[k].name + ' level' : rules.attrs[k] || k} ${v}`);
    if (need.length) out.push('needs ' + need.join(', '));
    return out.join(' · ');
  }
  const title = text => el('div', 'title', text);

  function paint() {
    if (!open || !rec || !rules) return;
    const entry = uid => rec.bag.find(e => e[0] === uid);
    const wornAt = new Map(Object.entries(rec.eq).map(([slot, uid]) => [uid, slot]));
    // what is worn, place by place
    worn.replaceChildren(title('Worn'));
    for (const [slot, , name] of rules.slots) {
      const e = entry(rec.eq[slot]), it = e && rules.items[e[1]];
      const row = el('button', 'row' + (it ? '' : ' none'));
      row.append(el('span', 'place', name), el('b', '', it ? it.name : '—'));
      if (it) { row.title = 'Take off'; row.addEventListener('click', () => net.unwear(slot)); } else row.disabled = true;
      worn.appendChild(row);
    }
    const s = rec.stats;
    worn.append(title('In a fight'),
      el('div', 'stat', `Health ${s.hp} · Armour ${s.def}`),
      el('div', 'stat', `${s.weapon}: ${s.dmg[0]}–${s.dmg[1]}${s.bonus ? ' +' + s.bonus : ''} damage`),
      el('div', 'stat', `Hits ${Math.round(s.hit * 100)} % · Evades ${Math.round(s.evade * 100)} %`));
    // the bag: things to wear first (those worn marked), then what is counted
    bag.replaceChildren(title('Bag'));
    for (const e of rec.bag) {
      const it = rules.items[e[1]]; if (!it) continue;
      const on = wornAt.get(e[0]);
      const row = el('button', 'thing' + (on ? ' on' : ''));
      const dye = e[2] && PIECE.test(e[2].c || '') ? e[2].c : it.color;
      if (dye) { const sw = el('i', 'dye'); sw.style.background = dye; row.appendChild(sw); }
      row.append(el('b', '', it.name), el('i', 'tag', on ? 'worn' : ''), el('span', '', tells(it)));
      row.title = on ? 'Take off' : 'Put on';
      row.addEventListener('click', () => (on ? net.unwear(on) : net.wear(e[0])));
      bag.appendChild(row);
    }
    if (!rec.bag.length) bag.appendChild(el('div', 'stat', 'Nothing in it.'));
    const mats = Object.entries(rec.mat || {}).filter(([, n]) => n > 0);
    if (mats.length) {
      bag.appendChild(title('Materials'));
      for (const [id, n] of mats) bag.appendChild(el('div', 'stat', `${n} × ${(rules.items[id] || {}).name || id}`));
    }
    // what one can do: attributes, skills by their group, the professions made of them
    can.replaceChildren(title('Attributes'));
    can.appendChild(el('div', 'stat', Object.entries(rules.attrs).map(([k, name]) => `${name} ${s.attrs[k]}`).join(' · ')));
    const groups = new Map();
    for (const [k, sk] of Object.entries(rules.skills)) { if (!groups.has(sk.group)) groups.set(sk.group, []); groups.get(sk.group).push([k, sk]); }
    for (const [group, list] of groups) {
      can.appendChild(title(group));
      for (const [k, sk] of list) {
        const p = rec.sk[k] || 0, r = rank(p);
        const row = el('div', 'skill');
        const bar = el('i', 'bar'); bar.style.setProperty('--k', r.to ? (p - r.from) / (r.to - r.from) : 1);
        row.append(el('b', '', sk.name), el('span', '', `${r.name} · ${p.toFixed(1)}`), bar);
        can.appendChild(row);
      }
    }
    can.appendChild(title('Professions'));
    for (const [k, pr] of Object.entries(rules.profs)) {
      const row = el('div', 'skill');
      row.append(el('b', '', pr.name), el('span', '', 'level ' + (s.prof[k] || 0).toFixed(2)));
      can.appendChild(row);
    }
  }
  function set(on) {
    if (on === open || (on && blocked && blocked())) return;
    open = on; panel.classList.toggle('on', on);
    if (on) { note.textContent = ''; paint(); if (onOpen) onOpen(); } else if (onClose) onClose();
  }
  button.addEventListener('click', e => { e.stopPropagation(); set(!open); button.blur(); });
  shut.addEventListener('click', () => set(false));
  panel.addEventListener('click', e => { if (e.target === panel) set(false); });

  return {
    get open() { return open; },
    toggle() { set(!open); },
    close() { set(false); },
    ready: load,
    /** the house told the book anew */
    set(r) { rec = r; paint(); },
    /** the house said no, and why */
    no(why) { note.textContent = why || ''; clearTimeout(noteTimer); noteTimer = setTimeout(() => { note.textContent = ''; }, 6000); },
  };
}
