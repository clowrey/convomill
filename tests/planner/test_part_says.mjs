// What a part's Python says of it (planner/part_says.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { checksOf, saysOf, linesFor } from '../../planner/part_says.js';


test('sizes to check, in the unit that is shown', () => {
  const res = { units: 'inch', checks: [{ what: 'Outside diameter', size: 3, lo: -0.002, hi: 0 }, { what: 'Root diameter', size: 2.5 }], says: ['20 teeth'] };
  assert.deepEqual(checksOf(res, false), [{ what: 'Outside diameter', size: '2.9980 to 3.0000' }, { what: 'Root diameter', size: '2.5000' }]);
  assert.equal(checksOf(res, true)[1].size, '63.500');
  assert.equal(checksOf({ ...res, units: 'mm' }, false)[1].size, '0.0984');
  assert.deepEqual(linesFor(res, false).slice(1), ['Root diameter: 2.5000.', '20 teeth.']);
  for (const none of [null, {}, { checks: 3, says: 'x' }]) { assert.deepEqual(checksOf(none), []); assert.deepEqual(saysOf(none), []); }
});
