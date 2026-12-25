// part_nest.js - different parts out of one plate: how they lie in it, turned by 90 degrees where that helps, their cuts at their places,
// and in which order the tools do them. Each part is planned alone (part_nest_make.js), with a slot of its own round it and tabs in that:
// a rib of the plate stands between any two. Lengths are inches, a part's own zero is its left front corner, Z0 on top. No page here.
//
// nest: {parts: [{count, only: made though the part has work on another side, undone: ['bottom', ...] those sides}], gap: at least between two parts, edge: at least from a
//   part to the plate's edge (0: worked out), plate: [X, Y] as typed, or null, thick: the plate's thickness, 0: the parts',
//   clamps: where they stand on its rim, size: [X, Y] of the plate, places: [{i: which part, turn: 0 | 90, x, y}]: a point p of part i is at turn(p) + [x, y] in the plate}

import { placePart } from '../part_geom.js';

export const RIB = 0.1;                    // what stands between the slots of two parts
export const RIM = 0.25, LEAST = 0.1;      // and between a slot and the plate's edge: usually, and the least that still holds
export const MOST = 100;                   // parts in a plate

const num = (v, lo, hi) => (Number(v) > lo && Number(v) < hi ? Number(v) : 0);
const sidesIn = (p) => (Array.isArray((p || {}).undone) ? p.undone : []).filter((s) => ['top', 'bottom', 'front', 'back', 'left', 'right'].includes(s)).slice(0, 5);
/** sides of a part in words: 'bottom and its front' */
export const sidesSaid = (list) => list.join(', its ').replace(/, its ([^,]*)$/, ' and its $1');
/** a nest as it comes from a file or a page, cleaned; null: it is none */
export function cleanNest(n) {
  if (!n || typeof n !== 'object' || !Array.isArray(n.parts) || !n.parts.length) return null;
  const pair = (p) => (Array.isArray(p) && p.length === 2 && p.every((v) => num(v, 0, 1000)) ? p.map(Number) : null);
  const parts = n.parts.slice(0, MOST).map((p) => ({ count: Math.max(0, Math.min(MOST, Math.round(Number((p || {}).count)) || 0)), ...((p || {}).only === true ? { only: true } : {}), ...(sidesIn(p).length ? { undone: sidesIn(p) } : {}) }));
  const places = (Array.isArray(n.places) ? n.places : []).slice(0, MOST).filter((q) => q && parts[q.i] && [q.x, q.y].every((v) => Number.isFinite(v) && Math.abs(v) < 2000)).map((q) => ({ i: q.i, turn: q.turn === 90 ? 90 : 0, x: q.x, y: q.y }));
  const clamps = (Array.isArray(n.clamps) ? n.clamps : []).slice(0, 20).filter((c) => c && ['x', 'y', 'z', 'w', 'd', 'h'].every((a) => Number.isFinite(c[a]) && Math.abs(c[a]) < 2000)).map(({ x, y, z, w, d, h }) => ({ x, y, z, w, d, h }));
  return { parts, gap: num(n.gap, 0, 100), edge: num(n.edge, 0, 100), plate: pair(n.plate), thick: num(n.thick, 0, 100), size: pair(n.size), places, ...(clamps.length ? { clamps } : {}) };
}

