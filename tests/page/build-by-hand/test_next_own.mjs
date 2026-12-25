// Somebody's own building blocks on the page (page/build-by-hand/next_own.js, own_kept.js): marked by hand, kept under a name, found under Mine, put again, changed, taken apart, into a file and back;
// on a page made of nothing, with a pretend service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBehind, buildBox, createDraft, newBuild, pythonOf } from '../../../page/build-by-hand/next_build.js';
import { newShape } from '../../../page/build-by-hand/build_design.js';
import { cleanBlock, newOwn, rowOf } from '../../../page/build-by-hand/own_blocks.js';
import { createKept, fileOf, inFile } from '../../../page/build-by-hand/own_kept.js';
import { hands, windowOf } from '../../helpers/build_window.mjs';
import { createPage } from '../../helpers/fake_page.mjs';

const kept = new Map(), store = { get: (k) => kept.get(k) ?? '', set: (k, v) => { kept.set(k, String(v)); } };
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); } };
const settle = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => { setTimeout(r, 1); }); };
function card(d) {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const win = Object.assign(windowOf(document), { files: [] });
  win.save = (...x) => win.files.push(x);
  const box = buildBox(el, d, { win, go() {}, changed() {} });
  document.body.append(box);
  win.host.querySelector('.bb-side button').click();
  const h = hands(document, win), $ = (sel) => win.host.querySelector(sel), panel = () => $('.rd'), inside = (e, text) => e.querySelectorAll('button').find((b) => b.textContent === text), names = () => panel().querySelectorAll('.rd-one b').map((b) => b.textContent);
  return { document, win, box, h, $, panel, names, field: (key) => box.querySelector(`[data-key="${key}"]`), left: (text) => inside(box, text), press: (sel, text) => inside($(sel), text).fire('click', { detail: 1 }), titles: () => box.querySelectorAll('.bd-row b').map((b) => b.textContent).slice(1),
    marks: () => ($('.bo-bar').hidden ? '' : $('.bo-many').textContent.replace('press others, too', '')), one: (name) => panel().querySelectorAll('.rd-own').find((b) => b.querySelector('b').textContent === name),
    async mine() { $('.ready').fire('click', { detail: 1 }); await settle(); if (!panel().querySelectorAll('.rd-own').length) inside(panel(), 'Mine').fire('click', { detail: 1 }); await settle(); }, async keep(name) { if (name !== undefined) { $('.bo-ask input').value = name; $('.bo-ask input').fire('input'); } $('.bo-ask input').fire('keydown', { key: 'Enter' }); await settle(); } };
}
/** a pocket in the middle of the plate, a hole left and one right of it, a step in front */
const part = () => { const d = newBuild('inch'), { form } = d; form.shapes.push({ ...newShape('pocket', form), w: '1', h: '0.5', r: '0.1', x: '2', y: '1.5' }, { ...newShape('hole', form), lay: 'one', x: '1', y: '1.5' }, { ...newShape('hole', form), lay: 'one', x: '3', y: '1.5' }, { ...newShape('step', form), where: 'front', w: '0.25' }); return d; };
const shift = { shiftKey: true };

