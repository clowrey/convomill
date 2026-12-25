// photo_shapes.js - from what was found in a photo to shapes of Build: which size is meant, which holes are alike and in which pattern, and what a press on an edge offers. No page here
// (test_photo_shapes.mjs). What was found comes from photo_work.js in the plan's millimetres; where the plan lies under the plate says the form's `photo` (photo_notes.js).
//   mapOf(photo)                        how its pixels become the plan, null: nobody has said yet how big it is
//   onPlate(photo, form, p), offPlate() a place of the plan in the form's numbers, and back
//   likely(mm, form, kind)              [{v, text, name}]: which sizes may be meant, the likeliest first. kind: 'hole', 'length' or 'radius'
//   whatIs(list, id, form)              {role, roles, raw, sizes, alike: {n, pattern}}: what a press on that one offers
//   shapesOf(list, id, form, how)       the shapes, how: {role, size: the chosen diameter as a text, together: all that are alike}
//   plateThick(form)                    how thick somebody has said the plate is; thickFollows(form): the photo's thickness goes with it
//   plateFrom(list, id, form)           the plate as big as that outline: {plate, photo, shift: how far all that lies on it has to go}
import { SCREWS, newForm, newShape, perInch, shown, typed } from '../build-by-hand/build_design.js';
import { settled, pathOf } from '../build-by-hand/build_free.js';
import { noted } from './photo_notes.js';
import { byLine, bySheet } from './photo_flat.js';
import { circleOf } from './photo_edges.js';

export function mapOf(photo) {
  const pic = { w: photo.w, h: photo.h };
  if (photo.how === 'line') return byLine(pic, photo.line[0], photo.line[1], photo.mm);
  return photo.how === 'sheet' ? bySheet(pic, photo.quad, photo.size, { bend: photo.bend, focal: photo.focal, far: photo.far, thick: photo.thick }) : null;
}
/** How thick the plate is, in mm, as somebody has typed it (plate.typed) or pulled it; 0: that is still the size a new part begins with, or the photo's own */
export function plateThick(form) {
  const { plate: p, photo: q } = form, t = String(p.t ?? '').trim(), v = typed(t, form.units), k = perInch(form) / 25.4;
  // (the size of a new part, also when somebody has changed the unit since)
  const begins = ['inch', 'mm'].map((u) => typed(newForm(u).plate.t, u) * (u === 'mm' ? 1 : 25.4));
  // (as numbers: with each change of the unit a text is rounded anew, and 3/8 in is 9.52 mm or 9.53)
  const same = (mm) => Math.abs(v / k - mm) < 0.01;
  if (!(v > 0) || (p.typed !== t && (begins.some(same) || (q && q.own && q.thick > 0 && same(q.thick))))) return 0;
  return v / k;
}
/** the photo's thickness is that of the plate, as long as nobody has typed one for the photo (photo.own); a plate nobody can have photographed so counts for nothing. true: it is another one now */
export function thickFollows(form) {
  const q = form.photo;
  if (!q || q.how !== 'sheet' || q.own || typed(String(form.plate.t ?? ''), form.units) === null) return false;
  const v = plateThick(form), m = v > 0 && mapOf({ ...q, thick: 0 }), t = m && (!m.high || v <= 0.5 * m.high) ? +v.toFixed(4) : 0;
  if (Math.abs(t - q.thick) < 0.02) return false;
  q.thick = t;
  return true;
}
const cosin = (photo) => { const a = photo.turn * Math.PI / 180; return [Math.cos(a) * photo.scale, Math.sin(a) * photo.scale]; };
export function onPlate(photo, form, [x, y]) { const [c, s] = cosin(photo), k = perInch(form) / 25.4; return [(c * x - s * y + photo.at[0]) * k, (s * x + c * y + photo.at[1]) * k]; }
export function offPlate(photo, form, [x, y]) { const [c, s] = cosin(photo), k = 25.4 / perInch(form), u = x * k - photo.at[0], v = y * k - photo.at[1], l = c * c + s * s; return [(c * u + s * v) / l, (-s * u + c * v) / l]; }

