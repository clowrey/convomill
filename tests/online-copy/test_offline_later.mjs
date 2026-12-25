// The online copy gets the long programs of the examples after the start: when one is read, or behind everything (node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../../online-copy/offline_host.js', import.meta.url), 'utf8'), DIR = '/repo/examples/programs/', bytes = (t) => new TextEncoder().encode(t);
/** as much of Pyodide's file system as is needed: what a file holds is in its node, and reading goes through the node's own functions */
function disk() {
  const nodes = new Map();
  class ErrnoError extends Error { constructor(errno) { super(`errno ${errno}`); this.errno = errno; } }
  const ops = { read: (n) => new TextDecoder().decode((n.contents || new Uint8Array()).subarray(0, n.usedBytes)), write: (n, t) => { n.contents = bytes(ops.read(n) + t); n.usedBytes = n.contents.length; } };
  const own = { setattr: (n, a) => { if (a.size === 0) { n.contents = null; n.usedBytes = 0; } if (a.mtime !== undefined) n.mtime = a.mtime; } };
  const at = (p) => nodes.get(p) || (() => { throw new ErrnoError(44); })();
  const FS = { ErrnoError, mkdirTree() {}, lookupPath: (p) => ({ node: at(p) }), isFile: () => true, readdir: (d) => ['.', '..', ...[...nodes.keys()].filter((p) => p.startsWith(`${d}/`)).map((p) => p.slice(d.length + 1))],
    stat: (p) => ({ mode: 1, mtime: at(p).mtime, size: at(p).usedBytes }), utime: (p, _a, mtime) => at(p).node_ops.setattr(at(p), { mtime }),
    writeFile(p, data) { if (!nodes.has(p)) nodes.set(p, { contents: null, usedBytes: 0, mtime: 5, stream_ops: ops, node_ops: own }); const n = at(p), b = typeof data === 'string' ? bytes(data) : data; n.node_ops.setattr(n, { size: 0 }); n.contents = b; n.usedBytes = b.length; } };
  return { FS, read: (name) => at(DIR + name).stream_ops.read(at(DIR + name)), add: (name, t) => at(DIR + name).stream_ops.write(at(DIR + name), t) };
}
async function page(host = {}, there = { 'WHEEL.ngc': 'G1 X1 (\u00bd)', 'RACK.ngc': 'G1 X22' }) {
  const d = disk(), asked = [], timers = [], known = [], state = { net: true, forgot: 0 };
  const site = (url, how) => { asked.push(`${how} ${url}`); if (!state.net) throw new Error('no network'); const n = /^v\/1\/programs\/(.+)\.txt$/.exec(url); return n && there[n[1]]; };
  const g = { performance, console, TextEncoder, setTimeout: (f, ms) => { if (ms) timers.push([ms, f]); return 0; }, clearTimeout() {}, indexedDB: { open: () => { const r = {}; queueMicrotask(() => r.onerror()); return r; } },
    XMLHttpRequest: class { open(_m, url, later) { assert.equal(later, false); this.url = url; } send() { const t = site(this.url, 'now'); this.status = t === undefined ? 404 : 200; this.responseText = t; } },
    fetch: async (url) => { if (url === 'bundle.json') return { json: async () => ({ at: 'v/1/programs/', files: { 'examples/programs/BLOCK.dp': 'N1' }, later: { 'examples/programs/WHEEL.ngc': [bytes('G1 X1 (\u00bd)').length, 1, 'A WHEEL'], 'examples/programs/RACK.ngc': [6, 1, 'A RACK'] } }) }; const t = site(url, 'behind'); return { ok: t !== undefined, text: async () => t }; } };
  const py = { boot: () => '{"backend": "mock"}', tick: () => '', opened: () => '', know: (t) => known.push(JSON.parse(t)), forget: () => { state.forgot += 1; },
    answer: (_m, path) => { const said = (host[path] || (() => '{}'))(d); return { get: (i) => [200, 'application/json', { getBuffer: () => ({ data: bytes(said), release() {} }), destroy() {} }][i], destroy() {} }; } };
  g.self = g;
  g.loadPyodide = async () => ({ setStdout() {}, setStderr() {}, runPython() {}, pyimport: () => py, FS: d.FS });
  vm.createContext(g);
  vm.runInContext(code, g);
  const up = await g.startOfflineHost({ pyodide: '', load: async () => {}, say() {}, onState() {} });
  return { ...d, asked, known, state, there, ask: async (path) => new TextDecoder().decode((await up.request('GET', path, '')).body), rest: async () => { const [[, f]] = timers.splice(timers.findIndex(([ms]) => ms === 2500 || ms === 20000), 1); await f(); } };
}

