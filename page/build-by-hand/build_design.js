// build_design.js - a part put together on the page from a few typed numbers: a plate with holes, pockets, slots, T-slots, V grooves, steps, raised pads
// and a text. What is asked about each of them, what can't be (in words), the picture from above, and the build123d script that
// makes the part and brings the form back later. The card itself: next_build.js. No page here (tested with node --test).
//   newForm(units), newShape(kind, form)   something good to begin with; every number in it is a text, as typed
//   asks(form, shape)                      what is asked about a shape (null: the plate): fields and choices
//   look(form)                             the part in numbers, as seen from the side form.on (none: from above), and what is wrong with it
//   buildScript(form, look(form), origin)  the script;  readScript(script) -> the form again, null: somebody has changed the Python
// Depths count from the surface a shape begins in: a hole in a pocket begins at the pocket's floor, whatever comes first in the list.
import { halves, pointsOf, pointAt } from '../../planner/read-files/dxf.js';
import { isDrill, pictureOf } from '../../planner/read-files/dxf_design.js';
import { awayFree, facePoints, freeFigure, innerOf, loopOfFree, nodesOf, pathOver, pathTimes } from './build_free.js';
import { typedLength } from '../../planner/read-program/next_steps.js';
import { turnField, turnedText } from '../part/both_units.js';
import { photoOf, readIn, remark } from '../photo/photo_notes.js';
import { OWN, WAYS, fontLines, fontList, fontsIn, fontsOf, isSign, pictureOfText, roomOf, saysOfText, sizesFor, wrongWith } from './build_text.js';
import { SCREWS, THREADS } from '../../planner/holes/screw_sizes.js';
import { apartOf, asksMade, baseOf, cleanRow, isMade, linesOf, makeOf, newMade } from './shapes.js';
import { lacksOf } from '../../planner/letters/text_on_part.js';
import { NAMES, SIX, edgeWord, farFrom, flatSides, leftBy, onPart, roomOf as roomOn, seenFrom, sideOf, sizeOf, wordsOn } from './build_sides.js';
import { apartOwn, asksOwn, flatOf, hasOwn, isOwn, lookOwn, readOwn, slimOwn, wholeOwn } from './own_blocks.js';

export { SCREWS };
export const perInch = (form) => (form.units === 'mm' ? 25.4 : 1);
export const unitOf = (form) => (form.units === 'mm' ? 'mm' : 'in');
/** a number as it is shown and typed: 0.257, 12.5 */
export const shown = (v, form) => String(+v.toFixed(perInch(form) > 1 ? 2 : 4) + 0);
const low = (s) => (/^(T-|V |[A-Z]{2})/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** the sizes of a screw's hole in the form's units, as texts */
export function screwSizes(name, form) {
  const s = SCREWS.find((q) => q.name === name) || SCREWS[5], k = s.units === form.units ? 1 : s.units === 'mm' ? 1 / 25.4 : 25.4, t = (v) => shown(v * k, form);
  return { screw: s.name, hole: t(s.hole), head: t(s.head), sink: t(s.sink), flat: t(s.flat), cone: s.units === 'mm' ? '90' : '82' };
}
/** the names in the form's own kind first */
const mine = (list, form, metric) => { const mm = form.units === 'mm'; return [...list.filter((q) => metric(q) === mm), ...list.filter((q) => metric(q) !== mm)].map((q) => [q.name, q.name]); };

// ------------------------------------------------------------------ the letters' widths, as stick_font.py draws them (a capital is 8 high)
const WIDE = Object.fromEntries(Object.entries({ 0: 'I\'', 0.5: 'i.:!', 0.8: ',', 1.05: ';', 1.64: 'l', 1.8: '"', 1.9: '1', 2: '()', 2.01: 'j', 2.4: '\u00b0', 2.9: 't', 3.09: 'r', 3.2: '-', 3.34: 'f', 3.64: 'J', 3.75: 's', 3.8: '/', 3.83: 'c',
  3.9: 'z', 3.93: '?', 3.95: '3', 4: 'kx\u00d7<>', 4.2: 'hnuv8', 4.3: 'L', 4.4: 'abdegpqy+\u00b1=', 4.6: 'EFo7_', 4.7: 'S2', 4.73: '5', 4.8: '069', 4.95: 'P', 5: 'KRZ4', 5.01: 'C', 5.05: 'B', 5.2: 'HNUX', 5.3: '&', 5.4: 'DY\u2300', 5.6: 'GTV',
  5.8: 'O#', 6: 'AQ', 6.4: 'Mw', 6.6: 'm', 7: '%', 8: 'W' }).flatMap(([w, chars]) => [...chars].map((c) => [c, Number(w)])));
const SAME = { '\u00d8': '\u2300', '\u00f8': '\u2300', '\u2205': '\u2300', '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u2010': '-', '\u2011': '-', '\u2019': '\'', '\u2018': '\'', '\u2032': '\'', '\u201c': '"', '\u201d': '"', '\u2033': '"', '\u00ba': '\u00b0', '\u00a0': ' ', '\t': ' ' };
const side = (c, round, upright) => (round.includes(c) ? 1.2 : upright.includes(c) ? 1.45 : 1.05);
/** the signs of a text that there are no letters for */
export const strangeIn = (text) => [...new Set([...String(text)].map((c) => SAME[c] || c).filter((c) => c !== ' ' && c !== '\n' && !Object.hasOwn(WIDE, c)))];
/** how long a text is whose capitals are 1 high: its longest line */
export function textLength(text) {
  if (String(text).includes('\n')) return Math.max(...String(text).split('\n').map(textLength));
  let x = 0, last = '';
  for (const c of [...String(text).trim()].map((q) => SAME[q] || q)) {
    if (c === ' ') { x += 3.6; continue; }
    if (last) x += side(last, 'BDOPQSbeops03589%\u2300\u00b0)G', 'HIJMNUdghijmnqu1\'"_!a') + side(c, 'CGOQcdegoq0689&%\u2300\u00b0(', 'BDEFHIKLMNPRUbhiklmnpru\'"_!');
    x += Object.hasOwn(WIDE, c) ? WIDE[c] : 0;
    last = c;
  }
  return x / 8;
}

// ------------------------------------------------------------------ what is asked
export const KINDS = { hole: 'Holes', pocket: 'Pocket', slot: 'Slot', tee: 'T-slot', vee: 'V groove', step: 'Step', pad: 'Raised pad', ring: 'Ring groove', text: 'Text' };
/** T-slots by the bolts they are for, in inches: [the mouth's width, the width under it, how high that is], as wide and high as the usual cutter for them */
const TEES = { '1/4': [0.281, 0.5625, 0.234], '5/16': [0.344, 0.6875, 0.266], '3/8': [0.4375, 0.8125, 0.328], '1/2': [0.5625, 0.96875, 0.391], '5/8': [0.6875, 1.25, 0.484] };
const teeOf = (s, k) => TEES[s.nut || '1/4'].map((v) => +(v * k).toFixed(5));
/** goes from one side of the plate to the other; and how deep a V groove gets by its width and angle */
const isLong = (s) => s.kind === 'tee' || s.kind === 'vee', veeDeep = (s, v) => v.w / 2 / Math.tan(Number(s.vee) * Math.PI / 360);
const choice = (key, label, list) => ({ key, label, kind: 'pick', list });
const size = (key, name, label, more) => ({ key, name, label, kind: 'length', ...more });
const at = (what) => ['x', 'y'].map((q) => ({ key: q, name: q, label: `${what}${q.toUpperCase()}`, kind: 'place' }));
const degrees = (key, name, label) => ({ key, name, label, kind: 'angle', none: 0 });
const count = (key, name, label) => ({ key, name, label, kind: 'count' });
const deep = (s, label = 'Depth') => [choice('deep', 'How deep', [['through', 'Through'], ['depth', 'To a depth']]), ...(s.deep === 'depth' ? [size('depth', 'depth', label)] : [])];
const SIDES = [['front', 'Along the front'], ['back', 'Along the back'], ['left', 'Along the left'], ['right', 'Along the right'], ['front left', 'Front left corner'], ['front right', 'Front right corner'], ['back left', 'Back left corner'], ['back right', 'Back right corner']];
const isCorner = (where) => where.includes(' '), cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const FORM = choice('form', 'Shape', [['rect', 'Rectangle'], ['round', 'Round']]);
/** (one that was traced has an outline of its own to choose besides: build_free.js) */
const formOf = (s) => (s.path ? { ...FORM, list: [...FORM.list, ['free', 'Outline']] } : FORM);
const box = (s) => (s.form === 'free' ? [size('w', 'length', 'Length, in X'), size('h', 'width', 'Width, in Y'), { key: 'path', label: 'Outline', kind: 'path' }] : s.form === 'round' ? [size('dia', 'diameter', 'Diameter')] : [size('w', 'length', 'Length, in X'), size('h', 'width', 'Width, in Y'), size('r', 'corner', 'Corner radius', { none: 0 })]);

/** What is asked about a shape, or about the plate (null), one after the other: {key, label, kind: 'pick' (a choice of list [[value,
 *  words]]), 'words', 'length', 'place', 'angle' or 'count', name: what it is called in the script, none: what an empty field means} */
export function asks(form, s) {
  if (!s) return [formOf(form.plate), ...box(form.plate), size('t', 'thickness', 'Thickness')];
  if (isMade(s)) return asksMade(form, s);
  if (isOwn(s)) return asksOwn(form, s);
  if (s.kind === 'ring') return [size('dia', 'diameter', 'Outside, diameter'), size('w', 'width', 'Width of the groove'), size('depth', 'depth', 'Depth'), ...at('Middle, ')];
  if (s.kind === 'hole') {
    const lay = { one: at(''), row: [choice('way', 'Direction', [['x', 'Along X'], ['y', 'Along Y']]), count('n', 'count', 'How many'), size('gap', 'gap', 'From one to the next'), ...at('First hole, ')],
      grid: [count('nx', 'columns', 'How many along X'), count('ny', 'rows', 'How many along Y'), size('gx', 'gap_x', 'Apart in X'), size('gy', 'gap_y', 'Apart in Y'), ...at('First hole, ')],
      circle: [count('n', 'count', 'How many'), size('circle', 'circle', 'Circle, diameter'), degrees('first', 'first', 'First hole at, degrees'), ...at('Middle, ')],
      corners: [size('ix', 'inset_x', 'In from left and right'), size('iy', 'inset_y', /^(top|bottom)$/.test(sideOf(s)) ? 'In from front and back' : 'In from top and bottom')] }[s.lay];
    const screw = choice('screw', 'Screw', mine(SCREWS, form, (q) => q.units === 'mm')), hole = size('hole', 'diameter', 'Hole, diameter');
    const type = { drill: [size('dia', 'diameter', 'Diameter')], thread: [choice('thread', 'Thread', mine(THREADS, form, (q) => !!q.metric))], ream: [size('fit', 'diameter', 'Diameter')],
      cbore: [screw, hole, size('head', 'head', 'Head, diameter'), size('sink', 'head_depth', 'Head, depth')],
      csink: [screw, hole, size('flat', 'head', 'Head, diameter'), choice('cone', 'Countersink', [['82', '82\u00b0'], ['90', '90\u00b0'], ['100', '100\u00b0']])] }[s.type];
    return [choice('lay', 'Where', [['one', 'One place'], ['row', 'A row'], ['grid', 'A grid'], ['circle', 'A bolt circle'], ['corners', 'In the four corners']]), ...lay,
      choice('type', 'Kind', [['drill', 'Drilled'], ['thread', 'Threaded'], ['ream', 'Reamed'], ['cbore', 'Counterbored for a screw'], ['csink', 'Countersunk for a screw']]), ...type, ...deep(s, s.type === 'thread' ? 'Depth of thread' : s.type === 'ream' ? 'Reamed to' : 'Depth')];
  }
  if (s.kind === 'pocket') return [formOf(s), ...box(s), ...at('Middle, '), ...deep(s)];
  if (s.kind === 'slot') return [size('w', 'length', 'Length, overall'), size('h', 'width', 'Width'), degrees('angle', 'angle', 'Turned, degrees'), ...at('Middle, '), ...deep(s)];
  // (from one side of the plate to the other: its cutter comes in from beside it)
  if (s.kind === 'tee') return [choice('way', 'Direction', [['x', 'Along X'], ['y', 'Along Y']]), { key: s.way === 'y' ? 'x' : 'y', name: s.way === 'y' ? 'x' : 'y', label: `Its middle at ${s.way === 'y' ? 'X' : 'Y'}`, kind: 'place' }, choice('nut', 'For bolts of', Object.keys(TEES).map((q) => [q, `${q} in`])), size('depth', 'depth', 'Depth, all of it')];
  if (s.kind === 'vee') return [choice('way', 'Direction', [['x', 'Along X'], ['y', 'Along Y']]), { key: s.way === 'y' ? 'x' : 'y', name: s.way === 'y' ? 'x' : 'y', label: `Its middle at ${s.way === 'y' ? 'X' : 'Y'}`, kind: 'place' }, size('w', 'width', 'Width at the top'), choice('vee', 'Angle between its sides', [['90', '90\u00b0'], ['60', '60\u00b0'], ['120', '120\u00b0']])];
  if (s.kind === 'step') return [choice('where', 'Where', sideOf(s) === 'top' ? SIDES : SIDES.map(([v]) => [v, isCorner(v) ? cap(`${edgeWord(sideOf(s), v)} corner`) : `Along the ${edgeWord(sideOf(s), v)}`])), ...(isCorner(s.where) ? [size('w', 'length', 'Length, in X'), size('h', 'width', 'Width, in Y'), size('r', 'corner', 'Radius in its corner', { none: 0 }), ...deep(s, 'How much lower')] : [size('w', 'width', 'How wide'), size('depth', 'depth', 'How much lower')])];
  if (s.kind === 'pad') return [FORM, ...box(s), ...at('Middle, '), size('up', 'height', 'Stands up by')];
  return [{ key: 'text', label: 'Text', kind: 'words' }, choice('cut', 'Letters', WAYS), ...(isSign(s) ? [choice('font', 'Font', fontList(form))] : []), size('height', 'height', 'Height of the letters'), degrees('angle', 'angle', 'Turned, degrees'), ...at('Middle, '), size('depth', 'depth', s.cut === 'carve' ? 'Depth at most' : 'Depth')];
}

// ------------------------------------------------------------------ numbers
const FRACTION = { '\u00bc': '1/4', '\u00bd': '1/2', '\u00be': '3/4', '\u215b': '1/8', '\u215c': '3/8', '\u215d': '5/8', '\u215e': '7/8' };
/** a length as people type it (typedLength(), and 1-1/4, 1\u00bd, 6 mm, 1/4", 45\u00b0) in the form's units; null: it is none */
export function typed(text, units) {
  const s = String(text ?? '').replace(/[\u00bc-\u00be\u215b-\u215e]/g, (c) => ` ${FRACTION[c]}`).replace(/\u00b0/g, '').replace(/(\d)-(?=\d+\/\d)/, '$1 ').replace(/\s+/g, ' ').trim();
  const m = s.match(/^(.*\d)\s*(mm|inches|inch|in|"|\u2033|'')\.?$/i), v = typedLength(m ? m[1] : s);
  if (v === null || !Number.isFinite(v)) return null;
  const is = !m ? units : m[2].toLowerCase() === 'mm' ? 'mm' : 'inch';
  return (is === units ? v : is === 'mm' ? v / 25.4 : v * 25.4) + 0;
}
const MOST = { inch: 240, mm: 6000 };
/** what is typed for these fields in numbers: {v, ok}; what is none is said by wrong(key, words) */
export function numbers(form, s, wrong) {
  const from = s || form.plate, v = {}, small = 0.0005 * perInch(form);
  let ok = true;
  const no = (q, text) => { ok = false; wrong(q.key, text); };
  for (const q of asks(form, s)) {
    const text = String(from[q.key] ?? '').trim();
    if (q.kind === 'pick' || q.kind === 'words') { v[q.key] = text; continue; }
    if (q.kind === 'path') { v[q.key] = text; if (!nodesOf(text)) no(q, 'There is no outline: choose a rectangle or a round one'); continue; }
    if (!text && q.none !== undefined) { v[q.key] = q.none; continue; }
    const n = typed(text, form.units);
    v[q.key] = n;
    if (!text) no(q, 'Type a number');
    else if (n === null) no(q, `Type a number, such as ${q.kind === 'count' ? '4' : q.kind === 'angle' ? '45' : form.units === 'mm' ? '12.5' : '1.25 or 1 1/4'}`);
    else if (q.kind === 'count') { if (!Number.isInteger(n) || n < 1 || n > 200) no(q, 'A whole number from 1 to 200'); }
    else if (q.kind === 'angle') { if (Math.abs(n) > 360) no(q, 'From 0 to 360 degrees'); }
    else if (Math.abs(n) > MOST[form.units]) no(q, 'That is too big for a mill');
    else if (q.kind === 'length' && n < (q.none === undefined ? small : 0)) no(q, n > 0 ? 'That is too small' : 'It has to be more than 0');
  }
  return { v, ok };
}

// ------------------------------------------------------------------ figures: {at, d} a circle, {at, d, in} a ring, {at, w, h, r, angle} a rectangle with round corners, {at, hex: across its flats, angle} with a corner to the right
const EPS = 1e-6;
export const area = (f) => (f.d ? Math.PI * (f.d * f.d - (f.in || 0) ** 2) / 4 : f.hex ? 0.866 * f.hex * f.hex : f.w * f.h);
/** how far a point is from a figure; less than 0: in it */
export function away(f, p) {
  if (f.free) return awayFree(f, p);
  let x = p[0] - f.at[0], y = p[1] - f.at[1];
  if (f.d) return f.in ? Math.max(Math.hypot(x, y) - f.d / 2, f.in / 2 - Math.hypot(x, y)) : Math.hypot(x, y) - f.d / 2;
  if (f.angle) { const a = -f.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); [x, y] = [c * x - s * y, s * x + c * y]; }
  if (f.hex) return Math.max(Math.abs(y), Math.abs(x) * Math.sqrt(3) / 2 + Math.abs(y) / 2) - f.hex / 2;
  const qx = Math.abs(x) - f.w / 2 + f.r, qy = Math.abs(y) - f.h / 2 + f.r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - f.r;
}
/** a figure as a loop, as dxf_design.js draws them: {round, pieces, box} */
function loopOf(f) {
  if (f.free) return loopOfFree(f);
  if (f.d) { const r = f.d / 2, [x, y] = f.at; return { round: { c: f.at, r }, pieces: halves({ c: f.at, r }), box: [x - r, y - r, x + r, y + r] }; }
  const a = (f.angle || 0) * Math.PI / 180, put = (x, y) => [f.at[0] + Math.cos(a) * x - Math.sin(a) * y, f.at[1] + Math.sin(a) * x + Math.cos(a) * y];
  if (f.hex) { const c = Array.from({ length: 6 }, (_v, i) => put(f.hex / Math.sqrt(3) * Math.cos(i * Math.PI / 3), f.hex / Math.sqrt(3) * Math.sin(i * Math.PI / 3))), [xs, ys] = [0, 1].map((q) => c.map((p) => p[q])); return { round: null, pieces: c.map((p, i) => ({ a: p, b: c[(i + 1) % 6] })), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; }
  const [u, v] = [f.w / 2 - f.r, f.h / 2 - f.r], pieces = [], corners = [[u, v], [-u, v], [-u, -v], [u, -v]];
  corners.forEach(([x, y], i) => {
    const c = put(x, y), next = put(...corners[(i + 1) % 4]), t = (n) => { const w = a + n * Math.PI / 2; return [f.r * Math.cos(w), f.r * Math.sin(w)]; }, on = (p, q) => [p[0] + q[0], p[1] + q[1]];
    if (f.r > 0) pieces.push({ a: on(c, t(i)), b: on(c, t(i + 1)), m: on(c, t(i + 0.5)), c, r: f.r, w: Math.PI / 2 });
    if (Math.hypot(c[0] - next[0], c[1] - next[1]) > 1e-9) pieces.push({ a: on(c, t(i + 1)), b: on(next, t(i + 1)) });
  });
  return { round: null, pieces, box: pointsOf(pieces, 1e-3 * Math.max(f.w, f.h)).reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]) };
}
/** the room it takes: [x0, y0, x1, y1] */
export const boxOf = (f) => loopOf(f).box;
/** points all along a figure's edge */
export function edgeOf(f) {
  const round = (d) => Array.from({ length: 24 }, (_v, i) => [f.at[0] + d / 2 * Math.cos(i * Math.PI / 12), f.at[1] + d / 2 * Math.sin(i * Math.PI / 12)]);
  return f.edge || (f.edge = f.d ? [...round(f.d), ...(f.in ? round(f.in) : [])]
    : loopOf(f).pieces.flatMap((s) => Array.from({ length: s.c ? 6 : 12 }, (_v, i) => pointAt(s, i / (s.c ? 6 : 12)))));
}
function crossed(a, b) {
  const turn = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), [A, B] = [edgeOf(a), edgeOf(b)];
  return A.some((p, i) => { const q = A[(i + 1) % A.length]; return B.some((r, j) => { const s = B[(j + 1) % B.length]; return turn(p, q, r) * turn(p, q, s) < 0 && turn(r, s, p) * turn(r, s, q) < 0; }); });
}
const reach = (f) => (f.d ? f.d / 2 : f.hex ? f.hex / Math.sqrt(3) : Math.hypot(f.w, f.h) / 2);
/** how far two figures are apart; less than 0: they have some place in common */
export function apart(a, b) {
  const rough = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) - reach(a) - reach(b);
  if (rough > Math.max(reach(a), reach(b))) return rough;
  if (a.d && b.d && (a.in || b.in)) { const c = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]); return Math.max(c - (a.d + b.d) / 2, a.in ? (a.in - b.d) / 2 - c : -Infinity, b.in ? (b.in - a.d) / 2 - c : -Infinity); }
  if (a.d && !a.in) return away(b, a.at) - a.d / 2;
  if (b.d && !b.in) return away(a, b.at) - b.d / 2;
  const d = Math.min(...edgeOf(a).map((p) => away(b, p)), ...edgeOf(b).map((p) => away(a, p)));
  return d > 0 && !a.in && !b.in && crossed(a, b) ? -1e-3 : d;
}
/** whether all of a lies in b */
export const within = (a, b) => (a.d && !(a.in && b.in) ? away(b, a.at) <= EPS - a.d / 2 : edgeOf(a).every((p) => away(b, p) <= EPS));

