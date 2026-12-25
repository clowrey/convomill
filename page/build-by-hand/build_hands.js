// build_hands.js - a part of Build (build_design.js) put together by hand in the big window: what a press or a pull does to the numbers of its form. In which steps it
// goes, where it catches, what the grips change, which shape a press on the part in 3D means, and going back. Nothing here knows a page: places are in the form's
// own unit, counted as the form counts them, and `px` is how long a pixel is there. The window itself: next_build_big.js. Tests: test_build_hands.mjs.
//   stepAt(form, px, fine)                    the step in which things go at this size of the picture
//   shapeFor(form, tool, a, b, how)           the shape that a press at a, or a pull from a to b, puts there; putAt(): with the lines that show where it caught
//   move(r, i, by, from, how), grab(r, i, id, to, how)   {set: {field: text}, guides}: a drag of a shape, or of one of its grips(r, i)
//   shapeAt(r, p, near), shapeSeen(r, ray, near)   which shape is pressed from above, and in 3D
//   createPast(state)                         going back and forth
import { area, away, boxOf, edgeOf, look, measures, newShape, perInch, pulled, shown, typed } from './build_design.js';
import { changedAt, pulledCorner } from './build_free.js';
import { SEEN, flatSides, fromPart, onPart, wayOn } from './build_sides.js';
import { asksMade, isMade, newMade } from './shapes.js';
import { signOf } from './shapes_signs.js';
import { flatOf, isOwn } from './own_blocks.js';
import { LINE } from '../../planner/letters/sign_text.js';

/** what can be put: [name, words, kind, what is set for it]; one without a kind opens the list that comes with it */
export const TOOLS = [['hole', 'Hole', 'hole', { lay: 'one' }],
  ['holes', 'Row / circle of holes', '', [['row', 'Row of holes', 'hole', { lay: 'row' }], ['circle', 'Circle of holes', 'hole', { lay: 'circle' }], ['grid', 'Rows and columns', 'hole', { lay: 'grid' }], ['corners', 'In the four corners', 'hole', { lay: 'corners' }]]],
  ['pocket', 'Pocket', 'pocket', {}], ['slot', 'Slot', 'slot', {}], ['step', 'Step', 'step', {}], ['pad', 'Raised pad', 'pad', {}], ['text', 'Text', 'text', {}],
  ['more', 'More', '', [['tee', 'T-slot', 'tee', {}], ['vee', 'V groove', 'vee', {}], ['ring', 'Ring groove', 'ring', {}]]]];
/** the ready-made shape that was chosen in the panel: it is put like any other, as the tool 'made' */
let ready = null;
export const holdReady = (row) => { ready = row; };
/** a tool by its name: {id, words, kind, set} */
export function toolOf(id) { if (id === 'made') return ready && { id, words: ready.n, kind: id, set: {}, row: ready }; const q = TOOLS.flatMap((t) => (t[2] ? [t] : t[3])).find((t) => t[0] === id); return q ? { id: q[0], words: q[1], kind: q[2], set: q[3] } : null; }
/** which tool a shape would be put with: for its small sign */
export const toolFor = (s) => (isOwn(s) ? 'made-own' : isMade(s) ? signOf(s.row) : s.kind === 'hole' ? (s.lay === 'one' ? 'hole' : s.lay) : s.kind);
/** the field that matters most in it: the cursor goes there */
export const firstField = (s) => (isMade(s) ? asksMade(null, s)[0].key : s.kind === 'ring' ? 'dia' : s.kind === 'hole' ? { drill: { one: 'dia', row: 'gap', grid: 'gx', circle: 'circle', corners: 'dia' }[s.lay], thread: 'thread', ream: 'fit' }[s.type] || 'screw' : s.kind === 'text' ? 'text' : s.kind === 'tee' ? 'depth' : (s.kind === 'pocket' || s.kind === 'pad') && s.form === 'round' ? 'dia' : 'w');

// ------------------------------------------------------------------ steps
const STEPS = { inch: [1, 0.25, 0.05, 0.01, 0.001], mm: [20, 5, 1, 0.5, 0.1] };
/** 0.05 in or 1 mm; coarser where that can't be told apart on the screen, finer when it is seen big, or `fine` (a key is held) */
export function stepAt(form, px, fine = false) {
  const list = STEPS[form.units] || STEPS.inch;
  let n = 2;
  if (list[2] / px < 2) while (n && list[n] / px < 5) n -= 1; else while (n < 4 && list[n + 1] / px >= 5) n += 1;
  return list[Math.min(4, n + (fine ? 1 : 0))];
}
const snap = (v, step) => (step ? Math.round(v / step) * step : v), hold = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** the way from a to b: along X, Y or 45 degrees when it is nearly that, else in whole degrees. to: where it goes, angle: the same between -90 and 90 */
function wayOf(a, b, fine) {
  const x = b[0] - a[0], y = b[1] - a[1], deg = Math.atan2(y, x) * 180 / Math.PI, near = Math.round(deg / 45) * 45, to = !fine && Math.abs(deg - near) < 5 ? near : Math.round(deg * (fine ? 10 : 1)) / (fine ? 10 : 1);
  return { long: Math.hypot(x, y), to, angle: to > 90 ? to - 180 : to <= -90 ? to + 180 : to };
}
const unit = (deg) => { const a = deg * Math.PI / 180; return [Math.cos(a), Math.sin(a)]; };
const isCorner = (where) => where.includes(' '), isLong = (s) => s.kind === 'tee' || s.kind === 'vee';

// ------------------------------------------------------------------ putting a shape
/** The shape that this tool puts: by a press at a, or by a pull from a to b; null while the plate has no size. how: {step, tol, fine, fixed: a is a place already,
 *  as it was caught when the pull began} */
