import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { PIECE, arcLowestZ, pieceLowestZ, toolParams, profilePoint, profileHeight, bandPoint, buildInstances, partialInstances, traceTarget, isLift, mapPieces, cutBins, bandMesh, capMesh, BAND_SAMPLES, GOUGE_TAG, cutThrough, mapCells, mapFloor, hollowIn, SKIN, tracer } from '../../../simulator/metal/stock_hd.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

test('a tool profile: the outline points lie on the tool surface', () => {
  for (const prof of [{ shape: 'ball', diameter: 0.25 }, { shape: 'bull', diameter: 0.5, cornerRadius: 0.06 }, { shape: 'flat', diameter: 0.5 }]) {
    const t = toolParams({ ...prof, radius: prof.diameter / 2 });
    for (let k = 0; k <= 20; k++) {
      const [r, h] = profilePoint(t, (k / 20) * Math.PI / 2);
      assert.ok(close(profileHeight(t, r), h, 1e-9), prof.shape + ' at ' + k);
    }
  }
  assert.deepEqual(toolParams({ shape: 'drill', radius: 0.125, tipDia: 0, tipAngle: 118 }).slice(0, 3), [3, 0.125, 0]);
});

test('a ball moving on a slope: the band runs where the ball is square to the move', () => {
  const R = 0.125;
  const t = toolParams({ shape: 'ball', radius: R });
  const A = [0.3, -0.2, -0.1];
  const d = [0.8, 0.3, -0.25];
  for (const side of [1, -1]) {
    for (let k = 0; k < BAND_SAMPLES; k++) {
      const p = bandPoint(t, A, d, (k / (BAND_SAMPLES - 1)) * Math.PI / 2, side);
      const c = [A[0], A[1], A[2] + R];                       // the ball's centre (z is its tip)
      const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      assert.ok(close(Math.hypot(...v), R, 1e-9), 'on the ball');
      assert.ok(close(v[0] * d[0] + v[1] * d[1] + v[2] * d[2], 0, 1e-9), 'square to the move');
      assert.ok(p[2] <= c[2] + 1e-12, 'the lower half');
    }
  }
  assert.equal(bandPoint(t, A, [0, 0, -1], 0.5, 1), null);   // a plunge has no band: its end caps cover it
});

test('moves become GPU pieces, and a move cut part way is shortened', () => {
  const segs = [
    { type: 'rapid', start: [0, 0, 1], end: [0, 0, 0.1], tool: 1 },
    { type: 'feed', points: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], tool: 2 },
    { type: 'probe', start: [0, 0, 0], end: [0, 0, -1], tool: 2 },
  ];
  const inst = buildInstances(segs, { 1: 0.25, 2: 0.5 }, { 2: { shape: 'ball', diameter: 0.5 } });
  assert.equal(inst.count, 3);
  assert.deepEqual(Array.from(inst.first), [0, 1, 3, 3]);
  assert.equal(inst.data[10], GOUGE_TAG);                     // a rapid paints red where it cuts
  assert.deepEqual(Array.from(inst.data.subarray(PIECE + 6, PIECE + 8)), [1, 0.25]);   // ball, R
  const part = partialInstances(inst, 1, 0.75);               // 1.5 of the 2 long move
  assert.equal(part.length, 2 * PIECE);
  assert.deepEqual(Array.from(part.subarray(PIECE + 3, PIECE + 6)), [1, 0.5, 0]);
});

test('a partial helix stays on its circle in both directions across the angle seam', () => {
  for (const dir of [1, -1]) {
    const at = u => {
      const a = Math.PI + dir * (u - 0.5) * 0.08;
      return [1 + 3 * Math.cos(a), 2 + 3 * Math.sin(a), -0.4 * u];
    };
    const inst = buildInstances([{ type: 'feed', start: at(0), end: at(1), arc: [1, 2, 3] }]);
    const preview = partialInstances(inst, 0, 0.5, false);
    assert.equal(preview[13], 0);
    assert.ok(close(preview[3], (at(0)[0] + at(1)[0]) / 2, 1e-6));
    for (const f of [0.1, 0.5, 0.9, 1]) {
      const p = partialInstances(inst, 0, f);
      assert.deepEqual(Array.from(p.slice(11, 14)), [1, 2, 3]);
      at(f).forEach((x, k) => assert.ok(close(p[3 + k], x, 1e-6)));
    }
  }
});

