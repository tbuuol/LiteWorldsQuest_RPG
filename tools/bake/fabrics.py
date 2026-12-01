"""The fabrics of our own garments (tools/bake/garments.py): small tileable textures, grey (the colour comes from the
look, tinted in play), with a normal map for the weave or the grain. Made from noise and the way cloth is woven:
  linen    plain weave, fine threads with slubs (thicker places), a little uneven
  wool     2/2 twill (the diagonal of a coat's cloth), soft fuzz over it
  leather  a pebbled grain, creases, darker worn patches
Every pattern repeats exactly at the edges (built on a periodic grid and periodic noise).

    fabrics(dir)  -> writes <dir>/<fabric>.webp and <fabric>_n.webp (512 px)"""
import numpy as np
from PIL import Image
import os

N = 512

def noise(scale, seed, n=N):
    """periodic smooth noise: random spectrum, low frequencies only"""
    r = np.random.default_rng(seed)
    f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.fftfreq(n)[None, :] ** 2
    spec = (r.normal(size=(n, n)) + 1j * r.normal(size=(n, n))) * np.exp(-f * (n / scale) ** 2)
    a = np.real(np.fft.ifft2(spec)); a -= a.min(); return a / max(a.max(), 1e-9)

def weave(threads, twill=False, seed=1):
    """height of woven threads: warp and weft crossing over and under"""
    y, x = np.mgrid[0:N, 0:N] / N * threads
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - ix, y - iy
    over = ((ix + iy) % 2 == 0) if not twill else (((ix + iy) // 2) % 2 == 0)
    warp = np.sin(np.pi * fx) ** 0.6 * (0.75 + 0.25 * np.sin(np.pi * fy))   # a thread running along y, rounded across
    weft = np.sin(np.pi * fy) ** 0.6 * (0.75 + 0.25 * np.sin(np.pi * fx))
    h = np.where(over, warp, weft)
    slub = noise(threads * 0.6, seed)   # threads thicker and thinner along their length
    return h * (0.8 + 0.4 * slub)

def leather():
    cells = noise(90, 7) * 0.55 + noise(30, 8) * 0.25 + noise(8, 9) * 0.2
    pebble = 1 - np.abs(np.sin(cells * 40))   # the grain: little raised islands between fine valleys
    crease = np.abs(np.sin(noise(6, 11) * 9))
    return pebble * 0.6 + crease * 0.25 + noise(150, 12) * 0.15

def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8), 'RGB')

def albedo(h, base, spread, wear=None):
    a = base * (1 - spread + spread * h)
    if wear is not None: a *= 1 - 0.18 * wear
    a = np.clip(a, 0, 1)
    return Image.fromarray((np.dstack([a, a, a]) * 255).astype(np.uint8), 'RGB')

def fabrics(out):
    os.makedirs(out, exist_ok=True)
    made = {}
    h = weave(96, seed=1); fuzz = noise(200, 2)
    made['linen'] = (albedo(h * 0.85 + fuzz * 0.15, 0.86, 0.22, noise(4, 3)), normal_map(h, 3.0))
    h = weave(64, twill=True, seed=4); fuzz = noise(220, 5)
    made['wool'] = (albedo(h * 0.7 + fuzz * 0.3, 0.80, 0.3, noise(5, 6)), normal_map(h * 0.8 + fuzz * 0.2, 2.5))
    h = leather()
    made['leather'] = (albedo(h, 0.78, 0.25, noise(3, 13)), normal_map(h, 4.0))
    for k, (a, n) in made.items():
        a.save(os.path.join(out, k + '.webp'), 'WEBP', quality=86, method=6)
        n.save(os.path.join(out, k + '_n.webp'), 'WEBP', quality=88, method=6)
    return list(made)

if __name__ == '__main__':
    import sys
    print(fabrics(sys.argv[1] if len(sys.argv) > 1 else 'fabrics'))
