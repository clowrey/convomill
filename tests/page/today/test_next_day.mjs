// Today's jobs by the clock, on the page (page/today/next_day.js, shown by next_jobs.js): the words, the hours as they are typed, the list on a page made of nothing,
// the page to print, and an offer that is taken. What is reckoned: test_day_times.mjs, test_day_batches.mjs.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createJobs, dateOf, onDay, timeToday } from '../../../page/today/next_jobs.js';
import { dayWord, whenWords, doesWords, breaksIn, breaksText, minutesIn, timeText, changerWords, placesNow, offerWords, neededWords, beginBatch } from '../../../page/today/next_day.js';
import { factsOf } from '../../../page/today/jobs_facts.js';
import { createPage } from '../../helpers/fake_page.mjs';

const at = (h, m = 0, d = 23) => new Date(2026, 11, d, h, m).getTime(), HOURS = { from: null, to: null, breaks: [], alone: false, weekend: false, vises: 1, zone: -new Date(at(9)).getTimezoneOffset() }, WORK = { ...HOURS, from: 480, to: 1020, breaks: [[720, 750]] };
let last = 0;
const job = (name, cuts, more = {}, facts = {}) => ({ id: (last += 1), program: `${name}.ngc`, name, many: 1, done: 0, each: 1, plate: false, goes: 1, state: 'to do', running: false, first: false, by: null, minutes: cuts.reduce((n, [, m]) => n + m, 0), setup: 'new', begins: 0, ends: 10, late: 0, put: [cuts[0][0]], stay: [], out: [], over: false, fresh: [], side_of: '', note: '', of: `${name}.1`, ask: false,
  facts: { minutes: 10, cuts, stops: [], can: true, tools: cuts.map(([t]) => [t, 1.2, 0.5, '']), size: [4, 3, 2], guess: false, mm: false, material: 'aluminum', held: 'in the vise', how: 'vise Y', zero: 'the corner', ...facts }, ...more });
const day = (jobs, more = {}) => ({ ok: true, version: 1, jobs, hand: false, saves: { changes: 0, setups: 0, minutes: 0, late: 0 }, better: null, left: 200, unknown: [], places: 0, change: 2, setup: 15, next: 3, load: 2, gone: 0, changer: null, ran: [], assumed: [], sure: true, hours: { ...WORK }, ...more });

test('times and hours, as they are said and typed', () => {
  assert.deepEqual([at(23), at(1, 0, 24), at(9, 0, 28), at(9, 0, 22)].map((t) => dayWord(t, at(9))), ['', 'tomorrow', 'on Monday', 'yesterday']);
  assert.deepEqual([whenWords(at(15, 40), at(9)), whenWords(at(9, 5, 24), at(9))], ['15:40', 'tomorrow at 09:05']);
  assert.deepEqual(['8', '8:05', '08.30', '24:00', 'noon', ''].map(minutesIn), [480, 485, 510, null, null, null]);
  assert.deepEqual([breaksIn('12:00-12:30, 15 - 15:15'), breaksIn(''), breaksIn('12:30-12'), breaksIn('noon')], [[[720, 750], [900, 915]], [], null, null]);
  assert.deepEqual([breaksText([[720, 750], [900, 915]]), timeText(null), timeText(1440)], ['12:00-12:30, 15:00-15:15', '', '00:00']);
  assert.deepEqual([dateOf(at(9) / 1000), onDay(at(9, 30) / 1000, '2026-12-28') * 1000, onDay(1, 'x')], ['2026-12-23', at(9, 30, 28), null]);
  assert.equal(timeToday('10:00', at(9, 0, 28)) * 1000, at(10, 0, 28));
});

