// part_chamfer.js - chamfered edges: finding the slanted bands along a part's edges that a setup sees from above,
// and running a pointed cutter along them. Lengths are inches in the setup's program coordinates.
//
// The cutter's side has the band's slope, so its centre runs at one distance from the band's lower edge. That
// distance grows with how far the tip is let down past the edge: away from the tip the cutter cuts better.
import { skinSeen } from '../sides/part_sides.js';
import { SIDES } from '../read-files/step_design.js';
import { at, lengthOf, heading, isArc, withBox, flip, part, nearestOn, offsetLoops, startAt, circle } from '../pockets/part_offset.js';
import { viewOf, pen, openSide, quarters, follow } from '../pockets/part_pockets.js';
import { heightsAt } from '../holes/part_holes.js';
import { outsideCells, setupFrame } from '../part_geom.js';

const TAU = 2 * Math.PI;
const NEAR = 2e-4;
const WIDEST = 0.5;                // a slant wider or higher than this is a face of the part, not a broken edge
const STEP = 0.005;                // so far apart in height are the outlines that a cutter's cone is held against
const FIT = 5e-4;                  // round faces are measured on fine polygons

/** the arc that a round edge's points are on, counterclockwise */
export function arcThrough(pts, x, y, r) {
  const a = pts.map((p) => Math.atan2(p[1] - y, p[0] - x)).sort((p, q) => p - q);
  let [gap, from] = [a[0] + TAU - a[a.length - 1], a[0]];
  for (let i = 1; i < a.length; i++) if (a[i] - a[i - 1] > gap) [gap, from] = [a[i] - a[i - 1], a[i]];
  // a full turn's points have one more small gap, where they start over
  return { cx: x, cy: y, r, a0: from, sw: gap < 0.3 && a.length > 6 ? TAU : TAU - gap };
}

/**
 * One setup's slanted faces, seen from above:
 *   bands: [{index, lo, hi, wide, angle (from upright, degrees), edge: the lower edge, a line or an arc,
 *            up(x, y, t): the way from the edge's t to the band's upper edge, a unit vector}]
 *   upright: the faces that are walls here; other: slanted or rounded ones that are no such band; some: rounded ones seen
 *   for less than half, such as a rounded side below its widest place
 */
