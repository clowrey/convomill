// "Run it in the air first" on the page (page/get-ready/next_air.js), with stand-ins for the page and the service: node --test test_next_air.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function', opt = { skip: !can && 'needs a newer node' };
const { document } = createPage('<div id="air" hidden></div>');
Object.assign(globalThis, { document, addEventListener() {} });
const M = can ? await import(`${S}page/get-ready/next_air.js`) : {};
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const inch = (v) => `${v.toFixed(3)} in`, rest = { h: 0, shift: 0, up: false, from: false, err: '', done: null };
const tick = () => new Promise((done) => { setTimeout(done, 5); });

function page(more = {}) {
  const p = { at: { version: 7, clamps: [], from: 0, mm: false, live: false, ...more }, asked: [], said: [], drawn: 0, answer: { ok: true, plan: { why: '', h: 0.75, least: 0.35, most: 3 } }, s: { air: { ...rest }, prog_version: 7 } };
  p.air = M.createAir({ el, box: document.getElementById('air'), mm: () => p.at.mm, show: inch, post: async (_u, body) => { p.asked.push(body); return p.answer; }, say: (t) => p.said.push(t), version: () => p.at.version,
    clamps: () => p.at.clamps, from: () => p.at.from, live: () => p.at.live, redraw: () => { p.drawn += 1; }, places: () => p.at.places });
  p.rows = () => p.air.rows(p.s);
  p.press = async (t) => { p.rows().querySelectorAll('button').find((b) => t.test(b.textContent)).click(); p.rows(); await tick(); };
  return p;
}

