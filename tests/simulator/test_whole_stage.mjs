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
  'viewer.js': `export const PALETTE = ['#fff']; export function createViewer() { const L = globalThis.stageLog, no = () => {}; return { gl: { createBuffer: () => ({}), bindBuffer: no, bufferData: no, bufferSubData: no, deleteBuffer: no }, canvas: {}, setOthers: (l) => { L.others = l; }, colourOf: () => [1, 1, 1], setView: no, fit: no, redraw: no, requestRedraw: no, setAlso: no, lookAt: (p, o) => { L.look = p; }, rayAt: no, setTool: (t) => { L.tool = t; },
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
const { createStage } = await import('../../simulator/next_stage.js'), { signOf } = await import('../../simulator/view_start.js'), { holdingHud, lackWords } = await import('../../page/part/next_whole_hud.js');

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
  assert.deepEqual([stage.stations, stage.at, log.hd.src.segments.length, stage.shown.marks, log.boxes], [[], -1, segments.length, [], []]);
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
test('home: the finished part, the top up, with what every holding cuts off it, the tool path over it and no vise; the end of the program is another place', () => {
  stage.show('stock');
  stage.goHome(); tick();
  assert.deepEqual([stage.home, stage.homeDone, stage.ended, stage.at], [true, true, false, 0]);
  // (the picture that said finished showed only what the first holding cuts: the holes in the front were not there)
  const { src } = log.hd, [, ...later] = stage.stations;
  assert.equal(src.segments.length + src.before.reduce((n, b) => n + b.segments.length, 0), segments.length);
  // each one turned as its own program has the piece: a corner of the block comes back to where the first one has it
  for (const [i, s] of later.entries()) { const b = s.before.find((q) => q.h === stage.stations[0].h), p = [0.3, -0.2, 0.1], q = turned(b, p); assert.ok(turned(src.before[i], q).every((v, a) => Math.abs(v - p[a]) < 1e-9)); }
  assert.deepEqual([log.boxes, log.options.showPath], [[], true]);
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
test('what can be drawn at once: the later holdings of the first part, also out of a plate; not more than there is room for', () => {
  const s = (n, more = {}) => ({ h: { n, ...(more.h || {}) }, k: n - 1, part: 0, from: n, to: n + 1, box: { min: [0, 0, 0], max: [1, 1, 1] }, before: [], ...more, }), one = s(1), two = (first, n = 2, part = 0) => ({ ...s(n), part, before: [{ h: first.h, from: first.from, rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 0, 1] }] });
  assert.equal(endedIn([one, two(one)]).length, 1);
  assert.deepEqual([endedIn([]), endedIn([one]), endedIn([one, ...[2, 3, 4, 5, 6, 7].map((n) => two(one, n))])], [null, null, null]);
  const plate = s(1, { h: { n: 1, copies: {} } });
  assert.deepEqual(endedIn([plate, two(plate), two(plate, 3, 1), two(plate, 3, 2)]).map((q) => q.h.n), [2, 3]);
});

test('a program with one holding rests like one with several: the finished part with the tool path over it, without its vise and the tool', () => {
  const one = { title: 'ONE', workpiece: { min: [0, 0, -1], max: [3, 2, 0] }, result: { segments: [{ type: 'feed', tool: 3, start: [0.5, 1, -0.1], end: [2.5, 1, -0.1], index: 0, line: 1 }, { type: 'rapid', tool: 3, start: [2.5, 1, -0.1], end: [2.5, 1, 1], index: 1, line: 2 }], bounds: { min: [0, 0, -1], max: [3, 2, 0] } }, tool_table: { 3: 0.25 }, tool_changes: [[1, 3]] };
  stage.setSource(one);
  stage.setPart(placePart(part, part.setups[0], 'inch'));
  tick();
  assert.deepEqual([stage.home, log.options.showPath, log.options.showTool, log.boxes], [true, true, false, []]);
  // on its way all of it is there
  stage.scrubTo(0.5);
  tick();
  assert.deepEqual([stage.home, log.options.showPath, log.options.showTool, log.boxes.length > 0], [false, true, true, true]);
  stage.goHome();
  stage.mark([1]);
  tick();
  // (a cut that is marked is seen on the part as it lies: the vise does not come back for it)
  assert.deepEqual([log.options.showPath, log.boxes], [true, []]);
  stage.mark(null);
  stage.setPath(false);
  tick();
  assert.equal(log.options.showPath, false);
  stage.setPath(true);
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
  assert.deepEqual([stage.previewing, stage.home, stage.at, log.options.showPath, log.options.showTool, log.boxes.filter((b) => b.tone === 'jaw')], [true, true, 0, true, false, []]);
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

// ---------------------------------------------------------------- how a program ends (planner/read-program/ending.js)
const { END_SECONDS, OPEN_SECONDS } = await import('../../planner/read-program/ending.js'), { apartIn } = await import('../../planner/read-program/holdings.js');
const own1 = (more = {}, open = program) => {
  frames = [];
  const lines = [], said = [], own = createStage({}, { onLine: () => lines.push(1), onShare: (share) => said.push(share), ...more });
  own.setPart(placePart(part, part.setups[0], 'inch'), (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch'));
  own.setSource(open, { home: true }); own.goHome(); tick();
  return { own, lines, said };
};
const over = (seconds) => { for (let i = 0; i < seconds * 25; i++) tick(40); };
const inStretch = (own, s) => { const { end } = own.shown; own.scrubTo(end.at + s * (1 - end.at)); tick(); };
const single = { ...program, whole: null, gcode: '', result: { ...program.result, segments: segments.slice(0, 200) } };
const runs = (on, t, u = 3) => ({ sim: { on, active: on, done: !on, seg_idx: u, seg_t: 0.5, pos: [0, 0, 1], run_id: 7 }, interp: 'IDLE', paused: false, pos_work: [0, 0, 1], tool: 1, t });

test('behind the last cut the part comes out of its vise, and is at home when the time line ends; back over it, it is cut again', () => {
  const { own } = own1(), { end } = own.shown;
  assert.ok(Math.abs((1 - end.at) * own.shown.seconds - END_SECONDS.over) < 1e-9);
  own.scrubTo(end.at - 0.001); tick();
  assert.deepEqual([own.at, own.out, log.options.showTool], [2, false, true]);
  inStretch(own, 0.5);
  assert.deepEqual([own.at, own.out, own.home, own.turning, log.options.showPath, log.tool], [0, true, false, false, false, null]);
  assert.match(log.hd.key, /:0:whole$/);
  inStretch(own, 0.2);
  assert.ok(log.boxes.length && log.boxes.every((b) => b.gone >= 0 && b.gone < 1), 'its vise is on its way out');
  own.goHome(); tick();
  assert.deepEqual([own.home, own.out, own.moves, log.boxes, String(log.painter.version)], [true, false, false, [], '1']);
  own.scrubTo(end.at - 0.001); tick();
  assert.deepEqual([own.at, own.out, own.home, log.boxes.some((b) => b.tone === 'jaw' && !b.gone)], [2, false, false, true]);
});
test('in COMPARE\'s colors nothing moves behind the last cut: all of it is cut, and lies in its vise', () => {
  const { own, said } = own1();
  own.show('compare'); inStretch(own, 0.5);
  assert.deepEqual([own.at, own.out, log.boxes.some((b) => b.tone === 'jaw')], [2, false, true]);
  assert.equal(said.at(-1), own.place, 'the time line goes along');
});
test('a part that was opened turns over once; a press ends that at once and softly, and the picture for the library never has it in it', () => {
  const { own } = own1();
  own.greet(); over(1.6);
  assert.deepEqual([own.moves, own.home, own.out], [true, true, true]);
  assert.notEqual(String(log.painter.version), '1');
  own.checkAll(); assert.equal(own.home, true); tick(40);
  assert.equal(own.out, true);
  own.settle(); over(0.7);
  assert.deepEqual([own.moves, own.out, own.home, String(log.painter.version)], [false, false, true, '1']);
  own.greet(); over(OPEN_SECONDS + 1);
  assert.deepEqual([own.moves, own.out, own.home], [false, false, true]);
  // another place on the time line, COMPARE, and a tab that is hidden: nothing of it
  own.greet(); over(2); assert.equal(own.moves, true); own.scrubTo(0.1); tick(); assert.deepEqual([own.moves, own.out], [false, false]);
  own.goHome(); own.greet(); over(2); own.show('compare'); tick(); assert.deepEqual([own.moves, own.out], [false, false]);
  own.show('stock'); own.greet(); over(2); own.settle(true); assert.deepEqual([own.moves, own.out], [false, false]);
  // one that is cut from one side has nothing to show underneath
  const { own: one } = own1({}, single);
  one.greet(); over(3); assert.equal(one.moves, false);
});
test('a picture that is taken while the part is on its way over: it is there again at once, and nobody is told that it lies in its vise', () => {
  const canvas = { clientWidth: 100, clientHeight: 100, style: {}, getAttribute: () => null, setAttribute() {}, removeAttribute() {}, toDataURL: () => { drew.push(String(log.painter.version)); return 'data:'; } }, drew = [], outs = [];
  frames = [];
  const own = createStage({ querySelector: () => canvas }, { onCompare: () => outs.push(own && [own.out, own.turning, own.at]) });
  own.setPart(placePart(part, part.setups[0], 'inch'), (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch'));
  own.setSource(program, { home: true }); own.goHome(); tick();
  const take = () => { outs.length = 0; const was = String(log.painter.version); assert.equal(own.picture(), 'data:'); assert.equal(drew.at(-1), '1', 'the part at rest is in it'); assert.equal(String(log.painter.version), was, 'and in the view it is where it was'); return outs; };
  inStretch(own, 0.5);
  assert.deepEqual(take(), [[true, false, 0]]);
  // (and on the way from one holding to the next)
  const m = own.shown.marks[0]; own.scrubTo((m.at + m.to) / 2); tick();
  assert.deepEqual(take(), [[false, true, 1]]);
  own.goHome(); own.greet(); over(1.6);
  assert.deepEqual(take(), [[true, false, 0]]);
  over(OPEN_SECONDS); assert.deepEqual([own.moves, own.out, own.home], [false, false, true]);
});
test('while the display is stuck over a picture, what the part does by itself stands still, and goes on from there', () => {
  const { own } = own1();
  own.greet(); over(0.6);
  own.viewer.painted = 1; tick(40);
  const before = String(log.painter.version);
  for (let i = 0; i < 25; i++) tick(40);
  const stood = String(log.painter.version);
  own.viewer.painted = 2; for (let i = 0; i < 25; i++) tick(40);
  assert.notEqual(String(log.painter.version), stood);
  assert.deepEqual([before !== '1', own.moves], [true, true]);
  // (each picture that comes brings it a tenth of a second further)
  let n = 2; while (own.moves && n < 60) { own.viewer.painted = n += 1; tick(400); }
  assert.ok(n > 0.8 * OPEN_SECONDS * 10, `over after ${n} pictures`);
});
test('whoever wants less motion: no stretch on the time line and no round, straight to rest', () => {
  const { own } = own1({ still: () => true });
  assert.equal(own.shown.end, null);
  own.greet(); over(2); assert.equal(own.moves, false);
  own.scrubTo(null); tick(); own.goHome(); tick();
  assert.deepEqual([own.home, own.moves, own.out], [true, false, false]);
});
test('held by clamps on a board: the finished part stands free like the ones out of a vise, whenever the page learns of the clamps; they are there with its cuts, and while somebody looks at them', () => {
  const one = { title: 'PLATE', made: true, workpiece: { min: [0, 0, -0.5], max: [30, 20, 0] }, result: { segments: [{ type: 'feed', tool: 3, start: [0.5, 1, -0.1], end: [2.5, 1, -0.1], index: 0, line: 1 }], bounds: { min: [0, 0, -0.5], max: [30, 20, 0] } }, tool_table: { 3: 0.25 }, tool_changes: [[1, 3]] };
  let told = 0;          // the page writes its words anew
  const own = createStage({}, { onLedges: () => { told += 1; } }), clamps = [{ lo: [-1, 4, 0], hi: [1, 6, 1], tone: 'set' }, { lo: [29, 4, 0], hi: [31, 6, 1], tone: 'set' }], tones = () => log.boxes.map((b) => b.tone), hand = { move() {}, done() {} };
  own.setSource(one, { home: true }); own.goHome(); tick(); tick();
  assert.deepEqual([own.home, tones(), own.heldSays], [true, [], '']);
  // (they are read out of the part's text, which comes later than the program)
  own.setClamps(clamps, hand); tick();
  assert.deepEqual([tones(), own.heldSays], [[], '']);
  own.scrubTo(0.5); tick();
  assert.deepEqual([tones(), own.heldSays], [['board', 'set', 'set'], 'On a board, held by 2 clamps']);
  own.goHome(); tick();
  assert.deepEqual([tones(), own.heldSays], [[], '']);
  own.atMachine = true; tick();
  assert.deepEqual(tones(), ['board', 'set', 'set']);
  own.atMachine = false; tick();
  assert.deepEqual(tones(), []);
  // their lines are open on the card, or one is in the way
  told = 0; own.setClamps(clamps, hand, true); tick();
  assert.deepEqual([tones(), own.heldSays, told], [['board', 'set', 'set'], 'On a board, held by 2 clamps', 1]);
  own.setClamps(clamps, hand); tick();
  assert.deepEqual(tones(), []);
  own.setClamps(clamps, hand); tick();
  // at the end of the time line they and their board go softly, as a vise does: a little up, and less and less of them. Nothing goes in one step
  const { end } = own.shown, gone = [];
  for (let i = 0; i <= 60; i += 1) {
    own.scrubTo(end.at - 0.001 + (1 - end.at) * i / 60); tick();
    const { boxes } = log, q = boxes.length ? boxes[0].gone || 0 : 1;
    assert.ok(!boxes.length || (tones().join() === 'board,set,set' && boxes.every((b) => (b.gone || 0) === q)));
    if (boxes.length) assert.ok(Math.abs(boxes[1].lo[2] - 0.4 * q) < 1e-9 && boxes[0].lo[2] < -0.5, 'they are lifted, their board is not');
    gone.push(q);
  }
  assert.deepEqual([gone[0], gone.at(-1)], [0, 1]);
  assert.ok(gone.every((q, i) => !i || (q >= gone[i - 1] && q - gone[i - 1] < 0.1)), gone.map((q) => q.toFixed(2)).join(' '));
  assert.deepEqual([own.out, own.alone, own.heldSays], [true, true, '']);
  // somebody looks at them: they stay, on the way and at rest, and the words say so
  own.setClamps(clamps, hand, true);
  for (const at of [end.at + 0.6 * (1 - end.at), null]) { if (at) own.scrubTo(at); else own.goHome(); tick(); assert.deepEqual([tones(), log.boxes.some((b) => b.gone), own.alone, own.heldSays], [['board', 'set', 'set'], false, false, 'On a board, held by 2 clamps']); }
  own.setSource(null); tick();
});
test('one holding: the vise goes at the end, and the finished part is alone', () => {
  const { own } = own1({}, single);
  assert.deepEqual([own.home, own.alone, !!own.shown.end], [true, true, true]);
  own.scrubTo(own.shown.end.at - 0.01); tick(); assert.equal(own.alone, false);
  inStretch(own, 0.7);
  assert.deepEqual([own.out, own.alone, own.home, log.options.showPath], [true, true, false, true]);
  own.goHome(); tick();
  assert.deepEqual([own.home, own.alone, own.moves, own.out, log.options.showPath, log.boxes], [true, true, false, false, true, []]);
});
test('the end of a run on the machine: nothing moves by itself, and the part stays in its vise, as it does there, until somebody asks for the finished part', () => {
  for (const open of [program, single]) {
    const { own } = own1({}, open), last = open.result.segments.length;
    own.greet();          // (it was opened just now)
    let t = 1e3;
    for (let u = 0; u < last; u += Math.ceil(last / 40)) { own.onState(runs(true, t += 0.03, u)); tick(30); assert.deepEqual([own.moves, own.out], [false, false]); }
    own.onState(runs(false, t + 0.03, last)); tick();
    for (let i = 0; i < 300; i++) { tick(40); assert.deepEqual([own.moves, own.out, own.home, own.alone], [false, false, false, false]); }
    if (own.stations.length) assert.deepEqual([own.at, log.boxes.some((b) => b.tone === 'jaw' && !b.gone)], [2, true]); else assert.ok(log.boxes.length && log.boxes.every((b) => !b.gone));
    own.goHome(); tick();
    assert.deepEqual([own.home, own.moves, own.out, log.boxes], [true, false, false, []]);
    // (also right after a short one, soon after it was opened)
    const { own: soon } = own1({}, open); soon.greet(); soon.onState(runs(true, 1e3)); tick(); soon.onState(runs(false, 1e3 + 0.1, last)); tick(); soon.goHome();
    for (let i = 0; i < 100; i++) { tick(40); assert.equal(soon.moves, false); }
  }
});

test('a holding on a plate after one in the vise: what holds it does not change in one picture', () => {
  const kinds = JSON.parse(JSON.stringify(whole)); kinds.holdings[1].how = { ...kinds.holdings[1].how, kind: 'clamps' };
  const gone = (open) => { const { own } = own1({}, open), [m] = own.shown.marks; return Array.from({ length: 41 }, (_q, i) => { own.scrubTo(m.at + (m.to - m.at) * (0.001 + 0.998 * i / 40)); tick(); const b = log.boxes[0]; return b ? b.gone || 0 : 1; }); };
  const other = gone({ ...program, whole: kinds }), same = gone(program);
  assert.deepEqual([other[0], other[20] > 0.9 || other[19] > 0.9, same.some((v) => v)], [0, true, false]);
  assert.ok(other.slice(0, 22).every((v, i) => !i || Math.abs(v - other[i - 1]) < 0.25), other.map((v) => v.toFixed(2)).join(' '));
});
/** a machine at work, and what the service says when it has stopped (cut_to: null: it came to the end) */
const works = (t, idx, f = 0, more = {}) => ({ sim: { on: false, active: false }, interp: 'READING', paused: false, pos_work: [0, 0, 1], tool: 1, t, live_seg: { idx, t: f }, run_over: false, turns: null, ...more });
const stands = (t, cut_to, more = {}) => ({ ...works(t, 0, 0), interp: 'IDLE', live_seg: null, run_over: !cut_to, cut_to, ...more });
test('a run that is stopped in the middle: the piece lies in the holding it was in, cut as far as it was, also for a page that is loaded afterwards, until somebody goes on', () => {
  const several = { ...program, version: 7 }, one = { ...single, version: 7 };
  const cut = (own) => own.stations.length ? [own.at, log.hd.at[0], log.hd.at[1]] : log.hd.at, held = () => log.boxes.length > 0 && log.boxes.every((b) => !b.gone);
  const { own: probe } = own1({}, several), s = probe.stations, seg = { version: 7, turn: null };
  assert.equal(s.length, 3);
  const cases = [
    ['in the first holding', several, { ...seg, idx: 20, t: 0.25 }, {}, [0, 20, 0.25]],
    ['in the second', several, { ...seg, idx: s[1].from + 5, t: 0.5 }, {}, [1, 5, 0.5]],
    ['E-STOP in the last', several, { ...seg, idx: s[2].from + 1, t: 0 }, { estop: true, machine_on: false }, [2, 1, 0]],
    ['an alarm', several, { ...seg, idx: s[1].from + 9, t: 0 }, { fault_count: 3 }, [1, 9, 0]],
    ['the last cut of a holding was done', several, { ...seg, idx: s[0].to - 1, t: 1 }, {}, [0, s[0].to, 0]],
    ['it waited until the piece is turned over', several, { ...seg, idx: s[0].to, t: 0, turn: 1 }, {}, [0, s[0].to, 0]],
    ['the piece was turned over, and nothing cut yet', several, { ...seg, idx: s[1].from, t: 0 }, {}, [1, 0, 0]],
    ['before the first cut', several, { ...seg, idx: 0, t: 0 }, {}, [0, 0, 0]],
    ['with one holding', one, { ...seg, idx: 60, t: 0.5 }, {}, [60, 0.5]],
  ];
  for (const [name, open, cut_to, more, want] of cases) {
    const { own, said } = own1({}, open);
    let t = 2e3;
    now = t * 1000;
    for (let i = 0; i < 8; i++) { own.onState(works(t += 0.04, cut_to.idx, cut_to.t)); tick(40); }
    own.onState(stands(t += 0.04, cut_to, more));
    for (let i = 0; i < 40; i++) { tick(40); assert.deepEqual([cut(own).map((v) => +v.toFixed(6)), own.home, own.out, own.alone, held()], [want, false, false, false, true], name); }
    const share = said.at(-1), end = own.shown.end.at;
    assert.ok(share < end, `${name}: the time line stands at ${share}`);
    if (own.stations.length) assert.match(holdingHud({ stage: own }), new RegExp(`^${want[0] + 1}\\. `));
    if (want[1] === s[0].to && open === several) assert.ok(share <= own.shown.marks[0].at, 'before the turn');
    // the page is loaded anew: the same
    const { own: again } = own1({}, open);
    assert.equal(again.asLeft(stands(t, cut_to, more)), true); tick(); again.onState(stands(t + 1, cut_to, more)); tick(40);
    assert.deepEqual([cut(again).map((v) => +v.toFixed(6)), again.home, held()], [want, false, true], name);
    // somebody wants the finished part: it is there, and the program that is read once more does not go back
    again.goHome(); tick(); assert.deepEqual([again.home, log.boxes], [true, []]);
    again.onState(stands(t + 2, cut_to, more)); again.setSource(open, { home: true });
    assert.equal(again.asLeft(stands(t + 2, cut_to, more)), false);
    // the next run begins with the raw block again
    again.onState(works(t + 3, 2)); tick(40); again.onState(works(t + 3.1, 2)); tick(100); assert.ok(log.hd.at[0] <= 2);
  }
});
test('a run that came to its end shows all of it cut; of another program nothing is said; and a move that was typed in is no run', () => {
  const several = { ...program, version: 7 }, last = segments.length, t = 3e3; now = t * 1000;
  const { own } = own1({}, several), n = own.stations.at(-1).to - own.stations.at(-1).from;
  own.onState(works(t, last - 1, 0.9)); tick(40); own.onState(stands(t + 0.04, null)); tick(40); tick(40);
  assert.deepEqual([own.at, log.hd.at, own.home, own.moves, own.out], [2, [n, 0], false, false, false]);
  assert.equal(own.asLeft(stands(t, null)), false);
  assert.equal(own.asLeft(stands(t, { version: 6, idx: 3, t: 0, turn: null })), false);
  // the block in its vise, as it is made ready; then a move by hand, as those that find an edge: nothing changes
  own.scrubTo(0, true); own.atMachine = true; tick();
  assert.deepEqual([own.at, log.hd.at], [0, [0, 0]]);
  for (let i = 0; i < 5; i++) { own.onState(works(t + 1 + i / 20, 0, 0, { by_hand: true, pos_work: [i, 0, 1] })); tick(40); assert.deepEqual([own.at, log.hd.at, own.busy, log.pos], [0, [0, 0], false, [i, 0, 1]]); }
  own.onState(stands(t + 2, null, { by_hand: true })); tick(40); tick(40);
  assert.deepEqual([own.at, log.hd.at], [0, [0, 0]]);
  // a run in the air cuts nothing: the part is there as before
  own.atMachine = false;
  for (let i = 0; i < 5; i++) { own.onState(works(t + 3 + i / 20, 9, 0, { air: { up: true } })); tick(40); }
  own.onState(stands(t + 4, null, { air: { up: false } })); tick(40);
  assert.equal(own.home, true);
});
test('a simulation that is stopped stays where it was; one that ends has all of it cut', () => {
  for (const done of [false, true]) {
    const { own } = own1({}, { ...program, version: 7 }), at = own.stations[1].from + 4; let t = 4e3; now = t * 1000;
    for (let i = 0; i < 8; i++) { own.onState(runs(true, t += 0.04, at)); tick(40); }
    const end = runs(false, t += 0.04, at); end.sim.done = done; own.onState(end); tick(40);
    own.onState({ ...end, sim: { on: false, active: false, done: false } }); tick(40); tick(40);
    assert.deepEqual([own.at, log.hd.at[0]], done ? [2, own.stations[2].to - own.stations[2].from] : [1, 4]);
  }
});

const box1 = placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds, many = (copies) => { const p = makeWhole(part, { ...options, block: { min: [...box1.min], max: [...box1.max] }, tools: TOOLS, partial: true, copies }); return { title: 'P', gcode: p.program, workpiece: { min: p.block.min, max: p.block.max, edges: [] }, result: { segments: movesOf(p.program), bounds: p.block }, tool_table: {}, whole: JSON.parse(JSON.stringify(keptWhole(p).whole)) }; };
test('several out of one plate: at the end the last one comes to the others, and all of them lie there finished; that is home, from everywhere', () => {
  const { own } = own1({}, many({ way: 'plate', nx: 2, ny: 1, count: 2 })), n = own.stations.length - 1, apart = apartIn(own.stations), places = () => { const f = { M: new Float32Array(16), origin: [0, 0, 0], keyDir: [0, 0, 1], fillDir: [0, 0, 1], viewDir: [0, 0, 1] }, at = [], draw = log.hd.draw; log.hd.draw = (q) => at.push(q.origin.map((v) => Math.round(-v * 1e3) / 1e3 || 0)); log.painter.draw(f); log.hd.draw = draw; return at; };
  assert.ok(n > 1 && own.stations[n].part === 2);
  const rest = () => { assert.deepEqual([own.at, own.home, own.homeDone, own.out, own.unseen], [0, true, true, false, '']); assert.deepEqual(places(), [[0, 0, 0], apart.at[1].map((v) => Math.round(v * 1e3) / 1e3)]); assert.deepEqual(log.hd.src.bounds, apart.box); assert.deepEqual([log.boxes, log.options.showPath], [[], true]); };
  rest();
  // (the lines of the plate go round nothing any more, and the view is on the parts)
  const eased = []; own.viewer.ease = (q) => eased.push(q); assert.equal(log.block, null); over(1); assert.deepEqual([eased.at(-1).near, eased.at(-1).close.max[0] > apart.at[1][0]], [1, true]);
  // while it is cut it is one plate, and then one part
  own.scrubTo(0.2); tick(); assert.deepEqual([places().length, log.hd.src.bounds.max[0] > 2 * apart.box.max[0] - 1, !!log.block], [1, true, true]); over(1); assert.equal(eased.at(-1), null);
  own.scrubTo(own.shown.end.at - 0.001); tick(); assert.deepEqual([own.at, places().length], [n, 1]);
  for (const [s, seen] of [[0.15, 1], [0.4, 1], [0.6, 2], [0.8, 2]]) { inStretch(own, s); assert.deepEqual([own.at, own.out, own.home], [0, true, false]); const at = places(); assert.equal(at.length, seen); assert.deepEqual(at.filter((q) => q.every((v) => v === 0)).length, seen - 1, 'the first one lies there'); }
  own.goHome(); tick(); rest();
  own.greet(); over(2); assert.deepEqual([own.moves, places().length], [true, 2]);
  over(OPEN_SECONDS); rest();
  own.scrubTo(0.5); tick(); own.goHome(); tick(); rest();
});

/** a chain with one holding only, as a part that is cut from one side has it */
const lone = (() => { const list = w.program.split('\n'), next = list.findIndex((l) => l.startsWith('(HOLDING 2 ')), text = list.slice(0, next).join('\n').replace(/\(HOLDING 1 OF \d+/, '(HOLDING 1 OF 1'); return { ...program, title: 'LONE', gcode: text, whole: { ...whole, holdings: whole.holdings.slice(0, 1) }, result: { ...program.result, segments: segments.filter((s) => Number(s.line) <= next) } }; })();
test('a chain with one holding ends and rests as a program with one does: free of its vise, and nothing jumps back into it', () => {
  const { own } = own1({}, lone), jaws = () => log.boxes.filter((b) => b.tone === 'jaw' && !b.gone).length, eased = []; own.viewer.ease = (q) => eased.push(q);
  assert.deepEqual([own.stations.length, own.home, own.alone, !!own.shown.end, log.boxes, log.options.showPath], [1, true, true, true, [], true]);
  own.scrubTo(own.shown.end.at - 0.01); tick(); assert.deepEqual([own.alone, jaws() > 0], [false, true]);
  inStretch(own, 0.95); assert.deepEqual([own.out, own.alone], [true, true]);
  const near = eased.at(-1).near; own.scrubTo(null); own.goHome();
  for (let i = 0; i < 40; i++) { tick(); assert.deepEqual([own.home, own.alone, own.out, log.boxes], [true, true, false, []]); assert.ok(eased.at(-1).near >= near, 'it stays as near as it came'); }
  assert.deepEqual([log.options.showPath, log.options.pathFade, log.options.through], [true, 0, 0], 'its tool path is over it');
  // its cuts, a run on the machine and the page's words for them have the vise
  own.scrubTo(0.3); tick(); assert.deepEqual([own.alone, jaws() > 0], [false, true]);
});
test('the pictures of the setup sheet: each holding with what goes in and what holds it, from wherever the view is; the finished part with nothing round it', () => {
  const canvas = { clientWidth: 100, clientHeight: 100, style: {}, getAttribute: () => null, setAttribute() {}, removeAttribute() {}, toDataURL: () => { took = { key: log.hd.key, at: log.hd.at, jaws: log.boxes.filter((b) => b.tone === 'jaw' && !b.gone).length, all: log.boxes.length, block: log.hd.src.bounds.max[0] - log.hd.src.bounds.min[0], moved: String(log.painter.version) }; return 'data:'; } };
  let took = null;
  const kinds = [['a part', program], ['a chain of one', lone], ['out of a plate', many({ way: 'plate', nx: 2, ny: 1, count: 2 })], ['in vises', many({ way: 'vises', nx: 1, ny: 2, count: 2, stepX: 8, stepY: 8 })]];
  for (const [name, open] of kinds) {
    frames = [];
    const own = createStage({ querySelector: () => canvas }, {}), take = (k) => { took = null; assert.equal(own.picture(k), 'data:'); return took; };
    own.setPart(placePart(part, part.setups[0], 'inch'), (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch')); own.setSource(open, { home: true }); own.goHome(); tick();
    const [first] = own.stations, rest = [take(0), take(-1)], boxes = log.boxes.length;
    assert.deepEqual([rest[0].at, /whole|under/.test(rest[0].key), rest[0].moved], [[0, 0], false, '1'], `${name}: the raw piece`);
    if (first.h.how.kind === 'vise') assert.ok(rest[0].jaws > 0, `${name}: in its vise`);
    assert.ok(Math.abs(rest[0].block - (first.box.max[0] - first.box.min[0])) < 1e-9, `${name}: all of what goes in`);
    assert.deepEqual([rest[1].all, rest[1].at[0] > 0], [0, true], `${name}: the finished part alone`);
    assert.deepEqual([own.home, log.boxes.length, boxes], [true, 0, 0], 'the view is as it was');
    own.scrubTo(own.stations.length > 1 ? own.startOf(1) + 0.05 : 0.5); tick(); assert.deepEqual([take(0), take(-1)], rest, `${name}: from the middle of the time line`);
  }
  // a program with one holding and no pages of its own: 0 is the finished part as it is held
  frames = [];
  const own = createStage({ querySelector: () => canvas }, {}), take = (k) => { took = null; own.picture(k); return took; };
  own.setPart(placePart(part, part.setups[0], 'inch')); own.setSource(single, { home: true }); own.goHome(); tick();
  const rest = [take(0), take(-1)];
  assert.deepEqual([rest[0].all > 0, rest[1].all, rest[0].at], [true, 0, [200, 0]]);
  own.scrubTo(0.4); tick(); assert.deepEqual([take(0), take(-1)], rest);
});
test('as long as the page has given no program, the part that the first look put into the view stands there without lines', () => {
  const first = createStage({}), { hd } = log, taken = createStage({}, { early: { viewer: first.viewer, hd, sign: signOf(program, whole) } });
  frames = frames.slice(-1);
  taken.setPath(true); tick(); tick();
  assert.equal(log.options.showPath, false);
  taken.setSource(program, { home: true }); taken.goHome(); taken.setPath(true);
  assert.deepEqual([log.options.showPath, log.options.pathFade], [true, 1], 'and with the program they are not there at once either');
});
test('the display gives the view back in the middle of the end, of a turn or at rest: before anything is drawn the part is cut as far as it was', () => {
  for (const place of ['end', 'turn', 'cut', 'rest']) {
    const { own } = own1(), m = own.shown.marks[0];
    if (place === 'end') inStretch(own, 0.6); else if (place === 'turn') own.scrubTo((m.at + m.to) / 2); else if (place === 'cut') own.scrubTo(0.2); else own.goHome();
    tick();
    const was = log.hd, had = [was.key, was.at, String(log.painter.version), own.out, own.at];
    own.viewer.onLife('away'); own.viewer.onLife('here');
    assert.notEqual(log.hd, was);
    assert.deepEqual([log.hd.key, log.hd.at, String(log.painter.version), own.out, own.at], had, place);
  }
});
test('in the air, while what draws all sides of the part is still built: nothing is drawn of it, and not its first holding alone, a plain block from below', () => {
  const { own } = own1(), drawn = () => { const { hd } = log, draw = hd.draw; let n = 0; hd.draw = () => { n += 1; }; log.painter.draw({ M: new Float32Array(16), origin: [0, 0, 0], keyDir: [0, 0, 1], fillDir: [0, 0, 1], viewDir: [0, 0, 1] }); hd.draw = draw; return n; };
  inStretch(own, 0.6); assert.deepEqual([own.unseen, drawn()], ['', 1]);
  const made = String(log.painter.version);
  log.hd.others = 'coming'; tick();
  assert.deepEqual([own.unseen, drawn(), own.out], ['coming', 0, true]);
  assert.notEqual(String(log.painter.version), made, 'a picture kept of the one is not taken for the other');
  assert.equal(lackWords(own), 'The finished part comes in a moment');
  log.hd.others = ''; tick(); assert.deepEqual([own.unseen, drawn(), String(log.painter.version)], ['', 1, made]);
  // anywhere else it is drawn as far as it goes, and the words say so
  log.hd.others = 'coming'; own.scrubTo(own.startOf(1) + 0.01); tick(); assert.deepEqual([own.turning, own.unseen, drawn()], [false, 'coming', 1]);
  own.goHome(); tick(); assert.deepEqual([own.unseen, drawn()], ['coming', 1]);
});