// ------------------------------------------------------------------ all of it, in numbers
const slope = (s) => Math.tan(Number(s.cone) * Math.PI / 360);
const threadOf = (s) => THREADS.find((q) => q.name === s.thread) || THREADS[0];
function titleOf(form, s, v, n) {
  const t = (q) => shown(q, form), wide = s.form === 'round' ? `\u2300${t(v.dia || 0)}` : `${t(v.w || 0)} \u00d7 ${t(v.h || 0)}`;
  if (s.kind === 'hole') return `${n > 1 ? `${n} holes` : 'Hole'} ${{ drill: () => `\u2300${t(v.dia)}`, thread: () => s.thread, ream: () => `\u2300${t(v.fit)} reamed`, cbore: () => `for a ${s.screw} screw, counterbored`, csink: () => `for a ${s.screw} screw, countersunk` }[s.type]()}`;
  if (s.kind === 'pocket') return `Pocket ${wide}`;
  if (s.kind === 'ring') return `Ring groove \u2300${t(v.dia || 0)}`;
  if (s.kind === 'slot') return `Slot ${t(v.w)} \u00d7 ${t(v.h)}`;
  if (s.kind === 'tee') return `T-slot for ${s.nut} in bolts`;
  if (s.kind === 'vee') return `V groove ${t(v.w)} \u00d7 ${s.vee}\u00b0`;
  if (s.kind === 'step') return isCorner(s.where) ? `Step, ${edgeWord(sideOf(s), s.where)} corner` : `Step along the ${edgeWord(sideOf(s), s.where)}`;
  return s.kind === 'pad' ? `Raised pad ${wide}` : `Text \u201c${v.text.replace(/\s+/g, ' ')}\u201d`;
}
/** where the holes of a group are; one in a block (own_blocks.js) can be turned round its first hole */
function placesOf(s, v, P) {
  if (s.turn) { const a = Number(s.turn) * Math.PI / 180, [c, d] = [Math.cos(a), Math.sin(a)]; return placesOf({ ...s, turn: '' }, v, P).map(([x, y]) => [v.x + c * (x - v.x) - d * (y - v.y), v.y + d * (x - v.x) + c * (y - v.y)]); }
  if (s.lay === 'one') return [[v.x, v.y]];
  if (s.lay === 'row') return Array.from({ length: v.n }, (_v, i) => (s.way === 'y' ? [v.x, v.y + i * v.gap] : [v.x + i * v.gap, v.y]));
  if (s.lay === 'grid') return Array.from({ length: v.nx * v.ny }, (_v, i) => [v.x + (i % v.nx) * v.gx, v.y + Math.floor(i / v.nx) * v.gy]);
  if (s.lay === 'circle') return Array.from({ length: v.n }, (_v, i) => { const a = (v.first + i * 360 / v.n) * Math.PI / 180; return [v.x + v.circle / 2 * Math.cos(a), v.y + v.circle / 2 * Math.sin(a)]; });
  return [[P.left + v.ix, P.front + v.iy], [P.right - v.ix, P.front + v.iy], [P.right - v.ix, P.back - v.iy], [P.left + v.ix, P.back - v.iy]];
}
/** a step's figure reaches out over the plate, so that nothing thin is left at its edge */
function stepFigure(s, v, P) {
  const out = P.L + P.W, w = s.where, c = isCorner(w), wide = /left|right/.test(w) ? v.w : 0, high = c ? v.h : /front|back/.test(w) ? v.w : 0;
  const x = !wide ? [P.left - out, P.right + out] : /left/.test(w) ? [P.left - out, P.left + wide] : [P.right - wide, P.right + out], y = !high ? [P.front - out, P.back + out] : /front/.test(w) ? [P.front - out, P.front + high] : [P.back - high, P.back + out];
  return { at: [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2], w: x[1] - x[0], h: y[1] - y[0], r: c ? v.r : 0 };
}
/** The figures of a shape whose numbers are all there but do not go together, as near as they can be drawn: it stays in the picture, in red */
function ghostOf(form, s, v, P) {
  const k = perInch(form), at = [v.x, v.y], round = (w, h, r) => ({ w, h, r: Math.max(0, Math.min(r || 0, 0.499 * Math.min(w, h))) });
  if (s.kind === 'hole') { const d = { drill: v.dia, ream: v.fit, cbore: v.head, csink: v.flat }[s.type] || threadOf(s).drill * k; return d > 0 && (s.lay !== 'grid' || v.nx * v.ny <= 400) ? placesOf(s, v, P).map((q) => ({ at: q, d })) : []; }
  if (isLong(s)) { const h = s.kind === 'tee' ? teeOf(s, k)[1] : v.w; return [s.way === 'y' ? { at: [v.x, P.mid[1]], w: h, h: 1.02 * P.W, r: 0 } : { at: [P.mid[0], v.y], w: 1.02 * P.L, h, r: 0 }]; }
  if (s.kind === 'step') { const f = stepFigure(s, v, P); return [{ ...f, r: Math.min(f.r, 0.499 * Math.min(f.w, f.h)) }]; }
  if (s.kind === 'text') return v.height > 0 ? [{ at, w: Math.max(textLength(v.text || ' '), 1) * v.height, h: 1.2 * v.height, r: 0, angle: v.angle }] : [];
  if (s.kind === 'slot') return [{ at, ...round(Math.max(v.w, v.h), v.h, v.h), angle: v.angle }];
  if (s.kind === 'ring') return [{ at, d: v.dia, ...(2 * v.w < v.dia ? { in: v.dia - 2 * v.w } : {}) }];
  return [s.form === 'round' ? { at, d: v.dia } : { at, ...round(v.w, v.h, v.r), ...turnOf(s) }];
}
/** a rectangle in a block can lie askew */
const turnOf = (s) => (s.turn ? { angle: Number(s.turn) } : {});
/** the room a figure takes on the plate: [x0, y0, x1, y1] */
const onPlate = (f, P) => { const b = loopOf(f).box; return [Math.max(b[0], P.left), Math.max(b[1], P.front), Math.min(b[2], P.right), Math.min(b[3], P.back)]; };

/** The part a form describes, seen from its side form.on: {ok: nothing is wrong, plate: {on: that side, block: [x, y, z] of the part, fig, L, W, T: how long, high and deep it is there, left, right, front, back} or null, shapes: [{i, kind, s, v: its
 *  numbers, ok: it can be drawn, base: its name in the script, n: how many, title, says, fig, items: [{fig, z: how deep it begins, floor}]}],
 *  wrong: [{i: which shape, -1 the plate, key: which field, text, warn: it can be made all the same}], all: the shapes of all sides (in `shapes` one of another side
 *  has only its name: off), hidden: [{i, pts, box, at}] what of the other sides is seen faintly here}. The shapes of a side are looked at as on a plate that lies with that side up; what was
 *  cut from the others has taken metal away there, which can move where something begins: so all is looked at three times */