// ------------------------------------------------------------------ the parts
const split = new WeakMap();
/** the parts in what the engine made of a plate's Python (plate() in mill.py), each as a part of its own, lying with its first setup's side up */
export function partsOf(res) {
  if (!split.has(res)) {
    split.set(res, (res.nest || []).map((q, i) => {
      const { at, ...rest } = q, cut = (a, [from, to]) => a.slice(from, to);
      return { ...rest, name: q.name || `PART ${i + 1}`, verts: cut(res.verts, at.verts), tris: cut(res.tris, at.tris), edges: res.edges && res.edges.length ? cut(res.edges, at.edges) : [], made: q.setups, setups: [{ ...q.setups[0], origin: 'corner' }], holding: [] };
    }));
  }
  return split.get(res);
}
/** several parts, each made by itself, as plate() in mill.py gives them. list: [{name, res: the engine's answer, setup: the name of the one it lies as, else its first}] */
export function joined(list, units) {
  const total = (k) => list.reduce((n, { res }) => n + res[k].length, 0), out = { units, volume: 0, bounds: list[0].res.bounds, faces: [], verts: new Float64Array(total('verts')), tris: new Uint32Array(total('tris')), edges: new Float64Array(total('edges')), threads: [], reams: [], broken: 0,
    engravings: [], setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [], notes: [], nest: [] }, n = { verts: 0, tris: 0, edges: 0 };
  for (const { name, res: { verts, tris, edges, bodies, out: said, ms, ...rest }, setup } of list) {
    const at = {};
    for (const [k, a] of Object.entries({ verts, tris, edges })) { out[k].set(a, n[k]); at[k] = [n[k], n[k] += a.length]; }
    out.nest.push({ name, ...rest, setups: [...rest.setups].sort((a, b) => (b.name === setup) - (a.name === setup)), at });
  }
  return out;
}
/** names as the program has them: capitals, short, none twice */
export function namesOf(list) {
  const out = [];
  for (const s of list) {
    const base = String(s).toUpperCase().replace(/[^A-Z0-9 _.-]/g, ' ').replace(/ +/g, ' ').trim().slice(0, 20).trim() || 'PART';
    let name = base;
    for (let n = 2; out.includes(name); n++) name = `${base.slice(0, 17)} ${n}`;
    out.push(name);
  }
  return out;
}
/** in a few words: '2 BRACKET and 4 SPACER' */
export const nestWords = (nest, names) => nest.parts.map((p, i) => (p.count ? `${p.count} ${names[i]}` : '')).filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');

// ------------------------------------------------------------------ at their places
const spin = (turn, x, y) => (turn === 90 ? [-y, x] : [x, y]);
/** a point of a part in the plate */
export const inPlate = (q, x, y) => { const [a, b] = spin(q.turn, x, y); return [a + q.x, b + q.y]; };
const put = (q, m) => {
  const out = { ...m };
  if (m.x !== undefined && m.y !== undefined) [out.x, out.y] = inPlate(q, m.x, m.y);
  if (m.cx !== undefined) [out.cx, out.cy] = inPlate(q, m.cx, m.cy);
  return out;
};
const boxAt = (q, w, h) => (q.turn === 90 ? { x0: q.x - h, y0: q.y, x1: q.x, y1: q.y + w } : { x0: q.x, y0: q.y, x1: q.x + w, y1: q.y + h });
/** a cut of a part as it is made at its place */
export function cutAt(c, q) {
  const r = c.rect, b = r && boxAt({ turn: q.turn, x: 0, y: 0 }, r.w, r.h), [x, y] = r ? inPlate(q, r.x, r.y) : [0, 0];
  return { ...c, at: c.at.map((p) => ({ ...put(q, p), ...(p.start && p.start.x != null ? { start: put(q, p.start) } : {}), ...(p.path ? { path: p.path.map((m) => put(q, m)) } : {}) })),
    ...(r ? { rect: { ...r, x: x + b.x0, y: y + b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 } } : {}) };
}
/** where each part's own box is: [{i, n: which one of its kind, of: how many, x0, y0, x1, y1}]; sizes: [[w, h]] of the parts */
export function boxesOf(nest, sizes) {
  const seen = new Map();
  return nest.places.map((q) => { const n = (seen.get(q.i) || 0) + 1; seen.set(q.i, n); return { i: q.i, n, of: nest.parts[q.i].count, ...boxAt(q, ...sizes[q.i]) }; });
}
/** all of them as one part in the plate, for the view and for the check of the cut. placed: placePart()'s of each part, in inches */
export function laidOut(nest, placed) {
  const { places } = nest, sum = (f) => places.reduce((s, q) => s + f(placed[q.i]), 0);
  const mesh = new Float32Array(sum((p) => p.mesh.length)), index = new Uint32Array(sum((p) => p.index.length)), edges = new Float32Array(sum((p) => p.edges.length)), threads = [], engravings = [];
  let [m, t, e, broken] = [0, 0, 0, 0];
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const q of places) {
    const p = placed[q.i], first = m / 7;
    for (let i = 0; i < p.mesh.length; i += 7, m += 7) {
      [mesh[m], mesh[m + 1]] = inPlate(q, p.mesh[i], p.mesh[i + 1]);
      mesh[m + 2] = p.mesh[i + 2];
      [mesh[m + 3], mesh[m + 4]] = spin(q.turn, p.mesh[i + 3], p.mesh[i + 4]);
      mesh[m + 5] = p.mesh[i + 5];
      mesh[m + 6] = p.mesh[i + 6];
    }
    for (let i = 0; i < p.index.length; i++, t++) index[t] = p.index[i] + first;
    for (let i = 0; i < p.edges.length; i += 3, e += 3) { [edges[e], edges[e + 1]] = inPlate(q, p.edges[i], p.edges[i + 1]); edges[e + 2] = p.edges[i + 2]; }
    for (const h of p.threads || []) threads.push(put(q, h));
    for (const g of p.engravings || []) engravings.push({ ...g, strokes: g.strokes.map((s) => s.map((o) => put(q, o))) });
    broken = Math.max(broken, p.broken || 0);
    const { min, max } = p.bounds, b = [inPlate(q, min[0], min[1]), inPlate(q, max[0], max[1])];
    for (const a of [0, 1]) { bounds.min[a] = Math.min(bounds.min[a], b[0][a], b[1][a]); bounds.max[a] = Math.max(bounds.max[a], b[0][a], b[1][a]); }
    bounds.min[2] = Math.min(bounds.min[2], min[2]);
    bounds.max[2] = Math.max(bounds.max[2], max[2]);
  }
  return { mesh, index, edges, bounds, threads, broken, engravings, turned: false };
}
const th = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** the part that a place of the plate belongs to, in words: 'SPACER' or 'SPACER, the 2nd of 4'. boxes: boxesOf() */
export function whereIs(boxes, names, [x, y]) {
  const far = (b) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1)), b = boxes.reduce((a, q) => (!a || far(q) < far(a) ? q : a), null);
  return !b ? '' : b.of < 2 ? names[b.i] : `${names[b.i]}, the ${th(b.n)} of ${b.of}`;
}

