// The prototype's screen layer: the values the owner measures with, the quality menu, the one-time proposal.
import { TIERS, TIER_NAMES, storeQuality } from './quality.js';

const LABEL = { low: 'Niedrig', medium: 'Mittel', high: 'Hoch', ultra: 'Ultra' };
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k of Object.keys(attrs)) { if (k === 'text') e.textContent = attrs[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]); else e.setAttribute(k, attrs[k]); }
  for (const kid of kids) e.append(kid);
  return e;
};

export function createHud(root, quality, info) {
  const stats = el('pre', { id: 'stats' });
  const result = el('textarea', { id: 'result', readonly: '', rows: '6' });
  const copy = el('button', { text: 'Werte kopieren', onclick: () => { result.select(); navigator.clipboard && navigator.clipboard.writeText(result.value); } });
  const resultBox = el('div', { id: 'resultBox', hidden: '' }, el('div', { text: 'Ergebnis der letzten Runde' }), result, copy);
  const menuButton = el('button', { text: 'Grafik (G)', onclick: () => toggleMenu() });
  const help = el('div', { id: 'help', text: 'Leertaste: Fahrt anhalten/fortsetzen · angehalten: W A S D gehen, Maus ziehen = umsehen, Umschalt = schnell · R: Messung neu' });
  const panel = el('div', { id: 'panel' }, stats, menuButton, resultBox);
  const menu = buildMenu(quality);
  root.append(panel, help, menu);
  function toggleMenu(show) { menu.hidden = show === undefined ? !menu.hidden : !show; }

  const ring = new Float32Array(1200); let ringN = 0, ringAt = 0;
  let lap = [], worst = 0, warm = 0, shown = 0, startMs = null;
  const pct = (arr, p) => { const s = Float32Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };

  return {
    toggleMenu,
    ready(ms) { startMs = ms; },
    reset() { ringN = 0; ringAt = 0; lap = []; worst = 0; },
    /** Once per frame: the frame's time in ms; stat() gives what was drawn (asked four times a second). */
    frame(ms, now, paused, stat) {
      if (warm < 90) { warm++; return; }                                 // the first frames after loading do not count
      ring[ringAt] = ms; ringAt = (ringAt + 1) % ring.length; ringN = Math.min(ring.length, ringN + 1);
      if (ms > worst) worst = ms;
      if (!paused) lap.push(ms);
      if (now - shown < 250) return;
      shown = now;
      const s = stat();
      const used = ring.subarray(0, ringN);
      let sum = 0; const recent = Math.min(ringN, 120);
      for (let i = 0; i < recent; i++) sum += ring[(ringAt - 1 - i + ring.length) % ring.length];
      stats.textContent =
        `Stufe ${LABEL[quality.tier]}${quality.custom ? ' (angepasst)' : ''} · ${s.width}×${s.height}\n` +
        `Bilder/s ${(1000 / (sum / recent)).toFixed(0)} · schwächstes 1 % ${(1000 / pct(used, 0.99)).toFixed(0)}\n` +
        `längstes Bild ${worst.toFixed(0)} ms · Start ${startMs === null ? '–' : (startMs / 1000).toFixed(1) + ' s'}\n` +
        `Zeichenaufrufe ${s.draws} · Dreiecke ${(s.tris / 1000).toFixed(0)} Tsd.\n` +
        `Bäume ${s.trees} · Runde ${(s.progress * 100).toFixed(0)} %${s.paused ? ' (angehalten)' : ''}\n` +
        info.gpu;
    },
    /** A ride round is complete: its values as text the owner can copy. */
    lapDone(s) {
      if (lap.length < 100) { lap = []; return; }
      const avg = lap.reduce((a, b) => a + b, 0) / lap.length;
      const q = {}; for (const k of Object.keys(TIERS[quality.tier])) q[k] = quality[k];
      result.value = JSON.stringify({
        stufe: quality.tier, angepasst: quality.custom, aufloesung: `${s.width}x${s.height}`, gpu: info.gpu,
        bilder_pro_s: +(1000 / avg).toFixed(1), schwaechstes_1_prozent: +(1000 / pct(lap, 0.99)).toFixed(1),
        laengstes_bild_ms: +Math.max(...lap).toFixed(0), bilder: lap.length, start_s: startMs === null ? null : +(startMs / 1000).toFixed(1),
        zeichenaufrufe: s.draws, dreiecke: s.tris, einstellungen: q,
      });
      resultBox.hidden = false; lap = [];
    },
    /** The one-time proposal after the first start. */
    propose(tier, ms) {
      const box = el('div', { id: 'propose' },
        el('div', { text: `Vorschlag für dieses Gerät: ${LABEL[tier]} (ein Bild brauchte ${ms.toFixed(1)} ms auf ${LABEL[quality.tier]}). Die Stufe wird nie von selbst geändert; du kannst sie jederzeit unter „Grafik“ wählen.` }),
        el('button', { text: `${LABEL[tier]} nehmen`, onclick: () => { storeQuality(tier); location.reload(); } }),
        el('button', { text: `Bei ${LABEL[quality.tier]} bleiben`, onclick: () => { storeQuality(quality.tier); box.remove(); } }));
      root.append(box);
    },
  };
}

