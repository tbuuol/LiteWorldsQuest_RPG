// The own player: first person, mouse and keyboard (and a simple touch layout). Moves at once (prediction) and tells
// the house 15 times a second where it is; if the house disagrees (FIX), the player is put where the house says.

const WALK = 4.0, RUN = 6.8, JUMP = 5.0, GRAVITY = 14, EYE = 1.65, SEND_HZ = 15;
// FLYING, IN THE BETA (the user 2026-11-07, again 2026-12-13: "doppelsprung = flug an, kontakt mit boden = flug aus"):
// jump, then jump again in the air, and one flies: W goes where one looks (up and down too), Space climbs, C sinks,
// Shift faster; touching the ground (or a floor) lands one. As the first beta had it (0c5444d). The house allows it
// for moves flagged 16 (world.rs FLY_*).
const FLY = 32, FLY_FAST = 70, FLY_TOP = 150;
// how far down one can look: not straight down into the own collar (self.js draws the body without its head)
const LOOK_DOWN = 1.3;
// seated: how far the head turns to either side of where the seat faces (not through the own trunk); how far before
// the seat one stands when one is up again (the clips' feet, as the house has it)
const LOOK_SIDE = 1.75, SIT_AHEAD = 0.42;   // (SIT_AHEAD: unless the place's clips say it, sit_ahead)
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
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
  // what one stands on (levels.js: the land, or a floor of a place over or under it); null: no way on
  let standFn = (x, z) => ground.height(x, z);
  const floorAt = (x, z, y) => { const h = standFn(x, z, y); return h === null || h === undefined ? ground.height(x, z) : h; };
  let yaw = 0, pitch = 0, vy = 0, onGround = true, lastSend = 0, lastSent = '', locked = false, typing = false;
  // for the own body (figure.js): 0 stand, 1 walk, 2 run; in the air; act: 2 seated, 10 standing up (else 0), then
  // face: where the seat faces (as a camera's yaw), lift: the seat's height over the clips' seat
  const state = { mode: 0, air: false, act: 0, face: 0, lift: 0 };
  let pace = 1;      // how fast this body goes, by its height (figure.js paceOf)
  let flying = false, spaceHeld = false, onFly = null;   // onFly(true|false): told when one takes off or lands
  // seated: {at: ms when, rising: ms when it began to stand up (0: it sits), down, up: the clips' ms,
  //          to: where the house has it stand already (it made it get up: a villager comes for the seat), else null}
  let seat = null;
  function send(now, flags, at = pos) {
    if (now - lastSend < 1000 / SEND_HZ) return;
    const key = `${at.x.toFixed(2)},${at.y.toFixed(2)},${at.z.toFixed(2)},${yaw.toFixed(3)},${pitch.toFixed(3)},${flags}`;
    if (key !== lastSent || now - lastSend > 1000) {
      net.move(at.x, at.y, at.z, yaw, pitch, flags);
      lastSent = key; lastSend = now;
    }
  }
  /** up from the seat: the house lets one go when the body is up ('stood') */
  function stand(now = performance.now()) {
    if (!seat || seat.rising) return;
    seat.rising = now; state.act = 10; net.stand();
  }
  function unseat(x, y, z) {
    seat = null; state.act = 0; state.lift = 0;
    pos.x = x; pos.y = y; pos.z = z; vy = 0; onGround = true;
  }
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
    if (seat) {
      // seated (or standing up): one stays where the seat is and looks about; a step or a jump means "up"
      yaw = state.face + Math.max(-LOOK_SIDE, Math.min(LOOK_SIDE, wrap(yaw - state.face)));
      if ((len > 0.05 || keys.Space) && now - seat.at > seat.down) stand(now);
      state.mode = 0; state.air = false; vy = 0; onGround = true;
      const to = seat.to;
      if (to && now - seat.rising > seat.up) unseat(to.x, to.y, to.z);   // up: there the house has it already
      else if (seat.rising && now - seat.rising > seat.up + 1500) {
        // (a house that never answers: up where the clip ends)
        const x = pos.x - Math.sin(state.face) * seat.ahead, z = pos.z - Math.cos(state.face) * seat.ahead;
        unseat(x, floorAt(x, z, pos.y), z);
      }
      camera.position.set(pos.x, pos.y + EYE, pos.z);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      send(now, 0, to || pos);
      return false;
    }
    let moving = false;
    const spaceNow = !!keys.Space, spacePressed = spaceNow && !spaceHeld; spaceHeld = spaceNow;
    if (spacePressed && !onGround && !flying) { flying = true; if (onFly) onFly(true); }
    if (flying) {
      // where one looks, at the flying speed; no gravity; nothing to stand on is no reason to stop (one is in the air)
      const fs = (keys.ShiftLeft || keys.ShiftRight ? FLY_FAST : FLY) * Math.min(1, len) / Math.max(len, 1e-6);
      const s = Math.sin(yaw), c = Math.cos(yaw), cp = Math.cos(pitch);
      if (len > 0.05) {
        const nx = pos.x + (fx * c + fz * s * cp) * fs * dt, nz = pos.z + (-fx * s + fz * c * cp) * fs * dt;
        if (ground.inside(nx, nz)) { pos.x = nx; pos.z = nz; moving = true; }
        if (collideFn) { const [cx, cz] = collideFn(solids, pos.x, pos.z, pos.y); pos.x = cx; pos.z = cz; }
      }
      const climb = (keys.ShiftLeft || keys.ShiftRight ? FLY_FAST : FLY) * 0.6;
      vy = (len > 0.05 ? -fz * Math.sin(pitch) * fs : 0) + (spaceNow ? climb : 0) - (keys.KeyC ? climb : 0);
      pos.y = Math.min(pos.y + vy * dt, ground.height(pos.x, pos.z) + FLY_TOP);
      const floor = floorAt(pos.x, pos.z, pos.y);
      if (pos.y <= floor) { pos.y = floor; vy = 0; onGround = true; flying = false; if (onFly) onFly(false); }
      else onGround = false;
      state.mode = 0; state.air = !onGround;
      camera.position.set(pos.x, pos.y + EYE, pos.z);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      send(now, (flying ? 16 : 0) | (onGround ? 0 : 8));
      return moving;
    }
    if (len > 0.05) {
      const sp = paceFor(fx, fz, run) * pace * Math.min(1, len) / len;
      const s = Math.sin(yaw), c = Math.cos(yaw);
      const nx = pos.x + (fx * c + fz * s) * sp * dt, nz = pos.z + (-fx * s + fz * c) * sp * dt;
      const ox = pos.x, oz = pos.z;
      if (ground.inside(nx, nz)) { pos.x = nx; pos.z = nz; moving = true; }
      if (collideFn) { const [cx, cz] = collideFn(solids, pos.x, pos.z, pos.y); pos.x = cx; pos.z = cz; }
      // nothing to stand on there within a step's height (below the land: the earth itself is in the way): along
      // one axis alone if that goes, else not at all
      if (standFn(pos.x, pos.z, pos.y) === null) {
        if (standFn(pos.x, oz, pos.y) !== null) pos.z = oz; else if (standFn(ox, pos.z, pos.y) !== null) pos.x = ox; else { pos.x = ox; pos.z = oz; moving = false; }
      }
    }
    if (keys.Space && onGround) { vy = JUMP; onGround = false; }
    const floor = floorAt(pos.x, pos.z, pos.y);
    vy -= GRAVITY * dt;
    pos.y += vy * dt;
    if (pos.y <= floor) { pos.y = floor; vy = 0; onGround = true; }
    else if (onGround && pos.y - floor < 0.6 && vy <= 0) pos.y = floor; // walking down a slope stays on it
    else onGround = false;

    state.mode = moving ? (run ? 2 : 1) : 0; state.air = !onGround;
    camera.position.set(pos.x, pos.y + EYE, pos.z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');

    send(now, (run ? 1 : 0) | (onGround ? 0 : 8));
    return moving;
  }

  return {
    pos,
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    state,
    place(x, y, z, yw, pt) { pos.x = x; pos.y = y; pos.z = z; if (yw !== undefined) yaw = yw; if (pt !== undefined) pitch = pt; vy = 0; if (flying) { flying = false; if (onFly) onFly(false); } },
    fix(x, y, z) { pos.x = x; pos.y = y; pos.z = z; vy = 0; },
    setSolids(s, fn) { solids = s; collideFn = fn; },
    /** what one stands on: fn(x, z, y) -> the height, or null where there is nothing within a step (levels.js) */
    setStand(fn) { standFn = fn; },
    /** how fast this body goes for its height (1: the standard body) */
    setPace(p) { pace = p > 0 ? p : 1; },
    /** the house seated one ('seat' {x, y, z, yaw}); down, up: how long sitting down and standing up take (s) */
    sit(m, down = 1.6, up = 1.6, ahead = SIT_AHEAD) {
      pos.x = m.x; pos.y = m.y; pos.z = m.z; vy = 0; onGround = true;
      yaw = state.face = m.yaw;
      state.act = 2; state.lift = m.y - floorAt(m.x, m.z, m.y + 0.3);
      seat = { at: performance.now(), rising: 0, down: (down || 1.6) * 1000, up: (up || 1.6) * 1000, ahead, to: null };
    },
    /** up from the seat (as a step does) */
    stand() { stand(); },
    /** the house let one go ('stood' {x, y, z}): one stands there */
    stood(m) {
      if (!seat) { pos.x = m.x; pos.y = m.y; pos.z = m.z; vy = 0; }
      else if (seat.rising) unseat(m.x, m.y, m.z);
      // not asked for (the house made one get up): the body gets up now, then one stands there
      else { seat.rising = performance.now(); seat.to = { x: m.x, y: m.y, z: m.z }; state.act = 10; }
    },
    get seated() { return !!seat; },
    get flying() { return flying; },
    /** fn(true) when one takes off, fn(false) when one lands */
    setOnFly(fn) { onFly = fn; },
    setTyping(t) { typing = t; if (t) for (const k in keys) keys[k] = false; },
    update,
  };
}
