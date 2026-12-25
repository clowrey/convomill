import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIMIT, parseDxf, loopsOf, unitOf, insideOf, pointsOf } from '../../../planner/read-files/dxf.js';
import { THREADS, dxfScript, figureOf, layerSays, notesSay, pictureOf, plateOf, readAgain, startWith, threadsFor, wrongWith } from '../../../planner/read-files/dxf_design.js';
import { readDxf, dxfBehind, readAs, lacking, scriptOf, askRows, readRows } from '../../../page/new-part/next_dxf.js';
import { resizeScript, scriptSizes } from '../../../page/part/part_sizes.js';

// ------------------------------------------------------------------ drawings, written by hand
const codes = (...list) => { let s = ''; for (let i = 0; i < list.length; i += 2) s += `${list[i]}\n${list[i + 1]}\n`; return s; };
const on = (layer) => codes(8, layer);
const line = (a, b, c, d, layer = '0', more = '') => codes(0, 'LINE') + on(layer) + more + codes(10, a, 20, b, 11, c, 21, d);
const circle = (x, y, r, layer = '0', more = '') => codes(0, 'CIRCLE') + on(layer) + more + codes(10, x, 20, y, 40, r);
const arc = (x, y, r, from, to, layer = '0') => codes(0, 'ARC') + on(layer) + codes(10, x, 20, y, 40, r, 50, from, 51, to);
const run = (pts, closed = 1, layer = '0', more = '') => codes(0, 'LWPOLYLINE') + on(layer) + more + codes(90, pts.length, 70, closed) + pts.map(([x, y, b = 0]) => codes(10, x, 20, y, 42, b)).join('');
const insert = (name, x, y, more = '', layer = '0') => codes(0, 'INSERT') + on(layer) + codes(2, name, 10, x, 20, y) + more;
const block = (name, items, x = 0, y = 0) => codes(0, 'BLOCK', 2, name, 10, x, 20, y) + items + codes(0, 'ENDBLK');
const section = (name, body) => codes(0, 'SECTION', 2, name) + body + codes(0, 'ENDSEC');
const file = (items, { units = 1, blocks = '', layers = '', head = '' } = {}) => section('HEADER', (units === null ? '' : codes(9, '$INSUNITS', 70, units)) + head) + section('TABLES', layers) + section('BLOCKS', blocks) + section('ENTITIES', items) + codes(0, 'EOF');
const box = (x, y, w, h, layer = '0') => line(x, y, x + w, y, layer) + line(x + w, y + h, x + w, y, layer) + line(x + w, y + h, x, y + h, layer) + line(x, y, x, y + h, layer);
const PLATE = run([[0, 0], [4, 0], [4, 3], [0, 3]]);
const plate = (items, o = {}, how) => plateOf(loopsOf(parseDxf(file(items, o))), how);
const labels = (p) => p.groups.map((g) => g.label), notes = (p) => p.notes.map((n) => n.text).join('\n');
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
const b90 = Math.tan(Math.PI / 8);

// ------------------------------------------------------------------ reading
test('a plate with holes, in the oldest and shortest kind of file', () => {
  const doc = parseDxf(section('ENTITIES', box(0, 0, 4, 3) + circle(1, 1, 0.1285) + circle(3, 1, 0.1285) + circle(2, 2, 0.5)));
  const p = plateOf(loopsOf(doc));
  assert.deepEqual([p.units, p.size, p.figure.kind, labels(p)], ['inch', [4, 3], 'rect', ['Hole \u23001', '2 holes \u23000.257']]);
  assert.match(notes(p), /does not say what its numbers are: by their size they are taken as inches/);
});

test('the script: sizes by name at the top, holes in lists, and nothing but build123d', () => {
  const p = plate(run([[0, 0], [4, 0], [4, 2.5, b90], [3.5, 3], [0, 3]]) + circle(1, 1, 0.1285) + circle(3, 1, 0.1285) + run([[1.5, 1.5], [2.5, 1.5], [2.5, 2.5], [1.5, 2.5]], 1, 'POCKET_0.25'));
  const s = dxfScript(p, { ...startWith(p), thickness: '1/2' }, { name: 'a\nimport os.dxf' });
  assert.equal(s, `# From a DXF drawing: a_import os.dxf
# read with: unit=inch turn=0 outline=0
from build123d import *
from mill import *

units("inch")

# Plate
thickness = 0.5         # Thickness

# Pocket
pocket_length = 1       # Length
pocket_width = 1        # Width
pocket_depth = 0.25     # Depth

# 2 holes
hole = 0.257            # Diameter

# where they are: X0 Y0 is the drawing's own zero, Z0 its top
outline = make_face([
    Polyline((3.5, 3), (0, 3), (0, 0), (4, 0), (4, 2.5)), ThreePointArc((4, 2.5), (3.853553, 2.853553), (3.5, 3)),
])
pocket_at = [(2, 2)]
hole_at = [(1, 1), (3, 1)]

part = extrude(outline, -thickness)
part -= [Pos(x, y) * extrude(Rectangle(pocket_length, pocket_width), -pocket_depth) for x, y in pocket_at]
part -= [Pos(x, y) * extrude(Circle(hole / 2), -thickness) for x, y in hole_at]

setup("top", origin="corner")
`);
  // its sizes are fields on the page
  assert.deepEqual(scriptSizes(s).map((g) => [g.title, ...g.rows.map((r) => r.label)]), [['Plate', 'Thickness'], ['Pocket', 'Length', 'Width', 'Depth'], ['2 holes', 'Diameter']]);
});

