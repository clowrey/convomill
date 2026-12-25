// node test_split.mjs: the divider between the left pages and the 3D view
import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS, groupOf, share, shareAt } from '../../../classic/older-page/split.js';

test('AUTO and G-CODE share a split; JOG and the editing pages have their own', () => {
  assert.deepEqual(['auto', 'gcode', 'jog', 'program', 'tools'].map(groupOf), ['run', 'run', 'jog', 'edit', 'edit']);
});
test('a saved split is kept in range, and nonsense gives the normal one', () => {
  assert.deepEqual([null, '', 'x', '25.5', '-3', '400'].map((v) => share('run', v)), [38, 38, 38, 25.5, 18, 70]);
  assert.equal(share('edit', null), 58);
});
test('the divider follows the pointer, stops at the limits and catches at the normal split', () => {
  assert.equal(shareAt('run', 600, 100, 2000), 25);
  assert.equal(shareAt('run', 0, 100, 2000), GROUPS.run.min);
  assert.equal(shareAt('run', 2000, 100, 2000), GROUPS.run.max);
  assert.equal(shareAt('run', 100 + 2000 * 0.385, 100, 2000), 38);
});
