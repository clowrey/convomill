// What builds a part (page/part-engine/part_engine.js, part_worker.js) without a browser: which files are asked for and when, what is kept for the next start, and the change to Pyodide's text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FILES, LATER, isLater, packageOf } from '../../../page/part-engine/part_files.js';

const WORKER = fs.readFileSync(new URL('../../../page/part-engine/part_worker.js', import.meta.url), 'utf8'), soon = (ms = 10) => new Promise((r) => { setTimeout(r, ms); });
const until = async (f, why) => { for (const end = Date.now() + 20000; !f();) { if (Date.now() > end) throw new Error(`it did not come: ${why}`); await soon(5); } };

/** a browser that keeps files, and a worker that says what the test lets it say */
function browser({ store = new Map() } = {}) {
  const g = { asked: [], frames: [], store };
  globalThis.caches = { has: async () => true, open: async () => ({ match: async (u) => store.get(u) && new Response(store.get(u)), put: async (u, r) => { store.set(u, new Uint8Array(await r.arrayBuffer())); }, delete: async (u) => store.delete(u.url || u), keys: async () => [...store.keys()].map((url) => ({ url })) }) };
  globalThis.fetch = async (u) => {
    const url = String(u), f = FILES.find((q) => q[0] === url);
    if (!f) return { ok: true, text: async () => (url.endsWith('part_worker.js') ? WORKER : 'x'), json: async () => ({ parts: [] }) };
    g.asked.push(url);
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(f[1]) };
  };
  globalThis.addEventListener = globalThis.removeEventListener = () => {};
  globalThis.document = { hidden: false, addEventListener() {}, body: { append: (f) => { g.frames.push(f); f.onload(); } }, createElement: () => ({ setAttribute() {}, remove() { this.gone = true; }, contentWindow: { postMessage: (m, _o, [port]) => { const w = g.worker = { got: [], say: (x) => port.postMessage(x) }; port.on('message', (x) => w.got.push(x)); port.unref(); g.port = port; } } }) };
  return g;
}
const { createPartEngine, DOWNLOAD_MB, known } = await import('../../../page/part-engine/part_engine.js');

test('all that the first part needs is asked for at once, and the rest is not', async () => {
  const g = browser(), said = [], e = createPartEngine({ onStatus: (t, f) => said.push([t, f]) });
  assert.equal(await known(), false);
  const ready = e.start();
  await until(() => g.worker && g.worker.got.length && said.at(-1)[0] === 'Starting the part builder', 'the start');
  assert.deepEqual(new Set(g.asked), new Set(FILES.map((f) => f[0]).filter((u) => !isLater(u))));
  assert.ok(LATER.every((n) => FILES.some((f) => packageOf(f[0]) === n)) && DOWNLOAD_MB < 52, String(DOWNLOAD_MB));
  const { boot } = g.worker.got[0];
  assert.deepEqual(Object.keys(boot.more).sort(), [...LATER].sort());
  assert.ok(boot.wheels.every((u) => /\.whl$/.test(u) && !isLater(u)) && !Object.keys(boot.compiled).length);
  assert.deepEqual(boot.letters.map(([name]) => name).sort(), ['gear_teeth.py', 'machine_parts.py', 'sign_fonts.js', 'sign_text.py'], 'beside mill.py in the browser\'s Python, wherever they lie here');
  assert.ok(said.some(([t, f]) => t === 'Fetching the part builder' && f < 1), 'how far it is');
  assert.equal(said.at(-1)[0], 'Starting the part builder');
  // each file once, also when the worker asks for it
  g.worker.say({ get: boot.wheels[0], id: 7 });
  await until(() => g.worker.got.length > 1, 'the file');
  assert.equal(g.worker.got.at(-1).id, 7);
  assert.equal(g.asked.filter((u) => u === boot.wheels[0]).length, 1);
  assert.equal(await known(), true, 'and they are in the browser for the next time');
  g.worker.say({ ready: true });
  await ready;
  assert.deepEqual(said.at(-1), ['', null]);
  e.stop(); g.port.close();
});