const OPEN = 0.2;           // so much of a round face that looks up, with nothing over it, is this side's to cut, however much more of it looks down
const STEEP = 0.05;         // so steep a piece of a round face is hidden by the next one now and then, though nothing lies over the face
function slantsOf(res, setup) {
  const { faces, tri, isUp } = viewOf(res, setup);
  const bands = [], upright = new Set(), other = [], some = [];
  for (const f of faces) {
    if (f.hi - f.lo < NEAR) continue;
    // (the triangles of a round wall lean where a slot or a step ends in it)
    if (isUp.get(f.index)) { upright.add(f.index); continue; }
    let steep = true, best = 0, n = null, area = 0, up = 0, over = 0;
    for (let t = f.t0 * 9; t < (f.t0 + f.t) * 9; t += 9) {
      const [ux, uy, uz, wx, wy, wz] = [tri[t + 3] - tri[t], tri[t + 4] - tri[t + 1], tri[t + 5] - tri[t + 2], tri[t + 6] - tri[t], tri[t + 7] - tri[t + 1], tri[t + 8] - tri[t + 2]];
      const c = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx], l = Math.hypot(...c);
      if (l < 1e-12) continue;
      if (Math.abs(c[2]) > 1e-3 * l) steep = false;
      if (l > best) { best = l; n = c.map((v) => v / l); }
      area += l;
      if (c[2] > 0) up += l;
      if (c[2] > STEEP * l) over += l;
    }
    if (steep) { upright.add(f.index); continue; }
    // only what is seen from above: the rest is made from another side, or can't be. How much of it looks up is known; of that, whether anything lies over it is looked at in some places, each
    // for as much of the area (a round face may have small pieces at one end and long ones at the other: by their number a closed body was now seen for more than half, now for less)
    const flat = f.type === 'PLANE', least = over > 0.1 * up ? STEEP : 0, looked = flat ? area : least ? over : up, places = 16;
    let seen = 0, all = 0, gone = 0;
    for (let t = f.t0; t < f.t0 + f.t && all < places; t++) {
      const o = t * 9, [ux, uy, uz, wx, wy, wz] = [3, 4, 5, 6, 7, 8].map((j) => tri[o + j] - tri[o + j % 3]), z = ux * wy - uy * wx, l = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, z);
      if (!flat && z <= least * l) continue;
      gone += l;
      if (gone < (all + 0.5) * looked / places) continue;
      const c = [0, 1, 2].map((j) => (tri[o + j] + tri[o + 3 + j] + tri[o + 6 + j]) / 3), y = Math.max(...heightsAt(tri, c[0], c[1])) <= c[2] + NEAR;
      while (all < places && gone >= (all + 0.5) * looked / places) { all += 1; if (y) seen += 1; }
    }
    // (half of a closed body looks up, give or take a hair; a few pieces along its rim do of a face that looks down; and what something lies over for half of it is another side's)
    // (a shaft that lies, with a keyway or a flat on top, looks up for less than half: all of that is in the open, and no other side gets to it)
    const share = all ? seen / all * (flat ? 1 : up / area) : 0, open = !flat && over > OPEN * area && seen > 0.9 * all;
    if ((share < 0.48 && !open) || seen <= all / 2) { if (share > 0.04 && !flat) some.push(f.index); continue; }
    const at0 = f.pts.filter((p) => p[2] < f.lo + NEAR), at1 = f.pts.filter((p) => p[2] > f.hi - NEAR);
    const high = f.hi - f.lo;
    let band = null;
    if (f.type === 'PLANE' && at0.length > 1 && at0.length + at1.length === f.pts.length) {
      const l = Math.hypot(n[0], n[1]);
      let m = [-n[0] / l, -n[1] / l];
      const s = (p) => p[0] * m[0] + p[1] * m[1];
      const wide = (at1.reduce((v, p) => v + s(p), 0) / at1.length) - (at0.reduce((v, p) => v + s(p), 0) / at0.length);
      if (wide < 0) m = m.map((v) => -v);
      const along = (p) => p[0] * -m[1] + p[1] * m[0];
      const [a, b] = [at0.reduce((q, p) => (along(p) < along(q) ? p : q)), at0.reduce((q, p) => (along(p) > along(q) ? p : q))];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-3) band = { wide: Math.abs(wide), edge: { x0: a[0], y0: a[1], x1: b[0], y1: b[1] }, up: () => m };
    } else if (f.type === 'CONE' && at0.length > 2 && at1.length > 2) {
      const [a, b] = [circle(at0), circle(at1)];
      if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 5 * NEAR && a[2] > 10 * NEAR
        && f.pts.every((p) => Math.abs(Math.hypot(p[0] - a[0], p[1] - a[1]) - (a[2] + (b[2] - a[2]) * (p[2] - f.lo) / high)) < 5 * NEAR)) {
        const out = b[2] > a[2] ? 1 : -1;
        band = { wide: Math.abs(b[2] - a[2]), edge: arcThrough(at0, ...a), up: (x, y) => { const l = Math.hypot(x - a[0], y - a[1]) || 1; return [out * (x - a[0]) / l, out * (y - a[1]) / l]; } };
      }
    }
    if (band && band.wide > NEAR && band.wide <= WIDEST && high <= WIDEST) bands.push({ index: f.index, lo: f.lo, hi: f.hi, angle: Math.atan(band.wide / high) * 180 / Math.PI, ...band });
    else other.push(f.index);
  }
  return { bands, upright, other, some };
}

/** is an upright face of a setup under something of the part, looked at from its top, for more than half of it? */
function roofed(res, setup, index) {
  const { faces, tri } = viewOf(res, setup), f = faces.find((q) => q.index === index), every = Math.max(1, Math.floor(f.t / 12));
  let under = 0, all = 0;
  for (let t = f.t0; t < f.t0 + f.t; t += every) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((j) => tri[t * 9 + k * 3 + j])), [u, w] = [1, 2].map((k) => p[k].map((q, j) => q - p[0][j])), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2]], l = Math.hypot(...n);
    if (l < 1e-12) continue;
    const c = [0, 1, 2].map((j) => (p[0][j] + p[1][j] + p[2][j]) / 3);
    all += 1;
    if (Math.max(-Infinity, ...heightsAt(tri, c[0] + 1e-3 * n[0] / l, c[1] + 1e-3 * n[1] / l)) > c[2] + NEAR) under += 1;
  }
  return under > all / 2;
}

