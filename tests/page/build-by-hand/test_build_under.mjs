// What lies under the pointer when a part is put together by hand (page/build-by-hand/build_under.js): size, move or view, the pointer's arrows also for turned slots and in 3D, and the same in the window.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { look, newForm, newShape } from '../../../page/build-by-hand/build_design.js';
import { shapeAt, shapeSeen } from '../../../page/build-by-hand/build_hands.js';
import { arrowOf, seenGrips, sidesOf, under } from '../../../page/build-by-hand/build_under.js';
import { buildBox, newBuild } from '../../../page/build-by-hand/next_build.js';
import { hands, windowOf } from '../../helpers/build_window.mjs';
import { createPage } from '../../helpers/fake_page.mjs';

/** the card and its window on the page made of nothing */
function card(d) {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, win = windowOf(document), box = buildBox(el, d, { win, go() {}, changed() {} });
  document.body.append(box);
  win.host.querySelector('.bb-side button').click(); box.show({ i: d.picked, key: '' });
  return { win, document, hands: hands(document, win) };
}

const form = (shapes, more = {}) => { const f = { ...newForm('inch'), ...more }; f.shapes = shapes.map(([kind, o]) => ({ ...newShape(kind, { ...f, shapes: [] }), ...o })); return f; };
const pocket = (o) => ['pocket', { form: 'rect', x: '2', y: '1.5', w: '1.6', h: '1', r: '0.25', ...o }], hole = (o) => ['hole', { lay: 'one', x: '1', y: '1', dia: '0.5', ...o }];
/** from above, k pixels a unit: what is under a place, or `off` pixels beside it */
const above = (r, p, { off = [0, 0], k = 150, picked = -1, touch = false } = {}) => {
  const place = ([x, y]) => [k * x, 1000 - k * y], [x, y] = place(p), at = [x + off[0], y - off[1]], spot = () => [at[0] / k, (1000 - at[1]) / k], met = shapeAt(r, spot()), near = met < 0 ? shapeAt(r, spot(), 5 / k) : met;
  return under(r, { at, place, spot, px: 1 / k, picked, met, near, touch });
};
const brief = (h) => [h.do, h.i, h.id, h.cursor].join(' ');

test('the arrows for a direction on the screen, which counts downward', () => {
  assert.deepEqual([[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1], [1, 1], [-1, -1], [9, 1], [1, 9]].map(([x, y]) => arrowOf(x, y).replace('-resize', '')), ['ew', 'ew', 'ns', 'ns', 'nesw', 'nesw', 'nwse', 'nwse', 'ew', 'ns']);
});

test('a pocket: corners, sides all along, its inside and the background, picked or not', () => {
  const r = look(form([pocket()]));
  for (const picked of [-1, 0]) {
    const at = (p, off) => brief(above(r, p, { off, picked }));
    assert.deepEqual([[2.8, 2], [1.2, 2], [1.2, 1], [2.8, 1]].map((p) => at(p)), ['size 0 ne nesw-resize', 'size 0 nw nwse-resize', 'size 0 sw nesw-resize', 'size 0 se nwse-resize']);
    assert.deepEqual([[2.8, 1.7], [1.2, 1.3], [1.7, 2], [2.3, 1]].map((p) => at(p)), ['size 0 e ew-resize', 'size 0 w ew-resize', 'size 0 n ns-resize', 'size 0 s ns-resize']);
    assert.deepEqual([at([2.8, 1.7], [4, 0]), at([2.8, 1.7], [-4, 0]), at([2.8, 1.7], [-8, 0]), at([2.8, 1.7], [12, 0])], ['size 0 e ew-resize', 'size 0 e ew-resize', 'move 0  move', 'view -1  grab']);
    // where a round corner is seen, 11 pixels in from where the sides would meet
    assert.deepEqual([at([2.8, 2], [-11, -11]), at([1.2, 2], [11, -11])], ['size 0 ne nesw-resize', 'size 0 nw nwse-resize']);
    assert.deepEqual([at([2, 1.5]), at([0.5, 0.5])], ['move 0  move', 'view -1  grab']);
    assert.deepEqual([at([4, 0.7]), at([1, 3]), at([4, 3]), at([5, 3.5])], ['size -1 e ew-resize', 'size -1 n ns-resize', 'size -1 ne nesw-resize', 'view -1  grab']);
  }
});

