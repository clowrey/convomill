// What is cut under a ledge, held against the part (planner/check/undercut_check.js, next_undercut.js): no right program is accused, and programs broken on
// purpose are all caught, with the right words. The parts: tests/test-data/parts-in-python/part_undercut.py. LinuxCNC's own moves and random plates: test_undercut_check.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { checkUndercuts, judgeUndercut, undercutFaults, undercutAsks, lookingAt, headsOf, sayUnder, mouthOnly } from '../../../planner/check/undercut_check.js';
import { undercutsOf, isCutOf } from '../../../planner/grooves/part_undercut.js';
import { makeProgram, makeAll } from '../../../planner/part_make.js';
import { placePart } from '../../../planner/part_geom.js';
import { toolUse } from '../../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { readNgc } from '../../helpers/read_ngc.mjs';

const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_undercut.json', import.meta.url), 'utf8'));
const tool = (n, diameter, comment) => { const t = { tool: n, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }; return { ...t, use: toolUse(t) }; };
const TOOLS = [tool(1, 0.125, '1/8 end mill'), tool(2, 0.1875, '3/16 end mill'), tool(3, 0.25, '1/4 end mill'), tool(5, 0.375, '3/8 end mill'), tool(7, 0.5, '1/2 end mill'), tool(20, 0.25, '1/4 drill'), tool(21, 0.5, '1/2 drill'), tool(71, 0.5625, '[TSLOT H0.234 N0.25] 1/4 T-slot cutter'), tool(72, 0.6875, '[TSLOT H0.266 N0.3125] 5/16 T-slot cutter'),
  tool(77, 0.5, '[TSLOT H0.125 N0.19] #404 key seat cutter'), tool(78, 2.5, '[TSLOT H0.0625 N1] slitting saw'), tool(81, 0.75, '[TSLOT H0.3] 3/4 60-deg dovetail cutter'), tool(82, 0.75, '3/4 45-deg dovetail cutter'), tool(90, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill')];
const UNDER = [71, 72, 77, 78, 81, 82], NAMES = ['t14', 't10mm', 'tdiag', 'tentry', 'tblind', 'tcross', 'd60', 'd45', 'gpocket', 'gsaw', 'tstep', 'teehole', 'lslot'];
const len = (v) => `${v.toFixed(3)} in`, fine = () => ({ ok: true, text: 'The cut matches the part' }), made = new Map();
const right = (name) => { if (!made.has(name)) { const m = makeProgram(PARTS[name], { tools: TOOLS, material: 'aluminum', name, leave: true, few: false, fast: false }); assert.ok(m.ok, `${name}: ${m.errors}`); made.set(name, readNgc(m.program)); } return made.get(name); };
const check = (name, segments, o = {}) => { const P = PARTS[name], b = placePart({ ...P, edges: [] }, P.setups[0], 'inch').bounds; return checkUndercuts({ res: P, setup: P.setups[0], segments, tools: TOOLS, block: { min: b.min, max: b.max }, ...o }); };
const RIGHT = 'The cut matches the part, under the ledges of its T-slots too';
const says = (r, o) => judgeUndercut(fine(), r, len, o).text;
const mine = (segments, f) => segments.map((s) => (UNDER.includes(s.tool) ? { ...s, ...f(s) } : s)), moved = (segments, d) => mine(segments, (s) => ({ start: s.start.map((v, i) => v + d[i]), end: s.end.map((v, i) => v + d[i]), ...(s.arc ? { arc: [s.arc[0] + d[0], s.arc[1] + d[1], s.arc[2]] } : {}) }));

test('what the page plans is right, and is not accused', () => {
  for (const name of NAMES) { const r = check(name, right(name)); assert.ok(r && r.cutters.length && r.slots, name); assert.match(says(r).replace(/\. T82's edges are taken.*$/, ''), /^The cut matches the part, under the ledges of its (T-slot|dovetail slot|groove)s?( and (T-slot|dovetail slot|groove)s?)* too$/, name); }
  // a part with nothing under a ledge, and a program without such a cutter
  assert.equal(check('tclosed', right('tclosed')), null);
});

test('0.01 too deep, too high or too far to a side, and 0.004 too: caught, and as much as it is', () => {
  for (const name of NAMES) {
    const [q] = undercutsOf(PARTS[name], PARTS[name].setups[0]), side = [-q.F.dy, q.F.dx];
    for (const [what, d] of [['deep', [0, 0, -0.01]], ['high', [0, 0, 0.01]], ['left', [side[0] * 0.01, side[1] * 0.01, 0]], ['right', [-side[0] * 0.01, -side[1] * 0.01, 0]]]) {
      const r = check(name, moved(right(name), d)), v = judgeUndercut(fine(), r, len);
      assert.equal(v.ok, false, `${name} ${what}`);
      if (what === 'deep') assert.ok(r.deep.length && Math.abs(r.deep[0].depth - 0.01) < 4e-4 && /^Cuts 0\.010 in too deep under the ledge of the /.test(v.text), `${name} ${what}: ${v.text}`);
      const worst = Math.max(...r.deep.map((k) => k.depth), ...r.left.map((k) => k.depth));
      assert.ok(worst > 0.0055 && worst < 0.0145, `${name} ${what}: ${worst}`);
    }
    assert.match(says(check(name, moved(right(name), [0, 0, -0.004]))), /^Cuts 0\.004 in too deep/, name);
  }
});

test('another cutter, too short a way, a rapid through the metal, none of it at all', () => {
  const with1 = (name, n, more) => check(name, mine(right(name), () => ({ tool: n })), { tools: [...TOOLS, ...more] });
  assert.match(says(with1('t14', 72, [])), /^Cuts 0\.0\d+ in into the ledge of the T-slot/);
  assert.match(says(with1('t14', 77, [])), /^Leaves 0\.109 in under the ledge of the T-slot at Y0\.8$/);
  assert.match(says(with1('t14', 99, [tool(99, 0.5325, '[TSLOT H0.234 N0.25] worn')])), /^Leaves 0\.0\d+ in under the ledge/);
  assert.match(says(with1('t14', 99, [tool(99, 0.5625, '[TSLOT H0.214 N0.25] thin')])), /^Leaves 0\.0\d+ in under the ledge/);
  // 0.01 short of the round end of one that is closed there, which is just as wide as the cutter
  for (const name of ['tblind', 'tentry']) assert.match(says(check(name, moved(right(name), [-0.01, 0, 0]))), /^Leaves 0\.0(09|10) in under the ledge of the T-slot$/, name);
  // held back before it is through; and in a blind one before its end
  for (const [name, at] of [['t14', 3.6], ['tblind', 2.4], ['tentry', 2.8]]) { const hold = (p) => [Math.min(p[0], at), p[1], p[2]]; assert.match(says(check(name, mine(right(name), (s) => ({ start: hold(s.start), end: hold(s.end) })))), /^Leaves 0\.\d+ in under the ledge of the T-slot/, name); }
  assert.match(says(check('t14', mine(right('t14'), () => ({ type: 'rapid' })))), /^T71 goes through metal in a rapid move, at X\d/);
  // through the ledge itself in a hurry
  const [x, y] = [2, 0.8];
  assert.match(says(check('t14', [...right('t14'), { type: 'rapid', tool: 71, start: [x, y, -0.534], end: [x, y, 0.5] }])), /^Cuts 0\.\d+ in into the ledge of the T-slot at Y0\.8, on its way up$/);
  const without = right('t14').filter((s) => !UNDER.includes(s.tool));
  assert.equal(says(check('t14', without)), 'The T-slots are not made');
  assert.match(says(check('t14', [...without, ...right('t14').filter((s) => UNDER.includes(s.tool) && Math.min(s.start[1], s.end[1]) > 1.5)])), /^The T-slot at Y0\.8 is not made$/);
  // before its mouth is cut
  assert.match(says(check('t14', [...right('t14').filter((s) => UNDER.includes(s.tool)), ...without])), /^T71's neck runs into metal that nothing has cut yet, at X\d/);
  // a groove in a wall, straight down where nothing is cut
  assert.match(says(check('lslot', [...right('lslot').filter((s) => UNDER.includes(s.tool)), ...right('lslot').filter((s) => !UNDER.includes(s.tool))])), /T77 goes straight down into metal/);
});

test('ways that go down or up while they cut are measured where they are', () => {
  const way = (tool, pts) => pts.slice(1).map((e, i) => ({ type: e[3] === 0 ? 'rapid' : 'feed', tool, start: pts[i].slice(0, 3), end: e.slice(0, 3) })), depth = (name, tool, pts) => check(name, way(tool, pts), { block: null }).deep.map((d) => +d.depth.toFixed(3));
  // (t14: a slot at Y0.8 from -0.54 up to -0.3; d60: its middle at Y1.25, 0.25 deep, 0.05 wider than the cutter)
  assert.deepEqual(depth('t14', 71, [[-0.4, 0.8, 1], [-0.4, 0.8, -0.5, 0], [0, 0.8, -0.5], [4, 0.8, -0.54], [4.4, 0.8, -0.54]]), [0.034]);
  assert.deepEqual(depth('t14', 71, [[-0.4, 0.8, 1], [-0.4, 0.8, -0.534, 0], [0, 0.8, -0.534], [4, 0.8, -0.56], [4.4, 0.8, -0.56]]), [0.02]);
  assert.ok(depth('t14', 71, [[-0.4, 0.8, 1], [-0.4, 0.8, -0.537, 0], [2, 0.8, -0.537], [2, 0.8, 0.5, 0]])[0] > 0.1);
  assert.deepEqual(depth('d60', 81, [[-0.6, 1.25, 1], [-0.6, 1.25, -0.23, 0], [4.6, 1.25, -0.25]]), []);
  const [d] = depth('d60', 81, [[-0.6, 1.275, 1], [-0.6, 1.275, -0.25, 0], [4.6, 1.275, -0.23]]);
  assert.ok(d > 0.0085 && d < 0.0125, d);
});

test('its neck counts too, and its shank when the comment says where that begins', () => {
  assert.match(says(check('t14', right('t14'), { tools: TOOLS.map((t) => (t.tool === 71 ? tool(71, 0.5625, '[TSLOT H0.234 N0.35] thick neck') : t)) })), /^T71's neck goes 0\.03\d in into the part at X/);
  assert.match(says(check('t14', right('t14'), { tools: TOOLS.map((t) => (t.tool === 71 ? tool(71, 0.5625, '[TSLOT H0.234 N0.25] 1/4 T-slot cutter, 0.4 reach, 1/2 shank') : t)) })), /^T71's shank goes 0\.\d+ in into the part at X/);
  assert.equal(says(check('t14', right('t14'), { tools: TOOLS.map((t) => (t.tool === 71 ? tool(71, 0.5625, '[TSLOT H0.234 N0.25] 1/4 T-slot cutter, 0.75 reach, 1/2 shank') : t)) })), RIGHT);
});

test('what nobody has said of a cutter is asked for, and what is left out on purpose is no fault', () => {
  const blind = (words) => check('t14', right('t14'), { tools: TOOLS.map((t) => (t.tool === 71 ? tool(71, 0.5625, words) : t)) }), v = judgeUndercut(fine(), blind('1/4 T-slot cutter'), len);
  assert.deepEqual([v.ok, v.text], [null, 'The cut matches the part. What T71 does under a ledge is not checked, as nobody has said how high its head and how thick its neck is: write that in its words on Tools, as [TSLOT H0.2 N0.25]']);
  assert.match(says(blind('dovetail cutter')), /nobody has said its angle: write that in its words on Tools, as \[TSLOT H0\.2\] 60-deg dovetail cutter$/);
  // the end of it is known all the same
  assert.match(says(check('t14', moved(right('t14'), [0, 0, -0.01]), { tools: TOOLS.map((t) => (t.tool === 71 ? tool(71, 0.5625, '1/4 T-slot cutter') : t)) })), /^Cuts 0\.010 in too deep.*What T71 does under a ledge is not checked/);
  const g = judgeUndercut(fine(), check('d45', right('d45')), len);
  assert.ok(g.ok && /T82's edges are taken to be 0\.26\d in high, as nobody has said it: measure them/.test(g.text));
  const m = makeProgram(PARTS.t14, { tools: TOOLS, material: 'aluminum', name: 't14', leave: true, few: false, fast: false }), keys = m.list.cuts.filter((c) => c.kind === 'under').map((c) => c.key), out = right('t14').filter((s) => !UNDER.includes(s.tool)), none = check('t14', out), left = judgeUndercut(fine(), none, len, { leftOut: keys });
  assert.deepEqual([left.ok, left.asked, left.text], [null, true, 'The T-slots are not made: you left them out. The cut matches the part']);
  assert.deepEqual(undercutFaults(none, len, false, keys).map((f) => f.kind), ['out']);
  // something else was left out, or only one of the two: the other is a fault
  const [a, b] = undercutsOf(PARTS.t14, PARTS.t14.setups[0]), alone = `${keys[0]} ${a.F.xy((a.from + a.to) / 2, (a.lo + a.hi) / 2).map((v) => v.toFixed(2)).join(' ')}`;
  assert.deepEqual([isCutOf(keys[0], a), isCutOf(keys[0], b), isCutOf(alone, a), isCutOf(alone, b), isCutOf(`2|${keys[0]}`, a), isCutOf('groove 0.125 0.200 0.500', a)], [true, true, true, false, true, false]);
  for (const [skip, text] of [[['drill 0.2500'], 'The T-slots are not made'], [['groove 0.125 0.200 0.500'], 'The T-slots are not made'], [[alone], 'The T-slot at Y2.2 is not made']]) { const v = judgeUndercut(fine(), none, len, { leftOut: skip }); assert.deepEqual([v.ok, v.text], [false, text]); }
  const nosize = check('t14', right('t14'), { tools: TOOLS.map((t) => (t.tool === 71 ? { ...t, diameter: 0 } : t)) });
  assert.match(says(nosize), /^The cut matches the part\. What T71 does under a ledge is not checked, as its diameter is not on Tools$/);
  // the tool table's own unit is what has to be written there
  assert.match(judgeUndercut(fine(), blind('1/4 T-slot cutter'), len, { table: 'mm' }).text, /as \[TSLOT H5 N6\]$/);
  assert.match(undercutAsks(check('d45', right('d45')), len, true, 'mm'), /as \[TSLOT H6\.7\]$/);
  // a thread mill is none of these, also when only the program says that it is one; of a cutter that only the program calls a T-slot cutter, the neck is a guess
  assert.equal(headsOf([90, 71, 7], TOOLS).size, 1);
  const by = (from) => headsOf([9], [{ tool: 9, diameter: 0.5, comment: '', profile: { shape: 'tslot', head_height: 0.15, neck_dia: 0.3, explicit: false, from } }]);
  assert.deepEqual([by('thread').size, by('slot').get(9).blind], [0, 'head']);
});

test('it is said beside what the look from above found, and the other sides stay as they were', () => {
  const r = check('t14', moved(right('t14'), [0, 0, -0.01])), left = check('t14', mine(right('t14'), () => ({ tool: 77 })));
  assert.equal(judgeUndercut({ ok: false, text: 'Leaves 0.100 in of metal on', show: true }, r, len).text, 'Leaves 0.100 in of metal on. Besides, it cuts 0.010 in too deep under the ledge of the T-slot at Y2.2');
  // "Show me" goes to what the look from above found first; and what was open stays said
  assert.deepEqual([judgeUndercut({ ok: false, text: 'Leaves 0.100 in of metal on', show: true }, r, len).above, judgeUndercut(fine(), r, len).above, judgeUndercut({ ok: false, text: 'The cutter runs into a clamp' }, r, len).above], [true, false, false]);
  assert.match(judgeUndercut({ ok: null, text: 'From above the cut matches the part. But 20 % of its outline is not cut free', show: true }, r, len).text, /^Cuts 0\.010 in .*\. From above .* not cut free$/);
  // one slot too deep, metal left in the other: both are said
  const two = check('t14', right('t14').map((s) => (s.tool !== 71 ? s : Math.min(s.start[1], s.end[1]) > 1.5 ? { ...s, start: [s.start[0], s.start[1], s.start[2] - 0.03], end: [s.end[0], s.end[1], s.end[2] - 0.03] } : { ...s, tool: 77 })));
  assert.match(says(two), /^Cuts 0\.030 in too deep under the ledge of the T-slot at Y2\.2 and leaves 0\.\d+ in under the ledge of the T-slot at Y0\.8$/);
  const sides = { ok: true, text: 'From this side the cut matches the part', then: 'There is work on its left too: see Sides.' };
  assert.deepEqual(judgeUndercut(sides, check('t14', right('t14')), len), { ...sides, text: 'From this side the cut matches the part, under the ledges of its T-slots too' });
  assert.equal(judgeUndercut(sides, left, len).then, sides.then);
  assert.equal(judgeUndercut({ ...sides, turn: true }, r, len).then, undefined);             // that side has to be right first
  assert.equal(undercutFaults(r, (v) => `${(v * 25.4).toFixed(2)} mm`, true)[0].text, 'cuts 0.25 mm too deep under the ledge of the T-slot at Y55.9');
  assert.equal(undercutAsks(r, len), '');
  // where to look from: along the slot, into its nearer end
  const at = lookingAt(undercutFaults(r, len)[0]);
  assert.ok(Math.abs(((at.az % 360) + 360) % 360 - (undercutFaults(r, len)[0].at[0] < 2 ? 194 : 14)) < 1 && at.half > 0.3);
});

test('the card says what was looked at, and COMPARE that it sees the mouths only', () => {
  const tees = { slots: 2, types: ['tee'] }, all = [tees, null, { slots: 1, types: ['groove'] }];
  for (const [was, now] of [['The cut matches the part, but for sharp inside corners: a round cutter leaves its radius there', 'The cut matches the part, under the ledges of its T-slots too, but for sharp inside corners: a round cutter leaves its radius there'],
    ['The cut matches the part. 4 tabs hold it in the block: saw them through', `${RIGHT}. 4 tabs hold it in the block: saw them through`], ['All of it is made, in 2 holdings', 'All of it is made, in 2 holdings, under the ledges of its T-slots too'], ['All 3 match their parts', 'All 3 match their parts, under the ledges of their T-slots too'],
    ['From above the cut matches the part. But 17 % of its outline is not cut free', 'From above the cut matches the part. But 17 % of its outline is not cut free. It is right under the ledges of its T-slots too'], ['By its plan all of it is made', 'By its plan all of it is made']]) assert.equal(sayUnder(was, [tees]), now);
  assert.equal(sayUnder('All of it is made', all), 'All of it is made, under the ledges of its T-slots and grooves too');
  assert.equal(sayUnder('All of it is made', [null, { slots: 0, types: [] }]), 'All of it is made');
  assert.deepEqual([mouthOnly([tees]).trim(), mouthOnly([{ slots: 1, types: ['dovetail'] }]).trim(), mouthOnly([null])], ['Of its T-slots it shows the mouths only', 'Of its dovetail slot it shows the mouth only', '']);
});

test('a slot in another side of the part, and several parts in one program', () => {
  const a = makeAll(PARTS.tfront, { tools: TOOLS, few: false, fast: false }), front = a.programs[1], first = PARTS.tfront.setups[0], setup = PARTS.tfront.setups.find((s) => s.face === front.face) || { name: front.setup, face: front.face, origin: 'corner' }, res = { ...PARTS.tfront, setups: [first, setup] };
  const at = (segments) => checkUndercuts({ res, setup, segments, tools: TOOLS });
  assert.deepEqual([checkUndercuts({ res, setup: first, segments: readNgc(a.programs[0].program), tools: TOOLS }), says(at(readNgc(front.program)))], [null, 'The cut matches the part, under the ledges of its T-slot too']);
  assert.match(says(at(moved(readNgc(front.program), [0, 0, -0.01]))), /^Cuts 0\.010 in too deep under the ledge of the T-slot$/);
  const two = (d) => [...right('t14'), ...moved(right('t14'), d).filter((s) => UNDER.includes(s.tool))];
  assert.equal(says(check('t14', two([8, 0, 0]), { places: [[0, 0], [8, 0]], block: null })), RIGHT);
  assert.match(says(check('t14', two([8, 0, -0.01]), { places: [[0, 0], [8, 0]], block: null })), /^Cuts 0\.010 in too deep/);
});

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function';
test('on the page: the loaded program, its cutters as the service gives them, and Show me', { skip: !can && 'needs a newer node' }, async () => {
  const { createUndercut } = await import(`${S}page/part/next_undercut.js`), P = PARTS.t14, placed = placePart(P, P.setups[0], 'inch'), shown = [], said = new Map(), out = [];
  let program = null;
  const load = (segments, more = {}) => { program = { title: 'T14.ngc', units: 'inch', tool_table: Object.fromEntries(TOOLS.map((t) => [t.tool, t.diameter])), tool_profiles: Object.fromEntries(TOOLS.map((t) => [t.tool, t.profile])), workpiece: { min: placed.bounds.min, max: placed.bounds.max }, result: { segments }, ...more }; };
  const u = createUndercut({ part: { made: P, setupNow: P.setups[0], placed }, stage: { lookAt: (at, o) => shown.push([at, o]) }, program: () => program, block: () => program.workpiece, words: (n) => said.get(n) ?? TOOLS.find((t) => t.tool === n).comment, table: () => 'inch', len, mm: () => false, leftOut: () => out, show: async (what) => shown.push(what) });
  assert.equal(u.look(), null);
  load(right('t14'));
  assert.deepEqual([u.judge(fine()), u.faults()], [{ ok: true, text: RIGHT }, '']);
  assert.equal(u.look(), u.look());                    // looked at once
  assert.equal(u.old, false);
  said.set(71, '1/4 T-slot cutter, 0.4 reach, 1/2 shank');
  assert.equal(u.old, true);                           // its words on Tools were changed: that is looked at anew
  assert.match(u.judge(fine()).text, /shank goes/);
  said.clear();
  load(moved(right('t14'), [0, 0, -0.01]));
  const v = u.judge(fine());
  assert.ok(v.show && v.under && /too deep under the ledge/.test(u.faults()));
  await u.show(v.under);
  assert.equal(shown[0], 'part');
  assert.ok(shown[1][1].seg > 0 && program.result.segments[shown[1][1].seg].tool === 71);
  // a hole was left out: the assistant is told of the slots all the same
  load(right('t14').filter((s) => !UNDER.includes(s.tool)));
  out.push('drill 0.2500');
  assert.deepEqual([u.judge(fine()).ok, u.faults()], [false, 'the T-slots are not made']);
  out.pop();
  // a check that stops is never taken for a cut that is right
  const warn = console.warn;
  console.warn = () => {};
  load([...right('t14'), { type: 'feed', tool: 71, start: null, end: null }]);
  assert.deepEqual([u.judge(fine()).ok, u.judge(fine()).text, u.faults()], [null, 'The cut matches the part. What is cut under a ledge could not be checked', '']);
  console.warn = warn;
  // the tools come after the program, and nothing was found before: looked at again
  const plain = { made: PARTS.tclosed, setupNow: PARTS.tclosed.setups[0], placed: placePart(PARTS.tclosed, PARTS.tclosed.setups[0], 'inch') }, late = createUndercut({ part: plain, stage: {}, program: () => program, block: () => program.workpiece, words: (n) => said.get(n) ?? '', table: () => 'inch', len, mm: () => false, leftOut: () => [], show() {} });
  load(right('t14'), { tool_profiles: {} });
  assert.deepEqual([late.judge(fine()), late.old], [fine(), false]);
  said.set(71, '1/4 T-slot cutter');
  assert.equal(late.old, true);
  said.clear();
  // a second side: what an earlier one took off the block is not known, so nothing is said of metal that stands
  load(mine(right('t14'), () => ({ type: 'rapid' })));
  assert.match(u.judge(fine()).text, /rapid/);
  load(mine(right('t14'), () => ({ type: 'rapid' })), { origin: { other_side: true } });
  assert.equal(u.judge(fine()).ok, true);
});

test('the 3D view turns to such a place, with a mark on it and the time line at that move', { skip: !can && 'needs a newer node' }, async () => {
  const did = [], stub = `export const PALETTE = []; export function createViewer() { const f = (name) => (...a) => { globalThis.viewerDid.push([name, ...a]); }; return { gl: null, ...Object.fromEntries(['setView', 'setSolidPainter', 'setSolidOptions', 'setResult', 'setWorkpiece', 'highlightSegments', 'setTool', 'setToolPosition', 'requestRedraw', 'redraw', 'setAlso', 'lookAt', 'fit'].map((n) => [n, f(n)])), rayAt() {} }; }`;
  module.registerHooks({ resolve: (s, c, next) => (/\/viewer\.js$/.test(s) ? { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true } : next(s, c)) });
  globalThis.viewerDid = did;
  let frame = null, share = null;
  globalThis.requestAnimationFrame = (f) => { frame = f; };
  const { createStage } = await import(`${S}simulator/next_stage.js`), segments = right('t14'), i = segments.findIndex((s) => s.tool === 71 && s.type === 'feed' && Math.abs(s.end[0] - s.start[0]) > 2), s = segments[i], at = s.start.map((v, k) => (v + s.end[k]) / 2);
  const stage = createStage({ classList: { toggle() {} }, addEventListener() {}, querySelector: () => null }, { onShare: (v, line) => { share = [v, line]; } });
  stage.setSource({ key: 'x', result: { segments }, workpiece: { min: [0, 0, -0.75], max: [4, 3, 0] }, tool_table: { 71: 0.5625 }, tool_profiles: {} });
  stage.lookAt(at, { az: 194, el: 14, half: 0.7, seg: i });
  assert.deepEqual(did.find((q) => q[0] === 'lookAt'), ['lookAt', at, { az: 194, el: 14, half: 0.7 }]);
  frame(0);
  const [to] = did.filter((q) => q[0] === 'setToolPosition' && q[1]).slice(-1).map((q) => q[1]);
  assert.ok(Math.hypot(...to.map((v, k) => v - at[k])) < 0.02, `${to} is not ${at}`);
  assert.ok(share[0] > 0 && share[0] < 1);
  // a place that no move is at: the time line stays
  stage.lookAt(at, { az: 0, el: 14, half: 0.7, seg: -1 });
});
