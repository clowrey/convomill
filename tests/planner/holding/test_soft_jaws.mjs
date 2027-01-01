// Soft jaws (planner/holding/soft_jaws.js) as a holding of the program itself (planner/sides/part_whole.js): what they are like, that the part really sits in them where the next holding's
// zero has it, worked out from the program's text alone, and what the page says and shows of them.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';
import * as geom from '../../../planner/part_geom.js';
import { heightsAt } from '../../../planner/holes/part_holes.js';
import { viewOf } from '../../../planner/pockets/part_pockets.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeNeeded, makeWhole, keyIn, overOf } from '../../../planner/sides/part_whole.js';
import { cleanVise } from '../../../planner/holding/part_hold.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { planJaws, jawsPart, barsMesh, barsBox, outlineBox, insideOf, SETUP } from '../../../planner/holding/soft_jaws.js';
import { heightsOf, partIn, intoVise, leftNow, pieceToFind } from '../../../planner/read-program/whole_now.js';
import { stationsOf, roomOf, isSwap, swapPose, underneath, showLine } from '../../../planner/read-program/whole_view.js';
import { visesOf } from '../../../simulator/vise-and-clamps/vise_view.js';
import { readNgc } from '../../helpers/read_ngc.mjs';

const S = new URL('../../../', import.meta.url).href;
const { titleOf, zeroWords, firstWords, viseChanged, overTurned, turnButton, pagesOf, createHolds, renderTurn } = await import('../../../page/part/next_whole.js'), { turnWords } = await import('../../../page/part/next_whole_hud.js'), { cleanHold } = await import('../../../page/part-engine/part.js');
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [9, 2, '[INSERT] 2 in face mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [28, 0.25, '[DRILL 118] 1/4'], [23, 0.257, '[DRILL 118] F'], [25, 0.266, '[DRILL 118] H']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const read = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8')), FIVE = read('part_five');
const around = (p) => { const s = p.bounds.max.map((v, i) => v - p.bounds.min[i]), c = [0, 1].map((a) => s[a] / 2); return { min: [-c[0] - 0.15, -c[1] - 0.15, -s[2] - 0.3], max: [c[0] + 0.15, c[1] + 0.15, 0.05] }; };
const made = new Map(), five = (o = {}) => { const k = JSON.stringify(o); if (!made.has(k)) made.set(k, makeWhole(FIVE, { tools: TOOLS, material: 'aluminum', few: false, partial: true, block: around(FIVE), ...o })); return made.get(k); };
const program = (w) => { const segments = readNgc(w.program); return { gcode: w.program, result: { segments } }; };