export function look(form) {
  if (hasOwn(form)) return lookOwn(form);
  const on = flatSides(form).includes(form.on) ? form.on : 'top', used = SIX.map(([q]) => q).filter((q) => q === on || q === 'top' || form.shapes.some((s) => sideOf(s) === q)), k = perInch(form);
  let at1 = new Map(used.map((q) => [q, lookAt(form, q)]));
  const cuts = () => [...at1.values()].flatMap((r) => (r.plate ? cutsIn(r) : []));
  if (used.length > 1) for (let n = 0; n < 2; n += 1) { const all = cuts(); at1 = new Map(used.map((q) => [q, lookAt(form, q, all.filter((c) => c.P.on !== q))])); }
  let made = null;
  const r = at1.get(on), every = form.shapes.map((s, i) => at1.get(sideOf(s)).shapes[i]);
  r.all = every;
  r.plateOf = (side) => at1.get(side).plate;
  r.hidden = [];
  /** all that is cut out, from every side: cutsIn() */
  r.cuts = () => (made ||= cuts());
  if (used.length < 2) return r;
  if (r.plate) {
    const all = r.cuts();
    meetings(all, k, (v) => shown(v, form), (it, text, warn) => { const { wrong } = at1.get(it.on); if (!wrong.some((q) => q.i === it.i && (q.text === text || !q.warn))) wrong.push({ i: it.i, key: '', text, warn }); });
    const seen = new Set();
    for (const c of all) if (c.P.on !== on && c.it.i >= 0) { const q = { i: c.it.i, ...seenFrom(c, r.plate, c.edge()) }, key = q.pts.map((p) => p.map((v) => v.toFixed(3))).join(); if (!seen.has(key)) { seen.add(key); r.hidden.push(q); } }
  }
  r.wrong = used.flatMap((q) => at1.get(q).wrong.filter((w) => (w.i < 0 ? q === on : sideOf(form.shapes[w.i]) === q)));
  r.shapes = every.map((it) => (it.on === on ? it : { i: it.i, kind: it.kind, s: it.s, v: it.v, on: it.on, base: it.base, n: it.n, title: it.title, says: it.says, ok: false, off: true, items: [], fig: null }));
  r.ok = !!r.plate && !r.wrong.some((q) => !q.warn);
  return r;
}
/** What is cut out from the side that r looks at, as build_sides.js has it; and with it what is lower round the raised pads, and off at the part's rounded corners */
function cutsIn(r) {
  const P = r.plate, out = [], half = (f) => Math.min(f.d || Infinity, f.w || Infinity, f.h || Infinity, f.hex || Infinity) / 2;
  const add = (it, fig, from, to, tan = 0, of = null) => out.push({ it, P, of, box: loopOf(fig).box, from, to, edge: () => edgeOf(fig), far: (x, y, down) => Math.max(away(fig, [x, y]) + (tan ? Math.max(0, down - from) * tan : 0), from - down, down - to), fig });
  for (const it of r.shapes) {
    const { s, v } = it;
    if (!it.ok || it.kind === 'pad' || it.kind === 'text') continue;
    if (it.kind === 'tee') { const [, , high] = teeOf(s, perInch(r.form)); add(it, it.mouth, 0, v.depth); add(it, it.fig, v.depth - high, v.depth); continue; }
    if (it.kind === 'vee') { add(it, it.fig, 0, veeDeep(s, v), Math.tan(Number(s.vee) * Math.PI / 360)); continue; }
    for (const q of it.items) {
      if (q.z === undefined) continue;
      if (s.type === 'csink') add(it, q.fig, q.z, q.z + half(q.fig) / slope(s), slope(s)); else add(it, q.fig, q.z, q.floor === Infinity ? 1e9 : q.floor, 0, q.of);
      if (s.type === 'csink' || s.type === 'cbore') add(it, { at: q.fig.at, d: it.d }, q.z, s.deep === 'through' ? 1e9 : q.z + v.depth);
    }
  }
  if (P.on !== 'top') return out;
  const pads = r.shapes.filter((q) => q.ok && q.kind === 'pad'), whole1 = [P.left, P.front, P.right, P.back], edge = () => edgeOf(P.fig);
  if (pads.length) out.push({ it: { i: -1, on: 'top', kind: 'round', title: 'Lower face round the raised pads' }, P, box: whole1, from: 0, to: r.H, edge, far: (x, y, down) => Math.max(down - r.H, -down, ...pads.map((q) => -Math.max(away(q.fig, [x, y]), r.H - q.v.up - down))) });
  if (P.r > 0) out.push({ it: { i: -1, on: 'top', kind: 'corner', title: 'Rounded corner of the plate' }, P, box: whole1, from: 0, to: 1e9, edge, far: (x, y) => -away(P.fig, [x, y]) });
  return out;
}
/** what was cut from two sides and meets inside the part, or nearly so. say(it, text, warn). What only runs into something is no fault: `says` of it tells */
function meetings(cuts, k, t, say) {
  const thin = 0.04 * k, unit = k > 1 ? 'mm' : 'in', rooms = cuts.map(roomOn), called = (o) => (o.i < 0 ? low(o.title) : `${low(o.title)} on the ${o.on}`), met = new Set(), least = new Map(), said = new Set();
  /** a hole that begins where the other cut has ended: it lies against it, that is no thin wall */
  const begins = (q, o) => q.from > 0 && !!q.of && q.of.i === o.it.i;
  /** places all over a cut's walls, and how far they are from another one */
  const skin = (c) => (c.skin ||= [...edgeOf(c.fig), c.fig.at].filter((p) => away(c.P.fig, p) <= EPS).flatMap((p) => { const to = Math.min(c.to, c.P.T); return Array.from({ length: 33 }, (_v, n) => onPart(c.P, p, c.from + (to - c.from) * n / 32)); }));
  for (let a = 0; a < cuts.length; a += 1) for (let b = a + 1; b < cuts.length; b += 1) {
    const [q, o] = cuts[a].it.i > cuts[b].it.i ? [cuts[a], cuts[b]] : [cuts[b], cuts[a]], [u, v] = [rooms[a], rooms[b]];
    if (q.P.on === o.P.on || o.it.kind === 'corner' || (o.it.i < 0 && !q.fig) || [0, 1, 2].some((n) => u[n] > v[n + 3] + thin || v[n] > u[n + 3] + thin)) continue;
    const gap = Math.min(...skin(q).map((m) => farFrom(o, m)), ...(o.fig ? skin(o).map((m) => farFrom(q, m)) : [])), key = `${q.it.i} ${o.it.i}`;
    if (gap > -1e-5 * k) { if (gap < thin && !begins(q, o) && !begins(o, q) && (!least.has(key) || gap < least.get(key).gap)) least.set(key, { gap, q, o }); continue; }
    for (const [x, y] of o.it.i < 0 ? [] : [[q, o], [o, q]]) thread(x, y);
    if (met.has(key) || o.it.i < 0) { met.add(key); continue; }
    met.add(key);
    // a drill that only grazes another hole runs off into it
    if (q.it.kind === 'hole' && o.it.kind === 'hole') { const axis = (c) => Array.from({ length: 65 }, (_v, n) => onPart(c.P, c.fig.at, c.from + (Math.min(c.to, c.P.T) - c.from) * n / 64)), [small, wide] = q.fig.d < o.fig.d ? [q, o] : [o, q]; if (axis(small).every((m) => farFrom(wide, m) > -0.05 * small.fig.d)) say(q.it, `It only grazes the ${called(o.it)}: a drill runs off there. Move one of them, so that they meet in the middle or not at all`, true); }
    for (const [x, y] of [[q.it, o.it], [o.it, q.it]]) x.meets = [...(x.meets || []), y];
  }
  for (const [key, { gap, q, o }] of least) if (!met.has(key)) say(q.it, `${t(Math.max(0, gap)) === '0' ? 'No metal' : `Only ${t(gap)} ${unit} of metal`} stays between this and the ${called(o.it)}`, true);
  for (const it of new Set(cuts.map((c) => c.it))) if (it.meets) it.says += `, runs into the ${called(it.meets[0])}${it.meets.length > 1 ? ` and ${it.meets.length - 1} more` : ''}`;
  /** a thread that is cut into by another hole */
  function thread(q, o) {
    if (q.it.s.type !== 'thread' || said.has(q.it)) return;
    const pitch = threadOf(q.it.s).pitch * k, end = Math.min(q.to, q.P.T), r = q.it.wall / 2, ring = Array.from({ length: 12 }, (_v, n) => [q.fig.at[0] + r * Math.cos(n * Math.PI / 6), q.fig.at[1] + r * Math.sin(n * Math.PI / 6)]);
    const inside = Array.from({ length: 101 }, (_v, n) => q.from + (end - q.from) * n / 100).filter((d) => ring.some((p) => farFrom(o, onPart(q.P, p, d)) < 0));
    if (!inside.length) return;
    said.add(q.it);
    const stays = inside[0] - q.from, after = end - inside.at(-1);
    if (o.it.s.type === 'thread') say(q.it, `Its thread runs into the thread of the ${called(o.it)}: move one of them, or make one less deep`, false);
    else if (stays < 3 * pitch) say(q.it, `The ${called(o.it)} takes its thread away: only ${t(Math.max(0, stays))} ${unit} of it stays whole. Move one of them`, false);
    else if (after > 2 * pitch) say(q.it, `The ${called(o.it)} cuts through its thread: ${t(stays)} ${unit} of it stays whole in front of that. Depth ${t(stays)} is enough`, true);
  }
}
/** the part as somebody sees it who looks at its side `on`, with the shapes that are there. others: what was cut from the other sides (cutsIn()) */
function lookAt(form, on, others = []) {
  const wrong = [], say = (i, key, words, warn = false) => { const text = wordsOn(on, words, unitOf(form)); if (!wrong.some((q) => q.i === i && q.key === key && (q.text === text || !q.warn))) wrong.push({ i, key, text, warn }); };
  const k = perInch(form), t = (v) => shown(v, form), unit = unitOf(form), thin = 0.04 * k, tiny = 1e-4 * k;
  const total = {}, number = {};
  const nameOf = (s) => (isMade(s) ? baseOf(s) : s.kind);
  for (const s of form.shapes) total[nameOf(s)] = (total[nameOf(s)] || 0) + 1;
  const shapes = form.shapes.map((s, i) => {
    const name = nameOf(s);
    number[name] = (number[name] || 0) + 1;
    // (one of another side has only its name here)
    const off = sideOf(s) !== on, got = off ? { v: {}, ok: false } : numbers(form, s, (key, text) => say(i, key, text));
    return { i, on: sideOf(s), kind: s.kind, s, ...got, base: name + (total[name] > 1 ? `_${number[name]}` : ''), n: 1, title: isMade(s) ? s.row.n : KINDS[s.kind], says: '', items: [], fig: null };
  });
  const out = { ok: false, form, plate: null, shapes, wrong, rest: '', H: 0 }, done = () => { out.ok = !!out.plate && !wrong.some((q) => !q.warn); return out; };

  // the plate
  const { v: p, ok } = numbers(form, null, (key, text) => say(-1, key, text)), round = form.plate.form === 'round';
  const block = round ? [p.dia, p.dia, p.t] : [p.w, p.h, p.t], [L, W, T] = sizeOf(on, block), least = Math.min(block[0], block[1]);
  if (ok && least < 0.1 * k) say(-1, round ? 'dia' : block[0] < block[1] ? 'w' : 'h', 'That is too small to hold and cut');
  else if (ok && !round && p.r > 0 && 2 * p.r > least - tiny) say(-1, 'r', `Less than half of the shorter side, which is ${t(least)}`);
  if (!ok || wrong.some((q) => q.i < 0)) { for (const q of shapes) q.ok = false; return done(); }
  if (!flatSides(form).includes(on)) { for (const q of shapes) if (q.on === on) { q.ok = false; say(q.i, '', round ? 'A round part has no flat side there: only its top and its bottom' : 'Beside an outline there is no flat side: only the top and the bottom'); } return done(); }
  const [left, front] = form.from === 'middle' ? [-L / 2, -W / 2] : [0, 0], mid = [left + L / 2, front + W / 2];
  const flat1 = /^(top|bottom)$/.test(on), P = out.plate = { on, block, L, W, T, r: round || !flat1 ? 0 : p.r, round, left, front, right: left + L, back: front + W, mid, v: p, fig: round ? { at: mid, d: L } : form.plate.form === 'free' ? outlineAt(on === 'bottom' ? { ...p, path: pathOver(p.path) } : p, mid, -1) : { at: mid, w: L, h: W, r: flat1 ? p.r : 0 } };
  if (!P.fig) { out.plate = null; for (const q of shapes) q.ok = false; return done(); }
  if (P.fig.free) P.r = 0;

  /** the figure of an outline of lines and arcs, or null, with what is wrong with it said */
  function outlineAt(v, at, i) {
    const f = freeFigure(v.path, v.w, v.h, at);
    if (!f) say(i, 'path', 'There is no closed outline'); else if (f.free.crossed) say(i, 'path', 'The outline crosses itself: move one of its corners'); else if (f.free.short) say(i, '', 'One of its corners is less round than it was: there is no room for its radius', true);
    return f;
  }

  // each shape by itself: its sizes against one another
  for (const it of shapes) {
    const { i, s, v } = it, no = (key, text) => { it.ok = false; say(i, key, text); }, all = 'That is all of the plate: make the plate thinner instead';
    if (!it.ok) continue;
    if (s.kind === 'pad' && on !== 'top') { no('', 'A raised pad can only be on the top'); continue; }
    if (isMade(s)) { madeHere(it, no, (key, text) => say(i, key, text, true)); continue; }
    if (s.kind === 'ring' && 2 * v.w > v.dia - 0.02 * k) no('w', `Less than half of its outside, which is ${t(v.dia)}: else take a round pocket`);
    if ((s.kind === 'pocket' || s.kind === 'pad') && s.form === 'rect' && v.r > 0 && 2 * v.r > Math.min(v.w, v.h) - tiny) no('r', `Less than half of the shorter side, which is ${t(Math.min(v.w, v.h))}${s.kind === 'pocket' ? '. For round ends take a slot' : ''}`);
    if (s.kind === 'slot' && v.w < v.h + tiny) no('w', 'The length counts from end to end: more than the width');
    if (s.kind === 'tee') {
      const [, wide, high] = teeOf(s, k), at0 = s.way === 'y' ? v.x - left : v.y - front, side = Math.min(at0, (s.way === 'y' ? L : W) - at0) - wide / 2, key = s.way === 'y' ? 'x' : 'y';
      if (round || P.fig.free) no('way', 'A T-slot needs a plate with straight sides');
      else if (side < thin - tiny) no(key, `Under its mouth it is ${t(wide)} wide: that comes too near to the edge of the plate`);
      else if (v.depth < high + 1.5 * thin - tiny) no('depth', `Under its ledges it is ${t(high)} high: ${t(high + 1.5 * thin)} deep or more`);
      else if (v.depth > T - thin + tiny) no('depth', `The plate is only ${t(T)} thick: ${T - thin > high + 1.5 * thin ? `${t(T - thin)} at most` : 'too thin for this slot'}`);
    }
    if (s.kind === 'vee') {
      const at0 = s.way === 'y' ? v.x - left : v.y - front, side = Math.min(at0, (s.way === 'y' ? L : W) - at0) - v.w / 2, most = T - thin;
      if (side < thin - tiny) no(s.way === 'y' ? 'x' : 'y', 'That comes too near to the edge of the plate');
      else if (veeDeep(s, v) > most + tiny) no('w', `It gets ${t(veeDeep(s, v))} deep, and the plate is only ${t(T)} thick: ${t(v.w * most / veeDeep(s, v))} wide at most`);
    }
    if (s.kind === 'step') {
      const fullX = v.w > L - tiny;
      if (isCorner(s.where)) { if (v.r >= Math.min(v.w, v.h) - tiny) no('r', 'Less than the sides of the corner'); if (fullX && v.h > W - tiny) no('w', all); } else if (/left|right/.test(s.where) ? fullX : v.w > W - tiny) no('w', all);
    }
    if (s.kind === 'hole') {
      if (s.lay === 'grid' && v.nx * v.ny > 400) no('nx', `${v.nx * v.ny} holes are too many: 400 at most`);
      if (s.lay === 'corners' && round) no('lay', 'A round plate has no corners: take a bolt circle');
      for (const key of s.type === 'cbore' ? ['head'] : s.type === 'csink' ? ['flat'] : []) if (v[key] < v.hole + 1e-3 * k) no(key, 'The head is wider than the hole');
      if (s.type === 'cbore' && s.deep === 'depth' && v.depth < v.sink + 1e-3 * k) no('depth', `Deeper than the head goes, which is ${t(v.sink)}`);
      if (s.type === 'csink' && s.deep === 'depth' && v.depth < v.flat / 2 / slope(s) + 1e-3 * k) no('depth', `More than ${t(v.flat / 2 / slope(s))}: so deep goes the point of the countersink`);
    }
    if (isSign(s)) for (const [key, text] of wrongWith(form, s, v, 0.06 * k, t)) no(key, text);
    else if (s.kind === 'text') {
      const odd = strangeIn(v.text);
      if (!v.text) no('text', 'Type the text, or remove it');
      else if (odd.length) no('text', `There is no letter for ${odd.slice(0, 4).join(' ')} in single lines: ${lacksOf({ text: v.text, font: 'Sans' }) ? 'there are A to Z, 0 to 9 and the usual signs' : 'choose carved letters, they have it'}`);
      if (v.height < 0.03 * k) no('height', `Too small to read: ${t(0.03 * k)} or more`);
      if (v.depth > 0.05 * k) no('depth', `Engraving is a fine line: ${t(0.05 * k)} deep at most`);
    }
    if (!it.ok) { it.ghost = ghostOf(form, s, v, P); it.title = titleOf(form, s, v, it.ghost.length); continue; }
    if (s.kind === 'hole') {
      const places = placesOf(s, v, P), d = { drill: v.dia, ream: v.fit, cbore: v.head, csink: v.flat }[s.type] || threadOf(s).drill * k;
      it.n = places.length;
      it.d = s.type === 'cbore' || s.type === 'csink' ? v.hole : d;
      it.wall = s.type === 'thread' ? threadOf(s).major * k : d;                 // the thread's outside counts for what stays beside it
      it.items = places.map((q) => ({ it, fig: { at: q, d }, depth: s.type === 'cbore' ? v.sink : s.deep === 'through' ? Infinity : v.depth, name: s.type === 'cbore' ? 'head_depth' : 'depth' }));
    } else if (isLong(s)) {
      // (its room is that under its mouth, all across the plate)
      const [mouth, wide] = s.kind === 'tee' ? teeOf(s, k) : [v.w, v.w], across = (h) => (s.way === 'y' ? { at: [v.x, mid[1]], w: h, h: 1.02 * W, r: 0 } : { at: [mid[0], v.y], w: 1.02 * L, h, r: 0 });
      Object.assign(it, { fig: across(wide), mouth: across(mouth) });
    } else if (isSign(s)) it.fig = roomOf(form, s, v);
    else if (s.kind === 'text') it.fig = { at: [v.x, v.y], w: textLength(v.text) * v.height + 0.2 * v.height, h: (1.2 + 1.75 * v.text.split('\n').slice(1).length) * v.height, r: 0, angle: v.angle };
    else {
      it.fig = s.kind === 'step' ? stepFigure(s, v, P) : s.kind === 'slot' ? { at: [v.x, v.y], w: v.w, h: v.h, r: v.h / 2, angle: v.angle } : s.kind === 'ring' ? { at: [v.x, v.y], d: v.dia, in: v.dia - 2 * v.w } : s.form === 'round' ? { at: [v.x, v.y], d: v.dia } : s.form === 'free' ? outlineAt(v, [v.x, v.y], i) : { at: [v.x, v.y], w: v.w, h: v.h, r: v.r, ...turnOf(s) };
      if (!it.fig) { it.ok = false; it.ghost = ghostOf(form, s, v, P); continue; }
      if (s.kind !== 'pad') it.items = [{ it, fig: it.fig, depth: goesThrough(s) ? Infinity : v.depth, name: 'depth' }];
      if (s.kind === 'step') { const [x0, y0, x1, y1] = onPlate(it.fig, P); it.items[0].seen = { at: [(x0 + x1) / 2, (y0 + y1) / 2], w: x1 - x0, h: y1 - y0, r: 0 }; }
    }
    it.title = titleOf(form, s, v, it.n);
  }
  /** a ready-made shape: its cuts as items, each beginning where it lies. What the table and the answers don't agree on is said at its field */
  function madeHere(it, no, warn, middle = false) {
    const m = it.made = makeOf(form, it.s, it.v, it.base, middle), figs = (o) => o.pts.map((at) => (o.k === 'ring' ? { at, d: o.d.v, in: o.d.v - 2 * o.wide.v } : o.k === 'hex' ? { at, hex: o.wide.v, angle: o.angle } : o.k === 'slot' ? { at, w: o.long.v, h: o.wide.v, r: o.wide.v / 2, angle: o.angle } : { at, d: o.d.v }));
    it.title = m.title;
    for (const q of m.wrong) if (q.warn) warn(q.key, q.text); else no(q.key, q.text);
    if (!it.ok) { it.ghost = m.ops.flatMap(figs).filter((f) => (f.d || f.hex || f.w) > 0); return; }
    it.items = m.ops.flatMap((op) => figs(op).map((fig) => ({ it, op, fig, depth: op.deep ? op.deep.v : Infinity, name: 'depth', ref: op.deep ? op.deep.t : '', wall: op.wall || op.d?.v || 0 })));
  }
  // two that must be right, of one size, and what one may be is all allowed to the other as well (the ring of a NEMA 17 motor and a 608 bearing): the closer one is good for both
  const closer = () => {
    const all = shapes.filter((q) => q.ok && q.made).flatMap((q) => q.made.holds), slack = 1e-6 * k;
    for (const p of all) for (const q of all) if (p !== q && p[0] === q[0] && Math.abs(p[1].v - q[1].v) < 1e-5 * k && q[3][0] >= p[3][0] - slack && q[3][1] <= p[3][1] + slack && q[3][1] - q[3][0] < p[3][1] - p[3][0] - slack) { p[2] = q[2]; p[3] = q[3]; }
  };
  closer();
  // two that must be right, of one size but not of one fit: each is drawn at the middle of its own limits, so that they are two sizes for the planner, which holds a size and not a place
  {
    const all = shapes.filter((q) => q.ok && q.made), at = ([, d, , [lo, hi]]) => d.v + (lo + hi) / 2, two = new Set();
    for (const a of all) for (const b of all) if (b.i > a.i) for (const p of a.made.holds) for (const q of b.made.holds) if (p[0] === q[0] && Math.abs(p[1].v - q[1].v) < 6e-4 * k && Math.abs(at(p) - at(q)) > 6.5e-4 * k) { two.add(a); two.add(b); }
    for (const it of two) madeHere(it, () => {}, () => {}, true);
    if (two.size) closer();
  }
  const good = shapes.filter((q) => q.ok), pads = good.filter((q) => q.kind === 'pad'), holes = good.filter((q) => q.kind === 'hole');
  if (holes.reduce((n, q) => n + q.n, 0) > 600) { say(holes.at(-1).i, '', 'Those are too many holes: 600 at most'); return done(); }

  // where things lie: on the plate?
  const over = (f) => (f.d ? away(P.fig, f.at) + f.d / 2 : Math.max(...edgeOf(f).map((q) => away(P.fig, q)))), off = (f) => apart(f, P.fig) > -EPS;        // over: how far it runs out over the edge
  for (const it of good) {
    const { i, s, v, fig } = it;
    if (it.kind === 'hole') {
      const far = Math.max(...it.items.map((q) => over(q.fig))), stays = -far - (it.wall - it.items[0].fig.d) / 2, all = it.items.every((q) => off(q.fig));
      if (it.items.some((q) => off(q.fig))) say(i, '', `${all ? (it.n > 1 ? 'They lie' : 'It lies') : 'One of the holes lies'} beside the plate`);
      else if (far > EPS) say(i, '', `${it.n > 1 ? 'One of the holes' : 'It'} runs out over the edge of the plate`);
      else if (stays < thin) say(i, '', `Only ${t(Math.max(0, stays))} ${unit} of metal stays between ${it.n > 1 ? 'one of them' : 'it'} and the edge of the plate`, true);
    } else if (it.made) {
      const all = it.made.ops.map((op) => ({ op, mine: it.items.filter((q) => q.op === op) })).map((q) => ({ ...q, far: Math.max(...q.mine.map((o) => over(o.fig) + (o.fig.d ? (o.wall - o.fig.d) / 2 : 0))) })), worst = all.sort((a, b) => b.far - a.far)[0], many = (w) => (/s$/.test(w) ? ['their', 'run'] : ['its', 'runs']);
      if (!worst) continue;
      if (it.items.every((q) => off(q.fig))) say(i, '', 'It lies beside the plate');
      else if (it.items.some((q) => within(P.fig, q.fig))) say(i, '', 'The plate is too small for it: nothing would be left');
      else if (worst.far > EPS) say(i, '', `Its ${worst.op.what} ${many(worst.op.what)[1]} out over the edge of the plate`);
      else if (worst.far > -thin) say(i, '', `Only ${t(Math.max(0, -worst.far))} ${unit} of metal stays between its ${worst.op.what} and the edge of the plate`, true);
      else if (/^(motor|fan|flange|four)$/.test(s.row.t)) { const out1 = Math.max(0, ...it.made.outline.map(over)); if (out1 > 0.02 * k) say(i, '', `It stands out ${t(out1)} over the edge of the plate itself, its holes do not`, true); }
    } else if (off(fig)) say(i, '', 'It lies beside the plate');
    else if (isLong(s)) continue;
    else if (s.kind === 'text') { if (over(fig) > EPS) say(i, '', 'The text runs out over the edge of the plate'); }
    else if (within(P.fig, fig) && (s.kind === 'pad' || goesThrough(s))) say(i, '', s.kind === 'pad' ? 'The pad is as big as the plate: nothing round it can be lower' : 'Nothing of the plate would be left');
    else if (s.kind === 'ring') { const far = over(fig); if (far > -EPS) say(i, '', 'The groove runs out over the edge of the plate'); else if (far > -thin) say(i, '', `Only ${t(-far)} ${unit} of metal stays between it and the edge of the plate`, true); }
    else if (s.kind === 'pocket' || s.kind === 'slot') {
      const far = over(fig);
      if (far <= -EPS && far > -thin) say(i, '', `Only ${t(-far)} ${unit} of metal stays between it and the edge of the plate`, true);
      // (what is round there leaves thin points beside the edge until it is all out)
      const r = s.kind === 'slot' ? v.h / 2 : s.form === 'round' ? thin : v.r;
      if (!round && far > -EPS && far < r - EPS) say(i, '', `It ends just at the edge of the plate: let it run out by ${t(r)} or more, so that it leaves no thin points`, true);
    }
  }

  // the raised pads: all round them is lower by the height of the highest
  const H = out.H = Math.max(0, ...pads.map((q) => q.v.up));
  if (pads.length) out.rest = pads.length > 1 ? 'rest' : `${pads[0].base}_height`;
  for (const q of pads) {
    if (q.v.up >= T - tiny) say(q.i, 'up', `The plate is only ${t(T)} thick`);
    else if (T - q.v.up < thin) say(q.i, 'up', `Only ${t(T - q.v.up)} ${unit} of the plate stays round it`, true);
  }
  const ground = (q) => {               // how deep the plate is cut at a point by the pads
    if (!pads.length) return { z: 0, expr: '' };
    const on = pads.filter((d) => away(d.fig, q) <= EPS).sort((a, b) => b.v.up - a.v.up)[0];
    return !on ? { z: H, expr: out.rest, of: pads[0] } : H - on.v.up < 1e-9 ? { z: 0, expr: '', of: on } : { z: H - on.v.up, expr: `rest - ${on.base}_height`, of: on };
  };
  // (a hair inside it: what only touches its edge does not lie under it)
  const inner = (f) => (f.free ? { ...f, edge: innerOf(f, 2 * tiny) } : { ...f, edge: null, ...(f.d ? { d: f.d - 2 * tiny, ...(f.in ? { in: f.in + 2 * tiny } : {}) } : f.hex ? { hex: f.hex - 2 * tiny } : { w: f.w - 2 * tiny, h: f.h - 2 * tiny, r: Math.max(0, f.r - tiny) }) });
  // from the biggest to the smallest: what each of them begins in is known already
  const items = good.flatMap((q) => q.items).sort((a, b) => area(b.seen || b.fig) - area(a.seen || a.fig)), before = [], padPoints = pads.flatMap((q) => edgeOf(inner(q.fig)));
  /** another shape as it is spoken of at this one: with where it is, when more than one of the others is called the same */
  const named = (o, self) => (o.on !== on ? `${low(o.title)}${o.i < 0 ? '' : ` on the ${o.on}`}` : `${low(o.title)}${good.filter((q) => q !== self && q.title === o.title).length > 1 ? ` ${isLong(o.s) || (o.kind === 'hole' && o.s.lay !== 'one') ? '' : 'at '}${whereOf(o, t)}` : ''}`);
  /** what was cut from the other sides may have taken the metal away further down than that: there the wall behind it is the surface */
  const past = (q, g, near) => {
    for (let more = true; more && g.z !== Infinity;) {
      more = false;
      for (const c of others) { const z = leftBy(c, P, q, g.z, 1e-4 * k); if (z > g.z + 1e-5 * k) { g = z >= T - tiny ? { z: Infinity, expr: '', of: c.it } : { z, expr: String(+z.toFixed(5)), of: c.it }; more = true; if (g.z === Infinity) break; } }
      for (const r of near) if (g.z !== Infinity && r.floor > g.z + 1e-5 * k && r.z <= g.z + 1e-5 * k && away(r.fig, q) <= EPS) { g = { z: r.floor, expr: r.end, of: r.it }; more = true; }
    }
    return g;
  }, hair = others.length ? 2e-5 * k : 1e-9;
  /** the surface under a figure: {z: the highest there is, expr, of: whose it is, mixed: whose edge runs through it}. all1: also in the midst of it */
  const under = (f, list, all1 = false) => {
    const rim = edgeOf(inner(f)), near = list.filter((q) => apart(q.fig, f) < EPS), midst = all1 && others.length ? [0.75, 0.5, 0.25].flatMap((c) => rim.map((q) => [f.at[0] + c * (q[0] - f.at[0]), f.at[1] + c * (q[1] - f.at[1])])) : [], along = new Set([...rim, ...midst]), pts = [...along, ...(f.in || others.length ? [] : [f.at]), ...padPoints.filter((q) => away(f, q) < -EPS)].filter((q) => away(P.fig, q) <= EPS);
    let min = null, mixed = null;
    for (const q of pts.length ? pts : [mid]) {
      let g = ground(q);
      for (const r of near) if (r.floor > g.z + 1e-9 && away(r.fig, q) <= EPS) g = { z: r.floor, expr: r.end, of: r.it };
      if (others.length && along.has(q)) g = past(q, g, near);
      if (!min) min = g;
      else if (g.z < min.z - hair) { mixed = min.of; min = g; } else if (g.z > min.z + hair) mixed ||= g.of;
    }
    return { ...min, mixed };
  };
  for (const q of items) {
    const { it } = q, u = under(q.seen || q.fig, before), name = q.ref || `${it.base}_${q.name}`;
    Object.assign(q, { z: u.z, of: u.of, expr: u.expr, end: u.expr ? `${u.expr} + ${name}` : name, floor: q.depth === Infinity ? Infinity : u.z + q.depth });
    before.push(q);
    if (u.z === Infinity) { say(it.i, '', u.of.kind === 'hole' && u.of.on === on ? 'There is a hole here already' : u.of.on === on ? `There is no metal here: the ${low(u.of.title)} goes right through the plate` : `There is no metal here: the ${named(u.of, it)} has taken it away`); q.z = q.floor = 0; continue; }
    if (it.made) {
      if (u.of !== it) q.top = u.z;
      if (u.mixed && u.mixed !== it) say(it.i, '', `It lies half over the edge of the ${u.mixed.on === on ? low(u.mixed.title) : named(u.mixed, it)}: it needs one flat face`);
      madeDepth(it, q);
      continue;
    }
    if (it.kind === 'hole') {
      if (u.mixed) say(it.i, '', `${it.n > 1 ? 'One of them' : 'It'} lies half over the edge of the ${named(u.mixed, it)}: a drill needs a flat place`, it.s.type === 'drill' && u.mixed.on === on);
      holeDepth(it, q);
    } else if (q.floor !== Infinity) {
      if (q.floor >= T - tiny) { say(it.i, 'depth', `The plate is only ${t(T - q.z)} thick here: type less${it.kind === 'step' && !isCorner(it.s.where) ? '' : ', or choose Through'}`); q.floor = q.z; }          // (what begins in it is not wrong for that)
      else if (T - q.floor < thin) say(it.i, 'depth', `Only ${t(T - q.floor)} ${unit} stays under it`, true);
    }
  }
  /** how deep a cut of a ready-made shape goes */
  function madeDepth(it, q) {
    if (q.floor === Infinity) return;
    const { op } = q, room = T - q.z, key = op.field && asks(form, it.s).some((o) => o.key === op.field) ? op.field : '';
    if (q.depth >= room - tiny) { say(it.i, key, `The plate is only ${t(room)} thick here, and the ${op.what} ${/s$/.test(op.what) ? 'go' : 'goes'} ${t(q.depth)} deep: take a thicker plate${key ? ', type less' : ''}${it.s.seat || it.s.goes || it.s.ring ? ', or go right through' : ''}`); q.floor = q.z; } else if (room - q.depth < thin) say(it.i, key, `Only ${t(room - q.depth)} ${unit} stays under it`, true);
  }
  for (const it of good) if (it.made) {
    const top = it.items.filter((q) => q.top !== undefined).map((q) => q.top);
    if (top.length && Math.max(...top) - Math.min(...top) > 1e-6) say(it.i, '', 'It lies on two heights: it needs one flat face');
    // (two whose fits are so near each other that they are one size for the planner: slide and loose)
    for (const o of good) if (o.made && o.i < it.i) for (const [what, d, , lim] of it.made.holds) if (o.made.holds.some(([w, e, , l]) => w === what && Math.abs(e.v - d.v) < 6e-4 * k && Math.abs(2 * e.v + l[0] + l[1] - 2 * d.v - lim[0] - lim[1]) > 2e-5 * k)) say(it.i, '', `The ${low(o.title)} has a size like this one, but another fit. All of one size are cut alike: they get the fit of the last one in the list`, true);
  }
  /** a hole's depth, with what goes deeper than it: the drill of a thread, its point */
  function holeDepth({ s, v, i, d }, q) {
    const room = T - q.z, cone = s.type === 'csink' ? (v.flat - v.hole) / 2 / slope(s) : 0;
    if (s.type === 'cbore' && v.sink >= room - tiny) { say(i, 'sink', `The plate is only ${t(room)} thick here`); return; }
    if (s.type === 'cbore' && s.deep === 'through' && room - v.sink < thin) say(i, 'sink', `Only ${t(room - v.sink)} ${unit} stays under the head`, true);
    const apex = s.type === 'csink' ? v.flat / 2 / slope(s) : 0, most = room + 0.03 * k + 0.3 * v.hole;      // (its point may come out under the plate as far as the drill does)
    if (s.type === 'csink' && s.deep === 'through' && cone < room - tiny && apex > most) { say(i, 'flat', `The countersink's point goes ${t(apex)} deep, too far out of a plate that is ${t(room)} thick here: take a smaller screw, or a counterbore`); return; }
    if (cone >= room - tiny) { say(i, 'flat', `The plate is only ${t(room)} thick here, and the head goes ${t(cone)} deep`); return; }
    if (s.deep !== 'depth') return;
    const point = 0.3005 * d, more = s.type === 'thread' ? 3 * threadOf(s).pitch * k + point : s.type === 'ream' ? Math.min(0.06 * k, v.fit / 4) + 0.02 * k + point : 0;
    if (v.depth >= room - tiny) say(i, 'depth', `The plate is only ${t(room)} thick here: type less, or choose Through`);
    else if (more && v.depth + more > room - 0.01 * k) { const most = Math.floor((room - more - 0.01 * k) / k * 100) / 100 * k; say(i, 'depth', `The drill goes ${t(more)} deeper than that and would come out at the bottom: ${most > 0 ? `${t(most)} at most` : 'the plate is too thin for that'}, or choose Through`); }
    else if (room - v.depth < thin) say(i, 'depth', `Only ${t(room - v.depth)} ${unit} stays under it`, true);
  }

  // the motors, fans and buttons themselves, which are bigger than their holes: one beside the other
  const bodies = good.filter((q) => q.made && /^(motor|fan|flange)$/.test(q.s.row.t) || q.made && q.s.row.f === 'button'), bodyOf = (it, o) => (it.s.row.f === 'button' && o.s.row.f !== 'button' ? it.made.outline.map((f) => ({ ...f, d: 0.75 * f.d })) : it.made.outline);
  for (const a of bodies) for (const b of bodies) if (b.i > a.i && Math.hypot(a.v.x - b.v.x, a.v.y - b.v.y) > 0.01 * k && bodyOf(a, b).some((p) => bodyOf(b, a).some((q) => apart(p, q) < -0.01 * k))) say(b.i, '', a.s.row.f === 'button' && b.s.row.f === 'button' ? `It is too close to the ${low(a.title)}: there is no room for both behind the plate` : `It and the ${low(a.title)} have no room beside each other: they are bigger than their holes`, true);

  // what comes too close to something else
  const shortest = new Map();
  for (let a = 0; a < items.length; a += 1) for (let b = a + 1; b < items.length; b += 1) {
    const [q, o] = items[a].it.i <= items[b].it.i ? [items[b], items[a]] : [items[a], items[b]], gap = apart(o.fig, q.fig);      // q is the later one in the list
    if (gap > 4 * thin) continue;
    const made = q.it.made || o.it.made, wallOf = (c) => (c.wall || c.it.wall || c.fig.d || 0) - (c.fig.d || 0), both = q.it.kind === 'hole' && o.it.kind === 'hole', stays = gap - (wallOf(q) + wallOf(o)) / 2;
    if (made && q.it === o.it) continue;
    if (gap < -EPS) {
      if (made && !within(o.fig, q.fig) && !within(q.fig, o.fig)) say(q.it.i, '', `It runs into the ${low(o.it.title)}: move one of them`);
      if (!both) continue;
      if (q.it === o.it) say(q.it.i, '', 'These holes run into each other');
      else if (Math.abs(o.fig.d - q.fig.d) < EPS && Math.hypot(o.fig.at[0] - q.fig.at[0], o.fig.at[1] - q.fig.at[1]) < EPS) say(q.it.i, '', 'There is a hole here already');
      else if (!within(o.fig, q.fig) && !within(q.fig, o.fig)) say(q.it.i, '', `It runs into the ${named(o.it, q.it)}: move one of them`);
      // (a port: a thread, and in its middle a narrower hole that goes on behind it)
      else if ((o.fig.d > q.fig.d ? o : q).it.s.type === 'thread' && (o.fig.d > q.fig.d ? q : o).it.s.type === 'drill' && (o.fig.d > q.fig.d ? o : q).floor < T) continue;
      else if ((o.fig.d > q.fig.d ? o : q).it.s.type !== 'drill') say(q.it.i, '', `The ${named(o.it, q.it)} ${o.it.n > 1 ? 'are' : 'is'} in the same place`);
    } else if (stays < thin && Math.min(o.floor, q.floor, T) - Math.max(o.z, q.z) > 0.01 * k) { const key = `${o.it.i} ${q.it.i}`, was = shortest.get(key); if (!was || stays < was.stays) shortest.set(key, { stays, o, q }); }
  }
  for (const { stays, o, q } of shortest.values()) say(q.it.i, '', `Only ${t(Math.max(0, stays))} ${unit} of metal stays between ${q.it === o.it ? 'these holes' : `this and the ${named(o.it, q.it)}`}`, true);

  // (last, since a field shows one word: that the plate is too thin or too thick for what goes into it)
  for (const { i, s } of good.filter((q) => q.made)) {
    const q = s.row, need = q.t === 'pin' && s.goes !== 'depth' ? q.s.deep * (q.u === (k > 1 ? 'mm' : 'in') ? 1 : q.u === 'mm' ? 1 / 25.4 : 25.4) : 0;
    if (need > T + 1e-6 * k) say(i, '', `A pin needs ${t(need)} or more in each part, and the plate is ${t(T)}`, true);
    if (q.f === 'button' && T > 6 / 25.4 * k + tiny) say(i, '', 'Most push buttons clamp a plate of 6 mm (1/4 in) at most: look at yours', true);
    if (q.f === 'gland' && T > 8 / 25.4 * k + tiny) say(i, '', 'The thread of many cable glands is only 8 mm (5/16 in) long: look whether the nut still goes on', true);
  }

  // nothing else may lie over a T-slot's room: its ledges are thin, and its cutter needs all of its way. Over a V groove only another one across it
  for (const it of good) if (isLong(it)) {
    if (pads.length) say(it.i, '', `In a plate with raised pads there can be no ${KINDS[it.kind]}`);
    for (const o of good) if (o !== it && !(isLong(o) && o.i > it.i) && o.kind !== 'pad' && !(o.kind === 'vee' && it.kind === 'vee' && o.s.way !== it.s.way)) {
      const gap = Math.min(...(o.made ? o.items.map((q) => apart(q.fig, it.fig)) : o.kind === 'hole' ? o.items.map((q) => apart(q.fig, it.fig) - (o.wall - q.fig.d) / 2) : [apart(o.kind === 'step' ? o.items[0].seen : o.fig, it.fig)])), a = o.i > it.i ? [o, it] : [it, o];
      if (gap < EPS) say(a[0].i, '', `It runs into the ${named(a[1], a[0])}: move one of them`);
      else if (gap < thin) say(a[0].i, '', `Only ${t(gap)} ${unit} of metal stays between this and the ${named(a[1], a[0])}`, true);
    }
  }

  // a text lies on one flat face, all of it
  for (const it of good) if (it.kind === 'text' && !wrong.some((q) => q.i === it.i && !q.warn)) {
    const hit = [...items, ...pads.map((q) => ({ it: q, fig: q.fig }))].find((q) => apart(q.fig, it.fig) < 0 && !within(it.fig, q.fig)), u = under(it.fig, items, true);
    if (!hit && u.mixed && u.mixed.on !== on) say(it.i, '', `The text runs over the edge of the ${named(u.mixed, it)}: move it, or make it smaller`);
    if (hit) say(it.i, '', `The text runs over the edge of the ${named(hit.it, it)}: move it, or make it smaller`);
    else if (u.z === Infinity) say(it.i, '', `There is no metal here: the ${named(u.of, it)} ${u.of.on === on ? 'goes right through the plate' : 'has taken it away'}`);
    else if (isSign(it.s) && u.z + it.v.depth > T - thin + tiny) say(it.i, 'depth', `The plate is only ${t(T - u.z)} thick here: ${T - u.z > 2 * thin ? `${t(T - u.z - thin)} at most` : 'too thin for that'}`);
    Object.assign(it, { z: u.z, expr: u.expr });
  }
  for (const it of good) it.says = saysOf(it, t);

  // what is cut right through may part the plate
  const open = items.filter((q) => q.floor === Infinity), last = open.filter((q) => q.it.kind !== 'hole' && over(q.fig) > -EPS).sort((a, b) => b.it.i - a.it.i)[0];
  if (last && piecesOf(P, open, 240) > 1 && piecesOf(P, open, 480) > 1) say(last.it.i, '', 'It cuts the plate into pieces');
  return done();
}
const goesThrough = (s) => s.deep === 'through' && s.kind !== 'pad' && s.kind !== 'text' && !isLong(s) && (s.kind !== 'step' || isCorner(s.where));
/** where it is on the plate, in a few words */
function whereOf({ s, v, kind }, t) {
  if (isLong(s)) return `along ${s.way === 'y' ? `Y at X${t(v.x)}` : `X at Y${t(v.y)}`}`;
  const spot = `X${t(v.x || 0)} Y${t(v.y || 0)}`;
  return kind === 'hole' ? { one: spot, row: `in a row along ${s.way === 'y' ? 'Y' : 'X'}`, grid: `${v.nx} by ${v.ny}`, circle: `on a \u2300${t(v.circle || 0)} circle`, corners: 'in the four corners' }[s.lay] : kind === 'step' ? (isCorner(s.where) ? `${t(v.w)} \u00d7 ${t(v.h)}` : `${t(v.w)} wide`) : spot;
}
/** where it is and how deep, in a few words */
function saysOf(it, t) {
  const { s, v, kind } = it;
  if (it.made) { const { deep } = it.made.ops[0] || {}, z0 = Math.max(0, ...it.items.map((q) => q.top || 0)); return `X${t(v.x)} Y${t(v.y)}${v.angle ? `, turned ${t(v.angle)}\u00b0` : ''}, ${deep ? `${t(deep.v)} deep` : 'through'}${z0 > 0 && z0 < Infinity ? `, begins ${t(z0)} down` : ''}`; }
  if (isLong(s)) return `${whereOf(it, t)}, ${t(kind === 'vee' ? veeDeep(s, v) : v.depth)} deep`;
  const z = it.items.length ? Math.max(...it.items.map((q) => q.z)) : it.z || 0;
  const where = whereOf(it, t);
  const how = kind === 'pad' ? `stands up ${t(v.up)}` : kind === 'text' ? `${t(v.height)} high${saysOfText(s)}` : goesThrough(s) ? 'through' : `${t(v.depth)} ${kind === 'step' ? 'lower' : 'deep'}`;
  return `${where}, ${how}${z > 0 && z < Infinity ? `, begins ${t(z)} down` : ''}`;
}
/** how many pieces are left of a plate with these cut through it: looked at in cells, `cells` along its longer side */
function piecesOf(P, cuts, cells) {
  const c = Math.max(P.L, P.W) / cells, nx = Math.max(1, Math.round(P.L / c)), ny = Math.max(1, Math.round(P.W / c)), on = new Uint8Array(nx * ny), boxes = cuts.map((q) => onPlate(q.fig, P));
  for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) {
    const p = [P.left + (i + 0.5) * P.L / nx, P.front + (j + 0.5) * P.W / ny];
    if (away(P.fig, p) < 0 && !cuts.some((q, n) => p[0] > boxes[n][0] && p[0] < boxes[n][2] && p[1] > boxes[n][1] && p[1] < boxes[n][3] && away(q.fig, p) < 0)) on[j * nx + i] = 1;
  }
  let n = 0;
  for (let c0 = 0; c0 < on.length; c0 += 1) {
    if (!on[c0]) continue;
    const todo = [c0];
    let some = 0;
    for (on[c0] = 0; todo.length;) {
      const q = todo.pop(), i = q % nx;
      some += 1;
      for (const [d, ok] of [[1, i < nx - 1], [-1, i > 0], [nx, q + nx < on.length], [-nx, q >= nx]]) if (ok && on[q + d]) { on[q + d] = 0; todo.push(q + d); }
    }
    if (some > 2) n += 1;
  }
  return n;
}

