// The camera: the fixed ride along a baked path (for measuring), and a free walk when the ride is paused.
export function createRide(world, height) {
  const P = world.ride.path, n = P.length;
  const cum = [0];
  for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])); }
  const total = cum[n];
  function at(s, out) {
    s = ((s % total) + total) % total;
    let lo = 0, hi = n;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    const a = P[lo], b = P[(lo + 1) % n], t = (s - cum[lo]) / Math.max(1e-6, cum[lo + 1] - cum[lo]);
    out.x = a[0] + (b[0] - a[0]) * t; out.y = a[1] + (b[1] - a[1]) * t; out.z = a[2] + (b[2] - a[2]) * t;
    return out;
  }
  const size = world.cells * world.cell_m;
  const ride = {
    s: 0, laps: 0, paused: false, total, speed: world.ride.speed_mps,
    eye: { x: 0, y: 0, z: 0 }, look: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0,
    /** Moves the camera. keys: the keys held; drag: mouse movement since the last frame while a button is down. */
    update(dt, keys, drag) {
      if (!ride.paused) {
        ride.s += ride.speed * dt;
        if (ride.s >= total) { ride.s -= total; ride.laps++; }
        at(ride.s, ride.eye);
        const a = at(ride.s + 5, {}), b = at(ride.s + 11, {});          // look well ahead: no jerks in the turns
        ride.look.x = (a.x + b.x) / 2; ride.look.y = (a.y + b.y) / 2 - 0.15; ride.look.z = (a.z + b.z) / 2;
        ride.yaw = Math.atan2(ride.look.x - ride.eye.x, ride.look.z - ride.eye.z);
        ride.pitch = Math.atan2(ride.look.y - ride.eye.y, Math.hypot(ride.look.x - ride.eye.x, ride.look.z - ride.eye.z));
        return;
      }
      ride.yaw -= drag.x * 0.0035; ride.pitch = Math.max(-1.4, Math.min(1.4, ride.pitch - drag.y * 0.0035));
      const sp = (keys.has('ShiftLeft') ? 12 : 4) * dt, fx = Math.sin(ride.yaw), fz = Math.cos(ride.yaw);
      const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0), r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      ride.eye.x = Math.max(1, Math.min(size - 1, ride.eye.x + (fx * f - fz * r) * sp));
      ride.eye.z = Math.max(1, Math.min(size - 1, ride.eye.z + (fz * f + fx * r) * sp));
      ride.eye.y = (height(ride.eye.x, ride.eye.z) || 0) + 1.7;
      const c = Math.cos(ride.pitch);
      ride.look.x = ride.eye.x + fx * c * 10; ride.look.y = ride.eye.y + Math.sin(ride.pitch) * 10; ride.look.z = ride.eye.z + fz * c * 10;
    },
  };
  return ride;
}
