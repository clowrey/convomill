// Somebody's own building blocks on the six sides of a part (own_blocks.js with build_sides.js): a block goes on the side that is looked at, as it is seen there; several marked shapes are of one side, move together and
// are copied to another one; a whole part comes back with all its sides. Held against each other as what is cut out of the part, place by place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScript, inUnits, countFrom, look, newForm, newShape, readScript, takenApart } from '../../../page/build-by-hand/build_design.js';
import { cleanBlock, copiedTo, flatOf, keepOf, newOwn, partOfBlock, pictureOwn, rowOf } from '../../../page/build-by-hand/own_blocks.js';
import { inView, rayIn, shapeSeen } from '../../../page/build-by-hand/build_hands.js';
import { overNodes } from '../../../page/build-by-hand/build_picture.js';
import { SIX, farFrom, wayOn } from '../../../page/build-by-hand/build_sides.js';
import { buildBehind, buildBox, newBuild } from '../../../page/build-by-hand/next_build.js';
import { fileOf, inFile } from '../../../page/build-by-hand/own_kept.js';
import { hands, windowOf } from '../../helpers/build_window.mjs';
import { createPage } from '../../helpers/fake_page.mjs';

const SIDES = SIX.map(([on]) => on), K = { inch: 1, mm: 25.4 }, errors = (r) => r.wrong.filter((q) => !q.warn);
/** a place of a side, `down` under it, on a block L by W by T: said here once more, by hand, as somebody sees it who walks round the part */
const ON = { top: ([x, y], d) => [x, y, -d], bottom: ([x, y], d, [, W, T]) => [x, W - y, d - T], front: ([x, y], d, [, , T]) => [x, d, y - T], back: ([x, y], d, [L, W, T]) => [L - x, W - d, y - T], left: ([x, y], d, [, W, T]) => [d, W - x, y - T], right: ([x, y], d, [L, , T]) => [L - d, x, y - T] };
/** whether the metal is away at a place of the part, in inches */
const gone = (r) => { const cuts = r.cuts(), k = K[r.form.units]; return (m) => cuts.some((c) => farFrom(c, m.map((v) => v * k)) < 0); };
const shape = (form, kind, more) => ({ ...newShape(kind, { ...form, shapes: [] }), ...more });
/** a pattern that is the same from no other side, turned or mirrored */
function pattern(units = 'inch') {
  const form = { ...newForm(units), from: 'middle' }, n = (v) => String(+(v * K[units]).toFixed(6));
  Object.assign(form.plate, { w: n(4), h: n(3), t: n(0.8) });
  form.shapes = [shape(form, 'pocket', { w: n(1.2), h: n(0.6), r: n(0.1), x: n(-0.7), y: n(0.5), depth: n(0.3) }), shape(form, 'hole', { lay: 'one', dia: n(0.3), x: n(0.9), y: n(0.8), deep: 'through' }), shape(form, 'hole', { lay: 'row', way: 'x', n: '3', gap: n(0.4), dia: n(0.2), x: n(-1), y: n(-0.7), deep: 'depth', depth: n(0.5) }),
    shape(form, 'slot', { w: n(0.9), h: n(0.2), angle: '30', x: n(0.9), y: n(-0.5), depth: n(0.2) })];
  return form;
}
const cube = (units, long = 9) => { const f = newForm(units), v = String(long * K[units]); Object.assign(f.plate, { w: v, h: String((long - 1) * K[units]), t: String((long - 2) * K[units]) }); return f; };

