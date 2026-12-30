// ending.js - how a program ends in the 3D view: behind the last cut the finished part comes out of its vise, turns over once and lies where the page shows a finished part ("home"). And how a part that was
// opened shows itself: once all the way round. The finished part is drawn from the metal that home shows, all cuts in it, in the first holding's program; a place is {rows, shift} there, and home is NONE.
// Several parts that were cut one by one, or in vises of their own, are the same part drawn in several places (`all`). No page and no GPU here.
import { NONE, at, back, chain, moved } from './holdings.js';
import { placesOf } from '../several-parts/part_places.js';
import { axisOf, about, ease } from './whole_view.js';

/** seconds the time line has for it after the last cut, with those in which only the cutter goes. one: there is one holding, and nothing turns over */
export const END_SECONDS = { over: 2.8, one: 1.5 };
const CUTTER_GOES = 0.35;
export const OPEN_SECONDS = 3;
/** a part with one holding rests so much nearer: of what is seen from side to side */
export const NEARER = 0.94;

const share = (s, from, to) => ease((s - from) / (to - from));
const mean = (b) => b.min.map((v, a) => (v + b.max[a]) / 2);
const highOf = (b) => 0.3 * Math.hypot(...b.max.map((v, a) => v - b.min[a])) + 0.1;
const plus = (p, d) => p.map((v, a) => v + d[a]);
/** a body that is turned about its own middle, which lies at c */
const placed = (rows, mid, c) => ({ rows, shift: c.map((v, a) => v - (rows[a][0] * mid[0] + rows[a][1] * mid[1] + rows[a][2] * mid[2])) });
const turned = (rows, by) => chain({ rows, shift: [0, 0, 0] }, { rows: by, shift: [0, 0, 0] }).rows;

/** Where a body is on its way from one place to another: t: how far (0 to 1), up: how much higher than the straight way. mid: its middle, in its own program */
export function onWay(from, to, mid, t, up = 0) {
  if (t <= 0 && !up) return from;
  if (t >= 1 && !up) return to;
  const { axis, angle } = axisOf(turned(back(from).rows, to.rows)), a = at(from, mid), b = at(to, mid);
  return placed(turned(from.rows, about(axis, angle * t)), mid, a.map((v, i) => v + (b[i] - v) * t + (i === 2 ? up : 0)));
}

/** all of several parts, as if they were one body: d: where each is from the first one. undefined: there is one */
export const together = (parts, pose) => (parts ? parts.map((d) => ({ rows: pose.rows, shift: at(pose, d) })) : undefined);

/**
 * What the end of a program needs to know. ended: endedIn(); box: {min, max} of the finished part, as the metal has it that is drawn; apart: apartIn(), or null
 * -> {one: nothing is turned over, first: the place it leaves (as the last holding has it in its vise), off: from the last holding's zero to that of the metal, mid, high: how far it goes up, by: the last holding,
 *     parts: where each of several parts is, from the first one, n: the one that was cut last, -1: all of them at once, whole: {mid, high} of all of them}; null: home does not show the finished part
 */
export function endOf(stations, ended, box, apart = null) {
  const one = { one: true, first: NONE, off: [0, 0, 0], mid: mean(box), high: highOf(box), by: 0, whole: { mid: mean(box), high: highOf(box) } };
  if (stations.length < 2) return one;
  const [top] = stations, by = stations.length - 1, last = stations[by], lies = last.before.find((b) => b.h === top.h && b.from === top.from);
  if (!ended || !lies) return null;
  const off = stations.reduce((n, s) => plus(n, s.off), [0, 0, 0]), p = back(lies), all = apart ? around(apart) : box, n = apart && last.part ? last.part - 1 : -1;
  // (one that comes to others goes over them, whichever way it is turned just then)
  const over = n < 0 ? one.high : 0.5 * Math.hypot(...box.max.map((v, a) => v - box.min[a])) + 0.5 * (box.max[2] - box.min[2]) + 0.1;
  return { ...one, one: false, high: over, first: { rows: p.rows, shift: plus(p.shift, off) }, off, by, whole: { mid: mean(all), high: highOf(all) }, ...(apart ? { parts: apart.at, n, mid: n > 0 ? plus(one.mid, apart.at[n]) : one.mid } : {}) };
}
/** the box round all of several parts: apartIn()'s */
export const around = ({ box, at: places }) => ({ min: box.min.map((v, a) => v + Math.min(...places.map((d) => d[a]))), max: box.max.map((v, a) => v + Math.max(...places.map((d) => d[a]))) });
const LIFTED = 0.42;
/** ... on their way to home. The one that was cut last comes to the others, which lie there; they are not seen before it is up (v: how far it is), for its vise may stand where one of them lies. Or each comes
 *  out of its own vise */