test('marked with Shift, kept under a name, put into the next part, changed inside, mirrored, taken apart', async () => {
  kept.clear();
  const d = part(), c = card(d);
  c.h.press(2, 1.5);
  assert.equal(c.marks(), '');
  c.h.press(1, 1.5, shift);
  c.h.press(3, 1.5, shift);
  assert.equal(c.marks(), '3 shapes');
  assert.equal(c.h.$('.over').innerHTML.match(/rim marked/g).length, 3);
  c.h.press(3, 1.5, shift);
  assert.equal(c.marks(), '2 shapes');
  c.h.press(3, 1.5, shift);
  c.press('.bo-bar', 'Keep as my own');
  assert.equal(c.$('.bo-ask input').value, 'Pocket 1 \u00d7 0.5 and 2 more');
  assert.equal(c.marks(), '');
  await c.keep('Pocket with two pins');
  assert.ok(c.$('.bo-ask').hidden && c.win.said.at(-1).includes('is kept'));
  // the next part: found under Mine, with a picture; one press puts it, as one shape
  const d2 = newBuild('mm'), c2 = card(d2);
  await c2.mine();
  assert.deepEqual(c2.names(), ['Pocket with two pins', 'Motor mount with its pocket', 'Two pins and four clamp threads']);
  assert.ok(c2.one('Pocket with two pins').querySelectorAll('svg path').length >= 3);
  c2.one('Pocket with two pins').querySelector('.rd-one').fire('click', { detail: 1 });
  assert.equal(c2.h.$('.bb-hint').textContent, 'Pocket with two pins: press where its middle is');
  const h2 = hands(c2.document, c2.win, 100);
  h2.press(50, 38);
  // (it is right as it is: the keys are for it at once, not for a number)
  c2.h.key('r');
  assert.deepEqual([d2.form.shapes[0].x, d2.form.shapes[0].angle], ['50', '90']);
  c2.h.key('z', { ctrlKey: true });
  assert.deepEqual([d2.form.shapes.length, d2.form.shapes[0].kind, d2.form.shapes[0].x, c2.titles()[0]], [1, 'own', '50', 'Pocket with two pins']);
  assert.deepEqual(['0.x', '0.angle', '0.0/w', '0.n'].map((k) => !!c2.field(k)), [true, true, false, true]);
  // it moves as one, with the hand and with the keys, and turns
  h2.pull([50, 38], [40, 38]);
  assert.equal(d2.form.shapes[0].x, '40');
  c2.win.host.focus();
  c2.h.key('r');
  assert.equal(d2.form.shapes[0].angle, '90');
  c2.h.key('z', { ctrlKey: true });
  assert.equal(d2.form.shapes[0].angle, '');
  // opened: a size inside, in the unit it was built in
  c2.box.querySelector('.bo-in .bd-head').fire('click', {});
  assert.equal(c2.field('0.0/w').value, '1');
  assert.match(c2.box.querySelector('.bo-in .bd-read').textContent, /^In inches/);
  c2.field('0.0/w').value = '1.2';
  c2.field('0.0/w').fire('input');
  assert.equal(c2.box.querySelector('.bo-in b').textContent, 'Pocket 1.2 \u00d7 0.5');
  c2.field('0.0/h').value = '';
  c2.field('0.0/h').fire('input');
  assert.equal(c2.box.querySelectorAll('.bd-oops').filter((e) => !e.hidden && e.textContent).map((e) => e.textContent).join(), 'Type a number');
  c2.field('0.0/h').value = '0.5';
  c2.field('0.0/h').fire('input');
  c2.left('Mirror').click();
  assert.equal(d2.form.shapes[0].flip, 'yes');
  // the Python opens as the same form, and so does what the browser keeps of a part that is not made yet
  const back = buildBehind(pythonOf(d2, 'corner'));
  assert.deepEqual([back.form.shapes[0].name, back.form.shapes[0].shapes[0].w, back.form.shapes[0].flip], ['Pocket with two pins', '1.2', 'yes']);
  const draft = createDraft({ get: (k) => kept.get(k), set: (k, v) => kept.set(k, v) });
  draft.save(d2);
  assert.equal(draft.load().d.form.shapes[0].shapes.length, 3);
  c2.left('Take apart').click();
  assert.deepEqual(d2.form.shapes.map((s) => s.kind), ['pocket', 'hole', 'hole']);
  c2.win.host.focus();
  c2.h.key('z', { ctrlKey: true });
  assert.deepEqual(d2.form.shapes.map((s) => s.kind), ['own']);
});

test('a frame with Shift, the steps at the edge are not in it; Delete takes all that are marked, and comes back as one', async () => {
  const d = part(), c = card(d);
  c.h.pull([0.05, 2.9], [3.95, 0.5], shift);
  assert.equal(c.marks(), '3 shapes');
  c.win.host.focus();
  c.h.key('Delete');
  assert.deepEqual([d.form.shapes.map((s) => s.kind), c.marks()], [['step'], '']);
  c.h.key('z', { ctrlKey: true });
  assert.equal(d.form.shapes.length, 4);
  c.h.pull([0.05, 2.9], [2.7, 0.5], shift);
  assert.equal(c.marks(), '2 shapes');
  c.h.key('Escape');
  assert.equal(c.marks(), '');
  // with Shift a shape still is pulled in finer steps
  c.h.pull([1, 1.5], [1.234, 1.5], shift);
  assert.deepEqual([c.marks(), d.form.shapes[1].x !== '1'], ['', true]);
});

