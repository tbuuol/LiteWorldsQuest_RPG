"""What a hero.py gets: `build(kit)`. The hero describes the object at full detail as plain arrays; the kit turns
them into Blender meshes and remembers what the bake needs to derive the rest (leaf cards for thinning, solids for
collision, moving parts).

Units are metres, Z is up, the object stands on z = 0 around the origin. Materials are named `<kind>:<texture set>`
with kind one of the core's six (static, foliage, ...)."""
import json, math
import bpy
import numpy as np

# leaf cards per LOD: (share of cards kept, how much the kept ones grow). The kept area stays about the same.
THIN = [(1.0, 1.0), (0.60, 1.26), (0.34, 1.62), (0.17, 2.15)]


class Geo(tuple):
    """(verts, faces, uvs) of one piece; a box also remembers what it is (rec), so boxes can be merged."""
    rec = None


EMPTY = Geo((np.zeros((0, 3)), [], np.zeros((0, 2))))


class Kit:
    def __init__(self, texsets, lod=0):
        self.lod = lod                    # the hero is built once per LOD: pieces say up to which LOD they exist
        self.texsets = texsets            # name -> {"dir": str, "spec": {...}, "extra": {...} | None}
        self.objects = []                 # (object, info)
        self.cards = []                   # leaf cards, kept as data: built per LOD
        self.solids, self.parts = [], []
        self._mats = {}

    # ---- textures and materials -------------------------------------------------------------------------------
    def tex(self, name):
        t = self.texsets[name]
        return {**t["spec"], **(t["extra"] or {})}

    def material(self, kind, texset):
        key = f"{kind}:{texset}"
        if key in self._mats: return self._mats[key]
        t = self.texsets[texset]
        m = bpy.data.materials.new(key); m.use_nodes = True
        nt = m.node_tree; b = nt.nodes["Principled BSDF"]
        img = lambda f, cs: (lambda n: (setattr(n, "image", bpy.data.images.load(f"{t['dir']}/{f}")),
                                        setattr(n.image.colorspace_settings, "name", cs), n)[2])(nt.nodes.new("ShaderNodeTexImage"))
        c = img("color.png", "sRGB")
        nt.links.new(c.outputs["Color"], b.inputs["Base Color"])
        if t["spec"].get("alpha"):
            nt.links.new(c.outputs["Alpha"], b.inputs["Alpha"])
        n = img("normal.png", "Non-Color"); nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(n.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
        o = img("orm.png", "Non-Color"); sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(o.outputs["Color"], sep.inputs["Color"]); nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
        if kind == "foliage":
            # a look-alike of the game's foliage material: some light comes through the leaf
            tr = nt.nodes.new("ShaderNodeBsdfTranslucent"); mix = nt.nodes.new("ShaderNodeMixShader"); mix.inputs[0].default_value = 0.35
            clear = nt.nodes.new("ShaderNodeBsdfTransparent"); cut = nt.nodes.new("ShaderNodeMixShader")
            df = nt.nodes.new("ShaderNodeBsdfDiffuse")
            nt.links.new(c.outputs["Color"], tr.inputs["Color"]); nt.links.new(c.outputs["Color"], df.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], df.inputs["Normal"])
            nt.links.new(df.outputs[0], mix.inputs[1]); nt.links.new(tr.outputs[0], mix.inputs[2])
            nt.links.new(c.outputs["Alpha"], cut.inputs[0]); nt.links.new(clear.outputs[0], cut.inputs[1]); nt.links.new(mix.outputs[0], cut.inputs[2])
            nt.links.new(cut.outputs[0], nt.nodes["Material Output"].inputs["Surface"])
            m.use_backface_culling = False
        self._mats[key] = m
        return m

    # ---- meshes -----------------------------------------------------------------------------------------------
    def add(self, name, verts, faces, uvs, kind, texset, normals=None, wind=None, solid=None, part=None,
            pivot=None, smooth=True, collection=None, buried_ends=False):
        """One mesh. verts (N,3), faces lists of vertex indices, uvs (N,2) per vertex (split a vertex at a seam).
        normals (N,3) fixes the shading normals; wind (N,4) is the wind colour (see below)."""
        if len(verts) == 0: return None                          # nothing of it is left at this LOD
        me = bpy.data.meshes.new(name)
        me.from_pydata(np.asarray(verts, float).tolist(), [], [list(map(int, f)) for f in faces])
        me.validate(); me.update()
        uv = me.uv_layers.new(name="UVMap")
        idx = np.zeros(len(me.loops), np.int32); me.loops.foreach_get("vertex_index", idx)
        uvs = np.asarray(uvs, np.float32)
        uv.data.foreach_set("uv", uvs[idx].ravel())
        col = me.color_attributes.new("Color", "BYTE_COLOR", "POINT")
        w = np.asarray(wind, np.float32) if wind is not None else np.tile(np.array([0, 0, 0, 1], np.float32), (len(me.vertices), 1))
        col.data.foreach_set("color", w.ravel())
        me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
        if normals is not None:
            me.normals_split_custom_set_from_vertices(np.asarray(normals, float).tolist())
        me.materials.append(self.material(kind, texset))
        ob = bpy.data.objects.new(name, me)
        (collection or bpy.context.scene.collection).objects.link(ob)
        if pivot is not None:                                   # a moving part turns about its pivot
            p = np.asarray(pivot, float)
            me.transform(__import__("mathutils").Matrix.Translation((-p).tolist())); ob.location = p.tolist()
        info = {"name": name, "kind": kind, "texset": texset, "solid": solid, "part": part, "buried_ends": buried_ends}
        self.objects.append((ob, info))
        if solid: self.solids.append((ob, solid))
        if part: self.parts.append((ob, part))
        return ob

    # wind colour: R sway of the branch (0 at the trunk .. 1 at the tips), G flutter of the leaf (0 at its stalk),
    # B a phase per main branch, A unused (1)

    # ---- shapes -----------------------------------------------------------------------------------------------
    @staticmethod
    def tube(path, radii, segs, tile_m, v0=0.0, shape=None, cap=True, aspect=1.0, cap_start=False):
        """A tube along `path` (K,3) with `radii` (K,). UV: u around (0..repeats), v along in metres / tile_m.
        shape(k, angle) scales the radius (root flare). Returns verts, faces, uvs, and per-ring index k of each vert."""
        path = np.asarray(path, float); K = len(path)
        tang = np.gradient(path, axis=0); tang /= np.linalg.norm(tang, axis=1, keepdims=True)
        ref = np.array([0.0, 0.0, 1.0]) if abs(tang[0][2]) < 0.9 else np.array([1.0, 0.0, 0.0])
        nrm = np.cross(tang[0], ref); nrm /= np.linalg.norm(nrm)
        verts, uvs, ring = [], [], []
        dist = 0.0
        around = max(1, round(2 * math.pi * float(np.mean(radii)) / tile_m * aspect))
        for k in range(K):
            if k:
                dist += np.linalg.norm(path[k] - path[k - 1])
                nrm = nrm - tang[k] * np.dot(nrm, tang[k]); nrm /= np.linalg.norm(nrm)     # carried along, no twist
            bin_ = np.cross(tang[k], nrm)
            for s in range(segs + 1):
                a = 2 * math.pi * s / segs
                r = radii[k] * (shape(k, a) if shape else 1.0)
                verts.append(path[k] + (math.cos(a) * nrm + math.sin(a) * bin_) * r)
                uvs.append((around * s / segs, v0 + dist / tile_m)); ring.append(k)
        faces = []
        for k in range(K - 1):
            for s in range(segs):
                a = k * (segs + 1) + s; b = a + segs + 1
                faces.append((a, a + 1, b + 1, b))
        if cap:                                                  # a small cone closes the end: nothing is open
            tip = len(verts); verts.append(path[-1] + tang[-1] * radii[-1]); uvs.append((0.5, v0 + dist / tile_m)); ring.append(K - 1)
            base = (K - 1) * (segs + 1)
            faces += [(base + s, base + s + 1, tip) for s in range(segs)]
        if cap_start:
            tip = len(verts); verts.append(path[0] - tang[0] * radii[0]); uvs.append((0.5, v0)); ring.append(0)
            faces += [(s + 1, s, tip) for s in range(segs)]
        return np.array(verts), faces, np.array(uvs), np.array(ring)

    def box(self, size, at=(0, 0, 0), rot_z=0.0, tile_m=1.0, grain="x", bevel=0.0, uv_shift=(0.0, 0.0), rot=None, upto=3):
        """A board or beam: a closed box `size` (x, y, z) centred on `at`, turned about Z by rot_z (or by the 3x3
        matrix `rot`). UVs in metres / tile_m with the wood grain along texture U, running along `grain`.
        bevel > 0 chamfers the four long edges (LOD 0 only). upto: the last LOD that still has this piece."""
        if self.lod > upto: return EMPTY
        if self.lod > 0: bevel = 0.0
        g = Geo(self._box(size, at, rot_z, tile_m, grain, bevel, uv_shift, rot))
        if rot is None and rot_z == 0.0:
            g.rec = dict(lo=np.asarray(at, float) - np.asarray(size, float) / 2, hi=np.asarray(at, float) + np.asarray(size, float) / 2,
                         tile_m=tile_m, grain=grain, uv_shift=uv_shift)
        return g

    @staticmethod
    def _box(size, at, rot_z, tile_m, grain, bevel, uv_shift, rot):
        sx, sy, sz = (s / 2 for s in size)
        ax = "xyz".index(grain)
        if bevel > 0:                                            # eight-sided cross-section, grain along the box
            o = [i for i in range(3) if i != ax]; h = [sx, sy, sz]
            a, b = h[o[0]], h[o[1]]; c = min(bevel, a * 0.45, b * 0.45)
            prof = [(a - c, -b), (a, -b + c), (a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c), (-a + c, -b)]
            verts, faces, uvs = [], [], []
            for i in range(8):                                   # each side its own quad: flat shading, own UVs
                p, q = prof[i], prof[(i + 1) % 8]
                wdt = math.hypot(q[0] - p[0], q[1] - p[1]); u0 = sum(math.hypot(prof[(j + 1) % 8][0] - prof[j][0], prof[(j + 1) % 8][1] - prof[j][1]) for j in range(i))
                for end, (pp, uu) in ((-1, (p, u0)), (-1, (q, u0 + wdt)), (1, (q, u0 + wdt)), (1, (p, u0))):
                    v = [0.0, 0.0, 0.0]; v[ax] = end * h[ax]; v[o[0]], v[o[1]] = pp
                    verts.append(v); uvs.append(((end * h[ax]) / tile_m + uv_shift[0], uu / tile_m + uv_shift[1]))
                n = len(verts); faces.append((n - 4, n - 3, n - 2, n - 1))
            for end in (-1, 1):                                  # the two ends
                start = len(verts)
                for pp in prof:
                    v = [0.0, 0.0, 0.0]; v[ax] = end * h[ax]; v[o[0]], v[o[1]] = pp
                    verts.append(v); uvs.append((pp[0] / tile_m + uv_shift[0], pp[1] / tile_m + uv_shift[1]))
                f = tuple(range(start, start + 8)); faces.append(f if end > 0 else f[::-1])
            verts = np.array(verts)
            # winding: make every face look outward
            fixed = []
            for f in faces:
                pts = verts[list(f)]; nrm = np.cross(pts[1] - pts[0], pts[2] - pts[0]); cen = pts.mean(axis=0)
                fixed.append(f if np.dot(nrm, cen) > 0 else f[::-1])
            faces = fixed
        else:
            verts, faces, uvs = [], [], []
            for axis in range(3):
                for sign in (-1, 1):
                    u_ax, v_ax = [i for i in range(3) if i != axis]
                    if v_ax == ax: u_ax, v_ax = v_ax, u_ax       # grain runs along texture U
                    h = [sx, sy, sz]; quad = []
                    for du, dv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                        v = [0.0, 0.0, 0.0]; v[axis] = sign * h[axis]; v[u_ax] = du * h[u_ax]; v[v_ax] = dv * h[v_ax]
                        quad.append(len(verts)); verts.append(v)
                        uvs.append((du * h[u_ax] / tile_m + uv_shift[0], dv * h[v_ax] / tile_m + uv_shift[1]))
                    pts = np.array([verts[i] for i in quad]); nrm = np.cross(pts[1] - pts[0], pts[2] - pts[0])
                    faces.append(tuple(quad) if nrm[axis] * sign > 0 else tuple(quad[::-1]))
            verts = np.array(verts)
        if rot is None:
            c, s = math.cos(rot_z), math.sin(rot_z)
            rot = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
        verts = verts @ np.asarray(rot, float).T + np.asarray(at, float)
        return verts, faces, np.array(uvs)

    def join(self, parts):
        """Several pieces as one. From LOD 1 on, boxes that touch and continue each other (a row of boards) become
        one box: the same outline, far fewer triangles."""
        parts = [p for p in parts if len(p[0])]
        if not parts: return EMPTY
        if self.lod > 0:
            recs = [p.rec for p in parts if getattr(p, "rec", None)]
            rest = [p for p in parts if not getattr(p, "rec", None)]
            parts = rest + [Geo(self._box(tuple(r["hi"] - r["lo"]), tuple((r["hi"] + r["lo"]) / 2), 0.0, r["tile_m"], r["grain"], 0.0, r["uv_shift"], None))
                            for r in _merge(recs)]
        V, F, U, n = [], [], [], 0
        for v, f, u in parts:
            V.append(np.asarray(v, float)); U.append(np.asarray(u, float))
            F += [tuple(i + n for i in face) for face in f]; n += len(v)
        return np.concatenate(V), F, np.concatenate(U)

    # ---- leaf cards -------------------------------------------------------------------------------------------
    def card(self, texset, spray, root, along, up, length, rank, droop=0.35, sway=1.0, phase=0.0, centre=None):
        """One leaf spray: starts at `root`, grows `along`, its face looks `up`. rank 0..1 decides at which LOD the
        card is dropped (high ranks go first). centre: the crown's middle, for soft shading normals."""
        self.cards.append(dict(texset=texset, spray=spray, root=np.asarray(root, float), along=np.asarray(along, float),
                               up=np.asarray(up, float), length=length, rank=rank, droop=droop, sway=sway, phase=phase,
                               centre=None if centre is None else np.asarray(centre, float)))

    def build_cards(self, lod, collection=None):
        """The leaf cards of one LOD as one mesh per texture set."""
        keep, grow = THIN[lod]
        made = []
        for texset in sorted({c["texset"] for c in self.cards}):
            ex = self.tex(texset); cells = ex["cells"]
            V, F, U, N, W = [], [], [], [], []
            for c in self.cards:
                if c["texset"] != texset or c["rank"] >= keep: continue
                sp = ex["sprays"][c["spray"]]
                poly = [(x - sp["root"][0], sp["root"][1] - y) for x, y in sp["outline"]]     # card space: right, forward
                a = c["along"] / np.linalg.norm(c["along"])
                side = np.cross(a, c["up"]); side /= np.linalg.norm(side); up = np.cross(side, a)
                L = c["length"] * grow
                bands = _slice(poly, [1 / 3, 2 / 3])
                for band in bands:
                    start = len(V)
                    for x, y in band:
                        bend = c["droop"] * y * y                                  # the tip hangs
                        arch = -0.18 * abs(x) * abs(x) * 2.0                        # the sides fall off a little
                        p = c["root"] + (side * x + a * (y * math.cos(bend)) + up * (-y * math.sin(bend) * 0.6 + arch)) * L
                        V.append(p)
                        U.append(((sp["cell"][0] + sp["root"][0] + x) / cells, 1 - (sp["cell"][1] + sp["root"][1] - y) / cells))
                        face_n = up * math.cos(bend) + a * math.sin(bend) * 0.6 + side * (0.5 * x)
                        if c["centre"] is not None:
                            out = p - c["centre"]; out /= max(np.linalg.norm(out), 1e-6)
                            face_n = face_n * 0.4 + out * 0.6
                        N.append(face_n / np.linalg.norm(face_n))
                        W.append((c["sway"], min(1.0, y * 1.1 + abs(x) * 0.6), c["phase"], 1.0))
                    F.append(tuple(range(start, start + len(band))))
            if not V: continue
            ob = self.add(f"leaves_{texset}", np.array(V), F, np.array(U), "foliage", texset, normals=np.array(N),
                          wind=np.array(W), collection=collection)
            made.append(ob)
        return made


