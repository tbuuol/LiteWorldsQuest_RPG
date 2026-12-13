// The player's book (key I or Tab, or the small button): what is worn, what is in the bag, what one can do. The house
// keeps the book and decides (server/src/book.rs); this shows it and asks: a click on a thing in the bag puts it on, a
// click on a thing worn takes it off. The rules are data both read (content/core/rules: skills.json, items.json).

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const PIECE = /^#[0-9a-f]{6}$/i;

import { roman } from './bar.js';

export function createBook({ contentBase, net, touch = false, blocked = null, onOpen, onClose, names = {} }) {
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
  // the creatures and the codex's ranks (rules/creatures.json); a game without them has no codex
  // the recipes (rules/recipes.json): only to name what a blueprint in the bag makes
  let recipes = null;
  fetch(`${contentBase}/core/rules/recipes.json`).then(r => (r.ok ? r.json() : null)).then(j => { recipes = j; paint(); }).catch(() => {});
  // the runes (rules/runes.json): what each does, how many uses a rank takes; a game without them shows runes plainly
  let runes = null;
  fetch(`${contentBase}/core/rules/runes.json`).then(r => (r.ok ? r.json() : null)).then(j => { runes = j; paint(); }).catch(() => {});
  // the quests (rules/quests.json); a game without them has none
  let quests = null;
  let dailies = null;   // dailies: the guild's orders of the day (setDailies)
  fetch(`${contentBase}/core/rules/quests.json`).then(r => (r.ok ? r.json() : null)).then(j => { quests = j && j.quests ? j.quests : null; paint(); }).catch(() => {});
  let wild = null;
  fetch(`${contentBase}/core/rules/creatures.json`).then(r => (r.ok ? r.json() : null)).then(j => { wild = j; paint(); }).catch(() => {});

  const rank = points => {
    const R = rules.ranks; let i = 0;
    while (i < R.length - 1 && points >= R[i + 1][0]) i++;
    return { name: R[i][1], from: R[i][0], to: i < R.length - 1 ? R[i + 1][0] : null };
  };
  /** what a thing does, in a few words */
  function tells(it, q = 0) {
    const out = [];
    // (a made thing does what its kind does, by its quality)
    const by = v => (q ? Math.max(1, Math.round(v * q / 100)) : v);
    if (it.dmg) out.push(`damage ${by(it.dmg[0])}–${by(it.dmg[1])}`);
    if (it.def) out.push(`armour ${by(it.def)}`);
    if (it.tool) out.push(`tool: ${String(it.tool).replace(/_/g, ' ')}`);
    for (const k in it.at || {}) out.push(`+${it.at[k]} ${rules.attrs[k] || k}`);
    const need = Object.entries(it.req || {}).map(([k, v]) => `${rules.profs[k] ? rules.profs[k].name + ' level' : rules.attrs[k] || k} ${v}`);
    if (need.length) out.push('needs ' + need.join(', '));
    return out.join(' · ');
  }
  const title = text => el('div', 'title', text);
  const readable = id => String(id).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  const itemName = id => (rules && rules.items[id] && rules.items[id].name) || readable(id);
  const villager = id => (names.villager && names.villager(id)) || readable(id);
  const many = name => (/f$/.test(name) ? name.slice(0, -1) + 'ves' : /s$/.test(name) ? name : name + 's');
  const questName = id => (quests && quests[id] && quests[id].name) || readable(id);
  /** a quest's goals as lines [text, met]: how far each is (the house counts: p; what one is to bring is counted here) */
  function goals(q, st) {
    const worn = new Set(Object.values((rec && rec.eq) || {}));
    return (Array.isArray(q.goals) ? q.goals : []).map((g, i) => {
      const n = Number(g.n) || 1, p = Math.min(n, Number(((st && st.p) || [])[i]) || 0);
      if (g.type === 'kill') return [`${many((wild && wild.kinds && wild.kinds[g.what] && wild.kinds[g.what].name) || readable(g.what))} felled ${p}/${n}`, p >= n];
      if (g.type === 'have') {
        const h = (((rec && rec.mat) || {})[g.item] || 0) + ((rec && rec.bag) || []).filter(e => e[1] === g.item && !worn.has(e[0])).length;
        return [`Bring ${n} × ${itemName(g.item)} (you have ${h})`, h >= n];
      }
      if (g.type === 'make') return [`Make ${itemName(g.item)} ${p}/${n}`, p >= n];
      if (g.type === 'gather') return [`Gather: ${(names.gather && names.gather(g.kind)) || readable(g.kind)} ${p}/${n}`, p >= n];
      if (g.type === 'talk') return [`Speak with ${villager(g.to)}`, p >= 1];
      return [readable(g.type || 'goal'), p >= n];
    });
  }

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
    bag.replaceChildren();
    // dailies: the guild's orders one has taken today (the house's list, kept by setDailies)
    const today = (dailies || []).filter(d => d && (d.taken || d.done) && !d.claimed);
    if (today.length) {
      bag.appendChild(title('Today'));
      for (const d of today) {
        const box = el('div', 'quest'), n = Math.max(1, Number(d.n) || 1), p = Math.max(0, Math.min(n, Number(d.p) || 0));
        box.append(el('b', '', String(d.text || d.id)), el('span', 'goal' + (d.done ? ' met' : ''), (d.done ? '✓ ' : '· ') + `${p} / ${n}`));
        if (d.done) box.append(el('span', 'goal met', 'Claim it at the guild'));
        bag.appendChild(box);
      }
    }
    // the quests: those running with how far each goal is, then those done
    const qs = Object.entries(rec.q || {}), running = qs.filter(([, st]) => st && st.s !== 'done'), done = qs.filter(([, st]) => st && st.s === 'done');
    if (qs.length) {
      bag.appendChild(title('Quests'));
      for (const [id, st] of running) {
        const q = (quests && quests[id]) || {}, box = el('div', 'quest');
        box.append(el('b', '', questName(id)));
        if (q.giver) box.append(el('span', '', 'from ' + villager(q.giver)));
        const lines = goals(q, st);
        for (const [t, met] of lines) box.append(el('span', 'goal' + (met ? ' met' : ''), (met ? '✓ ' : '· ') + t));
        if (lines.length && lines.every(l => l[1])) box.append(el('span', 'goal met', `Return to ${villager(q.turnin || q.giver || 'the giver')}`));
        bag.appendChild(box);
      }
      if (!running.length) bag.appendChild(el('div', 'stat', 'None running.'));
      if (done.length) bag.appendChild(el('div', 'stat', 'Done: ' + done.map(([id]) => questName(id)).join(', ')));
    }
    bag.appendChild(title('Bag'));
    for (const e of rec.bag) {
      if (String(e[1]).startsWith('bp:')) {   // a blueprint: read at a bench, not worn
        const rid = e[1].slice(3), made = recipes && recipes.recipes && recipes.recipes[rid];
        const row = el('div', 'thing print');
        row.append(el('b', '', `Blueprint: ${made ? ((rules.items[made.makes] || {}).name || made.makes) : rid.replace(/_/g, ' ')} (QR ${(Number((e[2] || {}).qr) || 0).toFixed(1)})`), el('i', 'tag', ''), el('span', '', 'used at its bench'));
        bag.appendChild(row); continue;
      }
      const it = rules.items[e[1]]; if (!it) continue;
      if (it.rune) {   // a rune: not worn but put on a place of the ability bar (bar.js); it grows by use
        const def = (runes && runes.runes && runes.runes[e[1]]) || {}, rk = Number((e[2] || {}).rk) || 1, rx = Number((e[2] || {}).rx) || 0;
        const need = runes && runes.rank && Array.isArray(runes.rank.need) ? runes.rank.need[rk - 1] : null, max = (runes && runes.rank && runes.rank.max) || 10;
        const at = Array.isArray(rec.bar) ? rec.bar.indexOf(e[0]) : -1;
        const row = el('div', 'thing rune' + (at >= 0 ? ' on' : ''));
        row.append(el('b', '', `${def.name || it.name} ${roman(rk)}`), el('i', 'tag', at >= 0 ? `bar ${at + 1}` : ''),
          el('span', '', [def.text, rk >= max ? 'highest rank' : need ? `${Math.floor(rx)}/${need} uses to rank ${roman(rk + 1)}` : 'three alike are fused to the next rank'].filter(Boolean).join(' · ')));
        const slots = el('div', 'slots');
        for (let i = 0; i < ((runes && runes.bar) || 6); i++) {
          const b = el('button', i === at ? 'on' : '', String(i + 1));
          b.title = i === at ? 'Take it off the bar' : `Put it on place ${i + 1}`;
          b.addEventListener('click', () => net.slot(i, i === at ? null : e[0]));
          slots.appendChild(b);
        }
        row.appendChild(slots); bag.appendChild(row); continue;
      }
      const q = Number((e[2] || {}).q) || 0;
      const on = wornAt.get(e[0]);
      const row = el('button', 'thing' + (on ? ' on' : ''));
      const dye = e[2] && PIECE.test(e[2].c || '') ? e[2].c : it.color;
      if (dye) { const sw = el('i', 'dye'); sw.style.background = dye; row.appendChild(sw); }
      row.append(el('b', '', it.name + (q ? ` (${q.toFixed(1)} %)` : '')), el('i', 'tag', on ? 'worn' : ''), el('span', '', tells(it, q)));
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
        row.append(el('b', '', sk.name), el('span', '', `${r.name} · ${p.toFixed(3)}`), bar);
        can.appendChild(row);
      }
    }
    // the codex: each kind of creature felled, counted; a rank reached is taken as points of a skill of one's choice
    const cx = rec.cx || {}, kinds = (wild && wild.kinds) || {}, codex = (wild && wild.codex) || {};
    const ranks = Array.isArray(codex.ranks) ? codex.ranks : [];
    const known = [...new Set([...Object.keys(kinds), ...Object.keys(cx)])].filter(k => kinds[k] || (cx[k] && cx[k][0] > 0));
    if (known.length) {
      bag.appendChild(title('Codex'));
      for (const k of known) {
        const [kills = 0, claimed = 0] = Array.isArray(cx[k]) ? cx[k] : [];
        const reached = ranks.filter(n => kills >= n).length, next = ranks[reached], from = reached ? ranks[reached - 1] : 0;
        const row = el('div', 'skill');
        const bar = el('i', 'bar'); bar.style.setProperty('--k', next ? Math.max(0, Math.min(1, (kills - from) / (next - from))) : 1);
        row.append(el('b', '', (kinds[k] && kinds[k].name) || k.replace(/_/g, ' ')), el('span', '', next ? `${kills} / ${next} · rank ${reached}` : `${kills} · rank ${reached}`), bar);
        bag.appendChild(row);
        if (reached > claimed && rules) {
          const pick = el('div', 'pick');
          pick.appendChild(el('span', '', `Rank ${claimed + 1} reached${(codex.reward || [])[claimed] || codex.bonus ? `: +${(codex.reward || [])[claimed] || codex.bonus} to` : ': choose'}`));
          // (a kind teaches its own skills where the rules name them; the house refuses others)
          for (const s of Array.isArray((kinds[k] || {}).codex) ? kinds[k].codex : Array.isArray(codex.skills) ? codex.skills : []) {
            const name = (rules.skills[s] && rules.skills[s].name) || rules.attrs[s] || s;
            const b = el('button', '', name);
            b.addEventListener('click', () => net.codex(k, s));
            pick.appendChild(b);
          }
          bag.appendChild(pick);
        }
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
    /** the part of the land one is in (the house's 'zone'): kept in the head line */
    zone(name) { head.textContent = name ? `Character · ${name}` : 'Character'; },
    get open() { return open; },
    toggle() { set(!open); },
    close() { set(false); },
    ready: load,
    /** what a thing is called (rules/items.json); its id made readable until the rules are here or if they do not know it */
    nameOf(id) { return (rules && rules.items[id] && rules.items[id].name) || String(id).replace(/_/g, ' '); },
    /** the lines for the chat log when the house says how a quest stands ({id, s, got}): taken, ready, done, and what one got */
    /** dailies: the day's orders as the house told them last (a guild master's talk, or 'dailies') */
    setDailies(list) { dailies = Array.isArray(list) ? list : null; paint(); },
    /** dailies: what an order pays, in words ({items: [[id, n]], points: {skill: n}, ...} or a text) */
    rewardText(r) {
      if (!r) return '';
      if (typeof r === 'string') return r;
      const out = [];
      for (const e of Array.isArray(r) ? r : (r.items || r.got || [])) if (Array.isArray(e)) out.push(`${e[1] > 1 ? e[1] + ' × ' : ''}${((rules && rules.items && rules.items[e[0]]) || {}).name || String(e[0]).replace(/_/g, ' ')}`);
      for (const [k, v] of Object.entries((!Array.isArray(r) && (r.points || r.skills)) || {})) out.push(`+${v} ${String(k).replace(/_/g, ' ')}`);
      return out.join(', ');
    },
    questLines(m) {
      const out = [], daily = typeof m.id === 'string' && m.id.startsWith('daily:'), name = daily ? 'guild order' : questName(m.id);
      out.push(m.s === 'on' ? `Quest taken: ${name}` : m.s === 'ready' ? `Quest ready: ${name}` : m.s === 'done' ? `Quest done: ${name}` : `Quest: ${name}`);
      const g = m.got && typeof m.got === 'object' ? m.got : null, got = [];
      if (g) {
        for (const id of Array.isArray(g.things) ? g.things : []) got.push(itemName(id));
        for (const x of Array.isArray(g.mat) ? g.mat : []) if (Array.isArray(x)) got.push(`${x[1]} × ${itemName(x[0])}`);
        for (const x of Array.isArray(g.bp) ? g.bp : []) {
          if (!Array.isArray(x)) continue;
          const made = recipes && recipes.recipes && recipes.recipes[x[0]];
          got.push(`Blueprint: ${made ? itemName(made.makes) : readable(x[0])} (QR ${(Number(x[1]) || 0).toFixed(1)})`);
        }
        for (const x of Array.isArray(g.points) ? g.points : []) if (Array.isArray(x)) got.push(`+${x[1]} ${(rules && ((rules.skills[x[0]] && rules.skills[x[0]].name) || rules.attrs[x[0]])) || readable(x[0])}`);
      }
      if (got.length) out.push('You receive: ' + got.join(', '));
      return out;
    },
    /** the runes of the bag, alike ones (kind and rank) together, for a scholar who fuses three into the next rank:
     *  [{id, name, rk, rank, next, n, uid (one of them, not one on the bar if another is free), can, top}] */
    runeGroups() {
      if (!rec || !rules) return [];
      const top = Math.min(5, (runes && runes.rank && Number(runes.rank.max)) || 5), onBar = new Set(Array.isArray(rec.bar) ? rec.bar : []), by = new Map();
      for (const e of rec.bag || []) {
        const it = rules.items[e[1]]; if (!it || !it.rune) continue;
        const rk = Number((e[2] || {}).rk) || 1, key = e[1] + '|' + rk, def = (runes && runes.runes && runes.runes[e[1]]) || {};
        const g = by.get(key) || { id: e[1], name: def.name || it.name, rk, rank: roman(rk), next: roman(rk + 1), n: 0, uid: null, free: false };
        g.n++; if (g.uid === null || (!g.free && !onBar.has(e[0]))) { g.uid = e[0]; g.free = !onBar.has(e[0]); }
        by.set(key, g);
      }
      return [...by.values()].map(g => ({ ...g, top: g.rk >= top, can: g.n >= 3 && g.rk < top })).sort((a, b) => a.name.localeCompare(b.name) || a.rk - b.rk);
    },
    /** one's points in a skill, and what the skill is called */
    skill(k) { return (rec && rec.sk && Number(rec.sk[k])) || 0; },
    skillName(k) { return (rules && rules.skills && rules.skills[k] && rules.skills[k].name) || String(k).replace(/_/g, ' '); },
    /** the house told the book anew */
    set(r) { rec = r; paint(); },
    /** the house said no, and why */
    no(why) { note.textContent = why || ''; clearTimeout(noteTimer); noteTimer = setTimeout(() => { note.textContent = ''; }, 6000); },
  };
}
