// node --test tests/planner/speeds-and-feeds/test_load_along.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { packMoves, loadAlong, sumOf, pieceAt, classOf, AIR, EASY, WORKS, FULL, TOO_MUCH, UNKNOWN, NOT_KNOWN, NO_SIZE, SPEED, OVER } from '../../../planner/speeds-and-feeds/load_along.js';
import { placesFor } from '../../../planner/background/load_away.js';
import { speedsOf, cleanSpindle, MATERIALS, SHARES, SPINDLE } from '../../../planner/part_cam.js';
import { easeCuts } from '../../../planner/speeds-and-feeds/part_load.js';

const MILL = { tool: 1, diameter: 0.5, comment: '1/2 end mill', profile: { shape: 'flat', flutes: 2 } }, usual = speedsOf(MATERIALS.aluminum, 'mill', 0.5, { ...MILL, use: 'mill' }, 3750), slot = usual.feed * SHARES.slot;
const BLOCK = { min: [0, 0, -1], max: [4, 3, 0] };
/** moves from place to place: [x, y, z, feed or 0 for a rapid, tool, middle of its circle] */
const moves = (list, tool = 1, rpm = usual.rpm) => list.slice(1).map((p, i) => ({ index: i, line: i + 1, type: p[3] ? 'feed' : 'rapid', start: list[i].slice(0, 3), end: p.slice(0, 3), feed_ipm: p[3] || null, rpm, tool: p[4] || tool, ...(p[5] ? { arc: p[5] } : {}) }));
const reckon = async (segments, more = {}) => { const o = { moves: await packMoves(segments), places: await placesFor({ segments, workpiece: BLOCK }), tools: [MILL], material: 'aluminum', maxRpm: 3750, ...more }, r = loadAlong(o); return { ...r, of: (i) => Array.from({ length: r.first[i + 1] - r.first[i] }, (_q, k) => { const p = r.first[i] + k; return { till: r.till[p], load: r.load[p], wide: r.wide[p], deep: r.deep[p], is: classOf(r.load[p]) }; }) }; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what || ''} ${a}, not ${b}`);

test('a slot at the usual depth and feed is 0.8 of what the cutter stands, in every direction; as wide and as deep as it is', async () => {
  for (const [dx, dy] of [[2, 0], [0, 1.6], [1.4, 1.2]]) {
    const r = await reckon(moves([[1, 0.7, 1], [1, 0.7, -0.25, slot], [1 + dx, 0.7 + dy, -0.25, slot]])), [p] = r.of(1);
    assert.equal(r.of(1).length, 1);
    near(p.load, 0.8, 0.05); near(p.wide, 0.5, 0.02); near(p.deep, 0.25, 1e-3); assert.equal(p.is, WORKS);
  }
});
test('twice as deep at the same feed is too much; at half of it the cutter is at its limit; the same way again is air, and so are rapid moves', async () => {
  const r = await reckon(moves([[1, 1, 1], [1, 1, -0.5, 5], [3, 1, -0.5, slot], [1, 1, -0.5, slot], [1, 1, 1, 0], [1, 2, 1, 0], [1, 2, -0.5, 5], [3, 2, -0.5, 0.55 * slot]]));
  assert.deepEqual([2, 3, 4, 5].map((i) => r.of(i - 1).map((p) => p.is)), [[TOO_MUCH], [AIR], [AIR], [AIR]]);
  near(r.of(1)[0].load, 1.6, 0.08); assert.ok(r.of(1)[0].load > OVER); assert.deepEqual(r.of(6).map((p) => p.is), [FULL]);
});
test('a thin slice along a wall is light, whichever way the wall runs, and nothing of it gets lost between the squares', async () => {
  for (const at of [0.01, 0.0137, 0.02]) for (const way of [[[-0.25 + at, -0.5], [-0.25 + at, 3.5]], [[-0.5, -0.25 + at], [4.5, -0.25 + at]]]) {
    const r = await reckon(moves([[...way[0], 1], [...way[0], -0.4, 0], [...way[1], -0.4, 20]])), all = r.of(1), mid = all[Math.floor(all.length / 2)];
    assert.deepEqual(all.map((p) => p.is), [AIR, EASY, AIR]); near(mid.deep, 0.4, 1e-3); near(mid.wide, at, 0.45 * at, `${way}`);
  }
});
test('where a way runs into a corner that is still there it says where on the move that is; a peak of a moment is not called too much', async () => {
  const open = [[-0.5, 1, 1], [-0.5, 1, -0.1, 0], [2, 1, -0.1, slot]], r = await reckon(moves([...open, [2, 1, 1, 0], [-0.5, 1.02, 1, 0], [-0.5, 1.02, -0.1, 0], [3.5, 1.02, -0.1, slot]])), way = r.of(5);
  assert.deepEqual(way.map((p) => p.is), [AIR, EASY, WORKS]);
  near(way[1].till, 2.5 / 4, 0.05);
});
test('where two ways cross the cutter has a moment of too much: that is its limit, and no red', async () => {
  // along a wall of 0.02, with a post standing in it for a tenth of an inch
  const r = await reckon(moves([[-0.5, -0.05, 1], [-0.5, -0.05, -0.9, 0], [1.9, -0.05, -0.9, 60], [1.9, -0.5, -0.9, 0], [2, -0.5, -0.9, 0], [2, -0.05, -0.9, 60], [4.5, -0.05, -0.9, 60], [4.5, -0.05, 1, 0], [-0.5, -0.03, 1, 0], [-0.5, -0.03, -0.9, 0], [4.5, -0.03, -0.9, usual.feed]]));
  assert.ok(r.of(9).every((p) => p.is !== TOO_MUCH), JSON.stringify(r.of(9)));
  assert.equal(classOf(Math.fround(OVER - 1e-3)), FULL);
});
test('a cutter that goes straight at the metal for a few bites is weighed as the planner weighs it: what easeCuts() leaves is at its limit, and what it slows down is over it', async () => {
  // a 1/4 cutter goes 0.012 into a flat side, as between two teeth of a gear: a sliver 0.11 long, all of it within 0.012 of its way
  const mill = { tool: 2, diameter: 0.25, comment: '1/4 end mill', profile: { shape: 'flat', flutes: 4 } }, rpm = 3750, z = -0.3, sliver = 2 / 3 * 0.012 * 2 * Math.sqrt(2 * 0.125 * 0.012), u = speedsOf(MATERIALS.aluminum, 'mill', 0.25, { ...mill, use: 'mill' }, rpm, SPINDLE, 0.3);
  const stands = MATERIALS.aluminum.deep * 0.25 ** 2 * SHARES.slot * 1.25 * u.tooth * rpm * 4, one = sliver / 0.0375 * 0.3 / stands, block = { min: [0, 0, -0.5], max: [2, 1, 0] };
  const most = async (path, feed) => { let at = [1, -0.2, 0.1]; const list = [[...at, 0]]; for (const q of path) { at = [q.x ?? at[0], q.y ?? at[1], q.z ?? at[2]]; list.push([...at, q.g ? feed * (q.s ?? 1) * (SHARES[q.f] || 1) : 0, 2]); } const segments = moves(list, 2, rpm), r = await reckon(segments, { tools: [mill], places: await placesFor({ segments, workpiece: block }), spindle: SPINDLE }); return Math.max(...r.load); };
  for (const [load, held] of [[0.4, false], [1, true], [1.5, true]]) {
    const feed = load / one, path = [{ g: 0, x: 1, y: -0.2 }, { g: 0, z }, { g: 1, y: 0.012 - 0.125, f: 'cut' }, { g: 1, y: -0.2, f: 'cut' }, { g: 0, z: 0.1 }], plan = { cuts: [{ use: 'mill', kind: 'edge', key: 'a', tool: mill, rpm, feed, at: [{ x: 1, y: -0.2, z, path }] }], now: block, clear: 0.1, errors: [] };
    const before = await most(path, feed);
    easeCuts(plan, { mat: MATERIALS.aluminum, limit: rpm, spindle: cleanSpindle(SPINDLE), standing: null });
    const after = await most(plan.cuts[0].at[0].path, feed), slowed = plan.cuts[0].at[0].path.some((q) => q.s < 1);
    assert.equal(slowed, held);
    if (held) assert.ok(before > 1.2 && after > 0.6 && after <= 1, `${load}: ${before}, eased ${after}`); else assert.ok(before <= 1, `${before}`);
  }
});
test('a round way: the pieces of a circle cut as a straight one does', async () => {
  const c = [2, 1.5, 0.8], at = (a) => [2 + 0.8 * Math.cos(a), 1.5 + 0.8 * Math.sin(a)], r = await reckon(moves([[...at(0), 1], [...at(0), -0.25, 5], [...at(1.5), -0.25, slot, 1, c], [...at(3), -0.25, slot, 1, c]]));
  for (const i of [1, 2]) { assert.equal(r.of(i).length, 1); near(r.of(i)[0].load, 0.8, 0.06); }
});
test('a drill at its usual feed works in full metal, in its hole it is in the air; a tap is held against its speed, without sizes; a tool nobody knows is not known', async () => {
  const D = { tool: 2, diameter: 0.25, comment: '1/4 drill', profile: { shape: 'drill', tip_angle: 118 } }, T = { tool: 3, diameter: 0.25, comment: '1/4-20 tap', profile: { shape: 'flat' } }, d = speedsOf(MATERIALS.aluminum, 'drill', 0.25, D, 3750);
  const segs = moves([[1, 1, 1], [1, 1, 0.1, 0, 2], [1, 1, -0.6, d.feed, 2], [1, 1, 0.1, d.feed, 2], [1, 1, 0.1, 0, 3], [1, 1, -0.5, 20, 3], [1, 1, 0.1, 20, 3], [2, 1, -0.1, 10, 9]], 1, d.rpm);
  const r = await reckon(segs, { tools: [MILL, D, T] });
  assert.deepEqual(r.of(1).map((p) => p.is), [AIR, EASY, WORKS]); near(r.of(1).at(-1).load, 0.8, 0.05); assert.deepEqual(r.of(2).map((p) => p.is), [AIR]);
  assert.equal(r.of(4).at(-1).is, TOO_MUCH, 'a drill\'s speed is far too much for a tap'); assert.deepEqual([r.of(4).at(-1).wide, r.of(4).at(-1).deep], [NO_SIZE, SPEED]); assert.ok(r.of(5).every((p) => p.is === AIR), 'on its way out it cuts nothing');
  assert.equal(r.of(6)[0].load, NOT_KNOWN); assert.equal(r.of(6)[0].is, UNKNOWN); assert.deepEqual(r.unknown, [9]);
});
test('a tap, a thread mill and a T-slot cutter at their own speeds and feeds work like any other, and twice the feed is too much', async () => {
  const at = (use, d, t) => speedsOf(MATERIALS.aluminum, use, d, t, 3750), hole = { tool: 2, diameter: 0.4, comment: '.4 end mill', profile: { shape: 'flat', flutes: 2 } }, c = [1, 1, 0.12];
  const tap = { tool: 3, diameter: 0.5, comment: '1/2-13 tap', profile: { shape: 'flat' } }, tm = { tool: 4, diameter: 0.18, comment: 'single-point thread mill', profile: { shape: 'tslot', neck_dia: 0.12, head_height: 0.04, explicit: true, flutes: 3 } }, key = { tool: 5, diameter: 0.5, comment: '1/2 t-slot cutter', profile: { shape: 'tslot', neck_dia: 0.25, head_height: 0.125, explicit: true, flutes: 4 } };
  const run = async (list, tool, rpm) => { const r = await reckon([...moves([[1, 1, 1], [1, 1, -0.6, 5]], 2), ...moves(list, tool, rpm)], { tools: [MILL, hole, tap, tm, key] }); return r.of(list.length - 1).reduce((a, b) => (b.load > a.load ? b : a)); };
  const t = at('tap', 0.5, tap), one = await run([[1, 1, 1], [1, 1, 0.1, 0], [1, 1, -0.5, t.rpm / 13]], 3, t.rpm);
  near(one.load, 0.8, 0.01); assert.deepEqual([one.is, one.wide, one.deep], [WORKS, NO_SIZE, SPEED]);
  // round in the hole its edge goes further than its middle: the feed is given at the middle
  const m = at('threadmill', 0.18, tm), way = (F) => run([[1.12, 1, 1], [1.12, 1, -0.3, 0], [0.88, 1, -0.3, F * 0.12 / 0.21, 4, c]], 4, m.rpm);
  near((await way(m.feed)).load, 0.8, 0.02); assert.equal((await way(2 * m.feed)).is, TOO_MUCH); assert.equal((await way(m.feed)).deep, 0);
  const u = at('undercut', 0.5, key), along = (F) => run([[-0.5, 2, 1], [-0.5, 2, -0.4, 0], [4.5, 2, -0.4, F]], 5, u.rpm);
  near((await along(u.feed)).load, 0.8, 0.01); assert.equal((await along(0.2 * u.feed)).is, EASY);
});
test('without a block nothing is said of a cut', async () => {
  const segments = moves([[1, 1, 1], [1, 1, -0.2, 5]]), r = loadAlong({ moves: await packMoves(segments), places: await placesFor({ segments, workpiece: null }), tools: [MILL] });
  assert.equal(r.load[0], NOT_KNOWN);
});
test('turned over: what the first holding has cut is gone from below, and what it has cut right through is no metal', async () => {
  const segs = moves([[1, 1, 1], [1, 1, -0.6, 5], [3, 1, -0.6, slot], [3, 1, 1, 0], [1, 2, 1, 0], [1, 2, -1.1, 5], [3, 2, -1.1, 3], [3, 2, 1, 0],
    // the other holding: Y the other way round, Z from the other side
    [1, 2, 1, 0], [1, 2, -0.5, 5], [3, 2, -0.5, slot], [3, 1, 1, 0], [3, 1, -0.5, 5], [1, 1, -0.5, slot], [1, 1, 1, 0]]);
  const turn = { rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 3, -1] }, box = BLOCK, stations = [{ from: 0, to: 7, box, before: [] }, { from: 7, to: 14, box, before: [{ from: 0, to: 7, box, ...turn }] }];
  const o = { moves: await packMoves(segs), places: await placesFor({ segments: segs, workpiece: BLOCK, stations }), tools: [MILL], maxRpm: 3750 }, r = loadAlong(o), deep = (i) => r.deep[pieceAt(r, i, 0.5)];
  // over the first slot, which left 0.4: that is all there is; where it went right through: nothing
  near(deep(9), 0.4, 0.01); assert.equal(classOf(r.load[pieceAt(r, 12, 0.5)]), AIR);
});
test('the minutes of some moves, by how hard they are', async () => {
  const segs = moves([[1, 1, 1], [1, 1, -0.25, 5], [3, 1, -0.25, slot], [1, 1, -0.25, slot], [1, 1, 1, 0]]), r = await reckon(segs), at = [0, 1, 3, 5, 5.5], s = sumOf(r, at, segs.map((q) => q.type === 'rapid'), [1, 2, 3]);
  assert.deepEqual([s.minutes, s.rapid, s.air, s.by[WORKS]], [4.5, 0.5, 2, 2]); near(s.peak, 0.8, 0.05);
});
test('packing lets the page go on in between', async () => {
  let n = 0; const one = moves([[0, 0, 0], [1, 0, 0, 5]])[0], p = await packMoves(Array.from({ length: 20001 }, () => one), async () => { n += 1; });
  assert.equal(p.n, 20001); assert.equal(n, 2);
});
