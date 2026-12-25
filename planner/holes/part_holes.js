// part_holes.js - the round holes of a finished part, as one setup's drill sees them from above.
// Works on what the PART page's script gave (faces, triangles, declared threads); no page, no GPU.
// Lengths here are inches in the setup's program coordinates, whatever the script's units are.
import { setupFrame } from '../part_geom.js';
import { least, most } from '../pockets/part_offset.js';
import { hypot } from '../length.js';

const NEAR = 2e-4;                 // the same place, or the same size
const UP = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };

/** the largest angle (degrees) with no point of the round face in it: 180 for a slot's end */
function gapAround(pts, x, y) {
  const a = pts.filter((p) => hypot(p[0] - x, p[1] - y) > NEAR).map((p) => Math.atan2(p[1] - y, p[0] - x)).sort((p, q) => p - q);
  if (a.length < 3) return 360;
  let gap = a[0] + 2 * Math.PI - a[a.length - 1];
  for (let i = 1; i < a.length; i++) gap = Math.max(gap, a[i] - a[i - 1]);
  return gap * 180 / Math.PI;
}

const WALL = 1e-14;          // (twice the area that a triangle has from above)
const placed = new WeakMap(), MOST_PLACED = 2e6;
/** A big skin's triangles by where they are, so that not all are looked at for one place: {at(x, y): its square, or -1, first, list: the offsets of the triangles over square k are list[first[k]] to
 *  list[first[k + 1] - 1], in order}. Each is only in the squares that it really covers, and a wall in none: long thin triangles between the holes of a plate, each in all squares of its
 *  rectangle, took more than a gigabyte for a hundred holes. The squares are bigger where the list would be longer than `most` */
export function placesOf(tri, most = MOST_PLACED) {
  const e = 1e-6;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tri.length; i += 3) { x0 = Math.min(x0, tri[i]); x1 = Math.max(x1, tri[i]); y0 = Math.min(y0, tri[i + 1]); y1 = Math.max(y1, tri[i + 1]); }
  let B = Math.min(200, Math.ceil(Math.sqrt(tri.length / 40)));
  const bin = (v, a, b) => Math.max(0, Math.min(B - 1, Math.floor((v - a) / (b - a || 1) * B)));
  /** put(square, triangle) for each */
  const each = (put) => {
    const high = (y1 - y0 || 1) / B;
    for (let i = 0; i < tri.length; i += 9) {
      const ax = tri[i], ay = tri[i + 1], bx = tri[i + 3], by = tri[i + 4], cx = tri[i + 6], cy = tri[i + 7];
      if (Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) < WALL) continue;
      const j0 = bin(Math.min(ay, by, cy) - e, y0, y1), j1 = bin(Math.max(ay, by, cy) + e, y0, y1);
      for (let j = j0; j <= j1; j++) {
        // what of it lies in this row, a hair more on every side
        const lo = y0 + j * high - 2 * e, hi = y0 + (j + 1) * high + 2 * e;
        let [from, to] = [Infinity, -Infinity];
        for (let n = 0; n < 3; n++) {
          const px = tri[i + 3 * n], py = tri[i + 3 * n + 1], m = (n + 1) % 3, qx = tri[i + 3 * m], qy = tri[i + 3 * m + 1];
          if (py >= lo && py <= hi) { from = Math.min(from, px); to = Math.max(to, px); }
          for (const y of [lo, hi]) if ((py < y) !== (qy < y)) { const x = px + (qx - px) * (y - py) / (qy - py); from = Math.min(from, x); to = Math.max(to, x); }
        }
        if (from > to) continue;
        for (let k = bin(from - e, x0, x1), k1 = bin(to + e, x0, x1); k <= k1; k++) put(j * B + k, i);
      }
    }
  };
  let first = null;
  for (;;) {
    first = new Uint32Array(B * B + 1);
    each((k) => { first[k + 1] += 1; });
    let all = 0;
    for (let k = 1; k <= B * B; k++) { all += first[k]; first[k] = all; }
    if (all <= most || B < 2) break;
    B = Math.ceil(B / 2);
  }
  const list = new Uint32Array(first[B * B]), next = first.slice();
  each((k, i) => { list[next[k]++] = i; });
  return { at: (x, y) => (x < x0 - e || x > x1 + e || y < y0 - e || y > y1 + e ? -1 : bin(y, y0, y1) * B + bin(x, x0, x1)), first, list };
}

