// Ordinary shapes together in an odd way (tests/test-data/parts-in-python/part_odd.py): nothing that breaks a cutter. for-developers/check_load.mjs does the looking, from the G-code alone (node --test).
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkLoad, checkPart, modules, wordsOf } from '../../for-developers/check_load.mjs';

const m = await modules(new URL('../..', import.meta.url).href), PARTS = JSON.parse(fs.readFileSync(fileNamed('part_odd.json'), 'utf8'));
const TOOLS = fs.readFileSync(new URL('../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const SHOP = { tools: TOOLS, material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 } };
/** round: so much more block on each side than the part has */
const made = (name, more = {}, round = 0.1) => {
  const { broken, ...rest } = more, part = m.freshPart(broken ? { ...PARTS[name], broken } : PARTS[name]), { min, max } = m.placePart(part, part.setups[0], 'inch').bounds;
  return checkPart(m, part, { ...SHOP, block: { min: [min[0] - round, min[1] - round, min[2] - 0.3], max: [max[0] + round, max[1] + round, max[2] + 0.05] }, ...rest });
};

test('a narrow slot that goes on from a wide one is cut from the top where the wide cutter did not get', () => {
  const r = made('slot_goes_on');
  assert.ok(r.made.ok, r.made.errors.join());
  assert.deepEqual(r.finds.filter((f) => !['air', 'nothing'].includes(f.kind)).map(wordsOf), []);
});

for (const [name, how] of [['slope_and_chamfer', 'its cutter has no edges where the metal over that still stands'], ['bevel_and_slope', 'it would come down in that metal at rapid']]) test(`a chamfer beside a slope comes after the slope: ${how}`, () => {
  const r = made(name, { few: false }), at = (q) => r.cuts.findIndex((c) => q.test(c.title) && c.minutes > 0.02);
  assert.ok(r.made.ok, r.made.errors.join());
  assert.ok(at(/^CHAMFER/) > at(/CURVES|SLOPE/) && at(/CURVES|SLOPE/) >= 0, r.cuts.map((c) => c.title).join());
  assert.deepEqual(r.finds.filter((f) => !['air', 'nothing'].includes(f.kind)).map(wordsOf), []);
});

test('the deeper part of a slot that runs out of a big block begins where the metal does, outside of the part too', () => {
  const few = [[1, 0.5, '1/2 end mill 4 flute HSS'], [3, 0.25, '1/4 end mill 2 flute HSS'], [4, 0.125, '1/8 end mill 2 flute HSS'], [17, 0.75, '3/4 end mill 4 flute HSS']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: m.parseToolCommentProfile(comment, diameter) }));
  const r = made('round_floor', { few: false, material: 'steel', tools: few, maxRpm: 2500, spindle: { hp: 1, full: 2500, low: 0 } }, 0.5);
  assert.ok(r.made.ok, r.made.errors.join());
  assert.deepEqual(r.finds.filter((f) => !['air', 'nothing'].includes(f.kind)).map(wordsOf), []);
});

test('a deep V groove in a block that goes on past its ends: the pointed cutter goes nowhere that is not cleared for its shank', () => {
  const r = made('deep_vee', { few: false, material: 'steel' }, 0.6);
  assert.ok(r.made.ok && r.cuts.some((c) => /^V GROOVE/.test(c.title)), r.made.errors.join());
  assert.deepEqual(r.finds.filter((f) => !['air', 'nothing'].includes(f.kind)).map(wordsOf), []);
});

test('the edge of a hole that no tool here makes stays as it is: the pointed cutter does not come down in full metal', () => {
  const r = made('open_bore', { few: false, broken: 0.01, tools: TOOLS.filter((t) => t.diameter > 0.38 || /chamfer/i.test(t.comment)) });
  const front = r.made.holdings.find((h) => h.side === 'Front' && h.ok);
  assert.ok(r.made.ok && front, r.made.holdings.map((h) => h.side).join());
  const ways = r.made.program.split('\n').slice(front.lines[0].stop, front.lines[0].to).map((l) => /^G[0-3] X(-?[\d.]+) Y(-?[\d.]+)/.exec(l)).filter(Boolean).map((q) => [+q[1], +q[2]]);
  assert.ok(ways.some(([x, y]) => Math.hypot(x - 1.4, y - 0.3) < 0.2), 'the other one is made, and its edge broken');
  assert.deepEqual(ways.filter(([x, y]) => Math.hypot(x - 0.6, y - 0.5) < 0.15), []);
  assert.deepEqual(r.finds.filter((f) => !['air', 'nothing'].includes(f.kind)).map(wordsOf), []);
});

