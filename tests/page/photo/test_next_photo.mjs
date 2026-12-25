// Tracing a photo on the page (page/photo/next_photo.js) in the big window of Build, on a page made of nothing: a picture comes in, its size is said, edges are pressed and taken, a typed number counts more,
// and what happens when nothing is found. The photo is drawn in code: a plate 6 x 4 in with holes (tests/helpers/drawn_photo.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage, Element0 } from '../../helpers/fake_page.mjs';
import { hands, windowOf } from '../../helpers/build_window.mjs';
import { PLATE, drawPhoto, plate } from '../../helpers/drawn_photo.mjs';
import { buildBox, createDraft, isBegun, newBuild, pythonOf, stopping } from '../../../page/build-by-hand/next_build.js';
import { offerAt, proofWords, sendAlong } from '../../../page/photo/next_photo.js';

const SHOT = drawPhoto({ w: 1200, h: 900, part: plate(), camera: { lean: 9, way: 40, turn: 4 }, light: { uneven: 0.15 } }), BLANK = { w: 400, h: 300, data: new Uint8ClampedArray(400 * 300 * 4).fill(210) };
// a canvas that keeps one picture, and gives its pixels back
Element0.prototype.getContext = function getContext() { return this.ctx1 || (this.ctx1 = { fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, drawImage: (img) => { this.img = img.img || img; }, getImageData: () => ({ data: new Uint8ClampedArray(this.img.data) }), putImageData: (d) => { this.shown = d; } }); };
Element0.prototype.toBlob = function toBlob(ok) { ok(new Blob(['x'], { type: 'image/jpeg' })); };
const later = (ms = 0) => new Promise((ok) => { setTimeout(ok, ms); }), until = async (what, f) => { for (let i = 0; i < 1500; i += 1) { if (f()) return; await later(20); } assert.fail(`never came: ${what}`); };

function begin(shot = SHOT, d = newBuild('inch')) {
  const { document } = createPage('<html><body></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  document.defaultView = { Blob, createImageBitmap: async () => ({ width: shot.w, height: shot.h, data: shot.data }), ImageData: class { constructor(data, w, h) { Object.assign(this, { data, width: w, height: h }); } }, matchMedia: () => ({ matches: false }) };
  const win = windowOf(document), box = buildBox(el, d, { win, go() {}, changed() {} });
  document.body.append(box);
  const row = () => box.querySelector('.bp-row'), press = (root, text) => { const b = root.querySelectorAll('button').find((q) => q.textContent.startsWith(text)); assert.ok(b, `no button ${text}: ${root.textContent}`); b.fire('click', { detail: 1 }); }, field = (name) => row().querySelector(`[data-photo="${name}"]`);
  return { document, win, d, box, row, press, field, offer: () => win.host.querySelector('.bp-offer'), photo: box.photo, file: { type: 'image/jpeg', size: 1000, arrayBuffer: async () => new ArrayBuffer(8) }, hands: (long) => hands(document, win, long) };
}
const near = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);

