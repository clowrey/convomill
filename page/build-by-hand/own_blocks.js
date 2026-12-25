// own_blocks.js - somebody's own building blocks in Build: a pattern of shapes that was built by hand once, kept under a name and put into the next part as one thing. No page here
// (test_own_blocks.mjs). Where they are kept: own_kept.js. What is seen and pressed: next_own.js.
// In a form such a block is {kind: 'own', name, units, shapes: [plain shapes, places counted from its middle], x, y, angle, flip: 'yes' (mirrored left to right), n: how many in a row, way, gap}. It carries
// its shapes, so a part stays as it is when the kept one is changed or thrown away. Its sizes stay in the unit it was built in: a metric block on a plate in inches says 6 mm.
// look() and the script see plain shapes instead of it (opened()), each in its place, turned and mirrored; what they find is said of the block again (lookOwn()).
//   newOwn(form, row, plate)      the block to put; row: rowOf(a kept one)
//   keepOf(form, which, more)     what is kept of some shapes of a form: {block, left: [names of those that stay behind, as they belong to the edge of the plate], bad: [and as they can't be made], other: [and as they are on another side]}
//   cleanBlock(raw)               a block from the store or a file, looked through; null: it is none
//   partOfBlock(block, from)      the form of a whole part that was kept
//   copiedTo(form, which, on)     some shapes once more on another side
//   apartOwn(form, i), readOwn(...), pictureOwn(block), nameFor(...), STARTERS
import { KINDS, LENGTHS, asks, boxOf, countFrom, deepAs, drawn, look, newForm, numbers, perInch, seenAs, shown, typed, whole } from './build_design.js';
import { SIX, sideOf } from './build_sides.js';
import { freeFigure, settled } from './build_free.js';
import { fontsOf, isSign } from './build_text.js';
import { figuresOf } from './build_hands.js';
import { isMade, layOf } from './shapes.js';
import { heldIn, tightIn } from '../../planner/tight-sizes/tight_text.js';

export const isOwn = (s) => !!s && s.kind === 'own';
export const hasOwn = (form) => form.shapes.some(isOwn);
/** the plain shapes of look()'s answer, those in blocks too; each has the number `i` of the shape in the list that it belongs to */
export const flatOf = (r) => r.shapes.flatMap((q) => q.parts || [q]);
const MOST = 60, ROW = 12, NAME = 40;
const exact = (v) => String(+v.toFixed(6) + 0), size1 = (units) => (units === 'mm' ? 25.4 : 1), word = (units) => (units === 'mm' ? 'mm' : 'in');
const round = (a, by = 360) => { const v = ((a % by) + by) % by; return by - v < 1e-7 ? 0 : v; }, angleText = (a, by) => { const v = round(a, by); return v < 1e-7 ? '' : exact(v); };
/** the side of the part that something is on, where it isn't the top: a kept block has none, one that is put goes on the side that is looked at */
const SIDE = /^(bottom|front|back|left|right)$/, sideOn = (s) => (SIDE.test(s.on || '') ? { on: s.on } : {});
const atEdge = (s) => ['step', 'tee', 'vee'].includes(s.kind);
/** what a whole part has on another side than its top, by itself */
const onSide = (s) => SIDE.test(s.on || '') && (isMade(s) || (Object.hasOwn(KINDS, s.kind) && s.kind !== 'pad')) && s.lay !== 'corners';
export const cleanName = (text) => String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME).trim();

// ------------------------------------------------------------------ what is asked
const pick = (key, label, list) => ({ key, label, kind: 'pick', list });
export function asksOwn(form, s) {
  const more = Number(s.n) > 1;
  return [pick('n', 'How many', Array.from({ length: ROW }, (_v, i) => [String(i + 1), i ? `${i + 1} in a row` : 'One'])), ...(more ? [pick('way', 'Direction', [['x', 'Along X'], ['y', 'Along Y']]), { key: 'gap', name: 'gap', label: 'From one to the next', kind: 'length' }] : []),
    ...['x', 'y'].map((q) => ({ key: q, name: q, label: `${more ? 'First one, ' : 'Middle, '}${q.toUpperCase()}`, kind: 'place' })), { key: 'angle', name: 'angle', label: 'Turned, degrees', kind: 'angle', none: 0 }];
}
/** what is asked about one of its shapes: holes in the four corners are those of a plate */
export const asksIn = (form, s) => asks(form, s).map((q) => (q.key === 'lay' ? { ...q, list: q.list.filter(([v]) => v !== 'corners') } : q));
/** a form in which only its shapes are, in its own unit, on a plate like the part's: for what is asked about one of them */
export function formIn(form, s) {
  const k = size1(s.units) / perInch(form), { v: p } = numbers(form, null, () => {}), n = (v) => exact((v || perInch(form)) * k);
  return { units: s.units, from: 'middle', plate: { ...newForm(s.units).plate, w: n(p.w ?? p.dia), h: n(p.h ?? p.dia), t: n(p.t) }, shapes: s.shapes, fonts: { ...s.fonts, ...form.fonts } };
}

