// part_measures.js - "Measure it with the probe": which sizes of the finished part, still clamped after its run, a touch probe can measure, where it touches
// for each, and why the others are left out. The sizes come from the part's own shape, the free ways from what the cuts have left of the block
// (touch_plan.js). part_probe.py in the service makes the touches, next_inspect.js is the page. No page here (tested with node --test).
//
//   round    a bore or a round boss: left and right, then front and back through the middle that was found
//   width    between two flat walls that face each other along X or Y (a pocket, a slot), or on both sides of what stands (a boss, the part itself)
//   depth    from the part's top, where the first touch is made, down to a floor
// Left out: threads, slanted walls, sizes along another direction than X and Y, and what lies in the jaws or under the part.
import { skinOf } from '../holes/part_holes.js';
import { HOW, metalOf, against, roomiest, whyNot, inOrder } from './touch_plan.js';

const NEAR = 1e-4, FEW = 8;                         // FEW: so many are proposed at most
const key = (...v) => v.map((x) => Math.round(x / NEAR)).join(' ');

/** Is the point (a, b), with e to spare each way, on a face that is given as flat triangles? */
const on = (tris, a, b, e = 0) => (e ? [[0, 0], [e, 0], [-e, 0], [0, e], [0, -e]] : [[0, 0]]).every(([i, j]) => tris.some((t) => {
  const [p, q] = [a + i, b + j], d = (t[2] - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (t[3] - t[1]);
  if (Math.abs(d) < 1e-14) return false;
  const u = ((p - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (q - t[1])) / d, v = ((t[2] - t[0]) * (q - t[1]) - (p - t[0]) * (t[3] - t[1])) / d;
  return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6;
}));
/** the upright and the level faces of the part in a setup: {walls: [{axis, v, sign: which way it looks, lo, hi, t0, t1, on(t, z)}],
 *  rounds: [{x, y, r, hole, lo, hi, on(angle, z)}], floors: [{z, at: places on it}], slant: how many upright walls look another way} */
export function facesOf(res, setup) {
  const skin = skinOf(res, setup), { tri } = skin, walls = [], rounds = new Map(), floors = [];
  let slant = 0;
  for (const f of skin.faces) {
    const each = (put) => { const out = []; for (let t = f.t0 * 9; t < (f.t0 + f.t) * 9; t += 9) out.push(put(t)); return out; };
    if (f.type === 'CYLINDER' && f.axis && Math.abs(skin.turn(f.axis.slice(3))[2]) > 1 - 1e-6) {
      const [x, y] = skin.put(f.axis.slice(0, 3)), r = f.radius * skin.k, k = `${key(x, y, r)} ${f.hole ? 1 : 0}`;
      if (!rounds.has(k)) rounds.set(k, { x, y, r, hole: !!f.hole, lo: Infinity, hi: -Infinity, tris: [] });
      const q = rounds.get(k);
      q.lo = Math.min(q.lo, f.lo);
      q.hi = Math.max(q.hi, f.hi);
      q.tris.push(...each((t) => [0, 3, 6].flatMap((i) => [Math.atan2(tri[t + i + 1] - y, tri[t + i] - x), tri[t + i + 2]])));
    } else if (f.type === 'PLANE') {
      const n = [0, 0, 0];
      each((t) => { const u = [3, 4, 5].map((i) => tri[t + i] - tri[t + i - 3]), w = [6, 7, 8].map((i) => tri[t + i] - tri[t + i - 6]); n[0] += u[1] * w[2] - u[2] * w[1]; n[1] += u[2] * w[0] - u[0] * w[2]; n[2] += u[0] * w[1] - u[1] * w[0]; });
      const l = Math.hypot(...n);
      if (!(l > 1e-9)) continue;
      const a = n.findIndex((v) => Math.abs(v) > (1 - 1e-7) * l);
      if (a < 0) { if (Math.abs(n[2]) < 1e-6 * l) slant += 1; continue; }
      if (a === 2) {
        if (n[2] < 0) continue;
        // places on it: a grid, some hundreds at most
        const at = [], [bx, by] = [0, 1].map((i) => [Math.min(...f.pts.map((p) => p[i])), Math.max(...f.pts.map((p) => p[i]))]), step = Math.max(0.03, Math.sqrt((bx[1] - bx[0]) * (by[1] - by[0]) / 500)), flat = each((t) => [0, 1, 3, 4, 6, 7].map((i) => tri[t + i]));
        for (let y = by[0] + step / 2; y < by[1]; y += step) for (let x = bx[0] + step / 2; x < bx[1]; x += step) if (on(flat, x, y)) at.push([x, y]);
        floors.push({ z: f.lo, at });
        continue;
      }
      const b = 1 - a, tris = each((t) => [0, 3, 6].flatMap((i) => [tri[t + i + b], tri[t + i + 2]])), ts = f.pts.map((p) => p[b]);
      walls.push({ axis: a, v: f.pts[0][a], sign: Math.sign(n[a]), lo: f.lo, hi: f.hi, t0: Math.min(...ts), t1: Math.max(...ts), on: (t, z) => on(tris, t, z, 0.015) });
    }
  }
  const turn = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  /** is this height on the round wall in that direction? */
  const round = (tris) => (a, z) => on(tris.map((t) => [turn(t[0] - a), t[1], turn(t[2] - a), t[3], turn(t[4] - a), t[5]]).filter((t) => Math.max(t[0], t[2], t[4]) - Math.min(t[0], t[2], t[4]) < Math.PI), 0, z, 0.015);
  return { slant, walls, floors, rounds: [...rounds.values()].map(({ tris, ...q }) => ({ ...q, on: round(tris) })) };
}

/** heights to touch an upright wall at that reaches from lo to hi: its middle first */
const levels = (lo, hi) => { const [a, b] = [lo + 0.02, hi - 0.045]; return a > b ? [] : [0.5, 0.65, 0.35, 0.8, 0.2, 0.95, 0.05].map((f) => a + f * (b - a)); };
/** places along a wall: its middle first */
const along = (t0, t1) => [0, 0.12, -0.12, 0.24, -0.24, 0.34, -0.34, 0.42, -0.42, 0.47, -0.47].map((f) => (t0 + t1) / 2 + f * (t1 - t0));
/** of several reasons the one that says most */
const worst = (list) => list.find((k) => !['stem', 'metal', 'low', 'none', 'round'].includes(k)) || ['stem', 'round', 'metal', 'low'].find((k) => list.includes(k)) || 'none';

/** a flat or round wall touched from its open side, beginning `out` before it: a touch, or why not */
const OUTS = [0.25, 0.15, 0.1, 0.06];
function sideTouch(m, tip, axis, sign, v, t, z) {
  let why = 'none';
  for (const out of OUTS) {
    const s = v - sign * (tip.r + out), near = v - sign * tip.r, rect = [0, 0, 0, 0], e = 1.5 * m.cell;
    rect[axis] = Math.min(s, near);
    rect[axis + 2] = Math.max(s, near);
    rect[1 - axis] = rect[3 - axis] = t;
    const no = against(m, tip, rect, z, sign > 0 ? [axis, -Infinity, v - e] : [axis, v + e, Infinity]);
    if (!no) return { x: axis ? t : s, y: axis ? s : t, z, axis: 'XY'[axis], sign, to: v, gap: Math.min(HOW.gap, out), allow: HOW.allow };
    why = no;
  }
  return why;
}
/** Between two walls that look at each other, or round what stands between them: {touches}, or {why} */
function widthOf(m, tip, a, b, inside) {
  const [axis, wide] = [a.axis, b.v - a.v], t0 = Math.max(a.t0, b.t0), t1 = Math.min(a.t1, b.t1), lo = Math.max(a.lo, b.lo), hi = Math.min(a.hi, b.hi);
  if (inside && wide < 2 * tip.r + 0.04) return { why: 'narrow' };
  const all = levels(lo, hi), whys = [];
  if (!all.length) return { why: 'shallow' };
  for (const t of along(t0, t1)) for (const c of all) {
    if (!a.on(t, c) || !b.on(t, c)) continue;
    const z = c - tip.r;
    if (inside) {
      const e = 1.5 * m.cell, rect = [0, 0, 0, 0], mid = (a.v + b.v) / 2, reach = wide / 2 - tip.r;
      rect[axis] = a.v + tip.r;
      rect[axis + 2] = b.v - tip.r;
      rect[1 - axis] = rect[3 - axis] = t;
      const no = against(m, tip, rect, z, [axis, a.v + e, b.v - e]);
      if (no) { whys.push(no); continue; }
      return { touches: [[1, b.v], [-1, a.v]].map(([sign, to]) => ({ x: axis ? t : mid, y: axis ? mid : t, z, axis: 'XY'[axis], sign, to, gap: Math.min(HOW.gap, reach), allow: HOW.allow })) };
    }
    const p = sideTouch(m, tip, axis, 1, a.v, t, z), q = typeof p === 'string' ? p : sideTouch(m, tip, axis, -1, b.v, t, z);
    if (typeof q !== 'string') return { touches: [p, q] };
    whys.push(q);
  }
  return { why: whys.includes('metal') && hi - lo < tip.r + 0.08 ? 'shallow' : worst(whys) };
}
function roundOf(m, tip, q) {
  if (q.hole && 2 * q.r < 2 * tip.r + 0.04) return { why: 'narrow' };
  const all = levels(q.lo, q.hi), whys = [];
  if (!all.length) return { why: 'shallow' };
  for (const c of all) {
    if (![0, 1, 2, 3].every((n) => q.on(n * Math.PI / 2, c))) { whys.push('round'); continue; }
    const z = c - tip.r, touches = [];
    let no = '';
    for (const a of [0, 1]) for (const sign of [1, -1]) {
      if (no) continue;
      const mid = a ? q.y : q.x;
      if (q.hole) {
        // (out from the middle: beside its way the round wall comes nearer, and that is no metal in the way)
        const reach = q.r - tip.r, wall = Math.sqrt(Math.max(0, q.r ** 2 - (tip.r + HOW.room) ** 2)) - 1.5 * m.cell, rect = [q.x, q.y, q.x, q.y];
        rect[a + (sign > 0 ? 2 : 0)] += sign * reach;
        no = against(m, tip, rect, z, [a, mid - wall, mid + wall]);
        touches.push({ x: q.x, y: q.y, z, axis: 'XY'[a], sign, to: mid + sign * q.r, gap: Math.min(HOW.gap, reach), allow: HOW.allow });
      } else {
        const p = sideTouch(m, tip, a, sign, mid - sign * q.r, a ? q.x : q.y, z);
        if (typeof p === 'string') no = p; else touches.push(p);
      }
    }
    if (!no) return { touches };
    whys.push(no);
  }
  return { why: whys.includes('metal') && q.hi - q.lo < tip.r + 0.08 ? 'shallow' : worst(whys) };
}

/** The cutter that made a size: {tool, keys, outside}, or {} when it is not one alone. list: part_make.js's {cuts}; a: 0 or 1: X or Y */
function cutterOf(list, size, { round = false, outside = false, a = 0 } = {}) {
  const cuts = ((list && list.cuts) || []).filter((c) => !c.skip && c.tool);
  if (outside) { const c = cuts.find((q) => q.kind === 'edge') || cuts.find((q) => q.kind === 'outline'); return c ? { tool: c.tool, keys: [c.key], outside } : {}; }
  const mine = cuts.filter((c) => c.size && (c.kind === 'bore') === round && Math.abs((round ? c.size[0] : c.size[a]) - size) < 1e-3);
  // (a pocket whose walls are cut by themselves has its size from that cut)
  const last = mine.filter((c) => c.kind !== 'pocket' || !cuts.some((q) => q.kind === 'walls' && q.key === c.key.replace(/^pocket/, 'walls')));
  return new Set(last.map((c) => c.tool)).size === 1 ? { tool: last[0].tool, keys: last.map((c) => c.key), outside } : {};
}

/**
 * What can be measured. res: the part, setup: the one it was cut in, map: the piece as it is cut (touch_plan.js), tip: {d, stem}, inches
 * o: {boxes: clamps and jaws (holdBoxes()), sure: false: how it is held is not known, list: the program's cuts, show(inches) -> text}
 * -> {first: {x, y, z, near}: the part's top, where the tip is brought to; high; left: [{what, why}]; items: [{id, kind, what, where, want, touches,
 *     n: how many alike, more: the others, tick: proposed, tool, keys, outside, ask: only when that side is free}]}, or {why}
 */
export function measuresOf(res, setup, map, tip, o = {}) {
  const T = { r: tip.d / 2, stem: tip.stem }, show = o.show || ((v) => `${+v.toFixed(4)} in`), m = metalOf(map, o.boxes || []), f = facesOf(res, setup), items = [], left = [];
  const place = (x, y) => `X${show(x).replace(/ .*/, '')} Y${show(y).replace(/ .*/, '')}`, no = (what, why) => { if (!left.some((q) => q.what === what && q.why === why)) left.push({ what, why }); };
  // the first touch: the highest flat face that is cut and has room. Everything is counted from there
  const flats = [...f.floors].sort((a, b) => b.z - a.z);
  let first = null;
  for (const q of flats) { const r = roomiest(m, T, q.at, q.z); if (!r.why) { first = { x: r.x, y: r.y, z: q.z, near: Math.min(HOW.near, r.r - T.r / 2) }; break; } }
  if (!first) return { why: 'There is no flat top on this part with room for the tip, and everything is measured from there' };

  const ends = [[Infinity, -Infinity], [Infinity, -Infinity]], reach = (a, lo, hi) => { ends[a] = [Math.min(ends[a][0], lo), Math.max(ends[a][1], hi)]; };
  for (const q of f.walls) reach(q.axis, q.v, q.v);
  for (const q of f.rounds) if (!q.hole) { reach(0, q.x - q.r, q.x + q.r); reach(1, q.y - q.r, q.y + q.r); }
  const free = o.sure === false ? { ask: true } : {};           // a side that an unknown vise may hide

  // ---- round ones
  const put = skinOf(res, setup), k = put.k, tapped = (res.threads || []).map((t) => ({ at: put.put(t.at), r: t.drill / 2 * k })), reamed = (res.reams || []).map((t) => t.dia * k);
  for (const q of f.rounds) {
    if (q.hole && tapped.some((t) => Math.hypot(t.at[0] - q.x, t.at[1] - q.y) < 1e-3 && Math.abs(t.r - q.r) < 1e-3)) { no('Threads', 'a tip measures no thread'); continue; }
    if ([0, 1, 2, 3, 4, 5, 6, 7].filter((n) => q.on(n * Math.PI / 4 + 0.02, (q.lo + q.hi) / 2)).length < 7) continue;                       // a corner, the end of a slot
    const fit = q.hole && reamed.some((d) => Math.abs(d - 2 * q.r) < 2e-3), whole = !q.hole && [q.x, q.y].every((c, a) => Math.abs(ends[a][0] - c + q.r) < 1e-3 && Math.abs(ends[a][1] - c - q.r) < 1e-3);
    const what = `${q.hole ? (fit ? 'Reamed hole' : 'Hole') : whole ? 'Outside, round' : 'Round boss'} ${show(2 * q.r)}`, r = roundOf(m, T, q);
    if (r.why) { no(what, whyNot(r.why, show, T)); continue; }
    items.push({ kind: 'round', name: q.hole ? 'hole' : 'boss', what, where: place(q.x, q.y), want: 2 * q.r, touches: r.touches, fit, whole, at: [q.x, q.y], ...(q.hole ? {} : free), ...(q.hole || whole ? cutterOf(o.list, 2 * q.r, { round: q.hole, outside: whole }) : {}) });
  }

  // ---- flat ones
  const found = [];
  for (const a of f.walls) for (const b of f.walls) {
    if (a.axis !== b.axis || a.sign === b.sign || b.v - a.v < 0.02 || Math.min(a.t1, b.t1) - Math.max(a.t0, b.t0) < 0.04 || Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) < 0.02) continue;
    const inside = a.sign > 0, axis = a.axis, t0 = Math.max(a.t0, b.t0), t1 = Math.min(a.t1, b.t1), c = (Math.max(a.lo, b.lo) + Math.min(a.hi, b.hi)) / 2, whole = !inside && Math.abs(a.v - ends[axis][0]) < 1e-3 && Math.abs(b.v - ends[axis][1]) < 1e-3;
    // metal between two sides, or air between two walls? (By the piece as it is cut: of a pocket that was left out there is nothing to measure)
    const solid = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9].map((s) => { const q = [0, 0]; q[axis] = a.v + s * (b.v - a.v); q[1 - axis] = (t0 + t1) / 2; return m.over(q[0], q[1], q[0], q[1]) > c; });
    // (a rim between the outside and a pocket is no size anybody gave: what stands free has the same floor on both sides)
    if (inside ? solid.every(Boolean) : !whole && (solid.includes(false) || Math.abs(a.lo - b.lo) > 0.004)) continue;
    const it = { inside, whole, axis, a: a.v, b: b.v, t0, t1, solid, ...widthOf(m, T, a, b, inside) }, was = found.find((q) => q.inside === inside && q.axis === axis && Math.abs(q.a - a.v) < 1e-3 && Math.abs(q.b - b.v) < 1e-3 && q.t0 < t1 && q.t1 > t0);
    if (!was) found.push(it); else if (was.why && !it.why) { delete was.why; Object.assign(was, it); }
  }
  for (const q of found) {
    const other = found.find((p) => !p.why && p.inside && q.inside && p.axis !== q.axis && p.a < q.t1 && p.b > q.t0 && q.a < p.t1 && q.b > p.t0), size = q.b - q.a;
    const name = q.inside ? (!other || other.b - other.a > 1.9 * size ? 'Slot' : 'Pocket') : q.whole ? (q.axis ? 'Width' : 'Length') : ends[q.axis].some((v) => Math.abs(v - q.a) < 1e-3 || Math.abs(v - q.b) < 1e-3) ? 'Wall' : 'Boss', what = `${name}, ${'XY'[q.axis]} ${show(size)}`;
    // (from a pocket's wall to the far side of what stands in it is no size of its own)
    if (q.why) { if (!(q.inside && q.solid.includes(true))) no(what, whyNot(q.why, show, T)); continue; }
    const mid = [0, 0], t = q.touches[0];
    mid[q.axis] = (q.a + q.b) / 2;
    mid[1 - q.axis] = q.axis ? t.x : t.y;
    items.push({ kind: 'width', name: q.inside ? 'inside' : 'outside', what, where: q.whole ? '' : place(...mid), want: size, touches: q.touches, at: mid, whole: q.whole, ...(q.inside ? {} : free), ...(q.inside || q.whole ? cutterOf(o.list, size, { outside: q.whole, a: q.axis }) : {}) });
  }
  if (f.slant) no(`${f.slant} slanted wall${f.slant > 1 ? 's' : ''}`, 'only sizes along X and Y are measured');

  // ---- floors: one touch for each height
  const depths = new Map();
  for (const q of flats) {
    const n = key(q.z), was = depths.get(n);
    if (q.z > first.z - 0.004 || !q.at.length || (was && was.it)) continue;
    const deep = first.z - q.z, what = `Depth ${show(deep)}`, r = roomiest(m, T, q.at, q.z);
    if (r.why) { if (!was) depths.set(n, { what, why: r.why }); continue; }
    depths.set(n, { it: { kind: 'depth', name: 'floor', what, where: place(r.x, r.y), want: deep, at: [r.x, r.y], touches: [{ x: r.x, y: r.y, z: q.z + HOW.gap, axis: 'Z', sign: -1, to: q.z, gap: HOW.gap, allow: HOW.allow }] } });
  }
  for (const { it, what, why } of depths.values()) if (it) items.push(it); else no(what, why === 'metal' ? 'no place on the floor is wide enough for the tip, or it is not cut' : whyNot(why, show, T));
  no('Height, Z', 'its underside lies in the vise');

  // ---- alike ones together, and those that matter: a fit, the outside, one size of each cutter, the deepest floor
  const groups = [];
  for (const it of items) { const g = groups.find((q) => q.kind === it.kind && q.name === it.name && q.what === it.what && !q.whole); if (g) { g.more.push(it); g.n += 1; } else groups.push({ ...it, n: 1, more: [] }); }
  const worth = (g) => (g.ask ? 0 : (g.fit ? 100 : g.whole ? 60 : g.kind === 'round' ? 40 : g.kind === 'width' ? (g.name === 'inside' ? 35 : 20) : 10) + (g.tool ? 5 : 0));
  const deepest = Math.max(0, ...groups.filter((g) => g.kind === 'depth').map((g) => g.want)), seen = new Set();
  let n = 0;
  for (const g of [...groups].sort((a, b) => worth(b) - worth(a) || b.want - a.want)) {
    const by = g.fit || g.whole ? '' : g.kind === 'depth' ? 'depth' : `${g.kind === 'round' ? 'round' : g.touches[0].axis} ${g.tool || g.name}`;
    g.tick = worth(g) > 0 && n < FEW && !(by && seen.has(by)) && (g.kind !== 'depth' || g.want === deepest);
    if (g.tick) { n += 1; seen.add(by); }
  }
  groups.forEach((g, i) => { g.id = `m${i + 1}`; g.more.forEach((q, j) => { q.id = `${g.id}.${j + 2}`; }); });
  return { first, high: m.high, items: groups, left };
}
/** the items to be measured, in the order they are touched: of a group its first one, or all of them. ticked: {id: true | 'all'} */
export function chosen(plan, ticked) {
  const some = plan.items.flatMap((g) => (ticked[g.id] === 'all' ? [g, ...g.more] : ticked[g.id] ? [g] : []));
  return inOrder(some, [plan.first.x, plan.first.y], (q) => q.at);
}

