// part_load.js - what every cut has to take, held against the metal as it stands when its turn comes, and eased where that is too much. No page here.
//
// The planner gives each cut a feed for what it should find: a slot of a known depth, a thin slice along a wall, what a bigger cutter left in the corners. Now and then more is
// there than it thought of: a corner cut at full depth by the wall's cutter, a way that runs into a rib, the last stretch of a narrow slot. So at the end the finished ways are gone
// through once more in a map of heights, cut by cut in their order. Where a cutter has to take more than it stands in a slot of the usual depth, it goes slower there, by as much;
// and where it runs through solid metal over its whole width, deeper than a slot may be, the same stretch is cut in layers first. Nothing is ever cut that was not cut before:
// the ways stay, only their feeds change, and the layers are the same way higher up.
//
// What a path goes along a second time at the same depth is left out before that: a slot or a ring just as wide as its cutter has two walls, and so its way was there and back, or round
// twice, a fifth of a thousandth beside itself: the second time the cutter only rubs.
//
//   easeCuts(plan, o) changes plan.cuts' paths. o: {mat: MATERIALS' row, limit: rpm, spindle, standing(): heightsOfPiece()'s of what goes into the holding, or null: a full block}
//   finished: the smallest cutter that went round the part last from the other side, 0: none did
//   -> how many cuts were changed
//
// Lengths are inches in the setup's program coordinates. for-developers/check_load.mjs looks at the written program in its own way and knows nothing of this file.
import { SHARES, speedsOf, powerAt } from '../part_cam.js';
import { stampCuts } from '../check/part_check.js';
import { distance } from '../pockets/part_offset.js';
import { spend } from '../part_effort.js';

const MILLS = ['mill', 'rougher', 'bull', 'ball'], TAU = 2 * Math.PI;
const MOST = 1.25;                // times what a slot of the usual depth takes: from there on it goes slower
// (and a long thin one bends: from 4 1/2 times its diameter down it is held back sooner, from 7 1/2 on at 0.8 of what a slot takes)
const mostOf = (reach, D) => MOST - (MOST - 0.8) * Math.max(0, Math.min(1, (reach / D - 4.5) / 3));
const SLOT = 1.45;                // times the usual depth of a slot: deeper than that in full metal it takes layers
const LEAST = 0.1, THIN = 0.02;   // of its feed: slower than that a cutter only rubs. One under 1/16 in breaks before that

/** What goes into a holding, for `standing`: how high it stands over each place (heightsOfPiece()), and up: to what height it is hollow there from below, as where an earlier holding has
 *  cut a window that is still covered by the block's rest */
export function standingOf(piece, heights) {
  const top = heights(piece), { min, max, solid } = piece, { w, h } = top, up = new Float32Array(w * h).fill(-1e9), low = min[2] + 1e-3, deep = max[2] - low, N = Math.max(8, Math.min(60, Math.ceil(deep / 0.03)));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = min[0] + (i + 0.5) / w * (max[0] - min[0]), y = min[1] + (j + 0.5) / h * (max[1] - min[1]);
    if (piece.column) { const runs = piece.column(x, y); if (!runs.length) up[j * w + i] = max[2]; else if (runs[0][0] > low) up[j * w + i] = runs[0][0]; continue; }
    if (solid(x, y, low)) continue;
    let [a, b] = [low, null];
    for (let n = 1; n <= N; n++) { const z = low + (n - 1e-3) / N * deep; if (solid(x, y, z)) { b = z; break; } a = z; }
    if (b === null) { up[j * w + i] = max[2]; continue; }
    for (let n = 0; n < 8; n++) { const z = (a + b) / 2; if (solid(x, y, z)) b = z; else a = z; }
    up[j * w + i] = a;
  }
  return { ...top, up };
}

/** one straight or round move from a to b as a function of 0 to 1, and how long it is */
export function wayOf(a, m) {
  const b = [m.x ?? a[0], m.y ?? a[1], m.z ?? a[2]], dz = b[2] - a[2];
  if (!(m.g > 1) || (!m.full && b[0] === a[0] && b[1] === a[1])) { const d = b.map((v, i) => v - a[i]); return { b, flat: Math.hypot(d[0], d[1]), long: Math.hypot(...d), at: (t) => a.map((v, i) => v + d[i] * t) }; }
  const r = Math.hypot(a[0] - m.cx, a[1] - m.cy), w = Math.atan2(a[1] - m.cy, a[0] - m.cx);
  let s = Math.atan2(b[1] - m.cy, b[0] - m.cx) - w;
  if (m.g === 3) while (s <= 1e-9) s += TAU; else while (s >= -1e-9) s -= TAU;
  return { b, flat: Math.abs(s) * r, long: Math.hypot(s * r, dz), at: (t) => (t >= 1 ? b : [m.cx + r * Math.cos(w + s * t), m.cy + r * Math.sin(w + s * t), a[2] + dz * t]) };
}

