// build_free.js - an outline of any lines and arcs in Build: a plate or an opening that is no rectangle and not round, such as a gasket. How it is kept, what it is as a figure, and what a
// drag of one of its corners makes of it. No page here (tested with node --test: test_build_free.mjs). build_design.js, build_hands.js and the tracing of a photo (photo_shapes.js) use it.
// In a form it is a text, `path`: its corners one after the other, "x y r b; x y r b; ...". r: the corner is round with this radius (0: sharp). b: the way to the next corner is an arc: the tangent of a quarter
// of its angle, more than 0 when it turns left (0: a straight line; as in a DXF). Beside it stand w and h, the room it takes: when they are typed, the outline is stretched to them, its radii stay.
//   nodesOf(path), pathOf(nodes)      the text as [{x, y, r, b}] and back
//   freeFigure(path, w, h, at)        {at, w, h, r: 0, free: {pieces, nodes, ...}} as the other figures of build_design.js, with its middle at `at`; null: it is no outline
//   awayFree(f, p), innerOf(f, by)    how far a point is from it; points a little inside its edge
//   pulledCorner(f, k, to), withCorner(f, k), withoutCorner(f, k), changedAt(f, p, near)     {path, w, h, mid: where the middle of its room is then}
import { areaOf, insideOf, pointAt, pointsOf } from '../../planner/read-files/dxf.js';

