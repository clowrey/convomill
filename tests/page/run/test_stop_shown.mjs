// When the bar of a phone may go without its E-STOP (page/run/stop_shown.js): only for a state that is known, whole, and says that nothing moves.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stopAway, createStopShown, QUIET, STAYS_MS } from '../../../page/run/stop_shown.js';

const read = (name) => fs.readFileSync(fileNamed(name), 'utf8');
const still = { fresh: true, real: false, estop: false, machine_on: true, interp: 'IDLE', paused: false, tool_change: false, moving: false, coolant: false, spindle_dir: 'STOP',
  sim: { on: false, active: false, held: false }, probe: { busy: false }, setter: { busy: false }, inspect: { busy: false }, check: { busy: false }, air: { up: false } };
const at = (change = {}, o = {}) => stopAway({ ...still, ...change }, { known: true, view: 'make', ...o });

test('it goes only from a machine that stands still', () => {
  assert.equal(at(), true);
  assert.equal(at({ machine_on: false }), true);
  assert.equal(at({ sim: { on: true, active: false, held: false, done: true } }), true);          // tried, and over
  const busy = { 'a program runs': { interp: 'READING' }, 'it waits': { interp: 'WAITING' }, 'it is held': { interp: 'PAUSED' }, 'it is stopped at a turn or the clamps': { paused: true }, 'it waits for a tool': { tool_change: true },
    'a try-run': { sim: { on: true, active: true, held: false } }, 'a try-run that is held': { sim: { on: true, active: true, held: true } }, 'clockwise': { spindle_dir: 'CW' }, 'the other way': { spindle_dir: 'CCW' }, coolant: { coolant: true },
    'jogged, homed, a typed command': { moving: true }, probing: { probe: { busy: true } }, 'a tool is measured': { setter: { busy: true } }, 'the part is measured': { inspect: { busy: true } }, 'the machine is checked': { check: { busy: true } },
    'put back after a run in the air': { air: { up: true } }, 'E-stop is pressed': { estop: true }, 'pressed, power off': { estop: true, machine_on: false } };
  for (const [name, change] of Object.entries(busy)) assert.equal(at(change), false, name);
});
test('a real machine keeps it as long as its power is on, and one that is not known to be pretended is real', () => {
  assert.equal(at({ real: true }), false);
  assert.equal(at({ real: undefined }), false);
  assert.equal(at({ real: true, machine_on: false }), true);
  assert.equal(at({ real: true, machine_on: undefined }), false);
  assert.equal(at({ real: true, machine_on: false, moving: true }), false);
});
test('a state that the service can no longer stand for makes nobody sure, though the link is alive', () => {
  for (const fresh of [false, undefined, null, 'true', 1]) for (const on of [true, false]) assert.equal(at({ fresh, machine_on: on }), false, `${fresh}, power ${on}`);
  assert.equal(at({ fresh: false, real: true, machine_on: false }), false);
  const p = button();
  p.shown.tell({ view: 'make', s: still, known: true }); assert.ok(!p.there());
  p.shown.tell({ s: { ...still, fresh: false } }); p.shown.tell({ known: true }); assert.ok(p.there());      // (a ping says only that the service is there)
  p.shown.tell({ s: still }); assert.ok(!p.there());
});
test('whatever is not known counts as moving', () => {
  assert.equal(stopAway(null, { known: true, view: 'make' }), false);
  assert.equal(stopAway({}, { known: true, view: 'make' }), false);
  for (const known of [false, undefined, null, 1]) assert.equal(at({}, { known }), false, String(known));
  const { machine_on: _on, ...needed } = still;                          // (whether a pretended machine has power does not matter)
  for (const k of Object.keys(needed)) for (const odd of [undefined, null, 'x']) assert.equal(at({ [k]: odd }), false, `${k}: ${odd}`);
  for (const k of ['active', 'held']) assert.equal(at({ sim: { ...still.sim, [k]: undefined } }), false, k);
});
test('it stays where the machine is moved by hand, and on every page that nobody thought of', () => {
  const views = [...read('page.html').matchAll(/class="tab"[^>]*data-for="(\w+)"/g)].map((m) => m[1]);
  assert.ok(views.length > 10);
  for (const v of ['ready', 'machine', 'check', 'first', 'something-new', undefined]) assert.equal(at({}, { view: v }), false, v);
  for (const v of QUIET) assert.ok(views.includes(v), v);                // (no name of a page that is gone)
  const moves = /data-(?:jog|check-jog|spdl|cool|zero-axis)\b|id="(?:jog[\w-]*|mdi|m-power|checks|check)"/;          // what moves it, or could
  for (const part of read('page.html').split(/(?=<section class="tab")/).slice(1)) { const v = /data-for="(\w+)"/.exec(part)[1]; if (moves.test(part.split('</section>')[0])) assert.ok(!QUIET.has(v), v); }
});

