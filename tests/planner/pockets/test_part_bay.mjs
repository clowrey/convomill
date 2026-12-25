// How wide a bay is whose walls lean away from each other, as between two teeth (bayOf() in planner/pockets/part_pockets.js): what narrowest(), which looks straight across, does not see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bayOf, hangsOut, narrowest, ridgeLeft } from '../../../planner/pockets/part_pockets.js';
import { withBox } from '../../../planner/pockets/part_offset.js';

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

/** a pocket 3 by 3 with corners of radius 0.7, and a post in it that stands off one corner's wall by gap */
function posted(gap, post = 0.14) {
  const c = 1.5 - 0.7, d = (0.7 - gap - post) / Math.SQRT2, [px, py] = [c + d, c + d], wall = (w) => withBox(w);
  const walls = [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].map(([a, b, q]) => wall({ cx: a * c, cy: b * c, r: 0.7, a0: q * Math.PI / 2, sw: Math.PI / 2 }));
  walls.push(...[[-c, 1.5, c, 1.5], [-c, -1.5, c, -1.5], [1.5, -c, 1.5, c], [-1.5, -c, -1.5, c]].map(([x0, y0, x1, y1]) => wall({ x0, y0, x1, y1 })), wall({ cx: px, cy: py, r: post, a0: 0, sw: 2 * Math.PI }));
  const free = (x, y) => { const [a, b] = [Math.max(0, Math.abs(x) - c), Math.max(0, Math.abs(y) - c)]; return Math.hypot(a, b) < 0.7 && Math.hypot(x - px, y - py) > post; }, n = 200, cell = 4 / n, cells = new Uint8Array(n * n), cellAt = (x, y) => Math.min(n - 1, Math.max(0, Math.floor((y + 2) / cell))) * n + Math.min(n - 1, Math.max(0, Math.floor((x + 2) / cell)));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (free(-2 + (i + 0.5) * cell, -2 + (j + 0.5) * cell)) cells[j * n + i] = 1;
  return { walls, open: null, blocked: (x, y) => !free(x, y), solid: (x, y) => !free(x, y), cells, cellAt, bounds: { x0: -2, y0: -2, x1: 2, y1: 2 }, box: { x0: -1.5, y0: -1.5, x1: 1.5, y1: 1.5 }, traced: { yes: false }, corner: 0.7, cell };
}
test('an end mill a hair wider than the gap between a post and the wall leaves a ridge there, and that is known', () => {
  const p = posted(0.4677);
  assert.ok(Math.abs(narrowest(p).narrow - 0.4677) < 1e-3, `${narrowest(p).narrow}`);
  assert.ok(ridgeLeft(p, 0.4375) < 5e-4);
  const [hair, more] = [ridgeLeft(p, 0.46875), ridgeLeft(p, 0.5)];
  assert.ok(hair > 0.005 && hair < 0.03 && more > 0.1, `${hair} ${more}`);
});
test('a hub near the part\'s edge: the way that finishes its wall may hang out over the thin strip beside it, all round, and by more than a hair', () => {
  // (the cutter's middle is as far from the wall as it is wide by half: over a strip of 0.18 that of a 1/2 end mill is 0.07 outside. A hair less room, and the way broke off there: a ridge stayed on the hub)
  for (const thin of [0.06, 0.1, 0.18, 0.24]) assert.ok(hangsOut({ thin }, 0.25, 0.25) > 0.25 - thin + 0.004, String(thin));
  // but not so far that the fence goes all round a part whose strip is thinner than that
  for (const thin of [0.01, 0.03]) assert.ok(hangsOut({ thin }, 0.25, 0.25) < 0.25, String(thin));
});
