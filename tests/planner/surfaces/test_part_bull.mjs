// An end mill with round corners on curved faces (part_bull.js, drop.ring() in part_surface.js), and a ball that stays down between its passes: node --test test_part_bull.mjs
// What the programs cut is worked out here on its own, in a map of heights, and held against the part's shape as it was drawn (tests/test-data/parts-in-python/part_foot.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dropper, longOf, overBall } from '../../../planner/surfaces/part_surface.js';
import { cornerOf, flatOf, bullsOf } from '../../../planner/surfaces/part_bull.js';
import { makeProgram } from '../../../planner/part_make.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const TOOLS = [...fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').matchAll(/^T(\d+) .*?D([\d.]+).*?;(.*)$/gm)].map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3], profile: parseToolCommentProfile(m[3], +m[2]) }));
// (nothing that is pointed: a chamfer mill would make the cone in one go)
const FEW = TOOLS.filter((t) => !['chamfer', 'drill'].includes(t.profile.shape) && !/spot|chamfer|thread|tap/i.test(t.comment));
const FOOT = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_foot.json', import.meta.url), 'utf8'));
let seed = 3;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test('how low a round-cornered end mill gets over a few triangles is what trying all their places gives', () => {
  let worst = 0;
  for (let k = 0; k < 24; k++) {
    const tri = new Float64Array(18), N = 2;
    for (let i = 0; i < N; i++) { const c = [0.2 + 0.6 * rnd(), 0.2 + 0.6 * rnd(), 0.3 * rnd()]; for (let j = 0; j < 3; j++) tri.set([c[0] + (rnd() - 0.5) / 2, c[1] + (rnd() - 0.5) / 2, c[2] + (k % 4 ? 0.4 * (rnd() - 0.5) : 0)], i * 9 + j * 3); }
    const drop = dropper({ tri, faces: [0, 1].map((i) => ({ index: i, t0: i, t: 1 })), X0: -0.2, Y0: -0.2, X1: 1.2, Y1: 1.2 });
    for (let q = 0; q < 12; q++) {
      const a = 0.02 + 0.2 * rnd(), r = 0.02 + 0.1 * rnd(), x = rnd(), y = rnd(), d = drop.ring(a)(x, y, a + r), M = 150;
      let z = -Infinity;
      for (let o = 0; o < 9 * N; o += 9) for (let i = 0; i <= M; i++) for (let j = 0; j <= M - i; j++) {
        const p = [0, 1, 2].map((n) => tri[o + n] + i / M * (tri[o + 3 + n] - tri[o + n]) + j / M * (tri[o + 6 + n] - tri[o + n])), e = Math.hypot(p[0] - x, p[1] - y);
        if (e < a + r) z = Math.max(z, p[2] - (e <= a ? 0 : r - Math.sqrt(r * r - (e - a) ** 2)));
      }
      if (z === -Infinity) continue;
      assert.ok(d.z > z - 1e-9, `${z - d.z} too low`);
      worst = Math.max(worst, d.z - z);
      assert.equal(drop.ring(a).from(x, y, a + r, z - 0.1), d.z);
      assert.ok(drop.ring(a).over(x, y, a + r, z - 1e-6) && !drop.ring(a).over(x, y, a + r, d.z + 1e-9));
    }
  }
  assert.ok(worst < 0.004, `${worst} over it`);          // (between two of the places tried)
});

test('which end mills those are, and how big their corners', () => {
  const list = bullsOf(TOOLS.map((t) => ({ ...t, use: t.profile.shape === 'bull' ? 'bull' : t.profile.shape === 'ball' ? 'ball' : 'mill' })));
  assert.ok(list.length > 3 && list.every((t) => cornerOf(t) + flatOf(t) === t.diameter / 2 && flatOf(t) > 0));
  assert.equal(flatOf({ use: 'ball', diameter: 0.5 }), 0);
});