test('a flat floor further down than an end mill gets is drilled, and the point of the drill stops on it', () => {
  const r = made('deep_flat_hole', { few: false }), titles = r.cuts.map((c) => c.title);
  assert.ok(r.made.ok, r.made.errors.join());
  assert.deepEqual([titles.includes('DRILL 0.125'), titles.includes('BORE 0.125'), titles.includes('BORE 0.500')], [true, false, true]);
  const low = Math.min(...[...r.made.program.matchAll(/^\(DRILL 0\.125: 1\)([^(]*)/gm)].flatMap((q) => [...q[1].matchAll(/Z(-[\d.]+)/g)].map((z) => +z[1])));
  assert.ok(Math.abs(low + 1.1) < 2e-3, `its point goes to ${low}`);
  // (a table without that drill: with a thin end mill it is said what that means, and with one that can't get there at all the hole is not made)
  const none = (d) => made('deep_flat_hole', { few: false, tools: TOOLS.filter((t) => t.diameter < d || t.diameter > 0.24) }).made.warnings.join();
  assert.match(none(0.08), /BORE 0\.125: T\d+ has to reach 1\d times its diameter down: so long and thin it bends, and breaks easily\. Better put a 1\/8 \(0\.125\) drill in the tool table/);
  assert.match(none(0.06), /Not made: BORE 0\.125: T\d+ has to reach [12]\d times its diameter down, and breaks there/);
});

test('no cutter goes down further beside a wall than one so thin is sold: a radius stays in the corners instead', () => {
  const r = made('tight_corners', { few: false }), walls = r.cuts.filter((c) => /WALLS|CORNERS/.test(c.title) && c.minutes > 0.02);
  assert.ok(r.made.ok && walls.length, r.made.errors.join());
  const wide = walls.map((c) => TOOLS.find((t) => t.tool === c.tool).diameter);
  assert.ok(wide.every((d) => d * 12 >= 1.7), wide.join());
  assert.ok(Math.min(...wide) <= 0.25, `the radius is no bigger than need be: ${wide.join()}`);
  assert.match(r.made.warnings.join(), /its corners of radius 0\.0625 need an end mill of 0\.125 or less/);
  assert.deepEqual(r.finds.filter((f) => !['air', 'nothing'].includes(f.kind)).map(wordsOf), []);
});

test('a deep bore with a thin cutter: the last way round takes no more at once than such a cutter stands', () => {
  // (no drill of that size and no stouter end mill: 1/8 in in a hole of 0.24, 11 times as deep as the cutter is wide)
  const few = [[1, 0.125, '1/8 end mill 2 flute HSS'], [2, 0.5, '1/2 end mill 4 flute HSS'], [3, 0.2, '0.2 drill'], [4, 0.5, '[CHAMFER 90] 1/2 90-deg spot drill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: m.parseToolCommentProfile(comment, diameter) }));
  const r = made('deep_bore', { few: false, tools: few });
  assert.ok(r.made.ok && r.cuts.some((c) => c.title === 'BORE 0.240' && c.tool === 1), r.made.errors.join());
  assert.deepEqual(r.finds.filter((f) => !['air', 'nothing'].includes(f.kind)).map(wordsOf), []);
});

test('a tap that the spindle can not turn is found in a program', () => {
  const program = ['G20', 'T900 M6', 'S300 M3', '(TAP 1/2-13: 1)', 'G0 X1 Y1', 'G0 Z0.3', 'G1 Z-0.5 F23.077', 'G1 Z0.3'].join('\n'), tools = [{ tool: 900, diameter: 0.5, comment: '1/2-13 tap', profile: {} }], part = m.freshPart(PARTS.deep_flat_hole);
  const look = (spindle) => checkLoad(m, part, { block: { min: [0, 0, -1.25], max: [2.5, 2, 0] }, programs: [{ ok: true, n: 1, side: 'Top', face: '+Z', program }] }, tools, { material: 'steel', spindle, maxRpm: 3750 }).finds.filter((f) => f.kind === 'heavy').length;
  assert.deepEqual([look({ hp: 1, full: 3000, low: 0 }), look({ hp: 5, full: 3750, low: 420 })], [1, 0]);
});
