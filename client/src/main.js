// LiteWorldsQuest beta, the client: draws what the house says, sends what the player does. Decides nothing.
//   ?ws=<url>   the house (default: /lwq/ws on this site)       ?as=<name>  only for a house in dev mode
//   ?q=0..4     fix the quality level                              ?content=<url>  the content modules
//   ?aurora=0..1  force the northern lights   ?weather=0..6  hold the weather (clear .. storm)
//   ?time=0..24 hold the hour of the day   ?day=0..363 the day of the year   ?timescale=n  the clock n times faster

import * as THREE from 'three';
import { connect } from './net.js';
import { loadGround } from './ground.js';
import { loadFlora } from './flora.js';
import { createGrass } from './grass.js';
import { loadClutter } from './clutter.js';
import { createHerbs } from './herbs.js';
import { createFar } from './far.js';
import { createMirror } from './mirror.js';
import { createBudget } from './budget.js';
import { GROUND_REACH } from './ground.js';
import { loadPlaces, collide } from './places.js';
import { createSky } from './sky.js';
import { createPlayer } from './player.js';
import { createRemotes } from './remotes.js';
import { createThings } from './things.js';
import { houseKeepsThings } from './figure.js';
import { createSelf } from './self.js';
import { openCreator } from './creator.js';
import { createBoot } from './boot.js';
import { createQuality, firstLevel, LEVELS } from './quality.js';
import { createMenu } from './menu.js';
import { createBook } from './book.js';
import { createGrade } from './grade.js';
import { setCanopy, moodFrame, canopyU } from './mood.js';
import { createWater } from './water.js';
import { wind } from './wind.js';
import { setClock, worldTime } from './clock.js';
import { setWeather } from './weather.js';
import { createRain } from './rain.js';
import { createAudio } from './audio.js';
import { TOUCH, createTouch } from './touch.js';

const Q = new URLSearchParams(location.search);
const $ = s => document.querySelector(s);
const boot = createBoot($('#boot'));   // the curtain while the world is made (boot.js)
// each step of the start is timed (LWQ.startTimes() tells them: which step a slow start is spent in)
const startLog = [], warmDts = [];
const say = t => { startLog.push([t, performance.now()]); boot.say(t); };
// the size the game has on the page: the box it sits in (not innerWidth: a zoomed-out mobile page reports a bigger
// window, a canvas made that big makes the page zoom out further, and so on)
const VW = () => document.getElementById('view').clientWidth || innerWidth, VH = () => document.getElementById('view').clientHeight || innerHeight;
const CONTENT = Q.get('content') || new URL('../content', location.href).href.replace(/\/$/, '');

