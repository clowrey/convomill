// Build by hand in the big window (page/build-by-hand/build_hands.js): steps, where things catch, grips, putting, which shape is pressed in 3D, going back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { look, newForm, newShape } from '../../../page/build-by-hand/build_design.js';
import { TOOLS, createPast, firstField, fromEdges, grab, grips, inView, linesIn, move, putAt, rayIn, shapeAt, shapeFor, shapeSeen, sizeWords, sizesOn, stepAt, toolFor, toolOf } from '../../../page/build-by-hand/build_hands.js';
import { KINDS, asks } from '../../../page/build-by-hand/build_design.js';

const form = (shapes, more = {}) => { const f = { ...newForm('inch'), ...more }; f.plate = { ...newForm(f.units).plate, ...(more.plate || {}) }; f.shapes = shapes.map(([kind, o]) => ({ ...newShape(kind, { ...f, shapes: [] }), ...o })); return f; };
const hole = (o) => ['hole', { lay: 'one', x: '1', y: '1', dia: '0.25', ...o }], pocket = (o) => ['pocket', { x: '2', y: '1.5', w: '1.6', h: '1', r: '0.25', ...o }];
const errors = (f) => look(f).wrong.filter((q) => !q.warn).map((q) => q.text), after = (f, i, set) => { const g = structuredClone(f); Object.assign(i < 0 ? g.plate : g.shapes[i], set); return look(g); };
const HOW = { step: 0.05, tol: 0.04 };

test('every kind of shape has a tool, and a field where the cursor goes', () => {
  const kinds = new Set(TOOLS.flatMap((t) => (t[2] ? [t[2]] : t[3].map((q) => q[2]))));
  assert.deepEqual([...kinds].sort(), Object.keys(KINDS).sort());
  const f = newForm('inch');
  for (const id of TOOLS.flatMap((t) => (t[2] ? [t[0]] : t[3].map((q) => q[0])))) {
    const s = shapeFor(f, id, [2, 1.5], null, HOW);
    assert.equal(toolFor(s), id);
    assert.equal(toolOf(id).kind, s.kind);
    assert.ok(asks(f, s).some((q) => q.key === firstField(s)), id);
    assert.deepEqual(errors({ ...f, shapes: [s] }), [], id);
  }
  for (const type of ['drill', 'thread', 'ream', 'cbore', 'csink']) for (const lay of ['one', 'row', 'grid', 'circle', 'corners']) { const s = { ...newShape('hole', f), type, lay }; assert.ok(asks(f, s).some((q) => q.key === firstField(s)), `${type} ${lay}`); }
});

test('it goes in 0.05 in or 1 mm; coarser on a big plate, finer when it is seen big or a key is held', () => {
  const inch = newForm('inch'), mm = newForm('mm');
  assert.deepEqual([4 / 700, 4 / 330, 24 / 700, 1 / 600].map((px) => stepAt(inch, px)), [0.05, 0.05, 0.25, 0.01]);
  assert.deepEqual([100 / 700, 600 / 700, 100 / 1500, 10 / 700].map((px) => stepAt(mm, px)), [1, 5, 0.5, 0.1]);
  assert.deepEqual([stepAt(inch, 4 / 700, true), stepAt(mm, 100 / 700, true)], [0.01, 0.5]);
});

