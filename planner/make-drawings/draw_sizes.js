// draw_sizes.js - which sizes a part's drawing gets, few and each once: overall, holes with all that is on them, pockets, slots, steps, radii and chamfers, and where they
// lie from the part's own zero. Along each axis every flat wall and every middle is a knot, and a size ties two of them together: one that ties nothing new is not
// given. What each size is and in which view it stands is decided here; where on the paper: draw_layout.js. No page here. Lengths are inches, as in draw_views.js.
import { setupFrame } from '../part_geom.js';
import { findHoles, heightsAt } from '../holes/part_holes.js';
import { VIEWS, dot, dirOf, faceOf, on2 } from './draw_views.js';

const SAME = 3e-4, LINEAR = 5, TABLE = 8;          // so many places along an axis are given as lines, with more they stand in a row; from so many holes on there is a table
const AXES = 'XYZ', FIRST = ['+Z', '-Y', '+X', '-X', '+Y', '-Z'], VIEW = Object.fromEntries(Object.entries(VIEWS).filter(([, v]) => v.face).map(([k, v]) => [v.face, k]));
const near = (a, b, e = SAME) => Math.abs(a - b) < e, axisOf = (d) => d.findIndex((v) => Math.abs(v) > 0.999), across = (a) => [0, 1, 2].filter((i) => i !== a);

// ------------------------------------------------------------------ numbers as they stand on a drawing
const inch = (v) => { if (Math.abs(v) < 2e-5) return '0';  const a = Math.abs(v) + 1e-9, d = Math.abs(a * 1e3 - Math.round(a * 1e3)) < 0.04 ? 3 : 4; return `${v < -5e-5 ? '−' : ''}${a.toFixed(d).replace(/^0\./, '.')}`; };
const metric = (v) => { if (Math.abs(v) < 2e-5) return '0';  const a = Math.abs(v * 25.4) + 1e-9, d = Math.abs(a * 100 - Math.round(a * 100)) < 0.06 ? 2 : 3; return `${v < -2e-5 ? '−' : ''}${+a.toFixed(d)}`; };
/** a length in inches as the drawing says it; units: 'inch' (.250), 'mm' (6.35) or 'both' (.250 [6.35]) */
export const lengthWords = (v, units) => (units === 'mm' ? metric(v) : units === 'both' ? `${inch(v)} [${metric(v)}]` : inch(v));
const angleWords = (v) => `${+v.toFixed(1)}°`;

const COARSE = { '#0': 0, '#2': 56, '#4': 40, '#5': 40, '#6': 32, '#8': 32, '#10': 24, '#12': 24, '1/4': 20, '5/16': 18, '3/8': 16, '7/16': 14, '1/2': 13, '9/16': 12, '5/8': 11, '3/4': 10, '7/8': 9, 1: 8 };
const FINE = { '#0': 80, '#2': 64, '#4': 48, '#5': 44, '#6': 40, '#8': 36, '#10': 32, '#12': 28, '1/4': 28, '5/16': 24, '3/8': 24, '7/16': 20, '1/2': 20, '9/16': 18, '5/8': 18, '3/4': 16, '7/8': 14, 1: 12 };
/** a thread as a drawing calls it: 1/4-20 UNC, M6 x 1 */
export function threadWords(name, kind) {
  const m = /^(.+)-(\d+)$/.exec(String(name).trim());
  if (kind !== 'un' || !m) return String(name).replace(/^(M[\d.]+)x/i, '$1 × ');
  return `${name} ${COARSE[m[1]] === Number(m[2]) ? 'UNC' : FINE[m[1]] === Number(m[2]) ? 'UNF' : 'UN'}`;
}

// ------------------------------------------------------------------ the part's own places
const skins = new WeakMap();
/** the part's skin as it is seen with this side towards one: [across, up, nearer] in a row */
function skinFrom(solid, face) {
  if (!skins.has(solid)) skins.set(solid, new Map());
  const kept = skins.get(solid);
  if (!kept.has(face)) { const v = VIEWS[VIEW[face]], out = new Float64Array(solid.tri.length); for (let i = 0; i < out.length; i += 3) { const p = [solid.tri[i], solid.tri[i + 1], solid.tri[i + 2]]; out[i] = dot(v.u, p); out[i + 1] = dot(v.v, p); out[i + 2] = dot(v.w, p); } kept.set(face, out); }
  return kept.get(face);
}
/** nothing of the part lies between this place and who looks at that side */
function openTo(solid, p, face) { const v = VIEWS[VIEW[face]], h = dot(v.w, p); return !heightsAt(skinFrom(solid, face), ...on2(v, p)).some((z) => z > h + 1e-4); }
/** is this place in the metal? */
export function inMetal(solid, p) { return heightsAt(skinFrom(solid, '+Z'), p[0], p[1]).filter((z, i, all) => z > p[2] && all.findIndex((q) => Math.abs(q - z) < 1e-6) === i).length % 2 === 1; }
/** the largest angle round an axis with none of these points in it, in degrees */
function gapRound(pts, c, a) {
  const e = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], u = [a[1] * e[2] - a[2] * e[1], a[2] * e[0] - a[0] * e[2], a[0] * e[1] - a[1] * e[0]], v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
  const t = pts.map((p) => { const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return Math.atan2(dot(d, v), dot(d, u)); }).sort((x, y) => x - y);
  return Math.max(t[0] + 2 * Math.PI - t[t.length - 1], ...t.slice(1).map((x, i) => x - t[i])) * 180 / Math.PI;
}
/** which faces meet: index -> Map(index -> {smooth}) */
function neighbours(solid) {
  const out = solid.faces.map(() => new Map());
  for (const e of solid.edges) if (e.faces.length === 2) { const [a, b] = e.faces; for (const [p, q] of [[a, b], [b, a]]) out[p].set(q, { smooth: e.smooth, straight: e.k === 'line' || (out[p].get(q) || {}).straight, edge: e }); }
  return out;
}

/**
 * Every round hole of the part once: [{face: the side it is made from, at: [x, y, z] of its middle where it begins, axis: 0..2 or -1 when it lies at an angle, r, thru: null | 'all' | 'wall', depth: to where it has its full size, levels: [{type, r, r2, top, bottom, thread, ream}]
 *  (heights along face), faces: [numbers of its faces], tilt: [direction] of one at an angle}]
 */
/** the cone that a drill's point leaves at the bottom of a wider hole: 118, 135 or 140 degrees, as wide as the hole over it. Nobody makes that on purpose, and it is no countersink */
const pointed = (levels, l) => { const over = levels[levels.indexOf(l) - 1], full = 2 * Math.atan((l.r - l.r2) / (l.top - l.bottom)) * 180 / Math.PI; return !!over && over.type === 'cyl' && near(over.r, l.r) && [118, 135, 140].some((q) => near(full, q, 1)); };
export function holesOf(solid) {
  const { res, faces } = solid, all = [], used = new Set(), out = [];
  FIRST.forEach((face, order) => {
    const setup = { name: '', face, origin: 'model' }, { rows } = setupFrame(setup, res.bounds), back = (p) => [0, 1, 2].map((i) => rows[0][i] * p[0] + rows[1][i] * p[1] + rows[2][i] * p[2]);
    for (const h of findHoles(res, setup).holes) all.push({ h, face, order, back, sure: h.levels.some((l) => l.thread || l.ream) ? 1 : 0 });
  });
  all.sort((p, q) => q.sure - p.sure || q.h.levels.length - p.h.levels.length || p.order - q.order);
  for (const { h, face, order, back } of all) {
    // (what is left of a hole that was seen from its other side already is a counterbore: it ends where the hole begins that has been said, and does not go through)
    const levels = h.levels.filter((l) => !l.faces.some((i) => used.has(i)));
    if (!levels.some((l) => l.type === 'cyl')) continue;
    for (const l of levels) for (const i of l.faces) used.add(i);
    const rounds = levels.filter((l) => l.type === 'cyl'), last = rounds[rounds.length - 1], whole = levels.length === h.levels.length || levels.includes(h.levels[h.levels.length - 1]);
    out.push({ face, order, axis: axisOf(dirOf(face)), at: back([h.x, h.y, levels[0].top]), r: last.r, levels, top: levels[0].top, depth: levels[0].top - last.bottom, thru: whole && h.end === 'open' ? (h.gap === Infinity ? 'all' : 'wall') : null, faces: levels.flatMap((l) => l.faces) });
  }
  // one hole through two walls that stand apart is one hole
  const line = (h) => across(h.axis).map((a) => h.at[a]);
  for (const h of [...out]) {
    if (!h.thru || !out.includes(h)) continue;
    for (const q of out.filter((g) => g !== h && g.thru && g.axis === h.axis && near(g.r, h.r) && line(g).every((v, i) => near(v, line(h)[i])) && g.levels.length === 1 && !g.levels[0].thread && !g.levels[0].ream)) { h.thru = 'all'; h.faces.push(...q.faces); out.splice(out.indexOf(q), 1); }
  }
  // ... but a bigger one in the one wall and a smaller, or a threaded one, in the other are two, each through its own wall: which size is in which could not be told otherwise
  for (const h of out) if (h.thru === 'all' && h.axis >= 0 && out.some((g) => g !== h && g.thru && g.axis === h.axis && g.face === h.face && line(g).every((v, i) => near(v, line(h)[i])) && (g.top < h.top - h.depth - SAME || g.top - g.depth > h.top + SAME))) h.apart = true;
  for (const h of out) if (h.apart) { h.thru = 'wall'; delete h.apart; }
  // what is round all the way but was not seen from outside: between two walls, or at an angle
  for (const f of faces) {
    if (used.has(f.index) || !f.axis || !f.hole) continue;
    const c = f.axis.slice(0, 3), d = f.axis.slice(3), a = axisOf(d), same = faces.filter((g) => g.axis && g.hole && !used.has(g.index) && near(g.radius, f.radius) && Math.abs(dot(g.axis.slice(3), d)) > 1 - 1e-6 && Math.hypot(...[0, 1, 2].map((i) => g.axis[i] - c[i] - d[i] * dot(d, [0, 1, 2].map((j) => g.axis[j] - c[j])))) < SAME);
    const pts = same.flatMap((g) => g.pts);
    if (gapRound(pts, c, d) > 60) continue;
    const h = pts.map((p) => dot(d, [0, 1, 2].map((i) => p[i] - c[i]))), ends = [Math.min(...h), Math.max(...h)], put = (t) => c.map((v, i) => v + t * d[i]);
    const of = a >= 0 && out.find((g) => g.axis === a && near(g.r, f.radius) && line(g).every((v, i) => near(v, c[across(a)[i]])));
    for (const g of same) used.add(g.index);
    if (of) { of.faces.push(...same.map((g) => g.index)); continue; }
    if (a >= 0) {
      const face = faceOf(dirOf('+X').map((_v, i) => (i === a ? (a === 1 ? -1 : 1) : 0))), sign = dirOf(face)[a], top = Math.max(...ends.map((t) => sign * put(t)[a]));
      out.push({ face, order: FIRST.indexOf(face), axis: a, at: put(0).map((v, i) => (i === a ? sign * top : v)), r: f.radius, levels: [{ type: 'cyl', r: f.radius, top, bottom: top - (ends[1] - ends[0]), faces: same.map((g) => g.index) }], top, depth: ends[1] - ends[0], thru: null, inside: true, faces: same.map((g) => g.index) });
      continue;
    }
    // at an angle: it begins where its middle comes out of a flat face
    const outs = solid.faces.filter((g) => g.n && Math.abs(dot(g.n, d)) > 0.05).flatMap((g) => { const t = dot(g.n, g.pts[0].map((v, i) => v - c[i])) / dot(g.n, d); return t > ends[0] - 1e-3 && t < ends[1] + 1e-3 && Math.abs(dot(g.n, d)) < 0.9999 && inBox(g, put(t), f.radius) ? [{ t, g, out: dot(g.n, d) > 0 ? 1 : -1 }] : []; });
    const from = outs.sort((p, q) => FIRST.indexOf(faceOf(p.g.n)) - FIRST.indexOf(faceOf(q.g.n)))[0], start = from ? from.t : ends[1], to = from && from.out < 0 ? ends[1] : ends[0], way = d.map((v) => v * Math.sign(to - start || 1)), away = outs.filter((q) => q !== from && q.out !== (from || {}).out);
    const face = (from && faceOf(from.g.n)) || faceOf([0, 1, 2].map((i) => (i === way.map(Math.abs).indexOf(Math.max(...way.map(Math.abs))) ? -Math.sign(way[i]) : 0)));
    out.push({ face, order: FIRST.indexOf(face), axis: -1, tilt: way, at: put(start), r: f.radius, levels: [{ type: 'cyl', r: f.radius, top: 0, bottom: 0, faces: same.map((g) => g.index) }], top: 0, depth: Math.abs((away[0] ? away[0].t : to) - start), thru: away.length ? 'all' : null, faces: same.map((g) => g.index) });
  }
  const pos = (h) => across(axisOf(dirOf(h.face))).map((i) => h.at[i]);
  return out.sort((p, q) => p.order - q.order || q.r - p.r || pos(p)[0] - pos(q)[0] || pos(p)[1] - pos(q)[1]);
}
const inBox = (g, p, e) => [0, 1, 2].every((i) => p[i] > g.lo[i] - e && p[i] < g.hi[i] + e);

