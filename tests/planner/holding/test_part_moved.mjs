// Clamps that are moved halfway (planner/holding/part_moved.js): both halves of a program cut in a map of heights with the clamps of each as solid bodies, what
// the first one leaves and the second one cuts, where they are put by themselves, the stop between them in both kinds of program, and the lines in the part's Python.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../../planner/part_make.js';
import { bridges, cutShort, heapOf, holds, joined, stopLine, stopLines, stopWords, without } from '../../../planner/holding/part_moved.js';
import { boxOf, clampOn, clampsAt, clampsBack, clampsAgain, movedSaid, scriptWith, withClamps, withoutClamps } from '../../../planner/holding/part_clamps.js';
import { placePart } from '../../../planner/part_geom.js';
import { stampCuts } from '../../../planner/check/part_check.js';
import { writeGcode } from '../../../planner/part_post.js';
import { takeUp } from '../../../page/run/next_runs.js';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const TABLE = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [9, 2, '2 in face mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [31, 0.25, '[DRILL 118] 1/4 drill'], [32, 0.266, '[DRILL 118] 17/64 drill'], [33, 0.332, '[DRILL 118] Q drill'], [34, 0.3543, '[DRILL 118] 9 mm drill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const D = new Map(TABLE.map((t) => [t.tool, t.diameter])), SMALL = [0.5, 0.75, 0.5];

/** a program cut in a map of heights: {heap, gap: how near a cutter came to the clamps that stood there, over, rapid: the most metal a rapid move went through, stop: line, still: was the spindle off there, halves: [tools of each]} */
function cutIt(gcode, block, clamps) {
  const heap = heapOf(block, block.max[2], 300), r = { heap, gap: 9, over: 9, rapid: 0, stop: 0, still: false, z: 0, halves: [[]] };
  let [p, g, k, tool, skip, half, on] = [[0, 0, 5], 0, 1, 0, false, 0, false];
  const at = ([x, y, z], fast) => {
    const R = D.get(tool) / 2;
    for (const c of clamps[half]) { const b = boxOf(c), d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1)) - R; if (z < c.z + c.h - 1e-6) r.gap = Math.min(r.gap, d); else if (d < 0) r.over = Math.min(r.over, z - c.z - c.h); }
    if (z >= block.max[2] || /DRILL 118|CHAMFER/.test(TABLE.find((t) => t.tool === tool).comment)) return;
    if (fast) r.rapid = Math.max(r.rapid, heap.highest(x, y, R - 2 * heap.cell) - z);
    heap.cut(x, y, R, z);
  };
  gcode.split('\n').forEach((raw, i) => {
    const s = raw.replace(/\([^)]*\)/g, ''), w = {};
    if (/^o\d+ if/.test(s)) { skip = p[2] >= 1; return; }
    if (/^o\d+ else/.test(s)) { skip = !skip; return; }
    if (/^o\d+ endif/.test(s)) { skip = false; return; }
    if (skip) return;
    if (/^M0$/.test(s)) { half = 1; r.stop = i + 1; r.still = !on; r.z = p[2]; r.halves.push([]); return; }
    if (/M3\b/.test(s)) on = true;
    if (/M5\b/.test(s)) on = false;
    for (const [, a, v] of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else if (a === 'G' && +v === 21) k = 1 / 25.4; else w[a] = +v; }
    if (w.T) { tool = w.T; r.halves[half].push(tool); }
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) return;
    const to = ['X', 'Y', 'Z'].map((a, n) => (w[a] === undefined ? p[n] : w[a] * k)), step = 0.03;
    if (g < 2) { const n = Math.max(1, Math.ceil(Math.hypot(...to.map((v, q) => v - p[q])) / step)); for (let j = 1; j <= n; j++) at(p.map((v, q) => v + (to[q] - v) * j / n), !g); } else {
      const c = [p[0] + (w.I || 0) * k, p[1] + (w.J || 0) * k], rr = Math.hypot(p[0] - c[0], p[1] - c[1]), a = Math.atan2(p[1] - c[1], p[0] - c[0]);
      let t = Math.atan2(to[1] - c[1], to[0] - c[0]) - a;
      if (g === 3) while (t < 1e-6) t += 2 * Math.PI; else while (t > -1e-6) t -= 2 * Math.PI;
      for (let j = 1, n = Math.max(4, Math.ceil(Math.abs(t) * rr / step)); j <= n; j++) at([c[0] + rr * Math.cos(a + t * j / n), c[1] + rr * Math.sin(a + t * j / n), p[2] + (to[2] - p[2]) * j / n], false);
    }
    p = to;
  });
  return r;
}
/** a plate of the fixtures with a rim so narrow that clamps stand on the way round it */
function plate(name, rim, up = 0) {
  const all = FIXTURE(name), part = { ...(all.part || all), holding: [] }, { min, max } = placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds;
  return { part, bounds: { min, max }, block: { min: [min[0] - rim, min[1] - rim, min[2]], max: [max[0] + rim, max[1] + rim, max[2] + up] } };
}
const ends = ({ block: { min, max } }, bite = 0.5, long = 0.75) => [[min[0] + bite - long / 2, (min[1] + max[1]) / 2], [max[0] - bite + long / 2, (min[1] + max[1]) / 2]];
const okay = (r) => { assert.ok(r.gap > 0.098 && r.over > 0.098, `clamps: ${r.gap} beside, ${r.over} over`); assert.ok(r.rapid < 0.004, `a rapid move through ${r.rapid} of metal`); };

