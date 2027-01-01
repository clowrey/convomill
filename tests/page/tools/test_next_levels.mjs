// Which tools are at hand (planner/tools/tool_levels.js, page/tools/next_levels.js): what the planner is told, the Tools page with ten thousand tools, the changer's
// places, "Tools for this job" and "Load these tools", on a page made of nothing and with a stand-in for the planner and the service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { levelsIn, placeOf, freeNumbers, libraryOf, libraryTools, withLibrary, keepLibrary, nameOnly, cleanJob, jobHere, madeWith, madeList, jobNow, loadNow, loadWords, whyWords, NO_NUMBER } from '../../../planner/tools/tool_levels.js';
import { createToolList, createPlaces, createJob, loadStep, shelfOf, suggest, meant, ROWS } from '../../../page/tools/next_levels.js';
import { createPage } from '../../helpers/fake_page.mjs';

const tool = (n, diameter, comment) => ({ tool: n, diameter, comment }), SHOP = [tool(1, 0.5, '1/2 end mill, 3 flute'), tool(2, 0.25, '1/4 end mill'), tool(3, 0.201, '0.201 drill'), tool(5, 0.375, '3/8 end mill'), tool(7, 0.25, '1/4-20 tap'), tool(45, 0.5, '[BALL] 1/2 ball end mill')];
const says = (more = {}) => ({ units: 'inch', tools: SHOP, out: [], levels: null, places: { count: 0, in: {} }, library: { count: 0, rev: 0 }, machine: { change: 2 }, version: 1, ...more });
const LIB = { rev: 9, units: 'inch', tools: [['L1', 0.3125, '5/16 end mill, carbide'], ['L2', 0.257, 'F drill'], ['L12', 0.5, '1/2 end mill, long']] };
const name = (n) => `T${n}`, wait = () => new Promise((ok) => { setTimeout(ok, 3); });

test('the level of a tool', () => {
  const of = (t) => [1, 2, 3].map(levelsIn(t));
  assert.deepEqual(of(says()), ['here', 'here', 'here']);
  assert.deepEqual(of({ tools: SHOP }), ['here', 'here', 'here']);                        // a service from before
  assert.deepEqual(of(says({ levels: { here: [1], reserve: [2] } })), ['here', 'reserve', 'rest']);
  assert.deepEqual(of(says({ levels: { here: [], reserve: [2] } })), ['here', 'reserve', 'here']);       // no short list: only what is in reserve is far
  const t = says({ levels: { here: [1], reserve: [2] }, places: { count: 4, in: { 3: 2 } } });
  assert.deepEqual([of(t), placeOf(t, 2), placeOf(t, 1)], [['here', 'here', 'rest'], 3, 0]);           // it is in the changer just now
  assert.deepEqual(of(says({ places: { count: 4, in: { 3: 2 } } })), ['here', 'here', 'here']);        // what was loaded once is no short list
  assert.deepEqual(freeNumbers(says({ out: [5] }), 5), [4, 6, 8, 9, 10]);
});

test('the library is asked for once, and again when it is another one', async () => {
  const asked = [], get = async (url) => { asked.push(url); if (url.endsWith('=8')) throw new Error('gone'); return { ...LIB, rev: Number(url.split('=')[1]) }; }, of = (rev, count = 3) => libraryOf(says({ library: { count, rev } }), get);
  assert.equal(await of(3, 0), null);
  const [a, b] = await Promise.all([of(9), of(9)]);
  assert.equal(a, b);
  assert.equal(await of(9), a);
  assert.notEqual(await of(10), a);
  await assert.rejects(of(8));
  await assert.rejects(of(8));                      // (it is tried again)
  // all of it was taken: whoever knows a tool by its id wants to hear which number it is now
  assert.equal((await libraryOf(says({ library: { count: 0, rev: 11 } }), get, true)).rev, 11);
  assert.equal(await libraryOf(says(), get, true), null);
  assert.deepEqual(asked, [9, 10, 8, 8, 11].map((n) => `/api/tools/library?rev=${n}`));
  const mm = libraryTools({ rev: 1, units: 'mm', tools: [['L4', 12.7, '[BULL R1.27] 12.7 mm end mill with 1.27 corner radius']] }, 'carbide')[0];
  assert.deepEqual([mm.tool, mm.lib, +mm.diameter.toFixed(6), +mm.profile.corner_radius.toFixed(6), mm.profile.shape, mm.level, mm.edge], [NO_NUMBER + 4, 'L4', 0.5, 0.05, 'bull', 'rest', 'carbide']);
});

