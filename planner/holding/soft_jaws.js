// soft_jaws.js - soft jaws for a holding whose piece has no two flat sides to grip (part_whole.js): two aluminum bars in the vise, with the piece's own shape cut into
// them right before it goes in. No page and no GPU here (tested with node --test). Lengths are inches, in the program of the holding that they are for.
//
// They are a holding of the same program, before the turn, and not a program of their own that is run some time before. Why: the vise's ordinary jaws have to be
// free for the holding before it, so jaws that were cut earlier would be taken out and put back, and then nobody knows where they are to a thousandth. Cut where
// they stand, with nothing moved between, the pocket is where the program's zero says it is: the piece sits in it and nothing has to be found.
//
// The bars stand on the vise's bed, one at each jaw, their ends at the stop, with a spacer low between them. The spacer lets the vise be tight while they are cut; without
// it the jaws have that much way left to close on the piece. Where the bars are matters little (the pocket is cut where it belongs, and their top is faced first), so the
// zero that follows from the vise's stop, jaw and bed is good enough for them. They only must not move along the jaws between the cut and the clamping.
//
//   planJaws(res, setup, piece, o)  -> {shape} or {why}: what the bars are like, and what is cut into them. shape: {deep, top: Z of their finished top, floor: Z of the pocket's, raw: their top as they go in,
//        bottom, jaws: 'X' | 'Y': which way they close, at: [the lower bar's outer face, the higher one's], along: [from, to], bar: [long, high, thick], gap: the spacer's width, low: how high the spacer may be,
//        loops: the pocket's outline, lines and arcs, corners: [[x, y]], the sharp ones, holes: [[x, y]]: the middles of the round holes that open them, r: how wide those are}
//   jawsPart(shape, units)          -> the bars as a part for makeProgram(), with one setup, SETUP. (The gap between them is not in it: cutting air there is no harm)
//   cornersOpen(shape, paths)       -> has a cutter really been all along the part's outline, and in every sharp corner of it? paths: makeProgram()'s of the bars
//   goesIn(shape, heights, piece)   -> how far the piece is from sitting down in the jaws as they were cut; 0: it does
//   intoBars(shape, heights)        -> {wall, floor}: how far the holding that the jaws are for cuts into them
//   barsMesh(shape, {side})         -> [x, y, z, nx, ny, nz, ...]: triangles of both bars, with the pocket, for the 3D view; side: 0 or 1: only the one that is lower or higher along the jaws
import { viewOf, follow } from '../pockets/part_pockets.js';
import { turnBetween } from '../sides/part_sides.js';
import { blankSetup, otherFace } from '../part_geom.js';
import { offsetLoops, traceLoops, isArc, at, heading, lengthOf, distance, withBox } from '../pockets/part_offset.js';
import { heightsAt } from '../holes/part_holes.js';
import { barsBox, gapCut } from './jaws_block.js';
import { hypot } from '../length.js';
export { barsBox, gapCut };

export const SETUP = 'soft jaws';
/** what stands in front of the names of their cuts, and of the face in what is left out: 'J-Z' */
export const jawsFace = (face) => `J${face}`;
const BIGGER = 0.0012;             // the pocket, all round
const WALL = 0.4;                  // the least that stands behind the pocket
const FACED = 0.05;                // comes off their top
const HOLDS = 0.1;                 // so much of a straight side at least has to touch (or nearly all that is in the jaws, where that is less)
const LEAST = 0.075;               // the least that a piece sits in them
const TAU = 2 * Math.PI;

