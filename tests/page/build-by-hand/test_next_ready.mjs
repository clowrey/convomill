// The panel of ready-made shapes in Build (page/build-by-hand/next_ready.js), and such a shape in the big window and in the list at the left, on a page made of nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBehind, buildBox, createDraft, newBuild, pythonOf } from '../../../page/build-by-hand/next_build.js';
import { hands, windowOf } from '../../helpers/build_window.mjs';
import { createPage } from '../../helpers/fake_page.mjs';

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); } };
const settle = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => { setTimeout(r, 1); }); };
function card(d) {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, seen = [];
  const win = windowOf(document), box = buildBox(el, d, { win, go() {}, changed: (what) => seen.push(what) });
  document.body.append(box);
  win.host.querySelector('.bb-side button').click();
  const h = hands(document, win), panel = () => win.host.querySelector('.rd'), shown = () => !!panel() && !panel().hidden, names = () => panel().querySelectorAll('.rd-one b').map((b) => b.textContent);
  return { document, win, box, h, seen, panel, shown, names, field: (key) => box.querySelector(`[data-key="${key}"]`), button: (text) => box.querySelectorAll('button').find((b) => b.textContent === text), notes: () => box.querySelectorAll('.bd-notes p').map((p) => p.textContent), titles: () => box.querySelectorAll('.bd-what b').map((b) => b.textContent).slice(1), open: async () => { win.host.querySelector('.ready').fire('click', { detail: 1 }); await settle(); }, find: (text) => { const e = panel().querySelector('.rd-find'); e.value = text; e.fire('input'); }, one: (name) => panel().querySelectorAll('.rd-one').find((b) => b.querySelector('b').textContent === name) };
}

test('opened, looked for, pressed, put on the middle of the plate', async () => {
  const d = newBuild('inch'), c = card(d);
  assert.equal(c.panel(), null);                                   // (nothing of it is there before it is opened)
  await c.open();
  assert.ok(c.shown());
  assert.deepEqual(c.panel().querySelectorAll('.rd-group b').map((b) => b.textContent), ['Mine', 'Motors', 'Bearings', 'O-rings', 'Pins', 'Fans', 'Screws and nuts', 'Rails and profiles', 'Openings', 'Handles, hinges']);
  c.find('nema 23');
  assert.equal(c.names()[0], 'NEMA 23 motor');
  c.one('NEMA 23 motor').fire('click', { detail: 1 });
  assert.deepEqual([c.shown(), c.h.$('.bb-hint').textContent, d.form.shapes.length], [false, 'NEMA 23 motor: press where its middle is', 0]);
  c.h.fire('pointermove', c.h.at(2.02, 1.53), { buttons: 0 });      // it goes along, with its outline
  assert.ok(c.h.$('.base .outline') && d.form.shapes.length === 0);
  c.h.press(2.02, 1.53);
  const [s] = d.form.shapes;
  assert.deepEqual([s.kind, s.x, s.y, c.titles(), d.picked, c.win.host.querySelector('.ready').classList.contains('on')], ['made', '2', '1.5', ['NEMA 23 motor'], 0, false]);
  assert.deepEqual(['0.holes', '0.screw', '0.ring', '0.x', '0.y', '0.angle', '0.depth'].map((k) => !!c.field(k)), [true, true, true, true, true, true, false]);
  assert.match(c.notes()[0], /^Hole for the ring: 1\.501 to 1\.503 in/);
  // only what is needed is asked: the ring sunk to a depth asks how deep
  c.field('0.ring').choose('depth');
  assert.deepEqual([c.field('0.depth').value, c.field('0.shaft').value], ['0.15', '0.375']);
  // pulled, turned with a key, undone as one thing
  c.document.body.focus?.();
  c.win.host.focus();
  c.h.pull([2, 1.5], [2.3, 1.5]);
  assert.equal(d.form.shapes[0].x, '2.3');
  c.h.key('r');
  assert.equal(d.form.shapes[0].angle, '90');
  c.h.key('z', { ctrlKey: true });
  c.h.key('z', { ctrlKey: true });
  assert.deepEqual([d.form.shapes[0].x, d.form.shapes[0].angle], ['2', '']);
  c.h.key('z', { ctrlKey: true }); c.h.key('z', { ctrlKey: true });
  assert.equal(d.form.shapes.length, 0);
  // those used last are on top the next time
  await c.open();
  assert.deepEqual(c.names(), ['NEMA 23 motor']);
  c.h.key('Escape');
  assert.equal(c.shown(), false);
});

