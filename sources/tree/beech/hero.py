"""A grown European beech, about 17 m with its crown: a straight smooth grey trunk with a root flare, steeply rising main branches,
flatter side branches, and the leaves in near-horizontal sprays, the way a beech layers its crown."""
import math, random
import numpy as np

HEIGHT = 15.0
BARK, TWIG = "bark_beech", "beech_twig"


def unit(v):
    v = np.asarray(v, float); return v / np.linalg.norm(v)


def grow(rng, start, heading, length, steps, lift=0.0, wobble=0.05):
    """A path: wanders a little (wobble), bends up (lift > 0) or sags (lift < 0)."""
    pts, d = [np.asarray(start, float)], unit(heading)
    step = length / steps
    for _ in range(steps):
        d = unit(d + np.array([rng.gauss(0, wobble), rng.gauss(0, wobble), rng.gauss(0, wobble) + lift]))
        pts.append(pts[-1] + d * step)
    return np.array(pts)


def at(path, t):
    """Point and direction at t in 0..1 along a path."""
    f = t * (len(path) - 1); i = min(int(f), len(path) - 2); k = f - i
    return path[i] * (1 - k) + path[i + 1] * k, unit(path[i + 1] - path[i])


def build(kit):
    rng = random.Random(1707)
    tile = kit.tex(BARK)["tile_m"]
    wood, wood_wind = [], []
    crown_centre = np.array([0.0, 0.0, HEIGHT * 0.66])

    def branch(path, r0, r1, segs, sway0, sway1, phase, shape=None):
        radii = r0 + (r1 - r0) * np.linspace(0, 1, len(path)) ** 0.85
        v, f, u, ring = kit.tube(path, radii, segs, tile, v0=rng.random(), shape=shape)
        wood.append((v, f, u))
        s = sway0 + (sway1 - sway0) * ring / (len(path) - 1)
        wood_wind.append(np.stack([s, np.zeros_like(s), np.full_like(s, phase), np.ones_like(s)], axis=1))
        return radii

    def spray(root, along, up, length, sway, phase):
        kit.card(TWIG, rng.randrange(4), root, along, up, length, rank=rng.random(),
                 droop=rng.uniform(0.2, 0.55), sway=sway, phase=phase, centre=crown_centre)

    # ---- trunk: straight, a slight lean, a flare with a few root lobes --------------------------------------
    trunk = grow(rng, (0, 0, -0.25), (0.02, 0.01, 1), HEIGHT + 0.25, 30, lift=0.02, wobble=0.012)
    lobes = [(rng.uniform(0, 6.28), rng.uniform(0.5, 1.0)) for _ in range(5)]
    def flare(k, ang):
        z = max(0.0, trunk[k][2])
        root = sum(w * max(0.0, math.cos(ang - a)) ** 6 for a, w in lobes)
        return 1.0 + math.exp(-z / 0.55) * (0.35 + 0.75 * root)
    trunk_r = branch(trunk, 0.34, 0.035, 18, 0.0, 0.25, 0.0, shape=flare)

    # ---- main branches ---------------------------------------------------------------------------------------
    azimuth = rng.uniform(0, 6.28)
    count = 22
    for i in range(count):
        t = 0.30 + 0.66 * (i + rng.uniform(-0.3, 0.3)) / (count - 1)
        t = min(max(t, 0.28), 0.97)
        p, _ = at(trunk, t)
        azimuth += math.radians(137.5 + rng.uniform(-20, 20))
        k = (t - 0.28) / 0.69                                     # 0 lowest branch .. 1 top
        rise = math.radians(20 + 34 * k + rng.uniform(-6, 6))     # low branches flatter, top ones steep
        length = (4.2 + 2.6 * math.sin(math.pi * min(1.0, 0.1 + 0.75 * k))) * (1 - 0.5 * k ** 2.2) * rng.uniform(0.85, 1.1)   # a broad dome
        heading = (math.cos(azimuth) * math.cos(rise), math.sin(azimuth) * math.cos(rise), math.sin(rise))
        r_here = float(np.interp(t * (len(trunk) - 1), np.arange(len(trunk)), trunk_r))
        r0 = min(r_here * 0.62, 0.035 + 0.021 * length)
        path = grow(rng, p - unit(heading) * 0.0, heading, length, max(7, round(length * 2.2)), lift=0.06 - 0.03 * k, wobble=0.07)
        phase = rng.random()
        branch(path, r0, 0.012, 9, 0.15, 0.75, phase)
        flat_up = unit(np.cross(np.cross(unit(path[-1] - path[0]), (0, 0, 1)), unit(path[-1] - path[0])))   # the branch's own "up"

        # ---- side branches: in the branch's plane, alternating, a beech's flat layers ------------------------
        n2 = max(3, round(length * 1.7))
        side = rng.choice((-1, 1))
        for j in range(n2):
            u = 0.22 + 0.74 * (j + rng.uniform(-0.25, 0.25)) / n2
            q, d = at(path, min(u, 0.98))
            turn = math.radians(rng.uniform(42, 62)) * side; side = -side
            across = unit(np.cross(flat_up, d))
            h2 = unit(d * math.cos(turn) + across * math.sin(turn) + np.array([0, 0, rng.uniform(-0.05, 0.18)]))
            len2 = max(0.6, length * (1 - u) * rng.uniform(0.55, 0.8) + 0.5)
            p2 = grow(rng, q, h2, len2, max(4, round(len2 * 2.5)), lift=-0.01, wobble=0.07)
            r2 = min(0.6 * float(np.interp(u, np.linspace(0, 1, len(path)), r0 + (0.012 - r0) * np.linspace(0, 1, len(path)) ** 0.85)), 0.012 + 0.012 * len2)
            sway2 = 0.15 + 0.6 * u
            branch(p2, r2, 0.006, 6, sway2, 1.0, phase)
            # sprays along the side branch, left and right, and one at its tip
            n3 = max(2, round(len2 / 0.5))
            s3 = rng.choice((-1, 1))
            for m in range(n3):
                w = 0.2 + 0.78 * (m + rng.uniform(-0.2, 0.2)) / n3
                c, dd = at(p2, min(w, 0.99))
                acr = unit(np.cross((0, 0, 1), dd))
                tw = math.radians(rng.uniform(35, 60)) * s3; s3 = -s3
                along = unit(dd * math.cos(tw) + acr * math.sin(tw) + np.array([0, 0, rng.uniform(-0.25, 0.1)]))
                roll = math.radians(max(-80.0, min(80.0, rng.gauss(0, 36))))   # most lie flat, some stand: no thin lines from the side
                up = unit(np.array([0, 0, 1.0]) * math.cos(roll) + unit(np.cross(along, (0, 0, 1))) * math.sin(roll))
                spray(c, along, up, rng.uniform(1.25, 1.8), sway2 + (1 - sway2) * w, phase)
            c, dd = at(p2, 1.0)
            spray(c, unit(dd + np.array([0, 0, rng.uniform(-0.2, 0.1)])), (0, 0, 1), rng.uniform(1.3, 1.8), 1.0, phase)
        # sprays on the outer part of the main branch and at its tip
        for m in range(max(2, round(length * 0.9))):
            w = rng.uniform(0.55, 1.0)
            c, dd = at(path, w)
            acr = unit(np.cross((0, 0, 1), dd)); s = rng.choice((-1, 1))
            along = unit(dd * 0.6 + acr * s * 0.8 + np.array([0, 0, rng.uniform(-0.2, 0.2)]))
            spray(c, along, (0, 0, 1), rng.uniform(1.3, 1.8), 0.75, phase)
        c, dd = at(path, 1.0)
        spray(c, dd, unit(np.cross(np.cross(dd, (0, 0, 1)), dd) + np.array([0, 0, 0.3])), rng.uniform(1.4, 1.9), 0.8, phase)

    # the leader: a few sprays around the top of the trunk
    for m in range(7):
        c, dd = at(trunk, rng.uniform(0.93, 1.0)); a = rng.uniform(0, 6.28)
        spray(c, unit((math.cos(a), math.sin(a), rng.uniform(0.2, 0.9))), (0, 0, 1), rng.uniform(1.3, 1.8), 0.3, 0.0)

    v, f, u = kit.join(wood)
    # every branch starts inside its parent and the trunk starts under the ground: those ends stay open
    kit.add("wood", v, f, u, "static", BARK, wind=np.concatenate(wood_wind), solid="trunk", buried_ends=True)
