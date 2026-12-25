// part_moved.js - clamps that are moved halfway: a plate is cut as far as the first ones let the cutters go, the machine waits, they are
// put where that is done, and the rest is cut. No page here (test_part_moved.mjs).
//
// Why the second half is safe: it is planned as if the block were whole, with the second clamps on it, and then what the first half has cut
// already is taken out of it. So at every moment there is no more metal than its moves were planned for, and nothing but air where one is left out.
import { ROOM, STEP, boxOf, clampOn, placeOf, freeOf, placeClamps } from './part_clamps.js';
import { outOf } from '../outside/part_outline.js';
import { follow, pen, viewOf } from '../pockets/part_pockets.js';
import { stampCuts } from '../check/part_check.js';

const TAU = 2 * Math.PI, HOLES = new Set(['spot', 'drill', 'bore', 'plunge', 'sink', 'ream', 'tap', 'thread', 'npt']), ROUGH = new Set(['face', 'pocket', 'outline', 'bulk']), WHOLE = new Set(['under', 'engrave', 'carve', 'hollow', 'fillet', 'trough', 'vee']);
const TOL = 0.003, BESIDE = 0.12;             // how much metal is none; so far before and behind a place it is cut again

// ------------------------------------------------------------------ ways of a cutter, in pieces
/** a path as moves from place to place: [{g, a, b: [x, y, z], cx, cy, a0, w, r, long, f, s}] */
function movesOf(p, clear) {
  const out = [];
  let [x, y, z] = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z] : [p.x, p.y, clear];
  for (const m of p.path) {
    const b = [m.x ?? x, m.y ?? y, m.z ?? z], q = { g: m.g, a: [x, y, z], b, f: m.f, s: m.s };
    if (m.g > 1) {
      const a0 = Math.atan2(y - m.cy, x - m.cx);
      let w = Math.atan2(b[1] - m.cy, b[0] - m.cx) - a0;
      if (m.g === 3) while (w <= 1e-9) w += TAU; else while (w >= -1e-9) w -= TAU;
      Object.assign(q, { cx: m.cx, cy: m.cy, a0, w, r: Math.hypot(x - m.cx, y - m.cy) });
      q.long = Math.hypot(q.r * w, b[2] - z);
    } else q.long = Math.hypot(b[0] - x, b[1] - y, b[2] - z);
    if (q.long > 1e-9) out.push(q);
    [x, y, z] = b;
  }
  return out;
}
const placeAt = (m, t) => (t <= 0 ? m.a : t >= 1 ? m.b : m.g > 1 ? [m.cx + m.r * Math.cos(m.a0 + m.w * t), m.cy + m.r * Math.sin(m.a0 + m.w * t), m.a[2] + (m.b[2] - m.a[2]) * t] : m.a.map((v, i) => v + (m.b[i] - v) * t));
/** the part of a move from t0 to t1, as a path has it */
function partOf(m, t0, t1) {
  const a = placeAt(m, t0), b = placeAt(m, t1), z = Math.abs(b[2] - a[2]) > 1e-9 ? { z: b[2] } : {}, more = { ...(m.f === undefined ? {} : { f: m.f }), ...(m.s === undefined ? {} : { s: m.s }) };
  // (an arc of a hair's length is nothing once its numbers are rounded, or comes out as a full turn)
  return m.g > 1 && m.r > 1e-3 && Math.abs(m.w) * (t1 - t0) * m.r > 3e-4 ? { g: m.g, x: b[0], y: b[1], cx: m.cx, cy: m.cy, ...more, ...z } : { g: Math.min(1, m.g), x: b[0], y: b[1], ...more, ...z };
}

/** a path with the short steps that lie in one straight line as one move */
export function joined(path, clear) {
  const out = [];
  let at = [0, 0, clear], run = null;                 // run: {from, u: its direction, long, m: the move so far}
  for (const m of path) {
    const to = [m.x ?? at[0], m.y ?? at[1], m.z ?? at[2]], d = to.map((v, i) => v - at[i]), l = Math.hypot(...d);
    if (run && m.g === 1 && m.f === run.m.f && m.s === run.m.s) {
      const e = to.map((v, i) => v - run.from[i]), t = e.reduce((s, v, i) => s + v * run.u[i], 0);
      if (t > run.long && Math.hypot(...e.map((v, i) => v - run.u[i] * t)) < 1e-6) { Object.assign(run, { long: t }); Object.assign(run.m, { x: to[0], y: to[1], z: to[2] }); at = to; continue; }
    }
    const q = { ...m };
    out.push(q);
    run = m.g === 1 && l > 1e-6 ? { from: at, u: d.map((v) => v / l), long: l, m: q } : null;
    at = to;
  }
  return out;
}

