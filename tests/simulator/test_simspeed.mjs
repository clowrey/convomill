// node test_simspeed.mjs: SIM SPEED's scale and who gets the space bar
import test from 'node:test';
import assert from 'node:assert/strict';
import { simPctFromPos, simPosFromPct, nextPct, snapPos, typesSpace, SNAP } from '../../simulator/simspeed.js';

test('the ends and the middle; fine around 100 %', () => {
  assert.deepEqual([0, 500, 1000].map(simPctFromPos), [0.1, 100, 10000]);
  // a tenth of the travel to either side stays near 100 %
  assert.ok(simPctFromPos(600) <= 125 && simPctFromPos(400) >= 70);
});
test('it only ever rises, and a sent value puts the thumb back where it was', () => {
  for (let p = 1; p <= 1000; p++) {
    assert.ok(simPctFromPos(p) >= simPctFromPos(p - 1), String(p));
    const v = simPctFromPos(p);
    assert.equal(simPctFromPos(simPosFromPct(v)), v, String(p));
  }
  assert.equal(simPosFromPct(0), 0);
});
test('arrow keys walk the whole range in round steps, one percent at a time near 100 %', () => {
  assert.deepEqual([nextPct(100, 1), nextPct(100, -1), nextPct(101, -1)], [101, 99, 100]);
  for (const d of [1, -1]) {
    let v = d > 0 ? 0.1 : 10000, n = 0;
    while (v !== (d > 0 ? 10000 : 0.1) && n++ < 500) {
      const next = simPctFromPos(simPosFromPct(nextPct(v, d)));   // through the thumb, as the page does
      assert.ok((next - v) * d > 0, `stuck at ${v}`);
      v = next;
    }
  }
});
test('a drag near the middle lands on 100 %', () => {
  assert.equal(simPctFromPos(snapPos(500 - SNAP)), 100);
  assert.equal(simPctFromPos(snapPos(500 + SNAP)), 100);
  assert.notEqual(simPctFromPos(snapPos(500 + SNAP + 5)), 100);
});
test('space goes to text fields, not to sliders, keys or lists', () => {
  assert.ok(typesSpace({ tagName: 'TEXTAREA' }) && typesSpace({ tagName: 'INPUT', type: 'text' }));
  for (const el of [{ tagName: 'INPUT', type: 'range' }, { tagName: 'BUTTON' }, { tagName: 'SELECT' }, { tagName: 'BODY' }, null]) {
    assert.ok(!typesSpace(el));
  }
});
