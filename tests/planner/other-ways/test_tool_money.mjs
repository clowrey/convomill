// What tools cost (planner/other-ways/tool_money.js): lives, edges, what breaks, a job's share, the ways to make a part by their money, the month. And the page's side of it
// (page/money/next_tool_money.js) on a page made of nothing: node --test test_tool_money.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { actualOf, addCosts, breaksOf, csvOfReport, edgeOfTool, gentler, guessLife, guessPrice, kindOf, lifeOf, lostOf, moneyFor, moneyOf, reportOf, toOrder, toolsCost, troubleWords, troubles, usageOf, usageOfRun, workOf, worksOf } from '../../../planner/other-ways/tool_money.js';
import { createToolMoney, monthOf } from '../../../page/money/next_tool_money.js';
import { makeProgram } from '../../../planner/part_make.js';
import { cheapestOf, waysOf } from '../../../planner/other-ways/part_ways.js';
import { createPrice, costOf } from '../../../page/money/next_price.js';
import { timesOf } from '../../../planner/other-ways/part_fewer.js';
import { PART } from '../../helpers/cuts_page.mjs';
import { createPage } from '../../helpers/fake_page.mjs';
import { bestAway, cheapestAway } from '../../../planner/background/make_away.js';
import { createWear } from '../../../page/tools/next_wear.js';
import { createRuns } from '../../../page/run/next_runs.js';

