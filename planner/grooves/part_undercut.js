// part_undercut.js - straight slots that are wider below than at their mouth, cut from above with a cutter that is wider than its
// neck: T-slots, dovetail slots, and grooves in an upright wall. First they are found on the finished part, then their cuts are
// planned. The mouth is a pocket like any other and is cleared before. The cutter goes down where there is nothing, beside the block or in
// a hole or pocket that is wide enough, and comes in from there at feed: along the middle, then along the two sides, and out again.
// Lengths are inches in the setup's program coordinates. No page and no GPU here (tested with node --test).
//
// Every move is held against the finished part before it is given away: at each height the cutter's own radius there, and its neck
// against all that stands over its head.
import { heightsAt } from '../holes/part_holes.js';
import { setupFrame } from '../part_geom.js';
import { viewOf, nearShadow, follow } from '../pockets/part_pockets.js';
import { distance, withBox, least, most } from '../pockets/part_offset.js';
import { outOf } from '../outside/part_outline.js';
import { neckOf } from '../tools/part_reach.js';
import { exact } from '../part_shelf.js';
import { wayDone } from '../part_tally.js';

const E = 1e-3, SAME = 1.5e-3;      // beside a face, and what counts as the same place
const LEAST = 0.008, LOW = 0.028;   // what hangs over by less is no slot, and none is lower
const FREE = 0.004;                 // between the cutter's neck and the slot's mouth
const BESIDE = 0.1;                 // how far beside the block it goes down
const EDGES = 0.35;                 // a dovetail cutter's edges are taken to be this much of its diameter high when nothing is said
const THIN = 0.003;                 // a head that is thinner than the slot by no more goes through once, along the floor
const deg = (a) => a * 180 / Math.PI, tanOf = (a) => Math.tan(a * Math.PI / 180), near = (a, b) => a === b || Math.abs(a - b) < SAME;

// ------------------------------------------------------------------ finding them
const way = (dx, dy) => `${Math.round(dx * 1e5)} ${Math.round(dy * 1e5)}`, known = (v, dx, dy) => v.alongs.has(way(dx, dy));
const turned = [];          // the last few: a plate with a hundred round holes is looked at along seventy directions, and from every side
export const TURNED = 4;
/** the skin turned that way: {over: s, z, t of each corner, along: t, z, s} */
export function turnedTo(v, dx, dy) {
  const key = way(dx, dy), { tri } = v, k = turned.findIndex((p) => p.tri === tri && p.key === key);
  let q = turned[k];
  if (q) turned.splice(k, 1); else {
    q = { tri, key, over: new Float64Array(tri.length), along: new Float64Array(tri.length) };
    for (let i = 0; i < tri.length; i += 3) {
      const s = tri[i] * dx + tri[i + 1] * dy, t = tri[i + 1] * dx - tri[i] * dy;
      q.over[i] = s; q.over[i + 1] = tri[i + 2]; q.over[i + 2] = t;
      q.along[i] = t; q.along[i + 1] = tri[i + 2]; q.along[i + 2] = s;
    }
  }
  turned.push(q);
  if (turned.length > TURNED) turned.shift();
  return q;
}
/** the part's skin seen along a level direction: s runs along it, t across it to the left */
function frameOf(v, dx, dy) {
  v.alongs ||= new Map();
  const key = way(dx, dy);
  if (!v.alongs.has(key)) {
    const { tri } = v;
    let [s0, s1] = [Infinity, -Infinity];
    for (let i = 0; i < tri.length; i += 3) {
      const s = tri[i] * dx + tri[i + 1] * dy;
      if (s < s0) s0 = s;
      if (s > s1) s1 = s;
    }
    const hits = (which) => (a, b) => heightsAt(turnedTo(v, dx, dy)[which], a, b).sort((p, q) => p - q).filter((h, i, l) => !i || h - l[i - 1] > 1e-7);
    v.alongs.set(key, { dx, dy, s0, s1, across: hits('over'), length: hits('along'), st: (x, y) => [x * dx + y * dy, y * dx - x * dy], xy: (s, t) => [s * dx - t * dy, s * dy + t * dx] });
  }
  return v.alongs.get(key);
}
/** the free stretch round a place on a line that goes through the skin at these places; null: it is in the metal */
const stretch = (hits, at) => (hits.filter((h) => h > at).length % 2 ? null : [Math.max(-Infinity, ...hits.filter((h) => h < at)), Math.min(Infinity, ...hits.filter((h) => h > at))]);

/** one side of such a slot, from a face that looks down: {F, side: 1 or -1 (the metal is to the left or right of F), alpha: 0 for a flat ceiling, else the
 *  wall's angle over the floor, floor, roof: heights, deep: how far it goes across at the floor, lip: where the mouth's wall is, other: the wall across the mouth, far: the one across below it,
 *  from, to: along it, gaps: where nothing is over it in between, open: [at its beginning, at its end], wide: places where it goes on further in} or null */
