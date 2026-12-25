// Several parts in one clamping (page/today/day_batches.js): what is offered for a day's list, what that saves, and what is not offered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { batches, placesFor, turnsOf, toolRow } from '../../../page/today/day_batches.js';

let last = 0;
const job = (name, goes, row, more = {}, facts = {}) => ({ id: (last += 1), program: `${name}.ngc`, name, many: goes, done: 0, each: 1, plate: false, goes, state: 'to do', running: false, ask: false, note: '', side_of: '', setup: 'new', put: [row[0]], minutes: 10,
  facts: { cuts: row.map((t) => [t, 10 / row.length]), tools: [], size: [4, 3, 0.5], guess: false, material: 'aluminum', how: 'vise Y', can: true, ...facts }, ...more });
const day = (jobs, more = {}) => ({ jobs, places: 0, change: 2, setup: 15, next: 3, hours: { vises: 1 }, ...more });
const short = (list) => list.map((q) => [q.way, q.of.map((j) => `${j.count} ${j.name}`).join(' '), q.goes, q.minutes, q.changes, q.stops]);

test('how often tools are changed for so many pieces', () => {
  assert.deepEqual([turnsOf([5, 7], 3), turnsOf([5, 7, 5], 3), turnsOf([5], 9), turnsOf([], 3), turnsOf([5, 7], 0)], [6, 7, 1, 0, 0]);
  assert.deepEqual(toolRow({ facts: { cuts: [[5, 1], [5, 2], [7, 1]] } }), [5, 7]);
  assert.deepEqual([toolRow({ facts: { tools: [[5, 1], [7, 2]] } }), toolRow({ facts: null })], [[5, 7], []]);
});

test('the same part in the vises that are there', () => {
  const thick = { size: [4, 3, 2] }, d = (goes, vises, more) => day([job('A', goes, [5, 7, 9], more, thick)], { hours: { vises } });
  // six pieces, three tools: 18 changes one by one, 9 in two vises; the second vise has a zero of its own to set
  assert.deepEqual(short(batches(d(6, 2))), [['vises', '2 A', 3, 9 * 2 - 7.5, 9, 3]]);
  assert.deepEqual(batches(d(6, 1)), []);
  // three vises: 12 changes less, but two more zeros to set, so that two at a time is better; for eight three would cut one too many as well
  assert.deepEqual(short(batches(d(6, 3))), [['vises', '2 A', 3, 10.5, 9, 3]]);
  assert.deepEqual(short(batches(d(12, 3))), [['vises', '3 A', 4, 24 * 2 - 15, 24, 8]]);
  assert.equal(batches(d(8, 3))[0].of[0].count, 2);
  // with a changer that is quick there is nothing to save, and clamps are no vise
  assert.deepEqual(batches({ ...d(6, 2), change: 0.2, places: 20 }), []);
  assert.deepEqual(batches(day([job('A', 6, [5, 7, 9], {}, { ...thick, how: 'with one clamp: X1 Y1' })], { hours: { vises: 2 } })), []);
});

test('the same small, thin part out of one plate', () => {
  const [q] = batches(day([job('A', 4, [5, 7])]));
  // 8 changes become 2, and three blocks less are clamped
  assert.deepEqual(short([q]), [['plate', '4 A', 1, 6 * 2 + 3 * 3, 6, 3]]);
  assert.ok(q.size[0] >= 2 * 4 && q.size[1] >= 2 * 3 && Math.max(...q.size) < 24, String(q.size));
  // a machine that has less room takes fewer at a time
  const few = batches(day([job('A', 4, [5, 7])]), { fits: ([x, y]) => x < 6 && y < 9 });
  assert.deepEqual([few[0].of[0].count, few[0].goes], [2, 2]);
  assert.deepEqual(batches(day([job('A', 4, [5, 7])]), { fits: () => false }), []);
});