export function easeCuts(plan, o) {
  // (a pointed cutter in a V groove is no end mill: it takes little more than the groove's shape, in steps that were chosen for that)
  const cuts = plan.cuts.filter((c) => !c.skip && c.tool && c.at.length), mills = cuts.filter((c) => MILLS.includes(c.use) && !(c.tool.profile || {}).tip_angle && c.rpm && c.feed && c.at.some((p) => p.path));
  if (!cuts.length || !plan.now || plan.errors.length) return 0;
  // (several of a part are planned as one: what is eased in it is eased in each. Of a plate that was turned over it is not known here what stands beside each)
  if (plan.copies && plan.copies.way === 'plate' && o.standing) return 0;
  const { min, max } = plan.now, thin = mills.length ? Math.min(...mills.map((c) => c.tool.diameter)) : 0.5, area = (max[0] - min[0]) * (max[1] - min[1]), cell = Math.max(thin / 48, Math.sqrt(area / 3e6), 0.0015);          // (a thin cutter's slice from the side is a tenth of it: that has to be some squares wide)
  const w = Math.max(1, Math.round((max[0] - min[0]) / cell)), h = Math.max(1, Math.round((max[1] - min[1]) / cell)), v = { nx: w, ny: h, cx: (max[0] - min[0]) / w, cy: (max[1] - min[1]) / h, X0: min[0], Y0: min[1] };
  const map = new Float32Array(w * h).fill(max[2]), was = o.standing && o.standing(), hollow = was && was.up.some((z) => z > -1e8) ? new Float32Array(w * h).fill(-1e9) : null;
  if (was) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = Math.floor((v.X0 + (i + 0.5) * v.cx - was.lo[0]) / was.span[0] * was.w), b = Math.floor((v.Y0 + (j + 0.5) * v.cy - was.lo[1]) / was.span[1] * was.h); map[j * w + i] = a >= 0 && b >= 0 && a < was.w && b < was.h ? Math.min(max[2], was.z[b * was.w + a]) : min[2]; if (hollow && a >= 0 && b >= 0 && a < was.w && b < was.h) hollow[j * w + i] = was.up[b * was.w + a]; }
  // (what is cut down to such a hollow falls away: nothing stands there any more)
  const falls = () => { if (hollow) for (let q = 0; q < map.length; q++) if (map[q] <= hollow[q] + 1e-3) map[q] = min[2]; };
  falls();
  const early = was && cuts.some((c) => c.kind === 'pocket' && c.of && c.of.open) ? map.slice() : null;               // what the holdings before this one have left
  let changed = 0, rough = Infinity;               // rough: how far down this holding still clears round the part
  const done = [], threads = cuts.filter((c) => ['tap', 'thread', 'npt'].includes(c.kind)).flatMap((c) => c.at);
  for (const c of cuts) {
    if (c.at.some((p) => !p.path) && ['spot', 'drill', 'bore', 'plunge'].includes(c.kind) && c.key) { if (whatIsThere(c)) changed += 1; if (!c.at.length) continue; }
    if (!mills.includes(c)) { stampCuts(map, v, [c], max[2]); falls(); done.push(c); continue; }
    if (inBore(c)) { c.none = true; for (const q of cuts) if (q.kind === 'walls' && q.of === c.of) q.none = true; changed += 1; continue; }
    if (c.none) continue;
    if (nothingLeft(c)) { c.none = true; changed += 1; continue; }
    for (const p of c.at) {
      if (!p.path) { stampCuts(map, v, [{ ...c, at: [p] }], max[2]); falls(); continue; }
      const whole = p.path, less = c.close || c.last || c.use === 'ball' ? null : onceOnly(p.path, p, plan.clear, max[2]);         // (a tight size goes round again on purpose, and the cut that frees the part goes over its tabs)
      if (less) { p.path = less; changed += 1; }
      const work = idleOut(c, p) || cutAlready(c, p);
      if (work) { p.path = work; changed += 1; }
      if (['outline', 'trim'].includes(c.kind)) rough = Math.min(rough, lowest(p));
      let path = p.path, before = map.slice(), first = walk(map, c, p, path);
      // (what was left out may have been the sliver that a rapid after it goes over: then all of it stays as it was)
      if (path !== whole && first.rapid > 2e-5) {
        const left = map.slice(), other = (map.set(before), walk(map, c, p, whole));
        if (first.rapid > 1.05 * other.rapid + 2e-5) [path, p.path, first] = [whole, whole, other]; else map.set(left);
      }
      if (work && !p.path.some((q) => q.g)) { p.idle = true; continue; }             // (nothing of it is left)
      if (first.layers.length) { path = layered(path, first.layers, p, plan.clear); map.set(before); const again = walk(map, c, p, path); path = again.path || path; changed += 1; p.path = path; } else if (first.path) { p.path = first.path; changed += 1; }
      before = null;
    }
    if (c.at.some((p) => p.idle)) { c.at = c.at.filter((p) => !p.idle); if (!c.at.length) c.none = true; }
    falls();
    done.push(c);
  }
  const empty = plan.cuts.filter((c) => c.none);
  if (empty.length) plan.cuts = plan.cuts.filter((c) => !c.none);
  return changed;

  /**
   * Holes where something has been before: a bore that a pocket's cutter made to size, a drill that would go through one, a floor that a pocket has left lower. What finds nothing in its way down
   * to where it ends, or only block under the part, is left out; what finds less begins there, not in the air. A fine map of the place says so, from the cuts before it in this holding: the
   * one of the whole block would not see a last hundredth on a wall
   */
  function whatIsThere(c) {
    const d = c.kind === 'spot' ? Math.min(c.d, 0.8 * c.tool.diameter) : c.d || c.tool.diameter, r = d / 2, tip = c.kind === 'drill' && c.tool.profile ? r / Math.tan(((c.tool.profile.tip_angle || 118) / 2) * Math.PI / 180) : 0, keep = [];
    let any = false;
    for (const p of c.at) {
      if (p.path) { keep.push(p); continue; }
      // (over the whole tool: how high it stands there, on the map of the block; a little more round it, as the squares are coarse)
      const R = Math.max(r, c.tool.diameter / 2) + 2 * Math.max(v.cx, v.cy) + 0.02;
      let high = -Infinity;
      for (let j = Math.max(0, Math.floor((p.y - R - v.Y0) / v.cy)); j <= Math.min(h - 1, (p.y + R - v.Y0) / v.cy); j++) for (let i = Math.max(0, Math.floor((p.x - R - v.X0) / v.cx)); i <= Math.min(w - 1, (p.x + R - v.X0) / v.cx); i++) if (Math.hypot(v.X0 + (i + 0.5) * v.cx - p.x, v.Y0 + (j + 0.5) * v.cy - p.y) <= R) high = Math.max(high, map[j * w + i]);
      // (not a counterbore cutter: its pilot hangs under its edges, and goes into its hole at feed)
      if (high < p.from - 0.15 && high > p.z && c.use !== 'counterbore') { const from = high + 0.1; if (p.metal !== undefined) p.metal = Math.min(p.metal, high); if (p.top !== undefined) p.top = Math.min(p.top, high); p.from = from; any = true; }
      const near = done.filter((q) => q.kind !== 'spot' && q.tool && q.at.some((e) => (e.path ? true : Math.hypot(e.x - p.x, e.y - p.y) < r + (q.d || q.tool.diameter) / 2)));
      if (!near.length) { keep.push(p); continue; }
      const n = 90, f = { nx: n, ny: n, cx: 2 * r / n, cy: 2 * r / n, X0: p.x - r, Y0: p.y - r }, fine = new Float32Array(n * n).fill(max[2]);
      stampCuts(fine, f, near, max[2]);
      const low = Math.max(p.z + tip, threads.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-3) ? -Infinity : plan.under ?? -Infinity) + 0.002, stays = (i) => fine[i] > low && Math.hypot((i % n + 0.5 - n / 2) * f.cx, ((i / n | 0) + 0.5 - n / 2) * f.cy) < r - 0.002;
      let left = 0;
      for (let i = 0; i < fine.length; i++) if (stays(i)) left += 1;
      if (left > 10) keep.push(p); else any = true;             // (a ring that is still to be cut is hundreds of these squares, and a few at the rim are the stamp's own steps)
    }
    if (keep.length < c.at.length) { c.at = keep; if (!keep.length) c.none = true; }
    return any;
  }

  /**
   * Laps round the part that find nothing, as the holding from the other side has cut there: a cutter that clears does without them, and the last cut does where that holding had one with a
   * cutter no bigger than this one's, which left the very same wall. (Not where this holding has cleared round the part itself: what that leaves for the last cut is as thin as a sliver
   * on such a map, and only the last cut takes it.) Seen at the rim of the squares there may always be a sliver of nothing: what counts is metal that is wider than that.
   * The same for the last cut along the walls of a pocket that is open at a side: what goes along the open side, away from every wall, over a floor that is cut already.
   * -> the path without them, or null
   */
  function idleOut(c, p) {
    const ends = cuts.some((q) => q.kind === 'edge' && !q.error), last = c.kind === 'edge';
    const of = c.kind === 'walls' && c.of && c.of.open && !(c.of.traced && c.of.traced.yes) && c.of.walls.length < 1500 ? c.of : null;
    if (!of && !(was && (last ? (o.finished || 0) > 0 && o.finished <= c.tool.diameter + 1e-6 : ['outline', 'trim'].includes(c.kind) && ends))) return null;
    const R = c.tool.diameter / 2, far = (was ? Math.ceil(1.6 * Math.max(was.span[0] / was.w, was.span[1] / was.h) / Math.min(v.cx, v.cy)) : 0) + 2, lows = new Map(), been = new Map(), G = 0.06,
      // away from every wall; or by one along which this very path has gone before, and no further from it than now. (Then not a square of the map may be left there: in a slot hardly wider
      // than the cutter the way along its other wall is just beside the first)
      clearOf = (x, y, z) => {
        const d = distance(of.walls, x, y, R + 0.06), [i, j] = [Math.round(x / G), Math.round(y / G)];
        if (d > R + 0.05) return true;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of been.get(`${i + a} ${j + b}`) || []) if (Math.abs(q[2] - z) < 1e-6 && gone - q[4] > 0.5 && q[3] <= d + 2e-4 && Math.hypot(q[0] - x, q[1] - y) < G) return by = true;
        return false;
      }, mark = new Uint8Array(p.path.length), look = map.slice(), seen = new Int32Array(map.length);
    let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? plan.clear] : [p.x, p.y, plan.clear], run = [], found = [], id = 0, any = false, gone = 0, by = false;
    // (from where the lap at this height goes down: that of the one over it)
    const levels = new Set([max[2]]), over = (z) => Math.min(...[...levels].filter((l) => l > z + 1e-6));
    const close = () => { if (last && run.length && over(run.z) > rough + 1e-6) { run = []; found = []; id += 1; return; } if (run.length && !(of && found.length > (run.by || !was ? 0 : 3)) && !found.some((q) => { const i = q % w, j = (q / w) | 0; return i < far || j < far || i >= w - far || j >= h - far || [q - far, q + far, q - far * w, q + far * w].every((e) => seen[e] === id); })) { for (const no of run) mark[no] = 1; any = true; if (of) lows.set(run[run.length - 1], under(...run.end)); } run = []; found = []; id += 1; };
    const under = (x, y) => { let high = min[2]; for (let j = Math.max(0, Math.floor((y - R - v.Y0) / v.cy) - 1); j <= Math.min(h - 1, (y + R - v.Y0) / v.cy + 1); j++) for (let i = Math.max(0, Math.floor((x - R - v.X0) / v.cx) - 1); i <= Math.min(w - 1, (x + R - v.X0) / v.cx + 1); i++) if (Math.hypot(v.X0 + (i + 0.5) * v.cx - x, v.Y0 + (j + 0.5) * v.cy - y) < R + 1.5 * Math.max(v.cx, v.cy)) high = Math.max(high, look[j * w + i]); return high; };
    id = 1;
    p.path.forEach((m, no) => {
      const way = wayOf(at, m), flat = m.g && way.flat > 0 && Math.abs(way.b[2] - at[2]) < 1e-9, steps = flat && of ? Math.ceil(way.flat / 0.05) : 0;
      let level = flat;
      by = false;
      for (let i = 0; level && i <= steps && of; i++) level = clearOf(...way.at(i / steps));
      if (flat && of) for (let i = 0; i <= steps; i++) { const [x, y, z] = way.at(i / steps), d = distance(of.walls, x, y, R + 0.06), k = `${Math.round(x / G)} ${Math.round(y / G)}`; if (d < R + 0.06) { if (!been.has(k)) been.set(k, []); been.get(k).push([x, y, z, d, gone + way.flat * i / steps]); } }
      gone += way.flat;
      if (!level || (run.length && (of || at[2] !== run.z))) close();
      if (level) { run.push(no); run.z = at[2]; if (last) levels.add(at[2]); run.end = way.b; run.by = by; }
      if (m.g || at[2] < max[2]) {
        const n = Math.max(1, Math.ceil(way.long / Math.max(0.1 * R, 0.7 * Math.min(v.cx, v.cy))));
        for (let i = 1; i <= n; i++) {
          const [x, y, z] = way.at(i / n);
          for (let j = Math.max(0, Math.ceil((y - R - v.Y0) / v.cy - 0.5)); j <= Math.min(h - 1, (y + R - v.Y0) / v.cy - 0.5); j++) {
            const dy = v.Y0 + (j + 0.5) * v.cy - y, half = Math.sqrt(Math.max(0, R * R - dy * dy));
            for (let q = j * w + Math.max(0, Math.ceil((x - half - v.X0) / v.cx - 0.5)), e = j * w + Math.min(w - 1, Math.floor((x + half - v.X0) / v.cx - 0.5)); q <= e; q++) if (look[q] > z) { if (level && look[q] - Math.max(z, hollow ? hollow[q] : z) > 0.002) { seen[q] = id; found.push(q); } look[q] = hollow && hollow[q] > z ? min[2] : z; }
          }
        }
      }
      at = way.b;
    });
    close();
    return any ? without(p.path, mark, p, plan.clear, max[2], lows) : null;
  }

  /**
   * The way that clears round the part, without the moves over what the open pockets of this very holding have cut lower already, as over a foot beside a high wall or between the teeth round a hub.
   * Later cuts go down at rapid where this way has been, so nothing may be left out that is only as good as clear: a rib thinner than a square of the map is not seen on it. So it is looked at on
   * a map of its own, on which every cutter before this one was thinner, by E on each side: what they have not cut for certain stands there as a rib twice as wide as that. And this cutter is
   * taken as much wider. Only where all of that is clear a move is left out. -> the path without them, or null
   * The same for what clears an open pocket after another holding: beside a round part that was cut all the way round before there is nothing for it over its open side.
   */
  function cutAlready(c, p) {
    const beside = !!early && c.kind === 'pocket' && !!c.of && !!c.of.open;
    if (!beside && (was || c.kind !== 'outline' || !done.some((q) => q.kind === 'pocket' && q.of && q.of.open) || !cuts.some((q) => q.kind === 'edge' && !q.error))) return null;
    if (c.tool.profile?.shape === 'ball') return null;
    const cell = Math.max(v.cx, v.cy, ...(was ? [was.span[0] / was.w, was.span[1] / was.h] : [])), E = 1.5 * cell + 1e-3, R = c.tool.diameter / 2 + E, sure = beside ? early.slice() : new Float32Array(w * h).fill(max[2]);
    // (only flat ended cutters on ways of their own: a hole counts for nothing here)
    for (const q of done) if (MILLS.includes(q.use) && q.kind !== 'surface' && !(q.tool.profile || {}).tip_angle && q.tool.diameter > 4 * E && q.at.every((e) => e.path)) stampCuts(sure, v, [{ ...q, tool: { ...q.tool, diameter: q.tool.diameter - 2 * E } }], max[2]);
    const mark = new Uint8Array(p.path.length), lows = new Map();
    const highest = (x, y) => { let high = min[2]; for (let j = Math.max(0, Math.ceil((y - R - v.Y0) / v.cy - 0.5)); j <= Math.min(h - 1, (y + R - v.Y0) / v.cy - 0.5); j++) { const dy = v.Y0 + (j + 0.5) * v.cy - y, half = Math.sqrt(Math.max(0, R * R - dy * dy)); for (let q = j * w + Math.max(0, Math.ceil((x - half - v.X0) / v.cx - 0.5)), e = j * w + Math.min(w - 1, Math.floor((x + half - v.X0) / v.cx - 0.5)); q <= e; q++) if (sure[q] > high) high = sure[q]; } return high; };
    let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? plan.clear] : [p.x, p.y, plan.clear], any = false;
    p.path.forEach((m, no) => {
      // (down a ramp counts as at its lower end)
      const way = wayOf(at, m), z = Math.min(at[2], way.b[2]), flat = m.g && way.flat > 0 && (beside || Math.abs(way.b[2] - at[2]) < 1e-9), n = Math.max(1, Math.ceil(way.long / (0.7 * cell)));
      at = way.b;
      if (!flat) return;
      let high = min[2];
      for (let i = 0; i <= n; i++) { high = Math.max(high, highest(...way.at(i / n))); if (high > z + 1e-6) return; }
      spend(n * 40);
      mark[no] = 1; any = true; lows.set(no, high);
    });
    return any ? without(p.path, mark, p, plan.clear, max[2], lows) : null;
  }

  /** how deep a path cuts at a level; Infinity: nowhere */
  function lowest(p) { let low = Infinity, z = plan.clear; for (const q of p.path) { const from = z; z = q.z ?? z; if (q.g && z === from && (q.x !== undefined || q.y !== undefined)) low = Math.min(low, z); } return low; }

  /** a window that is only the end of what a drill has left from the other side, where a wider bore comes after it: the bore takes that. Only over a hole that is there, and a bore that begins over it */
  function highIn(p, r) { let high = -Infinity; for (let j = Math.max(0, Math.floor((p.y - r - v.Y0) / v.cy)); j <= Math.min(h - 1, (p.y + r - v.Y0) / v.cy); j++) for (let i = Math.max(0, Math.floor((p.x - r - v.X0) / v.cx)); i <= Math.min(w - 1, (p.x + r - v.X0) / v.cx); i++) if (Math.hypot(v.X0 + (i + 0.5) * v.cx - p.x, v.Y0 + (j + 0.5) * v.cy - p.y) < r && map[j * w + i] > high) high = map[j * w + i]; return high; }
  function inBore(c) {
    if (!was || c.kind !== 'pocket' || !c.of || !c.of.box || c.at.some((p) => !p.path)) return false;
    const { x0, y0, x1, y1 } = c.of.box, x = (x0 + x1) / 2, y = (y0 + y1) / 2, own = (q) => q === c || (q.kind === 'walls' && q.of === c.of), later = cuts.slice(cuts.indexOf(c) + 1);
    const bores = later.filter((q) => q.kind === 'bore' && !q.error && q.at.some((p) => Math.hypot(p.x - x, p.y - y) < 2e-3 && q.d > Math.max(x1 - x0, y1 - y0) + 0.01 && p.from >= highIn(p, q.d / 2)));
    if (!bores.length || cuts.some((q) => own(q) && (q.error || q.at.some((p) => !p.path)))) return false;
    const without1 = map.slice(), withIt = map.slice();
    stampCuts(without1, v, bores, max[2]); stampCuts(withIt, v, [...cuts.filter(own), ...bores], max[2]);
    // (what the drill's hole is, is known here as finely as the piece's own map: a ring thinner than that is what the drill made)
    const rim = 1.6 * Math.max(was.span[0] / was.w, was.span[1] / was.h) + Math.max(v.cx, v.cy), r = Math.min(x1 - x0, y1 - y0) / 2;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = j * w + i; if (without1[q] - Math.max(withIt[q], hollow ? hollow[q] : withIt[q]) > 0.002 && Math.hypot(v.X0 + (i + 0.5) * v.cx - x, v.Y0 + (j + 0.5) * v.cy - y) < r - rim) return false; }
    return !!c.of.round || Math.abs(c.of.area - Math.PI * r * r) < 0.05 * c.of.area;
  }

  /**
   * Is a cut that only clears a cut for nothing: a slot that an earlier holding has cut right through, what stands over curved faces when nothing does? What is seen of it on such a map is
   * at most the rim along its walls, about as wide as the squares of the earlier piece's, and the cut along the walls, which comes after it, takes that. Not what lies on its floor.
   * After another holding also what clears an open pocket with no such cut after it, and what a bigger cutter should have left round the part: but only where nothing at all is seen of it
   */
  function nothingLeft(c) {
    const walls = c.kind === 'pocket' && c.of && cuts.find((q) => q.kind === 'walls' && q.of === c.of && !q.error);
    const bare = !!was && !walls && ((c.kind === 'pocket' && !!c.of && !!c.of.open) || (c.kind === 'trim' && cuts.some((q) => q.kind === 'edge' && !q.error)));
    if (!(walls || c.kind === 'bulk' || bare) || c.at.some((p) => !p.path)) return false;
    const look = map.slice(), far = Math.ceil((was ? 1.6 * Math.max(was.span[0] / was.w, was.span[1] / was.h) : 0) / Math.min(v.cx, v.cy)) + 2;
    stampCuts(look, v, [c], max[2]);
    const gone = (q) => map[q] - (bare && hollow ? Math.max(look[q], hollow[q]) : look[q]) > 0.002;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = j * w + i; if (gone(q) && (c.kind === 'bulk' || bare || (i >= far && j >= far && i < w - far && j < h - far && gone(q - far) && gone(q + far) && gone(q - far * w) && gone(q + far * w)))) return false; }
    return true;
  }

  /** along a path, the metal it takes off the map: {path: the same with its feeds held back, null: nothing to hold back, layers: [{from, to: moves, z, down: how deep}]} */
  function walk(map, c, p, path) {
    const D = c.tool.diameter, R = D / 2, prof = c.tool.profile || {}, teeth = prof.flutes || 2, ball = c.use === 'ball' || prof.shape === 'ball', round = !ball && prof.shape === 'bull' ? prof.corner_radius || 0 : 0;
    const shares = c.light ? c.light.shares : SHARES, wavy = c.use === 'rougher', deep1 = o.mat.deep * D * (wavy ? 1.5 : 1), usual = speedsOf(o.mat, 'mill', D, c.tool, o.limit, o.spindle, Math.max(0, max[2] - (p.z ?? min[2]))), stands = deep1 * D * SHARES.slot * (usual.tooth || o.mat.tooth * D) * (wavy ? 1.25 : 1), power = powerAt(o.spindle, c.rpm) * o.mat.power;
    const most = ball ? MOST : mostOf(max[2] - (p.z ?? min[2]), D);
    const pace = Math.max(0.05 * D, 0.7 * Math.min(v.cx, v.cy)), bin = 0.15 * D;
    let peak = 0;                                       // the most it takes, in what a slot of the usual depth takes
    const out = [], runs = [], cutsAt = [];             // cutsAt: each move at feed with its marks, to be written once all are known
    let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? null] : [p.x, p.y, null], held = false, run = null, tail = [], rapid = 0;           // tail: what the last bins took, over the ends of moves
    const take = (x, y, z) => {
      let [V, W] = [0, 0];
      const j0 = Math.max(0, Math.ceil((y - R - v.Y0) / v.cy - 0.5)), j1 = Math.min(h - 1, Math.floor((y + R - v.Y0) / v.cy - 0.5));
      for (let j = j0; j <= j1; j++) {
        const dy = v.Y0 + (j + 0.5) * v.cy - y, half = Math.sqrt(Math.max(0, R * R - dy * dy)), i0 = Math.max(0, Math.ceil((x - half - v.X0) / v.cx - 0.5)), i1 = Math.min(w - 1, Math.floor((x + half - v.X0) / v.cx - 0.5));
        for (let q = j * w + i0, e = j * w + i1, dx = v.X0 + (i0 + 0.5) * v.cx - x; q <= e; q++, dx += v.cx) {
          if (!(map[q] > z)) continue;
          let low = z;
          if (ball) low = z + R - Math.sqrt(Math.max(0, R * R - dx * dx - dy * dy)); else if (round) { const s = Math.max(0, Math.sqrt(dx * dx + dy * dy) - R + round); low = z + round - Math.sqrt(Math.max(0, round * round - s * s)); }
          if (low < min[2]) low = min[2];
          const d = map[q] - (hollow && hollow[q] > low ? hollow[q] : low);
          if (map[q] > low) map[q] = low;
          if (d > 0) { V += d; W += d * d; }
        }
      }
      spend(j1 > j0 ? 2 * (R / v.cx) ** 2 + 10 : 5);
      return [V * v.cx * v.cy, W * v.cx * v.cy];
    };
    path.forEach((m, no) => {
      const from = at.slice(), z = from[2] ?? plan.clear, way = wayOf([from[0], from[1], z], m);
      at = way.b;
      const steep = way.b[2] < z && z - way.b[2] > 0.6 * way.flat, level = Math.abs(way.b[2] - z) < 1e-9 && way.flat > 0;
      if (!m.g) { if (way.b[2] < max[2] || z < max[2]) { const n = Math.max(1, Math.ceil(way.long / pace)); for (let i = 1; i <= n; i++) rapid += take(...way.at(i / n))[0]; } cutsAt.push({ m }); run = null; tail = []; return; }
      if (way.long < 1e-9) { cutsAt.push({ m }); return; }
      if (level) { if (!run || run.z !== z) { run = { from: no, to: no, z, x: from[0], y: from[1], long: 0, down: 0 }; runs.push(run); } run.to = no; } else run = null;
      const n = Math.max(1, Math.ceil(way.long / pace)), F = c.feed * (shares[m.f] || 1) * (m.s || 1), bite = F / (c.rpm * teeth), marks = new Array(n).fill(1);
      for (let i = 1; i <= n; i++) {
        const [V, W] = take(...way.at(i / n)), ds = way.long / n;
        tail.push(steep ? [0, 0, ds, marks, i - 1, F, bite] : [V, W, ds, marks, i - 1, F, bite]);          // (straight down it cuts with its end, and that is no matter here)
        let [sum, sq, s] = [0, 0, 0];
        for (const q of tail) { sum += q[0]; sq += q[1]; s += q[2]; }
        while (tail.length > 1 && s - tail[0][2] > bin) { const q = tail.shift(); sum -= q[0]; sq -= q[1]; s -= q[2]; }
        const A = sum / Math.max(s, 0.6 * bin), deep = sum > 0 ? sq / sum : 0;
        if (level && run && A > 0.8 * D * deep && deep > SLOT * deep1) { run.long += ds; run.down = Math.max(run.down, deep); }
        // (held against all of the way over which it took that, and at the feed of each bit of it: the end of the move before this one is slowed down too)
        if (!steep) for (const q of tail) { const load = Math.max(A * q[6] / stands / most, A * q[5] / power); peak = Math.max(peak, Math.min(1, load) * most); if (load > 1) q[3][q[4]] = Math.min(q[3][q[4]], Math.max(D < 0.0625 ? THIN : LEAST, load > 9 ? 1 / load : Math.floor(20 / load) / 20)); }
      }
      cutsAt.push({ m, way, level, n, marks });
    });
    for (const { m, way, level, n, marks } of cutsAt) {
      // slower from a little before to a little after, so that it has slowed down when the metal comes
      if (!marks || marks.every((s) => s === 1)) { out.push(m); continue; }
      const slow = marks.map((_v, i) => Math.min(marks[Math.max(0, i - 1)], marks[i], marks[Math.min(n - 1, i + 1)]));
      held = true;
      for (let i = 0; i < n;) {
        let e = i + 1;
        while (e < n && (slow[e] === slow[i] || (e - i) * way.long / n < 0.5 * bin)) { slow[i] = Math.min(slow[i], slow[e]); e += 1; }
        const [x, y, z2] = way.at(e / n), s = (m.s || 1) * slow[i];
        out.push(e === n && !i ? { ...m, s } : { ...m, x: e === n && m.x === undefined ? undefined : x, y: e === n && m.y === undefined ? undefined : y, ...(level ? {} : { z: e === n ? way.b[2] : z2 }), s });
        for (const k of ['x', 'y']) if (out[out.length - 1][k] === undefined) delete out[out.length - 1][k];
        i = e;
      }
    }
    p.most = peak;
    return { path: held ? out : null, rapid, layers: runs.filter((r) => r.long > 0.3 * D).map((r) => ({ ...r, n: Math.ceil(r.down / (1.2 * deep1) - 1e-6) })) };
  }
}