test('a bearing: how it fits is three buttons, each with what it means; its limits stand under them', async () => {
  const d = newBuild('inch'), c = card(d);
  await c.open();
  c.find('608');
  c.panel().querySelector('.rd-find').fire('keydown', { key: 'Enter' });          // by the keyboard it goes where there is room
  assert.deepEqual([d.form.shapes.length, c.titles()], [1, ['608 bearing, slide']]);
  const three = c.box.querySelectorAll('.bd-cards button');
  assert.deepEqual(three.map((b) => b.querySelector('b').textContent), ['Press', 'Slide', 'Loose']);
  three[0].click();
  assert.deepEqual([d.form.shapes[0].fit, c.titles()], ['press', ['608 bearing, press']]);
  assert.match(c.notes()[0], /21\.972 to 21\.993 mm\), N7/);
  assert.equal(c.field('0.depth').value, '7 mm');
  // the script says it, and the form comes back from it
  const back = buildBehind(pythonOf(d, 'corner'));
  assert.deepEqual([back.form.shapes[0].kind, back.form.shapes[0].fit, back.form.shapes[0].row.n], ['made', 'press', '608 bearing']);
  // another size in the same place
  c.button('Another size').fire('click', { detail: 1 });
  await settle();
  assert.ok(c.shown() && c.names().length > 60);
  c.find('6001');
  c.one('6001 bearing').fire('click', { detail: 1 });
  assert.deepEqual([d.form.shapes.length, d.form.shapes[0].row.id, d.form.shapes[0].fit, c.titles()], [1, '6001', 'press', ['6001 bearing, press']]);
});

test('taken apart it is plain shapes, and what must be right goes along, also undone and out of the browser\u2019s store', async () => {
  const d = newBuild('mm'), c = card(d);
  await c.open();
  c.find('608'); c.one('608 bearing').fire('click', { detail: 1 });
  c.h.fire('pointerdown', c.h.at(2, 1.5)); c.h.fire('pointerup', c.h.at(2, 1.5));
  c.button('Take apart').click();
  assert.deepEqual(d.form.shapes.map((s) => s.kind), ['pocket', 'hole']);
  assert.deepEqual(d.tight, ['hold_size("hole", 22, tol(0, 0.021))']);
  assert.match(pythonOf(d, 'corner'), /^hold_size\("hole", 22, tol\(0, 0\.021\)\)$/m);
  const all = new Map(), draft = createDraft({ get: (k, or) => all.get(k) ?? or, set: (k, v) => all.set(k, v) });
  draft.save(d);
  assert.deepEqual(draft.load().d.tight, d.tight);
  c.win.host.focus();
  c.h.key('z', { ctrlKey: true });
  assert.deepEqual([d.form.shapes.map((s) => s.kind), d.tight], [['made'], []]);
});

