// what another tool for one cut would do to the whole job (planner/other-ways/part_try.js): node --test test_part_try.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { jobOf, tryTools, madeAgain } from '../../../planner/other-ways/part_try.js';
import { makeProgram } from '../../../planner/part_make.js';
import { minutesOf } from '../../../planner/other-ways/part_fewer.js';
import { PART } from '../../helpers/cuts_page.mjs';

const T = (...list) => list.map(([tool, diameter, comment, more]) => ({ tool, diameter, comment, ...more }));
const MILLS = T([1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [9, 0.75, '3/4 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [25, 0.201, '[DRILL 118] #7'], [26, 0.25, '1/4-20 tap']);
const machine = { rapid: 100, accel: 10, change: 2 }, sum = (t) => t.minutes + 2 * t.changes;

test('longer or quicker, and tool changes: as the program has them that comes of it', () => {
  const part = PART('pads'), o = { tools: MILLS, machine }, made = makeProgram(part, o), cut = made.list.cuts.find((c) => c.kind === 'pocket'), before = minutesOf(made.program, machine);
  const list = tryTools(part, o, cut.key, [3, 5, 9]);
  assert.deepEqual(list.map((r) => r.tool), [3, 5, 9]);
  for (const r of list) {
    const now = makeProgram(part, { ...o, over: { [cut.key]: { tool: r.tool, rpm: 0, feed: 0 } } }), t = minutesOf(now.program, machine);
    assert.ok(now.ok && !r.no);
    assert.equal(now.list.cuts.find((c) => c.key === cut.key).tool, r.tool);
    assert.deepEqual([r.minutes, r.changes, r.by.changes], [t.minutes, t.changes, t.changes - before.changes]);
    assert.ok(Math.abs(r.total - (sum(t) - sum(before))) < 1e-9);
  }
  // what is known of the program that is there is not worked out again
  let plans = 0;
  const count = (...a) => { plans += 1; return makeProgram(...a); }, now = jobOf(part, o, count);
  assert.deepEqual(tryTools(part, { ...o, now }, cut.key, [5], count)[0], list[1]);
  assert.equal(plans, 2);
  // the program that is there is the one that is made now; or it is one of before
  assert.equal(madeAgain(now, made.program, o), 0);
  assert.ok(Math.abs(madeAgain(now, makeProgram(part, { ...o, over: { [cut.key]: { tool: 3 } } }).program, o) + list[0].total) < 1e-9);
});

test('the same for a conversational program', () => {
  const part = PART('pads'), o = { tools: MILLS, machine, out: 'dp' }, made = makeProgram(part, { ...o, clock: true }), cut = made.list.cuts.find((c) => c.kind === 'pocket'), [r] = tryTools(part, o, cut.key, [5]), now = makeProgram(part, { ...o, clock: true, over: { [cut.key]: { tool: 5 } } });
  assert.equal(now.kind, 'dp');
  assert.ok(made.clock.minutes > 0.5 && made.clock.changes > 1);
  assert.ok(Math.abs(r.total - (sum(now.clock) - sum(made.clock))) < 1e-9 && Math.abs(r.total) > 0.01);
});

test('what gets worse is said, and what gets better', () => {
  // a window with sharp corners: they keep the cutter's radius
  const part = PART('pockets'), o = { tools: MILLS, machine }, now = jobOf(part, o), cut = makeProgram(part, o).list.cuts.find((c) => c.kind === 'walls' && c.tool === 7), of = (n, more = {}) => tryTools(part, { ...o, now, ...more }, cut.key, [n])[0];
  assert.ok(Object.values(now.corners).length > 0, JSON.stringify(now));
  const wide = of(9);
  assert.match(wide.no ? 'rounder' : wide.worse, /rounder|not made/);
  // a radius that is drawn and that this cutter is too big for: no program comes of it, and it says why
  const pads = PART('pads'), walls = makeProgram(pads, o).list.cuts.find((c) => c.kind === 'walls'), [big] = tryTools(pads, o, walls.key, [9]);
  assert.deepEqual([big.no, big.total], [true, 0]);
  assert.match(big.worse, /^open pocket .*: its corners of radius 0\.250 need an end mill of 0\.500 or less$/);
  assert.equal(makeProgram(pads, { ...o, over: { [walls.key]: { tool: 9 } } }).ok, false);
  // with "make what can be made" there is a program, and it says what is not as drawn
  const [left] = tryTools(pads, { ...o, partial: true }, walls.key, [9]);
  assert.ok(!left.no);
  assert.match(left.worse, /^open pocket .* need an end mill of 0\.500 or less$/);
});

test('several out of one plate: a wider cutter between them takes a bigger plate, and that is said', () => {
  const part = PART('pads'), o = { tools: MILLS, machine, copies: { way: 'plate', nx: 2, ny: 1 } }, [small, big] = tryTools(part, o, 'outline', [3, 9]), made = makeProgram(part, { ...o, over: { outline: { tool: 9 } } });
  assert.deepEqual([big.no, big.worse, big.room], [undefined, `takes a bigger plate: ${[0, 1].map((a) => +(made.block.max[a] - made.block.min[a]).toFixed(2)).join(' \u00d7 ')} in`, made.room]);
  assert.doesNotMatch(small.worse, /plate/);
});

/** a pretend planner: over -> what it makes */
const pretend = (jobs) => (_part, o) => { const n = ((o.over || {}).a || {}).tool || 1, j = jobs[n]; return { ok: true, kind: 'ngc', errors: [], warnings: [], program: '', tools: [n], clock: { minutes: 10, changes: 2 }, cuts: [], ...j, list: { cuts: j.list || [{ key: 'a', title: 'POCKET 1 × 2', tool: n }] } }; };
test('corners, metal, cuts left out, and fetching, in words', () => {
  const tools = T([1, 0.25, 'a', { level: 'here' }], [2, 0.5, 'b', { level: 'reserve' }], [3, 0.125, 'c', { level: 'rest' }], [4, 0.25, 'd'], [5, 0.25, 'e'], [6, 0.25, 'f']), corner = (n, at) => `pocket 1 × 2: T${n} leaves its radius in the inside corners, as at X${at} Y1`;
  const make = pretend({ 1: { warnings: [corner(1, 1), 'T1 goes deep'] }, 2: { warnings: [corner(2, 3), 'T2 goes deep'], clock: { minutes: 8, changes: 1 } }, 3: { warnings: [corner(3, 1), 'T3 goes deep'] },
    4: { warnings: [corner(4, 1), 'T4 goes deep', '0.120 stays uncut at X1 Y2, 0.1 × 0.1 wide. More of it'] }, 5: { list: [{ key: 'a', title: 'POCKET 1 × 2', tool: 5, skip: true }] }, 6: { list: [{ key: 'a', title: 'POCKET 1 × 2', tool: 1 }] } });
  const o = { tools, machine: { ...machine, fetch: { reserve: 5, rest: 20 } } }, all = tryTools({ units: 'inch' }, o, 'a', [2, 3, 4, 5, 6], make);
  assert.deepEqual(all[0], { tool: 2, minutes: 8, changes: 1, fetch: 5, total: -2 - 2 + 5, by: { minutes: -2, changes: -1, fetch: 5 }, worse: 'rounder corners: radius 1/4 instead of 1/8', better: '' });
  assert.deepEqual([all[1].total, all[1].worse, all[1].better], [20, '', 'sharper corners: radius 1/16 instead of 1/8']);
  assert.equal(all[2].worse, 'leaves metal: 0.120 stays uncut at X1 Y2, 0.1 × 0.1 wide');
  assert.deepEqual([all[3].worse, all[3].better], ['not made: pocket 1 × 2', 'sharper corners, as drawn']);
  assert.deepEqual([all[4].no, all[4].worse], [true, 'it does not fit here']);
  assert.match(tryTools({ units: 'mm' }, o, 'a', [2], make)[0].worse, /radius 6\.35 mm instead of 3\.1[78] mm$/);
  // no word of fetching: it costs nothing
  assert.equal(tryTools({ units: 'inch' }, { tools, machine }, 'a', [2], make)[0].fetch, 0);
});

test('metal that stays anyway is no reason against a tool; more of it is', () => {
  const says = (...warnings) => ({ warnings }), at = 'FINISH THE OUTLINE 2 \u00d7 1: 0.083 stays uncut at X1.763 Y0.003, 0.178 \u00d7 0.075 wide', make = pretend({ 1: says(at, '0.2 stays uncut at X1 Y1, 1 \u00d7 1 wide and at 1 more place'),
    2: says(at.replace('0.083', '0.084').replace('0.003', '0.004'), '0.2 stays uncut at X1 Y1.01, 1 \u00d7 1.02 wide and at 1 more place'), 3: says(at.replace('0.178', '0.378')), 4: says(at, '0.2 stays uncut at X1 Y1, 1 \u00d7 1 wide and at 2 more places'), 5: says('POCKET 1 \u00d7 1: 0.1 stays uncut at X1 Y1, 1 \u00d7 1 wide') });
  const all = tryTools({ units: 'inch' }, { tools: T([1, 0.25, 'a']), machine }, 'a', [2, 3, 4, 5], make).map((r) => r.worse);
  assert.deepEqual(all, ['', 'leaves more metal: finish the outline 2 \u00d7 1: 0.083 stays uncut at X1.763 Y0.003, 0.378 \u00d7 0.075 wide', 'leaves more metal: 0.2 stays uncut at X1 Y1, 1 \u00d7 1 wide and at 2 more places', 'leaves metal: pocket 1 \u00d7 1: 0.1 stays uncut at X1 Y1, 1 \u00d7 1 wide']);
});
