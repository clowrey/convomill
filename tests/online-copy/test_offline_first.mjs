// The online copy shows its first picture before its Python runs: online-copy/offline.js answers from what was made with the build (online-copy/first_answers.py),
// and hands over to the service without a jump. The page itself is run on those answers alone: it asks for nothing else at its start.
import { fileNamed, folderOf } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { runPage } from '../helpers/page_run.mjs';

const code = fs.readFileSync(fileNamed('offline.js'), 'utf8'), soon = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
const STATE = { prog_version: 1001, sim: { on: false }, t: 0 };
const FILE = { mark: 'm1', seed: 1000, program: 'a.dp', state: STATE, answers: { '/api/login': [404, 'text/plain', 'not found'], '/api/tools': [200, 'application/json', '{"tools":[]}'], '/api/small': [200, 'image/png', { b64: btoa('PNG') }] } };

/** offline.js in a page of its own. kept: what is in the browser's IndexedDB, told: in its localStorage, files: what the host has, mark: what the page names (null: a page that waits),
 * late: how many timers are over before the store answers, as on a phone that is busy (then all timers are over at once) */
function open({ kept = {}, told = {}, session = {}, files = { 'f/a.dp.json': FILE }, mark = 'm1', late = 0, line = undefined, quick = false } = {}) {
  const then = async (f) => { await null; for (let i = 0; i < late; i += 1) await new Promise((r) => { setTimeout(r); }); f(); };
  let online = true;
  const heard = {}, said = [], added = [], g = {
    performance: { now: () => performance.now(), getEntriesByType: () => Array.from({ length: 200 }, (_v, i) => ({ transferSize: 6000, startTime: 50 + i / 10, responseEnd: quick ? 250 : 1100 })) }, console: { log() {}, warn() {}, error() {} }, setTimeout: late ? (f, _ms, ...a) => setTimeout(f, 0, ...a) : quick ? (f, ms, ...a) => setTimeout(f, ms / 20, ...a) : setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Response, Event, EventTarget, MessageEvent, atob, Uint8Array, JSON, navigator: { userAgent: 'x', connection: line }, localStorage: told, location: { reload: () => said.push('reload') }, sessionStorage: { getItem: (k) => session[k] ?? null, setItem: (k, v) => { session[k] = v; }, removeItem: (k) => { delete session[k]; } }, encodeURIComponent,
    addEventListener: (n, f) => { (heard[n] ||= []).push(f); }, dispatchEvent: (e) => { said.push(e.type); for (const f of heard[e.type] || []) f(e); }, EventSource: class {},
    removeEventListener: (n, f) => { heard[n] = (heard[n] || []).filter((q) => q !== f); },
    fetch: async (u) => (!online ? Promise.reject(new TypeError('Failed to fetch')) : files[u] ? new Response(JSON.stringify(files[u])) : new Response('<!doctype html>', { status: 200 })),
    indexedDB: { open: () => { const r = {}; then(() => { r.result = { close() {}, transaction: () => { const tr = { objectStore: () => ({ getAllKeys: () => ({ result: Object.keys(kept) }), get: (k) => ({ result: kept[k] }) }) }; queueMicrotask(() => tr.oncomplete()); return tr; } }; r.onsuccess(); }); return r; } },
    Worker: class { constructor() { g.worker = this; this.sent = []; } postMessage(m) { this.sent.push(m); } terminate() {} },
  };
  const el = () => ({ style: {}, dataset: {}, isConnected: false, textContent: '', remove() { this.isConnected = false; } }), log = el(), msg = el();
  g.document = { readyState: 'complete', currentScript: { dataset: mark ? { first: 'f/', mark, program: 'a.dp' } : {} }, addEventListener() {}, createElement: el, getElementById: (id) => (id === 'msg' ? msg : added[0] && added[0].isConnected && id === 'offline-log' ? log : null), head: { appendChild: (s) => s.onerror && s.onerror() }, body: { appendChild: (e) => { e.isConnected = true; added.push(e); } } };
  g.net = (on) => { online = on; };
  g.window = g;
  vm.createContext(g);
  vm.runInContext(code, g);
  return { g, said, heard, msg, stands: () => (heard['page-stands'] || []).forEach((f) => f({})), screen: () => !!added[0] && added[0].isConnected, overlay: () => added[0], press: () => heard.pointerdown.forEach((f) => f({})),
    /** the service is there, and answers with its own */
    async boots(state) { await soon(); g.worker.onmessage({ data: { state: JSON.stringify(state) } }); g.worker.onmessage({ data: { ready: true } }); await soon(); },
    answers() { for (const m of g.worker.sent.splice(0)) if (m.id) g.worker.onmessage({ data: { id: m.id, answer: { status: 200, type: 'application/json', body: JSON.stringify({ from: 'service', what: m.what }) } } }); } };
}
const listen = (p) => { const got = [], es = new p.g.EventSource('/api/events?changes=1'); es.onmessage = (e) => got.push(JSON.parse(e.data)); return got; };

