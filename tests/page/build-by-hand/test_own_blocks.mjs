// Somebody's own building blocks (page/build-by-hand/own_blocks.js): kept from a part, put into another one, turned, mirrored, in a row, in the other unit, taken apart, and back from the script.
// Held against the part they came from: at many places, how deep the plate is cut there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { away, buildScript, copyShape, countFrom, drawn, inUnits, look, newForm, newShape, readScript, takenApart, typed, whole } from '../../../page/build-by-hand/build_design.js';
import { STARTERS, answeredOwn, cleanBlock, flatOf, freeName, isOwn, keepOf, nameFor, newOwn, partOfBlock, pictureOwn, roomOfBlock, rowOf, saysOfBlock } from '../../../page/build-by-hand/own_blocks.js';
import { newMade } from '../../../page/build-by-hand/shapes.js';
import * as data from '../../../page/build-by-hand/shapes_data.js';

const K = { mm: 25.4, inch: 1 };
/** how deep the plate is cut at a place, in inches */
function deepAt(r, p) {
  const k = K[r.form.units], q = p.map((v) => v * k), all = flatOf(r), pads = all.filter((s) => s.kind === 'pad'), H = Math.max(0, ...pads.map((s) => s.v.up));
  let z = pads.length ? H - Math.max(0, ...pads.filter((s) => away(s.fig, q) <= 0).map((s) => s.v.up)) : 0;
  for (const s of all) for (const o of s.kind === 'pad' || s.kind === 'text' ? [] : s.items) if (away(o.fig, q) <= 0) z = Math.max(z, o.floor === Infinity ? 99 : o.floor / k);
  return z;
}
const made = (id, form) => newMade(form, data.ROWS.find((q) => q.id === id || q.n === id), { T: 0.5 * K[form.units], mid: [0, 0] });
/** a plate with one of everything that can be in a block, places from its middle */
function many(units = 'inch') {
  const form = { ...newForm(units), from: 'middle' }, k = K[units], n = (v) => String(+(v * k).toFixed(6)), s = (kind, more) => ({ ...newShape(kind, { ...form, shapes: [] }), ...more });
  form.plate = { ...form.plate, w: n(9), h: n(7), t: n(1) };
  form.shapes = [s('pocket', { form: 'rect', w: n(1.5), h: n(0.8), r: n(0.2), x: n(-2.5), y: n(1.8), depth: n(0.3) }), s('hole', { lay: 'one', dia: n(0.3), x: n(-2.5), y: n(1.9), deep: 'through' }),
    s('hole', { lay: 'row', way: 'x', n: '4', gap: n(0.5), dia: n(0.21), x: n(-0.8), y: n(2.6), deep: 'depth', depth: n(0.4) }), s('hole', { lay: 'row', way: 'y', n: '3', gap: n(0.45), dia: n(0.2), x: n(3), y: n(-0.2), deep: 'through' }),
    s('hole', { lay: 'grid', nx: '3', ny: '2', gx: n(0.5), gy: n(0.6), type: 'thread', thread: '1/4-20', x: n(-3.4), y: n(-1.4), deep: 'through' }), s('hole', { lay: 'circle', n: '5', circle: n(1.2), first: '20', dia: n(0.18), x: n(0.6), y: n(0.4), deep: 'through' }),
    s('slot', { w: n(1.4), h: n(0.3), angle: '35', x: n(1.8), y: n(-1.9), depth: n(0.2) }), s('ring', { dia: n(0.7), w: n(0.08), x: n(0.6), y: n(0.4), depth: n(0.1) }),
    s('pocket', { form: 'free', path: '-0.5 -0.4 0.1; 0.6 -0.4 0 0.3; 0.5 0.3; -0.2 0.5 0.1', w: n(1.2), h: n(0.9), x: n(-1), y: n(-0.6), depth: n(0.25) }),
    s('pocket', { form: 'round', dia: n(0.6), x: n(2.4), y: n(2), depth: n(0.15) })];
  return form;
}
const all = (form) => form.shapes.map((_s, i) => i);
/** the same places, in the part and in the one with the block: as deep in both. put: a place of the part -> where it lies now, both in inches */
function sameAs(a, b, put, reach = [4.2, 3.2], less = 2e-4) {
  let seen = 0, cut = 0;
  for (let i = 0; i < 90; i += 1) for (let j = 0; j < 70; j += 1) {
    const p = [reach[0] * (2 * (i + 0.37) / 90 - 1), reach[1] * (2 * (j + 0.61) / 70 - 1)], q = put(p), [u, v] = [deepAt(a, p), deepAt(b, q)];
    // (right at an edge either may be right)
    if (Math.abs(u - v) > less) { const near = flatOf(a).flatMap((s) => (s.items || []).map((o) => Math.abs(away(o.fig, p.map((w) => w * K[a.form.units]))))); if (Math.min(...near) > 1e-3 * K[a.form.units]) assert.fail(`at ${p.map((w) => w.toFixed(3))}: ${u} there, ${v} here`); }
    seen += 1;
    if (u) cut += 1;
  }
  assert.ok(cut > 0.01 * seen, `${cut} of ${seen}`);
}
const turned = (at, deg, flip, by = 1) => (p) => { const a = deg * Math.PI / 180, x = (flip ? -1 : 1) * p[0], y = p[1]; return [at[0] + by * (Math.cos(a) * x - Math.sin(a) * y), at[1] + by * (Math.sin(a) * x + Math.cos(a) * y)]; };
const plateFor = (units, long = 26) => { const f = newForm(units), k = K[units]; f.plate = { ...f.plate, w: String(long * k), h: String(long * k), t: String(k) }; return f; };

