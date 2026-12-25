// draw_layout.js - a part's drawing on its paper: how big the page and the scale have to be, where each view goes, the dimension lines in rows, the notes beside
// their view with a leader each, tables, the section, the isometric picture and the title block, so that nothing lies on anything else. What there is to draw comes
// from draw_views.js, which sizes from draw_sizes.js; draw_out.js makes a picture or a file of it. No page here (tested with node --test).
// Everything on the paper is millimetres from its lower left corner; a piece is {k: 'line', a, b} | {k: 'arc', c, r, a0, a1} | {k: 'poly', pts, fill} | {k: 'text', at, text, cap, turn, anchor}, with the layer it belongs to.
import { VIEWS, viewOf, seenFrom, hatch, on2, dot } from './draw_views.js';
import { sizesOf, lengthWords } from './draw_sizes.js';
import { linesFor } from '../part_says.js';
import { placeNotes } from './draw_notes.js';

const CAP = 2.5, SMALL = 2.1, ROW = 7, OFF = 8, GAP = 1.2, TIP = 2.6, LINE = 1.62;          // height of the letters, from one dimension line to the next, the first one's distance from the view, an arrow, from line to line
const TAU = 2 * Math.PI, MM = 25.4, MARK = 'the mark of the section';
export const PAGES = {
  letter: { name: 'Letter', w: 279.4, h: 215.9, kin: 'us' }, tabloid: { name: '11 × 17', w: 431.8, h: 279.4, kin: 'us' }, c: { name: '17 × 22', w: 558.8, h: 431.8, kin: 'us' }, d: { name: '22 × 34', w: 863.6, h: 558.8, kin: 'us' },
  a4: { name: 'A4', w: 297, h: 210, kin: 'iso' }, a3: { name: 'A3', w: 420, h: 297, kin: 'iso' }, a2: { name: 'A2', w: 594, h: 420, kin: 'iso' }, a1: { name: 'A1', w: 841, h: 594, kin: 'iso' },
};
const SCALES = { us: [10, 4, 2, 1, 1 / 2, 1 / 4, 1 / 8, 1 / 16, 1 / 32], iso: [10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50] };
export const scaleWords = (s) => (s >= 1 ? `${+s.toFixed(3)}:1` : `1:${+(1 / s).toFixed(3)}`);

// ------------------------------------------------------------------ letters
const WIDE = { ' ': 278, '.': 278, ',': 278, ':': 278, ';': 278, '/': 278, '-': 333, '(': 333, ')': 333, '[': 278, ']': 278, '"': 355, "'": 191, '°': 400, '×': 584, '−': 584, '+': 584, '±': 584, '=': 584, '#': 556, '%': 889, '&': 667, '@': 1015, '–': 556, I: 278, J: 500, L: 556, F: 611, T: 611, Z: 611, M: 833, W: 944, G: 778, O: 778, Q: 778, C: 722, D: 722, H: 722, N: 722, R: 722, U: 722, i: 222, j: 222, l: 222, f: 278, t: 278, r: 333, m: 833, w: 722, c: 500, k: 500, s: 500, v: 500, x: 500, y: 500, z: 500 };
/** the signs of a drawing are drawn, not typed: many fonts lack them. Each as lines in a box one letter high; w: how wide it is */
export const SIGNS = {
  '⌀': { w: 1.22, arcs: [[0.55, 0.5, 0.42]], lines: [[[0.18, -0.12], [0.92, 1.12]]] },
  '↧': { w: 1.05, lines: [[[0.1, 1], [0.8, 1]], [[0.45, 1], [0.45, 0.05]], [[0.2, 0.42], [0.45, 0.02], [0.7, 0.42]]] },
  '⌴': { w: 1.3, lines: [[[0.12, 0.85], [0.12, 0.1], [1.02, 0.1], [1.02, 0.85]]] },
  '⌵': { w: 1.3, lines: [[[0.12, 0.85], [0.57, 0.08], [1.02, 0.85]]] },
};
/** how wide a text is, in millimetres, a little more than that so that another font fits as well */
export function textWidth(text, cap = CAP) { let w = 0; for (const c of String(text)) w += SIGNS[c] ? SIGNS[c].w * cap : (WIDE[c] ?? (c >= 'A' && c <= 'Z' ? 667 : 556)) / 716 * cap * 1.03; return w; }