// ------------------------------------------------------------------ outlines
/** a closed curve as points, counterclockwise as it runs; arcs in steps of a few degrees */
export function drawn(loop, most = 0.06) {
  const out = [];
  for (const e of loop) { const n = isArc(e) ? Math.max(2, Math.ceil(Math.abs(e.sw) / Math.min(most, Math.max(0.01, Math.sqrt(8e-4 / e.r))))) : 1; for (let i = 0; i < n; i++) out.push(at(e, i / n)); }
  return out;
}
const areaOf = (pts) => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
function within(pts, x, y) {
  let on = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) { const [a, b] = [pts[i], pts[j]]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) on = !on; }
  return on;
}
/** is a place inside one of these outlines */
export const insideOf = (loops) => { const all = loops.map((l) => inRows(drawn(l))); return (x, y) => all.some((is) => is(x, y)); };
/** within() for many places: only the sides that reach over a place's height are looked at */
function inRows(pts) {
  const n = pts.length;
  if (n < 24) return (x, y) => within(pts, x, y);
  let [y0, y1] = [Infinity, -Infinity];
  for (const p of pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  const N = Math.min(400, n), high = (y1 - y0) / N || 1, row = (y) => Math.max(0, Math.min(N - 1, Math.floor((y - y0) / high))), rows = Array.from({ length: N }, () => []);
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) { const [a, b] = [pts[i], pts[j]]; for (let r = row(Math.min(a[1], b[1])), e = row(Math.max(a[1], b[1])); r <= e; r++) rows[r].push(a[0], a[1], b[0], b[1]); }
  const S = rows.map((r) => Float64Array.from(r));
  return (x, y) => {
    if (y < y0 || y > y1) return false;
    const s = S[row(y)];
    let on = false;
    for (let k = 0; k < s.length; k += 4) if ((s[k + 1] > y) !== (s[k + 3] > y) && x < (s[k + 2] - s[k]) * (y - s[k + 1]) / (s[k + 3] - s[k + 1]) + s[k]) on = !on;
    return on;
  };
}
/** only the outer ones: what is inside another is a hole of the part, and the jaws have nothing there */
function outer(loops) {
  const all = loops.map((l) => ({ l, pts: drawn(l) })).filter((q) => Math.abs(areaOf(q.pts)) > 1e-3);
  return all.filter((q) => !all.some((o) => o !== q && Math.abs(areaOf(o.pts)) > Math.abs(areaOf(q.pts)) && within(o.pts, ...q.pts[0]))).map((q) => q.l);
}
export const outlineBox = (s) => boxOf(s.loops);
const boxOf = (loops) => { const all = loops.flatMap((l) => drawn(l)); return { min: [0, 1].map((a) => Math.min(...all.map((p) => p[a]))), max: [0, 1].map((a) => Math.max(...all.map((p) => p[a]))) }; };
/** a piece of an outline as another setup has it: turned over it runs the other way round */
function moved(e, { rows, shift }) {
  const put = (x, y) => [0, 1].map((i) => rows[i][0] * x + rows[i][1] * y + shift[i]);
  if (!isArc(e)) { const [p, q] = [put(e.x0, e.y0), put(e.x1, e.y1)]; return { x0: p[0], y0: p[1], x1: q[0], y1: q[1] }; }
  const [cx, cy] = put(e.cx, e.cy), det = rows[0][0] * rows[1][1] - rows[0][1] * rows[1][0], a = put(e.cx + Math.cos(e.a0), e.cy + Math.sin(e.a0));
  return { cx, cy, r: e.r, a0: Math.atan2(a[1] - cy, a[0] - cx), sw: Math.sign(det) * e.sw };
}

/** the outline of all places where is(x, y) says so, traced on a grid: it always closes, and is right to a few ten thousandths */
function traced(is, [x0, y0, x1, y1]) {
  const cell = Math.max(x1 - x0, y1 - y0) / 260, X0 = x0 - 2 * cell, Y0 = y0 - 2 * cell, nx = Math.ceil((x1 - x0) / cell) + 4, ny = Math.ceil((y1 - y0) / cell) + 4;
  return outer(traceLoops({ X0, Y0, nx, ny, cx: cell, cy: cell }, (i, j) => is(X0 + (i + 0.5) * cell, Y0 + (j + 0.5) * cell), is));
}
/** The outline with what a cutter of radius R leaves in its inside corners, `more` bigger all round: exact where its lines and arcs give that, else traced. null: neither */
function grown(walls, stands, box, R, more) {
  // (very many pieces are a part with rounded edges: tracing is quicker, and as good)
  const wide = walls.length < 300 ? offsetLoops(walls, R, stands) : { broken: true, loops: [] }, out = outer(wide.loops);
  if (!wide.broken && out.length) { const far = insideOf(out), back = offsetLoops(out.flat(), R - more, (x, y) => !far(x, y)), own = outer(back.loops); if (!back.broken && own.length) return own; }
  const near = traced(stands, box);
  if (!near.length) return null;
  const at1 = near.flat().map(withBox), here = insideOf(near), all = traced((x, y) => here(x, y) || distance(at1, x, y, R) < R, box.map((v, i) => v + (i < 2 ? -R : R)));
  if (!all.length) return null;
  const at2 = all.flat().map(withBox), far = insideOf(all), own = traced((x, y) => far(x, y) && distance(at2, x, y, R) >= R - more, box);
  return own.length ? own : null;
}
/** The pocket's outline for a piece that sits so deep: all that the part has there, seen from above, with what a cutter of radius R has left in its inside corners, a hair bigger, and drilled out
 *  where a round cutter would leave metal in a corner. {loops, relief, r} or {why} */
