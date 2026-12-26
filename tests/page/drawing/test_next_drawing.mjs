// The drawing on the page (page/drawing/next_drawing.js) with a page that is none (tests/helpers/fake_page.mjs): opened, a size moved, left out, brought back and added, a note, what is kept, the files, the report
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function', opt = { skip: !can && 'needs a newer node' };
const { document } = createPage('<html><head></head><body><div id="main"></div></body></html>');
Object.assign(globalThis, { document });
const M = can ? await import(`${S}page/drawing/next_drawing.js`) : {};
const res = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_screws.json', import.meta.url), 'utf8')), wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const el = (t, cls = '', text = '') => { const e = document.createElement(t); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };

/** the page with a service behind it that keeps what it gets */
async function page(o = {}) {
  for (const old of document.querySelectorAll('#drawing')) old.remove();
  const got = { posts: [], saved: [], said: [], kept: new Map(Object.entries(o.keep || {})), drawing: o.drawing || {}, src: { title: 'SCREWS.ngc', name: 'SCREWS', res, material: 'aluminum' }, measured: null };
  const x = M.createDrawing({ el, keep: { get: (k, d) => got.kept.get(k) ?? d, set: (k, v) => got.kept.set(k, v) }, say: (t) => got.said.push(t), info() {}, save: (...a) => got.saved.push(a), source: () => got.src, measured: () => got.measured,
    get: async (u) => { if (o.down) throw new Error('gone'); return u === '/api/part' ? { title: 'SCREWS.ngc', drawing: got.drawing } : { price: {}, ...(o.head ? { head: o.head } : {}) }; },
    post: async (u, body) => { got.posts.push([u, body]); if (o.refuse) return { ok: false, message: 'no room' }; got.drawing = structuredClone(body.drawing); return { ok: true }; } });
  await x.open();
  await wait(5);
  const at = () => document.getElementById('drawing'), paper = () => at().querySelector('.drawing-paper'), svg = () => { const s = paper().querySelector('svg'); s.getBoundingClientRect = () => ({ left: 0, top: 0, width: 5 * 279.4, height: 5 * 215.9 }); return s; };
  return Object.assign(got, { x, at, svg, paper, text: () => at().textContent, item: (id) => svg().querySelectorAll('.item').find((g) => g.getAttribute('data-id') === id), button: (t) => at().querySelectorAll('button').find((b) => b.textContent === t && !b.hidden), field: (l) => at().querySelector(`[aria-label="${l}"]`),
    /** a press at a place of the paper (mm from its upper left corner, five dots each), on a size or on nothing; to: and dragged so far */
    press(p, on = null, to = null) { const s = svg(); (on || s).fire('pointerdown', { clientX: 5 * p[0], clientY: 5 * p[1], pointerId: 1 }); if (to) s.fire('pointermove', { clientX: 5 * (p[0] + to[0]), clientY: 5 * (p[1] + to[1]) }); s.fire('pointerup', {}); } });
}
const texts = (p) => p.svg().querySelectorAll('text').map((t) => t.textContent);

test('it opens over the 3D view with the part as it is, and goes again', opt, async () => {
  const p = await page({ keep: { 'drawing-head': 'The Shop\n12 Mill Road' } });
  assert.match(p.text(), /Letter, scale 1:1/);
  for (const t of ['4.000', '3.400', 'The Shop', 'Aluminum', 'SCREWS']) assert.ok(texts(p).includes(t), t);
  assert.ok(texts(p).some((t) => /± \.005/.test(t)));
  assert.equal(p.field('Your shop').value, 'The Shop\n12 Mill Road');
  document.fire('keydown', { key: 'Escape' });
  assert.equal(p.x.shown, false);
  assert.equal(p.at(), null);
  assert.deepEqual(p.posts, [], 'looking at it keeps nothing');
});

test('the head of the shop from its settings goes before what this browser has', opt, async () => {
  const p = await page({ keep: { 'drawing-head': 'Old' }, head: ['Mill & Sons', 'Phone 555'] });
  assert.ok(texts(p).includes('Mill & Sons') && !texts(p).includes('Old'));
  assert.equal(p.field('Your shop'), null);
  p.x.close();
});

test('a size is dragged, left out, brought back; and that is kept with the part', opt, async () => {
  const p = await page(), id = 'top X 0.0000 3.4000';
  p.press([100, 40], p.item(id).children[0], [3, -9]);
  assert.deepEqual(p.x.shown, true);
  await wait(560);
  assert.deepEqual(p.posts, [['/api/part', { title: 'SCREWS.ngc', drawing: { title: {}, out: [], moved: { [id]: [3, 9] }, added: [], notes: [] } }]]);
  // a tap that is not quite steady moves nothing, and picks it
  p.press([100, 40], p.item(id).children[0], [0.4, 0.4]);
  assert.match(p.text(), /3\.400Drag it to move it/);
  assert.ok(p.item(id).classList.contains('picked'));
  p.button('Leave it out').click();
  assert.equal(p.item(id), undefined);
  assert.match(p.text(), /Left out3\.400Bring back/);
  await wait(560);
  assert.deepEqual([p.drawing.out, p.drawing.moved], [[id], {}]);
  // as it was kept when it is opened again
  p.x.close();
  const q = await page({ drawing: p.drawing });
  assert.equal(q.item(id), undefined);
  q.button('Bring back').click();
  assert.ok(q.item(id));
  await wait(560);
  assert.deepEqual(q.drawing.out, []);
  q.x.close();
});

