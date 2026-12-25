// check_ribs.mjs - does a cutter go down at rapid, or along, where a thin rib still stands? Or at a feed that is only meant for places where nothing is (part_quicken.js)? The program of a part's first side is cut in a map of heights with squares of 0.004 in, so that a rib a few
// thousandths wide is seen: check_sides.mjs, check_load.mjs and the kit's verify.mjs have squares of up to 0.02 in, and what is thinner falls between them.
//   node check_ribs.mjs STATIC FOLDER [NAME ...]      FOLDER/NAME/job.json as for check_load.mjs
//   TOOLS=tools.json: the tool table; BLOCK=1,0: from a block so much bigger on each side and on top (none under it); CELL=0.004
// Where each square is looked at is scattered: a rib along an axis would else fall between all of a row. Each move is stamped as the whole way that the cutter goes, not in steps. A rapid's cutter is 0.0005 in thinner on each side: it may touch a wall
// (RIM=0.002: as in the kit's verify.mjs). The feeds for the air are those that are not there when it is planned
// without them, on the same way. Corner rounding cutters, taps and T-slot cutters are left out.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { holdingsOf, movesOf, modules } from './check_load.mjs';
import { cutFree, sawnOut, wideAt } from './cut_free.mjs';

/** The lines of a program where it goes faster than another one that goes the very same way: planned with steady: 'slices', and with steady: true. Those are the feeds for the air */
export function fasterThan(steady, now, times = 1.1) {
  const lines = new Set(), chains = (text) => { const out = [[]]; movesOf(text, (a, b, q) => { const long = q.arc ? Math.hypot(q.arc.sweep * q.arc.r, b[2] - a[2]) : Math.hypot(...b.map((v, i) => v - a[i])); if (q.rapid) { if (out[out.length - 1].length) out.push([]); } else if (long > 1e-9) out[out.length - 1].push([long, q.feed, q.line]); }); return out.filter((c) => c.length); };
  const [was, is] = [chains(steady), chains(now)];
  if (was.length !== is.length) throw new Error(`not the same way: ${was.length} and ${is.length} stretches at feed`);
  was.forEach((c, n) => {
    const all = (l) => l.reduce((s, q) => s + q[0], 0), k = all(c) / all(is[n]);
    if (Math.abs(k - 1) > 0.02 && Math.abs(all(c) - all(is[n])) > 2e-3) throw new Error(`not the same way in stretch ${n}: ${all(c)} and ${all(is[n])}`);
    let [i, end, at] = [0, c[0][0], 0];
    for (const [long, feed, line] of is[n]) { const mid = (at + long / 2) * k; while (i < c.length - 1 && end < mid) { i += 1; end += c[i][0]; } if (feed > times * c[i][1]) lines.add(line); at += long; }
  });
  return lines;
}

/** quick(move): is this feed only for places where nothing is
 *  -> {worst: how high the metal is that a rapid move meets, at: [x, y, z, line, title], cells, quick: the same of moves at such a feed} */