function pocketFor(res, setup, deep, R, more) {
  const under = blankSetup(res, otherFace(setup.face)), v = viewOf(res, under), z = v.topZ - deep, size = Math.min(v.X1 - v.X0, v.Y1 - v.Y0), box = [v.X0, v.Y0, v.X1, v.Y1];
  const own = grown(v.wallsOver(z), v.standsOver(z), box, R, BIGGER);
  if (!own) return { why: "its outline can't be followed" };
  const r = (size > 1.5 ? 0.16 : size > 0.75 ? 0.08 : 0.05) * more, sharp = cornersOf(own, r), here = insideOf(own), holes = sharp.map((p) => inwards(p, 0.8 * r, here));
  let loops = own;
  if (sharp.length) { loops = traced((x, y) => here(x, y) || holes.some(([a, b]) => hypot(x - a, y - b) < r), box.map((w, i) => w + (i < 2 ? -r : r))); if (!loops.length) return { why: "its corners can't be drilled out" }; }
  const turn = turnBetween(res, under, setup);
  return { loops: loops.map((l) => l.map((e) => moved(e, turn))), sides: own.map((l) => l.map((e) => moved(e, turn))), ...Object.fromEntries(Object.entries({ corners: sharp, holes }).map(([k, all]) => [k, all.map(([x, y]) => [0, 1].map((i) => turn.rows[i][0] * x + turn.rows[i][1] * y + turn.shift[i]))])), r, v, turn };
}
/** So far in from a corner, along the middle of it. (A round hole right on the corner is open to the pocket by only 0.7 of its width: no cutter that is worth anything gets through there, and some corners stayed shut) */
function inwards([x, y], far, here) {
  let [u, w] = [0, 0];
  for (let i = 0; i < 64; i++) { const a = (i + 0.5) / 64 * TAU, [c, d] = [Math.cos(a), Math.sin(a)]; if (here(x + 0.25 * far * c, y + 0.25 * far * d)) { u += c; w += d; } }
  const l = hypot(u, w);
  return l < 1e-6 ? [x, y] : [x + far * u / l, y + far * w / l];
}
/** where an outline bends outward so sharply that a cutter of radius r leaves metal in it: [[x, y], ...] */
function cornersOf(loops, r) {
  const out = [];
  for (const loop of loops) {
    const way = areaOf(drawn(loop)) > 0 ? 1 : -1, n = loop.length;
    loop.forEach((e, i) => {
      const next = loop[(i + 1) % n], bend = (h, g) => way * Math.atan2(h[0] * g[1] - h[1] * g[0], h[0] * g[0] + h[1] * g[1]);
      // (a sharp corner of the part comes as an arc that is hardly there, or as a bend between two pieces)
      if (isArc(e) && e.r < 0.6 * r && Math.sign(e.sw) === way && Math.abs(e.sw) > 0.35 && n > 1) out.push(at(e, 0.5));
      if (n > 1 && bend(heading(e, 1), heading(next, 0)) > 0.35) out.push(at(e, 1));
    });
  }
  return out.filter((p, i) => !out.slice(0, i).some((q) => hypot(p[0] - q[0], p[1] - q[1]) < 0.5 * r));
}
/** how much of the outline, the round holes in its corners aside, has a straight side of the part behind it, HOLDS high or more: 0 to 1 */
function straight(p, deep) {
  const { v } = p, z0 = v.topZ - deep, inv = p.turn;                 // (turned over: rows * p + shift, its own way back)
  const back = (x, y) => [0, 1].map((i) => inv.rows[0][i] * (x - inv.shift[0]) + inv.rows[1][i] * (y - inv.shift[1]));
  let [n, good] = [0, 0];
  for (const loop of p.sides) {
    const inside = insideOf([loop]);
    for (const e of loop) for (let k = Math.max(1, Math.round(lengthOf(e) / 0.05)), i = 0; i < k; i++) {
      const q = at(e, (i + 0.5) / k), a = at(e, Math.max(0, (i + 0.4) / k)), l = hypot(q[0] - a[0], q[1] - a[1]) || 1, side = [-(q[1] - a[1]) / l, (q[0] - a[0]) / l], s = inside(q[0] + side[0] * 0.004, q[1] + side[1] * 0.004) ? 1 : -1;
      const [x, y] = back(q[0] + s * side[0] * 0.006, q[1] + s * side[1] * 0.006), zs = heightsAt(v.tri, x, y).slice().sort((c, d) => c - d);
      let high = 0;
      for (let j = 0; j + 1 < zs.length; j += 2) high = Math.max(high, Math.min(zs[j + 1], v.topZ) - Math.max(zs[j], z0));
      n += 1;
      if (high > Math.min(HOLDS, 0.9 * deep)) good += 1;
    }
  }
  return n ? good / n : 0;
}