const MOST = 200, num = (v) => String(+v.toFixed(5) + 0);
/** null: it is none */
export function nodesOf(path) {
  const list = String(path || '').split(';').map((q) => q.trim()).filter(Boolean).map((q) => q.split(/\s+/).map(Number));
  if (list.length < 2 || list.length > MOST || list.some((q) => q.length < 2 || q.length > 4 || !q.every(Number.isFinite))) return null;
  return list.map(([x, y, r = 0, b = 0]) => ({ x, y, r: Math.max(0, r), b }));
}
export const pathOf = (nodes) => nodes.map((n) => [n.x, n.y, ...(n.r || n.b ? [n.r || 0] : []), ...(n.b ? [n.b] : [])].map(num).join(' ')).join('; ');
/** the same k times as big: another unit */
export const pathTimes = (path, k) => { const n = nodesOf(path); return n ? pathOf(n.map((q) => ({ x: q.x * k, y: q.y * k, r: q.r * k, b: q.b }))) : path; };
/** the same seen from behind: turned over so that its lower edge is the upper one */
export const pathOver = (path) => { const n = nodesOf(path); return n ? pathOf(n.map((q) => ({ ...q, y: -q.y, b: -q.b }))) : path; };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], cross = (a, b) => a[0] * b[1] - a[1] * b[0], dot = (a, b) => a[0] * b[0] + a[1] * b[1], far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), TAU = 2 * Math.PI;
function bulged(a, b, k) {
  if (Math.abs(k) < 1e-6) return { a, b };
  const q = (1 - k * k) / (4 * k), c = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * q, (a[1] + b[1]) / 2 + (b[0] - a[0]) * q], w = 4 * Math.atan(k), s = { a, b, c, r: far(a, c), w };
  return { ...s, m: pointAt(s, 0.5) };
}
/** the lines and arcs between corners, to the left round. short: some corner could not be as round as it says, as there is no room for that */
function piecesFrom(nodes) {
  const n = nodes.length, P = nodes.map((q) => [q.x, q.y]), cut = Array(n).fill(0), turn = Array(n).fill(0);
  let short = false;
  for (let i = 0; i < n; i += 1) {
    const h = (i - 1 + n) % n, j = (i + 1) % n;
    if (!(nodes[i].r > 0) || nodes[h].b || nodes[i].b || n < 3) continue;
    const u = sub(P[i], P[h]), v = sub(P[j], P[i]);
    turn[i] = Math.atan2(cross(u, v), dot(u, v));
    if (Math.abs(turn[i]) > 1e-4 && Math.abs(turn[i]) < 3.1) cut[i] = nodes[i].r * Math.tan(Math.abs(turn[i]) / 2); else turn[i] = 0;
  }
  // (two round corners share the line between them)
  const less = Array(n).fill(1);
  for (let i = 0; i < n; i += 1) { const j = (i + 1) % n, l = far(P[i], P[j]), of = cut[i] + cut[j]; if (of > l * 0.9999 && of > 0) { const k = 0.999 * l / of; if (k < 0.995) short = true; less[i] = Math.min(less[i], k); less[j] = Math.min(less[j], k); } }
  const out = [], edge = nodes.map((_q, i) => {
    const h = (i - 1 + n) % n, j = (i + 1) % n, t = cut[i] * less[i];
    if (!t) return [P[i], P[i]];
    const on = (q) => { const l = far(P[i], q) || 1; return [P[i][0] + (q[0] - P[i][0]) * t / l, P[i][1] + (q[1] - P[i][1]) * t / l]; }, a = on(P[h]), b = on(P[j]);
    return [a, b];
  });
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    if (cut[i]) out.push(bulged(edge[i][0], edge[i][1], Math.tan(turn[i] / 4)));
    if (far(edge[i][1], edge[j][0]) > 1e-7) out.push(bulged(edge[i][1], edge[j][0], nodes[i].b));
  }
  return { pieces: out, short };
}
/** the room of lines and arcs, exactly: an arc's outermost points are its own */
function roomOf(pieces) {
  const b = [Infinity, Infinity, -Infinity, -Infinity], see = (p) => { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); };
  for (const s of pieces) {
    see(s.a); see(s.b);
    if (s.c) { const a = Math.atan2(s.a[1] - s.c[1], s.a[0] - s.c[0]); for (let k = 0; k < 4; k += 1) { let d = k * Math.PI / 2 - a; d -= TAU * Math.floor(d / TAU); if (s.w < 0) d -= TAU; if (Math.abs(d) <= Math.abs(s.w)) see([s.c[0] + s.r * Math.cos(k * Math.PI / 2), s.c[1] + s.r * Math.sin(k * Math.PI / 2)]); } }
  }
  return b;
}
/** the same outline to the left round */
function leftward(nodes) {
  if (areaOf(piecesFrom(nodes).pieces) >= 0) return nodes;
  const n = nodes.length;
  return nodes.map((_q, i) => { const q = nodes[n - 1 - i], before = nodes[(n - 2 - i + n) % n]; return { ...q, b: -before.b }; });
}
const known = new Map();
/** round 0, 0, as big as w by h: {pieces, nodes, short, crossed, area}; null: it is no outline */
function shapeOf(path, w, h) {
  const key = `${path}|${w}|${h}`;
  if (known.has(key)) return known.get(key);
  let nodes = nodesOf(path), out = null;
  if (nodes) {
    nodes = leftward(nodes);
    let got = piecesFrom(nodes);
    // (the round corners do not grow with it, so it takes some turns until it is as big as it says)
    for (let k = 0; k < 14 && got.pieces.length > 1; k += 1) {
      const b = roomOf(got.pieces), W = b[2] - b[0], H = b[3] - b[1], sx = w > 0 && W > 1e-9 ? w / W : 1, sy = h > 0 && H > 1e-9 ? h / H : 1, c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
      nodes = nodes.map((q) => ({ ...q, x: (q.x - c[0]) * sx, y: (q.y - c[1]) * sy }));
      got = piecesFrom(nodes);
      if (Math.abs(sx - 1) + Math.abs(sy - 1) < 1e-9) break;
    }
    if (got.pieces.length > 1) {
      const size = Math.max(w, h) || 1, pts = pointsOf(got.pieces, 2e-4 * size), area = areaOf(got.pieces);
      if (area > 1e-6 * size * size && pts.every((p) => p.every(Number.isFinite))) out = { pieces: got.pieces, nodes, short: got.short, area, pts, crossed: crossing(pts) };
    }
  }
  if (known.size > 60) known.delete(known.keys().next().value);
  known.set(key, out);
  return out;
}
/** whether a closed line of points crosses itself */
function crossing(pts) {
  const n = pts.length, list = pts.map((a, i) => { const b = pts[(i + 1) % n]; return { a, b, i, lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]) }; }).sort((s, t) => s.lo - t.lo);
  for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n && list[j].lo <= list[i].hi; j += 1) {
    const s = list[i], t = list[j], d = Math.abs(s.i - t.i);
    if (d < 2 || d === n - 1) continue;
    const k = (p, q, r) => cross(sub(q, p), sub(r, p));
    if (k(s.a, s.b, t.a) * k(s.a, s.b, t.b) < 0 && k(t.a, t.b, s.a) * k(t.a, t.b, s.b) < 0) return true;
  }
  return false;
}
const moved = (s, [x, y]) => { const p = (q) => q && [q[0] + x, q[1] + y]; return s.c ? { ...s, a: p(s.a), b: p(s.b), c: p(s.c), m: p(s.m) } : { a: p(s.a), b: p(s.b) }; };