test('one of everything: kept, and put again turned, mirrored and in the other unit: the same cuts', () => {
  for (const from of ['inch', 'mm']) {
    const part = many(from), r = look(part);
    assert.deepEqual(r.wrong.filter((q) => !q.warn), []);
    const { block, left } = keepOf(part, all(part), { all: true });
    assert.deepEqual(left, []);
    for (const to of ['inch', 'mm']) for (const [angle, flip] of [['', ''], ['90', ''], ['', 'yes'], ['33.5', ''], ['250', 'yes']]) {
      const form = plateFor(to), s = newOwn(form, rowOf(block), { mid: [0, 0] });
      Object.assign(s, { x: String(12 * K[to]), y: String(13 * K[to]), angle, flip });
      form.shapes = [s];
      const got = look(form);
      assert.deepEqual(got.wrong.filter((q) => !q.warn), [], `${from} ${to} ${angle} ${flip}`);
      assert.equal(got.shapes.length, 1);
      sameAs(r, got, turned([12, 13], Number(angle), !!flip));
    }
  }
});

test('ready-made shapes in a block: a motor askew, a grid and a rail, mirrored and turned', () => {
  const part = { ...plateFor('mm', 20), from: 'middle' }, motor = Object.assign(made('NEMA 17 motor', part), { x: '-60', y: '20', angle: '20' });
  const grid = data.ROWS.find((q) => q.t === 'grid'), rail = data.ROWS.find((q) => q.t === 'row'), hinge = data.ROWS.find((q) => q.t === 'two' || q.t === 'four');
  part.shapes = [motor, Object.assign(newMade(part, grid, { T: 25, mid: [0, 0] }), { x: '20', y: '40', nx: '3', ny: '2', angle: '10' }), Object.assign(newMade(part, rail, { T: 25, mid: [0, 0] }), { x: '-20', y: '-70', n: '3', angle: '15' }), Object.assign(newMade(part, hinge, { T: 25, mid: [0, 0] }), { x: '-140', y: '-60', angle: '-30' })];
  const r = look(part);
  assert.deepEqual(r.wrong.filter((q) => !q.warn), []);
  const { block } = keepOf(part, all(part), { all: true });
  for (const [angle, flip] of [['', 'yes'], ['75', 'yes'], ['75', '']]) {
    const form = plateFor('inch', 30);
    form.shapes = [{ ...newOwn(form, rowOf(block), { mid: [15, 15] }), angle, flip }];
    sameAs(r, look(form), turned([15, 15], Number(angle), !!flip), [7.5, 5]);
  }
});