const SAME = 5e-4;                // two ways no further apart than this are one
/** A path without what it goes along twice at one depth; null: there is no such thing in it. (Where the way back is left out it goes over the top to where that ended) */
export function onceOnly(path, p, clear, top) {
  const H = 0.06, been = new Map(), key = (x, y) => `${Math.round(x / H)} ${Math.round(y / H)}`, again = new Uint8Array(path.length);
  let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? clear] : [p.x, p.y, clear], any = 0;
  const near = (x, y, z) => {
    const [i, j] = [Math.round(x / H), Math.round(y / H)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [x0, y0, x1, y1, z0] of been.get(`${i + a} ${j + b}`) || []) {
      if (Math.abs(z0 - z) > 1e-6) continue;
      const [u, v] = [x1 - x0, y1 - y0], l = u * u + v * v, t = l ? Math.max(0, Math.min(1, ((x - x0) * u + (y - y0) * v) / l)) : 0;
      if (Math.hypot(x - x0 - t * u, y - y0 - t * v) <= SAME) return true;
    }
    return false;
  };
  path.forEach((m, no) => {
    const way = wayOf(at, m), z = at[2];
    if (m.g && way.flat > 1e-6 && Math.abs(way.b[2] - z) < 1e-9) {
      const r = m.g > 1 ? Math.hypot(at[0] - m.cx, at[1] - m.cy) : 0, n = Math.max(2, Math.ceil(way.flat / Math.min(H / 2, r ? Math.sqrt(8 * r * 5e-5) : H / 2)));
      const pts = Array.from({ length: n + 1 }, (_v, i) => way.at(i / n));
      if (pts.every((q) => near(q[0], q[1], z))) { again[no] = 1; any += way.flat; }
      spend(20 * n);
      for (const e of pts.slice(1).map((q, i) => [pts[i][0], pts[i][1], q[0], q[1], z])) { const k = key((e[0] + e[2]) / 2, (e[1] + e[3]) / 2); if (!been.has(k)) been.set(k, []); been.get(k).push(e); }
    }
    at = way.b;
  });
  return any < 0.3 ? null : without(path, again, p, clear, top);
}

