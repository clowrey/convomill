// both_units.js, and the forms that turn their numbers over when somebody chooses mm in place of inch: the sizes of a part (next_sizes.js), and what is asked of a part built by hand.
// That the parts themselves stay the same is in tests/planner/test_both_units.py and tests/page/build-by-hand/test_build.py.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createTurning, inOtherUnit, shownIn, turnBeside, turnField, turnedText } from '../../../page/part/both_units.js';
import { KINDS, LENGTHS, asks, inUnits, newForm, newShape } from '../../../page/build-by-hand/build_design.js';
import { cleanCam } from '../../../planner/part_program.js';
import { createPage } from '../../helpers/fake_page.mjs';

test('a number in the other unit is exact in the script and short in its field', () => {
  assert.deepEqual([inOtherUnit(1, 'inch', 'mm'), inOtherUnit(6, 'mm', 'inch'), inOtherUnit(0, 'mm', 'inch'), inOtherUnit(5, 'mm', 'psi'), inOtherUnit(5, 'mm', 'mm')], [25.4, 0.236220472, 0, null, null]);
  for (const [a, b] of [['inch', 'mm'], ['mm', 'inch'], ['bar', 'psi'], ['psi', 'bar']]) for (const v of [0.201, 0.0625, 3, 0.75, 0.004, 47.14, 0.015625, 1000]) assert.equal(inOtherUnit(inOtherUnit(v, a, b), b, a), v, `${v} ${a}`);
  assert.deepEqual([shownIn(0.236220472, 'inch'), shownIn(6.35, 'mm'), shownIn(0.015625, 'inch'), shownIn(0.007874016, 'inch'), shownIn(145.0377, 'psi')], ['0.2362', '6.35', '0.015625', '0.00787', '145']);
});

test('where the text is all there is, it is the shortest one that comes back', () => {
  assert.deepEqual([turnedText(6, 'mm', 'inch'), turnedText(0.25, 'inch', 'mm'), turnedText(0.2362, 'inch', 'mm'), turnedText(1 / 64, 'inch', 'mm'), turnedText(0.397, 'mm', 'inch'), turnedText(-12.7, 'mm', 'inch'), turnedText(0, 'mm', 'inch')], ['0.2362', '6.35', '6', '0.397', '0.015625', '-0.5', '0']);
  const every = (from, to, step, most) => { for (let i = 1; i * step < most; i += 1) { const v = +(i * step).toFixed(6), t = Number(turnedText(v, from, to)), inch = (q, u) => (u === 'mm' ? q / 25.4 : q); assert.ok(Math.abs(inch(t, to) - inch(v, from)) < 5.1e-5, `${v} ${from}: ${t}`); assert.equal(Number(turnedText(t, to, from)), v, `${v} ${from}: ${t}`); } };
  every('mm', 'inch', 0.01, 30);
  every('mm', 'inch', 0.5, 500);
  every('inch', 'mm', 0.001, 8);
  every('inch', 'mm', 1 / 64, 8);
  // and with what was typed kept beside it, the very text
  const was = new Map(), mm = turnField(was, 'a', '1 1/2', 'inch', 'mm');
  assert.deepEqual([mm, turnField(was, 'a', mm, 'mm', 'inch'), turnField(was, 'a', '20', 'mm', 'inch'), turnField(was, 'a', '0.7874', 'inch', 'mm'), turnField(was, 'b', '', 'mm', 'inch'), turnField(was, 'b', 'much', 'mm', 'inch')], ['38.1', '1 1/2', '0.7874', '20', '', 'much']);
  const d = { size: ['4 1/2', '', '1'], grip: 0.25, broken: '0.01' };
  turnBeside(d, 'inch', 'mm');
  assert.deepEqual([d.size, d.grip, d.broken], [['114.3', '', '25.4'], 6.35, '0.254']);
  turnBeside(d, 'mm', 'inch');
  assert.deepEqual([d.size, d.grip, d.broken], [['4 1/2', '', '1'], 0.25, '0.01']);
});

test('a field is found again by what it shows and in which unit: after Undo, too, and the same digits in the other unit are another number', () => {
  const was = new Map(), turn = (text, from, to) => turnField(was, 'a', text, from, to);
  // 254 mm are turned over, that is undone, and 10 is typed: 10 mm, and not the 10 in from before
  assert.deepEqual([turn('254', 'mm', 'inch'), turn('10', 'mm', 'inch'), turn('0.3937', 'inch', 'mm'), turn('10', 'inch', 'mm')], ['10', '0.3937', '10', '254']);
  assert.deepEqual([turn('4 1/2', 'inch', 'mm'), turn('114.3', 'mm', 'inch'), turn('114.3', 'mm', 'inch'), turn('4.5', 'inch', 'mm'), turn('114.3', 'mm', 'inch')], ['114.3', '4 1/2', '4 1/2', '114.3', '4.5']);
  // the same for a part built by hand, a drawn outline with it
  const f = newForm('inch'), kept = new Map(), path = 'M0 0H1.1V0.7H0Z';
  Object.assign(f.plate, { w: '4 1/2', path });
  const mm = inUnits(f, 'mm', kept), undone = structuredClone(mm);
  assert.deepEqual([inUnits(mm, 'inch', kept).plate, inUnits(undone, 'inch', kept).plate], [f.plate, f.plate]);
  undone.plate.w = '4 1/2';
  assert.equal(inUnits(undone, 'inch', kept).plate.w, '0.1772');
  // a size whose field was empty while the unit was changed
  const t = createTurning(), c = { id: 'a', text: '1' };
  assert.deepEqual([t.turn(c, '254', 'mm', 'inch'), t.turn(c, '', 'inch', 'mm'), t.turn(c, '10', 'mm', 'inch')], ['10', null, '0.3937']);
});