test('what the planner gets, and a number that is none never gets into a program', () => {
  const got = [], planner = (answer) => (_part, o) => { got.push(o); return answer(o); }, o = { tools: SHOP, free: [4, 6], library: { ...LIB, edge: '' }, job: { first: ['L2'], only: false } };
  const made = withLibrary(planner((q) => ({ ok: true, tools: [1, 4], take: [{ lib: 'L2', tool: 4 }], n: q.tools.length })))({}, o);
  assert.deepEqual([made.n, got[0].tools.at(-1).tool, 'library' in got[0], got[0].free, got[0].job], [9, 10012, false, [4, 6], o.job]);
  // only its name, once the worker has got it
  assert.equal(withLibrary(planner((q) => ({ n: q.tools.length })))({}, { ...o, library: nameOnly(o.library) }).n, 9);
  assert.equal(withLibrary(planner((q) => ({ n: q.tools.length })))({}, { ...o, library: { rev: 77, units: 'inch', edge: '' } }).n, 6);
  // a planner that knows nothing of it: once more without
  got.length = 0;
  const old = withLibrary(planner((q) => ({ ok: true, tools: [q.tools.at(-1).tool] })))({}, o);
  assert.deepEqual([old.tools, got.length], [[45], 2]);
  // no number is free: no such tools. And without a library all is as it was
  assert.equal(withLibrary(planner((q) => ({ n: q.tools.length })))({}, { ...o, free: [] }).n, 6);
  assert.equal(withLibrary(planner((q) => ({ n: q.tools.length })))({}, { tools: SHOP }).n, 6);
  assert.deepEqual(withLibrary((_p, q) => q)({}), {});
  keepLibrary({ ...LIB, edge: '' });
});

test('a tool of the library is named for the job, and no library can be used: that is said, and not passed over', () => {
  const o = { tools: SHOP, free: [4], library: { ...LIB, edge: '' } }, got = [], planner = (_p, q) => { got.push(q); return { ok: true, tools: [q.tools.at(-1).tool], warnings: ['a'] }; }, make = (more) => withLibrary(planner)({}, { ...o, ...more });
  // a planner that knows nothing of it
  let r = make({ job: { first: ['L2', 5], only: true } });
  assert.deepEqual([r.ok, got.at(-1).job, r.warnings], [true, { first: [5], only: true }, ['a', 'A tool of the library, named under Tools for this job, was not used: it has no number yet. The star on the Tools page gives it one']]);
  r = make({ job: { first: ['L2'], only: false } });
  assert.deepEqual([r.ok, got.at(-1).job, r.warnings.length], [true, undefined, 2]);
  // nothing but these, and none of them is left: no program out of all the others
  got.length = 0;
  r = make({ job: { first: ['L2'], only: true }, free: [] });
  assert.deepEqual([r.ok, r.errors, r.tools, got.length], [false, ["A tool of the library, named under Tools for this job, was not used: the tool table is full, so it can get no number. Delete tools there that you don't use"], [], 0]);
  // what has a number is no matter of the library
  assert.deepEqual([make({ job: { first: [5], only: true }, free: [] }).warnings, got.at(-1).job], [['a'], { first: [5], only: true }]);
});

test('what is kept with a program', () => {
  const made = { tools: [1, 4], take: [{ lib: 'L2', tool: 4, more: 1 }], load: [{ tool: 1, level: 'here' }, { tool: 4, lib: 'L2', level: 'rest', why: 'w' }], places: { needs: 3, has: 2 }, list: { cuts: [{ key: 'a', tool: 1, choices: [1, 2, 10012] }, { key: 'b' }], holes: [] } };
  assert.deepEqual(madeWith(made, SHOP, LIB), { with: { 1: [0.5, '1/2 end mill, 3 flute'], 4: [0.257, 'F drill'] }, take: [{ lib: 'L2', tool: 4 }] });
  assert.deepEqual(madeWith({ tools: [1] }, SHOP), { with: { 1: [0.5, '1/2 end mill, 3 flute'] } });
  assert.deepEqual(madeList(made), { cuts: [{ key: 'a', tool: 1, choices: [1, 2] }, { key: 'b' }], holes: [], load: made.load, places: made.places });
  const plain = { list: { cuts: [], holes: [] } };
  assert.deepEqual([madeList(plain), madeList({})], [plain.list, undefined]);             // a planner that says nothing of loading
});