// ------------------------------------------------------------------ how they lie
/** Rectangles in a strip Y wide that goes on to the right: each where it ends furthest to the left. rects: [{w, h}] in this order; X: where the
 *  strip ends -> {out: [{x, y, turned} or null], far: how far they reach} */
function strip(rects, Y, X = Infinity) {
  let free = [{ x: 0, y: 0, x1: X, y1: Y }], far = 0;
  const out = rects.map(({ w, h }) => {
    let best = null;
    for (const turned of Math.abs(w - h) < 1e-6 ? [false] : [false, true]) {
      const [a, b] = turned ? [h, w] : [w, h];
      for (const f of free) {
        if (f.x + a > f.x1 + 1e-7 || f.y + b > f.y1 + 1e-7) continue;
        // the least strip, then the furthest to the left, then the least left over beside it
        const cost = [Math.max(far, f.x + a), f.x + a, f.y1 - f.y - b, f.y], k = best ? cost.findIndex((v, i) => Math.abs(v - best.cost[i]) > 1e-9) : 0;
        if (!best || (k >= 0 && cost[k] < best.cost[k])) best = { x: f.x, y: f.y, x1: f.x + a, y1: f.y + b, turned, cost };
      }
    }
    if (!best) return null;
    far = Math.max(far, best.x1);
    const next = [];
    for (const f of free) {
      if (best.x >= f.x1 - 1e-9 || best.x1 <= f.x + 1e-9 || best.y >= f.y1 - 1e-9 || best.y1 <= f.y + 1e-9) { next.push(f); continue; }
      if (best.x > f.x + 1e-9) next.push({ ...f, x1: best.x });
      if (best.x1 < f.x1 - 1e-9) next.push({ ...f, x: best.x1 });
      if (best.y > f.y + 1e-9) next.push({ ...f, y1: best.y });
      if (best.y1 < f.y1 - 1e-9) next.push({ ...f, y: best.y1 });
    }
    // (a free place inside another one is none of its own)
    const has = (g, f) => g.x <= f.x + 1e-9 && g.y <= f.y + 1e-9 && g.x1 >= f.x1 - 1e-9 && g.y1 >= f.y1 - 1e-9;
    free = next.filter((f, i) => !next.some((g, j) => j !== i && has(g, f) && (j < i || !has(f, g))));
    return { x: best.x, y: best.y, turned: best.turned };
  });
  return { out, far };
}
/** the orders in which they are tried: the big ones first in some ways, and those shuffled a little. Always the same ones for the same parts */
function orders(rects) {
  const n = rects.length, all = [...rects.keys()], by = [(r) => r.w * r.h, (r) => Math.max(r.w, r.h), (r) => Math.min(r.w, r.h), (r) => r.w + r.h, (r) => r.w, (r) => r.h];
  const out = by.map((f) => [...all].sort((a, b) => f(rects[b]) - f(rects[a]) || a - b));
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = Math.min(240, Math.floor(9000 / n / n)); k > 0; k--) { const o = [...out[k % by.length]]; for (let q = 1 + Math.floor(rnd() * 3); q > 0; q--) { const a = Math.floor(rnd() * n), b = Math.floor(rnd() * n); [o[a], o[b]] = [o[b], o[a]]; } out.push(o); }
  const seen = new Set();
  return out.filter((o) => { const k = o.map((i) => `${rects[i].w.toFixed(4)} ${rects[i].h.toFixed(4)}`).join(); if (seen.has(k)) return false; seen.add(k); return true; });
}
/** the best of all these orders in a strip that wide: {at: by rect, far, missing: those that have no place, lost: their area} */
function packed(rects, Y, X, tries) {
  let best = null;
  for (const o of tries) {
    const r = strip(o.map((i) => rects[i]), Y, X), at = [];
    o.forEach((i, k) => { at[i] = r.out[k]; });
    const missing = [...rects.keys()].filter((i) => !at[i]), lost = missing.reduce((s, i) => s + rects[i].w * rects[i].h, 0);
    if (!best || lost < best.lost - 1e-9 || (lost < best.lost + 1e-9 && r.far < best.far - 1e-9)) best = { at, far: r.far, missing, lost };
  }
  return best;
}

