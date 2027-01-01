// part_surface.js - the curved and slanted faces of a part, cut with a ball end mill: rounded edges, fillets, round-bottomed
// grooves, domes, wide slopes. And what stands far over them, cleared in steps with an end mill first.
// Lengths are inches in the setup's program coordinates. No page and no GPU here.
//
// Where the ball may go is worked out exactly: let down over a place it stops at the first triangle of the part it touches.
// A face whose slope is the same all along a height is cut along its heights, as close together as the cusp between two
// passes allows; any other one in straight lines, and once more across where it falls off steeply to their side.
import { viewOf, pen, follow, steps } from '../pockets/part_pockets.js';
import { stampCuts } from '../check/part_check.js';
import { least as leastOf, most as mostOf } from '../pockets/part_offset.js';
import { piecesOf, bandOf, linkBand } from './part_short.js';
import { spend, spent } from '../part_effort.js';
import { Sum, from } from '../part_shelf.js';
import { hypot, hypot3 } from '../length.js';

const TAU = 2 * Math.PI;
const NEAR = 2e-4;
export const CUSP = 0.0007;        // how high the ridge between two passes may be
/** how smooth: the ridge between two passes, inches */
export const FINISH = { smooth: 0.0003, normal: CUSP, quick: 0.0025 };
const ROLLS = 0.94;                 // a ball that looks this much another way than the face under it (its cosine) rolls over an edge: there is nothing to cut
const LIFT = 0.03;                 // a place the ball stays this far off is not one of its own
const HAIR = 4e-4;                 // how exactly the part is measured
const SKIN = 0.012;                // the end mill keeps at least this far off the part

// ---------------------------------------------------------------- the ball on the part
const tables = new WeakMap();
/** what a dropper looks things up in: of each triangle its face, its top and the way it looks, the squares they lie in. It hangs on the triangles alone, and is made once for them */
function tablesOf(v) {
  const { tri, faces, X0, Y0, X1, Y1 } = v, N = tri.length / 9, B = N < 20000 ? 48 : Math.min(220, Math.ceil(Math.sqrt(N / 9)));
  const face = new Int32Array(N), top = new Float64Array(N), nor = new Float64Array(N * 3);
  for (const f of faces) for (let t = f.t0; t < f.t0 + f.t; t++) face[t] = f.index;
  const [w, h] = [(X1 - X0) / B, (Y1 - Y0) / B], bins = Array.from({ length: B * B }, () => []);
  const bin = (q, o, s) => Math.max(0, Math.min(B - 1, Math.floor((q - o) / s)));
  for (let t = 0; t < N; t++) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = tri.subarray(t * 9, t * 9 + 9);
    top[t] = Math.max(az, bz, cz);
    let [nx, ny, nz] = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)];
    const l = hypot3(nx, ny, nz) || 1, s = nz < 0 ? -1 / l : 1 / l;
    nor.set([nx * s, ny * s, nz * s], t * 3);
    const [i0, i1] = [bin(Math.min(ax, bx, cx), X0, w), bin(Math.max(ax, bx, cx), X0, w)], [j0, j1] = [bin(Math.min(ay, by, cy), Y0, h), bin(Math.max(ay, by, cy), Y0, h)];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) bins[j * B + i].push(t);
  }
  // the highest first: most of the others then need no look. All in one list: P: the top and the plane of each, S: its box; high: the highest of each bin
  const first = new Int32Array(B * B + 1), which = new Int32Array(bins.reduce((n, b) => n + b.length, 0)), P = new Float64Array(which.length * 6), S = new Float64Array(which.length * 4), high = new Float64Array(B * B).fill(-Infinity);
  let put = 0;
  for (let b = 0; b < bins.length; b++) {
    first[b] = put;
    for (const t of bins[b].sort((p, q) => top[q] - top[p])) {
      const o = t * 9, k = put * 6, b4 = put * 4, nz = nor[t * 3 + 2];
      if (put === first[b]) high[b] = top[t];
      which[put++] = t;
      P[k] = top[t]; S[b4] = Math.min(tri[o], tri[o + 3], tri[o + 6]); S[b4 + 1] = Math.max(tri[o], tri[o + 3], tri[o + 6]); S[b4 + 2] = Math.min(tri[o + 1], tri[o + 4], tri[o + 7]); S[b4 + 3] = Math.max(tri[o + 1], tri[o + 4], tri[o + 7]);
      // a ball on the whole plane it lies in, which is no lower than on the triangle: its middle at C - A x - B y + D R
      if (nz > 1e-3) { const a = nor[t * 3] / nz, c = nor[t * 3 + 1] / nz; P[k + 1] = a; P[k + 2] = c; P[k + 3] = tri[o + 2] + a * tri[o] + c * tri[o + 1]; P[k + 4] = 1 / nz - 1; P[k + 5] = Math.sqrt(a * a + c * c); } else { P[k + 3] = Infinity; P[k + 4] = -1; }
    }
    bins[b] = null;
  }
  first[B * B] = put;
  // of each edge its way, how long it is, and how steep; of very many pieces that is worked out when it is asked for
  const EDGE = 5, all1 = N <= 50000, E = new Float64Array((all1 ? N : 1) * 3 * EDGE), edges = (t, at) => {
    const o = t * 9;
    for (let e = 0; e < 3; e++, at += EDGE) {
      const p = o + e * 3, k = o + ((e + 1) % 3) * 3, ex = tri[p], ey = tri[p + 1], gx = tri[k], gy = tri[k + 1], l = Math.sqrt((gx - ex) * (gx - ex) + (gy - ey) * (gy - ey));
      E[at] = l;
      if (l < 1e-9) continue;
      const m = (tri[k + 2] - tri[p + 2]) / l;
      E[at + 1] = (gx - ex) / l; E[at + 2] = (gy - ey) / l; E[at + 3] = m; E[at + 4] = Math.sqrt(1 + m * m);
    }
  };
  if (all1) for (let t = 0; t < N; t++) edges(t, t * 3 * EDGE);
  return { X0, Y0, X1, Y1, tri, N, B, w, h, bin, face, top, nor, first, which, P, S, high, all1, E, edges, EDGE };
}
/** the part's triangles by where they are (it remembers what held the ball up the last time, which is mostly quicker and now and then says which of two faces
 *  that hold it up alike: alone() for whatever is kept): drop(x, y, R) -> {z: the ball's tip when it touches, face, nz: how flat it is there, nx, ny,
 *  on: 1 where it lies on the face itself, less where it only hangs on an edge of it: the cosine between the two ways they look}.
 *  drop.ring(A): the same for an end mill with round corners, flat in its middle up to A from its axis (R: all of it, its corners R - A): where one touches, nx, ny, nz look at the round of its corner.
 *  Far sooner, where the ball is to be about at a height z: drop.from(x, y, R, z): its tip, or z where that is lower; drop.over(x, y, R, z): is its tip higher? */
