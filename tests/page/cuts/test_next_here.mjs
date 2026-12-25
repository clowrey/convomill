// A press on the part in the view (page/cuts/next_here.js, part_feature.js, next_pick.js): what it is, the panel with what can be changed, the marks, and that the list says the
// same; with the real planner behind it. node --test test_next_here.mjs
import { fileNamed } from '../../helpers/where.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cutsPage, can, closeAll, PART } from '../../helpers/cuts_page.mjs';
import { featureOf, featureWords, sizesOf, specAt, marksOf, leftOutAt, alikeOf } from '../../../planner/read-program/part_feature.js';
import { nearestMove, placesIn, cutAt } from '../../../planner/read-program/next_pick.js';
import { jobOf, tryTools } from '../../../planner/other-ways/part_try.js';
import { specSizes, scriptSizes } from '../../../page/part/part_sizes.js';
import { at, back } from '../../../planner/read-program/whole_view.js';
import { movesOf } from '../../helpers/moves_of.mjs';

const opt = { skip: !can && 'needs a newer node' }, S = new URL('../../../', import.meta.url).href;
const TABLE = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [25, 0.201, '[DRILL 118] #7'], [26, 0.25, '1/4-20 tap'], [31, 0.234, '[DRILL 118] 15/64']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const say = (v) => String(+v.toFixed(3));
after(closeAll);
/** as next_stage.js tells of a press, for a program of one holding */
const place = (page, p, more = {}) => ({ p, h: null, bounds: page.part.own.bounds, places: [{ h: null, p }], seen: true, raw: false, x: 100, y: 80, ...more });
const indexOf = (page, key) => page.part.cuts.cuts.findIndex((c) => c.key === key) + 1;
const panel = (page) => page.$('here'), but = (page, text) => panel(page).querySelectorAll('button').find((b) => text.test(b.textContent));
const open = (page, key, p = [0, 0, 0]) => page.here.press(indexOf(page, key), place(page, p));

test('what it is, in words', opt, async () => {
  const page = await cutsPage({ name: 'pockets', tools: TABLE, here: true, cam: { partial: true } }), box = page.part.own.bounds, words = (key) => featureWords(featureOf(page.cuts.touched.rows, key, page.part.cuts.holes), box, say);
  assert.equal(words('bore 0.266'), 'Hole 0.266, right through');
  assert.equal(words('drill 0.201'), 'Hole with thread 1/4-20, ' + words('tap 1/4-20').split(', ')[1]);          // whichever of its cuts was found
  assert.equal(words('walls 1.500 1.500 0.400'), 'Pocket 2.000 × 2.000, 0.4 deep');
  assert.equal(words('pocket 6.900 1.500 1.000'), 'Window 1.000 × 2.000, right through');
  assert.equal(words('pocket 2.000 4.000 0.300'), 'Slot 2.500 × 0.400, 0.3 deep');
  const tapped = featureOf(page.cuts.touched.rows, 'tap 1/4-20', page.part.cuts.holes);
  assert.deepEqual(tapped.cuts.map((c) => c.key), ['drill 0.201', 'tap 1/4-20']);
});

test('the panel opens where it was pressed; list and panel say the same, and what waits has a mark', opt, async () => {
  const page = await cutsPage({ name: 'pockets', tools: TABLE, here: true, cam: { partial: true } });
  assert.equal(open(page, 'pocket 1.500 1.500 0.400', [1.5, 1.5, -0.4]), true);
  assert.equal(panel(page).hidden, false);
  assert.match(panel(page).textContent, /^Pocket 2\.000 × 2\.000, 0\.4 deep/);
  // the tools stand in the panel, once: not in the list as well
  assert.equal(page.$('cuts').querySelectorAll('.way').length, 0);
  const ways = panel(page).querySelectorAll('.way');
  assert.ok(ways.length > 1);
  assert.deepEqual(page.marks, []);
  const other = ways.find((b) => /^T5 /.test(b.querySelector('b').textContent));
  other.click();
  assert.equal(page.cuts.choices().cam.over['pocket 1.500 1.500 0.400'].tool, 5);
  assert.match(page.row(indexOf(page, 'pocket 1.500 1.500 0.400') - 1).textContent, /T5 3\/8 end mill/);
  assert.equal(page.marks.length, 1);
  assert.deepEqual(page.marks[0].lines, [indexOf(page, 'pocket 1.500 1.500 0.400')]);
  // no last cut along its walls
  but(page, /^None$/).click();
  assert.equal(page.cuts.choices().cam.over['walls 1.500 1.500 0.400'].skip, true);
  assert.equal(page.marks.length, 2);
  assert.match(page.row(indexOf(page, 'walls 1.500 1.500 0.400') - 1).textContent, /Left out/);
  but(page, /^Leave it as it was$/).click();
  assert.equal(page.cuts.choices(), null);
  assert.deepEqual(page.marks, []);
  // the list's own row takes over when it is pressed
  page.press('pocket 1.500 1.500 0.400');
  assert.equal(panel(page).hidden, true);
  assert.ok(page.$('cuts').querySelectorAll('.way').length > 1);
});

