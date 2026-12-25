// photo_edges.js - what is seen in a photo: the sheet of paper under a part, and the part's edges, holes and openings as circles, lines and arcs. Only numbers go in and come out, no page
// and nothing from the net; photo_worker.js runs it beside the page (tested with node --test: test_photo_edges.mjs).
//   greyOf(data, w, h)              the picture (RGBA) as brightness
//   findSheet(grey, w, h)           the four corners of a sheet: {quad, bend, off: how far its edges are from straight, sides, dark: darker than what is round it}, or null
//   findShapes(grey, w, h, how)     closed outlines and round edges: [{id, kind: 'round' | 'loop', c, r, nodes, pts, area, inside: the id of what lies round it, off, whole}], the biggest first
// How: the picture is blurred a little; where brightness changes most, across the edge, is an edge point, to a tenth of a pixel; points that go on into each other are a chain
// (Canny's edges, chained as Devernay does); chains whose ends meet are one. A chain that closes is a circle, when one fits by least squares, else it is cut into lines and arcs: of all
// ways to cut it the one with the smallest error, each piece more having to be worth it.
// Nodes: the corners of an outline, {x, y, r: its round corner, b: how far the way to the next one bulges, the tangent of a quarter of its arc's angle}: as build_free.js has them. All in pixels, Y down.
import { bendOf, lineThrough, ordered, solve, straight } from './photo_flat.js';
import { castOf, lit } from './photo_shadow.js';

export function greyOf(data, w, h) { const g = new Float32Array(w * h); for (let i = 0, p = 0; i < g.length; i += 1, p += 4) g[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]; return g; }
/** smaller, each pixel the mean of what it covers: {g, w, h, k: so many of the old pixels to a new one} */
export function smaller(g, w, h, most) {
  const k = Math.max(1, Math.ceil(Math.max(w, h) / most));
  if (k === 1) return { g, w, h, k };
  const W = Math.floor(w / k), H = Math.floor(h / k), out = new Float32Array(W * H);
  for (let j = 0; j < H; j += 1) for (let i = 0; i < W; i += 1) { let s = 0; for (let b = 0; b < k; b += 1) for (let a = 0, p = (j * k + b) * w + i * k; a < k; a += 1) s += g[p + a]; out[j * W + i] = s / k / k; }
  return { g: out, w: W, h: H, k };
}
export function blurred(g, w, h, sigma) {
  const n = Math.ceil(3 * sigma), c = Array.from({ length: n + 1 }, (_v, i) => Math.exp(-i * i / 2 / sigma / sigma)), sum = c.reduce((s, v, i) => s + (i ? 2 * v : v), 0), k = Float32Array.from(c.map((v) => v / sum)), a = new Float32Array(w * h), b = new Float32Array(w * h);
  const line = (from, to, at, step, long) => { for (let i = 0; i < long; i += 1) { let s = k[0] * from[at + i * step]; for (let q = 1; q <= n; q += 1) s += k[q] * (from[at + Math.max(0, i - q) * step] + from[at + Math.min(long - 1, i + q) * step]); to[at + i * step] = s; } };
  for (let j = 0; j < h; j += 1) line(g, a, j * w, 1, w);
  // (row by row, too: from column to column nothing would be near in memory)
  for (let j = 0; j < h; j += 1) {
    const o = j * w;
    for (let i = 0; i < w; i += 1) b[o + i] = k[0] * a[o + i];
    for (let q = 1; q <= n; q += 1) { const u = Math.max(0, j - q) * w, d = Math.min(h - 1, j + q) * w, c1 = k[q]; for (let i = 0; i < w; i += 1) b[o + i] += c1 * (a[u + i] + a[d + i]); }
  }
  return b;
}
const nth = (list, t) => { const s = Float32Array.from(list).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(t * s.length))] : 0; };