test('the way round a part whose clamps stand on it: half of it, then the rest, with the machine at rest between them', () => {
  const p = plate('part_screws', 0.3, 0.05), o = { tools: TABLE, partial: true, block: p.block, few: false }, clamps = { size: SMALL, at: ends(p) };
  const one = makeProgram(p.part, { ...o, clamps }), two = makeProgram(p.part, { ...o, clamps: { ...clamps, second: { at: null } } });
  assert.ok(one.ok && two.ok, JSON.stringify([one.errors, two.errors]));
  assert.ok(one.warnings.some((w) => /^The way round the part is not cut: the clamp at/.test(w)) && !one.second);
  assert.equal(two.warnings.filter((w) => /The way round|The top/.test(w)).length, 0, two.warnings.join('\n'));
  assert.ok(two.second.length >= 2);
  // the second ones stand beside the first ones, both can be there at once
  for (const a of two.clamps) for (const b of two.second) { const [q, r] = [boxOf(a), boxOf(b)]; assert.ok(q.x0 > r.x1 || q.x1 < r.x0 || q.y0 > r.y1 || q.y1 < r.y0); }
  const r = cutIt(two.program, p.block, [two.clamps, two.second]), first = cutIt(one.program, p.block, [one.clamps, []]);
  okay(r);
  assert.ok(r.still && r.z > 0.5 + 0.9 && r.stop > 0, JSON.stringify([r.still, r.z, r.stop]));
  assert.equal(stopLine(two.program), r.stop);
  // (a control that waits there says it is on the last move before it)
  assert.match(two.program.split('\n')[stopLines(two.program).from - 1], /^G0 X\S+ Y\S+$/);
  assert.deepEqual(stopLines('G1 X1\nM9\nM5\n(DP N82)\nG0 X-0.3 Y2.3\nG0 Z1.55\n(DP N84 PUT THE CLAMPS AT THE SECOND PLACES: X1 Y1,)\n(X1 Y1)\nM0\nT7 M6'), { from: 5, to: 9 });
  assert.match(two.program, /\nM5\n\(MOVE THE CLAMPS TO THE SECOND PLACES\)\nG0 X\S+ Y\S+\n\(MSG, PUT THE CLAMPS AT THE SECOND PLACES: X[^)]* THEN TAKE THE FIRST ONES OFF, ONE AFTER THE OTHER, NEVER ALL AT ONCE\)\nM0\n/);
  assert.match(two.program, /\n\(MOVED HALFWAY: \d CLAMPS UNDER 0\.5 IN HIGH AT /);
  // all round it is cut through: along each of its sides
  const { min, max } = p.bounds, round = (heap) => { let [n, cut] = [0, 0]; for (let t = 0.05; t < 1; t += 0.05) for (const [x, y] of [[min[0] - 0.1, min[1] + t * (max[1] - min[1])], [max[0] + 0.1, min[1] + t * (max[1] - min[1])], [min[0] + t * (max[0] - min[0]), min[1] - 0.1], [min[0] + t * (max[0] - min[0]), max[1] + 0.1]]) { n += 1; if (heap.highest(x, y, 0.01) < min[2] + 0.07) cut += 1; } return cut / n; };
  assert.ok(round(first.heap) < 0.1);
  assert.ok(round(r.heap) > 0.99, String(round(r.heap)));
});