/** What a size that must be right may be, for behind its number: ' H7 (22.021/22.000)'. tight: the part's, as mill.py gives it, in its own unit; -> (kinds of sizes, inches) -> text, '' when nothing is said of it */
export function limitsOf(tight, partUnits, units) {
  const k = partUnits === 'mm' ? 1 / 25.4 : 1, by = units === 'mm' ? 25.4 : 1, n = (v) => (v * by).toFixed(units === 'mm' ? 3 : 4), rows = (tight || []).filter((q) => q.what !== 'all');
  return (what, inches) => { const q = rows.filter((c) => what.includes(c.what) && Math.abs(c.size * k - inches) < 3e-4).pop(); return q ? `${/^[A-Za-z]+\d+$/.test(q.said) ? ` ${q.said}` : ''} (${n((q.size + q.hi) * k)}/${n((q.size + q.lo) * k)})` : ''; };
}
/** what a hole is, as lines of a note. say: a length in words; within: limitsOf() */
export function holeWords(h, say, within = () => '') {
  const rounds = h.levels.filter((l) => l.type === 'cyl'), main = rounds[rounds.length - 1], thread = h.levels.find((l) => l.thread), ream = main.ream, dia = (r) => `⌀${say(2 * r)}${thread && thread.r === r ? '' : within(['hole', 'pocket'], 2 * r)}`;
  const deep = h.thru === 'all' ? ' THRU' : h.thru === 'wall' ? ' THRU ONE WALL' : ` ↧${say(h.depth)}`, out = [];
  if (thread && thread === main) {
    const t = thread.thread;
    out.push(`${dia(main.r)}${deep}`, `${threadWords(t.name, t.kind)}${t.depth == null || (h.thru === 'all' && t.depth >= h.depth - SAME) ? ' THRU' : ` ↧${say(t.depth)}`}`);
  } else if (ream && ream.floor !== null && h.top - ream.floor < h.depth - SAME) out.push(`${dia(main.r)} REAM ↧${say(h.top - ream.floor)}`, h.thru === 'all' ? 'DRILLED THRU' : `DRILLED ↧${say(h.depth)}`);            // (it has its full size to there, and the drill goes on)
  else out.push(`${dia(main.r)}${ream ? ' REAM' : ''}${deep}${h.tilt ? `, ${angleWords(tiltOf(h))} TO THE FACE` : ''}${h.inside ? ' INSIDE' : ''}`);
  for (const l of h.levels) {
    if (l === main) continue;
    // (the thread ends before the hole does that it is cut in: both depths are said)
    if (l.type === 'cyl') out.push(l.thread ? `${threadWords(l.thread.name, l.thread.kind)}${l.thread.depth != null && l.thread.depth < h.top - l.bottom - SAME ? ` ↧${say(l.thread.depth)}` : ''}, ⌀${say(2 * l.r)} ↧${say(h.top - l.bottom)}` : `⌴${dia(l.r)} ↧${say(h.top - l.bottom)}`);
    else if (l.r2 > 0 && !pointed(h.levels, l)) out.push(`⌵${dia(l.r)} × ${angleWords(2 * Math.atan((l.r - l.r2) / (l.top - l.bottom)) * 180 / Math.PI)}`);
  }
  for (const g of h.grooves || []) { const a = g.axis, down = Math.abs(g.at[a] - h.at[a]); out.push(`GROOVE ⌀${say(g.dia)} × ${say(g.wide)} WIDE, ${say(down)} DOWN`); }
  return out;
}
/** the angle between a hole and the face it goes into */
const tiltOf = (h) => 90 - Math.acos(Math.min(1, Math.abs(dot(h.tilt, dirOf(h.face))))) * 180 / Math.PI;

// ------------------------------------------------------------------ a cut across the part
/** the lines round the metal at this height of an axis: [{pieces: [{face, a, b}], pts, area, box}]; points are those of the two other axes */
function slice(solid, axis, h) {
  const { tri, faces } = solid, [i, j] = across(axis), H = h + 1.3e-7, segs = [], at = new Map(), key = (p) => `${Math.round(p[0] * 5e4)} ${Math.round(p[1] * 5e4)}`;
  for (const f of faces) {
    if (f.lo[axis] > H || f.hi[axis] < H) continue;
    for (let t = 9 * f.t0; t < 9 * (f.t0 + f.t); t += 9) {
      const cut = [];
      for (let e = 0; e < 3; e++) { const p = t + 3 * e, q = t + 3 * ((e + 1) % 3), [z, y] = [tri[p + axis] - H, tri[q + axis] - H]; if (z * y < 0) { const s = z / (z - y); cut.push([tri[p + i] + s * (tri[q + i] - tri[p + i]), tri[p + j] + s * (tri[q + j] - tri[p + j])]); } }
      if (cut.length === 2 && key(cut[0]) !== key(cut[1])) segs.push({ f: f.index, a: cut[0], b: cut[1] });
    }
  }
  segs.forEach((s) => { for (const p of [s.a, s.b]) { const k = key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(s); } });
  // (rounding can put one place into two cells: the nearest open end is taken then)
  const left = new Set(segs), loops = [], next = (p) => (at.get(key(p)) || []).find((s) => left.has(s)) || [...left].find((s) => Math.hypot(s.a[0] - p[0], s.a[1] - p[1]) < 6e-5 || Math.hypot(s.b[0] - p[0], s.b[1] - p[1]) < 6e-5);
  while (left.size) {
    const first = left.values().next().value, pts = [first.a], own = [];
    let p = first.a;
    for (let s = first; s; s = next(p)) { left.delete(s); const b = Math.hypot(s.a[0] - p[0], s.a[1] - p[1]) < 6e-5 ? s.b : s.a, last = own[own.length - 1]; if (last && last.face === s.f) last.b = b; else own.push({ face: s.f, a: p, b }); p = b; pts.push(b); }
    if (own.length > 1 && own[0].face === own[own.length - 1].face) own[0].a = own.pop().a;
    let area = 0;
    for (let k = 1; k < pts.length; k++) area += (pts[k - 1][0] * pts[k][1] - pts[k][0] * pts[k - 1][1]) / 2;
    if (Math.abs(area) > 1e-7 && Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) < 1e-4) loops.push({ pieces: own, pts, area: Math.abs(area), box: [0, 1].flatMap((a) => [Math.min(...pts.map((q) => q[a])), Math.max(...pts.map((q) => q[a]))]) });
  }
  return loops;
}
const within = (loop, [x, y]) => { let n = false; const p = loop.pts; for (let i = 1; i < p.length; i++) if ((p[i - 1][1] > y) !== (p[i][1] > y) && x < p[i - 1][0] + (y - p[i - 1][1]) / (p[i][1] - p[i - 1][1]) * (p[i][0] - p[i - 1][0])) n = !n; return n; };

/** a place just inside of a line that goes round */
function insideOf(loop) {
  let best = null;
  for (let i = 1; i < loop.pts.length; i++) { const [a, b] = [loop.pts[i - 1], loop.pts[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!best || l > best.l) best = { a, b, l }; }
  const { a, b, l } = best, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n = [(b[1] - a[1]) / l * 1e-3, (a[0] - b[0]) / l * 1e-3], p = [m[0] + n[0], m[1] + n[1]];
  return within(loop, p) ? p : [m[0] - n[0], m[1] - n[1]];
}

/** the box round a line, where it is round as far as the round goes and not only as far as its triangles, which lie a little inside of it: a slot of 10 mm is not 9.995 */
function exactBox(solid, loop, i, j) {
  const box = [...loop.box];
  for (const f of new Set(loop.pieces.map((p) => solid.faces[p.face]))) if (f.axis && f.radius) [f.axis[i], f.axis[j]].forEach((m, a) => [-1, 1].forEach((way, k) => { const at = m + way * f.radius, off = way * (at - box[2 * a + k]); if (off > 0 && off < Math.min(0.004, 0.05 * f.radius)) box[2 * a + k] = at; }));
  return box;
}
/** what the line round a pocket is: {kind: 'rect' | 'slot' | 'round' | 'other', c: its middle, w, l, r: of its corners, angle, box, walls: Set(faces)}. A slot's w is its width, l over all; a rect's w lies along the first axis when it is not turned */
function formOf(solid, loop, axis) {
  const [i, j] = across(axis), flat = [], round = [], walls = new Set(loop.pieces.map((p) => p.face)), box = exactBox(solid, loop, i, j), c = [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2], other = { kind: 'other', c, w: box[1] - box[0], l: box[3] - box[2], box, walls, r: 0, angle: 0, area: loop.area };
  for (const p of loop.pieces) {
    const f = solid.faces[p.face];
    if (f.n && Math.abs(f.n[axis]) < 1e-6) { const n = [f.n[i], f.n[j]], d = n[0] * f.pts[0][i] + n[1] * f.pts[0][j]; if (!flat.some((q) => near(q.d, d) && q.n[0] * n[0] + q.n[1] * n[1] > 0.99999)) flat.push({ n, d }); } else if (f.axis && Math.abs(f.axis[3 + axis]) > 1 - 1e-6) { const m = [f.axis[i], f.axis[j]]; if (!round.some((q) => near(q.r, f.radius) && Math.hypot(q.c[0] - m[0], q.c[1] - m[1]) < SAME)) round.push({ c: m, r: f.radius, hole: f.hole }); } else return other;
  }
  if (round.some((q) => !q.hole) || (round.length && round.some((q) => !near(q.r, round[0].r)))) return { ...other, r: 0, radii: round };
  const r = round.length ? round[0].r : 0;
  if (!flat.length && round.length === 1) return { ...other, kind: 'round', c: round[0].c, r, w: 2 * r, l: 2 * r };
  const pairs = flat.flatMap((p, k) => flat.slice(k + 1).filter((q) => p.n[0] * q.n[0] + p.n[1] * q.n[1] < -0.99999).map((q) => ({ p, q, w: Math.abs(p.d + q.d) })));
  const lean = (n) => { let a = Math.atan2(n[1], n[0]) * 180 / Math.PI; a = ((a % 180) + 180) % 180; return near(a, 180, 1e-3) ? 0 : a; };
  if (flat.length === 2 && pairs.length === 1 && round.length === 2 && near(pairs[0].w, 2 * r)) {
    const [a, b] = round.map((q) => q.c), long = Math.hypot(a[0] - b[0], a[1] - b[1]);
    return { kind: 'slot', c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], w: 2 * r, l: long + 2 * r, r, angle: lean([b[0] - a[0], b[1] - a[1]]), box, walls };
  }
  if (flat.length === 4 && pairs.length === 2 && Math.abs(pairs[0].p.n[0] * pairs[1].p.n[0] + pairs[0].p.n[1] * pairs[1].p.n[1]) < 1e-5 && (round.length === 4 || !round.length)) {
    const [u, v] = Math.abs(pairs[0].p.n[0]) > Math.abs(pairs[1].p.n[0]) ? pairs : [pairs[1], pairs[0]], mid = (q) => (q.p.d - q.q.d) / 2, angle = lean(u.p.n);
    return { kind: 'rect', c: [mid(u) * u.p.n[0] + mid(v) * v.p.n[0], mid(u) * u.p.n[1] + mid(v) * v.p.n[1]], w: u.w, l: v.w, r, angle, box, walls };
  }
  return { ...other, r, radii: round };
}

/** The pockets, slots and openings with walls all round them: formOf()'s and {face, floor: its height along that, top, depth, thru, fillet: the radius at its floor, at: [x, y, z]} */
export function pocketsOf(solid, holes, near2) {
  const { faces } = solid, taken = new Set(holes.flatMap((h) => h.faces)), out = [], point = (axis, c, h) => { const p = [0, 0, 0], [i, j] = across(axis); p[i] = c[0]; p[j] = c[1]; p[axis] = h; return p; };
  const add = (q) => { for (const w of q.walls) taken.add(w); out.push(q); };
  for (const face of FIRST) {
    const d = dirOf(face), axis = axisOf(d), sign = d[axis], [i, j] = across(axis);
    for (const f of faces.filter((q) => q.n && dot(q.n, d) > 1 - 1e-9).sort((p, q) => sign * (p.lo[axis] - q.lo[axis]))) {
      const z = f.lo[axis];
      if (near(z, sign > 0 ? solid.box.max[axis] : solid.box.min[axis])) continue;
      // (a radius where the walls meet the floor: the walls are looked at above it)
      const round = [...near2[f.index]].filter(([k, e]) => e.smooth && !faces[k].n).map(([k]) => faces[k]).filter((g) => sign * ((sign > 0 ? g.hi : g.lo)[axis] - z) > SAME), fillet = round.length ? Math.max(...round.map((g) => g.hi[axis] - g.lo[axis])) : 0;
      const loops = slice(solid, axis, z + sign * (fillet + 0.0015)), big = (() => { let best = -1, c = null; for (let t = f.t0; t < f.t0 + f.t; t++) { const p = [0, 3, 6].map((k) => [solid.tri[9 * t + k + i], solid.tri[9 * t + k + j]]), a = Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])); if (a > best) { best = a; c = [0, 1].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3); } } return c; })();
      const round2 = loops.filter((l) => within(l, big)).sort((a, b) => a.area - b.area);
      if (!round2.length || round2.length % 2) continue;             // open at a side: a step; or metal
      const form = formOf(solid, round2[0], axis), walls = [...form.walls];
      if (walls.some((w) => taken.has(w)) || walls.every((w) => faces[w].type === 'CONE')) continue;          // (a hole that gets narrower is said as a cone)
      const top = rimsOf(faces, near2, walls, d, axis, sign);
      add({ ...form, face, axis, floor: sign * z, top, depth: top - sign * z, thru: false, fillet, fillets: round.map((g) => g.index), at: point(axis, form.c, sign * top), bottom: f.index });
    }
  }
  for (const [axis, face] of [[2, '+Z'], [1, '-Y'], [0, '+X']]) {
    const sign = dirOf(face)[axis], hs = [...new Set(faces.flatMap((f) => [f.lo[axis], f.hi[axis]]).map((v) => Math.round(v * 1e4) / 1e4))].sort((a, b) => a - b);
    for (let k = 1; k < hs.length; k++) {
      if (hs[k] - hs[k - 1] < 0.004) continue;
      const loops = slice(solid, axis, (hs[k] + hs[k - 1]) / 2).filter((l) => l.box[1] - l.box[0] > 0.004 && l.box[3] - l.box[2] > 0.004);
      for (const l of loops) {
        if (l.pieces.some((p) => taken.has(p.face)) || loops.filter((q) => within(q, insideOf(l))).length % 2) continue;             // (what an even number of lines lies round is air)
        const form = formOf(solid, l, axis), walls = [...form.walls].map((w) => faces[w]);
        if (walls.some((w) => (w.n ? Math.abs(w.n[axis]) : w.axis ? 1 - Math.abs(w.axis[3 + axis]) : 1) > 1e-6)) continue;
        const [lo, hi] = [Math.min(...walls.map((w) => w.lo[axis])), Math.max(...walls.map((w) => w.hi[axis]))], numbers = walls.map((w) => w.index);
        // a groove with a round bottom has no flat floor, and still it ends: its walls go over into that round. Seen from the side it is open to
        // (round about, such a bottom may be meshed otherwise than its wall, so that no line belongs to both: then it is the ring that begins where the wall ends)
        const ring = (s) => faces.filter((q) => q.type === 'TORUS' && near(s > 0 ? q.hi[axis] : -q.lo[axis], s > 0 ? lo : -hi) && walls.some((w) => across(axis).every((a) => near(w.lo[a], q.lo[a]) && near(w.hi[a], q.hi[a])))).map((q) => q.index);
        const under = (s) => [...ring(s).map((q) => [q, { smooth: true }]), ...numbers.flatMap((w) => [...near2[w]])].filter(([q, e]) => e.smooth && !faces[q].n && !form.walls.has(q)).map(([q]) => (s > 0 ? faces[q].lo[axis] : -faces[q].hi[axis])).filter((v) => v < (s > 0 ? lo : -hi) - SAME);
        const s = [sign, -sign].find((q) => under(q).length), mid3 = point(axis, form.c, (lo + hi) / 2);
        // (it goes right through, and the round is the edge of its mouth: no floor)
        const mouth = s && [1, -1].every((q) => openTo(solid, mid3, faceOf([0, 1, 2].map((a) => (a === axis ? q : 0))))) && Math.min(...under(s)) < (s > 0 ? solid.box.min[axis] : -solid.box.max[axis]) + SAME;
        if (mouth) {
          const round = numbers.flatMap((w) => [...near2[w]]).filter(([q, e]) => e.smooth && !faces[q].n && !form.walls.has(q) && near(s > 0 ? faces[q].hi[axis] : -faces[q].lo[axis], s > 0 ? lo : -hi)).map(([q]) => q), top = rimsOf(faces, near2, numbers, dirOf(face), axis, sign);
          add({ ...form, face, axis, floor: sign > 0 ? lo : -hi, top, depth: hi - lo, thru: true, fillet: 0, fillets: [...new Set(round)], edge: { r: (s > 0 ? lo : -hi) - Math.min(...under(s)), far: s === sign }, at: point(axis, form.c, sign * top), bottom: -1 });
          continue;
        }
        if (s) {
          const from = faceOf(dirOf(face).map((v) => v * s * sign)), floor = Math.min(...under(s)), rim = rimsOf(faces, near2, numbers, dirOf(from), axis, s);
          add({ ...form, face: from, axis, floor, top: rim, depth: rim - floor, thru: false, fillet: (s > 0 ? lo : -hi) - floor, fillets: [], at: point(axis, form.c, s * rim), bottom: -1 });
          continue;
        }
        const top = rimsOf(faces, near2, numbers, dirOf(face), axis, sign);
        add({ ...form, face, axis, floor: sign > 0 ? lo : -hi, top, depth: hi - lo, thru: endOf(solid, near2, walls, axis, sign, sign > 0 ? lo : hi, form.c), fillet: 0, fillets: [], at: point(axis, form.c, sign * top), bottom: -1 });
      }
    }
  }
  return out.map((p) => oneWall(solid, p, out));
}
/** An opening in a wall, with a room behind it: where the wall across from it is whole, or has another opening than this one, it goes through one wall and not through the part. And it is
 *  seen from outside: one in the left wall belongs to the left side. p: pocketsOf()'s, thru: true, all: the others */