// ------------------------------------------------------------------ edge points, and chains of them
/** seen: which pixels are part of the picture (1), or null. low, high: how strong an edge has to be to go on, and to begin; 0: by the picture itself */
export function chains(g, w, h, { seen = null, low = 0, high = 0, box = null } = {}) {
  const [x0, y0, x1, y1] = box || [0, 0, w, h], gx = new Float32Array(w * h), gy = new Float32Array(w * h), m = new Float32Array(w * h), some = [];
  for (let y = Math.max(2, y0); y < Math.min(h - 2, y1); y += 1) for (let x = Math.max(2, x0), i = y * w + x; x < Math.min(w - 2, x1); x += 1, i += 1) {
    if (seen && !(seen[i - 2] && seen[i + 2] && seen[i - 2 * w] && seen[i + 2 * w])) continue;
    gx[i] = (g[i + 1] - g[i - 1]) / 2; gy[i] = (g[i + w] - g[i - w]) / 2; m[i] = Math.hypot(gx[i], gy[i]);
    if ((x * 7 + y * 13) % 29 === 0) some.push(m[i]);
  }
  // most of a picture is no edge: what is there is its noise
  const noise = nth(some, 0.5), strong = nth(some, 0.995), hi = high || Math.max(1.6, Math.min(5 * noise, 0.22 * strong), 0.1 * strong), lo = low || 0.4 * hi;
  const xs = [], ys = [], us = [], vs = [], ms = [], at = new Int32Array(w * h).fill(-1);
  for (let y = Math.max(3, y0); y < Math.min(h - 3, y1); y += 1) for (let x = Math.max(3, x0), i = y * w + x; x < Math.min(w - 3, x1); x += 1, i += 1) {
    const c = m[i];
    if (c < lo) continue;
    const ax = Math.abs(gx[i]), ay = Math.abs(gy[i]);
    let dx = 0, dy = 0;
    if (m[i - 1] < c && c >= m[i + 1] && ax >= ay) dx = 1; else if (m[i - w] < c && c >= m[i + w] && ax <= ay) dy = 1; else continue;
    const a = dx ? m[i - 1] : m[i - w], b = dx ? m[i + 1] : m[i + w], t = 0.5 * (a - b) / (a - 2 * c + b);
    at[i] = xs.length;
    xs.push(x + dx * t + 0.5); ys.push(y + dy * t + 0.5); us.push(gx[i]); vs.push(gy[i]); ms.push(c);
  }
  // who follows whom: the neighbour that lies on along the edge, dark and bright on the same sides
  const n = xs.length, next = new Int32Array(n).fill(-1), prev = new Int32Array(n).fill(-1);
  const goes = (p, q) => { const dx = xs[q] - xs[p], dy = ys[q] - ys[p], a = vs[p] * dx - us[p] * dy, b = vs[q] * dx - us[q] * dy; return a * b <= 0 || us[p] * us[q] + vs[p] * vs[q] <= 0 ? 0 : (a > 0 ? 1 : -1) / (Math.hypot(dx, dy) + 1e-6); };
  for (let p = 0; p < n; p += 1) {
    const x = Math.floor(xs[p]), y = Math.floor(ys[p]);
    let f = -1, b = -1, fs = 0, bs = 0;
    for (let j = -2; j <= 2; j += 1) for (let i = -2; i <= 2; i += 1) {
      const q = at[(y + j) * w + x + i];
      if (q === undefined || q < 0 || q === p) continue;
      const s = goes(p, q);
      if (s > fs) { fs = s; f = q; } else if (s < bs) { bs = s; b = q; }
    }
    if (f >= 0 && next[p] !== f) { const o = prev[f]; if (o < 0 || goes(o, f) < fs) { if (next[p] >= 0) prev[next[p]] = -1; next[p] = f; if (o >= 0) next[o] = -1; prev[f] = p; } }
    if (b >= 0 && prev[p] !== b) { const o = next[b]; if (o < 0 || goes(o, b) > bs) { if (prev[p] >= 0) next[prev[p]] = -1; prev[p] = b; if (o >= 0) prev[o] = -1; next[b] = p; } }
  }
  const good = new Uint8Array(n), out = [];
  for (let p = 0; p < n; p += 1) if (ms[p] >= hi && !good[p]) { good[p] = 1; for (const go of [next, prev]) for (let q = go[p]; q >= 0 && !good[q]; q = go[q]) good[q] = 1; }
  const done = new Uint8Array(n);
  for (let p = 0; p < n; p += 1) {
    if (!good[p] || done[p]) continue;
    let s = p;
    for (let q = prev[p]; q >= 0 && good[q] && q !== p; q = prev[q]) s = q;
    const pts = [];
    let q = s, sum = 0;
    for (; q >= 0 && good[q] && !done[q]; q = next[q]) { done[q] = 1; pts.push([xs[q], ys[q]]); sum += ms[q]; }
    if (pts.length > 3) out.push({ pts, closed: q === s, strong: sum / pts.length });
  }
  return { list: out, hi, lo, noise, gx, gy, m };
}
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const heads = (pts, end) => { const n = Math.min(pts.length - 1, 9), [a, b] = end ? [pts.at(-1 - n), pts.at(-1)] : [pts[0], pts[n]], l = gap(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
/** the points between two ends that go on into each other smoothly, a bend as they begin and end: without them a wide gap would be anybody's guess. None where there is a corner */
function bridge(p, u, q, v, d) {
  const on = [(q[0] - p[0]) / d, (q[1] - p[1]) / d];
  if (Math.min(u[0] * on[0] + u[1] * on[1], v[0] * on[0] + v[1] * on[1]) < 0.8) return [];
  const n = Math.round(d);
  return Array.from({ length: n - 1 }, (_v, i) => { const t = (i + 1) / n, a = t * t * (3 - 2 * t), b = t * (1 - t) * (1 - t) * d, c = t * t * (t - 1) * d; return [0, 1].map((k) => p[k] * (1 - a) + q[k] * a + u[k] * b + v[k] * c); });
}
/** chains whose ends lie near each other as one: a corner, a crossing with a shadow's edge or a bright spot parts them. far: how wide a gap may be, in pixels */
export function joined(list, far, most = 260) {
  // (of thousands of scratches only the longest: the time goes with the square of how many there are)
  const all = [...list].sort((a, b) => b.pts.length - a.pts.length).filter((c, i) => c.closed || i < most).map((c) => ({ ...c }));
  for (;;) {
    let best = null, least = Infinity;
    const open = all.filter((c) => !c.closed && c.pts.length > 5);
    for (const a of open) for (const b of open) {
      const p = a.pts.at(-1), q = b.pts[0];
      const cut = a.tail || b.head, own = Math.max(cut ? Math.max(far, 64) : 0, a === b ? Math.max(far, Math.min(90, 0.16 * a.pts.length)) : far);          // (its own two ends may be further apart, and those between which a shadow's edge was taken out)
      if (Math.abs(p[0] - q[0]) > own || Math.abs(p[1] - q[1]) > own) continue;
      const d = gap(p, q), long = Math.min(a.pts.length, b.pts.length);
      if (d > own || (a !== b && d > 0.35 * long) || (a === b && a.pts.length < 12)) continue;
      // (it goes on the way it went, or turns a corner; it does not turn back)
      const u = heads(a.pts, true), v = heads(b.pts, false), on = d > 5 ? [(q[0] - p[0]) / d, (q[1] - p[1]) / d] : u, turn = 2 - (u[0] * on[0] + u[1] * on[1]) - (v[0] * on[0] + v[1] * on[1]);
      if (d > (a === b ? 9 : 5) && (u[0] * on[0] + u[1] * on[1] < -0.3 || v[0] * on[0] + v[1] * on[1] < -0.3)) continue;
      if (cut && d > far && a !== b && Math.min(u[0] * on[0] + u[1] * on[1], v[0] * on[0] + v[1] * on[1]) < (a.tail && b.head ? 0.86 : 0.95)) continue;
      const cost = d * (1 + 1.5 * turn) + 2 * turn;
      if (cost < least) { least = cost; best = [a, b, d]; }
    }
    if (!best) return all;
    const [a, b, d] = best, way = d > 6 ? bridge(a.pts.at(-1), heads(a.pts, true), b.pts[0], heads(b.pts, false), d) : [];
    a.gaps = (a.gaps || 0) + (a === b ? 0 : b.gaps || 0) + d;
    if (a === b) { a.closed = true; a.pts = [...a.pts, ...way]; } else { a.strong = (a.strong * a.pts.length + b.strong * b.pts.length) / (a.pts.length + b.pts.length); a.pts = [...a.pts, ...way, ...b.pts]; a.tail = b.tail; all.splice(all.indexOf(b), 1); }
  }
}

/** A chain that has come round and gone on beside its own beginning, or along a chamfer, closes where it comes by itself: of all such places the one that leaves the least of it over */
export function comeRound(c) {
  const n = c.pts.length, p = c.pts;
  if (c.closed || n < 60) return c;
  const way = (i) => { const a = p[Math.max(0, i - 4)], b = p[Math.min(n - 1, i + 4)], l = gap(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  let best = null, most = 0.62 * n;
  for (let i = 0; i < 0.35 * n; i += 2) for (let j = n - 1; j - i > most; j -= 2) { const d = gap(p[i], p[j]); if (d > 7) { j -= 2 * Math.floor((d - 7) / 4); continue; } const u = way(i), v = way(j); if (u[0] * v[0] + u[1] * v[1] > 0.75) { best = [i, j]; most = j - i; } }
  return best ? { ...c, pts: p.slice(best[0], best[1] + 1), closed: true } : c;
}

// ------------------------------------------------------------------ circles, lines and arcs by least squares
/** the circle through points: {c, r, off: how far they are from it in the mean, most}; null: they are none */
export function circleOf(pts) {
  const n = pts.length, m = [0, 1].map((k) => pts.reduce((s, p) => s + p[k], 0) / n);
  let A = Array.from({ length: 3 }, () => [0, 0, 0]), b = [0, 0, 0];
  for (const p of pts) { const row = [p[0] - m[0], p[1] - m[1], 1], z = row[0] * row[0] + row[1] * row[1]; for (let i = 0; i < 3; i += 1) { b[i] += row[i] * z; for (let j = 0; j < 3; j += 1) A[i][j] += row[i] * row[j]; } }
  const s = solve(A, b);
  if (!s) return null;
  let c = [m[0] + s[0] / 2, m[1] + s[1] / 2], r = Math.sqrt(Math.max(0, s[2] + s[0] * s[0] / 4 + s[1] * s[1] / 4));
  for (let it = 0; it < 4; it += 1) {                     // (the distance itself, not its square)
    A = Array.from({ length: 3 }, () => [0, 0, 0]); b = [0, 0, 0];
    for (const p of pts) { const x = p[0] - c[0], y = p[1] - c[1], d = Math.hypot(x, y) || 1e-9, row = [x / d, y / d, 1], e = d - r; for (let i = 0; i < 3; i += 1) { b[i] += row[i] * e; for (let j = 0; j < 3; j += 1) A[i][j] += row[i] * row[j]; } }
    const q = solve(A, b);
    if (!q) break;
    c = [c[0] + q[0], c[1] + q[1]]; r += q[2];
  }
  let sum = 0, most = 0;
  for (const p of pts) { const e = Math.abs(gap(p, c) - r); sum += e * e; most = Math.max(most, e); }
  return Number.isFinite(r) && r > 0 ? { c, r, off: Math.sqrt(sum / n), most } : null;
}
/** the same where some of the points are off, at a scratch, a bright spot or a shadow's edge: they do not count. share: how many do. metal: 1 when it lies round the circle, as it does round a hole: then a shadow
 *  pulls the edge inward and never out, and what lies further in is the first to go; -1: a round part */
function roundOf(pts, metal = 0) {
  let f = circleOf(pts), on = pts;
  for (let k = 0; f && k < 6; k += 1) {
    const e = pts.map((p) => gap(p, f.c) - f.r), mid1 = nth(e.map(Math.abs), 0.5), lim = Math.max(0.55, 0.004 * f.r, 2.2 * mid1), less = metal ? Math.max(0.3, 0.003 * f.r, 1.3 * mid1) : lim, good = pts.filter((_p, i) => (e[i] * metal < 0 ? Math.abs(e[i]) <= less : Math.abs(e[i]) <= lim));
    if (good.length < 0.6 * pts.length || good.length < 8) break;
    const g = circleOf(good);
    if (!g) break;
    const same = good.length === on.length;
    f = g; on = good;
    if (same) break;
  }
  return f && { ...f, share: on.length / pts.length };
}
/** The best way to cut a chain into lines and arcs: [{from, to: numbers of points, arc}]. closed: it comes back to its first point */
function cuts(pts, noise) {
  const N = pts.length, step = Math.max(1, Math.ceil(N / 320)), B = Math.floor(N / step), m = [0, 1].map((k) => pts.reduce((s, p) => s + p[k], 0) / N), S = Array.from({ length: 9 }, () => new Float64Array(B + 1));
  const at = (q) => (q === B ? N : q * step);
  for (let q = 0; q < B; q += 1) {
    for (let k = 0; k < 9; k += 1) S[k][q + 1] = S[k][q];
    for (let i = at(q); i < at(q + 1); i += 1) { const x = pts[i][0] - m[0], y = pts[i][1] - m[1], z = x * x + y * y; [x, y, x * x, x * y, y * y, x * z, y * z, z, z * z].forEach((v, k) => { S[k][q + 1] += v; }); }
  }
  /** the error of a line, or an arc, through the points from block a to b, as a sum of squares */
  const errors = (a, b) => {
    const n = at(b) - at(a), [x, y, xx, xy, yy, xz, yz, z, zz] = S.map((s) => (s[b] - s[a]) / n), vx = xx - x * x, vxy = xy - x * y, vy = yy - y * y, line = Math.max(0, (vx + vy) / 2 - Math.hypot((vx - vy) / 2, vxy));
    let arc = Infinity;
    const cz = [xz - x * z, yz - y * z], det = vx * vy - vxy * vxy;
    if (n > 7 && det > 1e-9) {
      const D = (cz[0] * vy - cz[1] * vxy) / det, E = (cz[1] * vx - cz[0] * vxy) / det, F = z - D * x - E * y, r2 = F + (D * D + E * E) / 4, sq = zz - z * z - D * cz[0] - E * cz[1];
      if (r2 > 4) arc = Math.max(0, sq) / 4 / r2;
    }
    return { n, line, arc };
  };
  const line = 28, arc = 36, s2 = noise * noise, weigh = (n, e) => Math.min(n, 60) * e / s2, cost = new Float64Array(B + 1).fill(Infinity), from = new Int32Array(B + 1), isArc = new Uint8Array(B + 1);
  cost[0] = 0;
  const least = Math.max(1, Math.ceil(5 / step));
  for (let b = least; b <= B; b += 1) for (let a = 0; a <= b - least; a += 1) {
    if (cost[a] + line >= cost[b]) continue;
    const e = errors(a, b), l = cost[a] + line + weigh(e.n, e.line), r = cost[a] + arc + weigh(e.n, e.arc);
    if (l < cost[b]) { cost[b] = l; from[b] = a; isArc[b] = 0; }
    if (r < cost[b]) { cost[b] = r; from[b] = a; isArc[b] = 1; }
  }
  const out = [];
  for (let b = B; b > 0; b = from[b]) out.unshift({ from: at(from[b]), to: at(b), arc: !!isArc[b] });
  return out;
}
const cross = (u, v) => u[0] * v[1] - u[1] * v[0], dot = (u, v) => u[0] * v[0] + u[1] * v[1], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1]];
/** one piece with its numbers: {arc, c, r, w: the angle it goes round, or c, d: the line}, by those of its points that are not beside a corner */
function fitted(pts, q) {
  const n = q.to - q.from, off = Math.min(4, Math.floor(n / 6)), of = [];
  for (let i = q.from + off; i < q.to - off; i += 1) of.push(pts[i % pts.length]);
  const trim = (fit, dist) => { let list = of, f = fit(list); for (let k = 0; f && k < 2; k += 1) { const lim = Math.max(0.35, 2.5 * f.off), good = list.filter((p) => dist(f, p) <= lim); if (good.length < Math.max(3, 0.6 * of.length) || good.length === list.length) break; list = good; f = fit(list) || f; } return f; };
  if (q.arc) {
    const f = trim(circleOf, (c, p) => Math.abs(gap(p, c.c) - c.r));
    if (f) {
      let w = 0;
      for (let i = q.from + 1; i < q.to; i += 1) { const u = sub(pts[(i - 1) % pts.length], f.c), v = sub(pts[i % pts.length], f.c); w += Math.atan2(cross(u, v), dot(u, v)); }
      const flat = f.r * (1 - Math.cos(Math.min(Math.PI, Math.abs(w)) / 2));
      if (flat > 0.9 && f.r < 30000) return { ...q, c: f.c, r: truer(f.r), w, off: f.off };
    }
  }
  const f = trim(lineThrough, (l, p) => Math.abs(cross(l.d, sub(p, l.c)))), a = pts[q.from % pts.length], b = pts[(q.to - 1) % pts.length], d = dot(f.d, sub(b, a)) < 0 ? [-f.d[0], -f.d[1]] : f.d;
  return { ...q, arc: false, c: f.c, d, off: f.off };
}
/** An edge that is bent lies further in once it is blurred, by the blur squared over twice its radius: SOFT is that blur, with what the camera and drawing the picture anew add */
const SOFT = 1.1, truer = (r) => r + SOFT / 2 / Math.max(r, 2.5);
const turnOf = (u, v) => Math.atan2(cross(u, v), dot(u, v));
/** where two pieces that follow each other meet, near where the points changed over from one to the other */
function meeting(p, q, near) {
  if (!p.arc && !q.arc) { const k = cross(p.d, q.d); if (Math.abs(k) < 0.05) return near; const at = add(p.c, p.d, cross(sub(q.c, p.c), q.d) / k); return gap(at, near) < 25 ? at : near; }
  if (p.arc !== q.arc) {
    const [l, a] = p.arc ? [q, p] : [p, q], foot = add(l.c, l.d, dot(l.d, sub(a.c, l.c))), h = gap(foot, a.c);
    if (h >= a.r - 0.02 * a.r - 0.8) return gap(foot, near) < Math.max(12, 0.35 * a.r) ? foot : near;           // (it goes over into the arc without a corner)
    const s = Math.sqrt(a.r * a.r - h * h), both = [add(foot, l.d, s), add(foot, l.d, -s)].sort((x, y) => gap(x, near) - gap(y, near));
    return gap(both[0], near) < 15 ? both[0] : near;
  }
  const d = gap(p.c, q.c), u = sub(q.c, p.c), x = (d * d + p.r * p.r - q.r * q.r) / 2 / d, h2 = p.r * p.r - x * x;
  if (!(d > 1e-6)) return near;
  const foot = add(p.c, u, x / d);
  if (h2 < 0.04 * Math.min(p.r, q.r) ** 2) return gap(foot, near) < 15 ? foot : near;
  const s = Math.sqrt(h2) / d, both = [[foot[0] - u[1] * s, foot[1] + u[0] * s], [foot[0] + u[1] * s, foot[1] - u[0] * s]].sort((a, b) => gap(a, near) - gap(b, near));
  return gap(both[0], near) < 15 ? both[0] : near;
}
/** how much the points of a chain jump about, in pixels */
function jumps(pts) { const d = []; for (let i = 3; i < pts.length - 3; i += 1) { const a = pts[i - 3], b = pts[i + 3], l = gap(a, b) || 1; d.push(Math.abs(cross(sub(b, a), sub(pts[i], a))) / l); } return Math.max(0.15, Math.min(0.45, 2.2 * nth(d, 0.5))); }
/** A closed chain as nodes: {nodes, off: how far its points are from that in the mean, n: how many pieces} */
export function outlineOf(raw, noise = jumps(raw)) {
  const area = raw.reduce((s, p, i) => s + cross(p, raw[(i + 1) % raw.length]), 0);
  let pts = area < 0 ? [...raw].reverse() : raw, list = cuts(pts, noise);
  // it is cut once more from one of its own corners: where a chain begins says nothing
  if (list.length > 1) { const k = list[Math.floor(list.length / 2)].from; pts = [...pts.slice(k), ...pts.slice(0, k)]; list = cuts(pts, noise); }
  let all = list.map((q) => fitted(pts, q));
  const again = (a, b, arc) => fitted(pts, { from: a.from, to: b.to < a.from ? b.to + pts.length : b.to, arc });
  // what a corner's blur has made of it is no piece; two that are one after all are one
  for (let go = true; go && all.length > 2;) {
    go = false;
    for (let i = 0; i < all.length && all.length > 2; i += 1) {
      const p = all[i], j = (i + 1) % all.length, q = all[j], h = (i - 1 + all.length) % all.length, o = all[h], n = p.to - p.from;
      if ((n < 7 || (p.arc && p.r < 3.2)) && all.length > 3 && !o.arc && !q.arc && Math.abs(cross(o.d, q.d)) > 0.2) { all.splice(i, 1); go = true; break; }
      if (!p.arc && !q.arc && Math.abs(turnOf(p.d, q.d)) < 0.03) { const f = again(p, q, false); if (f.off < Math.max(0.9, 1.6 * Math.max(p.off, q.off))) { all[i] = f; all.splice(j, 1); go = true; break; } }
      if (p.arc && q.arc && p.w * q.w > 0 && gap(p.c, q.c) < 0.12 * Math.max(p.r, q.r) + 1 && Math.abs(p.r - q.r) < 0.12 * Math.max(p.r, q.r) + 1) { const f = again(p, q, true); if (f.arc && f.off < Math.max(0.7, 1.6 * Math.max(p.off, q.off))) { all[i] = f; all.splice(j, 1); go = true; break; } }
    }
  }
  const n = all.length;
  if (n < 2) return null;
  const joint = all.map((p, i) => { const q = all[(i + 1) % n], a = pts[(p.to - 1) % pts.length], b = pts[q.from % pts.length]; return meeting(p, q, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); });          // where it ends
  // an arc that lines go over into on both sides is a round corner
  const round = all.map((q, i) => {
    const o = all[(i - 1 + n) % n], p = all[(i + 1) % n];
    if (!q.arc || o.arc || p.arc || Math.abs(q.w) > 2.7) return null;
    const turn = turnOf(o.d, p.d), side = Math.sign(q.w), off = (l) => side * cross(l.d, sub(q.c, l.c));
    if (Math.sign(turn) !== side || Math.abs(turn) < 0.12 || [o, p].some((l) => Math.abs(off(l) - q.r) > Math.max(1.6, 0.06 * q.r))) return null;
    const k = cross(o.d, p.d), at = add(o.c, o.d, cross(sub(p.c, o.c), p.d) / k);
    // (as big as the space between the two lines says: that is measured better than a short arc)
    return { x: at[0], y: at[1], r: Math.max(0, (off(o) + off(p)) / 2 * 0.5 + q.r * 0.5), b: 0 };
  });
  const nodes = [];
  all.forEach((q, i) => {
    const h = (i - 1 + n) % n;
    if (round[i]) { nodes.push(round[i]); return; }
    if (round[h]) return;                                                       // (the line after a round corner begins at that corner)
    const a = joint[h], b = joint[i], start = { x: a[0], y: a[1], r: 0, b: 0 };
    if (q.arc) { const w = turnBy(q, a, b); start.b = Math.tan(w / 4); }
    nodes.push(start);
  });
  const off = Math.sqrt(all.reduce((s, q) => s + q.off * q.off * (q.to - q.from), 0) / all.reduce((s, q) => s + q.to - q.from, 0));
  const straightest = all.filter((q) => !q.arc).sort((a, b) => b.to - b.from - a.to + a.from)[0];
  return { nodes, off, n, arcs: all.filter((q) => q.arc), long: straightest && straightest.d };
}
/** Where a straight side lies, by how far off each of its points is: in their middle, or where some of them are pulled away by a shadow, at the ones nearest to the metal, as long as those are many. out: the way to the metal */
function edgeIn(list, out) {
  const mid1 = nth(list, 0.5);
  if (!out || list.length < 12) return mid1;
  const s = [...list].sort((a, b) => a - b), many = (v) => s.filter((q) => Math.abs(q - v) < 0.6).length, most = Math.max(...s.map(many));
  let v = (out > 0 ? [...s].reverse() : s).find((q) => many(q) > 0.55 * most);
  for (let i = 0; i < 6; i += 1) v = nth(s.filter((q) => Math.abs(q - v) < 0.6), 0.5);
  return v;
}
/** The rectangle with round corners that a chain is, though a shadow or a bright spot has bent it here and there: {at, w, h, r, angle, nodes, off}; null: it is something else. Half round at its ends it is a slot */
function rectOf(pts, longest, closed = true, metal = 0) {
  const N = pts.length, turn = pts.reduce((s, p, i) => s + cross(p, pts[(i + 1) % N]), 0) < 0 ? -1 : 1, who = (i) => (closed ? (i + N) % N : Math.max(0, Math.min(N - 1, i))), dirs = pts.map((_p, i) => { const a = pts[who(i - 5)], b = pts[who(i + 5)]; return Math.atan2((b[1] - a[1]) * turn, (b[0] - a[0]) * turn); });
  let angle = longest ? Math.atan2(longest[1], longest[0]) : 0;
  // (which way most of it goes, or right across that)
  if (!longest) { const votes = new Float32Array(90), at = (d) => ((Math.round(d * 180 / Math.PI) % 90) + 90) % 90; for (const d of dirs) for (let q = -2; q <= 2; q += 1) votes[(at(d) + q + 90) % 90] += 3 - Math.abs(q); angle = votes.indexOf(Math.max(...votes)) * Math.PI / 180; }
  for (let k = 0; k < 2; k += 1) { const near = dirs.map((d) => { let e = d - angle; e -= Math.PI / 2 * Math.round(e / (Math.PI / 2)); return e; }).filter((e) => Math.abs(e) < 0.12); if (near.length < 0.2 * N) return null; angle += nth(near, 0.5); }
  const c = Math.cos(angle), s = Math.sin(angle), uv = pts.map(([x, y]) => [c * x + s * y, -s * x + c * y]), side = [[], [], [], []];            // which way each point's edge goes: 0 along X, 1 up, 2 back, 3 down
  uv.forEach((p, i) => { const q = (dirs[i] - angle) / (Math.PI / 2), k = Math.round(q); if (Math.abs(q - k) < 0.09) side[((k % 4) + 4) % 4].push(p[k % 2 === 0 ? 1 : 0]); });
  if (side.some((l) => l.length < 4) && side.filter((l) => l.length < 4).length > 0 && !(side[0].length > 8 && side[2].length > 8) && !(side[1].length > 8 && side[3].length > 8)) return null;
  const all = [0, 1].map((k) => uv.map((p) => p[k])), at = (l, k, t, out) => (l.length > 5 ? edgeIn(l, metal * out) : nth(all[k], t));
  const y0 = at(side[0], 1, 0.004, -1), x1 = at(side[1], 0, 0.996, 1), y1 = at(side[2], 1, 0.996, 1), x0 = at(side[3], 0, 0.004, -1), w = x1 - x0, h = y1 - y0, m = [(x0 + x1) / 2, (y0 + y1) / 2], least = Math.min(w, h);
  if (!(least > 6)) return null;
  const away = (p, r) => { const u = Math.abs(p[0] - m[0]) - w / 2 + r, v = Math.abs(p[1] - m[1]) - h / 2 + r; return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) - r; };
  // the corners' radius: with the smallest error at those of the points that are near a corner
  const near = uv.filter((p) => Math.abs(p[0] - m[0]) > w / 2 - 0.5 * least && Math.abs(p[1] - m[1]) > h / 2 - 0.5 * least), err = (r) => { const e = near.map((p) => Math.min(2.5, Math.abs(away(p, r)))); return e.reduce((a, b) => a + b * b, 0); };
  let r = 0, best = Infinity;
  for (let k = 0; k <= 60; k += 1) { const t = k / 120 * least, e = err(t); if (e < best) { best = e; r = t; } }
  for (let d = least / 240; d > 0.02; d /= 2) for (const t of [r - d, r + d]) if (t >= 0 && t <= least / 2) { const e = err(t); if (e < best) { best = e; r = t; } }
  const off = uv.map((p) => Math.abs(away(p, r))), lim = Math.max(1.1, 0.0035 * Math.max(w, h)), on = off.filter((e) => e <= lim);
  if (on.length < 0.64 * N || nth(off, 0.97) > (on.length < 0.74 * N ? Math.min(5, 0.16 * least) : Math.min(7, 0.2 * least)) || near.length < 4) return null;
  let whole = 1;
  if (!closed) {
    // how much of the way round there is an edge
    const bins = new Uint8Array(48), way = 2 * (w + h);
    for (const p of uv) { const x = Math.max(0, Math.min(w, p[0] - x0)), y = Math.max(0, Math.min(h, p[1] - y0)), d = [y, w - x, h - y, x], k = d.indexOf(Math.min(...d)); bins[Math.min(47, Math.floor([x, w + y, w + h + w - x, 2 * w + h + h - y][k] / way * 48))] = 1; }
    whole = bins.reduce((s1, v) => s1 + v, 0) / 48;
    if (whole < 0.7) return null;
  }
  const back = ([u, v]) => [c * u - s * v, s * u + c * v], soft = r > 3 ? truer(r) - r : 0, R = r < 2.4 ? 0 : Math.min(least / 2, r + soft), corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(back);
  return { whole, rect: { at: back(m), w, h, r: R, angle: angle * 180 / Math.PI }, nodes: corners.map(([x, y]) => ({ x, y, r: R, b: 0 })), off: Math.sqrt(on.reduce((a, e) => a + e * e, 0) / on.length) };
}
/** points round a rectangle with round corners */
function ringOfRect({ at, w, h, r, angle }) {
  const a = angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), out = [];
  [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([x, y], q) => { for (let i = 0; i < 7; i += 1) { const t = (q + i / 6) * Math.PI / 2, u = x * (w / 2 - r) + r * Math.cos(t), v = y * (h / 2 - r) + r * Math.sin(t); out.push([at[0] + c * u - s * v, at[1] + s * u + c * v]); } });
  return out;
}
/** how far the arc goes round between the two places where it meets its neighbours. A short one whose ends have changed places is no full turn */
function turnBy(q, a, b) { let w = turnOf(sub(a, q.c), sub(b, q.c)); if (q.w > 0 && w < 0) w += 2 * Math.PI; if (q.w < 0 && w > 0) w -= 2 * Math.PI; if (Math.abs(w) < 0.35 && Math.abs(q.w) > 5) w += Math.sign(q.w) * 2 * Math.PI; if (Math.abs(w - q.w) > 1.6) w = Math.abs(q.w) < 1 ? 0 : q.w; return Math.max(-6, Math.min(6, w)); }

