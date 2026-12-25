// dxf_design.js - a part from a flat drawing: which closed loop is the plate, what the others are (holes, slots, pockets, or shapes
// carved with a V tool), what the drawing says of their depth, and the build123d script that makes them. The reading is in dxf.js
// (svg.js for a drawing program's), the page's side of it in next_dxf.js. No page here (tested with node --test).
//   plateOf(loopsOf(doc, unit), {outline, turn, rim}) -> the plate and its shapes in groups (alike and to be cut alike)
//   startWith(plate) -> what is asked about them, filled in as far as the drawing tells
//   wrongWith(plate, asked) -> what is still missing;  dxfScript(plate, asked, ...) -> the script;  readAgain(doc, script) -> back
import { usual } from '../usual.js';
import { far, halves, insideOf, lengthOf, loopsOf, plain, pointAt } from './dxf.js';
import { typedLength } from '../read-program/next_steps.js';
import { DRAWN_THREADS as THREADS } from '../holes/screw_sizes.js';

export { THREADS };

// ------------------------------------------------------------------ threads
/** The threads a round hole of this diameter (inches) may be meant for: drawn as its tap drill, or as the thread's outside.
 *  Those of the drawing's own kind (metric or not) come first */
export function threadsFor(dia, metric = false) {
  const near = (v, tol) => Math.abs(dia - v) < tol;
  const hits = [...THREADS.filter(([, , drill]) => near(drill, 0.0006)), ...THREADS.filter(([, outside]) => near(outside, 0.0006))].map(([name]) => name);
  return hits.sort((a, b) => (a[0] === 'M' === metric ? 0 : 1) - (b[0] === 'M' === metric ? 0 : 1));
}
/** the thread that is drawn as two circles of these diameters, or null */
function threadOf(outside, drill) {
  const off = (t) => Math.max(Math.abs(t[1] - outside), Math.abs(t[2] - drill)), best = THREADS.reduce((a, b) => (off(b) < off(a) ? b : a));
  return off(best) < 0.012 ? best[0] : null;
}
// the drills there are: 64ths, numbers and letters, tenths of a millimetre
const NUMBERS = [0.04, 0.041, 0.042, 0.043, 0.0465, 0.052, 0.055, 0.0595, 0.0635, 0.067, 0.07, 0.073, 0.076, 0.0785, 0.081, 0.082, 0.086, 0.089, 0.0935, 0.096, 0.098, 0.0995, 0.1015, 0.104, 0.1065, 0.11, 0.111, 0.113, 0.116, 0.12, 0.1285, 0.136, 0.1405, 0.144, 0.147, 0.1495, 0.152, 0.154, 0.157, 0.159, 0.161, 0.166, 0.1695, 0.173, 0.177, 0.18, 0.182, 0.185, 0.189, 0.191, 0.1935, 0.196, 0.199, 0.201, 0.204, 0.2055, 0.209, 0.213, 0.221, 0.228,
  0.234, 0.238, 0.242, 0.246, 0.25, 0.257, 0.261, 0.266, 0.272, 0.277, 0.281, 0.29, 0.295, 0.302, 0.316, 0.323, 0.332, 0.339, 0.348, 0.358, 0.368, 0.377, 0.386, 0.397, 0.404, 0.413];
export const isDrill = (d) => d <= 0.5005 && (NUMBERS.some((v) => Math.abs(v - d) < 0.0006) || Math.abs(d * 64 - Math.round(d * 64)) < 0.03 || Math.abs(d * 254 - Math.round(d * 254)) < 0.02);

// ------------------------------------------------------------------ what the names of layers and the notes say
const NUMBER = String.raw`(\d+\s+\d+\/\d+|\d+\/\d+|\d*[.,]\d+|\d+)`, UNIT = String.raw`\s*(MM|INCH(?:ES)?|IN\b|"|'')?`;
/** a number as written, with its unit when it has one, in the drawing's own; null: it is none */
function sizeIn(text, unit, units) {
  const v = typedLength(text);
  if (!(v > 0)) return null;
  const is = !unit ? units : unit === 'MM' ? 'mm' : 'inch';
  return is === units ? v : is === 'mm' ? v / 25.4 : v * 25.4;
}
/** What a layer's name says of the depth: {through}, {depth} in the drawing's units, {deep: true} (some depth, not which one),
 *  {tap: true}; {} when it says nothing. dia: the hole's own size, which is no depth */
export function layerSays(layer, units, dia = 0) {
  const s = String(layer).toUpperCase().replace(/_/g, ' ').trim(), out = {};
  if (/\bTAP(PED|S)?\b|\bTHREAD/.test(s)) out.tap = true;
  if (/\bTHR(U|OUGH)\b/.test(s)) return { ...out, through: true };
  // POCKET 0.25 is a depth, POCKET 2 is the second one
  const exact = String.raw`(\d+\s+\d+\/\d+|\d+\/\d+|\d*[.,]\d+|\d+(?=\s*(?:MM|IN\b|INCH|")))`;
  for (const [is, n, u] of [
    [new RegExp(String.raw`(?:DEEP|DEPTH|\bDP|\bZ)\s*[:=]?\s*-?\s*${NUMBER}${UNIT}`), 1, 2],
    [new RegExp(String.raw`${NUMBER}${UNIT}\s*-?\s*(?:DEEP|DEPTH|DP\b)`), 1, 2],
    [new RegExp(String.raw`(?:POCKETS?|PKT|RECESS|STEP|MILL|SLOTS?|C ?-?BORE|COUNTERBORE|ENGRAVE|CUT)\s*[:=-]?\s*${exact}${UNIT}`), 1, 2],
  ]) {
    const m = is.exec(s), v = m && sizeIn(m[n], m[u], units);
    if (v && Math.abs(v - dia) > 1e-6) return { ...out, depth: v };
  }
  if (/\b(POCKETS?|PKT|RECESS|C ?-?BORE|COUNTERBORE|ENGRAV\w*|BLIND)\b/.test(s)) out.deep = true;
  return out;
}
/** the thickness of the plate and its material as the drawing's notes or the outline's layer have them: {thickness, material} */
export function notesSay(texts, layer, units) {
  const out = { thickness: null, material: '' };
  for (const text of [...texts, String(layer).replace(/_/g, ' ')]) {
    const s = String(text).toUpperCase();
    const m = new RegExp(String.raw`${NUMBER}${UNIT}\s*(?:THK|THICK)`).exec(s) || new RegExp(String.raw`(?:THK|THICK(?:NESS)?|\bT)\s*[:=]\s*${NUMBER}${UNIT}`).exec(s) || new RegExp(String.raw`(?:THK|THICK(?:NESS)?)\s*-?\s*${NUMBER}${UNIT}`).exec(s);
    if (m && !out.thickness) out.thickness = sizeIn(m[1], m[2], units);
    if (/\bMAT(ERIA)?L\b/.test(s) && !out.material) out.material = String(text).replace(/^[^]*?MAT(ERIA)?L\s*[:=.-]?/i, '').split('\n')[0].trim().slice(0, 60);
  }
  const own = layerSays(layer, units);
  if (!out.thickness && own.depth) out.thickness = own.depth;
  return out;
}