test('what somebody does, in few words', () => {
  const does = (...list) => doesWords(list.map(([what, more]) => ({ what, ...more })));
  assert.equal(does(['setup'], ['tool', { tool: 5 }], ['change', { tool: 7 }], ['change', { tool: 5 }], ['clamp'], ['clamp']), 'new set-up, put in T5, 2 tool changes, clamp 2 more');
  assert.equal(does(['zero'], ['load', { n: 3 }], ['change', { tool: 7 }], ['clamp'], ['turn']), 'set the zero again, 3 tools into the changer, change to T7, clamp the next one, turn the part');
  assert.equal(does(['over'], ['stop']), 'clamp it with the other side up, the program waits for you');
  const rows = [9, 10, 11, 13, 14].map((h) => ({ kind: 'there', from: at(h), to: at(h) }));
  assert.deepEqual([neededWords(rows.slice(0, 3), at(9)), neededWords(rows, at(9)), neededWords([], at(9))], ['You are needed now, at 10:00 and at 11:00', 'You are needed now, at 10:00, at 11:00 and 2 times more', '']);
});

test('which tool goes where, and what is offered', () => {
  const a = job('A', [[5, 10]]), b = job('B', [[9, 10]]), d = day([a, b], { places: 3, changer: { in: { 1: 5, 2: 8 }, moves: [[3, 7, 0, a.id], [2, 4, 8, a.id], [1, 9, 5, b.id]] } });
  assert.deepEqual(changerWords(d).map((m) => [m.first, m.text]), [[true, 'Now: T7 into place 3 and T4 into place 2 (T8 comes out)'], [false, 'Before B: T9 into place 1 (T5 comes out)']]);
  assert.deepEqual([placesNow(d), changerWords(day([a]))], [{ 1: 5, 2: 4, 3: 7 }, []]);
  assert.match(changerWords(day([{ ...a, running: true }, b], { changer: d.changer }))[0].text, /^When it has stopped: T7/);
  const offer = { way: 'nest', of: [{ name: 'A', count: 3 }, { name: 'B', count: 4 }], size: [12.25, 8], changes: 5, minutes: 40 };
  assert.deepEqual(offerWords(offer), { text: '3 A and 4 B out of one plate, about 12.3 \u00d7 8 in: 5 tool changes and about 40 minutes less', button: 'Lay them out' });
  assert.match(offerWords({ ...offer, way: 'plate' }, true).text, /^3 A out of one plate, about 311 \u00d7 203 mm/);
  assert.equal(offerWords({ ...offer, way: 'vises', size: null, changes: 1 }).text, 'A in 3 vises at a time: 1 tool change and about 40 minutes less');
});

const seg = (tool, line, x) => ({ tool, type: 'feed', start: [x, 0, 0], end: [x + 10, 0, 0], line, feed_ipm: 10, rpm: 1000 });
test('the minutes of each tool, and where a program waits for somebody', () => {
  const p = { kind: 'ngc', lines: ['G1 X10', 'T7 M6', 'G1 X20', 'N40 M0 (MOVE THE CLAMPS)', 'G1 X30', 'M03 S1'], units: 'inch', tool_changes: [[1, 5], [2, 7]], workpiece: null, result: { segments: [seg(5, 1, 0), seg(7, 3, 10), seg(7, 5, 20)] } };
  const f = factsOf(p, { script: 'setup("top")', tools: [] });
  assert.deepEqual([f.cuts, f.stops, f.can, f.minutes], [[[5, 1], [7, 2]], [[2, 'stop']], true, 3]);
  const whole = factsOf({ ...p, kind: 'dp', lines: [], whole: {}, gcode: '(HOLDING 1 OF 2: TOP UP)\nG1\n(HOLDING 2 OF 2: BOTTOM UP)\nM0\nG1' , result: { segments: [seg(5, 2, 0), seg(5, 5, 10)] } }, { script: 'x' });
  assert.deepEqual([whole.stops, whole.can, whole.cuts], [[[1, 'turn']], false, [[5, 2]]]);
  assert.deepEqual([factsOf(p, {}).can, factsOf(p, { script: '# Several parts out of one plate\n' }).can, factsOf({ units: 'mm', result: { segments: [] } }, {}).cuts], [false, false, []]);
});