// ------------------------------------------------------------------ something good to begin with
const nice = (v, form) => { const q = perInch(form) > 1 ? (v >= 20 ? 5 : v >= 5 ? 1 : 0.5) : v >= 1 ? 0.25 : v >= 0.3 ? 0.125 : 0.0625; return shown(Math.max(q, Math.round(v / q) * q), form); };
export function newForm(units = 'inch') {
  const mm = units === 'mm';
  return { units: mm ? 'mm' : 'inch', from: 'corner', plate: { form: 'rect', w: mm ? '100' : '4', h: mm ? '75' : '3', r: '', dia: mm ? '100' : '4', t: mm ? '12' : '0.5' }, shapes: [] };
}
/** which side a new shape is on: the one that is looked at. Of the top nothing is written */
export const onOf = (form) => (form.on && form.on !== 'top' && flatSides(form).includes(form.on) ? { on: form.on } : {});
/** the same form, looked at from the side of one of its shapes */
export const seenAs = (form, s) => (sideOf(form) === sideOf(s) ? form : { ...form, on: sideOf(s) });
/** a shape with all its fields filled in, in a place where there is room for it */
export function newShape(kind, form) {
  const plate = look({ ...form, shapes: [] }).plate || look({ ...newForm(form.units), from: form.from }).plate, { L, W, T, mid } = plate, mm = form.units === 'mm', q = (v) => nice(v, form), least = Math.min(L, W);
  const has = (test) => form.shapes.some((s) => s.kind === kind && sideOf(s) === sideOf(form) && test(s));
  const s = { kind, ...onOf(form), x: shown(mid[0], form), y: shown(mid[1], form), deep: 'depth', depth: q(T / 2) };
  if (kind === 'hole') {
    const first = plate.round ? 'circle' : 'corners';
    Object.assign(s, { lay: has((o) => o.lay === first) ? 'one' : first, way: 'x', n: '4', gap: q(least / 5), nx: '3', ny: '2', gx: q(least / 5), gy: q(least / 5), circle: q(0.6 * least), first: '', ix: q(least / 6), iy: q(least / 6), type: 'drill', dia: mm ? '6' : '0.25', thread: mm ? 'M6x1' : '1/4-20', fit: mm ? '6' : '0.25', ...screwSizes(mm ? 'M6' : '1/4', form), deep: 'through' });
  } else if (kind === 'pocket') Object.assign(s, { form: 'rect', w: q(0.4 * L), h: q(0.4 * W), r: mm ? '6' : '0.25', dia: q(0.4 * least) });
  else if (kind === 'ring') Object.assign(s, { dia: q(0.5 * least), w: mm ? '3' : '0.125', depth: q(Math.min(T / 4, mm ? 3 : 0.125)) });
  else if (kind === 'slot') Object.assign(s, { w: q(0.4 * L), h: q(Math.min(0.12 * least, mm ? 12 : 0.5)), angle: '' });
  else if (kind === 'tee') { const w = TEES['1/4'], k = perInch(form); Object.assign(s, { way: 'x', nut: '1/4', depth: shown(+Math.max(w[2] * k + 0.06 * k, Math.min(0.5 * k, T - 0.1 * k)).toFixed(mm ? 1 : 2), form) }); }
  else if (kind === 'vee') Object.assign(s, { way: 'x', w: q(Math.min(0.12 * least, T, 0.5 * perInch(form))), vee: '90' });
  else if (kind === 'step') Object.assign(s, { where: (SIDES.find(([w]) => !has((o) => o.where === w)) || SIDES[0])[0], w: q(least / 6), h: q(least / 6), r: mm ? '3' : '0.125' });
  else if (kind === 'pad') Object.assign(s, { form: 'rect', w: q(0.55 * L), h: q(0.55 * W), r: mm ? '6' : '0.25', dia: q(0.55 * least), up: q(T / 3) });
  else Object.assign(s, { text: 'PN 1042', cut: 'line', font: 'Sans', height: q(Math.min(mm ? 5 : 0.2, L / 12)), angle: '', depth: mm ? '0.15' : '0.005' });
  // (from a side there is often a lot of metal behind it: nobody means a hole all through that, or a pocket or a step down to its middle)
  if (s.on && T > perInch(form) && /^(hole|pocket|slot|step)$/.test(kind)) Object.assign(s, { deep: 'depth', depth: mm ? '20' : '0.75' }, kind === 'hole' ? {} : { depth: mm ? '10' : '0.375' });
  if (Number(s.depth) >= T) s.depth = shown(T / 2, form);
  // (a small pocket has small corners, no sharp ones: a round cutter can't make those)
  if (2 * Number(s.r || 0) >= Math.min(Number(s.w || 0), Number(s.h || 0))) s.r = kind === 'pocket' ? q(Math.min(Number(s.w), Number(s.h)) / 5) : '';
  if (kind === 'step') return s;
  // (on a side four holes in the corners are seldom meant, and what is cut from above may be in their way)
  if (s.lay === 'corners') { if ((s.on && kind === 'hole') || (form.shapes.some(isLong) && !isClear(form, s))) s.lay = 'one'; else return s; }
  if (s.lay === 'circle') { const there = [0.6, 0.75, 0.85, 0.45].map((c) => ({ ...s, circle: q(c * least) })).find((o) => isClear(form, o)); if (there) return there; if (form.shapes.some(isLong)) s.lay = 'one'; }
  return freePlace(form, s, plate);
}
/** the first place where a new shape is clear of all the rest; the middle when there is none */
export function freePlace(form, s, plate = look({ ...form, shapes: [] }).plate) {
  const { L, W } = plate, grid = form.units === 'mm' ? 5 : 0.25, on = (v) => shown(Math.round(v / grid) * grid, form);
  for (const [a, b] of [[0.5, 0.5], [0.5, 0.25], [0.5, 0.75], [0.25, 0.5], [0.75, 0.5], [0.5, 0.15], [0.5, 0.85], [0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75], [0.35, 0.35], [0.65, 0.35], [0.65, 0.65], [0.35, 0.65]]) {
    const there = { ...s, x: on(plate.left + a * L), y: on(plate.front + b * W) };
    if (isClear(form, there)) return there;
  }
  return s;
}
/** whether a new shape has nothing wrong and lies clear of all the others */
function isClear(form, s) {
  const n = form.shapes.length, r = look({ ...form, shapes: [...form.shapes, s] }), figs = (o) => (o.fig ? [o.fig] : o.items.map((i) => i.fig));
  if (!r.plate || r.wrong.some((o) => o.i === n)) return false;
  const its = figs(r.shapes[n]);
  return r.shapes.slice(0, n).flatMap(figs).every((o) => its.every((f) => apart(f, o) > 0 || (s.kind === 'pad' && within(o, f))));
}
/** where the holes of a group go when another layout was chosen for them: {} as they are, or the middle of the plate when they would
 *  not be right there */