test('jaws for a part with five sides: straight sides are held, its corners are drilled out, the bars fit the vise', () => {
  const setup = { name: 'bottom', face: '-Z', origin: 'corner' }, res = geom.freshPart({ ...FIVE, setups: [...FIVE.setups, setup] }), vise = cleanVise({}), { shape: s, why } = planJaws(res, setup, null, { vise });
  assert.equal(why, undefined);
  assert.equal(s.corners.length, 5);
  // (the round hole that opens a corner stands a little in from it: right on it, its mouth would be only 0.7 of its width, and no stout cutter gets through that)
  const o = outlineBox(s), from = (p) => Math.hypot(p[0] - (o.min[0] + o.max[0]) / 2, p[1] - (o.min[1] + o.max[1]) / 2);
  s.holes.forEach((h, i) => { assert.ok(Math.abs(Math.hypot(h[0] - s.corners[i][0], h[1] - s.corners[i][1]) - 0.8 * s.r) < 1e-3, `${i}`); assert.ok(Math.abs(from(s.corners[i]) - from(h) - 0.8 * s.r) < 0.01, `${i}: ${from(h)}, and the corner ${from(s.corners[i])}`); });
  assert.ok(s.deep >= 0.125 && s.deep <= 0.3 && Math.abs(s.top - s.floor - s.deep) < 1e-9 && s.raw > s.top);
  assert.ok(s.at[1] - s.at[0] <= vise.open && Math.abs(2 * s.bar[2] + s.gap - (s.at[1] - s.at[0])) < 1e-6);
  assert.ok(s.top - s.bottom > vise.high + 0.15, 'their top stands over the jaws of the vise');
  assert.ok(s.bottom + s.low < s.floor - 0.2, 'the spacer stays under the pocket');
  // every place of the part is in the pocket, and no more than a hair beside it is not
  const inside = insideOf(s.loops), v = viewOf(res, setup);
  let far = 0;
  for (const f of v.faces) for (const p of f.pts) if (p[2] < s.top) { assert.ok(inside(p[0], p[1]), `${p} is not in the pocket`); far += 1; }
  assert.ok(far > 10);
  const box = outlineBox(s);
  assert.ok(box.max[0] - box.min[0] < v.X1 - v.X0 + 2 * s.r + 0.01);
  // a vise that opens less can't have them, and that is said
  assert.match(planJaws(res, setup, null, { vise: cleanVise({ open: 2.5 }) }).why, /the bars with it take .* and the vise opens 2\.5 in/);
  // mm: the same bars, in the program's own numbers
  const part = jawsPart(s, 'mm');
  assert.ok(Math.abs(part.bounds.max[2] - s.top * 25.4) < 1e-6 && part.setups[0].name === SETUP);
  assert.equal(part.verts.length / 9, part.tris.length / 3);
  // to compare with it has nothing between the bars, and lies where the program has it
  const shown = jawsPart(s, 'inch', { gap: true }), placed = geom.placePart(shown, shown.setups[0], 'inch'), y = viewOf(shown, shown.setups[0]), high = (px, py) => y.height[y.cellAt(px, py)], mx = (s.along[0] + s.along[1]) / 2;
  assert.ok(placed.bounds.min.every((q, a) => Math.abs(q - barsBox(s).min[a]) < 1e-6));
  assert.deepEqual([high(mx, (s.at[0] + s.at[1]) / 2) <= s.bottom + 1e-6, Math.abs(high(mx, s.at[0] + 0.05) - s.top) < 1e-5], [true, true]);
  // the picture: no triangle of the bars is between them, or in the pocket over its floor
  const mesh = barsMesh(s), mid = (s.at[0] + s.at[1]) / 2;
  assert.ok(mesh.length > 1000 && mesh.every(Number.isFinite));
  for (let i = 0; i < mesh.length; i += 6) assert.ok(Math.abs(mesh[i + 1] - mid) >= s.gap / 2 - 1e-5);
});