// ------------------------------------------------------------------ on the page
function page(first, now = at(9), more = {}) {
  const { document } = createPage('<html><body><div id="day" hidden></div><section id="tab"><div id="list"></div></section></body></html>'), did = [];
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const all = { day: first, idle: true, may: true, now, program: { title: 'X.ngc', result: { segments: [1] } }, state: { tool: 0 } };
  const ctx = { el, now: () => all.now, get: async () => structuredClone(all.day), post: async (url, body) => { did.push([url, body]); return { ...all.day, ok: true, message: '' }; }, say: (t) => did.push(['say', t]), info: () => {}, ask: async () => true, state: () => all.state, program: () => all.program, idle: () => all.idle, may: () => all.may, machine: () => null, mm: () => false,
    toolName: () => 'end mill', open: () => {}, show: () => {}, sheet: (q) => did.push(['sheet', q.html(true)]), changed: () => {}, begin: (q) => did.push(['begin', q.way, q.of.map((j) => j.name)]), placed: (q) => did.push(['placed', q]), inside: () => all.inside || null, ...more };
  const line = document.getElementById('day'), list = document.getElementById('list'), j = createJobs({ line, list }, ctx);
  const find = (box, tag, text) => box.querySelectorAll(tag).find((q) => q.textContent.startsWith(text));
  return { j, line, list, did, all, posts: () => did.filter(([u]) => u === '/api/jobs').map(([, b]) => b), press: (box, text) => { const b = find(box, 'button', text); assert.ok(b, `no button ${text}: ${box.textContent}`); b.click(); }, input: (label) => list.querySelectorAll('input').find((q) => q.getAttribute('aria-label') === label), row: (name) => list.querySelectorAll('.day-row').find((r) => r.querySelector('b').textContent === name), clock: () => list.querySelectorAll('.day-time').map((r) => r.textContent) };
}

test('the day by the clock is one line that opens', async () => {
  const p = page(day([job('A', [[5, 40], [7, 30]], { many: 2, goes: 2 }), job('B', [[7, 200]], { put: [], setup: 'part', by: at(13) / 1000 })]));
  await p.j.load();
  assert.match(p.list.textContent, /^0 of 3 done\. About 6 h 14 min left, until about 15:43/);
  assert.match(p.list.textContent, /You are needed now, at 09:57, at 10:29 and 2 times more/);
  assert.deepEqual(p.clock(), ['09:00\u201309:17A: new set-up, put in T5', '09:17\u201309:57A cuts by itself', '09:57\u201309:59A: change to T7', '09:59\u201310:29A cuts by itself', '10:29\u201310:34A: clamp the next one, change to T5', '10:34\u201311:14A cuts by itself', '11:14\u201311:16A: change to T7', '11:16\u201311:46A cuts by itself', '11:46\u201312:00B: set the zero again', '12:00\u201312:30Break', '12:30\u201315:43B cuts by itself']);
  assert.match(p.row('A').textContent, /^\u2261A09:00 to 11:46\. New set-up, put in T5 first/);
  assert.match(p.row('B').textContent, /11:46 to 15:43\. .*Wanted by 13:00, 2 h 44 min late/);        // by the clock, with the break in it
  assert.match(p.list.textContent, /Lay the tools out as they come: T5, T7/);
  // half an hour later nothing has begun: all of it has moved
  p.all.now = at(9, 30);
  p.j.render();
  assert.match(p.list.textContent, /until about 16:13/);
  // it stays open when it is drawn again
  const d = p.list.querySelectorAll('details')[0];
  d.open = true;
  d.fire('toggle');
  p.all.now = at(9, 31);
  p.j.render();
  assert.equal(p.list.querySelectorAll('details')[0].open, true);
});

test('what goes to the next day, and what has been cut so far', async () => {
  const a = job('A', [[5, 100]], { many: 6, done: 1, goes: 5, setup: 'same', put: [] }), b = job('B', [[7, 30]]);
  const p = page(day([a, b], { ran: [{ id: a.id, start: at(15, 0, 22) / 1000, end: at(16, 0, 22) / 1000, ended: 'finished', cut: 60 }, { id: a.id, start: at(8, 5) / 1000, end: at(9, 40) / 1000, ended: 'finished', cut: 95 }, { id: a.id, start: at(9, 45) / 1000, end: at(9, 50) / 1000, ended: 'stopped', cut: 5 }] }), at(10));
  await p.j.load();
  assert.match(p.list.textContent, /Not finished today: A \(2 of 6\) and B\. They go on tomorrow at 08:00\./);
  assert.deepEqual(p.clock().slice(0, 2), ['08:05\u201309:40A', '09:45\u201309:50A, stopped']);
  assert.match(p.clock().at(-1), /^17:00End of work, until tomorrow at 08:00$/);
  assert.match(p.list.textContent, /until tomorrow at about [0-9][0-9]:[0-9][0-9]/);
  // with the machine that goes on by itself it says what that brings, and only as an offer
  assert.match(p.list.textContent, /If the machine may cut while nobody is there \(A\), all is done tomorrow at \d\d:\d\d, .* sooner/);
});

