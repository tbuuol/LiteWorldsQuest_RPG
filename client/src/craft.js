// The craft panel: opened at a bench of the place (E with the bench in the crosshair). What can be made there
// (content/core/rules/recipes.json) and what of the bag can be taken apart. The house decides and rolls everything
// (craft, salvage); this shows what one has against what is needed, and asks.

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const KINDS = [['refine', 'Refine'], ['part', 'Parts'], ['item', 'Things']];
const BP = 'bp:';

export function createCraft({ contentBase, net, nameOf, touch = false, blocked = null, onOpen, onClose }) {
  const panel = el('div'); panel.id = 'craft';
  const box = el('div', 'box');
  const head = el('div', 'head', 'Bench'), note = el('div', 'note');
  const tabs = el('div', 'tabs'), tabMake = el('button', 'tab on', 'Make'), tabSalvage = el('button', 'tab', 'Salvage');
  const bar = el('div', 'bar'); bar.appendChild(el('i'));
  const list = el('div', 'list'), log = el('div', 'log');
  const shut = el('button', 'shut', touch ? 'Close' : 'Close (Esc)');
  tabs.append(tabMake, tabSalvage);
  box.append(head, note, tabs, bar, list, log, shut);
  panel.appendChild(box);
  document.body.appendChild(panel);

  let open = false, bench = null, rec = null, rules = null, tab = 'make', busy = 0, busyTimer = 0, noteTimer = 0, asking = null;
  const chosen = new Map();   // recipe id -> the blueprint (bag uid) chosen for it
  fetch(`${contentBase}/core/rules/recipes.json`).then(r => (r.ok ? r.json() : null)).then(j => { rules = j; paint(); }).catch(() => {});

  const stationName = kind => (rules && rules.stations && rules.stations[kind] && rules.stations[kind].name) || String(kind || 'Bench').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  const recipeOf = id => (rules && rules.recipes && rules.recipes[id]) || null;
  /** what a bag entry is called: a blueprint by what it makes, a made thing with its quality */
  function entryName(e) {
    const x = e[2] || {};
    if (String(e[1]).startsWith(BP)) { const r = recipeOf(e[1].slice(BP.length)); return `Blueprint: ${r ? nameOf(r.makes) : e[1].slice(BP.length).replace(/_/g, ' ')} (QR ${(Number(x.qr) || 0).toFixed(1)})`; }
    return nameOf(e[1]) + (x.q ? ` (${Number(x.q).toFixed(1)} %)` : '');
  }
  const wornUids = () => new Set(Object.values((rec && rec.eq) || {}));
  /** how many of a thing one has to spend: materials counted, and things of the bag that are not worn */
  function have(id) {
    const worn = wornUids();
    return ((rec.mat || {})[id] || 0) + (rec.bag || []).filter(e => e[1] === id && !worn.has(e[0])).length;
  }

  function paintMake() {
    const all = Object.entries((rules && rules.recipes) || {}).filter(([, r]) => r && r.station === bench.kind && r.station !== 'rune');   // (runes are made nowhere: they are won from bosses, and a scholar fuses them)
    if (!rules) { list.appendChild(el('div', 'stat', 'Nothing can be made here yet.')); return; }
    if (!all.length) { list.appendChild(el('div', 'stat', 'Nothing is made at this bench.')); return; }
    const known = new Set(KINDS.map(k => k[0]));
    for (const [kind, title] of KINDS) {
      const rows = all.filter(([, r]) => r.kind === kind || (kind === 'item' && !known.has(r.kind)));
      if (!rows.length) continue;
      list.appendChild(el('div', 'title', title));
      for (const [id, r] of rows) {
        const row = el('div', 'recipe');
        let ok = true;
        row.appendChild(el('b', '', (r.name || nameOf(r.makes)) + (r.n > 1 ? ` × ${r.n}` : '')));
        const needs = el('div', 'needs');
        for (const [mid, n] of Array.isArray(r.needs) ? r.needs : []) {
          const h = have(mid), s = el('span', h < n ? 'short' : '', `${nameOf(mid)} ${h}/${n}`);
          if (h < n) ok = false;
          needs.appendChild(s);
        }
        const lvl = Number(r.level) || 0, mine = Number(((rec.stats || {}).prof || {})[r.prof]) || 0;
        if (r.prof) {
          const s = el('span', mine < lvl ? 'short' : 'lvl', `level ${lvl} (yours ${mine.toFixed(2)})`);
          if (mine < lvl) ok = false;
          needs.appendChild(s);
        }
        row.appendChild(needs);
        let bp = null;
        if (r.blueprint) {
          const prints = (rec.bag || []).filter(e => e[1] === BP + id).sort((a, b) => (Number((b[2] || {}).qr) || 0) - (Number((a[2] || {}).qr) || 0));
          const pick = el('div', 'prints');
          if (!prints.length) { pick.appendChild(el('span', 'short', 'needs a blueprint')); ok = false; }
          else {
            if (!prints.some(e => e[0] === chosen.get(id))) chosen.set(id, prints[0][0]);
            bp = chosen.get(id);
            pick.appendChild(el('span', '', 'Blueprint'));
            for (const e of prints) {
              const b = el('button', 'chip' + (e[0] === bp ? ' on' : ''), `QR ${(Number((e[2] || {}).qr) || 0).toFixed(1)}`);
              b.addEventListener('click', () => { chosen.set(id, e[0]); paint(); });
              pick.appendChild(b);
            }
          }
          row.appendChild(pick);
        }
        const make = el('button', 'do', 'Make');
        make.disabled = !ok || busy > 0;
        make.addEventListener('click', () => net.craft(bench.id, id, bp));
        row.appendChild(make);
        list.appendChild(row);
      }
    }
  }
  function paintSalvage() {
    const worn = wornUids(), things = (rec.bag || []).filter(e => !worn.has(e[0]));
    if (!things.length) { list.appendChild(el('div', 'stat', 'Nothing in the bag to take apart (what is worn is not offered).')); return; }
    for (const e of things) {
      const row = el('div', 'recipe');
      if (asking === e[0]) {
        row.appendChild(el('b', '', `Salvage ${entryName(e)}?`));
        const yes = el('button', 'do', 'Yes'), no = el('button', 'do plain', 'No');
        yes.disabled = busy > 0;
        yes.addEventListener('click', () => { asking = null; net.salvage(bench.id, e[0]); paint(); });
        no.addEventListener('click', () => { asking = null; paint(); });
        const two = el('div', 'two'); two.append(yes, no); row.appendChild(two);
      } else {
        row.appendChild(el('b', '', entryName(e)));
        const b = el('button', 'do', 'Salvage');
        b.disabled = busy > 0;
        b.addEventListener('click', () => { asking = e[0]; paint(); });
        row.appendChild(b);
      }
      list.appendChild(row);
    }
  }
  function paint() {
    if (!open || !bench) return;
    head.textContent = stationName(bench.kind);
    tabMake.classList.toggle('on', tab === 'make'); tabSalvage.classList.toggle('on', tab === 'salvage');
    const top = list.scrollTop;
    list.replaceChildren();
    if (!rec) list.appendChild(el('div', 'stat', 'Waiting for the house…'));
    else if (tab === 'make') paintMake(); else paintSalvage();
    list.scrollTop = top;
  }
  function say(text, cls = '') {
    log.appendChild(el('div', cls, text));
    while (log.children.length > 4) log.firstChild.remove();
  }
  function set(on) {
    if (on === open || (on && blocked && blocked())) return;
    open = on; panel.classList.toggle('on', on);
    if (on) { note.textContent = ''; log.replaceChildren(); asking = null; paint(); if (onOpen) onOpen(); } else if (onClose) onClose();
  }
  tabMake.addEventListener('click', () => { tab = 'make'; asking = null; list.scrollTop = 0; paint(); });
  tabSalvage.addEventListener('click', () => { tab = 'salvage'; list.scrollTop = 0; paint(); });
  shut.addEventListener('click', () => set(false));
  panel.addEventListener('click', e => { if (e.target === panel) set(false); });

  return {
    get open() { return open; },
    /** the bench one looks at: { id, kind } */
    openAt(b) { if (open || !b) return; bench = b; tab = 'make'; set(true); },
    close() { set(false); },
    stationName,
    /** the house told the book anew: counts and levels afresh */
    set(r) { rec = r; paint(); },
    /** the house said no, and why */
    no(why) { if (!open) return; note.textContent = why || ''; clearTimeout(noteTimer); noteTimer = setTimeout(() => { note.textContent = ''; }, 6000); },
    /** the own work at the bench began (seconds) or was stopped (0): the bar, and nothing else is asked meanwhile */
    work(dur) {
      clearTimeout(busyTimer);
      const fill = bar.firstChild;
      busy = dur > 0 ? dur : 0;
      fill.style.transition = 'none'; fill.style.width = '0';
      bar.classList.toggle('on', busy > 0);
      if (busy > 0) {
        void fill.offsetWidth;   // (the bar starts from empty: the style above is taken before the next)
        fill.style.transition = `width ${busy}s linear`; fill.style.width = '100%';
        busyTimer = setTimeout(() => { busy = 0; bar.classList.remove('on'); paint(); }, busy * 1000 + 400);
      }
      paint();
    },
    /** the house's word on what was made: the lines to say (shown here too) */
    made(m) {
      const out = [];
      if (!m.ok) out.push('It failed.');
      else if (Array.isArray(m.item)) out.push(`Made: ${nameOf(m.item[1])}${m.q || (m.item[2] || {}).q ? ` (${Number(m.q || m.item[2].q).toFixed(1)} %)` : ''}`);
      else if (Array.isArray(m.mat)) out.push(`Made: ${m.mat[1]} × ${nameOf(m.mat[0])}`);
      else out.push('Made.');
      if (Array.isArray(m.bp)) {
        const r = recipeOf(String(m.bp[0]).slice(BP.length));
        out.push(`You found a blueprint: ${r ? nameOf(r.makes) : String(m.bp[0]).slice(BP.length).replace(/_/g, ' ')} (QR ${(Number((m.bp[1] || {}).qr) || 0).toFixed(1)})`);
      }
      clearTimeout(busyTimer); busy = 0; bar.classList.remove('on');
      if (open) { out.forEach((t, i) => say(t, !m.ok ? 'bad' : i ? 'find' : '')); paint(); }
      return out;
    },
  };
}
