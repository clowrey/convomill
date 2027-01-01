// part_adaptive.js - quick roughing: the end mill goes nearly as deep as its edges are long and takes a thin slice from the
// side, the same all the way, with the metal always on its right (climb milling) and never a full slot. Lengths are inches
// in the setup's program coordinates. No page and no GPU here.
//
// The metal is a map of small squares. For every place of the cutter's middle it is known how much metal would be under the
// cutter there. The places with less than one slice's worth of it are free to go to; the edge of these is the next way to
// cut along: there the cutter bites just as much as it should, round an island, into a corner or through a narrow place
// alike. Then the map is brought up to date and the next edge is looked for, until nothing is left. Where such an edge
// turns sharply (where it meets a wall) it is rounded, so that the cutter never runs head on into metal.
import { at, lengthOf, part as pieceOf, distance, within, justOver, withBox, least, most } from './part_offset.js';
import { distances, bulkPath, overPart } from '../surfaces/part_surface.js';
import { stampCuts } from '../check/part_check.js';
import { pathSeconds } from '../speeds-and-feeds/machine_time.js';
import { spend } from '../part_effort.js';
import { from } from '../part_shelf.js';
import { hangsOut, pen, turned, layersOf, floorOf, fence, rings, runsOf, leftBy, setReached } from './part_pockets.js';
import { outOf, outlinePath } from '../outside/part_outline.js';
import { lengthsOf } from '../tools/part_reach.js';
import { LIGHT } from '../speeds-and-feeds/part_materials.js';
import { hypot } from '../length.js';

const TAU = 2 * Math.PI, FULL = 8;            // what a whole square counts under the cutter
/** How much one bite may take at the most, of what a slot of the usual depth takes. Thin cutters (under 0.2 in) and long ones (7 1/2 diameters deep) only as much as easeCuts() lets
 *  stand (MOST in part_load.js); from 1/4 in on, and up to 4 1/2 diameters deep, LIGHT's own rule is enough: most slices along a way are thinner than the bite, and the few that
 *  are not are held back there */
const mostLoad = (D, deep) => { const weak = clamp(Math.max((0.25 - D) / 0.05, (deep / D - 4.5) / 3), 0, 1); return weak ? 2.5 - 1.25 * weak : Infinity; };
const LIFT = 0.01;                            // off the floor on the way back
const SOME = 0.75;                            // of what a cutter stands in a slot: no wider a bite than that (lightCut())
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- how much at a time
/** how long the cutting edges of a tool are: what its comment says ("1.25 loc", "flute length 1", "3/4 in of flute"), else a usual length */
export const fluteOf = (tool) => lengthsOf(tool).edge;

/** the thickest a chip gets with a bite of w (a share of the diameter), as a share of the feed a tooth: 1 from half the diameter on */
const thin = (w) => (w >= 0.5 ? 1 : 2 * Math.sqrt(w * (1 - w)));
/**
 * Depth, bite, speed and feed for quick roughing: {bite, layer, rpm, feed, shares: of the feed for a path's other moves, quick: how
 * much faster it may go where there is less to cut} or null
 * q: {tool, material, deep: how deep the place is, slot: {rpm, feed, tooth: a tooth's bite, teeth} in a full slot, limit: the highest rpm,
 *     force: how hard the machine may cut (cleanMachine()), full: how deep a slot may be, of the diameter, step: how far a ring in a pocket is from the next, of the diameter, carbide: is it solid carbide, power(rpm): cubic inches a minute, most: the fastest the machine may cut, inches a minute}
 */
export function lightCut(q) {
  const D = q.tool.diameter, { slot } = q, MOST = Math.min(90, q.most || 90), m = LIGHT[q.material] || LIGHT.aluminum, flute = 0.95 * fluteOf(q.tool), push = m.push * (q.carbide ? 1 : 0.8) * (q.force || 1);
  let n = Math.max(1, Math.ceil((q.deep - 1e-6) / flute)), w, layer;
  // the deeper, the less from the side; under a twentieth of the cutter rather once more down
  for (; ; n++) {
    layer = q.deep / n;
    const u = (2 * push * D / layer) ** 2;                         // depth × bite / chip = push
    w = Math.min(m.side, u / (1 + u));
    if (w >= 0.05 || layer < D) break;
  }
  if (w < 0.03) return null;
  const thinly = biteOf(w, true);
  // A thin slice is for a deep one. Where the place is hardly deeper than a slot may be, it leaves the cutter idle: there up to as wide as a ring would take it, as long as that is SOME of what it
  // stands in a slot, if more metal is gone in a minute like that (with an edge that is longer in the metal it turns no faster than in a slot. Not with high-speed steel, nor where it is to cut gently)
  let wide = 0;
  if (q.step > w && q.full && !(push < m.push)) { const stand = (v) => layer * v / thin(v) / (q.full * D * 0.6); wide = q.step; while (wide > w && stand(wide) > SOME) wide -= 0.01; }
  const widely = wide > w + 0.02 ? biteOf(wide, false) : null, gone = (c) => c.bite * c.feed;
  return widely && gone(widely) > 1.1 * gone(thinly) ? widely : thinly;

  function biteOf(w, quick) {
    let rpm = slot.rpm;
    if (quick && q.carbide && m.quick > 1) { rpm = Math.min(q.limit, rpm * m.quick); rpm = Math.min(q.limit, rpm > 500 ? Math.round(rpm / 50) * 50 : Math.round(rpm / 10) * 10); }
    // where the spindle is the limit rather a thinner slice than teeth that only rub
    const free = (v) => Math.min(rpm * slot.teeth * slot.tooth / thin(v), MOST), room = q.power(rpm) / (D * layer);
    if (0.7 * w * free(w) > room) { let [a, b] = [0.03, w]; for (let i = 0; i < 20; i++) { const v = (a + b) / 2; if (0.7 * v * free(v) > room) b = v; else a = v; } w = a; }
    // Thin and long cutters: no more metal a tooth than easeCuts() lets stand (part_load.js). Two diameters deep they came to twice that by the rules above, and were held back afterwards only
    // where the map of the metal there was fine enough to see it. Less from the side first, then slower
    const top = mostLoad(D, q.deep), load = (v, f) => layer * v * f / (rpm * slot.teeth) / ((q.full || Infinity) * D * 0.6 * slot.tooth), at1 = (v) => Math.min(free(v), room / v);
    if (load(w, at1(w)) > top && w > 0.06) { let [a, b] = [0.06, w]; for (let i = 0; i < 20; i++) { const v = (a + b) / 2; if (load(v, at1(v)) > top) b = v; else a = v; } w = a; }
    const feed = at1(w) / Math.max(1, load(w, at1(w)) / top), usual = slot.feed / feed;
    return { bite: w * D, layer, rpm, feed, shares: { ramp: clamp(0.5 * usual, 0.05, 0.6), down: clamp(0.4 * usual, 0.05, 0.5), slot: Math.min(1, 0.6 * usual), ring: Math.min(1, usual) }, quick: clamp(MOST / feed, 1, 1.5) };
  }
}

// ---------------------------------------------------------------- the way
/** the squares under a disc of radius r, row by row, the ones on its rim counted by how much of them is under it */
function discRows(r, h, nx, whole) {
  const n = Math.ceil(r / h + 0.5), off = [], len = [], w = [];
  for (let b = -n; b <= n; b++) {
    let first = null, k = 0;
    for (let a = -n; a <= n; a++) {
      const v = whole ? +(hypot(a, b) * h < r) : Math.round(FULL * clamp((r - hypot(a, b) * h) / h + 0.5, 0, 1));
      if (!v) continue;
      if (first === null) first = a;
      w.push(v); k += 1;
    }
    if (k) { off.push(b * nx + first); len.push(k); }
  }
  return { off: Int32Array.from(off), len: Int32Array.from(len), w: Int32Array.from(w), all: w.reduce((s, v) => s + v, 0) };
}

/** the places round one, the nearest first: [x, y, how far]. Those of the last few are kept: it is the same list many times over */
const around = new Map();
function ringOf(n, h) {
  const key = `${n} ${h}`;
  if (!around.has(key)) {
    const ring = [];
    for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) if (hypot(a, b) <= n) ring.push([a * h, b * h, hypot(a, b) * h]);
    if (around.size > 20) around.clear();
    around.set(key, ring.sort((p, q) => p[2] - q[2]));
  }
  return around.get(key);
}

/**
 * A way that clears a region: {items, stats} or null when it can't.
 * g: {nx, ny, cell, X0, Y0, room: how much further from what stays than it has to be the cutter's middle is, over each square
 *     (under 0: not allowed; near there exactly, further off about), exact(x, y): the same at any place, metal: 1 where metal is to go, all of the square or some}. Round the metal there must be a rim of empty squares, R + 6 wide.
 * o: {R, bite, quick: how much faster than its feed it may go where the slice is thin (1: no faster), up: how high it is to where it travels, start: [x, y] where the cutter comes from, gone: what is clear at the start was cut before, rings: closed ways to go along at the end, against: turned() in part_pockets.js}
 * items: {k: 'helix', x, y, r, against} | {k: 'hop', x, y, air: nothing was there before}: over the top and down where it is clear | {k: 'link', pts}: down there, over what
 *     is clear, slow: beside a rib that may still stand, so at feed (a hop has that, too) | {k: 'cut', pieces: [{e: a line or arc, s: the share of the feed}]} | {k: 'down', x, y}: slowly down on a sliver
 */
