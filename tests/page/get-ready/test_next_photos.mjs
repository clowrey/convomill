// Photos of the clamped part on the page (page/get-ready/next_photos.js) with a page that is none: made small, kept through the service, shown where the part is clamped, on the setup sheet, taken out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage } from '../../helpers/fake_page.mjs';
import { fitIn, photoWords, smallOf, createPhotos, SIDE, BYTES } from '../../../page/get-ready/next_photos.js';
import { sheetHtml } from '../../../page/program/setup_sheet.js';

const wait = (ms = 5) => new Promise((done) => { setTimeout(done, ms); });

test('a picture is made small, never larger', () => {
  assert.deepEqual(fitIn(4032, 3024), [1280, 960]);
  assert.deepEqual(fitIn(3024, 4032), [960, 1280]);
  assert.deepEqual(fitIn(300, 200), [300, 200]);
  assert.deepEqual(fitIn(9000, 2), [1280, 1]);
});
/** a browser that draws; long: letters of the JPEG by side and quality */
function browser(document, long = () => 1000, broken = false) {
  const did = { drawn: [], freed: 0 };
  document.createElement = ((make) => (t) => { const e = make(t); if (t === 'canvas') Object.assign(e, { getContext: () => ({ fillRect() {}, drawImage: (_i, _x, _y, w, h) => did.drawn.push([w, h]) }), toDataURL: (kind, good) => { did.kind = kind; return `data:image/jpeg;base64,${'A'.repeat(long(Math.max(e.width, e.height), good))}`; } }); return e; })(document.createElement);
  return { did, document, URL: { createObjectURL: () => 'blob:1', revokeObjectURL: () => { did.freed += 1; } }, Image: class { constructor() { this.naturalWidth = 3024; this.naturalHeight = 4032; } async decode() { if (broken) throw new Error('no picture'); } } };
}
test('drawn anew as a JPEG, and once more with less when it is still too much', async () => {
  const win = browser(createPage().document, (side, good) => (side === SIDE ? good * 1e6 : 5000));
  assert.equal((await smallOf({}, win)).length, 6e5);
  assert.deepEqual([win.did.drawn, win.did.kind, win.did.freed], [[[960, 1280], [960, 1280]], 'image/jpeg', 1]);
  assert.equal(await smallOf({}, browser(createPage().document, () => BYTES * 2)), '');
  assert.equal(await smallOf({}, browser(createPage().document, undefined, true)), '', 'no picture');
});

function page(o = {}) {
  const { document } = createPage('<html><body><div id="photos" hidden></div></body></html>'), win = browser(document), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const p = { document, may: true, name: 'PLATE.ngc', many: 1, yes: true, sent: [], said: [], kept: o.kept || [], changed: 0, box: document.getElementById('photos'), fail: false };
  const bare = () => p.kept.map(({ data: _d, ...q }) => q);
  p.photos = createPhotos(p.box, { el, win, may: () => p.may, program: () => p.name, many: () => p.many, say: (t) => p.said.push(t), info: (t) => p.said.push(t), ask: async () => p.yes, changed: () => { p.changed += 1; },
    get: async (u) => { const id = /&id=(\d+)/.exec(u); p.asked = u; if (!id) return { ok: true, photos: bare() }; const q = p.kept.find((x) => x.id === Number(id[1])); return q ? { ok: true, photo: q } : { ok: false }; },
    post: async (_u, b) => { p.sent.push(b); if (p.fail) return { ok: false, message: 'No room' }; if (b.action === 'add') p.kept = [{ id: 9, holding: b.holding, when: b.when, at: 1.8e9, same: true, sheet: false, w: 4, h: 3, data: b.data }, ...p.kept]; if (b.action === 'drop') p.kept = p.kept.filter((q) => q.id !== b.id); if (b.action === 'sheet') p.kept.find((q) => q.id === b.id).sheet = b.on; return { ok: true, message: 'done', photos: bare() }; } });
  p.at = async (version = 1) => { p.photos.onState({ photos_version: version }); await wait(); };
  p.button = (root, t) => root.querySelectorAll('button').find((b) => t.test(b.textContent));
  p.open = async () => { const d = p.box.querySelector('details'); d.open = true; d.ontoggle(); await wait(); };
  return p;
}
const ONE = { id: 3, holding: 2, when: 'turn', at: 1.7e9, same: true, sheet: false, w: 4, h: 3, data: 'QUJD' };

