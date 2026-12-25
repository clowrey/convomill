import test from 'node:test';
import assert from 'node:assert/strict';
import { dayWords, stamp, saidOf, endWords, takeUp, awayBy, learned, realFactor, factorWords, plannedFrom, changeTime, csvOf, keepOption, createRuns } from '../../../page/run/next_runs.js';
import { createPage } from '../../helpers/fake_page.mjs';

// a Wednesday, in the time zone of whoever runs this
const NOW = new Date(2026, 11, 23, 15, 0).getTime(), at = (days, hour = 10) => new Date(2026, 11, 23 - days, hour, 5).getTime() / 1000;
const tool = (t, cut = 5, feed = [100, 100, 0], speed = [100, 100, 0], more = {}) => ({ t, min: cut + 0.5, cut, feed, speed, ...more });
const run = (more = {}) => ({ id: 1, program: 'BRACKET.ngc', mark: 'm1', from: 0, start: at(0) - 3000, end: at(0), ended: 'finished', line: 300, ngc: 300, tool: 7, cut: 41, held: 3, waited: 2, plan: 40, tools: [tool(7), tool(3)], changes: [[7, 1.5], [3, 3]], ...more });

test('days as people say them', () => {
  const words = (days) => dayWords(at(days, 23), NOW);
  assert.deepEqual([0, 1, 2, 6, 7, 40].map(words), ['today', 'yesterday', 'on Monday', 'on Thursday', 'on December 16', 'on November 13']);
  assert.equal(dayWords(new Date(2025, 2, 12).getTime() / 1000, NOW), 'on March 12, 2025');
  assert.equal(stamp(at(1)), '2026-12-22 10:05');
});

test('one line for what was cut', () => {
  assert.equal(saidOf([], NOW), null);
  assert.deepEqual(saidOf([run({ end: at(1) }), run({ end: at(3) }), run({ end: at(9) })], NOW), { stopped: '', cut: 'Cut 3 times, last yesterday, 41 minutes' });
  assert.equal(saidOf([run({ end: at(2) }), run(), run()], NOW).cut, 'Cut 3 times, last on Monday, 41 minutes');
  assert.equal(saidOf([run()], NOW).cut, 'Cut once, today, 41 minutes');
  const stopped = run({ ended: 'stopped', tool: 5, line: 212, end: at(1) });
  assert.deepEqual(saidOf([stopped, run({ end: at(2) })], NOW), { stopped: 'Stopped at T5, line 212, yesterday', cut: 'Cut once, on Monday, 41 minutes' });
  assert.equal(saidOf([stopped], NOW).cut, 'Not finished yet, 1 run');
  assert.equal(saidOf([run({ ended: 'estop', tool: 5, line: 212 })], NOW).stopped, 'E-stop at T5, line 212, today');
  assert.equal(saidOf([run({ ended: 'off', tool: 0, line: 0 })], NOW).stopped, 'The power went off, today');
  assert.match(saidOf([run({ ended: 'lost' })], NOW).stopped, /^The console went off during the last run, at T7, line 300, today\. How it ended is not known$/);
  // begun in the middle after it was stopped: one piece
  assert.equal(saidOf([run({ from: 200, cut: 5 }), run({ from: 100, cut: 6, ended: 'stopped' }), run({ cut: 30, ended: 'stopped' }), run({ cut: 90 })], NOW).cut, 'Cut 2 times, last today, 41 minutes');
  // the rest of a piece is not how long it takes
  assert.equal(saidOf([run({ from: 200, cut: 5, end: at(1) }), run({ end: at(8) })], NOW).cut, 'Cut 2 times, last yesterday, 41 minutes');
  assert.deepEqual([run(), stopped].map(endWords), ['Finished', 'Stopped at T5, line 212']);
});

test('a stopped run is taken up at its tool, as long as the program is the same', () => {
  const stops = [{ tool: 3, line: 100 }, { tool: 5, line: 200 }, { tool: 7, line: 400 }], stopped = run({ ended: 'stopped', ngc: 212 });
  assert.deepEqual(takeUp(stopped, 'm1', stops), { tool: 5, line: 200 });
  assert.deepEqual(takeUp(run({ ended: 'estop', ngc: 400 }), 'm1', stops), { tool: 7, line: 400 });          // at the change itself
  assert.equal(takeUp(stopped, 'm2', stops), null);
  assert.equal(takeUp(run({ ended: 'stopped', ngc: 50 }), 'm1', stops), null);           // with its first tool: from the beginning
  assert.equal(takeUp(run(), 'm1', stops), null);
  assert.equal(takeUp(undefined, 'm1', stops), null);
});