// ------------------------------------------------------------------ which size is meant
const FRACTIONS = [[4, 0], [8, 0.2], [16, 0.6], [32, 1.2], [64, 2]];
function fraction(v) { for (const [n] of [[1], [2], [4], [8], [16], [32], [64]]) { const k = Math.round(v * n); if (Math.abs(v * n - k) < 1e-6) return n === 1 ? String(k) : k > n ? `${Math.floor(k / n)} ${k % n}/${n}` : `${k}/${n}`; } return ''; }
/** how far off a photo may be: a hole by a hundredth, a length by less. In mm */
const doubt = (mm, kind) => (kind === 'radius' ? Math.max(0.3, 0.06 * mm) : kind === 'hole' ? Math.max(0.09, 0.02 * mm) : Math.max(0.3, 0.005 * mm));
export function likely(mm, form, kind = 'length') {
  // (a hole comes out a little small rather than big: its wall is dark, and a shadow lies in it)
  const seen = kind === 'hole' ? 1.006 * mm : mm, metric = form.units === 'mm', per = metric ? 1 : 1 / 25.4, tol = doubt(mm, kind), out = [], text = (v) => shown(v * per, form);
  const add = (v, prior, name) => { const d = Math.abs(v - seen) / tol; if (v > 0 && d < 2.6) out.push({ v, text: text(v), name, cost: d * d + prior }); };
  for (const [n, prior] of FRACTIONS) for (const k of [Math.floor(mm / 25.4 * n), Math.ceil(mm / 25.4 * n)]) if (!(n === 64 && kind !== 'hole')) add(k * 25.4 / n, prior + (metric ? 2.2 : 0), `${fraction(k / n)} in`);
  for (const [step, prior] of kind === 'hole' ? [[1, 0], [0.5, 0.8], [0.1, 3]] : [[5, 0], [1, 0.4], [0.5, 1.4]]) for (const k of [Math.floor(mm / step), Math.ceil(mm / step)]) add(k * step, prior + (metric ? 0 : kind === 'hole' ? 4 : 1.9), `${+(k * step).toFixed(1)} mm`);
  if (!metric && kind !== 'hole') for (const [step, prior] of [[0.1, 0.5], [0.05, 1.1]]) for (const k of [Math.floor(mm / 25.4 / step), Math.ceil(mm / 25.4 / step)]) add(k * step * 25.4, prior, `${+(k * step).toFixed(2)} in`);
  if (kind === 'hole') for (const s of SCREWS) add(s.hole * (s.units === 'mm' ? 1 : 25.4), 1 + ((s.units === 'mm') === metric ? 0 : 3.4), `for a ${s.name} screw`);
  out.sort((a, b) => a.cost - b.cost);
  // (two that are the same to a hair are one)
  return out.filter((q, i) => !out.slice(0, i).some((o) => Math.abs(o.v - q.v) < 0.06)).slice(0, 3);
}
/** the likeliest, or as it was read, in coarse steps: as a text */
const sized = (mm, form, kind) => { const [best] = likely(mm, form, kind); return best ? best.text : shown(Math.round(mm * (form.units === 'mm' ? 5 : 100 / 25.4)) / (form.units === 'mm' ? 5 : 100), form); };
/** a place, in the form's unit: on a round number when it is one within what a photo can say */
function placed(v, form) {
  const mm = form.units === 'mm', tol = mm ? 0.2 : 0.008;
  for (const step of mm ? [5, 1, 0.5] : [0.125, 0.1, 0.0625, 0.05]) { const r = Math.round(v / step) * step; if (Math.abs(r - v) < tol * (step === (mm ? 0.5 : 0.05) || step === 0.0625 ? 0.6 : 1)) return shown(r, form); }
  return shown(Math.round(v * (mm ? 10 : 200)) / (mm ? 10 : 200), form);
}
const raw = (v, form) => shown(v, form);