export function lightWay(g, o) {
  if (o.against) return seenInMirror(g, o);
  const { nx, ny, cell: h, X0, Y0, room } = g, { R, bite } = o, N = nx * ny;
  const metal = Uint8Array.from(g.metal), stays = Uint8Array.from(g.metal), items = [], stats = { passes: 0, left: 0, most: 0, helix: 0, hop: 0, down: 0 };
  // What stands within a square of the last way along a wall isn't counted as beside the cutter: no way ends there for certain. Where a block is hardly bigger
  // than the part that is all the metal there is, and not cut yet. loose: such squares; what goes past one does so at feed
  const loose = Uint8Array.from(metal);
  // what no place of the cutter gets to is not its business
  const may = new Uint8Array(N);
  let any = false;
  for (let c = 0; c < N; c++) if (room[c] >= 0) { may[c] = 1; any = true; }
  if (!any) return null;
  const reach = distances(may, nx, ny, h), under = discRows(R, h, nx, false), wide = discRows(R + 1.5 * h, h, nx, true);
  const E = new Int32Array(N), K = new Int32Array(N);
  const count = (c, sign) => { const { off, len, w } = under; for (let r = 0, k = 0; r < off.length; r++) { let q = c + off[r]; for (const e = q + len[r]; q < e; q++) E[q] += sign * w[k++]; } };
  const beside = (c, sign) => { for (let r = 0; r < wide.off.length; r++) { let q = c + wide.off[r]; for (const e = q + wide.len[r]; q < e; q++) K[q] += sign; } };
  // The same for so many squares side by side, all gone at once: what they take from a square is a stretch of the disc's row, and those sums are known. to: E or K
  const sumsOf = ({ len, w }, one) => { const S = new Int32Array(w.length + len.length); for (let r = 0, k = 0, s = 0; r < len.length; r++, s++) for (let t = 0; t < len[r]; t++, k++, s++) S[s + 1] = S[s] + (one ? 1 : w[k]); return S; }, sumE = sumsOf(under, false), sumK = sumsOf(wide, true);
  const takeRow = (to, { off, len }, S, c, L) => {
    for (let r = 0, s = 0; r < off.length; s += len[r] + 1, r++) {
      const l = len[r];
      for (let t = 1, q = c + off[r], e = l + L; t < e; t++, q++) to[q] -= S[s + (t < l ? t : l)] - (t > L ? S[s + t - L] : 0);
    }
  };
  // where some may be left all the same: a square is gone for certain when the cutter went well over its middle
  const maybe = new Uint8Array(N), SAFE = 0.6 * h;
  let [i0, i1, j0, j1, still, doubt] = [nx, 0, ny, 0, 0, 0];
  for (let c = 0; c < N; c++) {
    if (!metal[c]) continue;
    if (reach[c] > R - 0.2 * h) { metal[c] = 0; continue; }
    const i = c % nx, j = (c - i) / nx;
    if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j;
    still += 1;
  }
  const pad = Math.ceil(R / h) + 3;
  if (still && (i0 < pad || j0 < pad || i1 >= nx - pad || j1 >= ny - pad)) throw new Error('the map has no rim');
  for (let c = 0; c < N; c++) if (metal[c] && reach[c] < R - 0.9 * h) { maybe[c] = 1; loose[c] = 0; doubt += 1; }
  // all of it counted at once: row by row, from sums along the rows
  if (still) {
    const sum = new Int32Array(nx + 1), n = Math.max(under.off.length, wide.off.length);
    spend(2 * (under.off.length + wide.off.length) * (i1 - i0 + 2 * pad) * (j1 - j0 + 1));
    /** to[c]: what a disc's squares c + off[r] ... count of map, for discs that are the same turned round */
    const all = (map, to, { off, len, w }, one) => {
      // (where all of a disc's row lies in one stretch of metal it counts whole: such places are said once for each stretch, from where to where, and added up at the end)
      const more = new Int32Array(N + 1), runs = [];
      for (let j = Math.max(0, j0 - pad); j <= Math.min(ny - 1, j1 + pad); j++) {
        const b = j * nx;
        runs.length = 0;
        for (let i = 0; i < nx; i++) { const v = map[b + i]; sum[i + 1] = sum[i] + v; if (v) { if (i && map[b + i - 1]) runs[runs.length - 1] = i; else runs.push(i, i); } }
        if (!runs.length) continue;
        for (let r = 0, k = 0; r < off.length; k += len[r], r++) {
          // the squares of this row are each under the cutter where its middle is off[r] ... further on
          const m = Math.round(off[r] / nx), a = off[r] - m * nx, l = len[r], q = j + m;
          if (q < 0 || q >= ny) continue;
          let f = 0;
          if (!one) while (f < l && w[k + f] !== FULL) f += 1;
          const e = one ? l : l - f, o = q * nx;                              // from f to e all of it counts whole
          let full = 0, i = Math.max(0, i0 + a);
          for (let t = 0; t < l; t++) full += one ? 1 : w[k + t];
          const last = Math.min(nx - 1, i1 + a + l - 1);
          for (let n = 0; n < runs.length; n += 2) {
            // middle at i, squares at i - a - l + 1 ... i - a
            const from = runs[n] + a, whole = from + l - 1, end = runs[n + 1] + a, to1 = Math.min(last, end + l - 1);
            if (i < from) i = from;
            while (i <= to1) {
              if (i >= whole && i <= end) { const t = Math.min(end, to1); more[o + i] += full; more[o + t + 1] -= full; i = t + 1; continue; }
              const hi = i - a;
              let v = 0;
              if (e > f) { const x1 = Math.min(nx, hi - f + 1), x0 = Math.max(0, hi - e + 1); if (x1 > x0) v = (one ? 1 : FULL) * (sum[x1] - sum[x0]); }
              if (!one) for (let t = 0; t < l; t++) { if (t === f && e > f) { t = e - 1; continue; } const x = hi - t; if (x >= 0 && x < nx && map[b + x]) v += w[k + t]; }
              if (v) to[o + i] += v;
              i += 1;
            }
          }
        }
      }
      for (let c = 0, now = 0; c < N; c++) { now += more[c]; if (now) to[c] += now; }
    };
    all(metal, E, under, false);
    all(maybe, K, wide, true);
  }
  const stood = new Uint8Array(N);                  // where metal was beside the cutter before the first cut
  for (let c = 0; c < N; c++) if (K[c]) stood[c] = 1;
  const box = [Math.max(0, i0 - pad), Math.min(nx - 2, i1 + pad), Math.max(0, j0 - pad), Math.min(ny - 2, j1 + pad)];

  // one slice's worth: what a straight side gives with this bite
  const q0 = 1 - bite / R, chord = 2 * R * Math.sqrt(1 - q0 * q0), E0 = FULL * R * R * (Math.acos(q0) - q0 * Math.sqrt(1 - q0 * q0)) / h / h, kE = h * h / FULL / chord, some = Math.max(2.5 * FULL, 0.07 * E0);
  const cellAt = (x, y) => clamp(Math.floor((y - Y0) / h), 0, ny - 1) * nx + clamp(Math.floor((x - X0) / h), 0, nx - 1);
  const smooth = (map, x, y) => {
    const u = clamp((x - X0) / h - 0.5, 0, nx - 1.001), v = clamp((y - Y0) / h - 0.5, 0, ny - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, c = j * nx + i;
    return (map[c] * (1 - a) + map[c + 1] * a) * (1 - b) + (map[c + nx] * (1 - a) + map[c + nx + 1] * a) * b;
  };
  const ok = (x, y) => smooth(room, x, y) >= -0.1 * h;
  // nothing beside the cutter; and clear enough for a rapid move: a sliver thinner than a square may stand along a wall
  const bare = (x, y) => K[cellAt(x, y)] === 0 && ok(x, y), clear = (x, y) => K[cellAt(x, y)] === 0 && smooth(room, x, y) >= h;

  /** the squares under the cutter, or a little less of it, row by row: visit(first, last) */
  const each = (x, y, R, visit) => {
    const a = Math.max(0, Math.ceil((y - R - Y0) / h - 0.5)), b = Math.min(ny - 1, Math.floor((y + R - Y0) / h - 0.5));
    for (let j = a; j <= b; j++) {
      const dy = Y0 + (j + 0.5) * h - y, half = Math.sqrt(Math.max(0, R * R - dy * dy));
      const p = j * nx + Math.max(0, Math.ceil((x - half - X0) / h - 0.5)), e = j * nx + Math.min(nx - 1, Math.floor((x + half - X0) / h - 0.5));
      visit(p, e);
    }
  };
  // (of each row a stretch where the cutter has been already, and one where it has been with SAFE to spare: a step is a small part of its width, and all of that is gone)
  const been = [0, 1].map(() => ({ from: new Int32Array(ny), to: new Int32Array(ny).fill(-1) }));
  const onlyNew = ({ from, to }, p, e, visit) => {
    if (p > e) return;
    const j = Math.floor(p / nx), a = from[j], b = to[j];
    if (b < a) { visit(p, e); from[j] = p; to[j] = e; return; }
    if (p < a) visit(p, Math.min(e, a - 1));
    if (e > b) visit(Math.max(p, b + 1), e);
    if (p > b + 1 || e < a - 1) { from[j] = p; to[j] = e; } else { if (p < a) from[j] = p; if (e > b) to[j] = e; }
  };
  /** the cutter at x, y: how many squares it takes */
  const take = (x, y) => {
    let got1 = 0;
    each(x, y, R, (p1, e1) => onlyNew(been[0], p1, e1, (p, e) => {
      for (let c = p; c <= e; c++) {
        if (!metal[c]) continue;
        const from = c;
        while (c <= e && metal[c]) { metal[c] = 0; c += 1; }
        got1 += c - from;
        if (c - from > 1) takeRow(E, under, sumE, from, c - from); else count(from, -1);
      }
      loose.fill(0, p, e + 1); stays.fill(0, p, e + 1);
    }));
    if (doubt) each(x, y, R - SAFE, (p1, e1) => onlyNew(been[1], p1, e1, (p, e) => {
      for (let c = p; c <= e; c++) {
        if (!maybe[c]) continue;
        const from = c;
        while (c <= e && maybe[c]) { maybe[c] = 0; c += 1; }
        doubt -= c - from;
        if (c - from > 1) takeRow(K, wide, sumK, from, c - from); else beside(from, -1);
      }
    }));
    still -= got1;
    spend(40 + got1 * under.all / 4);
    return got1;
  };
  /** metal that there is no light way into: it stays (o.leave says where), and so no place of the cutter's middle that touches it is one to go to any more */
  let seen1 = null;
  const giveUp = (x0, y0) => {
    been[1].to.fill(-1);
    const list = [], span = [x0, x0, y0, y0], one = (seen1 ||= new Uint8Array(N));
    each(x0, y0, R, (p, e) => { for (let c = p; c <= e; c++) if (metal[c] && !one[c]) { one[c] = 1; list.push(c); } });
    for (let n = 0; n < list.length; n++) for (const q of [list[n] - 1, list[n] + 1, list[n] - nx, list[n] + nx]) if (metal[q] && !one[q] && hypot(X0 + (q % nx + 0.5) * h - x0, Y0 + (Math.floor(q / nx) + 0.5) * h - y0) < 2.5 * R) { one[q] = 1; list.push(q); }
    for (const c of list) one[c] = 0;
    for (const c of list) {
      const x = X0 + (c % nx + 0.5) * h, y = Y0 + (Math.floor(c / nx) + 0.5) * h;
      metal[c] = 0; count(c, -1); still -= 1;
      if (!maybe[c]) { maybe[c] = 1; doubt += 1; beside(c, 1); }
      span[0] = Math.min(span[0], x); span[1] = Math.max(span[1], x); span[2] = Math.min(span[2], y); span[3] = Math.max(span[3], y);
      each(x, y, R + 0.7 * h, (p, e) => { for (let k = p; k <= e; k++) if (room[k] > -h) room[k] = -h; });
    }
    spend(list.length * under.all / 4);
    changed(span);
  };
  /** does the cutter find more than slivers along this ring: more than a few bites wide for as long as a tenth of its diameter */
  const buried = (loop) => {
    let heap = 0;
    for (const e of loop) {
      const n = Math.max(1, Math.ceil(lengthOf(e) / h));
      for (let i = 0; i <= n; i++) {
        let got1 = 0;
        each(...at(e, i / n), R, (p, q) => { for (let c = p; c <= q; c++) if (stays[c]) { stays[c] = 0; got1 += 1; } });
        heap = Math.max(0, heap + got1 * h * h - Math.max(1.5 * bite, 0.3 * R) * lengthOf(e) / n);          // (square inches more than that)
        if (heap > 0.2 * R * R) return true;
      }
    }
    return false;
  };
  /** how many squares under it may still stand */
  const rest = (x, y) => { if (!K[cellAt(x, y)]) return 0; let n = 0; each(x, y, R - SAFE, (p, e) => { for (let c = p; c <= e; c++) n += maybe[c]; }); return n; };

  /** may a rib stand beside the cutter there, or anywhere on the way */
  const rib = (x, y) => { let any = false; each(x, y, R + 0.71 * h, (p, e) => { for (let c = p; c <= e && !any; c++) if (loose[c]) any = true; }); return any; };
  const ribs = (pts) => pts.some((b, i) => { const a = pts[i - 1] || b, n = Math.max(1, Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / (0.8 * h))); for (let k = 1; k <= n; k++) if (rib(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)) return true; return false; });

  // ---- curves on the map
  const next = new Int32Array(2 * N).fill(-1), into = new Uint8Array(2 * N), starts = [];
  // south, east, north, west of four squares: from where the inside begins to where it ends, it on the left
  const TURNS = { 1: [0, 3], 2: [1, 0], 3: [1, 3], 4: [2, 1], 5: [0, 1, 2, 3], 6: [2, 0], 7: [2, 3], 8: [3, 2], 9: [0, 2], 10: [3, 0, 1, 2], 11: [1, 2], 12: [3, 1], 13: [0, 1], 14: [3, 0] };
  /** the edges of where f is over 0, that on their left: [{x: [], y: [], e: [] metal under the cutter there, closed}]; on: 1 there,
   *  part: only in this window [i0, i1, j0, j1]: then they may end at its rim */
  const edges = (f, on, part = box) => {
    const [a0, a1, b0, b1] = part;
    spend((a1 - a0) * (b1 - b0) / 2);
    starts.length = 0;
    const link = (a, b) => { next[a] = b; into[b] = 1; starts.push(a); };
    // the next 0 or 1 from a place on: known for all places up to it, for two rows apart
    const A = [-1, -1, -1, -1], B = [-2, -2, -2, -2], find = (v, c, k) => { if (c < A[k] || c > B[k]) { const p = on.indexOf(v, c); A[k] = c; B[k] = p < 0 ? N : p; } return B[k]; };
    for (let j = b0; j <= b1; j++) {
      let c = j * nx + a0, l = on[c] | (on[c + nx] << 3), same = 0;
      for (const e = j * nx + a1; c <= e; c++) {
        const s = l | (on[c + 1] << 1) | (on[c + nx + 1] << 2);
        l = ((s & 2) >> 1) | ((s & 4) << 1);
        if (!s || s === 15) {
          // (nothing changes here: on to where something does)
          if ((same += 1) > 12) { const v = s ? 0 : 1; c = Math.max(c, Math.min(find(v, c + 2, v), find(v, c + 2 + nx, 2 + v) - nx) - 2); same = 0; }
          continue;
        }
        same = 0;
        const k = [2 * c, 2 * (c + 1) + 1, 2 * (c + nx), 2 * c + 1], t = TURNS[s];
        link(k[t[0]], k[t[1]]);
        if (t.length > 2) link(k[t[2]], k[t[3]]);
      }
    }
    const out = [];
    const walk = (from) => {
      const r = { x: [], y: [], e: [], closed: false };
      for (let k = from; ;) {
        const c = k >> 1, d = k & 1 ? c + nx : c + 1, [a, b] = [f(c), f(d)], t = clamp(a / (a - b), 0, 1), i = c % nx, j = (c - i) / nx;
        r.x.push(X0 + (i + 0.5 + (k & 1 ? 0 : t)) * h); r.y.push(Y0 + (j + 0.5 + (k & 1 ? t : 0)) * h); r.e.push(E[c] + (E[d] - E[c]) * t);
        const n = next[k];
        if (n < 0) break;
        next[k] = -1;
        into[n] = 0;
        k = n;
        if (k === from) { r.closed = true; break; }
      }
      if (r.x.length > 3) out.push(r);
    };
    for (const s of starts) if (next[s] >= 0 && !into[s]) walk(s);
    for (const s of starts) if (next[s] >= 0) walk(s);
    return out;
  };
  // where the cutter's middle is free to be, kept up to date round every way it goes
  const open = new Uint8Array(N), look = ([a0, a1, b0, b1]) => { for (let j = b0; j <= b1 + 1; j++) for (let c = j * nx + a0, e = j * nx + a1 + 1; c <= e; c++) open[c] = room[c] > 0 && E[c] < E0 ? 1 : 0; };
  look(box);
  let fresh = null;                            // the window that the last way changed
  const free = (c) => { const r = room[c]; if (r <= -2 * h) return -2 * h; const e = (E0 - E[c]) * kE; return e < r ? e : r; };

  // ---- getting about
  let pos = null;                              // where the cutter is: at the bottom, with nothing beside it
  const ring = ringOf(Math.ceil(2.2 * R / h), h);
  /** the nearest clear place, with a straight way there over no more metal than most */
  const clearNear = (x, y, most) => {
    if (clear(x, y)) return [x, y];
    for (const [dx, dy, d] of ring) {
      const [p, q] = [x + dx, y + dy];
      if (!d || !clear(p, q)) continue;
      const n = Math.ceil(d / h);
      let good = true;
      for (let i = 0; i < n && good; i++) { const [u, v] = [x + dx * i / n, y + dy * i / n]; good = ok(u, v) && smooth(E, u, v) <= most; }
      if (good) return [p, q];
    }
    return null;
  };
  const seen = (a, b) => { const n = Math.max(1, Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / (0.8 * h))); for (let i = 0; i <= n; i++) if (!clear(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false; return true; };
  const cost = new Float32Array(N), back = new Int32Array(N), mark = new Int32Array(N);
  let turn = 0;
  const ROUND = [1, -1, nx, -nx, nx + 1, nx - 1, 1 - nx, -nx - 1];
  /** down there from a to b over what is clear: points, or null; most: no longer than this */
  const over = (a, b, most) => {
    if (seen(a, b)) return [a, b];
    const s = cellAt(...a), t = cellAt(...b), ti = t % nx, tj = Math.floor(t / nx), left = (c) => { const i = Math.abs(c % nx - ti), j = Math.abs(Math.floor(c / nx) - tj); return Math.max(i, j) + 0.4142 * Math.min(i, j); };
    // a heap: how long the way is at least, and the square
    const F = [], C = [];
    turn += 1;
    const put = (c, f) => { let i = F.length; F.push(f); C.push(c); while (i) { const p = (i - 1) >> 1; if (F[p] <= f) break; F[i] = F[p]; C[i] = C[p]; i = p; } F[i] = f; C[i] = c; };
    /** without its first */
    const drop = () => { const f = F.pop(), c = C.pop(), n = F.length; if (!n) return; let i = 0; for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && F[k + 1] < F[k]) k += 1; if (F[k] >= f) break; F[i] = F[k]; C[i] = C[k]; i = k; } F[i] = f; C[i] = c; };
    mark[s] = turn; cost[s] = 0; back[s] = -1;
    put(s, left(s));
    let found = false;
    while (F.length) {
      const f = F[0], c = C[0];
      drop();
      if (c === t) { found = true; break; }
      if (f > cost[c] + left(c) + 1e-3) continue;
      if (f * h > most) return null;
      const i = c % nx;
      if (i < 1 || i > nx - 2 || c < nx || c >= N - nx) continue;
      for (let q = 0; q < 8; q++) {
        const n = c + ROUND[q], v = cost[c] + (q < 4 ? 1 : 1.4142);
        if (K[n] || room[n] < 1.1 * h || (mark[n] === turn && cost[n] <= v + 1e-6)) continue;
        mark[n] = turn; cost[n] = v; back[n] = c;
        put(n, v + left(n));
      }
    }
    if (!found) return null;
    const way = [b];
    for (let c = back[t]; c >= 0; c = back[c]) way.push([X0 + (c % nx + 0.5) * h, Y0 + (Math.floor(c / nx) + 0.5) * h]);
    way[way.length - 1] = a;
    way.reverse();
    // straight on wherever the way is clear
    const out = [a];
    for (let i = 0; i < way.length - 1;) { let j = way.length - 1; while (j > i + 1 && !seen(way[i], way[j])) j = i + Math.max(1, (j - i) >> 1); out.push(way[j]); i = j; }
    return out;
  };
  /** to a clear place, the quickest way: down there, or up and over */
  const goTo = (p) => {
    if (pos && hypot(p[0] - pos[0], p[1] - pos[1]) < 1e-9) return;
    const w = pos && over(pos, p, 2 * o.up + 0.3 + hypot(p[0] - pos[0], p[1] - pos[1]));
    if (w) items.push({ k: 'link', pts: w, ...(ribs(w) ? { slow: o.quick || 1 } : {}) }); else { items.push({ k: 'hop', x: p[0], y: p[1], air: !o.gone && !stood[cellAt(...p)], slow: rib(...p) }); stats.hop += 1; }
    pos = p;
  };

  // ---- one way along an edge
  /** points about a square apart */
  const even = (p, closed) => {
    const src = closed ? [...p, p[0]] : p, out = [src[0]];
    let need = h;
    for (let i = 1; i < src.length; i++) {
      let a = src[i - 1], l = hypot(src[i][0] - a[0], src[i][1] - a[1]);
      const b = src[i];
      while (l >= need) { const t = need / l; a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; out.push(a); l -= need; need = h; }
      need -= l;
    }
    const last = src[src.length - 1], e = out[out.length - 1], d = hypot(last[0] - e[0], last[1] - e[1]);
    if (closed) { if (d < 0.5 * h && out.length > 1) out.pop(); } else if (d > 0.3 * h || out.length < 2) out.push(last); else out[out.length - 1] = last;
    return out;
  };
  /** onto the nearest place where the cutter may be */
  const settle = (p) => { for (let k = 0; k < 2; k++) { const r = smooth(room, p[0], p[1]); if (r >= 0) break; const gx = smooth(room, p[0] + h / 2, p[1]) - smooth(room, p[0] - h / 2, p[1]), gy = smooth(room, p[0], p[1] + h / 2) - smooth(room, p[0], p[1] - h / 2), l = hypot(gx, gy) || 1; p[0] -= r * gx / l; p[1] -= r * gy / l; } return p; };
  /** the map's little steps taken out */
  const calm = (p, closed, times) => {
    let a = p;
    const n = p.length;
    for (let k = 0; k < times; k++) a = a.map((q, i) => { if (!closed && (!i || i === n - 1)) return q; const u = a[(i + n - 1) % n], v = a[(i + 1) % n]; return [(u[0] + 2 * q[0] + v[0]) / 4, (u[1] + 2 * q[1] + v[1]) / 4]; });
    return a.map((q) => settle([...q]));
  };
  /** the same way with no left turn tighter than radius r: a disc rolled along its inside. null: there is no such way */
  const rolled = (p, r, closed) => {
    const n = p.length, w = Math.ceil(1.35 * Math.PI * r / h), good = new Uint8Array(n), mid = [], tol = 0.35 * h;
    if (n < 6) return null;
    for (let i = 0; i < n; i++) {
      const a = closed ? p[(i + n - 2) % n] : p[Math.max(0, i - 2)], b = closed ? p[(i + 2) % n] : p[Math.min(n - 1, i + 2)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const c = [p[i][0] - (b[1] - a[1]) / l * r, p[i][1] + (b[0] - a[0]) / l * r];
      mid.push(c);
      let fine = true;
      for (let k = -w; k <= w && fine; k++) { let j = i + k; if (closed) j = (j % n + n) % n; else if (j < 0 || j >= n) continue; const dx = p[j][0] - c[0], dy = p[j][1] - c[1]; if (dx * dx + dy * dy < (r - tol) * (r - tol)) fine = false; }
      good[i] = fine ? 1 : 0;
    }
    const from = good.indexOf(1);
    if (from < 0) return null;
    const out = [], m = closed ? n : n - from;
    for (let k = 0; k < m;) {
      const i = (from + k) % n;
      out.push(p[i]);
      let q = 1;
      while (k + q < (closed ? n + 1 : m) && !good[(from + k + q) % n]) q += 1;
      if (closed ? k + q > n : k + q >= m) break;
      if (q > 1) {
        const j = (from + k + q) % n, c = [(mid[i][0] + mid[j][0]) / 2, (mid[i][1] + mid[j][1]) / 2];
        if (hypot(mid[i][0] - mid[j][0], mid[i][1] - mid[j][1]) > 0.4 * r + 2 * h) {
          // the disc does not touch both sides at once there: a smaller one for this corner
          const bit = [];
          for (let t = 0; t <= q; t++) bit.push(p[(from + k + t) % n]);
          const small = r > 4 * h ? rolled(bit, 0.7 * r, false) : null, near = (a, b) => hypot(a[0] - b[0], a[1] - b[1]) < 2 * h;
          out.push(...(small && small.length > 1 && near(small[0], p[i]) && near(small[small.length - 1], p[j]) ? small.slice(1, -1) : bit.slice(1, -1)));
        } else {
          const a = Math.atan2(p[i][1] - c[1], p[i][0] - c[0]);
          let s = Math.atan2(p[j][1] - c[1], p[j][0] - c[0]) - a;
          while (s < -0.3) s += TAU;
          const ra = hypot(p[i][1] - c[1], p[i][0] - c[0]), rb = hypot(p[j][1] - c[1], p[j][0] - c[0]), nn = Math.max(1, Math.round(s * r / h));
          for (let t = 1; t < nn; t++) { const u = t / nn, rr = ra + (rb - ra) * u; out.push([c[0] + rr * Math.cos(a + s * u), c[1] + rr * Math.sin(a + s * u)]); }
        }
      }
      k += q;
    }
    return out;
  };
  /** the slice's thickness along points, as a share of what it should be */
  const share = (p) => p.reduce((m, q) => Math.max(m, smooth(E, q[0], q[1])), 0) / E0;

  /** a quarter circle or less onto a way's first point from the left, beginning where it is clear */
  const comeOn = (p) => {
    const a = p[0], b = p[Math.min(3, p.length - 1)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    // onto metal in a wide turn; where there is hardly any yet a short one will do
    const thin1 = smooth(E, a[0], a[1]) < some;
    for (const r of thin1 ? [0.3, 0.45, 0.2, 0.75] : [1.6, 1.1, 0.8, 0.6, 0.48, 0.36, 0.25]) for (const s of thin1 ? [0.9, 1.4] : r > 1 ? [1.4, 1.05, 0.7] : [2.8, 2.2, 1.7, 1.2]) {
      const c = [a[0] + n[0] * r * R, a[1] + n[1] * r * R], t = Math.atan2(-n[1], -n[0]), e = { cx: c[0], cy: c[1], r: r * R, a0: t - s, sw: s };
      if (!clear(...at(e, 0))) continue;
      const m = Math.ceil(r * R * s / h);
      let good = true;
      for (let i = 1; i < m && good; i++) { const q = at(e, i / m); good = ok(...q) && smooth(E, ...q) <= 1.02 * E0; }
      if (good) return e;
    }
    return null;
  };

  const changed = ([x0, x1, y0, y1]) => { const m = 2 * R + 3 * h; fresh = [clamp(Math.floor((x0 - m - X0) / h), box[0], box[1]), clamp(Math.ceil((x1 + m - X0) / h), box[0], box[1]), clamp(Math.floor((y0 - m - Y0) / h), box[2], box[3]), clamp(Math.ceil((y1 + m - Y0) / h), box[2], box[3])]; look(fresh); };
  /** along points: lines and arcs, the metal taken off, the feed held back where more comes than should */
  const cut = (p, lead, closed) => {
    const span = [Infinity, -Infinity, Infinity, -Infinity], seen1 = (q) => { span[0] = Math.min(span[0], q[0]); span[1] = Math.max(span[1], q[0]); span[2] = Math.min(span[2], q[1]); span[3] = Math.max(span[3], q[1]); };
    for (const q of p) seen1(q);
    if (lead) { seen1(at(lead, 0)); seen1(at(lead, 0.5)); }
    const pieces = [...(lead ? [lead] : []), ...drawn(closed ? [...p, p[0]] : p, Math.min(0.0012, 0.12 * h), h)];
    if (!pieces.length) return 0;
    const bin = 0.2 * R, step = 0.7 * h, marks = [];           // {l: how far, w: how thick the slice was}
    let [long, since, got, all] = [0, 0, 0, 0];
    for (const e of pieces) {
      const len = lengthOf(e), n = Math.max(1, Math.ceil(len / step));
      for (let i = 1; i <= n; i++) {
        got += take(...at(e, i / n));
        long += len / n; since += len / n;
        if (since >= bin) { marks.push({ l: long, w: got * h * h / since }); all += got; since = 0; got = 0; }
      }
    }
    if (since > 0) { marks.push({ l: long, w: got * h * h / Math.max(since, 0.5 * bin) }); all += got; }
    // held back so that no more metal comes a minute than should; a short thick place counts by itself, small ones by what is round
    // them. What comes next is known by its feed already: the slowest of three next to each other
    const fast = o.quick || 1, held = (w, from) => (w > from * bite ? Math.max(0.12, Math.ceil(20 * bite / w) / 20) : w < 0.6 * bite ? Math.min(fast, Math.floor(8 * bite / Math.max(w, 1e-9)) / 10) : 1);
    const s = marks.map((m, i) => { const l = marks.slice(Math.max(0, i - 1), i + 2); return Math.min(held(l.reduce((n, q) => n + q.w, 0) / l.length, 1.12), held(m.w, R < 0.125 ? 1.2 : 1.5)); }), slow = s.map((v, i) => Math.min(v, s[i - 1] ?? v, s[i + 1] ?? 1));
    for (const m of marks) stats.most = Math.max(stats.most, m.w / bite);
    const out = [];
    let [k, done] = [0, 0];
    for (const e of pieces) {
      const len = lengthOf(e);
      for (let t = 0; t < 1;) {
        while (k < marks.length - 1 && (marks[k].l - done <= t * len + 0.3 * h || slow[k + 1] === slow[k])) k += 1;
        const stop = k < marks.length - 1 && marks[k].l - done < len - 0.3 * h ? (marks[k].l - done) / len : 1;
        out.push({ e: t || stop < 1 ? pieceOf(e, t, stop) : e, s: slow[k] ?? 1 });
        t = stop;
      }
      done += len;
    }
    items.push({ k: 'cut', pieces: out });
    stats.passes += 1;
    changed(span);
    pos = at(pieces[pieces.length - 1], 1);
    leave();
    return all;
  };
  /** away from the metal, to where nothing is beside it */
  const leave = () => {
    const q = clearNear(pos[0], pos[1], some);
    if (!q) { items.push({ k: 'up' }); pos = null; } else if (hypot(q[0] - pos[0], q[1] - pos[1]) > 1e-9) { items.push({ k: 'cut', pieces: [{ e: { x0: pos[0], y0: pos[1], x1: q[0], y1: q[1] }, s: o.quick || 1 }] }); pos = q; }
  };
  const dull = [];                             // where a way was begun that took nothing

  /** the stretches of an edge that have metal to take: [{p: points, closed, e: the most of it, first}] */
  const stretches = (r, least) => {
    const n = r.x.length, on = r.e.map((e) => e > least), p = r.x.map((x, i) => [x, r.y[i]]);
    if (!on.some(Boolean)) return [];
    if (r.closed && on.every(Boolean)) return [{ p, closed: true, e: r.e.reduce((m, e) => Math.max(m, e), 0) }];
    const first = r.closed ? on.findIndex((v, i) => v && !on[(i + n - 1) % n]) : 0, runs = [], gap = Math.ceil(1.3 * 1.2 * R / h);
    const I = (k) => (r.closed ? (first + k + 2 * n) % n : k);
    for (let k = 0; k < n; k++) { if (!on[I(k)]) continue; const l = runs[runs.length - 1]; if (l && k - l.b <= gap) l.b = k; else runs.push({ a: k, b: k }); }
    return runs.map((q, m) => {
      // on both sides of it some of the way before and after, for the corners to be rounded
      const more = Math.ceil(1.3 * 2.6 * R / h), lo = m ? runs[m - 1].b + 1 : r.closed ? runs[runs.length - 1].b + 1 - n : 0, hi = m < runs.length - 1 ? runs[m + 1].a - 1 : r.closed ? runs[0].a + n - 1 : n - 1;
      const a = Math.max(lo, q.a - more), b = Math.min(hi, q.b + more), pts = [];
      let e = 0;
      for (let k = a; k <= b; k++) pts.push(p[I(k)]);
      for (let k = q.a; k <= q.b; k++) e = Math.max(e, r.e[I(k)]);
      return { p: pts, closed: false, e, first: p[I(q.a)], short: !r.closed && (a === 0 || b === n - 1) };
    });
  };
  /** cut one of them; plain: just along it. false: it takes nothing */
  const goAlong = (run, plain) => {
    let p = calm(even(run.p, run.closed), run.closed, 4);
    if (p.length < 4) return false;
    if (!plain) {
      const whole = share(p);
      for (const r of [0.85, 0.55, 0.35, 0.2]) { if (r * R < 2 * h) break; const q = rolled(p, r * R, run.closed); if (q && q.length > 4 && share(q) > 0.55 * whole) { p = even(q, run.closed).map((v) => settle([...v])); break; } }
    }
    let lead = null, start = null;
    if (run.closed) {
      // begin near the cutter, where there is room to come on
      const n = p.length, near = pos ? p.reduce((m, q, i) => (hypot(q[0] - pos[0], q[1] - pos[1]) < hypot(p[m][0] - pos[0], p[m][1] - pos[1]) ? i : m), 0) : 0;
      for (let k = 0; k < n && !lead; k += Math.max(1, Math.floor(n / 16))) { const s = (near + k) % n, q = [...p.slice(s), ...p.slice(0, s)]; lead = comeOn(q); if (lead) p = q; }
      if (!lead) p = [...p.slice(near), ...p.slice(0, near)];
    } else {
      // from just before the metal to just after it
      const bit = Math.ceil(0.2 * R / h);
      const on = p.map((q) => (plain ? rest(q[0], q[1]) > 0 : smooth(E, q[0], q[1]) > 0.4 * some));
      let [a, b] = [on.indexOf(true), on.lastIndexOf(true)];
      if (a < 0) return false;
      for (let k = a; k >= Math.max(0, on.indexOf(true) - bit); k--) { a = k; if (bare(...p[k])) break; }
      for (let k = b; k < Math.min(p.length, on.lastIndexOf(true) + bit); k++) { b = k; if (bare(...p[k])) break; }
      p = p.slice(a, b + 1);
      if (p.length < 2) return false;
      if (!clear(...p[0])) lead = comeOn(p);
    }
    if (lead) start = at(lead, 0);
    else if (clear(...p[0])) start = p[0];
    else {
      const q = clearNear(...p[0], 1.02 * E0);
      if (q) { start = q; lead = { x0: q[0], y0: q[1], x1: p[0][0], y1: p[0][1] }; }
    }
    if (start) goTo(start); else if (smooth(E, ...p[0]) < 1.02 * E0) { items.push({ k: 'down', x: p[0][0], y: p[0][1] }); stats.down += 1; } else return false;
    const was = doubt;
    return cut(p, lead, run.closed) > 1 || doubt < was;
  };

  const from = o.start || [X0 + nx * h / 2, Y0 + ny * h / 2];
  const near = (q) => { const a = pos || from; return hypot(q[0] - a[0], q[1] - a[1]); };
  const stale = (q) => dull.some((d) => hypot(d[0] - q[0], d[1] - q[1]) < 3 * h);
  /** the next stretch: near, and worth it. First beside the last way; all over only when there is nothing whole there */
  const best = () => {
    const near1 = fresh && 2 * (fresh[1] - fresh[0]) * (fresh[3] - fresh[2]) < (box[1] - box[0]) * (box[3] - box[2]) ? bestIn(fresh) : null;
    return near1 && !near1.s.short && near1.s.e >= 0.4 * E0 ? near1 : bestIn(box);
  };
  const bestIn = (part) => {
    let b = null;
    for (const r of edges(free, open, part)) for (const s of stretches(r, some)) {
      const q = s.closed ? s.p.reduce((m, v) => (near(v) < near(m) ? v : m)) : s.first;
      if (stale(q)) continue;
      const v = near(q) + (s.e < 0.4 * E0 ? 6 * R : 0);
      if (!b || v < b.v) b = { v, s, q };
    }
    return b;
  };
  while (still > 0) {
    if (stats.passes > 4000) return null;
    const b = best();
    if (b) { if (!goAlong(b.s, false)) dull.push(b.q); continue; }
    // metal nothing has got to yet: down into the middle of it
    let [c, v] = [-1, 0];
    for (let k = 0; k < N; k++) if (room[k] >= 0 && E[k] >= E0) { const d = Math.min(room[k], 2 * R) - 0.02 * near([X0 + (k % nx + 0.5) * h, Y0 + (Math.floor(k / nx) + 0.5) * h]); if (c < 0 || d > v) { c = k; v = d; } }
    if (c < 0) break;
    const [x, y] = [X0 + (c % nx + 0.5) * h, Y0 + (Math.floor(c / nx) + 0.5) * h], r = Math.min(0.9 * R, room[c], g.exact(x, y));
    if (r < 0.16 * R || r < 2 * h || E[c] < 0.5 * under.all) { if (!o.leave) return null; giveUp(x, y); continue; }             // no room to go down in
    items.push({ k: 'helix', x, y, r });
    stats.helix += 1;
    for (let i = 0, n = Math.ceil(TAU * r / (0.7 * h)); i < n; i++) take(x + r * Math.cos(TAU * i / n), y + r * Math.sin(TAU * i / n));
    take(x, y);
    changed([x - r, x + r, y - r, y + r]);
    pos = [x + r, y];
    leave();
    if (!pos) return null;
  }
  const boxes = o.leave || [], inBoxes = (x, y) => touchesLeft(boxes, x, y);
  // slivers that fell between two ways: along curves over all of it, wherever something may be left
  if (doubt > 0) {
    let deep = 0;
    for (let c = 0; c < N; c++) if (room[c] > deep) deep = room[c];
    for (let lev = Math.floor(deep / (0.8 * R)) * 0.8 * R; lev > -1e-9 && doubt > 0; lev -= 0.8 * R) {
      const f = (c) => Math.max(-2 * h, room[c] - lev), over1 = new Uint8Array(N);
      for (let c = 0; c < N; c++) over1[c] = room[c] > lev ? 1 : 0;
      const all = edges(f, over1);              // (these do not move: only what is left on them does)
      for (let n = 0; n < 200 && doubt > 0; n++) {
        let b = null;
        for (const r of all) { r.e = r.x.map((x, i) => rest(x, r.y[i])); for (const s of stretches(r, 0.5)) { const q = s.first || s.p[0]; if (!stale(q) && (!b || near(q) < b.v)) b = { v: near(q), s, q }; } }
        if (!b) break;
        if (!goAlong(b.s, true)) dull.push(b.q);
      }
    }
  }
  if (doubt > 0 && o.leave) {
    // what stands is said by its places: another way takes that
    const known = new Uint8Array(N);
    for (let c0 = 0; c0 < N; c0++) {
      if (!maybe[c0] || known[c0] || reach[c0] >= R - 2 * h) continue;
      const list = [c0], b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      known[c0] = 1;
      for (let n = 0; n < list.length; n++) { const c = list[n], x = X0 + (c % nx + 0.5) * h, y = Y0 + (Math.floor(c / nx) + 0.5) * h; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); for (const q of [c - 1, c + 1, c - nx, c + nx, c - nx - 1, c - nx + 1, c + nx - 1, c + nx + 1]) if (q >= 0 && q < N && maybe[q] && !known[q]) { known[q] = 1; list.push(q); } }
      // (some squares by themselves are what the way along the wall takes with it)
      if (list.length * h * h > 0.03 * R * R) { const m = R + 1.5 * h; boxes.push({ x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m, m, at: list.map((c) => [X0 + (c % nx + 0.5) * h, Y0 + (Math.floor(c / nx) + 0.5) * h]) }); }
    }
  } else if (doubt > 0) for (let c = 0; c < N; c++) if (maybe[c] && reach[c] < R - 2 * h) stats.left += 1;
  if (stats.left > 2) return null;
  // The rings go down there at full depth, so all that is left for them has to be a sliver. Where the place is hardly wider than the cutter the map sees no way in for it,
  // and what stands there is not among what it had to clear (metal, above): a ring would go through all of it at once. Then no light way: layer by layer, as deep as a slot may be
  // (o.leave: in short stretches, so that only where it is so another way takes over)
  const loops = !o.leave ? o.rings || [] : (o.rings || []).flatMap((loop) => outside(loop, inBoxes, 0.3 * R)).flatMap((loop) => {
    const out = [];
    let now = [];
    for (const bit of inLengths(loop, 2 * R)) {
      if (!buried(bit)) { now.push(...bit); continue; }
      const q = bit.flatMap((e) => [0, 0.25, 0.5, 0.75, 1].map((t) => at(e, t))), m = 0.6 * R;
      boxes.push({ x0: least(q.map((v) => v[0])) - m, y0: least(q.map((v) => v[1])) - m, x1: most(q.map((v) => v[0])) + m, y1: most(q.map((v) => v[1])) + m });
      if (now.length) out.push(now);
      now = [];
    }
    if (now.length) out.push(now);
    return out;
  });
  if (!o.leave && loops.some(buried)) return null;
  for (const loop of loops) {
    const a = at(loop[0], 0), q = clearNear(...a, Infinity);
    if (q) { goTo(q); if (hypot(q[0] - a[0], q[1] - a[1]) > 1e-9) items.push({ k: 'cut', pieces: [{ e: { x0: q[0], y0: q[1], x1: a[0], y1: a[1] }, s: 1 }] }); } else items.push({ k: 'down', x: a[0], y: a[1] });
    items.push({ k: 'cut', pieces: loop.map((e) => ({ e, s: o.quick || 1 })) });
    pos = at(loop[loop.length - 1], 1);
    leave();
  }
  return { items, stats };
}