/**
 * Lays the parts in a plate.
 * parts: [{w, h, count, out: [left, front, right, back]: how far the cutters come round it}]
 * o: {gap, edge, plate: [X, Y] or null, rim: what stands at the edge, besides what the cutters reach, least: and at the least of it in a plate whose
 *     size was typed, fine(v): a place as the program can say it, nice(v): a plate's size, up to the next round one}
 * -> {size: [X, Y], places, whole: [X, Y]: as much of the plate as they take, missing: [{i, n}]: so many of these have no place, need: [X, Y] of
 *     a plate that has room for all of them}
 */
export function layOut(parts, o) {
  const side = (v) => Math.max(v + RIB / 2, o.gap / 2), M = parts.map((p) => p.out.map(side)), rects = [];
  parts.forEach((p, i) => { for (let n = 0; n < p.count; n++) rects.push({ i, w: p.w + M[i][0] + M[i][2], h: p.h + M[i][1] + M[i][3] }); });
  if (!rects.length) return { size: [0, 0], places: [], whole: [0, 0], missing: [], need: null };
  const nearest = Math.min(...parts.flatMap((p, i) => (p.count ? M[i] : []))), rimOf = (r) => Math.max(0, r - RIB / 2, o.edge - nearest), tries = orders(rects);
  /** turned: the strip goes from front to back */
  const place = (best, inset, turned) => rects.flatMap((r, k) => {
    const q = best.at[k];
    if (!q) return [];
    const m = M[r.i], p = parts[r.i], [x, y] = turned ? [q.y, q.x] : [q.x, q.y], stands = turned ? !q.turned : q.turned;
    return [{ i: r.i, turn: stands ? 90 : 0, x: o.fine(inset + x + (stands ? m[3] + p.h : m[0])), y: o.fine(inset + y + (stands ? m[0] : m[1])) }];
  });
  const ends = (best) => { const e = best.at.map((q, k) => (q ? [q.x + (q.turned ? rects[k].h : rects[k].w), q.y + (q.turned ? rects[k].w : rects[k].h)] : [0, 0])); return [0, 1].map((a) => Math.max(...e.map((q) => q[a]))); };
  /** the plate that wastes least and is no long strip */
  const free = (rim) => {
    const inset = rimOf(rim), all = rects.reduce((s, r) => s + r.w * r.h, 0), low = Math.max(...rects.map((r) => Math.min(r.w, r.h))), few = tries.slice(0, Math.max(3, Math.min(60, Math.floor(3000 / rects.length / rects.length))));
    let best = null;
    const kinds = parts.flatMap((p, i) => { const r = rects.find((q) => q.i === i); return r ? [r] : []; }), widths = new Set(rects.length > 40 ? [] : kinds.slice(0, 8).flatMap((r) => [r.w, r.h, 2 * r.w, 2 * r.h, r.w + r.h])), n = rects.length > 40 ? 10 : 24;
    for (let k = 0; k <= n; k++) widths.add(low + (Math.max(low, 1.35 * Math.sqrt(all)) - low) * k / n);
    for (const Y of widths) {
      if (Y < low - 1e-9) continue;
      const r = packed(rects, Y + 1e-7, Infinity, few), [x, y] = ends(r).map((v) => v + 2 * inset), cost = x * y * (1 + 0.15 * Math.max(x / y, y / x));
      if (!best || cost < best.cost - 1e-9) best = { ...r, cost, size: [x, y].map(o.nice) };
    }
    return { best, inset };
  };
  if (!o.plate) {
    const { best, inset } = free(o.rim);
    return { size: best.size, places: place(best, inset, false), whole: best.size, missing: [], need: null };
  }
  let last = null;
  for (const rim of [o.rim, o.least]) {
    const inset = rimOf(rim), [X, Y] = o.plate.map((v) => v - 2 * inset + 1e-7), turned = Y > X + 1e-6;       // a strip across the long side: what is left of the plate is in one piece
    if (!(X > 0 && Y > 0)) continue;
    const r = packed(rects, turned ? X : Y, turned ? Y : X, tries);
    if (last && last.r.lost <= r.lost + 1e-9) continue;
    last = { r, inset, turned };
    if (!r.missing.length) break;
  }
  const count = new Map();
  for (const k of last ? last.r.missing : rects.keys()) count.set(rects[k].i, (count.get(rects[k].i) || 0) + 1);
  const missing = [...count].map(([i, n]) => ({ i, n })), used = last ? ends(last.r) : [0, 0];
  if (last && last.turned) used.reverse();
  let need = null;
  if (missing.length) {
    // as long as it has to be with the same width, else another plate altogether
    const inset = rimOf(o.least), low = Math.min(...o.plate), w = low - 2 * inset + 1e-7, r = w > 0 ? packed(rects, w, Infinity, tries) : null;
    if (r && !r.missing.length) { const long = o.nice(r.far + 2 * inset); need = o.plate[1] > o.plate[0] ? [low, long] : [long, low]; } else need = free(o.least).best.size;
  }
  return { size: [...o.plate], places: last ? place(last.r, last.inset, last.turned) : [], whole: used.map((v) => v + 2 * (last ? last.inset : 0)), missing, need };
}

