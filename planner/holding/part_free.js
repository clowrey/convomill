// part_free.js - cutting a part free that no vise holds. It lies on a board, clamps hold the block outside of it, and all that is cut round it is a ring just wide enough
// for the cutter and its chips: the metal outside of that stays where it is, under the clamps. The ring is the last cut of all, and its last layer goes slowly, as only tabs
// or a thin skin hold the part then. Here: when that is so, how wide the block has to be, where the tabs stand, and the ring's path. Lengths are inches in the setup's
// program coordinates. No page and no GPU here (node --test test_part_free.mjs).
//
// What somebody chooses, `free`: {hold: 'tabs' | 'skin' | 'through', count, high: of the tabs, thick: the skin's}: all but hold come by themselves. false: as with a vise.
import { at, part, lengthOf, heading, withBox, distance, nearestOn, startAt, isArc, flipLoop } from '../pockets/part_offset.js';
import { rings, trace, onTab, around, pen, turned, openSide, layersOf, quarters, runsOf, lapped } from '../pockets/part_pockets.js';

export const HOLDS = [['tabs', 'Tabs hold it'], ['skin', 'A thin skin stays'], ['through', 'All the way through']];
export const SKIN = { inch: 0.01, mm: 0.25 };
export const TAB = 0.06;                   // how high tabs are, when nobody says
const WIDE = 0.25;                         // and how wide
export const LAST = 0.5;                   // the feed's share for the last layer
const BESIDE = 0.35;                       // on the slopes beside the tabs, and over them
const SLOPE = 0.3;                         // of the ways down behind a tab: 17 degrees
const RIM = 0.1;                           // no less than this has to stay outside of the ring
const CLAMPS = 0.63;                       // and that much where clamps are to stand on it
const THIN = 0.3;                          // a plate no thicker than this, and flat for its size, bends in a vise and leaves no height to grip

/** the choice, cleaned (it comes from a file): false, null when nothing is said, or {hold, count, high, thick} */
export function cleanFree(v) {
  if (v === false) return false;
  if (!v || typeof v !== 'object' || !HOLDS.some(([q]) => q === v.hold)) return null;
  const num = (x, lo, hi) => (Number(x) >= lo && Number(x) <= hi ? Number(x) : null), out = { hold: v.hold }, [count, high, thick] = [num(v.count, 2, 24), num(v.high, 0.01, 1), num(v.thick, 0.002, 0.1)];
  if (count) out.count = Math.round(count);
  if (high) out.high = high;
  if (thick) out.thick = thick;
  return out;
}

/** how much of a side of the part's box is a flat face, for a jaw */
const flat = (side) => side.runs.reduce((n, [a, b]) => n + b - a, 0);
/** Why no vise holds this part, in a word: 'round' (no two flat sides that face each other), 'thin', 'wide', or ''. outline: findOutline()'s, high: how high the part is, open: how far the vise opens */
export function noVise(outline, high, open = 6) {
  const { x0, y0, x1, y1 } = outline.box, [w, h] = [x1 - x0, y1 - y0], [front, right, back, left] = outline.sides.map(flat);
  const jaws = [[Math.min(left, right), h, w], [Math.min(front, back), w, h]].filter(([touch, long]) => touch > Math.max(0.25, 0.3 * long));
  if (!jaws.length) return 'round';
  if (jaws.every(([, , apart]) => apart > open)) return 'wide';
  return high < THIN && Math.min(w, h) > 6 * high ? 'thin' : '';
}
/** Is this part cut free by a ring? asked: cleanFree()'s; held: the clamps, vise: one is said for this setup, one: it is cut from this side only.
 *  -> {hold, count, high, thick, why: noVise()'s or 'clamps'}, or null: cut as with a vise */