// ------------------------------------------------------------------ what a loop is
/** A loop as {kind: 'circle' | 'rect' | 'slot' | 'shape', at: its middle, ...}: circle {d}; rect {w, h, r, angle}, r its corners;
 *  slot {w: overall, h, angle}; shape {w, h: the room it takes, pieces} */
export function figureOf(loop, per) {
  const tol = 0.0006 * per, s = loop.pieces, [x0, y0, x1, y1] = loop.box;
  if (loop.round) return { kind: 'circle', at: loop.round.c, d: 2 * loop.round.r };
  const shape = { kind: 'shape', at: [(x0 + x1) / 2, (y0 + y1) / 2], w: x1 - x0, h: y1 - y0, pieces: s };
  const lines = s.filter((q) => !q.c), arcs = s.filter((q) => q.c);
  if (lines.length !== (arcs.length === 2 ? 2 : 4) || ![0, 2, 4].includes(arcs.length)) return shape;
  const way = lines.map((q) => [q.b[0] - q.a[0], q.b[1] - q.a[1]]), len = lines.map(lengthOf);
  const cross = (u, v) => u[0] * v[1] - u[1] * v[0], dot = (u, v) => u[0] * v[0] + u[1] * v[1];
  const half = lines.length / 2;
  // opposite sides alike, neighbours square
  if (!way.slice(0, half).every((u, i) => far(u, [-way[i + half][0], -way[i + half][1]]) < 2 * tol)) return shape;
  if (half === 2 && Math.abs(dot(way[0], way[1])) > 2 * tol * Math.max(len[0], len[1])) return shape;
  const turn = (u) => Math.atan2(u[1], u[0]) * 180 / Math.PI;
  if (arcs.length === 2) {
    const [a, b] = arcs;
    if (s[0].c === s[1].c || !!s[0].c === !!s[1].c || arcs.some((q) => Math.abs(q.w - Math.PI) > 0.004) || Math.abs(a.r - b.r) > tol) return shape;
    let angle = turn(way[0]);
    angle = angle > 90.002 ? angle - 180 : angle <= -89.998 ? angle + 180 : angle;
    return { kind: 'slot', at: [(a.c[0] + b.c[0]) / 2, (a.c[1] + b.c[1]) / 2], w: len[0] + a.r + b.r, h: a.r + b.r, angle: level(angle) };
  }
  let r = 0;
  if (arcs.length) {
    r = arcs.reduce((n, q) => n + q.r, 0) / 4;
    if (s.some((q, i) => !!q.c === !!s[(i + 1) % 8].c) || arcs.some((q) => Math.abs(q.r - r) > tol || Math.abs(q.w - Math.PI / 2) > 0.004) || cross(way[0], way[1]) < 0) return shape;
  }
  let angle = turn(way[0]), [w, h] = [len[0] + 2 * r, len[1] + 2 * r];
  const quarter = Math.round(angle / 90);
  angle -= 90 * quarter;
  if (quarter % 2) [w, h] = [h, w];
  const mid = (arcs.length ? arcs.map((q) => q.c) : lines.map((q) => q.a)).reduce((n, p) => [n[0] + p[0] / 4, n[1] + p[1] / 4], [0, 0]);
  return { kind: 'rect', at: mid, w, h, r, angle: level(angle) };
}
const level = (a) => (Math.abs(a) < 0.004 ? 0 : Math.abs(a - 90) < 0.004 ? 90 : a);
/** whether two figures are the same but for their place */
function alike(a, b, per) {
  const tol = 0.0004 * per;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'circle') return Math.abs(a.d - b.d) < tol;
  if (Math.abs(a.w - b.w) > tol || Math.abs(a.h - b.h) > tol) return false;
  if (a.kind !== 'shape') return Math.abs((a.r || 0) - (b.r || 0)) < tol && Math.abs(a.angle - b.angle) < 0.004;
  if (a.pieces.length !== b.pieces.length || a.pieces.length > 400) return false;
  const d = [b.at[0] - a.at[0], b.at[1] - a.at[1]], put = (p) => [p[0] + d[0], p[1] + d[1]], n = a.pieces.length;
  const k = b.pieces.findIndex((q) => far(q.a, put(a.pieces[0].a)) < 2 * tol);
  return k >= 0 && a.pieces.every((q, i) => { const t = b.pieces[(k + i) % n]; return !q.c === !t.c && far(put(q.b), t.b) < 2 * tol && far(put(pointAt(q, 0.5)), pointAt(t, 0.5)) < 2 * tol; });
}

// ------------------------------------------------------------------ which loop lies in which
function nest(loops, per) {
  const tol = 0.0014 * per, order = loops.map((_l, i) => i).sort((a, b) => loops[b].area - loops[a].area);
  const looks = loops.map((l) => { const all = [...l.pts, ...l.pieces.map((s) => pointAt(s, 0.5))], n = Math.ceil(all.length / 40); return all.filter((_p, i) => i % n === 0); });
  const lies = (i, j) => {          // i in j: 1 all of it, 0.5 a part of it, 0 not
    const [a, b] = [loops[i].box, loops[j].box];
    if (a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]) return 0;
    const at = looks[i].map((p) => insideOf(loops[j].pts, p, tol));
    return at.every((v) => v > 0) ? 1 : at.includes(1) || (at.includes(0) && looks[j].some((p) => insideOf(loops[i].pts, p, tol) === 1)) ? 0.5 : 0;
  };
  const parent = loops.map(() => -1);
  order.forEach((i, k) => { for (let q = k - 1; q >= 0; q -= 1) if (loops[order[q]].area > loops[i].area * 1.000001 && lies(i, order[q]) === 1) { parent[i] = order[q]; break; } });
  return { order, parent, lies };
}
const SHEETS = [[11, 8.5], [17, 11], [22, 17], [34, 22], [44, 34], [297 / 25.4, 210 / 25.4], [420 / 25.4, 297 / 25.4], [594 / 25.4, 420 / 25.4], [841 / 25.4, 594 / 25.4]];
/** the frame of a drawing sheet: a plain rectangle a little smaller than a sheet of paper, with notes and more than one thing in it */
function isFrame(loop, inside, texts, per) {
  const f = figureOf(loop, per);
  if (f.kind !== 'rect' || f.r || f.angle || texts < 3 || inside < 2) return false;
  const [w, h] = [Math.max(f.w, f.h) / per, Math.min(f.w, f.h) / per];
  return SHEETS.some(([a, b]) => w <= a + 0.05 && w > a - 1.7 && h <= b + 0.05 && h > b - 1.7);
}

