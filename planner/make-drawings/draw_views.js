// draw_views.js - the views of a part's drawing, worked out from its own faces: which edges are seen from a side and which are hidden, the outlines of round
// faces, and a section with what lies behind it. Straight edges come out as lines and round ones as true arcs. No page and no picture of the 3D view here.
// Lengths are inches in the program coordinates of the part's first setup, so that the drawing counts from the part's own zero.
import { withoutGrooves } from '../grooves/part_bore_groove.js';
import { setupFrame } from '../part_geom.js';
import { heightsAt } from '../holes/part_holes.js';

const NEAR = 2e-4, SAME = 6e-4, TAU = 2 * Math.PI;
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], plus = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0));

/** Every view: u to the right on the paper, v up, w towards who looks. face: the side of the part it shows */
const S = Math.SQRT1_2, T = 1 / Math.sqrt(3), Q = 1 / Math.sqrt(6);
export const VIEWS = {
  top: { name: 'Top', face: '+Z', u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] },
  bottom: { name: 'Bottom', face: '-Z', u: [1, 0, 0], v: [0, -1, 0], w: [0, 0, -1] },
  front: { name: 'Front', face: '-Y', u: [1, 0, 0], v: [0, 0, 1], w: [0, -1, 0] },
  back: { name: 'Back', face: '+Y', u: [-1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] },
  right: { name: 'Right', face: '+X', u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] },
  left: { name: 'Left', face: '-X', u: [0, -1, 0], v: [0, 0, 1], w: [-1, 0, 0] },
  iso: { name: 'Isometric', face: '', u: [S, S, 0], v: [-Q, Q, 2 * Q], w: [T, -T, T] },
};
export const on2 = (view, p) => [dot(view.u, p), dot(view.v, p)];

// ------------------------------------------------------------------ the part
const DIR = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
export const dirOf = (face) => DIR[face];
export const faceOf = (d) => Object.keys(DIR).find((k) => dot(DIR[k], d) > 0.999) || '';

const solids = new WeakMap();
/** The part (part_engine.js's result) in inches as its first setup has it, once for each:
 *  {units, res: the same as an engine's answer in inches, box, size, tri: its skin, faces: [{index, type, pts, t0, t, lo, hi, n: a flat one's, axis, radius, hole}], edges: [the kinds of shapeOf(), with faces, smooth]} */
export function solidOf(part0) {
  if (solids.has(part0)) return solids.get(part0);
  const part = withoutGrooves(part0);          // (a groove in a bore is said beside the bore: draw_sizes.js, and seen in a section)
  const k = part.units === 'mm' ? 1 / 25.4 : 1, setup = part.setups && part.setups[0], { rows, zero } = setupFrame(setup, part.bounds);
  const turn = (p) => rows.map((r) => dot(r, p)), put = (p) => turn(p).map((v, i) => (v - zero[i]) * k), face = (f) => faceOf(turn(DIR[f])) || f;
  const n = part.verts.length / 3, verts = new Float64Array(part.verts.length), tri = new Float64Array(part.tris.length * 3), faces = [];
  for (let i = 0; i < n; i++) verts.set(put([part.verts[3 * i], part.verts[3 * i + 1], part.verts[3 * i + 2]]), 3 * i);
  let v0 = 0, t0 = 0;
  part.faces.forEach((f, index) => {
    const pts = Array.from({ length: f.v }, (_v, i) => [verts[3 * (v0 + i)], verts[3 * (v0 + i) + 1], verts[3 * (v0 + i) + 2]]), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], sum = [0, 0, 0];
    for (const p of pts) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
    for (let t = t0; t < t0 + f.t; t++) {
      const [a, b, c] = [0, 1, 2].map((j) => pts[part.tris[3 * t + j]]), m = cross(minus(b, a), minus(c, a));
      [a, b, c].forEach((p, j) => tri.set(p, 9 * t + 3 * j));
      for (let i = 0; i < 3; i++) sum[i] += m[i];
    }
    const own = { index, type: f.type, v: f.v, t: f.t, t0, pts, lo, hi, area: Math.hypot(...sum) / 2 };
    if (f.type === 'PLANE') own.n = unit(sum).map((v) => (Math.abs(v) < 1e-6 ? 0 : Math.abs(v) > 1 - 1e-9 ? Math.sign(v) : v));
    if (f.axis) Object.assign(own, { axis: [...put(f.axis.slice(0, 3)), ...unit(turn(f.axis.slice(3)))], radius: f.radius * k, hole: !!f.hole });
    faces.push(own);
    v0 += f.v;
    t0 += f.t;
  });
  const box = { min: [0, 1, 2].map((a) => Math.min(...faces.map((f) => f.lo[a]))), max: [0, 1, 2].map((a) => Math.max(...faces.map((f) => f.hi[a]))) };
  // (a round side reaches a little further than its triangles do: a hundredth and more on a big one)
  const said = [put(part.bounds.min), put(part.bounds.max)];
  for (let a = 0; a < 3; a++) { const [p, q] = [Math.min(said[0][a], said[1][a]), Math.max(said[0][a], said[1][a])]; if (box.min[a] - p < 1e-2 && p - box.min[a] < 2e-3) box.min[a] = Math.abs(p) < 1e-9 ? 0 : p; if (q - box.max[a] < 1e-2 && box.max[a] - q < 2e-3) box.max[a] = Math.abs(q) < 1e-9 ? 0 : q; }
  const len = (t, names) => Object.fromEntries(names.filter((q) => q in t).map((q) => [q, t[q] == null ? t[q] : t[q] * k])), made = (t, names) => ({ ...t, ...len(t, names), at: put(t.at), face: face(t.face) });
  const res = { units: 'inch', bounds: box, verts, tris: part.tris, setups: [{ name: '', face: '+Z', origin: 'model' }], edges: [],
    faces: part.faces.map((f, i) => ({ ...f, ...(f.axis ? { axis: faces[i].axis, radius: faces[i].radius } : {}) })),
    threads: (part.threads || []).map((t) => made(t, ['major', 'pitch', 'drill', 'depth', 'drill_depth'])), reams: (part.reams || []).map((t) => made(t, ['dia', 'depth', 'drill_depth'])) };
  const solid = { units: part.units === 'mm' ? 'mm' : 'inch', part, res, tri, faces, box, size: Math.max(...box.max.map((v, a) => v - box.min[a])), broken: (part.broken || 0) * k, engravings: part.engravings || [], turn, put };
  solid.edges = edgesOf(solid);
  if (part !== part0) { let own = null; solid.grooved = () => (own ||= solidOf({ ...part0, filled: true })); }          // (as it is, for a section: see viewOf())
  solids.set(part0, solid);
  return solid;
}