export function dropper(v) {
  const { X0, Y0 } = v;
  let of = tables.get(v.tri);
  if (!of || of.X0 !== X0 || of.Y0 !== Y0 || of.X1 !== v.X1 || of.Y1 !== v.Y1) tables.set(v.tri, of = tablesOf(v));
  const { tri, N, B, w, h, bin, face, top, nor, first, which, P, S, high, all1, E, edges, EDGE } = of, seen = new Int32Array(N);
  let turn = 0, x = 0, y = 0, R = 1, R2 = 1, last = -1, low = 0, bf = -1, bx1 = 0, by1 = 0, bz1 = 1, held = -1, any = false;
  // (low: the highest so far, or the height that is asked about; any: is one over that all that is asked)
  const hit = (zc, t, nx, ny, nz) => { if (zc - R > low) { low = zc - R; bf = face[t]; bx1 = nx; by1 = ny; bz1 = nz; held = t; } };
  const TINY = 1e-9;                 // what is so much lower than what holds it already is no matter of a last bit
  /** the ball on a triangle that comes near enough */
  const touch = (t) => {
    const o = t * 9, x1 = x, y1 = y, r1 = R, q2 = R2;
    const ax = tri[o], ay = tri[o + 1], bx = tri[o + 3], by = tri[o + 4], cx = tri[o + 6], cy = tri[o + 7], nz = nor[t * 3 + 2];
    if (nz > 1e-6) {
      const nx = nor[t * 3], ny = nor[t * 3 + 1], px = x1 - r1 * nx, py = y1 - r1 * ny;
      const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay), u1 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay), q1 = (bx - ax) * (py - ay) - (px - ax) * (by - ay), out = d > 0 ? u1 < 0 || q1 < 0 : d < 0 && (u1 > 0 || q1 > 0);
      const u = out ? -1 : u1 / d, q = out ? -1 : q1 / d;
      if (u >= 0 && q >= 0 && u + q <= 1) { hit(tri[o + 2] + r1 * nz - (nx * (px - ax) + ny * (py - ay)) / nz, t, nx, ny, nz); return; }
    }
    if (!all1) edges(t, 0);
    for (let e = 0, k = all1 ? t * 3 * EDGE : 0, p = o; e < 3; e++, k += EDGE, p += 3) {
      const ez = tri[p + 2], gz = tri[e < 2 ? p + 5 : o + 2], under = low - TINY;
      if (ez < under && gz < under) continue;
      const vx = x1 - tri[p], vy = y1 - tri[p + 1], l = E[k], ux = E[k + 1], uy = E[k + 2], side = l < 1e-9 ? 0 : vx * uy - vy * ux, off = Math.abs(side), r = off < r1 ? Math.sqrt(q2 - side * side) : 0;
      // (no place of the edge is nearer than that, and its end, where it begins, neither)
      if (off > 1.000001 * r1 || (ez > gz ? ez : gz) + r - r1 < under) continue;
      const d2 = vx * vx + vy * vy;
      if (d2 < q2) { const s = Math.sqrt(q2 - d2); if (ez + s - r1 > low) hit(ez + s, t, vx / r1, vy / r1, s / r1); }
      if (l < 1e-9 || off >= r1) continue;
      const s0 = vx * ux + vy * uy, m = E[k + 3], c = E[k + 4], s = s0 + r * m / c;
      if (s <= 0 || s >= l) continue;
      const zc = ez + m * s0 + r * c;
      if (zc - r1 > low) hit(zc, t, (side * uy - r * m / c * ux) / r1, (-side * ux - r * m / c * uy) / r1, r / c / r1);
    }
  };
  // the same for one that is flat in its middle, up to A from its axis; R is then the radius of its corners
  let A = 0;
  const sag = (d) => (d <= A ? 0 : R - Math.sqrt(Math.max(0, R2 - (d - A) * (d - A))));
  // a corner or a place on an edge that is d away from the axis
  const at = (t, z, ex, ey, d) => { if (!(d < R + A)) return; const zc = z - sag(d) + R; if (zc - R > low) { const g = Math.max(0, d - A) / R, c = d > 1e-9 ? g / d : 0; hit(zc, t, (x - ex) * c, (y - ey) * c, Math.sqrt(Math.max(0, 1 - g * g))); } };
  /** does an edge that is m steep still rise there, faster than the round of the corner falls away: v along it from where it is nearest */
  const rises = (m, v, side2) => { const d = Math.sqrt(v * v + side2), g = d - A; return m - (g > 0 ? g / Math.sqrt(Math.max(1e-18, R2 - g * g)) * v / d : 0); };
  const touchRing = (t) => {
    const o = t * 9, W = R + A, x1 = x, y1 = y, ax = tri[o], ay = tri[o + 1], bx = tri[o + 3], by = tri[o + 4], cx = tri[o + 6], cy = tri[o + 7], nz = nor[t * 3 + 2];
    if (nz > 1e-6) {
      const nx = nor[t * 3], ny = nor[t * 3 + 1], l = Math.sqrt(nx * nx + ny * ny), k = l > 1e-9 ? R + A / l : 0, px = x1 - k * nx, py = y1 - k * ny, d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      const u = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / d, q = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / d;
      if (u >= 0 && q >= 0 && u + q <= 1) { hit(tri[o + 2] + R * nz - (nx * (px - ax) + ny * (py - ay)) / nz, t, nx, ny, nz); return; }
    }
    if (!all1) edges(t, 0);
    for (let e = 0, K = all1 ? t * 3 * EDGE : 0, p = o; e < 3; e++, K += EDGE, p += 3) {
      const ez = tri[p + 2], gz = tri[e < 2 ? p + 5 : o + 2], under = low - TINY;
      if (ez < under && gz < under) continue;
      const ex = tri[p], ey = tri[p + 1], vx = x1 - ex, vy = y1 - ey;
      if (ez >= under) at(t, ez, ex, ey, Math.sqrt(vx * vx + vy * vy));
      const l = E[K];
      if (l < 1e-9) continue;
      const ux = E[K + 1], uy = E[K + 2], side = Math.abs(vx * uy - vy * ux);
      if (side >= W) continue;
      const s0 = vx * ux + vy * uy, side2 = side * side, w = Math.sqrt(W * W - side2), m = E[K + 3], i0 = Math.max(0, s0 - w), i1 = Math.min(l, s0 + w);
      if (i0 >= i1) continue;
      // (its nearest place, seen from above, and its highest one: most of the edges of a part with many small pieces need no closer look)
      const by = s0 < i0 ? i0 - s0 : s0 > i1 ? s0 - i1 : 0;
      if (ez + Math.max(m * i0, m * i1) - sag(by ? Math.sqrt(by * by + side2) : side) <= low) continue;
      // how high it is held rises and then falls along the edge: the highest place by halving
      let s = Math.max(0, Math.min(l, s0));
      if (Math.abs(m) > 1e-9) {
        let [a, b] = m > 0 ? [Math.max(0, s0), i1] : [i0, Math.min(l, s0)];
        if (a > b) continue;
        // Where that place is, about: a few steps along the slope of the curve. No place of the edge is higher than the tangent there says: mostly that is lower than what holds the cutter already. sure, not:
        // up to where it rises for certain, and from where on it doesn't
        const way = m > 0 ? 1 : -1, M = m * way, g0 = R * M / Math.sqrt(1 + M * M), near = way > 0 ? a - s0 : s0 - b, far = way > 0 ? b - s0 : s0 - a, D0 = A + g0;
        let v = Math.min(far, Math.max(near, D0 > side ? Math.sqrt(D0 * D0 - side2) : 0)), sure = -Infinity, not = Infinity, lower = false;
        for (let n = 0; n < 9; n++) {
          const up = rises(M, v, side2), d = Math.sqrt(v * v + side2), g = d - A;
          if (up > 0) { if (v > sure) sure = v; } else if (v < not) not = v;
          if (ez + m * (s0 + way * v) - sag(d) + Math.abs(up) * (up > 0 ? far - v : v - near) + TINY <= low) { lower = true; break; }
          if ((up > 0 && v >= far) || (up <= 0 && v <= near)) break;
          const c2 = R2 - g * g, k = g > 0 && c2 > 1e-18 ? R2 / (c2 * Math.sqrt(c2)) * (v / d) * (v / d) + g / Math.sqrt(c2) * side2 / (d * d * d) : 0;
          let to = k > 0 ? v + up / k : up > 0 ? (v + Math.min(far, not)) / 2 : (v + Math.max(near, sure)) / 2;
          if (to > far) to = up > 0 && far < W ? far : (v + far) / 2; else if (to < near) to = near;
          if (to >= not) to = (Math.max(sure, near) + not) / 2; else if (to <= sure) to = (sure + Math.min(not, far)) / 2;
          const step = Math.abs(to - v);
          v = to;
          if (step < 1e-11 * W) break;
        }
        if (lower) continue;
        for (const q of [v - 2e-11 * W, v + 2e-11 * W]) if (q > near && q < far) { if (rises(M, q, side2) > 0) { if (q > sure) sure = q; } else if (q < not) not = q; }
        sure -= 1e-11 * W; not += 1e-11 * W;
        for (let n = 0; n < 34; n++) {
          s = (a + b) / 2;
          const q = s - s0, z = q * way;
          // (whether it rises there: with its sign it is the same question as for one that goes up)
          const up = z < sure ? way : z > not ? -way : (() => { const d = Math.sqrt(q * q + side * side), g = d - A; return m - (g > 0 ? g / Math.sqrt(Math.max(1e-18, R2 - g * g)) * q / d : 0); })();
          if (up > 0) a = s; else b = s;
        }
      }
      at(t, ez + m * s, ex + ux * s, ey + uy * s, Math.sqrt((s - s0) * (s - s0) + side * side));
    }
  };
  const gaps = new Float64Array(B);
  /** the triangles of these bins, but for the bin im, jm; ring: for an end mill with round corners. The work counted is what it was when each bin was looked at by itself */
  const over = (i0, i1, j0, j1, im, jm, ring) => {
    const x1 = x, y1 = y, r1 = R, q2 = R2, A1 = A, W = R + A, t1 = turn, one = any;
    let lo = low, work = 0;
    for (let i = i0; i <= i1; i++) {
      // (the outermost bins also hold what lies beyond them)
      const dx = i > 0 && x1 < X0 + i * w ? X0 + i * w - x1 : i < B - 1 && x1 > X0 + (i + 1) * w ? x1 - X0 - (i + 1) * w : 0;
      gaps[i] = ring ? dx * dx : q2 - dx * dx;
    }
    for (let j = j0; j <= j1; j++) {
      const dy = j > 0 && y1 < Y0 + j * h ? Y0 + j * h - y1 : j < B - 1 && y1 > Y0 + (j + 1) * h ? y1 - Y0 - (j + 1) * h : 0, dy2 = dy * dy;
      for (let i = i0, b = j * B + i0; i <= i1; i++, b++) {
        const high1 = high[b];
        if (high1 === -Infinity || (i === im && j === jm)) continue;
        // of a bin: only what is high enough to hold the ball up from where the bin is
        let lower;
        if (ring) {
          const d2 = gaps[i] + dy2, d = Math.sqrt(d2);
          if (d > W + 1e-9) continue;
          work += 4;
          if (high1 + 1e-9 <= lo) continue;
          lower = sag(Math.min(d, W)) - 1e-9;
        } else {
          const f = gaps[i] - dy2;
          if (f < -1e-9) continue;
          work += 4;
          if (high1 + 1e-9 <= lo) continue;
          // (from where the bin is even its highest would not: known without the root for most of them)
          const k = lo - high1 + r1 - 2e-9;
          if (k > 0 && f < k * k) continue;
          lower = r1 - Math.sqrt(Math.max(0, f)) - 1e-9;
        }
        const from = first[b], end = first[b + 1];
        let n = from;
        for (let k = n * 6; n < end; n++, k += 6) {
          const top1 = P[k];
          if (top1 - lower <= lo) break;
          if (P[k + 3] - P[k + 1] * x1 - P[k + 2] * y1 + P[k + 4] * r1 + (ring ? A1 * P[k + 5] : 0) + 1e-9 <= lo) continue;
          const t = which[n], c = n * 4;
          if (ring) {
            if (seen[t] === t1) continue;
            seen[t] = t1;
            work += 12;
          }
          // even its nearest and highest place would not hold the ball up
          const u = S[c] - x1, v = x1 - S[c + 1], p = S[c + 2] - y1, q = y1 - S[c + 3], fx = u > 0 ? u : v > 0 ? v : 0, fy = p > 0 ? p : q > 0 ? q : 0;
          if (ring) {
            const f = Math.sqrt(fx * fx + fy * fy);
            if (f >= W || top1 - sag(f) <= lo) continue;
            touchRing(t);
          } else {
            const f2 = q2 - fx * fx - fy * fy, k2 = lo - top1 + r1 - 1e-9;
            if (f2 <= 0 || (k2 > 0 && f2 < k2 * k2) || top1 + Math.sqrt(f2) - r1 <= lo || seen[t] === t1) continue;
            seen[t] = t1;
            touch(t);
            work += 6;
          }
          lo = low;
          if (one && held >= 0) { spend(work + n - from); return; }
        }
        work += n - from;
      }
    }
    spend(work);
  };
  const go = (px, py, pr, from) => {
    x = px; y = py; R = pr; R2 = pr * pr; low = from; bf = -1; bx1 = 0; by1 = 0; bz1 = 1; held = -1;
    turn += 1;
    // what held it up the last time, then what is under its middle: most of the others then need no look
    const ring = !!A, W = R + A;
    if (last >= 0) {
      seen[last] = turn;
      const o = last * 9, fx = Math.max(Math.min(tri[o], tri[o + 3], tri[o + 6]) - x, 0, x - Math.max(tri[o], tri[o + 3], tri[o + 6])), fy = Math.max(Math.min(tri[o + 1], tri[o + 4], tri[o + 7]) - y, 0, y - Math.max(tri[o + 1], tri[o + 4], tri[o + 7]));
      if (ring) { const f = Math.sqrt(fx * fx + fy * fy); if (!(f >= W || top[last] - sag(f) <= low)) touchRing(last); } else { const f2 = R2 - fx * fx - fy * fy; if (!(f2 <= 0 || top[last] + Math.sqrt(f2) - R <= low)) touch(last); }
      if (any && held >= 0) return;
    }
    const i0 = bin(x - W, X0, w), i1 = bin(x + W, X0, w), j0 = bin(y - W, Y0, h), j1 = bin(y + W, Y0, h), im = bin(x, X0, w), jm = bin(y, Y0, h);
    over(im, im, jm, jm, -1, -1, ring);
    if (any && held >= 0) return;
    over(i0, i1, j0, j1, im, jm, ring);
  };
  const drop = Object.assign((px, py, pr) => { any = false; go(px, py, pr, -Infinity); if (held >= 0) last = held; return { z: low, face: bf, nx: bx1, ny: by1, nz: bz1, on: held < 0 ? 0 : bx1 * nor[held * 3] + by1 * nor[held * 3 + 1] + bz1 * nor[held * 3 + 2] }; }, {
    from: (px, py, pr, z) => { any = false; go(px, py, pr, z); if (held >= 0) last = held; return low; },
    over: (px, py, pr, z) => { any = true; go(px, py, pr, z); any = false; if (held >= 0) last = held; return held >= 0; },
    forget: (to = -1) => { const was = last; last = to; return was; },
  });
  drop.ring = (a) => {
    const so = (work) => (px, py, pr, z) => { A = a; try { return work(px, py, pr - a, z); } finally { A = 0; } };
    return Object.assign(so(drop), { from: so(drop.from), over: so(drop.over), forget: drop.forget, flat: a });
  };
  return drop;
}
/** work with a ball on the part whose outcome is kept: it is the same whatever the ball was let down on before, and what comes after it doesn't notice */
export function alone(drop, work) {
  const was = drop.forget ? drop.forget() : -1;
  try { return work(); } finally { if (drop.forget) drop.forget(was); }
}
/** the same of any drop(x, y, R), one without these two as well */
const tipOver = (drop, x, y, R, z) => (drop.over ? drop.over(x, y, R, z) : drop(x, y, R).z > z), tipFrom = (drop, x, y, R, z) => (drop.from ? drop.from(x, y, R, z) : Math.max(z, drop(x, y, R).z));

// ---------------------------------------------------------------- the faces
/** the faces with their points' directions, smooth over each: {index, pts, nor, tris, lo, hi, area, box} */
function smooth(res, v, wanted) {
  const { faces, skin } = v, out = [];
  for (const f of faces) {
    if (!wanted.has(f.index)) continue;
    const pts = f.pts, nor = pts.map(() => [0, 0, 0]), tris = [];
    let area = 0;
    for (let t = f.t0; t < f.t0 + f.t; t++) {
      const [a, b, c] = [0, 1, 2].map((j) => res.tris[t * 3 + j]), [p, q, r] = [pts[a], pts[b], pts[c]];
      const [ux, uy, uz, wx, wy, wz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2], r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
      for (const i of [a, b, c]) for (let j = 0; j < 3; j++) nor[i][j] += n[j];
      area += Math.hypot(...n) / 2;
      tris.push([a, b, c]);
    }
    nor.forEach((n) => { const l = Math.hypot(...n) || 1; for (let j = 0; j < 3; j++) n[j] /= l; });
    let turn = null;                      // round its axis: each point's angle, for one that lies aslant
    if (f.type === 'CYLINDER' && f.axis) {
      // its directions are known exactly
      const o = skin.put(f.axis.slice(0, 3)), d = skin.turn(f.axis.slice(3));
      pts.forEach((p, i) => {
        const q = [0, 1, 2].map((j) => p[j] - o[j]), s = q[0] * d[0] + q[1] * d[1] + q[2] * d[2], r = [0, 1, 2].map((j) => q[j] - s * d[j]), l = Math.hypot(...r) || 1;
        const k = r[0] * nor[i][0] + r[1] * nor[i][1] + r[2] * nor[i][2] < 0 ? -1 / l : 1 / l;
        nor[i] = r.map((c) => c * k);
      });
      const m = [0, 1, 2].map((j) => nor.reduce((s, n) => s + n[j], 0)), l = Math.hypot(...m) || 1, a = m.map((c) => c / l), b = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
      const n = nor[tris[0][0]], p = pts[tris[0][0]], w = [0, 1, 2].map((j) => p[j] - o[j]), s = w[0] * d[0] + w[1] * d[1] + w[2] * d[2];
      turn = { at: nor.map((q) => Math.atan2(q[0] * b[0] + q[1] * b[1] + q[2] * b[2], q[0] * a[0] + q[1] * a[1] + q[2] * a[2])), r: f.radius * skin.k, out: n[0] * (w[0] - s * d[0]) + n[1] * (w[1] - s * d[1]) + n[2] * (w[2] - s * d[2]) > 0 ? 1 : -1 };
    }
    out.push({ index: f.index, type: f.type, pts, nor, tris, lo: f.lo, hi: f.hi, area, turn });
  }
  return out;
}

const sampled = new WeakMap(), SAMPLES = 4e6, lately = [];          // lately: which are kept, the oldest first: all of them together are no more numbers than that
/** points all over a face, about a cell apart: visit(x, y, z, nx, ny, nz, area). (Every cutter is tried on the same ones, so they are kept) */
function sample(f, cell, visit) {
  const most = cell * cell;
  spend(50 * f.tris.length + 60 * f.area / most);
  if (!sampled.has(f)) sampled.set(f, new Map());
  const mine = sampled.get(f), P = mine.get(cell);
  if (P) { for (let i = 0; i < P.length; i += 7) visit(P[i], P[i + 1], P[i + 2], P[i + 3], P[i + 4], P[i + 5], P[i + 6]); return; }
  let all = new Float64Array(7 * 256), n = 0;
  samplesOf(f, cell, (x, y, z, nx, ny, nz, area) => {
    if (all) {
      if (n + 7 > all.length) { if (2 * all.length > SAMPLES / 4) all = null; else { const more = new Float64Array(2 * all.length); more.set(all); all = more; } }
      if (all) { all[n] = x; all[n + 1] = y; all[n + 2] = z; all[n + 3] = nx; all[n + 4] = ny; all[n + 5] = nz; all[n + 6] = area; n += 7; }
    }
    visit(x, y, z, nx, ny, nz, area);
  });
  if (!all || mine.has(cell)) return;
  mine.set(cell, all.slice(0, n));
  lately.push([mine, cell, n]);
  for (let sum = lately.reduce((m, q) => m + q[2], 0); sum > SAMPLES;) { const [of, c, much] = lately.shift(); of.delete(c); sum -= much; }
}
function samplesOf(f, cell, visit) {
  const S = new Float64Array(18 * 64), most = cell * cell;               // a triangle: three points, each with its direction
  const far = (a, b) => (S[a] - S[b]) * (S[a] - S[b]) + (S[a + 1] - S[b + 1]) * (S[a + 1] - S[b + 1]) + (S[a + 2] - S[b + 2]) * (S[a + 2] - S[b + 2]);
  for (const t of f.tris) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { S[i * 6 + j] = f.pts[t[i]][j]; S[i * 6 + 3 + j] = f.nor[t[i]][j]; }
    for (let n = 0; n >= 0;) {
      const p = n * 18, a = far(p, p + 6), b = far(p + 6, p + 12), c = far(p + 12, p);
      if (Math.max(a, b, c) > most && n < 62) {
        // cut in two across its longest side
        const [u, v] = a >= b && a >= c ? [p, p + 6] : b >= c ? [p + 6, p + 12] : [p + 12, p];
        for (let j = 0; j < 18; j++) S[p + 18 + j] = S[p + j];
        for (let j = 0; j < 6; j++) S[v + j] = S[u + 18 + j] = (S[u + j] + S[v + j]) / 2;
        n += 1;
        continue;
      }
      n -= 1;
      const ux = S[p + 6] - S[p], uy = S[p + 7] - S[p + 1], uz = S[p + 8] - S[p + 2], wx = S[p + 12] - S[p], wy = S[p + 13] - S[p + 1], wz = S[p + 14] - S[p + 2];
      const [cx, cy, cz] = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx], area = Math.sqrt(cx * cx + cy * cy + cz * cz) / 2;
      if (area < 1e-13) continue;
      const nx = S[p + 3] + S[p + 9] + S[p + 15], ny = S[p + 4] + S[p + 10] + S[p + 16], nz = S[p + 5] + S[p + 11] + S[p + 17], l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      visit((S[p] + S[p + 6] + S[p + 12]) / 3, (S[p + 1] + S[p + 7] + S[p + 13]) / 3, (S[p + 2] + S[p + 8] + S[p + 14]) / 3, nx / l, ny / l, nz / l, area);
    }
  }
}