export const shapeFor = (form, id, a, b = null, how = {}) => putAt(form, id, a, b, how).s;
/** the same with the lines of what was caught: {s, guides}. A press catches where a shape that is moved does: the middle of the plate is not always in a step */
export function putAt(form, id, a, b = null, how = {}) {
  let s = laid(form, id, a, b, how), guides = [];
  if (s && !b && how.tol && s.kind !== 'step' && s.lay !== 'corners') {
    const n = form.shapes.length, r = look({ ...form, shapes: [...form.shapes, s] }), body = r.shapes[n] && bodyOf(r.shapes[n]);
    if (body) { const got = move(r, n, [a[0] - body.at[0], a[1] - body.at[1]], a, how); s = { ...s, ...got.set }; ({ guides } = got); }
  }
  return { s: asDeep(form, s), guides };
}
function asDeep(form, s) {
  if (!s || s.deep !== 'depth' || !form.shapes.length) return s;
  // (in a pocket the plate is thinner: it goes half as deep as there is metal)
  const n = form.shapes.length, r = look({ ...form, shapes: [...form.shapes, s] }), it = r.shapes[n], z = it.items && it.items.length ? Math.max(...it.items.map((q) => q.z)) : 0;
  if (z > 0 && r.wrong.some((q) => q.i === n && q.key === 'depth' && !q.warn)) s.depth = shown((r.plate.T - z) / 2, form);
  return s;
}
function laid(form, id, a, b, { step = 0, fine = false, fixed = false }) {
  const t = toolOf(id), { plate: P } = look({ ...form, shapes: [] });
  if (!t || !P) return null;
  const s = t.row ? newMade(form, t.row, P) : { ...newShape(t.kind, { ...form, shapes: t.kind === 'step' ? form.shapes : [] }), ...t.set }, n = (v) => shown(v, form), num = (key) => typed(s[key], form.units) || 0, on = (p) => p.map((v) => snap(v, step)), least = step || 0.01 * perInch(form);
  const near = [a[0] - P.left, P.right - a[0], a[1] - P.front, P.back - a[1]], room = 2 * Math.min(...near), [x, y] = fixed ? a : on(a), put = (p) => Object.assign(s, { x: n(p[0]), y: n(p[1]) });
  if (t.kind === 'step') return stepFor(form, P, s, a, b, step);
  if (t.row) {
    // (a row or a grid counts from its first hole, but its middle is what is pressed)
    put(b ? on(b) : [x, y]);
    const it = look({ ...form, shapes: [s] }).shapes[0], body = /^(row|grid)$/.test(t.row.t) && bodyOf(it);
    return body ? put([0, 1].map((q) => snap(2 * num(q ? 'y' : 'x') - body.at[q], step))) : s;
  }
  if (isLong(s)) {
    s.way = b && Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]) ? 'y' : 'x';
    return put([x, y]);
  }
  // (a press in the middle of the plate says nothing of how far in they are)
  if (s.lay === 'corners') { const q = b || a, into = (key, k, lo, hi) => { const v = Math.min(q[k] - lo, hi - q[k]); if (b || v < 0.3 * (hi - lo)) s[key] = n(Math.max(least, snap(v, step))); }; into('ix', 0, P.left, P.right); into('iy', 1, P.front, P.back); return s; }
  if (!b) {
    // (beside an edge it is smaller, so that it lies on the plate: but never so small that nobody sees it)
    const fit = (key, r) => { const v = num(key), most = snap(0.8 * r, step); if (v > most && most > 0.3 * v) s[key] = n(most); };
    if (t.kind === 'ring') fit('dia', room); else if (t.kind === 'pocket' || t.kind === 'pad') { fit('w', 2 * Math.min(near[0], near[1])); fit('h', 2 * Math.min(near[2], near[3])); fit('dia', room); } else if (t.kind === 'slot') fit('w', 2 * Math.min(near[0], near[1])); else if (s.lay === 'circle') fit('circle', room);
    if (s.lay === 'row') return put([snap(x - (num('n') - 1) * num('gap') / 2, step), y]);
    if (s.lay === 'grid') return put([snap(x - (num('nx') - 1) * num('gx') / 2, step), snap(y - (num('ny') - 1) * num('gy') / 2, step)]);
    return put([x, y]);
  }
  const e = on(b), wide = Math.max(least, Math.abs(e[0] - x)), high = Math.max(least, Math.abs(e[1] - y)), round = Math.max(least, snap(2 * Math.hypot(b[0] - x, b[1] - y), step));
  if (s.lay === 'one') return Object.assign(put([x, y]), { dia: n(round) });
  if (s.lay === 'circle') return Object.assign(put([x, y]), { circle: n(round) });
  if (s.lay === 'row') { const up = high > wide; return Object.assign(put([up ? x : Math.min(x, e[0]), up ? Math.min(y, e[1]) : y]), { way: up ? 'y' : 'x', gap: n(Math.max(least, snap((up ? high : wide) / (num('n') - 1), step))) }); }
  if (s.lay === 'grid') return Object.assign(put([Math.min(x, e[0]), Math.min(y, e[1])]), { gx: n(Math.max(least, snap(wide / (num('nx') - 1), step))), gy: n(Math.max(least, snap(high / (num('ny') - 1), step))) });
  if (t.kind === 'slot') {
    const w = wayOf(a, b, fine), long = Math.max(least, snap(w.long, step)), u = unit(w.to), h = num('h');
    // (a short one is narrower: it is longer than it is wide. One that lies askew has its middle in a step, not its ends)
    return Object.assign(put([x + u[0] * long / 2, y + u[1] * long / 2].map((v) => (w.angle % 90 ? snap(v, step) : v))), { w: n(long), h: n(h < 0.75 * long ? h : Math.max(least / 2, long / 2)), angle: w.angle ? n(w.angle) : '' });
  }
  if (t.kind === 'text') return put(e);
  if (t.kind === 'ring') return Object.assign(put([x, y]), { dia: n(round), ...(num('w') < 0.2 * round ? {} : { w: n(Math.max(least / 2, round / 8)) }) });
  const most = Math.min(wide, high) / 2;
  return Object.assign(put([(x + e[0]) / 2, (y + e[1]) / 2]), { form: 'rect', w: n(wide), h: n(high), r: num('r') < most ? s.r : n(snap(0.4 * most, step) || 0.4 * most) });
}
/** a step lies at the edge or in the corner that is pressed, and reaches as far as it is pulled */
function stepFor(form, P, s, a, b, step) {
  const n = (v) => shown(Math.max(step || 0.01 * perInch(form), snap(v, step)), form), side = (v, lo, hi) => (v - lo < hi - v ? 0 : 1), names = [['left', 'right'], ['front', 'back']], lo = [P.left, P.front], hi = [P.right, P.back], size = [P.L, P.W];
  const at = [side(a[0], lo[0], hi[0]), side(a[1], lo[1], hi[1])], off = [0, 1].map((q) => Math.min(a[q] - lo[q], hi[q] - a[q]));
  const corner = (w, h) => Object.assign(s, { where: `${names[1][at[1]]} ${names[0][at[0]]}`, ...(w ? { w: n(w), h: n(h) } : {}) }), along = (q, w) => Object.assign(s, { where: names[q][at[q]], ...(w ? { w: n(w) } : {}) });
  if (!b) return Math.max(off[0] / size[0], off[1] / size[1]) < 0.22 ? corner() : along(off[0] < off[1] ? 0 : 1);
  const box = [0, 1].map((q) => [hold(Math.min(a[q], b[q]), lo[q], hi[q]), hold(Math.max(a[q], b[q]), lo[q], hi[q])]), long = box.map(([u, v], q) => (v - u) / size[q]);
  // (from whichever edge it is nearer to, as far as it was pulled)
  const reach = [0, 1].map((q) => { at[q] = box[q][0] - lo[q] <= hi[q] - box[q][1] ? 0 : 1; return at[q] ? hi[q] - box[q][0] : box[q][1] - lo[q]; });
  if (long[0] > 0.75 && long[1] < 0.75) return along(1, reach[1]);
  if (long[1] > 0.75 && long[0] < 0.75) return along(0, reach[0]);
  if ((typed(s.r, form.units) || 0) >= 0.9 * Math.min(...reach)) s.r = '';
  return corner(...reach);
}

