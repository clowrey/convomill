// next_pick.js - which cut made the place that was pressed in the 3D view, as far as that can be told from the moves alone: the last one whose cutter
// touches the place with its end or its side, a ball with its round end and a pointed cutter with its slope. A place that no cut touches gives none.

const NEAR = 0.02, SAME = 0.003;        // inches: so far from the place a cut may be, and two that are that close are both on it

/** how far the place p is from what a cutter of radius r cuts on its way from a to b; Infinity: beside it */
function offFrom(p, a, b, r) {
  if (Math.max(a[0], b[0]) + r + NEAR < p[0] || Math.min(a[0], b[0]) - r - NEAR > p[0]) return Infinity;
  const d = [b[0] - a[0], b[1] - a[1]], l2 = d[0] * d[0] + d[1] * d[1], flat = l2 > 1e-12;
  const t = flat ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2)) : 0, away = Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]);
  if (away > r + NEAR) return Infinity;
  // the tip's height there; straight down it is at all of them
  const [low, high] = flat ? [a[2] + t * (b[2] - a[2]), a[2] + t * (b[2] - a[2])] : [Math.min(a[2], b[2]), Math.max(a[2], b[2])];
  if (p[2] < low - NEAR) return Infinity;
  return Math.min(Math.max(0, low - p[2], p[2] - high), Math.abs(away - r));          // from its end, from its side
}

/** the same for a cutter that is not flat below: how wide it is so high over its tip says its shape. (With its tip at the nearest place of the way: passes over curved faces are short and close together) */
function offShape(p, a, b, r, shape) {
  if (Math.max(a[0], b[0]) + r + NEAR < p[0] || Math.min(a[0], b[0]) - r - NEAR > p[0] || Math.max(a[1], b[1]) + r + NEAR < p[1] || Math.min(a[1], b[1]) - r - NEAR > p[1]) return Infinity;
  const d = b.map((v, i) => v - a[i]), l2 = d.reduce((n, v) => n + v * v, 0), up = shape.ball ? r : 0, t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - up - a[2]) * d[2]) / l2)) : 0;
  const at = a.map((v, i) => v + t * d[i]), away = Math.hypot(p[0] - at[0], p[1] - at[1]), high = p[2] - at[2];
  if (high < -NEAR || away > r + NEAR) return Infinity;
  if (shape.ball) return high < r ? Math.abs(Math.hypot(away, high - r) - r) : Math.abs(away - r);
  // (square to its slope)
  const wide = shape.tip / 2 + high * Math.tan(shape.angle / 2);
  return wide >= r ? Math.abs(away - r) : Math.min(Math.abs(away - wide) * Math.cos(shape.angle / 2), away <= shape.tip / 2 + NEAR ? Math.abs(high) : Infinity);
}
/** what of a cutter's profile counts here: null: flat below */
const shapeOf = (q) => (q && q.shape === 'ball' ? { ball: true } : q && q.shape === 'chamfer' && q.tip_angle > 0 ? { tip: Number(q.tip_dia) || 0, angle: q.tip_angle * Math.PI / 180 } : null);

/** the move that made the place p ([x, y, z] in inches), and how far from it that is: {i: its index, or -1, off}. segments: the program's, table: {T: its diameter}, profiles: {T: its shape} */
export function nearestMove(p, segments, table, profiles = {}) {
  let best = -1, by = NEAR;
  const shapes = new Map();
  segments.forEach((s, i) => {
    const r = s.type === 'rapid' ? 0 : (Number(table[s.tool]) || 0) / 2;
    if (!r) return;
    if (!shapes.has(s.tool)) shapes.set(s.tool, shapeOf(profiles[s.tool]));
    const q = s.points && s.points.length > 1 ? s.points : [s.start, s.end], shape = shapes.get(s.tool);
    let off = Infinity;
    for (let k = 1; k < q.length; k += 1) off = Math.min(off, shape ? offShape(p, q[k - 1], q[k], r, shape) : offFrom(p, q[k - 1], q[k], r));
    if (off < NEAR && off <= by + SAME) { best = i; by = Math.min(by, off); }
  });
  return { i: best, off: by };
}
/** its index, or -1 */
export const moveAt = (p, segments, table, profiles = {}) => nearestMove(p, segments, table, profiles).i;

/** The same for a program with several holdings (stationsOf() in whole_view.js), whichever of them made the place: p as the k-th has it, back: turns one of its {rows, shift} round, at: puts a point through one
 *  -> [{k, h, p: the place as that holding has it, from, to: its moves}]: the k-th itself first, then those before it, then those after it */
export function placesIn(stations, k, p, { at, back }) {
  const here = stations[k], out = [{ k, h: here.h, p, from: here.from, to: here.to }], add = (s, q) => { if (!out.some((o) => o.k === s.k)) out.push({ k: s.k, h: s.h, p: q, from: s.from, to: s.to }); };
  for (const b of here.before) { const s = stations.find((q) => q.h === b.h && q.from === b.from); if (s) add(s, at(b, p)); }
  for (const s of stations.slice(k + 1)) { const b = s.before.find((q) => q.h === here.h && q.from === here.from); if (b) add(s, at(back(b), p)); }
  return out;
}
/** which cut it was then: {line: the G-code line, q: that one of placesIn()}, or null */
export function cutAt(places, segments, table, profiles) {
  let best = null;
  for (const q of places) { const { i, off } = nearestMove(q.p, segments.slice(q.from, q.to), table, profiles); if (i >= 0 && (!best || off < best.off - SAME)) best = { off, line: Number(segments[q.from + i].line), q }; }
  return best && { line: best.line, q: best.q };
}

/** where a line of sight {o, dir} meets the height z, or null */
export const onLevel = ({ o, dir }, z) => { const s = Math.abs(dir[2]) < 1e-9 ? -1 : (z - o[2]) / dir[2]; return s > 0 ? [o[0] + dir[0] * s, o[1] + dir[1] * s, z] : null; };
