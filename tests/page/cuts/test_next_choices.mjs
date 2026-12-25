// The tools an open cut could be made with (page/cuts/next_choices.js), in the list "How it is cut" with the real planner behind it: what a line says is
// what the program is that comes of it. And with a pretend worker: it stops when it should. node --test test_next_choices.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { cutsPage, can, closeAll } from '../../helpers/cuts_page.mjs';
import { minutesOf } from '../../../planner/other-ways/part_fewer.js';
import { makeProgram } from '../../../planner/part_make.js';

const opt = { skip: !can && 'needs a newer node' }, S = new URL('../../../', import.meta.url).href;
const TABLE = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [9, 0.75, '3/4 end mill'], [10, 0.0625, '1/16 end mill'], [11, 0.25, '[BALL] 1/4 ball end mill'],
  [22, 0.5, '[CHAMFER 90] spot drill'], [23, 0.25, '[CHAMFER 90] 1/4 chamfer mill'], [24, 0.625, '[CHAMFER 82] 5/8 countersink'], [25, 0.201, '[DRILL 118] #7'], [26, 0.25, '1/4-20 tap'], [29, 0.125, '[CHAMFER 60] engraving tool'], [30, 0.25, '1/4 reamer'], [31, 0.234, '[DRILL 118] 15/64'],
  [33, 0.159, '[DRILL 118] #21'], [34, 0.19, '10-32 tap']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const machine = { rapid: 100, accel: 10, change: 2 };

after(closeAll);
test('which few are shown', opt, async () => {
  const { fewOf, timeWords, wordsOf } = await import(`${S}page/cuts/next_choices.js`), choices = TABLE.map((t) => t.tool);
  assert.deepEqual(fewOf({ tool: 5, choices }, TABLE), [5, 2, 3, 7, 9]);                      // of the same kind, the nearest in size
  assert.deepEqual(fewOf({ tool: 25, choices }, TABLE), [25, 33, 31]);
  assert.deepEqual(fewOf({ tool: 5, choices, options: [7, 5, 3, 888, 10004] }, TABLE), [5, 7, 3]);         // the planner's own, but for what is not in the shop or has no number
  assert.deepEqual(fewOf({ tool: 5, choices, options: [] }, TABLE), [5]);
  // of a shop's many: no two that are nearly the same, as long as there are others
  const many = [[7, 0.5], [8, 0.5], [9, 0.4725], [10, 0.4687], [11, 0.4375], [12, 0.375], [13, 0.5512], [14, 0.625], [15, 0.75]].map(([tool, diameter]) => ({ tool, diameter, comment: 'end mill' }));
  assert.deepEqual(fewOf({ tool: 7, choices: many.map((t) => t.tool) }, many), [7, 12, 11, 13, 14]);
  assert.deepEqual(fewOf({ tool: 7, choices: [7, 8, 9] }, many), [7, 9, 8]);
  assert.deepEqual([0.05, -0.08, 0.3, -0.9, 1.4, -2.2, 4.4, -61, 125].map(timeWords), ['as quick', 'as quick', '20 s longer', 'saves 50 s', '1.5 min longer', 'saves 2 min', '4 min longer', 'saves 61 min', '2 h 5 min longer']);
  const r = (total, changes, more = {}) => wordsOf({ total, by: { changes, fetch: 0 }, worse: '', better: '', ...more });
  assert.equal(r(2, -1).says, '2 min longer, one tool change less');
  assert.equal(r(-4, 0).says, 'Saves 4 min');
  assert.deepEqual(r(0, 3, { better: 'sharper corners, as drawn', worse: 'leaves metal: 0.1' }), { says: 'As quick, 3 more tool changes, sharper corners, as drawn', worse: 'Leaves metal: 0.1' });
  assert.equal(r(7, 1, { by: { changes: 1, fetch: 5 } }).says, '7 min longer, one more tool change, 5 min to fetch it counted in');
  assert.equal(wordsOf({ no: true, worse: 'it does not fit here' }).worse, 'Not with this one: it does not fit here');
});