const HAIR = 0.008;               // inches: what hangs over by less than that hides nothing that is worth a turn of the part
/** is a good part of this face seen from this side, and from none of those before it? */
function onlyFrom(res, before, setup) {
  const bit = (s) => 1 << SIDES.findIndex(([f]) => f === s.face), had = before.reduce((m, s) => m | bit(s), 0), now = bit(setup), all = new Map(), mine = new Map(), k = res.units === 'mm' ? 1 / 25.4 : 1;
  const from = before.map((s) => ({ tri: viewOf(res, s).tri, ...setupFrame(s, res.bounds) })), nearly = ({ at: p, n }) => from.some(({ tri, rows, zero }) => { const [x, y, z] = rows.map((r, i) => r[0] * (p[0] + HAIR * n[0]) + r[1] * (p[1] + HAIR * n[1]) + r[2] * (p[2] + HAIR * n[2]) - zero[i] * k); return !heightsAt(tri, x, y).some((h) => h > z); });
  for (const q of skinSeen(res)) { all.set(q.face, (all.get(q.face) || 0) + 1); if (q.see & now && !(q.see & had) && !nearly(q)) mine.set(q.face, (mine.get(q.face) || 0) + 1); }
  return (i) => (mine.get(i) || 0) > 0.12 * (all.get(i) || Infinity);
}

/** The slanted faces that are this setup's to make: not those an earlier one sees, nor the outside corners that the
 *  outline cuts. all: also what is seen from here of the rounded sides all round the part, though another setup sees more of them.
 *  -> {bands, other, outside(x, y): beside the part, through(x, y): nothing of it there, cell} */
export function chamfersOfSetup(res, setups, setup, all = false) {
  const axis = (s) => s.face.slice(1), done = new Set(), walls = new Map();
  for (const s of setups) {
    const { bands, upright, other, some } = slantsOf(res, s);
    if (s !== setup) {
      for (const b of bands) done.add(b.index);
      for (const i of other) done.add(i);
      if (axis(s) === axis(setups[0])) for (const i of upright) walls.set(i, [...(walls.get(i) || []), s]);
      continue;
    }
    // (a wall for another side is cut by that one, but not where something of the part lies over it, as over the ends of a pocket's chamfer in a side)
    const cut = (i) => (walls.get(i) || []).some((q) => !roofed(res, q, i)), made = (i) => done.has(i) || walls.has(i);
    const v = viewOf(res, setup), out = outsideCells(v.height, v.nx, v.ny);
    // (a hub between two flanges, or a ball on its stalk, from beside: one of the sides before this one has it among its walls or sees the other half of it, and a good part of it is only seen from here)
    const rest = axis(setup) === axis(setups[0]) ? null : onlyFrom(res, setups.slice(0, setups.indexOf(setup)), setup);
    const inBox = (x, y) => x > v.X0 && x < v.X1 && y > v.Y0 && y < v.Y1;
    const atEdge = (i) => v.faces[i].pts.some(([x, y]) => [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]].some(([a, b]) => { const [p, q] = [x + a * v.cx, y + b * v.cy]; return !inBox(p, q) || !!out[v.cellAt(p, q)]; }));
    return { view: v, bands: bands.filter((b) => !done.has(b.index) && !cut(b.index)), other: [...other.filter((i) => !made(i) || (rest && v.faces[i].type !== 'PLANE' && rest(i))), ...(all ? [...some, ...other.filter((i) => made(i) && !(rest && rest(i)) && v.faces[i].type !== 'PLANE')].filter(atEdge) : [])], cell: Math.max(v.cx, v.cy),
      outside: (x, y) => !inBox(x, y) || !!out[v.cellAt(x, y)], through: (x, y) => !inBox(x, y) || v.height[v.cellAt(x, y)] === -Infinity, paths: new Map() };
  }
  return null;
}

