// core service "boot": the engine, quality, the frame
// Shape: docs/neubau/CORE.md. Prototype (phase 2): engine, light, shadows, the picture chain per quality, the frame
// loop with the camera ride and the values on screen. Not yet: env.set from modules, point lights, particles.
import { Frustum } from '@babylonjs/core/Maths/math.frustum.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { PerfCounter } from '@babylonjs/core/Misc/perfCounter.js';
import { loadQuality, proposeTier } from './boot/quality.js';
import { createEngine, FOV } from './boot/engine.js';
import { createMaterials } from './boot/materials.js';
import { createHud } from './boot/hud.js';
import { createRide } from './input/ride.js';

const later = (what) => () => { throw new Error('boot.' + what + ': not built yet (phase 3)'); };

export function createBoot(core) {
  const quality = loadQuality();
  let E = null, materials = null, ctx = null;
  const boot = {
    quality,
    env: { set: later('env.set') },
    lights: { point: later('lights.point') },
    particles: later('particles'),
    time: 0,
    frame: 0,
    // prototype only
    batches: [],
    context: () => ctx,
    /** Creates the engine on the canvas. */
    start(canvas) {
      E = createEngine(canvas, quality, core.assets);
      materials = createMaterials(E.scene, E.engine, quality, E.env, core.assets);
      ctx = { scene: E.scene, engine: E.engine, materials, quality, shadows: E.shadows, fov: FOV, viewHeight: () => E.engine.getRenderHeight() };
      E.skyDome(materials.sky());
      window.addEventListener('resize', () => E.engine.resize());
    },
    /** Everything is loaded: compiles behind the loading screen, then runs the frame loop. */
    async run(world, ui, onReady) {
      const { engine, scene, camera, env } = E;
      const ride = createRide(world, core.stream.height);
      const asked = new URLSearchParams(location.search);          // prototype: ?at=0.4&pause=1 starts the ride there
      if (asked.get('at')) ride.s = ride.total * Math.min(0.999, Math.max(0, +asked.get('at')));
      if (asked.get('pause')) { ride.update(0, core.input.keys, { x: 0, y: 0 }); ride.paused = true; }
      const hud = createHud(ui, quality, { gpu: (engine.extractDriverInfo && engine.extractDriverInfo()) || '' });
      const eye = new Vector3(), look = new Vector3(), planes = Frustum.GetPlanes(scene.getTransformMatrix());
      const place = (dt) => {
        ride.update(dt, core.input.keys, core.input.takeDrag());
        eye.set(ride.eye.x, ride.eye.y, ride.eye.z); look.set(ride.look.x, ride.look.y, ride.look.z);
        camera.position.copyFrom(eye); camera.setTarget(look);
        camera.getViewMatrix(true); camera.getProjectionMatrix(true);
        scene.updateTransformMatrix(true);
        Frustum.GetPlanesToRef(scene.getTransformMatrix(), planes);
      };
      const fwd = new Vector3();
      const sort = (force) => {
        look.subtractToRef(eye, fwd); fwd.normalize();
        for (const b of boot.batches) b.update(eye, fwd, planes, force);
      };

      // every mesh once on screen so that all shader variants exist before the loading screen goes
      await materials.ready();
      scene.markAllMaterialsAsDirty(63);
      place(0);
      for (const b of boot.batches) for (const m of b.meshes()) { m.setEnabled(true); m.thinInstanceCount = 1; }
      await scene.whenReadyAsync();
      scene.render();
      sort(true);
      scene.render();

      engine._drawCalls = new PerfCounter();
      let last = performance.now(), ready = false, lapSeen = 0;
      const spikes = [];                                          // prototype: the long frames, for a look from outside
      const stat = () => ({
        width: engine.getRenderWidth(), height: engine.getRenderHeight(), draws: engine._drawCalls.current,
        tris: boot.batches.reduce((a, b) => a + b.tris, world.groundTris), trees: boot.batches[0] ? boot.batches[0].drawn : 0,
        progress: ride.s / ride.total, paused: ride.paused,
      });
      core.input.onKey('Space', () => { ride.paused = !ride.paused; });
      core.input.onKey('KeyG', () => hud.toggleMenu());
      core.input.onKey('KeyR', () => hud.reset());
      engine.runRenderLoop(() => {
        const now = performance.now(), ms = now - last, dt = Math.min(0.1, ms / 1000);
        last = now;
        boot.time += dt; boot.frame++; env.time = boot.time;
        place(dt); sort(false);
        engine._drawCalls.fetchNewFrame();
        scene.render();
        if (ms > 80 && spikes.length < 200) spikes.push([Math.round(now), Math.round(ms), boot.frame]);
        hud.frame(ms, now, ride.paused, stat);
        if (ride.laps !== lapSeen) { lapSeen = ride.laps; hud.lapDone(stat()); }
        if (!ready && boot.frame > 3) {
          ready = true; hud.ready(performance.now()); onReady();
          if (quality.first) setTimeout(() => { hud.propose(...measure()); last = performance.now(); hud.reset(); spikes.length = 0; }, 1500);
        }
      });

      /** The cost of one frame without waiting for the screen: draws, then waits until the GPU is done. */
      function measure() {
        const gl = E.gl, px = new Uint8Array(4), t = [];
        for (let i = 0; i < 9; i++) {
          const t0 = performance.now();
          scene.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          t.push(performance.now() - t0);
        }
        t.sort((a, b) => a - b);
        return [proposeTier(t[4], quality.tier), t[4]];
      }
      boot.debug = { ride, scene, engine, stat, spikes };
    },
  };
  return boot;
}