// ---------------------------------------------------------------- what is said is what comes out
const PARTS = ['bay', 'deep', 'engrave', 'fins', 'flange', 'notch', 'outline', 'pads', 'pockets', 'screws', 'tricky'], ALL = PARTS.flatMap((name) => [[name, 'ngc'], [name, 'dp']]).filter(([name, out]) => out === 'ngc' || !/bay|pockets/.test(name));
test(`what a line says is what comes of it, for ${ALL.length} programs`, opt, async () => {
  const { timeWords, fewOf } = await import(`${S}page/cuts/next_choices.js`), seen = { said: 0, no: 0, list: [] };
  /** one program: a cut is opened, one tool of its lines is picked, and the program made with it */
  const one = async ([name, out], i) => {
    // (one other tool for each cut: planning them all takes long here)
    const page = await cutsPage({ name, out, tools: TABLE, machine, options: (c) => fewOf(c, TABLE).slice(1).filter((_t, k, l) => k === i % l.length) }), id = `${name}.${out}`, clock = () => (out === 'ngc' ? minutesOf(page.program.gcode, machine) : makeProgram(page.res, { ...page.part.cam, tools: TABLE, machine, clock: true, ...(page.part.cuts ? { was: page.part.cuts.cuts } : {}) }).clock);
    const list = page.part.cuts.cuts.filter((c) => !c.skip && c.options.length), cut = list[i % list.length], before = clock();
    page.press(cut.key);
    await page.done();
    const [was, line] = page.lines;
    assert.deepEqual([page.lines.length, was.tool, was.on, was.says, line.tool, line.on], [2, cut.tool, true, 'In the program now', cut.options[0], false]);
    seen.list.push(`${id} T${cut.tool} T${line.tool}: ${line.says}`);
    if (line.off) {
      page.cuts.speeds([{ key: cut.key, tool: line.tool, rpm: 0, feed: 0 }]);
      await page.wait(() => page.sizes.busy === false);
      assert.equal(page.posts.length, 0, `${id}: ${line.says}, and it was made`);
      seen.no += 1;
      return;
    }
    line.el.click();
    assert.ok(page.lines.find((q) => q.tool === line.tool).on);
    await page.sizes.make();
    await page.loading;
    assert.equal(page.posts.length, 1, `${id}, T${line.tool} for ${cut.key} said ${line.says}: ${page.$('sizes').textContent}`);
    const after = clock(), more = after.changes - before.changes, total = after.minutes - before.minutes + 2 * more, now = page.part.cuts.cuts.find((c) => c.key === cut.key);
    if (now && !now.skip) assert.equal(now.tool, line.tool, id);
    assert.ok(line.says.toLowerCase().startsWith(timeWords(total)), `${id}, T${line.tool} for ${cut.key}: "${line.says}", and it was ${total.toFixed(2)} min`);
    assert.equal(Number((/(one|\d+) (?:more tool|tool change\S* less)/.exec(line.says) || [0, '0'])[1].replace('one', '1')), Math.abs(more), `${id}: "${line.says}", and it was ${more}`);
    seen.said += 1;
  };
  const work = [...ALL.entries()], turn = async () => { for (let q = work.shift(); q; q = work.shift()) await one(q[1], q[0]); };
  await Promise.all([turn(), turn()]);
  if (process.env.SHOW) console.log(seen.list.join('\n'));
  assert.ok(seen.said >= 14 && seen.said + seen.no === ALL.length, JSON.stringify(seen));
});

// ---------------------------------------------------------------- it never disturbs
/** a worker that plans nothing: the test says what it finds */
class Pretend {
  constructor() { Pretend.all.push(this); this.got = []; this.ended = false; }
  postMessage(d) { this.got.push(d); }
  terminate() { this.ended = true; }
  /** what it was asked last */
  get ask() { return this.got.at(-1); }
  say(what, id = this.ask.id) { this.onmessage({ data: { id, ...what } }); }
  one(tool, total, more = {}) { this.say({ one: { tool, total, by: { minutes: total, changes: 0, fetch: 0 }, worse: '', better: '', ...more } }); }
}
const pretend = async (more = {}) => { Pretend.all = []; const page = await cutsPage({ name: 'pads', tools: TABLE, machine, worker: () => new Pretend(), ...more }), [a, b] = page.part.cuts.cuts.filter((c) => c.kind === 'pocket' || c.kind === 'outline'); return { page, a, b, soon: () => page.wait(() => Pretend.all.length && Pretend.all.at(-1).got.length && !Pretend.all.at(-1).ended), all: Pretend.all }; };
const now = { ok: true, minutes: 5, changes: 3 };