// ------------------------------------------------------------------ where things are
/** a shape's figures on the plate, also of one whose sizes don't go together */
export const figuresOf = (it) => (it.parts && it.parts.flatMap(figuresOf)) || it.ghost || (it.made && [...it.items.map((q) => q.fig), ...it.made.outline]) || (it.kind === 'hole' ? it.items.map((q) => q.fig) : it.fig ? [it.fig] : []);
const union = (list) => list.reduce((b, q) => [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])], [Infinity, Infinity, -Infinity, -Infinity]);
const middleOf = (box) => [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], plateBox = (P) => [P.left, P.front, P.right, P.back];
/** the room a shape takes, and its middle: {box, at}; of the holes in the four corners the one that is nearest to `from` */
export function bodyOf(it, from = null) {
  const figs = figuresOf(it), far = (f) => Math.hypot(f.at[0] - from[0], f.at[1] - from[1]);
  if (!figs.length) return null;
  // (a ready-made shape is taken by its own middle; one that is turned has its corners further out, but as far on all sides)
  const box = union((it.s.lay === 'corners' && from ? [[...figs].sort((a, b) => far(a) - far(b))[0]] : figs).map(boxOf));
  return { box, at: middleOf(box), round: it.kind === 'hole' || !!it.made || !!it.parts || !!figs[0].d || !!((figs[0].angle || 0) % 90) };
}
/** what else lies there: [{i, kind, way, box, at, round}], each hole of a group by itself */
function others(r, i) {
  const out = [];
  for (const it of r.shapes) if (it.i !== i && (it.ok || it.ghost)) for (const f of figuresOf(it)) { const box = boxOf(f); out.push({ i: it.i, kind: it.kind, way: it.s.way, box, at: middleOf(box), round: !!f.d || !!((f.angle || 0) % 90) }); if (out.length > 150) return out; }
  // (and in line with what is on the other sides, where that is seen faintly)
  for (const q of (r.hidden || []).slice(0, 150)) out.push({ i: q.i, kind: 'hidden', box: q.box, at: q.at, round: true });
  return out;
}

// ------------------------------------------------------------------ catching
const FIRST = { middle: 0, line: 0.1, sides: 0.1, between: 0.15, even: 0.2, edge: 0.25 };          // of two that are as near, the plainer one
/** Where a body, or one side of it (0 the lower, 1 the upper; -1: all of it), would catch along axis q: [{by: how far it is to there, at, why, ...}], the best first */
function catches(r, i, body, q, tol, side = -1) {
  const B = plateBox(r.plate), lo = B[q], hi = B[q + 2], mid = (lo + hi) / 2, o = 1 - q, all = others(r, i).filter((k) => !isLong(k) || (k.way === 'y') === (q === 0)), out = [], c = body.at[q];
  const add = (from, to, why, more = {}) => { const by = to - from; if (Math.abs(by) <= tol) out.push({ by, at: to, why, q, ...more }); };
  if (side < 0) {
    add(c, mid, 'middle');
    for (const k of all) if (k.kind !== 'step') { add(c, k.at[q], 'line', { of: k }); if (Math.abs(k.at[q] - mid) > tol) add(c, lo + hi - k.at[q], 'even', { of: k }); }
    // between two that lie in a line with it, or as far on as they are apart
    const near = all.filter((k) => k.kind !== 'step' && !isLong(k) && Math.abs(k.at[o] - body.at[o]) < Math.max(tol, 0.25 * (body.box[o + 2] - body.box[o]))).slice(0, 24);
    for (const u of near) for (const v of near) {
      const a = u.at[q], b = v.at[q];
      if (Math.abs(a - b) < 2 * tol) continue;
      if (a < b) add(c, (a + b) / 2, 'between', { spans: [a, b] });
      if (!near.some((k) => Math.abs(k.at[q] - (2 * b - a)) < tol)) add(c, 2 * b - a, 'between', { spans: [a, b] });
    }
    if (!body.round) for (const k of all) if (!k.round) for (const e of [k.box[q], k.box[q + 2]]) if (e > lo && e < hi) for (const w of [q, q + 2]) if (Math.abs(e - body.box[w]) < 0.6 * tol) add(body.box[w], e, 'edge', { of: k });
  } else {
    const e = body.box[q + 2 * side];
    add(e, lo + hi - body.box[q + 2 - 2 * side], 'sides');                         // as far from this edge of the plate as its other side is from that one
    add(e, mid, 'middle');
    for (const k of all) for (const w of k.round ? [k.at[q]] : [k.box[q], k.box[q + 2]]) if (w > lo && w < hi) add(e, w, 'edge', { of: k });
  }
  const rank = (h) => Math.abs(h.by) + tol * FIRST[h.why];
  return out.sort((a, b) => rank(a) - rank(b));
}
/** the thin lines that show what was caught, for a body as it lies then: [{a, b, text}], without a text only a line */
function guidesOf(r, body, hits) {
  const B = plateBox(r.plate), t = (v) => shown(Math.abs(v), r.form), out = [], pt = (q, u, v) => (q ? [v, u] : [u, v]), span = (q, u, v, at) => out.push({ a: pt(q, u, at), b: pt(q, v, at), text: t(v - u) });
  for (const h of hits) if (h) {
    const { q } = h, o = 1 - q, at = body.at[o];
    if (h.why === 'corner') for (const w of [0, 1]) span(w, B[w + 2 * h.sides[w]], body.box[w + 2 * h.sides[w]], body.at[1 - w]);
    else if (h.why === 'middle') out.push({ a: pt(q, h.at, B[o]), b: pt(q, h.at, B[o + 2]) });
    else if (h.why === 'sides') { span(q, B[q], body.box[q], at); span(q, body.box[q + 2], B[q + 2], at); } else if (h.why === 'line' || h.why === 'edge') out.push({ a: pt(q, h.at, Math.min(body.box[o], h.of.box[o])), b: pt(q, h.at, Math.max(body.box[o + 2], h.of.box[o + 2])) });
    else if (h.why === 'even') { const u = h.of.at[q], low = u < h.at; span(q, low ? B[q] : B[q + 2], u, h.of.at[o]); span(q, low ? B[q + 2] : B[q], h.at, at); } else { const list = [...h.spans, h.at].sort((u, v) => u - v); span(q, list[0], list[1], at); span(q, list[1], list[2], at); }
  }
  return out;
}
/** the same distance from the two edges it is near to: for an axis that has caught nothing */
function likeOther(r, body, q, tol) {
  const B = plateBox(r.plate), o = 1 - q, dist = (w) => { const l = body.box[w] - B[w], h = B[w + 2] - body.box[w + 2]; return l < h ? [l, 0] : [h, 1]; }, [mine, side] = dist(q), [its, side1] = dist(o);
  if (r.plate.round || its <= 0 || Math.abs(its - mine) > tol || mine > 0.4 * (B[q + 2] - B[q]) || its > 0.4 * (B[o + 2] - B[o])) return null;
  return { by: side ? mine - its : its - mine, q, why: 'corner', sides: q ? [side1, side] : [side, side1] };
}
const shift = (body, by) => ({ ...body, box: body.box.map((v, k) => v + by[k % 2]), at: [body.at[0] + by[0], body.at[1] + by[1]] });
const AXIS = { x: 0, ix: 0, y: 1, iy: 1 };

