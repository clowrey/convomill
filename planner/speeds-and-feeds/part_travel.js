// part_travel.js - less way through the air, where nothing else changes by it. Two looks at a plan whose ways are all worked out. No page here.
//
//   shortWays(plan, o)   the pieces of a way between two rapid moves in another order, so that the tool goes less far over the part
//   lowWays(plan, o)     lifts no higher than they have to, and the feed begins nearer to the metal
//   Both after easeCuts() (part_load.js), which leaves out what would be cut twice, and before quickenCuts()
//   o: {machine: {rapid, accel}, out: 'ngc' or 'dp'} -> seconds won, about
//
// The order. Two pieces may only change places where neither comes near what the other one cuts: then each finds the same metal as before, and its load, its feed and what it leaves stay the same. Near walls
// that are thin for their height a deeper piece stays behind a shallower one a little further off, too; and round the part, where it may come loose, every layer is done before the next one.
//
// The height. Tools travel GAP over everything: over the raw block, as long as some of that stands. Once it is faced all over, that is lower. What counts is what is known for certain: a map on which a flat cutter
// has cut a little less than it really did, and everything that drills, balls, V tools and cutters for T-slots do counts for nothing. With clamps, or with several parts beside each other, nothing is lowered.
//
// The beginning. Over a top or a floor that this program has cut itself the feed starts CLOSE over it: what is left is how well two tools' lengths agree. A block that was not faced may be RAW higher than was
// said, and there it starts a little over that (the quick feeds of part_quicken.js go down as far). A way that comes down a ramp begins where the ramp is so near.
//
// Lengths are inches in the setup's program coordinates. for-developers/check_ribs.mjs and check_sides.mjs look at the written program and know nothing of this file.
import { GAP } from '../part_cam.js';
import { spend } from '../part_effort.js';
import { wayOf } from './part_load.js';
import { moveSeconds } from './machine_time.js';
import { hypot } from '../length.js';

export const CLOSE = 0.05;
const RAW = 0.05, OVER = 0.01;          // a block that was not faced yet may be so much higher than was said; and from there so far up
const APART = 0.05, FAR = 0.25;         // between what two cutters cut that change places; the same where one goes deeper than the other
const MOST = 600, SQUARES = 4e5;        // pieces in a way that is looked at; squares of the map
const SOME = 20, REACH = 80;            // so many of them are put somewhere else together, and no further than that
const LEAST = 0.3;                      // seconds: less than that is not worth another order
const ORDERED = ['pocket', 'rest', 'walls', 'outline', 'trim', 'edge', 'broken', 'chamfer', 'engrave'], ROUND = ['outline', 'trim', 'edge'];
const FLAT = ['mill', 'rougher', 'bull', 'face', 'insert'], STRAIGHT = ['spot', 'drill', 'sink', 'plunge', 'ream', 'bore'];

const live = (plan) => plan.cuts.filter((c) => !c.skip && c.tool && c.at.length);
/** does it go up over everything, or along up there? */
const lifted = (m, z, clear) => !m.g && z >= clear - 1e-6;

// ------------------------------------------------------------------ the order
export function shortWays(plan, o) {
  let won = 0, last = null;
  if (plan.errors.length) return won;
  for (const c of live(plan)) for (const p of c.at) {
    if (last && last.tool !== c.tool) last = null;
    if (p.path && ORDERED.includes(c.kind) && !c.freesIt && !(p.start && p.start.x != null)) won += reordered(c, p, plan.clear, last && last.at, o.machine);
    last = { tool: c.tool, at: endOf(p) };
  }
  return won;
}
function endOf(p) { let [x, y] = [p.x, p.y]; for (const m of p.path || []) { x = m.x ?? x; y = m.y ?? y; } return [x, y]; }

/**
 * A way in pieces, each all that is made at a feed without a rapid move in between: [{moves, from: [x, y, z], to, low, points: along it, come: the rapid moves to it from the one before,
 * under: places along those of them that go lower than over everything}]; null: it can't be taken apart
 */
