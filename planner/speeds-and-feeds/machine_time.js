// machine_time.js - how long the machine really takes for a move: it speeds up and slows down, goes round tight arcs only as
// fast as its acceleration lets it, and nearly stops at sharp corners. Lengths in inches, feeds in inches a minute. Pure
// functions: no page.
import { cleanHolders } from '../tools/holder.js';

/** a machine nobody has said anything about. rapid: the fastest it moves, inches a minute, accel: how fast it speeds up, inches a second each second,
 *  change: minutes a tool change takes, by hand or with a changer; fetch: {reserve, rest}: minutes to fetch a tool that is not at hand (part_cost.js), clamp: {again, loose}: minutes one clamping more counts for, and how many more where it is held loosely or in soft jaws (there, too), places: how many tools its changer holds; force: how hard it may cut, 1: as usual, 0.6: a light or worn one, 1.35: a stout one; taps: false where threads are milled, though there is a tap for them (else they are tapped, in a floating holder); coolant: 'mist' or 'none', where it isn't flood; holders: what the tools sit in (holder.js);
 *  against: true: its table's screws have play: all milling goes against the feed (conventional), not with it (turned() in part_pockets.js) */
export const MACHINE = { rapid: 100, accel: 10, change: 1 };
const CORNER = 0.001;                    // how far off a corner it may cut it (G64 P0.001)

/** Speeds somebody has said are to be used from now on, for a tool in a material and for one kind of work: {'7 aluminum clear': [1, 1.2, 0.5]}: so many times the
 *  planned speed and the planned feed, 0: as planned, and how wide the cutter was. Not the speeds themselves: a cut that takes more metal at once is planned slower, and stays so.
 *  The kind of a cut, and what it is called: */
const KIND = { pocket: 'clear', outline: 'clear', rest: 'clear', bulk: 'clear', trough: 'clear', hollow: 'clear', walls: 'finish', edge: 'finish', fillet: 'finish' };
export const speedKind = (kind, light = false) => (light ? 'light' : KIND[kind] || (/^[a-z]+$/.test(kind || '') ? kind : 'clear'));
export const KIND_WORDS = { clear: 'clearing', light: 'deep, light cuts', finish: 'walls to size', face: 'facing', drill: 'drilling', bore: 'bores', surface: 'curved faces', chamfer: 'chamfers', bevel: 'chamfers', vee: 'V grooves', broken: 'breaking edges', engrave: 'engraving', carve: 'carving', under: 'undercuts', spot: 'spotting', ream: 'reaming', tap: 'tapping', thread: 'thread milling', sink: 'countersinks' };
const mineOf = (m) => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([k, v]) => /^\d{1,3} [a-z]+ [a-z]+$/.test(k) && Array.isArray(v) && v.length === 3 && [v[0], v[1]].every((q) => q === 0 || (q >= 0.05 && q <= 20)) && v[0] + v[1] > 0 && v[2] > 0).slice(0, 400).map(([k, v]) => [k, v.map(Number)]));
/** under a number there may be another cutter by now: a measured one is still the same, one of another size isn't */
const sameSize = (was, tool) => !(was > 0) || Math.abs(was / tool.diameter - 1) < 0.03;
/** what somebody has said for this tool, material and kind of work, or null */
export function mineFor(machine, tool, material, group) { const v = ((machine || {}).mine || {})[`${tool.tool} ${material} ${group}`]; return Array.isArray(v) && v.length === 3 && sameSize(v[2], tool) ? v : null; }
/** what a typed speed was typed for: 'T7 aluminum 0.5'; and whether that is this tool in this material (those of before had no size) */
export const byOf = (tool, material) => `T${tool.tool} ${material} ${+Number(tool.diameter).toFixed(4)}`;
export function isBy(by, tool, material) { const [t, m, d] = String(by).split(' '); return t === `T${tool.tool}` && m === material && sameSize(Number(d), tool); }

/** What there is to change on the way, beside the minutes that it cuts: ', and 34 tool changes: about 1 h 8 min more by hand', or '' with one tool. order: the tools as they come, one after the other;
 *  change: minutes that one takes, by the shop's own setting (under half a minute it is a changer that does it); long(minutes): in words */
export function changeWords(order, change, long) {
  const n = (order || []).filter((t, i) => t > 0 && t !== order[i - 1]).length, takes = change ?? MACHINE.change;
  return n < 2 ? '' : `, and ${n} tool changes${takes > 0 ? `: about ${long(n * takes)} more${takes < 0.5 ? '' : ' by hand'}` : ''}`;
}

