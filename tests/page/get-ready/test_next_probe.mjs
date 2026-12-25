// zero with a touch probe on the page (page/get-ready/next_probe.js), with stand-ins for the page and the machine: node --test test_next_probe.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function', opt = { skip: !can && 'needs a newer node' };
const { document } = createPage();
Object.assign(globalThis, { document, addEventListener() {} });
const M = can ? await import(`${S}page/get-ready/next_probe.js`) : {};
const HOW = { fast: 10, slow: 2, go: 30, back: 0.05, look: 0.5, inset: 0.5, clear: 0.25, lift: 0.2, down: 0.2, higher: 0.03 };
const corner = { min: [0, 0, -1], max: [3, 2, 0] }, middle = { min: [-1.5, -1, -1], max: [1.5, 1, 0] };
const inch = (v) => `${+v.toFixed(3)} in`;

test('the numbers that are said are those of the service', opt, () => {
  const py = ['../../../server/measuring/touch_moves.py', '../../../server/measuring/touch_probe.py'].map((n) => fs.readFileSync(new URL(n, import.meta.url), 'utf8')).join('\n'), [, f, s, g] = /^FAST, SLOW, GO = ([\d.]+), ([\d.]+), ([\d.]+)/m.exec(py), one = (n) => Number(new RegExp(`^${n} = ([\\d.]+)`, 'm').exec(py)[1]);
  assert.deepEqual({ fast: +f, slow: +s, go: +g, back: one('BACK'), look: one('LOOK'), inset: one('INSET'), clear: one('CLEAR'), lift: one('LIFT'), down: one('DOWN'), higher: Number(/^HIGHER, UPRIGHT = ([\d.]+)/m.exec(py)[1]) }, HOW);
  assert.match(py, /down = max\(down, self\.r \+ 0\.04\)/);              // as beside() counts
  assert.match(py, /out = INSET \+ self\.r \+ CLEAR/);
  assert.match(py, /out = \{a: w \/ 2 \+ self\.r \+ CLEAR/);
  assert.match(py, /reach = room \+ CLEAR/);
});
test('what is offered first follows the zero of the program', opt, () => {
  assert.deepEqual(M.suggest(corner), { kind: 'corner', corner: ['left', 'front'] });
  assert.deepEqual(M.suggest({ min: [-3, -2, -1], max: [0, 0, 0] }), { kind: 'corner', corner: ['right', 'back'] });
  assert.equal(M.suggest(middle).kind, 'middle');
  assert.deepEqual(M.suggest({ min: [-1.5, 0, -1], max: [1.5, 2, 0] }), { kind: 'middle', axes: 'X', corner: ['left', 'front'], side: 'front' });
  assert.equal(M.suggest({ min: [-1, -0.7, -1], max: [2, 1.3, 0] }).kind, 'hole');
  assert.equal(M.suggest(null).kind, 'hole');
  // a block that is a bit bigger than the part, all round
  assert.deepEqual(M.suggest({ min: [-0.1, -0.1, -1], max: [3.1, 2.1, 0.05] }), { kind: 'corner', corner: ['left', 'front'] });
  assert.deepEqual(M.suggest({ min: [-3.1, -0.1, -1], max: [0.1, 2.1, 0] }), { kind: 'corner', corner: ['right', 'front'] });
});
test('with X or Y set, what finds the other one is offered', opt, () => {
  assert.deepEqual(M.suggest({ min: [-1.5, 0, -1], max: [1.5, 2, 0] }, 'X'), { kind: 'edge', side: 'front', corner: ['left', 'front'] });
  assert.deepEqual(M.suggest({ min: [-1.5, 0, -1], max: [1.5, 2, 0] }, 'YZ'), { kind: 'middle', axes: 'X', corner: ['left', 'front'] });
  assert.deepEqual(M.suggest({ min: [-3, -2, -1], max: [0, 0, 0] }, 'Y'), { kind: 'edge', side: 'right', corner: ['right', 'back'] });
  assert.equal(M.suggest(middle, 'X').axes, 'Y');
  assert.equal(M.suggest(corner, 'Z').kind, 'corner');
  const a = page({ at: { block: { min: [-1.5, 0, -1], max: [1.5, 2, 0] } } });
  assert.equal(a.d.querySelector('.on').textContent, 'Middle');
  a.at.set = 'X';
  assert.deepEqual(a.again().querySelectorAll('.on').map((b) => b.textContent), ['One side', 'Front']);
});
test('before it moves it says where the tip has to stand, how far it goes and which way', opt, () => {
  const say = (q, block = corner) => M.words({ down: 0.2, ...q }, HOW, 0.25, inch, block).join(' ');
  assert.match(say({ kind: 'top' }), /at most 0\.5 in above its top\. It goes straight down until it touches, at most 0\.5 in/);
  assert.match(say({ kind: 'edge', side: 'left' }), /Beside the left .* its end 0\.195 in or more below the top\. It goes right until it touches, at most 0\.5 in, touches once more 0\.03 in higher/);
  assert.match(say({ kind: 'hole', dia: 1 }), /its end 0\.165 in or more below the hole's edge/);
  assert.match(say({ kind: 'corner', corner: ['right', 'front'] }), /front right corner, at most 0\.5 in inside both sides.* 0\.875 in out to the right, 0\.2 in down/);
  assert.doesNotMatch(say({ kind: 'corner', corner: ['left', 'front'] }), /stem/);
  assert.match(say({ kind: 'corner', corner: ['left', 'front'], down: 0.9 }), /stem must be longer than 0\.9 in/);
  assert.match(say({ kind: 'middle', axes: 'XY' }), /1\.875 in to the left and to the right, then 1\.375 in to the front and to the back/);
  assert.match(say({ kind: 'middle', axes: 'Y' }), /goes 1\.375 in to the front/);
  assert.match(say({ kind: 'hole', dia: 1 }), /at most 0\.625 in each way/);
  assert.equal(M.beside(0.05, 0.25), 0.165);                              // the ball's middle has to be below the edge
});
test('how high the top is: in the program, not where it can\'t be known', opt, () => {
  assert.equal(M.topOf({ min: [0, 0, -1], max: [1, 1, 0.05] }, false), 0.05);
  assert.equal(M.topOf({ min: [0, 0, -1], max: [1, 1, 0], estimated: true }, false), 0);
  assert.equal(M.topOf({ min: [0, 0, 0], max: [1, 1, 1], estimated: true }, false), null);        // zero at the bottom of a block that is only guessed
  assert.equal(M.topOf(corner, true), null);
  assert.equal(M.topOf(null, false), null);
  const a = page({ at: { block: { min: [0, 0, -1], max: [3, 2, 0.05] } } });
  assert.match(a.d.textContent, /the top, before any cut, is Z 0\.05 in/);
  a.button(/^Top$/).click();
  assert.match(a.d.textContent, /In this program the top, before any cut, is Z 0\.05 in\./);
});
test('every find has its picture, drawn with numbers', opt, () => {
  const all = [{ kind: 'top' }, ...['left', 'right', 'front', 'back'].map((side) => ({ kind: 'edge', side })), { kind: 'corner', corner: ['right', 'back'] }, { kind: 'middle', axes: 'X' }, { kind: 'middle', axes: 'XY' }, { kind: 'hole' }, { kind: 'boss' }];
  for (const q of all) { const t = M.picture(q); assert.match(t, /^<svg .*<\/svg>$/); assert.doesNotMatch(t, /NaN|undefined/, JSON.stringify(q)); }
});

/** the box in a page, with a machine that answers as the service does */
function page(more = {}) {
  const sent = [], said = [], zeroed = [], el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const s = { units: 'inch', probe: { can: true, tool: 99, tip: 0.25, in: true, on: false, tested: true, busy: false, text: '', done: null, ask: '', how: HOW, no_z: '', z: 'T1: length not known against the probe.' } };
  const at = { block: corner, mm: false, index: 0, set: '', idle: true, sawn: false, ...more.at };
  Object.assign(s.probe, more.probe);
  const kept = new Map([['probe', '1']]), box = M.createProbe({ el, keep: { get: (k, d) => kept.get(k) ?? d, set: (k, v) => kept.set(k, v) }, mm: () => at.mm, block: () => at.block, sawn: () => at.sawn, version: () => 7, index: () => at.index, state: () => s, idle: () => at.idle,
    post: async (_u, q) => { sent.push(q); return (more.answer && more.answer(q)) || { ok: true, message: '' }; }, say: (t) => said.push(t), info: (t) => said.push(t), ask: async () => true, stop: () => sent.push('stop'), set: () => at.set, zeroed: (a, n) => zeroed.push([a, n]) });
  const d = box();
  document.body.replaceChildren(d);
  box.onState();
  return { s, at, box, d, sent, said, zeroed, button: (t) => d.querySelectorAll('button').find((b) => t.test(b.textContent)), hold: () => d.querySelector('.hold-go'), field: (t) => d.querySelectorAll('label').find((q) => t.test(q.textContent)).querySelector('input'), again() { document.body.replaceChildren(box()); box.onState(); return document.body.firstElementChild; } };
}
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

test('without a machine it says so and offers nothing', opt, () => {
  const { d } = page({ probe: { can: false } });
  assert.match(d.textContent, /needs a machine/);
  assert.equal(d.querySelectorAll('button').length, 0);
});
test('a depth that can\'t be stands in the way only where it is asked for', opt, () => {
  const a = page();
  a.field(/Down beside/).type('5');
  assert.match(a.d.textContent, /Type how far down/);
  a.button(/^Top$/).click();
  assert.doesNotMatch(a.d.textContent, /Type how far down/);
  assert.ok(!a.hold().disabled);
});
test('"Change" can be left without a change, and says what a new tip means', opt, () => {
  const a = page();
  a.button(/^Change$/).click();
  assert.match(a.d.textContent, /After a new tip press "Keep it" too/);
  a.button(/Leave it as it was/).click();
  assert.ok(a.hold());
  assert.deepEqual(a.sent, []);
});
test('first the number and the tip, then the probe in, then the finger', opt, async () => {
  const a = page({ probe: { tool: 0, tip: 0, in: false, tested: false }, answer: (q) => (q.do === 'settings' && !q.sure ? { ok: false, message: 'T7 is something else in the tool table. Take a free number' } : null) });
  a.field(/Tool number/).type('7');
  a.field(/tip/).type('1/4');
  a.button(/Keep it/).click();
  await wait(5);
  assert.deepEqual(a.sent, [{ action: 'probe', do: 'settings', tool: 7, tip: 0.25 }, { action: 'probe', do: 'settings', tool: 7, tip: 0.25, sure: true }]);
  const b = page({ probe: { in: false, tested: false } });
  assert.equal(b.hold(), null);
  b.button(/T99, the probe, is in/).click();
  assert.deepEqual(b.sent, [{ action: 'probe', do: 'in' }]);
  const c = page({ probe: { tested: false } });
  assert.match(c.d.textContent, /Touch the tip with a finger/);
  assert.equal(c.hold(), null);
  c.s.probe.on = true;
  c.box.onState();
  assert.match(c.d.textContent, /touches/);
});
test('nothing starts on a tap; held, it asks for what is on the page; then the same button stops', opt, async () => {
  const a = page(), b = a.hold();
  assert.match(a.d.textContent, /simulation only/);
  b.click();
  b.fire('pointerdown');
  b.fire('pointerup');
  await wait(700);
  assert.deepEqual(a.sent, []);
  a.d.querySelector('.keep').querySelector('input').checked = true;
  a.d.querySelector('.keep').querySelector('input').fire('change');
  a.field(/Down beside/).type('0.3');
  a.hold().fire('pointerdown');
  await wait(700);
  assert.deepEqual(a.sent, [{ action: 'probe', do: 'start', kind: 'corner', corner: ['left', 'front'], down: 0.3, block: corner, z: true, mm: false, version: 7 }]);
  Object.assign(a.s.probe, { busy: true, text: 'To the left of the block' });
  a.box.onState();
  assert.equal(a.hold().textContent, 'Stop');
  assert.match(a.d.textContent, /To the left of the block/);
  a.hold().fire('pointerdown');
  assert.equal(a.sent.at(-1), 'stop');
});
test('what came of it: the zero of its axes, the sizes stay to be read; a failure sets nothing', opt, () => {
  const a = page({ probe: { done: { n: 4, ok: true, text: 'old', axes: 'X', index: 1 } } });
  assert.deepEqual(a.zeroed, []);                                         // it ended before this page was opened
  a.s.probe.done = { n: 5, ok: true, text: 'X and Y are set. Left to right: 3.01 in, 3 in planned.', axes: 'XY', index: 1 };
  a.box.onState();
  a.box.onState();
  assert.deepEqual(a.zeroed, [['XY', 1]]);
  assert.match(a.box.said(), /3\.01 in/);
  Object.assign(a.s.probe, { done: null, busy: true });                   // the next one runs
  a.box.onState();
  a.s.probe.busy = false;
  a.s.probe.done = { n: 6, ok: false, text: 'Nothing within 0.5 in. Nothing was changed.' };
  a.box.onState();
  assert.equal(a.zeroed.length, 1);
  assert.match(a.d.textContent, /Nothing was changed/);
  a.box.forget();
  assert.equal(a.box.said(), '');
});
test('another size than planned is asked about', opt, () => {
  const a = page({ probe: { ask: 'Left to right it measures 2.8 in, 3 in was planned.' } });
  assert.match(a.d.textContent, /2\.8 in.*Nothing is set yet/);
  assert.equal(a.hold(), null);
  a.button(/set it/).click();
  a.button(/Leave the zero/).click();
  assert.deepEqual(a.sent.map((q) => q.do), ['take', 'drop']);
});
test('what can\'t be: no sides without a size, no Z without lengths, no hole without its width, nothing while the probe is on', opt, () => {
  const names = (d) => d.querySelector('.seg').querySelectorAll('button').map((b) => b.textContent);
  assert.deepEqual(names(page({ at: { block: null } }).d), ['Hole', 'Round boss']);
  assert.deepEqual(names(page({ at: { sawn: true } }).d), ['Hole', 'Round boss']);
  assert.deepEqual(names(page({ at: { block: { ...corner, estimated: true } } }).d), ['Top', 'Hole', 'Round boss']);
  assert.match(page({ at: { block: { ...corner, estimated: true }, set: 'XY' } }).d.textContent, /taken for Z zero/);
  assert.equal(page({ at: { sawn: true }, probe: {} }).d.querySelector('.keep'), null);
  assert.deepEqual([true, false].map((good) => page({ probe: { z_good: good } }).d.querySelector('.keep').querySelector('input').checked), [true, false]);
  const a = page({ probe: { no_z: 'This program uses no tool lengths: set Z with the cutter itself.' } });
  assert.equal(a.d.querySelector('.keep'), null);
  assert.equal(a.hold().disabled, false);
  a.button(/^Top$/).click();
  assert.equal(a.hold().disabled, true);
  assert.match(a.d.textContent, /no tool lengths/);
  a.button(/^Hole$/).click();
  assert.equal(a.hold().disabled, true);
  a.field(/How wide/).type('1.25');
  assert.equal(a.hold().disabled, false);
  assert.match(a.d.textContent, /at most 0\.75 in each way/);
  a.s.probe.on = true;
  a.box.onState();
  assert.equal(a.hold().disabled, true);
  a.s.probe.on = false;
  a.at.idle = false;
  a.box.onState();
  assert.equal(a.hold().disabled, true);
});
test('in the simulator: a pretend finger, and a pretend block for what is chosen', opt, async () => {
  const a = page({ probe: { pretend: true, tested: false } });
  a.button(/A finger touches it/).click();
  const b = page({ probe: { pretend: true } });
  b.button(/pretend block/).click();
  await wait(5);
  assert.deepEqual([a.sent, b.sent[0].do, b.sent[0].corner], [[{ action: 'probe', do: 'finger' }], 'block', ['left', 'front']]);
  assert.equal(page().button(/pretend/), undefined);
});
test('in millimetres, and for a second vise', opt, async () => {
  const a = page({ at: { mm: true, index: 2, set: 'XY' } });
  assert.match(a.d.textContent, /tip 6\.35 mm/);
  assert.match(a.d.textContent, /straight down until it touches, at most 12\.7 mm/);           // X and Y are set: Z is what is left
  a.button(/^Corner$/).click();
  assert.equal(a.field(/Down beside, mm/).value, '5.08');
  a.at.mm = false;                                                        // another program, in inches
  a.again();
  assert.equal(document.body.querySelectorAll('label').find((q) => /Down beside, in/.test(q.textContent)).querySelector('input').value, '0.2');
  a.at.mm = true;
  a.again();
  document.body.querySelectorAll('button').find((b) => b.textContent === 'Top').click();
  document.body.querySelector('.hold-go').fire('pointerdown');
  await wait(700);
  assert.deepEqual([a.sent[0].kind, a.sent[0].index, a.sent[0].mm], ['top', 2, true]);
  a.s.probe.done = { n: 1, ok: true, text: 'Z is set.', axes: 'Z', index: 2 };
  a.box.onState();
  assert.deepEqual(a.zeroed, [['Z', 2]]);
});