export function ribsIn(gcode, block, tools, cell = 0.004, rim = 5e-4, quick = null, begin = null) {
  const byT = new Map(tools.map((t) => [t.tool, t])), [x0, y0] = block.min, nx = Math.ceil((block.max[0] - x0) / cell), ny = Math.ceil((block.max[1] - y0) / cell), map = new Float32Array(nx * ny).fill(block.max[2]), none = () => ({ worst: 0, at: null, cells: 0 }), out = { ...none(), quick: none() };
  // (the last squares of a row reach over the block's edge: nothing stands there)
  const xOf = (k, j) => x0 + (k + (0.5 + 0.7548777 * k + 0.5698403 * j) % 1) * cell, yOf = (k, j) => y0 + (j + (0.5 + 0.5698403 * k + 0.7548777 * j) % 1) * cell;
  for (let j = 0; j < ny; j += 1) for (let k = 0; k < nx; k += 1) if ((k === nx - 1 && xOf(k, j) > block.max[0]) || (j === ny - 1 && yOf(k, j) > block.max[1])) map[j * nx + k] = -Infinity;
  // (begin: how high the metal is from the top down at each place, 0: none. What was cut from the other side is open under that)
  const under = begin && new Float32Array(nx * ny);
  if (begin) for (let j = 0; j < ny; j += 1) for (let k = 0; k < nx; k += 1) { const c = j * nx + k, h = begin(xOf(k, j), yOf(k, j)); if (h > 0) under[c] = block.max[2] - h; else map[c] = -Infinity; }
  let was = null;                    // (where a flat cutter stood a step ago, no higher than now: in there is nothing left)
  const line = (a, b, q, s) => {
    if (Math.min(a[2], b[2]) >= block.max[2]) return;
    const R = Math.min(s.r - (q.free ? rim : 0), wideAt(s.p, s.r, block.max[2] - Math.min(a[2], b[2]))), into = q.rapid ? out : out.quick, l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / Math.max(0.02, s.r / 2)), l && !s.flat ? Math.ceil(Math.abs(b[2] - a[2]) / 5e-4) : 1), slant = s.flat && l > 0 && a[2] !== b[2];          // (down a ramp in steps of half a thousandth, or, a flat cutter, each square as low as it was when it was over it last)
    for (let i = 1; i <= n; i += 1) {
      const p = a.map((v, k) => v + (b[k] - v) * (i - 1) / n), e = a.map((v, k) => v + (b[k] - v) * i / n), low0 = l && !slant ? Math.max(p[2], e[2]) : Math.min(p[2], e[2]), dx = e[0] - p[0], dy = e[1] - p[1], ll = dx * dx + dy * dy, known = was && s.flat && was.z <= low0 ? was : null;
      for (let j = Math.max(0, Math.floor((Math.min(p[1], e[1]) - R - y0) / cell)); j < Math.min(ny, (Math.max(p[1], e[1]) + R - y0) / cell); j += 1) {
        // (the squares that are all inside of it, wherever in them they are looked at)
        const far = known ? Math.max(Math.abs(y0 + j * cell - known.y), Math.abs(y0 + (j + 1) * cell - known.y)) : 0, h = known && far < known.r ? Math.sqrt(known.r ** 2 - far * far) : 0, skip = h > cell ? Math.ceil((known.x - h - x0) / cell) : Infinity, on = h > cell ? Math.floor((known.x + h - x0) / cell) - 1 : 0;
        for (let k = Math.max(0, Math.floor((Math.min(p[0], e[0]) - R - x0) / cell)); k < Math.min(nx, (Math.max(p[0], e[0]) + R - x0) / cell); k += 1) {
          if (k >= skip && k <= on) { k = on; continue; }
          const c = j * nx + k;
          if (map[c] <= low0) continue;
          const x = xOf(k, j) - p[0], y = yOf(k, j) - p[1], u = ll ? Math.max(0, Math.min(1, (x * dx + y * dy) / ll)) : 0, d = Math.hypot(x - u * dx, y - u * dy);
          if (d > R) continue;
          let low = low0 + s.low(d);
          if (slant) { const L = Math.sqrt(ll), t = (x * dx + y * dy) / L, half = Math.sqrt(Math.max(0, R * R - (x * x + y * y - t * t))), go = e[2] < p[2] ? Math.min(L, t + half) : Math.max(0, t - half); low = p[2] + (e[2] - p[2]) * go / L; if (map[c] <= low) continue; }
          const off = map[c] - (under && under[c] > low ? under[c] : low);
          if (off <= 1e-4) { if (under && off <= 0 && low < map[c]) map[c] = low; continue; }
          if (q.free && off > 1e-3) { into.cells += 1; if (off > into.worst) { into.worst = off; into.at = [+(x + p[0]).toFixed(3), +(y + p[1]).toFixed(3), +low.toFixed(3), q.line, q.title]; } }
          map[c] = low;
        }
      }
      // (straight down or level: all of its circle is as low as this now)
      was = s.flat && (!l || a[2] === b[2]) ? { x: e[0], y: e[1], z: low0, r: R } : null;
    }
  };
  const shapes = new Map(), shapeOf = (n) => {
    if (!shapes.has(n)) { const t = byT.get(n), p = (t && t.profile) || {}, r = t ? t.diameter / 2 : 0, slope = p.tip_angle ? Math.tan(p.tip_angle * Math.PI / 360) : 0, tip = (p.tip_dia || 0) / 2; shapes.set(n, !r || p.shape === 'tslot' || (/\btap\b|round/i.test(t.comment || '') && !/\[DRILL\b/i.test(t.comment || '')) ? null : { r, p, flat: !(p.shape === 'ball' || slope || (p.shape === 'bull' && p.corner_radius)), low: p.shape === 'ball' ? (d) => r - Math.sqrt(Math.max(0, r * r - d * d)) : slope ? (d) => Math.max(0, d - tip) / slope : p.shape === 'bull' && p.corner_radius ? (d) => p.corner_radius - Math.sqrt(Math.max(0, p.corner_radius ** 2 - Math.max(0, d - r + p.corner_radius) ** 2)) : () => 0 }); }
    return shapes.get(n);
  };
  movesOf(gcode, (a, b, q) => {
    const s = shapeOf(q.tool);
    if (!s) return;
    q.free = q.rapid || !!(quick && quick(q));
    if (!q.arc) { line(a, b, q, s); return; }
    // (in chords no further than half a thousandth from the arc)
    const { cx, cy, r, a: from, sweep } = q.arc, n = Math.max(2, Math.ceil(Math.abs(sweep) / Math.min(0.5, Math.sqrt(8 * 5e-4 / Math.max(r, 1e-3)))));
    let last = a;
    for (let i = 1; i <= n; i += 1) { const w = from + sweep * i / n, e = i === n ? b : [cx + r * Math.cos(w), cy + r * Math.sin(w), a[2] + (b[2] - a[2]) * i / n]; line(last, e, q, s); last = e; }
  });
  return Object.assign(out, { map, nx, ny });
}

/** makeWhole()'s one program: the first holding, and each that has the part turned over from it, whose piece is what the first one left (its places right through, and what was sawn off).
 *  A holding with another side of the part up is left to check_load.mjs. -> [{holding, worst, at, cells}] */
