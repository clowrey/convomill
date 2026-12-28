// the list of a program's cuts (planner/read-program/part_cuts.js): node --test test_part_cuts.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileNamed, programs } from '../../helpers/where.mjs';
import { sharpKept } from '../../../planner/sides/part_left.js';
import { widthsOf } from '../../../planner/part_cam.js';
import { linesOfCuts, minutesOf, threadsFor, holesSaid, sayHoles, holeSizes, edgesSaid, sayEdges, textSaid, sayText, faceUp, sizesToCheck, carryOver, forMaterial, measurable, trueSize, toolsOf, otherTools } from '../../../planner/read-program/part_cuts.js';
import { withJaws } from '../../../page/part/part_sizes.js';
import { stepScript } from '../../../planner/read-files/step_design.js';
import { programSteps, timeline } from '../../../planner/read-program/next_steps.js';

test('threads that a hole is the size for', () => {
  assert.equal(threadsFor(0.201)[0], '1/4-20');
  assert.equal(threadsFor(0.1959)[0], '1/4-20');            // drawn at the thread's core
  assert.equal(threadsFor(5 / 25.4, true)[0], 'M6x1');
  assert.equal(threadsFor(8.5 / 25.4, true)[0], 'M10x1.5');
  assert.equal(threadsFor(0.339).includes('1/8-27 NPT'), true);
  assert.deepEqual(threadsFor(0.25), []);
  assert.deepEqual(threadsFor(1.7), []);
});

