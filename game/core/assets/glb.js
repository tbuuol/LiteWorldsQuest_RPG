// Reads a baked model file (glTF binary, meshopt compressed, no textures inside): one piece per material, with
// positions in metres (the node's scale and offset applied), normals, texture coordinates and the wind colours.
import { MeshoptDecoder } from 'meshoptimizer/decoder';

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

export async function readGlb(buffer) {
  await MeshoptDecoder.ready;
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb file');
  const jsonLen = dv.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLen)));
  const bin = new Uint8Array(buffer, 20 + jsonLen + 8, dv.getUint32(20 + jsonLen, true));

  const views = doc.bufferViews.map((v) => {
    const m = v.extensions && v.extensions.EXT_meshopt_compression;
    if (!m) return { data: bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), stride: v.byteStride || 0 };
    const out = new Uint8Array(m.count * m.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, m.count, m.byteStride, bin.subarray(m.byteOffset || 0, (m.byteOffset || 0) + m.byteLength), m.mode, m.filter);
    return { data: out, stride: m.byteStride };
  });

  /** An accessor as Float32Array (normalised types become 0..1 or -1..1), or as it is with raw = true. */
  function accessor(i, raw) {
    const a = doc.accessors[i], v = views[a.bufferView], T = TYPES[a.componentType], w = WIDTH[a.type];
    const stride = v.stride || T.BYTES_PER_ELEMENT * w, off = a.byteOffset || 0;
    const src = new DataView(v.data.buffer, v.data.byteOffset, v.data.byteLength);
    const out = raw ? new T(a.count * w) : new Float32Array(a.count * w);
    const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    const div = !raw && a.normalized ? NORM[a.componentType] : 1;
    for (let n = 0; n < a.count; n++)
      for (let c = 0; c < w; c++) {
        const x = src[get](off + n * stride + c * T.BYTES_PER_ELEMENT, true);
        out[n * w + c] = div === 1 ? x : Math.max(x / div, -1);
      }
    return out;
  }

  const pieces = [];
  (function walk(ids, parentScale, parentOff, name) {
    for (const id of ids) {
      const node = doc.nodes[id];
      if (node.rotation || node.matrix) throw new Error('glb: a turned node is not expected in a baked model');
      const s = node.scale ? node.scale[0] * parentScale : parentScale;
      const t = node.translation || [0, 0, 0];
      const off = [parentOff[0] + t[0] * parentScale, parentOff[1] + t[1] * parentScale, parentOff[2] + t[2] * parentScale];
      const nm = node.name || name;
      if (node.mesh !== undefined)
        for (const prim of doc.meshes[node.mesh].primitives) {
          const pos = accessor(prim.attributes.POSITION);
          for (let k = 0; k < pos.length; k += 3) { pos[k] = pos[k] * s + off[0]; pos[k + 1] = pos[k + 1] * s + off[1]; pos[k + 2] = pos[k + 2] * s + off[2]; }
          const index = accessor(prim.indices, true);
          pieces.push({
            material: doc.materials[prim.material].name, node: nm,
            positions: pos,
            normals: accessor(prim.attributes.NORMAL),
            uvs: accessor(prim.attributes.TEXCOORD_0),
            wind: prim.attributes.COLOR_0 !== undefined ? accessor(prim.attributes.COLOR_0, true) : null,
            indices: index instanceof Uint32Array || pos.length / 3 > 65535 ? new Uint32Array(index) : new Uint16Array(index),
          });
        }
      if (node.children) walk(node.children, s, off, nm);
    }
  })(doc.scenes[doc.scene || 0].nodes, 1, [0, 0, 0], '');
  return pieces;
}
