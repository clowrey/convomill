// part_tight.js - tight sizes: a size with a tolerance is cut so that it comes out in the middle of it. No page here (test_part_tight.mjs).
//
// What is said: hold("hole", 0.5, "H7") and tolerance(0.005) in the part's Python (mill.py), which the page writes too. A size that may be off by more than
// SPLIT either way is cut as ever; nothing of a part without tight sizes is touched by this file.
// What is done for a tight one:
//   a hole     a reamer whose own size lies in what is allowed, else it is bored with an end mill: no drill makes it
//   the walls  of a pocket, a slot or a boss, and the outside: the cutter that cuts them to size goes round twice. The first time it leaves a few thousandths,
//              evenly; the last cuts of all tight sizes come together, after all the heavy ones, with that same cutter and as much to take off everywhere.
//              Where the wall is deep for the cutter it goes round once more, with nothing to take off but what it was pushed away by (a spring pass)
//   the middle what is drawn at 0.500 and may be 0.500 to 0.501 is cut to 0.5005
// THE STOP TO MEASURE (only when somebody asks for it: `measure` in makeProgram's options). The program ends when the first cuts are done. What a size came
// out at then, measured by hand or with the touch probe, says how much more or less the cutter takes than it should, and a second program (`sized`)
// makes the last cuts with that. Why two programs, and not a stop within one with G41/G42 and a new width in the tool table:
//   - while a program waits at an M0 the machine takes no other orders: the probe could only be moved by the program itself, with nobody holding its button
//   - the second one's ways are worked out and held against the part like all others; with G41 the control bends them itself, and nobody has looked at that
//   - a wrong number can't do much: what is measured has to be near what is expected, and no more is taken off than stands there (corrected())
import { ofPocket } from '../pockets/pocket_name.js';
import { pen, layersOf } from '../pockets/part_pockets.js';
import { isArc } from '../pockets/part_offset.js';
import { passFor } from '../tools/part_reach.js';
import { dia, widthsOf } from '../part_cam.js';

/** half of what a size may vary, in inches: with more it is cut as any other (0.05 mm is still tight) */
export const SPLIT = 0.0021;
const SAME = 6e-4, MOST = 0.0125, LEAST = 0.0008, ODD = 0.006;         // a size as it is typed; so far may the drawn wall be moved at most; so little is no cut any more; so much more or less than expected is no worn cutter
const DEEP = 3;                                                        // times its diameter: from there on a cutter gives way so much that it goes round once more

/** What the part says of its sizes, in inches: {all: {lo, hi, said} or null, list: [{what, size, lo, hi, said}], hold}, or null: nothing */
export function tightOf(part) {
  const k = part.units === 'mm' ? 1 / 25.4 : 1, rows = (part.tight || []).map((q) => ({ what: q.what, size: q.size * k, lo: q.lo * k, hi: q.hi * k, said: q.said, ...(q.step ? { step: true } : {}) }));
  if (!rows.length) return null;
  const list = rows.filter((q) => q.what !== 'all'), all = rows.find((q) => q.what === 'all') || null;
  // (holes that a reamer may make: part_cam.js asks for them while it plans)
  return { all, list, fits: list.filter((q) => q.what === 'hole' && isTight(q)) };
}
/** the wishes about the stop to measure as they are kept with a program, cleaned: {measure, sized} */
export const cleanStop = (c) => { const n = (v) => (Number(v) > 0 && Number(v) < 1000 ? Number(v) : null), s = c && c.sized; return { ...(c && c.measure === true ? { measure: true } : {}), ...(s && typeof s === 'object' ? { sized: Object.fromEntries(Object.entries(s).slice(0, 200).map(([id, v]) => [String(id).slice(0, 80), (Array.isArray(v) ? v : [v]).slice(0, 12).map(n)])) } : {}) }; };
export const isTight = (q) => (q.hi - q.lo) / 2 <= SPLIT || q.lo > 1e-6 || q.hi < -1e-6;
/** does this reamer make a hole of size d that is to be held: what it cuts is a little wider than it is itself */
export const reamsFor = (fits, t, d) => (fits || []).some((q, _i, all) => Math.abs(q.size - d) < 3e-4 && !all.some((o) => Math.abs(o.size - d) < Math.abs(q.size - d) - ONE) && t.diameter >= d + q.lo - 2e-5 && t.diameter <= d + q.hi - Math.min(2e-4, (q.hi - q.lo) / 4) + 2e-5);

