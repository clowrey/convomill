// part_offset.js - curves a given distance from a pocket's walls, exact: lines stay lines, arcs stay arcs.
//
// Walls are loose pieces, in any order: {x0, y0, x1, y1} a line, {cx, cy, r, a0, sw} an arc (from angle a0,
// counterclockwise by sw, up to a full turn). A cutter's centre may be where it is at least d from every
// piece. The edge of that area is made of the pieces moved sideways by d and circles of radius d round
// their ends: all of them are cut where they cross each other, and what is d from the walls is kept.

import { spend } from '../part_effort.js';
import { hypot } from '../length.js';
const TAU = 2 * Math.PI;
/** the least and the most of a list of any length (Math.min(...list) can't take a very long one) */
export const least = (list) => { let m = Infinity; for (const v of list) if (v < m) m = v; return m; };
export const most = (list) => { let m = -Infinity; for (const v of list) if (v > m) m = v; return m; };
const SAME = 2e-5;                 // ends this close are one point
const turnOf = (a) => ((a % TAU) + TAU) % TAU;
export const isArc = (e) => e.r !== undefined;

export function at(e, t) {
  if (!isArc(e)) return [e.x0 + (e.x1 - e.x0) * t, e.y0 + (e.y1 - e.y0) * t];
  const a = e.a0 + e.sw * t;
  return [e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)];
}
export const lengthOf = (e) => (isArc(e) ? Math.abs(e.sw) * e.r : Math.hypot(e.x1 - e.x0, e.y1 - e.y0));
/** direction of travel at t, a unit vector */
export function heading(e, t) {
  if (!isArc(e)) { const l = lengthOf(e) || 1; return [(e.x1 - e.x0) / l, (e.y1 - e.y0) / l]; }
  const a = e.a0 + e.sw * t, s = Math.sign(e.sw);
  return [-Math.sin(a) * s, Math.cos(a) * s];
}
export const flip = (e) => (isArc(e) ? { ...e, a0: e.a0 + e.sw, sw: -e.sw } : { x0: e.x1, y0: e.y1, x1: e.x0, y1: e.y0 });
export function part(e, t0, t1) {
  if (isArc(e)) return { ...e, a0: e.a0 + e.sw * t0, sw: e.sw * (t1 - t0) };
  const [a, b] = [at(e, t0), at(e, t1)];
  return { x0: a[0], y0: a[1], x1: b[0], y1: b[1] };
}

/** the circle through three points of a round edge: [x, y, r] */
export function circle(pts) {
  const a = pts[0];
  const far = (f) => pts.reduce((m, p) => (f(p) > f(m) ? p : m));
  const b = far((p) => Math.hypot(p[0] - a[0], p[1] - a[1]));
  const c = far((p) => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])));
  const d = 2 * ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  if (Math.abs(d) < 1e-12) return null;
  const [p, q] = [(b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, (c[0] - a[0]) ** 2 + (c[1] - a[1]) ** 2];
  const [x, y] = [(p * (c[1] - a[1]) - q * (b[1] - a[1])) / d, (q * (b[0] - a[0]) - p * (c[0] - a[0])) / d];
  return [a[0] + x, a[1] + y, Math.hypot(x, y)];
}

