// Many of one model (trees, rocks; also a single house): instanced, with the LOD chain, the dithered crossfade between
// LODs and, for trees, the impostor behind them. Which instance is drawn at which LOD is decided here on the CPU when
// the eye has moved; the crossfade itself is the material's, from the distance alone.
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';

const BAND = 0.14;             // the crossfade takes the last 14 % of a LOD's range (at least 1.5 m)

export function createBatch(ctx, meta, lods, transforms) {
  const { scene, engine, materials, quality, shadows } = ctx;
  const n = transforms.length / 5;
  const tree = meta.class.startsWith('tree');
  const radius = meta.impostor ? meta.impostor.radius : Math.hypot(...meta.size) / 2;
  const mats = new Float32Array(n * 16), origin = new Float32Array(n * 4);
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) {
    const [x, y, z, yaw, s] = transforms.subarray(i * 5, i * 5 + 5);
    const c = Math.cos(yaw) * s, sn = Math.sin(yaw) * s;
    mats.set([c, 0, -sn, 0, 0, s, 0, 0, sn, 0, c, 0, x, y, z, 1], i * 16);
    origin.set([x, y, z, radius * s], i * 4);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], origin[i * 4 + k] - radius * s); hi[k] = Math.max(hi[k], origin[i * 4 + k] + radius * s); }
  }
  const bounds = new BoundingInfo(new Vector3(...lo), new Vector3(...hi));

  // where each LOD ends: where the next one's error falls under quality.lodPx pixels; trees end at the impostor
  const pxPerRad = ctx.viewHeight() / (2 * Math.tan(ctx.fov / 2));
  const far = tree && meta.impostor ? quality.impostorAt : 1e9;
  const levels = [];
  for (let i = 0; i < lods.length; i++) {
    const next = i + 1 < lods.length ? Math.min((meta.lods[i + 1].error_m * pxPerRad) / quality.lodPx, far) : far;
    const from = levels.length ? levels[levels.length - 1].to : 0;
    if (next <= from + 0.5 && i + 1 < lods.length) continue;          // this LOD has no range at this quality
    levels.push({ lod: i, from, to: next, tris: meta.lods[i].tris, meshes: [], count: 0, data: new Float32Array(n * 16) });
    if (next >= far) break;
  }
  if (far < 1e9) levels.push({ lod: -1, from: far, to: 1e9, tris: 2, meshes: [], count: 0, data: new Float32Array(n * 16) });
  const band = (d) => Math.max(1.5, d * BAND);
  levels.forEach((L, k) => {
    L.fade = [k ? L.from - band(L.from) : 0, k ? L.from : 0, L.to < 1e9 ? L.to - band(L.to) : 1e9, L.to < 1e9 ? L.to : 2e9];
    L.near = L.fade[0]; L.far = L.to;
  });

  function setup(mesh, L, material) {
    mesh.material = material; material.lwq.fade = L.fade;
    mesh.doNotSyncBoundingInfo = true; mesh.setBoundingInfo(bounds); mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false; mesh.receiveShadows = !!shadows;
    mesh.thinInstanceSetBuffer('matrix', L.data, 16, false);
    mesh.thinInstanceCount = 0; mesh.setEnabled(false);
    L.meshes.push(mesh);
  }
  for (const L of levels) {
    if (L.lod < 0) {
      const mesh = new Mesh(meta.name + ':impostor', scene);
      const vd = new VertexData();
      vd.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]; vd.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
      vd.uvs = [0, 1, 1, 1, 1, 0, 0, 0]; vd.indices = [0, 1, 2, 0, 2, 3];
      vd.applyToMesh(mesh);
      setup(mesh, L, materials.impostor(meta.impostor));
      continue;
    }
    for (const p of lods[L.lod]) {
      const mesh = new Mesh(`${meta.name}:lod${L.lod}:${p.material}`, scene);
      const vd = new VertexData();
      vd.positions = p.positions; vd.normals = p.normals; vd.uvs = p.uvs; vd.indices = p.indices;
      vd.applyToMesh(mesh);
      if (tree && p.wind) mesh.setVerticesBuffer(new VertexBuffer(engine, p.wind, 'lwqWind', false, false, 4, false, 0, 4, VertexBuffer.UNSIGNED_BYTE, true));
      setup(mesh, L, materials.forModel(p.material, { wind: tree && !!p.wind }));
      if (shadows) shadows.addShadowCaster(mesh, false);
    }
  }

  const last = { x: 1e9, y: 0, z: 0, fx: 0, fy: 0, fz: 0 };
  const batch = {
    meta, count: n, levels, tris: 0, drawn: 0,
    /** Sorts the instances into their LODs. planes: the view frustum; eye, forward: the camera. */
    update(eye, forward, planes, force) {
      const moved = Math.hypot(eye.x - last.x, eye.y - last.y, eye.z - last.z);
      const turned = forward.x * last.fx + forward.y * last.fy + forward.z * last.fz;
      if (!force && moved < 0.6 && turned > 0.9994) return;            // under 0.6 m and 2 degrees: the lists still hold
      last.x = eye.x; last.y = eye.y; last.z = eye.z; last.fx = forward.x; last.fy = forward.y; last.fz = forward.z;
      for (const L of levels) L.count = 0;
      const slack = 0.8, castTo = shadows ? quality.shadowDist : 0;
      for (let i = 0; i < n; i++) {
        const x = origin[i * 4], y = origin[i * 4 + 1], z = origin[i * 4 + 2], r = origin[i * 4 + 3];
        const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
        const cy = y + r * 0.55;                                        // the middle of the object
        const grow = r + 1 + d * 0.05;
        let side = 1e9;
        for (let p = 0; p < 6; p++) {
          const pl = planes[p], v = pl.normal.x * x + pl.normal.y * cy + pl.normal.z * z + pl.d;
          if (v < side) side = v;
        }
        if (side < -(grow + (d < castTo ? 10 : 0))) continue;          // near ones just outside the view still cast into it
        for (const L of levels) {
          if (d < L.near - slack || d > L.far + slack) continue;
          if (L.lod < 0 && side < -grow) continue;                      // impostors cast no shadow: the frustum is enough
          const to = L.data, at = L.count * 16, from = i * 16;          // copied by hand: no garbage in the frame loop
          for (let k = 0; k < 16; k++) to[at + k] = mats[from + k];
          L.count++;
        }
      }
      batch.tris = 0; batch.drawn = 0;
      for (const L of levels) {
        batch.tris += L.count * L.tris; batch.drawn += L.count;
        for (const m of L.meshes) {
          m.setEnabled(L.count > 0);
          if (L.count) { m.thinInstanceCount = L.count; m.thinInstanceBufferUpdated('matrix'); }
        }
      }
    },
    meshes: () => levels.flatMap((L) => L.meshes),
  };
  return batch;
}
