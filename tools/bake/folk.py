#!/usr/bin/env python3
"""Bakes the folk kit (content/core/people/folk/) — the people the game ships — from the core (the standard people of
tools/bake/standard.py: Quaternius' base characters and fantasy outfits on the Universal Animation Library's skeleton).
The core never ships and is never changed: the kit is cut from it, piece by piece, small.

    python3 tools/bake/folk.py            (needs numpy and Pillow with WebP; no Blender)

Out (content/core/people/folk/):
  parts/<base>_<set>_<slot>.glb   one piece of an outfit: torso, arms, legs, feet, hood, pauldrons, bracers, belt
  parts/<base>_head.glb           the head with its eyes;  parts/hair_<style>.glb, beard.glb, brows_<kind>.glb
  anim.glb, strafe.glb            the clips (as the core has them)
  tex/<name>.webp                 every texture once, shared by every piece and every person that uses it
  folk.json                       the catalogue: sets and their colours, slots, which piece fits with which, the
                                  materials (which textures), hair; the client builds people from it, the house checks
                                  players' looks against it
A piece holds only its geometry on the shared skeleton and its material's name and factors: the textures come from the
catalogue, so in the game every person who wears the ranger's coat shares one material and one set of textures.
Geometry is quantized (KHR_mesh_quantization: positions 16 bit, normals 8 bit, uv 16 bit, joints and weights 8 bit);
three.js reads it as it is. Vertex colours the outfits carry stay (three multiplies them in), unless they are all white."""
import json, struct, os, glob, io, math, shutil
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CORE = os.environ.get('FOLK_CORE', os.path.join(ROOT, 'tools', 'core', 'people', 'std'))
CORE_CAT = os.environ.get('FOLK_CORE_CAT', os.path.join(ROOT, 'tools', 'core', 'people', 'standard.json'))
OUT = os.path.join(ROOT, 'content', 'core', 'people', 'folk')

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def read_glb(path):
    d = open(path, 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', d[o:o + 4])[0]
    return j, d[o + 8:o + 8 + bl]

def accessor(j, b, i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); n = NC[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', 0)
    if stride and stride != dt.itemsize * n:
        raw = np.frombuffer(b, np.uint8, count=stride * (a['count'] - 1) + dt.itemsize * n, offset=off)
        arr = np.stack([np.frombuffer(raw[k * stride:k * stride + dt.itemsize * n].tobytes(), dt) for k in range(a['count'])])
    else:
        arr = np.frombuffer(b, dt, count=a['count'] * n, offset=off).reshape(a['count'], n) if n > 1 else np.frombuffer(b, dt, count=a['count'], offset=off)
    if a.get('normalized'):
        mx = {np.int8: 127, np.uint8: 255, np.int16: 32767, np.uint16: 65535}[CT[a['componentType']]]
        arr = np.maximum(arr.astype(np.float32) / mx, -1)
    return arr.astype(np.float32) if dt != np.float32 and not a.get('normalized') and a['componentType'] != 5126 and n != 1 else arr

class Writer:
    """a new glTF: json + one binary buffer"""
    def __init__(self):
        self.bin = bytearray(); self.views = []; self.accs = []
    def add(self, arr, ctype, typ, normalized=False, target=None, minmax=False):
        arr = np.ascontiguousarray(arr)
        while len(self.bin) % 4: self.bin.append(0)
        off = len(self.bin); self.bin += arr.tobytes()
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': arr.nbytes}
        if target: v['target'] = target
        self.views.append(v)
        a = {'bufferView': len(self.views) - 1, 'componentType': ctype, 'count': int(arr.shape[0]), 'type': typ}
        if normalized: a['normalized'] = True
        if minmax:
            a['min'] = [int(x) if ctype != 5126 else float(x) for x in np.atleast_1d(arr.min(axis=0))]
            a['max'] = [int(x) if ctype != 5126 else float(x) for x in np.atleast_1d(arr.max(axis=0))]
        self.accs.append(a)
        return len(self.accs) - 1

def bake_part(src, mesh_nodes, out_path):
    """write the meshes of these nodes of a core file as one piece; returns its materials' names"""
    j, b = read_glb(src)
    keep = set(mesh_nodes)
    # the quantization frame: the box round every kept position (in the meshes' bind space), one uniform scale
    allp = []
    for ni in keep:
        for pr in j['meshes'][j['nodes'][ni]['mesh']]['primitives']:
            allp.append(accessor(j, b, pr['attributes']['POSITION']))
    allp = np.concatenate(allp)
    lo, hi = allp.min(0), allp.max(0)
    o = (lo + hi) / 2; s = float((hi - lo).max() / 2) * 1.0005 or 1.0
    W = Writer(); meshes = []; mats = []; matmap = {}
    for ni in sorted(keep):
        m = j['meshes'][j['nodes'][ni]['mesh']]; prims = []
        for pr in m['primitives']:
            A = pr['attributes']; na = {}
            p = accessor(j, b, A['POSITION'])
            q = np.clip(np.round((p - o) / s * 32767), -32767, 32767).astype(np.int16)
            na['POSITION'] = W.add(q, 5122, 'VEC3', True, 34962, minmax=True)
            if 'NORMAL' in A:
                n = accessor(j, b, A['NORMAL']); n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-8)
                na['NORMAL'] = W.add(np.round(n * 127).astype(np.int8), 5120, 'VEC3', True, 34962)
            if 'TEXCOORD_0' in A:
                uv = accessor(j, b, A['TEXCOORD_0'])
                if uv.min() >= 0 and uv.max() <= 1: na['TEXCOORD_0'] = W.add(np.round(uv * 65535).astype(np.uint16), 5123, 'VEC2', True, 34962)
                else: na['TEXCOORD_0'] = W.add(uv.astype(np.float32), 5126, 'VEC2', False, 34962)
            if 'COLOR_0' in A:
                c = accessor(j, b, A['COLOR_0'])
                if c.min() < 0.995:   # not all white: three multiplies it into the colour, so it stays
                    na['COLOR_0'] = W.add(np.round(np.clip(c, 0, 1) * 255).astype(np.uint8), 5121, 'VEC4' if c.shape[1] == 4 else 'VEC3', True, 34962)
            if 'JOINTS_0' in A:
                jt = accessor(j, b, A['JOINTS_0']).astype(np.uint32)
                na['JOINTS_0'] = W.add(jt.astype(np.uint8 if jt.max() < 256 else np.uint16), 5121 if jt.max() < 256 else 5123, 'VEC4', False, 34962)
                wt = accessor(j, b, A['WEIGHTS_0']).astype(np.float64)
                wt = wt / np.maximum(wt.sum(1, keepdims=True), 1e-8)
                wq = np.round(wt * 255).astype(np.int32)
                fix = 255 - wq.sum(1); wq[np.arange(len(wq)), wq.argmax(1)] += fix
                na['WEIGHTS_0'] = W.add(wq.astype(np.uint8), 5121, 'VEC4', True, 34962)
            np_ = {'attributes': na}
            if 'indices' in pr:
                ix = accessor(j, b, pr['indices']).astype(np.uint32).ravel()
                np_['indices'] = W.add(ix.astype(np.uint16) if p.shape[0] < 65536 else ix, 5123 if p.shape[0] < 65536 else 5125, 'SCALAR', target=34963)
            if 'material' in pr:
                mi = pr['material']
                if mi not in matmap:
                    mat = json.loads(json.dumps(j['materials'][mi]))
                    pb = mat.setdefault('pbrMetallicRoughness', {})
                    for k in ('baseColorTexture', 'metallicRoughnessTexture'): pb.pop(k, None)
                    for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture'): mat.pop(k, None)
                    matmap[mi] = len(mats); mats.append(mat)
                np_['material'] = matmap[mi]
            prims.append(np_)
        meshes.append({'name': m.get('name', ''), 'primitives': prims})
    # nodes: all of them (the skeleton and its parents), the meshes not kept become empty
    nodes = json.loads(json.dumps(j['nodes'])); mi = 0
    for i, n in enumerate(nodes):
        if 'mesh' in n:
            if i in keep: n['mesh'] = sorted(keep).index(i)
            else: n.pop('mesh'); n.pop('skin', None)
    # the skins: their inverse binds take the quantization back out (IBM' = IBM . T(o) . S(s))
    M = np.array([[s, 0, 0, o[0]], [0, s, 0, o[1]], [0, 0, s, o[2]], [0, 0, 0, 1]], np.float64)
    skins = []
    for sk in j.get('skins', []):
        ibm = accessor(j, b, sk['inverseBindMatrices']).reshape(-1, 4, 4)   # column-major blocks
        new = np.stack([(m4.T.astype(np.float64) @ M).T for m4 in ibm]).astype(np.float32).reshape(-1, 16)
        sk2 = dict(sk); sk2['inverseBindMatrices'] = W.add(new, 5126, 'MAT4'); skins.append(sk2)
    g = {'asset': {'version': '2.0', 'generator': 'LWQ tools/bake/folk.py'}, 'scene': 0, 'scenes': j['scenes'], 'nodes': nodes,
         'meshes': meshes, 'materials': mats, 'skins': skins, 'accessors': W.accs, 'bufferViews': W.views,
         'buffers': [{'byteLength': len(W.bin)}], 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization']}
    js = json.dumps(g, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    while len(W.bin) % 4: W.bin.append(0)
    with open(out_path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(W.bin)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(W.bin), 0x004E4942)); f.write(bytes(W.bin))
    return [m['name'] for m in mats]

def texture_rules(name):
    """how big a texture goes out, how well: colour 1024, the face's normal 1024, other normals and roughness 512"""
    n = name.lower()
    if 'eye' in n: return 256, 88
    if 'hair' in n: return 512, 90
    if 'normal' in n: return (1024 if 'superhero' in n else 512), 88
    if 'rough' in n or 'orm' in n: return 512, 85
    return 1024, 88

def save_texture(img, name, texdir):
    big, q = texture_rules(name)
    if max(img.size) > big:
        k = big / max(img.size); img = img.resize((max(1, round(img.size[0] * k)), max(1, round(img.size[1] * k))), Image.LANCZOS)
    alpha = img.mode in ('RGBA', 'LA') and img.getchannel('A').getextrema()[0] < 250
    img = img.convert('RGBA' if alpha else 'RGB')
    path = os.path.join(texdir, name + '.webp')
    img.save(path, 'WEBP', quality=q, method=6)
    return 'tex/' + name + '.webp', alpha

def main():
    if os.path.isdir(OUT): shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, 'parts')); os.makedirs(os.path.join(OUT, 'tex'))
    std = json.load(open(CORE_CAT))
    # every texture of the core, once (by name), and every material's textures
    textures, materials = {}, {}
    for path in sorted(glob.glob(os.path.join(CORE, '*.glb'))):
        j, b = read_glb(path)
        for im in j.get('images', []):
            if im['name'] in textures: continue
            bv = j['bufferViews'][im['bufferView']]
            raw = b[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
            textures[im['name']] = save_texture(Image.open(io.BytesIO(raw)), im['name'], os.path.join(OUT, 'tex'))
        tn = lambda t: j['images'][j['textures'][t['index']]['source']]['name']
        for m in j.get('materials', []):
            if m['name'] in materials: continue
            pb = m.get('pbrMetallicRoughness', {}); e = {}
            if 'baseColorTexture' in pb: e['map'] = textures[tn(pb['baseColorTexture'])][0]
            if 'metallicRoughnessTexture' in pb: e['mr'] = textures[tn(pb['metallicRoughnessTexture'])][0]
            if 'normalTexture' in m: e['normal'] = textures[tn(m['normalTexture'])][0]
            if re.search(r'hair', m['name'], re.I): e['hair'] = True
            for s in ('peasant', 'ranger'):
                if s in m['name'].lower(): e['set'] = s
            materials[m['name']] = e
    # the sets' other colours (colour maps that replace the set's own)
    sets = {}
    for s, o in std['outfits'].items():
        sets[s] = {'colours': o['colours'], 'maps': {}}
        for c in o['colours']:
            f = os.path.join(CORE, 'tex', f'{s}_{c}.jpg')
            if c > 1 and os.path.exists(f): sets[s]['maps'][str(c)] = save_texture(Image.open(f), f'{s}_{c}', os.path.join(OUT, 'tex'))[0]
    # the pieces
    SLOT = [('Head_Hood', 'hood'), ('Acc_Pauldron', 'pauldrons'), ('Arms_Bracer', 'bracers'), ('Body_Belt', 'belt'),
            ('Arms', 'arms'), ('Body', 'torso'), ('Legs', 'legs'), ('Feet', 'feet')]
    parts, sizes = {}, {}
    for base in std['bases']:
        for s in std['outfits']:
            j, _ = read_glb(os.path.join(CORE, f'{base}_{s}.glb'))
            groups = {}
            for i, n in enumerate(j['nodes']):
                if 'mesh' not in n: continue
                slot = next((sl for key, sl in SLOT if key in n['name']), None)
                if slot: groups.setdefault(slot, []).append(i)
            for slot, nodes in groups.items():
                name = f'{base}_{s}_{slot}'
                parts[name] = bake_part(os.path.join(CORE, f'{base}_{s}.glb'), nodes, os.path.join(OUT, 'parts', name + '.glb'))
        j, _ = read_glb(os.path.join(CORE, f'{base}_head.glb'))
        parts[f'{base}_head'] = bake_part(os.path.join(CORE, f'{base}_head.glb'), [i for i, n in enumerate(j['nodes']) if 'mesh' in n],
                                          os.path.join(OUT, 'parts', f'{base}_head.glb'))
    for path in sorted(glob.glob(os.path.join(CORE, 'hair_*.glb'))):
        stem = os.path.basename(path)[:-4]
        name = 'beard' if stem == 'hair_hair_beard' else stem.replace('hair_hair_', 'hair_').replace('hair_eyebrows_', 'brows_')
        j, _ = read_glb(path)
        parts[name] = bake_part(path, [i for i, n in enumerate(j['nodes']) if 'mesh' in n], os.path.join(OUT, 'parts', name + '.glb'))
    for f in ('anim.glb', 'strafe.glb'): shutil.copy(os.path.join(CORE, f), os.path.join(OUT, f))
    # our own garments (tools/bake/garments.py): a set each, in the slot it fills, its fabric tinted from a palette
    own = json.load(open(os.path.join(OWN, 'own.json'))) if os.path.exists(os.path.join(OWN, 'own.json')) else {}
    for f in fabrics(os.path.join(OUT, 'tex')):
        materials['LWQ_' + f] = {'map': f'tex/{f}.webp', 'normal': f'tex/{f}_n.webp', 'tint': True, 'rough': 0.72 if f == 'leather' else 0.95}
    for key, g in own.items():
        for base in std['bases']:
            src = os.path.join(OWN, f'{base}_{key}.glb')
            j, _ = read_glb(src)
            parts[f'{base}_{key}_{g["slot"]}'] = bake_part(src, [i for i, n in enumerate(j['nodes']) if 'mesh' in n],
                                                           os.path.join(OUT, 'parts', f'{base}_{key}_{g["slot"]}.glb'))
        pal = 'leather' if g['fabric'] == 'leather' else 'cloth'
        sets[key] = {'colours': list(range(1, len(PALETTES[pal]) + 1)), 'palette': pal, 'own': True, **({'hides': g['hides']} if g.get('hides') and g['slot'] != 'hat' else {})}
    slots = {
        'torso': {'need': True, 'sets': list(std['outfits'])}, 'arms': {'need': True, 'sets': list(std['outfits'])},
        'legs': {'need': True, 'sets': list(std['outfits'])}, 'feet': {'need': True, 'sets': list(std['outfits'])},
        'hood': {'sets': ['ranger'], 'hides': ['hair']}, 'pauldrons': {'sets': ['ranger']},
        'bracers': {'sets': ['ranger'], 'with': {'arms': 'ranger'}}, 'belt': {'sets': ['ranger'], 'with': {'torso': 'ranger'}},
        'apron': {'sets': []}, 'cloak': {'sets': []}, 'hat': {'sets': [], 'hides': ['hair'], 'excludes': ['hood']},
    }
    for key, g in own.items(): slots[g['slot']]['sets'].append(key)
    cat = {
        'about': 'The folk kit (tools/bake/folk.py, client/src/standard.js, server/src/look.rs): the people the game ships, '
                 'cut piece by piece from the core (Quaternius base characters and fantasy outfits, CC0). A look names a set '
                 'and a colour for every slot; extras are worn where they fit.',
        'bases': std['bases'],
        'sets': sets,
        'slots': slots,
        'palettes': PALETTES,
        'parts': {k: f'parts/{k}.glb' for k in sorted(parts)},
        'materials': materials,
        'hair': {b: std['hair'][b] for b in std['bases']},
        'beard': std['beard'],
        'brows': {'m': 'regular', 'f': 'female'},
        'hairColors': std['hairColors'],
    }
    json.dump(cat, open(os.path.join(OUT, 'folk.json'), 'w'), indent=1)
    tot = 0
    for dp, _, fs in os.walk(OUT):
        for f in fs: tot += os.path.getsize(os.path.join(dp, f))
    print('folk:', len(parts), 'pieces,', len(textures), 'textures, %.2f MB in all' % (tot / 1e6))
    for d in ('parts', 'tex'):
        print('  %s %.2f MB' % (d, sum(os.path.getsize(p) for p in glob.glob(os.path.join(OUT, d, '*'))) / 1e6))

import re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fabrics import fabrics
OWN = os.path.join(ROOT, 'tools', 'core', 'people', 'own')
# the dyes of a northern village: undyed, the browns, madder red, woad blue, weld green, ochre, grey, black, a costly
# purple; leather tanned light to dark
PALETTES = {
    'cloth': ['#d9cfb6', '#9a8463', '#5e4430', '#7a3226', '#33506e', '#4a6238', '#8c7432', '#5d5c5e', '#2b2a2b', '#6a3f66'],
    'leather': ['#7a5536', '#563a26', '#9a744c', '#352820', '#6e4a30'],
}
main()