function halfOf(v, f, p, n, dx, dy, again = false) {
  const F = frameOf(v, dx, dy), [s, t] = F.st(p[0], p[1]), nt = n[1] * dx - n[0] * dy, flat = n[2] < -0.9999;
  const under = heightsAt(v.tri, p[0] + n[0] * E, p[1] + n[1] * E).filter((h) => h < p[2] - (flat ? E : 0)), floor = Math.max(-Infinity, ...under);
  if (floor === -Infinity) return null;
  const roof = flat ? p[2] : f.hi, h = roof - floor, e = Math.min(2e-3, h / 8);
  if (h < LOW) return null;
  const up = (a, b, z) => heightsAt(v.tri, ...F.xy(a, b)).filter((q) => q > z);
  let side, deep, lip, alpha = 0, far, at = () => deep;
  if (flat) {
    const levels = [floor + e, (floor + roof) / 2, roof - e].map((z) => stretch(F.across(s, z), t)), over = F.across(s, roof + e);
    if (levels.some((g) => !g) || over.filter((q) => q > t).length % 2 === 0) return null;
    const b0 = Math.max(-Infinity, ...over.filter((q) => q < t)), b1 = Math.min(Infinity, ...over.filter((q) => q > t)), left = b1 >= levels[2][1] - SAME, right = b0 <= levels[2][0] + SAME;
    if (left === right) return null;                               // a tunnel, or a bridge over it
    side = left ? 1 : -1;
    const walls = levels.map((g) => g[left ? 1 : 0]);
    deep = walls[1];
    if (!Number.isFinite(deep) || walls.some((w) => Math.abs(w - deep) > SAME)) return null;
    lip = left ? b0 : b1;
    far = levels[1][left ? 0 : 1];
  } else {
    alpha = deg(Math.atan2(Math.abs(nt), -n[2]));
    if (alpha < 30 || alpha > 80 || Math.abs(f.lo - floor) > 0.004) return null;
    side = nt < 0 ? 1 : -1;
    at = (z) => t + side * (p[2] - z) / tanOf(alpha);
    deep = at(floor);
    lip = at(roof);
    for (const z of [roof - e, (floor + roof) / 2, floor + e]) { const g = stretch(F.across(s, z), at(z) - side * 0.004); if (!g || Math.abs(g[side > 0 ? 1 : 0] - at(z)) > SAME) return null; far = g[side > 0 ? 0 : 1]; }
  }
  if (Math.abs(deep - lip) < LEAST) return null;
  // the mouth over it: open to the top, and how wide
  const above = flat || roof < v.topZ - 2 * e && !alpha, mouth = stretch(F.across(s, above ? roof + e : roof - 3e-4), lip - side * (above ? 2e-3 : 5e-3));
  if (!mouth) return null;
  const other = mouth[side > 0 ? 0 : 1], room = Math.abs(lip - other);
  if (room < 0.03 || up(s, lip - side * Math.min(0.01, room / 2), roof + e).length) return null;
  // the floor is flat right into the corner
  for (const q of [...(flat ? [deep - side * 3e-3] : []), (deep + lip) / 2, lip + side * 1e-3]) if (Math.abs(Math.max(-Infinity, ...heightsAt(v.tri, ...F.xy(s, q)).filter((z) => z < floor + h / 3)) - floor) > SAME) return null;
  // how far it goes along
  const zq = flat ? (floor + roof) / 2 : floor + 0.3 * h, tq = lip + 0.55 * (at(zq) - lip), run = stretch(F.length(tq, zq), s), over = flat ? roof : p[2] - side * (tq - t) * tanOf(alpha);
  if (!run) return null;
  const [a, b] = [Math.max(run[0], F.s0), Math.min(run[1], F.s1)], covered = (q) => Math.abs(Math.min(Infinity, ...up(q, tq, zq)) - over) < SAME;
  const N = Math.max(8, Math.min(400, Math.ceil((b - a) / 0.02))), all = Array.from({ length: N }, (_q, i) => a + (b - a) * (i + 0.5) / N), is = all.map(covered);
  const edge = (yes, no) => { for (let i = 0; i < 24; i++) { const m = (yes + no) / 2; if (covered(m)) yes = m; else no = m; } return yes; };
  const first = is.indexOf(true), last = is.lastIndexOf(true);
  if (first < 0) return null;
  const from = first ? edge(all[first], all[first - 1]) : a, to = last < N - 1 ? edge(all[last], all[last + 1]) : b, gaps = [];
  for (let i = first; i < last; i++) if (is[i] && !is[i + 1]) { let j = i + 1; while (!is[j]) j += 1; gaps.push([edge(all[i], all[i + 1]), edge(all[j], all[j - 1])]); }
  const wide = [], thin = [], right = [];
  for (let i = first; i <= last; i++) {
    if (!is[i]) continue;
    const g = stretch(F.across(all[i], zq), tq), d = g ? side * (g[side > 0 ? 1 : 0] - at(zq)) : 0;
    (!g || d < -SAME ? thin : right).push(i);
    if (d > SAME && up(all[i], deep + side * 0.01, zq).length) wide.push([all[i], deep + side * 0.01, d]);
  }
  // seen from a place in its round end, it is deeper further on: that is where it is measured
  if (flat && wide.length > 2 && !again) { const [q] = wide[wide.length >> 1], r = halfOf(v, f, [...F.xy(q, lip + side * 0.3 * Math.abs(deep - lip)), roof], n, dx, dy, true); if (r && Math.abs(r.deep - r.lip) > Math.abs(deep - lip) && !r.wide.length) return r; }
  // (it may get narrower at its round ends only)
  if (right.length < 3 || thin.some((i) => i > right[0] && i < right[right.length - 1])) return null;
  // at its lip it goes on a little further than in the middle, where its end is round
  const rim = stretch(F.length(lip + side * 0.06 * Math.abs(deep - lip), zq), s), ends = [from, to].map((q, i) => (rim && Math.abs(rim[i] - q) < 1 ? (i ? Math.max(q, rim[1]) : Math.min(q, rim[0])) : q));
  return { F, side, alpha, floor, roof, deep, lip, other, far, from, to, ends, gaps, wide, open: [a <= F.s0 + 1e-6 || a < from - 0.02, b >= F.s1 - 1e-6 || b > to + 0.02] };
}

const found = new WeakMap();
/** The undercut slots that a setup's cutter can get into from above: [{type: 'tee' | 'dovetail' | 'groove', F, floor, roof, alpha, lo, hi: the walls at the floor (a
 *  groove has one: the other is where the free place ends), n0, n1: the mouth's walls, side: 0 for both, from, to, gaps, open}] */
