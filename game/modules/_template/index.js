// Copy this folder to start a module. Rules: docs/neubau/RULES.md §3. Interfaces: docs/neubau/CORE.md.

import { defineModule } from '../../core/api.js';

let core = null;

export default defineModule({
  init(c) { core = c; },
  enterCell(cell) {},
  leaveCell(cell) {},
  update(dt) {},
  setQuality(q) {},
  dispose() { core = null; },
});
