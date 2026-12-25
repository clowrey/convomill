// part_edges.js - breaking a part's sharp edges: a small 45 degree chamfer along every edge round what lies flat on top and
// stands upright under it, which the drawing doesn't show. break_edges(0.01) in the part's Python asks for it (mill.py).
// Which edges these are is found on the part's heights; the pointed cutter runs along them as along any chamfer (part_chamfer.js).
// Lengths are inches in the setup's program coordinates. No page here.
import { at, lengthOf, heading, isArc, part as piece } from '../pockets/part_offset.js';
import { chamferRuns, chamferPath, clearance } from './part_chamfer.js';
import { stampCuts } from '../check/part_check.js';
import { distances } from '../surfaces/part_surface.js';

const TAU = 2 * Math.PI, LEVEL = 2e-4;

/** the sharp edges a setup sees that have room for a chamfer this wide: [{index, lo, hi, wide, angle, edge, up, hole}], as the
 *  bands of part_chamfer.js; hole: {x, y, r} where the edge goes all round one; and .thin: the length of those on walls too thin for it.
 *  v: viewOf(); high(x, y): the part's height there */
export function sharpEdges(v, wide, high) {
  const out = [], near = Math.max(0.0015, 0.2 * wide), far = 1.6 * wide, both = 2 * wide + Math.max(0.01, 0.5 * wide);
  let thin = 0;
  const tops = [...new Set(v.faces.filter((f) => f.type === 'PLANE' && f.hi - f.lo < LEVEL).map((f) => Math.round(f.hi * 1e4) / 1e4))];
  const levels = tops.filter((z) => v.faces.some((f) => f.type === 'PLANE' && f.hi - f.lo < LEVEL && Math.abs(f.hi - z) < LEVEL && f.pts.some((p) => high(p[0], p[1]) < z + LEVEL)));
  for (const z of levels) for (const w of v.sectionAt(z - Math.min(1e-3, wide / 4))) {
    const long = lengthOf(w), n = Math.max(2, Math.min(4000, Math.ceil(long / Math.max(0.006, Math.min(0.03, long / 8)))));
    // on which side of it the flat top is: 1 left of its way, -1 right, 0: no sharp edge here, or no room
    const side = (t) => {
      const [x, y] = at(w, t), [hx, hy] = heading(w, t);
      for (const s of [1, -1]) {
        const h = (d) => high(x - s * hy * d, y + s * hx * d);
        if (!(Math.abs(h(near) - z) < LEVEL && h(-near) < z - far && h(-far) < z - wide)) continue;
        // (its other side gets a chamfer too: of a thin wall nothing flat would be left)
        const flat = [wide, far, 2 * wide, both].map(h);
        if (flat.some((q) => q < z - LEVEL)) thin += long / n; else if (flat[0] < z + LEVEL && flat[1] < z + LEVEL) return s;
      }
      return 0;
    };
    const is = Array.from({ length: n }, (_v, i) => side((i + 0.5) / n)), whole = isArc(w) && Math.abs(w.sw) > TAU - 1e-6;
    // stretches of one side; those of a full circle go over its seam
    const from = whole ? Math.max(0, is.findIndex((s, i) => s !== is[(i + n - 1) % n])) : 0;
    for (let i = 0; i < n;) {
      const k = (from + i) % n, s = is[k];
      let j = i + 1;
      while (j < n && is[(from + j) % n] === s) j += 1;
      if (s) {
        const a = (from + i) / n, all = j - i === n;
        const edge = all ? w : whole ? { ...w, a0: w.a0 + w.sw * a, sw: w.sw * (j - i) / n } : piece(w, i / n, j / n);
        const up = isArc(w) ? (x, y) => { const l = Math.hypot(x - w.cx, y - w.cy) || 1, o = s * (w.sw > 0 ? -1 : 1); return [o * (x - w.cx) / l, o * (y - w.cy) / l]; }
          : (() => { const [hx, hy] = heading(w, 0.5), u = [-s * hy, s * hx]; return () => u; })();
        const [ux] = isArc(w) ? up(w.cx + w.r, w.cy) : [0];
        if (lengthOf(edge) > 0.02 || all) out.push({ index: -1 - out.length, lo: z - wide, hi: z, wide, angle: 45, edge, up, hole: all && whole && ux > 0 ? { x: w.cx, y: w.cy, r: w.r } : null });
      }
      i = j;
    }
  }
  return Object.assign(joined(out), { thin });
}

