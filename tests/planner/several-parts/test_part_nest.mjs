// Different parts out of one plate (planner/several-parts/part_nest.js, part_nest_make.js): how they lie, their cuts at their places, the order of the tools, and the
// finished plate held against all of its parts
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../../planner/part_make.js';
import { measurable, sizesToCheck } from '../../../planner/read-program/part_cuts.js';
import { eachOf, cleanNest, partsOf, namesOf, nestWords, joined, layOut, boxesOf, cutAt, inPlate, runsOf, together, asOne, whereIs, nestScript, nestBehind, drawn, RIB } from '../../../planner/several-parts/part_nest.js';
import { cleanCam } from '../../../planner/part_program.js';
import { findOutline, outlinePath } from '../../../planner/outside/part_outline.js';
import { follow } from '../../../planner/pockets/part_pockets.js';
import { checkPlate } from '../../helpers/plate_check.mjs';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const TABLE = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '#7 drill'], [15, 0.25, '1/4 drill'], [16, 0.375, '3/8 drill'], [30, 2, 'face mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));

/** a flat part w x h x t of walls and round holes ([x, y, radius]), as the engine gives one. z: where its top is */
function flat(w, h, t, holes = [], units = 'inch', top = 0) {
  const N = 48, faces = [], verts = [], tris = [], face = (type, v, i, more = {}) => { faces.push({ type, v: v.length / 3, t: i.length / 3, ...more }); verts.push(...v); tris.push(...i); };
  // top and bottom: the plate in cells, each hole in the middle of a square one of its own
  const xs = new Set([0, w]), ys = new Set([0, h]);
  for (const [x, y, r] of holes) for (const q of [-1, 1]) { xs.add(x + q * 1.2 * r); ys.add(y + q * 1.2 * r); }
  const X = [...xs].sort((a, b) => a - b), Y = [...ys].sort((a, b) => a - b);
  for (const z of [top, top - t]) {
    const v = [], idx = [], quad = (...p) => { const n = v.length / 3; v.push(...p.flatMap(([x, y]) => [x, y, z])); idx.push(...(z === top ? [n, n + 1, n + 2, n, n + 2, n + 3] : [n, n + 2, n + 1, n, n + 3, n + 2])); };
    for (let i = 0; i + 1 < X.length; i++) for (let j = 0; j + 1 < Y.length; j++) {
      const o = holes.find(([x, y, r]) => x - 1.2 * r < X[i] + 1e-9 && x + 1.2 * r > X[i + 1] - 1e-9 && y - 1.2 * r < Y[j] + 1e-9 && y + 1.2 * r > Y[j + 1] - 1e-9);
      if (!o) { quad([X[i], Y[j]], [X[i + 1], Y[j]], [X[i + 1], Y[j + 1]], [X[i], Y[j + 1]]); continue; }
      const [x, y, r] = o, at = (a, far) => { const [c, s] = [Math.cos(a), Math.sin(a)], q = far ? 1.2 * r / Math.max(Math.abs(c), Math.abs(s)) : r; return [x + q * c, y + q * s]; };
      for (let k = 0; k < N; k++) { const [a, b] = [k, k + 1].map((q) => q * 2 * Math.PI / N); quad(at(a), at(a, 1), at(b, 1), at(b)); }
    }
    face('PLANE', v, idx);
  }
  for (const [a, b] of [[[0, 0], [w, 0]], [[w, 0], [w, h]], [[w, h], [0, h]], [[0, h], [0, 0]]]) face('PLANE', [...a, top - t, ...b, top - t, ...b, top, ...a, top], [0, 1, 2, 0, 2, 3]);
  for (const [x, y, r] of holes) {
    const v = [], idx = [];
    for (let k = 0; k <= N; k++) { const a = k * 2 * Math.PI / N; v.push(x + r * Math.cos(a), y + r * Math.sin(a), top, x + r * Math.cos(a), y + r * Math.sin(a), top - t); if (k) idx.push(2 * k - 2, 2 * k, 2 * k - 1, 2 * k, 2 * k + 1, 2 * k - 1); }
    face('CYLINDER', v, idx, { radius: r, axis: [x, y, 0, 0, 0, 1], hole: true });
  }
  return { units, volume: w * h * t, bounds: { min: [0, 0, top - t], max: [w, h, top] }, faces, verts, tris, edges: [0, 0, top, w, 0, top], threads: [], reams: [], broken: 0, engravings: [], setups: [{ name: 'top', face: '+Z', origin: 'model' }], holding: [], notes: [] };
}
const BRACKET = flat(3, 2, 0.375, [[0.5, 0.5, 0.125], [2.5, 0.5, 0.125], [1.5, 1.4, 0.3]]), SPACER = flat(30, 40, 9.525, [[15, 20, 3.175]], 'mm', 5), BAR = flat(5, 0.9, 0.375, [[0.45, 0.45, 0.1875]]);
const three = () => joined([{ name: 'bracket', res: BRACKET }, { name: 'spacer', res: SPACER }, { name: 'bar', res: BAR }], 'inch');
const make = (res, nest, more = {}) => makeProgram(res, { nest, tools: TABLE, material: 'aluminum', few: false, ...more });
/** how far apart two boxes are */
const apart = (a, b) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

test('what is kept of a plate is cleaned', () => {
  assert.equal(cleanNest(null), null);
  assert.equal(cleanNest({ parts: [] }), null);
  assert.deepEqual(cleanNest({ parts: [{ count: '2' }, { count: -1, only: true }, { count: 1e9 }], gap: 'x', edge: 0.5, plate: [12, 'a'], places: [{ i: 0, turn: 90, x: 1, y: 2 }, { i: 9, x: 1, y: 1 }, { i: 1, x: NaN, y: 0 }] }),
    { parts: [{ count: 2 }, { count: 0, only: true }, { count: 100 }], gap: 0, edge: 0.5, plate: null, thick: 0, size: null, places: [{ i: 0, turn: 90, x: 1, y: 2 }] });
  assert.equal('nest' in cleanCam({}), false);
  assert.deepEqual(cleanCam({ nest: { parts: [{ count: 1 }], size: [3, 4] } }).nest.size, [3, 4]);
  assert.deepEqual(namesOf(['a (1).step', 'a_1_.step', 'x"$;', 'x']), ['A 1 .STEP', 'A_1_.STEP', 'X', 'X 2']);
  assert.equal(nestWords({ parts: [{ count: 2 }, { count: 0 }, { count: 1 }, { count: 4 }] }, ['A', 'B', 'C', 'D']), '2 A, 1 C and 4 D');
});

test('they lie apart, in the plate, and turned where that helps', () => {
  const o = { gap: 0, edge: 0, plate: null, rim: 0.25, least: 0.1, fine: (v) => Math.round(v * 1e4) / 1e4, nice: (v) => Math.ceil(v * 20 - 1e-6) / 20 };
  let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let n = 0; n < 40; n++) {
    const parts = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => ({ w: 0.5 + 5 * rnd(), h: 0.5 + 5 * rnd(), count: 1 + Math.floor(rnd() * 5), out: Array.from({ length: 4 }, () => 0.3 + 0.5 * rnd()) }));
    const gap = n % 4 === 1 ? 2 : 0, edge = n % 5 === 2 ? 1.5 : 0, l = layOut(parts, { ...o, gap, edge, ...(n % 3 === 0 ? { plate: [30, 14] } : {}) }), boxes = boxesOf({ parts, places: l.places }, parts.map((p) => [p.w, p.h]));
    const outs = l.places.map((q) => { const m = parts[q.i].out; return q.turn ? [m[3], m[0], m[1], m[2]] : m; }), grown = boxes.map((b, i) => ({ x0: b.x0 - outs[i][0], y0: b.y0 - outs[i][1], x1: b.x1 + outs[i][2], y1: b.y1 + outs[i][3] }));
    assert.equal(l.places.length + l.missing.reduce((s, q) => s + q.n, 0), parts.reduce((s, p) => s + p.count, 0));
    grown.forEach((a, i) => {
      assert.ok(a.x0 > 0.0999 && a.y0 > 0.0999 && a.x1 < l.size[0] - 0.0999 && a.y1 < l.size[1] - 0.0999, `${n}: at the edge`);
      if (edge) assert.ok(boxes[i].x0 > edge - 1e-3 && boxes[i].y1 < l.size[1] - edge + 1e-3, `${n}: the edge that was typed`);
      grown.forEach((b, j) => { if (j < i) { assert.ok(apart(a, b) > RIB - 1e-3, `${n}: ${i} and ${j}: a rib stands between them`); assert.ok(apart(boxes[i], boxes[j]) > gap - 1e-3); } });
    });
    if (l.missing.length) { const again = layOut(parts, { ...o, gap, edge, plate: l.need }); assert.deepEqual(again.missing, [], `${n}: the plate that is said to be needed is big enough`); }
  }
  // six long bars go side by side, and one across fills the end
  const l = layOut([{ w: 10, h: 1, count: 6, out: [0.3, 0.3, 0.3, 0.3] }], { ...o, plate: [24, 12] });
  assert.equal(l.missing.length, 0);
  assert.ok(l.whole[0] < 11.6 && l.whole[1] < 11.6, 'and what is left of the plate is in one piece');
  assert.equal(layOut([{ w: 13, h: 2, count: 1, out: [0, 0, 0, 0] }], { ...o, plate: [6, 24] }).places[0].turn, 90);
});

