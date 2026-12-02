"""Runs inside Blender:  blender -b --python bake/blender/run.py -- <job.json>

job: {"src": sources/<kind>/<name>, "work": out folder, "texsets": {name: {dir, spec, extra}}, "do": [...]}
do "preview": renders work/preview_<view>.png (a look at the hero while making it; not a proof of anything)
do "export":  writes work/lod<N>_pre.glb (the hero, leaf cards thinned for N), work/meta.json"""
import json, math, os, sys, importlib.util
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import Kit, THIN

job = json.load(open(sys.argv[sys.argv.index("--") + 1]))
SRC, WORK = job["src"], job["work"]
os.makedirs(WORK, exist_ok=True)

spec = importlib.util.spec_from_file_location("hero", os.path.join(SRC, "hero.py"))
hero = importlib.util.module_from_spec(spec); spec.loader.exec_module(hero)


def fresh(lod=0):
    """An empty scene with the hero built for one LOD."""
    global scene, kit
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    kit = Kit(job["texsets"], lod)
    hero.build(kit)
    kit.objects = [(o, i) for o, i in kit.objects if o is not None]
    kit.solids = [(o, k) for o, k in kit.solids if o is not None]
    kit.parts = [(o, k) for o, k in kit.parts if o is not None]


fresh(0)


def bounds(objs):
    pts = np.concatenate([np.array([o.matrix_world @ v.co for v in o.data.vertices]) for o in objs])
    return pts.min(axis=0), pts.max(axis=0)


def tris(objs):
    return int(sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs))


def preview():
    fresh(int(job.get("lod", 0)))
    leaves = kit.build_cards(int(job.get("lod", 0)))
    objs = [o for o, _ in kit.objects]
    lo, hi = bounds(objs); mid = (lo + hi) / 2; size = float(max(hi - lo))
    scene.render.engine = "CYCLES"; scene.cycles.samples = int(job.get("samples", 24)); scene.cycles.use_denoising = False
    scene.cycles.device = "CPU"; scene.render.threads_mode = "AUTO"
    scene.cycles.max_bounces = 3; scene.cycles.transparent_max_bounces = 12
    scene.render.resolution_x = scene.render.resolution_y = int(job.get("res", 1100))
    scene.view_settings.view_transform = "Filmic" if "Filmic" in [i.identifier for i in type(scene.view_settings).bl_rna.properties["view_transform"].enum_items] else "AgX"
    w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (0.55, 0.68, 0.9, 1); bg.inputs["Strength"].default_value = 0.9
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 3.2; sun.data.angle = 0.03
    sun.rotation_euler = (math.radians(52), 0, math.radians(35)); scene.collection.objects.link(sun)
    g = bpy.data.meshes.new("ground"); r = size * 4
    g.from_pydata([(-r, -r, 0), (r, -r, 0), (r, r, 0), (-r, r, 0)], [], [(0, 1, 2, 3)])
    gm = bpy.data.materials.new("ground"); gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.2, 0.09, 1)
    g.materials.append(gm); scene.collection.objects.link(bpy.data.objects.new("ground", g))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam
    cam.data.lens = 50
    for name, (az, el, dist, look) in job.get("views", {"side": (25, 8, 2.3, 0.5)}).items():
        a, e = math.radians(az), math.radians(el)
        target = np.array([mid[0], mid[1], lo[2] + (hi[2] - lo[2]) * look])
        pos = target + np.array([math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)]) * size * dist
        pos[2] = max(pos[2], 1.6)
        cam.location = pos.tolist()
        d = target - pos
        cam.rotation_euler = __import__("mathutils").Vector(d.tolist()).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(WORK, f"preview_{name}.png")
        bpy.ops.render.render(write_still=True)
    print("PREVIEW", {"tris": tris(objs), "cards": len(kit.cards), "size": (hi - lo).round(2).tolist()})


if "preview" in job["do"]:
    preview()


# ---- export: the hero, joined per material (moving parts stay their own), one file per LOD ----------------------
def open_edges(ob):
    """How many edges are not closed. A closed surface (or several, even touching ones) uses every edge as often
    in one direction as in the other; positions decide, not vertex numbers, so split vertices do not matter."""
    use = {}
    co = [tuple(round(c, 4) for c in v.co) for v in ob.data.vertices]
    for poly in ob.data.polygons:
        vs = [co[i] for i in poly.vertices]
        for a, b in zip(vs, vs[1:] + vs[:1]):
            if a == b: continue
            if a < b: use[a, b] = use.get((a, b), 0) + 1
            else: use[b, a] = use.get((b, a), 0) - 1
    return sum(1 for n in use.values() if n != 0)