/** a freeform edge is measured in hundreds of short lines: as few as say the same */
function joined(bands) {
  const lines = bands.filter((b) => !isArc(b.edge)), out = bands.filter((b) => isArc(b.edge)), key = (z, x, y) => `${Math.round(z * 1e4)} ${Math.round(x * 2e4)} ${Math.round(y * 2e4)}`;
  if (lines.length < 40) return bands;
  // each with the metal on its left, so that one goes on where another ends
  const segs = lines.map((b) => { const e = b.edge, u = b.up(), l = (e.x1 - e.x0) * u[1] - (e.y1 - e.y0) * u[0] > 0; return { b, p: l ? [e.x0, e.y0] : [e.x1, e.y1], q: l ? [e.x1, e.y1] : [e.x0, e.y0] }; });
  const starts = new Map(), ends = new Set(segs.map((s) => key(s.b.hi, ...s.q)));
  for (const s of segs) { const k = key(s.b.hi, ...s.p); if (!starts.has(k)) starts.set(k, []); starts.get(k).push(s); }
  const walk = (first) => {
    const pts = [first.p];
    for (let s = first; s; s = (starts.get(key(first.b.hi, ...s.q)) || []).find((o) => !o.used)) { s.used = true; pts.push(s.q); }
    const keep = straight(pts);
    for (let i = 1; i < keep.length; i++) {
      const [p, q] = [keep[i - 1], keep[i]], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 1e-6) continue;
      const u = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
      out.push({ ...first.b, index: -1 - out.length, edge: { x0: p[0], y0: p[1], x1: q[0], y1: q[1] }, up: () => u });
    }
  };
  for (const s of segs) if (!s.used && !ends.has(key(s.b.hi, ...s.p))) walk(s);
  for (const s of segs) if (!s.used) walk(s);
  return out;
}
/** the points that say where a line goes, to 0.00015 */
function straight(pts) {
  const keep = new Uint8Array(pts.length), todo = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop(), [dx, dy] = [pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]], l2 = dx * dx + dy * dy;
    let [far, at1] = [1.5e-4, -1];
    for (let i = a + 1; i < b; i++) {
      const t = l2 ? Math.max(0, Math.min(1, ((pts[i][0] - pts[a][0]) * dx + (pts[i][1] - pts[a][1]) * dy) / l2)) : 0, d = Math.hypot(pts[i][0] - pts[a][0] - t * dx, pts[i][1] - pts[a][1] - t * dy);
      if (d > far) [far, at1] = [d, i];
    }
    if (at1 > 0) { keep[at1] = 1; todo.push([a, at1], [at1, b]); }
  }
  return pts.filter((_p, i) => keep[i]);
}

/**
 * What the cuts before leave over the finished part: a corner that a round cutter doesn't get into, and all that is left out or can't be made.
 * v: viewOf(); o: {stock: {x0, y0, x1, y1}, top: the metal's, cuts, gone(x, y, z): an earlier side took away what is over z, wide: so far round the part}
 * -> {solid(x, y, z): some of it is there, over z, high(x, y): so high all of it stands there, the part too, at(tool): {over(x, y): so high the tip has to stay to touch none of it and no edge,
 *     blocked(x, y, z, hi): it's no edge that the cutter would run along there, but full metal, or some that stands over hi},
 *     map: how high it all stands in v's cells after these cuts}
 */