/** heights over a block: {map, g: its grid, highest(x, y, r): under a disc, cut(x, y, r, z)} */
export function heapOf({ min, max }, from, cells = 500) {
  const cell = Math.max(0.012, Math.max(max[0] - min[0], max[1] - min[1]) / cells), nx = Math.max(1, Math.round((max[0] - min[0]) / cell)), ny = Math.max(1, Math.round((max[1] - min[1]) / cell));
  const g = { nx, ny, cx: (max[0] - min[0]) / nx, cy: (max[1] - min[1]) / ny, X0: min[0], Y0: min[1] }, map = new Float32Array(nx * ny).fill(from);
  // (under a cutter smaller than a cell there is at least the one it stands on)
  const seen = (x, y, r, visit) => { rows(x, y, r, visit); const i = Math.floor((x - g.X0) / g.cx), j = Math.floor((y - g.Y0) / g.cy); if (r < 1.5 * Math.max(g.cx, g.cy) && i >= 0 && j >= 0 && i < nx && j < ny) visit(j * nx, i, i); };
  const rows = (x, y, r, visit) => {
    for (let j = Math.max(0, Math.ceil((y - r - g.Y0) / g.cy - 0.5)); j <= Math.min(ny - 1, Math.floor((y + r - g.Y0) / g.cy - 0.5)); j++) {
      const half = Math.sqrt(Math.max(0, r * r - (g.Y0 + (j + 0.5) * g.cy - y) ** 2));
      visit(j * nx, Math.max(0, Math.ceil((x - half - g.X0) / g.cx - 0.5)), Math.min(nx - 1, Math.floor((x + half - g.X0) / g.cx - 0.5)));
    }
  };
  return { map, g, cell: Math.max(g.cx, g.cy), seen,
    highest: (x, y, r) => { let h = -Infinity; seen(x, y, r, (o, i0, i1) => { for (let c = o + i0; c <= o + i1; c++) if (map[c] > h) h = map[c]; }); return h; },
    cut: (x, y, r, z) => rows(x, y, r, (o, i0, i1) => { for (let c = o + i0; c <= o + i1; c++) if (map[c] > z) map[c] = z; }) };
}

/**
 * The way round the part, or over its top, only as far as clamps let the cutter go: each piece begins in a ramp along itself, to and fro, where metal stands.
 * cuts: one after the other, their paths planned as if there were no clamps; o: {stock, from: the metal's top, clear, ramp: slope, guard}
 * -> '' or why there is nothing left of it. Their `at` is changed
 */
export function cutShort(cuts, { stock, from, clear, ramp, guard }) {
  const heap = heapOf(stock, from), { cell } = heap;
  for (const [n, c] of cuts.entries()) {
    const been = new Map();                      // the beginnings of its pieces: how deep it has been along each
    const R = c.tool.diameter / 2, inner = Math.max(0.5 * R, R - 2 * cell), ok = (q) => q[2] > clear - 1e-6 || !guard.some((g) => outOf(g, q[0], q[1]) < R + ROOM + 1e-4), whole = c.at;
    c.at = [];
    for (const p of whole) {
      if (!p.path) continue;
      const list = [];
      let run = null;
      for (const m of movesOf(p, clear)) {
        if (!m.g) { run = null; continue; }
        // where on this move the cutter may be
        const N = Math.max(1, Math.ceil(m.long / 0.02)), edge = (u, v) => { let [good, bad] = [u, v]; for (let i = 0; i < 20; i++) { const h = (good + bad) / 2; if (ok(placeAt(m, h))) good = h; else bad = h; } return good; };
        const put = (a, b) => { if ((b - a) * m.long < 1e-6) return; if (!run) list.push(run = []); run.push({ m, t0: a, t1: b, long: m.long * (b - a) }); };
        let t0 = ok(m.a) ? 0 : null;
        if (t0 === null) run = null;
        for (let i = 1; i <= N; i++) {
          const t = i / N, now = ok(placeAt(m, t));
          if (now && t0 === null) { t0 = edge(t, (i - 1) / N); run = null; } else if (!now && t0 !== null) { put(t0, edge((i - 1) / N, t)); t0 = null; run = null; }
        }
        if (t0 !== null) put(t0, 1);
      }
      const path = [], go = pen(path);
      for (const piece of list) {
        const long = piece.reduce((s, q) => s + q.long, 0);
        if (long < 0.02) continue;
        const [x, y, z] = placeAt(piece[0].m, piece[0].t0), way = [], most = Math.min(long, Math.max(1, 2 * c.tool.diameter));          // way: its beginning, in short steps
        let gone = 0;
        for (const q of piece) { const k = Math.max(1, Math.ceil(q.long / 0.015)); for (let i = 1; i <= k && gone < most - 1e-9; i++) { gone += q.long / k; way.push({ at: placeAt(q.m, q.t0 + (q.t1 - q.t0) * i / k), s: gone }); } }
        const high = heap.highest(x, y, R + cell), tail = way[way.length - 1].at, same = [x, y, tail[0], tail[1]].map((v) => v.toFixed(3)).join(' '), before = been.get(same) ?? Infinity;
        // (at rapid down to where it has been itself, else to over all that is near)
        const quick = (v) => go.up(Math.min(clear, Math.max(v, before < Infinity ? before : high) + 0.05));
        been.set(same, Math.min(before, Math.max(z, ...way.map((q) => q.at[2]))));
        if (Math.min(before, heap.highest(x, y, inner)) <= z + TOL) {
          go.up(clear);
          go.over(x, y);
          quick(z);
          go.down(z);
        } else {
          if (gone < 0.1) continue;                                   // no room to come down in: it stays for the other half
          // (from where the metal begins that is under it: down to that beside a wall at its feed, not in a ramp from the wall's top)
          const top = Math.min(clear, Math.min(before, Math.max(heap.highest(x, y, inner), ...way.map((q) => heap.highest(q.at[0], q.at[1], inner)))) + 0.02), need = (top - z) / ramp, pairs = Math.max(1, Math.ceil(need / 2 / gone - 1e-9)), reach = Math.min(gone, Math.max(0.1, need / 2 / pairs));
          const leg = way.filter((q) => q.s <= reach + 0.016), end = leg[leg.length - 1].s, all = 2 * pairs * end;
          go.up(clear);
          go.over(x, y);
          quick(top);
          go.down(top);
          for (let i = 0; i < pairs; i++) {
            const low = (s) => top + (z - top) * (2 * i * end + s) / all;
            for (const q of leg) go.line(q.at[0], q.at[1], 'ramp', Math.max(low(q.s), q.at[2]));
            for (const q of [...leg.slice(0, -1)].reverse()) go.line(q.at[0], q.at[1], 'ramp', Math.max(low(2 * end - q.s), q.at[2]));
            go.line(x, y, 'ramp', Math.max(low(2 * end), z));
          }
        }
        for (const q of piece) path.push(partOf(q.m, q.t0, q.t1));
        for (const q of piece) for (let i = 0, k = Math.max(1, Math.ceil(q.long / Math.max(cell, 0.15 * R))); i <= k; i++) { const at = placeAt(q.m, q.t0 + (q.t1 - q.t0) * i / k); heap.cut(at[0], at[1], R - 0.5 * cell, at[2]); }
        go.up(clear);
      }
      if (path.length) { const start = path.find((m) => m.x !== undefined); c.at.push({ ...p, path: joined(path, clear), x: start.x, y: start.y }); }
    }
    if (!c.at.length && !n) { c.at = whole.map(({ path, ...p }) => p); return 'the clamps stand all along it'; }
  }
  return '';
}

