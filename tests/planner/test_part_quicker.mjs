// What the planner looks up in a quick way, held against the plain way: node --test test_part_quicker.mjs
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { distance, nearestOn, withBox, traceLoops } from '../../planner/pockets/part_offset.js';
import { dropper } from '../../planner/surfaces/part_surface.js';
import { viewOf, nearShadow } from '../../planner/pockets/part_pockets.js';
import { fewerTools } from '../../planner/other-ways/part_fewer.js';

let seed = 7;
const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));

test('the nearest of many lines and arcs is the one that a look at each of them finds', () => {
  const walls = Array.from({ length: 300 }, (_v, i) => { const x = rnd(0, 5), y = rnd(0, 4); return withBox(i % 3 ? { x0: x, y0: y, x1: x + rnd(-0.3, 0.3), y1: y + rnd(-0.3, 0.3) } : { cx: x, cy: y, r: rnd(0.02, 0.4), a0: rnd(-3, 3), sw: rnd(-6, 6) }); });
  for (let i = 0; i < 4000; i++) {
    const x = rnd(-1, 6), y = rnd(-1, 5), d = Math.min(...walls.map((w) => nearestOn(w, x, y).d));
    assert.equal(distance(walls, x, y), d);
    assert.equal(distance(walls, x, y, 0.1), Math.min(d, 0.1));
    assert.equal(distance(walls.slice(0, 20), x, y, 0.1), Math.min(0.1, ...walls.slice(0, 20).map((w) => nearestOn(w, x, y).d)));
  }
});

test('a ball let down from a height, or only asked whether it stands higher, says what one let down all the way does', () => {
  // a wavy sheet with a step in it
  const n = 40, z = (x, y) => 0.3 * Math.sin(2 * x) * Math.cos(3 * y) + (x > 2 ? 0.4 : 0), tri = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = (a, b) => [a * 3 / n, b * 3 / n, z(a * 3 / n, b * 3 / n)]; tri.push(...p(i, j), ...p(i + 1, j), ...p(i + 1, j + 1), ...p(i, j), ...p(i + 1, j + 1), ...p(i, j + 1)); }
  const drop = dropper({ tri: Float64Array.from(tri), faces: [{ index: 4, t0: 0, t: tri.length / 9 }], X0: 0, Y0: 0, X1: 3, Y1: 3 });
  for (let i = 0; i < 3000; i++) {
    const x = rnd(-0.1, 3.1), y = rnd(-0.1, 3.1), R = [0.03, 0.125, 0.25][i % 3], q = drop(x, y, R), h = rnd(-0.6, 0.8);
    assert.ok(Math.abs(drop.from(x, y, R, h) - Math.max(h, q.z)) < 1e-12);
    if (Math.abs(q.z - h) > 1e-9) assert.equal(drop.over(x, y, R, h), q.z > h);
    assert.ok(q.z === -Infinity || q.face === 4);
  }
});

test('where the part stands is the same for a whole grid at once, and its shadow\'s border for a yes or no', () => {
  const part = FIXTURE('part_pockets'), v = viewOf(part, part.setups[0]);
  for (const z of [v.bottom, (v.bottom + v.topZ) / 2, v.topZ - 0.01]) {
    const stands = v.standsOver(z), g = { nx: 130, ny: 90, cx: (v.X1 - v.X0) / 130, cy: (v.Y1 - v.Y0) / 90, X0: v.X0, Y0: v.Y0 }, on = stands.raster(g), near = nearShadow(part, v, z, stands);
    let some = 0;
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const x = g.X0 + (i + 0.5) * g.cx, y = g.Y0 + (j + 0.5) * g.cy, is = stands(x, y);
      assert.equal(on[j * g.nx + i] === 1, is);
      some += is;
      if (!((i + j) % 7)) assert.equal(near.within(x, y, 0.1), near(x, y, 0.1) < 0.1);
    }
    assert.ok(some > 100);
    // curves round it are the same from a list of squares as from a question for each
    const inside = (x, y) => x > v.X0 && x < v.X1 && y > v.Y0 && y < v.Y1 && stands(x, y);
    assert.deepEqual(traceLoops(g, on, inside), traceLoops(g, (i, j) => on[j * g.nx + i] === 1, inside));
  }
});

test('a try with fewer tools that takes too long is the last one, and the plan stays', () => {
  const T = [1, 2].map((tool) => ({ tool, diameter: tool / 4, use: 'mill' })), plan = { errors: [], left: [], cuts: T.map((t) => ({ key: `cut ${t.tool}`, tool: t, choices: T, notes: [] })) };
  let asked = 0;
  const r = fewerTools(plan, {}, { change: 2, clock: () => ({ minutes: 1, changes: 2 }), again: () => { asked += 1; return null; } });
  assert.equal(asked, 1);
  assert.equal(r.plan, plan);
  assert.equal(r.saved, 0);
});