export function layOut(form, i) {
  const s = form.shapes[i], r = look(seenAs(form, form.shapes[i])), it = r.shapes[i];
  if (!r.plate || !it.v || !['row', 'grid', 'circle'].includes(s.lay) || !r.wrong.some((q) => q.i === i && !q.warn && !q.key)) return {};
  const { v } = it, [x, y] = r.plate.mid, half = s.lay === 'row' ? (s.way === 'y' ? [0, (v.n - 1) * v.gap / 2] : [(v.n - 1) * v.gap / 2, 0]) : s.lay === 'grid' ? [(v.nx - 1) * v.gx / 2, (v.ny - 1) * v.gy / 2] : [0, 0];
  return { x: shown(x - half[0], form), y: shown(y - half[1], form) };
}
/** the sizes of a text's letters when they are cut in another way now; was: the way before. Letters of a font keep theirs */
export function textSizes(form, i, was) {
  const s = form.shapes[i], all = { ...seenAs(form, form.shapes[i]), shapes: [...form.shapes] }, bad = (more) => { all.shapes[i] = { ...s, ...more }; return look(all).wrong.some((q) => q.i === i && !q.key && !q.warn); };
  if (was && was !== 'line' && s.cut !== 'line') return {};
  const got = sizesFor(form, s, look({ ...all, shapes: [] }).plate), step = form.units === 'mm' ? 0.5 : 0.02;
  // (they are for the whole plate: on a pad, or beside other shapes, as big as there is room)
  if (s.cut !== 'line' && !bad({ cut: 'line', ...sizesFor(form, { ...s, cut: 'line' }, null) }) && bad(got)) for (let h = Math.floor(0.95 * Number(got.height) / step) * step, n = 0; h > 5 * step && n < 60; h = Math.min(h - step, Math.floor(0.93 * h / step) * step), n += 1) { const more = { ...got, height: String(+h.toFixed(2)) }; if (!bad(more)) return more; }
  return got;
}
/** the same shape once more, beside the first one where there is room */
/** how deep a shape goes that is taken from where there is `was` of metal behind it to where there is T, in `units`: through a plate is not through a whole block, and what is deeper than the plate goes through it */
export function deepAs(s, units, was, T) {
  const k = units === 'mm' ? 25.4 : 1, deep = typed(s.depth, units);
  if (s.deep === 'through' && T > k && was < 0.9 * T) return { deep: 'depth', depth: String(+was.toFixed(4)) };
  return s.kind === 'hole' && s.deep === 'depth' && deep !== null && deep >= T - 1e-4 * k ? { deep: 'through' } : {};
}
export function copyShape(form, i) {
  form = seenAs(form, form.shapes[i]);
  const s = isOwn(form.shapes[i]) ? structuredClone(form.shapes[i]) : { ...form.shapes[i] }, r = look(form), it = r.shapes[i], grid = perInch(form) > 1 ? 5 : 0.25;
  if (!it.ok) return s;
  const { v } = it, by = (key, d) => shown(v[key] + d, form), step = (d) => Math.max(grid, Math.ceil(d / grid) * grid);
  const beside = () => { const figs = it.fig ? [it.fig] : [...it.items.map((q) => q.fig), ...(it.made ? it.made.outline : [])], boxes = figs.map((f) => loopOf(f).box), [w, h] = [0, 1].map((a) => step(Math.max(...boxes.map((b) => b[a + 2])) - Math.min(...boxes.map((b) => b[a])))); return [1, 2].flatMap((k) => [[k * w, 0], [0, k * h], [-k * w, 0], [0, -k * h]]).map(([x, y]) => ({ x: by('x', x), y: by('y', y) })); };
  const key = s.way === 'y' ? 'x' : 'y', ways = isLong(s) ? [1, -1, 2, -2, 3, -3].map((n) => ({ [key]: by(key, n * step(1.3 * (s.kind === 'vee' ? v.w : teeOf(s, perInch(form))[1]))) })) : s.kind === 'step' ? SIDES.filter(([w]) => isCorner(w) === isCorner(s.where)).map(([where]) => ({ where })) : s.lay === 'corners' ? [1, 2, 3, 4].flatMap((k) => [{ ix: by('ix', k * grid) }, { iy: by('iy', k * grid) }]) : beside();
  const there = ways.map((w) => ({ ...s, ...w }));
  return there.find((q) => isClear(form, q)) || there[0];
}
export const LENGTHS = new Set(['w', 'h', 'r', 'dia', 't', 'x', 'y', 'gap', 'gx', 'gy', 'circle', 'ix', 'iy', 'fit', 'hole', 'head', 'sink', 'flat', 'depth', 'up', 'height', 'shaft', 'under', 'open', 'inner', 'long']);
/** The same part with its numbers in the other unit. was: what was typed in its fields before, a Map that is kept from one time to the next (turnField() in both_units.js): so it comes back as it was typed */
export function inUnits(form, units, was = new Map()) {
  if (units === form.units) return form;
  const out = structuredClone(form), k = units === 'mm' ? 25.4 : 1 / 25.4;
  const say = (v) => turnedText(v, form.units, units);
  const turn = (from, to, i) => { if (from.path) to.path = turnField(was, `${i}.path`, from.path, form.units, units, (t) => t, (t) => pathTimes(t, k)); if (from.read) to.read = readIn(from, (q) => (q === '1' ? q : say(Number(q)))); for (const [key, text] of Object.entries(from)) if (LENGTHS.has(key) && !(isMade(from) && /[a-z]\s*$/i.test(text))) to[key] = turnField(was, `${i}.${key}`, text, form.units, units, typed); };
  out.units = units;
  // (nothing typed and nothing on it yet: the other unit's own round numbers. Else the part stays the one it is)
  if (!form.shapes.length && JSON.stringify(form.plate) === JSON.stringify(newForm(form.units).plate)) out.plate = newForm(units).plate; else turn(form.plate, out.plate, -1);
  if (form.plate.typed && form.plate.typed === String(form.plate.t).trim()) out.plate.typed = out.plate.t;
  form.shapes.forEach((s, i) => turn(s, out.shapes[i], i));
  return out;
}
/** places counted from the left front corner ('corner') or from the 'middle': the part stays as it is, its numbers change */
export function countFrom(form, from) {
  const { plate } = look({ ...form, shapes: [] }), out = { ...structuredClone(form), from };
  if (!plate || from === form.from) return form;
  const by = from === 'middle' ? -0.5 : 0.5, move = { x: by * plate.block[0], y: by * plate.block[1] }, mm = 25.4 / perInch(form);
  if (out.photo) out.photo.at = [out.photo.at[0] + move.x * mm, out.photo.at[1] + move.y * mm];
  for (const s of out.shapes) { const [L, W] = sizeOf(sideOf(s), plate.block), move = { x: by * L, y: by * W }; for (const a of ['x', 'y']) { const v = typed(s[a], form.units); if (v !== null) s[a] = shown(v + move[a], form); } }
  return out;
}

