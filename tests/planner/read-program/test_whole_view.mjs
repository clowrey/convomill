// A program for a whole part as the view shows it (planner/read-program/whole_view.js, simulator/vise-and-clamps/vise_view.js): its holdings, the time line with its turns, the way of the
// piece from one to the next, and the vise. What is handed to the view is tested here; how it looks is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { turnBetween } from '../../../planner/sides/part_sides.js';
import { placePart } from '../../../planner/part_geom.js';
import { placesOf } from '../../../planner/several-parts/part_copies.js';
import { movesOf } from '../../helpers/moves_of.mjs';

const S = new URL('../../../', import.meta.url).href;
const { holdingsIn, stationsOf, showLine, turnPose, frameAt, at, back, chain, axisOf } = await import('../../../planner/read-program/whole_view.js');
const { visesOf, viseBoxes } = await import('../../../simulator/vise-and-clamps/vise_view.js');
const { timeline, segAtShare } = await import('../../../planner/read-program/next_steps.js');

const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'], [28, 0.25, '[DRILL 118] 1/4'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const { part, options } = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url), 'utf8')).under_and_front;
const programOf = (w) => ({ gcode: w.program, result: { segments: movesOf(w.program) } });
const near = (a, b, e = 1e-6) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < e), `${a} is not ${b}`);
const w = makeWhole(part, { ...options, tools: TOOLS, partial: true }), whole = JSON.parse(JSON.stringify(keptWhole(w).whole)), program = programOf(w), stations = stationsOf(program, whole);

test('the holdings are read out of the text, and every move belongs to one', () => {
  assert.deepEqual(holdingsIn(w.program).map((h) => [h.n, h.of, h.words, h.stop]), w.holdings.map((h) => [h.n, 3, h.words, h.lines[0].stop]));
  assert.deepEqual(holdingsIn('G0 X1\n(HOLDING IT)\n'), []);
  assert.equal(stations.length, 3);
  assert.deepEqual([stations[0].from, stations[2].to], [0, program.result.segments.length]);
  stations.forEach((s, i) => { if (i) assert.equal(s.from, stations[i - 1].to); });
  // going up and out of the way before the stop still belongs to the holding before
  assert.ok(program.result.segments[stations[1].from].line > stations[1].stop && program.result.segments[stations[1].from - 1].line < stations[1].stop);
  assert.deepEqual(stationsOf({ gcode: 'G0 X1', result: { segments: [] } }, whole), []);
  assert.deepEqual(stationsOf(program, null), []);
});

test('what earlier holdings cut is found where the piece lies now', () => {
  const setups = whole.holdings.map((h) => ({ name: h.setup, face: h.face, origin: h.origin })), p = [0.3, -0.2, 0.7];
  for (const [i, s] of stations.entries()) {
    assert.equal(s.before.length, i);
    s.before.forEach((b, j) => { near(at(b, p), at(turnBetween(part, setups[i], setups[j]), p)); assert.deepEqual([b.from, b.to], [stations[j].from, stations[j].to]); });
  }
  near(at(back(stations[1].turn), at(stations[1].turn, p)), p);
  near(at(chain(stations[1].turn, back(stations[1].turn)), p), p);
});

test('the time line stops for each turn: two seconds each, and there and back is the same place', () => {
  const line = timeline(program.result.segments), show = showLine(line, stations);
  assert.equal(show.marks.length, 2);
  assert.ok(Math.abs(show.w * show.seconds - 2) < 1e-9);
  for (const v of [0, 0.1, 0.33, 0.7, 0.999, 1]) { const q = show.from(show.to(v)); assert.ok(q.turn || Math.abs(q.share - v) < 1e-9, `${v}`); }
  const m = show.marks[0], mid = show.from((m.at + m.to) / 2);
  assert.deepEqual([mid.turn.k, +mid.turn.s.toFixed(6)], [1, 0.5]);
  // just before it the first holding is done, just after it the second one begins
  assert.equal(segAtShare(line, show.from(m.at - 1e-7).share).idx < stations[1].from, true);
  assert.equal(segAtShare(line, show.from(m.to + 1e-7).share).idx >= stations[1].from, true);
  const plain = showLine(line, []);
  assert.deepEqual([plain.to(0.4), plain.from(0.4).share, plain.marks], [0.4, 0.4, []]);
});

