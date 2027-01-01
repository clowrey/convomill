// part_vee.js - straight V grooves: two slopes that look at each other and meet at the bottom in a line, in a narrow flat, or over a
// slot (a V block). First they are found on the finished part, then cut from above with a pointed cutter that has their angle: down the
// middle in steps, the last one light. Where its edges are shorter than the groove is deep, or it is done sooner, an end mill takes
// most of it out in stairs before, and the pointed cutter goes along both sides. Without such a cutter a ball end mill makes the slopes,
// as any curved face. Lengths are inches in the setup's program coordinates. No page and no GPU here (tested with node --test).
//
// A groove lies along s, from left to right (or front to back), t runs across it to the left. Every way is held against the finished part before it is given away.
import { heightsAt } from '../holes/part_holes.js';
import { viewOf, follow, pen } from '../pockets/part_pockets.js';
import { clearance } from '../edges/part_chamfer.js';
import { outOf } from '../outside/part_outline.js';
import { most, least } from '../pockets/part_offset.js';

const SAME = 1.5e-3, NEAR = 2e-4;
const LOW = 0.008;                  // none is less deep
const OUT = 0.02;                   // so far its middle goes on past an open end
const LEAVE = 0.008;                // what the end mill leaves on the slopes
const LIGHT = 0.006;                // what the last cut takes, down
const RIDGE = 0.0015;               // how high the ridges are that a pointed cutter leaves on a flat bottom
const ASIDE = 0.02;                 // so much higher the block may stand where it runs out of the part
const NARROW = 0.12;                // a bottom so wide is a pocket's floor, cut with an end mill
const TOL = 0.004;                  // as part_check.js has it: what stands higher over the part is not cut
const tanOf = (a) => Math.tan(a * Math.PI / 180), deg = (k) => Math.atan(k) * 180 / Math.PI;

// ------------------------------------------------------------------ finding them
const found = new WeakMap();
/** The V grooves of a setup: [{dx, dy: along it, st(x, y), xy(s, t), c: its middle, flat: how wide its bottom is, kind: 'sharp' | 'flat' | 'slot' (it is open further down), lo: where its
 *  slopes end below, floor: the bottom under that, hi, k: how far out a slope goes for each inch up (even: both the same), wide: at its top, deg: both sides together, from, to: all of its slopes, faces}] */
export function veesOf(res, setup) {
  if (!found.has(res)) found.set(res, new Map());
  const mine = found.get(res), key = JSON.stringify([setup.face, setup.origin]);
  if (!mine.has(key)) mine.set(key, look(res, setup));
  return mine.get(key);
}
function look(res, setup) {
  const v = viewOf(res, setup), { tri } = v, halves = new Map();
  const high = (x, y) => Math.max(-Infinity, ...heightsAt(tri, x, y));
  for (const f of v.faces) {
    if (f.type !== 'PLANE' || f.hi - f.lo < LOW || v.isUp.get(f.index)) continue;
    let [best, n, p] = [1e-9, null, null];
    for (let i = f.t0 * 9; i < (f.t0 + f.t) * 9; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = tri.subarray(i, i + 9), m = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)], l = Math.hypot(...m);
      if (l > best) { best = l; n = m.map((q) => q / l); p = [0.3371 * ax + 0.3292 * bx + 0.3337 * cx, 0.3371 * ay + 0.3292 * by + 0.3337 * cy, 0.3371 * az + 0.3292 * bz + 0.3337 * cz]; }
    }
    // from 15 to 150 degrees between its sides, and seen from above
    if (!n || n[2] < 0.13 || n[2] > 0.966 || high(p[0], p[1]) > p[2] + NEAR) continue;
    const h = Math.hypot(n[0], n[1]);
    let [dx, dy] = [-n[1] / h, n[0] / h];
    if (Math.abs(dx) < 1e-9) dx = 0;
    if (Math.abs(dy) < 1e-9) dy = 0;
    if (dx < 0 || (!dx && dy < 0)) [dx, dy] = [-dx, -dy];
    const along = (q) => q[0] * dx + q[1] * dy, across = (q) => q[1] * dx - q[0] * dy, foot = f.pts.filter((q) => q[2] < f.lo + NEAR), ends = foot.map(along), all = f.pts.map(along);
    const [s0, s1, t] = [least(ends), most(ends), foot.reduce((m, q) => m + across(q), 0) / foot.length];
    if (s1 - s0 < 0.02 || foot.some((q) => Math.abs(across(q) - t) > 1e-3)) continue;                   // (it ends below in a point, or in a slanting line)
    // the slope looks away from the way up: that is to the left (1) or to the right
    const side = -(n[1] * dx - n[0] * dy) > 0 ? 1 : -1, id = [dx, dy].map((q) => Math.round(q * 1e4)).join() + side, k = n[2] / h, list = halves.get(id) || halves.set(id, []).get(id);
    // (cut in two by what crosses it)
    const same = list.find((q) => Math.abs(q.t - t) < SAME && Math.abs(q.lo - f.lo) < SAME && Math.abs(q.k - k) < 1e-3);
    if (same) { same.faces.push(f.index); same.runs.push([s0, s1]); same.hi = Math.max(same.hi, f.hi); same.from = Math.min(same.from, least(all)); same.to = Math.max(same.to, most(all)); } else list.push({ dx, dy, side, id, k, t, lo: f.lo, hi: f.hi, faces: [f.index], runs: [[s0, s1]], from: least(all), to: most(all) });
  }
  const out = [], used = new Set(), long = (runs) => runs.reduce((n, [a, b]) => n + b - a, 0), both = (p, q) => p.runs.reduce((n, [a, b]) => n + q.runs.reduce((m, [c, d]) => m + Math.max(0, Math.min(b, d) - Math.max(a, c)), 0), 0);
  for (const l of [...halves.values()].flat().filter((q) => q.side > 0)) {
    const right = (halves.get(l.id.replace(/1$/, '-1')) || []).filter((q) => !used.has(q) && q.t < l.t + SAME && Math.abs(q.lo - l.lo) < SAME && both(l, q) > 0.5 * Math.min(long(l.runs), long(q.runs))).sort((a, b) => b.t - a.t);
    const [r] = right;
    if (!r) continue;
    const { dx, dy, lo } = l, flat = Math.max(0, l.t - r.t), c = (l.t + r.t) / 2, xy = (s, t) => [s * dx - t * dy, s * dy + t * dx], st = (x, y) => [x * dx + y * dy, y * dx - x * dy];
    let kind = 'sharp', floor = lo;
    if (flat > SAME) {
      // what is between their feet, at some places along it: nothing may stand there
      const spots = l.runs.flatMap(([a, b]) => r.runs.map(([p, q]) => [Math.max(a, p), Math.min(b, q)])).filter(([a, b]) => b - a > 1e-3).flatMap(([a, b]) => [0.13, 0.31, 0.52, 0.71, 0.89].flatMap((u) => [0.06, 0.29, 0.51, 0.73, 0.94].map((w) => high(...xy(a + (b - a) * u, r.t + flat * w)))));
      if (spots.some((z) => z > lo + SAME)) continue;
      const down = spots.filter((z) => z < lo - SAME);
      if (down.length > 0.6 * spots.length) [kind, floor] = ['slot', Math.max(...down)]; else kind = 'flat';
    }
    const [wl, wr] = [l, r].map((q) => (q.hi - q.lo) * q.k);
    // two chamfers over a slot or a pocket are chamfers: it is a V when that is hardly more than a place for the point
    if (kind === 'slot' && !(Math.min(wl, wr) > flat && Math.min(wl, wr) >= 0.1)) continue;
    used.add(r);
    out.push({ dx, dy, xy, st, c, flat: kind === 'sharp' ? 0 : flat, kind, lo, floor, hi: Math.max(l.hi, r.hi), k: (l.k + r.k) / 2, ks: [l.k, r.k], even: Math.abs(l.k - r.k) * (Math.max(l.hi, r.hi) - lo) < SAME, wide: flat + wl + wr, deg: deg(l.k) + deg(r.k), from: Math.min(l.from, r.from), to: Math.max(l.to, r.to), faces: [...l.faces, ...r.faces], spots: spotsOf(Math.min(l.from, r.from), Math.max(l.to, r.to), Math.max(l.hi, r.hi), (s) => xy(s, c)) });
  }
  return out;
  /** places all along its middle, but where the part stands in its way */
  function spotsOf(a, b, hi, at) {
    const n = Math.max(8, Math.min(200, Math.ceil((b - a) / 0.05)));
    return Array.from({ length: n }, (_v, i) => at(a + (b - a) * (i + 0.47) / n)).filter(([x, y]) => high(x, y) <= hi + SAME);
  }
}
/** Is a groove free from above, as open(x, y, z) says of a place? (One place alone may be at the edge of two.) */
export const openAbove = (g, open, z = g.hi) => { const no = g.spots.map((p) => !open(...p, z)); return !no.some((q, i) => q && (no.length < 2 || no[i + 1])); };