test('what an override says', () => {
  assert.deepEqual([[130, 130, 1], [124, 130, 0.8], [130, 130, 0.5], [107, 107, 1], [80, 75, 0.9], [92, 92, 1], [118, 100, 0.7], [118, 60, 0.7], [100, 100, 0]].map(awayBy), [130, 130, 0, 0, 75, 92, 118, 118, 0]);
  assert.equal(awayBy(undefined), 0);
});

test('a feed that somebody turned up is offered, for all this tool cuts', () => {
  const cutsOf = (t) => ({ 7: [{ key: 'pocket 1', kind: 'pocket', group: 'clear', rpm: 3000, feed: 24, plan: [3000, 24], minutes: 4 }, { key: 'pocket 2', kind: 'pocket', group: 'clear', rpm: 3000, feed: 20, plan: [3000, 20], minutes: 1 }, { key: 'walls', kind: 'walls', group: 'finish', rpm: 3200, feed: 12, plan: [3200, 12], minutes: 1 }],
    3: [{ key: 'tap', kind: 'tap', group: 'tap', rpm: 400, feed: 20, plan: [400, 20], minutes: 1 }], 4: [{ key: 'pilot', kind: 'drill', group: 'drill', rpm: 2000, feed: 6, minutes: 1 }] })[t] || [];
  const r = run({ tools: [tool(3, 2, [130, 130, 1]), tool(7, 5, [128, 130, 0.95]), tool(4, 1, [100, 100, 0], [80, 80, 1]), tool(9, 9, [150, 150, 1])] });
  const list = learned(r, cutsOf, 'aluminum');
  assert.deepEqual(list.map((q) => q.tool), [7, 4]);              // a tap's feed is its thread; T9 cuts nothing in this program
  assert.equal(list[0].ask, 'T7 ran at 130 % of its feed. Use that from now on in aluminum?');
  assert.equal(list[0].whom, 'T7 in aluminum, clearing and walls to size');
  assert.deepEqual(list[0].cuts, [{ key: 'pocket 1', rpm: 3000, feed: 31.2 }, { key: 'pocket 2', rpm: 3000, feed: 26 }, { key: 'walls', rpm: 3200, feed: 15.6 }]);
  assert.deepEqual(list[0].always, [{ tool: 7, material: 'aluminum', group: 'clear', rpm: 0, feed: 1.3 }, { tool: 7, material: 'aluminum', group: 'finish', rpm: 0, feed: 1.3 }]);
  assert.equal(list[1].ask, 'T4 ran at 80 % of its speed. Use that from now on in aluminum?');
  assert.deepEqual(list[1].cuts, [{ key: 'pilot', rpm: 1600, feed: 6 }]);
  const taps = learned(run({ tools: [tool(3, 2, [100, 100, 0], [75, 75, 1])] }), cutsOf, 'steel');
  assert.deepEqual([taps[0].cuts, taps[0].always], [[{ key: 'tap', rpm: 300 }], [{ tool: 3, material: 'steel', group: 'tap', rpm: 0.75, feed: 0 }]]);
  assert.deepEqual(learned({ ...r, ended: 'stopped' }, cutsOf, 'aluminum'), []);
  assert.deepEqual(learned(run({ tools: [tool(7, 5, [130, 130, 1], [100, 100, 0], { said: 'no' }), tool(4, 0.05, [130, 130, 1])] }), cutsOf, 'aluminum'), []);
});