test('the page has its answers at once, and the service takes over without a word', async () => {
  const p = open(), got = listen(p);
  assert.equal((await p.g.fetch('/api/login')).status, 404);
  assert.deepEqual(await (await p.g.fetch('/api/tools')).json(), { tools: [] });
  assert.equal(await (await p.g.fetch('/api/small')).text(), 'PNG');
  assert.deepEqual([got, p.screen()], [[STATE], false]);
  await soon();
  assert.equal(p.g.worker, undefined, 'Python does not begin before the page stands');
  p.stands(); await soon();
  assert.deepEqual(JSON.parse(JSON.stringify(p.g.worker.sent[0].begin)), { program: 'a.dp', seed: 1000 }, 'the service begins with the same program and numbers');
  await p.boots({ ...STATE, t: 77.5 });
  assert.equal(got.length, 1, 'the same state is no news');
  const again = p.g.fetch('/api/tools');
  await soon();
  p.answers();
  assert.equal((await (await again).json()).from, 'service');
  p.g.worker.onmessage({ data: { state: JSON.stringify({ ...STATE, prog_version: 1002 }) } });
  assert.equal(got.at(-1).prog_version, 1002);
});

test('over a line that is paid for by the megabyte Python waits for the first touch, or for something that only it can say', async () => {
  for (const line of [{ saveData: true }, { type: 'cellular' }]) {
    const p = open({ line });
    listen(p); await soon(); p.stands(); await soon();
    assert.equal(p.g.worker, undefined);
    p.press(); await soon();
    assert.deepEqual([p.g.worker.sent[0].dear, p.g.worker.sent[0].begin.program], [true, 'a.dp'], 'and the programs of the examples come one by one');
  }
  const p = open({ line: { type: 'cellular' } });
  p.g.fetch('/api/history?name=x'); await soon();
  assert.equal(p.g.worker.sent[0].dear, true);
});

test('on a quick line: the exact picture, then Python, and then the check of the cut', async () => {
  const begin = async () => { const p = open({ quick: true }), tell = (n) => { for (const f of p.heard[n] || []) f({}); }; listen(p); await soon(); tell('part-seen'); p.stands(); await soon(20); assert.equal(p.g.worker, undefined, 'the long shader comes first'); return { p, tell }; };
  const one = await begin(); let work = false; one.p.g.firstWork.then(() => { work = true; });
  one.tell('exact-view'); await soon();
  assert.equal(one.p.g.worker.sent.length, 1);
  assert.equal(work, false);
  await one.p.boots(STATE);
  assert.equal(work, true);
  const slow = await begin(); await soon(230);          // (4 s, twenty times as fast here)
  assert.equal(slow.p.g.worker.sent.length, 1, 'a display that takes long over its shader is not waited for');
  const asks = await begin(); asks.p.g.fetch('/api/history?name=x'); await soon();
  assert.equal(asks.p.g.worker.sent.length, 1, 'nor by somebody who needs the service');
  const far = open(); listen(far); await soon(); for (const f of far.heard['part-seen']) f({}); far.stands(); await soon();
  assert.deepEqual([far.g.worker.sent.length, far.g.firstWork], [1, undefined], 'on a slow line it begins when the page stands');
});

test('what only the service can do waits for it, and is said when somebody asked for it', async () => {
  const p = open();
  const own = p.g.fetch('/api/history?name=x');               // (the page itself: nothing is said)
  await soon();
  assert.deepEqual(p.said, []);
  p.press();
  const load = p.g.fetch('/api/catalog', { method: 'POST', body: '{"action":"load"}' }), tools = p.g.fetch('/api/tools', { method: 'POST', body: '{}' });
  await soon();
  assert.deepEqual(p.said, ['service-waits']);
  await p.boots(STATE);
  assert.deepEqual(p.said, ['service-waits', 'service-here']);
  assert.deepEqual(p.g.worker.sent.filter((m) => m.id).map((m) => m.what.slice(0, 2).join(' ')), ['GET /api/history?name=x', 'POST /api/catalog', 'POST /api/tools'], 'none is lost, and they keep their order');
  p.answers();
  assert.deepEqual((await Promise.all([own, load, tools])).map((r) => r.status), [200, 200, 200]);
});