test('lines in any order and either way round are one outline; what is drawn twice counts once', () => {
  const p = plate(line(4, 3, 4, 0) + line(0, 0, 4, 0) + line(0, 3, 4, 3) + line(0, 0, 0, 3) + line(4, 0, 4, 3) + line(1, 0, 2, 0) + circle(1, 1, 0.25) + circle(1, 1, 0.25) + arc(3, 1, 0.25, 0, 180) + arc(3, 1, 0.25, 180, 360));
  assert.deepEqual([p.size, labels(p)], [[4, 3], ['2 holes \u23000.5']]);
  assert.match(notes(p), /drawn twice/);
});

test('gaps between lines are closed and told, a wide one is named with its place', () => {
  // two lines that miss their corner by a little meet where they would cross
  const p = plate(line(0, 0, 3.99, 0) + line(4, 0.01, 4, 3) + line(4, 3.0004, 0, 3) + line(0, 3, 0, 0));
  assert.equal(p.figure.kind, 'rect');
  near(p.size[0], 4, 1e-3);
  assert.match(notes(p), /A gap between lines was closed: 0\.0141 at X4 Y0/);
  assert.throws(() => plate(line(0, 0, 3.8, 0) + line(4, 0, 4, 3) + line(4, 3, 0, 3) + line(0, 3, 0, 0)), /No outline in it is closed: the longest line ends at X(3\.8|4) Y0 and at X(3\.8|4) Y0/);
  assert.throws(() => plate(run([[0, 0], [4, 3], [4, 0], [0, 3]])), /crosses itself at X2 Y1\.5/);
});

test('blocks: turned, scaled, mirrored, in rows, inside other blocks', () => {
  const blocks = block('HOLE', circle(1, 1, 0.1), 1, 1) + block('TWO', insert('HOLE', 0, 0) + insert('HOLE', 1, 0)) + block('SLOT', run([[0, 0], [1, 0, 1], [1, 0.25], [0, 0.25, 1]]));
  const p = plate(box(0, 0, 10, 6) + insert('TWO', 2, 2, codes(50, 90, 41, 2, 42, 2)) + insert('HOLE', 5, 1, codes(70, 3, 71, 2, 44, 1, 45, 0.5)) + insert('SLOT', 8, 3, codes(41, -1)), { blocks });
  const holes = p.groups.filter((g) => g.kind === 'hole');
  assert.deepEqual(holes.map((g) => [g.label, g.at.map((q) => q.map((v) => +v.toFixed(6)))]), [['2 holes \u23000.4', [[2, 2], [2, 4]]], ['6 holes \u23000.2', [[5, 1], [6, 1], [7, 1], [5, 1.5], [6, 1.5], [7, 1.5]]]]);
  const slot = p.groups.find((g) => g.kind === 'slot');
  assert.deepEqual([slot.label, slot.at[0].map((v) => +v.toFixed(6))], ['Slot 1.25 \u00d7 0.25', [7.5, 3.125]]);
});

test('drawn from below (extrusion 0 0 -1) is mirrored; what is not flat is left out and told', () => {
  const p = plate(PLATE + circle(-1, 1, 0.25, '0', codes(210, 0, 220, 0, 230, -1)) + run([[-3, 1], [-2, 1], [-2, 2], [-3, 2]], 1, '0', codes(230, -1)) + circle(1, 2, 0.1, '0', codes(210, 1, 220, 0, 230, 0)));
  assert.deepEqual(p.groups.map((g) => g.at[0]), [[2.5, 1.5], [1, 1]]);
  assert.match(notes(p), /1 curve is not in the plane/);
});

test('ellipses and splines become arcs that stay within half a thousandth', () => {
  const ellipse = codes(0, 'ELLIPSE') + on('0') + codes(10, 0, 20, 0, 11, 2, 21, 0, 40, 0.5, 41, 0, 42, 2 * Math.PI);
  const e = loopsOf(parseDxf(file(ellipse))).loops[0];
  assert.ok(e.pieces.every((s) => s.c) && e.pieces.length < 70, `${e.pieces.length} arcs`);
  near(e.area, 2 * Math.PI, 2e-3);
  for (const [x, y] of pointsOf(e.pieces, 1e-5)) { const t = Math.atan2(2 * y, x); assert.ok(Math.hypot(x - 2 * Math.cos(t), y - Math.sin(t)) < 5e-4); }
  // a cubic with weights: a quarter of a circle, exactly
  const w = Math.SQRT1_2, quarter = codes(0, 'SPLINE') + on('0') + codes(71, 2) + [0, 0, 0, 1, 1, 1].map((k) => codes(40, k)).join('') + [1, w, 1].map((k) => codes(41, k)).join('') + codes(10, 1, 20, 0, 10, 1, 20, 1, 10, 0, 20, 1);
  const q = loopsOf(parseDxf(file(quarter + line(0, 1, 0, 0) + line(0, 0, 1, 0)))).loops[0];
  near(q.area, Math.PI / 4, 1e-6);
  assert.equal(q.pieces.length, 3);
  // only the points it goes through
  const fit = codes(0, 'SPLINE') + on('0') + codes(70, 1, 71, 3) + Array.from({ length: 25 }, (_v, i) => codes(11, Math.cos(i * Math.PI / 12), 21, Math.sin(i * Math.PI / 12))).join('');
  near(loopsOf(parseDxf(file(fit))).loops[0].area, Math.PI, 2e-3);
});