// ------------------------------------------------------------------ in its place: turned, mirrored, in the other unit
/** a length as it is typed, for a form in another unit: 6 -> 6 mm */
const sized = (text, from, to) => { const t = String(text ?? '').trim(); return !t || from === to || /[a-z"\u2033']\.?\s*$/i.test(t) || typed(t, from) === null ? t : `${t} ${word(from)}`; };
/** a place in the block -> its place in the form */
const spots = (o) => { const a = o.a * Math.PI / 180, [c, s] = [Math.cos(a), Math.sin(a)], f = o.flip ? -1 : 1; return (x, y) => [o.at[0] + (c * f * x - s * y) * o.k, o.at[1] + (s * f * x + c * y) * o.k]; };
/** One shape of a block as a plain one of the form. o: {from, to: the units, k: how many of the new one the old one is, at: where the block's middle lies, a: turned, flip}. One that can't be turned by a number
 *  of its own has `turn`, which look() and the script know */
function placed(s, o) {
  const out = { ...s }, x = typed(s.x, o.from), y = typed(s.y, o.from), put = spots(o), num = (key) => typed(s[key], o.from) || 0;
  for (const key of Object.keys(s)) if (LENGTHS.has(key)) out[key] = sized(s[key], o.from, o.to);
  delete out.read;
  if (x === null || y === null) return out;
  const lies = (px, py) => { [out.x, out.y] = put(px, py).map(exact); }, turn = angleText(o.a), own = (key, by) => { const v = num(key); out[key] = angleText((o.flip ? -v : v) + o.a, by); };
  lies(x, y);
  if (s.kind === 'hole') {
    // (they are counted from their first hole on: mirrored, that is the one at the other end)
    if (o.flip && s.lay === 'row' && s.way !== 'y') lies(x + (num('n') - 1) * num('gap'), y);
    if (o.flip && s.lay === 'grid') lies(x + (num('nx') - 1) * num('gx'), y);
    if (s.lay === 'circle') out.first = angleText(o.a + (o.flip ? 180 - num('first') : num('first')));
    else if (s.lay !== 'one' && turn) out.turn = turn;
  } else if (s.kind === 'slot') own('angle', 180);
  else if (s.kind === 'text') own('angle');
  else if (isMade(s)) {
    if (o.flip && s.row.t === 'row') out.angle = angleText(180 - num('angle') + o.a);
    else if (asks({ units: o.from }, s).some((q) => q.key === 'angle')) own('angle');
    if (o.flip && s.row.t === 'grid') { const w = (num('nx') - 1) * s.row.s.gap * (s.row.u === 'mm' ? 1 / 25.4 : 1) * size1(o.from), a = num('angle') * Math.PI / 180; lies(x + w * Math.cos(a), y + w * Math.sin(a)); }
  } else if (s.form === 'free' && (turn || o.flip || o.k !== 1)) {
    const f = freeFigure(s.path, num('w'), num('h'), [0, 0]), alone = spots({ ...o, at: [0, 0] }), got = f && settled(f.free.nodes.map((q) => { const [u, v] = alone(q.x, q.y); return { x: u, y: v, r: q.r * o.k, b: o.flip ? -q.b : q.b }; }));
    if (got) { Object.assign(out, { path: got.path, w: exact(got.w), h: exact(got.h) }); [out.x, out.y] = put(x, y).map((v, i) => exact(v + got.mid[i])); }
  } else if ((s.kind === 'pocket' || s.kind === 'pad') && s.form === 'rect' && turn) out.turn = turn;
  return out;
}
/** The form without blocks: {form, of: [{i: the shape of the list, j: which of a block's, m: the how manieth in its row}], v: the numbers of each block, wrong} */
function opened(form) {
  const wrong = [], of = [], shapes = [], v = [];
  let fonts = form.fonts;
  form.shapes.forEach((s, i) => {
    if (!isOwn(s)) { of.push({ i }); shapes.push(s); return; }
    const got = numbers(form, s, (key, text) => wrong.push({ i, key, text, warn: false }));
    v[i] = got.v;
    if (s.fonts) fonts = { ...s.fonts, ...fonts };
    if (!got.ok) return;
    const many = Number(got.v.n) || 1, o = { from: s.units, to: form.units, k: perInch(form) / size1(s.units), a: got.v.angle, flip: s.flip === 'yes' };
    for (let m = 0; m < many; m += 1) {
      const by = m * (got.v.gap || 0), at = got.v.way === 'y' ? [got.v.x, got.v.y + by] : [got.v.x + by, got.v.y];
      s.shapes.forEach((q, j) => { of.push({ i, j, m }); shapes.push({ ...placed(q, { ...o, at }), ...sideOn(s), ...(j ? {} : { own: `${s.name}${many > 1 ? `, ${m + 1} of ${many}` : ''}` }) }); });
    }
  });
  return { form: { ...form, shapes, ...(fonts ? { fonts } : {}) }, of, v, wrong };
}
const small = (t) => (/^(T-|V |[A-Z]{2})/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));
/** look() for a form with blocks in it. As ever, but each block is one of its shapes: {parts: its plain ones, items, title, says}, and what is wrong with one of its shapes is said at
 *  the block, key: 'which of its shapes/the field'. flat: the answer for the form without blocks */
export function lookOwn(form) {
  const got = opened(form), flat = look(got.form), wrong = [], said = (q) => { if (!wrong.some((o) => o.i === q.i && o.key === q.key && (o.text === q.text || !o.warn))) wrong.push(q); };
  got.wrong.forEach(said);
  for (const q of flat.wrong) {
    const o = q.i < 0 ? { i: -1 } : got.of[q.i];
    if (o.j === undefined) { said({ ...q, i: o.i }); continue; }
    said({ ...q, i: o.i, key: q.key ? `${o.j}/${q.key}` : '', text: q.key || form.shapes[o.i].shapes.length < 2 ? q.text : `${flat.shapes[q.i].title}: ${small(q.text)}` });
  }
  const t = (v) => shown(v, form), folded = (list) => form.shapes.map((s, i) => {
    const mine = list.filter((_q, n) => got.of[n].i === i).map((q) => ({ ...q, i }));
    if (!isOwn(s)) return mine[0];
    const v = got.v[i], n = Number(v.n) || 1, bad = got.wrong.some((q) => q.i === i), ok = !bad && mine.every((q) => q.ok);
    // (a pad and a text have no cut of their own, but they take room)
    const items = mine.flatMap((q) => (q.items.length ? q.items : q.fig ? [{ it: q, fig: q.fig, z: q.z || 0, floor: q.z || 0, depth: 0, name: 'depth' }] : []));
    return { i, kind: 'own', s, v, ok, base: 'block', n, title: `${s.name}${n > 1 ? ` \u00d7 ${n}` : ''}`, says: bad ? '' : `X${t(v.x)} Y${t(v.y)}${v.angle ? `, turned ${t(v.angle)}\u00b0` : ''}${s.flip === 'yes' ? ', mirrored' : ''}, ${s.shapes.length} ${s.shapes.length > 1 ? 'shapes' : 'shape'}`, items, fig: null, parts: mine, ...(ok || bad ? {} : { ghost: [] }), on: sideOf(s), off: !!flat.plate && sideOf(s) !== flat.plate.on };
  });
  // (a part with something on more than one side has all of it in `all`, and what is behind the side that is looked at in `hidden`)
  let made = null;
  const sides = { all: folded(flat.all).map((q) => ({ ...q, off: false })), hidden: flat.hidden.map((q) => ({ ...q, i: got.of[q.i].i })), cuts: () => (made ||= flat.cuts().map((c) => (c.it.i < 0 ? c : { ...c, it: { ...c.it, i: got.of[c.it.i].i } }))) };
  return { ...flat, ...sides, form: got.form.fonts ? { ...form, fonts: got.form.fonts } : form, flat, shapes: folded(flat.shapes), wrong, ok: !!flat.plate && !wrong.some((q) => !q.warn) };
}
/** Numbers of one of its shapes that somebody has changed in the Python: was, now: the plain shape before and after. They go back into the block, for all in its row */
export function readOwn(form, s, j, was, now) {
  const q = s.shapes[j], k = size1(s.units) / perInch(form), a = -(typed(s.angle, form.units) || 0) * Math.PI / 180, f = s.flip === 'yes' ? -1 : 1, num = (o, key) => typed(o[key], form.units) || 0, other = (key) => String(was[key] ?? '') !== String(now[key] ?? '');
  if (other('x') || other('y')) {
    const [x, y] = ['x', 'y'].map((key) => (num(now, key) - num(was, key)) * k), by = [f * (Math.cos(a) * x - Math.sin(a) * y), Math.sin(a) * x + Math.cos(a) * y];
    ['x', 'y'].forEach((key, n) => { q[key] = exact((typed(q[key], s.units) || 0) + by[n]); });
  }
  for (const key of ['angle', 'first']) if (other(key)) q[key] = angleText((Number(q[key]) || 0) + f * (num(now, key) - num(was, key)));
  for (const key of Object.keys(now)) if (other(key) && !['x', 'y', 'angle', 'first', 'path', 'turn'].includes(key) && !(q.path && /^[wh]$/.test(key) && a)) q[key] = LENGTHS.has(key) ? exact(num(now, key) * k) : now[key];
}

// ------------------------------------------------------------------ putting one, and taking it apart
/** a kept one as a line of the ready-made shapes: newMade() of shapes.js makes the shape of it */
export const rowOf = (block) => ({ t: 'own', id: block.id, n: block.name, block });
const onPlate = (block, w, h) => look({ units: block.units, from: 'middle', plate: { ...newForm(block.units).plate, r: '', w: String(w), h: String(h), t: String(8 * size1(block.units)) }, shapes: block.shapes, fonts: block.fonts || {} });
/** the room a block takes round its middle, in its own unit: [x0, y0, x1, y1] */
export function roomOfBlock(block) {
  const far = 230 * size1(block.units), b = onPlate(block, far, far).shapes.flatMap(figuresOf).map(boxOf);
  return b.length ? [0, 1, 2, 3].map((q) => (q < 2 ? Math.min : Math.max)(...b.map((o) => o[q]))) : [0, 0, 0, 0];
}
/** how far apart they lie in a row, so that some metal stays between them */
export function gapFor(form, s, way = s.way) {
  const [x0, y0, x1, y1] = roomOfBlock(s), a = (typed(s.angle, form.units) || 0) * Math.PI / 180, [w, h] = [x1 - x0, y1 - y0], [c, d] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))], long = (way === 'y' ? w * d + h * c : w * c + h * d) * perInch(form) / size1(s.units), step = form.units === 'mm' ? 5 : 0.25;
  return shown(Math.ceil((long + step / 2) / step - 1e-6) * step, form);
}
/** (with all fields filled in, also those that are asked after another answer) */
const filled = (units, shapes) => whole({ units, from: 'middle', plate: {}, shapes }).shapes;
const ready = new WeakMap();
export function newOwn(form, row, { T = 0, mid }) {
  const { block } = row, key = form.units;
  if (!ready.has(block)) ready.set(block, { shapes: JSON.stringify(filled(block.units, block.shapes)), gaps: {} });
  const got = ready.get(block), s = { kind: 'own', ...sideOn(form), name: block.name, units: block.units, x: shown(mid[0], form), y: shown(mid[1], form), angle: '', flip: '', n: '1', way: 'x', gap: '', shapes: JSON.parse(got.shapes), ...(block.fonts ? { fonts: block.fonts } : {}), ...(block.tight ? { tight: block.tight } : {}) };
  // (it was built in a plate, and may go on a side with a lot of metal behind it now; or it goes on a thinner plate)
  const k = size1(block.units), behind = T * k / perInch(form);
  if (T) s.shapes = s.shapes.map((q) => ({ ...q, ...deepAs(q, block.units, typed(block.t, block.units) || k / 2, behind) }));
  return { ...s, gap: got.gaps[key] ||= gapFor(form, s) };
}
/** what goes along with a block that was put into a form: the letters of its fonts, and the limits of what must be right in it (lines, in the form's unit) */
export function broughtBy(form, s) {
  const out = (s.tight || []).map((q) => tightIn(q, perInch(form) / size1(s.units)));
  if (s.fonts) form.fonts = { ...s.fonts, ...form.fonts };
  delete s.fonts;
  delete s.tight;
  return out;
}
/** how far apart, once something else was said of it: as far as they are long there, if they lay so before (or it was one alone) */
const spacedNow = (form, s, was) => (['n', 'way', 'angle'].some((q) => s[q] !== was[q]) && Number(s.n) > 1 && (!(Number(was.n) > 1) || s.gap === gapFor(form, was)) ? { gap: gapFor(form, s) } : {});
/** something else was said of it; was: as it was -> what changes with that: how far apart they lie, and, with more or fewer of them or in the other direction, where the first one is. The row stays round the
 *  place where its middle was (that of the one there was), and is pushed as far as it takes for all of it to lie on the plate, where there is room for it */
