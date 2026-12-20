// What lies about because someone set it down, as the house says (welcome.things, thing, unthing): a pile of
// firewood (n armfuls of four logs, piled three wide, each row in the grooves of the one below) or a bucket. The pile
// is no deeper than one armful: who sets it down stands a step from its middle. The house's word is shown as late as the people are
// (remotes.js draws them 120 ms behind), so that hands and ground agree; an armful that was just let go glides from
// the hands to its place on the stack. The player cannot walk through them (circles).

import * as THREE from 'three';
import { makeTool, BAIL, LOG_R } from './figure.js';
import { shadowWhereSeen } from './seen.js';

const DELAY = 120;                            // as remotes.js
const RADIUS = { wood: 0.32, bucket: 0.17 }, BODY = 0.32;   // a thing's circle; the player's (as places.js collide)
// the pile: rows of three and two logs in turn, 9.5 cm apart (as the armful's are), each row in the grooves below
const APART = 0.095, PITCH = Math.sqrt(4 * LOG_R * LOG_R - APART * APART / 4), MOST = 12, SINK = 0.005;
const GLIDE = 0.3;                            // seconds from the hands to its place
const _v = new THREE.Vector3();

/** where the j-th log of a pile lies, in the pile's frame: [y, z] (the logs lie along x) */
function slot(j) {
  const pair = Math.floor(j / 5), k = j % 5, row = pair * 2 + (k < 3 ? 0 : 1);
  // (the first of a row of two lies where an armful's fourth log lies: one armful on the ground is the armful)
  return [LOG_R - SINK + row * PITCH, k < 3 ? (k - 1) * APART : (k - 3.5) * APART];
}

// four stakes hold the pile's sides (the outer logs of a row of three lie on the shoulders of the two below)
const STAKE = { r: 0.016, h: 0.46, x: 0.17, z: 1.5 * APART + 0.018 };
let stakeMat = null, stakeGeo = null;
function stakes() {
  stakeMat ||= new THREE.MeshStandardMaterial({ color: 0x57432f, roughness: 1 });
  stakeGeo ||= new THREE.CylinderGeometry(STAKE.r * 0.8, STAKE.r, STAKE.h + 0.1, 6);
  const g = new THREE.Group();
  [[-1, -1, 0.03], [1, -1, -0.02], [-1, 1, -0.03], [1, 1, 0.02]].forEach(([sx, sz, lean]) => {
    const m = new THREE.Mesh(stakeGeo, stakeMat);
    m.position.set(sx * STAKE.x, STAKE.h / 2 - 0.05, sz * STAKE.z); m.rotation.x = -sz * Math.abs(lean);   // driven in 10 cm, leaning out a hair
    m.castShadow = m.receiveShadow = true; g.add(m);
  });
  return g;
}

function piece(kind) {
  const m = makeTool(kind);
  m.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
  return m;
}

