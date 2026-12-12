// Other players and the villagers, as the house sends them: drawn 120 ms behind and moved smoothly between the
// samples. Everyone is a person from a recipe (figure.js): villagers as their place describes them (or rolled from
// their seed and role), players as they chose to look (or rolled from their id: the same on every screen); the
// capsule only until the person is put together.

import * as THREE from 'three';
import { personFor, createBody } from './figure.js';

const DELAY = 120;
const FIGURE_NEAR = 70;     // closer than this a baked figure is drawn and moved; farther the mixer rests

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
  const npcDefs = new Map();   // villager id -> its description in the places (body, look, role, seed)
  const v = new THREE.Vector3(), p = new THREE.Vector3();
  let onCrank = null;

  /** put the person of r together (again, after a new look), in place of what stood there */
  function dress(m, r) {
    const npc = r.npc;
    const n = (r.dressing = (r.dressing || 0) + 1);
    const pr = personFor(contentBase, m, npc ? (npcDefs.get(m.figure) || { id: m.figure || String(m.id) }) : null).then(g => {
      if (!g || all.get(m.id) !== r || n !== r.dressing) return;
      // villagers' yaw faces them (atan2(dx, dz)); a player's yaw is where its camera looks (-Z): turned round
      const body = createBody(g, { yawBase: npc ? 0 : Math.PI, own: true, faceLook: !npc });
      body.obj.position.copy(r.obj.position);
      body.obj.rotation.copy(r.obj.rotation);
      scene.remove(r.obj);
      r.body = body;
      if (!npc) body.held(r.msg.hold);
      r.obj = body.obj;
      scene.add(r.obj);
    });
    loading.add(pr);
    pr.finally(() => { loading.delete(pr); loaded++; });
  }

  return {
    spawn(m) {
      if (all.has(m.id)) return;
      const hue = ((m.id * 0.618034) % 1);
      const obj = figure(hue);
      scene.add(obj);
      const label = document.createElement('div'); label.className = 'nametag'; label.textContent = m.name || (m.tag ? '@' + m.tag : 'guest');
      hudEl.appendChild(label);
      const npc = m.kind === 'npc';
      // actAt: when it began what it does now (the house says how long ago: since), null if not known
      const r = { obj, tag: m.tag, name: m.name, npc, samples: [], label, body: null, talkUntil: 0, msg: m,
        act: null, actAt: m.since >= 0 ? performance.now() - m.since * 1000 : null };
      all.set(m.id, r);
      if (contentBase) dress(m, r);
    },
    despawn(m) {
      const r = all.get(m.id); if (!r) return;
      scene.remove(r.obj); r.label.remove(); all.delete(m.id);
    },
    /** a player chose a new look: put the person together again */
    setLook(id, look) {
      const r = all.get(id); if (!r || r.npc) return;
      r.msg = { ...r.msg, look };
      if (contentBase) dress(r.msg, r);
    },
    /** what a player holds changed ({main, off}; figure.js held) */
    setHold(id, hold) {
      const r = all.get(id); if (!r || r.npc) return;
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
      // the places below move by the clock: so does the speed the bodies measure (dt is capped)
      const span = Math.min(1, (now - (lastNow || now)) / 1000); lastNow = now;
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
          const lift = sits && ground ? p.y - ground.height(p.x, p.z) : 0;
          const since = r.actAt !== null ? Math.max(0, (now - DELAY - r.actAt) / 1000) : undefined;
          if (near) r.body.update(p, yaw, r.npc ? { mode: b.anim & 3, air: false, talk: now < r.talkUntil || (flag && act !== 15), act, bucket: flag,
              since, lift, seated: !!seat, kind: act === 14 ? nearest(stores, p.x, p.z, 1.6)?.kind : undefined }
            : { mode: sits ? 0 : b.anim & 7, air: !sits && (b.anim & 8) !== 0, talk: false, act, since, lift, head }, dt, span);
          else r.obj.position.copy(p);
          if (near && act === 13 && onCrank) { const a = r.body.crank(); if (a !== null) onCrank(a); }
        } else {
          r.obj.position.copy(p);
          r.obj.rotation.y = yaw;
        }
        v.copy(r.obj.position); v.y += 2.05; v.project(camera);
        const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && camera.position.distanceTo(r.obj.position) < 25;
        r.label.style.display = vis ? '' : 'none';
        if (vis) { r.label.style.left = `${(v.x + 1) / 2 * hudEl.clientWidth}px`; r.label.style.top = `${(1 - v.y) / 2 * hudEl.clientHeight}px`; }
      }
    },
    /** the nearest villager within d metres of (x, z): {id, name} or null */
    /** the villager the camera looks at (the crosshair on or near the body), within d metres, or null */
    aimedNpc(cam, d = 3.5) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), v = new THREE.Vector3();
      let best = null, bs = 0;
      for (const [id, r] of all) {
        if (!r.npc || !r.samples.length) continue;
        v.set(r.obj.position.x, r.obj.position.y + 1.2, r.obj.position.z).sub(cam.position);
        const dist = v.length(); if (dist > d || dist < 0.1) continue;
        // how far off the line of sight the body's middle is, in metres there: a body is ~0.5 m wide and 1.8 tall
        const along = v.dot(f); if (along <= 0) continue;
        const off = Math.sqrt(Math.max(0, dist * dist - along * along));
        const score = 1 - off / 0.55;
        if (score > bs) { bs = score; best = { id, name: r.name }; }
      }
      return best;
    },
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
    /** the figures asked for so far: {done, total}; ready() when none is still loading */
    figures() { return { done: loaded, total: loaded + loading.size }; },
    ready() { return Promise.all([...loading]); },
  };
}
