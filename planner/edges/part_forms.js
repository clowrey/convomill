// part_forms.js - edges cut with a cutter that has their shape: a corner rounding cutter runs once along a rounded edge to rough it
// and once to finish it, where a ball end mill goes over it in dozens of passes. What such a cutter is comes from its words (tool_forms.js).
// Which rounded edges are of its kind is measured on the part: a true quarter of a circle, level, that runs on into the flat top and the upright
// side. The part and the metal round it are held against the cutter's own profile all along its way, so that its small end has room beside
// and under the edge, and its wide shoulder over the top. Where it can't get to is told place by place: the ball does that.
// Lengths are inches in the setup's program coordinates. No page here.
import { at, lengthOf, isArc, withBox, nearestOn, circle } from '../pockets/part_offset.js';
import { chamferRuns, chamferPath, arcThrough } from './part_chamfer.js';
import { roundIn, roundAt, roundOver } from '../tools/tool_forms.js';
import { distances, tidy } from '../surfaces/part_surface.js';

const NEAR = 2e-4, TRUE = 6e-4;    // so near a circle a face has to be
const SAME = 0.002;                // a cutter whose radius is this near makes the edge
const FIT = 0.0015;                // round faces are measured on fine polygons
const [LEAST, MOST] = [0.015, 0.76];

/**
 * The rounded top edges among these faces (their numbers): [{index, lo, hi, r, edge: the line or arc it stands on, up(x, y): the way over the top, a unit vector}].
 * lo is where the round begins at its side: halfway up a face that goes on round under it, of which only the upper half is seen
 */
