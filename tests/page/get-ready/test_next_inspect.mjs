// "Measure it with the probe" on the page (page/get-ready/next_inspect.js), with stand-ins for the page and the machine: node --test test_next_inspect.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function', opt = { skip: !can && 'needs a newer node' };
const { document } = createPage();
Object.assign(globalThis, { document, addEventListener() {} });
const [M, { viewOf }, { createMeasure }] = can ? await Promise.all([import(`${S}page/get-ready/next_inspect.js`), import(`${S}planner/pockets/part_pockets.js`), import(`${S}page/part/next_measure.js`)]) : [{}, {}, {}];
const HOW = { over: 60, go: 30, fast: 10, slow: 2, down: 0.5 }, el = (t, cls = '', text = '') => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const res = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_pockets.json', import.meta.url))), wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const heights = () => { const v = viewOf(res, res.setups[0]); return { lo: [v.X0, v.Y0, -1.01], span: [v.nx * v.cx, v.ny * v.cy, 1.01], w: v.nx, h: v.ny, z: Float32Array.from(v.height, (q) => (q === -Infinity ? -1.01 : q)), bottom: -1.01 }; };

function page(inspect = {}, probe = {}) {
  const s = { can: true, in: true, stem: 1, busy: false, text: '', done: null, what: '', of: 0, rows: [], how: HOW, z: false, take: false, ...inspect }, p = { tool: 99, tip: 0.118, in: true, tested: true, on: false, pretend: false, ...probe };
  const at = { mm: false, pos: [0, 0, 1], idle: true, answer: true }, sent = [], told = [], asked = [], kept = {}, measured = [];
  const list = { cuts: [{ key: 'bore 1', kind: 'bore', title: 'BORE', tool: 5, size: [0.266] }] };
  const x = M.createInspect({ el, keep: { get: (k, d) => kept[k] ?? d, set: (k, v) => { kept[k] = v; } }, mm: () => at.mm, state: () => ({ inspect: s, probe: p, pos_work: at.pos, machine_metric: false }), idle: () => at.idle, stop: () => sent.push('stop'), version: () => 7, redraw() {}, dock() {},
    post: async (_u, q) => { sent.push(q); return { ok: true, message: 'fine' }; }, say: (t) => told.push(t), info: (t) => told.push(t), ask: async (t) => { asked.push(t); return at.answer; }, measured: (r) => measured.push(r), job: () => ({ res, setup: res.setups[0], map: heights(), boxes: [], sure: true, list }) });
  const button = (t, d = x.box()) => d.querySelectorAll('button').find((b) => t.test(b.textContent));
  /** the machine is done: these are the rows */
  const done = (what, rows, ok = true, text = 'measured') => { Object.assign(s, { what, of: 7, rows, done: { n: ((s.done || {}).n || 0) + 1, ok, text } }); x.onState(); };
  x.onState();
  return { x, s, p, at, sent, told, asked, kept, measured, button, done, text: () => x.box().textContent };
}

