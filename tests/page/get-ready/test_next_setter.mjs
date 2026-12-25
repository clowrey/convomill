// a tool's length on a tool setter, on the page (page/get-ready/next_setter.js), with stand-ins for the page and the machine: node --test test_next_setter.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function', opt = { skip: !can && 'needs a newer node' };
const { document } = createPage();
Object.assign(globalThis, { document, addEventListener() {} });
const M = can ? await import(`${S}page/get-ready/next_setter.js`) : {};
const HOW = { over: 60, go: 30, fast: 10, slow: 2, look: 0.5, near: 0.3, back: 0.05, looked: 0.3 }, inch = (v) => `${+v.toFixed(3)} in`;
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const say = (q) => M.words({ name: 'T7', what: 'length', kind: 'fixed', fresh: true, side: 'left', high: null, ...q }, HOW, inch).join(' ');

/** a page round it: at is what the test changes, sent what went to the service */
function page(setter = {}, more = {}) {
  const el = (t, cls = '', text = '') => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const at = { mm: false, tool: 1, known: [1], wants: [2, 3], holders: true, from: false, version: 5, high: { z: 0.4, what: 'the clamps' }, plate: 0, top: 0, idle: true, answer: true, ...more };
  const s = { can: true, kind: 'fixed', d: 0.75, thick: 0, side: 'right', limit: 0.005, placed: true, fresh: true, how: HOW, on: false, tested: true, busy: false, text: '', done: null, ask: '', tied: true,
    tools: { 1: { how: 'mid', next: 'all', above: 5, tip: 4, ties: true }, 2: { how: 'mid', next: 'up' }, 3: { how: 'side', next: 'down' }, 9: { how: 'hand', next: 'hand', why: 'may have a pilot below its edges' } }, ...setter };
  const sent = [], told = [], asked = [], kept = {}, zeroed = [];
  let drawn = 0;
  const setterBox = M.createSetter({ el, keep: { get: (k, d) => kept[k] ?? d, set: (k, v) => { kept[k] = v; } }, mm: () => at.mm, state: () => ({ setter: s, tool: at.tool }), idle: () => at.idle, stop: () => sent.push('stop'), version: () => at.version,
    post: async (_u, q) => { sent.push(q); return { ok: at.ok !== false, message: 'no' }; }, say: (t) => told.push(t), info: (t) => told.push(t), ask: async (t) => { asked.push(t); return at.answer; }, redraw: () => { drawn += 1; }, dock() {},
    knows: (n) => at.known.includes(n), wants: () => at.wants, holders: () => at.holders, from: () => at.from, at: () => at.plate, top: () => at.top, high: () => at.high, zeroed: (...a) => zeroed.push(a), hold: async () => { sent.push('holders'); return true; } });
  const button = (root, t) => root.querySelectorAll('button').find((b) => t.test(b.textContent));
  return { x: setterBox, s, at, sent, told, asked, zeroed, button, get drawn() { return drawn; } };
}
const step = (n, done = false) => ({ id: `length${n}`, tool: n, done, tell: 'by hand', put: `Put in T${n}.`, act: ['T touches'], also: ['x'] });

