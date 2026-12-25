// node test_stop_holes.mjs: the question layer leaves the stop keys uncovered
import test from 'node:test';
import assert from 'node:assert/strict';
import { STOP_KEYS, holesPath } from '../../../classic/older-page/stop_holes.js';

test('the stop keys are E-STOP, MOTION STOP and RESET', () => {
  assert.deepEqual(STOP_KEYS, ['b-estop', 'b-hold', 'b-reset']);
});
test('one hole per visible key, padded and kept inside the window', () => {
  const d = holesPath(1920, 1080, [
    { left: 1120, top: 850, width: 150, height: 55 },
    { left: 1910, top: 1070, width: 40, height: 40 },
  ], 3);
  assert.equal(d, 'M0 0H1920V1080H0Z' + 'M1117 847H1273V908H1117Z' + 'M1907 1067H1920V1080H1907Z');
});
test('a hidden key (no box) leaves the layer whole', () => {
  assert.equal(holesPath(800, 600, [{ left: 0, top: 0, width: 0, height: 0 }, null]), 'M0 0H800V600H0Z');
});