test('what is kept of a size: turned over from what was typed, never from the rounded number', () => {
  const t = createTurning(), c = { id: 'a', text: '1/3' }, mm = t.turn(c, '1/3', 'inch', 'mm');
  assert.deepEqual([mm, t.value(c, mm), t.turn(c, mm, 'mm', 'inch'), t.value(c, '1/3')], ['8.467', 8.466666667, '1/3', 1 / 3]);
  assert.deepEqual([t.turn(c, '7', 'inch', 'mm'), t.turn(c, 'x', 'mm', 'inch')], ['177.8', null]);
  const b = createTurning();
  b.said = t.said;
  assert.equal(b.turn(c, '177.8', 'mm', 'inch'), '7');
  b.said = '{broken';
  assert.equal(b.said, '');
});

test('built by hand: every length that is asked for is turned over, and nothing else', () => {
  let n = 0;
  for (const kind of Object.keys(KINDS)) for (const more of kind === 'hole' ? ['one', 'row', 'grid', 'circle', 'corners'].flatMap((lay) => ['drill', 'thread', 'ream', 'cbore', 'csink'].map((type) => ({ lay, type, deep: 'depth' }))) : [{}, { form: 'round' }, { deep: 'depth' }, { where: 'front left' }, { way: 'y' }]) {
    const f = newForm('inch'), s = { ...newShape(kind, f), ...more };
    for (const q of asks(f, s)) { const long = q.kind === 'length' || q.kind === 'place'; n += long; assert.equal(LENGTHS.has(q.key), long, `${kind}, ${q.label}: ${q.key}`); if (long && !s[q.key]) s[q.key] = '1 1/4'; }
    f.shapes.push(s);
    const was = new Map(), mm = inUnits(f, 'mm', was);
    for (const q of asks(f, s)) if (LENGTHS.has(q.key)) assert.notEqual(mm.shapes[0][q.key], s[q.key], `${kind}: ${q.key}`); else assert.equal(mm.shapes[0][q.key], s[q.key]);
    assert.deepEqual(inUnits(mm, 'inch', was), f, kind);
  }
  assert.ok(n > 100);
  assert.deepEqual(inUnits(newForm('inch'), 'mm'), newForm('mm'), 'nothing is typed yet: the round numbers of that unit');
});

const can = typeof globalThis.structuredClone === 'function';
test('the sizes of a part: a form filled in, turned to mm and back, made, kept and left', { skip: !can }, async () => {
  const { createSizes } = await import('../../../page/part/next_sizes.js'), page = createPage('<html><body><div id="sizes"></div><div id="made"></div></body></html>'), { document } = page, box = document.getElementById('sizes'), said = document.getElementById('made');
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const script = fs.readFileSync(new URL('../../../examples/parts/shaft_collar.py', import.meta.url), 'utf8'), program = { title: 'P.ngc', file: 'P.ngc', version: 1, origin: { from: ['python'] }, result: { segments: [] } }, seen = [];
  const part = { title: 'P.ngc', script, cam: { ...cleanCam({ material: 'aluminum' }), name: 'P' }, camKnown: true, made: { units: 'inch', setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [], bounds: { min: [0, 0, -1], max: [1, 1, 0] } }, notes: [], own: { setup: 'top', bounds: { min: [0, 0, -1], max: [1, 1, 0] } },
    known: async () => {}, ensure: async () => true, apart: async (s) => { seen.push(s); return { error: 'ValueError: At shaft: no' }; }, shop: async () => ({ tools: [] }) };
  const make1 = async (at) => { const s = createSizes(at, { el, keep: { get: (_k, v) => v, set() {} }, part, program: () => program, block: () => null, idle: () => true, covered: () => false, fits: () => '', waits: () => false, notesOn: () => [], changed() {}, info() {}, said, post: async () => ({}), open() {}, made() {} }); await s.load(); return s; };
  const sizes = await make1(box), unit = () => box.querySelectorAll('select').find((q) => /typed in/.test(q.getAttribute('aria-label') || '')), choose = (v) => { const q = unit(); q.value = v; q.onchange({}); }, now = () => Object.fromEntries(sizes.cells.map((c) => [c.id, c.now]));
  assert.deepEqual([now().shaft, now().own_wide, now().typed_in], ['0.75', '1.625', 'inch']);
  choose('mm');
  assert.deepEqual([now().shaft, now().own_wide, now().own_long, now().fit_by], ['19.05', '41.275', '12.7', 'H8']);
  choose('inch');
  assert.equal(sizes.dirty, false, 'as it was: nothing is typed');
  // what is typed in mm is turned over from there
  choose('mm');
  sizes.type('shaft', '20');
  choose('inch');
  assert.equal(now().shaft, '0.7874');
  await sizes.make();
  assert.match(seen.at(-1), /^shaft = 0\.787401575 /m);
  // it waits while another program is open, and comes back
  const waits = JSON.parse(JSON.stringify(sizes.waiting.get()));
  sizes.drop();
  assert.equal(sizes.waiting.get(), null);
  sizes.waiting.put(waits);
  choose('mm');
  assert.deepEqual([now().shaft, now().own_wide], ['20', '41.275']);
  await sizes.make();
  assert.match(seen.at(-1), /^shaft = 20 .*\ntyped_in = "mm" /m);
  assert.match(seen.at(-1), /^own_wide = 41\.275 /m);
  sizes.type('shaft', '1 1/4');
  choose('inch');
  assert.equal(now().shaft, '0.0492');
  choose('mm');
  assert.equal(now().shaft, '1 1/4');
  sizes.drop();
  assert.deepEqual([now().shaft, now().typed_in, sizes.dirty], ['0.75', 'inch', false]);
});
