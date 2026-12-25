import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, partErrors, wantedAt } from '../../../examples/ask-the-assistant/measure.mjs';

// moves of a flat tool: rapids in, straight cuts, rapids out (inches; zero at the left front top corner)
const TOOL = { tool_table: { 1: 0.25, 2: 0.5 }, tool_profiles: { 1: { shape: 'flat', diameter: 0.25 }, 2: { shape: 'flat', diameter: 0.5 } } };
function prog(paths, zero = [0, 0, 0], workpiece = null) {
  const segments = [];
  const add = (type, start, end, tool) => segments.push({ index: segments.length, type, start: start.map((v, i) => v + zero[i]), end: end.map((v, i) => v + zero[i]), line: segments.length + 1, tool, feed_ipm: 10 });
  for (const [tool, z, ...pts] of paths) {
    add('rapid', [...pts[0], 1], [...pts[0], 0.1], tool);
    add('feed', [...pts[0], 0.1], [...pts[0], z], tool);
    pts.slice(1).forEach((p, i) => add('feed', [...pts[i], z], [...p, z], tool));
    add('rapid', [...pts.at(-1), z], [...pts.at(-1), 1], tool);
  }
  return { ...TOOL, result: { segments }, workpiece };
}
const plate = (features, units = 'inch') => ({ units, stock: units === 'mm' ? [101.6, 76.2, 12.7] : [4, 3, 0.5], features });
const HOLES = [[0.5, 0.5], [3.5, 0.5], [3.5, 2.5], [0.5, 2.5]];
const four = { type: 'hole', at: HOLES, dia: 0.25 };
const drilled = HOLES.map((p) => [1, -0.55, p]);

test('a right part passes wherever its zero is, in inches and in mm', () => {
  assert.deepEqual(measure(prog(drilled), plate([four])).faults, []);
  const mid = measure(prog(drilled, [-2, -1.5, 0]), plate([four]));
  assert.deepEqual([mid.ok, mid.zero], [true, 'middle']);
  const metric = plate([{ type: 'hole', at: HOLES.map((p) => p.map((v) => v * 25.4)), dia: 6.35 }], 'mm');
  assert.equal(measure(prog(drilled), metric).ok, true);
});

test('each kind of mistake is found', () => {
  const kinds = (paths, features, wp) => measure(prog(paths, [0, 0, 0], wp), plate(features)).faults.map((f) => f.kind);
  assert.deepEqual(kinds(drilled.slice(1), [four]).includes('hole not through'), true);                 // one hole forgotten
  assert.deepEqual(kinds(HOLES.map((p) => [1, -0.4, p]), [four])[0], 'hole not through');
  assert.deepEqual(kinds(HOLES.map((p) => [1, -0.3, p]), [{ ...four, depth: 0.4 }])[0], 'hole depth');
  assert.ok(kinds(HOLES.map((p) => [2, -0.55, p]), [four]).length > 0);                                    // a 1/2 tool for 1/4 holes
  assert.deepEqual(kinds(drilled, [{ ...four, dia: 0.28 }]).includes('hole size'), true);
  assert.deepEqual(kinds([...drilled, [1, -0.1, [1, 1], [2, 1]]], [four]), ['deep']);                    // a slot nobody asked for
  assert.deepEqual(kinds(HOLES.map(([x, y]) => [1, -0.55, [x + 0.06, y]]), [four]).length > 0, true);   // 0.06 beside its place
  assert.deepEqual(kinds(drilled, [four], { min: [0, 0, -0.75], max: [4, 3, 0] })[0], 'block size');
  assert.deepEqual(measure({ result: { segments: [] } }, plate([four])).faults[0].kind, 'nothing is cut');
});

test('a rapid move through metal is a fault, one over it or down a finished hole is not', () => {
  const p = prog(drilled);
  const down = { type: 'rapid', start: [0.5, 0.5, 0.1], end: [0.5, 0.5, -0.5], line: 90, tool: 1 };
  const n = p.result.segments.length;
  p.result.segments.push(down);
  assert.deepEqual(measure(p, plate([four])).faults, []);
  p.result.segments.push({ ...down, start: [0.5, 0.5, -0.3], end: [1.5, 0.5, -0.3], line: 91 });
  const f = measure(p, plate([four])).faults.find((x) => /rapid/.test(x.kind));
  assert.deepEqual([f.kind, f.line, p.result.segments.length], ['rapid move through metal', 91, n + 2]);
  assert.ok(Math.abs(f.by - 0.3) < 0.01);
});