test('a block on each side, turned and mirrored: it cuts there what is seen, and Take apart and the script leave it there', () => {
  const part = pattern(), was = gone(look(part)), { block } = keepOf(part, [0, 1, 2, 3], { name: 'P' });
  // (the middle of what is kept, on the plate it comes from)
  const mid = [0, 1].map((a) => Number(part.shapes[1][a ? 'y' : 'x']) - Number(block.shapes[1][a ? 'y' : 'x']));
  for (const on of SIDES) for (const [units, angle, flip] of [['inch', '', ''], ['mm', '90', 'yes'], ['inch', '25', 'yes']]) {
    const form = { ...cube(units), on }, k = K[units], P = look(form).plate, s = newOwn(form, rowOf(block), { T: P.T, mid: P.mid });
    assert.equal(s.on || 'top', on);
    assert.ok(s.shapes.every((q) => q.deep === 'depth'), 'nothing goes all through a big part');
    form.shapes = [{ ...s, angle, flip }];
    const r = look(form), now = gone(r), size = P.block.map((v) => v / k), at = P.mid.map((v) => v / k), a = Number(angle) * Math.PI / 180;
    assert.deepEqual(errors(r), []);
    assert.deepEqual([r.shapes[0].on, !!r.shapes[0].off, r.all.length], [on, false, 1]);
    let cut = 0;
    for (let i = 0; i < 40; i += 1) for (let j = 0; j < 30; j += 1) for (const d of [0.11, 0.26, 0.41, 0.63]) {
      const p = [-1.95 + i / 10.3, -1.45 + j / 10.3], x = (flip ? -1 : 1) * (p[0] - mid[0]), y = p[1] - mid[1], q = [at[0] + Math.cos(a) * x - Math.sin(a) * y, at[1] + Math.sin(a) * x + Math.cos(a) * y], there = was([p[0] + 2, p[1] + 1.5, -d]);
      assert.equal(now(ON[on](q, d, size)), there, `${on} ${units} ${angle} ${flip}: ${p} ${d}`);
      if (there) cut += 1;
    }
    assert.ok(cut > 150, String(cut));
    // single shapes of it: on that side, and the same
    const apart = takenApart(form, 0).form;
    assert.ok(apart.shapes.every((q) => (q.on || 'top') === on && !q.own));
    const same = gone(look(apart));
    for (let n = 0; n < 1500; n += 1) { const m = size.map((v, c) => (c === 2 ? -1 : 1) * v * ((n * [0.754877, 0.569840, 0.311][c]) % 1)); assert.equal(same(m), now(m)); }
    const script = buildScript(form), back = readScript(script);
    assert.equal(buildScript(back), script);
    assert.deepEqual([back.shapes.length, back.shapes[0].kind, back.shapes[0].on || 'top'], [1, 'own', on]);
    if (on !== 'top') assert.match(script, new RegExp(`look_at\\("${on}"`));
  }
});

test('a row of blocks on a side, the same block on two sides, and a number that was changed in the Python goes back into the right one', () => {
  const { block } = keepOf(pattern(), [0, 1, 2, 3], { name: 'P' }), form = cube('inch'), put = (on, more) => { const f = { ...form, on }, P = look({ ...f, shapes: [] }).plate; form.shapes.push({ ...newOwn(f, rowOf(block), { T: P.T, mid: P.mid }), ...more }); };
  put('left', { n: '2', way: 'y', gap: '2.5', x: '4', y: '2' });
  put('front', {});
  put('top', { x: '5', y: '5' });
  const r = look({ ...form, on: 'front' });
  assert.deepEqual(errors(r), []);
  assert.deepEqual(r.all.map((q) => [q.on, q.parts.length]), [['left', 8], ['front', 4], ['top', 4]]);
  assert.deepEqual(r.shapes.map((q) => !!q.off), [true, false, true]);
  // what is behind is seen faintly, and belongs to the blocks
  assert.deepEqual([...new Set(r.hidden.map((q) => q.i))].sort(), [0, 2]);
  assert.deepEqual([...new Set(r.cuts().map((c) => c.it.i))].sort(), [0, 1, 2]);
  const script = buildScript(form), names = r.flat.all.filter((q) => q.i >= 0 && q.on === 'front' && q.kind === 'pocket').map((q) => q.base);
  assert.equal(names.length, 1);
  const back = readScript(script.replace(new RegExp(`^${names[0]}_length = \\S+`, 'm'), `${names[0]}_length = 1.35`));
  assert.deepEqual(back.shapes.map((s) => s.shapes[0].w), ['1.2', '1.35', '1.2']);
  assert.deepEqual(back.shapes.map((s) => s.on || 'top'), ['left', 'front', 'top']);
  // counted from the middle, and in the other unit: the same part
  const was = gone(r);
  for (const f of [countFrom(form, 'middle'), inUnits(form, 'mm')]) { const now = gone(look(f)); assert.deepEqual(errors(look(f)), []); for (let n = 0; n < 4000; n += 1) { const m = [9, 8, -7].map((v, c) => v * ((n * [0.754877, 0.569840, 0.311][c]) % 1)); assert.equal(now(m), was(m)); } }
});