/** points as numbers: the same place is the same one, wherever it comes from */
function welder() {
  const cells = new Map(), at = [], g = 2e-5, mark = (x, y, z) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) | 0;
  // (a place near the end of its cell may lie in the next one as well)
  const ways = (v) => { const c = Math.floor(v / g), f = v / g - c; return f < 0.51 ? (f > 0.49 ? [c, c - 1, c + 1] : [c, c - 1]) : [c, c + 1]; };
  return { at, id(p) {
    const [X, Y, Z] = p.map(ways);
    for (const x of X) for (const y of Y) for (const z of Z) { const some = cells.get(mark(x, y, z)); if (some) for (const q of some) if (Math.abs(at[q][0] - p[0]) < g / 2 && far(at[q], p) < g / 2) return q; }
    const key = mark(X[0], Y[0], Z[0]);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(at.length);
    return at.push(p) - 1;
  } };
}

/** which way a face looks at one of its points; out of the metal */
function normals(f, ids, tri) {
  if (f.n) return () => f.n;
  if (f.axis) return (p) => { const v = minus(p, f.axis), a = f.axis.slice(3), r = unit(plus(v, a, -dot(v, a))); return f.hole ? r.map((x) => -x) : r; };
  const sum = new Map();
  for (let t = f.t0; t < f.t0 + f.t; t++) {
    const [a, b, c] = [0, 3, 6].map((j) => [tri[9 * t + j], tri[9 * t + j + 1], tri[9 * t + j + 2]]), m = cross(minus(b, a), minus(c, a));
    for (let j = 0; j < 3; j++) sum.set(ids[3 * (t - f.t0) + j], plus(sum.get(ids[3 * (t - f.t0) + j]) || [0, 0, 0], m));
  }
  return (_p, id) => unit(sum.get(id) || [0, 0, 1]);
}

/** Does a line that belongs to one face only run where another face begins without a corner? Two faces that are meshed each for itself share no points there, and each has a line of its own:
 *  a rounded edge was full of bits of such lines. line: numbers of points of at, which: the way f looks at one of them */
function goesOn(solid, f, line, at, which) {
  return [...new Set([line.length >> 2, line.length >> 1, (3 * line.length) >> 2])].every((k) => {
    const p = at[line[Math.min(k, line.length - 1)]], n = which(p, line[Math.min(k, line.length - 1)]);
    let near = BESIDE, turns = -1;
    for (const q of solid.faces) {
      if (q === f || p.some((v, a) => v < q.lo[a] - BESIDE || v > q.hi[a] + BESIDE)) continue;
      for (let t = q.t0; t < q.t0 + q.t; t++) {
        const o = 9 * t, tri = solid.tri;
        if ([0, 1, 2].some((a) => Math.min(tri[o + a], tri[o + 3 + a], tri[o + 6 + a]) > p[a] + near || Math.max(tri[o + a], tri[o + 3 + a], tri[o + 6 + a]) < p[a] - near)) continue;
        const c = [0, 3, 6].map((j) => [tri[o + j], tri[o + j + 1], tri[o + j + 2]]), m = unit(cross(minus(c[1], c[0]), minus(c[2], c[0]))), d = awayFrom(p, c, m);
        if (d > near) continue;
        const same = dot(m, n);
        if (d < near - 3e-4) { near = Math.max(d, 1e-4); turns = same; } else turns = Math.max(turns, same);
      }
    }
    return turns > 0.97;
  });
}
const BESIDE = 2e-3;          // inches: a round line and the triangles beside it are that far apart at most
/** how far p is from a triangle c that looks to m */
function awayFrom(p, c, m) {
  const flat = Math.abs(dot(minus(p, c[0]), m));
  if (c.every((a, i) => dot(cross(minus(c[(i + 1) % 3], a), minus(p, a)), m) >= 0)) return flat;
  return Math.min(...c.map((a, i) => { const v = minus(c[(i + 1) % 3], a), l = dot(v, v), s = l > 0 ? Math.max(0, Math.min(1, dot(minus(p, a), v) / l)) : 0; return Math.hypot(...minus(p, plus(a, v, s))); }));
}

