// whole_now.js - a program for a whole part (part_whole.js) as its moves really are now, whoever has changed its text since it was planned: what each holding cuts,
// the piece as it goes into one of them, and what all of them leave of the block. The plan's own numbers are of the text as it was made; these are worked out from the
// moves. No page and no GPU here (tested with node --test); it runs in the page and in its worker. Lengths are inches.
import { stampCuts } from '../check/part_check.js';
import { placePart, otherFace } from '../part_geom.js';
import { placesOf, outOfPlate } from '../several-parts/part_copies.js';
import { exactly, intoJaws, intoStop } from '../holding/part_hold.js';
import { leftOfWhole, checked, ROUNDER } from '../sides/part_left.js';
import { headsOf, bent } from '../check/undercut_check.js';
import { at as turned } from './whole_view.js';
import { roundShape } from '../tools/tool_forms.js';
import { barsBox, outlineBox } from '../holding/soft_jaws.js';
import { intoBolts } from '../holding/bolted.js';

/** The program's moves as the planner's cuts are: one for each tool that comes in, {kind, tool, at: [{path, start}]}. tools: [{tool, diameter, comment, profile}];
 *  box: only what comes near this place, {min, max} */
export function cutsOfMoves(segments, tools, box = null) {
  const out = [], byNumber = new Map(tools.map((t) => [Number(t.tool), t])), heads = headsOf(new Set(segments.map((s) => s.tool)), tools);
  let [cut, last] = [null, null];
  for (const s of segments) {
    const t = byNumber.get(Number(s.tool));
    if (!t || !(t.diameter > 0) || s.type === 'probe') { last = null; continue; }
    const R = t.diameter / 2 + 0.02, far = box && [0, 1].some((a) => Math.max(s.start[a], s.end[a]) + R + (s.arc ? 2 * s.arc[2] : 0) < box.min[a] || Math.min(s.start[a], s.end[a]) - R - (s.arc ? 2 * s.arc[2] : 0) > box.max[a]);
    if (far) { last = null; continue; }
    // (a pointed cutter's way counts all along, not at stamps with ridges between them: 'vee')
    if (!cut || cut.tool.tool !== t.tool) {
      const p = t.profile || {}, head = heads.get(t.tool), shape = p.shape || 'flat', form = head ? null : roundShape(t.comment, t.diameter);
      cut = { tool: t, at: [], ...(head ? { kind: 'under', head } : { kind: { drill: 'drill', chamfer: 'vee', ball: 'surface', bull: 'fillet' }[shape] || 'pocket', ...(form ? { form } : {}) }) };
      out.push(cut);
      last = null;
    }
    // (a new way where it goes on somewhere else than it ended)
    if (!last || last.some((v, a) => Math.abs(v - s.start[a]) > 1e-6)) cut.at.push({ x: s.start[0], y: s.start[1], start: { x: s.start[0], y: s.start[1], z: s.start[2] }, path: [], ...(cut.head ? { head: cut.head } : {}) });
    const pts = s.points && s.points.length > 1 ? s.points : s.arc ? bent(s) : [s.start, s.end], { path } = cut.at[cut.at.length - 1];
    for (let i = 1; i < pts.length; i++) path.push({ g: s.type === 'rapid' ? 0 : 1, x: pts[i][0], y: pts[i][1], z: pts[i][2] });
    last = s.end;
  }
  return out;
}