test('all that are marked move together, by hand and with the keys; the button in the list keeps them all', async () => {
  kept.clear();
  const d = part(), c = card(d), at = () => d.form.shapes.slice(0, 3).map((s) => `${s.x} ${s.y}`);
  c.h.press(1, 1.5);
  c.h.press(3, 1.5, { ctrlKey: true });
  assert.equal(c.marks(), '2 shapes');
  c.h.pull([1, 1.5], [1.5, 2]);
  assert.deepEqual([at(), c.marks()], [['2 1.5', '1.5 2', '3.5 2'], '2 shapes']);
  c.win.host.focus();
  c.h.key('ArrowRight');
  assert.deepEqual(at(), ['2 1.5', '1.55 2', '3.55 2']);
  c.h.key('z', { ctrlKey: true });
  c.h.key('z', { ctrlKey: true });
  assert.deepEqual(at(), ['2 1.5', '1 1.5', '3 1.5']);
  c.h.pull([1, 1.5], [1.5, 2], {}, true);
  c.h.key('Escape');
  assert.deepEqual(at(), ['2 1.5', '1 1.5', '3 1.5']);
  c.left('Keep as my own').click();
  assert.equal(c.$('.bo-ask input').value, '2 \u00d7 Hole \u23000.25');
  await c.keep();
  await c.mine();
  assert.match(c.one('2 \u00d7 Hole \u23000.25').textContent, /2 shapes/);
});

test('a frame over a step: it reaches past the plate, and is not pulled by it', () => {
  const d = part(), c = card(d);
  c.h.pull([0.5, 0.1], [3.95, 2.9], shift);
  assert.deepEqual([c.marks(), d.form.shapes[3].w], ['3 shapes', '0.25']);
});

test('turned before or in its row, they lie as far apart as they are long there; a number of one\u2019s own stays', () => {
  const block = cleanBlock({ name: 'Long', units: 'mm', shapes: [{ kind: 'pocket', form: 'rect', w: '40', h: '15', r: '6', x: '0', y: '0', deep: 'depth', depth: '3' }] }), d = newBuild('mm');
  d.form.shapes.push(newOwn(d.form, rowOf(block), { mid: [15, 37] }));
  d.picked = 0;
  const c = card(d), s = d.form.shapes[0], say = (key, v, how = 'input') => { c.field(key).value = v; if (how === 'change') c.field(key).fire('change'); else c.field(key).fire('input'); }, turn = () => c.left('Turn 90\u00b0').click();
  turn();
  say('0.n', '3', 'change');
  assert.equal(s.gap, '20');
  turn();
  assert.equal(s.gap, '45');
  say('0.angle', '90');
  assert.deepEqual([s.gap, c.field('0.gap').value], ['20', '20']);
  say('0.gap', '33');
  turn();
  assert.equal(s.gap, '33');
});

test('on a phone: a finger that stays marks a shape, a press marks others, a pull is no mark', async () => {
  const d = part(), c = card(d), touch = { pointerType: 'touch' }, stay = (ms) => new Promise((r) => { setTimeout(r, ms); });
  c.h.fire('pointerdown', c.h.at(2, 1.5), touch);
  await stay(560);
  c.h.fire('pointerup', c.h.at(2, 1.5), touch);
  assert.equal(c.marks(), '1 shape');
  c.h.press(1, 1.5, touch);
  assert.equal(c.marks(), '2 shapes');
  c.$('.bo-bar .x').click();
  assert.equal(c.marks(), '');
  c.h.pull([2, 1.5], [2.5, 1.5], touch, true);
  await stay(560);
  c.h.fire('pointerup', c.h.at(2.5, 1.5), touch);
  assert.equal(c.marks(), '');
});