test('in 3D a block on another side is met and outlined as the one it is', () => {
  const { block } = keepOf(pattern(), [0, 1], { name: 'P' }), form = cube('inch'), f = { ...form, on: 'right' }, P = look(f).plate;
  form.shapes = [shape(form, 'hole', { lay: 'one', x: '1', y: '1', deep: 'depth', depth: '0.5' }), { ...newOwn(f, rowOf(block), { T: P.T, mid: P.mid }) }];
  const s = form.shapes[1], p = [Number(s.x) + Number(s.shapes[0].x), Number(s.y) + Number(s.shapes[0].y)], to = ON.right(p, 0.3, P.block);
  for (const on of ['top', 'front', 'right']) { const r = look({ ...form, on }), dir = [-0.9, 0.05, -0.05], got = shapeSeen(r, rayIn(r, { o: to.map((v, a) => v - 5 * dir[a]), dir })); assert.deepEqual([got.i, got.side], [1, 'right']); }
  const r = look({ ...form, on: 'top' }), at = (q, down = 0) => { const v = inView(r, q, down); return [100 * v[0] + 30 * v[1], -100 * v[2] - 40 * v[1]]; };
  const rims = overNodes(r, -1, at, 0.01, { solid: true, lit: { do: 'view', i: 1 } }).filter((q) => /soft/.test(q[1].class));
  assert.equal(rims.length, 2);
  assert.ok(rims.every((q) => !/NaN/.test(q[1].d)));
  assert.equal(wayOn('right', [1, 0, 0])[2], 1);
});

test('a whole part with something on five sides: kept, through a file, and on an empty plate the same part again', () => {
  for (const units of ['inch', 'mm']) for (const from of ['corner', 'middle']) {
    const form = { ...cube(units, 5), from }, k = K[units], n = (v) => String(+(v * k).toFixed(5)), off = from === 'middle', put = (on, kind, x, y, more) => { const f = { ...form, on, shapes: [] }, P = look(f).plate; form.shapes.push({ ...newShape(kind, f), x: n(x + P.left / k), y: n(y + P.front / k), ...more }); };
    put('top', 'pocket', 2, 2, { form: 'rect', w: n(1.5), h: n(1), r: n(0.2), deep: 'depth', depth: n(0.4) });
    put('top', 'hole', 4, 3, { lay: 'one', type: 'thread', thread: units === 'mm' ? 'M6x1' : '1/4-20', deep: 'depth', depth: n(0.6) });
    put('front', 'hole', 0, 0, { lay: 'corners', ix: n(0.6), iy: n(0.5), dia: n(0.25), deep: 'depth', depth: n(0.5) });
    put('front', 'slot', 2.5, 1.5, { w: n(1), h: n(0.3), angle: '40', depth: n(0.25) });
    put('left', 'hole', 1, 1.5, { lay: 'row', way: 'x', n: '3', gap: n(0.7), dia: n(0.3), deep: 'depth', depth: n(0.7) });
    put('bottom', 'pocket', 3, 1, { form: 'round', dia: n(0.8), deep: 'depth', depth: n(0.3) });
    put('back', 'step', 0, 0, { where: 'back', w: n(0.3), depth: n(0.4) });
    const f1 = { ...form, on: 'left' }, { block } = keepOf(pattern(), [1, 3], { name: 'Q' }), P = look({ ...f1, on: 'right', shapes: [] }).plate;
    form.shapes.push({ ...newOwn({ ...form, on: 'right' }, rowOf(block), { T: P.T, mid: P.mid }), angle: '90' });
    assert.deepEqual(errors(look(form)), []);
    const got = keepOf(f1, form.shapes.map((_s, i) => i), { name: 'All of it', all: true });
    assert.deepEqual([got.left, got.bad, got.other], [[], [], []]);
    const [kept] = inFile(fileOf([cleanBlock(JSON.parse(JSON.stringify(got.block)))])).blocks, r = look(form), was = gone(r);
    assert.match(pictureOwn(kept), /stroke-dasharray/);
    for (const to of ['corner', 'middle']) {
      const back = partOfBlock(kept, to), now = look(back), same = gone(now);
      assert.deepEqual([errors(now), back.from, now.plate.block], [[], to, r.plate.block]);
      assert.deepEqual([...new Set(now.all.map((q) => q.on))].sort(), ['back', 'bottom', 'front', 'left', 'right', 'top']);
      let cut = 0;
      for (let i = 0; i < 9000; i += 1) { const m = r.plate.block.map((v, c) => (c === 2 ? -1 : 1) * v / k * ((i * [0.754877, 0.569840, 0.311][c]) % 1)); assert.equal(same(m), was(m), `${units} ${from} ${to} ${m}`); if (was(m)) cut += 1; }
      assert.ok(cut > 200);
      const script = buildScript(back);
      assert.equal(buildScript(readScript(script)), script);
    }
    assert.equal(off, form.from === 'middle');
  }
});

