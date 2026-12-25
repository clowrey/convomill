// The shelf on the page (page/shop/next_shelf.js): what is proposed, what "Use it" makes and keeps, the question after a run, the list, and what a browser keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href;
const { createShelf, toKeep, toTell } = await import('../../../page/shop/next_shelf.js');

const BAR = { id: 'S1', kind: 'bar', size: [36, 2, 1], material: 'aluminum', many: 2, price: 36 }, OFF = { id: 'S2', kind: 'plate', off: true, size: [9, 7, 1], material: 'aluminum', many: 1 };
const at = (x, y, z) => ({ min: [0, 0, -z], max: [x, y, 0] }), rest = () => new Promise((r) => { setTimeout(r, 5); });
/** the page with a service that keeps what it is told; drawing: the part on the card */
function page(pieces, drawing = { part: [4, 2, 1] }, more = {}) {
  const { document: doc } = createPage('<div id="p" hidden></div><div id="d" hidden></div><div id="l"></div>'), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, $ = (id) => doc.getElementById(id);
  const q = { posts: [], said: [], made: [], shop: { price: {}, ...(pieces ? { shelf: { next: 9, pieces, uses: {} } } : {}) }, need: drawing && { of: drawing, under: 0, material: 'aluminum', held: '', mm: false, made: true, ...drawing }, now: null, run: null, may: true, $ };
  q.shelf = createShelf({ piece: $('p'), done: $('d'), list: $('l') }, { el, mm: () => !!more.mm, say: (t) => q.said.push(t), info: (t) => q.said.push(t), ask: async () => true, shop: () => q.shop, took: (s) => { q.shop = s; }, vise: () => more.vise || null, travel: async () => null, may: () => q.may, busy: () => false, patience: 1,
    need: () => q.need, make: (of, block) => q.made.push(block), now: () => q.now, run: () => q.run,
    async post(url, body) {
      q.posts.push(body);
      const s = structuredClone(q.shop.shelf || { next: 1, pieces: [], uses: {} });
      if ('use' in body) { if (body.use) s.uses[body.program] = { ...body.use, run: 100 }; else delete s.uses[body.program]; }
      if ('take' in body) s.uses[body.program].run = body.run || 999;
      if (body.piece) s.pieces.push({ id: 'S8', ...body.piece });
      return { ok: true, message: '', shop: { ...q.shop, shelf: s } };
    } });
  q.press = async (box, text) => { const b = $(box).querySelectorAll('button').find((x) => x.textContent === text); assert.ok(b, `${text} in ${$(box).textContent}`); b.click(); await rest(); };
  q.shelf.render();
  return q;
}

test('without a shelf nothing is seen, and nothing without a part', () => {
  for (const q of [page(null), page([]), page([BAR], null)]) assert.ok(q.$('p').hidden && q.$('d').hidden);
  assert.deepEqual(page([BAR], null).posts, []);
});

test('the piece that wastes least is proposed, with what is sawn off and what it costs, and others behind it', () => {
  const q = page([OFF, BAR]), box = q.$('p');
  assert.match(box.textContent, /^On your shelfBar, 36 × 2 × 1 inSaw 4 1\/4 in off it\. Left over: 31\.65 × 2 × 1 in\. About \$4\.35 of it\.Use it/);
  assert.match(box.querySelector('summary').textContent, /^1 other$/);
  assert.match(page([BAR], { part: [4, 3, 1] }).$('p').textContent, /^Nothing on the shelf is big enough for it\.$/);
  assert.match(page([BAR], { part: [4, 2, 1], material: 'steel' }).$('p').textContent, /^Nothing of this material is on the shelf\.$/);
  // somebody who may only look gets no button
  const look = page([BAR]);
  look.may = false;
  look.shelf.render();
  assert.equal(look.$('p').querySelectorAll('button').length, 0);
});