test('holes under the clamps are made when they are moved, and only those', () => {
  const p = plate('part_screws', 0), o = { tools: TABLE, partial: true, block: p.block, few: false }, holes = [];
  const all = makeProgram(p.part, o);
  assert.ok(all.ok, all.errors.join());
  for (const m of all.program.matchAll(/G0 X(\S+) Y(\S+)\nG0 Z\S+\nG1 Z/g)) holes.push([+m[1], +m[2]]);
  const at = [...new Map(holes.map((h) => [h.join(), h])).values()];
  assert.ok(at.length >= 2);
  const clamps = { size: SMALL, at: [at[0], at[at.length - 1]] }, one = makeProgram(p.part, { ...o, clamps }), two = makeProgram(p.part, { ...o, clamps: { ...clamps, second: { at: null } } });
  const lost = (m) => m.warnings.filter((w) => /^Not made: the .* is over it or too near$/.test(w)).length;
  assert.ok(lost(one) > 0, one.warnings.join('\n'));
  assert.ok(two.second, two.warnings.join('\n'));
  assert.ok(lost(two) < lost(one), two.warnings.join('\n'));
  okay(cutIt(two.program, p.block, [two.clamps, two.second]));
  const [a, b] = two.program.split('\nM0\n'), drilled = (t) => new Set([...t.matchAll(/G0 X(\S+) Y(\S+)\nG0 Z\S+\nG1 Z/g)].map((m) => `${m[1]} ${m[2]}`));
  assert.ok([...drilled(b)].every((h) => !drilled(a).has(h)), 'none is drilled twice');
});

test('the part is held all the time: by bridges to the first clamps until they are moved, and else it stays one program', () => {
  // a part of 4 x 2 in a block with a rim of 0.7 all round, and a slot round it
  const block = { min: [-0.7, -0.7, -0.5], max: [4.7, 2.7, 0] }, box = { x0: 0, y0: 0, x1: 4, y1: 2 }, tool = { diameter: 0.5 }, clamps = [clampOn(-1, 1, [0.5, 0.75, 0.5], block), clampOn(5, 1, [0.5, 0.75, 0.5], block)], guard = clamps.map(boxOf), low = -0.496;
  const ring = [{ g: 0, x: -0.25, y: -0.25 }, { g: 0, z: 0.1 }, { g: 1, z: -0.5, f: 'down' }, { g: 1, x: 4.25, y: -0.25 }, { g: 1, x: 4.25, y: 2.25 }, { g: 1, x: -0.25, y: 2.25 }, { g: 1, x: -0.25, y: -0.25 }, { g: 0, z: 1 }];
  const after = (g) => { const c = { tool, at: [{ x: -0.25, y: -0.25, z: -0.5, path: ring }] }, heap = heapOf(block, 0, 300); assert.equal(cutShort([c], { stock: block, from: 0, clear: 1, ramp: 0.05, guard: g }), ''); stampCuts(heap.map, heap.g, [{ ...c, kind: 'outline', notes: [] }], 0); return heap; };
  const held = (heap) => { const { g } = heap, want = Float32Array.from(heap.map, (_v, c) => { const x = g.X0 + (c % g.nx + 0.5) * g.cx, y = g.Y0 + (Math.floor(c / g.nx) + 0.5) * g.cy; return x > 0 && x < 4 && y > 0 && y < 2 ? 0 : -Infinity; }); return holds(clamps, heap, want, low); };
  assert.equal(held(after(guard)), false);                 // it goes past the clamps, and all that holds the part is gone
  assert.equal(held(after(bridges(guard, box))), true);
  // clamps beside the block hold nothing: no program that counts on them until halfway
  const p = plate('part_screws', 0.74, 0.05), b = p.block, made = makeProgram(p.part, { tools: TABLE, partial: true, block: b, few: false, clamps: { size: [0.5, 1.5, 0.5], at: [[b.min[0] - 0.45, b.min[1] + 0.05], [b.max[0] + 0.45, b.max[1] - 0.05]], second: { at: null } } });
  assert.equal(made.second, undefined);
  assert.ok(made.warnings.some((w) => /^The clamps (would not hold the part until|are in the way of nothing)/.test(w)), made.warnings.join('\n'));
});

