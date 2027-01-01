// part_check.js - what a plan leaves uncut. Its cuts are made in a map of heights, as seen from above, and that is held
// against the finished part: whatever the planner knew or didn't know, metal that stays is found and named.
// Lengths are inches in the setup's program coordinates. No page and no GPU here.
import { viewOf, follow, steps } from '../pockets/part_pockets.js';
import { outsideCells } from '../part_geom.js';
import { distances, alone } from '../surfaces/part_surface.js';
import { spend } from '../part_effort.js';
import { Sum, Shelf } from '../part_shelf.js';
import { roundOver } from '../tools/tool_forms.js';
import { Tops } from './tops.js';
import { hypot } from '../length.js';

const TOL = 0.004;

/** cuts made in a map of heights. v: its {nx, ny, cx, cy, X0, Y0}; at: [{path, start: where the tool is before it}] or places.
 *  shelf: what each cut takes down to is kept there, by its shape and all of its moves, for the next plan that has the very same cut (what is lowest counts, so
 *  it is no matter which is first; but not under a wide head, where it hangs on what is there) */
export function stampCuts(map, v, cuts, top, shelf = null) {
  const { nx, ny, cx, cy, X0, Y0 } = v;
  if (shelf) {
    for (const c of cuts) {
      if (c.skip || !c.tool) continue;
      if (c.kind === 'under') { stampCuts(map, v, [c], top); continue; }
      const { tip_angle: a, tip_dia: d, corner_radius: r } = c.tool.profile || {}, sum = new Sum();
      for (const p of c.at) { sum.add(p.path ? 1 : 0); if (p.start) { sum.add(p.start.x); sum.add(p.start.y); sum.add(p.start.z); } if (p.path) sum.path(p.path); else { sum.add(p.x); sum.add(p.y); sum.add(p.z); } }
      const low = shelf.get(`cut ${X0} ${Y0} ${nx} ${ny} ${cx} ${cy} ${top} ${c.kind} ${c.tool.diameter} ${a} ${d} ${r} ${c.d} ${c.lead} ${c.form ? JSON.stringify(c.form) : c.tool.use === 'insert' ? 'insert' : ''} ${sum}`, () => { const own = new Float32Array(nx * ny).fill(Infinity); stampCuts(own, v, [c], top); return own; }, nx * ny);
      for (let i = 0; i < map.length; i++) if (low[i] < map[i]) map[i] = low[i];
      spend(map.length / 8);
    }
    return map;
  }
  let looks = 0;
  let tops = null;
  /** a cutter at x, y: pointed with this slope, or a ball, or with a round corner, or with a shape of its own (part_forms.js), or flat */
  const stamp = (x, y, R, z, tip, slope, ball, round = 0, form = null) => {
    const j0 = Math.max(0, Math.ceil((y - R - Y0) / cy - 0.5)), j1 = Math.min(ny - 1, Math.floor((y + R - Y0) / cy - 0.5));
    for (let j = j0; j <= j1; j++) {
      const dy = Y0 + (j + 0.5) * cy - y, half = Math.sqrt(Math.max(0, R * R - dy * dy));
      const i0 = Math.max(0, Math.ceil((x - half - X0) / cx - 0.5)), i1 = Math.min(nx - 1, Math.floor((x + half - X0) / cx - 0.5));
      const c0 = j * nx + i0, c1 = j * nx + i1, dy2 = dy * dy;
      looks += 3 + Math.max(0, c1 - c0);
      let dx = X0 + (i0 + 0.5) * cx - x;
      // (what is lower than the tip is none of its business: that is most of it. One loop a shape: this runs a billion times)
      if (form) {
        for (let c = c0; c <= c1; c++, dx += cx) if (map[c] > z) { const h = z + roundOver(form, Math.sqrt(dx * dx + dy2)); if (h < map[c]) map[c] = h; }
      } else if (ball) {
        const mid = z + R, R2 = R * R - dy2;
        for (let c = c0; c <= c1; c++, dx += cx) {
          const m = map[c];
          if (!(m > z)) continue;
          // (most of it is lower than the ball already: that is known without the root)
          const q = R2 - dx * dx, k = mid - m;
          if (k > 0 && k * k > 1.000000001 * q + 1e-15) continue;
          const h = q > 0 ? mid - Math.sqrt(q) : mid;
          if (h < m) map[c] = h;
        }
      } else if (round) {
        for (let c = c0; c <= c1; c++, dx += cx) if (map[c] > z) { const out = Math.max(0, Math.sqrt(dx * dx + dy2) - R + round), h = z + round - Math.sqrt(Math.max(0, round * round - out * out)); if (h < map[c]) map[c] = h; }
      } else if (slope) {
        for (let c = c0; c <= c1; c++, dx += cx) if (map[c] > z) { const h = z + Math.max(0, Math.sqrt(dx * dx + dy2) - tip) / slope; if (h < map[c]) map[c] = h; }
      } else if (c0 <= c1) {
        (tops ||= new Tops(nx, ny)).lower(map, j, i0, i1, z, Math.fround(z));
      }
    }
  };
  /** a wide head under a neck: what is no higher than it is gone, what stands over it stays */
  const under = (c) => {
    const R = c.tool.diameter / 2, half = Math.min(cx, cy) / 2;
    for (const p of c.at) if (p.path && p.head) follow(p.path, (m) => {
      if (!m.g || m.z >= top) return;
      for (let j = Math.max(0, Math.ceil((m.y - R - Y0) / cy - 0.5)); j <= Math.min(ny - 1, Math.floor((m.y + R - Y0) / cy - 0.5)); j++) for (let i = Math.max(0, Math.ceil((m.x - R - X0) / cx - 0.5)); i <= Math.min(nx - 1, Math.floor((m.x + R - X0) / cx - 0.5)); i++) {
        const q = j * nx + i, d = hypot(X0 + (i + 0.5) * cx - m.x, Y0 + (j + 0.5) * cy - m.y);
        if (map[q] > m.z && d < R && map[q] <= m.z + (p.head.alpha ? Math.min(p.head.H, (R - d + half) * Math.tan(p.head.alpha * Math.PI / 180)) : p.head.H) + 1e-3) map[q] = m.z;
      }
    }, Math.max(half, 0.01));
  };
  /** a pointed cutter along a V groove, whose bottom it makes with its point: each straight way at one height all at once, as stamps along it would leave ridges there */
  const along = (p, R, tip, slope) => {
    let at = null;
    for (const m of p.path) {
      const to = { x: m.x ?? (at ? at.x : p.x), y: m.y ?? (at ? at.y : p.y), z: m.z ?? (at ? at.z : Infinity) };
      if (at && m.g && Math.min(at.z, to.z) < top) {
        const dx = to.x - at.x, dy = to.y - at.y, dz = to.z - at.z, l2 = dx * dx + dy * dy, n = Math.abs(dz) < 1e-6 ? 1 : Math.ceil(Math.sqrt(l2) / 0.05) + 1;
        for (let k = 0; k < n; k++) {
          const ax = at.x + dx * k / n, ay = at.y + dy * k / n, bx = dx / n, by = dy / n, b2 = l2 / n / n, z = l2 < 1e-12 ? Math.min(at.z, to.z) : Math.max(at.z + dz * k / n, at.z + dz * (k + 1) / n);          // (straight down, as into a countersink: it has been at the bottom)
          for (let j = Math.max(0, Math.ceil((Math.min(ay, ay + by) - R - Y0) / cy - 0.5)); j <= Math.min(ny - 1, Math.floor((Math.max(ay, ay + by) + R - Y0) / cy - 0.5)); j++) for (let i = Math.max(0, Math.ceil((Math.min(ax, ax + bx) - R - X0) / cx - 0.5)); i <= Math.min(nx - 1, Math.floor((Math.max(ax, ax + bx) + R - X0) / cx - 0.5)); i++) {
            const c = j * nx + i;
            if (!(map[c] > z)) continue;
            const x = X0 + (i + 0.5) * cx - ax, y = Y0 + (j + 0.5) * cy - ay, u = b2 ? Math.max(0, Math.min(1, (x * bx + y * by) / b2)) : 0, d = hypot(x - u * bx, y - u * by), h = z + Math.max(0, d - tip) / slope;
            if (d <= R && h < map[c]) map[c] = h;
          }
        }
      }
      at = to;
    }
  };
  for (const c of cuts) {
    if (c.kind === 'under' && !c.skip && c.tool) under(c);
    if (c.skip || !c.tool || ['spot', 'tap', 'thread', 'npt', 'engrave', 'carve', 'hollow', 'under'].includes(c.kind)) continue;
    const prof = c.tool.profile || {}, R = c.tool.diameter / 2, pointed = ['drill', 'sink', 'chamfer', 'bevel', 'broken', 'vee'].includes(c.kind);
    // (a reamer's lead is a 45° taper)
    const bull = c.kind === 'surface' && prof.shape === 'bull', ball = c.kind === 'surface' && !bull, slope = c.lead ? 1 : pointed ? Math.tan((prof.tip_angle || 118) * Math.PI / 360) : 0, tip = c.lead ? R - c.lead : c.kind === 'drill' ? 0 : (prof.tip_dia || 0) / 2, round = c.kind === 'fillet' || bull || c.tool.use === 'insert' ? prof.corner_radius || 0 : 0;
    if (c.kind === 'vee' && slope && c.at.every((p) => p.path)) { for (const p of c.at) along(p, R, tip, slope); continue; }
    // a long way of a flat cutter: level by level, all of it at once
    const flat = !ball && !slope && !round && !c.form && c.at.some((p) => p.path && p.path.length * R * R / (cx * cy) > 2e6), level = new Map(), pad = Math.ceil(R / Math.min(cx, cy)) + 2, W = nx + 2 * pad;
    const mark = (x, y, z) => {
      const i = Math.floor((x - X0) / cx) + pad, j = Math.floor((y - Y0) / cy) + pad, k = Math.round(z * 1e5);
      if (i < 0 || j < 0 || i >= W || j >= ny + 2 * pad) return;
      if (!level.has(k)) level.set(k, new Uint8Array(W * (ny + 2 * pad)));
      level.get(k)[j * W + i] = 1;
    };
    if (flat) {
      let last = null;
      for (const p of c.at) if (p.path) steps(p.start && p.start.x != null ? [{ g: 0, x: p.start.x, y: p.start.y, z: p.start.z }, ...p.path] : p.path, (x, y, z, g) => { if (g && z < top) { if (last !== null && Math.abs(z - last) < 1e-6) mark(x, y, z); else stamp(x, y, R, z, tip, slope, ball); } last = z; }, Math.min(cx, cy));
      for (const [k, at] of [...level].sort((a, b) => a[0] - b[0])) {
        const z = k / 1e5, d = distances(at, W, ny + 2 * pad, Math.min(cx, cy));
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (z < map[j * nx + i] && d[(j + pad) * W + i + pad] < R) map[j * nx + i] = z;
      }
      continue;
    }
    for (const p of c.at) {
      if (p.path) steps(p.start && p.start.x != null ? [{ g: 0, x: p.start.x, y: p.start.y, z: p.start.z }, ...p.path] : p.path, (x, y, z, g) => { if (g && z < top) stamp(x, y, R, z, tip, slope, ball, round, c.form); }, c.form ? 0.01 : c.flush ? 0.005 : Math.max(0.01, Math.sqrt(0.004 * R)));      // (flush: only the very point of a pointed one gets there)
      else stamp(p.x, p.y, c.kind === 'bore' ? c.d / 2 : R, p.z, tip, slope);
    }
  }
  spend(looks);
  return map;
}