test('from the text alone: the part sits in the jaws where the next holding\'s zero has it, down on their floor, and touches nowhere', () => {
  for (const kind of [{}, { vise: { fixed: 'front', stop: 'right' } }]) {
    const w = five(kind), lines = w.program.split('\n'), segs = readNgc(w.program);
    assert.deepEqual([w.ok, w.errors, w.check.words], [true, [], 'All of it is made']);
    assert.deepEqual(w.holdings.map((h) => h.words), ['Top up', 'Soft jaws', 'Bottom up']);
    const [, jaws, last] = w.holdings, zero = (n) => { const m = new RegExp(`^\\(ZERO ${w.holdings[n - 1].zero.wcs} IS G54 X(\\S+) Y(\\S+) Z(\\S+)\\)$`, 'm').exec(w.program); return m.slice(1).map(Number); };
    assert.deepEqual(zero(3), zero(2), 'both have the same zero');
    assert.deepEqual([last.how.kind, last.zero.sure, last.how.cut], ['soft', { x: '', y: '', z: '' }, jaws.shape.deep]);
    // the bars as this text cuts them, and the part where the third holding has it
    const [q] = jaws.lines, mine = segs.filter((s) => s.line > q.stop && s.line <= q.to), box = barsBox(jaws.shape), cut = heightsOf(mine, TOOLS, box, 1200);
    const res = geom.freshPart({ ...FIVE, edges: [], setups: [{ name: last.setup, face: last.face, origin: last.origin }] }), v = viewOf(res, res.setups[0]), cell = box.max[0] - box.min[0];
    let [stands, deepest, over] = [0, Infinity, 0];
    for (let j = 0; j < 160; j++) for (let i = 0; i < 160; i++) {
      const x = v.X0 + (i + 0.5) / 160 * (v.X1 - v.X0), y = v.Y0 + (j + 0.5) / 160 * (v.Y1 - v.Y0), zs = heightsAt(v.tri, x + 1e-6, y + 2e-6);
      if (!zs.length) continue;
      const low = Math.min(...zs), c = Math.floor((x - cut.lo[0]) / cut.span[0] * cut.w), r = Math.floor((y - cut.lo[1]) / cut.span[1] * cut.h), metal = cut.z[r * cut.w + c];
      // (a cell of the map is a few thousandths wide: at a wall the next one counts)
      const near = Math.min(...[-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => cut.z[(r + b) * cut.w + c + a])));
      stands = Math.max(stands, near - low);
      if (low < v.bottom + 1e-4) { deepest = Math.min(deepest, metal); over += 1; }
    }
    assert.ok(cell > 0 && over > 1000);
    assert.ok(stands < 1e-3, `it stands off by ${stands}`);
    assert.ok(Math.abs(deepest - v.bottom) < 1e-3, `the floor is at ${deepest}, the part's underside at ${v.bottom}`);
    // the part's sharp corners, which a map is too coarse for: a cutter has been in each of them
    const tips = v.faces.flatMap((f) => f.pts).filter((p) => p[2] < v.bottom + 1e-4 && Math.abs(Math.hypot(p[0] - 1.141, p[1] - 1.141) - 1.2) < 0.2 && jaws.shape.corners.some((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) < 0.01));
    assert.ok(tips.length >= 5);
    for (const t of tips) assert.ok(mine.some((q) => { if (q.type === 'rapid' || Math.max(q.start[2], q.end[2]) > v.bottom + 1e-3) return false; const d = [q.end[0] - q.start[0], q.end[1] - q.start[1]], l = d[0] ** 2 + d[1] ** 2 || 1, u = Math.max(0, Math.min(1, ((t[0] - q.start[0]) * d[0] + (t[1] - q.start[1]) * d[1]) / l)); return Math.hypot(q.start[0] + d[0] * u - t[0], q.start[1] + d[1] * u - t[1]) < TOOLS.find((k) => k.tool === q.tool).diameter / 2; }), `no cutter gets into the corner at ${t}`);
    // the stop before it: the vise stands still, so the bars' ends, the fixed jaw and the bed are where the first holding's parallels say they are
    const first = w.holdings[0].how, on = jaws.how.touch.at;
    [0, 1, 2].forEach((a) => assert.ok(Math.abs(on[a] + jaws.zero.add[a] - (first.touch.at[a] - (a === 2 ? first.parallels : 0))) < 1e-6));
    assert.equal(lines.filter((l) => l === 'M0').length, 2);
  }
});

test('what is said: the bars before, what to do in which order, and no zero to find', () => {
  const w = five(), [, jaws, last] = w.holdings, whole = JSON.parse(JSON.stringify(keptWhole(w).whole));
  assert.match(jaws.say, /^Take the part out\. Stand the two aluminum bars on the bed of the vise, one at each jaw, .* their ends at the stop\. Lay the spacer, .* low between them, and clamp/);
  assert.match(last.say, /^Open the vise only a little, take the spacer out and clean the pocket\. The bars must stay where they are\. Turn the part over front to back, .* Lay it into the pocket, down on its floor, and clamp it\.$/);
  assert.match(w.warnings.join('\n'), /Get ready for the soft jaws: two aluminum bars, each .* and a spacer/);
  assert.match(w.program, /\(HOLDING 2 OF 3: SOFT JAWS\)/);
  const h = whole.holdings;
  assert.deepEqual(h.map(titleOf), ['1. In the vise, top up', '2. Soft jaws for bottom up', '3. In soft jaws, bottom up']);
  assert.match(zeroWords(h[1]), /follows from the stop and the bed of the vise/);
  assert.equal(zeroWords(h[2]), 'Its zero, G56, is that of the jaws: nothing has to be found.');
  // taken along as a file for each side they all count from G54, and the sheet says what the file says
  assert.match(zeroWords(h[1], { mm: false }), /^G54, set anew for this file\. The top of the bars is at Z-[\d.]+: touch it and enter -[\d.]+, not 0\. The bars' left end is at X-?[\d.]+, .* Only if vise and stop have not moved: it is at X\S+ Y\S+ Z\S+ from the first side's zero\.$/);
  assert.equal(zeroWords(h[2], { mm: false }), 'G54, left as it was for the jaws: they were cut from there.');
  assert.equal(zeroWords(h[0], { mm: false }), '');
  assert.match(firstWords(whole, '3 x 3 x 1', 'aluminum'), /For holding 2, the soft jaws, have ready two aluminum bars/);
  assert.deepEqual([1, 2].map((i) => turnButton({ h: h[i] })), ['The bars are clamped: hold', 'It is in its jaws: hold']);
  assert.equal(viseChanged(whole, { ...cleanVise({}), parallels: [h[0].how.parallels] }), '', 'bars on the bed take no parallels');
  assert.equal(h[2].how.shape, undefined);
  const pages = pagesOf({ whole, stations: [], picture: () => '', cuts: w.list.cuts, name: () => '', sentence: (t) => t, size: () => 'big' });
  assert.deepEqual(pages.map((p) => p.facts[1][0]), ['Goes in', 'Get ready', 'Goes in']);
  assert.ok(pages[1].cuts.length > 1);
});