test('a slot that lies askew has its arrows askew, a round one outward all round', () => {
  const slot = (angle) => look(form([['slot', { x: '2', y: '1.5', w: '1.6', h: '0.5', angle }]])), on = (r, a, x, y) => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); return brief(above(r, [2 + c * x - s * y, 1.5 + s * x + c * y])); };
  for (const [a, along, across] of [['', 'ew', 'ns'], ['45', 'nesw', 'nwse'], ['-45', 'nwse', 'nesw'], ['90', 'ns', 'ew']]) assert.deepEqual([on(slot(a), +a, 0.8, 0), on(slot(a), +a, -0.8, 0), on(slot(a), +a, 0.3, 0.25), on(slot(a), +a, 0.3, -0.25), on(slot(a), +a, 0.3, 0)], [`size 0 b ${along}-resize`, `size 0 a ${along}-resize`, `size 0 n ${across}-resize`, `size 0 s ${across}-resize`, 'move 0  move'], a);
  const r = look(form([hole()])), rim = (deg) => above(r, [1 + 0.25 * Math.cos(deg * Math.PI / 180), 1 + 0.25 * Math.sin(deg * Math.PI / 180)]);
  assert.deepEqual([45, 135, 225, 315].map((d) => brief(rim(d))), ['size 0 rim nesw-resize', 'size 0 rim nwse-resize', 'size 0 rim nesw-resize', 'size 0 rim nwse-resize']);
  assert.ok(Math.hypot(rim(45).at[0] - 1, rim(45).at[1] - 1) - 0.25 < 1e-9);
  // the last hole of a row is counted as the first one
  const row = look(form([['hole', { lay: 'row', n: '3', gap: '1', x: '1', y: '1', dia: '0.5' }]])), last = above(row, [3 + 0.25 * Math.SQRT1_2, 1 + 0.25 * Math.SQRT1_2]);
  assert.deepEqual([brief(last), last.at.map((v) => +v.toFixed(2))], ['size 0 rim nesw-resize', [1.18, 1.18]]);
});

test('a small shape is moved by its middle, and has its grips beside it', () => {
  for (const d of [8, 14, 20, 26, 32, 39]) for (const touch of [false, true]) for (const kind of ['hole', 'pocket']) {
    const k = 150, r = look(form([kind === 'hole' ? hole({ dia: String(d / k) }) : pocket({ x: '1', y: '1', w: String(d / k), h: String(d / k), r: '' })]));
    for (const picked of [-1, 0]) for (const off of [[0, 0], [d / 6, 0], [0, d / 6], [-d / 6, -d / 6]]) assert.equal(above(r, [1, 1], { off, picked, touch }).do, 'move', `${kind} ${d} ${off}`);
    for (const g of seenGrips(r, 0, 1 / k).filter((q) => q.i === 0)) assert.ok(Math.hypot(g.at[0] - 1, g.at[1] - 1) * k > d / 2 + 4, `${kind} ${d} ${g.id}`);
    assert.equal(above(r, [1, 1], { off: [d / 2 + 8, 0] }).do, 'size');
  }
});

test('the grip that is held stays, however small the shape gets', () => {
  const r = look(form([pocket({ w: '0.1', h: '0.1', r: '' })])), ids = (held) => seenGrips(r, 0, 1 / 150, 9, held).filter((g) => g.i === 0).map((g) => g.id);
  assert.deepEqual([ids(''), ids('sw'), ids('w')], [['e', 'n'], ['e', 'n', 'sw'], ['e', 'n', 'w']]);
});