/** the clamps' places, each as far as the middle of the part: a way round it that is cut short by these leaves bridges from them to it */
export const bridges = (guard, b) => guard.map((g) => ({ ...g, ...(b && g.x1 < b.x0 ? { x1: (b.x0 + b.x1) / 2 } : {}), ...(b && g.x0 > b.x1 ? { x0: (b.x0 + b.x1) / 2 } : {}), ...(b && g.y1 < b.y0 ? { y1: (b.y0 + b.y1) / 2 } : {}), ...(b && g.y0 > b.y1 ? { y0: (b.y0 + b.y1) / 2 } : {}) }));
/** does all that is left of the part hang together with metal that one of these clamps stands on? low: no metal below that */
export function holds(clamps, { map, g }, want, low) {
  const seen = new Uint8Array(map.length), go = [], { nx, ny } = g;
  for (const b of clamps.map(boxOf)) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = g.X0 + (i + 0.5) * g.cx, y = g.Y0 + (j + 0.5) * g.cy; if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) go.push(j * nx + i); }
  while (go.length) { const c = go.pop(); if (seen[c] || map[c] <= low) continue; seen[c] = 1; const i = c % nx; if (i) go.push(c - 1); if (i < nx - 1) go.push(c + 1); if (c >= nx) go.push(c - nx); if (c < nx * (ny - 1)) go.push(c + nx); }
  let [all, on] = [0, 0];
  for (let c = 0; c < map.length; c++) if (want[c] > low && map[c] > low) { all += 1; on += seen[c]; }
  return on > 0.97 * all;
}