export function undercutsOf(res, setup) {
  if (!found.has(res)) found.set(res, new Map());
  const mine = found.get(res), key = JSON.stringify([setup.face, setup.origin]);
  if (!mine.has(key)) mine.set(key, look(res, setup));
  return mine.get(key);
}
function look(res, setup) {
  const v = viewOf(res, setup), { tri } = v, halves = [];
  for (const f of v.faces) {
    if (f.type !== 'PLANE' || f.lo < v.bottom + LEAST || halves.length > 400) continue;
    // its triangles say how it lies, and give places on it
    let all = 0;
    const some = [];
    for (let i = f.t0 * 9; i < (f.t0 + f.t) * 9; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = tri.subarray(i, i + 9), m = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)], l = Math.hypot(...m);
      all += l / 2;
      // (not its very middle: a line through that may run along an edge)
      if (l > 1e-9) some.push({ l, n: m.map((q) => q / l), p: [0, 1, 2].map((j) => 0.3371 * tri[i + j] + 0.3292 * tri[i + 3 + j] + 0.3337 * tri[i + 6 + j]) });
    }
    if (!some.length || all < 5e-4) continue;
    some.sort((a, b) => b.l - a.l);
    const { n } = some[0];
    if (n[2] > -0.1) continue;
    // beside it there has to be a place that is open down to under it
    const [xs, ys] = [0, 1].map((a) => { const q = f.pts.map((r) => r[a]); return [least(q), most(q)]; }), cell = (x, y) => { const c = v.cellAt(x, y); return [c % v.nx, Math.floor(c / v.nx)]; }, [i0, j0] = cell(xs[0], ys[0]), [i1, j1] = cell(xs[1], ys[1]);
    let open = false;
    for (let j = Math.max(0, j0 - 2); j <= Math.min(v.ny - 1, j1 + 2) && !open; j++) for (let i = Math.max(0, i0 - 2); i <= Math.min(v.nx - 1, i1 + 2) && !open; i++) open = v.height[j * v.nx + i] < f.lo - LEAST;
    if (!open && xs[0] > v.X0 + E && xs[1] < v.X1 - E && ys[0] > v.Y0 + E && ys[1] < v.Y1 - E) continue;
    const flat = n[2] < -0.9999, ways = [];
    if (!flat) { const l = Math.hypot(n[0], n[1]); ways.push([-n[1] / l, n[0] / l]); } else {
      // along the longest of its edges, or square to that
      const edges = new Map(), long = new Map();
      for (let q = f.t0 * 3; q < (f.t0 + f.t) * 3; q += 3) for (let i = 0; i < 3; i++) { const [a, b] = [res.tris[q + i], res.tris[q + (i + 1) % 3]], k = a < b ? `${a} ${b}` : `${b} ${a}`; if (edges.has(k)) edges.delete(k); else edges.set(k, [f.pts[a], f.pts[b]]); }
      for (const [a, b] of edges.values()) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) continue; let [x, y] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; if (x < -1e-9 || (Math.abs(x) < 1e-9 && y < 0)) [x, y] = [-x, -y]; const k = `${Math.round(x * 1e4)} ${Math.round(y * 1e4)}`, was = long.get(k) || { x, y, l: 0 }; was.l += l; long.set(k, was); }
      const best = [...long.values()].sort((a, b) => b.l - a.l)[0];
      if (best) ways.push([best.x, best.y], [-best.y, best.x]);
    }
    // (where two of them cross a ceiling belongs to both)
    for (const { p } of some.slice(0, flat ? 6 : 1)) for (let [x, y] of ways) {
      if (x < -1e-9 || (Math.abs(x) < 1e-9 && y < 0)) [x, y] = [-x, -y];
      // (a part with faces in very many directions is no plate with slots, and each takes its time)
      if (v.alongs && v.alongs.size > 24 && !known(v, x, y)) continue;
      const h = halfOf(v, f, p, n, Math.abs(x) < 1e-9 ? 0 : x, Math.abs(y) < 1e-9 ? 0 : y);
      if (!h || h.to - h.from < LEAST) continue;
      if (!halves.some((q) => q.F === h.F && q.side === h.side && near(q.deep, h.deep) && near(q.floor, h.floor) && near(q.roof, h.roof) && near(q.lip, h.lip) && q.from <= h.from + SAME && q.to >= h.to - SAME)) halves.push(h);
    }
  }
  // two that look at each other are one slot
  const out = [], used = new Set(), within = (q, x, y) => { const [s, t] = q.F.st(x, y); return s > q.from - 0.01 && s < q.to + 0.01 && t > q.lo - SAME && t < q.hi + SAME; };
  /** is the mouth wide enough for a cutter to go down in it? Then its two sides are grooves in two walls */
  const wideMouth = (mouth, over) => mouth > 2 * over + 0.25;
  for (const a of halves.filter((q) => q.side > 0 && (q.alpha || !wideMouth(Math.abs(q.lip - q.other), Math.abs(q.deep - q.lip))))) {
    const b = halves.find((q) => q.side < 0 && !used.has(q) && q.F === a.F && near(q.floor, a.floor) && near(q.roof, a.roof) && Math.abs(q.alpha - a.alpha) < 0.2 && near(q.lip, a.other) && near(q.other, a.lip) && Math.min(q.to, a.to) - Math.max(q.from, a.from) > 0.5 * Math.min(q.to - q.from, a.to - a.from));
    if (!b) continue;
    used.add(a).add(b);
    out.push({ type: a.alpha ? 'dovetail' : 'tee', side: 0, F: a.F, floor: a.floor, roof: a.roof, alpha: a.alpha, lo: b.deep, hi: a.deep, n0: b.lip, n1: a.lip, from: Math.min(a.from, b.from), to: Math.max(a.to, b.to), ends: [Math.min(a.ends[0], b.ends[0]), Math.max(a.ends[1], b.ends[1])], gaps: a.gaps, open: [0, 1].map((i) => a.open[i] && b.open[i]), wide: [...a.wide, ...b.wide] });
  }
  const corners = [[v.X0, v.Y0], [v.X1, v.Y0], [v.X0, v.Y1], [v.X1, v.Y1]];
  for (const a of halves) {
    if (used.has(a) || a.alpha) continue;                      // (one slanted wall alone: no cutter's way in is known for it)
    const h = a.roof - a.floor, left = a.side > 0, [mx, my] = a.F.xy((a.from + a.to) / 2, (a.lip + a.deep) / 2);
    // (a slot's end, seen from outside, is none; and no cutter reaches in further than this)
    if (Math.abs(a.deep - a.lip) > 1.1 || out.some((q) => { if (q.side || !near(q.floor, a.floor)) return false; const [s, t] = q.F.st(mx, my), more = 0.2 * (q.hi - q.lo); return s > q.ends[0] - more && s < q.ends[1] + more && t > q.lo - SAME && t < q.hi + SAME; })) continue;
    // what a side gets to easily is cut from there, with an end mill
    const box = corners.map(([x, y]) => a.F.st(x, y)[1]), deep = left ? a.deep - Math.min(...box) : Math.max(...box) - a.deep, square = Math.min(Math.abs(a.F.dx), Math.abs(a.F.dy)) < 1e-6;
    if (!Number.isFinite(a.other) && square && deep <= 5 * h + 0.05 && deep <= 2) continue;
    if (square && a.to - a.from <= Math.min(2, 5 * h + 0.05) && (a.from < a.F.s0 + 0.01 || a.to > a.F.s1 - 0.01)) continue;
    // (and a high wall with a ledge over it is no groove)
    if (h > Math.min(1, 6 * Math.abs(a.deep - a.lip))) continue;
    out.push({ type: 'groove', side: a.side, F: a.F, floor: a.floor, roof: a.roof, alpha: 0, lo: left ? a.far : a.deep, hi: left ? a.deep : a.far, n0: left ? a.other : a.lip, n1: left ? a.lip : a.other, from: a.from, to: a.to, ends: a.ends, gaps: a.gaps, open: a.open, wide: a.wide });
  }
  // where one goes on further in there has to be another one that is cut
  let list = out;
  for (let n = -1; n !== list.length;) { n = list.length; list = list.filter((q, _i, l) => q.wide.every(([s, t]) => { const [x, y] = q.F.xy(s, t); return l.some((o) => o !== q && near(o.floor, q.floor) && near(o.roof, q.roof) && within(o, x, y)); })); }
  // (and a way in: from outside, or through a gap or the mouth. A short one that is closed at both ends is no place for a round cutter)
  return list.filter((q) => (q.open[0] || q.open[1] || q.to - q.from > 0.2) && (q.open[0] || q.open[1] || q.gaps.some(([a, b]) => b - a > 0.05) || wideMouth(q.n1 - q.n0, q.side === 0 ? q.hi - q.n1 : Math.abs(q.side > 0 ? q.hi - q.n1 : q.n0 - q.lo))));
}