test('the tools named for a job', () => {
  assert.deepEqual(cleanJob({ first: [5, 'L2', 5, 0, 'x', 1.5, 2000, null], only: true }), { first: [5, 'L2'], only: true });
  assert.deepEqual([null, undefined, {}, { first: [] , only: true }, { first: 'x' }].map(cleanJob), [null, null, null, null, null]);
  assert.deepEqual(jobHere({ first: [5, 77, 'L2'], only: true }, new Set([5, 'L2'])), { first: [5, 'L2'], only: true });
  assert.equal(jobHere(null, new Set()), null);
  // somebody else has given one of them a number since it was named
  assert.deepEqual([jobNow({ first: ['L2', 5, 'L1'], only: true }, { L2: 5, L1: 8 }), jobNow({ first: ['L2'] }), jobNow(null, { L2: 5 })], [{ first: [5, 8], only: true }, { first: ['L2'], only: false }, null]);
  // none of them is here: that isn't passed over
  assert.throws(() => jobHere({ first: [77], only: false }, new Set([5])), /^Error: T77, chosen under Tools for this job, is not in the shop any more$/);
});

test('what to load, by where the tools are now', () => {
  const load = [{ tool: 2, level: 'here' }, { tool: 5, level: 'rest', why: 'Nothing on the short list makes the 3/8 slot' }, { tool: 7, level: 'reserve', why: 'T7 from the reserve saves 6 minutes, and takes 5 to fetch' }, { tool: 5, level: 'rest' }], levels = { here: [1, 2], reserve: [7] };
  const words = (t) => loadWords(loadNow(load, t), name);
  assert.deepEqual([loadNow(null, says()), loadWords(null, name), whyWords(null, says(), name)], [null, [], []]);
  assert.deepEqual([words(says()), whyWords(load, says(), name)], [[], []]);                     // no lists: nothing to say
  assert.deepEqual(words(says({ levels })), ['T5, from the long list', 'T7, from the reserve']);
  assert.deepEqual(whyWords(load, says({ levels }), name), [load[1].why, load[2].why]);
  // it was at hand when the program was made, and isn't any more
  assert.deepEqual(whyWords(load, says({ levels: { here: [5, 7], reserve: [2] } }), name), ['T2 is in reserve']);
  // a changer with four places: the empty one first, then one whose tool is neither used here nor on the short list, then one that is only not used here
  const t = says({ levels, places: { count: 4, in: { 1: 1, 2: 2, 3: 45 } } });
  assert.deepEqual(words(t), ['T5: into place 4, from the long list', 'T7: into place 3, where T45 can come out, from the reserve']);
  assert.deepEqual(loadNow(load, t).in, { 1: 1, 2: 2, 3: 7, 4: 5 });
  assert.deepEqual(words({ ...t, places: { count: 4, in: { 1: 1, 2: 2, 3: 7, 4: 5 } } }), []);
  assert.deepEqual(words(says({ levels, places: { count: 2, in: { 1: 1, 2: 2 } } })), ['T5: into place 1, where T1 can come out, from the long list', 'T7: no place is left, so it goes in by hand at its change']);
});