/** heights at which a vertical line at x, y passes through the part's skin */
export function heightsAt(tri, x, y) {
  const out = [];
  let some = null, n = 0, N = tri.length / 9;
  if (tri.length > 360) {
    some = placed.get(tri);
    if (!some) placed.set(tri, some = placesOf(tri));
    const k = some.at(x, y);
    if (k < 0) return out;
    n = some.first[k]; N = some.first[k + 1];
  }
  for (; n < N; n++) {
    const i = some ? some.list[n] : n * 9;
    const ax = tri[i], ay = tri[i + 1], bx = tri[i + 3], by = tri[i + 4], cx = tri[i + 6], cy = tri[i + 7];
    const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < WALL) continue;                     // a wall
    const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / d;
    const v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
    if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) { const az = tri[i + 2]; out.push(az + u * (tri[i + 5] - az) + v * (tri[i + 8] - az)); }
  }
  return out;
}

const skins = new WeakMap(), MOST_KEPT = 1e7;
/** The points and triangles of a skin as they lie for a setup: worked out once for a part, whoever plans it (they hang on its own long lists of numbers, that nobody writes into: freshPart()) -> {sets: the points of each face with the lowest and the highest, tri} */
function layOut(res, setup, put) {
  const key = JSON.stringify([res.units, setup.face, setup.origin, res.bounds, res.faces.length]), list = skins.get(res.verts) || [], was = list.find((q) => q.key === key && q.tris === res.tris);
  if (was) return was;
  const sets = [], tri = new Float64Array(res.tris.length * 3);
  let v0 = 0, t0 = 0;
  for (const f of res.faces) {
    const pts = [];
    for (let i = 0; i < f.v; i++) pts.push(put([res.verts[(v0 + i) * 3], res.verts[(v0 + i) * 3 + 1], res.verts[(v0 + i) * 3 + 2]]));
    for (let t = t0; t < t0 + f.t; t++) for (let j = 0; j < 3; j++) { const p = pts[res.tris[t * 3 + j]], o = (t * 3 + j) * 3; tri[o] = p[0]; tri[o + 1] = p[1]; tri[o + 2] = p[2]; }
    const z = pts.map((p) => p[2]);
    sets.push({ pts, lo: least(z), hi: most(z) });
    v0 += f.v;
    t0 += f.t;
  }
  const made = { key, tris: res.tris, sets, tri };
  list.push(made);
  for (let all = list.reduce((n, q) => n + q.tri.length, 0); all > MOST_KEPT && list.length > 1;) all -= list.shift().tri.length;
  skins.set(res.verts, list);
  return made;
}
/** the part's skin in a setup's program coordinates: its faces with their points, and all triangles in a row */
export function skinOf(res, setup) {
  const k = res.units === 'mm' ? 1 / 25.4 : 1;
  const { rows, zero } = setupFrame(setup, res.bounds);
  const turn = (p) => rows.map((r) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2]);
  const put = (p) => turn(p).map((v, i) => (v - zero[i]) * k);
  const { sets, tri } = layOut(res, setup, put);
  let t0 = 0;
  const faces = res.faces.map((f, index) => { const q = { ...f, index, t0, ...sets[index] }; t0 += f.t; return q; });
  return { faces, tri, turn, put, k };
}

/**
 * The holes a setup can reach from above: [{x, y, levels, end, gap}], levels from the top down:
 *   {type: 'cyl', r, top, bottom, faces, thread?, ream?}        thread, ream: the declaration, lengths in inches
 *   {type: 'cone', r, r2, top, bottom, faces}            r at its top, r2 at its bottom (0: a drill's point)
 * end: 'open' (gap: how far below the next surface is; Infinity if none), 'flat' or 'point'.
 * mouth: a wide bore that opens wider and wider underneath, with nothing of the part under its wall.
 * flare: where it comes out it opens into the point of a drill that made a wider hole from the other side: so far below its end that hole is wide. An end mill cuts that one flat, down to there
 *   only, so this hole has to go on as far or a thin ring stays between the two; left out where there is none.
 * tip: the faces that are left of its drill's point, where it ends in something else, as in a hole that crosses it (its end is 'point' then, too: the drill makes them); left out where there are none.
 * lost: the setup's declared threads and reamed holes that are not in one of these.
 * odd: round walls with something standing inside them (a boss, a groove's middle): not holes.
 */
