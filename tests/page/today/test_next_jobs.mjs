// "Today's jobs" (page/today/next_jobs.js, jobs_facts.js): what is said, the page to print, and the line and the list on a page made of nothing. The list itself and
// its order are the service's: test_jobs.py, test_jobs_order.py.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createJobs, orderWords, toolWords, setupWords, byWords, timeToday, leftWords, doneWords, whereAt } from '../../../page/today/next_jobs.js';
import { factsOf, dayTools, dayBlocks, dayHtml, sizeWords, clockAt } from '../../../page/today/jobs_facts.js';
import { timeline, zeroParts } from '../../../planner/read-program/next_steps.js';
import { toolUse, sticksOut } from '../../../page/program/setup_sheet.js';
import { createPage } from '../../helpers/fake_page.mjs';

const NOW = new Date(2026, 11, 23, 9, 0).getTime();
const facts = (tools, more = {}) => ({ minutes: 10, tools: tools.map((t) => (Array.isArray(t) ? t : [t, 1.2, 0.5, ''])), size: [4, 3, 1], guess: false, mm: false, material: 'aluminum', held: 'in the vise, 0.25 in deep in the jaws, which close front to back', zero: 'the left front corner, on top of the stock', ...more });
let last = 0;
const job = (name, more = {}) => ({ id: (last += 1), program: `${name}.ngc`, name, many: 1, done: 0, each: 1, plate: false, goes: 1, state: 'to do', running: false, first: false, by: null, minutes: 10, setup: 'new', begins: 0, ends: 10, late: 0, put: [5], stay: [], out: [], over: false, fresh: [5], side_of: '', note: '', of: `${name}.1`, ask: false, facts: facts([5]), ...more });
const day = (jobs, more = {}) => ({ ok: true, version: 1, jobs, hand: false, saves: { changes: 0, setups: 0, minutes: 0, late: 0 }, better: null, left: 200, unknown: [], places: 0, change: 2, setup: 15, next: 2, assumed: [], sure: true, ...more });

test('what the order saves is one line', () => {
  const two = [job('A'), job('B')], text = (more) => orderWords(day(two, more)).text;
  assert.equal(text({ saves: { changes: 7, setups: 0, minutes: 14, late: 0 } }), '7 tool changes less than in the order you put them in, about 14 minutes.');
  assert.equal(text({ saves: { changes: 1, setups: 2, minutes: 32, late: 0 } }), '1 tool change and 2 set-ups less than in the order you put them in, about 32 minutes.');
  assert.equal(text({ saves: { changes: -1, setups: 1, minutes: 13, late: 0 } }), '1 set-up less and 1 tool change more than in the order you put them in, about 13 minutes.');
  assert.equal(text({}), 'The order you put them in is as quick as any.');
  assert.equal(text({ saves: { changes: -2, setups: 0, minutes: -4, late: 0 } }), 'What you want first or by a time comes first. That takes a little longer in all.');
  assert.match(text({ saves: { changes: 1, setups: 0, minutes: 2, late: 45 } }), /^What is wanted by a time is ready 45 minutes sooner .*, with 1 tool change less\.$/);
  assert.deepEqual(orderWords(day(two, { hand: true, better: { changes: 3, setups: 0, minutes: 6, late: 0 } })), { text: 'In your own order. The quickest one takes 3 tool changes less, about 6 minutes.', take: true });
  assert.deepEqual(orderWords(day(two, { hand: true })), { text: 'In your own order. No other one is quicker.', take: false });
  // a changer: the tools are put in by hand once
  assert.equal(text({ places: 21, saves: { changes: 5, setups: 2, minutes: 22, late: 0 } }), 'Saves putting in 5 tools and 2 set-ups against the order you put them in, about 22 minutes.');
  assert.equal(text({ places: 21, hand: true, better: { changes: 1, setups: 0, minutes: 2, late: 0 } }), 'In your own order. The quickest one saves putting in 1 tool, about 2 minutes.');
  assert.equal(orderWords(day([job('A'), job('B', { state: 'done' })])).text, '');              // one job has no order
});