test('its middle is the middle of what was picked; holes in the four corners are four holes from then on; steps stay behind, by name', () => {
  const form = newForm('inch');
  form.shapes = [{ ...newShape('hole', form), lay: 'corners', ix: '0.5', iy: '0.5' }, { ...newShape('pocket', form), w: '1', h: '0.5', r: '0.1', x: '2', y: '1.5' }, { ...newShape('step', form), where: 'left', w: '0.2' }];
  const { block, left } = keepOf(form, [0, 1, 2]);
  assert.deepEqual(left, ['Step along the left']);
  assert.deepEqual(block.shapes.map((s) => [s.kind, s.lay, s.x, s.y, s.gx, s.gy]), [['hole', 'grid', '-1.5', '-1', '3', '2'], ['pocket', undefined, '0', '0', undefined, undefined]]);
  assert.equal(block.edge, undefined);
  assert.equal(keepOf(form, [2]), null);
  form.shapes[1].w = '';
  assert.deepEqual(((q) => [q.left, q.bad.length, q.block.shapes.length])(keepOf(form, [0, 1], { all: true })), [[], 1, 1]);
  form.shapes[1].w = '1';
  assert.deepEqual(keepOf(form, [1]).block.shapes.map((s) => [s.x, s.y]), [['0', '0']]);
  assert.deepEqual(roomOfBlock(block).map((v) => +v.toFixed(4)), [-1.625, -1.125, 1.625, 1.125]);
  assert.equal(nameFor(form, [1]), 'Pocket 1 \u00d7 0.5');
  assert.equal(nameFor(form, [0, 1]), 'Pocket 1 \u00d7 0.5 and 4 holes \u23000.25');
  assert.equal(nameFor(form, [1], ['pocket 1 \u00d7 0.5']), 'Pocket 1 \u00d7 0.5 2');
  assert.equal(freeName('Mount', ['Mount', 'mount 2']), 'Mount 3');
});

test('a row stays round the place where the first one was put, and is pushed onto the plate where there is room for it', () => {
  const block = cleanBlock({ name: 'Hole', units: 'inch', t: '0.5', shapes: [{ kind: 'hole', lay: 'one', x: '0', y: '0', type: 'drill', dia: '0.5', deep: 'through' }] });
  for (const units of ['inch', 'mm']) for (const from of ['corner', 'middle']) for (const [px, py] of [[2, 1.5], [3.5, 1.5], [0.4, 2.7]]) {
    const k = K[units], form = { ...newForm(units), from }, P = look({ ...form, shapes: [] }).plate, s = newOwn(form, rowOf(block), { mid: [P.left + px * k, P.front + py * k] }), say = (o) => { const was = { ...s }; Object.assign(s, o); Object.assign(s, answeredOwn(form, s, was)); };
    const mid = () => ['x', 'y'].map((q) => Number(s[q]) + (s.way === q ? (Number(s.n) - 1) * Number(s.gap) / 2 : 0));
    form.shapes = [s];
    const first = mid();
    say({ n: '3' });
    assert.deepEqual(look(form).wrong, [], `${units} ${from} ${px}: three of them fit on it, and lie there`);
    if (px === 2) mid().forEach((v, q) => assert.ok(Math.abs(v - first[q]) < 0.01 * k, 'round the one that was there'));
    say({ way: 'y' });
    assert.deepEqual(look(form).wrong, []);
    say({ way: 'x', n: '5' });
    assert.deepEqual(look(form).wrong, []);
    if (px === 2) { say({ n: '1' }); mid().forEach((v, q) => assert.ok(Math.abs(v - first[q]) < 0.02 * k, 'and back')); }
    // more than the plate has room for: it says so, as ever, and what somebody typed is left alone
    say({ n: '9' });
    assert.ok(look(form).wrong.length);
    const typed = { x: s.x, y: s.y };
    say({ angle: '15' });
    assert.deepEqual({ x: s.x, y: s.y }, typed);
  }
  // a number that needs no change stays as it was typed; one that nobody can read is nobody's middle
  const form = newForm('inch'), s = { ...newOwn(form, rowOf(block), { mid: [2, 1.5] }), y: '1 1/2' }, was = { ...s };
  assert.equal(answeredOwn(form, { ...s, n: '2' }, was).y, '1 1/2');
  assert.deepEqual(Object.keys(answeredOwn(form, { ...s, x: 'x', n: '2' }, { ...was, x: 'x' })), ['gap']);
});
test('a row of them, and what is wrong with one of its shapes is said at that shape', () => {
  const form = plateFor('inch', 12), [, pins] = STARTERS.map(cleanBlock), s = newOwn(form, rowOf(pins), { mid: [2, 2] });
  Object.assign(s, { n: '3', way: 'y' });
  form.shapes = [s];
  assert.equal(s.gap, '3');
  let r = look(form);
  assert.deepEqual([r.ok, r.shapes.length, r.shapes[0].title, r.shapes[0].parts.length, r.shapes[0].items.length], [true, 1, 'Two pins and four clamp threads \u00d7 3', 6, 18]);
  assert.match(r.shapes[0].says, /^X2 Y2, 2 shapes$/);
  s.shapes[0].fit = '';
  r = look(form);
  assert.deepEqual(r.wrong, [{ i: 0, key: '0/fit', text: 'Type a number', warn: false }]);
  s.shapes[0].fit = '0.25';
  s.x = '';
  r = look(form);
  assert.deepEqual([r.ok, r.wrong.map((q) => q.key)], [false, ['x']]);
  s.x = '0.5';
  r = look(form);
  assert.ok(r.wrong.some((q) => q.i === 0 && q.key === '' && /^2 holes \u23000\.25 reamed: one of the holes lies beside the plate/.test(q.text)), JSON.stringify(r.wrong));
  assert.throws(() => buildScript(form), /beside the plate/);
  s.gap = 'x';
  assert.deepEqual(look(form).wrong.map((q) => q.key), ['gap']);
});

