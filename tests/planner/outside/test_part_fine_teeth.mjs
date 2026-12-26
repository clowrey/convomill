// A small gear with fine teeth: the thick cutter makes the outside, a thin one only the bottoms of the spaces between the teeth, and no way is gone where there is nothing left (node --test).
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { modules, checkLoad, wordsOf } from '../../../for-developers/check_load.mjs';
import { cutAll } from '../../../for-developers/check_sides.mjs';
import { ribsIn } from '../../../for-developers/check_ribs.mjs';
import { makeProgram } from '../../../planner/part_make.js';
import { besideWall, runsOf, wentLow, wallPath } from '../../../planner/pockets/part_pockets.js';
import { withBox, at, lengthOf } from '../../../planner/pockets/part_offset.js';

const m = await modules(new URL('../../..', import.meta.url).href);
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const line = (x0, y0, x1, y1) => withBox({ x0, y0, x1, y1 }), long = (l) => l.reduce((n, e) => n + lengthOf(e), 0);

test('14 fine teeth: the thin cutter is sooner done, takes no more than it stands, and the teeth come out as they were', () => {
  const part = JSON.parse(fs.readFileSync(fileNamed('part_fine_teeth.json'), 'utf8')), { min, max } = part.bounds, block = { min: [min[0] - 0.1, min[1] - 0.1, min[2] - 0.3], max: [max[0] + 0.1, max[1] + 0.1, 0.05] };
  const w = makeProgram(part, { tools: TOOLS, material: 'steel', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 }, out: 'ngc', partial: true, few: false, block });
  assert.deepEqual(w.errors, []);
  const all = { block, programs: [{ ...w, side: 'Top', face: '+Z' }] }, load = checkLoad(m, part, all, TOOLS, { material: 'steel', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, cell: 0.004 }), shape = cutAll(m, part, all, TOOLS, { cell: 0.004 });
  const thin = load.cuts.filter((c) => /^FINISH THE OUTLINE.*, ONLY NARROW PLACES$/.test(c.title));
  assert.equal(thin.length, 1, w.cuts.map((c) => c.title).join());
  assert.ok(thin[0].minutes < 42, `${thin[0].minutes} min`);                  // (46 as long as it went for the hair that two ways differ by, up and down again at every tooth)
  assert.ok(thin[0].air < 0.05 * thin[0].minutes, `${thin[0].air} of ${thin[0].minutes} min in the air`);
  assert.deepEqual(load.finds.map(wordsOf), []);
  assert.equal(shape.gouge, 0, `${shape.gougeAt}`);
  assert.ok(ribsIn(w.program, block, TOOLS, 0.004).worst < 1e-3);
});

test('two places near each other are one way, where it may go in between; those further apart, and what lies where it may not go, are not', () => {
  const loop = [line(0, 0, 4, 0), line(4, 0, 4, 4), line(4, 4, 0, 4), line(0, 4, 0, 0)], on = (x, y) => y < 1e-6 && ((x > 1 && x < 1.1) || (x > 1.4 && x < 1.5) || (x > 3 && x < 3.1)), over = (may) => ({ long: 0.4, may });
  assert.equal(runsOf(loop, on, 0.04).length, 3);
  const some = runsOf(loop, on, 0.04, over(() => true));
  assert.equal(some.length, 2);
  const whole = some.find((r) => long(r.pieces) > 0.5);
  assert.ok(at(whole.pieces[0], 0)[0] <= 0.96 + 1e-9 && at(whole.pieces.at(-1), 1)[0] >= 1.54 - 1e-9, 'with its ends');
  assert.equal(runsOf(loop, on, 0.04, over((x) => x < 1.2)).length, 3);
  // round the place where the curve begins, too
  assert.equal(runsOf(loop, (x, y) => (y < 1e-6 && x > 0.1 && x < 0.15) || (x < 1e-6 && y > 0.1 && y < 0.15), 0.04, over(() => true)).length, 1);
});