test('second clamps with nothing under them, and moved ones without any to begin with, are refused', () => {
  const p = plate('part_screws', 0.3, 0.05), o = { tools: TABLE, partial: true, block: p.block, few: false }, { min, max } = p.block, x = (min[0] + max[0]) / 2, clamps = { size: SMALL, at: ends(p) };
  // (over the slot that the first half has cut round the part)
  const none = makeProgram(p.part, { ...o, clamps: { ...clamps, second: { at: [[x, min[1] - 0.2], [x, max[1] + 0.2]] } } });
  assert.ok(!none.ok && none.errors.some((e) => /^None of the second clamps stands on the plate/.test(e)), none.errors.join());
  const one = makeProgram(p.part, { ...o, clamps: { ...clamps, second: { at: [[x, min[1] + 0.2], [x, max[1] + 0.2]] } } });
  assert.ok(one.ok && one.warnings.some((w) => /^The second clamp at X2 Y2\.5 has nothing under it/.test(w)), one.warnings.join('\n'));
  const said = makeProgram({ ...p.part, holding: [{ kind: 'clamp', setup: p.part.setups[0].name, at: [x, max[1], max[2]], size: [0.5, 0.75, 0.5], moved: true }] }, o);
  assert.ok(!said.ok && /moved=True are for the second half/.test(said.errors.join()), said.errors.join());
});

test('nothing in the way: they stay where they are, and that is said', () => {
  const p = plate('part_pads', 1.6), made = makeProgram(p.part, { tools: TABLE, partial: true, block: p.block, few: false, clamps: { size: [1, 1.5, 0.75], at: null, second: { at: null } } });
  assert.ok(made.ok, made.errors.join());
  assert.equal(made.second, undefined);
  assert.equal(stopLine(made.program), 0);
  assert.ok(made.warnings.includes('The clamps are in the way of nothing, so they stay where they are'), made.warnings.join('\n'));
});

test('by hand, and as a conversational program: the same places, a text, and the control\'s own stop', () => {
  const p = plate('part_pads', 0.3), { min, max } = p.block, at = [[(min[0] + max[0]) / 2 - 0.5, min[1] + 0.1], [(min[0] + max[0]) / 2 + 0.5, max[1] - 0.1]];
  const made = makeProgram(p.part, { tools: TABLE, partial: true, block: p.block, few: false, out: 'dp', clamps: { size: SMALL, at: ends(p), second: { at } } });
  assert.ok(made.ok, made.errors.join());
  assert.deepEqual(made.second.map((c) => [c.x, c.y]), at);
  const lines = made.program.split('\n'), n = lines.findIndex((l) => /^N\d+\(9\)M0\$$/.test(l));
  assert.ok(n > 0);
  assert.match(lines.slice(n - 9, n).join(' '), /M5\$.*\(T\)PUT THE CLAMPS AT THE SECOND PLACES: .*NEVER ALL AT ONCE\$$/);
  assert.match(lines[n + 1], /\(T\)/);
  assert.match(lines.slice(n, n + 5).join(' '), /\(9\)M6T/);
  assert.ok(lines.every((l) => !/\(T\)/.test(l) || l.length < 75));
});

