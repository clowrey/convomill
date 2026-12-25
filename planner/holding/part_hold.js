// part_hold.js - how a piece is held for each of a part's sides: what a vise's jaws find there to grip, how deep, on what it lies, and where
// that puts the program's zero. No page and no GPU here (tested with node --test). Lengths are inches.
//
// The piece is known from what the holdings before this one have cut (part_whole.js): its block, less every map of heights they left.
//
// ZERO AFTER A TURN, against the stop. A vise has three places that a piece always sits against, whatever piece it is and however it is turned:
//   the stop's face (X), the fixed jaw's face (Y) and the top of the parallels (Z).
// In the program of a holding the piece touches them at c = [x of its side at the stop, y of its side at the fixed jaw, z of its underside]. (With jaws
// that close along X the fixed jaw is X and the stop is Y.) The vise has not moved between two holdings, so for any two of them zero + c is the same place:
//   zero[n] = zero[1] + c[1] - c[n]       and Z + how much higher the parallels are: they are as high as the jaws, less the grip
// zero[1] is the first holding's own zero, set by whoever set it up. c[n] is known exactly: it is a cut face or the block's own, seen in that program.
// So the only thing that is not exact is c[1]: where the raw block's sides really were. X and Y are exact when the first zero was touched off at the sides that sit
// against the stop and the fixed jaw; Z when it was set from the parallels, or on top of a block whose height was measured and typed in:
// a block 0.01 higher than was said makes everything after the turn 0.01 too thick. zeroFrom() says for each axis whether it is sure, and why not.
// What has to be asked, once for each vise: on which side its stop is, which jaw stands still, how far it opens, how high its jaws are over its bed, and
// how high the parallels are.
import { kindOf } from './vise_body.js';
import { turnBetween } from '../sides/part_sides.js';
import { stockIn } from '../part_program.js';
import { viewOf, follow } from '../pockets/part_pockets.js';
import { skinOf } from '../holes/part_holes.js';
import { hypot } from '../length.js';

/** a vise when nobody has said anything about it: an ordinary 6 in one. parallels: the heights there are; none said: an ordinary set, every 1/8 in. slots: how far the T-slots of its table are apart, only when somebody has said it */
export const VISE = { open: 6, wide: 6, high: 1.75, stop: 'left', fixed: 'back', parallels: [] };
const EIGHTHS = Array.from({ length: 160 }, (_q, i) => (i + 1) / 8);
export function cleanVise(v) {
  const q = v && typeof v === 'object' ? v : {}, num = (x, d, lo, hi) => (Number(x) >= lo && Number(x) <= hi ? Number(x) : d);
  const high = num(q.high, VISE.high, 0.2, 20);
  return { ...(kindOf(q.kind) ? { kind: q.kind } : {}), ...(num(q.slots, 0, 0.5, 20) ? { slots: Number(q.slots) } : {}), open: num(q.open, VISE.open, 0.5, 60), wide: num(q.wide, VISE.wide, 0.5, 60), high, stop: q.stop === 'right' ? 'right' : 'left', fixed: q.fixed === 'front' ? 'front' : 'back',
    parallels: [...new Set([].concat(q.parallels ?? []).map(Number))].filter((v) => v > 0 && v < high).sort((a, b) => a - b).slice(0, 24) };
}
/** how deep a piece can be in the jaws with the parallels there are, the best first: 1/4 in or a little less, and no deeper than `most`. (What none of them gives is still said: it takes one that high) */
export function depthsOf(vise, most) {
  const all = (vise.parallels.length ? vise.parallels : EIGHTHS).map((p) => vise.high - p).filter((d) => d > 0.05 && d <= most + 1e-9), few = all.filter((d) => d < 0.26).sort((a, b) => b - a), more = all.filter((d) => d >= 0.26).sort((a, b) => a - b);
  return few.length || more.length ? [...few.slice(0, 3), ...(few.length ? [] : more.slice(0, 2))] : [Math.min(0.25, most)];
}

const LEVER = 4;                   // a piece stands well when no more than so many times what the jaws hold is above them
/** Deeper than that, for a piece that stands high: how deep a tall one should sit, the best first: a third of its height, or as near to that as `most` and the parallels allow, down to over 1/4 in. []: it is low enough
 *  for 1/4 in. (An ordinary set of parallels begins at 1/2 in) */
export function deeperOf(vise, high, most) {
  if (high <= 0.25 * (1 + LEVER) + 1e-9) return [];
  const all = (vise.parallels.length ? vise.parallels : EIGHTHS.filter((p) => p >= 0.5)).map((p) => vise.high - p).filter((d) => d >= 0.26 && d <= Math.min(most, 0.4 * high) + 1e-9).sort((a, b) => a - b), enough = all.findIndex((d) => d >= high / 3);
  return all.slice(0, enough < 0 ? all.length : enough + 1).reverse();
}