// ------------------------------------------------------------------ what the first half has left of a cut
/** where a cutter has been at feed: a test for a place, no higher there than it is asked for */
function trackOf(cut) {
  const cells = new Map(), W = 0.06, put = (i, j, s) => { const k = i * 1e5 + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s); };
  for (const p of cut.at) if (p.path) {
    let last = null;
    follow(p.start && p.start.x != null ? [{ g: 0, x: p.start.x, y: p.start.y, z: p.start.z }, ...p.path] : p.path, (m) => {
      const q = [m.x, m.y, m.z];
      if (m.g && last) { const s = [last, q], i0 = Math.floor(Math.min(last[0], q[0]) / W), i1 = Math.floor(Math.max(last[0], q[0]) / W), j0 = Math.floor(Math.min(last[1], q[1]) / W), j1 = Math.floor(Math.max(last[1], q[1]) / W); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) put(i, j, s); }
      last = q;
    }, 0.02);
  }
  return ([x, y, z]) => {
    const i = Math.floor(x / W), j = Math.floor(y / W);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const [p, q] of cells.get(a * 1e5 + b) || []) {
      const dx = q[0] - p[0], dy = q[1] - p[1], l = dx * dx + dy * dy, t = l > 1e-14 ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / l)) : p[2] < q[2] ? 0 : 1;
      if (Math.hypot(p[0] + dx * t - x, p[1] + dy * t - y) < 0.001 && p[2] + (q[2] - p[2]) * t < z + 0.0006) return true;
    }
    return false;
  };
}
/** the stretches of a path where it cuts, with a little before and behind; begun in the air. null: none of it; p itself, when it can't be told how it came there */
function stretches(p, R, cuts, { clear, high }) {
  const list = [];                                    // every place: {m, i: number of the move, t0, t, at, s: how far, on}
  let gone = 0;
  movesOf(p, clear).forEach((m, i) => { const N = Math.max(1, Math.ceil(m.long / 0.03)); for (let k = 1; k <= N; k++) { gone += m.long / N; const at = placeAt(m, k / N); list.push({ m, i, t0: (k - 1) / N, t: k / N, at, s: gone, on: m.g > 0 && cuts(at) }); } });
  const runs = [];
  list.forEach((q, n) => { if (!q.on) return; const last = runs[runs.length - 1]; if (last && q.s - list[last[1]].s < 1.5) last[1] = n; else runs.push([n, n]); });
  if (!runs.length) return null;
  const path = [], go = pen(path);
  let begins = null;
  for (const [n0, n1] of runs) {
    // back to where it is in the air, or to how it came there: from over everything
    let a = n0, b = n1, whole = false;
    while (a > 0 && list[n0].s - list[a - 1].s < BESIDE && list[a - 1].m.g) a -= 1;
    if (a === 0 || !list[a - 1].m.g) { whole = true; while (a > 0 && !(list[a].m.g === 0 && placeAt(list[a].m, list[a].t0)[2] > clear - 1e-6)) a -= 1; }
    while (b < list.length - 1 && list[b + 1].m.g && list[b + 1].s - list[n1].s < BESIDE) b += 1;
    const [x, y, z] = placeAt(list[a].m, list[a].t0);
    if (whole && z < clear - 1e-6) return p;
    go.up(clear);
    go.over(x, y);
    begins ||= [x, y];
    if (!whole) { go.up(Math.min(clear, Math.max(z, high(x, y, R) + 0.05))); go.down(z); }
    for (let k = a; k <= b;) { let e = k; while (e < b && list[e + 1].i === list[k].i) e += 1; path.push(partOf(list[k].m, list[k].t0, list[e].t)); k = e + 1; }
    go.up(clear);
  }
  const { start, ...rest } = p;
  return { ...rest, path, x: begins[0], y: begins[1] };
}
/** a way along an edge without the places where metal still stands beside it (bad), each stretch gone down to at its feed; p itself: it is all good, null: none of it */
export function without(p, bad, clear, top) {
  const list = [];
  movesOf(p, clear).forEach((m, i) => { const N = Math.max(1, Math.ceil(m.long / 0.03)); for (let k = 1; k <= N; k++) { const at = placeAt(m, k / N); list.push({ m, i, t0: (k - 1) / N, t: k / N, long: m.long / N, ok: m.g > 0 && !bad(at), cut: m.g > 0 }); } });
  if (list.every((q) => q.ok || !q.cut)) return p;
  const runs = [], path = [], go = pen(path);
  list.forEach((q, n) => { if (!q.ok) return; const last = runs[runs.length - 1]; if (last && last[1] === n - 1) { last[1] = n; last[2] += q.long; } else runs.push([n, n, q.long]); });
  for (const [a, b, long] of runs) {
    if (long < 0.15) continue;
    const [x, y, z] = placeAt(list[a].m, list[a].t0);
    go.up(clear);
    go.over(x, y);
    if (z < clear) { go.up(Math.min(clear, Math.max(z, top + 0.05))); go.down(z); }
    for (let k = a; k <= b;) { let e = k; while (e < b && list[e + 1].i === list[k].i) e += 1; path.push(partOf(list[k].m, list[k].t0, list[e].t)); k = e + 1; }
    go.up(clear);
  }
  const start = path.find((m) => m.x !== undefined);
  return start ? { ...p, path, x: start.x, y: start.y } : null;
}
/**
 * Of a plan's cuts what an earlier half has not cut. first: its plan, heap: the block as that leaves it, want: the part's height over its cells
 */
