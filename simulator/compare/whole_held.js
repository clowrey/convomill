// whole_held.js - COMPARE of a program for a whole part (part_whole.js), holding by holding: the part as a holding has it, and how much of the metal that is left on
// after one of them the others take away. What one side sees standing is no fault as long as another one cuts it: only what stands after all of them is left on.
// No page and no GPU here (tested with node --test); the heights come from whoever has them: the 3D view (next_stage.js) or the moves (heightsOf() in whole_now.js).
// Lengths are inches.
import { placePart, outsideCells, compareHeights } from '../../planner/part_geom.js';
import { sideWork } from '../../planner/sides/part_sides.js';
import { placesOf } from '../../planner/several-parts/part_copies.js';
import { jawsPart } from '../../planner/holding/soft_jaws.js';
import { back } from '../../planner/read-program/whole_view.js';
import { onlyCorners, onlySpecks } from '../../planner/read-files/step_design.js';
import { butOf } from '../../planner/sides/part_left.js';

/** The finished part as one of the holdings has it, for the 3D view. res: the part as it was built, whole: what is kept with the program (keptWhole()).
 *  (The other holdings have to be its setups: only so it is known which side cuts what goes right through it) */
export function placeFor(res, whole, h) {
  // (where soft jaws are cut those are the part)
  if (h.fixture) { const q = jawsPart(h.shape, 'inch', { gap: true }); return placePart(q, q.setups[0], 'inch'); }
  const as = (q) => ({ name: q.setup, face: q.face, origin: q.origin }), setups = whole ? whole.holdings.filter((q) => q.ok && !q.fixture).map(as) : [as(h)], own = setups.find((q) => q.face === h.face) || setups[0], all = { ...res, setups }, placed = placePart(all, own, 'inch');
  if (h.copies) placed.copies = placesOf(h.copies);
  if (own.face.slice(1) !== setups[0].face.slice(1)) { let work = null; placed.side = () => (work ||= sideWork(all, own)); }
  return placed;
}

/** the lowest at each place of a map and beside it: a wall may be a cell off, and that is no metal that stands */
function lowest({ w, h, z }) {
  const row = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = j * w + i; row[c] = Math.min(z[c], i ? z[c - 1] : Infinity, i < w - 1 ? z[c + 1] : Infinity); }
  for (let c = 0; c < w * h; c++) out[c] = Math.min(row[c], c >= w ? row[c - w] : Infinity, c < w * (h - 1) ? row[c + w] : Infinity);
  return out;
}

/**
 * What stays when all holdings are done, looked at from each of them.
 * stations: stationsOf(); rows: [{k: its station, h, cut: {lo, span, w, h, z}: the heights that it leaves by itself, of what goes into the vise, part: {z, floors, tops}: the part's heights over the same cells and what compareHeights() takes with them, bottom: the part's underside}], one for each holding
 * -> for each row {now: what stands after this holding and those before it, stays: what stands after all of them}, each as compareHeights() gives it (without what is too deep), and later: the number of the holding that takes the most of the rest, or 0
 */