/** the point of a piece nearest to x, y: {t, d} */
export function nearestOn(e, x, y) {
  if (!isArc(e)) {
    const [dx, dy] = [e.x1 - e.x0, e.y1 - e.y0];
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((x - e.x0) * dx + (y - e.y0) * dy) / l)) : 0;
    return { t, d: hypot(x - e.x0 - dx * t, y - e.y0 - dy * t) };
  }
  const v = hypot(x - e.cx, y - e.cy);
  const s = Math.sign(e.sw), w = Math.abs(e.sw);
  const u = v < 1e-12 ? 0 : turnOf((Math.atan2(y - e.cy, x - e.cx) - e.a0) * s);
  if (u <= w) return { t: u / w, d: Math.abs(v - e.r) };
  const [a, b] = [at(e, 0), at(e, 1)];
  const [da, db] = [hypot(x - a[0], y - a[1]), hypot(x - b[0], y - b[1])];
  return da <= db ? { t: 0, d: da } : { t: 1, d: db };
}
/** how far that is: nearestOn().d */
function gapOn(e, x, y) {
  if (e.r === undefined) {
    const x0 = e.x0, y0 = e.y0, dx = e.x1 - x0, dy = e.y1 - y0, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l)) : 0;
    return hypot(x - x0 - dx * t, y - y0 - dy * t);
  }
  return nearestOn(e, x, y).d;
}
/** Pieces in a row of numbers, for what is asked a million times: PIECE of each: a line's x, y, way in x, way in y and the square of its length; or an arc's cx, cy, r, a0, sw and where it begins and ends */
const PIECE = 9;
function inRow(M, k, e) {
  if (!isArc(e)) { const dx = e.x1 - e.x0, dy = e.y1 - e.y0; M[k] = e.x0; M[k + 1] = e.y0; M[k + 2] = dx; M[k + 3] = dy; M[k + 4] = dx * dx + dy * dy; return; }
  const [a, b] = [at(e, 0), at(e, 1)];
  M[k] = e.cx; M[k + 1] = e.cy; M[k + 2] = e.r; M[k + 3] = e.a0; M[k + 4] = e.sw; M[k + 5] = a[0]; M[k + 6] = a[1]; M[k + 7] = b[0]; M[k + 8] = b[1];
}
/** nearestOn().d for an arc there; where it is no nearer than best: Infinity, or that */
function arcGap(M, k, x, y, best) {
  const a = x - M[k], b = y - M[k + 1], r = M[k + 2], v = hypot(a, b);
  if (v - r > best + 1e-9 || r - v > best + 1e-9) return Infinity;
  const sw = M[k + 4], w = Math.abs(sw), u = w >= TAU || v < 1e-12 ? 0 : turnOf((Math.atan2(b, a) - M[k + 3]) * Math.sign(sw));
  if (u <= w) return Math.abs(v - r);
  const p = hypot(x - M[k + 5], y - M[k + 6]), q = hypot(x - M[k + 7], y - M[k + 8]);
  return p <= q ? p : q;
}
/** boxes in boxes, to find the nearest of many things soon: boxOf(i) -> [x0, y0, x1, y1] for i < n */
export function boxTree(n, boxOf) {
  const B = Array.from({ length: n }, (_v, i) => boxOf(i));
  const build = (ids) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const i of ids) { const b = B[i]; if (b[0] < x0) x0 = b[0]; if (b[1] < y0) y0 = b[1]; if (b[2] > x1) x1 = b[2]; if (b[3] > y1) y1 = b[3]; }
    const q = { x0, y0, x1, y1, ids, a: null, b: null };
    if (ids.length > 6) {
      const o = x1 - x0 > y1 - y0 ? 0 : 1, half = ids.length >> 1;
      ids.sort((p, r) => B[p][o] + B[p][o + 2] - B[r][o] - B[r][o + 2]);
      [q.a, q.b, q.ids] = [build(ids.slice(0, half)), build(ids.slice(half)), null];
    }
    return q;
  };
  return build(Array.from({ length: n }, (_v, i) => i));
}
/**
 * Lines and arcs in boxes like that, in flat lists, for what is asked a million times. N: five numbers of each: a line's x, y, way in x, way in y and
 * the square of its length; walls: the pieces themselves, where some are arcs (N is null then), else null
 * -> near(x, y, most): how far the nearest is, no more than most; near.within(x, y, r): is one nearer than r?
 */
