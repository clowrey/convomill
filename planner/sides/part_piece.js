// part_piece.js - a piece between its two sides: what the program of the first side has left standing, what of that a
// cutter gets to once the piece is turned over, and what is left when both sides are cut.
// Heights over the same places, as seen from above; lengths are inches. No page and no GPU here (tested with node --test).
//
// piece: the first side as it was cut, {lo, span, w, h, z: heights, bottom: its block's underside, rows, shift: a point p of
// the second side's program is at rows * p + shift in the first one's}. Its top lies underneath in the second one.
import { outsideCells, compareHeights } from '../part_geom.js';

const TAB = 0.075;                 // a tab that holds the part in its stock is lower than this, and is sawn through (tabsOf)
/** ... and of a part that is hardly thicker than that, what is as high as nearly all of it is no tab: nobody has cut there */
const tabOf = (high) => (high > 0 ? Math.min(TAB, 0.8 * high) : TAB);
const SMALL = 0.5;                 // the radius of the biggest cutter whose round corner can be what is left

/** the lowest metal the first side left at a place of the second one's program and beside it; -Infinity: nothing there */
function leftAt(piece, x, y, more = 1) {
  const { lo, span, w, h, z, rows, shift } = piece;
  const a = Math.floor((rows[0][0] * x + rows[0][1] * y + shift[0] - lo[0]) / span[0] * w), b = Math.floor((rows[1][0] * x + rows[1][1] * y + shift[1] - lo[1]) / span[1] * h);
  if (a < 0 || b < 0 || a >= w || b >= h) return -Infinity;
  let low = Infinity;
  for (let j = Math.max(0, b - more); j <= Math.min(h - 1, b + more); j++) for (let i = Math.max(0, a - more); i <= Math.min(w - 1, a + more); i++) low = Math.min(low, z[j * w + i]);
  return low <= piece.bottom + 1e-3 ? -Infinity : low;
}
/** where the metal begins there, from below, in the second side's program: Infinity where nothing stands */
export const underAt = (piece, x, y, more) => piece.shift[2] - leftAt(piece, x, y, more);

/** the same, only just there, and Infinity where the first side's cutters have been all the way down to its jaws or past them */
export function emptyBelow(piece, x, y) {
  const { lo, span, w, h, z, rows, shift } = piece;
  const a = Math.floor((rows[0][0] * x + rows[0][1] * y + shift[0] - lo[0]) / span[0] * w), b = Math.floor((rows[1][0] * x + rows[1][1] * y + shift[1] - lo[1]) / span[1] * h);
  return a < 0 || b < 0 || a >= w || b >= h ? Infinity : shift[2] - z[b * w + a];
}

/** places that touch: visit(cells, {w, h}) for each run of marked cells */
function places(mark, nx, ny, cx, cy, visit) {
  const todo = Uint8Array.from(mark, (v) => (v ? 1 : 0));
  for (let s = 0; s < todo.length; s++) {
    if (!todo[s]) continue;
    const cells = [s];
    let [i0, i1, j0, j1] = [nx, 0, ny, 0];
    todo[s] = 0;
    for (let n = 0; n < cells.length; n++) {
      const c = cells[n], i = c % nx, j = (c - i) / nx;
      i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
      for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (todo[b * nx + a]) { todo[b * nx + a] = 0; cells.push(b * nx + a); }
    }
    visit(cells, { w: (i1 - i0 + 1) * cx, h: (j1 - j0 + 1) * cy, area: cells.length * cx * cy });
  }
}
/** a round cutter's radius in an inside corner, or as good as nothing (as onlyCorners() in step_design.js) */
export const isSmall = (q, cell) => Math.max(q.w, q.h) <= 3 * cell || (Math.max(q.w, q.h) <= 1.3 * SMALL + 2 * cell && q.area <= 0.5 * q.w * q.h + cell * Math.max(q.w, q.h));

/**
 * Where the part has nothing at all and the first side has left metal all the same: a hole it did not make, a way round the
 * part it could not go. The radius it leaves in a corner does not count, nor do the tabs.
 * v: the part as the second side sees it, {nx, ny, cx, cy, X0, Y0, height}; top: the part's top there
 * -> {under: where the metal begins in each cell, Infinity where nothing stands, outside: the share of what is round the
 *     part inside of its own box that stands, low: how far down that goes, but for a radius that stays in an inside corner}, or null when there is no such place
 */
