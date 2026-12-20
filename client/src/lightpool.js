// A few real point lights for all the lights of the world. three.js reckons every point light of the scene in every
// lit shader (the loop is written out once a light), whether it is lit or 2 km away: with every place of the game in
// the scene that came to some ninety lights, shaders too big to build quickly and every pixel paying for all of them.
// So the lights the places make (fires, lanterns, candles, windows, the cave's fungus) are kept only as sources: they
// stay where they hang (a ship's lantern moves with its ship) and the places still set how bright they are, but they
// are not drawn (visible false, from the start, so the number of lights three counts never changes). POOL real point
// lights go each moment to the sources nearest the eye that are lit; the last ones fade as others come nearer, so
// none pops. What the pool does not reach lights the grass and the ground through lamps.js and glows in its glass.

import * as THREE from 'three';

export const POOL = 8;

// lights that come and go with what carries them (a torch in a player's hand): never drawn themselves (visible false,
// so the number of lights three counts never changes); while what holds them is in the scene and shown, a source
const carried = new Map();
/** a light that is carried: the pool reaches it as it does the places' lights */
export function carry(l) { l.visible = false; if (!carried.has(l)) carried.set(l, { l, p: new THREE.Vector3(), d: 0, carried: true }); }
/** it is gone (put away, or what held it left) */
export function uncarry(l) { carried.delete(l); }

export function createLightPool(scene, n = POOL) {
  const pool = [], sources = [], mine = new Set();
  for (let i = 0; i < n; i++) {
    const l = new THREE.PointLight(0xffffff, 0, 1, 2); l.name = 'pool'; scene.add(l); pool.push(l); mine.add(l);
  }
  const cand = [];
  return {
    /** take every point light of the scene that is not the pool's as a source (again later: new ones too) */
    adopt() {
      const known = new Set(sources.map(s => s.l));
      scene.traverse(o => {
        if (!o.isPointLight || mine.has(o) || known.has(o) || carried.has(o)) return;
        o.visible = false;
        sources.push({ l: o, p: new THREE.Vector3(), d: 0 });
      });
      return sources.length;
    },
    get count() { return sources.length; },
    /** eye: where the camera is (after the places set their lights for this moment) */
    update(eye) {
      cand.length = 0;
      for (const s of sources.length && carried.size ? [...sources, ...carried.values()] : carried.size ? carried.values() : sources) {
        const l = s.l; if (!(l.intensity > 0)) continue;
        if (!l.parent) continue;
        let hidden = false, top = l; for (let q = l.parent; q; q = q.parent) { if (!q.visible) { hidden = true; break; } top = q; }
        if (hidden || (s.carried && !top.isScene)) continue;   // (a carried one: only while what holds it is in the scene)
        l.getWorldPosition(s.p);
        s.d = Math.max(0, s.p.distanceTo(eye) - (l.distance || 0));   // how far its light is from reaching the eye
        cand.push(s);
      }
      cand.sort((a, b) => a.d - b.d);
      const edge = cand.length > n ? cand[n].d : Infinity;   // the next one waiting: the last ones fade as it comes
      for (let i = 0; i < n; i++) {
        const p = pool[i], s = cand[i];
        if (!s) { p.intensity = 0; continue; }
        const fade = edge === Infinity ? 1 : THREE.MathUtils.clamp((edge - s.d) / 8, 0, 1);
        p.position.copy(s.p); p.color.copy(s.l.color); p.distance = s.l.distance; p.decay = s.l.decay;
        p.intensity = s.l.intensity * fade;
      }
    },
  };
}
