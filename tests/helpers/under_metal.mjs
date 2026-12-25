// under_metal.mjs - what test_under_metal.py draws without a page: the ray tracer of the 3D view (simulator/metal/stock_hd.js, HEADS) and what it is given, for cuts whose
// shape is known by a formula: slots and grooves that are wider under the metal, cut in this holding or in others before it. Each is drawn with every kind of the ray tracer
// that the page may draw it with (kindsFor()), so that no kind is asked for here that the page never takes, and none is left out. node tests/helpers/under_metal.mjs FOLDER writes scenes.json and data.bin there;
// with a second word it holds what was drawn (drawn.bin) against the formula and prints what it found.
import fs from 'node:fs';
import path from 'node:path';
import { buildInstances, cutBins, pieceRows, kindsFor, stacked, traceTarget, tracerOf, MOST_BEFORE, PIECE } from '../../simulator/metal/stock_hd.js';

const N = 64, DEEP = 4, [, , folder, judge] = process.argv;
const BLOCK = { min: [-1, -1, -1], max: [1, 1, 0] };
const TOOLS = { 1: { shape: 'flat', diameter: 0.5 }, 2: { shape: 'tslot', diameter: 0.9, head_height: 0.25, neck_dia: 0.4 }, 3: { shape: 'tslot', diameter: 0.9, head_height: 0.3, tip_angle: 60 },
  4: { shape: 'tslot', diameter: 0.5, head_height: 0.125, neck_dia: 0.2 }, 5: { shape: 'flat', diameter: 0.3 } };
