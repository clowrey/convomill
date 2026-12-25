// How long the machine takes for a move: speeding up, slowing down, tight arcs, corners.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MACHINE, cleanMachine, moveSeconds, pathSeconds } from '../../../planner/speeds-and-feeds/machine_time.js';
import { cleanCam } from '../../../planner/part_program.js';
import { lightCut } from '../../../planner/pockets/part_adaptive.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} and ${b}`), M = { rapid: 60, accel: 10 };
const sum = (l) => l.reduce((n, v) => n + v, 0);

test('one move: a trapezoid of speed, or a triangle when it is short', () => {
  // 10 in at 1 in/s: a tenth of a second longer for the speeding up and the slowing down
  near(moveSeconds(10, 0, M), 10.1);
  near(moveSeconds(10, 60, M, { stops: 1 }), 10.05);
  near(moveSeconds(10, 60, M, { stops: 0 }), 10);
  near(moveSeconds(10, 30, M, { stops: 0 }), 20);
  // no feed is faster than the machine
  near(moveSeconds(10, 300, M), moveSeconds(10, 0, M));
  near(moveSeconds(0.01, 0, M), 2 * Math.sqrt(0.01 / 10));
  assert.equal(moveSeconds(0, 10, M), 0);
});

test('round an arc only as fast as it can hold it', () => {
  near(moveSeconds(1, 90, { rapid: 100, accel: 10 }, { radius: 0.05, stops: 0 }), 1 / Math.sqrt(0.5));       // 42 in/min
  near(moveSeconds(1, 30, { rapid: 100, accel: 10 }, { radius: 0.05, stops: 0 }), 2);
});

test('a path: on without stopping where it goes on smoothly, nearly to a stop at a corner', () => {
  const line = (length, dir, feed = 60) => ({ length, feed, radius: 0, from: dir, to: dir }), X = [1, 0, 0], Y = [0, 1, 0];
  near(sum(pathSeconds([line(5, X), line(5, X)], M)), 10.1);
  const corner = sum(pathSeconds([line(5, X), line(5, Y)], M)), stop = 2 * moveSeconds(5, 60, M);
  assert.ok(corner > 10.13 && corner < stop, `${corner}, ${stop}`);
  // straight on, but from a feed to a rapid move
  near(sum(pathSeconds([line(5, X), line(5, X, 0)], M)), stop);
  // many short ones in a row can't be quicker than the machine speeds up over all of them
  near(sum(pathSeconds(Array.from({ length: 10 }, () => line(0.001, X)), M)), moveSeconds(0.01, 60, M), 1e-9);
  // and it is on its way to a stop long before the last one
  const list = [line(1, X), ...Array.from({ length: 10 }, () => line(0.001, X))];
  near(sum(pathSeconds(list, M)), moveSeconds(1.01, 60, M), 1e-9);
});

test('what the service says of the machine is cleaned, and no feed goes over it', () => {
  assert.deepEqual([cleanMachine(null), cleanMachine({ rapid: 'x', accel: -1 }), cleanMachine({ rapid: '60', accel: 10 })], [MACHINE, MACHINE, { ...M, change: 1 }]);
  // minutes a tool change takes, and speeds for good
  assert.deepEqual([cleanMachine({ change: 0 }).change, cleanMachine({ change: '4' }).change, cleanMachine({ change: -1 }).change, cleanMachine({ mine: { '7 steel clear': [0.9, 0, 0.5], '7': [1, 1, 1], '8 steel clear': [0, 0, 0.5], '9 steel clear': ['a', 1, 1], '6 steel clear': [900, 4], '5 steel clear': [1, 40, 0.5] } }).mine], [0, 4, 1, { '7 steel clear': [0.9, 0, 0.5] }]);
  assert.deepEqual([cleanCam({}).machine, cleanCam({ machine: { rapid: 200, accel: 5 } }).machine, cleanCam({ machine: { rapid: 200, accel: 5 } }, 'x', 0, null, M).machine], [MACHINE, { rapid: 200, accel: 5, change: 1 }, { ...M, change: 1 }]);
  const c = lightCut({ tool: { diameter: 0.5, comment: '' }, material: 'aluminum', deep: 1, slot: { rpm: 10000, feed: 60, tooth: 0.005, teeth: 4 }, limit: 10000, carbide: true, power: () => 1e9, most: 57 });
  assert.equal(c.feed, 57);
});