const areaOf = (pts) => Math.abs(pts.reduce((s, p, i) => s + cross(p, pts[(i + 1) % pts.length]), 0)) / 2;
export function holds(pts, [x, y]) { let hit = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) { const [a, b] = [pts[i], pts[j]]; if (a[1] > y !== b[1] > y && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit; } return hit; }
const thin = (pts, most) => { const k = Math.max(1, Math.ceil(pts.length / most)); return pts.filter((_p, i) => i % k === 0); };

const ringOf = ({ c, r }) => Array.from({ length: 48 }, (_v, i) => [c[0] + r * Math.cos(i * Math.PI / 24), c[1] + r * Math.sin(i * Math.PI / 24)]);
/** is there an edge at p that looks along u (or the other way)? how far along u it is, null: none within `reach` */
function edgeNear({ gx, gy, noise }, w, h, p, u, reach) {
  let best = null, least = Math.max(1, 3.2 * noise);
  for (let e = -reach; e <= reach; e += 0.5) {
    const x = Math.round(p[0] + e * u[0] - 0.5), y = Math.round(p[1] + e * u[1] - 0.5), i = y * w + x;
    if (x < 3 || y < 3 || x > w - 4 || y > h - 4) continue;
    const v = Math.abs(gx[i] * u[0] + gy[i] * u[1]) - 0.12 * Math.abs(e);
    if (v > least) { least = v; best = e; }
  }
  return best;
}
/** the circle that one of these arcs is a piece of, when there are edges nearly all round on it */
function rimOf(field, w, h, arcs) {
  let best = null;
  for (const a of arcs) {
    if (Math.abs(a.w) < 1.8 || a.r < 5) continue;          // (a round corner of a pocket is no rim)
    const pts = [];
    for (let i = 0; i < 72; i += 1) { const u = [Math.cos(i * Math.PI / 36), Math.sin(i * Math.PI / 36)], e = edgeNear(field, w, h, [a.c[0] + a.r * u[0], a.c[1] + a.r * u[1]], u, 1.6 + 0.03 * a.r); if (e !== null) pts.push([a.c[0] + (a.r + e) * u[0], a.c[1] + (a.r + e) * u[1]]); }
    if (pts.length < 58) continue;
    let f = circleOf(pts);
    for (let k = 0; f && k < 3; k += 1) { const good = pts.filter((p) => Math.abs(gap(p, f.c) - f.r) < Math.max(0.8, 2 * f.off)); if (good.length < 50) break; f = circleOf(good) || f; f.whole = good.length / 72; }
    if (!f || !(f.whole > 0.78) || f.off > 0.8 || gap(f.c, a.c) > 0.1 * a.r + 1.5) continue;
    // (of two, the one that is bigger: the upper rim is nearer to the camera)
    if (!best || f.r > best.r + 0.3) best = f;
  }
  return best && { c: best.c, r: truer(best.r), whole: best.whole };
}
/** Where the part's side is seen, what stands out most is often its lower rim, on the paper. Its upper one is known to be straight above it: when an edge is there, that one counts.
 *  wall: {n: the place under the camera, k: how thick the part is, as a part of how high the camera was}. null: nothing of that */
