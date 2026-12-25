import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage } from '../../helpers/fake_page.mjs';
import { toolsOfCuts, createCutTools } from '../../../page/cuts/cut_tools.js';

const CUTS = [[7, 2], [22, 0.5], [7, 1]].map(([tool, minutes]) => ({ cut: { tool }, minutes })).concat({ cut: { tool: 9, skip: true }, minutes: 0 });
test('each tool once, in the order it goes in, with its cuts; what is left out counts for none', () => {
  assert.deepEqual(toolsOfCuts([7, 22], CUTS, (n) => n / 10), [{ tool: 7, cuts: 2, minutes: 0.7 }, { tool: 22, cuts: 1, minutes: 2.2 }]);
});
test('a press shows its cuts, a second one all of them; a tool that is gone is not picked any more', () => {
  const { document: doc } = createPage('<div id="b"></div><div id="l"><div class="cut" data-tool="7"></div><div class="cut" data-tool="22"></div></div>'), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  let used = [7, 22], open = true; const marks = [], box = doc.getElementById('b'), list = doc.getElementById('l');
  const t = createCutTools(box, list, { el, used: () => used, cuts: () => CUTS, time: () => 1, name: (n) => `mill ${n}`, colour: () => '#fff', clock: (m) => `${m}:00`, lines: (n) => [n, n + 1], mark: (l) => marks.push(l), open: { get: () => open, set: (v) => { open = v; } } });
  t.render();
  assert.match(box.textContent, /^2 toolsT7mill 72 cuts1:00T22mill 221 cut1:00$/);
  const press = (i) => box.querySelectorAll('button')[i].onclick(), mine = () => list.querySelectorAll('.mine').length;
  press(0); assert.deepEqual([t.picked, marks.at(-1), list.classList.contains('of-tool'), mine()], [7, [7, 8], true, 1]);
  press(0); assert.deepEqual([t.picked, marks.at(-1), list.classList.contains('of-tool'), mine()], [0, [], false, 0]);
  press(1); used = [7]; t.render(); assert.equal(t.picked, 0);
  used = []; t.render(); assert.equal(box.hidden, true);
});
