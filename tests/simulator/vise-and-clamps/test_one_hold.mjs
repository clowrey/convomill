// The vise in the picture of a program that is cut in one clamping (simulator/vise-and-clamps/one_hold.js): where its jaws can be, and when there is none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { heldInOne, heldSaid, oneHold, oneVise } from '../../../simulator/vise-and-clamps/one_hold.js';

const box = { min: [-0.125, -0.125, -1.05], max: [5.125, 4.125, 0.05] }, go = (z, arc) => { const at = [[-0.2, -0.2], [5.2, -0.2], [5.2, 4.2], [-0.2, 4.2], [-0.2, -0.2]]; return at.slice(1).map((p, i) => ({ type: 'feed', tool: 6, start: [...at[i], z], end: [...p, z], ...(arc ? { arc } : {}) })); };
const p = (segments, more = {}) => ({ result: { segments }, segments, workpiece: box, tool_table: { 6: 0.4375 }, ...more });

test('the jaws hold what is under the outline', () => {
  const h = heldInOne(p(go(-0.77)));
  assert.equal(h.how.jaws, 'Y');
  assert.ok(h.how.grip > 0.05 && box.min[2] + h.how.grip <= -0.77 - 0.029, `${h.how.grip} deep`);
  const boxes = oneVise(p(go(-0.77)));
  assert.equal(boxes.filter((b) => b.tone === 'jaw').length, 2);
  // no cutter gets into a jaw
  for (const b of boxes.filter((q) => q.tone === 'jaw')) assert.ok(b.hi[2] <= -0.79);
});
test('what goes through inside the block is nothing to the jaws, what is cut down to its bottom beside them is', () => {
  const hole = { type: 'feed', tool: 6, start: [2, 2, 0], end: [2, 2, -1.2] };
  assert.ok(heldInOne(p([hole])).how);
  assert.match(heldInOne(p(go(-1.05))).why, /right down/);
  // it lies on a board then, and that is said
  assert.deepEqual(oneVise(p(go(-1.05))).map((b) => [b.tone, b.hi[2]]), [['board', -1.05]]);
  assert.match(oneHold(p(go(-1.05))).says, /^On a board, stuck down flat: it is cut all the way round, and no clamp can stay on it\. In a vise/);
  assert.match(oneHold(p(go(-0.98))).says, /stuck down flat/, 'a skin of 0.02 in is nothing to clamp');
  // a slot each way leaves the corners, tabs in a slot round the part leave the rim, one side that stays leaves that: clamps can stand there
  const cross = [[[2, -1], [2, 5]], [[-1, 2], [6, 2]]].map(([a, b]) => ({ type: 'feed', tool: 6, start: [...a, -1.05], end: [...b, -1.05] })), inner = go(-1.05).map((s) => ({ ...s, start: s.start.map((v, i) => (i < 2 ? (v < 1 ? 0.5 : v - 0.7) : v)), end: s.end.map((v, i) => (i < 2 ? (v < 1 ? 0.5 : v - 0.7) : v)) }));
  assert.match(oneHold(p(cross)).says, /^On a board, with clamps or tape/);
  assert.doesNotMatch(oneHold(p(inner)).says, /stuck/);
  assert.doesNotMatch(oneHold(p(go(-1.05).slice(1))).says, /stuck/);
  assert.equal(oneHold(p(go(-0.77))).says, '');
  // the sheet that goes to the machine says it, too, and how deep it sits in the jaws
  assert.match(heldSaid(p(go(-1.05))), /^on a board, stuck down flat: .* on it\. In a vise the cutter would run into the jaws$/);
  assert.match(heldSaid(p(go(-0.77))), /^in a vise, 0\.\d+ in deep in the jaws, on parallels [\d.]+ in high$/);
  assert.match(heldSaid(p(go(-0.77)), null, true), /mm deep in the jaws, on parallels [\d.]+ mm high$/);
  assert.equal(heldSaid(p(go(-0.77), { workpiece: { ...box, estimated: true } })), '');
  // cut away along Y only: held the other way round
  const slot = { type: 'feed', tool: 6, start: [2, -1, -1.05], end: [2, 5, -1.05] };
  assert.equal(heldInOne(p([slot])).how.jaws, 'X');
  // an arc bulges out of its ends
  assert.match(heldInOne(p([{ type: 'feed', tool: 6, start: [2.5, 0.5, -1.05], end: [2.5, 0.5, -1.05], arc: [2.5, 2, 2.6] }, slot])).why, /right down/);
});
test('too wide for the vise, and where nothing is known', () => {
  const wide = { ...p(go(-0.77)), workpiece: { min: [0, 0, -1], max: [9, 8, 0] } };
  assert.match(heldInOne(wide).why, /vise opens 6/);
  assert.match(heldInOne({ ...wide, units: 'mm' }).why, /^it is \d+ mm wide and the vise opens 152$/);
  for (const more of [{ preview: true }, { before: {} }, { origin: { other_side: true } }, { workpiece: { ...box, estimated: true } }, { workpiece: null }, { result: { segments: [] } }]) assert.deepEqual(oneVise(p(go(-0.77), more)), []);
});
test('the vise that the shop has chosen is drawn whole, its jaws where they were', () => {
  const plain = oneVise(p(go(-0.77))), blue = oneVise(p(go(-0.77)), { kind: 'six9', open: 9, wide: 6, high: 1.735 }), x = (a, i) => [a.lo[i], a.hi[i]];
  const faces = (list, tone) => list.filter((b) => b.tone === tone && !b.aside).map((b) => x(b, 1)).flat();
  assert.ok([box.min[1], box.max[1]].every((v) => faces(plain, 'jaw').includes(v) && faces(blue, 'steel').includes(v)));
  const foot = blue.find((b) => b.tone === 'foot'), size = foot.hi.map((v, i) => +(v - foot.lo[i]).toFixed(3));
  assert.deepEqual(size, [7.391, 16.81, 0.85]);
  // nothing of it stands higher than its jaws
  assert.ok(Math.max(...blue.filter((b) => !/stop|parallel/.test(b.tone)).map((b) => b.hi[2])) <= Math.max(...blue.filter((b) => b.tone === 'steel').map((b) => b.hi[2])) + 1e-9);
});