// ------------------------------------------------------------------ what belongs together
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), mean = (l) => l.reduce((s, v) => s + v, 0) / l.length;
/** the round holes that are as big as this one, in the same part */
export const alikeOf = (list, q) => (q.kind !== 'round' ? [q] : list.filter((o) => o.kind === 'round' && o.inside === q.inside && Math.abs(o.r - q.r) < Math.max(0.1, 0.035 * q.r)));
/** how holes at these places (in the form's unit) are laid out: {lay, words, set: the fields} or null. */
export function patternOf(pts, form) {
  const n = pts.length, k = perInch(form), tol = 0.022 * k, P = (v) => placed(v, form), long = (v) => sized(v * 25.4 / k, form, 'length');
  if (n < 2 || n > 60) return null;
  const c = [mean(pts.map((p) => p[0])), mean(pts.map((p) => p[1]))], steps = (list) => { const s = [...list].sort((a, b) => a - b), out = []; for (const v of s) if (!out.length || v - mean(out.at(-1)) > 2.5 * tol) out.push([v]); else out.at(-1).push(v); return out.map(mean); };
  const xs = steps(pts.map((p) => p[0])), ys = steps(pts.map((p) => p[1])), even = (l) => { const g = (l.at(-1) - l[0]) / (l.length - 1); return l.every((v, i) => Math.abs(v - l[0] - i * g) < tol) ? g : 0; }, tight = pts.every((p) => xs.some((x) => Math.abs(p[0] - x) < tol) && ys.some((y) => Math.abs(p[1] - y) < tol));
  if (tight && ys.length === 1 && xs.length === n && even(xs)) return { lay: 'row', words: `a row of ${n}`, set: { way: 'x', n: String(n), gap: long(even(xs)), x: P(xs[0]), y: P(ys[0]) }, raw: { gap: even(xs), x: xs[0], y: ys[0] } };
  if (tight && xs.length === 1 && ys.length === n && even(ys)) return { lay: 'row', words: `a row of ${n}`, set: { way: 'y', n: String(n), gap: long(even(ys)), x: P(xs[0]), y: P(ys[0]) }, raw: { gap: even(ys), x: xs[0], y: ys[0] } };
  if (tight && xs.length > 1 && ys.length > 1 && xs.length * ys.length === n && even(xs) && even(ys)) {
    const plate = form.plate.form === 'rect' ? [form.plate.w, form.plate.h].map(Number) : null, [x0, y0] = plate && form.from === 'middle' ? plate.map((v) => -v / 2) : [0, 0];
    if (plate && n === 4) { const ix = [xs[0] - x0, x0 + plate[0] - xs[1]], iy = [ys[0] - y0, y0 + plate[1] - ys[1]]; if (Math.abs(ix[0] - ix[1]) < 1.6 * tol && Math.abs(iy[0] - iy[1]) < 1.6 * tol && ix[0] > 0 && iy[0] > 0) return { lay: 'corners', words: 'in the four corners', set: { ix: P(mean(ix)), iy: P(mean(iy)) }, raw: { ix: mean(ix), iy: mean(iy) } }; }
    const gx = long(even(xs)), gy = long(even(ys)), g = [Number(gx), Number(gy)], mid = [(xs[0] + xs.at(-1)) / 2, (ys[0] + ys.at(-1)) / 2], square = Math.abs(even(xs) - even(ys)) < 1.4 * tol ? long((even(xs) + even(ys)) / 2) : '';
    return { lay: 'grid', words: n === 4 && square ? 'a square' : `${xs.length} by ${ys.length}`, set: { nx: String(xs.length), ny: String(ys.length), gx: square || gx, gy: square || gy, x: P(mid[0] - (xs.length - 1) * (Number(square) || g[0]) / 2), y: P(mid[1] - (ys.length - 1) * (Number(square) || g[1]) / 2) }, raw: { gx: even(xs), gy: even(ys), x: xs[0], y: ys[0] } };
  }
  if (n < 3) return null;
  const f = circleOf(pts) || (n === 3 && { c, r: mean(pts.map((p) => gap(p, c))), most: 0 });
  if (!f || pts.some((p) => Math.abs(gap(p, f.c) - f.r) > 1.3 * tol)) return null;
  const a = pts.map((p) => Math.atan2(p[1] - f.c[1], p[0] - f.c[0]) * 180 / Math.PI).map((v) => (v < 0 ? v + 360 : v)).sort((u, v) => u - v), one = 360 / n, first = mean(a.map((v, i) => v - i * one)), slack = Math.max(1, 1.3 * tol / f.r * 57.3);
  if (a.some((v, i) => Math.abs(v - i * one - first) > slack)) return null;
  const turn = ((first % one) + one) % one, nice = [0, one / 2, 15, 30, 45, 60, 90].find((v) => Math.abs(((turn - v + one / 2) % one + one) % one - one / 2) < 0.8), deg = nice === undefined ? +turn.toFixed(1) : nice % one;
  return { lay: 'circle', words: `a bolt circle of ${n}`, set: { n: String(n), circle: long(2 * f.r), first: deg ? String(+deg.toFixed(2)) : '', x: P(f.c[0]), y: P(f.c[1]) }, raw: { circle: 2 * f.r, x: f.c[0], y: f.c[1] } };
}