// ------------------------------------------------------------------ the cutters
/** a pointed cutter that goes along a groove: a chamfer mill, an engraving cutter or a spot drill; no countersink and no center drill, which have no point that cuts sideways. {R, e: half of its tip, k, H: how high its cone is} or null */
export function pointOf(t) {
  const p = t.profile || {}, R = t.diameter / 2, e = (p.tip_dia || 0) / 2;
  if (!['chamfer', 'engrave', 'spot'].includes(t.use) || p.shape !== 'chamfer' || !(p.tip_angle > 10 && p.tip_angle < 160) || /counter\s*-?\s*sink|cent(?:er|re)\s*-?\s*drill/i.test(t.comment || '')) return null;
  const k = tanOf(p.tip_angle / 2);
  return R - e > 0.01 ? { R, e, k, H: (R - e) / k } : null;
}
const FIRST = { chamfer: 0, engrave: 0.4, spot: 0.6 };           // of cutters that are about as quick, in minutes: which kind rather

/** in how many steps, and how deep each: every one takes about the same metal, none is deeper than layer; the last is light */
function stepsDown(deep, k, layer, area) {
  const all = deep - LIGHT;
  if (all < LIGHT) return [0];
  const n = Math.max(1, Math.ceil((all / layer) ** 2 - 1e-6), Math.ceil(k * all * all / area - 1e-6));
  return [...Array.from({ length: n }, (_v, i) => deep - all * Math.sqrt((i + 1) / n)), 0];
}

// ------------------------------------------------------------------ their ways
/** looks at the finished part for one cutter {d, tip, slope} in one groove: (z) -> (x, y) -> may its end stand there at z */
const looks = new WeakMap(), rounds = new WeakMap();
function roomFor(v, tool, g) {
  if (!looks.has(v)) looks.set(v, new Map());
  const mine = looks.get(v), R = tool.d / 2, near = placesNear(v, g), wide = (z) => (h) => (h - z > SAME ? Math.min(R - 1e-3, tool.tip / 2 + (h - z - SAME) * tool.slope - SAME) : 0);
  return (z) => { const key = `${tool.d} ${tool.tip} ${tool.slope} ${z.toFixed(5)}`; if (!mine.has(key)) { if (mine.size > 300) mine.clear(); mine.set(key, clearance(v, z, tool)); } const flat = mine.get(key), w = wide(z); return (x, y) => flat(x, y) && !near(x, y, R, w); };
}
/** clearance() has the part's outlines only just over and just under the heights where faces begin and end. Slopes and round faces can come nearer between those: they are
 *  looked at in places close together all over them, but for the groove's own slopes. (x, y, R, wide(h)): is there one of these, h high, nearer than wide(h)? (never more than R) */