export function ribsWhole(m, part, w, tools, cell0 = 0.004) {
  const { part: at, all } = holdingsOf(part, w), [h1] = all.programs, b = w.block, cell = Math.max(cell0, Math.sqrt((b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) / 1.6e7)), out = [], setup = (n) => at.setups[n];
  if (!h1) return out;
  const first = ribsIn(h1.program, b, tools, cell), { map, nx, ny } = first, low = b.min[2];
  out.push({ ...first, holding: h1.n });
  all.programs.slice(1).forEach((h, i) => {
    const { rows, shift } = m.turnBetween(part, setup(i + 1), setup(0));
    if (rows[2][2] > -0.5) return;
    const thick = Float32Array.from(map, (z) => Math.max(0, z - low));
    if (all.programs.slice(1, i + 2).some((q) => q.sawn)) cutFree(thick, { lo: [...b.min.slice(0, 2), 0], D: [cell, cell, 1], N: [nx, ny, 1], tri: m.skinOf(part, setup(0)).tri, ax: 2, tabs: true });
    // (the squares are looked at at scattered places: beside one that is empty it is not known to a hair where the metal begins)
    const high = (x, y) => { const k = Math.floor((x - b.min[0]) / cell), j = Math.floor((y - b.min[1]) / cell); let least = Infinity; for (let q = j - 1; q <= j + 1; q += 1) for (let p = k - 1; p <= k + 1; p += 1) { if (p < 0 || q < 0 || p >= nx || q >= ny || thick[q * nx + p] < 1e-3) return 0; least = Math.min(least, thick[q * nx + p]); } return least; };
    const inv = (p) => [0, 1, 2].map((a) => rows.reduce((n, r, e) => n + r[a] * (p[e] - shift[e]), 0)), [p, q] = [b.min, b.max].map(inv), mine = { min: p.map((v, a) => Math.min(v, q[a])), max: p.map((v, a) => Math.max(v, q[a])) };
    out.push({ ...ribsIn(h.program, mine, tools, cell, 5e-4, null, (x, y) => high(rows[0][0] * x + rows[0][1] * y + shift[0], rows[1][0] * x + rows[1][1] * y + shift[1])), holding: h.n });
  });
  return out.map(({ holding, worst, at: p, cells }) => ({ holding, worst, at: p, cells }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , STATIC, folder, ...names] = process.argv, S = pathToFileURL(path.resolve(STATIC)).href, m = await modules(S), { makeProgram } = await import(`${S}/planner/part_make.js`), { placePart } = await import(`${S}/planner/part_geom.js`);
  const table = process.env.TOOLS && JSON.parse(fs.readFileSync(process.env.TOOLS).toString()), more = process.env.BLOCK && process.env.BLOCK.split(',').map(Number);
  for (const name of names.length ? names : fs.readdirSync(folder).sort()) {
    const file = path.join(folder, name, 'job.json');
    if (!fs.existsSync(file)) continue;
    const t0 = performance.now(), { part, options = {} } = JSON.parse(fs.readFileSync(file).toString())[0], tools = (table || options.tools).map((t) => ({ ...t, comment: t.comment || '', profile: m.parseToolCommentProfile(t.comment || '', t.diameter) }));
    const { min, max } = placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds, block = more ? { min: [min[0] - more[0], min[1] - more[0], min[2]], max: [max[0] + more[0], max[1] + more[0], max[2] + more[1]] } : options.block || { min, max };
    try {
      const w = makeProgram(part, { ...options, tools, block, out: 'ngc', partial: true, steady: 'slices' });
      if (!w.ok) { console.log(`none ${name}: ${w.errors.join('; ').slice(0, 160)}`); continue; }
      const slow = makeProgram(part, { ...options, tools, block, out: 'ngc', partial: true, steady: true }), air = fasterThan(slow.program, w.program), r = ribsIn(w.program, block, tools, Math.max(Number(process.env.CELL) || 0.004, Math.sqrt((block.max[0] - block.min[0]) * (block.max[1] - block.min[1]) / 4e7)), Number(process.env.RIM) || 5e-4, (q) => air.has(q.line));
      if (r.quick.worst > 1e-3) console.log(`FAST ${name.padEnd(20)} at a feed for the air ${r.quick.worst.toFixed(3)} deep into metal, ${r.quick.cells} squares, at X${r.quick.at[0]} Y${r.quick.at[1]} Z${r.quick.at[2]}, line ${r.quick.at[3]}, ${r.quick.at[4]}`);
      console.log(`${r.worst > 1e-3 ? 'RIB ' : 'ok  '} ${name.padEnd(20)} ${w.cuts.length} cuts ${((performance.now() - t0) / 1000).toFixed(1)} s${r.at ? `: a rapid move goes ${r.worst.toFixed(3)} deep into metal, ${r.cells} squares, at X${r.at[0]} Y${r.at[1]} Z${r.at[2]}, line ${r.at[3]}, ${r.at[4]}` : ''}`);
    } catch (e) { console.log(`ERR  ${name}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); }
  }
}