// ------------------------------------------------------------------ one that was found, on the plate
/** in the form's unit, as the photo lies: a circle {c, r}, or an outline {nodes, rect: {at, w, h, r, angle}, pts} */
export function laid(q, photo, form) {
  const k = perInch(form) / 25.4 * photo.scale, p = (v) => onPlate(photo, form, v), out = { ...q, pts: q.pts.map(p) };
  if (q.kind === 'round') return { ...out, c: p(q.c), r: q.r * k };
  if (q.rect) {
    let angle = q.rect.angle + photo.turn, [w, h] = [q.rect.w * k, q.rect.h * k];
    angle -= 180 * Math.round(angle / 180);
    // (turned by a quarter its length is its width)
    if (Math.abs(angle) > 45 && h >= w - 1e-9 ? true : Math.abs(angle) > 45 && w > h && Math.abs(Math.abs(angle) - 90) < 1.5) { [w, h] = [h, w]; angle -= 90 * Math.sign(angle); }
    out.rect = { at: p(q.rect.at), w, h, r: q.rect.r * k, angle };
  }
  out.nodes = q.nodes.map((n) => { const [x, y] = p([n.x, n.y]); return { x, y, r: n.r * k, b: n.b }; });
  return out;
}
const askew = (rect) => Math.abs(rect.angle) > 1.3, isSlot = (rect) => rect.r > 0.455 * Math.min(rect.w, rect.h);
/** what a press on it offers. role: what it most likely is; 'plate': the outline of the part */
export function whatIs(list, id, form) {
  const q = list.find((o) => o.id === id);
  if (!q) return null;
  const photo = form.photo, l = laid(q, photo, form), k = 25.4 / perInch(form), t = (v) => raw(v, form), holds = list.some((o) => o.inside === id), outer = q.inside < 0, roles = [];
  let words;
  if (q.kind === 'round') { roles.push(['hole', 'Hole'], ['pocket', 'Round pocket']); words = `\u2300${t(2 * l.r)}`; } else { roles.push(l.rect && isSlot(l.rect) ? ['slot', 'Slot'] : ['pocket', 'Opening']); words = l.rect ? `${t(l.rect.w)} \u00d7 ${t(l.rect.h)}${l.rect.r ? `, corners ${t(l.rect.r)}` : ''}` : `${l.nodes.length} corners`; }
  roles.push(['plate', 'The part\'s outline']);
  const same = alikeOf(list, q), role = outer && (holds || q.kind !== 'round') ? 'plate' : roles[0][0];
  // (holes that look alike and are not quite: a shadow or dirt lies in some of them)
  const about = q.kind === 'round' && q.inside >= 0 ? list.filter((o) => o.kind === 'round' && o.inside === q.inside && Math.abs(o.r - q.r) < 0.14 * q.r) : [], ds = about.map((o) => 2 * o.r * photo.scale / k), loose = about.length > same.length, group = loose ? about : same, size = middle(group.map((o) => 2 * o.r)) * photo.scale, unsure = about.length > same.length ? `${about.length} holes read \u2300${t(Math.min(...ds))} to ${t(Math.max(...ds))}: a shadow or dirt may lie in them. Measure one` : ragged(q) ? 'Its edge looks ragged: a shadow, dirt, or a torn place. Look at it before you take it' : '';
  // (then they are offered together too, with the size in the middle of them, but only when somebody says so: loose)
  const alike = group.length > 1 ? { n: group.length, ids: group.map((o) => o.id), pattern: patternOf(group.map((o) => onPlate(photo, form, o.c)), form), loose, ...(loose ? { sizes: likely(size, form, 'hole'), dia: t(size / k) } : {}) } : null;
  return { q, laid: l, unsure, role, roles, raw: words, sizes: q.kind === 'round' ? likely(mean(same.map((o) => o.r)) * 2 * photo.scale, form, 'hole') : [], dia: q.kind === 'round' ? t(mean(same.map((o) => o.r)) * 2 * photo.scale / k) : '', alike };
}
const middle = (list) => { const s = [...list].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
/** many short pieces in an outline, shorter than 3 mm: no edge that somebody has made */
const ragged = (q) => !!q.nodes && !q.rect && q.nodes.filter((n, i) => { const m = q.nodes[(i + 1) % q.nodes.length]; return Math.hypot(m.x - n.x, m.y - n.y) < 3; }).length > 3;
/** which of the shapes that are on the plate this one is already, -1: none. shapes: as build_design.js has reckoned them */
export function lies(shapes, q, form) {
  const l = laid(q, form.photo, form), room = [0, 1].map((k) => [Math.min(...l.pts.map((p) => p[k])), Math.max(...l.pts.map((p) => p[k]))]), c = l.c || room.map(([a, b]) => (a + b) / 2), size = l.c ? 2 * l.r : Math.max(...room.map(([a, b]) => b - a));
  return shapes.findIndex((o) => o && (o.fig ? [o.fig] : (o.items || []).map((i) => i.fig)).some((f) => { const big = f.d || Math.max(f.w, f.h); return Math.hypot(f.at[0] - c[0], f.at[1] - c[1]) < 0.12 * size && big > 0.75 * size && big < 1.4 * size; }));
}
/** the same radius where they are nearly the same, and a likely one */
function evenRadii(nodes, form) {
  const k = 25.4 / perInch(form), groups = [];
  for (const n of nodes) if (n.r > 0) { const g = groups.find((o) => Math.abs(mean(o.map((q) => q.r)) - n.r) < 0.09 * n.r + 0.2 / k); if (g) g.push(n); else groups.push([n]); }
  const say = new Map();
  for (const g of groups) { const r = Number(sized(mean(g.map((q) => q.r)) * k, form, 'radius')); for (const n of g) say.set(n, r); }
  return nodes.map((n) => ({ ...n, r: say.get(n) || 0 }));
}
export function shapesOf(list, id, form, { role = '', size = '', together = true } = {}) {
  const w = whatIs(list, id, form), k = 25.4 / perInch(form), T = (v) => raw(v, form), P = (v) => placed(v, form);
  if (!w) return [];
  const { laid: l } = w, is = role || w.role, fresh = (kind) => ({ ...newShape(kind, { ...form, shapes: [] }), deep: 'through' }), at = (c) => ({ x: P(c[0]), y: P(c[1]) }), said = (s, list1) => { s.read = noted(list1.map(([key, v]) => [key, String(s[key]), T(v)])); return s; };
  if (l.kind === 'round' && is === 'hole') {
    const all = together && w.alike ? w.alike.ids.map((i) => laid(list.find((o) => o.id === i), form.photo, form)) : [l], loose = together && w.alike && w.alike.loose, own = loose ? w.alike : w, dia = size || (own.sizes[0] || { text: own.dia }).text, d = (loose ? middle : mean)(all.map((q) => 2 * q.r)), hole = (lay, set) => ({ ...fresh('hole'), lay, type: 'drill', dia, ...set });
    const pattern = all.length > 1 && w.alike.pattern;
    if (pattern) return [said(hole(pattern.lay, pattern.set), [['dia', d], ...Object.entries(pattern.raw)])];
    return all.map((q) => said(hole('one', at(q.c)), [['dia', d], ['x', q.c[0]], ['y', q.c[1]]]));
  }
  if (l.kind === 'round') { const s = { ...fresh('pocket'), form: 'round', dia: size || (likely(2 * l.r * k, form, 'length')[0] || { text: T(2 * l.r) }).text, r: '', ...at(l.c) }; return [said(s, [['dia', 2 * l.r], ['x', l.c[0]], ['y', l.c[1]]])]; }
  const size1 = (v) => sized(v * k, form, 'length');
  if (l.rect && isSlot(l.rect)) { const [long, wide, turn] = l.rect.w >= l.rect.h ? [l.rect.w, l.rect.h, 0] : [l.rect.h, l.rect.w, 90], a = l.rect.angle + turn, deg = Math.abs(a - 90 * Math.round(a / 90)) < 1.3 ? 90 * Math.round(a / 90) : +a.toFixed(1), s = { ...fresh('slot'), w: size1(long), h: size1(wide), angle: deg % 180 ? String(deg) : '', ...at(l.rect.at) }; return [said(s, [['w', long], ['h', wide], ['x', l.rect.at[0]], ['y', l.rect.at[1]]])]; }
  if (l.rect && !askew(l.rect)) { const { rect } = l, r = rect.r * k > 0.6 ? sized(rect.r * k, form, 'radius') : '', s = { ...fresh('pocket'), form: 'rect', w: size1(rect.w), h: size1(rect.h), r, ...at(rect.at) }; return [said(s, [['w', rect.w], ['h', rect.h], ...(r ? [['r', rect.r]] : []), ['x', rect.at[0]], ['y', rect.at[1]]])]; }
  const free = settled(evenRadii(l.nodes, form), l.pts, 0.25 / k);
  if (!free) return [];
  const s = { ...fresh('pocket'), form: 'free', path: free.path, w: T(free.w), h: T(free.h), r: '', x: T(free.mid[0]), y: T(free.mid[1]) };
  return [{ ...s, read: `${noted([['w', s.w, T(free.w)], ['h', s.h, T(free.h)], ['x', s.x, T(free.mid[0])], ['y', s.y, T(free.mid[1])]])} outline=1:1` }];
}
/** The outline that was pressed as the plate. Its longest edge comes to lie along X or Y, and the photo is turned and moved with it, so that both have the same middle */
export function plateFrom(list, id, form) {
  const q = list.find((o) => o.id === id), k = 25.4 / perInch(form), T = (v) => raw(v, form);
  if (!q) return null;
  const now = laid(q, form.photo, form), photo = { ...form.photo };
  let plate, mid;
  if (q.kind === 'round') { const dia = sized(2 * now.r * k, form, 'length'); mid = now.c; plate = { form: 'round', dia, path: '', read: noted([['dia', dia, T(2 * now.r)]]) }; } else {
    // which way its longest straight edge goes
    let long = 0, angle = 0;
    now.nodes.forEach((a, i) => { const b = now.nodes[(i + 1) % now.nodes.length], l = Math.hypot(b.x - a.x, b.y - a.y); if (!a.b && l > long) { long = l; angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; } });
    if (now.rect) ({ angle } = now.rect);
    const by = angle - 90 * Math.round(angle / 90);
    // round the middle of the outline, as it lies
    if (Math.abs(by) > 0.02) { const c = now.rect ? now.rect.at : now.pts.reduce((s, p) => [s[0] + p[0] / now.pts.length, s[1] + p[1] / now.pts.length], [0, 0]), p = offPlate(form.photo, form, c); photo.turn = +(photo.turn - by).toFixed(4); const there = onPlate(photo, form, p); photo.at = [0, 1].map((i) => photo.at[i] + (c[i] - there[i]) * k); }
    const l = laid(q, photo, form);
    if (l.rect) {
      const { rect } = l, r = rect.r * k > 0.6 ? sized(rect.r * k, form, 'radius') : '', [w, h] = [rect.w, rect.h].map((v) => sized(v * k, form, 'length'));
      mid = rect.at;
      plate = { form: 'rect', w, h, r, path: '', read: noted([['w', w, T(rect.w)], ['h', h, T(rect.h)], ...(r ? [['r', r, T(rect.r)]] : [])]) };
    } else {
      const free = settled(evenRadii(l.nodes, form), l.pts, 0.25 / k);
      if (!free) return null;
      const [w, h] = [free.w, free.h].map((v) => sized(v * k, form, 'length'));
      ({ mid } = free);
      plate = { form: 'free', path: free.path, w, h, r: '', read: `${noted([['w', w, T(free.w)], ['h', h, T(free.h)]])} outline=1:1` };
    }
  }
  const size = plate.form === 'round' ? [plate.dia, plate.dia] : [plate.w, plate.h], zero = form.from === 'middle' ? mid : [0, 1].map((i) => mid[i] - Number(size[i]) / 2);
  photo.at = photo.at.map((v, i) => v - zero[i] * k);
  return { plate: { ...form.plate, ...plate }, photo, shift: zero };
}
export { pathOf };