test('which tools to change for the next one', () => {
  assert.equal(toolWords(job('A', { put: [7], stay: [], fresh: [7, 9, 12] })), 'put in T7 first, T9 and T12 are new for it');
  assert.equal(toolWords(job('A', { put: [], stay: [7], fresh: [12] })), 'T7 stays in, T12 is new for it');
  assert.equal(toolWords(job('A', { put: [7], stay: [], fresh: [] }), 0, 7), 'T7 stays in');              // what is really in the spindle
  assert.equal(toolWords(job('A', { put: [7], stay: [], fresh: [7, 1, 2, 3, 4, 5] })), 'put in T7 first, 5 tools are new for it');
  assert.equal(toolWords(job('A', { put: [], stay: [] })), '');
  assert.equal(toolWords(job('A', { put: [7, 9], stay: [5], out: [3] }), 21), 'into the changer: T7 and T9 (T3 can come out)');
  assert.equal(toolWords(job('A', { put: [], stay: [5] }), 21), 'all its tools are in the changer');
  assert.match(toolWords(job('A', { put: [7], over: true }), 21), /^It needs more tools than the changer holds/);
  assert.deepEqual(['new', 'part', 'same'].map((setup) => setupWords({ setup })), ['new set-up', 'another block or zero: set the zero again', 'the set-up stays']);
});

test('times as people say them', () => {
  const noon = timeToday('12:00', NOW);
  assert.equal(noon * 1000, new Date(2026, 11, 23, 12, 0).getTime());
  assert.deepEqual([timeToday('', NOW), timeToday('x', NOW)], [null, null]);
  assert.deepEqual([noon, noon - 86400, noon - 5 * 86400].map((t) => byWords(t, NOW)), ['by 12:00', 'by 12:00 yesterday', 'by 12:00 on December 18']);
  assert.equal(leftWords(day([job('A')]), NOW), 'About 3 h 20 min left, until about 12:20');
  assert.equal(leftWords(day([job('A')], { unknown: ['HUB'] }), NOW), 'About 3 h 20 min left, without HUB, whose time is not known yet');
  assert.equal(leftWords(day([job('A', { state: 'done' })], { left: 0 }), NOW), '');
  assert.deepEqual([doneWords({ done: 2, many: 5 }), doneWords({ done: 6, many: 5 })], ['2 of 5', '6, 5 wanted']);
  assert.equal(clockAt(NOW + 5 * 60000), '09:05');
});

test('where the day is', () => {
  const a = job('A', { done: 5, many: 5, goes: 0, state: 'done' }), b = job('B', { many: 3, done: 1 }), c = job('C'), g = job('G', { state: 'gone', many: 9 });
  assert.deepEqual(whereAt(day([b, c, g, a]), 'B.dp'), { open: b, next: c, all: { done: 6, many: 9 } });
  assert.deepEqual(whereAt(day([b, c, a]), 'A.ngc'), { open: a, next: b, all: { done: 6, many: 9 } });
  assert.deepEqual(whereAt(day([b]), 'X.ngc'), { open: null, next: b, all: { done: 1, many: 3 } });
});

// ------------------------------------------------------------------ facts
const seg = (tool, type, a, b, more = {}) => ({ tool, type, start: a, end: b, line: 1, feed_ipm: 10, rpm: 1000, ...more });
const program = { units: 'inch', tool_changes: [[3, 5], [9, 7], [20, 5]], workpiece: { min: [0, 0, -1], max: [4, 3, 0], material: '6061', units: 'inch' }, result: { segments: [
  seg(5, 'rapid', [0, 0, 1], [1, 1, 1]), seg(5, 'feed', [1, 1, 1], [1, 1, -0.4]), seg(5, 'feed', [1, 1, -0.4], [3, 1, -0.4]), seg(7, 'feed', [1, 1, 0.1], [1, 1, -0.9]), seg(5, 'feed', [1, 2, 0.1], [3, 2, -0.2])] } };