test('a cut at its place: its points, its arcs and the control\'s own frame', () => {
  const c = { key: 'a', at: [{ x: 1, y: 2, z: -1, start: { x: 0, y: 1, z: 0 }, path: [{ g: 0, x: 1, y: 2 }, { g: 1, z: -1 }, { g: 3, x: 3, y: 4, cx: 1, cy: 4 }] }], rect: { x: 1, y: 2, w: 3, h: 1, r: 0.1 } }, q = { turn: 90, x: 10, y: 20 };
  const t = cutAt(c, q);
  assert.deepEqual(t.at[0].path, [{ g: 0, x: 8, y: 21 }, { g: 1, z: -1 }, { g: 3, x: 6, y: 23, cx: 6, cy: 21 }]);
  assert.deepEqual([t.at[0].x, t.at[0].y, t.at[0].start.x, t.at[0].start.y], [8, 21, 9, 20]);
  assert.deepEqual(t.rect, { x: 7, y: 21, w: 1, h: 3, r: 0.1 });
  assert.deepEqual(cutAt(c, { turn: 0, x: 1, y: 1 }).rect, { x: 2, y: 3, w: 3, h: 1, r: 0.1 });
  assert.deepEqual(inPlate(q, 1, 0), [10, 21]);
  assert.equal(c.at[0].x, 1);
});