/** Is what stands on these cells just what a ball of this size can't get to? more: for a ball that is stouter than the corner asks for, on purpose: where it can't get down to the part anyway so much more may stand there */
function onlyRadius(v, map, cells, R, drop, more = 0) {
  const { nx, ny, cx, cy, X0, Y0 } = v, a = Math.ceil(R / cx), b = Math.ceil(R / cy);
  // (how low a ball of this size gets hangs on the part alone)
  const known = (v.balls ||= new Map()), was = known.get(R) || { tips: new Map(), least: new Map() }, { tips, least } = was;
  known.set(R, was);
  const skip = Math.max(1, Math.round(Math.max(a, b) / 24)), spot = (i, j) => [X0 + (i + 0.5) * cx, Y0 + (j + 0.5) * cy];
  // the lowest it can cut a place, from all round it
  const low = (i, j) => {
    const k = j * (nx + 9) + i;
    if (least.has(k)) return least.get(k);
    let z = Infinity, looks = 0;
    // (a big ball over fine cells: some places of it, the same ones for all cells)
    for (let q = Math.ceil((j - b) / skip) * skip; q <= j + b; q += skip) for (let p = Math.ceil((i - a) / skip) * skip; p <= i + a; p += skip) {
      const d2 = ((p - i) * cx) ** 2 + ((q - j) * cy) ** 2;
      if (d2 >= R * R) continue;
      looks += 1;
      const t = (q + b) * (nx + 9 * a) + p + a;
      if (!tips.has(t)) tips.set(t, drop(...spot(p, q), R).z);
      z = Math.min(z, tips.get(t) + R - Math.sqrt(R * R - d2));
    }
    least.set(k, z);
    spend(looks);
    return z;
  };
  // of very many some, all over the place
  const every = Math.max(1, Math.ceil(cells.length * a * b / skip / skip / 4e6));
  return cells.every((c, n) => {
    if (n % every) return true;
    const i = c % nx, j = (c - i) / nx, z = map[c] - 1.5 * TOL;
    if (low(i, j) >= z) return true;
    // on a steep side a cell further on may be meant
    for (let q = Math.max(0, j - 1); q <= Math.min(ny - 1, j + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(nx - 1, i + 1); p++) if (low(p, q) >= z) return true;
    // (its passes lie some way apart, and end where the part does: it could only roll over that end. Never the skin of a wall: that is measured at the height of the part here)
    if (!(more > 0) || low(i, j) < v.height[c] + TOL) return false;
    const near = Math.ceil(more / Math.max(cx, cy));
    for (let q = Math.max(0, j - near); q <= Math.min(ny - 1, j + near); q++) for (let p = Math.max(0, i - near); p <= Math.min(nx - 1, i + near); p++) if (v.height[q * nx + p] <= v.height[c] + more && low(p, q) + more >= z) return true;
    return false;
  });
}

/** the cells of a curved region and those next to it */
function beside(v, r) {
  if (r.beside) return r.beside;
  const mark = r.beside = new Uint8Array(v.nx * v.ny);
  for (const f of v.faces) {
    if (!r.faces.some((q) => q.index === f.index)) continue;
    for (let t = f.t0 * 9; t < (f.t0 + f.t) * 9; t += 9) {
      const put = (x, y) => { const c = v.cellAt(x, y), i = c % v.nx, j = (c - i) / v.nx; for (let b = Math.max(0, j - 2); b <= Math.min(v.ny - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(v.nx - 1, i + 2); a++) mark[b * v.nx + a] = 1; };
      v.over(t, (c) => { mark[c] = 1; });
      for (let e = 0; e < 3; e++) { const p = t + e * 3, q = t + ((e + 1) % 3) * 3, n = Math.ceil(hypot(v.tri[q] - v.tri[p], v.tri[q + 1] - v.tri[p + 1]) / v.cx) + 1; for (let k = 0; k <= n; k++) put(v.tri[p] + (v.tri[q] - v.tri[p]) * k / n, v.tri[p + 1] + (v.tri[q + 1] - v.tri[p + 1]) * k / n); }
    }
  }
  return mark;
}

/**
 * [{x, y, by: how much stands there, z: its top, w, h: the place's size, corner: true for what a round cutter leaves in an inside
 *   corner, point: true for a drill's point on a flat floor, through: true where there should be nothing, in: the cut it belongs to}], most first
 * o: {top: the metal's top before the cuts, bottom, holes: whether what goes right through is this setup's too, under: where
 *     the metal begins that the first side left there all the same (stillStands() in part_piece.js), if any, work: what one of the
 *     other sides has to cut (workFor() in part_sides.js): what the setups before it have cut away is not missed here,
 *     ends: where the cuts end over the part's floor, as another side makes the room under that (part_ends.js), or null,
 *     into: the round holes that end over a gap with the part under it, when other sides come after this one: [{x, y, r, z: where they end}],
 *     own: how far down a hole has metal of this side's own (endsOf()'s says), or null: what is under that is not missed here,
 *     rim(): how far down the part reaches round a place where it has nothing, over the cells of viewOf() (rimOf() in part_sides.js),
 *     drop(x, y, R): where a ball stops on the part (part_surface.js)}
 */
export function uncut(res, setup, plan, o) {
  const v = viewOf(res, setup), { nx, ny, cx, cy, X0, Y0, height, cellAt } = v;
  const did = plan.done && plan.done.top === o.top ? plan.done : null;           // (the plan has cut most of it in such a map itself)
  const shelf = (v.shelf ||= new Shelf(40 * nx * ny)), map = stampCuts(did ? did.map.slice() : new Float32Array(nx * ny).fill(o.top), v, did ? plan.cuts.filter((c) => !did.keys.has(c.key)) : plan.cuts, o.top, shelf), out = outsideCells(height, nx, ny), flag = new Uint8Array(nx * ny), stands = new Float32Array(nx * ny);
  // round the part only when this plan cuts there
  const edge = plan.cuts.filter((c) => (c.kind === 'edge' || c.kind === 'outline') && !c.skip && !c.error && c.tool).pop() || null;
  // at the bottom of a reamed hole its drill's size stays, over the length of the reamer's lead: that is how such a hole is, and the plan says it
  const rings = plan.cuts.filter((c) => c.kind === 'ream' && !c.skip && c.tool).flatMap((c) => c.at.map((p) => ({ x: p.x, y: p.y, r: p.under / 2 - 1.5 * cx, R: c.d / 2 + 1.5 * cx, to: p.z + c.lead + TOL })));
  const ofReamer = (c) => { const x = X0 + (c % nx + 0.5) * cx, y = Y0 + (Math.floor(c / nx) + 0.5) * cy; return rings.some((q) => { const d = hypot(x - q.x, y - q.y); return d < q.R && d > q.r && map[c] <= q.to; }); };
  // (the highest of a cell and those round it)
  const peak = (v.peak ||= (() => {
    const to = new Float32Array(nx * ny);
    for (let c = 0; c < to.length; c++) { const i = c % nx, j = (c - i) / nx; let high = -Infinity; for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) high = Math.max(high, height[b * nx + a]); to[c] = high; }
    return to;
  })());
  spend(flag.length);
  for (let c = 0; c < flag.length; c++) {
    const still = o.under && o.under[c] < Infinity;
    // (cut free by a ring, what is outside of that stays: it is the rim)
    if (plan.ring && out[c] && plan.ring.far(X0 + (c % nx + 0.5) * cx, Y0 + (Math.floor(c / nx) + 0.5) * cy)) continue;
    if (o.work ? !o.work.core[c] : height[c] === -Infinity && !still ? (out[c] ? !edge : !o.holes) : false) continue;
    // (round the part the cuts end over the vise's jaws and the tabs)
    const floor = still ? o.under[c] : out[c] ? Math.max(o.bottom, plan.low ?? -Infinity) : o.bottom;
    // beside a wall either height is right
    const high = Math.max(peak[c], o.ends ? o.ends.to[c] : -Infinity, o.own ? o.own[c] : -Infinity), over = o.work ? Math.min(map[c], o.work.to[c]) - Math.max(high, o.bottom, o.work.from[c]) : map[c] - Math.max(high, floor);
    if (over > TOL && !ofReamer(c)) { flag[c] = 1; stands[c] = over; }
  }
  // under a hole that comes out in a pocket underneath is the other side's metal
  if (o.rim && !o.work && flag.some((v, c) => v && height[c] === -Infinity && !out[c])) { const rim = o.rim(); for (let c = 0; c < flag.length; c++) if (flag[c] && height[c] === -Infinity && !out[c] && rim[c] < Infinity && map[c] <= rim[c] + TOL) flag[c] = 0; }
  // so is what is under a hole that ends in a slot or a bore of a side that comes later, down to that one's far wall
  for (const h of o.into || []) for (let j = Math.max(0, Math.floor((h.y - h.r - Y0) / cy) - 1); j <= Math.min(ny - 1, Math.floor((h.y + h.r - Y0) / cy) + 1); j++) for (let i = Math.max(0, Math.floor((h.x - h.r - X0) / cx) - 1); i <= Math.min(nx - 1, Math.floor((h.x + h.r - X0) / cx) + 1); i++) {
    const c = j * nx + i;
    if (flag[c] && hypot(X0 + (i + 0.5) * cx - h.x, Y0 + (j + 0.5) * cy - h.y) < h.r + cx && map[c] <= h.z + TOL) flag[c] = 0;
  }
  const places = [];
  for (let s = 0; s < flag.length; s++) {
    if (flag[s] !== 1) continue;
    const cells = [s];
    flag[s] = 2;
    let [i0, i1, j0, j1, by, at] = [nx, 0, ny, 0, 0, s];
    for (let n = 0; n < cells.length; n++) {
      const c = cells[n], i = c % nx, j = (c - i) / nx, d = stands[c];
      if (d > by) { by = d; at = c; }
      i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
      for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) { const q = b * nx + a; if (flag[q] === 1) { flag[q] = 2; cells.push(q); } }
    }
    const [x, y] = [X0 + (at % nx + 0.5) * cx, Y0 + (Math.floor(at / nx) + 0.5) * cy], w = (i1 - i0 + 1) * cx, h = (j1 - j0 + 1) * cy;
    // the last cut that was meant for this place: a pocket's walls, a hole, or the outline
    const near = plan.cuts.filter((c) => !c.skip && c.at.length && (c.of ? c.of.cells[cellAt(x, y)] && (height[at] === -Infinity ? c.of.through : Math.abs(c.of.z - height[at]) < 0.01) : ['drill', 'bore', 'plunge', 'sink', 'ream'].includes(c.kind) && c.at.some((p) => hypot(p.x - x, p.y - y) < (c.d || c.tool.diameter) / 2 + cx)));
    const round = !o.work && height[at] === -Infinity && out[at];
    const own = round ? edge : near.filter((c) => c.kind === 'walls').pop() || near[near.length - 1] || null, R = own && own.tool ? own.tool.diameter / 2 : 0;
    // beside a curved face a ball leaves its radius where another face meets it
    // (where several went over a face, one after the other, the smallest says what none of them got)
    const corner = (c) => ((c.tool.profile || {}).shape === 'bull' ? c.tool.profile.corner_radius : c.tool.diameter / 2), curve = o.drop && plan.cuts.filter((c) => c.curves && c.tool).sort((a, b) => corner(a) - corner(b)).find((c) => !c.skip && c.curves && c.tool && c.curves.some((r) => cells.some((q) => beside(v, r)[q])) && alone(o.drop, () => onlyRadius(v, map, cells, corner(c), o.drop, c.rather ? Math.min(0.03, corner(c) / 4) : 0)));
    const drilled = !!own && by < (own.kind === 'drill' ? own.tool.diameter : own.d || 0) * 0.45 && (own.kind === 'drill' || [...own.notes].some((t) => /drill point's cone/.test(t)));
    places.push({ x, y, by, w, h, area: cells.length * cx * cy, cell: Math.max(cx, cy), z: o.work ? Math.min(map[at], o.work.to[at]) : map[at], through: height[at] === -Infinity, in: curve || own ? (curve || own).title.replace(/^WALLS OF /, '') : '', tool: curve ? curve.tool.tool : own && own.tool ? own.tool.tool : 0,
      corner: !!curve || !!own && (round ? o.corner < R + 1e-3 : !!own.of && own.of.corner < R + 1e-3) && w <= R + 2 * cx && h <= R + 2 * cy
        && cells.length * cx * cy <= 0.5 * w * h + Math.max(cx, cy) * Math.max(w, h), point: drilled });
  }
  return places.sort((a, b) => b.by * b.w * b.h - a.by * a.w * a.h);
}