test('the facts of a program that is not open are those of its setup sheet', () => {
  const q = { ok: true, script: 'units("inch")\nsetup("top")\nvise(jaws="Y", grip=0.25)\n', tools: [{ tool: 5, out: 0.95, deep: 0.4, say: 'with a neck' }], sawn: null, other_side: false, material: 'aluminum' };
  const f = factsOf(program, q), line = timeline(program.result.segments), use = toolUse(program, line);
  assert.deepEqual([f.minutes, f.order, f.size, f.guess, f.mm, f.material], [line.total, [5, 7, 5], [4, 3, 1], false, false, '6061']);
  assert.deepEqual(f.tools, [[5, sticksOut(use[0], q.tools[0]), 0.4, 'with a neck'], [7, 0, 0.9, '']]);
  assert.deepEqual([f.held, f.how], ['in the vise, 0.25 in deep in the jaws, which close front to back', 'vise Y']);
  assert.equal(f.zero, zeroParts(program.workpiece, String).join(', '));
  // a second side has no word about its vise: that is the first one's
  assert.deepEqual([factsOf(program, { ...q, other_side: true })].map((o) => [o.held, o.how]), [['', '']]);
  // what its tools were when it was made, of those it uses
  assert.deepEqual([factsOf(program, { ...q, with: { 5: [0.5, 'end mill'], 9: [1, 'face mill'] } }).with, f.with], [{ 5: [0.5, 'end mill'] }, {}]);
  // clamps: said, and the tools reach over them
  const clamped = factsOf(program, { ...q, script: 'units("inch")\nsetup("top", origin=(0, 0, 0))\nclamp(at=(1, 0.5, 0), size=(1, 1.5, 0.75))      # X1 Y0.5\n' });
  assert.match(clamped.held, /^with one clamp: X1 Y0\.5\. Keep it under 0\.75 in high$/);
  assert.equal(clamped.how, clamped.held);
  assert.ok(clamped.tools[1][1] >= 0.9 + 0.75, JSON.stringify(clamped.tools));
  // nothing known of the block
  assert.deepEqual([factsOf({ ...program, workpiece: null }, q).size, factsOf({ units: 'mm', result: { segments: [] } }, {}).tools], [[], []]);
});

test('all tools of the day, each as long as the longest job asks for', () => {
  const d = day([job('A', { facts: facts([[5, 1.2, 0.5, ''], [7, 0.8, 0.3, 'with a neck']]) }), job('B', { facts: facts([[7, 1.45, 1, ''], [9, 0, 0.6, '']]) }), job('C', { state: 'done', facts: facts([[1, 3, 3, '']]) }), job('D', { facts: null })]);
  assert.deepEqual(dayTools(d), [{ tool: 5, out: 1.2, sure: true, jobs: ['A'], say: [] }, { tool: 7, out: 1.45, sure: true, jobs: ['A', 'B'], say: ['with a neck'] }, { tool: 9, out: 0.6, sure: false, jobs: ['B'], say: [] }]);
});

test('the blocks: the same ones together, a second side takes what the first one left', () => {
  const d = day([job('A', { goes: 3, many: 3 }), job('B', { goes: 2, each: 4, many: 8 }), job('P', { goes: 2, each: 4, plate: true, facts: facts([5], { size: [12, 6, 0.25], mm: true }) }), job('A_B', { goes: 3, side_of: 'A' }), job('Z_B', { side_of: 'Z' }), job('N', { facts: null })]);
  const { blocks, pieces } = dayBlocks(d);
  assert.deepEqual(blocks.map((b) => [b.count, b.size, b.plate, b.jobs]), [[11, '4 \u00d7 3 \u00d7 1 in', false, ['A', 'B']], [2, '304.8 \u00d7 152.4 \u00d7 6.3 mm', true, ['P']], [1, '', false, ['N']]]);
  assert.deepEqual(pieces, [{ name: 'A_B', count: 3, from: 'A', here: true }, { name: 'Z_B', count: 1, from: 'Z', here: false }]);
  assert.equal(sizeWords(null), '');
});

