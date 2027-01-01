// The last cuts as they are seen on the part: where the cut along a wall begins and ends, in how many layers it goes, and what comes last on a floor. Read from the programs, not from the plan.
//   node --test test_last_pass.mjs
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../../planner/part_make.js';
import { boreWay } from '../../../planner/part_post.js';
import { lapped } from '../../../planner/pockets/part_pockets.js';
import { lastPass, passFor } from '../../../planner/tools/part_reach.js';

const mill = (tool, diameter, comment) => ({ tool, diameter, comment }), MILLS = [mill(1, 0.125, '1/8 end mill'), mill(3, 0.25, '1/4 end mill'), mill(5, 0.375, '3/8 end mill'), mill(7, 0.5, '1/2 end mill'), mill(9, 0.75, '3/4 end mill')];
const OTHERS = [mill(22, 0.5, '1/2 90-deg spot drill'), mill(15, 0.25, '[DRILL 118] 1/4 drill')];
const make = (name, tools = MILLS, o = {}) => {
  const part = { notes: [], edges: [], holding: [], threads: [], ...JSON.parse(fs.readFileSync(fileNamed(`${name}.json`), 'utf8')) };
  delete part.tight;
  const m = makeProgram(part, { tools: [...tools, ...OTHERS], material: 'aluminum', few: false, ...o });
  assert.ok(m.ok, m.errors.join());
  return m.program;
};
/** the moves under each heading: [{title, moves: [{g, from, to, r, sw: how far round, to the left more than 0}]}] */
function cutsOf(program) {
  const out = [];
  let [at, cut] = [[0, 0, 9], null];
  for (const line of program.split('\n')) {
    if (/^\(.*: \d+\)$/.test(line)) { out.push(cut = { title: line.slice(1, -1), moves: [] }); continue; }
    if (/M6/.test(line)) cut = null;
    const m = /^G([0123]) /.exec(line);
    if (!m) continue;
    const w = Object.fromEntries([...line.matchAll(/([XYZIJ])(-?\d*\.?\d+)/g)].map(([, a, v]) => [a, +v])), to = [w.X ?? at[0], w.Y ?? at[1], w.Z ?? at[2]], e = { g: +m[1], from: at, to };
    if (e.g > 1) {
      const c = [at[0] + (w.I || 0), at[1] + (w.J || 0)], turn = Math.atan2(to[1] - c[1], to[0] - c[0]) - Math.atan2(at[1] - c[1], at[0] - c[0]), full = 2 * Math.PI;
      e.r = Math.hypot(at[0] - c[0], at[1] - c[1]);
      e.sw = e.g === 3 ? ((turn % full) + full) % full || full : -((((-turn) % full) + full) % full || full);
    }
    if (cut) cut.moves.push(e);
    at = to;
  }
  return out;
}
const WALL = /^(WALLS|FINISH|BORE)/, off = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), quarter = (m) => m.g > 1 && Math.abs(Math.abs(m.sw) - Math.PI / 2) < 0.02 && m.r < 0.101;
/** where a way round a wall comes on, and comes off, along quarter circles: [[on, off], ...] */
function ends(moves) {
  const out = [];
  for (let i = 0; i < moves.length; i++) {
    if (!quarter(moves[i]) || i && moves[i - 1].g > 1) continue;
    let k = i + 1;
    while (k < moves.length && moves[k].g && Math.abs(moves[k].to[2] - moves[i].to[2]) < 1e-6) k += 1;
    if (k - i > 2 && quarter(moves[k - 1])) out.push([moves[i].to, moves[k - 1].from]);
  }
  return out;
}

test('the last cut round a wall goes on a little over its beginning before it comes off', () => {
  let n = 0;
  for (const name of ['part_outline', 'part_tight', 'part_deep']) for (const c of cutsOf(make(name)).filter((q) => WALL.test(q.title))) for (const [on, end] of ends(c.moves)) { n += 1; assert.ok(off(on, end) > 0.015, `${name}, ${c.title}: on and off the wall at ${on.join(' ')}`); }
  assert.ok(n >= 8, `${n} of them`);
  // round a square of 1 from the middle of a side, and round a small one no further than a quarter of the cutter
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x0, y0], i, all) => ({ x0, y0, x1: all[(i + 1) % 4][0], y1: all[(i + 1) % 4][1] })), { way, end, h } = lapped(square, 0, 0.5, 0.5);
  assert.ok(off(end, [0.56, 0]) < 1e-9 && off(h, [1, 0]) < 1e-9 && way.length === 6);
  assert.ok(off(lapped(square, 0, 0.5, 0.125).end, [0.53125, 0]) < 1e-9);
});