/** A shape is pulled by `by` since it was taken hold of at `from` in r (look()): {set: {field: text}, guides}. how: {step, tol: how near it catches, 0: nowhere} */
export function move(r, i, by, from, { step = 0, tol = 0 } = {}) {
  const it = r.shapes[i], P = r.plate, set = it && P ? pulled(r, it, by, from, step) : {}, first = it && P && bodyOf(it, from);
  if (!first || !Object.keys(set).length || !tol) return { set, guides: [] };
  if (it.kind === 'step') {
    // its inner edge catches where another shape lies
    const w = it.s.where, B = plateBox(P), box = boxOf(figuresOf(it)[0]), hits = [];
    for (const q of [0, 1]) {
      const side = [/left/.test(w) ? 1 : /right/.test(w) ? 0 : -1, /front/.test(w) ? 1 : /back/.test(w) ? 0 : -1][q];
      if (side < 0) continue;
      const e = box[q + 2 * side] + by[q], hit = catches(r, i, { box: [e, e, e, e], at: [e, e] }, q, tol, side).find((h) => h.why !== 'sides');
      if (hit) { hits.push(hit); set[isCorner(w) && q ? 'h' : 'w'] = shown(side ? hit.at - B[q] : B[q + 2] - hit.at, r.form); }
    }
    return { set, guides: guidesOf(r, { box: B, at: P.mid }, hits) };
  }
  const ways = [0, 1].map((q) => !isLong(it.s) || (it.s.way === 'y') === (q === 0)), hits = [0, 1].map((q) => (ways[q] ? catches(r, i, shift(first, by), q, tol)[0] || null : null));
  // (what has caught nothing goes in steps: from there it may lie as far from one edge as from the other)
  const flip = [0, 1].map((q) => (it.s.lay === 'corners' && from[q] > P.mid[q] ? -1 : 1)), at = [0, 1].map((q) => { const key = Object.keys(set).find((k) => AXIS[k] === q); return hits[q] ? by[q] + hits[q].by : key ? (typed(set[key], r.form.units) - it.v[key]) * flip[q] : 0; });
  if (ways[0] && ways[1]) for (const q of [1, 0]) if (!hits[q] && !(hits[1 - q] && hits[1 - q].why === 'corner')) {
    const c = likeOther(r, shift(first, q ? [at[0], by[1]] : [by[0], at[1]]), q, tol);
    if (c) { hits[q] = c; at[q] = by[q] + c.by; }
  }
  const exact = pulled(r, it, at, from, 0);
  for (const key of Object.keys(set)) if (hits[AXIS[key]]) set[key] = exact[key];
  return { set, guides: guidesOf(r, shift(first, at), hits) };
}