export function stillToCut(plan, first, heap, want, bottom) {
  const { map, g, seen, cell } = heap, { nx, ny } = g, sum = new Int32Array((nx + 1) * (ny + 1)), todo = new Uint8Array(nx * ny);
  const look = () => {
    for (let c = 0; c < map.length; c++) todo[c] = map[c] > Math.max(want[c], bottom) + TOL ? 1 : 0;
    for (let j = 0; j < ny; j++) for (let i = 0, row = 0; i < nx; i++) { row += todo[j * nx + i]; sum[(j + 1) * (nx + 1) + i + 1] = sum[j * (nx + 1) + i + 1] + row; }
  };
  const metal = ([x, y, z], R) => {
    const r = Math.max(0.5 * R, R - 0.5 * cell), at = (v, o, d, n) => Math.max(0, Math.min(n, Math.floor((v - o) / d))), [i0, i1, j0, j1] = [at(x - r, g.X0, g.cx, nx), at(x + r, g.X0, g.cx, nx - 1) + 1, at(y - r, g.Y0, g.cy, ny), at(y + r, g.Y0, g.cy, ny - 1) + 1];
    if (i1 <= i0 || j1 <= j0 || !(sum[j1 * (nx + 1) + i1] - sum[j0 * (nx + 1) + i1] - sum[j1 * (nx + 1) + i0] + sum[j0 * (nx + 1) + i0])) return false;
    let is = false;
    seen(x, y, r, (o, a, b) => { for (let c = o + a; c <= o + b && !is; c++) if (todo[c] && map[c] > z + TOL) is = true; });
    return is;
  };
  const made = first.cuts.filter((c) => !c.skip && !c.error && c.tool && c.at.length), key = (c, p) => `${c.kind} ${p.x.toFixed(3)} ${p.y.toFixed(3)} ${(c.d || c.tool.diameter).toFixed(3)} ${p.z.toFixed(3)}`, holes = new Set(made.filter((c) => HOLES.has(c.kind)).flatMap((c) => c.at.map((p) => key(c, p))));
  // a hole that the first half has made all of, one way or another
  const done = (first.holes || []).filter((h) => !(first.lost || []).includes(h) && made.some((c) => HOLES.has(c.kind) && c.kind !== 'spot' && c.at.some((p) => Math.hypot(p.x - h.x, p.y - h.y) < 1e-3))), out = [];
  look();
  for (const c of plan.cuts) {
    if (c.skip || c.error || !c.tool || !c.at.length) { out.push(c); continue; }
    const R = c.tool.diameter / 2;
    let at;
    if (HOLES.has(c.kind)) at = c.at.filter((p) => !holes.has(key(c, p)) && !done.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < 1e-3));
    else {
      const twins = made.filter((q) => q.key === c.key && q.tool.tool === c.tool.tool), tracks = twins.map((q) => (q.track ||= trackOf(q))), been = (q) => tracks.some((t) => t(q));
      if (WHOLE.has(c.kind)) at = c.at.filter((p) => !p.path || twins.every((q) => !q.at.some((o) => JSON.stringify(o.path) === JSON.stringify(p.path))));
      else at = c.at.map((p) => (p.path ? stretches(p, R, ROUGH.has(c.kind) ? (q) => !been(q) && metal(q, R) : (q) => !been(q), { clear: plan.clear, high: (x, y, r) => heap.highest(x, y, r + cell) }) : p)).filter(Boolean);
    }
    if (!at.length) continue;
    const { track, ...now } = { ...c, at };
    if (now.rect && at.some((p) => !c.at.includes(p))) now.rect = null;           // (the control's own cycle would make all of it again)
    out.push(now);
    stampCuts(map, g, [now], plan.now.max[2]);
    if (ROUGH.has(c.kind)) look();
  }
  return out;
}

// ------------------------------------------------------------------ where the second ones go
/** how a clamp stands on a piece with its inner end, as far in as TIP: {z: the metal's height there, flat: the share of its end that lies on that, area: how much that is, on: and how
 *  much of it is the part's, step: how much higher metal stands under the rest of it}. (Its other end is held up by whatever it is clamped with) */
const TIP = 0.5;
export function standsOn(c, heap, want, block) {
  const { map, g } = heap, b = boxOf(c), at = (v, o, d, n) => Math.max(0, Math.min(n, Math.round((v - o) / d))), mid = (a) => (block.min[a] + block.max[a]) / 2, a = c.w >= c.d ? 0 : 1, [lo, hi] = a ? ['y0', 'y1'] : ['x0', 'x1'], over = { ...b };
  over[lo] = Math.max(b[lo], block.min[a]);
  over[hi] = Math.min(b[hi], block.max[a]);
  const tip = { ...over }, inner = Math.abs(over[lo] - mid(a)) < Math.abs(over[hi] - mid(a)) ? lo : hi, long = Math.min(TIP, over[hi] - over[lo]);
  if (inner === lo) tip[hi] = tip[lo] + long; else tip[lo] = tip[hi] - long;
  const each = (q, visit) => { for (let j = at(q.y0, g.Y0, g.cy, g.ny); j < at(q.y1, g.Y0, g.cy, g.ny); j++) for (let i = at(q.x0, g.X0, g.cx, g.nx); i < at(q.x1, g.X0, g.cx, g.nx); i++) visit(j * g.nx + i); };
  let [z, high, flat, on] = [-Infinity, -Infinity, 0, 0];
  each(tip, (q) => { z = Math.max(z, map[q]); });
  each(tip, (q) => { if (map[q] > z - 0.004) { flat += 1; if (want[q] > -Infinity) on += 1; } });
  each(over, (q) => { high = Math.max(high, map[q]); });
  const cell = g.cx * g.cy, all = (tip.x1 - tip.x0) * (tip.y1 - tip.y0);
  return { z, flat: long > 0 && all > 0 ? flat * cell / all : 0, area: flat * cell, on: on * cell, step: high - z };
}
const apart = (a, b, room = ROOM) => { const [p, q] = [boxOf(a), boxOf(b)]; return p.x0 > q.x1 + room || p.x1 < q.x0 - room || p.y0 > q.y1 + room || p.y1 < q.y0 - room; };
/** o: {block, part: its box, size, mm, first: the clamps there are, loose: the part has come off its rim when all is cut, free(box): nothing is left to cut there, heap, want, bottom}
 *  -> places for clamps on at least two sides, or null */
