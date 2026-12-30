// The 3D view of a program for a whole part (simulator/next_stage.js), with a recorder in the place of what draws: which holding is in the view at which place of the
// time line, what is drawn as cut, where the vise stands, and the turn between two of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { parseToolCommentProfile } from '../../page/tools/tools.js';
import { makeWhole } from '../../planner/sides/part_whole.js';
import { keptWhole } from '../../planner/sides/part_whole_text.js';
import { placePart } from '../../planner/part_geom.js';
import { movesOf } from '../helpers/moves_of.mjs';
import { endedIn, at as turned } from '../../planner/read-program/whole_view.js';

const S = new URL('../../', import.meta.url).href, stub = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
const log = globalThis.stageLog = { carried: [0, 0, 0], results: [], boxes: [], painter: null, hd: null, part: null, tool: undefined, highlighted: null, options: {}, drawn: null };
const STUBS = {
  'viewer.js': `export const PALETTE = ['#fff']; export function createViewer() { const L = globalThis.stageLog, no = () => {}; return { gl: {}, canvas: {}, setView: no, fit: no, redraw: no, requestRedraw: no, setAlso: no, lookAt: (p, o) => { L.look = p; }, rayAt: no, setTool: (t) => { L.tool = t; },
    setResult: (r, o) => { L.results.push([r, o]); }, setWorkpiece: (w) => { L.block = w; }, highlightSegments: (q) => { L.highlighted = q; }, setSolidPainter: (p) => { L.painter = p; }, setSolidOptions: (o) => { L.options = { ...L.options, ...o }; }, setToolPosition: (p) => { L.pos = p; }, carry: (v) => { L.carried = L.carried.map((q, i) => q + v[i]); } }; }`,
  'stock_hd.js': `export function createStockHd() { const L = globalThis.stageLog; if (L.flat) return null; return (L.hd = { key: '', active: true, setActive() {}, clear() { this.key = ''; }, set(s) { this.src = s; this.key = s.key; }, target(i, f) { this.at = [i, f]; }, setCompare(c) { this.against = c; }, wholeReady: true, others: '', colours: '', othersReady: true, async prepareOthers() {}, get frame() { return { lo: [0, 0, 0], span: [1, 1, 1] }; }, bounds: null, version: 1, heightField: () => ({}), heightFieldSoon: async () => ({}), piece: null, rest() {}, draw(f) { L.drawn = f; } }); }`,
  'part_view.js': `export function createPartView() { return (globalThis.stageLog.part = { active: true, set(p) { this.placed = p; }, maps: () => ({}), field: (lo, span) => ({ lo, span }), compare: () => ({ gouge: 0, left: 0, at: globalThis.stageLog.hd.key }), draw() {} }); }`,
  'whole_compare.js': `export const SIDES_MOST = 6; export function createWholeMaps() { return { make: (key, layers) => ({ sides: layers() }) }; }`,
  'clamp_view.js': `export function createClampView() { return { set(b) { globalThis.stageLog.boxes = b; }, draw() {} }; } export function dragBoxes() {}`,
  'holder_view.js': `export function createHolderView() { const L = globalThis.stageLog; return (L.holder = { set(rows, up) { this.rows = rows; this.up = up; }, at(p) { this.tip = p; }, bad(on) { this.red = on; }, draw() {} }); }`,
};
module.registerHooks({ resolve: (s, c, next) => (STUBS[s.split('/').pop()] && /(next_stage|view_start)\.js$/.test(c.parentURL) ? { url: stub(STUBS[s.split('/').pop()]), shortCircuit: true } : next(s, c)) });
let frames = [], now = 0;
globalThis.requestAnimationFrame = (f) => { frames.push(f); return frames.length; };
const tick = (ms = 16) => { now += ms; const all = frames; frames = []; for (const f of all) f(now); };
const { createStage } = await import('../../simulator/next_stage.js'), { signOf } = await import('../../simulator/view_start.js'), { holdingHud } = await import('../../page/part/next_whole_hud.js');