test('a helix includes both tangent end caps and handles a zero-length arc', () => {
  const t = toolParams({ shape: 'flat', radius: 0.25 });
  const a = [Math.cos(-0.08), Math.sin(-0.08), -0.1], b = [1, 0, -0.35];
  for (const [start, end] of [[a, b], [b, a], [b, b]]) {
    assert.ok(close(arcLowestZ(start, end, t, [0, 0, 1], [1, 0.25]), -0.35));
    assert.equal(arcLowestZ(start, end, t, [0, 0, 1], [1, 0.25001]), Infinity);
  }
});

test('the HD playhead selects a partial sweep and can rewind across a skipped probe', () => {
  const inst = buildInstances([
    { type: 'feed', points: [[0, 0, 0], [1, 0, -1], [1, 1, -2]] },
    { type: 'probe', start: [1, 1, -2], end: [1, 1, -3] },
    { type: 'feed', start: [1, 1, -2], end: [2, 1, -2] },
  ]);
  assert.deepEqual(traceTarget(inst, 3, 0), { whole: 3, part: null });
  assert.deepEqual(traceTarget(inst, 1, 0.5), { whole: 2, part: null });
  const { whole, part } = traceTarget(inst, 0, 0.75);
  assert.equal(whole, 1);
  assert.deepEqual(Array.from(part.slice(0, 6)), [1, 0, -1, 1, 0.5, -1.5]);
  assert.deepEqual(traceTarget(inst, 0, 0), { whole: 0, part: null });
  assert.deepEqual(traceTarget(inst, 0, 1), { whole: 2, part: null });
});

// Match the shader's selection of chronological or reduced list and cutoff.
function piecesAt(bins, bounds, x, y, whole = Infinity, partial = false) {
  const i = Math.floor((x - bounds.min[0]) / bins.size);
  const j = Math.floor((y - bounds.min[1]) / bins.size);
  const b = 4 * (j * bins.nx + i);
  const channel = whole >= bins.data[b + 3] ? 1 : 0;
  const ids = [];
  for (let k = 0; k < bins.data[b + 1 + channel]; k++) {
    const id = bins.list[2 * (bins.data[b] + k) + channel];
    if (id > whole || (id === whole && !partial)) break;
    ids.push(id);
  }
  return ids;
}

test('ray bins include the arc bulge, even for a cutter thinner than a map texel', () => {
  const bounds = { min: [-1, 9.499, -1], max: [1, 10.5, 0] };
  const p = a => [10 * Math.sin(a), 10 * Math.cos(a), -0.1];
  const inst = buildInstances([{ type: 'feed', start: p(-0.04), end: p(0.04), arc: [0, 0, 10], tool: 1 }], { 1: 0.0002 });
  const bins = cutBins(inst, 1, bounds);
  for (let k = -40; k <= 40; k++) {
    const [x, y] = p(k / 1000);
    assert.deepEqual(piecesAt(bins, bounds, x, y), [0]);
  }
});

test('ray bins preserve cut order, skip air and future moves, and cull outside a diagonal sweep', () => {
  const bounds = { min: [-1, -1, -1], max: [1, 1, 0] };
  const diagonal = { type: 'feed', start: [-1, -1, -0.1], end: [1, 1, -0.1] };
  const plunge = { type: 'rapid', start: [0, 0, 0.2], end: [0, 0, -0.1] };
  const air = { ...plunge, end: [0, 0, 0] };
  const inst = buildInstances([diagonal, air, plunge, diagonal]);
  const bins = cutBins(inst, 3, bounds);
  assert.deepEqual(piecesAt(bins, bounds, 0, 0), [0, 2]);
  assert.deepEqual(piecesAt(bins, bounds, -0.7, 0.7), []);
  assert.deepEqual(piecesAt(bins, bounds, 0.95, 0.95), [0]);
  assert.deepEqual(piecesAt(cutBins(inst, 0, bounds), bounds, 0, 0), []);
});