test('the step under Get ready', async () => {
  const load = [{ tool: 2, level: 'here' }, { tool: 7, level: 'reserve' }], sent = [];
  let ticked = '', ok = true;
  const step = (tools) => loadStep({ load, tools, name, ticked, tick: (w) => { ticked = w; }, send: async (b) => { sent.push(b); return ok; } });
  assert.deepEqual(step(says()), []);
  assert.deepEqual(loadStep({ load: null, tools: says({ levels: { here: [1], reserve: [] } }), name }), []);
  // by hand: it is only ticked
  const far = says({ levels: { here: [2], reserve: [7] } });
  let [s] = step(far);
  assert.deepEqual([s.name, s.done, s.tell, s.act[0]], ['Load these tools', false, 'T7, from the reserve', 'They are here']);
  await s.act[1]();
  assert.deepEqual([step(far)[0].done, sent], [true, []]);
  // with a changer the service is told what is in which place, and that it is no new short list
  const t = says({ levels: { here: [2], reserve: [7] }, places: { count: 2, in: { 1: 2 } } });
  [s] = step(t);
  assert.deepEqual([s.done, s.tell, s.act[0]], [false, 'T7: into place 2, from the reserve', 'They are in']);
  ok = false;
  await s.act[1]();
  assert.equal(step(t)[0].done, false);             // it was not kept
  ok = true;
  await s.act[1]();
  assert.deepEqual(sent.at(-1), { action: 'places', in: { 1: 2, 2: 7 }, loaded: true });
  assert.deepEqual(step({ ...t, places: { count: 2, in: { 1: 2, 2: 7 } } }), []);
  // one of them has to go in by hand: that is ticked with it
  const small = says({ places: { count: 1, in: {} } });
  await step(small)[0].act[1]();
  const after = step({ ...small, places: { count: 1, in: { 1: 2 } } })[0];
  assert.deepEqual([after.tell, after.done], ['T7: no place is left, so it goes in by hand at its change', true]);
});

/** a page with the list, the shop's settings and the job box; the service keeps what it is told */
function page(t, lib = null) {
  const { document } = createPage(`<html><body><input id="find"><div id="kinds"></div><span id="info"></span><button id="all"></button><button id="none"></button><div id="list"></div><label id="holds"><input> tools</label><div id="fetch"><input><input></div><div id="clamp"><input><input></div><details id="places"><summary><span id="says"></span></summary><div id="into"></div></details><div id="job"></div></body></html>`);
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, $ = (id) => document.getElementById(id), s = { t, lib, sent: [], said: [], yes: true };
  const nameOf = (q) => String(q.comment).replace(/\[[^\]]*\]/g, '').split(',')[0].trim();
  const send = async (b) => {
    s.sent.push(b);
    const l = { here: [], reserve: [], ...(s.t.levels || {}) };
    if (b.action === 'level') { for (const k of ['here', 'reserve']) l[k] = l[k].filter((n) => !b.tools.includes(n)); if (b.level !== 'rest') l[b.level] = [...l[b.level], ...b.tools].sort((x, y) => x - y); s.t = { ...s.t, levels: l.here.length || l.reserve.length ? l : null }; }
    if (b.action === 'places') s.t = { ...s.t, places: { count: b.count ?? s.t.places.count, in: b.in || s.t.places.in } };
    if (b.action === 'fetch') s.t = { ...s.t, machine: { ...s.t.machine, fetch: { reserve: 5, rest: 20, ...(s.t.machine.fetch || {}), ...Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'action')) } } };
    if (b.action === 'clamp') s.t = { ...s.t, machine: { ...s.t.machine, clamp: { again: 10, loose: 10, ...(s.t.machine.clamp || {}), ...Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'action')) } } };
    s.list.draw();
    s.places.draw();
    return true;
  };
  s.list = createToolList({ find: $('find'), kinds: $('kinds'), info: $('info'), list: $('list'), all: $('all'), none: $('none') }, { el, tools: () => s.t, books: () => shelfOf(s.lib), name: nameOf, made: (q) => /carbide/.test(q.comment), send, have: (...a) => s.sent.push(a), ask: async (q) => { s.said.push(q); return s.yes; }, open: (n) => { s.open = s.open === n ? null : n; s.list.draw(); }, form: (q) => (s.open === q.tool ? el('form', '', 'its form') : null), wear: () => [] });
  s.places = createPlaces({ holds: $('holds'), fetch: $('fetch'), clamp: $('clamp'), places: $('places'), says: $('says'), into: $('into') }, { el, tools: () => s.t, send, say: (x) => s.said.push(x), name: (n) => nameOf(s.t.tools.find((q) => q.tool === n) || { comment: '' }) });
  const rows = () => $('list').children.filter((q) => q.classList.contains('row')).map((q) => q.querySelector('b').textContent), press = (n, cls) => $('list').children.find((q) => q.classList.contains('row') && q.querySelector('b').textContent === n).querySelector(`.${cls}`).click();
  return Object.assign(s, { $, el, rows, press, nameOf, document, find: (text) => { $('find').value = text; s.list.draw(); }, chip: (text) => $('kinds').children.find((q) => q.textContent.startsWith(text) && !q.hidden) });
}