/** is this place on the skin made by one of these slots' cutters? (part_sides.js: then no other side is needed for it) */
export const inUndercut = (slots, x, y, z) => slots.some((q) => {
  if (z < q.floor - 0.006 || z > q.roof + 0.006) return false;
  const [s, t] = q.F.st(x, y), in1 = q.alpha ? (z - q.floor) / tanOf(q.alpha) : 0;
  const more = q.open.map((o) => (o ? 0.006 : q.side ? 0.02 : 0.15 * (q.hi - q.lo)));
  if (s < q.ends[0] - more[0] || s > q.ends[1] + more[1]) return false;
  if (!q.side) return t > q.lo + in1 - 0.01 && t < q.hi - in1 + 0.01;
  return (q.side >= 0 && t > q.n1 - 0.006 && t < q.hi - in1 + 0.01) || (q.side <= 0 && t < q.n0 + 0.006 && t > q.lo + in1 - 0.01);
});

// ------------------------------------------------------------------ the cutters
/** What a cutter of the table is under its neck: {R, H: how high its head is, rn: its neck's radius, alpha, at(z): its radius z over its end, guess: its height isn't said}, or null when its words don't tell */
export function headOf(t) {
  const p = t.profile || {}, R = t.diameter / 2;
  if (t.use === 'dovetail') {
    const m = String(t.comment || '').match(/(\d+(?:\.\d+)?)\s*(?:-?\s*deg\b|\u00b0)/i), alpha = m ? Number(m[1]) : 0;
    if (!(alpha >= 30 && alpha <= 80)) return null;
    const guess = !(p.head_height > 0), H = guess ? EDGES * t.diameter : p.head_height, top = R - H / tanOf(alpha);
    if (!(top > 0.01)) return null;
    return { R, H, rn: p.neck_dia > 0 ? p.neck_dia / 2 : top, alpha, at: (z) => R - Math.max(0, z) / tanOf(alpha), guess };
  }
  if (!(p.head_height > 0) || !(p.neck_dia > 0) || p.neck_dia >= t.diameter) return null;
  return { R, H: p.head_height, rn: p.neck_dia / 2, alpha: 0, at: () => R, guess: false };
}
/** how a cutter goes through a slot: {zs: the heights of its end, the highest first, mid, lines: how far off the middle it goes, the last along the walls} or, for a groove, {zs, lines: where
 *  across it goes, nearer to its wall bite by bite, aside: where all of its head is in the open beside the wall, or null}; null: it doesn't fit */
function waysOf(q, c, bite) {
  const h = q.roof - q.floor, width = q.hi - q.lo;
  if (Math.abs(q.alpha - c.alpha) > 0.6) return null;
  let zs = [q.floor];
  if (q.alpha) { if (c.H < h - 5e-4) return null; } else {
    if (c.H > h + 6e-4) return null;
    const n = Math.max(1, Math.ceil((h - THIN) / c.H));
    if (n > 12) return null;
    if (n > 1) zs = Array.from({ length: n }, (_v, i) => q.roof - c.H - (h - c.H) * i / (n - 1));
  }
  if (q.side === 0) {
    const off = width / 2 - c.R, mid = (q.lo + q.hi) / 2;
    if (off < -4e-4 || Math.max(0, off) + c.rn > Math.min(q.n1 - mid, mid - q.n0) - FREE) return null;
    // (in a wide mouth there is nothing to cut until the head is at its walls)
    const air = Math.max(0, (q.n1 - q.n0) / 2 - c.R), n = off < 5e-4 ? 0 : Math.ceil((off - air) / (air ? 2 * bite : 0.7 * c.R));
    return { zs, mid, air: air > 0, lines: Array.from({ length: n }, (_v, i) => air + (off - air) * (i + 1) / n) };
  }
  const { side } = q, wall = side > 0 ? q.hi : q.lo, lip = side > 0 ? q.n1 : q.n0, last = wall - side * c.R, over = Math.abs(wall - lip), across = side > 0 ? q.n0 : q.n1;
  if (side * (lip - last) - c.rn < FREE || side * (last - (side > 0 ? q.lo : q.hi)) < c.R - 4e-4) return null;
  const n = Math.max(1, Math.ceil(over / bite - 1e-6)), lines = Array.from({ length: n }, (_v, i) => last - side * over * (n - 1 - i) / n).filter((t) => side * (t - across) - c.rn >= FREE);
  const aside = lip - side * (c.R + 0.02);
  return lines.length ? { zs, lines, aside: side * (aside - across) - c.R > 0.004 ? aside : null } : null;
}

// ------------------------------------------------------------------ their cuts
const probes = new WeakMap();
/** looks at the finished part for one cutter: free(x, y, z): it can stand there with its end at z; over(x, y, z, r): is nothing of the part over z in this circle */
function roomFor(res, v, c) {
  if (!probes.has(v)) probes.set(v, { cuts: new Map(), shades: new Map() });
  const { cuts, shades } = probes.get(v), key = exact;
  const cut = (z) => { const k = key(z); if (!cuts.has(k)) cuts.set(k, v.sectionAt(k).map((w) => withBox(w))); return cuts.get(k); };
  const shade = (z) => { const k = key(z); if (!shades.has(k)) shades.set(k, nearShadow(res, v, k, v.standsOver(k))); return shades.get(k); };
  const heights = new Map(), levels = (z) => {
    const k = key(z);
    if (!heights.has(k)) heights.set(k, [...new Set([z + 4e-4, z + c.H / 2, z + c.H - 4e-4, ...v.breaks.filter((b) => b > z + 6e-4 && b < z + c.H - 6e-4).flatMap((b) => [b - 3e-4, b + 3e-4])])]);
    return heights.get(k);
  };
  const over = (x, y, z, r) => z >= v.topZ - 1e-4 || shade(z)(x, y, r + 0.01) >= r;
  const free = (x, y, z) => {
    if (!over(x, y, z + c.H, c.rn + FREE / 2)) return false;
    for (const h of levels(z)) {
      if (h > v.topZ || h < v.bottom) continue;
      if (distance(cut(h), x, y) < c.at(h - z) - 3e-4 || heightsAt(v.tri, x, y).filter((q) => q > h).length % 2) return false;
    }
    return true;
  };
  return { free, over };
}