test('a straight lift off a cut is no cut; any other rapid in the stock still is', () => {
  const bounds = { min: [-1, -1, -1], max: [1, 1, 0] };
  const down = { type: 'feed', start: [0, 0, 0.2], end: [0, 0, -0.1], tool: 1 };
  const lift = { type: 'rapid', start: [0, 0, -0.1], end: [0, 0, 0.2], tool: 1 };
  const across = { type: 'rapid', start: [0, 0, -0.1], end: [0.5, 0, -0.1], tool: 1 };
  const inst = buildInstances([down, lift, { ...down, type: 'rapid' }, across]);
  assert.deepEqual([0, 1, 2, 3].map(i => isLift(inst, i)), [false, true, false, false]);
  assert.deepEqual(piecesAt(cutBins(inst, 4, bounds), bounds, 0, 0), [0, 2, 3]);
  // an arc whose end is worked out ends a hair beside the place that the program gives, with its four digits: up from there it is a lift all the same, and paints no red line on the wall it has just cut
  const round = { type: 'feed', start: [0.9537, 0, -0.1], end: [-0.60656, 0.73595, -0.1], arc: [0, 0, 0.9537], tool: 1 }, up = { type: 'rapid', start: [-0.6066, 0.736, -0.1], end: [-0.6066, 0.736, 0.1], tool: 1 };
  assert.equal(isLift(buildInstances([round, up]), 1), true);
  assert.equal(isLift(buildInstances([round, { ...up, start: [-0.608, 0.736, -0.1], end: [-0.608, 0.736, 0.1] }]), 1), false);
  // not a lift: nothing arrived there before it, or another tool did
  assert.equal(isLift(buildInstances([lift]), 0), false);
  assert.equal(isLift(buildInstances([down, { ...lift, tool: 2 }], { 1: 0.5, 2: 0.25 }), 1), false);
});

test('the height map goes deeper than every tool: the point of a big drill does not leave its hole filled', () => {
  const to = (z) => buildInstances([{ type: 'feed', start: [1, 1, 0.1], end: [1, 1, z], tool: 1 }], { 1: 1 }, { 1: { shape: 'drill', diameter: 1, tip_angle: 118, tip_dia: 0 } });
  assert.ok(mapFloor(to(-0.83), -0.5, 0.5) < -0.83);
  assert.equal(mapFloor(to(-0.55), -0.5, 0.5), -0.75);
  assert.equal(mapFloor(to(-2), -2, 2), -3);
  assert.equal(mapFloor(to(-50), -0.5, 0.5), -2.75);
});

test('bins only prune buried cuts where the deeper tool covers the entire patch', () => {
  const bounds = { min: [0, 0, -1], max: [1, 1, 0] };
  const plunge = (tool, z) => ({ type: 'feed', start: [0, 0, 0.1], end: [0, 0, z], tool });
  const inst = buildInstances([plunge(1, -0.1), plunge(2, -0.3)], { 1: 1, 2: 0.25 });
  const bins = cutBins(inst, 2, bounds);
  assert.deepEqual(piecesAt(bins, bounds, 0.01, 0.01, 0), []);
  assert.deepEqual(piecesAt(bins, bounds, 0.01, 0.01, 0, true), [0]);
  assert.deepEqual(piecesAt(bins, bounds, 0.01, 0.01, 1), [0]);
  assert.deepEqual(piecesAt(bins, bounds, 0.01, 0.01, 1, true), [0, 1]);
  assert.deepEqual(piecesAt(bins, bounds, 0.01, 0.01), [1]);
  assert.deepEqual(piecesAt(bins, bounds, 0.13, 0.01), [0, 1]);
  assert.deepEqual(piecesAt(bins, bounds, 0.01, 0.01, 1), [0]);
});