test('the script names plain shapes, opens as the same form, and a number changed in it goes back into the block', () => {
  const part = many('mm'), { block } = keepOf(part, all(part), { name: 'Every # "kind"\n of it', all: true });
  assert.equal(block.name, 'Every # "kind" of it');
  for (const [angle, flip] of [['', ''], ['30', 'yes'], ['90', '']]) {
    const form = plateFor('inch');
    form.shapes = [{ ...newShape('pocket', form), x: '2', y: '2' }, { ...newOwn(form, rowOf(block), { mid: [12, 13] }), angle, flip }];
    const script = buildScript(form), back = readScript(script);
    assert.ok(back, 'it opens');
    assert.deepEqual(look(back).flat.shapes.map((q) => q.v), look(form).flat.shapes.map((q) => q.v));
    assert.equal(buildScript(back), script);
    // a hole's size and its place: in inches there, in mm in the block
    const at = /^pocket_2_length = \S+/m.exec(script)[0], hole = /^hole_1_diameter = \S+/m.exec(script)[0], x = Number(/^hole_1_x = (\S+)/m.exec(script)[1]);
    assert.ok(at && hole);
    const other = readScript(script.replace(hole, 'hole_1_diameter = 0.4').replace(/^hole_1_x = \S+/m, `hole_1_x = ${x + 0.1}`));
    assert.equal(other.shapes[1].shapes[1].dia, '10.16');
    const [was, now] = [form, other].map((f) => look(f).shapes[1].parts[1].v);
    assert.ok(Math.abs(now.x - was.x - 0.1) < 1e-5 && Math.abs(now.y - was.y) < 1e-5, `${now.x - was.x} ${now.y - was.y}`);
    assert.equal(other.shapes[1].shapes[2].dia, form.shapes[1].shapes[2].dia);
  }
});

test('taken apart it is single shapes in the same places, and they can be kept again', () => {
  const part = many(), r0 = look(part), { block } = keepOf(part, all(part), { all: true });
  for (const [angle, flip] of [['', ''], ['90', ''], ['180', 'yes'], ['25', 'yes']]) {
    const form = plateFor('inch');
    form.shapes = [{ ...newOwn(form, rowOf(block), { mid: [12, 13] }), angle, flip }];
    const got = takenApart(form, 0);
    assert.ok(got && !got.form.shapes.some(isOwn) && !got.form.shapes.some((s) => s.turn || s.own));
    const r = look(got.form);
    assert.deepEqual(r.wrong.filter((q) => !q.warn), []);
    sameAs(r0, r, turned([12, 13], Number(angle), !!flip));
    if (Number(angle) % 90 === 0) assert.equal(got.form.shapes.length, part.shapes.length);
    const again = keepOf(got.form, all(got.form)), whole1 = keepOf(form, [0]);
    assert.equal(again.block.shapes.length, whole1.block.shapes.length);
  }
});

test('the list of a part: copied, in the other unit, counted from the middle; what is kept does not change with it', () => {
  const [mount] = STARTERS.map(cleanBlock), before = JSON.stringify(mount), form = plateFor('inch', 10), s = newOwn(form, rowOf(mount), { mid: [2, 2] });
  form.shapes = [s];
  const two = copyShape(form, 0);
  assert.notDeepEqual([two.x, two.y], [s.x, s.y]);
  form.shapes.push(two);
  assert.ok(look(form).ok);
  s.shapes[0].w = '44';
  assert.equal(two.shapes[0].w, '43');
  assert.equal(JSON.stringify(mount), before);
  const mm = inUnits(form, 'mm'), mid = countFrom(form, 'middle');
  assert.deepEqual([mm.shapes[0].x, mm.shapes[0].shapes[0].w, mid.shapes[0].x], ['50.8', '44', '-3']);
  const a = look(form).flat.shapes, b = look(mm).flat.shapes;
  a.forEach((q, i) => assert.ok(Math.abs(q.v.x * 25.4 - b[i].v.x) < 1e-3));
});