export function freeFigure(path, w, h, at) {
  const s = shapeOf(path, w, h);
  if (!s) return null;
  return { at: [...at], w, h, r: 0, free: { ...s, pieces: s.pieces.map((q) => moved(q, at)), nodes: s.nodes.map((q) => ({ ...q, x: q.x + at[0], y: q.y + at[1] })), pts: s.pts.map((p) => [p[0] + at[0], p[1] + at[1]]) } };
}
/** as a loop of build_design.js */
export const loopOfFree = (f) => ({ round: null, pieces: f.free.pieces, box: [f.at[0] - f.w / 2, f.at[1] - f.h / 2, f.at[0] + f.w / 2, f.at[1] + f.h / 2] });
function off(s, p) {
  if (!s.c) { const d = sub(s.b, s.a), t = Math.max(0, Math.min(1, dot(sub(p, s.a), d) / (dot(d, d) || 1))); return Math.hypot(p[0] - s.a[0] - t * d[0], p[1] - s.a[1] - t * d[1]); }
  const u = sub(s.a, s.c), v = sub(p, s.c);
  let w = Math.atan2(cross(u, v), dot(u, v));
  if (s.w > 0 && w < 0) w += TAU; else if (s.w < 0 && w > 0) w -= TAU;
  return Math.abs(w) <= Math.abs(s.w) ? Math.abs(far(p, s.c) - s.r) : Math.min(far(p, s.a), far(p, s.b));
}
/** how far a point is from its edge; less than 0: in it */
export function awayFree(f, p) {
  let d = Infinity;
  for (const s of f.free.pieces) d = Math.min(d, off(s, p));
  return d > 1e-9 && insideOf(f.free.pts, p, 0) === 1 ? -d : d;
}
/** points all along its edge, `by` further in */
export const innerOf = (f, by) => f.free.pieces.flatMap((s) => Array.from({ length: s.c ? 6 : 12 }, (_v, i) => {
  const t = i / (s.c ? 6 : 12), p = pointAt(s, t);
  let d = s.c ? sub(p, s.c) : sub(s.b, s.a);
  if (s.c) d = s.w > 0 ? [-d[1], d[0]] : [d[1], -d[0]];
  const l = Math.hypot(...d) || 1;
  // (right in a sharp corner there is no inside: a hair further on)
  const q = i ? p : pointAt(s, 0.02);
  return [q[0] - d[1] / l * by, q[1] + d[0] / l * by];
}));

