// How the time line goes on while a program is played (createPlayTime() and createStuckClock() in planner/read-program/whole_view.js): a cut by the clock, a turn and the end by the pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayTime, createStuckClock, PICTURE_MS } from '../../../planner/read-program/whole_view.js';

// 20 s: a turn from 8 to 10, the end from 17 to 20
const show = { seconds: 20, marks: [{ at: 0.4, to: 0.5 }], end: { at: 0.85, to: 1 } }, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('one picture counts for a tenth of a second at most, however often it is asked meanwhile', () => {
  let n = 1; const c = createStuckClock(() => n);
  assert.equal(PICTURE_MS, 100);
  assert.deepEqual([c.take(16), c.take(16), c.take(500), c.take(16)], [16, 16, 68, 0]);
  n = 2; assert.deepEqual([c.take(30), c.take(-5), c.take(90)], [30, 0, 70]);
  // nobody counts them: each time is one
  const plain = createStuckClock(); assert.deepEqual([plain.take(400), plain.take(20)], [100, 20]);
  // no picture for long, as behind another tab: it goes on
  for (let i = 0; i < 20; i++) c.take(100);
  assert.equal(c.take(50), 50);
});
test('a hitch in a turn or in the end does not eat the motion; in a cut the clock goes on', () => {
  let n = 0; const goes = createPlayTime(show, 1, () => (n += 1));
  near(goes(1500), 2.5);
  near(goes(5400), 7.9);
  // into the turn, with the display stuck: the cut goes to its end, and the turn has just begun
  near(goes(1000), 8.1);
  near(goes(700), 8.2);
  for (let i = 0; i < 17; i++) goes(100);
  near(goes(40), 9.94);
  near(goes(900), 10.04);
  near(goes(900), 10.94);
  near(goes(7000), 17.1);
});
test('the card takes long over each picture, and the page asks in between: so much for each picture, and the whole turn is seen', () => {
  let n = 0, at = 8, asked = 0; const goes = createPlayTime(show, 8, () => n);
  while (at < 10) { asked += 1; if (asked % 25 === 0) n += 1; at = goes(16); }          // (a picture every 0.4 s)
  assert.ok(n >= 18, `${n} pictures of it`);
});
test('without turns and without an end it is the clock alone', () => {
  const goes = createPlayTime({ seconds: 6, marks: [], end: null }, 0);
  near(goes(2000), 2); near(goes(3000), 5);
});