const feed = (tool, start, end, more = {}) => ({ type: 'feed', tool, start, end, ...more }), rapid = (tool, start, end) => ({ ...feed(tool, start, end), type: 'rapid' });
/** round a circle, dz deeper on the way */
const round = (tool, [cx, cy, r], z, dz = 0, n = 24) => Array.from({ length: n }, (_v, k) => { const at = (i) => [cx + r * Math.cos(2 * Math.PI * i / n), cy + r * Math.sin(2 * Math.PI * i / n), z - dz * i / n]; return feed(tool, at(k), at(k + 1), { arc: [cx, cy, r] }); });
const mouth = [feed(1, [-1.4, 0, -0.5], [1.4, 0, -0.5])];
const tee = [...mouth, rapid(2, [-1.6, 0, 1], [-1.6, 0, -0.5]), feed(2, [-1.6, 0, -0.5], [1.6, 0, -0.5]), rapid(2, [1.6, 0, -0.5], [1.6, 0, 1])];
const hole = [feed(1, [0, 0, 0.1], [0, 0, -0.8]), ...round(1, [0, 0, 0.05], -0.8)];
const FLIP = { rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 0, -1], bounds: BLOCK };           // turned over about X: the top of the one lies under the other
const FRONT = { rows: [[1, 0, 0], [0, 0, 1], [0, -1, 0]], shift: [0, 0, -1], bounds: { min: [-1, -1, -2], max: [1, 0, 0] } };        // its front was up
const slot = [feed(5, [-0.6, 0.7, -0.1], [0.6, 0.7, -0.1])], small = [feed(5, [-1.4, -0.5, -0.4], [1.4, -0.5, -0.4]), feed(4, [-1.6, -0.5, -0.4], [1.6, -0.5, -0.4])];
const SCENES = {
  tee: { cuts: tee },
  half: { cuts: tee, upto: 2, frac: 0.5 },
  before: { cuts: tee, upto: 1 },                         // (the T-slot cutter has not come yet)
  dovetail: { cuts: [feed(5, [-1.4, 0, -0.4], [1.4, 0, -0.4]), feed(3, [-1.6, -0.08, -0.4], [1.6, -0.08, -0.4]), feed(3, [1.6, 0.08, -0.4], [-1.6, 0.08, -0.4])] },
  // down a hole, round in it, and up: with the disk of a key seat cutter, the last time on a helix; then one down beside the hole's middle, in feed, into the metal
  groove: { cuts: [...hole, rapid(4, [0, 0, 1], [0, 0, -0.35]), feed(4, [0, 0, -0.35], [0.2, 0, -0.35]), ...round(4, [0, 0, 0.2], -0.35), ...round(4, [0, 0, 0.17], -0.35, 0.3), feed(4, [0.17, 0, -0.65], [0, 0, -0.65]), rapid(4, [0, 0, -0.65], [0, 0, 1])] },
  ramp: { cuts: [...mouth, feed(2, [-1.6, 0.1, -0.3], [1.6, 0.1, -0.7]), feed(3, [0.2, 0, -0.45], [0.2, 0, -0.75])] },
  // after a turn: the T-slot cutter was there before, is there now, or both; from three sides; and none anywhere, which is most parts
  turned: { cuts: slot, first: [{ segments: tee, ...FLIP }] },
  now: { cuts: small, first: [{ segments: mouth, ...FLIP }] },
  both: { cuts: small, first: [{ segments: tee, ...FLIP }] },
  third: { cuts: slot, first: [{ segments: small, ...FRONT }, { segments: tee, ...FLIP }] },
  plain: { cuts: slot, first: [{ segments: mouth, ...FLIP }, { segments: small.slice(0, 1), ...FRONT }] },
  alone: { cuts: mouth },
  marks: { cuts: tee, kinds: ['teeth heads'] },
  turnedMarks: { cuts: slot, first: [{ segments: tee, ...FLIP }], kinds: ['teeth heads'] },
};
const deg = Math.PI / 180, VIEWS = { side: [180, 0], corner: [210, 25], under: [200, -25], above: [140, 60] };
/** the eye's three ways: right, up, and into the picture */
function eye([az, el]) {
  const a = az * deg, e = el * deg, f = [-Math.cos(e) * Math.cos(a), -Math.cos(e) * Math.sin(a), -Math.sin(e)], r = [-Math.sin(a), Math.cos(a), 0], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { r, u, f };
}
const HALF = 1.5, MID = [0, 0, -0.5];
const cutBefore = (s) => (s.first ? stacked(s.first.map((b) => ({ ...b, toolProfiles: TOOLS }))) : null);
/** the kinds that the page draws it with: the one for it first, then those that do when they are there already */
function kindsOf(s) {
  if (s.kinds) return s.kinds;
  const was = cutBefore(s), heads = buildInstances(s.cuts, {}, TOOLS).heads || !!(was && was.heads);
  return [...(heads ? [] : kindsFor(false, !!was)), ...kindsFor(true, !!was)];
}
const shots = Object.entries(SCENES).flatMap(([name, s]) => kindsOf(s).flatMap((kind, k) => Object.entries(VIEWS).slice(0, s.kinds ? 2 : 4).map(([view, v]) => ({ name: k ? `${name}, drawn by '${kind}'` : name, of: `${name} ${view}`, kind, view, s, eye: eye(v) }))));

