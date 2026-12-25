// "Common sets" at Tools, Bring in (page/tools/next_sets.js): what is new, what is there already, and one press on a page made of nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETS, toolsOf } from '../../../page/tools/tool_sets.js';
import { setFor, numbers, wentIn, createSets } from '../../../page/tools/next_sets.js';
import { createPage } from '../../helpers/fake_page.mjs';

const set = (id) => SETS.find((s) => s.id === id), table = (rows, more = {}) => ({ units: 'inch', out: [], mills: '', tools: rows.map(([tool, diameter, comment]) => ({ tool, diameter, comment })), ...more });
const had = (r) => r.had.map((q) => [q.tool, q.out]);

test('into an empty table: all of it, numbered from 1 in its own order', () => {
  for (const s of SETS) for (const units of ['inch', 'mm']) { const r = setFor(s, false, table([], { units })), all = toolsOf(s, false, units === 'mm'); assert.deepEqual([r.more, r.had, r.short], [all, [], 0], s.id); }
});

test('free numbers only, and nothing is written over', () => {
  const r = setFor(set('steel'), false, table([[1, 0.3, '0.3 end mill'], [3, 2, '2 in face mill']]));
  assert.deepEqual(r.more.map((t) => [t.tool, t.diameter]), [[2, 0.125], [4, 0.1875], [5, 0.25], [6, 0.3125], [7, 0.375], [8, 0.5]]);
  const full = setFor(set('steel'), false, table([...Array(996).keys()].map((i) => [i + 1, 3, 'boring head'])));
  assert.deepEqual([full.more.map((t) => t.tool), full.short], [[997, 998, 999], 3]);
});

test('a set twice: the second time nothing is new', () => {
  for (const s of SETS) for (const units of ['inch', 'mm']) for (const metric of [false, true]) {
    const all = toolsOf(s, metric, units === 'mm'), r = setFor(s, metric, table(all.map((t) => [t.tool, t.diameter, t.comment]), { units }));
    assert.deepEqual([r.more, r.short, r.had.length], [[], 0, all.length], s.id);
    r.had.forEach((q, i) => assert.ok(q.tool === all[i].tool || (s.id === 'drills' && all[q.tool - 1].diameter === all[i].diameter), `${s.id}: ${q.words} is itself`));          // (letter E is 1/4)
  }
});

test('what counts as the same tool', () => {
  const is = (id, i, comment, d, more) => setFor({ in: [set(id).in[i]] }, false, table([[7, d, comment]], more)).had.length === 1;
  assert.ok(is('steel', 5, '1/2 end mill, carbide', 0.5) && is('steel', 5, '1/2 end mill', 0.5, { mills: 'carbide' }) && is('drills', 12, '[DRILL 118] 1/4 drill', 0.25) && is('taps', 5, '1/4-20 tap', 0.25) && is('face', 0, '2 in face mill, 4 inserts', 2));
  // of other stuff, with other flutes, longer, another thread, corner, angle or use; a solid one is not one with inserts
  assert.ok(!is('steel', 5, '1/2 end mill', 0.5) && !is('steel', 5, '1/2 end mill, 2 flute, carbide', 0.5) && !is('long', 3, '1/2 end mill, 4 flute, carbide', 0.5) && !is('taps', 5, '1/4-28 tap', 0.25) && !is('taps', 5, '1/4-20 thread mill', 0.25));
  assert.ok(!is('corner', 1, '[BULL R0.015] 1/4 end mill with 0.015 corner radius, carbide', 0.25) && !is('chamfer', 1, '[CHAMFER 60] 1/4 60-deg chamfer mill', 0.25) && !is('shoulder', 0, '[BULL R0.03] 1/2 end mill with 0.03 corner radius, carbide', 0.5) && !is('drills', 12, '1/4 end mill', 0.25));
  // a metric drill in an inch table, and the other way round
  assert.equal(setFor({ mm: [set('drills').mm[0]] }, true, table([[7, 0.03937, '[DRILL 118] 1 mm drill']])).had.length, 1);
  assert.equal(setFor({ in: [set('drills').in[12]] }, false, table([[7, 6.35, '[DRILL 118] 1/4 drill']], { units: 'mm' })).had.length, 1);
  // of two, the one that is in the shop
  assert.deepEqual(had(setFor({ in: [set('drills').in[12]] }, false, table([[7, 0.25, '1/4 drill'], [9, 0.25, '1/4 drill']], { out: [7] }))), [[9, false]]);
});

test('what came of it, in words', () => {
  assert.equal(numbers([9, 4, 7, 8, 12, 13, 4]), 'T4, T7 to T9, T12, T13');
  const r = { more: [{ tool: 5 }, { tool: 6 }, { tool: 7 }], had: [{ tool: 2, out: true }, { tool: 9, out: false }] };
  assert.equal(wentIn(r), 'Added: T5 to T7. In the table already: T9. There already, and ticked now: T2.');
  assert.equal(wentIn({ more: [], had: [] }), 'Nothing to add.');
  assert.match(wentIn(r, true), /^Added to the reserve: T5 to T7\./);
});

