// Shapes carved with a V tool (planner/letters/part_carve.js): the middle line, how deep it is cut and where it ends, which tools, and what is refused.
// What is cut is measured here from the finished path, at many places, against what it has to be: min(depth, distance to the outline / slope).
// The same from the CAD kernel's own outline, and on LinuxCNC's interpreter: test_svg.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { carveCuts, carves, checkCarve, shapesOf, strokesIn } from '../../../planner/letters/part_carve.js';
import { distance } from '../../../planner/pockets/part_offset.js';
import { follow } from '../../../planner/pockets/part_pockets.js';
import { MATERIALS, toolUse } from '../../../planner/part_cam.js';
import { makeProgram } from '../../../planner/part_make.js';
import { placePart, threadFloors, compareHeights, outsideCells } from '../../../planner/part_geom.js';
import { engraveFloors, engravingsOf } from '../../../planner/letters/part_engrave.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const tool = (n, d, comment) => { const t = { tool: n, diameter: d, comment, profile: parseToolCommentProfile(comment, d) }; return { ...t, use: toolUse(t) }; };
const MILLS = [tool(1, 0.5, '1/2 end mill'), tool(2, 0.25, '1/4 end mill'), tool(3, 0.125, '1/8 end mill'), tool(4, 0.0625, '1/16 end mill')];
const V60 = tool(5, 0.25, '[CHAMFER 60] engraving tool'), V90 = tool(6, 0.5, '[CHAMFER 90] 1/2 chamfer mill'), BLUNT = tool(7, 0.25, '[CHAMFER 60 T0.02] engraving tool'), SMALL = tool(8, 0.125, '[CHAMFER 60] engraving tool'), SINK = tool(9, 0.5, '[CHAMFER 82] countersink');
const poly = (pts) => [...pts, pts[0]].map(([x, y]) => ({ x, y })), rect = (x, y, w, h) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const ring = (cx, cy, r) => [{ x: cx + r, y: cy }, { x: cx - r, y: cy, cx, cy, g: 3 }, { x: cx + r, y: cy, cx, cy, g: 3 }];
const star = (cx, cy, R, r) => poly(Array.from({ length: 10 }, (_v, i) => { const q = i % 2 ? r : R, a = Math.PI * (0.5 + i / 5); return [cx + q * Math.cos(a), cy + q * Math.sin(a)]; }));
const slot = (L, r) => [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: 2 * r, cx: L, cy: r, g: 3 }, { x: 0, y: 2 * r }, { x: 0, y: 0, cx: 0, cy: r, g: 3 }];
const plan = (strokes, table, o = {}) => carveCuts([{ depth: o.depth || 0.1, z: o.z || 0, strokes, of: {}, kind: 'carve' }], { table, over: {}, used: new Set(), top: 0, high: 0, clear: 0.1, low: () => 0, stock: { min: [-9, -9, -1], max: [9, 9, 0] }, size: (v) => v.toFixed(3), mat: MATERIALS.aluminum, skipped: () => false, change: 1, feed: (t) => 3750 * 0.008 * t.diameter * 2, ...o });

/** what the cuts leave, measured at random places: the most it goes over the outline, too deep, and not deep enough */
function measured(strokes, cuts, depth, places = 700) {
  const shapes = shapesOf(strokes), c = cuts.find((q) => q.kind === 'carve'), h = cuts.find((q) => q.kind === 'hollow'), slope = Math.tan(c.tool.profile.tip_angle * Math.PI / 360), tip = (c.tool.profile.tip_dia || 0) / 2, ways = [], mill = [];
  for (const p of c.at) { let was = null; follow(p.path, (m) => { if (m.g && m.z < -1e-9) ways.push([m.x, m.y, -m.z]); else if (!m.g) assert.ok(m.z > 0.019 || (was && Math.hypot(m.x - was.x, m.y - was.y) < 1e-9 && m.z > was.z), 'a rapid move goes through the metal'); was = m; }, 0.004); }
  if (h) for (const p of h.at) follow(p.path, (m) => { if (m.z < -1e-9) mill.push([m.x, m.y, -m.z]); }, 0.01);
  const cutAt = (x, y) => { let d = 0; for (const [a, b, z] of ways) { const q = z - Math.max(0, Math.hypot(a - x, b - y) - tip) / slope; if (q > d) d = q; } if (h) for (const [a, b, z] of mill) if (z > d && Math.hypot(a - x, b - y) <= h.tool.diameter / 2) d = z; return d; };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, r = { over: 0, deep: 0, left: 0 };
  for (let i = 0; i < places; i++) {
    const s = shapes[i % shapes.length], w = s.walls[Math.floor(rnd() * s.walls.length)], t = rnd(), [a, b] = w.r === undefined ? [w.x0 + (w.x1 - w.x0) * t, w.y0 + (w.y1 - w.y0) * t] : [w.cx + w.r * Math.cos(w.a0 + w.sw * t), w.cy + w.r * Math.sin(w.a0 + w.sw * t)];
    const [x, y] = i % 3 ? [a + (rnd() - 0.5) * 0.02, b + (rnd() - 0.5) * 0.02] : [s.box.x0 + rnd() * (s.box.x1 - s.box.x0), s.box.y0 + rnd() * (s.box.y1 - s.box.y0)], d = Math.min(...shapes.map((q) => distance(q.walls, x, y))), got = cutAt(x, y);
    if (!shapes.some((q) => q.inside(x, y))) { if (got > 1e-4) r.over = Math.max(r.over, d); continue; }
    const want = Math.min(depth, d / slope);
    r.deep = Math.max(r.deep, got - want);
    r.left = Math.max(r.left, want - got);
  }
  return r;
}