test('Use it makes the program with that block, and only then the piece belongs to it', async () => {
  const q = page([BAR]);
  q.now = { name: 'PLATE', version: 1, block: at(4, 2, 1), material: 'aluminum', whole: true, program: {} };
  await q.press('p', 'Use it');
  assert.deepEqual([q.made, q.posts], [[[4.25, 2, 1]], []]);
  // the program has come, what is known of its block has not
  q.now = { ...q.now, version: 2 };
  q.shelf.render();
  assert.deepEqual(q.posts, []);
  q.now = { ...q.now, block: at(4.25, 2, 1) };
  q.shelf.render();
  await rest();
  assert.deepEqual([q.posts[0].program, q.posts[0].use.id, q.posts[0].use.block], ['PLATE', 'S1', [4.25, 2, 1]]);
  assert.match(q.$('p').textContent, /^From your shelfBar, 36 × 2 × 1 in, one of 2Saw 4 1\/4 in off it\./);
  // another block, or another material: it is cut from something else, and nothing is asked
  q.run = { ended: 'finished', id: 200 };
  for (const other of [{ block: at(5, 2, 1) }, { material: 'steel' }]) { const now = q.now; q.now = { ...now, ...other }; q.shelf.render(); assert.match(q.$('p').textContent, /^On your shelf/); assert.ok(q.$('d').hidden); q.now = now; }
  q.shelf.render();
  await q.press('p', 'Not from the shelf');
  assert.equal(q.posts.at(-1).use, null);
  // the program has that block already: nothing is made again
  await q.press('p', 'Use it');
  assert.equal(q.made.length, 1);
  assert.equal(q.posts.at(-1).program, 'PLATE');
});
test('a program that needs another block is not said to be cut from that piece', async () => {
  const q = page([BAR]);
  q.now = { name: 'PLATE', version: 1, block: at(4, 2, 1), whole: true, program: {} };
  await q.press('p', 'Use it');
  q.now = { ...q.now, version: 2, block: at(6, 2, 1) };
  q.shelf.render();
  await rest(); await rest();
  q.shelf.render();
  assert.deepEqual([q.posts, q.said], [[], ['This program is not cut from that piece: it takes another block']]);
});

test('after a run it is asked, once, and what is left goes back when it is ticked', async () => {
  const q = page([OFF]);
  q.shop.shelf.uses.PLATE = { id: 'S2', block: [4.25, 2.25, 1], saw: [[4.25, 2.25, 1]], left: [{ kind: 'plate', size: [9, 4.65, 1] }, { kind: 'plate', size: [4.65, 2.25, 1] }], run: 100 };
  q.now = { name: 'PLATE', version: 1, block: at(4.25, 2.25, 1), whole: true, program: {} };
  for (const run of [null, { ended: 'finished', id: 90 }, { ended: 'stopped', id: 150 }]) { q.run = run; q.shelf.render(); assert.ok(q.$('d').hidden); }
  q.run = { ended: 'finished', id: 200 };
  q.shelf.render();
  assert.match(q.$('d').textContent, /^This was cut from your shelf: Offcut, 9 × 7 × 1 in\. Take it off\?Put back what is left: 9 × 4\.65 × 1 in/);
  q.$('d').querySelectorAll('input')[1].checked = false;
  await q.press('d', 'Take it off');
  assert.deepEqual(q.posts, [{ action: 'shelf', take: true, program: 'PLATE', run: 200, keep: [0] }]);
  assert.ok(q.$('d').hidden);
  q.run = { ended: 'finished', id: 300 };
  q.shelf.render();
  await q.press('d', 'No, leave it');
  assert.deepEqual(q.posts.at(-1), { action: 'shelf', take: false, program: 'PLATE', run: 300 });
});