test('nothing is shown before it is asked for, and then one thing after the other', opt, () => {
  const a = page({ stem: 0 }, { in: false, tested: false });
  assert.equal(a.x.box(), null);
  a.x.open();
  assert.match(a.text(), /chips off\. Put the probe in the spindle/);
  a.p.in = true;
  assert.match(a.text(), /Touch the tip with a finger/);
  a.p.tested = true;
  assert.match(a.text(), /How far does the thin stem reach/);
  assert.equal(a.x.face().off, true);
  a.s.stem = 1;
  assert.match(a.text(), /Length, X 8 in/);
  assert.match(page({ can: false }).x.can() ? '' : 'none', /none/);
});
test('sizes are proposed, one is taken away, and what is sent is only what is ticked', opt, async () => {
  const a = page();
  a.x.open();
  const d = a.x.box(), boxes = d.querySelectorAll('input').filter((q) => q.type === 'checkbox'), on = boxes.filter((q) => q.checked);
  assert.ok(on.length > 2 && on.length <= 8 && boxes.length > on.length);
  assert.match(d.textContent, /about \d+ min/);
  assert.match(d.textContent, /Not measured: \d/);
  on[0].checked = false;
  on[0].onchange();
  // far from its first place: up and across first, after a question
  assert.equal(a.x.face().text, 'Hold: the tip goes over it');
  await a.x.face().start();
  await wait(5);
  assert.match(a.asked[0], /straight up first/);
  const there = a.sent.at(-1);
  assert.equal(there.do, 'there');
  a.at.pos = [there.first.x + 0.1, there.first.y, 0.4];
  assert.equal(a.x.face().text, `Hold to measure ${on.length - 1} sizes`);
  await a.x.face().start();
  const q = a.sent.at(-1);
  assert.deepEqual([q.do, q.what, q.items.length, q.version], ['start', 'part', on.length - 1, 7]);
  a.s.busy = true;
  assert.deepEqual([a.x.face().kind, a.x.face().text], ['stop', 'Stop']);
  a.s.busy = false; a.at.idle = false;
  assert.equal(a.x.face().off, true);
});
test('the table: wanted, measured, off by, good or not by the tolerance that is typed; and on to the cutters and the run log', opt, async () => {
  const a = page();
  a.x.open();
  a.x.box();
  const label = a.x.box().querySelectorAll('label').find((l) => /Hole 0\.266/.test(l.textContent));
  assert.ok(label);
  a.done('part', [{ id: 'top', z: 1 }, { id: 'm1', got: 0.262, at: [1.5, 1.5] }]);
  const t = () => a.x.box().querySelectorAll('tr').map((r) => r.children.map((c) => c.textContent));
  assert.deepEqual(t(), [['', 'Wanted', 'Measured', 'Off by', ''], ['Hole X1.5 Y1.5', '0.2660', '0.2620', '\u22120.0040', 'good']]);
  const field = a.x.box().querySelectorAll('input').at(-1);
  field.value = '0.002';
  field.oninput({ target: field });
  assert.equal(t()[1].at(-1), 'not good');
  await wait(750);
  assert.equal(a.kept['good-within'], '0.002');
  a.x.box();
  const note = a.sent.filter((q) => q.do === 'note').at(-1);
  assert.deepEqual(note.rows.map((r) => [r.what, +r.off.toFixed(4), r.good]), [['Hole 0.266 in', -0.004, false]]);
  const n = a.sent.length;
  a.x.box();
  assert.equal(a.sent.length, n, 'the line is written once');
  a.button(/Put the cutters right/).onclick();
  assert.deepEqual(a.measured[0].map((r) => [r.tool, +r.got.toFixed(4)]), [[5, 0.262]]);
  assert.equal(a.x.on, false);
});
test('rows of another program are not shown, and what went wrong is said', opt, () => {
  const a = page({ what: 'part', of: 3, rows: [{ id: 'm1', got: 0.2, at: [0, 0] }] });
  a.x.open();
  assert.equal(a.x.box().querySelector('table'), null);
  a.done('part', [], false, 'Stopped. Nothing was changed.');
  assert.match(a.text(), /Stopped\. Nothing was changed/);
});
test('a piece that was clamped anew: found, compared, taken or left', opt, async () => {
  const piece = { min: [0, 0, -1.5], max: [4, 2, 0], exact: (_a, v) => v, solid: (x, y, z) => x >= 0 && y >= 0 && z >= -1.5 && x <= 4 && y <= 2 && z <= 0 }, came = [];
  const a = page();
  a.x.find(piece, { boxes: [] }, (f) => came.push(f));
  assert.match(a.text(), /Find it with the probe.*It touches the top, the (left|back)/);
  await a.x.face().start();
  await wait(5);
  const o = a.sent.at(-1);
  assert.deepEqual([o.do, o.what], ['there', 'piece']);
  const rows = (dx) => o.items.map((q) => ({ id: q.id, at: null, got: q.touches[0].to + (q.touches[0].axis === 'X' ? dx : 0) }));
  a.s.take = true;
  a.done('piece', rows(0.004));
  assert.match(a.text(), /0\.004 in off in X, to the right: take the measured one\?/);
  a.button(/Take the measured one/).onclick();
  await wait(5);
  const t = a.sent.at(-1);
  assert.deepEqual([t.do, +t.axes.X.toFixed(5), t.axes.Y], ['take', 0.004, 0]);
  assert.deepEqual([came.length, came[0].taken, came[0].say, a.x.on], [1, true, 'take', false]);
  a.x.find(piece, {}, (f) => came.push(f));
  a.x.box();
  a.done('piece', rows(0.2));
  assert.match(a.text(), /0\.2 in off in X, to the right: is it seated\?/);
  a.button(/Leave the computed one/).onclick();
  assert.equal(came[1].taken, false);
});
test('the tip\'s true width, on something of a known size', opt, async () => {
  const a = page();
  a.x.open();
  a.button(/true width/).onclick();
  assert.match(a.text(), /ring, a bore or a block whose size is known/);
  assert.equal(a.x.face().off, true);
  const f = a.x.box().querySelectorAll('input').at(-1);
  f.value = '0.7512';
  f.oninput({ target: f });
  await a.x.face().start();
  assert.deepEqual([a.sent.at(-1).do, a.sent.at(-1).in, a.sent.at(-1).size], ['tip', 'hole', 0.7512]);
  a.done('tip', [{ id: 'tip', got: 0.1172 }], true, 'kept');
  assert.match(a.text(), /Length, X/);
});
test('"Measured, and it is a little off" takes what the probe has measured', opt, async () => {
  const box = el('div'), posted = [], prog = { title: 'A', version: 1 };
  const part = { title: 'A', known: async () => {}, own: null, cuts: { cuts: [{ key: 'bore 1', kind: 'bore', tool: 5 }] }, made: null, newTools: async () => {} };
  const m = createMeasure(box, { el, part, sizes: { again: async (k) => posted.push(k) }, program: () => prog, mm: () => false, tools: () => ({ units: 'inch', tools: [{ tool: 5, diameter: 0.25, pocket: 5, z_offset: 0, comment: 'end mill' }] }), toolName: () => 'end mill', took() {}, settled: async () => {}, plate: () => [], info() {}, idle: () => true, covered: () => false, post: async (_u, q) => { posted.push(q); return { ok: true }; } });
  await m.load();
  assert.equal(box.hidden, true);
  m.take([{ what: 'Hole 0.5 in', want: 0.5, got: 0.496, tool: 5, keys: ['bore 1'], outside: false }]);
  assert.equal(box.hidden, false);
  assert.match(box.textContent, /T5, end mill, cuts as if it were 0\.2460 in, not 0\.2500/);
  box.querySelectorAll('button').find((b) => /Make it again/.test(b.textContent)).onclick();
  await wait(10);
  assert.deepEqual([posted[0].diameter, posted[1]], [0.246, { 'bore 1': 5 }]);
});