test('crowded bins retain late cuts past 1024 entries and honor the allocation limit', () => {
  const bounds = { min: [0, 0, -1], max: [0.1, 0.1, 0] };
  const plunge = { type: 'feed', start: [0, 0, 0], end: [0, 0, -0.1] };
  const inst = buildInstances(Array(1100).fill(plunge));
  const bins = cutBins(inst, inst.count, bounds);
  assert.equal(piecesAt(bins, bounds, 0.09, 0.09).at(-1), 1099);
  assert.throws(() => cutBins(inst, inst.count, bounds, 1), /index too large/);
});

test('base meshes: whole triangles', () => {
  assert.equal(bandMesh().length % 9, 0);
  assert.equal(bandMesh().length / 9, 2 * (2 * BAND_SAMPLES - 1));
  assert.equal(capMesh(4, 8).length, 2 * 4 * 8 * 6 * 3);
});

test("the exact view: a tool's lowest point over a spot matches brute force (ball, flat, V, bull)", () => {
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const tools = [toolParams({ shape: 'ball', radius: 0.125 }), toolParams({ shape: 'flat', radius: 0.1875 }),
    toolParams({ shape: 'chamfer', radius: 0.25, tipDia: 0.02, tipAngle: 90 }), toolParams({ shape: 'bull', radius: 0.25, cornerRadius: 0.06 })];
  for (const t of tools) {
    for (let n = 0; n < 300; n++) {
      const a = [rnd() - 0.5, rnd() - 0.5, -rnd() * 0.3], b = [rnd() - 0.5, rnd() - 0.5, -rnd() * 0.3];
      const q = [rnd() - 0.5, rnd() - 0.5];
      let brute = Infinity;
      for (let k = 0; k <= 20000; k++) {
        const u = k / 20000;
        const r = Math.hypot(a[0] + (b[0] - a[0]) * u - q[0], a[1] + (b[1] - a[1]) * u - q[1]);
        if (r <= t[1]) brute = Math.min(brute, a[2] + (b[2] - a[2]) * u + profileHeight(t, r));
      }
      const z = pieceLowestZ(a, b, t, q);
      if (!Number.isFinite(brute)) { assert.ok(!Number.isFinite(z) || z - brute > -1e-9); continue; }
      assert.ok(Math.abs(z - brute) < 2e-4, 'shape ' + t[0] + ': ' + z + ' vs ' + brute);
    }
  }
});

test('the exact view along a true arc (a G2/G3 chord): lowest point matches brute force, level and helical', () => {
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (const t of [toolParams({ shape: 'ball', radius: 0.125 }), toolParams({ shape: 'flat', radius: 0.1875 })]) {
    for (let n = 0; n < 300; n++) {
      const cx = rnd() - 0.5, cy = rnd() - 0.5, rho = 0.2 + rnd() * 0.8;
      const th0 = rnd() * 6.283, dlt = (rnd() - 0.5) * 0.17;       // up to +-5 deg, as the preview's chords
      const za = -rnd() * 0.3, zb = n % 2 ? za : -rnd() * 0.3;
      const a = [cx + rho * Math.cos(th0), cy + rho * Math.sin(th0), za];
      const b = [cx + rho * Math.cos(th0 + dlt), cy + rho * Math.sin(th0 + dlt), zb];
      const ang = th0 + dlt * (rnd() * 1.6 - 0.3), rr = rho + (rnd() - 0.5) * 0.4;
      const q = [cx + rr * Math.cos(ang), cy + rr * Math.sin(ang)];
      let brute = Infinity;
      for (let k = 0; k <= 20000; k++) {
        const u = k / 20000, th = th0 + dlt * u;
        const r = Math.hypot(cx + rho * Math.cos(th) - q[0], cy + rho * Math.sin(th) - q[1]);
        if (r <= t[1]) brute = Math.min(brute, za + (zb - za) * u + profileHeight(t, r));
      }
      const z = arcLowestZ(a, b, t, [cx, cy, rho], q);
      if (!Number.isFinite(brute)) { assert.ok(!Number.isFinite(z)); continue; }
      assert.ok(Math.abs(z - brute) < 2e-4, 'shape ' + t[0] + ': ' + z + ' vs ' + brute);
    }
  }
});