/** the same against the feed: it is the way through the mirrored region, seen in the mirror. Every turn, lead and spiral goes the other way round with it */
function seenInMirror(g, { against, ...o }) {
  const { nx, ny, cell } = g, across = (map) => { const out = map.slice(); for (let j = 0; j < ny; j++) out.subarray(j * nx, (j + 1) * nx).reverse(); return out; };
  const over = (e) => (e.r ? { ...e, cx: -e.cx, a0: Math.PI - e.a0, sw: -e.sw } : { ...e, x0: -e.x0, x1: -e.x1 }), rings = (o.rings || []).map((l) => turned(l, { against }).map(over));
  const way = lightWay({ ...g, X0: -(g.X0 + nx * cell), metal: across(g.metal), room: across(g.room), exact: (x, y) => g.exact(-x, y) }, { ...o, rings, ...(o.start ? { start: [-o.start[0], o.start[1]] } : {}) });
  return way && { ...way, items: way.items.map((it) => ({ ...it, ...(it.x === undefined ? {} : { x: -it.x }), ...(it.pts ? { pts: it.pts.map(([x, y]) => [-x, y]) } : {}), ...(it.pieces ? { pieces: it.pieces.map(({ e, s }) => ({ e: over(e), s })) } : {}), ...(it.k === 'helix' ? { against } : {}) })) };
}