test('between two places the cutter goes a hair beside the wall that is made, gently off it and back, and never nearer to it', () => {
  // (round a tooth's tip: along a flank, over a small round, and on. The part is on the right of the way, as it goes round it)
  const H = 0.0075, r = 0.05, way = [line(0, 0, 0, 0.1), withBox({ cx: r, cy: 0.1, r, a0: Math.PI, sw: -Math.PI / 2 }), line(r, 0.1 + r, 0.2, 0.1 + r)], off = (x, y) => Math.min(...way.map((e) => { let least = 9; for (let i = 0; i <= 400; i++) { const [u, v] = at(e, i / 400); least = Math.min(least, Math.hypot(u - x, v - y)); } return least; })), outer = (x, y) => (y < 0.1 ? x <= 1e-6 : x > r ? y >= 0.1 + r - 1e-6 : Math.hypot(x - r, y - 0.1) >= r - 1e-6);
  const got = besideWall(way, H, 1, outer);
  assert.ok(got);
  let from = [0, 0], beside = 0;
  for (const e of got) {
    const [a, b] = [at(e, 0), at(e, 1)];
    assert.ok(Math.hypot(a[0] - from[0], a[1] - from[1]) < 1e-6, 'one way');
    for (const t of [0.2, 0.5, 0.8]) assert.ok(outer(...at(e, t)) && off(...at(e, t)) < H + 2e-4);
    if ([a, b].every((q) => Math.abs(off(...q) - H) < 1e-4)) beside += lengthOf(e);
    from = b;
  }
  assert.ok(Math.hypot(from[0] - 0.2, from[1] - 0.1 - r) < 1e-6, 'it ends on the wall');
  assert.ok(beside > long(way) - 0.06, `${beside} of ${long(way)}`);
  assert.equal(besideWall([line(0, 0, 0, 0.12)], H, 1, () => true), null, 'too short to go faster in it');
  assert.equal(besideWall([line(0, 0, 0, 0.1), line(0, 0.1, 0.1, 0.1)], H, 1, () => true), null, 'a sharp corner');
  assert.equal(besideWall(way, H, 1, (x) => x > -0.005), null, 'no room');
  // in a run, and in one that goes all the way round
  const loop = [line(0, 0, 4, 0), line(4, 0, 4, 4), line(4, 4, 0, 4), line(0, 4, 0, 0)], on = (x, y) => y < 1e-6 && ((x > 1 && x < 1.1) || (x > 1.4 && x < 1.5)), beside1 = (pieces) => besideWall(pieces, H, 1, () => true), low = (pieces) => pieces.flatMap((e) => [at(e, 0)[1], at(e, 1)[1]]).filter((y) => y < 0.1);
  const [run] = runsOf(loop, on, 0.04, { long: 0.5, may: () => true, beside: beside1 });
  assert.ok(!run.closed && Math.abs(Math.max(...low(run.pieces)) - H) < 1e-9 && at(run.pieces[0], 0)[1] === 0);
  const [all] = runsOf(loop, (x, y) => !(y < 1e-6 && x > 2 && x < 2.3), 0.04, { long: 0.5, may: () => true, beside: beside1 });
  assert.ok(all.closed && Math.abs(Math.max(...low(all.pieces)) - H) < 1e-9);
  assert.ok(Math.abs(long(all.pieces) - 16) < 0.01);
});

test('where a cutter went at its lowest, as lines and arcs', () => {
  const path = [{ g: 0, x: 0, y: 0 }, { g: 0, z: 0.1 }, { g: 1, z: -0.1 }, { g: 1, x: 1, y: 0 }, { g: 1, z: -0.2 }, { g: 1, x: 2, y: 0 }, { g: 2, x: 3, y: -1, cx: 2, cy: -1 }, { g: 1, x: 3, y: -2, z: -0.1 }, { g: 1, x: 5, y: -2 }], went = wentLow(path);
  assert.equal(went.length, 2);
  assert.ok(Math.abs(long(went) - 1 - Math.PI / 2) < 1e-9);
  assert.ok(went.every((e) => e.sw === undefined || e.sw > 0));
});

test('round a part, a way that takes next to nothing in a corner is left out, and the next one takes that too', () => {
  // (a square corner after a 1 in cutter, with a 0.25 one. All ways that take something are there, from the outside in, and the last of them always)
  const S = 2, walls = [line(-S, -S, S, -S), line(S, -S, S, S), line(S, S, -S, S), line(-S, S, -S, -S)], n = 100, cellAt = (x, y) => Math.max(0, Math.min(n - 1, Math.floor((y + S) / (2 * S) * n))) * n + Math.max(0, Math.min(n - 1, Math.floor((x + S) / (2 * S) * n)));
  const p = { outline: true, outside: () => true, z: -0.1, walls, open: null, blocked: (x, y) => Math.max(Math.abs(x), Math.abs(y)) > S, solid: (x, y) => Math.max(Math.abs(x), Math.abs(y)) > S, cells: new Uint8Array(n * n).fill(1), cellAt, bounds: { x0: -S, y0: -S, x1: S, y1: S }, box: { x0: -S, y0: -S, x1: S, y1: S } };
  const ways = (step) => { const path = wallPath(p, { tool: 0.25, fin: 0.01, left: 0.01, rough: 1, rest: true, step, deep: 0.2, pass: 0.2, from: 0, gap: 0.1, clear: 0.15 }), off = new Set(); let [x, y] = [0, 0]; for (const q of path) { [x, y] = [q.x ?? x, q.y ?? y]; if (q.f === 'cut' && x > 0 && y > 0) off.add((S - Math.max(x, y)).toFixed(3)); } return [...off].map(Number).sort((a, b) => b - a); };
  const deepest = (Math.SQRT2 - 1) * (0.5 - 0.125);          // (so far from its last way a cutter still finds something)
  for (const step of [0.05, 0.1, 0.15]) {
    const got = ways(step);
    assert.ok(Math.abs(got.at(-1) - 0.135) < 1e-6, `${step}: ${got}`);
    assert.ok(got[0] < 0.135 + deepest, `${step}: ${got}`);
    got.slice(1).forEach((d, i) => assert.ok(got[i] - d < step + 1e-6, `${step}: ${got}`));
  }
  assert.equal(ways(0.1).length, 2);
  assert.equal(ways(0.15).length, 1, 'the outer one would take 0.005 of a step of 0.15');
});