/** The heights that these moves leave of a block, as makeProgram() gives them: {lo, span, w, h, z, bottom} */
export function heightsOf(segments, tools, box, cells = 500) {
  const { min, max } = box, cell = Math.max(max[0] - min[0], max[1] - min[1]) / cells, w = Math.max(1, Math.round((max[0] - min[0]) / cell)), h = Math.max(1, Math.round((max[1] - min[1]) / cell));
  const g = { nx: w, ny: h, cx: (max[0] - min[0]) / w, cy: (max[1] - min[1]) / h, X0: min[0], Y0: min[1] };
  return { lo: [min[0], min[1], min[2] - 0.25], span: [max[0] - min[0], max[1] - min[1], max[2] - min[2] + 0.25], w, h, z: stampCuts(new Float32Array(w * h).fill(max[2]), g, cutsOfMoves(segments, tools, box), max[2]), bottom: min[2] };
}
const height = (m, x, y) => { const i = Math.floor((x - m.lo[0]) / m.span[0] * m.w), j = Math.floor((y - m.lo[1]) / m.span[1] * m.h); return i >= 0 && j >= 0 && i < m.w && j < m.h ? m.z[j * m.w + i] : null; };
/** a holding of the program as a setup of the part */
export const setupOf = (h) => ({ name: h.setup || `holding ${h.n}`, face: h.face, origin: h.origin });
/** the part with the holdings that are made as its setups */
export const partIn = (res, whole) => ({ ...res, setups: whole.holdings.filter((h) => h.ok && !h.fixture).map(setupOf) });

/** The piece as it goes in for one of the stations (stationsOf() in whole_view.js): the raw block for the first, a plate with its parts in it, or the piece as the
 *  holdings before it have cut it. {min, max, solid(x, y, z), exact(axis, v)} as pieceIn() in part_hold.js gives it. segments: all the program's moves */
export function pieceAt(stations, k, segments, tools, res = null, cells = 400) {
  const s = stations[k], { min, max } = s.box, e = 1e-3, maps = s.before.map((b) => ({ ...heightsOf(b.segments || segments.slice(b.from, b.to), b.tool ? [b.tool] : tools, b.box, cells), box: b.box, rows: b.rows, shift: b.shift }));
  const cell = Math.max(0.001, ...maps.map((m) => Math.max(m.span[0] / m.w, m.span[1] / m.h))), places = s.h.copies ? placesOf(s.h.copies) : [[0, 0]];
  return { min, max,
    exact(axis, v) {
      const near = 1.3 * cell + 0.001, own = [min[axis], max[axis]].find((q) => Math.abs(q - v) < near);
      if (own !== undefined || !res || s.h.fixture) return own ?? null;
      for (const p of places) { const d = axis < 2 ? p[axis] : 0, q = exactly(res, setupOf(s.h), { min: s.h.box.min, max: s.h.box.max }, axis, v - d, near); if (q !== null) return q + d; }
      return null;
    },
    solid(x, y, z) {
      if (x < min[0] || y < min[1] || z < min[2] || x > max[0] || y > max[1] || z > max[2]) return false;
      for (const m of maps) {
        const p = turned(m, [x, y, z]);
        if (p.some((v, a) => v < m.box.min[a] - e || v > m.box.max[a] + e)) return false;
        const h = height(m, p[0], p[1]);
        if (h !== null && p[2] > h) return false;
      }
      return true;
    } };
}
/** That piece as find_piece.js's findPiece() takes it: {piece, o: {boxes: the jaws, the clamps and the pieces in the other vises, res, setup, prefer}}. nth: of vises that share one zero the one in this vise, from 0 on */
export function pieceToFind(stations, k, segments, tools, res = null, nth = 0) {
  const s = stations[k], { h } = s, how = h.how || {}, one = pieceAt(stations, k, segments, tools, res), boxes = [], far = 100, row = h.copies && h.copies.way === 'vises' && !h.copies.wcs ? placesOf(h.copies) : [[0, 0]];
  const plate = !!h.copies && h.copies.way === 'plate', by = [...(row[nth] || [0, 0]), 0], far1 = nth > 0 && !!row[nth];
  const piece = !far1 ? one : { min: one.min.map((v, a) => v + by[a]), max: one.max.map((v, a) => v + by[a]), solid: (x, y, z) => one.solid(x - by[0], y - by[1], z), exact: (axis, v) => { const q = one.exact(axis, v - by[axis]); return q === null || q === undefined ? null : q + by[axis]; } };
  row.forEach((p, n) => {
    if (how.kind === 'vise' && how.at) {
      const a = how.jaws === 'X' ? 0 : 1, top = how.lies.z + how.grip, jaw = (lo, hi) => ({ x0: a ? -far : lo + p[0], x1: a ? far : hi + p[0], y0: a ? lo + p[1] : -far, y1: a ? hi + p[1] : far, top, what: "the vise's jaw" });
      boxes.push(jaw(how.at[0] - 1, how.at[0]), jaw(how.at[1], how.at[1] + 1));
    }
    // (a piece in soft jaws: the bars stand round it, no higher than their top)
    const bars = how.cut && (stations[k - 1] || { h: {} }).h.shape;
    if (bars) {
      const b = barsBox(bars), q = outlineBox(bars), box = (x0, x1, y0, y1) => ({ x0: x0 + p[0], x1: x1 + p[0], y0: y0 + p[1], y1: y1 + p[1], top: bars.top, what: 'the soft jaws' });
      boxes.push(box(b.min[0], q.min[0], b.min[1], b.max[1]), box(q.max[0], b.max[0], b.min[1], b.max[1]), box(b.min[0], b.max[0], b.min[1], q.min[1]), box(b.min[0], b.max[0], q.max[1], b.max[1]));
    }
    for (const c of Array.isArray(how.clamps) ? how.clamps : []) boxes.push({ x0: c.x - c.w / 2 + p[0], x1: c.x + c.w / 2 + p[0], y0: c.y - c.d / 2 + p[1], y1: c.y + c.d / 2 + p[1], top: (c.z ?? piece.max[2]) + c.h, what: 'a clamp' });
    if (n !== (far1 ? nth : 0)) boxes.push({ x0: one.min[0] + p[0], x1: one.max[0] + p[0], y0: one.min[1] + p[1], y1: one.max[1] + p[1], top: one.max[2], what: 'the piece in the next vise' });
  });
  // (a bore of one part in a plate is not where the part by itself has it)
  return { piece, o: { boxes, ...(res && !plate && !h.fixture && !far1 ? { res, setup: setupOf(h) } : {}), prefer: { X: how.stop || 'left', Y: how.fixed || 'back' } } };
}

