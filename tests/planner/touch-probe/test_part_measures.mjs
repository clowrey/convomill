// what a touch probe can measure of a finished part, where it goes for it and what is left out (planner/touch-probe/part_measures.js, planner/touch-probe/touch_plan.js): node --test test_part_measures.mjs
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { measuresOf, holdBoxes, chosen, resultRows, forCutters } from '../../../planner/touch-probe/part_measures.js';
import { orderFor, minutesFor, seenFrom, putAt } from '../../../planner/touch-probe/touch_plan.js';
import { viewOf } from '../../../planner/pockets/part_pockets.js';
import { walk } from '../../helpers/tip_walk.mjs';

const TIP = { d: 0.118, stem: 1 }, load = (n) => { const r = JSON.parse(fs.readFileSync(fileNamed(`${n}.json`))); r.edges ||= []; return r; };
/** the part as if every cut had been right: its own heights, with air round it. more(map): what is changed in them */
function cut(res, more = () => {}) {
  const v = viewOf(res, res.setups[0]), low = Math.min(...v.height.filter((q) => q > -Infinity)), bottom = Math.min(low, res.bounds.min[2] * (res.units === 'mm' ? 1 / 25.4 : 1)) - 0.01;
  const map = { lo: [v.X0, v.Y0, bottom], span: [v.nx * v.cx, v.ny * v.cy, 1], w: v.nx, h: v.ny, z: Float32Array.from(v.height, (q) => (q === -Infinity ? bottom : q)), bottom };
  more(map);
  return map;
}
const of = (name, o = {}, tip = TIP, more) => { const res = load(name), map = cut(res, more), plan = measuresOf(res, res.setups[0], map, tip, o); return { res, map, plan, tip }; };
const every = (p) => p.items.flatMap((g) => [g, ...g.more]), item = (p, t) => p.items.find((g) => g.what.includes(t));

