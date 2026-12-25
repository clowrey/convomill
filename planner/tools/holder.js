// holder.js - what a tool sits in: its holder as a stack of cylinders and cones, from the end where the tool comes out upwards, and the spindle's nose over it. A few common
// shapes, the one a tool gets when nobody has said (by its kind and the thickness of its shank), one that is typed, and how long a tool is all over: that says how far it can
// stick out. What nobody has said is a usual size, and `sure` is false then: the page says "assumed". Kept with the shop's settings (server.py), never in LinuxCNC's tool table:
//   {nose: {d, long} or none, tools: {number: {d: the cutter's diameter it was said for, is: 'small' | ... or [[wide at its lower end, wide at its upper end, high], ...]}}}, inches.
// Who holds it against what stands there: part_reach.js while a program is planned, holder_check.js for a program that is there. No page here (node --test test_holder.mjs).
import { lengthsOf, longOf, isDrill } from './part_reach.js';

const mill = (shank) => Math.max(1.75, shank + 1);
/** the shapes: their names, and rows of [wide at the lower end, wide at the upper end, high] for a shank that thick */
export const SHAPES = {
  small: { name: 'Collet chuck, small', rows: () => [[1.34, 1.34, 0.95], [1.34, 1.75, 0.6], [1.75, 1.75, 0.8]] },
  large: { name: 'Collet chuck, large', rows: () => [[1.97, 1.97, 2.4]] },
  mill: { name: 'End mill holder', rows: (shank) => [[mill(shank), mill(shank), 2.4]] },
  drill: { name: 'Drill chuck', rows: () => [[0.75, 1.9, 0.9], [1.95, 1.95, 1.6], [1, 1, 0.8]] },
  face: { name: 'Face mill arbor', rows: () => [[2, 2, 1.6]] },
};
/** a spindle's nose when nobody has said: how wide, and how far up it is no wider */
export const NOSE_USUAL = { d: 3.5, long: 3 };
const MOST = 8;              // rows of a typed one

const isFace = (tool) => tool.use === 'face' || (/face\s*-?\s*mill|fly\s*-?\s*cutter|shell\s*-?\s*(?:end\s*-?\s*)?mill/i.test(tool.comment || '') && tool.diameter > 1.2);
const twist = (tool) => isDrill(tool) && !/\bream|\btap\b/i.test(tool.comment || '');
/** how thick the shank is that sits in the holder: small cutters mostly have one of 1/8 in, big drills one of 1/2 */
export function shankOf(tool) { const { shank, wide } = lengthsOf(tool), D = tool.diameter; return wide || shank < D - 0.002 ? shank : twist(tool) && D > 0.5 ? 0.5 : Math.max(0.125, D); }
/** which of the shapes a tool gets by itself */
export function usualShape(tool) {
  if (isFace(tool)) return 'face';
  if (twist(tool)) return 'drill';
  const s = shankOf(tool);
  return s <= 0.51 ? 'small' : s <= 0.82 ? 'large' : 'mill';
}

const num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
const rowsOk = (rows) => Array.isArray(rows) && rows.length > 0 && rows.length <= MOST && rows.every((r) => Array.isArray(r) && r.length === 3 && num(r[0], 0.05, 12) && num(r[1], 0.05, 12) && num(r[2], 0.02, 20));
/** what is kept of holders, cleaned (it comes from a file); null: nothing is said */
export function cleanHolders(h) {
  if (!h || typeof h !== 'object') return null;
  const tools = {}, n = h.nose;
  for (const [k, v] of Object.entries(h.tools && typeof h.tools === 'object' ? h.tools : {})) if (/^\d{1,5}$/.test(k) && v && num(v.d, 0, 20) && (Object.hasOwn(SHAPES, v.is) || rowsOk(v.is))) tools[k] = { d: v.d, is: v.is };
  const nose = n && num(n.d, 0.5, 20) && num(n.long, 0.2, 40) ? { d: n.d, long: n.long } : null;
  return nose || Object.keys(tools).length ? { ...(nose ? { nose } : {}), tools } : null;
}
/** The holder of a tool ({tool, diameter in inches, comment}): {is: a shape or 'own', name, rows, high: of all of it, sure: somebody has said it, nose: {d, long, sure}} */
export function holderOf(tool, holders = null) {
  const said = ((holders || {}).tools || {})[tool.tool], mine = said && Math.abs(said.d - tool.diameter) < 2e-3 ? said.is : null, own = Array.isArray(mine), is = own ? 'own' : mine || usualShape(tool);
  const rows = own ? mine : SHAPES[is].rows(shankOf(tool)), nose = (holders || {}).nose;
  return { is, name: own ? 'A holder of its own' : SHAPES[is].name, rows, high: rows.reduce((s, r) => s + r[2], 0), sure: !!mine, nose: { ...(nose || NOSE_USUAL), sure: !!nose } };
}
/** Holder and nose as rings, for whoever asks what they hit: [{r, up}]: from `up` over the holder's end on it is that wide, or less. Only those that are wider than all below them: what a narrower one
 *  over them hits they hit too. A cone counts as a few steps, each as wide as at its upper end */