test('the piece goes up, turns about its middle and comes down exactly where the next holding has it', () => {
  for (const k of [1, 2]) {
    const [was, now] = [stations[k - 1], stations[k]], p = [0.4, 0.6, -0.2];
    near(at(turnPose(was, now, 0), p), p);
    near(at(turnPose(was, now, 1), p), at(now.turn, p).map((v, a) => v + now.off[a]));
    const mid = [0, 1, 2].map((a) => (was.box.min[a] + was.box.max[a]) / 2), half = at(turnPose(was, now, 0.5), mid);
    assert.ok(half[2] - Math.max(mid[2], at(now.turn, mid)[2] + now.off[2]) > 0.3);
    // rigid all the way
    for (const s of [0.2, 0.45, 0.6, 0.9]) { const q = turnPose(was, now, s), [a, b] = [at(q, [0, 0, 0]), at(q, [1, 2, 3])]; assert.ok(Math.abs(Math.hypot(...a.map((v, i) => v - b[i])) - Math.hypot(1, 2, 3)) < 1e-9); }
  }
  assert.deepEqual(axisOf([[1, 0, 0], [0, -1, 0], [0, 0, -1]]), { axis: [1, 0, 0], angle: Math.PI });
  // drawn there: the same place on the screen as the moved point itself
  const f = { M: new Float32Array([0.5, 0.1, 0.2, 0, -0.1, 0.6, 0.1, 0, 0.3, 0, 0.7, 0, 0.1, 0.2, 0.3, 1]), origin: [1, 2, 3], keyDir: [0, 0, 1], fillDir: [1, 0, 0], viewDir: [0, 1, 0] }, q = turnPose(stations[0], stations[1], 0.4), g = frameAt(f, q);
  const on = (fr, p) => [0, 1, 2].map((i) => fr.M[i] * (p[0] - fr.origin[0]) + fr.M[4 + i] * (p[1] - fr.origin[1]) + fr.M[8 + i] * (p[2] - fr.origin[2]) + fr.M[12 + i]);
  near(on(g, [0.4, 0.5, -0.3]), on(f, at(q, [0.4, 0.5, -0.3])), 1e-5);
});

test('the vise stands still: its fixed jaw, its bed and its stop are at the same place in every holding, and the piece touches them', () => {
  const vises = visesOf(stations, placesOf);
  let zero = [0, 0, 0], fixed = null;
  stations.forEach((s, k) => {
    zero = zero.map((v, a) => v + s.off[a]);
    const all = vises(k), jaws = all.filter((b) => b.tone === 'jaw'), stop = all.filter((b) => b.tone === 'stop'), { how } = s.h, a = how.jaws === 'Y' ? 1 : 0;
    assert.equal(jaws.length, 2);
    assert.ok(Math.abs(jaws[0].hi[a] - how.at[0]) < 1e-9 && Math.abs(jaws[1].lo[a] - how.touch.at[a]) < 1e-9);
    assert.ok(jaws.every((b) => Math.abs(b.hi[2] - how.touch.at[2] - how.grip) < 1e-9));
    assert.ok(all.filter((b) => b.tone === 'parallel').every((b) => Math.abs(b.hi[2] - how.touch.at[2]) < 1e-9));
    assert.ok(stop.length === 2 && stop.every((b) => b.hi[2] < jaws[0].hi[2]) && Math.abs(stop[0].hi[1 - a] - how.touch.at[1 - a]) < 1e-9);
    const room = [jaws[1].lo[a], jaws[1].lo[1 - a], jaws[1].lo[2]].map((v, i) => v + zero[[a, 1 - a, 2][i]]);
    if (fixed) near(room, fixed, 1e-4); else fixed = room;
    // open: only the other jaw goes
    const wide = vises(k, 1).filter((b) => b.tone === 'jaw');
    assert.deepEqual([wide[1].lo[a], wide[0].hi[a] < jaws[0].hi[a] - 0.1], [jaws[1].lo[a], true]);
  });
  assert.deepEqual(viseBoxes({ how: { kind: 'soft' }, box: stations[0].box }), []);
});

test('a short piece off the middle of the jaws: the spacer it asks for stands at their other end', () => {
  const how = { kind: 'vise', jaws: 'Y', grip: 0.25, from: 0, to: 2, at: [0, 3], open: 3, lies: { z: -3 }, stop: 'left', fixed: 'back', wide: 6, high: 1.75, touch: { at: [0, 3, -3], flat: [true, true, true] }, along: 'Only 2 in of the jaws touch it' }, h = { how, box: { min: [0, 0, -3], max: [2, 3, 0] } };
  const of = (o, more = {}) => viseBoxes({ ...h, how: { ...how, ...more } }, o).filter((b) => b.tone === 'spacer');
  const [s] = of({ middle: 1.5 }), jaws = viseBoxes(h, { middle: 1.5 }).filter((b) => b.tone === 'jaw');
  near([s.lo[1], s.hi[1], s.lo[2], s.hi[2]], [0, 3, -3, -2.75]);                    // as thick as the piece, as high as the jaws hold it
  assert.ok(s.lo[0] > 2.2 && s.hi[0] <= jaws[0].hi[0] && s.hi[0] > jaws[0].hi[0] - 0.1, JSON.stringify(s));
  // off to the other side: the other end; in the middle, or long enough: none
  assert.ok(of({ middle: -1.5 })[0].hi[0] < 0);
  assert.deepEqual([of({ middle: 1 }), of({ middle: 1.5 }, { along: undefined })], [[], []]);
});

test('several out of one plate: turned over as a whole, then one at a time', () => {
  const own = placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds, p = makeWhole(part, { ...options, block: { min: [...own.min], max: [...own.max] }, tools: TOOLS, partial: true, copies: { way: 'plate', nx: 2, ny: 1, count: 2 } }), all = stationsOf(programOf(p), JSON.parse(JSON.stringify(keptWhole(p).whole)));
  assert.deepEqual(p.errors, []);
  assert.equal(all.length, p.holdings.reduce((n, h) => n + h.times, 0));
  const last = all.filter((s) => s.h.times > 1);
  assert.deepEqual(last.map((s) => s.part), [1, 2]);
  const [one, two] = last.map((s) => at(s.before[0], [0.5, 0.5, -0.5])), step = p.holdings[0].copies.stepX;
  near(two.map((v, i) => v - one[i]), [step, 0, 0]);
});