def _merge(recs, tol=1e-4):
    """Boxes that touch on one axis and are equal on the other two become one, again and again."""
    recs = [dict(r) for r in recs]
    changed = True
    while changed:
        changed = False
        for ax in range(3):
            o = [i for i in range(3) if i != ax]
            groups = {}
            for r in recs:
                key = (r["grain"], round(r["tile_m"], 4)) + tuple(round(float(r[k][i]) / tol) for k in ("lo", "hi") for i in o)
                groups.setdefault(key, []).append(r)
            out = []
            for g in groups.values():
                g.sort(key=lambda r: r["lo"][ax])
                cur = g[0]
                for r in g[1:]:
                    if abs(r["lo"][ax] - cur["hi"][ax]) < tol:
                        cur = dict(cur); hi = cur["hi"].copy(); hi[ax] = r["hi"][ax]; cur["hi"] = hi; changed = True
                    else:
                        out.append(cur); cur = r
                out.append(cur)
            recs = out
    return recs


def _slice(poly, cuts):
    """A convex polygon (x, y) cut into bands at the given y."""
    def clip(pts, y, keep_above):
        out = []
        for i in range(len(pts)):
            p, q = pts[i], pts[(i + 1) % len(pts)]
            ip, iq = (p[1] >= y) == keep_above, (q[1] >= y) == keep_above
            if ip: out.append(p)
            if ip != iq:
                t = (y - p[1]) / (q[1] - p[1]); out.append((p[0] + (q[0] - p[0]) * t, y))
        return out
    bands, rest = [], poly
    for y in cuts:
        low = clip(rest, y, False); rest = clip(rest, y, True)
        if len(low) >= 3: bands.append(low)
    if len(rest) >= 3: bands.append(rest)
    return bands