test('while it cuts: when somebody is needed next', async () => {
  const p = page(day([job('A', [[5, 40], [7, 30]], { many: 2, goes: 2, running: true, setup: 'same', put: [] }), job('B', [[7, 20]])], { gone: 10 }));
  p.all.program = { title: 'A.ngc', result: { segments: [1] } };
  p.all.idle = false;
  await p.j.load();
  assert.match(p.line.textContent, /You are needed next at about 09:30: change to T7/);
  assert.match(p.row('A').textContent, /Running now, until about 11:19\./);
});

test('the hours are said once, and a part of them is not sent', async () => {
  const p = page(day([job('A', [[5, 10]])], { hours: { ...HOURS } }));
  await p.j.load();
  assert.match(p.list.textContent, /Your hours: no end/);
  const put = (label, v) => { const q = p.input(label); q.type(v); q.fire('change'); q.blur(); };
  put('Work begins', '08:00');
  assert.equal(p.posts().length, 0);
  put('Work ends', '16:30');
  assert.deepEqual(p.posts(), [{ action: 'hours', ...HOURS, from: 480, to: 990 }]);
  put('Breaks', 'noon');
  put('Vises alike on the table', '0');
  assert.deepEqual(p.did.filter(([k]) => k === 'say').length, 2);
  put('Breaks', '12:00-12:30');
  put('Vises alike on the table', '2');
  const tick = p.list.querySelectorAll('input').find((q) => q.getAttribute('type') === 'checkbox');
  tick.checked = true;
  tick.fire('change');
  assert.deepEqual(p.posts().slice(1).map(({ breaks, vises, alone }) => [breaks, vises, alone]), [[[[720, 750]], 1, false], [[], 2, false], [[], 1, true]]);
  // the clock was put forward since: said again, once
  const q = page(day([job('A', [[5, 10]])], { hours: { ...WORK, zone: WORK.zone + 60 } }));
  await q.j.load();
  await q.j.load();
  assert.deepEqual(q.posts(), [{ action: 'hours', ...WORK }]);
});

test('wanted by another day', async () => {
  const p = page(day([job('A', [[5, 10]], { by: at(11) / 1000 })]));
  await p.j.load();
  p.row('A').querySelector('.day-what').click();
  const q = p.input('On');
  assert.equal(q.value, '2026-12-23');
  q.type('2026-12-28');
  q.fire('change');
  assert.deepEqual(p.posts().at(-1), { action: 'by', id: p.all.day.jobs[0].id, at: at(11, 0, 28) / 1000 });
});

test('offers and the changer are a press away, and nobody who only looks can press', async () => {
  const a = job('A', [[5, 4], [7, 4], [9, 2]], { many: 6, goes: 6 }), d = day([a], { hours: { ...WORK, vises: 2 } });
  const p = page(d);
  await p.j.load();
  assert.match(p.list.textContent, /A in 2 vises at a time: 9 tool changes and about 11 minutes less\. Set it up/);
  assert.deepEqual(p.did, []);
  p.press(p.list, 'Set it up');
  assert.deepEqual(p.did, [['begin', 'vises', ['A']]]);
  const c = page(day([job('A', [[5, 10]])], { places: 2, changer: { in: { 1: 7 }, moves: [] } }));
  c.all.day.changer.moves.push([2, 5, 0, c.all.day.jobs[0].id]);
  await c.j.load();
  assert.match(c.list.textContent, /Into the changerNow: T5 into place 2\. They are in/);
  c.press(c.list, 'They are in');
  assert.deepEqual(c.did, [['placed', { 1: 7, 2: 5 }]]);
  for (const q of [page(d), page(c.all.day)]) {
    q.all.may = false;
    await q.j.load();
    assert.deepEqual([q.list.querySelectorAll('button').filter((b) => !b.classList.contains('day-what')).length, q.list.querySelectorAll('input').length], [0, 0]);
    assert.ok(q.clock().length);
  }
});