export function stillStands(piece, v, top) {
  const { nx, ny, cx, cy, X0, Y0, height } = v, n = nx * ny, mark = new Uint8Array(n), from = new Float32Array(n).fill(Infinity), out = outsideCells(height, nx, ny);
  const clear = (c) => { const i = c % nx, j = (c - i) / nx; for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (height[b * nx + a] !== -Infinity) return false; return true; };
  let round = 0, any = false;
  const tab = tabOf(v.topZ - v.bottom), stand = [];
  for (let c = 0; c < n; c++) {
    if (height[c] !== -Infinity) continue;
    round += out[c];
    const low = underAt(piece, X0 + (c % nx + 0.5) * cx, Y0 + (Math.floor(c / nx) + 0.5) * cy);
    // (over the part's own top it is faced off, or it is the slab the part stands on)
    if (!(low < top - 0.004)) continue;
    if (out[c]) stand.push(c);
    from[c] = low;
    if (clear(c)) mark[c] = 1;
  }
  const under = new Float32Array(n).fill(Infinity);
  places(mark, nx, ny, cx, cy, (cells, q) => {
    if (isSmall(q, Math.max(cx, cy)) || (cells.some((c) => out[c]) && cells.every((c) => from[c] > top - tab))) return;
    any = true;
    for (const c of cells) under[c] = from[c];
  });
  if (!any) return null;
  // (what the jaws had stands to one height all the way round: only what goes further down than most of it is looked at place by place)
  const most = stand.map((c) => from[c]).sort((a, b) => a - b)[stand.length >> 1] - 0.01, further = new Uint8Array(n);
  let deep = Infinity;
  for (const c of stand) if (from[c] < most) further[c] = 1; else deep = Math.min(deep, from[c]);
  places(further, nx, ny, cx, cy, (cells, q) => { if (!isSmall(q, Math.max(cx, cy))) for (const c of cells) deep = Math.min(deep, from[c]); });
  return { under, outside: round ? stand.length / round : 0, low: deep };
}

/** Where the part has nothing: how far down it reaches round each such place, the lowest of its underside beside it. A hole that comes out
 *  in a pocket underneath ends at that pocket's floor: what is under that is the other side's work. Infinity where the part is */
export function rimsOf(low, w, h) {
  const out = new Float32Array(w * h).fill(Infinity);
  places(Uint8Array.from(low, (v) => (v === Infinity ? 1 : 0)), w, h, 1, 1, (cells) => {
    let rim = Infinity;
    for (const c of cells) { const i = c % w, j = (c - i) / w; for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) rim = Math.min(rim, low[b * w + a]); }
    for (const c of cells) out[c] = rim;
  });
  return out;
}

/** A piece that was sawn out of its block: a copy of its map of heights without the frame, and without what is left of the tabs. v: the part as the same side sees it (viewOf()) */
export function sawnOut(piece, v) {
  const { w, h, lo, span, bottom } = piece, z = Float32Array.from(piece.z), n = w * h, go = [], mine = new Uint8Array(n), low = bottom - 1e-3, tab = tabOf(v.topZ - v.bottom);
  for (let c = 0; c < n; c++) { const i = Math.floor((lo[0] + (c % w + 0.5) / w * span[0] - v.X0) / v.cx), j = Math.floor((lo[1] + (Math.floor(c / w) + 0.5) / h * span[1] - v.Y0) / v.cy); if (i >= 0 && j >= 0 && i < v.nx && j < v.ny && v.height[j * v.nx + i] > -Infinity) { mine[c] = 1; go.push(c); } }
  const on = (c) => { if (!mine[c] && z[c] > v.bottom + tab) { mine[c] = 2; go.push(c); } };
  while (go.length) { const c = go.pop(), i = c % w; if (i) on(c - 1); if (i < w - 1) on(c + 1); if (c >= w) on(c - w); if (c < n - w) on(c + w); }
  // (more than tabs holds it: then nobody can saw it out, and it stays as it is)
  for (let i = 0; i < w; i++) if (mine[i] === 2 || mine[n - 1 - i] === 2) return null;
  for (let j = 0; j < h; j++) if (mine[j * w] === 2 || mine[j * w + w - 1] === 2) return null;
  for (let c = 0; c < n; c++) if (!mine[c]) z[c] = Math.min(z[c], low);
  return { ...piece, z };
}