export function answeredOwn(form, s, was) {
  const gap = spacedNow(form, s, was), now = { ...s, ...gap }, num = (o, key) => typed(o[key], form.units), P = s.n === was.n && s.way === was.way ? null : look({ ...form, on: sideOf(s), shapes: [] }).plate;
  const long = (o) => (Number(o.n) > 1 ? (Number(o.n) - 1) * num(o, 'gap') : 0), [before, after] = [long(was), long(now)];
  if (!P || num(s, 'x') === null || num(s, 'y') === null || !Number.isFinite(before) || !Number.isFinite(after) || (Number(now.n) > 1 && num(now, 'gap') === null)) return gap;
  const [x0, y0, x1, y1] = roomOfBlock(s), put = spots({ at: [0, 0], a: num(s, 'angle') || 0, flip: s.flip === 'yes', k: perInch(form) / size1(s.units) }), corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => put(x, y));
  const lies = (key, n, lo, hi) => {
    const middle = num(s, key) + (was.way === key ? before / 2 : 0), over = now.way === key ? after : 0, least = lo - Math.min(...corners.map((q) => q[n])), most = hi - Math.max(...corners.map((q) => q[n])) - over, spare = most - least, edge = Math.min(0.1 * perInch(form), Math.max(0, spare) / 2);
    const v = spare < 0 ? middle - over / 2 : Math.max(least + edge, Math.min(most - edge, middle - over / 2));
    return Math.abs(v - num(s, key)) < 1e-6 ? s[key] : shown(v, form);
  };
  const at = { x: lies('x', 0, P.left, P.right), y: lies('y', 1, P.front, P.back) };
  return { ...gap, ...at };
}