test('only an open cut is worked out, one worker at a time, and closing it ends that at once', opt, async () => {
  const { page, a, b, soon, all } = await pretend(), early = page.$('cuts').querySelector('details');
  await new Promise((r) => { setTimeout(r, 50); });
  assert.equal(all.length, 0);
  page.press(a.key);
  await soon();
  // (the list as it was drawn before says late that it was opened: that ends nothing)
  early.fire('toggle');
  assert.equal(all[0].ended, false);
  const ask = all[0].ask, tools = page.lines.map((q) => q.tool);
  assert.deepEqual([tools[0], ask.key, ask.tools, !!ask.part, ask.gentle, ask.o.now, ask.o.over], [a.tool, a.key, tools.slice(1), true, false, undefined, {}]);
  assert.deepEqual(page.lines.map((q) => q.says), ['In the program now', ...tools.slice(1).map(() => '\u2026')]);
  // each line as it comes, and nothing else on the page is touched
  const [line, field] = [page.lines[1].el, page.row(0).querySelector('input')];
  all[0].say({ now });
  all[0].one(tools[1], 4.2);
  assert.deepEqual([page.lines[1].el === line, page.row(0).querySelector('input') === field, page.lines.map((q) => q.says).slice(0, 3)], [true, true, ['In the program now', '4 min longer', '\u2026']]);
  // closed: ended at once. An answer that was on its way is nobody's
  page.press(a.key);
  assert.equal(all[0].ended, true);
  all[0].one(tools[2], 1);
  // opened again: what was known is there, the rest is asked for
  page.press(a.key);
  await page.wait(() => all.length === 2 && all[1].got.length);
  assert.deepEqual([all[1].ask.tools, all[1].ask.o.now, page.lines[1].says, page.lines[2].says], [tools.slice(2), now, '4 min longer', '\u2026']);
  // another cut: the first one ends, and there is one worker
  page.press(b.key);
  assert.equal(all[1].ended, true);
  await page.wait(() => all.length === 3 && all[2].got.length);
  assert.deepEqual([all[2].ask.key, all[2].ask.o.now, all.filter((w) => !w.ended).length], [b.key, now, 1]);
  // a program of an earlier planner: made again it is another one by itself, and that is said
  const foot = () => page.$('cuts').querySelector('.ways-foot').textContent;
  assert.deepEqual([foot(), all[0].ask.text === page.program.gcode, all[2].ask.text === page.program.gcode], ['', true, true]);
  all[2].say({ now: { ...now, again: -2.1 } });
  all[2].one(all[2].ask.tools[0], -1);
  assert.equal(foot(), 'Made again, even with the tools it has, this program is 2 min quicker. That comes on top');
  // done: the same worker goes on with the next cut, and has the part already
  for (const n of all[2].ask.tools) all[2].one(n, -1);
  all[2].say({ done: true });
  page.press(a.key);
  await page.wait(() => all[2].got.length === 2);
  assert.deepEqual([all.length, all[2].ask.part, all[2].ask.key, all[2].ended], [3, undefined, a.key, false]);
  page.press(a.key);
  assert.equal(all[2].ended, true);
});

