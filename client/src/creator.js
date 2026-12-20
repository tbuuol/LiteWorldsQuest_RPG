// The character creator: on first entering (and with C later), the player chooses how it looks (a look as kit.js
// checkLook knows it; the house checks it again). The figure is the person built from code (people.js), as everyone
// sees it in the world: what is offered here is what that person can show. A turning preview on the left, the choices
// on the right; "Roll" rolls a whole new start; "Enter" sends it to the house, which keeps it and shows it to everyone.

import * as THREE from 'three';
import { buildPerson, kitCatalogue, diceLook, checkLook, wearPlaces } from './kit.js';
import { codePerson, CODE_PEOPLE, EYE_COLOURS, HAIR_CHOICES, hairStyle } from './people.js';

const HAIR_NAMES = { short01: 'Short', short02: 'Cropped', short03: 'Side', short04: 'Tousled', bob01: 'Bob', bob02: 'Long bob',
  long01: 'Long', ponytail01: 'Ponytail', braid01: 'Braid', afro01: 'Curls' };
// the hair the people built from code grow, and their beards (a look keeps both under the kit's names)
const STYLE_NAMES = { short: 'Short', swept: 'Swept back', long: 'Long' };
const BEARD_NAMES_CODE = { stubble: 'Short beard', short: 'Full beard', moustache: 'Moustache', goatee: 'Goatee' };
const AGE_NAMES = { young: 'Young', middleage: 'Middle-aged', old: 'Old' };
const SLIDER_NAMES = { height: 'Height', weight: 'Weight', muscle: 'Muscle', nose_wide: 'Nose width', nose_long: 'Nose length', nose_hump: 'Nose bridge',
  jaw_wide: 'Jaw', chin: 'Chin', cheekbones: 'Cheekbones', mouth_wide: 'Mouth', face_round: 'Roundness', eyes_big: 'Eyes', african: 'Southerner', asian: 'Easterner',
  breast: 'Bust', belly: 'Belly', hips: 'Hips', bottom: 'Bottom', shoulders: 'Shoulders', torso_long: 'Torso length', neck_long: 'Neck length',
  neck_thick: 'Neck width', arms_long: 'Arm length', legs_long: 'Leg length', hands: 'Hands', feet: 'Feet',
  head_oval: 'Oval head', head_square: 'Square head', forehead: 'Forehead', ears_big: 'Ear size', ears_out: 'Ears standing out',
  eyes_apart: 'Eyes apart', eyes_high: 'Eye height', eyes_slant: 'Eye slant', nose_tip: 'Nose tip', nostrils: 'Nostrils',
  lip_upper: 'Upper lip', lip_lower: 'Lower lip', mouth_high: 'Mouth height', chin_forward: 'Chin forward', chin_long: 'Chin length',
  cheeks: 'Cheeks' };
const WEAR_NAMES = { tunic: 'Tunic', pants: 'Trousers', boots: 'Boots', robe: 'Robe', hood: 'Hood', woolpants: 'Wool trousers', skirt: 'Long skirt',
  shoes: 'Ankle boots', gloves: 'Gloves', shirt: 'Knitted shirt' };
const BEARD_NAMES = { stubble: 'Stubble', short: 'Short beard', moustache: 'Moustache', goatee: 'Goatee' };

