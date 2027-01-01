// check_load.mjs - would a machinist let this program run? Every move of the G-code is held against the metal as it stands at that moment, over all holdings:
// how much the cutter has to take, whether a tap has a hole to go into, what is cut in the air, and what is made twice.
//   node check_load.mjs STATIC FOLDER [NAME ...]      FOLDER/NAME/job.json as for check_sides.mjs (a part that needs one side only is held once)
//   PAGE=0.01, WITHOUT=...: the program that the page makes, as for check_sides.mjs
//   TOOLS=tools.json: the tool table; OUT=out.json: all that was found; DP=1: the conversational program, through LinuxCNC's own interpreter (dp_moves.py; run it with linuxcnc/get-linuxcnc/lcnc-env.sh);
//   ALL=1: the cuts too, with their minutes, their hardest moment, how long they cut nothing and how far an end mill goes straight down where most of what is under it is still metal
// It knows nothing of the planner's reasons. What it takes from it are its tables: what a material and a cutter stand (part_materials.js, speedsOf()).
//
// What it finds, `kind`:
//   heavy   a cutter takes more at once than it stands: how many times what it takes in a slot as deep as is allowed, at the feed that goes with it; or more than the spindle has
//           (a tap too: more than the spindle can turn)
//   deep    a slot as wide as the cutter, deeper than allowed, however slowly
//   plunge  a cutter that can't cut at its middle goes straight down into metal; packs: one that can, so deep in a hole as narrow as itself that the chips stay in there
//   solid   a tap, a reamer or a thread mill goes where there is no hole, or not deep enough; narrow, wide: the hole has not the size it needs
//   rapid   metal stands in the way of a rapid move (slivers along a wall are left to check_sides.mjs, which holds the shape against the part)
//   held    the program says that the part is sawn out of its frame, and more than tabs still holds it there
//   loose   the last metal between the part and the block round it goes, and nothing was left to hold them together: no tabs, and no stop to saw it out
//   neck    the neck of a T-slot or dovetail cutter goes where no slot has been cut for it, or the shank of a chamfer cutter goes against metal
//   air     a cut goes at feed where nothing is, for a long time; nothing: all of a cut finds nothing to cut
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { cutFree, sawnOut, wideAt } from './cut_free.mjs';
import { ofNeeded, asPage } from './check_sides.mjs';

