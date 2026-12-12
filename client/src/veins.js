// Veins: outcrops of rock with ore showing, where the world's list says (content/core/world/veins.json; the house
// knows the same list and decides what mining one gives). Made from code: a lump of rock set into the ground, a
// smaller one against it, nuggets of ore in the kind's colour sitting in its upper side; one mesh a vein. A vein
// that was mined out shows bare rock until the house's time for it is over (spent). Each is a solid for walking.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ROCK = '#6f6c66', ORE = { copper: '#4f8a6a', iron: '#7a3f28', tin: '#c9ccd0', stone: '#8a8780' };
const NAME = { copper: 'Copper vein', iron: 'Iron vein', tin: 'Tin vein', stone: 'Rock' };
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

/** a lump: an icosahedron pulled out of round (the same corner moves the same way in every face that shares it) */
function lump(r, sx, sy, sz, seed, colour) {
  const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.86 + 0.28 * hash(Math.round(x * 97) + seed, Math.round(y * 89) + Math.round(z * 83));
    p.setXYZ(i, x * k * sx, y * k * sy, z * k * sz);
    c[i * 3] = colour.r; c[i * 3 + 1] = colour.g; c[i * 3 + 2] = colour.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export function createVeins(scene, ground, contentBase, solids = null) {
  const all = new Map();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
  const rock = new THREE.Color(ROCK);
  function make(v, n) {
    const [x, z] = v.at, y = ground.height(x, z), ore = new THREE.Color(ORE[v.kind] || ROCK), seed = n * 13 + 5;
    const parts = [lump(0.6, 1, 0.93, 0.8, seed, rock).translate(0, 0.25, 0),
      lump(0.36, 1, 0.9, 1, seed + 3, rock).translate(0.38 * (hash(seed, 1) < 0.5 ? -1 : 1), 0.02, 0.26)];
    let rockVerts = parts[0].attributes.position.count + parts[1].attributes.position.count;
    // the ore: nuggets sitting in the big lump's upper side, half in the rock
    if (v.kind !== 'stone') for (let i = 0; i < 7; i++) {
      const a = hash(seed + i, 2) * Math.PI * 2, up = 0.25 + 0.7 * hash(seed + i, 3), h = Math.sqrt(1 - up * up);
      parts.push(lump(0.06 + 0.045 * hash(seed + i, 4), 1, 0.8, 1, seed + 20 + i, ore)
        .translate(Math.cos(a) * h * 0.6 * 0.97, 0.25 + up * 0.6 * 0.9, Math.sin(a) * h * 0.6 * 0.78));
    }
    const geo = mergeGeometries(parts);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z); mesh.rotation.y = hash(seed, 5) * Math.PI * 2;
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
    if (solids) solids.push([x, z, 0.52, 0.42, THREE.MathUtils.radToDeg(mesh.rotation.y)]);
    all.set(v.id, { id: v.id, kind: v.kind, name: NAME[v.kind] || 'Vein', x, y, z, mesh, rockVerts, ore, until: 0, bare: false });
  }
  const paint = (r, bare) => {
    if (r.bare === bare) return; r.bare = bare;
    const c = r.mesh.geometry.attributes.color, col = bare ? rock : r.ore;
    for (let i = r.rockVerts; i < c.count; i++) c.setXYZ(i, col.r, col.g, col.b);
    c.needsUpdate = true;
  };
  const ready = fetch(`${contentBase}/core/world/veins.json`).then(r => (r.ok ? r.json() : [])).then(list => {
    (Array.isArray(list) ? list : []).forEach((v, n) => { if (v && typeof v.id === 'string' && Array.isArray(v.at) && !all.has(v.id)) make(v, n); });
    for (const [id, s] of early) spend(id, s);
  }).catch(() => {});
  const early = [];
  function spend(id, seconds) {
    const r = all.get(id); if (!r) { early.push([id, seconds]); return; }
    r.until = performance.now() + seconds * 1000; paint(r, seconds > 0);
  }
  return {
    ready,
    /** the house: this vein is mined out for so many seconds (0: it shows ore again) */
    spend,
    update(now = performance.now()) { for (const r of all.values()) if (r.bare && now >= r.until) paint(r, false); },
    /** the vein the crosshair is on, within reach (a spent one too: `spent` says so) */
    aimed(cam, reach = 3.5) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), p = cam.position;
      let best = null, bd = 0.6;
      for (const r of all.values()) {
        const vx = r.x - p.x, vy = r.y + 0.35 - p.y, vz = r.z - p.z;
        if (Math.hypot(vx, vz) > reach) continue;
        const along = vx * f.x + vy * f.y + vz * f.z; if (along <= 0.1) continue;
        const d = Math.hypot(vx - f.x * along, vy - f.y * along, vz - f.z * along);
        if (d < bd) { bd = d; best = r; }
      }
      return best && { id: best.id, kind: best.kind, name: best.name, spent: best.bare };
    },
  };
}
