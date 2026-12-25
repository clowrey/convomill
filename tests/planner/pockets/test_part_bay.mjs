// How wide a bay is whose walls lean away from each other, as between two teeth (bayOf() in planner/pockets/part_pockets.js): what narrowest(), which looks straight across, does not see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bayOf, narrowest } from '../../../planner/pockets/part_pockets.js';

/** a groove into a block from above (y up): round at its bottom with radius r, each wall leaning outwards by so many degrees */
function groove(r, lean, high = 1) {
  const g = lean * Math.PI / 180, x = r * Math.cos(g), y = r * -Math.sin(g), top = [x + (high - y) * Math.tan(g), high], left = Math.PI + g, sw = Math.PI - 2 * g;
  const walls = [{ cx: 0, cy: 0, r, a0: left, sw }, { x0: x, y0: y, x1: top[0], y1: top[1] }, { x0: -top[0], y0: top[1], x1: -x, y1: y }];
  const free = (a, b) => (b > high ? true : b > y ? Math.abs(a) < x + (b - y) * Math.tan(g) : Math.hypot(a, b) < r);
  return { walls, corner: r, bounds: { x0: -2, y0: -2, x1: 2, y1: 2 }, cell: 0.01, blocked: (a, b) => !free(a, b) };
}

test('a round bottom between leaning walls is as wide as its circle', () => {
  for (const [r, lean] of [[0.0614, 6], [0.075, 20], [0.05, 25]]) assert.ok(Math.abs(bayOf(groove(r, lean)) - 2 * r) < 0.03 * r, `${r} ${lean}: ${bayOf(groove(r, lean))}`);
  assert.ok(narrowest(groove(0.075, 20)).narrow > 0.16);          // (why it is there)
});
test('sharp inside corners are none, and what is known is not looked for again', () => {
  const p = { ...groove(0.05, 20), corner: 0 };
  assert.equal(bayOf(p), Infinity);
  assert.equal(bayOf(Object.assign(groove(0.05, 20), { bay: 0.3 })), 0.3);
});