/** a size as it is shown: 0.257, 2 */
export const sizeText = (v, per) => String(+v.toFixed(per > 1 ? 2 : 4));
const KIND = { circle: ['hole', 'Hole', 'holes'], slot: ['slot', 'Slot', 'slots'], rect: ['pocket', 'Pocket', 'pockets'], shape: ['pocket', 'Pocket', 'pockets'], area: ['area', 'Area', 'areas'], set: ['shapes', 'Shape', 'shapes'] };
/** outlines that are not in the drawing: a rectangle round all that is, and the page of a drawing program */
export const ROUND = -1, PAGE = -2;
const MIXED = 4;                       // more kinds of filled shapes than this are asked about together, those of a colour
/** how deep a carved shape gets at most until somebody says something else, as it is typed */
export const carveDepth = (units) => (units === 'mm' ? '3' : '0.125');
/** the same of a line that is engraved; and the deepest that is, in inches */
export const lineDepth = (units) => (units === 'mm' ? '0.13' : '0.005');
const LINE_MOST = 0.05;
/** loose pieces as lines that go on for as long as they can: [[piece, ...]], each piece from where the one before it ends */
function inRuns(pieces, near) {
  const nodes = [], nodeAt = (p) => { let n = nodes.findIndex((q) => far(p, q.p) <= near); if (n < 0) n = nodes.push({ p, on: [] }) - 1; return nodes[n]; }, turned = (s) => ({ ...s, a: s.b, b: s.a, ...(s.c ? { w: -s.w } : {}) });
  const all = pieces.map((s) => { const e = { s, from: nodeAt(s.a), to: nodeAt(s.b), done: false }; e.from.on.push(e); if (e.to !== e.from) e.to.on.push(e); return e; }), out = [];
  const walk = (n, e) => { const run = []; for (; e; e = n.on.find((q) => !q.done)) { e.done = true; const there = e.from === n; run.push(there ? e.s : turned(e.s)); n = there ? e.to : e.from; } out.push(run); };
  for (const n of nodes) if (n.on.length % 2) for (const e of n.on) if (!e.done) walk(n, e);
  for (const e of all) if (!e.done) walk(e.from, e);
  return out;
}

/** the outline that is drawn round all shapes: at least rim from them, its sides full quarters of an inch or 5 mm */
function roundAll(loops, per, rim) {
  const b = loops.reduce((q, l) => [Math.min(q[0], l.box[0]), Math.min(q[1], l.box[1]), Math.max(q[2], l.box[2]), Math.max(q[3], l.box[3])], [Infinity, Infinity, -Infinity, -Infinity]), step = per > 1 ? 5 : 0.25;
  const [w, h] = [b[2] - b[0], b[3] - b[1]].map((v) => Math.ceil((v + 2 * rim) / step - 1e-6) * step), [x, y] = [(b[0] + b[2] - w) / 2, (b[1] + b[3] - h) / 2];
  return frameAt(x, y, x + w, y + h);
}
const frameAt = (x0, y0, x1, y1) => { const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; return { round: null, pieces: pts.map((a, i) => ({ a, b: pts[(i + 1) % 4] })), area: (x1 - x0) * (y1 - y0), box: [x0, y0, x1, y1], pts, layer: '', z: null, within: false }; };

/** The plate in a drawing's loops (loopsOf()), the numbers turned by quarters and moved so that its left front corner is X0 Y0;
 *  they stay as drawn when the drawing's own zero lies on the plate.
 *  {units, per, unit, outline: which loop, ROUND or PAGE, outlines: [[which, words]] to choose from, turn, rim: round all that is drawn (ROUND), moved, size, figure, pts, groups, notes, says}
 *  A group: {name, kind, label, count, figure, at: [points], loops, ways: [[key, words]], way, depth, host: the group it lies in}. The figure of filled shapes
 *  that are asked about together is of kind 'set' */
