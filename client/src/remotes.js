// Other players and the villagers, as the house sends them: drawn 120 ms behind and moved smoothly between the
// samples. Everyone is a person from a recipe (figure.js): villagers as their place describes them (or rolled from
// their seed and role), players as they chose to look (or rolled from their id: the same on every screen); the
// capsule only until the person is put together.

import * as THREE from 'three';
import { castShadows } from './seen.js';
import { personFor, createBody } from './figure.js';
import { createCreatures } from './creatures.js';

const DELAY = 120;
// the villagers and the players are people built from code (people.js); ?people=kit shows them from the kit as before
import { CODE_PEOPLE } from './people.js';
const FIGURE_NEAR = 70;     // closer than this a baked figure is drawn and moved; farther the mixer rests
// A figure throws its shadow only where it could be seen: within SHADOW_SEEN metres of the picture's view (its
// shadow falls a few metres, longer at a low sun); one behind the camera or off to the side draws none (each part of
// a body is a draw in the shadow picture: twenty villagers round about were some 150 draws a frame)
const SHADOW_SEEN = 10;

function figure(hue) {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.45, 0.38), roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9b28f, roughness: 0.7 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.75, 4, 10), cloth); body.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), skin); head.position.y = 1.68;
  const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.55, 4, 8), leather); legs.position.y = 0.45;
  for (const m of [body, head, legs]) { m.castShadow = true; g.add(m); }
  return g;
}

// what a player's anim byte says it does: bits 4-7, only seated (2) and standing up from the seat (10)
const actOf = (npc, anim) => { const a = anim >> 4; return npc || a === 2 || a === 10 ? a : 0; };

