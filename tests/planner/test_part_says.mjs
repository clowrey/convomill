// What a part's Python says of it (planner/part_says.js), and what the gears' page under New shows of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checksOf, saysOf, linesFor } from '../../planner/part_says.js';
import { scriptSizes } from '../../page/part/part_sizes.js';

const S = new URL('../../', import.meta.url).href, { registerHooks } = await import('node:module');
const { GEARS, NO_GEARS, WAYS } = await import(`${S}page/new-part/new_part.js`);

test('sizes to check, in the unit that is shown', () => {
  const res = { units: 'inch', checks: [{ what: 'Outside diameter', size: 3, lo: -0.002, hi: 0 }, { what: 'Root diameter', size: 2.5 }], says: ['20 teeth'] };
  assert.deepEqual(checksOf(res, false), [{ what: 'Outside diameter', size: '2.9980 to 3.0000' }, { what: 'Root diameter', size: '2.5000' }]);
  assert.equal(checksOf(res, true)[1].size, '63.500');
  assert.equal(checksOf({ ...res, units: 'mm' }, false)[1].size, '0.0984');
  assert.deepEqual(linesFor(res, false).slice(1), ['Root diameter: 2.5000.', '20 teeth.']);
  for (const none of [null, {}, { checks: 3, says: 'x' }]) { assert.deepEqual(checksOf(none), []); assert.deepEqual(saysOf(none), []); }
});

test('every kind of gear has an example with its choices, and what is not made is said', () => {
  assert.ok(WAYS.some(([id]) => id === 'gear'));
  for (const [stem] of GEARS) {
    const groups = scriptSizes(fs.readFileSync(new URL(`../../examples/parts/${stem}.py`, import.meta.url), 'utf8')), cells = groups.flatMap((g) => g.rows.map((r) => r.cells[0]));
    assert.ok(cells.length > 5 && cells.some((c) => c.pick), stem);
    for (const g of groups) if (g.when) { const c = cells.find((q) => q.id === g.when.id); assert.ok(c && g.when.is.every((v) => c.pick.includes(v)), `${stem}: ${g.title}`); }
  }
  assert.match(NO_GEARS, /helical/);
});
