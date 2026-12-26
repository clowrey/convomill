// check_sides.mjs - all programs of a part, cut one after the other in a 3D model, and what comes out held against the part.
//   node check_sides.mjs STATIC FOLDER [NAME ...]      FOLDER/NAME/job.json: side_parts.py's, or any set of make_program.mjs jobs
//   TOOLS=tools.json: the tool table; CELL=0.0125: the size of a cell, inches; SHOW=1: the cuts of every program;
//   BLOCK=0.15,0.05,0.1: from a block that much bigger on each side, on top and underneath
//   WHOLE=1: the one program for all sides with a stop at every turn (makeWhole()) instead of a program for each side (makeAll())
//   PAGE=0.01: the program that the page makes (makeNeeded()), one holding or more, with all sharp edges broken that wide, inches; PAGE=0: as they are drawn. WITHOUT='outline,-Z outline': these cuts left out by hand
// The model knows nothing of the planner: it reads the G-code. A cell is gone when a tool has been there, from whichever side.
// A cutter that is wider than its neck (T-slot, key seat, dovetail) takes away only what its head goes through: what is over the head stays, and a neck that runs into it is a fault.
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { pathToFileURL } from 'node:url';
import { cutFree, sawnOut, wideAt } from './cut_free.mjs';

const K = 1 / 25.4;
/** the moves of a G-code program: each(x, y, z, x2, y2, z2, {rapid, tool, line, arc: {cx, cy, sweep, r} or null}), inches */
export function eachMove(gcode, each) {
  let [x, y, z, g, k, tool, skip, line] = [0, 0, 5, 0, 1, 0, false, 0];
  for (const raw of gcode.split('\n')) {
    line += 1;
    const t = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(t)) { skip = z >= 1; continue; }
    if (/^o\d+ else/.test(t)) { skip = !skip; continue; }
    if (/^o\d+ endif/.test(t)) { skip = false; continue; }
    if (skip) continue;
    const w = {};
    for (const [, a, v] of t.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else if (a === 'G' && +v === 21) k = K; else w[a] = +v; }
    if (w.T) tool = w.T;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) continue;
    const to = [w.X === undefined ? x : w.X * k, w.Y === undefined ? y : w.Y * k, w.Z === undefined ? z : w.Z * k];
    let arc = null;
    if (g > 1) {
      const cx = x + (w.I || 0) * k, cy = y + (w.J || 0) * k, a = Math.atan2(y - cy, x - cx);
      let sweep = Math.atan2(to[1] - cy, to[0] - cx) - a;
      if (g === 3) while (sweep < 1e-6) sweep += 2 * Math.PI; else while (sweep > -1e-6) sweep -= 2 * Math.PI;
      arc = { cx, cy, sweep, a, r: Math.hypot(x - cx, y - cy) };
    }
    each([x, y, z], to, { rapid: !g, tool, line, arc });
    [x, y, z] = to;
  }
}

/**
 * m: the planner's modules; part: the engine's; {programs, block}: makeAll()'s, in the order they are cut
 * -> {gouge: cells cut away more than one deep in the part, gougeAt, deep: how many cells deep, left: cells left on where no round corner of
 *     a cutter explains them, leftAt, corner: those that one does, rapid: how far a move at rapid went into metal, rapidAt, cell,
 *     neck: how high the metal is that a neck went through, neckAt, round: cells in inside corners where the cutter that a program says leaves its radius there does not get to}
 */