export function plateOf(flat, { outline = null, turn = null, rim = null } = {}) {
  const { per, units, unit } = flat, drawn = flat.loops, notes = [...flat.notes], say = (text, warn = false) => notes.push({ text, warn });
  const place = (p) => `X${sizeText(p[0], per)} Y${sizeText(p[1], per)}`;
  if (!drawn.length) {
    const o = [...flat.open].sort((a, b) => b.length - a.length)[0];
    if (flat.cut) throw new Error(`The file is damaged at line ${flat.cut}, and what comes before that makes no part`);
    if (flat.crossed.length) throw new Error(`The outline crosses itself at ${place(flat.crossed[0].at)}: put that right in the CAD program`);
    throw new Error(o ? `No outline in it is closed: ${far(o.from, o.to) < 1e-6 ? `there is only a loose line at ${place(o.from)}` : `the longest line ends at ${place(o.from)} and at ${place(o.to)}`}. Close it in the CAD program` : 'There is nothing drawn in it that could be a part: no lines, arcs or circles');
  }
  let loops = drawn, { order, parent, lies } = nest(loops, per), kids;
  const family = () => { kids = loops.map(() => []); parent.forEach((p, i) => { if (p >= 0) kids[p].push(i); }); };
  family();
  const tops = order.filter((i) => parent[i] < 0), frame = isFrame(loops[tops[0]], kids[tops[0]].length, flat.texts.length, per);
  const could = [...(frame ? kids[tops[0]].filter((i) => !loops[i].within).sort((a, b) => loops[b].area - loops[a].area) : []), ...tops, ...order.filter((i) => parent[i] >= 0 && !loops[i].within && kids[i].length && !(frame && parent[i] === tops[0]))].slice(0, 12);
  // several filled shapes and nothing round them, or some in the empty middle of another, as in a logo: they are put on a plate
  const inMiddle = () => drawn.some((l, i) => { let p = parent[i]; while (p >= 0 && drawn[p].ink) p = parent[p]; return l.ink && p >= 0 && drawn[p].ink === ''; });
  // (what is only white, as the paper behind a logo, does not count for how big it is)
  const { svg = false, page = null } = flat, inked = drawn.some((l) => l.ink) ? drawn.filter((l) => l.ink !== '') : drawn, big = inked.reduce((a, b) => (b.area > a.area ? b : a)).box, biggest = Math.max(big[2] - big[0], big[3] - big[1]);
  const mayBe = [...(svg || tops.length > 1 ? [ROUND] : []), ...(page && drawn.every((l) => l.box[0] > -1e-3 * per && l.box[1] > -1e-3 * per && l.box[2] < page[0] + 1e-3 * per && l.box[3] < page[1] + 1e-3 * per) ? [PAGE] : [])];
  const logo = svg && !!drawn[tops[0]].ink && (tops.length > 1 || inMiddle());
  if (outline === null && logo) outline = ROUND;
  rim = rim ?? Number((Math.ceil(Math.max(0.25, 0.06 * biggest / per) * 8) / 8 * (per > 1 ? 24 : 1)).toFixed(3));
  const made = mayBe.includes(outline);
  if (made) { loops = [...drawn, outline === ROUND ? roundAll(inked, per, rim) : frameAt(0, 0, ...page)]; ({ order, parent, lies } = nest(loops, per)); family(); }
  const plate = made ? drawn.length : could.includes(outline) ? outline : could[0], P = loops[plate], which = made ? outline : plate;
  const words = (i) => { const f = figureOf(loops[i], per), b = loops[i].box; return `${f.kind === 'circle' ? `\u2300${sizeText(f.d, per)}` : `${sizeText(b[2] - b[0], per)} \u00d7 ${sizeText(b[3] - b[1], per)}`} at ${place([b[0], b[1]])}`; };
  const knot = flat.crossed.find((q) => q.area > P.area);
  if (knot) throw new Error(`The biggest outline crosses itself at ${place(knot.at)}: put that right in the CAD program`);
  if (made) say(outline === ROUND ? 'The plate is not in the drawing: a rectangle round all that is' : 'The plate is as big as the page of the drawing');
  else if (tops.length > 1 && !frame) say(`The drawing has ${tops.length} separate outlines. The part is ${plate === tops[0] ? 'the biggest' : 'the one that was chosen'}: only what lies in it is made`);
  if (frame && plate !== tops[0]) say('The frame of the drawing sheet is left out');

  // the long side goes along the vise
  const wide = P.box[2] - P.box[0], high = P.box[3] - P.box[1];
  turn = turn === null ? (high > wide * 1.02 ? 90 : 0) : turn;
  const [co, si] = [[1, 0], [0, 1], [-1, 0], [0, -1]][((Math.round(turn / 90) % 4) + 4) % 4];
  const spin = (p) => [co * p[0] - si * p[1], si * p[0] + co * p[1]];
  const corners = [spin(P.box.slice(0, 2)), spin(P.box.slice(2))], low = [0, 1].map((k) => Math.min(corners[0][k], corners[1][k])), top = [0, 1].map((k) => Math.max(corners[0][k], corners[1][k]));
  const slack = 0.002 * per, stays = low.every((v) => v <= slack) && top.every((v) => v >= -slack);
  const move = stays ? [0, 0] : low, put = (p) => { const q = spin(p); return [q[0] - move[0], q[1] - move[1]]; };
  const piece = (s) => ({ ...s, a: put(s.a), b: put(s.b), ...(s.c ? { c: put(s.c), m: put(s.m) } : {}) });
  const placed = (l) => {
    const c = [put(l.box.slice(0, 2)), put(l.box.slice(2))];
    return { ...l, round: l.round && { c: put(l.round.c), r: l.round.r }, pieces: l.pieces.map(piece), pts: l.pts.map(put),
      box: [Math.min(c[0][0], c[1][0]), Math.min(c[0][1], c[1][1]), Math.max(c[0][0], c[1][0]), Math.max(c[0][1], c[1][1])] };
  };

  // what is in it, or over its edge
  const isIn = (i) => { for (let q = parent[i]; q >= 0; q = parent[q]) if (q === plate) return true; return false; };
  const above = new Set(); for (let q = parent[plate]; q >= 0; q = parent[q]) above.add(q);
  const mine = order.filter((i) => i !== plate && !above.has(i) && (isIn(i) || (!loops[i].within && loops[i].area < P.area && lies(i, plate) === 0.5)));
  const over = mine.filter((i) => !isIn(i));
  if (over.length) say(`${over.length === 1 ? 'One shape runs' : `${over.length} shapes run`} out over the edge of the plate, at ${over.slice(0, 3).map((i) => place(put([(loops[i].box[0] + loops[i].box[2]) / 2, (loops[i].box[1] + loops[i].box[3]) / 2]))).join(' and ')}`);
  const of = new Map(), list = [];
  // a screw thread is drawn as two circles, or a circle and most of another one: the outside is no edge of the part
  const threaded = new Map(), dropped = new Set(), hung = new Set();
  const thread = (outside, i) => threadOf(outside / per, 2 * loops[i].round.r / per);
  for (const o of flat.open) {
    const s = o.pieces.length === 1 && o.pieces[0];
    if (!s || !s.c || Math.abs(s.w) < 3.6) continue;
    const i = mine.find((q) => loops[q].round && far(loops[q].round.c, s.c) < 0.01 * per && loops[q].round.r < s.r);
    if (i !== undefined) { hung.add(o); const t = thread(2 * s.r, i); if (t) threaded.set(i, t); }
  }
  for (const i of mine) {
    if (!loops[i].round || kids[i].length !== 1 || !loops[kids[i][0]].round) continue;
    const k = kids[i][0], t = far(loops[k].round.c, loops[i].round.c) < 0.002 * per && thread(2 * loops[i].round.r, k);
    if (t) { dropped.add(i); threaded.set(k, t); }
  }
  if (threaded.size) say(`${threaded.size === 1 ? 'A hole is' : `${threaded.size} holes are`} drawn as threaded`);
  // the shapes of a drawing program: which are meant to be cut is what is filled. Only round ones: those are holes
  const dots = mine.every((i) => !loops[i].ink || loops[i].round), hues = new Set();
  const seen = (l, ink, inCut) => (inCut ? (l.ink === ink && l.ink ? 'leave' : 'stays') : l.ink ? (l.ink === ink ? 'leave' : dots ? 'through' : 'carve') : P.ink && ink === P.ink ? 'through' : 'leave');
  const kinds = []; for (const i of mine) if (loops[i].ink) { const f = figureOf(loops[i], per); if (kinds.length <= MIXED && !kinds.some((q) => alike(q, f, per))) kinds.push(f); hues.add(loops[i].ink); }
  // (those that lie half over one another are one shape to look at: they are asked about, and carved, as one)
  const filled = mine.filter((i) => loops[i].ink), mix = kinds.length > MIXED || filled.some((i, k) => filled.slice(0, k).some((j) => loops[i].ink === loops[j].ink && lies(i, j) === 0.5));
  const hosts = (i) => { let p = parent[i]; while (p >= 0 && p !== plate && (dropped.has(p) || loops[p].within)) p = parent[p]; return over.includes(i) ? plate : p; };
  for (const i of mine) {              // from the biggest to the smallest: what it lies in is known already
    if (dropped.has(i)) continue;
    const l = placed(loops[i]), figure = figureOf(l, per), dia = figure.kind === 'circle' ? figure.d : 0;
    const host = hosts(i), around = host === plate ? null : of.get(host), inCut = !!around && !around.solid;
    const inner = kids[i].filter((k) => !loops[k].within && !dropped.has(k)), said = layerSays(l.layer, units, dia);
    const deeper = l.z !== null && P.z !== null && P.z - l.z > 0.002 * per ? P.z - l.z : 0;
    const threads = dia ? [...new Set([...(threaded.has(i) ? [threaded.get(i)] : []), ...threadsFor(dia / per, units === 'mm')])] : [];
    const bore = dia && inner.length === 1 && loops[inner[0]].round && far(loops[inner[0]].round.c, loops[i].round.c) < 0.002 * per ? 2 * loops[inner[0]].round.r : 0;
    let way = 'through', depth = '';
    if (l.within) way = 'leave';
    else if (threads.length && (threaded.has(i) || said.tap)) way = said.depth || deeper ? `tapd:${threads[0]}` : `tap:${threads[0]}`;
    else if (said.through) way = 'through';
    else if (said.depth || deeper) way = 'depth';
    else if (l.ink !== undefined) way = seen(l, around ? around.l.ink : P.ink, inCut);
    else if (inCut) way = dia && !(around.d && dia / around.d > 0.8) ? 'through' : 'stays';
    else if (inner.length || said.deep) way = 'depth';
    if (way === 'depth' || way.startsWith('tapd')) depth = said.depth || deeper ? sizeText(said.depth || deeper, per) : '';
    else if (way === 'carve') depth = carveDepth(units);
    const set = mix && l.ink !== undefined && ['carve', 'stays', 'leave'].includes(way) ? l.ink || 'none' : '';
    const it = { i, l, figure, way, depth, threads, bore, inCut, within: l.within, host: around ? around.group : null, solid: way === 'stays' || (way === 'leave' && !inCut), d: dia };
    of.set(i, it);
    let g = set ? list.find((q) => q.set === set && q.way === way && q.host === it.host && q.inCut === inCut) : list.find((q) => !q.set && q.way === way && q.depth === depth && Math.abs(q.bore - bore) < 0.0004 * per && q.within === it.within && q.inCut === inCut && q.host === it.host && alike(q.figure, figure, per));
    if (!g) { g = { figure: set ? { kind: 'set', at: [0, 0] } : figure, way, depth, threads: set ? [] : threads, bore: set ? 0 : bore, inCut, within: it.within, host: it.host, set, loops: [], at: [] }; list.push(g); }
    it.group = g;
    g.loops.push(l);
    g.at.push(set ? [0, 0] : figure.at);
  }
  // names: hole, or hole_1 and hole_2 when there is more than one kind
  const kindOf = (g) => KIND[g.within ? 'area' : g.figure.kind], number = new Map(), total = new Map();
  list.sort((a, b) => (a.figure.kind === 'circle') - (b.figure.kind === 'circle') || a.within - b.within || 0);
  for (const g of list) total.set(kindOf(g)[0], (total.get(kindOf(g)[0]) || 0) + 1);
  for (const g of list) {
    const [name, one, more] = kindOf(g), f = g.figure, n = g.at.length, k = (number.get(name) || 0) + 1;
    number.set(name, k);
    g.name = total.get(name) > 1 ? `${name}_${k}` : name;
    g.kind = name;
    g.count = n;
    g.label = f.kind === 'set' ? `${n} ${n > 1 ? 'shapes' : 'shape'}${g.host && g.way !== 'carve' ? ' in them' : hues.size > 1 && g.set !== 'none' ? `, ${g.set === '#000000' ? 'black' : g.set}` : ''}` : `${n > 1 ? `${n} ${more}` : one} ${f.kind === 'circle' ? `\u2300${sizeText(f.d, per)}` : `${sizeText(f.w, per)} \u00d7 ${sizeText(f.h, per)}${f.r ? ` R${sizeText(f.r, per)}` : ''}`}${g.bore ? ` round \u2300${sizeText(g.bore, per)}` : ''}`;
    g.ways = [['through', 'Through'], ['depth', 'Depth'], ...(g.within ? [] : [['carve', 'Carved with a V tool']]), ...(g.host || g.within ? [] : [['line', 'Engraved along its line']]),
      ...(g.bore ? [[`sink:${units === 'mm' ? 90 : 82}`, `Countersink ${units === 'mm' ? 90 : 82}\u00b0`], [`sink:${units === 'mm' ? 82 : 90}`, `Countersink ${units === 'mm' ? 82 : 90}\u00b0`]] : []),
      ...g.threads.flatMap((t) => [[`tap:${t}`, `Thread ${t}`], [`tapd:${t}`, `Thread ${t}, depth`]]),
      ...(g.host ? [['stays', 'Stays, as high as the plate']] : []), ['leave', g.within ? 'Like the rest' : 'Not cut']];
    g.at.sort((a, b) => (Math.abs(a[1] - b[1]) > 0.002 * per ? a[1] - b[1] : a[0] - b[0]));
  }
  const lost = flat.open.filter((o) => !hung.has(o)), near = lost.filter((o) => [o.from, o.to].some((p) => insideOf(P.pts, p, 0.0014 * per) > 0));
  if (near.length) { const o = near.reduce((a, b) => (b.length > a.length ? b : a)); say(`${near.length === 1 ? 'A line that ends in nothing is' : `${near.length} lines that end in nothing are`} left out: ${near.length === 1 ? '' : 'the longest '}from ${place(put(o.from))} to ${place(put(o.to))}`, true); notes[notes.length - 1].lines = true; }
  // those that lie on the plate can be engraved
  const on = near.filter((o) => o.pieces.every((s) => [0, 0.25, 0.5, 0.75, 1].every((t) => insideOf(P.pts, pointAt(s, t), 0.0014 * per) === 1)));
  if (on.length) list.push({ name: 'lines', kind: 'lines', label: `${on.length} loose ${on.length === 1 ? 'line' : 'lines'}`, count: on.length, figure: { kind: 'lines', at: [0, 0] }, at: [[0, 0]], loops: [], runs: inRuns(on.flatMap((o) => o.pieces), 0.0008 * per).map((r) => r.map(piece)), way: 'leave', depth: '', threads: [], bore: 0, inCut: false, within: false, host: null, set: '',
    ways: [['leave', 'Not cut'], ['line', 'Engraved']] });
  if (lost.length > near.length) say(`${lost.length - near.length} loose ${lost.length - near.length === 1 ? 'line' : 'lines'} outside the part left out`);
  const body = placed(P);
  return { units, unit, per, svg, scale: flat.scale ?? 1, width: inked.reduce((m, l) => Math.max(m, l.box[2]), -Infinity) - inked.reduce((m, l) => Math.min(m, l.box[0]), Infinity), outline: which, rim: which === ROUND ? rim : null,
    outlines: [...(logo ? [] : could.map((i) => [i, words(i)])), ...mayBe.map((i) => [i, i === ROUND ? 'A plate round all of it' : `The page, ${sizeText(page[0], per)} \u00d7 ${sizeText(page[1], per)}`]), ...(logo ? could.slice(0, 5).map((i) => [i, words(i)]) : [])], turn, moved: !stays, size: [body.box[2] - body.box[0], body.box[3] - body.box[1]], box: body.box, figure: figureOf(body, per), loop: body, groups: list, notes: notes.sort((a, b) => b.warn - a.warn), says: notesSay(flat.texts, P.layer, units) };
}

