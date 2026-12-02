# LWQ rebuild: the core and its interfaces

Version 0 (phase 0): the shape is agreed, the services are empty shells. The prototype (phase 2) and the core build
(phase 3) fill them. After phase 3 the interfaces are frozen: later changes go through the integrator and the owner.

The rules these interfaces serve are in `RULES.md`.

## 1. The parts

```
sources/ + world data ──bake──▶ packs named by hash + manifest.json ──▶ served by the box (/lwq2/) or as ARCADE blobs
                                                                          │
browser:   core (7 services) ◀── modules (content and features) ◀─────────┘
                │
                └── net ──▶ house (Rust, the only authority)   shared crate: wire format + movement, also as WASM
```

Folders:

| Path | What |
|---|---|
| `game/index.html`, `game/core/main.js` | the page and the entry: starts the services, then the modules |
| `game/core/<service>.js` | the seven services; bigger ones get a folder `game/core/<service>/` |
| `game/core/api.js` | the only file a module imports |
| `game/modules/<id>/` | one module each |
| `game/vendor/` | the engine, pinned |
| `bake/` | the bake tools |
| `sources/<kind>/<name>/` | one asset's source |
| `shared/` | Rust crate: protocol and movement (house and client) |
| `checks/` | the automatic checks |

## 2. The seven services

A module gets them as one object in `init(core)`. Everything below is the whole surface; what is not listed does not
exist for a module.

### boot: the engine, quality, the frame

| Call | What |
|---|---|
| `core.boot.quality` | the current settings, read only: `{tier, renderScale, viewCells, shadows, ao, grass, texturePack, aa}` |
| `core.boot.env.set(values)` | the shared lighting state: sun and moon direction and colour, sky light, fog (colour, density, height), exposure, wetness, wind (direction, strength, gust), season (0..1). All six materials read it |
| `core.boot.lights.point({pos, color, range, flicker})` → light | one light from the fixed pool; `light.set(...)`, `light.free()`. Returns `null` when the pool is used up |
| `core.boot.particles(kind, values)` → emitter | a core particle effect (`rain`, `snow`, `sparks`, `smoke`, `flame`); `emitter.set(...)`, `emitter.free()` |
| `core.boot.time` | seconds since start; `core.boot.frame` the frame number |

The quality menu belongs to boot. A change calls every module's `setQuality(q)`.

### assets: files in, things on screen

| Call | What |
|---|---|
| `core.assets.json(name)` → Promise | a baked data file |
| `core.assets.model(name)` → Promise<Model> | a baked model with its LOD chain, impostor and collision |
| `model.spawn({pos, rot, scale, cell})` → Instance | one object. `instance.set(...)`, `.show(bool)`, `.param(name, value)` (material parameters such as tint), `.play(clip, {loop, speed, fade})` for skinned models, `.attach(bone, instance)`, `.remove()` |
| `model.spawnMany(transforms, cell)` → Batch | many of the same (trees, rocks, grass): instanced, LOD, crossfade and impostors are the core's. `batch.remove()` |
| `core.assets.sound(name)` → Promise<AudioBuffer> | a sound; playing it is the module's (Web Audio) |
| `core.assets.progress` | loaded and total bytes, for the loading screen |

Loading, the caches (Cache API and OPFS), decoding in workers, the texture pack for the tier and
`navigator.storage.persist()` are inside this service. A module names things by their logical name; it never sees a
hash or a URL.

### stream: the world in cells

| Call | What |
|---|---|
| `core.stream.cellAt(x, z)` → cell id | which 64 m cell a point is in |
| `core.stream.active()` → cell ids | the cells loaded now |
| `core.stream.layer(cell, moduleId)` → data or null | what the bake put into that cell for a module |
| `core.stream.height(x, z)` → number | ground height (null outside loaded cells) |

The service loads the cells around the player (by `quality.viewCells`), the far models behind them, and unloads what
is left behind, with a budget of GPU uploads per frame. Modules hear of it through `enterCell` and `leaveCell`.

### net: the house