function lifted(field, w, h, pts, { n, k }, opening) {
  const N = pts.length, at = Array(N).fill(null), left = Math.sign(pts.reduce((s, p, i) => s + cross(p, pts[(i + 1) % N]), 0)) * (opening ? 1 : -1);
  let some = 0;
  for (let i = 0; i < N; i += 1) {
    const p = pts[i], q = [(p[0] - n[0] * k) / (1 - k), (p[1] - n[1] * k) / (1 - k)], d = gap(p, q), a = pts[(i + N - 4) % N], b = pts[(i + 4) % N], l = gap(a, b) || 1, u = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], over = Math.abs(dot(sub(q, p), u));
    if (over < 2.6 || left * dot(sub(n, p), u) < 0) continue;          // (its side is seen where it looks to the camera)
    const e = edgeNear(field, w, h, q, u, Math.min(2.2, 0.4 * over));
    if (e !== null && d > 2) { at[i] = add(q, u, e); some += 1; }
  }
  if (some < 8) return null;
  // (a piece of the way at a time: a scratch is no rim)
  const R = 7, say = at.map((_q, i) => { let on = 0; for (let j = -R; j <= R; j += 1) if (at[(i + j + N) % N]) on += 1; return on > 1.3 * R; });
  if (say.filter(Boolean).length < 8) return null;
  return pts.map((p, i) => (say[i] ? at[i] : p)).filter(Boolean);
}

