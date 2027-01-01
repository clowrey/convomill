// A ball end mill far down beside a wall (downBeside(), restOf() in part_surface.js; sturdy() in part_cam.js): no deeper than so thin a cutter stands, and into no hole as narrow as itself (node --test).
// The parts are from tests/test-data/parts-in-python/part_odd.py; for-developers/check_load.mjs does the looking, from the G-code alone.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkPart, modules, wordsOf } from '../../../for-developers/check_load.mjs';

const m = await modules(new URL('../../..', import.meta.url).href), PARTS = JSON.parse(fs.readFileSync(fileNamed('part_odd.json'), 'utf8'));
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const isBall = (t) => /\[BALL\]/.test(t.comment), DANGER = (f) => !['air', 'nothing'].includes(f.kind);
/** balls: the sizes that the shop has of them, and no end mill with round corners then */
const made = (name, { balls = null, ...more } = {}) => {
  const part = m.freshPart(PARTS[name]), { min, max } = m.placePart(part, part.setups[0], 'inch').bounds;
  return checkPart(m, part, { tools: balls ? TOOLS.filter((t) => !/\[BULL/.test(t.comment) && (!isBall(t) || balls.includes(t.diameter))) : TOOLS, material: 'steel', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 }, few: false,
    block: { min: [min[0] - 0.1, min[1] - 0.1, min[2] - 0.3], max: [max[0] + 0.1, max[1] + 0.1, max[2] + 0.05] }, ...more });
};
/** its cuts with a ball, and how thick that is */
const ballsOf = (r) => r.made.cuts.map((c) => ({ ...c, t: TOOLS.find((t) => t.tool === c.tool) })).filter((c) => c.t && isBall(c.t)).map((c) => ({ notes: c.notes, d: c.t.diameter }));

test('where a shoulder ends at an upright wall over a shaft that comes later, the ball makes no hole beside that wall', () => {
  const r = made('shoulders_over_shaft');
  assert.ok(r.made.ok, r.made.errors.join());
  assert.ok(ballsOf(r).some((c) => c.d < 0.1));
  // (the edges that are rounded end at -0.99. On its way to them, outside of the part, it went down to -1.99, as far as it may go, and up again)
  const edges = r.made.cuts.filter((c) => /^BALL MILL ROUNDED EDGES/.test(c.title));
  assert.ok(edges.length && edges.every((c) => c.z > -1.3), edges.map((c) => c.z).join());
  assert.deepEqual(r.finds.filter(DANGER).map(wordsOf), []);
});

test('in a corner 1.45 in down the ball is stout enough for that, and a radius stays that the program tells', () => {
  const r = made('slope_into_corner', { material: 'stainless' }), all = ballsOf(r), last = all[all.length - 1];
  assert.ok(r.made.ok && all.length, r.made.errors.join());
  assert.ok(all.every((c) => 1.45 < 12 * c.d), all.map((c) => c.d).join());
  assert.match(last.notes.join(), /a radius of 0\.\d+ stays in the deep inside corners: a ball of 0\.\d+ would have to reach \d+ times its diameter down there/);
  assert.ok(!r.made.warnings.some((w) => /times its diameter down/.test(w)), r.made.warnings.join());
  assert.deepEqual(r.finds.filter(DANGER).map(wordsOf), []);
});

test('a shop that has only thinner balls: with one that bends it is made and said, one that would break never goes down there', () => {
  const bends = made('slope_into_corner', { balls: [0.09375, 0.0625, 0.03125], material: 'aluminum' });
  assert.deepEqual(ballsOf(bends).map((c) => c.d), [0.09375]);
  assert.ok(bends.made.warnings.some((w) => /has to reach 1[2-7] times its diameter down beside a wall/.test(w)), bends.made.warnings.join());
  const breaks = made('slope_into_corner', { balls: [0.0625, 0.03125], material: 'aluminum', partial: true });
  assert.deepEqual(ballsOf(breaks), []);
  assert.ok([...breaks.made.warnings, ...breaks.made.errors].some((w) => /has to reach \d\d times its diameter down beside a wall, and breaks there: a stouter ball end mill is needed/.test(w)), breaks.made.warnings.join());
});

/** the program as the page makes it, in aluminum: what stays uncut is an error then, and no program comes out */
const whole = (name, balls = null) => {
  const part = m.freshPart(PARTS[name]), { min, max } = m.placePart(part, part.setups[0], 'inch').bounds;
  return m.makeWhole(part, { tools: balls ? TOOLS.filter((t) => !/\[BULL/.test(t.comment) && (!isBall(t) || balls.includes(t.diameter))) : TOOLS, material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 }, few: false, out: 'ngc',
    block: { min: [min[0] - 0.1, min[1] - 0.1, min[2] - 0.3], max: [max[0] + 0.1, max[1] + 0.1, max[2] + 0.05] } });
};

test('a stouter ball that gets to nothing of a small fillet is no choice: the thin one makes it, and that it bends is said', () => {
  const r = whole('deep_fillet', [0.0625, 0.125, 0.25]);
  assert.ok(r.ok, r.errors.join());
  assert.deepEqual(ballsOf({ made: r }).map((c) => c.d), [0.125]);
  assert.ok(r.warnings.some((w) => /has to reach 12 times its diameter down beside a wall/.test(w)), r.warnings.join());
  // (the only other one that goes in would have to reach 25 times its diameter: not made, with the reason)
  const none = whole('deep_fillet', [0.0625, 0.25]);
  assert.equal(none.ok, false);
  assert.match(none.errors.join(), /has to reach 25 times its diameter down beside a wall, and breaks there\. A stouter ball end mill doesn't get into it: a bigger radius in the part/);
});

test('a sliver that the cutter of a low floor leaves beside a slope is the ball\'s when no later cut takes it', () => {
  const r = whole('sliver_by_slope');
  assert.ok(r.ok, r.errors.join());
  assert.ok(!r.warnings.some((w) => /stays uncut/.test(w)), r.warnings.join());
});

test('the bigger radius that a stouter ball leaves on purpose is told, and the part is made all the same', () => {
  const r = whole('slopes_into_corner', [0.0625, 0.25]), all = ballsOf({ made: r });
  assert.ok(r.ok, r.errors.join());
  assert.deepEqual(all.map((c) => c.d), [0.25]);
  assert.match(all[0].notes.join(), /a radius of 0\.125 stays in the deep inside corners: a ball of 0\.0625 would have to reach 2\d times its diameter down there/);
  assert.ok(!r.warnings.some((w) => /stays uncut/.test(w)), r.warnings.join());
});
