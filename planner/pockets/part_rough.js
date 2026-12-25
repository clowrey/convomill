// part_rough.js - which end mills clear a place, and in what order: a big one takes the most of it, smaller ones only what it
// could not get at, the walls' own cutter comes last. It is told by the time it all takes, tool changes counted in: first
// about, from the areas on a coarse map of the place, then the likeliest few are really worked out (part_cam.js gives their paths).
// Lengths are inches. No page and no GPU here.
import { distances } from '../surfaces/part_surface.js';

const SIDE = 130;                             // squares of the map along its longer side, at least

/** a place as a map: {nx, ny, cell, open: how far each square is from what stands, metal: 1 where there is some to take, area, round: how
 *  long its edge is}; free(x, y): nothing stands there, metal(x, y): and there is metal to go; rim: how far round it a cutter's middle may be */
export function spaceOf(at, free, metal, rim = 0) {
  const box = { x0: at.x0 - rim, y0: at.y0 - rim, x1: at.x1 + rim, y1: at.y1 + rim }, w = box.x1 - box.x0, h = box.y1 - box.y0;
  const cell = Math.max(w / 300, h / 300, Math.max(w, h) - 2 * rim > 0 ? (Math.max(w, h) - 2 * rim) / SIDE : 1), nx = Math.max(1, Math.ceil(w / cell)) + 2, ny = Math.max(1, Math.ceil(h / cell)) + 2;
  const on = new Uint8Array(nx * ny), take = new Uint8Array(nx * ny);
  let [area, edge] = [0, 0];
  for (let j = 0, c = 0; j < ny; j++) for (let i = 0; i < nx; i++, c++) { const x = box.x0 + (i - 0.5) * cell, y = box.y0 + (j - 0.5) * cell; if (!free(x, y)) on[c] = 1; else if (metal(x, y)) { take[c] = 1; area += 1; } }
  for (let c = 0; c < on.length; c++) if (take[c] && (on[c - 1] || on[c + 1] || on[c - nx] || on[c + nx])) edge += 1;
  return { nx, ny, cell, open: distances(on, nx, ny, cell), metal: take, area: area * cell * cell, round: 1.1 * edge * cell, known: new Map() };
}
/** [the area of metal a cutter of diameter D can't get at, what stays on the walls apart, the area its middle goes over].
 *  (As numbers in a typed list, not as {left, middle}: those came out as another cutter's now and then. Node 24.22 can put one and the same box under the numbers of
 *  such objects from several calls, when their loop is compiled while it runs: a matter of time, so the same part was planned another way on a busy computer) */
export function reachOf(s, D, fin = Math.min(0.01, 0.05 * D)) {
  const key = `${D} ${fin}`;
  if (!s.known.has(key)) {
    const R = D / 2, fits = new Uint8Array(s.open.length), one = s.cell * s.cell;
    let [stays, goes] = [0, 0];
    // (a cutter smaller than the squares gets everywhere, as far as this map can tell)
    const all = R < 1.2 * s.cell;
    if (!all) {
      for (let c = 0; c < fits.length; c++) if (s.open[c] >= R + fin - 0.5 * s.cell) { fits[c] = 1; if (s.metal[c]) goes += 1; }
      const near = distances(fits, s.nx, s.ny, s.cell);
      for (let c = 0; c < near.length; c++) if (s.metal[c] && near[c] > R + fin + 0.7 * s.cell) stays += 1;
    }
    s.known.set(key, Float64Array.of(stays * one, all ? s.area : goes * one));
  }
  return s.known.get(key);
}

/** one tool of each size: a used one before others, carbide before steel */
export function sizesOf(tools, better) {
  const by = new Map();
  for (const t of tools) { const k = Math.round(t.diameter * 1e4), was = by.get(k); if (!was || better(t) > better(was)) by.set(k, t); }
  return [...by.values()].sort((a, b) => b.diameter - a.diameter);
}

