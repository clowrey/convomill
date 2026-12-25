// which tries of the search for a better program need no planning (planner/other-ways/part_doomed.js), and that leaving them out loses nothing: node --test test_part_doomed.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { doomed, leavesMore, placeOf } from '../../../planner/other-ways/part_doomed.js';
import { fewerTools } from '../../../planner/other-ways/part_fewer.js';
import { makeProgram } from '../../../planner/part_make.js';
import { waysOf } from '../../../planner/other-ways/part_ways.js';
import { PART } from '../../helpers/cuts_page.mjs';

const mill = (tool, diameter) => ({ tool, diameter, use: 'mill' }), [A, B, C, D] = [mill(1, 0.0625), mill(2, 0.125), mill(3, 0.25), mill(4, 0.5)], ALL = [A, B, C, D];
const cut = (key, kind, tool, more = {}) => ({ key, kind, tool, title: key, choices: ALL, notes: [], at: [], ...more });
/** a plan as the search has it, its cuts with their minutes */
const best = (cuts, over = {}) => ({ plan: { cuts, errors: [], left: [] }, over, time: { minutes: cuts.reduce((n, c) => n + (c.long || 0), 0), takes: (c) => c.long || 0 } });

test('a place is the same one whichever of its cuts it is', () => {
  assert.deepEqual(['pocket 1 2 3', 'walls 1 2 3', 'pocket 1 2 3 rest 1', '2|walls 1 2 3', 'edge', 'outline rest 2'].map(placeOf), ['1 2 3', '1 2 3', '1 2 3', '2|1 2 3', 'outline', 'outline']);
});

test('a wider cutter along the walls, where that is known to leave rounder corners', () => {
  const sharp = cut('walls 1 1 1', 'walls', A, { shape: { corner: 0, soft: false } }), round = cut('walls 2 2 1', 'walls', B, { shape: { corner: 0.125, soft: false } });
  assert.ok(leavesMore(sharp, B));
  assert.ok(!leavesMore(sharp, B, {}, false), 'fewer tools may cost a corner a little: that is looked at');
  assert.ok(!leavesMore(sharp, B, { 'pocket 1 1 1 rest 1': { tool: 1 } }), 'with a small one for its corners it is planned');
  assert.ok(!leavesMore(round, C) && leavesMore(round, D) && leavesMore(round, D, {}, false));
  assert.ok(!leavesMore(cut('walls 3 3 1', 'walls', A, { shape: { corner: 0, soft: true } }), B) && !leavesMore(cut('pocket 1 1 1', 'pocket', A), B) && !leavesMore(sharp, A));
});

test('a ball that gets to less, unless one as wide goes there anyway', () => {
  const ball = (tool, diameter) => ({ tool, diameter, use: 'ball' }), [a, b] = [ball(5, 0.125), ball(6, 0.25)], region = { area: 2, left: new Map([[0.125, 0.005], [0.25, 0.2]]) };
  const c = cut('ball 0.125', 'surface', a, { ends: [region], curves: [region] });
  assert.ok(leavesMore(c, b, {}, true, [c]));
  assert.ok(!leavesMore(c, b, {}, true, [c, cut('ball 0.250', 'surface', b)]));
  assert.ok(!leavesMore(c, ball(7, 0.5), {}, true, [c]), 'one that nobody has looked at is planned');
});

test('what a try has come to is remembered: the same swap, and any wider cutter after one that left more', () => {
  const k = doomed({ change: 2 }), now = best([cut('pocket 1 1 1', 'pocket', C, { long: 3 }), cut('outline', 'outline', D, { long: 1 }), cut('edge', 'edge', B, { long: 1 })]), swap = (key, t) => ({ [key]: { tool: t.tool } });
  assert.equal(k.cant(now, swap('edge', C), true), null);
  k.learn(now, swap('edge', C), { bad: true, exact: true });
  assert.deepEqual([k.cant(now, swap('edge', C), true), k.cant(now, swap('edge', D), true)], [{ bad: true }, { bad: true }]);
  assert.equal(k.cant(now, swap('edge', C), false), null, 'held to every corner it was not good: that says nothing where it is not held to them');
  // 5 minutes longer, and one change saved: 3 longer. When the other tool is in the program for something else the change is not saved
  k.learn(now, swap('outline', B), { minutes: now.time.minutes + 5 });
  assert.ok(Math.abs(k.cant(now, swap('outline', B), true).more - 3) < 1e-9);
  assert.equal(k.cant(now, { 'spot': { mill: true } }, true), null, 'what isn\'t a swap of tools is planned');
});

