// The time line is dragged (page/timeline_drag.js): one place for each picture, and the last one always counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dragTimeline } from '../../page/timeline_drag.js';

function setup() {
  let frames = [];
  const went = [], held = [], t = { getBoundingClientRect: () => ({ left: 100, width: 200 }), setPointerCapture() {} };
  dragTimeline(t, (s) => went.push(s), (on) => held.push(on), { ask: (f) => { frames.push(f); return frames.length; }, stop: () => { frames = []; } });
  return { t, went, held, picture: () => { const all = frames; frames = []; for (const f of all) f(); }, at: (x) => ({ clientX: x, pointerId: 1 }) };
}

test('the first place at once, then one for each picture, the newest', () => {
  const { t, went, held, picture, at } = setup();
  t.onpointerdown(at(120));
  for (const x of [130, 140, 150]) t.onpointermove(at(x));
  assert.deepEqual([went, held], [[0.1], [true]]);
  picture();
  assert.deepEqual(went, [0.1, 0.25]);
  t.onpointermove(at(160));
  picture(); picture();
  assert.deepEqual(went, [0.1, 0.25, 0.3]);
  // nothing moves: nothing is asked, and the next move is there at once
  t.onpointermove(at(900));
  assert.deepEqual(went, [0.1, 0.25, 0.3, 1]);
});
test('let go: it is where the hand was last, and what comes after that is none of its business', () => {
  const { t, went, held, picture, at } = setup();
  t.onpointerdown(at(100));
  t.onpointermove(at(180)); t.onpointermove(at(200));
  t.onpointerup();
  assert.deepEqual([went, held, t.onpointermove], [[0, 0.5], [true, false], null]);
  picture(); t.onpointercancel();
  assert.deepEqual([went, held], [[0, 0.5], [true, false]]);
  // a click: down and up
  t.onpointerdown(at(300)); t.onpointerup(); picture();
  assert.deepEqual([went, held], [[0, 0.5, 1], [true, false, true, false]]);
});
