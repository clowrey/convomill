// sheet_flat.js - a bent sheet part laid flat: sheet_metal.py has taken it apart into flats and bends, here they are laid beside each other, each
// bend as long as the shop's K-factor (or its own allowance or deduction) makes it. Then what a laser and a bending brake usually need is checked.
// Lengths are in the part's own units. Pure functions: no page here (test_sheet_flat.mjs).
import { tidy, areaOf, pointsOf, insideOf, halves, far, lengthOf } from '../../planner/read-files/dxf.js';

export const LAYERS = { cut: 'CUT', bend: 'BEND', mark: 'ENGRAVE' };
const rad = Math.PI / 180, sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b, s = 1) => [a[0] + s * b[0], a[1] + s * b[1]], dot = (a, b) => a[0] * b[0] + a[1] * b[1], cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const spin = (p, c, w) => { const [x, y] = sub(p, c), k = Math.cos(w), s = Math.sin(w); return [c[0] + k * x - s * y, c[1] + s * x + k * y]; };
const arc = (a, b, c, w) => ({ a, b, m: spin(a, c, w / 2), c, r: far(a, c), w });

// ------------------------------------------------------------------ how long a bend is in the flat
/** where the line that keeps its length lies in a bend, as a share of the thickness from the inside: usual starting values for bending in air, by how the
 *  radius compares to the thickness (up to 1 x, up to 3 x, more) */
const K = { aluminum: [0.33, 0.40, 0.50], brass: [0.33, 0.40, 0.50], steel: [0.38, 0.43, 0.50], stainless: [0.40, 0.45, 0.50] };
export const usualK = (material, r, t) => (K[material] || K.steel)[r <= t * 1.0001 ? 0 : r <= 3 * t * 1.0001 ? 1 : 2];
/** the two sides of a bend up to where they would meet as a sharp corner, on the outside */
const setback = (b, t) => Math.tan(b.angle * rad / 2) * (b.r + t);
/** how: {k} | {ba: the allowance} | {bd: the deduction}. The length of a bend in the flat: along the line that keeps its length */
export function bendLength(b, t, how) {
  if (how.ba > 0) return how.ba;
  if (how.bd !== undefined) return 2 * setback(b, t) - how.bd;
  return b.angle * rad * (b.r + how.k * t);
}
/** the K-factor that an allowance or a deduction comes to */
export const kOf = (b, t, length) => (length / (b.angle * rad) - b.r) / t;
/** bends of one angle and one radius are one kind: the shop says one thing for all of them */
export const kindOf = (b, per) => `${+b.angle.toFixed(1)}|${+(b.r / per).toFixed(3)}`;

// ------------------------------------------------------------------ laid out
export class CantLay extends Error {}
const OVER = 'Laid flat, the part would lie on top of itself: it can\'t be cut from one sheet';
/** a place: a point p goes to R p + at; R turns by [cos, sin] */
const turned = (m, p) => [m.c * p[0] - m.s * p[1], m.s * p[0] + m.c * p[1]], placed = (m, p) => add(turned(m, p), m.at);

