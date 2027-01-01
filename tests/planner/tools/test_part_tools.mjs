// Reamers, counterbore cutters and corner-radius end mills: chosen where a machinist would, and nowhere else; what they do is right, and what they can't is said.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planHoles, reamLead, screwOf, MATERIALS } from '../../../planner/part_cam.js';
import { filletPath } from '../../../planner/edges/part_fillet.js';
import { makeProgram } from '../../../planner/part_make.js';
import { stampCuts, uncut } from '../../../planner/check/part_check.js';
import { planPart, cleanCam, writeProgram } from '../../../planner/part_program.js';
import { placePart } from '../../../planner/part_geom.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
// the simulator's own table
const TABLE = [...fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').matchAll(/^T(\d+) .*?D([\d.]+).*?;(.*)$/gm)].map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3], profile: parseToolCommentProfile(m[3], +m[2]) }));
const byNo = new Map(TABLE.map((t) => [t.tool, t]));
const without = (is) => TABLE.filter((t) => !is.test(t.comment));

/** a plan for one hole. levels: [[diameter, from, to, what else]], from the top down */
const planOne = (levels, { end = 'open', gap = end === 'open' ? Infinity : 0, tools = TABLE, bottom = -2, ...cam } = {}) => planHoles({
  holes: [{ x: 1, y: 1, end, gap, levels: levels.map(([d, from, to, more]) => ({ type: 'cyl', r: d / 2, top: -from, bottom: -to, faces: [], ...more })).concat(end === 'point' ? [{ type: 'cone', r: levels.at(-1)[0] / 2, r2: 0, top: -levels.at(-1)[2], bottom: -levels.at(-1)[2] - levels.at(-1)[0] / 2 / Math.tan(59 * Math.PI / 180), faces: [] }] : []) }],
  odd: [], elsewhere: [], lost: [], missing: [] }, tools, { stock: { min: [0, 0, bottom], max: [2, 2, 0] }, bottom, top: 0, material: 'aluminum', quick: true, maxRpm: 3750, pockets: [], outline: null, spot: true, ...cam });
const asked = (floor = null) => ({ ream: { name: '0.25 reamed hole', floor, x: 1, y: 1 } });
const kinds = (p) => p.cuts.filter((c) => !c.skip).map((c) => `${c.kind} ${c.tool ? c.tool.tool : '-'}`);
const cutOf = (p, kind) => p.cuts.find((c) => c.kind === kind);
const point = (d, angle = 118) => d / 2 / Math.tan(angle * Math.PI / 360);
/** the end of a reamer cuts nothing: the hole it goes into is as deep as it goes, narrower than it, and made before */
function guided(p, say = '') {
  p.cuts.forEach((c, i) => {
    if (c.kind !== 'ream' || c.skip || c.error) return;
    for (const q of c.at) {
      const first = p.cuts.slice(0, i).filter((b) => !b.skip && ['drill', 'bore', 'plunge'].includes(b.kind)).flatMap((b) => b.at.filter((a) => Math.hypot(a.x - q.x, a.y - q.y) < 1e-9).map((a) => ({ d: b.kind === 'bore' ? b.d : b.tool.diameter, z: a.z + (b.kind === 'drill' ? point(b.tool.diameter, b.tool.profile.tip_angle) : 0) })));
      assert.ok(first.some((b) => b.d < c.tool.diameter && b.d > 0.85 * c.tool.diameter && b.z <= q.z + 1e-9), `${say}: ${c.title} to ${q.z}, before it ${JSON.stringify(first)}`);
    }
  });
}

/** what a program does with each tool: its moves in inches */
function movesOf(gcode) {
  const out = [];
  let [x, y, z, g, k, tool, skip] = [0, 0, 5, 0, 1, 0, false];
  for (const raw of gcode.split('\n')) {
    const s = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(s)) { skip = z >= 1; continue; }
    if (/^o\d+ else/.test(s)) { skip = !skip; continue; }
    if (/^o\d+ endif/.test(s)) { skip = false; continue; }
    if (skip) continue;
    const w = {};
    for (const [, a, v] of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else if (a === 'G' && +v === 21) k = 1 / 25.4; else w[a] = +v; }
    if (w.T) tool = w.T;
    if (!['X', 'Y', 'Z'].some((a) => a in w)) continue;
    const to = [w.X === undefined ? x : w.X * k, w.Y === undefined ? y : w.Y * k, w.Z === undefined ? z : w.Z * k];
    out.push({ g, tool, from: [x, y, z], to });
    [x, y, z] = to;
  }
  return out;
}