test('the numbers that are said are those of the service', opt, () => {
  const py = ['../../../server/measuring/touch_moves.py', '../../../server/measuring/tool_setter.py'].map((n) => fs.readFileSync(new URL(n, import.meta.url), 'utf8')).join('\n'), one = (n) => Number(new RegExp(`^${n} = ([\\d.]+)`, 'm').exec(py)[1]), [, f, s, g] = /^FAST, SLOW, GO = ([\d.]+), ([\d.]+), ([\d.]+)/m.exec(py);
  assert.deepEqual({ over: one('OVER'), go: +g, fast: +f, slow: +s, look: one('LOOK'), near: one('NEAR'), back: one('BACK'), looked: one('LOOKED') }, HOW);
});
test('before it moves it says what will move, and what to look at', opt, () => {
  assert.match(say({ way: 'up' }), /^T7 goes straight up, to the top/);
  assert.match(say({ way: 'over' }), /higher than the setter, the vise, the clamps and the block\?.*first left or right, then to the front or the back\.$/);
  assert.match(say({ way: 'over', wide: true }), /stops at the left of it, with its rim over the setter/);
  assert.match(say({ way: 'down' }), /^Jog T7 down until its point is less than 0\.5 in above the setter\. It goes down until it touches, at most 0\.5 in/);
  assert.match(say({ way: 'down', fresh: false }), /homed since\. Does T7 stand over the middle/);
  assert.match(say({ way: 'down', wide: true }), /Turn it by hand until one of its teeth is over the setter/);
  assert.doesNotMatch(say({ way: 'down', above: 3 }), /Jog/);
  assert.match(say({ way: 'all', above: 6.2, tip: 3.5, high: { z: 0.4, what: 'the clamps' } }), /6\.2 in above the setter, and 3\.1 in above the clamps, if it sticks out as before\. Does anything stand higher/);
  assert.match(say({ way: 'all', above: 6.2, high: { z: 0, what: 'the block' } }), /6\.2 in above the setter, if it/);
  assert.match(say({ way: 'down', kind: 'plate' }), /^Put the plate on the surface, at the height below, and jog T7 over it/);
  for (const q of [{ way: 'up' }, { way: 'over', wide: true }, { way: 'down' }, { way: 'all', above: 1 }, { way: 'down', kind: 'plate', what: 'zero' }]) assert.doesNotMatch(say(q), /undefined|NaN/);
});
test('a tool is measured on the setter when that is possible, and by hand otherwise', opt, () => {
  const a = page(), it = a.x.step(step(2), 2);
  assert.equal(it.tell, 'Put in T2.');
  assert.equal(it.hold().text, 'Hold: T2 goes up');
  it.also[1]();
  assert.equal(a.x.step(step(2), 2).tell, 'by hand');
  a.button(a.x.about(2), /On the setter after all/).click();
  assert.equal(a.x.step(step(2), 2).tell, 'Put in T2.');
  assert.equal(a.x.step(step(9), 9).tell, 'by hand');
  assert.match(a.x.about(9).textContent, /T9 may have a pilot below its edges: measure it by hand/);
  assert.equal(a.x.step(step(2, true), 2).tell, 'by hand');                      // done already
  for (const q of [{ can: false }, { kind: '' }, { placed: false }, { tied: false }]) assert.equal(page(q).x.step(step(2), 2).tell, 'by hand', JSON.stringify(q));
  assert.match(page({ tied: false }).x.about(2).textContent, /Measure T2 by hand this time/);
  assert.match(page({ can: false }).x.about(2).textContent, /This needs a machine/);
  assert.equal(page({ kind: 'plate', tied: false, thick: 0.5 }).x.step(step(2), 2).tell, 'Put in T2.');
});
test('the button is off until all is well, and starts what it says', opt, async () => {
  const a = page();
  for (const q of [{ tested: false }, { on: true }, { ask: 'longer?' }]) assert.equal(page(q).x.face('length', 1).off, true, JSON.stringify(q));
  assert.equal(page({}, { idle: false }).x.face('length', 1).off, true);
  assert.equal(a.x.face('length', 3).off, true);                                  // no tooth is turned over it yet
  const b = a.x.box('length', 3), c = b.querySelector('input');
  c.checked = true;
  c.onchange();
  assert.equal(a.x.face('length', 3).off, false);
  a.x.face('length', 3).start();
  await wait(5);
  assert.deepEqual(a.sent.pop(), { action: 'setter', do: 'start', what: 'length', tool: 3, way: 'down', tooth: true, at: 0, mm: false, version: 5 });
  assert.deepEqual([page({ busy: true }).x.face('length', 1).kind, a.x.face('check', 1).text, a.x.face('tie', 1).text], ['stop', 'Hold to check T1', 'Hold to measure T1']);
});
test('a way that is known to be low is asked about', opt, async () => {
  const a = page({}, { high: { z: 3.8, what: 'the clamps' }, answer: false });
  a.x.face('length', 1).start();
  await wait(5);
  assert.match(a.asked[0], /only 0\.2 in above the clamps/);
  assert.equal(a.sent.length, 0);
  a.at.answer = true;
  a.x.face('length', 1).start();
  await wait(5);
  assert.equal(a.sent.length, 1);
  a.at.high = null;                                                               // nothing is known: it was said to look
  a.x.face('length', 1).start();
  await wait(5);
  assert.equal(a.asked.length, 2);
});
test('the known tool touches the setter first, once, unless somebody does not want it', opt, () => {
  const a = page({ tied: false });
  assert.deepEqual(a.x.steps().map((q) => [q.id, q.what, q.n]), [['tie', 'tie', 1]]);
  assert.match(a.x.steps()[0].tell, /T1 touches the setter once/);
  a.x.steps()[0].also[1]();
  assert.deepEqual(a.x.steps(), []);
  assert.deepEqual(page().x.steps(), []);                                         // it did
  assert.deepEqual(page({ tied: false }, { wants: [] }).x.steps(), []);           // no other tool needs it
  assert.deepEqual(page({ tied: false, tools: { 1: { how: 'mid', next: 'up', ties: false } } }).x.steps(), []);        // not known, or only somebody's word
  assert.deepEqual(page({ tied: false }, { tool: 9 }).x.steps(), []);
});
test('all tools before the run: only where they stay in their holders', opt, async () => {
  const a = page({}, { holders: false, answer: false });
  a.button(a.x.extras(), /Measure the tools of this program/).click();
  await wait(5);
  assert.match(a.asked[0], /stay in their holders/);
  assert.equal(a.x.all, false);
  a.at.answer = true;
  a.button(a.x.extras(), /Measure the tools of this program/).click();
  await wait(5);
  assert.deepEqual([a.x.all, a.sent], [true, ['holders']]);
  a.x.forget();
  assert.equal(a.x.all, false);
  assert.equal(a.button(page({}, { from: true }).x.extras(), /Measure the tools/), undefined);
});
test('is it still as long: asked for the tool that is in, and what came of it stays', opt, () => {
  const a = page();
  a.button(a.x.extras(), /Is T1 still as long/).click();
  assert.match(a.x.extras().textContent, /Hold to check T1/);
  a.x.onState();
  a.s.done = { n: 1, ok: true, text: 'T1 is as long as before: 0.0002 in shorter', what: 'check', way: 'all' };
  a.x.onState();
  assert.match(a.x.extras().textContent, /as long as before/);
  a.at.known = [];
  a.s.tied = false;
  a.s.done = { n: 2, ok: false, text: 'T1 is 0.03 in shorter than before. Is it broken?' };
  a.x.onState();
  assert.match(a.x.extras().textContent, /0\.03 in shorter/);
  assert.match(a.told.at(-1), /0\.03 in shorter/);
});
test('going up and across is no result, and what ended before the page was opened is not its own', opt, () => {
  const a = page({ done: { n: 7, ok: false, text: 'old' } });
  a.x.onState();
  assert.deepEqual(a.told, []);
  a.s.done = { n: 8, ok: true, text: 'T2 is up', way: 'up' };
  a.x.onState();
  assert.deepEqual(a.told, []);
});
test('a loose plate: its height, the zero with it, and it has to be taken away', opt, async () => {
  const a = page({ kind: 'plate', thick: 0.5, tied: false, tools: { 1: { how: 'mid', next: 'down' } } }, { plate: -0.25 });
  a.x.onState();
  a.x.face('length', 1).start();
  await wait(5);
  assert.equal(a.sent.pop().at, -0.25);
  const z = a.x.zero(1);
  assert.match(z.textContent, /Z with the plate.*on the top of the block/);
  a.x.face('zero', 1).start();
  await wait(5);
  assert.deepEqual([a.sent.at(-1).what, a.sent.at(-1).at], ['zero', 0]);
  a.s.left = true;
  a.s.done = { n: 1, ok: true, text: 'Z is set with T1. Take the plate away', what: 'zero', way: 'down', axes: 'Z', index: 1 };
  a.x.onState();
  assert.deepEqual(a.zeroed, [['Z', 1]]);
  assert.deepEqual(a.x.steps().map((q) => q.id), ['plate']);
  await a.x.steps()[0].act[1]();
  assert.deepEqual(a.sent.pop(), { action: 'setter', do: 'away' });
  a.s.left = false;
  assert.deepEqual(a.x.steps(), []);
  a.at.plate = null;
  a.x.face('length', 1).start();
  await wait(5);
  assert.match(a.told.at(-1), /how high the surface is/);
  assert.equal(page().x.zero(1), null);
  assert.equal(page({ kind: 'plate' }, { top: null }).x.zero(1), null);
});
test('the setter is told once: its kind, its size, its place', opt, async () => {
  const a = page({ kind: '', placed: false, tied: false, d: 0, tools: {} });
  let d = a.x.about(2);
  assert.match(d.textContent, /Fixed on the table.*Loose plate.*On which side is there room/);
  const q = d.querySelectorAll('input')[0];
  q.value = '3/4';
  q.oninput();
  a.button(d, /^Left$/).click();
  d = a.x.about(2);
  a.button(d, /Keep it/).click();
  await wait(5);
  assert.deepEqual(a.sent.pop(), { action: 'setter', do: 'settings', kind: 'fixed', side: 'left', d: 0.75, thick: null, limit: 0.005 });
  Object.assign(a.s, { kind: 'fixed', d: 0.75 });
  a.button(a.x.about(2), /It is here/).click();
  await wait(5);
  assert.deepEqual(a.sent.pop(), { action: 'setter', do: 'here' });
  a.s.placed = true;
  a.button(a.x.about(2), /somewhere else now/).click();
  assert.match(a.x.about(2).textContent, /Show its place once/);
});
test('far too long a tool is asked about before it counts', opt, async () => {
  const a = page({ ask: 'T1 is 0.9 in longer than the last time. Is it the right tool?' }), d = a.x.box('length', 1);
  assert.match(d.textContent, /0\.9 in longer.*Nothing is set yet/);
  a.button(d, /It is the right one/).click();
  a.button(d, /Leave it as it was/).click();
  await wait(5);
  assert.deepEqual(a.sent.map((q) => q.do), ['take', 'drop']);
});
