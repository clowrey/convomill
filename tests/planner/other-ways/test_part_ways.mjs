// the ways to make a part: holes with an end mill instead of drills, and whole programs to choose from (planner/other-ways/part_ways.js, part_bored.js, next_ways.js): node --test test_part_ways.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { makeProgram } from '../../../planner/part_make.js';
import { fewerTools, minutesOf } from '../../../planner/other-ways/part_fewer.js';
import { waysOf, waysToTry, realWays, holesAtOnce } from '../../../planner/other-ways/part_ways.js';
import { tryTools } from '../../../planner/other-ways/part_try.js';
import { PART, PageWorker, can, cutsPage, closeAll } from '../../helpers/cuts_page.mjs';

after(closeAll);
const T = (...list) => list.map(([tool, diameter, comment, more]) => ({ tool, diameter, comment, ...more }));
const TOOLS = T([1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [25, 0.201, '[DRILL 118] #7'], [26, 0.25, '1/4-20 tap'],
  [31, 0.1875, '[DRILL 118] 3/16 drill'], [32, 0.25, '[DRILL 118] 1/4 drill'], [33, 0.3125, '[DRILL 118] 5/16 drill'], [34, 0.375, '[DRILL 118] 3/8 drill'], [35, 0.4375, '[DRILL 118] 7/16 drill'], [36, 0.5, '[DRILL 118] 1/2 drill']);
const o = (change, more = {}) => ({ tools: TOOLS, material: 'aluminum', maxRpm: 3750, out: 'ngc', partial: true, machine: { rapid: 100, accel: 10, change, taps: true }, ...more });
const gauge = () => PART('gauge'), total = (m, change) => { const t = minutesOf(m.program); return t.minutes + change * t.changes; }, holes = (m) => m.list.cuts.filter((c) => c.plain), row = (m, key) => m.list.cuts.find((c) => c.key === key);

test('slow tool changes: end mills for the plain holes, and never a longer program for it; quick ones: a drill for each', () => {
  const quick = makeProgram(gauge(), o(0.1));
  assert.ok(quick.ok);
  assert.equal(holes(quick).length, 6);
  assert.ok(holes(quick).every((c) => c.kind === 'drill'));
  for (const change of [2, 5]) {
    const now = makeProgram(gauge(), o(change)), was = makeProgram(gauge(), o(change, { swap: false }));
    assert.ok(now.ok && total(now, change) < total(was, change) - (change > 2 ? 5 : 0.05), `${total(now, change)} ${total(was, change)}`);
    assert.ok(holes(now).some((c) => c.kind === 'bore'));
    // the hole of the thread keeps its drill
    assert.equal(row(now, 'drill 0.201').tool, 25);
  }
});

test('an end mill picked for a drill\'s holes bores them, under the same name; and the drill can be picked again', () => {
  const made = makeProgram(gauge(), o(0.1)), key = 'drill 0.375', c = row(made, key);
  assert.ok([1, 2, 3].every((t) => c.choices.includes(t)) && !c.choices.includes(7));
  assert.ok(c.options.includes(34) && c.options.some((t) => t < 10));
  const bored = makeProgram(gauge(), o(0.1, { over: { [key]: { tool: 3 } } })), b = row(bored, key);
  assert.deepEqual([bored.ok, b.kind, b.tool, b.title], [true, 'bore', 3, 'BORE 0.375']);
  assert.ok(b.choices.includes(34) && b.options.includes(34));
  assert.equal(row(makeProgram(gauge(), o(0.1, { over: { [key]: { tool: 34 } } })), key).kind, 'drill');
  // of the hole's own size: plunged, and that is said
  const own = makeProgram(gauge(), o(0.1, { over: { 'drill 0.250': { tool: 3 } } }));
  assert.equal(row(own, 'drill 0.250').kind, 'plunge');
  assert.ok(row(own, 'drill 0.250').notes.some((n) => /^less exact/.test(n)));
  assert.match(tryTools(gauge(), o(0.1), 'drill 0.250', [3])[0].worse, /0\.250 hole a little less exact/);
  // a tapped hole too, when somebody says so, and its thread is made all the same; one left out stays left out
  const tapped = makeProgram(gauge(), o(0.1, { over: { 'drill 0.201': { tool: 1 } } }));
  assert.deepEqual([tapped.ok, row(tapped, 'drill 0.201').kind, tapped.cuts.some((q) => q.title === 'TAP 1/4-20')], [true, 'bore', true]);
  assert.ok(!makeProgram(gauge(), o(0.1, { over: { [key]: { tool: 3, skip: true } } })).program.includes('BORE 0.375'));
  const dp = makeProgram(gauge(), o(0.1, { out: 'dp', over: { [key]: { tool: 3 } } }));
  assert.deepEqual([dp.ok, row(dp, key).kind], [true, 'bore']);
});

test('the ways to make it: whole programs, none that gains nothing, the planner\'s pick marked', () => {
  const part = gauge(), wish = o(2), made = makeProgram(part, wish), told = [], ways = waysOf(part, wish, made, (rows) => told.push(rows.length));
  assert.ok(ways.length > 1 && ways.length <= 4 && told.length === waysToTry(made, wish).length);
  assert.deepEqual([ways[0].mine, ways[0].now, ways[0].program === made.program], [true, true, true]);
  for (const r of ways) {
    const again = makeProgram(part, { ...wish, way: r.way });
    assert.equal(again.program, r.program);
    assert.deepEqual([r.changes, +r.cutting.toFixed(6)], [minutesOf(again.program).changes, +minutesOf(again.program).minutes.toFixed(6)]);
    assert.ok(Math.abs(r.total - total(again, 2)) < 1e-6);
  }
  const by = (id) => ways.find((r) => r.id === id);
  assert.ok(holes(by('drills').made).every((c) => c.kind === 'drill'));
  assert.equal(new Set(holes(by('mill').made).map((c) => c.tool)).size, 1);
  assert.ok(by('mill').changes < by('drills').changes && by('mill').cutting > by('drills').cutting);
  // taken, and made again: the planner's pick is still there
  const next = waysOf(part, { ...wish, way: 'drills' }, by('drills').made);
  assert.deepEqual([next.find((r) => r.now).id, next.find((r) => r.mine).program === made.program], ['drills', true]);
  // a tool that somebody chose for a cut stays, whichever way
  for (const way of ['drills', 'mill', 'few', 'quick']) assert.equal(row(makeProgram(part, { ...wish, way, over: { 'drill 0.375': { tool: 2 } } }), 'drill 0.375').tool, 2);
  assert.deepEqual(waysOf(part, wish, { ok: false }), []);
});

test('rows: the same way twice is one, and what is worse in everything is none', () => {
  const r = (id, changes, cutting, more = {}) => ({ id, way: id, name: id || 'mine', program: `${id} ${changes} ${cutting}`, made: { tools: [changes], cuts: [], list: { cuts: [] } }, tools: changes, changes, cutting, fetch: 0, total: cutting + 2 * changes, mine: !id, same: [], job: { cuts: {}, out: {}, corners: {}, says: [], ...more } }), names = (l) => l.map((q) => q.id);
  assert.deepEqual(names(realWays([r('', 5, 10), r('few', 3, 16), r('quick', 9, 7)])), ['', 'few', 'quick']);
  assert.deepEqual(realWays([r('', 5, 10), { ...r('quick', 5, 10), program: r('', 5, 10).program }]), []);
  assert.deepEqual(realWays([r('', 5, 10), r('few', 5, 12)]), []);
  // an hour of cutting for one change less; and one that doesn't make all of it
  assert.deepEqual(realWays([r('', 5, 10), r('few', 4, 70)]), []);
  assert.deepEqual(realWays([r('', 5, 10), r('few', 3, 12, { says: ['0.2 stays uncut at X1 Y1, 1 × 1 wide'] })]), []);
  // the first is called what it is: least time, or least time of those that make nothing less exact
  const mine = (worse) => realWays([{ ...r('', 5, 10), name: 'Least time in all' }, { ...r('few', 3, 11), ...(worse ? { job: { ...r('few', 3, 11).job, corners: { a: 0.125 } } } : {}) }])[0].name;
  assert.deepEqual([mine(false), mine(true)], ['The planner\'s pick', 'Least time, nothing less exact']);
  // one with as few changes stands beside it: "fewest" would be wrong, and what it is better in is said
  const two = realWays([r('', 14, 11), { ...r('mill', 7, 24), job: { ...r('mill', 7, 24).job, corners: { a: 0.125 } } }, { ...r('few', 7, 32), name: 'Fewest tool changes' }]);
  assert.deepEqual(two.map((q) => q.name), [two[0].name, 'mill', 'Few tool changes, nothing less exact']);
  assert.equal(realWays([r('', 5, 10), { ...r('few', 3, 16), name: 'Fewest tool changes' }])[1].name, 'Fewest tool changes');
});

test('all plain holes at once: what to choose for each cut', () => {
  const made = makeProgram(gauge(), o(0.1)), h = holesAtOnce(made.list.cuts, TOOLS);
  assert.deepEqual([h.n, h.sizes, h.now, h.mills.map((m) => [m.tool, m.exact])], [7, 6, 'drills', [[2, false], [1, true]]]);
  assert.deepEqual(Object.keys(h.mills[0].over).sort(), holes(made).map((c) => c.key).sort());
  const all = makeProgram(gauge(), o(0.1, { over: h.mills[1].over })), g = holesAtOnce(all.list.cuts, TOOLS);
  assert.deepEqual([all.ok, g.now, g.drills['drill 0.500'], all.tools.filter((t) => t > 30)], [true, 1, { tool: 36 }, []]);
  assert.equal(makeProgram(gauge(), o(0.1, { over: g.drills })).program, made.program);
});

test('bigger cutters where the time goes: nothing gets worse, and the search is counted, not timed', () => {
  // (a pretend planner: a cut is as quick as its cutter is wide, and the widest leaves a rounder corner)
  let rough = 'less exact: it is';
  const tool = (n) => ({ tool: n, diameter: n / 8, use: 'mill' }), plan = (over) => { const t = tool((over.a || {}).tool || 1); return { cuts: [{ key: 'a', kind: 'pocket', title: 'A', tool: t, choices: [1, 2, 3, 4].map(tool), at: [{}], notes: t.tool === 4 ? [rough] : [] }], errors: [], left: [] }; };
  const clock = (p) => { const n = p.cuts[0].tool.tool; return { minutes: 12 / n, changes: 1, by: new Map([[n, 12 / n]]), cuts: new Map([[`${n} A`, 12 / n]]) }; };
  let plans = 0;
  const go = (more) => fewerTools(plan({}), {}, { change: 1, clock, again: (over) => { plans += 1; return plan(over); }, ...more });
  assert.equal(go({ swap: true }).plan.cuts[0].tool.tool, 3);
  assert.ok(plans > 0 && plans < 12);
  // (as the planner says it of a pocket's corners, and of those of the outline, as at the feet of a gear's teeth)
  for (rough of ['its corners of radius 0.1250 in need an end mill of 0.2500 in or less', 'its inside corners of radius 0.0434 need an end mill of 0.087 or less']) assert.equal(go({ swap: true }).plan.cuts[0].tool.tool, 3, rough);
  assert.equal(go({}).plan.cuts[0].tool.tool, 1);
});

test('on the page: the rows, and one press takes another way without planning it again', { skip: can ? false : 'this node can\'t load the page\'s files' }, async () => {
  const page = await cutsPage({ name: 'gauge', tools: TOOLS, cam: { partial: true }, machine: { rapid: 100, accel: 10, change: 2, taps: true }, ways: () => new PageWorker('/ways_worker.js') }), rows = () => page.$('cuts').querySelectorAll('.mways .way');
  await page.wait(() => rows().length > 1 && !page.cuts.working);
  const name = (b) => b.querySelector('b').textContent, drills = rows().find((b) => /^A drill for each/.test(name(b)));
  // (since bores go down quicker one end mill for all holes is done sooner, only less exact: then that is said)
  assert.match(name(rows()[0]), /^Least time(?: in all|, nothing less exact)/);
  assert.equal(rows()[0].getAttribute('aria-checked'), 'true');
  const posts = page.posts.length;
  drills.click();
  await page.wait(() => page.posts.length > posts && page.part.cam.way === 'drills');
  assert.ok(page.part.cuts.cuts.filter((c) => c.plain).every((c) => c.kind === 'drill'));
  assert.equal(page.posts.at(-1).body.make.text, page.program.gcode);
  // all holes at once, by the list: chosen like any other tool, made with the button
  const pick = page.$('cuts').querySelectorAll('.mways select')[0];
  assert.equal(pick.value, 'drills');
  pick.value = '1';
  pick.onchange();
  assert.ok(page.cuts.dirty && page.button(/^Make it$/));
});

test('a conversational program has its real times too: its own text does not tell them', () => {
  const as = o(2, { out: 'dp' }), made = makeProgram(gauge(), as), rows = waysOf(gauge(), as, made);
  assert.ok(!/^G0?1 /m.test(made.program), 'it is conversational');
  assert.ok(rows.length > 1);
  assert.ok([...rows, ...waysOf(gauge(), { ...as, way: 'mill' }, makeProgram(gauge(), { ...as, way: 'mill' }))].every((r) => new Set(r.same).size === r.same.length), 'no name twice');
  for (const r of rows) {
    const clock = makeProgram(gauge(), { ...as, ...(r.way ? { way: r.way } : {}), clock: true }).clock;
    assert.equal(r.changes, clock.changes, r.name);
    assert.ok(r.changes >= r.tools - 1, `${r.name}: ${r.tools} tools, ${r.changes} changes`);
    assert.ok(Math.abs(r.cutting - clock.minutes) < 0.01, r.name);
  }
  assert.equal(rows[0].name === 'Least time in all', rows.every((r) => r.total >= rows[0].total - 0.1), 'it is only called so when it is');
});

test('a conversational program goes from one bored hole straight to the next: the control\'s own cycle would go back to the first one after each', () => {
  const m = makeProgram(gauge(), o(5, { out: 'dp', way: 'mill' })), lines = m.program.split('\n'), num = (l, a) => Number((new RegExp(`${a}(-?[\\d.]+)`).exec(l) || [])[1]);
  let [x, y, bores] = [NaN, NaN, 0];
  for (const l of lines) {
    if (/\(0\)/.test(l)) { if (/X/.test(l)) x = num(l, 'X'); if (/Y/.test(l)) y = num(l, 'Y'); }
    if (/\(4\)/.test(l)) { bores += 1; assert.deepEqual([x, y], [num(l, 'X'), num(l, 'Y')], l); }
  }
  assert.ok(bores > 2, `${bores} bores`);
});

test('the program that the page has just made is not planned a second time to hold others against it, and any other one is', async () => {
  const { madeJust, wasMade } = await import('../../../page/cuts/next_ways.js'), part = gauge(), wish = o(2, { name: 'GAUGE', over: {}, stock: null });
  const made = makeProgram(part, { ...wish, clock: true });
  assert.ok(made.ok && made.clock);
  madeJust(part, { ...wish, show: true, clock: true, was: null }, made);
  // (the part is another object by then, as it comes from what was kept)
  assert.equal(wasMade(structuredClone(part), { ...wish, name: 'GAUGE_2', was: { cuts: [] }, stock: undefined }), made);
  for (const other of [{ material: 'steel' }, { partial: false }, { over: { face: { skip: true } } }, { machine: { rapid: 100, accel: 10, change: 3, taps: true } }, { way: 'few' }, { tools: TOOLS.slice(1) }]) assert.equal(wasMade(part, { ...wish, ...other }), null, JSON.stringify(other).slice(0, 60));
  assert.equal(wasMade({ ...part, volume: part.volume + 1e-6 }, wish), null);
  // the worker says the same with it, and only then does without the first planning
  const was = globalThis.self, said = [];
  globalThis.self = { postMessage: (m) => said.push(m) };
  try {
    await import('../../../planner/background/ways_worker.js');
    const ask = (more) => { said.length = 0; self.onmessage({ data: { id: 1, part, o: { ...wish, get material() { return 'aluminum'; } }, gentle: false, money: null, ...more } }); return said.at(-1); };
    const alone = ask({}), given = ask({ made });
    assert.ok(alone.done && given.done && alone.rows.length > 1);
    assert.deepEqual(given.rows.map(({ made: m, ...r }) => ({ ...r, text: m.program })), alone.rows.map(({ made: m, ...r }) => ({ ...r, text: m.program })));
    assert.equal(ask({ made: { ...made, program: `${made.program}\n(HERE)` } }).rows.find((r) => r.now).made.program.endsWith('(HERE)'), true);
  } finally { globalThis.self = was; }
  madeJust(part, wish, { ok: false });
  assert.equal(wasMade(part, wish), null);
});