test('a hole over a narrower opening that is no hole of its own ends on a floor: milled, as a drill\'s point would go into the ring round it', () => {
  // (a coupling for 1/2 and 3/8 in shafts, whose slit takes a wide piece out of the narrow bore: "Not made: Drill 0.500")
  const p = planOne([[0.5, 0, 0.875]], { gap: 0.02 });
  assert.deepEqual([p.errors, p.cuts.filter((c) => c.error), cutOf(p, 'drill')], [[], [], undefined]);
  assert.ok(cutOf(p, 'bore').at.every((q) => Math.abs(q.z + 0.875) < 1e-6));
  assert.ok(cutOf(planOne([[0.5, 0, 0.875]], { gap: 0.4 }), 'drill'));          // with room for the point it stays drilled
});
test('a hole is reamed when its size is a reamer\'s and no drill\'s', () => {
  for (const [d, no] of [[0.2505, 629], [0.2495, 627], [0.5005, 641], [0.3745, 633], [6.012 / 25.4, 656], [8.015 / 25.4, 658]]) {
    const p = planOne([[d, 0, 0.75]]), ream = cutOf(p, 'ream'), drill = cutOf(p, 'drill');
    assert.deepEqual([p.errors, ream && ream.tool.tool], [[], no], `${d}`);
    assert.equal(p.cuts.at(-1), ream);
    assert.deepEqual(p.cuts.map((c) => c.kind), ['spot', 'drill', 'ream']);
    const under = ream.tool.diameter - drill.tool.diameter;
    assert.ok(under > 0.004 && under < 0.022, `${d}: the drill is ${under} under it`);
  }
  // a drill's own size, or such a one written short, stays drilled; so does everything when there is no reamer
  for (const d of [0.25, 0.5, 0.188, 0.312, 0.313, 0.438, 6 / 25.4, 0.257, 0.2515]) assert.deepEqual(kinds(planOne([[d, 0, 0.75]])).map((q) => q.split(' ')[0]), ['spot', 'drill'], `${d}`);
  assert.equal(cutOf(planOne([[0.2505, 0, 0.75]], { tools: without(/reamer/) }), 'ream'), undefined);
  // a tap drill's hole is a thread's, whatever its size
  assert.equal(cutOf(planOne([[0.2505, 0, 0.75, { thread: { name: '5/16-18', kind: 'un', major: 0.3125, pitch: 1 / 18, drill: 0.2505, depth: null, method: null } }]]), 'ream'), undefined);
  // a seat of a size anybody would pick is milled, floor and all, though no drill makes it
  assert.equal(cutOf(planOne([[20 / 25.4, 0, 0.6]], { end: 'flat' }), 'ream'), undefined);
});

test('a hole that the part says is reamed is reamed, or there is no program', () => {
  const p = planOne([[0.25, 0, 0.75, asked()]]);
  assert.deepEqual([p.errors, kinds(p)], [[], ['spot 22', 'drill 422', 'ream 628']]);
  const none = planOne([[0.25, 0, 0.75, asked()]], { tools: without(/^1\/4 reamer/) });
  assert.match(none.errors.join(), /REAM 0\.250: No reamer of 0\.250 in the tool table: on TOOLS, add a tool with "0\.250 reamer"/);
  assert.match(planOne([[0.25, 0, 0.75, asked()]], { over: { 'drill 0.238': { skip: true } } }).errors.join(), /The 0\.25 reamed hole at X1\.000 Y1\.000: its hole is skipped/);
  assert.match(planOne([[0.25, 0, 0.75, asked()]], { gap: 0.14 }).errors.join(), /REAM 0\.250: the reamer's lead needs 0\.15\d* below the hole, with the drill's point before it, and hits the part first/);
  assert.match(planOne([[0.25, 0, 0.75, asked()]], { end: 'point' }).errors.join(), /declared through, but its hole is blind/);
  assert.match(planOne([[0.25, 0, 0.5, asked(-0.5)]], { end: 'point' }).errors.join(), /must go 0\.070 deeper than what is reamed.*drill_depth/);
  assert.match(planOne([[0.25, 0, 0.5, asked()], [0.245, 0.5, 0.75]]).errors.join(), /0\.245 hole under it leaves the reamer nothing to cut/);
  // no drill of the right size: an end mill makes the hole before
  const mills = planOne([[0.25, 0, 0.75, asked()]], { tools: TABLE.filter((t) => /end mill|1\/4 reamer/.test(t.comment)) });
  assert.deepEqual([mills.errors, mills.cuts.at(-1).kind, mills.cuts.some((c) => c.kind === 'bore' && Math.abs(c.d - 0.2375) < 1e-4)], [[], 'ream', true]);
});