export function freeFor(asked, { outline, held = [], vise = false, one = true, high, open }) {
  if (asked === false || !outline || vise || !one) return null;
  const why = held.length ? 'clamps' : noVise(outline, high, open);
  return why ? { hold: 'tabs', ...asked, why, held } : null;
}
/** how wide the ring is for a cutter, and beside the cutter's own way in it */
export const sideFor = (D) => 0.2 * D;
export const ringWide = (D) => D + sideFor(D) + 0.01;
/** the size [x, y] a block has to have for a ring and for clamps outside of it */
export const blockFor = (box, D) => [box.x1 - box.x0, box.y1 - box.y0].map((v) => v + 2 * (ringWide(D) + CLAMPS));
/** the same for clamps that are to be put on it, by the part's bounds: with the cutter that is usual there */
export const roomFor = ({ min, max }) => blockFor({ x0: min[0], y0: min[1], x1: max[0], y1: max[1] }, 0.5);
/** the ring's path in two where its last layer begins, that something else can come between: [the ring down to there, the last layer] */
export function splitAt(path, clear) {
  const i = path.findIndex((m) => m.says), { says } = path[i];
  return [[...path.slice(0, i), { g: 0, z: clear }], path.slice(i + 1).map((m, k) => (k ? m : { ...m, says }))];
}
/** the narrowest rim round a box in the block */
export const rimIn = (box, min, max) => Math.min(box.x0 - min[0], box.y0 - min[1], max[0] - box.x1, max[1] - box.y1);
export const fitsIn = (rim, D) => rim >= ringWide(D) + RIM - 1e-6;
export const clampsFit = (rim, D) => rim >= ringWide(D) + 0.6 - 0.01;

/** Where tabs stand: spread evenly round the part, each on a straight or a wide round piece of it, with the rim outside. -> [{x, y, nx, ny, half}] */
export function tabsRound(p, { tool: D, count = 0, high = TAB, wide = WIDE, loose = null }) {
  const R = D / 2, loop = rings(p, p, R).reduce((a, l) => (long(l) > long(a) ? l : a)), all = long(loop), slope = high / SLOPE + 0.05;
  // (beside each there has to be room to come down again)
  let half = wide / 2;
  const need = () => 2 * (half + R + slope) + 0.15, most = () => Math.floor(all / need());
  let n = count || Math.max(3, Math.min(12, Math.round(all / 4)));
  if (most() < n) n = most();
  if (n < 2) { half = 0.06; n = Math.min(count || 3, most()); }
  if (n < 2) return [];
  const place = (s) => { let left = ((s % all) + all) % all; for (const e of loop) { const l = lengthOf(e); if (left <= l) { const t = left / l, [x, y] = at(e, t), [hx, hy] = heading(e, t); return { x: x + hy * R, y: y - hx * R, nx: -hy, ny: hx, sharp: isArc(e) && e.r < R + 0.5, half }; } left -= l; } return null; };
  // metal outside of it: the rim, and no other piece of the part, nor metal in a bay that is cut away with the ring
  const good = (q) => q && [ringWide(D) + 0.02, 0.6 * ringWide(D)].every((s) => { const [x, y] = [q.x + q.nx * s, q.y + q.ny * s]; return !p.blocked(x, y) && distance(p.walls, x, y) > s - 5e-3; }) && !(loose && [0.05, 0.15].some((s) => loose(q.x + q.nx * (ringWide(D) + s), q.y + q.ny * (ringWide(D) + s))));
  const flatOn = (s) => [-half, 0, half].every((d) => { const q = place(s + d); return good(q) && !q.sharp; }), out = [];
  for (let i = 0; i < n; i++) {
    const mid = all * (i + 0.5) / n;
    let best = null;
    for (const test of [flatOn, (s) => good(place(s))]) for (let k = 0; !best && k <= 24; k++) { const s = mid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.35 * all / n / 12; if (test(s)) best = place(s); }
    if (best) out.push({ x: best.x, y: best.y, nx: best.nx, ny: best.ny, half });
  }
  return out;
}
const long = (l) => l.reduce((n, e) => n + lengthOf(e), 0);