export function cutAll(m, part, { programs, block }, tools, { cell = 0.0125, keep = false } = {}) {
  const k = part.units === 'mm' ? K : 1, first = part.setups[0], frame = m.setupFrame(first, part.bounds);
  // the first program's block, in the model's own coordinates (inches)
  const back = (rows, zero, p) => [0, 1, 2].map((i) => rows.reduce((n, r, a) => n + r[i] * (p[a] + zero[a] * k), 0));
  const ends = [block.min, block.max].map((p) => back(frame.rows, frame.zero, p)), lo = ends[0].map((v, i) => Math.min(v, ends[1][i])), hi = ends[0].map((v, i) => Math.max(v, ends[1][i]));
  const N = lo.map((v, i) => Math.max(4, Math.round((hi[i] - v) / cell))), D = lo.map((v, i) => (hi[i] - v) / N[i]), at = (a, i) => lo[a] + (i + 0.5) * D[a], id = (i, j, l) => (l * N[1] + j) * N[0] + i;
  // the part: along every upright line the skin says where it goes in and out
  const want = new Uint8Array(N[0] * N[1] * N[2]), { tri } = m.skinOf(part, { face: '+Z', origin: 'model' }), rows = new Map();
  for (let t = 0; t < tri.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = tri.subarray(t, t + 9), d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-14) continue;
    const e = 1.7e-5;                 // no line goes right along an edge
    for (let j = Math.max(0, Math.floor((Math.min(ay, by, cy) - lo[1]) / D[1] - 1)); j < Math.min(N[1], (Math.max(ay, by, cy) - lo[1]) / D[1] + 1); j++) for (let i = Math.max(0, Math.floor((Math.min(ax, bx, cx) - lo[0]) / D[0] - 1)); i < Math.min(N[0], (Math.max(ax, bx, cx) - lo[0]) / D[0] + 1); i++) {
      const x = at(0, i) + e, y = at(1, j) + 1.3 * e, u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / d, w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
      if (u < 0 || w < 0 || u + w > 1) continue;
      const c = j * N[0] + i;
      if (!rows.has(c)) rows.set(c, []);
      rows.get(c).push(az + u * (bz - az) + w * (cz - az));
    }
  }
  for (const [c, zs] of rows) { zs.sort((a, b) => a - b); for (let q = 0; q + 1 < zs.length; q += 2) for (let l = Math.max(0, Math.ceil((zs[q] - lo[2]) / D[2] - 0.5)); l < N[2] && at(2, l) < zs[q + 1]; l++) want[l * N[0] * N[1] + c] = 1; }
  // threads are cut wider than the hole that is drawn, and a drill's point goes on below it
  const free = new Uint8Array(want.length);
  for (const t of keep ? [] : [...(part.threads || []), ...(part.reams || [])]) {
    const a = 'XYZ'.indexOf(t.face[1]), way = t.face[0] === '+' ? -1 : 1, r = (t.major || t.dia) / 2 * k + cell, deep = t.depth == null ? 1e9 : ((t.drill_depth || t.depth) + (t.drill || t.dia)) * k, [b, c] = [0, 1, 2].filter((q) => q !== a), p = t.at.map((v) => v * k);
    for (let q = 0; q < want.length; q++) { const ijk = [q % N[0], Math.floor(q / N[0]) % N[1], Math.floor(q / N[0] / N[1])], s = (at(a, ijk[a]) - p[a]) * way; if (s > -cell && s < deep && Math.hypot(at(b, ijk[b]) - p[b], at(c, ijk[c]) - p[c]) < r) free[q] = 1; }
  }

  // letters and lines are cut into the part on purpose, and are not in its shape: so wide and so deep as they were asked for, no more
  for (const e of keep ? [] : part.engravings || []) {
    const { rows: R } = m.setupFrame({ face: e.face, origin: 'model' }, part.bounds), ax = R.map((r) => [0, 1, 2].find((i) => Math.abs(r[i]) > 0.5)), sg = R.map((r, i) => Math.sign(r[ax[i]])), carved = e.kind === 'carve', near = (carved ? 0 : (e.wide || 0) / 2 * k) + 1.5 * cell, segs = [];
    for (const s of e.strokes) for (let i = 1; i < s.length; i++) {
      const [a, b] = [s[i - 1], s[i]].map((p) => [p[0] * k, p[1] * k]);
      if (s[i].length < 5) { segs.push([a, b]); continue; }
      const c = [s[i][2] * k, s[i][3] * k], r = Math.hypot(a[0] - c[0], a[1] - c[1]), w = Math.atan2(a[1] - c[1], a[0] - c[0]);
      let sweep = Math.atan2(b[1] - c[1], b[0] - c[0]) - w; if (s[i][4] > 0) while (sweep < 1e-9) sweep += 2 * Math.PI; else while (sweep > -1e-9) sweep -= 2 * Math.PI;
      for (let q = 0, last = a; q < 12; q++) { const v = w + sweep * (q + 1) / 12, next = [c[0] + r * Math.cos(v), c[1] + r * Math.sin(v)]; segs.push([last, next]); last = next; }
    }
    if (!segs.length) continue;
    const xs = segs.flat().map((p) => p[0]), ys = segs.flat().map((p) => p[1]), lo1 = [Math.min(...xs) - near, Math.min(...ys) - near], hi1 = [Math.max(...xs) + near, Math.max(...ys) + near], step = [1, N[0], N[0] * N[1]];
    for (let j = 0; j < N[ax[1]]; j++) { const y = sg[1] * at(ax[1], j); if (y < lo1[1] || y > hi1[1]) continue; for (let i = 0; i < N[ax[0]]; i++) {
      const x = sg[0] * at(ax[0], i); if (x < lo1[0] || x > hi1[0]) continue;
      let inside = false, d = Infinity;
      for (const [[ax1, ay], [bx, by]] of segs) { if (carved && (ay > y) !== (by > y) && x < ax1 + (y - ay) / (by - ay) * (bx - ax1)) inside = !inside; const l = (bx - ax1) ** 2 + (by - ay) ** 2, u = l ? Math.max(0, Math.min(1, ((x - ax1) * (bx - ax1) + (y - ay) * (by - ay)) / l)) : 0; d = Math.min(d, Math.hypot(ax1 + u * (bx - ax1) - x, ay + u * (by - ay) - y)); }
      if (inside || d < near) for (let l = 0; l < N[ax[2]]; l++) { const deep = e.z * k - sg[2] * at(ax[2], l); if (deep > -cell && deep < e.depth * k + 0.6 * cell) free[i * step[ax[0]] + j * step[ax[1]] + l * step[ax[2]]] = 1; }
    } }
  }

  const metal = new Uint8Array(want.length).fill(1), byT = new Map(tools.map((t) => [t.tool, t])), res = { gouge: 0, gougeAt: null, deep: 0, left: 0, leftAt: null, corner: 0, rapid: 0, rapidAt: null, neck: 0, neckAt: null, round: 0, cell };
  const free1 = (tabs) => cutFree(metal, { lo, D, N, tri, ax: [0, 1, 2].find((i) => Math.abs(frame.rows[2][i]) > 0.5), tabs });
  programs.forEach((prog, n) => {
    if (!prog.ok) return;
    if (prog.sawn && n) free1(true);
    const { rows: R, zero } = m.setupFrame({ face: prog.face, origin: (part.setups.find((s) => s.face === prog.face) || { origin: 'corner' }).origin }, part.bounds);
    // the model's cells as this program's columns: which of the model's axes its X, Y and Z are, and which way they run
    const ax = R.map((r) => [0, 1, 2].find((i) => Math.abs(r[i]) > 0.5)), sg = R.map((r, i) => Math.sign(r[ax[i]])), [W, H, L] = ax.map((a) => N[a]), step = [1, N[0], N[0] * N[1]];
    const place = (i, c) => sg[i] * at(ax[i], sg[i] > 0 ? c : N[ax[i]] - 1 - c) - zero[i] * k, X = Array.from({ length: W }, (_v, c) => place(0, c)), Y = Array.from({ length: H }, (_v, c) => place(1, c)), Z = Array.from({ length: L }, (_v, c) => place(2, c));
    const cellOf = (i, j, l) => [i, j, l].reduce((s, c, q) => s + step[ax[q]] * (sg[q] > 0 ? c : N[ax[q]] - 1 - c), 0);
    const [dx, dy, dz] = ax.map((a) => D[a]), top = Z[L - 1] + dz / 2, got = new Float32Array(W * H).fill(top);
    /** a head on a thinner neck: it takes away what it goes through itself; its neck needs room that is there already */
    const under = (px, py, pz, fast, line, tool, { R, H, rn, at: wide }, look) => {
      const e = 0.75 * Math.max(dx, dy), up = step[ax[2]] * sg[2], where = () => [prog.side, `T${tool}`, line, +px.toFixed(3), +py.toFixed(3), +pz.toFixed(3)], l0 = Math.max(0, Math.ceil((pz - Z[0]) / dz)), l1 = Math.min(L - 1, Math.ceil((pz + H - Z[0]) / dz) - 1);
      for (let j = Math.max(0, Math.ceil((py - R - Y[0]) / dy)); j < Y.length && Y[j] <= py + R; j++) for (let i = Math.max(0, Math.ceil((px - R - X[0]) / dx)); i < W && X[i] <= px + R; i++) {
        const d = Math.hypot(X[i] - px, Y[j] - py), c = j * W + i, low = cellOf(i, j, 0);
        if (d > R) continue;
        // (a wall that it only goes along, at rapid or with its neck, is no metal it goes through)
        for (let l = l0; l <= l1 && Z[l] < got[c]; l++) if (d <= wide(Z[l] - pz) - (fast ? e : 0) && metal[low + l * up]) {
          if (fast && Z[l] > pz + 0.6 * dz) { const deep = Math.min(Z[l] - pz, H); if (deep > res.rapid) { res.rapid = deep; res.rapidAt = where(); } }
          if (!look) metal[low + l * up] = 0;
        }
        if (look || d > rn - e) continue;
        for (let l = l1 + 1; l < L && Z[l] < got[c]; l++) if (metal[low + l * up]) { if (Z[l] - pz - H > res.neck) { res.neck = Z[l] - pz - H; res.neckAt = where(); } metal[low + l * up] = 0; }
      }
    };
    let was = null;                   // (where a flat cutter was a step ago, no higher than now: in there is nothing left to cut, and most of its circle is in there)
    const stamp = (px, py, pz, fast, line, tool, look = false) => {
      if (pz >= top) return;
      const q = byT.get(tool), p = q.profile, use = m.toolUse(q), r = q.diameter / 2, slope = p.tip_angle ? Math.tan(p.tip_angle * Math.PI / 360) : 0, tip = (p.tip_dia || 0) / 2, form = m.roundShape && m.roundShape(q.comment, q.diameter);
      if (use === 'tap' || use === 'threadmill') return;
      const reach = (form ? r : wideAt(p, r, top - pz)) - (fast ? 0.75 * Math.max(dx, dy) : 0), head = m.headOf && m.headOf({ ...q, use });
      if (head) { under(px, py, pz, fast, line, tool, head, look); return; }
      const plain = !form && !slope && p.shape !== 'ball' && p.shape !== 'bull', known = !look && plain && was && was.z <= pz ? was : null;
      for (let j = Math.max(0, Math.ceil((py - reach - Y[0]) / dy)); j < H && Y[j] <= py + reach; j++) {
        const h2 = known ? known.r ** 2 - (Y[j] - known.y) ** 2 : 0, h = h2 > 0 ? Math.sqrt(h2) - 1e-9 : 0, skip = h > dx ? Math.ceil((known.x - h - X[0]) / dx) : Infinity, on = h > dx ? Math.floor((known.x + h - X[0]) / dx) : 0;
        for (let i = Math.max(0, Math.ceil((px - reach - X[0]) / dx)); i < W && X[i] <= px + reach; i++) {
        if (i >= skip && i <= on) { i = on; continue; }
        const d = Math.hypot(X[i] - px, Y[j] - py);
        if (d > reach) continue;
        const low = form ? pz + m.roundOver(form, d) : p.shape === 'ball' ? pz + r - Math.sqrt(Math.max(0, r * r - d * d)) : p.shape === 'bull' ? pz + p.corner_radius - Math.sqrt(Math.max(0, p.corner_radius ** 2 - Math.max(0, d - r + p.corner_radius) ** 2)) : slope ? pz + Math.max(0, d - tip) / slope : pz, c = j * W + i;
        if (got[c] <= low) continue;
        // at rapid there must be nothing between where the tool goes and what is cut so far
        if (fast) for (let l = Math.min(L - 1, Math.floor((got[c] - Z[0]) / dz + 0.5) - 1); l >= 0 && Z[l] > low + 0.6 * dz; l--) if (metal[cellOf(i, j, l)]) { if (Z[l] - low > res.rapid) { res.rapid = Z[l] - low; res.rapidAt = [prog.side, `T${tool}`, line, +px.toFixed(3), +py.toFixed(3), +pz.toFixed(3)]; } break; }
        if (!look) got[c] = low;
        }
      }
      if (!look) was = plain ? { x: px, y: py, z: pz, r: reach } : null;
    };
    const pace = 0.8 * Math.min(dx, dy);
    eachMove(prog.program, (a, b, { rapid, tool, line, arc }) => {
      if (Math.min(a[2], b[2]) >= top) return;
      const long = arc ? Math.hypot(arc.sweep * arc.r, b[2] - a[2]) : Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), s = Math.max(arc ? 4 : 1, Math.ceil(long / pace));
      // (a rapid move is looked at as a whole before it takes anything away: in steps thinner than a cell it would go down through any metal and never find more than one step of it)
      for (const look of rapid ? [true, false] : [false]) for (let q = 1; q <= s; q++) { const f = q / s, z = a[2] + (b[2] - a[2]) * f; if (arc) stamp(arc.cx + arc.r * Math.cos(arc.a + arc.sweep * f), arc.cy + arc.r * Math.sin(arc.a + arc.sweep * f), z, false, line, tool); else stamp(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, z, rapid, line, tool, look); }
    });
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) for (let l = L - 1; l >= 0 && Z[l] > got[j * W + i]; l--) metal[cellOf(i, j, l)] = 0;
    res.after = n;
  });

  if (keep) return { ...res, model: { metal, N, lo, D } };          // (only to look at: tools/eyes/model.mjs)
  // (what no longer hangs on the part is no part of it; nor are the tabs or the skin that the program says it hangs by)
  const says = (w) => programs.some((p) => p.ok && w.test(p.program));
  free1(says(/^\(.*\bSKIN\b/im) ? 'skin' : says(/^\(.*\bTABS\b/im));
  const box = [0, 1, 2].map((a) => [Math.min(...['min', 'max'].map((e) => part.bounds[e][a])) * k, Math.max(...['min', 'max'].map((e) => part.bounds[e][a])) * k]);
  // the biggest cutter's radius that may stay in a corner: 1/4 in, on a small part less
  const R = Math.max(0.032, Math.min(0.25, 0.25 * Math.min(...box.map(([a, b]) => b - a)))), far = Math.ceil(R / cell) + 1, inside = (q, a) => q[a] >= 0 && q[a] < N[a], round = [];
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (a || b || c) round.push([a, b, c]);
  // where the part's sharp edges are to be broken, a small part's cells are finer than the chamfer: such a cell has air along two of the axes, together no further off than the chamfer is wide.
  // (a wall that is cut into has it along one)
  const broken = (part.broken || 0) * k, off = (p, a) => { let n = Infinity; for (const w of [-1, 1]) for (let s = 1; s * D[a] < broken + D[a]; s++) { const o = [...p]; o[a] += w * s; if (!inside(o, a) || !want[id(...o)]) { n = Math.min(n, (s - 0.5) * D[a]); break; } } return n; };
  const atEdge = (p) => { if (!broken) return false; const [one, two] = [0, 1, 2].map((a) => off(p, a)).sort((q, r) => q - r); return one + two < broken + 1.5 * cell; };
  const spots = [], rounds = saidRounds(programs, tools).map((q) => ({ ...q, far: roundIn(q) }));
  // what a round cutter leaves in a corner is thin, however long it is: a circle in it has 0.17 of the cutter's radius. A hole nobody made is not
  let thick = new Uint8Array(want.length);
  for (let q = 0; q < want.length; q++) thick[q] = metal[q] && !want[q] ? 1 : 0;
  for (let n = Math.ceil(0.18 * R / cell) + 1; n; n--) {
    const next = new Uint8Array(thick.length), [A, B] = [N[0], N[0] * N[1]];
    for (let l = 1; l < N[2] - 1; l++) for (let j = 1; j < N[1] - 1; j++) for (let i = 1; i < N[0] - 1; i++) { const c = id(i, j, l); next[c] = thick[c] & thick[c - 1] & thick[c + 1] & thick[c - A] & thick[c + A] & thick[c - B] & thick[c + B]; }
    thick = next;
  }
  for (let l = 0; l < N[2]; l++) for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++) {
    const c = id(i, j, l), p = [i, j, l];
    if (metal[c] === want[c] || free[c]) continue;
    const near = (v) => round.some(([a, b, q]) => { const o = [i + a, j + b, l + q]; return [0, 1, 2].every((e) => inside(o, e)) ? want[id(...o)] === v : v === 0; });
    const where = p.map((q, a) => +at(a, q).toFixed(3));
    if (want[c]) { if (near(0) || atEdge(p)) continue; res.gouge += 1; res.gougeAt ||= where; continue; }
    // what stands beside the part's own box falls away with its stock; under it, or on it, it does not
    if (near(1)) continue;
    const beside = [0, 1, 2].filter((a) => where[a] < box[a][0] || where[a] > box[a][1]);
    if (beside.length) { const up = [0, 1, 2].find((a) => Math.abs(frame.rows[2][a]) > 0.5); if (beside.length > 1 || beside[0] !== up) continue; }
    // in a round cutter's corner there are walls near by along two of the axes
    const walls = (p) => [0, 1, 2].filter((a) => inside(p, a) && [-1, 1].some((w) => { for (let s = 1; s <= far; s++) { const o = [...p]; o[a] += w * s; if (!inside(o, a)) return false; if (want[id(...o)]) return true; } return false; })).length;
    if (walls(p) > 1 || [0, 1, 2].some((a) => [-1, 1].some((w) => { const o = [...p]; o[a] += w; return inside(o, a) && !want[id(...o)] && walls(o) > 1; }))) { if (!thick[c]) { res.corner += 1; continue; } }
    // (a cutter that is bigger than that, and its program says that it leaves its radius: only where it really can't get to)
    if (rounds.some((q) => q.far(c))) { res.round += 1; continue; }
    res.left += 1;
    if (spots.length < 4000) spots.push(where);
  }
  if (spots.length) res.leftAt = spots[spots.length >> 1];
  return res;

  /** is this cell where a round cutter of radius r, upright on this side, can't get to for the part's walls? */
  function roundIn({ face, r }) {
    const a = 'XYZ'.indexOf(face[1]), [b, c] = [0, 1, 2].filter((q) => q !== a), step = [1, N[0], N[0] * N[1]], levels = new Map(), [w, h] = [N[b], N[c]];
    // how far it is to the nearest wall at one height, squared: along one axis and then along the other
    const line = (f, n, d) => { const out = new Float64Array(n), v = [], z = []; for (let q = 0; q < n; q++) { if (f[q] === Infinity) continue; let s = -Infinity; while (v.length) { const p = v[v.length - 1]; s = ((f[q] + (q * d) ** 2) - (f[p] + (p * d) ** 2)) / (2 * d * d * (q - p)); if (s > z[z.length - 1]) break; v.pop(); z.pop(); s = -Infinity; } v.push(q); z.push(s); } for (let q = 0, k = 0; q < n; q++) { if (!v.length) { out[q] = Infinity; continue; } while (k + 1 < v.length && z[k + 1] < q) k += 1; out[q] = ((q - v[k]) * d) ** 2 + f[v[k]]; } return out; };
    const off = (is) => { const g = new Float64Array(w * h); for (let j = 0; j < h; j++) g.set(line(Float64Array.from({ length: w }, (_v, i) => (is(j * w + i) ? 0 : Infinity)), w, D[b]), j * w); for (let i = 0; i < w; i++) { const col = line(Float64Array.from({ length: h }, (_v, j) => g[j * w + i]), h, D[c]); for (let j = 0; j < h; j++) g[j * w + i] = col[j]; } return g; };
    const give = 1.5 * Math.max(D[b], D[c]);
    return (cellNo) => {
      const p = [cellNo % N[0], Math.floor(cellNo / N[0]) % N[1], Math.floor(cellNo / N[0] / N[1])];
      if (!levels.has(p[a])) { const wall = off((q) => want[p[a] * step[a] + (q % w) * step[b] + Math.floor(q / w) * step[c]]); levels.set(p[a], off((q) => wall[q] >= (r - give / 3) ** 2)); }
      return levels.get(p[a])[p[c] * w + p[b]] > (r - give) ** 2;
    };
  }
}
/** the cutters that the programs say leave their radius in inside corners: [{face, r}] */
const saidRounds = (programs, tools) => programs.filter((p) => p.ok).flatMap((p) => [...new Set((p.warnings || []).map((w) => (/T(\d+) leaves its radius in the inside corners/.exec(w) || [])[1]).filter(Boolean))].map((n) => ({ face: p.face, r: (tools.find((t) => t.tool === Number(n)) || { diameter: 0 }).diameter / 2 })));
/** makeWhole()'s one program as cutAll() takes it, a program for each holding: {part: with their setups, all: {programs, block}} */
export function ofWhole(part, w) {
  const lines = w.program.split('\n'), mine = does(w), head = /^[^(]*\bG21\b/m.test(w.program) ? 'G21\n' : '';
  // (what it says of all of it is what counts, not what a holding says of itself)
  return { part: { ...part, setups: mine.map((h) => ({ name: h.setup, face: h.face, origin: h.origin })) },
    all: { block: w.block, ok: w.holdings.every((h) => h.ok), check: w.check, never: w.never || '', programs: mine.map((h) => ({ ok: true, cuts: (w.cuts || []).filter((c) => c.holding === h.n), side: h.side, face: h.face, sawn: sawnOut(h.say), warnings: h.left, program: head + lines.slice(h.lines[0].stop, h.lines[0].to).join('\n') })) } };
}

/** the same of what the page makes: makeNeeded()'s, which has no `holdings` when one of them does all of it */
export function ofNeeded(m, part, w) {
  if (w.holdings) return ofWhole(part, w);
  const [setup] = part.setups, { min, max } = m.placePart({ ...part, edges: [] }, setup, 'inch').bounds;
  return { part: { ...part, setups: [setup] }, all: { block: w.block || { min, max }, ok: w.ok, never: '', programs: [{ ...w, side: 'Top', face: setup.face, n: 1 }] } };
}
/** part and choices as PAGE and WITHOUT say */
export function asPage(part, options, env = process.env) {
  const out = (env.WITHOUT || '').split(',').map((k) => k.trim()).filter(Boolean);
  return [Number(env.PAGE) ? { ...part, broken: Number(env.PAGE) / (part.units === 'mm' ? K : 1) } : part, out.length ? { ...options, over: { ...options.over, ...Object.fromEntries(out.map((k) => [k, { skip: true }])) } } : options];
}

const does = (w) => w.holdings.filter((h) => h.ok && !h.fixture);
/** how big the cells are that a part is looked at with, inches */
export function cellFor(part) { const size = part.bounds.max.map((v, i) => (v - part.bounds.min[i]) * (part.units === 'mm' ? K : 1)); return Math.max(0.0025, Math.min(0.0125, Math.cbrt(size[0] * size[1] * size[2] / 5e6))); }
/** what cutAll() found, judged: {fine, stays: so many cells stay on, said: and the program says so, made: threads cut, threads: asked for, all: every holding could be made} */
export function verdict(part, all, r) {
  const made = all.programs.reduce((n, p) => n + (p.cuts || []).filter((c) => /^(TAP|THREAD MILL)/.test(c.title)).reduce((q, c) => q + c.count, 0), 0), threads = (part.threads || []).filter((t) => t.method !== 'hand_tap').length;
  const stays = r.left + r.round, said = stays > 0 && (!r.left || !!all.never || (all.check ? !all.check.done : all.programs.some((p) => p.warnings.some((w) => /stays uncut|Not made/.test(w)))));
  return { fine: all.ok && !r.gouge && (!stays || said) && r.rapid < 1.5 * r.cell && r.neck < 1.5 * r.cell && made === threads, stays, said, made, threads, all: all.ok };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  v8.setFlagsFromString('--no-maglev-osr');           // (the same program every time: make_program.mjs says why)
  const [, , STATIC, folder, ...names] = process.argv, S = pathToFileURL(path.resolve(STATIC)).href;
  const m = Object.assign({}, ...await Promise.all(['planner/part_make.js', 'planner/sides/part_whole.js', 'planner/grooves/part_undercut.js', 'planner/part_geom.js', 'planner/holes/part_holes.js', 'planner/part_cam.js', 'page/tools/tools.js', 'planner/tools/tool_forms.js'].map((f) => import(`${S.replace(/\/$/, '')}/${f}`))));
  const table = process.env.TOOLS && JSON.parse(fs.readFileSync(process.env.TOOLS).toString());
  let bad = 0;
  for (const name of names.length ? names : fs.readdirSync(folder)) {
    const file = path.join(folder, name, 'job.json');
    if (!fs.existsSync(file)) continue;
    const [job] = JSON.parse(fs.readFileSync(file).toString()), [part, options] = asPage(job.part, job.options), tools = (table || options.tools).map((t) => ({ ...t, comment: t.comment || '', profile: m.parseToolCommentProfile(t.comment, t.diameter) }));
    if (process.env.BLOCK) {
      const [s, t, u] = process.env.BLOCK.split(',').map(Number), b = m.placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds;
      options.block = { min: [b.min[0] - s, b.min[1] - s, b.min[2] - u], max: [b.max[0] + s, b.max[1] + s, b.max[2] + t] };
    }
    const t0 = performance.now();
    let all, r, error = '';
    try {
      const o = { ...options, tools, out: 'ngc', partial: true };
      let at = part;
      if (process.env.WHOLE || process.env.PAGE) {
        const w = process.env.PAGE ? m.makeNeeded(part, o) : m.makeWhole(part, o);
        if (!w.ok) throw new Error(w.errors.join('; '));
        ({ part: at, all } = ofNeeded(m, part, w));
        w.holdings ||= [];
        does(w).forEach((h, n) => Object.assign(all.programs[n], { stand: h.stand, block: h.box, errors: h.errors }));
        for (const h of w.holdings.filter((q) => !q.ok)) all.programs.push({ ok: false, side: h.side, face: h.face, cuts: [], warnings: h.left, errors: h.errors, stand: h.stand, block: h.box });
      } else all = m.makeAll(part, o);
      r = cutAll(m, at, all, tools, { cell: Number(process.env.CELL) || cellFor(part) });
    } catch (e) { error = e.stack.split('\n').slice(0, 3).join(' | '); }
    const { fine, said, made, threads } = error ? { fine: false } : verdict(part, all, r);
    if (!fine) bad += 1;
    console.log(`${fine ? (said ? 'said' : 'ok  ') : 'BAD '} ${name.padEnd(16)} ${error || `${all.programs.map((p) => `${p.side}${p.ok ? '' : '(none)'} ${p.cuts.length}`).join(', ')}${all.never ? ' + never' : ''} | gouge ${r.gouge}${r.gouge ? ` at ${r.gougeAt}` : ''} left ${r.left}${r.left ? ` at ${r.leftAt}` : ''} corners ${r.corner}${r.round ? ` said ${r.round}` : ''} rapid ${r.rapid.toFixed(3)}${r.rapid > 1.5 * r.cell ? ` ${r.rapidAt}` : ''}${r.neck > 1.5 * r.cell ? ` neck ${r.neck.toFixed(3)} ${r.neckAt}` : ''}${all.check ? ` | ${all.check.words}` : ''}${threads ? ` threads ${made}/${threads}` : ''} cell ${r.cell.toFixed(4)} ${((performance.now() - t0) / 1000).toFixed(1)} s`}`);
    if (process.env.SHOW) for (const p of all.programs) { console.log(`   ${p.side}: ${p.stand} block ${p.block.max.map((v, i) => (v - p.block.min[i]).toFixed(3)).join(' x ')}`); for (const c of p.cuts) console.log(`      ${c.count} x ${c.title}  T${c.tool} to Z${c.z.toFixed(3)}`); for (const w of [...p.errors.map((e) => `ERROR ${e}`), ...p.warnings]) console.log(`      ! ${w}`); }
  }
  console.log(bad ? `${bad} not right` : 'all right', '(said: something stays, and a program says so)');
}
