// One program for all of a part (planner/sides/part_whole.js): which holdings, how each is held (part_hold.js), one text of all of them (part_whole_text.js),
// and what comes out when that text is cut in a 3D model that knows nothing of the planner (for-developers/check_sides.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as make from '../../../planner/part_make.js';
import * as geom from '../../../planner/part_geom.js';
import * as holes from '../../../planner/holes/part_holes.js';
import * as cam from '../../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole, keyIn, overOf } from '../../../planner/sides/part_whole.js';
import { inVise, pieceIn, cleanVise, touches, zeroFrom, fitNotes, intoStop, besideNote } from '../../../planner/holding/part_hold.js';
import { viseBoxes } from '../../../simulator/vise-and-clamps/vise_view.js';
import { joinPrograms } from '../../../planner/sides/part_whole_text.js';
import { turnBetween } from '../../../planner/sides/part_sides.js';
import { waysOf } from '../../../planner/other-ways/part_ways.js';
import { makeNeeded, heldAs } from '../../../planner/sides/part_whole.js';
import { clampOf } from '../../../planner/other-ways/part_cost.js';
import { cleanMachine } from '../../../planner/speeds-and-feeds/machine_time.js';
import { cutAll, eachMove } from '../../../for-developers/check_sides.mjs';

const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [8, 0.0625, '1/16 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'],
  [28, 0.25, '[DRILL 118] 1/4'], [29, 0.3125, '[DRILL 118] 5/16'], [31, 0.375, '[DRILL 118] 3/8'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill'], [32, 0.125, '[BALL] 1/8 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url), 'utf8')), mods = { ...make, ...geom, ...holes, ...cam };
const made = new Map(), whole = (name, o = {}) => { const k = JSON.stringify([name, o]); if (!made.has(k)) made.set(k, makeWhole(PARTS[name].part, { ...PARTS[name].options, tools: TOOLS, partial: true, few: false, ...o })); return made.get(k); };
const near = (a, b, e = 1e-4) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < e), `${a} is not ${b}`);

test('what one more clamping counts for, as the shop says it', () => {
  // (the block with a V: four times in the vise, or twice and much more cutting)
  const sides = (o = {}) => whole('vee_block', o).holdings.map((h) => h.side), few = sides({ machine: { change: 2, clamp: { again: 60, loose: 10 } } });
  assert.ok(few.length < sides().length, `${few} against ${sides()}`);
  assert.deepEqual([clampOf(null), clampOf({}, { kind: 'soft' }), clampOf({ clamp: { again: 25, loose: 0 } }, { kind: 'loose' })], [10, 20, 25]);
  assert.deepEqual([cleanMachine({}).clamp, cleanMachine({ clamp: { again: 25, loose: -1 } }).clamp, cleanMachine({ clamp: 'x' }).clamp], [undefined, { again: 25, loose: 10 }, undefined]);
});