/** lines in a row from single pieces [a, b] of numbered points; where more than two meet, one ends */
export function chainsOf(pieces) {
  const at = new Map(), out = [], left = new Set(pieces.keys());
  pieces.forEach((s, i) => { for (const p of s) { if (!at.has(p)) at.set(p, []); at.get(p).push(i); } });
  const run = (i, from) => {
    const line = [from];
    for (let s = i, p = from; s !== undefined;) {
      left.delete(s);
      p = pieces[s][0] === p ? pieces[s][1] : pieces[s][0];
      line.push(p);
      s = at.get(p).length === 2 ? at.get(p).find((q) => left.has(q)) : undefined;
    }
    return line;
  };
  for (const [p, some] of at) if (some.length !== 2) for (const i of some) if (left.has(i)) out.push(run(i, p));
  for (const i of pieces.keys()) if (left.has(i)) out.push(run(i, pieces[i][0]));
  return out;
}

/** What a row of points is: {k: 'line', a, b} | {k: 'circ', c, n, r, e, f: across it, t0, t1, closed} | {k: 'poly', pts} */
export function shapeOf(pts, tol = NEAR, round = null) {
  const a = pts[0], b = pts[pts.length - 1], closed = far(a, b) < 1e-5;
  if (!closed) {
    const d = unit(minus(b, a));
    if (pts.every((p) => { const v = minus(p, a); return Math.hypot(...plus(v, d, -dot(v, d))) < tol; })) return { k: 'line', a, b };
  }
  if (pts.length < 4 && !round) return { k: 'poly', pts };
  const some = closed ? pts.slice(0, -1) : pts, p = some[0], q = some[Math.floor(some.length / (closed ? 3 : 2))], s = some[closed ? Math.floor(2 * some.length / 3) : some.length - 1];
  const u = minus(q, p), v = minus(s, p), m = cross(u, v), mm = dot(m, m);
  if (mm < 1e-18) return { k: 'poly', pts };
  let c = plus(p, plus(cross(m, u).map((x) => x * dot(v, v)), cross(v, m), dot(u, u)), 1 / (2 * mm)), r = far(c, p);
  let n = unit(m);
  // (what lies round a known axis has its middle there, not where three points of it say)
  if (round) { const w = round.axis.slice(3), h = dot(minus(p, round.axis), w), C = plus(round.axis, w, h); if (Math.abs(Math.abs(dot(n, w)) - 1) < 1e-3 && far(C, c) < 20 * tol) { c = C; r = round.radius; n = dot(n, w) > 0 ? w : w.map((x) => -x); } }
  if (!pts.every((x) => { const y = minus(x, c), h = dot(y, n); return Math.abs(h) < tol && Math.abs(Math.hypot(...plus(y, n, -h)) - r) < tol; })) return { k: 'poly', pts };
  const e = unit(plus(minus(a, c), n, -dot(minus(a, c), n))), f = cross(n, e);
  // sag: how far the triangles beside it may lie off the true arc: that much of a round wall seems to stand before its own rim
  const sag = (span) => r * (1 - Math.cos(Math.min(1, span / Math.max(1, pts.length - 1) / 2)));
  if (closed) return { k: 'circ', c, n, r, e, f, t0: 0, t1: TAU, closed: true, sag: sag(TAU) };
  const turn = (x) => { const y = minus(x, c), t = Math.atan2(dot(y, f), dot(y, e)); return t < -1e-9 ? t + TAU : t; };
  return { k: 'circ', c, n, r, e, f, t0: 0, t1: turn(b), closed: false, sag: sag(turn(b)) };
}
export const onShape = (s, t) => {
  if (s.k === 'line') return plus(s.a, minus(s.b, s.a), t);
  if (s.k === 'circ') { const a = s.t0 + t * (s.t1 - s.t0); return plus(plus(s.c, s.e, s.r * Math.cos(a)), s.f, s.r * Math.sin(a)); }
  const i = Math.min(s.pts.length - 2, Math.floor(t * (s.pts.length - 1)));
  return plus(s.pts[i], minus(s.pts[i + 1], s.pts[i]), t * (s.pts.length - 1) - i);
};