/** Metal that the ring cuts off from the rim, in a bay with a narrow mouth: it would come loose. (x, y) -> it is part of such a piece; null: there is none. far: how far out the ring reaches */
function loosePieces(p, far) {
  const b = p.box, m = far + 0.1, [w, h] = [b.x1 - b.x0 + 2 * m, b.y1 - b.y0 + 2 * m], c = Math.max(0.025, Math.max(w, h) / 220), nx = Math.ceil(w / c), ny = Math.ceil(h / c), X = b.x0 - m, Y = b.y0 - m;
  const free = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [x, y] = [X + (i + 0.5) * c, Y + (j + 0.5) * c], out = x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1; if ((out || (p.outside(x, y) && !p.blocked(x, y))) && distance(p.walls, x, y) > far) free[j * nx + i] = 1; }
  const list = [];
  const add = (i, j) => { if (i >= 0 && j >= 0 && i < nx && j < ny && free[j * nx + i] === 1) { free[j * nx + i] = 2; list.push(j * nx + i); } };
  for (let i = 0; i < nx; i++) { add(i, 0); add(i, ny - 1); }
  for (let j = 0; j < ny; j++) { add(0, j); add(nx - 1, j); }
  for (let n = 0; n < list.length; n++) { const i = list[n] % nx, j = (list[n] - i) / nx; add(i - 1, j); add(i + 1, j); add(i, j - 1); add(i, j + 1); }
  if (!free.some((v) => v === 1)) return null;
  return (x, y) => { const i = Math.floor((x - X) / c), j = Math.floor((y - Y) / c); for (let b1 = j - 1; b1 <= j + 1; b1++) for (let a = i - 1; a <= i + 1; a++) if (a >= 0 && b1 >= 0 && a < nx && b1 < ny && free[b1 * nx + a] === 1) return true; return false; };
}

const DISC = [[0, 1], [0.35, 8], [0.7, 20], [1, 72]].flatMap(([r, n]) => Array.from({ length: n }, (_v, i) => [r * Math.cos(2 * Math.PI * i / n), r * Math.sin(2 * Math.PI * i / n)]));
/** What a pen's cutter of radius R has cut so far, kept from here on. -> {gone(x, y, z): is all the metal under the cutter gone there, down to z?, lowest(x, y, z): the lowest height, no lower
 *  than z, down to which it is; null: not known to be, held(): how many ways are kept}. A way that goes down counts only from where it is that low.
 *  Each way is kept once. Down a ramp round many teeth each short piece ends at a height of its own: a list of ways for every height grew with the square of the teeth, to gigabytes, and ended the browser's page */
export function cutBy(go, R) {
  const cuts = [], levels = new Set(), far = 2 * R + 1e-3;
  let inside = false;
  for (const name of ['along', 'line']) {
    const was = go[name];
    go[name] = (...a) => {
      if (inside) return was(...a);
      const [from, z0] = [go.pos, go.z];
      inside = true;
      try { was(...a); } finally { inside = false; }
      const e = name === 'along' ? a[0] : { x0: from[0], y0: from[1], x1: go.pos[0], y1: go.pos[1] };
      if (lengthOf(e) > 1e-9) { cuts.push({ e: withBox(e), z0, z1: go.z }); levels.add(go.z); }
      return undefined;
    };
  }
  /** the ways near a place, however deep they are */
  const nearTo = (x, y) => cuts.filter(({ e }) => Math.max(e.box[0] - x, x - e.box[2], e.box[1] - y, y - e.box[3]) < far + 1e-9 && nearestOn(e, x, y).d < far + 1e-9);
  /** a way, or the part of it, that was cut down to z; null: none of it */
  const downTo = ({ e, z0, z1 }, z) => {
    const low = z + 1e-6, t = (low - z0) / (z1 - z0);
    return z0 <= low && z1 <= low ? e : z1 <= low && t < 1 ? part(e, t, 1) : z0 <= low && t > 0 ? part(e, 0, t) : null;
  };
  const goneBy = (ways, x, y, z) => {
    const near = ways.map((c) => downTo(c, z)).filter((e) => e && nearestOn(e, x, y).d < far);
    return near.length > 0 && DISC.every(([a, b]) => near.some((e) => nearestOn(e, x + a * R, y + b * R).d < R + 5e-4));
  };
  const lowest = (x, y, z) => {
    const ways = nearTo(x, y), all = [...levels].filter((v) => v >= z - 1e-9).sort((a, b) => a - b);
    // (what is gone down to one height is gone down to any above it)
    let [a, b] = [0, all.length];
    while (a < b) { const m = (a + b) >> 1; if (goneBy(ways, x, y, all[m])) b = m; else a = m + 1; }
    return all[a] ?? null;
  };
  return { gone: (x, y, z) => goneBy(nearTo(x, y), x, y, z), lowest, held: () => cuts.length };
}

