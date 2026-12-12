// What a fight shows that is no figure: the practice dummies of a place (straw on a post; the house keeps them and
// rolls every blow: server) and the numbers that rise over what was struck. Everything here is made from code.

import * as THREE from 'three';

const MATS = {};
const mat = (name, hex, rough) => (MATS[name] ||= new THREE.MeshStandardMaterial({ color: hex, roughness: rough }));

/** a practice dummy: its foot at the origin (the post goes 0.3 m into the ground), 1.74 m tall, within 0.35 m of its middle */
function makeDummy() {
  const g = new THREE.Group();
  const wood = mat('wood', 0x6b4a2c, 0.85), sack = mat('sack', 0xb09a6a, 0.95), straw = mat('straw', 0xc9a95a, 1), rope = mat('rope', 0x7a6440, 0.9);
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  add(new THREE.CylinderGeometry(0.05, 0.055, 1.8, 10), wood, 0, 0.6, 0);                                   // the post: -0.3 .. 1.5
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.56, 8).rotateZ(Math.PI / 2), wood, 0, 1.33, 0);           // the cross arm
  add(new THREE.CylinderGeometry(0.17, 0.14, 0.62, 14), sack, 0, 1.09, 0);                                 // the body: 0.78 .. 1.40
  add(new THREE.SphereGeometry(0.14, 14, 10), sack, 0, 1.6, 0);                                            // the head: 1.46 .. 1.74
  add(new THREE.TorusGeometry(0.152, 0.014, 6, 18).rotateX(Math.PI / 2), rope, 0, 0.9, 0);                 // tied at the waist
  add(new THREE.TorusGeometry(0.062, 0.012, 6, 14).rotateX(Math.PI / 2), rope, 0, 1.43, 0);                // and at the neck
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.03, 0.055, 0.12, 8).rotateZ(s * Math.PI / 2), straw, s * 0.27, 1.33, 0);   // straw at the arm's ends
  return g;
}

/** list: places.js dummies ({id, x, y, z, yaw}) */
export function createDummies(scene, list) {
  const all = new Map();
  for (const d of list || []) {
    const obj = makeDummy();
    obj.position.set(d.x, d.y, d.z); obj.rotation.y = d.yaw || 0;
    scene.add(obj);
    all.set(d.id, { ...d, obj, t: -1, dir: 1 });
  }
  return {
    has(id) { return all.has(id); },
    /** where a number over it starts (its head's top) */
    top(id) { const d = all.get(id); return d ? new THREE.Vector3(d.x, d.y + 1.8, d.z) : null; },
    /** struck: it sways a moment (from: where the blow came from, so it leans away first) */
    hit(id, from = null) {
      const d = all.get(id); if (!d) return;
      d.t = 0;
      // about its own x axis: away from the striker if that one stands before or behind it
      d.dir = from ? (Math.sign((from.x - d.x) * Math.sin(d.yaw || 0) + (from.z - d.z) * Math.cos(d.yaw || 0)) || 1) * -1 : 1;
    },
    update(dt) {
      for (const d of all.values()) {
        if (d.t < 0) continue;
        d.t += dt;
        if (d.t > 1.4) { d.t = -1; d.obj.rotation.x = 0; continue; }
        d.obj.rotation.x = d.dir * 0.09 * Math.exp(-4 * d.t) * Math.sin(13 * d.t);
      }
    },
  };
}

/** the numbers (and "miss", "dodged") that rise over what was struck: in the HUD layer, like the name tags */
export function createFloats(hudEl, camera) {
  const live = [], v = new THREE.Vector3();
  const LIFE = 1.1, RISE = 0.6;
  return {
    add(pos, text, cls = '') {
      if (!pos) return;
      const el = document.createElement('div'); el.className = 'floater ' + cls; el.textContent = text;
      hudEl.appendChild(el);
      live.push({ el, pos: pos.clone(), t: 0 });
    },
    update(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const f = live[i]; f.t += dt;
        if (f.t >= LIFE) { f.el.remove(); live.splice(i, 1); continue; }
        const k = f.t / LIFE;
        v.copy(f.pos); v.y += RISE * (1 - (1 - k) * (1 - k)); v.project(camera);
        const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
        f.el.style.display = vis ? '' : 'none';
        if (vis) { f.el.style.left = `${(v.x + 1) / 2 * hudEl.clientWidth}px`; f.el.style.top = `${(1 - v.y) / 2 * hudEl.clientHeight}px`; f.el.style.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4; }
      }
    },
  };
}

/** a healing's light: a soft glow that swells and fades where the healer stands (one sprite each, no light, no shadow) */
export function createPulses(scene) {
  const live = [], LIFE = 0.8;
  let tex = null;
  const texture = () => {
    if (tex) return tex;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,244,200,1)'); grad.addColorStop(0.4, 'rgba(255,226,150,0.45)'); grad.addColorStop(1, 'rgba(255,220,140,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  return {
    add(pos) {
      if (!pos) return;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
      s.position.set(pos.x, pos.y + 1.3, pos.z); s.scale.setScalar(0.6);
      scene.add(s); live.push({ s, t: 0 });
    },
    update(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const p = live[i]; p.t += dt;
        if (p.t >= LIFE) { scene.remove(p.s); p.s.material.dispose(); live.splice(i, 1); continue; }
        const k = p.t / LIFE;
        p.s.scale.setScalar(0.6 + 2.0 * (1 - (1 - k) * (1 - k))); p.s.material.opacity = 0.8 * (1 - k);
      }
    },
  };
}