/** a plain shape of a block without its `turn`: the same said in other numbers. null: it can't be said */
function upright(p) {
  const { turn, own, ...s } = p.s, back = Number(turn) || 0;
  if (p.kind === 'hole' && back) return layOf(p.items.map((q) => q.fig.at)).map((lay) => ({ ...s, ...Object.fromEntries(Object.entries(lay).map(([key, v]) => [key, typeof v === 'number' ? exact(v) : v])) }));
  if (!(back % 180)) return [s];
  if (!(back % 90)) return [{ ...s, w: s.h, h: s.w }];
  if (p.kind !== 'pocket') return null;
  // (a rectangle that lies askew is an outline)
  const { w, h, r } = p.v, a = back * Math.PI / 180, got = settled([[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => { const [x, y] = [i * w / 2, j * h / 2]; return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a), r: r || 0, b: 0 }; }));
  return got && [{ ...s, form: 'free', path: got.path, w: exact(got.w), h: exact(got.h) }];
}
/** a block of a form as single plain shapes in its place; null: some of it can't be */
export function apartOwn(form, i) {
  const it = look(seenAs(form, form.shapes[i])).shapes[i];
  if (!it || !it.ok || !it.parts) return null;
  const list = it.parts.map(upright);
  return list.every(Boolean) ? list.flat() : null;
}