/** how much of the way round the part, just outside of its box, is still solid (share, 0 to 1), and how high that stands
 *  (high): the tabs do not count. In the first side's own coordinates; from: only what stands higher than this counts */
export function heldRound(piece, box, block, from = piece.bottom) {
  const own = { ...piece, rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shift: [0, 0, 0] };
  const tab = tabOf(box.max[2] - box.min[2]);
  let all = 0, solid = 0, high = -Infinity;
  for (const [a, side, sign] of [[0, 'min', -1], [0, 'max', 1], [1, 'min', -1], [1, 'max', 1]]) {
    const over = sign * (block[side][a] - box[side][a]), b = 1 - a, long = box.max[b] - box.min[b], n = Math.max(8, Math.ceil(long / 0.03));
    for (let i = 0; i < n; i++) {
      all += 1;
      if (over < 0.004) continue;                                     // air: the block ends there
      const p = [0, 0];
      p[a] = box[side][a] + sign * Math.min(0.03, over / 2);
      p[b] = box.min[b] + (i + 0.5) / n * long;
      const z = leftAt(own, ...p);
      if (z > from + tab) { solid += 1; high = Math.max(high, z); }
    }
  }
  return { share: solid / all, high };
}

/** a map with a disc rolled over it: at each place the highest under a cutter of radius r standing there (sign 1), or the lowest (-1) */
function rolled(map, w, h, cx, cy, r, sign) {
  const n = Math.floor(r / cy), out = new Float32Array(w * h).fill(-Infinity), rows = [];
  for (let b = -n; b <= n; b++) rows.push([b, Math.floor(Math.sqrt(Math.max(0, r * r - (b * cy) ** 2)) / cx)]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let m = -Infinity;
    for (const [b, a] of rows) { if (j + b < 0 || j + b >= h) continue; for (let c = (j + b) * w + Math.max(0, i - a); c <= (j + b) * w + Math.min(w - 1, i + a); c++) if (sign * map[c] > m) m = sign * map[c]; }
    out[j * w + i] = m;
  }
  if (sign < 0) for (let c = 0; c < out.length; c++) out[c] = -out[c];
  return out;
}
/**
 * What turning the piece over is good for. All as the first side sees it, over the same w x h cells of cx x cy:
 *   stock: the heights it leaves; part, low: the part's highest and lowest places (none: -Infinity, Infinity);
 *   bottom: the part's underside; r: the radius of the smallest cutter there is; skip: cells that don't count
 * -> {left: how much metal it leaves on, gone: how much of that a cutter gets to from the other side, stays: how much is
 *     left all the same, under: how deep the work on the part's underside is that a cutter gets to}
 * Metal that stands on the part is out of reach from there: the part itself is in the way.
 */
