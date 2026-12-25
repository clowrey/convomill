// An outline of any lines and arcs in Build (page/build-by-hand/build_free.js): as a text, as a figure, its corners in the hand, in the form and in its script. test_build.py builds such parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { awayFree, facePoints, freeFigure, innerOf, nodesOf, pathOf, pathTimes, changedAt, pulledCorner, settled, withCorner, withoutCorner } from '../../../page/build-by-hand/build_free.js';
import { buildScript, copyShape, inUnits, look, newForm, newShape, readScript, whole } from '../../../page/build-by-hand/build_design.js';
import { grab, grips, shapeAt } from '../../../page/build-by-hand/build_hands.js';

const L = '0 0; 4 0; 4 1; 1.5 1 0.25; 1.5 3; 0 3 0.5', near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) < t, `${a} is not ${b}`);
const free = (path, w, h) => ({ ...newForm('inch'), plate: { ...newForm('inch').plate, form: 'free', path, w, h } });

test('its text and back; what is none is null', () => {
  assert.equal(pathOf(nodesOf(L)), L);
  assert.equal(pathOf(nodesOf('0 0 0 1; 2 0')), '0 0 0 1; 2 0');
  for (const no of ['', '1 2', 'a b; 1 2; 3 4', '0 0 1 1 1; 2 2; 3 3', '0 0; 1 0; 1 Infinity']) assert.equal(nodesOf(no), null, no);
  assert.equal(pathTimes('1 2 0.5; 3 4; 5 0 0 0.2', 2), '2 4 1; 6 8; 10 0 0 0.2');
});

test('as a figure: its room, its area, how far a point is from it, in whichever way round it was drawn', () => {
  for (const path of [L, pathOf([...nodesOf(L)].reverse())]) {
    const f = freeFigure(path, 4, 3, [2, 1.5]), corner = (r) => (1 - Math.PI / 4) * r * r;
    near(f.free.area, 4 + 3 - corner(0.5) + corner(0.25), 1e-6);
    near(awayFree(f, [2, 0.4]), -0.4); near(awayFree(f, [3, 2]), 1); near(awayFree(f, [4.3, 0.5]), 0.3);
    near(awayFree(f, [0.5, 2.5]), -0.5);
    for (const p of innerOf(f, 0.001)) assert.ok(awayFree(f, p) < 0, `${p}`);
  }
  // half round at one end; stretched to other sizes its radii stay
  const d = freeFigure('0 0; 2 0 0 1; 2 1', 2.5, 1, [0, 0]);
  near(d.free.area, freeFigure('0 1; 0 0; 2 0 0 1; 2 1', 2.5, 1, [0, 0]).free.area, 1.1);
  const big = freeFigure(L, 8, 6, [4, 3]);
  assert.deepEqual(big.free.nodes.map((n) => n.r), [0, 0, 0, 0.25, 0, 0.5]);
  near(Math.max(...big.free.pts.map((p) => p[0])), 8, 1e-6);
  assert.ok(freeFigure('0 0; 2 2; 2 0; 0 2', 2, 2, [0, 0]) === null || freeFigure('0 0; 2 2; 2 0; 0 2.4', 2, 2, [0, 0]).free.crossed);
  assert.equal(freeFigure(L, 4, 3, [2, 1.5]).free.short, false);
  assert.ok(freeFigure('0 0 1; 1 0 1; 1 1; 0 1', 1, 1, [0, 0]).free.short, 'two corners of radius 1 on a side of 1');
});

test('its corners: pulled, one more, one less', () => {
  const f = freeFigure(L, 4, 3, [2, 1.5]), k = f.free.nodes.findIndex((n) => Math.abs(n.x - 4) < 1e-9 && Math.abs(n.y) < 1e-9), got = pulledCorner(f, k, [5, 0]);
  near(got.w, 5); near(got.h, 3); near(got.mid[0], 2.5);
  assert.equal(nodesOf(withCorner(f, k).path).length, 7);
  assert.equal(nodesOf(withoutCorner(f, k).path).length, 5);
  assert.equal(withoutCorner(freeFigure('0 0; 1 0; 0 1', 1, 1, [0, 0]), 0), null);
  // a corner more on an arc: it stays where it was
  const d = freeFigure('0 0; 2 0 0 1; 2 1; 0 1', 2.5, 1, [0, 0]), arc = d.free.nodes.findIndex((n) => n.b), more = withCorner(d, arc);
  near(more.w, 2.5); near(freeFigure(more.path, more.w, more.h, [0, 0]).free.area, d.free.area, 1e-4);
  assert.ok(settled(nodesOf('0 0; 0 1; 1 0')).path);
  // two presses: on its edge one more, on a corner one less, elsewhere nothing
  assert.equal(nodesOf(changedAt(f, [2.5, 0.01], 0.05).path).length, 7);
  assert.equal(nodesOf(changedAt(f, [4, 0], 0.05).path).length, 5);
  assert.equal(changedAt(f, [2, 0.5], 0.05), null);
});