function placesNear(v, g) {
  if (rounds.has(g)) return rounds.get(g);
  const B = 0.125, STEP = 0.025, own = new Set(g.faces), { tri } = v, key = (i, j) => i * 1e5 + j, bin = (q) => Math.floor(q / B), over = new Map(), places = new Map();
  for (const f of v.faces) {
    if (own.has(f.index) || v.isUp.get(f.index) || f.hi - f.lo < NEAR || f.hi < g.lo) continue;
    for (let i = f.t0 * 9; i < (f.t0 + f.t) * 9; i += 9) {
      const [i0, i1, j0, j1] = [bin(Math.min(tri[i], tri[i + 3], tri[i + 6])), bin(Math.max(tri[i], tri[i + 3], tri[i + 6])), bin(Math.min(tri[i + 1], tri[i + 4], tri[i + 7])), bin(Math.max(tri[i + 1], tri[i + 4], tri[i + 7]))];
      for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) { const k = key(a, b); if (!over.has(k)) over.set(k, []); over.get(k).push(i); }
    }
  }
  /** those in one square: each triangle over it is halved until it is small */
  const inSquare = (a, b) => {
    const k = key(a, b);
    if (places.has(k)) return places.get(k);
    const out = [], [x0, y0] = [a * B, b * B], put = (p) => { if (p[0] >= x0 && p[0] <= x0 + B && p[1] >= y0 && p[1] <= y0 + B) out.push(...p); }, wait = (over.get(k) || []).map((i) => [0, 3, 6].map((q) => [...tri.subarray(i + q, i + q + 3)]));
    for (const t of wait) t.forEach(put);
    while (wait.length) {
      const t = wait.pop();
      if ([0, 1].some((c) => { const lo = c ? y0 : x0; return Math.max(t[0][c], t[1][c], t[2][c]) < lo || Math.min(t[0][c], t[1][c], t[2][c]) > lo + B; })) continue;
      const long = [0, 1, 2].map((i) => Math.hypot(...[0, 1, 2].map((c) => t[i][c] - t[(i + 1) % 3][c]))), i = long.indexOf(Math.max(...long));
      if (long[i] <= STEP) continue;
      const [p, q, r] = [t[i], t[(i + 1) % 3], t[(i + 2) % 3]], m = [0, 1, 2].map((c) => (p[c] + q[c]) / 2);
      put(m);
      wait.push([p, m, r], [m, q, r]);
    }
    let top = -Infinity;
    for (let q = 2; q < out.length; q += 3) top = Math.max(top, out[q]);
    places.set(k, { l: out, top });
    return places.get(k);
  };
  const near = (x, y, R, wide) => {
    for (let j = bin(y - R); j <= bin(y + R); j++) for (let i = bin(x - R); i <= bin(x + R); i++) {
      if (!over.has(key(i, j))) continue;
      const { l, top } = inSquare(i, j), most = wide(top);
      if (most <= 0 || Math.hypot(Math.max(i * B - x, 0, x - i * B - B), Math.max(j * B - y, 0, y - j * B - B)) >= most) continue;
      for (let k = 0; k < l.length; k += 3) { const dx = l[k] - x, dy = l[k + 1] - y, w = wide(l[k + 2]); if (w > 0 && dx * dx + dy * dy < w * w) return true; }
    }
    return false;
  };
  rounds.set(g, near);
  return near;
}
/** the stretches of a line along the groove where it may go: [[s, s]] */
function stretches(g, t, ok, a, b) {
  const n = Math.max(2, Math.ceil((b - a) / 0.02)), at = (i) => a + (b - a) * i / n, yes = Array.from({ length: n + 1 }, (_v, i) => ok(...g.xy(at(i), t))), out = [];
  const edge = (y, no) => { for (let i = 0; i < 14; i++) { const m = (y + no) / 2; if (ok(...g.xy(m, t))) y = m; else no = m; } return y; };
  for (let i = 0; i <= n; i++) {
    if (!yes[i]) continue;
    let j = i;
    while (j < n && yes[j + 1]) j += 1;
    out.push([i ? edge(at(i), at(i - 1)) + 1e-5 : a, j < n ? edge(at(j), at(j + 1)) - 1e-5 : b]);
    i = j;
  }
  return out.filter(([p, q]) => q - p > 0.01);
}

/** a groove as the cutters go through it. o: {top, clear, stock, ramp} */
function walker(g, o) {
  const moves = [], go = pen(moves), box = { x0: o.stock.min[0], y0: o.stock.min[1], x1: o.stock.max[0], y1: o.stock.max[1] };
  const at = { s: null, t: null };
  const w = {
    moves, go, at,
    /** is a cutter as wide as this beside the block there? */
    air: (s, t, r) => outOf(box, ...g.xy(s, t)) >= r + 0.01,
    to(s, t, f = 'cut', z = undefined) { if (Math.abs(s - at.s) + Math.abs(t - at.t) < 1e-6) { if (z !== undefined && Math.abs(z - go.z) > 1e-7) go.down(z, f); return; } go.line(...g.xy(s, t), f, z); Object.assign(at, { s, t }); },
    /** over a place from above, and down to z at once where that is in the air, else to where the metal begins */
    over(s, t, z, metal, r) {
      if (go.pos) go.up(o.clear);
      go.over(...g.xy(s, t));
      Object.assign(at, { s, t });
      if (w.air(s, t, r)) { go.up(Math.min(o.clear, z + 0.05)); go.down(z, 'cut'); return; }
      // (in a pocket another cutter may have left its radius in a corner beside it)
      go.up(Math.min(o.clear, (metal > z ? o.top : Math.max(o.top, z)) + 0.02));
      if (Math.max(metal, z) + 0.02 < go.z) go.down(Math.max(metal, z) + 0.02, 'cut');
    },
    /** down to z on the way to the place s1, to and fro, and back where it was */
    ramp(z, s1) {
      const drop = go.z - z, { s, t } = at;
      if (drop < 1e-7) return;
      const long = Math.min(Math.abs(s1 - s), Math.max(0.1, Math.min(1.5, drop / o.ramp / 2))), dir = Math.sign(s1 - s) || 1, n = Math.max(1, Math.ceil(drop / o.ramp / 2 / Math.max(long, 1e-6) - 1e-6)), from = go.z;
      if (long < 0.02 || n > 40) { go.down(z); return; }
      for (let i = 1; i <= n; i++) { w.to(s + dir * long, t, 'ramp', from - drop * (2 * i - 1) / (2 * n)); w.to(s, t, 'ramp', from - drop * 2 * i / (2 * n)); }
    },
  };
  return w;
}