/**
 * The ring's path. Fast it only goes down where gone() says that the metal is away; anywhere else down a ramp at the feed.
 * p: the outline with z, how deep it goes. o: {tool, fin: what is left for the wall's last pass, lane: a layer, pass: a layer of that last pass, ramp, from: the metal's top, gap, clear, against,
 *   hold, low: the height where the last layer begins, floor: the part's underside, loose: loosePieces()'s, tabs: tabsRound()'s, tabTop, says: what the program says when the last layer begins}
 */
export function ringPath(p, o) {
  const R = o.tool / 2, wide = sideFor(o.tool), d0 = R + o.fin, d1 = d0 + wide, side = openSide(o), moves = [], go = pen(moves), { gone, lowest } = cutBy(go, R), hold = { tabs: o.tabs, tabTop: o.tabTop, R, ramp: o.ramp, slope: SLOPE };
  const loops = (d) => rings(p, p, d).map((l) => turned(l, o).map((e) => withBox(e))), outer = loops(d1), inner = loops(d0), wall = loops(R), first = outer.flat();
  if (!outer.length || !wall.length) throw new Error('there is no way round it');
  const { loose } = o, step = 0.8 * R, more = [];
  if (loose) for (let d = d1 + step, k = 0; k < 400; d += step, k++) {
    const l = rings(p, p, d).map((q) => turned(q, o)), out = Math.max(0, d1 + R - d) + 0.02, on = (e, t) => { const [x, y] = at(e, t), [a, b] = heading(e, t); return loose(x - side * b * out, y + side * a * out); };
    const mine = l.filter((q) => q.some((e) => on(e, 0.5))).flatMap((q) => { const known = q.map((e) => ({ e })); return runsOf(q, (x, y) => known.some(({ e }) => { const m = nearestOn(e, x, y); return m.d < 1e-6 && on(e, m.t); }), 0.05); });
    if (!mine.length) break;
    more.push(mine.map((r) => ({ ...r, d, near: r.pieces.map((e) => withBox(e)) })));
  }
  // where to begin on a closed curve: on its longest pieces, as far from the tabs as the way down again behind them; else at least not over one
  const spots = [0.5, 0.25, 0.75, 0.1, 0.9, ...Array.from({ length: 23 }, (_v, k) => (k + 1) / 24)];
  const places = (l, z) => { const all = l.map((e, i) => ({ e, i })).sort((a, b) => lengthOf(b.e) - lengthOf(a.e)).flatMap(({ e, i }) => spots.map((t) => ({ e, i, t }))), clear = (by) => all.filter(({ e, t }) => !onTab(hold, z, ...at(e, t), by)), far = o.tabTop > z ? clear((o.tabTop - z) / SLOPE + 0.1) : all; return far.length ? far : clear(0.03); };
  const off = (e, t, a) => { const s = at(e, t), h = heading(e, t); return [s[0] - side * h[1] * a, s[1] + side * h[0] * a]; };
  const over = (q) => { if (go.pos) go.up(o.clear); go.over(...q); };
  /** fast to above a place on a curve, as low as the metal is gone there */
  const above = (q, before) => { over(q); const h = lowest(...q, before); go.up(h === null ? o.from + o.gap : h + 0.02); };
  /** how long the way down along a curve is, till it is at z: a tab on the way lifts it, and it comes down again behind that, steeper. Once round from there it is at z again,
   *  and not on the slope behind a tab */
  const downhill = (turn, z) => {
    const least = (go.z - z) / o.ramp, dry = { z: go.z, all: 0, foot: null, down(h) { this.z = h; }, along(e, _f, h) { this.all += lengthOf(e); if (h !== undefined) this.z = h; if (this.foot === null && this.z <= z + 1e-9) this.foot = this.all; } };
    if (!hold.tabs || z >= o.tabTop - 1e-6) return least;
    trace(dry, around(turn, least + 3 * long(turn)), 'slot', z, hold);
    return dry.foot ?? least + 2 * long(turn);
  };
  /** down a ramp along a curve in full metal, and once round at its foot */
  const ramped = (l, z, before) => {
    const [b] = places(l, z);
    if (!b) throw new Error('there is no place to start round it');
    const turn = startAt(l, b.i, b.t);
    above(at(turn[0], 0), before);
    trace(go, around(turn, downhill(turn, z) + long(turn)), 'slot', z, hold);
  };
  /** down where the metal is gone already */
  const into = (q, z) => { over(q); go.up(z + 0.02); go.down(z); };
  /** along the part where the ring's outer half is open already; in a bay that only this one gets into the cutter is buried */
  const beside = (l, z, before, d, film = z) => {
    const gap = d1 - d, been = (x, y) => distance(first, x, y);
    const b = places(l, z).find(({ e, t }) => { const q = off(e, t, gap); return been(...q) < 2e-3 && gone(...q, film); });
    if (!b) { ramped(l, z, before); return; }
    const turn = startAt(l, b.i, b.t);
    // (film: how high a last thin layer still stands there: through that it goes on a ramp along the part, not straight down)
    into(off(b.e, b.t, gap), film);
    go.line(...at(b.e, b.t), 'cut');
    let run = [], kind = '';
    const put = () => { if (run.length) trace(go, run, kind, z, hold); run = []; };
    for (const e of film > z ? around(turn, (film - z) / o.ramp + long(turn)) : turn) { const f = [0.1, 0.5, 0.9].some((t) => been(...at(e, t)) > gap + 0.02) ? 'slot' : 'cut'; if (f !== kind) { put(); kind = f; } run.push(e); }
    put();
  };
  /** all of the loose pieces in a bay, from the ring outwards. first: before the ring gets this deep: the metal under them still holds them then */
  const rest = (z, before, first = false) => more.forEach((runs, k) => { for (const r of runs) {
    const [e] = r.pieces, from = off(e, 0, -step);
    if ((k ? distance(more[k - 1].flatMap((q) => q.near), ...from) < 2e-3 : !first) && gone(...from, z)) { into(from, z); go.line(...at(e, 0), 'cut'); trace(go, r.pieces, 'cut', z, {}); continue; }
    above(at(e, 0), before);
    let way = r.pieces;
    for (let n = 0; go.z > z + 1e-9 && n < 400; n++) { trace(go, way, 'slot', z, { ramp: o.ramp }); if (!r.closed) way = flipLoop(way); }
    trace(go, way, 'slot', z, {});
  } });
  let before = o.from;
  for (const z of layersOf(o.from, o.low, o.lane)) {
    for (const l of outer) ramped(l, z, before);
    rest(z, before);
    for (const l of inner) beside(l, z, before, d0);
    before = z;
  }
  // the wall to size, as long as the metal under it holds the part
  const ends = (l, { e, i, t }) => { const turn = lapped(l, i, t, o.tool); return { way: turn.way, come: quarters(at(e, t), heading(e, t), wide, side).come, leave: quarters(turn.end, turn.h, wide, side).leave }; };
  for (const z of layersOf(o.from, o.low, o.pass)) for (const l of wall) {
    const on = (() => { const ok = places(l, z).find((b) => { const q = ends(l, b); return [q.come, q.leave].every((c) => [0, 0.5, 1].every((s) => { const [x, y] = at(c, s), d = distance(p.walls, x, y); return !p.blocked(x, y) && d > R - 1e-6 && distance(first, x, y) < Math.max(0, d1 - d) + 1e-3; })) && gone(...at(q.come, 0), z); }); return ok || null; })();
    if (!on) { beside(l, z, o.from, R); continue; }
    const q = ends(l, on);
    into(at(q.come, 0), z);
    go.along(q.come, 'wall');
    for (const m of q.way) go.along(m, 'wall');
    go.along(q.leave, 'wall');
  }
  // and now slowly: only the tabs or the skin hold it when this is done. Cut all the way through, the metal under it goes last of all, beside the part itself
  const began = moves.length, skin = o.hold === 'through' ? o.floor + SKIN.inch : p.z;
  rest(p.z, before, true);
  for (const l of outer) ramped(l, skin, before);
  for (const l of wall) beside(l, p.z, before, R, skin);
  let z = Infinity;
  moves.forEach((m, i) => {
    const was = z;
    if (m.z !== undefined) z = m.z;
    if (i >= began && m.g) m.s = o.tabs && o.tabs.length && Math.max(was, z) > p.z + 1e-4 ? BESIDE / (m.f === 'ramp' ? LAST : m.f === 'slot' ? 0.6 : 1) : LAST;
  });
  if (o.says) moves[began].says = o.says;
  if (go.pos) go.up(o.clear);
  return moves;
}
/** may this pointed cutter go along the outside's edge while the metal beside it still stands? It cuts a V in full metal: only one with next to no flat end */
export const cutsInMetal = (t) => ((t.profile || {}).tip_dia || 0) <= 0.05;
/** the same way, a good deal slower where it cuts */
export const slower = (path, by) => path.map((m) => (m.g ? { ...m, s: (m.s || 1) * by } : m));
/** The ring, all worked out: {path, z, low, tabs, wide, notes, tell}. free: freeFor()'s; p: the outline; o: {tool: the cutter's diameter, fin, lane, pass, ramp, from, gap, clear, against, bottom, size(v): a length in words} */
export function planRing(p, free, o) {
  const D = o.tool, all = o.from - o.bottom, { hold } = free, thick = free.thick || SKIN.inch, high = Math.min(free.high || TAB, 0.5 * all);
  const loose = 'loose' in o ? o.loose : loosePieces(p, ringWide(D) - 0.01 + o.fin), tabs = hold === 'tabs' ? tabsRound(p, { tool: D, count: free.count, high, loose }) : [], inside = (free.held || []).some((c) => c.x > p.box.x0 && c.x < p.box.x1 && c.y > p.box.y0 && c.y < p.box.y1 && !p.outside(c.x, c.y));
  if (hold === 'tabs' && !tabs.length) return planRing(p, { ...free, hold: 'skin' }, { ...o, loose, small: true });
  const z = hold === 'skin' ? o.bottom + thick : o.bottom - 0.02, low = Math.min(o.from - 0.25 * all, hold === 'tabs' ? o.bottom + high : hold === 'skin' ? z + Math.min(0.05, 0.3 * all) : o.bottom + Math.min(TAB, 0.3 * all));
  const n = tabs.length, by = hold === 'tabs' ? `only ${n} tabs hold the part then` : hold === 'skin' ? `only a skin of ${o.size(thick)} holds the part then` : inside ? 'only what holds it inside holds the part then' : 'nothing holds the part at its end';
  const path = ringPath({ ...p, z }, { ...o, hold, low, loose, floor: o.bottom, tabs: n ? tabs : null, tabTop: o.bottom + high, says: `The last layer, at half the feed: ${by}` });
  const notes = [hold === 'tabs' ? `${n} tabs ${o.size(2 * tabs[0].half)} wide and ${o.size(high)} high hold it in the stock: saw them through and file them off` : hold === 'skin' ? `a skin of ${o.size(thick)} stays under it${o.small ? ', as it is too small for tabs' : ''}: break the part out and sand the skin off` : inside ? 'it is cut all the way through: what holds it inside has to stay tight' : 'it is cut all the way through and comes loose at the end',
    `the last ${o.size(low - z)} goes at half the feed and down ramps, ${n ? 'slower still beside the tabs and over them, ' : ''}as ${by}`];
  const warning = hold === 'through' && !inside ? 'The part comes loose when the last cut is through, and the cutter can throw it. Take tabs or a thin skin, unless a screw or a clamp through a hole in it holds it' : '';
  return { path, z, low, tabs, high, wide: ringWide(D), hold, notes, warning, tell: `Last of all it is cut free: only a ring round it, ${o.size(ringWide(D))} wide. The metal outside of that stays, for the clamps` };
}
/** what is to be done when it is cut, for the setup sheet */
export const afterwards = (hold) => (hold === 'skin' ? 'Break the part out of the skin that holds it, and sand off what is left of that' : hold === 'through' ? 'The part is loose at the end: don\'t reach in before the spindle stands still' : 'Saw through the tabs that hold the part, and file off what is left of them');