test('not beside a program that runs, and not while the program is made', opt, async () => {
  const { page, a, soon, all } = await pretend({ gentle: true });
  page.waits = 'when the program has ended';
  page.press(a.key);
  await new Promise((r) => { setTimeout(r, 60); });
  assert.deepEqual([all.length, page.$('cuts').querySelector('.ways-foot').textContent, page.lines[1].says], [0, 'when the program has ended', '\u00a0']);
  // the tools can be chosen all the same
  assert.equal(page.lines[1].off, false);
  page.waits = null;
  await soon();
  assert.deepEqual([all.length, all[0].ask.gentle], [1, true]);
  // a program starts: ended by itself, soon
  page.waits = 'when the program has ended';
  await page.wait(() => all[0].ended, 1000);
  page.waits = null;
  await page.wait(() => all.length === 2 && all[1].got.length);
  // "Make it": ended before the planner begins
  page.lines[1].el.click();
  assert.equal(all[1].ended, false);
  const made = page.sizes.make();
  assert.equal(all[1].ended, true);
  await made;
  await page.loading;
  assert.deepEqual([page.posts.length, page.posts[0].body.cam.over[a.key].tool, all.length], [1, all[0].ask.tools[0], 2]);
});

test('choosing one marks the cut; the other changes are counted in', opt, async () => {
  const { page, a, b, soon, all } = await pretend();
  page.press(a.key);
  await soon();
  const tools = page.lines.map((q) => q.tool);
  all[0].say({ now });
  for (const [i, n] of all[0].ask.tools.entries()) all[0].one(n, i + 1, i === 1 ? { no: true, worse: 'it does not fit here' } : {});
  all[0].say({ done: true });
  assert.deepEqual([page.lines[2].off, page.lines[2].worse], [true, 'Not with this one: it does not fit here']);
  // chosen: marked, nothing is worked out anew, the texts stay
  const says = page.lines.map((q) => q.says);
  page.lines[1].el.click();
  assert.deepEqual([page.lines.map((q) => q.on).indexOf(true), page.lines.map((q) => q.says), page.row(0).classList.contains('new'), all[0].got.length, page.cuts.dirty], [1, says, true, 1, true]);
  assert.deepEqual(page.cuts.choices().cam.over, { [a.key]: { tool: tools[1], rpm: 0, feed: 0 } });
  assert.ok(page.button(/^Make it$/));
  // another cut: from the changed state
  page.press(b.key);
  await page.wait(() => all[0].got.length === 2);
  assert.deepEqual([all[0].ask.o.over, all[0].ask.o.now], [{ [a.key]: { tool: tools[1], rpm: 0, feed: 0 } }, undefined]);
  for (const n of all[0].ask.tools) all[0].one(n, 1);
  assert.deepEqual([page.$('cuts').querySelector('.ways-foot').textContent, all[0].ask.text], ['Counted with your other changes', '']);
  all[0].say({ done: true });
  // and that one changed too: the first is counted anew, with it
  page.lines[1].el.click();
  page.press(a.key);
  await page.wait(() => all[0].got.length === 3);
  assert.deepEqual([Object.keys(all[0].ask.o.over), page.lines[1].on, page.lines[1].says], [[b.key], true, '\u2026']);
  // the one it has now: as it was
  page.lines[0].el.click();
  assert.deepEqual(Object.keys(page.cuts.choices().cam.over), [b.key]);
  page.button(/^Leave it as it was$/).click();
  assert.equal(page.cuts.dirty, false);
  assert.equal(page.lines[0].on, true);
});