function buildMenu(quality) {
  let tier = quality.tier;
  const own = {}; for (const k of Object.keys(TIERS[tier])) own[k] = quality[k];
  const rows = el('div');
  const fields = [
    ['renderScale', 'Auflösung', { min: 0.4, max: 1, step: 0.05 }, (v) => Math.round(v * 100) + ' %'],
    ['lodPx', 'Baumdetail (Fehler in Pixeln, kleiner = feiner)', { min: 1, max: 16, step: 0.5 }, (v) => (+v).toFixed(1)],
    ['impostorAt', 'Bäume als Bild ab', { min: 20, max: 200, step: 5 }, (v) => v + ' m'],
    ['shadows', 'Schatten-Stufen', { min: 0, max: 4, step: 1 }, (v) => (v == 0 ? 'aus' : v)],
    ['shadowDist', 'Schatten-Weite', { min: 20, max: 160, step: 5 }, (v) => v + ' m'],
  ];
  function draw() {
    rows.replaceChildren();
    const tiers = el('div', { class: 'tiers' });
    for (const t of TIER_NAMES) tiers.append(el('button', { class: t === tier ? 'on' : '', text: LABEL[t], onclick: () => { tier = t; Object.assign(own, TIERS[t]); draw(); } }));
    rows.append(tiers);
    for (const [key, label, range, show] of fields) {
      const out = el('span', { text: show(own[key]) });
      const input = el('input', { type: 'range', min: range.min, max: range.max, step: range.step });
      input.value = own[key];
      input.addEventListener('input', () => { own[key] = +input.value; out.textContent = show(own[key]); });
      rows.append(el('label', {}, el('span', { text: label }), input, out));
    }
    const ao = el('input', { type: 'checkbox' }); ao.checked = own.ao; ao.addEventListener('change', () => { own.ao = ao.checked; });
    rows.append(el('label', {}, el('span', { text: 'Umgebungsverdeckung (AO)' }), ao, el('span')));
    const pack = el('select');
    for (const [v, t] of [['small', 'klein'], ['medium', 'mittel'], ['full', 'voll']]) { const o = el('option', { value: v, text: t }); if (own.texturePack === v) o.selected = true; pack.append(o); }
    pack.addEventListener('change', () => { own.texturePack = pack.value; });
    rows.append(el('label', {}, el('span', { text: 'Texturen' }), pack, el('span')));
  }
  draw();
  const apply = el('button', { class: 'apply', text: 'Übernehmen (lädt neu)', onclick: () => {
    if (own.shadows > 0 && !own.shadowSize) { own.shadowSize = 1024; own.shadowDist = own.shadowDist || 45; }
    storeQuality(tier, own); location.reload();
  } });
  const menu = el('div', { id: 'menu', hidden: '' }, el('h2', { text: 'Grafik' }), rows, apply,
    el('p', { text: 'Die Stufe wird nicht automatisch angepasst. Eine Änderung startet die Seite neu.' }));
  return menu;
}
