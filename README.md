# LiteWorldsQuest

A first-person multiplayer RPG for the arcades, drawn in the browser and decided by one server, the house.

| Path | What it is |
|---|---|
| `server/` | The house (Rust): the only authority, WebSocket, 20 ticks a second |
| `client/`, `content/core/` | The beta as it runs today (three.js); frozen while the client is rebuilt |
| `game/` | The new client: a small core of seven services and modules |
| `bake/`, `sources/` | The asset bake and its sources |
| `checks/` | The automatic checks |
| `tools/` | Older tools and the beta's bakers |
| `docs/neubau/` | `ARCHITECTURE.md` (house and content), `RULES.md` (binding rules of the rebuild), `CORE.md` (the core's interfaces) |

The first version of the game (the ASHVALE-style inscribed page: `src/`, `build.py`, `config.json`, `assets/`, `dev/`)
was taken out on 2026-12-02; it is in the history before that.