// ------------------------------------------------------------------ grips
/** the fields of the plate that say how long and how high it is on this side */
const plateKeys = (on) => ({ front: ['w', 't'], back: ['w', 't'], left: ['h', 't'], right: ['h', 't'] }[on] || ['w', 'h']);
const beside = (c, u, x, y) => [c[0] + u[0] * x - u[1] * y, c[1] + u[1] * x + u[0] * y];
const ROUND = [['e', 1, 0], ['n', 0, 1], ['w', -1, 0], ['s', 0, -1]], CORNERS = [['ne', 1, 1], ['nw', -1, 1], ['sw', -1, -1], ['se', 1, -1]];
/** What a picked shape (i), or the plate (-1), is made bigger and smaller with: [{id, at, turn: which way it goes, in degrees}] */
export function grips(r, i) {
  const P = r.plate, out = [], add = (id, at, turn) => out.push({ id, at, turn }), rim = (f) => { for (const [id, x, y] of ROUND) add(id, [f.at[0] + x * f.d / 2, f.at[1] + y * f.d / 2], y ? 90 : 0); };
  if (!P) return out;
  // (the corners of an outline that was traced: each goes by itself)
  const corners = (f) => f.free.nodes.slice(0, 60).forEach((q, k) => add(`c${k}`, [q.x, q.y], Math.atan2(q.y - f.at[1], q.x - f.at[0]) * 180 / Math.PI));
  if (i < 0) { if (P.fig.free) corners(P.fig); add('e', [P.right, P.mid[1]], 0); if (!P.round) { add('n', [P.mid[0], P.back], 90); add('ne', [P.right, P.back], 45); } return out; }
  const it = r.shapes[i], f = it && figuresOf(it)[0];
  if (!f) return out;
  const { s, v } = it;
  if (s.kind === 'step') {
    const b = boxOf(f), [x0, y0, x1, y1] = [Math.max(b[0], P.left), Math.max(b[1], P.front), Math.min(b[2], P.right), Math.min(b[3], P.back)], w = s.where, x = /left/.test(w) ? x1 : x0, y = /front/.test(w) ? y1 : y0;
    if (/left|right/.test(w)) add('x', [x, (y0 + y1) / 2], 0);
    if (/front|back/.test(w)) add('y', [(x0 + x1) / 2, y], 90);
    if (isCorner(w)) add('xy', [x, y], /left/.test(w) === /front/.test(w) ? 45 : 135);
  } else if (s.kind === 'vee') for (const [id, q] of [['n', 1], ['s', -1]]) add(id, s.way === 'y' ? [v.x + q * v.w / 2, P.mid[1]] : [P.mid[0], v.y + q * v.w / 2], s.way === 'y' ? 0 : 90);
  else if (s.kind === 'text') add('ne', beside(f.at, unit(v.angle || 0), f.w / 2, f.h / 2), (v.angle || 0) + 45);
  else if (s.kind === 'slot') { const a = v.angle || 0; for (const [id, x, y] of [['b', v.w / 2, 0], ['a', -v.w / 2, 0], ['n', 0, v.h / 2], ['s', 0, -v.h / 2]]) add(id, beside(f.at, unit(a), x, y), a + (y ? 90 : 0)); } else if (s.kind === 'pocket' || s.kind === 'pad') {
    if (f.free) corners(f);
    if (f.d) rim(f); else for (const [id, x, y] of f.free ? ROUND : [...ROUND, ...CORNERS]) add(id, [f.at[0] + x * f.w / 2, f.at[1] + y * f.h / 2], x && y ? (x === y ? 45 : 135) : y ? 90 : 0);
  } else if (s.kind === 'ring') rim(f);
  else if (s.kind === 'hole') {
    if (s.type === 'drill' || s.type === 'ream') rim(f);
    if (s.lay === 'row' && v.n > 1) add('gap', figuresOf(it).at(-1).at, s.way === 'y' ? 90 : 0);
    if (s.lay === 'grid' && v.nx * v.ny > 1) add('gap', figuresOf(it).at(-1).at, 45);
    if (s.lay === 'circle') add('circle', beside([v.x, v.y], unit(45), v.circle / 2, 0), 45);
  }
  return out;
}

/** One of the grips is pulled to a place: {set, guides}, as move(). 'c': two presses there, on the edge of a traced outline or on one of its corners: one more, or one less, within tol. r: as it was when it was taken */
export function grab(r, i, id, to, { step = 0, tol = 0, fine = false } = {}) {
  const P = r.plate, { form } = r, least = step || 0.01 * perInch(form), n = (v) => shown(v, form), size = (v) => n(Math.max(least, snap(v, step))), only = (set) => ({ set, guides: [] });
  if (!P) return only({});
  if (/^c(\d|$)/.test(id)) {
    const f = i < 0 ? P.fig : figuresOf(r.shapes[i])[0], got = id === 'c' ? changedAt(f, to, tol) : pulledCorner(f, Number(id.slice(1)), to.map((q) => snap(q, step / (fine ? 5 : 1))));
    if (!got) return only({});
    const set = { path: got.path, w: n(got.w), h: n(got.h), form: 'free' }, at = (q) => (form.from === 'middle' ? got.mid : [got.mid[0] - got.w / 2, got.mid[1] - got.h / 2])[q];
    // (the plate's places count from its corner, or its middle: when that goes along, all that lies on it stays where it is by other numbers. shift: how far)
    return i < 0 ? { set, guides: [], shift: [at(0), at(1)] } : only({ ...set, x: n(got.mid[0]), y: n(got.mid[1]) });
  }
  if (i < 0) {
    // (counted from the middle it grows to both sides)
    const k = form.from === 'middle' ? 2 : 1, [wide1, high1] = plateKeys(P.on), some = (v) => n(Math.max(0.25 * perInch(form), snap(k * v, step))), wide = some(to[0] - (k > 1 ? 0 : P.left)), high = some(to[1] - (k > 1 ? 0 : P.front));
    return only(P.round ? { dia: wide } : { ...(/e/.test(id) ? { [wide1]: wide } : {}), ...(/n/.test(id) ? { [high1]: high } : {}) });
  }
  const it = r.shapes[i], f = figuresOf(it)[0], { s, v } = it, far = (c) => Math.hypot(to[0] - c[0], to[1] - c[1]);
  if (s.kind === 'step') { const { at } = grips(r, i).find((g) => g.id === id); return move(r, i, [id === 'y' ? 0 : to[0] - at[0], id === 'x' ? 0 : to[1] - at[1]], to, { step, tol }); }
  if (s.kind === 'vee') return only({ w: size(2 * Math.abs(s.way === 'y' ? to[0] - v.x : to[1] - v.y)) });
  if (s.kind === 'text') { const some = step / 5 || least; return only({ height: n(Math.max(some, snap(v.height * far(f.at) / Math.hypot(f.w / 2, f.h / 2), some))) }); }
  if (id === 'circle') return only({ circle: size(2 * far([v.x, v.y])) });
  if (id === 'gap') return only(s.lay === 'row' ? { gap: size((s.way === 'y' ? to[1] - v.y : to[0] - v.x) / (v.n - 1)) } : { ...(v.nx > 1 ? { gx: size((to[0] - v.x) / (v.nx - 1)) } : {}), ...(v.ny > 1 ? { gy: size((to[1] - v.y) / (v.ny - 1)) } : {}) });
  if (f.d) return only({ [s.kind === 'hole' && s.type === 'ream' ? 'fit' : 'dia']: size(2 * far(f.at)) });
  if (s.kind === 'slot') {
    const u = unit(v.angle || 0);
    if (id === 'n' || id === 's') return only({ h: size(2 * Math.abs(-u[1] * (to[0] - v.x) + u[0] * (to[1] - v.y))) });
    // its other end stays where it is
    const end = beside([v.x, v.y], u, (id === 'b' ? -1 : 1) * v.w / 2, 0), w = wayOf(end, to, fine), long = Math.max(v.h + least, snap(w.long, step)), d = unit(w.to);
    return only({ w: n(long), x: n(end[0] + d[0] * long / 2), y: n(end[1] + d[1] * long / 2), angle: w.angle ? n(w.angle) : '' });
  }
  const b = boxOf(f), hits = [], now = [...b], set = {};
  for (const q of [0, 1]) {
    const side = (q ? /n/ : /e/).test(id) ? 1 : (q ? /s/ : /w/).test(id) ? 0 : -1;
    if (side < 0) continue;
    const k = q + 2 * side, fix = b[q + 2 - 2 * side], sign = side ? 1 : -1, there = [...b];
    there[k] = to[q];
    const hit = tol ? catches(r, i, { box: there, at: middleOf(there) }, q, tol, side)[0] : null, good = !!hit && sign * (hit.at - fix) > least, long = good ? sign * (hit.at - fix) : Math.max(least, snap(sign * (to[q] - fix), step));
    if (good) hits.push(hit);
    now[k] = fix + sign * long;
    Object.assign(set, q ? { h: n(long), y: n(fix + sign * long / 2) } : { w: n(long), x: n(fix + sign * long / 2) });
  }
  return { set, guides: guidesOf(r, { box: now, at: middleOf(now) }, hits) };
}