const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'], [28, 0.25, '[DRILL 118] 1/4'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const { part, options } = JSON.parse(fs.readFileSync(new URL('../test-data/parts/part_sides.json', import.meta.url), 'utf8')).under_and_front;
const w = makeWhole(part, { ...options, tools: TOOLS, partial: true }), whole = JSON.parse(JSON.stringify(keptWhole(w).whole)), segments = movesOf(w.program);
const program = { title: 'A', gcode: w.program, workpiece: { min: w.block.min, max: w.block.max, edges: [[0, 0, 0, 1, 1, 1]] }, result: { segments, bounds: w.block }, tool_table: {}, whole };
const shares = [], compared = [], stage = createStage({}, { onShare: (d, line, share) => shares.push([d, share]), onCompare: (r) => { if (r) compared.push(r); } });

test('done: the last holding is in the view with all of it cut, and what the others cut is off', () => {
  stage.setPart(placePart(part, part.setups[0], 'inch'), (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch'));
  stage.setSource(program);
  tick();
  assert.deepEqual([stage.stations.length, stage.at], [3, 2]);
  const { src, at } = log.hd;
  assert.deepEqual([src.before.length, src.segments.length, at], [2, segments.length - stage.stations[2].from, [src.segments.length, 0]]);
  assert.equal(src.before.reduce((n, b) => n + b.segments.length, 0) + src.segments.length, segments.length);
  assert.deepEqual(log.results.at(-1)[1], { fit: true });
  assert.ok(log.boxes.some((b) => b.tone === 'jaw') && log.boxes.some((b) => b.tone === 'stop'));
  // the part as this holding has it
  assert.deepEqual(log.part.placed.bounds, placePart(part, { name: 'x', face: whole.holdings[2].face, origin: whole.holdings[2].origin }, 'inch').bounds);
});
test('the time line: the raw block in the vise, the first holding, the turn, the second; the camera goes along with the zero', () => {
  const marks = stage.shown.marks;
  log.carried = [0, 0, 0];
  stage.scrubTo(0);
  tick();
  assert.deepEqual([stage.at, log.hd.at, log.hd.src.before.length], [0, [0, 0], 0]);
  const zero = stage.stations.reduce((n, s) => n.map((v, i) => v + s.off[i]), [0, 0, 0]);
  assert.ok(log.carried.every((v, i) => Math.abs(v - zero[i]) < 1e-9), `${log.carried} is not ${zero}`);
  stage.scrubTo((marks[0].at + marks[0].to) / 2);
  tick();
  // on its way: the first holding's cut piece, drawn elsewhere, without tool, path or block
  assert.deepEqual([stage.at, log.hd.at[0], log.tool, log.block, log.options.showPath, log.options.showTool, stage.turning], [1, stage.stations[0].to, null, null, false, false, true]);
  assert.equal(holdingHud({ stage }), 'Turn the part over front to back, so that its left side stays on the left. Push it against the stop, down on the parallels, and clamp it.');
  const f = { M: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), origin: [0, 0, 0], keyDir: [0, 0, 1], fillDir: [0, 0, 1], viewDir: [0, 0, 1] };
  log.painter.draw(f);
  assert.notDeepEqual([...log.drawn.M], [...f.M]);
  assert.match(String(log.painter.version), /^1\//);
  stage.scrubTo(stage.startOf(1));
  tick();
  assert.deepEqual([stage.at, log.hd.at[0], log.hd.src.before.length, log.options.showPath, log.options.showTool, stage.turning], [1, 0, 1, true, true, false]);
  assert.equal(holdingHud({ stage }), '2. In the vise, bottom up');
  log.painter.draw(f);
  assert.deepEqual([...log.drawn.M], [...f.M]);
  assert.equal(log.painter.version, 1);
  // and back over it
  stage.scrubTo(marks[0].at - 0.001);
  tick();
  assert.equal(stage.at, 0);
  assert.ok(Math.abs(shares.at(-1)[0] - marks[0].at + 0.001) < 1e-9);
});
test('a cut that is marked is marked where it is, and the place where it is done is in its holding', () => {
  const s = stage.stations[1], line = segments[s.to - 3].line;
  stage.mark([line]);
  stage.scrubTo(stage.endOf([line]));
  tick();
  assert.equal(stage.at, 1);
  assert.ok(log.highlighted.length && log.highlighted.every((i) => segments[s.from + i].line === line));
});
test('a run: the view follows it into the next holding; at the turn it shows what to do again and again', () => {
  const base = { sim: { on: false, active: false }, interp: 'READING', paused: false, pos_work: [0, 0, 1], tool: 1, turns: null };
  const s = stage.stations;
  let t = 0;
  const live = (idx, more = {}) => { for (let i = 0; i < 8; i++) { t += 0.04; now = t * 1000; stage.onState({ ...base, t, live_seg: { idx, t: 0 }, ...more }); tick(0); } };
  globalThis.performance.now = () => now;
  live(s[0].to - 1);
  assert.equal(stage.at, 0);
  live(s[0].to - 1, { paused: true, turns: { waiting: 1 } });
  assert.equal(stage.at, 1);
  now = 4500 * 40 + 1800; tick(0);
  assert.equal(log.options.showPath, false);
  live(s[1].from + 2);
  assert.deepEqual([stage.at, log.options.showPath, log.hd.at[0]], [1, true, 2]);
});
test('fitted, the view has every piece in it; fitted to all, every vise and the piece on its way over too', () => {
  const [{ fit, all }] = log.results.at(-1), s = stage.stations[stage.at], low = Math.min(...all.map((b) => b.min[2])), high = Math.max(...all.map((b) => b.max[2])), vise = log.boxes.filter((b) => b.tone);
  const inside = (b, list) => list.some((q) => q.min.every((v, a) => v <= b.lo[a] + 1e-9) && q.max.every((v, a) => v >= b.hi[a] - 1e-9));
  for (const b of vise) assert.ok(inside(b, all), JSON.stringify(b));
  assert.equal(fit.length, stage.stations.length);
  assert.ok(fit.some((q) => q.min.join() === s.box.min.join()) && low < s.box.min[2] - 1 && high > s.box.max[2] + 1);
});
test('COMPARE: what a later holding cuts underneath is said and not striped; at the end it is about the whole piece, from every side', async () => {
  stage.onState({ sim: { on: false, active: false }, interp: 'IDLE', paused: false, pos_work: [0, 0, 1], tool: 1, t: 1e4 });
  stage.show('compare');
  stage.scrubTo(stage.shown.marks[0].at - 0.001);
  tick();
  assert.deepEqual([stage.at, log.hd.against.later, log.hd.against.whole], [0, true, null]);
  await new Promise((r) => { setTimeout(r, 300); });
  const len = (v) => `${v.toFixed(3)} in`, check = { done: true, words: 'All of it is made' };
  assert.equal(holdingHud({ stage, compared: compared.at(-1), check, len }), '1. In the vise, top up: matches the part from this side. 0.100 in underneath is cut in holding 2');
  stage.scrubTo(null);
  tick();
  assert.deepEqual([stage.at, log.hd.against.later, log.hd.against.whole.sides.length], [2, false, 3]);
  await new Promise((r) => { setTimeout(r, 300); });
  assert.equal(compared.at(-1).whole.length, 3);
  assert.equal(holdingHud({ stage, compared: compared.at(-1), check, len }), 'The whole piece, after all 3 holdings: all of it is made, nothing is too deep');
  assert.match(holdingHud({ stage, compared: { ...compared.at(-1), whole: [{ gouge: 0.02, h: { side: 'Bottom' } }] }, check, len }), /0\.020 in too deep with its bottom up \(red\)/);
  // what one side leaves for another is no fault: neither there nor at the end
  const spot = { left: 0.02, spots: [{ w: 0.5, h: 0.5, area: 0.25 }], cell: 0.005, leftVolume: 0.005 }, row = (more) => ({ gouge: 0, left: 0.3, now: 0.3, stays: { left: 0, spots: [] }, then: 3, h: { side: 'Top' }, ...more });
  const end = (rows) => holdingHud({ stage, compared: { ...compared.at(-1), whole: rows }, check, len });
  assert.equal(end([row(), row()]), 'The whole piece, after all 2 holdings: all of it is made, nothing is too deep');
  assert.equal(end([row({ stays: spot }), row()]), 'The whole piece, after all 2 holdings: 0.020 in left on (blue), seen with its top up');
  assert.match(holdingHud({ stage, compared: { ...compared.at(-1), whole: null, left: 0.3, mine: row() }, check, len }), /: 0\.300 in left for holding 3 \(blue\)/);
  assert.match(holdingHud({ stage, compared: { ...compared.at(-1), whole: null, left: 0.3, mine: row({ now: 0, then: 0 }) }, check, len }), /: matches the part from this side/);
  const speck = { left: 0.02, spots: [{ w: 0.005, h: 0.005, area: 0.00002 }], cell: 0.005, leftVolume: 1e-6 };
  assert.match(holdingHud({ stage, compared: { ...compared.at(-1), whole: null, left: 0.02, mine: row({ now: 0.02, stays: speck, then: 0 }) }, check, len }), /: 0\.020 in left on \(blue\), only specks/);
  assert.equal(end([row({ stays: speck }), row()]), 'The whole piece, after all 2 holdings: all of it is made, but for specks of up to 0.020 in');
  stage.show('stock');
  tick();
  assert.equal(log.hd.against, null);
});
test('the check looks at every holding from its own side', () => {
  stage.onState({ sim: { on: false, active: false }, interp: 'IDLE', paused: false, pos_work: [0, 0, 1], tool: 1, t: 1e4 });
  const all = stage.checkAll();
  assert.deepEqual(all.map((q) => [q.h.side, q.at.split(':').at(-1)]), [['Top', '0'], ['Bottom', '1'], ['Front', '2']]);
  // any other program is drawn as ever
  stage.setSource({ ...program, whole: null, before: { ...program, rows: [], shift: [] } });
  tick();
  assert.deepEqual([stage.stations, stage.at, log.hd.src.segments.length, stage.shown.to(0.3), log.boxes], [[], -1, segments.length, 0.3, []]);
});

test('a holding that could not be looked at is counted: nobody says then that all of it is made', () => {
  const was = log.part.compare;
  let n = 0;
  log.part.compare = (...a) => ((n += 1) === 2 ? null : was(...a));
  stage.setPart(placePart(part, part.setups[0], 'inch'), (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch'));
  stage.setSource(program);
  tick();
  n = 0;
  const some = stage.checkAll();
  log.part.compare = was;
  assert.deepEqual([some.length, some.missed], [2, 1]);
  stage.setPart(placePart(part, part.setups[0], 'inch'), (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch'));
  stage.setSource({ ...program });
  tick();
  assert.deepEqual([stage.checkAll().length, stage.checkAll().missed], [3, 0]);
});
test('at rest a program that was just loaded shows its first holding, all of it cut, the top up', () => {
  stage.setSource(program);
  stage.scrubTo(stage.rest(0));
  tick();
  const { to } = stage.stations[0], [seg, t] = log.hd.at;
  assert.deepEqual([stage.at, stage.rest(2)], [0, null]);
  assert.ok(seg + t > to - 0.01 && seg <= to, `${seg} and ${t} of ${to}`);
  assert.equal(stage.rest(), stage.rest(0));
  stage.scrubTo(null);
  tick();
  assert.deepEqual([stage.at, stage.rest()], [2, null]);
});

test('soft jaws: the piece goes out and the bars come in, they are cut, stay, and the piece comes down into them', () => {
  const five = JSON.parse(fs.readFileSync(new URL('../test-data/parts/part_five.json', import.meta.url), 'utf8')), v = makeWhole(five, { tools: TOOLS, material: 'aluminum', few: false, partial: true, block: { min: [-1.3, -1.35, -0.9], max: [1.3, 1.35, 0.05] } }), kept = JSON.parse(JSON.stringify(keptWhole(v).whole)), own = movesOf(v.program);
  assert.deepEqual([v.ok, v.holdings.map((h) => !!h.fixture)], [true, [false, true, false]]);
  stage.show('stock');
  stage.setPart(null, null);
  stage.setSource({ title: 'B', gcode: v.program, workpiece: { min: v.block.min, max: v.block.max, edges: [] }, result: { segments: own, bounds: v.block }, tool_table: { 9999: 5 }, whole: kept });
  tick();
  const { marks } = stage.shown, s = stage.stations, tones = () => log.boxes.map((b) => b.tone), to = (k, share) => { stage.scrubTo(marks[k - 1].at + (marks[k - 1].to - marks[k - 1].at) * share); tick(); };
  assert.deepEqual([stage.at, log.hd.src.before.length, tones().includes('bars')], [2, 1, true]);
  // the bars go in: at first the piece is still there, then they are
  to(1, 0.3);
  assert.deepEqual([stage.at, stage.turning, log.hd.src.segments.length, log.hd.at[0]], [1, true, s[0].to, s[0].to]);
  to(1, 0.7);
  assert.deepEqual([stage.at, stage.turning, log.hd.src.segments.length, log.hd.at[0], tones().includes('bars')], [1, true, s[1].to - s[1].from, 0, false]);
  // the way between them is cut out of their block, with a cutter that no program has
  assert.deepEqual([log.hd.src.before.length, log.hd.src.before[0].segments.length, log.hd.src.before[0].toolTable[9999]], [1, 1, kept.holdings[1].shape.gap]);
  stage.scrubTo(stage.startOf(1));
  tick();
  assert.deepEqual([stage.at, stage.turning, tones().includes('stop')], [1, false, true]);
  assert.equal(holdingHud({ stage }), '2. Soft jaws for bottom up');
  // the piece goes in: the bars stay where they were cut, then it comes from above
  to(2, 0.3);
  assert.deepEqual([stage.at, log.hd.at[0], log.painter.version.split('/')[1]], [2, s[1].to - s[1].from, '0,0,0']);
  assert.match(holdingHud({ stage }), /^Open the vise only a little, take the spacer out/);
  to(2, 0.6);
  assert.ok(Number(log.painter.version.split('/')[1].split(',')[2]) > 0.3 && tones().includes('bars'));
  stage.scrubTo(stage.startOf(2));
  tick();
  assert.deepEqual([stage.at, stage.turning, log.hd.at[0], log.hd.src.before.length], [2, false, 0, 1]);
  // the look at all of the cut has the part's holdings only
  stage.scrubTo(null);
  tick();
  stage.setPart(placePart(five, five.setups[0], 'inch'), (h) => (h.fixture ? null : placePart(five, { name: h.setup, face: h.face, origin: h.origin }, 'inch')));
  const all = stage.checkAll();
  assert.deepEqual(all && all.map((q) => q.h.n), [1, 3]);
});

test('the holder over the cutter: while the program is played, red at the moves where it hits, and not over the finished cut', () => {
  const first = segments.findIndex((s) => s.type === 'feed' && s.tool), n = segments[first].tool, H = log.holder;
  stage.setSource({ ...program, tool_table: { [n]: 0.25 } });
  stage.setHolders((t) => (t === n ? { rows: [[1, 1, 2]], up: 1.1 } : null), new Set([first, first + 1]));
  tick();
  assert.equal(H.tip, null);
  stage.lookAt(segments[first].end, { seg: first });
  tick();
  assert.deepEqual([H.rows, H.up, H.red, !!H.tip, log.tool.length], [[[1, 1, 2]], 1.1, true, true, 1.1]);
  // its holdings, each with what stands there
  const holds = stage.holds();
  assert.deepEqual([holds.length, holds[0].from, holds.at(-1).to], [stage.stations.length, 0, segments.length]);
  assert.ok(holds.every((h) => h.block && h.boxes.some((b) => b.tone === 'jaw')));
  stage.showHolders(false);
  tick();
  assert.deepEqual([H.rows, log.tool.length], [null, 0.75]);
  stage.showHolders(true);
  stage.scrubTo((stage.shown.marks[0].at + stage.shown.marks[0].to) / 2);
  tick();
  assert.equal(H.tip, null);
  stage.scrubTo(null);
  tick();
  assert.deepEqual([H.tip, H.red], [null, false]);
});
test('home: the finished part, the top up, with what every holding cuts off it, and no vise or path; the end of the program is another place', () => {
  stage.show('stock');
  stage.goHome(); tick();
  assert.deepEqual([stage.home, stage.homeDone, stage.ended, stage.at], [true, true, false, 0]);
  // (the picture that said finished showed only what the first holding cuts: the holes in the front were not there)
  const { src } = log.hd, [, ...later] = stage.stations;
  assert.equal(src.segments.length + src.before.reduce((n, b) => n + b.segments.length, 0), segments.length);
  // each one turned as its own program has the piece: a corner of the block comes back to where the first one has it
  for (const [i, s] of later.entries()) { const b = s.before.find((q) => q.h === stage.stations[0].h), p = [0.3, -0.2, 0.1], q = turned(b, p); assert.ok(turned(src.before[i], q).every((v, a) => Math.abs(v - p[a]) < 1e-9)); }
  assert.deepEqual([log.boxes, log.options.showPath], [[], false]);
  stage.scrubTo(0); tick();
  assert.deepEqual([stage.home, log.hd.src.before.length, log.boxes.some((b) => b.tone === 'jaw'), log.options.showPath], [false, 0, true, true]);
  stage.scrubTo(null); tick();
  assert.deepEqual([stage.home, stage.ended, stage.at], [false, true, stage.stations.length - 1]);
  stage.goHome(); tick();
  assert.equal(stage.home, true);
  // from there straight into a turn: what the first holding leaves, in its vise. (It was the finished part, without a vise)
  const m = stage.shown.marks[0];
  stage.scrubTo(m.at + 0.05 * (m.to - m.at)); tick();
  assert.deepEqual([stage.turning, log.hd.src.before.length, log.boxes.some((b) => b.tone === 'jaw'), log.hd.at[0]], [true, 0, true, stage.stations[0].to]);
  stage.goHome(); tick();
  assert.deepEqual([stage.home, log.hd.src.before.length > 0, log.boxes], [true, true, []]);
});
test('a plate with several parts: its later holdings each cut one of them, so they are not drawn on the plate, and nothing says finished', () => {
  const s = (n, more = {}) => ({ h: { n, ...(more.h || {}) }, k: n - 1, part: 0, from: n, to: n + 1, box: { min: [0, 0, 0], max: [1, 1, 1] }, before: [], ...more, }), one = s(1), two = (first) => ({ ...s(2), before: [{ h: first.h, from: first.from, rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 0, 1] }] });
  assert.equal(endedIn([one, two(one)]).length, 1);
  const plate = s(1, { h: { n: 1, copies: {} } });
  assert.deepEqual([endedIn([]), endedIn([one]), endedIn([plate, two(plate)])], [null, null, null]);
});

test('a program with one holding rests like one with several: the finished part, without the ways of the cutter, its vise and the tool', () => {
  const one = { title: 'ONE', workpiece: { min: [0, 0, -1], max: [3, 2, 0] }, result: { segments: [{ type: 'feed', tool: 3, start: [0.5, 1, -0.1], end: [2.5, 1, -0.1], index: 0, line: 1 }, { type: 'rapid', tool: 3, start: [2.5, 1, -0.1], end: [2.5, 1, 1], index: 1, line: 2 }], bounds: { min: [0, 0, -1], max: [3, 2, 0] } }, tool_table: { 3: 0.25 }, tool_changes: [[1, 3]] };
  stage.setSource(one);
  stage.setPart(placePart(part, part.setups[0], 'inch'));
  tick();
  assert.deepEqual([stage.home, log.options.showPath, log.options.showTool, log.boxes], [true, false, false, []]);
  // on its way, and with a cut picked, all of it is there
  stage.scrubTo(0.5);
  tick();
  assert.deepEqual([stage.home, log.options.showPath, log.options.showTool, log.boxes.length > 0], [false, true, true, true]);
  stage.goHome();
  stage.mark([1]);
  tick();
  assert.equal(log.options.showPath, true);
  stage.mark(null);
  tick();
  assert.equal(log.options.showPath, false);
  // somebody sets it up: the tool where the machine has it, in the vise
  stage.atMachine = true;
  tick();
  assert.deepEqual([log.options.showPath, log.options.showTool, log.boxes.length > 0], [true, true, true]);
  // from there to a new part, nothing of which is known yet: the tool is not left hanging in the empty view
  stage.setSource(null);
  tick();
  stage.atMachine = false;
  tick();
  assert.equal(log.options.showTool, false);
});

test('a program of the list that is only looked at rests as one that was opened: the finished part top up, not its last holding in the vise', () => {
  stage.setSource({ ...program, preview: true });
  tick();
  assert.deepEqual([stage.previewing, stage.home, stage.at, log.options.showPath, log.options.showTool, log.boxes.filter((b) => b.tone === 'jaw')], [true, true, 0, false, false, []]);
  // and opened, without going there, it is at its end as before
  stage.setSource(program);
  tick();
  assert.equal(stage.at, 2);
});

test('a display that can\'t draw what is cut does not call the ways of the cutter the finished part', () => {
  assert.equal(stage.homeDone, true);
  log.flat = true;
  const flat = createStage({}, {});
  log.flat = false;
  flat.setSource(program);
  flat.goHome();
  tick();
  assert.deepEqual([flat.home, flat.homeDone, holdingHud({ stage: flat })], [true, false, '1. In the vise, top up']);
});
test('a program that is opened finished is drawn once, all of its cuts at once', () => {
  const own = createStage({}), sets = [], set = log.hd.set;
  log.hd.set = function (s) { sets.push(s); set.call(this, s); };
  own.setPart(placePart(part, part.setups[0], 'inch'), (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch'));
  own.setSource(program, { home: true });
  own.goHome();
  tick(); tick();
  assert.deepEqual([own.at, own.home, sets.length], [0, true, 1]);
  assert.match(sets[0].key, /:0:whole$/);
  assert.equal(sets[0].before.length, 2);
  // and as when it goes there from its last holding
  const other = createStage({}), last = []; log.hd.set = function (s) { last.push(s); this.src = s; this.key = s.key; };
  other.setPart(placePart(part, part.setups[0], 'inch'), (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch'));
  other.setSource(program); other.goHome(); tick(); tick();
  const plain = (s) => JSON.stringify(s).replaceAll(/next:\d+/g, 'next');
  assert.equal(plain(last.at(-1)), plain(sets[0]));
});
test('what the first look has in the view already is taken as it is, and only when it is this very program', async () => {
  for (const [version, times] of [[1, 0], [2, 1]]) {
    const p = { ...program, version }, own = createStage({}), hd = log.hd, viewer = own.viewer, sets = [];
    let went = 0; hd.go = () => { went += 1; };
    hd.key = 'first:0:whole';
    hd.set = function (s) { sets.push(s.key); this.key = s.key; };
    const taken = createStage({}, { early: { viewer, hd, sign: signOf({ ...program, version: 1 }, whole), pressed: () => version === 1 } });
    assert.equal(taken.viewer, viewer);
    taken.setSource(p, { home: true }); taken.goHome();
    tick(); tick();
    assert.deepEqual([sets.length, went], [times, 0], `version ${version}`);
    await new Promise((r) => { setTimeout(r, 100); });
    assert.equal(went, version === 1 ? 0 : 1, 'somebody pressed a button: that comes first');
    await new Promise((r) => { setTimeout(r, 600); });
    assert.equal(went, 1, 'the long shader is begun behind it, once');
    // from there on as ever
    taken.scrubTo(null); tick();
    assert.equal(sets.length, times + 1);
  }
});
test('the check of all holdings in steps finds what the one at once finds, and leaves the picture alone', async () => {
  const own = createStage({}), hd = log.hd, places = (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch');
  own.setPart(placePart(part, part.setups[0], 'inch'), places);
  own.setSource(program, { home: true }); own.goHome(); tick();
  const key = hd.key; let breaths = 0;
  log.steps = [];
  await own.checkSoon(async () => { breaths += 1; tick(); assert.equal(hd.key, key); });
  assert.ok(breaths > 9, `${breaths}`);
  assert.equal(hd.key, key);
  const rows = own.checkAll();
  assert.equal(hd.key, key, 'the answer was there: nothing was drawn for it');
  assert.deepEqual(rows.map((r) => r.k), [0, 1, 2]);
  // changed meanwhile: no answer is kept, and the next question is about the new one
  own.setSource({ ...program }, { home: true }); own.goHome(); tick();
  await own.checkSoon(async () => { own.setSource({ ...program }, { home: true }); own.goHome(); });
  const now = hd.key; assert.equal(own.checkAll().length, 3); assert.notEqual(hd.key, now);
});