test('the rest of the open cut stays: speed, feed, every other tool, left out', opt, async () => {
  const { page, a, soon, all } = await pretend();
  page.press(a.key);
  await soon();
  const field = (n) => page.row(0).querySelectorAll('.num input')[n];
  assert.deepEqual([page.row(0).querySelectorAll('.num').map((e) => e.textContent), Number(field(0).value)], [['Speedrpm', 'Feedin/min'], a.rpm]);
  field(0).value = '1200';
  field(0).fire('change');
  assert.equal(page.cuts.choices().cam.over[a.key].rpm, 1200);
  // (that is no other state for its tools: they come with their own speeds)
  assert.equal(all[0].ended, false);
  // every other tool, behind a button: the list of before
  const more = page.button(/^Other tools$/);
  assert.equal(page.$('cuts').querySelector('[aria-label="Tool"]'), null);
  more.click();
  const pick = page.$('cuts').querySelector('[aria-label="Tool"]');
  assert.deepEqual(pick.querySelectorAll('option').map((o) => o.textContent).slice(0, 2), ['T10 1/16 end mill', 'T1 1/8 end mill']);
  pick.onchange.call(pick, (pick.value = '10'));
  // it is one of the lines now, and is worked out like them; its speed is the planner's
  assert.deepEqual([page.lines.find((q) => q.on).tool, page.cuts.choices().cam.over[a.key], page.button(/^Other tools$/) !== undefined], [10, { rpm: 0, tool: 10, feed: 0, by: page.cuts.choices().cam.over[a.key].by }, true]);
  assert.equal(page.row(0).querySelectorAll('.num').length, 0);
  for (const n of all[0].ask.tools) all[0].one(n, 1);
  all[0].say({ done: true });
  await page.wait(() => all[0].got.length === 2);
  assert.deepEqual(all[0].ask.tools, [10]);
  // left out: no tools to choose, and nothing is worked out
  page.button(/^Leave it out$/).click();
  assert.deepEqual([page.lines.length, all[0].ended], [0, true]);
  page.button(/^Cut it again$/).click();
  assert.equal(page.lines.length > 1, true);
});

test('a tool for the whole job, and the short list: only where the service knows of them', opt, async () => {
  const { page, a, soon } = await pretend();
  page.press(a.key);
  await soon();
  const has = () => ['Use it for this job wherever it fits', 'Keep it on the short list'].map((t) => !!page.button(new RegExp(`^${t}$`)));
  assert.deepEqual(has(), [false, false]);
  // it knows them, and nobody has made a short list yet: the first tool on it would send all others away
  page.levels = null;
  page.cuts.render();
  assert.deepEqual(has(), [true, false]);
  page.levels = { here: [a.tool], reserve: [] };
  page.cuts.render();
  assert.deepEqual(has(), [true, false]);
  const other = page.lines[1].tool;
  page.lines[1].el.click();
  assert.deepEqual(has(), [true, true]);
  page.button(/^Keep it on the short list$/).click();
  assert.deepEqual(page.said, [`short ${other}`]);
  page.button(/^Use it for this job/).click();
  assert.deepEqual([page.cuts.choices().cam.job, has()[0]], [{ first: [other], only: false }, false]);
  page.button(/^Only here/).click();
  assert.deepEqual([page.cuts.choices().cam.job, has()[0]], [undefined, true]);
  page.button(/^Use it for this job/).click();
  await page.sizes.make();
  await page.loading;
  assert.deepEqual(page.posts[0].body.cam.job, { first: [other], only: false });
  // kept with the program: it says so, and can be taken back
  page.press(a.key);
  if (page.lines.find((q) => q.on).tool === other) { page.button(/^Only here/).click(); assert.equal(page.cuts.choices().cam.job, null); }
});

test('no worker, a part that takes long, a new tool table', opt, async (t) => {
  // a browser that has none: the lines are there to choose from
  const { page, a } = await pretend({ worker: () => { throw new Error('none'); } });
  page.press(a.key);
  await page.wait(() => page.asked === 1 && page.lines[1].says === '\u00a0');
  assert.equal(page.$('cuts').querySelector('.ways-foot').textContent, 'This browser can\'t work out what each would change');
  page.lines[1].el.click();
  assert.equal(page.lines[1].on, true);
  assert.equal(page.asked, 1);
  // half a minute and nothing yet: it stops and asks
  const long = await pretend();
  long.page.press(long.a.key);
  await long.soon();
  const real = Date.now;
  t.after(() => { Date.now = real; });
  Date.now = () => real() + 26000;
  await new Promise((r) => { setTimeout(r, 300); });
  Date.now = real;
  assert.equal(long.all[0].ended, true);
  assert.match(long.page.$('cuts').querySelector('.ways-foot').textContent, /^This part takes long to plan/);
  long.page.button(/^Work it out all the same$/).click();
  await long.page.wait(() => long.all.length === 2 && long.all[1].got.length);
  assert.match(long.page.$('cuts').querySelector('.ways-foot').textContent, /^This can take minutes for each tool/);
  Date.now = () => real() + 99000;
  await new Promise((r) => { setTimeout(r, 300); });
  Date.now = real;
  assert.equal(long.all[1].ended, false);
  // the table has changed: what was found is not right any more
  long.all[1].say({ now });
  long.all[1].one(long.page.lines[1].tool, 3);
  assert.equal(long.page.lines[1].says, '3 min longer');
  long.page.table = [...TABLE];
  long.page.cuts.render();
  assert.deepEqual([long.all[1].ended, long.page.lines[1].says], [true, '\u2026']);
  long.page.press(long.a.key);
});