test('a press puts it there, in steps, and smaller beside an edge; a pull says its size', () => {
  const f = newForm('inch'), at = (id, a, b) => shapeFor(f, id, a, b, HOW);
  const h = at('hole', [1.013, 0.988]);
  assert.deepEqual([h.lay, h.x, h.y, h.dia, h.deep], ['one', '1', '1', '0.25', 'through']);
  assert.equal(at('hole', [1, 1], [1.3, 1.4]).dia, '1');                          // from the middle outward
  const p = at('pocket', [0.52, 0.5], [2.11, 1.48]);
  assert.deepEqual([p.x, p.y, p.w, p.h, p.form], ['1.3', '1', '1.6', '1', 'rect']);
  assert.deepEqual(['w', 'h', 'x', 'y'].map((k) => at('pocket', [2.11, 1.48], [0.52, 0.5])[k]), [p.w, p.h, p.x, p.y]);          // from whichever corner
  const near = at('pocket', [0.5, 1.5]);
  assert.ok(Number(near.w) < 1 && Number(near.w) > 0.4, near.w);
  assert.deepEqual(errors({ ...f, shapes: [near] }), []);
  // a small one has corners that go with it
  const small = at('pocket', [1, 1], [1.4, 1.3]);
  assert.ok(Number(small.r || 0) < 0.15);
  assert.deepEqual(errors({ ...f, shapes: [small] }), []);
  const s = at('slot', [1, 1], [2.5, 1.04]);
  assert.deepEqual([s.w, s.angle, s.x, s.y], ['1.5', '', '1.75', '1']);            // nearly along X is along X
  const t = at('slot', [1, 1], [2, 1.5]);
  assert.deepEqual([t.angle, Number(t.w)], ['27', 1.1]);
  assert.deepEqual(errors({ ...f, shapes: [at('slot', [1, 1], [1.2, 1])] }), []);          // a short one gets narrower
  assert.deepEqual(['way', 'gap', 'x', 'y'].map((k) => at('row', [3.5, 1], [0.5, 1.1])[k]), ['x', '1', '0.5', '1']);
  assert.deepEqual(['way', 'gap'].map((k) => at('row', [1, 0.5], [1, 2.6])[k]), ['y', '0.7']);
  assert.equal(at('circle', [2, 1.5], [2, 2.4]).circle, '1.8');
  assert.deepEqual(['ix', 'iy'].map((k) => at('corners', [3.61, 2.58])[k]), ['0.4', '0.4']);
  assert.deepEqual([at('vee', [2, 1], [2.1, 2]).way, at('vee', [2, 1], [3, 1.1]).way, at('tee', [2, 1.5]).way], ['y', 'x', 'x']);
  // in a pocket it goes half as deep as there is metal
  assert.equal(shapeFor(form([pocket({ deep: 'depth', depth: '0.3' })]), 'slot', [2, 1.5], [2.4, 1.5], HOW).depth, '0.1');
  assert.equal(shapeFor(form([], { plate: { w: '' } }), 'hole', [1, 1], null, HOW), null);
});

test('a step lies at the edge that is pressed, or in the corner, and reaches as far as it is pulled', () => {
  const f = newForm('inch'), at = (a, b) => { const s = shapeFor(f, 'step', a, b, HOW); return [s.where, s.w, s.h]; };
  assert.deepEqual([at([2, 0.1])[0], at([2, 2.9])[0], at([0.1, 1.5])[0], at([3.9, 1.5])[0], at([3.9, 2.9])[0], at([0.1, 0.1])[0]], ['front', 'back', 'left', 'right', 'back right', 'front left']);
  assert.deepEqual(at([0, 0.52], [4, 0]).slice(0, 2), ['front', '0.5']);
  assert.deepEqual(at([3.2, 0.2], [4.3, 3.1]).slice(0, 2), ['right', '0.8']);
  assert.deepEqual(at([3, 2], [4, 3]), ['back right', '1', '1']);
  const g = { ...f, from: 'middle' }, s = shapeFor(g, 'step', [1, 0.5], [2, 1.5], HOW);
  assert.deepEqual([s.where, s.w, s.h], ['back right', '1', '1']);
  assert.deepEqual(errors({ ...g, shapes: [s] }), []);
});

