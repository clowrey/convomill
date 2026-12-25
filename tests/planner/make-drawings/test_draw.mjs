// The drawing of a part (planner/make-drawings/draw_*.js) held against the part itself, for every part in fixtures/: each hole is on it once with its size, and the numbers alone lead to its place; every
// flat wall can be found by the numbers, none is given twice; nothing on the paper lies on anything else. Then the single things: views, sections, words, files, the report.
// What is looked for in the part is found in tests/helpers/draw_check.mjs by other means than the drawing's own
import { fileNamed, programs } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { solidOf, viewOf, hatch } from '../../../planner/make-drawings/draw_views.js';
import { sizesOf, sectionOf, lengthWords, threadWords, holesOf, holeWords } from '../../../planner/make-drawings/draw_sizes.js';
import { layDrawing, spread, crosses, textWidth, PAGES } from '../../../planner/make-drawings/draw_layout.js';
import { svgOf, dxfOfDrawing, pageHtml, reportLines, reportHtml } from '../../../planner/make-drawings/draw_out.js';
import { pickAt, sizeBetween } from '../../../planner/make-drawings/draw_pick.js';
import { allParts, holesInFile, holesOnDrawing, wrongHoles, lyingOver, unsaidWalls, givenTwice, meetings } from '../../helpers/draw_check.mjs';

const PARTS = allParts(), part = (name) => PARTS.find(([n]) => n === name)[1], TITLE = { name: 'Bracket', number: 'A-17', material: 'Aluminum', finish: 'As machined', tolerance: '± .005, angles ± 1°', date: '2026-01-02', head: ['The Shop', '12 Mill Road'] };
const draw = (name, o = {}) => layDrawing(solidOf(part(name)), { title: TITLE, ...o }), textsOf = (d) => d.items.flatMap((q) => q.prims.filter((p) => p.k === 'text').map((p) => p.text));
/** a block w x h x t with its top at 0, as the engine gives one; more: other flat faces as [corners] */
function block(w, h, t, units = 'inch') {
  const q = [[0, 0, -t], [w, 0, -t], [w, h, -t], [0, h, -t], [0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0]], sides = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  return { units, bounds: { min: [0, 0, -t], max: [w, h, 0] }, setups: [{ name: 'top', face: '+Z', origin: 'model' }], faces: sides.map(() => ({ type: 'PLANE', v: 4, t: 2 })), verts: sides.flat().flatMap((i) => q[i]), tris: sides.flatMap(() => [0, 1, 2, 0, 2, 3]), edges: [], threads: [], holding: [], notes: [] };
}

test('as big as the part is said to be, not as its triangles are: they lie a little inside of a round side', () => {
  const p = block(4, 3, 1), b = structuredClone(p.bounds), at = (y) => solidOf({ ...p, bounds: { ...b, max: [b.max[0], b.max[1] + y, b.max[2]] } }).box.max[1];
  assert.ok(Math.abs(at(0.0046) - b.max[1] - 0.0046) < 1e-9);
  assert.ok(Math.abs(at(0.05) - b.max[1]) < 1e-9);          // (that would be another part)
});
test('every part in fixtures: its holes, its walls, and room for everything', () => {
  assert.ok(PARTS.length > 60, `${PARTS.length} parts`);
  let holes = 0;
  for (const [name, p] of PARTS) {
    const d = layDrawing(solidOf(p), { title: TITLE });
    assert.ok(d && !d.small, `${name}: a page is found`);
    assert.deepEqual(wrongHoles(p, d), [], name);
    assert.deepEqual(unsaidWalls(p, d), [], name);
    assert.deepEqual(givenTwice(d), [], name);
    assert.deepEqual(lyingOver(d), [], name);
    holes += holesInFile(p).length;
  }
  assert.ok(holes > 70, `${holes} holes were looked for`);
});

test('and so with other wishes: the report, the first angle, both units, from the middle, on a small page', () => {
  const some = PARTS.filter(([n], i) => i % 4 === 0 || /^(edges|pockets|fits|screws|chamfer|gauge|tricky|flange|fins)$/.test(n));
  assert.ok(some.length >= 20);
  for (const o of [{ report: true }, { angle: 'first', units: 'both' }, { from: 'middle', units: 'mm', page: 'a3' }, { from: 'corner', page: 'letter' }]) for (const [name, p] of some) {
    const d = layDrawing(solidOf(p), { title: TITLE, ...o }), say = `${name} ${JSON.stringify(o)}`;
    assert.ok(d, say);
    assert.deepEqual([...wrongHoles(p, d), ...unsaidWalls(p, d), ...givenTwice(d), ...lyingOver(d)], [], say);
  }
});

test('what holds the drawing against the part does see what is wrong', () => {
  const p = part('screws'), spoil = (f) => { const d = structuredClone({ ...draw('screws'), sizes: { ...draw('screws').sizes, holes: draw('screws').sizes.holes } }); f(d); return d; }, hole = (d) => d.sizes.items.find((q) => q.of === 'hole');
  assert.match(wrongHoles(p, spoil((d) => { d.sizes.items = d.sizes.items.filter((q) => q !== hole(d)); })).join(), /is said 0 times/);
  assert.match(wrongHoles(p, spoil((d) => { d.sizes.items.push(hole(d)); })).join(), /is said 2 times/);
  assert.match(wrongHoles(p, spoil((d) => { hole(d).lines[0] = hole(d).lines[0].replace('.3543', '.3453'); })).join(), /is said 0 times/);
  assert.match(wrongHoles(p, spoil((d) => { d.sizes.items = d.sizes.items.filter((q) => !(q.kind === 'dist' && q.text === '3.400')); })).join(), /at X NaN by the numbers/);
  assert.match(wrongHoles(p, spoil((d) => { d.sizes.items.find((q) => q.text === '3.400').text = '3.300'; })).join(), /at X 3.3 by the numbers/);
  assert.match(unsaidWalls(part('outline'), (() => { const d = draw('outline'); return { ...d, sizes: { ...d.sizes, items: d.sizes.items.filter((q) => q.text !== '1.400') } }; })()).join(), /the wall at X 1\.4000/);
  assert.match(givenTwice(spoil((d) => { const q = d.sizes.items.find((x) => x.text === '.600'); d.sizes.items.push({ ...q, id: 'more' }); })).join(), /more/);
  assert.match(lyingOver(spoil((d) => { d.items[1].boxes = d.items[0].boxes; })).join(), /lies on/);
});

test('a view: each line once, seen or hidden, and round edges as true arcs', () => {
  const s = solidOf(block(4, 3, 1)), top = viewOf(s, 'top');
  assert.equal(top.lines.length, 4);
  assert.ok(top.lines.every((q) => q.k === 'line' && !q.hidden));
  const iso = viewOf(s, 'iso');
  assert.equal(iso.lines.filter((q) => !q.hidden).length, 9);
  assert.equal(iso.lines.filter((q) => q.hidden).length, 3);
  // a plate with a boss and a bolt circle: six whole circles from above, the holes hidden from the front
  const flange = solidOf(part('flange')), circles = viewOf(flange, 'top').lines;
  assert.deepEqual(circles.map((q) => q.k), Array(6).fill('arc'));
  assert.deepEqual(circles.map((q) => q.r.toFixed(3)).sort(), ['0.133', '0.133', '0.133', '0.133', '1.100', '2.000']);
  const front = viewOf(flange, 'front').lines;
  assert.equal(front.filter((q) => q.hidden).length, 6);
  // what is hidden from the front lies behind it, and from below it is seen
  const far = solidOf(part('sides.under_and_front'));
  assert.ok(viewOf(far, 'top').lines.filter((q) => q.k === 'arc' && Math.abs(q.r - 0.25) < 1e-6).every((q) => q.hidden));
  assert.ok(viewOf(far, 'bottom').lines.filter((q) => q.k === 'arc' && Math.abs(q.r - 0.25) < 1e-6).every((q) => !q.hidden));
});