export function nearIndex(n, boxOf, N, walls = null) {
  if (!n) return Object.assign((_x, _y, most) => most, { within: () => false });
  const box = [], kid = [], from = [], to = [], order = [];
  const lay = (q) => {
    const k = kid.length;
    box.push(q.x0, q.y0, q.x1, q.y1); kid.push(0, 0); from.push(order.length, 0); to.push(order.length, 0);
    if (q.ids) { for (const i of q.ids) order.push(i); to[k] = order.length; kid[k] = -1; } else { kid[k] = lay(q.a); kid[k + 1] = lay(q.b); }
    return k;
  };
  lay(boxTree(n, boxOf));
  // (a node k has its two at K[k] and K[k + 1], its box at B[2 k], its pieces from F[k] to T[k])
  const B = Float64Array.from(box), K = Int32Array.from(kid), F = Int32Array.from(from), T = Int32Array.from(to), stack = new Int32Array(200), gaps = new Float64Array(200);
  const L = walls ? PIECE : 5, M = new Float64Array(n * L), arc = new Uint8Array(n);
  order.forEach((i, k) => { if (walls) { inRow(M, k * L, walls[i]); if (isArc(walls[i])) arc[k] = 1; } else for (let a = 0; a < 5; a++) M[k * 5 + a] = N[i * 5 + a]; });
  const gap = (k, x, y) => { const b = 2 * k, a = x < B[b] ? B[b] - x : x > B[b + 2] ? x - B[b + 2] : 0, c = y < B[b + 1] ? B[b + 1] - y : y > B[b + 3] ? y - B[b + 3] : 0; return a * a + c * c; };
  /** how far piece i is; where it is no nearer than best: anything from there on */
  const far = (i, x, y, best) => {
    const k = i * L;
    if (arc[i] === 1) return arcGap(M, k, x, y, best);
    const x0 = M[k], y0 = M[k + 1], dx = M[k + 2], dy = M[k + 3], l = M[k + 4];
    let t = l ? ((x - x0) * dx + (y - y0) * dy) / l : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const a = x - x0 - dx * t, b = y - y0 - dy * t, s = a * a + b * b;
    return s > best * best * (1 + 1e-12) + 1e-30 ? Infinity : walls ? hypot(a, b) : Math.sqrt(s);
  };
  let last = 0;                                // the nearest to the place before this one is a good first guess
  const look = (x, y, most, first) => {
    let best = most, d = far(last, x, y, best);
    if (d < best) { if (first) return d; best = d; }
    let most2 = best * best * (1 + 1e-12) + 1e-30, top = 1;
    stack[0] = 0; gaps[0] = gap(0, x, y);
    while (top) {
      top -= 1;
      if (gaps[top] > most2) continue;
      let k = stack[top];
      while (K[k] >= 0) {
        let a = K[k], b = K[k + 1], ga = gap(a, x, y), gb = gap(b, x, y);
        if (gb < ga) { const q = a, g = ga; a = b; ga = gb; b = q; gb = g; }
        if (ga > most2) { k = -1; break; }
        if (gb <= most2) { stack[top] = b; gaps[top] = gb; top += 1; }
        k = a;
      }
      if (k < 0) continue;
      for (let i = F[k]; i < T[k]; i++) { d = far(i, x, y, best); if (d < best) { last = i; if (first) return d; best = d; most2 = best * best * (1 + 1e-12) + 1e-30; } }
    }
    return best;
  };
  return Object.assign((x, y, most) => look(x, y, most, false), { within: (x, y, r) => look(x, y, r, true) < r });
}
/** the things whose boxes come within r of a place */
export function inBoxes(q, x, y, r, out = []) {
  if (q.x0 - x > r || x - q.x1 > r || q.y0 - y > r || y - q.y1 > r) return out;
  if (q.ids) out.push(...q.ids); else { inBoxes(q.a, x, y, r, out); inBoxes(q.b, x, y, r, out); }
  return out;
}
const wallIndex = (walls) => nearIndex(walls.length, (i) => walls[i].box || withBox(walls[i]).box, null, walls);
/** the same for a few of them, where a look at each is quicker than boxes in boxes */
function fewIndex(walls) {
  const n = walls.length, M = new Float64Array(n * PIECE), arc = new Uint8Array(n), B = new Float64Array(n * 4);
  walls.forEach((e, i) => { inRow(M, i * PIECE, e); if (isArc(e)) arc[i] = 1; B.set(e.box || [-Infinity, -Infinity, Infinity, Infinity], i * 4); });
  return (x, y, most) => {
    let d = most;
    for (let i = 0, k = 0, b = 0; i < n; i++, k += PIECE, b += 4) {
      // cheap look first: far pieces can't be the nearest
      if (B[b] - x > d || x - B[b + 2] > d || B[b + 1] - y > d || y - B[b + 3] > d) continue;
      let g;
      if (arc[i] === 1) g = arcGap(M, k, x, y, d); else {
        const x0 = M[k], y0 = M[k + 1], dx = M[k + 2], dy = M[k + 3], l = M[k + 4];
        let t = l ? ((x - x0) * dx + (y - y0) * dy) / l : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        g = hypot(x - x0 - dx * t, y - y0 - dy * t);
      }
      if (g < d) d = g;
    }
    return d;
  };
}
const trees = new WeakMap(), FEW = 40;
let now = null;                     // the pieces that were asked for the last time: it is mostly the same ones
/** what is known of these pieces, looked up or begun */
function asked(walls) {
  const n = walls.length;
  // (a list that was changed since is looked at anew)
  if (!(now && now.walls === walls && now.n === n && now.first === walls[0] && now.mid === walls[n >> 1] && now.last === walls[n - 1])) {
    let t = trees.get(walls);
    if (!t || t.n !== n || t.first !== walls[0] || t.mid !== walls[n >> 1] || t.last !== walls[n - 1]) { t = { walls: null, n, first: walls[0], mid: walls[n >> 1], last: walls[n - 1], near: null, asked: 0 }; trees.set(walls, t); }
    if (now) now.walls = null;
    now = t;
    now.walls = walls;
  }
  spend(n > FEW ? 16 : 3 + n);
  if (!now.near) { if (n > FEW) now.near = wallIndex(walls); else if ((now.asked += 1) > 6 && n) now.near = fewIndex(walls); }
  return now.near;
}
/** is one of these pieces nearer to a place than r? What distance(walls, x, y) < r says, sooner: the first one that is ends it */
export function within(walls, x, y, r) {
  const near = asked(walls);
  if (near && near.within) return near.within(x, y, r);
  if (near) return near(x, y, r) < r;
  for (const e of walls) if (!(e.box && Math.max(e.box[0] - x, x - e.box[2], e.box[1] - y, y - e.box[3]) > r) && gapOn(e, x, y) < r) return true;
  return false;
}
/** the next number over r: what is no further than r is nearer than that */
export const justOver = (r) => r * (1 + 2 ** -52);
/** how far a place is from the nearest of these pieces, and no more than most */
export function distance(walls, x, y, most = Infinity) {
  const near = asked(walls);
  if (near) return near(x, y, most);
  let d = most;
  for (const e of walls) {
    if (e.box && Math.max(e.box[0] - x, x - e.box[2], e.box[1] - y, y - e.box[3]) > d) continue;
    d = Math.min(d, gapOn(e, x, y));
  }
  return d;
}
export function withBox(e) {
  if (!isArc(e)) return { ...e, box: [Math.min(e.x0, e.x1), Math.min(e.y0, e.y1), Math.max(e.x0, e.x1), Math.max(e.y0, e.y1)] };
  // its ends, and where it passes a side of its circle
  const [a, b] = [at(e, 0), at(e, 1)], box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const from = e.sw < 0 ? e.a0 + e.sw : e.a0, w = Math.abs(e.sw);
  for (let q = 0; q < 4; q++) if (turnOf(q * Math.PI / 2 - from) <= w + 1e-9) { if (q === 0) box[2] = e.cx + e.r; else if (q === 1) box[3] = e.cy + e.r; else if (q === 2) box[0] = e.cx - e.r; else box[1] = e.cy - e.r; }
  return { ...e, box };
}

