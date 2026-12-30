// When the finished part in the view may move by itself (page/shows_itself.js): not for whoever wants less motion, once for a program that was opened, and never while somebody does something.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGreeting, touchEnds, wantsStill } from '../../page/shows_itself.js';

test('nothing moves by itself for whoever asked for that', () => {
  const win = (on) => ({ matchMedia: (q) => ({ matches: on && /reduced-motion: reduce/.test(q) }) });
  assert.deepEqual([wantsStill(win(true)), wantsStill(win(false)), wantsStill({})], [true, false, false]);
});
test('a part is greeted when another one is opened, not when the same one is made anew, and no more once the page is touched', () => {
  let t = 0;
  const g = createGreeting({ now: () => t });
  assert.equal(g.again('A'), true);
  t = 900; assert.equal(g.again('A'), true, 'its holdings came a moment later');
  t = 20000; assert.equal(g.again('A'), false);
  assert.equal(g.again('B'), true);
  g.over(); assert.equal(g.again('B'), false);
  assert.equal(g.again(''), false);
});
test('a press, a key and a number in a field end it, and a tab that is hidden ends it at once', () => {
  const on = {}, doc = { hidden: true, addEventListener: (e, f) => { on[e] = f; } }, said = [];
  touchEnds(doc, (now) => said.push(now));
  for (const e of ['pointerdown', 'keydown', 'input', 'visibilitychange']) on[e]();
  assert.deepEqual(said, [false, false, false, true]);
  assert.equal(on.wheel, undefined);
});