export function createThings(scene) {
  const all = new Map();    // id -> {id, kind, x, y, z, yaw, n, group, parts}
  const queue = [];         // the house's words, each shown at its time
  const gliding = [];       // pieces on their way from the hands: {mesh, from, to, yaw0, logs, t}
  let onHand = null;

  /** an armful as the i-th of a pile: its four logs in their places there (as carried: in `was`, for the way there) */
  function pile(mesh, i) {
    const was = [];
    mesh.children.forEach((log, k) => {
      const [y, z] = slot(i * 4 + k);
      was.push({ log, y0: log.position.y, z0: log.position.z, tw: log.rotation.y, y, z });
      log.position.y = y; log.position.z = z; log.rotation.y = 0;   // (straight: side by side nothing may cross)
    });
    return was;
  }
  function settle(mesh, to, from, logs = null) {
    if (!from) { mesh.position.set(to.x, to.y, to.z); mesh.rotation.y = to.yaw; return; }
    // logs look the same turned half round: the shorter way
    let d = from.yaw - to.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    if (d > Math.PI / 2) d -= Math.PI; else if (d < -Math.PI / 2) d += Math.PI;
    mesh.position.copy(from.pos); mesh.rotation.y = to.yaw + d;
    // (the logs begin as they lay in the arms, about the armful's middle)
    if (logs) for (const l of logs) { l.log.position.y = l.y0; l.log.position.z = l.z0; l.log.rotation.y = l.tw; }
    gliding.push({ mesh, from: from.pos.clone(), to, yaw0: to.yaw + d, logs, t: 0 });
  }

  /** the thing as the house says it is now; hand: where the hands that set it down had it (world), or null */
  function apply(m, hand = null) {
    const kind = m.kind === 'bucket' ? 'bucket' : 'wood', n = kind === 'wood' ? Math.max(1, Math.min(MOST, m.n | 0 || 1)) : 1;
    let t = all.get(m.id);
    if (t && t.kind !== kind) { drop(m.id); t = null; }
    if (!t) {
      t = { id: m.id, kind, n: 0, group: new THREE.Group(), parts: [] };
      if (kind === 'wood') t.group.add(stakes());
      scene.add(t.group); all.set(m.id, t);
      shadowWhereSeen(t.group, null, 1.5);   // seen.js: a pile behind the camera throws no shadow
    }
    t.x = m.x; t.y = m.y; t.z = m.z; t.yaw = m.yaw || 0;
    t.group.position.set(m.x, m.y, m.z); t.group.rotation.y = t.yaw;
    t.group.updateMatrixWorld(true);
    const from = hand && hand.x !== undefined ? { pos: t.group.worldToLocal(_v.set(hand.x, hand.y, hand.z)).clone(), yaw: hand.yaw - t.yaw } : null;
    while (t.parts.length > n) {
      const p = t.parts.pop(), g = gliding.findIndex(e => e.mesh === p);
      if (g >= 0) gliding.splice(g, 1);
      p.removeFromParent();
    }
    while (t.parts.length < n) {
      const p = piece(kind), i = t.parts.length;
      t.group.add(p); t.parts.push(p);
      // only the last one put on comes from the hands
      if (kind === 'bucket') settle(p, { x: 0, y: BAIL, z: 0, yaw: 0 }, from);
      else { const logs = pile(p, i); settle(p, { x: 0, y: 0, z: 0, yaw: 0 }, i === n - 1 ? from : null, logs); }
    }
    t.n = n;
  }
  function drop(id) {
    const t = all.get(id); if (!t) return;
    for (let i = gliding.length - 1; i >= 0; i--) if (t.parts.includes(gliding[i].mesh)) gliding.splice(i, 1);
    scene.remove(t.group); all.delete(id);
  }
  const hand = (kind, x, z, put) => onHand ? onHand(kind, x, z, put) : null;

  return {
    /** who sets down or takes up is told (remotes.js): fn(kind, x, z, put) -> where the hands had it, or null */
    onHand(fn) { onHand = fn; },
    /** all there is (welcome), at once */
    set(list) {
      for (const id of [...all.keys()]) drop(id);
      queue.length = 0;
      for (const m of list || []) apply(m);
    },
    /** a thing is new or changed / a thing is gone: shown when the people are that far */
    thing(m) { queue.push({ at: performance.now() + DELAY, m }); },
    unthing(m) { queue.push({ at: performance.now() + DELAY, m, gone: true }); },
    update(dt) {
      const now = performance.now();
      while (queue.length && queue[0].at <= now) {
        const { m, gone } = queue.shift(), t = all.get(m.id);
        if (gone) { if (t) { hand(t.kind, t.x, t.z, false); drop(m.id); } continue; }
        const n = m.kind === 'bucket' ? 1 : m.n | 0 || 1, had = t ? t.n : 0;
        apply(m, n > had ? hand(m.kind, m.x, m.z, true) : n < had ? (hand(m.kind, m.x, m.z, false), null) : null);
      }
      for (let i = gliding.length - 1; i >= 0; i--) {
        const g = gliding[i]; g.t = Math.min(1, g.t + dt / GLIDE);
        const e = g.t * g.t * (3 - 2 * g.t);
        g.mesh.position.set(g.from.x + (g.to.x - g.from.x) * e, g.from.y + (g.to.y - g.from.y) * e, g.from.z + (g.to.z - g.from.z) * e);
        g.mesh.rotation.y = g.yaw0 + (g.to.yaw - g.yaw0) * e;
        if (g.logs) for (const l of g.logs) { l.log.position.y = l.y0 + (l.y - l.y0) * e; l.log.position.z = l.z0 + (l.z - l.z0) * e; l.log.rotation.y = l.tw * (1 - e); }
        if (g.t >= 1) gliding.splice(i, 1);
      }
    },
    /** push the player (a circle) out of every thing; returns the corrected [x, z] */
    collide(x, z) {
      for (const t of all.values()) {
        const r = RADIUS[t.kind] + BODY, dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d > 1e-6) { x = t.x + dx / d * r; z = t.z + dz / d * r; } else x = t.x + r;
      }
      return [x, z];
    },
    get count() { return all.size; },
    list() { return [...all.values()].map(({ id, kind, x, y, z, yaw, n }) => ({ id, kind, x, y, z, yaw, n })); },
  };
}
