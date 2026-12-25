// Build on all sides of a part (page/build-by-hand/build_sides.js, build_design.js): where a place of a side lies, what was cut from another side and what that does to a hole, what can't be, in words,
// the Python and the way back, and the six words in the big window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScript, copyShape, countFrom, look, newForm, newShape, readScript, whole } from '../../../page/build-by-hand/build_design.js';
import { SEEN, SIX, edgeWord, flatSides, fromPart, onPart, piecesLeft, sizeOf } from '../../../page/build-by-hand/build_sides.js';
import { grab, inView, move, putAt, rayIn, shapeFor, shapeSeen } from '../../../page/build-by-hand/build_hands.js';
import { buildBehind, buildBox, newBuild, stopping } from '../../../page/build-by-hand/next_build.js';
import { createPage } from '../../helpers/fake_page.mjs';
import { hands, windowOf } from '../../helpers/build_window.mjs';

/** a block of 4 by 3 by 2 with these on it: [side, kind, what is typed] */
function block(list, more = {}) {
  const f = { ...newForm('inch'), ...more };
  Object.assign(f.plate, { w: '4', h: '3', t: '2', ...more.plate });
  for (const [on, kind, set] of list) f.shapes.push({ ...newShape(kind, { ...f, on, shapes: [] }), ...(kind === 'hole' ? { lay: 'one', deep: 'through' } : {}), ...set });
  return f;
}
const said = (f, i) => look(f).wrong.filter((q) => q.i === i).map((q) => `${q.warn ? 'warn: ' : ''}${q.text}`);

test('a place of a side is where somebody sees it who looks at that side, and back again', () => {
  const at = (on, p, down) => onPart(look({ ...block([]), on }).plate, p, down);
  assert.deepEqual(at('top', [1, 0.5]), [1, 0.5, 0]);
  assert.deepEqual(at('front', [1, 0.5]), [1, 0, -1.5]);
  assert.deepEqual(at('front', [1, 0.5], 0.25), [1, 0.25, -1.5]);
  assert.deepEqual(at('back', [1, 0.5]), [3, 3, -1.5]);
  assert.deepEqual(at('left', [1, 0.5]), [0, 2, -1.5]);
  assert.deepEqual(at('right', [1, 0.5]), [4, 1, -1.5]);
  assert.deepEqual(at('bottom', [1, 0.5]), [1, 2.5, -2]);
  for (const from of ['corner', 'middle']) for (const [on] of SIX) {
    const P = look({ ...block([]), on, from }).plate;
    assert.deepEqual([P.L, P.W, P.T], sizeOf(on, [4, 3, 2]));
    fromPart(P, onPart(P, [0.3, 0.2], 0.7)).forEach((v, a) => assert.ok(Math.abs(v - [0.3, 0.2, 0.7][a]) < 1e-9));
    // (to the right, up, and to who looks at it: no side is seen in a mirror)
    const [[a, b, c], [d, e, f], n] = SEEN[on];
    assert.deepEqual([b * f - c * e, c * d - a * f, a * e - b * d].map((v) => v + 0), n);
  }
});

test('an old form has no side, and what is only on top is written as ever', () => {
  const f = block([['top', 'hole', { x: '1', y: '1' }]]);
  assert.ok(!('on' in f.shapes[0]));
  const s = buildScript(f);
  assert.ok(!/look_at|"on"/.test(s));
  assert.deepEqual(readScript(s).shapes[0].on, undefined);
});