// ------------------------------------------------------------------ what is kept
/** a shape with only what is asked about it, as slim() of a form does */
export function slimIn(units, s) {
  const has = Object.fromEntries(asks({ units }, s).filter((q) => String(s[q.key] ?? '').trim()).map((q) => [q.key, String(s[q.key]).trim()]));
  return { kind: s.kind, ...(isMade(s) ? { row: s.row } : {}), ...has };
}
/** a block of a form, as it stands in the script */
export const slimOwn = (form, s) => ({ kind: 'own', name: s.name, units: s.units, ...sideOn(s), ...Object.fromEntries(['x', 'y', 'angle', 'flip', 'n', 'way', 'gap'].filter((q) => String(s[q] ?? '').trim() && (Number(s.n) > 1 || !/^(n|way|gap)$/.test(q))).map((q) => [q, String(s[q]).trim()])), shapes: s.shapes.map((q) => slimIn(s.units, q)) });
/** What is kept of the shapes `which` of a form: {block, left, bad, other}. name; tight: the lines of the part that say what must be right; all: it is the whole part, with its plate. A block that is kept by itself, as it was
 *  put, stays as it is inside. null: nothing of it can be kept */
export function keepOf(form, which, { name = '', tight = [], all = false } = {}) {
  if (all && form.on) form = { ...form, on: 'top' };
  const r = look(form), one = which.length === 1 && !all ? form.shapes[which[0]] : null, left = [], bad = [], other = [];
  if (!r.plate) return null;
  const fonts = (shapes) => { const f = form.fonts || {}, mine = Object.fromEntries(shapes.filter((s) => isSign(s) && f[s.font]).map((s) => [s.font, f[s.font]])); return Object.keys(mine).length ? { fonts: mine } : {}; };
  const limits = (shapes, units) => { const wide = shapes.flatMap((s) => [s.dia, s.fit]).map((v) => typed(v, units)).filter((v) => v !== null), k = size1(units) / perInch(form), held = tight.map((q) => tightIn(q, k)).filter((q) => { const h = heldIn(q); return h && wide.some((v) => Math.abs(v - h.size) < 1e-4 * size1(units)); }); return held.length ? { tight: held } : {}; };
  if (isOwn(one) && one.flip !== 'yes' && !typed(one.angle || '0', form.units) && !(Number(one.n) > 1)) {
    if (!r.shapes[which[0]].ok) return null;
    const shapes = one.shapes.map((s) => slimIn(one.units, s));
    return { block: { name: cleanName(name) || one.name, units: one.units, t: exact(r.plate.T * size1(one.units) / perInch(form)), shapes, ...limits(shapes, one.units), ...fonts(shapes) }, left, bad, other };
  }
  const shapes = [], edge = [], figs = [];
  for (const i of which) {
    const it = r.all[i], s = form.shapes[i], on = sideOf(s);
    if (!all && on !== sideOf(form)) { other.push(it.title); continue; }
    const figures = figuresOf(it), plain = !it.ok ? null : isOwn(s) ? apartOwn(form, i) : [s];
    if (!plain) { bad.push(it.title); continue; }
    if (atEdge(s)) { if (!all) left.push(it.title); edge.push(s); continue; }
    // (in the four corners of a plate: from here on four holes, so far apart)
    // (of a whole part, what is on its other sides goes with its plate)
    const to = on === 'top' || !all ? shapes : edge;
    if (s.lay === 'corners') { const [x, y] = [0, 1].map((q) => figures.map((f) => f.at[q])), a = [Math.min(...x), Math.min(...y)]; to.push({ ...s, lay: 'grid', nx: '2', ny: '2', gx: exact(Math.max(...x) - a[0]), gy: exact(Math.max(...y) - a[1]), x: exact(a[0]), y: exact(a[1]) }); } else to.push(...plain);
    figs.push(...(it.made ? it.items.map((q) => q.fig) : figures));
  }
  if (!(shapes.length || (all && edge.length)) || shapes.length > MOST || edge.length > MOST) return null;
  const b = figs.map(boxOf), mid = all ? null : [0, 1].map((q) => (Math.min(...b.map((o) => o[q])) + Math.max(...b.map((o) => o[q + 2]))) / 2), moved = (s) => ({ ...s, ...Object.fromEntries(['x', 'y'].map((q, n) => { const v = typed(s[q], form.units); return [q, v === null ? '' : exact(v - (mid || r.plateOf(sideOf(s)).mid)[n])]; })) });
  const kept = shapes.map((s) => slimIn(form.units, moved(s))), rest = all ? edge.map((s) => ({ ...slimIn(form.units, moved(s)), ...sideOn(s) })) : [], said = (s) => Object.fromEntries(asks(form, null).filter((q) => String(s[q.key] ?? '').trim()).map((q) => [q.key, String(s[q.key]).trim()]));
  return { left, bad, other, block: { name: cleanName(name) || nameFor(form, which), units: form.units, t: exact(r.plate.T), shapes: kept, ...limits([...kept, ...rest], form.units), ...fonts([...kept, ...rest]), ...(all ? { plate: said(form.plate), edge: rest } : {}) } };
}
/** what some shapes of a form could be called */
export function nameFor(form, which, taken = []) {
  const r = look(form), its = which.map((i) => r.all[i]).filter((q) => q && !atEdge(q.s)), big = (q) => Math.max(0, ...figuresOf(q).map((f) => { const [x0, y0, x1, y1] = boxOf(f); return (x1 - x0) * (y1 - y0); })), named = (q) => isMade(q.s) || isOwn(q.s), list = [...its].sort((a, b) => named(b) - named(a) || big(b) - big(a)), [a, b] = list;
  if (!a) return freeName('My shapes', taken);
  if (!b) return isOwn(a.s) ? a.s.name : freeName(cleanName(a.title), taken);
  if (list.every((q) => q.title === a.title)) return freeName(cleanName(`${list.length} \u00d7 ${a.title}`), taken);
  const two = `${a.title} and ${small(b.title)}`;
  return freeName(cleanName(list.length === 2 && two.length <= NAME ? two : `${a.title.slice(0, NAME - 12)} and ${list.length - 1} more`), taken);
}
export function freeName(name, taken) { const has = new Set(taken.map((q) => q.toLowerCase())); let out = name; for (let n = 2; has.has(out.toLowerCase()); n += 1) out = `${name.slice(0, NAME - 4)} ${n}`; return out; }