if (!judge) {
  const parts = []; let at = 0;
  const put = (w, h, kind, data) => { const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength); parts.push(b); at += b.length; return { w, h, kind, from: at - b.length, size: b.length }; };
  const scenes = shots.map(({ name, view, s, kind, eye: { r, u, f } }) => {
    const inst = buildInstances(s.cuts, {}, TOOLS), bins = cutBins(inst, inst.count, BLOCK), cut = traceTarget(inst, s.upto ?? s.cuts.length, s.frac || 0), rows = pieceRows(inst), p = cut.part;
    const was = cutBefore(s), of = (f) => was.made.flatMap(f);
    const M = [0, 1, 2].flatMap((k) => [r[k] / HALF, u[k] / HALF, f[k] / DEEP, 0]).concat([0, 0, 0, 1]), fill = (l, n) => [...l, ...new Array(n - l.length).fill(0)];
    const textures = { uPieces: put(4096, rows.rows, 'float', rows.data), uBins: put(bins.nx, bins.ny, 'uint4', bins.data), uList: put(4096, bins.rows, 'uint2', bins.list),
      uFinish: put(1024, 1, 'float', new Float32Array(4096)),
      ...(was ? { uPieces2: put(was.pieces.w, was.pieces.h, 'float', was.pieces.data), uBins2: put(was.bins.w, was.bins.h, 'uint4', was.bins.data), uList2: put(was.list.w, was.list.h, 'uint2', was.list.data) } : {}) };
    const values = { uMvp: ['m4', M], uOrigin: ['3f', MID], uLo: ['3f', BLOCK.min], uSpan: ['3f', [2, 2, 1]], uZ0: ['1f', [-1]], uZ1: ['1f', [0]], uKeyDir: ['3f', [0, 0, 1]], uFillDir: ['3f', [0, 0, 1]], uViewDir: ['3f', f.map((v) => -v)],
      uPal: ['3f', new Array(36).fill(0.5)], uBinSize: ['1f', [bins.size]], uUpto: ['1i', [cut.whole]], uPartOn: ['1i', [p ? 1 : 0]], uRays: ['1i', [1]], uPixel: ['1f', [2 * HALF / N]], uRefine: ['1i', [24]], uLipGroups: ['1i', [2]],
      ...(p ? { uPartA: ['4f', [p[0], p[1], p[2], p[6]]], uPartB: ['4f', [p[3], p[4], p[5], p[7]]], uPartC: ['4f', [p[8], p[9], p[10], p[14]]], uPartArc: ['3f', [p[11], p[12], p[13]]] } : {}),
      ...(was ? { uBefore: ['1i', [was.made.length]], uTurn: ['m3', fill(of((b) => [0, 1, 2].flatMap((c) => b.rows.map((q) => q[c]))), 9 * MOST_BEFORE)], uShift: ['3f', fill(of((b) => b.shift), 3 * MOST_BEFORE)], uLo2: ['2f', fill(of((b) => b.lo), 2 * MOST_BEFORE)], uBinSize2: ['1f', fill(of((b) => b.size), MOST_BEFORE)], uAt2: ['4i', fill(of((b) => b.at), 4 * MOST_BEFORE)] } : {}) };
    return { name, view, kind, textures, values };
  });
  fs.writeFileSync(path.join(folder, 'data.bin'), Buffer.concat(parts));
  fs.writeFileSync(path.join(folder, 'scenes.json'), JSON.stringify({ n: N, piece: PIECE, shaders: Object.fromEntries([...new Set(scenes.map((q) => q.kind))].map((k) => [k, tracerOf(k, true)])), scenes }));
} else {
  // ------------------------------------------------------------------ the formula: a place is free when some position of some cutter has it inside
  const wide = (t, up) => {              // [the cutter's radius so far over its end, whether metal over that stays]
    if (t.shape === 'flat') return t.diameter / 2;
    const top = t.tip_angle ? t.diameter / 2 - up / Math.tan(t.tip_angle * deg) : t.diameter / 2, neck = t.neck_dia ? t.neck_dia / 2 : t.diameter / 2 - t.head_height / Math.tan(t.tip_angle * deg);
    return up <= t.head_height ? top : neck;
  };
  const near = (a, b, p) => { const d = [b[0] - a[0], b[1] - a[1]], l = d[0] ** 2 + d[1] ** 2, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l)) : 0; return [a[0] + d[0] * t, a[1] + d[1] * t]; };
  const free = (cuts, p) => cuts.some((c) => {
    const { start: a, end: b, arc } = c, t = TOOLS[c.tool], flat = a[2] === b[2];
    if (p[2] < Math.min(a[2], b[2])) return false;
    const n = flat && !arc ? 0 : arc ? 6 : 640;
    if (!n) { const q = near(a, b, p); return Math.hypot(p[0] - q[0], p[1] - q[1]) <= wide(t, p[2] - a[2]); }
    for (let i = 0; i <= n; i++) {
      const s = i / n, at = arc ? (() => { const w = Math.atan2(a[1] - arc[1], a[0] - arc[0]), e = Math.atan2(b[1] - arc[1], b[0] - arc[0]), d = ((e - w + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; return [arc[0] + arc[2] * Math.cos(w + d * s), arc[1] + arc[2] * Math.sin(w + d * s)]; })() : [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
      const up = p[2] - a[2] - (b[2] - a[2]) * s;
      if (up >= 0 && Math.hypot(p[0] - at[0], p[1] - at[1]) <= wide(t, up)) return true;
    }
    return false;
  });
  const cutsOf = (s) => { const n = s.upto ?? s.cuts.length, c = s.cuts.slice(0, n), m = s.cuts[n]; if (s.frac && m) c.push({ ...m, end: m.start.map((v, k) => v + (m.end[k] - v) * s.frac) }); return c; };
  const inBlock = (p) => p.every((v, k) => v >= BLOCK.min[k] - 1e-9 && v <= BLOCK.max[k] + 1e-9), there = (b, p) => b.rows.map((r, k) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + b.shift[k]);
  const metal = (s) => { const c = cutsOf(s); return (p) => inBlock(p) && !free(c, p) && !(s.first || []).some((b) => free(b.segments, there(b, p))); };
  const b = fs.readFileSync(path.join(folder, 'drawn.bin')), all = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), STEP = 0.004, out = {}, known = new Map();
  shots.forEach(({ name, of, view, s, eye: { r, u, f } }, k) => {
    const is = metal(s), first = !known.has(of), hits = known.get(of) || [], one = { rays: 0, wrong: 0, red: 0, worst: null };
    for (let j = 1; j < N; j += 2) for (let i = 1; i < N; i += 2) {
      const x = ((i + 0.5) / N * 2 - 1) * HALF, y = ((j + 0.5) / N * 2 - 1) * HALF, at = (q) => MID.map((v, c) => v + x * r[c] + y * u[c] + q * f[c]), o = (k * N * N + j * N + i) * 4;
      let hit = Infinity;
      if (first) { for (let q = -2; q < 2; q += STEP) if (is(at(q))) { hit = q; break; } hits.push(hit); } else hit = hits[(j >> 1) * (N >> 1) + (i >> 1)];
      const got = all[o] >= 1 ? Infinity : (all[o] * 2 - 1) * DEEP;
      if (hit === Infinity && got === Infinity) continue;
      one.rays += 1;
      if (all[o + 1] > all[o + 2] * 2 && got < Infinity) one.red += 1;
      if (!(Math.abs(got - hit) < 2.5 * STEP)) { one.wrong += 1; if (!one.worst || Math.abs(got - hit) > one.worst[0]) one.worst = [Math.abs(got - hit), i, j, hit, got]; }
    }
    known.set(of, hits);
    // where a ray along the slot, through its end, meets metal (the side view): under the ledge, over it, in the mouth, below the floor
    if (view === 'side') one.at = Object.fromEntries(Object.entries({ under: [0.36, -0.4], over: [0.36, -0.2], mouth: [0, -0.2], below: [0, -0.6], foot: [0.45, -0.38], up: [0.45, -0.15] }).map(([n, [y, z]]) => { const i = Math.round(((y * r[1]) / HALF + 1) / 2 * N - 0.5), j = Math.round(((z - MID[2]) / HALF + 1) / 2 * N - 0.5), d = all[(k * N * N + j * N + i) * 4]; return [n, d >= 1 ? null : +((d * 2 - 1) * DEEP).toFixed(3)]; }));
    (out[name] ||= {})[view] = one;
  });
  fs.writeFileSync(1, JSON.stringify(out));
}