// ------------------------------------------------------------------ in which order they are cut
const ROUND = ['outline', 'trim', 'edge'];
/** a plan's cuts, those of one tool that follow each other together: [{tool: its number, cuts, late: from the way round the part on}] */
export function runsOf(cuts) {
  const out = [];
  let late = false;
  for (const c of cuts) {
    if (ROUND.includes(c.kind)) late = true;
    const last = out[out.length - 1];
    if (last && last.tool === c.tool.tool && last.late === late) last.cuts.push(c); else out.push({ tool: c.tool.tool, cuts: [c], late });
  }
  return out;
}
/** Several parts' runs brought into one order: each part's stay in theirs, and what comes next in several is done together. All that comes before the
 *  ways round the parts is done for all of them first. lists: [runsOf()] -> [{tool, of: [[which part, its run]]}], with as few tool changes as can be found */
export function together(lists) {
  const wide = 300, done = (at) => at.every((n, i) => n >= lists[i].length), key = (s) => `${s.at.join()} ${s.tool}`;
  const next = (at) => { const early = lists.some((l, i) => at[i] < l.length && !l[at[i]].late); return at.map((n, i) => (n < lists[i].length && (!early || !lists[i][n].late) ? lists[i][n] : null)); };
  const rest = (at) => { const s = new Set(); lists.forEach((l, i) => { for (let n = at[i]; n < l.length; n++) s.add(l[n].tool); }); return s.size; };
  let beam = [{ at: lists.map(() => 0), tool: null, cost: 0, steps: [] }], best = null;
  while (beam.length) {
    const more = new Map();
    for (const s of beam) {
      if (done(s.at)) { if (!best || s.cost < best.cost) best = s; continue; }
      if (best && s.cost + rest(s.at) - 1 >= best.cost) continue;
      const can = next(s.at);
      for (const tool of new Set(can.filter(Boolean).map((r) => r.tool))) {
        const at = [...s.at], of = [];
        can.forEach((r, i) => { if (r && r.tool === tool) { of.push([i, r]); at[i] += 1; } });
        const n = { at, tool, cost: s.cost + (tool === s.tool ? 0 : 1), steps: [...s.steps, { tool, of }] }, k = key(n);
        if (!more.has(k) || more.get(k).cost > n.cost) more.set(k, n);
      }
    }
    beam = [...more.values()].map((s) => ({ s, f: s.cost + rest(s.at) })).sort((a, b) => a.f - b.f).slice(0, wide).map((q) => q.s);
  }
  return best ? best.steps : [];
}