def join_by_material():
    """Everything fixed becomes one mesh per material; each moving part one per material under a node part:<name>."""
    parts = {}
    for o, part in kit.parts:
        parts.setdefault(part, {"pivot": [round(c, 4) for c in o.location], "node": f"part:{part}"})
    groups = {}
    for o, info in kit.objects:
        groups.setdefault((info["part"] or "", info["kind"], info["texset"]), []).append(o)
    joined = []
    for (part, kind, texset), objs in sorted(groups.items()):
        for o in scene.objects: o.select_set(False)
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1: bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = ob.data.name = (f"part:{part}:{texset}" if part else f"{kind}:{texset}")
        joined.append((ob, part, kind, texset))
    for part in parts:
        root = bpy.data.objects.new(f"part:{part}", None); scene.collection.objects.link(root)
        root.location = parts[part]["pivot"]
        for ob, p, _, _ in joined:
            if p == part:
                world = ob.matrix_world.copy(); ob.parent = root; ob.matrix_world = world
    bpy.context.view_layer.update()
    return joined, parts


def export():
    budget = job["class"]
    problems, lods = [], []
    for n in range(len(budget["lods"])):
        fresh(n)
        leaves = kit.build_cards(n)
        if n == 0:
            lo, hi = bounds([o for o, _ in kit.objects])
            # checks on the hero (RULES.md §5)
            if not -0.6 <= lo[2] <= 0.02:
                problems.append(f"does not stand on the ground: lowest point z = {lo[2]:.3f}")
            for o, info in kit.objects:
                if info["kind"] == "foliage" or info.get("buried_ends"): continue
                e = open_edges(o)
                if e: problems.append(f'"{info["name"]}" is open (one-sided) at {e} edges')
            # collision, read off the geometry
            solids = []
            part_of = dict(kit.parts)
            for o, kind in kit.solids:
                pts = np.array([o.matrix_world @ v.co for v in o.data.vertices])
                if kind == "trunk":
                    low = pts[(pts[:, 2] > 0.9) & (pts[:, 2] < 1.7)]
                    c = low[:, :2].mean(axis=0); r = float(np.linalg.norm(low[:, :2] - c, axis=1).max())
                    solids.append({"shape": "cylinder", "of": o.name, "x": round(float(c[0]), 3), "y": round(float(c[1]), 3),
                                   "radius": round(r, 3), "z0": 0.0, "z1": round(float(min(pts[:, 2].max(), 4.0)), 3)})
                else:
                    solids.append({"shape": "box", "of": o.name, "min": pts.min(axis=0).round(3).tolist(),
                                   "max": pts.max(axis=0).round(3).tolist(), "part": part_of.get(o)})
        joined, parts = join_by_material()
        mats = sorted({f"{k}:{t}" for _, _, k, t in joined})
        for o in scene.objects: o.select_set(o.type in ("MESH", "EMPTY"))
        bpy.ops.export_scene.gltf(filepath=os.path.join(WORK, f"lod{n}_pre.glb"), export_format="GLB", use_selection=True,
                                  export_image_format="NONE", export_normals=True, export_tangents=False, export_yup=True,
                                  export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True,
                                  export_materials="EXPORT", export_extras=False, export_animations=False, export_apply=False)
        lods.append({"tris": tris([o for o, *_ in joined]), "cards": sum(1 for c in kit.cards if c["rank"] < THIN[n][0])})
        if n == 0:
            meta = {"size": (hi - lo).round(3).tolist(), "min": lo.round(3).tolist(), "max": hi.round(3).tolist(),
                    "materials": mats, "solids": solids, "parts": parts}
            if lods[0]["tris"] > budget["tris"]: problems.append(f"LOD 0 has {lods[0]['tris']} triangles, the class allows {budget['tris']}")
            if len(mats) > budget["materials"]: problems.append(f"{len(mats)} materials, the class allows {budget['materials']}")
    meta.update(pre=lods, problems=problems)
    json.dump(meta, open(os.path.join(WORK, "pre.json"), "w"), indent=1)
    print("EXPORT", json.dumps({"tris": [l["tris"] for l in lods], "materials": meta["materials"], "solids": len(meta["solids"]), "parts": list(meta["parts"])}))
    for p in problems: print("CHECK", p)


if "export" in job["do"]:
    export()


# ---- impostor: the hero seen from N x N directions of the upper half sphere (hemi-octahedral), no light ----------
def hemi_oct(u, v):
    """Atlas position 0..1 -> direction (Blender space, Z up). The four corners are the horizon, the middle is up."""
    tx, ty = u * 2 - 1, v * 2 - 1
    ax, ay = (tx + ty) * 0.5, (tx - ty) * 0.5
    d = np.array([ax, ay, 1 - abs(ax) - abs(ay)])
    return d / np.linalg.norm(d)