// ------------------------------------------------------------------ its corners in the hand
function made(nodes) {
  const { pieces } = piecesFrom(nodes);
  if (pieces.length < 2) return null;
  const b = roomOf(pieces), mid = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  if (!(b[2] - b[0] > 1e-6 && b[3] - b[1] > 1e-6)) return null;
  return { path: pathOf(nodes.map((q) => ({ ...q, x: q.x - mid[0], y: q.y - mid[1] }))), w: b[2] - b[0], h: b[3] - b[1], mid };
}
/** the corner k of the figure lies at `to` now */
export const pulledCorner = (f, k, to) => made(f.free.nodes.map((q, i) => (i === k ? { ...q, x: to[0], y: to[1] } : q)));
/** one corner more, in the middle of the way that corner k begins; or one less */
export function withCorner(f, k) {
  const n = f.free.nodes, a = n[k], z = n[(k + 1) % n.length], s = bulged([a.x, a.y], [z.x, z.y], a.b), m = s.m || [(a.x + z.x) / 2, (a.y + z.y) / 2], b = a.b ? Math.tan(Math.atan(a.b) / 2) : 0;
  return made([...n.slice(0, k), { ...a, b }, { x: m[0], y: m[1], r: 0, b }, ...n.slice(k + 1)]);
}
export const withoutCorner = (f, k) => (f.free.nodes.length > 3 ? made(f.free.nodes.filter((_q, i) => i !== k)) : null);
/** two presses at p: on a corner takes it out, on the edge puts one there. near: how far off still counts. null: neither */
export function changedAt(f, p, near) {
  const { nodes } = f.free, k = nodes.findIndex((q) => Math.hypot(q.x - p[0], q.y - p[1]) < near);
  if (k >= 0) return withoutCorner(f, k);
  if (Math.abs(awayFree(f, p)) > near) return null;
  // (between which two: on a straight way as near as the edge is, on an arc wherever it is between their angles)
  let best = -1, least = Infinity;
  nodes.forEach((a, i) => { const z = nodes[(i + 1) % nodes.length], d = off(bulged([a.x, a.y], [z.x, z.y], a.b), p); if (d < least) { least = d; best = i; } });
  const more = withCorner(f, best);
  return nodes[best].b || !more ? more : pulledCorner({ free: { nodes: nodesOf(more.path).map((q) => ({ ...q, x: q.x + more.mid[0], y: q.y + more.mid[1] })) } }, best + 1, p);
}
/** the same outline from corners as somebody has found them, anywhere: {path, w, h, mid}. pts: the points they were found from: where the corners make a line that crosses itself, as at a torn edge, or one that leaves
 *  the points, short straight lines through the points do instead. fine: how near to them */
export function settled(nodes, pts = null, fine = 0) {
  const got = made(leftward(nodes));
  if (!pts || (got && !crossesItself(got) && strays(got, pts) < 3 * fine)) return got;
  for (let k = fine; k < 9 * fine; k *= 1.5) { const few = fewer(pts, k); if (few.length > 2 && few.length <= MOST) { const q = made(leftward(few.map(([x, y]) => ({ x, y, r: 0, b: 0 })))); if (q && !crossesItself(q)) return q; } }
  return null;
}
/** how far the outline and the points are from each other at most */
function strays(q, pts) {
  const f = freeFigure(q.path, q.w, q.h, q.mid);
  if (!f) return Infinity;
  const line = pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length] }));
  return Math.max(...pts.map((p) => Math.abs(awayFree(f, p))), ...f.free.pts.map((p) => Math.min(...line.map((s) => off(s, p)))));
}
const crossesItself = (q) => { const s = shapeOf(q.path, q.w, q.h); return !s || s.crossed; };
/** a closed line of points with so few of them that it goes nowhere further than `by` from the old one */
function fewer(pts, by) {
  const cut = (a, b) => { let most = by, k = -1; const u = sub(pts[b % pts.length], pts[a]), l = Math.hypot(...u) || 1e-9; for (let i = a + 1; i < b; i += 1) { const d = Math.abs(cross(u, sub(pts[i], pts[a]))) / l; if (d > most) { most = d; k = i; } } return k < 0 ? [pts[a]] : [...cut(a, k), ...cut(k, b)]; };
  let far1 = 0, k = 0;
  pts.forEach((p, i) => { const d = far(p, pts[0]); if (d > far1) { far1 = d; k = i; } });
  return k ? [...cut(0, k), ...cut(k, pts.length)] : [];
}

// ------------------------------------------------------------------ in the script
/** its points for drawn_face() of mill.py, round 0, 0 less `less`: where it begins, then (x, y) for a line and (over x, over y, x, y) for an arc */
export function facePoints(f, less = [0, 0]) {
  const n = (v) => String(+v.toFixed(5) + 0), p = (q) => `${n(q[0] - less[0])}, ${n(q[1] - less[1])}`, s = f.free.pieces, out = [`(${p(s[0].a)})`];
  s.forEach((q, i) => { const to = p(i === s.length - 1 ? s[0].a : q.b); out.push(q.c && Math.abs(q.r * (1 - Math.cos(q.w / 2))) > 1e-5 * Math.max(f.w, f.h) ? `(${p(q.m)}, ${to})` : `(${to})`); });
  return out;
}