test('the middle line: into the corners, as deep as it is wide, and round at the greatest depth', () => {
  const [s] = shapesOf([rect(0, 0, 2, 1)]), all = strokesIn(s, Infinity), has = (x, y, q) => assert.ok(all.flat().some((p) => Math.hypot(p.x - x, p.y - y) < 2e-3 && Math.abs(p.q - q) < 2e-3), `${x} ${y} ${q}`);
  for (const [x, y] of [[0, 0], [2, 0], [2, 1], [0, 1]]) has(x, y, 0);
  has(0.5, 0.5, 0.5);
  has(1.5, 0.5, 0.5);
  assert.ok(all.flat().length < 14, 'few points');
  assert.ok(strokesIn(s, 0.1).flat().every((p) => p.q <= 0.1 + 1e-9 && distance(s.walls, p.x, p.y) >= p.q - 5e-4));
  // a ring, and an island in a shape: one shape each; a shape in the island is another
  assert.deepEqual(shapesOf([ring(0, 0, 1), ring(0, 0, 0.8), ring(0, 0, 0.5)]).map((q) => q.loops.length), [2, 1]);
  const [r] = shapesOf([ring(0, 0, 1), ring(0, 0, 0.8)]);
  assert.ok(strokesIn(r, Infinity).flat().every((p) => Math.abs(Math.hypot(p.x, p.y) - 0.9) < 1e-3 && Math.abs(p.q - 0.1) < 1e-3));
  assert.equal(strokesIn(shapesOf([ring(1, 1, 0.1)])[0], Infinity).flat().length, 1);
});

test('what is cut is what is drawn: sharp corners, islands, thin places, flat floors', () => {
  const list = { star: [[star(0, 0, 0.28, 0.11)], 0.4], sliver: [[poly([[0, 0], [2, 0.01], [0, 0.02]])], 0.1], ring: [[ring(0, 0, 0.5), ring(0, 0, 0.42)], 0.1], slot: [[slot(1, 0.06)], 0.2], big: [[rect(0, 0, 3, 2)], 0.08], island: [[rect(0, 0, 2, 1.5), star(1, 0.75, 0.5, 0.2), ring(0.3, 0.3, 0.1)], 0.09],
    letter: [[poly([[0, 0], [0.24, 0], [0.24, 0.04], [0.19, 0.06], [0.24, 0.2], [0.46, 0.2], [0.51, 0.06], [0.46, 0.04], [0.46, 0], [0.72, 0], [0.72, 0.04], [0.67, 0.06], [0.42, 0.8], [0.32, 0.8], [0.07, 0.06], [0, 0.04]]), poly([[0.26, 0.26], [0.44, 0.26], [0.35, 0.53]])], 0.15] };
  for (const [name, [strokes, depth]] of Object.entries(list)) for (const V of [V60, V90]) {
    const cuts = plan(strokes, [...MILLS, V], { depth }), c = cuts.at(-1), r = measured(strokes, cuts, depth);
    assert.equal(c.error, '', name);
    assert.ok(r.over < 0.0015 && r.deep < 0.0025 && r.left < 0.0045, `${name} ${V.profile.tip_angle}: ${JSON.stringify(r)}`);
    assert.deepEqual(cuts.map((q) => q.kind), { big: ['hollow', 'carve'], island: ['hollow', 'carve'] }[name] || ['carve'], name);
  }
  // with no end mill it does the floor itself
  const own = plan([rect(0, 0, 0.6, 0.4)], [V60], { depth: 0.05 }), r = measured([rect(0, 0, 0.6, 0.4)], own, 0.05);
  assert.ok(own.length === 1 && r.left < 0.0045 && r.over < 0.0015, JSON.stringify(r));
  // nor when somebody leaves the end mill's cut out; and without the carving there is nothing to clear
  const floor = [rect(0, 0, 0.5, 0.4)], alone = plan(floor, [MILLS[2], V60], { depth: 0.05, skipped: (key) => /^hollow/.test(key) });
  assert.deepEqual(alone.map((q) => q.kind), ['hollow', 'carve']);
  assert.ok(measured(floor, alone.slice(1), 0.05).left < 0.0045);
  assert.deepEqual(plan(floor, [MILLS[2], V60], { depth: 0.05, skipped: (key) => /^carve/.test(key) }).map((q) => q.kind), ['carve']);
  // a point that is not sharp stays inside too, and says so
  const blunt = plan([star(0, 0, 0.6, 0.25)], [BLUNT], { depth: 0.1 });
  assert.ok(measured([star(0, 0, 0.6, 0.25)], blunt, 0.1).over < 0.0015);
  assert.match(blunt[0].notes.join(), /corners keep the 0\.020 of its point/);
});

