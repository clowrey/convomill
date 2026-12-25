import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDropRow, computeMoveTarget } from '../../../page/program/editor.js';

const BLOCKS = [
  { seq: '1', event_id: 'T' },
  { seq: '2', event_id: '9' },
  { seq: '3', event_id: '0' },
  { seq: '4', event_id: 'X' },
  { seq: '5', event_id: '9' },
];

const RECTS = [
  { seq: '1', top: 100, bottom: 140 },
  { seq: '2', top: 140, bottom: 180 },
  { seq: '3', top: 180, bottom: 220 },
  { seq: '4', top: 220, bottom: 260 },
  { seq: '5', top: 260, bottom: 300 },
];

test('resolveDropRow clamps above top, below bottom, and splits rows at midpoint', () => {
  assert.equal(resolveDropRow([], 150), null);
  assert.equal(resolveDropRow(RECTS, NaN), null);
  assert.deepEqual(resolveDropRow(RECTS, 40), { targetSeq: '1', half: 'before' });
  assert.deepEqual(resolveDropRow(RECTS, 110), { targetSeq: '1', half: 'before' });
  assert.deepEqual(resolveDropRow(RECTS, 125), { targetSeq: '1', half: 'after' });
  assert.deepEqual(resolveDropRow(RECTS, 159), { targetSeq: '2', half: 'before' });
  assert.deepEqual(resolveDropRow(RECTS, 160), { targetSeq: '2', half: 'after' });
  assert.deepEqual(resolveDropRow(RECTS, 300), { targetSeq: '5', half: 'after' });
  assert.deepEqual(resolveDropRow(RECTS, 420), { targetSeq: '5', half: 'after' });
});

test('computeMoveTarget produces before_seq / after_seq payloads for real moves', () => {
  assert.deepEqual(computeMoveTarget(BLOCKS, '4', '2', 'before'), {
    noop: false,
    payload: { action: 'move', seq: '4', before_seq: '2' },
    indicatorSeq: '2',
    indicatorPos: 'before',
  });
  assert.deepEqual(computeMoveTarget(BLOCKS, '2', '5', 'after'), {
    noop: false,
    payload: { action: 'move', seq: '2', after_seq: '5' },
    indicatorSeq: '5',
    indicatorPos: 'after',
  });
  assert.deepEqual(computeMoveTarget(BLOCKS, '5', '1', 'before'), {
    noop: false,
    payload: { action: 'move', seq: '5', before_seq: '1' },
    indicatorSeq: '1',
    indicatorPos: 'before',
  });
});

test('computeMoveTarget marks self drops, adjacent no-ops, and invalid inputs as noop', () => {
  assert.deepEqual(computeMoveTarget(BLOCKS, '3', '3', 'before'), { noop: true });
  assert.deepEqual(computeMoveTarget(BLOCKS, '3', '3', 'after'), { noop: true });
  // dropping N3 before N4 or after N2 leaves N3 in its exact current spot
  assert.deepEqual(computeMoveTarget(BLOCKS, '3', '4', 'before'), { noop: true });
  assert.deepEqual(computeMoveTarget(BLOCKS, '3', '2', 'after'), { noop: true });
  // dropping N3 after N4 or before N2 DOES move N3 by 1 row
  assert.equal(computeMoveTarget(BLOCKS, '3', '4', 'after').noop, false);
  assert.equal(computeMoveTarget(BLOCKS, '3', '2', 'before').noop, false);
  // unknown seqs / bad half
  assert.deepEqual(computeMoveTarget(BLOCKS, '99', '2', 'before'), { noop: true });
  assert.deepEqual(computeMoveTarget(BLOCKS, '2', '99', 'before'), { noop: true });
  assert.deepEqual(computeMoveTarget(BLOCKS, '2', '4', 'middle'), { noop: true });
});
