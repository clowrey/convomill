// part_ends.js - where a cut from one side ends when another side makes the room behind a wall: a slot through a wall into a pocket goes a little out of the
// wall, not down to the pocket's far side. No page and no GPU here (tested with node --test); lengths are inches in the setup's program.
//
// For each cell of the setup's look at the part (viewOf()): what of the metal over the part's floor is this side's own? What an earlier holding has taken is gone,
// and what a later one takes anyway stays for that one: only where it has metal of its own to cut in the same pocket, so that it surely gets there. Under the
// lowest metal of its own nothing is left to do. Where that is well over the part's floor, the cut ends there.
import { viewOf } from '../pockets/part_pockets.js';
import { heightsAt } from '../holes/part_holes.js';
import { blankSetup, otherFace } from '../part_geom.js';
import { turnBetween, gridOf, mapOf, through, workFor } from './part_sides.js';
import { hypot } from '../length.js';

const PAST = 0.02;                 // how far a cutter goes out of the wall, besides what the look at it is not exact to
const WIDE = 0.3;                 // a gap between two walls that is worth going through quickly
const LEAST = 0.04;                // with less than this under it the cut goes on to the floor: a slab so thin is nobody's

/** how deep a later side goes in each cell of its own look, for the metal that only it gets to; Infinity: not at all. before: the setups before it, with how those end */
function claimOf(res, setup, before, ends) {
  const w = workFor(res, before, setup, null, ends), { nx, ny, height, bottom } = w.v, to = new Float32Array(nx * ny).fill(Infinity), levels = new Map();
  for (let c = 0; c < to.length; c++) if (w.core[c]) { const z = Math.max(height[c], bottom), k = Math.ceil(z / 0.02 - 1e-3); if (!levels.has(k)) levels.set(k, []); levels.get(k).push(c); }
  // from the lowest floor up: all that is open to it at that height is cut with it
  for (const k of [...levels.keys()].sort((a, b) => a - b)) {
    const go = [], high = k * 0.02 + 2e-4, z = Math.min(high, Math.max(...levels.get(k).map((c) => Math.max(height[c], bottom))));
    for (const c of levels.get(k)) if (to[c] === Infinity) { to[c] = z; go.push(c); }
    while (go.length) {
      const c = go.pop(), i = c % nx, j = (c - i) / nx;
      for (const [q, ok] of [[c - 1, i > 0], [c + 1, i < nx - 1], [c - nx, j > 0], [c + nx, j < ny - 1]]) if (ok && to[q] === Infinity && height[q] <= high) { to[q] = z; go.push(q); }
    }
  }
  return to;
}

/** the heights a side leaves in the cells of its look: the part's, or what its round cutters really left over that (more than a cell beside what they cut) */
function leftBy(view, height, made) {
  if (!made) return height;
  const { nx, ny, cx, cy, X0, Y0 } = view, [dx, dy] = [made.span[0] / made.w, made.span[1] / made.h], out = Float32Array.from(height), within = (v, n) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = X0 + (i + 0.5) * cx - made.lo[0], y = Y0 + (j + 0.5) * cy - made.lo[1], rx = Math.max(cx, dx), ry = Math.max(cy, dy);
    let low = Infinity;
    for (let b = within((y - ry) / dy, made.h); b <= within((y + ry) / dy, made.h); b++) for (let a = within((x - rx) / dx, made.w); a <= within((x + rx) / dx, made.w); a++) low = Math.min(low, made.z[b * made.w + a]);
    if (low > out[j * nx + i] + 0.005) out[j * nx + i] = low;
  }
  return out;
}

/**
 * before: the setups that are done, ends: how each of them ends (what this gives for it, or null), made: the heights each of them really left
 * (a round cutter leaves metal in the corners of a room), where that is known, after: the faces that come later, in their order; not: one that nothing is left to,
 * says: gets `own`: how far down there is metal of this side's own in its round holes, over the cells of viewOf(res, setup): a drill comes out there in a room
 *    that another side makes (Infinity: none; -Infinity: not in a hole), or null
 * -> null: every cut goes down to the part's floor; else {to: per cell of viewOf(res, setup) where the cut ends (-Infinity: at the part's floor), height: the part's heights
 *    with that as a floor (holes: this side's own round ones, that need no pocket), floors: [{z, seeds: cells, next: for a wall with another one of its own under it: where that begins, with nothing between them}], under(x, y, z): is z under such an end, key}
 */
