// The stream of states (page/link.js), and the button that starts the machine (page/run/cut_button.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { listen, SILENT_MS, DOUBT_MS, seen } from '../../page/link.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
function stream() {
  const all = [], got = [];
  let clock = 0, tick = () => {};
  globalThis.EventSource = class { constructor() { this.on = {}; all.push(this); } addEventListener(n, f) { this.on[n] = f; } close() { this.closed = true; } };
  listen('/x', { state: (s) => got.push(s.n), lost: () => got.push('lost'), now: () => clock, every: (f) => { tick = f; } });
  return { all, got, pass: (ms) => { clock += ms; tick(); } };
}

test('silence is a lost link, and the stream is opened again', () => {
  const s = stream();
  s.all[0].onmessage({ data: '{"n":1}' });
  s.all[0].on.ping();
  s.pass(SILENT_MS - 1);
  assert.deepEqual(s.got, [1]);
  s.pass(2);
  assert.deepEqual(s.got, [1, 'lost']);
  assert.ok(s.all[0].closed && s.all.length === 2);
  s.pass(SILENT_MS + 1);
  assert.deepEqual([s.got, s.all.length], [[1, 'lost'], 3]);          // still lost: said once, tried again
  s.all[2].onmessage({ data: '{"n":2}' });
  assert.deepEqual(s.got, [1, 'lost', 2]);
  s.all[2].on.ping();
  s.pass(SILENT_MS + 1);
  assert.equal(s.got.at(-1), 'lost');
});

test('a service that never pings (the offline build) is not taken for lost', () => {
  const s = stream();
  s.all[0].onmessage({ data: '{"n":1}' });
  s.pass(60000);
  assert.deepEqual([s.got, s.all.length], [[1], 1]);
});

test('whether the state is that of this moment: not before one is there, not in a silence, not after the phone slept', () => {
  const said = [], all = [];
  let clock = 0, tick, seen;
  globalThis.document = { hidden: false, addEventListener: (_n, f) => { seen = f; } };
  globalThis.EventSource = class { constructor() { this.on = {}; all.push(this); } addEventListener(n, f) { this.on[n] = f; } close() {} };
  try {
    listen('/x', { state: () => said.push('state'), lost: () => said.push('lost'), known: (on) => said.push(on), now: () => clock, every: (f) => { tick = f; } });
    const now = () => said.splice(0), es = all[0];
    es.on.ping();
    assert.deepEqual(now(), [false]);                                    // a word, but no state yet
    es.onmessage({ data: '{"n":1}' });
    assert.deepEqual(now(), ['state', true]);                            // the state first: nobody is sure with the one before it
    clock += DOUBT_MS - 1; tick();
    assert.deepEqual(now(), []);
    clock += 2; tick(); tick();
    assert.deepEqual(now(), [false]);
    es.on.ping();
    assert.deepEqual(now(), [true]);
    es.onerror();
    assert.deepEqual(now(), [false]);                                    // at once, not when it is given up
    es.onmessage({ data: '{"n":2}' });
    assert.deepEqual(now(), ['state', true]);
    globalThis.document.hidden = true; seen();
    assert.deepEqual(now(), []);
    globalThis.document.hidden = false; seen();                          // the clock may have stood still meanwhile
    assert.deepEqual(now(), [false]);
    es.on.change({ data: '{"n":3}' });
    assert.deepEqual(now(), ['state', true]);
    clock += SILENT_MS + 1; tick();
    assert.deepEqual(now(), [false, 'lost']);
    all[0].on.ping();                                                    // the old stream says nothing any more
    assert.deepEqual(now(), []);
  } finally { delete globalThis.document; }
});