/** the points where an arc reaches furthest right, up, left and down, as far as it goes there */
const tips = (s) => [[1, 0], [0, 1], [-1, 0], [0, -1]].flatMap((d) => { const v = sub(s.a, s.c), w = Math.atan2(cross(v, d), dot(v, d)), turn = 2 * Math.PI; return ((s.w > 0 ? w : -w) + turn) % turn < Math.abs(s.w) ? [add(s.c, d, s.r)] : []; });
/** pieces end to end as loops. Ends closer than near are one point */
function chain(pieces, near) {
  const loops = [], left = pieces.filter((s) => s.a), cells = new Map(), key = (p, i = 0, j = 0) => `${Math.floor(p[0] / near / 4) + i},${Math.floor(p[1] / near / 4) + j}`;
  for (const s of left) for (const p of [s.a, s.b]) { const k = key(p); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s); }
  const used = new Set();
  const next = (p) => { let best = null, d = near; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const s of cells.get(key(p, i, j)) || []) if (!used.has(s)) { const e = Math.min(far(s.a, p), far(s.b, p)); if (e <= d) [best, d] = [s, e]; } return best; };
  for (const first of left) {
    if (used.has(first)) continue;
    used.add(first);
    const loop = [first];
    let at = first.b;
    while (far(at, first.a) > near || loop.length < 2) {
      const s = next(at);
      if (!s) throw new CantLay('Its outline does not close when it is laid flat');
      used.add(s);
      const q = far(s.a, at) <= far(s.b, at) ? s : s.c ? arc(s.b, s.a, s.c, -s.w) : { a: s.b, b: s.a };
      loop.push(q.c ? arc(at, q.b, q.c, q.w) : { a: at, b: q.b });
      at = q.b;
    }
    loop[loop.length - 1] = { ...loop.at(-1), b: first.a };
    loops.push(loop);
  }
  return loops;
}
/** points of a curve through a bend as pieces: straight, one arc, or short lines */
function curve(pts, tol) {
  const a = pts[0], b = pts.at(-1), L = far(a, b), u = sub(b, a);
  if (pts.length < 3 || pts.every((p) => Math.abs(cross(sub(p, a), u)) / (L || 1) < tol)) return [{ a, b }];
  const m = pts[pts.length >> 1], p = sub(m, a), q = sub(b, a), k = 2 * cross(p, q);
  if (Math.abs(k) > 1e-12) {
    const c = [a[0] + (q[1] * dot(p, p) - p[1] * dot(q, q)) / k, a[1] + (p[0] * dot(q, q) - q[0] * dot(p, p)) / k], r = far(a, c);
    if (pts.every((v) => Math.abs(far(v, c) - r) < tol)) { let w = 0; for (let i = 1; i < pts.length; i++) w += Math.atan2(cross(sub(pts[i - 1], c), sub(pts[i], c)), dot(sub(pts[i - 1], c), sub(pts[i], c))); return [arc(a, b, c, w)]; }
  }
  return pts.slice(1).map((v, i) => ({ a: pts[i], b: v }));
}
function crossed(all, tol) {          // two lines of the outlines that cross; all: [[point]]
  const list = all.flatMap((pts, l) => pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; return { a, b, l, i, n: pts.length, lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]) }; })).sort((s, t) => s.lo - t.lo);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].lo < list[i].hi; j++) {
    const s = list[i], t = list[j], gap = Math.abs(s.i - t.i);
    if (s.l === t.l && (gap < 2 || gap === s.n - 1)) continue;
    const u = sub(s.b, s.a), v = sub(t.b, t.a), k = cross(u, v), w = sub(t.a, s.a);
    if (Math.abs(k) < 1e-14) continue;
    const x = cross(w, v) / k, y = cross(w, u) / k, m = tol / (Math.hypot(...u) || 1), q = tol / (Math.hypot(...v) || 1);
    if (x > m && x < 1 - m && y > q && y < 1 - q) return true;
  }
  return false;
}
/** the same, ends that are one point first: beside very short lines the next one is no neighbour */
function closed(pieces, near) {
  for (const e of [near / 100, near / 10]) try { return chain(pieces, e); } catch (x) { if (!(x instanceof CantLay)) throw x; }
  return chain(pieces, near);
}
/** pieces that go on as one made one. (A part with 24 straight sides is not round: it is no picture of a circle here) */
const smooth = (pieces, tol) => { const q = tidy(pieces, tol); return !q.polygon ? q : { pieces: areaOf(pieces) > 0 ? pieces : pieces.map((s) => ({ a: s.b, b: s.a })).reverse() }; };
const boxOf = (pts) => pts.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);

