// part_clamps.js - clamps on top of the block: where they go, what can't be cut because of them, and a look at the finished
// moves for one that runs into a clamp, which knows nothing of how they were planned. No page here.
//
// A clamp is a box that stands on the block's top: {x, y: its middle, z: what it stands on, w, d: its size in X and Y, h: its
// height}, inches in the program's coordinates. In the part's Python it is a clamp() in the model's own coordinates. Next to the
// block's edge it hangs out over it: what is beside the block there, down to the table, is taken as in the way too.
// bolt: it is a screw's head with its washer, so wide (boltClamps() in bolted.js).
import { setupFrame } from '../part_geom.js';
import { outOf } from '../outside/part_outline.js';
import { follow } from '../pockets/part_pockets.js';
import { stampCuts } from '../check/part_check.js';
import { without } from './part_moved.js';

export const ROOM = 0.1;                                                  // between a cutter and a clamp
export const CLAMP = { inch: [1, 1.5, 0.75], mm: [25, 40, 20] };          // across, long (that way it points at the part), high
export const STEP = { inch: 0.25, mm: 5 };                                // where they are put by hand: on a grid that can be measured
const REACH = 0.75;                // how far cutters go round a part in a big block: the slot of a 1/2 in end mill, and facing beside it
const BITE = [1, 0.75, 0.5, 0.375];      // how far it reaches in over the block, the most first
const HOLDS = 0.5;                 // as far as it should, at least, where the block's size is asked for
const unit = (mm) => (mm ? 'mm' : 'inch');

/** a length in words: 0.75, or 19 */
export const say = (v, mm) => String(+(v * (mm ? 25.4 : 1)).toFixed(mm ? 1 : 3) + 0);
/** a block's size for people, no smaller: 6.75 × 2.3 in */
export const blockWords = (need, mm) => `${need.map((v) => (mm ? Math.ceil(v * 25.4 - 0.05) : +(Math.ceil(v * 20 - 0.02) / 20).toFixed(2))).join(' \u00d7 ')} ${mm ? 'mm' : 'in'}`;
/** 'X1.25 Y0.5' */
export const placeOf = (c, mm) => `X${say(c.x, mm)} Y${say(c.y, mm)}`;
export const boxOf = (c) => ({ x0: c.x - c.w / 2, y0: c.y - c.d / 2, x1: c.x + c.w / 2, y1: c.y + c.d / 2 });
/** '4 clamps: X.. Y.., ... Keep them under 0.75 in high' for the page and the setup sheet; '' without any */
export function clampWords(list, mm) {
  if (!list || !list.length) return '';
  return `${list.length === 1 ? 'one clamp' : `${list.length} clamps`}: ${list.map((c) => placeOf(c, mm)).join(', ')}. Keep ${list.length === 1 ? 'it' : 'them'} under ${say(Math.max(...list.map((c) => c.h)), mm)} ${mm ? 'mm' : 'in'} high`;
}