// ------------------------------------------------------------------ holding by holding
/** The moves of a station that are made at each of its places: in vises a typed distance apart one list for every vise, with where that is; else all of them at the first */
export function byPlace(s, segments) {
  const mine = segments.slice(s.from, s.to), c = s.h.copies;
  if (!c || c.way !== 'vises' || c.wcs) return [{ place: [0, 0], n: 1, segments: mine, from: mine.map((_q, i) => i) }];
  const places = placesOf(c), mid = [0, 1].map((a) => (s.box.min[a] + s.box.max[a]) / 2), out = places.map((place, i) => ({ place, n: i + 1, segments: [], from: [] }));
  mine.forEach((q, i) => {
    const m = [0, 1].map((a) => (q.start[a] + q.end[a]) / 2 - mid[a]);
    let best = 0;
    places.forEach((p, n) => { if (Math.hypot(m[0] - p[0], m[1] - p[1]) < Math.hypot(m[0] - places[best][0], m[1] - places[best][1])) best = n; });
    out[best].segments.push(q);
    out[best].from.push(i);
  });
  return out;
}
/** The vises, a typed distance apart, in which something else is cut than in the first one: [{k, h, n}]. (The plan cuts the same in all of them; what somebody types may not) */
export function unlike(stations, segments) {
  const out = [], cuts = (p, top) => p.segments.filter((s) => s.type !== 'rapid' && Math.min(s.start[2], s.end[2]) < top).map((s) => [s.tool, ...s.start, ...s.end].map((v, i) => v - (i && (i - 1) % 3 < 2 ? p.place[(i - 1) % 3] : 0)));
  for (const s of stations) {
    if (stations.findIndex((q) => q.h === s.h) !== s.k) continue;
    const [one, ...rest] = byPlace(s, segments).map((p) => ({ n: p.n, cuts: cuts(p, s.box.max[2]) }));
    for (const p of rest) if (p.cuts.length !== one.cuts.length || p.cuts.some((c, i) => c.some((v, j) => Math.abs(v - one.cuts[i][j]) > 1e-3))) out.push({ k: s.k, h: s.h, n: p.n });
  }
  return out;
}
/** how far into where the stop stands, when that is lower than the plan has said */
const stopIn = (cuts, how) => { const { deep, low } = intoStop(cuts, how); return low < (how.low ?? Infinity) - 0.045 ? deep : 0; };
/** A cut that goes into the vise's jaws or its stop: [{k, h, n: which vise, deep, what: 'jaws' | 'stop' | of a part that is bolted down 'washer' | 'screw' | 'spigot' | 'pin' | 'pad' | 'plate' | 'bolt'}], one of each for a station. (What the plan makes doesn't; what somebody types may) */
export function intoVise(stations, segments, tools) {
  const out = [];
  for (const s of stations) {
    const { how } = s.h;
    if (how && how.bolt && stations.findIndex((q) => q.h === s.h) === s.k) { const hit = intoBolts(cutsOfMoves(segments.slice(s.from, s.to), tools), how.bolt); if (hit.deep) out.push({ k: s.k, h: s.h, n: 1, deep: hit.deep, what: hit.what }); }
    if (!how || how.kind !== 'vise' || !how.at || stations.findIndex((q) => q.h === s.h) !== s.k) continue;
    for (const p of byPlace(s, segments)) {
      const there = { ...how, at: how.at.map((v) => v + p.place[how.jaws === 'Y' ? 1 : 0]), ...(how.touch ? { touch: { ...how.touch, at: how.touch.at.map((v, a) => v + (p.place[a] || 0)) } } : {}) }, cuts = cutsOfMoves(p.segments, tools);
      for (const [what, deep] of [['jaws', intoJaws(cuts, there)], ['stop', stopIn(cuts, there)]]) if (deep && !out.some((q) => q.k === s.k && q.what === what)) out.push({ k: s.k, h: s.h, n: p.n, deep, what });
    }
  }
  return out;
}