const K = 1 / 25.4;
/** the moves of a G-code program with their feed, speed and the cut they belong to: each(from, to, {rapid, tool, line, feed, rpm, title, arc}), inches */
export function movesOf(gcode, each) {
  let [x, y, z, g, k, tool, skip, line, feed, rpm, title] = [0, 0, 5, 0, 1, 0, false, 0, 0, 0, ''];
  for (const raw of gcode.split('\n')) {
    line += 1;
    const said = /^\s*(?:N\d+\s*)?\((.+?)(?:: | - )\d+\)\s*$/.exec(raw);
    if (said) title = said[1];
    const t = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(t)) { skip = z >= 1; continue; }
    if (/^o\d+ else/.test(t)) { skip = !skip; continue; }
    if (/^o\d+ endif/.test(t)) { skip = false; continue; }
    if (skip) continue;
    const w = {};
    for (const [, a, v] of t.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else if (a === 'G' && +v === 21) k = K; else if (a === 'G' && +v === 20) k = 1; else w[a] = +v; }
    if (w.T !== undefined) tool = w.T;
    if (w.F !== undefined) feed = w.F * k;
    if (w.S !== undefined) rpm = w.S;
    if (w.G === 53 || !['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) continue;
    const to = [w.X === undefined ? x : w.X * k, w.Y === undefined ? y : w.Y * k, w.Z === undefined ? z : w.Z * k];
    let arc = null;
    if (g > 1) {
      const cx = x + (w.I || 0) * k, cy = y + (w.J || 0) * k, a = Math.atan2(y - cy, x - cx);
      let sweep = Math.atan2(to[1] - cy, to[0] - cx) - a;
      if (g === 3) while (sweep < 1e-6) sweep += 2 * Math.PI; else while (sweep > -1e-6) sweep -= 2 * Math.PI;
      arc = { cx, cy, sweep, a, r: Math.hypot(x - cx, y - cy) };
    }
    each([x, y, z], to, { rapid: !g, tool, line, feed, rpm, title, arc });
    [x, y, z] = to;
  }
}

const HARD = 1.7;        // so many times what a slot takes that is as deep as allowed: from there on a cut is too heavy
/**
 * m: the planner's modules; part: the engine's; {programs, block}: as cutAll() in check_sides.mjs has them, in the order they are cut
 * o: {material, spindle: {hp, full, low}, maxRpm, cell, within: [lo, hi] in the model's coordinates: only what is cut in there, with cells that fine}
 * -> {finds: [{kind, bad: how bad (1: just over the line), holding, side, tool, title, line, at: [x, y, z] in that holding, words}], the worst first, cuts: [{holding, tool, title, minutes, air, metal, most, straight: how far an end mill goes straight down, in one go, with metal under more than 0.7 of it, straightAt}]}
 */
export function checkLoad(m, part, { programs, block }, tools, o = {}) {
  const k = part.units === 'mm' ? K : 1, frame = m.setupFrame(part.setups[0], part.bounds), id = m.materialOf ? (m.MATERIALS[o.material] ? o.material : 'aluminum') : 'aluminum', mat = m.MATERIALS[id], spindle = m.cleanSpindle(o.spindle), limit = o.maxRpm || 3750;
  const back = (rows, zero, p) => [0, 1, 2].map((i) => rows.reduce((n, r, a) => n + r[i] * (p[a] + zero[a] * k), 0));
  const ends = [block.min, block.max].map((p) => back(frame.rows, frame.zero, p)), lo = ends[0].map((v, i) => Math.min(v, ends[1][i])), hi = ends[0].map((v, i) => Math.max(v, ends[1][i]));
  // (finer where thin cutters are at work, a thirtieth of them if the block is not too big for that: what they take from the side is only a few squares wide else, and comes out as up to twice of what it is)
  if (o.within) for (const a of [0, 1, 2]) { lo[a] = Math.max(lo[a], o.within[0][a]); hi[a] = Math.min(hi[a], o.within[1][a]); }
  const all1 = lo.reduce((n, v, i) => n * (hi[i] - v), 1), used = new Set((programs || []).flatMap((q) => [...String(q.program || '').matchAll(/^T(\d+)\b/gm)].map((t) => +t[1]))), thin = Math.min(1, ...tools.filter((t) => used.has(t.tool) && ['mill', 'rougher', 'bull'].includes(m.toolUse(t))).map((t) => t.diameter));
  const cell = o.cell || Math.max(0.004, Math.min(0.02, Math.cbrt(all1 / 1.6e7), Math.max(thin / 32, Math.cbrt(all1 / 6e7))));
  const N = lo.map((v, i) => Math.max(4, Math.round((hi[i] - v) / cell))), D = lo.map((v, i) => (hi[i] - v) / N[i]), at = (a, i) => lo[a] + (i + 0.5) * D[a];
  const metal = new Uint8Array(N[0] * N[1] * N[2]).fill(255), byT = new Map(tools.map((t) => [t.tool, t])), finds = [], cuts = [], sites = [];
  const live = programs.filter((p) => p.ok).map((prog) => ({ prog, frame: m.setupFrame({ face: prog.face, origin: (part.setups.find((s) => s.face === prog.face) || { origin: 'corner' }).origin }, part.bounds) }));
  // The places of taps, reamers and thread mills, in the model's own coordinates: there the metal is known on a far finer map, from this side and from the one opposite
  for (const { prog, frame: { rows, zero } } of live) movesOf(prog.program, (a, b, q) => {
    const t = byT.get(q.tool), use = t && m.toolUse(t);
    if (q.rapid || !['tap', 'ream', 'threadmill', 'boring'].includes(use) || (use === 'threadmill' && !q.arc)) return;
    const p = back(rows, zero, use === 'threadmill' ? [q.arc.cx, q.arc.cy, b[2]] : b), ax = [0, 1, 2].find((i) => Math.abs(rows[2][i]) > 0.5), [u, v] = [0, 1, 2].filter((i) => i !== ax), said = m.threadIn(q.title) || (use === 'tap' && m.threadIn(t.comment)) || null;
    const wide = Math.max(said ? said.major : 0, use === 'threadmill' ? 2 * q.arc.r + t.diameter : t.diameter) * (said && said.npt ? 1.4 : 1);
    if (sites.some((s) => s.ax === ax && Math.hypot(s.p[u] - p[u], s.p[v] - p[v]) < 2e-3 && s.wide >= wide)) return;
    const M = 48, h = 1.3 * wide / M;
    sites.push({ ax, u, v, p, wide, M, h, hi: new Float64Array(M * M).fill(hi[ax]), lo: new Float64Array(M * M).fill(lo[ax]) });
  });

  let tri = null;
  const skin = () => (tri ||= m.skinOf(part, { face: '+Z', origin: 'model' }).tri);
  live.forEach(({ prog, frame: { rows: R, zero } }, n) => {
    // (sawn out of its frame before this holding: that is not in the way any more, unless more than tabs holds it)
    if (prog.sawn && n) {
      const free = cutFree(metal, { full: 255, lo, D, N, tri: skin(), ax: [0, 1, 2].find((i) => Math.abs(live[0].frame.rows[2][i]) > 0.5), tabs: true });
      if (free.held) finds.push({ kind: 'held', bad: 1, long: 0, holding: prog.n || n + 1, side: prog.side, tool: 0, title: 'SAW IT OUT OF ITS BLOCK', line: 0, at: null, words: 'more than tabs still holds the part in its block' });
    }
    const ax = R.map((r) => [0, 1, 2].find((i) => Math.abs(r[i]) > 0.5)), sg = R.map((r, i) => Math.sign(r[ax[i]])), [W, H, L] = ax.map((a) => N[a]), step = [1, N[0], N[0] * N[1]];
    const X0 = sg[0] > 0 ? lo[ax[0]] - zero[0] * k : -hi[ax[0]] - zero[0] * k, Y0 = sg[1] > 0 ? lo[ax[1]] - zero[1] * k : -hi[ax[1]] - zero[1] * k, Z0 = sg[2] > 0 ? lo[ax[2]] - zero[2] * k : -hi[ax[2]] - zero[2] * k;
    const [dx, dy, dz] = ax.map((a) => D[a]), top = Z0 + L * dz, up = step[ax[2]] * sg[2], area = dx * dy;
    const base = (i, j) => [i, j, 0].reduce((s, c, q) => s + step[ax[q]] * (sg[q] > 0 ? c : N[ax[q]] - 1 - c), 0);
    // how much metal stands in each column under a height: `sum` where some of it was cut before from another side, else all of it
    // (each square is looked at at a place of its own in it, not in its middle: or a thin slice along a wall that lies between two rows of middles is never seen, or all at once)
    const got = new Float32Array(W * H).fill(top), sums = new Map(), jx = new Float32Array(W * H), jy = new Float32Array(W * H);
    for (let c = 0; c < W * H; c++) { const i = c % W, j = (c / W) | 0; jx[c] = X0 + (i + (0.5 + 0.7548777 * i + 0.5698403 * j) % 1) * dx; jy[c] = Y0 + (j + (0.5 + 0.5698403 * i + 0.7548777 * j) % 1) * dy; }
    const sumOf = (c) => { const b = base(c % W, (c / W) | 0), s = new Float32Array(L + 1); let whole = true; for (let l = 0; l < L; l++) { const v = metal[b + l * up]; if (v !== 255) whole = false; s[l + 1] = s[l] + v / 255 * dz; } return whole ? null : s; };
    for (let c = 0; c < W * H; c++) { const s = sumOf(c); if (s) { sums.set(c, s); let l = L; while (l > 0 && s[l] === s[l - 1]) l -= 1; got[c] = Z0 + l * dz; } }
    const under = (s, z) => { const f = Math.max(0, Math.min(L - 1e-6, (z - Z0) / dz)), l = f | 0; return s[l] + (s[l + 1] - s[l]) * (f - l); };
    const mine = sites.filter((s) => s.ax === ax[2]).map((s) => ({ ...s, x: sg[0] * s.p[ax[0]] - zero[0] * k, y: sg[1] * s.p[ax[1]] - zero[1] * k, tops: sg[2] > 0 ? s.hi : s.lo, site: s, cell: (i, j) => (ax[0] === s.u ? [sg[0] > 0 ? i : s.M - 1 - i, sg[1] > 0 ? j : s.M - 1 - j] : [sg[1] > 0 ? j : s.M - 1 - j, sg[0] > 0 ? i : s.M - 1 - i]) }));
    const zOf = (v) => sg[2] * v - zero[2] * k, vOf = (z) => sg[2] * (z + zero[2] * k);
    const crossed = live.slice(0, n).some((q) => Math.abs(q.frame.rows[2][ax[2]]) < 0.5);
    /** how high the metal stands at each place of a site's own map, in this holding: [[distance from its middle, height]] */
    const standing = (s) => {
      const out = [];
      for (let j = 0; j < s.M; j++) for (let i = 0; i < s.M; i++) {
        const [a, b] = s.cell(i, j), q = b * s.M + a, X = (i + 0.5 - s.M / 2) * s.h, Y = (j + 0.5 - s.M / 2) * s.h, d = Math.hypot(X, Y);
        if (d > s.wide * 0.64) continue;
        let z = zOf(s.tops[q]);
        const bottom = zOf((sg[2] > 0 ? s.site.lo : s.site.hi)[q]);
        if (z <= bottom + 1e-6) { out.push([d, -Infinity]); continue; }
        // (where it was opened crosswise, from yet another side)
        const ci = !crossed ? -1 : Math.floor((s.x + X - X0) / dx), cj = Math.floor((s.y + Y - Y0) / dy), sum = ci >= 0 && cj >= 0 && ci < W && cj < H ? sums.get(cj * W + ci) : null;
        if (sum && under(sum, z) - under(sum, bottom) < 0.2 * Math.min(z - bottom, 4 * dz)) z = -Infinity;
        out.push([d, z]);
      }
      return out;
    };

    const shapes = new Map(), shapeOf = (tool) => {
      if (!shapes.has(tool)) {
        const q = byT.get(tool);
        if (!q) { shapes.set(tool, null); return null; }
        const p = q.profile || {}, use = m.toolUse(q), r = q.diameter / 2, slope = p.tip_angle ? Math.tan(p.tip_angle * Math.PI / 360) : 0, tip = (p.tip_dia || 0) / 2, form = m.roundShape && m.roundShape(q.comment, q.diameter), head = m.headOf && m.headOf({ ...q, use });
        const low = form ? (d) => m.roundOver(form, d) : p.shape === 'ball' ? (d) => r - Math.sqrt(Math.max(0, r * r - d * d)) : p.shape === 'bull' ? (d) => p.corner_radius - Math.sqrt(Math.max(0, p.corner_radius ** 2 - Math.max(0, d - r + p.corner_radius) ** 2)) : slope ? (d) => Math.max(0, d - tip) / slope : () => 0;
        shapes.set(tool, { q, use, r, low, head, cone: use === 'chamfer' && slope && !form ? (r - tip) / slope : 0, wide: form || head ? () => r : (h) => wideAt(p, r, h), flat: p.shape === 'flat' || p.shape === 'bull', insert: use === 'insert' || use === 'face', limits: m.limitsOf ? m.limitsOf(q) : null });
      }
      return shapes.get(tool);
    };
    const res = [0, 0, 0, 0];                      // volume, volume × height, the highest; how high metal stands where a neck goes
    const stamp = (s, px, py, pz, way = null) => {
      res[0] = res[1] = res[2] = 0;
      if (s.use === 'tap' || s.use === 'threadmill') return;
      // (a reamer makes a hole of its own shape: what it finds has to be looked at before that, in inHole())
      if (s.use !== 'ream') inSites(s, px, py, pz);
      cutBlock(s, px, py, pz, way);
    };
    const inSites = ({ r, low, head }, px, py, pz) => {
      for (const t of mine) if (Math.hypot(t.x - px, t.y - py) < r + 0.7 * t.wide) for (let j = 0; j < t.M; j++) for (let i = 0; i < t.M; i++) {
        const d = Math.hypot(t.x + (i + 0.5 - t.M / 2) * t.h - px, t.y + (j + 0.5 - t.M / 2) * t.h - py);
        if (d > r || (head && d > head.rn)) continue;
        const [a, b] = t.cell(i, j), q = b * t.M + a, v = vOf(pz + low(d));
        if (sg[2] > 0 ? t.tops[q] > v : t.tops[q] < v) t.tops[q] = v;
      }
    };
    // (the cutter goes in steps, and between two of them there would stay ridges at its rim: a later lap of the same way would find those as high as all laps together, a load that no cutter has. So at
    //  feed all is cut, and counted, that the rim goes over from one step to the next. What rounded numbers leave, a hair outside of that, goes as well and is not counted: beside the way and behind it.
    //  Never the hair in front of it: that is what the next step takes, and where the moves are short, as along the teeth of a gear, a fifth of the metal went uncounted like that)
    const HAIR = 1.5e-4;
    /** from the last step to this one, as a line or as a piece of a circle: (x, y) -> how near the cutter's middle comes to it on its way; Infinity: it lies ahead */
    const between = (way, px, py) => {
      if (way.r) {
        const { cx, cy, r, w0, sweep } = way, turn = Math.sign(sweep), qx = cx + r * Math.cos(w0), qy = cy + r * Math.sin(w0);
        return (x, y) => { let w = (Math.atan2(y - cy, x - cx) - w0) * turn; w -= 2 * Math.PI * Math.floor(w / (2 * Math.PI)); return w <= Math.abs(sweep) ? Math.abs(Math.hypot(x - cx, y - cy) - r) : ((y - py) * (px - cx) - (x - px) * (py - cy)) * turn > 0 ? Infinity : Math.hypot(x - qx, y - qy); };
      }
      const ux = px - way.x, uy = py - way.y, L2 = ux * ux + uy * uy;
      if (L2 < 1e-16) return (x, y) => Math.hypot(x - px, y - py);
      return (x, y) => { const t = ((x - way.x) * ux + (y - way.y) * uy) / L2; return t > 1 ? Infinity : Math.hypot(x - way.x - Math.max(0, t) * ux, y - way.y - Math.max(0, t) * uy); };
    };
    const cutBlock = ({ r: full, low, head, wide, cone }, px, py, pz, way) => {
      const own = pz < top ? wide(top - pz) : full, near = way && !head && own >= full - 1e-9 && pz < top ? between(way, px, py) : null, r = near ? own + HAIR + Math.hypot(px - way.x, py - way.y) : own;
      res[3] = 0;
      if (pz >= top) return;
      const i0 = Math.max(0, Math.floor((px - r - X0) / dx)), i1 = Math.min(W - 1, Math.floor((px + r - X0) / dx)), j0 = Math.max(0, Math.floor((py - r - Y0) / dy)), j1 = Math.min(H - 1, Math.floor((py + r - Y0) / dy));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const c = j * W + i;
        if (got[c] <= pz) continue;
        let d = Math.hypot(jx[c] - px, jy[c] - py), z0 = pz, counts = true;
        if (d > own) { if (d > r || !near || (d = near(jx[c], jy[c])) > own + HAIR) continue; counts = d <= own; z0 = Math.max(pz, way.z); }
        if (head) {
          // (a head on a thin neck: what it goes through itself)
          const b = base(i, j), l0 = Math.max(0, Math.ceil((pz - Z0) / dz - 0.5)), l1 = Math.min(L - 1, Math.ceil((pz + head.H - Z0) / dz - 0.5) - 1);
          let h = 0;
          for (let l = l0; l <= l1 && Z0 + (l + 0.5) * dz < got[c]; l++) if (metal[b + l * up] && d <= head.at(Z0 + (l + 0.5) * dz - pz)) { h += metal[b + l * up] / 255 * dz; metal[b + l * up] = 0; }
          // (and what is over the head where the neck is: a slot that nobody has cut)
          if (d < head.rn - 0.7 * Math.max(dx, dy)) { let over = 0; for (let l = l1 + 2; l < L && Z0 + (l + 0.5) * dz < got[c]; l++) over += metal[b + l * up] / 255 * dz; if (over > res[3]) res[3] = over; }
          if (h > 0) { const s1 = sumOf(c); if (s1) sums.set(c, s1); res[0] += h * area; res[1] += h * h * area; if (h > res[2]) res[2] = h; }
          continue;
        }
        const z = Math.max(Z0, z0 + low(d));
        if (got[c] <= z) continue;
        // (over a pointed cutter's cone is its shank, which cuts nothing: what goes against that)
        if (cone && d < own - 0.7 * Math.max(dx, dy) && got[c] - pz - cone > res[3]) { const sum = sums.get(c), a = pz + cone, h = sum ? under(sum, got[c]) - under(sum, a) : got[c] - a; if (h > res[3]) res[3] = h; }
        const sum = sums.get(c), h = sum ? under(sum, got[c]) - under(sum, z) : got[c] - z;
        got[c] = z;
        if (h > 1e-6 && counts) { res[0] += h * area; res[1] += h * h * area; if (h > res[2]) res[2] = h; }
      }
    };
    /** how much of what is round the cutter, just beside it, stands higher than this */
    const walled = (px, py, r, z) => { let n = 0; for (let a = 0; a < 24; a++) { const i = Math.floor((px + (r * 1.06 + 0.6 * dx) * Math.cos(a * Math.PI / 12) - X0) / dx), j = Math.floor((py + (r * 1.06 + 0.6 * dy) * Math.sin(a * Math.PI / 12) - Y0) / dy); if (i >= 0 && j >= 0 && i < W && j < H && got[j * W + i] > z) n += 1; } return n / 24; };

    let cut = null, last = null, win = [], fast = { line: 0, v: 0 }, out = top, seen = new Map(), calm = { s: 0, t: 0, v: 0, h: 0 };
    const settle = () => { if (cut && calm.s > 0 && (calm.v <= 0 || (calm.v / calm.s < 0.001 * calm.h && calm.v / calm.s < 2e-4))) cut.quiet = (cut.quiet || 0) + calm.t; calm = { s: 0, t: 0, v: 0, h: 0 }; };
    const find = (kind, bad, q, p, words) => {
      const key = `${kind} ${cut.no}`, now = seen.get(key);
      // (all the places of what may only look like too much, a cutter's width apart, for a closer look)
      if (now && now.spots) { const s = now.spots.find((e) => Math.hypot(e.p[0] - p[0], e.p[1] - p[1]) < byT.get(q.tool).diameter); if (!s) now.spots.push({ p: [...p], bad }); else if (bad > s.bad) Object.assign(s, { p: [...p], bad }); }
      if (!now) { const f = { kind, bad, long: 0, holding: prog.n || n + 1, side: prog.side, tool: q.tool, title: q.title, line: q.line, at: p.map((v) => +v.toFixed(3)), words, ...(!o.within && ['heavy', 'deep'].includes(kind) ? { spots: [{ p: [...p], bad }] } : {}) }; seen.set(key, f); finds.push(f); return f; }
      if (bad > now.bad) Object.assign(now, { bad, line: q.line, at: p.map((v) => +v.toFixed(3)), words });
      return now;
    };
    const n3 = (v) => +v.toFixed(3);
    /** what the cutter took over the last bit of its way, held against what it stands */
    const weigh = (s, q, p, steep, span) => {
      let [V, VH, S, VF] = [0, 0, 0, 0];
      // (over just that much of its way, and of the oldest bit only what lies in it: over a whole bit more, what comes all at once in a corner came out a quarter too small)
      for (let i = win.length - 1; i >= 0 && S < span - 1e-9; i--) { const w = win[i], part = Math.min(1, (span - S) / w[2]); V += w[0] * part; VH += w[1] * part; S += w[2] * part; VF += w[0] * w[3] * part; }
      if (S <= 0 || V <= 0) return;
      const A = V / S, deep = VH / V, wide = Math.min(2 * s.r, A / deep), D1 = 2 * s.r, spin = q.rpm || 1000, teeth = (s.q.profile || {}).flutes || 2;
      const feed = VF / V, hp = A * feed / mat.power, has = m.powerAt(spindle, spin) / 0.65;           // (what the motor's plate says: the planner counts on 0.65 of that)
      if (hp > cut.hp) cut.hp = hp;
      if (hp > has * 1.02 && hp > 0.1 && s.use !== 'drill') find('heavy', hp / has, q, p, `takes ${n3(A)} sq in of metal at ${n3(feed)} in/min: ${hp.toFixed(1)} hp, and the spindle has ${has.toFixed(1)}`).long += win[win.length - 1][2];
      if (['undercut', 'dovetail'].includes(s.use)) { const u = m.speedsOf(mat, s.use, D1, s.q, limit, spindle), more = feed / spin / (u.feed / u.rpm); if (more > HARD) find('heavy', more, q, p, `goes ${n3(feed / spin)} in a turn: ${more.toFixed(1)} times what such a cutter stands`).long += win[win.length - 1][2]; }
      if (!['mill', 'rougher', 'bull', 'ball'].includes(s.use) || s.insert) return;
      const usual = m.speedsOf(mat, 'mill', D1, s.q, limit, spindle, Math.max(0, top - p[2])), wavy = s.use === 'rougher' ? 1.9 : 1, tooth = (usual.tooth || mat.tooth * D1), allowed = mat.deep * D1;
      if (steep) return;                         // (straight down it cuts with its end: `plunge` and `packs`)
      const bite = feed / (spin * teeth), load = A * bite / (allowed * D1 * 0.6 * tooth * wavy);
      if (load > cut.load) { cut.load = load; cut.most = { line: q.line, at: p.map(n3), deep: n3(deep), wide: n3(wide), feed: n3(feed) }; }
      if (load > HARD) find('heavy', load, q, p, `${n3(deep)} deep and ${n3(wide)} wide with a ${n3(D1)} cutter at ${n3(feed)} in/min: ${load.toFixed(1)} times what it stands in a slot`).long += win[win.length - 1][2];
      // (as long as nearly half the cutter without an end: less than that is the way into a corner)
      if (wide > 0.8 * D1 && deep > 1.6 * allowed * (wavy > 1 ? 1.5 : 1)) { cut.slot = (cut.slot || 0) + win[win.length - 1][2]; if (cut.slot > 0.4 * D1) find('deep', deep / allowed, q, p, `a slot ${n3(wide)} wide and ${n3(deep)} deep with a ${n3(D1)} cutter: ${n3(allowed)} is what it stands`).long += cut.slot; } else cut.slot = 0;
    };
    /** can the spindle turn this tap at its speed: what makers of taps reckon for a sharp one, against all that the motor's plate says. Where it stands still, the feed goes on and the tap breaks */
    const turnsTap = (s, q, p) => {
      const pitch = q.feed / (q.rpm || 1), needs = pitch * pitch * s.q.diameter * 396000 / mat.power / 8, has = m.powerAt(spindle, q.rpm) / 0.65 * 63025 / (q.rpm || 1);
      if (needs > 1.02 * has) find('heavy', needs / has, q, p, `turning this tap takes ${Math.round(needs)} inch-pounds, and the spindle has ${Math.round(has)} at ${Math.round(q.rpm)} rpm`).long += s.q.diameter;
    };
    /** a tap, a reamer or a thread mill at the end of its way down: is there a hole for it */
    const inHole = (s, q, p) => {
      const t = mine.find((e) => Math.hypot(e.x - (q.arc ? q.arc.cx : p[0]), e.y - (q.arc ? q.arc.cy : p[1])) < 3e-3);
      if (!t) return;
      const rows = standing(t), said = m.threadIn(q.title) || (s.use === 'tap' ? m.threadIn(s.q.comment) : null), declared = said && (part.threads || []).find((e) => String(e.thread || e.name || '').toUpperCase() === String(q.title).replace(/^(TAP|THREAD MILL) /, ''));
      const highest = (r) => rows.reduce((h, [d, z]) => (d <= r && z > h ? z : h), -Infinity), wideAt = (z) => 2 * Math.sqrt(rows.filter(([, h]) => h < z).length * t.h * t.h / Math.PI);
      if (s.use === 'threadmill') {
        // its body and its teeth's tips inside what is open: only the thread itself is cut
        const pitch = said ? said.pitch : 0.05, r = s.r - 0.75 * pitch;
        let over = 0;
        for (let j = 0; j < t.M; j++) for (let i = 0; i < t.M; i++) { const X = t.x + (i + 0.5 - t.M / 2) * t.h, Y = t.y + (j + 0.5 - t.M / 2) * t.h; if (Math.hypot(X - p[0], Y - p[1]) > r) continue; const e = rows.find(([d]) => Math.abs(d - Math.hypot(X - t.x, Y - t.y)) < t.h * 0.5); if (e && e[1] - p[2] > over) over = e[1] - p[2]; }
        if (over > 0.4 * pitch && over > 0.01) find('solid', 1 + over / pitch, q, p, `the thread mill's body goes ${n3(over)} deep into metal: its hole is not deep enough, or too narrow`);
        return;
      }
      const small = said ? (declared && declared.drill ? declared.drill * k : said.npt ? s.q.diameter * 0.8 : said.major - 1.3 * said.pitch) : s.q.diameter - 0.03 - 0.04 * s.q.diameter;
      const floor = highest(0.46 * small), room = said ? 0.5 * said.pitch : 0;
      if (floor > p[2] - room + 1e-3) find('solid', 1 + 10 * (floor - p[2] + room), q, p, floor > p[2] + 1e-3 ? `goes ${n3(floor - p[2])} deeper than the hole is at its full width: into solid metal` : `ends ${n3(p[2] - floor)} over the bottom of its hole: no room for its tip and the chips`);
      const w = wideAt(p[2] + (said ? 2 * said.pitch : 0.05));
      if (said && !said.npt && floor <= p[2] && w < said.major - 1.6 * said.pitch - 0.004) find('narrow', 2, q, p, `the hole is ${n3(w)} wide: a ${n3(said.major)} thread needs ${n3(said.major - 1.08 * said.pitch)}`);
      if (said && !said.npt && w > said.major - 0.45 * said.pitch && w < 1.2 * said.major) find('wide', 2, q, p, `the hole is ${n3(w)} wide: nothing of a ${n3(said.major)} thread is left`);
      if (!said && (w > s.q.diameter + 0.002 + 0.02 * s.q.diameter)) find('wide', 1.5, q, p, `the hole is ${n3(w)} wide before a ${n3(s.q.diameter)} reamer: nothing is left to ream`);
    };

    movesOf(prog.program, (a, b, q) => {
      const s = shapeOf(q.tool);
      if (!s) return;
      if (!cut || cut.title !== q.title || cut.tool !== q.tool) { settle(); cut = { no: cuts.length, holding: prog.n || n + 1, tool: q.tool, title: q.title, use: s.use, minutes: 0, air: 0, metal: 0, load: 0, hp: 0, most: null, down: 0, line: q.line }; cuts.push(cut); win = []; }
      const flat = q.arc ? Math.abs(q.arc.sweep) * q.arc.r : Math.hypot(b[0] - a[0], b[1] - a[1]), long = Math.hypot(flat, b[2] - a[2]);
      if (long < 1e-9) return;
      if (o.within) {          // (a look at one place: what goes by far from it is nothing to it)
        const c = q.arc ? [q.arc.cx, q.arc.cy, q.arc.r] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, flat / 2], e = c[2] + s.r + 2 * cell;
        if (c[0] + e < X0 || c[1] + e < Y0 || c[0] - e > X0 + W * dx || c[1] - e > Y0 + H * dy) { win = []; return; }
      }
      const steep = b[2] < a[2] && a[2] - b[2] > 0.5 * flat, pace = Math.max(0.6 * cell, Math.min(0.05 * s.r * 2, 0.05)), c = Math.max(q.arc ? Math.max(4, Math.ceil(Math.abs(q.arc.sweep) / 0.2)) : 1, Math.ceil(long / pace)), ds = long / c;
      if (q.rapid) { win = []; }
      const span = Math.max(0.15 * s.r * 2, 3 * cell, s.r * 2 < 10 * cell ? 10 * cell : 0);          // (for a cutter that is only a few squares wide one square is no measure: over a longer way)
      for (let i = 1; i <= c; i++) {
        const f = i / c, p = q.arc ? [q.arc.cx + q.arc.r * Math.cos(q.arc.a + q.arc.sweep * f), q.arc.cy + q.arc.r * Math.sin(q.arc.a + q.arc.sweep * f), a[2] + (b[2] - a[2]) * f] : a.map((v, e) => v + (b[e] - v) * f);
        const ring = !q.rapid && steep && s.use !== 'tap' ? walled(p[0], p[1], s.r, p[2] + 1.5 * s.r * 2) : 0;
        // (from where to where in this step; a rapid move only passes)
        const w0 = q.arc && q.arc.a + q.arc.sweep * (i - 1) / c, g = (i - 1) / c, from = q.arc ? [q.arc.cx + q.arc.r * Math.cos(w0), q.arc.cy + q.arc.r * Math.sin(w0)] : [a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g];
        stamp(s, ...p, q.rapid ? null : { x: from[0], y: from[1], z: a[2] + (b[2] - a[2]) * g, ...(q.arc && q.arc.r > 1e-9 ? { cx: q.arc.cx, cy: q.arc.cy, r: q.arc.r, w0, sweep: q.arc.sweep / c } : {}) });
        cut.metal += res[0];
        if (q.rapid) { out = Math.max(p[2], -1e9); if (q.line !== fast.line) fast = { line: q.line, v: 0 }; fast.v += res[0]; if (res[0] > 0 && fast.v > 1e-4 + 0.003 * s.r * s.r) find('rapid', 1 + fast.v / (0.01 * s.r * s.r), q, p, `a rapid move takes ${fast.v.toFixed(4)} cubic inches of metal with it`); continue; }
        if (q.feed > 0) { cut.minutes += ds / q.feed; }
        // (over a third of an inch of its way it takes less than a thousandth from the side, or from the top: it only rubs)
        calm.s += ds; calm.t += ds / Math.max(q.feed, 1e-9); calm.v += res[0]; calm.h = Math.max(calm.h, res[2]);
        if (calm.s > 0.33) settle();
        win.push([steep ? 0 : res[0], steep ? 0 : res[1], ds, q.feed]);         // (each bit at the feed it was cut at: it may have gone slower through the last of them)
        let S = win.reduce((v, w) => v + w[2], 0);
        while (win.length > 1 && S - win[0][2] > span) S -= win.shift()[2];
        if (steep && res[0] > 0) { const hp = res[0] / ds * q.feed / mat.power, has = m.powerAt(spindle, q.rpm || 1000) / 0.65; if (hp > cut.hp) cut.hp = hp; if (hp > has * 1.3 && hp > 0.1 && s.use !== 'drill') find('heavy', hp / has, q, p, `goes down through metal with ${hp.toFixed(1)} hp, and the spindle has ${has.toFixed(1)}`).long += ds; }
        if (res[0] > 0 && S > 0.9 * span) weigh(s, q, p, steep, span);
        if (res[3] > 0.02) find('neck', 1 + res[3] / (2 * s.r), q, p, s.cone ? `its shank goes against metal that stands ${n3(res[3])} higher than its edges go` : `its neck goes through ${n3(res[3])} of metal that nobody has cut`).long += ds;
        if (steep && res[0] > 0 && s.use === 'drill') { const u = m.speedsOf(mat, 'drill', 2 * s.r, s.q, limit, spindle), more = Math.max(q.feed / (q.rpm || 1000) / (u.feed / u.rpm), (q.rpm || 0) / u.rpm); if (more > HARD) find('heavy', more, q, p, `drills at ${n3(q.feed)} in/min and ${q.rpm} rpm: ${more.toFixed(1)} times what such a drill stands`).long += ds; }
        if (steep && res[0] > 0 && s.use !== 'tap') {
          const share = res[0] / ds * (long / Math.max(1e-9, a[2] - b[2])) / (Math.PI * s.r * s.r);
          if (s.insert && !(s.q.profile && s.q.profile.center) && share > 0.12 && a[2] - b[2] > 0.02 && (!s.limits || flat < 1e-6)) find('plunge', 3, q, p, `goes straight down into metal, and nothing cuts at its middle`).long += ds;
          // (straight, not down a ramp: what a planner has to do only where nothing else goes)
          if (['mill', 'rougher', 'bull'].includes(s.use) && flat < 1e-6 && share > 0.7) { if (cut.goes !== q.line) { cut.goes = q.line; cut.sunk = 0; } cut.sunk += ds; if (cut.sunk > (cut.straight || 0)) { cut.straight = cut.sunk; cut.straightAt = [q.line, ...p.map(n3), n3(share)]; } }
          if (['mill', 'rougher', 'bull', 'ball'].includes(s.use) && share > 0.45) { cut.down += ds; if (ring > 0.85 && cut.since - p[2] > 1.2 * s.r * 2) find('packs', (cut.since - p[2]) / (s.r * 2), q, p, `${n3(cut.since - p[2])} straight down in a hole as narrow as itself without coming out: ${((cut.since - p[2]) / (s.r * 2)).toFixed(1)} times its diameter, and no room for the chips`).long += ds; }
          if (s.use === 'drill' && cut.since - p[2] > 5 * s.r * 2 && ring > 0.85) find('packs', (cut.since - p[2]) / (s.r * 10), q, p, `drills ${n3(cut.since - p[2])} in one stroke: ${((cut.since - p[2]) / (s.r * 2)).toFixed(1)} times its diameter`).long += ds;
        }
        // out of the hole: the chips can fall
        if (cut.since === undefined || walled(p[0], p[1], s.r, p[2]) < 0.6) cut.since = p[2];
      }
      if (!q.rapid && s.use === 'tap' && b[2] < a[2]) turnsTap(s, q, b);
      if (!q.rapid && ['tap', 'ream', 'boring'].includes(s.use) && b[2] < a[2]) { inHole(s, q, b); if (s.use === 'ream') inSites(s, ...b); }
      if (!q.rapid && s.use === 'threadmill' && q.arc) inHole(s, q, b);
      if (q.rapid && b[2] > a[2]) cut.since = undefined;
      last = b;
    });
    settle();
    // what is gone after this holding is gone for the next ones
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const g = got[j * W + i], b = base(i, j); if (g >= top) continue; const f = (g - Z0) / dz, l = Math.max(0, Math.floor(f)); if (l < L) metal[b + l * up] = Math.round(metal[b + l * up] * Math.max(0, f - l)); for (let e = l + 1; e < L; e++) metal[b + e * up] = 0; }
    // (a holding where it is bolted down or clamped through its own holes holds the part itself)
    if (!o.within && part.faces) { const free = cutFree(metal, { full: 255, lo, D, N, tri: skin(), ax: ax[2] }); if (free.ring > 0.01 && !prog.holds) finds.push({ kind: 'loose', bad: 1 + 10 * free.ring, long: 0, holding: prog.n || n + 1, side: prog.side, tool: 0, title: 'AT ITS END', line: 0, at: null, words: `${free.ring.toFixed(2)} cubic inches of the block come off the part all at once, and only one of the two is held` }); }
  });

  for (const [no, c] of cuts.entries()) {
    const quiet = c.quiet || 0, small = ['tap', 'threadmill', 'chamfer', 'engrave', 'ream', 'probe', 'round', 'ball', 'dovetail', 'undercut'].includes(c.use);
    c.air = quiet;
    // (not the way from the tool change to its first cut, which still goes by the last one's name)
    if (!c.minutes && c.title && !(no && cuts[no - 1].title === c.title) && ['mill', 'rougher', 'bull', 'ball', 'face', 'insert'].includes(c.use)) { finds.push({ holding: c.holding, tool: c.tool, title: c.title, line: c.line, at: null, long: 0, kind: 'nothing', bad: 1, words: 'it has a name and no cut: what it was for stays on the part' }); continue; }
    if (c.minutes < 0.02 || c.use === 'tap' || c.use === 'threadmill') continue;
    const base = { holding: c.holding, tool: c.tool, title: c.title, line: c.line, at: null, long: 0 };
    if (!(c.metal > 1e-7) && !['chamfer', 'engrave', 'round', 'ream', 'probe'].includes(c.use)) finds.push({ ...base, kind: 'nothing', bad: 1 + c.minutes, words: `all of it finds nothing to cut: ${c.minutes.toFixed(2)} minutes` });
    else if (!small && quiet > 0.3 && quiet > 0.5 * c.minutes) finds.push({ ...base, kind: 'air', bad: 1 + quiet / 2, words: `${quiet.toFixed(2)} of its ${c.minutes.toFixed(2)} minutes are in the air` });
  }
  // (one moment's peak where two ways cross is no cut that is too heavy. A closer look at one place does not judge that: the whole program has shown it to be long enough, and here is only a bit of it)
  const cellLong = 2.5 * cell, D0 = (f) => byT.get(f.tool).diameter;
  let kept = finds.filter((f) => o.within || !['heavy', 'deep'].includes(f.kind) || f.long > Math.max(cellLong, 0.15 * D0(f)));
  // (what a thin cutter takes from the side is only two or three squares wide in a big block, and squares that big find up to half as much again: where it looks too much it is looked at once more, round
  //  the worst of those places alone and with squares fine enough: 48 to the cutter. With 24, in the corners between the teeth of a gear, it still came to 2.0 where 1.35 is true)
  if (!o.within) for (const f of kept.filter((q) => q.spots && D0(q) < 48 * 0.7 * cell && ['mill', 'rougher', 'bull', 'ball'].includes(m.toolUse(byT.get(q.tool))))) {
    const { frame: { rows, zero } } = live.find((q, n) => (q.prog.n || n + 1) === f.holding), up = [0, 1, 2].find((i) => Math.abs(rows[2][i]) > 0.5), D1 = D0(f);
    let worst = null;
    for (const { p } of f.spots.sort((a, b) => b.bad - a.bad).slice(0, 8)) {
      const at1 = back(rows, zero, p), box = [-1, 1].map((e) => at1.map((v, a) => (a === up ? (e < 0 ? lo : hi)[a] : v + e * 1.6 * D1))), size = box[0].reduce((n, v, a) => n * (Math.min(hi[a], box[1][a]) - Math.max(lo[a], v)), 1), fine = Math.max(D1 / 48, Math.cbrt(size / 3e7));
      // (hardly finer: then it is left as it was found)
      if (!(size > 0) || fine > 0.7 * cell) { worst = f; break; }
      const again = checkLoad(m, part, { programs, block }, tools, { ...o, cell: fine, within: box }).finds.find((q) => q.kind === f.kind && q.holding === f.holding && q.tool === f.tool && q.title === f.title);
      if (again && (!worst || again.bad > worst.bad)) worst = again;
    }
    if (!worst) f.gone = true; else if (worst !== f) Object.assign(f, worst);
  }
  for (const f of finds) delete f.spots;
  kept = kept.filter((f) => !f.gone);
  return { finds: kept.sort((a, b) => WORST.indexOf(a.kind) - WORST.indexOf(b.kind) || b.bad - a.bad), cuts, cell };
}
const WORST = ['rapid', 'solid', 'neck', 'plunge', 'loose', 'held', 'heavy', 'deep', 'narrow', 'wide', 'packs', 'nothing', 'air'];