test('a section: the metal that is cut, and what lies behind it', () => {
  const s = solidOf(part('screws')), v = viewOf(s, 'front', { at: -0.6 }), area = v.pieces.reduce((n, [a, b]) => n + (a[0] * b[1] - b[0] * a[1]) / 2, 0);
  // 4 x 1 less a screw hole right through, a blind one and the small one, each with its counterbore
  const want = 4 - (0.53125 * 0.3125 + 0.332 * 0.6875) - (0.4375 * 0.25 + 0.266 * 0.75) - (15 / 25.4 * 8 / 25.4 + 9 / 25.4 * (0.8 - 8 / 25.4) + 9 / 25.4 * 0.1065 / 2);
  const hatched = hatch(v.pieces, 0.01).reduce((n, [a, b]) => n + Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.01, 0);
  assert.ok(Math.abs(hatched - want) < 0.02, `${hatched} for ${want} (${area})`);
  assert.ok(v.cut.filter((q) => q.k === 'line').length >= 20 && v.lines.every((q) => !q.hidden));
  assert.deepEqual([draw('screws').sizes.section.view, draw('screws').sizes.section.at], ['front', 0.6]);
  assert.equal(draw('screws', { section: false }).blocks.some((b) => b.name === 'section'), false);
  // a hole from the front that ends before the cut leaves no mark in the metal
  const front = draw('sides.under_and_front', { from: 'corner' }), b = front.blocks.find((q) => q.name === 'section'), box = [b.at[0], b.at[1], b.at[0] + b.own[2], b.at[1] + b.own[3]];
  assert.equal(front.prims.filter((q) => q.k === 'line' && q.layer === 'center' && q.a[1] === q.b[1] && q.a[1] > box[1] && q.a[1] < box[3] && q.a[0] > box[0] - 3 && q.b[0] < box[2] + 3).length, 0);
  assert.equal(draw('flange').sizes.section, null, 'holes right through show nothing more when they are cut');
});

test('the words on the sizes', () => {
  assert.deepEqual([0.25, 1, 0.0625, 0.3543, 2.4999999, 0].map((v) => lengthWords(v, 'inch')), ['.250', '1.000', '.0625', '.3543', '2.500', '0']);
  assert.deepEqual([0.25, 1, 10 / 25.4, 0.0625].map((v) => lengthWords(v, 'mm')), ['6.35', '25.4', '10', '1.588']);
  assert.equal(lengthWords(0.5, 'both'), '.500 [12.7]');
  assert.deepEqual([threadWords('1/4-20', 'un'), threadWords('#10-32', 'un'), threadWords('1/2-28', 'un'), threadWords('M6x1', 'metric'), threadWords('1/4-18 NPT', 'npt')], ['1/4-20 UNC', '#10-32 UNF', '1/2-28 UN', 'M6 × 1', '1/4-18 NPT']);
  const lines = (n) => draw(n).sizes.items.filter((q) => q.kind === 'note').map((q) => q.lines.join(' | '));
  assert.ok(lines('screws').includes('2× ⌀.332 THRU | ⌴⌀.5313 ↧.3125'), lines('screws').join('\n'));
  assert.ok(lines('pockets').includes('⌀.201 ↧.350 | 1/4-20 UNC ↧.200'));
  assert.ok(lines('pockets').includes('SLOT .400 WIDE × 1.600 LONG | AT 30°, ↧.300'));
  assert.ok(lines('flange').includes('4× ⌀.266 THRU | EQ SP ON ⌀3.200 B.C.'));
  assert.ok(lines('tricky').includes('⌀6.6 THRU | ⌵⌀12 × 90°'));
  assert.ok(lines('fillet').includes('X 44 × Y 36 | R7 CORNERS ↧9 | FLOOR R1.5'));
  assert.ok(lines('dowel').some((t) => /REAM ↧\.350/.test(t)), lines('dowel').join('\n'));
  assert.ok(lines('vee.five').includes('5× 90° V ↧.125'));
  assert.ok(lines('sides.slant_hole').some((t) => /⌀\.250 .*60° TO THE FACE/.test(t)));
  assert.ok(lines('curves').includes('R.125 ALL ROUND') && lines('curves').includes('4× R.375'));
  assert.ok(lines('chamfer').some((t) => /\.040 × 45°/.test(t)));
  assert.ok(!lines('chamfer').some((t) => / V[, ]/.test(t)), 'chamfers on the edges of a pocket are no V groove');
  assert.ok(lines('sides.vee_block').includes('90° V, 1.2728 WIDE'), lines('sides.vee_block').join('\n'));
  assert.equal(holesOf(solidOf(part('sides.thread_far_side'))).find((h) => h.levels[0].thread && h.levels[0].thread.name === '1/4-20').face, '-Z', 'a thread is said from the side it goes in');
});

