# LWQ rebuild: the rules

Binding for every session and every agent that works on the new client (`game/`), the bake (`bake/`, `sources/`) and
the shared crate (`shared/`). The plan these rules come from: `/state/log/lwq-neubau-plan-2026-12-02.md` on the box.
The interfaces are in `docs/neubau/CORE.md`.

A rule is changed only by the integrator, after the owner (tbuuol) agreed. If a task cannot be done inside the rules,
stop and ask; do not work around them.

## 1. Who owns what

| Path | Owner | Others may |
|---|---|---|
| `game/core/` | integrator | read; ask the integrator for changes |
| `game/modules/<id>/` | the agent the module was given to | read |
| `bake/` | integrator (methods), pipeline agent (tools) | read |
| `sources/<kind>/<name>/` | the agent the asset was given to | read |
| `shared/`, `server/` | Rust agent | read |
| `checks/`, `docs/neubau/` | integrator | read |
| `client/`, `content/core/` (old beta) | nobody: frozen until phase 4 is accepted | read, copy from |

- Two agents never write the same file. An agent writes only inside the paths its task names.
- `main` is the live beta. All rebuild work is on `lwq2` (or a branch off it).
- Nothing is committed or pushed without the owner's OK. Commits are authored by tbuuol (the repo's git config) and end
  with `Co-Authored-By: Claude <model name> <noreply@anthropic.com>`.

## 2. The core

- The core is seven services and nothing else: `boot`, `assets`, `stream`, `net`, `input`, `target`, `registry`
  (`CORE.md`). The core knows no content: no place, no creature, no item, no weather by name.
- The engine (Babylon.js on WebGL2) is imported only inside `game/core/`.
- Six materials exist, all in the core: terrain, static, skinned, foliage, water, sky. All their shader variants are
  compiled behind the loading screen. Nothing compiles a shader after that (Firefox compiles on the main thread).
  A seventh material, a new variant or a new light type is a core change.
- Lights: one sun, one moon light, and a fixed pool of point lights handed out by the core. Nothing else lights.
- No COOP/COEP, no SharedArrayBuffer, no API that needs cross-origin isolation: every arcade must be able to embed the
  game.
- Quality: four tiers (low, medium, high, ultra) plus single sliders. The game proposes a tier once, at the first
  start, from a short measurement. After that only the player changes it. Nothing adapts quality at run time.
- Nothing is planned around one machine or one operating system. Ultra is built for the best picture.

## 3. Modules

- A module is a folder `game/modules/<id>/` with `module.json` and `index.js` (`CORE.md` §3).
- A module imports only its own files and `game/core/api.js`. Never the engine, never another module, never a core
  file other than `api.js`.
- No shader code in a module (no GLSL, no WGSL, no node material). Looks come from the six materials' parameters.
- Modules talk to each other only through registry events. A module must run when a module it does not depend on is
  missing.
- A module generates no geometry and no textures at run time. Everything drawn is baked. Exceptions are the core's own
  (sky, particles).
- A module states its budget per tier in `module.json` (draw calls, triangles, MB of GPU memory). Going over it fails
  the check.
- A module keeps no state the house owns. The house decides; the client shows and asks.

## 4. Interaction

- Things react only when they are in the crosshair, never by nearness. The only source is the `target` service.
- Ranges are the core's table: doors 1.7 m, candles 1.4 m, talking 3.5 m. A new kind of thing gets a row in that
  table (a core change).
- The house checks every use again (range, line of sight, ownership).

## 5. Assets and the bake

- **One source per object.** `sources/<kind>/<name>/` holds `asset.json` and exactly one high-detail model:
  `hero.blend`, or `hero.py` that builds it in Blender. Every lower LOD, the impostor and the collision shapes are
  derived from it by the bake. Nobody hand-makes a LOD. The only thing a hero says about LODs is up to which LOD a
  small piece exists (`upto`).
- **LODs do not pop.** Each LOD comes from the hero with a bounded error: surfaces are simplified (meshoptimizer),
  leaf cards are thinned and the kept ones grow (always a subset of the LOD before), rows of boards merge into one
  box of the same outline. The switch is by projected error in pixels, with hysteresis and a dithered crossfade. Far
  trees are baked impostors; far land and buildings are merged far models per block of 4 by 4 cells.
- **Textures are sets.** `sources/_tex/<name>/tex.json` names where a set comes from (and `make.py` when it is
  composed). Models carry no textures: a mesh's material is named `<kind>:<set>` and the core puts the set's
  textures on it, in the size pack of the player's quality.
- **No clipping.** Nothing overlaps, floats or is one-sided. The bake stops on a collision between solids, an object
  off the ground, or an open (one-sided) mesh that can be seen from behind.
- **Budgets.** `asset.json` names the asset's class; the class sets the limits (triangles of LOD 0, texture size,
  material count). Over the limit fails the bake. Quality comes first: raise a class limit through the integrator
  rather than degrade a model.
- **Formats.** glTF binary with meshopt compression; textures KTX2 with UASTC (colour, normals,
  occlusion/roughness/metal), in three size packs (small, medium, full). No ETC1S: its transcoder builds code from
  text at run time, and the page's content security policy allows no eval (it stays that strict).
- **Licences.** Own work or CC0 only (Poly Haven, ambientCG, Quaternius as workshop material). `asset.json` names
  licence, source and author for the model and for every texture. No Megascans/Fab, nothing with unclear terms.
- **Cells.** The world is cells of 64 m. Each cell is one pack (ground, objects, collision, module layers).
- **Files.** Every shipped file is named by its content hash and is at most 32 MB. `manifest.json` maps logical names
  to hashes and sizes (later also to ARCADE blob ids). Shipped files never change; a change is a new file.
- **Reproducible.** One command bakes everything from `sources/` and the world data. No hand steps. The house reads
  collision and navigation data from the same bake.

## 6. Working with the owner

- The plan is carried out exactly. Before any deviation: ask. Never widen the scope (this holds for sub-agents too).
- The owner always tests first, live. No own screenshots, videos or fps rounds as proof. Build, run the checks, deploy
  to `/lwq2/`, say "Ctrl+Shift+R", wait for the verdict.
- Syntax is checked with esbuild (node crashes in the build chroot).
- Keep the work log `/state/log/claude-worklog.md`: an entry before every change on the box, the result after.
- Destructive steps are confirmed first. The live house (service S68lwq) is restarted only on purpose; never kill
  processes by name pattern (the chroot sees the live house).
- No private data to outside services.

## 7. Checks

`checks/run.sh` (inside the build chroot) must pass before work is handed to the integrator, and before every deploy:

| Check | What it stops |
|---|---|
| `js` | syntax errors, imports that do not resolve (esbuild bundle of `game/core/main.js` and every module) |
| `modules` | a module without a valid `module.json`, imports across the borders of §3, engine names or shader code in a module, files in `game/core/` beyond the seven services |
| `assets` | a source without `asset.json`, more or less than one hero model, a licence that is not allowed, a texture set without licence, source and author |
| `manifest` | a shipped file whose name is not its hash, over 32 MB, missing, or not in the manifest |

The bake's own checks stop the bake (`bake/bake.py`): an asset that does not stand on the ground, a mesh that is open
(one-sided), LOD 0 over its class budget (`bake/classes.json`), a LOD that is not smaller than the one before, a
shipped file over 32 MB. The world bake (`bake/world.py`) stops on two trunks in each other, a trunk or crown in a
building, a tree on the trail, a building whose ground is not level.