/** The way of one cutter through one slot: {path, late: only when the outline is cut, short: how much of its end stays}; throws in words when there is none.
 *  o: {clear, top, stock, guard, jaws, low(x, y, r): how high metal still stands under a circle when this cut's turn comes, round: {state, big, low}: what is cut round the part, stands(x, y): an earlier side has left metal there, had: all that is cut before, as text} */
function wayOf(res, v, q, c, w, o) {
  const { F } = q, { free, over } = roomFor(res, v, c), low = Math.min(...w.zs), { stock } = o, box = { x0: stock.min[0], y0: stock.min[1], x1: stock.max[0], y1: stock.max[1] };
  const lead = q.side === 0 ? w.mid : w.aside ?? w.lines[0], why = [], lim = [q.from - 0.01, q.to + 0.01];
  let late = false;
  const clampAt = (x, y) => (o.guard || []).find((g) => outOf(g, x, y) < c.R + BESIDE), jawAt = (x, y) => !!o.jaws && o.jaws.top > low - 0.01 && ((o.jaws.x && (x - c.R < box.x0 || x + c.R > box.x1)) || (o.jaws.y && (y - c.R < box.y0 || y + c.R > box.y1)));
  /** the block goes on here, where the part has nothing: is that gone when this cut's turn comes? '' or why not */
  const block = (x, y) => {
    if (!(x > box.x0 + 2e-3 && x < box.x1 - 2e-3 && y > box.y0 + 2e-3 && y < box.y1 - 2e-3) || heightsAt(v.tri, x, y).length) return '';
    if (o.stands && o.stands(x, y)) return 'An earlier side has left metal where the cutter comes in';
    if (o.round.state === 'earlier' || o.round.state === 'none') return '';
    if (o.round.state !== 'cut') return 'The stock is still round it, where the cutter comes in: cut the OUTLINE';
    if (o.round.big) return 'The block goes on too far outside the slot\'s open end: take one that is hardly longer than the part there';
    if (low < o.round.low - 1e-6) return 'The way round the part is not cut as deep as the slot, where the cutter comes in: hold it lower';
    late = true;
    return '';
  };
  /** beside the block at one end (dir: -1 its beginning, 1 its end): how far along, or null with the reason in why */
  const beside = (dir) => {
    const start = dir > 0 ? q.to : q.from, was = late;
    let s = start;
    for (let n = 0; outOf(box, ...F.xy(s, lead)) < c.R + BESIDE; n++) { s += dir * 0.02; if (n > 4000) return null; }
    const [x, y] = F.xy(s, lead), g = clampAt(x, y);
    let no = g ? `${g.name} stands in the cutter's way` : jawAt(x, y) ? 'A vise jaw stands where the cutter comes in from outside: turn the part, or hold it higher' : '';
    for (let a = start + dir * 2e-3; !no && dir * (s - a) > 0; a += dir * 0.02) for (const k of [-1, -0.6, -0.2, 0.2, 0.6, 1]) no ||= block(...F.xy(a, lead + k * c.R));
    if (no) { why.push(no); late = was; return null; }
    return s;
  };
  /** as far as it can go along a line from a place that is free */
  const far = (t, from, dir, end, z) => {
    if (dir * (end - from) <= 0) return from;
    for (let s = from; ;) {
      const next = dir * (end - s) < 0.02 ? end : s + dir * 0.02;
      if (!free(...F.xy(next, t), z)) { let [a, b] = [s, next]; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (free(...F.xy(m, t), z)) a = m; else b = m; } return a; }
      s = next;
      if (s === end) return s;
    }
  };
  // where the way in is: beside the block at both ends, at one, or a place inside of it where all of the head can come down
  const air = [beside(-1), beside(1)], can = (s) => { const p = F.xy(s, lead); return over(...p, low, c.R + 2e-3) && o.low(...p, c.R) <= low + 1e-3 && free(...p, low); };
  let ends = [];                                     // [{s: where it comes down, dir: which way it goes from there, on: whether it comes out beside the block, to}]
  if (air.every((s) => s !== null) && w.zs.every((z) => far(lead, air[0], 1, air[1], z) === air[1])) ends = [{ s: air[0], dir: 1, to: air[1], on: true }];
  else {
    const one = [0, 1].filter((i) => air[i] !== null).map((i) => ({ s: air[i], dir: i ? -1 : 1, to: far(lead, air[i], i ? -1 : 1, lim[1 - i], low) }));
    // (as far as the other end, or nearly: its corners keep the cutter's radius)
    const good = one.find((e) => (e.dir > 0 ? e.to >= q.to - c.R - 0.02 : e.to <= q.from + c.R + 0.02));
    if (good) ends = [good];
    else {
      const places = [], [a, b] = [q.from - 2 * c.R - 0.5, q.to + 2 * c.R + 0.5];
      for (let s = a, now = null; s <= b; s += 0.01) { if (can(s)) { if (!now) places.push(now = [s, s]); now[1] = s; } else now = null; }
      // the widest of them, and in its middle, or for a long one just inside its end that is nearest to the slot
      const best = places.sort((p, r) => r[1] - r[0] - p[1] + p[0])[0];
      if (!best) throw new Error(why[0] || (one.length ? 'Something stands in the slot' : 'There is no way in for the cutter: the slot is closed at its ends, and no hole or pocket in it is wide enough for it to go down in'));
      const m = (q.from + q.to) / 2, s = best[1] - best[0] < 0.2 ? (best[0] + best[1]) / 2 : best[1] < m ? best[1] - 0.05 : best[0] > m ? best[0] + 0.05 : (best[0] + best[1]) / 2;
      late = false;
      ends = [1, -1].map((dir) => ({ s, dir, to: far(lead, s, dir, lim[dir > 0 ? 1 : 0], low) })).filter((e) => Math.abs(e.to - s) > 1e-3);
    }
  }
  if (!ends.length) throw new Error('There is no way through it for the cutter');

  const path = [], [first] = ends, at = { s: first.s, t: lead };
  const to = (s, t, f = '', more = {}) => { if (Math.abs(s - at.s) + Math.abs(t - at.t) < 1e-6) return; const [x, y] = F.xy(s, t); path.push({ g: 1, x, y, f, ...more }); Object.assign(at, { s, t }); };
  const level = (z, k) => { if (k) path.push({ g: 1, z, f: '' }); }, stop = (t, e, z) => far(t, e.s, e.dir, lim[e.dir > 0 ? 1 : 0], z);
  /** round a closed end from one line to another, along its wall */
  const around = (t0, t1, e, z) => { for (let i = 1; i <= 8; i++) { const t = t0 + (t1 - t0) * i / 8; to(stop(t, e, z), t); } };
  const [x0, y0] = F.xy(first.s, lead);
  path.push({ g: 0, x: x0, y: y0 }, { g: 0, z: o.top + BESIDE }, { g: 0, z: w.zs[0] });
  if (q.side === 0 && first.on) {
    let [here, there] = [first.s, first.to];
    w.zs.forEach((z, k) => {
      level(z, k);
      const dir = Math.sign(there - here);
      // along the middle in full metal, back along the one side and along the other: the metal always on the cutter's right (o.against: on its left)
      to(there, lead, w.air ? '' : 'slot');
      for (const d of w.lines) { const e = o.against ? -d : d; to(there, lead + dir * e); to(here, lead + dir * e); to(here, lead - dir * e); to(there, lead - dir * e); }
      if (k < w.zs.length - 1) to(there, lead);
      [here, there] = [there, here];
    });
  } else if (q.side === 0) {
    w.zs.forEach((z, k) => {
      level(z, k);
      for (const e of ends) {
        to(stop(lead, e, z), lead, w.air ? '' : 'slot');
        for (const d of w.lines) {
          const c1 = o.against ? -d : d, [a, b] = [lead + e.dir * c1, lead - e.dir * c1];
          to(stop(lead, e, z), lead); around(lead, a, e, z);
          to(e.s, a); to(e.s, b); to(stop(b, e, z), b);
          around(b, lead, e, z);
        }
        to(e.s, lead);
      }
    });
  } else if (w.aside !== null) {
    // out of the open place beside the wall into it, along it and out again: climb milling, so always from the same end
    const dir = o.against ? q.side : -q.side, all = ends.flatMap((e) => [e.s, e.to]), [a, b] = [Math.min(...all), Math.max(...all)], m = Math.max(a, Math.min(b, (q.from + q.to) / 2)), quick = { s: 2 };
    w.zs.forEach((z, k) => {
      if (k) { to(first.s, w.aside, '', quick); level(z, k); }
      for (const [i, t] of w.lines.entries()) {
        const [s0, s1] = [-dir, dir].map((way) => far(t, m, way, way > 0 ? b : a, z));
        if (i < w.lines.length - 1) { to(s0, w.aside, '', quick); to(s0, t, 'down'); to(s1, t); to(s1, w.aside); continue; }
        // the last time also along what closes it at its ends, where that is round: in little steps, never over what is free
        const reach = (way) => Array.from({ length: 25 }, (_v, j) => { const q1 = w.aside + (t - w.aside) * j / 24; return [far(q1, m, way, way > 0 ? b : a, z), q1]; }), into = reach(-dir), back = reach(dir).reverse();
        to(into[0][0], w.aside, '', quick);
        into.slice(1).forEach(([s, q1], j) => { to(s, into[j][1], 'down'); to(s, q1, 'down'); });
        to(s1, t);
        back.slice(1).forEach(([s, q1]) => { to(at.s, q1); to(s, q1); });
      }
    });
    to(first.s, w.aside, '', quick);
  } else {
    // no room beside it: along its lines from where it came down, there and back
    w.zs.forEach((z, k) => {
      if (k) { to(first.s, w.lines[0]); level(z, k); }
      for (const e of ends) for (const [i, t] of w.lines.entries()) { to(e.s, t, 'down'); to(e.on ? e.to : stop(t, e, z), t, i ? '' : 'slot'); to(e.s, t); }
    });
    to(first.s, w.lines[0]);                          // up again where it came down: its last line is under the ledge
  }
  path.push({ g: 0, z: o.clear });
  wayDone(path);

  // once more, all of it: against the finished part, against what still stands, and against clamps and jaws
  const cutAt = [];
  let was = { z: Infinity };
  for (const m of path) {
    const p = { x: m.x ?? was.x, y: m.y ?? was.y, z: m.z ?? was.z }, level1 = Math.min(p.z, was.z);
    if (level1 < o.top && m.x === undefined) {              // down, or up again: all of the head has to be in the open there
      if (outOf(box, p.x, p.y) < c.R) {
        if (p.z < was.z && !(over(p.x, p.y, level1, c.R) && o.low(p.x, p.y, c.R) <= level1 + E)) throw new Error('the cutter would go down into metal');
        if (p.z > was.z && !over(p.x, p.y, level1, c.R)) throw new Error('the cutter would be pulled up under a ledge');
      }
    } else if (level1 < o.top) {
      if (m.g === 0) throw new Error('the cutter would go through metal in a hurry');
      follow([{ g: 0, x: was.x, y: was.y, z: was.z }, { ...m, z: p.z }], (r) => {
        const g = clampAt(r.x, r.y);
        if (g) throw new Error(`${g.name} stands in the cutter's way`);
        if (jawAt(r.x, r.y)) throw new Error('A vise jaw stands in the cutter\'s way');
        if (!free(r.x, r.y, r.z)) throw new Error('the cutter would touch the part');
        for (let i = 0; i < 6; i++) { const no = block(r.x + c.rn * Math.cos(i * Math.PI / 3), r.y + c.rn * Math.sin(i * Math.PI / 3)); if (no) throw new Error(no); }
        if (r.x > v.X0 + 1e-4 && r.x < v.X1 - 1e-4 && r.y > v.Y0 + 1e-4 && r.y < v.Y1 - 1e-4 && heightsAt(v.tri, r.x, r.y).length && o.low(r.x, r.y, c.rn) > r.z + c.H + E) throw new Error('What stands over it is not cut');
        cutAt.push([r.x, r.y]);
      }, 0.02);
    }
    was = p;
  }
  // what a round cutter leaves at a closed end
  let short = 0;
  const zq = q.floor + 0.3 * (q.roof - q.floor), in1 = q.alpha ? 0.3 * (q.roof - q.floor) / tanOf(q.alpha) : 0, R = c.at(zq - q.floor) + 0.005;
  for (const dir of [-1, 1]) for (let k = 0; k <= 12; k++) for (const t of [...(q.side >= 0 ? [0.03, 0.4, 0.8].map((j) => q.hi - in1 - 1e-3 - j * (q.hi - in1 - q.n1)) : []), ...(q.side <= 0 ? [0.03, 0.4, 0.8].map((j) => q.lo + in1 + 1e-3 + j * (q.n0 - q.lo - in1)) : [])]) {
    const s = dir > 0 ? q.to - 2e-3 - k * c.R / 8 : q.from + 2e-3 + k * c.R / 8, [x, y] = F.xy(s, t);
    if (s < q.from || s > q.to || heightsAt(v.tri, x, y).filter((h) => h > zq).length % 2 || cutAt.some(([a, b]) => Math.hypot(a - x, b - y) < R)) continue;
    short = Math.max(short, dir > 0 ? q.to - s : s - q.from);
  }
  if (short > c.R + 0.03) throw new Error('the cutter would not get to all of it');
  return { path, late, short };
}