// what went wrong, on the screen (a phone has no console to look at): a panel on top, tap to close it
let gpuInfo = '', lostCheck = () => false, errCount = 0;
const seen = new Map();   // the same message again only counts up
function oops(text) {
  errCount++;
  let el = document.getElementById('oops');
  if (!el) {
    el = document.createElement('div'); el.id = 'oops';
    el.addEventListener('click', () => { el.remove(); seen.clear(); });
    document.body.appendChild(el);
  }
  text = String(text).replace(/\s+\n/g, '\n').slice(0, 1200);
  if (lostCheck()) text += '  [context lost]';
  const key = text.slice(0, 160);
  if (seen.has(key)) { const s = seen.get(key); s.n++; s.d.dataset.n = `×${s.n}`; s.d.textContent = `${s.n}× ${s.text}`; return; }
  if (el.childElementCount >= 12) return;
  const d = document.createElement('div'); d.textContent = text; el.appendChild(d);
  seen.set(key, { n: 1, d, text });
  if (gpuInfo && !el.dataset.gpu) { el.dataset.gpu = 1; const g = document.createElement('div'); g.className = 'gpu'; g.textContent = gpuInfo; el.appendChild(g); }
}
addEventListener('error', e => oops(`Error: ${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
addEventListener('unhandledrejection', e => oops(`Error: ${e.reason && e.reason.message || e.reason}`));
{ const ce = console.error.bind(console); console.error = (...a) => { ce(...a); oops(a.map(x => x && x.message || String(x)).join(' ')); }; }

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: !TOUCH, powerPreference: 'high-performance' });
  renderer.setSize(VW(), VH(), false);   // false: the canvas keeps its CSS size (100 %), never a pixel width of its own
  $('#view').appendChild(renderer.domElement);
  {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpuInfo = `GPU: ${ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)} · fragment uniforms ${gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)} · vertex uniforms ${gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)} · varyings ${gl.getParameter(gl.MAX_VARYING_VECTORS)} · texture ${gl.getParameter(gl.MAX_TEXTURE_SIZE)} · ${innerWidth}×${innerHeight} @${devicePixelRatio}`;
    renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); oops('The graphics gave up (WebGL context lost): probably out of graphics memory.'); });
    renderer.domElement.addEventListener('webglcontextrestored', () => oops('The graphics came back (context restored).'));
    // three reports shader errors itself (material type, the lines at fault) through console.error, shown by oops
    lostCheck = () => gl.isContextLost();
    // a test before anything is loaded: can this device build a transparent shader at all (with a fresh, empty GPU)?
    const ps = new THREE.Scene(), pc = new THREE.PerspectiveCamera(60, 1, 0.1, 10);
    const tm = new THREE.ShaderMaterial({ name: 'probe-transparent', transparent: true, depthWrite: false,
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0, 0.5, 0.2, 0.5); }' });
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), tm); pm.position.z = -2; ps.add(pm);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ name: 'probe-sprite', blending: THREE.AdditiveBlending, depthWrite: false })); sp.position.z = -3; ps.add(sp);
    const before = errCount;
    renderer.render(ps, pc);
    if (errCount === before) gpuInfo += ' · probe at start: transparent OK'; else oops('Probe at start (nothing loaded yet): transparent FAILED');
    tm.dispose(); sp.material.dispose(); pm.geometry.dispose();
  }
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, (VW() / VH()) || 1, 0.1, 3000);

  if (Q.has('time')) setClock({ hour: Number(Q.get('time')) });
  if (Q.has('day')) setClock({ day: Number(Q.get('day')) });
  if (Q.has('timescale')) setClock({ speed: Number(Q.get('timescale')) });
  say('Lighting the sky…');
  const sky = await createSky(scene, renderer, CONTENT);
  if (Q.has('aurora')) sky.setAurora(Number(Q.get('aurora')));
  if (Q.has('weather')) setWeather(Number(Q.get('weather')));
  const grade = createGrade(renderer, scene, camera);
  const budget = createBudget(renderer);   // what a picture costs, against the level's limit
  let rays = 0, shadowEvery = 1, frameNo = 0;
  const ground = await loadGround(CONTENT, say);
  scene.add(ground.group);
  say('Growing the forest…');
  const qStart = { start: TOUCH ? 0 : 2, forced: Q.has('q') ? Number(Q.get('q')) : null };   // phones and tablets: light, no shadows
  const flora = await loadFlora(CONTENT, ground, scene, renderer, say, { small: firstLevel(qStart) <= 1 });
  const far = createFar(ground, flora, scene);   // the land beyond the ground tiles, out to the horizon
  sky.onShadowPass(() => flora.shadowPass(true));   // the trees' shadow throwers: in the shadow picture only
  setCanopy(flora.canopy, flora.canopyExtent);   // the crowns' shade on the forest floor (mood.js)
  const grass = createGrass(ground, scene);
  const clutter = await loadClutter(CONTENT, ground, scene, say, flora);
  say('Sowing the herbs…');
  const herbs = createHerbs(ground, flora, clutter, scene);   // the herbs among the grass (a trial: around Blockshire)
  const water = createWater(ground, sky, scene);
  const mirror = createMirror(renderer, scene, camera, ground);   // the world in the water (from 'good' up)
  water.setMirror(mirror);
  const rain = createRain(scene, renderer);
  const audio = createAudio();
  const places = await loadPlaces(CONTENT, ground, scene, say);
  places.setRenderer(renderer);   // the fire's sparks and smoke: how big a point is on this screen
  grass.setMask(places.mask);
  clutter.setMask(places.mask); herbs.setMask(places.mask);   // no ferns or dead wood inside houses
  const remotes = createRemotes(scene, camera, $('#hud'), CONTENT, ground, places);
  const things = createThings(scene);   // what lies where someone set it down (the house says)
  things.onHand((kind, x, z, put) => remotes.handover(kind, x, z, put));
  remotes.people(places.npcs);   // the villagers as their places describe them
  remotes.onCrank(a => places.crank(a));
  const own = createSelf(scene, CONTENT, camera);   // the own body; the camera rides its eyes

  const quality = createQuality((L, lvl) => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, L.dprMax || 1) * L.scale);
    renderer.setSize(VW(), VH(), false);
    grade.setPixelRatio(renderer.getPixelRatio()); grade.setSize(VW(), VH()); grade.setOn(L.grade !== false);
    rays = L.rays || 0;
    sky.setShadows(L.shadows, renderer);
    sky.setFog(L.fog);
    // the ground's own tiles reach as far as they are finer than the far land's sheet (far.js, every 16 m): beyond
    // GROUND_REACH a tile was 32 triangles and a draw call of its own, the sheet draws the same land in one
    const groundView = Math.min(L.view, GROUND_REACH);
    ground.setViewDist(groundView);
    ground.setDetail(L.detail);
    ground.setSoft(L.soft || 1);
    far.configure(groundView, L.trees);
    camera.far = 6000; camera.updateProjectionMatrix();   // the far land reaches the horizon; the haze ends the view, not the camera
    flora.configure({ shadowReach: L.shadows > 0 ? sky.shadowReach : 0, near: L.near, dist: L.trees, density: L.density, shadows: L.shadows > 0, leafShadows: L.shadows >= 2048, edge: L.edge, around: L.around });
    shadowEvery = L.shadowEvery || 1;
    canopyU.uLeafShadow.value = L.shadows >= 2048 ? 1 : 0;   // real leaf shadows near the player: the crowns' shade only beyond them
    grass.configure(L.grass);
    clutter.configure(L.clutter); herbs.configure(L.clutter);
    rain.configure([0.35, 0.5, 0.7, 0.85, 1][lvl] ?? 0.7);
    mirror.setOn(lvl >= 2);
  }, { ...qStart, most: TOUCH ? 1 : LEVELS.length - 1,
       onPropose: (to, fps, from) => menu.propose(to, from) });
  // the graphics menu (G): the player chooses the level; while it is open the keys do not walk
  const menu = createMenu({ quality, levels: LEVELS, touch: TOUCH,
    blocked: () => !player || book.open || $('#chat').style.display === 'block' || !!document.getElementById('creator'),
    onOpen: () => { player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); },
    onClose: () => player.setTyping(false) });

  // the player's book (I or Tab): worn, bag, skills (book.js); while it is open the keys do not walk
  let myBook = null;
  const book = createBook({ contentBase: CONTENT, net: { wear: uid => net.wear(uid), unwear: slot => net.unwear(slot) }, touch: TOUCH,
    blocked: () => !player || !myBook || menu.open || $('#chat').style.display === 'block' || !!document.getElementById('creator'),
    onOpen: () => { player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); },
    onClose: () => player.setTyping(false) });

  // a tab opened in the background (phones) starts with a window of 0 x 0 and may not say when it grows: look each frame
  let sizeW = -1, sizeH = -1, sizeNext = '', sizeSince = 0;   // -1: fit at the first frame (the camera may have been made with 0 / 0 = NaN aspect)
  const fit = () => { sizeW = VW(); sizeH = VH(); if (!sizeW || !sizeH) return; camera.aspect = sizeW / sizeH; camera.updateProjectionMatrix(); renderer.setSize(sizeW, sizeH, false); grade.setSize(sizeW, sizeH); };
  addEventListener('resize', fit);

  // the house
  say('Knocking at the house…');
  const wsUrl = Q.get('ws') || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/lwq/ws`;
  const url = Q.has('as') ? `${wsUrl}?as=${encodeURIComponent(Q.get('as'))}` : wsUrl;
  let me = null, player = null, closed = null, myLook = null;
  const chatlog = $('#chatlog');
  const line = (who, text, npc) => {
    const d = document.createElement('div');
    d.innerHTML = who ? `<b></b> ` : '';
    if (who) d.querySelector('b').textContent = npc ? who + ':' : '@' + who;
    d.appendChild(document.createTextNode(text));
    chatlog.appendChild(d);
    while (chatlog.children.length > 12) chatlog.firstChild.remove();
  };
  const net = connect(url, {
    welcome(m) {
      me = m;
      remotes.setHz(m.hz);
      player.place(m.pos[0], m.pos[1], m.pos[2], m.yaw);
      places.setDoors(m.doors || {}, true);   // the doors as they stand now
      places.setSwitches(m.switches || {});    // the candles too
      // what lies about; a house that knows of no things leaves the laying down to the figures (as before)
      houseKeepsThings(Array.isArray(m.things));
      things.set(m.things || []);
      myLook = m.look || null;
      own.set(m.id, myLook);
      own.hold(m.hold);
      $('#who').textContent = m.tag ? '@' + m.tag : 'guest';
      line(null, TOUCH ? 'Welcome to LiteWorldsQuest. Left thumb to walk, right thumb to look around, the buttons to jump, run, talk to villagers and chat, 🎒 for your character.'
        : 'Welcome to LiteWorldsQuest. WASD to walk, Shift to run, Space to jump, Enter to chat, E to speak to villagers and open doors, I for your character, M for sound on/off.');
    },
    spawn(m) { remotes.spawn(m); },
    despawn(m) { remotes.despawn(m); },
    // the own book (what is worn, owned, learnt), told anew whenever it changes; 'no': the house refused, and why
    rec(m) { myBook = m.rec; book.set(m.rec); },
    no(m) { book.no(m.why); },
    hold(m) { if (me && m.id === me.id) own.hold(m.hold); else remotes.setHold(m.id, m.hold); },
    look(m) { if (me && m.id === me.id) { myLook = m.look; own.set(me.id, m.look); } else remotes.setLook(m.id, m.look); },
    snap(tick, list) { remotes.snap(list, tick); },
    fix(seq, x, y, z) { player.fix(x, y, z); },
    say(m) {
      line(m.from, m.text, !!m.npc);
      if (!m.npc) return;
      remotes.talking(m.npc);
      // its voice, if it has one; it gestures as long as it speaks
      const file = remotes.voiceFile(m.npc, m.text);
      if (file) audio.say(file).then(s => { if (s) remotes.talking(m.npc, s * 1000 + 300); });
    },
    door(m) { places.setDoors({ [m.id]: m.open }); },
    switch(m) { places.setSwitches({ [m.id]: m.on }); },
    thing(m) { things.thing(m); },
    unthing(m) { things.unthing(m); },
    // the house seated the player (it asked: sit) / let it go again (it asked: stand)
    seat(m) { player.sit(m, places.clips.sit_down, places.clips.stand_up, places.clips.sit_ahead); },
    stood(m) { player.stood(m); },
    close(why) { closed = why; },
  });
  player = createPlayer(camera, renderer.domElement, ground, net);
  player.setSolids(places.solids, (solids, x, z) => things.collide(...collide(solids, x, z)));
  const touch = createTouch(renderer.domElement, $('#hud'));   // phones and tablets (touch.js)

  // chat
  const chat = $('#chat'), hint = $('#hint');
  // how one looks: chosen on first entering, changed with C (creator.js; the house keeps it)
  // (the clothes are chosen there once: after that they are things of the book)
  const creator = () => openCreator({ contentBase: CONTENT, id: me.id, look: myLook, player, clothes: !myLook,
    onDone: rec => { myLook = rec; net.look(rec); own.set(me.id, rec); } });
  let near = null;   // the villager one could talk to now, or the door one could open or shut (near.door)
  addEventListener('keydown', e => {
    if ((e.code === 'Enter' || e.key === 'Enter') && !menu.open && !book.open) {   // an on-screen keyboard often sends no code
      if (chat.style.display === 'block') {
        if (chat.value.trim()) net.say(chat.value.trim());
        chat.value = ''; chat.style.display = 'none'; player.setTyping(false); chat.blur();
      } else {
        chat.style.display = 'block'; player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); chat.focus();
      }
      e.preventDefault();
    } else if (e.code === 'KeyC' && chat.style.display !== 'block' && me && !menu.open && !book.open && !document.getElementById('creator')) {
      creator();
    } else if (e.code === 'KeyE' && chat.style.display !== 'block' && near) {
      if (near.door) net.use(near.door.id); else if (near.candles) net.use(near.candles.id); else if (near.seat) net.sit(near.seat.id); else net.talk(near.id);
    } else if (e.code === 'Escape' && chat.style.display === 'block') {
      chat.value = ''; chat.style.display = 'none'; player.setTyping(false);
    } else if (e.code === 'KeyG' && chat.style.display !== 'block' && !document.getElementById('creator')) {
      menu.toggle();
    } else if (e.code === 'Escape' && menu.open) {
      menu.close();
    } else if ((e.code === 'KeyI' || e.code === 'Tab') && chat.style.display !== 'block' && !document.getElementById('creator')) {
      book.toggle(); e.preventDefault();
    } else if (e.code === 'Escape' && book.open) {
      book.close();
    }
  });

  // the first tiles before the curtain lifts
  say('Raising the land…');
  let tilesMax = 1;
  await new Promise(r => {
    const wait = () => {
      if (closed) { say(`The house says: ${closed}`); return; }
      if (!me) return setTimeout(wait, 100);
      const left = ground.update(player.pos.x, player.pos.z, 40);
      tilesMax = Math.max(tilesMax, left);
      if (left > 0) { boot.part(1 - left / tilesMax, `${tilesMax - left} / ${tilesMax} pieces of land`); return setTimeout(wait, 0); }
      r();
    };
    wait();
  });
  // the people near as they are, not their stand-ins: the house names them right after the welcome
  say('Waking the villagers…');
  await new Promise(r => setTimeout(r, 500));
  for (const t0 = performance.now(); performance.now() - t0 < 25000;) {
    const f = remotes.figures();
    boot.part(f.total ? f.done / f.total : 1, f.total ? `${f.done} / ${f.total} figures` : '');
    if (!f.total || f.done >= f.total) break;
    await new Promise(r => setTimeout(r, 150));
  }
  await Promise.race([own.ready(), new Promise(r => setTimeout(r, 15000))]);
  // compile every shader now (the figures' too), behind the curtain, not in the first seconds of play
  say('Preparing the light…');
  clutter.update(player.pos.x, player.pos.z, 0); herbs.update(player.pos.x, player.pos.z); far.update(player.pos.x, player.pos.z);
  sky.follow(player.pos);
  player.update(0, performance.now());
  flora.update(camera, 0);
  flora.showAll();
  // (a shader that fails to build never reports ready on some phones: do not wait for it forever)
  // for the picture the scene is really drawn into (the look pass's, where it is on): built for the canvas instead,
  // every shader was built twice, the second time in the first frames of play
  if (renderer.compileAsync) {
    renderer.setRenderTarget(grade.target);
    const built = renderer.compileAsync(scene, camera); renderer.setRenderTarget(null);
    await Promise.race([built, new Promise(r => setTimeout(r, 20000))]);
  }
  flora.update(camera, 0);
  for (let i = 0; i < 3; i++) { grade.render(); await new Promise(r => requestAnimationFrame(r)); }
  // the first frames run behind the curtain (textures go up, the last shaders settle); it lifts once they run steadily
  say('Settling in…');
  let warm = 0;
  const warmUntil = performance.now() + 6000;
  // The curtain lifts once the frames come no slower than a moment before (12 frames against the 12 before them):
  // the uploads and last shader builds are through. Measured against the machine's own pace, so a slow machine does
  // not wait out the whole time; at the latest after 6 s.
  let warmLast = performance.now();
  const warmed = () => {
    if (warm < 0) return;
    const now = performance.now(); warmDts.push(Math.round(now - warmLast)); warmLast = now; warm++;
    boot.part(Math.min(1, warm / 24));
    const sum = from => warmDts.slice(from, from + 12).reduce((a, v) => a + v, 0);
    const settled = warm >= 25 && (sum(warm - 12) < 12 * 50 || sum(warm - 12) <= sum(warm - 24) * 1.15);
    if (settled || now > warmUntil) { warm = -1; startLog.push(['(playing)', now]); boot.done(); $('#beta').style.display = 'block'; if (!myLook && !FILM) creator(); }
  };

  let last = performance.now(), statAt = 0, floraAt = 0;
  const tint = new THREE.Color(), tmpC = new THREE.Color();
  let wet = 0, fresh = 0, lastSeasonYf = -1;
  // ?film=1: no clock of its own; LWQ.filmFrame(t, ...) moves the camera along a path, steps the world by exactly
  // the frame time and renders one picture (a steady video however slow the machine is)
  const FILM = Q.has('film');
  function frame(now, film) {
    // a new window size: follow it once it has held still for a moment (not every frame of a rotation or a zoom)
    if (!film && (VW() !== sizeW || VH() !== sizeH)) { const k = VW() + 'x' + VH(); if (k !== sizeNext) { sizeNext = k; sizeSince = now; } else if (sizeW < 0 || now - sizeSince > 250) fit(); }
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    budget.begin();
    if (closed) { boot.back(`The house says: ${closed}`); renderer.setAnimationLoop(null); return; }
    if (film) {
      player.pos.x = film.x; player.pos.z = film.z; player.pos.y = ground.height(film.x, film.z);
      // everything around the camera fully there before the picture (no tiles popping in the film)
      for (let i = 0; i < 200 && ground.update(film.x, film.z, 8) > 0; i++);
    } else {
      player.update(dt, now);
    }
    const pending = film ? 0 : ground.update(player.pos.x, player.pos.z, 2);
    grass.update(player.pos.x, player.pos.z, now / 1000, sky.light);
    clutter.update(player.pos.x, player.pos.z, dt); herbs.update(player.pos.x, player.pos.z); far.update(player.pos.x, player.pos.z);
    places.update(now / 1000, Math.max(sky.dark, sky.weather.dark * 0.55), sky.now ? sky.now.hour : 12);
    sky.follow(player.pos);
    if (film) {
      camera.position.set(film.x, film.y, film.z);
      camera.lookAt(film.tx, film.ty, film.tz);
    }
    wind.update(film ? now / 1000 : Date.now() / 1000);   // the world clock: every player sees the same gust
    flora.update(camera, dt, now, !!film);   // after the camera is where it draws from
    things.update(dt);   // before the people: whose hands let go this moment hides its piece in this same picture
    remotes.update(now, dt);
    player.setPace(myLook ? own.pace : 1);   // (the house: one who has not chosen a look goes at pace 1)
    own.update(player.pos, player.yaw, player.state, dt, !film, player.pitch);
    warmed(dt);
    // what E does here: speak to the villager near, else open or shut the door near
    // only what the crosshair is on: a villager first, else a door, candles, a free seat (not while seated)
    const npc = remotes.aimedNpc(camera, 3.5), dr = npc ? null : places.doorAimed(camera), cd = npc || dr ? null : places.candlesAimed(camera);
    let st = npc || dr || cd || player.seated ? null : places.seatAimed(camera);
    if (st && remotes.anyAt(st.x, st.z, 0.4)) st = null;
    const n = npc || (dr ? { id: 'door:' + dr.id + ':' + dr.open, door: dr } : cd ? { id: 'candles:' + cd.id + ':' + cd.on, candles: cd } : st ? { id: 'seat:' + st.id, seat: st } : null);
    if ((n && n.id) !== (near && near.id)) {
      near = n; hint.style.display = n ? 'block' : 'none'; if (touch) touch.near(n);
      const what = n && (n.door ? `${n.door.open ? 'Close' : 'Open'} ${n.door.label}` : n.candles ? (n.candles.on ? 'Blow out the candles' : 'Light the candles') : n.seat ? 'sit' : `Talk to ${n.name}`);
      if (n) { hint.innerHTML = TOUCH ? '' : '<b>E</b>'; hint.append(TOUCH ? `${what} (Talk)` : what); }
    }
    if (film && film.w !== undefined) setWeather(film.w);
    sky.tick(film ? (film.wt ?? now / 1000) : Date.now() / 1000);
    grade.setSun(sky.sunDir, rays * THREE.MathUtils.smoothstep(sky.sunAlt, 0, 6));
    grade.setMood(sky.sunAlt, sky.dark, sky.weather ? sky.weather.cover : 0);
    moodFrame(sky.light.dir, sky.sunAlt, sky.weather ? sky.weather.cover : 0, now / 1000);
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = !!film || (frameNo++ % shadowEvery) === 0;
    water.update(now / 1000, sky.light, camera.position);
    tint.copy(sky.light.ambient).multiplyScalar(1.15).add(tmpC.copy(sky.light.color).multiplyScalar(0.5 * THREE.MathUtils.clamp(sky.light.dir.y * 3, 0, 1)));
    flora.setLight(tint);
    // rain falls, the ground gets wet (quickly) and dries again (slowly)
    const we = sky.weather;
    rain.update(now / 1000, we, sky.light, sky.flash, player.pos);
    const shut = places.shelter(player.pos.x, player.pos.z);
    const cover = we.rain > 0.01 ? Math.max(shut, !shut && rain.covered(player.pos.x, player.pos.y + 1.6, player.pos.z) ? 0.35 : 0) : shut;
    audio.update(we, wind.gustAt(player.pos.x, player.pos.z), cover, sky.flash);
    wet = THREE.MathUtils.clamp(wet + (we.rain > 0.02 && !we.snow ? dt / 90 * (0.5 + we.rain) : -dt / 600), 0, 1);
    if (film && film.wet != null) wet = film.wet;
    // the season, and the snow: the winter's lying snow, plus fresh snow that falls (and melts when it is warm)
    fresh = THREE.MathUtils.clamp(fresh + (we.snow ? dt / 120 * (0.4 + we.rain) : we.temp > 2 ? -dt / 900 : 0), 0, 1);
    const season = we.season, snowCover = Math.max(season.snow, fresh);
    flora.setSeason(season.yf, snowCover);
    grass.setSeason(season, snowCover);
    ground.setSeason(season.dry, snowCover); far.setSnow(snowCover);
    ground.setWet(wet * (1 - snowCover));
    if (Math.abs(season.yf - lastSeasonYf) > 0.002) { lastSeasonYf = season.yf; clutter.setSeason(season); herbs.setSeason(season); }
    mirror.render();   // the water's picture of the world, before the world itself
    grade.render();
    budget.end();
    flora.shadowPass(false);   // the shadow throwers leave again: they are no part of the picture
    if (film) return;
    quality.frame(now, pending > 6);
    if (now - statAt > 500) {
      statAt = now; menu.tick();
      const p = player.pos;
      const fs = flora.stats();
      $('#stats').textContent = `${quality.fps.toFixed(0)} fps · ${quality.name}\n${remotes.count + 1} here\n${p.x.toFixed(0)}, ${p.z.toFixed(0)} · ${p.y.toFixed(1)} m · ${sky.now.hour.toFixed(1).padStart(4, '0')} h · ${sky.weather.name} · ${sky.weather.season.name} ${sky.weather.temp.toFixed(0)} °C\ntrees ${fs.full} + ${fs.light} + ${fs.far} (${(fs.tris / 1e6).toFixed(2)} M) · grass ${grass.count} · clutter ${clutter.stats()}\n${budget.line(quality.level)}`;
    }
  }
  if (FILM) {
    for (const id of ['#hud', '#beta', '#gfx']) { const e = $(id); if (e) e.style.display = 'none'; }
  } else {
    renderer.setAnimationLoop(now => frame(now));
  }
  // the film's caption: the scene's title above, below the clock, the weather, the season; at night the moons named
  // where they stand with how much of each is lit
  const WEATHER_DE = ['klar', 'teils bewölkt', 'bewölkt', 'Niesel', 'Regen', 'starker Regen', 'Unwetter'];
  const SEASON_DE = { spring: 'Frühling', summer: 'Sommer', autumn: 'Herbst', winter: 'Winter' };
  let filmCv = null;
  function filmCaption(world, q) {
    const src = renderer.domElement, W = src.width, H = src.height;
    if (!filmCv) filmCv = document.createElement('canvas');
    if (filmCv.width !== W || filmCv.height !== H) { filmCv.width = W; filmCv.height = H; }
    const c = filmCv.getContext('2d');
    c.drawImage(src, 0, 0, W, H);
    const k = H / 720, s = sky.now, we = sky.weather;
    // dark bands behind the text, so it reads on a bright sky too
    let gr = c.createLinearGradient(0, 0, 0, 130 * k); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gr; c.fillRect(0, 0, W, 130 * k);
    gr = c.createLinearGradient(0, H - 90 * k, 0, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
    c.fillStyle = gr; c.fillRect(0, H - 90 * k, W, 90 * k);
    c.textBaseline = 'alphabetic'; c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = 6 * k;
    if (world.moons) for (const m of s.moons) {
      const v = new THREE.Vector3(...m.dir); if (v.y < -0.03) continue;
      const p = camera.position.clone().addScaledVector(v, 50).project(camera);
      if (p.z > 1 || Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05) continue;
      const px = (p.x + 1) / 2 * W, py = (1 - p.y) / 2 * H, r = m.radius / (camera.fov / 2) * H / 2;
      c.font = `600 ${15 * k}px Georgia, serif`; c.fillStyle = '#f3e6c4'; c.textAlign = 'center';
      c.fillText(m.name, px, py + r + 20 * k);
      c.font = `${13 * k}px system-ui, sans-serif`; c.fillStyle = '#d8ccb0';
      c.fillText(`${Math.round(m.lit * 100)} % beleuchtet`, px, py + r + 38 * k);
    }
    c.textAlign = 'left';
    if (world.title) { c.font = `400 ${30 * k}px Georgia, serif`; c.fillStyle = '#f3e6c4'; c.fillText(world.title, 40 * k, 62 * k); }
    if (world.sub) { c.font = `500 ${17 * k}px system-ui, sans-serif`; c.fillStyle = '#e8c27a'; c.fillText(world.sub, 41 * k, 92 * k); }
    const day = Math.floor(((s.days % 364) + 364) % 364) + 1, h = s.hour, hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    const line = `Tag ${day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${WEATHER_DE[Math.min(6, Math.round(we.w))]}${we.snow ? ' (Schnee)' : ''} · ${SEASON_DE[we.season.name]} · ${we.temp.toFixed(0)} °C`;
    c.font = `500 ${18 * k}px system-ui, sans-serif`; c.fillStyle = '#f3e6c4'; c.fillText(line, 40 * k, H - 36 * k);
    c.shadowBlur = 0;
    return filmCv.toDataURL('image/jpeg', q);
  }
  window.LWQ = { far, mirror, water, budget, quality, startTimes: () => startLog.slice(0, -1).map(([t, at], i) => `${((startLog[i + 1][1] - at) / 1000).toFixed(1)} s  ${t}`).join('\n') + `\n${renderer.info.programs.length} shader programs · first frames (ms): ${warmDts.join(' ')}`, scene, camera, renderer, ground, flora, herbs, player, remotes, things, places, grade, sky, rain, audio,
    /** (dev) sit down on the seat of that id, wherever one looks (the house still checks the rest) / stand up again */
    sit(id) { net.sit(id); },
    stand() { player.stand(); },
    /** (dev) hold the hour of the day (null: run), or run the clock faster */
    time(hour, speed) { setClock({ hour, speed }); },
    /** (dev house only) the hour of the game day for everyone: the villagers' day follows it; the own sky too */
    hour(h) { net.hour(h); setClock({ hour: h }); },
    tp(x, z, yaw, pitch) { net.tp(x, z); player.place(x, ground.height(x, z), z, yaw, pitch); },
    /** one film frame at film time t (s): camera at (x, ground + above, z) looking at (tx, ground + tabove, tz) */
    filmFrame(t, x, z, above, tx, tz, tabove, q = 0.9, gdx = 0, world = null) {
      const film = { x, z, y: ground.height(x, z) + above, tx, tz, ty: ground.height(tx, tz) + tabove };
      // world: { days (world day, fractional), w (weather 0..6), wet (0..1), title, moons (label them) } for a film
      // that shows the cycles: the clock and the weather set by the script, a caption drawn into the picture
      if (world) { if (world.days != null) film.wt = worldTime(world.days); if (world.w != null) film.w = world.w; if (world.wet != null) film.wet = world.wet; }
      frame(10000 + t * 1000, film);
      if (gdx) {   // test: the grass grid's centre moved, the camera not (stable grass must look the same)
        grass.update(x + gdx, z, t);
        grade.render(); flora.shadowPass(false);
      }
      if (world && world.caption !== false) return filmCaption(world, q);
      return renderer.domElement.toDataURL('image/jpeg', q);
    } };
  window.LWQ_READY = true;
}

start().catch(e => { console.error(e); say('Could not start: ' + (e && e.message || e)); });
