// How fast the machine really was, against the feeds that were planned (tests/linuxcnc/way_against.mjs). Run: node --test tests/planner/speeds-and-feeds/test_way_against.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, plannedFeeds } from '../../linuxcnc/way_against.mjs';

// a line of 2 in along X at 50 in/min to 1, then at 10; and as slow_in_time.js has it: slow from 0.935 on
const PLANNED = 'G20\nG64 P0.001\nG0 X0 Y0\nG1 Z-0.1 F10\nG1 X1 F50\nG1 X2 Y0.03 F10\n', NOW = 'G20\nG64 P0.001\nG0 X0 Y0\nG1 Z-0.1 F10\nG1 X0.935 F50\nG1 X0.985 F9.8\nG1 X1 F10\nG1 X2 Y0.03\n';
/** the moves of such a text, as the page has them */
const program = (gcode) => { let at = [0, 0, 0], f = 0; const segments = []; gcode.split('\n').forEach((l, i) => { const w = Object.fromEntries([...l.matchAll(/([A-Z])(-?[\d.]+)/g)].map((m) => [m[1], +m[2]])); if (w.F) f = w.F; if (!(w.G <= 1)) return; const end = ['X', 'Y', 'Z'].map((a, k) => w[a] ?? at[k]); segments.push({ line: i + 1, type: w.G ? 'feed' : 'rapid', start: at, end, ...(w.G ? { feed_ipm: f } : {}) }); at = end; }); return { gcode, segments }; };
/** its way, a look every 5 ms: speed(x) in inches a minute, along X; the line that LinuxCNC says */
const way = (p, speed) => { const out = [], cut = p.segments.filter((s) => s.end[2] < 0 && s.start[2] < 0); for (let x = 0.5, t = 0; x < 1.5; t += 0.005) { const s = cut.find((q) => x < q.end[0]), v = speed(x); out.push([x, x > 1 ? 0.03 * (x - 1) : 0, -0.1, 0, s.line, v / 60, 1, 0, 0, t].join(' ')); x += v / 60 * 0.005; } return out.join('\n'); };
const told = { zeros: { G54: [0, 0, 0] } }, fast = (p, speed, planned) => compare(told, p, way(p, speed), { planned }).too_fast;

test('the feed that was planned is known for each piece of a move that was cut up', () => {
  assert.deepEqual([...plannedFeeds(NOW, PLANNED)].sort((a, b) => a[0] - b[0]), [[3, 0], [4, 10], [5, 50], [6, 50], [7, 50], [8, 10]]);
  assert.equal(plannedFeeds(NOW, PLANNED.replace('X2', 'X3')), null);
});
test('slow only behind the bend is found, with how far behind it', () => {
  const r = fast(program(PLANNED), (x) => (x < 1.04 ? 50 : 10), PLANNED);
  assert.deepEqual([r.count, r.planned, r.furthest[0].line, r.furthest[0].early], [1, true, 6, false]);
  assert.ok(r.furthest[0].far > 0.034 && r.furthest[0].far <= 0.041, String(r.furthest[0].far));
});
test('already faster before the slower move is done is found, too', () => {
  const back = PLANNED.replace('F50', 'F11').replace('F10\n', 'F10\n').replace('X2 Y0.03 F10', 'X2 Y0.03 F50'), r = fast(program(back), (x) => (x < 0.97 ? 11 : 50), back);
  assert.deepEqual([r.count, r.furthest[0].early], [1, true]);
});
test('a bit that is slow in time may still be faster than the program says: what counts is what was planned there', () => {
  const p = program(NOW), speed = (x) => (x < 0.95 ? 50 : x < 0.99 ? 50 - 1000 * (x - 0.95) : 10);
  assert.equal(fast(p, speed, PLANNED).count, 0);
  assert.equal(fast(p, speed).count, 1);          // (without the planned feeds that can't be told)
});

// the thread of a #4-40: five turns of a helix with a radius of 0.0185 in, 0.025 in apart, each turn in 24 pieces as the page has them; the machine at 2 in/min, a look every 5 ms
const R = 0.0185, PITCH = 0.025, TURNS = 5;
const helix = (gcode, line) => {
  const on = (a) => [R * Math.cos(a), R * Math.sin(a), -0.15 + PITCH * a / 2 / Math.PI], segments = [{ type: 'feed', start: [R, 0, 0], end: on(0), line: line(0), feed_ipm: 2 }];
  for (let k = 0; k < 24 * TURNS; k++) segments.push({ type: 'feed', start: on(k * Math.PI / 12), end: on((k + 1) * Math.PI / 12), line: line(1 + Math.floor(k / 24)), feed_ipm: 2, arc: [0, 0, R] });
  return { gcode, segments };
};
/** its rows: said(turn): the line that LinuxCNC says; off(turn): how far out of its radius it is there */
const turned = (said, off) => { const out = [], step = 2 / 60 * 0.005; let t = 0; for (let z = 0; z > -0.15; z -= step, t += 0.005) out.push([R, 0, z, 0, said(0), 2 / 60, 1, 0, 0, t]); for (let a = 0; a < 2 * Math.PI * TURNS; a += step / R, t += 0.005) { const turn = 1 + Math.floor(a / 2 / Math.PI), r = R + off(turn); out.push([r * Math.cos(a), r * Math.sin(a), -0.15 + PITCH * a / 2 / Math.PI, 0, said(turn), 2 / 60, 1, 0, 0, t]); } return out.map((r) => r.join(' ')).join('\n'); };

test('a thread as small as a #4-40 that is made as planned is not taken for a stray, and one turn 0.0053 in beside it is found', () => {
  const lines = helix(`G20\nG64 P0.001\nG1 Z-0.15 F2\n${'G3 X0.0185 Y0 I-0.0185 J0\n'.repeat(TURNS)}`, (turn) => 3 + turn), said = (turn) => 3 + turn;
  const good = compare(told, lines, turned(said, () => 0)), bad = compare(told, lines, turned(said, (turn) => (turn === 3 ? 0.0053 : 0)));
  assert.ok(good.off.off < 0.0003 && good.too_far.count === 0 && good.lost === 0, JSON.stringify(good.off));
  assert.ok(bad.off.off > 0.005 && bad.off.off < 0.0056 && bad.off.line === 6 && bad.too_far.count > 100, JSON.stringify(bad.off));
});
test('the same in a cycle, where LinuxCNC says the lines of its subroutine', () => {
  const cycle = helix('G20\nG64 P0.001\no<dp_thread_mill> call [0] [0] [0.112] [0.025] [-0.15] [0] [0] [0] [0] [1] [2] [2]\n', () => 3), said = (turn) => (turn ? 113 : 91);
  const good = compare(told, cycle, turned(said, () => 0)), bad = compare(told, cycle, turned(said, (turn) => (turn === 3 ? 0.0053 : 0)));
  assert.ok(good.off.off < 0.0003 && good.too_far.count === 0 && good.lost === 0, JSON.stringify(good));
  assert.ok(bad.off.off > 0.005 && bad.off.off < 0.0056 && bad.too_far.count > 100, JSON.stringify(bad.off));
});