test('different small parts out of one plate', () => {
  const a = job('A', 2, [5, 7]), b = job('B', 1, [5, 7], {}, { size: [2, 2, 0.5], material: 'Aluminum' }), c = job('C', 1, [7, 9], {}, { size: [2, 1, 0.5] });
  const [q, ...rest] = batches(day([a, b, c]));
  assert.deepEqual([q.way, q.of.map((j) => [j.name, j.count, j.program]), rest], ['nest', [['A', 2, 'A.ngc'], ['B', 1, 'B.ngc'], ['C', 1, 'C.ngc']], []]);
  // 4 + 2 + 2 changes become 3 (T5, T7, T9 do all of them), two set-ups and one block to clamp less
  assert.deepEqual([q.changes, q.minutes, q.stops], [5, 5 * 2 + 30 + 3, 3]);
  // another material or another thickness is another plate
  assert.deepEqual(batches(day([job('A', 1, [5]), job('B', 1, [5], {}, { material: 'steel' })])), []);
  assert.deepEqual(batches(day([job('A', 1, [5]), job('B', 1, [5], {}, { size: [2, 2, 0.75] })])), []);
  // what has no room stays by itself, the largest first
  const some = batches(day([job('BIG', 1, [5], {}, { size: [11, 11, 0.5] }), job('S', 1, [5], {}, { size: [2, 2, 0.5] }), job('T', 1, [5], {}, { size: [2, 2, 0.5] })]), { fits: ([x, y]) => Math.max(x, y) < 12 });
  assert.deepEqual(some[0].of.map((j) => j.name), ['S', 'T']);
});

test('what is not offered', () => {
  const none = (more, facts) => assert.deepEqual(batches(day([job('A', 6, [5, 7, 9], more, facts)], { hours: { vises: 2 } })), [], JSON.stringify([more, facts]));
  none({}, { can: false });
  none({ running: true });
  none({ ask: true });
  none({ note: 'Somebody has changed it' });
  none({ each: 2 });
  none({ minutes: null });
  none({ facts: null });
  assert.deepEqual(batches(day([job('A', 1, [5, 7])])), []);                       // one part
  // a part that is turned over, and its other side: not out of a plate
  const a = job('A', 6, [5, 7, 9]), b = job('A_B', 6, [5, 7, 9], { side_of: 'A' });
  assert.deepEqual(batches(day([a, b])), []);
  assert.deepEqual(batches(day([a, b], { hours: { vises: 2 } })).map((q) => q.way), ['vises', 'vises']);
  // no job twice, three at the most, and the same list says the same
  const many = day(['A', 'B', 'C', 'D', 'E'].map((n, i) => job(n, 4, [5, 7], {}, { material: `m${i}` })));
  assert.equal(batches(many).length, 3);
  assert.deepEqual(batches(many), batches(many));
});

test('a long list is not slow', () => {
  const jobs = Array.from({ length: 60 }, (_v, i) => job(`J${i}`, 1 + (i % 8), [1 + (i % 5), 6 + (i % 4), 1 + ((i * 3) % 7), 12, 13, 14], {}, { size: [1 + (i % 5), 1 + (i % 3), 0.5] })), t = performance.now();
  assert.ok(batches(day(jobs, { hours: { vises: 4 } })).length);
  assert.ok(performance.now() - t < 1500, `${Math.round(performance.now() - t)} ms`);
});

test('a plate that is open takes the place of what it cuts', () => {
  const a = job('ARM', 3, [5], { done: 0, many: 3 }), b = job('HUB', 1, [5], { many: 4, done: 3 }), c = job('HUB_B', 4, [5], { side_of: 'HUB' }), d = day([a, b, c]);
  assert.deepEqual(placesFor(d, [{ name: 'arm', count: 2 }, { name: 'HUB', count: 4 }, { name: 'X', count: 1 }], 'PLATE.ngc'), [[a.id, 2], [b.id, 1]]);
  assert.deepEqual([placesFor(d, [{ name: 'X', count: 1 }], 'PLATE.ngc'), placesFor(d, null, 'PLATE.ngc'), placesFor(d, [{ name: 'ARM', count: 1 }], 'arm.dp')], [null, null, null]);
});