test('on a slow line the empty page says that it loads, and only then', async () => {
  const slow = open(), quick = open(), waits = open({ mark: 'm2' });          // (slow: its scripts are not there yet; waits: it has the loading screen)
  listen(quick);
  await soon(400);
  assert.deepEqual([slow, quick, waits].map((p) => p.msg.textContent), ['', '', ''], 'not at once: it would only flicker');
  await soon(400);
  assert.deepEqual([slow, quick, waits].map((p) => p.msg.textContent), ['Loading the first part', '', '']);
});

test('a page with a script missing loads once more, and then says so', async () => {
  const look = open(); look.heard['page-missing'][0]();          // (page.js did not come: first_look.js says so)
  assert.deepEqual(look.said, ['reload']);
  const session = {}, fails = (p, what) => p.heard.error[0]({ target: what }), script = { type: 'module', src: 'page.js' };
  const one = open({ session });
  fails(one, { src: 'picture.webp' });
  assert.deepEqual(one.said, [], 'a picture is no reason');
  fails(one, script);
  assert.deepEqual([one.said, one.msg.textContent], [['reload'], '']);
  const two = open({ session });
  fails(two, script);
  assert.deepEqual([two.said, two.msg.textContent], [[], 'Part of this page did not arrive. Please load it again']);
  const three = open({ session });
  listen(three); await soon();
  assert.deepEqual(session, {}, 'it is there: the next time it may try again');
});

test('somebody who comes back sees what is theirs', async () => {
  const b = { ...FILE, program: 'b.ngc' }, files = { 'f/a.dp.json': FILE, 'f/b.ngc.json': b };
  const last = open({ kept: { last: 'b.ngc' }, files });
  listen(last); await soon(); last.stands(); await soon();
  assert.equal(last.g.worker.sent[0].begin.program, 'b.ngc');
  assert.equal(last.screen(), false);
  for (const [why, o] of Object.entries({
    'files of their own': { kept: { own: [{ name: 'x.dp' }] } }, 'earlier states of a part': { kept: { 'state parts/x.json': 1 } }, 'their tools': { told: { 'next.tools-out': '[3]' } }, 'their prices': { told: { 'next.shop-price': '{}' } },
    'a program that is not there any more': { kept: { last: 'gone.dp' } }, 'answers of another build': { mark: 'm2' }, 'a page that waits': { mark: null },
  })) {
    const p = open({ files, ...o }), got = listen(p), asked = p.g.fetch('/api/tools');
    await soon();
    assert.deepEqual([got, p.screen(), p.g.worker.sent[0].begin], [[], true, null], why);
    await p.boots({ ...STATE, prog_version: 5 });
    assert.equal(got[0].prog_version, 5, why);
    assert.equal(p.screen(), false, why);
    p.answers();
    assert.equal((await (await asked).json()).from, 'service', why);
  }
  const plain = open({ told: { 'next.welcome': 'done', 'next.unit': 'mm' } });          // (how the page looks is the page's own)
  await soon();
  assert.equal(plain.screen(), false);
});

test('a phone that is busy with its scripts hears of its store late, and shows the first picture all the same', async () => {
  for (const [late, waits] of [[6, false], [200, true]]) {          // (200: a store that does not answer)
    const p = open({ late }), got = listen(p);
    await soon(150);
    assert.deepEqual([got.length, p.screen()], waits ? [0, true] : [1, false], `after ${late} timers`);
  }
});

test('when Python does not start it is said as before, over the picture', async () => {
  const p = open(), got = listen(p);
  await soon(); p.stands(); await soon();
  p.g.worker.onmessage({ data: { failed: 'no WebAssembly' } });
  await assert.rejects(p.g.fetch('/api/cmd', { method: 'POST', body: '{}' }));
  assert.equal(p.screen(), true);
  assert.match(p.overlay().style.background, /rgba/);
  assert.equal(got.length, 1);
});

