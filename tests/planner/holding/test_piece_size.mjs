// How big the piece is that goes into the vise: planner/holding/piece_size.js. node --test test_piece_size.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { pieceBox, thickOf } from '../../../planner/holding/piece_size.js';

const box = (min, max) => (x, y, z) => [x, y, z].every((v, a) => v >= min[a] && v <= max[a]);
const own = { min: [0, 0, -1], max: [4, 2, 0] };

test('the sides that are cut away already are no part of it, those that still stand are', () => {
  // the raw block goes 0.15 round it and 0.3 under it; the outline is cut 0.8 down, all round but for a rim underneath
  const body = box(own.min, own.max), rim = box([-0.15, -0.15, -1.3], [4.15, 2.15, -0.8]), piece = { min: [-0.15, -0.15, -1.3], max: [4.15, 2.15, 0.05], solid: (...p) => body(...p) || rim(...p) };
  const q = pieceBox(piece, own);
  assert.deepEqual(q.min.map((v) => +v.toFixed(3)), [-0.15, -0.15, -1.3]);
  assert.deepEqual(q.max.map((v) => +v.toFixed(3)), [4.15, 2.15, 0]);
  const cut = pieceBox({ ...piece, solid: body }, own);
  assert.deepEqual([cut.min, cut.max], [own.min, own.max]);
});
test('a side that a cut has left somewhere between is found where it is, at the flat face that is known there', () => {
  const solid = box([-0.0702, 0, -1], [4, 2, 0]), piece = { min: [-0.2, -0.2, -1], max: [4.2, 2.2, 0], solid };
  assert.ok(Math.abs(pieceBox(piece, own).min[0] + 0.0702) < 2e-4);
  assert.equal(pieceBox({ ...piece, exact: () => -0.07 }, own).min[0], -0.07);
  assert.deepEqual(pieceBox(piece, null).min, piece.min);
});
test('a spacer is as thick as the part, not as the map says that it was found on', () => {
  const how = { jaws: 'Y', at: [0.001, 1.999] };
  assert.equal(thickOf(how, { exact: (axis, v) => (axis === 1 ? Math.round(v) : null) }), 2);
  assert.ok(Math.abs(thickOf(how, { exact: () => null }) - 1.998) < 1e-9);
});
