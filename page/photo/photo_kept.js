// photo_kept.js - the photos of parts that are being traced, kept in this browser (IndexedDB) and nowhere else, so that they are there after the page was loaded anew. Only the last ones: MOST of them, ROOM bytes together.
const NAME = 'traced-photos-1', MOST = 8, ROOM = 40e6;
let db = null;
// (what did not open once is tried again the next time)
const open = () => (db ||= begun().catch((e) => { db = null; throw e; }));
const begun = () => new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => r.result.createObjectStore('photos');
  r.onsuccess = () => ok(r.result);
  r.onerror = r.onblocked = () => no(r.error || new Error('blocked'));
});
const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** false: this browser keeps nothing */
export async function keepPhoto(id, blob) {
  try {
    const s = (await open()).transaction('photos', 'readwrite').objectStore('photos');
    await done(s.put({ blob, at: Date.now() }, id));
    const keys = await done(s.getAllKeys()), all = (await done(s.getAll())).map((q, i) => ({ id: keys[i], at: q.at, size: q.blob.size })).sort((a, b) => b.at - a.at);
    let room = 0;
    all.forEach((q, i) => { room += q.size; if (q.id !== id && (i >= MOST || room > ROOM)) s.delete(q.id); });
    return true;
  } catch { return false; }
}
/** the picture, or null */
export async function keptPhoto(id) { try { const q = await done((await open()).transaction('photos').objectStore('photos').get(id)); return q ? q.blob : null; } catch { return null; } }
