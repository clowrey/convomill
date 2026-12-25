// The day on the clock (page/today/day_times.js): when somebody is needed, what the machine cuts by itself, breaks, the end of work, and what goes to the next day.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clockOf, courseOf, dayTimes, dayRows, aloneWords } from '../../../page/today/day_times.js';
import { clockAt } from '../../../page/today/jobs_facts.js';

const at = (h, m = 0, d = 23) => new Date(2026, 11, d, h, m).getTime();              // (the 23rd is a Wednesday)
const HOURS = { from: 480, to: 1020, breaks: [[720, 750]], alone: false, weekend: false, vises: 1, zone: 0 };
let last = 0;
/** cuts: [[T, minutes]] */
const job = (name, cuts, more = {}) => ({ id: (last += 1), program: `${name}.ngc`, name, many: 1, done: 0, each: 1, goes: 1, state: 'to do', running: false, by: null, minutes: cuts.reduce((n, [, m]) => n + m, 0), setup: 'new', put: [cuts[0][0]], stay: [], out: [], side_of: '', facts: { cuts, stops: [], tools: cuts.map(([t]) => [t, 1, 1, '']) }, ...more });
const day = (jobs, more = {}) => ({ jobs, places: 0, change: 2, setup: 15, next: 3, load: 2, gone: 0, hours: { ...HOURS }, ...more });
const said = (list) => list.map((q) => [q.what, clockAt(q.from), clockAt(q.to)].join(' '));
const rows = (plan) => dayRows(plan).map((r) => `${r.kind} ${clockAt(r.from)} ${clockAt(r.to)}`);

test('the hours of work, without breaks, nights and the weekend', () => {
  const c = clockOf(HOURS, at(11));
  assert.deepEqual(c.spend(at(11), 90), [[at(11), at(12)], [at(12, 30), at(13)]]);
  assert.deepEqual(c.spend(at(12, 10), 10), [[at(12, 30), at(12, 40)]]);
  assert.deepEqual(c.spend(at(16, 50), 20), [[at(16, 50), at(17)], [at(8, 0, 24), at(8, 10, 24)]]);
  assert.deepEqual(c.spend(at(12, 10), 0), [[at(12, 30), at(12, 30)]]);
  assert.deepEqual([c.ends, c.next], [at(17), at(8, 0, 24)]);
  assert.deepEqual(c.spend(at(11), 1), [[at(11), at(11, 1)]]);           // an earlier time again
  const friday = clockOf(HOURS, at(16, 0, 25)), saturday = clockOf(HOURS, at(9, 0, 26));
  assert.deepEqual([friday.next, clockOf({ ...HOURS, weekend: true }, at(16, 0, 25)).next], [at(8, 0, 28), at(8, 0, 26)]);
  assert.deepEqual([saturday.there(at(9, 0, 26)), saturday.next], [at(9, 0, 26), at(8, 0, 28)]);             // whoever looks at it on a Saturday is there
  // past midnight: at one in the morning it is still the shift from yesterday
  const night = clockOf({ ...HOURS, from: 1320, to: 360, breaks: [[120, 150]] }, at(1));
  assert.deepEqual([night.there(at(1)), night.ends, night.next], [at(1), at(6), at(22)]);
  assert.deepEqual(night.spend(at(1, 30), 60), [[at(1, 30), at(2)], [at(2, 30), at(3)]]);
  // nobody has said anything: the time just goes by
  assert.deepEqual([clockOf(null, at(23)).spend(at(23), 120), clockOf({ from: null, to: null, breaks: [] }, at(23)).next], [[[at(23), at(1, 0, 24)]], null]);
});