// ------------------------------------------------------------------ between the part's Python and the program
/** those of a setup, in its program's coordinates; second: where they stand when they were moved halfway (part_moved.js) */
export function clampsAt(res, setup, second = false) {
  const all = (res.holding || []).filter((h) => h.kind === 'clamp' && h.setup === setup.name && !!h.moved === second);
  if (!all.length) return [];
  const k = res.units === 'mm' ? 1 / 25.4 : 1, { rows, zero } = setupFrame(setup, res.bounds);
  return all.map((h) => { const [x, y, z] = rows.map((r, i) => (r[0] * h.at[0] + r[1] * h.at[1] + r[2] * h.at[2] - zero[i]) * k); return { x, y, z, w: h.size[0] * k, d: h.size[1] * k, h: h.size[2] * k }; });
}
/** and back: as mill.py has them */
export function holdingOf(list, res, setup) {
  const k = res.units === 'mm' ? 25.4 : 1, { rows, zero } = setupFrame(setup, res.bounds), fine = (v) => +v.toFixed(4) + 0;
  return list.map((c) => { const p = [c.x, c.y, c.z].map((v, i) => v * k + zero[i]); return { kind: 'clamp', setup: setup.name, at: [0, 1, 2].map((a) => fine(rows[0][a] * p[0] + rows[1][a] * p[1] + rows[2][a] * p[2])), size: [c.w, c.d, c.h].map((v) => fine(v * k)) }; });
}
const SETUP = (name) => new RegExp(`^setup\\((?:name=)?["']${String(name).replace(/[^\w ]/g, '\\$&')}["'][^\\n]*\\n(?:(?:vise|clamp)\\([^\\n]*\\n)*`, 'm');
/** the script with these clamps, and no others, under its setup(); second: their places from halfway on; null: that line can't be found */
export function withClamps(script, first, res, setup, second = null) {
  const list = [...first, ...(second || [])];
  const text = script.endsWith('\n') ? script : `${script}\n`, m = SETUP(setup.name).exec(text);
  if (!m) return null;
  const kept = m[0].split('\n').filter((l) => l && !/^clamp\(/.test(l)), k = res.units === 'mm' ? 25.4 : 1, lines = holdingOf(list, res, setup).map((h, i) => `clamp(at=(${h.at.join(', ')}), size=(${h.size.join(', ')})${i < first.length ? '' : ', moved=True'})      # X${+(list[i].x * k).toFixed(4) + 0} Y${+(list[i].y * k).toFixed(4) + 0}`);
  return `${text.slice(0, m.index)}${[...kept, ...lines].join('\n')}\n${text.slice(m.index + m[0].length)}`;
}
const LINE = /^clamp\(at=\(([-\d., ]+)\), size=\(([-\d., ]+)\)(, moved=True)?\)[ \t]*(?:#[ \t]*X(-?[\d.]+) Y(-?[\d.]+))?[ \t]*$/gm;
/** the clamps that withClamps() has written at the end of a script: [{at: [x, y, z], size: [x, y, z], said: [x, y] in the program}], in its units */
export const clampsSaid = (script) => [...String(script).matchAll(LINE)].map(([, a, s, moved, x, y]) => ({ at: a.split(',').map(Number), size: s.split(',').map(Number), ...(moved ? { moved: true } : {}), said: x === undefined ? null : [Number(x), Number(y)] })).filter((c) => [...c.at, ...c.size].every(Number.isFinite) && c.at.length === 3 && c.size.length === 3);
/** across, long, high of a clamp, however it is turned */
const sizeOf = (c) => [Math.min(c.w, c.d), Math.max(c.w, c.d), c.h];
/** The clamps that a drawing's script says, for its card: {size: [across, long, high], list: [{x, y}], moved: true, second: {list, moved: true}: when they are moved halfway}, in the script's units and the program's
 *  coordinates; null: none, or somebody has changed a line and where it is in the program can't be told from the text */
export function clampsBack(script) {
  const said = clampsSaid(script), o = /^setup\("top", origin=\(([-\d., ]+)\)\)/m.exec(String(script));
  const zero = o ? o[1].split(',').map(Number) : said.length && said[0].said ? [0, 1].map((a) => said[0].at[a] - said[0].said[a]) : null, near = (p, q) => Math.abs(p - q) < 0.02;
  if (!said.length || !zero || !zero.every(Number.isFinite) || (!o && !said.every((c) => c.said && [0, 1].every((a) => near(c.at[a] - c.said[a], zero[a]))))) return null;
  const [w, d, h] = said[0].size, places = (some) => some.map((c) => ({ x: +(o ? c.at[0] - zero[0] : c.said[0]).toFixed(4) + 0, y: +(o ? c.at[1] - zero[1] : c.said[1]).toFixed(4) + 0 })), later = said.filter((c) => c.moved);
  return { size: sizeOf({ w, d, h }), list: places(said.filter((c) => !c.moved)), moved: true, ...(later.length ? { second: { list: places(later), moved: true } } : {}) };
}
/** For a part that is made again: what makeProgram() takes for its clamps. stock: its block now; same: that and how many there are of it stay; else they are
 *  put anew */
export function clampsAgain(res, setup, stock, same) {
  const all = clampsAt(res, setup), later = clampsAt(res, setup, true);
  return all.length && !(same && all.every((c) => Math.abs(c.z - stock.max[2]) < 0.002)) ? { clamps: { size: sizeOf(all[0]), at: null, ...(later.length ? { second: { at: null } } : {}) } } : {};
}
/** what a part's Python says of its clamps, as makeProgram() takes it, when they are moved halfway; else null */
export function movedSaid(res, setup) {
  const [first, second] = [clampsAt(res, setup), clampsAt(res, setup, true)], at = (l) => l.map((c) => [c.x, c.y]);
  if (second.length && !first.length) return { error: 'Clamps with moved=True are for the second half: the setup needs clamps without that for the first one' };
  return second.length ? { size: sizeOf(first[0]), at: at(first), second: { at: at(second) } } : null;
}
/** the script as it has to be for a program made with these clamps (made.clamps, made.second), or as it is */
export function scriptWith(script, made, res, setup) {
  const near = (a, b) => a.length === b.length && a.every((c, i) => ['x', 'y', 'z', 'w', 'd', 'h'].every((k) => Math.abs(c[k] - b[i][k]) < 1e-3)), list = made.clamps || [], was = clampsAt(res, setup), later = made.second || [];
  return near(list, was) && near(later, clampsAt(res, setup, true)) ? script : withClamps(script, list, res, setup, later) || script;
}
export const withoutClamps = (script) => String(script).replace(/^clamp\([^\n]*\n/gm, '');

// ------------------------------------------------------------------ where they go
const SIDES = [{ a: 0, end: 'min', out: -1 }, { a: 0, end: 'max', out: 1 }, { a: 1, end: 'min', out: -1 }, { a: 1, end: 'max', out: 1 }];
/** v on the grid, or near it, between lo and hi */
function onGrid(v, lo, hi, mm) {
  const k = mm ? 25.4 : 1;
  for (const s of [STEP[unit(mm)] / k, (mm ? 1 : 0.05) / k]) { const q = [Math.round(v / s), Math.ceil(lo / s - 1e-6), Math.floor(hi / s + 1e-6)].map((n) => n * s).filter((n) => n > lo - 1e-6 && n < hi + 1e-6).sort((a, b) => Math.abs(a - v) - Math.abs(b - v)); if (q.length) return q[0]; }
  return Math.max(lo, Math.min(hi, v));
}
/** a clamp of this size [across, long, high] at x, y on the block: it points in from the edge that is nearest */
export function clampOn(x, y, size, block, z = block.max[2]) {
  const far = SIDES.map((s) => Math.abs((s.a ? y : x) - block[s.end][s.a])), side = SIDES[far.indexOf(Math.min(...far))];
  return { x, y, z, w: size[side.a ? 0 : 1], d: size[side.a ? 1 : 0], h: size[2] };
}
/** so many a side [left, right, front, back] of a block this big: two for a small one, on sides that face each other, else four or more */
function howMany(block, ok) {
  const [bx, by] = [0, 1].map((a) => block.max[a] - block.min[a]), big = Math.max(bx, by) > 6, pair = [ok[0] && ok[1], ok[2] && ok[3]];
  if (!pair[0] && !pair[1]) return null;
  const many = (l, least) => Math.max(least, Math.round(l / 10));
  if (!big) { const x = pair[0] && (bx >= by - 1e-6 || !pair[1]); return x ? [1, 1, 0, 0] : [0, 0, 1, 1]; }
  if (pair[0] && pair[1]) return [many(by, 1), many(by, 1), many(bx, 1), many(bx, 1)];
  return pair[0] ? [many(by, 2), many(by, 2), 0, 0] : [0, 0, many(bx, 2), many(bx, 2)];
}
/** Clamps round a part. o: {block, part: {min, max}, size: [across, long, high], mm, reach: how far cutters come round the part, or [left, right, front,
 *  back], on: they stand on the part, free(box): nothing is cut there}
 *  -> {list, need}: need: the size [x, y] the block has to have, when its rim is too narrow */
export function placeClamps({ block, part, size, mm = false, reach = REACH, on = false, free = () => true }) {
  const [wide, long, high] = size, z = block.max[2], list = [], out4 = Array.isArray(reach) ? reach : [reach, reach, reach, reach];
  // how far each may reach in over the block
  const rim = SIDES.map((s, i) => (on ? Math.min(0.75, 0.3 * (block.max[s.a] - block.min[s.a])) : (block[s.end][s.a] - part[s.end][s.a]) * s.out - out4[i] - ROOM));
  const least = BITE[BITE.length - 1], fits = SIDES.map((s, i) => rim[i] > least - 1e-6 && block.max[1 - s.a] - block.min[1 - s.a] >= 0.75 * wide), counts = howMany(block, fits);
  if (counts) SIDES.forEach((s, i) => {
    const across = 1 - s.a, [lo, hi] = [block.min[across], block.max[across]], n = (hi - lo) / counts[i] < 1.2 * wide ? Math.min(1, counts[i]) : counts[i], edge = block[s.end][s.a], most = Math.min(rim[i], Math.max(least, long * 2 / 3));
    for (let q = 0; q < n; q++) {
      const want = lo + (hi - lo) * (q + 0.5) / n, room = [Math.min((lo + hi) / 2, lo + wide / 2), Math.max((lo + hi) / 2, hi - wide / 2)];
      let best = null;
      for (const bite of BITE.filter((b) => b < most + 1e-6)) {
        // its inner end no further in than that, and in by the least at any rate
        const at = [edge - s.out * bite + s.out * long / 2, edge - s.out * least + s.out * long / 2].sort((p, r) => p - r), c0 = onGrid(edge - s.out * bite + s.out * long / 2, ...at, mm);
        for (let k = 0, step = STEP[unit(mm)] / (mm ? 25.4 : 1); !best && k <= 2 * (hi - lo) / step; k++) {
          const t = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step;
          if (t < room[0] - step / 2 || t > room[1] + step / 2) continue;
          const u = onGrid(t, ...room, mm), c = { x: s.a ? u : c0, y: s.a ? c0 : u, z, w: s.a ? wide : long, d: s.a ? long : wide, h: high }, b = boxOf(c);
          if (list.every((o) => { const p = boxOf(o); return b.x0 > p.x1 + ROOM || b.x1 < p.x0 - ROOM || b.y0 > p.y1 + ROOM || b.y1 < p.y0 - ROOM; }) && free(b)) best = { ...c, side: i };
        }
        if (best) break;
      }
      if (best) list.push(best);
    }
  });
  // two that hold it from both ends, or two sides that meet; not only at one end
  const held = new Set(list.map((c) => c.side)).size > 1, bare = ({ side, ...c }) => c;
  if (held) return { list: list.map(bare), need: null };
  const [x, y] = [0, 1].map((a) => part.max[a] - part.min[a]), [bx, by] = [0, 1].map((a) => block.max[a] - block.min[a]), more = (a) => Math.max([bx, by][a], [x, y][a] + 2 * (Math.max(out4[2 * a], out4[2 * a + 1]) + ROOM + HOLDS)), both = Math.max(x, y) > 10;
  return { list: null, need: on ? null : [both || x >= y - 1e-6 ? more(0) : bx, both || x < y - 1e-6 ? more(1) : by] };
}

const HOLES = new Set(['spot', 'drill', 'bore', 'plunge', 'sink', 'ream', 'tap', 'thread', 'npt']);
/** the places where a cutter comes lower than the clamps' tops: a test for a box, from a plan without clamps. leave: kinds of cuts that don't count */
export function freeOf(plan, leave = []) {
  const seen = new Set(), pts = [];
  const put = (x, y, R) => { const k = `${Math.round(x * 40)} ${Math.round(y * 40)} ${R}`; if (!seen.has(k)) { seen.add(k); pts.push([x, y, R]); } };
  for (const c of plan.cuts) {
    if (c.skip || !c.tool || leave.includes(c.kind)) continue;
    const R = Math.max(c.tool.diameter, HOLES.has(c.kind) ? c.d || 0 : 0) / 2 + ROOM + 0.02;
    for (const p of c.at) if (p.path) follow([{ g: 0, x: p.x, y: p.y, z: plan.clear }, ...p.path], (m) => { if (m.z < plan.clear - 1e-6) put(m.x, m.y, R); }, 0.05); else put(p.x, p.y, R);
  }
  return (b) => pts.every(([x, y, R]) => outOf(b, x, y) > R);
}

/** The clamps a program is made with. asked: {size: [across, long, high], at: [[x, y], ...], or null: they are put where there is room}, inches;
 *  o: {bounds: the part, stock: its block, mm, plan(clamps): the plan with these}
 *  room: the least block [x, y] where only a ring is to be cut round the part (part_free.js)
 *  -> {list, plan}, or {error, need: the block's size [x, y] it takes} */
export function holdBlock(asked, { bounds, stock, mm, plan, reach, room = null }) {
  const at = { block: stock, part: bounds, size: asked.size, mm }, least = (need) => (room && need ? need.map((v, a) => Math.max(v, room[a])) : need);
  if (asked.at) { const list = asked.at.map(([x, y]) => clampOn(x, y, asked.size, stock)); return { list, plan: plan(list) }; }
  const wide = [0, 1].some((a) => stock.max[a] - stock.min[a] > bounds.max[a] - bounds.min[a] + 0.004);
  if (wide) {
    let r = placeClamps(at), n = [0, 0, 0, 0];
    // a bigger cutter goes round it than was thought, or one comes further out: as far away as they reach
    const further = (p) => {
      const used = p.cuts.filter((c) => c.tool && !c.skip), round = used.filter((c) => ROUND.has(c.kind)), far = reach(used.filter((c) => c.kind !== 'face' && !ROUND.has(c.kind)), p.clear);
      // (in a block little bigger than the part all of the rim would be cut away: with clamps on it, only a slot 1.4 of the cutter wide)
      const slot = Math.max(0.1, (p.margin || 0) + 0.02, ...round.map((c) => 1.4 * c.tool.diameter + 0.05), ...(p.cuts.some((c) => c.kind === 'face') ? used.filter((c) => c.kind !== 'face').map((c) => (c.of || ROUND.has(c.kind) ? 1.4 * c.tool.diameter + 0.05 : c.tool.diameter / 2 + 0.17)) : []));
      n = [bounds.min[0] - far.x0, far.x1 - bounds.max[0], bounds.min[1] - far.y0, far.y1 - bounds.max[1]].map((v, i) => Math.max(n[i], slot, Number.isFinite(v) ? v + 0.03 : 0));
    };
    let all = null;
    for (let turn = 0; r.list; turn++) {
      const p = plan(r.list);
      if (!p.blocked || turn > 2) return { list: r.list, plan: p };
      all ||= plan([]);
      further(all);
      further(p);
      r = placeClamps({ ...at, reach: n, free: freeOf(all, ['face', 'outline', 'edge']) });
    }
    return { error: `The rim round the part is too narrow for clamps. The block has to be ${blockWords(least(r.need), mm)} or more`, need: least(r.need) };
  }
  // on the part itself: where nothing is cut, else where only its edges are
  const all = plan([]);
  for (const leave of [['face', 'broken'], ['face', 'broken', 'bevel', 'chamfer'], ['face', 'broken', 'bevel', 'chamfer', 'rounding', 'surface', 'bulk']]) {
    const { list } = placeClamps({ ...at, on: true, free: freeOf(all, leave) });
    if (list) return { list, plan: plan(list) };
  }
  const need = least(placeClamps({ ...at, block: { min: bounds.min, max: bounds.max } }).need);
  return { error: `There is no place on the part for clamps: something is cut everywhere along its edges, or it is too small. Take a block with a rim, ${blockWords(need, mm)} or more, or a vise`, need };
}

// ------------------------------------------------------------------ what can't be cut because of them
const STANDS = /^(.*?)(the (?:clamp|screw) at \S+ \S+) stands in the (?:cutter|tool)'s way/i, ROUND = new Set(['outline', 'trim', 'edge']);
const AFTER = /still round it|still stands over it|beside it is not cut|over it is not cut|can't get to it/;            // what another cut that is left out brings with it
const small = (s) => s.charAt(0).toLowerCase() + s.slice(1);
/** what a cut's error says when a clamp is in its way */
export const inTheWay = (g) => `${g.name} stands in the cutter's way`;
/** cuts of curved faces where the clamps let the cutter go. ok(x, y); passes: [{pts, closed, ...}] */
export function clipped(passes, ok) {
  const out = [];
  for (const p of passes) {
    const pts = [];
    p.pts.forEach((b, i) => { const a = p.pts[i - 1], n = a ? Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.04) : 0; for (let j = 1; j < n; j++) pts.push(a.map((v, q) => v + (b[q] - v) * j / n)); pts.push(b); });
    const on = pts.map((q) => ok(q[0], q[1]));
    if (on.every(Boolean)) { out.push(p); continue; }
    const n = p.closed ? pts.length - 1 : pts.length, first = p.closed ? on.indexOf(false) : 0;
    let run = null;
    for (let i = 0; i < n; i++) { const q = (first + i) % n; if (!on[q]) { run = null; continue; } if (!run) out.push(run = { ...p, pts: [], closed: false }); run.pts.push(pts[q]); }
  }
  return out.filter((p) => p.pts.length > 1);
}
/** half: the clamps are moved halfway (part_moved.js): what one stands on is cut round it, and `said` tells what each warning is about.
 *  A plan that goes round the clamps (lost: holes left out, blocked: something is left out already): what one of them stands in the way of is left out and named with its place, and the rest is planned
 *  again without it. again({holes, marks, over}): planHoles() with these holes, engravings and choices; first: its plan with all of them */
export function roundClamps(again, { holes, marks, over, guard, where, stock, box = null, half = false }) {
  const PARTS = { outline: 'The way round the part is not cut where the clamps stand', face: 'The top is not faced where the clamps stand' }, partOf = (c) => (c.kind === 'face' ? 'face' : ROUND.has(c.kind) ? 'outline' : ''), off = (g) => Math.hypot(Math.max(0, box.x0 - g.x1, g.x0 - box.x1), Math.max(0, box.y0 - g.y1, g.y0 - box.y1));
  // (one so near is in the way of any cutter that goes round the part or over it: that needs no trying)
  const sure = half && box && guard.some((g) => off(g) < 0.3), first = sure || half.bridge ? Object.fromEntries(Object.keys(PARTS).filter((k) => !(over[k] || {}).skip && (sure || k === 'outline')).map((k) => [k, { ...over[k], part: true }])) : {};
  let now = { holes, marks, over: { ...over, ...first }, lost: [], blocked: false }, plan = again(now);
  if (!guard.length) return plan;
  const about = [], tell = (text, what) => { said.add(text); about.push({ text, ...what }); };
  const { margin } = plan, near = (x, y, R) => guard.find((g) => outOf(g, x, y) < R + ROOM - 1e-9), nearest = (b) => guard.map((g) => ({ g, d: Math.hypot(Math.max(0, b.x0 - g.x1, g.x0 - b.x1), Math.max(0, b.y0 - g.y1, g.y0 - b.y1)) })).sort((p, q) => p.d - q.d)[0], said = new Set(), usual = new Set(plan.cuts.map((c) => c.error).filter((e) => e && !STANDS.test(e))), lost = [];
  let stops = false;
  for (const k of Object.keys(first)) if (plan.cuts.some((c) => c.key === k && !c.skip && !c.error)) { tell(PARTS[k], { key: k }); stops = true; }
  for (let turn = 0; turn < 12; turn++) {
    // with the clamps moved halfway it is cut as far as they let it: that first, as other cuts wait for it
    const fresh = half ? new Set(plan.cuts.filter((c) => !c.skip && c.error && partOf(c) && STANDS.test(c.error) && !(now.over[partOf(c)] || {}).part).map(partOf)) : new Set();
    if (fresh.size) {
      for (const k of fresh) { now = { ...now, blocked: true, over: { ...now.over, [k]: { ...now.over[k], part: true } } }; tell(PARTS[k], { key: k }); }
      stops = true;
      plan = again(now);
      continue;
    }
    const bad = new Map(), next = { ...now, over: { ...now.over } };
    for (const c of plan.cuts) {
      if (c.skip) continue;
      if (c.tool && HOLES.has(c.kind)) for (const p of c.at) { const g = near(p.x, p.y, Math.max(c.tool.diameter, c.d || 0) / 2), h = g && now.holes.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-3); if (h) bad.set(h, g); }
      if (!c.error || !c.key) continue;
      const m = STANDS.exec(c.error);
      // (a pocket that a clamp stands in, or beside)
      const g = !m && c.of && c.of.walls.some((w) => w.clamp) ? nearest(c.of.box) : null, by = m ? m[2] : g && g.d < (c.tool ? c.tool.diameter : 0.3) + 0.15 ? g.g.name : '';
      if (!by && (!stops || (usual.has(c.error) && !AFTER.test(c.error)))) continue;
      stops = true;
      if (c.kind === 'engrave' && m) {
        const free = now.marks.filter((e) => !e.strokes.flat().some((q) => near(q.x, q.y, 0.25)));
        if (free.length < now.marks.length) { tell(`Not engraved: ${now.marks.filter((e) => !free.includes(e)).map((e) => e.text || 'its lines').join(', ')}, as ${small(m[2])} stands there`, { key: c.key }); next.marks = free; continue; }
      }
      next.over[c.key] = { ...next.over[c.key], skip: true };
      tell(ROUND.has(c.kind) ? `The way round the part is not cut${by ? `: ${small(by)} stands in it` : ''}` : c.kind === 'face' ? `The top stays as it is, ${by ? `as ${small(by)} stands on it` : 'with the clamps on it'}` : `Not cut: ${c.title.replace(/^(WALLS|CORNERS) OF (THE )?|^FINISH THE /, '')}${by ? `, as ${small(by)} stands in the way` : `: ${small(c.error).replace(/, or skip this too$/, '')}`}`, { key: c.key });
    }
    if (bad.size) {
      next.holes = now.holes.filter((h) => !bad.has(h));
      stops = true;
      for (const [h, g] of bad) { lost.push(h); const t = (h.levels.find((l) => l.thread) || {}).thread; tell(`Not made: the ${t ? t.name : 'hole'} at ${where(h)}, as ${small(g.name)} is over it or too near`, { hole: h }); }
    }
    if (next.holes === now.holes && next.marks === now.marks && JSON.stringify(next.over) === JSON.stringify(now.over)) break;
    now = { ...next, lost, blocked: stops };
    plan = again(now);
  }
  // (what a clamp keeps a cutter from; what was left out by hand is no news)
  const blocked = said.size > 0, kept = plan.cuts.filter((c) => c.of && (c.skip ? !(over[c.key] || {}).skip : c.of.walls.some((w) => w.clamp) && nearest(c.of.box).d < (c.tool ? c.tool.diameter : 0.3) + 0.15)).map((c) => ({ p: c.of, left: c.skip, wide: (c.tool ? c.tool.diameter : 0.3) + 0.1 }));
  notCut(plan, said, { stock, lost, kept, box, near, partly: half && now.over });
  plan.warnings.unshift(...said);
  return { ...plan, margin: Math.max(margin, plan.margin), blocked, lost, said: [...about, ...[...said].filter((text) => !about.some((q) => q.text === text)).map((text) => ({ text }))] };
}

const EDGES = new Set(['chamfer', 'bevel', 'broken', 'rounding']);
/** Edges are cut where the metal beside them is gone. Next to a clamp some of it stays: ways along an edge that would lead through that are taken out */
function notCut(plan, said, { stock: { min, max }, lost, kept, box, near, partly = null }) {
  if (!plan.cuts.some((c) => EDGES.has(c.kind) && !c.skip && !c.error && c.tool)) return;
  const pts = plan.cuts.flatMap((c) => (c.skip || !c.tool ? [] : c.at.flatMap((p) => [p, ...(p.path || [])]))).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), low = (k) => pts.reduce((n, p) => Math.min(n, p[k]), Infinity), high = (k) => pts.reduce((n, p) => Math.max(n, p[k]), -Infinity);
  const [X0, Y0, X1, Y1] = [low('x') - 0.2, low('y') - 0.2, high('x') + 0.2, high('y') + 0.2], cell = Math.max(0.002, Math.max(X1 - X0, Y1 - Y0) / 700), nx = Math.ceil((X1 - X0) / cell) + 1, ny = Math.ceil((Y1 - Y0) / cell) + 1, v = { nx, ny, cx: cell, cy: cell, X0, Y0 };
  // (what a round cutter leaves in a sharp corner is no matter: only where a clamp has kept one out)
  const free = [...said].some((t) => /^The way round the part is not cut/.test(t)), over = partly && (partly.face || {}).part ? Math.max(0.3, ...plan.cuts.filter((c) => c.kind === 'face' && c.tool).map((c) => c.tool.diameter / 2 + 0.15)) : 0, inBox = (b, x, y) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1;
  if (!free && !over && !kept.length && !lost.length) return;
  // 2: metal there is one of the clamps' doing, 1: it may be, or it is what a round cutter leaves in any sharp corner
  const doubt = (x, y) => {
    if (over && near(x, y, over)) return 2;
    if (lost.some((h) => Math.hypot(x - h.x, y - h.y) < h.levels[0].r + 0.02) || (free && (!box || !inBox(box, x, y)))) return 2;
    const k = kept.find(({ p }) => (inBox(p.bounds, x, y) ? p.cells[p.cellAt(x, y)] : p.open));
    return k ? (k.left || near(x, y, k.wide) ? 2 : 1) : free ? 1 : 0;
  };
  const metal = new Float32Array(nx * ny).fill(-Infinity), at = (v0, x0, n) => Math.max(0, Math.min(n, Math.round((v0 - x0) / cell)));
  for (let j = at(min[1], Y0, ny); j < at(max[1], Y0, ny); j++) metal.fill(plan.top, j * nx + at(min[0], X0, nx), j * nx + at(max[0], X0, nx));
  for (const c of plan.cuts) {
    if (c.skip || c.error || !c.tool) continue;
    if (EDGES.has(c.kind)) {
      let cutOff = false;
      const good = c.at.filter((p) => {
        // (at rapid nothing of its cone may be in metal, on the way along the edge its middle)
        const prof = c.tool.profile || {}, slope = Math.tan((prof.tip_angle || 90) * Math.PI / 360), tip = (prof.tip_dia || 0) / 2, r = Math.ceil(Math.min(0.15, c.tool.diameter / 2) / cell);
        const meets = (i, j, z) => { for (let b = Math.max(0, j - r); b <= Math.min(ny - 1, j + r); b++) for (let a = Math.max(0, i - r); a <= Math.min(nx - 1, i + r); a++) { const d = Math.hypot(a - i, b - j); if (d <= r && metal[b * nx + a] > z + Math.max(0, d * cell - tip) / slope + 0.004) return true; } return false; };
        const bad = [0, 0, 0], met = [0, 0, 0];
        // (when the clamps are moved all of an edge need not wait for the end of it)
        if (partly && p.path) { const way = without(p, ([x, y, z]) => { const i = Math.floor((x - X0) / cell), j = Math.floor((y - Y0) / cell); return i >= 0 && j >= 0 && i < nx && j < ny && z < plan.top && doubt(x, y) === 2 && (metal[j * nx + i] > z + 0.004 || meets(i, j, z)); }, plan.clear, plan.top); if (way !== p) { if (way) Object.assign(p, way); cutOff = true; if (!way) return false; } }
        let from = Infinity;
        if (p.path) follow([{ g: 0, x: p.x, y: p.y, z: plan.clear }, ...p.path], (m) => { const i = Math.floor((m.x - X0) / cell), j = Math.floor((m.y - Y0) / cell), up = !m.g && m.z > from + 1e-9; from = m.z; if (up) return; if (i >= 0 && j >= 0 && i < nx && j < ny && m.z < plan.top) { const d = doubt(m.x, m.y); if (!d) return; if (metal[j * nx + i] > m.z + 0.004) bad[d] += 1; if (!m.g && !met[d] && meets(i, j, m.z)) met[d] = 1; } }, 0.02);
        return !(bad[2] > 2 || met[2] || bad[1] > 14 || (met[1] && bad[1] > 2));
      });
      if (good.length < c.at.length || cutOff) said.add(`${c.kind === 'broken' ? 'Some sharp edges stay' : `Some of ${c.title} is not cut`}, as metal is left beside ${c.kind === 'broken' ? 'them' : 'it'} next to a clamp`);
      c.at = good;
      if (!good.length) c.skip = true;
    }
    stampCuts(metal, v, [c], plan.top);
  }
}