/**
 * The way that is done first: {tool, cut: quick roughing's (lightCut() in part_adaptive.js) or null, path, mids: [{tool, path}], minutes} or {error}
 * q: {space, down: how deep, slope: of a ramp, open: it comes in from the side, tools: for the clearing, sure: one of them that is tried in any
 *     case, last: the walls' cutter or null, mids: tools that may come between those two, between: how many of them at most, must: [the first, the second] that were picked by hand, or null,
 *     step, deep: shares of a diameter, feed(t): of clearing in rings, light(t): how it would be roughed quickly or null, change(t): minutes,
 *     rings(t), lightly(t, cut), rest(t, big, first): {path, minutes, cut: when it is quick} or {error}; rest: what big, the one before it, left, first: the clearing one,
 *     after(t, first): minutes of the walls when t was the one before them, margin(t): by how much quick roughing has to be quicker,
 *     layer(t), wide(t): how deep at a time and how far from way to way, for tools that have their own (those with inserts), apart(t): it is one of them;
 *     both: what follows is always worked out without any cutter between, too (the walls' cutter may not have to go along all of them),
 *     far(t): it has to be fetched (its cost is in change()), or null: such a one is not looked at when that alone takes longer than a tool at hand does all of it,
 *     lane(t): {long, area} of a slot round it first, many: how many of each kind are really worked out, once: and what follows only as it is estimated}
 */
export function bestWay(q) {
  const s = q.space, about = [], chains = new Map(), tails = new Map();
  /** the cutters between this one and the walls': about the quickest */
  const chainOf = (t) => {
    if (!chains.has(t)) chains.set(t, q.last ? quickest(q, t) : { mids: [], minutes: 0 });
    return chains.get(t);
  };
  /** what follows a clearing with t, really worked out: {mids, minutes} */
  const tailOf = (t) => {
    if (tails.has(t)) return tails.get(t);
    if (!q.last) { tails.set(t, { mids: [], minutes: 0 }); return tails.get(t); }
    const run = (list) => {
      let [big, minutes] = [t, 0];
      const mids = [];
      for (const m of list) { const r = q.rest(m, big, t); if (!r.path) { if (!q.must) return null; mids.push({ tool: m, error: r.error }); continue; } if (!r.path.some((k) => k.x !== undefined)) { if (q.must) mids.push({ tool: m, error: 'there is nothing left for it' }); continue; } mids.push({ tool: m, path: r.path, cut: r.cut || null }); minutes += r.minutes + q.change(m); big = m; }
      return { mids, minutes: minutes + q.after(big, t) };
    };
    const { mids, straight, minutes } = chainOf(t);
    let best = mids.length ? run(mids) : null;
    if (!best || (!q.must && !q.once && (q.both || straight < 1.8 * minutes))) { const r = run([]); if (!best || r.minutes < best.minutes + 0.02) best = r; }
    tails.set(t, best);
    return best;
  };
  let least = Infinity;
  for (const t of q.far ? [...q.tools.filter((t) => !q.far(t)), ...q.tools.filter((t) => q.far(t))] : q.tools) {
    if (q.far && q.far(t) && t !== q.sure && q.change(t) >= least) continue;
    const [left, middle] = reachOf(s, t.diameter), D = t.diameter, F = q.feed(t);
    const lane = q.lane ? q.lane(t) : { long: 0, area: 0 };
    if (!(middle > 0) && !q.open && q.tools.length > 1) continue;
    const n = Math.max(1, Math.ceil(q.down / (q.layer ? q.layer(t) : q.deep * D) - 1e-6)), more = chainOf(t).minutes + q.change(t);
    about.push({ t, cut: null, minutes: 1.1 * n * (middle / (q.wide ? q.wide(t) : q.step * D) + s.round + lane.long) / F + (q.open ? 0.1 * n : q.down / q.slope / (0.5 * F)) + more });
    const cut = q.light && q.light(t);
    if (cut) about.push({ t, cut, minutes: q.margin(t) * (1.15 * (s.area - left + lane.area) * q.down / (cut.bite * cut.layer * cut.feed) + (s.round + lane.long / 2) * q.down / cut.layer / 60 + (q.open ? 0 : q.down / q.slope / (cut.shares.ramp * cut.feed))) + more });
    least = Math.min(least, ...about.slice(-2).map((a) => a.minutes));
  }
  // (these are only estimates: the usual one is tried in any case)
  about.sort((a, b) => (b.t === q.sure) - (a.t === q.sure) || a.minutes - b.minutes);
  let best = null, error = '';
  const tried = { rings: 0, light: 0, apart: 0 };
  for (const a of about) {
    const kind = a.cut ? 'light' : q.apart && q.apart(a.t) ? 'apart' : 'rings';           // (they take no turn away from the others)
    if (a.t !== q.sure && (tried[kind] >= q.many || (best && 0.7 * a.minutes > best.minutes))) continue;
    if (a.t !== q.sure) tried[kind] += 1;
    const r = a.cut ? q.lightly(a.t, a.cut) : q.rings(a.t);
    if (!r.path) { if (!a.cut) error ||= r.error; continue; }           // (why the usual way can't be is what somebody can do something about)
    const first = (a.cut ? q.margin(a.t) : 1) * r.minutes + q.change(a.t);
    if (best && first >= best.minutes) continue;
    const tail = tailOf(a.t), minutes = first + tail.minutes;
    if (!best || minutes < best.minutes - 0.02) best = { tool: a.t, cut: a.cut, path: r.path, mids: tail.mids, minutes };
  }
  return best || { error: error || 'the cutter does not fit in it' };
}