test('a press catches as a pull does; letters are measured as high as a capital', () => {
  const f = form([hole({ x: '0.73', y: '0.61' })], { plate: { w: '3.55', h: '2.65' } }), at = (id, a, how = HOW) => { const { s, guides } = putAt(f, id, a, null, how); return [s.x, s.y, guides.length > 0]; };
  for (const id of ['hole', 'circle', 'pocket', 'slot', 'pad', 'text']) assert.deepEqual(at(id, [1.79, 1.31]), ['1.775', '1.325', true], id);
  assert.deepEqual(at('hole', [2.3, 0.62]), ['2.3', '0.61', true]);                     // in line with the other one
  assert.deepEqual(at('hole', [1.79, 1.31], { step: 0.01, fine: true }), ['1.79', '1.31', false]);
  assert.deepEqual(['x', 'y', 'circle'].map((k) => shapeFor(f, 'circle', [1.775, 1.325], [2.775, 1.325], { ...HOW, fixed: true })[k]), ['1.775', '1.325', '2']);
  for (const [cut, angle] of [['line', ''], ['line', '30'], ['carve', '90']]) { const [q] = sizesOn(look(form([['text', { x: '2', y: '1.5', height: '0.4', cut, angle }]])), 0, 0.1); assert.ok(Math.abs(Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - 0.4) < 1e-9 && q.text === '0.4', cut + angle); }
});

test('it catches at the middle, in line with others, at the same distance from both sides and between two', () => {
  const f = form([hole(), hole({ x: '3', y: '2' }), hole({ x: '2.2', y: '0.4' })]), r = look(f), to = (x, y) => move(r, 2, [x - 2.2, y - 0.4], [2.2, 0.4], HOW);
  const mid = to(1.98, 1.52);
  assert.deepEqual(mid.set, { x: '2', y: '1.5' });
  assert.deepEqual(mid.guides.filter((g) => !g.text), [{ a: [2, 0], b: [2, 3] }, { a: [0, 1.5], b: [4, 1.5] }]);
  assert.deepEqual(to(1.02, 2.58).set, { x: '1', y: '2.6' });                     // over the first one
  assert.equal(to(1.02, 2.58).guides.length, 1);
  assert.deepEqual(to(2.62, 2.03).set, { x: '2.6', y: '2' });                       // beside the second
  // as far from the right side as the first is from the left; between two in a row
  const lone = look(form([hole({ x: '0.63' }), hole({ x: '2', y: '2.5' })])), even = move(lone, 1, [1.35, 0], [2, 2.5], HOW);
  assert.deepEqual([even.set.x, even.guides.map((g) => g.text).slice(0, 2)], ['3.37', ['0.63', '0.63']]);
  const row = look(form([hole({ x: '0.51' }), hole({ x: '1.32' }), hole({ x: '2', y: '2.5' })])), next = move(row, 2, [0.11, -1.49], [2, 2.5], HOW);
  assert.deepEqual([next.set, next.guides.filter((g) => g.text).map((g) => g.text)], [{ x: '2.13', y: '1' }, ['0.81', '0.81']]);
  // as far from one edge as from the other
  const corner = move(look(form([hole({ x: '2', y: '2' })])), 0, [1.62, 0.65], [2, 2], { step: 0.05, tol: 0.04 });
  assert.deepEqual([corner.set.x, corner.set.y].map(Number).map((v, k) => +([4, 3][k] - v).toFixed(4)), [0.35, 0.35]);
  // no catching with the key, and no further than the plate goes
  assert.deepEqual(move(r, 2, [-0.21, 1.12], [2.2, 0.4], { step: 0.01 }).set, { x: '1.99', y: '1.52' });
  assert.deepEqual(move(r, 2, [9, 9], [2.2, 0.4], HOW).set, { x: '4', y: '3' });
});

test('holes in the corners, a T-slot and a step are pulled as they can go', () => {
  const f = form([['hole', { lay: 'corners', ix: '0.5', iy: '0.7' }], ['tee', { way: 'x', y: '1' }], ['step', { where: 'right', w: '0.5' }], pocket({ x: '1.5', w: '1' })]), r = look(f);
  assert.deepEqual(move(r, 0, [-0.21, 0.1], [3.5, 2.3], HOW).set, { ix: '0.7', iy: '0.6' });
  assert.deepEqual(move(r, 0, [0, 0.18], [0.5, 0.7], HOW).set, { ix: '0.5', iy: '0.9' });
  assert.deepEqual(move(r, 1, [1, 0.48], [2, 1], HOW).set, { y: '1.5' });
  assert.deepEqual(move(r, 2, [-1.47, 1], [3.8, 1], HOW).set, { w: '2' });                 // its edge at the pocket's
  assert.deepEqual(move(r, 2, [-0.9, 1], [3.8, 1], HOW).set, { w: '1.4' });
});