/** faces that touch each other, together */
function connected(faces) {
  const at = new Map(), group = faces.map((_f, i) => i);
  const root = (i) => { while (group[i] !== i) i = group[i]; return i; };
  faces.forEach((f, i) => { for (const p of f.pts) { const k = p.map((q) => Math.round(q * 5e3)).join(); if (at.has(k)) group[root(i)] = root(at.get(k)); else at.set(k, i); } });
  const out = new Map();
  faces.forEach((f, i) => { const r = root(i); if (!out.has(r)) out.set(r, []); out.get(r).push(f); });
  return [...out.values()];
}

/**
 * The curved regions of a setup: [{faces, cell, outer: it reaches the part's outside, name}]
 * wanted: the faces' indices; outside(x, y): beside the part
 */
export function regionsOf(res, setup, wanted, outside) {
  const v = viewOf(res, setup);
  return connected(smooth(res, v, wanted)).map((faces) => {
    const area = faces.reduce((n, f) => n + f.area, 0), cell = Math.max(0.01, Math.sqrt(area / 1500)), e = 2 * Math.max(v.cx, v.cy);
    let outer = false, bend = 0, turned = 0, total = 0, steep = false;
    for (const f of faces) sample(f, cell, (x, y, _z, nx, ny, nz, a) => {
      total += a;
      if (nz < 0.7) steep = true;
      if (nz < -0.02) { turned += a; return; }
      const l = hypot(nx, ny);
      if (l > 0.05 && outside(x + nx / l * e, y + ny / l * e)) outer = true;
    });
    for (const f of faces) for (const p of f.pts) if (outside(p[0] + (p[0] - (v.X0 + v.X1) / 2) * 1e-6 + 1e-9, p[1]) && (p[0] <= v.X0 + NEAR || p[0] >= v.X1 - NEAR || p[1] <= v.Y0 + NEAR || p[1] >= v.Y1 - NEAR)) outer = true;
    // round over an edge, or hollow
    for (const f of faces) for (const t of f.tris) { const [a, b] = t, [p, q, n, m] = [f.pts[a], f.pts[b], f.nor[a], f.nor[b]]; bend += [0, 1, 2].reduce((s, j) => s + (q[j] - p[j]) * (m[j] - n[j]), 0); }
    // a narrow band all along is an edge
    const lo = leastOf(faces.map((f) => f.lo)), hi = mostOf(faces.map((f) => f.hi));
    let long = 0;
    for (const c of levelOf(faces, (lo + hi) / 2 + 1e-7)) for (let i = 1; i < c.pts.length; i++) long += hypot(c.pts[i].x - c.pts[i - 1].x, c.pts[i].y - c.pts[i - 1].y);
    // (one that is nowhere as steep as 45 degrees is a bevel, however round it is)
    const bevel = !steep;
    const name = faces.every((f) => f.type === 'PLANE') ? 'SLOPE' : area > 0.6 * long ? 'CURVE' : bend > 1e-6 ? 'ROUND' : bend < -1e-6 ? 'HOLLOW' : 'CURVE';
    const pts = faces.flatMap((f) => f.pts), ends = (k) => [leastOf(pts.map((p) => p[k])), mostOf(pts.map((p) => p[k]))], [[x0, x1], [y0, y1]] = [ends(0), ends(1)];
    return { faces, cell, outer, name, bevel, area, box: [x0, y0, x1, y1], lo, hi, under: turned / (total || 1), view: v };
  });
}

/** how much of a region a ball of radius R can't get to, as a share of its area; flat: of an end mill with round corners (and its drop.ring()), places: how many of it are looked at; low: it may go no lower */
export function outOfBall(region, drop, R, flat = 0, places = 600, low = -Infinity) {
  let [all, no, much] = [0, 0, 0];
  for (const f of region.faces) sample(f, (places > 600 ? 1 : 3) * region.cell, (x, y, z, nx, ny, nz, part) => {
    if (nz < -0.02 || (much += part) < region.area / places) return;
    const a = much;
    much = 0;
    all += a;
    const r = R - flat, tip = z + r * nz - r, k = r + (flat ? flat / Math.max(1e-6, hypot(nx, ny)) : 0);
    if (tip < low - 0.002 || (tipOver(drop, x + k * nx, y + k * ny, R, tip + 0.003) && tipOver(drop, x + (k - 6e-4) * nx, y + (k - 6e-4) * ny, R - 1.2e-3, tip + 0.003))) no += a;
  });
  return all ? no / all : 0;
}
/** how far down beside the finished part a cutter's tip gets on a region: what stands right beside it, at the worst place. stands(x, y, r): how high the part is within r of there */
export function downBeside(region, drop, R, flat, stands) {
  const r = R - flat, near1 = R + 0.02 + region.cell;          // (so near each other are the places it is looked at)
  let [deep, much] = [0, 0];
  for (const f of region.faces) sample(f, region.cell, (x, y, _z, nx, ny, nz, part) => {
    if (nz < -0.02 || (much += part) < region.area / 2000) return;
    much = 0;
    const k = r + (flat ? flat / Math.max(1e-6, hypot(nx, ny)) : 0), [X, Y] = [x + k * nx, y + k * ny];
    deep = Math.max(deep, stands(X, Y, near1) - drop(X, Y, R).z);
  });
  return deep;
}
/** Where a cutter leaves its radius all along the foot of a region, as where a curved face runs down to a floor: too long for a corner of a pocket, and the same thing. null, or {x0, y0, w, h: from where to where, by: how high it
 *  is held up there at the most, wide: how wide what stays can be} */
export function footOf(region, drop, R, flat = 0) {
  const r = R - flat, box = [Infinity, Infinity, -Infinity, -Infinity];
  let [by, much] = [0, 0];
  for (const f of region.faces) sample(f, region.cell, (x, y, z, nx, ny, nz, part) => {
    if (nz < -0.02 || (much += part) < region.area / 6000) return;
    much = 0;
    const tip = z + r * nz - r, k = r + (flat ? flat / Math.max(1e-6, hypot(nx, ny)) : 0), [X, Y] = [x + k * nx, y + k * ny];
    if (!tipOver(drop, X, Y, R, tip + 0.003) || !tipOver(drop, x + (k - 6e-4) * nx, y + (k - 6e-4) * ny, R - 1.2e-3, tip + 0.003)) return;
    by = Math.max(by, Math.min(r, tipFrom(drop, X, Y, R, tip) - tip));
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  });
  return Math.max(box[2] - box[0], box[3] - box[1]) > 0.5 ? { x0: box[0], y0: box[1], w: box[2] - box[0], h: box[3] - box[1], by, wide: 0.6 * r } : null;
}
/** What a cutter leaves of a region because it may go no lower than `low` (the jaws, or where the way round the part ends), though the part itself would let it: the most that stands on it, square to the face.
 *  wall: the part's dropper, where an end mill goes along its upright walls as well, outside or in an opening: beyond them nothing stands. null: nothing that counts, or {by, x, y, z: the place, w, h: how far that goes on along X and Y} */
export function heldUp(region, drop, R, flat, low, wall = null, least = 0.003) {
  const r = R - flat, box = [Infinity, Infinity, -Infinity, -Infinity];
  let [worst, much] = [null, 0];
  for (const f of region.faces) sample(f, region.cell, (x, y, z, nx, ny, nz, part) => {
    const across = hypot(nx, ny), tip = z + r * nz - r;
    if (nz < 0.02 || across < 1e-3 || tip >= low - 0.002 || (much += part) < region.area / 4000) return;
    much = 0;
    const [ux, uy] = [nx / across, ny / across], k = r * across + flat, over = (d) => tipOver(drop, x + d * ux, y + d * uy, R, low + 2e-4);
    // (where the part holds it up all the same it is a corner's radius, and said as such)
    if (tipOver(drop, x + k * ux, y + k * uy, R, tip + 0.003) || over(R + 0.02)) return;
    let [a, b] = [0, R + 0.02];
    for (let n = 0; n < 14; n++) { const d = (a + b) / 2; if (over(d)) a = d; else b = d; }
    let by = z >= low + r ? b - R : hypot(Math.max(0, b - flat), low + r - z) - r;
    if (!(by > least)) return;
    const inside = (d) => !wall || tipOver(wall, x + d * ux, y + d * uy, 5e-4, -1e3);
    if (!inside(by)) { let [i, o] = [0, by]; for (let n = 0; n < 12; n++) { const d = (i + o) / 2; if (inside(d)) i = d; else o = d; } by = Math.min(by, o / across); }
    if (!(by > least)) return;
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    if (!worst || by > worst.by) worst = { by, x: x + 0.5 * by * nx, y: y + 0.5 * by * ny, z: z + 0.5 * by * nz };
  });
  return worst && { ...worst, w: box[2] - box[0], h: box[3] - box[1] };
}
/** the same looked at together with the metal that stands there (m: metalMap()): of some hundred places [area, how much metal is over the cutter where it lies on that place, or -1 where it can't get to] */
export function overBall(region, drop, R, flat, m) {
  const r = R - flat, out = [];
  let much = 0;
  for (const f of region.faces) sample(f, 3 * region.cell, (x, y, z, nx, ny, nz, part) => {
    if (nz < -0.02 || (much += part) < region.area / 400) return;
    const tip = z + r * nz - r, k = r + (flat ? flat / Math.max(1e-6, hypot(nx, ny)) : 0), [X, Y] = [x + k * nx, y + k * ny];
    const no = tipOver(drop, X, Y, R, tip + 0.003) && tipOver(drop, x + (k - 6e-4) * nx, y + (k - 6e-4) * ny, R - 1.2e-3, tip + 0.003);
    out.push([much, no ? -1 : Math.max(0, highest(m, m.metal, X, Y, 0.6 * R) - tip)]);
    much = 0;
  });
  return out;
}

// ---------------------------------------------------------------- the ball's passes
/** outline segments joined to runs: [{pts, closed}] */
function chains(segs) {
  const Q = 1e-4, ends = new Map(), key = (i, j) => i + ',' + j;
  const cell = (p) => [Math.floor(p.x / Q), Math.floor(p.y / Q)];
  segs.forEach((s, i) => s.forEach((p, e) => { const k = key(...cell(p)); if (!ends.has(k)) ends.set(k, []); ends.get(k).push({ i, e, p }); }));
  const used = new Uint8Array(segs.length);
  const next = (p) => {
    const [a, b] = cell(p);
    let best = null;
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const q of ends.get(key(i, j)) || []) {
      if (used[q.i]) continue;
      const d = hypot(q.p.x - p.x, q.p.y - p.y);
      if (d < Q && (!best || d < best.d)) best = { ...q, d };
    }
    return best;
  };
  const out = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts = [...segs[i]];
    for (const back of [false, true]) {
      if (back) pts.reverse();
      for (let q; (q = next(pts[pts.length - 1]));) { used[q.i] = 1; pts.push(segs[q.i][q.e], segs[q.i][1 - q.e]); }
    }
    const [a, b] = [pts[0], pts[pts.length - 1]];
    out.push({ pts, closed: pts.length > 4 && hypot(a.x - b.x, a.y - b.y) < 2 * Q });
  }
  return out;
}

const spans = new WeakMap(), spanOf = (f) => { const s = new Float64Array(2 * f.tris.length); f.tris.forEach((t, n) => { const [a, b, c] = t.map((i) => f.pts[i][2]); s[2 * n] = Math.min(a, b, c); s[2 * n + 1] = Math.max(a, b, c); }); spans.set(f, s); return s; };
/** the faces cut at height z, each point with its direction; or where another value of their points, value(f, i), is z */
function levelOf(faces, z, value = null) {
  const segs = [], flat = !value;
  value ||= (f, i) => f.pts[i][2];
  for (const f of faces) {
    // (from where to where each triangle reaches: most of them are not at this height)
    const span = flat ? spans.get(f) || spanOf(f) : null;
    for (let n = 0; n < f.tris.length; n++) {
      if (span && (span[2 * n] >= z || span[2 * n + 1] < z)) continue;
      const t = f.tris[n], p = [];
      for (let i = 0; i < 3; i++) {
        const [a, b] = [t[i], t[(i + 1) % 3]], [P, S] = [f.pts[a], f.pts[b]], [u, w] = [value(f, a), value(f, b)];
        if ((u < z) === (w < z)) continue;
        const s = (z - u) / (w - u), n = [0, 1, 2].map((j) => f.nor[a][j] + s * (f.nor[b][j] - f.nor[a][j])), l = Math.hypot(...n) || 1;
        p.push({ x: P[0] + s * (S[0] - P[0]), y: P[1] + s * (S[1] - P[1]), z: P[2] + s * (S[2] - P[2]), n: n.map((c) => c / l) });
      }
      if (p.length === 2 && hypot(p[0].x - p[1].x, p[0].y - p[1].y) > 1e-9) segs.push(p);
    }
  }
  return chains(segs);
}