test('a part with all of it on its sides can be kept as a whole, one without anything on it can not', () => {
  const form = cube('inch', 4);
  form.shapes = [{ ...shape({ ...form, on: 'front' }, 'hole', {}) }];
  const { block } = keepOf(form, [0], { name: 'F', all: true }), kept = cleanBlock(block);
  assert.deepEqual([kept.shapes.length, kept.edge.length, kept.edge[0].on], [0, 1, 'front']);
  assert.deepEqual(partOfBlock(kept, 'corner').shapes.map((s) => [s.kind, s.on]), [['hole', 'front']]);
  assert.equal(cleanBlock({ ...kept, edge: [] }), null);
  assert.equal(cleanBlock({ ...kept, plate: undefined }), null);
  assert.equal(cleanBlock({ ...kept, edge: [{ kind: 'pad', on: 'front' }] }), null);
});

test('copied to another side: where it is on its own, or in the middle when there is no room; through a plate is not through a block, and back again it is', () => {
  const form = newForm('inch');
  Object.assign(form.plate, { w: '4', h: '3', t: '0.5' });
  form.shapes = [shape(form, 'hole', { lay: 'one', x: '1', y: '2', dia: '0.2', deep: 'through' }), shape(form, 'hole', { lay: 'one', x: '1.5', y: '2.1', dia: '0.2', deep: 'through' })];
  const to = (f, which, on) => { const list = copiedTo(f, which, on), out = { ...f, on, shapes: [...f.shapes, ...list] }; return { list, out, r: look(out) }; };
  const a = to(form, [0, 1], 'front');
  // (the front is only half an inch high)
  assert.deepEqual(a.list.map((s) => [s.on, s.x, s.y, s.deep, s.depth]), [['front', '1.75', '0.2', 'depth', '0.5'], ['front', '2.25', '0.3', 'depth', '0.5']]);
  assert.deepEqual(errors(a.r), []);
  const b = to(form, [0, 1], 'bottom');
  assert.deepEqual(b.list.map((s) => [s.on, s.x, s.y, s.deep]), [['bottom', '1', '2', 'through'], ['bottom', '1.5', '2.1', 'through']]);
  const c = to({ ...a.out, shapes: a.list }, [0, 1], 'top');
  assert.deepEqual(c.list.map((s) => [s.on, s.deep]), [[undefined, 'through'], [undefined, 'through']]);
  const { block } = keepOf(form, [0, 1], { name: 'two' }), f = { ...form, on: 'front' }, P = look(f).plate, own = { ...form, on: 'front', shapes: [newOwn(f, rowOf(block), { T: P.T, mid: P.mid })] }, d = to(own, [0], 'back');
  assert.deepEqual([d.list[0].on, d.list[0].shapes[0].deep, d.list[0].shapes[0].depth], ['back', 'depth', '0.5']);
  assert.deepEqual(errors(d.r), []);
  // a pad stays on the top
  assert.deepEqual(copiedTo({ ...form, shapes: [shape(form, 'pad', {})] }, [0], 'front'), []);
});

