// A conversation with a villager: the house speaks for it ({t: 'talk', id, name, text, options}) and offers what one
// may answer; this shows it at the bottom of the view (the middle stays free) and sends the choice ({t: 'choose', id,
// k}). A new 'talk' of the same villager replaces what is shown; one without options ends the conversation. Escape (or
// Leave) says 'bye'. The house decides everything said and given (quests: rules/quests.json).
// With a rune scholar (a villager whose place says it fuses) the panel also lists the runes of the bag, alike ones
// together: three alike below the highest rank can be fused into one of the next ({t: 'fuse', with, uid}); the house
// does it and tells the book anew. Such a one is spoken with even if it has nothing else to say.

import { townPlan } from './city.js';   // town plan

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function createTalk({ net, touch = false, onOpen, onClose, fuse = null, daily = null }) {   // dailies: daily = {go(id, what), reward(r) -> text}
  const panel = el('div'); panel.id = 'talk';
  const name = el('div', 'head'), text = el('div', 'text'), opts = el('div', 'opts');
  const leave = el('button', 'leave', touch ? 'Leave' : 'Leave (Esc)');
  const runes = el('div', 'fuse');   // a scholar's: the runes one has, and what can be fused
  const orders = el('div', 'orders');   // dailies: a guild master's: the day's orders
  panel.append(name, text, opts, runes, orders, leave);
  document.body.appendChild(panel);
  const plan = townPlan(panel, touch);   // town plan: the clerk's (city.js)

  let open = false, who = null, keys = [], byeAt = 0, byeTo = null;
  // dailies: the guild's orders of the day as the house tells them ([{id, text, p, n, taken, done, claimed, reward}]):
  // each with how far it is, what it pays, and Take / Claim ({t: 'daily', id, do}); the house answers with the list anew
  let dailies = null;
  function paintOrders() {
    orders.replaceChildren();
    const on = open && Array.isArray(dailies);
    orders.classList.toggle('on', !!on);
    if (!on) return;
    orders.appendChild(el('div', 'sub', 'Guild orders'));
    if (!dailies.length) { orders.appendChild(el('div', 'none', 'No orders today.')); return; }
    for (const d of dailies) {
      if (!d || d.id == null) continue;
      const row = el('div', 'row' + (d.claimed ? ' claimed' : '')), n = Math.max(1, Number(d.n) || 1), p = Math.max(0, Math.min(n, Number(d.p) || 0));
      const what = el('span', 'what'); what.append(el('b', '', String(d.text || d.id)));
      const pay = daily && daily.reward ? daily.reward(d.reward) : '';
      what.append(el('i', '', (d.taken || d.done || d.claimed ? `${p} / ${n}` : `0 / ${n}`) + (pay ? ' · ' + pay : '')));
      row.appendChild(what);
      if (d.claimed) row.appendChild(el('i', 'state', 'done'));
      else if (d.done) { const b = el('button', 'opt go', 'Claim'); b.addEventListener('click', () => daily && daily.go(d.id, 'claim')); row.appendChild(b); }
      else if (d.taken) row.appendChild(el('i', 'state', 'taken'));
      else { const b = el('button', 'opt go', 'Take'); b.addEventListener('click', () => daily && daily.go(d.id, 'take')); row.appendChild(b); }
      orders.appendChild(row);
    }
  }
  /** the runes of the bag, with a scholar: [{name, rank (I..V), n, uid, can}] alike ones together */
  function paintRunes() {
    runes.replaceChildren();
    const on = open && who !== null && fuse && fuse.is(who);
    runes.classList.toggle('on', !!on);
    if (!on) return;
    runes.appendChild(el('div', 'sub', 'Fuse runes'));
    const groups = fuse.groups();
    if (!groups.length) { runes.appendChild(el('div', 'none', 'You carry no rune. Runes are won from the mighty alone.')); return; }
    for (const g of groups) {
      const row = el('div', 'row');
      row.append(el('span', '', `${g.name} ${g.rank} × ${g.n}`));
      if (g.can) { const b = el('button', 'opt go', `Fuse three into ${g.next}`); b.addEventListener('click', () => fuse.go(who, g.uid)); row.appendChild(b); }
      else row.appendChild(el('i', '', g.top ? 'highest rank' : `${3 - g.n} more alike`));
      runes.appendChild(row);
    }
  }
  function shut(say) {
    if (!open) return;
    if (say && who !== null) { net.choose(who, 'bye'); byeAt = performance.now(); byeTo = who; }
    plan.offer(false);   // town plan
    open = false; who = null; keys = []; panel.classList.remove('on'); runes.replaceChildren(); runes.classList.remove('on');
    dailies = null; orders.replaceChildren(); orders.classList.remove('on');   // dailies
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
      const scholar = !!fuse && fuse.is(m.id);
      // (the house's last word after one took leave does not open the scholar's panel again)
      const clerk = !!m.plots;   // town plan: the one who keeps it is spoken with even with nothing else to say
      const master = Array.isArray(m.dailies);   // dailies: so is the guild master
      if (!list.length && !((scholar || clerk || master) && !(byeTo === m.id && performance.now() - byeAt < 2500))) { if (open && who === m.id) shut(false); return false; }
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
      paintRunes();
      plan.offer(clerk);   // town plan
      dailies = master ? m.dailies : null; paintOrders();   // dailies
      return true;
    },
    /** the book was told anew (a rune fused, won, lost): the scholar's list as it is now */
    refresh() { if (open) paintRunes(); },
    /** dailies: the house told the day's orders anew (one taken, one claimed): the open panel shows them as they are */
    dailies(list) { if (open && Array.isArray(dailies) && Array.isArray(list)) { dailies = list; paintOrders(); } },
    /** key 1 to 9: that answer */
    digit(n) { if (open && n >= 1 && n <= keys.length) choose(keys[n - 1]); },
    /** Escape: say goodbye and go */
    leave() { shut(true); },
    /** shut without a word (one fell, the villager went) */
    close() { shut(false); },
  };
}