test('one go of a program: cuts, tool changes, and where it waits', () => {
  const j = job('A', [[5, 10], [7, 6], [5, 4]]);
  assert.deepEqual(courseOf(j, true), [{ cut: 10 }, { what: 'change', tool: 7 }, { cut: 6 }, { what: 'change', tool: 5 }, { cut: 4 }]);
  assert.deepEqual(courseOf(j, false, 0.5), [{ cut: 21 }]);                              // a changer does that by itself
  assert.deepEqual(courseOf({ ...j, minutes: 40 }, true).filter((s) => s.cut).map((s) => s.cut), [20, 12, 8]);        // what it takes here
  const stops = (list) => courseOf({ ...j, facts: { ...j.facts, stops: list } }, true);
  assert.deepEqual(stops([[4, 'stop'], [16, 'turn']]), [{ cut: 4 }, { what: 'stop' }, { cut: 6 }, { what: 'change', tool: 7 }, { cut: 6 }, { what: 'change', tool: 5 }, { what: 'turn' }, { cut: 4 }]);
  assert.deepEqual(courseOf({ ...j, facts: { tools: [[5], [7]], cuts: [] } }, true), [{ cut: 10 }, { what: 'change', tool: 7 }, { cut: 10 }]);       // not known: as if they were alike
  assert.deepEqual([courseOf({ ...j, facts: null }, true), courseOf({ ...j, facts: null, minutes: null }, true)], [[{ cut: 20 }], []]);
});

test('without a changer: every moment somebody is needed', () => {
  const p = dayTimes(day([job('A', [[5, 20], [7, 10]], { many: 2, goes: 2 })]), at(9));
  assert.deepEqual(said(p.busy), ['setup 09:00 09:15', 'tool 09:15 09:17', 'change 09:37 09:39', 'clamp 09:49 09:52', 'change 09:52 09:54', 'change 10:14 10:16']);
  assert.deepEqual(p.busy.filter((q) => q.tool).map((q) => q.tool), [5, 7, 5, 7]);
  assert.deepEqual([clockAt(p.done), p.work, p.later], ['10:26', 86, []]);
  const [r] = p.jobs.values();
  assert.deepEqual([clockAt(r.begins), clockAt(r.ends), r.goes, r.today], ['09:00', '10:26', 2, 2]);
  assert.deepEqual(rows(p), ['there 09:00 09:17', 'free 09:17 09:37', 'there 09:37 09:54', 'free 09:54 10:14', 'there 10:14 10:26']);        // ten minutes are nothing to go away for
});

test('it adds up to what the service counts, by hand and with a changer', () => {
  const a = job('A', [[5, 10], [7, 10]], { goes: 3, many: 3 }), b = job('B', [[7, 10]], { setup: 'part', put: [] });
  assert.equal(dayTimes(day([a, b]), at(9)).work, 15 + 3 * 20 + 2 * 3 + 6 * 2 + 7.5 + 10);
  assert.equal(dayTimes(day([{ ...a, put: [5, 7] }, b], { places: 10, change: 0.5 }), at(9)).work, 15 + 3 * 21 + 2 * 3 + 2 * 2 + 7.5 + 10);          // (T5 comes back for each piece)
});

test('a break, and the machine that may or may not go on meanwhile', () => {
  const d = day([job('A', [[5, 60]], { goes: 2, many: 2 })]), held = dayTimes(d, at(11)), goes = dayTimes({ ...d, hours: { ...HOURS, alone: true } }, at(11));
  assert.deepEqual([clockAt(held.done), clockAt(goes.done)], ['13:50', '13:33']);          // (cut until 12:17, nobody clamps before 12:30)
  assert.deepEqual(rows(held), ['there 11:00 11:17', 'free 11:17 12:00', 'break 12:00 12:30', 'there 12:47 12:50', 'free 12:30 12:47', 'free 12:50 13:50'].sort((x, y) => x.split(' ')[1].localeCompare(y.split(' ')[1])));
  const rest = dayRows(goes).find((r) => r.kind === 'break');
  assert.deepEqual([clockAt(rest.cuts.to), dayRows(held).find((r) => r.kind === 'break').cuts], ['12:17', null]);
  // what it would bring is said when it is a quarter of an hour
  assert.deepEqual([aloneWords(d, at(11), held).names, clockAt(aloneWords(d, at(11), held).done), Math.round(aloneWords(d, at(11), held).less)], [['A'], '13:33', 17]);
  assert.equal(aloneWords({ ...d, hours: { ...HOURS, alone: true } }, at(11), goes), null);
  assert.equal(aloneWords(d, at(13), dayTimes(d, at(13))), null);
});