// ------------------------------------------------------------------ a look at the finished program, whoever made it
const crosses = (b, p, q) => {          // where the way from p to q is inside the box: its share, or null
  let [t0, t1] = [0, 1];
  for (const [a, lo, hi] of [[0, b.x0, b.x1], [1, b.y0, b.y1]]) {
    const d = q[a] - p[a];
    if (Math.abs(d) < 1e-12) { if (p[a] < lo || p[a] > hi) return null; continue; }
    const [u, v] = [(lo - p[a]) / d, (hi - p[a]) / d].sort((m, n) => m - n);
    [t0, t1] = [Math.max(t0, u), Math.min(t1, v)];
    if (t0 > t1) return null;
  }
  return t0;
};
/** how far the way p to q is from the box, and where */
function gapTo(b, p, q) {
  const t = crosses(b, p, q);
  if (t !== null) return { d: 0, at: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] };
  let best = [p, q].map((e) => ({ d: outOf(b, e[0], e[1]), at: e })).sort((m, n) => m.d - n.d)[0];
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]], l = dx * dx + dy * dy;
  if (l > 0) for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]) { const s = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / l)), at = [p[0] + dx * s, p[1] + dy * s], d = Math.hypot(at[0] - x, at[1] - y); if (d < best.d) best = { d, at }; }
  return best;
}
/** the lower part of a move, under a height; null: it is all over it, or only comes up (the way in was looked at; the very first move begins nowhere) */
function under(s, top) {
  const [a, b] = [s.start, s.end];
  if (Math.min(a[2], b[2]) >= top || (b[2] >= a[2] && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6)) return null;
  const cut = (p, q) => (p[2] < top ? p : p.map((v, i) => v + (q[i] - v) * (p[2] - top) / (p[2] - q[2])));
  return [cut(a, b), cut(b, a)];
}
/**
 * Every tool that runs into a clamp: [{tool, clamp, x, y, z, line, holder}], the first place of each. segments: the program's moves; radius(tool): the cutter's,
 * inches; holder(tool): {r, up: how far over its tip it begins}, or null when nobody knows
 */