// ------------------------------------------------------------------ the bars
/** o: {vise: cleanVise()'s, prefer: 'X' | 'Y': as the piece was held before, R: the radius of the biggest cutter that went round it, relief: how many times as wide as usual the corners are drilled out, reach: how deep it may sit at the most so that the way round it still meets the one from the other side, mm, len(v): a length in words} */
export function planJaws(res, setup, piece, { vise, prefer = 'Y', R = 0.375, relief = 1, mm = false, reach = Infinity, len = (v) => `${+v.toFixed(3)} in` }) {
  const under = blankSetup(res, otherFace(setup.face)), v = viewOf(res, under), turn = turnBetween(res, under, setup), low = turn.rows[2][2] * v.topZ + turn.shift[2], tall = v.topZ - v.bottom, size = Math.min(v.X1 - v.X0, v.Y1 - v.Y0);
  // (a quarter of its height, more for a wide one: it is pushed at its rim)
  // (deeper than the other side has cut round it, a web of the block would stay all round: then in finer steps, but no less than LEAST: what sits in them like that comes out)
  const usual = mm ? 1 / 25.4 : 1 / 16, less = reach < 2 * usual && reach >= LEAST, step = less ? usual / 2 : usual, least = less ? LEAST : 2 * usual, far = reach < least ? Infinity : reach, most = Math.min(0.75, 0.5 * tall, far), first = Math.min(Math.floor(most / step + 1e-6), Math.max(Math.ceil(least / step - 1e-6), Math.round(Math.min(0.3125, Math.max(0.125, tall / 4, size / 16)) / step))) * step;
  if (first < least - 1e-9) return { why: 'it is too thin' };
  let pocket = null, deep = 0, why = 'it is too thin';
  for (let d = first; d <= most + 1e-9; d += step) {
    const p = pocketFor(res, setup, d, R, relief);
    if (p.why) { why = p.why; continue; }
    if (straight(p, d) < 0.4) { why = 'it has no straight side that they could hold'; continue; }
    [pocket, deep] = [p, d];
    break;
  }
  if (!pocket) return { why };
  // (what is held is narrower than what hangs over it, as with a hub under a plate: deeper, as far as it goes straight on and a little stays free under the plate)
  const same = (p, q) => { const [a, b] = [boxOf(p.loops), boxOf(q.loops)]; return p.loops.length === q.loops.length && [0, 1].every((i) => Math.abs(a.min[i] - b.min[i]) < 2e-3 && Math.abs(a.max[i] - b.max[i]) < 2e-3); };
  const first1 = boxOf(pocket.loops), hangs = Math.max(v.X1 - v.X0 - first1.max[0] + first1.min[0], v.Y1 - v.Y0 - first1.max[1] + first1.min[1]) > 0.5;
  for (let d = deep + step; hangs && d <= Math.min(0.75, 0.7 * tall, far) + 1e-9; d += step) {
    const [p, on] = [pocketFor(res, setup, d, R, relief), pocketFor(res, setup, d + 0.05, R, relief)];
    if (p.why || on.why || !same(p, pocket) || !same(on, pocket) || straight(p, d) < 0.4) break;
    [pocket, deep] = [p, d];
  }
  const box = boxOf(pocket.loops), up = (x, s) => Math.ceil(x / s - 1e-6) * s, [Q, S, G] = mm ? [10 / 25.4, 20 / 25.4, 5 / 25.4] : [0.25, 0.5, 0.125];
  for (const jaws of [prefer, prefer === 'Y' ? 'X' : 'Y']) {
    const a = jaws === 'Y' ? 1 : 0, b = 1 - a, wide = box.max[a] - box.min[a], thick = Math.max(up(WALL + 0.25, Q), Math.min(up(WALL + 0.3 * wide, Q), Math.floor((wide + 2 * WALL) / 2 / Q) * Q));
    const gap = Math.max(up(0.25, G), up(wide + 2 * WALL - 2 * thick, G)), all = 2 * thick + gap, mid = (box.min[a] + box.max[a]) / 2, long = up(box.max[b] - box.min[b] + 1, S), at0 = (box.min[b] + box.max[b]) / 2;
    if (all > vise.open + 1e-6) { why = `the bars with it take ${len(all)} and the vise opens ${len(vise.open)}`; continue; }
    const top = low + deep, high = up(vise.high + 0.25, Q), raw = top + FACED;
    return { shape: { deep, top, floor: low, raw, bottom: raw - high, jaws, at: [mid - all / 2, mid + all / 2], along: [at0 - long / 2, at0 + long / 2], bar: [long, high, thick], gap, low: Math.floor((high - FACED - deep - 0.25) / G) * G, loops: pocket.loops.map((l) => l.map(tidy)), corners: pocket.corners.map((p) => p.map((v) => +v.toFixed(6))), holes: pocket.holes.map((p) => p.map((v) => +v.toFixed(6))), r: +pocket.r.toFixed(4) } };
  }
  return { why };
}
const tidy = (e) => Object.fromEntries(Object.entries(isArc(e) ? { cx: e.cx, cy: e.cy, r: e.r, a0: e.a0, sw: e.sw } : { x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1 }).map(([k, v]) => [k, +v.toFixed(7)]));
/** how the vise holds them, as inVise() says it of a piece: they stand on its bed */
export function barsHeld(s, vise) {
  const a = s.jaws === 'Y' ? 1 : 0, on = [0, 0, s.bottom];
  on[a] = s.at[vise.fixed === 'back' ? 1 : 0];
  on[1 - a] = s.along[vise.stop === 'left' ? 0 : 1];
  return { kind: 'vise', jaws: s.jaws, grip: vise.high, at: [...s.at], long: s.bar[0], from: s.along[0], to: s.along[1], open: s.at[1] - s.at[0], lies: { z: s.bottom, share: 1, holds: true }, parallels: 0, touch: { at: on, flat: [true, true, true] }, stop: vise.stop, fixed: vise.fixed, wide: vise.wide, high: vise.high };
}
/** the bars, the spacer and what to do with them, in words. len(v): a length in words */
export function jawsWords(s, len) {
  const [long, high, thick] = s.bar.map((v) => len(v)), way = s.jaws === 'Y' ? 'front to back' : 'left to right';
  return { needs: `two aluminum bars, each ${long} long, ${high} high and ${thick} thick, and a spacer ${len(s.gap)} wide and no higher than ${len(s.low)}`,
    held: `Two aluminum bars in the vise, closing ${way}, with a spacer ${len(s.gap)} wide between them. The part's shape is cut ${len(s.deep)} deep into them`,
    put: `Take the part out. Stand the two aluminum bars on the bed of the vise, one at each jaw, ${long} long, ${high} high, ${thick} thick, their ends at the stop. Lay the spacer, ${len(s.gap)} wide, low between them, and clamp, about as tight as the part will be.`,
    lay: 'Open the vise only a little, take the spacer out and clean the pocket. The bars must stay where they are. ',
    piece: `In the soft jaws just cut, ${len(s.deep)} deep. Its zero is theirs, so nothing has to be found` };
}