/** A block from the store, a script or a file: only numbers, choices and short words that a form can have. Nothing in it is ever run. null: it is none */
export function cleanBlock(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.shapes) || !(raw.shapes.length || (raw.plate && Array.isArray(raw.edge) && raw.edge.length)) || raw.shapes.length > MOST || raw.shapes.some((s) => !s || typeof s !== 'object' || (s.kind !== 'made' && (!Object.hasOwn(KINDS, s.kind) || atEdge(s))) || s.lay === 'corners')) return null;
  const units = raw.units === 'mm' ? 'mm' : 'inch', edge = Array.isArray(raw.edge) ? raw.edge.slice(0, MOST).filter((s) => s && typeof s === 'object' && (atEdge(s) || onSide(s))) : [], all = !!raw.plate && typeof raw.plate === 'object', asked = (plate, form) => Object.fromEntries(asks(form, null).filter((q) => String(plate[q.key] ?? '').trim()).map((q) => [q.key, plate[q.key]]));
  let form = null, last = null;
  try { form = whole({ units, from: 'middle', plate: all ? raw.plate : {}, shapes: raw.shapes }); last = all && edge.length ? whole({ units, from: 'middle', plate: raw.plate, shapes: edge }) : null; } catch { /* it is none */ }
  if (!form || !(form.shapes.length || last)) return null;
  const t = typed(raw.t, units), fonts = fontsOf(raw.fonts), tight = (Array.isArray(raw.tight) ? raw.tight : []).filter((q) => typeof q === 'string' && /^hold_size\("[a-z]{1,10}", [-\d.]{1,14}, tol\([-\d., ]{1,40}\)\)$/.test(q)).slice(0, MOST);
  return { ...(typeof raw.id === 'string' && /^(B\d{1,9}|start-\d)$/.test(raw.id) ? { id: raw.id } : {}), name: cleanName(raw.name) || 'My shapes', units, t: t > 0 ? exact(t) : units === 'mm' ? '12' : '0.5', shapes: form.shapes.map((s) => slimIn(units, s)), ...(tight.length ? { tight } : {}), ...(Object.keys(fonts).length ? { fonts } : {}),
    ...(all ? { plate: asked(form.plate, form), edge: last ? last.shapes.map((s) => ({ ...slimIn(units, s), ...sideOn(s) })) : [] } : {}) };
}
/** a block in a form that comes from a script or the browser's store; null: it is none. texts: its words and numbers as texts, cut short */
export function wholeOwn(o, texts) {
  const b = cleanBlock({ ...o, plate: null }), s = texts(o), choose = (v, list) => (list.includes(v) ? v : list[0]);
  return b && { kind: 'own', name: b.name, units: b.units, x: s.x ?? '', y: s.y ?? '', angle: s.angle ?? '', flip: choose(s.flip, ['', 'yes']), n: choose(s.n, Array.from({ length: ROW }, (_v, i) => String(i + 1))), way: choose(s.way, ['x', 'y']), gap: s.gap ?? '', shapes: filled(b.units, b.shapes), ...sideOn(s) };
}