test('the Tools page: the short list first and in full, one press on and off, one more for the reserve', async () => {
  const s = page(says());
  s.list.draw();
  s.places.draw();
  assert.deepEqual([s.rows(), s.$('info').textContent, s.$('list').querySelectorAll('.res').length], [['T1', 'T2', 'T3', 'T5', 'T7', 'T45'], '6 of 6 are in the shop', 0]);
  assert.deepEqual([s.$('holds').hidden, s.$('fetch').hidden, s.$('places').hidden], [true, true, true]);            // nothing of it before it is wanted
  s.press('T5', 'star');
  await wait();
  assert.deepEqual(s.sent, [{ action: 'level', tools: [5], level: 'here' }]);
  // the others are behind the search now
  assert.deepEqual([s.rows(), s.$('list').textContent.includes('5 other tools: find one above, or pick a kind'), s.$('none').hidden, s.$('fetch').hidden], [['T5'], true, true, false]);
  s.find('end mill 1/');
  assert.deepEqual([s.rows(), s.$('list').children[0].textContent, s.$('none').hidden, s.list.asked()], [['T1', 'T2', 'T45'], 'Short list: T5', false, [1, 2, 45]]);
  s.press('T2', 'res');
  s.press('T1', 'star');
  await wait();
  assert.deepEqual([s.t.levels, s.rows()], [{ here: [1, 5], reserve: [2] }, ['T1', 'T2', 'T45']]);
  s.find('');
  assert.deepEqual(s.rows(), ['T1', 'T5']);
  s.chip('Reserve').click();
  assert.deepEqual(s.rows(), ['T2']);
  s.press('T2', 'res');                             // and back
  await wait();
  assert.deepEqual([s.t.levels, s.list.kind, s.rows()], [{ here: [1, 5], reserve: [] }, '', ['T1', 'T5']]);         // (nothing is in reserve any more)
  s.press('T1', 'star');
  s.press('T5', 'star');
  await wait();
  assert.deepEqual([s.t.levels, s.rows().length], [null, 6]);
  s.$('list').children[0].querySelectorAll('button')[0].click();
  assert.match(s.$('list').textContent, /its form/);
});

test('tools of the library in the list', async () => {
  const s = page(says({ library: { count: 3, rev: 9 } }), LIB);
  s.find('1/2 end');
  assert.deepEqual([s.rows(), s.$('info').textContent, s.list.asked()], [['T1', 'T45', '\u2013'], '6 of 6 are in the shop, 3 more in the library', [1, 45]]);
  s.press('\u2013', 'star');
  await wait();
  assert.deepEqual(s.sent.pop(), { action: 'level', tools: ['L12'], level: 'here' });
  s.t = says({ library: { count: 3, rev: 9 } });
  s.find('');
  s.chip('Library').click();
  assert.deepEqual([s.rows().length, s.$('all').hidden, s.$('none').hidden], [3, true, true]);
  s.$('list').querySelectorAll('.row')[0].querySelectorAll('button')[0].click();
  s.$('list').querySelectorAll('button').find((b) => b.textContent === 'Take it out of the library').click();
  await wait();
  assert.deepEqual(s.sent.pop(), { action: 'library', drop: ['L1'] });
  s.$('list').querySelectorAll('button').find((b) => b.textContent === 'Empty the library').click();
  await wait();
  assert.deepEqual([s.said, s.sent.pop().drop], [['Take 3 tools out of the library? The tool table stays as it is'], ['L1', 'L2', 'L12']]);
});

