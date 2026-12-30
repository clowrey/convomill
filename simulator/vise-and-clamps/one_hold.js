// one_hold.js - how a program that is cut in one clamping sits in the vise, for the picture only: such a program says nothing of it (one for a whole part does: part_hold.js). It is told from
// its block and its moves: the jaws go where the block's sides are left alone, below everything that is cut there. No page here (node --test test_one_hold.mjs).
import { cleanVise, depthsOf, deeperOf } from '../../planner/holding/part_hold.js';
import { viseBoxes } from './vise_view.js';

const CLEAR = 0.03;          // inches between the jaws' top and the lowest cut beside them

/** the lowest that a cutter gets where the jaws are, for jaws that close along axis a (0: X, 1: Y): under them it must not go. box: {min, max} of the block, tools: {number: diameter} */
function lowestAt(a, box, segments, tools) {
  let low = Infinity;
  for (const s of segments) {
    const z = Math.min(s.start[2], s.end[2]);
    if (z >= low) continue;
    const r = (Number(tools[s.tool]) || 0) / 2, arc = Array.isArray(s.arc) && s.arc.length === 3 ? [s.arc[a] - Math.abs(s.arc[2]), s.arc[a] + Math.abs(s.arc[2])] : [], at = [s.start[a], s.end[a], ...arc];
    if (Math.min(...at) - r < box.min[a] - 1e-4 || Math.max(...at) + r > box.max[a] + 1e-4) low = z;
  }
  return low;
}
/** is the block cut away all along its four sides, right through or down to less than 0.1 in? Then a clamp can stand nowhere outside of the part. (Where tabs or a ring leave a rim, it can) */
function roundIt(box, segments, tools) {
  const got = [[], [], [], []], thin = Math.min(0.1, 0.25 * (box.max[2] - box.min[2]));
  for (const s of segments) {
    if (s.type === 'rapid' || Math.min(s.start[2], s.end[2]) > box.min[2] + thin) continue;
    const r = (Number(tools[s.tool]) || 0) / 2, lo = [0, 1].map((a) => Math.min(s.start[a], s.end[a]) - r), hi = [0, 1].map((a) => Math.max(s.start[a], s.end[a]) + r);
    for (const a of [0, 1]) { if (lo[a] < box.min[a] + 1e-3) got[2 * a].push([lo[1 - a], hi[1 - a]]); if (hi[a] > box.max[a] - 1e-3) got[2 * a + 1].push([lo[1 - a], hi[1 - a]]); }
  }
  return got.every((list, i) => {
    const b = i < 2 ? 1 : 0, end = box.max[b];
    let at = box.min[b], bare = 0;
    for (const [lo, hi] of list.sort((p, q) => p[0] - q[0])) { if (lo > at) bare += Math.min(lo, end) - Math.min(at, end); at = Math.max(at, hi); }
    return bare + Math.max(0, end - at) < 0.1 * (end - box.min[b]);
  });
}
/**
 * p: {segments, workpiece: {min, max, estimated}, tool_table}, vise: the shop's (cleanVise()), prefer: 'X' | 'Y', how its jaws close
 * -> a holding as vise_view.js draws it, {how, box}, or {why: in words} when an ordinary vise can't hold it like that
 */
export function heldInOne({ segments, workpiece: box, tool_table: tools, units }, vise, prefer = 'Y') {
  const v = cleanVise(vise), high = box.max[2] - box.min[2];
  let why = '';
  for (const jaws of prefer === 'X' ? ['X', 'Y'] : ['Y', 'X']) {
    const a = jaws === 'Y' ? 1 : 0, open = box.max[a] - box.min[a], free = lowestAt(a, box, segments, tools || {}) - box.min[2] - CLEAR;
    if (open > v.open + 1e-6) { why ||= units === 'mm' ? `it is ${Math.round(open * 25.4)} mm wide and the vise opens ${Math.round(v.open * 25.4)}` : `it is ${+open.toFixed(2)} in wide and the vise opens ${+v.open.toFixed(2)}`; continue; }
    const grip = [...deeperOf(v, high, free), ...depthsOf(v, Math.min(0.4 * high, 1, free))].filter((d) => d > 0.05)[0];
    if (!grip) { why ||= 'it is cut right down beside the jaws'; continue; }
    const b = 1 - a, at = [0, 0, box.min[2]];
    at[a] = v.fixed === 'front' ? box.min[a] : box.max[a];
    at[b] = v.stop === 'right' ? box.max[b] : box.min[b];
    return { box: { min: box.min, max: box.max }, how: { kind: 'vise', jaws, grip, at: [box.min[a], box.max[a]], lies: { z: box.min[2] }, high: v.high, wide: v.wide, stop: v.stop, fixed: v.fixed, touch: { at } } };
  }
  return { why };
}
/** the board under a block, wider than that all round: clamps stand on it, too */
export const boardUnder = (w, room = 1.5) => ({ lo: [w.min[0] - room, w.min[1] - room, w.min[2] - 0.75], hi: [w.max[0] + room, w.max[1] + room, w.min[2]], tone: 'board' });
/** {boxes: the vise for clamp_view.js, or the board under what no jaw can hold, says: that in words, '' in a vise}; no boxes where nothing is known: no block, a second side (its piece is no block any more), a preview, several in vises. open: how far the jaws are open, 0 to 1 */
export function oneHold(p, vise, prefer, open = 0) {
  const w = p && p.workpiece, segments = (p && p.result && p.result.segments) || [];
  if (!w || !w.min || !w.max || w.estimated || p.preview || p.before || (p.origin || {}).other_side || p.vises || !segments.length) return { boxes: [], says: '' };
  const h = heldInOne({ segments, workpiece: w, tool_table: p.tool_table, units: p.units }, vise, prefer);
  if (h.how) return { boxes: viseBoxes(h, { kind: (vise || {}).kind, open: 0.35 * open }), says: '' };
  // no jaw gets hold of it: it lies on a board that may be cut into
  return { boxes: [boardUnder(w)], says: `On a board, ${roundIt(w, segments, p.tool_table || {}) ? 'stuck down flat: it is cut all the way round, and no clamp can stay on it' : 'with clamps or tape'}. ${/^it is cut/.test(h.why) ? 'In a vise the cutter would run into the jaws' : `No vise: ${h.why}`}` };
}
/** The same for the setup sheet and Get ready: 'in a vise, 0.25 in deep in the jaws, on parallels 1.5 in high', or that it lies on a board and why; '' where nothing is known */
export function heldSaid(p, vise, mm = false, prefer) {
  const { boxes, says } = oneHold(p, vise, prefer), of = (v) => (mm ? `${+(v * 25.4).toFixed(1)} mm` : `${+v.toFixed(3)} in`);
  if (!boxes.length) return '';
  if (says) return `${says.charAt(0).toLowerCase()}${says.slice(1)}`;
  const { how } = heldInOne({ segments: p.result.segments, workpiece: p.workpiece, tool_table: p.tool_table }, vise, prefer);
  return `in a vise, ${of(how.grip)} deep in the jaws${how.jaws === 'X' ? ', which close left to right' : ''}, on parallels ${of(how.high - how.grip)} high`;
}
/** the same, only what is drawn */
export const oneVise = (...a) => oneHold(...a).boxes;
