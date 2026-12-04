// The own player: first person, mouse and keyboard (and a simple touch layout). Moves at once (prediction) and tells
// the house 15 times a second where it is; if the house disagrees (FIX), the player is put where the house says.

const WALK = 4.0, RUN = 6.8, JUMP = 5.0, GRAVITY = 14, EYE = 1.65, SEND_HZ = 15;
// how far down one can look: not straight down into the own collar (self.js draws the body without its head)
const LOOK_DOWN = 1.3;
// How fast by where one goes, of what the legs do there (figure.js): straight ahead WALK / RUN; ahead at a slant
// (45 degrees) DIAG of that, the lower body turned into the way; straight sideways the cross step, SIDE_WALK /
// SIDE_RUN; backwards BACK_WALK / BACK_RUN, and back at a slant between that and sideways.
const DIAG = 0.9, SIDE_WALK = 0.75, SIDE_RUN = 1.7, BACK_WALK = 1.0, BACK_RUN = 2.2;
function paceFor(fx, fz, run) {
  const a = Math.atan2(Math.abs(fx), Math.abs(fz)) / (Math.PI / 4);   // 0 ahead or back, 1 at a slant, 2 sideways
  const side = run ? SIDE_RUN : SIDE_WALK, back = fz > 0;
  const ahead = back ? (run ? BACK_RUN : BACK_WALK) : (run ? RUN : WALK), slant = back ? (ahead + side) / 2 : ahead * DIAG;
  return a <= 1 ? ahead + (slant - ahead) * a : slant + (side - slant) * (a - 1);
}

export function createPlayer(camera, dom, ground, net) {
  const pos = { x: 0, y: 0, z: 0 }, keys = {};
  let solids = [], collideFn = null;
  let yaw = 0, pitch = 0, vy = 0, onGround = true, lastSend = 0, lastSent = '', locked = false, typing = false;
  const state = { mode: 0, air: false };   // for the own body (figure.js): 0 stand, 1 walk, 2 run; in the air
  const touch = { move: null, look: null, mx: 0, mz: 0 };

  addEventListener('keydown', e => { if (!typing) keys[e.code] = true; });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  dom.addEventListener('click', () => { if (!locked && !typing && matchMedia('(pointer:fine)').matches) {
    // the browser may refuse (the window not in front yet, or Esc pressed a moment ago): no error, the next click asks again
    const asked = dom.requestPointerLock(); if (asked && asked.catch) asked.catch(() => {});
  } });
  document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === dom; });
  addEventListener('mousemove', e => {
    if (!locked) return;
    yaw -= e.movementX * 0.0022;
    pitch = Math.max(-LOOK_DOWN, Math.min(1.45, pitch - e.movementY * 0.0022));
  });
  // touch: left half moves, right half looks
  dom.addEventListener('touchstart', e => {
    for (const t of e.changedTouches) {
      if (t.clientX < document.documentElement.clientWidth / 2 && !touch.move) touch.move = { id: t.identifier, x: t.clientX, y: t.clientY };
      else if (!touch.look) touch.look = { id: t.identifier, x: t.clientX, y: t.clientY };
    }
  }, { passive: true });
  dom.addEventListener('touchmove', e => {
    for (const t of e.changedTouches) {
      if (touch.move && t.identifier === touch.move.id) {
        touch.mx = Math.max(-1, Math.min(1, (t.clientX - touch.move.x) / 60));
        touch.mz = Math.max(-1, Math.min(1, (t.clientY - touch.move.y) / 60));
      } else if (touch.look && t.identifier === touch.look.id) {
        yaw -= (t.clientX - touch.look.x) * 0.005;
        pitch = Math.max(-LOOK_DOWN, Math.min(1.45, pitch - (t.clientY - touch.look.y) * 0.005));
        touch.look.x = t.clientX; touch.look.y = t.clientY;
      }
    }
  }, { passive: true });
  dom.addEventListener('touchend', e => {
    for (const t of e.changedTouches) {
      if (touch.move && t.identifier === touch.move.id) { touch.move = null; touch.mx = touch.mz = 0; }
      if (touch.look && t.identifier === touch.look.id) touch.look = null;
    }
  }, { passive: true });

  function update(dt, now) {
    let fx = 0, fz = 0;
    if (keys.KeyW || keys.ArrowUp) fz -= 1;
    if (keys.KeyS || keys.ArrowDown) fz += 1;
    if (keys.KeyA || keys.ArrowLeft) fx -= 1;
    if (keys.KeyD || keys.ArrowRight) fx += 1;
    fx += touch.mx; fz += touch.mz;
    const len = Math.hypot(fx, fz), run = keys.ShiftLeft || keys.ShiftRight || len > 1.6;
    let moving = false;
    if (len > 0.05) {
      const sp = paceFor(fx, fz, run) * Math.min(1, len) / len;
      const s = Math.sin(yaw), c = Math.cos(yaw);
      const nx = pos.x + (fx * c + fz * s) * sp * dt, nz = pos.z + (-fx * s + fz * c) * sp * dt;
      if (ground.inside(nx, nz)) { pos.x = nx; pos.z = nz; moving = true; }
      if (collideFn) { const [cx, cz] = collideFn(solids, pos.x, pos.z); pos.x = cx; pos.z = cz; }
    }
    if (keys.Space && onGround) { vy = JUMP; onGround = false; }
    const floor = ground.height(pos.x, pos.z);
    vy -= GRAVITY * dt;
    pos.y += vy * dt;
    if (pos.y <= floor) { pos.y = floor; vy = 0; onGround = true; }
    else if (onGround && pos.y - floor < 0.6 && vy <= 0) pos.y = floor; // walking down a slope stays on it
    else onGround = false;

    state.mode = moving ? (run ? 2 : 1) : 0; state.air = !onGround;
    camera.position.set(pos.x, pos.y + EYE, pos.z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');

    if (now - lastSend >= 1000 / SEND_HZ) {
      const flags = (run ? 1 : 0) | (onGround ? 0 : 8);
      const key = `${pos.x.toFixed(2)},${pos.y.toFixed(2)},${pos.z.toFixed(2)},${yaw.toFixed(3)},${pitch.toFixed(3)},${flags}`;
      if (key !== lastSent || now - lastSend > 1000) {
        net.move(pos.x, pos.y, pos.z, yaw, pitch, flags);
        lastSent = key; lastSend = now;
      }
    }
    return moving;
  }

  return {
    pos,
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    state,
    place(x, y, z, yw, pt) { pos.x = x; pos.y = y; pos.z = z; if (yw !== undefined) yaw = yw; if (pt !== undefined) pitch = pt; vy = 0; },
    fix(x, y, z) { pos.x = x; pos.y = y; pos.z = z; vy = 0; },
    setSolids(s, fn) { solids = s; collideFn = fn; },
    setTyping(t) { typing = t; if (t) for (const k in keys) keys[k] = false; },
    update,
  };
}