/**
 * The part laid flat.
 * sheet: what look() in sheet_metal.py says; o: {units: 'inch' | 'mm', material, k: one K-factor for all bends, own: {kindOf(): {k} | {ba} | {bd}}, over: seen from the other side,
 *   marks: engraved lines in the part [[x, y, z], ...] of [{n: which way their face looks, lines}]}
 * -> {units, per, t, size: [w, h], loops: [the outline, then its openings: {pieces, round, area, pts, box}], bends: [{n, angle, r, up, length, k, lines: [[a, b]], ...}], marks: [[point]],
 *     sunk, area, flats: where each is, for the way back, over}; a CantLay says why not
 */
export function layFlat(sheet, o) {
  const per = o.units === 'mm' ? 25.4 : 1, near = 6e-4 * per, tol = 1e-4 * per, { t, flats, bends } = sheet;
  const how = bends.map((b) => { const own = (o.own || {})[kindOf(b, per)]; return own || { k: o.k > 0 ? o.k : usualK(o.material, b.r, t) }; });
  const length = bends.map((b, i) => bendLength(b, t, how[i]));
  bends.forEach((b, i) => { const k = kOf(b, t, length[i]); if (!(k > 0 && k < 1)) throw new CantLay(`That can't be the length of a ${+b.angle.toFixed(1)}\u00b0 bend with a radius of ${+b.r.toFixed(4)}: check the numbers of the bends`); });
  // ---- each flat at its place, from the biggest on
  const first = flats.reduce((a, f, i) => (f.area > flats[a].area + 1e-9 ? i : a), 0), at = flats.map(() => null), bend = bends.map(() => null), todo = [first];
  at[first] = { c: 1, s: 0, at: [0, 0] };
  while (todo.length) {
    const i = todo.shift(), M = at[i];
    bends.forEach((b, n) => b.folds.forEach((f) => {
      if (f.flat !== i) return;
      const S = turned(M, f.out).map((v) => v * (f.end ? -1 : 1)), Z = turned(M, f.along), O = add(placed(M, f.at), S, f.end ? -length[n] : 0);
      if (bend[n]) { if (far(bend[n].O, O) > 10 * near || far(bend[n].S, S) > 1e-3) throw new CantLay('It closes on itself, like a tube or a box with joined corners: it has to have an open corner to be cut from a sheet'); return; }
      bend[n] = { S, Z, O };
      for (const g of b.folds) {
        const w = Math.atan2(cross(g.along, Z), dot(g.along, Z)), R = { c: Math.cos(w), s: Math.sin(w), at: [0, 0] }, to = add(O, S, g.end ? length[n] : 0);
        R.at = sub(to, turned(R, g.at));
        if (!at[g.flat]) { at[g.flat] = R; todo.push(g.flat); } else if (far(placed(at[g.flat], g.at), to) > 10 * near || Math.abs(at[g.flat].c - R.c) + Math.abs(at[g.flat].s - R.s) > 1e-3) throw new CantLay('It closes on itself, like a tube or a box with joined corners: it has to have an open corner to be cut from a sheet');
      }
    }));
  }
  if (at.some((m) => !m)) throw new CantLay('Its faces do not hang together');
  // ---- all outlines
  const raw = [], circles = [];
  flats.forEach((f, i) => f.edges.forEach((e) => {
    if (!e.a) circles.push({ c: placed(at[i], e.c), r: e.r });
    else raw.push(e.c ? arc(placed(at[i], e.a), placed(at[i], e.b), placed(at[i], e.c), e.w) : { a: placed(at[i], e.a), b: placed(at[i], e.b) });
  }));
  const inBend = (n, w, z) => add(add(bend[n].O, bend[n].S, w / (bends[n].angle * rad) * length[n]), bend[n].Z, z);
  bends.forEach((b, n) => b.ends.forEach((e) => raw.push(...curve(e.map(([w, z]) => inBend(n, w, z)), tol))));
  // ---- seen from the side where something is engraved, else to which most bends go up, else that has the countersinks; the longer way across
  const ups = bends.filter((b) => b.up).length, marks = [];
  for (const m of o.marks || []) flats.forEach((f, i) => {
    const side = m.n[0] * f.n[0] + m.n[1] * f.n[1] + m.n[2] * f.n[2];
    if (Math.abs(side) < 0.9999) return;
    for (const line of m.lines) {
      const deep = line.map((p) => f.n.reduce((s, v, k) => s + v * (p[k] - f.o[k]), 0));
      if (deep.every((d) => Math.abs(d + (side < 0 ? t : 0)) < near)) marks.push({ back: side < 0, way: m.right ? turned(at[i], [f.u, f.v].map((u) => u.reduce((s, v, k) => s + v * m.right[k], 0))) : [1, 0], line: line.map((p) => placed(at[i], [f.u, f.v].map((u) => u.reduce((s, v, k) => s + v * p[k], 0)))) });
    }
  });
  let over = marks.length ? marks.filter((m) => m.back).length > marks.length / 2 : ups * 2 !== bends.length ? ups < bends.length - ups : (sheet.sunk || []).filter((q) => q.front).length * 2 < (sheet.sunk || []).length;
  if (o.over) over = !over;
  const pts0 = [...raw.flatMap((s) => (s.c ? [s.a, ...tips(s)] : [s.a]).concat([s.b])), ...circles.flatMap((q) => [[q.c[0] - q.r, q.c[1] - q.r], [q.c[0] + q.r, q.c[1] + q.r]])], b0 = boxOf(pts0), stand = b0[3] - b0[1] > (b0[2] - b0[0]) * 1.02;
  // (what is engraved reads from left to right, or upwards)
  const lie = ([a, y]) => { const x = over ? -a : a; return stand ? [-y, x] : [x, y]; }, read = marks.find((m) => m.back === over), w0 = read ? lie(read.way) : [1, 0], half = w0[0] < -1e-6 || (w0[0] < 1e-6 && w0[1] < 0);
  const turn = (p) => (half ? lie(p).map((v) => -v) : lie(p));
  const b1 = boxOf(pts0.map(turn)), go = (p) => sub(turn(p), [b1[0], b1[1]]), way = over ? -1 : 1;
  const loops = [...closed(raw.map((s) => (s.c ? arc(go(s.a), go(s.b), go(s.c), way * s.w) : { a: go(s.a), b: go(s.b) })), near).map((p) => smooth(p, tol)), ...circles.map((q) => ({ round: { c: go(q.c), r: q.r } }))].map((l) => {
    const pieces = l.round ? halves(l.round) : l.pieces, pts = pointsOf(pieces, tol);
    return { pieces, round: l.round || null, area: areaOf(pieces), pts, box: l.round ? [l.round.c[0] - l.round.r, l.round.c[1] - l.round.r, l.round.c[0] + l.round.r, l.round.c[1] + l.round.r] : boxOf(pts) };
  }).sort((p, q) => q.area - p.area);
  if (!loops.length) throw new CantLay('It has no outline');
  if (crossed(loops.map((l) => l.pts), near) || loops.slice(1).some((l) => !insideOf(loops[0].pts, l.pts[0], near)) || loops.slice(1).some((l, i) => loops.slice(1).some((q, j) => i !== j && q.area > l.area && insideOf(q.pts, l.pts[0], near) === 1))) throw new CantLay(OVER);
  const [out, ...holes] = loops, area = out.area - holes.reduce((s, l) => s + l.area, 0);
  // as much as the flats and the bends have: else something lies on something else
  const want = flats.reduce((s, f) => s + f.area, 0) + bends.reduce((s, b, n) => s + length[n] * b.span / (b.angle * rad), 0);
  const round = loops.reduce((s, l) => s + l.pieces.reduce((q, p) => q + lengthOf(p), 0), 0);
  if (Math.abs(area - want) > 1e-4 * want + 0.5 * tol * round) throw new CantLay(OVER);
  // ---- the bend lines, in the middle of each bend, where there is metal
  const list = bends.map((b, n) => {
    const line = (s) => [b.z[0], b.z[1]].map((z) => go(add(add(bend[n].O, bend[n].S, s), bend[n].Z, z))), S = sub(line(length[n])[0], line(0)[0]).map((v) => v / length[n]);
    return { angle: b.angle, r: b.r, up: b.up !== over, length: length[n], k: kOf(b, t, length[n]), kind: kindOf(b, per), from: line(0), to: line(length[n]), across: S, lines: metalOn(line(length[n] / 2), loops), folds: b.folds };
  });
  // what is bent in one stroke is one bend: on one line, of one angle, with an opening between
  const strokes = [];
  list.forEach((b) => {
    const u = sub(b.from[1], b.from[0]), L = Math.hypot(...u) || 1, on = (p) => Math.abs(cross(sub(p, b.from[0]), u)) / L < 10 * near;
    const s = strokes.find((q) => q.up === b.up && Math.abs(q.angle - b.angle) < 0.01 && Math.abs(q.r - b.r) < near && ((q.from.every(on) && q.to.some((p) => dot(sub(p, q.from[0]), sub(b.to[0], b.from[0])) > 0)) || (q.to.every(on) && far(q.across, b.across) > 1)));
    if (s) { s.lines.push(...b.lines); s.parts.push(b); } else strokes.push({ ...b, parts: [b] });
  });
  const order = [...strokes.keys()].sort((a, b) => { const [p, q] = [a, b].map((i) => mid(strokes[i])); return Math.abs(p[0] - q[0]) > near * 20 ? p[0] - q[0] : q[1] - p[1]; });
  order.forEach((i, n) => { strokes[i].n = n + 1; });
  strokes.sort((a, b) => a.n - b.n);
  return { units: o.units, per, t, size: [b1[2] - b1[0], b1[3] - b1[1]], loops, area, bends: strokes, over, stand, marks: marks.filter((m) => m.back === over).map((m) => m.line.map(go)), hiddenMarks: marks.filter((m) => m.back !== over).length,
    sunk: (sheet.sunk || []).map((q) => ({ ...q, at: go(placed(at[q.flat], q.at)), front: q.front !== over })), places: { at, bend, length, go: { over, stand, half, by: [b1[0], b1[1]] } }, flats: flats.map((f) => ({ area: f.area })) };
}
const mid = (b) => { const [p, q] = b.lines[0] || b.from; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
/** the stretches of a line that lie in the sheet */
export function metalOn([a, b], loops) {
  const u = sub(b, a), L = Math.hypot(...u), cut = [0, 1];
  if (!(L > 0)) return [];
  for (const { pts } of loops) pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], v = sub(q, p), k = cross(u, v); if (Math.abs(k) < 1e-14) return; const x = cross(sub(p, a), v) / k, y = cross(sub(p, a), u) / k; if (x > 0 && x < 1 && y >= -1e-9 && y <= 1 + 1e-9) cut.push(x); });
  cut.sort((x, y) => x - y);
  const out = [];
  for (let i = 1; i < cut.length; i++) {
    if ((cut[i] - cut[i - 1]) * L < 1e-6 * L + 1e-9) continue;
    if (!inSheet(loops, add(a, u, (cut[i] + cut[i - 1]) / 2))) continue;
    const from = add(a, u, cut[i - 1]), to = add(a, u, cut[i]), last = out.at(-1);
    if (last && far(last[1], from) < 1e-6 * L + 1e-9) last[1] = to; else out.push([from, to]);
  }
  return out;
}
export const inSheet = ([out, ...holes], p, tol = 1e-9) => insideOf(out.pts, p, tol) === 1 && !holes.some((l) => insideOf(l.pts, p, tol) > 0);

