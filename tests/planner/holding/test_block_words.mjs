// What is said of the block besides its size: planner/holding/block_words.js, and the board under a clamped plate in the program itself. node --test test_block_words.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { squareAlready, worthSaying, plateSold, underBlock, boardWords, ofBoard, rawWords } from '../../../planner/holding/block_words.js';
import { boardUnder } from '../../../planner/part_post.js';
import { sharpWords, UNDER_SHARP } from '../../../planner/edges/sharp_edges.js';

const box = (x, y, z) => ({ min: [0, 0, -z], max: [x, y, 0] }), inch = (v) => `${+v.toFixed(4)} in`, mm = (v) => `${+(v * 25.4).toFixed(2)} mm`;

test('a block as big as the part has to be square and to size already; one with room round it has not', () => {
  assert.match(squareAlready(box(2.25, 2.25, 2.25), box(2.25, 2.25, 2.25)), /square and to size on all six/);
  assert.equal(squareAlready(box(2.25, 2.25, 2.25), box(2.5, 2.25, 2.35)), '');
  // a plate as thick as the part: a flange's gasket face stayed as the mill had rolled it, and nothing said so
  assert.match(squareAlready(box(6, 6, 1), box(6.2, 6.2, 1)), /^Its top and its underside are not faced: they stay as they are/);
  assert.equal(squareAlready(box(1, 1, 1), { ...box(1, 1, 1), estimated: true }), '');
  assert.equal(squareAlready(null, box(1, 1, 1)), '');
});
test('the edges that stay sharp are said beside the cuts, with the drill that would save time', () => {
  const drill = (n) => `There is no ${n} drill in the tool table. With one, the 4 holes take 3 minutes less`;
  assert.deepEqual(worthSaying(['Bottom up: The outside is cut in an earlier setup', sharpWords(2), drill(1), drill(2), drill(3)]), [drill(1), drill(2), '2 edges of it are never on top and stay sharp: break them with a file']);
  assert.deepEqual([worthSaying([sharpWords(1)]).length, worthSaying(undefined).length], [1, 0]);
  // the edges of the underside, where the part is not turned
  assert.deepEqual(worthSaying(['Not made: THREAD M6', UNDER_SHARP, sharpWords(4)]), [sharpWords(4), UNDER_SHARP]);
});
test('a thickness that nobody sells has the next one beside it', () => {
  assert.match(plateSold(box(100 / 25.4, 100 / 25.4, 19 / 25.4), true, mm), /^Plate is sold 20 mm thick, not 19 mm/);
  assert.match(plateSold(box(4, 3, 0.85), false, inch), /^Plate is sold 0\.875 in thick/);
  for (const v of [0.5, 0.75, 2.25]) assert.equal(plateSold(box(4, 3, v), false, inch), '');
  assert.equal(plateSold(box(9, 9, 7), false, inch), '');          // (more than any on the list)
});
test('the board is said once on the setup sheet: under how it is held', () => {
  assert.deepEqual([boardWords(0.1, inch), squareAlready(box(1, 1, 1), box(1, 1, 1))].map(ofBoard), [true, false]);
  assert.match(readFileSync(new URL('../../../page/page.js', import.meta.url), 'utf8'), /blockSays: \[\.\.\.blockSays\(\)\.filter\(\(t\) => !ofBoard\(t\)\)/);
});
test('how far the tools go into the board under a plate: cuts over the plate only, no rapid moves', () => {
  const p = box(4, 4, 0.12), cut = (z, x = 1, type = 'feed') => ({ type, start: [x, 1, 0], end: [x, 1, z] });
  assert.ok(Math.abs(underBlock([cut(-0.1), cut(-0.225), cut(-0.5, 9), cut(-0.7, 1, 'rapid')], p) - 0.105) < 1e-9);
  assert.equal(underBlock([cut(-0.12)], p), 0);
  assert.equal(boardWords(0.105, mm), 'Lay it on a board that may be cut into: the tools go 2.67 mm under it');
  assert.equal(boardWords(0, mm), '');
});
test('the program says it as well, when clamps hold the plate', () => {
  const plan = { held: [{ x: 0 }], stock: box(4, 4, 0.12), cuts: [{ at: [{ x: 1, y: 1, z: -0.225 }] }, { at: [{ path: [{ g: 0, x: 1, y: 1 }, { g: 1, z: -0.14 }] }] }, { skip: true, at: [{ z: -3 }] }] };
  assert.equal(boardUnder(plan, true), 'Lay it on a board that may be cut into: the tools go 2.67 mm under it');
  assert.equal(boardUnder({ ...plan, held: [] }, true), '');
  assert.equal(boardUnder({ ...plan, cuts: plan.cuts.slice(2) }, true), '');
});

test('the program itself says where the raw block lies in its zero, which is the finished part\'s', () => {
  const len = (v) => String(+v.toFixed(4)), stock = { min: [-0.25, -0.25, -0.55], max: [5.25, 4.25, 0.06] };
  assert.deepEqual(rawWords(stock, true, len), ["The raw block's left front corner is at X-0.25 Y-0.25", "The raw block's top is at Z0.06"]);
  assert.deepEqual(rawWords(stock, false, len), ["The raw block's top is at Z0.06"]);
  assert.deepEqual(rawWords({ min: [0, 0, -1], max: [2, 2, 0] }, true, len), []);
  assert.deepEqual(rawWords({ ...stock, own: true }, true, len), []);
});