test('a whole part comes back with its plate on a new one, and as a pattern on another', async () => {
  kept.clear();
  const d = part();
  d.file = 'JAW';
  d.form.plate.w = '4.5';
  const c = card(d);
  await c.mine();
  c.press('.rd', 'Keep this whole part');
  assert.equal(c.$('.bo-ask input').value, 'JAW');
  await c.keep();
  const e = newBuild('mm'), c2 = card(e);
  await c2.mine();
  c2.one('JAW').querySelector('.rd-one').fire('click', { detail: 1 });
  assert.deepEqual([e.units, e.form.units, e.form.plate.w, e.form.shapes.map((s) => s.kind)], ['inch', 'inch', '4.5', ['own', 'step']]);
  c2.win.host.focus();
  c2.h.key('z', { ctrlKey: true });
  assert.deepEqual([e.form.units, e.form.shapes.length], ['mm', 0]);
  const f = part(), c3 = card(f);
  await c3.mine();
  c3.one('JAW').querySelector('.rd-one').fire('click', { detail: 1 });
  assert.match(c3.win.said.at(-1), /stay behind/);
  assert.equal(f.form.shapes.length, 4);
});

test('renamed, changed without a question, deleted with Undo, into a file and back', async () => {
  kept.clear();
  const d = part(), c = card(d);
  c.h.press(2, 1.5);
  c.left('Keep as my own').click();
  await c.keep('Seat');
  c.h.press(1, 1.5);
  c.left('Keep as my own').click();
  c.$('.bo-ask input').value = 'seat';
  c.$('.bo-ask input').fire('input');
  assert.match(c.$('.bo-ask p').textContent, /becomes this/);
  await c.keep('Seat');
  await c.mine();
  assert.deepEqual(c.names(), ['Seat', 'Motor mount with its pocket', 'Two pins and four clamp threads']);
  assert.match(c.one('Seat').textContent, /1 shape, 0\.25/);
  const more = async (name, what) => { if (!c.one(name).querySelector('.rd-acts')) c.one(name).querySelector('.quiet').fire('click', {}); const b = c.one(name).querySelectorAll('.rd-acts button').find((q) => q.textContent === what); b.fire('click', {}); await settle(); };
  await more('Seat', 'Rename');
  const input = c.one('Seat').querySelector('.rd-acts input');
  input.value = 'Dowel';
  input.fire('keydown', { key: 'Enter' });
  await settle();
  assert.equal(c.names()[0], 'Dowel');
  await more('Dowel', 'Save to a file (.json)');
  const [name, text] = c.win.files[0];
  assert.equal(name, 'Dowel.blocks.json');
  for (const b of ['Dowel', 'Motor mount with its pocket']) {
    const order = c.names();
    await more(b, 'Delete');
    assert.ok(!c.names().includes(b));
    c.panel().querySelector('.rd-note button').fire('click', {});
    await settle();
    assert.deepEqual(c.names(), order);
  }
  const own = createKept(null, store);
  assert.equal(await own.load(), '');
  assert.deepEqual(inFile(text).blocks.map((b) => [b.name, b.shapes.length, b.id]), [['Dowel', 1, undefined]]);
  assert.equal(own.called(' dowel ').name, 'Dowel');
});

test('a file is only looked through: what is no block does not come in', () => {
  assert.throws(() => inFile('no'), /no file with building blocks/);
  assert.throws(() => inFile('{"blocks": 3}'), /no file with building blocks/);
  assert.throws(() => inFile(JSON.stringify({ what: 'ConvoMill building blocks', blocks: [{ shapes: [{ kind: 'x' }] }] })), /no block in it/);
  const list = createKept(null, store).list(), got = inFile(JSON.stringify({ ...JSON.parse(fileOf(list)), blocks: [...JSON.parse(fileOf(list)).blocks, { shapes: 'x' }, { units: 'mm', shapes: [{ kind: 'hole', dia: '5); import os' }] }] }));
  assert.deepEqual([got.blocks.length, got.lost], [list.length, 2]);
});

test('a service that says no is heard, and nothing typed is lost', async () => {
  const d = part(), c = card(d);
  const no = createKept({ get: async () => { throw new Error('gone'); }, post: async () => ({ ok: false, message: 'Look only' }) }, store);
  assert.match(await no.load(), /did not come/);
  assert.equal(no.list().length, 2);
  assert.deepEqual(((r) => [r.ok, r.message])(await no.keep({ name: 'x' })), [false, 'Look only']);
  c.h.press(1.5, 0.1);
  assert.equal(c.left('Keep as my own'), undefined);            // (a step belongs to the edge)
});