function oneWall(solid, p, all) {
  if (p.thru !== true || p.edge) return p;
  const { axis } = p, sign = Math.sign(dirOf(p.face)[axis]), [near1, far1] = sign > 0 ? [solid.box.max[axis], -solid.box.min[axis]] : [-solid.box.min[axis], solid.box.max[axis]], [here, there] = [near(p.top, near1, 2e-3), near(p.floor, -far1, 2e-3)];
  if (here === there) return p;                                                          // (from one side of the part to the other, or a wall somewhere in the middle of it)
  const [i, j] = across(axis), inLine = (q) => q !== p && q.axis === axis && q.thru && q.face === p.face && Math.abs(q.c[0] - p.c[0]) < Math.max(q.box[1] - q.box[0], p.box[1] - p.box[0]) / 2 && Math.abs(q.c[1] - p.c[1]) < Math.max(q.box[3] - q.box[2], p.box[3] - p.box[2]) / 2 && (q.floor > p.top + SAME || q.top < p.floor - SAME);
  const other = all.some((q) => inLine(q) && !(near(q.w, p.w) && near(q.l, p.l) && near(q.c[0], p.c[0]) && near(q.c[1], p.c[1]))), at = [0, 0, 0], way = here ? -sign : sign;
  at[i] = p.c[0] + 1.3e-4; at[j] = p.c[1] + 1.1e-4; at[axis] = sign * (here ? p.floor - 2e-3 : p.top + 2e-3);
  if (!other && openTo(solid, at, faceOf([0, 1, 2].map((a) => (a === axis ? way : 0))))) return p;
  return here ? { ...p, thru: 'wall' } : { ...p, thru: 'wall', face: faceOf(dirOf(p.face).map((v) => -v)), top: -p.floor, floor: -p.top, at: p.at.map((v, a) => (a === axis ? sign * p.floor : v)) };
}
/** What an opening with walls all round leads to: true: right through the part; 'wall': into something that is open there, through one wall only; false: a flat floor is left where its walls end, however much of that is gone */
function endOf(solid, near2, walls, axis, sign, low, c) {
  const out = sign > 0 ? solid.box.min[axis] : solid.box.max[axis], down = [0, 0, 0], p = [0, 0, 0], [i, j] = across(axis);
  if (near(low, out, 2e-3)) return true;
  down[axis] = -sign;
  if (walls.some((w) => [...near2[w.index].keys()].some((k) => { const f = solid.faces[k]; return f.n && f.n[axis] * sign > 1 - 1e-9 && near(f.lo[axis], low, 2e-3); }))) return false;
  const beyond = (q) => { p[i] = q[0]; p[j] = q[1]; p[axis] = low - sign * 2e-3; return openTo(solid, p, faceOf(down)); };
  return beyond([c[0] + 1.3e-4, c[1] + 1.1e-4]) ? true : 'wall';
}
/** how high the surface round these walls lies, the lowest of it: over their chamfer or radius when they have one. Only those that end at a flat face say so, when there are any */
function rimsOf(faces, near2, walls, d, axis, sign) {
  const all = walls.map((w) => rimOf(faces, near2, w, d, axis, sign)), sure = all.filter((q) => q.sure);
  // (a key seat in a shaft: its depth counts from the top of the round, as it is measured, not from where its side walls come out)
  const round = !sure.length && walls.some((w) => [...near2[w].keys()].some((k) => faces[k].axis && !faces[k].hole && !walls.includes(k) && Math.abs(faces[k].axis[3 + axis]) < 1e-6));
  return round ? Math.max(...all.map((q) => q.v)) : Math.min(...(sure.length ? sure : all).map((q) => q.v));
}
function rimOf(faces, near2, w, d, axis, sign) {
  const top = sign > 0 ? faces[w].hi[axis] : -faces[w].lo[axis], level = (k) => { const f = faces[k]; return f.n && dot(f.n, d) > 1 - 1e-9 && sign * f.lo[axis] > top - SAME ? [sign * f.lo[axis]] : []; }, all = [...near2[w].keys()];
  const own = all.flatMap(level);
  if (own.length) return { v: Math.min(...own), sure: true };
  const next = all.filter((k) => (sign > 0 ? faces[k].hi[axis] : -faces[k].lo[axis]) > top + SAME && (sign > 0 ? faces[k].lo[axis] : -faces[k].hi[axis]) > top - SAME).flatMap((k) => [...near2[k].keys()].flatMap(level));
  return next.length ? { v: Math.min(...next), sure: true } : { v: top, sure: false };
}

// ------------------------------------------------------------------ the knots along an axis
class Knots {
  constructor(datum, middle) { this.v = []; this.of = []; this.zero = this.at(datum); this.datum = datum; this.middle = middle; }
  at(v) { let i = this.v.findIndex((q) => near(q, v)); if (i < 0) { i = this.v.push(v) - 1; this.of.push(i); } return i; }
  root(i) { while (this.of[i] !== i) i = this.of[i]; return i; }
  tied(a, b = this.datum) { return this.root(this.at(a)) === this.root(this.at(b)); }
  /** false: they were tied already */
  tie(a, b = this.datum) { const [p, q] = [this.root(this.at(a)), this.root(this.at(b))]; if (p === q) return false; this.of[p] = q; return true; }
}

/**
 * All sizes of a drawing. o: {units: 'inch' | 'mm' | 'both', from: 'zero' | 'corner' | 'middle', angle: 'third' | 'first': from which side it is looked at when either will do}
 * -> {views: [names], datum: [x, y, z], from: [what that is, for each axis], section: null | {view, axis, at, letter}, holes: [holesOf(), with id, tag, words], pockets,
 *     items: [{id, view, kind: 'dist', axis, a, b, oa, ob: [from, to] where these lie along the view's other axis, value, text, ref, sym, also: [[a, b]]: others of the same width}
 *           | {id, view, kind: 'row', axis, at: [{v, o, text}]}: places counted from the zero, each at its own line
 *           | {id, view, kind: 'note', lines, at: [{p: [x, y, z], r}], of: 'hole' | 'pocket' | 'radius' | 'chamfer' | 'round' | 'mark', count}],
 *     tables: [{view, axes: [0, 1], rows: [{tag, x, y, at, words, hole or pocket}]}], circles: [{view, c, r}]: that holes lie on, notes: [text], open: [what has no size, in words]}
 */
