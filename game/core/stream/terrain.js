// The ground of a baked area: one mesh per 64 m cell from the height grid; the mix of the two ground textures rides
// on the vertices.
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';

export function createTerrain(ctx, world, buffer, tiles) {
  const { scene, engine, materials, quality, shadows } = ctx;
  const n = world.points, step = world.step_m;
  const raw = new Uint16Array(buffer, 0, n * n), mix = new Uint8Array(buffer, n * n * 2, n * n);
  const lo = world.height.min, span = (world.height.max - world.height.min) / 65535;
  const h = (i, j) => lo + raw[j * n + i] * span;

  /** Ground height in metres at a point, null outside the area. */
  function height(x, z) {
    const fx = x / step, fz = z / step;
    if (!(fx >= 0 && fz >= 0 && fx <= n - 1 && fz <= n - 1)) return null;
    const i = Math.min(n - 2, Math.floor(fx)), j = Math.min(n - 2, Math.floor(fz)), a = fx - i, b = fz - j;
    return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
  }

  const material = materials.ground(world.ground.textures, tiles);
  const per = Math.round(world.cell_m / step), skip = quality.groundStep, side = per / skip + 1;
  const meshes = [];
  let tris = 0;
  for (let cz = 0; cz < world.cells; cz++) for (let cx = 0; cx < world.cells; cx++) {
    const pos = new Float32Array(side * side * 3), nrm = new Float32Array(side * side * 3);
    const uv = new Float32Array(side * side * 2), mx = new Float32Array(side * side);
    for (let b = 0; b < side; b++) for (let a = 0; a < side; a++) {
      const i = cx * per + a * skip, j = cz * per + b * skip, k = b * side + a;
      pos[k * 3] = i * step; pos[k * 3 + 1] = h(i, j); pos[k * 3 + 2] = j * step;
      const dx = (h(Math.min(n - 1, i + 1), j) - h(Math.max(0, i - 1), j)) / (2 * step);
      const dz = (h(i, Math.min(n - 1, j + 1)) - h(i, Math.max(0, j - 1))) / (2 * step);
      const len = Math.hypot(dx, 1, dz);
      nrm[k * 3] = -dx / len; nrm[k * 3 + 1] = 1 / len; nrm[k * 3 + 2] = -dz / len;
      uv[k * 2] = (i * step) / tiles[0]; uv[k * 2 + 1] = (j * step) / tiles[0];
      mx[k] = mix[j * n + i] / 255;
    }
    const idx = new Uint32Array((side - 1) * (side - 1) * 6);
    let q = 0;
    for (let b = 0; b < side - 1; b++) for (let a = 0; a < side - 1; a++) {
      const k = b * side + a;                                           // fronts counter-clockwise seen from above
      idx[q++] = k; idx[q++] = k + side; idx[q++] = k + 1; idx[q++] = k + 1; idx[q++] = k + side; idx[q++] = k + side + 1;
    }
    const mesh = new Mesh(`ground:${cx}:${cz}`, scene);
    const vd = new VertexData(); vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(mesh);
    mesh.setVerticesBuffer(new VertexBuffer(engine, mx, 'lwqMix', false, false, 1, false, 0, 1));
    mesh.material = material; mesh.receiveShadows = !!shadows; mesh.isPickable = false;
    meshes.push(mesh); tris += idx.length / 3;
  }
  return { height, meshes, tris };
}