/** both ends of a way through the groove, longer where it is open and the block ends near there: then the cutter goes down beside it. Where the block goes on further than that: `more` longer.
 *  only: [at its beginning, at its end]: may it get longer there at all */
function ends(g, [a, b], w, t, r, more = 0, only = [true, true]) {
  return [a, b].map((s, i) => {
    const dir = i ? 1 : -1;
    if (!only[i] || (i ? s < g.to + OUT - 1e-4 : s > g.from - OUT + 1e-4)) return s;
    for (let q = s; Math.abs(q - s) < 2.5 * r + 0.2; q += dir * 0.01) if (w.air(q, t, r)) return q;
    return s + dir * more;
  });
}

/** The stairs of an end mill as wide as D: {path, low: how deep it gets} or null when there is no room for it.
 *  o: walker()'s, and layer, step, stair, free(z): roomFor() of this cutter with a little more, had: so wide the middle is cut out already, next: the radius of the pointed cutter after it. That one's edges are short:
 *  in a block that goes on past the groove's ends there has to be room for all of it there, too. -> also out: [at its beginning, at its end]: did it go out of the block everywhere */
function stairs(g, D, o) {
  const R = D / 2, keep = LEAVE * Math.hypot(1, g.k), half = (z) => g.flat / 2 + (z - g.lo) * g.k - keep - R;
  const low = g.lo + Math.max(g.kind === 'sharp' ? 0 : 0.01, (R + keep - g.flat / 2) / g.k + 1e-4), w = walker(g, o), levels = [], more = Math.max(0, o.next - R) + OUT, out = [true, true];
  if (low > g.hi - 0.03) return null;
  // a deep layer first, then its stairs up the slopes
  for (let z = g.hi + o.heap; z > low + 1e-6;) {
    const to = z - o.layer < low + 0.25 * o.layer ? low : z - o.layer, n = Math.ceil((z - to) / o.stair - 1e-6);
    levels.push({ z: to, from: z, inner: null });
    for (let i = 1; i < n; i++) levels.push({ z: z + (to - z) * i / n, from: z, inner: half(to) });
    z = to;
  }
  for (const l of levels) {
    const ok = o.free(l.z), A = half(l.z), mids = stretches(g, g.c, ok, g.from - OUT, g.to + OUT);
    if (A < 0 || mids.length !== 1) return null;
    const line = (t) => { const q = stretches(g, t, ok, g.from - OUT, g.to + OUT).filter(([a, b]) => b > mids[0][0] && a < mids[0][1]).sort((p, r) => r[1] - r[0] - p[1] + p[0])[0]; if (!q) return null; const e = ends(g, q, w, t, R, more); e.forEach((s, i) => { if (!w.air(s, t, R)) out[i] = false; }); return e; };
    const [a, b] = line(g.c), open = o.had >= D, a0 = l.inner === null ? (open ? (o.had - D) / 2 : 0) : l.inner, n = A - a0 < 1e-3 ? 0 : Math.ceil((A - a0) / o.step - 1e-6);
    if (l.inner === null) {
      // down where it is, or on the way through
      const here = w.at.s === null ? (w.air(a, g.c, R) || !w.air(b, g.c, R) ? a : b) : w.at.s < (a + b) / 2 ? a : b, there = here === a ? b : a;
      if (w.at.s === null) w.over(here, g.c, l.z, open ? l.z : l.from, R); else w.to(here, g.c);
      if (open || w.air(here, g.c, R)) w.go.down(l.z, 'cut'); else w.ramp(l.z, there);
      if (!open) w.to(there, g.c, 'slot');
    } else {
      // (deeper only in the middle, where all is cut)
      if (w.go.z > l.z) w.to(w.at.s, g.c); else w.go.up(l.z + 0.01);
      w.go.down(l.z, 'cut');
    }
    // out to both sides, each time once round: the metal always on the cutter's right
    for (let i = 1; i <= n; i++) {
      const off = a0 + (A - a0) * i / n, right = w.at.s > (a + b) / 2;
      for (const side of right ? [1, -1] : [-1, 1]) {
        const q = line(g.c + side * off);
        if (!q) return null;
        w.to(side > 0 ? q[1] : q[0], g.c + side * off);
        w.to(side > 0 ? q[0] : q[1], g.c + side * off);
      }
    }
  }
  w.go.up(o.clear);
  return { path: w.moves, low, out, levels: levels.map((l) => l.z) };
}

/** The pointed cutter's way: {path, lines: [{t, z, a, b}]: where it goes in the end, steps} or null when it can't. p: pointOf(); low: how deep an end mill has been before it, or null, out: stairs()'s of that one: where it has not gone out of the block this one doesn't either; floor: it makes the flat bottom, too;
 *  o: walker()'s, and layer: how deep at a time, area: how much metal at a time on each side, stair, free(z): roomFor() of this cutter */