test('what Python compiled is taken once, when it was asked for before any script has run, and the next start gets it', async () => {
  const store = new Map(FILES.map((f) => [f[0], new Uint8Array(f[1])])), g = browser({ store }), e = createPartEngine(), names = () => [...store.keys()].filter((k) => /compiled-/.test(k)), what = () => names().map((k) => k.split('-').at(-1)).sort(), of = (...v) => new Uint8Array(v).buffer;
  const ready = e.start();
  await until(() => g.worker && g.worker.got.length, 'the start');
  assert.deepEqual(g.asked, [], 'all of it is in the browser');
  g.worker.say({ compiled: 'library', body: of(9) });
  g.worker.say({ compiled: 'mods', body: of(1, 2, 3) });
  g.worker.say({ ready: true });
  await ready;
  g.worker.say({ compiled: 'mods', body: of(8) }); g.worker.say({ compiled: 'library', body: of(8) });
  await until(() => names().length, 'what is kept at once');
  await soon(50);
  assert.deepEqual(what(), ['mods'], 'nobody asked for the other: a script could have sent it');
  await until(() => g.worker.got.length > 1, 'the question');
  assert.deepEqual(g.worker.got.at(-1), { keep: true });
  g.worker.say({ compiled: 'library', body: of(4) }); g.worker.say({ compiled: 'library', body: of(8) });
  await until(() => names().length > 1, 'what is kept when it was asked for');
  await soon(50);
  assert.deepEqual(what(), ['library', 'mods']);
  e.stop(); g.port.close();
  g.worker = null;
  const next = createPartEngine(), up = next.start();
  await until(() => g.worker && g.worker.got.length, 'the next start');
  assert.deepEqual(Object.entries(g.worker.got[0].boot.compiled).map(([k, b]) => [k, ...new Uint8Array(b)]), [['mods', 1, 2, 3], ['library', 4]]);
  // it does not start with it: once more without it, and it is thrown away
  const last = g.worker;
  g.worker.say({ failed: 'bad marshal data' });
  await until(() => g.worker !== last && g.worker.got.length, 'the start without it');
  assert.deepEqual([g.frames.length, g.worker.got[0].boot.compiled, names()], [3, {}, []]);
  g.worker.say({ ready: true });
  await up;
  assert.equal(next.loaded, true);
  next.stop(); g.port.close();
});

test('what hardly any part needs is fetched after the first part, but not beside a program that has started on the machine', async () => {
  const g = browser(), e = createPartEngine({ restMs: 30 }), rest = () => g.asked.filter(isLater).length, line = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { connection: { effectiveType: '4g', downlink: 10 }, deviceMemory: 8 } });
  const part = async () => {
    g.worker = null;
    const made = e.run(`part = ${Math.random()}`, null);
    await until(() => g.worker && g.worker.got.length, 'the start');
    g.worker.say({ ready: true });
    await until(() => g.worker.got.some((m) => m.run), 'the script');
    g.worker.say({ result: { ms: 1, out: "", verts: new Float32Array(3), tris: new Uint32Array(3), edges: new Float32Array(3) } });
    await made;
  };
  try {
    await part();
    e.stop('A program started, so the part was not made');
    await soon(120);
    assert.equal(rest(), 0, 'the machine runs');
    g.port.close();
    await part();
    await until(() => rest() === LATER.length, 'the rest');
    assert.ok(e.loaded);
  } finally { Object.defineProperty(globalThis, 'navigator', line); e.stop(); g.port.close(); }
});