test('a hole in a pocket and one on its side is taken before the pocket; what has no size to pull is moved', () => {
  const r = look(form([pocket(), hole({ x: '2', y: '1.5' }), hole({ x: '2.8', y: '1.7', dia: '0.4' }), hole({ type: 'thread', x: '0.5', y: '2.5' }), ['step', { where: 'front', w: '0.4' }]]));
  for (const picked of [-1, 0]) assert.deepEqual([[2, 1.5], [2.25, 1.5], [2.8, 1.7], [0.5, 2.5]].map((p) => above(r, p, { picked })).map((h) => `${h.do} ${h.i}`), ['move 1', 'size 1', 'move 2', 'move 3']);
  // a step gets wider wherever it is pulled
  assert.deepEqual([[1, 0.4], [3, 0.2]].map((p) => brief(above(r, p))), ['size 4 y ns-resize', 'size 4 y ns-resize']);
  assert.ok(sidesOf(r, 4).length === 1 && sidesOf(r, 3).length === 0);
});

test('with a finger the grips of the picked shape reach further, and one that is not picked is moved', () => {
  const r = look(form([pocket()]));
  assert.deepEqual([above(r, [2.8, 2], { off: [13, 13], picked: 0, touch: true }), above(r, [2.8, 2], { off: [13, 13], picked: 0 }), above(r, [2.8, 2], { off: [-14, -14], touch: true })].map((h) => `${h.do} ${h.id}`), ['size ne', 'view ', 'move ']);
});

test('in 3D: the arrows as they are seen, only the picked shape is moved, and nothing is taken from below', () => {
  // seen from the front left, 35 degrees down: X goes to the right and up, Y to the left and up
  const view = (az, el) => { const a = az * Math.PI / 180, e = el * Math.PI / 180, right = [Math.cos(a), Math.sin(a), 0], dir = [-Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), -Math.sin(e)], up = [-Math.sin(a) * Math.sin(e), Math.cos(a) * Math.sin(e), Math.cos(e)]; return { right, dir, up }; };
  const at3 = (r, p, down, picked, v, k = 150) => {
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], place = (q, d = 0) => [k * dot([...q, -d], v.right), -k * dot([...q, -d], v.up)], at = place(p, down);
    const o = [0, 1, 2].map((n) => v.right[n] * at[0] / k - v.up[n] * at[1] / k - 50 * v.dir[n]), spot = (d) => { const t = (-d - o[2]) / v.dir[2]; return [o[0] + t * v.dir[0], o[1] + t * v.dir[1]]; }, seen = shapeSeen(r, { o, dir: v.dir });
    return under(r, { at, place, spot, px: 1 / k, picked, met: seen ? seen.i : -1, solid: true, above: v.dir[2] < 0 });
  };
  const r = look(form([pocket({ r: '' })])), v = view(-45, 35), all = (picked, w) => [[2.8, 1.6], [2.2, 2], [2.8, 2], [2.8, 1], [2, 1.5], [0.5, 0.5]].map((p) => brief(at3(r, p, 0, picked, w)));
  assert.deepEqual(all(0, v), ['size 0 e nesw-resize', 'size 0 n nwse-resize', 'size 0 ne ns-resize', 'size 0 se ew-resize', 'move 0  move', 'view -1  grab']);
  assert.deepEqual(all(-1, v), ['size 0 e nesw-resize', 'size 0 n nwse-resize', 'size 0 ne ns-resize', 'size 0 se ew-resize', 'view 0  grab', 'view -1  grab']);
  assert.deepEqual(all(0, view(0, 60)).slice(0, 2), ['size 0 e ew-resize', 'size 0 n ns-resize']);
  assert.deepEqual(all(0, view(90, 60)).slice(0, 2), ['size 0 e ns-resize', 'size 0 n ew-resize']);
  assert.ok(all(-1, view(-45, -35)).slice(0, 4).every((q) => !/^size 0/.test(q)));
});