export function roundedEdges(v, wanted) {
  const out = [];
  for (const f of v.faces) {
    if (!wanted.has(f.index) || f.type === 'PLANE' || f.type === 'CONE') continue;
    const all = f.hi - f.lo, said = f.type === 'CYLINDER' ? f.radius * v.skin.k : 0;
    // a quarter of a circle, or half of one that lies on its side
    for (const r of said ? [said] : [all, all / 2]) if (r > LEAST && r < MOST && all > r - TRUE && all < 2 * r + TRUE) { const e = edgesOf(v, f, r); if (e) { out.push(...e); break; } }
  }
  return out;
}
/** a face as rounded edges of this radius, or null when it isn't one everywhere */
function edgesOf(v, f, r) {
  const lo = f.hi - r, own = { index: f.index, lo, hi: f.hi, r }, pts = f.pts.filter((p) => p[2] > lo - NEAR), over = (z) => r - Math.sqrt(Math.max(0, r * r - Math.max(0, z - lo) ** 2));
  if (new Set(pts.map((p) => Math.round(p[2] * 1e3))).size < 3) return null;
  // near its top a hair of height is much to the side
  const fits = (d, z) => { const h = Math.max(0, z - lo); return d > -TRUE && Math.abs(Math.hypot(r - Math.max(0, d), h) - r) < TRUE; };
  // where it stands: the sides of its triangles that lie at that height, else the triangles cut just over it
  const z0 = lo + NEAR, segs = [], cuts = [];
  for (let t = f.t0 * 9; t < (f.t0 + f.t) * 9; t += 9) {
    const p = [], low = [0, 3, 6].filter((k) => Math.abs(v.tri[t + k + 2] - lo) < NEAR);
    if (low.length === 2) segs.push(low.map((k) => [v.tri[t + k], v.tri[t + k + 1]]));
    for (let i = 0; i < 3; i++) { const [a, b] = [t + i * 3, t + ((i + 1) % 3) * 3], [za, zb] = [v.tri[a + 2], v.tri[b + 2]]; if ((za < z0) === (zb < z0)) continue; const k = (z0 - za) / (zb - za); p.push([v.tri[a] + k * (v.tri[b] - v.tri[a]), v.tri[a + 1] + k * (v.tri[b + 1] - v.tri[a + 1])]); }
    if (p.length === 2) cuts.push(p);
  }
  const lines = joined((f.hi - f.lo < r + NEAR && segs.length ? segs : cuts).filter(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7));
  if (!lines.length) return null;
  const bands = [];
  for (const { pts: way, closed } of lines) {
    // all on a line, or on a circle: then it is that
    const [a, b] = [way[0], way[way.length - 1]], c = way.length > 2 ? circle(way) : null;
    if (!closed && way.length === 2) bands.push({ edge: { x0: a[0], y0: a[1], x1: b[0], y1: b[1] }, end: [true, true] });
    else if (c && c[2] < 60 && way.every((p) => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - c[2]) < 2.5e-4)) bands.push({ edge: arcThrough(closed ? finer(way) : way, ...c), end: [!closed, !closed] });
    else for (let i = 1; i < way.length; i++) bands.push({ edge: { x0: way[i - 1][0], y0: way[i - 1][1], x1: way[i][0], y1: way[i][1] }, end: [!closed && i === 1, !closed && i === way.length - 1] });
  }
  const boxed = bands.map((b) => withBox(b.edge)), side = new Float64Array(bands.length);
  /** how far a point is over the edge that is nearest to it: {i, d, s: on which side} */
  const where = (p) => { let m = null; boxed.forEach((e, i) => { const n = nearestOn(e, p[0], p[1]); if (!m || n.d < m.d) m = { i, ...n }; }); const e = boxed[m.i], q = at(e, m.t), l = lengthOf(e);
    // (where two edges meet in an inside corner a face goes on over the end of its foot: it is measured from the edge drawn on)
    if ((m.t < 1e-9 && bands[m.i].end[0]) || (m.t > 1 - 1e-9 && bands[m.i].end[1])) m.d = isArc(e) ? Math.abs(Math.hypot(p[0] - e.cx, p[1] - e.cy) - e.r) : Math.abs((e.x1 - e.x0) * (p[1] - e.y0) - (e.y1 - e.y0) * (p[0] - e.x0)) / l;
    const s = isArc(e) ? Math.sign(Math.hypot(p[0] - e.cx, p[1] - e.cy) - e.r) : Math.sign((e.x1 - e.x0) * (p[1] - q[1]) - (e.y1 - e.y0) * (p[0] - q[0])); return { ...m, s }; };
  for (const p of pts.length > 3000 ? pts.filter((_p, i) => i % Math.ceil(pts.length / 3000) === 0) : pts) { const w = where(p); if (!fits(w.d, p[2])) return null; if (p[2] > lo + 0.5 * r) side[w.i] += w.s; }
  // (a short piece that no point belongs to goes by those beside it: all the pieces of a way run on)
  const most = Math.sign(side.reduce((n, s, i) => n + (isArc(boxed[i]) ? 0 : s), 0)) || 1;
  if (bands.length > lines.length && side.some((s, i) => !isArc(boxed[i]) && s && Math.sign(s) !== most)) return null;
  return bands.map(({ edge }, i) => {
    const s = Math.sign(side[i]) || most;
    if (isArc(edge)) return { ...own, edge, up: (x, y) => { const l = Math.hypot(x - edge.cx, y - edge.cy) || 1; return [s * (x - edge.cx) / l, s * (y - edge.cy) / l]; } };
    const l = Math.hypot(edge.x1 - edge.x0, edge.y1 - edge.y0) || 1, u = [-s * (edge.y1 - edge.y0) / l, s * (edge.x1 - edge.x0) / l];
    return { ...own, edge, up: () => u };
  });
}
/** (a closed ring of few points: that it goes all round is told by how near they are) */
const finer = (way) => way.flatMap((p, i) => (i ? [0.25, 0.5, 0.75, 1].map((k) => [way[i - 1][0] + (p[0] - way[i - 1][0]) * k, way[i - 1][1] + (p[1] - way[i - 1][1]) * k]) : [p]));
/** loose pieces that go on where another ends, as few points as say the same: [{pts, closed}] */
function joined(segs) {
  const key = (p) => `${Math.round(p[0] * 2e4)} ${Math.round(p[1] * 2e4)}`, ends = new Map(), used = new Set(), out = [];
  segs.forEach((s, i) => s.forEach((p, e) => { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([i, e]); }));
  const next = (p) => (ends.get(key(p)) || []).find(([i]) => !used.has(i));
  segs.forEach((s, i) => {
    if (used.has(i)) return;
    used.add(i);
    const pts = [...s];
    for (const back of [false, true]) { if (back) pts.reverse(); for (let q; (q = next(pts[pts.length - 1]));) { used.add(q[0]); pts.push(segs[q[0]][1 - q[1]]); } }
    const closed = pts.length > 3 && key(pts[0]) === key(pts[pts.length - 1]), lean = (l) => tidy(l.map((p) => [p[0], p[1], 0]), 1e-4).map((p) => [p[0], p[1]]);
    const half = pts.length >> 1;
    out.push({ closed, pts: closed ? [...lean(pts.slice(0, half + 1)), ...lean(pts.slice(half)).slice(1)] : lean(pts) });
  });
  return out.filter((l) => l.closed || Math.hypot(l.pts[0][0] - l.pts[l.pts.length - 1][0], l.pts[0][1] - l.pts[l.pts.length - 1][1]) > 2e-3);
}