/** has a setup before this one cut most of it already? One that sees it, and not only through all of its length */
export function cutBefore(res, setup, q) {
  const n = (res.setups || []).indexOf(setup);
  if (n < 1) return false;
  const v = viewOf(res, setup), { rows } = setupFrame(setup, res.bounds), { F } = q, ways = res.setups.slice(0, n).map((s) => rows.map((r) => r['XYZ'.indexOf(s.face[1])] * (s.face[0] === '-' ? -1 : 1)));
  const z = (q.floor + q.roof) / 2, in1 = q.alpha ? (z - q.floor) / tanOf(q.alpha) : 0, ts = [...(q.side >= 0 ? [(q.n1 + q.hi - in1) / 2] : []), ...(q.side <= 0 ? [(q.n0 + q.lo + in1) / 2] : [])];
  let [seen, all] = [0, 0];
  for (const t of ts) for (let i = 1; i < 12; i++) {
    const s = q.from + (q.to - q.from) * i / 12, [x, y] = F.xy(s, t);
    all += 1;
    if (ways.some(([a, b, c]) => {
      if (Math.abs(c) > 0.5) return !heightsAt(v.tri, x, y).some((h) => (h - z) * c > 0);
      const G = frameOf(v, Math.abs(a) > 0.5 ? 1 : 0, Math.abs(a) > 0.5 ? 0 : 1), up = a + b > 0 ? 1 : -1, [s1, t1] = G.st(x, y);
      return !(G === F && q.to - q.from > 5 * (q.roof - q.floor)) && !G.length(t1, z).some((h) => (h - s1) * up > 0);
    })) seen += 1;
  }
  return seen > 0.5 * all;
}
/** the same way again when nothing has changed for it: a program is planned many times (o.had: what else is cut, as text) */
function keptWay(res, v, q, c, w, o) {
  const key = JSON.stringify([c.R, c.H, c.rn, c.alpha, w, o.clear, o.top, o.stock, o.guard, o.jaws, o.round.state, o.round.big, o.round.low, !!o.stands, o.had]);
  q.ways ||= new Map();
  if (!q.ways.has(key)) { if (q.ways.size > 60) q.ways.clear(); let r; try { r = wayOf(res, v, q, c, w, o); } catch (e) { r = { error: e.message }; } q.ways.set(key, r); }
  const r = q.ways.get(key);
  if (r.error) throw new Error(r.error);
  return r;
}