/** The points of a chain once more, in the picture as sharp as it is: a soft shadow beside an edge pulls it to itself once it is blurred. What the noise does then is evened out along the
 *  edge, by the profiles across it of a few points before and after. closed: the last point is beside the first */
function sharpened(g, w, h, pts, closed) {
  const N = pts.length, R = 5, n = 4 * R + 1, all = new Float32Array(N * n), us = [];
  const val = (x, y) => { const i = Math.max(0, Math.min(w - 2, Math.floor(x))), j = Math.max(0, Math.min(h - 2, Math.floor(y))), a = x - i, b = y - j, p = j * w + i; return (g[p] * (1 - a) + g[p + 1] * a) * (1 - b) + (g[p + w] * (1 - a) + g[p + w + 1] * a) * b; };
  const who = (i) => (closed ? (i + N) % N : Math.max(0, Math.min(N - 1, i)));
  for (let i = 0; i < N; i += 1) {
    const p = pts[i], a = pts[who(i - 4)], b = pts[who(i + 4)], l = gap(a, b) || 1, u = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    us.push(u);
    for (let j = 0; j < n; j += 1) { const e = j / 2 - R; all[i * n + j] = val(p[0] + u[0] * e - 0.5, p[1] + u[1] * e - 0.5); }
  }
  const out = [], line = new Float32Array(n);
  for (let i = 0; i < N; i += 1) {
    line.fill(0);
    for (let o = -3; o <= 3; o += 1) { const k = who(i + o) * n; for (let j = 0; j < n; j += 1) line[j] += all[k + j]; }
    // the steepest place that goes the way the edge does
    const sign = Math.sign(line[2 * R + 3] - line[2 * R - 3]) || 1, slope = (j) => (j < 1 || j > n - 2 ? 0 : sign * (line[j + 1] - line[j - 1]));
    let best = -1, most = 0;
    for (let j = 2; j < n - 2; j += 1) { const c = slope(j) * (1 - 0.02 * Math.abs(j / 2 - R)); if (c > most) { most = c; best = j; } }
    if (best < 0) { out.push(pts[i]); continue; }
    const [c0, c1, c2] = [slope(best - 1), slope(best), slope(best + 1)], d = c0 - 2 * c1 + c2;
    out.push(add(pts[i], us[i], (best + (d < 0 ? Math.max(-1, Math.min(1, 0.5 * (c0 - c2) / d)) : 0)) / 2 - R));
  }
  return out;
}

/** A shadow that lies further out has an edge of its own, often stronger than the part's, but soft. Where a chain has gone along that, and a sharp edge lies further in, nearer to the metal, that is the part's.
 *  far: how wide a shadow may be, in pixels. The points, as they were where there is no shadow */
function unshadowed(g, w, h, pts, opening, far) {
  const N = pts.length, turn = Math.sign(pts.reduce((s, p, i) => s + cross(p, pts[(i + 1) % N]), 0)) * (opening ? -1 : 1), at = Array(N).fill(null), B = 7, n = Math.ceil(far) + B + 1, all = new Float32Array(N * n), us = [], line = new Float32Array(n);
  const val = (x, y) => { const i = Math.max(0, Math.min(w - 1, Math.round(x))), j = Math.max(0, Math.min(h - 1, Math.round(y))); return g[j * w + i]; };
  for (let i = 0; i < N; i += 1) {
    const p = pts[i], a = pts[(i + N - 5) % N], b = pts[(i + 5) % N], l = gap(a, b) || 1, u = [-(b[1] - a[1]) / l * turn, (b[0] - a[0]) / l * turn];              // into the metal
    us.push(u);
    for (let j = 0; j < n; j += 1) all[i * n + j] = val(p[0] + u[0] * (j - B) - 0.5, p[1] + u[1] * (j - B) - 0.5);
  }
  let some = 0;
  for (let i = 0; i < N; i += 1) {
    line.fill(0);
    for (let o = -3; o <= 3; o += 1) { const k = ((i + o + N) % N) * n; for (let j = 0; j < n; j += 1) line[j] += all[k + j] / 7; }
    const slope = (j) => (j < 1 || j > n - 2 ? 0 : line[j + 1] - line[j - 1]), peaks = [];
    for (let j = 1; j < n - 1; j += 1) {
      const c = Math.abs(slope(j));
      if (c < 2 || c < Math.abs(slope(j - 1)) || c <= Math.abs(slope(j + 1))) continue;
      const sign = Math.sign(slope(j));
      let from = j, to = j;
      while (from > 0 && sign * slope(from - 1) > 0.12 * c && sign * slope(from - 1) <= sign * slope(from)) from -= 1;
      while (to < n - 1 && sign * slope(to + 1) > 0.12 * c && sign * slope(to + 1) <= sign * slope(to)) to += 1;
      peaks.push({ e: j - B, c, wide: 2 * Math.abs(line[to] - line[from]) / c });          // (how much brighter it is on its other side, over how steep it is)
    }
    const mine = peaks.filter((q) => Math.abs(q.e) < 4).sort((a, b) => b.c - a.c)[0];
    if (!mine || mine.wide < 5.4) continue;
    const better = peaks.filter((q) => q.e > mine.e + 4 && q.wide < 0.62 * mine.wide && q.c > 0.12 * mine.c + 1.5).sort((a, b) => b.c - a.c)[0];
    if (better) { at[i] = add(pts[i], us[i], better.e); some += 1; }
  }
  if (some < 12) return pts;
  const R = 8, say = at.map((_q, i) => { let on = 0; for (let j = -R; j <= R; j += 1) if (at[(i + j + N) % N]) on += 1; return on > 1.2 * R; });
  // (one that lies off from those beside it is a scratch)
  const out = pts.map((p, i) => (say[i] ? at[i] : p)).filter(Boolean);
  return out.filter((p, i) => { const a = out[(i + out.length - 6) % out.length], b = out[(i + 6) % out.length], l = gap(a, b); return l < 1 || l > 30 || Math.abs(cross(sub(b, a), sub(p, a))) / l < 4; });
}

