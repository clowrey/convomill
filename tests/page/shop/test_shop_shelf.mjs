// Which piece of the shelf a part is cut from (page/shop/shop_shelf.js): big enough, held by the vise, and the least waste.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { placePart } from '../../../planner/part_geom.js';
import { blockAround } from '../../../planner/read-files/step_design.js';
import { makeNeeded } from '../../../planner/sides/part_whole.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { proposals, leftOver, pieceSaid, sawSaid, leftSaid, useOf, sameBlockAs, toAsk, nothingFits } from '../../../page/shop/shop_shelf.js';

let n = 0;
const piece = (kind, size, more = {}) => ({ id: `S${(n += 1)}`, kind, size, material: 'aluminum', many: 1, ...more }), vol = (s) => s[0] * s[1] * s[2];
const need = (part, more = {}) => ({ part, material: 'aluminum', ...more });

test('a bar is only sawn to length, a plate both ways, and sawn sides are bigger than the part', () => {
  const bar = piece('bar', [36, 2, 1]), plate = piece('plate', [12, 12, 1]);
  const [b] = proposals([bar], need([4, 2, 1]));
  assert.deepEqual([b.block, b.saw, b.left], [[4.25, 2, 1], [4.25, 2, 1], [{ kind: 'bar', size: [31.65, 2, 1] }]]);
  const [p] = proposals([plate], need([4, 2, 1]));
  assert.deepEqual(p.block, [4.25, 2.25, 1]);
  // turned: the part's long side along Y
  assert.deepEqual(proposals([bar], need([2, 4, 1]))[0].block, [2, 4.25, 1]);
  // too thin, too narrow, another material, none left
  for (const q of [need([4, 2, 1.01]), need([4, 2.1, 1]), need([4, 2, 1], { material: 'steel' })]) assert.deepEqual(proposals([bar], q), []);
  assert.deepEqual(proposals([{ ...bar, many: 0 }], need([4, 2, 1])), []);
  assert.deepEqual(proposals([bar], need([NaN, 2, 1])), []);
  // what the jaws hold has to stand under the part
  assert.deepEqual(proposals([bar], need([4, 2, 1], { under: 0.3 })), []);
  assert.deepEqual(proposals([piece('bar', [36, 2, 1.5])], need([4, 2, 1], { under: 0.3 }))[0].block, [4.25, 2, 1.5]);
});

test('the least waste comes first: nothing is lost that is still good for something', () => {
  const big = piece('plate', [24, 24, 1]), off = piece('plate', [5, 3, 1], { off: true }), thick = piece('bar', [12, 3, 3]), exact = piece('bar', [36, 2, 1]);
  assert.deepEqual(proposals([thick, big, off, exact], need([4, 2, 1])).map((q) => q.piece), [exact, big, off, thick]);
  // an offcut that nothing else could come of anyway goes before the fresh bar
  const small = piece('bar', [4.4, 2, 1], { off: true });
  const [first] = proposals([exact, small], need([4, 2, 1]));
  assert.equal(first.piece, small);
  assert.deepEqual([first.saw, first.left, first.block], [null, [], [4.4, 2, 1]]);
  // in millimetres it is sawn to a whole one
  assert.ok(Math.abs(proposals([exact], need([100 / 25.4, 2, 1], { mm: true }))[0].block[0] * 25.4 - 107) < 1e-2);
});

test('what the vise cannot hold comes last, and not at all when it has to go into the vise', () => {
  const wide = piece('plate', [10, 10, 1], { off: true }), long = piece('plate', [40, 8, 1]), part = [9, 7, 1];
  const [a] = proposals([wide], need(part));
  assert.equal(a.holds, false);
  assert.match(a.says[0], /your vise opens 6 in/);
  assert.deepEqual(proposals([wide, long], need(part, { held: 'vise' })), []);
  assert.equal(proposals([wide], need(part, { held: 'clamps' }))[0].holds, true);
  assert.equal(proposals([wide], need(part), { vise: { open: 11, wide: 8 } })[0].holds, true);
  // one that wastes more, but can be held, goes first
  const thin = piece('plate', [6, 7, 0.75]), tall = piece('bar', [20, 3.25, 3]);
  const both = proposals([thin, tall], need([5, 3.2, 0.75]), { vise: { open: 3.3, wide: 6, high: 1.75 } });
  assert.deepEqual(both.map((q) => [q.piece, q.holds]), [[tall, true], [thin, false]]);
  assert.ok(both[0].waste > both[1].waste);
  // no further than the machine reaches
  assert.deepEqual(proposals([wide], need(part), { travel: [9, 12, 5] }), []);
});

