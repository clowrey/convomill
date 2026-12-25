// Saving the drawing and the setup sheet as pictures: how many dots, on which paper, where a page ends, the files' names, and the size on paper that is written into them
// (page/drawing/picture_file.js); and the buttons (page/drawing/next_pictures.js) with a page that is none. How it looks is seen in a browser only.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { pictureName, roomFor, dotsOf, crc32, withDots, printedCss, printedHtml, columnsOf, onPaper, covering, PAPERS } from '../../../page/drawing/picture_file.js';
import { pictureButtons, savedWords } from '../../../page/drawing/next_pictures.js';
import { sheetHtml } from '../../../page/program/setup_sheet.js';
import { createPage } from '../../helpers/fake_page.mjs';

test('a file is called after the program, what it is, its revision and its page', () => {
  assert.equal(pictureName('flange_hub', 'drawing', 'png'), 'flange_hub-drawing.png');
  assert.equal(pictureName('flange_hub', 'drawing', 'jpg', { rev: 'B' }), 'flange_hub-drawing-revB.jpg');
  assert.equal(pictureName('flange_hub', 'drawing', 'jpg', { rev: 'Rev. B' }), 'flange_hub-drawing-revB.jpg');
  assert.equal(pictureName('hub', 'setup', 'png', { page: 2, pages: 4 }), 'hub-setup-2.png');
  assert.equal(pictureName('hub', 'setup', 'png', { rev: 3, page: 1, pages: 2 }), 'hub-setup-rev3-1.png');
  assert.equal(pictureName('hub', 'setup', 'png', { rev: '', page: 1, pages: 1 }), 'hub-setup.png');
  assert.equal(pictureName('../a b/c:d', 'setup', 'png'), 'a_b_c_d-setup.png');
  assert.equal(pictureName('', 'setup', 'png'), 'part-setup.png');
});

test('dots: 300 an inch of the paper, and less where a phone has no room for that', () => {
  const desk = roomFor({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140' }), phone = roomFor({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), pad = roomFor({ userAgent: 'Mozilla/5.0 (Macintosh)', maxTouchPoints: 5 });
  assert.deepEqual(dotsOf(11, 8.5, 300, desk), { w: 3300, h: 2550, dots: 300, less: false });
  assert.deepEqual(dotsOf(11, 8.5, 300, phone), { w: 3300, h: 2550, dots: 300, less: false });
  assert.deepEqual(dotsOf(8.5, 11, 200, phone), { w: 1700, h: 2200, dots: 200, less: false });
  assert.equal(pad.most, phone.most);
  for (const [w, h] of [[17, 11], [22, 17], [34, 22], [33.11, 23.39]]) {
    const q = dotsOf(w, h, 300, phone);
    assert.ok(q.less && q.w * q.h <= phone.most && Math.max(q.w, q.h) <= phone.side && q.dots > 100, `${w} x ${h}: ${JSON.stringify(q)}`);
    assert.ok(Math.abs(q.w / q.dots - w) < 0.01, 'and it is still as big on paper');
  }
  assert.equal(dotsOf(34, 22, 300, desk).less, false);
});

/** a small PNG as a browser would write it */
function png(extra = []) {
  const piece = (kind, data) => { const body = Buffer.concat([Buffer.from(kind), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, sum]); };
  const head = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), piece('IHDR', head), ...extra.map(([k, d]) => piece(k, Buffer.from(d))), piece('IDAT', zlib.deflateSync(Buffer.from([0, 255]))), piece('IEND', Buffer.alloc(0))]));
}
const pieces = (b) => { const out = []; for (let at = 8, d = Buffer.from(b); at < d.length;) { const n = d.readUInt32BE(at); out.push({ kind: d.toString('latin1', at + 4, at + 8), data: d.subarray(at + 8, at + 8 + n), sum: d.readUInt32BE(at + 8 + n), own: crc32(d.subarray(at + 4, at + 8 + n)) }); at += 12 + n; } return out; };

test('the size on paper is written into a PNG, once', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  for (const from of [png(), png([['pHYs', [0, 0, 11, 19, 0, 0, 11, 19, 1]]])]) {
    const got = pieces(withDots(from, 300));
    assert.deepEqual(got.map((q) => q.kind), ['IHDR', 'pHYs', 'IDAT', 'IEND']);
    assert.ok(got.every((q) => q.sum === q.own));
    assert.deepEqual([got[1].data.readUInt32BE(0), got[1].data.readUInt32BE(4), got[1].data[8]], [11811, 11811, 1], 'dots a metre');
  }
  assert.equal(pieces(withDots(png(), 200))[1].data.readUInt32BE(0), 7874);
});

test('the size on paper is written into a JPG, with or without the piece it stands in', () => {
  const has = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xdb, 7]), none = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 7]);
  for (const b of [has, none]) assert.deepEqual([...withDots(b, 300)], [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, 1, 44, 1, 44, 0, 0, 0xff, 0xdb, 7]);
  assert.equal(has[13], 0, 'what came in stays');
  assert.deepEqual([...withDots(Uint8Array.from([1, 2, 3]), 300)], [1, 2, 3]);
});

