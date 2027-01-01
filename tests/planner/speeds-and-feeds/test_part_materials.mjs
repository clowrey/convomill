// The table of materials (planner/speeds-and-feeds/part_materials.js): complete, no faster than the sources say, and what each needs is done and said.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MATERIALS, CARBIDE, LIGHT, DENSE, ROUGH, EVERYDAY, labelOf, wordOf, needOf, materialNotes, materialOf } from '../../../planner/speeds-and-feeds/part_materials.js';
import * as cam from '../../../planner/part_cam.js';
import { makeProgram } from '../../../planner/part_make.js';
import { materialPick } from '../../../page/part/next_material.js';
import { createPage } from '../../helpers/fake_page.mjs';

const ALL = Object.keys(MATERIALS), NEW = ALL.filter((k) => !EVERYDAY.includes(k));
const PART = { edges: [], ...JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_outline.json', import.meta.url), 'utf8')) };
const TOOLS = (words) => [...[[1, 0.125, '1/8'], [3, 0.25, '1/4'], [5, 0.375, '3/8'], [7, 0.5, '1/2']].map(([tool, diameter, n]) => ({ tool, diameter, comment: `${n} ${words} end mill` })),
  { tool: 22, diameter: 0.5, comment: '[CHAMFER 90] spot drill' }, { tool: 14, diameter: 0.201, comment: '[DRILL 118] #7 drill' }, { tool: 15, diameter: 0.25, comment: '[DRILL 118] 1/4 drill' }];
const made = new Map(), make = (...a) => { const k = JSON.stringify(a.length > 1 ? a : [...a, 'HSS']); if (!made.has(k)) made.set(k, plan(...a)); return made.get(k); };           // (planned once each)
const plan = (material, words = 'HSS', more = {}) => makeProgram(PART, { tools: TOOLS(words), material, maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, partial: true, few: false, name: 'P', ...more });

test('each material has all of its numbers, a word for it, and a line that says what it needs', () => {
  for (const list of [CARBIDE, LIGHT, DENSE, ROUGH]) assert.deepEqual(Object.keys(list).sort(), [...ALL].sort());
  for (const k of ALL) {
    assert.match(k, /^[a-z]{1,20}$/);                        // (a key in the run log and in the speeds of one's own)
    assert.deepEqual(Object.keys(MATERIALS[k]).filter((q) => !['dry', 'flood'].includes(q)).sort(), Object.keys(MATERIALS.steel).sort(), k);
    assert.ok(labelOf(k) && wordOf(k) && labelOf(k).length < 40);
    assert.equal(!!needOf(k), NEW.includes(k), k);
    assert.ok(needOf(k).length < 135, k);
  }
  assert.equal(new Set(ALL.map((k) => MATERIALS[k].name)).size, ALL.length);
  assert.equal(cam.MATERIALS, MATERIALS);                   // whoever imports them from part_cam.js gets the same
  assert.equal(cam.materialOf, materialOf);
});

// (but for how steep a way down may be, the sixth one: 0.05 in the soft ones and 0.03 in steel until January 2027)
test('the numbers of the five that were there first are what they were', () => {
  assert.deepEqual(ALL.slice(0, 5).map((k) => [k, ...Object.values(MATERIALS[k]), ...Object.values(CARBIDE[k]), ...Object.values(LIGHT[k])].join(' ')), [
    'aluminum ALUMINUM 200 300 50 0.018 0.008 0.07 0.5 0.4 2 4 400 800 0.01 0.006 0.2 0.5 1', 'brass BRASS 150 200 50 0.016 0.007 0.07 0.5 0.4 2 2.5 250 500 0.009 0.005 0.18 0.5 1.2',
    'steel MILD STEEL 80 80 25 0.012 0.005 0.04 0.25 0.35 3 1.2 180 350 0.006 0.004 0.12 0.35 1.25', 'stainless STAINLESS 45 50 12 0.01 0.004 0.02 0.2 0.3 3 0.9 100 200 0.005 0.0035 0.1 0.28 1.2',
    'plastic PLASTIC 200 300 50 0.016 0.01 0.07 0.75 0.45 1 10 300 800 0.012 0.008 0.25 0.75 1']);
});

// the middle of what the sources give, README "Materials and their speeds": [HSS milling, HSS drilling, carbide milling, carbide drilling, tapping], ft/min. Nothing here may be over it
const MIDDLE = { alloy: [75, 57, 340, 175, 32], prehard: [50, 38, 275, 120, 20], toolsteel: [55, 45, 200, 125, 20], iron: [75, 65, 350, 300, 45], bronze: [125, 85, 275, 250, 80], copper: [150, 150, 250, 250, 60], titanium: [35, 25, 150, 65, 20],
  acrylic: [500, 150, 1000, 400, 60], wood: [450, 400, 1500, 800, 60], board: [800, 400, 1300, 800, 60], composite: [150, 70, 300, 300, 40] };
test('the new ones are no faster than the middle of the sources, and never faster than an easier metal', () => {
  assert.deepEqual(Object.keys(MIDDLE), NEW);
  for (const [k, [mill, drill, hardMill, hardDrill, tap]] of Object.entries(MIDDLE)) {
    const m = MATERIALS[k], c = CARBIDE[k];
    assert.ok(m.mill <= mill && m.drill <= drill && c.mill <= hardMill && c.drill <= hardDrill && m.tap <= tap, k);
    assert.ok(m.power <= (k === 'iron' ? 1.4 : 1) || m.power >= 5, k);
    assert.ok(c.most <= 0.008 && m.tap <= m.drill && (LIGHT[k].quick * c.mill <= hardMill), k);
  }
  for (const by of [(k) => MATERIALS[k].mill, (k) => MATERIALS[k].drill, (k) => MATERIALS[k].tap, (k) => MATERIALS[k].tooth, (k) => MATERIALS[k].deep, (k) => CARBIDE[k].mill, (k) => CARBIDE[k].drill, (k) => LIGHT[k].push]) {
    assert.ok(by('steel') > by('alloy') && by('alloy') > by('prehard') && by('prehard') >= by('toolsteel') && by('toolsteel') > by('titanium'));
  }
});

// for the metals that break tools: the most that two other sources give, a tool maker's sheet for uncoated general-purpose end mills and a school's table, whichever is
// higher: [ft/min, thousandths of an inch a tooth at 1/8, 1/4 and 1/2 in], high-speed steel first. The chip of quick roughing is thinner than the feed a tooth
const MOST = { toolsteel: [[75, 1, 1.5, 2.5], [225, 1, 1, 2]], prehard: [[75, 1, 1.5, 2.5], [175, 1, 1, 2]], alloy: [[100, 1, 1.5, 2.5], [250, 1.5, 1.5, 2.5]], iron: [[100, 1, 2, 3.5], [350, 1.5, 2, 4]], titanium: [[70, 1, 1.5, 2.5], [300, 1.5, 1.5, 2.5]] };
test('tool steel, titanium and cast iron at 1/8, 1/4 and 1/2 in: no more than two other sources give', () => {
  for (const [k, both] of Object.entries(MOST)) both.forEach(([sfm, ...bites], hard) => [[0.125, '1/8'], [0.25, '1/4'], [0.5, '1/2']].forEach(([d, n], i) => {
    const say = `${k} ${hard ? 'carbide' : 'HSS'} ${n}`, tool = { tool: 1, diameter: d, comment: `${n} end mill, 4 flute, ${hard ? 'carbide' : 'HSS'}`, profile: { shape: 'flat', flutes: 4 } };
    const { rpm, tooth } = cam.speedsOf(MATERIALS[k], 'mill', d, tool, 3750, { hp: 5, full: 3750, low: 420 });
    assert.ok(Math.PI * d * rpm / 12 <= 1.03 * sfm, `${say}: ${rpm} rpm`);
    assert.ok(1000 * tooth <= 1.03 * bites[i] && tooth >= 0.0003, `${say}: ${1000 * tooth} thousandths a tooth`);
  }));
});

test('names: too slow is no harm, too fast is', () => {
  const is = { alloy: ['4130', '8620', '6150 steel', '4140 annealed', 'annealed 4340 steel', 'chromoly', 'steel 1.7035', '1095'], prehard: ['4140', '4140 PH', '4340', 'P20', 'pre-hardened steel', '4140 28-32 HRC', '42CrMo4'], toolsteel: ['O1', 'A2 steel', 'D2', 'H13', '1.2080 tool steel', 'tool steel'],
    iron: ['cast iron', 'grey iron', 'GG25', 'ductile'], bronze: ['bronze', 'aluminum bronze', 'C932', 'C95400'], copper: ['copper', 'C110', 'C101'], titanium: ['titanium', 'Ti-6Al-4V', 'Ti 6-4'], acrylic: ['acrylic', 'PMMA'], wood: ['oak', 'plywood', 'MDF', 'hardwood'],
    board: ['tooling board', 'modeling board', 'polyurethane foam'], composite: ['G10', 'G-10', 'FR4', 'carbon fibre', 'carbon plate', 'phenolic'], stainless: ['304 steel', '17-4 PH'], steel: ['carbon steel plate', '1045'] };
  for (const [k, names] of Object.entries(is)) for (const n of names) assert.equal(materialOf(n), k, n);
  for (const n of ['inconel', 'hardened D2', 'D2 60 HRC', 'AR400 steel', 'magnesium', 'beryllium copper']) assert.equal(materialOf(n), null, n);
});

test('programs: what is cut dry has no coolant in it, and no cut is over what the tool, the spindle or its speed can take', () => {
  for (const k of ['steel', ...NEW]) for (const words of ['HSS', 'carbide']) {
    const r = make(k, words), m = MATERIALS[k], fast = words === 'carbide' ? CARBIDE[k] : m, say = `${k} ${words}`;
    assert.ok(r.ok, `${say}: ${r.errors.join()}`);
    assert.equal(/M8\b/.test(r.program), !m.dry, say);
    for (const c of r.cuts) {
      const t = TOOLS(words).find((q) => q.tool === c.tool), sfm = Math.PI * t.diameter * c.rpm / 12, milled = t.tool < 10;
      assert.ok(sfm <= 1.06 * (milled ? (words === 'carbide' ? LIGHT[k].quick : 1) * fast.mill : m.drill) + 3, `${say} ${c.title}: ${sfm} ft/min`);
      assert.ok(c.rpm <= 3750 && c.feed > 0, say);
    }
  }
  for (const k of ['iron', 'titanium']) assert.equal(/M8\b/.test(make(k, 'HSS', { out: 'dp' }).program), k === 'titanium');
});

test('what it needs is a note of the program, once; the five that were there first have none', () => {
  for (const k of ALL) {
    const w = make(k).warnings, got = w.filter((q) => needOf(k) && q.toLowerCase().includes(needOf(k).toLowerCase()));
    assert.equal(got.length, NEW.includes(k) ? 1 : 0, k);
  }
  assert.match(make('iron').warnings[0], /^Cast iron: cut it dry: /);
  assert.match(make('composite').warnings.join('\n'), /T\d.*: high-speed steel, which glass and carbon fibers dull/);
  assert.deepEqual(materialNotes(undefined), []);
  assert.deepEqual(materialNotes('steel', [{ tool: 1, use: 'mill', hss: true }], 'none'), []);
  assert.match(materialNotes('titanium', [], 'none')[1], /Titanium needs flood, and programs here switch no coolant on/);
  assert.equal(materialNotes('titanium', [], '').length, 1);
  assert.equal(materialNotes('composite', [{ tool: 5, use: 'mill', hss: false }]).length, 1);
});

test('the list: the everyday ones, the others behind "More"', () => {
  const { document } = createPage('<html><body></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const got = [], box = materialPick(el, 'steel', (v) => got.push(v)), list = box.querySelector('select'), ids = () => list.querySelectorAll('option').map((o) => o.value), need = box.querySelector('p');
  assert.deepEqual([ids(), list.value, need.hidden], [[...EVERYDAY, 'more'], 'steel', true]);
  list.value = 'more';
  list.fire('change');
  assert.deepEqual([ids().sort(), list.value, got], [[...ALL].sort(), 'steel', []]);
  list.value = 'titanium';
  list.fire('change');
  assert.deepEqual([got, need.hidden, need.textContent], [['titanium'], false, needOf('titanium')]);
  // drawn anew with one of the others: it stands in the short list
  assert.deepEqual(materialPick(el, 'iron', () => {}).querySelectorAll('option').map((o) => o.value), [...EVERYDAY, 'iron', 'more']);
});