const NEAR = 0.006;                // a jaw touches what is so near its face
const AWAY = 0.05;                 // a piece only sits deeper than it must where every cut stays so far above the jaws
const THIN = 0.08;                 // a finished wall thinner than this is not squeezed
const STOUT = 0.2;                 // nor one thinner than this only to have more of the piece in the jaws: with a hollow behind it, it bends

/** runs of metal along a line, [[from, to]] from below, without what lies between a and b */
const without = (runs, a, b) => (runs.some(([p, q]) => a < q && b > p) ? runs.flatMap(([p, q]) => (a >= q || b <= p ? [[p, q]] : [[p, a], [b, q]].filter(([u, v]) => v - u > 1e-9))) : runs);

/** The piece as a holding finds it: {min, max: the box round it, solid(x, y, z), column(x, y): the metal over a place, [[from, to]] from below: a thin wall in a high piece is seen there, too} in the program of `setup`.
 *  exact(axis, v): the very place of a side found at about v along an axis, or null. block: what it was at first, in the program of `first`; maps: [{setup: that itself, lo, span, w, h, z}], what each holding before this one left */
export function pieceIn(res, first, block, maps, setup) {
  const cell = Math.max(0.001, ...maps.map((m) => Math.max(m.span[0] / m.w, m.span[1] / m.h))), box = stockIn(res, first, setup, block), turns = maps.map((m) => ({ m, ...turnBetween(res, setup, m.setup) }));
  for (const t of turns) { t.up = [0, 1, 2].find((i) => Math.abs(t.rows[i][2]) > 0.5); t.way = t.rows[t.up][2] > 0 ? 1 : -1; }
  // the lowest and the highest of each row of a map's cells that stand one over the other here
  const rowsOf = (t) => {
    if (!t.ends) { const { z, w, h } = t.m, n = t.up ? w : h, low = new Float32Array(n).fill(Infinity), high = new Float32Array(n).fill(-Infinity); for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q++) { const o = t.up ? i : j; if (z[q] < low[o]) low[o] = z[q]; if (z[q] > high[o]) high[o] = z[q]; } t.ends = { low, high }; }
    return t.ends;
  };
  // (asked millions of times: the turns as plain numbers)
  const T = turns.map(({ m, rows, shift }) => ({ z: m.z, w: m.w, h: m.h, lo0: m.lo[0], lo1: m.lo[1], s0: m.span[0], s1: m.span[1], a0: rows[0][0], a1: rows[0][1], a2: rows[0][2], a3: shift[0], b0: rows[1][0], b1: rows[1][1], b2: rows[1][2], b3: shift[1], c0: rows[2][0], c1: rows[2][1], c2: rows[2][2], c3: shift[2] }));
  const [x0, y0, z0] = box.min, [x1, y1, z1] = box.max;
  return { min: box.min, max: box.max, exact: (axis, v) => exactly(res, setup, box, axis, v, 1.3 * cell + 0.001), solid(x, y, z) {
    if (x < x0 || y < y0 || z < z0 || x > x1 || y > y1 || z > z1) return false;
    for (let n = 0; n < T.length; n++) {
      const t = T[n], i = Math.floor((t.a0 * x + t.a1 * y + t.a2 * z + t.a3 - t.lo0) / t.s0 * t.w), j = Math.floor((t.b0 * x + t.b1 * y + t.b2 * z + t.b3 - t.lo1) / t.s1 * t.h);
      if (i >= 0 && j >= 0 && i < t.w && j < t.h && t.c0 * x + t.c1 * y + t.c2 * z + t.c3 > t.z[j * t.w + i]) return false;
    }
    return true;
  }, column(x, y) {
    if (x < box.min[0] || y < box.min[1] || x > box.max[0] || y > box.max[1]) return [];
    let runs = [[box.min[2], box.max[2]]];
    for (let k = 0; k < T.length; k++) {
      const { m, up, way } = turns[k], t = T[k], a0 = t.a0 * x + t.a1 * y + t.a3, a1 = t.b0 * x + t.b1 * y + t.b3, a2 = t.c0 * x + t.c1 * y + t.c3, c0 = Math.floor((a0 - t.lo0) / t.s0 * t.w), c1 = Math.floor((a1 - t.lo1) / t.s1 * t.h);
      if (up === 2) {               // (cut from this side, or from the one across from it: down to one height)
        if (c0 < 0 || c1 < 0 || c0 >= m.w || c1 >= m.h) continue;
        const z = (m.z[c1 * m.w + c0] - a2) * way;
        runs = way > 0 ? without(runs, z, Infinity) : without(runs, -Infinity, z);
        continue;
      }
      // (from beside: a row of its cells stands one over the other)
      const other = up ? c0 : c1, n = up ? m.h : m.w, each = m.span[up] / n, off = up ? a1 : a0;
      if (other < 0 || other >= (up ? m.w : m.h)) continue;
      const { low, high } = rowsOf(turns[k]);
      if (!(a2 > low[other])) continue;               // (nothing of it is gone there)
      const all = a2 > high[other];
      for (let c = 0, from = -1; c <= n; c += 1) {
        const gone = c < n && (all || a2 > m.z[up ? c * m.w + other : other * m.w + c]);
        if (gone && from < 0) { from = c; if (all) c = n - 1; }
        if (!gone && from >= 0) { const [a, b] = [from, c].map((q) => (m.lo[up] + q * each - off) * way).sort((p, q) => p - q); runs = without(runs, a, b); from = -1; }
      }
    }
    return runs;
  } };
}
/** the first metal on the way from p along axis a (way: 1 or -1), or null; to: where that way ends */
function meets(solid, p, a, way, to, step) {
  const q = [...p];
  for (let v = p[a] + way * 1e-4; way * (to - v) > 0; v += way * step) {
    q[a] = v;
    if (!solid(...q)) continue;
    let [out, inn] = [v - way * step, v];
    for (let n = 0; n < 12; n++) { q[a] = (out + inn) / 2; if (solid(...q)) inn = q[a]; else out = q[a]; }
    return inn;
  }
  return null;
}
const flats = new WeakMap();
/** The very place of a side that was found in a map, whose cells are a few thousandths wide: that of the flat face it is, the part's or the block's.
 *  null: there is none so near, so the side is not flat, or was left by a cut that ended somewhere else */