// ------------------------------------------------------------------ what is written on the picture
/** how far a shape is from the four edges of the plate, while it is moved: lines as measures() has them */
export function fromEdges(r, i, from = null) {
  const it = r.shapes[i], P = r.plate, body = it && P && !isLong(it.s) && it.kind !== 'step' && bodyOf(it, from);
  if (!body) return measures(r, i).lines;
  const [x0, y0, x1, y1] = body.box, [cx, cy] = body.at, out = [], add = (a, b, v) => { if (v > 1e-6) out.push({ a, b, text: shown(v, r.form) }); };
  add([P.left, cy], [x0, cy], x0 - P.left); add([x1, cy], [P.right, cy], P.right - x1);
  add([cx, P.front], [cx, y0], y0 - P.front); add([cx, y1], [cx, P.back], P.back - y1);
  return out;
}
/** The sizes of a shape, or of the plate (-1), `off` beside it: [{a, b, text, key: its field}]; with at: a diameter, written there */
export function sizesOn(r, i, off) {
  const P = r.plate, t = (v) => shown(v, r.form);
  if (!P) return [];
  const over = (b, w, key) => ({ a: [b[0], b[3] + off], b: [b[2], b[3] + off], text: t(w), key }), right = (b, h, key) => ({ a: [b[2] + off, b[1]], b: [b[2] + off, b[3]], text: t(h), key }), dia = (c, d, key, deg) => ({ text: `\u2300${t(d)}`, key, at: beside(c, unit(deg), d / 2, 0) });
  if (i < 0) return P.round ? [over(plateBox(P), P.L, 'dia')] : [over(plateBox(P), P.L, plateKeys(P.on)[0]), right(plateBox(P), P.W, plateKeys(P.on)[1])];
  const it = r.shapes[i], f = it && figuresOf(it)[0];
  if (!f || it.kind === 'step' || it.kind === 'tee' || it.made || it.parts) return [];
  const { s, v } = it;
  if (s.kind === 'text') {
    // (as high as a capital of its first line is, not as the room it takes)
    const u = unit(v.angle || 0), rows = v.text.split('\n').length, y = (s.cut === 'line' ? 1.75 : LINE) * v.height * (rows - 1) / 2, x = (f.at[0] - v.x) * u[0] + (f.at[1] - v.y) * u[1] + f.w / 2 + off;
    return [{ a: beside([v.x, v.y], u, x, y - v.height / 2), b: beside([v.x, v.y], u, x, y + v.height / 2), text: t(v.height), key: 'height' }];
  }
  if (s.kind === 'vee') { const h = v.w / 2, [x, y] = [P.mid[0] + 0.2 * P.L, P.mid[1] + 0.2 * P.W]; return [s.way === 'y' ? { a: [v.x - h, y], b: [v.x + h, y], text: t(v.w), key: 'w' } : { a: [x, v.y - h], b: [x, v.y + h], text: t(v.w), key: 'w' }]; }
  if (s.kind === 'hole') { const key = { drill: 'dia', ream: 'fit' }[s.type]; return [...(key ? [dia(f.at, f.d, key, 45)] : []), ...(s.lay === 'circle' ? [dia([v.x, v.y], v.circle, 'circle', 135)] : [])]; }
  if (f.d) return [dia(f.at, f.d, 'dia', 45)];
  if (s.kind === 'slot' && v.angle % 90) {
    const u = unit(v.angle), h = (u[0] >= 0 ? 1 : -1) * (v.h / 2 + off), l = v.w / 2;
    return [{ a: beside(f.at, u, -l, h), b: beside(f.at, u, l, h), text: t(v.w), key: 'w' }, { a: beside(f.at, u, l + off, -v.h / 2), b: beside(f.at, u, l + off, v.h / 2), text: t(v.h), key: 'h' }];
  }
  return s.kind === 'slot' && v.angle % 180 ? [over(boxOf(f), v.h, 'h'), right(boxOf(f), v.w, 'w')] : [over(boxOf(f), v.w, 'w'), right(boxOf(f), v.h, 'h')];
}
/** a shape's size in a few words, for beside the pointer; -1: the plate's */
export function sizeWords(r, i) {
  const t = (q) => shown(q, r.form), P = r.plate;
  if (i < 0) return !P ? '' : P.round ? `\u2300${t(P.L)}` : `${t(P.L)} \u00d7 ${t(P.W)}`;
  const it = r.shapes[i], { s, v } = it;
  if (isMade(s) || isOwn(s)) return it.title;
  if (s.kind === 'hole') return { one: () => (s.type === 'thread' ? s.thread : `\u2300${t((figuresOf(it)[0] || { d: 0 }).d)}`), row: () => `${v.n} holes, ${t(v.gap)} apart`, grid: () => `${v.nx} by ${v.ny}, ${t(v.gx)} and ${t(v.gy)} apart`, circle: () => `${v.n} holes on \u2300${t(v.circle)}`, corners: () => `${t(v.ix)} and ${t(v.iy)} in` }[s.lay]();
  if (s.kind === 'text') return `${t(v.height)} high`;
  if (isLong(s)) return `at ${s.way === 'y' ? `X${t(v.x)}` : `Y${t(v.y)}`}`;
  if (s.kind === 'step') return isCorner(s.where) ? `${t(v.w)} \u00d7 ${t(v.h)}` : `${t(v.w)} wide`;
  return s.form === 'round' || s.kind === 'ring' ? `\u2300${t(v.dia)}` : `${t(v.w)} \u00d7 ${t(v.h)}${s.kind === 'slot' && v.angle ? `, ${t(v.angle)}\u00b0` : ''}`;
}
/** where it is, the same */
export function placeWords(r, i) { const { s, v } = r.shapes[i], t = (q) => shown(q, r.form); return s.kind === 'step' || s.lay === 'corners' || isLong(s) ? sizeWords(r, i) : `X${t(v.x)}  Y${t(v.y)}`; }