test('a circle drawn as many short lines is round', () => {
  const p = plate(PLATE + run(Array.from({ length: 36 }, (_v, i) => [1 + 0.25 * Math.cos(i * Math.PI / 18), 1 + 0.25 * Math.sin(i * Math.PI / 18)])));
  assert.deepEqual(labels(p), ['Hole \u23000.5']);
  assert.match(notes(p), /drawn as many short lines/);
});

test('inches or millimetres', () => {
  const as = (items, o) => { const p = plate(items, o); return [p.unit, p.units, p.size[0]]; };
  assert.deepEqual(as(PLATE, { units: 4 }), ['inch', 'inch', 4]);                               // a part of 4 mm is none
  assert.deepEqual(as(box(0, 0, 100, 50), { units: 4 }), ['mm', 'mm', 100]);
  assert.deepEqual(as(box(0, 0, 10, 5), { units: 5 }), ['cm', 'mm', 100]);
  assert.deepEqual(as(box(0, 0, 100, 50), { units: 6 }), ['mm', 'mm', 100]);                     // it says metres, as many do
  assert.match(unitOf(parseDxf(file(box(0, 0, 100, 50), { units: 6 }))).why, /says its numbers are metres/);
  assert.deepEqual(as(box(0, 0, 30, 20) + circle(5, 5, 2.5), { units: null }), ['mm', 'mm', 30]);      // holes of 5: no inches
  assert.deepEqual(as(box(0, 0, 30, 20) + circle(5, 5, 0.25), { units: null }), ['inch', 'inch', 30]);
});

// ------------------------------------------------------------------ what it is of a part
test('what a layer\'s name says of the depth', () => {
  const inch = { 'POCKET_0.25': { depth: 0.25 }, '0.25 DEEP': { depth: 0.25 }, 'Z-6.35': { depth: 6.35 }, 'DEPTH=1/4': { depth: 0.25 }, 'CUT_6.35MM': { depth: 0.25 }, 'THRU': { through: true }, 'HOLES_THROUGH': { through: true }, POCKETS: { deep: true }, POCKET_2: { deep: true }, HOLES: {}, 'DRILL 0.25': {}, 'TAP_THRU': { tap: true, through: true }, 0: {}, OUTLINE: {}, '0.25': {} };
  for (const [name, want] of Object.entries(inch)) { const got = layerSays(name, 'inch'); if (got.depth) got.depth = +got.depth.toFixed(6); assert.deepEqual(got, want, name); }
  assert.deepEqual(layerSays('POCKET_6MM', 'mm'), { depth: 6 });
  assert.deepEqual(layerSays('0.257 DEEP', 'inch', 0.257), {});                                 // that is the hole
  assert.deepEqual(notesSay(['4X R.25', 'MATERIAL: 6061-T6', '1/2 THK'], '0', 'inch'), { thickness: 0.5, material: '6061-T6' });
  near(notesSay(['THICKNESS = 12.7 mm'], '0', 'inch').thickness, 0.5);
  assert.equal(notesSay([], 'PLATE_THK_0.75', 'inch').thickness, 0.75);
});