test('grips: the other side stays, sizes go in steps, and nothing gets smaller than a step', () => {
  const f = form([pocket(), hole(), ['slot', { x: '2', y: '2.5', w: '1', h: '0.25', angle: '' }], ['step', { where: 'back left', w: '0.5', h: '0.4', r: '' }]]), r = look(f), pull = (i, id, to, how = { step: 0.05 }) => grab(r, i, id, to, how).set;
  assert.deepEqual(grips(r, 0).map((g) => g.id), ['e', 'n', 'w', 's', 'ne', 'nw', 'sw', 'se']);
  assert.deepEqual(pull(0, 'e', [3.02, 9]), { w: '1.8', x: '2.1' });
  assert.deepEqual(pull(0, 'sw', [1, 0.8]), { w: '1.8', x: '1.9', h: '1.2', y: '1.4' });
  assert.deepEqual(pull(0, 'e', [0, 0]), { w: '0.05', x: '1.225' });
  assert.deepEqual(pull(1, 'n', [1, 1.26]), { dia: '0.5' });
  assert.deepEqual(pull(2, 'b', [3.01, 2.51]), { w: '1.5', x: '2.25', y: '2.5', angle: '' });
  assert.deepEqual(pull(2, 'a', [2.51, 1.8]), { w: '0.7', x: '2.5', y: '2.15', angle: '90' });
  assert.deepEqual(pull(2, 'n', [2, 2.66]), { h: '0.3' });
  assert.deepEqual(pull(3, 'xy', [0.74, 2.2]), { w: '0.75', h: '0.8' });
  assert.deepEqual(pull(3, 'x', [0.74, 2.2]), { w: '0.75', h: '0.4' });
  // as wide on both sides of the plate's middle; and the side of another shape
  assert.deepEqual(grab(look(form([pocket({ x: '1.8' })])), 0, 'e', [2.97, 1.5], HOW).set, { w: '2', x: '2' });
  assert.equal(grab(r, 0, 'n', [2, 2.4], HOW).set.h, '1.375');          // (the slot's lower side)
  const g = look(form([['hole', { lay: 'row', n: '4', x: '0.5', y: '1', gap: '0.5' }], ['hole', { lay: 'circle', x: '2', y: '2', circle: '1' }], ['hole', { lay: 'grid', nx: '3', ny: '2', gx: '0.5', gy: '0.5', x: '1', y: '1' }], ['vee', { way: 'x', y: '2.6', w: '0.3' }], ['text', { height: '0.2', x: '2', y: '0.4' }]]));
  assert.deepEqual(grab(g, 0, 'gap', [3.5, 1], HOW).set, { gap: '1' });
  assert.deepEqual(grab(g, 1, 'circle', [2, 2.8], HOW).set, { circle: '1.6' });
  assert.deepEqual(grab(g, 2, 'gap', [3, 1.8], HOW).set, { gx: '1', gy: '0.8' });
  assert.deepEqual(grab(g, 3, 'n', [2, 2.8], HOW).set, { w: '0.4' });
  const t = grips(g, 4)[0].at;
  assert.equal(grab(g, 4, 'ne', [2 + 2 * (t[0] - 2), 0.4 + 2 * (t[1] - 0.4)], HOW).set.height, '0.4');
  // what no longer goes together stays in the picture
  const small = after(f, 0, pull(0, 'e', [1.5, 1.5]));
  assert.ok(!small.shapes[0].ok && small.shapes[0].ghost[0].w === 0.3 && small.wrong.some((q) => q.i === 0 && q.key === 'r'));
  assert.deepEqual(grab(small, 0, 'e', [2.8, 1.5], { step: 0.05 }).set, { w: '1.6', x: '2' });
});