/** What stands beside the piece: its clamps, and the vise's jaws when the part's Python says how it is held.
 *  -> {boxes, sure: false when it is not known how it is held}. clamps: [{x, y, z, w, d, h}] (part_clamps.js); block: {min, max} */
export function holdBoxes(res, setup, block, clamps = []) {
  if (clamps.length) return { boxes: clamps.map((c) => ({ x0: c.x - c.w / 2, x1: c.x + c.w / 2, y0: c.y - c.d / 2, y1: c.y + c.d / 2, top: (c.z ?? block.max[2]) + c.h, what: 'a clamp' })), sure: true };
  const v = (res.holding || []).find((h) => h.kind === 'vise' && (!h.setup || h.setup === setup.name)), k = res.units === 'mm' ? 1 / 25.4 : 1;
  if (!v || !(v.grip > 0)) return { boxes: [], sure: false };
  const a = v.jaws === 'X' ? 0 : 1, top = block.min[2] + v.grip * k, far = 100, jaw = (lo, hi) => ({ x0: a ? -far : lo, x1: a ? far : hi, y0: a ? lo : -far, y1: a ? hi : far, top, what: "the vise's jaw" });
  return { boxes: [jaw(block.min[a] - 3, block.min[a]), jaw(block.max[a], block.max[a] + 3)], sure: true };
}

// ---------------------------------------------------------------------- what came of it
/** The table. got: [{id, got, at}] from the service, tol: inches -> [{id, what, where, want, got, off, good, moved: [x, y]: so far beside its place}] */
export function resultRows(plan, got, tol) {
  const all = plan.items.flatMap((g) => [g, ...g.more]);
  return got.map((r) => ({ r, q: all.find((g) => g.id === r.id) })).filter(({ q }) => q).map(({ r, q }) => {
    const off = r.got - q.want;
    return { id: q.id, what: q.what, where: q.where, kind: q.kind, want: q.want, got: r.got, off, good: Math.abs(off) <= tol + 1e-9, tool: q.tool, keys: q.keys, outside: !!q.outside, ...(r.at && q.kind !== 'depth' ? { moved: [0, 1].map((a) => (r.at[a] === null ? null : r.at[a] - q.at[a])) } : {}) };
  });
}
/** those of the rows that say how big a cutter really is, as next_measure.js takes them */
export const forCutters = (rows) => rows.filter((r) => r.tool && r.kind !== 'depth').map((r) => ({ what: r.what, want: r.want, got: r.got, tool: r.tool, keys: r.keys, outside: r.outside }));