export function secondPlaces({ block, part, size, mm, first, loose, free, heap, want, bottom }) {
  const [wide, long] = size, k = mm ? 25.4 : 1, fine = (mm ? 1 : 0.05) / k, step = STEP[mm ? 'mm' : 'inch'] / k, grid = (v) => Math.round(v / fine) * fine, span = [0, 1].map((a) => block.max[a] - block.min[a]), near = Math.max(0.08, 0.5 * (block.max[2] - bottom));
  const sides = [{ a: 0, end: 'min', out: -1 }, { a: 0, end: 'max', out: 1 }, { a: 1, end: 'min', out: -1 }, { a: 1, end: 'max', out: 1 }].map((s) => {
    const across = 1 - s.a, edge = block[s.end][s.a], rim = Math.max(0, (edge - part[s.end][s.a]) * s.out), list = [], most = Math.min(0.45 * span[s.a], Math.max(0.3 * span[s.a], rim + 0.5), long);
    for (const bite of [...new Set([1, 0.75, 0.5, 0.375, rim + 0.75, rim + 0.5, rim + 0.35, rim + 0.25].map((v) => +v.toFixed(3)))].filter((v) => v < most + 1e-6 && v > 0.24)) for (let t = block.min[across] + Math.min(span[across], wide) / 2; t <= block.max[across] - Math.min(span[across], wide) / 2 + 1e-6; t += step) {
      const u = grid(t), v = grid(edge - s.out * bite + s.out * long / 2), c = { x: s.a ? u : v, y: s.a ? v : u, z: block.max[2], w: s.a ? wide : long, d: s.a ? long : wide, h: size[2] };
      if (!first.every((o) => apart(c, o))) continue;
      const on = standsOn(c, heap, want, block);
      if (on.flat < 0.75 || on.step > 0.13 || on.z < block.max[2] - near || on.area < 0.15 * wide || (loose && on.on < 0.15 * wide) || !free(boxOf(c))) continue;
      list.push({ ...c, t: u, grip: Math.min(0.75, (loose ? on.on : on.area) / wide) });
    }
    return { ...s, across, list };
  });
  const big = Math.max(...span) > 6, n = (l) => Math.max(1, Math.round(l / 10)), along = span[0] >= span[1];
  const ways = [...(big ? [[n(span[1]), n(span[1]), n(span[0]), n(span[0])]] : []), ...(along ? [[1, 1, 0, 0], [0, 0, 1, 1]] : [[0, 0, 1, 1], [1, 1, 0, 0]]), [0, 0, 2, 2], [2, 2, 0, 0], [1, 1, 1, 0], [1, 1, 0, 1], [1, 0, 1, 1], [0, 1, 1, 1], [1, 0, 1, 0], [1, 0, 0, 1], [0, 1, 1, 0], [0, 1, 0, 1]];
  for (const w of ways) {
    const got = [];
    let good = true;
    sides.forEach((s, i) => { for (let q = 0; q < w[i] && good; q++) {
      const middle = block.min[s.across] + span[s.across] * (q + 0.5) / w[i], best = s.list.filter((c) => got.every((o) => apart(c, o))).reduce((m, c) => { const v = Math.abs(c.t - middle) - 2 * c.grip; return !m || v < m.v ? { c, v } : m; }, null);
      if (best) got.push(best.c); else good = false;
    } });
    if (good && got.length) return got.map(({ t, grip, ...c }) => c);
  }
  return null;
}

/** where the first ones go when the rim is too narrow for them to be out of the way: at the block's edges, where the least is cut. all: the plan without any; null: nowhere */
export function firstPlaces(at, all) {
  for (const leave of [['face', 'outline', 'edge', 'trim', 'broken', 'bevel', 'chamfer'], ['face', 'outline', 'edge', 'trim', 'broken', 'bevel', 'chamfer', 'surface', 'bulk', 'pocket', 'rest', 'walls']]) { const { list } = placeClamps({ ...at, on: true, free: freeOf(all, leave) }); if (list) return list; }
  return null;
}
// ------------------------------------------------------------------ the stop between them, in words
/** what the machine says while it waits, in lines no longer than this */
export function stopWords(second, mm, wide = 0) {
  const all = ['Put the clamps at the second places:', ...second.map((c, i) => `${placeOf(c, mm)}${i < second.length - 1 ? ',' : '.'}`), 'Tighten them,', 'then take the first ones off,', 'one after the other,', 'never all at once'], out = [''];
  for (const t of all) if (!wide || (out[out.length - 1] + t).length + 1 <= wide) out[out.length - 1] += `${out[out.length - 1] ? ' ' : ''}${t}`; else out.push(t);
  return out;
}
/** the lines where a program waits for them, null: none. gcode: its G-code -> {from, to}. to: its M0; from: the last move before that, with the spindle off.
 *  A machine that waits says it is on that one: the M0 itself moves nothing */