// ------------------------------------------------------------------ its Python, and all of it as one part
export const FROM_PLATE = '# Several parts out of one plate';          // (server.py knows it by this too)
/** The Python of a plate, and the STEP files of its parts one after the other: {script, step: bytes or null}. items: [{name, script, setup, step: bytes or null}] */
export function nestScript(items, units) {
  const files = [], same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  let end = 0;
  const rows = items.map((q) => {
    const row = { name: q.name, ...(q.setup ? { setup: q.setup } : {}) };
    if (q.step) {
      const bytes = q.step instanceof Uint8Array ? q.step : new Uint8Array(q.step);
      let f = files.find((o) => same(o.bytes, bytes));
      if (!f) { files.push(f = { bytes, at: [end, end + bytes.length] }); end += bytes.length; }
      row.step = f.at;
    }
    return `    ${JSON.stringify({ ...row, script: q.script })},`;
  });
  const step = end ? new Uint8Array(end) : null;
  for (const f of files) step.set(f.bytes, f.at[0]);
  return { script: `${FROM_PLATE}\nfrom build123d import *\nfrom mill import *\n\nunits("${units === 'mm' ? 'mm' : 'inch'}")\n# (how many of each, and how they lie, is kept with the program)\nplate([\n${rows.join('\n')}\n])\n`, step };
}
/** and back: the items of such a script, step as [from, to] in its file; null: it is none, or somebody changed it in another way */
export function nestBehind(script) {
  const m = /^# Several parts out of one plate\n[\s\S]*?\nunits\("(mm|inch)"\)\n(?:#[^\n]*\n)*plate\(\[\n([\s\S]*?)\n\]\)\s*$/.exec(String(script).replace(/\r/g, ''));
  if (!m) return null;
  try {
    const items = m[2].split('\n').map((l) => JSON.parse(l.trim().replace(/,$/, ''))).map((q) => ({ name: String(q.name), setup: String(q.setup || ''), step: q.step || null, script: String(q.script) }));
    return { units: m[1], items };
  } catch { return null; }
}

const ones = new WeakMap();
/** What the engine made of a plate's Python, as the one part that the page draws and holds the cut against: all of them at their places. nest: how they lie, null: not
 *  known, then one of each beside the other. laid: {of: what it is made from, names, boxes, sizes, nest, lines: the parts' edges, placed: as placePart() gives it} */