test('the one text cuts every side, and nothing out of the part', () => {
  for (const [name, sides] of [['under_and_front', ['Top', 'Bottom', 'Front']], ['crossing', null], ['thread_far_side', null], ['vee_block', null], ['wide_plate', null]]) {
    const w = whole(name), lines = w.program.split('\n'), does = w.holdings.filter((h) => h.ok), { part } = PARTS[name];
    assert.deepEqual([w.ok, w.errors], [true, []], name);
    if (name === 'wide_plate') { assert.deepEqual([w.holdings.at(-1).ok, w.check.done], [false, false]); assert.match(w.warnings.join(), /Not made: Bottom up: .*#4-40/); }          // no tool here makes its threads
    if (sides) assert.deepEqual(w.holdings.map((h) => h.side), sides);
    const setups = does.map((h) => ({ name: h.setup, face: h.face, origin: h.origin })), programs = does.map((h) => ({ ok: true, side: h.side, face: h.face, program: lines.slice(h.lines[0].stop, h.lines[0].to).join('\n') }));
    const r = cutAll(mods, { ...part, setups }, { programs, block: w.block }, TOOLS, { cell: 0.02 });
    assert.deepEqual([r.gouge, r.rapid < 0.03], [0, true], `${name}: ${JSON.stringify(r)}`);
    if (name === 'wide_plate') continue;
    assert.equal(r.left, 0, name);
    assert.deepEqual([w.check.done, w.check.words], [true, 'All of it is made'], name);
  }
});

test('one text: an offset for each holding, a stop before each but the first, every line in one of them', () => {
  const w = whole('under_and_front'), lines = w.program.split('\n'), at = (n) => lines[n - 1];
  assert.equal(lines.filter((l) => l === 'M0').length, 2);
  assert.equal(lines.filter((l) => /^M30/.test(l)).length, 1);
  assert.deepEqual(w.holdings.map((h) => h.zero.wcs), ['G54', 'G55', 'G56']);
  for (const h of w.holdings) {
    const [q] = h.lines, mine = lines.slice(q.from - 1, q.to);
    assert.match(at(q.from), new RegExp(`^\\(HOLDING ${h.n} OF 3: ${h.side.toUpperCase()} UP\\)$`));
    assert.match(at(q.change), /^T\d+ M6 G43 H\d+$/);
    assert.deepEqual([...new Set(mine.filter((l) => /^G5\d/.test(l)))], [h.zero.wcs]);
    if (h.n < 2) { assert.equal(q.stop, 0); continue; }
    assert.equal(at(q.stop), 'M0');
    // up, still, and out of the way before it; the tool comes in anew after it, so that the rest can be started there
    assert.deepEqual(lines.slice(q.from - 3, q.from - 1), ['M9', 'M5']);
    assert.ok(q.change > q.stop);
  }
  const o = [...w.program.matchAll(/^o(\d+) if/gm)].map((m) => m[1]);
  assert.equal(new Set(o).size, o.length, 'no number of an o-word twice');
  assert.equal(makeWhole(PARTS.under_and_front.part, { ...PARTS.under_and_front.options, tools: TOOLS, partial: true, few: false }).program, w.program, 'the same program every time');
});

test('against the stop: the vise stands still, so what touches it is at the same place in every holding', () => {
  for (const vise of [{}, { stop: 'right' }, { fixed: 'front', stop: 'right' }]) {
    const w = whole('under_and_front', { vise }), res = PARTS.under_and_front.part, { block } = w, setups = w.holdings.map((h) => ({ name: h.setup, face: h.face, origin: h.origin }));
    // the block goes in at first with its sides at the stop, the fixed jaw and on the parallels
    const place = [vise.stop === 'right' ? block.max[0] : block.min[0], vise.fixed === 'front' ? block.min[1] : block.max[1], block.min[2]], part = geom.placePart({ ...res, edges: [] }, setups[0], 'inch').bounds;
    w.holdings.slice(1).forEach((h, i) => {
      // what is left of it then: the part, and what the first holding had in its jaws under it
      const { rows, shift } = turnBetween(res, setups[0], setups[i + 1]), body = i ? part : { min: [block.min[0], block.min[1], block.min[2]], max: [block.max[0], block.max[1], part.max[2]] }, ends = [body.min, body.max].map((p) => rows.map((r, a) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + shift[a]));
      const box = { min: ends[0].map((v, a) => Math.min(v, ends[1][a])), max: ends[0].map((v, a) => Math.max(v, ends[1][a])) }, on = h.how.touch.at;
      near(on.map((v, a) => v + h.zero.add[a]), [place[0], place[1], place[2] + w.holdings[0].how.grip - h.how.grip]);          // zero[n] + c[n] = zero[1] + c[1], and as much lower as it sits deeper
      assert.deepEqual(h.zero.sure, { x: '', y: '', z: '' });
      assert.ok(Math.abs(on[2] - box.min[2]) < 1e-4, `${h.words} lies on ${on[2]}, its lowest is ${box.min[2]}`);
      assert.ok(on[0] >= box.min[0] - 1e-4 && on[0] <= box.max[0] + 1e-4 && [box.min[0], box.max[0], part.min[0], part.max[0]].some((v) => Math.abs(v - on[0]) < 1e-4));
    });
    const said = [...w.program.matchAll(/^\(ZERO (G5\d) IS G54 X(\S+) Y(\S+) Z(\S+)\)$/gm)];
    assert.equal(said.length, 2);
    said.forEach((m, i) => near(m.slice(2).map(Number), w.holdings[i + 1].zero.add, 6e-5));
  }
  const a = { jaws: 'Y', touch: { at: [0, 2, -1], flat: [true, true, true] } }, b = { jaws: 'X', touch: { at: [1, 1, -2], flat: [true, false, true] } };
  assert.deepEqual(zeroFrom(a, { ...b, jaws: 'Y' }, { tall: true, parallels: 0.5 }), { add: [-1, 1, 1.5], sure: { x: '', y: 'the side that touches there is not flat: find it anew', z: '' } });
  assert.match(zeroFrom(a, b).sure.x, /jaws close the other way/);
  assert.match(zeroFrom(a, b).height, /height that was typed/);
  assert.equal(zeroFrom(null, b), null);
});

test('the vise is turned between two holdings: that is said, and no zero is computed over it', () => {
  const w = whole('under_and_front', { held: { '-Z': { jaws: 'X' } } }), [, two, three] = w.holdings;
  assert.deepEqual(w.holdings.map((h) => h.how.jaws), ['Y', 'X', 'Y']);
  assert.deepEqual([two.zero.add, three.zero.add], [null, null]);
  assert.doesNotMatch(w.program, /\(ZERO G5/);
  assert.match(two.say, /Turn the vise first, so that its jaws close left to right\. Its zero is found anew then\./);
  // (before the piece goes in, and once: not again behind the words that say how)
  assert.match(two.say, /^Turn the vise first/);
  assert.equal(w.program.split('\n').filter((l) => /TURN THE VISE FIRST/.test(l)).length, 2);         // (each of the two holdings before which it is turned)
});

test('what there is to see to before a piece goes into this vise', () => {
  const len = (v) => `${+v.toFixed(3)} in`, vise = cleanVise({ high: 1.75, wide: 4, parallels: [1, 1.25] }), how = { jaws: 'Y', grip: 0.25, parallels: 1.5, lies: { z: -1 } }, piece = { min: [0, 0, -1], max: [6, 2, 0] };
  assert.deepEqual(fitNotes(how, piece, cleanVise({}), len), []);
  assert.deepEqual(fitNotes({ ...how, low: -0.8 }, piece, vise, len, [3.5, 0]), ['It takes parallels 1.5 in high, and none of yours are: put something that high under it', 'It is 6 in long and the jaws are 4 in wide: 2 in of it sticks out. Put a jack under that end',
    'A cutter passes where the stop stands: the stop has to end 0.1 in or more below the top of the jaws, or come away once the piece is clamped', 'The vises are 3.5 in apart, and each is 4 in wide: they do not fit beside each other']);
  // a narrow one makes the jaw tilt when it is not in the middle of the jaws
  assert.equal(besideNote({ from: 0, to: 2.142, long: 0.87, open: 1.998, thick: 2, jaws: 'Y' }, cleanVise({}), len, { min: [0, 0, 0], max: [2.126, 2, 1] }), 'Only 0.87 in of the jaws touch it, and it is open in between. If it is not in their middle, clamp a 2 in spacer between them at their other end, or the jaw tilts');
  assert.match(besideNote({ from: 0, to: 2.142, long: 2.142, open: 2, jaws: 'Y' }, cleanVise({}), len, { min: [0, 0, 0], max: [2.126, 2, 1] }), /^Only 2.126 in of the jaws touch it\./);
  assert.equal(besideNote({ from: 0, to: 1.5, long: 1.5, open: 0.75 }, cleanVise({}), len), 'Only 1.5 in of the jaws touch it. If it is not in their middle, clamp a 0.75 in spacer between them at their other end, or the jaw tilts');
  assert.equal(besideNote({ from: 0, to: 3, open: 0.75 }, cleanVise({}), len), '');
  // the way round a part goes down beside its end, between the jaws: that is where the stop is
  const cut = (x, z) => [{ tool: { diameter: 0.5 }, at: [{ x, y: 1, start: { x, y: 1, z: 1 }, path: [{ g: 1, z }] }] }], at = { ...how, at: [0, 2], stop: 'left', touch: { at: [0, 2, -1] } };
  assert.deepEqual([intoStop(cut(-0.25, -0.7), at).deep, intoStop(cut(0.3, -0.9), at).deep, +intoStop(cut(-0.25, -0.8), at).deep.toFixed(3), +intoStop(cut(-0.25, -0.8), at).low.toFixed(3)], [0, 0, 0.5, -0.8]);
  assert.equal(intoStop(cut(6.25, -0.8), { ...at, stop: 'right', touch: { at: [6, 2, -1] } }).deep > 0.4, true);
  // wider than it opens: no soft jaws in the same vise, but clamps
  const big = whole('under_and_front', { vise: { open: 1.5 } });
  assert.deepEqual(big.holdings.map((h) => [h.how.kind, !!h.how.big]), [['loose', true], ['loose', true], ['vise', false]]);
  assert.match(big.holdings[1].how.words, /^Clamped on the table, or in a bigger vise: yours can't hold it, it is 2 in wide and the vise opens 1\.5/);
  // in the program and on the page
  const w = whole('under_and_front', { vise: { wide: 2 } });
  assert.match(w.holdings[0].how.notes.join(), /jaws are 2 in wide: 1\.25 in of it sticks out/);
  assert.match(w.program, /\(IT IS 3\.25 IN LONG AND THE JAWS ARE 2 IN WIDE/);
});

test('what a vise grips: two flat sides, not where it is cut, not wider than it opens', () => {
  const res = PARTS.under_and_front.part, setup = res.setups[0], b = geom.placePart({ ...res, edges: [] }, setup, 'inch').bounds, all = { min: [...b.min], max: [...b.max] }, piece = pieceIn(res, setup, all, [], setup), vise = cleanVise({});
  const how = inVise(res, setup, piece, { vise });
  assert.equal(how.jaws, 'Y');
  assert.ok(how.grip >= 0.125 && how.grip <= 0.25);
  near(touches(how, piece, vise).at, [b.min[0], b.max[1], b.min[2]]);
  assert.match(inVise(res, setup, piece, { vise: cleanVise({ open: 1 }) }).why, /the vise opens 1/);
  // a V or a slot in the end that comes to the stop: a stop in the middle would go into it, and everything would be cut beside its place
  const block = { min: [0, 0, -3], max: [1.75, 2.5, 0], exact: (_i, v) => v }, held = { jaws: 'Y', at: [0, 2.5], lies: { z: -3 }, grip: 0.25 }, vee = { ...block, solid: (x, y, z) => x > 0 && x < 1.75 && y > 0 && y < 2.5 && z > -3 && z < 0 && x > 0.75 - Math.abs(y - 1.25) }, say = (v) => `${+v.toFixed(2)} in`;
  const t = touches(held, vee, vise);
  assert.ok(Math.abs(t.at[0]) < 0.02);
  assert.ok(t.beside && (t.beside[1] <= 0.55 || t.beside[0] >= 1.95), JSON.stringify(t));
  assert.match(fitNotes({ ...held, touch: t, parallels: 1.5 }, vee, vise, say).join(), /open in the middle: set the stop so that it touches 0\.\d+ in from its front/);
  const stop = viseBoxes({ how: { ...held, kind: 'vise', stop: 'left', touch: t }, box: { min: block.min, max: block.max } }).filter((b) => b.tone === 'stop')[0];
  assert.ok(stop.lo[1] >= t.beside[0] - 0.01 && stop.hi[1] <= t.beside[1] + 0.01, JSON.stringify([stop, t.beside]));
  const whole1 = { ...block, solid: (x, y, z) => x > 0 && x < 1.75 && y > 0 && y < 2.5 && z > -3 && z < 0 };
  assert.equal(touches(held, whole1, vise).beside, undefined);
  // a round one has no two flat sides
  const round = { ...piece, solid: (x, y, z) => z > b.min[2] && z < b.max[2] && Math.hypot(x - 1.5, y - 1) < 0.9, exact: () => null };
  assert.match(inVise(res, setup, { ...round, min: [0.6, 0.1, b.min[2]], max: [2.4, 1.9, b.max[2]] }, { vise }).why, /flat sides/);
});

test('conversational: events numbered through, repeats still from their own event, offsets E2 and on', () => {
  const a = '(P)\nN2(S)P1$\nN4(T)MADE FROM THE PART$\nN6(9)E1$\nN8(9)M6T5$\nN10(0)X1.Y1.$\nN12(6)F10T2X3.$\nN14(9)M30$\nEND\n';
  const { text, marks } = joinPrograms([{ program: a, title: 'Top up' }, { program: a, title: 'Front up', times: 2, zero: { add: [0, 1, 2] }, stop: { x: 1, y: 2, up: 3, words: 'Stand it up.' }, again: 'The next one.' }], { kind: 'dp', mm: true });
  const lines = text.trim().split('\n'), no = lines.filter((l) => /^N/.test(l)).map((l) => +/^N(\d+)/.exec(l)[1]);
  assert.ok(no.every((v, i) => !i || v > no[i - 1]), text);
  assert.deepEqual([lines[0], lines.at(-1), lines.filter((l) => /\(9\)M30/.test(l)).length, lines.filter((l) => /\(S\)/.test(l)).length], ['(P)', 'END', 1, 1]);
  for (const l of lines) { const m = /\(6\)F(\d+)T2/.exec(l); if (m) assert.match(lines.find((q) => q.startsWith(`N${m[1]}(`)), /X1\.Y1\./); }
  assert.deepEqual(marks.map((q) => [q.holding, q.part, /M0\$/.test(lines[q.stop - 1] || ''), /M6T5/.test(lines[q.change - 1])]), [[1, 0, false, true], [2, 1, true, true], [2, 2, true, true]]);
  assert.match(text, /ZERO G55 IS G54 X0 Y25.4 Z50.8/);
  assert.match(text, /\(0\)Z76\.2\$\nN\d+\(0\)X25\.4Y50\.8\$/);
  assert.equal(lines.filter((l) => /\(9\)E2/.test(l)).length, 2);
  assert.match(joinPrograms(Array(4).fill({ program: '' }), { vises: 3 }).error, /need 12 work offsets, and there are 9/);
});

test('several: a zero in every vise for every holding; a plate is turned over as a whole, its places mirrored; the rest one after the other', () => {
  const v = whole('under_and_front', { copies: { way: 'vises', nx: 2, ny: 1, wcs: true } });
  assert.deepEqual(v.holdings.map((h) => h.zero.all), [['G54', 'G55'], ['G56', 'G57'], ['G58', 'G59']]);
  assert.match(v.program, /\(ZERO G57 IS G55 /);
  assert.deepEqual(v.program.split('\n').slice(v.holdings[1].lines[0].from).filter((l) => /^G5[45]$/.test(l)), []);
  const { part } = PARTS.under_and_front, own = geom.placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds, p = whole('under_and_front', { block: { min: [...own.min], max: [...own.max] }, copies: { way: 'plate', nx: 2, ny: 2, count: 3 } });
  assert.deepEqual([p.ok, p.errors], [true, []]);
  assert.deepEqual(p.holdings.map((h) => [h.side, h.how.kind, h.times, h.lines.length]), [['Top', 'rim', 1, 1], ['Bottom', 'rim', 1, 1], ['Front', 'vise', 3, 3]]);
  // what is cut from below lies within the parts as they were cut from above, turned back over: X as it was, Y from the plate's other edge. The fourth place stays empty
  const lines = p.program.split('\n'), [one, two] = p.holdings, high = two.block.max[1], held = [0, 1, 2].map((n) => [0, 1].map((a) => one.copies.from[a] + (a ? Math.floor(n / 2) * one.copies.stepY : (n % 2) * one.copies.stepX))), hit = new Set();
  assert.ok(Math.abs(high - one.block.max[1] + one.block.min[1]) < 1e-6 && Math.abs(two.block.min[0]) < 1e-6);
  eachMove(lines.slice(two.lines[0].stop, two.lines[0].to).join('\n'), (a, b, { rapid }) => {
    if (rapid || b[2] > -0.05) return;
    const at = [b[0] + one.block.min[0], one.block.max[1] - b[1]], n = held.findIndex((d) => [0, 1].every((i) => at[i] > own.min[i] + d[i] && at[i] < own.max[i] + d[i]));
    assert.ok(n >= 0, `cut at ${at}, where no part is`);
    hit.add(n);
  });
  assert.equal(hit.size, 3);
  assert.equal(p.holdings[1].zero.add, null);
  assert.match(p.program, /PART 3 OF 3\)/);
});

test('the choices for a cut are found again in the whole, and a side can be left out', () => {
  assert.deepEqual([keyIn('+Z', '+Z', 'a b'), keyIn('+Z', '-Y', 'a b')], ['a b', '-Y a b']);
  assert.deepEqual([overOf('+Z', '+Z', { a: 1, '-Y a': 2 }), overOf('+Z', '-Y', { a: 1, '-Y a': 2 })], [{ a: 1 }, { a: 2 }]);
  const w = whole('under_and_front'), keys = w.list.cuts.map((c) => c.key), one = w.list.cuts.find((c) => c.holding === 3 && !c.must);
  assert.equal(new Set(keys).size, keys.length);
  const less = whole('under_and_front', { over: { [one.key]: { skip: true } } });
  assert.equal(less.list.cuts.find((c) => c.key === one.key).skip, true);
  const none = whole('under_and_front', { without: ['-Z'] });
  assert.deepEqual([none.holdings.map((h) => h.side), none.check.done], [['Top', 'Front'], false]);
  assert.match(none.check.words, /its bottom is left out/);
  const top = whole('under_and_front', { begin: 'one' });
  assert.deepEqual([top.holdings.length, top.ways.find((q) => q.id === 'one').taken], [1, true]);
});

test('from holding to holding: the tool that is still in the spindle is no change, and the next one begins with it where that is as good', () => {
  const o = { ...PARTS.crossing.options, tools: TOOLS, partial: true, machine: { rapid: 100, accel: 10, change: 5 } }, w = makeNeeded(PARTS.crossing.part, o), used = w.cuts.filter((c) => c.tool);
  assert.ok(w.ok);
  assert.equal(w.clock.changes, w.holdings.reduce((s, h) => s + h.changes, 0));
  assert.equal(w.clock.changes, used.filter((c, i) => !i || c.tool !== used[i - 1].tool).length);
  // alone the second one is planned as if nothing were in the spindle; with the tool of its first cut in it, that is a change less and no other program
  const { part, options } = PARTS.under_and_front, one = { ...options, tools: TOOLS, partial: true, clock: true, timed: true, out: 'ngc', machine: { rapid: 100, accel: 10, change: 2 } }, a = make.makeProgram(part, one), b = make.makeProgram(part, { ...one, last: a.cuts.find((c) => c.tool).tool });
  assert.ok(b.takes <= a.takes - 2 + 1e-6, `${b.takes} and ${a.takes} minutes`);
});

test('what is worked out for one way to hold it, and used again for the search, gives what planning it from nothing gives', () => {
  let n = 0;
  for (const name of ['thread_far_side', 'under_and_front']) makeWhole(PARTS[name].part, { ...PARTS[name].options, tools: TOOLS, partial: true, machine: { rapid: 100, accel: 10, change: 8 }, twin: (text, anew) => { n += 1; assert.equal(text, anew, name); } });
  assert.ok(n > 1, `${n} tries`);
});

test('the ways to make it are ways to make the whole part, held as it is now', () => {
  const { part, options } = PARTS.under_and_front, o = { ...options, tools: TOOLS, partial: true, few: false, machine: { rapid: 100, accel: 10, change: 2 } }, now = makeNeeded(part, o), id = now.ways.find((q) => q.taken).id;
  const make = (p, { whole: held, ...q }) => makeNeeded(p, { ...q, begin: q.begin || held }), rows = waysOf(part, { ...o, whole: id }, now, undefined, make);
  assert.ok(now.holdings.length > 1 && rows.length > 1, `${rows.length} ways`);
  for (const r of rows) {
    assert.deepEqual(r.made.holdings.map((h) => h.face), now.holdings.map((h) => h.face), r.name);
    assert.deepEqual([r.changes, r.cutting], [r.made.clock.changes, r.made.clock.minutes], r.name);
  }
  // how it is held and how it is cut are two things, and both can be said at once
  const top = makeNeeded(part, { ...o, ...heldAs({ way: 'one', without: [] }), way: 'few' });
  assert.deepEqual([top.ok, top.holdings.length, top.ways.find((q) => q.taken).id], [true, 1, 'one']);
});


// two more: an angle that stands on the thin edge of its foot, and a clamp with a slit whose screw hole goes in from the front and is said to be tapped from the back
const BESIDE = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_beside.json', import.meta.url), 'utf8')), beside = (name, o = {}) => makeWhole(BESIDE[name].part, { ...BESIDE[name].options, tools: [...TOOLS, { tool: 40, diameter: 1, comment: '1 in end mill' }], partial: true, few: false, ...o });
test('what lies on little of the parallels: said in the program, before the piece is clamped', () => {
  for (const out of ['dp', 'ngc']) {
    const w = beside('angle_bracket', { out }), h = w.holdings.find((q) => q.how.tips);
    assert.ok(h, 'nothing of it hangs beside the parallels');
    assert.match(h.say, /Only a small part of it lies on the parallels: put something under the rest\. Push it against the stop/);
    assert.match(w.program.replace(/\$\nN\d+\(T\)/g, ' ').replace(/\)\n\(/g, ' '), /ONLY A SMALL PART OF IT LIES ON THE PARALLELS: PUT SOMETHING UNDER THE REST\. PUSH IT/);
  }
});
test('a through thread that one of the holdings makes from its other end is not left to another program', () => {
  const w = beside('split_clamp');
  assert.ok(w.cuts.some((c) => / 1\/4-20$/.test(c.title)), w.errors.join('; '));
  assert.deepEqual(w.warnings.filter((q) => /by a program of its own/.test(q)), []);
  // nor does a cut say that some stays when the check of the whole finds nothing left
  assert.equal(w.check.done, true, w.check.words);
  assert.deepEqual(w.cuts.flatMap((c) => c.notes).filter((q) => /in the middle stays/.test(q)), []);
  assert.deepEqual(w.warnings.filter((q) => /earlier setup/.test(q)), []);
});

test('in a program of several holdings only the first one says where the raw block lies: the others have their zero from it', () => {
  const { part } = BESIDE.angle_bracket, [x, y] = [part.bounds.max[0] - part.bounds.min[0], part.bounds.max[1] - part.bounds.min[1]], z = part.bounds.max[2] - part.bounds.min[2];
  for (const out of ['dp', 'ngc']) {
    const w = beside('angle_bracket', { out, block: { min: [-0.1, -0.1, -z], max: [x + 0.1, y + 0.1, 0.05] } });
    assert.ok(w.ok && w.holdings.length > 1, w.errors.join('; '));
    assert.equal((w.program.match(/THE RAW BLOCK'S LEFT FRONT CORNER IS AT X-0\.1 Y-0\.1/g) || []).length, 1);
    assert.equal((w.program.match(/THE RAW BLOCK'S TOP IS AT Z0\.05/g) || []).length, 1);
  }
});
test('holes in opposite walls are each made from their own side, also where one is seen through the other', () => {
  const w = whole('across_walls'), sides = w.holdings.filter((h) => /Front|Back/.test(h.side));
  assert.deepEqual([w.ok, w.check.done, sides.length], [true, true, 2]);
  // (the box is 2 deep: neither side goes further than out of its own wall)
  for (const h of sides) for (const c of w.cuts.filter((q) => q.holding === h.n)) assert.ok(c.z > -0.7, `${h.side}: ${c.title} goes to Z${c.z}`);
  const lines = w.program.split('\n'), does = w.holdings.filter((h) => h.ok), { part } = PARTS.across_walls;
  const r = cutAll(mods, { ...part, setups: does.map((h) => ({ name: h.setup, face: h.face, origin: h.origin })) }, { programs: does.map((h) => ({ ok: true, side: h.side, face: h.face, program: lines.slice(h.lines[0].stop, h.lines[0].to).join('\n') })), block: w.block }, TOOLS, { cell: 0.02 });
  assert.deepEqual([r.gouge, r.left], [0, 0]);
});