// ------------------------------------------------------------------ what is asked
/** how deep, where nobody has said it; g: the group, whose floor lies under that of the pocket it is in; ways: what is said so far */
export function usualDeep(plate, g = null, ways = {}) {
  const own = usual('flat', plate.units === 'mm' ? 'deep_mm' : 'deep_inch'), host = g && g.host && ways[g.host.name], over = host && hasDepth(host.way) ? typedLength(host.depth || '') : 0;
  return over > 0 ? String(+(over + typedLength(own)).toFixed(4)) : own;
}
/** What is asked about a plate, as the drawing has it: {thickness, ways: {name: {way, depth}}}; numbers are texts, as typed. taken: the drawing doesn't say it, and it is the usual one.
 *  before: what was answered for the same drawing a moment ago (in another unit or turned) */
export function startWith(plate, before = null) {
  const ways = {};
  for (const g of plate.groups) {
    const was = before && before.ways[g.name];
    ways[g.name] = was && g.ways.some(([w]) => w === was.way) ? { ...was } : g.way === 'depth' && !g.depth ? { way: g.way, depth: usualDeep(plate, g, ways), taken: true } : { way: g.way, depth: g.depth };
  }
  // (a drawing that doesn't say how thick it is: the usual thickness, and that it was taken)
  const was = before && before.thickness, says = plate.says.thickness ? sizeText(plate.says.thickness, plate.per) : '', taken = !says && (!was || !!before.taken);
  return { thickness: was || says || usual('flat', plate.units === 'mm' ? 'mm' : 'inch'), ways, ...(taken ? { taken } : {}) };
}
export const hasDepth = (way) => way === 'depth' || way === 'carve' || way === 'line' || way.startsWith('tapd:');
/** the answers as numbers: {thickness, ways: {name: {how: 'through' | 'depth' | 'carve' | 'line' | 'tap' | 'sink' | 'stays' | 'leave', depth: null for
 *  through (of what is carved: the most there is), thread, angle}}} */
