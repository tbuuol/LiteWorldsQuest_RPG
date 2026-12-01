// Playing with the fingers (phones, tablets): the left thumb walks (a stick appears where it lands), the right
// thumb looks around (player.js reads the touches; here only what one sees), and a few buttons stand in for the
// keys: jump (Space), run (Shift, on/off), talk (E), chat (Enter), look (C). The buttons press the same keys the
// keyboard would, so the rest of the game does not know the difference.

export const TOUCH = matchMedia('(pointer:coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer:fine)').matches);

const press = (code, type = 'keydown') => dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Enter' ? 'Enter' : code, bubbles: true }));

const uiZoom = () => Number(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;

export function createTouch(dom, hud) {
  if (!TOUCH) return null;
  document.body.classList.add('touch');
  // two thumbs at once are a pinch to the browser: it would zoom the page (the interface shrinks to a corner, the
  // canvas is resized every frame). The game's own touches are never the page's.
  const mine = e => !(e.target && e.target.tagName === 'INPUT');
  for (const ev of ['touchstart', 'touchmove']) document.addEventListener(ev, e => {
    if (mine(e) && (e.touches.length > 1 || e.target === dom)) e.preventDefault();
  }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
  // "desktop view" (a tablet browser playing PC): the page is laid out ~980 px wide and shown zoomed out, so the
  // interface would come out small. It is made bigger by as much as the page is zoomed out (hud.css: --ui).
  const vv = window.visualViewport;
  const ui = () => {
    const s = vv ? vv.scale : 1, z = s < 0.95 ? Math.min(3, 1 / s) : 1;
    document.documentElement.style.setProperty('--ui', z.toFixed(3));
  };
  ui(); if (vv) vv.addEventListener('resize', ui); addEventListener('resize', ui); setInterval(ui, 2000);
  const R = 60;   // how far the thumb goes for full speed (player.js: the same 60 px)
  const stick = document.createElement('div'); stick.id = 'stick';
  const knob = document.createElement('div'); knob.className = 'knob'; stick.appendChild(knob);
  hud.appendChild(stick);
  let id = null, ox = 0, oy = 0;
  dom.addEventListener('touchstart', e => {
    for (const t of e.changedTouches) if (id === null && t.clientX < document.documentElement.clientWidth / 2) {
      id = t.identifier; ox = t.clientX; oy = t.clientY;
      const z = uiZoom();   // zoomed: its own px count z times
      stick.style.left = `${ox / z}px`; stick.style.top = `${oy / z}px`; knob.style.transform = ''; stick.classList.add('on');
    }
  }, { passive: true });
  dom.addEventListener('touchmove', e => {
    for (const t of e.changedTouches) if (t.identifier === id) {
      let dx = t.clientX - ox, dy = t.clientY - oy; const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      const z = uiZoom(); knob.style.transform = `translate(${dx / z}px, ${dy / z}px)`;
    }
  }, { passive: true });
  const end = e => { for (const t of e.changedTouches) if (t.identifier === id) { id = null; stick.classList.remove('on'); } };
  dom.addEventListener('touchend', end, { passive: true });
  dom.addEventListener('touchcancel', end, { passive: true });

  const pad = document.createElement('div'); pad.id = 'pad'; hud.appendChild(pad);
  const button = (label, cls) => { const b = document.createElement('button'); b.textContent = label; b.className = cls; pad.appendChild(b); return b; };
  // held: down while the finger is on it
  const jump = button('Jump', 'big jump');
  jump.addEventListener('pointerdown', e => { e.preventDefault(); press('Space'); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) jump.addEventListener(ev, () => press('Space', 'keyup'));
  // on/off
  const run = button('Run', 'run');
  let running = false;
  run.addEventListener('pointerdown', e => {
    e.preventDefault(); running = !running; run.classList.toggle('on', running); press('ShiftLeft', running ? 'keydown' : 'keyup');
  });
  addEventListener('blur', () => { running = false; run.classList.remove('on'); });
  // once (click, so that the chat's keyboard may open: the browser only allows it from a tap)
  const talk = button('Talk', 'talk');
  talk.addEventListener('click', () => { press('KeyE'); press('KeyE', 'keyup'); });
  const chat = button('Chat', 'chat');
  chat.addEventListener('click', () => press('Enter'));
  const look = button('Look', 'look');
  look.addEventListener('click', () => { press('KeyC'); press('KeyC', 'keyup'); });
  for (const b of pad.children) b.addEventListener('contextmenu', e => e.preventDefault());

  return {
    /** the talk button stands out when there is someone to talk to */
    near(on) { talk.classList.toggle('ready', !!on); },
  };
}
