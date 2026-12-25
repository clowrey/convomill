// Slow already when the slower move begins (planner/speeds-and-feeds/slow_in_time.js). Run: node --test tests/planner/speeds-and-feeds/test_slow_in_time.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { slowInTime, cornerReach } from '../../../planner/speeds-and-feeds/slow_in_time.js';
import { wayOf } from '../../../planner/speeds-and-feeds/part_load.js';

const made = (path, more = {}) => { const plan = { errors: [], clear: 0.1, cuts: [{ kind: 'outline', feed: 10, at: [{ x: 0, y: 0, start: { x: 0, y: 0, z: 0 }, path }], ...more }] }; const bits = slowInTime(plan); return { bits, path: plan.cuts[0].at[0].path }; };
/** [length, feed] of each move */
const along = (path) => { let at = [0, 0, 0]; return path.map((m) => { const w = wayOf(at, m); at = w.b; return [+w.long.toFixed(4), +(10 * (m.s || 1)).toFixed(3)]; }); };
const bend = (deg, x = 1, l = 1) => ({ g: 1, x: x + l * Math.cos(deg * Math.PI / 180), y: l * Math.sin(deg * Math.PI / 180) });

test('straight on LinuxCNC has slowed down by itself: nothing is changed, unless the slower move is so short that a corner at its other end takes all of it', () => {
  assert.equal(made([{ g: 1, x: 1, y: 0, s: 5 }, { g: 1, x: 2, y: 0 }]).bits, 0);
  assert.deepEqual(along(made([{ g: 1, x: 1, y: 0, s: 5 }, { g: 1, x: 1.1, y: 0 }, bend(1, 1.1)]).path), [[0.95, 50], [0.05, 9.8], [0.1, 10], [1, 10]]);
});
test('before a slight bend the last bit of the fast move is slow already, in two pieces, and after one the first bit', () => {
  assert.deepEqual(along(made([{ g: 1, x: 1, y: 0, s: 5 }, bend(2)]).path), [[0.935, 50], [0.05, 9.8], [0.015, 10], [1, 10]]);
  assert.deepEqual(along(made([{ g: 1, x: 1, y: 0 }, { ...bend(2), s: 5 }]).path), [[1, 10], [0.015, 9.8], [0.985, 50]]);          // (a trace slower: at the same feed LinuxCNC makes one line of the two)
  // (its corner reaches 0.11 in by the measure of LinuxCNC's own motion: it was at 0.09 there)
  assert.ok(Math.abs(cornerReach(Math.cos(2 * Math.PI / 180), 0.001) - 0.1146) < 1e-3);
});
test('straight on at a slant there is a bend, too, once the numbers are rounded', () => {
  assert.deepEqual(along(made([{ g: 1, x: 1, y: 0.5, s: 5 }, { g: 1, x: 1.2, y: 0.6 }]).path).map(([, f]) => f), [50, 9.8, 10, 10]);
  assert.equal(made([{ g: 1, z: -1, s: 5 }, { g: 1, z: -2 }]).bits, 0);
});
test('round a sharp corner it is slow anyway', () => {
  assert.equal(made([{ g: 1, x: 1, y: 0, s: 5 }, bend(90)]).bits, 0);
});
test('a little faster does no harm', () => {
  assert.equal(made([{ g: 1, x: 1, y: 0, s: 1.25 }, bend(2)]).bits, 0);
});
test('short moves before the bend are slow as a whole, as far back as the corners reach', () => {
  const steps = Array.from({ length: 40 }, (_v, i) => ({ g: 1, x: 0.01 * (i + 1), y: (i % 2) * 2e-4, s: 5 })), { path } = made([...steps, { g: 1, x: 1.4, y: -0.02 }]), slow = along(path).filter(([, f]) => f <= 10).length;
  assert.ok(slow >= 6 && slow < 9, JSON.stringify(along(path).slice(-6)));
  assert.deepEqual(path.at(-1), { g: 1, x: 1.4, y: -0.02 });
});
test('an arc is cut in two where it is, and the way stays as it was', () => {
  const { path } = made([{ g: 3, x: 1, y: 1, cx: 0, cy: 1, s: 5 }, { g: 1, x: 0.96, y: 2 }]);
  assert.equal(path.length, 3);
  assert.ok(path.slice(0, 2).every((m) => Math.abs(Math.hypot(m.x, m.y - 1) - 1) < 1e-9 && m.cx === 0) && path[1].x === 1 && path[1].y === 1);
});
test('neither rapid moves nor cuts of one feed are touched', () => {
  const path = [{ g: 0, x: 1, y: 0 }, { g: 1, x: 2, y: 0.02 }, { g: 0, z: 1 }];
  assert.equal(made(path).path, path);
});