export function exactly(res, setup, box, axis, v, off) {
  if (!flats.has(res)) flats.set(res, new Map());
  const mine = flats.get(res), key = `${setup.face} ${setup.origin}`;
  if (!mine.has(key)) {
    const at = [[], [], []], view = viewOf(res, setup), ends = [[view.X0, view.X1], [view.Y0, view.Y1], [view.bottom, view.topZ]];
    for (const f of skinOf(res, setup).faces) for (const a of [0, 1, 2]) { let [lo, hi] = [Infinity, -Infinity]; for (const p of f.pts) { if (p[a] < lo) lo = p[a]; if (p[a] > hi) hi = p[a]; } if (hi - lo < 2e-5) at[a].push((lo + hi) / 2); }
    ends.forEach((e, a) => at[a].push(...e));
    mine.set(key, at);
  }
  let best = null;
  for (const c of [box.min[axis], box.max[axis], ...mine.get(key)[axis]]) if (Math.abs(c - v) < off && (best === null || Math.abs(c - v) < Math.abs(best - v) - 1e-6)) best = c;
  return best;
}
/** on what it lies: {z: how low, share: of what is over it, holds: is its middle over that} */
export function liesOn(piece) {
  const { min, max, solid } = piece, N = 48, step = Math.max(0.004, (max[2] - min[2]) / 200), low = [];
  let z = Infinity;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = min[0] + (i + 0.5) / N * (max[0] - min[0]), y = min[1] + (j + 0.5) / N * (max[1] - min[1]), v = meets(solid, [x, y, min[2]], 2, 1, max[2], step);
    if (v === null) continue;
    low.push([x, y, v]);
    z = Math.min(z, v);
  }
  if (!low.length) return { z: min[2], share: 0, holds: false };
  const on = low.filter((q) => q[2] < z + NEAR), mid = [0, 1].map((a) => low.reduce((n, q) => n + q[a], 0) / low.length), over = [0, 1].map((a) => [Math.min(...on.map((q) => q[a])), Math.max(...on.map((q) => q[a]))]);
  return { z, share: on.length / low.length, holds: over.every(([a, b], i) => mid[i] > a + 0.1 * (b - a) && mid[i] < b - 0.1 * (b - a)) };
}

/**
 * What jaws that close along X or Y (axis 0 or 1) find to grip, from the piece's underside `z` up to `deep`:
 *   {long: how much of the way along the jaws both of them touch, from, to: where, at: [the lower, the higher jaw's face], open: how far apart they are, thin: the walls there are too thin to squeeze, thinner than `wall`}
 */