test('how long passes take: over again for each layer of the metal over them, and what stands over a cutter that gets there', () => {
  // a floor at -0.5 with a wall round it, metal up to -0.2 over one half of it
  const nx = 200, ny = 100, cell = 0.01, metal = new Float32Array(nx * ny).fill(-0.5);
  for (let j = 0; j < ny; j++) for (let i = 100; i < nx; i++) metal[j * nx + i] = -0.2;
  const m = { X0: 0, Y0: 0, nx, ny, cell, metal }, way = (x0, x1) => ({ pts: [[x0, 0.5, -0.5], [x1, 0.5, -0.5]] });
  assert.ok(Math.abs(longOf([way(0.1, 0.7)], m, 0.05, 0.05).long - 0.6) < 1e-9);
  assert.ok(Math.abs(longOf([way(1.2, 1.8)], m, 0.05, 0.05).long - 6 * 0.6) < 1e-9);          // (0.3 of it, 0.05 at a time)
  assert.equal(longOf([way(0.1, 0.7), way(1.2, 1.8)], m, 0.05, 0.05).pieces, 2);
  // a ball in a place as wide as it is gets to the floor, one that is wider doesn't
  const box = [[0, 0, -0.5], [2, 0, -0.5], [0, 1, -0.5], [2, 1, -0.5]], wall = [[1.4, 0, 0], [1.4, 1, 0], [1.401, 0, 0], [1.6, 0, 0], [1.6, 1, 0], [1.599, 0, 0]], tri = new Float64Array([...box[0], ...box[1], ...box[2], ...box[1], ...box[3], ...box[2], ...wall.flat()]);
  const drop = dropper({ tri, faces: [{ index: 0, t0: 0, t: 2 }, { index: 1, t0: 2, t: 2 }], X0: 0, Y0: 0, X1: 2, Y1: 1 });
  const floor = { area: 0.02, cell: 0.02, faces: [{ index: 0, pts: [[1.49, 0.2, -0.5], [1.51, 0.2, -0.5], [1.51, 0.8, -0.5], [1.49, 0.8, -0.5]], nor: [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]], tris: [[0, 1, 2], [0, 2, 3]] }] };
  for (const [R, gets] of [[0.09, true], [0.12, false]]) { const l = overBall(floor, drop, R, 0, m); assert.ok(l.length && l.every(([a, h]) => a > 0 && (gets ? Math.abs(h - 0.3) < 1e-6 : h === -1)), `${R} ${JSON.stringify(l.slice(0, 3))}`); }
});

/** the part as it was drawn */
const drawn = (x, y) => {
  if (x > 0.6) return x > 1 && x < 1.6 && Math.abs(y) < 0.2 ? -(x - 1) / 2 : 0;
  const d = Math.hypot(x + 0.7, y);
  return -0.3 + Math.max(0, Math.min(0.3, 0.75 - d));
};
/** its program cut in a map of heights: {deep: into the part, rapid: through metal, minutes: of the cuts over the cone, ends: [x, inches, at feed] of each move over curves, left(places): the most that stays there} */
function cutOf(program) {
  const cell = 0.01, X0 = -2, Y0 = -1.2, nx = 400, ny = 240, map = new Float64Array(nx * ny), byT = new Map(TOOLS.map((t) => [t.tool, t]));
  const ends = [];
  let [p, g, F, t, head, deep, rapid, minutes] = [[0, 0, 5], 0, 0, null, '', 0, 0, 0];
  const stamp = (x, y, z, fast) => {
    if (z >= 0 || !t) return;
    const R = t.diameter / 2, { shape, corner_radius: c } = t.profile, r = shape === 'ball' ? R : shape === 'bull' ? c : 0;
    for (let j = Math.max(0, Math.ceil((y - R - Y0) / cell - 0.5)); j < ny && Y0 + (j + 0.5) * cell <= y + R; j++) for (let i = Math.max(0, Math.ceil((x - R - X0) / cell - 0.5)); i < nx && X0 + (i + 0.5) * cell <= x + R; i++) {
      const d = Math.hypot(X0 + (i + 0.5) * cell - x, Y0 + (j + 0.5) * cell - y);
      if (d > R - (fast ? 0.002 : 0)) continue;
      const e = Math.max(0, d - R + r), h = z + (r ? r - Math.sqrt(Math.max(0, r * r - e * e)) : 0), q = j * nx + i;
      if (h < map[q]) { if (fast) rapid = Math.max(rapid, map[q] - h); map[q] = h; }
    }
  };
  for (const line of program.split('\n')) {
    const h = /^\((.+): \d+\)$/.exec(line);
    if (h) head = h[1];
    const s = line.replace(/\([^)]*\)/g, ''), T = /T(\d+)/.exec(s), w = {};
    if (T) t = byT.get(+T[1]);
    for (const [, a, v] of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else w[a] = +v; }
    if (w.F) F = w.F;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w) || /G(?:10|28|43|53|5[4-9]|92)/.test(s)) continue;
    const to = [w.X ?? p[0], w.Y ?? p[1], w.Z ?? p[2]], cx = p[0] + (w.I || 0), cy = p[1] + (w.J || 0), r = Math.hypot(p[0] - cx, p[1] - cy), a0 = Math.atan2(p[1] - cy, p[0] - cx);
    let turn = g > 1 ? Math.atan2(to[1] - cy, to[0] - cx) - a0 : 0;
    if (g === 3) while (turn < 1e-6) turn += 2 * Math.PI; else if (g === 2) while (turn > -1e-6) turn -= 2 * Math.PI;
    const long = g > 1 ? Math.hypot(turn * r, to[2] - p[2]) : Math.hypot(to[0] - p[0], to[1] - p[1], to[2] - p[2]), n = Math.max(1, Math.ceil(long / 0.01));
    if (/MILL .*(?:FACE|SLOPE|CURVE)/.test(head)) { ends.push([to[0], long, g]); if (to[0] < 0.6) minutes += long / (g ? F : 100); }
    if (Math.min(p[2], to[2]) < 0) for (let i = 1; i <= n; i++) { const k = i / n; stamp(g > 1 ? cx + r * Math.cos(a0 + turn * k) : p[0] + (to[0] - p[0]) * k, g > 1 ? cy + r * Math.sin(a0 + turn * k) : p[1] + (to[1] - p[1]) * k, p[2] + (to[2] - p[2]) * k, !g); }
    p = to;
  }
  const at = (i, j) => [X0 + (i + 0.5) * cell, Y0 + (j + 0.5) * cell];
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { let low = Infinity; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) low = Math.min(low, drawn(...at(i + a, j + b))); deep = Math.max(deep, low - map[j * nx + i]); }
  return { deep, rapid, minutes, ends, left: (wanted) => { let most = 0; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [x, y] = at(i, j); if (wanted(x, y)) most = Math.max(most, map[j * nx + i] - drawn(x, y)); } return most; } };
}
const make = (tools, more = {}) => makeProgram(FOOT, { tools, material: 'aluminum', maxRpm: 3750, out: 'ngc', partial: true, few: false, ...more });
const noBulls = FEW.filter((t) => t.profile.shape !== 'bull');