// ---- an arc and the next move, at a slight bend: a quarter of a circle of 0.35 in, then on along Y, 0.0015 rad off
const quarter = (turn, s) => [{ g: 3, x: 0.35, y: 0.35, cx: 0, cy: 0.35, s }, { g: 1, x: 0.35 - 2 * Math.sin(turn), y: 0.35 + 2 * Math.cos(turn), s }];
const onArc = (path, accel) => { const plan = { errors: [], clear: 0.1, cuts: [{ kind: 'edge', feed: 10, at: [{ x: 0, y: 0, start: { x: 0, y: 0, z: 0 }, path }] }] }; const bits = slowInTime(plan, { accel }); return { bits, path: plan.cuts[0].at[0].path }; };
test('an arc that ends in a slight bend is left no further than the tolerance: slower there, by how fast the machine speeds up', () => {
  const feeds = (accel) => along(onArc(quarter(0.0015, 5.3), accel).path).map(([, f]) => f);
  const all = feeds(5), b = Math.max(...all.slice(1, -1));
  assert.ok(all[0] === 53 && all.at(-1) === 53 && all.slice(1, -1).every((f) => Math.abs(f / b - 1) < 0.021) && Math.abs(b - 60 * Math.sqrt(5 * Math.sqrt(3 * 0.001 * 0.35))) < 0.1, String(all));          // (24 in/min: LinuxCNC was 0.0014 in off at 26, and 0.018 at 53)
  assert.ok(Math.abs(Math.max(...feeds(10).slice(1, -1)) / b - Math.SQRT2) < 0.01, String(feeds(10)));
  assert.equal(onArc(quarter(0.0015, 5.3), 40).bits, 0);
});
test('one that goes on straight, one that bends the other way, one with a real corner, and one at a slow feed, stay as they are', () => {
  for (const turn of [0, -0.0015, 0.1]) assert.equal(onArc(quarter(turn, 5.3), 5).bits, 0, String(turn));
  assert.equal(onArc(quarter(0.0015, 2), 5).bits, 0);
});
test('a small arc is slower as a whole', () => {
  const path = [{ g: 3, x: 0.1, y: 0.1, cx: 0, cy: 0.1, s: 4 }, { g: 1, x: 0.1 - 2 * Math.sin(0.0015), y: 0.1 + 2 * Math.cos(0.0015), s: 4 }], made = onArc(path, 5).path;
  assert.equal(made.filter((m) => m.g === 3).length, 1);
  assert.ok(along(made)[0][1] < 18 && along(made)[1][1] < 18 && along(made).at(-1)[1] === 40);
});
test('an arc that was cut in two is slow in time as well, though it goes on in the same direction', () => {
  const at = (w) => ({ x: Math.sin(w), y: 1 - Math.cos(w), cx: 0, cy: 1 }), { path } = made([{ g: 3, ...at(0.4), s: 5 }, { g: 3, ...at(0.9) }]);
  assert.deepEqual(along(path).map(([, f]) => f), [50, 9.8, 10]);
});

// ---- real places in the examples where LinuxCNC still went too fast, by the way it had really gone (tests/linuxcnc/through_check.py): what it makes one line of is its own matter
const from = (x, y, feed, path) => { const plan = { errors: [], clear: 0.1, cuts: [{ kind: 'outline', feed, at: [{ x, y, start: { x, y, z: 0 }, path }] }] }; const bits = slowInTime(plan); return { bits, path: plan.cuts[0].at[0].path, feeds: plan.cuts[0].at[0].path.map((m) => +(feed * (m.s || 1)).toFixed(2)) }; };
test('gearbox cover: an arc so flat that it is a line to LinuxCNC, and a faster one after it: the bit between has a feed of its own, else it is one with the slower', () => {
  const { path, feeds } = from(1.3511, 1.2149, 27, [{ g: 3, x: 1.293, y: 1.2765, cx: 0, cy: 0 }, { g: 3, x: 1.2113, y: 1.3544, cx: 0, cy: 0, s: 45 / 27 }]);
  assert.deepEqual(feeds, [27, 26.46, 45]);
  assert.ok(Math.abs(Math.hypot(path[1].x - 1.293, path[1].y - 1.2765) - 0.015) < 1e-4);
});
test('gearbox cover: and before a slower one', () => {
  const { feeds } = from(-2.0224, -0.8678, 33.19, [{ g: 3, x: -1.9589, y: -1.0031, cx: 0, cy: 0, s: 44.25 / 33.19 }, { g: 3, x: -1.9237, y: -1.069, cx: 0, cy: 0 }]);
  assert.deepEqual(feeds, [44.25, 32.53, 33.19]);
});
test('axle hub: straight on from a slower move into a faster one that goes over into a flat arc: LinuxCNC makes one line of these, a little askew, and there is a bend', () => {
  const line = [{ g: 1, x: 0.0363, y: -0.5925 }, ...[-0.5701, -0.5477, -0.5254, -0.503, -0.4806].map((y) => ({ g: 1, x: 0.0363, y, s: 21.75 / 7.61 }))], arc = { g: 2, x: 0.0393, y: -0.4575, cx: 0.125, cy: -0.4806, s: 21.75 / 7.61 };
  assert.deepEqual(from(0.0363, -0.6148, 7.61, [...line, arc]).feeds.slice(0, 2), [7.61, 7.46]);
  assert.equal(from(0.0363, -0.6148, 7.61, line).bits, 0);          // (without the arc it stays straight)
});
test('drawer pull: a step of 1.3, which the planner makes, is much', () => {
  assert.deepEqual(from(0, 0, 10, [{ g: 1, x: 1, y: 0.02, s: 1.3 }, { g: 1, x: 2, y: 0.02 }]).feeds, [13, 9.8, 10, 10]);
});
