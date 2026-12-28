// node --test tests/page/cuts/test_next_load.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage } from '../../helpers/fake_page.mjs';
import { AIR, EASY, WORKS, FULL, TOO_MUCH, UNKNOWN, NO_SIZE, NOT_KNOWN, SPEED } from '../../../planner/speeds-and-feeds/load_along.js';
import { timeline } from '../../../planner/read-program/next_steps.js';
import { showLine } from '../../../planner/read-program/whole_view.js';
import { LOAD_COLOURS, LOAD_RGB, LOAD_WORDS } from '../../../simulator/load_colours.js';

globalThis.matchMedia ||= () => ({ matches: false });
const { airWords, cutWords, placeWords, bandOf, createLoad } = await import('../../../page/cuts/next_load.js');
const len = (v) => `${+v.toFixed(3)} in`, feed = (v) => `${v} in/min`, along = { start: [0, 0, -0.2], end: [2, 0, -0.2], feed_ipm: 12 }, down = { start: [0, 0, 0], end: [0, 0, -0.2], feed_ipm: 5 };

test('shares in words', () => assert.deepEqual([0.01, 0.1, 0.24, 0.33, 0.5, 0.75, 0.97].map(airWords), ['hardly any of it', 'a tenth of it', 'a quarter of it', 'a third of it', 'half of it', 'three quarters of it', 'nearly all of it']));
test('a cut in the list: its share in the air and its hardest moment', () => {
  const by = (o) => Object.assign(new Float64Array(6), o), sum = (o, peak) => ({ minutes: 2, by: by(o), peak });
  assert.deepEqual(cutWords(sum({ [AIR]: 0.2, [WORKS]: 1.8 }, 0.9)), { text: 'A tenth of it in the air. Hardest: at its limit', kind: FULL });
  assert.deepEqual(cutWords(sum({ [AIR]: 2 }, 0)), { text: 'All of it in the air', kind: AIR });
  assert.equal(cutWords(sum({ [UNKNOWN]: 2 }, 0)), null); assert.equal(cutWords(null), null);
});
test('a place on the way: how hard, how wide and deep, the feed', () => {
  assert.deepEqual(placeWords(along, { load: 0.62, wide: 0.05, deep: 0.5 }, len, feed), { kind: WORKS, how: 'Working: 62 % of what it stands', cuts: 'Cuts 0.05 in wide, 0.5 in deep, 12 in/min' });
  assert.equal(placeWords(along, { load: 1.2, wide: 0.5, deep: 0.5 }, len, feed).how, 'At its limit: all of what it stands');
  assert.equal(placeWords(along, { load: 1.7, wide: 0.5, deep: 0.5, spun: 1 }, len, feed).how, 'Too much: 1.7 times what the spindle should give');
  assert.equal(placeWords(down, { load: 0.7, wide: 0.25, deep: 0.01 }, len, feed).cuts, 'Straight down, 0.25 in wide, 5 in/min');
  assert.equal(placeWords(along, { load: 0, wide: 0, deep: 0 }, len, feed).how, 'In the air: it cuts nothing here');
  // a tap, a thread mill, a T-slot cutter: what can be reckoned, and that the rest is not
  assert.deepEqual(placeWords(along, { load: 0.5, wide: NO_SIZE, deep: 0 }, len, feed), { kind: WORKS, how: 'Working: 50 % of what it stands, by its speed and feed', cuts: 'How much metal it takes is not reckoned, 12 in/min' });
  assert.equal(placeWords(down, { load: 1.7, wide: NO_SIZE, deep: SPEED }, len, feed).how, 'Too much: 1.7 times what it stands, by its speed');
  assert.match(placeWords(along, { load: NOT_KNOWN, wide: 0, deep: 0 }, len, feed).how, /not in the tool table/);
});
test('every kind has a color and a word of its own', () => { assert.equal(new Set(Object.values(LOAD_COLOURS)).size, 6); assert.equal(new Set(Object.values(LOAD_WORDS)).size, 6); assert.equal(LOAD_RGB.length, 6); });

// four moves of a minute each: a rapid, light, half in the air and half at work, and too much for a tenth of it
const segments = [['rapid', 0], ['feed', 1], ['feed', 2], ['feed', 3]].map(([type, i]) => ({ index: i, line: 10 + i, type, tool: 1, start: [i, 0, 0], end: [i + 1, 0, 0], feed_ipm: 1, rpm: 10, turns: 10 }));
const found = { first: Uint32Array.from([0, 1, 2, 4, 6]), till: Float32Array.from([1, 1, 0.5, 1, 0.1, 1]), load: Float32Array.from([0, 0.1, 0, 0.6, 2, 0.1]), wide: new Float32Array(6), deep: new Float32Array(6), spun: new Uint8Array(6), unknown: [], cell: 0.01 };
test('the band along the time line: what most of each dot is, and what is too much is never lost', () => {
  const line = timeline(segments), band = (n, show = showLine(line)) => [...bandOf(n, line, show, found, (i) => segments[i].type === 'rapid')];
  assert.deepEqual(band(4), [AIR, EASY, AIR, TOO_MUCH]);
  assert.deepEqual(band(8), [AIR, AIR, EASY, EASY, AIR, WORKS, TOO_MUCH, EASY]);
  // with a turn after the second move: a gap in it
  const with1 = band(40, showLine(line, [{ from: 0 }, { from: 2 }]));
  assert.ok(with1.includes(255)); assert.equal(with1.filter((k) => k === AIR).length > 10, true); assert.equal(with1[0], AIR); assert.equal(with1.at(-1), EASY);
});