test('the page to print: names are text, and it has a button of its own only outside the interface', () => {
  const d = day([job('<b>A', { many: 5, done: 2, goes: 3, by: timeToday('12:00', NOW) }), job('B', { facts: facts([[9, 0, 0.6, '']], { material: '"x"' }), setup: 'same' }), job('N', { facts: null, minutes: null })]);
  const o = { date: 'today', mm: false, name: (t) => `<tool ${t}>`, left: 'about 3 h left' }, html = dayHtml(d, o);
  assert.ok(!/<b>A|<tool/.test(html));
  assert.match(html, /<button onclick="print\(\)">/);
  assert.ok(!dayHtml(d, o, true).includes('<button'));
  assert.match(html, /T5<\/td><td>&lt;tool 5&gt;<\/td><td class="r">1\.2<\/td><td>&lt;b&gt;A<\/td>/);
  assert.match(html, /T9<\/td>.*0\.6 \*<\/td>/);
  assert.match(html, /by 12:00/);
  assert.match(html, /The set-up stays as it is/);
  assert.match(html, /Not in the tools and blocks above: N\./);
  assert.match(dayHtml(d, { ...o, mm: true }), /Sticks out at least, mm.*\n.*T5<\/td>.*<td class="r">31<\/td>/);
});

test('the page to print says when its numbers are of an older program, and what is wrong with a job', () => {
  const d = day([job('A', { ask: true }), job('B', { note: 'It was made for A as that was before: make it again', side_of: 'A' })]), o = { date: 'today', mm: false, name: () => '', left: '' };
  const html = dayHtml(d, { ...o, others: (j) => (j.name === 'A' ? ['T5 was <another> tool'] : []) });
  assert.match(html, /Changed since the tools and blocks above were worked out: A\./);
  assert.match(html, /It was made for A as that was before: make it again/);
  assert.match(html, /T5 was &lt;another&gt; tool/);
  assert.ok(!/Changed since/.test(dayHtml(day([job('A')]), o)));
});

// ------------------------------------------------------------------ on the page
function page(first, more = {}) {
  const { document } = createPage('<html><body><div id="day" hidden></div><section id="tab"><div id="list"></div></section></body></html>'), did = [];
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const at = { day: first, idle: true, may: true, program: { title: 'X.ngc', result: { segments: [1] } }, state: { tool: 0, interp: 'IDLE', jobs_version: 1, runs_version: 0 }, answer: null };
  const ctx = { el, now: () => NOW, get: async (url) => { did.push(['get', url]); return structuredClone(url === '/api/jobs' ? at.day : (at.reads || {})[url.split('?')[0]] || { ok: false }); }, post: async (url, body) => { did.push([url, body]); return at.answer ? at.answer(body) : { ...at.day, ok: true, message: '' }; },
    say: (t) => did.push(['say', t]), info: (t) => did.push(['info', t]), ask: async (q) => { did.push(['ask', q]); return at.yes !== false; }, state: () => at.state, program: () => at.program, idle: () => at.idle, may: () => at.may, machine: () => null, mm: () => false, toolName: () => '1/2 end mill',
    open: (f) => did.push(['open', f]), show: () => did.push(['show']), sheet: (q) => did.push(['sheet', q.title, q.file, q.html(true)]), changed: () => {}, ...more };
  const line = document.getElementById('day'), list = document.getElementById('list'), j = createJobs({ line, list }, ctx);
  const press = (box, text) => { const b = box.querySelectorAll('button').find((q) => q.textContent === text); assert.ok(b, `no button ${text} in: ${box.textContent}`); b.click(); return b; };
  return { j, line, list, tab: document.getElementById('tab'), did, at, press, posts: () => did.filter(([u]) => u === '/api/jobs').map(([, b]) => b), wait: () => new Promise((ok) => { setTimeout(ok, 5); }), row: (name) => list.querySelectorAll('.day-row').find((r) => r.querySelector('b').textContent === name) };
}

test('without a list there is nothing to see, also where the service has none', async () => {
  const p = page(day([]));
  await p.j.load();
  assert.deepEqual([p.line.hidden, p.j.any], [true, false]);
  assert.match(p.list.textContent, /^Nothing is on the list yet/);
  const q = page(null, { get: async () => { throw new Error('404'); } });
  await q.j.load();
  assert.deepEqual([q.line.hidden, q.j.any, q.j.of('A')], [true, false, null]);
});

