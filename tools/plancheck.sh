#!/bin/sh
# tools/plancheck.sh [place file ...] -- what the house (server/src/plan.rs and plan_*.rs) and the client
# (client/src/plan.js and plan_*.js) reckon for a place, held against each other: both must agree, in every list and
# in its order. Prints what does not fit in the place (the house's check). No file named: every place of
# content/core/places. Run inside the build chroot (needs the built house and node).
# (Not held against each other: everyone's day and the guards' posts, which only the house makes.)
R=/root/LiteWorldsQuest_beta
H=${LWQ_HOUSE:-/root/lwq-static/x86_64-alpine-linux-musl/release/lwq-house}
[ $# = 0 ] && set -- $R/content/core/places/*.json
T=$(mktemp -d)
cat > $T/js.mjs <<'JS'
import fs from 'fs';
import path from 'path';
import { completePlace } from '/root/LiteWorldsQuest_beta/client/src/plan.js';
const file = process.argv[2];
// the ground as the plans read it (client/src/ground.js planHeight): straight between the four samples about a point
const W = path.join(path.dirname(file), '..', 'world');
let world;
if (fs.existsSync(path.join(W, 'ground.json'))) {
  const g = JSON.parse(fs.readFileSync(path.join(W, 'ground.json'))), hb = fs.readFileSync(path.join(W, 'ground.bin'));
  const h = (i, j) => g.base + hb.readUInt16LE((j * g.nx + i) * 2) / 100.0;
  world = { sea: g.sea, G(x, z) {
    const fx = (x - g.extent[0]) / g.step, fz = (z - g.extent[1]) / g.step;
    const ix = Math.min(Math.max(Math.trunc(fx), 0), g.nx - 2), iz = Math.min(Math.max(Math.trunc(fz), 0), g.nz - 2), tx = fx - ix, tz = fz - iz;
    return (h(ix, iz) * (1 - tx) + h(ix + 1, iz) * tx) * (1 - tz) + (h(ix, iz + 1) * (1 - tx) + h(ix + 1, iz + 1) * tx) * tz;
  } };
}
const A = completePlace(JSON.parse(fs.readFileSync(file)), world), B = JSON.parse(fs.readFileSync(process.argv[3]));
let n = 0;
const say = (path, a, b) => { if (n++ < 40) console.log(' ', path, JSON.stringify(a), '!=', JSON.stringify(b)); };
function cmp(a, b, path) {
  if (typeof a === 'number' && typeof b === 'number') { if (Math.abs(a - b) > 1e-9) say(path, a, b); return; }
  if (Array.isArray(a) && Array.isArray(b)) { if (a.length !== b.length) say(path + '.length', a.length, b.length); for (let i = 0; i < Math.min(a.length, b.length); i++) cmp(a[i], b[i], `${path}[${a[i] && a[i].id ? a[i].id : i}]`); return; }
  if (a && b && typeof a === 'object' && typeof b === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { if (k === 'day') continue; if (!(k in a) || !(k in b)) { say(path + '.' + k, a[k], b[k]); continue; } cmp(a[k], b[k], path + '.' + k); } return; }
  if (a !== b) say(path, a, b);
}
for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
  if (k === 'guards' || k === 'priest') continue;          // (their posts and days are the house's to make)
  if (!(k in A) || !(k in B)) { say(k, A[k], B[k]); continue; }
  cmp(A[k], B[k], k);
}
const len = k => (A[k] || []).length;
console.log(`${A.id}: ` + (n ? `house and client differ: ${n}` : `house and client agree (${len('solids')} solids, ${len('doors')} doors, ${len('seats')} seats, ${len('floors')} floors, ${len('foes')} foes, ${len('npcs')} people, ${len('plots')} plots)`));
process.exit(n ? 1 : 0);
JS
bad=0
for F in "$@"; do
  [ -f "$F" ] && [ "$(basename "$F")" != index.json ] || continue
  $H --plan "$F" > $T/house.json || bad=1
  node $T/js.mjs "$F" $T/house.json || bad=1
done
rm -rf $T
[ $bad = 0 ]
