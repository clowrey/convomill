// fewer tool changes (planner/other-ways/part_fewer.js): node --test test_part_fewer.mjs
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fewerTools, minutesOf } from '../../../planner/other-ways/part_fewer.js';
import { makeProgram } from '../../../planner/part_make.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
test('how long a program takes, and how often it changes the tool', () => {
  const m = { rapid: 100, accel: 1e4 };                 // (as good as at once)
  near(minutesOf('G20\nT1 M6 G43 H1\nS1000 M3\nG0 X0 Y0 Z1\nG1 Z0 F10\nX10\nG0 Z1\nM30\n', m).minutes, (1 / 100) * 2 + 0.1 + 1, 0.01);
  near(minutesOf('G20\nG1 X0 F10\nG2 X2 Y0 I1 J0\nG3 X0 Y0 I-1 J0\n', m).minutes, 2 * Math.PI / 10, 0.005);          // two half circles
  near(minutesOf('G20\nG1 X1 F10\nG2 X1 Y0 I-1 J0\n', m).minutes, 0.1 + 2 * Math.PI / 10, 0.005);          // a whole one
  near(minutesOf('G21\nG1 X254 F254\nG4 P30\n', m).minutes, 1.5, 0.005);
  // three pipe threads, each one line of the program: over 4 minutes, as the time line has them (it once said 4 minutes for a program that takes 11)
  const pipe = 'G0 Z0.1\no<dp_npt_thread_mill> call [3] [0.75] [0.4032] [0.037] [0] [-0.35] [0.1] [0.1] [1.7899] [0] [0] [2] [1] [5.46] [30]\n';
  near(minutesOf(`G20\n(T21 0.3125 SIM TOOL)\nT21 M6 G43 H21\n(THREAD MILL 1/8-27 NPT: 3)\n${pipe.repeat(3)}`, { rapid: 100, accel: 10 }).minutes, 4.3, 0.4);
  assert.equal(minutesOf('T1 M6\nG0 X1\nT2 M6 G43 H2\nG0 X2\n(T3 M6)\n').changes, 2);
  assert.ok(minutesOf('G20\nG1 X1 F60\nX0\nX1\nX0\n', { rapid: 100, accel: 1 }).minutes > 1.5 * minutesOf('G20\nG1 X1 F60\nX0\nX1\nX0\n', m).minutes, 'it speeds up and slows down');
});

const T = (tool, diameter, use = 'mill') => ({ tool, diameter, use });
/** a pretend planner: cuts with their minutes for each tool; a cut with one that is too big for it leaves metal */
const planner = (cuts) => (over) => {
  const plan = { errors: [], left: [], cuts: cuts.map((c) => { const tool = (over[c.key] && c.choices.find((t) => t.tool === over[c.key].tool)) || c.tool; if (c.most && tool.diameter > c.most) plan1.push(c.key); return { ...c, tool, notes: c.notes || [] }; }) };
  plan.left = plan1.splice(0).map((k) => ({ text: `0.1 stays uncut in ${k}` }));
  return plan;
};
const plan1 = [];
const clock = (p) => ({ minutes: p.cuts.reduce((n, c) => n + c.takes / c.tool.diameter, 0), changes: new Set(p.cuts.map((c) => c.tool.tool)).size });
test('a cutter whose cuts others can make is left out, when that is done sooner', () => {
  const all = [T(1, 1), T(2, 0.5), T(3, 0.25), T(9, 0.25, 'drill')], cut = (key, tool, takes, x = {}) => ({ key, tool: all.find((t) => t.tool === tool), choices: all.filter((t) => t.use === 'mill'), takes, ...x });
  const again = planner([cut('pocket', 1, 2), cut('walls', 2, 0.5, { most: 0.5 }), cut('small', 3, 0.2, { most: 0.25 }), { ...cut('drill', 9, 0.1), choices: [all[3]] }]);
  const run = (change, over = {}) => { const r = fewerTools(again(over), over, { again, clock, change }); return r.plan.cuts.map((c) => c.tool.tool); };
  assert.deepEqual(run(0.1), [1, 2, 3, 9]);                // a changer: each cut its own
  assert.deepEqual(run(2), [1, 3, 3, 9]);                  // by hand: the small one is in it anyway, and makes the walls too
  assert.deepEqual(run(20), [3, 3, 3, 9]);
  assert.deepEqual(run(20, { pocket: { tool: 1 } }), [1, 3, 3, 9]);          // somebody chose that one
});

test('no ball is left out over curved faces that only it gets to', () => {
  const balls = [T(4, 0.25, 'ball'), T(5, 0.06, 'ball')], over = {}, reach = (small) => (o) => {
    const p = planner([{ key: 'faces', tool: balls[0], choices: balls, takes: 1 }, { key: 'corners', tool: balls[1], choices: balls, takes: 0.01 }])(o);
    p.cuts[1].misses = [[7, p.cuts[1].tool.tool === 5 ? 0.01 : small]];
    return p;
  }, run = (small) => fewerTools(reach(small)(over), over, { again: reach(small), clock, change: 5 }).plan.cuts.map((c) => c.tool.tool);
  assert.deepEqual(run(0.06), [4, 4]);          // (the big one gets about as far)
  assert.deepEqual(run(0.08), [4, 5]);
});

const FIXTURE = (name) => JSON.parse(fs.readFileSync(fileNamed(`${name}.json`), 'utf8'));
test('a real part: fewer tools, nothing left on that was not before, and it says so', () => {
  const tools = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [11, 0.75, '3/4 end mill'], [24, 0.201, '[DRILL 118] #7'], [25, 0.266, '[DRILL 118] H'], [26, 0.25, '1/4-20 tap']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
  const made = (change) => makeProgram(FIXTURE('part_pockets'), { tools, machine: { rapid: 100, accel: 10, change } }), many = made(0), few = made(4);
  assert.ok(many.ok && few.ok, [...many.errors, ...few.errors].join());
  assert.equal(many.fewer, undefined);
  assert.ok(few.tools.length < many.tools.length, `${few.tools} and ${many.tools}`);
  assert.ok(few.fewer.changes > 0 && few.fewer.minutes > 0);
  assert.deepEqual(few.cuts.map((c) => c.title.replace(/^CORNERS OF .*/, '')).filter(Boolean).length > 0, true);
});

test('with few cutters a hole that a thin one winds itself down into for minutes is made by the widest that goes in: straight down, and once round', () => {
  const part = { notes: [], edges: [], holding: [], threads: [], ...JSON.parse(fs.readFileSync(fileNamed('part_deep.json'), 'utf8')) }, mill = (tool, diameter) => ({ tool, diameter, comment: `${diameter} end mill, carbide` });
  const made = makeProgram(part, { tools: [mill(1, 0.125), mill(2, 0.1875), mill(3, 0.5)], material: 'aluminum', partial: true, clock: true }), hole = made.cuts.find((c) => c.title === 'BORE 0.201');
  assert.ok(made.ok, made.errors.join());
  assert.equal(hole.tool, 2);
  // (with the thin one it was 15.8)
  assert.ok(made.clock.minutes < 10, `${made.clock.minutes} minutes`);
  // one that somebody picked stays
  const own = makeProgram(part, { tools: [mill(1, 0.125), mill(2, 0.1875), mill(3, 0.5)], material: 'aluminum', partial: true, over: { 'bore 0.201': { tool: 1 } } });
  assert.equal(own.cuts.find((c) => c.title === 'BORE 0.201').tool, 1);
});