test('its way: layers, no plunge deeper than one, nothing in a hurry', () => {
  const [c] = plan([ring(0, 0, 0.5), ring(0, 0, 0.3)], [V60], { depth: 0.3 }), { path } = c.at[0], pass = MATERIALS.aluminum.deep * 0.08;
  let z = 1;
  for (const m of path) { if (m.z !== undefined && m.x === undefined) { if (m.g === 1 && m.f === 'down') assert.ok(Math.min(z, 0) - m.z < pass + 1e-6, `${z} to ${m.z}`); } if (m.z !== undefined) z = m.z; }
  near(Math.min(...path.map((m) => m.z ?? 0)), -0.1 / Math.tan(Math.PI / 6));
  assert.match(c.notes.join(), /0\.173 deep in the widest place, in 5 layers/);
  const [s] = shapesOf([rect(0, 0, 1, 1)]);
  assert.throws(() => checkCarve(s, [{ g: 0, x: 0.1, y: 0.5 }, { g: 0, z: 0.02 }, { g: 1, z: -0.12, f: '' }], 0, 1, 0), /over its outline/);
  assert.throws(() => checkCarve(s, [{ g: 0, x: 0.5, y: 0.5 }, { g: 0, z: -0.1 }], 0, 1, 0), /in a hurry/);
  checkCarve(s, [{ g: 0, x: 0.5, y: 0.5 }, { g: 0, z: 0.02 }, { g: 1, z: -0.3, f: '' }], 0, 1, 0);
});
const near = (a, b, tol = 2e-3) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);

test('which tool, and a clear word when there is none', () => {
  assert.deepEqual([V60, V90, BLUNT, SINK, MILLS[0], tool(1, 0.5, '[DRILL 118] 1/2 drill'), tool(1, 0.5, '[CHAMFER 90] 1/2 spot drill')].map(carves), [true, true, true, false, false, false, true]);
  const wide = [rect(0, 0, 1, 1)];
  assert.match(plan(wide, MILLS)[0].error, /There is no V tool in the tool table that gets in: on TOOLS, add one with/);
  assert.match(plan(wide, [SMALL, SINK], { depth: 0.2 })[0].error, /No V tool in the tool table is long enough: T8 goes 0\.104 deep at most/);
  assert.equal(plan(wide, [SMALL, V60], { depth: 0.2 }).at(-1).tool.tool, 5);
  assert.equal(plan([rect(0, 0, 1, 0.05)], [SMALL, V60], { depth: 0.2 }).at(-1).error, '');              // narrow: never that deep
  assert.match(plan([rect(0, 0, 1, 0.01)], [BLUNT])[0].error, /no V tool .* gets in/);
  const key = 'carve 0.1000 0.0000';
  assert.equal(plan([star(0, 0, 0.6, 0.25)], [V60, V90], { over: { [key]: { tool: 6 } } }).at(-1).tool.tool, 6);
});