/**
 * What is still uncut when all holdings are done, from the moves as they are now: as `check` of makeWhole() has it, {done, words, left, cell, into}.
 * o: {res: the part, whole: what is kept with the program, stations, segments, tools, cuts: the list of its cuts, without: [faces left out]}
 */
export function leftNow({ res, whole, stations, segments, tools, cuts = [], without = [] }) {
  const all = partIn(res, whole), made = whole.holdings.filter((h) => h.ok && !h.fixture), first = all.setups[0], own = res.setups[0], maps = [], bounds = placePart({ ...res, edges: [] }, first, 'inch').bounds, h0 = made[0];
  for (const [i, h] of made.entries()) {
    const s = stations.find((q) => q.h === h) || stations.find((q) => q.h.n === h.n), at = h.copies ? placesOf(h.copies)[0] : [0, 0];
    if (!s) continue;
    // (of a plate only what is round its first part)
    const box = h.copies ? { min: h.box.min.map((v, a) => v + (at[a] || 0)), max: h.box.max.map((v, a) => v + (at[a] || 0)) } : h.box, m = heightsOf(segments.slice(s.from, s.to), tools, box);
    maps.push({ ...m, lo: m.lo.map((v, a) => v - (at[a] || 0)), setup: all.setups[i] });
  }
  const block = h0.copies && h0.copies.way === 'plate' ? outOfPlate(h0.copies, h0.block, bounds, false) : h0.box;
  const way = { first, never: whole.never || '', holdings: whole.holdings.filter((h) => !h.fixture).map((h) => ({ face: h.face, side: h.side, opposite: h.face === otherFace(first.face) && h.n > 1, made: { ok: h.ok, errors: h.errors || [], warnings: (h.left || []).filter((w) => /leaves its radius in the inside corners/.test(w) || ROUNDER.test(w)), known: ((whole.check || {}).known || []).filter((q) => q.face === h.face).map(({ face: _f, ...q }) => q), list: { cuts: cuts.filter((c) => c.holding === h.n) } } })),
    bare: new Map(cuts.filter((c) => c.skip && !c.holding).map((c) => [c.key, { face: (/^[+-][XYZ](?= )/.exec(c.key) || [own.face])[0] }])) };
  return checked(leftOfWhole(all, first, block, maps), way, all, own, res.units === 'mm', without);
}