function piecesOf(p, clear, step) {
  const out = [];
  let [at, one, come, under] = [[p.x, p.y, clear], null, [], []];
  for (const m of p.path) {
    if (m.says) return null;
    const a = at, way = wayOf(a, m), put = (list) => { const n = Math.max(1, Math.ceil(way.flat / step)); for (let i = list.length ? 1 : 0; i <= n; i++) list.push(way.at(i / n)); };
    at = way.b;
    if (!m.g) { if (one) { one = null; come = []; under = []; } come.push(m); if (way.flat > 1e-9 && Math.min(a[2], at[2]) < clear - 1e-6) put(under); continue; }
    if (!one) { one = { moves: [], from: a, to: null, low: Infinity, points: [a], come, under }; out.push(one); }
    put(one.points);
    one.moves.push(m); one.low = Math.min(one.low, at[2]); one.to = at;
  }
  return out;
}

/** another order for one way, if it is shorter: seconds won */
function reordered(c, p, clear, came, machine) {
  const near = c.tool.diameter + APART, size = near / 3, all = piecesOf(p, clear, size / 2), n = all ? all.length : 0;
  if (n < 3 || n > MOST) return 0;
  const { after, crossed } = beforeWhich(all, near, size, ROUND.includes(c.kind)), secs = (...v) => v.reduce((s, d) => s + moveSeconds(Math.abs(d), 0, machine), 0);
  const over = (a, b) => secs(clear - a[2], hypot(a[0] - b[0], a[1] - b[1]), clear - b[2]), along = (k) => { let [s, at] = [0, all[k - 1].to]; for (const m of all[k].come) { const way = wayOf(at, m); s += secs(way.long); at = way.b; } return s; };
  // (seconds from the end of each piece to where each one begins; the last row: from where the tool comes)
  const ways = all.map((_q, k) => (k ? along(k) : 0)), cost = [...all.map((q) => q.to), came && [...came, clear]].map((e, i) => Float64Array.from(all, (q, k) => (!e ? 0 : k === i + 1 && i < n ? ways[k] : over(e, q.from))));
  /** the same order with what is between the pieces: does the way that was there go only over what is cut by then? */
  const made = (order) => {
    const done = new Uint8Array(n), same = [];
    let s = cost[n][order[0]];
    order.forEach((k, i) => { if (i) { const was = order[i - 1]; same[i] = k === was + 1 && crossed[k].every((q) => done[q]); s += same[i] ? ways[k] : over(all[was].to, all[k].from); } done[k] = 1; });
    return { order, same, s };
  };
  const was = made(all.map((_q, i) => i)), best = [improved(was.order, cost, after), improved(nearestFirst(n, cost, after), cost, after)].map(made).sort((a, b) => a.s - b.s)[0], won = was.s - best.s;
  spend(n * n * 20);
  if (won < LEAST) return 0;
  p.path = [...best.order.flatMap((k, i) => [...(best.same[i] ? all[k].come : [...(i ? [{ g: 0, z: clear }] : []), { g: 0, x: all[k].from[0], y: all[k].from[1] }, { g: 0, z: all[k].from[2] }]), ...all[k].moves]), { g: 0, z: clear }];
  [p.x, p.y] = all[best.order[0]].from;
  return won;
}