test('a second side: what its first side cut away underneath is gone', () => {
  // a block 4 x 2 x 1. The first side, 40 x 20 cells: a pocket 0.6 deep at the left front, a hole right through at the right back
  const first = { lo: [0, 0, -1.5], span: [4, 2, 1.5], w: 40, h: 20, z: new Float32Array(800) };
  const cut = (x0, x1, y0, y1, z) => { for (let j = 0; j < 20; j++) for (let i = 0; i < 40; i++) if ((i + 0.5) / 10 > x0 && (i + 0.5) / 10 < x1 && (j + 0.5) / 10 > y0 && (j + 0.5) / 10 < y1) first.z[j * 40 + i] = z; };
  cut(0.5, 1.5, 0.3, 1, -0.6); cut(3, 3.6, 1.2, 1.8, -1.5);
  // turned over front to back: y -> -y, z -> -z, zero at the left front corner of what is up now
  const turn = { rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 2, -1] };
  const second = { lo: [0, 0, -1.5], span: [4, 2, 1.5], w: 40, h: 20, z: new Float32Array(800) };
  const at = (x, y) => second.z[Math.floor(y * 10) * 40 + Math.floor(x * 10)];
  // a pocket 0.5 deep that meets the first one's at x 1 to 1.5, and one that is not over it
  for (let j = 10; j < 17; j++) for (let i = 10; i < 25; i++) second.z[j * 40 + i] = -0.5;
  assert.equal(cutThrough(second, first, turn), second);
  assert.equal(at(1.25, 1.35), -1.5);        // 0.5 + 0.6 is more than the block
  assert.equal(at(2.05, 1.35), -0.5);        // nothing was cut from the other side here
  assert.equal(at(0.75, 1.35), 0);           // only the first side's pocket is under it
  assert.equal(at(3.35, 0.55), -1.5);        // its hole, at the front now
  assert.equal(at(3.35, 1.55), 0);
});

test('a second side: beside the block of the first one nothing was cut', () => {
  // the first side's block is only guessed from a hole at its edge: 0.5 x 0.5, cut through all over
  const first = { lo: [1, 1, -1.5], span: [0.5, 0.5, 1.5], w: 5, h: 5, z: new Float32Array(25).fill(-1.5) };
  const second = { lo: [0, 0, -1.5], span: [4, 2, 1.5], w: 40, h: 20, z: new Float32Array(800) };
  cutThrough(second, first, { rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 2, -1] });
  const open = [...second.z].map((z, c) => [z, (c % 40 + 0.5) / 10, (Math.floor(c / 40) + 0.5) / 10]).filter(([z]) => z < 0);
  assert.ok(open.length >= 25 && open.length <= 81, String(open.length));
  assert.ok(open.every(([, x, y]) => x > 0.8 && x < 1.7 && y > 0.3 && y < 1.2));
});

