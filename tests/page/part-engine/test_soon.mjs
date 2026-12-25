// When what builds a part is loaded before anybody has asked for one (page/part-engine/soon.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { goodLine, speedOf, unasked, whenStill } from '../../../page/part-engine/soon.js';

test('a slow line, or one that is paid for, is told from a good one and from one that nothing is known of', () => {
  const good = { effectiveType: '4g', downlink: 10, saveData: false }, fast = 5e6;
  assert.deepEqual([goodLine(good, null), goodLine(good, fast), goodLine({ ...good, downlink: 1.45 }, fast)], [true, true, true]);
  for (const bad of [{ saveData: true }, { type: 'cellular' }, { effectiveType: '3g' }]) assert.equal(goodLine({ ...good, ...bad }, fast), false, JSON.stringify(bad));
  assert.equal(goodLine(good, 3e5), false, 'the page itself came slowly');
  assert.deepEqual([goodLine(undefined, null), goodLine({ ...good, downlink: 1.45 }, null), goodLine(undefined, fast)], [null, null, true], 'Chrome says 1.45 before it has measured anything');
  // a phone on a quick line that does not say whether it is Wi-Fi: nobody knows, and 50 MB are not fetched on a guess
  assert.deepEqual([goodLine(undefined, fast, true), goodLine({ type: 'wifi', effectiveType: '4g' }, fast, true), goodLine({ type: 'cellular' }, fast, true), goodLine(undefined, 3e5, true)], [null, true, false, false]);
  // how fast the page came: files that came at the same time count once, and what the browser had already not at all
  const file = (requestStart, responseEnd, transferSize) => ({ requestStart, responseEnd, transferSize });
  assert.equal(speedOf([file(100, 200, 200000), file(100, 200, 200000), file(150, 300, 200000), file(1000, 1001, 0)]), 3e6);
  assert.equal(speedOf([file(100, 200, 100000)]), null);
  assert.equal(speedOf(), null, 'the page of the machine itself says nothing about the line');
  // unasked only over a good line, and never into a small telephone; what is there already may start
  assert.deepEqual([unasked({ known: false, line: true, memory: 8 }), unasked({ known: false, line: true, memory: undefined }), unasked({ known: false, line: true, memory: 2 }), unasked({ known: false, line: null, memory: 8 }), unasked({ known: false, line: false, memory: 8 }), unasked({ known: true, line: false, memory: 2 }), unasked({ known: null, line: true, memory: 8 })], [true, true, false, false, false, true, false]);
});

test('it waits for the first picture, then until nobody touches the page, and begins once', () => {
  let clock = 0, tick, heard = {}, begun = 0, shown = false, ms = 1000;
  const page = { document: { hidden: false }, addEventListener: (n, f) => { heard[n] = f; }, removeEventListener: (n) => { delete heard[n]; } }, pass = (t) => { for (let i = 0; i < t; i += 250) { clock += 250; if (tick) tick(); } };
  whenStill({ shown: () => shown, ms: () => ms, act: () => { begun += 1; }, now: () => clock, every: (f) => { tick = f; return 1; }, never: () => { tick = null; }, page });
  pass(20000);
  assert.equal(begun, 0, 'no picture yet');
  shown = true;
  pass(1000);
  assert.equal(begun, 0);
  heard.pointermove(); pass(750); heard.keydown(); pass(750);
  assert.equal(begun, 0, 'somebody is at it');
  ms = null; pass(5000);
  assert.equal(begun, 0, 'the machine runs, or it may not');
  ms = 1000; page.document.hidden = true; pass(5000);
  assert.equal(begun, 0, 'nobody sees the page');
  page.document.hidden = false; pass(250);
  assert.deepEqual([begun, tick, Object.keys(heard)], [1, null, []]);
});