const CSS = `
#creator { position:absolute; inset:0; z-index:70; display:flex; background:radial-gradient(ellipse at 30% 40%, #1b2420 0%, #070908 80%);
  color:#eadfc4; font:14px system-ui,sans-serif; }
#creator .view { flex:1 1 55%; position:relative; min-width:0; cursor:grab; }
#creator .view canvas { width:100%; height:100%; display:block; }
#creator .view .hint { position:absolute; left:0; right:0; bottom:14px; text-align:center; color:#a99c80; font-size:12px; pointer-events:none; }
#creator .panel { flex:0 0 min(420px, 46vw); overflow-y:auto; padding:22px 22px 90px; box-sizing:border-box;
  background:rgba(8,10,9,.72); border-left:1px solid rgba(201,163,90,.35); }
#creator h1 { font:400 28px Georgia,serif; letter-spacing:.05em; color:#f3e6c4; margin:0 0 2px; }
#creator .sub { color:#c9a35a; font-size:12px; letter-spacing:.3em; text-transform:uppercase; margin-bottom:16px; }
#creator h2 { font:600 12px system-ui,sans-serif; letter-spacing:.18em; text-transform:uppercase; color:#c9a35a; margin:18px 0 8px; }
#creator .row { display:flex; align-items:center; gap:10px; margin:6px 0; }
#creator .row label, #creator .row .lbl { flex:0 0 96px; color:#cfc3a6; font-size:13px; }
#creator .row { flex-wrap:wrap; }
#creator input[type=range] { flex:1; accent-color:#d9a24a; }
#creator .view .tools { position:absolute; left:14px; top:14px; display:flex; gap:6px; }
#creator .chips { display:flex; flex-wrap:wrap; gap:6px; }
#creator .chip { padding:5px 10px; border-radius:14px; border:1px solid rgba(201,163,90,.45); background:rgba(30,26,18,.6); color:#e8dcc0;
  cursor:pointer; font-size:13px; }
#creator .chip.on { background:#c9a35a; color:#1a140c; border-color:#f0c66a; }
#creator .sw { width:24px; height:24px; border-radius:50%; border:2px solid rgba(255,255,255,.18); cursor:pointer; padding:0; }
#creator .sw.on { border-color:#f0c66a; box-shadow:0 0 0 2px rgba(240,198,106,.5); }
#creator details summary { cursor:pointer; color:#c9a35a; font:600 12px system-ui,sans-serif; letter-spacing:.18em; text-transform:uppercase; margin:18px 0 8px; }
#creator .bar { position:absolute; right:0; bottom:0; width:min(420px, 46vw); box-sizing:border-box; padding:14px 22px; display:flex; gap:10px;
  background:linear-gradient(0deg, rgba(5,6,6,.95), rgba(5,6,6,.6)); border-left:1px solid rgba(201,163,90,.35); }
#creator button.big { flex:1; padding:11px; border-radius:6px; font:600 15px system-ui,sans-serif; cursor:pointer; border:1px solid #c9a35a; }
#creator .roll { background:transparent; color:#e8dcc0; }
#creator .enter { background:linear-gradient(180deg,#ffd98a,#d9a24a 55%,#a8661c); color:#1a120a; border-color:#f0c66a; }
@media (max-width: 760px) { #creator { flex-direction:column; } #creator .view { flex:0 0 42vh; } #creator .panel { flex:1; width:100%; border-left:0; }
  #creator .bar { width:100%; border-left:0; } }
`;


let opening = false;

/**
 * Open the creator. opts: { contentBase, id, look (the current one or null), onDone(recipe), player (input paused),
 * clothes (false: the clothes are things by now, worn and taken off in the book (book.js): shown as worn, not chosen here) }.
 * Resolves when it is closed.
 */