// ------------------------------------------------------------------ which one is pressed
const big = (f) => area(f);          // (build_design.js may not have come yet: they use each other)
/** The shape under a place seen from above, -1: none. The smallest counts, as it lies over the others; near: how far beside one still meets it */
export function shapeAt(r, p, near = 0) {
  let best = -1, least = Infinity, off = Infinity;
  for (const it of r.shapes) for (const f of figuresOf(it)) {
    const d = Math.max(0, away(f, p));
    if (d <= near && (d < off || (d === off && big(f) < least))) { best = it.i; least = big(f); off = d; }
  }
  return best;
}
/** a line of sight in the view's inches, from the plate's left front corner and its top, in the form's own numbers on the side that is looked at */
export function rayIn(r, { o, dir }) { const k = perInch(r.form), [x, y, down] = fromPart(r.plate, o.map((v) => v * k)); return { o: [x, y, -down], dir: wayOn(r.plate.on, dir) }; }
/** a place of the plan, `down` under the side that is looked at, in the view's inches */
export const inView = (r, p, down = 0) => { const k = perInch(r.form); return onPart(r.plate, p, down).map((v) => v / k); };
/** what is taken out of the plate: [{i, fig, to: how deep; cone: in its middle only, nothing at its edge}] */
function hollows(r) {
  const out = [], tan = (deg) => Math.tan(Number(deg) * Math.PI / 360), half = (f) => Math.min(f.d || Infinity, f.w || Infinity, f.h || Infinity, f.hex || Infinity) / 2;
  for (const it of flatOf(r)) {
    const { i, s, v } = it, add = (fig, to, cone = false) => out.push({ i, fig, to, cone: cone && half(fig), big: big(fig) });
    if (!it.ok) continue;
    if (it.mouth) add(it.mouth, it.kind === 'tee' ? v.depth : half(it.mouth) / tan(s.vee), it.kind === 'vee');
    else for (const q of it.items) {
      if (s.type === 'csink') add(q.fig, q.z + q.fig.d / 2 / tan(s.cone), true); else add(q.fig, q.floor);
      if (s.type === 'csink' || s.type === 'cbore') add({ at: q.fig.at, d: it.d }, s.deep === 'through' ? Infinity : q.z + v.depth);
    }
  }
  return out;
}
/** What a line of sight meets on the part as its form says it, no matter whether the picture of it is ready: {i: the shape, -1: the plate itself, p: the place, down},
 *  or null beside it. i may be a shape of another side. side: which side of the part is seen there, null: a wall that nothing gets to straight. ray: rayIn() */