export function gripOn(piece, axis, z, deep, wall = THIN) {
  const { min, max, solid } = piece, b = 1 - axis, N = 64, L = 5, step = Math.max(0.004, (max[axis] - min[axis]) / 240), at = [[], []], bar = (max[b] - min[b]) / N;
  let ends = [Infinity, -Infinity];
  for (let i = 0; i < N; i++) for (let l = 0; l < L; l++) {
    const p = [0, 0, z + (l + 0.5) / L * deep];
    p[b] = min[b] + (i + 0.5) * bar;
    p[axis] = min[axis];
    const lo = meets(solid, p, axis, 1, max[axis], step);
    p[axis] = max[axis];
    const hi = lo === null ? null : meets(solid, p, axis, -1, min[axis], step);
    at[0].push(lo);
    at[1].push(hi);
    if (lo !== null) ends = [Math.min(ends[0], lo), Math.max(ends[1], hi)];
  }
  if (!(ends[1] > ends[0])) return null;
  let [long, from, to, thin, n] = [0, Infinity, -Infinity, 0, 0];
  // (a thin plate is solid from jaw to jaw)
  const least = Math.min(wall, Math.max(THIN, 0.45 * (ends[1] - ends[0])));
  for (let i = 0; i < N; i++) {
    const on = (s) => { let c = 0; for (let l = 0; l < L; l++) { const v = at[s][i * L + l]; if (v !== null && Math.abs(v - ends[s]) < NEAR) c += 1; } return c >= 0.7 * L; };
    if (!on(0) || !on(1)) continue;
    const t = min[b] + (i + 0.5) * bar, p = [0, 0, z + deep / 2];
    p[b] = t;
    long += bar;
    from = Math.min(from, t - bar / 2);
    to = Math.max(to, t + bar / 2);
    // the wall behind each jaw: how far in there is metal
    for (const s of [0, 1]) { n += 1; let far = 0; while (far < least) { p[axis] = ends[s] + (s ? -1 : 1) * (far + 0.005); if (!solid(...p)) break; far += 0.01; } if (far < least) thin += 1; }
  }
  return { long, from, to, at: ends, open: ends[1] - ends[0], thin: thin > 0.3 * n };
}
/** the usual grip, gripOn()'s, when it can go on up to `deep`; null when it can't */
function deeper(piece, axis, z, deep, usual) {
  if (!usual) return null;
  const alike = (g) => g && g.at.every((v, i) => Math.abs(v - usual.at[i]) < NEAR), all = gripOn(piece, axis, z, deep), bands = [0.2, 0.4, 0.6, 0.8].map((t) => gripOn(piece, axis, z + t * deep, 0.2 * deep, STOUT)), top = bands[3];
  if (!alike(all) || !alike(top) || top.long < Math.min(0.4, 0.2 * (piece.max[1 - axis] - piece.min[1 - axis]))) return null;
  return usual.thin || bands.some((g) => alike(g) && g.thin) ? { ...usual, thin: true } : usual;
}
/** how high over its underside this holding cuts right out over a jaw, so that the jaw has to stay below: the part's lowest place along that side, where metal is over it. Infinity: nowhere */
function runsOut(v, piece, axis, face, sign, z) {
  const b = 1 - axis, N = 200;
  let low = Infinity;
  for (let i = 0; i < N; i++) {
    const p = [0, 0];
    p[b] = piece.min[b] + (i + 0.5) / N * (piece.max[b] - piece.min[b]);
    p[axis] = face - sign * 1.5 * Math.max(v.cx, v.cy);
    // (beside the part itself: that is the way round it, which ends over the jaws anyway)
    if (p[0] < v.X0 || p[0] > v.X1 || p[1] < v.Y0 || p[1] > v.Y1) continue;
    // (where the part has nothing at all it is the way round it, too: whether that gets into the jaws is looked at when it is planned, intoJaws())
    const own = v.height[v.cellAt(p[0], p[1])], h = Math.max(own, z);
    if (own === -Infinity) continue;
    if (h < low && [0.01, 0.3, 0.7].some((t) => piece.solid(p[0], p[1], h + 0.01 + t * (piece.max[2] - h - 0.02)))) low = h;
  }
  return low - z;
}

/**
 * How a vise holds the piece for this setup: {jaws: 'X' | 'Y', grip, at: [lower, higher jaw's face], long, from, to, open, lies: liesOn()}, or {why: in words, lies, wide: it is wider than the vise opens} when it can't.
 * o: {vise: cleanVise()'s, slab: how much stands under the part, prefer: 'X' | 'Y': as the piece was held before, deep: no deeper than this, not: jaws that way are no good,
 *   tall: only as deep as a tall piece should sit, deeperOf(), and no deeper than this; past: past the block's rest under the part, too: the other side cuts there what this one can't,
 *   share: of its height, no more of it in the jaws}
 */
