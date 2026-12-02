# LWQ rebuild: the bake

`sources/` in, `dist/lwq2/` out. One command, inside the build chroot (tools once: `bake/install_tools.sh`):

```
/state/build/enter.sh python3 /root/LiteWorldsQuest_RPG/bake/bake.py all
/state/build/enter.sh sh /root/LiteWorldsQuest_RPG/game/vendor/fetch.sh      # once: the engine, pinned
/state/build/enter.sh python3 /root/LiteWorldsQuest_RPG/game/build.py       # the client into dist/lwq2
```

A second run reuses `bake/cache/` (downloads, prepared textures, Blender results, KTX2 files) as long as nothing they
come from changed. `dist/` and `bake/cache/` are not in git.

## Sources

```
sources/_tex/<set>/tex.json     a texture set: where it comes from (ambientCG id), licence, tile size in metres
sources/_tex/<set>/make.py      only for composed sets (beech_twig: sprays composed from single scanned leaves)
sources/<kind>/<name>/asset.json   name, budget class, texture sets, whether it gets an impostor, licences
sources/<kind>/<name>/hero.py      build(kit): the object at full detail (bake/blender/kit.py is what it gets)
```

A hero describes geometry as plain arrays (tubes, boxes, leaf cards) and marks what is solid (`solid=`), what moves
(`part=`, `pivot=`) and up to which LOD a small piece exists (`upto=`). Vertex colours carry the wind: R sway of the
branch (0 at the trunk, 1 at the tips), G flutter of the leaf, B a phase per main branch.

Looking at a hero while making it: `bake.py preview tree/beech side=25,6,1.6,0.5 [lod=2]` renders
`bake/cache/work/<asset>/preview_<view>.png` (azimuth, elevation, distance, look-at height). It is a working aid, not a
proof: the owner judges in the game.

Game space is metres, Y up, right-handed: a hero's x, y, z (Z up) becomes x, z, -y. Texture coordinates are stored
as floats (they tile), positions and normals quantised.

## What comes out

`dist/lwq2/manifest.json` maps logical names to `{hash, size}`; the file itself is `dist/lwq2/a/<hash>.<ext>`.

| Logical name | What |
|---|---|
| `model/<kind>/<name>/lod<N>.glb` | LOD N: one mesh per material, meshopt compressed (`EXT_meshopt_compression`, `KHR_mesh_quantization`), no textures inside. Materials are named `<kind>:<set>` (`static:bark_beech`, `foliage:beech_twig`). A moving part is a node `part:<name>` at its pivot with its meshes under it. Attributes: position, normal, UV, colour (wind). glTF space: Y up |
| `model/<kind>/<name>/meta.json` | size, the LODs (`tris`, `error_m`: switch when the error projects under about a pixel), `solids` (cylinder or box, hero space: Z up, metres), `parts` (pivot), the impostor, the licences |
| `model/<kind>/<name>/impostor.{color,normal}.<pack>.ktx2` | trees: 8 by 8 views of the upper half sphere (hemi-octahedral: the atlas corners are the horizon, the middle is straight down on the tree), each view an orthographic picture of the bounding sphere (`centre`, `radius` in meta). Colour without light plus coverage in alpha; normals in the tree's own space (glTF, Y up), `0.5 + 0.5 n` |
| `tex/<set>/{color,normal,orm}.<pack>.ktx2` | a texture set in the packs `full`, `medium` (half), `small` (quarter). All UASTC with mipmaps (zstd inside). Colour: sRGB, alpha when the set has it. Normal: OpenGL, +Y. ORM: occlusion, roughness, metal |
| `world/<name>/world.json` | a baked area (`sources/_world/<name>/world.json`, made by `bake/world.py`): cells, grid step, height range, the ground's texture sets, objects (model, position, yaw), the trees' file, the camera ride (points in game space) |
| `world/<name>/ground.bin` | heights as uint16 (row by row along z, `points` by `points`, scaled to the height range), then the ground mix as uint8 (0 first texture set .. 255 second) |
| `world/<name>/trees.bin` | float32 per tree: x, y, z, yaw, scale |
| `app/main.js`, `app/ktx2/*` | the client and the texture decoders, added by `game/build.py` (which also writes `index.html`) |
| `tex/<set>/shadow.ktx2` | leaf sets only: the alpha the leaves cast as shadow (four fifths taken out in patches, so crowns let flecks of sun through) |
| `tex/<set>/info.json` | tile size, alpha, licence; for leaf sets the sprays (atlas cell, root, outline) |

`dist/lwq2/report.md` lists triangles and sizes per asset and per pack.

## Checks that stop the bake

An asset that does not stand on the ground; a mesh that is open (one-sided), except tube ends declared as buried in
their parent; LOD 0 over its class budget (`bake/classes.json`); a LOD that is not smaller than the one before; a
shipped file over 32 MB.