/** a path without the moves that are marked, over the top to where they ended; those that are too short to be worth it stay. lows: how high the metal stands under the cutter where such a move ends */
function without(path, again, p, clear, top, lows = null) {
  const out = [], ends = [];
  let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? clear] : [p.x, p.y, clear];
  for (const m of path) { at = wayOf(at, m).b; ends.push(at); }
  for (let i = 0; i < path.length; i++) {
    if (!again[i]) { out.push(path[i]); continue; }
    let e = i, long = 0;
    while (e < path.length && again[e]) { long += wayOf(e ? ends[e - 1] : [p.x, p.y, clear], path[e]).flat; e += 1; }
    if (long < 0.3) { out.push(...path.slice(i, e)); i = e - 1; continue; }
    const [x, y, z] = ends[e - 1], next = path[e];
    out.push({ g: 0, z: clear });
    if (e < path.length) { out.push({ g: 0, x, y }); if (next.g || !(next.z > z)) out.push({ g: 0, z: Math.min(clear, (lows && lows.get(e - 1) !== undefined ? Math.max(z, lows.get(e - 1)) : top) + 0.02) }, { g: 1, z, f: 'cut' }); }
    i = e - 1;
  }
  // (nor down and up again where all that was cut there is gone)
  for (let i = 0; i < out.length; i++) {
    if (!(out[i].g === 0 && out[i].z === clear && out[i].x === undefined && out[i].y === undefined)) continue;
    let e = i;
    while (e > 0 && out[e - 1].x === undefined && out[e - 1].y === undefined && out[e - 1].z !== undefined && out[e - 1].z < clear) e -= 1;
    out.splice(e, i - e);
    i = e;
  }
  return out;
}