/** the cutter as it is counted on, null where its words don't say enough or can't be true */
export function roundTool(t) { const q = roundIn(t.comment, t.diameter); return q && q.r && q.small && !q.bad && !q.back ? q : null; }
export const makesRound = (t, r) => { const q = roundTool(t); return !!q && Math.abs(q.r - r) <= SAME; };
/** one that would do, if somebody said how wide its small end is */
export const nearlyRound = (t, r) => { const q = roundIn(t.comment, t.diameter); return !!q && !q.back && !q.bad && !q.small && Math.abs(q.r - r) <= SAME; };

/** the ways of each pass in a short order, one pass after the other */
function inOrder(at1) {
  const left = [...at1], out = [];
  for (let now = [0, 0]; left.length;) {
    const far = (p) => Math.hypot(p.x - now[0], p.y - now[1]), least = Math.min(...left.map((p) => p.step)), p = left.filter((q) => q.step === least).reduce((a, b) => (far(b) < far(a) ? b : a));
    out.push(...left.splice(left.indexOf(p), 1));
    now = [p.path[p.path.length - 2].x ?? p.x, p.path[p.path.length - 2].y ?? p.y];
  }
  return out;
}
/** how much of a sharp corner's metal is off when the cutter still stays this far (e) out of the top and out of the side, as an area */
function off(r, e) {
  const n = 60, w = r - e;
  let sum = 0;
  for (let i = 0; i < n; i++) { const x = (i + 0.5) / n * w; sum += Math.max(0, w - Math.sqrt(Math.max(0, r * r - (w - x) ** 2)) + 0) * w / n; }
  return Math.max(0, sum);
}
/** how far out of the finished shape each pass stays, the last one on it: a finishing pass takes a hair, those before it about the same each. most: the most metal a pass takes, as an area */
export function stepsOf(r, most) {
  const last = Math.min(0.01, 0.12 * r), all = off(r, last), n = Math.max(1, Math.ceil(all / most - 0.05)), out = [];
  for (let i = 1; i < n; i++) { let [lo, hi] = [last, 0.293 * r]; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (off(r, m) > all * i / n) lo = m; else hi = m; } out.push(lo); }
  return { steps: [...out, last, 0], area: Math.max(all / n, off(r, 0) - all) };
}