test('what a script says of its holes, read and written', () => {
  const s = stepScript({ name: 'a.step', units: 'inch' });
  const one = sayHoles(s, '0.201', '1/4-20|machine_tap');
  assert.match(one, /# a\.step\nthread_holes\("1\/4-20", 0\.201, method="machine_tap"\)\n\nsetup\(/);
  const two = sayHoles(one, '0.25', 'ream');
  assert.deepEqual([...holesSaid(two)], [['0.201', '1/4-20|machine_tap'], ['0.25', 'ream']]);
  assert.deepEqual([...holesSaid(sayHoles(two, '0.2010', '1/4-20'))], [['0.25', 'ream'], ['0.2010', '1/4-20']]);
  assert.equal(sayHoles(sayHoles(two, '0.25', ''), '0.201', ''), s);
  assert.equal(stepScript({ name: 'a.step', units: 'inch', holes: [...holesSaid(two)] }), two);
  // nothing gets out of the quotes
  assert.ok(!sayHoles(s, '0.2', 'x")\nimport os').includes('\nimport os'));
  assert.ok(sayHoles('part = Box(1, 1, 1)\n', '0.2', 'ream').startsWith('part = Box(1, 1, 1)\nream_holes(0.2)'));
});

test('a cut knows its lines and its time', () => {
  const step = (title, ngc) => ({ title, ngc });
  const sections = [{ title: 'T7 0.5 1/2 END MILL', steps: [step('Tool change', [1, 2])] }, { title: 'POCKET 2.000 X 1.000 - 1', steps: [step('', [3, 4])] },
    { title: 'POCKET 2.000 X 1.000 - 1', steps: [step('', [5])] }, { title: 'T3', steps: [step('WALLS OF POCKET 2.000 × 1.000: 1', [6])] }];
  const cuts = [{ title: 'POCKET 2.000 × 1.000' }, { title: 'POCKET 2.000 × 1.000' }, { title: 'DRILL 0.201', skip: true }, { title: 'WALLS OF POCKET 2.000 × 1.000' }, { title: 'TAP 1/4-20' }];
  const lines = linesOfCuts(cuts, sections);
  assert.deepEqual(lines, [[3, 4], [5], [], [6], []]);
  assert.deepEqual(linesOfCuts([{ title: 'THREAD MILL #10-32' }, { title: 'DRILL 0.201' }], [{ title: 'THREAD MILL', steps: [step('', [7])] }, { title: '4 × Drill 0.201', steps: [step('', [8])] }]), [[7], [8]]);
  const segments = [3, 4, 5, 6].map((line, i) => ({ type: 'feed', line, start: [i, 0, 0], end: [i + 1, 0, 0], feed: 10, spindle_turns: 100, rpm: 1000 })), line = timeline(segments);
  assert.ok(Math.abs(minutesOf([3, 4], segments, line) - line.total / 2) < 1e-9);
});

test('every move of an example that cuts belongs to one of its cuts: the last layer of a ring, too, though the program says something between', () => {
  let rings = 0;
  for (const n of programs().filter((f) => f.endsWith('.ngc'))) {
    const gcode = fs.readFileSync(fileNamed(n), 'utf8'), { cuts } = JSON.parse(fs.readFileSync(fileNamed(n.replace(/ngc$/, 'cad.json')), 'utf8')).part_cuts || { cuts: [] }, lines = gcode.split('\n');
    if (!cuts.length || cuts.some((c) => c.holding > 1)) continue;
    const mine = new Set(linesOfCuts(cuts, programSteps({ gcode, tool_changes: lines.flatMap((l, i) => { const m = /^T(\d+) M6/.exec(l); return m ? [[i + 1, Number(m[1])]] : []; }) })).flat());
    const lost = lines.map((l, i) => i + 1).filter((i) => /^G[123] /.test(lines[i - 1]) && !mine.has(i));
    assert.ok(lost.length < 5, `${n}: ${lost.length} moves, from line ${lost[0]}`);
    if (/THE LAST LAYER/.test(gcode)) rings += 1;
  }
  assert.ok(rings > 2);
  // a conversational program says it in two texts
  const step = (title, ngc) => ({ title, ngc });
  assert.deepEqual(linesOfCuts([{ title: 'DRILL 0.2' }, { title: 'CUT IT FREE 3 × 3' }], [{ title: 'DRILL 0.2 - 1', steps: [step('Drill', [1])] }, { title: 'CUT IT FREE 3.0 X 3.0 - 1'.replace(/\.0/g, ''), steps: [step('Contour', [2, 3])] }, { title: 'THE LAST LAYER, AT HALF THE FEED', steps: [] }, { title: 'ONLY 7 TABS HOLD THE PART THEN', steps: [step('Contour', [4])] }]), [[1], [2, 3, 4]]);
});

test('holes by their size', () => {
  const l = (r, x = {}) => ({ type: 'cyl', r, ...x }), rows = holeSizes([{ levels: [l(0.1)] }, { levels: [l(0.10001)] }, { levels: [l(0.2), { type: 'cone', r: 0.2 }, l(0.1, { thread: { name: '1/4-20' } })] }]);
  assert.deepEqual(rows.map((q) => [q.d, q.n, q.thread]), [[0.2, 2, ''], [0.2, 1, '1/4-20'], [0.4, 1, '']]);
});

test('a counterbore is no hole of its own', () => {
  const l = (r, top, bottom, x = {}) => ({ type: 'cyl', r, top, bottom, ...x }), rows = holeSizes([{ levels: [l(0.219, 0, -0.25), l(0.133, -0.25, -1)] }, { levels: [l(0.133, 0, -1)] }, { levels: [l(0.219, 0, -0.25)] }, { levels: [l(0.25, 0, -0.5, { thread: { name: 'M14' } }), l(0.133, -0.5, -1)] }, { levels: [l(0.3, 0, -0.5)], cut: [l(0.133, -0.5, -1)] }]);
  assert.deepEqual(rows.map((q) => [q.d, q.n, q.over || 0]), [[0.266, 3, 0], [0.438, 1, 0.266], [0.438, 1, 0], [0.5, 1, 0], [0.6, 1, 0.266]]);
  assert.deepEqual(sizesToCheck({ holes: rows.slice(0, 2), cuts: [{ kind: 'pocket', title: 'ROUND POCKET 1.500', z: -0.2 }] }, { min: [0, 0, 0], max: [1, 1, 0] }, (v) => v.toFixed(3)).slice(3).map((q) => `${q.what}: ${q.size}`), ['3 holes: \u23000.266', '1 counterbore: \u23000.438', 'Round pocket: \u23001.500, 0.200 deep']);
  // (the same counterbore over holes of two sizes is one row: what is chosen for it is chosen by its size)
  assert.deepEqual(holeSizes([{ levels: [l(0.219, 0, -0.25), l(0.133, -0.25, -1)] }, { levels: [l(0.219, 0, -0.25), l(0.1, -0.25, -1)] }]).map((q) => [q.d, q.n, !!q.over]), [[0.2, 1, false], [0.266, 1, false], [0.438, 2, true]]);
});
test('how wide a pocket is, for its name: not the room behind it, but the window in it', () => {
  // 20 x 10 cells of 0.1: open from x 0.8 on; its box goes on to 0 under metal that stays, as there is a room
  const nx = 20, at = (f) => Float32Array.from({ length: 200 }, (_q, c) => f((c % nx + 0.5) / 10, (Math.floor(c / nx) + 0.5) / 10)), box = { x0: 0, x1: 1.8, y0: 0.2, y1: 0.8 }, walls = [{ x0: 0.8, y0: 0.2, x1: 0.8, y1: 0.8 }, { x0: 1.8, y0: 0.2, x1: 1.8, y1: 0.8 }];
  const inside = (x, y) => x > 0.8 && x < 1.8 && y > 0.2 && y < 0.8, p = (window) => { const height = at((x, y) => (!inside(x, y) ? 0 : window && x > 1.3 ? -Infinity : -0.5)), cells = Uint8Array.from(height, (h) => (h === -0.5 ? 1 : 0)); return { z: -0.5, box, walls, height, cells, count: cells.reduce((a, b) => a + b, 0), grid: { nx, ny: 10, cx: 0.1, cy: 0.1, X0: 0, Y0: 0 } }; };
  for (const window of [false, true]) assert.deepEqual(widthsOf(p(window)).map((v) => +v.toFixed(3)), [1, 0.6]);
  // (a round end that a room behind cuts off just before its tip: the size is the drawn one, not that of the piece)
  const arc = { cx: 1.51, cy: 0.5, r: 0.3, a0: -1, a1: 1 }, q = { ...p(false), walls: [walls[0], arc, { x0: 1.78, y0: 0.39, x1: 1.795, y1: 0.45 }] };
  assert.deepEqual(widthsOf(q).map((v) => +v.toFixed(3)), [1.01, 0.6]);
});
test('a corner that is drawn sharp and keeps the radius is no plain match', () => {
  const cut = (notes, more) => ({ notes, ...more });
  assert.equal(sharpKept([cut(['light, quick cuts']), cut(["its sharp inside corners keep the cutter's radius, 0.0625"]), cut(["its sharp inside corners keep the cutter's radius, 0.125"])]), ', but for sharp inside corners: a round cutter leaves its radius there, R0.125');
  assert.equal(sharpKept([cut(["its sharp inside corners keep the cutter's radius, 0.125"], { skip: true })]), '');
  assert.equal(sharpKept(null), '');
});

test('sharp edges broken, said in the script', () => {
  const s = stepScript({ name: 'a.step', units: 'mm', holes: [['5', 'M6x1|machine_tap']], broken: '0.4' });
  assert.match(s, /machine_tap"\)\nbreak_edges\(0\.4\)\n\nsetup/);
  assert.equal(edgesSaid(s), '0.4');
  assert.equal(edgesSaid(sayEdges(s, '0.2')), '0.2');
  assert.equal(sayEdges(s, '0.2').match(/break_edges/g).length, 1);
  assert.equal(sayEdges(s, ''), stepScript({ name: 'a.step', units: 'mm', holes: [['5', 'M6x1|machine_tap']] }));
  assert.deepEqual([...holesSaid(s)], [['5', 'M6x1|machine_tap']]);
});

test('a text that finds its own place', () => {
  const s = stepScript({ name: 'a.step', units: 'mm', holes: [['5', 'M6x1']], broken: '0.4', text: 'PN 1042' });
  assert.match(s, /break_edges\(0\.4\)\nengrave\("PN 1042"\)\n\nsetup/);
  assert.equal(textSaid(s), 'PN 1042');
  assert.equal(textSaid(sayText(s, 'SN 7')), 'SN 7');
  assert.equal(sayText(s, 'SN 7').match(/engrave/g).length, 1);
  assert.ok(!/engrave/.test(sayText(s, '')));
  assert.equal(textSaid(sayText(s, 'a"); import os #')), 'a); import os #');
  // one with a place of its own is somebody's own
  assert.equal(textSaid('engrave("X", at=(1, 2))'), '');
});

test('what was chosen for the cuts goes along when the pockets are somewhere else in the program', () => {
  const row = (x, y, title = 'POCKET 1.000 × 0.500') => ({ key: `pocket ${x.toFixed(3)} ${y.toFixed(3)} 0.250`, kind: 'pocket', title }), four = [row(1, 1), row(3, 1), row(1, 2), row(3, 2)];
  const drill = { key: 'drill 0.201', kind: 'drill', title: 'DRILL 0.201' }, skip = { [four[1].key]: { skip: true }, 'drill 0.201': { rpm: 900 } };
  // the block is bigger: all of them moved by the same, and one is now where another one was
  const moved = [drill, row(5, 2.5), row(3, 2.5), row(5, 1.5), row(3, 1.5)];
  assert.deepEqual(carryOver(skip, [...four, drill], moved), { over: { [row(5, 1.5).key]: { skip: true }, 'drill 0.201': { rpm: 900 } }, lost: [] });
  assert.deepEqual(carryOver(skip, [...four, drill], [...four, drill]), { over: skip, lost: [] });
  // walls are no cut of their own while their pocket is left out
  const walls = { key: 'walls 1.000 1.000 0.250', kind: 'walls', title: 'WALLS OF POCKET 1.000 × 0.500' }, both = { [four[0].key]: { skip: true }, [walls.key]: { skip: true } };
  assert.deepEqual(carryOver(both, [four[0], walls], [row(1.5, 1.5)]), { over: { [row(1.5, 1.5).key]: { skip: true }, 'walls 1.500 1.500 0.250': { skip: true } }, lost: [] });
  // a cutter between the two goes with its pocket
  assert.deepEqual(carryOver({ [four[0].key + ' rest 1']: { tool: 3 } }, [four[0]], [row(1.5, 1.5)]), { over: { [row(1.5, 1.5).key + ' rest 1']: { tool: 3 } }, lost: [] });
  // the only one of its name moved in the part
  assert.deepEqual(carryOver({ [row(1, 1).key]: { skip: true } }, [row(1, 1)], [row(1.1, 1)]).over, { [row(1.1, 1).key]: { skip: true } });
  // which of four it is now can't be known, or it is gone: said, and nothing is left out in its place
  assert.deepEqual(carryOver({ [four[0].key]: { skip: true } }, four, [row(1.3, 1), row(3, 1.2), row(1, 2), row(3.4, 2)]), { over: {}, lost: ['POCKET 1.000 × 0.500'] });
  assert.deepEqual(carryOver({ 'drill 0.201': { skip: true } }, [drill], [{ ...drill, key: 'drill 0.250' }]).lost, ['DRILL 0.201']);
});
test('a speed is for the material it was typed for', () => {
  const over = { a: { rpm: 3700, feed: 59, by: 'T7 aluminum', tool: 7 }, b: { feed: 3 }, c: { skip: true } };
  assert.equal(forMaterial(over, 'aluminum', 'aluminum'), over);
  assert.deepEqual(forMaterial(over, 'aluminum', 'stainless'), { a: { tool: 7 }, c: { skip: true } });
});

test('what is said of a part is said of the side that is cut, and soft jaws drop what was said before them', () => {
  const s = 'units("mm")\npart = Box(1, 1, 1)\nengrave("TOP")\n\nsetup("top")\nsetup("back", "-Z", origin="corner")\n';
  assert.deepEqual([faceUp(s, 'top'), faceUp(s, 'back'), faceUp(s, 'none'), faceUp('setup("a", face="+X")', 'a')], ['+Z', '-Z', '+Z', '+X']);
  const both = sayText(s, 'BELOW', '-Z');
  assert.match(both, /\nengrave\("BELOW", face="-Z"\)\n/);
  assert.deepEqual([textSaid(both), textSaid(both, '-Z'), textSaid(sayText(both, '', '-Z')), textSaid(sayText(both, ''), '-Z')], ['TOP', 'BELOW', 'TOP', 'BELOW']);
  const jaws = withJaws(sayEdges(s, '0.4'), '-Z', 20, true);
  assert.deepEqual([edgesSaid(jaws), textSaid(jaws)], ['', '']);
  const more = sayText(sayEdges(jaws, '0.2'), 'JAW 1042'), from = more.indexOf('part = soft_jaws(');
  assert.ok(more.indexOf('break_edges(0.2)') > from && more.indexOf('engrave("JAW 1042")') > from && more.indexOf('setup("jaws"') > more.indexOf('engrave("JAW 1042")'));
  assert.deepEqual([edgesSaid(more), textSaid(more), more.includes('break_edges(0.4)'), more.includes('engrave("TOP")')], ['0.2', 'JAW 1042', true, true]);
});

test('what was measured says how big the cutter really is', () => {
  const cut = (kind, key, title, tool, size, x = {}) => ({ kind, key, title, tool, ...(size ? { size } : {}), ...x });
  const list = { cuts: [cut('pocket', 'pocket 1 1 0.25', 'POCKET 1.200 × 1.600', 12, [1.2, 1.6]), cut('walls', 'walls 1 1 0.25', 'WALLS OF POCKET 1.200 × 1.600', 3, [1.2, 1.6]), cut('walls', 'walls 3 1 0.25', 'WALLS OF POCKET 1.200 × 1.600', 3, [1.2, 1.6]),
    cut('pocket', 'pocket 5 1 0.25', 'OPEN POCKET 2.000 × 1.000', 12), cut('bore', 'bore 0.8661', 'BORE 0.866', 5, [0.8661]), cut('bore', 'bore 0.5', 'BORE 0.500', 5, [0.5], { skip: true }), cut('outline', 'outline', 'OUTLINE', 7), cut('edge', 'edge', 'FINISH THE OUTLINE', 8)] };
  const rows = measurable(list, { min: [0, 0, -1], max: [4, 3, 0] });
  assert.deepEqual(rows.map((r) => [r.what, r.want, r.tool, r.keys.length, r.outside]), [['Length, X', 4, 8, 1, true], ['Width, Y', 3, 8, 1, true], ['Pocket 1.200 × 1.600, in X', 1.2, 3, 2, false], ['Bore', 0.8661, 5, 1, false]]);
  assert.deepEqual(measurable({ cuts: list.cuts.slice(0, 2) }, { min: [0, 0, 0], max: [1, 1, 1] }).map((r) => r.tool), [3]);          // the outside is not cut
  // outside 0.003 too long and the pocket 0.003 too narrow: the cutter is that much smaller
  const r = trueSize([{ want: 4, got: 4.003, outside: true }, { want: 1.2, got: 1.197, outside: false }], 0.5);
  assert.ok(Math.abs(r.d - 0.497) < 1e-9 && Math.abs(r.by - 0.003) < 1e-9);
  assert.ok(Math.abs(trueSize([{ want: 80, got: 79.96, outside: true }], 12.7, 1 / 25.4).d - 12.74) < 1e-9);       // and bigger, in mm
  assert.match(trueSize([{ want: 4, got: 4.006, outside: true }, { want: 3, got: 2.996, outside: true }], 0.5).why, /agree/);
  assert.match(trueSize([{ want: 4, got: 4.09, outside: true }], 0.5).why, /more than a worn cutter/);
  assert.match(trueSize([{ want: 40, got: 41, outside: true }], 12, 1 / 25.4).why, /more than a worn cutter/);
});

test('a program remembers what its tools were', async () => {
  const { toolUse } = await import('../../../planner/part_cam.js'), { parseToolCommentProfile } = await import('../../../page/tools/tools.js'), kind = (t) => toolUse({ ...t, profile: parseToolCommentProfile(t.comment, t.diameter) });
  const here = [{ tool: 7, diameter: 0.5, comment: '1/2 end mill, carbide' }, { tool: 24, diameter: 0.201, comment: '[DRILL 118] #7' }, { tool: 3, diameter: 0.25, comment: '1/4 end mill' }];
  const was = toolsOf([7, 24, 7, 99], here);
  assert.deepEqual(was, { 7: [0.5, '1/2 end mill, carbide'], 24: [0.201, '[DRILL 118] #7'] });
  const now = (...t) => otherTools(was, t.map(([tool, diameter, comment]) => ({ tool, diameter, comment })), kind).map((q) => q.tool);
  assert.deepEqual(now([7, 0.497, '1/2 in end mill, reground'], [24, 0.2015, '#7 drill']), []);          // the same ones
  assert.deepEqual(now([7, 0.375, '3/8 end mill'], [24, 0.21, '[DRILL 118] #4']), [7, 24]);
  assert.deepEqual(now([7, 0.5, '[BALL] 1/2 ball end mill'], [24, 0.201, '[DRILL 118] #7']), [7]);
  assert.deepEqual(now([24, 0.201, '']), []);                    // one that nobody says anything about; T7 is not in the table: said elsewhere
  const swap = (d, old, comment, deep = 0.8) => otherTools({ 5: [d, old] }, [{ tool: 5, diameter: d, comment }], kind, { 5: deep }).length === 1;
  assert.ok(swap(0.25, '1/4-20 tap', '1/4-28 tap') && !swap(0.25, '1/4-20 tap', '1/4-20 spiral point tap, hss'));
  assert.ok(swap(0.5625, '[TSLOT H0.234 N0.25] T-slot cutter', '[TSLOT H0.36 N0.25] T-slot cutter') && swap(0.5, '1/2 90-deg chamfer mill', '1/2 60-deg chamfer mill') && swap(0.5, '[BULL R0.03] 1/2 end mill', '[BULL R0.12] 1/2 end mill'));
  assert.ok(!swap(0.5, '[CHAMFER 90] 1/2 90-deg chamfer mill', '1/2 chamfer mill') && !swap(0.201, '[DRILL 118] #7', '#7 drill, 135 deg'));
  // edges that end, or a thicker shank that begins, lower than the program goes
  assert.ok(swap(0.28125, '9/32 end mill', '9/32 end mill, 0.422 loc, 0.375 shank') && !swap(0.28125, '9/32 end mill', '9/32 end mill, 0.422 loc, 0.375 shank', 0.3) && !swap(0.5, '1/2 end mill', '1/2 end mill, 1.25 loc, 1/2 shank'));
});

test('what to measure on the finished part', () => {
  const list = { holes: [{ d: 0.201, n: 4, thread: '1/4-20' }, { d: 0.25, n: 2, ream: true }, { d: 0.5, n: 1 }], cuts: [{ kind: 'pocket', title: 'POCKET 2.000 \u00d7 1.000', z: -0.25 }, { kind: 'pocket', title: 'POCKET 2.000 \u00d7 1.000', z: -0.25 },
    { kind: 'walls', title: 'WALLS OF POCKET 2.000 \u00d7 1.000', z: -0.25 }, { kind: 'pocket', title: 'OPEN POCKET 1.000 \u00d7 0.500', z: -0.1 }, { kind: 'pocket', title: 'WINDOW 1.000 \u00d7 0.500', z: -0.52 }, { kind: 'pocket', title: 'SLOT 1.000 \u00d7 0.250', z: -0.1, skip: true }] };
  assert.deepEqual(sizesToCheck(list, { min: [0, 0, -0.5], max: [4, 3, 0] }, (v) => v.toFixed(3)).map((q) => `${q.what}: ${q.size}`), ['Length, X: 4.000', 'Width, Y: 3.000', 'Height, Z: 0.500',
    '4 holes, thread: 1/4-20', '2 holes, reamed: \u23000.250', '1 hole: \u23000.500', '2 pockets: 2.000 \u00d7 1.000, 0.250 deep', 'Step: 1.000 \u00d7 0.500, 0.100 deep', 'Window: 1.000 \u00d7 0.500']);
  assert.equal(sizesToCheck(null, { min: [0, 0, 0], max: [1, 1, 1] }, String).length, 3);
  // a side of the bar that nothing cuts says nothing of the mill, and a step all round is not as big as the whole bar
  const bar = { cuts: [{ kind: 'pocket', title: 'OPEN POCKET 3.000 \u00d7 2.000', z: -0.15 }] }, plate = { min: [0, 0, -0.48], max: [3, 2, 0] };
  assert.deepEqual(sizesToCheck(bar, plate, (v) => v.toFixed(3), { min: [0, 0, -0.48], max: [3, 2, 0.02] }).map((q) => `${q.what}: ${q.size}`), ['Height, Z: 0.480', 'Step: 0.150 deep']);
});
test('a program of the control loses no name to a #, and the page finds its cut again', async () => {
  const { wrapped, inLines } = await import('../../../planner/sides/part_whole_text.js'), { plainWords } = await import('../../../planner/read-program/next_steps.js'), { linesOfCuts: find } = await import('../../../planner/read-program/part_cuts.js');
  assert.deepEqual(wrapped('T516 0.164 #8-32 tap', 60), ['T516 0.164 NO.8-32 TAP']);
  assert.deepEqual(inLines('Tap #8-32', 60), ['TAP #8-32']);
  assert.equal(plainWords('T516 0.164 NO.8-32 TAP'), 'T516 #8-32 tap');
  assert.equal(plainWords('TAP NO.10-32: 4'), '4 × Tap #10-32');
  const sections = [{ title: 'TAP NO.8-32 - 1', steps: [{ title: 'x', ngc: [7, 8] }] }, { title: 'TAP NO.10-32 - 4', steps: [{ title: 'x', ngc: [9] }] }, { title: 'THREAD MILL', steps: [{ title: 'x', ngc: [12] }] }];
  // (the last one is of a program from before, which has nothing after the #)
  assert.deepEqual(find([{ title: 'TAP #10-32' }, { title: 'TAP #8-32' }, { title: 'THREAD MILL #6-32' }], sections), [[9], [7, 8], [12]]);
  // nothing is cut off: the rest stands in the next line
  const long = 'T9 0.750 a tool with a name that is a good deal longer than the control has room for in one line';
  assert.equal(wrapped(long, 60).join(' '), long.toUpperCase());
  assert.ok(wrapped(long, 60).every((t) => t.length <= 60));
});
test('no example goes round the walls of a step in a holding that has not cut the step: the air round a finished part is no pocket', () => {
  let seen = 0;
  for (const n of programs().filter((q) => q.endsWith('.cad.json'))) {
    const { cuts } = JSON.parse(fs.readFileSync(fileNamed(n), 'utf8')).part_cuts || { cuts: [] };
    for (const c of cuts.filter((q) => /^WALLS OF OPEN POCKET/.test(q.title))) { seen += 1; assert.ok(cuts.some((o) => o.holding === c.holding && /^OPEN POCKET/.test(o.title)), `${n}, holding ${c.holding}: ${c.title}`); }
  }
  assert.ok(seen > 20, String(seen));
});