test('what each tool means is worked out for the panel, and "Make it with the changes" makes it', opt, async () => {
  const page = await cutsPage({ name: 'pockets', tools: TABLE, here: true, cam: { partial: true }, options: (c) => (c.key === 'bore 0.266' ? [2, 3] : c.options) });
  open(page, 'bore 0.266', [7, 4, -0.5]);
  const line = () => panel(page).querySelectorAll('.way').find((b) => /^T3 /.test(b.querySelector('b').textContent));
  await page.wait(() => line() && !/^[…\u00a0]?$/.test(line().querySelector('em').textContent));
  assert.match(line().querySelector('em').textContent, /longer|saves|as quick|tool change/i);
  line().click();
  but(page, /^Make it with the changes$/).click();
  await page.wait(() => page.program.version === 2);
  await page.loading;
  assert.equal(page.part.cuts.cuts.find((c) => c.key === 'bore 0.266').tool, 3);
  assert.equal(panel(page).hidden, true);
  assert.deepEqual(page.marks, []);
});

test('a hole gets a thread in the panel, and one that was left out is found again', opt, async () => {
  const page = await cutsPage({ name: 'flange', tools: TABLE, here: true, cam: { partial: true } });
  open(page, 'bore 0.266', [1, 1, -0.5]);
  assert.match(panel(page).textContent, /^4 holes 0\.266, right through/);
  assert.match(panel(page).textContent, /The 4 of them are one cut/);
  const q = panel(page).querySelector('select');
  assert.match(q.textContent, /5\/16-24 with a tap/);
  q.value = '5/16-24|machine_tap';
  q.onchange();
  assert.match(page.cuts.choices().script(page.part.script), /^thread_holes\("5\/16-24", 0\.266, method="machine_tap"\)$/m);
  assert.ok(page.marks.length >= 1);
  but(page, /^Leave it as it was$/).click();
  but(page, /^Leave it out$/).click();
  but(page, /^Make it with the changes$/).click();
  await page.wait(() => page.program.version === 2);
  await page.loading;
  const row = page.part.cuts.cuts.find((c) => c.key === 'bore 0.266');
  assert.equal(row.skip, true);
  assert.equal(row.at.length, 4);
  // nothing cuts it now, but it is known what would
  assert.equal(page.here.press(0, place(page, [row.at[0][0] + 0.133, row.at[0][1], -0.5])), true);
  assert.match(panel(page).textContent, /^4 holes 0\.266/);
  but(page, /^Cut it again$/).click();
  assert.ok(!page.cuts.choices().cam.over['bore 0.266'].skip);
  assert.deepEqual(page.marks[0].at.length, 4);
});