/** may the cutter's middle be there, its end at this height? Against the part at all heights, by its own profile. slack: how far another its radius may be */
function clearOfPart(v, end, q, slack) {
  const list = new Map(), from = end + q.straight, zs = [end, ...v.breaks.filter((b) => b > end + 1e-5 && b <= v.topZ + 1e-5)];
  for (let k = 1; k < 9; k++) { const z = from + q.r * Math.sin(k * Math.PI / 18); if (z > end && z < v.topZ && !zs.some((b) => Math.abs(b - z) < 1e-3)) zs.push(z); }
  zs.sort((a, b) => a - b);
  for (let i = 1; i < zs.length; i++) {
    const [a, b] = [zs[i - 1], zs[i]], e = Math.min(NEAR, (b - a) / 4);
    for (const h of [a + e, b - e]) {
      const need = roundAt(q, h - end);
      for (const w of v.sectionAt(h)) {
        const k = (isArc(w) ? [w.cx, w.cy, w.r, w.a0, w.sw] : [w.x0, w.y0, w.x1, w.y1]).map((c) => Math.round(c * 2e4)).join(), old = list.get(k);
        if (!old || old.need < need) list.set(k, { ...withBox(w), need });
      }
    }
  }
  const walls = [...list.values()], stands = v.standsOver(end), fit = FIT + slack;
  return (x, y) => {
    for (const w of walls) if (Math.max(w.box[0] - x, x - w.box[2], w.box[1] - y, y - w.box[3]) < w.need && nearestOn(w, x, y).d < w.need - fit) return false;
    return x <= v.X0 || x >= v.X1 || y <= v.Y0 || y >= v.Y1 || !stands(x, y);
  };
}
/** and the metal that still stands? {ok(x, y), over(x, y): so high its end has to be to touch none of it}. m: metalMap()'s (part_surface.js); gone(x, y, z): an
 *  earlier side took it away over z. The edge itself is there to be cut: over the part it may stand as high as the edge's top. So may, close by, what
 *  a round cutter leaves in a corner: that is as little as the edge's own metal */
function clearOfMetal(m, end, q, hi, gone) {
  const { nx, ny, cell, X0, Y0, metal, part } = m, mark = new Uint8Array(nx * ny), own = new Uint8Array(nx * ny), foot = end + q.straight, R = q.wide / 2, n = Math.ceil(R / cell);
  let any = false, all = false;
  for (let c = 0; c < mark.length; c++) own[c] = part[c] > foot - 0.02 && part[c] > -Infinity ? 1 : 0;
  const beside = distances(own, nx, ny, cell), little = Math.min(0.03, 0.25 * q.r) + cell;
  for (let c = 0; c < mark.length; c++) {
    if (!(metal[c] > end + 0.004) || gone(X0 + (c % nx + 0.5) * cell, Y0 + (Math.floor(c / nx) + 0.5) * cell, Math.max(end, part[c]) + 0.004)) continue;
    // 1: only no rapid through it, 2: nothing at all
    mark[c] = metal[c] > hi + 0.004 || beside[c] > little ? 2 : 1; all = true; any ||= mark[c] === 2;
  }
  const far = any ? distances(mark.map((k) => (k === 2 ? 1 : 0)), nx, ny, cell) : null;
  const most = (x, y, kind, room) => {
    const i = Math.floor((x - X0) / cell), j = Math.floor((y - Y0) / cell);
    let high = -Infinity;
    for (let b = Math.max(0, j - n); b <= Math.min(ny - 1, j + n); b++) for (let a = Math.max(0, i - n); a <= Math.min(nx - 1, i + n); a++) {
      const c = b * nx + a;
      if (mark[c] < kind) continue;
      const d = Math.max(0, Math.hypot(X0 + (a + 0.5) * cell - x, Y0 + (b + 0.5) * cell - y) - room);
      if (d < R) high = Math.max(high, metal[c] - roundOver(q, d));
    }
    return high;
  };
  return {
    ok: (x, y) => { if (!any) return true; const i = Math.floor((x - X0) / cell), j = Math.floor((y - Y0) / cell); return i < 0 || j < 0 || i >= nx || j >= ny || far[j * nx + i] > R + cell || most(x, y, 2, 0.5 * cell) <= end + 0.004; },
    // (the edge's own metal is under its shoulder, or it would be cut from the side at rapid)
    over: (x, y) => (all ? most(x, y, 1, cell) : -Infinity),
  };
}

/**
 * The cutter's ways along edges of one height and radius: {at: [{x, y, from, z, path}], missed: Map(edge's index -> the places on it that it doesn't get to), long: of all, lost: of those}
 * q: roundTool()'s; o: {steps, area: stepsOf()'s, most: metal it stands at once, clear, low: no end of it under this, against: turned() in part_pockets.js, metal: metalMap()'s, gone(x, y, z), free(x, y): what else is in the way}
 */