/** which of these walls can matter at a place: those that come as near as they need, or as near as `near`. By squares: a cutter's whole way asks this, a place every few thousandths */
function besideOf(walls, near) {
  if (walls.length < 24) return () => walls;
  const box = walls.map((w) => { const m = Math.max(w.need, near) + 1e-9; return [w.box[0] - m, w.box[1] - m, w.box[2] + m, w.box[3] + m]; });
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const b of box) { if (b[0] < x0) x0 = b[0]; if (b[1] < y0) y0 = b[1]; if (b[2] > x1) x1 = b[2]; if (b[3] > y1) y1 = b[3]; }
  const N = 48, none = [], w = (x1 - x0) / N || 1, h = (y1 - y0) / N || 1, at1 = (v, from, size) => Math.max(0, Math.min(N - 1, Math.floor((v - from) / size))), cells = Array.from({ length: N * N }, () => []);
  walls.forEach((wall, n) => { const b = box[n]; for (let j = at1(b[1], y0, h), e = at1(b[3], y0, h); j <= e; j++) for (let i = at1(b[0], x0, w), f = at1(b[2], x0, w); i <= f; i++) cells[j * N + i].push(wall); });
  return (x, y) => (x < x0 || x > x1 || y < y0 || y > y1 ? none : cells[at1(y, y0, h) * N + at1(x, x0, w)]);
}
/** all outlines of the part above the cutter's tip, each with how near the cutter's centre may come; soft: {lo, hi}: walls that
 *  end between these heights are cut away over the lower one, where a sharp edge is broken (part_edges.js) */
export function clearance(v, tipZ, tool, soft = null) {
  const list = new Map(), slope = tool.slope;
  const zs = [tipZ, ...v.breaks.filter((b) => b > tipZ + 1e-5 && b <= v.topZ + 1e-5)];
  for (let i = 1; i < zs.length; i++) {
    const [a, b] = [zs[i - 1], zs[i]], e = Math.min(NEAR, (b - a) / 4), at1 = [a + e, b - e];
    // Between two such heights an outline changes where a face there leans, and with it the walls that end in that face: a counterbore through a V is a whole circle at its foot and nothing at its
    // top. So as far up as the cutter gets wider it is looked at in small steps
    const wide = Math.min(b, tipZ + (tool.d - tool.tip) / 2 / slope);
    if (wide > a + 2 * STEP && v.faces.some((f) => f.lo < b - e && f.hi > a + e && !v.isUp.get(f.index))) { const n = Math.ceil((wide - a) / STEP); for (let k = 1; k <= n; k++) if (a + (wide - a) * k / n < b - e) at1.push(a + (wide - a) * k / n); }
    for (const h of at1) {
      const need = Math.min(tool.d / 2, tool.tip / 2 + ((soft && h > soft.lo && h < soft.hi ? soft.lo : h) - tipZ) * slope);
      for (const w of v.sectionAt(h)) {
        const k = (isArc(w) ? [w.cx, w.cy, w.r, w.a0, w.sw] : [w.x0, w.y0, w.x1, w.y1]).map((q) => Math.round(q * 2e4)).join();
        const old = list.get(k);
        if (!old || old.need < need) list.set(k, { ...withBox(w), need });
      }
    }
  }
  const walls = [...list.values()], near = 2 * Math.max(v.cx, v.cy), stands = v.standsOver(tipZ), beside = besideOf(walls, near);
  return (x, y) => {
    let d = Infinity;
    for (const w of beside(x, y)) {
      const far = Math.max(w.box[0] - x, x - w.box[2], w.box[1] - y, y - w.box[3]);
      if (far > w.need && far > near) continue;
      const n = nearestOn(w, x, y).d;
      if (n < w.need - FIT) return false;
      d = Math.min(d, n);
    }
    if (x <= v.X0 || x >= v.X1 || y <= v.Y0 || y >= v.Y1) return true;
    return d > near ? v.height[v.cellAt(x, y)] <= tipZ + NEAR : !stands(x, y);
  };
}

const long = (pieces) => pieces.reduce((n, e) => n + lengthOf(e), 0);
const meets = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3;
/** stretches of a run of pieces where ok(x, y) holds */
function stretches(pieces, closed, ok) {
  const bits = pieces.flatMap((e) => { const n = Math.max(1, Math.ceil(lengthOf(e) / 0.01)); return Array.from({ length: n }, (_v, k) => ({ e, a: k / n, b: (k + 1) / n })); });
  const yes = bits.map((b) => ok(...at(b.e, b.a)) && ok(...at(b.e, (b.a + b.b) / 2)) && ok(...at(b.e, b.b)));
  if (yes.every(Boolean)) return [{ pieces, closed }];
  // a closed one starts behind a place where it is interrupted
  const from = closed ? yes.indexOf(false) : 0, out = [];
  let now = null;
  for (let i = 0; i < bits.length; i++) {
    const k = (from + i) % bits.length, b = bits[k];
    if (!yes[k]) { now = null; continue; }
    if (!now) out.push(now = { pieces: [], closed: false, last: null });
    if (now.last && now.last.e === b.e && Math.abs(now.last.b - b.a) < 1e-9) now.last.b = b.b; else now.pieces.push(now.last = { ...b });
  }
  return out.map((r) => ({ closed: false, pieces: r.pieces.map((q) => part(q.e, q.a, q.b)) })).filter((r) => r.pieces.reduce((s, e) => s + lengthOf(e), 0) > 0.01);
}