test('a plate that is open is put in the place of what it cuts', async () => {
  const a = job('A', [[5, 10]], { many: 3, goes: 3 }), p = page(day([a, job('B', [[5, 10]])]));
  p.all.program = { title: 'PLATE.ngc', result: { segments: [1] } };
  p.all.inside = [{ name: 'A', count: 2 }, { name: 'B', count: 1 }];
  await p.j.load();
  p.press(p.line, 'Put PLATE on the list for 2 A and 1 B');
  assert.deepEqual(p.posts(), [{ action: 'instead', name: 'PLATE.ngc', of: [[a.id, 2], [last, 1]] }]);
  assert.ok(!/Add PLATE/.test(p.line.textContent));
});

test('the page to print has the clock and the places of the changer', async () => {
  const p = page(day([job('<A>', [[5, 10]])], { places: 2 }));
  p.all.day.changer = { in: {}, moves: [[1, 5, 0, p.all.day.jobs[0].id]] };
  await p.j.load();
  p.j.sheet();
  const [, html] = p.did.at(-1);
  assert.match(html, /<h2>Into the changer<\/h2>\n<p><span class="box"><\/span>Now: T5 into place 1<\/p>/);
  assert.match(html, /<h2>By the clock<\/h2>[^]*09:00\u201309:27<\/td><td>&lt;A&gt;: new set-up, 1 tool into the changer<\/td>/);
  assert.ok(!html.includes('<A>'));
});

test('an offer that is taken opens the plate or the program, and makes nothing', async () => {
  const did = [], o = { program: () => o.now, now: { title: 'X.ngc' }, wait: async () => { o.copies.ready = o.now.title === 'A.ngc'; }, say: (t) => did.push(['say', t]), open: async (f) => { did.push(['open', f]); o.now = { title: f }; }, copies: { ready: true, want: (n, way) => did.push(['want', n, way]) },
    get: async (url) => (url.endsWith('B.ngc') ? { ok: false, message: 'B is gone' } : { ok: true, file: { first: 'A.ngc' } }), partIn: (file, name) => ({ name, script: 'x' }), nest: { start: async (list) => did.push(['start', await list]) } };
  assert.equal(await beginBatch({ way: 'vises', of: [{ name: 'A', program: 'A.ngc', count: 2 }] }, { ...o, program: () => o.now }), true);
  assert.deepEqual(did, [['open', 'A.ngc'], ['want', 2, 'zeros']]);
  await beginBatch({ way: 'plate', of: [{ name: 'A', program: 'A.ngc', count: 4 }] }, o);
  assert.deepEqual(did.slice(2), [['want', 4, 'plate']]);                                    // it is open already
  await beginBatch({ way: 'nest', of: [{ name: 'A', program: 'A.ngc', count: 3 }, { name: 'B', program: 'B.ngc', count: 1 }] }, o);
  assert.deepEqual(did.at(-1), ['start', [{ name: 'A.ngc', script: 'x', count: 3 }, { wrong: 'B is gone' }]]);
  // somebody keeps what is open
  assert.equal(await beginBatch({ way: 'plate', of: [{ name: 'C', program: 'C.ngc', count: 4 }] }, { ...o, open: async () => {} }), false);
  assert.equal(did.filter(([k]) => k === 'want').length, 2);
});

test('the page gives all that this asks for', () => {
  const read = (f) => fs.readFileSync(fileNamed(f), 'utf8'), js = read('page.js');
  for (const k of ['fits: (size)', 'inside: () => nest.inside', 'placed: (at)', 'begin: (q) => beginBatch(q']) assert.ok(js.includes(k), k);
  assert.match(read('next_copies.js'), /get ready\(\)/);
  assert.match(read('next_nest.js'), /get inside\(\)/);
});