export function stopLines(gcode) {
  const all = String(gcode || '').split('\n'), said = all.findIndex((l) => /put the clamps at the second places/i.test(l)), to = said < 0 ? 0 : all.findIndex((l, i) => i > said && i < said + 40 && /^\s*(?:N\d+\s*)?M0?0(?!\d)/i.test(l)) + 1;
  if (!to) return null;
  let from = said + 1;
  for (let i = said - 1; i >= 0; i--) { const l = all[i].replace(/\([^)]*\)|;.*$/g, '').replace(/^\s*N\d+/i, '').trim(); if (/^G0?[01]\b.*[XYZ]/i.test(l)) from = i + 1; else if (l) break; }
  return { from, to };
}
/** the line of its M0, 0: none */
export const stopLine = (gcode) => (stopLines(gcode) || { to: 0 }).to;
/** where the tool waits meanwhile: over the corner of the block that is farthest from all clamps */
export function aside(plan) {
  const { min, max } = plan.now, all = [...plan.held, ...plan.second].map(boxOf), far = (p) => Math.min(...all.map((b) => outOf(b, p.x, p.y)));
  return [min[0], max[0]].flatMap((x) => [max[1], min[1]].map((y) => ({ x, y }))).reduce((a, p) => (far(p) > far(a) + 1e-6 ? p : a));
}

// ------------------------------------------------------------------ both halves
/** plan(held): the plan with these clamps; first: those of the first half; asked: {at: [[x, y], ...], or null: they are put by themselves}; o: {res, setup, part: its box {min, max}, size, mm}
 *  -> one plan of both: its cuts have half: 2 from the stop on, plan.second: the clamps there; without that when nothing is gained by it, and why is in its warnings */