export function sizesOf(solid, o = {}) {
  const units = o.units || solid.units, say = (v) => lengthWords(v, units), within = limitsOf(solid.part.tight, solid.units, units), grooves = (solid.part.grooves || []).map((g) => { const k = solid.units === 'mm' ? 1 / 25.4 : 1; return { at: solid.put(g.at), axis: solid.turn(dirOf(g.face)).findIndex((v) => Math.abs(v) > 0.999), bore: g.bore * k, dia: g.dia * k, wide: g.wide * k }; }), { box, faces } = solid, near2 = neighbours(solid), found = holesOf(solid), pockets = pocketsOf(solid, found.filter((h) => !h.inside), near2);
  const holes = found.filter((h) => !h.inside || !pockets.some((p) => h.faces.some((k) => p.walls.has(k))));          // (a ring round something that stands in it is a recess)
  const items = [], notes = [], circles = [], tables = [], claimed = new Set([...holes.flatMap((h) => h.faces), ...pockets.flatMap((p) => [...p.walls, ...p.fillets, p.bottom])]), unsaid = new Set();
  // (the floors in a hole, flat or round it, are said with it)
  // (grooves for circlips: with the bore they are in)
  for (const h of holes) h.grooves = grooves.filter((g) => dirOf(h.face)[g.axis] && g.at.every((v, a) => a === g.axis || near(v, h.at[a], 1e-3)) && h.levels.some((l) => l.type === 'cyl' && near(l.r, g.bore / 2, 1e-3)));
  for (const h of holes) {
    const d = h.tilt || dirOf(h.face), c = h.at, R = Math.max(...h.levels.map((l) => l.r)) + SAME;
    for (const f of faces) if (!claimed.has(f.index) && f.n && Math.abs(dot(f.n, d)) > 1 - 1e-6 && f.hi.every((v, a) => v - f.lo[a] < 2 * R + SAME) && f.pts.every((p) => { const v = p.map((x, a) => x - c[a]), t = dot(v, d); return Math.hypot(...v.map((x, a) => x - t * d[a])) < R; })) claimed.add(f.index);
  }
  const mid = [0, 1, 2].map((a) => (box.min[a] + box.max[a]) / 2);
  // where the sizes begin: the part's own zero when that is a corner, an end or the middle of it
  const from = [0, 1, 2].map((a) => { const want = a === 2 ? 'zero' : o.from || 'zero'; if (want === 'corner') return 'low'; if (want === 'middle') return 'middle'; return near(box.min[a], 0) ? 'low' : near(box.max[a], 0) ? 'high' : a < 2 && near(mid[a], 0) ? 'middle' : a === 2 ? 'high' : 'low'; });
  // (something round with a slit through one side is a hair shorter there: its middle is that of the round, not of the box round it, and its diameter says how big it is)
  const rounds = roundsOf(solid, claimed), bitten = rounds.find((q) => !q.hole && (() => { const ends = across(q.axis).flatMap((a) => [box.min[a] - (q.c[a] - q.r), q.c[a] + q.r - box.max[a]]); return ends.filter((v) => Math.abs(v) < 1e-3).length === 3 && ends.every((v) => v > -1e-3 && v < 0.1 * q.r); })());
  if (bitten) for (const a of across(bitten.axis)) if (from[a] === 'middle') mid[a] = bitten.c[a];
  const datum = from.map((w, a) => (w === 'middle' ? mid[a] : w === 'high' ? box.max[a] : box.min[a])), knots = datum.map((d, a) => new Knots(d, from[a] === 'middle'));
  const ids = new Map(), id = (t) => { const n = (ids.get(t) || 0) + 1; ids.set(t, n); return n > 1 ? `${t}#${n}` : t; }, num = (v) => (Math.abs(v) < 5e-5 ? 0 : v).toFixed(4);
  const other = (view, axis) => { const v = VIEWS[view]; return Math.abs(v.u[axis]) > 0.5 ? axisOf(v.v) : axisOf(v.u); };
  const dist = (view, axis, a, b, oa, ob, more = {}) => { if (b < a) [a, b, oa, ob] = [b, a, ob, oa]; items.push({ id: id(`${view} ${AXES[axis]} ${num(a)} ${num(b)}`), kind: 'dist', view, axis, a, b, oa, ob, value: b - a, text: more.ref ? `(${say(b - a)})` : say(b - a), ...more }); };
  const note = (view, of, lines, at, more = {}) => { items.push({ id: id(`${view} ${of} ${lines[0]}`), kind: 'note', view, of, lines, at, count: at.length, ...more }); };
  const places = [];                     // {view, axis, v, o}: that still have to be located
  const place = (view, axis, v, oo, more = {}) => places.push({ view, axis, v, o: Array.isArray(oo) ? oo : [oo, oo], ...more });
  const viewed = (axis, other3) => { const p = [0, 0, 0]; p[axis] = 1; return p.map((v, i) => (v ? v : other3[i])); };

  // ---- over all. What is round has a diameter instead
  const full = rounds.filter((q) => q.full && !q.hole), end = (a, high) => faces.some((f) => f.n && Math.abs(f.n[a]) > 0.999999 && near(f.lo[a], high ? box.max[a] : box.min[a]));
  const outside = full.find((q) => across(q.axis).every((a) => near(q.c[a] - q.r, box.min[a], 1e-3) && near(q.c[a] + q.r, box.max[a], 1e-3))) || bitten;
  const reached = (a, high) => rounds.find((q) => !q.hole && (q.full || !q.corner) && a !== q.axis && near(high ? q.c[a] + q.r : q.c[a] - q.r, high ? box.max[a] : box.min[a], 1e-3));
  for (const a of [0, 1, 2]) {
    const k = knots[a], view = a === 2 ? 'front' : 'top', b = other(view, a);
    if (outside && outside.axis !== a) { k.tie(box.min[a], box.max[a]); if (k.middle || near(outside.c[a], k.datum)) k.tie(box.min[a]); else { k.tie(outside.c[a], box.min[a]); } continue; }
    const ref = (!end(a, 0) && !!reached(a, 0)) || (!end(a, 1) && !!reached(a, 1)), edge = [box.min[b], box.max[b]];
    dist(view, a, box.min[a], box.max[a], edge, edge, { all: true, ...(ref ? { ref } : {}) });
    if (ref) { if (end(a, 0) && k.middle) k.tie(box.min[a]); } else { k.tie(box.min[a], box.max[a]); if (k.middle) k.tie(box.min[a]); }
  }
  // ---- a gear's teeth are no fifty smooth outlines: what they are stands in the notes, with the sizes to measure (size_to_check() in mill.py)
  if (solid.part.teeth) {
    const k = solid.units === 'mm' ? 1 / 25.4 : 1, t = solid.part.teeth, [lo, hi] = (t.r || t.y).map((v) => v * k), c = solid.put([0, 0, 0]), up = solid.turn([0, 0, 1]), y = solid.turn([0, 1, 0]);
    for (const f of faces) {
      if (f.n && Math.abs(dot(f.n, up)) > 1e-3) continue;
      if (f.pts.every((p) => { const v = p.map((q, a) => q - c[a]), h = dot(v, up), at = t.r ? Math.hypot(...v.map((q, a) => q - h * up[a])) : dot(v, y); return at > lo - 1e-3 && at < hi + 1e-3; })) claimed.add(f.index);
    }
  }
  const tieAll = (a, p, q) => { const k = knots[a], was = !k.tie(p, q); if (k.middle && near((p + q) / 2, k.datum)) k.tie(p); return !was; };

  // ---- pockets and slots: a few are given with lines, many with a note each
  const closed = pockets.filter((p) => p.kind !== 'round'), alike = (p) => [p.face, p.kind, p.thru, p.edge ? `${p.edge.far} ${p.edge.r.toFixed(3)}` : '', ...[p.w, p.l, p.r, p.depth, p.angle, p.fillet].map((v) => v.toFixed(3))].join(' '), kinds = new Map();
  // (those of no plain form are the same when their radii and the room in them are, whichever way they are turned)
  const smooth = (p) => { const own = p.kind === 'other' && !p.r ? [...p.walls].map((w) => faces[w]) : []; return own.length > 0 && own.every((f) => !f.n) && (own.length > 7 || own.some((f) => !f.axis)); };       // (curved all round: its size over all is said, so it is the same only when that is)
  const turnedAlike = (p) => (p.radii && p.radii.length ? [p.face, 'other', p.thru, p.depth.toFixed(3), p.fillet.toFixed(3), closed.findIndex((q) => q.kind === 'other' && Math.abs(q.area - p.area) < 0.005 * p.area), ...(smooth(p) ? [p.w.toFixed(3), p.l.toFixed(3)] : []), ...p.radii.map((q) => q.r.toFixed(3)).sort()].join(' ') : `${alike(p)} ${num(p.c[0])} ${num(p.c[1])}`);
  for (const p of closed) { const key = p.kind === 'other' ? turnedAlike(p) : alike(p); if (!kinds.has(key)) kinds.set(key, []); kinds.get(key).push(p); }
  const wordy = closed.length > 2, groups = new Map(), byView = new Map(), axesIn = (view) => { const v = VIEWS[view]; return [axisOf(v.u), axisOf(v.v)]; };
  for (const h of holes) { h.words = holeWords(h, say, within); h.view = VIEW[h.face]; const key = `${h.view} ${h.words.join('|')}${h.tilt ? h.tilt.map((v) => v.toFixed(3)) : ''}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(h); }
  for (const list of groups.values()) { const v = list[0].view; if (!byView.has(v)) byView.set(v, []); byView.get(v).push({ list, circle: circleOf(list, axesIn(v), [...rounds, ...holes.map((h) => ({ c: h.at, axis: h.axis }))]) }); }
  // with many places in a view they go into a table, by letters
  const tabled = (view) => { const [i, j] = axesIn(view), all = [...(byView.get(view) || []).filter((q) => !q.circle).flatMap((q) => q.list), ...(wordy ? closed.filter((p) => VIEW[p.face] === view && p.kind !== 'other') : [])], spots = (a) => new Set(all.map((h) => h.at[a].toFixed(3))).size; return all.length > TABLE || spots(i) + spots(j) > TABLE + 2; };
  const lists = new Map(), inTable = (view, tag, at, words, more) => { const [i, j] = axesIn(view); if (!lists.has(view)) lists.set(view, []); lists.get(view).push({ tag, x: at[i] - datum[i], y: at[j] - datum[j], at, words, ...more }); knots[i].tie(at[i]); knots[j].tie(at[j]); };
  let pocketNo = 0;
  for (const list of kinds.values()) {
    const p = list[0], view = VIEW[p.face], [i, j] = across(p.axis), deep = p.thru === 'wall' ? 'THRU ONE WALL' : p.thru ? 'THRU' : `↧${say(p.depth)}`, turned = p.angle > 0.01 && !(p.kind === 'slot' && near(p.angle, 90, 0.01)), many = list.length > 1 ? `${list.length}× ` : '', lines = [];
    const corner = (q) => { const [x, y] = q.c, s = q.kind === 'slot' ? q.angle * Math.PI / 180 : 0, half = (q.l - q.w) / 2; return q.kind === 'slot' ? on3(q, [x + half * Math.cos(s), y + half * Math.sin(s)], q.w / 2) : q.kind === 'rect' && !turned ? on3(q, [x + q.w / 2 - q.r, y + q.l / 2 - q.r], q.r) : on3(q, edgeOf(q), 0); };
    const at = list.map((q) => ({ ...corner(q), c: q.at }));
    const words = p.kind !== 'other' && (wordy || list.length > 1 || turned || (p.kind === 'slot' && list.length > 1));
    if (p.kind === 'slot' && (words || turned)) lines.push(`${many}SLOT ${say(p.w)} WIDE × ${say(p.l)} LONG`, `${turned ? `AT ${angleWords(p.angle)}, ` : ''}${deep}`);
    else if (p.kind === 'rect' && words) lines.push(`${many}${turned ? `${say(p.w)} × ${say(p.l)}, AT ${angleWords(p.angle > 45 ? p.angle - 90 : p.angle)}` : `${AXES[i]} ${say(p.w)} × ${AXES[j]} ${say(p.l)}`}`, `${p.r ? `R${say(p.r)} CORNERS ` : ''}${deep}`);
    else if (p.kind === 'slot') lines.push(`2× FULL R ${deep}`);
    else lines.push(`${p.kind === 'other' ? many : ''}${p.r ? `${(p.radii || [1, 1, 1, 1]).length}× R${say(p.r)} ` : ''}${deep}`);
    // (one with curved walls all round, or with several radii: how large it is, and those)
    const free = smooth(p), rs = new Map();
    if (free) { lines[0] = `${many}SMOOTH OPENING, AS IN THE FILE, ${deep}`; lines.push(`${AXES[i]} ${say(p.w)} × ${AXES[j]} ${say(p.l)} OVER ALL`); } else if (p.radii && p.radii.length && !p.r) { for (const q of [...p.radii].sort((a, b) => a.r - b.r)) rs.set(say(q.r), (rs.get(say(q.r)) || 0) + 1); if (rs.size < 4) lines.push([...rs].map(([r, n]) => `${n > 1 ? `${n}× ` : ''}R${r}`).join(', ')); }
    if (p.fillet) lines.push(`FLOOR R${say(p.fillet)}`);
    if (p.edge) lines.push(`EDGE R${say(p.edge.r)} ALL ROUND${p.edge.far ? ', FAR SIDE' : ''}`);
    if (words && tabled(view)) { pocketNo += 1; list.forEach((q, n) => { q.tag = `P${pocketNo}${list.length > 1 ? String.fromCharCode(97 + n) : ''}`; inTable(view, q.tag, q.at, [lines[0].replace(/^\d+× /, ''), ...lines.slice(1)].join(', '), { pocket: q }); }); continue; }
    note(view, 'pocket', lines, at, { deep: p.thru ? null : p.depth, pockets: list });
    if (p.kind === 'other') {
      for (const w of list.flatMap((q) => [...q.walls])) { claimed.delete(w); if (free || (faces[w].axis && (p.r || (rs.size && rs.size < 4)))) claimed.add(w); }
      if (free) for (const q of list) { place(view, i, q.c[0], q.c[1]); place(view, j, q.c[1], q.c[0]); }
      // (a channel that ends in rounds both ways has no wall that says how long it is)
      else for (const q of list) [[i, 0, q.c[1]], [j, 1, q.c[0]]].forEach(([a, s, m]) => { if (q.radii && q.radii.length && [...q.walls].some((w) => faces[w].n) && [...q.walls].every((w) => !faces[w].n || Math.abs(faces[w].n[a]) < 1e-6)) for (const v of [q.box[2 * s], q.box[2 * s + 1]]) place(view, a, v, m, { of: list }); });
      continue;
    }
    for (const q of list) {
      const b = [[q.box[0], q.box[1]], [q.box[2], q.box[3]]], ends = q.kind === 'slot' ? [q.angle < 0.01 ? [q.c[0] - (q.l - q.w) / 2, q.c[0] + (q.l - q.w) / 2] : b[0], b[1]] : b;
      if (words || turned) { place(view, i, q.c[0], q.c[1], { of: list }); place(view, j, q.c[1], q.c[0], { of: list }); continue; }
      [[i, 0], [j, 1]].forEach(([a, s]) => {
        const [lo, hi] = b[s], span = ends[1 - s];
        if (tieAll(a, lo, hi)) dist(view, a, lo, hi, span, span, { what: q.kind });
        if (!knots[a].tied(lo)) place(view, a, knots[a].datum > hi - SAME ? hi : lo, span, { of: list });
      });
    }
  }
  for (const p of pockets.filter((q) => q.kind === 'round')) {               // a round recess with something standing in it
    const view = VIEW[p.face], [i, j] = across(p.axis), s = dirOf(p.face)[p.axis];
    // (narrow, round something that stands on its floor: a groove, as for an O-ring)
    const inner = p.thru ? null : full.filter((q) => q.axis === p.axis && near(q.c[i], p.c[0]) && near(q.c[j], p.c[1]) && q.r < p.r - SAME && near(s > 0 ? q.lo : -q.hi, p.floor, 2e-3 + p.fillet)).sort((a, b) => b.r - a.r)[0];
    if (inner && p.r - inner.r < 0.4 * p.r) {
      note(view, 'pocket', [`GROOVE ⌀${say(p.w)}${within(['pocket', 'hole'], p.w)} TO ⌀${say(2 * inner.r)}`, `${say(p.r - inner.r)} WIDE ↧${say(p.depth)}`, ...(p.fillet ? [`FLOOR R${say(p.fillet)}`] : [])], [{ p: p.at, r: p.r, c: p.at }], { deep: p.depth, pockets: [p] });
      for (const k of inner.faces) claimed.add(k);
      // (its round floor is said with it)
      for (const f of faces) if (p.fillet && f.type === 'TORUS' && [i, j].every((a, n) => near((f.lo[a] + f.hi[a]) / 2, p.c[n]) && f.hi[a] < p.c[n] + p.r + SAME) && (s > 0 ? f.lo : f.hi)[p.axis] * s > p.floor - SAME && (s > 0 ? f.hi : f.lo)[p.axis] * s < p.top + SAME) claimed.add(f.index);
    } else note(view, 'pocket', [`⌀${say(p.w)}${within(['pocket', 'hole'], p.w)} ${p.thru ? 'THRU' : `↧${say(p.depth)}`}`, ...(p.fillet ? [`FLOOR R${say(p.fillet)}`] : [])], [{ p: p.at, r: p.r, c: p.at }], { deep: p.thru ? null : p.depth, pockets: [p] });
    place(view, i, p.c[0], p.c[1]);
    place(view, j, p.c[1], p.c[0]);
  }

  // ---- holes
  for (const [view, own] of byView) {
    const [i, j] = axesIn(view), many2 = tabled(view);
    let letter = 0;
    for (const { list, circle } of own) {
      const many = list.length > 1 ? `${list.length}× ` : '', at = list.map((h) => ({ p: h.at, r: Math.max(...h.levels.filter((l) => l.top > h.top - SAME).map((l) => l.r)) })), lines = [`${many}${list[0].words[0]}`, ...list[0].words.slice(1)];
      if (circle) {
        const c = [0, 0, 0].map((_v, a) => (a === i ? circle.c[0] : a === j ? circle.c[1] : list[0].at[a]));
        lines.push(`EQ SP ON ⌀${say(2 * circle.r)} B.C.${circle.first > 0.05 ? `, 1ST AT ${angleWords(circle.first)}` : ''}`);
        note(view, 'hole', lines, at, { holes: list, circle: { ...circle, at: c } });
        circles.push({ view, c, r: circle.r });
        place(view, i, circle.c[0], circle.c[1]);
        place(view, j, circle.c[1], circle.c[0]);
      } else if (many2) {
        const name = 'ABCDEFGHJKLMNRSTUVWXYZ'[letter % 22] + (letter > 21 ? '-' : '');          // (no I, O and Q, and P is a pocket's)
        letter += 1;
        list.forEach((h, n) => { h.tag = `${name}${n + 1}`; inTable(view, h.tag, h.at, h.words.join(', '), { hole: h }); });
      } else {
        note(view, 'hole', lines, at, { holes: list });
        for (const h of list) { place(view, i, h.at[i], h.at[j], { of: list }); place(view, j, h.at[j], h.at[i], { of: list }); }
      }
    }
  }
  for (const [view, rows] of lists) tables.push({ view, axes: axesIn(view), rows: [...rows.filter((q) => q.hole), ...rows.filter((q) => !q.hole)] });

  // ---- slots with a hole through their middle: only their two ends are left of them, round, with straight walls beside each
  const crossed = new Map(), ends2 = rounds.filter((q) => !q.full && q.hole && !q.faces.some((k) => claimed.has(k)));
  for (const p of ends2) for (const q of ends2) {
    if (p === q || ends2.indexOf(q) < ends2.indexOf(p) || p.faces.some((k) => claimed.has(k)) || q.faces.some((k) => claimed.has(k)) || q.axis !== p.axis || !near(q.r, p.r) || !near(q.lo, p.lo) || !near(q.hi, p.hi)) continue;
    const [i, j] = across(p.axis), d = [i, j].map((a) => q.c[a] - p.c[a]), long = Math.hypot(...d), u = d.map((v) => v / (long || 1)), on = (t, h) => { const m = [0, 0, 0]; m[i] = p.c[i] + t * d[0]; m[j] = p.c[j] + t * d[1]; m[p.axis] = h; return m; };
    if (long < 2 * p.r || u[0] * p.middle[i] + u[1] * p.middle[j] > -0.999 || u[0] * q.middle[i] + u[1] * q.middle[j] < 0.999) continue;
    const flats = [...p.faces, ...q.faces].flatMap((k) => [...near2[k]].filter(([f, e]) => e.smooth && faces[f].n && Math.abs(faces[f].n[i] * u[0] + faces[f].n[j] * u[1]) < 1e-4 && Math.abs(faces[f].n[p.axis]) < 1e-6).map(([f]) => f)), across2 = holes.some((h) => h.axis === p.axis && h.r > p.r && Math.abs((h.at[i] - p.c[i]) * u[1] - (h.at[j] - p.c[j]) * u[0]) < SAME && (h.at[i] - p.c[i]) * u[0] + (h.at[j] - p.c[j]) * u[1] > 0 && (h.at[i] - p.c[i]) * u[0] + (h.at[j] - p.c[j]) * u[1] < long);
    if (!across2 || new Set(flats).size < 4 || [0.05, 0.25, 0.5, 0.75, 0.95].some((t) => inMetal(solid, on(t + 1e-4, (p.lo + p.hi) / 2)))) continue;
    const up = p.sees[`+${AXES[p.axis]}`], face = faceOf([0, 1, 2].map((a) => (a === p.axis ? (up ? 1 : -1) : 0))), view = VIEW[face], thru = near(p.lo, box.min[p.axis]) && near(p.hi, box.max[p.axis]), angle = ((Math.atan2(u[1], u[0]) * 180 / Math.PI) % 180 + 180) % 180, straight1 = near(angle, 0, 0.01) || near(angle, 90, 0.01) || near(angle, 180, 0.01);
    const words = [`SLOT ${say(2 * p.r)} WIDE × ${say(long + 2 * p.r)} LONG`, `${straight1 ? '' : `AT ${angleWords(angle)}, `}${thru ? 'THRU' : `↧${say(p.hi - p.lo)}`}`], key = `${view} ${words.join('|')}`;
    if (!crossed.has(key)) crossed.set(key, { view, words, at: [], faces: [], deep: thru ? null : p.hi - p.lo });
    crossed.get(key).at.push({ p: on(1, up ? p.hi : p.lo), r: p.r, c: on(0.5, up ? p.hi : p.lo), turn: q.middle });
    const own = [...p.faces, ...q.faces, ...flats, ...(thru ? [] : faces.filter((f) => f.n && near(f.lo[p.axis], up ? p.lo : p.hi) && near(f.hi[p.axis], up ? p.lo : p.hi) && [...p.faces, ...q.faces].some((k) => near2[k].has(f.index))).map((f) => f.index))];
    for (const k of own) { claimed.add(k); crossed.get(key).faces.push(k); }
    for (const [a, b, n] of [[i, j, 0], [j, i, 1]]) { const m = p.c[a] + d[n] / 2; place(view, a, m, p.c[b] + d[1 - n] / 2); }
  }
  for (const { view, words, at, deep, faces: own } of crossed.values()) note(view, 'pocket', [`${at.length > 1 ? `${at.length}× ` : ''}${words[0]}`, words[1]], at, { deep, faces: own });

  // ---- hollows like the inside of a ball
  for (const f of faces) {
    const b = f.type === 'SPHERE' && !claimed.has(f.index) && ballOf(solid, f);
    if (!b || !b.hollow) continue;
    const d = [0, 1, 2].map((a) => b.c[a] - (f.lo[a] + f.hi[a]) / 2), axis = d.map(Math.abs).indexOf(Math.max(...d.map(Math.abs))), s = Math.sign(d[axis]), top = Math.max(s * f.lo[axis], s * f.hi[axis]), up = s * b.c[axis] - top, deep = top - (s * b.c[axis] - b.r), r = Math.sqrt(Math.max(0, b.r ** 2 - up ** 2)), [i, j] = across(axis);
    // (all of its rim is on one level, and its lowest place is in it)
    if (up < -SAME || r < SAME || !near(f.hi[i] - f.lo[i], 2 * r, 0.02 * r) || !near(f.hi[j] - f.lo[j], 2 * r, 0.02 * r)) continue;
    const view = VIEW[faceOf([0, 1, 2].map((a) => (a === axis ? s : 0)))], p = [...b.c];
    if (!view) continue;
    p[axis] = s * top;
    note(view, 'round', [`⌀${say(2 * r)} ↧${say(deep)}`, `SPHERICAL R${say(b.r)}`], [{ p, r, c: p }], { deep });
    claimed.add(f.index);
    place(view, i, p[i], p[j]);
    place(view, j, p[j], p[i]);
  }

  // ---- slots that are wider below than at their mouth, all along: T-slots and dovetails. In a word each, as they are cut and measured, and where their middle lies
  const unders = new Map(), under = (along, up, face, words, p, own, side, mid2, top) => {
    const view = along === 0 ? sideFor() : along === 1 ? 'front' : VIEW[face], key = `${view} ${words.join('|')}`;
    p[along] = dirOf(VIEWS[view].face)[along] > 0 ? box.max[along] : box.min[along];
    if (!unders.has(key)) unders.set(key, { view, words, at: [], faces: [] });
    unders.get(key).at.push({ p, r: 0, c: p });
    unders.get(key).faces.push(...own.map((f) => f.index));
    for (const f of own) claimed.add(f.index);
    place(view, side, mid2, top, { here: true });
  };
  for (const c of faces) {
    if (claimed.has(c.index) || !c.n) continue;
    // a ledge that looks down, and its twin over the slot
    for (const up of axisOf(c.n) >= 0 ? [axisOf(c.n)] : []) for (const side of across(up)) {
      const s = -Math.sign(c.n[up]), along = 3 - up - side, h = c.lo[up], like = (f) => !claimed.has(f.index) && f.n && f.lo[along] < c.hi[along] - 0.01 && f.hi[along] > c.lo[along] + 0.01, wall = (way, at, from) => faces.find((f) => like(f) && f.n[side] * way > 1 - 1e-9 && near(f.lo[side], at) && near(s > 0 ? (from ? f.lo[up] : f.hi[up]) : from ? f.hi[up] : f.lo[up], h, 1e-3));
      const d = faces.find((f) => f !== c && like(f) && Math.abs(f.n[up] - c.n[up]) < 1e-9 && near(f.lo[up], h) && f.lo[side] > c.hi[side] + 0.01 && near(f.lo[along], c.lo[along], 1e-3) && near(f.hi[along], c.hi[along], 1e-3));
      if (!d || claimed.has(c.index)) continue;
      const neck = [wall(1, c.hi[side], true), wall(-1, d.lo[side], true)], room = [wall(1, c.lo[side], false), wall(-1, d.hi[side], false)];
      if (![...neck, ...room].every(Boolean)) continue;
      const low = s > 0 ? Math.max(...room.map((f) => f.lo[up])) : Math.min(...room.map((f) => f.hi[up])), top = s > 0 ? Math.min(...neck.map((f) => f.hi[up])) : Math.max(...neck.map((f) => f.lo[up])), floor = faces.find((f) => like(f) && f.n[up] * s > 1 - 1e-9 && near(f.lo[up], low, 1e-3) && near(f.lo[side], c.lo[side], 1e-3) && near(f.hi[side], d.hi[side], 1e-3));
      if (!floor) continue;
      const p = [0, 0, 0];
      p[side] = d.hi[side]; p[up] = (h + low) / 2;
      under(along, up, faceOf(c.n.map((v) => -v)), [`T-SLOT ${say(d.lo[side] - c.hi[side])} WIDE ↧${say(Math.abs(top - low))}`, `HEAD ${say(d.hi[side] - c.lo[side])} WIDE × ${say(Math.abs(h - low))} HIGH`], p, [c, d, ...neck, ...room, floor], side, (c.hi[side] + d.lo[side]) / 2, top);
    }
  }
  for (const c of faces) {
    if (claimed.has(c.index) || !c.n || c.n.filter((v) => v === 0).length !== 1) continue;
    const along = c.n.indexOf(0);
    for (const up of across(along)) {
      const side = 3 - along - up, s = -Math.sign(c.n[up]), low = s > 0 ? c.lo[up] : c.hi[up], top = s > 0 ? c.hi[up] : c.lo[up];
      if (claimed.has(c.index) || c.n[side] < 0) continue;
      const d = faces.find((q) => !claimed.has(q.index) && q.n && q.n[along] === 0 && near(q.n[up], c.n[up], 1e-5) && near(q.n[side], -c.n[side], 1e-5) && q.lo[side] > c.lo[side] && near(q.lo[up], c.lo[up]) && near(q.hi[up], c.hi[up]) && near(q.lo[along], c.lo[along], 1e-3) && near(q.hi[along], c.hi[along], 1e-3));
      const floor = d && faces.find((f) => !claimed.has(f.index) && f.n && f.n[up] * s > 1 - 1e-9 && near(f.lo[up], low, 1e-3) && near(f.lo[side], c.lo[side], 1e-3) && near(f.hi[side], d.hi[side], 1e-3));
      if (!floor || d.lo[side] - c.hi[side] < 0.01) continue;
      const p = [0, 0, 0], open = c.n.map((_v, a) => (a === up ? s : 0));
      p[side] = (d.lo[side] + d.hi[side]) / 2; p[up] = (top + low) / 2;
      under(along, up, faceOf(open), [`${angleWords(Math.atan2(Math.abs(c.n[side]), Math.abs(c.n[up])) * 180 / Math.PI)} DOVETAIL ↧${say(Math.abs(top - low))}`, `${say(d.lo[side] - c.hi[side])} WIDE AT ITS MOUTH, ${say(d.hi[side] - c.lo[side])} AT ITS FLOOR`], p, [c, d, floor], side, (c.hi[side] + d.lo[side]) / 2, top);
    }
  }
  for (const q of unders.values()) note(q.view, 'pocket', [`${q.at.length > 1 ? `${q.at.length}× ` : ''}${q.words[0]}`, ...q.words.slice(1)], q.at, { faces: q.faces });

  // ---- V grooves: two slanted walls that meet at the bottom
  const vees = new Map(), vee = (view, words, p, deep) => { const key = `${view} ${words}`; if (!vees.has(key)) vees.set(key, { view, words, at: [], deep }); vees.get(key).at.push({ p, r: 0, c: p }); };
  for (const f of faces) {
    if (claimed.has(f.index) || !f.n || f.n.filter((v) => v === 0).length !== 1) continue;
    for (const [k, e] of near2[f.index]) {
      const g = faces[k], along = f.n.indexOf(0);
      // (walls that stand upright are a corner of an outline or of an opening, no groove)
      if (along === 2 || claimed.has(k) || claimed.has(f.index) || !g.n || k < f.index || g.n[along] !== 0 || e.edge.k !== 'line') continue;
      const sum = f.n.map((v, a) => v + g.n[a]), up = sum.findIndex((v) => Math.abs(v) > 1e-3), side = [0, 1, 2].find((a) => a !== along && a !== up);
      if (up === along || Math.abs(sum[side]) > 1e-4) continue;
      const s = Math.sign(sum[up]), low = e.edge.a, h = (q) => (s > 0 ? q.hi[up] : -q.lo[up]);
      if (s * (f.lo[up] + f.hi[up]) / 2 < s * low[up] || !near(h(f), h(g)) || ((f.lo[side] + f.hi[side]) / 2 - low[side]) * f.n[side] > 0) continue;
      const deep = h(f) - s * low[up], view = VIEW[faceOf([0, 1, 2].map((a) => (a === along ? (a === 1 ? -1 : 1) : 0)))], p = [...low];
      p[along] = dirOf(VIEWS[view].face)[along] > 0 ? Math.max(e.edge.a[along], e.edge.b[along]) : Math.min(e.edge.a[along], e.edge.b[along]);
      vee(view, `${angleWords(2 * Math.atan(Math.abs(f.n[up] / f.n[side])) * 180 / Math.PI)} V ↧${say(deep)}`, p, deep);
      claimed.add(f.index); claimed.add(k);
      place(view, side, low[side], low[up]);
    }
  }

  // (and two that look at each other over a slot or a flat bottom)
  for (const f of faces) {
    if (claimed.has(f.index) || !f.n || f.n.filter((v) => v === 0).length !== 1 || f.n[2] === 0) continue;
    const along = f.n.indexOf(0);
    for (const up of across(along)) {
      const side = 3 - along - up, s = Math.sign(f.n[up]), g = faces.find((q) => q.index !== f.index && !claimed.has(q.index) && q.n && q.n[along] === 0 && near(q.n[up], f.n[up], 1e-5) && near(q.n[side], -f.n[side], 1e-5) && (q.lo[side] - f.lo[side]) * f.n[side] > 0 && near(q.lo[up], f.lo[up]) && near(q.hi[up], f.hi[up]) && near(q.lo[along], f.lo[along], 1e-3) && near(q.hi[along], f.hi[along], 1e-3));
      if (!g || claimed.has(f.index)) continue;
      const [a, b] = f.n[side] > 0 ? [f, g] : [g, f], lo = a.lo[side], hi = b.hi[side], top = s > 0 ? f.hi[up] : f.lo[up], face = faceOf([0, 1, 2].map((x) => (x === along ? (x === 1 ? -1 : 1) : 0))), m = [0, 0, 0];
      m[along] = (f.lo[along] + f.hi[along]) / 2 + 1.3e-4; m[side] = (lo + hi) / 2 + 1.1e-4; m[up] = top - s * 0.004;
      // (what is flat between them is less than they are wide themselves: else they are two chamfers on the edges of a pocket or a slot)
      if (inMetal(solid, m) || hi - lo > 4 * (f.hi[side] - f.lo[side]) + SAME) continue;
      const view = along === 0 ? sideFor() : VIEW[face], p = [0, 0, 0];
      p[along] = dirOf(VIEWS[view].face)[along] > 0 ? f.hi[along] : f.lo[along]; p[side] = (b.lo[side] + b.hi[side]) / 2; p[up] = (b.lo[up] + b.hi[up]) / 2;
      vee(view, `${angleWords(2 * Math.atan(Math.abs(f.n[up] / f.n[side])) * 180 / Math.PI)} V, ${say(hi - lo)} WIDE`, p, null);
      claimed.add(f.index); claimed.add(g.index);
      place(view, side, (lo + hi) / 2, top);
    }
  }

  for (const q of vees.values()) note(q.view, 'pocket', [`${q.at.length > 1 ? `${q.at.length}× ` : ''}${q.words}`], q.at, { deep: q.deep });

  // ---- chamfers: the same on both legs in a word, any other by where it begins and ends
  const chamfers = new Map(), slants = [];
  for (const f of faces) {
    if (claimed.has(f.index) || (f.type !== 'PLANE' && f.type !== 'CONE')) continue;
    if (f.type === 'CONE') {
      const c = coneOf(solid, f);
      if (!c) { unsaid.add('cone'); continue; }
      claimed.add(f.index);
      // (more than an edge that is broken: a cone, or a hole that gets narrower, by how wide it is at both its ends)
      const ends = [f.lo[c.axis], f.hi[c.axis]].map((h) => ringAt(f, c.axis, h)), big = ends.every(Boolean) && (ends[0].r > ends[1].r ? ends[0] : ends[1]), small = big && (big === ends[0] ? ends[1] : ends[0]).r;
      if (big && (big.r - small > 0.3 * big.r || c.leg > big.r)) {
        const [ci, cj] = across(c.axis), R = big.r;
        const mid = big.c, up = c.axis === 2 ? 'top' : c.axis === 1 ? 'front' : sideFor(), p = [...f.hi];
        p[ci] = mid[0]; p[cj] = mid[1];
        note(up, 'round', [`⌀${say(2 * R)} TO ${small > SAME ? `⌀${say(2 * small)}` : 'A POINT'}, ${say(c.leg)} ${c.hole ? 'DEEP' : 'HIGH'}`], [{ p, r: R }], {});
        place(up, ci, mid[0], mid[1]);
        place(up, cj, mid[1], mid[0]);
        continue;
      }
      const key = near(c.leg, c.wide, 1e-3) ? `${say(c.leg)} × 45°` : `${say(c.leg)} × ${angleWords(Math.atan(c.wide / c.leg) * 180 / Math.PI)}`;
      if (!chamfers.has(key)) chamfers.set(key, []);
      chamfers.get(key).push({ f, along: -1, leg: c.leg });
      continue;
    }
    const zeros = f.n.filter((v) => v === 0).length;
    if (zeros === 2) continue;
    if (!zeros) { unsaid.add('slant'); claimed.add(f.index); continue; }
    const along = f.n.indexOf(0), [p, q] = across(along), legs = [f.hi[p] - f.lo[p], f.hi[q] - f.lo[q]], ends = [...near2[f.index]].filter(([k, e]) => faces[k].n && !e.smooth && faces[k].n.filter((v) => v === 0).length === 2 && faces[k].n[along] === 0);
    claimed.add(f.index);
    if (near(legs[0], legs[1], 1e-3) && new Set(ends.map(([k]) => axisOf(faces[k].n))).size === 2) { const key = `${say(legs[0])} × 45°`; if (!chamfers.has(key)) chamfers.set(key, []); chamfers.get(key).push({ f, along, leg: legs[0] }); } else slants.push({ f, along });
  }
  for (const [key, list] of chamfers) {
    if (list.every((q) => q.along < 0) && solid.broken && list.every((q) => near(q.leg, solid.broken, 1e-3))) continue;
    // those that run on into each other are one
    const left = new Set(list.map((q) => q.f.index)), groups2 = [];
    while (left.size) { const g = [left.values().next().value]; left.delete(g[0]); for (const k of g) for (const n of near2[k].keys()) if (left.has(n)) { left.delete(n); g.push(n); } groups2.push(g); }
    const flat = list.filter((q) => q.along >= 0), by = [2, 1, 0].map((a) => flat.filter((q) => q.along === a)).find((x) => x.length), use = by || list, view = by ? (by[0].along === 2 ? 'top' : by[0].along === 1 ? 'front' : sideFor()) : 'front';
    const at = use.map((q) => { const f = q.f, v = VIEWS[view]; const p = [0, 1, 2].map((a) => (a === q.along ? (dirOf(v.face)[a] > 0 ? f.hi[a] : f.lo[a]) : (f.lo[a] + f.hi[a]) / 2)); if (q.along < 0) { const e = f.pts.reduce((a, b) => (dot(v.u, b) > dot(v.u, a) ? b : a)); return { p: [e[0], e[1], (f.lo[2] + f.hi[2]) / 2], r: 0 }; } return { p, r: 0 }; });
    note(view, 'chamfer', [`${groups2.length > 1 ? `${groups2.length}× ` : ''}${key}`], at.length ? at : [{ p: use[0].f.pts[0], r: 0 }]);
  }

  // ---- an outline of many small arcs that run into each other, as a program makes one out of a free curve: said once. Its arcs are the file's, nobody measures them one by one
  const curve = new Map(rounds.filter((q) => !q.full && !q.faces.every((k) => claimed.has(k))).flatMap((q) => q.faces.map((k) => [k, q])));
  for (const first of [...curve.keys()]) {
    if (claimed.has(first)) continue;
    const { axis, hole } = curve.get(first), run = new Set([first]), free = (k) => !claimed.has(k) && (curve.has(k) ? curve.get(k).axis === axis : !faces[k].n && !faces[k].axis && faces[k].type !== 'TORUS' && faces[k].type !== 'SPHERE' && faces[k].type !== 'CONE');
    for (const k of run) for (const [n, e] of near2[k]) if (e.smooth && e.straight && free(n)) run.add(n);
    const own = new Set([...run].map((k) => curve.get(k)).filter(Boolean));
    if (own.size < 8 || new Set([...own].map((q) => say(q.r))).size < 5) continue;
    const q = [...own].reduce((a, b) => (b.c[across(axis)[0]] + b.middle[across(axis)[0]] * b.r > a.c[across(axis)[0]] + a.middle[across(axis)[0]] * a.r ? b : a)), view = axis === 2 ? 'top' : axis === 1 ? 'front' : sideFor(), [i, j] = across(axis), all = [...run].map((k) => faces[k]), size = [i, j].map((a) => [Math.min(...all.map((g) => g.lo[a])), Math.max(...all.map((g) => g.hi[a]))]), p = [...q.c];
    p[axis] = dirOf(VIEWS[view].face)[axis] > 0 ? q.hi : q.lo;
    for (const k of run) claimed.add(k);
    // (what is as big as the part has its sizes there)
    const whole = [i, j].every((a, n) => near(size[n][0], box.min[a], 2e-3) && near(size[n][1], box.max[a], 2e-3));
    note(view, 'outline', [`SMOOTH ${hole ? 'OPENING' : 'OUTLINE'}, AS IN THE FILE`, ...(whole ? [] : [`${AXES[i]} ${say(size[0][1] - size[0][0])} × ${AXES[j]} ${say(size[1][1] - size[1][0])} OVER ALL`])], [{ p, r: q.r, turn: q.middle }], { arcs: own.size });
    if (!whole) { place(view, i, size[0][0], (size[1][0] + size[1][1]) / 2); place(view, j, size[1][0], (size[0][0] + size[0][1]) / 2); }
  }

  // ---- radii and round bosses
  const radii = new Map(), rims = new Map();
  for (const q of rounds) {
    if (!q.corner || q.axis === 2 || q.faces.every((k) => claimed.has(k))) continue;
    const key = say(q.r);
    if (!rims.has(key)) rims.set(key, []);
    rims.get(key).push(q);
  }
  // (a rounded edge that runs on round the part is one)
  for (const list of rims.values()) {
    const kin = new Set(list.flatMap((q) => q.faces)), left = new Set(kin), all = [];
    for (const f of faces) if (f.type === 'TORUS' && !claimed.has(f.index) && near(Math.min(...[0, 1, 2].map((a) => f.hi[a] - f.lo[a])), list[0].r, 2e-3)) { kin.add(f.index); left.add(f.index); }
    while (left.size) { const g = [left.values().next().value]; left.delete(g[0]); for (const k of g) for (const n of near2[k].keys()) if (left.has(n)) { left.delete(n); g.push(n); } all.push(g); }
    const at = all.map((g) => { const own = list.filter((q) => q.faces.some((k) => g.includes(k))), q = own.find((x) => x.axis === 1) || own[0]; return q ? { q, own, long: own.length } : null; }).filter(Boolean), front = at.some(({ q }) => q.axis === 1), use = at.flatMap((x) => x.own).filter((q) => q.axis === (front ? 1 : 0)).map((q) => ({ q })), view = front ? 'front' : sideFor();
    for (const k of kin) claimed.add(k);
    note(view, 'radius', [`${at.length > 1 ? `${at.length}× ` : ''}R${say(list[0].r)}${at.some((x) => x.long > 2) ? ' ALL ROUND' : ''}`], use.map(({ q }) => { const p = [...q.c]; p[q.axis] = dirOf(VIEWS[view].face)[q.axis] > 0 ? q.hi : q.lo; return { p, r: q.r, turn: q.middle }; }));
  }
  // (many alike that lie evenly on a circle, as between teeth: the circle, and where its middle is)
  const even = new Map();
  for (const q of rounds) {
    if (even.has(q) || q.full || q.faces.every((k) => claimed.has(k))) continue;
    const kin = rounds.filter((p) => p.axis === q.axis && !p.full && p.hole === q.hole && near(p.r, q.r) && !p.faces.every((k) => claimed.has(k))).map((p) => ({ p, at: p.c })), c = kin.length > 4 && circleOf(kin, across(q.axis), []);
    if (c) for (const { p } of kin) even.set(p, c);
    // (two for each gap, one on either side of it: round one middle, too)
    else if (kin.length > 7) {
      const at = across(q.axis), m = at.map((a) => kin.reduce((n, k) => n + k.at[a], 0) / kin.length), r = kin.map((k) => Math.hypot(...at.map((a, n) => k.at[a] - m[n])));
      if (Math.max(...r) - Math.min(...r) < 1e-3 && r[0] > 0.01) for (const { p } of kin) even.set(p, { c: m, r: r[0], n: 0 });
    }
  }
  for (const q of rounds) {
    if (q.faces.every((k) => claimed.has(k))) continue;
    const [i, j] = across(q.axis), view = q.axis === 2 ? (q.sees['+Z'] || !q.sees['-Z'] ? 'top' : 'bottom') : q.axis === 1 ? (q.sees['-Y'] || !q.sees['+Y'] ? 'front' : 'back') : sideFor(q.sees);
    for (const k of q.faces) claimed.add(k);
    const h = dirOf(VIEWS[view].face)[q.axis] > 0 ? q.hi : q.lo, p = [...q.c];
    p[q.axis] = h;
    const key = `${view} ${q.full ? 'round' : 'R'} ${say(q.r)}`;
    if (!radii.has(key)) radii.set(key, { view, full: q.full, r: q.r, at: [] });
    // (what a slit cuts in two is still one corner)
    if (q.full || !radii.get(key).at.some((g) => near(g.p[i], p[i]) && near(g.p[j], p[j]) && dot(g.turn, q.middle) > 0.999)) radii.get(key).at.push({ p, r: q.r, turn: q.middle });
    const c = even.get(q);
    if (c && !radii.get(key).even) { radii.get(key).even = c; place(view, i, c.c[0], c.c[1]); place(view, j, c.c[1], c.c[0]); }
    if (!q.corner && !even.has(q)) { if (!(outside === q && knots[i].tied(q.c[i]))) place(view, i, q.c[i], q.c[j]); if (!(outside === q && knots[j].tied(q.c[j]))) place(view, j, q.c[j], q.c[i]); }
  }
  // a groove all round with a round bottom, as for a cord: how wide it is outside and inside, and how deep
  for (const f of faces) {
    if (claimed.has(f.index) || f.type !== 'TORUS') continue;
    for (const a of [2, 1, 0]) {
      const [i, j] = across(a), c = [i, j].map((x) => (f.lo[x] + f.hi[x]) / 2), R = (p) => Math.hypot(p[i] - c[0], p[j] - c[1]), at = [f.hi[a], f.lo[a]].map((h) => ({ h, r: f.pts.filter((p) => near(p[a], h)).map(R) })).find((q) => q.r.length && Math.max(...q.r) - Math.min(...q.r) > 0.02);
      if (!at) continue;
      const half = (Math.max(...at.r) + Math.min(...at.r)) / 2, [wide, thin] = [ringAt(f, a, at.h, (p) => R(p) > half), ringAt(f, a, at.h, (p) => R(p) < half)], tall = f.hi[a] - f.lo[a], p = [0, 0, 0], up = at.h === f.hi[a];
      if (!wide || !thin || Math.hypot(wide.c[0] - thin.c[0], wide.c[1] - thin.c[1]) > SAME) continue;
      p[i] = wide.c[0] + (wide.r + thin.r) / 2; p[j] = wide.c[1] + 1.1e-4; p[a] = at.h - (up ? 1 : -1) * tall / 2;
      if (inMetal(solid, p)) continue;
      const w = wide.r - thin.r, view = VIEW[faceOf([0, 1, 2].map((x) => (x === a ? (up ? 1 : -1) : 0)))], m = [0, 0, 0];
      m[i] = wide.c[0]; m[j] = wide.c[1]; m[a] = at.h;
      note(view, 'groove', [`GROOVE ⌀${say(2 * wide.r)} TO ⌀${say(2 * thin.r)}, ↧${say(tall)}`, `R${say((tall * tall + w * w / 4) / (2 * tall))} BOTTOM`], [{ p: m, r: wide.r }], {});
      place(view, i, wide.c[0], wide.c[1]);
      place(view, j, wide.c[1], wide.c[0]);
      claimed.add(f.index);
      break;
    }
  }
  // rounded rims: the radius is what they are high
  // (one that is much wider than high is a bevel with a round, as on the sides of a sprocket's teeth: how wide, how high and the round, once for both sides)
  const bevels = new Map();
  for (const f of faces) {
    if (claimed.has(f.index) || f.type !== 'TORUS') continue;
    const tall3 = [0, 1, 2].map((a) => f.hi[a] - f.lo[a]), a = tall3.indexOf(Math.min(...tall3)), [i, j] = across(a), R = (p) => Math.hypot(p[i] - mid[i], p[j] - mid[j]), rs = f.pts.map(R), w = Math.max(...rs) - Math.min(...rs), tall = tall3[a], ends = [f.lo[a], f.hi[a]].map((h) => f.pts.filter((p) => near(p[a], h)).map(R));
    // (both its ends lie round the part's middle; where it runs out into the flat face some of it is as good as flat)
    if (w < 1.5 * tall || ends.some((l) => l.length < 2 || Math.max(...l) - Math.min(...l) > 0.1 * w)) continue;
    claimed.add(f.index);
    const up = ends[1][0] < ends[0][0], key = [...bevels.keys()].find((k) => { const q = bevels.get(k); return q.a === a && near(q.w, w, 0.02 * w) && near(q.tall, tall, 1e-3); }) || `${w} ${tall} ${a}`, b = bevels.get(key) || { a, w, tall, sides: new Set(), at: null };
    b.sides.add(up);
    if (!b.at || (up && !b.up)) Object.assign(b, { up, at: f.pts.reduce((m, p) => (p[i] > m[i] ? p : m)) });
    bevels.set(key, b);
  }
  for (const b of bevels.values()) note(VIEW[faceOf([0, 1, 2].map((x) => (x === b.a ? (b.up ? 1 : -1) : 0)))], 'chamfer', [`BEVEL ${say(b.w)} WIDE, ${say(b.tall)} DEEP`, `R${say((b.w * b.w + b.tall * b.tall) / (2 * b.tall))}, ${b.sides.size > 1 ? 'BOTH SIDES' : 'ALL ROUND'}`], [{ p: b.at, r: 0 }]);
  for (const f of faces) {
    if (claimed.has(f.index) || f.type !== 'TORUS') continue;
    claimed.add(f.index);
    const r = Math.min(...[0, 1, 2].map((a) => f.hi[a] - f.lo[a])), old = [...radii.values()].find((q) => !q.full && near(q.r, r, 2e-3));
    if (!old) radii.set(`rim ${say(r)}`, { view: 'front', full: false, r, rim: true, at: [{ p: f.pts.reduce((a, b) => (b[0] > a[0] ? b : a)), r: 0 }] });
  }
  for (const q of radii.values()) note(q.view, q.full ? 'round' : 'radius', [`${q.at.length > 1 ? `${q.at.length}× ` : ''}${q.full ? '⌀' : 'R'}${say(q.full ? 2 * q.r : q.r)}${q.full ? within(['boss', 'outside'], 2 * q.r) : ''}${q.rim ? ' ALL ROUND' : ''}`, ...(q.even && q.even.n === q.at.length ? [`EQ SP ON ⌀${say(2 * q.even.r)} B.C.`] : [])], q.at);

  // ---- all other flat walls, and the ends of slanted ones
  const whole = (f, a) => near(f.lo[a], box.min[a], 1e-3) && near(f.hi[a], box.max[a], 1e-3), inner = (f) => { let best = -1, c = null; for (let t = f.t0; t < f.t0 + f.t; t++) { const p = [0, 3, 6].map((k) => [0, 1, 2].map((a) => solid.tri[9 * t + k + a])), u = p[1].map((v, a) => v - p[0][a]), w = p[2].map((v, a) => v - p[0][a]), s = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]); if (s > best) { best = s; c = p[0].map((v, a) => (v + p[1][a] + p[2][a]) / 3 + 0.002 * f.n[a]); } } return c; };
  const seenIn = (f, a) => {
    const order = a === 0 ? ['+Z', '-Y', '-Z', '+Y'] : a === 1 ? ['+Z', '+X', '-X', '-Z'] : ['-Y', '+X', '-X', '+Y'], p = inner(f);
    if (a === 2 ? whole(f, 1) : a === 0 && whole(f, 1)) return 'front';
    if (a > 0 && whole(f, 0)) return sideFor();
    const open = order.find((k) => openTo(solid, p, k));
    return open ? (open === '+X' || open === '-X' ? sideFor({ [open]: true }) : VIEW[open]) : a === 1 ? 'top' : 'front';
  };
  // (between two that look at each other with nothing in between, the width is the size)
  const slots = new Map();
  for (const f of faces) {
    if (claimed.has(f.index) || !f.n || f.n.reduce((t, v) => t + v, 0) < 0.999999) continue;
    const a = axisOf(f.n), [i, j] = across(a), over = (g, x) => Math.min(f.hi[x], g.hi[x]) - Math.max(f.lo[x], g.lo[x]);
    const g = faces.filter((q) => !claimed.has(q.index) && q.n && q.n[a] < -0.999999 && q.lo[a] > f.lo[a] + 0.01 && over(q, i) > 0.01 && over(q, j) > 0.01).sort((p, q) => p.lo[a] - q.lo[a])[0];
    if (!g || a === 2) continue;
    const m = [0, 0, 0];
    m[a] = (f.lo[a] + g.lo[a]) / 2;
    for (const x of [i, j]) m[x] = (Math.max(f.lo[x], g.lo[x]) + Math.min(f.hi[x], g.hi[x])) / 2 + 1.7e-4;
    if (inMetal(solid, m)) continue;
    const view = seenIn(f, a), key = `${view} ${a} ${say(g.lo[a] - f.lo[a])}`;
    if (!slots.has(key)) slots.set(key, []);
    slots.get(key).push({ f, g, a, view });
  }
  for (const list of slots.values()) {
    let first = null, n = 0;
    for (const { f, g, a, view } of list) {
      if (!tieAll(a, f.lo[a], g.lo[a])) continue;
      n += 1;
      if (first) { first.also.push([f.lo[a], g.lo[a]]); continue; }
      const b = other(view, a);
      dist(view, a, f.lo[a], g.lo[a], [f.lo[b], f.hi[b]], [g.lo[b], g.hi[b]], { what: 'slot' });
      first = items[items.length - 1];
      first.also = [];
    }
    if (n > 1) { first.count = n; first.text = `${n}× ${first.text}`; }
  }
  // (a tongue or a rib: two walls that look away from each other, alike in height and length, with metal between them: how wide it is, for that has to fit)
  for (const f of faces) {
    if (claimed.has(f.index) || !f.n || f.n.reduce((t, v) => t + v, 0) < 0.999999) continue;
    const a = axisOf(f.n), [i, j] = across(a), g = faces.filter((q) => !claimed.has(q.index) && q.n && q.n[a] < -0.999999 && q.lo[a] < f.lo[a] - 0.01 && [i, j].every((x) => near(q.lo[x], f.lo[x], 1e-3) && near(q.hi[x], f.hi[x], 1e-3))).sort((p, q) => q.lo[a] - p.lo[a])[0];
    if (!g || a === 2 || knots[a].tied(f.lo[a]) || knots[a].tied(g.lo[a]) || f.lo[a] - g.lo[a] > 0.6 * (box.max[a] - box.min[a])) continue;
    const m = [i, j].reduce((t, x) => { t[x] = (f.lo[x] + f.hi[x]) / 2 + 1.7e-4; return t; }, [0, 0, 0]);
    if (![0.1, 0.5, 0.9].every((t) => { m[a] = g.lo[a] + t * (f.lo[a] - g.lo[a]); return inMetal(solid, m); }) || !tieAll(a, g.lo[a], f.lo[a])) continue;
    const view = seenIn(f, a), b = other(view, a);
    dist(view, a, g.lo[a], f.lo[a], [g.lo[b], g.hi[b]], [f.lo[b], f.hi[b]], { what: 'tongue' });
  }
  for (const f of faces) {
    if (claimed.has(f.index) || !f.n) continue;
    const a = axisOf(f.n), v = f.lo[a];
    claimed.add(f.index);
    if (knots[a].tied(v)) continue;
    const view = seenIn(f, a), b = other(view, a);
    place(view, a, v, [f.lo[b], f.hi[b]], { wall: true });
  }
  // (the flanks of many teeth or ribs, one by one, would be a wall of numbers: it counts how many numbers they would need, too: the arms of a cross have few)
  const many3 = [0, 1, 2].map((a) => { const [p, q] = across(a), need = new Set(slants.filter((x) => x.along === a && x.f.pts.length <= 40).flatMap((x) => x.f.pts.flatMap((t) => [p, q].map((b) => `${b} ${num(knots[b].middle ? Math.abs(t[b] - datum[b]) : t[b])}`)))); return need.size > 12 && slants.filter((x) => x.along === a).length > 6; });
  for (const { f, along } of slants) {
    if (f.pts.length > 40 || many3[along]) { unsaid.add('slant'); continue; }
    const view = along === 2 ? 'top' : along === 1 ? 'front' : sideFor(), [p, q] = across(along);
    // (where a round runs into it: the corner that it has without that round is what it is drawn and checked by, not where the round happens to begin)
    const sharp = (t) => {
      for (const [k, e] of near2[f.index]) {
        const g = faces[k];
        if (!e.smooth || !g.axis || Math.abs(g.axis[3 + along]) < 1 - 1e-6 || !g.pts.some((s) => near(s[p], t[p]) && near(s[q], t[q]))) continue;
        for (const [m, e2] of near2[k]) {
          const w = faces[m];
          if (m === f.index || !e2.smooth || !w.n || Math.abs(w.n[along]) > 1e-6) continue;
          const det = f.n[p] * w.n[q] - f.n[q] * w.n[p], [a, b] = [f, w].map((x) => x.n[p] * x.pts[0][p] + x.n[q] * x.pts[0][q]);
          if (Math.abs(det) < 0.05) continue;
          const at = [...t];
          at[p] = (a * w.n[q] - b * f.n[q]) / det; at[q] = (f.n[p] * b - w.n[p] * a) / det;
          if (Math.hypot(at[p] - t[p], at[q] - t[q]) < 2.5 * g.radius) return at;
        }
      }
      return t;
    };
    for (const x of f.pts.filter((t, n) => f.pts.findIndex((s) => near(s[p], t[p]) && near(s[q], t[q])) === n).map(sharp)) { place(view, p, x[p], x[q], { wall: true }); place(view, q, x[q], x[p], { wall: true }); }
  }
  for (const f of faces) if (!claimed.has(f.index)) unsaid.add(f.type === 'SPHERE' ? 'sphere' : 'curved');

  // ---- where they lie: from the zero, what lies the same on both sides of the middle as one size
  const rows = new Map();
  for (const q of places) {
    const k = knots[q.axis], key = `${q.view} ${q.axis}`;
    if (k.tied(q.v)) {
      // (where a slot lies is read beside its words: when only another view says it, or a size of something else, it stands here once more, in brackets)
      if (q.here && !near(q.v, k.datum) && !places.some((p) => p.told && p.view === q.view && p.axis === q.axis && near(p.v, q.v)) && !items.some((p) => p.view === q.view && p.kind === 'dist' && p.axis === q.axis && near(p.a, Math.min(q.v, k.datum)) && near(p.b, Math.max(q.v, k.datum)))) dist(q.view, q.axis, k.datum, q.v, k.middle ? [mid[other(q.view, q.axis)], mid[other(q.view, q.axis)]] : [box.min[other(q.view, q.axis)], box.max[other(q.view, q.axis)]], q.o, { ref: true, here: true });
      continue;
    }
    q.told = true;
    const twin = k.middle && places.find((p) => p !== q && p.view === q.view && p.axis === q.axis && p.of === q.of && !!p.wall === !!q.wall && near(p.v + q.v, 2 * k.datum) && !near(p.v, q.v) && !k.tied(p.v));
    k.tie(q.v);
    if (twin) { k.tie(twin.v); twin.told = true; }
    if (!rows.has(key)) rows.set(key, []);
    // (of all that lie at this place, the line begins at the outermost)
    const span = (p) => places.filter((x) => x.view === p.view && x.axis === p.axis && near(x.v, p.v) && !!x.wall === !!p.wall).reduce((s, x) => [Math.min(s[0], ...x.o), Math.max(s[1], ...x.o)], [Infinity, -Infinity]);
    rows.get(key).push({ ...q, o: span(q), twin: twin ? { v: twin.v, o: span(twin) } : null });
  }
  for (const list of rows.values()) {
    const { view, axis } = list[0], k = knots[axis], b = other(view, axis), edge = [box.min[b], box.max[b]];
    if (list.length <= LINEAR) { for (const q of list) if (q.twin) dist(view, axis, q.v, q.twin.v, q.o, q.twin.o, { sym: true }); else dist(view, axis, k.datum, q.v, k.middle ? [mid[b], mid[b]] : edge, q.o, { from: true }); continue; }
    const at = list.flatMap((q) => [{ v: q.v, o: q.o }, ...(q.twin ? [q.twin] : [])]).sort((p, q) => p.v - q.v);
    items.push({ id: id(`${view} row ${AXES[axis]}`), kind: 'row', view, axis, at: [...at, { v: k.datum, o: k.middle ? [mid[b], mid[b]] : edge, zero: true }].sort((p, q) => p.v - q.v).map((q) => ({ ...q, text: q.zero ? '0' : say(q.v - k.datum) })) });
  }

  // ---- what is engraved: as it is drawn, and a word on how. Texts of one height and depth are said once, one or two of them with what they say
  const marked = new Map();
  for (const m of solid.engravings) {
    const face = faceOf(solid.turn(dirOf(m.face))), view = VIEW[face];
    if (!view) continue;
    const { rows: turn } = setupFrame({ face: m.face, origin: 'model' }, solid.part.bounds), z = m.z, k = solid.units === 'mm' ? 1 / 25.4 : 1, put = (x, y) => solid.put([0, 1, 2].map((i) => turn[0][i] * x + turn[1][i] * y + turn[2][i] * z)), text = !!m.height;
    const strokes = m.strokes.map((s) => s.map((p, n) => ({ p: put(p[0], p[1]), ...(n && p.length > 4 ? { c: put(p[2], p[3]), way: p[4] } : {}) }))), how = `${text ? `${say(m.height * k)} HIGH ` : ''}↧${say(m.depth * k)}${m.kind === 'carve' ? ' MAX' : ''}`, key = `${view} ${m.kind === 'carve'} ${text} ${how}`;
    if (!strokes.some((s) => s.length)) continue;
    if (!marked.has(key)) marked.set(key, { view, how, text, verb: m.kind === 'carve' ? 'CARVE' : 'ENGRAVE', list: [] });
    marked.get(key).list.push({ strokes, name: String(m.text || '').replace(/^"(.*)"$/, '$1') });
  }
  for (const { view, how, text, verb, list } of marked.values()) {
    for (const part of text && list.length < 3 ? list.map((q) => [q]) : [list]) {
      const strokes = part.flatMap((q) => q.strokes), right = strokes.flat().map((q) => q.p).reduce((a, b) => (dot(VIEWS[view].u, b) > dot(VIEWS[view].u, a) ? b : a)), lines = part.length === 1 && text ? [`${verb} "${part[0].name}"`.slice(0, 60), how] : text ? [`${verb} ${part.length} TEXTS AS DRAWN`, how] : [`${verb} ${counted(part.map((q) => q.name))} AS DRAWN`.slice(0, 60), `${how}, SEE THE PROGRAM`];
      note(view, 'mark', lines, [{ p: right, r: 0 }], { strokes, ...(text ? { words: part.map((q) => q.strokes.length) } : {}) });
    }
  }
  if (solid.broken) notes.push(`Break sharp edges ${say(solid.broken)} × 45°`);
  const open = [];
  if (unsaid.has('slant') || unsaid.has('curved') || unsaid.has('sphere') || unsaid.has('cone')) open.push('Slanted or curved surfaces without a size: as in the 3D model (STEP)');

  // ---- the views it needs, and a section where something is hidden
  const used = new Set(items.map((q) => q.view));
  for (const t of tables) used.add(t.view);
  const views = ['top', 'front', ...(used.has('left') === used.has('right') ? [sideFor()] : used.has('left') ? ['left'] : ['right']), ...['left', 'right', 'back', 'bottom'].filter((v) => used.has(v))].filter((v, i, all) => all.indexOf(v) === i);
  // (a size that is said in another place already isn't said once more in brackets)
  const said = (q) => q.kind === 'dist' && q.ref && !q.here && items.some((p) => p !== q && p.kind === 'dist' && !p.ref && p.axis === q.axis && near(p.a, q.a) && near(p.b, q.b));
  for (const q of items.filter(said)) items.splice(items.indexOf(q), 1);
  return { views, datum, from, items, tables, circles, notes, open, holes, pockets, section: sectionOf(solid, holes, pockets), units, top: box.max[2] };

  function sideFor(sees = {}) { return sees['-X'] && !sees['+X'] ? 'left' : sees['+X'] && !sees['-X'] ? 'right' : o.angle === 'first' ? 'left' : 'right'; }
  function on3(q, [x, y], r) { const p = [...q.at], [a, b] = across(q.axis); p[a] = x; p[b] = y; return { p, r }; }
  /** "8 shapes" and "1 shape" are 9 of them */
  function counted(names) { const m = names.map((t) => /^(\d+) (line|shape)s?$/i.exec(t)); if (m.some((q) => !q || q[2].toLowerCase() !== m[0][2].toLowerCase())) return names.join(', ').toUpperCase(); const n = m.reduce((s, q) => s + Number(q[1]), 0); return `${n} ${m[0][2]}${n === 1 ? '' : 's'}`.toUpperCase(); }
  function edgeOf(q) { const l = q.box; return [l[1], (l[2] + l[3]) / 2]; }
}

/** the ball a round face belongs to, from its own places: {c: its middle, r, hollow: the metal is outside of it}, or null */
function ballOf(solid, f) {
  // |p|^2 = 2 c.p + (r^2 - |c|^2): four unknowns, least squares; counted from its first place
  const o = f.pts[0], m = Array.from({ length: 4 }, () => new Array(5).fill(0));
  for (const p of f.pts) { const q = p.map((v, i) => v - o[i]), row = [2 * q[0], 2 * q[1], 2 * q[2], 1, dot(q, q)]; for (let a = 0; a < 4; a++) for (let b = 0; b < 5; b++) m[a][b] += row[a] * row[b]; }
  for (let a = 0; a < 4; a++) {
    let k = a;
    for (let b = a + 1; b < 4; b++) if (Math.abs(m[b][a]) > Math.abs(m[k][a])) k = b;
    [m[a], m[k]] = [m[k], m[a]];
    if (Math.abs(m[a][a]) < 1e-12) return null;
    for (let b = 0; b < 4; b++) if (b !== a) { const v = m[b][a] / m[a][a]; for (let c = a; c < 5; c++) m[b][c] -= v * m[a][c]; }
  }
  const [x, y, z, w] = m.map((q, a) => q[4] / q[a]), r = Math.sqrt(w + x * x + y * y + z * z), c = [x + o[0], y + o[1], z + o[2]];
  if (!(r > 0) || f.pts.some((p) => Math.abs(Math.hypot(...p.map((v, i) => v - c[i])) - r) > 1e-3 + 1e-3 * r)) return null;
  const t = 9 * f.t0, p = [0, 3, 6].map((q) => [solid.tri[t + q], solid.tri[t + q + 1], solid.tri[t + q + 2]]), a = p[1].map((v, i) => v - p[0][i]), b = p[2].map((v, i) => v - p[0][i]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return { c, r, hollow: dot(n, c.map((v, i) => v - p[0][i])) > 0 };
}
/** round walls that are no holes, those round one axis together: [{axis, c, r, hole, full, corner: it runs smoothly into what is beside it, faces, lo, hi, middle: which way it lies from its middle, sees}] */
function roundsOf(solid, claimed) {
  const out = [], smooth = new Map();
  for (const e of solid.edges) if (e.smooth && e.k === 'line') for (const k of e.faces) smooth.set(k, (smooth.get(k) || 0) + 1);
  for (const f of solid.faces) {
    if (!f.axis || claimed.has(f.index)) continue;
    const axis = axisOf(f.axis.slice(3));
    if (axis < 0) continue;
    const c = f.axis.slice(0, 3), [i, j] = across(axis), was = out.find((q) => q.axis === axis && q.hole === f.hole && near(q.r, f.radius) && near(q.c[i], c[i]) && near(q.c[j], c[j]) && f.lo[axis] < q.hi + SAME && f.hi[axis] > q.lo - SAME);
    if (was) { was.pts.push(...f.pts); was.faces.push(f.index); was.lo = Math.min(was.lo, f.lo[axis]); was.hi = Math.max(was.hi, f.hi[axis]); } else out.push({ axis, c, r: f.radius, hole: f.hole, pts: [...f.pts], faces: [f.index], lo: f.lo[axis], hi: f.hi[axis] });
  }
  for (const q of out) {
    const [i, j] = across(q.axis), a = [0, 0, 0];
    a[q.axis] = 1;
    q.full = gapRound(q.pts, q.c, a) <= 60;
    q.corner = !q.full && q.faces.reduce((n, k) => n + (smooth.get(k) || 0), 0) >= 2;
    const m = [i, j].map((x) => q.pts.reduce((s, p) => s + p[x] - q.c[x], 0)), l = Math.hypot(...m) || 1;
    // (which way: the point of the arc's own middle)
    q.middle = [0, 0, 0];
    q.middle[i] = m[0] / l; q.middle[j] = m[1] / l;
    const p = [0, 1, 2].map((x) => (x === q.axis ? (q.lo + q.hi) / 2 : q.c[x] + q.middle[x] * (q.r + (q.hole ? -0.002 : 0.002)))), high = dirOf(['+X', '+Y', '+Z'][q.axis]);
    q.sees = Object.fromEntries([['+', high], ['-', high.map((v) => -v)]].map(([s, d]) => [`${s}${AXES[q.axis]}`, openTo(solid, p, faceOf(d))]));
    delete q.pts;
  }
  return out;
}

/** the circle that a cone ends in at this height: {c: its middle on the two other axes, r}, r 0 at its point; null: it is none all the way round */
function ringAt(f, a, h, some = () => true) {
  const [i, j] = across(a), all = f.pts.filter((p) => near(p[a], h) && some(p)).map((p) => [p[i], p[j]]);
  if (!all.length) return null;
  const p = all[0], far = (q) => all.reduce((m, x) => (Math.hypot(x[0] - q[0], x[1] - q[1]) > Math.hypot(m[0] - q[0], m[1] - q[1]) ? x : m)), q = far(p);
  if (Math.hypot(q[0] - p[0], q[1] - p[1]) < SAME) return { c: p, r: 0 };
  const s = all.reduce((m, x) => { const d = (y) => Math.abs((q[0] - p[0]) * (y[1] - p[1]) - (q[1] - p[1]) * (y[0] - p[0])); return d(x) > d(m) ? x : m; }), D = 2 * (p[0] * (q[1] - s[1]) + q[0] * (s[1] - p[1]) + s[0] * (p[1] - q[1])), sq = (x) => x[0] * x[0] + x[1] * x[1];
  if (Math.abs(D) < 1e-9) return null;
  const c = [(sq(p) * (q[1] - s[1]) + sq(q) * (s[1] - p[1]) + sq(s) * (p[1] - q[1])) / D, (sq(p) * (s[0] - q[0]) + sq(q) * (p[0] - s[0]) + sq(s) * (q[0] - p[0])) / D], r = Math.hypot(p[0] - c[0], p[1] - c[1]);
  if (all.some((x) => !near(Math.hypot(x[0] - c[0], x[1] - c[1]), r))) return null;
  const t = all.map((x) => Math.atan2(x[1] - c[1], x[0] - c[0])).sort((x, y) => x - y);
  return Math.max(t[0] + 2 * Math.PI - t[t.length - 1], ...t.slice(1).map((v, k) => v - t[k])) < 1.1 ? { c, r } : null;
}
/** does a round face look at its own middle? */
function inwards(solid, f, a) {
  const [i, j] = across(a), c = [i, j].map((x) => (f.lo[x] + f.hi[x]) / 2), t = 9 * f.t0, p = [0, 3, 6].map((k) => [0, 1, 2].map((x) => solid.tri[t + k + x])), u = p[1].map((v, x) => v - p[0][x]), w = p[2].map((v, x) => v - p[0][x]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], m = p[0].map((v, x) => (v + p[1][x] + p[2][x]) / 3);
  return n[i] * (m[i] - c[0]) + n[j] * (m[j] - c[1]) < 0;
}
/** a cone's height along its axis and how much wider it gets, or null: its axis is none of the part's */
function coneOf(solid, f) {
  for (const a of [2, 0, 1]) {
    let lo = Infinity, hi = -Infinity;
    for (let t = f.t0; t < f.t0 + f.t; t++) {
      const p = [0, 3, 6].map((k) => [0, 1, 2].map((x) => solid.tri[9 * t + k + x])), u = p[1].map((v, x) => v - p[0][x]), w = p[2].map((v, x) => v - p[0][x]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
      if (l < 1e-10) continue;
      lo = Math.min(lo, n[a] / l);
      hi = Math.max(hi, n[a] / l);
    }
    if (hi - lo < 0.04 && Math.abs(hi) < 0.999) { const leg = f.hi[a] - f.lo[a], s = Math.abs(hi + lo) / 2; return { leg, wide: leg * s / Math.sqrt(1 - s * s), axis: a, hole: inwards(solid, f, a) }; }
  }
  return null;
}

/** holes that lie evenly on a circle: {c, r, first: the angle of the first one}, or null. Four in a square are a square, unless something round has the same middle */
function circleOf(list, [i, j], rounds) {
  const n = list.length;
  if (n < 3) return null;
  const c = [i, j].map((a) => list.reduce((s, h) => s + h.at[a], 0) / n), at = list.map((h) => [h.at[i] - c[0], h.at[j] - c[1]]), r = at.reduce((s, p) => s + Math.hypot(...p), 0) / n;
  if (r < 0.01 || !at.every((p) => near(Math.hypot(...p), r, 6e-4))) return null;
  const t = at.map((p) => (Math.atan2(p[1], p[0]) * 180 / Math.PI + 360) % 360).sort((a, b) => a - b), step = 360 / n, e = Math.max(0.05, 6e-4 / r * 60);
  if (!t.every((a, k) => near(a, t[0] + k * step, 2 * e))) return null;
  const first = near(t[0], step, 2 * e) ? 0 : t[0] < 2 * e ? 0 : t[0], middle = rounds.some((q) => q.axis === [0, 1, 2].find((a) => a !== i && a !== j) && !list.some((h) => h.at === q.c) && near(q.c[i], c[0], 6e-4) && near(q.c[j], c[1], 6e-4));
  if (n === 4 && !middle && !near(first, 0, e)) return null;
  if (n === 3 && !middle && !near(t[0] % 30, 0, e) && !near(t[0] % 30, 30, e)) return null;
  // (one that lies straight up, down or to a side is seen as it is)
  return { c, r, n, first: t.some((a) => near(a % 90, 0, 2 * e) || near(a % 90, 90, 2 * e)) ? 0 : first };
}

/** Where a cut through the part shows most of what is hidden inside it: {view, axis, at}, or null when there is nothing to show. It goes through the middle of the main bore or of the most hollows, and
 *  keeps off the sides of the others: a hole that is cut beside its middle looks like a smaller one, and one that is only grazed like a crack */
export function sectionOf(solid, holes, pockets) {
  const bores = holes.filter((h) => h.axis === 2), wide = (h) => Math.max(...h.levels.map((l) => Math.max(l.r, l.thread && l.thread.major ? l.thread.major / 2 : 0))), sizes = [...bores.map(wide), ...pockets.filter((p) => p.axis === 2 && p.kind === 'round').map((p) => p.r)].sort((a, b) => b - a), most = sizes[0] || 0, second = sizes.find((r) => r < most - SAME) || 0, open = Math.max(0, ...pockets.filter((p) => p.axis === 2 && p.kind !== 'round').map((p) => Math.min(p.box[1] - p.box[0], p.box[3] - p.box[2]))), main = (r) => (r > most - SAME && most > 1.3 * second && 2 * most > 0.35 * open ? 4 : 0);          // (a small hole beside a wide pocket is no main bore)
  let best = null;
  for (const [axis, view] of [[1, 'front'], [0, 'right']]) {
    const [lo, hi] = [solid.box.min[axis], solid.box.max[axis]], mid = (lo + hi) / 2;
    const all = [...bores.map((h) => ({ c: h.at[axis], half: wide(h), round: true, worth: h.thru === 'all' && h.levels.length === 1 ? 0.4 : 2, main: main(wide(h)) })), ...pockets.filter((p) => p.axis === 2).map((p) => { const [a, b] = axis ? [p.box[2], p.box[3]] : [p.box[0], p.box[1]]; return { c: (a + b) / 2, half: (b - a) / 2, round: p.kind === 'round', worth: p.thru ? 1 : 2.5, main: p.kind === 'round' ? main(p.r) : 0 }; })];
    // (a round one in its middle, a pocket well inside of its walls)
    const gives = (q, c, more) => { const d = Math.abs(q.c - c) / q.half; return q.round ? (d < 0.05 ? q.worth + more * q.main : d < 0.5 ? -0.5 : d < 1.08 ? -3 : 0) : d < 0.8 ? q.worth + more * q.main : d < 1.01 ? -2 : 0; };
    for (const c of [mid, ...all.map((q) => q.c)]) {
      // (the main bore counts, but a plain hole right through alone is nothing to cut a part for)
      const less = 0.3 * Math.abs(c - mid) / (hi - lo) + (axis ? 0 : 0.2), worth = all.reduce((s, q) => s + gives(q, c, 1), 0) - less;
      if (all.reduce((s, q) => s + gives(q, c, 0), 0) - less > 1.5 && (!best || worth > best.worth + 1e-9)) best = { view, axis, at: c, worth, letter: 'A' };
    }
  }
  return best;
}