test('the plate is pulled at its right and upper edge, from the corner and from the middle', () => {
  const r = look(newForm('inch')), m = look({ ...newForm('mm'), from: 'middle' }), d = look(form([], { plate: { form: 'round' } }));
  assert.deepEqual(grips(r, -1).map((g) => [g.id, g.at]), [['e', [4, 1.5]], ['n', [2, 3]], ['ne', [4, 3]]]);
  assert.deepEqual([grab(r, -1, 'e', [5.02, 0], HOW).set, grab(r, -1, 'n', [0, 2.5], HOW).set, grab(r, -1, 'ne', [6, 5], HOW).set, grab(r, -1, 'e', [-3, 0], HOW).set], [{ w: '5' }, { h: '2.5' }, { w: '6', h: '5' }, { w: '0.25' }]);
  assert.deepEqual([grab(m, -1, 'e', [60, 0], { step: 1 }).set, grab(d, -1, 'e', [5, 0], HOW).set], [{ w: '120' }, { dia: '5' }]);
});

test('what is written: the sizes beside a shape, each with its field, and how far it is from the edges', () => {
  const r = look(form([pocket(), hole(), ['slot', { x: '2', y: '2.6', w: '1', h: '0.25', angle: '30' }]]));
  assert.deepEqual(sizesOn(r, -1, 0.1).map((q) => [q.text, q.key]), [['4', 'w'], ['3', 'h']]);
  assert.deepEqual(sizesOn(r, 0, 0.1), [{ a: [1.2, 2.1], b: [2.8, 2.1], text: '1.6', key: 'w' }, { a: [2.9, 1], b: [2.9, 2], text: '1', key: 'h' }]);
  assert.deepEqual([sizesOn(r, 1, 0.1).map((q) => [q.text, q.key]), sizesOn(r, 2, 0.1).map((q) => q.key)], [[['\u23000.25', 'dia']], ['w', 'h']]);
  assert.deepEqual(fromEdges(r, 0).map((q) => q.text), ['1.2', '1.2', '1', '1']);
  assert.deepEqual([sizeWords(r, -1), sizeWords(r, 0), sizeWords(r, 1), sizeWords(r, 2)], ['4 \u00d7 3', '1.6 \u00d7 1', '\u23000.25', '1 \u00d7 0.25, 30\u00b0']);
});

test('from above the smallest is pressed, as it lies over the others', () => {
  const r = look(form([pocket({ deep: 'depth', depth: '0.2' }), hole({ x: '2', y: '1.5' }), hole({ x: '0.5', y: '0.5' })]));
  assert.deepEqual([[2, 1.5], [2.6, 1.5], [0.5, 0.5], [0.3, 0.5], [3.5, 2.5]].map((p) => shapeAt(r, p)), [1, 0, 2, -1, -1]);
  assert.equal(shapeAt(r, [0.3, 0.5], 0.1), 2);
});