test('a whole part: its plate, its steps and its pattern come back', () => {
  const form = newForm('inch');
  form.shapes = [{ ...newShape('step', form), where: 'left', w: '0.5', depth: '0.1' }, { ...newShape('vee', form), way: 'y', x: '3.7' }, { ...newShape('hole', form), lay: 'corners', ix: '0.75' }, { ...newShape('pocket', form), x: '2', y: '1.25' }];
  const { block, left } = keepOf(form, all(form), { all: true, name: 'Jaw' }), clean = cleanBlock(JSON.parse(JSON.stringify(block)));
  assert.deepEqual(left, []);
  assert.deepEqual(clean, block);
  const back = partOfBlock(clean, 'corner');
  assert.deepEqual([back.units, back.from, back.shapes.map((s) => s.kind)], ['inch', 'corner', ['own', 'step', 'vee']]);
  const [a, b] = [look(form), look(back)];
  assert.deepEqual(b.wrong.filter((q) => !q.warn), []);
  sameAs(a, b, (p) => p, [4, 3]);
  assert.match(saysOfBlock(clean), /^Whole part, 4 \u00d7 3 \u00d7 0\.5 in$/);
});

test('a block out of a file is data: what a form does not know is not taken', () => {
  const [mount] = STARTERS, bad = (more) => cleanBlock({ ...mount, ...more });
  for (const raw of [null, 7, 'x', [], {}, { shapes: [] }, { shapes: [null] }, { shapes: 'pocket' }]) assert.equal(cleanBlock(raw), null);
  assert.equal(bad({ shapes: [{ kind: 'constructor' }] }), null);
  assert.equal(bad({ shapes: [{ kind: 'own', shapes: mount.shapes }] }), null);
  assert.equal(bad({ shapes: [{ kind: 'step', where: 'left' }] }), null);
  assert.equal(bad({ shapes: Array.from({ length: 61 }, () => mount.shapes[0]) }), null);
  assert.equal(bad({ shapes: [{ kind: 'made', row: { t: 'motor' } }] }), null);
  const odd = bad({ id: '../x', name: `<b>x</b>\n${'y'.repeat(200)}`, t: {}, tight: ['hold_size("hole", 1, tol(0, 1))', 'import os', 'hold_size("hole", 1, tol(0, 1)); import os'], extra: 'x', shapes: [{ ...mount.shapes[0], run: 'os', w: { a: 1 }, deep: 'sideways' }, { kind: 'text', text: '"); import os; ("', cut: 'line', height: '3', x: '0', y: '40' }] });
  assert.deepEqual([odd.id, odd.extra, odd.tight, odd.name.length, odd.shapes[0].run, odd.shapes[0].deep], [undefined, undefined, ['hold_size("hole", 1, tol(0, 1))'], 40, undefined, 'through']);
  // (its words are only ever words in the script)
  const form = plateFor('inch', 20);
  form.shapes = [newOwn(form, rowOf({ ...odd, name: 'a\nimport os' }), { mid: [10, 10] })];
  const script = buildScript(form);
  assert.ok(script.includes('engrave("\\"); import os; (\\""'), script);
  assert.ok(!/^import os/m.test(buildScript(whole(JSON.parse(JSON.stringify(form))))));
});

test('the limits of what must be right go along, in the unit of the part', () => {
  const form = plateFor('mm', 10);
  form.shapes = [{ ...newShape('pocket', form), form: 'round', dia: '22', x: '50', y: '50', depth: '5' }];
  const tight = ['hold_size("hole", 22, tol(0, 0.021))', 'hold_size("hole", 30, tol(0, 0.021))'], { block } = keepOf(form, [0], { tight });
  assert.deepEqual(block.tight, tight.slice(0, 1));
  assert.deepEqual(cleanBlock(block).tight, block.tight);
});

test('the two that are there from the start can be made on a new plate, and every block has a picture', () => {
  for (const raw of STARTERS) for (const units of ['inch', 'mm']) {
    const block = cleanBlock(raw), form = newForm(units), r0 = look(form);
    assert.equal(block.id, raw.id);
    form.shapes = [newOwn(form, rowOf(block), r0.plate)];
    const r = look(form);
    assert.deepEqual(r.wrong, [], `${raw.name} ${units}`);
    assert.ok(buildScript(form).includes(raw.name));
    const pic = pictureOwn(block);
    assert.ok(pic.match(/class="lit"/g).length >= 2 && !/NaN|Infinity/.test(pic));
    assert.ok(drawn(r).shapes.every((q) => q.i === 0));
    assert.match(saysOfBlock(block), /^\d shapes, [\d.]+ \u00d7 [\d.]+ (mm|in)$/);
  }
  assert.ok(typed('6 mm', 'inch') > 0.2);
});