test('a program is in the list with its size, and comes when it is read', async () => {
  const p = await page();
  assert.deepEqual(p.asked, [], 'nothing is fetched for the start');
  assert.equal(p.FS.stat(`${DIR}WHEEL.ngc`).size, 10);
  assert.equal(JSON.stringify(Object.keys(p.known[0])), JSON.stringify(['examples/programs/WHEEL.ngc', 'examples/programs/RACK.ngc']));
  const { mtime } = p.FS.stat(`${DIR}WHEEL.ngc`);
  assert.equal(p.read('WHEEL.ngc'), 'G1 X1 (\u00bd)');
  assert.equal(p.read('WHEEL.ngc'), 'G1 X1 (\u00bd)');
  assert.deepEqual(p.asked, ['now v/1/programs/WHEEL.ngc.txt']);
  assert.deepEqual(p.FS.stat(`${DIR}WHEEL.ngc`), { mode: 1, mtime, size: 10 }, 'the file is not taken for one that the visitor has changed');
  p.add('RACK.ngc', ' Y2');
  assert.equal(p.read('RACK.ngc'), 'G1 X22 Y2');
});

test('the rest comes behind everything, and then no network is needed', async () => {
  const p = await page();
  await p.rest();
  assert.deepEqual(p.asked, ['behind v/1/programs/WHEEL.ngc.txt', 'behind v/1/programs/RACK.ngc.txt']);
  p.state.net = false;
  assert.equal(p.read('WHEEL.ngc') + p.read('RACK.ngc'), 'G1 X1 (\u00bd)G1 X22');
  assert.equal(p.asked.length, 2);
});

test('without a network it says so, and goes on trying', async () => {
  const load = (d) => { try { return JSON.stringify({ ok: true, text: d.read('RACK.ngc') }); } catch (e) { assert.equal(e.errno, 29); return '{"ok": false, "message": "Read error"}'; } };
  const p = await page({ '/api/load': load });
  p.state.net = false;
  const said = JSON.parse(await p.ask('/api/load'));
  assert.deepEqual([said.ok, /^RACK\.ngc could not be fetched\. Is there a network/.test(said.message), said.error === said.message, p.state.forgot], [false, true, true, 1]);
  assert.deepEqual(JSON.parse(await p.ask('/api/status')), {}, 'what needs no program is answered as ever');
  await p.rest();
  p.state.net = true;
  await p.rest();
  assert.deepEqual(JSON.parse(await p.ask('/api/load')), { ok: true, text: 'G1 X22' });
});

test('a newer version has taken the place of this one: it says to load the page again', async () => {
  for (const there of [{}, { 'RACK.ngc': '<!DOCTYPE html>' }]) {
    const p = await page({ '/api/load': (d) => { try { return d.read('RACK.ngc'); } catch { return ''; } } }, there);
    assert.match(JSON.parse(await p.ask('/api/load')).message, /^RACK\.ngc could not be fetched\. There is a newer version of this page: load it again$/);
  }
});

test('what is not the program is not taken for it, and what the visitor wrote stays', async () => {
  const p = await page({}, { 'WHEEL.ngc': '<!DOCTYPE html>', 'RACK.ngc': 'G1 X22' });
  assert.throws(() => p.read('WHEEL.ngc'));
  p.FS.writeFile(`${DIR}RACK.ngc`, 'my own');
  p.FS.writeFile(`${DIR}WHEEL.ngc`, 'my own, too');
  await p.rest();
  assert.deepEqual([p.read('RACK.ngc'), p.read('WHEEL.ngc')], ['my own', 'my own, too']);
});
