// zero with an edge finder (page/get-ready/next_finder.js): node --test test_next_finder.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// (its imports are the page's own addresses)
const dir = mkdtempSync(join(tmpdir(), 'finder-'));
writeFileSync(join(dir, 'f.mjs'), readFileSync(new URL('../../../page/get-ready/next_finder.js', import.meta.url), 'utf8').replace(/^import .*$/gm, 'const typedLength = Number;'));
const { touched, farOff } = await import(join(dir, 'f.mjs'));

const corner = { min: [0, 0, -1], max: [4, 3, 0] }, middle = { min: [-2, -1.5, -1], max: [2, 1.5, 0] };
test('one side: half the finder is counted, whatever the zero is', () => {
  assert.deepEqual(touched(corner, 'X', -1, 0.2, 5), { at: -0.1, wide: null });
  assert.deepEqual(touched(corner, 'X', 1, 0.2, 5), { at: 4.1, wide: null });
  assert.deepEqual(touched(middle, 'Y', -1, 0.5, 5), { at: -1.75, wide: null });
});
test('both sides: the middle between them, also when the block is not the size it should be', () => {
  // the block really is 4.06 wide: touched at machine 10 on the left and at 14.26 on the right
  const r = touched(corner, 'X', 1, 0.2, 14.26, { side: -1, pos: 10 });
  assert.ok(Math.abs(r.wide - 4.06) < 1e-9);
  assert.ok(Math.abs(r.at - (2 + 2.13)) < 1e-9);             // the spindle is 2.13 right of the middle
  // the same side again is that side anew
  assert.equal(touched(corner, 'X', -1, 0.2, 9, { side: -1, pos: 10 }).at, -0.1);
});
test('two sides that are no two sides of this block are asked about', () => {
  assert.ok(!farOff(4.06, 4, 0.2) && !farOff(null, 4, 0.2) && farOff(4.5, 4, 0.2) && farOff(3.7, 4, 0.2));
});