test('the line: the next one is a press away, and nothing starts by itself', async () => {
  const p = page(day([job('PLATE', { many: 5, goes: 5, put: [7], fresh: [7, 9] }), job('HUB')]));
  await p.j.load();
  assert.match(p.line.textContent, /^Next: PLATE, 10 minutes each, 0 of 5 doneLoad itNew set-up, put in T7 first, T9 is new for it/);
  assert.match(p.line.textContent, /Today: 0 of 6 done\. About 3 h 20 min left, until about 12:20The listAdd X$/);
  assert.deepEqual(p.did.filter(([k]) => k !== 'get'), []);
  p.press(p.line, 'Load it');
  assert.deepEqual(p.did.at(-1), ['open', 'PLATE.ngc']);
  p.press(p.line, 'The list');
  p.press(p.line, 'Add X');
  await p.wait();
  assert.deepEqual(p.posts(), [{ action: 'add', name: 'X.ngc' }]);
  // never while the machine runs
  p.at.idle = false;
  p.j.onState({ ...p.at.state, interp: 'RUNNING' });
  assert.equal(p.line.querySelectorAll('button').find((b) => b.textContent === 'Load it').disabled, true);
});

test('while one of them is open, and when its last run has ended', async () => {
  const plate = job('PLATE', { many: 5, goes: 5 }), hub = job('HUB', { put: [9], setup: 'part', fresh: [9] });
  const p = page(day([plate, hub]));
  p.at.program = { title: 'PLATE.ngc', result: { segments: [1] } };
  await p.j.load();
  assert.match(p.line.textContent, /^PLATE: 0 of 5 doneNext: HUB\. Another block or zero: set the zero again, put in T9 first/);
  assert.ok(!p.line.querySelectorAll('button').some((b) => /^(Load|Add)/.test(b.textContent)));
  p.at.day = day([{ ...plate, done: 1, goes: 4 }, hub], { version: 2 });
  p.j.onState(p.at.state);
  p.j.onState({ ...p.at.state, runs_version: 1 });
  await p.wait();
  assert.match(p.line.textContent, /^PLATE: 1 of 5 done\. Clamp the next one/);
  p.at.day = day([hub, { ...plate, done: 5, goes: 0, state: 'done' }], { version: 3 });
  p.at.state.tool = 9;
  p.j.onState({ ...p.at.state, runs_version: 2 });
  await p.wait();
  assert.match(p.line.textContent, /^Next: HUB, 10 minutesLoad itAnother block or zero: set the zero again, T9 stays in/);
  p.at.day = day([{ ...plate, done: 5, goes: 0, state: 'done' }], { version: 4, left: 0 });
  await p.j.load();
  assert.match(p.line.textContent, /^Today\u2019s jobs are all doneToday: 5 of 5 doneThe listEmpty the list$/);
});

test('another page has changed it: it is asked for again, and once', async () => {
  const p = page(day([job('A')], { version: 7 }));
  p.j.onState({ ...p.at.state, jobs_version: 6 });
  await p.wait();
  const asked = () => p.did.filter(([k, u]) => k === 'get' && u === '/api/jobs').length;
  assert.equal(asked(), 1);
  p.j.onState({ ...p.at.state, jobs_version: 7 });          // what this page did itself, or has got already
  assert.equal(asked(), 1);
  p.j.onState({ ...p.at.state, jobs_version: 8 });
  assert.equal(asked(), 2);
  p.j.onState({ ...p.at.state, jobs_version: 8 });
  assert.equal(asked(), 2);
  p.j.onState({ ...p.at.state, jobs_version: 8, runs_version: 1 });          // a run has ended: it may be one of them
  assert.equal(asked(), 3);
});