test('a place that nothing cuts, one that can\'t be told, and one beside the part', opt, async () => {
  const page = await cutsPage({ name: 'pockets', tools: TABLE, here: true, cam: { partial: true } });
  assert.equal(page.here.press(0, place(page, [4, 0, -0.5], { raw: true })), true);
  assert.match(panel(page).textContent, /^Nothing is cut here: it stays as the block is\./);
  page.here.press(0, place(page, [4, 0.1, -0.5]));
  assert.match(panel(page).textContent, /can't be told from here/);
  assert.equal(page.here.press(0, null), false);
  assert.equal(panel(page).hidden, true);
});

test('all that are alike, or only this one', opt, async () => {
  // (the same pocket twice)
  const rows = [['pocket 1 1 0.4', 1], ['walls 1 1 0.4', 2], ['pocket 3 1 0.4', 3], ['walls 3 1 0.4', 4], ['pocket 5 1 0.2', 5]].map(([key, i]) => ({ cut: { key, title: `${/^walls/.test(key) ? 'WALLS OF ' : ''}POCKET ${i === 5 ? '2.000 × 2.000' : '1.000 × 1.000'}`, kind: key.split(' ')[0], n: 1, z: -0.4 }, lines: [i] }));
  assert.deepEqual(alikeOf(rows, rows[0].cut), ['pocket 1 1 0.4', 'pocket 3 1 0.4']);
  assert.deepEqual(alikeOf(rows, rows[1].cut), ['walls 1 1 0.4', 'walls 3 1 0.4']);
  const page = await cutsPage({ name: 'pockets', tools: TABLE, here: true, cam: { partial: true } }), keys = ['pocket 1.500 1.500 0.400', 'pocket 4.500 1.500 0.500'];
  for (const c of page.part.cuts.cuts) if (keys.includes(c.key)) c.title = 'POCKET 2.000 × 2.000';          // (two that are called the same)
  open(page, keys[0]);
  panel(page).querySelectorAll('.way').find((b) => /^T5 /.test(b.textContent)).click();
  assert.deepEqual(keys.map((k) => page.cuts.choices().cam.over[k].tool), [5, 5]);
  but(page, /^Leave it as it was$/).click();
  but(page, /^Only this one$/).click();
  panel(page).querySelectorAll('.way').find((b) => /^T5 /.test(b.textContent)).click();
  assert.deepEqual(Object.keys(page.cuts.choices().cam.over), [keys[0]]);
});

test('what a tool means for several cuts at once is what comes of it', { timeout: 60000 }, () => {
  const part = PART('pockets'), o = { tools: TABLE, material: 'aluminum', out: 'ngc', partial: true, machine: { rapid: 100, accel: 10, change: 2 } }, keys = ['pocket 1.500 1.500 0.400', 'pocket 4.500 1.500 0.500'], now = jobOf(part, o), [r] = tryTools(part, { ...o, now }, keys, [5]);
  const both = jobOf(part, { ...o, over: Object.fromEntries(keys.map((k) => [k, { tool: 5, rpm: 0, feed: 0 }])) });
  assert.ok(Math.abs(r.total - (both.minutes - now.minutes + 2 * (both.changes - now.changes))) < 1e-9);
  assert.deepEqual(keys.map((k) => both.cuts[k]), [5, 5]);
});

test('its size, where the part has it as a number', opt, async () => {
  const page = await cutsPage({ name: 'flange', tools: TABLE, here: true, cam: { partial: true }, script: 'units("inch")\nbolt = 0.266  # Bolt holes, diameter\nthick = 0.266  # Thickness\npart = step()\nsetup("top")\n' });
  open(page, 'bore 0.266', [1, 1, -0.5]);
  const fields = panel(page).querySelectorAll('input');
  assert.deepEqual(fields.map((q) => q.getAttribute('aria-label')), ['Bolt holes, diameter']);          // not the thickness, which happens to be as big
  fields[0].value = '0.281';
  fields[0].onchange();
  assert.equal(page.sizes.cells.find((c) => c.id === 'bolt').now, '0.281');          // the field of Sizes
  assert.equal(page.marks.length, 1);
  assert.deepEqual(page.marks[0].at, [[1, 1, -0.5]]);
  but(page, /^Leave it as it was$/).click();
  assert.equal(page.sizes.typed, false);
  assert.deepEqual(page.marks, []);
  // a radius counts by its double, a slot by its width and its depth
  const f = { type: 'hole', main: { key: 'bore 1.375', title: 'BORE 1.375', kind: 'bore' }, cuts: [{ z: -0.5 }], hole: { d: 1.375, thread: '' } }, cells = (script) => scriptSizes(script).flatMap((g) => g.rows.flatMap((r) => r.cells.map((c) => ({ ...c, label: r.label, title: g.title }))));
  assert.deepEqual(sizesOf(cells('r = 0.6875  # Bore, radius\nbore = 1 3/8\nd = 1.375  # Bearing bore\n'), f, null, 1).map((c) => c.id), ['r', 'd']);
  assert.deepEqual(sizesOf(cells('w = 0.4  # Slot width\ndeep = 0.3  # Slot depth\nl = 4  # Length\n'), { type: 'pocket', main: { title: 'SLOT 2.5 × 0.4', size: [2.5, 0.4] }, cuts: [{ z: -0.3 }] }, { min: [0, 0, -1], max: [8, 5, 0] }, 1).map((c) => c.id), ['w', 'deep']);
});

test('a list of features: the one that is there, with its numbers', () => {
  const spec = { units: 'inch', origin: 'corner', stock: { x: 4, y: 3, z: 0.5 }, features: [{ type: 'pocket', center: [2, 1.5], size: [2, 1], depth: 0.25 }, { type: 'hole', at: [[2, 1.5]], dia: 0.5, depth: 'through' }, { type: 'bolt_circle', center: [2, 1.5], circle_dia: 2.4, count: 4, dia: 0.25, start_angle: 45 }, { type: 'slot', from: [0.5, 0.5], to: [1.5, 0.5], width: 0.25, depth: 0.1 }] };
  assert.equal(specAt(spec, [2.24, 1.5, -0.4], 1), 1);           // the hole in the pocket, not the pocket
  assert.equal(specAt(spec, [2.7, 1.5, -0.25], 1), 0);
  assert.equal(specAt(spec, [2 + 1.2 * Math.SQRT1_2, 1.5 + 1.2 * Math.SQRT1_2, -0.1], 1), 2);
  assert.equal(specAt(spec, [2, 0.4, 0], 1), -1);
  assert.equal(specAt(spec, [1, 0.6, -0.1], 1), 3);
  assert.equal(specAt({ ...spec, units: 'mm', stock: { x: 101.6, y: 76.2, z: 12 }, features: [{ type: 'hole', at: [[50.8, 38.1]], dia: 12 }] }, [2, 1.5, 0], 25.4), 0);
  assert.ok(specSizes(spec).length);
});

test('which cut made it: with a ball, with a pointed cutter, and in another holding', () => {
  const m = (tool, start, end, line) => ({ tool, start, end, type: 'cut', line }), table = { 1: 0.5, 2: 0.5, 3: 0.5 }, profiles = { 2: { shape: 'ball' }, 3: { shape: 'chamfer', tip_angle: 90, tip_dia: 0 } };
  const ball = [m(2, [0, 0, -0.25], [3, 0, -0.25], 1)], edge = [m(3, [0, 0, -0.2], [3, 0, -0.2], 1)];
  assert.equal(nearestMove([1, 0.25 * Math.sin(1), -0.25 * Math.cos(1)], ball, table, profiles).i, 0);          // on its round side
  assert.equal(nearestMove([1, 0.25, -0.24], ball, table, profiles).i, -1);          // a flat one would have been there
  assert.equal(nearestMove([1, 0.1, -0.1], edge, table, profiles).i, 0);
  assert.equal(nearestMove([1, 0.1, -0.18], edge, table, profiles).i, -1);
  // two holdings: the second looks at the piece turned over about X, and a hole that the first drilled is seen from there
  const over = { rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 2, -1] }, a = { n: 1 }, b = { n: 2 }, segs = [m(1, [1, 0.5, 0.1], [1, 0.5, -1.1], 7), m(1, [3, 1, 0.1], [3, 1, -0.3], 9)];
  const stations = [{ k: 0, h: a, from: 0, to: 1, before: [] }, { k: 1, h: b, from: 1, to: 2, before: [{ h: a, from: 0, to: 1, ...over }] }], turn = { at, back };
  const from2 = cutAt(placesIn(stations, 1, [1.25, 1.5, -0.4], turn), segs, table, {});
  assert.deepEqual([from2.line, from2.q.h.n, from2.q.p.map((v) => +v.toFixed(6))], [7, 1, [1.25, 0.5, -0.6]]);
  const from1 = cutAt(placesIn(stations, 0, at(over, [3.25, 1, -0.2]), turn), segs, table, {});
  assert.deepEqual([from1.line, from1.q.h.n], [9, 2]);
  assert.equal(cutAt(placesIn(stations, 0, [2, 1, 0], turn), segs, table, {}), null);
});