/** all edges of the part: where two faces meet. smooth: there one runs into the other, and look says which way both look */
function edgesOf(solid) {
  const w = welder(), { tri, faces } = solid, borders = new Map(), look = [];
  for (const f of faces) {
    const ids = [], own = new Map();
    for (let i = 9 * f.t0; i < 9 * (f.t0 + f.t); i += 3) ids.push(w.id([tri[i], tri[i + 1], tri[i + 2]]));
    for (let i = 0; i < ids.length; i += 3) for (let j = 0; j < 3; j++) {
      const a = ids[i + j], b = ids[i + (j + 1) % 3], key = a < b ? `${a} ${b}` : `${b} ${a}`;
      if (a !== b) own.set(key, (own.get(key) || 0) + 1);
    }
    for (const [key, many] of own) if (many === 1) { if (!borders.has(key)) borders.set(key, []); borders.get(key).push(f.index); }
    look.push(normals(f, ids, tri));
  }
  const pairs = new Map();
  for (const [key, of] of borders) { const both = [...of].sort((a, b) => a - b).join(' '); if (!pairs.has(both)) pairs.set(both, []); pairs.get(both).push(key.split(' ').map(Number)); }
  const out = [];
  for (const [both, pieces] of pairs) {
    const of = both.split(' ').map(Number), [f, g] = of.map((i) => faces[i]), round = [f, g].find((q) => q && q.axis);
    const smoothAt = (i) => { if (!g) return false; const [n, m] = of.map((q) => look[q](w.at[i], i)); return dot(n, m) > (f.type === 'PLANE' || f.axis) && (g.type === 'PLANE' || g.axis) ? dot(n, m) > 0.9998 : dot(n, m) > 0.98; };
    const flat = f.type === 'PLANE' && g && g.type === 'PLANE';
    for (const line of chainsOf(pieces)) {
      const pts = line.map((i) => w.at[i]), smooth = g ? [0, line.length >> 1, line.length - 1].every((i) => smoothAt(line[i])) : of.length === 1 && goesOn(solid, f, line, w.at, look[of[0]]);
      const shapes = flat && pts.length > 2 ? straights(pts) : !g && pts.length > 2 ? runsOf(pts, round) : [shapeOf(pts, NEAR, round)];
      for (const s of shapes) out.push({ ...s, faces: of, smooth, ...(!g && s.k !== 'poly' ? { rim: line } : {}), ...(smooth ? { look: [0, line.length >> 1, line.length - 1].map((i) => (!g || f.type === 'PLANE' || f.axis ? look[of[0]] : look[of[1]])(w.at[line[i]], line[i])) } : {}) });
    }
  }
  // two faces that lie along the same edge with other points on it each: they are neighbours all the same, and where one runs into the other nothing is drawn
  // (the corners of a rounded rim: else each of them stands there as a loose scrap)
  const alone = out.filter((s) => s.rim), along = (s, p) => { if (s.k === 'line') { const d = minus(s.b, s.a), l = far(s.a, s.b), t = dot(minus(p, s.a), d) / l; return t > -SAME && t < l + SAME && far(plus(s.a, d, t / l), p) < SAME; } const y = minus(p, s.c), h = dot(y, s.n); if (Math.abs(h) > SAME || Math.abs(Math.hypot(...plus(y, s.n, -h)) - s.r) > SAME) return false; const a = Math.atan2(dot(y, s.f), dot(y, s.e)), e = SAME / s.r; return s.closed || (a < -e ? a + TAU : a) <= s.t1 + e; };
  const lookAlong = (s, p) => { const i = s.rim.reduce((a, b) => (far(w.at[b], p) < far(w.at[a], p) ? b : a)); return look[s.faces[0]](p, i); };
  for (const s of alone) {
    const at = [0.2, 0.5, 0.8].map((t) => onShape(s, t)), of = at.map((p) => alone.find((q) => q.faces[0] !== s.faces[0] && q.k === s.k && along(q, p)));
    if (of.every((q, i) => q && dot(lookAlong(s, at[i]), lookAlong(q, at[i])) > 0.95)) Object.assign(s, { runsOn: at.map((p) => lookAlong(s, p)) });
  }
  for (const s of alone) { if (s.runsOn) Object.assign(s, { smooth: true, look: s.runsOn }); delete s.runsOn; delete s.rim; }
  return out;
}
/** a row of points as the straight lines it is made of */
function straights(pts) {
  const out = [];
  let a = 0;
  for (let i = 1; i < pts.length; i++) if (i === pts.length - 1 || Math.hypot(...cross(unit(minus(pts[i], pts[a])), unit(minus(pts[i + 1], pts[i])))) > 1e-4) { out.push({ k: 'line', a: pts[a], b: pts[i] }); a = i; }
  return out;
}

/** the rim of a face that shares no points with the one beside it: straight lines and arcs, as they come */
function runsOf(pts, round) {
  const whole = shapeOf(pts, NEAR, round), out = [], bend = (i) => { const [d, e] = [unit(minus(pts[i], pts[i - 1])), unit(minus(pts[i + 1], pts[i]))]; return dot(d, e) > 0.8 ? Math.hypot(...cross(d, e)) : 1; };
  if (whole.k !== 'poly' && (round || whole.k === 'line')) return [whole];
  // (a closed one begins at a corner, so that no arc is cut in two)
  if (far(pts[0], pts[pts.length - 1]) < 1e-5) { const all = pts.slice(0, -1), n = all.length, at = all.findIndex((_p, i) => { const [a, b, c] = [all[(i + n - 1) % n], all[i], all[(i + 1) % n]], [d, e] = [unit(minus(b, a)), unit(minus(c, b))]; return dot(d, e) < 0.8 || (Math.hypot(...cross(d, e)) > 1e-4 && far(a, b) > 4 * far(b, c)); }); if (at > 0) pts = [...all.slice(at), ...all.slice(0, at + 1)]; else if (at < 0 && whole.k === 'circ') return [whole]; }
  for (let i = 0; i < pts.length - 1;) {
    let j = i + 1, s = { k: 'line', a: pts[i], b: pts[j] };
    if (j < pts.length - 1 && bend(j) < 1e-4) { while (j < pts.length - 1 && bend(j) < 1e-4) j += 1; s = { k: 'line', a: pts[i], b: pts[j] }; } else {
      let e = i + 3;
      for (; e < pts.length && [e - 2, e - 1].every((q) => bend(q) > 1e-4 && bend(q) < 0.6); e += 1) { const c = shapeOf(pts.slice(i, e + 1), NEAR); if (c.k === 'line') continue; if (c.k !== 'circ' || c.closed) break; j = e; s = c; }          // (a short piece of an arc is nearly straight)
    }
    out.push(s);
    i = j;
  }
  return out;
}