export function inVise(res, setup, piece, { vise, slab = 0, prefer = 'Y', deep = 1, not = '', tall = 0, past = false, share = 0.4 }) {
  const lies = liesOn(piece), z = lies.z, high = piece.max[2] - z, v = viewOf(res, setup), ways = [], why = [], far = [];
  for (const [axis, jaws] of [[1, 'Y'], [0, 'X']]) {
    if (jaws === not) continue;
    let best = null, said = '', wide = false;
    // (all of it under the part, when there is enough: then nothing that is held is in the way of a cut)
    // (a tall one: what holds it at the usual depth holds it deeper too, as long as nothing stands out over that and its faces still touch the jaws up there)
    const most = slab >= 0.15 ? slab - 0.05 : Math.min(share * high, deep), depths = tall ? deeperOf(vise, high, Math.min(tall, slab >= 0.15 && !past ? most - 0.02 : deep < 1 ? deep : Infinity)) : depthsOf(vise, most).filter((d) => d <= deep + 1e-9 && d > 0.05), usual = tall && depths.length ? gripOn(piece, axis, z, 0.25) : null;
    for (const grip of depths) {
      const g = tall ? deeper(piece, axis, z, grip, usual) : gripOn(piece, axis, z, grip), need = Math.min(0.5, 0.35 * (piece.max[1 - axis] - piece.min[1 - axis]));
      if (!g || g.long < need) { said ||= 'there are no two flat sides across from each other'; continue; }
      if (g.open > vise.open) { said = `it is ${+g.open.toFixed(2)} in wide and the vise opens ${+vise.open.toFixed(2)}`; wide = true; break; }
      if (g.thin) { said = 'its walls there are too thin to squeeze'; continue; }
      const out = Math.min(runsOut(v, piece, axis, g.at[0], -1, z), runsOut(v, piece, axis, g.at[1], 1, z));
      if (out < grip + (tall ? AWAY : 0.03)) { said = 'it is cut there right down to the jaws'; continue; }
      best = { jaws, grip, ...g };
      break;
    }
    if (best) ways.push(best); else { why.push(said || 'it is too thin'); far.push(wide); }
  }
  if (!ways.length) return { why: why.length < 2 || why[0] === why[1] ? why[0] : why.join(', and the other way '), lies, ...(far.length && far.every(Boolean) ? { wide: true } : {}) };
  // as before when that is nearly as good: a vise is not turned round for nothing
  const [a, b] = ways, first = !b ? a : (() => { const same = ways.find((w) => w.jaws === prefer), other = ways.find((w) => w !== same); return Math.min(same.long, vise.wide) * same.grip > 0.4 * Math.min(other.long, vise.wide) * other.grip ? same : other; })();
  return { ...first, lies };
}

/** how far a holding's cutters would get into the jaws: 0: they stay clear of them. cuts: the plan's, {tool, d, at: [{x, y, z, path}]}; how: inVise()'s. The jaws count as endless: how wide they are, and where the
 *  piece sits in them, is for whoever puts it in */
export function intoJaws(cuts, how) {
  const top = how.lies.z + how.grip - 1e-3;
  let worst = 0;
  across(cuts, how.jaws === 'Y' ? 'y' : 'x', top, (v, z, r) => { if (z < top) worst = Math.max(worst, how.at[0] - v + r, v + r - how.at[1]); });
  return worst < 0.002 ? 0 : worst;
}
/** how low cutters come over the jaws or right behind their faces, where the piece could sit deeper if they did not; Infinity: nowhere under `top` */
export function lowOver(cuts, how, top) {
  let low = Infinity;
  across(cuts, how.jaws === 'Y' ? 'y' : 'x', top, (v, z, r) => { if (z < low && (v - r < how.at[0] + THIN || v + r > how.at[1] - THIN)) low = z; });
  return low;
}
/** may the piece sit as deep as `how` has it? 0: every cut stays well above the jaws; else how deep it could sit for these cuts, at the most; -1: no deeper than it must, a cut ends where it does because the jaws are there */
export function roomFor(cuts, how, top) {
  const jaw = how.lies.z + how.grip, lowest = (c) => c.at.reduce((n, p) => (p.path ? p.path.reduce((m, q) => (q.z < m ? q.z : m), n) : n), Infinity);
  if (cuts.some((c) => { const z = lowest(c); return z > jaw + 0.015 && z < jaw + 0.035; })) return -1;
  const free = lowOver(cuts, how, top) - how.lies.z - AWAY;
  return free >= how.grip - 1e-6 ? 0 : Math.max(0.01, free);
}
/** see(v, z, r): every place of the cutters' axes along x or y (a), where they are lower than top, how low, and how far they reach round it */
function across(cuts, a, top, see) {
  for (const c of cuts) {
    const R = c.tool ? c.tool.diameter / 2 : 0;
    for (const p of c.at) {
      if (!p.path) { see(p[a], p.z, Math.max(R, (c.d || 0) / 2)); continue; }
      let [x, y, z] = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z] : [p.x, p.y, Infinity];
      for (const m of p.path) {
        const to = { x: m.x ?? x, y: m.y ?? y, z: m.z ?? z };
        if (Math.min(z, to.z) < top) {
          if (m.g > 1) {
            const r = hypot(x - m.cx, y - m.cy), w = Math.atan2(y - m.cy, x - m.cx), all = Math.atan2(to.y - m.cy, to.x - m.cx) - w, sweep = m.g === 3 ? (all <= 1e-9 ? all + 2 * Math.PI : all) : (all >= -1e-9 ? all - 2 * Math.PI : all), n = Math.max(2, Math.ceil(Math.abs(sweep) / 0.2));
            for (let i = 0; i <= n; i++) { const t = w + sweep * i / n; see(a === 'x' ? m.cx + r * Math.cos(t) : m.cy + r * Math.sin(t), z + (to.z - z) * i / n, R); }
          } else {
            // only as far as it is lower than the jaws
            const n = Number.isFinite(z) && z !== to.z ? 8 : 1;
            for (let i = 0; i <= n; i++) see((a === 'x' ? x : y) + ((a === 'x' ? to.x : to.y) - (a === 'x' ? x : y)) * i / n, Number.isFinite(z) ? z + (to.z - z) * i / n : i ? to.z : Infinity, R);
          }
        }
        ({ x, y, z } = to);
      }
    }
  }
}