const T = { 7: { tool: 7, diameter: 0.5, comment: '1/2 end mill' }, 8: { tool: 8, diameter: 0.5, comment: '1/2 end mill, 4 flute, carbide' }, 9: { tool: 9, diameter: 0.25, comment: '[DRILL 118] 1/4 drill' }, 5: { tool: 5, diameter: 1, comment: '1 in indexable end mill APKT, 2 flute' } };
const book = (tools = {}, more = {}) => ({ costs: { tools, life: {}, events: [], ...more }, wear: more.wear || {}, tool: (n) => T[n] || null }), near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ${b}`);
const NOW = new Date(2026, 11, 20, 12).getTime();

test('guesses go by kind, size, material and work, and a tool nobody can guess has no price', () => {
  assert.deepEqual([kindOf(T[7]).made, kindOf(T[8]).made, kindOf(T[5]).made, kindOf(T[9]).use], ['hss', 'carbide', 'insert', 'drill']);
  // steel wears faster than aluminum, roughing more than finishing
  assert.ok(guessLife(T[7], 'aluminum', 'rough') > guessLife(T[7], 'steel', 'rough') && guessLife(T[7], 'steel', 'finish') > guessLife(T[7], 'steel', 'rough'));
  assert.ok(guessPrice(T[8]).new > 2 * guessPrice(T[7]).new);
  assert.deepEqual(guessPrice(T[5]), { new: 120, insert: 12, inserts: 2, corners: 2 });
  assert.equal(guessPrice({ tool: 1, diameter: 0.2, comment: 'touch probe' }), null);
  assert.deepEqual([workOf('clear'), workOf('finish'), workOf('drill'), workOf('', T[9]), workOf('', T[7]), worksOf(T[9])], ['rough', 'finish', 'hole', 'hole', 'rough', ['hole']]);
});

test('one edge: with its regrinds shared out, or a corner of its inserts', () => {
  assert.equal(edgeOfTool({}), null);                                   // nobody has said it: none is made up
  assert.equal(edgeOfTool({ new: 0 }), 0);
  assert.equal(edgeOfTool({ new: 30, grind: 10, grinds: 3 }), 15);
  assert.equal(edgeOfTool({ new: 120, insert: 12, inserts: 2, corners: 4 }), 6);
});

test('how long it lasts: what is said, then "Good for", then what the old ones say, then the guess', () => {
  const g = guessLife(T[7], 'steel', 'rough');
  assert.deepEqual(lifeOf(book(), 7, 'steel', 'rough'), { minutes: g, from: 'guess' });
  assert.deepEqual(lifeOf(book({}, { wear: { 7: { good: 45 } } }), 7, 'steel', 'finish'), { minutes: 45, from: 'good' });
  assert.deepEqual(lifeOf(book({}, { life: { '7 steel rough': 40 }, wear: { 7: { good: 45 } } }), 7, 'steel', 'rough'), { minutes: 40, from: 'said' });
  assert.deepEqual(lifeOf(book({}, { life: { '7 steel rough': 40 } }), 7, 'steel', 'finish'), { minutes: 80, from: 'said' });
  // three that were worn at half of the guess: it goes there step by step, and only in that material
  const worn = (n, more = {}) => Array.from({ length: n }, (_v, i) => ({ id: i + 1, t: 7, why: 'worn', by: { 'steel clear': g / 2 }, ...more }));
  near(lifeOf(book({}, { events: worn(1) }), 7, 'steel', 'rough').minutes, 0.75 * g);
  near(lifeOf(book({}, { events: worn(3) }), 7, 'steel', 'rough').minutes, 0.625 * g);
  assert.equal(lifeOf(book({}, { events: worn(3) }), 7, 'steel', 'rough').from, 'here');
  assert.equal(lifeOf(book({}, { events: worn(3) }), 7, 'aluminum', 'rough').from, 'guess');
  // for the choice of a program it stays what it was; one that broke early says nothing, nor does another cutter that had the number
  assert.equal(lifeOf(book({}, { events: worn(3) }), 7, 'steel', 'rough', true).minutes, g);
  assert.equal(lifeOf(book({}, { events: worn(2, { why: 'broken' }) }), 7, 'steel', 'rough').minutes, g);
  assert.equal(lifeOf(book({}, { events: worn(2, { gone: true }) }), 7, 'steel', 'rough').minutes, g);
});

test('a job pays minutes / life x the price of an edge; what has no price is named', () => {
  const b = book({ 7: { new: 30 }, 9: { new: 6 } }, { life: { '7 steel rough': 60, '7 steel finish': 120, '9 steel hole': 30 } });
  const c = toolsCost(b, [{ tool: 7, group: 'clear', minutes: 12 }, { tool: 7, group: 'finish', minutes: 12 }, { tool: 9, group: 'drill', minutes: 3 }, { tool: 8, group: 'clear', minutes: 5 }], 'steel');
  near(c.sum, 30 * (0.2 + 0.1) + 6 * 0.1);
  assert.deepEqual([c.unknown, c.rows.map((r) => r.tool), c.guess], [[8], [7, 8, 9], false]);
  const all = addCosts([[c, 2], [toolsCost(b, [{ tool: 9, group: '', minutes: 3 }], 'steel'), 1], [null, 5]]);
  near(all.sum, 2 * c.sum + 0.6);
  near(all.rows.find((r) => r.tool === 9).minutes, 9);
  // the kinds of work of its cuts share the minutes that were measured
  assert.deepEqual(usageOf(new Map([[7, 10], [9, 2]]), (n) => (n === 7 ? [{ group: 'clear', minutes: 3 }, { group: 'finish', minutes: 1 }] : []), (m) => 2 * m), [{ tool: 7, group: 'clear', minutes: 15 }, { tool: 7, group: 'finish', minutes: 5 }, { tool: 9, group: '', minutes: 4 }]);
  assert.deepEqual(usageOfRun({ tools: [{ t: 7, cut: 4, work: { clear: 0.75, finish: 0.25 } }, { t: 0, cut: 9 }, { t: 9, cut: 1 }] }).map((u) => [u.tool, u.group, u.minutes]), [[7, 'clear', 3], [7, 'finish', 1], [9, '', 1]]);
});

test('a cutter that breaks: what was given for it, less what the jobs have paid', () => {
  const half = { 7: { good: 60, by: { steel: 30 } } };
  near(lostOf(book({ 7: { new: 30 } }, { wear: half }), 7, 'broken'), 15);
  assert.equal(lostOf(book({ 7: { new: 30 } }, { wear: half }), 7, 'worn'), 0);
  assert.equal(lostOf(book({ 7: { new: 30 } }, { wear: { 7: { good: 60, by: { steel: 90 } } } }), 7, 'broken'), 0);        // it had done its work
  // three regrinds left are gone with it; chipped it can still be reground
  near(lostOf(book({ 7: { new: 30, grind: 10, grinds: 3 } }, { wear: half }), 7, 'broken'), 30 - 7.5);
  near(lostOf(book({ 7: { new: 30, grind: 10, grinds: 3 } }, { wear: half }), 7, 'chipped'), 7.5);
  // two inserts of two corners, half of the first is used: all of them, and the body when that is gone too
  const ins = book({ 5: { new: 120, insert: 12, inserts: 2, corners: 2 } }, { wear: { 5: { good: 60, by: { steel: 30 } } } });
  near(lostOf(ins, 5, 'broken'), 18);
  near(lostOf(ins, 5, 'broken', { body: true }), 138);
  near(lostOf(ins, 5, 'chipped'), 6);
});

test('what breaks goes into later jobs by a small share, and what breaks often is pointed out', () => {
  const e = (id, more = {}) => ({ id, t: 7, why: 'broken', by: { 'steel clear': 20 }, material: 'steel', cost: 20, scrap: 10, group: 'clear', program: 'BRACKET.ngc', cut: 'Pocket', ...more });
  const one = book({ 7: { new: 30 } }, { life: { '7 steel rough': 60 }, events: [e(1)] }), b1 = breaksOf(one, 7, 'steel');
  assert.deepEqual([b1.n, b1.minutes, b1.sum], [1, 20, 30]);
  near(b1.rate, 30 / 80);                                                // one life more than it has cut
  near(toolsCost(one, [{ tool: 7, group: 'clear', minutes: 4 }], 'steel').broke, 1.5);
  assert.equal(toolsCost(one, [{ tool: 7, group: 'clear', minutes: 4 }], 'aluminum').broke, 0);
  assert.deepEqual(troubles(one), []);
  const two = { ...one, costs: { ...one.costs, events: [e(1), e(2)] } };
  assert.deepEqual(troubles(two), [{ tool: 7, material: 'steel', n: 2, minutes: 40, group: 'clear', program: 'BRACKET.ngc', cut: 'Pocket' }]);
  assert.equal(troubleWords(troubles(two)[0]), 'T7 broke or chipped twice in 40 minutes of steel, more than once in the cut “Pocket” of BRACKET');
  // seldom enough; and what broke before a gentler setting was taken
  assert.deepEqual(troubles({ ...two, wear: { 7: { by: { steel: 2000 } } } }), []);
  assert.deepEqual(troubles({ ...two, costs: { ...two.costs, tried: { '7 steel': 2 } } }), []);
  // one cut that breaks different cutters
  const cut = troubles({ ...one, costs: { ...one.costs, events: [e(1), e(2, { t: 8 })] } });
  assert.equal(troubleWords(cut[0]), 'T7 and T8 broke in the cut “Pocket” of BRACKET: twice in all');
  assert.deepEqual([gentler('clear'), gentler('clear', [1.2, 0.8]), gentler('clear', [0, 0.6]), gentler('tap')], [{ rpm: 0, feed: 0.8 }, { rpm: 1.2, feed: 0.64 }, null, { rpm: 0.8, feed: 0 }]);
});

test('the month: by tool, by job, what is to be ordered, and as a file', () => {
  const m = monthOf(0, NOW), run = (day, more = {}) => ({ id: day, program: 'BRACKET.ngc', start: new Date(2026, 11, day, 8).getTime() / 1000, ended: 'finished', material: 'steel', tools: [{ t: 7, min: 11, cut: 10, work: { clear: 1 } }, { t: 8, min: 2, cut: 1 }], ...more });
  assert.deepEqual([m.name, monthOf(1, NOW).name], ['December 2026', 'November 2026']);
  const b = book({ 7: { new: 30, drawer: 1, order: 1 }, 9: { new: 5, drawer: 4, order: 1 } }, { life: { '7 steel rough': 60 }, events: [{ id: m.from + 5, t: 7, why: 'broken', by: {}, cost: 12, scrap: 8, program: 'BRACKET.ngc' }, { id: m.from - 5, t: 7, why: 'broken', by: {}, cost: 99 }] });
  const r = reportOf(b, [run(3), run(4, { program: 'PLATE.dp' }), run(3, { start: m.from / 1000 - 60 })], m.from, m.to);
  assert.deepEqual([r.tools.map((q) => [q.tool, q.minutes, q.wear, q.broke, q.n]), r.unknown, r.short], [[[7, 20, 10, 20, 1], [8, 2, 0, 0, 0]], [8], false]);
  assert.deepEqual(r.jobs.map((q) => [q.name, q.runs, q.sum]), [['BRACKET', 1, 25], ['PLATE', 1, 5]]);
  assert.deepEqual(toOrder(b), [{ tool: 7, drawer: 1, order: 1, inserts: false }]);
  const csv = csvOfReport(r, toOrder(b), (n) => (n === 7 ? '=1/2" mill' : 'x'), m.name);
  assert.match(csv, /T7,"'=1\/2"" mill",20,10,20,1,1,30\r\n/);
  assert.match(csv, /T8,x,2,price not said,/);
  assert.match(csv, /To order,.*\r\nT7,.*,1,1\r\n$/);
  // what the last runs of a program cost against the plan
  assert.deepEqual(actualOf(b, [run(3), run(4), run(5, { ended: 'stopped' })], 'steel'), { n: 2, each: 5, broke: 0 });
  assert.equal(actualOf(b, [run(5, { ended: 'stopped' })], 'steel'), null);
});

// ---------------------------------------------------------------- the ways to make a part
const TOOLS = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [25, 0.201, '[DRILL 118] #7'], [26, 0.25, '1/4-20 tap'],
  [31, 0.1875, '[DRILL 118] 3/16 drill'], [32, 0.25, '[DRILL 118] 1/4 drill'], [33, 0.3125, '[DRILL 118] 5/16 drill'], [34, 0.375, '[DRILL 118] 3/8 drill'], [35, 0.4375, '[DRILL 118] 7/16 drill'], [36, 0.5, '[DRILL 118] 1/2 drill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const wish = { tools: TOOLS, material: 'aluminum', maxRpm: 3750, out: 'ngc', partial: true, machine: { rapid: 100, accel: 10, change: 2, taps: true } };
const shop = (price) => ({ costs: { tools: Object.fromEntries(TOOLS.map((t) => [t.tool, { new: price(t) }])), life: {}, events: [] }, wear: {}, tool: (n) => TOOLS.find((t) => t.tool === n) || null }), numbers = TOOLS.map((t) => t.tool);

test('each way has its money, the cheapest is called so when it is not the quickest, and it is taken by a shop that chooses by cost', () => {
  const part = PART('gauge'), made = makeProgram(part, wish);
  // the drills cost nearly nothing, end mills a lot
  const b = shop((t) => (/end mill/.test(t.comment) ? 5000 : 1)), money = moneyFor(b, 10, 'aluminum', numbers), ways = waysOf(part, wish, made, () => {}, makeProgram, money);
  assert.ok(ways.length > 1 && ways.every((r) => r.money && r.money.time > 0 && r.money.tools > 0));
  const sum = (r) => r.money.time + r.money.tools, least = ways.reduce((a, q) => (sum(q) < sum(a) ? q : a)), quickest = ways.reduce((a, q) => (q.total < a.total ? q : a));
  assert.ok(least !== quickest);
  assert.deepEqual([least.name, ways.filter((r) => r.cheap).length], ['Lowest cost', 1]);
  // the same reckoned here: minutes of each tool by the price of its minutes
  const plain = moneyOf(made, { hour: 60, rates: Object.fromEntries(numbers.map((n) => [n, [1, 1, 1]])) }, 5, wish.machine), t = timesOf(made.program, { ...wish.machine });
  near(plain.tools, [...t.by.values()].reduce((s, m) => s + m, 0), 1e-3);
  near(plain.time, 5);
  // by cost: that very program, with the way written down; the same again, whatever is worn or has broken
  const best = cheapestOf(part, wish, made, makeProgram, money);
  assert.deepEqual([best.program === makeProgram(part, { ...wish, way: best.way }).program, best.program === made.program], [true, false]);
  const later = { ...b, wear: { 1: { cut: 900, by: { aluminum: 900 }, good: 0 } }, costs: { ...b.costs, events: [{ id: 1, t: 1, why: 'broken', by: { 'aluminum clear': 3 }, cost: 4000 }, { id: 2, t: 25, why: 'worn', by: { 'aluminum drill': 1 } }] } };
  assert.deepEqual(moneyFor(later, 10, 'aluminum', numbers), money);
  // a way that somebody picked stays, and without all of the money nothing changes
  const own = { ...wish, way: 'few' }, m1 = makeProgram(part, own);
  assert.ok(cheapestOf(part, own, m1, makeProgram, money) === m1);
  assert.ok(cheapestOf(part, wish, made, makeProgram, null) === made);
  assert.ok(cheapestOf(part, wish, made, makeProgram, { ...money, rates: {} }) === made);
  assert.ok(waysOf(part, wish, made, () => {}, makeProgram, { ...money, rates: {} }).every((r) => !r.money && !r.cheap));
  assert.equal(moneyFor(b, undefined, 'aluminum', numbers), null);
  assert.ok(!JSON.stringify([best.program, best.list, best.warnings]).includes('5000'));
});

test('how far it is, for a shop that chooses by cost: the first program has its part of the bar, each other way its own, and it is said from the beginning', async () => {
  const { makeNeeded } = await import('../../../planner/sides/part_whole.js'), said = [], money = moneyFor(shop((t) => (/end mill/.test(t.comment) ? 5000 : 1)), 10, 'aluminum', numbers);
  const best = await bestAway(PART('gauge'), wish, money, (share, words, _more, count) => said.push([share, words, count.job]));
  assert.ok(best.ok);
  const cost = said.filter(([, words]) => /^Looking for what costs least/.test(words)), first = said.slice(0, said.indexOf(cost[0]));
  assert.ok(first.length > 3 && first.every(([share]) => share <= 0.3) && first.at(-1)[0] > 0.2, JSON.stringify(first.at(-1)));
  const most = Number(cost[0][1].match(/, 1 of (\d+)$/)[1]);
  assert.deepEqual([cost[0][0], cost.every(([share, , job]) => share >= 0.3 && share <= 1 && job === cost[0][2])], [0.3, true]);
  assert.ok(most > 1);
  for (let n = 0; n < most; n++) {
    const its = cost.filter(([, words]) => words.endsWith(`, ${n + 1} of ${most}`));
    // (within each way it goes on, too: not only when one is done)
    assert.ok(its.length > 3 && its.every(([share]) => share >= 0.3 + 0.7 * n / most - 1e-9 && share <= 0.3 + 0.7 * (n + 1) / most + 1e-9), `${n} ${its.length}`);
  }
  // the same program as before anybody asked how far it is, and without prices all of the bar is the first one's
  const plain = makeNeeded(PART('gauge'), { ...wish, show: true, clock: true });
  assert.equal(best.program, (cheapestOf(PART('gauge'), wish, plain, makeNeeded, money)).program);
  said.length = 0;
  assert.equal((await bestAway(PART('gauge'), wish, null, (share, words) => said.push([share, words]))).program, plain.program);
  assert.ok(said.at(-1)[0] > 0.6 && said.every(([, words]) => !/costs/.test(words)));
});

// ---------------------------------------------------------------- on the page
function page(more = {}) {
  const { document } = createPage('<html><body></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  globalThis.document = document;
  const s = { shop: { price: { hour: 60 }, wear: { 7: { cut: 30, good: 60, by: { steel: 30 } } }, costs: { tools: {}, life: {}, events: [], by: '', tried: {} } }, posts: [], said: [], tools: Object.values(T), runs: [], own: [], needs: new Map([[7, 12]]), cuts: [], mine: null, always: [], ...more };
  const m = createToolMoney({ el, post: async (_u, body) => { s.posts.push(body); return { ok: s.ok !== false, message: '', shop: s.shop }; }, say: (t) => s.said.push(t), info: (t) => s.said.push(t), shop: () => s.shop, took: (q) => { s.shop = q; }, tools: () => s.tools, out: () => [], name: (n) => T[n].comment, needs: () => s.needs, cutsOf: () => s.cuts, cutAt: () => ({ title: 'Pocket', group: 'clear' }),
    material: () => 'steel', runs: () => s.runs, own: () => s.own, real: (v) => v, always: async (q) => { s.always.push(q); return true; }, mine: () => s.mine, piece: () => 41.5, measured: () => true, prices: () => s.said.push('prices'), redraw() {}, now: () => NOW });
  return { s, m, el, wait: () => new Promise((ok) => { setTimeout(ok, 3); }), press: (e, text) => e.querySelectorAll('button').find((b) => b.textContent === text).click() };
}
const input = (e, id) => e.querySelector(`[data-id="${id}"]`);

test('a tool has a spot for its money; nothing is made up, and a typical price is marked', async () => {
  const { s, m, press } = page(), f = m.form({ tool: 7 });
  assert.match(f.box.textContent, /^What it costs: not said/);
  assert.deepEqual([input(f.box, 'new').value, f.body(7)], ['', null]);
  assert.equal(input(f.box, '7 steel rough').getAttribute('placeholder') ?? input(f.box, '7 steel rough').placeholder, '60');
  input(f.box, 'new').value = 'dear';
  assert.match(f.wrong(), /A new one costs/);
  input(f.box, 'new').value = '27,50';
  input(f.box, 'drawer').value = '3';
  input(f.box, '7 steel rough').value = '45';
  assert.equal(f.wrong(), '');
  await m.save(7, f);
  assert.deepEqual(s.posts.pop(), { action: 'costs', tools: { 7: { new: 27.5, drawer: 3 } }, life: { '7 steel rough': 45 } });
  const g = m.form({ tool: 8 });
  press(g.box, 'Put in a typical price');
  assert.deepEqual(g.body(8).tools[8], { new: guessPrice(T[8]).new, guess: true });
  // one with inserts is asked for those
  assert.ok(input(m.form({ tool: 5 }).box, 'corners') && !input(m.form({ tool: 5 }).box, 'grinds'));
  s.shop.costs = undefined;                    // a service from before
  assert.deepEqual([m.form({ tool: 7 }), m.row({ tool: 7 }), m.cost(s.needs, true), m.broke({ tool: 7 })], [null, [], null, null]);
});

test('many at once', async () => {
  const { s, m, wait, press, el } = page();
  assert.deepEqual([m.row({ tool: 7 }), m.bar()], [[], []]);
  m.quick = true;
  const [p] = m.row({ tool: 7 }), q = input(p, 'new');
  q.value = '30';
  q.fire('change');
  await wait();
  assert.deepEqual(s.posts.pop(), { action: 'costs', tools: { 7: { new: 30 } } });
  q.fire('change');
  await wait();
  assert.equal(s.posts.length, 0);
  const bar = el('div');
  bar.append(...m.bar());
  press(bar, 'Typical prices for 4 tools without one');
  await wait();
  assert.deepEqual([Object.keys(s.posts[0].tools), Object.values(s.posts[0].tools).every((x) => x.guess)], [['5', '7', '8', '9'], true]);
  s.shop.price.sign = 'EUR';                   // the guesses are in dollars
  assert.ok(!m.bar()[0].textContent.includes('Typical'));
});

test('why it is taken out: worn at once, a broken one with its run, what it had cost and the piece', async () => {
  const { s, m, wait, press } = page(), run = { id: 77, program: 'BRACKET.ngc', tool: 7, line: 212, ngc: 300, ended: 'stopped', end: NOW / 1000 - 60, cut: 10, held: 1, material: 'steel', tools: [] };
  s.shop.costs.tools = { 7: { new: 30 } };
  let done = 0;
  press(m.why(7, () => { done += 1; }), 'Worn');
  await wait();
  assert.deepEqual([s.posts.pop(), done], [{ action: 'new', tool: 7, why: 'worn', material: 'steel' }, 1]);
  s.runs = [run];
  s.own = [run];
  const box = m.broke(run);
  press(box, 'T7 broke or chipped');
  press(box, 'Broken');
  assert.match(box.textContent, /T7 broke in BRACKET, line 212\..*Lost with the cutter: \$15\.00/);
  const scrap = box.querySelectorAll('input').find((i) => i.type === 'checkbox' || i.getAttribute('type') === 'checkbox');
  scrap.checked = true;
  scrap.fire('change');
  press(box, 'A new one is in');
  await wait();
  assert.deepEqual(s.posts.pop(), { action: 'new', tool: 7, why: 'broken', run: 77, program: 'BRACKET.ngc', line: 212, cut: 'Pocket', group: 'clear', material: 'steel', cost: 15, scrap: 41.5 });
  // it is asked once, and not of a run that went through
  s.shop.costs.events = [{ id: 1, t: 7, why: 'broken', by: {}, run: 77 }];
  assert.deepEqual([m.broke(run), m.broke({ ...run, id: 78, ended: 'finished' }), !!m.broke({ ...run, id: 79 })], [null, null, true]);
});

test('what breaks often, with a gentler setting that takes a click', async () => {
  const { s, m, wait, press } = page(), e = (id) => ({ id, t: 7, why: 'broken', by: { 'steel clear': 10 }, material: 'steel', group: 'clear', cost: 20 });
  s.shop.costs.events = [e(1), e(2)];
  const [p] = m.row({ tool: 7 });
  press(p, 'Try 80 % of its feed');
  await wait();
  assert.deepEqual([s.always, s.posts], [[{ tool: 7, material: 'steel', group: 'clear', rpm: 0, feed: 0.8 }], [{ action: 'costs', tried: '7 steel' }]]);
  s.mine = [0, 0.55, 0.5];
  assert.match(m.row({ tool: 7 })[0].textContent, /It is slow already/);
});

test('in the price of a part: a line, what it is made of, what is missing, and what the last run cost', () => {
  // the lines still add up
  const c = costOf({ hour: 60, percent: 10 }, { many: 3, change: 1, sides: [{ minutes: 10, changes: 0, many: 1, tools: 1.234 }], pounds: 1, per: 2 });
  assert.deepEqual(c.lines.map((l) => [l.what, l.sum]), [['cutting', 3000], ['tools', 370], ['material', 600], ['percent', 397], ['rounded', 1]]);
  const { s, m, el } = page(), box = document.createElement('div');
  s.shop.costs.tools = { 7: { new: 30 } };
  s.needs = new Map([[7, 12], [9, 1]]);
  s.own = [{ id: 5, ended: 'finished', material: 'steel', start: 1, tools: [{ t: 7, cut: 18 }] }];
  const program = { title: 'BRACKET.ngc', version: 1, workpiece: { min: [0, 0, -1], max: [1, 1, 0], material: 'steel' }, result: { segments: [{ type: 'feed', tool: 7, line: 1 }, { type: 'feed', tool: 9, line: 2 }] } };
  const p = createPrice(box, { el, get: async () => ({ ok: false }), post: async () => ({ ok: true }), say() {}, info() {}, shop: () => s.shop, took() {}, program: () => program, block: () => program.workpiece, line: () => ({ at: [0, 12, 13], total: 13 }), machine: () => ({ change: 2 }), real: (v) => v, kept: () => ({ material: 'steel' }), family: () => null, missing: () => [], copies: () => null, mm: () => false, covered: () => false, tools: { cost: m.cost, rows: m.rows } });
  p.render();
  const d = box.querySelector('details');
  d.open = true;
  d.fire('toggle');
  const text = box.querySelector('.price-out').textContent;
  assert.match(text, /Tools\$6\.23/);
  assert.match(text, /T7 1\/2 end mill: 12 of 60 min roughing, at \$30\.00\$6\.00/);
  // (what nobody has said counts as such a tool usually costs, and that is said)
  assert.match(text, /T9 .*at \$7\.00 \(a guess\)\$0\.23/);
  assert.doesNotMatch(text, /Not in it/);
  assert.match(text, /Tools in one run of this program: \$6\.23 planned, \$9\.00 in the last run/);
  assert.ok(p.piece(30) > 30);
});

test('the report on the page, and one that was written down by mistake', async () => {
  const { s, m, el, wait, press } = page(), into = el('div');
  s.shop.costs = { tools: { 7: { new: 30, drawer: 0, order: 2 } }, life: {}, events: [{ id: NOW - 1000, t: 7, why: 'broken', by: {}, cost: 12, program: 'BRACKET.ngc', line: 9 }], by: '' };
  s.runs = [{ id: 5, program: 'BRACKET.ngc', start: NOW / 1000 - 7200, end: NOW / 1000 - 3600, ended: 'finished', material: 'steel', cut: 12, held: 0, tools: [{ t: 7, min: 12, cut: 12 }] }];
  m.render(into);
  const text = into.textContent;
  assert.match(text, /\$18\.00December 2026: \$6\.00 worn, \$12\.00 broken/);
  assert.match(text, /To orderT7 1\/2 end mill: 0 left, order at 2/);
  assert.match(text, /By jobJobRunsWornBrokenIn allBRACKET1\$6\.00\$12\.00\$18\.00/);
  assert.match(m.csv(), /BRACKET,1,12,6,12,18/);
  press(into, 'Not so');
  await wait();
  assert.deepEqual(s.posts.pop(), { action: 'drop', id: NOW - 1000 });
  press(into, 'Last month');
  assert.match(into.textContent, /Nothing was cut in that month/);
  // the kinds of work go along with a run, and no money
  s.cuts = [{ group: 'clear', minutes: 3 }, { group: 'finish', minutes: 1 }];
  assert.deepEqual(m.work(), { 7: { clear: 9, finish: 3 } });
});

test('a whole program by cost, made beside the page or here, is the way that costs least', async () => {
  const part = PART('gauge'), made = makeProgram(part, wish), money = moneyFor(shop((t) => (/end mill/.test(t.comment) ? 5000 : 1)), 10, 'aluminum', numbers), got = await cheapestAway(part, wish, made, false, money, () => {}, () => true);
  assert.ok(got.ok && got.way && got.program === makeProgram(part, { ...wish, way: got.way }).program);
  // the whole part, for all of its sides
  const { makeNeeded } = await import('../../../planner/sides/part_whole.js'), all = makeNeeded(part, { ...wish, clock: true }), best = await cheapestAway(part, wish, all, true, money, () => {}, () => true);
  assert.ok(best.ok && best.program === makeNeeded(part, { ...wish, ...(best.way ? { way: best.way } : {}) }).program);
});

test('the ways on the page say their money', async (t) => {
  const { createWays } = await import('../../../page/cuts/next_ways.js'), { document } = createPage('<html><body></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, got = [];
  let rates = { hour: 60, rates: { 7: [1, 1, 1] } }, line = 0;
  const row = (more) => ({ id: '', way: '', name: 'Least time in all', same: [], tools: 2, changes: 2, cutting: 5, fetch: 0, total: 9, better: '', worse: '', made: {}, now: true, mine: true, money: { time: 9, tools: 3.5 }, ...more });
  const worker = () => { const k = { postMessage(d) { got.push(d.money); setTimeout(() => k.onmessage({ data: { id: d.id, rows: [row(), row({ id: 'few', name: 'Lowest cost', same: ['Fewest tool changes'], now: false, mine: false, money: { time: 6, tools: 1 } })], done: true } }), 1); }, terminate() {} }; return k; };
  const w = createWays({ el, program: () => 'A', asked: async () => ({ part: {}, o: { tools: [] } }), waits: () => null, gentle: () => false, changed: () => false, takes: () => line, take() {}, toolName: () => '', tools: () => [], holes: () => [], pick() {}, money: () => rates, words: (v) => `$${v.toFixed(2)}`, worker });
  Object.defineProperty(w.box, 'isConnected', { value: true, writable: true });
  t.after(() => { w.box.isConnected = false; w.look(false); });          // (its clock would go on for ever after a failure)
  const till = async (is) => { for (let i = 0; i < 1000 && !is(); i += 1) await new Promise((ok) => { setTimeout(ok, 5); }); };
  w.look();
  await till(() => /\$7\.00/.test(w.box.textContent));
  assert.match(w.box.textContent, /Least time in all.*, \$12\.50.*Lowest cost: fewest tool changes.*, \$7\.00/);
  // the program that is there takes what its time line says, and the others change by as much
  assert.match(w.box.textContent, /5 min cutting/);
  line = 4; w.look();
  assert.match(w.box.textContent, /4 min cutting.*8 min.*4 min cutting/);
  rates = { hour: 60, rates: { 7: [2, 2, 2] } };          // another price: looked at anew
  w.look();
  await till(() => got.length > 1);
  assert.deepEqual(got.map((q) => q.rates[7][0]), [1, 2]);
});

test('asked under the tool, and under the run that was stopped', async () => {
  const { s, m, el, wait, press } = page(), body = document.createElement('div');
  const w = createWear({ el, post: async () => assert.fail('it is asked first'), say() {}, info() {}, shop: () => s.shop, measured: () => false, why: (n, done) => m.why(n, done) });
  body.append(...w.row({ tool: 7 }));
  press(body, 'New one in');
  assert.match(body.textContent, /What was wrong with the old T7\?/);
  press(body, 'New one in');                    // and away again
  assert.ok(!body.querySelector('.why'));
  press(body, 'New one in');
  press(body, 'Worn');
  await wait();
  assert.deepEqual([s.posts.length, !!body.querySelector('.why')], [1, false]);
  const run = { id: 77, program: 'BRACKET.ngc', mark: 'x', from: 0, tool: 7, line: 212, ngc: 300, ended: 'stopped', start: NOW / 1000 - 900, end: NOW / 1000 - 60, cut: 10, held: 1, tools: [], changes: [] }, box = document.createElement('div');
  const r = createRuns(box, { el, get: async () => ({ sim: false, now: { program: 'BRACKET.ngc', mark: 'x' }, runs: [run] }), post: async () => ({}), program: () => ({ title: 'BRACKET.ngc' }), idle: () => true, covered: () => false, stops: () => [], begun: () => false, cutsOf: () => [], material: () => 'steel', line: () => ({ at: [0], total: 0 }), change: () => 2, changed() {}, broke: (q) => m.broke(q) });
  await r.load();
  assert.match(box.textContent, /Stopped at T7, line 212.*T7 broke or chipped/);
  assert.deepEqual([r.own.length, r.mill.length], [1, 1]);
  s.shop.costs.events = [{ id: 1, t: 7, why: 'broken', by: {}, run: 77 }];
  r.render();
  assert.ok(!box.textContent.includes('T7 broke'));
});
