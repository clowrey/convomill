// load_worker.js - reckons beside the page how hard the cutter works along a program (load_along.js), which stays alive meanwhile (load_away.js talks to it). What was reckoned is kept in this
// browser under all that it was made from, so that a program which is opened again has its colours at once.
import { loadAlong } from '../speeds-and-feeds/load_along.js';

const NAME = 'cutter-load-1', MOST = 60, ROOM = 80e6;          // (another number when load_along.js reckons otherwise)
/** 24 hex digits for everything in here, lists of numbers and all */
export function keyOf(o) {
  let [a, b, c] = [0x811c9dc5, 0x9e3779b9, 0x41c6ce57];
  const put = (v) => { a = Math.imul(a ^ v, 0x01000193); a ^= a >>> 15; b = Math.imul((b ^ v) + 0x7f4a7c15, 0xc2b2ae35); b ^= b >>> 13; c = Math.imul(c ^ v, 0x85ebca6b); c ^= c >>> 16; };
  const all = (q) => {
    if (ArrayBuffer.isView(q)) { const bytes = new Uint8Array(q.buffer, q.byteOffset, q.byteLength), n = q.byteLength >> 2, w = new Uint32Array(q.buffer, q.byteOffset, n); put(q.byteLength); for (let i = 0; i < n; i++) put(w[i]); for (let i = 4 * n; i < bytes.length; i++) put(bytes[i]); } else if (q && typeof q === 'object') { for (const k of Object.keys(q).sort()) { if (q[k] === undefined) continue; all(k); all(q[k]); } put(0x101); } else { const t = `${typeof q}${q}`; for (let i = 0; i < t.length; i++) put(t.charCodeAt(i)); put(0x100); }
  };
  all(o);
  return [a, b, c].map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let db = null;
const store = async (how) => { db ||= new Promise((ok, no) => { const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => { r.result.createObjectStore('load'); r.result.createObjectStore('about'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked')); }); const t = (await db).transaction(['load', 'about'], how); return [t.objectStore('load'), t.objectStore('about')]; };
const sizeOf = (r) => r.first.byteLength + 4.25 * r.till.byteLength;
async function kept(key) { try { const [load, about] = await store('readwrite'), r = await done(load.get(key)); if (r) about.put({ at: Date.now(), size: sizeOf(r) }, key); return r || null; } catch { return null; } }
async function keep(key, r) {
  if (sizeOf(r) > ROOM / 3) return;
  try {
    const [load, about] = await store('readwrite');
    load.put(r, key); about.put({ at: Date.now(), size: sizeOf(r) }, key);
    const keys = await done(about.getAllKeys()), all = await done(about.getAll());
    let room = 0;
    keys.map((k, i) => ({ k, ...all[i] })).sort((p, q) => q.at - p.at).forEach((q, i) => { room += q.size; if (i >= MOST || room > ROOM) { load.delete(q.k); about.delete(q.k); } });
  } catch { /* a browser that keeps nothing: it is reckoned again the next time */ }
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') self.onmessage = async ({ data: { o } }) => {
  try {
    const key = keyOf(o), was = await kept(key), r = was || loadAlong(o);
    self.postMessage({ done: r, kept: !!was });
    if (!was) await keep(key, r);
    self.postMessage({ end: true });
  } catch (e) { self.postMessage({ error: String((e && e.message) || e) }); }
};