/** walls with the hair-wide gaps between pieces that should meet closed: a line's end is moved, between two arcs comes a
 *  piece of its own: a seam, that says nothing of the shape */
export function joinUp(walls, gap = 6e-4) {
  const out = walls.map((w) => { const { box, ...e } = w; return e; }), apart = (a, b) => hypot(a[0] - b[0], a[1] - b[1]);
  const ends = out.flatMap((w, k) => (isArc(w) ? (Math.abs(w.sw) > TAU - 1e-6 ? [] : [0, 1]) : [0, 1]).map((t) => ({ k, t, p: at(w, t) })));
  // the ends by where they are: only those in the cells round one can be near it
  const cells = new Map(), key = (i, j) => i * 1e7 + j, cell = (p) => [Math.floor(p[0] / gap), Math.floor(p[1] / gap)];
  ends.forEach((e, i) => { e.i = i; const k = key(...cell(e.p)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(e); });
  const round = function* (p) { const [i, j] = cell(p); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) yield* cells.get(key(a, b)) || []; };
  for (const e of ends) { e.loose = true; for (const q of round(e.p)) if (q !== e && apart(e.p, q.p) < 1e-7) { e.loose = false; break; } }
  for (let n = ends.length - 1; n >= 0; n--) {
    const e = ends[n];
    if (!e.loose) continue;
    e.loose = false;
    let q = null, least = gap;
    for (const o of round(e.p)) { if (!o.loose || o.k === e.k) continue; const d = apart(e.p, o.p); if (d < least || (q && d === least && o.i < q.i)) { least = d; q = o; } }
    if (!q) continue;
    q.loose = false;
    const [m, to] = !isArc(out[e.k]) ? [e, q] : [q, e];
    if (!isArc(out[m.k])) Object.assign(out[m.k], m.t ? { x1: to.p[0], y1: to.p[1] } : { x0: to.p[0], y0: to.p[1] });
    else if (apart(e.p, q.p) > SAME / 4) out.push({ x0: e.p[0], y0: e.p[1], x1: q.p[0], y1: q.p[1], seam: true });
  }
  return out.map(withBox);
}