test('each tool once for all of them, in an order that is right for every part', () => {
  const cut = (tool, kind) => ({ tool: { tool }, kind }), lists = [[cut(7, 'pocket'), cut(3, 'walls'), cut(22, 'spot'), cut(15, 'drill'), cut(7, 'outline')], [cut(22, 'spot'), cut(24, 'drill'), cut(7, 'outline'), cut(3, 'edge')], [cut(22, 'spot'), cut(15, 'drill'), cut(24, 'drill'), cut(7, 'outline')]].map(runsOf);
  const steps = together(lists), order = steps.map((s) => s.tool);
  assert.deepEqual(order, [7, 3, 22, 15, 24, 7, 3]);
  // each part's own order stays, and nobody is cut round before all are done inside
  lists.forEach((l, i) => assert.deepEqual(steps.flatMap((s) => s.of.filter(([n]) => n === i).map(([, r]) => r)), l));
  const first = steps.findIndex((s) => s.of.some(([, r]) => r.late));
  assert.ok(steps.slice(first).every((s) => s.of.every(([, r]) => r.late)));
  assert.deepEqual(together([]), []);
});

test('one program for all, held against the parts', () => {
  for (const [nest, more] of [[{ parts: [{ count: 2 }, { count: 3 }, { count: 2 }] }, {}], [{ parts: [{ count: 1 }, { count: 2 }, { count: 1 }], plate: [14, 9], thick: 0.5 }, { clamps: { size: [1, 1.5, 0.75], at: null } }]]) {
    const m = make(three(), nest, more), v = checkPlate(m, [BRACKET, SPACER, BAR], TABLE);
    assert.deepEqual(m.errors, []);
    assert.deepEqual([v.deep < 0.004, v.left < 0.004, v.rapid < 0.004, v.loose, v.out, v.clamp], [true, true, true, 0, 0, null], JSON.stringify(v));
    assert.ok(v.free > 0.5, `tabs hold them, and nothing else: ${v.free}`);
    const tools = [...m.program.matchAll(/^T(\d+) M6/gm)].map((q) => Number(q[1]));
    // (the cutter for the ways round them may come in a second time: that is last)
    assert.ok(tools.length <= new Set(tools).size + 1, tools.join());
    assert.equal(m.nest.places.length, nest.parts.reduce((s, p) => s + p.count, 0));
    assert.deepEqual(m.block.min.slice(0, 2), [0, 0]);
    assert.equal(!!m.nest.clamps, !!more.clamps);
    // what is kept with it gives the same again
    assert.equal(make(three(), JSON.parse(JSON.stringify(m.nest)), more).program, m.program);
    const said = m.program.split('\n').filter((l) => /^\(/.test(l));
    assert.ok(said.some((l) => /BRACKET, .* SPACER AND .* BAR OUT OF ONE PLATE|BRACKET, .* AND/.test(l)), said.slice(0, 5).join());
    assert.ok(said.some((l) => /^\(SPACER: /.test(l)) && said.includes(`(PART 2 OF ${nest.parts[1].count})`));
    assert.ok(m.list.cuts.some((c) => c.key === '1|outline' && c.title.startsWith('SPACER: ')));
  }
});

test('as events of the control too', () => {
  const m = make(three(), { parts: [{ count: 1 }, { count: 2 }, { count: 1 }] }, { out: 'dp' });
  assert.deepEqual(m.errors, []);
  assert.match(m.program, /^N\d+\(T\)SPACER: OUTLINE [\d.]+ X [\d.]+ - 1\$$/m);
  assert.equal([...m.program.matchAll(/^N\d+\(9\)M6T/gm)].length, new Set([...m.program.matchAll(/^N\d+\(9\)M6T(\d+)/gm)].map((q) => q[1])).size + ([...m.program.matchAll(/^N\d+\(9\)M6T7\$/gm)].length > 1 ? 1 : 0));
});

test('what does not go is said, and of which part', () => {
  const says = (nest, more, res = three()) => { const m = make(res, nest, more); assert.equal(m.ok, false); return m.errors.join(' / '); };
  assert.match(says({ parts: [{ count: 1 }] }), /numbers don't belong to these parts/);
  assert.match(says({ parts: [{ count: 0 }, { count: 0 }, { count: 0 }] }), /There is none to make/);
  assert.match(says({ parts: [{ count: 90 }, { count: 20 }, { count: 0 }] }), /110 parts are too many for one program: 100 at most/);
  assert.match(says({ parts: [{ count: 1 }, { count: 1 }], thick: 0 }, {}, joined([{ name: 'thin', res: flat(2, 2, 0.25) }, { name: 'bracket', res: BRACKET }], 'inch')), /one thickness\. BRACKET is 0\.375 thick, THIN 0\.25: make it out of another plate/);
  assert.match(says({ parts: [{ count: 1 }, { count: 1 }, { count: 1 }], thick: 0.25 }), /The plate is 0\.25 thick, and the parts are 0\.375/);
  const small = make(three(), { parts: [{ count: 2 }, { count: 0 }, { count: 9 }], plate: [8, 8] });
  assert.match(small.errors[0], /^\d+ of the 11 parts fit in this plate\. No room for .*BAR.* All of them need [\d.]+ × [\d.]+ or more$/);
  assert.equal(make(three(), { parts: [{ count: 2 }, { count: 0 }, { count: 9 }], plate: small.need }).ok, true);
  // a cutter that takes less room is taken for a plate that is a little small
  const wide = make(three(), { parts: [{ count: 2 }, { count: 0 }, { count: 0 }] }), tight = make(three(), { parts: [{ count: 2 }, { count: 0 }, { count: 0 }], plate: wide.nest.size.map((v) => v - 0.6) });
  assert.deepEqual([wide, tight].map((m) => m.list.cuts.find((c) => c.key === '0|outline').tool), [7, 5]);
  // work on another side
  const sided = joined([{ name: 'housing', res: { ...FIXTURE('part_sides').under_and_front.part, edges: [] } }], 'inch'), m = make(sided, { parts: [{ count: 1 }] });
  assert.match(m.errors[0], /^HOUSING has work on its .* too\. Out of a plate only its top side can be made$/);
  assert.deepEqual(m.sides.map((q) => [q.i, q.name, q.sides.length > 0]), [[0, 'HOUSING', true]]);
});

test('its Python, there and back', () => {
  const step = new Uint8Array([73, 83, 79, 10, 34]), items = [{ name: 'a', setup: 'top', script: 'units("mm")\npart = step("x\\n")\n', step }, { name: 'b "2"', setup: '', script: 'part = 1\r\n# \u2028', step: null }, { name: 'c', setup: '', script: 'part = step(body=2)', step: step.slice() }, { name: 'd', setup: '', script: 'part = step()', step: new Uint8Array([1, 2]) }];
  const s = nestScript(items, 'mm'), back = nestBehind(s.script);
  assert.equal(s.step.length, 7);                       // the two of one file have it once
  assert.deepEqual(back.items.map((q) => q.step), [[0, 5], null, [0, 5], [5, 7]]);
  assert.deepEqual(back.items.map((q) => [q.name, q.setup, q.script]), items.map((q) => [q.name, q.setup, q.script]));
  assert.equal(back.units, 'mm');
  assert.equal(nestScript(items.slice(1, 2), 'inch').step, null);
  for (const other of ['part = 1', s.script.replace('])', '] + [])'), `${s.script}\npart = 2\n`]) assert.equal(nestBehind(other), null);
});

test('for the view and the check: one part with all of them at their places', () => {
  const res = three(), m = make(res, { parts: [{ count: 1 }, { count: 2 }, { count: 1 }] }), one = asOne(res, m.nest), { laid } = one;
  assert.equal(asOne(res, m.nest), one);
  assert.notEqual(asOne(res, null), one);
  assert.equal(laid.placed.index.length, BRACKET.tris.length + 2 * SPACER.tris.length + BAR.tris.length);
  assert.ok(laid.placed.bounds.max.every((v, a) => v < m.block.max[a] + 1e-6) && Math.abs(laid.placed.bounds.min[2] + 0.375) < 1e-5);
  const q = m.nest.places.findIndex((p) => p.i === 1), b = laid.boxes[q];
  assert.equal(whereIs(laid.boxes, laid.names, [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]), 'SPACER, the 1st of 2');
  assert.equal(whereIs(laid.boxes, laid.names, [laid.boxes[0].x0, laid.boxes[0].y0]), 'BRACKET');
  // each part's own list of cuts, holes and sizes
  const each = eachOf(m.list, laid);
  assert.deepEqual(each.map((q) => [q.name, q.box.max.map((v) => +v.toFixed(3)), q.list.cuts.some((c) => c.key === 'outline' && /^OUTLINE/.test(c.title))]), [['BRACKET', [3, 2, 0], true], ['SPACER', [1.181, 1.575, 0], true], ['BAR', [5, 0.9, 0], true]]);
  assert.deepEqual(sizesToCheck(each[0].list, each[0].box, (v) => v.toFixed(3)).map((q) => `${q.what} ${q.size}`), ['Length, X 3.000', 'Width, Y 2.000', 'Height, Z 0.375', '2 holes \u23000.250', '1 hole \u23000.600']);
  assert.deepEqual(measurable(each[0].list, each[0].box).map((q) => [q.what, q.want]), [['Length, X', 3], ['Width, Y', 2], ['Bore', 0.6]]);
  const svg = drawn(m.nest, laid);
  assert.equal((svg.match(/<text /g) || []).length, 4);
  assert.ok(!/NaN|undefined/.test(svg));
  assert.deepEqual(partsOf(res).map((p) => [p.name, p.units, p.setups[0].origin]), [['bracket', 'inch', 'corner'], ['spacer', 'mm', 'corner'], ['bar', 'inch', 'corner']]);
});

/** a flat part of straight walls round these points, t thick */
function prism(pts, t) {
  const faces = [], verts = [], tris = [], face = (v, i) => { faces.push({ type: 'PLANE', v: v.length / 3, t: i.length / 3 }); verts.push(...v); tris.push(...i); };
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]), left = pts.map((_p, i) => i), ears = [];
  while (left.length > 2) {
    const n = left.length, three = (j) => [left[(j + n - 1) % n], left[j], left[(j + 1) % n]], k = left.findIndex((_v, j) => { const [a, b, c] = three(j).map((q) => pts[q]); return area(a, b, c) > 1e-12 && !left.some((q) => { const p = pts[q]; return p !== a && p !== b && p !== c && area(a, b, p) >= 0 && area(b, c, p) >= 0 && area(c, a, p) >= 0; }); });
    ears.push(...three(k));
    left.splice(k, 1);
  }
  face(pts.flatMap(([x, y]) => [x, y, 0]), ears);
  face(pts.flatMap(([x, y]) => [x, y, -t]), ears.flatMap((_v, i) => (i % 3 ? [] : [ears[i], ears[i + 2], ears[i + 1]])));
  pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; face([...a, -t, ...b, -t, ...b, 0, ...a, 0], [0, 1, 2, 0, 2, 3]); });
  return { units: 'inch', volume: 1, bounds: { min: [0, 0, -t], max: [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1])), 0] }, faces, verts, tris, edges: [], threads: [], reams: [], broken: 0, engravings: [], setups: [{ name: 'top', face: '+Z', origin: 'model' }], holding: [], notes: [] };
}
test('beside a tab the way round the part goes down as deep as everywhere', () => {
  // the stretch along the back begins beside the tab on the left: from there it went down a long, flat ramp, and left up to 0.3 in standing for the finishing cutter to dive into
  const part = prism([[0, 0.1], [0.3, 0], [7.2, 0], [7.2, 1.8], [6, 2.7], [4.6, 3.07], [3.6, 2.95], [0, 2.95], [0.3, 1.5]], 0.6), p = { ...findOutline(part, part.setups[0]), z: -0.62 };
  const path = outlinePath(p, { tool: 0.5, fin: 0.01, step: 0.25, deep: 0.32, lane: 0.21, ramp: 0.05, from: 0, gap: 0.1, clear: 0.1, stock: { x0: -4, y0: -4, x1: 11.2, y1: 7 }, frame: true, tabs: [{ x: 0, y: 2.8, nx: -1, ny: 0, half: 0.125 }], tabTop: -0.54 });
  for (const x of [0.5, 1, 2, 3, 3.5]) { let low = 0; follow(path, (m) => { if (m.g && Math.hypot(m.x - x, m.y - 3.21) < 0.03) low = Math.min(low, m.z); }); assert.ok(low < -0.619, `at X${x} only ${low} deep`); }
});

