// How the metal lies in a later holding, and what must not lie under it (planner/holding/block_words.js): for the saved file and the setup sheet.   node --test test_raw_lies.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { rawLies, parallelsWords } from '../../../planner/holding/block_words.js';

const len = (v) => String(+v.toFixed(4)), box = (min, max, more = {}) => ({ box: { min, max }, ...more });
test('what to touch, and what to enter', () => {
  assert.deepEqual(rawLies(box([-0.125, -0.1, -1], [4, 3, 0.3]), len), ['The top of the metal, as it lies there, is at Z0.3: touch it and enter 0.3, not 0', 'On the left raw metal reaches to X-0.125, in front to Y-0.1. X0 and Y0 are the finished sides']);
  assert.deepEqual(rawLies(box([0, 0, -1], [4, 3, -1e-9]), len), ['The top of the metal, as it lies there, is at Z0: touch it and enter 0', 'Its left front corner is X0 Y0']);
  assert.deepEqual(rawLies(box([-0.5, -0.4, -2], [4, 3, -0.25], { fixture: true }), len), ['The top of the bars is at Z-0.25: touch it and enter -0.25, not 0', "The bars' left end is at X-0.5, and the front of the front one at Y-0.4"]);
  assert.deepEqual([rawLies(null, len), rawLies({}, len)], [[], []]);
  assert.match(rawLies(box([0, 0, 0], [1, 1, 1], { block: { min: [-1, -1, 0], max: [9, 9, 2] } }), len).join(), /Z2:.*X-1, in front to Y-1/, 'several parts out of one block');
});
test('holes that go through: the parallels', () => {
  assert.equal(parallelsWords(0, len), '');
  assert.equal(parallelsWords(0.105, len), 'The tools go through it, 0.105 under it: keep the parallels out from under them');
});