test('a path cut short: it stays away from the clamp, and goes down in a ramp where metal stands', () => {
  const tool = { diameter: 0.5 }, guard = [{ x0: 1.5, x1: 2.5, y0: -1, y1: 0.4 }], stock = { min: [-1, -1, -0.5], max: [5, 5, 0] };
  const path = [{ g: 0, x: 0, y: 0 }, { g: 0, z: 0.1 }, { g: 1, x: 4, y: 0, z: -0.1, f: 'ramp' }, { g: 1, x: 4, y: 4, f: 'cut' }, { g: 1, x: 0, y: 4, f: 'cut' }, { g: 1, x: 0, y: 0, f: 'cut' }, { g: 1, x: 4, y: 0, f: 'cut' }, { g: 0, z: 1 }], c = { tool, at: [{ x: 0, y: 0, z: -0.1, path }] };
  assert.equal(cutShort([c], { stock, from: 0, clear: 1, ramp: 0.05, guard }), '');
  let [x, y, z] = [0, 0, 1], low = 0, steep = 0;
  for (const m of c.at[0].path) {
    const to = [m.x ?? x, m.y ?? y, m.z ?? z], flat = Math.hypot(to[0] - x, to[1] - y);
    for (let i = 0; i <= 20; i++) { const q = [x, y, z].map((v, a) => v + (to[a] - v) * i / 20); if (q[2] < 1 - 1e-6) assert.ok(Math.hypot(Math.max(1.5 - q[0], 0, q[0] - 2.5), Math.max(q[1] - 0.4, 0)) > 0.35 - 1e-3, `${q}`); low = Math.min(low, q[2]); }
    if (m.g === 1 && m.f === 'ramp' && flat > 1e-6) steep = Math.max(steep, (z - to[2]) / flat);
    [x, y, z] = to;
  }
  assert.ok(Math.abs(low + 0.1) < 1e-9 && steep < 0.0501, `${low} ${steep}`);
  // a straight ramp is one move, a bend is not left out
  assert.deepEqual(joined([{ g: 0, x: 0, y: 0 }, ...[1, 2, 3, 4].map((i) => ({ g: 1, x: i, y: 0, z: 1 - i / 10, f: 'ramp' })), { g: 1, x: 4, y: 1, f: 'ramp' }, { g: 1, x: 4, y: 2, f: 'cut' }], 1).map((m) => [m.x, m.y, m.z]), [[0, 0, undefined], [4, 0, 0.6], [4, 1, undefined], [4, 2, undefined]]);
  // a clamp all along it: nothing is left, and that is said
  const all = { tool, at: [{ x: 0, y: 0, z: -0.1, path }] };
  assert.match(cutShort([all], { stock, from: 0, clear: 1, ramp: 0.05, guard: [{ x0: -2, x1: 6, y0: -2, y1: 6 }] }), /stand all along it/);
  // an edge without the places where metal stands beside it
  const edge = { x: 0, y: 0, z: -0.02, path: [{ g: 0, x: 0, y: 0 }, { g: 1, z: -0.02, f: 'down' }, { g: 1, x: 4, y: 0, f: 'cut' }, { g: 0, z: 1 }] };
  assert.equal(without(edge, () => false, 1, 0), edge);
  assert.equal(without(edge, () => true, 1, 0), null);
  const some = without(edge, ([q]) => q > 1 && q < 2, 1, 0).path.filter((m) => m.x !== undefined).map((m) => +m.x.toFixed(1));
  assert.ok(some.includes(1) && some.includes(2) && some.at(-1) === 4, some.join());
});