/** the page's own part: a service that keeps a table */
function shop(tools, more = {}) {
  const page = createPage('<div id="box"></div>'), box = page.document.querySelector('#box'), said = [], sent = [], S = { tools, ...more };
  const el = (tag, cls = '', text = '') => { const e = page.document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const sets = createSets({ el, tools: () => S.tools, say: (t) => said.push(t), show: (on) => { if (on) sets.render(box); else box.replaceChildren(); },
    bring: async (some, shelf) => { box.replaceChildren(); box.scrollTop = 0; sent.push(shelf ? { shelf: shelf.length } : { bring: some.map((t) => t.tool) }); if (S.refuse) { said.push('A program is running'); return; } S.tools = { ...S.tools, tools: [...S.tools.tools, ...some] }; },
    have: async (some, on) => { sent.push({ have: some, on }); S.tools = { ...S.tools, out: S.tools.out.filter((n) => !some.includes(n)) }; }, send: async (body) => { sent.push(body); return { ok: true }; } });
  sets.render(box);
  const row = (name) => box.querySelectorAll('.set').find((r) => r.textContent.startsWith(name));
  return { S, box, said, sent, row, press: async (name) => { row(name).children.at(-1).click(); for (let i = 0; i < 9; i++) await null; }, words: () => box.textContent };
}

test('one press', async () => {
  const p = shop(table([[1, 0.5, '1/2 end mill, 4 flute, carbide'], [2, 0.25, '1/4 end mill, 4 flute, carbide'], [4, 1, '1 in reamer']], { out: [2] }));
  assert.match(p.row('End mills for steel').textContent, /6 tools: 1\/8, 3\/16, 1\/4, 5\/16, 3\/8, 1\/2 in/);
  p.box.scrollTop = 420;
  await p.press('End mills for steel');
  assert.equal(p.box.scrollTop, 420);                 // (the list stays where it was, so that what came of it is seen)
  assert.deepEqual(p.sent, [{ bring: [3, 5, 6, 7] }, { have: [2], on: true }]);
  assert.match(p.words(), /Added: T3, T5 to T7\. In the table already: T1\. There already, and ticked now: T2\./);
  // and again: nothing goes to the service
  await p.press('End mills for steel');
  assert.equal(p.sent.length, 2);
  assert.match(p.words(), /Nothing to add\. In the table already: T1 to T3, T5 to T7\./);
  // what is in one, once it is opened
  const more = p.row('Shoulder mills').querySelector('details');
  assert.equal(more.querySelectorAll('li').length, 0);
  more.open = true; more.ontoggle();
  assert.equal(more.querySelectorAll('li').length, 5);
  assert.match(more.textContent, /must not go straight down/);
  assert.ok(!/library|reserve/.test(p.words()));
  // the other unit: a set that has none in it says so
  p.box.querySelectorAll('.seg button').find((b) => b.textContent === 'Metric').click();
  assert.match(p.row('Key seat').textContent, /Only in inches/);
  assert.match(p.row('End mills for steel').textContent, /7 tools: 3, 4, 5, 6, 8, 10, 12 mm/);
});

test('refused, or no room: nothing is said to have gone in', async () => {
  const p = shop(table([]), { refuse: true });
  await p.press('Face mills');
  assert.deepEqual(p.said, ['A program is running']);
  assert.ok(!/Added/.test(p.words()));
  const full = shop(table([...Array(999).keys()].map((i) => [i + 1, 3, 'boring head'])));
  await full.press('Face mills');
  assert.deepEqual([full.sent, full.said], [[], ['4 of its tools find no free number in the tool table']]);
});

test('where the shop keeps lists: into the reserve, or into the library', async () => {
  const lib = { count: 0, rev: 0 }, none = shop(table([], { library: lib, levels: { here: [], reserve: [7] } }));
  await none.press('Face mills');                     // no short list: everything is at hand, and so is this
  assert.deepEqual(none.sent, [{ bring: [1, 2, 3, 4] }]);
  assert.ok(!/reserve/.test(none.words()));
  const p = shop(table([[1, 0.5, '1/2 end mill, 4 flute, carbide'], [9, 2, '2 in face mill, 45-deg, 4 inserts, no center, carbide']], { library: lib, levels: { here: [1], reserve: [] }, out: [9] }));
  await p.press('Face mills');                        // what was unticked is in the shop now, but nobody has put it at hand
  assert.deepEqual(p.sent, [{ bring: [2, 3, 4] }, { have: [9], on: true }, { action: 'level', tools: [2, 3, 4, 9], level: 'reserve' }]);
  assert.match(p.words(), /Added to the reserve: T2 to T4/);
  await p.press('Face mills');
  assert.equal(p.sent.length, 3);
  const more = p.row('Round-insert').querySelector('details');
  more.open = true; more.ontoggle();
  more.querySelector('button').click();
  assert.deepEqual(p.sent.at(-1), { shelf: 3 });
});