test('a cut that ends just at the bottom, or where the side before ended, is drawn a hair deeper: no speckles', () => {
  const src = readFileSync(new URL('../../../simulator/metal/stock_hd.js', import.meta.url), 'utf8'), moves = [...src.matchAll(/return Move\(([^;]*);/g)].map((m) => m[1]);
  assert.ok(SKIN >= 2e-4 && SKIN <= 1e-3, 'more than rounding, and nothing that anybody could see or measure');
  assert.equal(moves.length, 3);
  assert.ok(moves.every((m) => (m.match(/\.xyz - skin/g) || []).length === 2), 'each way to a move, of this side and of those before');
  assert.match(src, /tag > 254\.5 \? 0\.0/, 'a rapid move never seems to touch by it');
});

test('the map of heights: which pieces are those of a corner rounding cutter, whose side is hollow (test_height_map.py draws them)', () => {
  const tools = { 1: { shape: 'flat', diameter: 0.5 }, 2: { shape: 'round', diameter: 0.625, tipDia: 0.25, cornerRadius: 0.125 } }, of = (...list) => buildInstances(list.map((tool, k) => ({ type: 'feed', tool, start: [k, 0, 0], end: [k + 1, 0, 0] })), {}, tools);
  assert.deepEqual(hollowIn(of(1, 1).data, 0, 2), [2, 0]);
  assert.deepEqual(hollowIn(of(1, 2, 1, 2, 1).data, 0, 5), [1, 3]);
  assert.deepEqual(hollowIn(of(1, 2, 1, 2, 1).data, 2, 3), [3, 1]);
  assert.deepEqual(hollowIn(of(2).data, 0, 0), [0, 0]);
});

test('a cutter with a head under its neck: its pieces say how wide and how high it is, where somebody has said that', () => {
  const TOOLS = { 1: { shape: 'tslot', diameter: 0.5625, head_height: 0.234, neck_dia: 0.25 }, 2: { shape: 'tslot', diameter: 0.75, tip_angle: 60 }, 3: { shape: 'tslot', diameter: 0.5 }, 4: { shape: 'tslot', diameter: 0.5, head_height: 0.05, neck_dia: 0.2, from: 'thread' }, 5: { shape: 'flat', diameter: 0.5 } };
  const of = (tool) => { const i = buildInstances([{ type: 'feed', tool, start: [-1, 0, -0.4], end: [1, 0, -0.4] }], {}, TOOLS); return [i.heads, ...[...i.data.subarray(6, 10), i.data[14]].map((v) => +v.toFixed(4))]; };
  assert.deepEqual(of(1), [true, 0, 0.125, 0.2813, 0.234, 0.2813]);
  assert.deepEqual(of(2), [true, 0, 0.2234, 0.375, 0.2625, 0.2234]);            // a dovetail cutter: narrower at its neck
  for (const tool of [3, 4, 5]) assert.deepEqual([of(tool)[0], ...of(tool).slice(3)], [false, 0, 0, 0], tool);
  // a thread mill cuts no ledge, whichever way its shape is said
  for (const words of ['[TSLOT H0.05 N0.16] 5/16 and up single-point thread mill, 3 flute', '60-deg thread mill']) assert.equal(buildInstances([{ type: 'feed', tool: 9, start: [0, 0, 0], end: [1, 0, 0] }], {}, { 9: { ...parseToolCommentProfile(words, 0.24), head_height: 0.05, neck_dia: 0.16 } }).heads, false, words);
  assert.equal(buildInstances([{ type: 'feed', tool: 9, start: [0, 0, 0], end: [1, 0, 0] }], {}, { 9: parseToolCommentProfile('[TSLOT H0.2 N0.2] T-slot cutter', 0.5) }).heads, true);
  // it is looked for as far out as its head goes, and lifted straight up it still cuts
  const segs = [{ type: 'feed', tool: 1, start: [-1, 0, -0.4], end: [1, 0, -0.4] }, { type: 'rapid', tool: 1, start: [1, 0, -0.4], end: [1, 0, 1] }], inst = buildInstances(segs, {}, TOOLS), bins = cutBins(inst, 2, { min: [-1, -1, -1], max: [1, 1, 0] });
  const many = (y) => bins.data[(Math.floor((y + 1) / bins.size) * bins.nx + 5) * 4 + 1];
  assert.deepEqual([many(0.26) > 0, many(0.4)], [true, 0]);
  assert.equal(isLift(inst, 1), false);
  assert.equal(isLift(buildInstances(segs.map((s) => ({ ...s, tool: 5 })), {}, TOOLS), 1), true);
});

test('the ray tracer for all other programs has nothing of it in it', () => {
  /** the text as the driver takes it: without what is not defined */
  const plain = (text) => { const on = [true], known = new Set(); return text.split('\n').filter((l) => { const d = /^\s*#\s*(\w+)\s*(.*)/.exec(l); if (!d) return on.every(Boolean); const [, w, x] = d;
    if (w === 'define') { if (on.every(Boolean)) known.add(x.split(/[\s(]/)[0]); } else if (w === 'ifdef') on.push(known.has(x.trim())); else if (w === 'ifndef') on.push(!known.has(x.trim())); else if (w === 'if') on.push(x.split('&&').every((q) => !known.has(/!defined\((\w+)\)/.exec(q)[1])));
    else if (w === 'elif') on.push(!on.pop() && known.has(/defined\((\w+)\)/.exec(x)[1])); else if (w === 'else') on.push(!on.pop()); else if (w === 'endif') on.pop(); return false; }).join('\n'); };
  for (const kind of [[], ['FLUTE_MODE'], ['WHOLE_PIECE']]) assert.doesNotMatch(plain(tracer(...kind).fs), /head|inHead/i, kind.join());
  assert.match(plain(tracer('HEADS').fs), /headOver/);
});

test('a long narrow block is held against its part, too: its height map is never coarser than the part\'s', () => {
  // (a plate of 9 1/8 by 2 3/16 had 982 cells across where the part has 1024: it said that there is no finished part to compare with)
  assert.deepEqual(mapCells([9.125, 2.1875], 4096), [4096, 1024]);
  assert.deepEqual(mapCells([0.5, 12], 4096), [1024, 4096]);
  assert.deepEqual(mapCells([4, 3], 4096), [4096, 3072]);
  assert.deepEqual(mapCells([12, 1], 512), [512, 512]);
});
test('a ray that goes up past a rounded edge does not jump over the round', () => {
  // the cut of a corner rounding cutter is hollow, so only its first exit counts: seen from below, the whole round was missing. (What it looks like is measured by tools/eyes, star_knob, below)
  const text = readFileSync(new URL('../../../simulator/metal/stock_hd.js', import.meta.url), 'utf8'), cut = text.slice(text.indexOf('float exitCut('), text.indexOf('return hi;', text.indexOf('float exitCut(')));
  assert.match(cut, /bool march = m\.tool\.x > 3\.5;/);
});

test('the map of heights has no straight lift in it: it lies as deep as the cut it comes from, and was red there', () => {
  const m = (type, start, end) => ({ type, tool: 1, start, end }), inst = buildInstances([m('feed', [0, 0, 1], [0, 0, -0.5]), m('rapid', [0, 0, -0.50001], [0, 0, 1]), m('rapid', [0, 0, 1], [1, 0, -0.2])], { 1: 0.5 }), data = mapPieces(inst, 0), z = (i) => [data[i * PIECE + 2], data[i * PIECE + 5]];
  assert.deepEqual([z(0), z(1), z(2).map((v) => +v.toFixed(3))], [[1, -0.5], [1, 1], [1, -0.2]]);          // (a rapid that comes down stays: it is no lift)
  assert.ok(Math.abs(inst.data[PIECE + 2] + 0.50001) < 1e-6);          // (the exact picture has its own)
  const none = buildInstances([m('feed', [0, 0, 1], [0, 0, -0.5])], { 1: 0.5 });
  assert.equal(mapPieces(none, 0), none.data);
});

test('the raw block has its shade by how it lies in the room: the top of a part in its vise is no other when it is drawn from another side\'s program', () => {
  for (const kind of [[], ['HEADS'], ['WHOLE_PIECE']]) assert.match(tracer(...kind).fs, /last < 0 \? smoothstep\(0\.0, 1\.0, dot\(n, uUp\)\)/, kind.join());
});