test('the list: how many, how many are done, first, by a time, up and down', async () => {
  const a = job('A', { many: 5, goes: 5 }), b = job('B', { setup: 'same', put: [], stay: [5], fresh: [], by: timeToday('11:00', NOW), late: 20 }), c = job('C', { side_of: 'A', first: true });
  const p = page(day([a, b, c], { saves: { changes: 2, setups: 0, minutes: 4, late: 0 }, assumed: ['setup', 'next'] }));
  await p.j.load();
  assert.match(p.list.textContent, /^0 of 7 done\. About .*2 tool changes less than in the order you put them in, about 4 minutes\./);
  assert.match(p.row('B').textContent, /The set-up stays, T5 stays in\. 10 minutes\. Wanted by 11:00, 20 minutes late0 of 1/);
  assert.match(p.row('C').textContent, /You want this one first\. Second side of A0 of 1/);
  assert.match(p.list.textContent, /Counted with 15 minutes for a set-up, 2 to clamp the next block, 2 for a tool change\./);
  p.row('B').querySelector('.day-what').click();
  const r = p.row('B');
  assert.match(r.textContent, /Block 4 \u00d7 3 \u00d7 1 in, aluminum, in the vise.*Zero: the left front corner.*Tools: T5 1\/2 end mill/);
  const [many, by] = r.querySelectorAll('input');
  many.type('8');
  many.fire('change');
  by.type('13:30');
  by.fire('change');
  many.type('x');
  many.fire('change');
  assert.equal(many.value, '8');
  many.blur();
  for (const t of ['+', 'This one first', 'Up', 'Down', 'Take it off']) p.press(p.row('B'), t);
  const id = b.id;
  assert.deepEqual(p.posts(), [{ action: 'many', id, many: 8 }, { action: 'by', id, at: timeToday('13:30', NOW) }, { action: 'done', id, by: 1 }, { action: 'first', id, on: true }, { action: 'move', id, before: a.id }, { action: 'move', id, before: null }, { action: 'drop', id }]);
  assert.equal(r.querySelectorAll('button').find((q) => q.textContent === '\u2212').disabled, true);
  assert.deepEqual(p.did.filter(([k]) => k === 'say').length, 1);
});

test('what somebody types stays while the list changes elsewhere', async () => {
  const a = job('A'), p = page(day([a]));
  await p.j.load();
  p.row('A').querySelector('.day-what').click();
  const [many] = p.row('A').querySelectorAll('input');
  many.type('12');
  p.at.day = day([{ ...a, done: 0, many: 2, goes: 2 }, job('B')], { version: 2 });
  await p.j.load();
  assert.equal(p.list.querySelectorAll('input')[0], many);
  many.fire('change');
  many.blur();
  many.fire('blur');
  await p.wait();
  assert.deepEqual(p.posts(), [{ action: 'many', id: a.id, many: 12 }]);
  assert.ok(p.row('B'));
});

test('a job is dragged to its place', async () => {
  const [a, b, c] = ['A', 'B', 'C'].map((n) => job(n)), p = page(day([a, b, c, job('D', { state: 'done' })]));
  await p.j.load();
  const rows = () => p.list.querySelectorAll('.day-row'), place = () => rows().forEach((r, i) => { r.getBoundingClientRect = () => { const k = rows().indexOf(r); return { top: k * 60, height: 60 }; }; void i; });
  place();
  const g = p.row('A').querySelector('.day-grip');
  g.fire('pointerdown', { pointerId: 1, clientY: 30 });
  g.fire('pointermove', { pointerId: 1, clientY: 100 });
  g.fire('pointermove', { pointerId: 1, clientY: 175 });
  assert.deepEqual(rows().map((r) => r.querySelector('b').textContent), ['B', 'C', 'A', 'D']);
  // a list that comes in meanwhile does not take it out of somebody's hand
  p.at.day = day([a, b, c, job('E')], { version: 5 });
  await p.j.load();
  assert.equal(p.row('E'), undefined);
  g.fire('pointerup', { pointerId: 1 });
  await p.wait();
  assert.deepEqual(p.posts(), [{ action: 'move', id: a.id, before: null }]);
  assert.ok(p.row('E'));
  // up again, and let go by the browser: nothing happens
  place();
  const h = p.row('C').querySelector('.day-grip');
  h.fire('pointerdown', { pointerId: 2, clientY: 150 });
  h.fire('pointermove', { pointerId: 2, clientY: 10 });
  h.fire('pointercancel', { pointerId: 2 });
  assert.deepEqual([p.posts().length, rows().slice(0, 3).map((r) => r.querySelector('b').textContent)], [1, ['A', 'B', 'C']]);
});

test('a program that was changed or deleted says so', async () => {
  const p = page(day([job('A', { note: 'It was made again since it was put here' }), job('B', { note: 'It was made for A as that was before: make it again', side_of: 'A' }), job('G', { state: 'gone', note: 'It is not in the list of programs any more', facts: null })]));
  await p.j.load();
  p.press(p.row('A'), 'All right');
  p.press(p.row('B'), 'Load it');
  p.press(p.row('G'), 'Take it off');
  assert.deepEqual(p.did.slice(1), [['/api/jobs', { action: 'seen', id: p.at.day.jobs[0].id }], ['open', 'B.ngc'], ['/api/jobs', { action: 'drop', id: p.at.day.jobs[2].id }]]);
});