// ------------------------------------------------------------------ as a part
/** Everything between these lines and arcs, cut into strips where a point is: [[x0, x1, [y at x0, at x1] low, high], ...] for what `keep(inside which loops)` says stays. rings: [{id, pts}] */
function strips(rings, keep) {
  // (a strip ends where the pocket runs over a side of a bar, too)
  const sides = rings.filter((r) => r.id !== 'pocket').flatMap((r) => r.pts.map((p) => p[1])), over = rings.filter((r) => r.id === 'pocket').flatMap((r) => r.pts.flatMap((p, i) => { const q = r.pts[(i + 1) % r.pts.length]; return sides.filter((v) => (p[1] - v) * (q[1] - v) < 0).map((v) => p[0] + (q[0] - p[0]) * (v - p[1]) / (q[1] - p[1])); }));
  const xs = [...new Set([...rings.flatMap((r) => r.pts.map((p) => p[0])), ...over])].sort((a, b) => a - b).filter((x, i, all) => !i || x - all[i - 1] > 1e-7), out = [];
  const edges = rings.flatMap((r) => r.pts.map((p, i) => { const q = r.pts[(i + 1) % r.pts.length]; return p[0] < q[0] ? { id: r.id, a: p, b: q } : { id: r.id, a: q, b: p }; })).filter((e) => e.b[0] - e.a[0] > 1e-7), y = (e, x) => e.a[1] + (e.b[1] - e.a[1]) * (x - e.a[0]) / (e.b[0] - e.a[0]);
  for (let i = 1; i < xs.length; i++) {
    const [x0, x1] = [xs[i - 1], xs[i]], m = (x0 + x1) / 2, here = edges.filter((e) => e.a[0] < m && e.b[0] > m).map((e) => ({ e, y: y(e, m) })).sort((p, q) => p.y - q.y), on = {};
    for (let j = 0; j + 1 < here.length; j++) {
      on[here[j].e.id] = !on[here[j].e.id];
      if (here[j + 1].y - here[j].y > 1e-9 && keep(on)) out.push([x0, x1, [y(here[j].e, x0), y(here[j].e, x1)], [y(here[j + 1].e, x0), y(here[j + 1].e, x1)]]);
    }
  }
  return out;
}
const flat = (list, z, up) => list.flatMap(([x0, x1, lo, hi]) => { const p = [[x0, lo[0], z], [x1, lo[1], z], [x1, hi[1], z], [x0, hi[0], z]]; return (up ? [[0, 1, 2], [0, 2, 3]] : [[0, 2, 1], [0, 3, 2]]).map((t) => t.map((i) => p[i])); }).filter(([a, b, c]) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) > 1e-13);
const wall = (p, q, z0, z1) => [[[p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1]], [[p[0], p[1], z0], [q[0], q[1], z1], [p[0], p[1], z1]]];
const rectOf = (min, max) => [[min[0], min[1]], [max[0], min[1]], [max[0], max[1]], [min[0], max[1]]];