test('the cuts of the jaws have names of their own, and somebody who has the jaws leaves them out', () => {
  const w = five(), keys = w.list.cuts.filter((c) => c.holding === 2).map((c) => c.key);
  assert.ok(keys.length > 1 && keys.every((k) => k.startsWith('J-Z ')));
  assert.equal(keyIn('+Z', 'J-Z', 'pocket 1'), 'J-Z pocket 1');
  const over = { 'J-Z pocket 1': { tool: 3 }, '-Z face': { skip: true }, face: { tool: 7 } };
  assert.deepEqual([overOf('+Z', '+Z', over), overOf('+Z', '-Z', over), overOf('+Z', 'J-Z', over)], [{ face: { tool: 7 } }, { face: { skip: true } }, { 'pocket 1': { tool: 3 } }]);
  assert.deepEqual(overTurned(over, '+Z', '-Z'), { 'J-Z pocket 1': { tool: 3 }, face: { skip: true }, '+Z face': { tool: 7 } });
  assert.deepEqual(cleanHold({ without: ['J-Z', 'J', 'x'] }), { without: ['J-Z'] });
  const mine = five({ without: ['J-Z'] });
  assert.deepEqual([mine.ok, mine.holdings.map((h) => h.words), mine.holdings[1].how.words, mine.holdings[1].zero.add], [true, ['Top up', 'Bottom up'], 'In the soft jaws you have for it', null]);
  // no room for the bars: it says so, and stays as it was
  const small = five({ vise: { open: 2.7 } });
  assert.deepEqual([small.ok, small.holdings.length], [true, 2]);
  assert.match(small.holdings[1].how.words, /In soft jaws with its own shape: .*\. They are not cut in this program: the bars with it take .* and the vise opens 2\.7 in/);
  assert.equal(makeNeeded(FIVE, { tools: TOOLS, material: 'aluminum', few: false, block: around(FIVE) }).holdings.length, 3);
});