/** points as few lines and arcs, none further than tol from them; h: about how far they are apart */
export function drawn(pts, tol, h) {
  const out = [], n = pts.length;
  const line = (i, j) => {
    const [a, b] = [pts[i], pts[j]], dx = b[0] - a[0], dy = b[1] - a[1], l = hypot(dx, dy);
    if (l < 1e-9) return null;
    for (let k = i + 1; k < j; k++) { const u = pts[k][0] - a[0], v = pts[k][1] - a[1], s = (u * dx + v * dy) / l; if (Math.abs(u * dy - v * dx) / l > tol || s < -tol || s > l + tol) return null; }
    return { x0: a[0], y0: a[1], x1: b[0], y1: b[1] };
  };
  const arc = (i, j) => {
    if (j - i < 3) return null;
    const a = pts[i], m = pts[(i + j) >> 1], b = pts[j], d = 2 * ((m[0] - a[0]) * (b[1] - a[1]) - (m[1] - a[1]) * (b[0] - a[0]));
    if (Math.abs(d) < 1e-10) return null;
    const p = (m[0] - a[0]) ** 2 + (m[1] - a[1]) ** 2, q = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, x = a[0] + (p * (b[1] - a[1]) - q * (m[1] - a[1])) / d, y = a[1] + (q * (m[0] - a[0]) - p * (b[0] - a[0])) / d, r = hypot(a[0] - x, a[1] - y);
    if (r > 40 || r < 0.5 * h) return null;
    const a0 = Math.atan2(a[1] - y, a[0] - x);
    let [sw, last] = [0, a0];
    for (let k = i + 1; k <= j; k++) {
      if (Math.abs(hypot(pts[k][0] - x, pts[k][1] - y) - r) > tol) return null;
      const t = Math.atan2(pts[k][1] - y, pts[k][0] - x);
      let w = t - last;
      w = w > Math.PI ? w - TAU : w < -Math.PI ? w + TAU : w;
      if (sw && w * sw < 0 && Math.abs(w) * r > tol) return null;
      sw += w; last = t;
    }
    return Math.abs(sw) < 5.5 ? { cx: x, cy: y, r, a0, sw } : null;
  };
  // the longest that fits: twice as far each time, then back
  const longest = (i, fit) => {
    let [good, best, j] = [i, null, 1];
    for (; i + j < n; j *= 2) { const f = fit(i, i + j); if (f) { good = i + j; best = f; } else if (j > 4) break; }
    for (let a = good, b = Math.min(n - 1, i + j); a < b;) { const m = (a + b + 1) >> 1, f = fit(i, m); if (f) { a = m; good = m; best = f; } else b = m - 1; }
    return [good, best];
  };
  for (let i = 0; i < n - 1;) {
    const [a, l] = longest(i, line), [b, c] = longest(i, arc);
    if (c && b > a) { out.push(c); i = b; } else if (l) { out.push(l); i = a; } else i += 1;
  }
  return out;
}