test('ten thousand tools: drawn and searched at once, and never more than some hundred rows', () => {
  const kinds = ['end mill, 3 flute, carbide', 'ball end mill, 2 flute', 'drill', 'reamer', '90-deg chamfer mill', '#10-32 tap'], many = [...Array(10000).keys()].map((i) => [`L${i + 1}`, +(0.01 + i / 8000).toFixed(4), `${(0.01 + i / 8000).toFixed(4)} ${kinds[i % 6]}, 1.25 loc, 0.5 shank`]);
  const here = [...Array(400).keys()].map((i) => i + 1), t = says({ tools: [...Array(990).keys()].map((i) => tool(i + 1, 0.1 + i / 1000, `${(0.1 + i / 1000).toFixed(3)} end mill`)), levels: { here, reserve: [900] }, library: { count: many.length, rev: 9 } }), s = page(t, { rev: 9, units: 'inch', tools: many });
  const took = (f) => { const at = performance.now(); f(); return performance.now() - at; }, first = took(() => s.list.draw());
  assert.equal(s.rows().length, 400);               // the short list is not cut short
  const times = ['0', '0.5', '0.51', 'drill', 'end mill 1.2', 'nothing like it', 't45', ''].map((w) => took(() => s.find(w)));
  s.find('mill');
  assert.equal(s.rows().length, ROWS);
  assert.match(s.$('list').children.at(-1).textContent, /^and \d{4} more: type what you look for, or pick a kind above$/);
  assert.equal(s.$('list').children[0].querySelectorAll('button').length, 400);
  s.find('0.5101 tap');
  assert.deepEqual(s.rows(), ['\u2013']);
  console.log(`10,990 tools: ${first.toFixed(0)} ms for the first drawing with 400 on the short list, ${Math.max(...times).toFixed(0)} ms at most for a search (on a page made of nothing: a browser lays its rows out besides)`);
  assert.ok(first < 1500 && Math.max(...times) < 700, `${first} ${times}`);
});

test('the changer: what is in which place, typed in', async () => {
  const s = page(says({ machine: { change: 0.15 } }));
  s.places.draw();
  const type = async (q, text) => { q.focus(); q.value = text; q.fire('change'); q.blur(); await wait(); }, cells = () => s.$('into').querySelectorAll('input');
  assert.deepEqual([s.$('holds').hidden, s.$('places').hidden], [false, true]);
  await type(s.$('holds').querySelector('input'), 'x');
  assert.match(s.said.pop(), /type a number, such as 21/);
  await type(s.$('holds').querySelector('input'), '4');
  assert.deepEqual([s.sent.pop(), cells().length, s.$('places').hidden, s.places.words()], [{ action: 'places', count: 4 }, 4, false, ['4 places', 'fetching 5 or 20 min']]);
  await type(cells()[0], 't5');
  await type(cells()[2], '1');
  assert.deepEqual([s.t.places.in, cells().map((c) => c.value), s.$('into').children[0].textContent], [{ 1: 5, 3: 1 }, ['T5', '', 'T1', ''], '13/8 end mill']);
  assert.equal(s.$('says').textContent, '2 of 4 places filled');
  await type(cells()[3], 'T5');                     // it has moved
  assert.deepEqual(s.t.places.in, { 3: 1, 4: 5 });
  await type(cells()[2], '');
  assert.deepEqual(s.t.places.in, { 4: 5 });
  const n = s.sent.length;
  await type(cells()[1], '77');
  await type(cells()[1], 'mill');
  assert.deepEqual([s.sent.length, s.said.splice(0), cells()[1].classList.contains('bad')], [n, ['T77 is not in the tool table', 'Type the number of the tool, such as T5'], true]);
  s.t = { ...s.t, levels: { here: [1, 5], reserve: [] } };
  s.places.draw();
  assert.equal(s.$('says').textContent, '1 of 4 places filled, 1 of the short list is in none');
  const [a, b] = s.$('fetch').querySelectorAll('input');
  assert.deepEqual([a.value, b.value], ['5', '20']);
  await type(b, '12,5');
  await type(a, '-1');
  assert.deepEqual([s.sent.at(-1), s.said.pop()], [{ action: 'fetch', rest: 12.5 }, 'How long fetching a tool takes: type minutes, such as 5']);
});

test('what one more clamping counts for', async () => {
  const s = page({ tools: SHOP, levels: null, places: { count: 0, in: {} }, machine: { change: 2 } }), [a, b] = s.$('clamp').querySelectorAll('input'), type = async (q, text) => { q.value = text; await q.onchange(); };
  s.places.draw();
  assert.deepEqual([a.value, b.value, s.places.words()], ['10', '10', []]);           // the usual ones stand there, and nothing is said of them
  await type(a, '25');
  await type(b, '2,5');
  assert.deepEqual([s.sent.slice(-2), s.places.words()], [[{ action: 'clamp', again: 25 }, { action: 'clamp', loose: 2.5 }], ['a clamping counts as 25 min']]);
  const n = s.sent.length;
  await type(a, 'often');
  assert.deepEqual([s.sent.length, s.said.pop()], [n, 'What one more clamping counts as: type minutes, such as 10']);
  await type(a, '');
  assert.deepEqual([s.sent.at(-1), a.value, s.places.words()], [{ action: 'clamp', again: 10 }, '10', []]);          // emptied: the usual one again
});