test('a file that does not come ends the wait: it is said, and no step stands there as if it went on', async () => {
  const g = browser(), said = [], e = createPartEngine({ onStatus: (t) => said.push(t) }), all = globalThis.fetch;
  globalThis.fetch = async (u) => (/build123d/.test(String(u)) ? soon(60).then(() => { throw new TypeError('no net'); }) : all(u));
  await assert.rejects(e.run('part = 1', null), /could not be fetched \(build123d.*needs the internet/);
  assert.ok(said.includes('Fetching the part builder') || said.length === 1);
  assert.deepEqual([said.at(-1), e.loaded, g.frames.at(-1).gone], ['', false, true]);
  g.port.close();
});

test('the change to Pyodide: only names that are new are looked up, and each gets the value it got before', () => {
  const linker = 'var GOT={};var GOTHandler={get(weakImports,symName){var rtn=GOT[symName];if(!rtn){rtn=GOT[symName]=new WebAssembly.Global({value:"i32",mutable:true},-1)}if(!weakImports.has(symName)){rtn.required=true}return rtn}};var reportUndefinedSymbols=()=>{for(var[symName,entry]of Object.entries(GOT)){if(entry.value==-1){var value=resolveGlobalSymbol(symName,true).sym;if(!value&&!entry.required){entry.value=0;continue}else if(!value){throw new Error(`Dynamic linking error: undefined symbol \'${symName}\'`)}if(typeof value=="function"){entry.value=addFunction(value,value.sig)}else if(typeof value=="number"){entry.value=value}else if(typeof value.value=="number"){entry.value=value}else{throw new Error(`bad export type for \'${symName}\': ${typeof value} (${value})`)}}}};';
  const own = /const NAMES = \[[\s\S]*?\n\];\nfunction onlyNewNames[\s\S]*?\n\}\n/.exec(WORKER)[0], logs = [], change = new Function('say', `${own} return onlyNewNames;`)((m) => logs.push(m.log));
  const quick = change(linker);
  assert.notEqual(quick, linker);
  assert.deepEqual(logs, []);
  const run = (text) => {
    const there = { a: () => 1, b: 77, c: () => 2 }, order = [], looked = [];
    const { GOTHandler, reportUndefinedSymbols, GOT } = new Function('resolveGlobalSymbol', 'addFunction', `${text} return { GOTHandler, reportUndefinedSymbols, GOT };`)((n) => { looked.push(n); return { sym: there[n] }; }, (f) => order.push(f));
    const weak = new Set(['w', 'late']), ask = (n) => GOTHandler.get(weak, n);
    for (const n of ['a', 'b', 'w']) ask(n);
    reportUndefinedSymbols();
    ask('a'); ask('c'); GOT.set = new WebAssembly.Global({ value: 'i32', mutable: true }, 5);
    reportUndefinedSymbols();
    // one that is not there: it is said, and looked up again once it is
    ask('gone'); let oops = '';
    try { reportUndefinedSymbols(); } catch (e) { oops = e.message; }
    there.gone = 9;
    reportUndefinedSymbols();
    return [Object.fromEntries(Object.entries(GOT).map(([n, q]) => [n, q.value])), order.length, looked, oops];
  };
  assert.deepEqual(run(quick), run(linker));
  // another Pyodide that reads otherwise stays as it is
  assert.equal(change('var GOT={};'), 'var GOT={};');
  assert.equal(logs.length, 1);
});

test('Python gives its memory back where there is no room for it beside the planning: not between two parts that follow each other, and never in the middle of one', async () => {
  const { mayStay, MOST_HEAP, MOST_TRIS } = await import('../../../page/part-engine/part_engine.js');
  assert.deepEqual([mayStay(2e8, 9, { phone: false, memory: 8 }), mayStay(2e8, 9, { phone: false, memory: undefined }), mayStay(2e8, 9, { phone: true, memory: 8 }), mayStay(2e8, 9, { phone: false, memory: 4 }), mayStay(MOST_HEAP + 1, 9, { phone: false, memory: 8 }), mayStay(2e8, MOST_TRIS + 1, { phone: false, memory: 8 })], [true, true, false, false, false, false]);
  const g = browser(), heaps = [], e = createPartEngine({ restMs: 1, leaveMs: 60, stays: (h) => { heaps.push(h); return h < 100; } });
  const part = async (heap, fresh) => {
    if (fresh) g.worker = null;
    const made = e.run(`part = ${Math.random()}`, null), n = fresh ? 0 : g.worker.got.filter((m) => m.run).length;
    if (fresh) { await until(() => g.worker && g.worker.got.length, 'the start'); g.worker.say({ ready: true }); }
    await until(() => g.worker.got.filter((m) => m.run).length > n, 'the script');
    e.rest();
    assert.ok(e.running, 'nothing ends it in the middle of a part');
    g.worker.say({ result: { ms: 1, out: '', verts: new Float32Array(3), tris: new Uint32Array(3), edges: new Float32Array(3) }, heap });
    return made;
  };
  await part(200, true);
  await part(200, false);
  assert.deepEqual([heaps, g.frames.length, e.loaded], [[200, 200], 1, true], 'the second one found it still there');
  await until(() => !e.loaded, 'the end');
  assert.ok(g.frames[0].gone);
  g.port.close();
  await part(50, true);
  await soon(150);
  assert.ok(e.loaded, 'a small one keeps it');
  e.rest();
  assert.ok(!e.loaded, 'a long planning asks for its memory');
  g.port.close();
});