test('the lines in the part\'s Python, and back; made again they are asked for again; and a run that ended at the stop', () => {
  const block = { min: [0, 0, -1], max: [5, 2, 0] }, on = (x, y) => clampOn(x, y, [1, 1.5, 0.75], block), first = [on(-0.25, 1), on(5.25, 1)], second = [on(2.5, -0.25), on(2.5, 2.25)], res = { units: 'inch', bounds: { min: [0, 0, -1], max: [5, 2, 0] }, holding: [] }, setup = { name: 'top', face: '+Z', origin: 'model' };
  const script = 'part = Box(5, 2, 1)\nsetup("top", origin=(0, 0, 0))\n', said = withClamps(script, first, res, setup, second);
  assert.equal((said.match(/^clamp\(.*, moved=True\) +# X2\.5 Y/gm) || []).length, 2);
  const back = clampsBack(said);
  assert.deepEqual([back.size, back.list.length, back.second], [[1, 1.5, 0.75], 2, { list: [{ x: 2.5, y: -0.25 }, { x: 2.5, y: 2.25 }], moved: true }]);
  assert.equal(withoutClamps(said), script);
  const hold = (c, moved) => ({ kind: 'clamp', setup: 'top', at: [c.x, c.y, 0], size: [c.w, c.d, c.h], ...(moved ? { moved } : {}) }), held = { ...res, holding: [...first.map((c) => hold(c)), ...second.map((c) => hold(c, true))] };
  assert.deepEqual([clampsAt(held, setup).length, clampsAt(held, setup, true).map((c) => c.x)], [2, [2.5, 2.5]]);
  assert.deepEqual(movedSaid(held, setup), { size: [1, 1.5, 0.75], at: [[-0.25, 1], [5.25, 1]], second: { at: [[2.5, -0.25], [2.5, 2.25]] } });
  assert.equal(movedSaid({ ...res, holding: held.holding.slice(0, 2) }, setup), null);
  assert.deepEqual(clampsAgain(held, setup, block, true), {});
  assert.deepEqual(clampsAgain(held, setup, block, false), { clamps: { size: [1, 1.5, 0.75], at: null, second: { at: null } } });
  assert.equal(scriptWith(said, { clamps: first, second }, held, setup), said);
  assert.equal(withoutClamps(scriptWith(said, { clamps: first }, held, setup)), script);
  assert.doesNotMatch(scriptWith(said, { clamps: first }, held, setup), /moved/);
  assert.ok(stopWords(second, false, 40).every((t) => t.length <= 40));
  // of many clamps the places stand in lines of their own: the control reads none that is longer than 255 letters
  const tool = { tool: 7, diameter: 0.5, comment: '1/2 end mill' }, cut = (x, more) => ({ kind: 'spot', title: 'SPOT', tool, rpm: 1000, feed: 10, notes: [], at: [{ x, y: 1, from: 0.1, z: -0.1 }], ...more });
  for (const many of [2, 14]) {
    const text = writeGcode({ cuts: [cut(1), cut(2, { half: 2 })], errors: [], handTaps: [], clear: 1, now: block, held: first, second: Array.from({ length: many }, (_v, i) => on(10.125 + i, -0.125)) }, { name: 'A', setup: 'top', origin: '', mm: false, coolant: 'M8', spindle: {} });
    assert.ok(text.split('\n').every((l) => l.length < 250), String(many));
    assert.ok(stopLine(text) > 0 && text.split('\n')[stopLine(text) - 1] === 'M0');
    assert.equal((text.match(/X[12]\d\.125 Y-0\.125/gi) || []).length, 2 * many);          // at the top, and at the stop
    assert.match(text, /\nM9\nM5\n[^]*\nM0\nM?/);
    assert.equal((text.match(/^T7 M6/gm) || []).length, 2);
  }
  // begun again: after the stop only with a tool from after it
  const stops = [{ line: 10, tool: 1 }, { line: 50, tool: 2 }, { line: 90, tool: 1 }], run = (ngc) => ({ ended: 'stopped', mark: 'm', ngc, tools: [] });
  assert.deepEqual([takeUp(run(60), 'm', stops, 85), takeUp(run(85), 'm', stops, 85), takeUp(run(95), 'm', stops, 85), takeUp(run(85), 'm', stops)].map((s) => s.line), [50, 90, 90, 50]);
});