test('in a real part with three holdings a hole is found from each of them', { ...opt, timeout: 60000 }, async () => {
  const { makeWhole } = await import('../../../planner/sides/part_whole.js'), { keptWhole } = await import('../../../planner/sides/part_whole_text.js'), { stationsOf, holdingsIn } = await import('../../../planner/read-program/whole_view.js'), { programSteps } = await import('../../../planner/read-program/next_steps.js'), { linesByHolding } = await import(`${S}page/part/next_whole.js`), { linesOfCuts } = await import('../../../planner/read-program/part_cuts.js');
  const { part, options } = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url), 'utf8')).under_and_front, w = makeWhole(part, { ...options, tools: [...TABLE, { tool: 28, diameter: 0.25, comment: '[DRILL 118] 1/4' }, { tool: 23, diameter: 0.257, comment: '[DRILL 118] F' }], partial: true }), segments = movesOf(w.program), table = Object.fromEntries(TABLE.map((t) => [t.tool, t.diameter]).concat([[28, 0.25], [23, 0.257]]));
  const stations = stationsOf({ gcode: w.program, result: { segments } }, keptWhole(w).whole), lines = linesByHolding(w.list.cuts, programSteps({ gcode: w.program, tool_changes: w.program.split('\n').flatMap((l, i) => { const m = /^T(\d+) M6/.exec(l); return m ? [[i + 1, Number(m[1])]] : []; }) }), holdingsIn(w.program), linesOfCuts), rows = w.list.cuts.map((cut, i) => ({ cut, lines: lines[i] }));
  assert.equal(stations.length, 3);
  let looked = 0;
  for (const [i, { cut }] of rows.entries()) {
    if (!/^(drill|bore|plunge)$/.test(cut.kind)) continue;
    const s = stations.find((q) => q.h.n === cut.holding), size = Number(cut.key.split(' ').pop()), d = marksOf(segments.filter((q) => lines[i].includes(q.line)), true);
    assert.equal(d.length, cut.n, cut.key);
    const p = [d[0][0] + size / 2, d[0][1], (Math.min(d[0][2], s.h.box.max[2]) + cut.z) / 2];
    for (const q of placesIn(stations, s.k, p, { at, back })) {
      const got = cutAt(placesIn(stations, q.k, q.p, { at, back }), segments, table, {}), r = got && rows.find((x) => x.lines.includes(got.line));
      assert.ok(r, `${cut.key} from holding ${q.h.n}`);
      assert.ok(featureOf(rows, r.cut.key, w.list.holes).cuts.some((c) => c.key === cut.key), `${cut.key} from holding ${q.h.n}: ${r.cut.key}`);
      looked += 1;
    }
  }
  assert.ok(looked >= 6, `${looked}`);
});

