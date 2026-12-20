// cache.js — keeps what build() worked out (meshes, slider deltas, the two painted textures) in the browser, so that
// only the first visit pays the seconds of building. Stored gzip-compressed in IndexedDB.
//
// Which build a stored copy belongs to: the deploy writes manifest.json beside client/ with a hash of every file.
// The key here is a hash over the hashes of this folder's files (and FORMAT): change any file of the woman and the
// key changes, so the stored copy is not taken and is replaced by the new build. Without a manifest (a local copy
// that was not deployed) nothing is stored or taken: she is simply built.
//
// Anything going wrong (no IndexedDB, no CompressionStream, a private window, a full disk, a broken copy) only
// means: build as before.

const FORMAT = 1, DB = 'lwq-cache', STORE = 'models';
const DIR = 'client/src/bench/woman/';

/** the key of this build of the woman, or null when there is no manifest to go by */
export async function buildKey() {
  try {
    const r = await fetch(new URL('../../../../manifest.json', import.meta.url), { cache: 'no-store' });
    if (!r.ok) return null;
    const files = (await r.json()).files || {};
    const mine = Object.keys(files).filter(f => f.startsWith(DIR)).sort();
    if (!mine.length) return null;
    const text = FORMAT + '\n' + mine.map(f => f + ' ' + files[f][0]).join('\n');
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

function db() {
  return new Promise((ok, no) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(STORE);
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  });
}
async function idb(mode, f) {
  const d = await db();
  try {
    return await new Promise((ok, no) => {
      const tx = d.transaction(STORE, mode), q = f(tx.objectStore(STORE));
      tx.oncomplete = () => ok(q && q.result); tx.onerror = tx.onabort = () => no(tx.error);
    });
  } finally { d.close(); }
}

// ---- packing: any tree of plain values and typed arrays -> one buffer (JSON head + the arrays' bytes)
const TYPES = { Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int16Array, Int8Array };
function pack(obj) {
  const parts = []; let off = 0;
  const head = JSON.stringify(obj, (k, v) => {
    if (ArrayBuffer.isView(v)) {
      off = (off + 7) & ~7;   // every array starts on 8 bytes, so it can be read in place
      const e = { $t: v.constructor.name, o: off, n: v.length };
      parts.push([off, new Uint8Array(v.buffer, v.byteOffset, v.byteLength)]); off += v.byteLength;
      return e;
    }
    return v;
  });
  const h = new TextEncoder().encode(head), start = (8 + h.length + 7) & ~7;
  const out = new Uint8Array(start + off), dv = new DataView(out.buffer);
  dv.setUint32(0, FORMAT, true); dv.setUint32(4, h.length, true); out.set(h, 8);
  for (const [o, b] of parts) out.set(b, start + o);
  return out;
}
function unpack(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== FORMAT) throw new Error('cache: other format');
  const hl = dv.getUint32(4, true), start = (8 + hl + 7) & ~7;
  const head = new TextDecoder().decode(new Uint8Array(buf, 8, hl));
  return JSON.parse(head, (k, v) => (v && typeof v === 'object' && v.$t && TYPES[v.$t]) ? new TYPES[v.$t](buf, start + v.o, v.n) : v);
}

async function gzip(bytes) {
  return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
async function gunzip(blob) {
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** the stored build for this key, or null */
export async function load(key, name) {
  if (!key || typeof indexedDB === 'undefined' || typeof DecompressionStream === 'undefined') return null;
  try {
    const rec = await idb('readonly', s => s.get(name));
    if (!rec || rec.key !== key || !(rec.blob instanceof Blob)) return null;
    return unpack(await gunzip(rec.blob));
  } catch (e) { console.warn('model cache: not taken', e); return null; }
}

/** store a build under this key (replacing whatever was stored for this name before); never throws */
export async function save(key, name, obj) {
  if (!key || typeof indexedDB === 'undefined' || typeof CompressionStream === 'undefined') return;
  try {
    const raw = pack(obj), blob = await gzip(raw);
    await idb('readwrite', s => s.put({ key, blob, raw: raw.length, at: Date.now() }, name));
    console.info(`model cache: ${name} stored, ${(raw.length / 1048576).toFixed(1)} MB -> ${(blob.size / 1048576).toFixed(1)} MB`);
  } catch (e) { console.warn('model cache: not stored', e); }
}