// ------------------------------------------------------------------ to another side
/** The shapes `which` of one side once more on the side `on`: where they are on theirs, or in its middle when there is no room there. A list; pads stay, they are for the top */
export function copiedTo(form, which, on) {
  const r = look(seenAs(form, form.shapes[which[0]])), list = which.filter((i) => form.shapes[i].kind !== 'pad'), P = r.plate, to = look({ ...form, on, shapes: [] }).plate, k = perInch(form);
  if (!list.length || !P || !to || to.on !== on) return [];
  const boxes = list.flatMap((i) => (form.shapes[i].lay === 'corners' || atEdge(form.shapes[i]) ? [] : figuresOf(r.shapes[i]))).map(boxOf), mid = boxes.length ? [0, 1].map((q) => (Math.min(...boxes.map((b) => b[q])) + Math.max(...boxes.map((b) => b[q + 2]))) / 2) : to.mid;
  const at = (by) => list.map((i) => {
    const { on: _on, read, ...s } = structuredClone(form.shapes[i]), t = size1(s.units) / k, own = isOwn(s) ? { shapes: s.shapes.map((q) => ({ ...q, ...deepAs(q, s.units, P.T * t, to.T * t) })) } : deepAs(s, form.units, P.T, to.T);
    return { ...s, ...own, ...(on === 'top' ? {} : { on }), ...Object.fromEntries(['x', 'y'].filter((q) => q in s).map((q, n) => { const v = typed(s[q], form.units); return [q, v === null ? s[q] : shown(v + by[n], form)]; })) };
  });
  const bad = (add) => look({ ...form, on, shapes: [...form.shapes, ...add] }).wrong.filter((q) => !q.warn && q.i >= form.shapes.length).length, here = at([0, 0]), there = at([to.mid[0] - mid[0], to.mid[1] - mid[1]]);
  return bad(here) && bad(there) < bad(here) ? there : here;
}