test('what a plate leaves to do is said, and kept for the check', () => {
  const housing = joined([{ name: 'housing', res: { ...FIXTURE('part_sides').under_and_front.part, edges: [] } }], 'inch'), m = make(housing, { parts: [{ count: 2, only: true }] }, { tools: [...TABLE, { tool: 41, diameter: 0.25, comment: '1/4-20 tap' }] });
  assert.deepEqual(m.errors, []);
  assert.equal(m.warnings[2], 'HOUSING: the work on its bottom and its front is not in this program. Do it when the part is out of the plate');
  assert.match(m.warnings[3], /^The tools go 0\.02 under the plate: lay it on a board/);
  assert.deepEqual(cleanNest(JSON.parse(JSON.stringify(m.nest))).parts, [{ count: 2, only: true, undone: ['bottom', 'front'] }]);
  assert.deepEqual(cleanNest({ parts: [{ count: 1, undone: ['<b>', 'front', 3] }] }).parts, [{ count: 1, undone: ['front'] }]);
  // (nothing is left of it in a plate where that is not so)
  assert.equal('undone' in make(three(), { parts: [{ count: 1, undone: ['front'] }, { count: 0 }, { count: 0 }] }).nest.parts[0], false);
});

test('a thin sheet, a thicker plate, and parts in inches in a plate in mm', () => {
  const inch = flat(2, 1, 10 / 25.4, [[0.5, 0.5, 0.125]]), mm = flat(50, 40, 10, [[20, 20, 4]], 'mm'), sheet = [flat(2, 1, 0.0625, [[0.5, 0.5, 0.125]]), flat(1, 1, 0.0625)], thick = [flat(3, 2, 0.375, [[0.5, 0.5, 0.125]]), flat(1, 1, 0.375)], list = (l) => l.map((res, i) => ({ name: `p${i}`, res }));
  for (const [parts, units, nest] of [[sheet, 'inch', { parts: [{ count: 2 }, { count: 3 }] }], [thick, 'inch', { parts: [{ count: 1 }, { count: 1 }], thick: 0.5 }], [[mm, inch], 'mm', { parts: [{ count: 2 }, { count: 2 }], plate: [200 / 25.4, 160 / 25.4], gap: 5 / 25.4 }]]) {
    const m = make(joined(list(parts), units), nest, { tools: TABLE.filter((t) => t.tool !== 30) }), v = checkPlate(m, parts, TABLE);
    assert.deepEqual(m.errors, []);
    assert.deepEqual([v.deep < 0.004, v.left < 0.004, v.rapid < 0.004, v.loose, v.out], [true, true, true, 0, 0], JSON.stringify(v));
    const tools = [...m.program.matchAll(/^T(\d+) M6/gm)].map((q) => q[1]);
    assert.ok(tools.every((t, i) => t !== tools[i - 1]), `no tool is changed for itself: ${tools}`);
    if (nest.thick) assert.match(m.warnings[2], /Set Z zero 0\.125 under its top/);
  }
});