test('what is meant by what is typed', () => {
  const of = (text, level = levelsIn(says())) => suggest(SHOP, shelfOf(LIB), text, level).map((t) => t.lib || t.tool);
  assert.deepEqual([of('5'), of('T5'), of('t45'), of('1/2 end mill'), of(''), of('zz')], [[5, 1, 2, 7, 45, 'L1', 'L2', 'L12'], [5], [45], [1, 45, 'L12'], [], []]);
  assert.deepEqual(of('1/2 end', levelsIn(says({ levels: { here: [45], reserve: [] } }))), [45, 1, 'L12']);
});

test('the size that is typed is the size that is taken', () => {
  const some = [tool(10, 0.6875, '11/16 end mill, carbide'), tool(24, 0.201, '[DRILL 118] #7 drill (1/4-20 tap drill)'), tool(26, 0.25, '1/4-20 tap'), tool(103, 0.0625, '1/16 end mill, 2 flute'), tool(136, 0.0591, '1.5 mm end mill'), tool(145, 0.2362, '6 mm end mill'), tool(118, 1.25, '1 1/4 end mill'), tool(222, 0.25, '[CHAMFER 90] 1/4 90-deg spot drill'), tool(319, 0.25, '[DRILL 118] 1/4 drill'), tool(320, 0.257, '[DRILL 118] F drill')];
  const level = levelsIn(says()), first = (text, tools = some) => { const t = meant(suggest(tools, [], text, level), text); return t && t.tool; };
  assert.deepEqual(['1/16 end mill', '1/4 drill', '1/4-20 tap', '6 mm end mill', '6mm end mill', '1 1/4 end mill', '1/16" endmill', '1/16 inch end mill', '.25 drill', '#7 drill', 'end mill', 't24', '24'].map((q) => first(q)), [103, 319, 26, 145, 145, 118, 103, 103, 222, 24, 10, 24, 24]);
  // there is none of that size: Enter takes nothing, the others are still shown
  const none = some.filter((t) => t.tool !== 103);
  assert.deepEqual([first('1/16 end mill', none), first('1/16', none), suggest(none, [], '1/16 end mill', level).map((t) => t.tool), first('77')], [null, null, [10], null]);
});

