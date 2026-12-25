// From what was found in a photo to shapes of Build (page/photo/photo_shapes.js, photo_notes.js): which size is meant, which holes belong together, the plate from its outline, what is said of it in the Python.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alikeOf, likely, mapOf, offPlate, onPlate, patternOf, plateFrom, plateThick, shapesOf, thickFollows, whatIs } from '../../../page/photo/photo_shapes.js';
import { askedOf, noted, photoOf, readOf, remark } from '../../../page/photo/photo_notes.js';
import { asks, buildScript, countFrom, inUnits, look, newForm, newShape, readScript, shown, typed, whole } from '../../../page/build-by-hand/build_design.js';

const IN = 25.4, PHOTO = { id: 'abcdef12', w: 2000, h: 1500, focal: 26, how: 'line', line: [[100, 100], [1100, 100]], mm: 200, at: [0, 0], turn: 0, fade: 0.8, scale: 1, locked: true };
const form = (more = {}) => ({ ...newForm('inch'), photo: photoOf(PHOTO), ...more });
const turn = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * p[0] - s * p[1], s * p[0] + c * p[1]]; };
/** what a photo of a plate 6 x 4 in would give, its middle at `at`, turned by deg; a little off everywhere */
function found({ at = [30, -20], deg = 0, off = 1.002, holes = [[-2.25, -1.25], [2.25, -1.25], [2.25, 1.25], [-2.25, 1.25]], d = 0.2526, more = [] } = {}) {
  const a = deg * Math.PI / 180, p = ([x, y]) => { const [u, v] = turn([x * IN * off, y * IN * off], a); return [u + at[0], v + at[1]]; }, rect = (x, y, w, h, r) => { const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => p([x + i * w / 2, y + j * h / 2])); return { kind: 'loop', whole: 1, off: 0.05, area: w * h * IN * IN, pts: c, nodes: c.map(([u, v]) => ({ x: u, y: v, r: r * IN, b: 0 })), rect: { at: p([x, y]), w: w * IN * off, h: h * IN * off, r: r * IN, angle: deg } }; };
  const round = (x, y, dia) => { const c = p([x, y]), r = dia * IN / 2; return { kind: 'round', whole: 1, off: 0.05, area: Math.PI * r * r, c, r, pts: Array.from({ length: 24 }, (_v, i) => [c[0] + r * Math.cos(i * Math.PI / 12), c[1] + r * Math.sin(i * Math.PI / 12)]) }; };
  return [rect(0, 0, 6, 4, 0.49), ...holes.map((q, i) => round(...q, d + 0.0015 * (i % 2))), round(0, 0, 1.495), rect(1.75, 0, 0.373, 1.247, 0.1865), rect(-1.75, 0, 0.752, 1.003, 0.13), ...more].map((q, id) => ({ ...q, id, inside: id ? 0 : -1 }));
}

test('which size is meant: the likely ones first, and none that is too far off', () => {
  const f = form(), names = (mm, kind = 'hole', g = f) => likely(mm, g, kind).map((q) => q.name);
  assert.deepEqual([names(0.2566 * IN)[0], names(0.2566 * IN).includes('for a 1/4 screw')], ['1/4 in', true]);
  assert.equal(names(0.2655 * IN)[0], 'for a 1/4 screw');
  assert.equal(names(0.3747 * IN)[0], '3/8 in');
  assert.equal(names(5.992 * IN, 'length')[0], '6 in');
  assert.equal(names(2.301 * IN, 'length')[0], '2.3 in');
  const mm = form({ ...newForm('mm') });
  assert.equal(names(6.58, 'hole', mm)[0], 'for a M6 screw');
  assert.equal(names(8.04, 'hole', mm)[0], '8 mm');
  assert.equal(names(99.7, 'length', mm)[0], '100 mm');
  assert.deepEqual(likely(0, f, 'hole'), []);
});