/** The outlines of round faces as they look from w, where the surface turns away */
function turnsAway(solid, w) {
  const out = [], { tri } = solid;
  for (const f of solid.faces) {
    if (f.type === 'PLANE') continue;
    if (f.axis) {
      const c = f.axis.slice(0, 3), a = f.axis.slice(3), m = cross(a, w);
      if (Math.hypot(...m) < 1e-5) continue;
      for (const sign of [1, -1]) {
        const e = unit(m).map((x) => sign * x), g = cross(a, e), spans = [];
        for (const off of [3e-5, -3e-5]) for (let i = 9 * f.t0; i < 9 * (f.t0 + f.t); i += 9) {
          const q = [0, 3, 6].map((j) => { const v = minus([tri[i + j], tri[i + j + 1], tri[i + j + 2]], c); return [Math.atan2(dot(v, g), dot(v, e)) - off, dot(v, a)]; });
          if (Math.max(...q.map((x) => x[0])) - Math.min(...q.map((x) => x[0])) > Math.PI) continue;
          const h = [0, 1, 2].flatMap((j) => { const [p, r] = [q[j], q[(j + 1) % 3]]; return p[0] * r[0] < 0 ? [p[1] + (r[1] - p[1]) * p[0] / (p[0] - r[0])] : []; });
          if (h.length === 2) spans.push([Math.min(...h), Math.max(...h)]);
        }
        for (const [p, q] of joined(spans, NEAR)) if (q - p > NEAR) out.push({ k: 'line', a: plus(plus(c, e, f.radius), a, p), b: plus(plus(c, e, f.radius), a, q), faces: [f.index] });
      }
      continue;
    }
    // any other: the line on its triangles where it looks neither here nor away
    if (!f.weld) { const weld = welder(), ids = []; for (let i = 9 * f.t0; i < 9 * (f.t0 + f.t); i += 3) ids.push(weld.id([tri[i], tri[i + 1], tri[i + 2]])); const n = normals(f, ids, tri); f.weld = { at: weld.at, ids, n: weld.at.map((p, i) => n(p, i)) }; }
    const { ids } = f.weld, weld = f.weld; let sag = 0; const side = weld.at.map((_p, i) => { const s = dot(weld.n[i], w); return Math.abs(s) < 0.025 ? 0.025 : s; }), pieces = [], at = welder();
    for (let i = 0; i < ids.length; i += 3) {
      const cut = [0, 1, 2].flatMap((j) => { const [p, q] = [ids[i + j], ids[i + (j + 1) % 3]]; return side[p] * side[q] < 0 ? [at.id(plus(weld.at[p], minus(weld.at[q], weld.at[p]), side[p] / (side[p] - side[q])))] : []; });
      for (let j = 0; j < 3 && cut.length === 2; j++) { const [p, q] = [ids[i + j], ids[i + (j + 1) % 3]]; if (side[p] * side[q] < 0) sag = Math.max(sag, far(weld.at[p], weld.at[q]) * Math.acos(Math.max(-1, Math.min(1, dot(weld.n[p], weld.n[q])))) / 2); }
      if (cut.length === 2 && cut[0] !== cut[1]) pieces.push(cut);
    }
    const size = far(f.lo, f.hi);
    for (const line of chainsOf(pieces)) out.push({ ...shapeOf(line.map((i) => at.at[i]), Math.max(NEAR, 2e-3 * size)), faces: [f.index], sag });
  }
  return out;
}

/** spans [a, b] that touch, as one */
export function joined(spans, near = 1e-6) {
  const out = [];
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) { const last = out[out.length - 1]; if (last && a <= last[1] + near) last[1] = Math.max(last[1], b); else out.push([a, b]); }
  return out;
}
const without = (spans, taken, near) => taken.reduce((all, [c, d]) => all.flatMap(([a, b]) => (d <= a + near || c >= b - near ? [[a, b]] : [[a, c], [d, b]].filter(([p, q]) => q - p > near))), spans);

