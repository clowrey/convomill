import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage } from '../../helpers/fake_page.mjs';
import { shownName, changedOn, groupsOf, nameOf, createProgramList } from '../../../page/library/program_list.js';

const f = (name, mtime, more = {}) => ({ name, mtime, origin: {}, ...more }), ex = { came: true, origin: { example: true } };
const FILES = [f('old.dp', 9, { came: true }), f('zz.ngc', 1, ex), f('MINE.ngc', 2), f('star_knob.ngc', 1, ex), f('bearing_seal_housing.dp', 1, ex), f('NEWER.ngc', 5)];

test('one\'s own first, the newest before; the best examples; the rest behind a line', () => {
  const g = groupsOf(FILES), n = (l) => l.map((q) => q.name);
  assert.deepEqual([n(g.mine), n(g.examples), n(g.more)], [['NEWER.ngc', 'MINE.ngc'], ['bearing_seal_housing.dp', 'star_knob.ngc', 'zz.ngc'], ['old.dp']]);
  assert.equal(nameOf(f('electronics_box.ngc')), 'Electronics box');
});
test('a card opens its example at once; the others come on a press; nothing is begun here', () => {
  const { document: doc } = createPage('<div id="b"></div>'), box = doc.getElementById('b'), did = [], el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  let files = FILES;
  const list = createProgramList({ el, picture: () => {}, row: (q) => el('div', 'file', q.name), open: (n) => did.push(n), opened: (q) => q.name === 'zz.ngc', changed: () => list.draw(box, files) });
  list.draw(box, files);
  const press = (t) => box.querySelectorAll('button').find((b) => t.test(b.textContent)).onclick();
  assert.doesNotMatch(box.textContent, /old\.dp|own part/);
  press(/^Star knob/); assert.deepEqual(did, ['star_knob.ngc']);
  press(/1 more/); assert.match(box.textContent, /old\.dp/);
  press(/^Fewer/); assert.doesNotMatch(box.textContent, /old\.dp/);
  files = [...FILES, ...Array.from({ length: 9 }, (_q, i) => f(`P${i}.ngc`, 20 + i))]; list.draw(box, files);
  assert.match(box.textContent, /P8\.ngc/); assert.doesNotMatch(box.textContent, /MINE\.ngc/);
  press(/^Show all 11/); assert.match(box.textContent, /MINE\.ngc/);
  files = FILES.filter((q) => q.came); list.draw(box, files);
  assert.doesNotMatch(box.textContent, /own part/);          // (that is what New part is for)
});
test('when a program of one\'s own was changed last: short, all of it as the title; nothing for what came, and nothing rather than something wrong', () => {
  const now = new Date(2026, 11, 25, 14, 30).getTime(), at = (...d) => Math.floor(new Date(...d).getTime() / 1000), said = (changed, more = {}) => changedOn({ name: 'A.ngc', origin: {}, changed, ...more }, now);
  const text = (...d) => said(at(...d)).text;
  assert.deepEqual([text(2026, 11, 25, 14, 5), text(2026, 11, 25, 0, 0), text(2026, 11, 24, 23, 59), text(2026, 11, 23, 8, 0), text(2026, 11, 19, 8, 0), text(2026, 11, 18, 8, 0), text(2026, 8, 3, 8, 0), text(2025, 11, 31, 8, 0)],
    ['today 14:05', 'today 00:00', 'yesterday', 'Wed', 'Sat', '18 Dec', '3 Sep', '31 Dec 2025']);
  assert.equal(said(at(2026, 11, 18, 9, 7)).title, 'Last changed Friday, 18 December 2026, 09:07');
  for (const none of [undefined, 0, NaN, at(2027, 0, 1)]) assert.equal(said(none), null, String(none));
  for (const more of [{ came: true }, { origin: { example: true } }]) assert.equal(said(at(2026, 11, 18), more), null);
  // the order goes by the same date
  assert.deepEqual(groupsOf([f('a.ngc', 5, { changed: 5 }), f('b.ngc', 3, { changed: 9 }), f('c.ngc', 7)]).mine.map((q) => q.name), ['b.ngc', 'c.ngc', 'a.ngc']);
});

test('a name as people write it: the file keeps its own', () => {
  assert.deepEqual(['electronics_box.ngc', 'M8-lid_v2.dp', 'FBJAW.DP', ''].map(shownName), ['Electronics box', 'M8-lid v2', 'FBJAW', '']);
});