export function ringsOf(holder) {
  const out = [], add = (r, up) => { if (!out.length || r > out[out.length - 1].r + 1e-6) out.push({ r, up }); };
  let up = 0;
  for (const [a, b, high] of holder.rows) {
    if (b > a + 1e-6) for (let i = 0; i < 4; i++) add((a + (b - a) * (i + 1) / 4) / 2, up + high * i / 4); else add(a / 2, up);
    up += high;
  }
  add(holder.nose.d / 2, up);
  return out;
}

/** how much of it the holder has to have hold of, at least */
function gripOf(tool, shank, long) { return twist(tool) ? Math.min(1, 0.4 * long) : Math.max(0.5, Math.min(2, 1.5 * shank)); }
/** How far a tool can stick out: {most: inches, long: how long it is all over, sure: its comment says how long}. Without a word it is as long as most of its size are */
export function canStick(tool) {
  const D = tool.diameter, said = longOf(tool), l = lengthsOf(tool), shank = shankOf(tool);
  // (a cutter with a hole, on its arbor: that is no matter of a shank)
  if (isFace(tool)) return { most: said || (D > 2.9 ? 2 : 1.6), long: said, sure: !!said };
  const text = tool.comment || '', needs = Math.max(l.said ? l.edge : 0, l.neck ? l.free : 0);
  const usual = /\btap\b/i.test(text) ? 1.9 + 3 * D : /\bream/i.test(text) ? Math.min(12, 4.5 + 6 * D) : twist(tool) ? (/cent(?:er|re)|spot|stub/i.test(text) ? 1.5 + 3 * D : Math.min(6, 1.6 + 9.2 * D))
    : shank <= 0.13 ? 1.5 : shank <= 0.26 ? 2.5 : shank <= 0.38 ? 2.5 + 0.3 * (shank > 0.3) : shank <= 0.51 ? 3 : shank <= 0.63 ? 3.5 : 4;
  // (one with long edges is longer all over too)
  const long = said || Math.max(usual, needs ? needs + gripOf(tool, shank, usual) + 0.25 : 0);
  return { most: Math.max(long - gripOf(tool, shank, long), needs), long, sure: !!said };
}

// ------------------------------------------------------------------ a typed one
const value = (t) => t.trim().split(/\s+/).reduce((s, p) => { const [a, b] = p.split('/'); return s + (b ? a / b : Number(a)); }, 0), N = String.raw`(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+)`;
const ROW = new RegExp(`^${N}(?:\\s*(?:to|-)\\s*${N})?\\s*[x\\u00d7*]\\s*${N}$`, 'i');
/** "1.34 x 0.95, 1.34 to 1.75 x 0.6": wide x high, from the tool's end upwards -> rows in inches, or null when it can't be read */
export function rowsFrom(text, mm = false) {
  const k = mm ? 1 / 25.4 : 1, rows = String(text).replace(/(\d),(?=\d{1,2}\s*(?:x|\u00d7|to|$))/gi, mm ? '$1.' : '$1,').split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean).map((t) => ROW.exec(t)).map((m) => m && [value(m[1]) * k, value(m[2] || m[1]) * k, value(m[3]) * k].map((v) => +v.toFixed(5)));
  return rows.every(Boolean) && rowsOk(rows) ? rows : null;
}
export function rowsText(rows, mm = false) { const say = (v) => String(+(v * (mm ? 25.4 : 1)).toFixed(mm ? 1 : 3)); return rows.map(([a, b, h]) => `${say(a)}${Math.abs(a - b) > 1e-4 ? ` to ${say(b)}` : ''} x ${say(h)}`).join(', '); }
