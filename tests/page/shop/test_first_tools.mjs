// the tools ticked in the first set-up, and the example numbers that Tab takes (page/shop/first_tools.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage } from '../../helpers/fake_page.mjs';
import { byKind, createToolPick, empties, onTab } from '../../../page/shop/first_tools.js';

const T = [[1, 0.5, '1/2 end mill, carbide'], [2, 0.25, '1/4 end mill, carbide'], [3, 0.201, '#7 drill'], [4, 0.5, '1/2 90-deg spot drill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const rest = () => new Promise((r) => { setTimeout(r, 2); });

test('the table by kind, thin ones first; no tool is lost', () => {
  const k = byKind([...T, { tool: 9 }]);
  assert.deepEqual(k[0].tools.map((t) => t.tool), [2, 1]);
  assert.deepEqual(k.flatMap((q) => q.tools.map((t) => t.tool)).sort(), [1, 2, 3, 4, 9]);
});
test('one, a kind, all or none are ticked; what the service refuses jumps back', async () => {
  const { document: doc } = createPage('<div id="b"></div>'), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  let out = [], refuse = false; const did = [];
  const pick = createToolPick({ el, tools: () => ({ tools: T, out }), have: async (some, on) => { did.push([some, on]); if (!refuse) out = on ? out.filter((n) => !some.includes(n)) : [...new Set([...out, ...some])]; } }), box = pick.box();
  const press = async (title) => { const b = box.querySelectorAll('button').find((q) => q.title === title); assert.ok(b, title); b.onclick(); await rest(); };
  assert.match(box.textContent, /4 of 4 tools/);
  await press('We have no end mills');
  assert.deepEqual([did.at(-1)[0].sort(), out.sort()], [[1, 2], [1, 2]]);
  assert.match(box.textContent, /2 of 4 tools.*End mills0 of 2/);
  await press('Show the 2 of them');
  const ticks = box.querySelectorAll('input');
  assert.deepEqual(ticks.map((q) => q.checked), [false, false]);
  ticks[0].checked = true; ticks[0].onchange(); await rest();
  assert.deepEqual(out, [1]);
  refuse = true; ticks[1].checked = true; ticks[1].onchange(); await rest();
  assert.equal(ticks[1].checked, false);
  refuse = false;
  await press('We have all tools of the list');
  assert.deepEqual(out, []);
});
test('Tab takes the grey example number, and only a number, and only where nothing is typed', () => {
  const field = (value, placeholder) => { const q = { tagName: 'INPUT', value, placeholder, told: 0, dispatchEvent() { this.told += 1; } }; return q; };
  for (const [value, holder, shiftKey, want] of [['', '0.236', false, '0.236'], ['', '3/8', false, '3/8'], ['5', '0.236', false, '5'], ['', '0.236', true, ''], ['', 'PN 1042', false, '']]) {
    const q = field(value, holder); onTab({ key: 'Tab', shiftKey, target: q });
    assert.deepEqual([q.value, q.told], [want, want !== value ? 1 : 0], holder);
  }
  assert.equal(empties({ querySelectorAll: () => [field('', '99'), field('1', '99'), field('', 'name')] }).length, 1);
});
