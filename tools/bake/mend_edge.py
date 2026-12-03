#!/usr/bin/env python3
"""Mends the baked ground's outermost strip. In the bake of 2026-11-14 the heights collapse in the last 8 to 10 cells
before the map's border (north: from 250 m on average to 117 m in the border row, east: 171 m to 69 m), a trench
along the border range; the far land beyond the border (client/src/far.js) starts from those heights, so the
mountains there showed slits against the sky (tbuuol 2026-12-03). The outer N cells take the height of the cell N
inside: the border range runs on to the border. Run after relief.py; running it twice changes nothing.

    python3 tools/bake/mend_edge.py     rewrites content/core/world/ground.bin and notes it in ground.json"""
import json, os
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
WORLD = os.path.join(ROOT, 'content', 'core', 'world')
N = 10
meta = json.load(open(os.path.join(WORLD, 'ground.json')))
nx, nz = meta['nx'], meta['nz']
H = np.fromfile(os.path.join(WORLD, 'ground.bin'), dtype='<u2').reshape(nz, nx).copy()
before = H.copy()
H[:N, :] = H[N, :]; H[-N:, :] = H[-N - 1, :]
H[:, :N] = H[:, N:N + 1]; H[:, -N:] = H[:, -N - 1:-N]
print('cells changed:', int((H != before).sum()), 'by up to %.1f m' % (np.abs(H.astype(np.int64) - before).max() / 100))
H.astype('<u2').tofile(os.path.join(WORLD, 'ground.bin'))
meta['mended_edge'] = {'tool': 'tools/bake/mend_edge.py', 'cells': N}
json.dump(meta, open(os.path.join(WORLD, 'ground.json'), 'w'), indent=1)