| Call | What |
|---|---|
| `core.net.state` | `offline`, `connecting`, `online`; `core.net.door` is `ws` or `mesh` |
| `core.net.me` | the own player: id, predicted position, look |
| `core.net.entity(id)` → state or null | an entity as the house sent it, interpolated to now (position, heading, kind, flags) |
| `core.net.entities(kind)` → ids | the entities in view |
| `core.net.on(kind, fn)` | a message kind from the house |
| `core.net.send(kind, payload)` | an intent to the house (never a result) |
| `core.net.clock` | the world clock (the house's), for everything that must look the same for everyone |

The wire format, the two doors (WebSocket on this arcade, the mesh room on others), prediction and interpolation are
inside. Message kinds are defined in the shared crate; a module lists the kinds it uses in `module.json`.

### input: keys, mouse, touch, camera

| Call | What |
|---|---|
| `core.input.action(name)` → value | the state of an action (`move`, `look`, `jump`, `run`, `use`, `menu`, ...) whatever the device |
| `core.input.on(name, fn)` | when an action fires |
| `core.input.define(name, {key, pad, touch})` | a module adds an action with its default bindings |
| `core.input.camera` | position, direction, field of view, read only |
| `core.input.capture(owner, bool)` | a module takes the input while its window is open |

### target: what is in the crosshair

| Call | What |
|---|---|
| `core.target.add({id, kind, instance, label, use})` → handle | makes an instance usable. `kind` picks the range from the core's table. `handle.remove()` |
| `core.target.current` | what is aimed at now and in range: `{id, kind, distance, point}` or null |
| `core.target.on('change', fn)` | the aimed thing changed (for the prompt on screen) |

One ray from the camera each frame. Nothing in the game reacts by distance alone.

### registry: the modules

| Call | What |
|---|---|
| `core.registry.on(event, fn)`, `.emit(event, data)` | events between modules, named `<module id>:<event>` |
| `core.registry.has(id)` | whether a module is loaded |
| `core.registry.setting(key, fallback)` → value, `.setSetting(key, value)` | a module's own settings, kept per player |
| `core.registry.ui(id)` → HTMLElement | a module's own layer for menus and HUD (plain DOM) |

## 3. A module

`game/modules/<id>/module.json`:

```json
{
  "id": "weather",
  "version": 1,
  "depends": ["sky"],
  "packs": ["weather/rain"],
  "wire": [],
  "budget": {
    "low":    {"draws": 2, "tris": 2000,  "mb": 2},
    "medium": {"draws": 3, "tris": 6000,  "mb": 4},
    "high":   {"draws": 4, "tris": 12000, "mb": 8},
    "ultra":  {"draws": 4, "tris": 24000, "mb": 8}
  }
}
```

`game/modules/<id>/index.js`:

```js
export default {
  init(core) {},        // once, behind the loading screen; may return a Promise
  enterCell(cell) {},   // a cell came into view
  leaveCell(cell) {},   // a cell left
  update(dt) {},        // every frame
  setQuality(q) {},     // the player changed the settings
  dispose() {},         // the module is taken out
};
```

Every hook is optional. The registry starts modules in the order of their `depends`.

## 4. Quality tiers

| | low | medium | high | ultra |
|---|---|---|---|---|
| full cells around the player | 3×3 | 3×3 | 5×5 | 7×7 |
| far models | near blocks | yes | yes | yes, furthest |
| texture pack | small | medium | full | full |
| sun shadows | simple | 2 cascades | 4 cascades | 4 cascades, highest resolution |
| ambient occlusion | off | off | on | on |
| edges | FXAA | 4× MSAA | 4× MSAA | 4× MSAA, TAA optional |
| grass | sparse | medium | dense | densest |
| render scale | 0.75 | 1 | 1 | 1 |

The numbers are settled by the prototype. Each value is also a single slider in the menu.

## 5. Not in version 0

Decided later, with the phase that needs it: the wire kinds for items and combat (phase 4 and 6), the layer formats
per module (phase 4), the manifest's blob ids (phase 7), the housekeeper hand-over (phase H).