test('every size of a plate with pockets has its true value, and the tip gets there without touching anything before', () => {
  const { map, plan } = of('part_pockets');
  for (const [what, want] of [['Hole 0.266', 0.266], ['Round boss 0.7', 0.7], ['Length, X', 8], ['Width, Y', 5], ['Pocket, X 2 in', 2], ['Pocket, Y 2 in', 2], ['Slot, Y 0.4', 0.4], ['Depth 0.7', 0.7], ['Depth 0.3', 0.3]]) {
    const q = item(plan, what);
    assert.ok(q, what);
    assert.ok(Math.abs(q.want - want) < 1e-4, `${what}: ${q.want}`);
  }
  assert.deepEqual(walk(map, TIP, plan, every(plan)), []);
  assert.ok(plan.left.some((q) => q.what === 'Threads') && plan.left.some((q) => /slanted/.test(q.what)) && plan.left.some((q) => q.what === 'Height, Z'));
  assert.ok(!plan.items.some((g) => /^Boss, [XY]/.test(g.what)) && !item(plan, 'Wall, Y 1.3'), 'what lies between two pockets of other depths is nobody\'s size');
});
test('on other parts, with other tips, nothing is in the way either', () => {
  let n = 0;
  for (const name of ['part_fits', 'part_flange', 'part_pads', 'part_dowel', 'part_tricky', 'part_notch', 'part_bay', 'part_deep']) for (const tip of [TIP, { d: 0.25, stem: 0.6 }]) {
    const { map, plan } = of(name, {}, tip);
    if (plan.why) continue;
    n += every(plan).length;
    assert.deepEqual(walk(map, tip, plan, every(plan)), [], `${name} ${tip.d}`);
  }
  assert.ok(n > 60, `${n} sizes`);
});
test('what matters is proposed: fits, the outside, one size of each cutter, the deepest floor; alike ones once', () => {
  const { plan } = of('part_fits', { sure: true }), ticks = plan.items.filter((g) => g.tick);
  assert.deepEqual(ticks.filter((g) => g.fit).map((g) => g.what), ['Reamed hole 0.25 in', 'Reamed hole 0.2505 in', 'Reamed hole 0.2495 in']);
  assert.ok(ticks.some((g) => g.what.startsWith('Length')) && ticks.length <= 8);
  const four = item(plan, 'Reamed hole 0.25 in');
  assert.ok(four.n > 1 && four.more.length === four.n - 1);
  assert.equal(chosen(plan, { [four.id]: true }).length, 1);
  assert.equal(chosen(plan, { [four.id]: 'all' }).length, four.n);
  assert.equal(new Set(every(plan).map((q) => q.id)).size, every(plan).length);
  // how it is held is not known: sides that a jaw may hide are not proposed
  assert.ok(of('part_fits', { sure: false }).plan.items.filter((g) => g.ask).every((g) => !g.tick));
});
test('what the tip can\'t reach is left out, with the reason', () => {
  const why = (r, t) => (r.plan.left.find((q) => q.what.includes(t)) || {}).why || '';
  assert.match(why(of('part_pockets', {}, { d: 0.25, stem: 1 }), 'Hole 0.266'), /no room for the tip, 0\.25 in/);
  assert.match(why(of('part_pockets', {}, { d: 0.118, stem: 0.15 }), 'Hole 0.266'), /stem is too short/);
  // a pocket that was not cut, and one with something left in it
  const full = of('part_pockets', {}, TIP, (m) => { for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) { const x = m.lo[0] + (i + 0.5) / m.w * m.span[0], y = m.lo[1] + (j + 0.5) / m.h * m.span[1]; if (x < 3 && y > 3.6 && y < 4.4) m.z[j * m.w + i] = 0; } });
  assert.ok(!item(full.plan, 'Slot, Y 0.4') || every(full.plan).filter((q) => q.what === 'Slot, Y 0.4 in').every((q) => q.at[0] > 3));
  assert.deepEqual(walk(full.map, TIP, full.plan, every(full.plan)), []);
  // jaws front and back, higher than the walls that are to be touched, and a clamp
  const res = load('part_fits'), map = cut(res), block = { min: [0, 0, -0.75], max: [4, 2, 0] }, held = (grip) => measuresOf(res, res.setups[0], map, TIP, holdBoxes({ ...res, holding: [{ kind: 'vise', jaws: 'Y', grip }] }, res.setups[0], block));
  assert.ok(item(held(0.2), 'Width, Y'));
  assert.ok(!item(held(0.6), 'Width, Y') && /jaw/.test(held(0.6).left.find((q) => q.what.startsWith('Width')).why));
  const c = holdBoxes(res, res.setups[0], block, [{ x: 0, y: 1, z: 0, w: 1, d: 2.2, h: 0.75 }]), p = measuresOf(res, res.setups[0], map, TIP, c);
  assert.match(p.left.find((q) => q.what.startsWith('Length')).why, /a clamp is in the way/);
  assert.ok(p.high >= 0.95);
});
test('a part without a flat top, and one in millimetres', () => {
  const res = load('part_pads'), none = { ...res, faces: res.faces.map((f) => ({ ...f, type: 'BSPLINE' })) };
  assert.match(measuresOf(none, res.setups[0], cut(res), TIP).why, /no flat top/);
  const k = 25.4, mm = { ...load('part_pockets'), units: 'mm' };
  mm.verts = mm.verts.map((v) => v * k); mm.bounds = { min: mm.bounds.min.map((v) => v * k), max: mm.bounds.max.map((v) => v * k) }; mm.faces = mm.faces.map((f) => ({ ...f, ...(f.radius ? { radius: f.radius * k, axis: f.axis.map((v, i) => (i < 3 ? v * k : v)) } : {}) })); mm.threads = [];
  const p = measuresOf(mm, mm.setups[0], cut(mm), TIP, { show: (v) => `${+(v * k).toFixed(2)} mm` });
  assert.ok(Math.abs(item(p, 'Hole 6.76 mm').want - 0.266) < 1e-4);
});
test('the cutter that made a size is known when it is one alone, and the measured size goes back to it', () => {
  const list = { cuts: [{ key: 'pocket 1', kind: 'pocket', title: 'POCKET 2 X 2', tool: 9, size: [2, 2] }, { key: 'walls 1', kind: 'walls', title: 'WALLS OF POCKET 2 X 2', tool: 7, size: [2, 2] }, { key: 'bore 1', kind: 'bore', title: 'BORE', tool: 5, size: [0.266] }, { key: 'edge', kind: 'edge', tool: 4 }] };
  const { plan } = of('part_pockets', { list });
  assert.equal(item(plan, 'Pocket, X 2 in').tool, 7);
  assert.equal(item(plan, 'Hole 0.266').tool, 5);
  assert.deepEqual([item(plan, 'Length, X').tool, item(plan, 'Length, X').outside], [4, true]);
  const q = item(plan, 'Hole 0.266'), rows = resultRows(plan, [{ id: 'top', z: 1 }, { id: q.id, got: 0.262, at: [1.501, 1.5] }, { id: item(plan, 'Depth 0.7').id, got: 0.7, at: [1, 1] }], 0.003);
  assert.deepEqual(rows.map((r) => [+r.off.toFixed(4), r.good]), [[-0.004, false], [0, true]]);
  assert.ok(Math.abs(rows[0].moved[0] - 0.001) < 1e-9);
  assert.deepEqual(forCutters(rows).map((r) => [r.tool, r.got, r.keys]), [[5, 0.262, ['bore 1']]]);
});
test('the first of several in a plate: seen from the part, and put back', () => {
  const res = load('part_pads'), map = cut(res), at = [3, -2], far = { ...map, lo: [map.lo[0] + 3, map.lo[1] - 2, map.lo[2]] }, q = seenFrom(far, [], at);
  const a = measuresOf(res, res.setups[0], map, TIP), b = putAt(measuresOf(res, res.setups[0], q.map, TIP), at);
  assert.deepEqual(walk(far, TIP, b, every(b)), []);
  assert.ok(Math.abs(b.first.x - a.first.x - 3) < 1e-9 && Math.abs(b.items[0].touches[0].to - a.items[0].touches[0].to - (a.items[0].touches[0].axis === 'X' ? 3 : -2)) < 1e-9);
});
test('what is sent is only what the service asks for, and how long it takes is about right', () => {
  const { plan } = of('part_pockets'), some = chosen(plan, Object.fromEntries(plan.items.filter((g) => g.tick).map((g) => [g.id, true]))), o = orderFor('part', plan, some);
  assert.deepEqual(Object.keys(o), ['what', 'first', 'high', 'items']);
  assert.deepEqual(Object.keys(o.items[0]), ['id', 'kind', 'name', 'touches']);
  const m = minutesFor(plan, some, { over: 60, go: 30, fast: 10, slow: 2 });
  assert.ok(m > 1 && m < 12, `${m}`);
});