test('patterns: in the corners, a row, a grid, a square, a bolt circle, and none', () => {
  const f = form(), jump = (l) => l.map(([x, y], i) => [x + 0.004 * (i % 2 ? 1 : -1), y + 0.003 * (i % 3 ? 1 : -1)]), p = (l, g = f) => patternOf(jump(l), g);
  assert.deepEqual(p([[0.5, 0.5], [3.5, 0.5], [3.5, 2.5], [0.5, 2.5]]).set, { ix: '0.5', iy: '0.5' });
  assert.deepEqual(p([[1, 0.5], [2, 0.5], [3, 0.5]]).set, { way: 'x', n: '3', gap: '1', x: '1', y: '0.5' });
  assert.equal(p([[1, 0.5], [1, 1.25]]).set.way, 'y');
  const square = p([[1, 0.5], [2.5, 0.5], [2.5, 2], [1, 2]]);
  assert.deepEqual([square.lay, square.words, square.set.gx, square.set.gy, square.set.x], ['grid', 'a square', '1.5', '1.5', '1']);
  assert.equal(p([0, 1, 2].flatMap((i) => [0, 1].map((j) => [0.5 + i, 0.5 + 1.25 * j]))).words, '3 by 2');
  const ring = (n, r, first) => Array.from({ length: n }, (_v, i) => { const a = (first + i * 360 / n) * Math.PI / 180; return [2 + r * Math.cos(a), 1.5 + r * Math.sin(a)]; });
  assert.deepEqual(p(ring(6, 1, 30)).set, { n: '6', circle: '2', first: '30', x: '2', y: '1.5' });
  assert.deepEqual([p(ring(5, 0.75, 90)).lay, p(ring(5, 0.75, 90)).set.first], ['circle', '18']);
  assert.equal(p([[0.5, 0.5], [3, 0.7], [2, 2.5], [1.1, 1.9]]), null);
  assert.equal(patternOf([[1, 1]], f), null);
});

test('the outline becomes the plate: turned straight, its corner at zero, and the rest comes to lie on it', () => {
  for (const [from, deg] of [['corner', 0], ['corner', 3.4], ['middle', -4], ['corner', 91.5]]) {
    const list = found({ deg }), f = form({ from }), got = plateFrom(list, 0, f), g = { ...f, plate: got.plate, photo: got.photo }, wide = deg > 45 ? ['4', '6'] : ['6', '4'];
    assert.deepEqual([got.plate.form, got.plate.w, got.plate.h, got.plate.r], ['rect', ...wide, '0.5'], `${from} ${deg}`);
    const mid = onPlate(g.photo, g, [30, -20]), want = from === 'middle' ? [0, 0] : wide.map((v) => Number(v) / 2);
    mid.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-3, `${mid}`));
    const [s] = shapesOf(list, 1, g);
    assert.deepEqual([s.kind, s.lay, s.dia, s.deep, s.ix, s.iy], ['hole', 'corners', '0.25', 'through', '0.75', '0.75'].map((v, i) => (i > 3 && deg > 45 ? '0.75' : v)));
    assert.deepEqual(look({ ...g, shapes: [s] }).wrong.filter((q) => !q.warn), []);
    offPlate(g.photo, g, onPlate(g.photo, g, [12, 34])).forEach((v, i) => assert.ok(Math.abs(v - [12, 34][i]) < 1e-9));
  }
  assert.equal(plateFrom(found(), 5, form()).plate.form, 'round');
  assert.equal(plateFrom(found(), 99, form()), null);
});

test('what a press offers, and what comes of it', () => {
  const list = found(), f = form(), up = plateFrom(list, 0, f), g = { ...f, plate: up.plate, photo: up.photo }, at = (id, how) => shapesOf(list, id, g, how);
  const w = whatIs(list, 1, g);
  assert.deepEqual([w.role, w.alike.n, w.alike.pattern.words, w.raw], ['hole', 4, 'in the four corners', '\u23000.2526']);
  assert.equal(alikeOf(list, list[5]).length, 1);
  assert.equal(whatIs(list, 0, g).role, 'plate');
  const [one] = at(1, { together: false, size: '0.266' });
  assert.deepEqual([one.lay, one.dia, one.x, one.y], ['one', '0.266', '0.75', '0.75']);
  assert.deepEqual([at(5)[0].dia, at(5)[0].x], ['1.5', '3']);
  const [slot] = at(6);
  assert.deepEqual([slot.kind, slot.w, slot.h, slot.angle, slot.x, slot.y], ['slot', '1.25', '0.375', '90', '4.75', '2']);
  const [pocket] = at(7);
  assert.deepEqual([pocket.kind, pocket.form, pocket.w, pocket.h, pocket.r], ['pocket', 'rect', '0.75', '1', '0.125']);
  const all = { ...g, shapes: [at(1)[0], at(5)[0], slot, pocket] };
  assert.deepEqual(look(all).wrong.filter((q) => !q.warn), []);
  // an opening that lies askew, or is no rectangle, keeps its own outline
  const odd = { kind: 'loop', whole: 1, off: 0.05, area: 900, pts: [[30, -30], [60, -30], [45, -5]], nodes: [{ x: 30, y: -30, r: 3, b: 0 }, { x: 60, y: -30, r: 3.1, b: 0 }, { x: 45, y: -5, r: 2.9, b: 0 }] }, [free] = shapesOf(found({ more: [odd] }), 8, g);
  assert.deepEqual([free.form, free.path.split(';').length], ['free', 3]);
  assert.deepEqual(shapesOf(list, 99, g), []);
  // nobody has said how big it is
  assert.equal(mapOf({ ...PHOTO, how: '' }), null);
});