test('in the window: the pointer and the picture say it before the press, all through the pull and after it', () => {
  const d = newBuild('inch'), c = card(d), h = c.hands, win = () => h.$('.bb-win').dataset.says, page = () => c.document.documentElement.dataset.pulls || '', over = (x, y) => h.fire('pointermove', h.at(x, y), { buttons: 0 });
  h.tool('pocket'); h.pull([1, 1], [2, 2]); h.key('Escape'); h.key('Escape');
  assert.equal(d.picked, -1);
  over(3, 1.2);
  assert.deepEqual([win(), h.$('.over .faint'), h.$('.over .side'), h.$('.over .soft')], ['grab', null, null, null]);
  over(1.5, 1.4);
  assert.deepEqual([win(), h.$('.over .side')], ['move', null]);
  assert.ok(h.$('.over .soft') && h.$('.over .faint'));
  over(2, 1.3);
  assert.equal(win(), 'ew-resize');
  assert.ok(h.$('.over .side') && !h.$('.over .soft'));
  over(2, 2);
  assert.deepEqual([win(), h.$('.over .lit').dataset.g], ['nesw-resize', '0.ne']);
  // taken at once, which picks it; the pointer stays, wherever it goes
  h.pull([2, 1.3], [2.52, 1.9], {}, true);
  assert.deepEqual([d.picked, d.form.shapes[0].w, d.form.shapes[0].h, page(), h.$('.over .faint')], [0, '1.5', '1', 'ew-resize', null]);
  h.fire('pointerup', h.at(2.52, 1.9));
  assert.equal(page(), '');
  // its corner, pulled until it is small: the grip in the hand is still there and lit
  h.pull([2.5, 2], [1.12, 1.12], {}, true);
  assert.ok(Number(d.form.shapes[0].w) < 0.2 && h.$('.over .lit').dataset.g === '0.ne', d.form.shapes[0].w);
  h.fire('pointerup', h.at(1.12, 1.12)); h.key('z', { ctrlKey: true });
  h.pull([1.5, 1.5], [1.8, 1.5], {}, true);
  assert.equal(page(), 'move');
  h.fire('pointerup', h.at(1.8, 1.5));
  h.pull([3.5, 0.5], [3.6, 0.6], {}, true);
  assert.equal(page(), 'grabbing');
  h.fire('pointerup', h.at(3.6, 0.6));
  h.$('.bb-side .fit').click();
  h.tool('hole'); over(1.5, 1.4);
  assert.deepEqual([win(), h.$('.over .soft')], ['', null]);
  h.press(3.4, 0.6);
  // a hole at its rim, between two grips
  const hole1 = d.form.shapes[1], r = Number(hole1.dia) / 2 + 0.2, was = Number(hole1.dia), q = Math.SQRT1_2;
  h.pull([3.4 + was / 2 * q, 0.6 + was / 2 * q], [3.4 + r * q, 0.6 + r * q]);
  assert.ok(Math.abs(Number(d.form.shapes[1].dia) - was - 0.4) < 0.051, d.form.shapes[1].dia);
  h.key('z', { ctrlKey: true });
  assert.equal(Number(d.form.shapes[1].dia), was);
  // in 3D the view has the pull inside a shape that is not picked, its corner is taken
  h.key('Escape'); h.key('Escape');
  h.$('.bb-side [data-how="3d"]').click();
  const { x, y, w, h: high } = d.form.shapes[0], [px, py, pw, ph] = [x, y, w, high].map(Number), says = () => c.win.view.dataset.says;
  over(px, py); assert.equal(says(), 'grab');
  over(px + pw / 2, py + ph / 2); assert.equal(says(), 'nesw-resize');
  h.press(px, py); over(px, py); assert.equal(says(), 'move');
});

test('there is a rule in the style for every pointer', () => {
  const css = fs.readFileSync(new URL('../../../page/build-by-hand/build_big.css', import.meta.url), 'utf8');
  for (const c of ['ew-resize', 'ns-resize', 'nwse-resize', 'nesw-resize', 'move', 'grab', 'grabbing']) assert.ok(css.includes(`.bb-win[data-says="${c}"], #view3d[data-says="${c}"] canvas, html[data-pulls="${c}"]`), c);
});