// ------------------------------------------------------------------ what is seen
/** a shape of the part on the paper of a view: {k: 'line', a, b} | {k: 'arc', c, r, a0, a1} | {k: 'poly', pts}, or null: only a point is seen. t: from .. to of it */
function flat(s, view, from, to) {
  const at = (t) => on2(view, onShape(s, t));
  if (s.k === 'line') { const [a, b] = [at(from), at(to)]; return far(a, b) < 1e-5 ? null : { k: 'line', a, b }; }
  if (s.k === 'circ') {
    const tip = dot(s.n, view.w);
    if (Math.abs(tip) > 1 - 1e-7) {
      const c = on2(view, s.c), a = (t) => Math.atan2(at(t)[1] - c[1], at(t)[0] - c[0]), full = s.closed && to - from > 1 - 1e-9;
      if (full) return { k: 'arc', c, r: s.r, a0: 0, a1: TAU };
      const [p, q] = tip > 0 ? [a(from), a(to)] : [a(to), a(from)], a0 = (p + TAU) % TAU, way = ((q - p) % TAU + TAU) % TAU;
      return { k: 'arc', c, r: s.r, a0, a1: a0 + (way < 1e-9 ? TAU : way) };
    }
    if (Math.abs(tip) < 1e-7) {              // seen from its edge
      const d = unit([...on2(view, cross(s.n, view.w)), 0]), c = on2(view, s.c), all = [from, to], [p0, p1] = [s.t0 + from * (s.t1 - s.t0), s.t0 + to * (s.t1 - s.t0)], e = [dot([...on2(view, s.e), 0], d), dot([...on2(view, s.f), 0], d)], top = Math.atan2(e[1], e[0]);
      for (let t = top - 2 * TAU; t < p1; t += Math.PI) if (t > p0) all.push((t - s.t0) / (s.t1 - s.t0));
      const h = all.map((t) => { const p = at(t); return (p[0] - c[0]) * d[0] + (p[1] - c[1]) * d[1]; }), [lo, hi] = [Math.min(...h), Math.max(...h)];
      return hi - lo < 1e-5 ? null : { k: 'line', a: [c[0] + lo * d[0], c[1] + lo * d[1]], b: [c[0] + hi * d[0], c[1] + hi * d[1]] };
    }
  }
  const n = s.k === 'circ' ? Math.max(4, Math.ceil((to - from) * (s.t1 - s.t0) / TAU * 72)) : Math.max(1, Math.ceil((to - from) * (s.pts.length - 1)));
  const pts = Array.from({ length: n + 1 }, (_v, i) => at(from + (to - from) * i / n));
  // seen from its edge a curve is a line, as long as it reaches: it may go down and come back to where it began
  const away = (o) => pts.reduce((a, b) => (far(b, o) > far(a, o) ? b : a)), a = away(pts[0]), b = away(a), l = far(a, b);
  if (l < 1e-5) return null;
  const d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  return pts.every((p) => Math.abs((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) < 1e-4) ? { k: 'line', a, b } : { k: 'poly', pts };
}

const seen = new WeakMap();
/** What is seen of the part: {lines: [{...a shape on the paper, hidden}], box: [x0, y0, x1, y1]}. cut: {at}: nothing nearer than this along w is there any more, and
 *  the metal that was cut is {cut: [the lines round it], pieces: [[a, b]]: the same in short straight ones, for the hatching} */
export function viewOf(solid, name, cut = null) {
  const key = `${name} ${cut ? cut.at.toFixed(6) : ''}`;
  if (!seen.has(solid)) seen.set(solid, new Map());
  const kept = seen.get(solid);
  if (!kept.has(key)) kept.set(key, lookAt(cut && solid.grooved ? solid.grooved() : solid, VIEWS[name], cut));
  return kept.get(key);
}
function lookAt(solid, view, cut) {
  const least = Math.max(4e-4, 1.5e-4 * solid.size), { tri } = solid, W = cut ? cut.at + 1e-7 : Infinity;
  let skin = [];
  const all = new Float64Array(tri.length);
  for (let i = 0; i < tri.length; i += 3) { const p = [tri[i], tri[i + 1], tri[i + 2]]; all[i] = dot(view.u, p); all[i + 1] = dot(view.v, p); all[i + 2] = dot(view.w, p); }
  const pieces = [], slices = new Map();
  if (cut) {
    for (let i = 0; i < all.length; i += 9) {
      const p = [0, 3, 6].map((j) => [all[i + j], all[i + j + 1], all[i + j + 2]]), low = [], met = [];
      p.forEach((a, j) => { const b = p[(j + 1) % 3]; if (a[2] < W) low.push(a); if ((a[2] < W) !== (b[2] < W)) { const t = (W - a[2]) / (b[2] - a[2]), q = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), W]; low.push(q); met.push(q); } });
      for (let j = 2; j < low.length; j++) skin.push(...low[0], ...low[j - 1], ...low[j]);
      if (met.length === 2) { pieces.push(met.map((q) => q.slice(0, 2))); const t = i / 9; let f = slices.face; if (!f || t < f.t0 || t >= f.t0 + f.t) f = slices.face = solid.faces.find((q) => t >= q.t0 && t < q.t0 + q.t); if (!slices.has(f)) slices.set(f, []); slices.get(f).push(met); }
    }
    skin = Float64Array.from(skin);
  } else skin = all;
  const inMetal = (x, y) => { let n = false; for (const [a, b] of pieces) if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) n = !n; return n; };
  const covered = (x, y, z, eps) => (cut && z < W - 1e-5 && inMetal(x, y)) || heightsAt(skin, x, y).some((h) => h > z + eps);
  /** 0: seen, 1: hidden, 2: cut away. An edge is hidden when it is covered on both its sides: on one alone it is the rim of what covers it.
   *  (eps: a wall that rises beside the edge is a little nearer there and covers nothing) */
  const state = (s, t) => {
    const beside = Math.max(least, 1.2 * Math.min(s.sag || 0, 0.01 * solid.size)), eps = 6 * least;
    const p = onShape(s, t), x = dot(view.u, p), y = dot(view.v, p), z = dot(view.w, p);
    if (z > W + 1e-6) return 2;
    const [a, b] = [Math.max(0, t - 1e-3), Math.min(1, t + 1e-3)].map((q) => on2(view, onShape(s, q))), l = far(a, b) || 1, n = [(a[1] - b[1]) / l * beside, (b[0] - a[0]) / l * beside];
    return covered(x + n[0], y + n[1], z, eps) && covered(x - n[0], y - n[1], z, eps) ? 1 : 0;
  };
  const found = [], shapes = [...solid.edges.filter((s) => !s.smooth || s.look.every((n) => Math.abs(dot(n, view.w)) < 0.02)), ...turnsAway(solid, view.w)];
  for (const s of shapes) {
    const whole = flat(s, view, 0, 1);
    if (!whole) continue;
    const long = s.k === 'line' ? far(whole.a, whole.b) : s.k === 'circ' ? s.r * (s.t1 - s.t0) : far(s.pts[0], s.pts[s.pts.length >> 1]) * 2, n = Math.max(6, Math.min(160, Math.ceil(long / solid.size * 160)));
    const runs = [];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, how = state(s, t), last = runs[runs.length - 1];
      if (last && last.how === how) continue;
      if (last) {
        let [a, b] = [(i - 0.5) / n, t];
        for (let j = 0; j < 20; j++) { const m = (a + b) / 2; if (state(s, m) === last.how) a = m; else b = m; }
        last.to = (a + b) / 2;
      }
      runs.push({ how, from: last ? last.to : 0, to: 1 });
    }
    for (const r of runs) { const q = r.how === 2 ? null : flat(s, view, r.from, r.to); if (q) found.push({ ...q, hidden: r.how === 1 }); }
  }
  const out = { lines: once(found, solid.size) };
  if (cut) {
    out.pieces = pieces;
    out.cut = once([...slices].filter(([f]) => f && f.type).flatMap(([f, met]) => slicedBy(f, met, view, W)), solid.size);
    // (behind the cut only what is seen: hidden edges say nothing more there)
    out.lines = lessThan(out.lines.filter((q) => !q.hidden), out.cut);
  }
  const b = solid.box, c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => on2(view, [0, 1, 2].map((a) => ((i >> a) & 1 ? b.max : b.min)[a])));
  out.box = [Math.min(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[0])), Math.max(...c.map((p) => p[1]))];
  if (view === VIEWS.iso) { const pts = out.lines.flatMap((q) => (q.k === 'line' ? [q.a, q.b] : q.pts || [])); out.box = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))]; }
  return out;
}