// ------------------------------------------------------------------ by hand
const kept = new Map(), store = { get: (k) => kept.get(k) ?? '', set: (k, v) => { kept.set(k, String(v)); } }, shift = { shiftKey: true };
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); } };
const settle = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => { setTimeout(r, 1); }); };
function card(d, long = 4) {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, win = windowOf(document), box = buildBox(el, d, { win, go() {}, changed() {} });
  document.body.append(box);
  const h = hands(document, win, long), $ = (sel) => win.host.querySelector(sel), side = (id) => $(`.bb-six [data-side="${id}"]`).fire('click', {}), press = (sel, text) => $(sel).querySelectorAll('button').find((b) => b.textContent === text).fire('click', { detail: 1 });
  return { document, win, box, h, $, side, press, now: () => win.host.querySelectorAll('.bb-six button').find((b) => b.classList.contains('on')).dataset.side, marks: () => ($('.bo-bar').hidden ? '' : $('.bo-many').textContent.replace('press others, too', '')),
    to: () => $('.bo-to').querySelectorAll('option').map((o) => o.textContent), copy: (on) => { $('.bo-to').value = on; $('.bo-to').fire('change'); },
    async mine(name) { $('.ready').fire('click', { detail: 1 }); await settle(); press('.rd', 'Mine'); await settle(); $('.rd').querySelectorAll('.rd-own').find((b) => b.querySelector('b').textContent === name).querySelector('.rd-one').fire('click', { detail: 1 }); } };
}

test('marked by hand on a side, moved together, copied to another one; those of other sides are never among them', async () => {
  kept.clear();
  const d = newBuild('inch');
  d.form.plate.t = '2';
  const c = card(d), put = (x, y) => { c.h.tool('hole'); c.h.press(x, y); };
  put(1, 1);
  c.side('front');
  put(1, 1);
  put(2, 1);
  put(3, 1);
  c.h.press(1, 1);
  c.h.press(2, 1, shift);
  assert.equal(c.marks(), '2 shapes');
  // another side: none of them is marked any more, and the first there begins anew
  c.side('top');
  assert.equal(c.marks(), '');
  c.h.press(1, 1, shift);
  assert.equal(c.marks(), '1 shape');
  c.side('front');
  assert.equal(c.marks(), '');
  // a frame round all: only the three of this side
  c.h.pull([0.3, 0.3], [3.7, 1.7], { ctrlKey: true });
  assert.equal(c.marks(), '3 shapes');
  c.h.pull([2, 1], [2, 1.25]);
  assert.deepEqual(d.form.shapes.map((s) => s.y), ['1', '1.25', '1.25', '1.25']);
  assert.deepEqual(c.to(), ['Copy to', 'Top', 'Bottom', 'Back', 'Left', 'Right']);
  c.copy('back');
  assert.deepEqual([c.now(), c.marks(), d.form.shapes.length], ['back', '3 shapes', 7]);
  assert.deepEqual(d.form.shapes.slice(4).map((s) => [s.on, s.x, s.y]), [['back', '1', '1.25'], ['back', '2', '1.25'], ['back', '3', '1.25']]);
  // they are marked: they move at once
  c.h.pull([1, 1.25], [1, 0.75]);
  assert.deepEqual(d.form.shapes.map((s) => s.y), ['1', '1.25', '1.25', '1.25', '0.75', '0.75', '0.75']);
  c.$('.back').fire('click', {});
  c.$('.back').fire('click', {});
  assert.deepEqual([d.form.shapes.length, c.marks()], [4, '']);
  c.$('.forth').fire('click', {});
  assert.deepEqual([d.form.shapes.length, c.now()], [7, 'back']);
  c.side('front');
  c.h.pull([0.3, 0.3], [3.7, 1.7], shift);
  c.h.key('Delete');
  assert.deepEqual(d.form.shapes.map((s) => s.on || 'top'), ['top', 'back', 'back', 'back']);
  // in 3D: Shift beside all shapes keeps those that are marked, a press without it lets go of them
  c.side('top');
  put(2, 1);
  c.win.host.querySelectorAll('.bb-side .seg button')[1].fire('click', {});
  c.h.press(1, 1);
  c.h.press(2, 1, shift);
  assert.equal(c.marks(), '2 shapes');
  c.h.press(3.5, 2.5, shift);
  assert.equal(c.marks(), '2 shapes');
  c.h.press(3.5, 2.5);
  assert.equal(c.marks(), '');
});