const slopes1 = new WeakMap();
/** a face's slope at each height, and whether it is the same all along one: {at(z) -> angle, even}. Asked for again with each cutter: it is as much work then as it was at first (part_effort.js) */
function slopeOf(f, cell) {
  if (!slopes1.has(f)) slopes1.set(f, new Map());
  const mine = slopes1.get(f), was = mine.get(cell);
  if (was) { spend(was.work); return was.slope; }
  const before = spent(), slope = slopeFor(f, cell);
  mine.set(cell, { slope, work: spent() - before });
  return slope;
}
function slopeFor(f, cell) {
  const N = 160, high = f.hi - f.lo, A = new Float64Array(N), L = new Float64Array(N), low = new Float64Array(N).fill(9);
  sample(f, Math.max(0.002, Math.min(cell, high / 12), Math.sqrt(f.area / 2000)), (_x, _y, z, _nx, _ny, nz, a) => {
    const i = Math.max(0, Math.min(N - 1, Math.floor((z - f.lo) / high * N))), s = Math.sqrt(Math.max(0, 1 - nz * nz));
    A[i] += a; L[i] += a * Math.acos(Math.max(-1, Math.min(1, nz)));
    low[i] = Math.min(low[i], Math.max(s, 0.02));
  });
  const ang = Array.from(A, (a, i) => (a ? L[i] / a : null));
  let [sum, all] = [0, 0];
  ang.forEach((g, i) => { if (g !== null && i > 1 && i < N - 2) { const r = Math.max(Math.sin(g), 0.02) / low[i]; sum += Math.min(9, r) * A[i]; all += A[i]; } });
  for (let i = 1; i < N; i++) if (ang[i] === null) ang[i] = ang[i - 1];
  for (let i = N - 2; i >= 0; i--) if (ang[i] === null) ang[i] = ang[i + 1];
  return { f, even: !all || sum / all < 1.45, at: (z) => { const q = Math.max(0, Math.min(N - 1.001, (z - f.lo) / high * N - 0.5)), i = Math.floor(q); return ang[i] + (q - i) * (ang[i + 1] - ang[i]); } };
}

/** is a region's slope the same all along each height, on all of its faces? */
export const levelAll = (region) => (region.level ??= region.faces.filter((f) => f.hi - f.lo > 1e-5).every((f) => slopeOf(f, region.cell).even));

/** how much longer than the lines on a region its cutter's way is: round something it goes further out. r0: the radius of its corners, flat: how far from its axis it is flat */
export function stretchOf(region, r0, flat = 0) {
  region.stretch ||= new Map();
  const key = `${r0} ${flat}`;
  if (!region.stretch.has(key)) region.stretch.set(key, stretchFor(region, r0, flat));
  return region.stretch.get(key);
}
function stretchFor(region, r0, flat) {
  region.lines ||= [0.1, 0.3, 0.5, 0.7, 0.9].map((k) => levelOf(region.faces, region.lo + (region.hi - region.lo) * k + 1e-7));
  let [on, out] = [0, 0];
  for (const c of region.lines.flat()) {
    let was = null;
    c.pts.forEach((p, i) => {
      const k = r0 + flat / Math.max(1e-6, hypot(p.n[0], p.n[1])), now = [p.x + k * p.n[0], p.y + k * p.n[1]];
      if (i) { const q = c.pts[i - 1]; on += hypot(p.x - q.x, p.y - q.y); out += hypot(now[0] - was[0], now[1] - was[1]); }
      was = now;
    });
  }
  return on ? Math.max(0.3, out / on) : 1;
}

/** heights to cut faces at, from the top: the ridge between two passes stays under the cusp */
function heightsFor(slopes, R, cusp) {
  const hi = mostOf(slopes.map((s) => s.f.hi)), lo = leastOf(slopes.map((s) => s.f.lo)), e = Math.min(4e-4, (hi - lo) / 20), out = [hi - e];
  const fine = (a, b) => slopes.every((s) => {
    const [p, q] = [Math.min(a, s.f.hi), Math.max(b, s.f.lo)];
    if (p - q < 1e-9) return true;
    const [g, h] = [s.at(p), s.at(q)], way = (p - q) / Math.max(0.01, Math.sin((g + h) / 2));
    return way * Math.max(0, way + R * (h - g)) / 8 / R <= cusp && way < 1.2 * R;
  });
  while (out[out.length - 1] > lo + e + 1e-9 && out.length < 4000) {
    const z = out[out.length - 1];
    let d = 1e-5;
    while (z - d > lo + e && fine(z, z - 1.12 * d)) d *= 1.12;
    out.push(Math.max(lo + e, z - d));
  }
  return out;
}

/** the ball's ways over a region: [{pts: [[x, y, z]], closed, level}], from the top down where that says anything.
 *  flat: those of an end mill with round corners, flat so far from its axis (drop: its drop.ring()); only for a region with levelAll() */
export function passesOf(region, drop, R, low, cusp = CUSP, flat = 0) {
  const r0 = R - flat;
  const slopes = region.faces.filter((f) => f.hi - f.lo > 1e-5).map((f) => slopeOf(f, region.cell)), out = [];
  // the height for a place where the ball should touch at tip: the part is measured on flat pieces, and a hair of that
  // (less than HAIR into the part) must not hold it up in a hollow of its own size or on an upright side
  const lay = (x, y, tip) => {
    const z = tipFrom(drop, x, y, R, tip + 2e-5);
    return z > tip + 2e-5 && tipOver(drop, x, y, R - HAIR, tip + HAIR) ? z : tip;
  };
  const even = slopes.filter((s) => s.even), odd = slopes.filter((s) => !s.even && !s.f.turn);
  // along the heights; a round one that lies aslant along itself
  const sets = even.length ? [{ level: true, runs: heightsFor(even, r0, cusp).map((z) => levelOf(even.map((s) => s.f), z)) }] : [];
  for (const { f } of slopes.filter((s) => !s.even && s.f.turn)) {
    const { at, r, out: side } = f.turn, [a, b] = [leastOf(at), mostOf(at)], e = Math.min(0.002, (b - a) / 9), k = r + side * R;
    const n = k < 0.002 ? 0 : Math.ceil((b - a - 2 * e) / Math.sqrt(8 * R * cusp / r / k));
    sets.push({ level: false, runs: Array.from({ length: n + 1 }, (_v, i) => levelOf([f], n ? a + e + (b - a - 2 * e) * i / n : (a + b) / 2, (_f, j) => at[j])) });
  }
  let level = -1;
  for (const set of sets) {
    level += 9;                            // (no pass of one follows one of another)
    for (const run of set.runs) {
      level += 1;
      for (const c of run) {
        // round to where it began, looking the same way: it may have begun at a sharp corner
        if (c.closed) c.pts.push({ ...c.pts[0], n: [...c.pts[0].n] });
        // the directions are measured on flat pieces: where they are about the same all along, they are the same
        if (set.level) {
          const seen = c.pts.map((p, i) => { const q = c.pts[i ? i - 1 : 0]; return [p.n[2], hypot(p.x - q.x, p.y - q.y) + 1e-9]; }).sort((p, q) => p[0] - q[0]), all = seen.reduce((s, p) => s + p[1], 0);
          let half = 0;
          const u = seen.find((p) => (half += p[1]) >= all / 2)[0], close = seen.reduce((s, p) => s + (Math.abs(p[0] - u) < 0.03 ? p[1] : 0), 0);
          if (close > 0.6 * all && u - seen[0][0] < 0.12 && seen[seen.length - 1][0] - u < 0.12) { const s = Math.sqrt(Math.max(0, 1 - u * u)); for (const p of c.pts) { const l = hypot(p.n[0], p.n[1]) || 1; p.n = [p.n[0] / l * s, p.n[1] / l * s, u]; } }
        }
        const way = [];                    // {x, y, z, good}
        const put = (p, n) => {
          const l = hypot(n[0], n[1]), k = r0 + (flat ? flat / Math.max(1e-6, l) : 0);
          let [x, y, tip] = [p.x + k * n[0], p.y + k * n[1], p.z + r0 * n[2] - r0], last = way[way.length - 1];
          if (last && hypot(last.x - x, last.y - y) < 1e-6) return;
          let t = lay(x, y, tip);
          // held up by the floor at the foot of a slope: in to where it touches both, and not up off the slope
          if (set.level && t - tip > 1e-4 && t - tip < LIFT && l > 0.1 && n[2] > 0.05) {
            const s = (t - tip) * n[2] / l / l, [u, v] = [x - n[0] * s, y - n[1] * s];
            if (tipFrom(drop, u, v, R, t) <= t + 2e-5) { x = u; y = v; tip = t; }
          }
          // a hair wider than a hollow with an upright wall over it: so much further from that wall
          if (t - tip >= LIFT && l > 0.1) for (const s of [3e-4, 6e-4, 1e-3]) { const [u, v] = [x + n[0] / l * s, y + n[1] / l * s], h = lay(u, v, tip); if (h - tip < 0.003) { x = u; y = v; t = h; break; } }
          const now = { x, y, z: t, tip, good: n[2] > -0.02 && t - tip < LIFT && t > low - 0.002 };
          // up to the very place where something stops it
          if (last && last.good !== now.good && Math.abs(last.tip - tip) < 0.05) {
            let [a, b] = last.good ? [last, now] : [now, last];
            for (let i = 0; i < 9; i++) {
              const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, tip: (a.tip + b.tip) / 2, good: true };
              m.z = lay(m.x, m.y, m.tip);
              if (m.z - m.tip < LIFT && m.z > low - 0.002) a = m; else b = m;
            }
            if (hypot(a.x - (last.good ? last : now).x, a.y - (last.good ? last : now).y) > 1e-5) way.push(a);
          }
          way.push(now);
        };
        c.pts.forEach((p, i) => {
          const q = i ? c.pts[i - 1] : null;
          if (q) {
            // round a corner the ball rolls over it; long straight ones in short steps
            const turn = Math.acos(Math.max(-1, Math.min(1, q.n[0] * p.n[0] + q.n[1] * p.n[1] + q.n[2] * p.n[2]))), n = Math.max(1, Math.ceil(turn / 0.12), Math.ceil(hypot(p.x - q.x, p.y - q.y) / 0.04));
            for (let k = 1; k < n; k++) { const g = [0, 1, 2].map((j) => q.n[j] + (p.n[j] - q.n[j]) * k / n), l = Math.hypot(...g) || 1; put({ x: q.x + (p.x - q.x) * k / n, y: q.y + (p.y - q.y) * k / n, z: q.z + (p.z - q.z) * k / n }, g.map((v) => v / l)); }
          }
          put(p, p.n);
        });
        out.push(...pieces(way, c.closed).map((q) => ({ ...q, pts: fit(q.pts, lay, r0), level })));
      }
    }
  }
  if (odd.length) out.push(...lines(odd.map((s) => s.f), drop, R, low, region, cusp).map((q) => ({ ...q, pts: fit(q.pts, (x, y) => tipFrom(drop, x, y, R, low), R) })));
  const kept = [];
  for (const p of out) {
    p.pts = tidy(p.pts, 1.5e-4);
    // at one height but for the measuring's hairs
    const zs = p.pts.map((q) => q[2]), up = mostOf(zs);
    if (up - leastOf(zs) < 3e-4) for (const q of p.pts) q[2] = up;
    // in a hollow no wider than the ball all heights are the same way
    if (p.pts.length > 1 && !kept.slice(-6).some((k) => k.pts.length && p.pts.every((q) => k.pts.some((s, i) => i && near(q, k.pts[i - 1], s) < 8e-4)))) kept.push(p);
  }
  return kept;
}
/** of a ball's passes only what a bigger one before it (radius B) could not get at: in the inside corners, and a little into
 *  what is done, so that the two meet. The bigger ball lies on the same place of the part when its middle can be further out
 *  along the way the smaller one looks at it. strip: only what the bigger one has to go lower than `low` for. flat, big: {flat, drop}: for end mills with round corners, this one or the one before it */
export function afterBall(passes, drop, R, B, low, flat = 0, big = { flat: 0, drop }, strip = false) {
  const r0 = R - flat, b0 = B - big.flat, out = [], more = Math.max(0.6 * r0, 0.01), fine = Math.min(0.03, Math.max(0.004, r0 / 2));
  const left = ([x, y, z]) => {
    const { nx, ny, nz } = drop(x, y, R), l = hypot(nx, ny), k = b0 - r0 + (l > 1e-4 ? (big.flat - flat) / l : 0), tip = z + r0 + (b0 - r0) * nz - b0, [X, Y] = [x + k * nx, y + k * ny];
    if (tip < low - 0.001) return true;
    if (strip) return false;
    if (!tipOver(big.drop, X, Y, B, tip + 6e-4)) return false;
    // (so much higher on a steep side is hardly any further off it)
    return hypot3(b0 * nx, b0 * ny, big.drop(X, Y, B).z - tip + b0 * nz) - b0 > 6e-4;
  };
  for (const p of passes) {
    const pts = [p.pts[0]], at = [0];
    for (let i = 1; i < p.pts.length; i++) {
      const [a, b] = [p.pts[i - 1], p.pts[i]], l = hypot3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.ceil(l / fine));
      for (let k = 1; k <= n; k++) { pts.push(k < n ? [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * k / n) : b); at.push(at[at.length - 1] + l / n); }
    }
    const yes = pts.map(left);
    if (yes.every(Boolean)) { out.push(p); continue; }
    if (!yes.some(Boolean)) continue;
    // a little further on both sides, over the seam of a closed one too
    const keep = yes.slice(), long = at[at.length - 1], N = pts.length;
    for (const dir of [1, -1]) for (let i = dir > 0 ? 0 : N - 1, d = Infinity, n = 0; n < (p.closed ? 2 : 1) * N; n++, i = (i + dir + N) % N) {
      if (yes[i]) d = 0; else { const j = (i - dir + N) % N; d += Math.abs(i - j) === 1 ? Math.abs(at[i] - at[j]) : 0; if (d <= more) keep[i] = true; }
    }
    if (long < 1e-6 || keep.every(Boolean)) { out.push(p); continue; }
    const from = p.closed ? keep.findIndex((k) => !k) : 0;
    let now = null;
    for (let i = 0; i < N; i++) {
      const j = (from + i) % N;
      if (p.closed && j === N - 1 && from) continue;       // (its last point is its first)
      if (!keep[j]) { now = null; continue; }
      if (!now) out.push(now = { ...p, pts: [], closed: false });
      now.pts.push(pts[j]);
    }
  }
  return out.filter((q) => q.pts.length > 1).map((q) => ({ ...q, after: true, pts: tidy(q.pts, 1.5e-4) }));
}