test('a step, a slot and a pocket with its corners left open', () => {
  const edge = [2, -0.1, [0, -0.0], [4, 0]];                       // a 1/2 tool along the front edge: 0.25 wide
  assert.equal(measure(prog([edge]), plate([{ type: 'step', sides: ['front'], width: 0.25, depth: 0.1 }])).ok, true);
  const block = { min: [0, 0, -0.5], max: [4, 3, 0] };
  assert.equal(measure(prog([edge], [0, 0, 0], block), plate([{ type: 'step', sides: ['back'], width: 0.25, depth: 0.1 }])).ok, false);
  assert.equal(measure(prog([[1, -0.2, [1, 1], [3, 1]]]), plate([{ type: 'slot', from: [1, 1], to: [3, 1], width: 0.25, depth: 0.2 }])).ok, true);
  const rows = [];
  for (let y = 1.125; y < 1.88; y += 0.125) rows.push([1.125, y], [1.875, y]);
  const pocket = { type: 'pocket', center: [1.5, 1.5], size: [1, 1], depth: 0.2 };
  const cut = [1, -0.2, ...rows, [1.875, 1.125], [1.125, 1.125], [1.125, 1.875]];
  assert.deepEqual(measure(prog([cut]), plate([pocket])).faults, []);                 // no radius said: the tool's is fine
  assert.equal(measure(prog([cut]), plate([{ ...pocket, r: 0.25 }])).ok, true);
  assert.equal(measure(prog([cut]), plate([{ ...pocket, r: 0 }])).ok, false);         // square corners can't be milled
});

// each of these passed when the depths were counted in the cells of a grid
const BLOCK = { min: [0, 0, -0.5], max: [4, 3, 0] };
const TOOLS = { flat: (d) => ({ shape: 'flat', diameter: d }), drill: (d) => ({ shape: 'drill', diameter: d, tip_angle: 118 }), sink: (d, a) => ({ shape: 'chamfer', diameter: d, tip_angle: a, tip_dia: 0 }) };
const kinds = (paths, features, tool, stock = [4, 3, 0.5]) => {
  const p = prog(paths, [0, 0, 0], { min: [0, 0, -stock[2]], max: [stock[0], stock[1], 0] });
  p.tool_profiles = { ...p.tool_profiles, ...tool };
  return measure(p, { units: 'inch', stock, features }).faults.map((f) => f.kind);
};
/** round a circle of radius r (a hole or boss, or a round hole's wall) */
const ring = (cx, cy, r, m = 180) => Array.from({ length: m + 1 }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / m), cy + r * Math.sin((2 * Math.PI * i) / m)]);

test('sizes are held to a few thousandths, on a big block too', () => {
  const big = [9, 7, 0.5];
  const at = [[4.5, 3.5]];
  const h = (dia, more = {}) => [{ type: 'hole', at, dia, ...more }];
  const drill = (d, z) => [[[9, z, at[0]]], { 9: TOOLS.flat(d) }];
  for (const [d, asked] of [[0.25, 0.265625], [0.5, 0.515625], [0.1875, 0.201], [0.265625, 0.28125]]) assert.deepEqual(kinds(drill(d, -0.55)[0], h(asked), drill(d)[1], big), ['hole size'], `${d} for ${asked}`);
  assert.deepEqual(kinds(drill(0.266, -0.55)[0], h(0.265625), drill(0.266)[1], big), []);
  const slot = (w) => [{ type: 'slot', from: [2, 3], to: [4, 3], width: w, depth: 0.2 }];
  assert.deepEqual(kinds([[9, -0.2, [2, 3], [4, 3]]], slot(0.40625), { 9: TOOLS.flat(0.375) }, big), ['left']);
  assert.deepEqual(kinds([[9, -0.2, [2, 3], [4, 3]]], slot(0.375), { 9: TOOLS.flat(0.375) }, big), []);
  // a 35 mm seat made 34.2: no bearing goes in
  const seat = (r) => [[1, -0.2, ...ring(2, 1.5, r - 0.125)], [2, -0.2, ...ring(2, 1.5, r - 0.3), ...ring(2, 1.5, 0.2), [2, 1.5]]];
  assert.deepEqual(kinds(seat(35 / 50.8), [{ type: 'hole', at: [[2, 1.5]], dia: 35 / 25.4, depth: 0.2 }]), []);
  assert.deepEqual(kinds(seat(34.2 / 50.8), [{ type: 'hole', at: [[2, 1.5]], dia: 35 / 25.4, depth: 0.2 }]), ['hole size']);
});

test('the floor of a blind hole counts all over, and a drill\'s point is not its depth', () => {
  const h = (depth, dia = 0.25) => [{ type: 'hole', at: [[1, 1]], dia, depth }];
  const d = { 1: TOOLS.drill(0.25) };
  const tip = 0.125 / Math.tan((59 * Math.PI) / 180);
  assert.deepEqual(kinds([[1, -0.3 - tip, [1, 1]]], h(0.3), d), []);
  assert.deepEqual(kinds([[1, -0.3, [1, 1]]], h(0.3), d), ['hole depth']);               // only the point is that deep
  assert.deepEqual(kinds([[1, -0.3, [1, 1]]], h(0.3)), []);                                // an end mill's floor is flat
  assert.deepEqual(kinds([[1, -0.45 - tip, [1, 1]]], h(0.45), d), ['hole depth']);       // comes out of the bottom
  const pocket = [[2, -0.5, ...ring(1, 1, 0.25), [1, 1]]];
  assert.deepEqual(kinds(pocket, h(0.375, 1)), ['hole depth']);                            // through, where 3/8 was asked
});