test('jaws that no cutter here can cut: it says so, and the plan still goes from the worker to the page', () => {
  const w = five({ tools: TOOLS.filter((t) => ![1, 3].includes(t.tool)) });
  assert.match(w.holdings[1].how.words, /They are not cut in this program: they can't be cut here/);
  assert.doesNotThrow(() => structuredClone(w));
});

test('in the view: the bars are cut, the piece comes down into them, and what is looked at of the part is the part', () => {
  const w = five(), whole = JSON.parse(JSON.stringify(keptWhole(w).whole)), p = program(w), stations = stationsOf(p, whole), [top, jaws, last] = stations;
  assert.equal(stations.length, 3);
  assert.equal(jaws.before.length, 1);
  assert.equal(jaws.before[0].tool.diameter, jaws.h.shape.gap);
  assert.deepEqual(last.before.map((b) => b.h.n), [1], 'the cuts of the jaws are none of the piece\'s');
  assert.deepEqual(last.off.map((v) => Math.abs(v) < 1e-9), [true, true, true]);
  assert.ok(jaws.turn.rows[2][2] < -0.99 && last.turn.rows[2][2] === 1);
  assert.equal(underneath(stations, 0).h.n, 3);
  assert.deepEqual([isSwap(top, jaws), isSwap(jaws, last)], [true, true]);
  assert.equal(swapPose(jaws, last, 0.3).pose.shift[2], 0, 'the jaws stay where they are');
  assert.deepEqual([swapPose(top, jaws, 0.4).k, swapPose(jaws, last, 0.6).k, swapPose(jaws, last, 0.6).pose.shift[2] > 0.3, swapPose(jaws, last, 1).pose.shift[2]], [0, 1, true, 0]);
  const vises = visesOf(stations), tones = (k, open) => vises(k, open).map((b) => b.tone);
  assert.ok(tones(1).filter((t) => t === 'jaw').length === 2 && !tones(1).includes('parallel') && !tones(1).includes('bars'));
  assert.ok(tones(2).includes('bars') && tones(2).filter((t) => t === 'jaw').length === 2);
  const bars = vises(2).find((b) => b.tone === 'bars');
  assert.ok(bars.mesh.length > 1000 && bars.lo.every((v, a) => v < bars.hi[a]));
  assert.ok(roomOf(stations, vises, 2).every((b) => b.min.every((v, a) => Number.isFinite(v) && v < b.max[a] + 1e-9)));
  assert.equal(showLine({ total: 1, ends: [], segments: [] }, []).marks.length, 0);
  assert.match(turnWords(last, jaws), /^Open the vise only a little/);
  // the check: nothing runs into the vise, and all of the part is made
  assert.deepEqual(partIn(FIVE, whole).setups.length, 2);
  assert.deepEqual(intoVise(stations, p.result.segments, TOOLS), []);
  assert.equal(leftNow({ res: FIVE, whole, stations, segments: p.result.segments, tools: TOOLS, cuts: w.list.cuts }).words, 'All of it is made');
  // the probe stays over the bars beside the piece, and finds the middle between them empty
  const got = pieceToFind(stations, 2, p.result.segments, TOOLS, partIn(FIVE, whole));
  assert.equal(got.o.boxes.filter((b) => b.what === 'the soft jaws').length, 4);
  const raw = pieceToFind(stations, 1, p.result.segments, TOOLS, partIn(FIVE, whole)).piece, { shape: s } = jaws.h;
  assert.deepEqual([raw.solid((s.along[0] + s.along[1]) / 2, (s.at[0] + s.at[1]) / 2, s.floor), raw.solid((s.along[0] + s.along[1]) / 2, s.at[0] + 0.2, s.floor)], [false, true]);
});

test('on the page: the holding of the jaws among the cuts, the button for who has them, and what the machine waits for', () => {
  const { document } = createPage('<html><body><div id="a"></div></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const whole = JSON.parse(JSON.stringify(keptWhole(five()).whole)), asked = [], old = [], box = el('div');
  const holds = createHolds(box, { el, whole: () => whole, hold: () => null, make: (h) => asked.push(h), busy: () => false, go() {}, minutes: (m) => `${m}`, vise: () => cleanVise({}), tellVise() {}, runs: () => true, jaws: (h) => old.push(h) });
  const of = (n) => holds.heading(n).at(-1), buttons = (n) => of(n).querySelectorAll('button').map((b) => b.textContent);
  assert.match(of(2).textContent, /Soft jaws for bottom up.*Two aluminum bars in the vise.*Get ready two aluminum bars, each/);
  assert.ok(buttons(2).includes('I have these jaws already') && !buttons(2).includes('Leave this holding out'));
  assert.ok(!buttons(3).includes('Make the soft jaws'), 'they are in the program');
  of(2).querySelectorAll('button').find((b) => /already/.test(b.textContent)).click();
  assert.deepEqual(asked, [{ without: ['J-Z'] }]);
  const back = createHolds(box, { el, whole: () => whole, hold: () => ({ without: ['J-Z'] }), make: (h) => asked.push(h), busy: () => false }).leftOut((f) => f);
  assert.match(back[0].textContent, /Its soft jaws are not cut: you have them.*Cut them here/);
  const turn = el('div');
  renderTurn(turn, { k: 1, goes: true, h: whole.holdings[1], t: { n: 2, of: 3, words: 'Soft jaws' } }, { el, end() {} });
  assert.match(turn.textContent, /Stand the two aluminum bars.*Their zero is set already.*touch that zero off by hand/);
});
