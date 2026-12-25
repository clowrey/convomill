// "Check the machine" on the page (page/get-ready/next_check.js), with stand-ins for the page and the machine: node --test test_next_check.mjs
import { folderOf } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function', opt = { skip: !can && 'needs a newer node' };
const { document } = createPage();
const away = [];
Object.assign(globalThis, { document, addEventListener: (n, f) => { if (n === 'blur') away.push(f); } });
const M = can ? await import(`${S}page/get-ready/next_check.js`) : {};
// the checks are the service's own
const said = JSON.parse(execFileSync('python3', ['-B', '-c', 'import sys, json; sys.path.insert(0, sys.argv[1]); import folders; folders.import_all(); import check_machine as c; print(json.dumps({"checks": c.CHECKS, "hows": c.HOWS}))', folderOf('folders.py')], { encoding: 'utf8' }));
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const RESULT = { id: 7, when: '2026-03-02', kind: 'lost', axis: 'X', how: 'indicator', value: 0.004, off: 0.0003, good: 'bad', text: 'X loses 0.0040 in when it turns round.', said: '0.0040 in', do: ['Put it right first'], more: ['Each time'],
  change: [{ file: 'mill.ini', path: '/x/mill.ini', section: '[JOINT_0]', what: 'BACKLASH', old: '0', new: '0.0040', why: 'What it measured' }] };
const STEP = { kind: 'lost', opts: { axis: 'X', how: 'indicator' }, i: 2, of: 10, moved: false, bad: '', say: 'Round 1', note: '', zero: '', hold: 'Hold: it comes', then: '', pic: '', ask: [{ key: 'r', label: 'How far is the hand from 0, and which way?', type: 'reading' }], jog: false };

async function page(more = {}, at = {}) {
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const box = document.createElement('div'), sent = [], told = [], printed = [];
  const data = { ...said, can: true, why_not: '', machine: 'Old mill', file: 'mill.ini', start: {}, probe: 0, run: null, last: null, results: [], n: 1, ...more }, s = { check: { busy: false, text: '', n: 1, fed: null }, probe: {} };
  const now = { mm: false, may: true, idle: true, ...at };
  document.body.replaceChildren(box);
  const c = M.createCheck(box, { el, mm: () => now.mm, state: () => s, idle: () => now.idle, may: () => now.may, post: async (_u, q) => { sent.push(q); return now.answer ? now.answer(q) : { ok: true, message: '' }; }, get: async () => data,
    say: (t) => told.push(t), info: (t) => told.push(t), ask: async () => true, print: (h) => printed.push(h), save() {}, made: () => sent.push('made'), placeJog() {} });
  c.show();
  await wait(5);
  return { c, box, data, s, now, sent, told, printed, button: (t) => box.querySelectorAll('button').find((b) => t.test(b.textContent)), open: (t) => box.querySelectorAll('summary').find((b) => t.test(b.textContent)).click(), field: (t) => box.querySelectorAll('label').find((q) => t.test(q.textContent)).querySelector('input'), async news() { s.check.n += 1; data.n = s.check.n; c.onState(s); await wait(5); } };
}