const fronts = new WeakMap();
/** is a place on the part's skin seen in this view, with nothing of the part before it? */
export function seenFrom(solid, name, p) {
  const v = VIEWS[name];
  if (!fronts.has(solid)) fronts.set(solid, new Map());
  if (!fronts.get(solid).has(name)) { const { tri } = solid, out = new Float64Array(tri.length); for (let i = 0; i < tri.length; i += 3) { const q = [tri[i], tri[i + 1], tri[i + 2]]; out[i] = dot(v.u, q); out[i + 1] = dot(v.v, q); out[i + 2] = dot(v.w, q); } fronts.get(solid).set(name, out); }
  const h = dot(v.w, p);
  return !heightsAt(fronts.get(solid).get(name), ...on2(v, p)).some((z) => z > h + 2e-3);
}

/** the line in which a cut goes through one face, as true as the face is known */
function slicedBy(f, met, view, W) {
  const w = welder(), pieces = met.map((s) => s.map((p) => w.id([p[0], p[1], 0]))).filter(([a, b]) => a !== b);
  if (f.axis) {
    const a = f.axis.slice(3), c = f.axis.slice(0, 3), a2 = on2(view, a), c2 = on2(view, c), off = Math.abs(W - dot(view.w, c));
    if (Math.abs(dot(a, view.w)) < 1e-6 && off < f.radius) {          // along its axis: two straight lines
      const half = Math.sqrt(f.radius ** 2 - off ** 2), g = [-a2[1], a2[0]];
      return chainsOf(pieces).flatMap((l) => {
        const p = l.map((i) => w.at[i]), side = Math.sign(p.reduce((s, q) => s + (q[0] - c2[0]) * g[0] + (q[1] - c2[1]) * g[1], 0)) || 1, h = p.map((q) => (q[0] - c2[0]) * a2[0] + (q[1] - c2[1]) * a2[1]), at = (t) => [c2[0] + side * half * g[0] + t * a2[0], c2[1] + side * half * g[1] + t * a2[1]];
        const [lo, hi] = [Math.min(...h), Math.max(...h)];
        return hi - lo < 1e-5 ? [] : [{ k: 'line', a: at(lo), b: at(hi) }];
      });
    }
    if (Math.abs(dot(a, view.w)) > 1 - 1e-6) {
      const round = { axis: [...c2, 0, 0, 0, 1], radius: f.radius };
      return chainsOf(pieces).flatMap((l) => { const s = shapeOf(l.map((i) => w.at[i]), NEAR, round), q = flat(s, { u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] }, 0, 1); return q ? [q] : []; });
    }
  }
  return chainsOf(pieces).flatMap((l) => { const pts = l.map((i) => w.at[i]), s = shapeOf(pts, Math.max(NEAR, 5e-4 * far(f.lo, f.hi))); return s.k === 'line' ? [{ k: 'line', a: s.a.slice(0, 2), b: s.b.slice(0, 2) }] : [{ k: 'poly', pts: pts.map((p) => p.slice(0, 2)) }]; });
}