function answers(plate, asked) {
  const thickness = typedLength(asked.thickness || ''), ways = {};
  for (const g of plate.groups) {
    const { way, depth } = asked.ways[g.name] || { way: g.way, depth: g.depth }, [how, what] = way.split(':');
    const d = hasDepth(way) ? typedLength(depth || '') : null;
    ways[g.name] = { how: how === 'tapd' ? 'tap' : how === 'depth' && d >= thickness ? 'through' : how, asked: hasDepth(way), depth: d !== null && d >= thickness && how !== 'carve' && how !== 'line' ? null : d, typed: d, thread: how.startsWith('tap') ? what : '', angle: how === 'sink' ? Number(what) : 0 };
  }
  return { thickness, ways };
}
const low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
/** what is still missing or can't be, in words; [] when the part can be made */
export function wrongWith(plate, asked) {
  const { thickness, ways } = answers(plate, asked), out = [];
  if (!(thickness > 0)) out.push('Type how thick the plate is');
  for (const g of plate.groups) {
    const w = ways[g.name], host = g.host && ways[g.host.name];
    const label = low(g.label), round = host && low(g.host.label);
    if (w.how === 'carve') {
      if (!(w.typed > 0)) { out.push(`Type how deep the V tool may go at most in the ${label}, such as ${carveDepth(plate.units)}`); continue; }
      if (thickness > 0 && w.typed > thickness - 0.01 * plate.per) out.push(`The V tool would come out under the ${label}: it must go less deep than the plate is thick`);
    } else if (w.how === 'line') {
      if (!(w.typed > 0)) out.push(`Type how deep the ${label} ${g.count > 1 ? 'are' : 'is'} engraved, such as ${lineDepth(plate.units)}`);
      else if (w.typed > Math.min(LINE_MOST * plate.per, thickness > 0 ? thickness / 2 : Infinity)) out.push(`Engraving is a fine line: the ${label} can be ${sizeText(LINE_MOST * plate.per, plate.per)} deep at most`);
      continue;
    } else if (w.asked && !(w.typed > 0)) out.push(`Type how deep the ${label} ${g.count > 1 ? 'are' : 'is'}, or choose Through`);
    if (!host || !(thickness > 0)) continue;
    const cut = host.how === 'through' || host.how === 'depth';
    if (w.how === 'stays' && host.how === 'through') out.push(`The ${label} can't stay: what it stands in, the ${round}, goes right through the plate`);
    if ((w.how === 'depth' || w.how === 'carve' || (w.how === 'tap' && w.depth)) && cut && (host.how === 'through' || (host.depth && w.depth <= host.depth + 1e-9))) out.push(`The ${label} must go deeper than the ${round} round ${g.count > 1 ? 'them' : 'it'}: depths count from the top of the plate`);
  }
  return out;
}