/** In a thin part the two rims lie so near to each other that only one edge is seen. Then all points at which its side looks to the camera are taken for the lower rim, and put straight above it. Whether that
 *  is so say its round holes: they are rounder then */
function straightUp(pts, { n, k }, opening) {
  const N = pts.length, left = Math.sign(pts.reduce((s, p, i) => s + cross(p, pts[(i + 1) % N]), 0)) * (opening ? 1 : -1);
  return pts.map((p, i) => { const a = pts[(i + N - 4) % N], b = pts[(i + 4) % N], u = [-(b[1] - a[1]), b[0] - a[0]]; return left * dot(sub(n, p), u) > 0 ? [(p[0] - n[0] * k) / (1 - k), (p[1] - n[1] * k) / (1 - k)] : p; });
}

/** how: {seen, far: how wide a shadow may be, wall: see lifted(), faint: also what is hardly to be seen, box: only there [x0, y0, x1, y1], pen: how wide a drawing's lines may be, cast: how far a shadow may be thrown, -1: none is looked for, without: outlines [[points]] that are none of the part's (the sheet)} */
export function findShapes(grey, w, h, how = {}) {
  const once = {}, first = findIn(grey, w, h, { ...how, once }), outer = (list) => Math.max(0, ...list.filter((q) => q.inside < 0).map((q) => q.area));
  if (!first.cast) return first.list;
  // a shadow was taken out. Where that has left the part without its outline (it is as dark as its shadow), the shadow's edge is better than none
  const with1 = findIn(grey, w, h, { ...how, once, cast: -1 });
  if (!(outer(first.list) > 0.75 * outer(with1.list))) return with1.list;
  // (and what lies where nothing was found without the shadow)
  const in1 = (a, b) => b.inside >= 0 && holds(b.pts, mid(a));
  return nested([...first.list, ...with1.list.filter((q) => q.inside >= 0 && (q.kind === 'round' || q.rect) && !first.list.some((k) => in1(q, k) || in1(k, q) || crosses(q.pts, k.pts) || crosses(k.pts, q.pts)))]);
}
function findIn(grey, w, h, how) {
  const got = shapesIn(grey, w, h, how), all = (list) => ({ list, cast: got.cast });
  if (!got.open) return all(got.list);
  // (a long edge that does not close: once more, with what is hardly to be seen)
  const more = shapesIn(grey, w, h, { ...how, faint: true }).list.filter((q) => !got.list.some((k) => Math.abs(k.area - q.area) < 0.1 * k.area && gap(mid(k), mid(q)) < 0.1 * Math.sqrt(k.area))), top = Math.max(0, ...got.list.map((q) => q.strong));
  return all(nested([...got.list, ...more.filter((q) => q.strong > 0.2 * top && (q.kind === 'round' || q.off < 1.2))]));
}
function shapesIn(grey, w, h, { seen = null, far = 14, wall = null, cast: cast1 = 0, faint = false, box = null, without = [], pen = 0, once = {} } = {}) {
  // (the picture is the same each time)
  once.g ||= blurred(grey, w, h, 1.25); once.fine ||= blurred(grey, w, h, 0.7); once.plain ||= chains(once.g, w, h, { seen, box });
  const { g, fine, plain } = once, inSheet = without.length ? (p) => well(without[0], p) : () => true, cast = cast1 < 0 ? null : castOf(plain, g, w, h, { far: cast1 || far, wall, within: inSheet }), clear = (f) => (cast ? lit(f, g, w, h, cast, wall) : f), first = clear(plain), all = faint ? clear(once.faint ||= chains(g, w, h, { seen, box, high: Math.max(0.9, 3.2 * first.noise, 0.35 * first.hi), low: Math.max(0.6, 1.9 * first.noise, 0.2 * first.hi) })) : first;
  const list = joined(joined(all.list.filter((c) => c.pts.length > 9), 6), faint ? 36 : 20).map(comeRound), out = [];
  const sheet = (q) => without.some((s) => { const a = areaOf(s); return Math.abs(q.area - a) < 0.12 * a && q.pts.filter((p) => s.some((v, i) => { const u = s[(i + 1) % s.length], d = sub(u, v), l = Math.hypot(...d) || 1; return Math.abs(cross(d, sub(p, v))) / l < 0.02 * Math.sqrt(a); })).length > 0.8 * q.pts.length; });
  for (const c of list) c.area = areaOf(c.pts);
  const closed = list.filter((c) => c.closed && c.area > 400 && !sheet(c));
  const inner = (c) => closed.some((o) => o !== c && o.area > 1.6 * c.area && holds(o.pts, c.pts[0]));
  let thin1 = 0;
  if (wall) for (const c of closed) if (inner(c) && c.pts.length < 900) { const p = sharpened(fine, w, h, c.pts, true), a = roundOf(p), b = roundOf(straightUp(p, wall, true)); if (a && b && a.off < 0.03 * a.r + 0.3) thin1 += b.off < 0.85 * a.off ? 1 : a.off < 0.85 * b.off ? -1 : 0; }
  /** of a thick part the upper rim, seen or reckoned; of a hole whichever of them is the roundest */
  const rimmed = (up, c, opening) => {
    if (!wall || !c.closed) return up;
    const seen1 = lifted(first, w, h, up, wall, opening), over = straightUp(up, wall, opening);
    if (opening) { const good = (list1) => { const q = list1.filter(Boolean).map((p) => ({ p, f: roundOf(p, 1) })).filter((o) => o.f && o.f.share > 0.72).sort((a, b) => a.f.off / a.f.share - b.f.off / b.f.share)[0]; return q && q.f.off < Math.max(0.42, 0.007 * q.f.r) ? q.p : null; }, far1 = gap(up[0], wall.n) * wall.k, q = good([seen1]) || good([up, far1 < 0.12 * Math.sqrt(c.area) && over]); if (q) return q; }
    return seen1 || (thin1 > 0 ? over : up);
  };
  for (const c of list) {
    if (c.pts.length < 20) continue;
    // in a thick part: the upper rim where that is seen. Inside another outline it is an opening: metal is round it
    const opening = inner(c), up = sharpened(fine, w, h, c.closed ? unshadowed(fine, w, h, c.pts, opening, far) : c.pts, c.closed), pts = rimmed(up, c, opening), long = pts.length;
    const f = roundOf(pts, opening ? 1 : -1), round = f && f.r > 3.5 && f.r < 0.7 * Math.max(w, h) && f.off < Math.max(0.42, 0.007 * f.r) && f.share > (c.closed ? 0.72 : 0.85) ? f : null;
    // how much of its way round is there: a sliver between two edges fits a big circle, too
    let whole = 1;
    if (f) { const bins = new Uint8Array(36); for (const p of pts) bins[Math.floor((Math.atan2(p[1] - f.c[1], p[0] - f.c[0]) / 2 / Math.PI + 0.5) * 35.999)] = 1; whole = bins.reduce((s, v) => s + v, 0) / 36; }
    if (round && whole > (c.closed ? 0.42 : 0.6)) {
      const q = { ...round, r: truer(round.r) };
      out.push({ kind: 'round', c: q.c, r: q.r, off: q.off, whole, area: Math.PI * q.r * q.r, strong: c.strong, pts: ringOf(q) });
      continue;
    }
    if (!c.closed) {
      // (three sides of a pocket, or a slot with one side in a shadow: when a rectangle fits, that is it)
      const q = long > 60 ? rectOf(pts, null, false, opening ? 1 : -1) : null;
      if (q) out.push({ kind: 'loop', rect: q.rect, nodes: q.nodes, off: q.off, whole: q.whole, area: q.rect.w * q.rect.h, strong: c.strong, pts: ringOfRect(q.rect) });
      continue;
    }
    if (c.area < 60) continue;
    const o1 = outlineOf(pts), rim = o1 && rimOf(first, w, h, o1.arcs), o = o1 && ((o1.long && rectOf(pts, o1.long, true, opening ? 1 : -1)) || o1);
    // (a hole in a thick part, seen from the side: half of what is seen is its upper rim, half its lower one)
    if (rim) { out.push({ kind: 'round', c: rim.c, r: rim.r, off: o.off, whole: rim.whole, area: Math.PI * rim.r * rim.r, strong: c.strong, pts: ringOf(rim) }); continue; }
    if (o && o.nodes.length > 1 && o.nodes.length < 160) out.push({ kind: 'loop', ...(o.rect ? { rect: o.rect } : {}), nodes: o.nodes, off: o.off, whole: 1 - Math.min(1, (c.gaps || 0) / long), area: areaOf(pts), strong: c.strong, pts: thin(pts, 400) });
  }
  // an edge that is seen twice, close together, is one: the stronger counts
  const kept = [];
  for (const q of penned(out.filter((s) => !sheet(s)), fine, w, h, pen).sort((a, b) => b.strong - a.strong)) if (!kept.some((k) => Math.abs(k.area - q.area) < 0.06 * k.area && gap(mid(k), mid(q)) < 0.04 * Math.sqrt(k.area) + 1) && !kept.some((k) => crosses(q.pts, k.pts) || crosses(k.pts, q.pts))) kept.push(q);
  // (what is hardly to be seen beside the rest is a scratch or the grain of the metal)
  const top = Math.max(0, ...kept.map((q) => q.strong));
  if (!faint) for (let i = kept.length - 1; i >= 0; i -= 1) if (kept[i].strong < 0.14 * top) kept.splice(i, 1);
  return { list: nested(kept), cast, open: list.some((c) => !c.closed && c.pts.length > 0.12 * Math.min(w, h) && (!without.length || c.pts.filter((p) => well(without[0], p)).length > 0.5 * c.pts.length)) };
}
/** A picture of a drawing: each line of the pen is seen as two edges, one on each side of it, dark between them and paper on both sides. The line's middle is what was meant. Two such lines or more make a drawing: then
 *  what is neither round nor a rectangle nor such a pair is a centre line, a dimension or a figure, and does not count. most: how wide a pen may be, in pixels */