test('only what changed is sent, and the page gets all of it', () => {
  const s = stream(), got = [];
  let clock = 0, tick, seen;
  globalThis.document = { hidden: false, addEventListener: (_n, f) => { seen = f; } };
  try {
    listen('/x', { state: (q) => got.push(q), lost() {}, now: () => clock, every: (f) => { tick = f; } });
    const es = s.all.at(-1), change = (q) => es.on.change({ data: JSON.stringify(q) });
    change({ line: 9 });                                                   // before the first whole one there is nothing to change
    assert.equal(got.length, 0);
    es.onmessage({ data: '{"line":1,"interp":"IDLE","sim":{"on":false,"pos":null}}' });
    change({ line: 2 });
    assert.deepEqual(got.at(-1), { line: 2, interp: 'IDLE', sim: { on: false, pos: null } });
    assert.deepEqual(got[0].line, 1);                                      // the one before is left as it was
    // nobody looks: moves once a second, everything else at once
    globalThis.document.hidden = true;
    clock = 10;
    for (let i = 3; i < 9; i += 1) change({ line: i, sim: { on: false, pos: [i] } });
    assert.equal(got.length, 2);
    change({ interp: 'PAUSED' });
    assert.deepEqual([got.length, got[2].line, got[2].interp], [3, 8, 'PAUSED']);
    change({ sim: { on: true, pos: [1] } });
    assert.equal(got.length, 4);
    change({ line: 10 });
    clock = 1010;
    tick();
    assert.deepEqual([got.length, got.at(-1).line], [5, 10]);
    tick();
    assert.equal(got.length, 5);
    change({ line: 11 });
    globalThis.document.hidden = false;
    seen();
    assert.deepEqual([got.length, got.at(-1).line], [6, 11]);
  } finally { delete globalThis.document; }
});

test('an error is told after a moment, not when the next state is there at once', async () => {
  const s = stream();
  s.all[0].onerror();
  s.all[0].onmessage({ data: '{"n":1}' });
  await wait(1300);
  assert.deepEqual(s.got, [1]);
  s.all[0].onerror();
  await wait(1300);
  assert.deepEqual(s.got, [1, 'lost']);
});

test('a hold is only for what the button said when it was pressed', async () => {
  globalThis.addEventListener ||= () => {};
  globalThis.document = { addEventListener() {} };
  const { createCutButton, HOLD_MS } = await import('../../page/run/cut_button.js');
  for (const [later, starts] of [['Hold to continue', 1], ['Hold to cut', 0]]) {
    const on = {}, b = { classList: { add() {}, remove() {}, toggle() {} }, dataset: {}, firstElementChild: {}, addEventListener: (n, f) => { on[n] = f; } };
    let text = 'Hold to continue', n = 0;
    createCutButton(b, { now: () => ({ kind: 'hold', text }), start: () => { n += 1; }, stop() {} });
    on.pointerdown({});
    text = later;
    await wait(HOLD_MS + 60);
    assert.equal(n, starts, later);
  }
});

test('a machine that counts in mm: every page gets its places and its feed in inches, also out of a change', () => {
  const got = [], all = [];
  globalThis.EventSource = class { constructor() { this.on = {}; all.push(this); } addEventListener(n, f) { this.on[n] = f; } close() {} };
  listen('/x', { state: (s) => got.push([s.pos_work, s.dtg, s.feed_rate, s.pos_mach].flat().map((v) => +v.toFixed(6))), lost: () => {}, now: () => 0, every: () => {} });
  const whole = { t: 5, machine_metric: true, pos_work: [25.4, 0, 254], pos_mach: [50.8, 0, 0], dtg: [2.54, 0, 0], feed_rate: 508 };
  all[0].onmessage({ data: JSON.stringify(whole) });
  assert.deepEqual(got.at(-1), [1, 0, 10, 0.1, 0, 0, 20, 2, 0, 0]);
  all[0].on.change({ data: '{"t":6,"pos_work":[12.7,0,0]}' });
  assert.deepEqual(got.at(-1), [0.5, 0, 0, 0.1, 0, 0, 20, 2, 0, 0], 'what did not change is not divided once more');
  all[0].onmessage({ data: JSON.stringify({ ...whole, machine_metric: false }) });
  assert.deepEqual(got.at(-1).slice(0, 3), [25.4, 0, 254]);
});

test('the time of the service as it was heard last, in a state, a change or a ping', () => {
  const all = [];
  globalThis.EventSource = class { constructor() { this.on = {}; all.push(this); } addEventListener(n, f) { this.on[n] = f; } close() {} };
  listen('/x', { state: () => {}, lost: () => {}, now: () => 0, every: () => {} });
  all[0].onmessage({ data: '{"t":100.5}' });
  assert.equal(seen(), '100.5');
  all[0].on.change({ data: '{"t":101,"line":2}' });
  assert.equal(seen(), '101');
  all[0].on.change({ data: '{"fresh":false}' });
  assert.equal(seen(), '101');
  all[0].on.ping({ data: '103.25' });
  assert.equal(seen(), '103.25');
  all[0].on.ping({ data: '' });          // (a service from before: rather nothing than a time that gets old)
  assert.equal(seen(), '');
});