// ------------------------------------------------------------------ the script
/** The part as a build123d script, its sizes by name at the top. origin: as in stepScript() of step_design.js */
export function dxfScript(plate, asked, { name = 'drawing.dxf', origin = 'corner' } = {}) {
  const { per, units, figure: P } = plate, { thickness, ways } = answers(plate, asked);
  const n = (v, more = 0) => String(+v.toFixed((per > 1 ? 4 : 5) + more) + 0), pt = (p, more = 0) => `(${n(p[0], more)}, ${n(p[1], more)})`;
  const sizes = [], where = [], body = [], how = [];
  const section = (title, rows) => sizes.push(`# ${title}`, ...rows.map(([k, v, what]) => `${`${k} = ${typeof v === 'number' ? n(v) : v}`.padEnd(24)}# ${what}`), '');
  const list = (head, items, tail) => {          // lines no longer than they can be read
    const out = [];
    let row = '';
    for (const x of items) { if (row && row.length + x.length > 108) { out.push(row); row = ''; } row += (row ? ' ' : '') + x + ','; }
    out.push(row);
    return out.length === 1 && head.length + row.length < 116 ? [`${head}${row.replace(/,$/, '')}${tail}`] : [head, ...out.map((r) => `    ${r}`), tail];
  };
  /** a loop as a face; a drawing program's have many curves: those are written short (drawn_face() in mill.py) */
  const face = (pieces, at) => (plate.svg ? ['drawn_face([', shortOf(pieces, at, per, (v) => n(v, 1)), '])'] : ['make_face([', outlineOf(pieces, at, per, (p) => pt(p, 1)), '])']);
  /** the sketch of a figure at X0 Y0, or where it is when it is drawn point by point */
  const sketch = (f, id, loop, at) => {
    const spin = f.angle ? `Rot(0, 0, ${n(f.angle)}) * ` : '';
    if (f.kind === 'circle') return `Circle(${id('d')} / 2)`;
    if (f.kind === 'slot') return `${spin}SlotOverall(${id('w')}, ${id('h')})`;
    if (f.kind === 'set') {
      where.push(`${id('')} = [`);
      for (const l of loop) where.push(...(l.round ? [`Pos${pt(l.round.c, 1)} * Circle(${n(l.round.r, 1)}),`] : list(...face(l.pieces, at).map((q, i) => (i === 2 ? `${q},` : q)))).map((s) => `    ${s}`));
      where.push(']');
      return id('');
    }
    if (f.kind === 'rect') return `${spin}${f.r ? `RectangleRounded(${id('w')}, ${id('h')}, ${id('r')})` : `Rectangle(${id('w')}, ${id('h')})`}`;
    const [head, them, tail] = face(loop.pieces, at);
    where.push(...list(`${id('')} = ${head}`, them, tail));
    return id('');
  };
  const rows = (f, id) => (f.kind === 'circle' ? [[id('d'), f.d, 'Diameter']] : f.kind === 'shape' || f.kind === 'set' ? [] : [[id('w'), f.w, f.kind === 'slot' ? 'Length, overall' : 'Length'], [id('h'), f.h, 'Width'], ...(f.r ? [[id('r'), f.r, 'Corner radius']] : [])]);

  // the plate
  const own = (k) => ({ d: 'diameter', w: 'length', h: 'width', r: 'corner', '': 'outline' }[k]);
  section('Plate', [...rows(P, own), ['thickness', thickness, 'Thickness']]);
  const s0 = sketch(P, own, plate.loop, [0, 0]);
  if (P.kind === 'shape') body.push(`part = extrude(${s0}, -thickness)`);
  else if (P.kind === 'rect' && !P.angle) {
    const at = [plate.box[0], plate.box[1]].map((v) => n(v));
    body.push(`part = extrude(${at.every((v) => v === '0') ? '' : `Pos(${at.join(', ')}) * `}${s0.replace(/\)$/, ', align=Align.MIN)')}, -thickness)`);
  } else body.push(`part = extrude(Pos${pt(P.at)} * ${s0}, -thickness)`);

  let drilled = false;
  const pointsIn = (g, at = g.at) => { where.push(...list(`${g.name}_at = [`, at.map((p) => pt(p)), ']')); };
  /** its sketch and the places it is at: one drawn point by point stands where it is when there is only one */
  const shapes = (g) => {
    if (g.figure.kind === 'set') { sketch(g.figure, () => g.name, g.loops, [0, 0]); return { rows: [], sketch: 's', alone: false, own: true, each: 's', all: ` for s in ${g.name}`, list: g.name }; }
    const f = g.figure, id = (k) => (f.kind === 'circle' ? g.name : { w: `${g.name}_length`, h: `${g.name}_width`, r: `${g.name}_corner`, '': `${g.name}_shape` }[k]);
    const alone = f.kind === 'shape' && g.count === 1, s = sketch(f, id, g.loops[0], alone ? [0, 0] : f.at);
    if (!alone) pointsIn(g);
    return { rows: rows(f, id), sketch: s, alone, each: alone ? s : `Pos(x, y) * ${s}`, all: alone ? '' : ` for x, y in ${g.name}_at` };
  };
  /** the depth of what a shape lies in, by its name: where it begins; '' when that is the plate's top */
  const under = (g) => { const h = g.host && ways[g.host.name]; return h && h.how === 'depth' && h.depth !== null ? `${g.host.name}_depth` : ''; };
  const title = (g) => `${g.count > 1 ? `${g.count} ${{ hole: 'holes', slot: 'slots', pocket: 'pockets', area: 'areas', shapes: 'shapes' }[g.kind]}` : g.kind.charAt(0).toUpperCase() + g.kind.slice(1)}${/_\d+$/.test(g.name) ? ` (${g.name.match(/\d+$/)[0]})` : ''}`;
  for (const g of plate.groups) {
    const w = ways[g.name], f = g.figure, said = (asked.ways[g.name] || g).way, floor = under(g);
    if (said !== 'through' && said !== 'depth') how.push(`${g.name}=${said}`);
    if (w.how === 'leave' || w.how === 'stays') continue;               // (what stays is made with what it stands in)
    const deep = w.depth === null ? 'thickness' : `${g.name}_depth`, depth = w.asked ? [[`${g.name}_depth`, w.typed, w.how === 'tap' ? 'Depth of thread' : 'Depth']] : [];
    if (w.how === 'tap') {
      if (depth.length) section(`${title(g)}, ${w.thread}`, depth);
      pointsIn(g);
      body.push(`part -= tapped_hole("${w.thread}", at=${floor ? `[(x, y, -${floor}) for x, y in ${g.name}_at]` : `${g.name}_at`}${w.depth === null ? '' : `, depth=${g.name}_depth${floor && ` - ${floor}`}`})`);
      continue;
    }
    if (w.how === 'sink') {
      const t = n(Math.tan(w.angle * Math.PI / 360));
      section(`${title(g)}, countersink`, [[g.name, f.d, 'Diameter at the top']]);
      pointsIn(g);
      body.push(`part -= [Pos(x, y${floor && `, -${floor}`}) * Cone(0, ${g.name} / 2, ${g.name} / 2 / ${t}, align=(Align.CENTER, Align.CENTER, Align.MAX)) for x, y in ${g.name}_at]      # ${w.angle} degrees`);
      continue;
    }
    if (w.how === 'line') {
      section(`${g.kind === 'lines' ? 'Loose lines' : title(g)}, engraved`, [[`${g.name}_depth`, w.typed, 'Depth']]);
      const deg = (s, p, more = 0) => n(Math.atan2(p[1] - s.c[1], p[0] - s.c[0]) * 180 / Math.PI + more, 1);
      const them = g.kind === 'lines' ? 'loose_lines' : `${g.name}_lines`;
      where.push(`${them} = [`);
      for (const { round: o } of g.loops) if (o) where.push(`    [(${n(o.c[0], 1)}, ${n(o.c[1], 1)}, ${n(o.r, 1)}, 0, 360)],`);
      for (const run of g.runs || g.loops.filter((l) => !l.round).map((l) => l.pieces)) where.push(...list('[', run.flatMap((s, i) => (s.c ? [`(${n(s.c[0], 1)}, ${n(s.c[1], 1)}, ${n(s.r, 1)}, ${deg(s, s.a)}, ${deg(s, s.a, s.w * 180 / Math.PI)})`] : [...(i ? [] : [pt(s.a, 1)]), pt(s.b, 1)])), '],').map((s) => `    ${s}`));
      where.push(']');
      body.push(`engrave_lines(${them}, depth=${g.name}_depth)`);
      continue;
    }
    const s = shapes(g);
    if (w.how === 'carve') {
      const stay = plate.groups.filter((q) => q.host === g && ways[q.name].how === 'stays').map((q) => { const t = shapes(q); if (t.rows.length) section(`${title(q)}, stays`, t.rows); return t.list || `[${t.each}${t.all}]`; });
      section(`${title(g)}, carved`, [...s.rows, [`${g.name}_depth`, w.typed, 'Depth at most']]);
      body.push(`carve(${s.list || (s.alone ? s.each : `[${s.each}${s.all}]`)}, depth=${g.name}_depth${floor && ` - ${floor}`}${stay.length ? `, leave=${stay.join(' + ')}` : ''}${floor && `, z=-${floor}`})`);
      continue;
    }
    if (s.rows.length || depth.length) section(title(g), [...s.rows, ...depth]);
    const islands = w.depth === null ? [] : plate.groups.filter((q) => q.host === g && ways[q.name].how === 'stays');
    if (islands.length) {
      const left = `${g.name}_floor`;
      body.push(`${left} = Sketch() + [${s.each}${s.all}]`);
      for (const q of islands) { const t = shapes(q); if (t.rows.length) section(`${title(q)}, stays`, t.rows); body.push(`${left} -= [${t.each}${t.all}]`); }
      body.push(`part -= extrude(${left}, -${deep})`);
      continue;
    }
    // a blind hole of a drill's size has the drill's point under it, where the plate has room for that
    const point = f.kind === 'circle' && w.depth !== null && isDrill(f.d / per) && w.depth - (floor ? ways[g.host.name].depth : 0) >= f.d && !g.bore && w.depth + 0.31 * f.d < thickness - 0.01 * per;
    if (point) drilled = true;
    const cut = point ? `drilled(${g.name}, ${deep})` : `extrude(${s.sketch}, -${deep})`;
    body.push(s.alone ? `part -= extrude(${s.sketch}, -${deep})` : `part -= [${s.own ? '' : 'Pos(x, y) * '}${cut}${s.all}]`);
  }
  const at = Array.isArray(origin) ? `(${origin.map((v) => n(v)).join(', ')})` : `"${origin}"`;
  return [`# From ${plate.svg ? 'an SVG' : 'a DXF'} drawing: ${plain(name)}`, `# read with: unit=${plate.unit} turn=${plate.turn} outline=${plate.outline}${plate.scale === 1 ? '' : ` scale=${plate.scale}`}${plate.rim === null ? '' : ` rim=${plate.rim}`}${how.length ? ` ${how.join(' ')}` : ''}`,
    'from build123d import *', 'from mill import *', '', `units("${units}")`, '', ...sizes,
    `# where they are: X0 Y0 is ${plate.moved ? 'the plate\'s left front corner' : `the drawing's own zero${plate.turn ? `, turned ${plate.turn} degrees` : ''}`}, Z0 its top`, ...where, '',
    ...(drilled ? ['def drilled(dia, deep):            # a blind hole, with the point of the drill under it', '    return extrude(Circle(dia / 2), -deep) + Pos(0, 0, -deep) * Cone(0, dia / 2, 0.30043 * dia, align=(Align.CENTER, Align.CENTER, Align.MAX))', ''] : []),
    ...body, '', `setup("top", origin=${at})`, ''].join('\n');
}
/** a loop as build123d lines and arcs, its points less `at` */
function outlineOf(pieces, at, per, pt) {
  const p = (q) => pt([q[0] - at[0], q[1] - at[1]]), out = [];
  // begin after an arc, or at the left front, so that straight lines that go on stay one Polyline
  const from = pieces.findIndex((s, i) => !s.c && pieces[(i - 1 + pieces.length) % pieces.length].c), list = from > 0 ? [...pieces.slice(from), ...pieces.slice(0, from)] : pieces;
  let run = [];
  const end = () => { if (run.length === 2) out.push(`Line(${run.join(', ')})`); else if (run.length) out.push(`Polyline(${run.join(', ')})`); run = []; };
  for (const s of list) {
    const [a, b] = [p(s.a), p(s.b)];
    if (a === b) continue;
    const flat = s.c && Math.abs(s.r * (1 - Math.cos(s.w / 2))) < 2e-5 * per;
    if (!s.c || flat) { if (!run.length) run.push(a); run.push(b); } else { end(); out.push(`ThreePointArc(${a}, ${p(s.m)}, ${b})`); }
  }
  end();
  return out;
}
/** the same for drawn_face(): where it begins, then (x, y) for a line to there, and (over x, y, to x, y) for an arc */
function shortOf(pieces, at, per, num) {
  const p = (q) => `${num(q[0] - at[0])}, ${num(q[1] - at[1])}`, out = [`(${p(pieces[0].a)})`];
  let last = p(pieces[0].a);
  for (const s of pieces) {
    const to = p(s.b);
    if (to === last) continue;
    out.push(!s.c || Math.abs(s.r * (1 - Math.cos(s.w / 2))) < 2e-5 * per ? `(${to})` : `(${p(s.m)}, ${to})`);
    last = to;
  }
  return out;
}
/** What a script from dxfScript() was made with, also when some of its sizes were changed since: {unit, turn, outline,
 *  scale, rim, thickness, ways} for startWith(); null: it is no such script */