test('nothing is different until it is asked for', opt, () => {
  const p = page();
  assert.deepEqual(p.air.start(p.s), {});
  assert.equal(p.air.on(p.s) || p.air.waits(p.s), false);
  assert.equal(p.air.says(p.s), null);
  assert.deepEqual(p.air.steps(p.s), []);
  assert.equal(p.rows().textContent, 'Run it in the air first');
  p.air.line(p.s);
  assert.equal(document.getElementById('air').hidden, true);
});
test('the height comes from the service, and can be changed within what it said', opt, async () => {
  const p = page({ clamps: [{ z: 0, h: 0.8 }, { z: 0, h: 1.25 }], from: 12 });
  const go = p.press(/^Run it/);
  assert.equal(p.air.waits(p.s), true);                 // no start for real slips in while it is worked out
  assert.equal(p.air.start(p.s), null);
  await go;
  assert.deepEqual(p.asked, [{ action: 'air', do: 'plan', line: 12, top: 1.25, mm: false }]);
  assert.deepEqual(p.air.start(p.s), { air: 0.75, top: 1.25, mm: false });
  const inp = p.rows().querySelector('input');
  assert.equal(inp.value, '0.75');
  for (const bad of ['0.3', '3.1', 'x', '', '-1']) { inp.type(bad); assert.equal(p.air.start(p.s), null, bad); }
  assert.match(p.said.at(-1), /0\.350 in to 3\.000 in/);
  inp.type('1 1/2');
  assert.equal(p.air.start(p.s).air, 1.5);
  await p.press(/for real/);
  assert.deepEqual(p.air.start(p.s), {});
});
test('another program or other clamps: how high is asked anew, and nothing starts meanwhile', opt, async () => {
  const p = page();
  await p.press(/^Run it/);
  p.at.version = 8;
  assert.equal(p.air.on(p.s), false);
  assert.equal(p.air.start(p.s), null);
  p.rows();
  await tick();
  assert.equal(p.asked.length, 2);
  assert.equal(p.air.on(p.s), true);
});
test('millimetres', opt, async () => {
  const p = page({ mm: true });
  p.answer.plan = { why: '', h: 21 / 25.4, least: 8.9 / 25.4, most: 76 / 25.4 };
  await p.press(/^Run it/);
  const inp = p.rows().querySelector('input');
  assert.equal(inp.value, '21');
  assert.match(p.rows().textContent, /Higher by, mm/);
  inp.type('25.4');
  assert.ok(Math.abs(p.air.start(p.s).air - 1) < 1e-9);
});
test('where it can\'t, it says why, and the cut for real is there again', opt, async () => {
  const p = page();
  p.answer = { ok: false, message: 'There is no room to run it in the air' };
  await p.press(/^Run it/);
  assert.equal(p.rows().textContent, 'There is no room to run it in the air');
  assert.deepEqual(p.air.start(p.s), {});
});
test('the rest of a run in the air is never a start for real', opt, async () => {
  const p = page({ from: 30 });
  p.s.air.from = true;
  assert.equal(p.air.waits(p.s), true);
  assert.equal(p.air.start(p.s), null);
  p.rows();
  await tick();
  assert.equal(p.air.start(p.s).air, 0.75);
  assert.doesNotMatch(p.rows().textContent, /for real/);
  p.answer = { ok: false, message: 'no' };
  p.at.from = 31;
  p.rows();
  await tick();
  assert.equal(p.air.start(p.s), null);
});
test('the line over every view follows the machine, not what was pressed', opt, () => {
  const p = page(), box = document.getElementById('air'), at = (air, live) => { p.at.live = live; p.air.line({ air: { ...rest, ...air } }); return box.hidden ? '' : box.textContent; };
  assert.equal(at({ h: 0.75, shift: 0.75 }, true), 'In the air: everything runs 0.750 in higher');
  assert.match(at({ h: 0.75, shift: 0.75, up: true }, true), /goes up first/);
  assert.match(at({ h: 0.75, shift: 0.75 }, false), /^Still in the air: everything runs 0\.750 in higher\. It is put back as soon as/);
  assert.match(at({ h: 0.75, shift: 0.75, err: 'no power' }, false), /could not be put back: no power/);
  assert.equal(at({ shift: 1.2 }, false), 'Everything runs 1.200 in higher than the zeros say');
  assert.equal(at({ shift: -1.2 }, false), 'Everything runs 1.200 in lower than the zeros say');
  assert.equal(at({}, false), '');
});
test('a shift nobody knows of is a step of its own', opt, async () => {
  const p = page(), [step] = p.air.steps({ air: { ...rest, shift: 1.2 } });
  assert.equal(step.done, false);
  assert.match(step.tell, /1\.200 in higher .* wrong height/);
  await step.act[1]();
  assert.deepEqual(p.asked, [{ action: 'air', do: 'back' }]);
  assert.deepEqual(p.air.steps({ air: { ...rest, h: 1.2, shift: 1.2 } }), []);         // ours goes away by itself
});
test('after it: the question, for this program only', opt, async () => {
  const p = page(), done = (d) => p.air.said({ prog_version: 7, air: { ...rest, done: d } });
  assert.equal(done({ ok: true, version: 7, text: '' }), 'The run in the air is done. Now for real?');
  assert.match(done({ ok: false, version: 7, text: 'It was stopped before its end' }), /nothing is cut\. It was stopped before its end\./);
  assert.equal(done({ ok: true, version: 6, text: '' }), '');
  assert.equal(done(null), '');
  await p.press(/^Run it/);
  const was = { air: { ...rest, h: 0.75 } };
  p.at.live = true;
  assert.equal(p.air.over(was, p.s), false);
  p.at.live = false;
  assert.equal(p.air.over({ air: rest }, p.s), false);
  assert.equal(p.air.over(was, p.s), true);
  assert.deepEqual(p.air.start(p.s), {});               // the next start is for real
});
test('at the stop for the clamps they can stay', opt, () => {
  const p = page({ live: true }), s = { air: { ...rest, h: 1 }, paused: true };
  assert.match(p.air.says(s, true)[2], /can stay/);
  assert.match(p.air.says(s, false)[2], /reset to give up/);
  assert.equal(p.air.says({ ...s, tool_change: true }), null);
});
test('the page: only the end of a real cut asks for a new block', () => {
  const js = fs.readFileSync(new URL('../../../page/page.js', import.meta.url), 'utf8'), end = js.indexOf('if (cutting && air.over(was, s))'), block = js.indexOf('newBlock(ready);');
  assert.ok(end > 0 && block > end);
  assert.match(js.slice(end, end + 200), /cutting = false;.*return/);
});
test('no room: after the zero or a length was set anew it can be asked for again', opt, async () => {
  const p = page({ places: ['1.000', 4] });
  p.answer = { ok: true, plan: null, message: 'There is no room to run it in the air' };
  await p.press(/^Run it/);
  assert.match(p.rows().textContent, /no room/);
  assert.equal(p.rows().querySelectorAll('button').length, 0);
  p.at.places = ['2.030', 4];
  assert.equal(p.rows().textContent, 'Run it in the air first');
});