test('an order of one\u2019s own can be given back, and emptying the list asks first', async () => {
  const p = page(day([job('A'), job('B')], { hand: true, better: { changes: 2, setups: 0, minutes: 4, late: 0 } }));
  await p.j.load();
  p.press(p.list, 'Take the quickest');
  p.at.yes = false;
  p.press(p.list, 'Empty the list');
  await p.wait();
  assert.deepEqual([p.posts(), p.did.at(-1)], [[{ action: 'quickest' }], ['ask', 'Take all 2 jobs off the list? The programs stay.']]);
  p.at.yes = true;
  p.press(p.list, 'Empty the list');
  await p.wait();
  assert.deepEqual(p.posts().at(-1), { action: 'clear', what: 'all' });
});

test('who only looks sees all of it and changes nothing', async () => {
  const p = page(day([job('A', { ask: true, facts: null }), job('B'), job('G', { state: 'gone', note: 'It is not in the list of programs any more' })], { hand: true, better: { changes: 1, setups: 0, minutes: 2, late: 0 } }));
  p.at.may = false;
  await p.j.load();
  p.row('A').querySelector('.day-what').click();
  assert.deepEqual(p.line.querySelectorAll('button').map((b) => b.textContent), ['The list']);
  assert.deepEqual(p.list.querySelectorAll('button').filter((b) => !b.classList.contains('day-what')).map((b) => b.textContent), []);
  assert.equal(p.list.querySelectorAll('input').length + p.list.querySelectorAll('.day-grip').length, 0);
  await p.wait();
  assert.deepEqual(p.did, [['get', '/api/jobs']]);
});

test('what the list lacks is worked out here, once, and not while something is cut', async () => {
  const a = job('A', { ask: true, facts: null }), z = job('Z', { ask: true, facts: null }), p = page(day([a, z]));
  p.at.reads = { '/api/jobs/program': { ok: true, of: 'A.1', script: '', tools: [], sawn: null, other_side: false, material: '' }, '/api/catalog/preview': { ...program, ok: true } };
  p.at.answer = (body) => { p.at.day = day(p.at.day.jobs.map((j) => (j.id === body.id && body.id === a.id ? { ...j, ask: false, facts: facts([5, 7]) } : j))); return p.at.day; };
  p.at.idle = false;
  await p.j.load();
  await p.wait();
  assert.equal(p.posts().length, 0);
  p.at.idle = true;
  p.j.onState(p.at.state);
  await p.wait();
  assert.deepEqual(p.posts().map((b) => [b.action, b.id, b.of, b.facts.order]), [['facts', a.id, 'A.1', [5, 7, 5]], ['facts', z.id, 'A.1', [5, 7, 5]]]);        // Z's were not taken: it is not tried for ever
  assert.ok(p.did.some(([, u]) => u === '/api/catalog/preview?name=A.ngc'));
});

test('a job that was taken off and put on again is looked at again, and so are two programs that are the same', async () => {
  const a = job('A', { ask: true, facts: null, of: 'x.0' }), b = job('A2', { ask: true, facts: null, of: 'x.0' }), p = page(day([a, b]));
  p.at.reads = { '/api/jobs/program': { ok: true, of: 'x.0', script: '', tools: [], sawn: null, other_side: false, material: '' }, '/api/catalog/preview': { ...program, ok: true } };
  p.at.answer = (body) => { p.at.day = day(p.at.day.jobs.map((j) => (j.id === body.id ? { ...j, ask: false, facts: facts([5]) } : j))); return { ...p.at.day, ok: true }; };
  await p.j.load();
  await p.wait();
  p.at.day = day([job('A', { ask: true, facts: null, of: 'x.0' })], { version: 9 });
  await p.j.load();
  await p.wait();
  assert.deepEqual(p.posts().map((q) => q.id), [a.id, b.id, p.at.day.jobs[0].id]);
});

