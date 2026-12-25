// "Surface finish" on the new page (simulator/tool-marks/next_finish.js): when the marks of the teeth are drawn and when the plain cut is, what is said of them, what a display that
// can't draw them gets, and where one is taken to see them. A recorder stands in the place of what draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { passesOf, goodPlace, createFinish, finishWords, HOLLOW } from '../../../simulator/tool-marks/next_finish.js';
import { createStrips } from '../../../simulator/viewer.js';

const feed = (start, end, more = {}) => ({ type: 'feed', tool: 3, start, end, feed_ipm: 20, rpm: 2500, ...more });
const SRC = { key: 'a', toolTable: { 3: 0.5, 5: 0.25, 9: 0.2 }, toolProfiles: { 3: { shape: 'flat', flutes: 4 }, 5: { shape: 'ball' }, 9: { shape: 'drill' } },
  segments: [{ type: 'rapid', tool: 3, start: [0, 0, 1], end: [0.5, 1, 1] }, feed([0.5, 1, 1], [0.5, 1, -0.25]), feed([0.5, 1, -0.25], [2.5, 1, -0.25]), feed([2, 0.5, -0.1], [2, 1, -0.1], { tool: 5 }), feed([1, 1, 0], [1, 1, -1], { tool: 9 })] };
/** a block 3 x 2 with a slot 0.5 wide and 0.25 deep, from above */
function slot(floor = -0.25) {
  const w = 300, h = 200, z = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = (i + 0.5) / 100, y = (j + 0.5) / 100; if (Math.hypot(x - Math.max(0.5, Math.min(2.5, x)), y - 1) < 0.25) z[j * w + i] = floor; }
  return { lo: [0, 0, -1], span: [3, 2, 1], w, h, z };
}
function hdOf(more = {}) {
  return { key: 'a', edition: 0, exact: true, finished: false, flutesReady: false, done: 5, bounds: { min: [0, 0, -1], max: [3, 2, 0] }, calls: [], setCalm(on) { this.calm = on; }, heightField: () => slot(),
    get version() { return `${this.edition}/${this.done}`; }, prepareFlutes() { this.asked = (this.asked || 0) + 1; return new Promise((yes, no) => { this.ready = () => { this.flutesReady = true; yes(); }; this.fails = () => no(new Error('no')); }); },
    setFinish(src, over, scale, dish) { this.edition += 1; this.finished = !!src; this.calls.push([src, scale, dish]); }, ...more };
}
const settle = () => new Promise((r) => { setTimeout(r, 0); });
function rig(hd, more = {}) { const viewer = { fineShown: false, perPixel: 0.005, requestRedraw() {} }, told = [], q = { seen: true }; return { hd, viewer, told, q, finish: createFinish(hd, { viewer, given: () => SRC, seen: () => q.seen, told: (w) => told.push(w), ...more }) }; }