/** How far a holding's cutters get into where the stop stands: between the jaws, beside the piece's end, no higher than the jaws. {deep: 0: they stay clear of it, low: how low they come there}.
 *  Where a stop is just as high as needed nobody knows here, so it counts as high as the jaws: one that is set lower than `low`, or taken away once the piece is clamped, is in nobody's way */
export function intoStop(cuts, how) {
  if (!how.touch) return { deep: 0, low: Infinity };
  const a = how.jaws === 'Y' ? 1 : 0, b = 1 - a, s = how.stop === 'right' ? 1 : -1, face = how.touch.at[b], top = how.lies.z + how.grip - 1e-3;
  let [deep, low] = [0, Infinity];
  for (const c of cuts) {
    const R = c.tool ? c.tool.diameter / 2 : 0, see = (p, r) => { if (p[2] >= top || p[a] + r <= how.at[0] || p[a] - r >= how.at[1]) return; const d = s * (p[b] - face) + r; if (d > 0.002) { deep = Math.max(deep, d); low = Math.min(low, p[2]); } };
    for (const p of c.at) {
      if (!p.path) { see([p.x, p.y, p.z], Math.max(R, (c.d || 0) / 2)); continue; }
      follow(p.start && p.start.x != null ? [{ g: 0, x: p.start.x, y: p.start.y, z: p.start.z }, ...p.path] : p.path, (m) => see([m.x, m.y, m.z], R), 0.05);
    }
  }
  return { deep, low };
}

/**
 * What there is to see to before a piece goes into this vise, in sentences; [] when it just goes in. how: inVise()'s with its parallels, touch and low (how low a cutter comes
 * where the stop stands: intoStop()), piece: pieceIn()'s, vise: cleanVise()'s, len(v): a length in words, step: [x, y] from one vise to the next, of several a typed distance apart
 */
export function fitNotes(how, piece, vise, len, step = [0, 0]) {
  const out = [], b = how.jaws === 'Y' ? 0 : 1, long = piece.max[b] - piece.min[b], more = long - vise.wide;
  if (vise.parallels.length && !vise.parallels.some((p) => Math.abs(p - how.parallels) < 2e-3)) out.push(`It takes parallels ${len(how.parallels)} high, and none of yours are: put something that high under it`);
  if (more > 0.5) out.push(`It is ${len(long)} long and the jaws are ${len(vise.wide)} wide: ${len(more)} of it sticks out. Put a jack under that end`);
  if (Number.isFinite(how.low)) out.push(`A cutter passes where the stop stands: the stop has to end ${len(Math.max(0.05, how.lies.z + how.grip - how.low + 0.05))} or more below the top of the jaws, or come away once the piece is clamped`);
  if (how.touch && how.touch.beside) out.push(`Its end at the stop is open in the middle: set the stop so that it touches ${len(stopAt(how.touch.beside, how.at) - how.at[0])} from its ${how.jaws === 'Y' ? 'front' : 'left side'}, where the end is full`);
  if (step[b] > 0 && step[b] < vise.wide) out.push(`The vises are ${len(step[b])} apart, and each is ${len(vise.wide)} wide: they do not fit beside each other`);
  return out;
}

