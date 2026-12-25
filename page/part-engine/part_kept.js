// part_kept.js - parts that were built before: the same Python with the same mill.py and the same STEP file makes the same part, so
// nobody waits for Python to start and build it again. Kept in this browser (IndexedDB), the oldest go first; the public copy of the
// console also brings the parts of its examples along (prebuilt.json: their keys, prebuilt/KEY.json; online-copy/prebuilt.py makes them).
const NAME = 'built-parts-1', MOST = 80, ROOM = 150e6;

/** 26 hex digits for these bytes, one list after the other. No crypto.subtle: that is missing on a plain http address in the shop. The same in online-copy/prebuilt.py */
export function keyFor(lists) {
  let a = 0xdeadbeef, b = 0x41c6ce57, c = 0x9e3779b9, d = 0x85ebca6b, n = 0;
  for (const list of lists) {
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      a = Math.imul(a ^ v, 2654435761); b = Math.imul(b ^ v, 1597334677); c = Math.imul(c ^ v, 3266489909); d = Math.imul(d ^ v, 668265263);
      a ^= b >>> 13; c ^= d >>> 11;
    }
    n += list.length;
    a = Math.imul(a ^ 0x100, 2654435761); b = Math.imul(b ^ n, 1597334677); c = Math.imul(c ^ 0x101, 3266489909); d = Math.imul(d ^ n, 668265263);       // where one ends
  }
  const mix = (x) => { x = Math.imul(x ^ (x >>> 16), 2246822507); x = Math.imul(x ^ (x >>> 13), 3266489909); return (x ^ (x >>> 16)) >>> 0; };
  return [mix(a ^ d), mix(b ^ c), mix(c ^ a), mix(d ^ b)].map((x) => x.toString(16).padStart(8, '0')).join('').slice(0, 26);
}

let db = null;
const open = () => (db ||= new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('parts'); r.result.createObjectStore('about'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
  r.onblocked = () => no(new Error('blocked'));
}));
const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const sizeOf = (p) => p.verts.length * 8 + p.tris.length * 4 + p.edges.length * 8 + 2000;

/** the part of this key as the engine gave it, or null. HERE: where this console's files are */
export async function keptPart(key, HERE) {
  try {
    const s = (await open()).transaction(['parts', 'about'], 'readwrite'), part = await done(s.objectStore('parts').get(key));
    if (part) { s.objectStore('about').put({ at: Date.now(), size: sizeOf(part) }, key); return part; }
  } catch { /* a browser that keeps nothing */ }
  try {
    prebuilt ||= fetch(new URL('./prebuilt.json', HERE)).then((r) => (r.ok ? r.json() : null)).then((q) => new Set((q && q.parts) || []));
    if (!(await prebuilt).has(key)) return null;
    const r = await fetch(new URL(`./prebuilt/${key}.json`, HERE));
    if (!r.ok) return null;
    const p = await r.json();
    return { ...p, verts: Float64Array.from(p.verts), tris: Uint32Array.from(p.tris), edges: Float64Array.from(p.edges) };
  } catch { return null; }
}
let prebuilt = null;
/** and kept, so that it is there the next time */
export async function keepPart(key, part) {
  if (part.error || sizeOf(part) > ROOM / 4) return;
  try {
    const base = await open(), s = base.transaction(['parts', 'about'], 'readwrite'), about = s.objectStore('about');
    s.objectStore('parts').put(part, key);
    about.put({ at: Date.now(), size: sizeOf(part) }, key);
    const [keys, all] = [await done(about.getAllKeys()), await done(about.getAll())];
    const list = keys.map((k, i) => ({ k, ...all[i] })).sort((p, q) => q.at - p.at);
    let room = 0;
    list.forEach((q, i) => { room += q.size; if (i >= MOST || room > ROOM) { s.objectStore('parts').delete(q.k); about.delete(q.k); } });
  } catch { /* no room: it is built again the next time */ }
}