test('only level passes of end mills leave marks that are drawn, and tools without a number of teeth are named', () => {
  const { passes, unsaid } = passesOf(SRC);
  assert.deepEqual([passes.map((p) => p.i), unsaid], [[2, 3], [5]]);
  assert.ok(Math.abs(passes[0].pitch - 20 / 2500 / 4) < 1e-12 && Math.abs(passes[1].pitch - 20 / 2500 / 2) < 1e-12);
});
test('off: nothing is made. On: a word while the shaders are, then the marks, at true size, once nothing has moved for a moment', async () => {
  const { hd, viewer, told, finish } = rig(hdOf());
  finish.tick(0); finish.tick(1000);
  assert.deepEqual([finish.kind, hd.calm, hd.asked, hd.calls.length, told], ['teeth', true, undefined, 0, []]);
  finish.set(true);
  finish.tick(1100);
  assert.deepEqual([hd.asked, told.at(-1).state, hd.calls.length], [1, 'making', 0]);
  hd.ready();
  await settle();
  finish.tick(1200);
  finish.tick(1300);
  assert.equal(hd.calls.length, 0);
  // the cut moves on: it waits again
  hd.done = 4; finish.tick(1390); finish.tick(1500);
  assert.equal(hd.calls.length, 0);
  finish.tick(1600);
  assert.deepEqual(hd.calls, [[SRC, 1, HOLLOW]]);
  finish.tick(1700); finish.tick(2000); finish.tick(3000);
  assert.equal(told.at(-1).state, 'drawing');
  viewer.fineShown = true;
  finish.tick(3016);
  assert.deepEqual(told.at(-1), { kind: 'teeth', state: 'shown', far: true, unsaid: [5] });
  viewer.perPixel = 0.0005; finish.tick(3032);
  assert.equal(told.at(-1).far, false);
  // another holding is given to cut: its own marks are made anew
  hd.finished = false; hd.key = 'b'; finish.tick(3100); finish.tick(3400);
  assert.equal(hd.calls.length, 2);
  finish.set(false);
  assert.deepEqual([hd.finished, told.at(-1), finish.place()], [false, null, null]);
});
test('with Compare, the part or a turn in the view nothing is said; before the first cut it says so', async () => {
  const { hd, told, q, finish } = rig(hdOf({ flutesReady: true, done: 0 }));
  finish.set(true);
  for (const t of [10, 300, 600, 900]) finish.tick(t);
  assert.equal(told.at(-1).state, 'none');
  q.seen = false; finish.tick(1000);
  assert.equal(told.at(-1), null);
  assert.equal(hd.asked, undefined);
});
test('a display that can not do it gets the simpler marks, by light; one without the solid view has none', async () => {
  const { hd, viewer, told, finish } = rig(hdOf()), warn = console.warn;
  console.warn = () => {};
  finish.set(true); hd.fails(); await settle();
  console.warn = warn;
  viewer.fineShown = true;
  for (const t of [10, 300, 600, 900]) finish.tick(t);
  assert.deepEqual([finish.kind, hd.calls, told.at(-1).state], ['light', [[SRC, 1, null]], 'shown']);
  assert.match(finishWords(told.at(-1)), /^Surface finish: about how/);
  const none = createFinish(null, { viewer, given: () => null, seen: () => false, told() {} });
  none.set(true); none.tick(5);
  assert.deepEqual([none.kind, none.on], ['', false]);
});
test('the words say what it is reckoned from and what is not in it', () => {
  const far = finishWords({ kind: 'teeth', state: 'shown', far: true, unsaid: [5] });
  for (const q of [/feed, speed and number of teeth/, /No chatter, tool wear or runout/, /T5: 2 teeth taken/, /zoom in/]) assert.match(far, q);
  assert.doesNotMatch(finishWords({ kind: 'teeth', state: 'shown', far: false, unsaid: [] }), /zoom|2 teeth/);
  assert.equal(finishWords(null), '');
});
test('where to look: a floor that is as the pass left it; else the wall beside it; nothing where all is cut away', () => {
  const all = passesOf(SRC).passes.filter((p) => p.i === 2), floor = goodPlace(SRC, all, slot(), -1);
  assert.deepEqual([floor.p.map((v) => +v.toFixed(3)), floor.wall], [[1.5, 1, -0.25], false]);
  assert.ok(floor.half < 0.1 && floor.el >= 50);
  // something else has gone deeper there: the wall
  const wall = goodPlace(SRC, all, slot(-0.27), -0.25);
  assert.ok(wall.wall && Math.abs(Math.abs(wall.p[1] - 1) - 0.25) < 1e-6 && wall.p[2] > -0.25 && wall.p[2] < 0, JSON.stringify(wall));
  assert.equal(goodPlace(SRC, all, { ...slot(), z: new Float32Array(300 * 200).fill(-1) }, -1), null);
  assert.equal(goodPlace(SRC, [], slot(), -1), null);
});
test('the strips of a picture that may take far longer begin small, and may get as small as they must', () => {
  const plain = createStrips(), careful = createStrips();
  plain.start(1000, 40, 8); careful.start(1000, 40, 8, true);
  assert.ok(careful.rows < plain.rows / 8);
  for (let i = 0; i < 12; i++) { plain.took(2000); careful.took(2000); }
  assert.ok(careful.rows <= 1 && plain.rows > 200);
  careful.start(1000, 40, 8, true);
  for (let i = 0; i < 12; i++) careful.took(9);
  assert.equal(careful.rows, 1000);
});
test('the page has the checkbox under View, hidden until the display is known, and nothing of the old controls', () => {
  const page = readFileSync(new URL('../../../page/page.html', import.meta.url), 'utf8');
  assert.match(page, /<label id="finish-row"[^>]*hidden><input type="checkbox"> Surface finish<\/label>/);
  assert.doesNotMatch(page, /finish-(dish|wear|peaks|spin)/);
});