/** where two pieces cross: pairs of their t */
function crossings(a, b) {
  const out = [];
  const E = 1e-7;
  const add = (x, y) => {
    const ts = [a, b].map((e) => { const n = nearestOn(e, x, y); return n.d < 1e-6 ? n.t : null; });
    if (ts[0] !== null && ts[1] !== null) out.push(ts);
  };
  // two that lie on each other for a way (a wall and a longer one below it) are cut at each other's ends
  const alike = () => { for (const e of [a, b]) for (const t of [0, 1]) add(...at(e, t)); };
  if (!isArc(a) && !isArc(b)) {
    const [ax, ay, bx, by] = [a.x1 - a.x0, a.y1 - a.y0, b.x1 - b.x0, b.y1 - b.y0];
    const den = ax * by - ay * bx;
    if (Math.abs(den) < 1e-9 * lengthOf(a) * lengthOf(b)) { alike(); return out; }
    const t = ((b.x0 - a.x0) * by - (b.y0 - a.y0) * bx) / den;
    if (t > -1e-3 && t < 1.001) add(a.x0 + ax * t, a.y0 + ay * t);
    return out;
  }
  if (isArc(a) !== isArc(b)) {
    const [l, c] = isArc(a) ? [b, a] : [a, b];
    const [dx, dy] = heading(l, 0);
    const s = (c.cx - l.x0) * dx + (c.cy - l.y0) * dy;
    const h = hypot(l.x0 + dx * s - c.cx, l.y0 + dy * s - c.cy);
    if (h > c.r + E) return out;
    const q = Math.sqrt(Math.max(0, c.r * c.r - h * h));
    for (const w of q < 1e-6 ? [0] : [-q, q]) add(l.x0 + dx * (s + w), l.y0 + dy * (s + w));
    return out;
  }
  const [dx, dy] = [b.cx - a.cx, b.cy - a.cy];
  const d = hypot(dx, dy);
  if (d < 1e-7 && Math.abs(a.r - b.r) < 1e-6) alike();
  if (d < 1e-7 || d > a.r + b.r + E || d < Math.abs(a.r - b.r) - E) return out;
  const s = (d * d + a.r * a.r - b.r * b.r) / (2 * d);
  const h = Math.sqrt(Math.max(0, a.r * a.r - s * s));
  for (const w of h < 1e-6 ? [0] : [-h, h]) add(a.cx + (dx * s - dy * w) / d, a.cy + (dy * s + dx * w) / d);
  return out;
}

/**
 * The closed curves at distance d from the walls. blocked(x, y): true inside the metal that has to stay.
 * close: ends this near are one point.
 * -> {loops: [[piece, ...], ...], broken: true when some did not close (then don't cut with them)}
 */