test('tools for this job: named, kept for this program, and made with them', async () => {
  const s = page(says({ out: [2] }), LIB), box = s.$('job'), did = [];
  let now = { key: 'PLATE.ngc', job: null, made: true };
  const job = createJob(box, { el: s.el, now: () => now, tools: () => s.t, books: () => shelfOf(s.lib), ready: async () => {}, taken: () => s.taken, name: s.nameOf, busy: () => false, make: () => did.push('make'), changed: () => did.push('changed'), drawing: (j) => did.push(j) });
  const field = () => box.querySelector('input'), button = (t) => box.querySelectorAll('button').find((b) => b.textContent === t);
  job.render();
  assert.deepEqual([box.hidden, box.querySelector('summary').textContent, box.querySelector('details').open, button('Make it again'), job.job], [false, 'Tools for this job', false, undefined, null]);        // one closed line
  field().type('end mill');
  assert.deepEqual(box.querySelectorAll('.extras button').map((b) => b.textContent), ['T1 1/2 end mill', 'T5 3/8 end mill', 'T45 1/2 ball end mill', '5/16 end mill', '1/2 end mill']);          // (T2 is not in the shop)
  button('5/16 end mill').click();
  assert.deepEqual([job.job, job.dirty, box.querySelector('summary').textContent, !!button('Make it again'), did.splice(0)], [{ first: ['L1'], only: false }, true, 'Tools for this job: 5/16 end mill', true, ['changed']]);
  field().type('t1');
  field().fire('keydown', { key: 'Enter' });
  const tick = box.querySelector('.keep').querySelector('input');
  tick.checked = true;
  tick.fire('change');
  assert.deepEqual([job.job, box.querySelector('summary').textContent], [{ first: ['L1', 1], only: true }, 'Tools for this job: 5/16 end mill, T1, nothing else']);
  // what is typed stays while the machine says something new
  field().type('3/8');
  s.t = { ...s.t, version: 2 };
  job.render();
  assert.deepEqual([field().value, box.querySelectorAll('.extras button').map((b) => b.textContent)[0]], ['3/8', 'T5 3/8 end mill']);
  button('Make it again').click();
  assert.equal(did.pop(), 'make');
  // another program: its own, and this one's is not lost on the way
  now = { key: 'OTHER.ngc', job: { first: [5, 99], only: false }, made: true };
  job.render();
  assert.deepEqual([job.dirty, job.job, box.querySelectorAll('.tool span').map((q) => q.textContent), job.of({ key: 'PLATE.ngc', job: null })], [false, { first: [5, 99], only: false }, ['T5 3/8 end mill', 'T99, not in the shop'], { first: ['L1', 1], only: true }]);
  box.querySelectorAll('.tool button')[1].click();
  assert.deepEqual([job.job, job.dirty], [{ first: [5], only: false }, true]);
  // it was made: what is kept with it counts, with the number that its tool has got
  job.made();
  now = { key: 'PLATE.ngc', job: { first: [4, 1], only: true }, made: true };
  assert.deepEqual([job.job, job.dirty], [{ first: [4, 1], only: true }, false]);
  // a drawing that is not made yet hears of it at once, and has no button of its own here
  now = { key: 'new', job: null, made: false };
  job.render();
  did.length = 0;
  field().type('5');
  field().fire('keydown', { key: 'Enter' });
  assert.deepEqual([did, button('Make it again')], [[{ first: [5], only: false }, 'changed'], undefined]);
  // one of the library that the program did not take: its name comes with the library
  now = { key: 'LATER.ngc', job: { first: ['L2'], only: false }, made: true };
  [s.t, s.lib] = [{ ...s.t, library: { count: 3, rev: 9 } }, null];
  job.render();
  assert.equal(box.querySelector('summary').textContent, 'Tools for this job: a tool of the library');
  s.lib = LIB;
  await wait();
  assert.equal(box.querySelector('summary').textContent, 'Tools for this job: F drill');
  // it got a number on another page: that is it, and nothing has to be made again for it
  s.taken = { L2: 3 };
  s.t = { ...s.t, version: 3 };
  job.render();
  assert.deepEqual([box.querySelector('summary').textContent, job.dirty], ['Tools for this job: T3', false]);
  now = null;
  job.render();
  assert.deepEqual([box.hidden, box.children.length, job.job], [true, 0, null]);
});

test('from a command line: what all jobs have in common is said once', async () => {
  const { spawnSync } = await import('node:child_process'), fs = await import('node:fs');
  const part = { edges: [], ...JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_pads.json', import.meta.url), 'utf8')) }, tools = [tool(1, 0.125, '1/8 end mill'), tool(3, 0.25, '1/4 end mill'), tool(5, 0.375, '3/8 end mill'), tool(7, 0.5, '1/2 end mill'), tool(22, 0.5, '[CHAMFER 90] spot drill'), tool(15, 0.25, '1/4 drill')];
  const run = (input) => JSON.parse(spawnSync(process.execPath, [new URL('../../../for-developers/make_program.mjs', import.meta.url).pathname], { input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 1e9 }).stdout), few = { few: false, partial: true };
  const [a, b] = [run([{ part, options: { tools, ...few } }]), run({ shop: { tools, ...few, free: [2, 4], library: LIB }, jobs: [{ part }, { part, options: { out: 'dp' } }] })];
  assert.deepEqual([a.length, b.map((q) => [q.ok, q.kind])], [1, [[true, 'ngc'], [true, 'dp']]]);
  assert.match(run({ jobs: [{ part: {} }] })[0].errors[0], /^It failed/);           // nothing in common, and no part: that is said for this one
  // no program calls a tool that has no number
  for (const q of b) assert.ok(q.tools.every((n) => n < NO_NUMBER) && !/T1\d{4}\b/.test(q.program), q.tools.join());
});