function penned(list, g, w, h, most) {
  if (!most) return list;
  const at = (x, y) => g[Math.max(0, Math.min(h - 1, Math.floor(y))) * w + Math.max(0, Math.min(w - 1, Math.floor(x)))], size = (q) => (q.kind === 'round' ? [2 * q.r, 2 * q.r] : [q.rect.w, q.rect.h]), shaped = list.filter((q) => q.kind === 'round' || q.rect).sort((a, b) => b.area - a.area), used = new Set(), out = [];
  for (const p of shaped) if (!used.has(p)) for (const q of shaped) {
    if (used.has(q) || q === p || q.kind !== p.kind || q.area >= p.area || gap(mid(p), mid(q)) > 1.5) continue;
    let [a, b] = [size(p), size(q)];
    if (p.rect && Math.abs(Math.sin((p.rect.angle - q.rect.angle) * Math.PI / 180)) > 0.7) b = [b[1], b[0]];
    const wide = [(a[0] - b[0]) / 2, (a[1] - b[1]) / 2], pen1 = (wide[0] + wide[1]) / 2;
    if (!(wide[0] > 0.6 && wide[1] > 0.6) || Math.abs(wide[0] - wide[1]) > 1.6 || pen1 > most) continue;
    // across it, at some places all round: paper, ink, paper
    const m = mid(p), seen1 = [0, 0, 0], pts = thin(p.pts, 40);
    for (const [x, y] of pts) { const l = Math.hypot(x - m[0], y - m[1]) || 1, u = [(x - m[0]) / l, (y - m[1]) / l]; [pen1 + 3, -0.5 * pen1, -2 * pen1 - 3].forEach((o, i) => { seen1[i] += at(x + u[0] * o, y + u[1] * o) / pts.length; }); }
    const [outer, ink, inner] = seen1, deep = Math.min(outer, inner) - ink;
    if (deep < 12 || Math.abs(outer - inner) > 0.35 * deep) continue;
    used.add(p); used.add(q);
    const both = p.kind === 'round' ? { ...p, r: (p.r + q.r) / 2, c: [0, 1].map((k) => (p.c[k] + q.c[k]) / 2) } : { ...p, rect: { ...p.rect, w: (a[0] + b[0]) / 2, h: (a[1] + b[1]) / 2, r: Math.min((a[0] + b[0]) / 4, (a[1] + b[1]) / 4, (p.rect.r + q.rect.r) / 2) } };
    if (both.rect) { const c = Math.cos(both.rect.angle * Math.PI / 180), s = Math.sin(both.rect.angle * Math.PI / 180); both.nodes = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const u = x * both.rect.w / 2, v = y * both.rect.h / 2; return { x: both.rect.at[0] + c * u - s * v, y: both.rect.at[1] + s * u + c * v, r: both.rect.r, b: 0 }; }); }
    out.push({ ...both, area: both.rect ? both.rect.w * both.rect.h : Math.PI * both.r * both.r, pts: both.rect ? ringOfRect(both.rect) : ringOf(both), whole: Math.max(p.whole, q.whole) });
    break;
  }
  return out.length > 1 ? [...out, ...list.filter((q) => !used.has(q) && (q.kind === 'round' || q.rect))] : list;
}
/** two edges of a part never cross: of two that do the weaker is a shadow, or a rim's other half */
const crosses = (a, b) => { const some = thin(a, 40), on = some.filter((p) => holds(b, p)).length; return on > 0.12 * some.length && on < 0.88 * some.length; };
/** in the sheet, and not at its edge */
const well = (sheet, p) => { const m = [0, 1].map((k) => sheet.reduce((s, q) => s + q[k], 0) / sheet.length); return holds(sheet, [m[0] + (p[0] - m[0]) / 0.97, m[1] + (p[1] - m[1]) / 0.97]); };
/** the biggest first, each with the number of what lies round it */
function nested(list) {
  list.sort((a, b) => b.area - a.area);
  list.forEach((q, i) => { q.id = i; q.inside = -1; for (let j = 0; j < i; j += 1) if (holds(list[j].pts, q.pts[0]) && holds(list[j].pts, q.pts[Math.floor(q.pts.length / 2)])) q.inside = j; });
  return list;
}
const mid = (q) => (q.c ? q.c : [0, 1].map((k) => q.pts.reduce((s, p) => s + p[k], 0) / q.pts.length));

