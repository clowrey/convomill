// The G-code as one listing: what of it is drawn, and where two texts part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { windowOf, firstChange } from '../../../page/program/gcode_text.js';

test('only the lines in the window are drawn, and a few round them', () => {
  assert.deepEqual(windowOf(0, 260, 500000), [0, 22]);
  assert.deepEqual(windowOf(26 * 1000, 260, 500000), [988, 1022]);
  assert.deepEqual(windowOf(26 * 499995, 260, 500000), [499983, 500000]);
  assert.deepEqual(windowOf(0, 600, 3), [0, 3]);
});
test('the first line two texts differ in', () => {
  assert.equal(firstChange('G20\nG0 X1\nM30\n', 'G20\r\nG0 X1\r\nM30'), 0);
  assert.equal(firstChange('G20\nG0 X1\nM30', 'G20\nG0 X2\nM30'), 2);
  assert.equal(firstChange('G20\nM30', 'G20\nM30\nM2'), 3);
});