test('a size between two edges that are tapped, and one that is there already', opt, async () => {
  const p = await page(), { solidOf } = await import(`${S}planner/make-drawings/draw_views.js`), { layDrawing } = await import(`${S}planner/make-drawings/draw_layout.js`), d = layDrawing(solidOf(res), { title: { tolerance: 'x' } }), top = d.blocks.find((b) => b.name === 'top'), on = (x, y) => [top.at[0] + 25.4 * x, d.page.h - top.at[1] - 25.4 * y];
  p.button('Add a size').click();
  p.press(on(2.9, 1));
  assert.match(p.said.at(-1), /no edge there/);
  p.press(on(0.6 + 0.332 / 2, 0.6));
  assert.match(p.text(), /Now the other edge/);
  p.press(on(3.4, 1.4 + 0.332 / 2));
  assert.ok(texts(p).includes('2.800'));
  assert.equal(p.button('Take it away') !== undefined, true);
  await wait(560);
  assert.equal(p.drawing.added.length, 1);
  assert.deepEqual([p.drawing.added[0].id, p.drawing.added[0].axis], ['added 1', 0]);
  document.fire('keydown', { key: 'Escape' });          // (puts it down, and the page stays)
  assert.equal(p.x.shown, true);
  p.button('Add a size').click();
  p.press(on(0, 1));
  p.press(on(4, 1));
  assert.match(p.said.at(-1), /on the drawing already/);
  p.x.close();
});

test('a note, the title block, and millimetres', opt, async () => {
  const p = await page();
  p.button('Write a note').click();
  const t = p.field('The note');
  t.value = 'Deburr <all> edges';
  t.onchange();
  assert.ok(texts(p).includes('Deburr <all> edges'));
  const n = p.field('Number');
  n.value = '1042-B';
  n.onchange();
  assert.ok(texts(p).includes('1042-B'));
  p.field('Sizes in').choose('mm');
  assert.match(p.text(), /A4, scale 1:1/);
  assert.ok(texts(p).includes('101.6') && texts(p).some((q) => /± 0\.1 mm/.test(q)));
  p.field('Scale').choose('10');
  p.field('Page').choose('a4');
  assert.match(p.text(), /does not fit on this page/);
  assert.equal(p.button('DXF').disabled, true);
  p.field('Scale').choose('');
  assert.equal(p.button('DXF').disabled, false);
  await wait(560);
  assert.deepEqual([p.drawing.units, p.drawing.page, p.drawing.scale, p.drawing.title, p.drawing.notes], ['mm', 'a4', undefined, { number: '1042-B' }, [{ id: 'note 1', text: 'Deburr <all> edges' }]]);
  p.button('Take back all changes to the sizes').click();
  assert.ok(!texts(p).includes('Deburr <all> edges') && texts(p).includes('1042-B'));
  p.x.close();
});

