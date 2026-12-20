// In die Browser-Konsole einfügen, wo die FPS schlecht sind. Zählt 10 Bilder lang jeden Zeichenbefehl: wofür (das
// benannte Objekt und seine Eltern), in welchem Durchgang (Bild, Schatten, Spiegelung ...), wie viele Dreiecke.
// Ergebnis als Text in der Konsole und in der Zwischenablage.
(async () => {
  const R = LWQ.renderer, N = 10, orig = R.renderBufferDirect.bind(R);
  const rows = new Map(), passes = new Map();
  const nameOf = o => { const n = []; for (let p = o; p && n.length < 3; p = p.parent) if (p.name && !p.isScene) n.push(p.name); return n.length ? n.reverse().join('/') : '(ohne Namen) ' + o.type; };
  const passOf = () => { const rt = R.getRenderTarget(); if (!rt) return 'Bild'; const w = rt.width, h = rt.height, n = rt.texture && rt.texture.name; return /shadowMap/.test(n || '') ? 'Schatten' : n || (rt.depthTexture ? 'Tiefe ' : '') + `RT ${w}x${h}`; };
  R.renderBufferDirect = function (camera, scene, geo, mat, obj, group) {
    const pass = passOf();
    const cnt = group ? group.count : geo.index ? Math.min(geo.index.count, geo.drawRange.count) : Math.min(geo.attributes.position ? geo.attributes.position.count : 0, geo.drawRange.count);
    const inst = obj.isInstancedMesh ? obj.count : geo.isInstancedBufferGeometry ? geo.instanceCount : 1;
    const tris = (obj.isMesh ? cnt / 3 : 0) * inst;
    const k = pass + ' | ' + nameOf(obj) + ' | ' + (obj.isSkinnedMesh ? 'Skinned' : obj.isInstancedMesh ? 'Instanced' : obj.type) + ' | ' + mat.type;
    const r = rows.get(k) || { calls: 0, tris: 0 }; r.calls++; r.tris += tris; rows.set(k, r);
    const p = passes.get(pass) || { calls: 0, tris: 0 }; p.calls++; p.tris += tris; passes.set(pass, p);
    return orig(camera, scene, geo, mat, obj, group);
  };
  await new Promise(res => { let n = 0; const f = () => (++n > N ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  R.renderBufferDirect = orig;
  const fmt = (k, r) => `${(r.calls / N).toFixed(1).padStart(7)} calls ${(r.tris / N / 1000).toFixed(0).padStart(7)} k tris  ${k}`;
  const L = [`Draw calls je Bild (Mittel aus ${N}) · Stufe ${LWQ.quality.name} · ${innerWidth}x${innerHeight} · Ort ${LWQ.player.pos.x.toFixed(0)}, ${LWQ.player.pos.z.toFixed(0)}`, '', 'Durchgänge:'];
  [...passes].sort((a, b) => b[1].calls - a[1].calls).forEach(([k, r]) => L.push(fmt(k, r)));
  L.push('', 'Die 40 teuersten (nach calls):');
  [...rows].sort((a, b) => b[1].calls - a[1].calls).slice(0, 40).forEach(([k, r]) => L.push(fmt(k, r)));
  L.push('', 'Die 15 teuersten (nach Dreiecken):');
  [...rows].sort((a, b) => b[1].tris - a[1].tris).slice(0, 15).forEach(([k, r]) => L.push(fmt(k, r)));
  const txt = L.join('\n'); console.log(txt);
  try { copy(txt); console.log('--> in der Zwischenablage, einfach einfügen'); } catch (e) {}
})();
