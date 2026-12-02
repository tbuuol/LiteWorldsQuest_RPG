// Entry: starts the seven services, then the modules. Phase 0: only puts the shells together.

import { createBoot } from './boot.js';
import { createAssets } from './assets.js';
import { createStream } from './stream.js';
import { createNet } from './net.js';
import { createInput } from './input.js';
import { createTarget } from './target.js';
import { createRegistry } from './registry.js';

export function createCore() {
  const core = {};
  core.boot = createBoot(core);
  core.assets = createAssets(core);
  core.stream = createStream(core);
  core.net = createNet(core);
  core.input = createInput(core);
  core.target = createTarget(core);
  core.registry = createRegistry(core);
  return Object.freeze(core);
}