/**
 * The cutter's way along bands of one height: {runs: [{pieces, closed}], missed: how much of their length it can't get to}
 * tool: {d: diameter, tip: the tip's, slope}, deep: how far the tip goes past the lower edge, free(x, y): the rest that is in the way
 */
export function chamferRuns(v, bands, tool, deep, free, soft = null) {
  const edges = bands.map((b) => withBox(b.edge)), d = tool.tip / 2 + deep * tool.slope;
  const { loops } = offsetLoops(edges, d, () => false);
  // of the curves all round the edges, the side away from the metal, without the turns round loose ends
  const beside = (x, y) => {
    const n = edges.map((e, i) => ({ i, ...nearestOn(e, x, y) }));
    const low = Math.min(...n.map((q) => q.d)), mine = n.filter((q) => q.d < low + 1e-5);
    const ends = mine.filter((q) => (q.t < 1e-7 || q.t > 1 - 1e-7) && !(isArc(edges[q.i]) && edges[q.i].sw > TAU - 1e-6));
    if (ends.length === mine.length && mine.length < 2) return false;
    return mine.every((q) => { const p = at(edges[q.i], q.t), u = bands[q.i].up(...p); return (x - p[0]) * u[0] + (y - p[1]) * u[1] < 1e-6; });
  };
  const okay = clearance(v, bands[0].lo - deep, tool, soft), ok = (x, y) => free(x, y) && okay(x, y);
  const runs = [];
  for (const loop of loops) {
    const yes = loop.map((e) => beside(...at(e, 0.5)));
    if (!yes.some(Boolean)) continue;
    // (two ends a hair apart leave a curve open: it is none that comes back to where it began)
    let parts = [{ pieces: loop, closed: long(loop) > 0.02 && meets(at(loop[loop.length - 1], 1), at(loop[0], 0)) }];
    if (!yes.every(Boolean)) {
      parts = [];
      const from = yes.indexOf(false);
      for (let i = 0, now = null; i < loop.length; i++) {
        const k = (from + i) % loop.length;
        if (!yes[k]) { now = null; continue; }
        if (!now) parts.push(now = { pieces: [], closed: false });
        now.pieces.push(loop[k]);
      }
    }
    for (const p of parts) {
      // climb milling with M3: the metal on the right; or against the feed: on the left (turned() in part_pockets.js)
      const e = p.pieces.reduce((a, q) => (lengthOf(q) > lengthOf(a) ? q : a)), m = at(e, 0.5), h = heading(e, 0.5);
      const near = edges.map((q, i) => ({ i, ...nearestOn(q, ...m) })).reduce((a, q) => (q.d < a.d ? q : a)), foot = at(edges[near.i], near.t);
      const right = (foot[0] - m[0]) * h[1] - (foot[1] - m[1]) * h[0] > 0;
      const pieces = right !== !!tool.against ? p.pieces : [...p.pieces].reverse().map(flip);
      runs.push(...stretches(pieces, p.closed, ok));
    }
  }
  // stretches that go on where another ends are one way
  for (let i = 0; i < runs.length; i++) {
    const a = runs[i];
    for (let k; !a.closed && (k = runs.findIndex((b, j) => j !== i && !b.closed && meets(at(a.pieces[a.pieces.length - 1], 1), at(b.pieces[0], 0)))) >= 0;) {
      a.pieces = [...a.pieces, ...runs[k].pieces];
      runs.splice(k, 1);
      if (k < i) i -= 1;
    }
    if (!a.closed && long(a.pieces) > 0.02 && meets(at(a.pieces[a.pieces.length - 1], 1), at(a.pieces[0], 0))) a.closed = true;
  }
  const all = runs.flatMap((r) => r.pieces).map(withBox);
  let missed = 0;
  for (const e of edges) {
    const n = Math.max(4, Math.ceil(lengthOf(e) / 0.01));
    for (let i = 0; i < n; i++) { const p = at(e, (i + 0.5) / n); if (!all.some((q) => Math.max(q.box[0] - p[0], p[0] - q.box[2], q.box[1] - p[1], p[1] - q.box[3]) < d + 1e-3 && nearestOn(q, ...p).d < d + 1e-3)) missed += lengthOf(e) / n; }
  }
  if (tool.against) for (const r of runs) r.against = true;
  return { runs, missed, ok, okay, d };
}