test('where the marks go, and what is left out', () => {
  const g = (type, start, end) => ({ type, start, end }), holes = [g('rapid', [0, 0, 1], [1, 1, 1]), g('rapid', [1, 1, 1], [1, 1, 0.1]), g('cut', [1, 1, 0.1], [1, 1, -0.5]), g('rapid', [1, 1, -0.5], [1, 1, 0.1]), g('rapid', [1, 1, 0.1], [3, 1, 0.1]), g('cut', [3, 1, 0.1], [3, 1, -0.5])];
  assert.deepEqual(marksOf(holes, true), [[1, 1, 0.1], [3, 1, 0.1]]);
  assert.equal(marksOf(holes, false).length, 1);
  assert.deepEqual(marksOf([], true), []);
  const rows = [{ cut: { key: 'drill 0.266', kind: 'drill', skip: true, z: -0.8, at: [[1, 1], [3, 1]] } }, { cut: { key: '-Z pocket 2.000 1.000 0.200', kind: 'pocket', skip: true, z: -0.2, at: [[1, 0.5]], size: [2, 1], holding: 2 } }], spot = (p, h = null) => leftOutAt(rows, [{ p, h }]);
  assert.equal(spot([3.133, 1, -0.3]), 'drill 0.266');
  assert.equal(spot([2, 1, -0.2], { n: 2 }), '-Z pocket 2.000 1.000 0.200');
  assert.equal(spot([2, 1, -0.2], { n: 1 }), '');
  assert.equal(spot([5, 1, -0.3]), '');
});

test('on a phone it lies over the buttons at the bottom, else where it was pressed', opt, async () => {
  const page = await cutsPage({ name: 'flange', tools: TABLE, here: true, phone: true, cam: { partial: true } }), home = panel(page).parentElement;
  open(page, 'bore 0.266', [1, 1, -0.5]);
  assert.equal(panel(page).parentElement, page.document.body);
  assert.equal(panel(page).style.bottom, '120px');
  page.phone = false;
  open(page, 'bore 0.266', [1, 1, -0.5]);
  assert.equal(panel(page).parentElement, home);
  assert.equal(panel(page).style.bottom, '');
});

test('the panel is on the page, over the view, and at the bottom on a phone', () => {
  const read = (n) => fs.readFileSync(fileNamed(n), 'utf8'), html = read('page.html'), css = read('next_here.css');
  assert.ok(html.indexOf('id="here"') > html.indexOf('id="stage"') && html.indexOf('id="here"') < html.indexOf('id="sheet"'));
  assert.match(html, /next_here\.css/);
  assert.match(css, /@media \(max-width: 760px\) \{ #here \{ position: fixed;[^}]*bottom: 0/);
});
