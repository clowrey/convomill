// A part with very many teeth, holes or moves is planned and shown in a bounded memory. What is kept is counted here, without a browser: a clock wheel with 48 teeth once took two gigabytes, and
// the browser ended the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker, isMainThread } from 'node:worker_threads';
import { cutBy } from '../../planner/holding/part_free.js';
import { placesOf, heightsAt } from '../../planner/holes/part_holes.js';
import { turnedTo, TURNED } from '../../planner/grooves/part_undercut.js';
import { distances } from '../../planner/surfaces/part_surface.js';
import { nearestOn, part } from '../../planner/pockets/part_offset.js';
import { buildInstances, cutBins } from '../../simulator/metal/stock_hd.js';

/** a pen that goes down a ramp along a zigzag of n short pieces, each ending at a height of its own */
function ramp(n, R = 0.04) {
  const go = { pos: [0, 0], z: 0, line: (x, y) => { go.pos = [x, y]; go.z -= 0.1 / n; }, along() {} }, held = cutBy(go, R), cuts = [];
  for (let i = 1; i <= n; i++) { const [a, z0] = [go.pos, go.z]; go.line(0.02 * (i % 2), i * 1e-3); cuts.push({ e: { x0: a[0], y0: a[1], x1: go.pos[0], y1: go.pos[1] }, z0, z1: go.z }); }
  return { ...held, cuts, R };
}
if (!isMainThread) {
  const r = ramp(6000);
  for (let i = 1; i < 40; i++) r.lowest(0.01, i * 0.15, -1);
} else {
  test('the ring round very many teeth: each piece of its way is kept once, however many heights it has', async () => {
    const r = ramp(300), before = r.held();
    // the lowest height down to which the metal is gone, looked for one height after the other
    const slow = (x, y, z) => r.cuts.map((c) => c.z1).filter((v) => v >= z - 1e-9).sort((a, b) => a - b).find((v) => {
      const low = v + 1e-6, near = r.cuts.map(({ e, z0, z1 }) => { const t = (low - z0) / (z1 - z0); return z0 <= low && z1 <= low ? e : z1 <= low && t < 1 ? part(e, t, 1) : null; }).filter((e) => e && nearestOn(e, x, y).d < 2 * r.R + 1e-3);
      return near.length > 0 && [[0, 1], [0.35, 8], [0.7, 20], [1, 72]].every(([k, n]) => Array.from({ length: n }, (_v, i) => [x + k * r.R * Math.cos(2 * Math.PI * i / n), y + k * r.R * Math.sin(2 * Math.PI * i / n)]).every(([p, q]) => near.some((e) => nearestOn(e, p, q).d < r.R + 5e-4)));
    }) ?? null;
    let some = 0;
    for (const [x, y] of [[0.01, 0.15], [0.01, 0.05], [0.012, 0.22], [0.01, 0.29], [0.3, 0.1], [0.01, 0.01]]) { const h = r.lowest(x, y, -1); assert.equal(h, slow(x, y, -1), `${x} ${y}`); if (h !== null) some += 1; }
    assert.ok(some >= 3, 'most of these places are cut');
    assert.deepEqual([before, r.held()], [300, 300], 'asking keeps nothing');
    // 6000 of them in 64 MB, where a list for every height took some gigabytes
    const w = new Worker(new URL(import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 64 } });
    await new Promise((ok, no) => { w.on('error', no); w.on('exit', (c) => (c ? no(new Error(`it ended with ${c}`)) : ok())); });
  });

  test('a plate with a hundred holes: long thin triangles are only in the squares that they cover, and the list has an end', () => {
    const tri = [], N = 20000, at = (a, r) => [5 + r * Math.cos(a), 5 + r * Math.sin(a), 0];
    // (needles from one corner to the far sides, as between holes, and the wall of a hole)
    for (let i = 0; i < N; i++) { const p = (v) => (v < 0.5 ? [10, 20 * v, 0.001 * i % 1] : [20 * (1 - v), 10, 0.001 * i % 1]); tri.push(0, 0, 0, ...p(i / N), ...p((i + 1) / N)); }
    for (let i = 0; i < N; i++) { const [a, b] = [at(i / N * 6.28, 1), at((i + 1) / N * 6.28, 1)]; tri.push(...a, ...b, b[0], b[1], -1); }
    const skin = Float64Array.from(tri), p = placesOf(skin);
    assert.ok(p.list.length <= 2e6, String(p.list.length));
    const few = placesOf(skin, 1e5);
    assert.ok(few.list.length <= 1e5 && few.first.length < p.first.length, `bigger squares instead of a longer list: ${few.list.length}`);
    for (let n = 0; n < 60; n++) {
      const x = 0.13 + 9.7 * ((n * 0.37) % 1), y = 0.11 + 9.7 * ((n * 0.61) % 1), all = [];
      for (let i = 0; i < skin.length; i += 360) all.push(...heightsAt(skin.subarray(i, i + 360), x, y));          // (so few are looked at one by one)
      assert.deepEqual(heightsAt(skin, x, y), all, `${x} ${y}`);
      const k = few.at(x, y), mine = new Set(few.list.subarray(few.first[k], few.first[k + 1]));
      for (let i = 0; i < skin.length; i += 9) if (!mine.has(i)) assert.equal(heightsAt(skin.subarray(i, i + 9), x, y).length, 0);
    }
  });

  test('a skin that is looked at along seventy directions is kept for the last four', () => {
    const v = { tri: Float64Array.from({ length: 900 }, (_q, i) => Math.sin(i)) }, first = turnedTo(v, 1, 0), was = turnedTo(v, 1, 0);
    assert.equal(was, first, 'it is not worked out twice in a row');
    for (let n = 0; n < 70; n++) { const a = n / 70 * Math.PI, q = turnedTo(v, Math.cos(a), Math.sin(a)); assert.ok(Math.abs(q.over[3] - (v.tri[3] * Math.cos(a) + v.tri[4] * Math.sin(a))) < 1e-12 && q.along[4] === v.tri[5]); }
    const again = turnedTo(v, 1, 0);
    assert.ok(TURNED <= 4 && again !== first && again.over.every((q, i) => q === first.over[i]), 'gone meanwhile, and there again when it is asked for');
  });

  test('how far each square is from the nearest marked one, big and small maps in turn', () => {
    for (const [nx, ny] of [[40, 30], [7, 5], [23, 31]]) {
      const mark = Uint8Array.from({ length: nx * ny }, (_v, i) => ((i * 7919) % 101 < 3 ? 1 : 0)), d = distances(mark, nx, ny, 0.5), on = [...mark.keys()].filter((c) => mark[c]);
      for (let c = 0; c < d.length; c++) assert.ok(Math.abs(d[c] - Math.min(...on.map((q) => 0.5 * Math.hypot(c % nx - q % nx, Math.floor(c / nx) - Math.floor(q / nx))))) < 1e-5);
    }
  });

  test('the picture of the cut: a program that would need too long a list for it is refused before the list is made', () => {
    const tools = { 1: { shape: 'flat', diameter: 1 } }, box = { min: [0, 0, -1], max: [10, 10, 0] }, moves = Array.from({ length: 4000 }, (_v, i) => ({ type: 'feed', tool: 1, start: [0, i % 10, -0.1], end: [10, i % 10, -0.1] })), inst = buildInstances(moves, { 1: 1 }, tools);
    assert.throws(() => cutBins(inst, inst.count, box, 256), /too large/);
    const few = cutBins(buildInstances(moves.slice(0, 100), { 1: 1 }, tools), 100, box, 256);
    assert.ok(few.list.byteLength <= 256 * 4096 * 8 && few.data.length <= 4 * 513 * 513);
  });
}