export function offsetLoops(walls, d, blocked, close = SAME) {
  const cands = [];
  const ends = [];
  for (const e of walls) {
    if (isArc(e)) {
      cands.push({ cx: e.cx, cy: e.cy, r: e.r + d, a0: e.a0, sw: e.sw });
      if (e.r - d > 1e-7) cands.push({ cx: e.cx, cy: e.cy, r: e.r - d, a0: e.a0, sw: e.sw });
      if (Math.abs(e.sw) > TAU - 1e-6) continue;
    } else {
      const [ux, uy] = heading(e, 0);
      for (const s of [d, -d]) cands.push({ x0: e.x0 - uy * s, y0: e.y0 + ux * s, x1: e.x1 - uy * s, y1: e.y1 + ux * s });
    }
    for (const t of [0, 1]) {
      const p = at(e, t), h = heading(e, t);
      const same = ends.find((q) => hypot(q.p[0] - p[0], q.p[1] - p[1]) < close);
      if (same) { same.n += 1; same.smooth = same.n === 2 && Math.abs(same.h[0] * h[1] - same.h[1] * h[0]) < Math.max(1e-6, Math.min(1e-3, close / 2 / d)); } else ends.push({ p, h, n: 1, smooth: false });
    }
  }
  // where two pieces run on smoothly the moved pieces already meet
  for (const q of ends) if (!q.smooth) cands.push({ cx: q.p[0], cy: q.p[1], r: d, a0: 0, sw: TAU });

  const list = cands.map(withBox);
  spend(40 * list.length + list.length ** 2 / 2 + walls.length ** 2 / 4);
  const cuts = list.map((e) => (isArc(e) && Math.abs(e.sw) > TAU - 1e-6 ? [] : [0, 1]));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [a, b] = [list[i].box, list[j].box];
      if (a[0] > b[2] + 1e-6 || b[0] > a[2] + 1e-6 || a[1] > b[3] + 1e-6 || b[1] > a[3] + 1e-6) continue;
      for (const [s, t] of crossings(list[i], list[j])) { cuts[i].push(s); cuts[j].push(t); }
    }
  }
  const good = (p) => distance(walls, p[0], p[1]) >= d - 1e-6 && !blocked(p[0], p[1]);
  const loops = [], open = [];
  list.forEach((e, i) => {
    const l = lengthOf(e);
    const { box, ...bare } = e;
    const ts = cuts[i].sort((a, b) => a - b).filter((t, j, all) => !j || (t - all[j - 1]) * l > 1e-6);
    if (!ts.length) { if ([0.1, 0.35, 0.6, 0.85].every((t) => good(at(e, t)))) loops.push([bare]); return; }
    if (isArc(e) && Math.abs(e.sw) > TAU - 1e-6) ts.push(ts[0] + 1);
    for (let j = 1; j < ts.length; j++) {
      const [a, b] = [ts[j - 1], ts[j]];
      if ((b - a) * l < 1e-6) continue;
      if ([0.25, 0.5, 0.75].every((t) => good(at(e, a + (b - a) * t)))) open.push(part(bare, a, b));
    }
  });
  // two walls can give the same curve: keep it once
  const uniq = [];
  for (const e of open) {
    const [a, m, b] = [0, 0.5, 1].map((t) => at(e, t));
    const near = (p, q) => hypot(p[0] - q[0], p[1] - q[1]) < close;
    if (!uniq.some((u) => near(u.m, m) && ((near(u.a, a) && near(u.b, b)) || (near(u.a, b) && near(u.b, a))))) uniq.push({ e, a, m, b });
  }
  let broken = false;
  while (uniq.length) {
    const { e } = uniq.pop();
    const loop = [e], start = at(e, 0);
    for (let end = at(e, 1); hypot(end[0] - start[0], end[1] - start[1]) > close;) {
      let best = null;
      for (const u of uniq) for (const [q, back] of [[u.a, false], [u.b, true]]) {
        const g = hypot(q[0] - end[0], q[1] - end[1]);
        if (g < close && (!best || g < best.g)) best = { u, back, g };
      }
      if (!best) { broken = true; break; }
      uniq.splice(uniq.indexOf(best.u), 1);
      const next = best.back ? flip(best.u.e) : best.u.e;
      loop.push(next);
      end = at(next, 1);
    }
    if (loop.reduce((s, q) => s + lengthOf(q), 0) > 1e-4) loops.push(loop);
  }
  return { loops, broken };
}

/** closed curves are drawn no further than this from where they are */
export const DRAWN = 1.5e-4;
/**
 * Round everything that stands on a grid, as closed curves of lines and arcs: [[piece, ...], ...], it on their left.
 * g: {X0, Y0, nx, ny, cx, cy}; full(i, j): it stands on this cell's middle (or a list of 1 and 0, row by row); stands(x, y): is it here? A curve's points
 * are found exactly between a cell with it and one without, so the curves always close, whatever they go round.
 */