def impostor():
    import mathutils
    N, F = int(job["impostor"]["frames"]), int(job["impostor"]["frame_px"])
    fresh(0); kit.build_cards(0)
    objs = [o for o, _ in kit.objects]
    lo, hi = bounds(objs); centre = (lo + hi) / 2
    pts = np.concatenate([np.array([o.matrix_world @ v.co for v in o.data.vertices]) for o in objs])
    radius = float(np.linalg.norm(pts - centre, axis=1).max()) * 1.01
    scene.render.engine = "CYCLES"; scene.cycles.device = "CPU"; scene.cycles.samples = 16; scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 0; scene.cycles.transparent_max_bounces = 32
    scene.render.film_transparent = True; scene.render.resolution_x = scene.render.resolution_y = F
    scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"; scene.view_settings.look = "None"
    scene.display_settings.display_device = "sRGB"
    w = bpy.data.worlds.new("w"); scene.world = w
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = radius * 2; cam.data.clip_start = 0.01; cam.data.clip_end = radius * 4

    def flat(mat, what):
        """The material without light: its colour, or its normal as a colour (glTF space: Y up)."""
        nt = mat.node_tree
        tex = next(n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image.colorspace_settings.name == "sRGB")
        out = nt.nodes["Material Output"]
        em = nt.nodes.new("ShaderNodeEmission")
        if what == "color":
            nt.links.new(tex.outputs["Color"], em.inputs["Color"])
        else:
            geo = nt.nodes.new("ShaderNodeNewGeometry"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); comb = nt.nodes.new("ShaderNodeCombineXYZ")
            face = nt.nodes.new("ShaderNodeVectorMath"); face.operation = "MULTIPLY"            # the side that is seen
            sign = nt.nodes.new("ShaderNodeMath"); sign.operation = "MULTIPLY_ADD"; sign.inputs[1].default_value = -2; sign.inputs[2].default_value = 1
            nt.links.new(geo.outputs["Backfacing"], sign.inputs[0])
            nt.links.new(geo.outputs["Normal"], face.inputs[0]); nt.links.new(sign.outputs[0], face.inputs[1])
            nt.links.new(face.outputs[0], sep.inputs[0])
            neg = nt.nodes.new("ShaderNodeMath"); neg.operation = "MULTIPLY"; neg.inputs[1].default_value = -1
            nt.links.new(sep.outputs["Y"], neg.inputs[0])
            nt.links.new(sep.outputs["X"], comb.inputs["X"]); nt.links.new(sep.outputs["Z"], comb.inputs["Y"]); nt.links.new(neg.outputs[0], comb.inputs["Z"])
            half = nt.nodes.new("ShaderNodeVectorMath"); half.operation = "MULTIPLY_ADD"
            half.inputs[1].default_value = (0.5, 0.5, 0.5); half.inputs[2].default_value = (0.5, 0.5, 0.5)
            nt.links.new(comb.outputs[0], half.inputs[0]); nt.links.new(half.outputs[0], em.inputs["Color"])
        if tex.image.depth == 32 and mat.name.startswith("foliage"):
            clear = nt.nodes.new("ShaderNodeBsdfTransparent"); mix = nt.nodes.new("ShaderNodeMixShader")
            nt.links.new(tex.outputs["Alpha"], mix.inputs[0]); nt.links.new(clear.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2])
            nt.links.new(mix.outputs[0], out.inputs["Surface"])
        else:
            nt.links.new(em.outputs[0], out.inputs["Surface"])

    os.makedirs(os.path.join(WORK, "imp"), exist_ok=True)
    for what in ("color", "normal"):
        if what == "normal":
            scene.view_settings.view_transform = "Raw"
        for m in bpy.data.materials:
            if m.use_nodes and ":" in m.name: flat(m, what)
        for j in range(N):
            for i in range(N):
                d = hemi_oct(i / (N - 1), j / (N - 1))
                d[2] = max(d[2], 0.0); d /= np.linalg.norm(d)
                cam.location = (centre + d * radius * 2).tolist()
                up = "Y" if d[2] < 0.999 else "Y"
                cam.rotation_euler = mathutils.Vector((-d).tolist()).to_track_quat("-Z", "Y").to_euler()
                scene.render.filepath = os.path.join(WORK, "imp", f"{what}_{j}_{i}.png")
                bpy.ops.render.render(write_still=True)
    json.dump({"frames": N, "frame_px": F, "centre": centre.round(4).tolist(), "radius": round(radius, 4)},
              open(os.path.join(WORK, "imp", "imp.json"), "w"))
    print("IMPOSTOR", N * N, "views")


if "impostor" in job["do"]:
    impostor()
