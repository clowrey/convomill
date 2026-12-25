// part_face.js - milling the stock's top down to the part's. The cutter goes round from the outside in, one
// way all the time: climb milling, without lifting. Lengths are inches in the setup's program coordinates.
import { pen, layersOf, follow } from '../pockets/part_pockets.js';
import { outOf } from './part_outline.js';
import { inTheWay } from '../holding/part_clamps.js';

const SKIM = 0.01;                 // the last, thin cut that makes the surface
const SIDES = ['y0', 'x0', 'y1', 'x1'];

/**
 * What to face: {x0, y0, x1, y1, open: {x0, ...}}: a side is open where it is the stock's own edge.
 * box: the part's, stock: the block's, both from above; margin: what later cuts need round the part, null: face
 * all of the block; tool: the cutter's diameter. A rim too thin to stand goes too.
 */
export function faceRegion(box, stock, margin, tool) {
  const q = { ...stock, open: { x0: true, y0: true, x1: true, y1: true } };
  if (margin === null) return q;
  for (const s of SIDES) {
    // the end of a single pass is round
    const [a, b] = s[0] === 'x' ? ['y0', 'y1'] : ['x0', 'x1'], more = stock[b] - stock[a] < 0.7 * tool ? 0.13 * tool : 0;
    const out = s.endsWith('0') ? -1 : 1, edge = box[s] + out * (margin + more);
    if ((stock[s] - edge) * out > 0.35 * tool) { q[s] = edge; q.open[s] = false; }
  }
  // the cutter has to fit between two rims
  for (const [a, b] of [['x0', 'x1'], ['y0', 'y1']]) if (!q.open[a] && !q.open[b] && q[b] - q[a] < 1.3 * tool) { const m = (q[a] + q[b]) / 2; q[a] = Math.max(stock[a], m - 0.65 * tool); q[b] = Math.min(stock[b], m + 0.65 * tool); }
  return q;
}

/**
 * How it goes over a top that is open all round: {inset: how far the cutter's middle stays in from the edges, step: from one turn to the next, turns,
 * strip: a line down the middle after them for what is left there, half: half of what the shorter side is, wide: the most that is cut at a time}. null: as it always goes, turn by turn.
 * Down one long side and back along the other is enough where the two passes meet: to get there it hangs out a little less, if need be.
 */
export function overAll(q, { tool, flat = 0 }) {
  const R = tool / 2, F = flat ? flat / 2 : R, half = Math.min(q.x1 - q.x0, q.y1 - q.y0) / 2;
  if (!SIDES.every((s) => q.open[s]) || F < 0.75 * R || 2 * half - 0.8 * R <= 0.5 * R) return null;
  for (let turns = 1; ; turns++) {
    const most = 1.3 * F * (turns - 1), need = half - most - 0.9 * F - (turns > 1 ? 0 : 0.05 * F), inset = Math.max(0.4 * R, need), wide = inset + R;
    if (need <= 0.5 * R) return { turns, inset, half, strip: false, step: turns > 1 ? Math.max(0, half - inset - 0.9 * F) / (turns - 1) : 0, wide };
    if (half - 0.4 * R - most - F <= 0.65 * F) return { turns, inset: 0.4 * R, half, strip: true, step: 1.3 * F, wide: 1.4 * R };
  }
}