test('the files and the printing, and the measuring report with what the probe has measured', opt, async () => {
  const p = await page();
  p.button('SVG').click();
  p.button('DXF').click();
  assert.deepEqual(p.saved.map((q) => [q[0], q[2]]), [['SCREWS_drawing.svg', 'image/svg+xml'], ['SCREWS_drawing.dxf', 'application/dxf']]);
  assert.ok(!/class="hold"/.test(p.saved[0][1]), 'nothing of the page is in the file');
  p.button('Print or PDF').click();
  assert.match(document.querySelector('.drawing-print').srcdoc, /@page \{ size: 279\.4mm 215\.9mm/);
  document.querySelector('.drawing-print').remove();
  // one hole a hundredth too big: it stands in the list, and is not good
  p.measured = { setup: res.setups[0], rows: [{ kind: 'round', want: 0.332, got: 0.342, at: [3.4, 1.4], moved: [0, 0], axis: 0 }] };
  p.button('Measuring report').click();
  const html = p.at().querySelector('iframe').srcdoc;
  assert.match(html, /Measuring report: SCREWS/);
  assert.match(html, /<td class="got">\.342<\/td><td class="off">\+\.010<\/td><td class="bad">NOT GOOD<\/td>/);
  assert.equal(p.button('DXF'), undefined);
  p.button('Back to the drawing').click();
  assert.ok(p.svg());
  p.x.close();
});

test('it follows the program: another one closes it, the same made again is drawn again', opt, async () => {
  const p = await page();
  p.x.follow();
  assert.equal(p.x.shown, true);
  p.src = { ...p.src, res: structuredClone(res) };
  p.x.follow();
  await wait(20);
  assert.equal(p.x.shown, true);
  p.src = { ...p.src, title: 'OTHER.ngc' };
  p.x.follow();
  assert.equal(p.x.shown, false);
  p.src = null;
  await p.x.open();
  assert.match(p.said.at(-1), /no part/);
});

test('no service, or one that keeps nothing: it is drawn all the same, and that is said', opt, async () => {
  const p = await page({ down: true, refuse: true });
  assert.ok(texts(p).includes('4.000'));
  p.button('Write a note').click();
  await wait(560);
  assert.match(p.said.at(-1), /not kept: no room/);
  p.x.close();
});

test('what comes out of a file is taken only as far as it is a drawing', opt, () => {
  const none = { title: {}, out: [], moved: {}, added: [], notes: [] };
  for (const bad of [null, 'x', [], 7, { title: 'x', out: 'x', moved: [], added: {}, notes: null, page: 'constructor', scale: 'big', units: 'feet' }]) assert.deepEqual(M.cleanDrawing(bad), none);
  const q = M.cleanDrawing({ title: { name: 'A', other: 'B', number: 7 }, out: ['a', 5], moved: { a: [1, 2], b: [1], c: [NaN, 1], d: [1e9, 0] }, page: 'a3', scale: 0.5, hidden: false, section: true,
    added: [{ id: 'added 1', kind: 'dist', view: 'top', axis: 0, a: 0, b: 1, oa: [0, 1], ob: [0, 1], text: '99' }, { id: 'x', kind: 'dist', view: 'iso', axis: 0, a: 0, b: 1, oa: [0, 1], ob: [0, 1] }], notes: [{ id: 'note 1', text: ' ' }, { id: 'note 2', text: 'ok', at: [1, 'x'] }] });
  assert.deepEqual(q, { title: { name: 'A' }, out: ['a'], moved: { a: [1, 2] }, added: [{ id: 'added 1', kind: 'dist', view: 'top', axis: 0, a: 0, b: 1, oa: [0, 1], ob: [0, 1] }], notes: [{ id: 'note 2', text: 'ok' }], page: 'a3', scale: 0.5, hidden: false });
  assert.deepEqual(['± .005, angles', '+/- 0.1 mm', 'ISO 2768-m'].map((t, i) => +M.withinOf(t, i ? 'mm' : 'inch').toFixed(6)), [0.005, 0.003937, 0]);
  // measured in a setup with its zero elsewhere: moved to the drawing's; turned over: not taken
  const at = (setup) => M.measuredFor(res, { setup, rows: [{ kind: 'round', want: 1, got: 1, at: [0, 0] }] });
  assert.deepEqual(at({ face: '+Z', origin: 'center' })[0].at, [2, 1]);
  assert.deepEqual(at({ face: '-Z', origin: 'corner' }), []);
});

test('with nothing typed the title block is full, and what is typed wins', async () => {
  const M = await import('../../../page/drawing/next_drawing.js');
  assert.deepEqual(['bearing_seal_housing', 'SCREWS', '12', ''].map(M.numberFor), ['BSH-01', 'SCR-01', 'P-01', 'P-01']);
  const { solidOf } = await import(`${S}planner/make-drawings/draw_views.js`), { layDrawing } = await import(`${S}planner/make-drawings/draw_layout.js`), said = (title) => JSON.stringify(layDrawing(solidOf(res), { title }));
  assert.ok(said({ number: 'BSH-01', head: ['Test shop'] }).includes('Test shop'));
  const p = await page(), words = () => document.getElementById('drawing').querySelectorAll('.drawing-set input'), at = (label) => words().find((q) => q.getAttribute('aria-label') === label);
  assert.deepEqual(['Number', 'Revision', 'Finish', 'Drawn by'].map((k) => [at(k).value, at(k).placeholder]), [['', 'SCR-01'], ['', 'A'], ['', 'As machined'], ['', 'Shop']]);
  const paper = () => document.getElementById('drawing').querySelector('.drawing-paper').innerHTML;
  for (const t of ['SCR-01', 'As machined', 'Test shop']) assert.ok(paper().includes(t), t);
  at('Number').value = 'X-7'; at('Number').onchange();
  at('Finish').value = 'none'; at('Finish').onchange();
  await new Promise((r) => { setTimeout(r, 30); });
  assert.ok(paper().includes('X-7') && !paper().includes('SCR-01') && !paper().includes('As machined'));
  assert.ok(p);
});

test('its module comes after the first picture: the drawing opens when it is there, but not for somebody who has gone on meanwhile', opt, async () => {
  const { createDrawing } = await import(`${S}page/next_later.js`), said = [], asked = [];
  let title = 'a';
  const make = () => createDrawing({ el, say: (t) => said.push(t), source: () => ({ title, get res() { asked.push(title); return null; } }) }), it = make(), other = make();
  assert.equal(it.shown, false);
  it.follow();                                          // (on every state, long before anybody has opened it)
  const going = [it.open(), other.open()];
  it.close();                                           // the one is closed before the module came, and for the other there is another program meanwhile
  title = 'b';
  await Promise.all(going);
  assert.deepEqual([said, asked], [[], []]);
  await other.open();                                   // (this one gets as far as asking for the part, and there is none)
  assert.deepEqual(asked, ['b']);
  assert.match(said.join(), /no part behind this program/);
});