test('minutes are worked out when it is known how fast the machine is, not before', async () => {
  const a = job('A', { ask: true, facts: null }), speed = {}, p = page(day([a]), { machine: () => speed.now });
  p.at.reads = { '/api/jobs/program': { ok: true, of: a.of, script: '', tools: [] }, '/api/catalog/preview': { ...program, ok: true } };
  p.j.tools();
  await p.j.load();
  await p.wait();
  assert.equal(p.posts().length, 0);
  speed.now = { rapid: 100, accel: 5 };
  p.j.tools();
  await p.wait();
  assert.equal(p.posts()[0].facts.minutes, timeline(program.result.segments, speed.now).total);
  assert.ok(p.posts()[0].facts.minutes > timeline(program.result.segments).total);
});

test('a connection that was gone for a moment is no reason to know nothing of a program for ever', async () => {
  const a = job('A', { ask: true, facts: null }), p = page(day([a]), { get: async (url) => { if (url === '/api/jobs') return structuredClone(p.at.day); if (p.at.gone) throw new Error('gone'); return url.startsWith('/api/jobs/program') ? { ok: true, of: a.of, script: '', tools: [] } : { ...program, ok: true }; } });
  p.at.gone = true;
  await p.j.load();
  await p.wait();
  assert.equal(p.posts().length, 0);
  p.at.gone = false;
  p.at.answer = () => day([{ ...a, ask: false, facts: facts([5]) }]);
  await p.j.load();
  await p.wait();
  assert.equal(p.posts().length, 1);
});

test('what is wrong with the next one is said where it is loaded', async () => {
  const a = job('A', { many: 2, goes: 2 }), b = job('A_B', { side_of: 'A', many: 2, goes: 2, facts: facts([5], { with: { 5: [0.5, 'end mill'] } }) }), p = page(day([b, a], { hand: true }), { others: (was, rows) => (was[5] ? [`T5 was ${was[5][1]}, ${rows.length} looked at`] : []) });
  await p.j.load();
  assert.match(p.line.textContent, /Its first side, A, comes before it and is not cut yet.*T5 was end mill, 1 looked at/);
  assert.match(p.row('A_B').textContent, /T5 was end mill/);
  p.at.day = day([{ ...b, note: 'It was made again since it was put here' }, { ...a, done: 1, goes: 1 }], { hand: true, version: 2 });       // one is there to be turned over
  await p.j.load();
  assert.doesNotMatch(p.line.textContent, /Its first side/);
  assert.match(p.line.textContent, /It was made again since it was put here/);
});

test('the tool that stays in is the one in the spindle, and another one there is asked about', async () => {
  const p = page(day([job('A', { put: [], stay: [7], fresh: [7] })]));
  p.at.state.tool = 5;
  await p.j.load();
  assert.match(p.line.textContent, /put in T7 first/);
  p.j.onState(p.at.state);
  await p.wait();
  const asked = () => p.did.filter(([k]) => k === 'get').length, was = asked();
  p.j.onState({ ...p.at.state });
  assert.equal(asked(), was);
  p.at.state = { ...p.at.state, tool: 7 };
  p.j.onState(p.at.state);
  await p.wait();
  assert.equal(asked(), was + 1);
  assert.match(p.line.textContent, /T7 stays in/);
});

test('one page for the whole day', async () => {
  const p = page(day([job('A'), job('B')]));
  p.j.sheet();
  assert.equal(p.did.length, 0);
  await p.j.load();
  p.j.sheet();
  const [, title, file, html] = p.did.at(-1);
  assert.deepEqual([title, file], ['Get these ready', 'get_these_ready.html']);
  assert.match(html, /2 jobs, about 3 h 20 min left/);
});

test('all that the page looks up is in next.html', () => {
  const read = (f) => fs.readFileSync(fileNamed(f), 'utf8'), html = read('page.html'), ids = [...read('page.js').matchAll(/\$\('((?:day|cat|sheet)[\w-]*)'\)|setText\('(sheet[\w-]*)'/g)].map((m) => m[1] || m[2]);
  assert.ok(ids.includes('day-list') && ids.includes('cat-for-day') && ids.includes('sheet-title'));
  for (const id of new Set(ids)) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /<section class="tab" data-for="jobs" data-day-list hidden>/);
});