test('how long it really takes', () => {
  const runs = (list, more = {}) => list.map((cut, i) => run({ id: i, cut, plan: 10, mark: 'x', ...more }));
  assert.equal(realFactor(runs([12, 12])), 1);                    // too few
  assert.equal(realFactor(runs([11, 11.5, 30])), 1.15);           // the middle one: one that was odd does not count
  assert.equal(realFactor(runs([10.2, 10.3, 10.4])), 1);
  assert.deepEqual([realFactor(runs([90, 90, 90])), realFactor(runs([1, 1, 1]))], [3, 0.5]);
  assert.equal(realFactor([...runs([20, 20, 20], { ended: 'stopped' }), ...runs([20, 20, 20], { plan: null }), ...runs([12, 12])]), 1);
  // its own runs say more than those of others
  assert.equal(realFactor([...runs([20, 20, 20, 20]), ...runs([12, 12, 12], { mark: 'm1' })], 'm1'), 1.2);
  assert.equal(realFactor([...runs([20, 20, 20, 20]), ...runs([12, 12], { mark: 'm1' })], 'm1'), 2);
  // a feed that was turned up, and that new programs are planned with by now, does not count twice
  const up = { tools: [tool(7, 8, [125, 125, 1], [100, 100, 0], { said: 'always' })] };
  assert.equal(realFactor(runs([8, 8, 8], up)), 1);
  assert.equal(realFactor(runs([8, 8, 8], { tools: [tool(7, 8, [125, 125, 1])] })), 0.8);
  assert.deepEqual([factorWords(1), factorWords(1.15)], ['', 'Usually takes 1.15 times as long here']);
  const line = { at: [0, 1, 3, 6], total: 6 }, segs = [{ line: 5 }, { line: 9 }, { line: 9 }];
  assert.deepEqual([0, 5, 9, 50].map((n) => plannedFrom(line, segs, n)), [6, 6, 5, 0]);
});

test('what a tool change takes', () => {
  const some = (...m) => [run({ changes: m.map((v) => [7, v]) })];
  assert.deepEqual(changeTime(some(3, 3.2, 3.4, 3.6, 60), 2), { minutes: 3.4, count: 5 });
  assert.equal(changeTime(some(3, 3.2, 3.4, 3.6), 2), null);
  assert.equal(changeTime(some(2, 2.2, 2.4, 2.5, 2.6), 2), null);
  assert.deepEqual(changeTime([run({ changes: [[0, 9], [7, 0.2], [7, 0.2], [7, 0.001]] }), run({ changes: [[7, 0.2], [7, 0.24], [7, 0.2]] })], 2), { minutes: 0.2, count: 5 });          // a changer does it
  assert.equal(changeTime([], 2), null);
});

test('for a spreadsheet', () => {
  const text = csvOf([run({ program: '=SUM(1,2).ngc', tools: [tool(7, 5, [130, 130, 1])] }), run({ ended: 'stopped', tool: 5, line: 212, plan: null, sim: true })]), [head, a, b, end] = text.split('\r\n');
  assert.equal(end, '');
  assert.equal(head.split(',').length, b.split(',').length);
  assert.match(a, /^"'=SUM\(1,2\)\.ngc",\d{4}-\d\d-\d\d \d\d:\d\d,2026-12-23 10:05,Finished,,,41,3,2,40,T7 5\.5 min feed 130%,T7 1\.5; T3 3,Mill$/);
  assert.match(b, /,Stopped,T5,212,41,3,2,,.*,Simulator$/);
});

/** the box on a page made of nothing, with all it asks for */
function page(runs, more = {}) {
  const { document } = createPage('<html><body><div id="runs" hidden></div><div id="all"></div></body></html>'), did = [];
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const said = { sim: false, now: { program: 'BRACKET.ngc', mark: 'm1' }, runs };
  const ctx = { el, get: async () => structuredClone(said), post: async (url, body) => { did.push([url, body]); return { ok: true }; }, program: () => ({ title: 'BRACKET.ngc', result: { segments: [{ line: 5 }] } }),
    idle: () => true, covered: () => false, stops: () => [{ tool: 5, line: 200 }], begun: () => false, begin: (s) => did.push(['begin', s]), cutsOf: (t) => (t === 7 ? [{ key: 'p', kind: 'pocket', group: 'clear', rpm: 3000, feed: 20, plan: [3000, 20], minutes: 4 }] : []),
    material: () => 'aluminum', use: async (c) => did.push(['use', c]), always: async (q, w) => { did.push(['always', q, w]); return true; }, line: () => ({ at: [0, 40], total: 40 }), change: () => 2, takes: (m) => did.push(['takes', m]), all: () => did.push(['all']), open: (n) => did.push(['open', n]), changed: () => did.push(['changed']), ...more };
  const box = document.getElementById('runs'), box2 = document.getElementById('all');
  return { r: createRuns(box, ctx), box, all: box2, did, said, press: (text) => box.querySelectorAll('button').find((b) => b.textContent === text).click(), wait: () => new Promise((ok) => { setTimeout(ok, 5); }) };
}

