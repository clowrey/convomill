// Cutters that work as hard as they may: how steep a hole is wound into, how fast a pointed cutter and a spot drill go, how wide a bite a shallow pocket gets, and a shallow slot at the whole feed
// (planner/part_cam.js, planner/pockets/part_adaptive.js, planner/speeds-and-feeds/part_quicken.js). Run: node --test tests/planner/speeds-and-feeds/test_bite.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { MATERIALS, SHARES, speedsOf, planHoles, windsBy, pointFeed } from '../../../planner/part_cam.js';
import { lightCut } from '../../../planner/pockets/part_adaptive.js';
import { boreWay } from '../../../planner/part_post.js';
import { quickenCuts } from '../../../planner/speeds-and-feeds/part_quicken.js';
import { parseToolCommentProfile } from '../../../planner/tools/tool_comment.js';

const tool = (n, diameter, comment) => ({ tool: n, diameter, comment, profile: parseToolCommentProfile(comment, diameter) });
const SPINDLE = { hp: 5, full: 3750, low: 0 }, MACHINE = { rapid: 100, accel: 10, change: 2 };

test('a cutter that nearly fills its hole winds down as fast as down any ramp, and nowhere more than twice as steep', () => {
  for (const mat of Object.values(MATERIALS)) for (const D of [0.125, 0.25, 0.5, 0.75]) for (const more of [1.02, 1.05, 1.1, 1.25, 1.5, 2, 4]) {
    const d = more * D, pitch = windsBy(mat, D, d), round = Math.PI * Math.min(d - D, 0.85 * D), what = `${mat.name} ${D} in ${d}`;
    assert.ok(pitch <= 2 * mat.ramp * round + 1e-12 && pitch <= 0.15 * D + 1e-12, `${what}: too steep`);
    assert.ok(pitch >= Math.min(0.15 * D, mat.ramp * round) - 1e-12, `${what}: less steep than a ramp`);
    // (its middle goes at the feed of its rim: inches down for each inch of that feed)
    const rim = round + Math.PI * D;
    assert.ok(pitch / rim <= Math.max(SHARES.ramp * mat.ramp, mat.ramp * round / rim) + 1e-12, `${what}: faster down than a ramp is`);
  }
  // 0.8 wide with an 18 mm cutter, 2 in deep: 140 times round it was, over seven minutes
  const way = boreWay({ kind: 'bore', tool: tool(1, 0.7087, 'end mill'), d: 0.8, feed: 45, plunge: 18, pitch: windsBy(MATERIALS.aluminum, 0.7087, 0.8), step: 0.2 }, { x: 0, y: 0, z: -2, from: 0.1 });
  assert.ok(way.filter((m) => m.full).length < 60, `${way.filter((m) => m.full).length} times round`);
});

test('a pointed cutter has a bite, not a rub: in every material no less than a small end mill has, and no more than a broken edge', () => {
  for (const mat of Object.values(MATERIALS)) for (const wide of [0.005, 0.02, 0.06, 0.12, 0.3]) {
    const a = pointFeed(mat, wide, 3000, 2) / 6000, end = speedsOf(mat, 'mill', wide, null, 3000, SPINDLE);
    assert.ok(a >= Math.min(0.003, end.tooth) - 1e-9 && a <= Math.max(0.003, 0.0004) + 1e-9, `${mat.name} ${wide}: ${a} a tooth`);
    assert.ok(a <= 2 * Math.max(0.0004, mat.tooth * wide, 0.05 * mat.tooth) + 1e-9, `${mat.name} ${wide}: more than twice as much`);
  }
  assert.ok(Math.abs(pointFeed(MATERIALS.aluminum, 0.02, 3750, 2) - 6) < 1e-9 && pointFeed(MATERIALS.titanium, 0.02, 3750, 2) < 3 + 1e-9);
});

test('a spot drill turns as fast as its spots are wide, with its rim no faster than a drill\'s', () => {
  const spot = tool(22, 0.5, '[CHAMFER 90] 1/2 90-deg spot drill'), hole = (d, x) => ({ x, y: 0, end: 'open', gap: Infinity, levels: [{ type: 'cyl', r: d / 2, top: 0, bottom: -0.5, faces: [] }] });
  const plan = (d, material) => planHoles({ holes: [0, 1, 2].map((x) => hole(d, x)), odd: [], elsewhere: [], lost: [], missing: [] }, [spot, tool(1, d, `${d} drill`)], { stock: { min: [-1, -1, -0.5], max: [3, 1, 0] }, bottom: -0.5, top: 0, material, quick: true, maxRpm: 3750, spindle: SPINDLE, pockets: [], outline: null, spot: true }).cuts.find((c) => c.kind === 'spot');
  for (const material of ['aluminum', 'steel']) {
    const mat = MATERIALS[material], own = speedsOf(mat, 'spot', 0.5, spot, 3750, SPINDLE), [small, big] = [plan(0.201, material), plan(0.5, material)];
    for (const [c, d] of [[small, 0.201], [big, 0.5]]) {
      const wide = 0.8 * d;
      assert.ok(Math.PI * wide * c.rpm / 12 < 1.05 * 0.6 * mat.drill, `${material} ${d}: ${c.rpm} a minute is too fast for a spot ${wide} wide`);
      assert.ok(Math.abs(c.feed / c.rpm / (own.feed / own.rpm) - 1) < 0.05, 'as far in a turn as ever');
    }
    assert.ok(small.rpm > 2 * own.rpm && small.rpm > big.rpm, `${material}: ${small.rpm} and ${big.rpm}, ${own.rpm} for all of its width`);
  }
});