export function fromBelow({ stock, part, low, w, h, cx, cy, bottom, r, tol, skip = null }) {
  // how far up a cutter gets from below: no further than the lowest of the part over its whole width
  const up = rolled(rolled(low, w, h, cx, cy, r, -1), w, h, cx, cy, r, 1), cell = Math.max(cx, cy), rim = rimsOf(low, w, h);
  const res = { left: 0, gone: 0, stays: 0, under: 0 }, open = new Uint8Array(w * h), deep = new Float32Array(w * h);
  for (let c = 0; c < w * h; c++) {
    const i = c % w, j = (c - i) / w;
    let high = -Infinity, least = Infinity;
    for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) { high = Math.max(high, part[b * w + a]); least = Math.min(least, low[b * w + a]); }
    const over = stock[c] - Math.max(high, bottom, high === -Infinity && rim[c] < Infinity ? rim[c] : -Infinity);
    if (over > tol && !(skip && skip[c])) {
      res.left = Math.max(res.left, over);
      if (high === -Infinity) open[c] = 1; else res.stays = Math.max(res.stays, over);
    }
    const work = least === Infinity ? 0 : Math.min(up[c], least) - bottom;
    if (work > tol) deep[c] = work;
  }
  // what the round of a cutter leaves in a corner it leaves there from the other side too
  places(open, w, h, cx, cy, (cells, q) => {
    const small = isSmall(q, cell);
    for (const c of cells) { const over = stock[c] - bottom, gone = small ? 0 : Math.max(0, Math.min(over, up[c] - bottom)); res.gone = Math.max(res.gone, gone); if (over - gone > tol) res.stays = Math.max(res.stays, over - gone); }
  });
  // (a row of cells along an edge is only the grid)
  places(deep, w, h, cx, cy, (cells, q) => { if (Math.min(q.w, q.h) > 3 * cell) for (const c of cells) res.under = Math.max(res.under, deep[c]); });
  return res;
}

/** the first side's cells in the second one's program: {lo, span, at(c): the cell of a map over that rectangle}. (The two look
 *  at each other: one of X and Y runs the other way.) */
export function cellsOf(piece) {
  const { lo, span, w, h, rows, shift } = piece, way = [rows[0][0], rows[1][1]];
  const ends = way.map((s, k) => [s * (lo[k] - shift[k]), s * (lo[k] + span[k] - shift[k])]);
  return { lo: ends.map((e) => Math.min(...e)), span: [span[0], span[1]], at: (c) => { const i = c % w, j = (c - i) / w; return (way[1] > 0 ? j : h - 1 - j) * w + (way[0] > 0 ? i : w - 1 - i); } };
}
/**
 * What is left when both sides are cut: the first side looked at again as it was, less what the second one has taken off.
 *   cut: the heights of the second side when it is cut {lo, span, w, h, z}, in its own program; top: the part's top there
 *   low: the part's lowest places in that program over the rectangle of cellsOf(piece), as many cells as the piece; Infinity: none
 * -> as compareHeights() has it for the first side; `through`: the most of it is where the part has nothing at all
 */
export function afterBoth({ cut, piece, low, top, tol }) {
  const { w, h, z, rows, shift } = piece, { lo, span, at } = cellsOf(piece), n = w * h, part = new Float32Array(n), stock = new Float32Array(n), bottom = shift[2] - top;
  /** the lowest the second side has cut at a place and beside it; null beside its block: what the first one had there has come off */
  const cutAt = (x, y) => {
    const a = Math.floor((x - cut.lo[0]) / cut.span[0] * cut.w), b = Math.floor((y - cut.lo[1]) / cut.span[1] * cut.h);
    if (a < 0 || b < 0 || a >= cut.w || b >= cut.h) return null;
    let m = Infinity;
    for (let j = Math.max(0, b - 1); j <= Math.min(cut.h - 1, b + 1); j++) for (let i = Math.max(0, a - 1); i <= Math.min(cut.w - 1, a + 1); i++) m = Math.min(m, cut.z[j * cut.w + i]);
    return m;
  };
  for (let c = 0; c < n; c++) {
    const q = at(c);
    part[c] = shift[2] - low[q];
    stock[c] = z[c];
    if (low[q] !== Infinity) continue;
    // where the part has nothing: what stands between the two cuts (over the part's top it is faced off, or sawn off)
    const t = z[c] <= piece.bottom + 1e-3 ? null : cutAt(lo[0] + (q % w + 0.5) / w * span[0], lo[1] + (Math.floor(q / w) + 0.5) / h * span[1]);
    stock[c] = t === null ? -Infinity : bottom + Math.max(0, z[c] - Math.max(bottom, shift[2] - t));
  }
  const r = compareHeights({ stock, part, outside: outsideCells(part, w, h), w, h, lo: piece.lo, span: piece.span, bottom, tol });
  if (r.leftAt) r.through = part[Math.floor((r.leftAt[1] - piece.lo[1]) / piece.span[1] * h) * w + Math.floor((r.leftAt[0] - piece.lo[0]) / piece.span[0] * w)] === -Infinity;
  return r;
}
