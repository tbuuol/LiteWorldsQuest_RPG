"""A small Nordic cabin, 6 m by 4.4 m: a timber frame on sill beams, upright weathered boards with battens outside
and boards inside, a steep thatched roof with crossed barge boards, a board door, three small windows.
Every piece is a closed solid: the house can be entered and looked at from anywhere. The front (door) faces -Y."""
import math, random
import numpy as np

W, D = 6.0, 4.4                     # outside, x and y
Z0, ZT, ZP = 0.22, 2.30, 2.50       # top of the sills, top of the walls, top of the wall plates
T = 0.20                            # wall thickness (the frame's)
PITCH = math.radians(48)
PLANKS, TIMBER, THATCH = "planks_grey", "timber", "thatch"
DOOR = (-0.54, 0.54, 1.96)          # opening x0, x1, height above the sill
WIN_Z = (1.15, 1.85)


def build(kit):
    rng = random.Random(404)
    tp, tt, th = kit.tex(PLANKS)["tile_m"], kit.tex(TIMBER)["tile_m"], kit.tex(THATCH)["tile_m"]
    frame = []
    # upto: the last LOD that still has the piece (0 only close up .. 3 always). Leaving a piece out is the only
    # thing said here about LODs; the kit merges rows of boards and the bake simplifies the rest.
    beam = lambda size, at, grain, bevel=0.014, **k: frame.append(kit.box(size, at, tile_m=tt, grain=grain, bevel=bevel,
                                                                 uv_shift=(rng.random(), rng.random()), **k))
    board = lambda size, at, grain, upto=3: kit.box(size, at, tile_m=tp, grain=grain, uv_shift=(rng.random(), rng.random()), upto=upto)

    # ---- frame ---------------------------------------------------------------------------------------------
    for s in (-1, 1):
        beam((W, T, Z0), (0, s * (D / 2 - T / 2), Z0 / 2), "x")                          # sills
        beam((T, D - 2 * T, Z0), (s * (W / 2 - T / 2), 0, Z0 / 2), "y")
        beam((W + 0.36, T, ZP - ZT), (0, s * (D / 2 - T / 2), (ZT + ZP) / 2), "x")       # wall plates, ends stick out
        beam((T, D - 2 * T, ZP - ZT), (s * (W / 2 - T / 2), 0, (ZT + ZP) / 2), "y")
        beam((0.16, D - 2 * T, 0.18), (s * 1.0, 0, ZT + 0.09), "y", upto=1)              # tie beams
    posts = [(sx * (W / 2 - T / 2), sy * (D / 2 - T / 2), T) for sx in (-1, 1) for sy in (-1, 1)]
    posts += [(DOOR[0] - 0.06, -(D / 2 - T / 2), 0.12), (DOOR[1] + 0.06, -(D / 2 - T / 2), 0.12)]
    for i, (x, y, w) in enumerate(posts):
        v, f, u = kit.box((w, T, ZT - Z0), (x, y, (Z0 + ZT) / 2), tile_m=tt, grain="z", bevel=0.014, uv_shift=(rng.random(), rng.random()))
        kit.add(f"post_{i}", v, f, u, "static", TIMBER, solid="box", smooth=False)
    beam((DOOR[1] - DOOR[0], T, ZT - (Z0 + DOOR[2])), (0, -(D / 2 - T / 2), (Z0 + DOOR[2] + ZT) / 2), "x")   # lintel
    beam((DOOR[1] - DOOR[0], T, 0.04), (0, -(D / 2 - T / 2), Z0 + 0.02), "x", bevel=0.008, upto=1)            # threshold
    beam((1.3, 0.45, 0.2), (0, -(D / 2 + 0.225), 0.1), "x", bevel=0.02)                                       # step

    # ---- walls: upright boards outside and inside, battens over the outside joints --------------------------
    def wall(name, a, b, fixed, axis, sign, window=None):
        """Boards from a to b along `axis` ('x' or 'y') on the wall whose outside is at `fixed`, looking `sign`."""
        edges, u = [a], a
        cuts = sorted(window) if window else []
        while u < b - 1e-6:
            nxt = min(b, u + rng.uniform(0.16, 0.25))
            if b - nxt < 0.09: nxt = b
            for c in cuts:
                if u + 1e-6 < c < nxt + 0.06: nxt = c
            edges.append(nxt); u = nxt
        boards, battens = [], []
        for layer, thick in ((0, 0.03), (1, 0.03)):               # 0 outside, 1 inside
            off = fixed - sign * (thick / 2 if layer == 0 else T - thick / 2)
            for u0, u1 in zip(edges, edges[1:]):
                mid, wdt = (u0 + u1) / 2, u1 - u0
                spans = [(Z0, ZT)]
                if window and window[0] - 1e-6 <= u0 and u1 <= window[1] + 1e-6:
                    spans = [(Z0, WIN_Z[0]), (WIN_Z[1], ZT)]
                for z0, z1 in spans:
                    size, at = ((wdt, thick, z1 - z0), (mid, off, (z0 + z1) / 2)) if axis == "x" else ((thick, wdt, z1 - z0), (off, mid, (z0 + z1) / 2))
                    boards.append(board(size, at, "z", upto=3 if layer == 0 else 1))
                    if layer == 0 and u1 < b - 1e-6:                 # a batten over the joint at u1
                        bo = fixed + sign * 0.009
                        bs, ba = ((0.045, 0.018, z1 - z0), (u1, bo, (z0 + z1) / 2)) if axis == "x" else ((0.018, 0.045, z1 - z0), (bo, u1, (z0 + z1) / 2))
                        battens.append(kit.box(bs, ba, tile_m=tp, grain="z", uv_shift=(rng.random(), rng.random()), upto=0))
        v, f, uv = kit.join(boards); kit.add(name, v, f, uv, "static", PLANKS, solid="box", smooth=False)
        v, f, uv = kit.join(battens); kit.add(name + "_battens", v, f, uv, "static", PLANKS, smooth=False)
        if window:                                                   # the window: a lining through the wall, a cross
            w0, w1 = window; zc, zh = sum(WIN_Z) / 2, WIN_Z[1] - WIN_Z[0]
            lin = 0.04; deep = T + 0.03; c = fixed - sign * T / 2
            def piece(size_u, size_z, du, dz, depth=deep, bevel=0.006, upto=2):
                size, at = ((size_u, depth, size_z), ((w0 + w1) / 2 + du, c, zc + dz)) if axis == "x" else ((depth, size_u, size_z), (c, (w0 + w1) / 2 + du, zc + dz))
                beam(size, at, "z" if size_z > size_u else axis, bevel=bevel, upto=upto)
            piece(lin, zh, -(w1 - w0) / 2 + lin / 2, 0); piece(lin, zh, (w1 - w0) / 2 - lin / 2, 0)
            piece(w1 - w0 - 2 * lin, lin, 0, -zh / 2 + lin / 2); piece(w1 - w0 - 2 * lin, lin, 0, zh / 2 - lin / 2)
            piece(0.03, zh - 2 * lin, 0, 0, depth=0.03, bevel=0.0, upto=1)
            half = (w1 - w0 - 2 * lin - 0.03) / 2
            for s in (-1, 1):
                piece(half, 0.03, s * (0.015 + half / 2), 0, depth=0.03, bevel=0.0, upto=1)

    yf, yb, xs = -D / 2, D / 2, W / 2
    wall("wall_front_l", -W / 2 + T, DOOR[0] - 0.12, yf, "x", -1)
    wall("wall_front_r", DOOR[1] + 0.12, W / 2 - T, yf, "x", -1)
    wall("wall_back", -W / 2 + T, W / 2 - T, yb, "x", 1, window=(-0.45, 0.45))
    wall("wall_left", -D / 2 + T, D / 2 - T, -xs, "y", -1, window=(-0.4, 0.4))
    wall("wall_right", -D / 2 + T, D / 2 - T, xs, "y", 1, window=(-0.4, 0.4))

    # ---- floor ---------------------------------------------------------------------------------------------
    floor, y = [], -D / 2 + T
    while y < D / 2 - T - 1e-6:
        w = min(rng.uniform(0.17, 0.24), D / 2 - T - y)
        if D / 2 - T - (y + w) < 0.08: w = D / 2 - T - y
        floor.append(board((W - 2 * T, w, 0.04), (0, y + w / 2, Z0 + 0.02), "x", upto=2)); y += w
    v, f, uv = kit.join(floor); kit.add("floor", v, f, uv, "static", PLANKS, smooth=False)

    # ---- gables: a board wall up to the roof, both ends --------------------------------------------------------
    rise = (D / 2) * math.tan(PITCH); ridge = ZP + rise
    for s in (-1, 1):
        x0, x1 = s * (W / 2 - T), s * W / 2
        tri = [(-D / 2, ZP), (D / 2, ZP), (0, ridge)]
        V, F, U = [], [], []
        for x in (x0, x1):
            F.append(tuple(range(len(V), len(V) + 3)))
            for y_, z_ in tri: V.append((x, y_, z_)); U.append((z_ / tp, y_ / tp + 0.37 * s))
        for i in range(3):                                           # the three edges, each its own quad
            (ya, za), (yb_, zb) = tri[i], tri[(i + 1) % 3]
            n = len(V); V += [(x0, ya, za), (x0, yb_, zb), (x1, yb_, zb), (x1, ya, za)]
            U += [(0, 0), (math.hypot(yb_ - ya, zb - za) / tp, 0), (math.hypot(yb_ - ya, zb - za) / tp, T / tp), (0, T / tp)]
            F.append((n, n + 1, n + 2, n + 3))
        V = np.array(V); cen = V.mean(axis=0); fixed = []
        for fc in F:
            p = V[list(fc)]; nrm = np.cross(p[1] - p[0], p[2] - p[0])
            fixed.append(fc if np.dot(nrm, p.mean(axis=0) - cen) > 0 else fc[::-1])
        kit.add(f"gable_{'l' if s < 0 else 'r'}", V, fixed, np.array(U), "static", PLANKS, smooth=False)

    # ---- roof: two thatch slabs, a little uneven, a thatch roll on the ridge -------------------------------------
    over_eave, over_gable, thick = 0.55, 0.42, 0.28
    nx, ns = 16, 7
    half = W / 2 + over_gable
    roof = []
    for s in (-1, 1):
        up = np.array([0, -s * math.cos(PITCH), math.sin(PITCH)])            # along the slope, towards the ridge
        out = np.array([0, s * math.sin(PITCH), math.cos(PITCH)])            # away from the roof
        eave = np.array([0, s * D / 2, ZP]) - up * over_eave
        slope_len = over_eave + (D / 2) / math.cos(PITCH)
        V, U, F = [], [], []
        top = {}
        for i in range(nx + 1):
            for j in range(ns + 1):
                x = -half + 2 * half * i / nx; a = slope_len * j / ns
                bump = 0.0 if j == ns else rng.uniform(-0.02, 0.025) + (0.03 if j == 0 else 0)   # the ridge edge stays straight
                lift = thick / math.cos(PITCH) if j == ns else None                                # mitre at the ridge
                p_low = eave + up * a + np.array([x, 0, 0])
                p_top = p_low + (np.array([0, 0, lift]) if lift else out * (thick + bump))
                top[i, j] = len(V); V.append(p_top); U.append((x / th, a / th))
                top[i, j, "low"] = len(V); V.append(p_low); U.append((x / th + 0.5, a / th + 0.5))
        want = []                                                     # per face: the direction it must look
        for i in range(nx):
            for j in range(ns):
                F.append((top[i, j], top[i + 1, j], top[i + 1, j + 1], top[i, j + 1])); want.append(out)
                F.append((top[i, j, "low"], top[i, j + 1, "low"], top[i + 1, j + 1, "low"], top[i + 1, j, "low"])); want.append(-out)
        def rim(cells, look):                                         # the four edges: own vertices, own UVs
            for (a, b) in cells:
                n = len(V)
                pa, pb, pa_l, pb_l = V[top[a]], V[top[b]], V[top[a + ("low",)]], V[top[b + ("low",)]]
                V.extend([pa_l, pb_l, pb, pa])
                d = float(np.linalg.norm(pb - pa))
                U.extend([(0, 0), (d / th, 0), (d / th, thick / th), (0, thick / th)])
                F.append((n, n + 1, n + 2, n + 3)); want.append(look)
        ex = np.array([1.0, 0, 0])
        rim([((i, 0), (i + 1, 0)) for i in range(nx)], -up); rim([((i, ns), (i + 1, ns)) for i in range(nx)], up)
        rim([((0, j), (0, j + 1)) for j in range(ns)], -ex); rim([((nx, j), (nx, j + 1)) for j in range(ns)], ex)
        Va = np.array(V); fixed = []
        for fc, look in zip(F, want):
            p = Va[list(fc)]; nrm = np.cross(p[1] - p[0], p[2] - p[0])
            fixed.append(fc if np.dot(nrm, look) > 0 else fc[::-1])
        roof.append((Va, fixed, np.array(U)))
        # barge boards along the gable edges, crossing above the ridge
        for g in (-1, 1):
            length = slope_len + 0.5
            mid = eave + up * (length / 2 - 0.02) + out * (thick * 0.42) + np.array([g * (half + 0.02 + (0.036 if s > 0 else 0)), 0, 0])
            rot = np.array([[1, 0, 0], [0, up[1], out[1]], [0, up[2], out[2]]])      # box x stays, y -> slope, z -> out
            frame.append(kit.box((0.034, length, 0.24), mid, tile_m=tt, grain="y", rot=rot, uv_shift=(rng.random(), rng.random())))
    v, f, uv = kit.join(roof); kit.add("roof", v, f, uv, "static", THATCH, smooth=True)
    path = np.array([(x, 0.0, ridge + thick / math.cos(PITCH) - 0.06) for x in np.linspace(-half + 0.02, half - 0.02, 13)])
    path[:, 2] += np.array([rng.uniform(-0.012, 0.012) for _ in path])
    v, f, uv, _ = kit.tube(path, np.full(len(path), 0.19), 10, th, aspect=2.0, cap_start=True)
    kit.add("ridge", v, f, uv[:, ::-1], "static", THATCH, smooth=True)

    v, f, uv = kit.join(frame); kit.add("frame", v, f, uv, "static", TIMBER, smooth=False)

    # ---- door: five boards, two ledges, a pull; turns about its hinge side -----------------------------------------
    leaf, gap = [], 0.03
    x0, x1 = DOOR[0] + gap, DOOR[1] - gap
    y_out = -D / 2 + 0.03
    n = 5; bw = (x1 - x0) / n; h = DOOR[2] - 0.04 - 0.03
    zc = Z0 + 0.04 + 0.015 + h / 2
    for i in range(n):
        leaf.append(board((bw, 0.04, h), (x0 + bw * (i + 0.5), y_out + 0.02, zc), "z"))
    hw = []
    for dz in (-h / 2 + 0.3, h / 2 - 0.3):
        hw.append(kit.box((x1 - x0 - 0.06, 0.028, 0.12), ((x0 + x1) / 2, y_out + 0.04 + 0.014, zc + dz), tile_m=tt, grain="x", uv_shift=(rng.random(), rng.random()), upto=1))
    hw.append(kit.box((0.04, 0.05, 0.18), (x1 - 0.12, y_out - 0.025, zc), tile_m=tt, grain="z", bevel=0.008, upto=1))
    pivot = (x0, y_out + 0.02, Z0)
    v, f, uv = kit.join(leaf); kit.add("door", v, f, uv, "static", PLANKS, part="door", solid="box", pivot=pivot, smooth=False)
    v, f, uv = kit.join(hw); kit.add("door_fittings", v, f, uv, "static", TIMBER, part="door", pivot=pivot, smooth=False)