test('what is not finished today goes to the next day', () => {
  const a = job('A', [[5, 50]], { goes: 5, many: 6, done: 1 }), b = job('B', [[5, 30]], { setup: 'same', put: [] });
  const p = dayTimes(day([a, b]), at(14, 30));
  // two of them are ready by 17:00: the third would be at 17:33
  assert.deepEqual(p.later.map((q) => [q.name, q.left, q.of]), [['A', 3, 6], ['B', 1, 1]]);
  assert.equal(p.done > at(8, 0, 24), true);
  assert.deepEqual(rows(p).at(-1), 'home 17:00 08:00');
  assert.ok(dayRows(p).every((r) => r.from < at(8, 0, 24)));
  // on a Friday that is Monday, and a day that is over begins with the next one
  assert.equal(dayTimes(day([a]), at(14, 30, 25)).next, at(8, 0, 28));
  const late = dayTimes(day([b]), at(18));
  assert.deepEqual([late.busy[0].from, late.later.map((q) => q.name), late.jobs.get(b.id).today], [at(8, 0, 24), ['B'], 0]);
  // what runs into the evening by itself is made today
  const c = job('C', [[5, 90]]), e = dayTimes({ ...day([c]), hours: { ...HOURS, alone: true } }, at(16));
  assert.deepEqual([clockAt(e.done), e.later, dayRows(e).at(-1).cuts.id], ['17:47', [], c.id]);
  assert.deepEqual(dayTimes(day([c]), at(16)).later.map((q) => q.name), ['C']);
});

test('a job that took longer moves the rest, and what runs goes on from where it is', () => {
  const a = job('A', [[5, 20], [7, 10]], { goes: 2, many: 3, done: 1, running: true, setup: 'same', put: [] }), b = job('B', [[9, 30]], { by: at(11) / 1000 });
  const p = dayTimes(day([a, b], { gone: 5 }), at(9));
  assert.deepEqual(said(p.busy).slice(0, 2), ['change 09:15 09:17', 'clamp 09:27 09:30']);
  assert.equal(p.jobs.get(b.id).late, 0);
  // half an hour later it is still where it was: all of it comes half an hour later
  const q = dayTimes(day([a, b], { gone: 5 }), at(9, 30));
  assert.deepEqual([q.done - p.done, Math.round(q.jobs.get(b.id).late)], [30 * 60000, 21]);
  // it waits for T7, or has taken longer than planned
  assert.deepEqual([said(dayTimes(day([a], { gone: 20 }), at(9)).busy)[0], said(dayTimes(day([a], { gone: 99 }), at(9)).busy)[0]], ['change 09:00 09:02', 'clamp 09:00 09:03']);
  // what runs now runs, also in the break
  assert.deepEqual(dayTimes(day([a], { gone: 5 }), at(12, 5)).cuts[0], { id: a.id, from: at(12, 5), to: at(12, 20) });
});

test('a set-up that a break or the night comes into stands on both sides of it', () => {
  const p = dayTimes(day([job('A', [[5, 20]])]), at(11, 50)), q = dayTimes(day([job('A', [[5, 20]])]), at(16, 50));
  assert.deepEqual(rows(p), ['there 11:50 12:00', 'break 12:00 12:30', 'there 12:30 12:37', 'free 12:37 12:57']);
  assert.deepEqual([rows(q), q.jobs.get(last).today], [['there 16:50 17:00', 'home 17:00 08:00'], 0]);
});

test('a second side is turned over, once for each piece', () => {
  const p = dayTimes(day([job('A_B', [[5, 20]], { goes: 2, many: 2, side_of: 'A', setup: 'part', put: [] })]), at(9));
  assert.deepEqual(said(p.busy), ['over 09:00 09:07', 'over 09:27 09:30']);
});

test('nothing to do, nothing known, and far too much', () => {
  assert.deepEqual([dayTimes(day([]), at(9)).done, dayRows(dayTimes(day([]), at(9)))], [at(9), []]);
  const blind = dayTimes(day([job('N', [[5, 1]], { facts: null, minutes: null, put: [] })]), at(9));
  assert.deepEqual([said(blind.busy), blind.cuts], [['setup 09:00 09:15'], []]);
  const t = performance.now(), much = dayTimes(day([job('A', [[5, 0.2], [7, 0.2]], { goes: 100000, many: 100000 }), job('B', [[5, 5]])]), at(9));
  assert.deepEqual([much.done, much.later.length, much.jobs.get(last).ends], [null, 2, null]);
  assert.ok(dayRows(much).length < 12);
  assert.ok(performance.now() - t < 1500);
});