export function asOne(res, nest) {
  const key = JSON.stringify(nest || null), was = ones.get(res);
  if (was && was.key === key) return was.one;
  const parts = partsOf(res), names = namesOf(parts.map((q) => q.name)), placed = parts.map((q) => placePart(q, q.setups[0], 'inch')), sizes = placed.map((q) => [q.bounds.max[0], q.bounds.max[1]]), k = res.units === 'mm' ? 25.4 : 1;
  let at = nest && nest.parts.length === parts.length && nest.places.length ? nest : null;
  if (!at) { const l = layOut(sizes.map(([w, h]) => ({ w, h, count: 1, out: [0.5, 0.5, 0.5, 0.5] })), { gap: 0, edge: 0, plate: null, rim: RIM, least: LEAST, fine: (v) => v, nice: (v) => v }); at = { parts: parts.map(() => ({ count: 1 })), places: l.places, size: l.size }; }
  const all = laidOut(at, placed), up = (p) => p.map((v) => v * k);
  const one = { units: res.units, volume: res.volume, bounds: { min: up(all.bounds.min), max: up(all.bounds.max) }, faces: [], verts: [], tris: [], edges: [], threads: [], reams: [], broken: 0, engravings: [], notes: res.notes || [], out: res.out,
    setups: [{ name: 'top', face: '+Z', origin: 'model' }], holding: (at.clamps || []).map((c) => ({ kind: 'clamp', setup: 'top', at: up([c.x, c.y, c.z]), size: up([c.w, c.d, c.h]) })), laid: { of: res, names, boxes: boxesOf(at, sizes), sizes, nest: at, lines: placed.map((q) => q.edges), placed: all } };
  ones.set(res, { key, one });
  return one;
}

/** What the list of a plate's cuts (part_nest_make.js) has of each part, as it is for one part alone: [{i, name, box: in inches, list: {cuts, holes}}] */
export function eachOf(list, { names, sizes, nest, placed }) {
  const { cuts = [], holesOf = [] } = list || {};
  return names.map((name, i) => ({ i, name, box: { min: [0, 0, placed.bounds.min[2]], max: [...sizes[i], 0] }, list: { holes: holesOf[i] || [],
    cuts: cuts.filter((c) => c.key.startsWith(`${i}|`)).map((c) => ({ ...c, key: c.key.slice(String(i).length + 1), title: c.title.replace(`${name}: `, '') })) } })).filter(({ i }) => nest.parts[i].count);
}

/** the plate from above, with the parts' lines and names, as an SVG picture. nest: {size, places, clamps}, laid: asOne()'s or the same of parts alone: {names, boxes, lines: [each part's edges, in inches]} */
export function drawn({ size: [X, Y], places, clamps = [] }, { names, boxes, lines }) {
  const n = (v) => String(+v.toFixed(3)), box = (b, cls) => `<rect class="${cls}" x="${n(b.x0)}" y="${n(Y - b.y1)}" width="${n(b.x1 - b.x0)}" height="${n(b.y1 - b.y0)}"/>`, big = Math.max(X, Y);
  const line = (q) => { const e = lines[q.i], every = Math.ceil(e.length / 6 / 1500) * 6 || 6; let d = ''; for (let i = 0; i < e.length; i += every) { const [a, b] = [inPlate(q, e[i], e[i + 1]), inPlate(q, e[i + 3], e[i + 4])]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-4) d += `M${n(a[0])} ${n(Y - a[1])}L${n(b[0])} ${n(Y - b[1])}`; } return `<path d="${d}"/>`; };
  const name = (b) => { const [w, h] = [b.x1 - b.x0, b.y1 - b.y0], t = names[b.i], up = h > 1.5 * w, long = up ? h : w, s = Math.min(0.045 * big, 1.5 * long / Math.max(4, t.length), 0.6 * (up ? w : h)), [x, y] = [n((b.x0 + b.x1) / 2), n(Y - (b.y0 + b.y1) / 2)]; return `<text x="${x}" y="${y}" font-size="${n(s)}" text-anchor="middle" dominant-baseline="central"${up ? ` transform="rotate(-90 ${x} ${y})"` : ''}>${t.replace(/[&<>"]/g, '')}</text>`; };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(-0.01 * big)} ${n(-0.01 * big)} ${n(X + 0.02 * big)} ${n(Y + 0.02 * big)}" role="img" aria-label="How the parts lie in the plate">${box({ x0: 0, y0: 0, x1: X, y1: Y }, 'plate')}${boxes.map((b) => box(b, 'part')).join('')}${places.map(line).join('')}${clamps.map((c) => box({ x0: c.x - c.w / 2, y0: c.y - c.d / 2, x1: c.x + c.w / 2, y1: c.y + c.d / 2 }, 'clamp')).join('')}${boxes.map(name).join('')}</svg>`;
}