/** o: {tool: diameter, flat: how wide its flat end is, for one with round corners, from: the stock's top, z: the part's, layer, ramp, clear, guard: clamps from above, against: turned() in part_pockets.js} */
export function facePath(q, o) {
  const R = o.tool / 2, F = o.flat ? o.flat / 2 : R;
  const moves = [], go = pen(moves);
  // over an open side the cutter hangs out a little, against a rim it stops
  const P = Object.fromEntries(SIDES.map((s) => [s, q[s] + (s.endsWith('0') ? 1 : -1) * (q.open[s] ? 0.4 * R : R)]));
  const all = overAll(q, o);
  if (all) for (const s of SIDES) P[s] = q[s] + (s.endsWith('0') ? 1 : -1) * all.inset;
  const line = [['x0', 'x1'], ['y0', 'y1']].map(([a, b]) => {
    if (P[b] - P[a] > (q.open[a] || q.open[b] ? (o.flat ? Math.max(0.02, 0.5 * R - 2 * (R - F)) : 0.5 * R) : 0.02)) return false;
    P[a] = P[b] = q.open[a] === q.open[b] ? (P[a] + P[b]) / 2 : q.open[a] ? P[b] : P[a];
    return true;                                         // one pass covers it that way
  });

  // it comes in from the air over an open side, along the line when there is only one
  const starts = SIDES.map((s, n) => ({ s, n })).filter(({ s }) => q.open[s]);
  const good = starts.filter(({ s }) => (line[0] ? s[0] === 'y' : line[1] ? s[0] === 'x' : true));
  // (open all round: along the longer side first; over a narrow one across it first, and the way back ends where that has been)
  const narrow = all && 2 * (all.half - all.inset) < 1.3 * F;
  const start = (all && !line[0] && !line[1] ? starts.find(({ s }) => s === ((q.y1 - q.y0 >= q.x1 - q.x0) !== narrow ? 'y0' : 'x0')) : good[0]) || starts[0] || null, n = start ? start.n : 0;
  // the same path for each start: seen with that side at the bottom
  const turn = ([x, y]) => [[x, y], [-y, x], [-x, -y], [y, -x]][n], back1 = ([x, y]) => [[x, y], [y, -x], [-x, -y], [-y, x]][n];
  const c = [turn([P.x0, P.y0]), turn([P.x1, P.y1])];
  const [l0, r0, b0, t0] = [Math.min(c[0][0], c[1][0]), Math.max(c[0][0], c[1][0]), Math.min(c[0][1], c[1][1]), Math.max(c[0][1], c[1][1])];
  // (against the feed the same way as in a mirror)
  const back = o.against ? ([x, y]) => back1([l0 + r0 - x, y]) : back1;
  const half = Math.min(r0 - l0, t0 - b0) / 2;
  const turns = Math.max(0, Math.ceil((half - 0.9 * F) / (1.3 * F) - 1e-9)), step = turns ? (half - 0.9 * F) / turns : 0;
  const legs = [];
  if (line[0] || line[1]) {
    // along the line, and over to it first when it can only be come to from the side
    if (r0 - l0 < 1e-9) legs.push([l0, t0]); else legs.push([l0, b0], [r0, b0]);
  } else if (all && !narrow) {
    const side = all.inset, mid = (l0 + r0) / 2, reach = 0.4 * F;
    for (let k = 0; k < all.turns; k++) {
      const s = k * all.step, [l, r, b, t] = [l0 + s, r0 - s, b0 + s, t0 - s], last = k === all.turns - 1;
      legs.push([l, t], [r, t]);
      // (the last time round the way back along the first side has nothing to cut any more)
      if (last && !all.strip) legs.push([r, all.turns > 1 ? b : b0 - side + Math.min(side, reach)]);
      else if (!last) legs.push([r, b], [l + all.step, b]);
      else { const w = all.half - side - s - F, end = t - F - Math.sqrt(F * F - w * w) + 0.05 * F; legs.push([r, b], [mid, b]); if (end > b) legs.push([mid, end]); }
    }
  } else {
    for (let k = 0; k <= turns; k++) {
      const s = k * step, [l, r, b, t] = [l0 + s, r0 - s, b0 + s, t0 - s];
      // (between rims all the way back to where it came down: else a tooth of metal stays on the edge there)
      legs.push([l, t], [r, t], [r, b], ...(k || start || !turns ? [] : [[l, b]]), [Math.min(r, l + (k < turns ? step : 1.3 * F)), b]);
    }
  }

  // more than one pass: the last is thin
  const skim = o.from - o.z > o.layer + 1e-6 ? SKIM : 0;
  const zs = [...layersOf(o.from, o.z + skim, o.layer), ...(skim ? [o.z] : [])];
  let before = o.from;
  for (const z of zs) {
    if (go.pos) go.up(o.clear);
    if (start) {
      const edge = turn([start.s[0] === 'x' ? q[start.s] : 0, start.s[0] === 'y' ? q[start.s] : 0])[1];
      go.over(...back([l0, edge - R - 0.05]));
      go.up(z);
    } else {
      // no way in from outside: down a ramp to and fro on the first leg, ending where it began
      go.over(...back([l0, b0]));
      go.up(before + 0.02);
      const up = t0 - b0 > 1e-9, long = up ? t0 - b0 : r0 - l0, need = (go.z - z) / o.ramp;
      if (long < 0.1) throw new Error('there is no room to ramp down');
      const times = Math.max(1, Math.ceil(need / 2 / long - 1e-9)), way = need / 2 / times, drop = go.z - z;
      for (let i = 1; i <= 2 * times; i++) go.line(...back(i % 2 ? (up ? [l0, b0 + way] : [l0 + way, b0]) : [l0, b0]), 'ramp', i === 2 * times ? z : z + drop * (1 - i / 2 / times));
    }
    legs.forEach((p, i) => { const to = back(p); if (Math.hypot(to[0] - go.pos[0], to[1] - go.pos[1]) > 1e-9) go.line(...to, !start && i < 4 && before - z > SKIM + 1e-6 ? 'slot' : 'cut'); });
    before = z;
  }
  go.up(o.clear);
  follow(moves, (m) => { for (const g of o.guard || []) if (m.z < o.clear - 1e-6 && outOf(g, m.x, m.y) < R + 0.1) throw new Error(inTheWay(g)); });
  return moves;
}