function button(o = {}) {
  let clock = 10000, timer = null;
  const set = new Set(), b = { classList: { toggle(n, on) { if (on) set.add(n); else set.delete(n); } } };
  const shown = createStopShown(b, { now: () => clock, later: (f, ms) => { timer = [f, clock + ms]; return 1; }, ...o });
  return { shown, there: () => !set.has('away'), pass(ms) { clock += ms; if (timer && clock >= timer[1]) { const [f] = timer; timer = null; f(); } } };
}
test('the button: there from the start, gone when it is sure, back with the very state that says so', () => {
  const p = button();
  assert.ok(p.there());
  p.shown.tell({ view: 'make' }); assert.ok(p.there());                  // nothing heard of the machine yet
  p.shown.tell({ s: still }); assert.ok(p.there());
  p.shown.tell({ known: true }); assert.ok(!p.there());
  p.shown.tell({ s: { ...still, interp: 'READING' } }); assert.ok(p.there());
  p.shown.tell({ s: still }); assert.ok(!p.there());
  p.shown.tell({ known: false }); assert.ok(p.there());                  // the link is lost
  p.shown.tell({ known: true }); assert.ok(!p.there());
  // a state it can't read
  p.shown.tell({ s: { ...still, get sim() { throw new Error('odd'); } } }); assert.ok(p.there());
});
test('for a moment after a page to move it by hand was left it stays: what was started there is in no state yet', () => {
  const p = button();
  p.shown.tell({ view: 'machine', s: still, known: true }); assert.ok(p.there());
  p.pass(60000);
  p.shown.tell({ view: 'make' }); assert.ok(p.there());
  p.pass(STAYS_MS - 100); p.shown.tell({ s: still }); assert.ok(p.there());
  p.pass(200); assert.ok(!p.there());                                    // by itself, without news
  p.shown.tell({ view: 'machine' }); assert.ok(p.there());
  p.shown.tell({ view: 'make' }); p.pass(100); p.shown.tell({ s: { ...still, moving: true } }); p.pass(STAYS_MS + 500); assert.ok(p.there());
});
test('with a command it is there before the machine can have heard of it', () => {
  const p = button();
  p.shown.tell({ view: 'make', s: still, known: true }); assert.ok(!p.there());
  p.shown.sent(); assert.ok(p.there());
  p.shown.tell({ s: still }); assert.ok(p.there());                      // a state from before it
  p.pass(STAYS_MS + 10); assert.ok(!p.there());                          // nothing came of it
  p.shown.sent(); p.shown.tell({ s: { ...still, interp: 'READING' } }); p.pass(STAYS_MS + 10); assert.ok(p.there());
  const page = read('page.js'), at = page.indexOf('async function cmd(');
  assert.match(page.slice(at, at + 200), /stopShown\.sent\(\);.*\n\s*const r = await post\('\/api\/cmd'/);
});
test('only a phone hides it, and nothing else in the bar moves for it', () => {
  const css = read('next_sections.css'), rules = [...css.matchAll(/[^\n]*#b-estop\.away[^\n]*/g)].map((m) => m[0]);
  assert.equal(rules.length, 1);
  assert.match(rules[0], /^@media \(max-width: 760px\) \{/);
  assert.match(rules[0], /#b-estop\.away \{ display: none; \}/);
  assert.match(rules[0], /\.prog-btn \{ order: -2; \} #top #b-estop \{ order: -1; \}/);
  assert.doesNotMatch(read('page.html').match(/<button id="b-estop"[^>]*>/)[0], /away|hidden/);       // before anything runs, and if nothing does, it is there
});