test('a hole in the front: its depth counts from there, through is through the width, and the script says which side', () => {
  const f = block([['front', 'hole', { x: '1', y: '0.5' }], ['top', 'pocket', { x: '3', y: '2', w: '1', h: '1', depth: '0.5' }], ['back', 'text', { text: 'BACK', x: '2', y: '1' }]]), r = look(f), s = buildScript(f);
  assert.deepEqual(r.wrong, []);
  assert.deepEqual(r.all.map((q) => q.on), ['front', 'top', 'back']);
  assert.equal(r.shapes[0].off, true);
  assert.match(s, /part = look_at\("front", part, \(length, width, thickness\)\)\npart -= \[Pos\(x, y\) \* extrude\(Circle\(hole_diameter \/ 2\), -width\) for x, y in hole_at\]/);
  assert.match(s, /# Hole .*, on the front/);
  assert.match(s, /look_at\("back".*\nengrave\("BACK"/);
  assert.match(s, /part = look_at\("top", part, \(length, width, thickness\)\)\n\nsetup\("top"/);
  assert.ok(s.indexOf('part -= Pos(pocket_x') < s.indexOf('look_at("front"'), 'the top is made first, whatever comes first in the list');
  const back = readScript(s);
  assert.deepEqual(back.shapes.map((q) => q.on), ['front', undefined, 'back']);
  assert.equal(back.shapes[2].text, 'BACK');
  assert.equal(buildScript(back), s);
  // numbers and a text that somebody changes in the Python come back into the right shape
  const other = readScript(s.replace(/hole_y = 0.5 /, 'hole_y = 0.75').replace('engrave("BACK"', 'engrave("B2"'));
  assert.equal(other.shapes[0].y, '0.75');
  assert.equal(other.shapes[2].text, 'B2');
  assert.equal(buildScript({ ...f, on: 'front' }), s, 'whichever side is looked at');
});

test('what is cut from above moves the wall back: a hole in it begins there', () => {
  const f = block([['top', 'step', { where: 'front', w: '1.5', depth: '1.5' }], ['front', 'hole', { x: '2', y: '1.4', dia: '0.25', deep: 'depth', depth: '0.5' }]]), r = look(f);
  assert.deepEqual(r.wrong, []);
  assert.equal(r.all[1].items[0].z, 1.5);
  assert.match(r.all[1].says, /begins 1.5 down/);
  assert.match(buildScript(f), /drilled\(hole_diameter, 1\.5 \+ hole_depth\)/);
  f.shapes[1].y = '0.5';
  assert.match(said(f, 1)[0], /half over the edge of the step along the front on the top/);
  f.shapes[1].y = '0.25';
  assert.equal(look(f).all[1].items[0].z, 0);
});

test('a hole where a pocket has taken the wall away is refused, in words', () => {
  const f = block([['top', 'pocket', { form: 'rect', x: '2', y: '1', w: '2', h: '2.5', r: '', depth: '1' }], ['front', 'hole', { x: '1', y: '1.5', dia: '0.5' }]]);
  assert.match(said(f, 1).join(), /half over the edge of the pocket 2 × 2.5 on the top: a drill needs a flat place/);
  assert.equal(stopping({ form: f, way: 'part', grip: 0 }).i, 1);
  const open = block([['top', 'slot', { x: '2', y: '1.5', w: '4', h: '1', angle: '90', deep: 'through' }], ['front', 'hole', { x: '2', y: '1', dia: '0.25' }]]);
  open.shapes[0].w = '6';
  assert.match(said(open, 1).join(), /There is no metal here: the slot 6 × 1 on the top has taken it away/);
});

test('a thread that another hole cuts into: refused, warned of, or as it should be for a set screw', () => {
  const f = (y, depth) => block([['front', 'hole', { x: '1', y, dia: '0.5' }], ['top', 'hole', { type: 'thread', thread: '1/4-20', x: '1', y: '1.5', deep: 'depth', depth }]]);
  // (the cross hole lies from 0.75 to 1.25 under the top)
  assert.deepEqual(said(f('1', '0.9'), 1), []);
  assert.match(look(f('1', '0.9')).all[1].says, /runs into the hole .0\.5 on the front/);
  assert.match(said(f('1', '1.7'), 1)[0], /^warn: .*cuts through its thread: 0\.7\d* in of it stays whole/);
  assert.match(said(f('1.65', '1'), 1)[0], /^The hole .* takes its thread away/);
  const both = block([['front', 'hole', { type: 'thread', thread: '3/8-16', x: '1', y: '1' }], ['top', 'hole', { type: 'thread', thread: '1/4-20', x: '1', y: '1.5' }]]);
  assert.match(said(both, 1)[0], /^Its thread runs into the thread of the hole 3\/8-16 on the front/);
});

test('thin walls between what comes from two sides, and holes that only graze each other', () => {
  const f = block([['top', 'pocket', { form: 'rect', x: '2', y: '1.5', w: '2', h: '2.96', r: '', depth: '1' }], ['front', 'pocket', { form: 'rect', x: '2', y: '0.5', w: '1', h: '0.96', r: '', depth: '1' }]]);
  assert.match(said(f, 1).join(), /warn: Only 0.02 in of metal stays between this and the pocket 2 × 2.96 on the top/);
  assert.match(said(block([['top', 'hole', { x: '1', y: '1', dia: '0.5' }], ['front', 'hole', { x: '1.32', y: '1', dia: '0.25' }]]), 1).join(), /only grazes/);
});

test('a port: a thread, and in its middle a narrower hole that goes on', () => {
  const f = block([['left', 'hole', { type: 'thread', thread: '3/8-16', x: '1.5', y: '1', deep: 'depth', depth: '0.5' }], ['left', 'hole', { x: '1.5', y: '1', dia: '0.25', deep: 'depth', depth: '1' }]]);
  assert.deepEqual(look(f).wrong, []);
  assert.equal(look(f).all[1].items[0].z, 0.5);
});

test('round parts have only a top and a bottom; raised pads are only on top; rounded corners are no flat place', () => {
  const f = block([['front', 'hole', { x: '1', y: '1' }]]);
  f.plate.form = 'round';
  assert.deepEqual(flatSides(f), ['top', 'bottom']);
  assert.match(said(f, 0)[0], /no flat side/);
  assert.equal(look({ ...f, on: 'front' }).plate.on, 'top');
  assert.match(said(block([['front', 'pad', {}]]), 0)[0], /only be on the top/);
  assert.match(said(block([['front', 'hole', { x: '0.4', y: '1' }]], { plate: { r: '0.5' } }), 0).join(), /rounded corner/);
  assert.deepEqual(said(block([['front', 'hole', { x: '0.7', y: '1' }]], { plate: { r: '0.5' } }), 0), []);
});

test('it is said when cuts from several sides leave pieces', () => {
  const f = block([['top', 'slot', { x: '2', y: '1.5', w: '4', h: '0.5', angle: '90', depth: '1.2' }], ['bottom', 'slot', { x: '2', y: '1.5', w: '4', h: '0.5', angle: '90', depth: '1.2' }]]), r = look(f);
  assert.equal(piecesLeft(r.plate, r.cuts()), 2);
  assert.match(stopping({ form: f, way: 'part', grip: 0 }).text, /falls into pieces/);
  f.shapes[1].depth = '0.6';
  assert.equal(stopping({ form: f, way: 'part', grip: 0 }), null);
});

test('words on a side are those of that side', () => {
  assert.equal(edgeWord('front', 'back left'), 'top left');
  assert.equal(edgeWord('bottom', 'front'), 'back');
  assert.equal(look(block([['left', 'step', { where: 'front', w: '0.3', depth: '0.2' }]])).all[0].title, 'Step along the bottom');
  assert.match(said(block([['front', 'hole', { x: '3.95', y: '1', dia: '0.25' }]]), 0)[0], /over the edge of the front side/);
  assert.match(said(block([['front', 'hole', { x: '1', y: '1', deep: 'depth', depth: '5' }]]), 0)[0], /There is only 3 in of metal behind it/);
});

test('counting from the middle, copying, and a form from the browser keep the side', () => {
  const f = block([['right', 'hole', { x: '1', y: '0.5' }]]), m = countFrom(f, 'middle');
  assert.deepEqual([m.shapes[0].x, m.shapes[0].y], ['-0.5', '-0.5']);
  const where = (q) => { const r = look({ ...q, on: 'right' }); return onPart(r.plate, r.all[0].items[0].fig.at); };
  assert.deepEqual(where(f), where(m));
  assert.equal(copyShape(f, 0).on, 'right');
  assert.equal(whole(JSON.parse(JSON.stringify(f))).shapes[0].on, 'right');
  assert.equal(whole({ ...f, shapes: [{ ...f.shapes[0], on: 'nowhere' }] }).shapes[0].on, undefined);
});

test('pulled by hand on a side: it catches in line with what is on the other sides, and the plate grows the right way', () => {
  const f = { ...block([['top', 'hole', { x: '1.33', y: '1' }]]), on: 'front' }, got = putAt(f, 'hole', [1.31, 0.97], null, { step: 0.05, tol: 0.05 });
  assert.deepEqual([got.s.on, got.s.x, got.s.y], ['front', '1.33', '1']);
  assert.deepEqual(grab(look(f), -1, 'n', [2, 2.5], { step: 0.05 }).set, { t: '2.5' });
  assert.deepEqual(grab(look({ ...f, on: 'left' }), -1, 'e', [3.5, 1], { step: 0.05 }).set, { h: '3.5' });
  f.shapes.push(got.s);
  assert.deepEqual(move(look(f), 1, [0.5, 0], [1.33, 1], { step: 0.05 }).set, { x: '1.85', y: '1' });
});

test('in 3D: which side is seen, also through what is cut out, and a hole of another side is met', () => {
  const f = block([['top', 'step', { where: 'front', w: '1.5', depth: '1.5' }], ['right', 'hole', { x: '2', y: '0.7', dia: '0.5' }]]), r = look(f);
  const seen = (r1, to, d) => shapeSeen(r1, rayIn(r1, { o: to.map((v, a) => v - 9 * d[a]), dir: d }));
  assert.equal(seen(r, [2, 1.5, -0.5], [0, 0.9, -0.3]).side, 'front');
  assert.equal(seen(r, [2, 0.7, -1.5], [0, 0.3, -0.9]).side, 'top');
  for (const on of ['top', 'front', 'right']) assert.equal(seen(look({ ...f, on }), [4, 2, -1.3], [-0.9, 0.3, -0.1]).i, 1);
  assert.deepEqual(inView(look({ ...f, on: 'right' }), [1, 0.5], 0.25), [3.75, 1, -1.5]);
});

test('the six words: another side is drawn, a shape goes there, and undo shows where it was', () => {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, win = windowOf(document), d = newBuild('inch');
  Object.assign(d.form.plate, { t: '2' });
  const box = buildBox(el, d, { go() {}, changed() {}, win });
  document.body.append(box);
  const h = hands(document, win), six = () => win.host.querySelectorAll('.bb-six button'), now = () => six().find((b) => b.classList.contains('on')).textContent;
  assert.deepEqual(six().map((b) => b.textContent), ['Top', 'Bottom', 'Front', 'Back', 'Left', 'Right']);
  assert.equal(now(), 'Top');
  six()[2].fire('click', {});
  assert.equal(now(), 'Front');
  h.tool('hole');
  h.press(1, 0.5);
  assert.deepEqual([d.form.shapes[0].on, d.form.shapes[0].x, d.form.shapes[0].y], ['front', '1', '0.5']);
  assert.deepEqual(box.querySelectorAll('.bd-side').map((q) => q.textContent), ['Front']);
  six()[0].fire('click', {});
  assert.equal(now(), 'Top');
  assert.equal(d.picked, -1);
  assert.equal(win.host.querySelectorAll('.base .hidden').length, 1);
  h.$('.back').fire('click', {});
  assert.equal(d.form.shapes.length, 0);
  h.$('.forth').fire('click', {});
  assert.equal(d.form.shapes.length, 1);
  assert.equal(now(), 'Front');
  // a round plate has no front: the hole says so, can still be picked, and moved to the top
  const button = (text) => box.querySelectorAll('button').find((b) => b.textContent === text);
  button('Round').fire('click', {});
  assert.deepEqual(six().filter((b) => !b.hidden).map((b) => b.textContent), ['Top', 'Bottom']);
  assert.match(stopping(d).text, /no flat side/);
  const pick = () => box.querySelectorAll('.bd-rows .bd-head')[0].fire('click', {});
  if (d.picked === 0) pick();
  pick();
  assert.equal(d.picked, 0);
  const side = box.querySelectorAll('.bd-row.open label').find((q) => q.textContent.startsWith('Side')).querySelector('select');
  side.value = 'bottom';
  side.fire('change');
  assert.deepEqual([d.form.shapes[0].on, now(), stopping(d)], ['bottom', 'Bottom', null]);
  box.querySelectorAll('.bd-head')[0].fire('click', {});
  button('Rectangle').fire('click', {});
  // the script is that of the part, and brings it back
  assert.equal(buildBehind(buildScript(d.form)).form.shapes[0].on, 'bottom');
});

test('loaded again, the side of the shape that is open in the list is seen', () => {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, win = windowOf(document), d = newBuild('inch');
  d.form.shapes = block([['front', 'hole', { x: '1', y: '0.25' }]]).shapes;
  d.picked = 0;
  buildBox(el, d, { go() {}, changed() {}, win });
  assert.equal(win.host.querySelectorAll('.bb-six button').find((b) => b.classList.contains('on')).dataset.side, 'front');
});

test('a small pocket on a thin side has small corners, not sharp ones, and a step from a side is not half through', () => {
  const f = { ...newForm('inch'), on: 'front' }, s = shapeFor(f, 'pocket', [2.6, 0.1], [3.6, 0.4], { step: 0.1 }), step = newShape('step', f);
  assert.ok(Number(s.r) > 0.04 && Number(s.r) < 0.15, s.r);
  assert.ok(Number(newShape('pocket', f).r) > 0);
  assert.equal(step.depth, '0.375');
});

test('all sorts of things done one after the other on all sides: nothing breaks, all can be undone, and the script is read back', () => {
  let a = 77;
  const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; }, one = (list) => list[Math.floor(rnd() * list.length)], count = {};
  for (const units of ['inch', 'mm']) {
    const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, win = windowOf(document), d = newBuild(units);
    d.form.plate.t = units === 'mm' ? '50' : '2';
    const box = buildBox(el, d, { go() {}, changed() {}, win }), $ = (sel) => win.host.querySelector(sel), button = (root, text) => root.querySelectorAll('button').find((b) => b.textContent === text), now = () => win.host.querySelectorAll('.bb-six button').find((b) => b.classList.contains('on')).dataset.side;
    document.body.append(box);
    const plain = () => { const { on, ...f } = d.form; return JSON.stringify(f); }, states = [plain()];
    // (the Photo button turns to the top: hands' tool() would press that one while it looks for a list)
    const tool = (h, id) => { const list = { vee: 'more', ring: 'more', circle: 'holes', row: 'holes' }[id]; if (list) $(`[data-tool="${list}"]`).fire('click', { detail: 1 }); h.tool(id); };
    /** where all holes are on the part, in inches */
    const places = () => { const r = look(d.form), k = d.form.units === 'mm' ? 25.4 : 1; return r.all.filter((q) => q.ok && q.items.length && q.kind === 'hole').map((q) => onPart(r.plateOf(q.on), q.items[0].fig.at).map((v) => v / k)); };
    for (let n = 0; n < 160; n += 1) {
      const P = look(d.form).plate, h = hands(document, win, Math.max(P.L, P.W)), at = () => [P.left + (0.02 + 0.96 * rnd()) * P.L, P.front + (0.02 + 0.96 * rnd()) * P.W], what = one(['side', 'side', 'press', 'press', 'press', 'pull', 'pull', 'move', 'move', 'row', 'copy', 'remove', 'undo', 'redo', 'from', 'to']);
      count[what] = (count[what] || 0) + 1;
      if (what === 'side') { const b = one(win.host.querySelectorAll('.bb-six button').filter((q) => !q.hidden)); b.fire('click', {}); assert.equal(now(), b.dataset.side); } else if (what === 'press' && d.form.shapes.length < 9) { const s0 = now(), m = d.form.shapes.length; tool(h, one(['hole', 'pocket', 'slot', 'step', 'text', 'vee', 'ring', 'circle'])); h.press(...at()); assert.equal(d.form.shapes.length, m + 1); assert.equal(d.form.shapes[m].on || 'top', s0); } else if (what === 'pull' && d.form.shapes.length < 9) { tool(h, one(['hole', 'pocket', 'slot', 'step', 'row'])); h.pull(at(), at()); } else if (what === 'move') h.pull(at(), at());
      else if (what === 'row' && d.form.shapes.length) { const i = Math.floor(rnd() * d.form.shapes.length), t = look(d.form).all[i].title, b = box.querySelectorAll('.bd-rows .bd-head').find((q) => q.textContent.includes(t)); b.fire('click', {}); if (d.picked >= 0) assert.equal(now(), d.form.shapes[d.picked].on || 'top'); } else if (what === 'copy' && button(box, 'Copy') && d.form.shapes.length < 9) button(box, 'Copy').fire('click', {});
      else if (what === 'remove' && rnd() < 0.5 && button(box, 'Remove')) button(box, 'Remove').fire('click', {}); else if (what === 'undo') $('.back').fire('click', {}); else if (what === 'redo') $('.forth').fire('click', {});
      else if (what === 'from') { const was = places(), b = button(box, d.form.from === 'middle' ? 'Lower left corner' : 'Middle') || button(box, 'Left front corner'); if (b) { b.fire('click', {}); places().forEach((p, i) => p.forEach((v, c) => assert.ok(Math.abs(v - was[i][c]) < 2e-3, 'it stays where it is'))); } } else if (what === 'to') { const s = box.querySelectorAll('.bd-row.open select').find((q) => q.previousElementSibling && q.previousElementSibling.textContent === 'Side') || box.querySelectorAll('.bd-row.open label').filter((q) => q.textContent.startsWith('Side')).map((q) => q.querySelector('select'))[0]; if (s) { s.value = one(['front', 'top', 'left', 'bottom']); s.fire('change'); assert.equal(now(), s.value); assert.equal(d.form.shapes[d.picked].on || 'top', s.value); } }
      const r = look(d.form);
      assert.equal(r.shapes.length, d.form.shapes.length);
      assert.ok(d.picked < 0 || !r.shapes[d.picked].off, 'what is picked is on the side that is looked at');
      if (r.ok) { const s = buildScript(d.form), back = readScript(s); assert.ok(back, s); assert.equal(buildScript(back), s); }
      if (plain() !== states.at(-1)) states.push(plain());
    }
    // all the way back
    for (let n = 0; n < 400 && !$('.back').disabled; n += 1) $('.back').fire('click', {});
    assert.equal(plain(), states[0]);
  }
  assert.ok(Object.keys(count).length === 11, JSON.stringify(count));
});