test('how deep: its lead goes out of the bottom, or it stops over the drill\'s point', () => {
  const lead = reamLead(0.25);
  assert.equal(lead, 0.06);
  assert.ok(Math.abs(cutOf(planOne([[0.2505, 0, 0.75]]), 'ream').at[0].z - (-0.75 - lead - 0.03)) < 1e-9);
  assert.ok(Math.abs(cutOf(planOne([[0.2505, 0, 0.75]], { gap: 0.16 }), 'ream').at[0].z - (-0.75 - 0.16 + point(0.238) + 0.02)) < 1e-9);              // no further than its drill has room
  assert.equal(cutOf(planOne([[0.2505, 0, 0.75]], { gap: 0.14 }), 'ream'), undefined);
  const blind = planOne([[0.25, 0, 0.6, asked(-0.5)]], { end: 'point' });
  assert.deepEqual(blind.errors, []);
  assert.ok(Math.abs(cutOf(blind, 'ream').at[0].z - (-0.5 - lead)) < 1e-9);
  // the smaller drill goes no deeper than the point that is drawn
  const tip = cutOf(blind, 'drill').at[0].z;
  assert.ok(tip >= -0.6 - 0.125 / Math.tan(59 * Math.PI / 180) - 1e-9 && tip < -0.67, `${tip}`);
  // over a flat floor the hole is milled first, under size, and what the reamer can't get at is said
  const flat = planOne([[0.2505, 0, 0.5]], { end: 'flat' });
  assert.ok(flat.cuts.some((c) => (c.kind === 'bore' || c.kind === 'plunge') && c.at[0].z === -0.5 && c.d < 0.245));
  assert.ok(cutOf(flat, 'ream').at[0].z > -0.5);
  assert.match(flat.warnings.join(), /REAM 0\.2505: a reamer can't cut down to a floor, so the hole at X1\.000 Y1\.000 stays a little narrower/);
  assert.equal(cutOf(planOne([[0.2505, 0, 0.15]], { end: 'flat' }), 'ream'), undefined);                               // too shallow for one
});

test('a reamer never goes into full metal, and is not hurried down where its hole is still narrow', () => {
  // its drill left out: so is the reamer; the reamer left out: the hole is made as if there were none
  assert.equal(cutOf(planOne([[0.2505, 0, 0.75]], { over: { 'drill 0.238': { skip: true } } }), 'ream'), undefined);
  const left = planOne([[0.2505, 0, 0.75]], { over: { 'ream 0.2505': { skip: true } } });
  assert.deepEqual([left.cuts.map((c) => [c.kind, c.skip]), cutOf(left, 'drill').tool.tool], [[['spot', false], ['drill', false], ['ream', true]], 315]);
  // under a counterbore it starts from that one's floor, when it is cut
  const under = (over = {}) => cutOf(planOne([[0.6, 0, 0.3], [0.2505, 0.3, 1]], { over }), 'ream').at[0].from;
  assert.ok(Math.abs(under() - -0.2) < 1e-9);
  assert.ok(Math.abs(under({ 'bore 0.600': { skip: true } }) - 0.1) < 1e-9);
  // two fits in one hole, or a drilled hole under it nearly as wide: the drill of the lower one goes through both
  for (const [levels, n] of [[[[0.2505, 0, 0.4], [0.2495, 0.4, 0.9]], 2], [[[0.2505, 0, 0.4], [0.238, 0.4, 0.9]], 1]]) {
    const p = planOne(levels), reamed = p.cuts.filter((c) => c.kind === 'ream');
    assert.deepEqual([p.errors, reamed.length], [[], n]);
    for (const c of reamed) assert.ok(c.at.every((q) => q.from >= 0.1 - 1e-9), 'nothing over it is wide enough yet');
  }
});

test('the end of a reamer cuts nothing: its hole is there, and as deep', () => {
  for (const d of [0.1255, 0.2505, 0.3745, 0.5005, 0.7495, 6.012 / 25.4]) for (const deep of [0.3, 0.75, 1.4]) for (const quick of [true, false]) {
    for (const [end, gap] of [['open', Infinity], ['open', 0.3], ['open', 0.16], ['point', 0], ['flat', 0]]) for (const tools of [TABLE, without(/drill/i), without(/end mill/)]) {
      for (const more of [{}, asked(), asked(-deep / 2)]) guided(planOne([[d, 0, deep, more]], { end, gap, tools, quick }), `${d} x ${deep} ${end} ${gap} ${quick}`);
      guided(planOne([[1, 0, 0.2], [d, 0.2, deep + 0.2, asked(-0.2 - deep / 2)], [0.1, deep + 0.2, 1.8]], { quick, tools }), `${d} x ${deep} under a wide one`);
      guided(planOne([[d, 0, deep], [d - 0.0125, deep, 1.8]], { quick, tools }), `${d} x ${deep} over its own drill's size`);
    }
  }
});

test('a reamer turns at half a drill\'s speed and goes in twice as far a turn, in every material', () => {
  for (const material of Object.keys(MATERIALS)) for (const d of [0.1255, 0.2505, 0.5005, 0.7505]) {
    const p = planOne([[d, 0, 0.75]], { material, maxRpm: 10000 }), c = cutOf(p, 'ream'), m = MATERIALS[material];
    const rpm = Math.min(10000, 12 * m.drill / Math.PI / d), turn = Math.min(0.010, m.turn * d);
    assert.ok(Math.abs(c.rpm / rpm - 0.5) < 0.05, `${material} ${d}: ${c.rpm} of ${rpm}`);
    assert.ok(Math.abs(c.feed / c.rpm / turn - 2) < 0.1 || c.feed === 60 || Math.abs(c.feed - 2 * turn * c.rpm) <= 0.051, `${material} ${d}: ${c.feed / c.rpm} of ${turn}`);          // (slow feeds are said to a tenth of an inch a minute)
  }
});

const placed = (r) => placePart({ ...r, edges: [] }, r.setups[0], 'inch').bounds;
test('a plate with fits: both programs feed the reamer in and out, every hole has its size, nothing is cut into', () => {
  const part = FIXTURE('part_fits');
  for (const out of ['ngc', 'dp']) {
    const m = makeProgram(part, { tools: TABLE, out, material: 'steel' });
    assert.deepEqual(m.errors, [], out);
    assert.deepEqual(m.cuts.filter((c) => /^REAM/.test(c.title)).map((c) => [c.title, c.count, c.tool]), [['REAM 0.3755', 1, 635], ['REAM 0.2505', 1, 629], ['REAM 0.250', 2, 628], ['REAM 0.2495', 1, 627], ['REAM 0.2367', 1, 656]]);
    if (out === 'dp') {
      assert.match(m.program, /\(T\)REAM 0\.250 - 2\$\nN\d+\(0\)X[\d.]+Y[\d.]+Z-0\.84W0\.1O0\.1G5F[\d.]+\$/);
      continue;
    }
    // (the feed begins 0.06 over a raw block: part_travel.js)
    const mine = movesOf(m.program).filter((q) => q.tool >= 621 && q.tool <= 663 && Math.min(q.from[2], q.to[2]) < 0.06 - 1e-6);
    assert.equal(mine.length, 12);
    for (const q of mine) assert.ok(q.g === 1 && q.from[0] === q.to[0] && q.from[1] === q.to[1], 'only straight up and down, at feed: ' + JSON.stringify(q));
  }
  // the cuts in a fine map round each hole: how wide it is at every height
  const plan = planPart(part, part.setups[0], placed(part), TABLE, cleanCam({}), null), cell = 5e-4;
  assert.deepEqual([plan.errors, plan.left], [[], []]);
  guided(plan);
  for (const [x, y, d, to] of [[0.4, 0.4, 0.25, -0.75], [3.6, 1.6, 0.25, -0.75], [0.4, 1.6, 0.2495, -0.4], [3.6, 0.4, 0.2505, -0.75], [1.2, 0.4, 0.23622, -0.75], [1.2, 1.6, 0.3755, -0.38], [2, 0.4, 0.25, -0.75], [2, 1.6, 0.1875, -0.75]]) {
    const n = 900, v = { nx: n, ny: n, cx: cell, cy: cell, X0: x - n * cell / 2, Y0: y - n * cell / 2 }, map = stampCuts(new Float32Array(n * n).fill(0), v, plan.cuts, 0);
    const wide = (z) => { let r = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (map[j * n + i] < z - 1e-6) r = Math.max(r, Math.hypot((i + 0.5 - n / 2) * cell, (j + 0.5 - n / 2) * cell)); return 2 * r; };
    for (const z of [-0.01, to / 2, to + 0.001]) assert.ok(Math.abs(wide(z) - d) < 2 * cell, `X${x} Y${y}: ${wide(z)} wide at ${z}, not ${d}`);
  }
});

test('the narrower bottom of a reamed hole is not taken for metal that was forgotten, what a reamer left out leaves is', () => {
  const part = FIXTURE('part_dowel'), over = { 'ream 0.2505': { skip: true }, 'ream 0.2495': { skip: true } };
  for (const out of ['ngc', 'dp']) {
    const m = makeProgram(part, { tools: TABLE, out });
    assert.deepEqual([m.errors, m.warnings.length, m.cuts.filter((c) => /^REAM/.test(c.title)).map((c) => c.tool)], [[], 1, [629, 627]], out);
    // one that the part asks for can't be left out
    assert.deepEqual(makeProgram(part, { tools: TABLE, out, over }).cuts.filter((c) => /^REAM/.test(c.title)).map((c) => c.tool), [627]);
  }
  const plan = planPart(part, part.setups[0], placed(part), TABLE, cleanCam({}), null);
  const o = { corner: Infinity, top: 0, bottom: -0.6, holes: true };
  assert.deepEqual(uncut(part, part.setups[0], plan, o), []);
  assert.equal(uncut(part, part.setups[0], { ...plan, cuts: plan.cuts.filter((c) => c.kind !== 'ream') }, o).length, 2);
});

test('in millimetres, by the names of H7 reamers', () => {
  const p = planOne([[6.012 / 25.4, 0, 0.75]], { mm: true });
  assert.deepEqual(p.cuts.map((c) => c.title), ['SPOT', 'DRILL 5.80', 'REAM 6.012']);
  assert.match(planOne([[6 / 25.4, 0, 0.75, asked()]], { mm: true, tools: without(/reamer/) }).errors.join(), /No reamer of 6\.000 in the tool table/);
});

// ---- counterbores for screw heads
const HEAD = [[0.53125, 0, 0.3125], [0.332, 0.3125, 1]];
const bored = (p) => p.cuts.find((c) => (c.kind === 'plunge' || c.kind === 'bore') && !c.skip);

test('the screw that a counterbore cutter is for is in its words', () => {
  for (const [words, d, screw] of [['1/4 socket head screw counterbore', 0.4375, 0.25], ['#10 socket head screw counterbore', 0.375, 0.19], ['M6 socket head screw counterbore', 0.43307, 6 / 25.4], ['17/32 counterbore for 5/16-18 SHCS', 0.53125, 0.3125], ['1 1/4 cap screw counterbore', 1.875, 1.25], ['.250 socket head counterbore', 0.4375, 0.25],
    ['1/2 counterbore', 0.5, 0], ['counterbore', 0.5, 0], ['1/2 cap screw counterbore', 0.5, 0]]) assert.ok(Math.abs(screwOf({ comment: words, diameter: d }) - screw) < 1e-9, `${words}: ${screwOf({ comment: words, diameter: d })}`);
  assert.equal(TABLE.filter((t) => /counterbore/.test(t.comment)).filter((t) => !screwOf(t)).length, 0);
});

test('a flat step over a drilled hole gets the counterbore cutter of its screw, when that is quicker', () => {
  const quarter = [[0.4375, 0, 0.25], [0.266, 0.25, 1]], p = planOne(HEAD), c = bored(p);
  assert.deepEqual([p.errors, c.kind, c.use, c.tool.tool, c.title, p.cuts.map((q) => q.kind).join()], [[], 'plunge', 'counterbore', 677, 'COUNTERBORE 0.531', 'spot,drill,plunge']);
  assert.equal(c.at[0].z, -0.3125);
  // an end mill of just that size goes faster; without one the cutter is quicker than going round
  assert.equal(bored(planOne(quarter)).tool.tool, 6);
  assert.equal(bored(planOne(quarter, { tools: without(/^7\/16 end mill/) })).tool.tool, 676);
  // the control's own cycle goes straight down with a big end mill, and is done sooner
  assert.equal(bored(planOne(HEAD, { quick: false })).kind, 'bore');
  for (const quick of [true, false]) {
    const none = planOne(HEAD, { quick, tools: without(/end mill/) });
    assert.deepEqual([none.errors, bored(none).tool.tool], [[], 677]);
    // chosen by hand, either way
    assert.equal(bored(planOne(HEAD, { quick, over: { [c.key]: { tool: 4 } } })).tool.tool, 4);
    const own = bored(planOne(quarter, { quick, over: { 'bore 0.4375': { tool: 676 } } }));
    assert.deepEqual([own.use, own.kind, own.choices.some((t) => t.tool === 6)], ['counterbore', 'plunge', true]);
  }
  // a tool that is in the program anyway needs no change: then going round with it is quicker
  assert.equal(planOne([[0.53125, 0, 0.3125], [0.4062, 0.3125, 0.5], [0.332, 0.5, 1]], {}).cuts.some((q) => q.use === 'counterbore'), false);
});

test('a counterbore cutter is left alone where its pilot has no hole, or no room', () => {
  const tools = without(/end mill, 2 flute|^11 mm|^7\/16 end|^17\/32/), no = (levels, more, why) => { const c = bored(planOne(levels, { tools, ...more })); assert.ok(!c || c.use !== 'counterbore', why); };
  assert.equal(bored(planOne([[0.4375, 0, 0.25], [0.266, 0.25, 1]], { tools })).use, 'counterbore');
  no([[0.4375, 0, 0.25], [0.238, 0.25, 1]], {}, 'the hole is no wider than the pilot');
  no([[0.4375, 0, 0.25], [0.302, 0.25, 1]], {}, 'the hole is far too wide for it');
  no([[0.4375, 0, 0.25], [0.266, 0.25, 0.45]], { end: 'point' }, 'the hole is not deep enough');
  no([[0.4375, 0, 0.25], [0.266, 0.25, 1]], { end: 'flat' }, 'the hole is milled, and later');
  no([[0.4375, 0, 0.25], [0.266, 0.25, 1]], { over: { 'drill 0.266': { skip: true } } }, 'its hole is left out');
  no([[0.4375, 0, 0.25]], { end: 'flat' }, 'there is no hole');
  no([[0.4375, 0, 0.8], [0.266, 0.8, 1.6]], {}, 'far too deep for it');
  no([[0.4445, 0, 0.25], [0.266, 0.25, 1]], {}, 'it is too small');
  no([[0.43, 0, 0.25], [0.266, 0.25, 1]], {}, 'it is too big');
  no([[0.4375, 0, 0.25], [0.266, 0.25, 1]], { tools: tools.map((t) => (t.tool === 676 || t.tool === 684 ? { ...t, comment: '7/16 counterbore' } : t)) }, 'nobody knows its pilot');
  // a blind hole that is deep enough: the pilot ends over the drill's point
  const blind = planOne([[0.4375, 0, 0.25], [0.266, 0.25, 0.5]], { tools, end: 'point' });
  assert.equal(bored(blind).use, 'counterbore');
  assert.ok(bored(blind).at[0].z - bored(blind).tool.diameter / 2 > -0.5);
  // from the second side, over a hole the first one drilled: its middle is not open from here
  const back = planHoles({ holes: [{ x: 1, y: 1, end: 'open', gap: Infinity, cut: [{ type: 'cyl', r: 0.133, top: -0.25, bottom: -1, faces: [] }], levels: [{ type: 'cyl', r: 0.21875, top: 0, bottom: -0.25, faces: [] }] }], odd: [], elsewhere: [], lost: [], missing: [] },
    tools, { stock: { min: [0, 0, -1], max: [2, 2, 0] }, bottom: -1, top: 0, material: 'aluminum', quick: true, maxRpm: 3750, pockets: [], outline: null, spot: true });
  assert.notEqual(bored(back).use, 'counterbore');
});

/** what a counterbore cutter does: neither it nor its pilot, half its diameter long, touches anything but the step, at feed */
function counterboreMoves(gcode, holes, top = 0) {
  let n = 0;
  for (const m of movesOf(gcode)) {
    const t = byNo.get(m.tool);
    if (!t || !/counterbore/.test(t.comment)) continue;
    const pilot = t.diameter / 2, low = Math.min(m.from[2], m.to[2]) - pilot;
    if (low >= top) continue;
    n += 1;
    assert.ok(m.from[0] === m.to[0] && m.from[1] === m.to[1], `its pilot goes across in the metal: ${JSON.stringify(m)}`);
    const h = holes.find((q) => Math.hypot(q.x - m.to[0], q.y - m.to[1]) < 1e-3);
    assert.ok(h && low >= h.bottom && Math.min(m.from[2], m.to[2]) >= h.step - 1e-4 && 2 * screwOf(t) < 2 * h.d, JSON.stringify(m));
    if (m.to[2] < m.from[2]) assert.equal(m.g, 1, 'down at feed');
  }
  return n;
}
test('counterbores on a plate, with stock on top and a clamp: the pilot is out of everything when it travels', () => {
  const part = FIXTURE('part_screws'), holes = [[0.6, 0.6, 0.332, -0.3125, -1.1], [3.4, 1.4, 0.332, -0.3125, -1.1], [0.6, 1.4, 0.35433, -0.31497, -0.8], [3.4, 0.6, 0.35433, -0.31497, -0.8]].map(([x, y, d, step, bottom]) => ({ x, y, d, step, bottom }));
  for (const [block, holding, top] of [[undefined, [], 0], [{ min: [-0.1, -0.1, -1.1], max: [4.1, 2.1, 0.12] }, [], 0], [undefined, [{ kind: 'clamp', at: [2, 1.75, 0], size: [0.5, 0.4, 0.5], setup: 'top' }], 0.5]]) {
    for (const material of ['aluminum', 'steel']) {
      const m = makeProgram({ ...part, holding }, { tools: TABLE, material, block });
      assert.deepEqual([m.errors, m.warnings], [[], []]);
      assert.deepEqual(m.cuts.filter((c) => /^COUNTERBORE/.test(c.title)).map((c) => c.tool), [685, 677, 6]);
      assert.equal(counterboreMoves(m.program, holes), 4 * 2);          // down and up in each
      assert.match(m.program, /\(T685 LENGTH: TO ITS CUTTING EDGES, NOT TO ITS PILOT\)\n\(COUNTERBORE 0\.5906: 2\)/);
      // across only higher than its pilot is long, over the clamp as well
      for (const q of movesOf(m.program)) if ([677, 685].includes(q.tool) && (q.from[0] !== q.to[0] || q.from[1] !== q.to[1])) assert.ok(Math.min(q.from[2], q.to[2]) - byNo.get(q.tool).diameter / 2 > top + 0.1);
    }
  }
  const dp = makeProgram(part, { tools: without(/end mill/), out: 'dp' });
  assert.deepEqual(dp.errors, []);
  assert.match(dp.program, /\(T\)T677 LENGTH: TO ITS CUTTING EDGES, NOT TO ITS PILOT\$\nN\d+\(T\)COUNTERBORE 0\.531 - 2\$\nN\d+\(0\)X[\d.]+Y[\d.]+Z-0\.3125W0\.3656O0\.631\dG2L0\.3F[\d.]+\$/);
  const plan = planPart(part, part.setups[0], placed(part), TABLE, cleanCam({}), null);
  assert.deepEqual([plan.errors, plan.left], [[], []]);
  guided(plan);
});

// ---- the fillet round a pocket's floor
const FILLETED = () => { const part = FIXTURE('part_fillet'); return { part, plan: (cam = {}, tools = TABLE) => planPart(part, part.setups[0], placed(part), tools, cleanCam(cam), null) }; };
const named = (p, is) => p.cuts.filter((c) => is.test(c.title) && !c.skip).map((c) => [c.title, c.tool.tool]);

test('a corner-radius end mill makes the fillet round a floor when it has that radius, else the ball does', () => {
  const { part, plan } = FILLETED(), p = plan();
  assert.deepEqual([p.errors, p.left], [[], []]);
  const made = named(p, /^FILLET/);
  assert.deepEqual(made.map((c) => c[0]), ['FILLET R0.75 ROUND POCKET 80.00 × 10.00', 'FILLET R1.50 ROUND POCKET 44.00 × 36.00']);
  for (const [, no] of made) assert.match(byNo.get(no).comment, /^\[BULL/);
  assert.equal(named(p, /^(?:BALL|CORNER-RADIUS) MILL/).length, 1);
  assert.ok(p.cuts.findIndex((c) => c.kind === 'fillet') > p.cuts.findLastIndex((c) => c.kind === 'walls'), 'after both walls are cut to size');
  // none in the table, or none that fits, or left out by hand: they are made as any curved face, pass by pass
  for (const [cam, tools] of [[{}, without(/BULL/)], [{}, TABLE.map((t) => (/BULL/.test(t.comment) ? { ...t, profile: { ...t.profile, corner_radius: 0.05 } } : t))], [{ over: Object.fromEntries(p.cuts.filter((c) => c.kind === 'fillet').map((c) => [c.key, { skip: true }])) }, TABLE]]) {
    const q = plan(cam, tools);
    assert.deepEqual([q.errors, q.left, named(q, /^FILLET/)], [[], [], []]);
    assert.ok(named(q, /^(?:BALL|CORNER-RADIUS) MILL/).length >= 1);
    assert.equal(q.cuts.filter((c) => c.kind === 'surface').reduce((n, c) => n + c.curves.reduce((k, r) => k + r.faces.length, 0), 0), p.cuts.filter((c) => c.kind === 'surface').reduce((n, c) => n + c.curves.reduce((k, r) => k + r.faces.length, 0), 0) + 8 + 4);
  }
  // with a wall left as it was roughed there is more metal than the fillet's
  const rough = plan({ over: Object.fromEntries(p.cuts.filter((c) => c.kind === 'walls').map((c) => [c.key, { skip: true }])) });
  assert.deepEqual(named(rough, /^FILLET/), []);
  for (const out of ['ngc', 'dp']) assert.deepEqual(makeProgram(part, { tools: TABLE, out }).errors, []);
});

test('the fillet is the part\'s own shape, along the wall and in its corners, and a path that isn\'t is refused', () => {
  const { plan } = FILLETED(), p = plan(), k = 1 / 25.4, cell = 5e-4, n = 400;
  // [the wall's place, the way into the pocket, the radius, the floor]
  for (const [x, y, u, v, r, z] of [[6 * k, 36 * k, 1, 0, 1.5 * k, -9 * k], [28 * k, 54 * k, 0, -1, 1.5 * k, -9 * k], [(13 - 7 * Math.SQRT1_2) * k, (25 - 7 * Math.SQRT1_2) * k, Math.SQRT1_2, Math.SQRT1_2, 1.5 * k, -9 * k], [50 * k, 4 * k, 0, 1, 0.75 * k, -5 * k], [10 * k, 9 * k, 1, 0, 0.75 * k, -5 * k]]) {
    const map = stampCuts(new Float32Array(n * n).fill(0), { nx: n, ny: n, cx: cell, cy: cell, X0: x - n * cell / 2, Y0: y - n * cell / 2 }, p.cuts.filter((c) => c.kind === 'fillet'), 0);
    for (const s of [0.25, 0.5, 0.75, 1, 1.3]) {
      const i = Math.floor((s * r * u) / cell + n / 2), j = Math.floor((s * r * v) / cell + n / 2), at = [(i + 0.5 - n / 2) * cell, (j + 0.5 - n / 2) * cell], d = at[0] * u + at[1] * v;
      const want = z + (d < r ? r - Math.sqrt(r * r - (r - d) ** 2) : 0);
      assert.ok(Math.abs(map[j * n + i] - want) < 1.2e-3, `${s} of the radius from the wall at ${x / k}, ${y / k}: ${map[j * n + i]}, not ${want}`);
    }
  }
  const c = p.cuts.find((q) => /^FILLET R1\.50/.test(q.title)), low = c.of, up = low.parent, t = c.tool, o = { tool: t.diameter, round: t.profile.corner_radius, from: 0, clear: 0.1, cleared: 0.25, drop: () => ({ z: low.z }) };
  assert.ok(filletPath(up, low, o));
  assert.throws(() => filletPath(up, low, { ...o, drop: () => ({ z: low.z + 0.003 }) }), /cut into the part/);
  assert.equal(filletPath(up, low, { ...o, tool: 0.75 }), null, 'it does not get into the corners');
  assert.equal(filletPath(up, low, { ...o, cleared: 0.8 }), null, 'there is no place to come down');
});