export async function openCreator({ contentBase, id, look = null, onDone, player = null, clothes = true }) {
  if (opening || document.getElementById('creator')) return;
  opening = true;   // (the catalogue may take a moment: a second call in that moment opens no second creator)
  const cat = await kitCatalogue(contentBase).finally(() => { opening = false; });
  let rec = (look && checkLook(cat, look)) || diceLook(cat, id);
  let rolls = 0;

  if (!document.getElementById('creator-css')) {
    const st = document.createElement('style'); st.id = 'creator-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const el = document.createElement('div'); el.id = 'creator';
  el.innerHTML = `<div class="view"><div class="tools"><button class="chip" data-t="spin"></button><button class="chip" data-t="body">Body</button><button class="chip" data-t="face">Face</button></div><div class="hint">Drag to turn, wheel to zoom</div></div><div class="panel"></div>
    <div class="bar"><button class="big roll">Roll</button><button class="big enter">Enter the world</button></div>`;
  document.body.appendChild(el);
  player?.setTyping(true);
  document.exitPointerLock?.();

  // the preview: its own little stage
  const view = el.querySelector('.view');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  view.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe0e8ff, 0x4a3a2a, 1.25));
  const sun = new THREE.DirectionalLight(0xfff0dd, 2.4); sun.position.set(2, 4, 3); sun.castShadow = true; scene.add(sun);
  const rim = new THREE.DirectionalLight(0xffc880, 1.2); rim.position.set(-3, 2, -2); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.2, 48), new THREE.MeshStandardMaterial({ color: 0x3a3226, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  const stage = new THREE.Group(); scene.add(stage);
  let turn = 0.4, drag = null, alive = true, building = 0;
  let spin = true, zoom = 0, zoomNow = 0, headY = 1.6, head = null, far = 4.6;   // zoom: 0 the whole body .. 1 the face
  const at = new THREE.Vector3();
  let near = null;
  el.near = (bone, far, side = 0) => { near = bone ? [bone, far, side] : null; };   // (dev) the view from near at a bone: el.near('hand_l', 0.6), from its side: el.near('hand_l', 0.6, 1)
  const size = () => {
    const w = view.clientWidth, h = view.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    far = w < h ? 6.2 : 4.6;
  };
  const tools = view.querySelector('.tools');
  const drawTools = () => {
    tools.querySelector('[data-t=spin]').textContent = spin ? 'Turning: on' : 'Turning: off';
    tools.querySelector('[data-t=spin]').classList.toggle('on', spin);
    tools.querySelector('[data-t=body]').classList.toggle('on', zoom < 0.5);
    tools.querySelector('[data-t=face]').classList.toggle('on', zoom >= 0.5);
  };
  tools.addEventListener('pointerdown', e => e.stopPropagation());
  tools.addEventListener('click', e => {
    const t = e.target.dataset?.t;
    if (t === 'spin') spin = !spin;
    else if (t === 'body') zoom = 0;
    else if (t === 'face') { zoom = 1; spin = false; turn = 0; }   // the face from the front, held still: for the face sliders
    drawTools();
  });
  view.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.min(1, Math.max(0, zoom - e.deltaY * 0.0012)); drawTools(); }, { passive: false });
  drawTools();
  size(); addEventListener('resize', size);
  view.addEventListener('pointerdown', e => { drag = e.clientX; view.setPointerCapture(e.pointerId); });
  view.addEventListener('pointermove', e => { if (drag !== null) { turn += (e.clientX - drag) * 0.01; drag = e.clientX; } });
  view.addEventListener('pointerup', () => { drag = null; });
  let last = performance.now();
  renderer.setAnimationLoop(now => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (drag === null && spin) turn += dt * 0.25;
    stage.rotation.y = turn;
    if (head) headY += (head.getWorldPosition(at).y - headY) * Math.min(1, dt * 3);
    zoomNow += (zoom - zoomNow) * Math.min(1, dt * 8);
    const z = zoomNow * zoomNow * (3 - 2 * zoomNow);
    camera.position.set(0, 1.15 + (headY + 0.05 - 1.15) * z, far + (1.25 - far) * z);
    camera.lookAt(0, 0.95 + (headY + 0.04 - 0.95) * z, 0);
    const b = near && stage.getObjectByName(near[0]);
    if (b) { b.getWorldPosition(at); camera.position.set(at.x + near[1] * near[2], at.y, at.z + near[1] * (1 - Math.abs(near[2]))); camera.lookAt(at); }
    stage.children[0]?.userData.springs?.update(dt);   // a long piece hangs here as it does in the world
    renderer.render(scene, camera);
  });
  async function show() {
    const n = ++building;
    // (seen from near, the face filling the picture: the finest stage, and that stays)
    const made = CODE_PEOPLE ? codePerson(contentBase, rec, { player: true, lod: 0 }).catch(e => { console.warn('creator: code person', e); return buildPerson(contentBase, rec, { share: false }); })
      : buildPerson(contentBase, rec, { share: false });
    const p = await made.catch(e => { console.warn('creator', e); return null; });
    if (!p || n !== building || !alive) return;
    stage.traverse(o => { if (o.geometry && (o.geometry.userData.own || CODE_PEOPLE)) o.geometry.dispose(); });
    stage.clear(); stage.add(p.scene);
    head = p.scene.getObjectByName('Head') || null;
    // it stands as people stand, and holds still: a face is not shaped on a moving head
    const stand = p.animations.find(c => c.name === 'stand');
    if (stand) { const m = new THREE.AnimationMixer(p.scene); m.clipAction(stand).play(); m.update(0); }
  }

  // the choices
  const panel = el.querySelector('.panel');
  const chips = (items, on) => `<div class="chips">${items.map(([k, label]) => `<button class="chip${String(k) === String(on) ? ' on' : ''}" data-k="${k}">${label}</button>`).join('')}</div>`;
  const swatches = (list, on, hex = c => c) => `<div class="chips">${list.map(c => `<button class="sw${c === on ? ' on' : ''}" data-c="${c}" style="background:${hex(c)}" title="${c}"></button>`).join('')}</div>`;
  function draw() {
    panel.innerHTML = `<h1>Your traveller</h1><div class="sub">LiteWorldsQuest</div>
      <h2>Body</h2><div data-g="base">${chips([['m', 'Man'], ['f', 'Woman']], rec.base)}</div>
      <h2>Skin</h2><div data-g="tone">${swatches(cat.tones, cat.tones[rec.tone])}</div>
      <h2>Age</h2><div data-g="age">${chips(cat.ages.map(a => [a, AGE_NAMES[a] || a]), rec.age)}</div>
      <h2>Eyes</h2><div data-g="eyes">${swatches(cat.eyes, rec.eyes, c => EYE_COLOURS[c] || cat.eyesMore?.[c] || '#666')}</div>
      <h2>Hair</h2><div data-g="hair">${CODE_PEOPLE
        ? chips([...HAIR_CHOICES[rec.base].map(([h, st]) => [h, STYLE_NAMES[st] || st]), ['', 'None']], rec.hair ? (HAIR_CHOICES[rec.base].find(c => c[1] === hairStyle(rec)) || [''])[0] : '')
        : chips([...cat.hair[rec.base].map(h => [h, HAIR_NAMES[h] || h]), ['', 'None']], rec.hair || '')}</div>
      <div data-g="hairColor" style="margin-top:8px">${swatches(cat.hairColors, rec.hairColor)}</div>
      ${CODE_PEOPLE ? '' : `<h2>Brows</h2><div data-g="brows">${chips(cat.brows.map((x, i) => [x, String(i + 1)]), rec.brows)}</div>`}
      ${(cat.beards?.[rec.base] || []).length ? `<h2>Beard</h2><div data-g="beard">${chips([...cat.beards[rec.base].map(x => [x, (CODE_PEOPLE ? BEARD_NAMES_CODE : BEARD_NAMES)[x] || x]), ['', 'None']], rec.beard || '')}</div>` : ''}
      ${!clothes ? '' : (cat.wear || []).map(k => `<h2>${WEAR_NAMES[k] || k}</h2><div data-g="wear" data-w="${k}"><div class="chips" style="margin-bottom:6px"><button class="chip${rec.wear?.[k] ? '' : ' on'}" data-k="">None</button></div>${swatches(cat.wearColors, rec.wear?.[k])}</div>`).join('')}
      <h2>Build</h2>${slider('height', rec.height, [-1, 1])}${[...cat.shape.body, ...(cat.shape.build || [])].filter(k => !cat.shape.only?.[k] || cat.shape.only[k] === rec.base).map(k => slider(k, rec.shape[k], rangeOf(k))).join('')}
      <h2>Face</h2>${[...cat.shape.face, ...(CODE_PEOPLE ? [] : cat.shape.origin)].map(k => slider(k, rec.shape[k], rangeOf(k))).join('')}`;
  }
  const rangeOf = k => cat.shape.range[k] || (cat.shape.origin.includes(k) ? [0, 1] : [-1, 1]);
  const slider = (k, v, [lo, hi]) => `<div class="row"><label>${SLIDER_NAMES[k] || k}</label><input type="range" data-s="${k}" min="${lo}" max="${hi}" step="0.05" value="${v || 0}"></div>`;
  // a slider moves the figure as it is dragged; the panel is not drawn anew under the hand
  panel.addEventListener('input', e => {
    const k = e.target.dataset?.s; if (!k) return;
    const v = Number(e.target.value);
    if (k === 'height') rec.height = v; else rec.shape = { ...rec.shape, [k]: v };
    clearTimeout(timer); timer = setTimeout(show, 120);
  });
  panel.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const g = b.closest('[data-g]')?.dataset.g;
    if (g === 'base') rec.base = b.dataset.k;
    else if (g === 'tone') rec.tone = cat.tones.indexOf(b.dataset.c);
    else if (g === 'age') rec.age = b.dataset.k;
    else if (g === 'eyes') rec.eyes = b.dataset.c;
    else if (g === 'hair') rec.hair = b.dataset.k || null;
    else if (g === 'hairColor') rec.hairColor = b.dataset.c;
    else if (g === 'brows') rec.brows = b.dataset.k;
    else if (g === 'beard') rec.beard = b.dataset.k || null;
    else if (g === 'wear') {
      const w = b.closest('[data-w]').dataset.w; rec.wear = { ...rec.wear };
      if (!b.dataset.c) delete rec.wear[w];
      else {   // put on: what shares a place with it comes off (a robe instead of tunic and trousers)
        const places = wearPlaces(cat, w);
        for (const k of Object.keys(rec.wear)) if (k !== w && wearPlaces(cat, k).some(x => places.includes(x))) delete rec.wear[k];
        rec.wear[w] = b.dataset.c;
      }
    }
    else return;
    changed();
  });
  let timer = 0;
  function changed() { rec = checkLook(cat, rec) || rec; draw(); clearTimeout(timer); timer = setTimeout(show, 100); }
  el.querySelector('.roll').addEventListener('click', () => { rec = diceLook(cat, `${id}-${++rolls}-${Date.now()}`); if (!clothes && look) rec.wear = { ...look.wear }; draw(); show(); });

  draw(); show();
  return new Promise(done => {
    el.querySelector('.enter').addEventListener('click', () => {
      const ok = checkLook(cat, rec);
      if (!ok) return;
      alive = false;
      renderer.setAnimationLoop(null); renderer.dispose();
      removeEventListener('resize', size);
      el.remove();
      player?.setTyping(false);
      onDone?.(ok);
      done(ok);
    });
  });
}