export function traceLoops(g, full, stands) {
  const { X0, Y0, nx, ny, cx, cy } = g, W = nx + 2;
  spend(2 * nx * ny);
  // cells from -1 to nx: round the grid there is nothing
  // (each is asked for four times)
  const there = new Uint8Array(W * (ny + 2));
  if (full.length === nx * ny) for (let j = 0; j < ny; j++) there.set(full.subarray(j * nx, (j + 1) * nx), (j + 1) * W + 1);
  else for (let j = 0; j < ny; j++) for (let i = 0, c = (j + 1) * W + 1; i < nx; i++, c++) if (full(i, j)) there[c] = 1;
  const on = (i, j) => there[(j + 1) * W + i + 1], place = (i, j) => [X0 + (i + 0.5) * cx, Y0 + (j + 0.5) * cy];
  const known = new Map(), next = new Map();
  const point = (e) => {                     // e: between a cell and the next one, along x (even) or y (odd)
    if (!known.has(e)) {
      const n = e >> 1, i = n % W - 1, j = Math.floor(n / W) - 1, [p, q] = [[i, j], e & 1 ? [i, j + 1] : [i + 1, j]];
      let [a, b] = on(...p) ? [place(...p), place(...q)] : [place(...q), place(...p)];
      for (let k = 0; k < 17; k++) { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (stands(m[0], m[1])) a = m; else b = m; }
      known.set(e, b);
    }
    return known.get(e);
  };
  const key = (i, j, up) => 2 * ((j + 1) * W + i + 1) + (up ? 1 : 0);
  // the next 0 or 1 from a place on: known for all places up to it, for two rows apart
  const A = [-1, -1, -1, -1], B = [-2, -2, -2, -2], find = (v, c, k) => { if (c < A[k] || c > B[k]) { const p = there.indexOf(v, c); A[k] = c; B[k] = p < 0 ? there.length + W : p; } return B[k]; };
  let same = 0;
  for (let j = -1; j < ny; j++) for (let i = -1, c = (j + 1) * W; i < nx; i++, c++) {
    const s = there[c] | (there[c + 1] << 1) | (there[c + W + 1] << 2) | (there[c + W] << 3);
    if (!s || s === 15) {
      // (nothing changes here: on to where something does)
      if ((same += 1) > 12) { const v = s ? 0 : 1; i += Math.max(0, Math.min(find(v, c + 2, v), find(v, c + W + 2, 2 + v) - W) - 2 - c); c = (j + 1) * W + i + 1; same = 0; }
      continue;
    }
    same = 0;
    const [S, E, N, O] = [key(i, j, 0), key(i + 1, j, 1), key(i, j + 1, 0), key(i, j, 1)];
    // it on the left; two cells that touch at a corner only are two pieces
    for (const [a, b] of { 1: [[S, O]], 2: [[E, S]], 3: [[E, O]], 4: [[N, E]], 5: [[S, O], [N, E]], 6: [[N, S]], 7: [[N, O]], 8: [[O, N]], 9: [[S, N]], 10: [[E, S], [O, N]], 11: [[E, N]], 12: [[O, E]], 13: [[S, E]], 14: [[O, S]] }[s]) next.set(a, b);
  }
  const out = [];
  for (const first of [...next.keys()]) {
    if (!next.has(first)) continue;
    const pts = [];
    for (let e = first; next.has(e);) { const p = point(e), l = pts[pts.length - 1]; if (!l || hypot(p[0] - l[0], p[1] - l[1]) > 1e-6) pts.push(p); const n = next.get(e); next.delete(e); e = n; }
    if (pts.length > 1 && hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-6) pts.pop();
    if (pts.length > 7) out.push(drawn(between(corners(pts, Math.max(cx, cy), stands), stands)));
  }
  return out;
}
/** closed points along an outline, each about a cell from the next: with the corners between them -> [[x, y, corner]] */
function corners(pts, cell, stands) {
  const n = pts.length, P = (i) => pts[((i % n) + n) % n], out = [], way = (a, b) => { const l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const turn = (u, v) => Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
  for (let i = 0; i < n; i++) {
    out.push(P(i));
    // the ways that lead to these two points and on from them are straight, and meet between the two
    const [a, b] = [P(i), P(i + 1)], u = way(P(i - 2), a), v = way(b, P(i + 3)), w = turn(u, v);
    if (Math.abs(w) < 0.3 || Math.abs(turn(way(P(i - 2), P(i - 1)), way(P(i - 1), a))) > 0.1 || Math.abs(turn(way(b, P(i + 2)), way(P(i + 2), P(i + 3)))) > 0.1) continue;
    const den = u[0] * v[1] - u[1] * v[0], s = ((b[0] - a[0]) * v[1] - (b[1] - a[1]) * v[0]) / den, t = ((b[0] - a[0]) * u[1] - (b[1] - a[1]) * u[0]) / den;
    if (Math.abs(den) > 1e-6 && s > -1e-6 && t < 1e-6 && s < 3 * cell && -t < 3 * cell) {
      let c = [a[0] + u[0] * s, a[1] + u[1] * s], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      // in a hollow corner no further than there is room
      if (w < 0 && stands(...c) && !stands(...m)) { for (let k = 0; k < 16; k++) { const q = [(c[0] + m[0]) / 2, (c[1] + m[1]) / 2]; if (stands(...q)) c = q; else m = q; } c = m; }
      out.push([...c, true]);
    }
  }
  return out;
}
/** closed points with more between them wherever the way from one to the next is not straight */
function between(pts, stands) {
  const out = [];
  const put = (a, b, deep) => {
    const l = hypot(b[0] - a[0], b[1] - a[1]);
    if (deep > 5 || l < 1e-3) return;
    // from the middle outward where it stands, else inward (it is on the left), but not over to something else
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], side = stands(...m) ? 1 : -1, n = [side * (b[1] - a[1]) / l, -side * (b[0] - a[0]) / l], on = (t) => stands(m[0] + n[0] * t, m[1] + n[1] * t) === (side > 0);
    let [lo, hi] = [0, 2e-5];
    while (hi < l && on(hi)) { lo = hi; hi *= 2; }
    if (!lo || hi >= l) return;
    for (let k = 0; k < 12; k++) { const t = (lo + hi) / 2; if (on(t)) lo = t; else hi = t; }
    if (hi < 4e-5) return;
    const p = [m[0] + n[0] * hi, m[1] + n[1] * hi];
    put(a, p, deep + 1);
    out.push(p);
    put(p, b, deep + 1);
  };
  pts.forEach((p, i) => { out.push(p); put(p, pts[(i + 1) % pts.length], 0); });
  return out;
}
/** closed points as few lines and arcs, none further than e from them */
function drawn(pts, e = DRAWN) {
  // begin at a corner, or else where it bends most
  let from = pts.findIndex((p) => p[2]);
  if (from < 0) { const n = pts.length, bend = (i) => { const [a, b, c] = [pts[(i + n - 3) % n], pts[i], pts[(i + 3) % n]]; return Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])); }; from = pts.reduce((m, _p, i) => (bend(i) > bend(m) ? i : m), 0); }
  const q = [...pts.slice(from), ...pts.slice(0, from + 1)], out = [];
  const line = (i, j) => { const l = { x0: q[i][0], y0: q[i][1], x1: q[j][0], y1: q[j][1] }; for (let k = i + 1; k < j; k++) if (nearestOn(l, ...q[k]).d > e) return null; return l; };
  const arc = (i, j) => {
    if (j - i < 4) return null;
    const c = circle([q[i], q[(i + j) >> 1], q[j]]);
    if (!c || c[2] > 60) return null;
    const ang = (p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
    let sw = 0;
    for (let k = i + 1; k <= j; k++) { let d = ang(q[k]) - ang(q[k - 1]); d = d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d; if (sw && Math.sign(d) !== Math.sign(sw) && Math.abs(d) * c[2] > e) return null; sw += d; if (Math.abs(hypot(q[k][0] - c[0], q[k][1] - c[1]) - c[2]) > e) return null; }
    if (Math.abs(sw) > 5) return null;
    return { cx: c[0], cy: c[1], r: c[2], a0: ang(q[i]), sw };
  };
  for (let i = 0; i < q.length - 1;) {
    let stop = i + 1;
    while (stop < q.length - 1 && !q[stop][2]) stop += 1;               // nothing runs on over a corner
    // the longest that fits: twice as far each time, then back
    const reach = (fit) => { let [good, j, best] = [i + 1, 2, null]; for (; i + j <= stop; j *= 2) { const f = fit(i, i + j); if (!f && j > 4) break; if (f) [good, best] = [i + j, f]; } for (let a = good, b = Math.min(stop, i + j); a < b;) { const m = (a + b + 1) >> 1, f = fit(i, m); if (f) { a = m; [good, best] = [m, f]; } else b = m - 1; } return [good, best]; };
    const [a, l] = reach(line), [b, c] = reach(arc);
    if (c && b > a + 2) { out.push(c); i = b; } else { out.push(l || line(i, i + 1)); i = l ? a : i + 1; }
  }
  return out;
}

/** the place on a loop nearest to x, y: {i, t, d, p} */
export function nearestOnLoop(loop, x, y) {
  let best = null;
  loop.forEach((e, i) => { const n = nearestOn(e, x, y); if (!best || n.d < best.d) best = { i, ...n }; });
  return { ...best, p: at(loop[best.i], best.t) };
}
/** the same loop, starting at piece i, t */
export function startAt(loop, i, t) {
  const out = [];
  if (t < 1 - 1e-9) out.push(part(loop[i], t, 1));
  for (let j = 1; j < loop.length; j++) out.push(loop[(i + j) % loop.length]);
  if (t > 1e-9) out.push(part(loop[i], 0, t));
  return out.filter((e) => lengthOf(e) > 1e-7);
}
export const flipLoop = (loop) => [...loop].reverse().map(flip);