test('on the page: reckoned once, told to the view and the list; the button turns the colors on, and a press says what is there', async () => {
  const { document: doc } = createPage('<div id="scale"></div><canvas id="band"></canvas><button id="b"></button><div id="view"></div>'), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, at = (id) => doc.getElementById(id);
  let asked = 0, changed = 0, pick = null; const told = [], kept = new Map(), program = { title: 'A', version: 1, result: { segments }, workpiece: { min: [0, -1, -1], max: [4, 1, 0], estimated: true } };
  globalThis.Worker = class { constructor() { asked += 1; } postMessage() { setTimeout(() => this.onmessage({ data: { done: found } }), 400); } terminate() {} };
  at('band').getContext = () => ({ fillRect() {} });
  const stage = { showing: 'stock', stations: [], line: timeline(segments), shown: showLine(timeline(segments)), setLoad: (f, on) => told.push([!!f, on]), onLoadPick: (f) => { pick = f; }, loadAt: () => null };
  const load = createLoad({ scale: at('scale'), band: at('band'), button: at('b') }, { el, keep: { get: (k, v) => kept.get(k) ?? v, set: (k, v) => kept.set(k, v) }, stage, view: at('view'), program: () => program, shown: () => true, known: async () => {}, inputs: () => ({ tools: [{ tool: 1, diameter: 0.5 }], material: 'aluminum', sure: false }), toolName: () => '1/2 end mill', cutOf: (l) => (l === 13 ? 'Slot' : ''), len, feed, changed: () => { changed += 1; }, stock: async () => { stage.showing = 'stock'; } });
  assert.equal(at('scale').hidden, true);
  await load.set(true);
  // (asked again while it is reckoned: it goes on, and is not begun anew)
  setTimeout(() => load.look(), 62);
  const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => { setTimeout(r, 10); }); assert.ok(f()); };
  await until(() => load.found);
  assert.deepEqual(told.at(-1), [true, true]); assert.equal(changed, 1); assert.equal(at('band').hidden, false);
  assert.match(at('scale').textContent, /in the airlightworkingat its limittoo much.*The block is guessed from the moves, reckoned as if it were aluminum/);
  assert.deepEqual(load.says([13]), { text: 'Hardly any of it in the air. Hardest: too much', colour: LOAD_COLOURS[TOO_MUCH] }); assert.equal(load.says([99]), null);
  assert.deepEqual(load.tooMuch().map((q) => [q.tool, q.load.toFixed(0), q.line]), [[1, '2', 13]], 'which cutter works too hard, and where, for the first page');
  assert.equal(pick({ i: 3, t: 0.05 }), true); assert.match(at('scale').textContent, /Too much: 2 times what it stands.*T1 1\/2 end mill, Slot/); assert.equal(pick(null), false);
  // (a mouse has only to point: what it presses is for the part)
  const press = (pointerType) => { const e = new Event('pointerdown'); e.pointerType = pointerType; at('view').dispatchEvent(e); };
  press('mouse'); assert.equal(pick({ i: 1, t: 0.5 }), false); press('touch'); assert.equal(pick({ i: 1, t: 0.5 }), true); assert.match(at('scale').textContent, /Light: 10 %/); pick(null);
  // over the part it is not to be seen, and pressed there it comes back instead of going off
  stage.showing = 'part'; load.render(); assert.equal(at('b').getAttribute('aria-pressed'), 'false'); assert.equal(at('scale').hidden, true);
  at('b').onclick(); await until(() => at('b').getAttribute('aria-pressed') === 'true'); assert.equal(load.on, true); assert.equal(at('scale').hidden, false);
  load.now(0.3); assert.equal(at('scale').querySelectorAll('.now').length, 1); assert.match(at('scale').querySelector('.now').textContent, /light/); load.now(null); assert.equal(at('scale').querySelectorAll('.now').length, 0);
  load.look(); await new Promise((r) => { setTimeout(r, 120); }); assert.equal(asked, 1);
  await load.set(false); assert.equal(at('scale').hidden, true); assert.deepEqual(told.at(-1), [true, false]); assert.equal(kept.get('load'), '');
});
