// The whole page (tests/helpers/page_run.mjs) with states of a real mill, as testers met them: one that counts in mm, a run that an E-stop ends, a spindle that turns slower than the program asks,
// a tool change whose tool has its length in the table.   node --test tests/page/test_page_on_a_mill.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { runPage, serveDemo } from '../helpers/page_run.mjs';

test('the page beside a mill', async (t) => {
  const service = await serveDemo();
  t.after(() => { service.end(); setTimeout(() => process.exit(process.exitCode || 0), 300).unref(); });
  const p = await runPage(service), $ = (id) => document.getElementById(id), app = () => globalThis.nextApp;
  const demo = await service.state(), s0 = { ...demo, sim: { ...demo.sim, on: false, active: false }, estop: false, machine_on: true, all_homed: true, homed: [true, true, true], interp: 'IDLE', paused: false, tool_change: false };
  p.state(s0);
  await p.wait(() => p.asked.includes('GET /api/part') && $('prog-name').textContent !== 'No program' && $('files').textContent.includes('G-code'));

  await t.test('one that counts in mm: its places are shown as they are, and once', () => {
    app().showView('machine');
    const inch = !/mm/.test($('pos-head').textContent), k = inch ? 1 : 25.4, show = (id) => Number($(id).textContent) * 25.4 / k;
    p.state({ ...s0, machine_metric: true, pos_work: [100, 60, 200], pos_mach: [110, 70, 390], dtg: [0, 0, 12.7], feed_rate: 254 });
    for (const [id, mm] of [['wx', 100], ['wy', 60], ['wz', 200], ['gz', 12.7]]) assert.ok(Math.abs(show(id) - mm) < 0.01, `${id}: ${$(id).textContent}`);
    assert.match($('f-feed').textContent, inch ? /10\.0 in\/min/ : /254\.0 mm\/min/);
    p.state({ ...s0, machine_metric: false, pos_work: [4, 2, 8], pos_mach: [4, 2, 8] });
    assert.ok(Math.abs(show('wx') - 101.6) < 0.01);
  });

  const runs = { ...s0, interp: 'READING', run_over: false, live_seg: { idx: 3, t: 0.5 }, feed_rate: 10 };
  const ended = async (last) => { p.state(s0); p.state(runs); p.state(runs); assert.equal($('b-main').textContent, 'Stop'); for (const q of last) p.state(q); await new Promise((r) => { setTimeout(r, 30); }); return $('b-main').textContent; };
  await t.test('a run that an E-stop ends is not done, though LinuxCNC stands still before it says that the E-stop is on', async () => {
    assert.notEqual(await ended([{ ...s0, run_over: false }, { ...s0, run_over: false, estop: true, machine_on: false }]), 'Cut another');
    assert.doesNotMatch($('said').textContent, /Done/);
  });
  await t.test('one that came to its end is', async () => {
    assert.equal(await ended([{ ...s0, run_over: true }]), 'Cut another');
    p.state({ ...s0, prog_version: s0.prog_version });
  });

  await t.test('Z on the raw top counts in what is faced off, until somebody says that it is faced already', async () => {
    p.state({ ...s0, tool_in_spindle: 0 });
    app().showView('ready');
    const says = () => $('checks').textContent, press = (text) => { const b = $('checks').querySelectorAll('button').find((q) => q.textContent === text); assert.ok(b, `${text}: ${says()}`); return b.onclick(); };
    if (!/raw top/.test(says())) $('checks').querySelectorAll('button').find((q) => /Zero$/.test(q.textContent)).onclick();
    assert.match(says(), /raw top/);
    await press('The top is faced already');
    assert.doesNotMatch(says(), /touch(es)? the raw top/);
    await press('The raw top is still on it');
    assert.match(says(), /raw top/);
  });

  await t.test('a tool whose length is in the table goes in without being measured again, for whoever says so', async () => {
    const tools = await (await fetch('/api/tools')).json(), long = tools.tools.find((q) => Math.abs(q.z_offset) > 0);
    const at = { ...s0, interp: 'WAITING', tool_change: true, change_there: false, tool_change_number: long ? long.tool : tools.tools[0].tool, lengths: { ...s0.lengths, stop: 12, known: [] } };
    p.state(at);
    assert.match($('b-main').textContent, /^Measure T\d+$/);
    if (!long) return;               // (the demo's table has no lengths)
    assert.deepEqual([$('b-measure').hidden, $('b-measure').textContent], [false, 'Its length is in the tool table']);
    $('b-measure').onclick();
    assert.match($('b-main').textContent, /is in: hold$/);
  });

  await t.test('a spindle that turns slower than the program asks: it is said, with a button to make it again', async () => {
    p.state(s0);
    app().showView('make');
    const says = () => $('files').textContent, buttons = () => $('files').querySelectorAll('button').map((b) => b.textContent);
    assert.match(says(), /turns up to \d+ rpm and counts on a motor of 5 hp: that yours can is assumed/);
    assert.ok(buttons().includes('Make it again') || buttons().includes('Bring in my tools'));
    // only the top speed is typed: the motor is still assumed
    const r = await (await fetch('/api/tools', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'spindle', hp: 5, full: 3750, low: 420, top: 500, assumed: true }) })).json();
    assert.deepEqual([r.ok, r.tools.max_rpm, r.tools.spindle.assumed], [true, 500, true]);
    p.state({ ...s0, tools_version: `${s0.tools_version}x` });
    await p.wait(() => /your spindle 500/.test(says()));
    assert.match($('card').textContent, /This program turns up to \d+ rpm, your spindle 500\. It would turn slower and feed on as fast/);
    assert.ok(buttons().includes('Make it again') && $('card').querySelectorAll('button').some((b) => /^Make it again/.test(b.textContent)));
    assert.match(says(), /counts on a motor of 5 hp: that yours can is assumed/);
    assert.doesNotMatch(says(), /turns up to \d+ rpm and counts/);
    app().showView('shop');
    assert.match($('tl-power').textContent, /5 hp .*\(assumed: say what yours is\), 500 rpm at most/);
    assert.equal($('tl-spindle').querySelector('[name=hp]').value, '');
  });
  assert.deepEqual(p.errors.map(String), []);
});