// ---------------------------------------------------------------- found when it was tried to break it
/** all lines of the open cut are known */
const all3 = (w) => { w.say({ now }); for (const n of w.ask.tools) w.one(n, 3); w.say({ done: true }); }, nap = (ms) => new Promise((r) => { setTimeout(r, ms); }), foot = (page) => page.$('cuts').querySelector('.ways-foot').textContent;

test('another material or tool table: what was found before is not shown any more, also when nothing is drawn anew', opt, async () => {
  const { page, a, soon, all } = await pretend();
  page.press(a.key);
  await soon();
  all3(all[0]);
  const [, line, other] = page.lines;
  assert.deepEqual([line.says, other.says], ['3 min longer', '3 min longer']);
  // (chosen on the page for the Python: the program is the same one)
  page.part.cam = { ...page.part.cam, material: 'steel' };
  await page.wait(() => all.length === 2 && all[1].got.length, 3000);
  assert.deepEqual([page.lines[1].says, page.lines[1].el === line.el, all[1].ask.o.material], ['\u2026', true, 'steel']);
  // a tool is taken out while others are worked out: the work with the old table ends
  all[1].say({ now });
  all[1].one(line.tool, 0, { no: true, worse: 'too big' });
  assert.equal(page.lines[1].off, true);
  page.table = TABLE.filter((t) => t.tool !== other.tool);
  await page.wait(() => all.length === 3 && all[2].got.length, 3000);
  assert.deepEqual([all[1].ended, page.lines[1].off, page.lines[1].says, all[2].ask.o.tools.length], [true, false, '\u2026', TABLE.length - 1]);
  // tools were named for the job somewhere else on the page
  page.job = { first: [3], only: false };
  await page.wait(() => all.length === 4 && all[3].got.length, 3000);
  assert.equal(all[2].ended, true);
  page.press(a.key);
});

test('a job that can\'t be made as it is is asked for once for each cut, not again and again', opt, async () => {
  const { page, a, b } = await pretend({ worker: () => ({ postMessage(d) { setTimeout(() => { if (!d.o.now) this.onmessage({ data: { id: d.id, now: { ok: false } } }); this.onmessage({ data: { id: d.id, done: true } }); }, 0); }, terminate() { this.onmessage = () => {}; } }) });
  for (const [i, c] of [a, b].entries()) {
    page.press(c.key);
    await nap(400);
    assert.deepEqual([page.asked, foot(page)], [i + 1, 'What each would change can\'t be worked out now']);
  }
  page.press(b.key);
});

test('what a program that starts breaks off is worked out when it has ended, and what went wrong is tried again when the cut is opened again', opt, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { page, a, soon, all } = await pretend(), real = page.part.apart;
  // the Python that makes the part is stopped by the start
  page.part.apart = async () => { await nap(20); page.waits = 'when the program has ended'; throw new Error('A program started, so the part was not made'); };
  page.press(a.key);
  await page.wait(() => foot(page) === 'when the program has ended');
  page.part.apart = real;
  page.waits = null;
  await soon();
  page.press(a.key);
  // (the program is loaded anew: the part is made again for it)
  const { page: p2, a: a2, soon: soon2, all: all2 } = await pretend(), real2 = p2.part.apart;
  p2.part.apart = async () => { throw new Error('try again in a moment'); };
  p2.press(a2.key);
  await p2.wait(() => /can't be worked out now/.test(foot(p2)));
  p2.part.apart = real2;
  p2.press(a2.key);
  p2.press(a2.key);
  await soon2();
  all3(all2[0]);
  assert.equal(p2.lines[1].says, '3 min longer');
  p2.press(a2.key);
  assert.equal(all.every((w) => w.ended), true);
});