test('a block that the jaws cannot hold as it is cut is said', () => {
  const q = page([BAR]), cut = (z) => ({ result: { segments: [{ start: [-0.3, -0.3, z], end: [4.6, -0.3, z], tool: 1 }] }, workpiece: at(4.25, 2, 1), tool_table: { 1: 0.5 } });
  q.shop.shelf.uses.PLATE = { id: 'S1', block: [4.25, 2, 1], saw: [], left: [], run: 100 };
  const see = (z, whole = false) => { q.now = { name: 'PLATE', version: z, block: at(4.25, 2, 1), whole, program: cut(z) }; q.shelf.render(); return /vise alone can't hold it like that: it is cut right down beside the jaws/.test(q.$('p').textContent); };
  assert.deepEqual([see(-1), see(-0.5), see(-1.01, true)], [true, false, false]);
});

test('the page of the shelf: pieces by material, and one that is typed', async () => {
  const q = page([BAR, OFF, { ...BAR, id: 'S3', material: 'steel', many: 1, price: undefined }]);
  q.shelf.list();
  const box = q.$('l');
  assert.deepEqual(box.querySelectorAll('.shelf-piece span.grow').map((e) => e.textContent), ['Bar, 36 × 2 × 1 in', 'Offcut, 9 × 7 × 1 in', 'Bar, 36 × 2 × 1 in']);
  assert.equal(q.shelf.words(), '4 pieces');
  const form = box.querySelector('form'), [long, wide, thick, many, price] = form.querySelectorAll('input'), kind = form.querySelector('select');
  form.onsubmit({ preventDefault() {} });
  await rest();
  // nothing typed: the sizes that stand there in grey, which go with the kind
  assert.deepEqual([[long, wide, thick].map((e) => e.placeholder), q.posts.pop()], [['12', '4', '1'], { action: 'shelf', piece: { kind: 'bar', off: false, size: [12, 4, 1], material: 'aluminum', many: 1 } }]);
  long.value = 'x'; long.oninput();
  form.onsubmit({ preventDefault() {} });
  await rest();
  assert.match(q.said.at(-1), /type three numbers, such as 12, 4 and 1\/2/);
  // an empty shelf is filled with one press, and only then
  const bare = page([]);
  bare.shelf.list();
  assert.equal(bare.posts.length, 0);
  bare.$('l').querySelectorAll('button').find((b) => b.textContent === 'Put a usual stock on it').click();
  await rest(); await rest();
  assert.ok(bare.posts.length >= 8 && bare.posts.every((p) => p.piece.size.every((v) => v > 0)), String(bare.posts.length));
  // a plate is typed in any order
  kind.value = 'plate'; kind.onchange();
  for (const [e, v] of [[long, '1/2'], [wide, '12'], [thick, '6 1/2'], [many, '3'], [price, '$24.50']]) { e.value = v; e.oninput(); }
  form.onsubmit({ preventDefault() {} });
  await rest();
  assert.deepEqual(q.posts, [{ action: 'shelf', piece: { kind: 'plate', off: false, size: [12, 6.5, 0.5], material: 'aluminum', many: 3, price: 24.5 } }]);
  assert.match(box.textContent, /Plate, 12 × 6 1\/2 × 1\/2 in/);
  const mm = page([], null, { mm: true });
  mm.shelf.list();
  for (const [i, v] of ['254', '50.8', '25.4'].entries()) { const e = mm.$('l').querySelectorAll('form input')[i]; e.value = v; e.oninput(); }
  mm.$('l').querySelector('form').onsubmit({ preventDefault() {} });
  await rest();
  assert.deepEqual(mm.posts[0].piece.size.map((v) => +v.toFixed(6)), [10, 2, 1]);
});

test('the online copy: its browser keeps the shelf and tells it again', () => {
  const none = { price: {} }, shelf = { next: 2, pieces: [BAR], uses: {} }, full = { price: {}, shelf, first: { done: true, have: ['tools'] } };
  assert.deepEqual(toKeep(null, none), {});
  const kept = toKeep(null, full);
  assert.deepEqual(toTell(none, (k) => kept[k] || ''), [{ action: 'shelf', all: shelf }, { action: 'first', done: true, have: ['tools'] }]);
  assert.deepEqual(toTell(full, (k) => kept[k]), []);
  assert.deepEqual(toKeep(full, none), { 'shop-shelf': '' });              // the last piece went off
  assert.deepEqual(toTell(none, () => '{broken'), []);
});