function pointed(g, p, o, { low, out, floor }) {
  const { e, k, R, H } = p, use = H - 5e-4, room = g.kind === 'slot' ? Math.max(0, g.lo - g.floor - 0.01) : 0;
  // how far its end goes down past the slopes' feet: into the slot under them; or how far it stays over them, when it is no point
  const past = Math.min(room, (g.flat / 2 - e) / k), z0 = g.lo - past, off0 = Math.max(0, g.flat / 2 - e - past * k), up = Math.max(0, Math.ceil((g.hi - z0) / use - 5e-3) - 1);
  if (up && (low === null || low > z0 + use - 0.02)) return null;
  const w = walker(g, o), lines = [], wide = (z) => Math.min(R, e + (o.top - z) * k), thick = LEAVE * Math.hypot(1, k) + o.stair * k;
  const runs = (t, z) => stretches(g, t, o.free(z), g.from - OUT, g.to + OUT).map((q) => ends(g, q, w, t, wide(z), 0, out));
  let steps = 0;
  /** what the stairs leave on the slopes, in even bites; over so much of their height */
  const shave = (high) => { const n = Math.max(1, Math.ceil(high * (thick - o.stair * k / 2) / o.area - 1e-6)); return [...Array.from({ length: n }, (_v, i) => LIGHT + (thick / k - LIGHT) * (n - 1 - i) / n), 0]; };
  /** round along both sides at this height, first a little higher (ups), nearer each time: the metal on the cutter's right. metal: where it begins; open: the middle is free */
  const round = (off, z, ups, metal, open) => {
    const [L, Q] = [off, -off].map((d) => runs(g.c + d, z));
    if (!L.length || L.length !== Q.length) return false;
    for (let i = 0; i < L.length; i++) {
      const [l, q] = [L[i], Q[i]];
      ups.forEach((u, n) => {
        if (n) w.to(q[0], g.c - off); else if (open) { w.over(q[0], g.c, z + u, z + u, wide(z)); w.go.down(z + u, 'cut'); w.to(q[0], g.c - off); } else w.over(q[0], g.c - off, z + u, metal, wide(z));
        if (open || w.air(q[0], g.c - off, wide(z))) w.go.down(z + u, 'cut'); else w.ramp(z + u, q[1]);
        w.to(q[1], g.c - off); w.to(l[1], g.c + off); w.to(l[0], g.c + off);
        steps += 1;
      });
      lines.push({ t: g.c - off, z, a: q[0], b: q[1] }, { t: g.c + off, z, a: l[0], b: l[1] });
    }
    return true;
  };
  for (let j = up; j > 0; j--) {
    // (the highest goes on a little over the slopes' ends, and only to them where a wall stands there)
    const can = (z) => round(g.flat / 2 - e + (z - g.lo) * k, z, shave(Math.min(use, g.hi - z)), g.hi + o.heap, true);
    if (!(j < up ? can(z0 + j * use) : can(Math.min(z0 + j * use, g.hi - 0.2 * use)) || can(g.hi - H))) return null;
  }
  const high = Math.min(use, g.hi - z0);
  // the sides of a bottom that another cutter has cleared
  if (off0 > 1e-4 && !floor) { if (!round(off0, z0, low === null ? stepsDown(high, k / 2, 1.5 * o.layer, o.area) : shave(high), g.hi + o.heap, low !== null)) return null; } else {
    const all = runs(g.c, z0);
    if (!all.length) return null;
    // (over the end mill's lowest stair its end is in the open)
    const from = low === null ? g.hi + o.heap : Math.max(low, z0 + (thick + e) / k), sides = low === null ? [] : shave(high), ups = [...stepsDown(Math.min(from, low ?? from) - z0, k, o.layer, 2 * o.area).filter((u) => !sides.length || u > sides[0] + 0.004), ...sides];
    for (const [a, b] of all) {
      let [here, there] = w.air(a, g.c, wide(z0)) || !w.air(b, g.c, wide(z0)) ? [a, b] : [b, a];
      w.over(here, g.c, z0 + ups[0], from, wide(z0));
      for (const u of ups) {
        if (w.air(here, g.c, wide(z0))) w.go.down(z0 + u, 'cut'); else w.ramp(z0 + u, there);
        w.to(there, g.c, 'slot');
        [here, there] = [there, here];
        steps += 1;
      }
      lines.push({ t: g.c, z: z0, a, b });
      // and from there out to both sides, so close together that the bottom is flat
      const n = floor && off0 > 1e-4 ? Math.ceil(off0 / (2 * e + 2 * RIDGE * k) - 1e-6) : 0;
      for (let i = 1; i <= n; i++) {
        const off = off0 * i / n, right = w.at.s > (a + b) / 2;
        for (const side of right ? [1, -1] : [-1, 1]) {
          const t = g.c + side * off, q = runs(t, z0).find(([c, d]) => d > a && c < b);
          if (!q) return null;
          w.to(side > 0 ? q[1] : q[0], t);
          w.to(side > 0 ? q[0] : q[1], t);
          lines.push({ t, z: z0, a: q[0], b: q[1] });
        }
        steps += 1;
      }
    }
  }
  w.go.up(o.clear);
  return { path: w.moves, lines, steps };
}

/** how high the metal stands at a place along (s) and across (t) a groove when the pointed cutter has been there */
const leftOver = (p, lines, s, t) => { let z = Infinity; for (const l of lines) { const d = Math.hypot(Math.max(l.a - s, 0, s - l.b), t - l.t); if (d <= p.R + 1e-4) z = Math.min(z, l.z + Math.max(0, d - p.e) / p.k); } return z; };
/** how high the metal still stands in the middle of a groove over a slot, or over another groove, when its slopes are cut */
function heapOf({ g, lines, rough }, p) {
  let h = g.lo;
  for (const u of [0.1, 0.5, 0.9]) for (let i = -8; i <= 8; i++) h = Math.max(h, Math.min(g.hi, rough ? rough.low : Infinity, leftOver(p, lines, g.from + (g.to - g.from) * u, g.c + g.flat / 2 * i / 8)));
  return h;
}
/** is all of this face what it leaves? */
const made = (f, g, p, lines) => f.pts.every(([x, y, z]) => { const [s, t] = g.st(x, y); return s > g.from - g.wide && s < g.to + g.wide && Math.abs(leftOver(p, lines, s, t) - z) < 2e-3 + Math.max(0, p.e - g.flat / 2) / p.k; });
/** what the cutter leaves on the slopes: {share: of their area, by: the most} */
function leaves(v, g, p, lines) {
  let [all, no, by] = [0, 0, 0];
  const n = Math.max(12, Math.min(160, Math.ceil((g.to - g.from) / 0.025)));
  for (let i = 0; i < n; i++) for (const side of [-1, 1]) for (const u of [0.02, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 0.97]) {
    const s = g.from + (g.to - g.from) * (i + 0.5) / n, z = g.lo + (g.hi - g.lo) * u, t = g.c + side * (g.flat / 2 + (z - g.lo) * g.k), hs = heightsAt(v.tri, ...g.xy(s, t));
    if (!hs.length || Math.abs(Math.max(...hs) - z) > 2e-3) continue;                 // (its slope isn't there)
    const d = leftOver(p, lines, s, t) - z, tip = Math.max(0, p.e - g.flat / 2) / p.k;            // (the flat its end leaves all along is told apart)
    all += 1;
    if (d > TOL && !(z < g.lo + tip)) { no += 1; by = Math.max(by, Math.min(d, g.hi - z)); }
  }
  return { share: all ? no / all : 1, by };
}