test('the style as the printer gets it: a new page is a new column', () => {
  assert.equal(printedCss('a { b: 1; } @media (max-width: 600px) { a { b: 2; } } @media print { a { b: 3; } .holding { break-before: page; } } c { d: 4; }').replace(/\s+/g, ' '), 'a { b: 1; } a { b: 3; } .holding { break-before: column; } c { d: 4; }');
  assert.equal(printedCss('@media screen { svg { width: 100%; } } x { break-inside: avoid; }').trim(), 'x { break-inside: avoid; }');
  const html = printedHtml(sheetHtml({ name: 'A', tools: [], units: { feed: 'in/min', len: 'in' }, cuts: [], notes: [], pages: [{ title: 'One', facts: [], cuts: ['A cut'] }] }, true));
  assert.ok(!html.includes('@media') && !/break-before:\s*page/.test(html));
  assert.match(html, /\.holding \{ break-before: column; margin-top: 0; border-top: 0; \}/);
  assert.match(html, /<li>A cut<\/li>/);
  assert.match(html, /h2, h3, thead \{ break-after: avoid; \}/, 'no heading alone at the foot of a page');
});

test('the columns are as big as the paper leaves, and a place in them is a place on its page', () => {
  const c = columnsOf(PAPERS.letter, 16, 820);
  assert.ok(Math.abs(c.wide - ((8.5 - 0.77) * 96 - 32)) < 1e-6 && Math.abs(c.high - (11 - 0.77) * 96) < 1e-6);
  assert.equal(columnsOf({ w: 17, h: 11, margin: 0.385 }, 16, 820).wide, 820);
  assert.deepEqual(onPaper(0, 0, c), { page: 0, x: c.left, y: c.top });
  const two = onPaper(2 * (c.wide + c.gap) + 5, 7, c);
  assert.equal(two.page, 2);
  assert.ok(Math.abs(two.x - c.left - 5) < 1e-9 && two.y === c.top + 7);
  assert.equal(onPaper(c.wide + c.gap - 20, 0, c).page, 1, 'the number before a line of a list stands left of its column');
  assert.equal(onPaper(-20, 0, c).page, 0);
  assert.equal(onPaper(c.wide + 5, 0, c).page, 0);
});

test('a picture fills its box and is cut on two sides alike', () => {
  assert.deepEqual(covering(600, 300, 400, 300), { x: 100, y: 0, w: 400, h: 300 });
  assert.deepEqual(covering(400, 300, 400, 300), { x: 0, y: 0, w: 400, h: 300 });
});

// ------------------------------------------------------------------ the buttons
const { document } = createPage('<html><head></head><body></body></html>');
const el = (t, _cls, text) => { const e = document.createElement(t); e.textContent = text || ''; return e; }, wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
function buttons(o = {}) {
  const got = { said: [], info: [], saved: [], shared: [] };
  const x = pictureButtons({ el, say: (t) => got.said.push(t), info: (t) => got.info.push(t), save: (...a) => got.saved.push(a), make: o.make || (async (type) => [{ name: `a.${type}`, blob: new Blob(['x'], { type: 'image/png' }), dots: 200, less: false }]),
    nav: o.phone ? { canShare: () => true, share: async (q) => { got.shared.push(q); if (o.shut) throw Object.assign(new Error('no'), { name: 'AbortError' }); } } : {}, view: { matchMedia: () => ({ matches: !!o.phone }) } });
  return Object.assign(got, { x, png: x.buttons[0], jpg: x.buttons[1], share: x.buttons[2] });
}

test('a press makes it, says so meanwhile, and saves it', async () => {
  let done;
  const p = buttons({ make: (_t, each) => new Promise((ok) => { each(2, 3); done = () => ok([1, 2, 3].map((n) => ({ name: `a-${n}.png`, blob: new Blob(['x'], { type: 'image/png' }), dots: 200, less: false }))); }) });
  assert.deepEqual(p.x.buttons.map((b) => [b.textContent, !!b.hidden]), [['Save as PNG', false], ['Save as JPG', false], ['Share', true]]);
  p.png.onclick();
  assert.equal(p.png.textContent, 'Making it');
  assert.ok(p.png.disabled && p.jpg.disabled);
  await wait(60);
  assert.equal(p.png.textContent, 'Page 2 of 3');
  done();
  await wait(700);
  assert.deepEqual(p.saved.map((q) => [q[0], q[2]]), [1, 2, 3].map((n) => [`a-${n}.png`, 'image/png']));
  assert.deepEqual(p.info, ['3 pictures, one for each page, 200 dots an inch']);
  assert.ok(p.png.textContent === 'Save as PNG' && !p.png.disabled && p.share.hidden, 'no share sheet on a computer');
});

test('on a phone they can be shared as well, until something else is shown', async () => {
  const p = buttons({ phone: true, shut: true });
  p.jpg.onclick();
  await wait(60);
  assert.equal(p.saved.length, 1);
  assert.equal(p.share.hidden, false);
  await p.share.onclick();
  assert.equal(p.shared[0].files[0].name, 'a.jpg');
  assert.deepEqual(p.said, [], 'closing the share sheet is no fault');
  p.x.forget();
  assert.equal(p.share.hidden, true);
});

test('what went wrong is said in words, and it can be tried again', async () => {
  const p = buttons({ make: async () => { throw new Error('this browser has no room for a picture of that size'); } }), was = console.error;
  console.error = () => {};
  p.png.onclick();
  await wait(60);
  console.error = was;
  assert.deepEqual(p.said, ['The picture was not made: this browser has no room for a picture of that size']);
  assert.ok(!p.png.disabled && p.png.textContent === 'Save as PNG' && !p.saved.length);
  assert.match(savedWords([{ dots: 140, less: true }]), /^One picture, 140 dots an inch: more would be too big for this browser$/);
});
