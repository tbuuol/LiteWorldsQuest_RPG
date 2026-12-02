// The only file a module imports (RULES.md §3).
// A module gets the seven services as `core` in init(core); this file carries what it needs besides that.

export { HOOKS, TIERS } from './registry.js';

/** Declares a module. Gives editors the shape and the check one place to look. */
export function defineModule(hooks) {
  return hooks;
}
