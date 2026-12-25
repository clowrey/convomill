import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage } from '../../helpers/fake_page.mjs';
import { groupsOf, nameOf, createProgramList } from '../../../page/library/program_list.js';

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
