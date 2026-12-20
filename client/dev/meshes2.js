// In die Browser-Konsole einfügen (Stelle wie drawcalls.js). Die namenlosen Einzel-Meshes eines Bildes nach dem Ort,
// an dem ihre Geometrie wirklich liegt (Mitte der Hülle, 64-m-Feld), dem Material (Name, Farbe) und ob sie überhaupt
// im Blickfeld sind und vom Blickfeld-Test erfasst werden. Text in Konsole + Zwischenablage.
(async () => {
  const T = LWQ.camera.position.constructor, R = LWQ.renderer, cam = LWQ.camera, orig = R.renderBufferDirect.bind(R), seen = new Map();
  R.renderBufferDirect = function (camera, scene, geo, mat, obj, group) {
    if (!R.getRenderTarget() || /rt2/.test(R.getRenderTarget().texture.name || '')) if (obj.isMesh && !obj.isInstancedMesh && !obj.isSkinnedMesh && !obj.name) seen.set(obj, mat);
    return orig(camera, scene, geo, mat, obj, group);
  };
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  R.renderBufferDirect = orig;
  // the view's six planes (as three.js's Frustum makes them), and a sphere against them
  const e = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).elements;
  const P = [[e[3] - e[0], e[7] - e[4], e[11] - e[8], e[15] - e[12]], [e[3] + e[0], e[7] + e[4], e[11] + e[8], e[15] + e[12]], [e[3] + e[1], e[7] + e[5], e[11] + e[9], e[15] + e[13]],
    [e[3] - e[1], e[7] - e[5], e[11] - e[9], e[15] - e[13]], [e[3] - e[2], e[7] - e[6], e[11] - e[10], e[15] - e[14]], [e[3] + e[2], e[7] + e[6], e[11] + e[10], e[15] + e[14]]]
    .map(([a, b, cc, d]) => { const l = Math.hypot(a, b, cc); return [a / l, b / l, cc / l, d / l]; });
  const fr = { intersectsObject: o => { const g = o.geometry, s = g.boundingSphere, q = s.center.clone().applyMatrix4(o.matrixWorld), r = s.radius * o.matrixWorld.getMaxScaleOnAxis();
    return P.every(([a, b, cc, d]) => a * q.x + b * q.y + cc * q.z + d >= -r); } };
  const groups = new Map(), c = new T();
  let outside = 0, noCull = 0;
  for (const [o, m] of seen) {
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    c.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
    const rad = g.boundingSphere.radius;
    const inView = fr.intersectsObject(o); if (!inView) outside++; if (!o.frustumCulled) noCull++;
    const top = (() => { let p = o; while (p.parent && p.parent.parent) p = p.parent; return p; })();
    const k = `Feld ${Math.floor(c.x / 64) * 64},${Math.floor(c.z / 64) * 64} | ${m.type} "${m.name || ''}" #${m.color ? m.color.getHexString() : ''}${m.map ? ' map' : ''} | Hülle ${rad.toFixed(0)} m | ${inView ? 'im Blick' : 'NICHT im Blick'}${o.frustumCulled ? '' : ' frustumCulled=false'} | Ort ${top.name || top.userData.id || top.type}`;
    const r = groups.get(k) || { n: 0, d: 0 }; r.n++; r.d += c.distanceTo(cam.position); groups.set(k, r);
  }
  const L = [`${seen.size} namenlose Meshes · ${outside} davon nicht im Blickfeld · ${noCull} ohne Blickfeld-Test · Ort ${cam.position.x.toFixed(0)}, ${cam.position.z.toFixed(0)} · Blick ${cam.getWorldDirection(new T()).toArray().map(v => v.toFixed(2)).join(',')}`, ''];
  [...groups].sort((a, b) => b[1].n - a[1].n).slice(0, 35).forEach(([k, r]) => L.push(`${String(r.n).padStart(4)} Stück  ~${(r.d / r.n).toFixed(0)} m  ${k}`));
  const txt = L.join('\n'); console.log(txt);
  try { copy(txt); console.log('--> in der Zwischenablage, einfach einfügen'); } catch (e) {}
})();