test('quick roughing takes a wide bite where the place is no deeper than a slot may be, and a thin one where it is deep', () => {
  for (const [material, D] of [['aluminum', 0.25], ['aluminum', 0.5], ['steel', 0.5], ['steel', 0.75], ['stainless', 0.5]]) {
    const mat = MATERIALS[material], t = { diameter: D, comment: 'end mill, carbide' }, slot = speedsOf(mat, 'mill', D, t, 3750, SPINDLE);
    const cut = (deep, step = mat.step) => lightCut({ tool: t, material, deep, full: mat.deep, step, slot, limit: 3750, carbide: true, power: () => 1e9 });
    const load = (c) => c.layer * c.bite * c.feed / (c.rpm * slot.teeth) / (mat.deep * D * D * SHARES.slot * slot.tooth), gone = (c) => c.layer * c.bite * c.feed;
    const [shallow, thin] = [cut(0.9 * mat.deep * D), cut(0.9 * mat.deep * D, 0)], what = `${material} ${D}`;
    assert.ok(shallow.bite > 1.3 * thin.bite && shallow.bite <= mat.step * D + 1e-9, `${what}: ${shallow.bite} where it was ${thin.bite}`);
    assert.ok(gone(shallow) > 1.1 * gone(thin), `${what}: no more metal in a minute`);
    assert.ok(load(shallow) <= 0.76, `${what}: ${load(shallow)} of what it stands in a slot`);
    assert.ok(shallow.rpm <= slot.rpm, 'with its edge longer in the metal no faster than in a slot');
    assert.deepEqual(cut(2 * D), cut(2 * D, 0), `${what}: a deep one as ever`);
  }
});

// a 1/2 in cutter in a block of 4 x 3 x 1: a slot along X so deep, at the share for slots
const HALF = tool(7, 0.5, '1/2 end mill'), HOW = { mat: MATERIALS.steel, limit: 3750, spindle: SPINDLE, machine: MACHINE, standing: null, finished: 0, out: 'ngc' };
function slotOf(z, { more = {}, f = 'slot', s, from = z, after = true } = {}) {
  const rpm = 600, feed = rpm * 2 * 0.0025, own = { use: 'mill', tool: HALF, rpm, feed, plan: [rpm, feed], of: { through: false, walls: [] } };
  const path = [{ g: 0, x: -0.4, y: 1.5 }, { g: 0, z: 0.1 }, { g: 1, z: from, f: 'down' }, { g: 1, x: 4.4, ...(from === z ? {} : { z }), f, ...(s ? { s } : {}) }, { g: 0, z: 0.1 }];
  const c = { ...own, kind: 'pocket', key: 'k', at: [{ x: -0.4, y: 1.5, z, path }], ...more }, plan = { cuts: [c, ...(after ? [{ ...own, kind: 'walls', key: 'w', at: [{ x: -0.4, y: 1.5, z, path: [{ g: 0, x: -0.4, y: 1.5 }, { g: 0, z: 0.1 }] }] }] : [])], now: { min: [0, 0, -1], max: [4, 3, 0] }, clear: 0.1, errors: [] };
  quickenCuts(plan, HOW);
  let x = -0.4, share = 0;
  for (const m of c.at[0].path) { if (m.g && x < 2 && m.x > 2) share = (m.s || 1) * (SHARES[m.f] || 1); x = m.x ?? x; }
  return share;                                       // the share of its feed at which it goes in the middle of the block
}

test('a shallow slot is cut at the whole feed, on a floor too and when it frees the part, a deep one at its share', () => {
  assert.ok(slotOf(-0.02) === 1, `${slotOf(-0.02)}`);
  assert.equal(slotOf(-0.02, { after: false }), 1, 'nothing has to come after it');
  assert.equal(slotOf(-0.02, { more: { kind: 'outline', last: true } }), 1);
  assert.ok(Math.abs(slotOf(-0.125) - SHARES.slot) < 1e-9, 'as deep as a slot may be');
  // (never more than the whole feed, and never more of a load than 0.8 of a slot's)
  for (const z of [-0.03, -0.05, -0.08, -0.1]) { const v = slotOf(z), deep = -z / (MATERIALS.steel.deep * 0.5); assert.ok(v <= 1 && (v < 0.61 || v * deep / 0.6 < 0.82), `${z}: ${v}`); }
  // down a ramp less of a load, as its end cuts too
  assert.ok(slotOf(-0.03, { f: 'ramp', from: 0 }) > 0.9 && Math.abs(slotOf(-0.15, { f: 'ramp', from: -0.05 }) - SHARES.ramp) < 1e-9);
  for (const [what, o] of Object.entries({ 'over tabs': { s: 0.5 }, 'a tight size': { more: { close: true } }, 'typed': { more: { plan: [600, 2] } }, 'walls': { more: { kind: 'walls' } } })) assert.ok(slotOf(-0.02, o) <= SHARES.slot + 1e-9, what);
});