/** round and square things that stand in a pocket: [{size, axis}] */
function bossesOf(p) {
  const out = [], put = (size, axis) => { if (!out.some((q) => q.axis === axis && Math.abs(q.size - size) < 1e-4)) out.push({ what: 'boss', size, axis, side: 'out' }); };
  // (metal beside the wall on its inner side, not in the middle: there may be a bore, as in the ring that centers a disc)
  const within = (w) => { const a = w.a0 + w.sw / 2, r = w.r - Math.min(0.005, w.r / 2); return p.blocked(w.cx + r * Math.cos(a), w.cy + r * Math.sin(a)); };
  const walls = p.walls.filter((w) => !w.clamp), arcs = walls.filter((w) => isArc(w) && within(w));
  for (const a of arcs) if (arcs.filter((b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < 1e-4 && Math.abs(a.r - b.r) < 1e-4).reduce((n, b) => n + Math.abs(b.sw), 0) > 4.7) put(2 * a.r, '');
  for (const [axis, u, v] of [['X', 'x', 'y'], ['Y', 'y', 'x']]) {
    const flat = walls.filter((w) => !isArc(w) && Math.abs(w[`${u}0`] - w[`${u}1`]) < 1e-5);
    for (const a of flat) for (const b of flat) {
      const wide = b[`${u}0`] - a[`${u}0`], lo = Math.max(Math.min(a[`${v}0`], a[`${v}1`]), Math.min(b[`${v}0`], b[`${v}1`])), hi = Math.min(Math.max(a[`${v}0`], a[`${v}1`]), Math.max(b[`${v}0`], b[`${v}1`]));
      if (wide < 0.02 || hi - lo < 0.02) continue;
      const mid = (lo + hi) / 2, solid = (at) => (axis === 'X' ? p.blocked(at, mid) : p.blocked(mid, at));
      if (Array.from({ length: 9 }, (_v, i) => a[`${u}0`] + wide * (i + 0.5) / 9).every(solid) && !solid(a[`${u}0`] - 0.005) && !solid(b[`${u}0`] + 0.005)) put(wide, axis);
    }
  }
  return out;
}
/** What a plan makes that has a size: [{id, what, name, cut: the last one along its walls, sizes: [{what, size, axis: 'X', 'Y' or '', side: 'in' | 'out'}], n, at: [[x, y], ...]}] */
export function featuresOf(plan) {
  const cuts = plan.cuts.filter((c) => !c.skip && c.tool && !c.error && c.at.length), out = [], seen = new Set();
  for (const h of plan.holes || []) for (const l of h.levels) {
    const d = 2 * l.r, id = `hole ${dia(d)}`;
    if (l.type !== 'cyl' || l.thread || l.drilled || seen.has(id)) continue;
    seen.add(id);
    const turn = { ream: 0, bore: 1, plunge: 2, drill: 3 }, c = cuts.filter((q) => q.kind in turn && Math.abs(q.d - d) < 3e-4 && !/^(clear|pilot) /.test(q.key)).sort((a, b) => turn[a.kind] - turn[b.kind])[0];
    if (c) out.push({ id, what: 'hole', name: 'Hole', cut: c, sizes: [{ what: 'hole', size: d, axis: '', side: 'in' }], n: c.at.length, at: c.at.map((p) => [p.x, p.y]), threads: plan.holes.some((q) => q.levels.some((m) => m.thread && Math.abs(2 * m.r - d) < 3e-4)) });
  }
  for (const p of new Set(cuts.filter((c) => c.kind === 'pocket' || c.kind === 'walls').map((c) => c.of))) {
    const mine = cuts.filter((c) => c.of === p), first = mine.find((c) => c.kind === 'pocket'), c = mine.find((q) => q.kind === 'walls') || first, open = p.open || {}, b = p.box, slot = /SLOT/.test(c.title), wide = widthsOf(p);
    const sizes = [...(open.x0 || open.x1 ? [] : [{ what: slot ? 'slot' : 'pocket', size: wide[0], axis: 'X', side: 'in' }]), ...(open.y0 || open.y1 ? [] : [{ what: slot ? 'slot' : 'pocket', size: wide[1], axis: 'Y', side: 'in' }]), ...bossesOf(p)];
    out.push({ id: c.key, what: 'pocket', name: slot ? 'Slot' : p.through ? 'Window' : p.open ? 'Step' : 'Pocket', cut: c, first, sizes, n: 1, at: [[(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]] });
  }
  const e = cuts.find((c) => c.kind === 'edge') || cuts.find((c) => c.kind === 'outline'), o = plan.outline && plan.outline.box;
  if (e && o) out.push({ id: 'outside', what: 'outside', name: 'Outside', cut: e, sizes: [{ what: 'outside', size: o.x1 - o.x0, axis: 'X', side: 'out' }, { what: 'outside', size: o.y1 - o.y0, axis: 'Y', side: 'out' }], n: 1, at: [[(o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2]] });
  return out;
}
/** of what is said of sizes near this one: the nearest, and of those that are one size (a list of sizes has four decimals) the last that was said */
const ONE = 1.2e-4;
const nearest = (list, size) => { const least = Math.min(...list.map((q) => Math.abs(q.size - size))); return list.filter((q) => Math.abs(q.size - size) <= least + ONE).pop(); };
const matches = (q, s) => Math.abs(q.size - s.size) < SAME && (q.what === s.what || ({ pocket: 'slot', slot: 'pocket' })[q.what] === s.what);
/**
 * Every size of the plan with what is asked of it. -> {features: [{...featuresOf()'s, sizes: with lo, hi, said, own: named itself, not by the general one}, tight,
 *  s: how much stays on its walls, each side, where they are drawn (less than 0: a hole that is cut wider), clash: two sizes of it can't both be held}], lost: what is asked for and not found}
 */
export function askedOf(plan, tight) {
  const found = new Set(), features = featuresOf(plan).map((f) => {
    const sizes = f.sizes.map((s) => { const q = nearest(tight.list.filter((t) => matches(t, s)), s.size); if (q) found.add(q); const by = q || tight.all; return by ? { ...s, lo: by.lo, hi: by.hi, said: by.said, own: !!q, ...(by.step ? { step: true } : {}) } : s; }), some = sizes.filter((s) => s.said);
    const range = (list) => list.reduce(([a, b], s) => (s.side === 'in' ? [Math.max(a, -s.hi / 2), Math.min(b, -s.lo / 2)] : [Math.max(a, s.lo / 2), Math.min(b, s.hi / 2)]), [-Infinity, Infinity]);
    const own = some.filter((s) => s.own), all = range(some), mine = range(own), use = all[0] <= all[1] + 1e-7 ? all : own.length && mine[0] <= mine[1] + 1e-7 ? mine : range(some.slice(0, 1));
    // (what is said of all sizes is not meant for the holes of threads, which one drill makes together with those of the same size)
    return { ...f, sizes, tight: some.some((s) => isTight(s) && (s.own || !f.threads)), s: some.length && Number.isFinite(use[0]) ? Math.round((use[0] + use[1]) / 2 * 1e6) / 1e6 + 0 : 0, clash: all[0] > all[1] + 1e-7 };
  });
  return { features, lost: tight.list.filter((q) => !found.has(q)) };
}

/** the widest end mill for a hole that is held: it needs room to go round a second time */
export const widestHeld = (d) => Math.min(0.85 * d, d - 0.03);
const mills = (c) => (c.choices || []).filter((t) => t.use === 'mill');
/** Other tools for what is to be held: a hole that a drill made, or a cutter as wide as its slot, which has nothing to take off a second time.
 *  -> {over: with them, changed, why: Map(id -> why it can't be)}. mine: what somebody has picked by hand stays */
export function toolsWanted(plan, tight, over, mine = over) {
  const next = { ...over }, why = new Map();
  let changed = false;
  const put = (key, t, held = false) => { if ((mine[key] || {}).tool || (next[key] || {}).tool === t.tool) return false; next[key] = { ...next[key], tool: t.tool, ...(held ? { held: t.tool } : {}) }; changed = true; return true; };
  const best = (list, wide, deep, corner = Infinity) => list.filter((t) => t.diameter <= wide + 1e-6 && 8 * t.diameter >= deep).sort((a, b) => (4 * b.diameter >= deep) - (4 * a.diameter >= deep) || (b.diameter <= 2 * corner + 1e-3) - (a.diameter <= 2 * corner + 1e-3) || b.diameter - a.diameter || a.tool - b.tool)[0];
  for (const f of askedOf(plan, tight).features) {
    if (!f.tight || f.cut.kind === 'ream') continue;
    const c = f.cut, deep = Math.max(...c.at.map((p) => (p.metal ?? p.top ?? p.from) - p.z));
    if (f.what === 'hole') {
      const d = c.d;
      if (c.kind === 'bore' && c.use === 'mill' && !c.at.some((p) => p.path) && c.tool.diameter <= d - 0.02) continue;
      const t = best(mills(c), widestHeld(d), deep);
      if (!t || !put(c.key, t, true)) why.set(f.id, t ? 'the tool picked for it makes it no closer than itself' : `there is no reamer of its size and no end mill of ${dia(widestHeld(d))} or less that reaches ${dia(deep)} deep`);
    } else if (f.what === 'pocket') {
      const p = c.of, wide = Math.min(p.narrow - 0.03, 0.85 * p.narrow);
      if (c.kind === 'walls' && c.toSize && c.tool.diameter <= p.narrow - 0.02) continue;
      const t = best(mills(c), wide, deep, p.corner);
      if (!t) { why.set(f.id, `there is no end mill of ${dia(wide)} or less that reaches ${dia(deep)} deep`); continue; }
      const a = put(`walls ${f.id.replace(/^\w+ /, '')}`, t), b = !f.first || f.first.tool.diameter <= p.narrow - 0.02 || put(f.first.key, t);
      if (!a || !b) why.set(f.id, 'the cutter picked for it is as wide as its narrowest place');
    }
  }
  return { over: next, changed, why };
}

/** the last cut of a bored hole: down its middle, onto the wall and off it along quarter circles, a full turn or two. Of two the first one leaves a little for the second, so that both have something to cut
 *  (left: what stands on its wall, each side) */
function boredTo(x, y, D, d, { from, z, clear, pass, again, against, left = 0 }) {
  const moves = [], go = pen(moves), end = (d - D) / 2, r = end - (again ? 0.4 * left : 0), a = Math.min(r * 0.5, 0.1), m = against ? -1 : 1, sw = m * Math.PI / 2, lap = m * Math.min(0.06, 0.25 * D, 0.5 * end) / end;
  // (where there is room it goes down beside the wall, and from one layer to the next there: all that it would go to the middle and back is air)
  const near = 0.29 * r > left + 0.01;
  go.over(x, y);
  if (near) go.over(x + r - a, y - m * a);
  go.up(from);
  for (const h of layersOf(from, z, pass)) {
    if (near) go.over(x + r - a, y - m * a);
    if (h < go.z) go.down(h, 'wall');
    if (!near) go.line(x + r - a, y - m * a, 'wall');
    go.along({ cx: x + r - a, cy: y, r: a, a0: -m * Math.PI / 2, sw }, 'wall');
    go.along({ cx: x, cy: y, r, a0: 0, sw: 4 * sw }, 'wall');
    if (again) { go.line(x + end, y, 'wall'); go.along({ cx: x, cy: y, r: end, a0: 0, sw: 4 * sw }, 'wall'); }
    // (a little over its beginning, so that no mark stays there)
    go.along({ cx: x, cy: y, r: end, a0: 0, sw: lap }, 'wall');
    go.along({ cx: x + (end - a) * Math.cos(lap), cy: y + (end - a) * Math.sin(lap), r: a, a0: lap, sw }, 'wall');
    if (!near) go.line(x, y, 'wall');
  }
  go.up(clear);
  return moves;
}

/** What a measured size says: e: how much more the cutter leaves, each side, than it should. s: what is to stay in the end, was: what the first cut was to leave.
 *  -> {s: what the last cut's way is to leave for that, done: it is good already, off: e} or {why} */
export function corrected(sizes, got, s, was, show = dia) {
  const each = sizes.map((q, i) => ({ q, v: got && got[i] })).filter(({ v }) => Number.isFinite(v) && v > 0).map(({ q, v }) => { const is = q.side === 'in' ? q.size - 2 * was : q.size + 2 * was; return { q, v, is, e: (q.side === 'in' ? is - v : v - is) / 2 }; });
  if (!each.length) return { s, off: null };
  const bad = each.find(({ e }) => Math.abs(e) > ODD), off = each.reduce((n, q) => n + q.e, 0) / each.length;
  if (bad) return { why: `${show(bad.v)} was measured where ${show(bad.is)} should be now: that is too far off for a cutter. Measure again, and look which cutter is in` };
  if (Math.max(...each.map((q) => q.e)) - Math.min(...each.map((q) => q.e)) > 0.0012) return { why: `its two sizes don't agree: one says that the cutter takes more, the other less. Measure them again` };
  const stands = was + off - s;                                     // so much is left to take off, each side
  if (stands >= LEAST) return { s: s - off, off };
  const fine = each.every(({ q, v }) => q.lo === undefined || (v >= q.size + q.lo - 1e-6 && v <= q.size + q.hi + 1e-6));
  return fine ? { done: true, off } : { why: stands < 0 ? 'more is gone already than should be: nothing can be put back' : `only ${show(Math.max(0, stands))} is left to take off, which is too little for a cut` };
}

const LATE = new Set(['outline', 'trim', 'edge']), HEAVY = new Set(['face', 'pocket', 'rest', 'walls', 'fillet', 'spot', 'drill', 'bore', 'plunge']);
/**
 * The plan's cuts with the last ones for its tight sizes, put in their order. The plan is changed.
 * o: {over: speeds that somebody typed for the last cuts, measure: true: the program ends before them, sized: {id: [what was measured, for each of its sizes, or null]}: only what comes from there on, mm, copies: several parts}
 * -> {sizes: [{id, what, name, how: 'ream' | 'finish' | 'cut', tool, n, at, key: its last cut, sizes: [{what, axis, side, size, lo, hi, said, own, want, first: what it should measure at the stop}], why, off}], warnings, errors, stop: is there anything to measure}
 */
export function splitCuts(plan, tight, o = {}) {
  const show = (v) => (o.mm ? `${(v * 25.4).toFixed(3)} mm` : `${v.toFixed(4)} in`), { features, lost } = askedOf(plan, tight), out = { sizes: [], warnings: [], errors: [], stop: false }, last = [], why = o.why || new Map();
  /** a thinner cutter that makes what is too narrow for c goes along c's walls too, at the ends of its places: that has to be when they are to size, or it takes there what stays for the last cut */
  const after = new Map(), behind = (c, s) => {
    const thin = c.ahead && plan.cuts.find((q) => q.key === c.ahead && !q.skip && !q.error && q.again);
    if (!thin) return;
    try { if (s) thin.at = thin.again(s); } catch { /* as it is drawn, then */ }
    after.set(thin, c);
  };
  for (const q of lost) out.warnings.push(`Not held: ${q.what} ${show(q.size)}, ${q.said}: no such size is cut from this side`);
  for (const f of features) {
    const c = f.cut, some = f.sizes.filter((s) => s.said);
    if (!some.length) continue;
    const row = { id: f.id, what: f.what, name: f.name, how: c.kind === 'ream' ? 'ream' : 'cut', tool: c.tool.tool, n: f.n, at: f.at, key: c.key, sizes: f.sizes }, name = `${f.name} ${f.sizes.filter((s) => s.said).map((s) => show(s.size).replace(/ .*/, '')).join(' × ')}`;
    const tell = (text) => { row.why = text; if (some.some((s) => s.own)) out.warnings.push(`${name} may not come out as asked for: ${text}`); };
    out.sizes.push(row);
    if (f.clash) out.warnings.push(`${name}: its sizes can't all be held by one cutter that goes round it. The first one is`);
    const sure = (s) => f.sizes.map((q) => (q.said ? { ...q, want: q.side === 'in' ? q.size - 2 * s : q.size + 2 * s } : q));
    row.sizes = sure(0);
    if (!f.tight) continue;
    if (c.kind === 'ream') { row.sizes = sure((f.sizes[0].size - c.tool.diameter) / 2); c.close = true; if (!o.halves) last.push(c); continue; }           // (with clamps that are moved halfway each cut stays in its half)
    if (why.has(f.id)) { tell(why.get(f.id)); continue; }
    if (o.halves) { tell('the clamps are moved halfway, and there it is cut only once'); continue; }
    if (!c.toSize) { tell('it is cut only once'); continue; }
    if (Math.abs(f.s) > MOST) { tell('that is too far from the size it is drawn at: draw it at the size it is to have'); continue; }
    const D = c.tool.diameter, a = Math.round(Math.min(0.005, 0.025 * D) * 1e5) / 1e5, was = f.s + a, deep = Math.max(...c.at.map((p) => (p.metal ?? p.from) - p.z)), again = deep > DEEP * D ? 1 : 0, r = corrected(f.sizes, (o.sized || {})[f.id], f.s, was, show);
    // a bore with a keyway, or with anything else that opens it, is a part of a window: the window's thin cutter leaves as much on all of its walls, this one takes that off the bore, and the thin one goes only once more along the rest
    const opened = f.what === 'hole' ? plan.cuts.find((q) => q.kind === 'walls' && !q.skip && !q.error && q.toSize && q.of && q.of.through && q.at.length === 1 && c.at.some((p) => q.of.walls.some((w) => w.r && Math.abs(2 * w.r - c.d) < 3e-4 && Math.hypot(w.cx - p.x, w.cy - p.y) < 1e-3))) : null;
    let ways, rest1 = null;
    if (opened && !last.some((q) => q.of === opened.of)) try {
      const t = opened.tool.diameter, along = (x, y) => !c.at.some((p) => Math.hypot(x - p.x, y - p.y) < (c.d - t) / 2 + 5e-4);
      rest1 = { first: opened.toSize(a, null), last: opened.toSize(0, a, passFor(opened.tool, 1.5 * t), 0, along) };
    } catch { rest1 = null; }
    try { ways = r.why || r.done ? null : { first: c.toSize(was, null), last: c.toSize(r.s, was, passFor(c.tool, 3 * D), again) }; } catch (e) { tell(`its last cut can't be worked out: ${e.message}`); continue; }
    if (o.sized && r.why) { out.errors.push(`${name}: ${r.why}`); continue; }
    Object.assign(row, { how: 'finish', key: `size ${c.key}`, left: a, sizes: sure(f.s).map((q) => ({ ...q, first: q.side === 'in' ? q.size - 2 * was : q.size + 2 * was })), ...(r.off === null || r.off === undefined ? {} : { off: r.off }), ...(r.done ? { done: true } : {}) });
    if (r.done) { behind(c, f.s); out.warnings.push(`${name} is good already: it gets no other cut`); continue; }
    out.stop = true;
    const mine = (o.over || {})[row.key] || {}, feed = Math.min(c.feed, (mine.rpm || c.rpm) * ((c.tool.profile || {}).flutes || 2) * Math.sqrt(8 * D / 2 * 1.5e-5));            // (no tooth's mark deeper than 15 millionths)
    last.push({ key: row.key, kind: c.kind, use: 'mill', title: `TO SIZE: ${ofPocket(c.title).replace(/^WALLS OF |^FINISH THE /, '')}`, d: c.d, of: c.of, nest: c.nest, tool: c.tool, choices: [], must: true, skip: false, error: '', close: true, rpm: mine.rpm || c.rpm, feed: mine.feed || Math.floor(feed * 10) / 10, layer: passFor(c.tool, 3 * D),
      notes: [`takes the last ${show(a)}${r.off ? `. By what was measured this cutter leaves ${show(Math.abs(r.off))} each side too ${r.off > 0 ? 'much' : 'little'}: that is taken care of` : ''}`, ...(again ? ['goes round twice: the wall is deep for this cutter'] : [])], at: ways.last });
    if (rest1) {
      last.push({ key: `size ${opened.key}`, kind: opened.kind, use: 'mill', title: `TO SIZE: REST OF ${ofPocket(opened.title).replace(/^WALLS OF |, AND NARROW PLACES$/g, '')}`, d: opened.d, of: opened.of, nest: opened.nest, tool: opened.tool, choices: [], must: true, skip: false, error: '', close: true, rpm: opened.light ? Math.min(opened.rpm, opened.light.rpm) : opened.rpm, feed: opened.feed, layer: passFor(opened.tool, 1.5 * opened.tool.diameter),
        notes: [`takes the last ${show(a)} off what opens the bore, as a keyway`], at: rest1.last, comes: [] });
      opened.at = rest1.first;
      opened.notes = [...opened.notes, `${show(a)} stays for the last cut`];
    }
    behind(c, f.s);
    if (Array.isArray(ways.first)) c.at = ways.first; else Object.assign(c, ways.first);
    c.rect = null;
    c.comes = [];                       // (what the list of cuts says it measures: next_measure.js goes by that)
    last[last.length - 1].comes = f.what === 'hole' || f.sizes.length === 2 ? row.sizes.map((q) => +(q.want ?? q.size).toFixed(5)) : [];
    c.notes = [...c.notes, `${show(a)} stays for the last cut`];
  }
  if (!last.length && !after.size) return out;
  // the heavy cuts, then the tight ones, then what is only light: but never the way round the part before them where that lets go of it
  const mine = new Set([...last, ...after.keys()]), cuts = plan.cuts.filter((c) => !mine.has(c)), outside = [...mine].some((c) => c.kind === 'edge'), held = !!(plan.ground && plan.ground.jaws) && !plan.tabbed, early = (c) => HEAVY.has(c.kind) && !c.late, round = (c) => LATE.has(c.kind), first = outside || held;
  const group = (c) => (early(c) ? 0 : round(c) && first ? 1 : 3), order = [0, 1].flatMap((n) => cuts.filter((c) => group(c) === n)), rest = cuts.filter((c) => group(c) === 3);
  // (the tool that is in goes on, and each tool comes once)
  const tools = [...new Set([...order].reverse().filter((c) => !c.skip && c.tool).map((c) => c.tool))], at = (c) => { const i = tools.indexOf(c.tool); return c.kind === 'ream' ? 1e3 + i : i < 0 ? 1e4 : i; };
  last.sort((x, y) => at(x) - at(y));
  for (const [thin, c] of after) { const k = last.findIndex((q) => q.key === `size ${c.key}`); last.splice(k + 1, 0, thin); }
  const stops = out.stop && o.measure && !o.sized && !o.copies && !o.halves;
  if (o.measure && !stops && out.stop && !o.sized) { out.stop = false; out.warnings.push('No stop to measure: that is for one part at a time, held in one way'); }
  if (o.copies || o.halves) out.stop = false;
  // (out of a block that is only held by tabs then: what is inside gets its last cut before the way round it, where nothing is to be measured in between)
  const inside = held || !outside || stops || o.sized ? [] : last.filter((c) => c.kind !== 'edge');
  if (inside.length) { order.splice(order.filter((c) => group(c) === 0).length, 0, ...inside); last.splice(0, last.length, ...last.filter((c) => !inside.includes(c))); }
  plan.whole = [...order, ...last, ...rest];                         // (the piece when all of it is done: heightsOf() in part_make.js)
  plan.cuts = o.sized && !o.copies ? [...last, ...rest] : stops ? order : [...order, ...last, ...rest];
  if (stops) { out.ends = true; plan.ending = ['measure now, with the part still clamped:', ...out.sizes.filter((q) => q.how === 'finish').map((q) => `${q.name}${q.n > 1 ? `, one of ${q.n}` : ''}: ${q.sizes.filter((s) => s.first).map((s) => `${s.what === 'boss' ? 'boss ' : ''}${s.axis ? `${s.axis} ` : ''}${show(s.first)}`).join(', ')}`)]; }
  if (o.sized) plan.ahead = 'the last cuts: the part is clamped as it was, and nothing was zeroed anew';
  return out;
}
/** the hook for a bored hole: c as it is planned, sized(d): how it is bored to another size, o: {clear, against} -> c.toSize as splitCuts() asks for it */
export const boreHook = (c, sized, { clear, against }) => (s, was, pass, again) => (was === null ? { d: c.d - 2 * s, ...sized(c.d - 2 * s) }
  : c.at.map((p) => ({ x: p.x, y: p.y, from: p.metal ?? p.from, z: p.z, path: boredTo(p.x, p.y, c.tool.diameter, c.d - 2 * s, { from: (p.metal ?? p.from) + 0.05, z: p.z, clear, pass, again, against, left: was - s }) })));

/** Can this machine hold it: {repeat, lost: [x, y]} in inches as "Check the machine" has found them -> words, or '' */
export function machineSays(q, m, show = dia) {
  if (!m) return '';
  const half = (q.hi - q.lo) / 2, off = Math.max(0, ...[m.repeat, ...(m.lost || [])].filter(Number.isFinite));
  return off > half ? `This machine was measured to be ${show(off)} off at times: closer than ${show(half)} is luck` : off > half / 2 ? `This machine was measured to be ${show(off)} off at times: that is most of what is allowed` : '';
}