export function standing(v, o) {
  const { cx, cy } = v, cell = Math.max(cx, cy), ex = Math.ceil(o.wide / cx), ey = Math.ceil(o.wide / cy), nx = v.nx + 2 * ex, ny = v.ny + 2 * ey;
  const g = { X0: v.X0 - ex * cx, Y0: v.Y0 - ey * cy, cx, cy, nx, ny }, part = new Float32Array(nx * ny).fill(-Infinity), metal = part.slice(), mark = new Uint8Array(nx * ny);
  for (let j = 0; j < v.ny; j++) part.set(v.height.subarray(j * v.nx, (j + 1) * v.nx), (j + ey) * nx + ex);
  const mid = (c) => [g.X0 + (c % nx + 0.5) * cx, g.Y0 + (Math.floor(c / nx) + 0.5) * cy];
  for (let c = 0; c < metal.length; c++) { const [x, y] = mid(c); if (x > o.stock.x0 && x < o.stock.x1 && y > o.stock.y0 && y < o.stock.y1) metal[c] = o.top; }
  stampCuts(metal, g, o.cuts, o.top);
  const map = new Float32Array(v.nx * v.ny);
  for (let j = 0; j < v.ny; j++) map.set(metal.subarray((j + ey) * nx + ex, (j + ey) * nx + ex + v.nx), j * v.nx);
  let some = false, highest = -Infinity;
  for (let c = 0; c < metal.length; c++) if (metal[c] > part[c] + 0.004 && !o.gone(...mid(c), part[c] + 0.004)) { mark[c] = 1; some = true; } else metal[c] = part[c];
  // 2: right beside a wall that is as high. (On one that is cut to size a hair is left in the map between two steps of its cutter)
  for (let c = 0; c < metal.length; c++) if (mark[c]) { if (byWall(c)) mark[c] = 2; else highest = Math.max(highest, metal[c]); }
  const far = highest > -Infinity ? distances(mark.map((q) => q === 1), nx, ny, Math.min(cx, cy)) : null, cellOf = (x, y) => { const i = Math.floor((x - g.X0) / cx), j = Math.floor((y - g.Y0) / cy); return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i; };
  function byWall(c) { const i = c % nx, j = (c - i) / nx; for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (part[b * nx + a] >= metal[c] - 0.004) return true; return false; }
  return { solid: (x, y, z) => { const c = cellOf(x, y); return c >= 0 && !!mark[c] && metal[c] > z; }, high: (x, y) => { const c = cellOf(x, y); return c >= 0 ? metal[c] : -Infinity; }, at, map };

  function at(tool) {
    const R = tool.d / 2, rise = (r) => Math.max(0, r - tool.tip / 2) / tool.slope;
    /** the most of what stands there, less how much higher the cutter is at that distance; room: counted so much nearer, and the part itself, too */
    const most = (x, y, room) => {
      let high = -Infinity;
      const S = R + room, [i0, i1] = [-S, S].map((d) => Math.floor((x + d - g.X0) / cx)), [j0, j1] = [-S, S].map((d) => Math.floor((y + d - g.Y0) / cy));
      for (let j = Math.max(0, j0); j <= Math.min(ny - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(nx - 1, i1); i++) {
        const q = j * nx + i;
        if (metal[q] <= high || (room ? !mark[q] && part[q] === -Infinity : mark[q] !== 1)) continue;          // (what is no higher than that counts for nothing)
        const r = Math.hypot(g.X0 + (i + 0.5) * cx - x, g.Y0 + (j + 0.5) * cy - y);
        if (r < R - 0.002 || (r < S && mark[q] === 1)) high = Math.max(high, metal[q] - rise(r - room));
      }
      return high;
    };
    return {
      over: (x, y) => most(x, y, 0.75 * cell),
      blocked: (x, y, z, hi) => {
        const c = cellOf(x, y), wide = tool.tip / 2 + (hi - z) * tool.slope;
        if (!some) return false;
        if (highest > hi + 0.01 && !(c >= 0 && far[c] > R + cell) && most(x, y, 0) > hi + 0.01) return true;
        // what is left in a corner may be grazed: full metal is where nothing beside it is free either
        if (c < 0 || !mark[c] || metal[c] < z + 0.004) return false;
        for (let k = 0; k < 8; k++) { const q = cellOf(x + wide * Math.cos(k * TAU / 8), y + wide * Math.sin(k * TAU / 8)); if (q < 0 || metal[q] < hi - 0.004) return false; }
        return true;
      },
    };
  }
}

/**
 * The ways of one pointed cutter along edges: {at: [{x, y, from, z, path}], missed: their length it can't get to, all: their length, edge: how wide it is
 * where it cuts}. tool: {d, tip, slope}; o: {clear, top: of what may stand round, low: no tip under this, free(x, y, z): what else is in the way of its tip there, left: standing()'s at(tool)}
 */
export function edgeRuns(v, bands, tool, o) {
  const out = { at: [], missed: 0, all: bands.reduce((n, b) => n + lengthOf(b.edge), 0), edge: 0.05 };
  const levels = new Map(), rooms = new Map(), { over, blocked } = o.left;
  for (const b of bands) { const k = Math.round(b.hi * 1e4); if (!levels.has(k)) levels.set(k, []); levels.get(k).push(b); }
  for (const mine of levels.values()) {
    const { lo, hi, wide } = mine[0], most = (tool.d - tool.tip) / 2 / tool.slope - wide - 0.005, soft = { lo, hi };
    // a small hole: straight down in its middle, like a countersink
    const small = mine.filter((b) => b.hole && b.hole.r < tool.tip / 2 + 0.03 * tool.slope + 0.01 && b.hole.r + wide < tool.d / 2 - 0.002);
    const rest = mine.filter((b) => !small.includes(b));
    for (const { hole, edge } of small) {
      const z = hi - Math.max(0, hole.r + wide - tool.tip / 2) / tool.slope;
      // (a flat tip wider than the hole would only be pressed on the face round it; and the cutter is wider than the hole: there may be a wall beside it)
      const room = () => { const k = Math.round(z * 1e6); if (!rooms.has(k)) rooms.set(k, clearance(v, z, tool, soft)); return rooms.get(k)(hole.x, hole.y); };
      if (hole.r < tool.tip / 2 - 1e-4 || z < o.low - 1e-9 || !(v.height[v.cellAt(hole.x, hole.y)] < z - 1e-3) || !o.free(hole.x, hole.y, z) || blocked(hole.x, hole.y, z, hi) || !room()) { out.missed += lengthOf(edge); continue; }
      out.at.push({ x: hole.x, y: hole.y, from: hi + 0.1, z, path: [{ g: 0, x: hole.x, y: hole.y }, { g: 0, z: Math.max(hi + 0.05, over(hole.x, hole.y) + 0.02) }, { g: 1, z, f: 'down' }, { g: 0, z: o.clear }] });
      out.edge = Math.max(out.edge, 2 * (hole.r + wide));
    }
    if (!rest.length) continue;
    let good = null;
    // (o.metal(x, y): it goes in full metal there: no deeper than need be, down at feed, and slowly)
    const into = !!o.metal && rest.some((b) => { const [x, y] = at(b.edge, 0.37), u = b.up(x, y); return o.metal(x - u[0] * 0.03, y - u[1] * 0.03); });
    for (const deep of [...new Set((into ? [0.02, 0.012] : [0.06, 0.04, 0.025, 0.012]).map((q) => Math.min(q, most)))]) {
      if (deep < 0.004 || lo - deep < o.low - 1e-9) continue;
      const q = { deep, ...chamferRuns(v, rest, tool, deep, (x, y) => o.free(x, y, lo - deep) && !blocked(x, y, lo - deep, hi), soft) };
      if (!good || q.missed < good.missed - 0.1 * out.all) good = q;
      if (good.missed < 0.005) break;
    }
    if (!good) { out.missed += rest.reduce((n, b) => n + lengthOf(b.edge), 0); continue; }
    out.missed += good.missed;
    for (const run of good.runs) {
      const way = chamferPath(run, good.ok, { lo, hi, deep: good.deep, passes: 1, clear: o.clear, top: o.top, solid: into ? o.metal : null, slow: false, over, look: (x, y) => o.free(x, y, lo - good.deep) && good.okay(x, y), wide: wide * tool.slope, reach: tool.tip / 2 + (good.deep + wide) * tool.slope }), path = into && o.metal(...at(run.pieces[0], 0.5)) ? way.map((m) => (m.g ? { ...m, s: 0.6 } : m)) : way;
      out.at.push({ x: path[0].x, y: path[0].y, from: hi + 0.1, z: lo - good.deep, path, passes: 1 });
    }
    out.edge = Math.max(out.edge, tool.tip + 2 * (good.deep + wide) * tool.slope);
  }
  return out;
}