test('kept from a side and put on others by a press; the whole part on an empty plate, and undone', async () => {
  kept.clear();
  const d = newBuild('inch');
  d.form.plate.t = '2';
  const c = card(d);
  c.side('front');
  c.h.tool('hole');
  c.h.press(1, 1);
  c.h.tool('hole');
  c.h.press(2, 1);
  c.h.press(1, 1, shift);
  c.press('.bo-bar', 'Keep as my own');
  c.$('.bo-ask input').value = 'Two';
  c.$('.bo-ask input').fire('keydown', { key: 'Enter' });
  await settle();
  c.side('left');
  await c.mine('Two');
  // (this side is 3 in long)
  hands(c.document, c.win, 3).press(1.5, 1);
  assert.deepEqual([d.form.shapes[2].kind, d.form.shapes[2].on, d.form.shapes[2].x, d.form.shapes[2].y], ['own', 'left', '1.5', '1']);
  assert.deepEqual(c.box.querySelectorAll('.bd-side').map((q) => q.textContent), ['Front', 'Left']);
  c.h.key('r');
  assert.equal(d.form.shapes[2].angle, '90');
  // loaded again out of its script: the block is still one, on its side
  assert.deepEqual(buildBehind(buildScript(d.form)).form.shapes.map((s) => [s.kind, s.on]), [['hole', 'front'], ['hole', 'front'], ['own', 'left']]);
  // all of it, on an empty plate
  c.$('.ready').fire('click', { detail: 1 });
  await settle();
  c.press('.rd', 'Mine');
  await settle();
  c.press('.rd', 'Keep this whole part');
  c.$('.bo-ask input').value = 'Whole';
  c.$('.bo-ask input').fire('keydown', { key: 'Enter' });
  await settle();
  assert.ok(c.win.said.at(-1).includes('is kept'), c.win.said.at(-1));
  const d2 = newBuild('inch'), c2 = card(d2);
  c2.side('front');
  await c2.mine('Whole');
  assert.equal(c2.now(), 'top');
  assert.deepEqual([d2.form.plate.t, d2.form.shapes.map((s) => [s.kind, s.on])], ['2', [['own', 'front'], ['own', 'left']]]);
  const a = gone(look(d.form)), b = gone(look(d2.form));
  for (let n = 0; n < 5000; n += 1) { const m = [4, 3, -2].map((v, q) => v * ((n * [0.754877, 0.569840, 0.311][q]) % 1)); assert.equal(a(m), b(m)); }
  c2.$('.back').fire('click', {});
  assert.deepEqual([d2.form.plate.t, d2.form.shapes.length], ['0.5', 0]);
  // on a plate with something on it already nothing of it is for the top: it says so, and nothing is lost
  c2.h.tool('hole');
  c2.h.press(1, 1);
  await c2.mine('Whole');
  assert.equal(d2.form.shapes.length, 1);
  assert.match(c2.win.said.at(-1), /begin a new part/);
  assert.equal(flatOf(look(d2.form)).length, 1);
});