/** the good stretches of a way */
function pieces(way, closed) {
  if (way.every((p) => p.good)) return way.length > 1 ? [{ pts: way.map((p) => [p.x, p.y, p.z]), closed }] : [];
  const N = way.length, from = closed ? way.findIndex((p) => !p.good) : 0, out = [];
  let now = null;
  for (let i = 0; i < N; i++) { const p = way[(from + i) % N]; if (!p.good) { now = null; continue; } if (!now) out.push(now = { pts: [], closed: false }); now.pts.push([p.x, p.y, p.z]); }
  return out.filter((q) => q.pts.length > 1);
}
/** more points where the straight way between two would leave the part's shape */
function fit(pts, lay, R = 1) {
  const most = Math.min(0.05, 0.8 * R);         // (a small ball gets over an edge between two points further apart)
  // and one can stand between two points whose middle is free
  const stands = (a, b) => R < 0.0624 && [0.25, 0.75].some((k) => { const z = a[2] + (b[2] - a[2]) * k; return lay(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, z) > z + 1.5e-4; });
  const out = [pts[0]];
  const go = (a, b, deep) => {
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], l = hypot(b[0] - a[0], b[1] - a[1]), z = (a[2] + b[2]) / 2, t = lay(m[0], m[1], z);
    if (deep < 12 && l > 4e-4 && (l > most || t > z + 1.5e-4 || t < z - 4e-4 || stands(a, b))) { m.push(t); go(a, m, deep + 1); go(m, b, deep + 1); } else out.push(b);
  };
  for (let i = 1; i < pts.length; i++) go(pts[i - 1], pts[i], 0);
  return out;
}
const near = (p, a, b) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l)) : 0;
  return hypot3(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1], p[2] - a[2] - t * d[2]);
};
/** without the points that say nothing new */
export function tidy(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length), todo = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop();
    let [far, at] = [tol, -1];
    for (let i = a + 1; i < b; i++) { const d = near(pts[i], pts[a], pts[b]); if (d > far) { far = d; at = i; } }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return pts.filter((_p, i) => keep[i]);
}

/** straight lines over faces of any shape, along X or Y, whichever has less falling off to its side; what is steep there across too */
function lines(faces, drop, R, low, region, cusp) {
  const mine = new Set(faces.map((f) => f.index)), steep = 0.77;          // of a direction's sideways part: 50 degrees
  let [sideX, sideY] = [0, 0];
  for (const f of faces) sample(f, region.cell, (_x, _y, _z, nx, ny, nz, a) => { if (nz < -0.02) return; if (Math.abs(ny) > steep) sideX += a; if (Math.abs(nx) > steep) sideY += a; });
  const pts = faces.flatMap((f) => f.pts), box = [0, 1].map((k) => [leastOf(pts.map((p) => p[k])) - R, mostOf(pts.map((p) => p[k])) + R]);
  const way = box.map(([a, b]) => b - a), main = Math.abs(sideX - sideY) < 0.02 * region.area ? (way[0] >= way[1] ? 0 : 1) : sideX < sideY ? 0 : 1, out = [];
  const most = 0.93 * cusp, wide = Math.min(1.1 * R, Math.sqrt(8 * R * most)), fine = Math.min(0.02, R / 6);
  for (const dir of (main ? sideY : sideX) > 1e-4 ? [main, 1 - main] : [main]) {
    const [a0, a1] = box[dir], [b0, b1] = box[1 - dir], m = Math.ceil((a1 - a0) / fine), lies = (d) => mine.has(d.face) && !(d.on < ROLLS), mine1 = (d) => lies(d) && d.z > low - 0.002 && (dir === main ? Math.abs(dir ? d.nx : d.ny) <= steep + 0.04 : Math.abs(dir ? d.nx : d.ny) > steep - 0.04);
    // as far from one line to the next as the ridge between them allows, wherever the two are over the faces: on a level place further than on one that falls off to the side, in a hollow further than over a round
    const rough = Math.max(1, Math.ceil((a1 - a0) / Math.max(0.04, 2 * fine))), across = (b) => Array.from({ length: rough + 1 }, (_v, i) => { const a = a0 + (a1 - a0) * i / rough, d = dir ? drop(b, a, R) : drop(a, b, R); return mine1(d) ? { z: d.z, at: Math.atan2(dir ? d.nx : d.ny, Math.max(0.02, d.nz)) } : null; });
    /** the highest ridge between two lines so far apart */
    const ridge = (p, q, s) => { let h = 0; for (let i = 0; i <= rough; i++) if (p[i] && q[i]) { const l = hypot(s, q[i].z - p[i].z), turn = q[i].at - p[i].at; if (Math.abs(turn) < 0.6) h = Math.max(h, l * Math.max(0, l - R * turn) / 8 / R); } return h; };
    const heights = [b0];
    for (let was = across(b0), s = wide; heights[heights.length - 1] < b1 - 1e-9 && heights.length < 20000;) {
      const b = heights[heights.length - 1];
      let next = null;
      s = Math.min(wide, 1.3 * s);
      for (let k = 0; k < 7; k++) { next = across(b + s); const h = ridge(was, next, s); if (h <= most || s < 0.301 * wide) break; s = Math.max(0.3 * wide, s * Math.min(0.96, 0.99 * Math.sqrt(most / h))); }
      heights.push(b + s);
      was = next;
    }
    for (const b of heights) {
      let run = null, gap = 0;
      const end = () => { if (run) { run.pts.length -= gap; if (run.pts.length > 2) out.push(run); } run = null; gap = 0; };
      for (let i = 0; i <= m; i++) {
        const look = (a) => { const [x, y] = dir ? [b, a] : [a, b], d = drop(x, y, R), side = Math.abs(dir ? d.nx : d.ny); return { x, y, d, good: lies(d) && d.z > low - 0.002 && (dir === main ? side <= steep + 0.04 : side > steep - 0.04) }; };
        const a = a0 + (a1 - a0) * i / m, { x, y, d, good } = look(a);
        if (i && !!run !== good && !gap) {
          let [p, q, end] = good ? [a, a - (a1 - a0) / m, null] : [a - (a1 - a0) / m, a, null];
          for (let k = 0; k < 8; k++) { const h = look((p + q) / 2); if (h.good) { p = (p + q) / 2; end = h; } else q = (p + q) / 2; }
          if (end && good) run = { pts: [[end.x, end.y, end.d.z]], closed: false, level: out.length, lines: true };
          else if (end) run.pts.push([end.x, end.y, end.d.z]);
        }
        if (!good) { if (run && d.z > low && (gap += 1) < 4) run.pts.push([x, y, d.z]); else end(); continue; }
        run ||= { pts: [], closed: false, level: out.length, lines: true };
        gap = 0;
        run.pts.push([x, y, d.z]);
      }
      end();
    }
  }
  return out;
}

// ---------------------------------------------------------------- the metal
/** a cut that takes off only what it takes off all over a cell: what stands between two of them is not lost */
const lessBy = (cell) => (c) => ({ ...c, d: c.d && Math.max(0.01, c.d - 1.5 * cell), tool: c.tool && { ...c.tool, diameter: Math.max(0.2 * cell, c.tool.diameter - 1.5 * cell) } });
/** a map of heights over a box: the part, and the metal as it is when these cuts are made; most: the most that can
 *  stand there anywhere in a cell, for a small ball to come down on (a sliver between two passes is thinner than a cell) */
export function metalMap(v, box, stock, top, cuts, shelf = null) {
  const cell = Math.max(0.006, Math.max(box.x1 - box.x0, box.y1 - box.y0) / 450), nx = Math.ceil((box.x1 - box.x0) / cell), ny = Math.ceil((box.y1 - box.y0) / cell);
  // (kept by its places: the part is the same one)
  const id = `${box.x0} ${box.y0} ${nx} ${ny} ${cell}`, g = { X0: box.x0, Y0: box.y0, cx: cell, cy: cell, nx, ny, cell, shelf, id }, metal = new Float32Array(nx * ny).fill(-Infinity);
  spend(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [x, y] = [g.X0 + (i + 0.5) * cell, g.Y0 + (j + 0.5) * cell]; if (x > stock.x0 && x < stock.x1 && y > stock.y0 && y < stock.y1) metal[j * nx + i] = top; }
  const { tri } = v, part = from(shelf, `part ${id}`, () => { const part = new Float32Array(nx * ny).fill(-Infinity); for (let t = 0; t < tri.length; t += 9) {
    const [ax, ay, az, bx, by, bz, px, py, pz] = tri.subarray(t, t + 9), d = (bx - ax) * (py - ay) - (px - ax) * (by - ay);
    if (Math.abs(d) < 1e-14) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, px) - g.X0) / cell - 0.5)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, px) - g.X0) / cell)), j0 = Math.max(0, Math.floor((Math.min(ay, by, py) - g.Y0) / cell - 0.5)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by, py) - g.Y0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = g.X0 + (i + 0.5) * cell, y = g.Y0 + (j + 0.5) * cell, u = ((x - ax) * (py - ay) - (px - ax) * (y - ay)) / d, w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
      if (u >= -1e-9 && w >= -1e-9 && u + w <= 1 + 1e-9) { const z = az + u * (bz - az) + w * (pz - az), c = j * nx + i; if (z > part[c]) part[c] = z; }
    }
  } return part; }, nx * ny);
  const most = metal.slice();
  stampCuts(metal, g, cuts, top, shelf);
  stampCuts(most, g, cuts.map(lessBy(cell)), top, shelf);
  return { ...g, metal, part, stock, most };
}
/** the highest of a map under a disc */
function highest(g, map, x, y, r) {
  let h = -Infinity;
  const j0 = Math.max(0, Math.ceil((y - r - g.Y0) / g.cell - 0.5)), j1 = Math.min(g.ny - 1, Math.floor((y + r - g.Y0) / g.cell - 0.5));
  for (let j = j0; j <= j1; j++) {
    const dy = g.Y0 + (j + 0.5) * g.cell - y, half = Math.sqrt(Math.max(0, r * r - dy * dy));
    const i0 = Math.max(0, Math.ceil((x - half - g.X0) / g.cell - 0.5)), i1 = Math.min(g.nx - 1, Math.floor((x + half - g.X0) / g.cell - 0.5));
    for (let c = j * g.nx + i0; c <= j * g.nx + i1; c++) if (map[c] > h) h = map[c];
  }
  return h;
}
/** how low a ball may come down quickly at a place: free(x, y, z) -> the height that everything near it, its side included, stays under; z where that is lower.
 *  The part is asked itself, a good cell further off than the ball is wide; of the map only what isn't the part */