export function findHoles(res, setup) {
  const { faces, tri, turn, put, k } = skinOf(res, setup);

  // upright round walls that go all the way round (a wall can come in several faces)
  const walls = [];
  for (const f of faces) {
    if (f.type !== 'CYLINDER' || !f.hole || Math.abs(turn(f.axis.slice(3))[2]) < 1 - 1e-6) continue;
    const [x, y] = put(f.axis.slice(0, 3));
    const r = f.radius * k;
    const w = walls.find((q) => hypot(q.x - x, q.y - y) < NEAR && Math.abs(q.r - r) < NEAR && f.lo <= q.hi + NEAR && f.hi >= q.lo - NEAR);
    if (w) { w.pts.push(...f.pts); w.faces.push(f.index); w.lo = Math.min(w.lo, f.lo); w.hi = Math.max(w.hi, f.hi); }
    else walls.push({ x, y, r, lo: f.lo, hi: f.hi, pts: [...f.pts], faces: [f.index] });
  }
  const axes = [];
  for (const w of walls) {
    if (gapAround(w.pts, w.x, w.y) > 60 || w.hi - w.lo < NEAR) continue;
    let a = axes.find((q) => hypot(q.x - w.x, q.y - w.y) < NEAR);
    if (!a) axes.push(a = { x: w.x, y: w.y, levels: [] });
    a.levels.push({ type: 'cyl', r: w.r, top: w.hi, bottom: w.lo, faces: w.faces });
  }
  // cones round the same axis that widen upwards: countersinks and drill points
  for (const f of faces) {
    if (f.type !== 'CONE' || f.hi - f.lo < NEAR) continue;
    for (const a of axes) {
      const at = (z) => f.pts.filter((p) => Math.abs(p[2] - z) < NEAR).map((p) => hypot(p[0] - a.x, p[1] - a.y));
      const [up, down] = [at(f.hi), at(f.lo)];
      const [r, r2] = [Math.max(...up), Math.max(...down)];
      if (r <= r2 || Math.min(...up) < r - 10 * NEAR || Math.min(...down) < r2 - 10 * NEAR) continue;
      if (f.pts.some((p) => Math.abs(hypot(p[0] - a.x, p[1] - a.y) - (r2 + (r - r2) * (p[2] - f.lo) / (f.hi - f.lo))) > 10 * NEAR)) continue;
      const same = a.levels.find((l) => l.type === 'cone' && Math.abs(l.top - f.hi) < NEAR && Math.abs(l.bottom - f.lo) < NEAR);
      if (same) { same.faces.push(f.index); same.pts.push(...f.pts); }
      else a.levels.push({ type: 'cone', r, r2: r2 < 10 * NEAR ? 0 : r2, top: f.hi, bottom: f.lo, faces: [f.index], pts: [...f.pts] });
      break;
    }
  }

  const holes = [];
  for (const a of axes) {
    const levels = a.levels.filter((l) => l.type === 'cyl' || gapAround(l.pts, a.x, a.y) <= 60).sort((p, q) => q.top - p.top || q.r - p.r);
    for (const l of levels) delete l.pts;
    // one hole is a run of levels that touch, each no wider than the one above it
    // (a wide ring round the same middle, whose top is where the narrower level begins, is no part of it: the latest that it goes on from is looked for)
    const runs = [];
    for (const l of levels) {
      const run = runs.findLast((q) => { const last = q.levels[q.levels.length - 1]; return Math.abs(last.bottom - l.top) < NEAR * 5 && l.r <= (last.type === 'cone' ? last.r2 : last.r) + NEAR * 5; });
      if (run) run.levels.push(l); else runs.push({ x: a.x, y: a.y, levels: [l] });
    }
    holes.push(...runs);
  }

  /** how high the cone is that a hole opens into underneath, when it is as blunt as a drill's point: 0: none */
  function flareOf(h, last) {
    for (const f of faces) {
      if (f.type !== 'CONE' || Math.abs(f.hi - last.bottom) > NEAR * 5) continue;
      const far = f.pts.map((p) => hypot(p[0] - h.x, p[1] - h.y)), ends = [f.hi, f.lo].map((z) => far.filter((_q, i) => Math.abs(f.pts[i][2] - z) < NEAR)), [r, r2] = ends.map((e) => Math.max(...e));
      if (ends.every((e) => e.length && Math.max(...e) - Math.min(...e) < 10 * NEAR) && Math.abs(r - last.r) < NEAR * 5 && r2 > r && f.hi - f.lo < 0.8 * (r2 - r)) return f.hi - f.lo;
    }
    return 0;
  }
  /** what is left of the drill's point under a hole that ends in another one: pieces of a cone round its axis, that no whole point is */
  function tipOf(h, last) {
    const slope = 0.6009, on = (p) => Math.abs((last.bottom - p[2]) - (last.r - hypot(p[0] - h.x, p[1] - h.y)) * slope) < 10 * NEAR;
    return faces.filter((f) => f.type === 'CONE' && f.hi <= last.bottom + NEAR * 5 && f.pts.every(on)).map((f) => f.index);
  }
  const odd = [];
  const inCone = (h, r, z) => h.levels.some((l) => l.type === 'cone' && r >= l.r2 - NEAR && r <= l.r + NEAR && z <= l.top + NEAR && z >= l.bottom - NEAR);
  const open = holes.filter((h) => {
    const first = h.levels[0], last = h.levels[h.levels.length - 1];
    if (last.type === 'cone' && h.levels.length === 1) return false;
    const spots = (r) => [0.4, 2.7, 4.9].map((t) => heightsAt(tri, h.x + r * Math.cos(t), h.y + r * Math.sin(t)));
    if ([...spots(first.r * 0.35), ...spots(first.r * 0.93)].some((zs) => zs.some((z) => z > first.top + NEAR * 5))) return false;   // covered
    // nothing may stand inside it: the ring round a boss or a groove is not a hole
    const floor = (r) => Math.min(...h.levels.filter((l) => (l.type === 'cyl' ? l.r : l.r2) >= r).map((l) => l.bottom), first.type === 'cone' ? first.top : first.bottom);
    // (looked at a little inside a narrower level, never right on its wall: 0.55 of a 1.25 seat is the wall of the 11/16 hole in it)
    const clear = (r) => { const l = h.levels.find((q) => q.type === 'cyl' && r <= q.r + NEAR * 5 && r > 0.97 * q.r); return l ? 0.97 * l.r : r; };
    if ([0.1, 0.25, 0.4, 0.55, 0.7, 0.8, 0.9].map((q) => clear(first.r * q)).some((r) => spots(r).some((zs) => zs.some((z) => z > floor(r) + NEAR * 10 && !inCone(h, r, z))))) {
      odd.push(h);
      return false;
    }
    if (last.type === 'cone' && last.r2 === 0) { h.end = 'point'; h.gap = 0; return true; }
    const tip = last.type === 'cyl' ? tipOf(h, last) : [];
    if (tip.length) { Object.assign(h, { end: 'point', gap: 0, tip }); return true; }
    const r = last.type === 'cone' ? last.r2 : last.r;
    const below = spots(r * 0.35).flat().filter((z) => z < last.bottom + NEAR * 5);
    h.gap = below.length ? last.bottom - Math.max(...below) : Infinity;
    h.end = h.gap < NEAR * 10 ? 'flat' : 'open';
    const flare = h.end === 'open' && last.type === 'cyl' ? flareOf(h, last) : 0;
    if (flare) h.flare = flare;
    // (a wide bore that opens in a long rounding or cone: all round it there is nothing under its wall, and right beside that the part goes on further down. Not one that comes out over open space, as in the flange of an angle)
    const under = (r) => Array.from({ length: 24 }, (_q, i) => i * Math.PI / 12).map((t) => heightsAt(tri, h.x + r * Math.cos(t), h.y + r * Math.sin(t)).filter((z) => z < last.bottom - NEAR * 10));
    if (h.end === 'open' && h.gap === Infinity && last.type === 'cyl' && last.r > 0.25 && under(0.99 * last.r).every((zs) => !zs.length) && under(last.r + 0.02).every((zs) => zs.length)) h.mouth = true;
    return true;
  });

  // the declared threads, each in the level its tap drill made
  const lost = [];
  for (const [id, t] of (res.threads || []).entries()) {
    const up = turn(UP[t.face])[2];
    if (!(up > 0.999 || (up < -0.999 && t.depth == null))) continue;
    const [x, y] = put(t.at);
    const l = open.filter((h) => hypot(h.x - x, h.y - y) < NEAR * 5).flatMap((h) => h.levels).find((q) => q.type === 'cyl' && !q.thread && Math.abs(q.r - t.drill * k / 2) < NEAR * 5);
    const thread = { name: t.thread, ...(t.by_size ? { by_size: true } : {}), kind: t.kind, method: t.method || null, major: t.major * k, pitch: t.pitch * k, drill: t.drill * k,
      depth: t.depth == null ? null : t.depth * k, x, y, id };
    if (l) l.thread = thread;
    else lost.push(thread);
  }
  // and the holes that are to be reamed
  for (const t of res.reams || []) {
    const up = turn(UP[t.face])[2];
    if (!(up > 0.999 || (up < -0.999 && t.depth == null))) continue;
    const [x, y, z] = put(t.at);
    const l = open.filter((h) => hypot(h.x - x, h.y - y) < NEAR * 5).flatMap((h) => h.levels).find((q) => q.type === 'cyl' && !q.thread && !q.ream && Math.abs(q.r - t.dia * k / 2) < NEAR);
    const ream = { name: t.name, ...(t.by_size ? { by_size: true } : {}), floor: t.depth == null ? null : z - t.depth * k, x, y };       // (floor: down to where it has its full size)
    if (l) l.ream = ream;
    else lost.push(ream);
  }
  return { holes: open, lost, odd };
}