function partsAt(e, pose, v) {
  if (!e.parts) return undefined;
  if (e.n < 0) return e.parts.map((d) => ({ rows: pose.rows, shift: plus(pose.shift, d) }));
  const last = { rows: pose.rows, shift: at(pose, e.parts[e.n]) };
  return v < LIFTED ? [last] : e.parts.map((d, i) => (i === e.n ? last : { rows: NONE.rows, shift: d }));
}

// Whose cuts have the colours of their tools, as setTone() of stock_hd.js wants it, but for k: the holding. As it lies in its vise that is the holding that cut it last; at home the first one
const plain = { own: 0, was: 0, k: -1, rest: 0 };

/**
 * The stretch after the last cut, s: 0 to 1 of it. First only the cutter and its lines go: {lines: how much of them is gone}. Then {pose, all, open: how far the jaws are open, gone: how much of the vise is gone,
 *  out: how much of the way up and over has to be in the picture, near: how much nearer the part is, or the view to several parts, block: how much of the lines of home's block is there, tone}
 */
export function endAt(e, s) {
  const p = CUTTER_GOES / END_SECONDS[e.one ? 'one' : 'over'], v = Math.min(1, (s - p) / (1 - p));
  if (s < p) return { lines: ease(s / p) };
  if (e.one) return { pose: NONE, open: share(v, 0, 0.35), gone: share(v, 0.15, 0.85), out: 0, near: share(v, 0.1, 1), block: 1, tone: plain };
  const up = share(v, 0.12, 0.45) - share(v, 0.62, 1), pose = onWay(e.first, NONE, e.mid, share(v, 0.24, 0.92), e.high * up), own = 1 - share(v, 0.3, 0.85);
  return { pose, all: partsAt(e, pose, v), open: share(v, 0, 0.18), gone: share(v, 0.1, 0.42), out: share(v, 0.1, 0.4) - share(v, 0.66, 1), near: e.parts ? share(v, 0.6, 1) : 0, block: share(v, 0.88, 1), tone: { own, was: own, k: e.by, rest: 0 } };
}
/** once all the way round, over as it is turned in the vise, and back to where it was. Several parts go round as one */
export function roundAt(e, s) {
  const up = share(s, 0, 0.4) - share(s, 0.6, 1), c = share(s, 0.1, 0.4) - share(s, 0.6, 0.9), { mid, high } = e.whole;
  const pose = s <= 0 || s >= 1 ? NONE : placed(about(axisOf(back(e.first).rows).axis, 2 * Math.PI * share(s, 0.05, 0.95)), mid, plus(mid, [0, 0, high * up]));
  return { pose, all: together(e.parts, pose), out: up, block: 1 - share(s, 0, 0.1) + share(s, 0.9, 1), tone: { own: 0, was: c, k: -1, rest: c } };
}
/**
 * Where the ways of the cutter in the other holdings lie on the finished part, as home shows it: [{s: the holding, places: [{rows, shift, mid}]}]: a point p of its program is at rows * p + shift there. The same
 * turns with which wholeCuts() takes their cuts there, the other way round. Not of soft jaws: that is no cut of the part; [] where home does not show the finished part.
 * Copies that have a vise each are turned over each by itself: such a holding has as many places, and a move belongs to the one whose part is nearest (mid: its middle, in the holding's own program)
 */
export function waysHome(stations, ended, apart = null) {
  const [first] = stations, out = [];
  if (!ended) return out;
  for (const s of stations.slice(1)) {
    const b = s.h.fixture ? null : s.before.find((q) => q.h === first.h && q.from === first.from);
    if (!b || (!apart && (s.part || 1) !== (first.part || 1))) continue;
    const home = { rows: b.rows, shift: b.shift }, own = apart && s.h.copies && s.h.copies.way !== 'plate' ? placesOf(s.h.copies) : [[0, 0]], mid = apart ? at(back(home), mean(apart.box)) : [0, 0];
    out.push({ s, places: own.map(([x, y], i) => { const by = [x - own[0][0], y - own[0][1]]; return { ...chain(chain(moved(-by[0], -by[1]), home), apart && own.length > 1 ? moved(...apart.at[i]) : NONE), mid: [mid[0] + by[0], mid[1] + by[1]] }; }) });
  }
  return out;
}
/** the corners of the piece in some places of a way, so that the view can make room for them: [{min, max}] */
export const roomFor = (box, poses) => poses.flatMap((p) => Array.from({ length: 8 }, (_q, i) => { const q = at(p, [0, 1, 2].map((a) => (i >> a & 1 ? box.max[a] : box.min[a]))); return { min: q, max: q }; }));