function gauge(g, drop, R) {
  const wide = R + 1.5 * g.cell, far = wide + 0.002;
  return (x, y, z) => {
    let h = Math.max(z, tipFrom(drop, x, y, far, z + R - far) + far - R);
    const j0 = Math.max(0, Math.ceil((y - wide - g.Y0) / g.cell - 0.5)), j1 = Math.min(g.ny - 1, Math.floor((y + wide - g.Y0) / g.cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const dy = g.Y0 + (j + 0.5) * g.cell - y, half = Math.sqrt(Math.max(0, wide * wide - dy * dy));
      const i0 = Math.max(0, Math.ceil((x - half - g.X0) / g.cell - 0.5)), i1 = Math.min(g.nx - 1, Math.floor((x + half - g.X0) / g.cell - 0.5));
      for (let c = j * g.nx + i0; c <= j * g.nx + i1; c++) if (g.metal[c] > h && g.metal[c] > g.part[c] + 0.004) h = g.metal[c];
    }
    return h;
  };
}
/** a map with a ball of radius r rolled over it: everything r thicker */
function thicker(g, map, r) {
  const n = Math.ceil(r / g.cell), out = new Float32Array(map.length), ring = [];
  for (let c = 0; c < out.length; c++) out[c] = map[c] + r;
  for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) { const d = hypot(a, b) * g.cell; if ((a || b) && d < r + g.cell / 2) ring.push([a, b, Math.sqrt(Math.max(0, r * r - d * d))]); }
  let looks = g.nx * g.ny;
  const D = Int32Array.from(ring, ([a, b]) => b * g.nx + a), H = Float64Array.from(ring, (q) => q[2]), K = ring.length;
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const z = map[j * g.nx + i];
    if (z === -Infinity) continue;
    // inside an even place its neighbours do nothing
    if (i && j && i < g.nx - 1 && j < g.ny - 1 && Math.abs(map[j * g.nx + i - 1] - z) + Math.abs(map[j * g.nx + i + 1] - z) + Math.abs(map[(j - 1) * g.nx + i] - z) + Math.abs(map[(j + 1) * g.nx + i] - z) < 1e-6) continue;
    looks += K;
    if (i >= n && j >= n && i < g.nx - n && j < g.ny - n) { for (let k = 0, o = j * g.nx + i; k < K; k++) { const c = o + D[k], t = z + H[k]; if (t > out[c]) out[c] = t; } continue; }
    for (const [a, b, h] of ring) { const [p, q] = [i + a, j + b]; if (p >= 0 && q >= 0 && p < g.nx && q < g.ny) { const c = q * g.nx + p; if (z + h > out[c]) out[c] = z + h; } }
  }
  spend(looks);
  return out;
}
let columns = new Int32Array(0);          // for distances(), used again and again: a part with many teeth asks a thousand times
/** how far each cell is from the nearest marked one: exactly, as the squares of these are whole numbers. upTo: what is further may come out as Infinity */
export function distances(mark, nx, ny, cell, upTo = Infinity) {
  const N = nx * ny, FAR = 1 << 29, out = new Float32Array(N);
  // only where any of them can be near
  let [i0, i1, j0, j1] = [nx, -1, -1, -1];
  for (let j = 0, o = 0; j < ny; j++, o += nx) {
    let a = o;
    const e = o + nx;
    while (a < e && !mark[a]) a += 1;
    if (a === e) continue;
    let b = e - 1;
    while (!mark[b]) b -= 1;
    if (j0 < 0) j0 = j;
    j1 = j;
    if (a - o < i0) i0 = a - o;
    if (b - o > i1) i1 = b - o;
  }
  out.fill(Infinity);
  if (i1 < 0) { spend(N / 8); return out; }
  if (upTo < Infinity) { const r = Math.ceil(upTo / cell) + 1; i0 = Math.max(0, i0 - r); i1 = Math.min(nx - 1, i1 + r); j0 = Math.max(0, j0 - r); j1 = Math.min(ny - 1, j1 + r); } else { i0 = 0; i1 = nx - 1; j0 = 0; j1 = ny - 1; }
  const w = i1 - i0 + 1, h = j1 - j0 + 1, M = w * h, up = columns.length >= M ? columns : new Int32Array(M);
  if (up !== columns && M <= 4e6) columns = up;
  spend(N / 8 + 2 * M);
  // up or down its own column first, row by row
  for (let i = 0, o = j0 * nx + i0; i < w; i++) up[i] = mark[o + i] ? 0 : FAR;
  for (let j = 1, c = w; j < h; j++) for (let i = 0, o = (j0 + j) * nx + i0; i < w; i++, c++) up[c] = mark[o + i] ? 0 : up[c - w] + 1;
  for (let c = M - w - 1; c >= 0; c--) { const d = up[c + w] + 1; if (d < up[c]) up[c] = d; }
  // then along each row: which column's is the nearest from where on. What is marked parts a row: nothing beyond that is any nearer
  const f = new Float64Array(w), v = new Int32Array(w), z = new Float64Array(w + 1);
  for (let j = 0; j < h; j++) {
    const o = j * w, to = (j0 + j) * nx + i0;
    let k = -1, from = 0;                    // (from: the first one of this stretch)
    for (let q = 0; q < w; q++) {
      const d = up[o + q];
      if (d >= FAR) continue;                // (a column has one or it has none, all along)
      if (!d && from === q) { out[to + q] = 0; f[q] = q * q; k = 0; v[0] = q; z[0] = -Infinity; from = q + 1; continue; }
      const fq = d * d + q * q;
      f[q] = fq;
      let s = -Infinity;
      while (k >= 0) { s = (fq - f[v[k]]) / (2 * (q - v[k])); if (s > z[k]) break; k -= 1; s = -Infinity; }
      k += 1; v[k] = q; z[k] = s;
      if (d) continue;
      z[k + 1] = Infinity;
      for (let x = from, i = 0; x <= q; x++) { while (z[i + 1] < x) i += 1; const p = v[i], a = x - p; out[to + x] = Math.sqrt(a * a + f[p] - p * p) * cell; }
      k = 0; v[0] = q; z[0] = -Infinity; from = q + 1;
    }
    z[k + 1] = Infinity;
    for (let x = from, i = 0; x < w; x++) { while (z[i + 1] < x) i += 1; const p = v[i], a = x - p; out[to + x] = Math.sqrt(a * a + f[p] - p * p) * cell; }
  }
  return out;
}
/** curves along which a map has one height, the higher side on the left: [{pts: [[x, y]], closed}] */
export function curvesAt(g, map, h) {
  const { nx, ny } = g, next = new Map(), into = new Set();
  spend(2 * nx * ny);
  const val = (i, j) => { const w = map[j * nx + i]; return w === Infinity ? 1e6 : w === -Infinity ? -1e6 : w; };
  const point = (e) => {                    // e: an edge between two cells: [i, j, 0 along x | 1 along y]
    const i = Math.floor(e / 2) % nx, j = Math.floor(e / 2 / nx), [a, b] = [val(i, j), e % 2 ? val(i, j + 1) : val(i + 1, j)], t = Math.max(0, Math.min(1, (h - a) / (b - a)));
    return [g.X0 + (i + 0.5 + (e % 2 ? 0 : t)) * g.cell, g.Y0 + (j + 0.5 + (e % 2 ? t : 0)) * g.cell];
  };
  const add = (a, b) => { next.set(a, b); into.add(b); };
  for (let j = 0; j < ny - 1; j++) for (let i = 0, c = j * nx; i < nx - 1; i++, c++) {
    const s = (map[c] >= h) | ((map[c + 1] >= h) << 1) | ((map[c + nx + 1] >= h) << 2) | ((map[c + nx] >= h) << 3);
    if (!s || s === 15) continue;
    const [S, E, N, O] = [2 * (j * nx + i), 2 * (j * nx + i + 1) + 1, 2 * ((j + 1) * nx + i), 2 * (j * nx + i) + 1];
    // from where the high side begins to where it ends, it on the left
    const turns = { 1: [[S, O]], 2: [[E, S]], 3: [[E, O]], 4: [[N, E]], 5: [[S, E], [N, O]], 6: [[N, S]], 7: [[N, O]], 8: [[O, N]], 9: [[S, N]], 10: [[O, S], [E, N]], 11: [[E, N]], 12: [[O, E]], 13: [[S, E]], 14: [[O, S]] }[s];
    for (const [a, b] of turns) add(a, b);
  }
  const out = [];
  const walk = (e) => { const pts = []; let k = e; for (;;) { pts.push(point(k)); const n = next.get(k); if (n === undefined) return { pts, closed: false }; next.delete(k); k = n; if (k === e) { pts.push(pts[0]); return { pts, closed: true }; } } };
  for (const e of [...next.keys()]) if (!into.has(e)) out.push(walk(e));
  for (const e of [...next.keys()]) if (next.has(e)) out.push(walk(e));
  return out.filter((c) => c.pts.length > 2);
}

// ---------------------------------------------------------------- the paths
const length = (pts) => { let n = 0; for (let i = 1; i < pts.length; i++) n += hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return n; };

/** along points; those at one height that lie on a circle as one arc */
function draw(go, pts, f) {
  for (let i = 0; i < pts.length - 1;) {
    let best = null;
    for (let j = i + 3; j < pts.length && pts[j][2] === pts[i][2]; j++) {
      const c = arcOver(pts, i, j);
      if (!c) break;
      best = { c, j };
    }
    if (best && pts.slice(i, best.j + 1).every((p) => p[2] === pts[i][2])) { go.along(best.c, f); i = best.j; go.pos = pts[i].slice(0, 2); continue; }
    i += 1;
    if (hypot(pts[i][0] - go.pos[0], pts[i][1] - go.pos[1]) > 1e-9 || Math.abs(pts[i][2] - go.z) > 1e-9) go.line(pts[i][0], pts[i][1], f, pts[i][2]);
  }
}
function arcOver(pts, i, j) {
  const [a, m, b] = [pts[i], pts[Math.round((i + j) / 2)], pts[j]], d = 2 * ((m[0] - a[0]) * (b[1] - a[1]) - (m[1] - a[1]) * (b[0] - a[0]));
  if (Math.abs(d) < 1e-9) return null;
  const [p, q] = [(m[0] - a[0]) ** 2 + (m[1] - a[1]) ** 2, (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2];
  const [x, y] = [a[0] + (p * (b[1] - a[1]) - q * (m[1] - a[1])) / d, a[1] + (q * (m[0] - a[0]) - p * (b[0] - a[0])) / d], r = hypot(a[0] - x, a[1] - y);
  if (r > 12 || r < 0.004) return null;
  let sw = 0;
  for (let k = i; k <= j; k++) {
    if (Math.abs(hypot(pts[k][0] - x, pts[k][1] - y) - r) > 2e-4) return null;
    if (k === i) continue;
    const c = Math.atan2(pts[k][1] - y, pts[k][0] - x) - Math.atan2(pts[k - 1][1] - y, pts[k - 1][0] - x), w = c > Math.PI ? c - TAU : c < -Math.PI ? c + TAU : c;
    // the way between two points must not be far off the circle either
    if (Math.abs(w) > 0.6 || (sw && w * sw < 0) || r * (1 - Math.cos(w / 2)) > 4e-4) return null;
    sw += w;
  }
  return Math.abs(sw) < 6 && Math.abs(sw) > 0.03 ? { cx: x, cy: y, r, a0: Math.atan2(a[1] - y, a[0] - x), sw } : null;
}
/** down from the pen's height to z over the start of a way, to and fro; then the pen is back at its start. false: no room */
function rampOn(go, pts, z, slope, room) {
  const drop = go.z - z;                    // (the way itself may rise and fall)
  if (drop < 1e-6) return true;
  const way = [pts[0]];
  let long = 0;
  for (let i = 1; i < pts.length && long < drop / slope / 2 && long < 1.5; i++) {
    const [a, b] = [pts[i - 1], pts[i]], l = hypot(b[0] - a[0], b[1] - a[1]), left = Math.min(1.5, drop / slope / 2) - long;
    way.push(l > left ? [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * left / l) : b);
    long += Math.min(l, left);
  }
  if (long < room) return false;
  const times = Math.max(1, Math.ceil(drop / slope / 2 / long - 1e-6)), all = 2 * times * long;
  let gone = 0;
  for (let k = 0; k < 2 * times; k++) {
    const w = k % 2 ? [...way].reverse() : way;
    for (let i = 1; i < w.length; i++) { gone += hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1]); go.line(w[i][0], w[i][1], 'ramp', w[i][2] + drop * Math.max(0, 1 - gone / all)); }
  }
  if (Math.abs(go.z - z) > 1e-9) go.down(z);
  return true;
}

/**
 * The passes as moves; the map m's metal goes down with them.
 * o: {R, deep: the most metal over the ball at once, edge: the most beside it, where its edges are known to be short (else Infinity), clear, ramp, drop, ok(x, y): nothing else in the way, low,
 *     flat: how far from its axis it is flat, an end mill with round corners (drop: its drop.ring()),
 *     cusp: the ridge between two passes: they are then said in few long pieces (part_short.js),
 *     feed, rapid: inches a minute, to weigh a way along the part against one up and down again}
 */