/** the same path, with each of these stretches cut from the top down first */
function layered(path, layers, p, clear) {
  const out = [];
  let [x, y, z] = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? clear] : [p.x, p.y, clear];
  // (where it comes down onto the stretch: before that)
  const befores = new Map();
  for (const l of layers) { let i = l.from; while (i > 0 && path[i - 1].x === undefined && path[i - 1].y === undefined && path[i - 1].z !== undefined) i -= 1; befores.set(i, l); }
  path.forEach((m, i) => {
    const l = befores.get(i);
    if (l) {
      const top = l.z + l.down, high = z;
      let last = top + 0.02;
      for (let k = 1; k < l.n; k++) {
        const down = top - l.down * k / l.n;
        out.push({ g: 0, z: clear }, ...(k > 1 ? [{ g: 0, x: l.x, y: l.y }] : []), { g: 0, z: Math.min(clear, last) }, { g: 1, z: down, f: 'down' }, ...path.slice(l.from, l.to + 1).map((q) => { const { z: _z, ...same } = q; return same; }));
        last = down + 0.02;
      }
      if (l.n > 1) out.push({ g: 0, z: clear }, { g: 0, x: l.x, y: l.y }, { g: 0, z: high });
    }
    out.push(m);
    [x, y, z] = [m.x ?? x, m.y ?? y, m.z ?? z];
  });
  return out;
}
