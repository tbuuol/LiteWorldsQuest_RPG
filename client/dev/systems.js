// In die Browser-Konsole einfügen. Zählt 10 Bilder lang die Zeichenbefehle je Teil des Spiels (Boden, Bäume,
// Orte, Figuren ...) und je Durchgang (Bild, Spiegelung, Schatten). Text in Konsole + Zwischenablage.
(async () => {
  const R = LWQ.renderer, S = LWQ.scene, N = 10, orig = R.renderBufferDirect.bind(R);
  // the scene's children named by what in LWQ holds them
  const label = new Map();
  const isObj = v => v && v.isObject3D;
  for (const [k, v] of Object.entries(LWQ)) {
    try {
      if (!v || typeof v !== 'object') continue;
      if (isObj(v)) label.set(v, k);
      for (const k2 of Object.keys(v)) { try { const v2 = v[k2]; if (isObj(v2) && !label.has(v2)) label.set(v2, k + '.' + k2); } catch (e) {} }
    } catch (e) {}
  }
  const top = o => { let p = o; while (p.parent && p.parent !== S) p = p.parent; return p; };
  const nameTop = t => label.get(t) || `${t.name || t.type}#${S.children.indexOf(t)} (${t.children.length} Kinder)`;
  const pass = () => { const rt = R.getRenderTarget(); if (!rt) return 'Bild'; const n = (rt.texture && rt.texture.name) || ''; return /shadowMap/.test(n) ? 'Schatten' : /rt2|rt1/.test(n) ? 'Bild' : `Spiegel/RT ${rt.width}x${rt.height}`; };
  const rows = new Map();
  R.renderBufferDirect = function (camera, scene, geo, mat, obj, group) {
    const k = nameTop(top(obj)) + ' | ' + pass();
    const cnt = group ? group.count : geo.index ? Math.min(geo.index.count, geo.drawRange.count) : Math.min(geo.attributes.position ? geo.attributes.position.count : 0, geo.drawRange.count);
    const inst = obj.isInstancedMesh ? obj.count : geo.isInstancedBufferGeometry ? geo.instanceCount : 1;
    const r = rows.get(k) || { calls: 0, tris: 0 }; r.calls++; r.tris += (obj.isMesh ? cnt / 3 : 0) * inst; rows.set(k, r);
    return orig(camera, scene, geo, mat, obj, group);
  };
  await new Promise(res => { let n = 0; const f = () => (++n > N ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  R.renderBufferDirect = orig;
  let tc = 0; for (const r of rows.values()) tc += r.calls;
  const L = [`Zeichenbefehle je Bild nach Teil des Spiels (Mittel aus ${N}) · gesamt ${(tc / N).toFixed(0)} · Stufe ${LWQ.quality.name} · Ort ${LWQ.player.pos.x.toFixed(0)}, ${LWQ.player.pos.z.toFixed(0)} · Orte-Teile ausgeblendet ${LWQ.places.sight ? LWQ.places.sight.hidden + '/' + LWQ.places.sight.count : '-'}`, ''];
  [...rows].sort((a, b) => b[1].calls - a[1].calls).slice(0, 40).forEach(([k, r]) => L.push(`${(r.calls / N).toFixed(1).padStart(7)} calls ${(r.tris / N / 1000).toFixed(0).padStart(6)} k tris  ${k}`));
  const txt = L.join('\n'); console.log(txt);
  try { copy(txt); console.log('--> in der Zwischenablage, einfach einfügen'); } catch (e) {}
})();
