// part_quicken.js - faster where a cutter has nothing to cut, and where its slice is so thin that its teeth hardly bite. The last look at a program, after easeCuts() (part_load.js) has held it
// back where there is too much. No page here. The ways stay as they are, only their feeds change: nothing is cut that was not cut before.
//
//   quickenCuts(plan, o) changes plan.cuts' paths. o: {mat: MATERIALS' row, limit: rpm, spindle, machine: {rapid, accel}, out: 'ngc' or 'dp', slices: false: only where there is nothing} -> {air, light: seconds won, runs: at how many places}
//
// What counts as nothing has to be nothing for certain. A rib thinner than a square of the map is not seen on it, and must never be met at such a feed. So this is a map of its own, as in
// cutAlready() of part_load.js: on it every cutter before was thinner, by E on each side, and what they have not cut for certain stands there as a rib twice as wide as that; and this cutter is
// as much wider. What drills, bores, V tools, balls on curved faces and cutters for T-slots have cut counts for nothing: it stands there still. So does all of the block in a holding after the
// first one. Metal that is only a little beside the way is on it too: along a wall that was cut nothing is ever clear, and nothing gets faster there.
//
// Nothing to cut: AIR of the machine's own fastest, less where the way is too short to get there. It is back at the cutting feed LEAD before metal comes.
// A thin slice: a tooth that takes little of the width makes a chip far thinner than its feed (part_adaptive.js, thin()). There up to the feed that gives the usual chip, as long as the cutter
// takes no more than it does elsewhere in the same cut, and never over ROOM of what it stands. Only where another cut comes after it: not on the last cuts along walls and on floors, where a
// faster feed is seen, nor on curved faces, chamfers and broken edges. Nor down a ramp, where a cutter bites with its end.
// A shallow slot: with its whole width in the metal, and down a ramp, a cutter goes at a share of its feed (SHARES), as is right for a slot as deep as is allowed. Where the slot is shallow, as all
// along a ramp that only begins, over a thin layer, or where the map shows that it has long been open, there up to the whole feed, and no more of a load than ROOM (down a ramp DOWN) of what it
// stands. On a floor and in the cut that frees the part, too: the rest of that floor is cut at the whole feed. Where the last layer over tabs goes at half the feed it stays so (its moves have an s).
//
// Lengths are inches in the setup's program coordinates. for-developers/check_ribs.mjs looks at the written program and knows nothing of this file.
import { SHARES, speedsOf, powerAt } from '../part_cam.js';
import { spend } from '../part_effort.js';
import { wayOf } from './part_load.js';
import { boreWay } from '../part_post.js';
import { hypot } from '../length.js';

const MILLS = ['mill', 'rougher', 'bull', 'ball'], FACES = ['face', 'insert'];
export const AIR = 0.8;           // of the fastest the machine moves
export const LEAD = 0.1;          // of the diameter, and at least NEAR: so long before metal it is back at its cutting feed
const NEAR = 0.01, TRIFLE = 0.025, RAW = 0.05;   // RAW: a block that was not faced yet may be so much higher than was said
const SHORT = 0.1, DROP = 0.04;   // no stretch shorter than that; straight down, where it stops at the end anyway, than this
const THIN = 1.8, ROOM = 0.8, DOWN = 0.6;     // at most so much faster for a thin chip; and of what a cutter stands, down a ramp, where its end cuts too, less
const LEAST = 1.25;               // times the feed: less than that is not worth a line
const LONGER = 0.07;              // of the program: so much longer it may get by this
const CLEARS = ['pocket', 'rest', 'outline', 'trim', 'bulk', 'face'];

/** a feed as somebody would write it, never over v */
const plain = (v) => (v >= 20 ? Math.floor(v / 5 + 1e-9) * 5 : v >= 5 ? Math.floor(v + 1e-9) : Math.floor(v * 10 + 1e-9) / 10);
/** seconds won on so long a way with feed F when it goes at G, from F up and back to F with this acceleration */
const wins = (long, F, G, accel) => { const [a, b] = [F / 60, G / 60], up = (b * b - a * a) / accel; if (up >= long) { const top = Math.sqrt(a * a + accel * long); return long / a - 2 * (top - a) / accel; } return long / a - 2 * (b - a) / accel - (long - up) / b; };

/** how wide a square of the map is, for the thinnest end mill and a block of this area; and how far off what was cut a cutter's middle has to stay for its way to count as clear there */
export const cellFor = (least, area) => Math.max(least / 48, Math.sqrt(area / 3e6), 0.0015);
export const clearBy = (least, area) => 2 * (1.5 * cellFor(least, area) + 1e-3) + cellFor(least, area);