/** none, one or two cutters between t and the walls', whichever is about the quickest: {mids, minutes, straight: minutes without any} */
function quickest(q, t) {
  const straight = cornerMinutes(q, t, q.last);
  if (q.must) {
    // the second alone keeps its place: some other one goes before it
    const [a, b] = q.must, before = a || (b && q.mids.filter((m) => m.diameter > b.diameter + 1e-6 && m.diameter < t.diameter - 1e-6).sort((c, d) => Math.abs(c.diameter / b.diameter - t.diameter / c.diameter) - Math.abs(d.diameter / b.diameter - t.diameter / d.diameter))[0]);
    return { mids: [before, b].filter((m) => m && m.diameter < t.diameter - 1e-6), minutes: straight, straight };
  }
  let best = { mids: [], minutes: straight, straight };
  const list = (q.mids || []).filter((m) => m.diameter < 0.8 * t.diameter && m.diameter > 1.3 * q.last.diameter && !(q.far && q.change(m) >= straight));
  if (straight < 0.5 || !q.between) return best;
  const one = (m, big) => cornerMinutes(q, big, m) + q.change(m), look = (mids, minutes) => { if (minutes < 0.9 * best.minutes) best = { mids, minutes, straight }; };
  for (const a of list) {
    const way = one(a, t);
    if (way >= best.minutes) continue;
    look([a], way + cornerMinutes(q, a, q.last));
    if (q.between > 1) for (const b of list) if (b.diameter < 0.77 * a.diameter) look([a, b], way + one(b, a) + cornerMinutes(q, b, q.last));
  }
  return best;
}

/** about how long a cutter works in what a bigger one before it leaves: in each of these places, layer by layer, some ways beside each
 *  other, each begun anew (cornersPath in part_pockets.js) */
function cornerMinutes(q, big, t) {
  const s = q.space, D = t.diameter, B = big.diameter;
  if (D > B - 1e-6) return 0;
  const left = Math.max(0, reachOf(s, B)[0] - reachOf(s, D)[0]);
  if (!left) return 0;
  const n = Math.max(1, Math.ceil(q.down / (q.deep * D) - 1e-6)), F = q.feed(t), step = q.step * D, runs = Math.min(left / (0.054 * B * B), 60) * (Math.ceil((B - D) / 2 / step) + 1);
  return (q.light ? 0.35 : 0.6) * n * ((left / step + 2 * Math.min(0.04, D) * runs) / F + runs * (Math.min(0.045, D / 2) / (0.4 * F) + 0.01));
}
