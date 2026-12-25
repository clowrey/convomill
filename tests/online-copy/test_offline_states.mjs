// The online copy keeps the earlier states of the parts in the browser: what Python writes under .history is there again the next time (node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = (f) => fs.readFileSync(new URL(`../../online-copy/${f}`, import.meta.url), 'utf8'), ROOT = '/repo/examples/programs';
/** as much of Pyodide's file system as offline_host.js uses. files: Map path -> [bytes, mtime] */
function disk(files, clock) {
  const dirs = (d) => { const out = new Set(['.', '..']); for (const p of files.keys()) if (p.startsWith(`${d}/`)) out.add(p.slice(d.length + 1).split('/')[0]); return [...out]; };
  const FS = { mkdirTree() {}, writeFile: (p, data) => { files.set(p, [typeof data === 'string' ? new TextEncoder().encode(data) : data, (clock.t += 1)]); }, readFile: (p) => files.get(p)[0], readdir: dirs, isFile: (m) => m === 1,
    stat: (p) => { if (files.has(p)) return { mode: 1, mtime: files.get(p)[1], size: files.get(p)[0].length }; if (dirs(p).length < 3) throw new Error('no such file'); return { mode: 2, mtime: 0, size: 0 }; }, utime: (p, _a, m) => { files.get(p)[1] = m; } };
  return FS;
}
/** a browser's store that is still there after the page has gone. broken: what asks for a range fails */
function store(shelf, broken = () => false) {
  const later = (result, wrong) => { const r = { result }; queueMicrotask(() => (wrong ? r.onerror && r.onerror() : r.onsuccess && r.onsuccess())); return r; }, within = (q) => [...shelf.keys()].filter((k) => k >= q.lo && k <= q.hi).sort();
  return { open: () => later({ close() {}, transaction: () => { const tr = { objectStore: () => ({ get: (k) => ({ result: shelf.get(k) }), put: (v, k) => { shelf.set(k, v); return {}; }, delete: (k) => { shelf.delete(k); return {}; },
    getAllKeys: (q) => ({ result: within(q) }), getAll: (q) => ({ result: within(q).map((k) => shelf.get(k)) }) }) }; queueMicrotask(() => (broken() ? tr.onerror && tr.onerror() : tr.oncomplete && tr.oncomplete())); return tr; } }) };
}
async function visit(shelf, act, broken) {
  const files = new Map(), clock = { t: 0 }, FS = disk(files, clock), said = [];
  const answer = (method, path) => { act(FS, files, path); return { get: (i) => [200, 'application/json', { getBuffer: () => ({ data: new Uint8Array(), release() {} }), destroy() {} }][i], destroy() {} }; };
  const host = { boot: () => '{"backend": "mock"}', tick: () => '', opened: () => '', answer };
  const g = { performance, console, Promise, TextEncoder, setTimeout: () => 0, clearTimeout() {}, indexedDB: store(shelf, broken), IDBKeyRange: { bound: (lo, hi) => ({ lo, hi }) }, fetch: async () => ({ json: async () => ({ files: { 'examples/programs/BLOCK.dp': 'N1' } }) }) };
  g.self = g;
  g.loadPyodide = async () => ({ setStdout() {}, setStderr() {}, runPython() {}, pyimport: () => host, FS });
  vm.createContext(g);
  vm.runInContext(code('offline_host.js'), g);
  const page = await g.startOfflineHost({ pyodide: '', load: async () => {}, say: (kind, text) => said.push([kind, text]), onState() {} });
  return { files, page, said };
}
const text = (files, p) => new TextDecoder().decode((files.get(`${ROOT}/.history/${p}`) || [new Uint8Array()])[0]);

test('states are there again at the next visit, and what was let go is not', async () => {
  const shelf = new Map();
  const one = await visit(shelf, (FS, files, path) => {
    if (path === '/api/part') { FS.writeFile(`${ROOT}/.history/parts/box.json`, 'list 1'); FS.writeFile(`${ROOT}/.history/files/ab/abcd`, 'program'); FS.writeFile(`${ROOT}/.history/.lock`, ''); }
    if (path.startsWith('/api/history')) { files.delete(`${ROOT}/.history/files/ab/abcd`); FS.writeFile(`${ROOT}/.history/files/cd/cdef`, 'another'); FS.writeFile(`${ROOT}/.history/parts/box.json`, 'list 2'); }
  });
  await one.page.request('POST', '/api/part', '{}');
  assert.deepEqual([...shelf.keys()].filter((k) => k.startsWith('state ')).sort(), ['state files/ab/abcd', 'state parts/box.json']);
  await one.page.request('GET', '/api/history?name=box', '');            // (a run has locked one meanwhile: asking keeps that, too)
  const two = await visit(shelf, () => {});
  assert.equal(text(two.files, 'parts/box.json'), 'list 2');
  assert.equal(text(two.files, 'files/cd/cdef'), 'another');
  assert.equal(two.files.has(`${ROOT}/.history/files/ab/abcd`), false);
});

test('where they do not come back they are not written over', async () => {
  const shelf = new Map([['state parts/box.json', new TextEncoder().encode('precious')]]);
  let n = 0;
  const page = await visit(shelf, (FS) => FS.writeFile(`${ROOT}/.history/parts/box.json`, 'new'), () => (n += 1) === 2);          // (the second thing it asks for: the states)
  assert.ok(page.said.some(([kind, t]) => kind === 'warn' && /earlier states/.test(t)));
  await page.page.request('POST', '/api/part', '{}');
  assert.equal(new TextDecoder().decode(shelf.get('state parts/box.json')), 'precious');
});

test('a program of one\'s own keeps the date it was changed; one that was kept without a date has none', async () => {
  const file = (name, more) => ({ name, data: new TextEncoder().encode('N1'), ...more }), shelf = new Map([['own', [file('MINE.ngc', { mtime: 1766000000000 }), file('OLD.ngc')]]]), date = (v, n) => v.files.get(`${ROOT}/${n}.ngc`)[1];
  const one = await visit(shelf, () => {});
  assert.deepEqual([date(one, 'MINE'), date(one, 'OLD')], [1766000000000, 0]);
  // (another one is saved: these two stay as they are, also the next time)
  const two = await visit(shelf, (FS) => FS.writeFile(`${ROOT}/NEW.ngc`, 'N2'));
  await two.page.request('POST', '/api/part', '{}');
  assert.equal(JSON.stringify([...shelf.get('own')].filter((f) => f.name !== 'NEW.ngc').map((f) => [f.name, f.mtime])), '[["MINE.ngc",1766000000000],["OLD.ngc",0]]');
  const three = await visit(shelf, () => {});
  assert.deepEqual([date(three, 'MINE'), date(three, 'OLD')], [1766000000000, 0]);
});