/** a way as moves, layer by layer. o: {from: the metal's top, z, layer, gap, clear, ramp: slope, sure(x, y): the metal over from is gone} */
export function lightMoves(way, o) {
  const moves = [], go = pen(moves);
  let before = o.from;
  for (const z of layersOf(o.from, o.z, o.layer)) {
    const first = before === o.from, low = before + (first ? o.gap : 0.02);
    for (const it of way.items) {
      if (it.k === 'link') {
        go.up(z + LIFT);
        for (const p of it.pts.slice(1)) if (it.slow) { go.line(p[0], p[1], 'cut'); if (it.slow !== 1) moves[moves.length - 1].s = it.slow; } else go.over(p[0], p[1]);
        go.down(z, 'cut');
      } else if (it.k === 'cut') {
        for (const { e, s } of it.pieces) { const n = moves.length; go.along(e, 'cut'); if (s !== 1) for (let i = n; i < moves.length; i++) moves[i].s = s; }
      } else {
        if (go.pos) go.up(o.clear);
        if (it.k === 'up') continue;
        const k = it.against ? -1 : 1;
        go.over(it.x + k * (it.r || 0), it.y);
        // beside the block, where nothing of it should be: at a feed, for one that is a little bigger than it was said to be
        if (it.k === 'hop') { go.up(it.air || it.slow ? low : z + 0.02); go.down(z, 'cut'); continue; }
        if (first && o.sure && !o.sure(it.x, it.y)) go.down(before + 0.02, 'ramp'); else go.up(low);
        if (it.k === 'down') { go.down(z); continue; }
        const top = go.z, turns = Math.max(1, Math.ceil((top - z) / (o.ramp * TAU * it.r) - 1e-6)), e = { cx: it.x, cy: it.y, r: it.r, a0: k > 0 ? 0 : Math.PI, sw: k * TAU };
        for (let i = 1; i <= turns; i++) go.along(e, 'ramp', top + (z - top) * i / turns);
        go.along(e, 'ramp');
      }
    }
    go.up(o.clear);
    before = z;
  }
  return moves;
}