// ------------------------------------------------------------------ the picture
/** The part from above as paths for an SVG picture (pictureOf() of dxf_design.js draws them): {box: [x, y, w, h] of its view, k: what a
 *  length is multiplied with, plate, low: all of it is lower than its pads, shapes: [{i, what: how it is coloured, 'words': a text's room, d, clip: only as far as
 *  the plate goes}], texts: [{i, at, text, height, long, angle}]}, the biggest first, so that what lies in something is over it */
export function drawn(r) {
  const P = r.plate, groups = [];
  const add = (it, what, figs) => groups.push({ i: it.i, what, ring: figs.some((f) => f.in), big: Math.max(...figs.map(area)), name: '', loops: figs.flatMap((f) => (f.in ? [f, { at: f.at, d: f.in }] : [f])).map((f) => { const l = loopOf(f), b = l.box; return { ...l, box: it.kind === 'step' || isLong(it) ? onPlate(f, P) : [Math.max(b[0], P.left - P.L / 4), Math.max(b[1], P.front - P.W / 4), Math.min(b[2], P.right + P.L / 4), Math.min(b[3], P.back + P.W / 4)] }; }) });
  for (const it of flatOf(r)) {
    if (it.ghost && it.ghost.length) { add(it, 'ghost', it.ghost); continue; }
    if (!it.ok) continue;
    if (it.made) { if (it.made.outline.length) add(it, 'outline', it.made.outline); for (const op of it.made.ops) add(it, op.thread ? 'tap' : op.deep ? 'depth' : 'through', it.items.filter((q) => q.op === op).map((q) => q.fig)); continue; }
    if (it.kind === 'tee') { add(it, 'words', [it.fig]); add(it, 'depth', [it.mouth]); continue; }
    if (it.kind === 'vee') { add(it, 'depth', [it.fig]); continue; }
    if (it.kind === 'pad' || it.kind === 'text') { add(it, it.kind === 'pad' ? 'pad' : 'words', [it.fig]); continue; }
    const figs = it.items.map((q) => q.fig), through = goesThrough(it.s), type = it.s.type;
    add(it, type === 'thread' ? (through ? 'tap' : 'tapd') : type === 'csink' ? 'sink' : through && type !== 'cbore' ? 'through' : 'depth', figs);
    if (type === 'cbore' || type === 'csink') add(it, through ? 'through' : 'depth', figs.map((f) => ({ at: f.at, d: it.d })));
  }
  // (what is only seen are lines, over all the rest)
  groups.sort((a, b) => (b.what === 'pad') - (a.what === 'pad') || (a.what === 'outline') - (b.what === 'outline') || b.big - a.big);
  const pic = pictureOf({ size: [P.L, P.W], box: [P.left, P.front, P.right, P.back], loop: loopOf(P.fig), groups });
  return { box: pic.box.split(' ').map(Number), k: 1000 / Math.max(P.L, P.W), plate: pic.plate, low: flatOf(r).some((q) => q.ok && q.kind === 'pad'), shapes: pic.shapes.map((q, n) => ({ i: groups[n].i, what: groups[n].what, d: q.d, ring: groups[n].ring, clip: ['step', 'tee', 'vee'].includes(r.shapes[groups[n].i].kind) })),
    texts: flatOf(r).filter((q) => q.ok && q.kind === 'text').map((q) => (isSign(q.s) ? { i: q.i, it: q, at: [q.v.x, q.v.y], angle: q.v.angle, path: pictureOfText(r.form, q.s, q.v, 1000 / Math.max(P.L, P.W)) } : { i: q.i, it: q, at: q.fig.at, text: q.v.text, height: q.v.height, long: textLength(q.v.text) * q.v.height, angle: q.v.angle })) };
}
/** where a shape's place is measured: lines [{a, b, text, key: the field it is typed in}] in the form's units, and the circle its holes are on: {at, d} or null */
export function measures(r, i) {
  const it = r.shapes[i], P = r.plate, lines = [], add = (a, b, v, key) => { if (Math.abs(v) > EPS) lines.push({ a, b, text: shown(Math.abs(v), r.form), key }); };
  if (!it || !it.ok || !P) return { lines, ring: null };
  const { s, v } = it;
  if (s.kind === 'step') {
    // (in a corner beside the middle, so that one number does not stand on the other)
    const c = isCorner(s.where), t = c ? 0.3 : 0.5, high = c ? v.h : v.w, [x0, y0, x1, y1] = onPlate(it.fig, P), x = x0 + t * (x1 - x0), y = y0 + t * (y1 - y0);
    if (/left|right/.test(s.where)) add([x0, y], [x1, y], v.w, 'w');
    if (/front|back/.test(s.where)) add([x, y0], [x, y1], high, c ? 'h' : 'w');
    return { lines, ring: null };
  }
  if (isLong(s)) { if (s.way === 'y') add([0, P.mid[1]], [v.x, P.mid[1]], v.x, 'x'); else add([P.mid[0], 0], [P.mid[0], v.y], v.y, 'y'); return { lines, ring: null }; }
  if (s.kind === 'hole' && s.lay === 'corners') {
    const p = it.items[0].fig.at;
    add([P.left, p[1]], p, v.ix, 'ix');
    add([p[0], P.front], p, v.iy, 'iy');
    return { lines, ring: null };
  }
  add([0, v.y], [v.x, v.y], v.x, 'x');
  add([v.x, 0], [v.x, v.y], v.y, 'y');
  if (s.kind === 'hole' && s.lay === 'row' && v.n > 1) add([v.x, v.y], it.items[1].fig.at, v.gap, 'gap');
  if (s.kind === 'hole' && s.lay === 'grid') { if (v.nx > 1) add([v.x, v.y], [v.x + v.gx, v.y], v.gx, 'gx'); if (v.ny > 1) add([v.x, v.y], [v.x, v.y + v.gy], v.gy, 'gy'); }
  return { lines, ring: s.kind === 'hole' && s.lay === 'circle' ? { at: [v.x, v.y], d: v.circle } : null };
}
/** What a drag on the picture changes: the fields {key: text} of a shape that was `it` in look()'s answer r when it was taken hold of at
 *  the point `from`, and is pulled by `by` since. In steps of 0.05 in or 1 mm, or of `every` (0: no steps), and no further than the plate goes */