test('on the part in 3D: floors, walls, holes right through, what lies in a pocket, pads and grooves', () => {
  const f = form([pocket({ deep: 'depth', depth: '0.2' }), hole({ x: '2', y: '1.5' }), hole({ x: '0.5', y: '0.5' }), ['step', { where: 'right', w: '0.6', depth: '0.1' }]]), r = look(f);
  const from = (o, to) => { const d = to.map((v, a) => v - o[a]), l = Math.hypot(...d); return shapeSeen(r, { o, dir: d.map((v) => v / l) }); }, down = (x, y) => from([x, y, 9], [x, y, 0]);
  assert.deepEqual([down(2.6, 1.5).i, down(2, 1.5).i, down(0.5, 0.5).i, down(3.7, 1).i, down(3.2, 1).i, down(9, 9)], [0, 1, 2, 3, -1, null]);
  assert.ok(Math.abs(down(2.6, 1.5).down - 0.2) < 1e-4);
  // from a corner: the pocket's far wall, the wall of a hole, the step's wall, the plate's side
  const iso = (p) => from([p[0] - 5, p[1] - 5, p[2] + 5], p);
  assert.deepEqual([iso([2.8, 1.5, -0.1]).i, iso([0.6, 0.55, -0.05]).i, iso([1, 0, -0.3]).i, iso([0, 1, -0.4]).i], [0, 2, -1, -1]);
  assert.equal(from([9, 1, 0.5], [3.4, 1, -0.05]).i, 3);
  const g = look(form([['pad', { x: '2', y: '1.5', w: '1', h: '1', up: '0.2' }]])), eye = (o, to) => { const d = to.map((v, a) => v - o[a]); return shapeSeen(g, { o, dir: d }); };
  assert.deepEqual([eye([2, 1.5, 5], [2, 1.5, 0]).i, eye([0.5, 0.5, 5], [0.5, 0.5, 0]).i, eye([-3, 1.5, 1.9], [1.5, 1.5, -0.1]).i], [0, -1, 0]);
  const v = look(form([['vee', { way: 'x', y: '1.5', w: '0.4' }], ['text', { x: '2', y: '2.5' }], hole({ type: 'cbore', x: '3.4', y: '0.6' })])), look1 = (x, y) => shapeSeen(v, { o: [x, y, 5], dir: [0, 0, -1] });
  assert.deepEqual([look1(1, 1.5).i, +look1(1, 1.5).down.toFixed(3), +look1(1, 1.6).down.toFixed(3), look1(2, 2.5).i, look1(3.4, 0.6).i, look1(3.4 + 0.18, 0.6).i], [0, 0.2, 0.1, 1, 2, 2]);
  // the view counts in inches from the corner, the form may count in millimetres from the middle
  const mm = look({ ...newForm('mm'), from: 'middle', shapes: [{ ...newShape('hole', newForm('mm')), lay: 'one', x: '10', y: '5', dia: '8' }] }), p = inView(mm, [10, 5]);
  assert.deepEqual(p.map((q) => +q.toFixed(4)), [2.3622, 1.6732, 0]);
  assert.equal(shapeSeen(mm, rayIn(mm, { o: [p[0], p[1], 4], dir: [0, 0, -1] })).i, 0);
  // a small hole is met from just beside it
  assert.deepEqual([shapeSeen(r, { o: [0.66, 0.5, 5], dir: [0, 0, -1] }).i, shapeSeen(r, { o: [0.66, 0.5, 5], dir: [0, 0, -1] }, 0.1).i], [-1, 2]);
});

test('from straight above both ways to press agree, on parts put together at random', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, ids = ['hole', 'row', 'circle', 'pocket', 'slot', 'text', 'grid'];
  let met = 0;
  for (let n = 0; n < 150; n += 1) {
    const f = { ...newForm(n % 2 ? 'mm' : 'inch'), from: n % 3 ? 'corner' : 'middle' }, P0 = look(f).plate;
    for (let k = 0; k < 4; k += 1) f.shapes.push(shapeFor(f, ids[Math.floor(rnd() * ids.length)], [P0.left + rnd() * P0.L, P0.front + rnd() * P0.W], rnd() < 0.5 ? null : [P0.left + rnd() * P0.L, P0.front + rnd() * P0.W], { step: n % 2 ? 1 : 0.05 }));
    const r = look(f);
    if (r.wrong.some((q) => !q.warn)) continue;
    for (let k = 0; k < 40; k += 1) { const p = [P0.left + rnd() * P0.L, P0.front + rnd() * P0.W], a = shapeAt(r, p), b = shapeSeen(r, { o: [...p, 1000], dir: [0, 0, -1] }); assert.ok(b); if (a >= 0) met += 1; if (a !== b.i) assert.ok(r.shapes[a >= 0 ? a : b.i].kind === 'text' || r.shapes[b.i >= 0 ? b.i : a].kind === 'text', `${a} ${b.i} ${p}`); }
    // every grip that is pulled to where it is changes nothing but by a step, and whatever is pulled anywhere gives numbers
    f.shapes.forEach((_s, i) => { for (const g of grips(r, i)) for (const to of [g.at, [P0.left - 1, P0.back + 2], [P0.mid[0], P0.mid[1]]]) for (const v of Object.values(grab(r, i, g.id, to, HOW).set)) assert.ok(v === '' || Number.isFinite(Number(v)), `${g.id} ${v}`); for (const v of Object.values(move(r, i, [rnd() * 3 - 1.5, rnd()], [P0.mid[0], P0.mid[1]], HOW).set)) assert.ok(Number.isFinite(Number(v))); });
  }
  assert.ok(met > 100, String(met));
});