/** a point of the flat (as layFlat() has it) back in the part, on the side that was looked at in sheet: {p: [x, y, z], n: which way the sheet looks there}; null: it is not on the sheet */
export function foldBack(sheet, flat, p) {
  const { at, bend, length, go } = flat.places, [x, y] = add(p, go.by).map((v) => (go.half ? -v : v)), q = go.stand ? [y, -x] : [x, y], w = go.over ? [-q[0], q[1]] : q;
  for (let n = 0; n < sheet.bends.length; n++) {
    const b = sheet.bends[n], { O, S, Z } = bend[n], d = sub(w, O), s = dot(d, S), z = dot(d, Z);
    if (s < 0 || s > length[n] || z < b.z[0] || z > b.z[1]) continue;
    const f = b.folds.find((g) => g.end === 0), F = sheet.flats[f.flat], three = (v, o = [0, 0, 0]) => [0, 1, 2].map((i) => o[i] + F.u[i] * v[0] + F.v[i] * v[1]), a = three(f.along), out = three(f.out), foot = three(f.at, F.o), R = b.up ? b.r : b.r + sheet.t;
    // the axis lies over the line where the bend begins, on the side it turns to
    const to = b.up ? 1 : -1, W = s / length[n] * b.angle * rad, axis = foot.map((v, i) => v + to * F.n[i] * R), up = F.n.map((v) => v * to), rr = up.map((v, i) => -v * Math.cos(W) + out[i] * Math.sin(W));
    return { p: axis.map((v, i) => v + rr[i] * R + a[i] * z), n: rr.map((v) => -to * v), bend: n };
  }
  for (let i = 0; i < at.length; i++) {
    const M = at[i], e = sub(w, M.at), v = [M.c * e[0] + M.s * e[1], -M.s * e[0] + M.c * e[1]], F = sheet.flats[i];
    if (inFlat(sheet, i, v)) return { p: [0, 1, 2].map((k) => F.o[k] + F.u[k] * v[0] + F.v[k] * v[1]), n: F.n, flat: i };
  }
  return null;
}
const outlines = new WeakMap();
function inFlat(sheet, i, v) {
  const f = sheet.flats[i];
  if (!outlines.has(f)) {
    const lines = f.edges.filter((e) => e.a).flatMap((e) => (e.c ? pointsOf([{ ...e, r: far(e.a, e.c) }], 1e-4).concat([e.b]).reduce((l, p, k, all) => (k ? [...l, [all[k - 1], p]] : l), []) : [[e.a, e.b]]));
    for (const b of sheet.bends) for (const g of b.folds) if (g.flat === i) for (const [z0, z1] of g.z) lines.push([add(g.at, g.along, z0), add(g.at, g.along, z1)]);
    outlines.set(f, { lines, circles: f.edges.filter((e) => !e.a) });
  }
  const { lines, circles } = outlines.get(f);
  let hit = false;
  for (const [a, b] of lines) if (a[1] > v[1] !== b[1] > v[1] && v[0] < (b[0] - a[0]) * (v[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  // (a circle may be a hole or the outline: a point in it is on the other side of that)
  for (const q of circles) if (far(q.c, v) < q.r) hit = !hit;
  return hit;
}

// ------------------------------------------------------------------ what the page has of a part (the engine's answer: mill.py's collect())
/** A quick look, without Python: whether a part may well be of sheet metal: {t, bent}, or null. sheet_metal.py then says it for certain */
export function sheetLike(res) {
  const k = res.units === 'mm' ? 25.4 : 1, { verts, tris, faces } = res;
  if (res.laid || res.nest || !faces || !faces.length || faces.length > 4000 || tris.length > 1.5e6) return null;
  const flat = [], round = [];
  let v0 = 0, t0 = 0, total = 0;
  for (const f of faces) {
    const s = [0, 0, 0];
    let own = 0;
    for (let i = t0; i < t0 + f.t; i++) {
      const [a, b, c] = [0, 1, 2].map((q) => (tris[3 * i + q] + v0) * 3), u = [0, 1, 2].map((q) => verts[b + q] - verts[a + q]), v = [0, 1, 2].map((q) => verts[c + q] - verts[a + q]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      own += Math.hypot(...n) / 2;
      n.forEach((x, q) => { s[q] += x / 2; });
    }
    total += own;
    if (f.type === 'PLANE' && own > 0) { const L = Math.hypot(...s) || 1, n = s.map((x) => x / L), p = 3 * v0; flat.push({ n, area: own, at: n[0] * verts[p] + n[1] * verts[p + 1] + n[2] * verts[p + 2] }); }
    if (f.type === 'CYLINDER') round.push(f);
    v0 += f.v;
    t0 += f.t;
  }
  if (!flat.length) return null;
  const base = flat.reduce((a, b) => (b.area > a.area ? b : a));
  let t = Infinity;
  for (const f of flat) { const d = f.n.reduce((s, x, i) => s + x * base.n[i], 0), gap = base.at + f.at; if (d < -1 + 1e-6 && gap > 1e-3 * k && f.area > 0.05 * base.area) t = Math.min(t, gap); }
  if (!(t <= 0.5 * k + 1e-6)) return null;
  const skins = 2 * res.volume / t;
  if (skins > 1.02 * total || skins < 0.5 * total || base.area < 6 * t * t) return null;
  const same = (a, b) => { const d = b.axis.slice(3), v = [0, 1, 2].map((i) => b.axis[i] - a.axis[i]), s = v.reduce((q, x, i) => q + x * a.axis[3 + i], 0); return Math.abs(Math.abs(d.reduce((q, x, i) => q + x * a.axis[3 + i], 0)) - 1) < 1e-5 && Math.hypot(...v.map((x, i) => x - s * a.axis[3 + i])) < 1e-3 * k; };
  return { t, bent: round.some((a) => !a.hole && round.some((b) => b.hole && Math.abs(a.radius - b.radius - t) < 1e-3 * k && same(a, b))) };
}
/** in a few words: 'Sheet part, 0.125 in, 3 bends' */
export const sheetWords = (t, bends, units) => `Sheet part, ${+t.toFixed(units === 'mm' ? 2 : 3)} ${units === 'mm' ? 'mm' : 'in'}${bends === null ? '' : `, ${bends ? `${bends} bend${bends > 1 ? 's' : ''}` : 'flat'}`}`;
// (right and up on each side, as one looks at it: LOOK in mill.py)
const FACE = { '+X': [[0, 0, -1], [0, 1, 0], [1, 0, 0]], '-X': [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], '+Y': [[1, 0, 0], [0, 0, -1], [0, 1, 0]], '-Y': [[1, 0, 0], [0, 0, 1], [0, -1, 0]], '+Z': [[1, 0, 0], [0, 1, 0], [0, 0, 1]], '-Z': [[1, 0, 0], [0, -1, 0], [0, 0, -1]] };
/** what is engraved in a part, as lines in space, for layFlat(). Carved shapes are none: a laser can't cut a V */
export function marksOf(res) {
  return (res.engravings || []).filter((e) => e.kind !== 'carve' && FACE[e.face]).map((e) => {
    const [right, up, n] = FACE[e.face], put = ([x, y]) => [0, 1, 2].map((i) => right[i] * x + up[i] * y + n[i] * e.z);
    return { n, right, lines: e.strokes.map((s) => s.flatMap((q, i) => {
      if (!i || q.length < 5) return [put(q)];
      const [p, c, way] = [s[i - 1], [q[2], q[3]], q[4]], a = sub(p, c), b = sub(q, c);
      let w = Math.atan2(cross(a, b), dot(a, b));
      if (way > 0 && w <= 1e-9) w += 2 * Math.PI; else if (way < 0 && w >= -1e-9) w -= 2 * Math.PI;
      const m = Math.max(1, Math.ceil(Math.abs(w) / 0.2));
      return Array.from({ length: m }, (_v, j) => put(j + 1 === m ? q : spin(p, c, w * (j + 1) / m)));
    })) };
  });
}