test('the part\'s STEP file is fetched once, not for each cut that is opened; nothing is worked out for a Python that was changed since', opt, async (t) => {
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => { n += 1; return { arrayBuffer: async () => new ArrayBuffer(8) }; });
  const { page, a, b, soon, all } = await pretend({ script: 'units("inch")\npart = step("x.step")\nsetup("top")\n' });
  page.part.step = { name: 'x.step' };
  page.press(a.key);
  await soon();
  page.press(b.key);
  await page.wait(() => all.length === 2 && all[1].got.length);
  page.press(a.key);
  await page.wait(() => all.length === 3 && all[2].got.length);
  assert.deepEqual([n, all[2].ask.o, !!all[2].ask.part], [1, all[0].ask.o, true]);
  page.part.script += '# another one\n';
  await page.wait(() => /can't be worked out now/.test(foot(page)));
  page.press(a.key);
});

test('several out of one plate: what is too big for the machine with this cutter can\'t be chosen, as "Make it" would refuse it', opt, async () => {
  const cam = { copies: { way: 'plate', nx: 2, ny: 2 } }, { page, soon, all } = await pretend({ cam, options: () => [3, 9], fits: (b) => (b.max[0] - b.min[0] > 13 ? 'Too big for the machine' : '') });
  page.press('outline');
  await soon();
  all[0].say({ now });
  // (as the planner has it: test_part_try.mjs)
  for (const [n, x] of [[3, 11.7], [9, 13.8]]) all[0].one(n, 3, { room: { min: [0, 0, -1], max: [x, 7, 0] } });
  assert.deepEqual(page.lines.slice(1).map((q) => [q.tool, q.off]), [[3, false], [9, true]]);
  assert.equal(page.lines[2].says, 'Not with this one: so many are too big for this machine then');
  page.cuts.speeds([{ key: 'outline', tool: 9, rpm: 0, feed: 0 }]);
  await page.wait(() => page.sizes.busy === false);
  assert.deepEqual([page.posts.length, /Too big for the machine/.test(page.$('made').textContent)], [0, true]);
});

test('a tool that was taken out of the shop: said where the program has it, and not to be chosen', opt, async () => {
  const { page, a, soon } = await pretend();
  page.table = TABLE.filter((t) => t.tool !== a.tool && t.tool !== 10);
  page.press(a.key);
  await soon();
  assert.deepEqual([page.lines[0].tool, page.lines[0].says], [a.tool, 'In the program now, but not in the shop any more']);
  page.button(/^Other tools$/).click();
  const list = page.$('cuts').querySelector('[aria-label="Tool"]').querySelectorAll('option').map((o) => Number(/^T(\d+)/.exec(o.textContent)[1]));
  assert.deepEqual([a.choices.includes(10), list.includes(10), list.includes(3)], [true, false, true]);
});

test('another side of a part: how the programs before it leave the piece is asked for once, not for each cut that is opened', opt, async () => {
  const maps = [{ lo: [0, 0, 0], setup: 'top' }], asked = [], { page, a, b, soon, all } = await pretend({ before: async (face) => { asked.push(face); return { maps, names: ['PART'] }; } }), { part, res } = page;
  // (the loaded program is for the front, after the one for the top)
  const front = { name: 'front', face: '-Y', origin: 'corner' };
  res.setups.push(front);
  part.own = { setup: 'front', bounds: part.own.bounds };
  Object.assign(page.program.origin, { other_side: true, based: 'PART', face: '-Y' });
  for (const [i, c] of [a, b, a].entries()) {
    page.press(c.key);
    await page.wait(() => all.length === i + 1 && all[i].got.length);
    assert.deepEqual([all[i].ask.o.setup, all[i].ask.o.piece], ['front', maps]);
  }
  assert.deepEqual(asked, ['-Y']);
  page.press(a.key);
});