test('taken apart, its limits are shown, go along into the other unit, and are said when another one of its size has other ones', async () => {
  const d = newBuild('mm'), c = card(d), all = () => c.box.querySelectorAll('p').map((p) => p.textContent).join(' / '), begins = (sel, text) => c.box.querySelectorAll(sel).find((b) => b.textContent.startsWith(text));
  await c.open();
  c.find('608'); c.one('608 bearing').fire('click', { detail: 1 });
  c.h.fire('pointerdown', c.h.at(2, 1.5)); c.h.fire('pointerup', c.h.at(2, 1.5));
  c.button('Take apart').click();
  assert.match(all(), /Must be right: 22 to 22\.021 mm/);
  begins('.bd-head', 'Plate').click();
  c.button('in').click();
  assert.deepEqual(d.tight, ['hold_size("hole", 0.866142, tol(0, 0.000827))']);
  assert.match(pythonOf(d, 'corner'), /^hold_size\("hole", 0\.866142, tol\(0, 0\.000827\)\)$/m);
  c.button('mm').click();
  assert.match(d.tight[0], /^hold_size\("hole", 22(\.00000\d|)?, tol\(0, 0\.021(00\d+)?\)\)$/);
  await c.open();
  c.find('608'); c.one('608 bearing').fire('click', { detail: 1 });
  c.h.fire('pointerdown', c.h.at(3, 1.5)); c.h.fire('pointerup', c.h.at(3, 1.5));
  assert.doesNotMatch(all(), /taken apart and has other limits/);
  begins('.bd-cards button', 'Press').click();
  assert.match(all(), /taken apart and has other limits/);
});

test('another size keeps what was chosen: right through, how many holes, what a ring goes round; what belongs to the thing is that of the new one', async () => {
  const d = newBuild('mm'), c = card(d), begins = (sel, text) => c.box.querySelectorAll(sel).find((b) => b.textContent.startsWith(text)), s = () => d.form.shapes.at(-1);
  Object.assign(d.form.plate, { w: '300', h: '200', t: '20' });
  const put = async (text, name) => { await c.open(); c.find(text); c.one(name).fire('click', { detail: 1 }); c.h.fire('pointerdown', c.h.at(2, 1.5)); c.h.fire('pointerup', c.h.at(2, 1.5)); }, other = async (text, name) => { begins('button', 'Another size').click(); await settle(); c.find(text); c.one(name).fire('click', { detail: 1 }); await settle(); };
  await put('6203', '6203 bearing');
  c.field('0.seat').choose('through');
  await other('6204', '6204 bearing');
  assert.deepEqual([s().row.id, s().seat], ['6204', 'through']);
  c.field('0.seat').choose('shoulder'); c.field('0.clip').choose('yes');
  await other('6201', '6201 bearing');
  assert.deepEqual([s().seat, s().clip, s().depth, s().under], ['shoulder', 'yes', '13.97', '27.8']);
  await put('o-ring 80 x 3', 'O-ring, 3 mm cord');
  assert.deepEqual([s().inner, 'inner' in s().row.s], ['80', false]);
  await other('o-ring 2', 'O-ring, 2 mm cord');
  assert.deepEqual([s().row.s.cord, s().inner], [2, '80']);
  await put('rail 15', 'Linear rail 15 mm');
  const n = c.field('2.n'); n.value = '3'; n.oninput();
  await other('rail 20', 'Linear rail 20 mm');
  assert.deepEqual([s().row.id, s().n], ['rail-20', '3']);
});

test('a port is looked for: where its thread is', async () => {
  const c = card(newBuild('inch'));
  await c.open();
  for (const q of ['1/2 npt', 'g 3/4', 'port']) { c.find(q); assert.match(c.panel().textContent + c.panel().querySelectorAll('p').map((p) => p.textContent).join(), /choose Hole, and take Threaded/, q); }
  c.find('608'); assert.equal(c.panel().querySelectorAll('.rd-list p').length, 0);
});

test('an O-ring by the hole it goes round, and what is not in the list', async () => {
  const d = newBuild('inch'), c = card(d);
  await c.open();
  c.panel().querySelectorAll('.rd-group').find((b) => b.textContent.startsWith('O-rings')).fire('click', { detail: 1 });
  assert.equal(c.panel().querySelector('.rd-round').hidden, false);
  c.panel().querySelector('.rd-round input').type('1 1/2');
  assert.ok(c.names().length >= 4 && c.names().every((n) => /^O-ring -/.test(n)), c.names().join());
  c.find('banana');
  assert.match(c.panel().querySelector('.rd-list').textContent, /Nothing is called/);
  // arrows go through the cards
  c.find('nema');
  c.panel().querySelector('.rd-find').fire('keydown', { key: 'ArrowDown' });
  assert.equal(c.document.activeElement, c.panel().querySelectorAll('.rd-one')[0]);
});