const text3 = (x) => x.toFixed(3), overOf = (q) => (q.side === 0 ? Math.min(q.hi - q.n1, q.n0 - q.lo) : q.side > 0 ? q.hi - q.n1 : q.n0 - q.lo);
/** the name of the cut that makes such a slot: those of one size are one cut */
const keyOf = (q) => `${q.type} ${q.side ? text3(overOf(q)) : `${text3(q.n1 - q.n0)} ${text3(q.hi - q.lo)}`} ${text3(q.roof - q.floor)} ${text3(-q.floor)}${q.alpha ? ` ${Math.round(q.alpha)}` : ''}`;
/** is this the cut that makes it? (one that can't be made with the others of its size is a cut of its own, its place behind the name; with different parts in one plate the part's number stands before it) */
export function isCutOf(name, q) {
  const k = keyOf(q), key = String(name).replace(/^\d+\|/, '');
  if (key === k || !key.startsWith(`${k} `)) return key === k;
  const [s, t] = q.F.st(...key.slice(k.length + 1).split(' ').map(Number));
  return s > q.from && s < q.to && t > Math.min(q.lo, q.n0) - 0.02 && t < Math.max(q.hi, q.n1) + 0.02;
}

/**
 * The cuts that make them, those of one size together: [{kind: 'under', key, title, use, tool, choices, at: [{x, y, from, z, path}], late: after the outline, edge: how wide it cuts, area: of the
 * metal it takes at once, neck: how long its neck must be, when nobody has said how long it is, error, notes, tell: for the program}]
 * o: as wayOf() has it, and table: the tools with their use, over: {key: {tool, skip}}, barred(key, tool): its shank would hit (part_reach.js), skipped(key), size(v): a length in words, where({x, y}), bite(t): how deep into a wall at a time, feed(t, use, area): inches a minute, change(t): minutes, fetch(t): minutes of those for fetching it, or null: all are at hand
 */