/** One run as moves. o: {lo, hi, deep, passes, clear, top: of the metal, solid(x, y): metal may stand there, over(x, y): so high the tip has
 *  to stay there to touch nothing that is left, look(x, y): the last look at the path, when that isn't ok, sizes: of the arcs it comes and leaves on} */
export function chamferPath(run, ok, o) {
  const moves = [], go = pen(moves);
  let quick = true;                          // beside the metal already where it goes down
  let pieces = run.pieces, come = null, leave = null, first = null, last = null;
  const clean = (e) => [0, 0.2, 0.4, 0.6, 0.8, 1].every((t) => ok(...at(e, t)));
  // on along a quarter circle, or straight in where the edge ends in the air
  const arc = (e, t, a, off) => {
    const q = quarters(at(e, t), heading(e, t), a, openSide(run));
    return off ? q.leave : q.come;
  };
  const straight = (e, t, a) => { const s = at(e, t), h = heading(e, t), k = t ? a : -a; const q = [s[0] + h[0] * k, s[1] + h[1] * k]; return t ? { x0: s[0], y0: s[1], x1: q[0], y1: q[1] } : { x0: q[0], y0: q[1], x1: s[0], y1: s[1] }; };
  const SIZES = o.sizes || [0.1, 0.05, 0.025, 0.0125];
  if (run.closed) {
    const order = pieces.map((e, i) => ({ e, i })).sort((a, b) => lengthOf(b.e) - lengthOf(a.e)).slice(0, 12).flatMap(({ e, i }) => [0.5, 0.25, 0.1].map((t) => ({ e, i, t })));
    for (const a of SIZES) {
      const s = order.find(({ e, t }) => clean(arc(e, t, a, false)) && clean(arc(e, t, a, true)));
      if (s) { come = arc(s.e, s.t, a, false); quick = a > (o.wide || 0) + 0.005; leave = arc(s.e, s.t, a, true); pieces = startAt(pieces, s.i, s.t); break; }
    }
  } else {
    [first, last] = [pieces[0], pieces[pieces.length - 1]];
    for (const a of SIZES) for (const f of [straight, arc]) { if (!come && clean(f(first, 0, a, false))) { come = f(first, 0, a, false); quick = a > (f === arc ? o.wide || 0 : o.reach || 0) + 0.005; } if (!leave && clean(f(last, 1, a, true))) leave = f(last, 1, a, true); }
  }
  const end = o.lo - o.deep;
  // each pass takes about the same metal off the corner
  for (let i = 1; i <= o.passes; i++) {
    const z = end + (o.hi - o.lo) * (1 - Math.sqrt(i / o.passes));
    if (go.pos) go.up(o.clear);
    go.over(...at(come || pieces[0], 0));
    // where stock may still stand it goes down at feed all the way
    // (in a pocket's corner the cutter before it left its radius)
    const stands = o.over ? o.over(...at(come || pieces[0], 0)) : -Infinity;
    if (come && quick && !o.slow && !(o.solid && o.solid(...at(come, 0)))) go.up(Math.max(z, stands) + 0.02); else go.up(Math.max(o.hi + (o.hi - o.lo), o.solid ? o.top : -Infinity, stands) + 0.02);
    go.down(z);
    if (come) go.along(come, 'cut');
    for (const e of pieces) go.along(e, 'cut');
    if (leave) go.along(leave, 'cut');
  }
  go.up(o.clear);
  // a last look: nothing of the part in the way
  follow(moves, (m) => { if (m.z < o.hi && !(o.look || ok)(m.x, m.y)) throw new Error('its path touched the part'); });
  return moves;
}