export function clampHits(segments, clamps, radius, holder = () => null) {
  const out = new Map();
  if (!clamps.length) return [];
  const boxes = clamps.map(boxOf), tops = clamps.map((c) => c.z + c.h);
  for (const s of segments) {
    if (!s.tool) continue;
    const R = radius(s.tool) || 0, h = holder(s.tool);
    boxes.forEach((b, i) => {
      const key = `${s.tool} ${i}`;
      if (out.has(key)) return;
      for (const [r, up] of [[R, 0], ...(h ? [[h.r, h.up]] : [])]) {
        const low = under(s, tops[i] - up - 1e-4), g = low && gapTo(b, ...low);
        if (g && g.d < r - 1e-4) { out.set(key, { tool: s.tool, clamp: clamps[i], x: g.at[0], y: g.at[1], z: Math.min(low[0][2], low[1][2]), line: s.line, holder: up > 0 }); return; }
      }
    });
  }
  return [...out.values()];
}
/** 'T7 runs into the clamp at X1 Y2' for the first of them, and how many more */
export function hitWords(hits, mm) {
  if (!hits.length) return '';
  const first = hits[0], rest = hits.length - 1;
  return `${first.holder ? `The holder of T${first.tool}` : `T${first.tool}`} runs into the clamp at ${placeOf(first.clamp, mm)}${rest ? `, and ${rest} more like that` : ''}`;
}
/** Tools whose holder could meet a clamp: how far each has to stick out so that a holder this wide stays over them: [{tool, out}] */
export function stickOut(segments, clamps, wide = 1) {
  const out = new Map(), boxes = clamps.map(boxOf);
  for (const s of segments) if (s.tool) boxes.forEach((b, i) => {
    const top = clamps[i].z + clamps[i].h, low = under(s, top);
    if (low && gapTo(b, ...low).d < wide) out.set(s.tool, Math.max(out.get(s.tool) || 0, top - Math.min(low[0][2], low[1][2])));
  });
  return [...out].map(([tool, v]) => ({ tool, out: v }));
}