test('what was left out in a part\'s own program is left out in the plate, at its place', () => {
  // two pockets alike; the part's own program has its zero in the middle, so their keys are other ones there
  const part = { edges: [], notes: [], ...FIXTURE('part_pockets'), setups: [{ name: 'top', face: '+Z', origin: 'center' }] }, alone = makeProgram(part, { tools: TABLE, material: 'aluminum', few: false, partial: true });
  const own = alone.list.cuts.filter((c) => /^pocket /.test(c.key) && !c.skip), out = own[own.length - 1], at = (key) => key.split(' ').slice(1, 3).map(Number), half = [0, 1].map((a) => (part.bounds.max[a] - part.bounds.min[a]) / 2 / (part.units === 'mm' ? 25.4 : 1));
  const r = make(joined([{ name: 'p', res: part }], 'inch'), { parts: [{ count: 1 }] }, { partial: true, own: [{ over: { [out.key]: { skip: true } }, was: alone.list.cuts }] });
  assert.deepEqual(r.errors, []);
  const skipped = r.list.cuts.filter((c) => c.skip && /\|pocket /.test(c.key) && !c.error);
  assert.equal(skipped.length, 1);
  assert.ok(at(skipped[0].key.split('|')[1]).every((v, a) => Math.abs(v - half[a] - at(out.key)[a]) < 0.003), `${skipped[0].key} is ${out.key}`);
  assert.deepEqual(r.over[skipped[0].key], { skip: true });
  assert.ok(!r.warnings.some((w) => /is not found here/.test(w)));
  // one that is not there any more is said
  const gone = make(joined([{ name: 'p', res: part }], 'inch'), { parts: [{ count: 1 }] }, { partial: true, own: [{ over: { 'pocket 9.000 9.000 -0.500': { skip: true } }, was: [{ key: 'pocket 9.000 9.000 -0.500', kind: 'pocket', title: 'POCKET 7 × 7' }] }] });
  assert.ok(gone.warnings.some((w) => /^P: POCKET 7 × 7 was left out in its own program, and is not found here/.test(w)), gone.warnings.join(' / '));
});
