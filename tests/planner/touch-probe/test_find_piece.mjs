// where a piece sits after it was clamped anew (planner/touch-probe/find_piece.js): what to touch and what the touches say: node --test test_find_piece.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findPiece, foundPiece, heightsOfPiece, holdingToFind } from '../../../planner/touch-probe/find_piece.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { walk } from '../../helpers/tip_walk.mjs';

const TIP = { d: 0.25, stem: 1.2 };
/** a piece as part_hold.js's pieceIn() gives it: a block, less what is cut(x, y, z) */
const piece = (min, max, cut = () => false, exact = (_a, v) => v) => ({ min, max, exact, solid: (x, y, z) => x >= min[0] && y >= min[1] && z >= min[2] && x <= max[0] && y <= max[1] && z <= max[2] && !cut(x, y, z) });
const jaws = (top, y0 = 0, y1 = 2) => [{ x0: -9, x1: 9, y0: y0 - 2, y1: y0, top, what: 'a jaw' }, { x0: -9, x1: 9, y0: y1, y1: y1 + 2, top, what: 'a jaw' }];
/** the touches as a piece gives them that lies so far beside its place and is turned by so much an inch */
const got = (p, [dx, dy, dz = null], turned = 0) => [...(dz === null ? [] : [{ id: 'top', got: dz, at: null }]), ...p.items.map((q) => (q.kind === 'round' ? { id: q.id, got: q.want, at: [q.at[0] + dx, q.at[1] + dy] } : { id: q.id, at: null, got: q.touches[0].to + (q.touches[0].axis === 'X' ? dx + turned * q.at[1] : dy + turned * q.at[0]) }))];

test('a raw block in the vise: the top, the side at the stop and one over the jaws', () => {
  const block = piece([0, 0, -1.5], [4, 2, 0]), p = findPiece(block, { tip: TIP, boxes: jaws(-1), prefer: { X: 'left', Y: 'back' } });
  assert.deepEqual([p.way, p.ways], ['sides', ['sides']]);
  assert.deepEqual([...new Set(p.items.map((q) => q.name))].sort(), ['the back', 'the left']);
  assert.equal(p.items.length, 3);                                                      // the longer side twice
  assert.deepEqual(walk(heightsOfPiece(block), TIP, p, p.items), []);
  for (const q of p.items) assert.ok(q.touches[0].z > -1 + 0.03, 'over the jaws');
  assert.match(p.says[0], /^It touches the top, the (left|back) and the (left|back)\.$/);
  assert.ok(Math.abs(p.items.find((q) => q.id === 'y').touches[0].to - 2) < 1e-4);
});
test('jaws as high as the piece hide a side: the bore that is there already finds it', () => {
  const res = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_fits.json', import.meta.url)));
  const hole = (x, y) => Math.hypot(x - 1.2, y - 1.6) < 0.3755 / 2, block = piece([0, 0, -0.75], [4, 2, 0], (x, y, z) => hole(x, y) && z > -0.45), tip = { d: 0.118, stem: 1 };
  const p = findPiece(block, { tip, boxes: jaws(-0.1), res, setup: res.setups[0] });
  assert.deepEqual([p.way, p.items.length], ['bore', 1]);
  assert.ok(Math.hypot(p.items[0].at[0] - 1.2, p.items[0].at[1] - 1.6) < 1e-3);
  assert.deepEqual(walk(heightsOfPiece(block), tip, p, p.items), []);
  const f = foundPiece(p, got(p, [0.003, -0.002]));
  assert.ok(Math.abs(f.off.X - 0.003) < 1e-9 && Math.abs(f.off.Y + 0.002) < 1e-9);
  // the bore is not cut yet: then X alone can be found, and it says so
  const raw = findPiece(piece([0, 0, -0.75], [4, 2, 0]), { tip, boxes: jaws(-0.1), res, setup: res.setups[0] });
  assert.match(raw.says.join(' '), /Y can't be found/);
  assert.deepEqual([...new Set(raw.items.map((q) => q.name))], ['the left']);
});
test('a piece that the first holding has cut: the tip goes where the metal is now', () => {
  // turned over: a step all round, 0.4 deep, and a rib in the middle of the top
  const p0 = piece([-2, -1, -1], [2, 1, 0], (x, y, z) => z > -0.4 && (Math.abs(x) > 1.6 || Math.abs(y) > 0.7)), p = findPiece(p0, { tip: TIP });
  assert.deepEqual(walk(heightsOfPiece(p0), TIP, p, p.items), []);
  for (const q of p.items) assert.ok([1.6, 0.7, 2, 1].some((v) => Math.abs(Math.abs(q.touches[0].to) - v) < 2e-3), `${q.touches[0].to}`);
  assert.equal(findPiece(piece([0, 0, -1], [1, 1, 0], (x, y, z) => z > -Math.abs(x - 0.5)), { tip: TIP }).why, 'There is no flat place on top with room for the tip');
  assert.match(findPiece(piece([0, 0, -1], [2, 2, 0]), { tip: { d: 0.25, stem: 0.1 } }).why, /No side stands free/);
});
test('what it says: it fits, take the measured one, is it seated', () => {
  const p = findPiece(piece([0, 0, -1.5], [4, 2, 0]), { tip: TIP }), said = (...a) => foundPiece(p, got(p, ...a));
  assert.deepEqual([said([0.001, -0.001]).say, said([0.001, -0.001]).take], ['fits', null]);
  const small = said([0.004, 0.0005]);
  assert.equal(small.text, '0.004 in off in X, to the right: take the measured one?');
  assert.deepEqual([small.say, +small.take.X.toFixed(6), +small.take.Y.toFixed(6)], ['take', 0.004, 0.0005]);
  assert.equal(said([0.2, 0]).text, '0.2 in off in X, to the right: is it seated?');
  assert.equal(said([0.004, -0.006, 0.01]).text.replace(/^.*: /, ''), 'take the measured place?');
  assert.ok(Math.abs(said([0, 0, 0.01]).off.Z - 0.01) < 1e-9);
  const askew = said([0, 0], 0.005);
  assert.deepEqual([askew.say, askew.take], ['seat', null]);
  assert.match(askew.text, /askew, 0\.02 in in 4 in: is it seated/);
});
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'], [28, 0.25, '[DRILL 118] 1/4'], [26, 0.25, '1/4-20 tap'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
test('every holding of a program for the whole part: the piece as the ones before it leave it, the jaws where they are', () => {
  const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url))), all = Object.entries({ ...PARTS, flange: { part: JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_flange.json', import.meta.url))), options: {} } });
  let [found, ways] = [0, new Set()];
  for (const [name, { part, options }] of all.filter(([n]) => ['under_and_front', 'crossing', 'vee_block', 'flange'].includes(n))) {
    const made = makeWhole(part, { ...options, tools: TOOLS, partial: true, few: false });
    assert.ok(made.holdings.length > 1, name);
    made.holdings.forEach((_h, n) => {
      const { piece: p1, o } = holdingToFind(part, made, n), tip = { d: 0.118, stem: 1 }, p = findPiece(p1, { tip, ...o });
      if (p.why) { assert.match(p.why, /side|flat/, `${name} ${n + 1}`); return; }
      found += 1;
      for (const way of p.ways) { ways.add(way); const q = findPiece(p1, { tip, ...o, way }); assert.equal(q.way, way); assert.deepEqual(walk(heightsOfPiece(p1), tip, q, q.items), [], `${name} ${n + 1} ${way}`); }
    });
  }
  assert.ok(found >= 7, `${found} holdings`);
  assert.ok(ways.has('sides') && ways.has('round') && ways.has('bore'), [...ways].join());
});
