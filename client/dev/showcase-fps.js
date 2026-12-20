// In die Browser-Konsole einfügen, während du vor dem Nordtor von Blockshire stehst und Mann und Keiler siehst.
// Misst je 5 s: (1) wie es ist, (2) beide ohne Schatten, (3) beide unsichtbar. Danach ist alles wie vorher.
(async () => {
  const S = LWQ.scene, R = LWQ.renderer, groups = [];
  S.traverse(o => { if (o.isSkinnedMesh && o.skeleton.bones.some(b => b.name === 'toeR' || b.name === 'hfoot_R')) { let g = o; while (g.parent && g.parent !== S) g = g.parent; if (!groups.includes(g)) groups.push(g); } });
  if (!groups.length) return console.log('Mann und Keiler nicht gefunden: näher ans Nordtor gehen (sie entstehen erst in der Nähe).');
  const meshes = []; groups.forEach(g => g.traverse(m => { if (m.isMesh) meshes.push(m); }));
  const measure = ms => new Promise(res => { const d = []; let last = performance.now(); const end = last + ms;
    const f = now => { d.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else { d.sort((a, b) => a - b); res({ fps: (1000 * d.length / d.reduce((a, b) => a + b, 0)).toFixed(1), median_ms: d[d.length >> 1].toFixed(1), worst_ms: d[Math.floor(d.length * 0.95)].toFixed(1), calls: R.info.render.calls, tris: R.info.render.triangles }); } };
    requestAnimationFrame(f); });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  out['1 wie es ist'] = await measure(5000);
  meshes.forEach(m => { m.userData.cs = m.castShadow; m.castShadow = false; }); await wait(500);
  out['2 ohne Schatten'] = await measure(5000);
  groups.forEach(g => g.visible = false); await wait(500);
  out['3 unsichtbar'] = await measure(5000);
  groups.forEach(g => g.visible = true); meshes.forEach(m => m.castShadow = m.userData.cs);
  console.table(out);
  console.log(LWQ.quality.name, '·', groups.length, 'Figuren,', meshes.length, 'Meshes');
})();