test('a bore: round its wall, on over the beginning and off it, to either side and against the feed', () => {
  for (const against of [false, true]) for (const d of [0.9, 1.3, 2.1]) {
    const moves = boreWay({ d, tool: { diameter: 0.5 }, feed: 10, pitch: 0.1, step: 0.2 }, { x: 1, y: 2, z: -0.5, from: 0.1 }, against), rf = d / 2 - 0.25, far = moves.map((m) => Math.hypot(m.x - 1, m.y - 2)), on = far.findIndex((r) => Math.abs(r - rf) < 1e-9);
    assert.ok(far.every((r) => !(r > rf + 1e-9)) && moves[on + 1].full, `${d}: once round`);
    const [a, b, last] = [moves[on], moves[on + 2], moves[on + 3]];
    assert.ok(Math.abs(far[on + 2] - rf) < 1e-9 && off([a.x, a.y], [b.x, b.y]) > 0.03 && far[on + 3] < rf - 0.02 && moves.length === on + 4);
    // (off the wall without a bend: both circles have their middles on one line with the place where it comes off)
    assert.ok(Math.abs((last.cx - 1) * (b.y - 2) - (last.cy - 2) * (b.x - 1)) < 1e-9 && Math.abs(Math.hypot(last.x - last.cx, last.y - last.cy) - Math.hypot(b.x - last.cx, b.y - last.cy)) < 1e-9);
  }
});

test('it begins where nobody sees it: round a sharp corner of a plate, not in the middle of its longest side', () => {
  const c = cutsOf(make('part_tight', MILLS, { block: { min: [-2.1, -1.6, -0.75], max: [2.1, 1.6, 0.03] } })).find((q) => /^FINISH THE OUTLINE 4\.000/.test(q.title)), [x, y] = c.moves.find(quarter).to;
  assert.ok(Math.abs(x) > 2 && Math.abs(y) > 1.5, `begins at ${x} ${y}`);
});

test('a wall as deep as the edges are long is finished at once, a deeper one in layers, and none deeper than the edges that the comment says', () => {
  const levels = (tools, o) => { const c = cutsOf(make('part_outline', [MILLS[0], ...tools], o)).find((q) => /^FINISH/.test(q.title)); return new Set(c.moves.filter((m) => m.g && Math.abs(m.from[2] - m.to[2]) < 1e-9 && off(m.from, m.to) > 0.2).map((m) => m.to[2])).size; };
  assert.equal(levels([MILLS[2]]), 1, '0.77 deep with 3/8');
  assert.ok(levels([MILLS[1]]) > 1, 'with 1/4');
  assert.ok(levels([mill(5, 0.375, '3/8 end mill 0.5 loc')]) > 1, 'with short edges');
  assert.ok(levels([MILLS[2]], { fast: false }) > 1, 'nor where deep cuts are switched off');
  const [half, short, long] = [mill(7, 0.5, '1/2 end mill'), mill(7, 0.5, '1/2 end mill 0.6 loc'), mill(7, 0.5, '1/2 end mill 3 loc')];
  assert.deepEqual([0.5, 1.25, 1.3].map((h) => lastPass(half, h, 0.75)), [0.75, 1.25, 0.75]);
  assert.deepEqual([lastPass(short, 0.7, 0.75), lastPass(long, 1.5, 0.75), lastPass(long, 1.6, 0.75)], [passFor(short, 0.75), 1.5, 0.75]);
});

test('no wall is finished at once where the cutter would have to go straight down in a narrow place for that: its chips would stay in there', () => {
  const part = JSON.parse(fs.readFileSync(fileNamed('part_undercut.json'), 'utf8')).tclosed, tools = [...MILLS, ...OTHERS];
  const down = (o) => { const m = makeProgram({ notes: [], edges: [], holding: [], threads: [], ...part }, { tools, material: 'aluminum', few: false, ...o }); assert.ok(m.program, m.errors.join()); return Math.max(...cutsOf(m.program).filter((c) => WALL.test(c.title)).flatMap((c) => c.moves).filter((q) => q.g === 1 && off(q.from, q.to) < 1e-9).map((q) => q.from[2] - q.to[2])); };
  assert.ok(down({}) < 0.45 && down({}) > 0.1, `${down({})} straight down`);
});

test('a floor comes last, in a light pass of its own over all of it: nothing but that comes down on it', () => {
  const c = cutsOf(make('part_deep')).find((q) => /^OPEN POCKET 4\.000/.test(q.title)), low = Math.min(...c.moves.map((m) => m.to[2])), down = c.moves.filter((m) => m.to[2] < m.from[2] - 1e-6 && m.to[2] < low + 1e-6);
  assert.ok(Math.abs(low + 0.5) < 1e-6);
  assert.equal(down.length, 1, 'once down on the floor');
  const first = c.moves.indexOf(down[0]), before = Math.min(...c.moves.slice(0, first).map((m) => m.to[2]));
  assert.ok(before > low + 0.004 && before < low + 0.0101, `cleared to ${before}`);
  assert.ok(c.moves.slice(first).every((m) => !m.g || m.to[2] < low + 0.011), 'and nothing else after it');
});
