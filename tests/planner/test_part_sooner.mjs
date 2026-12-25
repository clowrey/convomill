// What makes planning quicker must not make another program of it: the quick ways held against the plain ones, bit by bit and letter by letter (node --test).
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hypot, hypot3 } from '../../planner/length.js';
import { Tops } from '../../planner/check/tops.js';
import { boundsIn, placePart, freshPart } from '../../planner/part_geom.js';
import { Planned } from '../../planner/sides/planned_once.js';
import { makeNeeded } from '../../planner/sides/part_whole.js';
import { makeProgram } from '../../planner/part_make.js';

let seed = 11;
const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
const FIXTURE = (n) => { const all = JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8')); return { edges: [], ...(all.part || all) }; };
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill, 0.75 loc'], [7, 0.5, '1/2 end mill'], [15, 0.25, '[DRILL 118] 1/4 drill'], [16, 0.201, '[DRILL 118] #7'], [22, 0.5, '[CHAMFER 90] 1/2 chamfer mill'], [31, 0.25, '[BALL] 1/4 ball end mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const said = (m) => JSON.stringify([m.ok, m.program, m.errors, m.warnings, m.tools, m.cuts, m.list, m.holdings, m.ways, m.check, m.clock]);

test('how long two or three numbers are is what Math.hypot says, to its last bit', () => {
  for (let i = 0; i < 200000; i++) { const e = 10 ** rnd(-9, 4), a = rnd(-e, e), b = rnd(-1, 1), c = rnd(-e, e); assert.ok(hypot(a, b) === Math.hypot(a, b) && hypot3(a, b, c) === Math.hypot(a, b, c), `${a} ${b} ${c}`); }
  for (const [a, b] of [[0, 0], [1, 0], [0, -2], [Infinity, 1], [NaN, 0], [1e-300, 1e-300]]) assert.ok(Object.is(hypot(a, b), Math.hypot(a, b)) && Object.is(hypot3(a, b, 0), Math.hypot(a, b, 0)));
});

test('a map that is cut down in stretches is the one that is cut down square by square', () => {
  for (const nx of [7, 64, 131, 300]) {
    const ny = 9, map = Float32Array.from({ length: nx * ny }, () => rnd(-1, 0)), plain = map.slice(), tops = new Tops(nx, ny);
    for (let n = 0; n < 3000; n++) {
      const j = Math.floor(rnd(0, ny - 1e-9)), i0 = Math.floor(rnd(0, nx - 1e-9)), i1 = Math.min(nx - 1, i0 + Math.floor(rnd(-2, nx))), z = rnd(-1.2, 0);
      tops.lower(map, j, i0, i1, z, Math.fround(z));
      for (let i = i0; i <= i1; i++) if (z < plain[j * nx + i]) plain[j * nx + i] = z;
    }
    assert.deepEqual(map, plain);
  }
});

test('the box round a part is the one it is placed in', () => {
  const part = FIXTURE('part_pads');
  for (const face of ['+Z', '-Z', '+X', '-Y']) for (const origin of ['corner', 'center', 'model']) assert.deepEqual(boundsIn(part, { name: 'a', face, origin }), placePart(part, { name: 'a', face, origin }, 'inch').bounds);
});

test('a holding that is taken from before is the one that planning it gives, and so is what comes after it', () => {
  const part = FIXTURE('part_pads'), at = { ...part, everySide: true, setups: [part.setups[0]], holding: [] }, o = { tools: TOOLS, out: 'ngc', partial: true, heights: true, clock: true, paths: true, setup: part.setups[0].name };
  let made = 0;
  const say = () => { made += 1; }, once = new Planned(), first = once.make(at, ['-Z'], { ...o, after: ['-Z'] }, [], say), asked = made;
  assert.ok(first.ok && asked > 0);
  const again = once.make(at, [], { ...o, alone: true }, ['alone'], say);
  assert.equal(made, asked, 'it was planned again');
  assert.equal(said(again), said(makeProgram(freshPart(at), { ...o, fresh: true })));
  // (another choice now: what was left out is made up for)
  const own = freshPart(at), few = { ...o, few: false };
  makeProgram(own, { ...o, fresh: true });
  assert.equal(said(once.make(at, [], few, [], say)), said(makeProgram(own, { ...few, fresh: true })));
  // (with other tools it is another one)
  const less = new Planned();
  less.make(at, ['-Z'], { ...o, after: ['-Z'] }, [], () => {});
  assert.equal(said(less.make(at, [], { ...o, tools: TOOLS.slice(1) }, [], () => {})), said(makeProgram(freshPart(at), { ...o, tools: TOOLS.slice(1), fresh: true })));
  // (and on a machine that speeds up more slowly: its feeds are other ones, slow_in_time.js)
  const slow = { ...o, machine: { rapid: 100, accel: 1 } }, quick = { ...slow, machine: { rapid: 100, accel: 40 } }, mill = new Planned(), was = mill.make(at, ['-Z'], { ...quick, after: ['-Z'] }, [], () => {}), now = mill.make(at, [], slow, [], () => {});
  assert.equal(said(now), said(makeProgram(freshPart(at), { ...slow, fresh: true })));
  assert.notEqual(was.program, now.program);
});

test('out of a bigger block, with a slab under it, it matters whether the other side comes after this one: then nothing is taken from before', () => {
  const part = FIXTURE('part_pads'), at = { ...part, everySide: true, setups: [part.setups[0]], holding: [] }, b = boundsIn(part, part.setups[0]), block = { min: [b.min[0] - 1, b.min[1] - 1, b.min[2] - 0.5], max: [b.max[0] + 1, b.max[1] + 1, b.max[2]] };
  const o = { tools: TOOLS, out: 'ngc', partial: true, heights: true, clock: true, paths: true, block, setup: part.setups[0].name }, both = new Planned(), first = both.make(at, ['-Z'], { ...o, after: ['-Z'] }, [], () => {}), alone = both.make(at, [], o, [], () => {});
  assert.equal(said(alone), said(makeProgram(freshPart(at), { ...o, fresh: true })));
  assert.notEqual(first.program, alone.program);
});

test('the first holding of a whole part is its program from the top, where nothing speaks against it', () => {
  const part = FIXTURE('part_cross_arms'), b = boundsIn(part, part.setups[0]), e = 1.6, o = { tools: TOOLS, out: 'ngc', leave: true, block: { min: [b.min[0] - e, b.min[1] - e, b.min[2]], max: [b.max[0] + e, b.max[1] + e, b.max[2]] }, clamps: { size: [1, 1.5, 0.75], at: null } };
  const start = Planned.prototype.start, sooner = said(makeNeeded(part, o));
  Planned.prototype.start = () => {};
  try { assert.equal(sooner, said(makeNeeded(part, o))); } finally { Planned.prototype.start = start; }
});
