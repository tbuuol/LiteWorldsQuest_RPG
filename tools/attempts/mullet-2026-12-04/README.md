# A mullet cut out of MakeHuman's hairstyles (tried 2026-12-04, taken out again)

Wanted: one more hairstyle for the people kit, a mullet: short on top, the sides shorn, long from the crown down the
back. MakeHuman's system assets (the kit's only source, CC0) have none, so it was to be cut in the bake
(`tools/bake/kit.py`) out of the styles that are there. Six tries; the last ones were shown to the operator, who still
saw faults. It is not in the game. This folder keeps what was learned, so the next try does not start at zero.

## What is here

- `kit.py.patch`: the last state as a patch to `tools/bake/kit.py` (functions `mullet`, `side_by_side`, the table
  `HAIR_MADE`, the catalogue's `hairMade`). Apply, then bake: `blender -b --factory-startup -noaudio --python tools/bake/kit.py`.
- `two-styles-joined.jpg`: try 5 (man above, woman below; front, side, three quarters from behind).
- `one-style-cut.jpg`: try 6, the last.

The client needed three small things, not kept as code: the name in `creator.js` (`HAIR_NAMES.mullet`), and in
`kit.js` the dice leaving out `cat.hairMade` (villagers and rolled looks keep to MakeHuman's own styles). The house
needs the new `kit.json` and a restart, or it throws the style out of a player's look (`server/src/look.rs`).

## How it was built

Everything happens once, in Blender; the game only loads `{m,f}_hair_mullet.glb` like any other style.

- **Cutting along a shape, not along the mesh.** A style is kept where a function `f(p) > 0`; every edge that crosses
  `f = 0` is parted exactly there (halved in on, since `f` is not straight along an edge), then the outside is
  deleted. This is the cut the underwear uses (`cut_cloth`); it gives clean rims where choosing whole faces gave
  stairs. A new vertex remembers the two it lies between and how far, so it can be put between them at every one of
  the kit's shape keys.
- **The shapes**, measured from the head (its top, its middle front to back, the brows' height): a line for the shorn
  side that falls from the brow's corner to behind the ear; the top above it; the back from behind the ears, as wide
  as the head there and as the neck below, down to the shoulders, rounded below.
- **Stubble** for the shorn sides: a cap cut from the scalp itself (the body's own faces over the ear, behind the
  temple's hairline, under the top), following the body through every shape key as the underwear does, held a hair's
  breadth over the skin. Its picture is a third column in the style's texture: grey with an alpha under the solid
  pass's threshold (so only the soft pass draws it: a shadow of hair on skin), running out to the front and over the ear.
- **One texture per style** is all the client knows, so the pictures of the parts lie side by side in one
  (`hair/mullet.png`) and the parts' UVs are moved into their column.

## The tries, and what was wrong with each

1. Top of `short01` + back of `long01`, whole faces chosen by their centre. Stairs along every cut; the back far too
   long and wide; long hair still beside the face. ("Patchwork.")
2. The same, cut along shapes. The upper line clean; the back still as long and wide: the limits were right, the
   numbers too generous (the long style stands 13 cm off the middle).
3. Back to the shoulders, neck-wide, rounded. Read as a mullet from afar. Went into the beta; the operator sent
   photographs of the real thing: the sides are not bare but stubble, the line slants, the long hair is thin and
   starts behind the ears.
4. After the photographs: `short04` (brushed back) lifted to stand, a stubble cap chosen by nearness to the short
   style, the back from under the crown. The cap lay over forehead, ears and cheeks (the short style's cards reach
   there); the back hung like a curtain.
5. The cap by position (over the ear, behind the temple), softer; the top flat again (the lifted top was a bulge, and
   the top is meant short). Fault: the border between the short top and the long back is coarse and does not match
   (two styles lie at different distances from the skull and have different strands), and snippets of cut strands
   stay at the neck.
6. All of it from one style (`long01`): top and back are one mesh, only the sides are cut out; at the neck the cut
   starts further back. The border is gone and the woman is clean. On the man a piece of the back stands off, seen
   from behind, and the side's line has a notch; the back stays a closed sheet, not thin strands.

## What to take from it

- Two styles joined never meet cleanly. One style, cut, has no seam but keeps its own faults: a long style's cards are
  laid for long hair (layers, an inner sheet at the neck), and what a cut leaves of them shows.
- Small leftovers are not caught by throwing out small islands (tried: by area); the strands are joined to larger ones.
- Standing, spiky hair cannot be had by moving a lying style outward.
- A mullet wants a style built for it: its own cards for top, sides and back, drawn onto this head. The cutting
  (`part`), the stubble cap and the pictures side by side would serve that too.