/** after[i * n + j]: piece j has to stay behind i; crossed[j]: the pieces before j that have cut where the way to it goes low. layers: nothing deeper before all that is higher up */
function beforeWhich(all, near, size, layers) {
  const n = all.length, wide = (d) => Math.ceil(d / size), rim = wide(near + FAR) + 1, each = all.flatMap((q) => [...q.points, ...q.under]), low = [0, 1].map((a) => each.reduce((v, e) => Math.min(v, e[a]), Infinity)), high = [0, 1].map((a) => each.reduce((v, e) => Math.max(v, e[a]), -Infinity));
  const W = 2 * rim + 1 + Math.ceil((high[0] - low[0]) / size), H = 2 * rim + 1 + Math.ceil((high[1] - low[1]) / size), squares = (points) => [...new Set(points.map(([x, y]) => (Math.floor((y - low[1]) / size) + rim) * W + Math.floor((x - low[0]) / size) + rim))];
  const mine = all.map((q) => squares(q.points)), under = all.map((q) => squares(q.under)), marks = [0, 1].map(() => new Int32Array(W * H)), after = new Uint8Array(n * n), crossed = all.map(() => []);
  for (let i = 0; i < n; i++) {
    // (all that lies within so many squares of this piece)
    [near, near + FAR].forEach((d, k) => { const r = wide(d), map = marks[k]; for (const s of mine[i]) for (let j = -r; j <= r; j++) map.fill(i + 1, s + j * W - r, s + j * W + r + 1); });
    const by = (list, k) => list.some((s) => marks[k][s] === i + 1);
    for (let j = i + 1; j < n; j++) {
      if ((layers && all[j].low < all[i].low - 1e-3) || by(mine[j], Math.abs(all[i].low - all[j].low) < 1e-3 ? 0 : 1)) after[i * n + j] = 1;
      if (by(under[j], 0)) crossed[j].push(i);
    }
    spend(mine[i].length * 40 + n * 20);
  }
  return { after, crossed };
}

/** always on to the nearest one that may be next */
function nearestFirst(n, cost, after) {
  const order = [], done = new Uint8Array(n), wait = new Int32Array(n);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) wait[j] += after[i * n + j];
  for (let at = n; order.length < n;) {
    let best = -1;
    for (let j = 0; j < n; j++) if (!done[j] && !wait[j] && (best < 0 || cost[at][j] < cost[at][best] - 1e-9)) best = j;
    done[best] = 1; order.push(best); at = best;
    for (let j = best + 1; j < n; j++) wait[j] -= after[best * n + j];
  }
  return order;
}

/** some pieces one after the other are put somewhere else, as long as that makes it shorter and none gets before one that it has to follow */
function improved(order, cost, after) {
  const n = order.length, all = [...order], go = (a, b) => (b === undefined ? 0 : cost[a === undefined ? n : a][b]), holds = (i, j) => after[i * n + j];
  for (let turns = 0, again = true; again && turns < 20; turns++) {
    again = false;
    for (let i = 0; i < n; i++) for (let e = i, moved = false; e < Math.min(n, i + SOME) && !moved; e++) {
      const some = all.slice(i, e + 1), out = go(all[i - 1], all[i]) + go(all[e], all[e + 1]) - go(all[i - 1], all[e + 1]);
      if (out < 1e-6) continue;
      const put = (k) => { const gain = out - go(all[k - 1], all[i]) - go(all[e], all[k]) + go(all[k - 1], all[k]); if (gain < 1e-6) return false; all.splice(i, some.length); all.splice(k > e ? k - some.length : k, 0, ...some); return true; };
      for (let k = i - 1; k >= Math.max(0, i - REACH) && !moved && !some.some((s) => holds(all[k], s)); k--) moved = put(k);
      for (let k = e + 2; k <= Math.min(n, e + REACH) && !moved && !some.some((s) => holds(s, all[k - 1])); k++) moved = put(k);
      again ||= moved;
      spend(200);
    }
  }
  return all;
}

