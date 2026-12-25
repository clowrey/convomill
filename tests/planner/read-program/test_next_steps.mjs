import { fileNamed, programs } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { linesOfCuts } from '../../../planner/read-program/part_cuts.js';
import { plainWords, eventStep, programSteps, segMinutes, timeline, segAtShare, shareAtSeg, pointOn, clock, zeroWords, zeroParts, longTime, surfaceLeft, typedLength, codeUnder, newBlock, sameBlock } from '../../../planner/read-program/next_steps.js';

const ev = (seq, event, title, words) => ({ seq, event, title, words });

test('events read as plain words', () => {
  assert.equal(eventStep(ev('16', '9', 'M FUNCTIONS', [['M', '', '6'], ['T', '', '7']])).title, 'Tool change to T7');
  assert.deepEqual(eventStep(ev('18', '9', 'M FUNCTIONS', [['M', '', '3'], ['S', '', '3800']])), { title: 'Spindle on', detail: '3800 rpm', minor: true });
  assert.deepEqual(eventStep(ev('24', '3', 'FRAME MILL', [['X', 'WIDTH', '5.'], ['Z', 'DEPTH', '-0.3']])),
    { title: 'Frame mill', detail: 'Width 5, depth -0.3', codes: 'X5  Z-0.3', minor: false });
  assert.equal(eventStep(ev('2', '4', 'CIRCLE MILL', [['X', 'CENTER', '2.5'], ['R', 'RADIUS', '1.']])).detail, 'X 2.5, radius 1');
  assert.equal(eventStep(ev('3', '0', 'POSITION', [['X', 'END POINT', '0.']])).detail, 'X0');
});

test('a conversational program splits at its text events and keeps its G-code lines', () => {
  const p = { is_dp: true, lines: ['(P)', 'a', 'b', 'c', 'd'], dp_to_ngc: { 4: [11, 10] },
    events: { 2: ev('1', 'T', 'TEXT', [['T', '', 'HOUSING']]), 3: ev('2', 'T', 'TEXT', [['T', '', 'T7 FRAME']]), 4: ev('3', '3', 'FRAME MILL', [['X', '', '5.']]) } };
  const s = programSteps(p);
  assert.deepEqual(s.map((x) => [x.title, x.steps.length]), [['HOUSING', 0], ['T7 FRAME', 1]]);
  assert.deepEqual(s[1].steps[0].ngc, [10, 11]);
});