test('the Python says what was read from a photo, until somebody types a number: that wins', () => {
  const list = found(), f = form(), up = plateFrom(list, 0, f), g = { ...f, plate: up.plate, photo: up.photo, shapes: shapesOf(list, 5, { ...f, plate: up.plate, photo: up.photo }) }, script = buildScript(g);
  assert.match(script, /# Plate\n# read from a photo, check it: length 6\.012, width 4\.008, corner 0\.49\n/);
  assert.match(script, /# Hole \u23001\.5\n# read from a photo, check it: x 3, y 2, diameter 1\.495\n/);
  const back = readScript(script);
  assert.deepEqual(back.photo, photoOf(g.photo));
  assert.equal(buildScript(back), script);
  back.shapes[0].dia = '1.502';
  assert.match(buildScript(back), /check it: x 3, y 2\n/);
  // a number changed in the script alone counts as typed, too
  assert.match(buildScript(readScript(script.replace(/^(hole_diameter = )[\d.]+/m, '$11.4'))), /check it: x 3, y 2\n/);
  Object.assign(back.shapes[0], { x: '3.1', y: '2.1' });
  assert.doesNotMatch(buildScript(back).split('# Hole')[1], /from a photo/);
  // in the other unit, and counted from the middle
  const mm = inUnits(g, 'mm');
  assert.deepEqual([Object.keys(readOf(mm.shapes[0])), mm.plate.w], [['dia', 'x', 'y'], '152.4']);
  const mid = countFrom(g, 'middle');
  assert.ok(Math.abs(onPlate(mid.photo, mid, [30, -20])[0]) < 1e-3);
  assert.equal(remark({ read: noted([['w', '2', '2.01']]), w: '2', path: '' }, asks(g, null)), '# read from a photo, check it: length 2.01');
});

test('a photo from a script or the browser\'s store is looked at before it is used', () => {
  for (const no of [null, 'x', {}, { ...PHOTO, id: '../../..' }, { ...PHOTO, w: -1 }, { ...PHOTO, h: 'a' }]) assert.equal(photoOf(no), null);
  assert.equal(photoOf({ ...PHOTO, line: [[1, 2]] }).how, '');
  assert.equal(photoOf({ ...PHOTO, how: 'sheet', quad: [[0, 0]], size: [1, 1] }).how, '');
  assert.deepEqual(whole({ plate: {}, shapes: [], photo: { ...PHOTO, more: '<b>' } }).photo.more, undefined);
});

test('holes that should be alike and are not: together only when somebody says so, with the size in their middle', () => {
  const list = found({ d: 0.266 });
  list[4].r *= 0.92;                                                       // (a wall or a shadow is seen in it)
  const f = form(), up = plateFrom(list, 0, f), g = { ...f, plate: up.plate, photo: up.photo }, w = whatIs(list, 4, g);
  assert.deepEqual([w.alike.n, w.alike.loose, w.alike.pattern.lay, w.alike.sizes[0].text], [4, true, 'corners', '0.266']);
  assert.match(w.unsure, /^4 holes read \u23000\.24\d* to 0\.26/);
  assert.notEqual(w.sizes[0].text, '0.266', 'by itself it is what it is');
  const [all] = shapesOf(list, 4, g, { together: true }), [one] = shapesOf(list, 4, g, { together: false });
  assert.deepEqual([all.lay, all.dia, one.lay, one.dia === '0.266'], ['corners', '0.266', 'one', false]);
  assert.match(all.read, /^dia=0\.266:0\.266/);
  assert.equal(whatIs(found(), 1, form()).alike.loose, false);
});

test('a photo whose size is still being asked, out of the browser\'s store: looked at before it is used', () => {
  const draft = { quad: [[1, 2], [30, 2], [30, 20], [1, 20]], line: null, size: [297, 210], sheet: 'a4', own: ['', ''], mm: '', thick: '1/4', far: '', bend: 0.01, said: true, found: true }, q = { id: 'abcdef12', w: 2000, h: 1500, focal: 26, how: 'sheet', draft };
  assert.deepEqual(askedOf(JSON.parse(JSON.stringify(q))), { ...q, draft: { ...draft, scale: 1 } });
  for (const bad of [null, {}, { ...q, id: '../x' }, { ...q, draft: null }, { ...q, w: 'a' }]) assert.equal(askedOf(bad), null);
  const odd = askedOf({ ...q, how: 'x', draft: { quad: [[1, 2]], line: [[1, 'a'], [2, 3]], size: 4, sheet: '<b>', own: 3, thick: 5, bend: 9, scale: -1 } });
  assert.deepEqual([odd.how, odd.draft], ['sheet', { quad: null, line: null, size: null, sheet: '', own: ['', ''], mm: '', thick: '', far: '', bend: 0, scale: 1, said: false, found: false }]);
});

test('the photo counts the part as thick as somebody typed the plate, until a thickness is typed for the photo; what is typed stays', () => {
  const sheet = { id: 'abcdef12', w: 2000, h: 1500, focal: 26, how: 'sheet', quad: [[300, 1200], [1700, 1200], [1700, 120], [300, 120]], size: [279.4, 215.9], sheet: 'letter' }, f = { ...newForm('inch'), photo: photoOf(sheet) }, thick = () => { thickFollows(f); return f.photo.thick; };
  const plate = (t) => { f.plate.t = f.plate.typed = t; };
  assert.deepEqual([thick(), plateThick(f), f.photo.own], [0, 0, false], 'the size that a new part begins with is nobody\'s word');
  for (const [u, to] of [['inch', 'mm'], ['mm', 'inch']]) { const one = { ...newForm(u), photo: photoOf(sheet) }; one.plate.w = '7'; const other = inUnits(one, to); assert.deepEqual([other.plate.t, plateThick(other), plateThick(inUnits(other, u))], [u === 'mm' ? '0.4724' : '12.7', 0, 0], 'nor in the other unit'); }
  // (nor what the plate has from the photo, however often the unit is changed since: 3/8 in is 9.52 or 9.53 mm)
  for (const [u, sizes] of [['inch', ['1/16', '1/8', '3/16', '1/4', '5/16', '3/8', '7/16', '5/8', '3/4', '1.0625', '0.0335']], ['mm', ['1', '3', '3.175', '4.76', '9.525', '10.05', '15']]]) for (const t of sizes) {
    const mm = typed(t, u) * (u === 'mm' ? 1 : 25.4); let one = { ...newForm(u), photo: photoOf({ ...sheet, thick: mm, own: true }) };
    one.plate.t = shown(mm / (u === 'mm' ? 1 : 25.4), one);
    for (let i = 0; i < 5; i += 1) { assert.equal(plateThick(one), 0, `${t} ${u}, after ${i} changes: ${one.plate.t}`); one = inUnits(one, one.units === 'mm' ? 'inch' : 'mm'); }
    // typed is typed, and a hundredth of an inch beside it is another one
    one.plate.typed = one.plate.t; assert.ok(plateThick(one) > 0); assert.ok(plateThick(inUnits(one, one.units === 'mm' ? 'inch' : 'mm')) > 0);
    one.plate.typed = ''; one.plate.t = shown((mm + 0.03) / (one.units === 'mm' ? 1 : 25.4), one); assert.ok(plateThick(one) > 0);
  }
  plate('0.5'); assert.equal(thick(), 12.7, 'typed, though it is the same number');
  plate('1/4'); assert.equal(thick(), 6.35);
  plate('0.'); assert.equal(thick(), 0); plate('x'); f.photo.thick = 6.35; assert.equal(thick(), 6.35, 'a number that is half typed changes nothing');
  plate('0.25'); thick();
  const mm = inUnits(f, 'mm'); assert.equal(thickFollows(mm), false); assert.deepEqual([mm.plate.t, plateThick(mm), mm.photo.thick], ['6.35', 6.35, 6.35]);
  plate('30'); assert.equal(thick(), 0, 'thicker than the phone was high');
  // one of its own
  plate('0.25'); Object.assign(f.photo, { thick: 3, own: true }); assert.equal(thickFollows(f), false); assert.deepEqual([f.photo.thick, f.plate.t], [3, '0.25']);
  // the plate has it from the photo: that is no word of the plate's
  f.plate.typed = ''; f.plate.t = '0.1181'; assert.equal(plateThick(f), 0);
  f.plate.t = '0.3'; assert.ok(Math.abs(plateThick(f) - 7.62) < 1e-9, 'pulled in 3D');
  // kept with the script, and one from before says by its number that somebody typed it
  f.shapes.push(newShape('hole', f)); plate('0.5'); f.photo.own = false; thick();
  const back = readScript(buildScript(f, look(f))); assert.deepEqual([back.plate.typed, back.photo.thick, back.photo.own], ['0.5', 12.7, false]);
  assert.deepEqual([photoOf({ ...sheet, thick: 4 }).own, photoOf({ ...sheet, thick: 0 }).own, photoOf({ ...sheet, thick: 0, own: true }).own], [true, false, true]);
  delete f.photo; assert.doesNotMatch(buildScript(f, look(f)), /typed/);
});