// ------------------------------------------------------------------ how high, and from where
/** what is gone for certain: how high the metal stands at the most, over squares of the block */
function sureMap({ min, max }, least) {
  const cell = Math.max(least / 16, Math.sqrt((max[0] - min[0]) * (max[1] - min[1]) / SQUARES), 0.004), w = Math.max(1, Math.ceil((max[0] - min[0]) / cell)), h = Math.max(1, Math.ceil((max[1] - min[1]) / cell)), E = 1.5 * cell + 1e-3, map = new Float32Array(w * h).fill(max[2] + RAW);
  /** each square whose middle lies in this circle: see(its number) */
  const inside = (x, y, r, see) => {
    for (let j = Math.max(0, Math.ceil((y - r - min[1]) / cell - 0.5)), to = Math.min(h - 1, Math.floor((y + r - min[1]) / cell - 0.5)); j <= to; j++) {
      const half = Math.sqrt(Math.max(0, r * r - (min[1] + (j + 0.5) * cell - y) ** 2));
      for (let i = Math.max(0, Math.ceil((x - half - min[0]) / cell - 0.5)), e = Math.min(w - 1, Math.floor((x + half - min[0]) / cell - 0.5)); i <= e; i++) see(j * w + i);
    }
  };
  return {
    cell, E,
    /** a flat end of this radius goes along a way: what it takes for certain is E less on each side */
    cut(way, r) {
      const R = r - E;
      if (R < cell) return;
      const pace = 0.25 * R, n = Math.max(1, Math.ceil(way.long / pace)), least1 = Math.sqrt(R * R - pace * pace / 4);
      for (let i = 0; i <= n; i++) { const [x, y, z] = way.at(i / n); inside(x, y, least1, (k) => { if (map[k] > z) map[k] = z; }); }
      // (down a slope each place is stamped as low as it is there, never lower)
      spend((n + 1) * (R / cell) ** 2);
    },
    /** the highest that may stand under a tool of this radius. Over the block's rim and beside it: a raw block may be wider than was said, too */
    under(x, y, r) { let most = -Infinity; inside(x, y, r + (x - r < min[0] || x + r > max[0] || y - r < min[1] || y + r > max[1] ? Math.max(E, RAW) : E), (k) => { if (map[k] > most) most = map[k]; }); return most; },
    most() { let top = -Infinity; for (let k = 0; k < map.length; k++) if (map[k] > top) top = map[k]; spend(map.length / 4); return top; },
  };
}