test('several cuts at once with wider ones that left more: not again with all of them wider still; and no sharp corner rounder than the roundest', () => {
  const k = doomed({ change: 2 }), a = cut('walls 1 1 1', 'walls', A, { long: 2, shape: { corner: 0, soft: true } }), b = { ...a, key: 'walls 2 2 1' }, now = best([a, b]), both = (s, t) => ({ [a.key]: { tool: s.tool }, [b.key]: { tool: t.tool } });
  k.learn(now, both(B, B), { bad: true, exact: true });
  assert.deepEqual([k.cant(now, both(C, C), true), k.cant(now, both(C, B), true)], [{ bad: true }, { bad: true }]);
  assert.equal(k.cant(now, { [a.key]: { tool: C.tool } }, true), null, 'which of them it was isn\'t known');
  const sharp = best([{ ...a, shape: { corner: 0, soft: false } }]), wide = doomed({ change: 2, round: () => 0.125 });
  assert.equal(wide.cant(sharp, { [a.key]: { tool: B.tool } }, false), null);
  assert.deepEqual(wide.cant(sharp, { [a.key]: { tool: C.tool } }, false), { bad: true });
});

test('one so much smaller that no saved change makes up for it', () => {
  const k = doomed({ change: 2 }), now = best([cut('outline', 'outline', D, { long: 6 }), cut('drill 0.2', 'drill', { tool: 9, diameter: 0.2, use: 'drill' }, { long: 1 })]);
  assert.ok(k.cant(now, { outline: { tool: 1 } }, true).more > 10);
  assert.equal(doomed({ change: 60 }).cant(best([cut('outline', 'outline', D, { long: 1 }), cut('edge', 'edge', A, { long: 1 })]), { outline: { tool: 1 } }, true), null, 'an hour for a change is worth it');
  assert.equal(k.cant(best([cut('outline', 'outline', C, { long: 6 })]), { outline: { tool: 2 } }, true) === null, false);
  // (one that is only a little smaller can be the quicker one)
  const E = mill(5, 0.2), near = best([cut('outline', 'outline', C, { long: 6, choices: [...ALL, E] })]);
  assert.equal(k.cant(near, { outline: { tool: 5 } }, true), null);
});

test('halfway through a planning: given up when its pockets are lost already', () => {
  const k = doomed({ change: 2, machine: { rapid: 100, accel: 10 } }), path = (long) => [{ g: 0, x: 0, y: 0, z: 0 }, { g: 1, x: long, y: 0, z: 0 }], way = (long) => [{ x: 0, y: 0, z: 0, path: path(long) }];
  const was = [cut('outline', 'outline', D, { at: way(10), feed: 10, long: 1 }), cut('ball 0.25', 'surface', { tool: 8, diameter: 0.25, use: 'ball' }, { long: 10 })], now = best(was), next = { outline: { tool: 3 } };
  const round = () => 0;
  assert.ok(k.lost(now, next, [{ ...was[0], tool: C, at: way(200) }], round).more > 10);
  assert.equal(k.lost(now, next, [{ ...was[0], tool: C, at: way(5) }], round), null);
  assert.deepEqual(k.lost(now, next, [{ ...was[0], tool: C, at: way(5) }], (list) => (list[0].tool === C ? 1 : 0)), { bad: true });
});

test('the search gives up a try halfway, and goes on with the next', () => {
  const tools = [C, D], plan = (over) => ({ errors: [], left: [], cuts: ['a', 'b'].map((key) => cut(key, 'outline', (over[key] && tools.find((t) => t.tool === over[key].tool)) || (key === 'a' ? C : D), { choices: tools })) });
  let asked = 0;
  const again = (over, peek) => { const p = plan(over); asked += 1; return peek(p.cuts) ? { given: true } : p; };
  const r = fewerTools(plan({}), {}, { again, clock: (p) => ({ minutes: 1, changes: new Set(p.cuts.map((c) => c.tool)).size }), change: 2 });
  assert.equal(new Set(r.plan.cuts.map((c) => c.tool)).size, 1);
  assert.ok(asked >= 1);
});

const T = (...list) => list.map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const TOOLS = T([1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [11, 0.75, '3/4 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [25, 0.201, '[DRILL 118] #7'], [26, 0.25, '1/4-20 tap'], [31, 0.1875, '[DRILL 118] 3/16 drill'], [32, 0.25, '[DRILL 118] 1/4 drill'], [33, 0.3125, '[DRILL 118] 5/16 drill'], [34, 0.375, '[DRILL 118] 3/8 drill'], [35, 0.4375, '[DRILL 118] 7/16 drill'], [36, 0.5, '[DRILL 118] 1/2 drill']);
test('the planner\'s own pick: no other way that is as exact is done sooner', () => {
  for (const name of ['gauge', 'pockets']) for (const change of [1, 2, 5]) {
    const o = { tools: TOOLS, material: 'aluminum', maxRpm: 3750, out: 'ngc', partial: true, machine: { rapid: 100, accel: 10, change, taps: true } }, part = PART(name), rows = waysOf(part, o, makeProgram(part, { ...o, clock: true })), mine = rows.find((r) => r.mine);
    for (const r of rows) assert.ok(r.mine || r.worse || r.total > mine.total - 0.1, `${name}, ${change} minutes a change: ${r.name} takes ${r.total}, the pick ${mine.total}`);
  }
});