/** ground: the land (height(x, z)); places: its seats and stores (places.js), both only to show sitting and setting down right */
export function createRemotes(scene, camera, hudEl, contentBase, ground = null, places = null) {
  const seats = (places && places.seats) || [], stores = (places && places.stores) || [];
  const nearest = (list, x, z, d) => { let best = null; for (const s of list) { const e = Math.hypot(s.x - x, s.z - z); if (e < d) { d = e; best = s; } } return best; };
  const all = new Map();   // id -> {obj, tag, samples, label, body}
  let view = null, vm = null, seen = null;   // the picture's view, for the shadows (castShadows)
  const creatures = createCreatures(contentBase, camera);   // the beasts' bodies (creatures.js)
  const loading = new Set();   // figures still coming (the curtain waits for them)
  let loaded = 0, lastNow = 0;
  // The house's clock: a snapshot is of its tick, not of the moment it arrives here (after a hitch several arrive
  // at once, and by arrival the figures would leap). ahead: this clock (performance.now) over the house's (tick *
  // period), reckoned from the snapshots that came soonest of late, and followed gently.
  let period = 50, byTick = true, ahead = null, lastTick = 0;
  const offs = [];
  function houseTime(tick) {
    const recv = performance.now();
    if (!byTick || tick === undefined) { ahead = 0; return recv; }
    const at = tick * period, off = recv - at;
    // a new house, or its counter began anew: begin anew here
    if (ahead === null || tick < lastTick || Math.abs(off - ahead) > 2000) { ahead = off; offs.length = 0; }
    lastTick = tick;
    offs.push(off); if (offs.length > 40) offs.shift();
    const d = Math.min(...offs) - ahead;
    // (earlier than thought: it is so, quickly; later for two seconds on end: the house stood for a moment, follow)
    ahead += d < -40 || d > 60 ? d : d < 0 ? Math.max(d, -4) : Math.min(d, 1);
    return at;
  }
  let marksNow = {};   // villager id -> '!' or '?' (the house: marks)
  const npcDefs = new Map();   // villager id -> its description in the places (body, look, role, seed)
  const v = new THREE.Vector3(), p = new THREE.Vector3();
  let onCrank = null;
  // the floor a seated one's seat stands on (a place's floor, else the land: levels.js)
  const floorUnder = (x, z, y) => { const h = places && places.levels ? places.levels.stand(x, z, y + 0.3) : null; return h === null || h === undefined ? ground.height(x, z) : h; };
  const sinking = [];   // fallen foes on their way into the ground: {obj, t, y}
  const SINK = 0.4, SINK_S = 1.2;
  // a foe's bar is always there; anyone else's only while it is hurt
  function showHp(r, cur, max) {
    if (!(max > 0)) return;
    r.hp = [Math.max(0, cur), max];
    r.bar.classList.toggle('on', r.foe || cur < max);
    r.bar.style.setProperty('--k', Math.max(0, Math.min(1, cur / max)));
  }

  /** a creature's body in place of the nothing that stood there (creatures.js); none if its model is not there */
  function embody(m, r) {
    const pr = Promise.all([creatures.make(m.model, m.scale > 0 ? m.scale : 1), creatures.size(m.model)]).then(([body, size]) => {
      if (all.get(m.id) !== r) return;
      const k = m.scale > 0 ? m.scale : 1;
      r.tall = size.height * k; r.reach = size.length * k / 2; r.wide = Math.max(0.4, size.length * k * 0.45);
      if (!body) return;
      body.obj.position.copy(r.obj.position);
      scene.remove(r.obj);
      r.body = body; r.obj = body.obj;
      if (r.fallen) body.down(true);
      scene.add(r.obj);
    }).catch(e => console.warn('creature', m.model, e));
    loading.add(pr);
    pr.finally(() => { loading.delete(pr); loaded++; });
  }

  /** put the person of r together (again, after a new look), in place of what stood there */
  function dress(m, r) {
    const npc = r.npc;
    const n = (r.dressing = (r.dressing || 0) + 1);
    // (a foe is no villager of the place: rolled from its figure's name, dressed as the house says)
    const pr = personFor(contentBase, m, npc ? (npcDefs.get(m.figure) || { id: m.figure || String(m.id), seed: m.figure || String(m.id), wear: m.wear }) : null, (!npc || (!r.foe && !r.beast)) && CODE_PEOPLE).then(g => {
      if (!g || all.get(m.id) !== r || n !== r.dressing) return;
      // villagers' yaw faces them (atan2(dx, dz)); a player's yaw is where its camera looks (-Z): turned round
      const body = createBody(g, { yawBase: npc ? 0 : Math.PI, own: true, faceLook: !npc, arms: !npc });
      body.obj.position.copy(r.obj.position);
      body.obj.rotation.copy(r.obj.rotation);
      scene.remove(r.obj);
      r.body = body;
      if (!npc) body.draw(r.msg.drawn !== false);   // (raiders and guards always have theirs out)
      if (!npc || r.msg.hold) body.held(r.msg.hold);
      if (r.blocking) body.block(true);
      if (r.fallen) body.down(true);
      r.obj = body.obj;
      scene.add(r.obj);
    });
    loading.add(pr);
    pr.finally(() => { loading.delete(pr); loaded++; });
  }

  return {
    spawn(m) {
      if (all.has(m.id)) return;
      // (a creature of the wild is a foe like a raider, with a body of its own kind: nothing stands in for it)
      const beast = m.kind === 'beast';
      const hue = ((m.id * 0.618034) % 1);
      const obj = beast ? new THREE.Group() : figure(hue);
      scene.add(obj);
      const npc = m.kind === 'npc' || beast, foe = beast || (npc && !!m.foe);
      const label = document.createElement('div'); label.className = 'nametag' + (foe ? ' foe' : '') + (foe && m.boss ? ' boss' : '');   // (a boss: its name over a wider bar)
      label.textContent = m.name || (m.tag ? '@' + m.tag : 'guest');
      const bar = document.createElement('i'); bar.className = 'hpbar'; bar.appendChild(document.createElement('b')); label.appendChild(bar);
      // (a villager with a quest to give or to take: the house's mark before its name)
      const mark = document.createElement('em'); mark.className = 'mark'; mark.textContent = npc && !foe ? marksNow[m.id] || '' : ''; label.prepend(mark);
      hudEl.appendChild(label);
      // actAt: when it began what it does now (the house says how long ago: since), null if not known
      const r = { obj, tag: m.tag, name: m.name, npc, foe, beast, tall: beast ? 1 : 1.75, reach: 0, wide: 0.55, bar, mark, hp: null, samples: [], label, body: null, talkUntil: 0, msg: m,
        act: null, actAt: m.since >= 0 ? performance.now() - m.since * 1000 : null };
      all.set(m.id, r);
      r.fallen = !!m.down;   // one who lies as it comes into view (the house says)
      if (Array.isArray(m.hp)) showHp(r, m.hp[0], m.hp[1]);
      if (contentBase) { if (beast) embody(m, r); else dress(m, r); }
    },
    despawn(m) {
      const r = all.get(m.id); if (!r) return;
      r.label.remove(); all.delete(m.id);
      // a fallen foe sinks into the ground before it is gone
      if (r.foe && r.fallen && r.obj.visible) sinking.push({ obj: r.obj, t: 0, y: r.obj.position.y }); else scene.remove(r.obj);
    },
    /** a player chose a new look: put the person together again */
    setLook(id, look) {
      const r = all.get(id); if (!r || r.npc) return;
      r.msg = { ...r.msg, look };
      if (contentBase) dress(r.msg, r);
    },
    /** someone's blow, flinch and fall (figure.js); strike: seconds until the blow lands (0: nothing to show) */
    strike(id, skill, hand) { const r = all.get(id); return r && r.body ? r.body.strike(skill, hand) : 0; },
    /** a player drew its weapons or put them away / holds its shield up or lets it down / strikes with the shield (figure.js) */
    draw(id, on) { const r = all.get(id); if (!r || r.npc) return; r.msg = { ...r.msg, drawn: !!on }; if (r.body && r.body.draw) r.body.draw(!!on); },
    block(id, on) { const r = all.get(id); if (!r) return; r.blocking = !!on; if (r.body && r.body.block) r.body.block(r.blocking); },
    bash(id) { const r = all.get(id); return r && r.body && r.body.bash ? r.body.bash() : 0; },
    struck(id) { const r = all.get(id); if (r && r.body) r.body.struck(); },
    /** work a player does for a while (figure.js work; creatures do none) */
    work(id, what, dur) { const r = all.get(id); if (r && r.body && r.body.work) r.body.work(what, dur); },
    /** (a villager gets up where it fell; a player is up again elsewhere) */
    down(id, on) { const r = all.get(id); if (!r) return; r.fallen = !!on; if (r.body) r.body.down(r.fallen, r.npc); },
    /** how much life someone has left (the house says with each blow): the small bar under its name */
    setHp(id, cur, max) { const r = all.get(id); if (r) showHp(r, cur, max); },
    /** it was healed by n (its bar follows, as far as its life is known here) */
    healed(id, n) { const r = all.get(id); if (r && r.hp) showHp(r, Math.min(r.hp[1], r.hp[0] + n), r.hp[1]); },
    /** the priest's gesture (figure.js cast) */
    cast(id) { const r = all.get(id); return r && r.body ? r.body.cast() : 0; },
    /** a point over someone's head (for what rises there: numbers), or null */
    top(id) { const r = all.get(id); return r ? r.obj.position.clone().setY(r.obj.position.y + (r.beast ? r.tall + 0.25 : 2.0)) : null; },
    /** where someone stands (the figure's place), or null */
    where(id) { const r = all.get(id); return r ? r.obj.position : null; },
    /** what a player holds changed ({main, off}; figure.js held) */
    setHold(id, hold) {
      const r = all.get(id); if (!r) return;
      r.msg = { ...r.msg, hold };
      if (r.body) r.body.held(hold);
    },
    /** how often the house steps (welcome.hz) */
    setHz(hz) { if (hz > 0) period = 1000 / hz; ahead = null; },
    /** (dev) stamp the snapshots by the house's tick (as is), or by when they arrive (as it was) */
    byTick(on) { byTick = !!on; ahead = null; for (const r of all.values()) r.samples.length = 0; },
    /** tick: the house's, of this snapshot */
    snap(list, tick) {
      const t = houseTime(tick);   // on the house's clock; + ahead: on this one
      for (const e of list) {
        const r = all.get(e.id); if (!r) continue;
        r.samples.push({ t, x: e.x, y: e.y, z: e.z, yaw: e.yaw, pitch: e.pitch || 0, anim: e.anim || 0 });
        const act = actOf(r.npc, e.anim || 0);
        if (r.act !== null && act !== r.act) r.actAt = t + ahead;
        r.act = act;
        if (r.samples.length > 30) r.samples.splice(0, r.samples.length - 30);
      }
    },
    /** the house's marks, the whole set: which villager has a quest to give ('!') or to take ('?') */
    marks(map) {
      marksNow = map && typeof map === 'object' ? map : {};
      for (const [id, r] of all) if (r.mark) r.mark.textContent = r.npc && !r.foe ? marksNow[id] || '' : '';
    },
    /** what a villager of the place is called, by its id there (rules name villagers so); null if it is not known */
    villagerName(fid) { const n = npcDefs.get(fid); return (n && n.name) || null; },
    /** is this one (as the house numbers it) a rune scholar: a villager whose place says it fuses? */
    fuses(id) { const r = all.get(id), n = r && r.npc && !r.foe ? npcDefs.get(r.msg.figure) : null; return !!(n && n.fuses); },
    /** the villagers' descriptions (places.npcs), to make each as it is written */
    people(list) { for (const n of list || []) npcDefs.set(n.id, n); },
    /** the file in which the villager speaks this line of its (tools/bake/voices.py), or null: it has no voice */
    voiceFile(id, text) {
      const r = all.get(id), n = r && npcDefs.get(r.msg.figure), i = n && n.voice && n.lines ? n.lines.indexOf(text) : -1;
      return i < 0 || !n.place ? null : `${contentBase}/core/places/voice/${n.place}/${n.id}_${i}.mp3`;
    },
    /**
     * The house's word that a thing lies at (x, z) now (put) or is gone from there: whoever is setting it down (or
     * taking it up) there lets go (has it) now. Returns where its hands had it ({x, y, z, yaw}), or null.
     */
    handover(kind, x, z, put) {
      for (const r of all.values()) {
        if (!r.body || !r.obj.visible || Math.hypot(r.obj.position.x - x, r.obj.position.z - z) > 1.6) continue;
        const h = r.body.handover(put, kind);
        if (h) return h === true ? null : h;
      }
      return null;
    },
    /** (dev) the one whose name or tag holds this text: {obj, body, samples, ...} */
    peek(text) { for (const r of all.values()) if ((r.name || r.tag || '').includes(text)) return r; return null; },
    /** is someone (a villager, another player) at (x, z), within d metres? */
    anyAt(x, z, d) {
      for (const r of all.values()) if (r.samples.length && Math.hypot(r.obj.position.x - x, r.obj.position.z - z) < d) return true;
      return false;
    },
    /** who turns the well's crank says where its handle is */
    onCrank(fn) { onCrank = fn; },
    /** a villager speaks: it gestures for a while */
    talking(id, ms = 5000) { const r = all.get(id); if (r) r.talkUntil = performance.now() + ms; },
    update(now, dt = 0.016) {
      const t = now - DELAY - (ahead || 0);   // on the house's clock (the samples' t)
      if (!view) { view = new THREE.Frustum(); vm = new THREE.Matrix4(); seen = new THREE.Sphere(new THREE.Vector3(), SHADOW_SEEN); }
      // the places below move by the clock: so does the speed the bodies measure (dt is capped)
      const span = Math.min(1, (now - (lastNow || now)) / 1000); lastNow = now;
      creatures.frame();
      for (let i = sinking.length - 1; i >= 0; i--) {
        const s = sinking[i]; s.t += span;
        if (s.t >= SINK_S) { scene.remove(s.obj); sinking.splice(i, 1); } else s.obj.position.y = s.y - SINK * s.t / SINK_S;
      }
      view.setFromProjectionMatrix(vm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const r of all.values()) {
        const s = r.samples; if (!s.length) continue;
        let a = s[0], b = s[s.length - 1];
        for (let i = 0; i < s.length - 1; i++) if (s[i].t <= t && s[i + 1].t >= t) { a = s[i]; b = s[i + 1]; break; }
        let k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
        // onto a seat and off it the house moves one at once (the clips bridge the step): no sliding there
        const act = actOf(r.npc, b.anim), actA = actOf(r.npc, a.anim);
        if (act !== actA && (act === 2 || act === 10 || actA === 2 || actA === 10)) k = 1;
        p.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
        let dy = b.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        let yaw = a.yaw + dy * k;
        if (r.body) {
          const near = camera.position.distanceTo(p) < FIGURE_NEAR;
          r.obj.visible = near;
          // a villager's anim: bits 0-1 how it moves, bit 2 it talks (with act 15: it takes up a bucket, not logs), bits 4-7 what it does
          // a player's: bits 0-2 how it moves, bit 3 in the air, bits 4-7 seated (2) or standing up (10)
          const flag = r.npc && (b.anim & 4) !== 0, sits = act === 2 || act === 10;
          const seat = sits && (!r.npc || act === 10) ? nearest(seats, p.x, p.z, 0.45) : null;
          // a seated player turns its head (the yaw sent), not its body: that faces as the seat does
          let head = null;
          if (seat && !r.npc) {
            const face = seat.yaw + Math.PI;
            head = { yaw: Math.atan2(Math.sin(yaw - face), Math.cos(yaw - face)), pitch: a.pitch + (b.pitch - a.pitch) * k };
            yaw = face;
          }
          // the seat's height over the clips' seat (the house has the seated there); how long it has been at its act
          const lift = sits && ground ? p.y - floorUnder(p.x, p.z, p.y) : 0;
          const since = r.actAt !== null ? Math.max(0, (now - DELAY - r.actAt) / 1000) : undefined;
          if (near) r.body.update(p, yaw, r.npc ? { mode: b.anim & 3, air: false, talk: now < r.talkUntil || (flag && act !== 15), act, bucket: flag,
              since, lift, seated: !!seat, kind: act === 14 ? nearest(stores, p.x, p.z, 1.6)?.kind : undefined }
            : { mode: sits ? 0 : b.anim & 7, air: !sits && (b.anim & 8) !== 0, talk: false, act, since, lift, head }, dt, span);
          else r.obj.position.copy(p);
          const cast = near && view.intersectsSphere(seen.set(p, SHADOW_SEEN));
          if (cast !== r.cast) { r.cast = cast; castShadows(r.obj, cast); }
          if (near && act === 13 && onCrank) { const a = r.body.crank(); if (a !== null) onCrank(a); }
        } else {
          r.obj.position.copy(p);
          r.obj.rotation.y = yaw;
        }
        v.copy(r.obj.position); v.y += r.beast ? r.tall + 0.3 : 2.05; v.project(camera);
        const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && camera.position.distanceTo(r.obj.position) < 25;
        r.label.style.display = vis ? '' : 'none';
        if (vis) { r.label.style.left = `${(v.x + 1) / 2 * hudEl.clientWidth}px`; r.label.style.top = `${(1 - v.y) / 2 * hudEl.clientHeight}px`; }
      }
    },
    /** the nearest villager within d metres of (x, z): {id, name} or null */
    /** the villager the camera looks at (the crosshair on or near the body), within d metres, or null */
    aimedNpc(cam, d = 3.5, foes = false) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), v = new THREE.Vector3();
      let best = null, bs = 0;
      for (const [id, r] of all) {
        if (!r.npc || !r.samples.length || r.foe !== foes || (foes && r.fallen)) continue;
        // (a creature: its own middle, and reach to its near end, not its middle)
        v.set(r.obj.position.x, r.obj.position.y + (r.beast ? r.tall * 0.55 : 1.2), r.obj.position.z).sub(cam.position);
        const dist = v.length(); if (dist > d + r.reach || dist < 0.1) continue;
        // how far off the line of sight the body's middle is, in metres there: a body is ~0.5 m wide and 1.8 tall
        const along = v.dot(f); if (along <= 0) continue;
        const off = Math.sqrt(Math.max(0, dist * dist - along * along));
        const score = 1 - off / r.wide;
        if (score > bs) { bs = score; best = { id, name: r.name }; }
      }
      return best;
    },
    /** another player the camera looks at, within d metres (for what one does to a friend), or null */
    aimedPlayer(cam, d = 7) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), v = new THREE.Vector3();
      let best = null, bs = 0;
      for (const [id, r] of all) {
        if (r.npc || !r.samples.length || r.fallen) continue;
        v.set(r.obj.position.x, r.obj.position.y + 1.2, r.obj.position.z).sub(cam.position);
        const dist = v.length(); if (dist > d || dist < 0.1) continue;
        const along = v.dot(f); if (along <= 0) continue;
        const score = 1 - Math.sqrt(Math.max(0, dist * dist - along * along)) / 0.55;
        if (score > bs) { bs = score; best = { id, name: r.tag ? '@' + r.tag : 'guest' }; }
      }
      return best;
    },
    /** what a player fights with, by what its main hand holds (the swing to show for its rune's blow) */
    skillOf(id) { const r = all.get(id), m = r && r.msg && r.msg.hold && r.msg.hold.main && r.msg.hold.main.model; return m === 'sword' || m === 'axe' || m === 'mace' ? m : 'unarmed'; },
    /** a being cannot act for s seconds (the house: state.stun): said under its name for that long */
    stun(id, s) {
      const r = all.get(id); if (!r) return;
      if (!r.stunEl) { r.stunEl = document.createElement('i'); r.stunEl.className = 'stun'; r.label.appendChild(r.stunEl); }
      clearTimeout(r.stunTimer); r.stunEl.textContent = s > 0 ? 'stunned' : '';
      if (s > 0) r.stunTimer = setTimeout(() => { r.stunEl.textContent = ''; }, s * 1000);
    },
    /** the foe the camera looks at (found as a villager is), one that still stands */
    aimedFoe(cam, d = 3.5) { return this.aimedNpc(cam, d, true); },
    nearestNpc(x, z, d) {
      let best = null;
      for (const [id, r] of all) {
        if (!r.npc || !r.samples.length) continue;
        const e = Math.hypot(r.obj.position.x - x, r.obj.position.z - z);
        if (e < d) { d = e; best = { id, name: r.name }; }
      }
      return best;
    },
    get count() { return all.size; },
    /** the other players near: where they stand and their names (the map) */
    players() { const out = []; for (const r of all.values()) if (!r.npc && !r.foe && r.obj) out.push({ x: r.obj.position.x, z: r.obj.position.z, name: r.tag ? '@' + r.tag : r.name || '' }); return out; },
    /** everyone's figure, as it stands in the picture (the ship moves those aboard: main.js) */
    each(fn) { for (const r of all.values()) if (r.obj) fn(r.obj); },
    /** the figures asked for so far: {done, total}; ready() when none is still loading */
    figures() { return { done: loaded, total: loaded + loading.size }; },
    ready() { return Promise.all([...loading]); },
  };
}