test('from a photo to a plate with its holes', async () => {
  const c = begin();
  assert.equal(c.row().hidden, true, 'nothing of it is seen before there is a photo');
  await c.photo.take(c.file);
  assert.match(c.row().textContent, /How big is it\?/);
  const which = () => c.row().querySelectorAll('[data-sheet]').filter((b) => b.classList.contains('on')).map((b) => b.dataset.sheet).join(), sheet = (id) => c.row().querySelector(`[data-sheet="${id}"]`).fire('click');
  assert.match(c.row().textContent, /Which sheet is it\?/);
  assert.equal(which(), 'letter', 'the one that was found is marked');
  assert.match(c.row().textContent, /The phone was 16\.\d in away, 9\u00b0 from straight above/);
  assert.match(c.win.said.join(), /keeps no pictures/, 'this browser has no store, and that is said');
  // a second size as a proof: the plate is 6 in long
  c.press(c.row(), 'Check it');
  const set = c.win.host.querySelector('.bp-set'), base = set.querySelector('.bp-pic'), m = base.style.transform.match(/-?[\d.]+(?=px|\))/g).map(Number), at = (p) => { const [x, y] = SHOT.see([...p, 0]); return { clientX: m[0] + x * m[2], clientY: m[1] + y * m[2] }; }, a = at([-PLATE.w / 2, 0]), b = at([PLATE.w / 2, 0]), hand = { pointerId: 1, pointerType: 'mouse', button: 0 };
  set.fire('pointerdown', { ...a, ...hand }); set.fire('pointermove', { ...b, ...hand }); set.fire('pointerup', { ...b, ...hand });
  await later();
  c.field('was').type('6');
  assert.match(c.row().querySelector('.bp-told').textContent, /^The other one comes out (6|5\.99\d?|6\.00\d) in instead of 6 in: (the same|0\.[0-2] percent)/);
  c.press(c.row(), 'Done');
  c.press(c.row(), 'Use it');
  await until('the edges', () => c.photo.found && !c.photo.busy);
  assert.equal(c.photo.found.length, 8);
  assert.equal(c.photo.mode, 'edge');
  // the outline: pressed right on its edge
  const form = c.d.form, press = (x, y) => { const f = c.photo.found.find((q) => q.inside < 0), mid = f.rect.at, k = form.photo, turn = f.rect.angle * Math.PI / 180, u = [mid[0] + Math.cos(turn) * x * 25.4 - Math.sin(turn) * y * 25.4, mid[1] + Math.sin(turn) * x * 25.4 + Math.cos(turn) * y * 25.4], t = k.turn * Math.PI / 180, p = [(Math.cos(t) * u[0] - Math.sin(t) * u[1] + k.at[0]) / 25.4, (Math.sin(t) * u[0] + Math.cos(t) * u[1] + k.at[1]) / 25.4]; c.hands(Math.max(Number(form.plate.w), Number(form.plate.h))).press(...p); };
  press(0, 2);
  assert.match(c.offer().textContent, /^The part's outlinethe photo says 6\.?\d* \u00d7 [34]\.?\d*/);
  c.press(c.offer(), 'Take it');
  assert.deepEqual([form.plate.form, form.plate.w, form.plate.h, form.plate.r, form.shapes.length], ['rect', '6', '4', '0.5', 0]);
  await later(30);
  // a hole: all four that are alike, in the corners
  press(-2.25, -1.25);
  assert.match(c.offer().textContent, /All 4 alikein the four corners/);
  c.press(c.offer(), '\u23000.266');
  c.press(c.offer(), 'Take it');
  assert.deepEqual(form.shapes.map((s) => [s.lay, s.dia, s.ix, s.iy]), [['corners', '0.266', '0.75', '0.75']]);
  press(1.75, 0.2); c.press(c.offer(), 'Take it');
  press(-1.75, 0.2); c.press(c.offer(), 'Take it');
  press(0.75, 0); press(0.75, 0);                                                       // (pressed once more is taken)
  assert.deepEqual(form.shapes.slice(1).map((s) => [s.kind, s.form || '', s.x, s.y, s.w || '', s.h || '', s.dia].map(String).slice(0, 4)), [['slot', '', '4.75', '2'], ['pocket', 'rect', '1.25', '2'], ['hole', '', '3', '2']]);
  near(Number(form.shapes[1].w), 1.25, 0.001); near(Number(form.shapes[2].h), 1, 0.001); near(Number(form.shapes[3].dia), 1.5, 0.001);
  assert.deepEqual(c.faults, undefined);
  // what is in the part already is not put there a second time
  press(-2.25, 1.25);
  assert.equal(c.offer().hidden, true);
  assert.match(c.win.said.at(-1), /in the part already/);
  assert.equal(form.shapes.length, 4);
  // where nothing is
  press(1, 1.5);
  assert.match(c.win.said.at(-1), /There is no edge here/);
  // what was read stands in the list and in the Python; a typed number counts more
  c.hands(6).key('Escape'); c.hands(6).key('Escape');
  assert.equal(c.photo.mode, '');
  const script = () => pythonOf(c.d, 'corner');
  assert.match(script(), /# 4 holes \u23000\.266\n# read from a photo, check it: inset_x 0\.7\d+, inset_y 0\.7\d+, diameter 0\.26\d+\n/);
  form.shapes[0].dia = '0.2813';
  assert.match(script(), /# read from a photo, check it: inset_x 0\.7\d+, inset_y 0\.7\d+\n/);
  // its size said a second time: laid anew, and what was traced stays
  c.press(c.row(), 'Its size');
  await later();
  sheet('a4');
  assert.match(c.row().textContent, /do not look like that sheet: look at them, or choose another/);
  sheet('letter');
  assert.doesNotMatch(c.row().textContent, /do not look like/);
  for (const text of ['abc', '-1']) { c.field('thick').type(text); c.press(c.row(), 'Use it'); await later(); assert.match(c.row().textContent, /How thick the part is: that is no size/); }
  c.field('thick').type('0.25');
  c.press(c.row(), 'Use it');
  assert.match(c.win.said.at(-1), /traced before keeps its old numbers/);
  await until('the edges once more', () => c.photo.found && !c.photo.busy);
  assert.deepEqual([c.photo.mode, form.plate.t, form.shapes.length], ['edge', '0.25', 4]);
  // kept with the begun part
  const store = new Map(), draft = createDraft({ get: (k, v) => store.get(k) ?? v, set: (k, v) => store.set(k, v) });
  draft.save(c.d);
  assert.deepEqual(draft.load().d.form.photo, form.photo);
});

test('no sheet in the picture: one known size, or corners by hand; and nothing found is said', async () => {
  const c = begin(BLANK);
  await c.photo.take(c.file);
  assert.match(c.row().textContent, /No sheet of paper was found in it/);
  c.press(c.row(), 'Use it');
  assert.match(c.row().textContent, /Pull a line over something, and type how long that is/);
  const set = c.win.host.querySelector('.bp-set'), hand = { pointerId: 1, pointerType: 'touch', button: 0 };
  set.fire('pointerdown', { clientX: 100, clientY: 200, ...hand }); set.fire('pointermove', { clientX: 400, clientY: 200, ...hand }); set.fire('pointerup', { clientX: 400, clientY: 200, ...hand });
  await later();
  c.field('mm').type('3');
  c.press(c.row(), 'Use it');
  await until('that nothing is there', () => c.photo.found && !c.photo.busy);
  assert.match(c.row().textContent, /No edges were found in it/);
  assert.equal(c.d.form.photo.how, 'line');
  // and out again
  c.press(c.row(), 'Take it out');
  assert.equal(c.d.form.photo, undefined);
  assert.equal(c.row().hidden, true);
  // what can't be read, and what is too big
  c.document.defaultView.createImageBitmap = async () => { throw new Error('no'); };
  c.document.defaultView.URL = { createObjectURL: () => { throw new Error('no'); }, revokeObjectURL() {} };
  await c.photo.take(c.file);
  assert.match(c.win.said.at(-1), /can't read that picture/);
  await c.photo.take({ ...c.file, size: 1e9 });
  assert.match(c.win.said.at(-1), /too big/);
});

test('its words: how far off the other size is; and nothing is sent unless somebody wants it', async () => {
  assert.equal(proofWords(2.03, 2, { units: 'inch' }).text, 'The other one comes out 2.03 in instead of 2 in: 1.5 percent too big.');
  assert.match(proofWords(49.9, 50, { units: 'mm' }).text, /49\.9 mm instead of 50 mm: 0\.2 percent too small\. That is as good as a photo gets/);
  let sent = 0;
  await sendAlong({ id: 'abcdefgh' }, 'P', () => { sent += 1; });
  assert.equal(sent, 0);
});

test('the offer lies where it covers nothing of what it speaks of, as low as it can', () => {
  const hits = ([x, y], [w, h], b) => b.filter(([x0, y0, x1, y1]) => x < x1 && x + w > x0 && y < y1 && y + h > y0).length;
  assert.deepEqual(offerAt([813, 640], [440, 136], []), [187, 494]);
  const four = [[120, 180, 150, 210], [660, 180, 690, 210], [120, 480, 150, 510], [660, 480, 690, 510]];
  assert.equal(hits(offerAt([813, 640], [502, 268], four), [502, 268], four), 0);
  const low = [[300, 520, 340, 560]], up = offerAt([375, 330], [367, 180], low, 44);
  assert.equal(hits(up, [367, 180], low), 0);
  // where all of it is covered whatever is done it stays in the window
  const [x, y] = offerAt([375, 200], [367, 190], [[0, 0, 375, 200]], 44);
  assert.ok(x >= 0 && y >= 0 && x + 367 <= 375 && y + 190 <= 200, `${x} ${y}`);
});

test('the page is loaded anew while the size is asked: the photo and all that was said is there again; and undone to the beginning nothing of it is left', async () => {
  const kept = new Map(), answer = (result) => { const r = { result }; queueMicrotask(() => r.onsuccess && r.onsuccess()); return r; }, photos = { put: (v, k) => { kept.set(k, v); return answer(); }, get: (k) => answer(kept.get(k)), getAllKeys: () => answer([...kept.keys()]), getAll: () => answer([...kept.values()]), delete: (k) => kept.delete(k) };
  globalThis.indexedDB = { open: () => answer({ transaction: () => ({ objectStore: () => photos }) }) };
  try {
    const store = new Map(), draft = createDraft({ get: (k, v) => store.get(k) ?? v, set: (k, v) => store.set(k, v) }), a = begin();
    await a.photo.take(a.file);
    a.field('thick').type('1/4');
    // the part in mm meanwhile: what is typed of the photo is as long as it was, and comes back as it was typed
    a.press(a.box, 'mm');
    assert.deepEqual([a.d.units, a.field('thick').value], ['mm', '6.35']);
    a.press(a.box, 'in');
    assert.deepEqual([a.d.units, a.field('thick').value], ['inch', '1/4']);
    a.row().querySelector('[data-sheet="legal"]').fire('click');
    assert.equal(isBegun(a.d), true, 'a photo alone is worth keeping');
    assert.match(stopping(a.d).text, /^Say how big the photo is first/, 'Make it does not make the plate that was there before');
    draft.save(a.d);
    assert.doesNotMatch(store.get('build'), /data:|blob/i, 'only numbers of it');
    const b = begin(SHOT, draft.load().d);
    await until('the question once more', () => b.field('thick') && !b.photo.busy);
    assert.equal(b.field('thick').value, '1/4');
    assert.ok(b.row().querySelector('[data-sheet="legal"]').classList.contains('on'));
    b.row().querySelector('[data-sheet="letter"]').fire('click');
    b.press(b.row(), 'Use it');
    await until('the edges', () => b.photo.found && !b.photo.busy);
    assert.deepEqual([b.d.asked, b.d.form.photo.sheet, b.d.form.plate.t], [undefined, 'letter', '0.25']);
    // in 3D there is no edge to be pressed
    b.press(b.win.host, '3D');
    assert.deepEqual([b.photo.mode, b.win.host.querySelector('.bb-hint').hidden], ['', true]);
    b.press(b.win.host, 'From above');
    b.hands(4).key('z', { ctrlKey: true });
    assert.deepEqual([b.d.form.photo, b.row().hidden, b.photo.mode, b.photo.edge.hidden], [undefined, true, '', true]);
    // taken out while it is asked: it does not come back
    const c = begin();
    await c.photo.take(c.file);
    c.press(c.row(), 'Take it out');
    assert.equal(c.d.asked, undefined);
    // it is not in the browser any more
    kept.clear();
    draft.save({ ...a.d, asked: JSON.parse(store.get('build')).asked });
    const d = begin(SHOT, draft.load().d);
    await until('that it is gone', () => /not in this browser any more/.test(d.win.said.join()));
    assert.deepEqual([d.d.asked, d.row().hidden], [undefined, true]);
  } finally { delete globalThis.indexedDB; }
});

test('the part itself on a much bigger sheet is not taken for the sheet', async () => {
  const c = begin(drawPhoto({ w: 1000, h: 750, part: plate(), sheet: [900, 800], camera: { turn: 2 } }));
  await c.photo.take(c.file);
  assert.match(c.row().textContent, /No sheet of paper was found in it/);
});

test('a corner that slipped a little goes back to the sheet; the same one moved a little once more stays', async () => {
  const c = begin();
  await c.photo.take(c.file);
  const set = c.win.host.querySelector('.bp-set'), end = () => { const q = set.querySelector('[data-end="q1"]'); return [q.getAttribute('cx'), q.getAttribute('cy')].map(Number); }, hand = { pointerId: 1, pointerType: 'touch', button: 0 };
  const slip = async (by) => { const [x, y] = end(), a = { clientX: x, clientY: y }, b = { clientX: x + by, clientY: y }; set.fire('pointerdown', { ...a, ...hand }); set.fire('pointermove', { ...b, ...hand }); set.fire('pointerup', { ...b, ...hand }); await later(150); };
  const was = end();
  await slip(-9);
  near(end()[0], was[0], 0.6); near(end()[1], was[1], 0.6);
  await slip(-5);
  near(end()[0], was[0] - 5, 0.6);
});

test('as thick as the plate: said where it is asked, laid anew when the plate is typed, and neither number takes the place of the other', async () => {
  const c = begin(), form = c.d.form, plate = () => c.box.querySelector('[data-key="-1.t"]');
  plate().type('1/4');
  await c.photo.take(c.file);
  assert.deepEqual([c.field('thick').value, c.field('thick').placeholder], ['', '0.25']);
  assert.match(c.row().textContent, /The part counts as 0\.25 in thick, as the plate is\. Its face looks 1\.\d percent bigger/);
  c.press(c.row(), 'Use it');
  await until('the edges', () => c.photo.found && !c.photo.busy);
  assert.deepEqual([form.plate.t, form.photo.thick, form.photo.own], ['1/4', 6.35, false]);
  // another plate: the photo goes along, a moment after the last letter, and that is said when something was traced
  const wide = () => { const xs = c.photo.found.find((q) => q.inside < 0).pts.map((p) => p[0]); return Math.max(...xs) - Math.min(...xs); }, was = wide(), list = c.photo.found;
  form.plate.read = 'w=6:6.01';
  plate().type('1'); plate().type('1.0');
  await until('laid anew', () => c.photo.found && c.photo.found !== list && !c.photo.busy);
  assert.equal(form.photo.thick, 25.4);
  assert.ok(wide() < 0.97 * was, `${wide()} is not smaller than ${was}`);
  assert.match(c.win.said.at(-1), /laid anew, for a part as thick as that\. What was traced before keeps its old numbers/);
  // one of the photo's own: the plate keeps what was typed for it, and that is said; from then on each has its own
  c.press(c.row(), 'Its size'); await later();
  assert.equal(c.field('thick').value, '');
  c.field('thick').type('0.5');
  c.press(c.row(), 'Use it'); await later();
  assert.deepEqual([form.plate.t, form.photo.thick, form.photo.own], ['1.0', 12.7, true]);
  assert.match(c.win.said.at(-1), /The plate stays 1 in thick, as you typed it/);
  await until('the edges once more', () => c.photo.found && !c.photo.busy);
  plate().type('0.75'); await later(20);
  assert.deepEqual([form.plate.t, form.photo.thick], ['0.75', 12.7]);
  // emptied, it is as the plate is again
  c.press(c.row(), 'Its size'); await later();
  assert.equal(c.field('thick').value, '0.5');
  c.field('thick').type(''); c.press(c.row(), 'Use it'); await later();
  assert.deepEqual([form.photo.own, +form.photo.thick.toFixed(2)], [false, 19.05]);
});

test('the size form stays under the hand: another thickness is laid once it is shut, and what was said with Use it is laid at once', async () => {
  const c = begin(), form = c.d.form, plate = () => c.box.querySelector('[data-key="-1.t"]'), settled = async () => until('the edges', () => c.photo.found && !c.photo.busy);
  await c.photo.take(c.file);
  c.press(c.row(), 'Use it');
  await settled();
  // "Its size" right after a letter in the plate's field, and typed in for longer than the photo waits
  let list = c.photo.found;
  plate().type('1/4'); await later(20);
  c.press(c.row(), 'Its size'); await later();
  const field = c.field('thick');
  for (const text of ['0', '0.', '0.1', '0.12']) { field.type(text); await later(250); assert.ok(c.field('thick') === field, `gone at ${text}: ${c.row().textContent.slice(0, 60)}`); }
  assert.ok(c.photo.found === list, 'nothing is laid behind the form');
  // the plate typed while the form is open: neither
  plate().type('3/8'); await later(800);
  assert.ok(c.field('thick') === field, 'gone with the plate');
  // used: at once, and there is no form to press before that is done
  c.press(c.row(), 'Use it'); await later(20);
  assert.ok(c.photo.busy || c.photo.found !== list, 'laid at once');
  await settled();
  assert.deepEqual([+form.photo.thick.toFixed(3), form.photo.own, form.plate.t], [3.048, true, '3/8']);
  // shut without a word: what the plate says is laid then
  c.press(c.row(), 'Its size'); await later(); c.field('thick').type(''); c.press(c.row(), 'Use it'); await later(20); await settled();
  list = c.photo.found;
  plate().type('1/2'); await later(20); c.press(c.row(), 'Its size'); await later(800);
  assert.ok(c.photo.found === list);
  c.photo.escape(); await until('laid anew', () => c.photo.found && c.photo.found !== list && !c.photo.busy);
  assert.equal(form.photo.thick, 12.7);
});