test('in the form: holes on it, beside it, an opening of any shape; the script has it by its points', () => {
  const f = free(L, '4', '3'), hole = (x, y) => ({ ...newShape('hole', f), lay: 'one', dia: '0.25', x: String(x), y: String(y) }), errors = (form) => look(form).wrong.filter((q) => !q.warn).map((q) => q.text);
  assert.deepEqual(errors({ ...f, shapes: [hole(3, 0.5), hole(0.75, 2)] }), []);
  assert.deepEqual(errors({ ...f, shapes: [hole(3, 2)] }), ['It lies beside the plate']);
  assert.deepEqual(errors({ ...f, shapes: [hole(3, 0.95)] }), ['It runs out over the edge of the plate']);
  const open = { ...newShape('pocket', f), form: 'free', path: '0 0; 1 0; 0.5 0.5 0.1', w: '1', h: '0.45', x: '2.5', y: '0.45', deep: 'through' };
  f.shapes = [hole(0.75, 2), open];
  assert.deepEqual(errors(f), []);
  const script = buildScript(f);
  for (const s of ['outline = drawn_face([', 'pocket_outline = drawn_face([', 'part = extrude(Pos(length / 2, width / 2) * outline, -thickness)', 'part -= Pos(pocket_x, pocket_y) * extrude(pocket_outline, -thickness)']) assert.ok(script.includes(s), s);
  const back = readScript(script);
  assert.deepEqual([back.plate.form, back.plate.path, back.shapes[1].path], ['free', L, open.path]);
  assert.equal(readScript(script.replace('length = 4', 'length = 5')).plate.w, '5');
  assert.equal(facePoints(look(f).plate.fig, look(f).plate.fig.at)[0], facePoints(look(f).plate.fig, look(f).plate.fig.at).at(-1), 'it ends where it begins');
  // wrong ones are said, not made
  assert.match(errors(free('0 0; 2 2; 2 0; 0 2.4', '2', '2.4'))[0] || '', /crosses itself|no closed outline/);
  assert.equal(whole({ plate: { form: 'free', path: 'nothing' }, shapes: [] }).plate.form, 'rect');
  assert.deepEqual(errors({ ...f, shapes: [{ ...newShape('tee', f), y: '0.5' }] }), ['A T-slot needs a plate with straight sides']);
  assert.ok(copyShape(f, 1).path);
  const mm = inUnits(f, 'mm');
  assert.deepEqual([mm.plate.w, mm.plate.path.split('; ')[1], errors(mm).length], ['101.6', '101.6 0', 0]);
});

test('in the big window: each corner is a grip, and what lies on the plate stays where it is', () => {
  const f = free(L, '4', '3');
  f.shapes = [{ ...newShape('hole', f), lay: 'one', dia: '0.25', x: '3', y: '0.5' }, { ...newShape('pocket', f), form: 'free', path: '0 0; 1 0; 0.5 0.5', w: '1', h: '0.5', x: '2', y: '0.5' }];
  const r = look(f), low = grips(r, -1).find((g) => /^c/.test(g.id) && Math.abs(g.at[0]) < 1e-6 && Math.abs(g.at[1]) < 1e-6), got = grab(r, -1, low.id, [-0.5, 0], { step: 0.05 });
  assert.deepEqual([got.set.w, got.set.h], ['4.5', '3']);
  near(got.shift[0], -0.5); near(got.shift[1], 0);
  assert.deepEqual(grips(r, 1).map((g) => g.id), ['c0', 'c1', 'c2', 'e', 'n', 'w', 's']);
  const on = grips(r, 1).find((g) => Math.abs(g.at[0] - 2) < 1e-6 && /^c/.test(g.id)), pulled = grab(r, 1, on.id, [2, 0.85], { step: 0.05 });
  assert.deepEqual([pulled.set.h, pulled.set.y], ['0.6', '0.55']);
  assert.equal(shapeAt(r, [2, 0.5]), 1);
  assert.equal(shapeAt(r, [1.6, 0.7]), -1, 'beside the triangle, in its room');
});

test('corners that make a line which crosses itself: short straight lines through the points instead', () => {
  const pts = Array.from({ length: 120 }, (_v, i) => { const a = i / 60 * Math.PI; return [50 * Math.cos(a), 30 * Math.sin(a) + (i % 30 === 7 ? 1 : 0)]; }), wrong = [{ x: -50, y: 0, r: 0, b: 0 }, { x: 50, y: 0, r: 0, b: 0 }, { x: -40, y: 30, r: 0, b: 0 }, { x: 40, y: 30, r: 0, b: 0 }], got = settled(wrong, pts, 0.25);
  assert.ok(Math.abs(got.w - 100) < 0.6 && Math.abs(got.h - 60) < 2, `${got.w} ${got.h}`);
  assert.equal(freeFigure(got.path, got.w, got.h, [0, 0]).free.crossed, false);
  assert.ok(nodesOf(got.path).length < 100);
});
