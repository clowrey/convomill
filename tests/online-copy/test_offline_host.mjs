// The page's side of the online copy: what Python answers comes to the page as bytes (node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = (f) => fs.readFileSync(new URL(`../../online-copy/${f}`, import.meta.url), 'utf8');
/** what a browser's store says a little later */
function asked(result) { const r = { result }; queueMicrotask(() => r.onsuccess && r.onsuccess()); return r; }
/** a worker's world with a Python that is none: say(method, path, body) -> [status, type, text] */
function world(say, fs = {}) {
  const freed = [], sent = [], later = [], shelf = new Map([['last', 'WHEEL.ngc']]);
  const proxy = (v) => ({ get: (i) => (typeof v[i] === 'string' && i === 2 ? { getBuffer: (kind) => { assert.equal(kind, 'u8'); return { data: new TextEncoder().encode(v[i]), release: () => freed.push('buffer') }; }, destroy: () => freed.push('bytes') } : v[i]), destroy: () => freed.push('answer') });
  const host = { boot: () => '{"backend": "mock", "tick_s": 0.02}', tick: () => '', opened: () => 'WHEEL.ngc', answer: (...a) => proxy(say(...a)), request: () => { throw new Error('letter by letter'); } };
  const py = { setStdout() {}, setStderr() {}, runPython() {}, pyimport: () => host, FS: { mkdirTree() {}, writeFile() {}, readdir: () => [], analyzePath: () => ({ exists: false }), ...fs } };
  const g = { performance, setTimeout: (f, ms) => { if (ms === 6000) later.push(f); return 0; }, clearTimeout() {}, indexedDB: { open: () => asked({ transaction: () => { const tr = { objectStore: () => ({ get: (k) => asked(shelf.get(k)), getAll: () => asked([]), getAllKeys: () => asked([]), put: (v, k) => { shelf.set(k, v); return asked(); }, delete: (k) => { shelf.delete(k); return asked(); } }) }; queueMicrotask(() => queueMicrotask(() => tr.oncomplete && tr.oncomplete())); return tr; }, close() {} }) }, console, Uint8Array, TextDecoder, JSON, Promise, Math, Error, String, Object, Number, Set, Map, loadPyodide: async () => py, fetch: async () => ({ json: async () => ({ files: {} }) }), postMessage: (m, moved = []) => sent.push([m, moved]) };
  g.self = g;
  vm.createContext(g);
  g.importScripts = (f) => { if (f === 'offline_host.js') vm.runInContext(code(f), g); };
  vm.runInContext(code('offline_worker.js'), g);
  return { g, freed, sent, later, shelf };
}

test('an answer is bytes that are handed over, and nothing of it stays in Python', async () => {
  const { g, freed, sent } = world((method, path) => [path === '/api/none' ? 404 : 200, 'application/json', path === '/api/empty' ? '' : `{"${method}": "\u00bd"}`]);
  await g.onmessage({ data: { start: 'pyodide/' } });
  assert.deepEqual(sent.map(([m]) => m.failed || m.ready).filter(Boolean), [true]);
  sent.length = 0;
  for (const [id, path] of [[1, '/api/program'], [2, '/api/none'], [3, '/api/empty']]) await g.onmessage({ data: { id, what: ['GET', path, ''] } });
  assert.deepEqual(sent.map(([m]) => [m.id, m.error, m.answer.status, new TextDecoder().decode(m.answer.body)]), [[1, undefined, 200, '{"GET": "\u00bd"}'], [2, undefined, 404, '{"GET": "\u00bd"}'], [3, undefined, 200, '']]);
  for (const [m, moved] of sent) assert.equal(moved[0], m.answer.body.buffer);
  assert.deepEqual(freed.slice(0, 3), ['buffer', 'bytes', 'answer']);
  assert.equal(freed.length, 9);
});

test('a program that was too much for the page is not opened a second time', async () => {
  const { g, later, shelf } = world(() => [200, 'application/json', '{}']);
  await g.onmessage({ data: { start: 'pyodide/' } });
  assert.equal(shelf.has('last'), false);            // it is being opened: the page may end here
  await g.onmessage({ data: { id: 1, what: ['GET', '/api/program', ''] } });
  assert.equal(shelf.has('last'), false);
  later.forEach((f) => f());                         // some seconds later the page still lives
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(shelf.get('last'), 'WHEEL.ngc');
});

test('photos of the clamped part stay in the browser, too', async () => {
  let time = 1;
  const { g, shelf } = world(() => [200, 'application/json', '{}'], { readdir: () => ['.', '..', 'PLATE.photos.json'], isFile: () => true, utime() {}, stat: () => ({ mtime: time, size: 9, mode: 1 }), readFile: () => new Uint8Array([time]) });
  await g.onmessage({ data: { start: 'pyodide/' } });
  time += 1;
  await g.onmessage({ data: { id: 1, what: ['POST', '/api/photos', '{}'] } });
  assert.equal((shelf.get('own') || []).map((f) => f.name).join(), 'PLATE.photos.json');
});

test('today\'s jobs stay in the browser, also what the machine has counted since', async () => {
  let time = 1;
  const { g, shelf } = world(() => [200, 'application/json', '{}'], { readdir: () => ['.', '..', '_jobs.json'], isFile: () => true, utime() {}, stat: () => ({ mtime: time, size: 9, mode: 1 }), readFile: () => new Uint8Array([time]) });
  await g.onmessage({ data: { start: 'pyodide/' } });
  for (const [id, what] of [[1, ['POST', '/api/jobs', '{}']], [2, ['GET', '/api/jobs', '']], [3, ['GET', '/api/runs', '']]]) {
    time += 1;
    await g.onmessage({ data: { id, what } });
    assert.equal(JSON.stringify((shelf.get('own') || []).map((f) => [f.name, f.data[0]])), JSON.stringify([['_jobs.json', Math.min(time, 3)]]), what.join(' '));
  }
});