test('going back: each thing done is a step, a number that is typed is one', () => {
  const p = createPast({ n: 0 });
  assert.deepEqual([p.canUndo, p.canRedo, p.undo()], [false, false, null]);
  p.note({ n: 1 }); p.note({ n: 2 }, 'type'); p.note({ n: 23 }, 'type'); p.pause(); p.note({ n: 4 }, 'type');
  assert.equal(p.note({ n: 4 }), false);
  assert.deepEqual([p.undo(), p.undo(), p.redo(), p.undo(), p.undo(), p.undo()], [{ n: 23 }, { n: 1 }, { n: 23 }, { n: 1 }, { n: 0 }, null]);
  p.redo(); p.note({ n: 9 });
  assert.deepEqual([p.canRedo, p.is({ n: 9 })], [false, true]);
  const long = createPast({ n: -1 }, 5);
  for (let n = 0; n < 40; n += 1) long.note({ n });
  let steps = 0;
  while (long.undo()) steps += 1;
  assert.ok(steps <= 6 && steps >= 5);
});

test('what is cut out of a part, as lines in its block: seen before the part is built', () => {
  const f = newForm('inch'), hole = { ...newShape('hole', f), lay: 'one', x: '1', y: '1', dia: '0.5' }, box = (l) => [0, 1, 2].map((a) => [Math.min(...l.map((q) => Math.min(q[a], q[a + 3]))), Math.max(...l.map((q) => Math.max(q[a], q[a + 3])))].map((v) => +v.toFixed(4)));
  assert.deepEqual(linesIn(look(f)), []);
  f.shapes = [hole];
  assert.deepEqual([linesIn(look(f)).length, box(linesIn(look(f)))], [2 * 24 + 4, [[0.75, 1.25], [0.75, 1.25], [-0.5, 0]]], 'right through, with four lines down');
  f.shapes = [{ ...newShape('pocket', f), form: 'rect', x: '2', y: '1.5', w: '1', h: '0.5', r: '', depth: '0.2' }];
  const l = linesIn(look(f));
  assert.deepEqual([box(l), l.filter((q) => q[0] === q[3] && q[1] === q[4]).length], [[[1.5, 2.5], [1.25, 1.75], [-0.2, 0]], 4]);
  // on another side, and looked at from there: always from the same corner of the part
  f.shapes = [{ ...newShape('hole', f), on: 'front', lay: 'one', x: '1', y: '0.25', dia: '0.2', deep: 'depth', depth: '0.5' }];
  for (const on of ['top', 'front']) assert.deepEqual(box(linesIn(look({ ...f, on }))), [[0.9, 1.1], [0, 0.5], [-0.35, -0.15]]);
  // a step reaches over the plate and is cut off there; a raised pad; a round plate
  f.shapes = [{ ...newShape('step', f), where: 'left', w: '0.5', deep: 'depth', depth: '0.1' }]; assert.deepEqual(box(linesIn(look(f))), [[0, 0.5], [0, 3], [-0.1, 0]]);
  f.shapes = [{ ...newShape('pad', f), form: 'round', dia: '1', x: '2', y: '1.5', up: '0.2' }]; assert.deepEqual(box(linesIn(look(f))), [[0, 4], [0, 3], [-0.2, 0]]);
  f.shapes = []; f.plate = { ...f.plate, form: 'round', dia: '4' }; assert.deepEqual(box(linesIn(look(f))), [[0, 4], [0, 4], [-0.5, 0]]);
});
