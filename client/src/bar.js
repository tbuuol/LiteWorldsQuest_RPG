// The ability bar: six places, each a rune of the bag (the house keeps which: the book's `bar`). Keys 1 to 6 or a tap
// ask the house to use the rune ({"t":"cast"}); the house decides, and its 'cast' starts the place's cooldown here (and
// that of every place whose rune shares the key). The rules are data (content/core/rules/runes.json). A player without
// a rune sees no bar.

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
/** a rune's rank as it is written: I to V */
export const roman = n => ROMAN[Math.max(1, Math.min(10, Math.round(Number(n) || 1))) - 1];

export function createBar({ contentBase, touch = false, hidden = null, ask }) {
  const root = el('div'); root.id = 'bar';
  const note = el('div', 'note'), row = el('div', 'row'), buff = el('div', 'buff');
  root.append(note, row, buff);
  document.getElementById('hud').appendChild(root);
  let rules = null, rec = null, n = 6, places = [], noteUntil = 0, askedAt = -1e9, buffs = [];
  const cool = new Map();   // rune key -> {from, until} (ms on performance.now)
  fetch(`${contentBase}/core/rules/runes.json`).then(r => (r.ok ? r.json() : null)).then(j => { rules = j; if (j && j.bar > 0) n = Math.min(9, j.bar); build(); paint(); }).catch(() => {});

  function build() {
    row.replaceChildren(); places = [];
    for (let i = 0; i < n; i++) {
      const b = el('button', 'place'), icon = el('b'), rank = el('i', 'rank'), key = el('i', 'key', touch ? '' : String(i + 1)), shade = el('i', 'shade'), left = el('span', 'left');
      b.append(shade, icon, rank, key, left);
      // (pointerdown, not click: a thumb on the place must not also turn the view or wait for the finger to lift)
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); press(i); });
      b.addEventListener('contextmenu', e => e.preventDefault());
      row.appendChild(b); places.push({ b, icon, rank, shade, left, rune: null });
    }
  }
  build();
  /** the rune on a place: {uid, id, rk, def} or null */
  function runeAt(i) {
    const uid = rec && Array.isArray(rec.bar) ? rec.bar[i] : null;
    if (uid === null || uid === undefined) return null;
    const e = (rec.bag || []).find(x => x[0] === uid); if (!e) return null;
    const def = rules && rules.runes && rules.runes[e[1]]; if (!def) return null;
    return { uid, id: e[1], rk: Number((e[2] || {}).rk) || 1, def };
  }
  const drawable = s => typeof s === 'string' && s.length > 0 && [...s].length <= 2;
  const initials = name => String(name || '?').split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
  function paint() {
    const any = !!rec && !!rules && ((Array.isArray(rec.bar) && rec.bar.some(u => u !== null && u !== undefined)) || (rec.bag || []).some(e => rules.runes && rules.runes[e[1]]));
    root.classList.toggle('has', any);
    places.forEach((p, i) => {
      const r = any ? runeAt(i) : null; p.rune = r;
      p.b.classList.toggle('empty', !r);
      p.icon.textContent = r ? (drawable(r.def.icon) ? r.def.icon : initials(r.def.name)) : '';
      p.rank.textContent = r ? roman(r.rk) : '';
      p.b.title = r ? `${r.def.name} ${roman(r.rk)}: ${r.def.text || ''}` : '';
    });
  }
  function press(i) {
    const p = places[i]; if (!p || !p.rune || (hidden && hidden())) return;
    const now = performance.now();
    if (now - askedAt < 250) return;
    const c = cool.get(p.rune.def.key || p.rune.id);
    if (c && now < c.until) return;   // (the house would refuse it anyway)
    askedAt = now; ask(i, p.rune.def);
  }

  return {
    /** the house told the book anew */
    set(r) { rec = r; paint(); },
    /** key 1..n or a tap */
    press,
    get places() { return n; },
    /** is this a rune (its item id or its key)? a blow that names one is the rune's, not a swing of its own */
    isRune(s) { return !!(rules && rules.runes && typeof s === 'string' && (rules.runes[s] || Object.values(rules.runes).some(r => r.key === s))); },
    /** what a rune is (rules/runes.json), or null */
    runeDef(id) { return (rules && rules.runes && rules.runes[id]) || null; },
    /** the house: oneself used the rune of a place; it and all of its key cool down for cd seconds */
    cast(m) {
      const def = (rules && rules.runes && rules.runes[m.rune]) || null, cd = Number(m.cd) || 0;
      if (cd > 0) { const now = performance.now(); cool.set((def && def.key) || m.rune, { from: now, until: now + cd * 1000 }); }
    },
    /** the house: oneself is stronger for a while ({mul, for}); named by the rune that gives that */
    buff(m) {
      const s = Number(m.for) || 0; if (!(s > 0)) return;
      const def = rules && rules.runes ? Object.values(rules.runes).find(r => r.kind === 'buff' && r.buff && Math.abs(r.buff.mul - m.mul) < 1e-6) || Object.values(rules.runes).find(r => r.kind === 'buff') : null;
      const name = def ? def.name : 'Stronger blows';
      buffs = buffs.filter(b => b.name !== name); buffs.push({ name, until: performance.now() + s * 1000 });
    },
    /** the house said no right after one asked for a rune: why, for 3 s over the bar */
    no(why) { if (performance.now() - askedAt > 1500 || !why) return; note.textContent = why; noteUntil = performance.now() + 3000; },
    /** each frame: shown or not, the cooldowns' shades, the buffs' seconds */
    tick(now) {
      const hide = !root.classList.contains('has') || !!(hidden && hidden());
      if (hide !== root.classList.contains('off')) root.classList.toggle('off', hide);
      if (noteUntil && now > noteUntil) { note.textContent = ''; noteUntil = 0; }
      if (buffs.length) { buffs = buffs.filter(b => b.until > now); const t = buffs.map(b => `${b.name} ${Math.ceil((b.until - now) / 1000)} s`).join(' · '); if (buff.textContent !== t) buff.textContent = t; }
      else if (buff.textContent) buff.textContent = '';
      if (hide) return;
      for (const p of places) {
        const c = p.rune ? cool.get(p.rune.def.key || p.rune.id) : null;
        if (c && now < c.until) {
          p.shade.style.setProperty('--k', (c.until - now) / (c.until - c.from));
          const s = String(Math.ceil((c.until - now) / 1000)); if (p.left.textContent !== s) p.left.textContent = s;
          if (!p.b.classList.contains('cool')) p.b.classList.add('cool');
        } else if (p.b.classList.contains('cool')) { p.b.classList.remove('cool'); p.left.textContent = ''; }
      }
      for (const [k, c] of cool) if (now >= c.until) cool.delete(k);
    },
  };
}