/** hardly held: the jaws have less than 0.2 in of it, and over 8 times that stands above them (a high part by a low boss, say). over: how much */
export const barely = (grip, over) => grip < 0.2 && over > 2 * LEVER * grip;
/** Said of a piece that stands high above the jaws for what they hold of it, or for how thin it is; '' where it stands well. why: what keeps it from sitting deeper: 'cuts', 'round': it is cut all the way round
 *  out of a block that has nothing, or little, to spare underneath, 'asked': somebody has said how deep, or '': the jaws find nothing flat there */
export function tallNote(how, piece, len, why = '') {
  const over = piece.max[2] - how.lies.z - how.grip, thin = Math.min(piece.max[0] - piece.min[0], piece.max[1] - piece.min[1]);
  if (!barely(how.grip, over) && (over <= 1.2 * thin || (over <= LEVER * how.grip * 1.05 && over <= 6 * thin))) return '';
  const says = `${len(over)} of it stands above the jaws and only ${len(how.grip)} is held`;
  if (why === 'round') return `${says}. A block ${len(Math.ceil(2 * (over + how.grip) + 0.8) / 8)} higher can sit deeper. With this one take light cuts`;
  if (why === 'asked') return `${says}, as it was chosen. Put an angle plate or a jack against it, and take light cuts`;
  return `${says}: ${why === 'cuts' ? 'deeper, a cutter would come near the jaws' : 'deeper, the jaws find nothing flat and solid to hold'}. Put an angle plate or a jack against it, and take light cuts`;
}

/** Said of a long piece that lies like a bridge between the jaws, on its two ends only: the jaws bend it like a spring, and a cutter in its middle pushes it down; '' where something is under it */
export function bridgeNote(how, piece) {
  const a = how.jaws === 'Y' ? 1 : 0, b = 1 - a, z = how.lies.z + 0.03, [lo, hi] = how.at, long = hi - lo;
  if (!(long > 2)) return '';
  for (let i = 0; i <= 20; i++) for (let j = 0; j < 40; j++) {
    const p = [0, 0];
    p[a] = lo + (0.3 + 0.4 * i / 20) * long; p[b] = piece.min[b] + (j + 0.5) / 40 * (piece.max[b] - piece.min[b]);
    if (piece.solid(p[0], p[1], z)) return '';
  }
  return 'Its middle hangs free between the jaws: put a block or a jack under it, and close the vise only as hard as it must be, or it bends';
}

/** Said beside those, where a piece is held on so little of the jaws that it matters where along them it sits; '' where it doesn't. The stop puts it there, and where that stands along the
 *  jaws nobody here knows. (Off their middle the jaw that moves tilts, and holds at one edge only) */
export function besideNote(how, vise, len, piece = null) {
  // (from and to are as fine as the bars it was looked at in: never more than there is of it; long: what both jaws touch of that, where it is open between its ends)
  const b = how.jaws === 'Y' ? 0 : 1, held = Math.min(how.to - how.from, piece ? piece.max[b] - piece.min[b] : Infinity), apart = how.long < 0.8 * held;
  return held > 0 && held < 0.4 * vise.wide ? `Only ${len(apart ? how.long : held)} of the jaws touch it${apart ? ', and it is open in between' : ''}. If it is not in their middle, clamp a ${len(how.thick ?? how.open)} spacer between them at their other end, or the jaw tilts` : '';
}

/** ... and where most of it hangs beside the parallels */
export const TIPS = 'Only a small part of it lies on the parallels: put something under the rest';

/**
 * Does a block go into this vise at all? Known before anything is planned: only how big it is counts. size: [x, y, z]
 * -> {ok, says: [sentences]}: [] when there is nothing to say
 */
export function fitsBlock(size, vise, len) {
  const [x, y, z] = size, says = [], front = y <= vise.open + 1e-6, side = x <= vise.open + 1e-6;
  if (!front && !side) return { ok: false, says: [`The block is ${len(Math.min(x, y))} wide at least and your vise opens ${len(vise.open)}: hold it with clamps, or take a smaller block`] };
  // as deep as the jaws may have it at the first holding, with the parallels there are
  const least = vise.parallels.length ? vise.high - vise.parallels[vise.parallels.length - 1] : 0;
  if (least > 0.4 * z) says.push(`The block is ${len(z)} high, and even on your highest parallels it sinks ${len(least)} into the jaws: higher ones are needed, ${len(vise.high - Math.min(0.25, 0.4 * z))} or so`);
  const along = front ? x : y;
  if (!front) says.push('It goes in with the jaws closing left to right: the other way it is wider than your vise opens');
  if (along - vise.wide > 0.5) says.push(`${len(along - vise.wide)} of it sticks out of the jaws: put a jack under that end`);
  return { ok: !says.some((t) => /higher ones are needed/.test(t)), says };
}