function choicesIn(script) {
  const m = String(script).match(/^# From an? (?:DXF|SVG) drawing: .*\n# read with: unit=(\w+) turn=(\d+) outline=(-?\d+)(.*)\n/);
  if (!m) return null;
  const value = (name) => (script.match(new RegExp(`^${name}\\s*=\\s*([\\d./ ]+?)\\s*(#.*)?$`, 'm')) || [])[1] || '', ways = {};
  for (const [, name] of script.matchAll(/^(\w+)_depth\s*=/gm)) ways[name] = { way: 'depth', depth: value(`${name}_depth`) };
  const more = {};
  for (const q of m[4].trim().split(/\s+/).filter(Boolean)) { const [name, way] = q.split('='); if (name === 'scale' || name === 'rim') more[name] = Number(way); else ways[name] = { way, depth: value(`${name}_depth`) }; }
  return { unit: m[1], turn: Number(m[2]), outline: Number(m[3]), scale: more.scale > 0 ? more.scale : 1, rim: more.rim >= 0 ? more.rim : null, thickness: value('thickness'), ways };
}
/** the plate as that script has it, with what is asked: {plate, asked}; null: somebody changed more in it than the numbers that are asked */
export function readAgain(doc, script) {
  const c = choicesIn(script);
  if (!c) return null;
  const plate = plateOf(loopsOf(doc, c.unit, c.scale), c), asked = startWith(plate, { thickness: c.thickness, ways: Object.fromEntries(plate.groups.map((g) => [g.name, c.ways[g.name] || { way: 'through', depth: '' }])) });
  // where the block's zero is may be another, and so the name of the file and how wide the gaps are
  const bare = (s) => s.replace(/^.*\n/, '').replace(/\nsetup\("top", origin=[^\n]*\)\s*$/, '').replace(/[ \t]+/g, ' ');
  return bare(dxfScript(plate, asked)) === bare(script) ? { plate, asked } : null;
}

// ------------------------------------------------------------------ the picture
/** The drawing as paths of an SVG picture: {box: its viewBox, plate, shapes: [{name, d}]} */
export function pictureOf(plate) {
  const k = 1000 / Math.max(...plate.size), n = (v) => String(+(v * k).toFixed(1)), p = (q) => `${n(q[0])} ${n(-q[1])}`;
  // (an arc in two parts: half a turn at once comes out flat when its ends are rounded)
  const arc = (q, to) => `A${n(q.r)} ${n(q.r)} 0 0 ${q.w > 0 ? 0 : 1} ${p(to)}`;
  const line = (r) => `M${p(r[0].a)}${r.map((q) => (q.c ? arc(q, q.m) + arc(q, q.b) : `L${p(q.b)}`)).join('')}`;
  const path = (l) => { const s = l.round ? halves(l.round) : l.pieces; return `M${p(s[0].a)}${s.map((q) => (q.c ? arc(q, q.m) + arc(q, q.b) : `L${p(q.b)}`)).join('')}Z`; };
  const [x0, y0, x1, y1] = plate.groups.flatMap((g) => g.loops).reduce((b, l) => [Math.min(b[0], l.box[0]), Math.min(b[1], l.box[1]), Math.max(b[2], l.box[2]), Math.max(b[3], l.box[3])], plate.box), edge = 0.02 * Math.max(...plate.size);
  return { box: [x0 - edge, -y1 - edge, x1 - x0 + 2 * edge, y1 - y0 + 2 * edge].map(n).join(' '), plate: path(plate.loop), shapes: plate.groups.map((g) => ({ name: g.name, d: g.runs ? g.runs.map(line).join('') : g.loops.map(path).join('') })) };
}