test('refused where something stands in the way', () => {
  const one = [rect(0, 0, 1, 1)], why = (o) => plan(one, [...MILLS, V60], o).map((c) => c.error).filter(Boolean).join();
  assert.match(why({ high: 0.05 }), /FACE the top/);
  assert.match(why({ guard: [{ x0: 0.4, y0: 1, x1: 0.6, y1: 1.4 }] }), /A clamp stands/);
  // also where it only passes: in the middle of a long straight way
  assert.match(plan([rect(0, 0, 3, 0.1)], [V60], { guard: [{ x0: 1.4, y0: 0.2, x1: 1.6, y1: 1 }] })[0].error, /A clamp stands/);
  assert.equal(plan([rect(0, 0, 3, 0.1)], [V60], { guard: [{ x0: 1.4, y0: 0.4, x1: 1.6, y1: 1 }] })[0].error, '');
  assert.match(why({ jaws: { top: -0.02, y: true }, stock: { min: [-1, 0.02, -1], max: [2, 0.98, 0] } }), /vise jaw/);
  assert.match(why({ z: -0.1, low: () => 0 }), /What stands over it is not cut/);
  assert.match(why({ z: -0.1, low: (x, y, r) => (Math.min(x, y, 1 - x, 1 - y) - r > -0.02 ? -0.1 : 0) }), /leave the tool no room/);
});

test('in a program: after the pockets, before the outline; COMPARE lets it, and only there', () => {
  const plate = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_engrave.json', import.meta.url), 'utf8')), { of, ...mark } = engravingsOf(plate, plate.setups[0], { zero: [0, 0, 0] }, 1)[0];
  assert.ok(of && mark.strokes.length);
  const flat = (s) => s.map((p) => (p.g ? [p.x, p.y, p.cx, p.cy, p.g === 3 ? 1 : -1] : [p.x, p.y]));
  const part = { ...plate, setups: plate.setups.slice(0, 1), engravings: [{ text: '1 shape', kind: 'carve', face: '+Z', z: plate.engravings[0].z, depth: 0.04, wide: 0, height: 0, strokes: [star(1.1, 2.5, 0.3, 0.12)].map(flat) }] };
  const tools = [...MILLS, tool(10, 0.25, '[DRILL 118] 1/4 drill'), V60].map(({ use, ...t }) => t), r = makeProgram(part, { tools, few: false }), titles = r.cuts.map((c) => c.title.split(' ')[0]);
  assert.deepEqual(r.errors, []);
  assert.ok(titles.indexOf('CARVE') > titles.lastIndexOf('POCKET') && (!titles.includes('OUTLINE') || titles.indexOf('CARVE') < titles.indexOf('OUTLINE')), titles.join());
  assert.match(r.program, /\(T5 IS TAKEN AS 60 DEG, WITH A SHARP POINT\)\n/);
  assert.match(r.program, /\(CARVE 1 SHAPE, 0\.04 ?0?0? DEEP AT MOST: 1\)/);
  const dp = makeProgram(part, { tools, few: false, out: 'dp' });
  assert.ok(dp.ok && /\(1\)X[\d.]+Y[\d.]+Z-0?\.\d+F/.test(dp.program));
  // the part itself does not show it: cut as deep inside of the star it is no fault, beside it it is one
  const N = 300, lo = [0.6, 2], span = [1, 1], placed = placePart(part, part.setups[0], 'inch'), z = new Float32Array(N * N), floors = engraveFloors(placed.engravings, lo, span, N, N, threadFloors([], lo, span, N, N)), cut = (d, x, y) => { const s = new Float32Array(N * N); s.fill(-d, 0); return s.map((_v, c) => (Math.hypot(lo[0] + (c % N + 0.5) / N - x, lo[1] + (Math.floor(c / N) + 0.5) / N - y) < 0.05 ? -d : 0)); };
  const compare = (stock) => compareHeights({ stock, part: z, outside: outsideCells(z, N, N), floors, w: N, h: N, lo, span, bottom: -0.75, tol: 0.002 }).gouge;
  assert.equal(compare(cut(0.039, 1.1, 2.5)), 0);
  near(compare(cut(0.05, 1.1, 2.5)), 0.01, 1e-4);
  near(compare(cut(0.039, 1.42, 2.8)), 0.039, 1e-4);
  const back = makeProgram({ ...part, engravings: [{ ...part.engravings[0], face: '-Z' }] }, { tools, few: false });
  assert.ok(back.errors.includes('No setup() has -Z up, where 1 shape is carved'), back.errors.join());
});