// ------------------------------------------------------------------ boxes [x0, y0, x1, y1]
export const overlap = (a, b, e = 0) => a[0] < b[2] + e && a[2] > b[0] - e && a[1] < b[3] + e && a[3] > b[1] - e;
const around = (list) => list.reduce((s, b) => [Math.min(s[0], b[0]), Math.min(s[1], b[1]), Math.max(s[2], b[2]), Math.max(s[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
/** does a straight line go through a box? */
export function crosses(p, q, b) {
  let [t0, t1] = [0, 1];
  for (const a of [0, 1]) { const d = q[a] - p[a]; if (Math.abs(d) < 1e-9) { if (p[a] <= b[a] || p[a] >= b[a + 2]) return false; continue; } const s = [(b[a] - p[a]) / d, (b[a + 2] - p[a]) / d].sort((x, y) => x - y); t0 = Math.max(t0, s[0]); t1 = Math.min(t1, s[1]); }
  return t0 < t1 - 1e-9;
}
/** places as near as can be to where they want to be, in their order and with room between: want: [{at, size}] in rising order */
export function spread(want) {
  const heaps = [];
  let sum = 0;
  want.forEach((q, i) => {
    const lead = i ? sum + (want[i - 1].size + q.size) / 2 : 0;
    sum = lead;
    heaps.push({ from: i, n: 1, s: q.at - lead });
    while (heaps.length > 1 && heaps.at(-2).s / heaps.at(-2).n > heaps.at(-1).s / heaps.at(-1).n) { const b = heaps.pop(), a = heaps.at(-1); a.n += b.n; a.s += b.s; }
  });
  const out = [];
  let lead = 0;
  for (const h of heaps) for (let i = h.from; i < h.from + h.n; i++) { if (i) lead += (want[i - 1].size + want[i].size) / 2; out.push(h.s / h.n + lead); }
  return out;
}

const line = (a, b, layer = 'dim') => ({ k: 'line', a, b, layer }), arrow = (p, d) => { const n = [-d[1], d[0]], q = (t, s) => [p[0] - t * d[0] + s * n[0], p[1] - t * d[1] + s * n[1]]; return { k: 'poly', pts: [p, q(TIP, 0.42), q(TIP, -0.42)], fill: true, layer: 'dim' }; };
const text = (at, t, more = {}) => ({ k: 'text', at, text: t, cap: CAP, turn: 0, anchor: 'start', layer: 'text', ...more });
const BALL = 2.5, ball = (c, no) => [{ k: 'arc', c, r: BALL, a0: 0, a1: TAU, layer: 'dim' }, text([c[0], c[1] - 0.95], String(no), { cap: 1.9, anchor: 'middle' })];
/** moved by so much, turned by a quarter first when it is said */
export function shifted(p, [dx, dy]) { const m = (q) => [q[0] + dx, q[1] + dy]; return p.k === 'line' ? { ...p, a: m(p.a), b: m(p.b) } : p.k === 'arc' ? { ...p, c: m(p.c) } : p.k === 'poly' ? { ...p, pts: p.pts.map(m) } : { ...p, at: m(p.at) }; }

// ------------------------------------------------------------------ one view with all that stands round it
/** what the lines of a view look like on the paper */
const laid = (q, put, M, layer) => (q.k === 'line' ? { k: 'line', a: put(q.a), b: put(q.b), layer } : q.k === 'arc' ? { ...q, c: put(q.c), r: q.r * M, layer } : { k: 'poly', pts: q.pts.map(put), layer });

/** dimension lines in rows on one side of a view. Everything here is [along, away from the view]; at(along, away) puts it on the paper.
 *  list: [{q, lo, hi: along, from: [how far inside the view each begins], w: of its text}], first: how far the first row is away, clash(q, away): something stands already where this one would */
function rowsOf(list, first, clash) {
  const done = [], comes = list.flatMap((d) => [d.lo, d.hi]), hits = (x, [p, q]) => x > p - 0.9 && x < q + 0.9;
  for (const d of [...list].sort((a, b) => Number(!!a.q.all) - Number(!!b.q.all) || (a.hi - a.lo) - (b.hi - b.lo) || a.lo - b.lo)) {
    const { lo, hi, w } = d, long = hi - lo, mid = (lo + hi) / 2, out = long < 2.6 * TIP, room = (long - w) / 2 - 1, beside = w / 2 + (out ? TIP + 1.5 : 1.5), places = [];
    // over the middle of its line, or a little beside it, or past one of its ends
    if (room >= 0) for (let e = 0; e <= room; e += 1.5) places.push(mid + e, ...(e ? [mid - e] : []));
    for (let e = 0; e < 14; e += 2) places.push(hi + beside + e, lo - beside - e);
    places.push(Math.max(...comes) + w / 2 + 1.5, Math.min(...comes) - w / 2 - 1.5);
    const at = places.map((c) => { const t = [c - w / 2, c + w / 2]; return { c, t, all: [Math.min(lo - (out ? TIP + 1.5 : 0), t[0]), Math.max(hi + (out ? TIP + 1.5 : 0), t[1])], free: comes.every((x) => Math.abs(x - lo) < 1e-6 || Math.abs(x - hi) < 1e-6 || !hits(x, t)) }; });
    // first where no other size's line comes out of the view, then where at least none does by now; how=2: it can't be helped
    let best = null;
    for (const how of [0, 1, 2]) {
      const some = at.filter((q) => (how ? true : q.free));
      for (let row = 0; row < 40 && !best; row++) best = some.filter(({ t, all }) => done.every((o) => (o.row === row ? all[0] > o.all[1] + 2 || all[1] < o.all[0] - 2 : how > 1 || (o.row < row ? !hits(lo, o.t) && !hits(hi, o.t) : !hits(o.lo, t) && !hits(o.hi, t)))) && (how > 1 || !clash({ lo, hi, t, all }, first + row * ROW))).map((q) => ({ ...q, row }))[0] || null;
      if (best) break;
    }
    done.push(Object.assign(d, best, { out, away: first + best.row * ROW }));
  }
  return done;
}
function drawRow(d, at, turn, numbered) {
  const { lo, hi, away, t, out, from } = d, k = [], up = (a) => away + a, dir = (s) => { const [p, q] = [at(0, 0), at(s, 0)]; return [q[0] - p[0], q[1] - p[1]]; };
  for (const [x, f] of [[lo, from[0]], [hi, from[1]]]) k.push(line(at(x, f + GAP), at(x, up(1.4))));
  k.push(line(at(Math.min(lo - (out ? TIP + 1.5 : 0), t[0] < lo ? t[0] : Infinity), away), at(Math.max(hi + (out ? TIP + 1.5 : 0), t[1] > hi ? t[1] : -Infinity), away)), arrow(at(lo, away), dir(out ? 1 : -1)), arrow(at(hi, away), dir(out ? -1 : 1)));
  // the text stands over its line as one reads it: from below, or from the right
  const foot = at((t[0] + t[1]) / 2, away), lift = 0.9, p = turn ? [foot[0] - lift, foot[1]] : [foot[0], foot[1] + lift], own = textWidth(d.q.text), full = t[1] - t[0], s = -full / 2, start = turn ? [p[0], p[1] + s] : [p[0] + s, p[1]];
  k.push(text(start, d.q.text, { turn }));
  if (numbered) k.push(...ball(turn ? [start[0] - CAP / 2, start[1] + own + 1 + BALL] : [start[0] + own + 1 + BALL, start[1] + CAP / 2], numbered));
  const box = turn ? [p[0] - CAP - 0.3, p[1] - full / 2, p[0] + 0.3, p[1] + full / 2] : [p[0] - full / 2, p[1] - 0.3, p[0] + full / 2, p[1] + CAP + 0.3];
  return { prims: k, boxes: [box] };
}

/** One view of the drawing: {name, prims, items: [{id, prims, boxes, axis}], own: [0, 0, w, h], box: with all round it}. o: {scale, hidden, moved, number(id)}; cut: a section's {view, at, letter} */
function blockOf(solid, sizes, name, o, cut = null) {
  const view = VIEWS[name], seen = viewOf(solid, name, cut ? { at: dot(view.w, [0, 1, 2].map((a) => (a === cut.axis ? cut.at : 0))) } : null), M = MM * o.scale, [x0, y0, x1, y1] = seen.box, W = (x1 - x0) * M, H = (y1 - y0) * M;
  const put = (p) => [(p[0] - x0) * M, (p[1] - y0) * M], put3 = (p) => put(on2(view, p)), prims = [], items = [], blocks = [], nums = o.number || (() => 0);
  for (const q of seen.lines) if (!q.hidden || o.hidden !== false) prims.push(laid(q, put, M, q.hidden ? 'hidden' : 'visible'));
  if (cut) {
    for (const [a, b] of hatch(seen.pieces, 2.2 / M)) prims.push({ ...line(put(a), put(b), 'hatch') });
    for (const q of seen.cut) prims.push(laid(q, put, M, 'cut'));
  }
  if (name === 'iso') {
    // (engraved lines on the sides that are seen, as far as nothing stands before them)
    for (const q of sizes.items) if (q.strokes && dot(view.w, VIEWS[q.view].w) > 0.1) for (const s of q.strokes) for (const p of stroke(s, (v) => v, VIEWS[q.view].w.findIndex((v) => v))) { const on = p.k === 'line' ? [p.a, p.b] : p.pts; for (let i = 1; i < on.length; i++) if (seenFrom(solid, name, on[i - 1]) && seenFrom(solid, name, on[i])) prims.push(line(put3(on[i - 1]), put3(on[i]), 'mark')); }
    return { name, prims, items, own: [0, 0, W, H], box: [0, 0, W, H] };
  }
  const uA = view.u.findIndex((v) => v), vA = view.v.findIndex((v) => v), wA = view.w.findIndex((v) => v);

  // ---- middles: of holes and of what is round, and of the whole part when the sizes count from there
  const middle = (p, q) => prims.push(line(p, q, 'center')), marked = new Set();
  const rounds = [...sizes.holes.filter((h) => h.axis >= 0).map((h) => ({ axis: h.axis, at: h.at, r: Math.max(...h.levels.map((l) => l.r)), h })), ...sizes.items.filter((q) => q.kind === 'note' && q.of === 'round').flatMap((q) => q.at.map((s) => ({ axis: VIEWS[q.view].w.findIndex((v) => v), at: s.p, r: s.r }))), ...sizes.pockets.filter((p) => p.kind === 'round').map((p) => ({ axis: p.axis, at: p.at, r: p.r }))];
  for (const { axis, at, r, h } of rounds) {
    const c = put3(at), e = r * M;
    if (e < 0.5) continue;
    if (axis === wA) {
      const key = c.map((v) => v.toFixed(1)).join(' '), l = e + Math.min(2, 0.6 + 0.35 * e);
      if (h && view.w[wA] > 0 !== /\+/.test(h.face) && h.thru !== 'all') continue;
      if (h && cut && h.thru !== 'all' && Math.abs(h.at[wA] - cut.at) > h.depth) continue;             // (it ends before the cut)
      if (!marked.has(key)) { middle([c[0] - l, c[1]], [c[0] + l, c[1]]); middle([c[0], c[1] - l], [c[0], c[1] + l]); marked.add(key); }
      const t = h && !cut && h.levels.find((q) => q.thread);
      if (t && t.thread.major / 2 * M > e + 0.15) prims.push({ k: 'arc', c, r: t.thread.major / 2 * M, a0: 0.35, a1: 0.35 + 0.75 * TAU, layer: 'thread' });
    } else if (h) {
      if (cut && Math.abs(at[wA] - cut.at) > 0.02 + 0.9 * r) continue;
      const s = Math.sign([1, 1, 1][axis]) * (/\+/.test(h.face) ? 1 : -1), a = [...at], b = [...at], end = s > 0 ? solid.box.min[axis] : solid.box.max[axis];
      b[axis] = h.thru === 'all' ? end : at[axis] - s * h.depth;
      const [p, q] = [put3(a), put3(b)], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, d = [(q[0] - p[0]) / L * 1.5, (q[1] - p[1]) / L * 1.5];
      middle([p[0] - d[0], p[1] - d[1]], [q[0] + d[0], q[1] + d[1]]);
    }
  }
  if (!cut) {
    const m = put3(sizes.datum);
    if (sizes.from[uA] === 'middle') middle([m[0], -3], [m[0], H + 3]);
    if (sizes.from[vA] === 'middle') middle([-3, m[1]], [W + 3, m[1]]);
    for (const c of sizes.circles) if (c.view === name) prims.push({ k: 'arc', c: put3(c.c), r: c.r * M, a0: 0, a1: TAU, layer: 'center' });
  }
  const box = () => around([[0, 0, W, H], ...blocks, ...items.flatMap((q) => q.boxes), ...items.flatMap((q) => q.prims.flatMap(ends)), ...prims.filter((q) => q.k === 'arc' && q.layer === 'center').map((q) => around(stepsOf(q).map((p) => [...p, ...p])))]);
  if (cut) { const says = `SECTION ${cut.letter}–${cut.letter}`, half = Math.max(W, textWidth(says, 2.8)) / 2; blocks.push([W / 2 - half, -7, W / 2 + half, 0]); prims.push(text([W / 2, -6], says, { anchor: 'middle', cap: 2.8 })); return { name: 'section', prims, items, own: [0, 0, W, H], box: box() }; }

  // ---- the dimension lines: those along the paper over the view from above and under the others, those up the paper on its left. Places in a row of their own on the other side
  const mine = sizes.items.filter((q) => q.view === name), across = (a) => Math.abs(view.u[a]) > 0.5, over = name === 'top';
  const section = sizes.section && (sizes.section.axis === uA || sizes.section.axis === vA) && ((name === 'top') || (name === 'front' && sizes.section.axis === 2)) ? sizes.section : null, upright = section && section.axis === uA;
  const ordV = mine.some((q) => q.kind === 'row' && !across(q.axis)), sides = { u: [], v: [] };
  for (const q of mine.filter((x) => x.kind === 'dist')) {
    const h = across(q.axis), s = h ? 0 : 1, coord = (v, oo) => { const p = [0, 0, 0]; p[q.axis] = v; const b = h ? vA : uA; p[b] = oo; return put3(p); };
    const end = (v, oo) => { const p = oo.map((x) => coord(v, x)), o2 = p.map((x) => x[1 - s]); return { at: p[0][s], in: h ? (over ? H - Math.max(...o2) : Math.min(...o2)) : ordV ? W - Math.max(...o2) : Math.min(...o2) }; };
    const [a, b] = [end(q.a, q.oa), end(q.b, q.ob)].sort((p, r) => p.at - r.at), no = nums(q.id);
    sides[h ? 'u' : 'v'].push({ q, lo: a.at, hi: b.at, from: [-a.in, -b.in], w: textWidth(q.text) + (no ? 2 * BALL + 1.4 : 0), no });
  }
  const at = { u: over ? (x, y) => [x, H + y] : (x, y) => [x, -y], v: ordV ? (x, y) => [W + y, x] : (x, y) => [-y, x] };
  for (const q of mine.filter((x) => x.kind === 'row')) {
    const h = across(q.axis), s = h ? 0 : 1, no = nums(q.id), cap = 2.3, pts = q.at.map((e) => { const ps = e.o.map((oo) => { const p = [0, 0, 0]; p[q.axis] = e.v; p[h ? vA : uA] = oo; return put3(p); }), o2 = ps.map((x) => x[1 - s]); return { at: ps[0][s], in: h ? (over ? Math.min(...o2) : H - Math.max(...o2)) : Math.min(...o2), text: e.text, no: no && !e.zero ? no.shift() : 0 }; }).sort((a, b) => a.at - b.at);
    const to = spread(pts.map((e) => ({ at: e.at, size: Math.max(cap + 1.3, e.no ? 2 * BALL + 0.6 : 0) }))), away = h ? (over ? (x, y) => [x, -y] : (x, y) => [x, H + y]) : (x, y) => [-y, x], first = section && (upright === h) ? 5 : 2.5, k = [], boxes = [];
    pts.forEach((e, i) => {
      const t = to[i], w = textWidth(e.text, cap);
      k.push(line(away(e.at, -e.in + GAP), away(e.at, first)), line(away(e.at, first), away(t, first + 4)), line(away(t, first + 4), away(t, first + 6)));
      const near = away(t, first + 7), far = away(t, first + 7 + w);
      if (h) { const low = Math.min(near[1], far[1]); k.push(text([t + cap / 2, low], e.text, { turn: 90, cap })); boxes.push([t - cap / 2 - 0.2, low, t + cap / 2 + 0.2, low + w]); } else { k.push(text([far[0], t - cap / 2], e.text, { cap })); boxes.push([far[0], t - cap / 2 - 0.2, near[0], t + cap / 2 + 0.2]); }
      if (e.no) { const c = away(t, first + 8 + w + BALL); k.push(...ball(c, e.no)); boxes.push([c[0] - BALL, c[1] - BALL, c[0] + BALL, c[1] + BALL]); }
    });
    items.push({ id: q.id, axis: h ? 'u' : 'v', prims: k, boxes });
  }

  // (what stands on one side keeps clear of what reaches round the corner from the other)
  for (const s of ['u', 'v']) {
    const there = [...items], boxes = there.flatMap((q) => q.boxes), lines = there.flatMap((q) => q.prims.filter((p) => p.k === 'line')), boxAt = ([p, q], lo, hi) => { const [x, y] = [at[s](p, lo), at[s](q, hi)]; return [Math.min(x[0], y[0]), Math.min(x[1], y[1]), Math.max(x[0], y[0]), Math.max(x[1], y[1])]; };
    const clash = ({ lo, hi, t, all }, away) => { const b = boxAt(t, away, away + CAP + 1.4), bar = boxAt(all, away - 0.5, away + 0.5), out = [lo, hi].map((x) => boxAt([x - 0.4, x + 0.4], 0.5, away)); return boxes.some((q) => overlap(q, b, 0.8) || overlap(q, bar, 0.4) || out.some((o2) => overlap(q, o2, 0.4))) || lines.some((q) => crosses(q.a, q.b, b)); };
    for (const d of rowsOf(sides[s], OFF + (section && (s === 'u') === upright ? 3.5 : 0), clash)) items.push({ id: d.q.id, axis: s, ...drawRow(d, at[s], s === 'v' ? 90 : 0, d.no) });
  }

  // ---- where the section is cut
  if (section) {
    const p = [0, 0, 0];
    p[section.axis] = section.at;
    const c = put3(p)[upright ? 0 : 1], turnUp = dot(VIEWS[section.view].w, upright ? view.u : view.v) < 0 ? 1 : -1, busy = [...items.filter((q) => q.axis === (upright ? 'u' : 'v')).flatMap((q) => q.prims.filter((k) => k.k === 'line').map((k) => k.a[upright ? 0 : 1]))], pl = (x, y) => (upright ? [y, x] : [x, y]), L = upright ? H : W;
    for (const [e, s] of [[0, -1], [L, 1]]) {
      const tip = e + s * 4.2;
      prims.push(...[line(pl(e + s * 0.8, c), pl(tip, c), 'cutline'), line(pl(tip, c), pl(tip, c + turnUp * 4), 'dim'), arrow(pl(tip, c + turnUp * 4.6), upright ? [turnUp, 0] : [0, turnUp])].map((p) => ({ ...p, of: MARK })));
      // the letter where no line comes out of the view
      const spots = [-turnUp * 2.6, -turnUp * 4, turnUp * 7, -turnUp * 5.5, turnUp * 8.5], free = spots.find((d) => busy.every((b) => Math.abs(b - c - d) > 1.9)) ?? spots[0], at2 = pl(tip, c + free);
      prims.push(text([at2[0], at2[1] - 1.4], section.letter, { anchor: 'middle', cap: 2.8, of: MARK }));
      blocks.push([at2[0] - 1.6, at2[1] - 1.8, at2[0] + 1.6, at2[1] + 1.8]);
    }
    prims.push(line(pl(0.8, c), pl(L - 0.8, c), 'cutline2'));
  }

  // ---- what is engraved, as it is; the letters of each text have a box that lines keep out of
  const written = [], ink = (q) => { const pts = []; for (const s of q.strokes) for (const p of stroke(s, put3)) { prims.push({ ...p, of: q.id }); pts.push(...stepsOf(p)); } return pts; };
  for (const q of mine.filter((x) => x.strokes)) {
    if (!q.words) { ink(q); continue; }
    let n = 0;
    q.words.forEach((many, k) => { const pts = q.strokes.slice(n, n + many).flatMap((s) => stroke(s, put3).flatMap((p) => { prims.push({ ...p, of: q.id, word: k }); return stepsOf(p); })); n += many; if (pts.length) written.push({ q, k, pts, box: around(pts.map((p) => [...p, ...p])) }); });
  }

  // ---- letters beside the holes that are in the table
  const table = sizes.tables.find((t) => t.view === name), tags = [];
  if (table) {
    // (each has a box it belongs to: its hole's or its pocket's)
    const boxFor = (q) => { if (q.hole) { const c = put3(q.at), e = Math.max(...q.hole.levels.map((l) => l.r)) * M; return [c[0] - e, c[1] - e, c[0] + e, c[1] + e]; } const [i, j] = [0, 1, 2].filter((x) => x !== wA), l = q.pocket.box, p = [0, 1].map((k) => { const v = [0, 0, 0]; v[i] = l[k]; v[j] = l[2 + k]; return put3(v); }); return [Math.min(p[0][0], p[1][0]), Math.min(p[0][1], p[1][1]), Math.max(p[0][0], p[1][0]), Math.max(p[0][1], p[1][1])]; };
    const own = table.rows.map(boxFor), holes = [...own.filter((_b, k) => table.rows[k].hole), ...rounds.filter((q) => q.axis === wA && !q.h).map((q) => { const c = put3(q.at), e = q.r * M; return [c[0] - e, c[1] - e, c[0] + e, c[1] + e]; })], outlines = [...prims.filter((q) => q.layer === 'visible'), { k: 'arc', c: put3(sizes.datum), r: 1.6 }];      // (and the ring at the zero)
    const thin = [...prims.filter((q) => q.k === 'line' && /^c(enter|utline2)$/.test(q.layer)), ...items.flatMap((q) => q.prims.filter((k) => k.k === 'line'))], apart = (b, p) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[2]), Math.max(b[1] - p[1], 0, p[1] - b[3]));
    const met = (q, b) => (q.k === 'line' ? crosses(q.a, q.b, b) : q.k === 'arc' && (() => { const ds = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map((p) => Math.hypot(p[0] - q.c[0], p[1] - q.c[1])); return apart(b, q.c) < q.r && Math.max(...ds) > q.r; })());
    const there = [...blocks, ...items.flatMap((q) => q.boxes)];
    for (const [k, r] of table.rows.entries()) {
      const e = own[k], c = [(e[0] + e[2]) / 2, (e[1] + e[3]) / 2], full = textWidth(r.tag, SMALL), high = SMALL, tries = [];
      if (e[2] - e[0] > full + 1.5 && e[3] - e[1] > high + 1.5) for (const y of [0, 0.15, -0.15, 0.25, -0.25, 0.38, -0.38]) for (const x of [0, 0.25, -0.25]) { const m = [c[0] + x * (e[2] - e[0] - full - 1), c[1] + 1.3 * y * (e[3] - e[1] - high - 1)]; tries.push({ m, far: Math.abs(y) + Math.abs(x) - (r.pocket ? 2 : 0) }); }
      for (const far of [0.7, 2, 3.5, 6]) for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const f = r.hole && x && y ? 0.72 : 1; tries.push({ m: [c[0] + x * (f * (e[2] - e[0]) / 2 + far + full / 2), c[1] + y * (f * (e[3] - e[1]) / 2 + far + high / 2)], far }); }
      let best = null;
      for (const { m, far } of tries) {
        const b = [m[0] - full / 2, m[1] - high / 2, m[0] + full / 2, m[1] + high / 2], mine2 = apart(b, c);
        const bad = 100 * tags.filter((q) => overlap(q, b, 0.4)).length + 40 * holes.filter((q) => overlap(q, b, 0.1) && !(q[0] <= b[0] && q[1] <= b[1] && q[2] >= b[2] && q[3] >= b[3] && Math.hypot((q[0] + q[2]) / 2 - c[0], (q[1] + q[3]) / 2 - c[1]) < 0.1)).length + (b[0] < -6 || b[1] < -6 || b[2] > W + 6 || b[3] > H + 6 ? 60 : b[0] < 0.5 || b[1] < 0.5 || b[2] > W - 0.5 || b[3] > H - 0.5 ? 18 : 0) + 100 * there.filter((q) => overlap(q, b, 0.4)).length + 12 * outlines.filter((q) => met(q, b)).length + 3 * thin.filter((q) => crosses(q.a, q.b, b)).length + 15 * own.filter((q, i) => i !== k && r.hole && apart(b, [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2]) < mine2 + 0.8).length + far;
        if (!best || bad < best.bad - 1e-9) best = { bad, b };
      }
      tags.push(best.b);
      // (one that found no room near its hole, or stands as near to another one, has a thin line to its own)
      const b = best.b, to = [Math.min(Math.max(c[0], b[0] - 0.3), b[2] + 0.3), Math.min(Math.max(c[1], b[1] - 0.3), b[3] + 0.3)], gapTo = (q) => Math.hypot(Math.max(q[0] - b[2], 0, b[0] - q[2]), Math.max(q[1] - b[3], 0, b[1] - q[3])), gap = gapTo(e), long = Math.hypot(to[0] - c[0], to[1] - c[1]), stop = r.hole ? (e[2] - e[0]) / 2 : 0;
      const lead = gap > 0 && long > stop + 0.6 && (gap > 2.2 || own.some((q, i) => i !== k && gapTo(q) < gap + 0.3)) ? [line(to, [c[0] + (to[0] - c[0]) * stop / long, c[1] + (to[1] - c[1]) * stop / long])] : [];
      items.push({ id: `tag ${r.tag}`, tag: true, prims: [text([b[0], b[1]], r.tag, { cap: SMALL }), ...lead], boxes: [b] });
    }
  }

  // ---- notes: one under the other to the right of the view, each with a line to what it is about
  const notes = mine.filter((q) => q.kind === 'note');
  // (thin lines stop before letters and go on behind them)
  if (written.length || tags.length) {
    const words = [...written.map((w) => w.box), ...tags].map((b) => [b[0] - 0.6, b[1] - 0.6, b[2] + 0.6, b[3] + 0.6]);
    for (const q of items) if (!q.tag) { const more = []; q.prims = q.prims.map((p, i) => { if (p.k !== 'line' || (q.boxes.length < 2 && i > 1)) return p; const k = pastWords(p, words); if (k.length < 2 && k[0] === p) return p; more.push(...k.slice(0, -1).map((x) => ({ ...x, still: true }))); return k.length ? k.at(-1) : { ...p, a: p.b }; }); q.prims.push(...more); }
    const all = prims.splice(0);
    prims.push(...all.flatMap((p) => (p.k === 'line' && /^c(enter|utline2)$/.test(p.layer) ? pastWords(p, words) : [p])));
  }
  // (and the circles that holes lie on: before the letters of the section as well)
  const letters = [...tags, ...items.filter((q) => !q.tag).flatMap((q) => q.boxes), ...prims.filter((p) => p.k === 'text' && p.of === MARK).map((p) => { const w = textWidth(p.text, p.cap) / 2; return [p.at[0] - w, p.at[1], p.at[0] + w, p.at[1] + p.cap]; })].map((b) => [b[0] - 0.6, b[1] - 0.6, b[2] + 0.6, b[3] + 0.6]);
  if (letters.length) { const all = prims.splice(0); prims.push(...all.flatMap((p) => (p.k === 'arc' && p.layer === 'center' ? roundWords(p, letters) : [p]))); }
  if (notes.length) {
    const visible = prims.filter((p) => p.layer === 'visible'), list = notes.map((q) => {
      const no = nums(q.id), w = Math.max(...q.lines.map((t, i) => textWidth(t) + (no && !i ? 2 * BALL + 1.4 : 0))), h = q.lines.length * CAP * LINE, own = written.flatMap((x, k) => (x.q === q ? [k] : []));
      // where its line may end: at a round one all round, on an arc where one is seen, at engraved letters at their ends
      let spots = q.at.map((s) => {
        const c = put3(s.p), r = s.r * M;
        if (r < 0.6) return { p: [c[0] + 0.7 * r, c[1] + 0.7 * r] };
        if (!s.turn || q.of === 'round') return { c, r };
        const v = on2(view, s.turn), a0 = Math.atan2(v[1], v[0]), arcs = visible.filter((p) => p.k === 'arc' && Math.abs(p.r - r) < 0.05 && Math.hypot(p.c[0] - c[0], p.c[1] - c[1]) < 0.05), on = [0, 0.25, -0.25, 0.5, -0.5, 0.9, -0.9, 1.3, -1.3].map((t) => a0 + t).filter((a, i) => !i || arcs.some((p) => { const t = ((a - p.a0) % TAU + TAU) % TAU; return t < p.a1 - p.a0; }));
        return { c, r, on };
      });
      if (q.strokes) spots = (own.length ? own.map((k) => written[k].pts) : [q.strokes.flatMap((s) => s.map((p) => put3(p.p)))]).flatMap((pts) => [[1, 0], [1, 0.6], [1, -0.6], [0, 1], [0, -1], [-1, 0]].map((d) => ({ p: pts.reduce((a, b) => (b[0] * d[0] + b[1] * d[1] > a[0] * d[0] + a[1] * d[1] + 1e-6 ? b : a)), out: d })));
      // (of very many alike those on the right, the highest and the lowest are enough)
      if (spots.length > 12) { const at = (t) => t.p || t.c, by = (f) => [...spots].sort((a, b) => f(at(b)) - f(at(a))), some = [...by((p) => p[0]).slice(0, 8), ...by((p) => p[1]).slice(0, 2), ...by((p) => -p[1]).slice(0, 2)]; spots = spots.filter((t) => some.includes(t)); }
      return { q, no, w, h, first: h / 2 - CAP * LINE / 2, spots, own };
    });
    const right = ordV && sides.v.length ? Math.max(...items.filter((q) => q.axis === 'v').flatMap((q) => q.boxes.map((b) => b[2]))) + 4 : W + (section && !upright ? 12 : 8), straight = (l) => prims.filter((p) => p.k === 'line' && l.test(p.layer)).map((p) => [p.a, p.b, p.layer === 'visible']);
    const placed = placeNotes(list, right, { boxes: [...blocks, ...items.filter((q) => !q.tag).flatMap((q) => q.boxes)], words: written.map((w) => w.box), tags, marks: prims.filter((p) => p.of === MARK && p.k !== 'text').map((p) => (p.k === 'line' ? [p.a, p.b] : [p.pts[0], p.pts[1]])),
      rounds: visible.filter((p) => p.k === 'arc' && p.a1 - p.a0 > TAU - 0.05 && p.r > 0.4), lines: straight(/^(center|cutline2|visible|hidden)$/), sizes: items.filter((q) => !q.tag).flatMap((q) => q.prims.filter((p) => p.k === 'line').map((p) => [p.a, p.b])) }), { X } = placed;
    placed.notes.forEach(({ y, tip: a, elbow: b }, i) => {
      const { q, no, h, w } = list[i], d = [a[0] - b[0], a[1] - b[1]], L = Math.hypot(...d) || 1, top = y + h / 2, k = [line(a, b), line(b, [X - 0.8, b[1]]), arrow(a, [d[0] / L, d[1] / L])];
      q.lines.forEach((t, j) => k.push(text([X, top - (j + 1) * CAP * LINE + (CAP * LINE - CAP) / 2], t)));
      if (no) k.push(...ball([X + textWidth(q.lines[0]) + 1.4 + BALL, top - CAP * LINE / 2], no));
      items.push({ id: q.id, note: true, tip: a, elbow: b, prims: k, boxes: [[X, y - h / 2 - 0.2, X + w, y + h / 2 + 0.2]] });
    });
  }
  // ---- its name: right under it, where nothing else is
  const label = view.name.toUpperCase(), wide = textWidth(label, SMALL) / 2 + 1, stand = [...blocks, ...items.flatMap((q) => q.boxes)], thin2 = [...prims.filter((p) => p.k !== 'text' && p.layer !== 'visible' && p.layer !== 'hidden'), ...items.flatMap((q) => q.prims.filter((p) => p.k === 'line'))].map(stepsOf);
  // (and under the sizes that stand below the view)
  let low = Math.min(-2, ...items.filter((q) => q.axis === 'u').flatMap((q) => q.boxes).filter((b) => b[3] < 0).map((b) => b[1] - 2.2));
  for (const q of [...stand].sort((p, r) => r[3] - p[3])) if (overlap(q, [W / 2 - wide, low - SMALL - 1, W / 2 + wide, low + 1.8])) low = q[1] - 2.2;
  for (let n = 0; n < 200; n++) { const b = [W / 2 - wide, low - SMALL - 0.7, W / 2 + wide, low + 0.7]; if (!stand.some((q) => overlap(q, b)) && !thin2.some((p) => p.some((q, i) => i && crosses(p[i - 1], q, b)))) break; low -= 1; }
  prims.push(text([W / 2, low - SMALL], label, { anchor: 'middle', cap: SMALL, layer: 'names' }));
  blocks.push([W / 2 - wide, low - SMALL - 0.4, W / 2 + wide, low + 0.6]);
  return { name, prims, items, own: [0, 0, W, H], box: box() };
}
/** the straight pieces of a line that keeps out of these boxes, the last one at its end b */
function pastWords(p, boxes) {
  let on = [[0, 1]];
  const d = [p.b[0] - p.a[0], p.b[1] - p.a[1]], L = Math.hypot(...d), at = (t) => [p.a[0] + t * d[0], p.a[1] + t * d[1]];
  for (const b of boxes) {
    if (!crosses(p.a, p.b, b)) continue;
    let [t0, t1] = [0, 1];
    for (const a of [0, 1]) if (Math.abs(d[a]) > 1e-9) { const s = [(b[a] - p.a[a]) / d[a], (b[a + 2] - p.a[a]) / d[a]].sort((x, y) => x - y); t0 = Math.max(t0, s[0]); t1 = Math.min(t1, s[1]); }
    on = on.flatMap(([q, r]) => (t1 <= q || t0 >= r ? [[q, r]] : [[q, t0], [t1, r]].filter(([x, y]) => (y - x) * L > 0.5)));
  }
  return on.length === 1 && on[0][0] === 0 && on[0][1] === 1 ? [p] : on.map(([q, r]) => ({ ...p, a: at(q), b: at(r) }));
}
/** the pieces of a round line that keeps out of these boxes */
function roundWords(p, boxes) {
  const near2 = boxes.filter((b) => b[0] < p.c[0] + p.r && b[2] > p.c[0] - p.r && b[1] < p.c[1] + p.r && b[3] > p.c[1] - p.r), n = Math.max(48, Math.ceil(Math.abs(p.a1 - p.a0) * p.r / 0.3)), at = (i) => p.a0 + (p.a1 - p.a0) * i / n, on = Array.from({ length: n }, (_v, i) => { const a = at(i + 0.5), x = p.c[0] + p.r * Math.cos(a), y = p.c[1] + p.r * Math.sin(a); return !near2.some((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3]); }), out = [];
  if (on.every(Boolean)) return [p];
  for (let i = 0; i < n;) { if (!on[i]) { i += 1; continue; } let j = i; while (j < n && on[j]) j += 1; if ((at(j) - at(i)) * p.r > 0.5) out.push({ ...p, a0: at(i), a1: at(j) }); i = j; }
  return out;
}
/** places along a piece, near enough to each other for a round one */
const stepsOf = (p) => (p.k === 'line' ? [p.a, p.b] : p.k === 'poly' ? p.pts : Array.from({ length: 33 }, (_v, i) => { const a = p.a0 + (p.a1 - p.a0) * i / 32; return [p.c[0] + p.r * Math.cos(a), p.c[1] + p.r * Math.sin(a)]; }));
const ends = (p) => (p.k === 'line' ? [[Math.min(p.a[0], p.b[0]), Math.min(p.a[1], p.b[1]), Math.max(p.a[0], p.b[0]), Math.max(p.a[1], p.b[1])]] : p.k === 'poly' ? [around(p.pts.map((q) => [q[0], q[1], q[0], q[1]]))] : []);
/** the places along an arc of an engraving in the part's own three axes, from a to e: {p, c, way}, in a face across the axis w */
function roundTo(a, e, w) {
  const [i, j] = [0, 1, 2].filter((x) => x !== w), r = Math.hypot(a[i] - e.c[i], a[j] - e.c[j]), t = (p) => Math.atan2(p[j] - e.c[j], p[i] - e.c[i]), way = e.way;
  let d = t(e.p) - t(a);
  if (way > 0) while (d < 1e-6) d += TAU; else while (d > -1e-6) d -= TAU;
  const n = Math.max(2, Math.ceil(Math.abs(d) / TAU * 48));
  return Array.from({ length: n + 1 }, (_v, k) => { const p = [...a], q = t(a) + d * k / n; p[i] = e.c[i] + r * Math.cos(q); p[j] = e.c[j] + r * Math.sin(q); return p; });
}
/** what is engraved, as lines. across: the axis its face lies across, when put leaves it in the part's own three */
function stroke(s, put, across = -1) {
  const out = [];
  for (let i = 1; i < s.length; i++) {
    const [a, b] = [put(s[i - 1].p), put(s[i].p)];
    if (!s[i].c) { out.push(line(a, b, 'mark')); continue; }
    const c = put(s[i].c), r = Math.hypot(a[0] - c[0], a[1] - c[1]);
    // (in the part's own places: it is seen at an angle, and is made of short pieces)
    if (across >= 0) { out.push({ k: 'poly', pts: roundTo(s[i - 1].p, s[i], across), layer: 'mark' }); continue; }
    const t = (p) => Math.atan2(p[1] - c[1], p[0] - c[0]), [p, q] = s[i].way > 0 ? [t(a), t(b)] : [t(b), t(a)], way = ((q - p) % TAU + TAU) % TAU;
    out.push({ k: 'arc', c, r, a0: p, a1: p + (way < 1e-6 ? TAU : way), layer: 'mark' });
  }
  return out;
}

// ------------------------------------------------------------------ tables, title block, words
/** a table: {prims, box, items}; its upper left corner at 0, 0. cols: [{head, w, right}] */
function tableOf(id, cols, rows) {
  const H = 4.6, prims = [], x = [0], cap = SMALL;
  for (const c of cols) x.push(x.at(-1) + c.w);
  const [W, n] = [x.at(-1), rows.length + 1];
  for (let i = 0; i <= n; i++) prims.push(line([0, -i * H], [W, -i * H], i === 1 || !i || i === n ? 'frame' : 'dim'));
  for (const v of x) prims.push(line([v, 0], [v, -n * H], 'dim'));
  const cell = (t, i, k) => prims.push(text([cols[k].right ? x[k + 1] - 1.2 : x[k] + 1.2, -i * H - H / 2 - cap / 2], t, { cap, anchor: cols[k].right ? 'end' : 'start' }));
  cols.forEach((c, k) => cell(c.head, 0, k));
  rows.forEach((r, i) => r.forEach((t, k) => cell(t, i + 1, k)));
  return { prims, items: [], id, own: [0, -n * H, W, 0], box: [0, -n * H, W, 0] };
}
function holeTables(sizes, units, most, nums = null) {
  const out = [];
  for (const t of sizes.tables) {
    const names = t.axes.map((a) => 'XYZ'[a]), names2 = nums ? t.rows.map((r) => String(nums(`tag ${r.tag}`) || '')) : [], numbered = names2.some(Boolean), rows = t.rows.map((r, n) => [r.tag, lengthWords(r.x, units), lengthWords(r.y, units), r.words, ...(numbered ? [names2[n]] : [])]), wide = (k, head) => Math.max(textWidth(head, SMALL), ...rows.map((r) => textWidth(r[k], SMALL))) + 2.8, cols = [{ head: '', w: wide(0, '') }, { head: names[0], w: wide(1, names[0]), right: true }, { head: names[1], w: wide(2, names[1]), right: true }, { head: `SIZE (${VIEWS[t.view].name.toUpperCase()})`, w: wide(3, 'SIZE (BOTTOM)') }, ...(numbered ? [{ head: 'NO.', w: wide(4, 'NO.'), right: true }] : [])];
    for (let i = 0; i < rows.length; i += most) out.push(tableOf(`table ${t.view} ${i / most}`, cols, rows.slice(i, i + most)));
  }
  return out;
}

const TITLE = { w: 172, h: 40 };
/** the title block, its lower right corner at 0, 0 */
function titleOf(o, page, scale, units) {
  const { w, h } = TITLE, t = o.title || {}, prims = [], x = (v) => v - w, box = (a, b, c, d) => prims.push(line([x(a), b], [x(c), b], 'frame'), line([x(c), b], [x(c), d], 'frame'), line([x(c), d], [x(a), d], 'frame'), line([x(a), d], [x(a), b], 'frame'));
  const field = (name, value, a, b, c, d, cap = CAP) => {
    box(a, b, c, d);
    if (name) prims.push(text([x(a) + 1.2, d - 2.7], name, { cap: 1.5, layer: 'names' }));
    let v = String(value ?? ''), k = cap;
    while (k > 1.55 && textWidth(v, k) > c - a - 2.4) k -= 0.1;
    while (v.length > 1 && textWidth(v, k) > c - a - 2.4) v = `${v.slice(0, -2)}…`;
    if (v) prims.push(text([x(a) + 1.2, name ? b + (d - b - 3.2 - k) / 2 : (b + d - k) / 2], v, { cap: k }));
  };
  const head = (t.head || []).filter(Boolean).slice(0, 4), unit = units === 'mm' ? 'mm' : units === 'both' ? 'in [mm]' : 'inch';
  box(0, 24, 62, 40);
  head.forEach((q, i) => { let k = i ? 2 : 3.2; while (k > 1.4 && textWidth(q, k) > 59) k -= 0.1; prims.push(text([x(1.6), 40 - 5 - (i ? 1.2 + i * 3.1 : 0)], q, { cap: k })); });
  if (!head.length) prims.push(text([x(1.2), 37.3], 'MADE BY', { cap: 1.5, layer: 'names' }));
  field('NAME', t.name, 62, 32, 130, 40, 3.4);
  field('NUMBER', t.number, 130, 32, 172, 40, 3);
  field('MATERIAL', t.material, 62, 24, 130, 32);
  field('FINISH', t.finish, 130, 24, 172, 32);
  field('UNLESS GIVEN OTHERWISE', t.tolerance, 0, 16, 90, 24);
  field('SIZES IN', unit, 90, 16, 108, 24);
  field('SCALE', scaleWords(scale), 108, 16, 124, 24);
  field('PAGE', page.name, 124, 16, 143, 24);
  field('REV.', t.rev, 143, 16, 155, 24);
  field('DRAWN', t.drawn, 0, 8, 40, 16);
  field('DATE', t.date, 40, 8, 66, 16);
  field('CHECKED', '', 66, 8, 108, 16);
  field('', 'MADE BY SOFTWARE: CHECK IT AGAINST THE PART', 108, 8, 172, 16, 1.7);
  field('APPROVED BY THE CUSTOMER: NAME, SIGNATURE', '', 0, 0, 130, 8);
  field('DATE', '', 130, 0, 172, 8);
  // from which side the views are seen: the cone of that projection
  box(155, 16, 172, 24);
  const c = o.angle === 'first' ? [168, 159.5] : [159, 167.5], cone = (m, s) => prims.push({ k: 'poly', layer: 'frame', pts: [[x(m - 2.6), 20 - (s > 0 ? 2.4 : 1.2)], [x(m + 2.6), 20 - (s > 0 ? 1.2 : 2.4)], [x(m + 2.6), 20 + (s > 0 ? 1.2 : 2.4)], [x(m - 2.6), 20 + (s > 0 ? 2.4 : 1.2)], [x(m - 2.6), 20 - (s > 0 ? 2.4 : 1.2)]] });
  for (const r of [1.2, 2.4]) prims.push({ k: 'arc', c: [x(c[0]), 20], r, a0: 0, a1: TAU, layer: 'frame' });
  cone(c[1], -1);
  return { prims, items: [], own: [-w, 0, 0, h], box: [-w, 0, 0, h] };
}
/** lines of words, the first one's top at 0, 0; each no wider than most */
function wordsOf(lines, most, cap = SMALL) {
  const out = [], prims = [];
  for (const l of lines) { let now = ''; for (const w of String(l).split(/\s+/)) { if (now && textWidth(`${now} ${w}`, cap) > most) { out.push(now); now = w; } else now = now ? `${now} ${w}` : w; } out.push(now); }
  out.forEach((t, i) => prims.push(text([0, -(i + 1) * cap * LINE + 0.6], t, { cap })));
  const W = Math.max(1, ...out.map((t) => textWidth(t, cap)));
  return { prims, items: [], own: [0, -out.length * cap * LINE, W, 0], box: [0, -out.length * cap * LINE, W, 0] };
}

// ------------------------------------------------------------------ the page
const EDGE = 8, ROOM = 5;
/** the lowest and the first free place for a box of this size: [x, y] of its lower left corner, or null. like: 'right' | 'left' | 'low': which one is taken first */
function freeAt(w, h, taken, page, like) {
  const [x0, y0, x1, y1] = [EDGE + 3, EDGE + 3, page.w - EDGE - 3 - w, page.h - EDGE - 3 - h];
  if (x1 < x0 || y1 < y0) return null;
  const pick = (lo, hi, more) => [...new Set([lo, hi, ...more.filter((v) => v > lo && v < hi)])];
  const xs = pick(x0, x1, taken.flatMap((b) => [b[2] + ROOM, b[0] - ROOM - w])), ys = pick(y0, y1, taken.flatMap((b) => [b[3] + ROOM, b[1] - ROOM - h]));
  let best = null;
  for (const x of xs) for (const y of ys) {
    if (taken.some((b) => overlap([x, y, x + w, y + h], b, ROOM - 0.01))) continue;
    const cost = like === 'low' ? y * 3 + x : like === 'left' ? x + (page.h - y) * 0.5 : (page.w - x) + (page.h - y);
    if (!best || cost < best.cost) best = { cost, at: [x, y] };
  }
  return best && best.at;
}
/** does it begin below the outermost face of its side? */
const deeper = (solid, face, at) => { const v = VIEWS[Object.keys(VIEWS).find((k) => VIEWS[k].face === face)], a = v.w.findIndex((x) => x); return Math.abs(at[a] - (v.w[a] > 0 ? solid.box.max[a] : solid.box.min[a])) > 1e-3; };
/** all on one page at one scale, or null when it does not fit */
function onPage(solid, sizes, o, page, scale) {
  const with2 = { scale, hidden: o.hidden, number: o.number }, once = (key, make) => { const k = `${key} ${scale}`; if (!o.kept.has(k)) o.kept.set(k, make()); return o.kept.get(k); }, blocks = new Map(sizes.views.map((v) => [v, once(v, () => blockOf(solid, sizes, v, with2))])), first = o.angle === 'first';
  const cell = first ? { top: [1, 2], front: [1, 1], bottom: [1, 0], right: [0, 1], left: [2, 1], back: [3, 1] } : { top: [1, 0], front: [1, 1], bottom: [1, 2], right: [2, 1], left: [0, 1], back: [3, 1] };
  // (four views in a row make a long strip with half a page empty under it: the one from behind may go under the last of the others)
  if (o.low) cell.back = [2, 2];
  const use = [...blocks].map(([v, b]) => ({ v, b, col: cell[v][0], row: cell[v][1] }));
  const cols = [...new Set(use.map((q) => q.col))].sort(), rows = [...new Set(use.map((q) => q.row))].sort(), inner = [page.w - 2 * EDGE - 6, page.h - 2 * EDGE - 6];
  // the views of a column share their left end, those of a row their lower one
  const wide = cols.map((c) => { const q = use.filter((x) => x.col === c); return { l: Math.max(...q.map((x) => -x.b.box[0])), r: Math.max(...q.map((x) => x.b.box[2])) }; }), high = rows.map((r) => { const q = use.filter((x) => x.row === r); return { d: Math.max(...q.map((x) => -x.b.box[1])), u: Math.max(...q.map((x) => x.b.box[3])) }; });
  const W = wide.reduce((s, q) => s + q.l + q.r, 0) + ROOM * (cols.length - 1), H = high.reduce((s, q) => s + q.d + q.u, 0) + ROOM * (rows.length - 1);
  if (W > inner[0] || H > inner[1]) return null;
  const title = { ...titleOf(o, page, scale, sizes.units), at: [page.w - EDGE, EDGE], name: 'title' }, moveBox = (b, [x, y]) => [b[0] + x, b[1] + y, b[2] + x, b[3] + y], out = [title], taken = [moveBox(title.box, title.at)];
  // (what a view's notes and lines leave free beside it may be used)
  const parts = (b) => { const own = b.own, all = b.box, rest = b.items.flatMap((q) => q.boxes); return [[all[0], own[1], all[2], own[3]], [own[0], all[1], own[2], all[3]], ...rest.filter((q) => !overlap(q, [own[0], all[1], own[2], all[3]]) && !overlap(q, [all[0], own[1], all[2], own[3]]))].map((q) => [...q]).concat(rest); };
  const tries = o.tight ? [[0, 0, 0], [0.5, 0, 0], [0, 0.35, 0], [0.5, 0.35, 0], [0.3, 0.15, 0]] : [[0.25, 0.3, 14], [0.12, 0.2, 8], [0.05, 0.05, 4]];
  let laid2 = null;
  for (const [fx, fy, more] of tries) {
    const spare = [inner[0] - W, inner[1] - H], gx = cols.length > 1 ? Math.min(more * 1.5, 0.25 * spare[0] / (cols.length - 1)) : 0, gy = rows.length > 1 ? Math.min(more, 0.2 * spare[1] / (rows.length - 1)) : 0;
    const x0 = EDGE + 3 + Math.min(fx * spare[0], 34), y0 = page.h - EDGE - 3 - Math.min(fy * spare[1], 26), xs = [], ys = [];
    let x = x0, y = y0;
    for (const q of wide) { xs.push(x + q.l); x += q.l + q.r + ROOM + gx; }
    for (const q of high) { ys.push(y - q.u); y -= q.u + q.d + ROOM + gy; }
    const some = use.map((q) => ({ ...q.b, name: q.v, at: [xs[cols.indexOf(q.col)], ys[rows.indexOf(q.row)]] }));
    if (some.every((q) => parts(q).every((b) => !overlap(moveBox(b, q.at), taken[0], 1.5)))) { laid2 = some; break; }
  }
  if (!laid2) return null;
  for (const q of laid2) { out.push(q); for (const b of parts(q)) taken.push(moveBox(b, q.at)); }
  const float = (b, name, like, want = null) => {
    const w = b.box[2] - b.box[0], h = b.box[3] - b.box[1], free = want && !taken.some((t) => overlap(moveBox(b.box, want), t, ROOM - 1)) && want[0] + b.box[0] > EDGE + 2 && want[1] + b.box[1] > EDGE + 2 && want[0] + b.box[2] < page.w - EDGE - 2 && want[1] + b.box[3] < page.h - EDGE - 2 ? [want[0] + b.box[0], want[1] + b.box[1]] : freeAt(w, h, taken, page, like);
    if (!free) return false;
    const at = [free[0] - b.box[0], free[1] - b.box[1]];
    out.push({ ...b, name, at });
    taken.push(moveBox(b.box, at));
    return true;
  };
  if (sizes.section) {
    const s = sizes.section, b = once('section', () => blockOf(solid, sizes, s.view, with2, s)), kin = laid2.find((q) => q.name === s.view) || laid2[0], same = laid2.filter((q) => (s.view === 'front' ? q.at[0] === kin.at[0] : q.at[1] === kin.at[1]));
    const want = s.view === 'front' ? [kin.at[0], Math.min(...same.map((q) => q.at[1] + q.box[1])) - ROOM - b.box[3]] : [Math.max(...same.map((q) => q.at[0] + q.box[2])) + ROOM - b.box[0], kin.at[1]];
    if (!float(b, 'section', 'left', want)) return null;
  }
  for (const most of [40, 24, 16, 10]) { const all = holeTables(sizes, sizes.units, most, o.number), was = [out.length, taken.length]; if (all.every((t) => float(t, t.id, 'right'))) break; out.length = was[0]; taken.length = was[1]; if (most === 10) return null; }
  // the words beside the title block, then the picture as big as there is room for it
  const words = ['NOTES', ...(sizes.from.slice(0, 2).every((f) => f === 'middle') ? ['Sizes count from the middle; what lies about a centre line is the same on both sides.'] : sizes.tables.length ? ['X and Y count from the part\'s zero, marked with a ring.'] : []), ...(sizes.holes.some((h) => (h.levels.length > 1 || h.thru !== 'all') && h.axis >= 0 && deeper(solid, h.face, h.at)) || sizes.pockets.some((h) => !h.thru && deeper(solid, h.face, h.at)) ? ['Depths count from the face a hole or pocket begins in.'] : []), ...sizes.notes.map((t) => `${t}.`), ...linesFor(solid.part, sizes.units === 'mm'), ...sizes.open.map((t) => `${t}.`)];
  if (words.length > 1) { let ok = false; for (const most of [page.w - 2 * EDGE - TITLE.w - 12, 70, 50]) if (most > 40 && float(wordsOf(words, Math.min(most, 110)), 'words', 'low')) { ok = true; break; } if (!ok) return null; }
  for (const n of o.notes || []) { const b = wordsOf(String(n.text).split('\n'), 90, CAP); b.items = [{ id: n.id, free: true, prims: b.prims, boxes: [b.box] }]; b.prims = []; if (n.at) out.push({ ...b, name: n.id, at: n.at }); else if (!float(b, n.id, 'low')) out.push({ ...b, name: n.id, at: [EDGE + 6, EDGE + 40] }); }
  let picture = false;
  for (const f of [1.6, 1.3, 1, 0.85, 0.7, 0.55, 0.45, 0.35, 0.27, 0.2]) {
    const b = once(`iso ${f}`, () => blockOf(solid, sizes, 'iso', { ...with2, hidden: false, scale: scale * f })), w = b.box[2];
    if (Math.max(w, b.box[3]) > Math.min(110, page.w * 0.36) && f > 0.21) continue;
    if (Math.max(w, b.box[3]) < 22) break;
    if (float(b, 'iso', 'right')) { picture = true; break; }
  }
  if (!picture) return null;
  return { out, taken };
}

/** what somebody changed on the drawing: sizes left out, others added */
function edited(sizes, o) {
  const out = new Set(o.out || []), more = (o.added || []).filter((q) => q && VIEWS[q.view]).map((q) => (q.kind === 'dist' ? { ...q, value: Math.abs(q.b - q.a), text: lengthWords(Math.abs(q.b - q.a), sizes.units) } : { ...q, lines: q.lines || [`${q.full ? '⌀' : 'R'}${lengthWords(q.full ? 2 * q.r : q.r, sizes.units)}`] }));
  const views = [...sizes.views, ...more.map((q) => q.view).filter((v) => !sizes.views.includes(v))];
  return { ...sizes, all: [...sizes.items, ...more], views: [...new Set(views)], items: [...sizes.items, ...more].filter((q) => !out.has(q.id)), section: o.section === false ? null : sizes.section };
}

/**
 * The drawing of a part, laid out. solid: solidOf(); o: {units, from, angle: 'third' | 'first', page: '' or one of PAGES, scale: 0 or a number, hidden: false: without hidden edges, section: false: without, title: {head: [lines], name, number, material, finish, tolerance, date, drawn, rev},
 *  out: [ids] left out, moved: {id: [mm, mm]}, added: [sizes as in draw_sizes.js], notes: [{id, text, at}], report: true: the sizes are numbered}
 * -> {page: {name, w, h}, scale, units, prims: [pieces of no size], items: [{id, view, prims, boxes, ...}], blocks: [{name, at, own, box}], sizes, list: [{no, id, item, ...}] of a report, small: it is on the biggest page and still did not fit}
 */
export function layDrawing(solid, o = {}) {
  const sizes = edited(sizesOf(solid, o), o), kin = o.page && PAGES[o.page] ? PAGES[o.page].kin : sizes.units === 'mm' ? 'iso' : 'us', all = Object.values(PAGES).filter((p) => p.kin === kin), pages = o.page && PAGES[o.page] ? [PAGES[o.page]] : all;
  const numbers = new Map(), list = [];
  if (o.report) {
    for (const v of sizes.views) {
      for (const q of sizes.items.filter((x) => x.view === v)) if (q.kind === 'row') numbers.set(q.id, q.at.filter((e) => !e.zero).map((e) => { list.push({ no: list.length + 1, id: q.id, item: q, place: e }); return list.length; })); else { list.push({ no: list.length + 1, id: q.id, item: q }); numbers.set(q.id, list.length); }
      for (const t of sizes.tables.filter((x) => x.view === v)) for (const r of t.rows) { list.push({ no: list.length + 1, id: `tag ${r.tag}`, row: r, axes: t.axes, view: v }); numbers.set(`tag ${r.tag}`, list.length); }
    }
  }
  const with2 = { ...o, kept: new Map(), number: (id) => { const n = numbers.get(id); return Array.isArray(n) ? [...n] : n || 0; } }, size = solid.size * MM;
  let best = null, used = null;
  for (const [i, page] of pages.entries()) {
    const list2 = o.scale > 0 ? [o.scale] : SCALES[kin].filter((s) => size * s < page.w && size * s > 8);
    for (const scale of list2) {
      const got = [{}, { tight: true }, ...(sizes.views.includes('back') && sizes.views.some((v) => v === 'left' || v === 'right') ? [{ low: true }, { low: true, tight: true }] : [])].reduce((g, how) => g || onPage(solid, sizes, { ...with2, ...how }, page, scale), null);
      if (!got) continue;
      if (!best || scale > best.scale) { best = { ...got, page, scale }; used = page; }
      break;
    }
    // a bigger page only when the part would be too small to read on this one
    if (best && (size * best.scale >= (sizes.items.length > 14 && !i ? 75 : 50) || i === pages.length - 1)) break;
    if (best && used !== page) break;
  }
  let small = false;
  if (!best) { small = true; const page = pages.at(-1), wide = { ...page, w: page.w * 3, h: page.h * 3 }; for (const scale of o.scale > 0 ? [o.scale] : SCALES[kin].filter((s) => size * s < page.w)) { const got = onPage(solid, sizes, with2, wide, scale); if (got) { best = { ...got, page: { ...wide, name: 'large' }, scale }; break; } } }
  if (!best) return null;
  const { page, scale } = best, prims = [], items = [], ring = (at) => { const r = 1.6; return [{ k: 'arc', c: at, r, a0: 0, a1: TAU, layer: 'dim' }, line([at[0] - 2.4, at[1]], [at[0] + 2.4, at[1]]), line([at[0], at[1] - 2.4], [at[0], at[1] + 2.4])]; };
  prims.push(...[[[EDGE, EDGE], [page.w - EDGE, EDGE]], [[page.w - EDGE, EDGE], [page.w - EDGE, page.h - EDGE]], [[page.w - EDGE, page.h - EDGE], [EDGE, page.h - EDGE]], [[EDGE, page.h - EDGE], [EDGE, EDGE]]].map(([a, b]) => line(a, b, 'frame')));
  const moved = o.moved || {};
  for (const b of best.out) {
    prims.push(...b.prims.map((p) => shifted(p, b.at)));
    const t = sizes.tables.find((q) => q.view === b.name);
    if (t) { const v = VIEWS[b.name], seen = viewOf(solid, b.name).box, d = on2(v, sizes.datum); prims.push(...ring([b.at[0] + (d[0] - seen[0]) * MM * scale, b.at[1] + (d[1] - seen[1]) * MM * scale])); }
    for (const q of b.items) items.push({ ...shiftItem(q, moved[q.id]), view: b.name, prims: (moved[q.id] ? shiftItem(q, moved[q.id]) : q).prims.map((p) => shifted(p, b.at)), boxes: (moved[q.id] ? shiftItem(q, moved[q.id]) : q).boxes.map((x) => [x[0] + b.at[0], x[1] + b.at[1], x[2] + b.at[0], x[3] + b.at[1]]) });
  }
  return { page: { name: page.name, w: page.w, h: page.h }, scale, units: sizes.units, prims, items, blocks: best.out.map((b) => ({ name: b.name, at: b.at, own: b.own, box: b.box, scale })), sizes, list, small };
}

/** One size somewhere else on the paper: its text goes there, and its lines follow. A dimension's line moves away from the view or nearer, and its text along it */
export function shiftItem(q, by) {
  if (!by) return q;
  const [dx, dy] = by, boxes = q.boxes.map((b) => [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]);
  if (q.free || q.tag) return { ...q, prims: q.prims.map((p) => shifted(p, by)), boxes };
  if (q.note) {
    const e = [q.elbow[0] + dx, q.elbow[1] + dy], L = Math.hypot(q.tip[0] - e[0], q.tip[1] - e[1]) || 1, near = (p) => Math.hypot(p[0] - q.elbow[0], p[1] - q.elbow[1]) < 1e-9;
    // (the first piece is the line to it, the third its arrow; when the text went over to the other side, the line begins at its far end)
    const over = e[0] < q.tip[0] - 4 && boxes[0][2] < q.tip[0], from = over ? [boxes[0][2] + 0.8, e[1]] : e;
    return { ...q, elbow: e, boxes, prims: q.prims.flatMap((p, i) => (i === 0 ? [line(q.tip, from)] : i === 1 ? (over ? [] : [shifted(p, by)]) : i === 2 ? [arrow(q.tip, [(q.tip[0] - from[0]) / (over ? Math.hypot(q.tip[0] - from[0], q.tip[1] - from[1]) || 1 : L), (q.tip[1] - from[1]) / (over ? Math.hypot(q.tip[0] - from[0], q.tip[1] - from[1]) || 1 : L)])] : [shifted(p, by)])).filter((p) => p && !near([NaN, NaN])) };
  }
  const s = q.axis === 'u' ? 0 : 1, away = [s ? dx : 0, s ? 0 : dy];
  if (q.prims.length > 8 && q.boxes.length > 1) return { ...q, prims: q.prims.map((p) => (p.still ? p : shifted(p, away))), boxes: q.boxes.map((b) => [b[0] + away[0], b[1] + away[1], b[2] + away[0], b[3] + away[1]]) };
  return { ...q, boxes, prims: q.prims.map((p, i) => {
    if (p.still) return p;                                                                      // (what is left of such a line before engraved letters)
    if (i < 2) return { ...p, b: [p.b[0] + away[0], p.b[1] + away[1]] };                       // from the part to the line
    if (i === 2) { const m = shifted(p, away), t = [boxes[0][s], boxes[0][s + 2]], lo = Math.min(m.a[s], m.b[s], t[0]), hi = Math.max(m.a[s], m.b[s], t[1]); return s ? { ...m, a: [m.a[0], lo], b: [m.a[0], hi] } : { ...m, a: [lo, m.a[1]], b: [hi, m.a[1]] }; }
    return i < 5 ? shifted(p, away) : shifted(p, by);
  }) };
}