/** a last look at a way: throws when the cutter would touch the part. free: roomFor() of it, levels: the heights it is made for. What is free at one of them is free over it */
function looked(path, free, levels, top) {
  const zs = [...new Set(levels)].sort((a, b) => b - a);
  follow(path, (m) => {
    if (m.z >= top) return;
    const z = zs.find((q) => q <= m.z + 1e-6);
    if (z === undefined || !free(z)(m.x, m.y)) throw new Error('its way would touch the part');
  });
}

const known = new WeakMap();
/** The best way of one pointed cutter through a groove, with an end mill before it or without: {g, path, lines, steps, left: leaves()'s, time, area, rough: {mill, path, layer, stair} or null}, or null */
function wayOf(v, g, t, o) {
  if (!known.has(g)) known.set(g, new Map());
  const mine = known.get(g), D = t.diameter, p = pointOf(t), base = { top: o.top, clear: o.clear, stock: o.stock, ramp: o.mat.ramp, stair: 0.16 * o.mat.deep, heap: o.heap };
  const key = JSON.stringify([D, p, base, o.floor, o.had, o.mills.map((m) => [m.tool, m.diameter, m.comment]), o.change, o.minutes([{ g: 1, x: 0, y: 0, z: 0 }, { g: 1, x: 100, y: 0, f: 'cut' }], t, g.wide, 0)]);
  if (mine.has(key)) return mine.get(key);
  if (mine.size > 60) mine.clear();
  const free = roomFor(v, { d: D, tip: 2 * p.e, slope: p.k }, g), how = { ...base, layer: 0.5 * o.mat.deep * D, area: 0.016 * o.mat.deep * (D > 0.5 ? (2 * D) ** 1.5 : 2 * D), free }, edge = Math.min(D, 2 * p.e + 2 * p.k * Math.min(p.H, g.hi - g.lo));
  let best = null;
  const take = (rough) => {
    const r = pointed(g, p, how, { low: rough ? rough.low : null, out: rough ? rough.out : undefined, floor: o.floor });
    if (!r) return;
    // (what it takes at once: a bite on each side)
    const area = 2 * how.area, time = o.minutes(r.path, t, edge, area) + (rough ? o.minutes(rough.path, rough.mill, rough.mill.diameter, 0.6 * rough.mill.diameter * rough.layer) + o.change : 0) + (p.H < g.hi - g.lo + 0.01 && !rough ? 0.3 : 0);
    // (rather one that goes on a little over its top)
    if (!best || time < best.time - 0.02) best = { g, ...r, time, area, edge, rough };
  };
  take(null);
  if (!best || best.time > o.change) for (const m of o.mills) {
    const layer = o.mat.deep * m.diameter, d = m.diameter + LEAVE, r = stairs(g, m.diameter, { ...base, layer, step: o.mat.step * m.diameter, had: o.had, next: p.R, free: roomFor(v, { d, tip: d, slope: 1 }, g) });
    if (r) take({ ...r, mill: m, layer, stair: base.stair });
  }
  if (best) {
    best.left = leaves(v, g, p, best.lines);
    try {
      looked(best.path, free, best.lines.map((l) => l.z), o.top);
      if (best.rough) { const d = best.rough.mill.diameter; looked(best.rough.path, roomFor(v, { d, tip: d, slope: 1 }, g), best.rough.levels, o.top); }
    } catch { best = null; }
  }
  mine.set(key, best);
  return best;
}

/**
 * The cuts for the V grooves, those of one size together. They are planned before all others, as a pocket that is a groove's narrow bottom needs no end mill then:
 *   {cuts: [{kind: 'trough' (an end mill, before it) | 'vee', first: before the pockets, nest: 1 for one in the bottom of another groove, which is cut before (after: the keys of those), aside: where it runs out
 *    of the part the block stands higher than it: after the outline, key, title, use, tool, choices, at: [{x, y, from, z, path}], edge: how wide it cuts, area, layer, error, notes, lacks, grooves}],
 *    has(i): is this face of the part a groove's, made here, ball: Map(face -> {title, note}): those for a ball end mill, rest: those of them where the pointed cutter has been, and left something at a closed end,
 *    floors: pockets that the pointed cutter makes as well}. (p.vee is set for the pockets under such grooves: no ball end mill comes into their corners; from: the groove is cut before it, down to there)
 * o: {table: the tools with their use, over, skipped(key), barred(key, tool), mat, top, clear, stock, jaws, inWay(x, y, r): a clamp there, clamp(it): that in words, mine(i): is this face this setup's work,
 *    pockets: findPockets()'s, size(v): a length in words, change: minutes for another tool, minutes(path, tool, edge, area)}
 */