test('G-code splits at tool changes, and no line is lost', () => {
  const g = 'G20\n(FACE)\nT1 M6\nG0 X0\n(POCKET)\nG1 X1 F5\nM2';
  const s = programSteps({ is_dp: false, gcode: g, tool_changes: [[3, 1]] });
  assert.deepEqual(s.flatMap((x) => x.steps).flatMap((x) => x.ngc), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(s[1].title, 'T1 face');
  assert.deepEqual(['WALLS OF POCKET 1.500 X 1.250: 1', 'DRILL 0.201: 4', 'T22 0.500 1/2 90-DEG SPOT DRILL', 'Finish pass', 'M5'].map(plainWords), ['Walls of pocket 1.500 × 1.250', '4 × Drill 0.201', 'T22 1/2 90-deg spot drill', 'Finish pass', 'M5']);
  assert.deepEqual(programSteps(null), []);
});

test('what a G-code program of ours says before and between its cuts is no cut', () => {
  const g = '(BOX: A CASE)\n(SETUP TOP, +Z UP: X0 Y0 AT THE CORNER)\n(T7 0.500 END MILL, STICKS OUT 0.9 OR MORE)\nG20\n(T7 0.500 END MILL)\n(HIGH GEAR, 3750 RPM)\nT7 M6\n(POCKET 1 X 2: 1)\nG1 X1 F5\n(T22 0.5 SPOT DRILL)\nT22 M6\n(SPOT: 4)\nG1 Z-1';
  const s = programSteps({ is_dp: false, gcode: g, tool_changes: [[7, 7], [11, 22]] });
  assert.deepEqual(s.flatMap((x) => x.steps).filter((x) => !x.minor).map((x) => x.title), ['Pocket 1 × 2', '4 × Spot']);
  assert.deepEqual(s.map((x) => x.title), ['', 'T7 end mill', 'T22 spot drill']);
  assert.equal(plainWords('SETUP TOP, +Z UP: X0 Y0 AT THE CORNER'), 'Setup top, +Z up: X0 Y0 at the corner');
});

test('every cut of the examples finds its lines in the program, in both kinds', () => {
  let seen = 0;
  for (const f of programs().filter((q) => q.endsWith('.ngc'))) {
    const side = fileNamed(f.replace(/ngc$/, 'cad.json')), raw = fs.existsSync(side) && JSON.parse(fs.readFileSync(side, 'utf8'));
    if (!raw || !raw.part_cuts) continue;
    const gcode = fs.readFileSync(fileNamed(f), 'utf8'), tool_changes = gcode.split('\n').flatMap((t, i) => { const m = /^T(\d+) M6/.exec(t); return m ? [[i + 1, Number(m[1])]] : []; });
    const cuts = raw.part_cuts.cuts.filter((c) => !c.skip), lines = linesOfCuts(cuts, programSteps({ is_dp: false, gcode, tool_changes }));
    assert.deepEqual(cuts.filter((c, i) => !lines[i].length).map((c) => c.title), [], f);
    seen += 1;
  }
  assert.ok(seen > 4);
});

test('a cut of hundreds of thousands of lines shows its first ones, and says how many more there are', () => {
  const ngc = Array.from({ length: 400000 }, (_v, i) => i + 3), g = `(A)\n(B)\n${ngc.map((n) => `X${n}`).join('\n')}`, q = codeUnder(ngc, g);
  assert.deepEqual([q.rows.length, q.more, q.rows[0], q.rows.at(-1)], [300, 399700, [3, 'X3'], [302, 'X302']]);
  assert.deepEqual(codeUnder([2, 9], g.slice(0, 7)), { rows: [[2, '(B)'], [9, '']], more: 0 });
});

test('the time line finds a move from a share of the time and back', () => {
  const seg = (x0, x1, tool, feed_ipm) => ({ type: 'feed', start: [x0, 0, 0], end: [x1, 0, 0], tool, feed_ipm });
  const t = timeline([seg(0, 10, 1, 10), seg(10, 20, 1, 5), seg(20, 30, 2, 10)]);
  assert.equal(t.total, 4);
  assert.deepEqual(t.bands, [{ tool: 1, from: 0, to: 2 }, { tool: 2, from: 2, to: 3 }]);
  assert.deepEqual(segAtShare(t, 0.5), { idx: 1, t: 0.5 });
  assert.deepEqual(segAtShare(t, 1), { idx: 3, t: 0 });
  assert.equal(shareAtSeg(t, 1, 0.5), 0.5);
  assert.equal(shareAtSeg(t, 3), 1);
  assert.equal(shareAtSeg(timeline([]), 0), 0);
  // a machine that speeds up and slows down: short ways to and fro take longer, rapid moves have its own speed, waiting stays
  const m = { rapid: 60, accel: 5 }, to = (a, b, x = {}) => ({ type: 'feed', tool: 1, rpm: 1000, feed_ipm: 60, turns: 1000 * Math.hypot(b[0] - a[0], b[1] - a[1]) / 60, start: [...a, 0], end: [...b, 0], ...x });
  const zig = Array.from({ length: 20 }, (_v, i) => to([i % 2 ? 0.1 : 0, 0], [i % 2 ? 0 : 0.1, 0]));
  assert.ok(timeline(zig, m).total > 1.4 * timeline(zig).total);
  const long = [to([0, 0], [30, 0]), to([30, 0], [30, 30])];
  assert.ok(Math.abs(timeline(long, m).total / timeline(long).total - 1) < 0.02);
  assert.ok(Math.abs(timeline([to([0, 0], [30, 0], { type: 'rapid', turns: 300 })], m).total - 0.5) < 0.01);
  assert.ok(Math.abs(timeline([to([0, 0], [30, 0], { turns: 1500 })], m).total - 1.5) < 0.02);
  const ring = { ...to([0.05, 0], [0.05, 0]), points: Array.from({ length: 17 }, (_v, i) => [0.05 * Math.cos(i * Math.PI / 8), 0.05 * Math.sin(i * Math.PI / 8), 0]), turns: 1000 * 0.31 / 60 };
  assert.ok(timeline([ring, ring, ring], m).total > 1.8 * timeline([ring, ring, ring]).total, 'round a tight arc');
  assert.equal(segMinutes({ turns: 200, rpm: 100 }), 2);
});

test('a point part of the way along a move, and the clock', () => {
  assert.deepEqual(pointOn({ start: [0, 0, 0], end: [4, 0, 0] }, 0.25), [1, 0, 0]);
  assert.deepEqual(pointOn({ points: [[0, 0, 0], [1, 0, 0], [1, 3, 0]] }, 0.5), [1, 1, 0]);
  assert.equal(clock(1.5), '1:30');
  assert.equal(clock(61), '1:01:00');
});

test('a hole cycle is one step with its holes, and lines and arcs in a row are one contour', () => {
  const list = [ev('1', '0', 'POSITION', [['X', '', '1.'], ['Z', '', '-0.25'], ['G', '', '2']]), ev('2', '0', 'POSITION', [['X', '', '2.']]),
    ev('3', '0', 'POSITION', [['G', '', '0']]), ev('4', '0', 'POSITION', [['Z', '', '1.']]),
    ev('5', '1', 'LINEAR MILL', [['X', 'END POINT', '1.']]), ev('6', '2', 'ARC MILL', [['X', 'END POINT', '2.']])];
  const events = Object.fromEntries(list.map((e, i) => [i + 1, e]));
  const p = { is_dp: true, lines: list.map(() => ''), events, dp_to_ngc: { 1: [1], 2: [2], 3: [3], 4: [4], 5: [5], 6: [6] } };
  const [s] = programSteps(p);
  assert.deepEqual(s.steps.map((x) => [x.title, x.detail, x.minor, x.ngc]), [['Counterbore', '2 holes, to Z -0.25', false, [1, 2]],
    ['Position', 'G0', true, [3]], ['Position', 'Z1', true, [4]], ['Contour', '2 moves', false, [5, 6]]]);
});

test('where zero is on the stock, and times, in words', () => {
  const show = (v) => `${+v.toFixed(2)} in`;
  assert.equal(zeroWords({ min: [0, 0, -0.5], max: [4, 3, 0] }, show), 'the left front corner, on top of the stock');
  // sawn out of a plate: its block says only what can be left on it, so the finished part is meant
  assert.deepEqual(zeroParts({ min: [-0.75, -0.75, -1], max: [4.75, 3.75, 0] }, show, { min: [0, 0, -0.75], max: [4, 3, 0] }), ['the left front corner of the finished part', '0.75 in above what the part lies on']);
  assert.equal(zeroWords({ min: [-2, -1.5, -0.5], max: [2, 1.5, 0] }, show), 'the middle, on top of the stock');
  assert.equal(zeroWords({ min: [0, -1.5, 0], max: [4, 1.5, 0.5] }, show), 'the middle of the left side, at the bottom of the stock');
  assert.equal(zeroWords({ min: [-0.6, -0.5, -0.7], max: [5, 4, 0.1] }, show), '0.6 in inside the left edge and 0.5 in inside the front edge, 0.1 in below the top of the stock');
  assert.equal(longTime(0.5), '30 seconds');
  assert.equal(longTime(1.1), '1 minute');
  assert.equal(longTime(95), '1 h 35 min');
});

test('where a tool can be touched off: the raw top beside the cuts, or the faced one', () => {
  const seg = (line, y, z, tool = 1) => ({ type: 'feed', line, tool, start: [-1, y, z], end: [5, y, z] });
  const face = [0, 0.4, 0.8, 1.2, 1.6, 2].map((y, i) => seg(10 + i, y, -0.05));
  const program = (segments) => ({ workpiece: { min: [0, 0, -1], max: [4, 2, 0] }, tool_table: { 1: 0.5, 2: 0.25 }, result: { segments } });
  assert.deepEqual(surfaceLeft(program(face), 0), { z: 0, raw: true });
  assert.deepEqual(surfaceLeft(program(face.slice(0, 3)), 99), { z: 0, raw: true });
  assert.deepEqual(surfaceLeft(program(face), 99), { z: -0.05, raw: false });
  assert.deepEqual(surfaceLeft(program([...face, seg(30, 1, -0.4, 2)]), 99), { z: -0.05, raw: false });
  assert.deepEqual(surfaceLeft(program(face.map((s) => ({ ...s, type: 'rapid' }))), 99), { z: 0, raw: true });
});

test('a typed height', () => {
  for (const [t, v] of [['0.25', 0.25], ['-.05', -0.05], ['1/4', 0.25], ['1 1/4', 1.25], ['-1/8', -0.125], ['3,5', 3.5], [' 2 ', 2]]) assert.equal(typedLength(t), v, t);
  for (const t of ['', 'x', '1/0', '1 2', '0.1.2', '1/']) assert.equal(typedLength(t), null, t);
});

test('the zero of a finished piece is asked for again with the next block', () => {
  const ready = { zero: true, zeroed: 'XYZ', vises: { 2: 'XYZ' }, another: null };
  newBlock(ready);
  assert.deepEqual([ready.zero, ready.zeroed, ready.vises], [false, '', {}]);
  sameBlock(ready);
  assert.deepEqual([ready.zero, ready.vises, ready.another], [true, { 2: 'XYZ' }, null]);
  // where no zero was confirmed there is none to go back to
  const none = { zero: false, zeroed: 'XY', vises: {}, another: null };
  newBlock(none);
  sameBlock(none);
  assert.deepEqual(none, { zero: false, zeroed: 'XY', vises: {}, another: null });
});
