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
import { createLightPool } from './lightpool.js';
import { createBudget } from './budget.js';
import { GROUND_REACH } from './ground.js';
import { loadPlaces, collide, SIGHT_MAIN } from './places.js';
import { updateSeen } from './seen.js';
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
import { createMap } from './map.js';
import { createBar, roman } from './bar.js';
import { createTalk } from './talk.js';
import { createDummies, createFloats, createPulses } from './fight.js';
import { createVeins } from './veins.js';
import { createGather } from './gather.js';
import { createLand } from './land.js';
import { createShowcase } from './showcase.js';
import { createCraft } from './craft.js';
import { createGrade } from './grade.js';
import { underground } from './cave.js';   // cave.js
import { setCanopy, moodFrame, canopyU } from './mood.js';
import { createWater } from './water.js';
import { wind } from './wind.js';
import { setClock, worldTime } from './clock.js';
import { setWeather } from './weather.js';
import { createRain } from './rain.js';
import { createAudio } from './audio.js';
import { TOUCH, createTouch } from './touch.js';
import { createDeath } from './death.js';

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
  camera.layers.enable(SIGHT_MAIN);   // what is too small for the water's mirror, but not yet for the picture (places.js)
  const lightPool = createLightPool(scene);   // the few real point lights for all the world's lights (lightpool.js): first, so their number never changes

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
  let placesShade = null;   // the places' joined shadow throwers (once the places stand)
  sky.onShadowPass(() => { flora.shadowPass(true); if (placesShade) placesShade(true); });   // the trees' and the places' shadow throwers: in the shadow picture only
  setCanopy(flora.canopy, flora.canopyExtent);   // the crowns' shade on the forest floor (mood.js)
  const grass = createGrass(ground, scene);
  const clutter = await loadClutter(CONTENT, ground, scene, say, flora);
  say('Sowing the herbs…');
  // the flowers as the house knows them too (content/core/flora plants.bin: each tuft with its number); a game
  // without the file sows them by the old rule (and they cannot be picked)
  const floraMeta = await fetch(`${CONTENT}/core/flora/flora.json`).then(r => r.json()).catch(() => ({}));
  const plantFile = floraMeta.plants && floraMeta.plants.file && Array.isArray(floraMeta.plants.kinds)
    ? await fetch(`${CONTENT}/core/flora/${floraMeta.plants.file}`).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => b && { raw: new DataView(b), kinds: floraMeta.plants.kinds }).catch(() => null) : null;
  const herbs = createHerbs(ground, flora, clutter, scene, plantFile);   // the herbs among the grass (a trial: around Blockshire)
  const water = createWater(ground, sky, scene);
  const mirror = createMirror(renderer, scene, camera, ground);   // the world in the water (from 'good' up)
  water.setMirror(mirror);
  const rain = createRain(scene, renderer);
  const audio = createAudio();
  const places = await loadPlaces(CONTENT, ground, scene, say);
  placesShade = on => places.shadowPass(on);
  lightPool.adopt();   // the places' lights become sources the pool moves to (every point light is made by the places, at once)
  const dummies = createDummies(scene, places.dummies);   // the practice dummies (fight.js)
  // what one can gather from: veins of ore (veins.js; solids like the place's), and with them trees and plants (gather.js)
  const veins = createVeins(scene, ground, CONTENT, places.solids);
  const gather = createGather({ contentBase: CONTENT, flora, herbs, clutter, veins, skill: k => book.skill(k), skillName: k => book.skillName(k) });
  { const m = floraMeta.solid && floraMeta.solid.clutter && floraMeta.solid.clutter.stone; if (m && m.min > 0) gather.stoneMin = m.min; }
  // the house: things of the land are taken away or there again (what: tree, plant, clutter; ids: their numbers).
  // A felled tree leaves its stump, once it lies (fall: where it falls to)
  const landGone = (what, ids, on, fall) => {
    if (!Array.isArray(ids)) return;
    if (what === 'tree') {
      flora.setGone(ids, on, ids.length === 1 ? Number(fall) : NaN, camera);
      for (const id of ids) { const t = flora.tree(id); if (!t) continue;
        if (on && ids.length === 1 && Number.isFinite(Number(fall))) setTimeout(() => { if (t.gone) clutter.stump(t, true); }, 1600); else clutter.stump(t, on); }
    } else if (what === 'plant') herbs.setGone(ids, on);
    else if (what === 'clutter') clutter.setGone(ids, on);
  };
  const floats = createFloats($('#hud'), camera);         // the numbers over what was struck
  const pulses = createPulses(scene);                     // a healing's light
  places.setRenderer(renderer);
  places.setSea((x, z) => water.height(x, z));                       // what floats rides the waves
  if (places.ships.length) water.setHull(places.ships[0].waterline);   // no sea inside the ship
  const carried = [];                                                // who is aboard, moved with the ship for the picture   // the fire's sparks and smoke: how big a point is on this screen
  // where nothing grows (houses, hearths, a cave's mouth): every place has its picture; the grass reads the nearest
  let grassTile = places.mask ? places.mask.near(0, 0) : null;
  grass.setMask(grassTile);
  clutter.setMask(places.mask); herbs.setMask(places.mask);   // no ferns or dead wood inside houses
  // no tree stands in a hole of the land (a cave's mouth): taken away as a felled one is, without a stump
  if (places.levels.holes.length) { const ids = []; for (let i = 0; i < flora.count; i++) { const t = flora.tree(i); if (t && places.levels.hole(t.x, t.z)) ids.push(i); } if (ids.length) flora.setGone(ids, true, NaN, null); }
  const land = createLand(floraMeta.solid, flora, clutter, ground);   // trunks, rocks and logs stand in one's way (land.js)
  const remotes = createRemotes(scene, camera, $('#hud'), CONTENT, ground, places);
  const things = createThings(scene);   // what lies where someone set it down (the house says)
  const showcase = createShowcase(scene, ground, CONTENT);   // the man and the boar made wholly from code, on the road north of Blockshire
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
  let downed = false;   // the own figure fell (the house: 'down'): no walking until it is up again
  const death = createDeath({ onWake: way => net && net.wake(way), touch: TOUCH });   // the window after a fall (the house: 'dead' / 'up')
  let worldMap = null; const mapOpen = () => !!(worldMap && worldMap.open);   // the world's map (K), made below
  // the graphics menu (G): the player chooses the level; while it is open the keys do not walk
  const menu = createMenu({ quality, levels: LEVELS, touch: TOUCH,
    blocked: () => !player || book.open || craft.open || talk.open || mapOpen() || $('#chat').style.display === 'block' || !!document.getElementById('creator'),
    onOpen: () => { player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); },
    onClose: () => player.setTyping(downed) });

  // the player's book (I or Tab): worn, bag, skills (book.js); while it is open the keys do not walk
  let myBook = null;
  const book = createBook({ contentBase: CONTENT, net: { wear: uid => net.wear(uid), unwear: slot => net.unwear(slot), codex: (kind, skill) => net.codex(kind, skill), slot: (i, uid) => net.slot(i, uid) }, touch: TOUCH,
    names: { villager: id => remotes.villagerName(id), gather: kind => gather.nameOf(kind) },
    blocked: () => !player || !myBook || menu.open || craft.open || talk.open || mapOpen() || $('#chat').style.display === 'block' || !!document.getElementById('creator'),
    onOpen: () => { player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); },
    onClose: () => player.setTyping(downed) });
  // the craft panel (E at a bench): what is made there, what is taken apart (craft.js); the keys do not walk meanwhile
  const craft = createCraft({ contentBase: CONTENT, net: { craft: (b, r, bp) => net.craft(b, r, bp), salvage: (b, uid) => net.salvage(b, uid) }, nameOf: id => book.nameOf(id), touch: TOUCH,
    blocked: () => !player || !myBook || downed || menu.open || book.open || talk.open || mapOpen() || $('#chat').style.display === 'block' || !!document.getElementById('creator'),
    onOpen: () => { player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); },
    onClose: () => player.setTyping(downed) });

  // a conversation with a villager (talk.js): what it says and what one may answer; the keys do not walk meanwhile
  const talk = createTalk({ net: { choose: (id, k) => net.choose(id, k) }, touch: TOUCH,
    fuse: { is: id => remotes.fuses(id), groups: () => book.runeGroups(), go: (who, uid) => net.fuse(who, uid) },   // a rune scholar's part of the panel
    daily: { go: (id, what) => net.daily(id, what), reward: r => book.rewardText(r) },   // dailies: a guild master's part of the panel
    onOpen: () => { player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); },
    onClose: () => player.setTyping(downed) });

  // the world's map (K, map.js): the land and all there is on it; while it is open the keys do not walk
  const lookDir = new THREE.Vector3();
  worldMap = createMap({ contentBase: CONTENT, ground, places, touch: TOUCH,
    blocked: () => !player || menu.open || book.open || craft.open || talk.open || $('#chat').style.display === 'block' || !!document.getElementById('creator'),
    me: () => { if (!player) return null; camera.getWorldDirection(lookDir); return { x: player.pos.x, z: player.pos.z, dx: lookDir.x, dz: lookDir.z }; },
    others: () => remotes.players(),
    onOpen: () => { player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); },
    onClose: () => player.setTyping(downed) });
  // the ability bar (bar.js): the runes on its six places, used with 1 to 6 or a tap on what the crosshair is on
  const bar = createBar({ contentBase: CONTENT, touch: TOUCH,
    hidden: () => !player || downed || menu.open || book.open || craft.open || talk.open || mapOpen() || $('#chat').style.display === 'block' || !!document.getElementById('creator'),
    ask: (i, def) => {
      const aimed = def.target === 'foe' ? remotes.aimedFoe(camera, (Number(def.range) || 2.6) + 2.5) : def.target === 'friend' ? remotes.aimedPlayer(camera, Number(def.range) || 7) : null;
      net.cast(i, aimed ? aimed.id : null);
    } });

  // a tab opened in the background (phones) starts with a window of 0 x 0 and may not say when it grows: look each frame
  let sizeW = -1, sizeH = -1, sizeNext = '', sizeSince = 0;   // -1: fit at the first frame (the camera may have been made with 0 / 0 = NaN aspect)
  const fit = () => { sizeW = VW(); sizeH = VH(); if (!sizeW || !sizeH) return; camera.aspect = sizeW / sizeH; camera.updateProjectionMatrix(); renderer.setSize(sizeW, sizeH, false); grade.setSize(sizeW, sizeH); };
  addEventListener('resize', fit);

  // the house
  say('Knocking at the house…');
  const wsUrl = Q.get('ws') || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/lwq/ws`;
  const url = Q.has('as') ? `${wsUrl}?as=${encodeURIComponent(Q.get('as'))}` : wsUrl;
  let me = null, player = null, closed = null, myLook = null;
  let myHold = null, drawnNow = true, setDrawn = on => { drawnNow = !!on; }, blockOff = () => {};   // what the own hands hold, out or put away (set up with the hands below)
  // the own health (the house keeps it: welcome.hp, then 'hp'), shown once known
  const zoneEl = document.createElement('div'); zoneEl.id = 'zone'; $('#hud').appendChild(zoneEl);
  let zoneTimer = 0;
  function showZone(name) {
    name = typeof name === 'string' ? name.trim().slice(0, 60) : '';
    book.zone(name);
    clearTimeout(zoneTimer); zoneEl.classList.remove('on');
    if (!name) return;
    zoneEl.textContent = name; void zoneEl.offsetWidth; zoneEl.classList.add('on');   // (4 s: in, stay, out; hud.css)
    zoneTimer = setTimeout(() => zoneEl.classList.remove('on'), 4000);
  }
  const hpEl = document.createElement('div'); hpEl.id = 'hp'; hpEl.append(document.createElement('i'), document.createElement('span')); $('#hud').appendChild(hpEl);
  const showHp = (cur, max) => {
    if (!(max > 0)) return;
    hpEl.style.display = 'block'; hpEl.style.setProperty('--k', Math.max(0, Math.min(1, cur / max))); hpEl.lastChild.textContent = `${Math.max(0, Math.round(cur))} / ${Math.round(max)}`;
  };
  // a blow the house rolled: the striker swings; as the blow lands the number rises over what was struck, which sways or flinches
  const landed = m => {
    const mine = me && m.on === me.id;
    const pos = dummies.has(m.on) ? dummies.top(m.on) : mine ? new THREE.Vector3(player.pos.x, player.pos.y + 1.9, player.pos.z) : remotes.top(m.on);
    floats.add(pos, m.how === 'hit' ? String(m.dmg) : m.how === 'block' ? (m.dmg > 0 ? `blocked ${m.dmg}` : 'blocked') : m.how === 'dodge' ? 'dodged' : 'miss', m.how !== 'hit' ? 'miss' : mine ? 'hurt' : '');
    // how much life the struck one has left: the small bar under its name (the own bar goes by 'hp')
    if (!mine && typeof m.on === 'number' && m.max > 0) remotes.setHp(m.on, m.hp, m.max);
    if (m.how !== 'hit') return;
    if (dummies.has(m.on)) dummies.hit(m.on, me && m.by === me.id ? player.pos : remotes.where(m.by));
    else if (mine) own.struck(); else remotes.struck(m.on);
  };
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
      myHold = m.hold || null; own.hold(m.hold);
      setDrawn(m.drawn !== false);   // (a house that says nothing of it: out, as before)
      if (Array.isArray(m.hp)) showHp(m.hp[0], m.hp[1]);
      for (const s of Array.isArray(m.spent) ? m.spent : []) gather.spent(s);   // what is gathered bare just now
      if (m.gone && typeof m.gone === 'object') for (const what of ['tree', 'plant', 'clutter']) landGone(what, m.gone[what], true);   // felled, picked
      $('#who').textContent = m.tag ? '@' + m.tag : 'guest';
      line(null, TOUCH ? 'Welcome to LiteWorldsQuest. Left thumb to walk, right thumb to look around, the buttons to jump, run, talk to villagers and chat, Left and Right for your hands, 🎒 for your character, 🗺 for the map.'
        : 'Welcome to LiteWorldsQuest. WASD to walk, Shift to run, Space to jump, Enter to chat, E to speak to villagers and open doors, the mouse buttons strike with the left and the right hand, R draws and sheathes, the torch in your left hand lights the night, I for your character, K for the map, M for sound on/off.');
    },
    spawn(m) { remotes.spawn(m); },
    despawn(m) { remotes.despawn(m); },
    // the own book (what is worn, owned, learnt), told anew whenever it changes; 'no': the house refused, and why
    rec(m) { myBook = m.rec; book.set(m.rec); craft.set(m.rec); bar.set(m.rec); talk.refresh(); },
    // a scholar made three runes alike into one of the next rank
    fused(m) { const d = bar.runeDef(m.rune); line(null, `Three runes are fused into one: ${(d && d.name) || book.nameOf(m.rune)} ${roman(m.rank)}.`); },
    // a villager speaks and offers answers (a conversation: talk.js); what it says is a line of the chat log too
    // dailies: the guild's orders of the day, told anew after one was taken or claimed
    daily(m) { if (m.s === 'on') line(null, 'Order taken.'); else if (m.s === 'done') line(null, 'Order paid.'); },   // the guild's word on an order
    dailies(m) { if (Array.isArray(m.list)) { book.setDailies(m.list); talk.dailies(m.list); } },
    talk(m) {
      if (Array.isArray(m.dailies)) book.setDailies(m.dailies);   // dailies
      if (m.text) { line(m.name || 'Villager', m.text, true); remotes.talking(m.id); }
      if (downed || menu.open || book.open || craft.open || chat.style.display === 'block' || document.getElementById('creator')) { talk.close(); return; }
      if (talk.show(m) && m.text) {
        const file = remotes.voiceFile(m.id, m.text);
        if (file) audio.say(file).then(s => { if (s) remotes.talking(m.id, s * 1000 + 300); });
      }
    },
    // how a quest stands now (taken, ready to hand in, done) and what one got for it (the book itself comes by 'rec')
    quest(m) { for (const t of book.questLines(m)) line(null, t); },
    // which villagers have a quest to give or to take: the mark before their names
    marks(m) { remotes.marks(m.marks); },
    no(m) { book.no(m.why); craft.no(m.why); bar.no(m.why); if (talk.open && m.why) line(null, m.why); },
    // someone used a rune: its gesture (a blow's swing with what is held, else the raised hand); oneself: the place cools down
    cast(m) {
      const mine = me && m.by === me.id, def = bar.runeDef(m.rune), swing = !def || def.kind === 'strike' || def.kind === 'sweep';
      if (mine) { bar.cast(m); if (swing) own.strike((myBook && myBook.stats && myBook.stats.skill) || 'unarmed'); else own.cast(); }
      else if (swing) remotes.strike(m.by, remotes.skillOf(m.by)); else remotes.cast(m.by);
    },
    // a being is stunned for a while / oneself strikes harder for a while
    state(m) { if (!(me && m.id === me.id)) remotes.stun(m.id, Number(m.stun) || 0); },
    buff(m) { if (me && m.id === me.id) bar.buff(m); },
    // what came of the work at a bench: said in the panel and in the chat log (the thing itself comes by 'rec')
    made(m) { for (const t of craft.made(m)) line(null, t); },
    blow(m) {
      // (a rune's blow and poison's ticks have no swing of their own: the rune's 'cast' showed it)
      // (a blow with the shield, 'bash': the shield arm thrusts, no weapon swings; hand 'off': the left hand's swing)
      const mine = me && m.by === me.id;
      const wait = m.skill === 'blessing' || m.skill === 'poison' || bar.isRune(m.skill) ? 0
        : m.skill === 'bash' ? (mine ? own.bash() : remotes.bash(m.by))
        : mine ? own.strike(m.skill, m.hand) : remotes.strike(m.by, m.skill, m.hand);
      if (wait > 0) setTimeout(() => landed(m), wait * 1000); else landed(m);
    },
    hp(m) { if (m.id != null) { if (Array.isArray(m.hp)) remotes.setHp(m.id, m.hp[0], m.hp[1]); } else showHp(m.hp, m.max); },   // with an id: someone else's (a foe healed on going back)
    // the priest heals those about him: his gesture, a light where he stands, and what each got over its head
    heal(m) {
      remotes.cast(m.by); pulses.add(remotes.where(m.by));
      for (const id of Array.isArray(m.on) ? m.on : []) {
        const mine = me && id === me.id;
        if (!mine) remotes.healed(id, m.n);
        floats.add(mine ? new THREE.Vector3(player.pos.x, player.pos.y + 1.9, player.pos.z) : remotes.top(id), '+' + m.n, 'heal');
      }
    },
    // what a fallen foe left for this player (it is in the bag already: the book comes by 'rec')
    loot(m) {
      const got = (Array.isArray(m.got) ? m.got : []).filter(g => Array.isArray(g) && g[1] > 0);
      if (got.length) line(null, 'You receive: ' + got.map(([id, n]) => `${n} × ${book.nameOf(id)}`).join(', '));
      else if (Array.isArray(m.got)) line(null, 'You find nothing.');
    },
    // someone fell and stays down / is up again (oneself: where the house put one, the hall or wherever that part of the land has one wake)
    down(m) {
      if (me && m.id === me.id) { downed = true; talk.close(); own.down(true); player.setTyping(true); line(null, 'You are down.'); }   // (where one wakes, the house says: a line of its own)
      else remotes.down(m.id, true);
    },
    // oneself fell: the window with the ways to rise (death.js); it goes when the house says 'up'
    dead(m) { death.show(m); },
    up(m) {
      if (me && m.id === me.id) {
        downed = false; own.down(false); death.hide();
        if (Array.isArray(m.pos)) player.place(m.pos[0], m.pos[1], m.pos[2], m.yaw);
        if (!menu.open && !book.open && !craft.open && !talk.open && chat.style.display !== 'block' && !document.getElementById('creator')) player.setTyping(false);
      } else remotes.down(m.id, false);
    },
    // the part of the land one has come into (the house says): its name, large and quiet, for a moment; the character menu keeps it
    note(m) { if (m.text) line(null, m.text); },   // a word from the house (where one wakes)
    zone(m) { showZone(m && m.name); },
    hold(m) { if (me && m.id === me.id) { myHold = m.hold || null; own.hold(m.hold); if (!shielded()) blockOff(); } else remotes.setHold(m.id, m.hold); },
    // someone drew its weapons or put them away / holds its shield up or lets it down
    drawn(m) { if (me && m.id === me.id) setDrawn(!!m.on); else remotes.draw(m.id, !!m.on); },
    block(m) { if (me && m.id === me.id) own.block(!!m.on); else remotes.block(m.id, !!m.on); },
    // someone gathers (chops, mines, picks) for a while where it stands, or stopped (do: null); oneself: the bar over the hint
    work(m) {
      const dur = m.do ? Number(m.dur) || 0 : 0;
      if (me && m.id === me.id) { if (m.do === 'forge' || !m.do) craft.work(m.do ? dur : 0); own.work(m.do, dur); working = dur > 0 ? { from: performance.now(), dur: dur * 1000 } : null; workEl.style.display = working ? 'block' : 'none'; }
      else remotes.work(m.id, m.do, dur);
    },
    // what was gathered from is bare for a while
    spent(m) { gather.spent(m); },
    // a tree is felled, a plant picked (gone), or it stands again (back)
    gone(m) { landGone(m.what, m.ids, true, m.fall); },
    back(m) { landGone(m.what, m.ids, false); },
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
    close(why) { death.hide(); closed = why; },
  });
  player = createPlayer(camera, renderer.domElement, ground, net);
  player.setOnFly(up => line(null, up ? 'You fly. W where you look, Space up, C down, Shift faster. Touch the ground to land.' : 'You land.'));
  // (trees and rocks stand in the way by their real heights: not of one above them or under the hill; land.js)
  player.setSolids(places.solids, (solids, x, z, y) => { const p = things.collide(...collide(solids, x, z, 0.32, y)); return places.levels.hole(p[0], p[1]) ? p : land.collide(p[0], p[1], 0.32, y); });
  // what one stands on (levels.js). No surface within a step: on the open land that is a steep bank, climbed as ever;
  // in a hole of the land or under the hill it is the earth itself: no way on
  player.setStand((x, z, y) => {
    // (a rock or a log one steps onto, or is above: its top, where that is higher than the rest)
    const r = places.levels.hole(x, z) ? null : land.stand(x, z, y);
    const h = places.levels.stand(x, z, y); if (h !== null) return r !== null && r > h ? r : h;
    return places.levels.hole(x, z) || y < ground.height(x, z) - 2.5 ? null : ground.height(x, z);
  });
  const touch = createTouch(renderer.domElement, $('#hud'));   // phones and tablets (touch.js)

  // chat
  const chat = $('#chat'), hint = $('#hint');
  // how one looks: chosen on first entering, changed with C (creator.js; the house keeps it)
  // (the clothes are chosen there once: after that they are things of the book)
  const creator = () => openCreator({ contentBase: CONTENT, id: me.id, look: myLook, player, clothes: !myLook,
    onDone: rec => { myLook = rec; net.look(rec); own.set(me.id, rec); if (downed) player.setTyping(true); } });   // (the creator gives the keys back as it shuts: not to one who lies)
  let near = null;   // the villager one could talk to now, or the door one could open or shut (near.door)
  // the own work in progress (the house said: work): a thin bar over the hint, until its time is over or the house stops it
  let working = null;
  const workEl = document.createElement('div'); workEl.id = 'work'; workEl.appendChild(document.createElement('i')); $('#hud').appendChild(workEl);
  // The two hands: the right mouse button strikes with the right hand ('main'), the left with the left ('off'), at
  // what the crosshair is on (touch: the buttons Right and Left); asked of the house, which decides whether and how,
  // not more often than four times a second. An empty hand strikes with the fist. With a shield on the left arm and
  // the weapons out, the left button holds the shield up for as long as it is down; R draws and puts away.
  let struckAt = 0, blockSent = false;
  const busy = () => downed || menu.open || book.open || craft.open || talk.open || mapOpen() || chat.style.display === 'block' || !!document.getElementById('creator');
  const shielded = () => !!(myHold && myHold.off && myHold.off.model === 'shield');
  const strike = hand => {
    const now = performance.now();
    const on = near && (near.dummy ? near.dummy.id : near.foe ? near.foe.id : null);
    if (on === null || on === undefined || busy() || now - struckAt < 250) return;
    struckAt = now; net.hit(on, hand);
  };
  blockOff = () => { if (blockSent) { blockSent = false; net.block(false); } };
  const leftHand = down => {
    if (!down) return blockOff();
    if (shielded() && drawnNow) { if (!busy() && !blockSent) { blockSent = true; net.block(true); } } else strike('off');
  };
  setDrawn = on => { drawnNow = !!on; own.draw(drawnNow); if (touch) touch.drawn(drawnNow); if (!drawnNow) blockOff(); };
  if (touch) { touch.hands({ left: leftHand, right: () => strike('main') }); touch.drawn(drawnNow); }
  const canvas = renderer.domElement;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('mousedown', e => {
    if (document.pointerLockElement !== canvas) return;
    if (e.button === 2) strike('main'); else if (e.button === 0) leftHand(true);
  });
  addEventListener('mouseup', e => { if (e.button === 0) blockOff(); });
  addEventListener('blur', blockOff);
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas) blockOff(); });
  addEventListener('keydown', e => {
    if (talk.open) {   // in a conversation: 1 to 9 answer, Escape takes leave; nothing else is done meanwhile
      const d = /^(Digit|Numpad)([1-9])$/.exec(e.code);
      if (d) { if (!e.repeat) talk.digit(Number(d[2])); e.preventDefault(); } else if (e.code === 'Escape') talk.leave(); else if (e.code === 'Tab') e.preventDefault();
      return;
    }
    if ((e.code === 'Enter' || e.key === 'Enter') && !menu.open && !book.open && !craft.open) {   // an on-screen keyboard often sends no code
      if (chat.style.display === 'block') {
        if (chat.value.trim()) net.say(chat.value.trim());
        chat.value = ''; chat.style.display = 'none'; player.setTyping(downed); chat.blur();
      } else {
        chat.style.display = 'block'; player.setTyping(true); document.exitPointerLock && document.exitPointerLock(); chat.focus();
      }
      e.preventDefault();
    } else if (e.code === 'KeyC' && !(player && player.flying) && chat.style.display !== 'block' && me &&!menu.open && !book.open && !craft.open && !document.getElementById('creator')) {
      creator();
    } else if (e.code === 'KeyE' && chat.style.display !== 'block' && near && !near.foe && !near.dummy) {
      if (near.bench) { if (!e.repeat) craft.openAt(near.bench); }
      else if (near.gather) { if (!downed && !e.repeat && !near.gather.need) net.gather(near.gather.ask); }
      else if (near.door) net.use(near.door.id); else if (near.candles) net.use(near.candles.id); else if (near.seat) net.sit(near.seat.id); else net.talk(near.id);
    } else if (e.code === 'KeyR' && !e.repeat && me && !busy()) {
      net.draw(!drawnNow);
    } else if (/^Digit[1-9]$/.test(e.code) && !e.repeat && Number(e.code.slice(5)) <= bar.places && chat.style.display !== 'block' && !menu.open && !book.open && !craft.open && !document.getElementById('creator')) {
      bar.press(Number(e.code.slice(5)) - 1);
    } else if (e.code === 'Escape' && chat.style.display === 'block') {
      chat.value = ''; chat.style.display = 'none'; player.setTyping(downed);
    } else if (e.code === 'KeyG' && chat.style.display !== 'block' && !document.getElementById('creator')) {
      menu.toggle();
    } else if (e.code === 'Escape' && menu.open) {
      menu.close();
    } else if (e.code === 'KeyK' && !e.repeat && chat.style.display !== 'block' && !document.getElementById('creator') && (worldMap.open || (player && !menu.open && !book.open && !craft.open && !talk.open))) {
      worldMap.toggle();
    } else if (e.code === 'Escape' && worldMap.open) {
      worldMap.close();
    } else if ((e.code === 'KeyI' || e.code === 'Tab') && chat.style.display !== 'block' && !document.getElementById('creator') && !worldMap.open) {
      book.toggle(); e.preventDefault();
    } else if (e.code === 'Escape' && book.open) {
      book.close();
    } else if (e.code === 'Escape' && craft.open) {
      craft.close();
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
    if (places.mask && places.mask.tiles.length > 1) { const m = places.mask.near(player.pos.x, player.pos.z); if (m !== grassTile) { grassTile = m; grass.setMask(m); } }
    grass.update(player.pos.x, player.pos.z, now / 1000, sky.light);
    clutter.update(player.pos.x, player.pos.z, dt); herbs.update(player.pos.x, player.pos.z); far.update(player.pos.x, player.pos.z);
    places.update(now / 1000, Math.max(sky.dark, sky.weather.dark * 0.55), sky.now ? sky.now.hour : 12, camera.position);
    const cu = underground.update(camera.position, dt); sky.setUnder(cu);   // cave.js: under the land (0 .. 1)
    sky.follow(player.pos);
    if (film) {
      camera.position.set(film.x, film.y, film.z);
      camera.lookAt(film.tx, film.ty, film.tz);
    }
    wind.update(film ? now / 1000 : Date.now() / 1000);   // the world clock: every player sees the same gust
    flora.update(camera, dt, now, !!film);   // after the camera is where it draws from
    things.update(dt);   // before the people: whose hands let go this moment hides its piece in this same picture
    remotes.update(now, dt);
    dummies.update(dt); floats.update(dt); pulses.update(dt); veins.update(now);
    showcase.update(dt, camera.position);
    bar.tick(now);
    if (working) { const k = (now - working.from) / working.dur; if (k >= 1) { working = null; workEl.style.display = 'none'; } else workEl.style.setProperty('--k', k); }
    player.setPace(myLook ? own.pace : 1);   // (the house: one who has not chosen a look goes at pace 1)
    own.update(player.pos, player.yaw, player.state, dt, !film, player.pitch);
    warmed(dt);
    // what E does here: speak to the villager near, else open or shut the door near
    // only what the crosshair is on: a villager first, else a door, candles, a free seat (not while seated)
    // (a foe before everyone and everything else: it is struck, not spoken to)
    const foe = remotes.aimedFoe(camera, 3.5);
    const npc = foe ? { id: 'foe:' + foe.id, foe, name: foe.name } : remotes.aimedNpc(camera, 3.5), dr = npc ? null : places.doorAimed(camera), cd = npc || dr ? null : places.candlesAimed(camera);
    const dm = npc || dr || cd || player.seated ? null : places.dummyAimed(camera);
    let st = npc || dr || cd || dm || player.seated ? null : places.seatAimed(camera);
    if (st && remotes.anyAt(st.x, st.z, 0.4)) st = null;
    // (what one can gather from comes after all of those, and before a seat: a vein, a plant, a tree's trunk)
    // (a bench to craft at comes after those and before what one gathers from)
    const bn = npc || dr || cd || dm || player.seated || downed ? null : places.benchAimed(camera);
    const ga = npc || dr || cd || dm || bn || player.seated || downed ? null : gather.aimed(camera);
    if (ga || bn) st = null;
    const n = npc || (dr ? { id: 'door:' + dr.id + ':' + dr.open, door: dr } : cd ? { id: 'candles:' + cd.id + ':' + cd.on, candles: cd } : dm ? { id: 'dummy:' + dm.id, dummy: dm } : bn ? { id: 'bench:' + bn.id, bench: bn } : ga ? { id: 'gather:' + ga.id + (ga.need ? ':x' : ''), gather: ga } : st ? { id: 'seat:' + st.id, seat: st } : null);
    if ((n && n.id) !== (near && near.id)) {
      near = n; hint.style.display = n ? 'block' : 'none'; if (touch) touch.near(n);
      const what = n && (n.foe ? n.name || 'Foe' : n.dummy ? 'Practice dummy' : n.bench ? craft.stationName(n.bench.kind) : n.gather ? (n.gather.need ? `${n.gather.name} · needs ${n.gather.need}` : n.gather.name) : n.door ? `${n.door.open ? 'Close' : 'Open'} ${n.door.label}` : n.candles ? (n.candles.on ? 'Blow out the candles' : 'Light the candles') : n.seat ? 'sit' : `Talk to ${n.name}`);
      if (n) { const hit = n.dummy || n.foe; hint.innerHTML = TOUCH || (n.gather && n.gather.need) ? '' : hit ? '<b>Mouse</b>' : '<b>E</b>'; hint.append(TOUCH ? `${what} (${hit ? 'Left / Right' : n.gather ? (n.gather.need ? 'not yet' : 'Gather') : n.bench ? 'Craft' : 'Talk'})` : what); }
    }
    if (film && film.w !== undefined) setWeather(film.w);
    sky.tick(film ? (film.wt ?? now / 1000) : Date.now() / 1000);
    grade.setSun(sky.sunDir, rays * THREE.MathUtils.smoothstep(sky.sunAlt, 0, 6) * (1 - cu));   // cave.js: no rays under the land
    grade.setMood(sky.sunAlt, sky.dark, sky.weather ? sky.weather.cover : 0);
    moodFrame(sky.light.dir, sky.sunAlt, sky.weather ? sky.weather.cover : 0, now / 1000);
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = !!film || (frameNo++ % shadowEvery) === 0;
    water.update(now / 1000, sky.light, camera.position);
    tint.copy(sky.light.ambient).multiplyScalar(1.15).add(tmpC.copy(sky.light.color).multiplyScalar(0.5 * THREE.MathUtils.clamp(sky.light.dir.y * 3, 0, 1)));
    flora.setLight(tint);
    // rain falls, the ground gets wet (quickly) and dries again (slowly)
    const we = sky.weather;
    rain.update(now / 1000, cu > 0.5 ? { ...we, rain: 0 } : we, sky.light, sky.flash, player.pos);   // cave.js: nothing falls under the land
    const shut = Math.max(places.shelter(player.pos.x, player.pos.z), cu);   // cave.js: under the land as in a shut house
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
    // aboard a ship: the eye, one's own body and everyone else there go where the ship has moved to (the picture
    // only: all that is reckoned stays in the ship at rest, and is put back after the picture)
    for (const s of places.ships) {
      const pw = film ? 0 : s.weight(player.pos.x, player.pos.y, player.pos.z);
      if (pw > 0) { carried.push([s, s.carry(camera, pw)]); const ob = own.object(); if (ob) carried.push([s, s.carry(ob, pw)]); }
      remotes.each(o => { const w = s.weight(o.position.x, o.position.y, o.position.z); if (w > 0) carried.push([s, s.carry(o, w)]); });
    }
    lightPool.update(camera.position);   // after the places set their lights, before both pictures
    camera.updateMatrixWorld(); updateSeen(camera);   // what throws a shadow: only what is near the view (seen.js)
    mirror.render();   // the water's picture of the world, before the world itself
    grade.render();
    for (const [s, k] of carried) s.restore(k);
    carried.length = 0;
    budget.end();
    flora.shadowPass(false); places.shadowPass(false);   // the shadow throwers leave again: they are no part of the picture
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
    tp(x, z, yaw, pitch) { net.tp(x, z); player.place(x, places.levels.top(x, z), z, yaw, pitch); },
    /** one film frame at film time t (s): camera at (x, ground + above, z) looking at (tx, ground + tabove, tz) */
    filmFrame(t, x, z, above, tx, tz, tabove, q = 0.9, gdx = 0, world = null) {
      const film = { x, z, y: ground.height(x, z) + above, tx, tz, ty: ground.height(tx, tz) + tabove };
      // world: { days (world day, fractional), w (weather 0..6), wet (0..1), title, moons (label them) } for a film
      // that shows the cycles: the clock and the weather set by the script, a caption drawn into the picture
      if (world) { if (world.days != null) film.wt = worldTime(world.days); if (world.w != null) film.w = world.w; if (world.wet != null) film.wet = world.wet; }
      frame(10000 + t * 1000, film);
      if (gdx) {   // test: the grass grid's centre moved, the camera not (stable grass must look the same)
        grass.update(x + gdx, z, t);
        grade.render(); flora.shadowPass(false); places.shadowPass(false);
      }
      if (world && world.caption !== false) return filmCaption(world, q);
      return renderer.domElement.toDataURL('image/jpeg', q);
    } };
  window.LWQ_READY = true;
}

start().catch(e => { console.error(e); say('Could not start: ' + (e && e.message || e)); });