/** makeWhole()'s one program as checkLoad() takes it. text: its moves as LinuxCNC's interpreter gives them, for a conversational one */
export function holdingsOf(part, w, text = null) {
  const mine = w.holdings.filter((h) => h.ok && !h.fixture), lines = (text || w.program).split('\n'), head = !text && /^[^(]*\bG21\b/m.test(w.program) ? 'G21\n' : '';
  const starts = text ? w.holdings.filter((h) => h.ok).map((_h, i) => (i ? lines.findIndex((l) => new RegExp(`^\\(HOLDING ${i + 1} OF`).test(l)) : 0)) : [];
  const own = (h) => { if (!text) return lines.slice(h.lines[0].stop, h.lines[0].to); const i = w.holdings.filter((q) => q.ok).indexOf(h); return lines.slice(starts[i], starts[i + 1] ?? lines.length); };
  return { part: { ...part, setups: mine.map((h) => ({ name: h.setup, face: h.face, origin: h.origin })) }, all: { block: w.block, programs: mine.map((h) => ({ ok: true, n: h.n, side: h.side, face: h.face, sawn: sawnOut(h.say), holds: !!h.how && h.how.kind === 'bolted', program: head + own(h).join('\n') })) } };
}
const MODULES = ['planner/part_make.js', 'planner/part_program.js', 'planner/sides/part_whole.js', 'planner/grooves/part_undercut.js', 'planner/part_geom.js', 'planner/holes/part_holes.js', 'planner/part_cam.js', 'planner/speeds-and-feeds/part_materials.js', 'planner/tools/part_inserts.js', 'page/tools/tools.js', 'planner/tools/tool_forms.js'];
export const modules = async (S) => Object.assign({}, ...await Promise.all(MODULES.map((f) => import(`${S.replace(/\/$/, '')}/${f}`))));
/** plans a part from all sides and checks its program */
export function checkPart(m, part, options, { dp = null, cell, made = null, page = false } = {}) {
  const w = made || (page ? m.makeNeeded : m.makeWhole)(part, { ...options, out: dp ? 'dp' : 'ngc', partial: true });
  if (!w.ok) return { made: w, finds: [], cuts: [], error: w.errors.join('; ') };
  const { part: at, all } = w.holdings ? holdingsOf(part, w, dp && dp(w.program)) : ofNeeded(m, part, dp ? { ...w, program: dp(w.program) } : w);
  return { made: w, ...checkLoad(m, at, all, options.tools, { material: options.material, spindle: options.spindle, maxRpm: options.maxRpm, cell }) };
}
export const wordsOf = (f) => `${f.kind.padEnd(7)} ${f.bad.toFixed(1).padStart(5)}  H${f.holding} T${f.tool} ${f.title}, line ${f.line}${f.at ? ` at ${f.at.join(' ')}` : ''}: ${f.words}`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  v8.setFlagsFromString('--no-maglev-osr');
  const [, , STATIC, folder, ...names] = process.argv, m = await modules(pathToFileURL(path.resolve(STATIC)).href), here = path.dirname(fileURLToPath(import.meta.url));
  const table = process.env.TOOLS && JSON.parse(fs.readFileSync(process.env.TOOLS).toString()), all = {};
  const dp = process.env.DP ? (text) => execFileSync('python3', ['-B', path.join(here, 'dp_moves.py')], { input: text, maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'inherit'] }).toString() : null;
  for (const name of names.length ? names : fs.readdirSync(folder).sort()) {
    const file = fs.existsSync(folder) && fs.statSync(folder).isDirectory() ? path.join(folder, name, 'job.json') : folder;
    if (!fs.existsSync(file)) continue;
    const [job] = JSON.parse(fs.readFileSync(file).toString()), [part, options] = asPage(job.part, job.options || {}), tools = (table || options.tools).map((t) => ({ ...t, comment: t.comment || '', profile: m.parseToolCommentProfile(t.comment || '', t.diameter) }));
    const t0 = performance.now();
    let r;
    // KEEP=folder: the programs are kept there, so that they are not planned again
    const kept = process.env.KEEP && path.join(process.env.KEEP, `${name}.json`), made = kept && fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept).toString()) : null;
    try { r = checkPart(m, part, { ...options, tools }, { dp, made, page: !!process.env.PAGE, cell: Number(process.env.CELL) || undefined }); if (kept && !made) { const { cutBy, ...w } = r.made; fs.mkdirSync(process.env.KEEP, { recursive: true }); fs.writeFileSync(kept, JSON.stringify(w)); } } catch (e) { r = { finds: [], cuts: [], error: e.stack.split('\n').slice(0, 4).join(' | ') }; }
    all[name] = { finds: r.finds, cuts: r.cuts, error: r.error, minutes: r.cuts.reduce((n, c) => n + c.minutes, 0) };
    console.log(`${r.error ? 'ERR ' : r.finds.length ? 'BAD ' : 'ok  '} ${name.padEnd(20)} ${r.error || `${r.cuts.length} cuts, ${all[name].minutes.toFixed(1)} min`} ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    for (const f of r.finds) console.log(`     ${wordsOf(f)}`);
    if (process.env.ALL) for (const c of r.cuts) console.log(`       H${c.holding} T${c.tool} ${c.title}: ${c.minutes.toFixed(2)} min, ${(c.air || 0).toFixed(2)} in the air, ${c.metal.toFixed(4)} cu in, load ${c.load.toFixed(2)}${c.most ? ` ${JSON.stringify(c.most)}` : ''}, ${c.hp.toFixed(2)} hp${c.straight ? `, ${c.straight.toFixed(3)} straight down, line ${c.straightAt.join(' ')}` : ''}`);
  }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(all));
}