export function lowWays(plan, o) {
  const cuts = live(plan), clear = plan.clear;
  if (!cuts.length || !plan.now || plan.errors.length || plan.copies || o.out !== 'ngc') return 0;
  const mills = cuts.filter((c) => FLAT.includes(c.use)), map = sureMap(plan.now, mills.length ? Math.min(...mills.map((c) => c.tool.diameter)) : 0.5), jaws = ((plan.ground || {}).jaws || {}).top ?? -Infinity;
  // (clamps stand higher than the part, and may be moved halfway)
  const free = !plan.second && !(plan.held || []).length && !((plan.ground || {}).guard || []).length, plane = () => (free ? Math.min(clear, Math.max(map.most(), jaws) + GAP) : clear);
  let won = 0, high = plane();
  const secs = (d) => 60 * d / o.machine.rapid;
  for (const c of cuts) {
    const prof = c.tool.profile || {}, flat = FLAT.includes(c.use) && !prof.tip_angle && prof.shape !== 'ball' && !['surface', 'under'].includes(c.kind), R = c.tool.diameter / 2;
    // (what a cutter's round corners, its inserts or a wavy edge leave at its rim is not known so well)
    const sure = flat ? R - (prof.shape === 'bull' ? prof.corner_radius || 0 : 0) - (c.kind === 'face' ? 0.02 * R : c.use === 'rougher' ? 0.02 : ['face', 'insert'].includes(c.use) ? 0.1 * R : 0) : 0;
    for (const p of c.at) {
      if (!p.path) won += nearer(c, p, R); else if (!(p.start && p.start.x != null)) along(c, p, R, sure);
    }
    const now = flat ? plane() : high;
    if (c.clear === undefined && now < clear - 1e-3) { c.at.forEach((p, i) => { p.clear = i < c.at.length - 1 ? high : now; }); won += secs(2 * (clear - high) * c.at.length); }
    high = now;
  }
  return won;

  /** a hole: from CLOSE over what it begins in, where that is known */
  function nearer(c, p, R) {
    if (!STRAIGHT.includes(c.kind) || c.clear !== undefined || c.use === 'counterbore' || p.metal !== undefined || p.from === undefined || p.entry) return 0;
    const metal = p.from - GAP, raw = Math.abs(metal - plan.now.max[2]) < 1e-3, known = map.under(p.x, p.y, Math.max(R, (c.d || 0) / 2)) <= metal + 1e-3;
    if (!(known || raw) || metal - p.z < 0.02) return 0;
    p.gap = known ? CLOSE : RAW + OVER; p.from = metal + p.gap;
    return 60 * (GAP - p.gap) / c.feed;
  }

  /** a way: its lifts only as high as they have to be, and each piece from where metal may come */
  function along(c, p, R, sure) {
    const path = [];
    let at = [p.x, p.y, clear], first = true;
    for (let i = 0; i < p.path.length; i++) {
      const m = p.path[i], way = wayOf(at, m);
      if (lifted(m, way.b[2], clear)) { path.push(m.z === undefined || c.clear !== undefined ? m : { ...m, z: high }); at = way.b; continue; }
      // (straight down at rapid from up there, and then a feed that goes on down)
      if (!m.g && at[2] >= clear - 1e-6 && m.x === undefined && m.y === undefined) {
        const late = begins(p.path, i + 1, way.b, R, c.feed);
        if (late) {
          const [x, y, z] = late.from;
          if (late.over) { const k = path.findLastIndex((q) => q.x !== undefined || q.y !== undefined); if (k >= 0 && path.slice(k).every((q) => !q.g)) path[k] = { ...path[k], x, y }; else if (!path.some((q) => q.g)) path.push({ g: 0, x, y }); else { path.push(m); at = way.b; first = false; continue; } if (first) [p.x, p.y] = [x, y]; }
          path.push({ ...m, z }, ...late.rest);
          // (the rest of the move that it begins in)
          let b = late.from;
          for (const q of late.rest) { const w = wayOf(b, q); if (sure) map.cut(w, sure); b = w.b; }
          won += late.won; i = late.next - 1; at = b; first = false;
          continue;
        }
      }
      first = first && !m.g && way.b[2] >= clear - 1e-6;
      if (m.g && sure) map.cut(way, sure);
      path.push(m); at = way.b;
    }
    p.path = path;
  }

  /** Where a way that comes down from here at a feed gets near to metal: {from: [x, y, z], over: is that another place, rest: what is left of the move there, next: the move after it, won: seconds}; null: at once, or nobody knows */
  function begins(path, i, a, R, feed) {
    const ok = ([x, y, z]) => { const high = map.under(x, y, R); return high <= z - (high > plan.now.max[2] ? OVER : CLOSE); };
    if (!ok(a)) return null;
    let [at, from, next, rest, far] = [a, a, i, [], 0];
    for (let k = i; k < path.length; k++) {
      const m = path[k], way = wayOf(at, m), n = Math.max(1, Math.ceil(way.long / 0.01));
      if (!m.g || m.says || !(way.b[2] < at[2] - 1e-9)) break;
      let t = 0;
      while (t < n && ok(way.at((t + 1) / n))) t += 1;
      spend(n * 20);
      if (!t) break;
      far += way.long * t / n; from = way.at(t / n);
      if (t < n) { const { full, ...part } = m; next = k + 1; rest = [part]; break; }
      at = way.b; next = k + 1; rest = [];
    }
    const over = hypot(from[0] - a[0], from[1] - a[1]) > 1e-6, s = 60 * far / feed - secs(a[2] - from[2]);
    return far > 0.02 && s > 0.1 ? { from, over, rest, next, won: s } : null;
  }
}