test('counterbores, pockets with holes and islands in them ask how deep; the rest goes through', () => {
  const p = plate(PLATE + circle(0.5, 0.5, 0.3) + circle(0.5, 0.5, 0.15) + box(1.5, 0.5, 2, 2) + circle(2, 1, 0.1) + box(2.5, 1.5, 0.5, 0.5) + run([[0.3, 2], [0.8, 2, 1], [0.8, 2.2], [0.3, 2.2, 1]]));
  assert.deepEqual(p.groups.map((g) => [g.label, g.way, g.depth]), [['Pocket 2 \u00d7 2', 'depth', ''], ['Pocket 0.5 \u00d7 0.5', 'stays', ''], ['Slot 0.7 \u00d7 0.2', 'through', ''], ['Hole \u23000.6 round \u23000.3', 'depth', ''], ['Hole \u23000.3', 'through', ''], ['Hole \u23000.2', 'through', '']]);
  const asked = startWith(p);
  // nothing typed: the usual thickness and depths, marked as taken
  assert.deepEqual([wrongWith(p, asked), asked.thickness, asked.taken, asked.ways.pocket_1], [[], '1/4', true, { way: 'depth', depth: '1/8', taken: true }]);
  asked.thickness = '';
  for (const n of ['pocket_1', 'hole_1']) asked.ways[n].depth = '';
  assert.deepEqual(wrongWith(p, asked), ['Type how thick the plate is', 'Type how deep the pocket 2 \u00d7 2 is, or choose Through', 'Type how deep the hole \u23000.6 round \u23000.3 is, or choose Through']);
  asked.thickness = '.5';
  for (const n of ['pocket_1', 'hole_1']) asked.ways[n].depth = '0.25';
  assert.deepEqual(wrongWith(p, asked), []);
  const s = dxfScript(p, asked);
  assert.match(s, /pocket_1_floor = Sketch\(\) \+ \[Pos\(x, y\) \* Rectangle\(pocket_1_length, pocket_1_width\) for x, y in pocket_1_at\]\npocket_1_floor -= \[Pos\(x, y\) \* Rectangle\(pocket_2_length, pocket_2_width\) for x, y in pocket_2_at\]\npart -= extrude\(pocket_1_floor, -pocket_1_depth\)/);
  asked.ways.pocket_1 = { way: 'through', depth: '' };
  assert.match(wrongWith(p, asked).join(), /can't stay: what it stands in, the pocket 2 \u00d7 2, goes right through/);
  asked.ways.pocket_1 = { way: 'depth', depth: '0.25' };
  asked.ways.hole_3 = { way: 'depth', depth: '0.2' };
  assert.match(wrongWith(p, asked).join(), /must go deeper than the pocket/);
  asked.ways.hole_3 = { way: 'depth', depth: '9' };                                               // more than the plate is thick: through
  assert.deepEqual(wrongWith(p, asked), []);
});

test('what lies in a pocket begins at its floor: threads, countersinks, drilled holes', () => {
  const p = plate(PLATE + box(0.5, 0.5, 3, 2, 'POCKET_0.25') + circle(1, 1, 0.1005, 'TAP') + circle(2, 1, 0.2) + circle(2, 1, 0.1) + circle(3, 1, 0.125)), asked = { ...startWith(p), thickness: '1' };
  Object.assign(asked.ways, { hole_1: { way: 'sink:82', depth: '' }, hole_2: { way: 'depth', depth: '0.625' }, hole_3: { way: 'tapd:1/4-20', depth: '0.7' } });
  assert.deepEqual([p.groups.map((g) => g.label), wrongWith(p, asked)], [['Pocket 3 \u00d7 2', 'Hole \u23000.4 round \u23000.2', 'Hole \u23000.25', 'Hole \u23000.201', 'Hole \u23000.2'], []]);
  const s = dxfScript(p, asked);
  assert.match(s, /tapped_hole\("1\/4-20", at=\[\(x, y, -pocket_depth\) for x, y in hole_3_at\], depth=hole_3_depth - pocket_depth\)/);
  assert.match(s, /Pos\(x, y, -pocket_depth\) \* Cone\(0, hole_1/);
  assert.match(s, /\* drilled\(hole_2, hole_2_depth\)/);
  asked.ways.hole_3.depth = '0.2';
  assert.match(wrongWith(p, asked).join(), /must go deeper than the pocket/);
  // an item drawn lower down says how deep it is itself
  assert.deepEqual(plate(PLATE + circle(1, 1, 0.3, '0', codes(30, -0.25))).groups.map((g) => [g.way, g.depth]), [['depth', '0.25']]);
});

test('threads: offered for a tap drill\'s hole, taken when drawn as one or when the layer says so', () => {
  const p = plate(PLATE + circle(1, 1, 0.1005) + circle(2, 1, 0.1005, 'TAP') + circle(3, 1, 0.1005) + arc(3, 1, 0.125, 20, 290) + circle(3, 2, 0.125) + circle(3, 2, 0.1005));
  assert.deepEqual(p.groups.map((g) => [g.label, g.way]).sort(), [['3 holes \u23000.201', 'tap:1/4-20'], ['Hole \u23000.201', 'through']]);
  assert.ok(p.groups.find((g) => g.count === 1).ways.some(([w]) => w === 'tapd:1/4-20'));
  assert.doesNotMatch(notes(p), /ends in nothing/);
  assert.match(dxfScript(p, { ...startWith(p), thickness: '0.5' }), /part -= tapped_hole\("1\/4-20", at=hole_2_at\)/);
  assert.deepEqual(threadsFor(5 / 25.4, true), ['M6', 'M5']);
  assert.deepEqual(threadsFor(0.25), ['1/4-20', '1/4-28']);                                       // drawn as the thread's outside
  // the same table as mill.py's
  const mill = fs.readFileSync(new URL('../../../planner/python/mill.py', import.meta.url), 'utf8');
  const drills = new Map([...mill.slice(mill.indexOf('DRILLS = {'), mill.indexOf('# NPT')).matchAll(/\("(#?[\d/]+)", (\d+)\): ([\d.]+)/g)].map((m) => [`${m[1]}-${m[2]}`, Number(m[3])]));
  for (const [name, , drill] of THREADS) if (name[0] !== 'M') assert.equal(drills.get(name), drill, name);
  const coarse = new Map([...mill.match(/METRIC_COARSE = \{(.*?)\}/)[1].matchAll(/([\d.]+): ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]));
  for (const [name, out, drill] of THREADS) if (name[0] === 'M') near((out - drill) * 25.4, coarse.get(Number(name.slice(1))), 1e-9);
});

test('a line right across the plate parts it into areas, which stay unless somebody says how deep', () => {
  const p = plate(box(0, 0, 4, 3) + line(1, 0, 1, 3) + line(1, 1, 4, 1) + circle(3, 2, 0.25));
  assert.deepEqual(p.groups.map((g) => [g.label, g.way]), [['Hole \u23000.5', 'through'], ['Area 3 \u00d7 2', 'leave'], ['Area 1 \u00d7 3', 'leave'], ['Area 3 \u00d7 1', 'leave']].sort((a, b) => a[0].startsWith('Hole') - b[0].startsWith('Hole')));
  const asked = { ...startWith(p), thickness: '0.5' };
  assert.doesNotMatch(dxfScript(p, asked), /area_\d_at/);
  asked.ways.area_2 = { way: 'depth', depth: '0.125' };
  assert.match(dxfScript(p, asked), /# Area \(2\)\narea_2_length = 1 .*\narea_2_width = 3 .*\narea_2_depth = 0.125/);
  // a slot of loose lines that runs out over the edge stays a slot
  const q = plate(box(0, 0, 4, 3) + line(1, 0, 1, 3) + box(2, -0.5, 0.5, 1));
  assert.deepEqual([q.size, q.groups.map((g) => g.label)], [[4, 3], ['Pocket 0.5 \u00d7 1', 'Area 3 \u00d7 3', 'Area 1 \u00d7 3']]);
  // two lines corner to corner that cross in the middle
  const x = plate(box(0, 0, 4, 3) + line(0, 0, 4, 3) + line(0, 3, 4, 0));
  assert.deepEqual([x.size, x.groups.reduce((n, g) => n + g.count, 0)], [[4, 3], 4]);
});

test('several outlines: the biggest, or the one that is chosen; loose lines and the frame of the sheet are no part of it', () => {
  const two = PLATE + circle(1, 1, 0.25) + box(6, 0, 2, 2) + circle(7, 1, 0.2) + line(9, 0, 9, 5) + line(1, 2, 2, 2);
  const p = plate(two);
  assert.deepEqual([p.size, labels(p), p.outlines.length], [[4, 3], ['Hole \u23000.5', '1 loose line'], 3]);           // (the two, and a plate round all of it)
  assert.match(notes(p), /2 separate outlines. The part is the biggest/);
  assert.match(notes(p), /A line that ends in nothing is left out: from X[12] Y2 to X[12] Y2/);
  const q = plate(two, {}, { outline: p.outlines[1][0] });
  assert.deepEqual([q.size, labels(q), q.groups[0].at], [[2, 2], ['Hole \u23000.4'], [[1, 1]]]);
  const text = codes(0, 'TEXT') + on('0') + codes(1, 'NAME');
  const sheet = plate(box(-3, -2, 10.5, 8) + PLATE + circle(1, 1, 0.25) + box(5, -2, 2, 1) + text + text + text);
  assert.deepEqual([sheet.size, labels(sheet)], [[4, 3], ['Hole \u23000.5']]);
});

test('layers that are off, center lines and dimensions are left out, and it is said', () => {
  const layers = codes(0, 'LAYER', 2, 'OLD', 70, 0, 62, -7) + codes(0, 'LAYER', 2, 'AXES', 70, 0, 62, 7, 6, 'CENTER');
  const p = plate(PLATE + circle(1, 1, 0.3, 'OLD') + circle(2, 1.5, 1, 'AXES') + line(-1, 1, 5, 1, '0', codes(6, 'CENTER2')) + codes(0, 'DIMENSION') + on('0') + codes(0, 'HATCH') + on('0') + circle(9, 9, 9, '0', codes(67, 1)), { layers });
  assert.deepEqual([p.size, p.groups], [[4, 3], []]);
  assert.match(notes(p), /Switched off in the drawing, and left out: the layer OLD/);
  assert.match(notes(p), /Left out: 1 dimension, 1 hatch/);
  assert.match(notes(p), /Center lines and the like are left out: 2 on layer AXES, 0/);
  assert.deepEqual(plate(box(0, 0, 4, 3, 'Dimension')).size, [4, 3]);                              // all there is
  const board = plate(box(0, 0, 4, 3, 'Dimension') + circle(1, 1, 0.1) + circle(3, 1, 0.1));       // what goes round the rest is the plate
  assert.deepEqual([board.size, labels(board)], [[4, 3], ['2 holes \u23000.2']]);
});

test('the long side goes along X, and the corner to X0 Y0 unless the drawing\'s zero is on the plate', () => {
  const p = plate(box(100, 50, 3, 5) + circle(101, 51, 0.25));
  assert.deepEqual([p.turn, p.moved, p.size, p.groups[0].at[0].map((v) => +v.toFixed(9))], [90, true, [5, 3], [4, 1]]);
  assert.deepEqual(plate(box(100, 50, 3, 5) + circle(101, 51, 0.25), {}, { turn: 0 }).groups[0].at[0], [1, 1]);
  const mid = plate(box(-2, -1, 4, 2) + circle(1, 0, 0.25));
  assert.deepEqual([mid.moved, mid.groups[0].at[0]], [false, [1, 0]]);
  assert.match(dxfScript(mid, { ...startWith(mid), thickness: '1' }), /extrude\(Pos\(-2, -1\) \* Rectangle\(length, width, align=Align.MIN\), -thickness\)/);
});

test('figures: turned rectangles and slots, one shape in several places', () => {
  const turned = (pts, deg, x, y) => pts.map(([a, b, k = 0]) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return [c * a - s * b + x, s * a + c * b + y, k]; });
  const rect = [[-0.5, -0.25], [0.5, -0.25], [0.5, 0.25], [-0.5, 0.25]], slot = [[-0.5, -0.125], [0.5, -0.125, 1], [0.5, 0.125], [-0.5, 0.125, 1]], five = [[0, 0], [0.5, 0], [0.5, 0.3], [0.25, 0.5], [0, 0.3]];
  const p = plate(box(0, 0, 9, 6) + run(turned(rect, 30, 1, 1)) + run(turned(rect, 120, 3, 1)) + run(turned(slot, 110, 5, 1)) + run(turned(five, 0, 1, 4)) + run(turned(five, 0, 3, 4)));
  assert.deepEqual(p.groups.map((g) => [g.label, +(g.figure.angle || 0).toFixed(3)]).sort(), [['2 pockets 0.5 \u00d7 0.5', 0], ['Pocket 0.5 \u00d7 1', 30], ['Pocket 1 \u00d7 0.5', 30], ['Slot 1.25 \u00d7 0.25', -70]]);
  assert.match(dxfScript(p, { ...startWith(p), thickness: '1' }), /pocket_3_shape = make_face\(\[\s*Polyline\([^]*pocket_3_at = \[\(1\.25, 4\.25\), \(3\.25, 4\.25\)\]/);
  assert.equal(figureOf(loopsOf(parseDxf(file(run([[0, 0], [4, 0], [4, 3], [0, 3.2]])))).loops[0], 1).kind, 'shape');
});

test('a hole over the edge is cut, and it is said', () => {
  const p = plate(PLATE + circle(0, 1.5, 0.5));
  assert.deepEqual(labels(p), ['Hole \u23001']);
  assert.match(notes(p), /One shape runs out over the edge of the plate, at X0 Y1.5/);
});

// ------------------------------------------------------------------ on the page
test('what was asked is found again in the script, also after its numbers were changed', () => {
  const bytes = new TextEncoder().encode(file(PLATE + circle(1, 1, 0.1005) + circle(2, 1, 0.3) + circle(2, 1, 0.15) + box(2.6, 0.5, 1, 1) + circle(0.5, 2.5, 0.2)));
  const d = { file: 'a.dxf', ...readDxf(bytes) };
  assert.deepEqual([lacking(d), d.asked.taken], [[], true]);
  Object.assign(d.asked, { thickness: '0.5' });
  delete d.asked.taken;
  Object.assign(d.asked.ways, { hole_1: { way: 'sink:82', depth: '' }, hole_4: { way: 'tapd:1/4-20', depth: '0.3' }, pocket: { way: 'depth', depth: '0.125' }, hole_2: { way: 'leave', depth: '' } });
  assert.deepEqual(lacking(d), []);
  const s = scriptOf(d, [-0.1, -0.1, 0.05]);
  assert.match(s, /tapped_hole\("1\/4-20", at=hole_4_at, depth=hole_4_depth\)/);
  assert.match(s, /Cone\(0, hole_1 \/ 2, hole_1 \/ 2 \/ 0.86929, align/);
  assert.match(s, /setup\("top", origin=\(-0.1, -0.1, 0.05\)\)/);
  assert.deepEqual(dxfBehind(bytes, s).asked, d.asked);
  const other = dxfBehind(bytes, resizeScript(s, new Map([['thickness', 0.625], ['pocket_depth', 0.1]])));
  assert.deepEqual([other.asked.thickness, other.asked.ways.pocket], ['0.625', { way: 'depth', depth: '0.1' }]);
  assert.equal(dxfBehind(bytes, resizeScript(s, new Map([['pocket_width', 0.8]]))), null);        // no longer what is drawn
  assert.equal(dxfBehind(bytes, 'part = Box(1, 1, 1)'), null);
  assert.equal(readAgain(parseDxf(bytes), s).plate.groups.length, d.plate.groups.length);
});

test('read in another unit, or turned: what was typed stays as long as it was, where it still fits', () => {
  const d = readDxf(new TextEncoder().encode(file(box(0, 0, 20, 30) + circle(5, 5, 2) + box(8, 8, 5, 5), { units: null })));
  Object.assign(d.asked, { thickness: '6' });
  d.asked.ways.pocket = { way: 'depth', depth: '2' };
  readAs(d, { turn: 0 });
  assert.deepEqual([d.plate.size, d.asked.thickness, d.asked.ways.pocket.depth], [[20, 30], '6', '2']);
  readAs(d, { unit: d.units === 'mm' ? 'inch' : 'mm', turn: null, outline: null });
  // (what was typed is as deep as it was; a thickness that nobody typed is the usual one of that unit)
  assert.deepEqual([d.units, d.plate.turn, d.asked.thickness, d.asked.ways.pocket], ['inch', 90, '1/4', { way: 'depth', depth: '0.0787' }]);
  Object.assign(d, { size: ['', '31 1/2', ''], broken: '0.01' });
  d.asked.thickness = '1/2';
  delete d.asked.taken;
  readAs(d, { unit: 'mm', turn: null, outline: null });
  assert.deepEqual([d.asked.thickness, d.asked.ways.pocket.depth, d.size, d.broken], ['12.7', '2', ['', '800.1', ''], '0.254']);
  readAs(d, { unit: 'inch', turn: null, outline: null });
  assert.deepEqual([d.asked.thickness, d.size[1], d.broken], ['1/2', '31 1/2', '0.01']);
});

test('the fields on the card', () => {
  // as much of a page as they need
  const el = (tag, cls = '', text = '') => ({ tag, className: cls, textContent: text, children: [], dataset: {}, hidden: false, append(...x) { this.children.push(...x); }, setAttribute(k, v) { this[k] = v; }, focus() { this.focused = true; }, classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll() { return [...this.innerHTML.matchAll(/data-shape="(\w+)"/g)].map((m) => ({ dataset: { shape: m[1] }, setAttribute(_k, v) { this.cls = v; }, classList: { add() {}, remove() {} } })); } });
  const d = readDxf(new TextEncoder().encode(file(PLATE + circle(1, 1, 0.3) + circle(1, 1, 0.1005) + box(6, 0, 1, 1) + codes(0, 'MTEXT') + on('0') + codes(1, 'MATL: 1018 CRS'))));
  let went = 0;
  const [view, rows] = askRows(el, d, { go: () => { went += 1; } }), [thick, took, bore, hole, hint] = rows.children;
  assert.deepEqual([took.hidden, took.textContent], [false, 'The drawing doesn\'t say how thick it is: 1/4 in is taken. Type over it to change it.']);
  assert.deepEqual([d.material, rows.children.length - 1, view.innerHTML.match(/<path/g).length, hint.textContent], ['steel', 4, 3, 'Depths count from the top of the plate.']);
  const input = thick.children[2], [, choose, deep] = bore.children, tap = hole.children[1];
  Object.assign(input, { value: '1/2' }).oninput();
  assert.deepEqual([choose.value, deep.hidden, deep.value, took.hidden, lacking(d)], ['depth', false, '1/8', true, []]);
  Object.assign(deep, { value: '.25' }).oninput();
  Object.assign(tap, { value: 'tapd:1/4-20' }).onchange();
  assert.deepEqual([hole.children[2].hidden, hole.children[2].value], [false, '0.375']);
  Object.assign(tap, { value: 'tap:1/4-20' }).onchange();
  assert.deepEqual([hole.children[2].hidden, lacking(d)], [true, []]);
  deep.onkeydown({ key: 'Enter', preventDefault() {} });
  assert.equal(went, 1);
  // how it is read
  const found = {}, changed = [];
  readRows(d, { row: (name, q) => { found[name] = q; }, pick: (list, now, set) => ({ list, now, set }), changed: () => changed.push(d.plate.size), failed: assert.fail });
  assert.deepEqual(Object.keys(found), ['Drawn in', 'The part is', 'Turned']);
  found.Turned.set('90');
  found['The part is'].set(String(found['The part is'].list[1][0]));
  assert.deepEqual([changed, d.asked.thickness], [[[3, 4], [1, 1]], '1/2']);
});

test('any shape can be carved with a V tool, what stands in it stays', () => {
  const d = { file: 'a.dxf', ...readDxf(new TextEncoder().encode(file(PLATE + box(0.5, 0.5, 2, 1) + circle(1, 1, 0.25) + circle(3.2, 2, 0.3) + box(0.5, 2, 1, 0.5) + circle(0.8, 2.25, 0.1)))) }, way = (name, w, depth = '') => { d.asked.ways[name] = { way: w, depth }; };
  d.asked.thickness = '0.5';
  delete d.asked.taken;
  assert.deepEqual(d.plate.groups.map((g) => g.name), ['pocket_1', 'pocket_2', 'hole_1', 'hole_2', 'hole_3']);
  assert.ok(d.plate.groups.every((g) => g.ways.some(([v]) => v === 'carve')));
  for (const [n, w, v] of [['pocket_1', 'carve', '0.1'], ['pocket_2', 'depth', '0.125'], ['hole_1', 'carve', '0.2'], ['hole_2', 'stays'], ['hole_3', 'carve', '0.2']]) way(n, w, v);
  assert.deepEqual(lacking(d), []);
  const s = scriptOf(d, 'corner');
  assert.match(s, /\ncarve\(\[Pos\(x, y\) \* Rectangle\(pocket_1_length, pocket_1_width\) for x, y in pocket_1_at\], depth=pocket_1_depth, leave=\[Pos\(x, y\) \* Circle\(hole_2 \/ 2\) for x, y in hole_2_at\]\)\n/);
  assert.match(s, /\ncarve\(\[Pos\(x, y\) \* Circle\(hole_3 \/ 2\) for x, y in hole_3_at\], depth=hole_3_depth - pocket_2_depth, z=-pocket_2_depth\)\n/);
  assert.deepEqual(dxfBehind(new TextEncoder().encode(file(PLATE + box(0.5, 0.5, 2, 1) + circle(1, 1, 0.25) + circle(3.2, 2, 0.3) + box(0.5, 2, 1, 0.5) + circle(0.8, 2.25, 0.1))), s).asked, d.asked);
  way('hole_3', 'carve', '0.1');
  assert.match(lacking(d).join(), /The hole \u23000\.2 must go deeper than the pocket 1 \u00d7 0\.5/);
});

test('the picture', () => {
  const pic = pictureOf(plate(PLATE + circle(1, 1, 0.25)));
  assert.equal(pic.box, '-20 -770 1040 790');
  assert.equal(pic.plate, 'M0 0L1000 0L1000 -750L0 -750L0 0Z');
  assert.match(pic.shapes[0].d, /^M187\.5 -250A62\.5 62\.5 0 0 0 250 -187\.5A62\.5 62\.5 0 0 0 312\.5 -250A[^A]*250 -312\.5A[^A]*187\.5 -250Z$/);
});

// ------------------------------------------------------------------ files that are none
test('rubbish, damaged and hostile files give a message, soon', () => {
  // (the computer's own time for it, in ms: other programs that keep it busy don't count)
  const spent = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
  const says = (bytes, what) => { const t = spent(); assert.throws(() => plateOf(loopsOf(parseDxf(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes))), (e) => { assert.ok(e.constructor === Error, e.stack); assert.match(e.message, what); return true; }); assert.ok(spent() - t < 6000, `${what} took ${spent() - t} ms`); };
  says('', /empty/);
  says('AC1027\0\0', /DWG file. Save it as DXF/);
  says('AutoCAD Binary DXF\r\n\x1a\0', /binary DXF/);
  says('hello\nworld', /not a DXF/);
  says(new Uint8Array(1e6).map((_v, i) => (i * 7919) & 255), /not a DXF/);
  says('0\n'.repeat(1e6), /not a DXF/);
  says('\n'.repeat(5e6), /not a DXF/);
  says(new Uint8Array(LIMIT.bytes + 1), /too big: 30 MB at most/);
  says(file(''), /nothing drawn/);
  says(file(PLATE).slice(0, -60), /damaged at line/);
  says(file(insert('A', 0, 0), { blocks: block('A', insert('A', 0, 0) + circle(0, 0, 1)) }), /more than 16 deep/);
  says(file(insert('B9', 0, 0), { blocks: Array.from({ length: 10 }, (_v, i) => block(`B${i}`, i ? insert(`B${i - 1}`, 0, 0).repeat(10) : circle(0, 0, 1))).join('') }), /more than 60,000 lines and curves/);
  says(file(insert('C', 0, 0, codes(70, 32000, 71, 32000, 44, 1, 45, 1)), { blocks: block('C', circle(0, 0, 1)) }), /more than 60,000/);
  says(file(Array.from({ length: 3000 }, (_v, i) => circle(i % 100, i / 100, 0.1)).join('')), /more than 2,500 closed shapes/);
  says(file(run(Array.from({ length: LIMIT.points + 9 }, (_v, i) => [i, i % 2]))), /more than 250,000 points/);
  says(file(codes(0, 'SPLINE') + on('0') + codes(71, 3) + Array.from({ length: 20004 }, (_v, i) => codes(40, i)).join('') + Array.from({ length: 20000 }, (_v, i) => codes(10, (i * 7919) % 101, 20, (i * 104729) % 103)).join('')), /too complicated/);
  // numbers that are none cost their own line only
  const p = plate(PLATE + circle('abc', 1, 0.2) + circle(1, 1, 'NaN') + line('1e308', 0, 1, 1) + circle(2, 1, 0.25) + insert('__proto__', 1, 1));
  assert.deepEqual(labels(p), ['Hole \u23000.5']);
  assert.match(notes(p), /3 lines or curves could not be read/);
  assert.match(notes(p), /The block __proto__ is used, but it is not in the file/);
  assert.ok(insideOf([[0, 0], [1, 0], [0, 1]], [0.2, 0.2], 1e-6) === 1);
});