test('the page starts with these answers alone', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'first-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const made = spawnSync('python3', ['-c', 'import sys, json, pathlib; sys.path.insert(0, sys.argv[2]); import build, first_answers; out = pathlib.Path(sys.argv[1]); (out / "bundle.json").write_text(json.dumps({"files": build.bundle_files()})); first_answers.make(out, {"bearing_seal_housing.dp"})', dir, folderOf('build.py')], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const f = JSON.parse(fs.readFileSync(path.join(dir, 'first/bearing_seal_housing.dp.json'))), missing = [];
  const server = http.createServer((q, r) => { const a = q.method === 'GET' && f.answers[q.url]; if (!a) missing.push(`${q.method} ${q.url}`); const [status, type, body] = a || [503, 'application/json', '{}']; r.writeHead(status, { 'Content-Type': type }); r.end(typeof body === 'string' ? body : Buffer.from(body.b64, 'base64')); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => { server.close(); setTimeout(() => process.exit(process.exitCode || 0), 300).unref(); });
  const p = await runPage({ base: `http://127.0.0.1:${server.address().port}` }), $ = (id) => document.getElementById(id);
  p.state(f.state);
  await p.wait(() => p.asked.some((q) => q.startsWith('GET /api/catalog/small?')) && $('prog-name').textContent === 'bearing_seal_housing');
  await soon(300);
  assert.deepEqual(missing, [], 'the page asks for something new at its start: add it to QUESTIONS in online-copy/first_answers.py');
  assert.ok(p.asked.length > 12, p.asked.join(', '));
  // the service comes with the same state: nothing is asked for again
  const n = p.asked.length;
  p.state({ ...f.state, t: 5 });
  await soon(200);
  assert.equal(p.asked.length, n, p.asked.slice(n).join(', '));
  dispatchEvent({ type: 'service-waits' });
  assert.equal($('msg').textContent, 'One moment, still loading');
  dispatchEvent({ type: 'service-here' });
  assert.notEqual($('msg').textContent, 'One moment, still loading');
  assert.deepEqual(p.errors.map(String), []);
});
test('the network goes while Python is on its way: the page stays, it is said, and all goes on when the network is back', async () => {
  const p = open(), got = listen(p), put = [], real = p.g.fetch;
  await soon(); p.stands(); await soon();
  // from now on nothing comes: what the worker is made of can't be fetched either
  const el = { style: {}, id: '', button: { onclick: null }, isConnected: false, setAttribute() {}, remove() { this.isConnected = false; }, querySelector() { return this.button; } };
  p.g.document.createElement = () => el;
  p.g.document.body.appendChild = (e) => { e.isConnected = true; put.push(e.id); };
  p.g.net(false);
  const first = p.g.worker;
  first.onerror({ message: '' });
  await soon(20);
  assert.deepEqual([put, el.isConnected, p.screen(), got.length], [['offline-lost'], true, false, 1]);
  assert.match(el.innerHTML, /no network.*What you see stays/);
  assert.equal((await real('/api/login')).status, 404, 'what is known is still answered');
  p.g.net(true);
  p.g.dispatchEvent(new Event('online'));
  await soon(20);
  assert.notEqual(p.g.worker, first, 'it is tried again');
  p.g.worker.onmessage({ data: { ready: true } });
  await soon(20);
  assert.equal(el.isConnected, false);
});
test('a file of the page and Python are both on their way when the network goes: that is said once, whichever is missed first', async () => {
  for (const pythonFirst of [true, false]) {
    const p = open(), up = new Set();
    await soon(); p.stands(); await soon();
    p.g.document.createElement = () => { const e = { style: {}, button: {}, setAttribute() {}, remove() { up.delete(e); }, querySelector() { return this.button; } }; return e; };
    p.g.document.body.appendChild = (e) => { up.add(e); };
    p.g.net(false);
    p.g.navigator.onLine = false;
    const python = async () => { p.g.worker.onerror({ message: '' }); await soon(20); }, file = () => p.g.dispatchEvent(new Event('page-missing'));
    if (pythonFirst) { await python(); assert.equal(up.size, 1); file(); } else { file(); await python(); }
    assert.deepEqual([up.size, /^There is no network/.test(p.msg.textContent)], [0, true], `Python ${pythonFirst ? 'first' : 'after it'}`);
    p.g.navigator.onLine = true;
    p.g.dispatchEvent(new Event('online'));
    assert.equal(p.said.filter((q) => q === 'reload').length, 1);
  }
});
test('a file of the page does not arrive because the network is gone: what is there stays, and the page is loaded again when the network is back', async () => {
  const p = open();
  await soon();
  p.g.navigator.onLine = false;
  p.g.dispatchEvent(new Event('page-missing'));
  assert.equal(p.said.includes('reload'), false);
  assert.match(p.msg.textContent, /^There is no network/);
  p.g.navigator.onLine = true;
  p.g.dispatchEvent(new Event('online'));
  assert.equal(p.said.filter((q) => q === 'reload').length, 1);
});