export function pulled(r, it, by, from, every = perInch(r.form) > 1 ? 1 : 0.05) {
  const { form, plate: P } = r, step = every || 0.01 * perInch(form), on = (v, lo, hi) => shown(Math.min(hi, Math.max(lo, every ? Math.round(v / every) * every : v)), form), { s, v } = it;
  if (!(it.ok || it.ghost) || !P) return {};
  if (s.kind === 'step') {
    const wide = by[0] * (/right/.test(s.where) ? -1 : 1), high = by[1] * (/back/.test(s.where) ? -1 : 1);
    if (isCorner(s.where)) return { w: on(v.w + wide, step, P.L - step), h: on(v.h + high, step, P.W - step) };
    return { w: /left|right/.test(s.where) ? on(v.w + wide, step, P.L - step) : on(v.w + high, step, P.W - step) };
  }
  if (s.kind === 'hole' && s.lay === 'corners') return { ix: on(v.ix + (from[0] > P.mid[0] ? -by[0] : by[0]), step, P.L / 2 - step), iy: on(v.iy + (from[1] > P.mid[1] ? -by[1] : by[1]), step, P.W / 2 - step) };
  if (isLong(s)) return s.way === 'y' ? { x: on(v.x + by[0], P.left, P.right) } : { y: on(v.y + by[1], P.front, P.back) };
  return { x: on(v.x + by[0], P.left, P.right), y: on(v.y + by[1], P.front, P.back) };
}

// ------------------------------------------------------------------ the script
const quoted = (s) => `"${String(s).trim().replace(/[\\"]/g, '\\$&').replace(/\r?\n|\r/g, '\\n')}"`;
const HEAD = '# Built on the page from a few numbers';
/** The part of a form that has nothing wrong (r: look(form)) as a build123d script, its sizes by name at the top.
 *  origin: as in stepScript() of step_design.js */