export function surfacePath(passes, m, o) {
  const moves = [], go = pen(moves), { R, flat = 0 } = o, r0 = R - flat, looked = new Set();
  const touches = (x, y, z) => tipOver(o.drop, x, y, R - 7e-4, z + 8e-4 + 7e-4);
  /** a way over the part with fewer points: beside a steep side a step up is hardly any way off it, and there they all stay */
  const lean = (pts) => {
    const few = tidy(pts, 1e-3);
    for (let i = 1; i < few.length; i++) {
      const [a, b] = [few[i - 1], few[i]], n = Math.max(1, Math.ceil(hypot3(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.01));
      for (let k = i > 1 ? 1 : 0; k <= n; k++) if (touches(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, a[2] + (b[2] - a[2]) * k / n)) return pts;
    }
    return few;
  };
  /** along a way over the part, the pen at its start: in as few pieces as the part under it allows, else point by point */
  const along = (pts, band) => {
    if (o.cusp && pts.length > 2) {
      const n = moves.length, was = [go.pos, go.z];
      let free = true;
      // (the same way over the same part: only what stands there may be another the next time)
      const made = () => alone(o.drop, () => piecesOf(pts, { drop: o.drop, R, low: o.low, ...band }));
      for (const p of m.shelf ? m.shelf.get(`pieces ${R} ${flat} ${o.low} ${band.deep} ${band.hair} ${band.high} ${band.side} ${new Sum().points(pts)}`, made, 12 * pts.length) : made()) {
        const k = moves.length, a = [...go.pos, go.z];
        if (p.r) go.along(p, 'cut', p.z); else go.line(p.x, p.y, 'cut', p.z);
        if (p.sure) for (let i = k; i < moves.length; i++) looked.add(moves[i]);
        // (a hair to the side may be a hair into what is kept off a clamp)
        follow([{ g: 0, x: a[0], y: a[1], z: a[2] }, ...moves.slice(k)], (q) => { if (free && q.g && (!o.ok(q.x, q.y) || (!p.sure && touches(q.x, q.y, q.z)))) free = false; }, 0.01);
      }
      if (free) return;
      for (const m of moves.splice(n)) looked.delete(m);
      [go.pos, go.z] = was;
    }
    draw(go, pts, 'cut');
  };
  const cut = (from) => {
    const c = { kind: 'surface', tool: { diameter: 2 * R, ...(flat ? { profile: { shape: 'bull', corner_radius: r0 } } : {}) }, at: [{ path: moves.slice(from.n), start: from }] };
    stampCuts(m.metal, m, [c], Infinity);
    stampCuts(m.most, m, [lessBy(m.cell)(c)], Infinity);
    was(from);
  };
  const mark = () => ({ n: moves.length, x: go.pos && go.pos[0], y: go.pos && go.pos[1], z: go.z });
  const over = (p, r = R) => highest(m, m.metal, p[0], p[1], r);
  // beside it may stand what lies between two cells of the map: from there on it goes at feed
  const beside = R + 2 * m.cell, small = R < 10 * m.cell;
  // passes over each other follow each other: columns from the top down
  const left = [...passes], columns = [];
  while (left.length) {
    const col = [left.shift()];
    for (;;) {
      const a = col[col.length - 1], reach = Math.max(0.12, R), x = a.pts.map((p) => p[0]), y = a.pts.map((p) => p[1]), [x0, x1, y0, y1] = [leastOf(x) - reach, mostOf(x) + reach, leastOf(y) - reach, mostOf(y) + reach];
      let best = null;
      left.forEach((q, i) => {
        if (!!q.lines !== !!a.lines || (!a.lines && !(q.level > a.level && q.level <= a.level + (q.after ? 4 : 1)))) return;
        const d = leastOf([q.pts[0], q.pts[q.pts.length - 1], q.pts[q.pts.length >> 1]].map((p) => { let n = Infinity; if (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1) return n; for (let k = 1; k < a.pts.length; k++) n = Math.min(n, near(p, a.pts[k - 1], a.pts[k])); return n; }));
        if (d < reach && (!best || (!a.lines && q.level < best.level) || (q.level === best.level || a.lines) && d < best.d - 1e-4)) best = { i, d, level: q.level };
        if (a.lines && best && best.d < 0.06) return;
      });
      if (!best) break;
      col.push(...left.splice(best.i, 1));
      col[col.length - 1].next = best.d;
    }
    columns.push(col);
  }
  /** how low the ball itself gets there before it touches metal that is still to be cut: over the part's own places only what stands on them */
  const rests = (p, z, r = R) => {
    let h = z;
    const j0 = Math.max(0, Math.ceil((p[1] - r - m.Y0) / m.cell - 0.5)), j1 = Math.min(m.ny - 1, Math.floor((p[1] + r - m.Y0) / m.cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const dy = m.Y0 + (j + 0.5) * m.cell - p[1], half = Math.sqrt(Math.max(0, r * r - dy * dy)), i0 = Math.max(0, Math.ceil((p[0] - half - m.X0) / m.cell - 0.5)), i1 = Math.min(m.nx - 1, Math.floor((p[0] + half - m.X0) / m.cell - 0.5));
      for (let i = i0; i <= i1; i++) { const c = j * m.nx + i, w = m.metal[c]; if (w <= h || w <= m.part[c] + 0.004) continue; const dx = m.X0 + (i + 0.5) * m.cell - p[0], d = Math.max(0, Math.sqrt(dx * dx + dy * dy) - flat), t = w - r0 + Math.sqrt(Math.max(0, r0 * r0 - d * d)); if (t > h) h = t; }
    }
    return h;
  };
  // where it has been: over such a place nothing stands any more, down to where it was
  const been = new Map(), BIN = Math.max(0.1, R), binOf = (x, y) => Math.floor(x / BIN) * 65537 + Math.floor(y / BIN);
  const was = (from) => {
    for (const q of moves.slice(from.n)) { if (q.g && q.x !== undefined && q.z !== undefined && q.z < o.clear - 0.01) { const k = binOf(q.x, q.y); if (!been.has(k)) been.set(k, []); been.get(k).push([q.x, q.y, q.z]); } }
  };
  /** the ways to p from places it has been to, the shortest first */
  const again = (p) => {
    const near1 = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of been.get(binOf(p[0] + a * BIN, p[1] + b * BIN)) || []) { const d = hypot3(q[0] - p[0], q[1] - p[1], q[2] - p[2]) + 0.5 * Math.max(0, q[2] - p[2]); if (d < 0.25) near1.push([d, q]); }
    return near1.sort((a, b) => a[0] - b[0]);
  };
  /** straight over the part's own shape from a to p, with hardly any metal in the way. Or null */
  const wayTo = (a, p, most) => {
    // (no deeper than both ends by more than its radius: beside the part's outside it went down all of that, as far as it may go, and up again.
    //  And a hair of how the part is measured must not send it up a wall that it runs along)
    const low = Math.max(o.low, Math.min(a[2], p[2]) - R), way = fit([a, p], (x, y, z) => { const t = tipFrom(o.drop, x, y, R, low); return t > z + 2e-5 && !tipOver(o.drop, x, y, R - HAIR, z + HAIR) ? z : t; }, r0);
    let long = 0, high = -Infinity;
    way.forEach((q, i) => { if (i) long += hypot3(q[0] - way[i - 1][0], q[1] - way[i - 1][1], q[2] - way[i - 1][2]); high = Math.max(high, q[2]); });
    // (over a rib too, where that is no longer than going up and coming down again takes)
    if (long > most && high > Math.max(a[2], p[2]) + 0.02) return null;
    if (way.some((q) => over(q, 0.6 * R) - q[2] > 1.16 * o.deep || !o.ok(q[0], q[1]))) return null;
    // (down the outside of the part two points can be a hair apart and far over each other)
    for (let i = 1; i < way.length; i++) {
      const [u, v] = [way[i - 1], way[i]], n = Math.max(1, Math.ceil(hypot3(v[0] - u[0], v[1] - u[1], v[2] - u[2]) / 0.01));
      for (let k = 1; k < n; k++) if (touches(u[0] + (v[0] - u[0]) * k / n, u[1] + (v[1] - u[1]) * k / n, u[2] + (v[2] - u[2]) * k / n)) return null;
    }
    return Object.assign(way, { long });
  };
  const quick = o.rapid || 200, slow = o.feed || 20, most1 = (a) => (o.feed ? Math.max(0.1, 0.8 * R, Math.min(1.5, slow * (2 * (o.clear - a) / quick + 0.02))) : Math.max(0.1, 0.8 * R));
  /** how low it may come down quickly at a place: nothing of the part near its side, no metal under it or beside it */
  const free = gauge(m, o.drop, R);
  /** beside a wall it would have to go down all of it at feed: a place near p where it comes down quickly, and the way from there. Or null */
  const beside1 = (p, z, top) => {
    const all = 1.4 * (top + 0.02 - z) + 0.02;
    let found = null, n = 0;
    for (const [d, q] of again(p)) {
      if (d > 0.7 * all || (n += 1) > 6) break;
      const way = wayTo(q, p, 0.25);
      if (way) { found = { x: q[0], y: q[1], low: q[2], at: q[2], way, time: way.long }; break; }
    }
    let best = null;
    for (const r of [0.5 * R + 2 * m.cell, R + 3 * m.cell, 2 * R + 3 * m.cell]) {
      if (found && found.time < r) break;
      for (let k = 0; k < 12; k++) {
        const x = p[0] + r * Math.cos(k * TAU / 12), y = p[1] + r * Math.sin(k * TAU / 12);
        if (!o.ok(x, y)) continue;
        const low = free(x, y, z), time = (low - z) + r;
        if (time < 0.7 * all && (!best || time < best.time - 1e-9)) best = { x, y, low, time };
      }
      if (best && best.low < z + 0.01) break;
    }
    if (!best || (found && found.time <= best.time)) return found;
    const { x, y, low } = best, at = tipFrom(o.drop, x, y, R, Math.max(z, o.low)), way = wayTo([x, y, at], p, 0.25);
    return way && low + 0.02 < o.clear ? { x, y, low: Math.max(low, at), at, way } : found;
  };
  const enter = (pts, z) => {
    const p = pts[0], top = Math.max(over(p, beside), small ? highest(m, m.most, p[0], p[1], R + m.cell) : z, z), low = Math.max(over(p), z), s = m.stock;
    if (go.pos) go.up(o.clear);
    // a small ball that begins at the block's edge comes in from the air beside it
    const out = small && s ? [[-1, 0, p[0] - s.x0], [1, 0, s.x1 - p[0]], [0, -1, p[1] - s.y0], [0, 1, s.y1 - p[1]]].find((e) => e[2] < 1e-3) : null;
    const q = out && [p[0] + out[0] * (R + out[2] + 0.01), p[1] + out[1] * (R + out[2] + 0.01)];
    if (q && o.ok(...q) && !tipOver(o.drop, q[0], q[1], R, z)) { go.over(...q); go.up(z + 0.02); go.down(z); go.line(p[0], p[1], 'cut', z); return; }
    const near1 = top > z + 0.03 && top + 0.02 < o.clear + 0.05 ? beside1([p[0], p[1], z], z, top) : null;
    if (near1) {
      go.over(near1.x, near1.y);
      go.up(Math.min(o.clear, near1.low + 0.02));
      go.down(near1.at, small ? 'cut' : 'down');
      draw(go, near1.way, 'cut');
      return;
    }
    go.over(p[0], p[1]);
    go.up(Math.min(o.clear, top + 0.02));
    if (low < top - 0.002 && low + 0.02 < o.clear) go.down(low + 0.02, small ? 'cut' : 'down');        // (at most a sliver there)
  };
  /** down at feed through what is air: to just over the metal */
  const sink = (p, z) => { const air = rests(p, z) + 0.004; if (go.z > air) go.down(air, 'cut'); };
  /** to the start of a step without going up out of the part: over there at a height where hardly any metal is in the way. false: it can't */
  const staysTo = (p) => {
    if (!go.pos) return false;
    const [x, y] = go.pos, l = hypot(p[0] - x, p[1] - y), z = Math.max(go.z, p[2]);
    if (l > most1(z) || z > o.clear - 0.01) return false;
    const n = Math.max(1, Math.ceil(l / Math.min(m.cell, 0.3 * R)));
    for (let i = 1; i <= n; i++) { const q = [x + (p[0] - x) * i / n, y + (p[1] - y) * i / n]; if (over(q, 0.6 * R) - z > 1.16 * o.deep || !o.ok(...q) || tipOver(o.drop, q[0], q[1], R - HAIR, z + HAIR + 2e-5)) return false; }
    if (z > go.z + 1e-9) go.up(z);
    if (l > 1e-6) go.line(p[0], p[1], 'slot', z);
    return true;
  };
  // much metal over it comes off in steps, each only where there still is some
  const steps = (pts, r, step, more, turns) => {
    const most = mostOf(pts.map((p) => over(p, r) - p[2]));
    if (!(most > step * (1 + more))) return;
    for (let k = Math.ceil(most / step - more) - 1; k > 0; k--) {
      const up = pts.map((p) => [p[0], p[1], p[2] + k * step]), yes = up.map((p) => over(p, r) > p[2] + 0.002), runs = [];
      for (let i = 0; i < up.length; i++) {
        if (!yes[i]) continue;
        let j = i;
        while (j + 1 < up.length && yes[j + 1]) j += 1;
        runs.push([Math.max(0, i - 1), j + 2]);
        i = j;
      }
      // (there and back, where it may)
      const far = (p) => (go.pos ? hypot(p[0] - go.pos[0], p[1] - go.pos[1]) : 0);
      if (turns && runs.length && far(up[Math.min(up.length, runs[runs.length - 1][1]) - 1]) < far(up[runs[0][0]])) runs.reverse();
      for (const [a, b] of runs) {
        const run = lean(up.slice(a, b)), from = mark();
        if (run.length < 2) continue;
        if (turns && far(run[run.length - 1]) < far(run[0])) run.reverse();
        if (!staysTo(run[0])) enter(run, run[0][2]);
        // (through the air at feed, and only the metal in a ramp)
        sink(run[0], run[0][2]);
        const under = rests(run[0], run[0][2], 0.6 * R) + 0.004;
        if (go.z > under) go.down(under);
        if (!rampOn(go, run, run[0][2], o.ramp, 0.03)) go.down(run[0][2]);
        draw(go, run, 'slot');
        cut(from);
      }
    }
  };
  const flatOf = (pass) => pass.pts.map((p) => [p[0], p[1], Math.max(p[2], o.low)]);
  for (const col of columns) {
    for (const pass of col) {
    let pts = flatOf(pass);
    const d = (p) => (go.pos ? hypot(p[0] - go.pos[0], p[1] - go.pos[1]) : 0);
    if (pass.closed) {
      // climb milling: the part on the right (o.against: on the left). On from where the one before it ended
      let area = 0;
      for (let i = 1; i < pts.length; i++) area += pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1];
      const k = pts.reduce((n, _p, i) => (d(pts[i]) < d(pts[n]) ? i : n), 0), q = pts[Math.min(k + 1, pts.length - 1)], b = pts[Math.min(k, pts.length - 2)], h = [q[0] - b[0], q[1] - b[1]], n = o.drop((q[0] + b[0]) / 2, (q[1] + b[1]) / 2, R);
      pts = [...pts.slice(k, -1), ...pts.slice(0, k + 1)];
      // (the part's surface looks towards the ball: it is behind that)
      if ((hypot(n.nx, n.ny) > 0.05 ? -n.nx * h[1] + n.ny * h[0] < 0 : area > 0) !== !!o.against) pts.reverse();
    } else if (d(pts[pts.length - 1]) < d(pts[0])) pts.reverse();
    steps(pts, 0.6 * R, o.deep, 0.15, !pass.closed);
    // a thin slice beside it may be higher, but no higher than its edges are long
    if (o.edge < Infinity) steps(pts, R - m.cell, o.edge, 0, !pass.closed);
    if (!pass.closed && d(pts[pts.length - 1]) < d(pts[0])) pts.reverse();
    const from = mark(), s = pts[0], far = go.pos ? hypot(d(s), s[2] - go.z) : Infinity;
    // straight on to the next when it is beside this one, over the part's own shape
    let link = null;
    if (far < most1(go.z)) {
      link = wayTo([...go.pos, go.z], [s[0], s[1], s[2]], Math.max(0.15, o.feed ? most1(go.z) : 0));
    }
    // straight under it already: the little that is left there, down at the feed for that
    if (!link && go.pos && hypot(s[0] - go.pos[0], s[1] - go.pos[1]) < 1e-4 && go.z > s[2] && go.z - s[2] < 1.2 * o.deep) { sink(s, s[2]); if (go.z > s[2] + 1e-9) go.down(s[2]); }
    else if (link) along(link, linkBand);
    else { enter(pts, s[2]); sink(s, s[2]); go.down(s[2]); }
    if (o.cusp && pts.some((p) => p[2] !== pts[0][2])) along(pts, bandOf(r0, o.cusp)); else draw(go, pts, 'cut');
    cut(from);
    }
  }
  if (go.pos) go.up(o.clear);
  // a last look: never into the part, nor into a clamp
  follow(moves, (q) => {
    if (q.z >= o.clear - 1e-6) return;
    if (!o.ok(q.x, q.y)) throw new Error(o.why ? o.why(q.x, q.y) : 'something stands in the cutter\'s way');
    if (q.g && !looked.has(moves[q.line]) && touches(q.x, q.y, q.z)) throw new Error('its path touched the part');
  }, 0.01);
  return moves;
}

/** how long passes take, about: inches of way, those in layers through the metal of a map m (metalMap()) too, and how many pieces they are */
export function longOf(passes, m, R, deep) {
  let long = 0;
  for (const p of passes) for (let i = 1; i < p.pts.length; i++) {
    const [a, b] = [p.pts[i - 1], p.pts[i]], l = hypot3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.ceil(l / 0.03));
    for (let k = 0; k < n; k++) { const s = (k + 0.5) / n, h = highest(m, m.metal, a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, 0.6 * R) - a[2] - (b[2] - a[2]) * s; long += l / n * (1 + Math.max(0, Math.ceil(h / deep - 0.15) - 1)); }
  }
  return { long, pieces: passes.length };
}

/** Is a square of a map beside a region and far under it: what stands there is another cut's, as where a flat end of the part falls off upright to a shaft that comes later. A ball that goes after it makes
 *  a hole as narrow as itself beside that wall, many times its diameter deep. beside(c), r: how far off the region it is looked at */