export function heldByAll(stations, rows, tol) {
  const kept = new Map(), low = (q) => { if (!kept.has(q)) kept.set(q, lowest(q.cut)); return kept.get(q); };
  return rows.map((r) => {
    if (!(r.left > tol)) return { now: 0, left: 0, stays: null, later: 0 };
    const s = stations[r.k], { lo, span, w, h, z } = r.cut, at = s.h.copies ? placesOf(s.h.copies)[0] : null, room = at && { min: [0, 1].map((a) => s.h.box.min[a] + at[a]), max: [0, 1].map((a) => s.h.box.max[a] + at[a]) };
    const others = rows.filter((q) => q !== r).map((q) => {
      const t = stations[q.k], e = q.k < r.k ? s.before.find((b) => b.h === q.h) : t.before.find((b) => b.h === r.h), turn = e && (q.k < r.k ? e : back(e));
      return turn && { q, early: q.k < r.k, turn, f: q.cut, low: low(q), at: [turn.rows[0], turn.rows[1], turn.rows[2]].map((v, a) => [...v, turn.shift[a]]) };
    }).filter(Boolean);
    const out = outsideCells(r.part.z, w, h), now = Float32Array.from(z), all = Float32Array.from(z), took = new Map();
    /** is a place cut away there? (what lies beside the piece as it goes in is gone already) */
    const gone = ({ f, low, at: [X, Y, Z] }, x, y, u) => {
      const i = Math.floor((X[0] * x + X[1] * y + X[2] * u + X[3] - f.lo[0]) / f.span[0] * f.w), j = Math.floor((Y[0] * x + Y[1] * y + Y[2] * u + Y[3] - f.lo[1]) / f.span[1] * f.h);
      return i < 0 || j < 0 || i >= f.w || j >= f.h || Z[0] * x + Z[1] * y + Z[2] * u + Z[3] > low[j * f.w + i] - tol;
    };
    for (let c = 0; c < w * h; c++) {
      const from = Math.max(r.part.z[c], r.bottom), i = c % w, j = (c - i) / w, x = lo[0] + (i + 0.5) / w * span[0], y = lo[1] + (j + 0.5) / h * span[1], high = z[c] - from;
      if (out[c] || !(high > tol)) continue;
      if (room && [x, y].some((v, a) => v < room.min[a] || v > room.max[a])) { now[c] = all[c] = from; continue; }
      const n = Math.max(3, Math.min(48, Math.ceil(high / 0.01)));
      let [here, end] = [0, 0];
      for (let l = 0; l < n; l++) {
        // (those before it come first in the list)
        const u = from + (l + 0.5) / n * high, by = others.find((o) => gone(o, x, y, u));
        if (by && by.early) continue;
        here += 1;
        if (!by) end += 1; else took.set(by.q.h.n, (took.get(by.q.h.n) || 0) + 1);
      }
      now[c] = from + here / n * high;
      all[c] = from + end / n * high;
    }
    const held = (stock) => compareHeights({ stock, part: r.part.z, outside: out, floors: r.part.floors, tops: r.part.tops, w, h, lo, span, bottom: r.bottom, tol }), stays = held(all);
    return { now: held(now).left, left: stays.left, stays, later: [...took].sort((a, b) => b[1] - a[1]).map(([k]) => k)[0] || 0 };
  });
}

/** What stays seen from a holding, without the places that the plan knows of (check.known, part_left.js) and that are no higher than it says: stays as it is, or with the other spots only */
export function unknown(r, check) {
  const mine = ((check && check.known) || []).filter((q) => q.face === r.h.face), s = r.stays;
  if (!s || !mine.length || r.h.copies || !s.spots) return s;
  const e = 3 * s.cell, spots = s.spots.filter((p) => !mine.some((q) => p.x - p.w / 2 > q.x0 - e && p.x + p.w / 2 < q.x0 + q.w + e && p.y - p.h / 2 > q.y0 - e && p.y + p.h / 2 < q.y0 + q.h + e && p.by < (q.ream ? 1 : 1.5) * q.by + 0.01 && (q.ream || p.area / Math.max(p.w, p.h) < q.wide + 2 * s.cell)));
  return spots.length === s.spots.length ? s : { ...s, spots, left: Math.max(0, ...spots.map((p) => p.by)) };
}

/**
 * What is left on when all of it is done, for the card and for COMPARE: both say what this says. rows: the holdings as the view has looked at them, each with stays: heldByAll()'s;
 * check: {done, words, corners} of the whole part (part_left.js) -> {left: how much stays that is a fault, 0: none, row: seen from which holding, but: what is no fault and is said, ', but for ...' or ''}
 */
export function wholeLeft(rows, check, len) {
  let [left, row, corners, specks] = [0, null, !!(check && check.corners), 0];
  for (const r of rows || []) {
    const stays = unknown(r, check);
    if (stays !== r.stays && r.stays && check.known.some((q) => !q.ream && q.face === r.h.face)) corners = true;
    if (!stays || !(stays.left > 0)) continue;
    if (onlySpecks(stays)) specks = Math.max(specks, stays.left);
    else if (onlyCorners(stays, 0.5)) corners = true;
    else if (stays.left > left) [left, row] = [stays.left, r];
  }
  return { left, row, but: butOf({ corners, known: (check && check.known) || [] }) || (specks ? `, but for specks of up to ${len(specks)}` : '') };
}
