// In die Browser-Konsole einfügen (gleiche Stelle wie drawcalls.js). Ordnet die vielen namenlosen Einzel-Meshes,
// die ein Bild zeichnet, nach Ort (50-m-Feld), Entfernung, Geometrie und Material. Text in Konsole + Zwischenablage.
(async () => {
  const R = LWQ.renderer, cam = LWQ.camera, orig = R.renderBufferDirect.bind(R), seen = new Map(), p = new LWQ.camera.position.constructor();
  R.renderBufferDirect = function (camera, scene, geo, mat, obj, group) {
    if (!R.getRenderTarget() || /rt2/.test(R.getRenderTarget().texture.name || '')) {
      if (obj.isMesh && !obj.isInstancedMesh && !obj.isSkinnedMesh && !obj.name) seen.set(obj, [geo, mat]);
    }
    return orig(camera, scene, geo, mat, obj, group);
  };
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  R.renderBufferDirect = orig;
  const groups = new Map();
  for (const [o, [g, m]] of seen) {
    o.getWorldPosition(p);
    const d = p.distanceTo(cam.position), cell = `${Math.round(p.x / 50) * 50},${Math.round(p.z / 50) * 50}`;
    const ud = Object.keys(o.userData || {}).join('+'), par = o.parent ? (o.parent.name || o.parent.type) + (o.parent.parent ? '<' + (o.parent.parent.name || o.parent.parent.type) : '') : '-';
    const col = m.color ? '#' + m.color.getHexString() : '', tex = m.map ? 'map' : '';
    const k = `Feld ${cell} | ${g.type} | ${m.type}${col}${tex ? ' ' + tex : ''} | Eltern ${par}${ud ? ' | ud ' + ud : ''}`;
    const r = groups.get(k) || { n: 0, tris: 0, dmin: 1e9, dmax: 0 };
    r.n++; r.tris += (g.index ? g.index.count : g.attributes.position.count) / 3; r.dmin = Math.min(r.dmin, d); r.dmax = Math.max(r.dmax, d);
    groups.set(k, r);
  }
  const L = [`${seen.size} namenlose Meshes im Bild · Ort ${cam.position.x.toFixed(0)}, ${cam.position.z.toFixed(0)}`, ''];
  [...groups].sort((a, b) => b[1].n - a[1].n).slice(0, 30).forEach(([k, r]) => L.push(`${String(r.n).padStart(5)} Stück ${(r.tris / 1000).toFixed(0).padStart(5)} k tris  ${r.dmin.toFixed(0)}-${r.dmax.toFixed(0)} m  ${k}`));
  const txt = L.join('\n'); console.log(txt);
  try { copy(txt); console.log('--> in der Zwischenablage, einfach einfügen'); } catch (e) {}
})();