/** Which setup makes what: a hole open on both sides is made in the first setup that reaches it.
 *  A thread that goes only part of the way into such a hole is still made from its own side: that level is `drilled`.
 *  -> {holes, lost, odd, elsewhere: [hole]} for the named setup; missing: threads and reamed holes no setup can reach. */
export function holesOfSetup(res, setups, setup, keep = (s, h) => h) {
  const done = new Set(), threads = new Set();
  let mine = { holes: [], lost: [], odd: [] };
  const elsewhere = [];
  for (const s of setups) {
    const found = findHoles(res, s);
    const holes = [];
    for (const q of found.holes) {
      const h = keep(s, q);
      if (!h) { for (const l of q.levels) if (l.thread || l.ream) found.lost.push(l.thread || l.ream); continue; }
      const levels = h.levels.filter((l) => !l.faces.some((i) => done.has(i)) || (l.thread && !threads.has(l.thread.id) && (l.drilled = true)));
      if (!levels.length) { if (s === setup) elsewhere.push(h); continue; }
      holes.push({ ...h, levels, cut: h.levels.filter((l) => !levels.includes(l)) });
    }
    if (s === setup) { mine = { holes, lost: found.lost, odd: found.odd }; break; }
    for (const h of holes) for (const l of h.levels) { if (l.thread) threads.add(l.thread.id); for (const i of l.faces) done.add(i); }
  }
  const reach = (t) => setups.some((s) => { const u = setupFrame(s, res.bounds).rows[2]; const d = UP[t.face]; const c = u[0] * d[0] + u[1] * d[1] + u[2] * d[2]; return c > 0.999 || (c < -0.999 && t.depth == null); });
  return { ...mine, elsewhere, missing: [...(res.threads || []), ...(res.reams || [])].filter((t) => !reach(t)) };
}