export function planMoved(plan, first, asked, { res, setup, part, size, mm }) {
  let a = plan(first);
  const alone = (why) => ({ ...a, left: a.look(a, a.guard), warnings: [...a.warnings, why] });
  if (a.errors.length || !a.cuts.some((c) => !c.skip)) return a;
  if (!a.blocked) return alone('The clamps are in the way of nothing, so they stay where they are');
  const { now } = a, v = viewOf(res, setup), bottom = Math.max(now.min[2], v.bottom), after = () => { const h = heapOf(now, now.max[2]); stampCuts(h.map, h.g, a.cuts, now.max[2]); return h; }, low = now.min[2] + 0.004;
  let heap = after();
  const { g } = heap, want = new Float32Array(g.nx * g.ny).fill(-Infinity);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
    const x = g.X0 + (i + 0.5 + p) * g.cx, y = g.Y0 + (j + 0.5 + q) * g.cy;
    if (x > v.X0 && x < v.X1 && y > v.Y0 && y < v.Y1) want[j * g.nx + i] = Math.max(want[j * g.nx + i], v.height[v.cellAt(x, y)]);
  }
  // cut loose all round before the stop it would lie there with nothing on it: bridges to the clamps stay for the second half
  if (!holds(first, heap, want, low)) {
    const b = plan(first, { bridge: true });
    if (!b.errors.length && b.blocked) { a = b; heap = after(); }
    if (a !== b || !holds(first, heap, want, low)) return alone('The clamps would not hold the part until they are moved, so they stay where they are. Put them on the part itself, or where the rim is narrower');
  }
  let list = asked.at && asked.at.map(([x, y]) => clampOn(x, y, size, now));
  if (!list) {
    const all = plan([]), left = stillToCut(all, a, after(), want, bottom).filter((c) => !c.skip && !c.error && c.at.length);
    // (tabs, or what stays under the vise's side, hold the part in its rim)
    const loose = [...a.cuts, ...left].some((c) => c.kind === 'outline' && !c.skip && !c.error) && !all.cuts.some((c) => c.kind === 'outline' && [...c.notes].some((t) => /tabs /.test(t))) && !(all.low > bottom + 0.01);
    if (!left.length) return alone('Nothing more could be cut with the clamps at other places, so they stay where they are');
    const o = { block: now, part, size, mm, first, loose, heap, want, bottom };
    // where the top is still to come off: the cutter that did the rest of it has to get there past them, and else what is left is not of the most use
    const facing = a.cuts.find((c) => c.kind === 'face' && !c.skip && !c.error && c.tool), room = ROOM + 0.02 + (facing ? 0.3 * facing.tool.diameter : 0), high = [], m = a.margin || Infinity;
    if (facing) for (let j = 0; j < g.ny; j += 3) for (let i = 0; i < g.nx; i += 3) { const x = g.X0 + (i + 0.5) * g.cx, y = g.Y0 + (j + 0.5) * g.cy; if (heap.map[j * g.nx + i] > part.max[2] + TOL && x > part.min[0] - m && x < part.max[0] + m && y > part.min[1] - m && y < part.max[1] + m) high.push([x, y]); }
    const bare = (b) => high.every(([x, y]) => outOf(b, x, y) > room), edges = ['broken', 'bevel', 'chamfer'];
    for (const [leave, top] of [[[], true], [edges, true], [[], false], [edges, false], [[...edges, 'outline', 'edge', 'trim'], true], [[...edges, 'outline', 'edge', 'trim'], false]]) {
      if ((!top && !high.length) || (leave.length && !left.some((c) => c.kind !== 'face' && !leave.includes(c.kind)) && !(top && high.length))) continue;
      const free = freeOf({ cuts: left, clear: all.clear }, ['face', ...leave]);
      list = secondPlaces({ ...o, free: (b) => (!top || bare(b)) && free(b) });
      if (list) break;
    }
    if (!list) return alone('There is no second place for the clamps, where they would hold it and nothing is left to cut. Put them by hand, or take a bigger block');
  }
  // when the first half has faced what the second ones stand on, all of the top is off once this one has faced the rest: that is looked at in the map
  const flat = (p) => {
    const face = (q) => q.kind === 'face' && !q.skip && !q.error && q.tool, c = p.cuts.find(face), h = heapOf(now, now.max[2]);
    if (!c) return false;
    // (their cutters a little smaller than they are: a ridge between two cells of the map would not be seen)
    stampCuts(h.map, g, [...a.cuts.filter(face), c].map((q) => ({ ...q, tool: { ...q.tool, diameter: q.tool.diameter - 3 * h.cell } })), now.max[2]);
    stampCuts(h.map, g, a.cuts.filter((q) => !face(q)), now.max[2]);
    const m = p.margin || Infinity;
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const x = g.X0 + (i + 0.5) * g.cx, y = g.Y0 + (j + 0.5) * g.cy; if (h.map[j * g.nx + i] > part.max[2] + TOL && x > part.min[0] - m && x < part.max[0] + m && y > part.min[1] - m && y < part.max[1] + m) return false; }
    return true;
  };
  let b = now.max[2] - part.max[2] > 0.002 && a.cuts.some((c) => c.kind === 'face' && !c.skip && !c.error) ? plan(list, { faced: true }) : null;
  if (!b || !flat(b)) b = plan(list);
  const cuts2 = stillToCut(b, a, after(), want, bottom), gained = cuts2.filter((c) => !c.skip && !c.error && c.at.length);
  // on what they really stand, for whoever puts them there
  const under = list.map((c) => standsOn(c, heap, want, now)), second = list.map((c, i) => ({ ...c, z: under[i].z > -Infinity ? under[i].z : c.z }));
  const nothing = under.map((u) => !(u.z > low));
  if (nothing.every(Boolean)) return { ...a, left: [], errors: [...a.errors, 'None of the second clamps stands on the plate: at the stop there is no metal under them any more'] };
  if (!gained.length) return alone('With the clamps at the second places nothing more is cut, so they stay where they are');
  const cuts1 = a.cuts.filter((c) => !c.skip || !cuts2.some((q) => q.key === c.key)), did = new Set(cuts1.filter((c) => !c.skip && !c.error).map((c) => c.key)), cuts = [...cuts1, ...cuts2.filter((c) => !c.skip || !did.has(c.key)).map((c) => ({ ...c, half: 2 }))];
  // (tabs, or what stays at the bottom, hold the part in its rim. Without them it comes loose when its way round is cut)
  const free = cuts.some((c) => c.kind === 'outline' && !c.skip) && !cuts.some((c) => c.kind === 'outline' && !c.skip && [...c.notes].some((t) => /tabs /.test(t))) && !((a.low ?? b.low) > bottom + 0.01), last = after();
  stampCuts(last.map, g, cuts2, now.max[2]);
  const falls = (free && !under.some((u) => u.on > 0.1 * size[0])) || !holds(second, last, want, low);
  if (!holds(second, heap, want, low)) return asked.at ? { ...a, left: [], errors: [...a.errors, 'The second clamps do not hold the part: they stand on metal that is cut off from it. Put them on the part itself'] } : alone('There is no second place where the clamps would hold the part, so they stay where they are. Put them by hand, or take a bigger block');
  // what neither of them gets to
  const got = new Set(gained.map((c) => c.key)), said = new Set([...a.said, ...b.said].map((s) => s.text)), lost = a.lost.filter((h) => b.lost.includes(h));
  const still = b.said.filter((s) => (s.hole ? lost.includes(s.hole) : s.key ? !did.has(s.key) && !got.has(s.key) : a.said.some((q) => q.text === s.text))).map((s) => s.text);
  const stands = second.flatMap((c, i) => { const at = `The second clamp at ${placeOf(c, mm)}`, near = first.find((o) => !apart(c, o, 0)); return [...(nothing[i] ? [`${at} has nothing under it: it is cut through there, or beside the plate`] : under[i].flat < 0.6 || under[i].step > 0.2 ? [`${at} stands on a step or a hole: it may not hold there`] : []), ...(near ? [`${at} is where the first one at ${placeOf(near, mm)} still stands: put it beside that`] : [])]; }).concat(falls ? ['None of the second clamps stands on the part itself, and it comes loose when the last of the way round it is cut'] : []);
  if (!falls) for (const c of cuts) c.notes = new Set([...c.notes].filter((t) => !/^nothing holds the part/.test(t)));
  const whole = { ...a, cuts, errors: [...new Set([...a.errors, ...b.errors])], warnings: [...new Set([...still, ...stands, ...a.warnings.filter((w) => !said.has(w) && b.warnings.includes(w))])], handTaps: [...a.handTaps, ...b.handTaps.filter((t) => !a.handTaps.some((q) => q.x === t.x && q.y === t.y))],
    clear: Math.max(a.clear, b.clear), done: null, lost, blocked: still.length > 0, margin: Math.max(a.margin, b.margin), low: a.low ?? b.low, tabbed: a.tabbed || b.tabbed, floor: Math.min(a.floor, b.floor),
    ground: { ...a.ground, guard: [...a.ground.guard, ...b.ground.guard], clamps: Math.max(a.ground.clamps, b.ground.clamps) }, second };
  whole.left = a.look(whole, [...a.guard, ...b.guard]);
  return whole;
}