export function buildScript(form, r = look(form), origin = 'corner') {
  // (written from above, whichever side is looked at)
  if (sideOf(form) !== 'top') { form = { ...form, on: 'top' }; r = look(form); }
  // (blocks are written as the plain shapes they are made of; the line with the form still has them whole)
  if (r.flat) { const all = buildScript(r.flat.form, r.flat, origin); return all.replace(/^(# form \w+: ).*$/m, (_all, first) => first + JSON.stringify(slim(form))); }
  const stops = r.wrong.find((q) => !q.warn);
  if (stops || !r.plate) throw new Error(stops ? stops.text : 'The plate has no size');
  const n = (v) => String(+v.toFixed(5) + 0), P = r.plate, k = perInch(form), mid = form.from === 'middle', sizes = [], where = [], body = [];
  const plus = (a, b) => (a === '0' ? b : `${a} + ${b}`), less = (a, b) => (a === '0' ? `-${b}` : `${a} - ${b}`), one = (e) => (/ [-+] /.test(e) ? `(${e})` : e);
  // how the side that is worked on is called: its length, its width, and how thick the part is behind it
  let LX, LY, TH, left, front, right, back;
  const nameSide = (on) => { [LX, LY, TH] = NAMES[on]; if (P.round) LX = LY = 'diameter'; [left, front, right, back] = mid ? [`-${LX} / 2`, `-${LY} / 2`, `${LX} / 2`, `${LY} / 2`] : ['0', '0', LX, LY]; };
  nameSide('top');
  /** its numbers, one a line; what is 0 and need not be there is not */
  const from = (s) => { const t1 = remark(s || form.plate, asks(form, s)); return t1 ? [t1] : []; };
  const section = (title, v, s, base) => sizes.push(`# ${title}`, ...from(s), ...asks(form, s).filter((q) => q.name && !(q.none !== undefined && !v[q.key])).map((q) => `${`${base}${q.name} = ${n(v[q.key])}`.padEnd(23)} # ${q.label}`), '');
  /** an outline by its points, its middle at 0, 0 */
  const drawnHere = (name, f, whose) => { const pts = facePoints(f, f.at), rows = []; for (const q of pts) { if (rows.length && rows.at(-1).length + q.length < 118) rows[rows.length - 1] += `, ${q}`; else rows.push(q); } where.push(`${name} = drawn_face([      # ${whose}, round its middle: (to x, to y) for a line, (over x, over y, to x, to y) for an arc`, ...rows.map((q) => `    ${q},`), '])'); };
  const flat = (b, s, v) => (s.turn && s.form === 'rect' ? `Rot(0, 0, ${s.turn}) * ` : '') + (s.form === 'free' ? `${b}_outline` : s.form === 'round' ? `Circle(${b}_diameter / 2)` : v.r > 0 ? `RectangleRounded(${b}_length, ${b}_width, ${b}_corner)` : `Rectangle(${b}_length, ${b}_width)`);

  section('Plate', P.v, null, '');
  const align = mid ? '' : ', align=Align.MIN', plate = P.fig.free ? `${mid ? '' : 'Pos(length / 2, width / 2) * '}outline` : P.round ? `${mid ? '' : 'Pos(diameter / 2, diameter / 2) * '}Circle(diameter / 2)` : P.r > 0 ? `RectangleRounded(length, width, corner${align})` : `Rectangle(length, width${align})`;
  if (P.fig.free) drawnHere('outline', P.fig, 'the plate, as long and as wide as it says above');
  const pads = r.shapes.filter((q) => q.kind === 'pad');
  if (pads.length) {
    const it = (q) => `Pos(${q.base}_x, ${q.base}_y) * ${flat(q.base, q.s, q.v)}`;
    if (pads.length > 1) where.push(`rest = max(${pads.map((q) => `${q.base}_height`).join(', ')})      # how much lower it is round the pads`);
    body.push(`plate = ${plate}`, 'part = extrude(plate, -thickness)');
    // from the top down, all round those pads that reach so high
    const high = [...pads].sort((a, b) => b.v.up - a.v.up), steps = high.filter((q, i) => !i || high[i - 1].v.up - q.v.up > 1e-9);
    steps.forEach((q, i) => {
      const next = steps[i + 1], on = high.filter((o) => o.v.up > q.v.up - 1e-9).map(it), deep = next ? `(${q.base}_height - ${next.base}_height)` : `${q.base}_height`;
      body.push(`part -= ${i ? `Pos(0, 0, -(rest - ${q.base}_height)) * ` : ''}extrude(plate - ${on.length > 1 ? `[${on.join(', ')}]` : on[0]}, -${deep})      # lower all round the raised ${on.length > 1 ? 'pads' : 'pad'}`);
    });
  } else body.push(`part = extrude(${plate}, -thickness)`);

  const fonts = fontLines(form);
  where.push(...fonts.lines);
  let drilled = false, turned = false, grooved = false, around = false;
  const held = new Set();
  let side = 'top';
  const lookFrom = (on) => { if (on === side) return; side = on; nameSide(on); body.push('', `part = look_at("${on}", part, (${P.round ? 'diameter, diameter' : 'length, width'}, thickness)${mid ? ', middle=True' : ''})`); };
  for (const it of bySide(r.all)) {
    const { s, v, base: b } = it, deepTo = (expr, name = 'depth') => (expr ? `(${expr} + ${b}_${name})` : `${b}_${name}`);
    lookFrom(it.on);
    if (s.own) sizes.push(`# ---- ${s.own} (one of your own blocks) ----`, '');
    section(`${it.title.slice(0, 40)}${side === 'top' ? '' : `, on the ${side}`}`, v, s, `${b}_`);
    if (s.kind === 'pad') continue;
    if (it.made) {
      const got = linesOf(it, held, TH);
      sizes.splice(-1, 0, ...got.sizes);
      where.push(...got.where);
      body.push(...got.body);
      drilled ||= got.drilled;
      around ||= got.around;
      turned ||= got.turned;
      continue;
    }
    if (s.kind === 'ring') { body.push(`part -= Pos(${b}_x, ${b}_y) * extrude(Circle(${b}_diameter / 2) - Circle(${b}_diameter / 2 - ${b}_width), -${deepTo(it.items[0].expr)})`); continue; }
    if (isSign(s)) { body.push(`${s.cut === 'mill' ? 'part -= text_pocket' : 'carve_text'}(${quoted(v.text)}, at=(${b}_x, ${b}_y), height=${b}_height, depth=${b}_depth, font=${fonts.called.get(s.font) || quoted(s.font)}${v.angle ? `, angle=${b}_angle` : ''}${it.expr ? `, z=-${one(it.expr)}` : ''})`); continue; }
    if (s.kind === 'text') { body.push(`engrave(${quoted(v.text)}, at=(${b}_x, ${b}_y), height=${b}_height, depth=${b}_depth${v.angle ? `, angle=${b}_angle` : ''}${it.expr ? `, z=-${one(it.expr)}` : ''})`); continue; }
    if (s.kind === 'tee') {
      const [mouth, wide, high] = teeOf(s, k), y = s.way === 'y', flat1 = (w) => (y ? `Rectangle(${b}_${w}, ${LY})` : `Rectangle(${LX}, ${b}_${w})`), spot = y ? `${b}_x, ${mid ? '0' : `${LY} / 2`}` : `${mid ? '0' : `${LX} / 2`}, ${b}_y`;
      where.push(`${b}_mouth, ${b}_wide, ${b}_high = ${n(mouth)}, ${n(wide)}, ${n(high)}      # a T-slot for ${s.nut} in bolts`);
      body.push(`part -= Pos(${spot}) * extrude(${flat1('mouth')}, -${b}_depth)`, `part -= Pos(${spot}, -(${b}_depth - ${b}_high)) * extrude(${flat1('wide')}, -${b}_high)      # under its ledges`);
      continue;
    }
    if (s.kind === 'vee') {
      const y = s.way === 'y';
      grooved = true;
      body.push(`part -= Pos(${y ? `${b}_x, ${mid ? '0' : `${LY} / 2`}` : `${mid ? '0' : `${LX} / 2`}, ${b}_y`}) * ${y ? 'Rot(0, 0, 90) * ' : ''}v_groove(${b}_width, ${s.vee}, ${y ? LY : LX})`);
      continue;
    }
    const all = it.items, through = goesThrough(s), to = through ? TH : deepTo(all[0].expr);
    if (s.kind === 'pocket' && s.form === 'free') drawnHere(`${b}_outline`, it.fig, 'the opening');
    if (s.kind === 'pocket') { body.push(`part -= Pos(${b}_x, ${b}_y) * extrude(${flat(b, s, v)}, -${to})`); continue; }
    if (s.kind === 'slot') { body.push(`part -= Pos(${b}_x, ${b}_y) * extrude(${v.angle ? `Rot(0, 0, ${b}_angle) * ` : ''}SlotOverall(${b}_length, ${b}_width), -${to})`); continue; }
    if (s.kind === 'step') {
      const c = isCorner(s.where), r0 = c && v.r > 0, [w, h] = c ? [`${b}_length`, `${b}_width`] : /left|right/.test(s.where) ? [`${b}_width`, LY] : [LX, `${b}_width`];
      // (with a round inside corner it is a rounded rectangle that reaches out over the plate)
      const x = /right/.test(s.where) ? less(right, w) : r0 ? less(left, `${b}_corner`) : left, y = /back/.test(s.where) ? less(back, h) : r0 ? less(front, `${b}_corner`) : front;
      body.push(`part -= Pos(${x}, ${y}) * extrude(${r0 ? `RectangleRounded(${w} + ${b}_corner, ${h} + ${b}_corner, ${b}_corner, align=Align.MIN)` : `Rectangle(${w}, ${h}, align=Align.MIN)`}, -${to})`);
      continue;
    }
    // holes: where they are, and how deep they begin, which can be another surface for each
    const list = { one: () => `[(${b}_x, ${b}_y)]`, row: () => (s.way === 'y' ? `[(${b}_x, ${b}_y + i * ${b}_gap) for i in range(${b}_count)]` : `[(${b}_x + i * ${b}_gap, ${b}_y) for i in range(${b}_count)]`),
      grid: () => `[(${b}_x + i * ${b}_gap_x, ${b}_y + j * ${b}_gap_y) for j in range(${b}_rows) for i in range(${b}_columns)]`,
      circle: () => { turned = true; return `[(${b}_x + ${b}_circle / 2 * cos(radians(a)), ${b}_y + ${b}_circle / 2 * sin(radians(a))) for a in [${v.first ? `${b}_first + ` : ''}i * 360 / ${b}_count for i in range(${b}_count)]]`; },
      corners: () => `[(${plus(left, `${b}_inset_x`)}, ${plus(front, `${b}_inset_y`)}), (${less(right, `${b}_inset_x`)}, ${plus(front, `${b}_inset_y`)}), (${less(right, `${b}_inset_x`)}, ${less(back, `${b}_inset_y`)}), (${plus(left, `${b}_inset_x`)}, ${less(back, `${b}_inset_y`)})]` }[s.lay]();
    around ||= !!s.turn;
    where.push(`${b}_at = ${s.turn ? `around(${b}_x, ${b}_y, ${s.turn}, ${list.replaceAll(`${b}_x`, '0').replaceAll(`${b}_y`, '0').replaceAll('0 + ', '')})` : list}`);
    const same = all.every((q) => q.expr === all[0].expr), expr = same ? all[0].expr : 'z', each = same ? `for x, y in ${b}_at` : `for (x, y), z in zip(${b}_at, ${b}_from)`;
    if (!same) where.push(`${b}_from = [${all.map((q) => q.expr || '0').join(', ')}]      # how deep each of them begins`);
    const floor = expr ? `[(x, y, -${one(expr)}) ${each}]` : `${b}_at`, hole = through ? TH : deepTo(expr);
    if (s.type === 'thread') { body.push(`part -= tapped_hole("${s.thread}", at=${floor}${through ? '' : `, depth=${b}_depth`})`); continue; }
    if (s.type === 'ream') { body.push(`part -= reamed_hole(${b}_diameter, at=${floor}${through ? '' : `, depth=${b}_depth`})`); continue; }
    if (s.type === 'cbore') body.push(`part -= [Pos(x, y) * extrude(Circle(${b}_head / 2), -${deepTo(expr, 'head_depth')}) ${each}]`);
    if (s.type === 'csink') body.push(`part -= [Pos(x, y${expr ? `, -${one(expr)}` : ''}) * Cone(0, ${b}_head / 2, ${b}_head / 2 / ${n(slope(s))}, align=(Align.CENTER, Align.CENTER, Align.MAX)) ${each}]      # ${s.cone} degrees`);
    // a blind hole of a drill's size has the drill's point under it, where the plate has room for that
    const point = !through && isDrill(it.d / k) && v.depth >= it.d && all.every((q) => q.z + v.depth + 0.31 * it.d < sizeOf(it.on, P.block)[2] - 0.01 * k);
    drilled ||= point;
    body.push(`part -= [Pos(x, y) * ${point ? `drilled(${b}_diameter, ${hole.replace(/^\((.*)\)$/, '$1')})` : `extrude(Circle(${b}_diameter / 2), -${hole})`} ${each}]`);
  }
  lookFrom('top');
  const zero = Array.isArray(origin) ? `(${origin.map(n).join(', ')})` : `"${origin}"`;
  const script = [HEAD, 'from build123d import *', 'from mill import *', ...(turned || grooved || around ? [`from math import ${turned || around ? 'cos, radians, sin' : 'radians'}${grooved ? ', tan' : ''}`] : []), '', `units("${form.units}")`, '', ...sizes,
    `# X0 Y0 is the plate's ${mid ? 'middle' : 'left front corner'}, Z0 its top`, ...(r.all.some((q) => q.on !== 'top') ? [`# On another side X goes to the right and Y up, as you look at it, from its ${mid ? 'middle' : 'lower left corner'}. Z0 is that side`] : []), ...(around ? ['def around(x, y, turned, places):   # places round a middle, all turned by so many degrees', '    c, s = cos(radians(turned)), sin(radians(turned))', '    return [(x + u * c - v * s, y + u * s + v * c) for u, v in places]', ''] : []), ...where, '',
    ...(drilled ? ['def drilled(dia, deep):            # a blind hole, with the point of the drill under it', '    return extrude(Circle(dia / 2), -deep) + Pos(0, 0, -deep) * Cone(0, dia / 2, 0.30043 * dia, align=(Align.CENTER, Align.CENTER, Align.MAX))', ''] : []),
    ...(grooved ? ['def v_groove(wide, angle, long):   # along X, with its top at Z0', '    return Pos(-long / 2) * extrude(Plane.YZ * make_face(Polyline((-wide / 2, 0), (0, -wide / 2 / tan(radians(angle / 2))), (wide / 2, 0), close=True)), long)', ''] : []),
    ...body, '', `setup("top", origin=${zero})`, ''].join('\n');
  return script.replace('\n', () => `\n# form ${markOf(script)}: ${JSON.stringify(slim(form))}\n`);
}
/** the shapes in the order in which the script makes them: side after side */
const bySide = (all) => SIX.flatMap(([on]) => all.filter((q) => q.on === on));
/** only what the form asks now */
function slim(form) {
  const of = (s, from) => Object.fromEntries(asks(form, s).filter((q) => String(from[q.key] ?? '').trim()).map((q) => [q.key, String(from[q.key]).trim()]));
  const all = (s, from) => ({ ...of(s, from), ...(from.read ? { read: from.read } : {}) });
  return { units: form.units, from: form.from, plate: { ...all(null, form.plate), ...(form.photo && form.plate.typed ? { typed: form.plate.typed } : {}) }, shapes: form.shapes.map((s) => (isOwn(s) ? slimOwn(form, s) : { kind: s.kind, ...(sideOf(s) === 'top' ? {} : { on: s.on }), ...(isMade(s) ? { row: s.row } : {}), ...all(s, s) })), ...(form.photo ? { photo: form.photo } : {}) };
}
/** A mark of a script without its numbers and engraved texts, its form and where the block's zero is: as long as it is the same, nobody
 *  has changed the Python in other ways than the fields on the page do */
function markOf(script) {
  const bare = script.replace(/^# form .*\n/m, '').replace(/\nsetup\("top", origin=[^\n]*\)\s*$/, '').replace(/^(\w+)[ \t]*=[ \t]*[-+]?(?:\d+\.?\d*|\.\d+)[ \t]*(?=#)/gm, '$1 = ').replace(/^(engrave|carve_text|part -= text_pocket)\("(?:[^"\\\n]|\\.)*"/gm, '$1("').replace(/[ \t]+/g, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < bare.length; i += 1) h = Math.imul(h ^ bare.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}
export const isBuilt = (script) => String(script).startsWith(HEAD);
/** The form a script from buildScript() was made with, also when the numbers in it were changed since; null: it is no such script, or
 *  somebody has changed more in it */
export function readScript(script) {
  const s = String(script), m = isBuilt(s) && s.match(/^# form (\w+): (\{.*\})$/m);
  if (!m || markOf(s) !== m[1]) return null;
  let raw = null, form = null;
  try { raw = JSON.parse(m[2]); form = readForm(raw, s); } catch { /* no form */ }
  return form && olderForm(form, raw, s, m[1]);
}
/** its form with the numbers and texts as they stand in the script */
function readForm(raw, s) {
  const form = whole({ ...raw, fonts: fontsIn(s) });
  if (!form) return null;
  const { all } = look(form), texts = [...s.matchAll(/^(?:engrave|carve_text|part -= text_pocket)\("((?:[^"\\\n]|\\.)*)"/gm)].map((q) => q[1].replace(/\\(.)/g, (_all, c) => (c === 'n' ? '\n' : c)));
  const read = (name) => { const q = s.match(new RegExp(`^${name}[ \\t]*=[ \\t]*([-+]?(?:\\d+\\.?\\d*|\\.\\d+))[ \\t]*#`, 'm')); return q ? Number(q[1]) : null; };
  const take = (of, to, base) => { for (const q of asks(form, of)) if (q.name) { const v = read(base + q.name), was = String(to[q.key] ?? '').trim() ? typed(to[q.key], form.units) : q.none; if (v !== null && !(Math.abs(v - was) < 6e-6)) to[q.key] = String(v); } };
  take(null, form.plate, '');
  for (const { s: q, base, parts } of bySide(all)) {
    if (parts) { parts.forEach((p, n) => { const now = { ...p.s }; take(p.s, now, `${p.base}_`); if (p.kind === 'text' && texts.length) now.text = texts.shift(); readOwn(form, q, n % q.shapes.length, p.s, now); }); continue; }
    take(q, q, `${base}_`);
    if (q.kind === 'text' && texts.length) q.text = texts.shift();
  }
  return form;
}
/** A form of an older page may not say a choice that is asked now: that is the one with which the same script comes out again, where there is one */
function olderForm(form, raw, s, mark) {
  const same = (f) => { try { return markOf(buildScript(f)) === mark; } catch { return false; } };
  const open = form.shapes.flatMap((q, i) => (isOwn(q) ? [] : asks(form, q).filter((o) => o.kind === 'pick' && !(o.key in raw.shapes[i])).map((o) => ({ i, key: o.key, list: o.list }))));
  if (!open.length || same(form)) return form;
  for (const { i, key, list } of open) for (const [v] of list) { const f = readForm({ ...raw, shapes: raw.shapes.map((q, n) => (n === i ? { ...q, [key]: v } : q)) }, s); if (f && same(f)) return f; }
  return form;
}
/** A form from somewhere else (a script, the browser's store) with all it needs; null: it is none */
export function whole(raw) {
  if (!raw || typeof raw !== 'object' || !raw.plate || typeof raw.plate !== 'object' || !Array.isArray(raw.shapes) || raw.shapes.length > 60) return null;
  const units = raw.units === 'mm' ? 'mm' : 'inch', texts = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([q, v]) => [q, String(v).slice(0, { text: 240, path: 12000, read: 1000 }[q] || 60)])), fonts = fontsOf(raw.fonts);
  const form = { units, from: raw.from === 'middle' ? 'middle' : 'corner', plate: { ...newForm(units).plate, r: '', ...texts(raw.plate) }, shapes: [], ...(Object.keys(fonts).length ? { fonts } : {}) };
  if (form.plate.form !== 'round' && !(form.plate.form === 'free' && nodesOf(form.plate.path))) form.plate.form = 'rect';
  const photo = photoOf(raw.photo);
  if (photo) form.photo = photo;
  for (const o of raw.shapes) {
    if (isOwn(o)) { const own = wholeOwn(o, texts); if (!own) return null; form.shapes.push(own); continue; }
    const row = o && o.kind === 'made' ? cleanRow(o.row) : null;
    if (!o || !(row || Object.hasOwn(KINDS, o.kind))) return null;
    const first = row ? newMade(form, row, { T: 1, mid: [0, 0] }) : newShape(o.kind, seenAs({ ...form, shapes: [] }, o)), said = texts(o), s = { ...first, ...said };
    // a choice there is no more: the first one there is
    for (const [key, list] of [['lay', ['one', 'row', 'grid', 'circle', 'corners']], ['type', ['drill', 'thread', 'ream', 'cbore', 'csink']], ['where', SIDES.map(([w]) => w)]]) if (key in first && !list.includes(s[key])) s[key] = list[0];
    for (const q of asks(form, s)) if (q.kind === 'pick' && !q.list.some(([v]) => v === s[q.key])) s[q.key] = q.list[0][0];
    // slim() leaves out what is empty: a field that may be empty and is not said was empty. What a new shape has there would be a hole or a corner that the part has not
    for (const q of asks(form, s)) if (q.none !== undefined && !(q.key in said)) s[q.key] = '';
    if (s.font === OWN) s.font = 'Sans';
    if (sideOf(s) === 'top') delete s.on;
    form.shapes.push(s);
  }
  return form;
}
/** a ready-made shape of a form as plain holes and pockets in its place, that can be changed one by one: {form: the new one, tight: lines that say what must be right}, or null: not this one */
export function takenApart(form, i) {
  if (isOwn(form.shapes[i])) { const got = apartOwn(form, i); return got && { form: { ...form, shapes: [...form.shapes.slice(0, i), ...got, ...form.shapes.slice(i + 1)] }, n: got.length, tight: [] }; }
  const it = look(form).all[i], got = it && it.ok && it.made && apartOf(form, it.s, it.made);
  if (!got) return null;
  const plain = { ...form, shapes: [] };
  return { form: { ...form, shapes: [...form.shapes.slice(0, i), ...got.shapes.map((s) => ({ ...newShape(s.kind, plain), ...s, ...(it.s.on ? { on: it.s.on } : {}) })), ...form.shapes.slice(i + 1)] }, n: got.shapes.length, tight: got.tight };
}