// ------------------------------------------------------------------ every line once
const lineOf = (q) => { let [a, b] = [q.a, q.b]; if (b[0] < a[0] - 1e-7 || (Math.abs(b[0] - a[0]) <= 1e-7 && b[1] < a[1])) [a, b] = [b, a]; const L = far(a, b), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; return { d, a, L, off: d[0] * a[1] - d[1] * a[0] }; };
/** lines on the same straight line as spans of it, arcs of the same circle as spans of it */
function groups(list, near) {
  const lines = [], arcs = [], polys = [];
  for (const q of list) {
    if (q.k === 'line') {
      const l = lineOf(q), at = (g, p) => (p[0] - g.a[0]) * g.d[0] + (p[1] - g.a[1]) * g.d[1], beside = (g, p) => Math.abs((p[0] - g.a[0]) * g.d[1] - (p[1] - g.a[1]) * g.d[0]);
      let g = lines.find((x) => Math.abs(x.d[0] * l.d[0] + x.d[1] * l.d[1]) > 0.9999 && beside(x, q.a) < near && beside(x, q.b) < near);
      if (!g) lines.push(g = { d: l.d, a: l.a, spans: [[], []] });
      const s = [at(g, q.a), at(g, q.b)].sort((x, y) => x - y);
      g.spans[q.hidden ? 1 : 0].push(s);
    } else if (q.k === 'arc') {
      let g = arcs.find((x) => far(x.c, q.c) < near && Math.abs(x.r - q.r) < near);
      if (!g) arcs.push(g = { c: q.c, r: q.r, spans: [[], []] });
      const s = g.spans[q.hidden ? 1 : 0];
      if (q.a1 > TAU + 1e-9) s.push([q.a0, TAU], [0, q.a1 - TAU]); else s.push([q.a0, q.a1]);
    } else polys.push(q);
  }
  return { lines, arcs, polys };
}
function drawn({ lines, arcs, polys }, near) {
  const out = [];
  for (const g of lines) [0, 1].forEach((h) => { for (const [a, b] of g.spans[h]) if (b - a > near) out.push({ k: 'line', a: [g.a[0] + a * g.d[0], g.a[1] + a * g.d[1]], b: [g.a[0] + b * g.d[0], g.a[1] + b * g.d[1]], hidden: !!h }); });
  for (const g of arcs) [0, 1].forEach((h) => {
    const s = g.spans[h];
    // (over the place where the angles begin again)
    if (s.length > 1 && s[0][0] < 1e-6 && s[s.length - 1][1] > TAU - 1e-6) { const [first, last] = [s.shift(), s.pop()]; s.push([last[0], first[1] + TAU]); }
    for (const [a, b] of s) if ((b - a) * g.r > near) out.push({ k: 'arc', c: g.c, r: g.r, a0: a, a1: b, hidden: !!h });
  });
  return [...out, ...polys];
}
/** each line once: what is seen lies over what is hidden */
function once(list, size) {
  const near = Math.max(3e-4, 1e-4 * size), g = groups(list, near);
  for (const q of g.lines) { q.spans[0] = joined(q.spans[0], near); q.spans[1] = without(joined(q.spans[1], near), q.spans[0], near); }
  for (const q of g.arcs) { q.spans[0] = joined(q.spans[0], near / q.r); q.spans[1] = without(joined(q.spans[1], near / q.r), q.spans[0], 2 * near / q.r); }
  const kept = [];
  for (const q of [...g.polys].sort((a, b) => Number(!!a.hidden) - Number(!!b.hidden))) if (!kept.some((r) => q.pts.every((p) => r.pts.some((a, i) => i && toPiece(p, r.pts[i - 1], a) < 2 * near)))) kept.push(q);
  g.polys = kept;
  return drawn(g, near);
}
const toPiece = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]); };
/** lines without what lies on the others */
function lessThan(list, others) {
  const near = 3e-4, g = groups([...others.map((q) => ({ ...q, hidden: false })), ...list.map((q) => ({ ...q, hidden: true }))], near);
  for (const q of g.lines) { q.spans[1] = without(joined(q.spans[1], near), joined(q.spans[0], near), near); q.spans[0] = []; }
  for (const q of g.arcs) { q.spans[1] = without(joined(q.spans[1], near / q.r), joined(q.spans[0], near / q.r), near / q.r); q.spans[0] = []; }
  g.polys = g.polys.filter((q) => q.hidden);
  return drawn(g, near).map((q) => ({ ...q, hidden: false }));
}

/** lines at 45 degrees through the metal that was cut, gap apart: [[a, b]] in the view's own lengths. pieces: viewOf()'s */
export function hatch(pieces, gap) {
  const out = [], turn = (p) => [(p[0] + p[1]) * S, (p[1] - p[0]) * S], back = (p) => [(p[0] - p[1]) * S, (p[0] + p[1]) * S], all = pieces.map((s) => s.map(turn));
  let [lo, hi] = [Infinity, -Infinity];
  for (const s of all) for (const p of s) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
  for (let y = lo + 0.37 * gap; y < hi && out.length < 4000; y += gap) {
    const x = all.filter(([a, b]) => (a[1] > y) !== (b[1] > y)).map(([a, b]) => a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])).sort((a, b) => a - b);
    for (let i = 1; i < x.length; i += 2) if (x[i] - x[i - 1] > 0.02 * gap) out.push([back([x[i - 1], y]), back([x[i], y])]);
  }
  return out;
}
