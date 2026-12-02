// core service "stream": the world in cells
// Shape: docs/neubau/CORE.md. Prototype (phase 2): loads one baked test area whole (3 by 3 cells) with its trees and
// objects. Loading and unloading cells around the player comes in phase 3.
import { createTerrain } from './stream/terrain.js';

const CELL = 64;

export function createStream(core) {
  let terrain = null, world = null;
  return {
    cellAt: (x, z) => Math.floor(x / CELL) + ':' + Math.floor(z / CELL),
    active: () => (world ? Array.from({ length: world.cells * world.cells }, (_, k) => (k % world.cells) + ':' + Math.floor(k / world.cells)) : []),
    layer: () => null,
    height: (x, z) => (terrain ? terrain.height(x, z) : null),
    /** Loads a baked area: ground, objects, trees. Returns its description (with the camera ride). */
    async load(name) {
      const a = core.assets;
      world = await a.json(`world/${name}/world.json`);
      const [ground, treeData, tiles] = await Promise.all([
        a.bytes(world.ground.file), a.bytes(world.trees.file),
        Promise.all(world.ground.textures.map(async (t) => (await a.json(`tex/${t}/info.json`)).tile_m)),
      ]);
      terrain = createTerrain(core.boot.context(), world, ground, tiles);
      const trees = await a.model(world.trees.model);
      trees.spawnMany(new Float32Array(treeData));
      for (const o of world.objects) {
        const m = await a.model(o.model);
        m.spawnMany(new Float32Array([o.pos[0], o.pos[1], o.pos[2], o.yaw, 1]));
      }
      world.groundTris = terrain.tris;
      if (world.figures && !new URLSearchParams(location.search).get('nofig')) world.groundTris += (await a.figures(world.figures)).tris;   // prototype only
      return world;
    },
  };
}