export function endsOf(res, setup, before, after, ends = [], holes = [], not = '', made = [], says = {}) {
  says.own = null;
  const later = after.filter((f) => f !== setup.face && f !== not);
  if (!before.length && !later.length) return null;
  const v = viewOf(res, setup), { nx, ny, cx, cy, height } = v, { nz, cz, X, Y, Z } = gridOf(v), done = [...before, setup], blank = (f) => blankSetup(res, f), others = [];
  before.forEach((s, i) => { const view = viewOf(res, s), at = ends[i] || null; others.push({ view, turn: turnBetween(res, setup, s), map: { ...mapOf(view), z: leftBy(view, at ? at.height : view.height, made[i]) }, at }); });
  for (const f of later) {
    // (what the ones between can do as well is not its own)
    const s = blank(f), view = viewOf(res, s), z = claimOf(res, s, [...done, ...after.slice(0, after.indexOf(f)).filter((q) => q !== setup.face).map(blank)], ends);
    // (what is seen through a hole in the wall across from it, on the far half of the part, is that side's, though this one gets to it with a long reach)
    if (f === otherFace(setup.face) && !not && z.some((q) => q < Infinity)) { const mid = (view.topZ + view.bottom) / 2; for (let c = 0; c < z.length; c++) if (view.height[c] < mid && z[c] > mid) z[c] = mid; }
    if (z.some((q) => q < Infinity)) others.push({ view, turn: turnBetween(res, setup, s), map: { ...mapOf(view), z }, claim: z });
  }
  if (!others.length) return null;
  const ways = others.map((o) => through(o.turn, o.map, X, Y, Z)), thin = 1.6 * Math.max(cx, cy, ...others.map(({ view }) => Math.max(view.cx, view.cy))) + cz;
  /** does one of them take this very place? (where a wall runs through a cell) */
  const taken = (x, y, z) => others.some(({ view, turn: { rows, shift }, map, at, claim }) => {
    const [a, b, c] = rows.map((r, i) => r[0] * x + r[1] * y + r[2] * z + shift[i]);
    if (a < view.X0 || a > view.X1 || b < view.Y0 || b > view.Y1) return true;
    const q = view.cellAt(a, b), i = q % view.nx, j = (q - i) / view.nx;
    if (claim) { let low = Infinity; for (let n = Math.max(0, j - 1); n <= Math.min(view.ny - 1, j + 1); n++) for (let m = Math.max(0, i - 1); m <= Math.min(view.nx - 1, i + 1); m++) low = Math.min(low, map.z[n * view.nx + m]); if (!(low < c)) return false; }
    else if (at && at.to[q] > c) return false;
    return !heightsAt(view.tri, a, b).some((h) => h > c);
  });
  const own = new Float32Array(nx * ny).fill(Infinity), open = new Uint8Array(nx * ny), floorOf = (c) => Math.max(height[c], v.bottom);
  const walls = [];                        // [{from: the end of a wall, next: where the one under it begins, over the cells}], from the lowest gap up
  let some = false;
  const at = new Int32Array(ways.length), up = new Float64Array(ways.length);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, floor = floorOf(c), low = Math.max(0, Math.ceil((floor - v.bottom) / cz - 0.5));
    let off = low >= nz;
    for (let q = 0; q < ways.length; q++) { const w = ways[q]; at[q] = w.add[0][i] + w.add[1][j]; up[q] = w.high[0][i] + w.high[1][j]; if (w.off[0][i] || w.off[1][j]) off = true; }
    if (off) continue;
    let [run, below, nth] = [0, null, 0];
    for (let k = low; k <= nz; k++) {
      let gone = k === nz;
      for (let q = 0; q < ways.length && !gone; q++) { const w = ways[q]; gone = w.off[2][k] === 1 || w.z[at[q] + w.add[2][k]] < up[q] + w.high[2][k]; }
      if (!gone) { run += 1; if (run * cz <= thin) continue; }
      if (!run) continue;
      const from = k - (gone ? run : run - 1);
      if (run * cz > thin || !taken(X[i], Y[j], v.bottom + (from + run / 2) * cz)) {
        const z = v.bottom + from * cz;
        if (own[c] === Infinity) own[c] = Math.max(floor, z);
        else if (z - cz - PAST - below > WIDE) { const w = (walls[nth] ||= { from: new Float32Array(nx * ny).fill(Infinity), next: new Float32Array(nx * ny) }); w.from[c] = z; w.next[c] = below; nth += 1; }
        // (on to its top: what is over that is a gap when an earlier side has taken it)
        let t = k;
        for (; t < nz; t++) { let gone = false; for (let q = 0; q < ways.length && !gone; q++) { const w = ways[q]; gone = w.off[2][t] === 1 || w.z[at[q] + w.add[2][t]] < up[q] + w.high[2][t]; } if (gone) break; }
        if (t >= nz || !before.length) break;
        below = v.bottom + (t + 1) * cz;
        k = t;
      }
      run = 0;
    }
    if (own[c] < Infinity && own[c] - cz - PAST - floor > LEAST) { open[c] = 1; some = true; }
  }
  /** is it in a round hole? That one is drilled or bored by itself */
  const inHole = (c) => holes.some((h) => hypot(v.X0 + (c % nx + 0.5) * cx - h.x, v.Y0 + (Math.floor(c / nx) + 0.5) * cy - h.y) < h.levels[0].r + 1.5 * Math.max(cx, cy));
  if (holes.length) says.own = own.map((z, c) => (inHole(c) ? z - cz - PAST : -Infinity));
  if (!some && !walls.length) return null;
  // cells side by side with about the same end are one cut
  const flood = (open, own, put) => {
    const near = Math.max(0.03, 4 * Math.max(cx, cy) + 2 * cz), seen = new Uint8Array(nx * ny);
    for (let s = 0; s < seen.length; s++) {
      if (!open[s] || seen[s]) continue;
      const cells = [s], rim = [];
      let z = Infinity;
      seen[s] = 1;
      for (let n = 0; n < cells.length; n++) {
        const c = cells[n], i = c % nx, j = (c - i) / nx;
        z = Math.min(z, own[c]);
        for (const [q, ok] of [[c - 1, i > 0], [c + 1, i < nx - 1], [c - nx, j > 0], [c + nx, j < ny - 1]]) {
          if (!ok || seen[q]) continue;
          if (open[q] && Math.abs(own[q] - own[c]) < near) { seen[q] = 1; cells.push(q); } else if (!open[q]) rim.push(height[q]);
        }
      }
      z = Math.fround(z - cz - PAST);
      // (a floor beside it that is hardly deeper: down to that, and it is one floor)
      const beside = Math.max(...rim.filter((h) => h < z && h > z - 0.06), -Infinity);
      if (beside > -Infinity) z = beside;
      const mine = cells.filter((c) => floorOf(c) < z - 0.01);
      if (mine.filter((c) => !inHole(c)).length < 9) continue;
      put(z, mine);
    }
  };
  const to = new Float32Array(nx * ny).fill(-Infinity), floors = [];
  /** the cells next to this one */
  const round = (c) => { const i = c % nx, j = (c - i) / nx; return [i > 0 && c - 1, i < nx - 1 && c + 1, j > 0 && c - nx, j < ny - 1 && c + nx].filter((q) => q !== false); };
  if (some) {
    const parts = [], of = new Int32Array(nx * ny).fill(-1), now = Float32Array.from(height);          // now: how deep it is cut in each cell
    flood(open, own, (z, mine) => { for (const c of mine) { of[c] = parts.length; now[c] = Math.max(height[c], z); } parts.push({ z, mine }); });
    // (beside it may be a place where nothing is left for this side at all, as it is gone or another one takes it: round a hub between two flanges, say, outside of the smaller one.
    // And a row of cells along a wall that seems to go deeper is only the grid. The end goes on over both, or the cut would go right through there to what holds the piece)
    const deeper = (q, p) => of[q] < 0 && height[q] < p.z - 0.01 && !inHole(q), put = (q, p) => { of[q] = parts.indexOf(p); now[q] = Math.max(height[q], p.z); p.mine.push(q); };
    /** the cells from this one on that are only a row along a wall, nowhere five wide; none when they are more */
    const rowFrom = (s, p) => {
      const row = [s], is = new Set(row), mine = (q) => deeper(q, p) && own[q] < Infinity;
      for (let n = 0; n < row.length; n++) {
        const i = row[n] % nx, j = (row[n] - i) / nx;
        let wide = true;
        for (let b = -2; b <= 2 && wide; b++) for (let a = -2; a <= 2 && wide; a++) wide = i + a >= 0 && j + b >= 0 && i + a < nx && j + b < ny && mine((j + b) * nx + i + a);
        if (wide) return [];
        for (const q of round(row[n])) if (!is.has(q) && mine(q)) { is.add(q); row.push(q); }
      }
      return row;
    };
    for (const p of parts) {
      const wide = new Set();
      for (let i = 0; i < p.mine.length; i++) for (const q of round(p.mine[i])) {
        if (!deeper(q, p) || wide.has(q)) continue;
        if (own[q] === Infinity) { put(q, p); continue; }
        const row = rowFrom(q, p);
        for (const c of row) put(c, p);
        if (!row.length) wide.add(q);
      }
    }
    // (a few cells in it that look like metal of their own, over the same floor: only where walls cross in them)
    const level = (a, b) => a === b || Math.abs(a - b) < 0.05, seen = new Uint8Array(nx * ny);
    for (const [n, p] of parts.entries()) for (const c of p.mine.slice()) for (const s of round(c)) {
      if (of[s] >= 0 || seen[s] || !(height[s] < p.z - 0.01)) continue;
      const few = [s], is = new Set(few);
      let same = true;
      for (let i = 0; i < few.length && few.length < 9 && same; i++) for (const q of round(few[i])) {
        if (is.has(q) || !(height[q] < p.z - 0.01)) continue;
        if (of[q] < 0) { is.add(q); few.push(q); } else same = same && of[q] === n && level(height[q], height[few[i]]);
      }
      for (const q of few) seen[q] = 1;
      if (same && few.length < 9) for (const q of few) { of[q] = n; now[q] = Math.max(height[q], p.z); p.mine.push(q); }
    }
    // (where the same pocket goes on deeper beside it with no wall between them, it is cut as deep as that: there is nothing for a cutter to go round)
    for (let again = true; again;) {
      again = false;
      for (const p of parts) {
        let beside = 0, z = p.z;
        for (const c of p.mine) for (const q of round(c)) { const to = Math.max(now[q], height[c], v.bottom); if (to < p.z - 0.01 && !inHole(q)) { beside += 1; z = Math.min(z, to); } }
        if (beside < 4) continue;
        p.z = z;
        again = true;
        for (const c of p.mine) now[c] = Math.max(height[c], z);
      }
    }
    for (const { z, mine } of parts) {
      const cells = mine.filter((c) => floorOf(c) < z - 0.01);
      if (cells.length < 9) continue;
      for (const c of cells) to[c] = z;
      floors.push({ z, seeds: cells });
    }
  }
  /** is this all of the pocket at this height, and not only a part of it that has a gap under it? */
  const alone = (mine, z) => {
    const is = new Uint8Array(nx * ny), go = [...mine];
    for (const c of mine) is[c] = 1;
    for (let more = 0; go.length;) for (const q of round(go.pop())) if (!is[q] && Math.max(height[q], to[q]) <= z) { is[q] = 1; go.push(q); if ((more += 1) > 0.05 * mine.length) return false; }
    return true;
  };
  for (const w of walls) flood(w.from.map((z) => (z < Infinity ? 1 : 0)), w.from, (z, mine) => { const next = Math.max(...mine.map((c) => w.next[c])); if (z - next > WIDE / 2 && alone(mine, z)) floors.push({ z, seeds: mine, next }); });
  if (!floors.length) return null;
  const all = Float32Array.from(height, (h, c) => Math.max(h, to[c]));
  return { to, height: all, floors, under: (x, y, z) => z < to[v.cellAt(x, y)] - 1e-4, key: floors.map((f) => `${f.z.toFixed(5)} ${f.seeds.length} ${f.seeds[0]}`).join() };
}