function farUnder(region, m, R, r) {
  const { nx, ny, cell } = m, span = Math.ceil(r / cell) + 1;
  let lows = null;
  return (c) => {
    if (m.metal[c] - m.part[c] <= 2 * R) return false;
    if (!lows) {
      lows = new Float64Array(nx * ny).fill(Infinity);
      for (const f of region.faces) sample(f, cell, (x, y, z, _nx, _ny, nz) => { const i = Math.floor((x - m.X0) / cell), j = Math.floor((y - m.Y0) / cell); if (nz > -0.02 && i >= 0 && j >= 0 && i < nx && j < ny) lows[j * nx + i] = Math.min(lows[j * nx + i], z); });
    }
    const i = c % nx, j = (c - i) / nx;
    let low = Infinity;
    for (let b = Math.max(0, j - span); b <= Math.min(ny - 1, j + span); b++) for (let a = Math.max(0, i - span); a <= Math.min(nx - 1, i + span); a++) low = Math.min(low, lows[b * nx + a]);
    return low < Infinity && m.part[c] < low - R;
  };
}
/** the squares of a map that a region lies over: 1 */
export function squaresOf(region, m) {
  const { nx, ny, cell } = m, mark = new Uint8Array(nx * ny);
  for (const f of region.faces) sample(f, cell, (x, y, _z, _nx, _ny, nz) => { const i = Math.floor((x - m.X0) / cell), j = Math.floor((y - m.Y0) / cell); if (nz > -0.02 && i >= 0 && j >= 0 && i < nx && j < ny) mark[j * nx + i] = 1; });
  return mark;
}
/** what still stands on and beside a region that the ball can get to, in straight lines: more passes. taken(c): does a later cut take what stands in that square: only then it may be left to it */
export function restOf(region, m, drop, R, low, cusp = CUSP, r0 = R, taken = () => false) {
  const { nx, ny, cell } = m, mark = new Uint8Array(nx * ny), near0 = new Uint8Array(nx * ny);
  for (const f of region.faces) sample(f, Math.max(cell, region.cell), (x, y) => { near0[Math.max(0, Math.min(ny - 1, Math.floor((y - m.Y0) / cell))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((x - m.X0) / cell)))] = 1; });
  const away = distances(near0, nx, ny, cell), step = Math.sqrt(8 * r0 * cusp) * 0.8, under = farUnder(region, m, R, Math.max(R, 0.025));
  let [i0, i1, j0, j1, any] = [nx, 0, ny, 0, 0];
  for (let c = 0; c < mark.length; c++) {
    if (away[c] > Math.max(R, 0.025) || m.part[c] === -Infinity || !(m.metal[c] > m.part[c] + 0.003) || m.part[c] < low) continue;
    const i = c % nx, j = (c - i) / nx;
    // beside a wall either height is right
    let high = -Infinity;
    for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) high = Math.max(high, m.part[b * nx + a]);
    if (m.metal[c] < high + 0.003) continue;
    const [x, y] = [m.X0 + (i + 0.5) * cell, m.Y0 + (j + 0.5) * cell];
    if (tipOver(drop, x, y, R, m.metal[c] - 0.0015) || (under(c) && taken(c))) continue;
    mark[c] = 1; any += 1;
    i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
  }
  if (!any) return [];
  const out = [], n = Math.ceil((j1 - j0 + 1) * cell / step), fine = Math.min(0.02, r0 / 6), reach = distances(mark, nx, ny, cell);
  for (let k = 0; k <= n; k++) {
    const y = m.Y0 + j0 * cell + (j1 - j0 + 1) * cell * k / n, x0 = m.X0 + i0 * cell - fine, x1 = m.X0 + (i1 + 1) * cell + fine, q = Math.ceil((x1 - x0) / fine);
    let run = null;
    for (let i = 0; i <= q; i++) {
      const x = x0 + (x1 - x0) * i / q, c = Math.max(0, Math.min(ny - 1, Math.floor((y - m.Y0) / cell))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((x - m.X0) / cell)));
      const z = reach[c] < fine + cell ? tipFrom(drop, x, y, R, low) : -Infinity;
      if (!(z > low)) { run = null; continue; }
      if (!run) out.push(run = { pts: [], closed: false, level: k, lines: true });
      run.pts.push([x, y, z]);
    }
  }
  return out.filter((r) => r.pts.length > 1).map((r) => ({ ...r, pts: tidy(fit(r.pts, (x, y) => tipFrom(drop, x, y, R, low), r0), 1.5e-4) }));
}

/** what an end mill takes off over the ball's passes first: {mark: its cells, body: the part there, keep: how much may stay, lo, hi, volume}, or null when that is little */
export function bulkOver(passes, m, R, deep) {
  const size = m.metal.length, sum = new Sum(), skin = 0.2 * R + SKIN;
  if (m.shelf) for (const p of passes) sum.points(p.pts);
  // (what the ball will do and how near the part it is may be the same as the last time: only the metal is another)
  const { swept, keep } = from(m.shelf, `swept ${m.id} ${R} ${sum}`, () => {
    const swept = new Float32Array(size).fill(1e6);
    stampCuts(swept, m, [{ kind: 'surface', tool: { diameter: 2 * R }, at: passes.map((p) => ({ path: [p.pts[0], ...p.pts].map((q, i) => ({ g: i ? 1 : 0, x: q[0], y: q[1], z: q[2] })) })) }], Infinity);
    const low = new Float32Array(size);
    for (let c = 0; c < size; c++) low[c] = swept[c] > 1e5 ? -Infinity : swept[c];
    return { swept, keep: thicker(m, low, skin) };
  }, 2 * size), body = from(m.shelf, `body ${m.id}`, () => thicker(m, m.part, SKIN + m.cell), size);
  const mark = new Uint8Array(swept.length);
  let volume = 0, most = 0, [lo, hi] = [Infinity, -Infinity];
  for (let c = 0; c < mark.length; c++) {
    if (swept[c] > 1e5 || !(m.metal[c] > keep[c] + 0.005)) continue;
    mark[c] = 1;
    volume += (m.metal[c] - keep[c]) * m.cell * m.cell;
    most = Math.max(most, m.metal[c] - keep[c]);
    lo = Math.min(lo, Math.max(keep[c], body[c])); hi = Math.max(hi, m.metal[c]);
  }
  return volume > 0.004 && most > deep ? { mark, body, keep, lo, hi, volume } : null;
}

/** how much of the bulk a cutter gets, as an area over some heights */
export function getsOf(bulk, m, D) {
  let got = 0;
  // how open it is at each height is the same for all cutters
  const size = bulk.body.length;
  bulk.open ||= [0.15, 0.5, 0.85].map((t) => { const z = bulk.hi + (bulk.lo - bulk.hi) * t; return { z, open: from(m.shelf, `open ${m.id} ${z}`, () => { const stands = new Uint8Array(size); for (let c = 0; c < size; c++) stands[c] = bulk.body[c] > z ? 1 : 0; return distances(stands, m.nx, m.ny, m.cell); }, size) }; });
  for (const { z, open } of bulk.open) {
    const reach = from(m.shelf, `reach ${m.id} ${z} ${D}`, () => { const fits = new Uint8Array(size); for (let c = 0; c < size; c++) fits[c] = open[c] >= D / 2 ? 1 : 0; return distances(fits, m.nx, m.ny, m.cell, D / 2); }, size);
    for (let c = 0; c < reach.length; c++) if (bulk.mark[c] && m.metal[c] > z && bulk.body[c] <= z && reach[c] <= D / 2) got += 1;
  }
  return got;
}

/**
 * The bulk cleared in steps with an end mill, from the open side in.
 * o: {tool: diameter, step, layer: a full one, stair: how high the steps on the slope may be, clear, ramp, ok(x, y), low, levels: only these heights}
 */
export function bulkPath(bulk, m, o) {
  const R = o.tool / 2, moves = [], go = pen(moves), { nx, ny, cell } = m, lo = Math.max(bulk.lo, o.low);
  const levels = [...(o.levels || [])];
  for (let z = bulk.hi; !o.levels && z > lo + 1e-6;) {
    const to = z - o.layer < lo + 0.2 * o.layer ? lo : z - o.layer, n = Math.ceil((z - to) / o.stair - 1e-6);
    levels.push(to);
    for (let k = 1; k < n; k++) levels.push(z + (to - z) * k / n);
    z = to;
  }
  const size = nx * ny, { body } = bulk;
  // (only the squares where any of it is have to be asked at each height)
  bulk.cells ||= (() => { const l = []; for (let c = 0; c < size; c++) if (bulk.mark[c]) l.push(c); return Int32Array.from(l); })();
  for (const z of levels) {
    let any = false;
    const todo = new Uint8Array(size);
    for (const c of bulk.cells) if (m.metal[c] > z + 0.003 && body[c] <= z) { todo[c] = 1; any = true; }
    spend(bulk.cells.length);
    if (!any) continue;
    const away = from(m.shelf, `away ${m.id} ${z}`, () => {
      const stands = new Uint8Array(size);
      let some = false, high = 0;
      for (let c = 0; c < size; c++) { if (body[c] > z) { stands[c] = 1; some = true; } if (body[c] > body[high]) high = c; }
      if (!some) stands[high] = 1;
      return distances(stands, nx, ny, cell);
    }, size), metal = distances(todo, nx, ny, cell, R);
    const at = (map, x, y) => map[Math.max(0, Math.min(ny - 1, Math.floor((y - m.Y0) / cell))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((x - m.X0) / cell)))];
    let far = 0;
    for (let c = 0; c < away.length; c++) if (metal[c] < R && Number.isFinite(away[c]) && away[c] > far) far = away[c];
    for (let k = Math.max(0, Math.ceil((far - R) / o.step)); k >= 0; k--) {
      const runs = [];
      const h = R + cell / 2 + k * o.step;
      for (const c of from(m.shelf, `curves ${m.id} ${z} ${h}`, () => curvesAt(m, away, h), 0.2 * size)) {
        // only where there is metal to cut, a little longer at both ends
        const pts = tidy(c.pts.map((p) => [p[0], p[1], z]), 0.3 * cell).reduce((l, p) => { const a = l[l.length - 1]; if (a) { const n = Math.ceil(hypot(p[0] - a[0], p[1] - a[1]) / 0.05); for (let i = 1; i < n; i++) l.push([a[0] + (p[0] - a[0]) * i / n, a[1] + (p[1] - a[1]) * i / n, z]); } l.push(p); return l; }, []);
        const on = pts.map((p) => at(metal, p[0], p[1]) < R - 0.3 * cell && o.ok(p[0], p[1]));
        if (on.every(Boolean)) { runs.push({ pts, closed: c.closed }); continue; }
        const N = pts.length, wide = on.map((_v, i) => [-2, -1, 0, 1, 2].some((d) => (c.closed ? on[(i + d + N) % N] : on[i + d]))), first = c.closed ? wide.indexOf(false) : 0;
        if (first < 0) { runs.push({ pts, closed: c.closed }); continue; }
        let now = null;
        for (let i = 0; i < N; i++) { const q = (first + i) % N; if (!wide[q] || !o.ok(pts[q][0], pts[q][1])) { now = null; continue; } if (!now) runs.push(now = { pts: [], closed: false }); now.pts.push(pts[q]); }
      }
      if (o.against) for (const r of runs) r.pts.reverse();
      while (runs.length) {
        const d = (p) => (go.pos ? hypot(p[0] - go.pos[0], p[1] - go.pos[1]) : 0);
        const near0 = runs.map((r, i) => ({ i, d: leastOf((r.closed ? r.pts : [r.pts[0]]).map(d)) })).reduce((a, b) => (b.d < a.d ? b : a));
        const [run] = runs.splice(near0.i, 1);
        let pts = run.pts;
        if (pts.length < 2 || length(pts) < 0.01) continue;
        // the curves have the open side on their left: turned round, the part is on the right for climb milling with M3 - it is already
        if (run.closed) { const s = pts.reduce((n, _p, i) => (d(pts[i]) < d(pts[n]) ? i : n), 0); pts = [...pts.slice(s, -1), ...pts.slice(0, s + 1)]; }
        pts = tidy(pts, 3e-4);
        const p = pts[0], from = { n: moves.length, x: go.pos && go.pos[0], y: go.pos && go.pos[1], z: go.z }, top = highest(m, m.metal, p[0], p[1], R + m.cell);
        const beside = go.pos && Math.abs(go.z - z) < 1e-9 && d(p) < 1.3 * o.step && [0.25, 0.5, 0.75, 1].every((t) => { const [x, y] = [go.pos[0] + (p[0] - go.pos[0]) * t, go.pos[1] + (p[1] - go.pos[1]) * t]; return at(away, x, y) >= R && o.ok(x, y); });
        if (beside) go.line(p[0], p[1], 'cut', z);
        else {
          if (go.pos) go.up(o.clear);
          go.over(p[0], p[1]);
          // (quickly only to over all that stands a little further off, too: of what earlier ways went over at their very rim a sliver may be left that the map does not show)
          go.up(Math.min(o.clear, Math.max(top, z, top > z + 0.002 ? z : highest(m, m.metal, p[0], p[1], R + 3 * m.cell)) + 0.02));
          if (top > z + 0.002) { if (!rampOn(go, pts, z, o.ramp, 0.3 * R)) { moves.length = from.n; if (from.x == null) go.pos = null; else { go.pos = [from.x, from.y]; go.z = from.z; if (from.z < o.clear) go.up(o.clear); } continue; } } else go.down(z);
        }
        draw(go, pts, !beside && top > z + 0.002 ? 'slot' : 'cut');
        stampCuts(m.metal, m, [{ kind: 'bulk', tool: { diameter: o.tool }, at: [{ path: moves.slice(from.n), start: from }] }], Infinity);
      }
    }
  }
  if (!go.pos) return null;
  go.up(o.clear);
  overPart(moves, m, R, o);
  return moves;
}
/** a last look at an end mill's path over the curves: throws when it would touch the part or a clamp */
export function overPart(moves, m, R, o) {
  steps(moves, (x, y, z, g) => {
    if (z >= o.clear - 1e-6) return;
    if (!o.ok(x, y)) throw new Error(o.why ? o.why(x, y) : 'something stands in the cutter\'s way');
    if (g && highest(m, m.part, x, y, R - m.cell) > z + 0.002) throw new Error('its path touched the part');
  }, 0.03);
}