/** how long a path takes on this machine, in minutes: feed in inches a minute, shares of it by the moves' kinds */
export function minutesOf(moves, feed, shares, machine) {
  let [x, y, z] = [null, null, null];
  const list = [];
  for (const m of moves) {
    const [X, Y, Z] = [m.x ?? x, m.y ?? y, m.z ?? z], dz = z === null || Z === null ? 0 : Z - z, [dx, dy] = x === null || X === null ? [0, 0] : [X - x, Y - y], F = m.g ? feed * (shares[m.f] ?? 1) * (m.s ?? 1) : 0;
    let l = hypot(dx, dy);
    if (m.g > 1 && l) {
      const r = hypot(x - m.cx, y - m.cy), a = Math.atan2(y - m.cy, x - m.cx), b = Math.atan2(Y - m.cy, X - m.cx), side = m.g === 3 ? 1 : -1;
      let w = b - a;
      if (m.g === 3) while (w < 1e-9) w += TAU; else while (w > -1e-9) w -= TAU;
      const all = hypot(w * r, dz), k = Math.abs(w) * r / all, way = (t) => [-Math.sin(t) * side * k, Math.cos(t) * side * k, dz / all];
      list.push({ length: all, feed: F, radius: r, from: way(a), to: way(b) });
    } else {
      l = hypot(l, dz);
      if (l) { const way = [dx / l, dy / l, dz / l]; list.push({ length: l, feed: F, radius: 0, from: way, to: way }); }
    }
    [x, y, z] = [X, Y, Z];
  }
  return pathSeconds(list, machine).reduce((n, t) => n + t, 0) / 60;
}

// ---------------------------------------------------------------- the regions
/**
 * A region as a map for lightWay. o: {box: what the metal lies in, R, bite, off: how far the cutter's middle stays off what stands,
 *   solid(x, y): it stands here, near(x, y, most): exactly how far from that a place is, along(step, visit): places all along its
 *   walls, metal(x, y, e): there is metal to go here, or no further than e, inside(x, y): how far inside of where the cutter may be at all}
 * null: too big or too fine for a map
 */