test('all sorts of things done with blocks and marked shapes on all sides, one after the other: nothing breaks, all is undone, and the script is read back', async () => {
  let a = 41;
  const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; }, one = (list) => list[Math.floor(rnd() * list.length)], count = {};
  for (const units of ['inch', 'mm']) {
    kept.clear();
    const d = newBuild(units), k = K[units];
    d.form.plate.t = String(2 * k);
    const c = card(d), $ = c.$, plain = () => { const { on, ...f } = d.form; return JSON.stringify(f); }, states = [plain()], left = (text) => c.box.querySelectorAll('button').find((b) => b.textContent === text), bar = (text) => !$('.bo-bar').hidden && $('.bo-bar').querySelectorAll('button').find((b) => b.textContent === text && !b.disabled);
    for (let n = 0; n < 130; n += 1) {
      const P = look(d.form).plate, h = hands(c.document, c.win, Math.max(P.L, P.W)), at = () => [P.left + (0.05 + 0.9 * rnd()) * P.L, P.front + (0.05 + 0.9 * rnd()) * P.W], m = d.form.shapes.length, what = one(['side', 'side', 'put', 'put', 'put', 'frame', 'frame', 'shift', 'keep', 'keep', 'block', 'block', 'block', 'pull', 'pull', 'copy', 'copy', 'turn', 'mirror', 'apart', 'whole', 'remove', 'undo', 'undo', 'redo', 'esc']);
      count[what] = (count[what] || 0) + 1;
      if (what === 'side') c.side(one(SIDES)); else if (what === 'put' && m < 12) { h.tool(one(['hole', 'pocket', 'slot'])); h.press(...at()); assert.equal(d.form.shapes.length, m + 1); } else if (what === 'frame') { h.key('Escape'); h.pull([P.left - 0.05 * P.L, P.front - 0.05 * P.W], [P.right + 0.05 * P.L, P.back + 0.05 * P.W], shift); } else if (what === 'shift') h.press(...at(), shift);
      else if ((what === 'keep' && bar('Keep as my own')) || (what === 'whole' && m)) { if (what === 'keep') bar('Keep as my own').fire('click', {}); else { $('.ready').fire('click', { detail: 1 }); await settle(); c.press('.rd', 'Mine'); await settle(); c.press('.rd', 'Keep this whole part'); } if (!$('.bo-ask').hidden) $('.bo-ask input').fire('keydown', { key: 'Enter' }); await settle(); } else if (what === 'block' && m < 12) { $('.ready').fire('click', { detail: 1 }); await settle(); if ($('.rd') && !$('.rd').hidden) { c.press('.rd', 'Mine'); await settle(); const was = c.win.said.length; one($('.rd').querySelectorAll('.rd-one')).fire('click', { detail: 1 }); if (c.win.said.length === was || d.form.shapes.length === m) h.press(...at()); h.key('Escape'); } }
      else if (what === 'pull') h.pull(at(), at()); else if (what === 'copy' && !$('.bo-bar').hidden && m < 12) { const to = one($('.bo-to').querySelectorAll('option').slice(1)); if (to) { const many = c.marks(); c.copy(to.value); assert.equal(c.now(), to.value); if (d.form.shapes.length - m === Number(many.split(' ')[0])) assert.equal(c.marks(), many); } } else if (what === 'turn' && left('Turn 90\u00b0')) left('Turn 90\u00b0').fire('click', {}); else if (what === 'mirror' && left('Mirror')) left('Mirror').fire('click', {});
      else if (what === 'apart' && left('Take apart')) { const on = c.now(); left('Take apart').fire('click', {}); assert.equal(c.now(), on); } else if (what === 'remove' && rnd() < 0.3 && bar('Remove')) bar('Remove').fire('click', {}); else if (what === 'undo') $('.back').fire('click', {}); else if (what === 'redo') $('.forth').fire('click', {}); else if (what === 'esc') h.key('Escape');
      const r = look(d.form), marked = c.h.$('.over').innerHTML.includes('rim marked');
      assert.equal(r.shapes.length, d.form.shapes.length);
      assert.deepEqual(r.all.map((q) => q.on), d.form.shapes.map((s) => s.on || 'top'));
      assert.ok(d.picked < 0 || !r.shapes[d.picked].off, 'what is picked is on the side that is looked at');
      if (!c.marks()) assert.ok(!marked || !$('.bo-ask').hidden);
      if (r.ok) { const s = buildScript(d.form), back = readScript(s); assert.ok(back, s); assert.equal(buildScript(back), s); }
      if (plain() !== states.at(-1)) states.push(plain());
    }
    assert.ok(d.form.shapes.length < 80);
    for (let n = 0; n < 500 && !$('.back').disabled; n += 1) $('.back').fire('click', {});
    assert.equal(plain(), states[0]);
  }
  assert.equal(Object.keys(count).length, 16, JSON.stringify(count));
});