test('sums: a block, its kerf and what is left never come to more than the piece', () => {
  let seed = 7;
  const rnd = (a, b) => a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let many = 0;
  for (let i = 0; i < 3000; i++) {
    const kind = rnd(0, 1) < 0.5 ? 'bar' : 'plate', t = rnd(0.1, 2), w = rnd(t, 12), p = piece(kind, [rnd(kind === 'bar' ? 1 : w, 40), w, t]), part = [rnd(0.3, 8), rnd(0.3, 8), rnd(0.1, 2)], mm = rnd(0, 1) < 0.5;
    for (const q of proposals([p], need(part, { mm }))) {
      many += 1;
      assert.ok(q.block.every((v, a) => v >= part[a] - 2e-3), 'the block holds the part');
      assert.ok(vol(q.block) + q.left.reduce((s, x) => s + vol(x.size), 0) <= vol(p.size) + 1e-2 * vol(p.size) ** (2 / 3), 'nothing is made of nothing');
      assert.ok(q.waste >= -0.01 && q.left.every((x) => x.size[0] >= x.size[1] - 1e-9 || kind === 'bar'));
      // and it is one of the piece's own three sizes wherever it was not sawn
      const cut = q.saw || p.size;
      const up = (l) => [...l].sort((a, b) => a - b), [c, d] = [up(cut), up(q.block)];
      assert.ok(c.every((v, a) => Math.abs(v - d[a]) < 1e-3), `${c} ${d}`);
    }
  }
  assert.ok(many > 500, String(many));
});

test('what is left of a plate: the way that leaves the biggest piece, and no scrap', () => {
  assert.deepEqual(leftOver({ kind: 'plate', size: [12, 6, 0.5] }, [4, 3, 0.5]), [{ kind: 'plate', size: [7.9, 6, 0.5] }, { kind: 'plate', size: [4, 2.9, 0.5] }]);
  assert.deepEqual(leftOver({ kind: 'plate', size: [5, 4, 0.5] }, [4.5, 3.5, 0.5]), []);
  assert.deepEqual(leftOver({ kind: 'bar', size: [6, 2, 1] }, [5.5, 2, 1]), []);
  assert.deepEqual(leftOver({ kind: 'plate', size: [12, 6, 2] }, [4, 4.5, 2]), [{ kind: 'plate', size: [7.9, 6, 2] }]);          // (1.4 wide and 2 thick is no plate)
});

test('in words, and what is kept with the program', () => {
  const plate = piece('plate', [12, 6, 0.5]), bar = piece('bar', [36, 2, 1], { price: 36 }), [p] = proposals([plate], need([4, 2.75, 0.5])), [b] = proposals([bar], need([4, 2, 1]));
  assert.equal(pieceSaid(plate, false), 'Plate, 12 \u00d7 6 \u00d7 1/2 in');
  assert.equal(pieceSaid({ ...bar, off: true }, true), 'Offcut of a bar, 914.4 \u00d7 50.8 \u00d7 25.4 mm');
  assert.equal(sawSaid(p, false), 'Saw 4 1/4 \u00d7 3 in out of it.');
  assert.equal(leftSaid(p, false), 'Left over: 8.9 \u00d7 6 \u00d7 1/2 in and 3 \u00d7 1.65 \u00d7 1/2 in.');
  assert.equal(sawSaid(b, false), 'Saw 4 1/4 in off it.');
  assert.equal(sawSaid({ ...b, saw: null }, false), 'It goes in as it is.');
  assert.ok(Math.abs(b.cost - 4.35) < 1e-9);
  assert.equal(p.cost, null);
  assert.equal(nothingFits([bar], 'steel'), 'Nothing of this material is on the shelf');
  assert.equal(nothingFits([], 'steel'), '');
  const use = { ...useOf(p), run: 100 }, at = (x, y, z) => ({ min: [0, 0, -z], max: [x, y, 0] });
  assert.deepEqual(use, { id: plate.id, block: [4.25, 3, 0.5], saw: [[3, 4.25, 0.5]], left: p.left, run: 100 });
  assert.ok(sameBlockAs(use, at(4.25, 3, 0.5)) && !sameBlockAs(use, at(4.5, 3, 0.5)) && !sameBlockAs(use, { ...at(4.25, 3, 0.5), estimated: true }) && !sameBlockAs(use, null));
  assert.ok(toAsk(use, { ended: 'finished', id: 101 }) && !toAsk(use, { ended: 'finished', id: 100 }) && !toAsk(use, { ended: 'stopped', id: 101 }) && !toAsk(use, null) && !toAsk(null, { ended: 'finished', id: 101 }));
});

test('a program made for a piece of the shelf is cut from that very block, and the piece is still its own', () => {
  const res = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_notch.json', import.meta.url), 'utf8')), b = placePart(res, res.setups[0], 'inch').bounds, part = b.max.map((v, i) => v - b.min[i]);
  const pieces = [piece('bar', [40, Math.ceil(part[1] * 4) / 4 + 0.25, Math.ceil(part[2] * 4) / 4 + 0.25])], [p] = proposals(pieces, need(part)), k = res.units === 'mm' ? 25.4 : 1;
  assert.ok(p.holds);
  // as the page does it: the size goes into the fields, and the block is laid round the part from there
  const units = res.units === 'mm' ? 'mm' : 'inch', size = p.block.map((v) => +(v * k).toFixed(units === 'mm' ? 2 : 4)), around = blockAround({ min: b.min.map((v) => v * k), max: b.max.map((v) => v * k) }, size, units);
  assert.ok(sameBlockAs({ ...useOf(p), run: 0 }, around.block));
  const own = { ...res, setups: [{ ...res.setups[0], origin: around.origin }] }, tools = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [28, 0.25, '[DRILL 118] 1/4']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
  const made = makeNeeded(own, { out: 'ngc', material: 'aluminum', name: 'PART', tools, partial: true, block: around.block });
  assert.ok(made.ok, (made.errors || []).join());
  assert.ok(sameBlockAs({ ...useOf(p), run: 0 }, made.block || around.block), JSON.stringify(made.block));
});