export function regionMap(o) {
  const { box, R, off } = o, area = (box.x1 - box.x0) * (box.y1 - box.y0);
  // fine enough for the bite, and no more squares under the cutter than can be counted in a moment
  const h = Math.max(Math.min(R / 14, o.bite / 2.2), (TAU * area * R * R / 5e8) ** 0.25, Math.sqrt(area / 9e5));
  spend(20 * area / h / h);
  if (h > R / 7 || h > o.bite / 0.9) return null;
  const pad = Math.ceil(R / h) + 7, nx = Math.ceil((box.x1 - box.x0) / h) + 2 * pad, ny = Math.ceil((box.y1 - box.y0) / h) + 2 * pad;
  const X0 = (box.x0 + box.x1) / 2 - nx * h / 2, Y0 = (box.y0 + box.y1) / 2 - ny * h / 2, on = new Uint8Array(nx * ny), metal = new Uint8Array(nx * ny), room = new Float32Array(nx * ny);
  const stands = nx * ny > 5e4 && o.raster ? o.raster({ nx, ny, cx: h, cy: h, X0, Y0 }) : null;
  for (let j = 0, c = 0; j < ny; j++) for (let i = 0; i < nx; i++, c++) { const x = X0 + (i + 0.5) * h, y = Y0 + (j + 0.5) * h; if (o.solid(x, y, stands ? stands[c] === 1 : undefined)) on[c] = 1; else if (o.metal(x, y, h / 2)) metal[c] = 1; }
  o.along(h / 2, (x, y) => { const i = Math.floor((x - X0) / h), j = Math.floor((y - Y0) / h); if (i >= 0 && j >= 0 && i < nx && j < ny) on[j * nx + i] = 1; }, [X0, Y0, X0 + nx * h, Y0 + ny * h]);
  const away = distances(on, nx, ny, h);
  for (let j = 0, c = 0; j < ny; j++) for (let i = 0; i < nx; i++, c++) {
    const x = X0 + (i + 0.5) * h, y = Y0 + (j + 0.5) * h;
    room[c] = Math.min(Math.abs(away[c] - off) < 3 * h ? o.near(x, y, off + 5 * h) - off : Math.min(away[c], 1e3) - off, o.inside(x, y), (Math.min(i, j, nx - 1 - i, ny - 1 - j) - 2) * h);
  }
  return { nx, ny, cell: h, X0, Y0, metal, room, exact: (x, y) => o.near(x, y, Infinity) - off };
}

/** places all along walls, no more than step apart */
const alongWalls = (walls, step, visit) => { for (const w of walls) { const n = Math.max(1, Math.ceil(lengthOf(w) / step)); for (let i = 0; i <= n; i++) visit(...at(w, i / n)); } };

/** what a pocket is for a cutter in it, as regionMap() wants to know it: {solid, near, along, metal, inside, rim} */
function placeOf(p, o) {
  const R = o.tool / 2, off = R + o.fin, b = p.bounds, s = o.stock, open = p.open;
  const traced = p.traced && p.traced.yes, clamps = p.walls.filter((w) => w.clamp);
  const border = traced && (p.near.border || p.near), near = traced ? (x, y, most) => (p.solid(x, y) ? 0 : border(x, y, clamps.length ? Math.min(most, distance(clamps, x, y)) : most)) : (x, y) => (p.solid(x, y) ? 0 : distance(p.walls, x, y));
  // over an open side it comes in from the air, when the stock ends near there; else only as far as the rings go
  // or as far as the walls' cutter, when that is wider, wants to come down beside them
  const out = (r) => hangsOut(p, r, r), W = (o.next || 0) / 2, far = Math.max(out(off), W ? W + out(W) + 0.01 - R : 0), side = (is, over) => (!is ? 0 : over < 0.6 * o.tool ? over + 1.45 * R : far), rim = open ? { x0: side(open.x0, b.x0 - s.x0), x1: side(open.x1, s.x1 - b.x1), y0: side(open.y0, b.y0 - s.y0), y1: side(open.y1, s.y1 - b.y1) } : null;
  const beyond = (x, y) => x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1, mine = (x, y) => p.cells[p.cellAt(x, y)];
  const inside = !open ? () => Infinity : (x, y) => (!mine(x, y) ? -1 : !beyond(x, y) ? Infinity : Math.min(rim.x0 - (b.x0 - x), rim.x1 - (x - b.x1), rim.y0 - (b.y0 - y), rim.y1 - (y - b.y1)));
  const metal = (x, y, e) => x > s.x0 - e && x < s.x1 + e && y > s.y0 - e && y < s.y1 + e && (open || !beyond(x, y)) && !(o.nothing && o.nothing(x, y));
  return { solid: p.solid, raster: p.raster, near, along: (step, visit, within) => { alongWalls(traced ? clamps : p.walls, step, visit); if (traced) p.near.along(step, visit, within); }, metal, inside, rim };
}

/**
 * A pocket cleared like that, fin left on its walls: the moves, or null when it can't be (then rings do it: clearPath in part_pockets.js).
 * o: as clearPath's, and bite, layer: how deep at a time, stock: {x0, y0, x1, y1}, next: the diameter of the cutter for the walls,
 * nothing(x, y): the block is gone there, right through, since the side before
 */
export function lightPocket(p, o) {
  const R = o.tool / 2, off = R + o.fin, b = p.bounds, s = o.stock, open = p.open;
  let walls;
  try { walls = rings(p, fence(p, off, R), off); } catch { return null; }
  if (!walls.length) return null;
  const at1 = placeOf(p, o), { rim, near } = at1;
  const box = open ? { x0: Math.max(s.x0, p.box.x0 - rim.x0 - R), x1: Math.min(s.x1, p.box.x1 + rim.x1 + R), y0: Math.max(s.y0, p.box.y0 - rim.y0 - R), y1: Math.min(s.y1, p.box.y1 + rim.y1 + R) } : p.box;
  const g = regionMap({ ...at1, box, R, bite: o.bite, off });
  if (!g) return null;
  // the walls themselves once more at the end, exactly: the next cutter counts on them (not where the ring runs in the air)
  // (fence() keeps the ring there 0.001 further off than here: well between the two, or a last bit says whether it goes round in the air once more)
  const beside = off + (p.soft ? 1.2e-3 : 5e-4);
  const last = walls.flatMap((l) => { if (!open) return [l]; const runs = []; let now = null; for (const e of l) { const [x, y] = at(e, 0.5); if (near(x, y, off + 1e-2) < beside) { if (!now) runs.push(now = []); now.push(e); } else now = null; } return runs; });
  const z = o.floor ?? floorOf(p), way = lightWay(g, { R, bite: o.bite, up: o.clear - z, rings: last, quick: o.quick, against: o.against });
  if (!way) return null;
  setReached(p, off, walls);
  return lightMoves(way, { from: o.from, z, layer: o.layer, gap: o.gap, clear: o.clear, ramp: o.ramp, sure: o.sure });
}

/** the same for what is round a part */
function roundIt(p, o) {
  const s = o.stock, R = o.tool / 2, traced = p.traced && p.traced.yes;
  return { solid: p.solid, raster: p.raster, near: traced ? p.near : (x, y) => (p.solid(x, y) ? 0 : distance(p.walls, x, y)), along: (step, visit, within) => (traced ? p.near.along(step, visit, within) : alongWalls(p.walls, step, visit)),
    metal: (x, y, e) => x > s.x0 - e && x < s.x1 + e && y > s.y0 - e && y < s.y1 + e && !(o.made && o.made(x, y, 0)), inside: (x, y) => (p.outside(x, y) ? 1.45 * R - outOf(s, x, y) : -1) };
}

/**
 * What is round a part cleared like that, fin left on it: the moves, or null (then outlinePath in part_outline.js does it).
 * o: as outlinePath's, and bite, layer, quick. Where tabs stay, the last of it is cut in the usual way
 */
export function lightOutline(p, o) {
  const R = o.tool / 2, off = R + o.fin, s = o.stock, b = p.box, z = o.tabs ? o.tabTop : p.z;
  if (o.from - z < 0.3 * o.tool) return null;
  let walls;
  try { walls = rings(p, p, off); } catch { return null; }
  // out of a big block a lane round the part's box, wide enough for the chips; else all there is, in from the air
  const lane = off + 0.4 * o.tool, wide = lane - 0.003, inside = o.frame ? (x, y) => (p.outside(x, y) ? wide - outOf(b, x, y) : -1) : (x, y) => (p.outside(x, y) ? 1.45 * R - outOf(s, x, y) : -1);
  const box = o.frame ? { x0: Math.max(s.x0, b.x0 - wide - R), y0: Math.max(s.y0, b.y0 - wide - R), x1: Math.min(s.x1, b.x1 + wide + R), y1: Math.min(s.y1, b.y1 + wide + R) } : s;
  const g = regionMap({ ...roundIt(p, o), box, R, bite: o.bite, off, inside });
  if (!g) return null;
  const last = walls.flatMap((l) => runsOf(l, (x, y) => outOf(s, x, y) < R - 1e-3 && !(o.made && o.made(x, y, R)), 0.04).map((r) => r.pieces));
  // the lane's outer side too, exactly as wide as outlinePath() cuts its slot: that goes on under it round the tabs, and comes down at rapid along this side
  if (o.frame) { const c = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]; last.unshift(c.flatMap(([x, y], i) => { const [u, v] = c[(i + 1) % 4], a = (i - 1) * Math.PI / 2; return [{ cx: x, cy: y, r: lane, a0: a - Math.PI / 2, sw: Math.PI / 2 }, { x0: x + lane * Math.cos(a), y0: y + lane * Math.sin(a), x1: u + lane * Math.cos(a), y1: v + lane * Math.sin(a) }]; })); }
  const way = lightWay(g, { R, bite: o.bite, up: o.clear - z, rings: last, quick: o.quick, against: o.against });
  if (!way) return null;
  const moves = lightMoves(way, { from: o.from, z, layer: o.layer, gap: o.gap, clear: o.clear, ramp: o.ramp });
  if (o.tabs) for (const m of outlinePath(p, { ...o, from: z })) moves.push(m.f === 'cut' ? { ...m, f: 'ring' } : m);
  return moves;
}