test('where the part is clamped: how it was the last time, for that holding, and the phone\'s camera', async () => {
  const p = page({ kept: [ONE] });
  assert.equal(p.photos.row(1, 'ready'), null, 'no program yet');
  await p.at();
  p.photos.row(2, 'turn');
  await wait();
  const row = p.photos.row(2, 'turn');
  assert.equal(row.querySelector('img').getAttribute('src'), 'data:image/jpeg;base64,QUJD');
  assert.match(row.textContent, /^So it was clamped last time, /);
  assert.equal(p.photos.row(1, 'ready').querySelector('img'), null, 'the first holding has none');
  p.button(p.photos.row(1, 'ready'), /^Take a photo$/).click();
  const input = p.document.body.querySelector('input');
  assert.deepEqual([input.type, input.accept, input.getAttribute('capture')], ['file', 'image/*', 'environment']);
  input.files = [{}];
  await input.onchange();
  assert.deepEqual(p.sent.map((b) => [b.action, b.program, b.holding, b.when, b.data.length]), [['add', 'PLATE.ngc', 1, 'ready', 1000]]);
  assert.equal(p.document.body.querySelector('input'), null);
  assert.ok(p.changed > 1);
  p.button(p.photos.row(1, 'ready'), /^Choose a picture$/).click();
  assert.equal(p.document.body.querySelector('input').getAttribute('capture'), null);
});
test('who only looks sees them and can change nothing', async () => {
  const p = page({ kept: [ONE] });
  p.may = false;
  await p.at();
  assert.equal(p.photos.row(1, 'ready'), null);
  assert.doesNotMatch(p.photos.row(2, 'turn').textContent, /Take a photo|Choose/);
  await p.open();
  assert.doesNotMatch(p.box.textContent, /Take out|On the setup sheet/);
});
test('all of them in 3 Program: on the setup sheet, and taken out after a question', async () => {
  const p = page({ kept: [ONE] });
  p.many = 3;
  await p.at();
  assert.equal(p.box.textContent, 'Photos: 1');
  await p.open();
  assert.match(p.box.textContent, /Holding 2, /);
  assert.deepEqual(p.photos.onSheet(), []);
  p.button(p.box, /^On the setup sheet$/).click();
  await wait();
  assert.deepEqual([p.sent.at(-1).action, p.sent.at(-1).on, p.photos.onSheet(2).length, p.photos.onSheet(1).length, p.photos.onSheet().length], ['sheet', true, 1, 0, 1]);
  const html = sheetHtml({ name: 'A', units: { feed: '', len: '' }, notes: [], cuts: [], tools: [], photos: [...p.photos.onSheet(), { src: 'javascript:1', words: '' }, { src: 'data:image/jpeg;base64,"><b>', words: '' }], pages: [{ title: '2', facts: [], cuts: [], photos: p.photos.onSheet(2) }] });
  assert.equal((html.match(/<img /g) || []).length, 2);
  assert.doesNotMatch(html, /javascript:|<b>/);
  p.yes = false;
  p.button(p.box, /^Take out$/).click();
  await wait();
  assert.equal(p.kept.length, 1);
  p.yes = true;
  p.button(p.box, /^Take out$/).click();
  await wait();
  assert.deepEqual([p.kept.length, p.photos.row(2, 'turn').querySelector('.photo')], [0, null]);
});
test('another program, another page, a service that says no', async () => {
  const p = page({ kept: [ONE] });
  await p.at();
  p.asked = '';
  await p.at();
  assert.equal(p.asked, '', 'nothing is asked for with every state');
  await p.at(2);
  assert.match(p.asked, /program=PLATE\.ngc/);
  // a photo that is still being made small when another program is opened is not kept with that one
  p.button(p.photos.row(1, 'ready'), /^Take a photo$/).click();
  const input = p.document.body.querySelector('input');
  input.files = [{}];
  const made = input.onchange();
  p.name = 'OTHER.ngc'; p.kept = [];
  p.photos.onState({ photos_version: 2 });
  await made;
  assert.deepEqual([p.sent.length, /not kept/.test(p.said.at(-1))], [0, true]);
  p.fail = true;
  await wait();
  p.button(p.photos.row(1, 'ready'), /^Take a photo$/).click();
  const again = p.document.body.querySelector('input');
  again.files = [{}];
  await again.onchange();
  assert.equal(p.said.at(-1), 'No room');
  assert.match(photoWords({ holding: 0, at: 1, same: false }), /^The finished part, .*\. The program was changed since$/);
});