/** a turned part: its outline as pieces from [r, z] to [r, z], the metal on the left of each; with c a round one about [r, z] */
function turnedPart(pieces) {
  const N = 48, faces = [], verts = [], tris = [], high = pieces.flatMap((q) => [q.a[1], q.b[1]]), wide = Math.max(...pieces.flatMap((q) => [q.a[0], q.b[0]]));
  for (const { a, b, c } of pieces) {
    const m = c ? 8 : 1, at0 = c && Math.atan2(a[1] - c[1], a[0] - c[0]), r = c && Math.hypot(a[0] - c[0], a[1] - c[1]), at1 = c && Math.atan2(b[1] - c[1], b[0] - c[0]), turn = c && ((at1 - at0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    for (let i = 0; i <= m; i++) { const [x, z] = c ? [c[0] + r * Math.cos(at0 + turn * i / m), c[1] + r * Math.sin(at0 + turn * i / m)] : [a, b][i]; for (let k = 0; k < N; k++) verts.push(x * Math.cos(2 * Math.PI * k / N), x * Math.sin(2 * Math.PI * k / N), z); }
    const own = [];
    for (let i = 0; i < m; i++) for (let k = 0; k < N; k++) { const [p, q] = [i * N + k, i * N + (k + 1) % N]; if ((i ? 1 : a[0]) > 1e-9) own.push(p, q, q + N); if ((i < m - 1 ? 1 : b[0]) > 1e-9) own.push(p, q + N, p + N); }
    tris.push(...own);
    const wall = !c && Math.abs(a[0] - b[0]) < 1e-9;
    faces.push({ type: wall ? 'CYLINDER' : !c ? 'PLANE' : c[0] < 1e-9 ? 'SPHERE' : 'TORUS', v: (m + 1) * N, t: own.length / 3, ...(wall ? { radius: a[0], axis: [0, 0, 0, 0, 0, 1], hole: b[1] < a[1] } : {}) });
  }
  return { units: 'inch', bounds: { min: [-wide, -wide, Math.min(...high)], max: [wide, wide, Math.max(...high)] }, setups: [{ name: 'top', face: '+Z', origin: 'model' }], faces, verts, tris, edges: [], threads: [], holding: [], notes: [] };
}
test('an edge that sags is as long, seen from its end, as it reaches', () => {
  // a block whose underside is a trough: from the right its front and back walls go down to the lowest place, and there both lines ended too high, so the lowest curve hung free
  const N = 12, low = (x) => -1 - 0.4 * Math.sin(Math.PI * x / 2), at = Array.from({ length: N + 1 }, (_v, i) => 2 * i / N), faces = [], verts = [], tris = [];
  const add = (type, pts, t) => { verts.push(...pts.flat()); tris.push(...t); faces.push({ type, v: pts.length, t: t.length / 3 }); }, fan = (n) => Array.from({ length: n - 2 }, (_v, i) => [0, i + 1, i + 2]).flat();
  const strip = (turn) => at.slice(1).flatMap((_v, i) => { const [p, q, r, s] = [2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]; return turn ? [p, r, q, p, s, r] : [p, q, r, p, r, s]; });
  add('PLANE', [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0]], fan(4));
  for (const y of [0, 1]) add('PLANE', at.flatMap((x) => [[x, y, 0], [x, y, low(x)]]), strip(!!y));
  for (const x of [0, 2]) add('PLANE', x ? [[2, 0, 0], [2, 0, -1], [2, 1, -1], [2, 1, 0]] : [[0, 0, 0], [0, 1, 0], [0, 1, -1], [0, 0, -1]], fan(4));
  add('BSPLINE', at.flatMap((x) => [[x, 0, low(x)], [x, 1, low(x)]]), strip(true));
  const s = solidOf({ units: 'inch', bounds: { min: [0, 0, -1.4], max: [2, 1, 0] }, setups: [{ name: 'top', face: '+Z', origin: 'model' }], faces, verts, tris, edges: [], threads: [], holding: [], notes: [] }), { lines } = viewOf(s, 'right');
  for (const y of [0, 1]) { const up = lines.filter((q) => q.k === 'line' && Math.abs(q.a[0] - y) < 1e-3 && Math.abs(q.b[0] - y) < 1e-3).flatMap((q) => [q.a[1], q.b[1]]); assert.ok(Math.min(...up) < -1.38, `at ${y} down to ${Math.min(...up)}`); }
});
test('faces that are meshed each for itself: where one runs into the other there is no line', () => {
  // a round block whose top edge is rounded; the ring has other points than the wall and the top (a rounded edge was full of bits of lines)
  const p = turnedPart([{ a: [1, -1], b: [1, -0.2] }, { a: [1, -0.2], b: [0.8, 0], c: [0.8, -0.2] }, { a: [0.8, 0], b: [0, 0] }, { a: [0, -1], b: [1, -1] }]), n = p.faces[0].v, ring = p.faces[1], w = Math.PI / 96;
  for (let i = n; i < n + ring.v; i++) { const [x, y] = [p.verts[3 * i], p.verts[3 * i + 1]]; p.verts[3 * i] = x * Math.cos(w) - y * Math.sin(w); p.verts[3 * i + 1] = x * Math.sin(w) + y * Math.cos(w); }
  const s = solidOf(p), lone = s.edges.filter((e) => e.faces.length === 1);
  assert.ok(lone.length >= 4 && lone.every((e) => e.smooth), lone.map((e) => `${e.faces} ${e.smooth}`).join());
  assert.ok(s.edges.some((e) => !e.smooth), 'its sharp lower edge stays');
});
test('what ends in the part is not said to go through it, and a hollow has its sizes', () => {
  const lines = (...p) => { const d = layDrawing(solidOf(turnedPart(p)), { title: TITLE }); return d.sizes.items.filter((q) => q.kind === 'note').map((q) => `${q.view} ${q.lines.join(' | ')}`); }, line = (...p) => p.slice(1).map((b, i) => ({ a: p[i], b }));
  // a bore with a counterbore at both ends: the one from the far side was called THRU, and a shop would have bored the part through with it
  const valve = lines(...line([1.5, -2], [1.5, 0], [0.5, 0], [0.5, -0.5], [0.375, -0.5], [0.375, -1.5], [0.5, -1.5], [0.5, -2], [1.5, -2]));
  assert.ok(valve.includes('top ⌀.750 THRU | ⌴⌀1.000 ↧.500') && valve.includes('bottom ⌀1.000 ↧.500'), valve.join('\n'));
  // a groove for an O-ring with a round bottom: it has no flat floor
  const groove = lines(...line([1.5, -0.75], [1.5, 0], [1.025, 0], [1.025, -0.015]), { a: [1.025, -0.015], b: [0.775, -0.015], c: [0.9, -0.015] }, ...line([0.775, -0.015], [0.775, 0], [0, 0]), ...line([0, -0.75], [1.5, -0.75]));
  assert.ok(groove.includes('top GROOVE ⌀2.050 TO ⌀1.550 | .250 WIDE ↧.140 | FLOOR R.125') && groove.filter((t) => /GROOVE|1\.550/.test(t)).length === 1 && !groove.some((t) => /THRU/.test(t)), groove.join('\n'));
  // like the inside of a ball: 2.7 wide and 0.35 deep
  const r = (1.35 ** 2 + 0.35 ** 2) / 0.7, dish = lines(...line([1.75, -0.6], [1.75, 0], [1.35, 0]), { a: [1.35, 0], b: [0, -0.35], c: [0, r - 0.35] }, ...line([0, -0.6], [1.75, -0.6]));
  assert.ok(dish.includes(`top ⌀2.700 ↧.350 | SPHERICAL R${lengthWords(r, 'inch')}`), dish.join('\n'));
});

test('a slot that opens to the side has its width, and a hole gets a table when there are many', () => {
  const d = draw('fins'), wide = d.sizes.items.find((q) => q.text === '5× .250');
  assert.equal(wide.also.length, 4);
  const many = draw('edges'), [t] = many.sizes.tables;
  assert.deepEqual(t.rows.map((r) => r.tag), ['A1', 'B1', 'B2', 'B3', 'C1', 'C2', 'P1', 'P2', 'P3a', 'P3b']);
  assert.ok(many.blocks.some((b) => /^table/.test(b.name)));
});

test('third and first angle: the view from above over the front, or under it', () => {
  const at = (d, n) => d.blocks.find((b) => b.name === n).at, third = draw('screws'), first = draw('screws', { angle: 'first' });
  assert.ok(at(third, 'top')[1] > at(third, 'front')[1] && at(third, 'top')[0] === at(third, 'front')[0]);
  assert.ok(at(third, 'right')[0] > at(third, 'front')[0] && at(third, 'right')[1] === at(third, 'front')[1]);
  assert.ok(at(first, 'top')[1] < at(first, 'front')[1]);
  assert.ok(at(first, 'left')[0] > at(first, 'front')[0], 'the view from the left stands on the right');
});

test('the page: as small as it can be read on, inches on letter and millimetres on A4, and the same every time', () => {
  assert.equal(draw('screws').page.name, 'Letter');
  assert.equal(draw('fillet').page.name, 'A4');
  assert.equal(draw('screws', { units: 'mm' }).page.name, 'A4');
  const big = layDrawing(solidOf(block(60, 40, 2)), {});
  assert.ok(big.scale <= 1 / 8 && !big.small);
  assert.equal(draw('screws', { page: 'd' }).page.w, PAGES.d.w);
  assert.equal(draw('screws', { scale: 0.5 }).scale, 0.5);
  assert.equal(draw('screws', { page: 'letter', scale: 10 }), null, 'what does not fit is not drawn over the edge');
  assert.equal(svgOf(draw('pockets')), svgOf(layDrawing(solidOf(structuredClone(part('pockets'))), { title: TITLE })));
});

test('sizes moved, left out and added, and a note', () => {
  const plain = draw('screws'), id = plain.sizes.items.find((q) => q.text === '3.400').id, note = plain.sizes.items.find((q) => q.of === 'hole').id, box = (d, i) => d.items.find((q) => q.id === i).boxes[0];
  const moved = draw('screws', { moved: { [id]: [5, 12], [note]: [20, -4] } });
  assert.deepEqual(box(moved, id).map((v, i) => +(v - box(plain, id)[i]).toFixed(6)), [5, 12, 5, 12]);
  assert.deepEqual(box(moved, note).map((v, i) => +(v - box(plain, note)[i]).toFixed(6)), [20, -4, 20, -4]);
  // the lines come along: they still begin at the part, and the note's arrow still points at its hole
  const line = (d, i, k) => d.items.find((q) => q.id === i).prims[k];
  assert.deepEqual(line(moved, id, 0).a, line(plain, id, 0).a);
  assert.ok(Math.abs(line(moved, id, 0).b[1] - line(plain, id, 0).b[1] - 12) < 1e-9);
  assert.deepEqual(line(moved, note, 2).pts[0], line(plain, note, 2).pts[0]);
  const out = draw('screws', { out: [id] });
  assert.equal(out.items.some((q) => q.id === id), false);
  assert.ok(out.sizes.all.some((q) => q.id === id), 'it can be brought back');
  const more = draw('screws', { added: [{ id: 'added 1', kind: 'dist', view: 'top', axis: 0, a: 0.6, b: 3.4, oa: [1.4, 1.4], ob: [1.4, 1.4] }], notes: [{ id: 'note 1', text: 'Deburr\nall over' }, { id: 'note 2', text: 'Here', at: [30, 60] }] });
  assert.ok(textsOf(more).includes('2.800') && textsOf(more).includes('all over'));
  assert.deepEqual(more.items.find((q) => q.id === 'note 2').boxes[0].slice(0, 1), [30]);
  assert.deepEqual(lyingOver({ ...more, items: more.items.filter((q) => q.id !== 'note 2') }), []);
});

test('a size between two edges that were picked on the paper', () => {
  const s = solidOf(part('screws')), d = draw('screws'), top = d.blocks.find((b) => b.name === 'top'), on = (x, y) => [top.at[0] + x * 25.4 * d.scale, top.at[1] + y * 25.4 * d.scale], pick = (x, y) => pickAt(s, d, on(x, y));
  const [left, right, front, a, b] = [pick(0, 1), pick(4.02, 1), pick(1.2, 0), pick(0.6 + 0.53125 / 2, 0.6), pick(3.4, 1.4 + 0.53125 / 2)];
  assert.deepEqual([left.view, left.edge.k, a.edge.k], ['top', 'line', 'arc']);
  assert.equal(pick(1.3, 1), null, 'nothing is there');
  const size = (p, q, o) => sizeBetween(p, q, o).size;
  assert.deepEqual([size(left, a).axis, size(left, a).a, +size(left, a).b.toFixed(4)], [0, 0, 0.6]);
  assert.deepEqual([size(a, b).axis, +(size(a, b).b - size(a, b).a).toFixed(4)], [0, 2.8]);
  assert.deepEqual([size(front, a).axis, +size(front, a).b.toFixed(4)], [1, 0.6]);
  assert.equal(size(left, left).axis, 1, 'one edge twice is its length');
  assert.deepEqual([size(a, a).kind, size(a, a).full, +size(a, a).r.toFixed(4)], ['note', true, 0.2656]);
  assert.match(sizeBetween(left, right, { items: d.sizes.items }).why, /already/);
  assert.match(sizeBetween(left, front).why, /same way/);
  assert.match(sizeBetween(left, pickAt(s, d, [d.blocks.find((q) => q.name === 'front').at[0], d.blocks.find((q) => q.name === 'front').at[1] + 10])).why, /same view/);
  // from the back everything is the other way round, and the part's own places stay
  const back = solidOf(part('sides.thread_far_side')), e = layDrawing(back, {}), v = e.blocks.find((q) => q.name === 'back'), p = pickAt(back, e, [v.at[0], v.at[1] + 5]), q = pickAt(back, e, [v.at[0] + v.own[2], v.at[1] + 5]);
  assert.deepEqual([size(p, q).a, size(p, q).b], [0, 3]);
});

test('the files: a picture at its true size, and a DXF that a CAD program can take apart', () => {
  const d = draw('screws', { notes: [{ id: 'note 1', text: 'A <b> & "c"' }] }), svg = svgOf(d);
  assert.match(svg, /^<svg [^>]*width="279.4mm" height="215.9mm" viewBox="0 0 279.4 215.9">/);
  assert.ok(svg.includes('A &lt;b&gt; &amp; &quot;c&quot;') && !/NaN|undefined|Infinity/.test(svg));
  assert.match(pageHtml(d, 'x'), /@page \{ size: 279\.4mm 215\.9mm; margin: 0; \}/);
  for (const [name, o] of [['screws', {}], ['fillet', { scale: 0.5 }]]) {
    const e = draw(name, o), rows = dxfOfDrawing(e).split('\n'), all = [], mm = e.units === 'mm', layers = new Set();
    assert.equal(rows.length % 2, 1);
    for (let i = 0; i + 1 < rows.length; i += 2) { assert.match(rows[i], /^\d+$/); if (rows[i] === '0') all.push({ type: rows[i + 1] }); else if (all.length) (all.at(-1)[rows[i]] ??= rows[i + 1]); }
    const from = all.findIndex((q) => q.type === 'SECTION' && q[2] === 'ENTITIES'), drawn = all.slice(from + 1).filter((q) => q[8]), known = new Set(all.filter((q) => q.type === 'LAYER').map((q) => q[2]));
    for (const q of drawn) { layers.add(q[8]); assert.ok(known.has(q[8]), q[8]); }
    for (const l of ['VISIBLE', 'HIDDEN', 'DIM', 'TEXT', 'HATCH', 'FRAME']) assert.ok(layers.has(l), l);
    assert.equal(layers.has('CENTER'), holesInFile(part(name)).length > 0, 'a middle line for what is round, and none where nothing is');
    assert.deepEqual([...new Set(drawn.map((q) => q.type))].sort(), ['ARC', 'CIRCLE', 'LINE', 'SOLID', 'TEXT'].filter((t) => drawn.some((q) => q.type === t)));
    // the views are at true size in it: the length of the part, and its holes
    const long = drawn.filter((q) => q.type === 'LINE' && q[8] === 'VISIBLE').map((q) => Math.hypot(q[11] - q[10], q[21] - q[20]));
    assert.ok(long.some((v) => Math.abs(v - (mm ? 100 : 4)) < 1e-4));
    if (!mm) assert.ok(drawn.some((q) => q.type === 'CIRCLE' && Math.abs(q[40] - 0.166) < 1e-5));
    assert.ok(rows.some((t) => /%%c/.test(t)) || mm);
  }
});

test('the measuring report: every size has a number, and what the probe has measured stands at its own', () => {
  const p = part('screws'), d = draw('screws', { report: true }), empty = reportLines(d);
  assert.deepEqual([...new Set(empty.map((q) => q.no))], d.list.map((q) => q.no));
  assert.ok(d.list.every((q, i) => q.no === i + 1) && d.list.length === d.sizes.items.length);
  assert.ok(empty.every((q) => q.got === null));
  for (const q of d.list) assert.ok(textsOf(d).includes(String(q.no)), `number ${q.no} stands on the drawing`);
  // one hole measured a little too big and beside its place, and the length
  const got = [{ kind: 'round', want: 0.332, got: 0.3335, at: [3.4, 1.4], moved: [0.002, -0.001], axis: 0 }, { kind: 'width', want: 4, got: 4.011, at: [2, 1], axis: 0 }, { kind: 'round', want: 0.4, got: 0.4, at: [1, 1], moved: [0, 0], axis: 0 }];
  const full = reportLines(d, got).filter((q) => q.got !== null).map((q) => [q.words, +q.got.toFixed(4)]);
  assert.deepEqual(full, [['4.000', 4.011], ['⌀.332 THRU', 0.3335], ['3.400', 3.402], ['1.400', 1.399]]);
  const html = reportHtml(d, reportLines(d, got), { name: 'A & B', within: 0.005 });
  assert.match(html, /A &amp; B/);
  assert.equal((html.match(/NOT GOOD/g) || []).length, 1);
  assert.match(html, /<td class="got"><\/td>/, 'the rest stays empty, to be written in');
  // every hole of the part has a line of its own for its size
  for (const name of ['screws', 'edges', 'fits', 'gauge']) { const e = draw(name, { report: true }), n = reportLines(e).filter((q) => q.what === 'Hole' && q.want).length; assert.equal(n, holesOnDrawing(e).length, name); }
  assert.ok(p.faces.length);
});

test('small things of the layout', () => {
  assert.deepEqual(spread([{ at: 0, size: 2 }, { at: 0.5, size: 2 }, { at: 9, size: 2 }]).map((v) => +v.toFixed(3)), [-0.75, 1.25, 9]);
  assert.equal(crosses([0, 0], [10, 10], [4, 4, 6, 6]), true);
  assert.equal(crosses([0, 0], [10, 0], [4, 4, 6, 6]), false);
  assert.ok(textWidth('.250') > textWidth('.25'));
  // a part whose first setup looks at it from the front is drawn as that setup has it
  const p = { ...structuredClone(part('screws')), setups: [{ name: 'a', face: '-Y', origin: 'corner' }] }, s = solidOf(p);
  assert.deepEqual(s.box.max.map((v, a) => +(v - s.box.min[a]).toFixed(6)), [4, 1, 2]);
  assert.deepEqual(wrongHoles(p, layDrawing(s, {})), []);
  assert.ok(sizesOf(s).holes.every((h) => h.axis === 1));
  assert.ok(fs.existsSync(new URL('../../../page/drawing/next_drawing.css', import.meta.url)));
});

test('the outline that is kept with an example lies in its block', () => {
  for (const f of programs().filter((n) => n.endsWith('.cad.json'))) {
    const d = JSON.parse(fs.readFileSync(fileNamed(f), 'utf8')), z = (d.stock_bbox || {}).z;
    if (!z || !(d.edges || []).length) continue;
    for (const e of d.edges) for (const v of [e[2], e[5]]) assert.ok(v >= z[0] - 1e-3 && v <= z[1] + 1e-3, `${f}: an edge at Z ${v}, the block from ${z[0]} to ${z[1]}`);
  }
});

const kept = (name) => { const [f, k] = name.split('.'), all = JSON.parse(fs.readFileSync(fileNamed(`part_${f}.json`), 'utf8')); return solidOf(k ? all[k] : all); }, notesOf = (s) => sizesOf(s).items.filter((q) => q.kind === 'note').map((q) => q.lines.join(' / '));
test('a cone, a hole that gets narrower and a round-bottomed groove have their sizes, and no chamfer is as big as a part', () => {
  const s = kept('cone_and_groove'), notes = notesOf(s);
  for (const n of ['⌀2.000 TO ⌀.500, .750 HIGH', '⌀.600 TO ⌀.400, .500 DEEP', 'GROOVE ⌀1.650 TO ⌀1.150, ↧.125 / R.125 BOTTOM']) assert.ok(notes.includes(n), `${n}: ${notes.join(' | ')}`);
  assert.ok(!notes.some((n) => /×/.test(n)), notes.join(' | '));
  // the sides of the cone are seen from in front, all of them, and in the view at an angle
  const steep = viewOf(s, 'front').lines.map((q) => ({ hidden: q.hidden, pts: q.k === 'line' ? [q.a, q.b] : q.pts || [] })).filter((q) => q.pts.length && q.pts.some((p) => p[1] > -0.6) && Math.abs(q.pts[0][0] - q.pts.at(-1)[0]) > 0.02 && Math.abs(q.pts[0][1] - q.pts.at(-1)[1]) > 0.02);
  assert.deepEqual([...new Set(steep.map((q) => q.hidden))], [false]);
  assert.ok(Math.abs(steep.reduce((n, q) => n + Math.abs(q.pts[0][1] - q.pts.at(-1)[1]), 0) - 1.5) < 0.03);
});
test('an opening that ends in a bore is as deep as its floor, or goes through one wall; neither goes through the part', () => {
  const notes = notesOf(kept('bore_and_openings'));
  assert.ok(notes.includes('4× R.100 ↧1.500'), notes.join(' | '));
  assert.ok(notes.includes('2× FULL R THRU ONE WALL'), notes.join(' | '));
});
test('the sides of a cone with a coarse skin are not taken for hidden', () => {
  assert.deepEqual(viewOf(kept('cone_mm'), 'front').lines.filter((q) => q.hidden), []);
  assert.deepEqual(notesOf(kept('cone_mm')), ['⌀60 TO ⌀10, 25 HIGH']);
});

test('leaders, sizes, names and the marks of the section keep clear of each other: next to nothing meets on any drawing', () => {
  let all = 0;
  const look = (name, p) => { const m = meetings(layDrawing(solidOf(p), { title: TITLE })); all += m.length; assert.ok(m.length <= 4, `${name}: ${m.map((q) => `${q.kind}: ${q.of} | ${q.on}`).join('; ')}`); return m; };
  for (const [name, p] of PARTS) look(name, p);
  assert.ok(all <= 7, `${all} in all`);          // (it was 81)
  // and with the sizes numbered
  for (const name of ['screws', 'engrave', 'gauge', 'pockets', 'fits']) assert.ok(meetings(layDrawing(solidOf(part(name)), { title: TITLE, report: true })).length <= 4, name);
});
// (the examples as they were built, and real parts, where this computer has them)
const EYES = `${os.homedir()}/.cache/eyes/stage.json`, REAL = `${os.homedir()}/.cache/steps/real`, read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
test('the same for the examples, and for forty real parts', { skip: !(fs.existsSync(EYES) && fs.existsSync(REAL)) && 'they are not on this computer' }, () => {
  const sum = (list) => list.map(([name, p]) => [name, meetings(layDrawing(solidOf(p), { title: TITLE })).length]).filter(([, n]) => n);
  const own = sum(read(EYES).programs.filter((p) => fs.existsSync(p.part)).map((p) => [p.name, read(p.part)])), real = sum(fs.readdirSync(REAL).sort().filter((_n, i) => i % 3 === 0).slice(0, 40).map((n) => [n, read(`${REAL}/${n}/job.json`)[0].part]));
  assert.ok(own.reduce((s, [, n]) => s + n, 0) <= 4 && real.reduce((s, [, n]) => s + n, 0) <= 4, `${own} | ${real}`);          // (they were 168 and 190)
});
test('the check does see what meets', () => {
  const d = draw('screws'), kinds = (more) => new Set(meetings({ ...d, prims: [...d.prims, ...(more.prims || [])], items: [...d.items, ...(more.items || [])] }).map((q) => q.kind)), text = d.items.find((q) => q.note).boxes[0], at = [text[0] + 3, (text[1] + text[3]) / 2], leader = (a, b) => ({ id: 'mine', view: 'top', note: true, boxes: [], prims: [{ k: 'line', a, b, layer: 'dim' }] });
  assert.equal(kinds({}).size, 0);
  assert.ok(kinds({ items: [leader([at[0], at[1] - 20], [at[0], at[1] + 20])] }).has('line'));
  assert.ok(kinds({ prims: [{ k: 'text', at: [at[0], at[1] - 1], text: 'OVER IT', cap: 2.5, turn: 0, anchor: 'start', layer: 'text' }] }).has('words'));
  const old = d.items.find((q) => q.note), [a, b] = [old.prims[0].a, old.prims[0].b], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  assert.ok(kinds({ items: [leader([m[0], m[1] - 6], [m[0], m[1] + 6])] }).has('cross'));
  assert.ok(kinds({ items: [leader(a, b)] }).has('along'));
  const hole = d.prims.find((p) => p.k === 'arc' && p.layer === 'visible' && p.a1 - p.a0 > 6.2);
  assert.ok(kinds({ items: [leader([hole.c[0] - 9, hole.c[1] - 9], [hole.c[0] + 9, hole.c[1] + 9])] }).has('hole'));
});
test('engraved texts of one height are said once, and stand in the picture at an angle as well', () => {
  const d = draw('engrave'), marks = d.sizes.items.filter((q) => q.of === 'mark'), iso = d.blocks.find((b) => b.name === 'iso'), inIso = (p) => p[0] > iso.at[0] - 0.1 && p[0] < iso.at[0] + iso.own[2] + 0.1 && p[1] > iso.at[1] - 0.1 && p[1] < iso.at[1] + iso.own[3] + 0.1;
  assert.ok(marks.some((q) => /LINES AS DRAWN$/.test(q.lines[0]) && /SEE THE PROGRAM$/.test(q.lines[1])));
  assert.ok(d.prims.filter((p) => p.layer === 'mark' && p.k === 'line' && inIso(p.a) && inIso(p.b)).length > 50);
  // three alike in a word
  const p = structuredClone(part('engrave')), one = p.engravings.find((e) => e.kind === 'text');
  p.engravings = [one, one, one];
  const n = sizesOf(solidOf(p)).items.filter((q) => q.of === 'mark');
  assert.deepEqual([n.length, n[0].lines[0], n[0].words.length], [1, 'ENGRAVE 3 TEXTS AS DRAWN', 3]);
});
test('a T-slot and a dovetail are said as what they are, and so is where they lie', () => {
  const all = read(new URL('../../test-data/parts/part_undercut.json', import.meta.url)), lines = (name) => { const d = layDrawing(solidOf(all[name].part || all[name]), {}); return [...d.sizes.items.filter((q) => q.kind === 'note').map((q) => q.lines.join(' / ')), ...d.sizes.items.filter((q) => q.kind === 'dist' && !q.all).map((q) => q.text)]; };
  assert.deepEqual(lines('t14'), ['2× T-SLOT .281 WIDE ↧.540 / HEAD .570 WIDE × .240 HIGH', '.800', '2.200']);
  assert.deepEqual(lines('d60'), ['60° DOVETAIL ↧.250 / .5113 WIDE AT ITS MOUTH, .800 AT ITS FLOOR', '1.250']);
  assert.deepEqual(lines('d45'), ['45° DOVETAIL ↧.200 / .600 WIDE AT ITS MOUTH, 1.000 AT ITS FLOOR', '1.250']);
});
test('a key seat in a shaft is as deep as it is measured, from the top of the round; one in a bore has its width and how far it goes', () => {
  const s = kept('key_seats.shaft'), b = kept('key_seats.bore'), texts = (x) => sizesOf(x).items.map((q) => q.text || q.lines.join(' / '));
  assert.ok(texts(s).includes('2× FULL R ↧.140') && texts(s).includes('.250') && texts(s).includes('1.500'), texts(s).join(' | '));
  for (const t of ['⌀1.500 THRU', '.375', '1.000']) assert.ok(texts(b).includes(t), texts(b).join(' | '));
});
test('a dovetail over a hole: where it lies stands beside it, though the hole has that size in the view from behind', () => {
  const d = layDrawing(kept('dovetail_hole'), {}), at = d.sizes.items.filter((q) => q.view === 'front' && q.kind === 'dist' && q.axis === 0);
  assert.deepEqual(at.map((q) => q.text), ['(1.500)']);
  assert.ok(d.sizes.items.some((q) => q.view === 'back' && q.text === '1.500'));
  assert.deepEqual([givenTwice(d), meetings(d)], [[], []]);
});
test('a cross with four slanted arms: how wide they are and where they end is said, few numbers for many flanks', () => {
  const s = sizesOf(kept('cross_arms')), top = s.items.filter((q) => q.view === 'top' && q.kind === 'dist').map((q) => q.text);
  // (where an arm meets the middle: at the corner without its R4, not where that round begins)
  for (const t of ['27.373', '84.794', '107.421']) assert.equal(top.filter((x) => x === t).length, 2, `${t}: ${top}`);
  assert.deepEqual(s.open, []);
  // the circle its motors lie on stops before the letters of the section and of the table
  assert.deepEqual(meetings(layDrawing(kept('cross_arms'), {})), []);
});
test('teeth all round: their gaps in a word with the circle they lie on, and no number for each flank', () => {
  const s = kept('teeth'), all = sizesOf(s), notes = all.items.filter((q) => q.kind === 'note').map((q) => q.lines.join(' / '));
  assert.ok(notes.some((n) => /^20× R[\d.]+ \/ EQ SP ON ⌀[\d.]+ B\.C\.$/.test(n)), notes.join(' | '));
  assert.equal(all.items.some((q) => q.kind === 'row'), false);
  assert.match(all.open.join(), /as in the 3D model/);
  assert.deepEqual(meetings(layDrawing(s, {})), []);
});
test('a corner of an opening is no V groove: its places are given', () => {
  const p = structuredClone(part('outline')), words = sizesOf(solidOf(p)).items.flatMap((q) => q.lines || []);
  assert.ok(!words.some((t) => /° V/.test(t)));
  for (const [name, q] of PARTS) for (const i of sizesOf(solidOf(q)).items) if (i.view === 'top' && i.lines) assert.ok(!/° V /.test(i.lines[0]), `${name}: ${i.lines[0]}`);
});
/** a plate w x h x t whose outline is made of n arcs that run into each other: the places and tangents of an ellipse, two arcs between each pair */
function egg(w, h, t, n) {
  const at = (i) => { const a = 2 * Math.PI * i / n; return { p: [w / 2 + w / 2 * Math.cos(a), h / 2 + h / 2 * Math.sin(a)], d: Math.atan2(h * Math.cos(a), -w * Math.sin(a)) }; }, faces = [], verts = [], tris = [], ring = [];
  for (let i = 0; i < n; i++) {
    // (an arc from here along this direction, and one that ends in the next direction, that meet where both agree)
    const [q, r] = [at(i), at(i + 1)], turn = (v) => ((v + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, chord = Math.atan2(r.p[1] - q.p[1], r.p[0] - q.p[0]), L = Math.hypot(r.p[0] - q.p[0], r.p[1] - q.p[1]), a = turn(chord - q.d), b = turn(r.d - chord);
    // both ends turn by 2 g and 2 (a + b - g)... with equal tangent lengths e: L = e cos a + e cos b + 2 e, by the two middle lines
    const m = 2 * (Math.cos(a) * 1 + Math.cos(b) * 1), A = 2 - 2 * Math.cos(a + b), B = 2 * L * (Math.cos(a) + Math.cos(b)), e = A < 1e-12 ? L * L / B : (-B + Math.sqrt(B * B + 4 * A * L * L)) / (2 * A);
    assert.ok(m > 0);
    const c1 = [q.p[0] + e * Math.cos(q.d), q.p[1] + e * Math.sin(q.d)], c2 = [r.p[0] - e * Math.cos(r.d), r.p[1] - e * Math.sin(r.d)], mid = [(c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2], way = Math.atan2(c2[1] - c1[1], c2[0] - c1[0]);
    for (const [s, d0, d1] of [[q.p, q.d, way], [mid, way, r.d]]) { const g = turn(d1 - d0), R = e / Math.tan(g / 2), c = [s[0] - R * Math.sin(d0), s[1] + R * Math.cos(d0)], k = 4, pts = Array.from({ length: k + 1 }, (_v, j) => { const x = d0 - Math.PI / 2 + g * j / k; return [c[0] + R * Math.cos(x), c[1] + R * Math.sin(x)]; }); ring.push(...pts.slice(0, -1)); verts.push(...pts.flatMap((p) => [...p, -t, ...p, 0])); for (let j = 0; j < k; j++) tris.push(2 * j, 2 * j + 2, 2 * j + 3, 2 * j, 2 * j + 3, 2 * j + 1); faces.push({ type: 'CYLINDER', v: 2 * k + 2, t: 2 * k, axis: [...c, 0, 0, 0, 1], radius: R, hole: false }); }
  }
  for (const [z, flip] of [[0, false], [-t, true]]) { const m = ring.length; verts.push(...ring.flatMap((p) => [...p, z])); for (let i = 1; i + 1 < m; i++) tris.push(0, ...(flip ? [i + 1, i] : [i, i + 1])); faces.push({ type: 'PLANE', v: m, t: m - 2 }); }
  return { units: 'inch', bounds: { min: [0, 0, -t], max: [w, h, 0] }, setups: [{ name: 'top', face: '+Z', origin: 'model' }], faces, verts, tris, edges: [], threads: [], holding: [], notes: [] };
}
/** a plate of these square fields side by side, each with an opening right through it: [a ring as egg() makes one, turned by a quarter or not] */
function windows(field, t, eggs) {
  const faces = [], verts = [], tris = [], flat = { verts: [], tris: [] }, M = 8;
  eggs.forEach(([w, h, n, turned], k) => {
    const e = egg(w, h, t, n), move = ([x, y]) => { const [u, v] = [x - w / 2, y - h / 2], [a, b] = turned ? [-v, u] : [u, v]; return [a + field * (k + 0.5), b + field / 2]; }, ring = [];
    let v0 = 0, t0 = 0;
    for (const f of e.faces) {
      const own = e.verts.slice(3 * v0, 3 * (v0 + f.v)), tri = e.tris.slice(3 * t0, 3 * (t0 + f.t));
      v0 += f.v; t0 += f.t;
      if (f.type !== 'CYLINDER') continue;
      for (let i = 0; i < own.length; i += 3) { const p = move([own[i], own[i + 1]]); verts.push(...p, own[i + 2]); if (own[i + 2] === 0 && i + 6 < own.length) ring.push(p); }
      for (let i = 0; i < tri.length; i += 3) tris.push(tri[i], tri[i + 2], tri[i + 1]);
      faces.push({ ...f, axis: [...move(f.axis), 0, 0, 0, 1], hole: true });
    }
    // the flat between the opening and the edge of its field: both ways round at once
    const c = [field * (k + 0.5), field / 2], side = Array.from({ length: 4 * M }, (_v, i) => { const s = Math.floor(i / M), x = field * (i % M / M - 0.5), q = field / 2; return [[c[0] + q, c[1] + x], [c[0] - x, c[1] + q], [c[0] - q, c[1] - x], [c[0] + x, c[1] - q]][s]; }), way = (p) => (Math.atan2(p[1] - c[1], p[0] - c[0]) + Math.PI / 4 + 4 * Math.PI) % (2 * Math.PI), sorted = [...ring].sort((p, q) => way(p) - way(q)), b0 = flat.verts.length, all = [...sorted, ...side];
    flat.verts.push(...all);
    for (let i = 0, j = 0; i < sorted.length || j < side.length;) { const I = b0 + i % sorted.length, J = b0 + sorted.length + j % side.length; if (j >= side.length || (i < sorted.length && way(sorted[i]) <= way(side[j]))) { flat.tris.push([I, J, b0 + (i + 1) % sorted.length]); i += 1; } else { flat.tris.push([I, J, b0 + sorted.length + (j + 1) % side.length]); j += 1; } }
  });
  for (const [z, turn] of [[0, 0], [-t, 1]]) { verts.push(...flat.verts.flatMap((p) => [...p, z])); for (const [a, b, c] of flat.tris) tris.push(a, ...(turn ? [c, b] : [b, c])); faces.push({ type: 'PLANE', v: flat.verts.length, t: flat.tris.length }); }
  // the four sides, over all the points at their edge
  const W = field * eggs.length, q = Array.from({ length: M * eggs.length + 1 }, (_v, i) => i * field / M), up = q.slice(0, M + 1);
  for (const line of [q.map((x) => [x, 0]), up.map((y) => [W, y]), [...q].reverse().map((x) => [x, field]), [...up].reverse().map((y) => [0, y])]) { verts.push(...line.flatMap((p) => [...p, -t, ...p, 0])); for (let j = 0; j + 1 < line.length; j++) tris.push(2 * j, 2 * j + 2, 2 * j + 3, 2 * j, 2 * j + 3, 2 * j + 1); faces.push({ type: 'PLANE', v: 2 * line.length, t: 2 * line.length - 2 }); }
  return { units: 'inch', bounds: { min: [0, 0, -t], max: [W, field, 0] }, setups: [{ name: 'top', face: '+Z', origin: 'model' }], faces, verts, tris, edges: [], threads: [], holding: [], notes: [] };
}
test('smooth openings: two alike in one note, one that is turned has its own, for its sizes over all are others', () => {
  const said = (...eggs) => sizesOf(solidOf(windows(3, 0.5, eggs))).items.filter((q) => q.kind === 'note').map((q) => q.lines.join(' / ')).sort();
  assert.deepEqual(said([2, 1, 16], [2, 1, 16]), ['2× SMOOTH OPENING, AS IN THE FILE, THRU / X 2.000 × Y 1.000 OVER ALL']);
  assert.deepEqual(said([2, 1, 16], [2, 1, 16, true]), ['SMOOTH OPENING, AS IN THE FILE, THRU / X 1.000 × Y 2.000 OVER ALL', 'SMOOTH OPENING, AS IN THE FILE, THRU / X 2.000 × Y 1.000 OVER ALL']);
});
test('an outline of many small arcs is said once, with its sizes over all', () => {
  const d = layDrawing(solidOf(egg(6, 4, 0.5, 24)), {}), notes = d.sizes.items.filter((q) => q.kind === 'note');
  assert.deepEqual(notes.map((q) => q.lines), [['SMOOTH OUTLINE, AS IN THE FILE']]);
  assert.ok(notes[0].arcs >= 40, `${notes[0].arcs}`);          // (of 48; those with one middle count as one)
  assert.deepEqual(d.sizes.items.filter((q) => q.kind === 'dist').map((q) => q.text).sort(), ['.500', '4.000', '6.000']);
  assert.equal(meetings(d).length, 0);
  // a few radii are given each as before
  assert.ok(notesOf(kept('outline')).some((n) => /R[\d.]/.test(n)));
});
test('a section through a bore shows the grooves in its wall, as wide and as deep as they are', () => {
  let looked = 0;
  for (const [name, p] of PARTS) for (const g of p.grooves || []) {
    const s = solidOf(p), k = s.units === 'mm' ? 1 / 25.4 : 1, c = s.put(g.at), { section } = sizesOf(s);
    if (!section || s.turn([0, 0, 1])[2] < 0.999 || g.face !== '+Z' || Math.abs(c[section.axis] - section.at) > 1e-3) continue;
    // (the groove's wall is one of the lines in the cut, on both sides, from its top to its floor)
    const v = viewOf(s, section.view, { at: section.axis ? -section.at : section.at }), a = 1 - section.axis;
    for (const side of [-1, 1]) {
      const x = c[a] + side * g.dia / 2 * k, wall = v.cut.find((q) => q.k === 'line' && Math.abs(q.a[0] - x) < 1e-3 && Math.abs(q.b[0] - x) < 1e-3);
      assert.ok(wall && Math.abs(Math.abs(wall.a[1] - wall.b[1]) - g.wide * k) < 1e-3, `${name}: groove ${g.dia} at ${x.toFixed(3)}`);
    }
    looked += 1;
  }
  assert.ok(looked > 0);
});
/** a plate 80 x 50 x 10 mm with a slot l x w through it, whose ends are meshed coarsely: no corner of them lies where the slot is longest */
function slotted(l, w, c = [30, 25], n = 11) {
  const r = w / 2, h = l / 2 - r, end = (x, from) => Array.from({ length: n + 1 }, (_v, k) => { const a = from + Math.PI * k / n; return [c[0] + x + r * Math.cos(a), c[1] + r * Math.sin(a)]; }), right = end(h, -Math.PI / 2), left = end(-h, Math.PI / 2), hole = [...right, ...left];
  const faces = [], verts = [], tris = [], add = (type, pts, t, more = {}) => { faces.push({ type, v: pts.length, t: t.length, ...more }); verts.push(...pts.flat()); tris.push(...t.flat()); }, ring = [0, 1, 2, 3].map((k) => [[0, 80, 80, 0][k], [0, 0, 50, 50][k]]);
  // round the slot to the plate's rim, as rays from its middle go
  const rim = hole.map(([x, y]) => { const [u, v] = [x - c[0], y - c[1]], k = Math.min(u > 0 ? (80 - c[0]) / u : -c[0] / (u || -1e-9), v > 0 ? (50 - c[1]) / v : -c[1] / (v || -1e-9)); return [c[0] + k * u, c[1] + k * v]; });
  for (const q of ring) { const k = rim.reduce((b, p, i) => (Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.hypot(rim[b][0] - q[0], rim[b][1] - q[1]) ? i : b), 0); rim[k] = q; }
  const m = hole.length;
  for (const z of [0, -10]) add('PLANE', [...hole, ...rim].map((p) => [...p, z]), hole.flatMap((_p, i) => { const j = (i + 1) % m; return z ? [[i, m + j, m + i], [i, j, m + j]] : [[i, m + i, m + j], [i, m + j, j]]; }));
  const wall = (pts, type, more) => add(type, [...pts.map((p) => [...p, 0]), ...pts.map((p) => [...p, -10])], pts.slice(1).flatMap((_p, i) => [[i, i + 1, pts.length + i], [i + 1, pts.length + i + 1, pts.length + i]]), more), round = (x) => ({ radius: r, axis: [c[0] + x, c[1], 0, 0, 0, 1], hole: true });
  wall(right, 'CYLINDER', round(h)); wall([right.at(-1), left[0]], 'PLANE'); wall(left, 'CYLINDER', round(-h)); wall([left.at(-1), right[0]], 'PLANE');
  for (const k of [0, 1, 2, 3]) wall([ring[(k + 1) % 4], ring[k]], 'PLANE');
  return { units: 'mm', bounds: { min: [0, 0, -10], max: [80, 50, 0] }, setups: [{ name: 'top', face: '+Z', origin: 'model' }], faces, verts, tris, edges: [], threads: [], holding: [], notes: [] };
}
test('a slot is as long as it is drawn, however coarse the triangles of its round ends are', () => {
  const s = sizesOf(solidOf(slotted(20, 9)), {}), t = s.items.filter((q) => q.kind === 'dist' && q.axis === 0).map((q) => q.text);
  assert.ok(s.pockets.some((p) => p.kind === 'slot'), JSON.stringify(s.pockets.map((p) => p.kind)));
  assert.ok(t.includes('20'), t.join());
  assert.ok(!t.some((v) => /\.\d{3}/.test(v)), t.join());
});
test('something round with a slit through one side has its middle where the round has it: no size of a hair, and its diameter only once', () => {
  const s = sizesOf(solidOf(part('slit')), {}), t = s.items.filter((q) => q.kind === 'dist').map((q) => q.text);
  assert.ok(!t.some((v) => /^\.00|1\.4972|1\.500/.test(v)), t.join());
  assert.ok(s.items.some((q) => q.kind === 'note' && q.lines.some((l) => /⌀1\.500/.test(l))));
});
test('the section goes through the main bore or the most hollows, and grazes no hole', () => {
  const s = solidOf(part('screws')), hole = (x, y, r, levels = 1) => ({ axis: 2, at: [x, y, 0], thru: 'all', levels: Array.from({ length: levels }, (_v, i) => ({ type: 'cyl', r: r - 0.05 * i, top: 0, bottom: -1 })) }), at = (...h) => sectionOf(s, h, []);
  // two rows close together: through the middle of one of them the other is only grazed
  const q = at(hole(1, 1, 0.2, 2), hole(3, 1.15, 0.2, 2));
  assert.deepEqual([q.axis, q.at], [0, 1]);
  assert.deepEqual([at(hole(1, 1, 0.2, 2), hole(3, 1, 0.2, 2)).axis, at(hole(1, 1, 0.2, 2), hole(3, 1, 0.2, 2)).at], [1, 1]);
  // three screws in a row, or the main bore with one: the bore
  assert.equal(at(hole(0.5, 0.4, 0.15, 2), hole(2, 0.4, 0.15, 2), hole(3.5, 0.4, 0.15, 2), hole(2, 1.2, 0.5, 2)).at, 2);
  // a small hole beside a wide pocket is no main bore: the pocket
  const wide = { axis: 2, kind: 'rect', thru: false, box: [2, 3.4, 1, 2.4] }, both = (r) => { const q = sectionOf(s, [hole(0.6, 0.4, r, 2)], [wide]); return [q.axis, q.at]; };
  assert.deepEqual([both(0.12), both(0.5)], [[1, 1.7], [1, 0.4]]);
  assert.equal(at(hole(2, 1, 0.5)), null, 'a plain hole right through is seen as it is');
  for (const [name, p] of PARTS) { const { section, holes } = sizesOf(solidOf(p)); if (section) for (const h of holes) if (h.axis === 2) for (const l of h.levels) { const off = Math.abs(h.at[section.axis] - section.at) / l.r; assert.ok(!(off > 0.8 && off < 1.05), `${name}: grazed at ${h.at}`); } }
});

// ------------------------------------------------------------------ what somebody at the machine missed on the drawings of the examples
const wordsOf = (s) => sizesOf(s).items.filter((q) => q.kind === 'note').map((q) => q.lines.join(' / '));
test('the depth of a thread is said beside that of its hole, and is left away when they are the same', () => {
  const hole = (depth) => ({ thru: null, top: 0, depth: 1.75, face: '+Z', levels: [{ type: 'cyl', r: 0.34375, top: 0, bottom: -0.7125, thread: { name: '3/4-16', kind: 'un', depth } }, { type: 'cyl', r: 0.3125, top: -0.7125, bottom: -1.75 }] }), say = (v) => lengthWords(v, 'inch');
  assert.deepEqual(holeWords(hole(0.5), say), ['⌀.625 ↧1.750', '3/4-16 UNF ↧.500, ⌀.6875 ↧.7125']);
  assert.deepEqual(holeWords(hole(0.7125), say), ['⌀.625 ↧1.750', '3/4-16 UNF, ⌀.6875 ↧.7125']);
});
test('ports with a rounded edge go through, a groove is no round pocket, slots across a hole have their length, a slit makes no two corners of one', () => {
  const has = (name, ...lines) => { const w = wordsOf(kept(name)); for (const l of lines) assert.ok(w.includes(l), `${name}: ${l} is not in ${w.join(' | ')}`); return w; };
  assert.ok(!has('seen.ports', '2× SLOT 30 WIDE × 42 LONG / THRU / EDGE R4 ALL ROUND, FAR SIDE').some((t) => /FLOOR/.test(t)));
  assert.ok(!has('seen.oring', 'GROOVE ⌀5.359 TO ⌀4.984 / .1875 WIDE ↧.105').some((t) => /^⌀4\.984/.test(t)));
  has('seen.pin_slots', '2× SLOT .125 WIDE × .450 LONG / ↧.100');
  has('seen.slit', '2× R10');
  // the channel that winds to and fro: how long it is
  assert.ok(sizesOf(kept('seen.channel')).items.some((q) => q.kind === 'dist' && q.axis === 0 && q.text === '118'));
  // the web's corner is where its slant would meet the leg, not where the round between them begins
  const web = sizesOf(kept('seen.web')).items.filter((q) => q.kind === 'dist').map((q) => q.text);
  assert.equal(web.filter((t) => t === '2.625').length, 2, web.join());
  assert.ok(!web.includes('.6464') && !web.includes('2.4786'));
});
test('a letter that stands away from its hole has a line to it', () => {
  const d = layDrawing(kept('cross_arms'), {}), tags = d.items.filter((q) => q.tag), led = tags.filter((q) => q.prims.some((p) => p.k === 'line'));
  assert.ok(led.length > 0 && led.length < tags.length, `${led.length} of ${tags.length}`);
  // (from beside the letter to its hole or slot, and no further)
  for (const q of led) { const l = q.prims.find((p) => p.k === 'line'), long = Math.hypot(l.a[0] - l.b[0], l.a[1] - l.b[1]); assert.ok(long > 0.5 && long < 25, `${q.id}: ${long}`); }
});

test('two openings across from each other that are not alike go through one wall each, and each is shown on its own side; so do a clearance hole and the thread behind it', () => {
  const of = (file, name) => solidOf(JSON.parse(fs.readFileSync(fileNamed(`part_${file}.json`), 'utf8'))[name].part), thin = of('walls', 'thin_walls'), walls = notesOf(thin), views = sizesOf(thin).items.filter((q) => q.kind === 'note').map((q) => `${q.view}: ${q.lines[0]}`);
  assert.ok(walls.includes('SLOT .250 WIDE × .600 LONG / THRU ONE WALL'), walls.join(' | '));
  assert.ok(walls.includes('Y .900 × Z .350 / R.100 CORNERS THRU ONE WALL'), walls.join(' | '));
  assert.ok(views.includes('left: Y .900 × Z .350') && views.includes('right: SLOT .250 WIDE × .600 LONG'), views.join(' | '));
  const clamp = notesOf(of('beside', 'split_clamp'));
  assert.ok(clamp.includes('⌀.266 THRU ONE WALL') && clamp.some((q) => /^⌀\.201 THRU ONE WALL \/ 1\/4-20 UNC/.test(q)), clamp.join(' | '));
});
test('four views in a row would take a bigger page: the one from behind goes under the last of the others then', () => {
  const seen = (name) => { const d = draw(name), of = (v) => d.blocks.find((b) => b.name === v); return [d.page.name, of('back').at[1] < of('right').at[1] - 1, of('front').at[1] === of('right').at[1], lyingOver(d).length]; };
  assert.deepEqual(seen('walls.pocket_and_bore'), ['A3', true, true, 0]);
  assert.deepEqual(seen('sides.thread_far_side'), ['Letter', true, true, 0]);
});
