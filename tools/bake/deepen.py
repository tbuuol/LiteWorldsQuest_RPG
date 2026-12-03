#!/usr/bin/env python3
"""Deepens a stretch of sea in the baked ground (tbuuol 2026-12-03: Mermaid Cove, the bay north-west of Blockshire
where the pirate ship lies, "eher wie eine riesige Sandbank"): inside each box below, the sea bed falls from the
shore as it does along the open coast or a little steeper (here 9 m after 70 m). The shore line stays where it is, land
is not touched. Run after relief.py (which bakes the ground anew); running it twice changes nothing.

    python3 tools/bake/deepen.py        rewrites content/core/world/ground.bin and notes it in ground.json"""
import json, os
import numpy as np
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
WORLD = os.path.join(ROOT, 'content', 'core', 'world')
# x0, z0, x1, z1 (metres), the deepest it gets (m), over how many metres from the shore, the box's soft rim (m)
BOXES = [{'name': 'Mermaid Cove', 'box': [-340, -700, 210, -540], 'deep': 9.15, 'run': 70, 'rim': 40}]

meta = json.load(open(os.path.join(WORLD, 'ground.json')))
nx, nz, step, base, sea = meta['nx'], meta['nz'], meta['step'], meta['base'], meta['sea']
x0, z0 = meta['extent'][0], meta['extent'][1]
H = base + np.fromfile(os.path.join(WORLD, 'ground.bin'), dtype='<u2').astype(np.float64).reshape(nz, nx) / 100.0
X, Z = np.meshgrid(x0 + np.arange(nx) * step, z0 + np.arange(nz) * step)
water = H < sea
shore = ndimage.distance_transform_edt(water) * step          # metres to the nearest land
for b in BOXES:
    bx0, bz0, bx1, bz1 = b['box']
    inside = np.minimum(np.minimum(X - bx0, bx1 - X), np.minimum(Z - bz0, bz1 - Z))
    k = np.clip(inside / b['rim'], 0.0, 1.0); k = k * k * (3 - 2 * k)
    bed = sea - k * b['deep'] * (1 - (1 - np.clip(shore / b['run'], 0.0, 1.0)) ** 1.5)
    new = np.where(water, np.minimum(H, bed), H)
    print(b['name'], 'cells deepened:', int((new < H - 0.05).sum()), 'by up to %.2f m' % float((H - new).max()))
    H = new
np.clip(np.round((H - base) * 100), 0, 65535).astype('<u2').tofile(os.path.join(WORLD, 'ground.bin'))
meta['deepened'] = {'tool': 'tools/bake/deepen.py', 'boxes': BOXES}
json.dump(meta, open(os.path.join(WORLD, 'ground.json'), 'w'), indent=1)
