// The PART page's logic: where a part lands in the program, and what COMPARE counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setupFrame, setupBefore, placePart, outsideCells, threadFloors, compareHeights } from '../../../planner/part_geom.js';
import { starter, snippets, threadRows, boxNote } from '../../../page/part-engine/part.js';
import { ROOT, PACKAGES, FILES } from '../../../page/part-engine/part_files.js';

const near = (a, b, e = 1e-5) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < e);
const at = (setup, bounds, p) => {
  const { rows, zero } = setupFrame(setup, bounds);
  return rows.map((r, i) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] - zero[i]);
};
const BOX = { min: [0, 0, -1], max: [4, 3, 0] };

test('every setup turns its face up without mirroring the part', () => {
  const out = { '+Z': [0, 0, 1], '-Z': [0, 0, -1], '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0] };
  for (const [face, n] of Object.entries(out)) {
    const { rows: m } = setupFrame({ face, origin: 'model' }, BOX);
    assert.deepEqual(m.map((r) => r[0] * n[0] + r[1] * n[1] + r[2] * n[2] + 0), [0, 0, 1], face);
    const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    assert.equal(det, 1, face);
  }
});

test('setup origins', () => {
  assert.deepEqual(at({ face: '+Z', origin: 'model' }, BOX, [1, 1, 0]), [1, 1, 0]);
  assert.ok(near(at({ face: '+Z', origin: 'center' }, BOX, [2, 1.5, 0]), [0, 0, 0]));
  assert.ok(near(at({ face: '+Z', origin: [1, 1, -1] }, BOX, [1, 1, -1]), [0, 0, 0]));
  // turned over front to back: the left side stays left, the back edge comes to the front
  assert.ok(near(at({ face: '-Z', origin: 'corner' }, BOX, [0, 3, -1]), [0, 0, 0]));
  assert.ok(near(at({ face: '-Z', origin: 'corner' }, BOX, [4, 0, 0]), [4, 3, -1]));
});

const RES = {
  units: 'mm', bounds: { min: [0, 0, -25.4], max: [25.4, 25.4, 0] },
  verts: new Float64Array([0, 0, 0, 25.4, 0, 0, 0, 25.4, 0]), tris: new Uint32Array([0, 1, 2]), edges: new Float64Array([0, 0, 0, 25.4, 0, 0]),
  faces: [{ v: 3, t: 1, type: 'PLANE' }],
  threads: [{ at: [12.7, 12.7, 0], face: '+Z', major: 6.35, drill: 5.1, depth: 12.7 }, { at: [2, 2, 0], face: '+X', major: 6, drill: 5, depth: 3 }],
};
test('a part in mm lands in an inch program, lit from its faces, with the threads this side makes', () => {
  const p = placePart(RES, { face: '+Z', origin: 'model' }, 'inch');
  assert.ok(near([...p.bounds.max, ...p.bounds.min], [1, 1, 0, 0, 0, -1]));
  assert.ok(near([...p.mesh.slice(7, 14)], [1, 0, 0, 0, 0, 1, 0]));
  assert.ok(near([...p.edges], [0, 0, 0, 1, 0, 0]));
  assert.equal(p.threads.length, 1);
  assert.ok(near([p.threads[0].x, p.threads[0].r, p.threads[0].floor], [0.5, 0.125, -0.5]));
  assert.equal(placePart(RES, { face: '-Z', origin: 'corner' }, 'inch').threads.length, 0);
});

// a 1 x 1 part, 1 deep, in the middle of 2 x 2 stock, with a through hole and a pocket 0.5 deep
const N = 40;
const grid = (fn) => Float32Array.from({ length: N * N }, (_v, c) => fn((c % N + 0.5) * 2 / N - 1, (Math.floor(c / N) + 0.5) * 2 / N - 1));
const inside = (x, y) => Math.abs(x) < 0.5 && Math.abs(y) < 0.5;
const PART = grid((x, y) => !inside(x, y) || Math.hypot(x + 0.25, y) < 0.15 ? -Infinity : (x > 0.1 && x < 0.4 && Math.abs(y) < 0.3 ? -0.5 : 0));
const compare = (stock, extra = {}) => compareHeights({ stock, part: PART, outside: outsideCells(PART, N, N), w: N, h: N, lo: [-1, -1], span: [2, 2], bottom: -1, tol: 0.005, ...extra });

test('outside the part is not the hole through it', () => {
  const out = outsideCells(PART, N, N);
  const cell = (x, y) => Math.floor((y + 1) * N / 2) * N + Math.floor((x + 1) * N / 2);
  assert.equal(out[cell(-0.9, 0)], 1);
  assert.equal(out[cell(-0.25, 0)], 0);
});

test('a right cut matches; stock left round the part is not counted as left on', () => {
  const r = compare(grid((x, y) => (inside(x, y) ? (Math.hypot(x + 0.25, y) < 0.15 ? -1.5 : x > 0.1 && x < 0.4 && Math.abs(y) < 0.3 ? -0.5 : 0) : 0)));
  assert.deepEqual([r.gouge, r.left], [0, 0]);
  assert.ok(Math.abs(r.outsideVolume - 3) < 1e-6);
});

test('the hole left out is left on, a pocket too deep is a gouge, each with its place', () => {
  const r = compare(grid((x, y) => (x > 0.1 && x < 0.4 && Math.abs(y) < 0.3 ? -0.6 : 0)));
  assert.ok(Math.abs(r.gouge - 0.1) < 1e-6 && r.gougeAt[0] > 0.1 && r.gougeAt[0] < 0.4);
  assert.ok(Math.abs(r.left - 1) < 1e-6 && r.leftAt[0] < -0.1);
});

test('cut through the part: the gouge is the part\'s own thickness, not the depth of the hole', () => {
  assert.ok(Math.abs(compare(grid((x) => (x < -0.4 ? -9 : -0.004))).gouge - 1) < 1e-6);
});

test('a part as big as its stock: the last cells at the edge are no gouge, what is inside them is', () => {
  const whole = new Float32Array(N * N).fill(0);
  const cut = (n) => Float32Array.from({ length: N * N }, (_v, c) => (c % N < n ? -9 : 0));
  assert.equal(compareHeights({ stock: cut(1), part: whole, outside: outsideCells(whole, N, N), w: N, h: N, lo: [-1, -1], span: [2, 2], bottom: -1, tol: 0.005 }).gouge, 0);
  assert.equal(compareHeights({ stock: cut(3), part: whole, outside: outsideCells(whole, N, N), w: N, h: N, lo: [-1, -1], span: [2, 2], bottom: -1, tol: 0.005 }).gouge, 1);
});

test('a declared thread may be cut to its outside, down to its floor and no further', () => {
  const floors = threadFloors([{ x: 0, y: 0.4, r: 0.06, floor: -0.3 }], [-1, -1], [2, 2], N, N);
  const cut = (z) => grid((x, y) => (Math.hypot(x, y - 0.4) < 0.06 ? z : PART[Math.floor((y + 1) * N / 2) * N + Math.floor((x + 1) * N / 2)]));
  assert.ok(compare(cut(-0.3)).gouge > 0.29);
  assert.equal(compare(cut(-0.3), { floors }).gouge, 0);
  assert.ok(Math.abs(compare(cut(-0.4), { floors }).gouge - 0.1) < 1e-6);
});

test('the script to start from is the program\'s stock, in its units', () => {
  const s = starter('inch', { min: [-0.25, -0.25, -0.75], max: [5.25, 4.25, 0] });
  assert.match(s, /units\("inch"\)/);
  assert.match(s, /Pos\(-0\.25, -0\.25, 0\) \* Box\(5\.5, 4\.5, 0\.75,/);
  assert.match(starter('mm', null), /units\("mm"\)/);
  assert.equal(new Set(snippets('inch').map((x) => x[0])).size, snippets('mm').length);
});

test('alike threads are listed once', () => {
  const t = { thread: '1/4-20', depth: 0.5, drill: 0.201, method: null, face: '+Z' };
  assert.deepEqual(threadRows([t, { ...t }, { ...t, depth: null }]).map((r) => r.count), [2, 1]);
});

test('a part that is not where the program cuts is told apart from one that sticks out', () => {
  const stock = { min: [0, 0, -1], max: [4, 3, 0] };
  assert.equal(boxNote(stock, stock, 'inch'), '');
  assert.match(boxNote({ min: [0, 0, 0], max: [4, 3, 1] }, stock, 'inch'), /not where/);
  assert.match(boxNote({ min: [0, 0, -1], max: [4.1, 3, 0] }, stock, 'inch'), /past the stock in X/);
});

test('every file of the part engine is pinned to a version and a hash, from two hosts', () => {
  assert.ok(FILES.length > 20);
  for (const [url, bytes, hash] of FILES) {
    assert.ok(url.startsWith(ROOT) || url.startsWith('https://files.pythonhosted.org/packages/'), url);
    assert.ok(bytes > 1000 && /^[A-Za-z0-9+/]{43}=$/.test(hash), url);
  }
  for (const p of PACKAGES) assert.ok(FILES.some((f) => f[0].startsWith(ROOT + p + '-')), p);
});

test('scripts run in a frame that can reach nothing: no same origin, no network', () => {
  const engine = fs.readFileSync(new URL('../../../page/part-engine/part_engine.js', import.meta.url), 'utf8');
  assert.match(engine, /setAttribute\('sandbox', 'allow-scripts'\)/);
  assert.match(engine, /default-src 'none'/);
  assert.doesNotMatch(engine, /allow-same-origin|connect-src/);
});

test('metal that still stands against the outline is noticed, and an uncut notch told from a tab', () => {
  const cut = (fn) => compare(grid((x, y) => fn(x, y) ?? (inside(x, y) ? (Math.hypot(x + 0.25, y) < 0.15 ? -1 : x > 0.1 && x < 0.4 && Math.abs(y) < 0.3 ? -0.5 : 0) : -1)));
  assert.deepEqual([cut(() => null).outline, cut(() => null).raw], [0, 0]);
  const round = cut((x, y) => (inside(x, y) ? null : 0));
  assert.ok(round.outline === 1 && round.raw > 3.5 && round.left === 0);
  const tab = cut((x, y) => (x > 0.5 && Math.abs(y) < 0.1 ? -0.9 : null));
  assert.ok(tab.outline > 0.02 && tab.outline < 0.1 && tab.raw === 0);
  const notch = cut((x, y) => (x > 0.5 && Math.abs(y) < 0.1 ? 0 : null));
  assert.ok(notch.raw > 0.15 && notch.raw < 0.25);
});

test('a second side is not blamed for what the first one cut through', () => {
  const [top, bottom, front] = [{ name: 'top', face: '+Z' }, { name: 'bottom', face: '-Z' }, { name: 'front', face: '-Y' }];
  const res = { setups: [top, bottom, front] };
  assert.equal(setupBefore(res, bottom), top);
  assert.deepEqual([setupBefore(res, top), setupBefore(res, front), setupBefore({ setups: [bottom, top] }, bottom)], [null, null, null]);
  // the solid block again, with only this side's pocket in it: the hole and the outside were the first side's
  const stock = grid((x, y) => (x > 0.1 && x < 0.4 && Math.abs(y) < 0.3 ? -0.5 : 0));
  assert.ok(compare(stock).left > 0.9);
  const second = { turned: true, outside: outsideCells(PART, N, N, true) };
  const r = compare(stock, second);
  assert.deepEqual([r.left, r.gouge, r.outline, r.raw], [0, 0, 0, 0]);
  assert.ok(compare(grid(() => 0), second).left > 0.4);                                  // its own pocket is still missed
  assert.ok(compare(grid((x) => (x < 0 ? -0.3 : x < 0.4 && x > 0.1 ? -0.5 : 0)), second).gouge > 0.2);      // and a cut too deep is seen
});

test('on a small part a wall may be a hair beside its place, and not more', () => {
  // 0.4 x 0.4 in over 400 cells: a step in the middle, 0.2 high. The cut has it a few thousandths to the side
  const n = 400, cells = (at) => Float32Array.from({ length: n * n }, (_v, c) => ((c % n) / 1000 < at ? 0 : -0.2)), all = new Uint8Array(n * n);
  const off = (by) => compareHeights({ stock: cells(0.2 - by), part: cells(0.2), outside: all, w: n, h: n, lo: [0, 0], span: [0.4, 0.4], bottom: -0.4, tol: 0.005 });
  const fine = (by, cell) => { const m = Math.round(0.1 / cell), grid = (at) => Float32Array.from({ length: m * m }, (_v, c) => ((c % m) * cell < at ? 0 : -0.2)); return compareHeights({ stock: grid(0.05 - by), part: grid(0.05), outside: new Uint8Array(m * m), w: m, h: m, lo: [0, 0], span: [0.1, 0.1], bottom: -0.4, tol: 0.005 }); };
  assert.equal(off(0.001).gouge, 0);
  assert.ok(off(0.003).gouge > 0.19);
  assert.equal(fine(0.0009, 0.00025).gouge, 0);
  assert.ok(fine(0.002, 0.00025).gouge > 0.19);
});
