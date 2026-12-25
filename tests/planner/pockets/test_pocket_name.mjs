// What a pocket is called: planner/pockets/pocket_name.js. node --test test_pocket_name.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { slantedSlot, slantName, sharedNames, ofPocket, outlineSize, openSize } from '../../../planner/pockets/pocket_name.js';
import { linesOfCuts, sizesToCheck } from '../../../planner/read-program/part_cuts.js';

/** a slot as the planner has it: on a map of cells. angle in degrees, its middle at 0 0; shape: may say of a place that it is in it as well */
function slot(long, wide, angle, shape = () => false) {
  const t = angle * Math.PI / 180, u = [Math.cos(t), Math.sin(t)], half = (long - wide) / 2, [ex, ey] = u.map((v) => Math.abs(v) * half + wide / 2), n = 300, cx = 2 * ex / n, cy = 2 * ey / n;
  const inside = (x, y) => { const s = Math.max(-half, Math.min(half, x * u[0] + y * u[1])); return Math.hypot(x - s * u[0], y - s * u[1]) < wide / 2 || shape(x, y); }, cells = Array.from({ length: n * n }, (_v, c) => (inside(-ex + (c % n + 0.5) * cx, -ey + (Math.floor(c / n) + 0.5) * cy) ? 1 : 0));
  return { box: { x0: -ex, x1: ex, y0: -ey, y1: ey }, narrow: wide, cells, area: cells.reduce((a, b) => a + b, 0) * cx * cy, cellAt: (x, y) => Math.floor((y + ey) / cy) * n + Math.floor((x + ex) / cx) };
}
const size = (v) => v.toFixed(3);

test('an open pocket is as big as its walls and the part say, not as the map it was found on', () => {
  const p = { cell: 0.01, box: { x0: 0.5025, x1: 3, y0: 0.0025, y1: 2.4975 }, bounds: { x0: 0, x1: 3, y0: 0, y1: 3 }, open: { x0: false, x1: true, y0: true, y1: false }, walls: [{ x0: 0.5, y0: 0, x1: 0.5, y1: 2 }, { x0: 0.8, y0: 2.5, x1: 3, y1: 2.5 }, { x0: 0.5, y0: 2, x1: 0.8, y1: 2.5, sw: 1 }] };
  assert.deepEqual(openSize(p).map((v) => +v.toFixed(4)), [2.5, 2.5]);
  assert.deepEqual(openSize({ ...p, walls: [] }).map((v) => +v.toFixed(4)), [2.4975, 2.4975]);          // (a round side: the map is all there is)
});
test('an outline is as long and wide as the part, though its round sides are measured on flat pieces', () => {
  const box = { x0: -2, x1: 2, y0: -0.6276, y1: 0.6276 };
  assert.deepEqual(outlineSize(box, [4, 1.26]).map((v) => +v.toFixed(4)), [4, 1.26]);
  assert.deepEqual(outlineSize(box, [4, 1.5]).map((v) => +v.toFixed(4)), [4, 1.2552]);          // (that is another size, not a rounding)
  assert.deepEqual(outlineSize(box).map((v) => +v.toFixed(4)), [4, 1.2552]);
});
test('a slot at an angle is called by its length, its width and the angle, not by the box round it', () => {
  for (const a of [45, 135, 30, 160]) assert.equal(slantName(slot(1, 0.25, a), 'WINDOW', size), `WINDOW 1.000 × 0.250 AT ${a}°`);
  // along an axis, or no slot: by its box as ever
  assert.equal(slantedSlot({ ...slot(1, 0.25, 0) }), null);
  assert.equal(slantedSlot(slot(1, 0.25, 45, (x, y) => x > 0.1 && y < 0.1)), null);
  assert.equal(slantName({ ...slot(1, 0.25, 45), rect: {} }, 'WINDOW', size), '');
});
test('a clearing cutter that is wider than the narrowest place says what it leaves to the other one', () => {
  const [a, b] = sharedNames('POCKET 4.646 × 2.804', 0.344, 0.315);
  assert.deepEqual([a, b], ['POCKET 4.646 × 2.804, ITS WIDE PLACES', 'WALLS OF POCKET 4.646 × 2.804, AND NARROW PLACES']);
  assert.deepEqual([a, b].map(ofPocket), ['POCKET 4.646 × 2.804', 'WALLS OF POCKET 4.646 × 2.804']);
  assert.deepEqual(sharedNames('SLOT 1 × 2', 0.25, 0.25), ['SLOT 1 × 2', 'WALLS OF SLOT 1 × 2']);
  // ... and with a pocket of a foot each way still in one line of the control, with how often behind it
  assert.ok(sharedNames('OPEN POCKET 12.750 × 13.000', 0.5, 0.2)[1].length + 4 <= 60);
  assert.equal(ofPocket('WALLS OF POCKET 1 × 2, AND ITS NARROW PLACES'), 'WALLS OF POCKET 1 × 2', 'as programs made before have it');
  // the page finds the lines of both in the program, where the control has room for no more than sixty letters, and measures the pocket by its size
  const long = 'WALLS OF OPEN POCKET 118.000 × 71.210, AND ITS NARROW PLACES', lines = linesOfCuts([{ title: a }, { title: long }], [{ title: 'POCKET 4.646 X 2.804, ITS WIDE PLACES - 1', steps: [{ title: 'x', ngc: [1] }] }, { title: 'WALLS OF OPEN POCKET 118.000 X 71.210, AND ITS NARROW - 1', steps: [{ title: 'x', ngc: [2] }] }]);
  assert.deepEqual(lines, [[1], [2]]);
  assert.equal(sizesToCheck({ cuts: [{ kind: 'pocket', title: a, z: -0.2 }] }, { min: [0, 0, -1], max: [1, 1, 0] }, (v) => v.toFixed(2)).at(-1).size, '4.646 × 2.804, 0.20 deep');
});
