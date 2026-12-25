// "Cut free at the end" on the card and what is said of it (page/part/next_free.js), and the board under a block that clamps hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';

const { ringOf, heldFree, proposed, createFree } = await import('../../../page/part/next_free.js');
const { boardUnder } = await import('../../../simulator/vise-and-clamps/one_hold.js');

const el = (tag, cls = '', text = '') => { const e = { tag, cls, textContent: text, children: [], attrs: {}, classList: { add() {} }, append(...x) { e.children.push(...x); }, setAttribute(k, v) { e.attrs[k] = v; } }; return e; };
const all = (e) => [e, ...e.children.flatMap(all)], by = (e, label) => all(e).find((q) => q.attrs['aria-label'] === label);
const CUT = { title: 'CUT IT FREE 4.000 × 4.000', notes: ['4 tabs 0.250 wide and 0.060 high hold it in the stock: saw them through and file them off'] };

test('the setup sheet says where the clamps stand, what holds the part at the end and what to do then', () => {
  const ring = ringOf([{ title: 'SPOT' }, CUT]);
  assert.equal(ring.hold, 'tabs');
  assert.equal(heldFree(ring, true), '. They stand outside of the ring that is cut round the part. 4 tabs hold the part at the end. Saw through the tabs that hold the part, and file off what is left of them');
  assert.match(heldFree(ringOf([{ ...CUT, notes: ['a skin of 0.010 stays under it: break the part out and sand the skin off'] }]), false), /^ on a board, with clamps or tape outside .* A skin of 0\.010 holds .* sand off/);
  assert.equal(ringOf([{ title: 'OUTLINE 4 × 4', notes: ['4 tabs'] }]), null);
  assert.equal(heldFree(null, true), '');
});

test('one choice, only where no vise holds the part, and it goes with the program', () => {
  let drawn = 0; const free = createFree({ el, cuts: () => null, redraw: () => { drawn += 1; } }), d = { units: 'mm', clamps: { size: [25, 40, 20] } };
  assert.ok(free.rows({ units: 'mm', grip: 6 }).hidden && free.rows({ units: 'mm' }).hidden);
  assert.deepEqual([free.ask(d), free.ask(d, { hold: 'skin', thick: 0.02 })], [{}, { cutFree: { hold: 'skin', thick: 0.02 } }]);
  let box = free.rows(d), pick = by(box, 'Cut free at the end');
  assert.deepEqual([pick.value, ...pick.children.map((o) => o.textContent)], ['tabs', 'Tabs hold it', 'A thin skin stays', 'All the way through']);
  const n = by(box, 'How many tabs'); n.value = '6'; n.onchange();
  const high = by(free.rows(d), 'How high the tabs are'); high.value = '2'; high.onchange();
  assert.deepEqual(free.ask(d), { cutFree: { hold: 'tabs', count: 6, high: 2 / 25.4 } });
  pick = by(free.rows(d), 'Cut free at the end'); pick.value = 'skin'; pick.onchange();
  assert.deepEqual(free.ask(d), { cutFree: { hold: 'skin', thick: 0.25 / 25.4 } });
  pick.value = 'through'; pick.onchange();
  box = free.rows(d);
  assert.ok(all(box).some((q) => /comes loose at the end/.test(q.textContent)));
  assert.equal(drawn, 4);
});

test('a new round part gets clamps and a block with room for them, unless something was said of how it is held', async () => {
  const r = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_round.json', import.meta.url))), d = { units: 'inch', way: 'part' }, alone = async () => true;
  const q = await proposed(d, r, { alone });
  assert.deepEqual(q.size, [5.5, 5.5, 0.375]);
  assert.match(q.words, /^It has no two flat sides for a vise: so clamps hold a bigger block/);
  for (const more of [{ name: 'A' }, { heldSaid: true }, { grip: 0.25 }, { way: 'own' }]) assert.equal(await proposed({ ...d, ...more }, r, { alone }), null);
  assert.equal(await proposed(d, r, { alone: async () => false }), null);
  assert.deepEqual(boardUnder({ min: [0, 0, -1], max: [4, 4, 0] }), { lo: [-1.5, -1.5, -1.75], hi: [5.5, 5.5, -1], tone: 'board' });
});