export function shapeSeen(r, ray, near = 0) {
  const P = r.plate;
  if (!P) return null;
  const lo = [P.left, P.front, -P.T], hi = [P.right, P.back, 0], at = (t) => ray.o.map((v, a) => v + ray.dir[a] * t);
  let [t0, t1] = [0, Infinity];                    // its way through the plate's block
  for (let a = 0; a < 3; a += 1) {
    if (Math.abs(ray.dir[a]) < 1e-12) { if (ray.o[a] < lo[a] || ray.o[a] > hi[a]) return null; continue; }
    const u = (lo[a] - ray.o[a]) / ray.dir[a], v = (hi[a] - ray.o[a]) / ray.dir[a];
    [t0, t1] = [Math.max(t0, Math.min(u, v)), Math.min(t1, Math.max(u, v))];
  }
  if (t0 >= t1) return null;
  const cuts = hollows(r), others = r.all && r.all.some((q) => q.on !== P.on) ? r.cuts().filter((c) => c.P.on !== P.on) : [], pads = flatOf(r).filter((q) => q.ok && q.kind === 'pad'), eps = 1e-6 * Math.max(P.L, P.W), hair = 1e-3 * perInch(r.form);
  const ground = (p) => (pads.length ? r.H - Math.max(0, ...pads.filter((q) => away(q.fig, p) <= 0).map((q) => q.v.up)) : 0);
  /** who has taken the metal away at a place: [] nobody, it is outside; null: there is metal */
  const open = (p) => {
    const down = -p[2];
    if (away(P.fig, p) > eps) return [];
    const who = cuts.filter((q) => { const d = away(q.fig, p); return d <= 0 && down < (q.cone ? q.to * Math.min(1, -d / q.cone) : q.to) - eps; });
    if (others.length) { const m = onPart(P, p, down); for (const c of others) { const [x, y, in1] = fromPart(c.P, m); if (c.far(x, y, c.from ? in1 : Math.max(in1, 10 * eps)) < -eps) who.push({ i: c.it.i, big: c.fig ? big(c.fig) : Infinity }); } }
    return who.length ? who : down < ground(p) - eps || down < eps ? [] : null;
  };
  let was = [], hit = null, last = t0;
  for (let n = 0; n <= 600; n += 1) {
    const t = t0 + (t1 - t0) * n / 600, w = open(at(t));
    if (w) { was = w; last = t; continue; }
    let [a, b] = [last, t];
    for (let k = 0; n && k < 24; k += 1) { const m = (a + b) / 2, o = open(at(m)); if (o) { a = m; was = o; } else b = m; }
    hit = at(b);
    break;
  }
  /** the side that this place looks to, with nothing in the way */
  const sideAt = (q) => {
    const m = onPart(P, q, -q[2]), T1 = P.block, out1 = (u) => u[0] < -eps || u[1] < -eps || u[2] > eps || u[0] > T1[0] + eps || u[1] > T1[1] + eps || u[2] < -T1[2] - eps, inHere = (u) => { const [x, y, d] = fromPart(P, u); return [x, y, -d]; };
    return flatSides(r.form).map((on) => [on, wayOn(P.on, SEEN[on][2]).reduce((sum, v, a) => sum + v * ray.dir[a], 0)]).filter(([, w]) => w < -1e-3).sort((a, b) => a[1] - b[1]).map(([on]) => on)
      .find((on) => { const n = SEEN[on][2], far1 = Math.max(...T1); for (let k = 0; k <= 40; k += 1) { const u = m.map((v, a) => v + n[a] * (3 * hair + far1 * k / 40)); if (out1(u)) return true; if (!open(inHere(u))) return false; } return true; }) || null;
  };
  const p = hit || at(t1), down = Math.max(0, -p[2]), side = hit ? sideAt(p) : null, text = flatOf(r).find((q) => q.ok && q.kind === 'text' && Math.abs((q.z || 0) - down) < hair && away(q.fig, p) <= 0);
  if (text) return { i: text.i, p, down, side };
  if (was.length) return { i: [...was].sort((a, b) => a.big - b.big)[0].i, p, down, side };
  if (!hit) return null;                        // (past it)
  const pad = pads.filter((q) => away(q.fig, p) <= hair).sort((a, b) => big(a.fig) - big(b.fig))[0];
  // (a small hole is hard to meet: just beside it counts)
  return { i: pad ? pad.i : near && down < hair ? shapeAt({ shapes: flatOf(r).filter((q) => q.kind === 'hole') }, p, near) : -1, p, down, side };
}
/** how deep under the top a shape begins: there it is moved in 3D */
export const depthOf = (it) => { const z = it.items && it.items.length ? Math.min(...it.items.map((q) => q.z)) : it.z || 0; return Number.isFinite(z) ? z : 0; };
/** the lines round a shape, each a list of places */
export const rims = (it) => figuresOf(it).slice(0, 200).flatMap((f) => (f.in ? [{ at: f.at, d: f.d }, { at: f.at, d: f.in }] : [f])).map((f) => { const e = edgeOf(f); return [...e, e[0]]; });

/** All that is cut out of a part, as lines in its block: [[x, y, z, x, y, z]], from the left front corner of its top, in the form's unit. r: look()'s. So the part is seen in the block before it is built */
export function linesIn(r) {
  const out = [], T = r.plate ? r.plate.T : 0, top = r.plateOf ? r.plateOf('top') : r.plate;
  if (!top) return out;
  const loops = (f) => (f.in ? [{ at: f.at, d: f.d }, { at: f.at, d: f.in }] : [f]).map((q) => edgeOf(q)), hold = (v, a, b) => Math.min(b, Math.max(a, v));
  const add = (P, f, from, to) => {
    const z = [from, Math.min(to, P.T)];
    for (const loop of loops(f)) {
      const pts = loop.map((p) => [hold(p[0], P.left, P.right), hold(p[1], P.front, P.back)]), n = pts.length, [up, low] = z.map((d) => pts.map((p) => onPart(P, p, d)));
      // (its corners go down; a round one has four lines)
      const turns = pts.map((p, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], [u, v] = [Math.atan2(p[1] - a[1], p[0] - a[0]), Math.atan2(b[1] - p[1], b[0] - p[0])]; return Math.hypot(p[0] - a[0], p[1] - a[1]) > 1e-9 && Math.hypot(b[0] - p[0], b[1] - p[1]) > 1e-9 && Math.abs(Math.sin((v - u) / 2)) > 0.26; }), some = turns.some(Boolean);
      for (let i = 0; i < n; i += 1) {
        const k = (i + 1) % n;
        out.push([...up[i], ...up[k]], [...low[i], ...low[k]]);
        if (some ? turns[i] : i % Math.max(1, Math.round(n / 4)) === 0) out.push([...up[i], ...low[i]]);
      }
    }
  };
  if (T > 0 && top.fig && (top.fig.d || top.fig.free || top.r > 0)) add(top, top.fig, 0, top.T);
  for (const c of r.cuts ? r.cuts().slice(0, 400) : []) if (c.fig) add(c.P, c.fig, c.from, c.to);
  const pads = (r.all || r.shapes).filter((q) => q.ok && q.kind === 'pad'), high = Math.max(0, ...pads.map((q) => q.v.up));
  if (pads.length) add(top, top.fig, high, high);
  for (const q of pads) add(top, q.fig, high - q.v.up, high);
  return out;
}

// ------------------------------------------------------------------ going back
/** What was done, a step at a time. state: something that JSON can keep. note(state, tag): it is so now; the same tag right after itself is the same step (a number
 *  that is typed, a key that is held), until pause() */
export function createPast(state, most = 200) {
  let now = JSON.stringify(state), back = [], forth = [], tag = '';
  const trim = () => { let size = 0; for (let k = back.length - 1; k >= 0; k -= 1) { size += back[k].length; if (size > 4e6 || back.length - k > most) { back = back.slice(k + 1); break; } } };
  const go = (from, to) => { if (!from.length) return null; to.push(now); now = from.pop(); tag = ''; return JSON.parse(now); };
  return {
    note(next, t = '') { const s = JSON.stringify(next); if (s === now) return false; if (!t || t !== tag) { back.push(now); trim(); } now = s; forth = []; tag = t; return true; },
    pause() { tag = ''; },
    undo: () => go(back, forth), redo: () => go(forth, back),
    get canUndo() { return back.length > 0; }, get canRedo() { return forth.length > 0; },
    is: (other) => JSON.stringify(other) === now,
  };
}