export function roundWays(v, bands, q, o) {
  const { lo, hi, r } = bands[0], end0 = hi - q.r - q.straight, out = { at: [], missed: new Map(), long: bands.reduce((n, b) => n + lengthOf(b.edge), 0), lost: 0 };
  let last = null;
  /** (in a slot hardly wider than its small end the passes that stay further out have no room: a later one may not take all of theirs at once) */
  const before = [], bearable = (x, y, e) => { const was = before.find((b) => b.pieces.some((p) => Math.max(p.box[0] - x, x - p.box[2], p.box[1] - y, y - p.box[3]) < b.e - e + 0.01 && nearestOn(p, x, y).d < b.e - e + 0.01)); return off(r, e) - (was ? off(r, was.e) : 0) < Math.max(1.3 * o.area, 0.3 * o.most); };
  if (end0 >= o.low - 1e-9) for (const [n, e] of o.steps.entries()) {
    const end = end0 + e, wide = q.small + 2 * e, part = clearOfPart(v, end, q, Math.abs(q.r - r)), metal = clearOfMetal(o.metal, end, q, hi, o.gone);
    const ways = chamferRuns(v, bands, { d: wide, tip: wide, slope: 0, against: o.against }, lo - end, (x, y) => o.free(x, y) && part(x, y) && metal.ok(x, y) && bearable(x, y, e));
    before.unshift({ e, pieces: ways.runs.flatMap((w) => w.pieces).map(withBox) });
    for (const run of ways.runs) {
      const path = chamferPath(run, ways.ok, { lo, hi, deep: lo - end, passes: 1, clear: o.clear, top: hi, solid: null, over: metal.over, slow: false, wide: r, reach: q.wide / 2, sizes: [r + 0.02, 0.1, 0.05, 0.025, 0.0125] });
      out.at.push({ x: path[0].x, y: path[0].y, from: hi + 0.1, z: end, path, step: n });
    }
    last = { ways, d: wide / 2 };
  }
  const done = last ? last.ways.runs.flatMap((w) => w.pieces).map(withBox) : [], d = last ? last.d : 0;
  for (const b of bands) {
    const n = Math.max(4, Math.ceil(lengthOf(b.edge) / 0.01)), no = [];
    for (let i = 0; i < n; i++) { const p = at(b.edge, (i + 0.5) / n); if (!done.some((e) => Math.max(e.box[0] - p[0], p[0] - e.box[2], e.box[1] - p[1], p[1] - e.box[3]) < d + 1e-3 && nearestOn(e, ...p).d < d + 1e-3)) no.push(p); }
    if (no.length * lengthOf(b.edge) / n > 0.012 || (no.length && out.missed.has(b.index))) { out.missed.set(b.index, [...(out.missed.get(b.index) || []), ...no]); out.lost += no.length * lengthOf(b.edge) / n; }
  }
  // roughed only where it is finished too
  if (last && !last.ways.runs.length) out.at = [];
  return out;
}

/** of a ball's passes only what is within reach of these places, and a little on: [{pts, closed, level}] */
export function nearOnly(passes, spots, reach) {
  const cell = Math.max(0.02, reach / 3), cells = new Map(), key = (x, y) => `${Math.floor(x / cell)} ${Math.floor(y / cell)}`;
  for (const p of spots) { const k = key(...p); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p); }
  const n = Math.ceil(reach / cell);
  const near = ([x, y]) => { const [i, j] = [Math.floor(x / cell), Math.floor(y / cell)]; for (let b = j - n; b <= j + n; b++) for (let a = i - n; a <= i + n; a++) for (const p of cells.get(`${a} ${b}`) || []) if (Math.hypot(p[0] - x, p[1] - y) < reach) return true; return false; };
  const out = [];
  for (const p of passes) {
    const pts = [p.pts[0]];
    for (let i = 1; i < p.pts.length; i++) { const [a, b] = [p.pts[i - 1], p.pts[i]], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.02)); for (let k = 1; k <= m; k++) pts.push(k < m ? [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * k / m) : b); }
    const yes = pts.map(near), from = p.closed ? yes.indexOf(false) : 0, N = pts.length;
    if (from < 0) { out.push(p); continue; }
    let now = null;
    for (let i = 0; i < N; i++) {
      const j = (from + i) % N;
      if (p.closed && j === N - 1 && from) continue;              // (its last point is its first)
      if (!yes[j]) { now = null; continue; }
      if (!now) out.push(now = { ...p, pts: [], closed: false, after: true });
      now.pts.push(pts[j]);
    }
  }
  return out.filter((p) => p.pts.length > 1);
}