test('nothing to see where nothing was cut', async () => {
  const p = page([]);
  await p.r.load();
  assert.deepEqual([p.box.hidden, p.r.any, p.r.real(40), p.r.words()], [true, false, 40, '']);
  const q = page([run()], { get: async () => { throw new Error('404'); } });
  await q.r.load();
  assert.equal(q.box.hidden, true);
  // runs of a simulator say nothing about a mill, and another program's nothing about this one
  const s = page([run({ sim: true }), run({ program: 'OTHER.ngc' })]);
  await s.r.load();
  assert.deepEqual([s.box.hidden, s.r.any], [true, true]);
  s.r.renderAll(s.all);
  assert.match(s.all.textContent, /BRACKET.*Finished, simulator.*OTHER.*Finished/);
});

test('the line opens to the runs, and a stopped one can be taken up', async () => {
  const p = page([run({ ended: 'stopped', tool: 5, line: 212, ngc: 212, tools: [tool(7, 5, [130, 130, 1])] }), run({ id: 2 })]);
  await p.r.load();
  assert.equal(p.box.hidden, false);
  assert.match(p.box.querySelector('p').textContent, /^Stopped at T5, line 212, .*Begin with T5$/);
  assert.match(p.box.querySelector('summary').textContent, /^Cut once, /);
  assert.equal(p.box.querySelectorAll('tr').length, 3);
  assert.doesNotMatch(p.box.textContent, /of its feed/);           // it did not end well
  p.press('Begin with T5');
  p.press('All runs');
  assert.deepEqual(p.did.filter(([k]) => k !== 'changed'), [['begin', { tool: 5, line: 200 }], ['all']]);
});

test('a feed is asked about once, and nothing changes without a click', async () => {
  const p = page([run({ tools: [tool(7, 5, [130, 130, 1])] })]);
  await p.r.load();
  assert.match(p.box.textContent, /T7 ran at 130 % of its feed\. Use that from now on in aluminum\?/);
  assert.deepEqual(p.did, [['changed']]);
  p.press('Always for T7 in aluminum, clearing');
  await p.wait();
  assert.deepEqual(p.did.slice(1), [['/api/runs', { action: 'said', id: 1, tool: 7, as: 'always' }], ['always', { tool: 7, material: 'aluminum', group: 'clear', rpm: 0, feed: 1.3 }, 'T7 in aluminum, clearing'], ['use', [{ key: 'p', rpm: 3000, feed: 26 }]]]);
  assert.doesNotMatch(p.box.textContent, /of its feed/);
  const q = page([run({ tools: [tool(7, 5, [130, 130, 1])] })]);
  await q.r.load();
  q.press('No');
  await q.wait();
  assert.deepEqual(q.did.slice(1), [['/api/runs', { action: 'said', id: 1, tool: 7, as: 'no' }]]);
  // the program is another one by now: 130 % of what?
  const o = page([run({ mark: 'old', tools: [tool(7, 5, [130, 130, 1])] })]);
  await o.r.load();
  assert.doesNotMatch(o.box.textContent, /of its feed/);
  const busy = page([run({ tools: [tool(7, 5, [130, 130, 1])] })], { idle: () => false });
  await busy.r.load();
  assert.doesNotMatch(busy.box.textContent, /of its feed/);
});

test('better minutes, and what a tool change takes', async () => {
  const p = page([1, 2, 3].map((id) => run({ id, cut: 46, plan: 40, changes: [[7, 4], [3, 4]] })));
  await p.r.load();
  assert.deepEqual([p.r.real(20), p.r.words(), p.r.plan(0)], [23, 'Usually takes 1.15 times as long here', 40]);
  const row = p.r.changeRow();
  assert.match(row.textContent, /^The last 6 tool changes took about 4 minutes each\. /);
  row.querySelector('button').click();
  assert.deepEqual(p.did.at(-1), ['takes', 4]);
  p.r.renderAll(p.all);
  assert.match(p.all.textContent, /^Usually takes 1\.15 .*The last 6 tool changes/);
  assert.match(p.r.csv(), /^Program,Started/);
});

test('a measured change is a choice on the Tools page', () => {
  const { document } = createPage('<html><body><select><option value="1">1</option><option value="2">2</option></select></body></html>'), s = document.querySelector('select'), el = (t) => document.createElement(t), words = () => s.querySelectorAll('option').map((o) => o.textContent);
  keepOption(s, 3.4, el);
  assert.deepEqual(words(), ['1', '2', 'As it was here, about 3.4 minutes']);
  keepOption(s, 0.2, el);
  assert.deepEqual(words(), ['1', '2', 'As it was here, about 12 seconds']);
  keepOption(s, 2, el);
  assert.deepEqual(words(), ['1', '2']);
});