/** does the cutter touch any of what is left when its middle is here: boxes of lightWay()'s o.leave, m: how far from such a square is still beside it */
const touchesLeft = (left, x, y) => left.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && (!b.at || b.at.some((q) => (q[0] - x) ** 2 + (q[1] - y) ** 2 < b.m * b.m)));
/** a way in bits of about this length */
function inLengths(pieces, long) {
  const out = [];
  let [now, l] = [[], 0];
  for (const e of pieces) {
    const n = Math.max(1, Math.ceil(lengthOf(e) / long));
    for (let i = 0; i < n; i++) { const q = n > 1 ? pieceOf(e, i / n, (i + 1) / n) : e; now.push(q); l += lengthOf(q); if (l >= long) { out.push(now); now = []; l = 0; } }
  }
  if (now.length) out.push(now);
  return out;
}
/** the stretches of a way that are not in(x, y) */
function outside(pieces, inside, step) {
  const out = [];
  let now = [];
  for (const long of pieces) {
    const n = Math.max(1, Math.ceil(lengthOf(long) / step));
    for (let i = 0; i < n; i++) {
      const e = n > 1 ? pieceOf(long, i / n, (i + 1) / n) : long;
      if ([0, 0.5, 1].some((t) => inside(...at(e, t)))) { if (now.length) out.push(now); now = []; } else now.push(e);
    }
  }
  if (now.length) out.push(now);
  return out;
}
/** a way in stretches, none bigger than side by side */
function stretches(pieces, side) {
  const out = [];
  let box = null, now = [];
  for (const long of pieces) {
    const n = Math.max(1, Math.ceil(lengthOf(long) / (0.4 * side)));
    for (let i = 0; i < n; i++) {
      const e = n > 1 ? pieceOf(long, i / n, (i + 1) / n) : long, q = [0, 0.25, 0.5, 0.75, 1].map((t) => at(e, t)), b = [least(q.map((v) => v[0])), least(q.map((v) => v[1])), most(q.map((v) => v[0])), most(q.map((v) => v[1]))];
      const all = box && [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])];
      if (all && (all[2] - all[0] > side || all[3] - all[1] > side)) { out.push(now); now = []; box = b; } else box = all || b;
      now.push(e);
    }
  }
  if (now.length) out.push(now);
  return out;
}
/**
 * What a bigger cutter left in corners and narrow parts, of a pocket or round a part, taken out in the same light way: the moves, or null
 * (then wallPath in part_pockets.js does it in rings, layer by layer). There is none of it: no moves.
 * o: as wallPath's, and bite, layer, quick, stock
 */
export function lightRest(p, o) {
  const R = o.tool / 2, off = R + o.fin, B = o.rough / 2, moves = [];
  if (o.tabs || floorOf(p) > o.from - 0.3 * o.tool) return null;
  let was, runs;
  try { was = leftBy(p, o); runs = was.runs(off); } catch { return null; }
  // the places, those near each other together
  // The map of a place has to be fine enough for the slice. What a bigger cutter left between the teeth of a gear hangs together all the way round, and on one map of the whole wheel a thin cutter's
  // slice was no two squares wide: so a long run is taken in stretches, and places are only joined as long as their map stays fine
  const fine = 1.25 * Math.min(R / 14, o.bite / 2.2), most1 = Math.min(9e5 * fine ** 2, 5e8 * fine ** 4 / (TAU * R * R)), side = Math.max(6 * R, Math.sqrt(most1) - 2 * B - 0.01);
  runs = runs.flatMap((r) => stretches(r.pieces, side).map((pieces) => ({ ...r, pieces })));
  let spots = runs.map((r) => { const q = r.pieces.flatMap((e) => [0, 0.25, 0.5, 0.75, 1].map((t) => at(e, t))), x = q.map((v) => v[0]), y = q.map((v) => v[1]); return { runs: [r], x0: least(x) - B, x1: most(x) + B, y0: least(y) - B, y1: most(y) + B }; });
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < spots.length && !again; i++) for (let j = i + 1; j < spots.length; j++) {
      const [a, b] = [spots[i], spots[j]];
      if (a.x0 > b.x1 || b.x0 > a.x1 || a.y0 > b.y1 || b.y0 > a.y1 || (Math.max(a.x1, b.x1) - Math.min(a.x0, b.x0)) * (Math.max(a.y1, b.y1) - Math.min(a.y0, b.y0)) > most1) continue;
      spots[i] = { runs: [...a.runs, ...b.runs], x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) };
      spots.splice(j, 1);
      again = true;
      break;
    }
  }
  const place = p.outline ? roundIt(p, o) : placeOf(p, o), reach = was.reach.flat().map(withBox);
  // gone is all that lies under the big one somewhere
  const B1 = justOver(B), stands = (x, y) => (!reach.length || !within(reach, x, y, B1)) && (place.near(x, y, B + o.fin + 1e-3) < B + o.fin || !was.went(x, y));
  // (where a place ends in the middle of the metal its cutter stays in it, and what it touches beyond is known too)
  const apart1 = spots.some((a, i) => spots.some((b, j) => i < j && !(a.x0 > b.x1 || b.x0 > a.x1 || a.y0 > b.y1 || b.y0 > a.y1)));
  const leave = [], done = [], rim = 0.5 * R;                     // (what lies in a place that was cleared before is gone, but for its very rim)
  for (const s of spots) {
    const wide = apart1 ? { x0: s.x0 - R, y0: s.y0 - R, x1: s.x1 + R, y1: s.y1 + R } : s;
    const g = regionMap({ ...place, box: wide, R, bite: o.bite, off, metal: (x, y, e) => place.metal(x, y, e) && (!apart1 || outOf(s, x, y) < R + 2 * e) && !done.some((q) => x > q.x0 + rim && x < q.x1 - rim && y > q.y0 + rim && y < q.y1 - rim) && stands(x, y), inside: (x, y) => Math.min(place.inside(x, y), (apart1 ? 0 : 0.6 * R) - outOf(s, x, y)) });
    if (!g) return null;
    done.push(s);
    const way = lightWay(g, { R, bite: o.bite, up: o.clear - floorOf(p), rings: s.runs.map((r) => r.pieces), quick: o.quick, against: o.against, gone: true, ...(o.usual && !o.against ? { leave } : {}) });
    if (!way) return null;
    moves.push(...lightMoves(way, { from: o.from, z: floorOf(p), layer: o.layer, gap: o.gap, clear: o.clear, ramp: o.ramp, sure: o.sure }));
  }
  // where there is no light way in, as at the bottom of a space hardly wider than the cutter: there alone in layers
  if (leave.length) moves.push(...o.usual((x, y) => touchesLeft(leave, x, y)).map((m) => (m.f === 'cut' ? { ...m, f: 'ring' } : m)));          // (at a slot's feed)
  return moves;
}

/**
 * What stands far over curved faces, taken off lightly: as deep as the edges allow first, then the shelves up its slope, each with all that
 * stands on it at once. The moves, or null (then bulkPath in part_surface.js does it). The map m's metal goes down with them.
 * bulk: bulkOver()'s; o: as bulkPath's, and bite, quick; layer: how deep at a time, ring: how deep in the usual way, where this one can't;
 * time(path): minutes that takes in the usual way, after(metal): minutes the ball needs for what is left over the curves
 */
export function lightBulk(bulk, m, o) {
  const R = o.tool / 2, lo = Math.max(bulk.lo, o.low), deep = bulk.hi - lo, moves = [], q = Math.max(1, Math.round(Math.min(R / 14, o.bite / 2.2) / m.cell)), h = q * m.cell;
  if (deep < 0.3 * o.tool || h > R / 7 || h > o.bite / 0.9) return null;
  const pad = Math.ceil(R / h) + 7, nx = Math.ceil(m.nx / q) + 2 * pad, ny = Math.ceil(m.ny / q) + 2 * pad, X0 = m.X0 - pad * h, Y0 = m.Y0 - pad * h, n = Math.ceil(deep / o.layer - 1e-6);
  const at1 = (i, j) => (Math.floor(j / q) + pad) * nx + Math.floor(i / q) + pad;
  for (let k = 0, top = bulk.hi; k < n; k++) {
    const down = bulk.hi - deep * (k + 1) / n, shelves = Math.max(1, Math.ceil((top - down) / o.stair - 1e-6));
    for (let s = 0; s < shelves; s++) {
      const z = down + (top - down) * s / shelves, on = new Uint8Array(nx * ny), todo = new Uint8Array(nx * ny), metal = new Uint8Array(nx * ny);
      let any = 0;
      for (let j = 0, c = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++, c++) {
        if (bulk.body[c] > z) { on[at1(i, j)] = 1; continue; }
        if (!(m.metal[c] > z + 0.003)) continue;
        metal[at1(i, j)] = 1;
        if (bulk.mark[c]) { todo[at1(i, j)] = 1; any += 1; }
      }
      if (any * m.cell * m.cell < 0.1 * R * R) continue;
      const away = from(m.shelf, `light ${m.id} ${z} ${h} ${pad}`, () => distances(on, nx, ny, h), nx * ny), want = distances(todo, nx, ny, h), room = new Float32Array(nx * ny);
      for (let j = 0, c = 0; j < ny; j++) for (let i = 0; i < nx; i++, c++) { if (on[c]) metal[c] = 0; room[c] = Math.min(Math.min(away[c], 1e3) - R - h / 2, 0.9 * R - want[c], (Math.min(i, j, nx - 1 - i, ny - 1 - j) - 2) * h, want[c] < R && !o.ok(X0 + (i + 0.5) * h, Y0 + (j + 0.5) * h) ? -h : 1e3); }
      if (!room.some((r) => r >= 0)) continue;                      // too narrow for it at this height
      const way = lightWay({ nx, ny, cell: h, X0, Y0, room, metal, exact: () => Infinity }, { R, bite: o.bite, up: o.clear - z, quick: o.quick, against: o.against });
      const usual = () => moves.push(...(bulkPath(bulk, m, { ...o, layer: o.ring, levels: [z] }) || []).map((e) => (e.f === 'cut' ? { ...e, f: 'ring' } : e)));
      if (!way) { usual(); continue; }
      const part = lightMoves(way, { from: top, z, layer: top - z, gap: 0.05, clear: o.clear, ramp: o.ramp });
      stampCuts(m.metal, m, [{ kind: 'bulk', tool: { diameter: o.tool }, at: [{ path: part }] }], Infinity);
      moves.push(...part);
      // the thin strips along what stays, which its coarser map keeps off: the ball would have to take them, unless that is sooner
      const n = moves.length, metal1 = m.metal.slice(), after = o.after(metal1);
      usual();
      if (moves.length > n && o.time(moves.slice(n)) > after - o.after(m.metal)) { moves.length = n; m.metal.set(metal1); }
    }
    top = down;
  }
  if (!moves.length) return null;
  overPart(moves, m, R, o);
  return moves;
}