test('the foot of a cone: a big ball over it and a round-cornered end mill along the floor, as exact as with small balls and sooner', () => {
  const [a, b] = [make(FEW), make(noBulls)], [now, was] = [cutOf(a.program), cutOf(b.program)];
  assert.ok(a.ok && b.ok, [...a.errors, ...b.errors].join());
  assert.ok(a.cuts.some((c) => /^CORNER-RADIUS MILL/.test(c.title)), a.cuts.map((c) => c.title).join());
  assert.ok(!b.cuts.some((c) => /^CORNER-RADIUS MILL/.test(c.title)));
  for (const c of [now, was]) { assert.ok(c.deep < 0.002, `${c.deep} into the part`); assert.ok(c.rapid < 0.002, `${c.rapid} of metal in a rapid`); }
  const foot = (x, y) => { const d = Math.hypot(x + 0.7, y); return d > 0.46 && d < 0.8; };
  assert.ok(now.left(foot) < was.left(foot) + 0.001, `${now.left(foot)} stays, ${was.left(foot)} before`);
  assert.ok(now.minutes < 0.9 * was.minutes, `${now.minutes} min, ${was.minutes} with balls alone`);
});

test('between two walls the ball stays down: hardly more way at feed than its passes are long', () => {
  const made = make(noBulls.filter((t) => t.profile.shape !== 'ball' || t.diameter < 0.13)), c = cutOf(made.program);
  assert.ok(made.ok && c.deep < 0.002 && c.rapid < 0.002, `${made.errors} ${c.deep} ${c.rapid}`);
  // the slope is 0.67 in long and 0.4 wide: as many inches as its passes, and the ones into its corners, take, and hardly any more to get there
  const feed = c.ends.filter(([x, , g]) => x > 0.7 && g).reduce((n, q) => n + q[1], 0), rapid = c.ends.filter(([x, , g]) => x > 0.7 && !g).length;
  assert.ok(feed < 40, `${feed} in at feed`);
  assert.ok(rapid < 130, `${rapid} rapid moves`);
  assert.ok(c.left((x, y) => x > 1.02 && x < 1.5 && Math.abs(y) < 0.15) < 0.0025, `${c.left((x, y) => x > 1.02 && x < 1.5 && Math.abs(y) < 0.15)}`);
});

test('the same part gives the same program again, and as conversational events as well', () => {
  assert.equal(make(FEW).program, make(FEW).program);
  const dp = make(FEW, { out: 'dp' });
  assert.ok(dp.ok && dp.cuts.some((c) => /^CORNER-RADIUS MILL/.test(c.title)), dp.errors.join());
});