test('without a machine it says so and offers nothing to press', opt, async () => {
  const a = await page({ can: false, why_not: 'This needs a machine: LinuxCNC has to be behind this page.' });
  assert.match(a.box.textContent, /needs a machine/);
  a.open(/Lost motion/);
  assert.match(a.box.textContent, /You need: A dial indicator/);
  assert.equal(a.button(/Start/), undefined);
  const b = await page({ results: [RESULT] }, { may: false });
  b.open(/Lost motion/);
  assert.match(b.box.textContent, /log in/);
  assert.equal(b.button(/Start|Remove/), undefined);
  assert.match(b.box.textContent, /0\.0040 in/);
});
test('each check is offered in its order, with its fields in the operator\'s units', opt, async () => {
  const a = await page();
  assert.deepEqual(a.box.querySelectorAll('summary').map((q) => q.textContent), said.checks.map((c) => c.name));
  a.open(/Lost motion/);
  assert.equal(a.button(/Touch probe/), undefined);                       // (none is set up)
  a.button(/^Y$/).click();
  a.button(/^Y−$/).click();
  a.button(/Start/).click();
  await wait(5);
  assert.deepEqual(a.sent[0], { mm: false, do: 'begin', kind: 'lost', opts: { how: 'indicator', axis: 'Y', push: '-', past: 0.04, times: 4 } });
  const b = await page({ probe: 99 }, { mm: true });
  b.open(/as far as it says/);
  assert.equal(b.field(/Length of the block, mm/).value, '75');
  b.field(/Length of the block, mm/).type('50.8');
  b.button(/Start/).click();
  await wait(5);
  assert.ok(Math.abs(b.sent[0].opts.length - 2) < 1e-9);
  b.button(/Touch probe/).click();
  b.button(/Start/).click();
  await wait(5);
  assert.equal(b.sent[1].opts.how, 'probe');
  // the readout goes over to inches: what was typed in mm is gone
  b.now.mm = false;
  b.c.onState(b.s);
  await wait(5);
  assert.equal(b.field(/Length of the block, in/).value, '3');
});
test('the spindle asks for its tick, and for the low gear only with two gears', opt, async () => {
  const a = await page({ start: { spindle: { s1: 750, s2: 1870, s3: 3180 } } });
  a.open(/spindle turn/);
  assert.equal(a.field(/Middle, rpm/).value, '1870');
  assert.doesNotMatch(a.box.textContent, /Low gear, slow/);
  a.button(/High and low/).click();
  assert.match(a.box.textContent, /Low gear, slow/);
  a.button(/Start/).click();
  await wait(5);
  assert.equal(a.sent[0].opts.clear, false);
});
test('it moves while the button is held, and only then', opt, async () => {
  const a = await page({ run: { ...STEP } }), b = a.box.querySelector('.hold-go');
  b.click();
  b.fire('pointerdown');
  await wait(60);
  b.fire('pointerup');                                                    // a tap
  await wait(300);
  assert.deepEqual(a.sent, []);
  b.fire('pointerdown');
  await wait(650);
  assert.equal(a.sent[0].do, 'go');
  const beats = a.sent.filter((q) => q.do === 'hold').length;
  assert.ok(beats >= 3, `${beats} words in 0.4 s`);
  b.fire('pointerup');
  await wait(5);
  const n = a.sent.length;
  assert.equal(a.sent.at(-1).do, 'let');
  await wait(300);
  assert.equal(a.sent.length, n);
  // the window is left, the pointer slides off, the page goes to another view: each lets go
  for (const leave of [() => away.at(-1)(), () => b.fire('pointerleave'), () => a.c.hide()]) {
    b.fire('pointerdown');
    await wait(400);
    leave();
    await wait(5);
    assert.equal(a.sent.at(-1).do, 'let');
  }
});
test('let go before the answer came: that is said once more; refused: nothing goes on', opt, async () => {
  const a = await page({ run: { ...STEP } }, { answer: async (q) => { if (q.do === 'go') await wait(80); return { ok: true }; } }), b = a.box.querySelector('.hold-go');
  b.fire('pointerdown');
  await wait(270);
  b.fire('pointerup');
  await wait(150);
  assert.deepEqual(a.sent.map((q) => q.do), ['go', 'let', 'let']);
  const c = await page({ run: { ...STEP } }, { answer: async () => ({ ok: false, message: 'The spindle turns: stop it first' }) });
  c.box.querySelector('.hold-go').fire('pointerdown');
  await wait(450);
  assert.ok(!c.sent.some((q) => q.do === 'hold'));
  assert.match(c.told[0], /spindle turns/);
  const d = await page({ run: { ...STEP } }, { idle: false });
  d.box.querySelector('.hold-go').fire('pointerdown');
  await wait(300);
  assert.deepEqual(d.sent, []);
});
test('what was read goes with its way, and in inches', opt, async () => {
  const a = await page({ run: { ...STEP, moved: true } }, { mm: true }), next = () => a.box.querySelector('form').fire('submit');
  a.field(/from 0/).type('0.0508');
  next();
  assert.match(a.told[0], /more than at 0, or less/);
  a.button(/^Less$/).click();
  next();
  await wait(5);
  assert.equal(a.sent[0].do, 'type');
  assert.ok(Math.abs(a.sent[0].values.r + 0.002) < 1e-12);
  const b = await page({ run: { ...STEP, moved: true } });
  b.field(/from 0/).type('0');
  b.box.querySelector('form').fire('submit');
  await wait(5);
  assert.deepEqual(b.sent[0].values, { r: 0 });
  // before it moved there is nothing to type
  const c = await page({ run: { ...STEP } });
  assert.equal(c.box.querySelector('form'), null);
});
test('the result says what to change, that nobody else does it, and can be printed', opt, async () => {
  const a = await page({ results: [RESULT, { ...RESULT, id: 3, when: '2025-02-01', said: '0.0021 in', text: '<b>old</b>' }] });
  assert.equal(a.button(/Back to the list/), undefined);
  a.data.last = RESULT;
  await a.news();
  assert.match(a.box.textContent, /\[JOINT_0\] BACKLASH = 0\.0040 instead of 0, in mill\.ini/);
  assert.match(a.box.textContent, /console does not change this file/);
  a.button(/Back to the list/).click();
  assert.match(a.box.textContent, /2025-02-01: 0\.0021 in/);
  a.button(/Print the record/).click();
  const h = a.printed[0];
  for (const t of [/Old mill/, /To set: \[JOINT_0\] BACKLASH = 0\.0040/, /2025-02-01: 0\.0021 in/, /Not checked yet: The same place again/]) assert.match(h, t);
  assert.doesNotMatch(M.recordHtml({ ...a.data, results: [{ ...RESULT, text: '<b>old</b>' }] }, 'today'), /<b>old/);
});
test('with the probe: first in the spindle, then the finger', opt, async () => {
  const a = await page({ probe: 99, run: { ...STEP, opts: { axis: 'X', how: 'probe' }, ask: [], jog: true } });
  assert.equal(a.box.querySelector('.hold-go'), null);
  assert.match(a.box.textContent, /in the spindle and connect it/);
  Object.assign(a.s.probe, { in: true, tested: false, on: true });
  a.c.onState(a.s);
  assert.match(a.box.textContent, /finger.*touches/);
  Object.assign(a.s.probe, { tested: true, on: false });
  a.c.onState(a.s);
  assert.ok(a.box.querySelector('.hold-go'));
  assert.ok(a.box.querySelector('[data-check-jog]'));
});
test('every check has its picture, drawn with numbers', opt, () => {
  for (const c of said.checks) for (const h of c.hows) { const t = M.picture(c.kind, h); assert.match(t, /^<svg .*<\/svg>$/); assert.doesNotMatch(t, /NaN|undefined/, c.kind); }
});