/**
 * The rounded edges of a setup that a corner rounding cutter makes: cuts: [{key, kind: 'rounding', late, title, tool, choices, at, edge: how wide it is where it cuts, area, notes, form}],
 * and what is left to the ball: partly: Map(face's index -> the places on it that the cutter doesn't get to), tools: Map(face's index -> the cutters that make it too),
 * hints: Map(face's index -> what there is to say of them). The way that is done first is taken, all edges together; a cutter that somebody picked for them always.
 * o: {none: only those that somebody picked, against, order(t): which is nearer at hand (part_cost.js), curves, chamfers, curved: the faces the ball would make, those that are made here are taken out, table, over, skipped, choose, size, top, clear, most: metal at once (an area), low(outer),
 *   round: {state, over}, metal(late, wide): so far round the part metalMap()'s of what stands when it comes, gone(x, y, z), beside(b, [x, y], outer): is what is beside the edge cut before,
 *   free(x, y, t): nothing else in the way, minutes(tool, d, area, path), ball(r, long): minutes the ball takes for it, change(tool), changeBall: what a ball's own tool change takes}
 */
export function roundCuts(o) {
  const { curves: q, chamfers: all, curved, table, size } = o, v = q.view, partly = new Map(), hints = new Map(), tools = new Map(), out = [], groups = new Map(), answer = { cuts: out, partly, hints, tools };
  if (!table.some((t) => t.use === 'round')) return answer;
  q.rounded ||= roundedEdges(v, new Set(all.other));
  const aside = Math.max(0.03, 2 * all.cell), say = (b, words) => { if (!hints.has(b.index)) hints.set(b.index, words); };
  for (const b of q.rounded) {
    if (!curved.has(b.index)) continue;
    if (!table.some((t) => t.use === 'round' && makesRound(t, b.r))) {
      const t = table.find((c) => c.use === 'round' && nearlyRound(c, b.r));
      if (t) say(b, `T${t.tool} could round its edges in two passes: add to its words how wide its small end is, like "1/4 small end"`);
      continue;
    }
    const [x, y] = at(b.edge, isArc(b.edge) && b.edge.sw > 6 ? 0.13 : 0.5), u = b.up(x, y), p = [x - u[0] * aside, y - u[1] * aside], outer = all.outside(...p);
    if (!o.beside(b, p, outer)) continue;
    const late = outer && o.round.state === 'cut', key = `round ${late ? 'late ' : ''}${b.r.toFixed(3)}`;
    if (!groups.has(key)) groups.set(key, { key, late, r: b.r, bands: [] });
    groups.get(key).bands.push({ ...b, outer });
  }
  // a cutter picked for the ball's cut is meant for these edges
  const picked = Object.entries(o.over).filter(([k, w]) => k.startsWith('ball') && w && w.tool).map(([, w]) => w.tool), can = [];
  for (const g of groups.values()) {
    const list = o.choose(g.key, 'round', (t) => t.use === 'round' && makesRound(t, g.r), (t) => roundTool(t).small), title = `ROUND EDGES R${size(g.r)}`, base = { key: g.key, late: g.late, kind: 'rounding', title, choices: list.choices };
    if (o.skipped(g.key)) { out.push({ ...base, tool: list.tool, at: g.bands.map((b) => ({ x: at(b.edge, 0)[0], y: at(b.edge, 0)[1], from: b.hi + 0.1, z: b.lo })), notes: [] }); continue; }
    // the narrowest gets furthest into corners
    const { steps, area } = stepsOf(g.r, o.most), levels = new Map(), own = list.choices.find((t) => t.tool === (o.over[g.key] || {}).tool) || list.choices.find((t) => picked.includes(t.tool)) || list.choices.find((t) => t.named);
    for (const b of g.bands) { const k = `${Math.round(b.hi * 5e3)} ${b.outer}`; if (!levels.has(k)) levels.set(k, []); levels.get(k).push(b); }
    let best = null;
    for (const t of own ? [own] : list.choices.slice().sort((a, b) => o.order(a) - o.order(b) || roundTool(a).small - roundTool(b).small || a.diameter - b.diameter || a.tool - b.tool).slice(0, 3)) {
      const form = roundTool(t), w = { at: [], missed: new Map(), long: 0, lost: 0 };
      try {
        for (const bands of levels.values()) {
          const metal = o.metal(g.late, t.diameter + 0.1), key = JSON.stringify(['round', o.most, !!o.against, metal.said, t.diameter, form, steps, o.clear, o.low(bands[0].outer), g.late, o.key, bands.map((b) => b.index)]);
          if (!q.paths.has(key)) q.paths.set(key, roundWays(v, bands, form, { against: o.against, steps, area, most: o.most, clear: o.clear, low: o.low(bands[0].outer), metal, gone: o.gone, free: (x, y) => o.free(x, y, t) }));
          const r = q.paths.get(key);
          w.at.push(...r.at.map((p) => ({ ...p })));
          for (const [i, spots] of r.missed) w.missed.set(i, spots);
          w.long += r.long; w.lost += r.lost;
        }
      } catch { continue; }                          // (the ball makes it)
      if (w.at.length && (!best || w.lost < best.w.lost - 0.02 * w.long)) best = { t, form, w };
      if (best && best.w.lost < 0.01 * best.w.long) break;
    }
    if (!best) continue;
    const { t, form, w } = best, d = form.small + 2 * g.r, ball = o.ball(g.r, w.long);
    for (const b of g.bands) tools.set(b.index, list.choices);
    can.push({ g, base, t, form, w, d, area, steps, own: !!own, faces: new Set(g.bands.map((b) => b.index)), mine: w.at.reduce((n, p) => n + o.minutes(t, d, area, p.path), 0), ball, rest: w.lost > 0.012 ? (w.lost / w.long + 0.1) * ball : 0 });
  }
  if (!can.length) return answer;
  // which of them, so that all of it is done soonest: the cutters' changes counted once, and the ball's when nothing is left for it
  const cost = (set) => {
    const made = new Set(can.flatMap((c, i) => (set >> i & 1 && !c.rest ? [...c.faces] : [])));
    return can.reduce((n, c, i) => n + (set >> i & 1 ? c.mine + c.rest : c.ball), 0) + [...new Set(can.filter((_c, i) => set >> i & 1).map((c) => c.t))].reduce((n, t) => n + o.change(t), 0) + ([...curved].some((i) => !made.has(i)) ? o.changeBall : 0);
  };
  const N = Math.min(can.length, 8), must = can.reduce((n, c, i) => n | (c.own && i < N ? 1 << i : 0), 0);
  let set = must;
  if (!o.none) for (let s = 0; s < 1 << N; s++) if ((s & must) === must && cost(s) < cost(set) - 1e-3) set = s;
  can.forEach((c, i) => {
    const { g, base, t, form, w } = c;
    if (!(set >> i & 1)) {
      const more = cost(set | 1 << i) - cost(set);
      if (i < N) for (const b of g.bands) say(b, `T${t.tool} would round its edges in ${c.steps.length} passes, without ridges, in ${Math.max(0.1, more).toFixed(1)} minutes more: pick it as the tool`);
      return;
    }
    const notes = [`${c.steps.length} passes`, form.said.high ? '' : 'its round is taken to begin right at its end. With a straight piece under it, add to its words how far it is from its end "to shoulder"'].filter(Boolean);
    for (const b of g.bands) { tools.delete(b.index); if (w.missed.has(b.index)) partly.set(b.index, { spots: w.missed.get(b.index), r: g.r }); else curved.delete(b.index); }
    if (w.lost > 0.012) notes.push(`${size(w.lost)} of ${size(w.long)} is left to the ball end mill, in corners this cutter doesn't get into`);
    out.push({ ...base, tool: t, at: inOrder(w.at), edge: c.d, area: c.area, form, notes, tell: `T${t.tool} length: to its small end` });
  });
  return answer;
}
