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

export function createRemotes(scene, camera, hudEl, contentBase) {
  const all = new Map();   // id -> {obj, tag, samples, label, body}
  const loading = new Set();   // figures still coming (the curtain waits for them)
  let loaded = 0;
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
      const r = { obj, tag: m.tag, name: m.name, npc, samples: [], label, body: null, talkUntil: 0, msg: m };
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
    snap(list) {
      const t = performance.now();
      for (const e of list) {
        const r = all.get(e.id); if (!r) continue;
        r.samples.push({ t, x: e.x, y: e.y, z: e.z, yaw: e.yaw, anim: e.anim || 0 });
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
    /** who turns the well's crank says where its handle is */
    onCrank(fn) { onCrank = fn; },
    /** a villager speaks: it gestures for a while */
    talking(id, ms = 5000) { const r = all.get(id); if (r) r.talkUntil = performance.now() + ms; },
    update(now, dt = 0.016) {
      const t = now - DELAY;
      for (const r of all.values()) {
        const s = r.samples; if (!s.length) continue;
        let a = s[0], b = s[s.length - 1];
        for (let i = 0; i < s.length - 1; i++) if (s[i].t <= t && s[i + 1].t >= t) { a = s[i]; b = s[i + 1]; break; }
        const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
        p.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
        let dy = b.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const yaw = a.yaw + dy * k;
        if (r.body) {
          const near = camera.position.distanceTo(p) < FIGURE_NEAR;
          r.obj.visible = near;
          // a villager's anim: bits 0-1 how it moves, bit 2 it talks (with act 15: it takes up a bucket, not logs), bits 4-7 what it does
          const act = r.npc ? b.anim >> 4 : 0, flag = r.npc && (b.anim & 4) !== 0;
          if (near) r.body.update(p, yaw, r.npc ? { mode: b.anim & 3, air: false, talk: now < r.talkUntil || (flag && act !== 15), act, bucket: flag }
            : { mode: b.anim & 7, air: (b.anim & 8) !== 0, talk: false, act: 0 }, dt);
          if (near && act === 13 && onCrank) { const a = r.body.crank(); if (a !== null) onCrank(a); }
          else r.obj.position.copy(p);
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