/** units: 'inch' | 'mm', those of the program; gap: with nothing between the bars, for the picture and to compare with */
export function jawsPart(s, units = 'inch', { gap = false } = {}) {
  const k = units === 'mm' ? 25.4 : 1, { min, max } = barsBox(s), rect = rectOf(min, max), rings = [{ id: 'bar', pts: rect }, ...s.loops.map((l) => ({ id: 'pocket', pts: drawn(l, 0.03) }))], faces = [], verts = [], tris = [];
  const put = (list, more) => { faces.push({ type: 'PLANE', v: list.length * 3, t: list.length, ...more }); list.forEach((t, n) => { for (const p of t) verts.push(...p.map((v) => v * k)); tris.push(3 * n, 3 * n + 1, 3 * n + 2); }); };
  if (gap) { const a = s.jaws === 'Y' ? 1 : 0, lo = [...min], hi = [...max]; lo[a] = min[a] + s.bar[2]; hi[a] = max[a] - s.bar[2]; rings.push({ id: 'gap', pts: rectOf(lo, hi) }); }
  put(flat(strips(rings, (on) => on.bar && !on.pocket && !on.gap), s.top, true));
  put(flat(strips(rings, (on) => on.pocket && !on.gap), s.floor, true));
  put(flat(strips(rings.filter((q) => q.id !== 'pocket'), (on) => on.bar && !on.gap), s.bottom, false));
  rect.forEach((p, i) => put(wall(p, rect[(i + 1) % 4], s.bottom, s.top)));
  const inside = insideOf(s.loops);
  let area = 0;
  for (const l of s.loops) {
    area += Math.abs(areaOf(drawn(l)));
    for (const e of l) {
      const pts = [...drawn([e], 0.03), at(e, 1)], m = at(e, 0.5), list = pts.slice(1).flatMap((q, i) => wall(q, pts[i], s.floor, s.top));
      put(list, isArc(e) ? { type: 'CYLINDER', radius: e.r * k, axis: [e.cx * k, e.cy * k, s.floor * k, 0, 0, 1], hole: inside(m[0] + (e.cx - m[0]) * 1e-3 / e.r, m[1] + (e.cy - m[1]) * 1e-3 / e.r) } : {});
    }
  }
  const box = { min: min.map((v) => v * k), max: [max[0], max[1], s.top].map((v) => v * k) }, full = [0, 1, 2].reduce((n, a) => n * (box.max[a] - box.min[a]), 1);
  return { units, volume: full - area * (s.top - s.floor) * k ** 3, bounds: box, faces, verts, tris, edges: [], threads: [], reams: [], engravings: [], setups: [{ name: SETUP, face: '+Z', origin: [0, 0, 0] }], holding: [], notes: [] };
}
/** both bars as they stand with their pocket cut; open: how far apart they are more than when they were cut (the one at the jaw that moves goes), fixed: 'back' | 'front' */
export function barsMesh(s, { side: only = null } = {}) {
  const a = s.jaws === 'Y' ? 1 : 0, box = barsBox(s), pocket = s.loops.map((l) => ({ id: 'pocket', pts: drawn(l) })), inside = insideOf(s.loops), out = [];
  const add = (list) => { for (const t of list) { const [p, q, r] = t, u = q.map((v, i) => v - p[i]), w = r.map((v, i) => v - p[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1; for (const c of t) out.push(...c, n[0] / l, n[1] / l, n[2] / l); } };
  for (const side of only === null ? [0, 1] : [only]) {
    const min = [...box.min], max = [...box.max];
    if (side) min[a] = max[a] - s.bar[2]; else max[a] = min[a] + s.bar[2];
    const rect = rectOf(min, max), rings = [{ id: 'bar', pts: rect }, ...pocket];
    add(flat(strips(rings, (q) => q.bar && !q.pocket), s.top, true));
    add(flat(strips(rings, (q) => q.bar && q.pocket), s.floor, true));
    // its own sides stand up to the pocket where that is open to them, so they are drawn in short pieces
    rect.forEach((p, i) => { const q = rect[(i + 1) % 4], n = Math.max(1, Math.ceil(hypot(q[0] - p[0], q[1] - p[1]) / 0.04)); for (let j = 0; j < n; j++) { const [c, d, m] = [j / n, (j + 1) / n, (j + 0.5) / n].map((t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); add(wall(c, d, s.bottom, inside(...m) ? s.floor : s.top)); } });
    for (const { pts } of pocket) { const way = areaOf(pts) > 0; pts.forEach((p0, i) => {
      // (only as far as it is in this bar)
      const q0 = pts[(i + 1) % pts.length], d = q0[a] - p0[a], cut = (v) => (Math.abs(d) < 1e-12 ? (p0[a] > min[a] && p0[a] < max[a] ? null : NaN) : (v - p0[a]) / d), t = [cut(min[a]), cut(max[a])];
      if (t.some(Number.isNaN)) return;
      const [t0, t1] = t[0] === null ? [0, 1] : [Math.max(0, Math.min(...t)), Math.min(1, Math.max(...t))], at1 = (u) => [0, 1].map((c) => p0[c] + (q0[c] - p0[c]) * u);
      if (t1 - t0 > 1e-9) add(way ? wall(at1(t1), at1(t0), s.floor, s.top) : wall(at1(t0), at1(t1), s.floor, s.top));
    }); }
  }
  return Float32Array.from(out);
}

// ------------------------------------------------------------------ looked at once they are cut
/** (a map of heights is too coarse for that: a corner stands off by as little as a hundredth when a cutter does not get through the neck of the round hole there) */
export function cornersOpen(s, paths) {
  const round = (e) => isArc(e) && Math.abs(e.r - s.r) < 1e-3 && (s.holes || s.corners).some((c) => hypot(c[0] - e.cx, c[1] - e.cy) < 2e-3);
  const all = [...s.corners.map((p) => [...p, 1e-4]), ...s.loops.flatMap((l) => l.filter((e) => !round(e)).flatMap((e) => { const n = Math.max(1, Math.ceil(lengthOf(e) / 0.05)); return Array.from({ length: n }, (_q, i) => [...at(e, (i + 0.5) / n), 0.0015]); }))], open = all.map(() => false);
  for (const c of paths) {
    const R = c.tool ? c.tool.diameter / 2 : 0, been = (x1, y1, z, by) => { if (z < s.floor + 0.002) all.forEach(([x, y, e], i) => { if (!open[i] && hypot(x1 - x, y1 - y) < by + e) open[i] = true; }); };
    // (a bore is all of its circle)
    for (const p of c.at) if (!p.path) been(p.x, p.y, p.z, Math.max(R, (c.d || 0) / 2)); else follow(p.start && p.start.x != null ? [{ g: 0, x: p.start.x, y: p.start.y, z: p.start.z }, ...p.path] : p.path, (m) => been(m.x, m.y, m.z, R), 0.01);
  }
  return open.every(Boolean);
}
/** heights: makeProgram()'s of the bars; piece: pieceIn()'s, as it goes into them. How far it stands off: metal of both in one place, deeper than what the grid can't tell */
export function goesIn(s, heights, piece) {
  const N = 220, L = 9, box = boxOf(s.loops), e = Math.max(0.006, 1.5 * Math.max(heights.span[0] / heights.w, heights.span[1] / heights.h)), [w, h] = [0, 1].map((a) => (box.max[a] - box.min[a] + 0.2) / N);
  let worst = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = box.min[0] - 0.1 + (i + 0.5) * w, y = box.min[1] - 0.1 + (j + 0.5) * h, c = Math.floor((x - heights.lo[0]) / heights.span[0] * heights.w), d = Math.floor((y - heights.lo[1]) / heights.span[1] * heights.h);
    if (c < 0 || d < 0 || c >= heights.w || d >= heights.h) continue;
    const metal = heights.z[d * heights.w + c];
    if (metal < s.floor + 0.004) continue;
    for (let l = 0; l < L; l++) {
      const z = s.floor + 0.003 + l / L * (s.deep - 0.006);
      if (z > metal - 0.003) break;
      if (!piece.solid(x, y, z) || !piece.solid(x - e, y, z) || !piece.solid(x + e, y, z) || !piece.solid(x, y - e, z) || !piece.solid(x, y + e, z)) continue;
      worst = Math.max(worst, Math.min(metal, s.top) - z);
      break;
    }
  }
  return worst;
}
/** heights: of the holding that the jaws are for */
export function intoBars(s, heights) {
  const { min, max } = barsBox(s), inside = insideOf(s.loops), edge = s.loops.flat(), cell = Math.max(heights.span[0] / heights.w, heights.span[1] / heights.h), out = { wall: 0, floor: 0 };
  for (let j = 0; j < heights.h; j++) for (let i = 0; i < heights.w; i++) {
    const z = heights.z[j * heights.w + i];
    if (z > s.top - 0.002) continue;
    const x = heights.lo[0] + (i + 0.5) / heights.w * heights.span[0], y = heights.lo[1] + (j + 0.5) / heights.h * heights.span[1];
    if (x < min[0] || y < min[1] || x > max[0] || y > max[1]) continue;
    if (inside(x, y)) { if (z < s.floor - 0.002) out.floor = Math.max(out.floor, s.floor - z); } else if (distance(edge, x, y, 1) > cell) out.wall = Math.max(out.wall, s.top - z);
  }
  return out;
}