// ------------------------------------------------------------------ the sheet of paper
/** the best straight lines through the edge points of a small picture, most points first: [{a: which way its face looks, d: how far from 0, 0, n}] */
function lines(pts, w, h, most) {
  const strong = 0.7 * nth(pts.map((p) => Math.hypot(p[2], p[3])), 0.9) || 1;
  const A = 180, D = Math.ceil(Math.hypot(w, h)), votes = new Float32Array(2 * A * (2 * D + 1)), W = 2 * D + 1;          // (a line with bright on its one side is another than one with bright on the other)
  for (const [x, y, gx, gy] of pts) {
    const t = Math.atan2(gy, gx), k0 = Math.round((t / Math.PI + 1) * A);
    for (let q = -4; q <= 4; q += 1) { const k = (k0 + q + 2 * A) % (2 * A), a = (k / A - 1) * Math.PI, d = Math.round(x * Math.cos(a) + y * Math.sin(a)) + D; votes[k * W + d] += Math.min(1, Math.hypot(gx, gy) / strong) * (1 - Math.abs(q) / 6); }
  }
  const out = [];
  for (let n = 0; n < most; n += 1) {
    let best = 0, at = -1;
    for (let i = 0; i < votes.length; i += 1) if (votes[i] > best) { best = votes[i]; at = i; }
    if (at < 0 || best < 0.08 * Math.min(w, h)) break;
    const k = Math.floor(at / W), d = at % W;
    out.push({ a: (k / A - 1) * Math.PI, d: d - D, n: best });
    for (let q = -5; q <= 5; q += 1) for (let e = -7; e <= 7; e += 1) { const i = ((k + q + 2 * A) % (2 * A)) * W + d + e; if (d + e >= 0 && d + e < W) votes[i] = 0; }
  }
  return out;
}
const meet = (p, q) => { const [c1, s1, c2, s2] = [Math.cos(p.a), Math.sin(p.a), Math.cos(q.a), Math.sin(q.a)], k = c1 * s2 - s1 * c2; return Math.abs(k) < 0.2 ? null : [(p.d * s2 - q.d * s1) / k, (c1 * q.d - c2 * p.d) / k]; };
/** The four corners of the sheet that lies in the picture: found in a small one, then measured in the big one. bright sheets on a darker bench, and dark ones on a bright one */
export function findSheet(grey, w, h) {
  const s = smaller(grey, w, h, 640), g = blurred(s.g, s.w, s.h, 1.4), first = chains(g, s.w, s.h), strong = nth(first.m, 0.99);
  // (the clear edges first: the grain of a bench has many of its own)
  for (const high of [0.45 * strong, 0.2 * strong, 0]) { const q = sheetIn(grey, w, h, s, g, high > first.hi ? chains(g, s.w, s.h, { high }).list : first.list); if (q) return q; if (high <= first.hi) break; }
  return null;
}
function sheetIn(grey, w, h, s, g, list) {
  const pts = [];
  for (const c of list) if (c.pts.length > 14) for (const p of c.pts) { const x = Math.floor(p[0]), y = Math.floor(p[1]), i = y * s.w + x; pts.push([p[0], p[1], g[i + 1] - g[i - 1], g[i + s.w] - g[i - s.w]]); }
  if (pts.length < 40) return null;
  const all = lines(pts, s.w, s.h, 26), near = new Int8Array(s.w * s.h * 1).fill(0), dirs = new Float32Array(s.w * s.h);
  for (const [x, y, gx, gy] of pts) { const t = Math.atan2(gy, gx); for (let j = -2; j <= 2; j += 1) for (let i = -2; i <= 2; i += 1) { const q = (Math.floor(y) + j) * s.w + Math.floor(x) + i; if (q >= 0 && q < near.length) { near[q] = 1; dirs[q] = t; } } }
  /** how much of the way from p to q is an edge that looks the way it should */
  const there = (p, q, face) => { const n = Math.ceil(gap(p, q)); let on = 0, of = 0; for (let i = 0; i <= n; i += 2) { const x = Math.floor(p[0] + (q[0] - p[0]) * i / n), y = Math.floor(p[1] + (q[1] - p[1]) * i / n); if (x < 3 || y < 3 || x >= s.w - 3 || y >= s.h - 3) continue; of += 1; const k = y * s.w + x; if (near[k] && Math.cos(dirs[k] - face) > 0.8) on += 1; } return of > 0.5 * n / 2 ? on / of : 0; };
  let best = null, most = 0, bright = true;
  // a sheet's four edges all look inward (it is brighter than the bench), or all outward
  const opposite = (p, q) => Math.cos(p.a - q.a) < -0.8;
  for (let a = 0; a < all.length; a += 1) for (let b = a + 1; b < all.length; b += 1) if (opposite(all[a], all[b])) for (let c = 0; c < all.length; c += 1) for (let d = c + 1; d < all.length; d += 1) {
    if (c === a || c === b || d === a || d === b || Math.abs(Math.cos(all[a].a - all[c].a)) > 0.55 || !opposite(all[c], all[d]) || a > c) continue;
    const q = [[a, c], [c, b], [b, d], [d, a]].map(([i, j]) => meet(all[i], all[j]));
    if (q.some((p) => !p || p[0] < -0.03 * s.w || p[1] < -0.03 * s.h || p[0] > 1.03 * s.w || p[1] > 1.03 * s.h)) continue;
    const area = areaOf(q), m = [0, 1].map((k) => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4);
    if (area < 0.06 * s.w * s.h || Math.sqrt(area) < 0.5 * most / 1.0) continue;
    const inward = [a, b, c, d].map((i) => Math.sign(all[i].d - m[0] * Math.cos(all[i].a) - m[1] * Math.sin(all[i].a)) < 0);
    if (!inward.every((v) => v === inward[0])) continue;
    const on = [there(q[3], q[0], all[a].a), there(q[0], q[1], all[c].a), there(q[1], q[2], all[b].a), there(q[2], q[3], all[d].a)], least = Math.min(...on);
    if (least < 0.45) continue;
    const worth = Math.sqrt(area) * (on[0] + on[1] + on[2] + on[3]) / 4 * (0.4 + 0.6 * least) * (inward[0] ? 1.15 : 1);
    if (worth > most) { most = worth; best = q; [bright] = inward; }
  }
  const got = best && measured(grey, w, h, best.map((p) => [p[0] * s.k, p[1] * s.k]), 3.5 * s.k + 3);
  return got && { ...got, dark: !bright };
}
/** Corners that are nearly right, by hand or from a small picture, put where the sheet's edges are: {quad, bend, off, sides: how many points were found on each}; null: there are no edges there. reach: how far off
 *  they may be, in pixels */
export function measured(grey, w, h, quad, reach = 14) {
  const pic = { w, h }, q = ordered(quad);
  if (!q) return null;
  const at = (x, y) => { const i = Math.max(0, Math.min(w - 2, Math.floor(x))), j = Math.max(0, Math.min(h - 2, Math.floor(y))), a = x - i, b = y - j, p = j * w + i; return (grey[p] * (1 - a) + grey[p + 1] * a) * (1 - b) + (grey[p + w] * (1 - a) + grey[p + w + 1] * a) * b; };
  let now = q, got = null;
  for (const far of [reach, Math.max(4, 0.45 * reach)]) {
    const sides = [];
    for (let k = 0; k < 4; k += 1) {
      const [a, b] = [now[k], now[(k + 1) % 4]], l = gap(a, b), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], v = [-u[1], u[0]], n = Math.min(160, Math.floor(l / 5)), rows = [];          // v looks into the sheet
      for (let i = 0; i < n; i += 1) {
        const t = l * (0.03 + 0.94 * (i + 0.5) / n), p = add(a, u, t), line = [], R = Math.ceil(far) + 2;
        if (p[0] < R || p[1] < R || p[0] > w - R || p[1] > h - R) continue;
        // (three beside each other and a small blur across: the noise goes)
        for (let e = -R; e <= R; e += 0.5) { let s1 = 0; for (const o of [-1.5, 0, 1.5]) s1 += at(p[0] + u[0] * o + v[0] * e - 0.5, p[1] + u[1] * o + v[1] * e - 0.5); line.push(s1 / 3); }
        const soft = line.map((_x, i1) => { let s1 = 0, k1 = 0; for (let o = -4; o <= 4; o += 1) if (line[i1 + o] !== undefined) { const c = Math.exp(-o * o / 8); s1 += c * line[i1 + o]; k1 += c; } return s1 / k1; });
        const steep = soft.map((_x, i1) => (i1 && i1 < soft.length - 1 ? soft[i1 + 1] - soft[i1 - 1] : 0));
        rows.push({ p, steep, R });
      }
      // which way the brightness goes over this edge: as most of its points say
      const sign = Math.sign(rows.reduce((s1, r) => s1 + r.steep.reduce((m, x) => (Math.abs(x) > Math.abs(m) ? x : m), 0), 0)) || 1, pts = [];
      for (const r of rows) {
        const st = r.steep.map((x) => x * sign);
        let j = 0;
        for (let i1 = 1; i1 < st.length - 1; i1 += 1) if (st[i1] > st[j]) j = i1;
        if (st[j] < 3 || j < 1 || j > st.length - 2) continue;
        const e = (j + 0.5 * (st[j - 1] - st[j + 1]) / (st[j - 1] - 2 * st[j] + st[j + 1])) * 0.5 - r.R;
        if (Math.abs(e) <= far) pts.push([...add(r.p, v, e)]);
      }
      sides.push(kept(pts));
    }
    if (sides.some((s) => s.length < 10)) return got;
    const { bend, off } = bendOf(pic, sides), fit = sides.map((s) => lineThrough(s.map((p) => straight(pic, bend, p)))), sharp = fit.map((f, k) => { const o = fit[(k + 3) % 4], z = cross(o.d, f.d); return Math.abs(z) < 0.1 ? null : add(o.c, o.d, cross(sub(f.c, o.c), f.d) / z); });
    if (sharp.some((p) => !p)) return got;
    // (the corners in the picture as it is: with the lens's bend in it)
    const back = sharp.map((p) => { let r = p; for (let i = 0; i < 8; i += 1) { const e = straight(pic, bend, r); r = [r[0] + p[0] - e[0], r[1] + p[1] - e[1]]; } return r; });
    if (back.some((p, k) => gap(p, now[k]) > 3 * reach)) return got;
    now = back;
    got = { quad: back, bend, off, sides: sides.map((s) => s.length) };
  }
  return got;
}
/** the points that lie on one line: what is far from it (the part lies over the edge there, a finger, a crease) does not count */
function kept(pts) {
  if (pts.length < 10) return [];
  // of many lines through two of them the one that most lie near to; near is so wide that a bent edge is on it
  const n = pts.length, lim = 2.2;
  let best = [], most = 0;
  for (let a = 0; a < n; a += Math.max(1, Math.floor(n / 24))) for (let b = a + Math.floor(n / 4); b < n; b += Math.max(1, Math.floor(n / 24))) {
    const d = sub(pts[b], pts[a]), l = Math.hypot(...d) || 1, on = pts.filter((p) => Math.abs(cross(d, sub(p, pts[a]))) / l < lim);
    if (on.length > most) { most = on.length; best = on; }
  }
  return most > 0.35 * n ? best : [];
}
