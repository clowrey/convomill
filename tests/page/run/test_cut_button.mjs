import test from 'node:test';
import assert from 'node:assert/strict';

const listeners = () => { const on = {}; return { on, addEventListener(n, f) { (on[n] ||= []).push(f); }, fire(n, e = {}) { for (const f of on[n] || []) f({ button: 0, preventDefault() {}, ...e }); } }; };
const page = listeners();
globalThis.document = page;
globalThis.addEventListener = page.addEventListener.bind(page);
const { createCutButton, HOLD_MS } = await import('../../../page/run/cut_button.js');

function setup(first) {
  const set = new Set();
  const b = { ...listeners(), disabled: false, dataset: {}, firstElementChild: { textContent: '' }, classList: { add: (c) => set.add(c), remove: (c) => set.delete(c), toggle: (c, on) => (on ? set.add(c) : set.delete(c)) } };
  const log = [];
  const s = { m: first };
  const cut = createCutButton(b, { now: () => s.m, start: () => log.push('start'), stop: () => log.push('stop') });
  cut.render();
  return { b, log, s, cut };
}
const hold = { kind: 'hold', text: 'Hold to cut' };

test('a tap, a short hold and a lost focus never start the machine', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { b, log } = setup(hold);
  b.fire('pointerdown'); b.fire('pointerup'); b.fire('click');
  t.mock.timers.tick(HOLD_MS * 2);
  b.fire('pointerdown'); t.mock.timers.tick(HOLD_MS - 1); b.fire('pointerleave'); t.mock.timers.tick(HOLD_MS);
  b.fire('pointerdown'); page.fire('blur'); t.mock.timers.tick(HOLD_MS * 2);
  assert.deepEqual(log, []);
  b.fire('pointerdown'); t.mock.timers.tick(HOLD_MS);
  assert.deepEqual(log, ['start']);
});

test('stopping acts at the touch, and the tap after it does not start again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { b, log, s, cut } = setup({ kind: 'stop', text: 'Stop' });
  b.fire('pointerdown');
  assert.deepEqual(log, ['stop']);
  s.m = { kind: 'hold', text: 'Hold to continue' }; cut.render();
  b.fire('pointerup'); b.fire('click'); b.fire('pointerdown'); b.fire('pointerup'); b.fire('click');
  t.mock.timers.tick(HOLD_MS * 2);
  assert.deepEqual(log, ['stop']);
});

test('what the button does is looked at again when the hold ends', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { b, log, s, cut } = setup(hold);
  b.fire('pointerdown');
  s.m = { ...hold, off: true }; cut.render();
  t.mock.timers.tick(HOLD_MS);
  assert.deepEqual(log, []);
});

test('a tap on a label that has just changed is not taken', async () => {
  let n = 0;
  const { b, s, cut } = setup(hold);
  s.m = { kind: 'tap', text: 'Home', act: () => { n += 1; } }; cut.render();
  b.fire('click');
  assert.equal(n, 0);
  await new Promise((r) => setTimeout(r, 400));
  b.fire('click');
  assert.equal(n, 1);
});