const STOP = 0.3;               // half as wide as an ordinary stop is, inches
/** where a piece touches the vise, in its program: {at: [x, y, z], flat: [is that a flat side, whose place is known exactly, ...], beside: [from, to] across the jaws, only when the end is open where a stop in their
 *  middle stands, as with a V or a slot in it: there the stop has to touch, or the piece goes on over it and all that is cut comes beside its place}. how: inVise()'s, piece: pieceIn()'s */
export function touches(how, piece, vise) {
  const c = [0, 0, how.lies.z], a = how.jaws === 'Y' ? 1 : 0, b = 1 - a;
  c[a] = how.at[vise.fixed === 'back' ? 1 : 0];
  // the stop: the piece's end between the jaws, at the height of the grip
  const left = vise.stop === 'left', N = 24, step = Math.max(0.004, (piece.max[b] - piece.min[b]) / 240);
  let end = left ? Infinity : -Infinity;
  const lines = new Array(N).fill(null);
  for (let i = 0; i < N; i++) for (const t of [0.3, 0.8]) {
    const p = [0, 0, how.lies.z + t * how.grip];
    p[a] = how.at[0] + (i + 0.5) / N * (how.at[1] - how.at[0]);
    p[b] = left ? piece.min[b] : piece.max[b];
    const v = meets(piece.solid, p, b, left ? 1 : -1, left ? piece.max[b] : piece.min[b], step);
    if (v !== null) { end = left ? Math.min(end, v) : Math.max(end, v); lines[i] = lines[i] === null ? v : left ? Math.min(lines[i], v) : Math.max(lines[i], v); }
  }
  c[b] = Number.isFinite(end) ? end : left ? piece.min[b] : piece.max[b];
  const at = c.map((v, i) => piece.exact(i, v));
  // the lines that reach as far as the end does, and whether one of them is in front of the stop
  const wide = how.at[1] - how.at[0], line = (i) => how.at[0] + (i + 0.5) / N * wide, full = lines.map((v) => v !== null && Math.abs(v - end) < 0.02), mid = (how.at[0] + how.at[1]) / 2, runs = [];
  full.forEach((f, i) => { if (f && i && full[i - 1]) runs[runs.length - 1][1] = line(i) + wide / N / 2; else if (f) runs.push([line(i) - wide / N / 2, line(i) + wide / N / 2]); });
  const off = (r) => Math.max(0, r[0] - mid, mid - r[1]), beside = runs.length && !runs.some((r) => off(r) < Math.min(STOP, 0.3 * wide)) ? runs.reduce((p, r) => (Math.min(r[1] - r[0], 2 * STOP) > Math.min(p[1] - p[0], 2 * STOP) + 1e-3 || (Math.abs(r[1] - r[0] - p[1] + p[0]) < 1e-3 && off(r) < off(p) - 1e-3) ? r : p)) : null;
  return { at: at.map((v, i) => v ?? c[i]), flat: at.map((v) => v !== null), ...(beside ? { beside: beside.map((v) => +v.toFixed(4)) } : {}) };
}
/** where along the end the middle of the stop goes, from the front or the left side of the piece */
export const stopAt = ([lo, hi], [from, to]) => Math.max(lo, Math.min(hi, (from + to) / 2 < (lo + hi) / 2 ? Math.max((lo + hi) / 2, hi - STOP) : Math.min((lo + hi) / 2, lo + STOP)));
/**
 * The zero of a holding from the first one's: {add: [x, y, z], sure: {x, y, z}: '' or why it is not}. first, now: {jaws, touch: touches()'s} of both.
 * tall: the first block's height was measured; parallels: how much higher these are than the first holding's (they are as high as the jaws less the grip)
 */
export function zeroFrom(first, now, { tall = false, parallels = 0 } = {}) {
  if (!first || !now || !first.touch || !now.touch) return null;
  const add = first.touch.at.map((v, i) => v - now.touch.at[i]), same = first.jaws === now.jaws, turned = 'the jaws close the other way now: find it anew', uneven = 'the side that touches there is not flat: find it anew';
  const sure = (i, why) => (!same && i < 2 ? turned : first.touch.flat[i] && now.touch.flat[i] ? why : uneven);
  add[2] += parallels;
  return { add, sure: { x: sure(0, ''), y: sure(1, ''), z: sure(2, '') }, ...(tall ? {} : { height: 'Z is as exact as the height that was typed for the block: measure it' }) };
}