/** a machine as it comes from a file or the service, cleaned */
export function cleanMachine(m) {
  const n = (v, lo, hi) => (Number(v) >= lo && Number(v) <= hi ? Number(v) : null), [rapid, accel] = [n((m || {}).rapid, 5, 5000), n((m || {}).accel, 0.1, 2000)];
  return { rapid: rapid ?? MACHINE.rapid, accel: accel ?? MACHINE.accel, change: (m || {}).change === undefined || m.change === null ? MACHINE.change : n(m.change, 0, 30) ?? MACHINE.change, ...(n((m || {}).force, 0.3, 2) && Number(m.force) !== 1 ? { force: Number(m.force) } : {}), ...(m && typeof m.taps === 'boolean' ? { taps: m.taps } : {}), ...(m && m.against === true ? { against: true } : {}), ...(m && m.fetch && typeof m.fetch === 'object' ? { fetch: { reserve: n(m.fetch.reserve, 0, 600) ?? 5, rest: n(m.fetch.rest, 0, 600) ?? 20 } } : {}), ...(m && m.clamp && typeof m.clamp === 'object' ? { clamp: { again: n(m.clamp.again, 0, 600) ?? 10, loose: n(m.clamp.loose, 0, 600) ?? 10 } } : {}), ...(m && Number.isInteger(m.places) && m.places > 0 && m.places < 1000 ? { places: m.places } : {}), ...(m && ['mist', 'none'].includes(m.coolant) ? { coolant: m.coolant } : {}), ...(m && m.mine ? { mine: mineOf(m.mine) } : {}), ...(m && cleanHolders(m.holders) ? { holders: cleanHolders(m.holders) } : {}) };
}

/** seconds over a length, from speed v0 to v1 and no faster than v (inches a second); a: acceleration */
function run(length, v, v0, v1, a) {
  const up = (v * v - v0 * v0) / 2 / a, down = (v * v - v1 * v1) / 2 / a;
  if (up + down <= length) return (v - v0) / a + (v - v1) / a + (length - up - down) / v;
  const top = Math.sqrt(Math.max(v0 * v0, v1 * v1, (2 * a * length + v0 * v0 + v1 * v1) / 2));
  return Math.max((top - v0) / a + (top - v1) / a, length / v);
}
/** the fastest it goes on a move, inches a second: the feed (0: a rapid move), its own limit, and round an arc of this radius what it can hold */
const fastest = (feed, machine, radius) => Math.min(feed > 0 ? feed : Infinity, machine.rapid, radius > 0 ? 60 * Math.sqrt(machine.accel * radius) : Infinity) / 60;

/** Seconds one move takes. feed: 0 for a rapid move; radius: an arc's, 0: a straight one; stops: at how many of its ends it stands still */
export function moveSeconds(length, feed, machine = MACHINE, { radius = 0, stops = 2 } = {}) {
  if (!(length > 0)) return 0;
  const v = fastest(feed, machine, radius);
  return run(length, v, stops > 1 ? 0 : v, stops > 0 ? 0 : v, machine.accel);
}

/**
 * Seconds each of a path's moves takes, one after the other as the control runs them: it looks ahead, keeps its speed where the path goes on
 * smoothly, and slows down for a corner by how sharp it is. moves: [{length, feed: 0 for rapid, radius, from, to: its directions at the
 * start and the end, [x, y, z] of length 1}]
 */
export function pathSeconds(moves, machine = MACHINE) {
  const n = moves.length, a = machine.accel, v = new Float64Array(n), at = new Float64Array(n + 1), out = new Float64Array(n);
  for (let i = 0; i < n; i++) v[i] = moves[i].length > 0 ? fastest(moves[i].feed, machine, moves[i].radius || 0) : 0;
  for (let i = 1; i < n; i++) {
    const p = moves[i - 1], q = moves[i];
    // from cutting to a rapid move, and back, it stands still
    if (!v[i - 1] || !v[i] || !p.feed !== !q.feed || !p.to || !q.from) continue;
    const c = Math.min(1, p.to[0] * q.from[0] + p.to[1] * q.from[1] + p.to[2] * q.from[2]), half = Math.sqrt(Math.max(0, (1 + c) / 2));       // (the cosine of half the turn)
    at[i] = Math.min(v[i - 1], v[i], half > 1 - 1e-9 ? Infinity : Math.sqrt(a * CORNER * half / (1 - half)));
  }
  for (let i = n - 1; i > 0; i--) at[i] = Math.min(at[i], Math.sqrt(at[i + 1] ** 2 + 2 * a * moves[i].length));
  for (let i = 0; i < n; i++) {
    if (!v[i]) continue;
    at[i + 1] = Math.min(at[i + 1], Math.sqrt(at[i] ** 2 + 2 * a * moves[i].length));
    out[i] = run(moves[i].length, v[i], at[i], at[i + 1], a);
  }
  return out;
}