test('countersinks, corner radii, crossing holes and drilling into the table', () => {
  const sunk = [{ type: 'hole', at: [[1, 1]], dia: 0.25, csink: { dia: 0.5, angle: 82 } }];
  const cone = (dia, a) => [8, -dia / 2 / Math.tan((a * Math.PI) / 360), [1, 1]];
  const t = (a) => ({ 8: TOOLS.sink(0.75, a) });
  assert.deepEqual(kinds([[1, -0.55, [1, 1]], cone(0.5, 82)], sunk, t(82)), []);
  assert.deepEqual(kinds([[1, -0.55, [1, 1]]], sunk), ['countersink']);
  assert.deepEqual(kinds([[1, -0.55, [1, 1]], cone(0.4, 90)], sunk, t(90)), ['countersink']);
  // on a step the countersink starts at the step
  const step = { type: 'step', sides: ['left'], width: 2, depth: 0.1 };
  const down = Array.from({ length: 6 }, (_, i) => [2, -0.1, [0.05 + i * 0.34, -0.3], [0.05 + i * 0.34, 3.3]]);
  const z = 0.1 + 0.25 / Math.tan((41 * Math.PI) / 180);
  assert.deepEqual(kinds([...down, [1, -0.55, [1, 1]], [8, -z, [1, 1]]], [step, ...sunk], t(82)), []);
  assert.deepEqual(kinds([...down, [1, -0.55, [1, 1]], cone(0.5, 82)], [step, ...sunk], t(82)), ['countersink']);
  // a pocket cut with a 1/2 tool where 3/16 corners were the most
  const rows = [];
  for (let y = 1.25; y < 1.76; y += 0.25) rows.push([1.25, y], [1.75, y]);
  const cut = [[2, -0.2, ...rows, [1.75, 1.25], [1.25, 1.25], [1.25, 1.75]]];
  const pocket = { type: 'pocket', center: [1.5, 1.5], size: [1, 1], depth: 0.2 };
  assert.deepEqual(kinds(cut, [{ ...pocket, r: 0.25 }]), []);
  assert.deepEqual(kinds(cut, [{ ...pocket, r: 0.1875 }]), ['left']);
  // right holes that cross each other and the block's edge
  assert.deepEqual(kinds([[2, -0.55, [1, 1]], [2, -0.55, [1.3, 1]], [2, -0.55, [0, 2]]], [{ type: 'hole', at: [[1, 1], [1.3, 1], [0, 2]], dia: 0.5 }]), []);
  assert.deepEqual(kinds(HOLES.map((p) => [1, -2, p]), [four]), ['cuts below the block']);
});

test('a rapid that takes a side cut is seen, one along a finished wall is not', () => {
  const pass = (y) => [2, -0.3, [1, y], [3, y]];
  const p = (off) => { const q = prog([pass(1), pass(1.45)], [0, 0, 0], BLOCK); q.result.segments.splice(3, 0, { type: 'rapid', start: [2.5, 1 + off, -0.3], end: [1.5, 1 + off, -0.3], tool: 2, line: 71 }, { type: 'feed', start: [1.5, 1 + off, -0.3], end: [1.5, 1, -0.3], tool: 2, line: 72 }); return q; };
  const part = plate([{ type: 'slot', from: [1, 1], to: [3, 1], width: 0.5, depth: 0.3 }, { type: 'slot', from: [1, 1.45], to: [3, 1.45], width: 0.5, depth: 0.3 }]);
  assert.deepEqual(measure(p(0), part).faults, []);
  assert.deepEqual(measure(p(0.03), part).faults.map((f) => [f.kind, f.line]), [['rapid move through metal', 71]]);
});

test('a written program may have its zero on any corner, a hole, a faced top or the bottom', () => {
  for (const zero of [[-4, 0, 0], [0, -3, 0], [-4, -3, 0], [-0.5, -0.5, 0], [0, 0, 0.5], [-2, -1.5, 0.5]]) assert.deepEqual(measure(prog(drilled, zero), plate([four])).faults, [], zero.join());
  const other = measure(prog([[1, -0.55, [2.2, 1.9]]]), plate([four])).faults.map((f) => f.kind);
  assert.ok(other.length && other.includes('hole not through') || other.includes('another part, or its zero was not recognised'), other.join());
});

test('an example that makes no sense is named, not measured', () => {
  assert.deepEqual(partErrors(plate([four])), []);
  assert.match(partErrors(plate([{ ...four, at: [[9, 9]] }]))[0], /outside/);
  assert.match(partErrors(plate([{ type: 'hole', at: HOLES }]))[0], /dia/);
  assert.match(partErrors({ units: 'cm' })[0], /units/);
  assert.throws(() => measure(prog(drilled), plate([{ type: 'gear' }])), /unknown type/);
  assert.equal(wantedAt(plate([{ ...four, cbore: { dia: 0.5, depth: 0.2 } }]), 0.7, 0.5, 0).depth, 0.2);
});