export function quickenCuts(plan, o) {
  const cuts = plan.cuts.filter((c) => !c.skip && c.tool && c.at.length), won = { air: 0, light: 0, runs: 0 }, plate = !!plan.copies && plan.copies.way === 'plate';
  if (!cuts.length || !plan.now || plan.errors.length) return won;
  const { min, max } = plan.now, mills = cuts.filter((c) => MILLS.includes(c.use) && !(c.tool.profile || {}).tip_angle && c.at.some((p) => p.path)), least = mills.length ? Math.min(...mills.map((c) => c.tool.diameter)) : 0.5, area = (max[0] - min[0]) * (max[1] - min[1]);
  const cell = cellFor(least, area), w = Math.max(1, Math.ceil((max[0] - min[0]) / cell)), h = Math.max(1, Math.ceil((max[1] - min[1]) / cell)), E = 1.5 * cell + 1e-3, X0 = min[0], Y0 = min[1], top = max[2];
  // (how high the metal may stand over each square at the most)
  const over = (w >> 3) + 1, tops = new Float32Array(over * h).fill(top + RAW), map = new Float32Array(w * h).fill(top + RAW),          // (tops: the highest of eight squares in a row)
    fast = AIR * o.machine.rapid, accel = o.machine.accel, found = [];
  let letters = 0;
  for (const c of cuts) {
    letters += 60 + 60 * c.at.length;
    const D = c.tool.diameter, prof = c.tool.profile || {}, flat = (MILLS.includes(c.use) || FACES.includes(c.use)) && !prof.tip_angle && c.kind !== 'surface';
    if (c.kind === 'surface') { for (const p of c.at) letters += 14 * (p.path || []).length; continue; }
    for (const p of c.at) {
      // (in G-code a bore is a way like any other, in a conversational program the control's own cycle)
      if (!p.path && c.kind === 'bore' && flat && o.out === 'ngc' && !plan.copies && !c.error) p.way = boreWay(c, p, plan.against);
      if (p.path || p.way) { letters += 24 * (p.path || p.way).length; found.push(...look(c, p, D, prof, flat)); }
    }
  }
  // the most for its letters first, until the program has got as much longer as it may
  let room = Math.max(120, LONGER * letters);
  const byPath = new Map();
  for (const r of found.sort((a, b) => b.won / b.letters - a.won / a.letters || a.order - b.order)) {
    if (r.letters > room) continue;
    room -= r.letters;
    won[r.light ? 'light' : 'air'] += r.won; won.runs += 1;
    if (!byPath.has(r.p)) byPath.set(r.p, []);
    byPath.get(r.p).push(r);
  }
  for (const [p, runs] of byPath) p[p.path ? 'path' : 'way'] = written(p, runs.sort((a, b) => a.from - b.from), plan.clear);
  return won;

  /** the stretches of a path that can go faster: [{p, c, from, to: along the path, feed, won, letters, light}] */
  function look(c, p, D, prof, flat) {
    const shares = c.light ? c.light.shares : SHARES, R = D / 2, ball = c.use === 'ball' || prof.shape === 'ball', round = !ball && prof.shape === 'bull' ? prof.corner_radius || 0 : 0;
    // (a rougher's edge is wavy, and what a wide cutter with inserts is just at its rim is not known so well)
    const less = E + (c.use === 'rougher' ? 0.02 : FACES.includes(c.use) ? 0.05 * D : 0), wide = R + E, narrow = R - less, pace = Math.max(0.05 * D, 0.7 * cell), bin = 0.15 * D, lead = Math.max(NEAR, LEAD * D);
    const low = lowest(p), may1 = flat && o.slices !== false && loads(c, D), light = may1 && lightly(c, may1), full = may1 && CLEARS.includes(c.kind) ? may1 : null, out = [], runs = [];
    let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? plan.clear] : [p.x, p.y, plan.clear], pu = null, pn = null, run = null, tail = [], gone = 0, peak = 0;
    const around = plate ? top + RAW : -Infinity;             // (beside one of several in a plate stand the others)
    /** how much metal may come new under the cutter here, higher than its end: [that, times how high, that up to where the block should end: its load is reckoned from there, as easeCuts() does] */
    const meets = (x, y, z) => {
      let V = 0, W = 0, U = 0;
      const j0 = Math.ceil((y - wide - Y0) / cell - 0.5), j1 = Math.floor((y + wide - Y0) / cell - 0.5), same = flat && pu && pu[2] <= z + 1e-6, lower = flat && pu && !same ? pu[2] : Infinity;          // (what a flat end has gone over, it does not meet again: down a ramp only what is lower now. Of others none of it may be over metal)
      if (around > z && (x - wide < min[0] || x + wide > max[0] || y - wide < min[1] || y + wide > max[1])) { V = W = U = 1; }
      for (let j = Math.max(0, j0); j <= Math.min(h - 1, j1); j++) {
        const Y = Y0 + (j + 0.5) * cell, dy = Y - y, half = Math.sqrt(Math.max(0, wide * wide - dy * dy)), i0 = Math.max(0, Math.ceil((x - half - X0) / cell - 0.5)), i1 = Math.min(w - 1, Math.floor((x + half - X0) / cell - 0.5));
        let [s0, s1] = [1, 0];
        if (same || lower < Infinity) { const d = wide * wide - (Y - pu[1]) ** 2; if (d > 0) { const l = Math.sqrt(d); s0 = Math.ceil((pu[0] - l - X0) / cell - 0.5); s1 = Math.floor((pu[0] + l - X0) / cell - 0.5); } }
        for (let i = i0; i <= i1; i++) {
          if (same && i >= s0 && i <= s1) { i = s1; continue; }
          if (tops[j * over + (i >> 3)] <= z + 1e-4) { i |= 7; continue; }
          const m = map[j * w + i];
          if (m <= z + 1e-4) continue;
          let to = z;
          if (ball || round) { const d = Math.max(0, hypot(X0 + (i + 0.5) * cell - x, dy) - E), s = ball ? d : Math.max(0, d - R + round), r = ball ? R : round; to = z + r - Math.sqrt(Math.max(0, r * r - s * s)); if (m <= to + 1e-4) continue; }
          V += m - to; W += (m - to) ** 2; const high = Math.min(m, top, i >= s0 && i <= s1 ? lower : Infinity); if (high > to) U += high - to;
        }
      }
      pu = [x, y, z];
      return [V * cell * cell, W * cell * cell, U * cell * cell];
    };
    /** and what is gone for certain when it has been here */
    const takes = (x, y, z) => {
      if (!flat || narrow <= E || z >= top + RAW) { pn = null; return; }
      const j0 = Math.max(0, Math.ceil((y - narrow - Y0) / cell - 0.5)), j1 = Math.min(h - 1, Math.floor((y + narrow - Y0) / cell - 0.5)), same = pn && pn[2] <= z && !ball && !round;
      for (let j = j0; j <= j1; j++) {
        const Y = Y0 + (j + 0.5) * cell, dy = Y - y, half = Math.sqrt(Math.max(0, narrow * narrow - dy * dy)), i0 = Math.max(0, Math.ceil((x - half - X0) / cell - 0.5)), i1 = Math.min(w - 1, Math.floor((x + half - X0) / cell - 0.5));
        let [s0, s1] = [1, 0];
        if (same) { const d = narrow * narrow - (Y - pn[1]) ** 2; if (d > 0) { const l = Math.sqrt(d); s0 = Math.ceil((pn[0] - l - X0) / cell - 0.5); s1 = Math.floor((pn[0] + l - X0) / cell - 0.5); } }
        for (let i = i0; i <= i1; i++) {
          if (i >= s0 && i <= s1) { i = s1; continue; }
          if (tops[j * over + (i >> 3)] <= z) { i |= 7; continue; }
          const q = j * w + i;
          if (!ball && !round && !(i & 7) && i + 7 <= i1) { for (let e = q + 7, c = q; c <= e; c++) if (map[c] > z) map[c] = z; tops[j * over + (i >> 3)] = z; i += 7; continue; }
          let to = z;
          if (ball || round) { const d = Math.min(R, hypot(X0 + (i + 0.5) * cell - x, dy) + less), s = ball ? d : Math.max(0, d - R + round), r = ball ? R : round; to = z + r - Math.sqrt(Math.max(0, r * r - s * s)); }
          if (map[q] > to) map[q] = to;
        }
      }
      pn = [x, y, z];
    };
    const end = () => { if (run && run.n) runs.push(run); run = null; tail = []; };
    (p.path || p.way).forEach((m) => {
      const way = wayOf(at, m), z = at[2], n = Math.max(1, Math.ceil(way.long / pace)), F = c.feed * (shares[m.f] || 1) * (m.s || 1);
      const level = Math.abs(way.b[2] - z) < 1e-9 && way.flat > 0;
      at = way.b;
      if (way.long < 1e-9) return;
      // (rapid moves: what they go through is clear anyway)
      if (!m.g) { end(); pu = null; pn = null; gone += way.long; return; }
      if (!run) { run = { from: gone, s: [], F: [], A: [], high: [], whole: [], n: 0, ends: [gone], down: [] }; pu = null; pn = null; }
      const slow = !light || !level || m.s < 1 || (z <= low + 1e-6 && !light.under);
      // (at a share of its feed: up to which one it may go there where the slot is shallow, and with how much of a load. 0: not here)
      const whole = full && !(m.s < 1) && ['slot', 'ramp'].includes(m.f) && way.flat > 0 ? Math.min(c.feed, full.usual) : 0, room = level ? ROOM : DOWN;
      for (let i = 1; i <= n; i++) {
        const [x, y, z1] = way.at(i / n), ds = way.long / n;
        const [V, W, U] = meets(x, y, z1);
        takes(x, y, z1);
        tail.push([V, W, ds, U]);
        let [sum, sq, s, due] = [0, 0, 0, 0];
        for (const q of tail) { sum += q[0]; sq += q[1]; s += q[2]; due += q[3]; }
        while (tail.length > 1 && s - tail[0][2] > bin) { const q = tail.shift(); sum -= q[0]; sq -= q[1]; s -= q[2]; due -= q[3]; }
        run.s.push(gone + way.long * i / n); run.F.push(F); run.n += 1; run.down.push(!way.flat);
        // (A: how much metal across its way, 0: none for certain, less: some, and no faster for it)
        const A = sum / Math.max(s, 0.6 * bin);
        run.A.push(!V ? 0 : slow || !(sum > 0) ? -1 : A); run.high.push(sum > 0 ? sq / sum : 0); run.whole.push(whole > F && sum > 0 ? Math.min(whole, full.most(Math.max(1e-9, due / Math.max(s, 0.6 * bin)), room)) : 0);
        if (light && sum > 0) peak = Math.max(peak, may1.load(A, F));
      }
      spend(n * 20);
      gone += way.long;
      run.ends.push(gone);
    });
    end();
    for (const r of runs) stretches({ ...r, to: r.A.map((A, i) => (!A ? fast : Math.max(r.whole[i], A < 0 ? r.F[i] : light.feed(A, r.high[i], r.F[i], Math.min(ROOM, p.most || peak))))) });
    return out;

    function stretches({ from: r0, s, F, to, n, ends, down }) {
      // back before metal comes: each place as slow as all that follow it within the lead, and as the one before it
      const may = new Float64Array(n);
      for (let k = n - 1, stack = []; k >= 0; k--) {
        const begins = k ? s[k - 1] : r0;
        while (stack.length && to[stack[stack.length - 1]] >= to[k]) stack.pop();
        stack.push(k);
        while (stack.length > 1 && (s[stack[0] - 1] ?? r0) > begins + lead) stack.shift();
        may[k] = Math.min(to[stack[0]], k ? to[k - 1] : Infinity);
      }
      // (from here on in steps: one feed as long as it can be)
      const step = (k) => { const q = may[k] / F[k]; if (may[k] >= fast) return 9; if (q < LEAST) return 0; return q < 1.5 ? 1 : 2; };
      for (let k = 0; k < n;) {
        const kind = step(k);
        let e = k + 1;
        while (e < n && step(e) === kind && Math.abs(F[e] - F[k]) < 1e-9 && down[e] === down[k]) e += 1;
        let [a, b] = [k ? s[k - 1] : r0, s[e - 1]], more = 0;
        // (from where a move ends to where one ends, if that is near: no move has to be cut in two for it)
        const next = ends.find((v) => v >= a - 1e-9), last = ends.findLast((v) => v <= b + 1e-9);
        if (next - a < TRIFLE) a = next; else more += 1;
        if (b - last < TRIFLE) b = last; else more += 1;
        if (kind && b - a >= (down[k] ? DROP : SHORT)) {
          let G = Infinity;
          for (let i = k; i < e; i++) G = Math.min(G, may[i]);
          // (no faster than it gets to with a little more than half of what the machine can, there and back)
          G = plain(Math.min(G, 60 * Math.sqrt((F[k] / 60) ** 2 + 0.6 * accel * (b - a))));
          if (G >= LEAST * F[k]) out.push({ p, c, order: found.length + out.length, from: a, to: b, feed: G, s: G / c.feed, light: kind < 9, won: wins(b - a, F[k], G, accel), letters: 10 + 26 * more });
        }
        k = e;
      }
    }
  }

  /** how low a path cuts */
  function lowest(p) { let low = Infinity, z = plan.clear; for (const q of p.path || p.way) { z = q.z ?? z; if (q.g) low = Math.min(low, z); } return low; }

  /**
   * What a cutter stands in this cut, and its feed for that: {usual: its feed where a tooth takes its usual chip, load(A: metal across its way, square inches, F: feed): in what it stands,
   * most(A, room: how much of that): its feed then}. null: its feed stays as it is, as for a tight size, or where somebody has typed one
   */
  function loads(c, D) {
    const face = c.kind === 'face', wide = FACES.includes(c.use);
    if (!(MILLS.includes(c.use) || (face && wide)) || c.use === 'ball' || c.close || c.mine || (c.plan && Math.abs(c.feed - c.plan[1]) > 1e-6) || !(c.rpm > 0)) return null;
    const teeth = (c.tool.profile || {}).flutes || 2, deep = Math.max(0, top - Math.min(...c.at.map((p) => p.z ?? top))), usual = speedsOf(o.mat, c.use === 'face' ? 'face' : 'mill', D, c.tool, o.limit, o.spindle, face ? 0 : deep), tooth = usual.tooth || o.mat.tooth * D;
    // (wide cutters for faces take a wide thin layer, not a slot: as load_along.js has it)
    const stands = (wide ? 0.07 * D * D : o.mat.deep * D * D * SHARES.slot) * tooth, power = powerAt(o.spindle, c.rpm) * o.mat.power, turns = c.rpm * teeth;
    return { usual: turns * tooth, load: (A, F) => Math.max(A * F / turns / stands, A * F / power), most: (A, room) => Math.min(room * stands * turns / A, room * power / A) };
  }

  /** May a cut's thin slices go faster, and how fast: null: not at all | {under: on its last level too, feed(A, high: how deep on the average, F: its feed now, most: no more load than that)} */
  function lightly(c, { usual, most: upTo }) {
    const D = c.tool.diameter;
    if (!CLEARS.includes(c.kind) || c.last) return null;
    // (another cut has to come after it that makes the walls. A top is faced layer by layer, and its last one is a floor)
    const after = cuts.slice(cuts.indexOf(c) + 1), of = ['pocket', 'rest'].includes(c.kind) ? after.some((q) => q.kind === 'walls' && q.of === c.of) : c.kind === 'face' ? true : c.kind === 'bulk' ? after.some((q) => q.kind === 'surface') : after.some((q) => q.kind === 'edge');
    if (!of) return null;
    return { under: c.kind === 'outline' || c.kind === 'trim' || c.kind === 'bulk' || !!(c.of && c.of.through),
      feed(A, high, F, most) {
        const x = Math.min(0.5, A / high / D), chip = Math.min(THIN, 1 / (2 * Math.sqrt(Math.max(1e-4, x * (1 - x)))));
        return Math.max(F, Math.min(usual * chip, upTo(A, most), fast, 60));
      } };
  }

  /** the path with its new feeds: a move is cut in two where one begins or ends in it, if that is more than a trifle from its end */
  function written(p, runs, clear) {
    const path = [];
    let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? clear] : [p.x, p.y, clear], gone = 0, k = 0;
    for (const m of p.path || p.way) {
      const way = wayOf(at, m), a = gone, b = gone + way.long, level = Math.abs(way.b[2] - at[2]) < 1e-9;
      at = way.b; gone = b;
      while (k < runs.length && runs[k].to <= a + 1e-9) k += 1;
      if (!m.g || way.long < 1e-9 || k >= runs.length || runs[k].from >= b - 1e-9) { path.push(m); continue; }
      const cutsAt = [];
      for (let i = k; i < runs.length && runs[i].from < b - 1e-9; i++) cutsAt.push([Math.max(a, runs[i].from), Math.min(b, runs[i].to), runs[i]]);
      // (a trifle is left at the feed it has)
      const trifle = 0.02, parts = [];
      let t = a;
      for (let [from, to, r] of cutsAt) {
        if (from > a && b - from < trifle) continue;
        if (from > a && from - t < 1e-9) from = t;
        if (to < b && to - Math.max(a, from) < trifle) continue;
        if (from > t + 1e-9) parts.push([from, null]);
        parts.push([to, r]); t = to;
      }
      if (!parts.length) { path.push(m); continue; }
      if (t < b - 1e-9) parts.push([b, null]);
      for (const [to, r] of parts) {
        const last = to >= b - 1e-9, [x, y, z] = last ? way.b : way.at((to - a) / way.long), q = { ...m };
        if (parts.length > 1) delete q.full;
        if (!last || m.x !== undefined) q.x = x;
        if (!last || m.y !== undefined) q.y = y;
        if (!level) q.z = z;
        if (r) { q.s = r.s / (((r.c.light ? r.c.light.shares : SHARES)[m.f]) || 1); }
        path.push(q);
      }
    }
    return path;
  }
}