export function veeCuts(res, setup, o) {
  const v = viewOf(res, setup), faces = new Set(), out = { cuts: [], ball: new Map(), rest: new Set(), floors: new Set(), has: (i) => faces.has(i) }, { size } = o;
  for (const p of o.pockets) p.vee = null;
  if (v.busy(v.bottom)) return out;                       // (a part all of free-form faces)
  const box = { x0: o.stock.min[0], y0: o.stock.min[1], x1: o.stock.max[0], y1: o.stock.max[1] }, groups = new Map(), many = v.breaks.length * v.tri.length / 9 > 4e5 ? 2 : 4, balls = o.table.some((t) => t.use === 'ball');
  for (const g of veesOf(res, setup)) {
    if (!g.faces.every(o.mine)) continue;
    const key = `vee ${g.wide.toFixed(3)} ${Math.round(g.deg)} ${g.flat.toFixed(3)} ${(g.hi - g.lo).toFixed(3)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(g);
  }
  const done = [], narrow = [], highest = (gs) => Math.max(...gs.map((q) => q.hi));
  // the higher ones first: another may lie in their bottom
  for (const [key, gs] of [...groups].sort((a, b) => highest(b[1]) - highest(a[1]))) {
    const [g] = gs, deep = g.hi - g.lo, name = `V GROOVE ${size(g.wide)} × ${Math.round(g.deg)}°${g.kind === 'flat' ? `, ${size(g.flat)} FLAT` : ''}`, key1 = key.replace('vee', 'trough');
    const fits = (t) => {
      const p = pointOf(t);
      // (its end is no point: how much of a sharp bottom that may cost)
      return !!p && g.even && Math.abs(p.k - g.k) * deep < SAME && Math.abs(2 * deg(p.k) - g.deg) < 1 && !o.barred(key, t) && (g.kind === 'slot' ? p.e < g.flat / 2 - 1e-3 : p.e <= g.flat / 2 + Math.max(0.005, 0.04 * g.wide));
    };
    const choices = o.table.filter(fits).sort((a, b) => a.diameter - b.diameter || FIRST[a.use] - FIRST[b.use]), own = choices.find((t) => t.tool === (o.over[key] || {}).tool), skip = o.skipped(key) && choices.length > 0;
    const floorOf = (q) => { const [x, y] = q.xy((q.from + q.to) / 2, q.c); return o.pockets.find((p) => (q.floor === -Infinity ? p.through : Math.abs(p.z - q.floor) < SAME) && !!p.cells[p.cellAt(x, y)]) || null; };
    // a bottom hardly wider than the cutter's end is made by going to and fro in it, not with a tiny end mill: when it is nothing but that
    const floor = g.kind === 'flat' && g.flat < NARROW;
    // what is over it has to be gone when its turn comes: a pocket is, or another groove. What a ball end mill makes over it, or a hole, is not: then the ball makes the groove as well
    const under = new Set(), heaps = new Map(gs.map((q) => [q, 0]));
    const pocketOver = (x, y, z) => (o.gone && o.gone(x, y, z)) || o.pockets.some((p) => p.cells[p.cellAt(x, y)] && p.z <= z + 1e-3);
    const free = gs.every((q) => q.hi > o.top - 1e-3 || openAbove(q, (x, y, z) => pocketOver(x, y, z) || done.some((d) => { const [s, t] = d.g.st(x, y); if (d.g.lo > z + SAME || s < d.g.from || s > d.g.to || Math.abs(t - d.g.c) > d.g.flat / 2 + SAME) return false; under.add(d); heaps.set(q, Math.max(heaps.get(q), d.top - q.hi)); return true; })));
    const nest = Math.max(0, ...[...under].map((d) => d.nest + 1)), after = [...new Set([...under].map((d) => d.key))];
    // where it runs out of the part, what stands round that may be higher than the groove's sides: the cutters would hit it there with their shanks, too
    const aside = gs.some((q) => q.hi < o.top - ASIDE && [q.from - 0.05, q.to + 0.05].some((s) => { const [x, y] = q.xy(s, q.c); return !heightsAt(v.tri, x, y).length && outOf(box, x, y) < 1e-6; }));
    // over a slot, at the top of the block and open at both ends, it comes first: the slot is then hardly deep any more
    const first = g.kind === 'slot' && gs.every((q) => q.hi > o.top - 1e-3 && [q.from - 0.25, q.to + 0.25].every((s) => outOf(box, ...q.xy(s, q.c)) > 0.07));
    // (there it runs out into the slot that is cut round the part)
    const slim = (t) => !aside || t.diameter < 0.65;
    const c = { kind: 'vee', first, nest, after, aside, floor, key, title: name, use: 'mill', tool: own || choices[0] || null, choices, at: [], edge: Math.min(0.5, g.wide), area: 0, error: '', notes: [], grooves: gs };
    const nowhere = () => gs.map((q) => { const [x, y] = q.xy((q.from + q.to) / 2, q.c); return { x, y, from: q.hi + 0.1, z: q.lo }; });
    const mills = o.table.filter((t) => t.use === 'mill' && t.diameter < 0.8 * g.wide && t.diameter < 0.76 && !o.barred(key1, t)).sort((a, b) => b.diameter - a.diameter), mill = mills.find((t) => t.tool === (o.over[key1] || {}).tool);
    let best = null;
    if (!skip && free && nest < 2) {
      const some = o.skipped(key1) ? [] : mill ? [mill] : [...new Set([0.6, 0.45, 0.33, 0.22].slice(0, many).map((u) => mills.find((t) => slim(t) && t.diameter <= u * g.wide && 4 * t.diameter >= deep)).filter(Boolean))];
      for (const t of own ? [own] : likely(choices.filter(slim), g)) {
        const r = gs.map((q) => { const p = q.kind === 'sharp' || floor || first ? null : floorOf(q); return wayOf(v, q, t, { ...o, mills: some, floor, had: p ? q.flat : 0, heap: heaps.get(q) }); });
        if (r.some((q) => !q)) continue;
        const share = r.reduce((n, q) => n + q.left.share, 0) / r.length, time = r.reduce((n, q) => n + q.time, 0) + FIRST[t.use] + 0.6 * Math.max(0, t.diameter - Math.max(0.5, 1.25 * g.wide));       // (no big one for a small groove)
        if (share < 0.5 && (!best || share < best.share - 0.01 || (share < best.share + 0.01 && time < best.time))) best = { t, r, share, time };
      }
    }
    if (skip || best) {
      for (const q of gs) { for (const i of q.faces) faces.add(i); const p = q.kind === 'sharp' ? null : floorOf(q); if (p) p.vee = {}; if (p && floor) narrow.push({ q, p }); }
      out.cuts.push(c);
      if (skip) { c.at = nowhere(); continue; }
      // the round ends of a groove that a pointed cutter has made are cones of its own shape
      for (const { g: q, lines } of best.r) for (const f of v.faces) if (f.type === 'CONE' && o.mine(f.index) && !faces.has(f.index) && f.hi - f.lo > LOW && made(f, q, pointOf(best.t), lines)) faces.add(f.index);
      for (const q of best.r) {
        const top = heapOf(q, pointOf(best.t)), p = first ? floorOf(q.g) : null;
        done.push({ g: q.g, key, nest, top });
        if (p) p.vee = { from: Math.max(top, (p.vee || {}).from ?? -Infinity) };
      }
      const { t, r } = best, p = pointOf(t), cleared = r.filter((q) => q.rough), low = Math.min(...r.flatMap((q) => q.lines.map((l) => l.z)));
      c.tool = t;
      c.at = r.map((q) => placed(q.path, q.g));
      c.edge = r[0].edge;
      c.area = r[0].area;
      const steps = Math.max(...r.map((q) => q.steps));
      c.notes.push(`${steps} times through it, the last one light`);
      if (g.flat < 2 * p.e - 1e-4) {
        c.notes.push(`its bottom keeps a flat ${size(2 * p.e)} wide, from the end of T${t.tool}`);
        if ((p.e - g.flat / 2) / p.k > TOL) c.lacks = `its bottom keeps a flat ${size(2 * p.e)} wide, from the cutter's end: that takes a sharper one`;
      }
      if (cleared.length || o.skipped(key1)) {
        const { mill: m = mills[0] || null, layer = 0, stair = 0 } = (cleared[0] || {}).rough || {};
        if (m) out.cuts.push({ kind: 'trough', first, nest, after, aside, key: key1, title: `CLEAR ${name}`, use: 'mill', tool: m, choices: mills, edge: m.diameter, layer, area: 0.6 * m.diameter * layer, error: '', notes: stair ? [`in stairs ${size(stair)} high, for T${t.tool} to cut off`] : [], grooves: gs, at: cleared.length ? cleared.map((q) => placed(q.rough.path, q.g)) : nowhere() });
      }
      const left = r.filter((q) => q.left.share > 0.004);
      if (left.length) {
        c.notes.push('a pointed cutter leaves its own round shape at a closed end');
        if (balls) for (const q of left) for (const i of q.g.faces) { out.rest.add(i); out.ball.set(i, { title: `ENDS OF ${name}`, note: 'only what the pointed cutter left at the closed ends' }); }
        else c.lacks ||= `its closed ends keep up to ${size(Math.max(...left.map((q) => q.left.by)))}, where a pointed cutter leaves its own round shape: a small ball end mill gets nearer`;
      }
      // where it runs out there may be a vise jaw or a clamp
      for (const q of out.cuts.filter((d) => d.grooves === gs && !(d.kind === 'trough' && !cleared.length))) for (const a of q.at) follow(a.path, (m) => {
        if (q.error || m.z > o.clear - 1e-6) return;
        const it = o.inWay(m.x, m.y, q.tool.diameter / 2), { min, max } = o.stock;
        if (it) q.error = o.clamp(it);
        else if (o.jaws && low < o.jaws.top + 0.02 && ((o.jaws.x && (m.x < min[0] + 0.01 || m.x > max[0] - 0.01)) || (o.jaws.y && (m.y < min[1] + 0.01 || m.y > max[1] - 0.01)))) q.error = 'It runs out over a vise jaw: grip less, or turn the part';
      }, 0.05);
      continue;
    }
    // over a slot it is made as before: as two chamfers, or with a ball
    if (g.kind === 'slot') continue;
    for (const q of gs) for (const i of q.faces) faces.add(i);
    if (balls) {
      const half = (deg(g.ks[0]) + deg(g.ks[1])) / 2 * Math.PI / 180, why = !g.even ? 'its two slopes are not alike' : !free || nest > 1 ? 'what is over it is cut later' : choices.length ? 'no pointed cutter gets through it' : `there is no pointed ${Math.round(g.deg)}° cutter for it`;
      for (const q of gs) for (const i of q.faces) out.ball.set(i, { title: name, note: (d) => `${why}: a ball end mill makes it${g.kind === 'sharp' ? `, and leaves its radius in the bottom, ${size(d / 2 / Math.sin(half) - d / 2)} high` : ''}` });
      continue;
    }
    c.error = !g.even ? 'Its two slopes are not alike: that takes a ball end mill, and there is none in the tool table' : choices.length ? 'None of these cutters gets through it' : `No ${Math.round(g.deg)}° chamfer mill, engraving cutter or spot drill for it in the tool table, and no ball end mill: put [CHAMFER ${Math.round(g.deg)}] in its comment`;
    c.at = nowhere();
    out.cuts.push(c);
  }
  // a pocket that is nothing but such bottoms needs no end mill
  for (const p of new Set(narrow.map((q) => q.p))) {
    const mine = narrow.filter((q) => q.p === p).map((n) => n.q);
    let [all, no] = [0, 0];
    for (let c = 0; c < p.cells.length; c++) if (p.cells[c]) {
      const x = v.X0 + (c % v.nx + 0.5) * v.cx, y = v.Y0 + (Math.floor(c / v.nx) + 0.5) * v.cy;
      all += 1;
      if (!mine.some((q) => { const [s, t] = q.st(x, y); return s > q.from - p.cell && s < q.to + p.cell && Math.abs(t - q.c) < q.flat / 2 + p.cell; })) no += 1;
    }
    if (no <= 0.01 * all) out.floors.add(p);
  }
  return out;

  /** the ones worth trying: those with edges as long as it is deep, the smallest first, else the biggest. (In a part with very many faces each takes its time: many) */
  function likely(list, g) {
    const sizes = list.filter((t, i) => list.findIndex((q) => Math.abs(q.diameter - t.diameter) < 1e-6 && Math.abs((q.profile.tip_dia || 0) - (t.profile.tip_dia || 0)) < 1e-6) === i), long = sizes.filter((t) => { const p = pointOf(t); return p.H + 5e-4 >= g.hi - g.lo + (g.kind === 'slot' ? (g.flat / 2 - p.e) / p.k : 0); });
    return [...long.slice(0, many), ...sizes.filter((t) => !long.includes(t)).slice(long.length ? -1 : 1 - many)];
  }
  function placed(path, g) { const first = path.find((m) => m.x !== undefined); return { x: first.x, y: first.y, from: g.hi + 0.1, z: Math.min(...path.map((m) => m.z ?? Infinity)), path }; }
}
