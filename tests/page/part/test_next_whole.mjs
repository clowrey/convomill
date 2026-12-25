// What the page shows of a program for a whole part (page/part/next_whole.js): the ways to hold it, the headings in the list of cuts, the vise, the steps at a turn, the pages of the setup sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole, makeNeeded, movesOfPlan } from '../../../planner/sides/part_whole.js';
import { makeProgram } from '../../../planner/part_make.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { cleanVise, depthsOf } from '../../../planner/holding/part_hold.js';
import { stacked, buildInstances, cutBins, PIECE } from '../../../simulator/metal/stock_hd.js';
import { movesOf } from '../../helpers/moves_of.mjs';
import { sheetHtml } from '../../../page/program/setup_sheet.js';

const S = new URL('../../../', import.meta.url).href;
const W = await import('../../../page/part/next_whole.js'), { linesOfCuts } = await import('../../../planner/read-program/part_cuts.js'), { programSteps } = await import('../../../planner/read-program/next_steps.js'), { holdingsIn } = await import('../../../planner/read-program/whole_view.js');
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'], [28, 0.25, '[DRILL 118] 1/4'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url), 'utf8')), { part, options } = PARTS.under_and_front;
const w = makeWhole(part, { ...options, tools: TOOLS, partial: true }), whole = JSON.parse(JSON.stringify(keptWhole(w).whole));
const { document } = createPage('<html><body><div id="a"></div></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
const box = () => { const d = el('div'); document.body.append(d); return d; };

test('one program for the whole part only where it takes more than one holding', () => {
  const at = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_pockets.json', import.meta.url), 'utf8')), one = { notes: [], ...at, edges: at.edges || [], holding: at.holding || [], threads: at.threads || [] };
  const a = makeNeeded(one, { tools: TOOLS }), b = makeProgram(one, { tools: TOOLS });
  assert.deepEqual([a.program, a.holdings], [b.program, undefined]);
  assert.equal(makeNeeded(part, { ...options, tools: TOOLS }).holdings.length, 3);
  // what one side can't get at the next one does: that is no reason to make nothing
  const c = makeNeeded(PARTS.crossing.part, { ...PARTS.crossing.options, tools: TOOLS });
  assert.deepEqual([c.ok, c.check.done], [true, true]);
  // but what no tool here makes is still said, and made without it only when somebody says so
  const few = TOOLS.filter((t) => t.tool !== 24), d = makeNeeded(part, { ...options, tools: few }), e = makeNeeded(part, { ...options, tools: few, partial: true });
  assert.ok(!d.ok ? d.errors.length && !d.program : d.check.done);
  assert.ok(e.ok);
});
test('while the others are planned the first holding can be looked at', () => {
  const got = [];
  makeWhole(part, { ...options, tools: TOOLS, partial: true, show: true }, (share, words, more) => { if (more) got.push(more.first); });
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].block, { min: w.block.min, max: w.block.max });
  const low = Math.min(...got[0].segments.map((s) => s.end[2]));
  assert.ok(got[0].segments.length > 5 && got[0].segments.every((s) => got[0].tools[s.tool] > 0 && s.end.every(Number.isFinite)) && low < -0.1);
  // round arcs end where they should
  const arc = movesOfPlan([{ tool: { tool: 1, diameter: 0.1 }, at: [{ x: 0, y: 0, start: { x: 1, y: 0, z: 0 }, path: [{ g: 3, x: -1, y: 0, z: -1, cx: 0, cy: 0 }] }] }]);
  assert.deepEqual(arc.at(-1).end, [-1, 0, -1]);
  assert.ok(arc.every((s) => Math.abs(Math.hypot(s.end[0], s.end[1]) - 1) < 1e-9));
});
test('what is kept with the program is small, and says how the holdings lie to each other', () => {
  assert.ok(JSON.stringify(whole).length < 9000);
  assert.equal(JSON.stringify(whole).includes('null,null'), false);
  assert.deepEqual(whole.raw, w.raw);
  assert.ok(whole.holdings.every((h) => h.how.parallels > 0 && Math.abs(h.how.parallels + h.how.grip - h.how.high) < 1e-9));
  assert.ok(whole.holdings.slice(1).every((h) => /\.$/.test(h.say) && /against the stop/.test(h.say)));
  assert.deepEqual(keptWhole({ list: {} }), {});
});
test('the ways to hold it: one is taken, a press on another makes it that way; a holding can be left out and taken in again', () => {
  const asked = [], at = box(), now = { hold: null, vise: null };
  const holds = W.createHolds(at, { el, whole: () => whole, hold: () => now.hold, make: (h) => asked.push(h), busy: () => false, go: (k) => asked.push(k), minutes: (m) => `${Math.round(m)} min`, vise: () => now.vise, tellVise: () => asked.push('vise'), runs: () => true });
  holds.render();
  const ways = at.querySelectorAll('.way-to-hold');
  assert.equal(ways.filter((b) => b.classList.contains('on')).length, 1);
  ways.find((b) => b.classList.contains('on')).click();
  assert.deepEqual(asked, []);
  ways.find((b) => /^Only from its top/.test(b.textContent)).click();
  assert.deepEqual(asked.pop(), { way: 'one', without: [] });
  at.querySelectorAll('button').find((b) => /Say what yours is/.test(b.textContent)).click();
  assert.equal(asked.pop(), 'vise');
  now.vise = { stop: 'left' };
  holds.render();
  assert.doesNotMatch(at.textContent, /assumed/);
  const [turn, second] = holds.heading(2);
  assert.match(turn.textContent, /^Turn (it|the part) over/);
  assert.match(second.textContent, /^2\. In the vise, bottom up.*deep in the jaws, on parallels .* Its zero, G55, follows from the stop\./);
  second.querySelector('.head').click();
  assert.equal(asked.pop(), 1);
  second.querySelectorAll('button').at(-1).click();
  assert.deepEqual(asked.pop(), { without: ['-Z'] });
  assert.equal(holds.heading(1).length, 1);
  assert.ok(!holds.heading(1)[0].querySelectorAll('button').some((b) => /Leave/.test(b.textContent)));
  // the program that is there takes what its time line says, and so do its holdings: not what they were reckoned with, perhaps for another machine
  const timed = box();
  const own = W.createHolds(timed, { el, whole: () => whole, hold: () => null, make() {}, busy: () => false, go() {}, minutes: (m) => `${m.toFixed(1)} min`, takes: (n) => (n ? n + 0.5 : 10.8), vise: () => ({}), tellVise() {}, runs: () => true });
  own.render();
  assert.match(timed.querySelectorAll('.way-to-hold').find((b) => b.classList.contains('on')).textContent, /, 10\.8 min of cutting/);
  assert.match(own.heading(2)[1].textContent, /2:30/);
  // the check of the cut itself found something: the plan's own word does not stand against it
  const said = (doubted) => { const at2 = box(); W.createHolds(at2, { el, whole: () => ({ ...whole, ways: whole.ways.map((q) => ({ ...q, done: true })) }), hold: () => null, make() {}, busy: () => false, go() {}, minutes: String, vise: () => ({}), tellVise() {}, runs: () => true, doubted: () => doubted }).render(); return at2.querySelectorAll('.way-to-hold').find((b) => b.classList.contains('on')).textContent; };
  assert.match(said(true), /of cutting$/);
  assert.match(said(false), /all of it made$/);
  now.hold = { without: ['-Z'] };
  const [out] = holds.leftOut(() => 'Bottom');
  out.querySelector('button').click();
  assert.deepEqual([out.textContent.startsWith('Left out: bottom up'), asked.pop()], [true, { without: [] }]);
});
test('which lines are whose: the same name in two holdings, and a holding made part by part', () => {
  const gcode = '(P)\n(HOLDING 1 OF 2: TOP UP)\n(DRILL 0.25)\nG0 X1\nG1 Z-1\n(HOLDING 2 OF 2: BOTTOM UP, PART 1 OF 2)\nM0\n(DRILL 0.25)\nG0 X2\nG1 Z-2\n(HOLDING 2 OF 2: BOTTOM UP, PART 2 OF 2)\nM0\n(DRILL 0.25)\nG0 X2\nG1 Z-2\nM30\n';
  const sections = programSteps({ gcode, tool_changes: [] }), cuts = [{ title: 'DRILL 0.25', holding: 1 }, { title: 'DRILL 0.25', holding: 2 }], lines = W.linesByHolding(cuts, sections, holdingsIn(gcode), linesOfCuts);
  assert.ok(lines[0].includes(5) && lines[0].every((l) => l < 7));
  assert.ok(lines[1].includes(10) && lines[1].includes(15) && lines[1].every((l) => l > 7));
  // and in a real one every cut is found in its own
  const real = programSteps({ gcode: w.program, tool_changes: w.program.split('\n').flatMap((l, i) => { const m = /^T(\d+) M6/.exec(l); return m ? [[i + 1, Number(m[1])]] : []; }) }), got = W.linesByHolding(w.list.cuts, real, holdingsIn(w.program), linesOfCuts);
  w.list.cuts.forEach((c, i) => { const [q] = w.holdings[c.holding - 1].lines; assert.ok(got[i].length && got[i].every((l) => l > q.stop && l <= q.to), `${c.key}: ${got[i].slice(0, 5)}`); });
});
test('choices for cuts go along when another side comes first', () => {
  const over = { 'drill 1': { tool: 3 }, '-Z pocket 2': { skip: true } }, turned = W.overTurned(over, '+Z', '-Z');
  assert.deepEqual(turned, { '+Z drill 1': { tool: 3 }, 'pocket 2': { skip: true } });
  assert.deepEqual(W.overTurned(turned, '-Z', '+Z'), over);
  assert.equal(W.overTurned(over, '+Z', '+Z'), over);
});
test('the vise: typed once, in fractions; how deep a piece sits follows from the parallels there are', async () => {
  assert.deepEqual([W.lengthsIn('1 1/4, 1.5; 1 5/8'), W.lengthsIn('1 1/4, x'), W.lengthsIn('')], [[1.25, 1.5, 1.625], null, []]);
  assert.deepEqual([1.25, 1.5625, 2, 0.4, 1.3].map((v) => W.saidLength(v, false)), ['1 1/4', '1 9/16', '2', '0.4', '1.3']);
  assert.equal(W.saidLength(1.25, true), '31.75');
  const kept = [], form = W.viseForm({ el, mm: () => false, vise: () => null, save: async (v) => { kept.push(v); return ''; } });
  form.fire('submit');
  await new Promise((r) => { setTimeout(r, 5); });
  assert.deepEqual(kept[0], { stop: 'left', fixed: 'back', open: 6, wide: 6, high: 1.75, parallels: [] });
  const vise = cleanVise({ high: 2, parallels: [1.5, 1.875, 1.8] });
  assert.deepEqual(depthsOf(vise, 1).map((v) => +v.toFixed(3)), [0.2, 0.125]);
  assert.deepEqual(depthsOf(vise, 0.15).map((v) => +v.toFixed(3)), [0.125]);
  assert.deepEqual(depthsOf(cleanVise({ high: 2, parallels: [1] }), 0.3), [0.25]);                  // none of them gives that: it is said how high it would have to be
  assert.equal(W.viseChanged(whole, null), '');
  assert.equal(W.viseChanged(whole, { stop: 'left', fixed: 'back', open: 6, wide: 6, high: 1.75, parallels: [] }), '');
  assert.match(W.viseChanged(whole, { stop: 'right', fixed: 'back', open: 6, wide: 6, high: 1.75 }), /side of its stop/);
  assert.match(W.viseChanged(whole, { stop: 'left', fixed: 'back', open: 6, wide: 6, high: 2 }), /height of its jaws/);
  assert.match(W.viseChanged(whole, { stop: 'left', fixed: 'back', open: 6, wide: 6, high: 1.75, parallels: [1] }), /parallels/);
});
test('other parallels under the piece: Z after the turn counts them', () => {
  // the first holding is 1/4 deep, the others 1/8, with parallels 1/8 higher
  const q = makeWhole(part, { ...options, tools: TOOLS, partial: true, held: { '-Z': { grip: 0.125 } } }), was = w.holdings[1], now = q.holdings[1];
  assert.deepEqual([now.how.grip, now.how.parallels], [0.125, 1.625]);
  assert.ok(Math.abs(now.zero.add[2] - was.zero.add[2] - (was.how.grip - 0.125)) < 1e-9);
  assert.match(now.say, /parallels, now 1\.625 in high/);
});
test('at a turn: what to do, how the zero is found, and the steps before the rest is started', () => {
  const entry = (more) => ({ n: 2, of: 3, words: 'Bottom up', part: 0, parts: 0, stop: 40, change: 50, tool: 3, wcs: 'G55', say: 'TURN THE PART OVER. CLAMP IT.', against: true, zero: 'stop', ...more }), state = { turns: { holdings: [entry({ n: 1, stop: 0 }), entry()], waiting: 1, goes_on: true, next: null } };
  assert.equal(W.turnNow({ turns: null }, whole), null);
  assert.equal(W.turnNow(state, whole, 'next'), null);
  const q = W.turnNow(state, whole), at = box(), asked = [];
  W.renderTurn(at, q, { el, end: (how) => asked.push(how) });
  assert.match(at.textContent, /^Bottom upTurn (it|the part) over.*Push it against the stop.*Holding 2 of 3\. Its zero is set already/);
  at.querySelectorAll('button').forEach((b) => b.click());
  assert.deepEqual(asked, ['probe', 'hand']);
  assert.equal(W.turnSays(W.turnNow(state, null)), 'Turn the part over. Clamp it.');
  W.renderTurn(at, null, { el });
  assert.equal(at.hidden, true);
  // the rest begins there
  const act = (b) => asked.push(b), steps = (zero, ready, more = {}) => W.turnSteps(W.turnNow({ turns: { ...state.turns, waiting: null, next: 1, holdings: [entry({ stop: 0 }), entry({ zero, ...more })] } }, whole, 'next'), { ready, act }), ready = { seat: '', axes: '' };
  let [seat, zero] = steps('open', ready);
  assert.deepEqual([seat.done, zero.done], [false, false]);
  seat.act[1]();
  [seat, zero] = steps('open', ready);
  assert.deepEqual([seat.done, zero.act[0]], [true, 'It sits against the stop']);
  zero.act[1]();
  assert.deepEqual(asked.pop(), { action: 'turn_zero', holding: 1, how: 'stop' });
  // touched off on all three: that counts
  ready.axes = 'XYZ';
  [, zero] = steps('open', ready);
  zero.act[1]();
  assert.deepEqual(asked.pop(), { action: 'turn_zero', holding: 1, how: 'found' });
  assert.equal(steps('found', ready)[1].done, true);
  assert.equal(steps('open', { seat: '', axes: '' }, { against: false })[1].also, undefined);
});
test('before the first start the vise is asked once; made for another one it is made again', () => {
  const step = (vise) => W.viseSteps(whole, { vise: () => vise, keep() {}, again() {} });
  assert.deepEqual(step(null).map((s) => [s.id, s.form]), [['vise', true]]);
  assert.deepEqual(step({ stop: 'left', fixed: 'back', open: 6, wide: 6, high: 1.75, parallels: [] }), []);
  assert.match(step({ stop: 'right', fixed: 'back', open: 6, wide: 6, high: 1.75, parallels: [] })[0].tell, /made for another vise/);
  assert.match(W.firstWords(whole, '3 × 2 × 1 in', 'aluminum'), /^The block, 3 × 2 × 1 in of aluminum, goes into the vise, .*against the stop\.$/);
  assert.match(W.countsOn(whole), /by the stop \(left\).*stands still \(back\)/);
});
test('the setup sheet has a page for each holding', () => {
  const pages = W.pagesOf({ whole, stations: whole.holdings.map((h) => ({ h })), picture: (k) => `data:image/jpeg;base64,${k}`, cuts: w.list.cuts, name: () => 'mill', sentence: (s) => s.toLowerCase(), size: () => '3 × 2 × 1 in' });
  assert.deepEqual(pages.map((p) => p.title), ['1. In the vise, top up', '2. In the vise, bottom up', '3. In the vise, front up']);
  assert.equal(pages.reduce((n, p) => n + p.cuts.length, 0), w.list.cuts.length);
  const html = sheetHtml({ name: 'A', tools: [], notes: [], cuts: [], units: { feed: 'in/min', len: 'in' }, nose: '1 in', pages });
  assert.equal((html.match(/<section class="holding">/g) || []).length, 3);
  assert.match(html, /break-before: page/);
  assert.doesNotMatch(sheetHtml({ name: 'A', tools: [], notes: [], cuts: [], units: { feed: '', len: '' }, nose: '' }), /<section class="holding">/);
});
test('the cuts of several earlier holdings as one set of textures: each bin still leads to its own pieces', () => {
  const segments = movesOf(w.program), third = Math.floor(segments.length / 3), all = [0, 1, 2].map((i) => ({ segments: segments.slice(i * third, (i + 1) * third), bounds: { min: [0, 0, -1], max: [3 + i, 2, 0] }, toolTable: Object.fromEntries(TOOLS.map((t) => [t.tool, t.diameter])), rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shift: [0, 0, i] }));
  const { made, pieces, bins, list } = stacked(all);
  let seen = 0;
  all.forEach((b, k) => {
    const inst = buildInstances(b.segments, b.toolTable, undefined), own = cutBins(inst, inst.count, b.bounds), [row, nx, ny] = made[k].at;
    assert.deepEqual([nx, ny, made[k].size, made[k].shift[2]], [own.nx, own.ny, own.size, k]);
    for (let j = 0; j < ny; j += 3) for (let i = 0; i < nx; i += 3) {
      const a = (j * nx + i) * 4, c = ((row + j) * bins.w + i) * 4;
      assert.equal(bins.data[c + 1], own.data[a + 1]);
      for (let q = 0; q < own.data[a + 1]; q++) {
        const mine = own.list[2 * (own.data[a] + q)], there = list.data[2 * (bins.data[c] + q)], o = (Math.floor(there / 1024) * 4096 + (there % 1024) * 4) * 4;
        assert.deepEqual([...pieces.data.slice(o, o + 3)], [...inst.data.slice(mine * PIECE, mine * PIECE + 3)]);
        seen += 1;
      }
    }
  });
  assert.ok(seen > 50);
});
test('does the block go into this vise: said while it is typed, before anything is planned', () => {
  const vise = { open: 4, wide: 4, high: 1.5, parallels: [0.75, 1] }, now = { size: [3, 2, 1.5], held: '', vise };
  const p = W.viseLine({ el, mm: false, vise: () => now.vise, held: () => now.held, size: () => now.size }), says = (more) => { Object.assign(now, { size: [3, 2, 1.5], held: '', vise }, more); p.update(); return [p.hidden, p.className, p.textContent]; };
  assert.equal(says({})[0], true);
  assert.match(says({ size: [7, 5, 1] })[2], /^The block is 5 in wide at least and your vise opens 4 in: hold it with clamps/);
  assert.equal(says({ size: [7, 5, 1] })[1], 'verdict bad');
  assert.equal(says({ size: [7, 5, 1], held: 'clamps' })[0], true);
  assert.equal(says({ size: [7, 5, 1], vise: null })[0], true);
  assert.match(says({ size: [3, 5, 1.5] })[2], /^It goes in with the jaws closing left to right/);
  assert.match(says({ size: [6, 2, 1.5] })[2], /^2 in of it sticks out of the jaws/);
  // low: 1 in high parallels leave half an inch of it in the jaws
  assert.match(says({ size: [3, 2, 0.75] })[2], /0\.75 in high, and even on your highest parallels it sinks 0\.5 in into the jaws: higher ones are needed, 1\.25 in/);
});
test('what there is to see to stands with its holding, and soft jaws that are named can be made', () => {
  const soft = { ...whole, holdings: whole.holdings.map((h, i) => (i === 1 ? { ...h, how: { kind: 'soft', words: 'In soft jaws with its own shape', notes: [] } } : i ? h : { ...h, how: { ...h.how, notes: ['It is 9 in long'] } })) }, asked = [];
  const holds = W.createHolds(box(), { el, whole: () => soft, hold: () => null, make() {}, busy: () => false, go() {}, minutes: String, vise: () => ({}), tellVise() {}, runs: () => true, jaws: (h) => asked.push(h.face) });
  assert.match(holds.heading(1)[0].textContent, /It is 9 in long\./);
  const make1 = (n) => holds.heading(n).at(-1).querySelectorAll('button').find((b) => /^Make the soft jaws$/.test(b.textContent));
  make1(2).click();
  assert.deepEqual([asked, !!make1(1), !!make1(3)], [['-Z'], false, false]);
  // and the card says that there is something to make before that holding can be done; not of jaws that the program cuts itself
  assert.equal(W.toMake(soft), '. Holding 2 needs soft jaws with the part\'s own shape, which this program does not cut');
  soft.holdings[1].how.no = 'the bars with it take 7.375 in and the vise opens 6 in';
  assert.match(W.toMake(soft), /this program does not cut: the bars with it take 7\.375 in and the vise opens 6 in$/);
  assert.equal(W.toMake(whole), '');
  assert.equal(W.toMake({ holdings: [{ ok: true, n: 1, how: { kind: 'soft', cut: 0.3 } }, { ok: true, n: 2, fixture: true, how: { kind: 'soft' } }] }), '');
});