export function undercutCuts(res, setup, o) {
  const slots = undercutsOf(res, setup).filter((q) => !cutBefore(res, setup, q)), out = [], { size } = o;
  if (!slots.length) return out;
  const v = viewOf(res, setup), groups = new Map();
  for (const q of slots) {
    const key = keyOf(q);
    if (!groups.has(key)) groups.set(key, { key, list: [] });
    groups.get(key).list.push(q);
  }
  for (const g of groups.values()) {
    const { key, list } = g, [q] = list, use = q.alpha ? 'dovetail' : 'undercut', h = q.roof - q.floor, over = overOf(q), wide = q.hi - q.lo, mouth = q.n1 - q.n0;
    const middle = (p) => { const [x, y] = p.F.xy((p.from + p.to) / 2, p.side === 0 ? (p.lo + p.hi) / 2 : p.side > 0 ? p.n1 : p.n0); return { x, y, from: o.top + BESIDE, z: p.floor }; };
    const title = q.type === 'tee' ? `T-SLOT ${size(mouth)} \u00d7 ${size(wide)}, ${size(h)} HIGH` : q.type === 'dovetail' ? `DOVETAIL SLOT ${size(wide)} \u00d7 ${Math.round(q.alpha)}\u00b0` : `GROOVE ${size(h)} \u00d7 ${size(over)} IN A WALL`;
    const c = { kind: 'under', key, title, use, tool: null, choices: [], at: list.map(middle), error: '', notes: [], edge: 0.5, area: 0, neck: 0, late: false };          // (at: head: how high its head is, and how its edges slant)
    out.push(c);
    const ways = new Map();
    for (const t of o.table.filter((r) => r.use === use && (!o.barred(key, r) || (o.over[key] || {}).tool === r.tool))) { const head = headOf(t), w = head && list.map((p) => waysOf(p, head, o.bite(t))); if (w && w.every(Boolean)) ways.set(t, { head, w }); }
    const long = list.reduce((m, p) => m + p.to - p.from, 0), area = (t) => { const { head, w } = ways.get(t), high = Math.min(h, head.H); return Math.max(1e-3, q.side === 0 ? (Math.min(wide, 2 * head.R) - mouth) * high : over / w[0].lines.length * high); };
    const minutes = (t) => { const { w } = ways.get(t); return w[0].zs.length * (q.side === 0 ? 1.7 + 2 * w[0].lines.length : 1.5 * w[0].lines.length) * (long + 2 * list.length * t.diameter) / o.feed(t, use, area(t)) + o.change(t); };
    c.choices = [...ways.keys()].sort((a, b) => minutes(a) - minutes(b) || a.diameter - b.diameter);
    const own = o.over[key] && c.choices.find((t) => t.tool === o.over[key].tool);
    if (!c.choices.length) {
      const blind = o.table.find((t) => t.use === use && !headOf(t) && t.diameter <= wide + 4e-4);
      c.error = `${q.type === 'tee' ? `It needs a T-slot cutter with a head ${size(wide)} wide and ${size(h)} high, or a little less, and a neck under ${size(mouth - 2 * FREE)}`
        : q.type === 'dovetail' ? `It needs a ${Math.round(q.alpha)}\u00b0 dovetail cutter, at most ${size(wide)} wide, with edges ${size(h)} high or more`
          : `It needs a key seat cutter with a head ${size(h)} high or less that stands out ${size(over + FREE)} or more all round its neck${wide < 2 ? `, and is ${size(wide)} wide or less` : ''}`}: there is none in the tool table${blind ? `. T${blind.tool} may do: say ${q.alpha ? 'its angle and how high its edges are, as [TSLOT H0.2] 60-deg dovetail cutter' : 'how high its head and how thick its neck is, as [TSLOT H0.2 N0.25]'}, in its comment on TOOLS` : ''}`;
      continue;
    }
    c.tool = own || c.choices[0];
    c.edge = c.tool.diameter;
    if (o.skipped(key)) continue;
    // the first of them that gets through all, else the one that gets through the most
    let best = null;
    // (six at hand, and six of each kind that has to be fetched: one of those may be the only one that gets through)
    const some = !o.fetch ? c.choices.slice(0, 6) : c.choices.filter((t, i, all) => all.slice(0, i).filter((q) => o.fetch(q) === o.fetch(t)).length < 6), bare = (t) => minutes(t) - o.fetch(t), quickest = o.fetch && !own ? c.choices.reduce((a, t) => (bare(t) < bare(a) ? t : a)) : null;
    for (const t of own ? [own] : some) {
      const { head, w } = ways.get(t), at = [], bad = [];
      let [short, late] = [0, false];
      list.forEach((p, i) => {
        try { const r = keptWay(res, v, p, head, w[i], o); at.push({ x: r.path[0].x, y: r.path[0].y, from: o.top + BESIDE, z: Math.min(...w[i].zs), path: r.path, head: { H: head.H, alpha: head.alpha } }); late ||= r.late; short = Math.max(short, r.short); } catch (e) { bad.push({ p, error: e.message }); }
      });
      if (!best || bad.length < best.bad.length) best = { t, head, zs: w[0].zs, at, bad, late, short };
      if (!best.bad.length && !(quickest && best.short > 0.005)) break;
      if (t === quickest && !bad.length && short < best.short - 1e-3) best = { t, head, zs: w[0].zs, at, bad, late, short };          // (a closed end keeps less of it with this one)
    }
    c.tool = best.t;
    c.edge = best.t.diameter;
    c.area = area(best.t);
    const words = (e) => (/^[A-Z]|clamp/.test(e) ? e : `It can't be cut, as ${e}`);
    if (!best.at.length) { c.error = words(best.bad[0].error); continue; }
    // those that can't be made are a cut of their own, to be left out
    for (const b of best.bad) out.push({ ...c, key: `${key} ${middle(b.p).x.toFixed(2)} ${middle(b.p).y.toFixed(2)}`, title: `${title} AT ${o.where(middle(b.p))}`, at: [middle(b.p)], notes: [], error: words(b.error) });
    c.at = best.at;
    c.late = best.late;
    const neck = o.top - Math.min(...best.zs) - best.head.H, outside = best.at.every((p) => outOf({ x0: o.stock.min[0], y0: o.stock.min[1], x1: o.stock.max[0], y1: o.stock.max[1] }, p.x, p.y) > 0);
    // (one whose comment says how far it is to its shank is looked at in part_reach.js)
    if (neck > 5e-3 && !neckOf(c.tool).neck) { const up = o.top - Math.min(...best.zs), words = o.mm ? `${Math.ceil(up * 254 - 1e-6) / 10} mm` : `${Math.ceil(up * 100 - 1e-4) / 100}`; c.neck = neck; c.notes.push(`T${c.tool.tool}'s neck must be ${size(neck)} long or more, ${words} from its end to its shank: say how long it is in its comment, as "${words} reach"`); c.tell = `T${c.tool.tool}: its neck must be ${size(neck)} long or more`; }
    if (best.head.guess) { c.notes.push(`T${c.tool.tool} is taken to have edges ${size(best.head.H)} high: measure them, and say it in its comment, as [TSLOT H${best.head.H.toFixed(3)}]`); c.tell = `T${c.tool.tool}: are its edges ${size(h)} high or more?`; }
    if (best.zs.length > 1) c.notes.push(`its head is thinner than the slot is high: ${best.zs.length} times, one under the other`);
    if (best.short > 0.005) c.notes.push(`a closed end keeps the cutter's radius: up to ${size(best.short)} of it stays beside the walls`);
    // where it goes down beside the block no jaw and no clamp may stand: that is for whoever clamps it, so it goes with the program
    if (outside) {
      const ways = [...new Set(best.at.map((p) => [[o.stock.min[0] - p.x, 'left of'], [p.x - o.stock.max[0], 'right of'], [o.stock.min[1] - p.y, 'in front of'], [p.y - o.stock.max[1], 'behind']].sort((a, b) => b[0] - a[0])[0][1]))], far1 = Math.max(...best.at.map((p) => outOf({ x0: o.stock.min[0], y0: o.stock.min[1], x1: o.stock.max[0], y1: o.stock.max[1] }, p.x, p.y))) + best.head.R;
      c.beside = `T${c.tool.tool} goes down beside the block, ${ways.join(' and ')} it: no jaw or clamp within ${size(far1 + 0.1)} there, down to ${size(o.top - Math.min(...best.zs) + 0.1)} under the top`;
      c.tell = [c.tell, `T${c.tool.tool}: keep ${size(far1 + 0.1)} clear ${ways.join(' and ')} the block`].filter(Boolean).join('. ');
    }
    c.notes.push(`${outside ? `it comes in from beside the block, ${/block, (.*) it:/.exec(c.beside)[1]} it: keep that place clear` : 'it goes down in a place that is cut before'}`);
  }
  return out;
}