// ------------------------------------------------------------------ a whole part
/** The form of a part that was kept as a whole: its plate, its pattern as one, and what belongs to the edges. from: where its places are counted from */
export function partOfBlock(block, from) {
  const bare = { units: block.units, from: 'middle', plate: { ...newForm(block.units).plate, r: '', ...block.plate }, shapes: [] }, rest = block.edge || [];
  // (each side has what is on it as one; a shape alone needs no block)
  const put = (on, shapes) => newOwn(on === 'top' ? bare : { ...bare, on }, rowOf({ ...block, shapes }), { mid: [0, 0] }), sides = SIX.slice(1).flatMap(([on]) => { const mine = rest.filter((s) => s.on === on && !atEdge(s)); return mine.length > 1 ? [put(on, mine)] : mine; });
  const form = whole({ ...bare, shapes: [...(block.shapes.length > 1 ? [put('top', block.shapes)] : block.shapes), ...sides, ...rest.filter(atEdge)] });
  return countFrom(form, from === 'middle' ? 'middle' : 'corner');
}

// ------------------------------------------------------------------ its picture, and a few words
const pictures = new Map();
/** a small drawing of its shapes from above, as an SVG text */
export function pictureOwn(block) {
  const key = JSON.stringify([block.units, block.plate, block.shapes, block.edge]);
  if (pictures.has(key)) return pictures.get(key);
  let out = '<svg viewBox="0 0 24 20" aria-hidden="true"></svg>';
  try {
    const plain = !block.plate, b = plain ? roomOfBlock(block) : null, half = plain && [0, 1].map((q) => 1.2 * Math.max(-b[q], b[q + 2], 0.02));
    const r = plain ? onPlate(block, 2 * half[0], 2 * half[1]) : look({ units: block.units, from: 'middle', plate: { ...newForm(block.units).plate, r: '', ...block.plate }, shapes: [...block.shapes, ...(block.edge || [])] }), p = drawn(r);
    const [x0, y0, x1, y1] = b || [r.plate.left, r.plate.front, r.plate.right, r.plate.back], big = Math.max(x1 - x0, 1.2 * (y1 - y0)) * 1.12 || 1, [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2], n = (v) => +(v * p.k).toFixed(1);
    out = `<svg class="own" viewBox="${n(cx - big / 2)} ${n(-cy - big / 2.4)} ${n(big)} ${n(big / 1.2)}" aria-hidden="true">${plain ? '' : `<path class="edge" d="${p.plate}"/>`}${p.shapes.map((q) => `<path class="${q.what === 'outline' ? 'edge' : 'lit'}" d="${q.d}"/>`).join('')}${plain ? '' : r.hidden.map((q) => `<path class="edge" stroke-dasharray="3 2" d="M${q.pts.map((o) => `${n(o[0])} ${n(-o[1])}`).join('L')}Z"/>`).join('')}</svg>`;
  } catch { /* an empty one */ }
  if (pictures.size > 200) pictures.clear();
  pictures.set(key, out);
  return out;
}
export function saysOfBlock(block) {
  if (block.plate) { const p = block.plate; return `Whole part, ${p.form === 'round' ? `\u2300${p.dia}` : `${p.w} \u00d7 ${p.h}`} \u00d7 ${p.t} ${word(block.units)}`; }
  const [x0, y0, x1, y1] = roomOfBlock(block), t = (v) => String(+v.toFixed(block.units === 'mm' ? 1 : 2)), n = block.shapes.length;
  return `${n} ${n > 1 ? 'shapes' : 'shape'}, ${t(x1 - x0)} \u00d7 ${t(y1 - y0)} ${word(block.units)}`;
}

// ------------------------------------------------------------------ two to begin with
const grid = (wide, high, more) => ({ kind: 'hole', lay: 'grid', nx: '2', ny: '2', gx: String(wide), gy: String(high), x: String(-wide / 2), y: String(-high / 2), deep: 'through', ...more });
export const STARTERS = [
  // a stepper motor of 42 mm (NEMA 17) that is let in: its seat, the opening for its ring, its four screws, and four threads to hang the plate up by
  { id: 'start-1', name: 'Motor mount with its pocket', units: 'mm', t: '10', shapes: [{ kind: 'pocket', form: 'rect', w: '43', h: '43', r: '4', x: '0', y: '0', deep: 'depth', depth: '3' }, { kind: 'pocket', form: 'round', dia: '22.5', x: '0', y: '0', deep: 'through' }, grid(31, 31, { type: 'drill', dia: '3.4' }), grid(54, 54, { type: 'thread', thread: 'M4x0.7' })] },
  // what a fixture has again and again: two pins that say where the part lies, and threads for its clamps
  { id: 'start-2', name: 'Two pins and four clamp threads', units: 'inch', t: '0.5', shapes: [{ kind: 'hole', lay: 'row', way: 'x', n: '2', gap: '1.5', x: '-0.75', y: '0', type: 'ream', fit: '0.25', deep: 'through' }, grid(2.5, 1.5, { type: 'thread', thread: '1/4-20' })] },
];
