// The worker of model.js: the long reckoning off the page's own thread. Jobs: 'body' (bake.js), 'wear' (wear.js: the
// pieces asked for, in all three stages), 'hair' (hair.js: the parts asked for, in all three stages, with what
// fit() needs for them). Answers { id, ok } or { id, err }.
import { bakeBody, fitData } from './bake.js';
import { buildPieces } from './wear.js';
import { growParts } from './hair.js';
const JOBS = {
  body: () => bakeBody(),
  wear: d => buildPieces(d.list),
  hair: d => { const o = growParts(d.names, d.lidLine); for (const k in o) o[k].fit = fitData(o[k].pos); return o; },
};
onmessage = e => {
  const { id, job } = e.data;
  try { postMessage({ id, ok: JOBS[job](e.data) }); }
  catch (err) { postMessage({ id, err: String(err && err.stack || err) }); }
};
