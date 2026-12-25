// undercut_check.js - is a slot under a ledge right? From above only its mouth is seen, so what a T-slot, dovetail or key seat cutter
// does under there is looked at here: every move of such a cutter that the program really makes, whoever wrote it, against the finished
// part, cut across at each height where anything changes. Its head and its neck on the way in, along, up again and in rapid moves; what
// stays standing under the ledges; and what a rapid move or its neck runs into that nothing has cut yet.
// Lengths are inches in the setup's program coordinates. No page and no GPU here (tested with node --test).
import { heightsAt } from '../holes/part_holes.js';
import { viewOf } from '../pockets/part_pockets.js';
import { undercutsOf, cutBefore, headOf, isCutOf } from '../grooves/part_undercut.js';
import { neckOf } from '../tools/part_reach.js';
import { toolUse } from '../part_cam.js';
import { roundOver } from '../tools/tool_forms.js';
import { boreGrooves, withoutGrooves } from '../grooves/part_bore_groove.js';

const DEEP = 0.003, LEFT = 0.006;       // what counts as too deep, and as left on
const FINE = 1e-4;                      // how far a straight piece of a round wall may be off it
const CLOSE = 0.02;                     // where walls slant: how far apart it is looked at
const MOST = 160;                       // heights at most
const ENOUGH = 60000;                    // looks into the part, of a program that is wrong altogether: then it is known
const BLIND = 4e-3;                     // of a head whose height nobody has said only its end is known
const round5 = (v) => Math.round(v * 1e5) / 1e5, tanOf = (a) => Math.tan(a * Math.PI / 180);

/** the cutters of a program that are wider at their end than above: Map(number -> headOf()'s, with tool, blind: what of its shape nobody has
 *  said, neck: how far up its shank begins, 0: not known, shank: how thick). tools: [{tool, diameter, comment, profile}] in inches. profile.from: its words say nothing of its shape, the service has
 *  it from what the program does with it: 'thread' is none of these, of 'slot' only the width is sure */
export function headsOf(numbers, tools) {
  const out = new Map();
  for (const n of numbers) {
    const t0 = tools.find((q) => q.tool === n);
    if (!t0) continue;
    const t = { ...t0, use: toolUse(t0) };
    const from = (t.profile || {}).from;
    if ((t.use !== 'undercut' && t.use !== 'dovetail') || from === 'thread') continue;
    if (!(t.diameter > 0)) { out.set(n, { R: 2e-3, H: BLIND, rn: 0, alpha: 0, at: () => 2e-3, guess: false, tool: n, blind: 'size', neck: 0, shank: 0 }); continue; }
    const h = from ? null : headOf(t), { neck, shank } = neckOf(t);
    if (h) out.set(n, { ...h, tool: n, blind: '', neck: neck > h.H ? neck : 0, shank: shank / 2 });
    else out.set(n, { R: t.diameter / 2, H: BLIND, rn: 0, alpha: 0, at: () => t.diameter / 2, guess: false, tool: n, blind: t.use === 'dovetail' ? 'angle' : 'head', neck: 0, shank: 0 });
  }
  return out;
}
/** the moves of these cutters that go below this height: [{i: which move of the program, a, b, rapid, h}], round ones in short straight pieces */
function movesOf(segments, heads, top) {
  const out = [];
  segments.forEach((s, i) => {
    const h = heads.get(s.tool);
    if (!h || s.type === 'probe') return;
    const pts = s.points && s.points.length > 1 ? s.points : s.arc ? bent(s) : [s.start, s.end];
    for (let k = 1; k < pts.length; k++) if (Math.min(pts[k - 1][2], pts[k][2]) < top) out.push({ i, a: pts[k - 1], b: pts[k], rapid: s.type === 'rapid', h });
  });
  return out;
}
/** a piece of a circle, its chord is what the program's moves have: [cx, cy, r] */
export function bent({ start: a, end: b, arc: [cx, cy, r] }) {
  const a0 = Math.atan2(a[1] - cy, a[0] - cx), w = ((Math.atan2(b[1] - cy, b[0] - cx) - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, n = Math.min(60, Math.max(1, Math.ceil(Math.abs(w) / Math.sqrt(8 * 2e-4 / Math.max(r, 0.01)))));
  return Array.from({ length: n + 1 }, (_v, k) => (k === 0 ? a : k === n ? b : [cx + r * Math.cos(a0 + w * k / n), cy + r * Math.sin(a0 + w * k / n), a[2] + (b[2] - a[2]) * k / n]));
}
/** where one of them is at a height: [[ax, ay, bx, by, radius, lowest, highest of that piece of it, 'head' | 'neck' | 'shank']] */
function widthsAt(m, z) {
  const { a, b, h } = m, low = Math.min(a[2], b[2]), high = Math.max(a[2], b[2]), level = high - low < 1e-6, out = [];
  if (z < low) return out;
  const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], still = Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6;
  /** the share of the way where its end is between two heights */
  const part = (z0, z1) => { if (level) return low >= z0 - 1e-9 && low <= z1 + 1e-9 ? [0, 1] : null; const [u, v] = [(z0 - a[2]) / (b[2] - a[2]), (z1 - a[2]) / (b[2] - a[2])].sort((p, q) => p - q), t0 = Math.max(0, u), t1 = Math.min(1, v); return t0 <= t1 ? [t0, t1] : null; };
  const put = (span, r, lo, hi, what) => { if (span && r > 0) out.push([...at(span[0]), ...at(span[1]), r, lo, hi, what]); };
  if (level || still) {
    // (straight down: the widest that comes past)
    if (z <= high + h.H) put([0, 1], h.at(Math.max(0, z - high)), low, high + h.H, 'head');
    if (z > low + h.H) { const up = h.neck > 0 && z > low + h.neck; put([0, 1], up ? Math.max(h.rn, h.shank) : h.rn, up ? low + h.neck : low + h.H, Infinity, up ? 'shank' : 'neck'); }
    return out;
  }
  // (on a slope: with its end at each of these heights in turn, as slanted edges are nowhere as wide as at their end)
  const z0 = Math.max(low, z - h.H), z1 = Math.min(high, z), n = h.alpha ? Math.min(200, Math.max(1, Math.ceil((z1 - z0) / 0.001))) : 1;
  if (z1 >= z0) for (let k = 0; k < n; k++) { const top = z0 + (z1 - z0) * (k + 1) / n; put(part(z0 + (z1 - z0) * k / n, top), h.at(z - top), low, high + h.H, 'head'); }
  put(part(h.neck > 0 ? z - h.neck : -Infinity, z - h.H), h.rn, low + h.H, Infinity, 'neck');
  if (h.neck > 0) put(part(-Infinity, z - h.neck), Math.max(h.rn, h.shank), low + h.neck, Infinity, 'shank');
  return out;
}
const off = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0; return Math.hypot(x - ax - dx * t, y - ay - dy * t); };

/** the part near these moves, cut across: {edges(z): the walls there as straight pieces, by where they are, hits(x, y): the heights of its skin, inside(x, y, z): the metal's lowest and highest there, or null} */
function partNear(v, box) {
  const { tri } = v, some = [];
  for (let i = 0; i < tri.length; i += 9) if (Math.max(tri[i], tri[i + 3], tri[i + 6]) >= box[0] && Math.min(tri[i], tri[i + 3], tri[i + 6]) <= box[2] && Math.max(tri[i + 1], tri[i + 4], tri[i + 7]) >= box[1] && Math.min(tri[i + 1], tri[i + 4], tri[i + 7]) <= box[3]) some.push(i);
  const rows = (l) => { const out = new Float64Array(l.length * 9); l.forEach((i, k) => out.set(tri.subarray(i, i + 9), k * 9)); return out; }, mine = rows(some);
  // (walls are met by no line from above; the others by where they are, as this is asked very often)
  const G = Math.min(40, Math.ceil(Math.sqrt(some.length / 4))), w = (box[2] - box[0]) / G, h = (box[3] - box[1]) / G, lists = new Map(), cells = new Map(), slot = (q, o, d) => Math.max(0, Math.min(G - 1, Math.floor((q - o) / d)));
  if (G > 1) for (const i of some) {
    if (Math.abs((tri[i + 3] - tri[i]) * (tri[i + 7] - tri[i + 1]) - (tri[i + 6] - tri[i]) * (tri[i + 4] - tri[i + 1])) < 1e-14) continue;
    const [x0, x1, y0, y1] = [Math.min(tri[i], tri[i + 3], tri[i + 6]) - 1e-5, Math.max(tri[i], tri[i + 3], tri[i + 6]) + 1e-5, Math.min(tri[i + 1], tri[i + 4], tri[i + 7]) - 1e-5, Math.max(tri[i + 1], tri[i + 4], tri[i + 7]) + 1e-5];
    for (let v1 = slot(y0, box[1], h), v2 = slot(y1, box[1], h); v1 <= v2; v1++) for (let u1 = slot(x0, box[0], w), u2 = slot(x1, box[0], w); u1 <= u2; u1++) { const c = v1 * G + u1; if (!lists.has(c)) lists.set(c, []); lists.get(c).push(i); }
  }
  const none = new Float64Array(0), here = (x, y) => {
    if (G < 2 || !(x > box[0] && x < box[2] && y > box[1] && y < box[3])) return mine;
    const c = slot(y, box[1], h) * G + slot(x, box[0], w);
    if (!cells.has(c)) cells.set(c, lists.has(c) ? rows(lists.get(c)) : none);
    return cells.get(c);
  };
  // (a hair aside: a line along an edge would meet two faces, or none)
  const hits = (x, y) => heightsAt(here(x, y), x + 1.7e-7, y + 2.3e-7).sort((p, q) => p - q).filter((h, i, l) => !i || h - l[i - 1] > 1e-7);
  const inside = (x, y, z) => { const l = hits(x, y), n = l.findIndex((h) => h > z); return n < 1 || n % 2 === 0 ? null : [l[n - 1], l[n]]; };
  const levels = new Map();
  const edges = (z) => {
    const key = Math.round(z * 1e7);
    if (!levels.has(key)) {
      const list = [], put = (x0, y0, x1, y1) => { if (Math.max(x0, x1) >= box[0] && Math.min(x0, x1) <= box[2] && Math.max(y0, y1) >= box[1] && Math.min(y0, y1) <= box[3]) list.push(x0, y0, x1, y1); };
      for (const w of z > v.bottom && z < v.topZ ? v.sectionAt(z) : []) {
        if (w.sw === undefined) { put(w.x0, w.y0, w.x1, w.y1); continue; }
        const n = Math.max(1, Math.ceil(Math.abs(w.sw) / Math.sqrt(8 * FINE / Math.max(w.r, 1e-3)))), at = (k) => [w.cx + w.r * Math.cos(w.a0 + w.sw * k / n), w.cy + w.r * Math.sin(w.a0 + w.sw * k / n)];
        for (let k = 0, p = at(0); k < n; k++) { const q = at(k + 1); put(...p, ...q); p = q; }
      }
      levels.set(key, binned(Float64Array.from(list), box));
    }
    return levels.get(key);
  };
  return { edges, hits, inside };
}
/** straight pieces by where they are: {S, near(x0, y0, x1, y1, visit(at))} */
function binned(S, box) {
  const n = S.length / 4;
  if (n < 60) return { S, near: (x0, y0, x1, y1, visit) => { for (let i = 0; i < S.length; i += 4) if (Math.max(S[i], S[i + 2]) >= x0 && Math.min(S[i], S[i + 2]) <= x1 && Math.max(S[i + 1], S[i + 3]) >= y0 && Math.min(S[i + 1], S[i + 3]) <= y1) visit(i); } };
  const G = Math.min(80, Math.ceil(Math.sqrt(n))), w = (box[2] - box[0]) / G, h = (box[3] - box[1]) / G, bins = Array.from({ length: G * G }, () => []), seen = new Int32Array(n), cell = (q, o, d) => Math.max(0, Math.min(G - 1, Math.floor((q - o) / d)));
  let turn = 0;
  const each = (x0, y0, x1, y1, f) => { for (let j = cell(y0, box[1], h), j1 = cell(y1, box[1], h); j <= j1; j++) for (let i = cell(x0, box[0], w), i1 = cell(x1, box[0], w); i <= i1; i++) f(bins[j * G + i]); };
  for (let i = 0; i < S.length; i += 4) each(Math.min(S[i], S[i + 2]), Math.min(S[i + 1], S[i + 3]), Math.max(S[i], S[i + 2]), Math.max(S[i + 1], S[i + 3]), (b) => b.push(i));
  return { S, near(x0, y0, x1, y1, visit) { const now = (turn += 1); each(x0, y0, x1, y1, (b) => { for (const i of b) if (seen[i / 4] !== now) { seen[i / 4] = now; if (Math.max(S[i], S[i + 2]) >= x0 && Math.min(S[i], S[i + 2]) <= x1 && Math.max(S[i + 1], S[i + 3]) >= y0 && Math.min(S[i + 1], S[i + 3]) <= y1) visit(i); } }); } };
}
/** how far a place is from the walls there, no further than most */
function apart(E, x, y, most) { let d = most; E.near(x - most, y - most, x + most, y + most, (i) => { d = Math.min(d, off(x, y, E.S[i], E.S[i + 1], E.S[i + 2], E.S[i + 3])); }); return d; }
/** two straight pieces: how near they come */
function between(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy, den = rx * sy - ry * sx;
  if (Math.abs(den) > 1e-14) { const t = ((cx - ax) * sy - (cy - ay) * sx) / den, u = ((cx - ax) * ry - (cy - ay) * rx) / den; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0; }
  return Math.min(off(ax, ay, cx, cy, dx, dy), off(bx, by, cx, cy, dx, dy), off(cx, cy, ax, ay, bx, by), off(dx, dy, ax, ay, bx, by));
}
const onto = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0; return [ax + dx * t, ay + dy * t]; };
/** the shares of a straight piece between which it is nearer than r to another one (it comes nearer, then goes away again); null: nowhere */
function within(S, i, ax, ay, bx, by, r) {
  const x = S[i], y = S[i + 1], dx = S[i + 2] - x, dy = S[i + 3] - y, l = dx * dx + dy * dy, d = (u) => off(x + dx * u, y + dy * u, ax, ay, bx, by), to = (px, py) => (l ? Math.max(0, Math.min(1, ((px - x) * dx + (py - y) * dy) / l)) : 0);
  const rx = bx - ax, ry = by - ay, den = rx * dy - ry * dx, cross = Math.abs(den) > 1e-14 ? Math.max(0, Math.min(1, ((x - ax) * ry - (y - ay) * rx) / den)) : 0;
  let m = 0, least = Infinity;
  for (const u of [0, 1, to(ax, ay), to(bx, by), cross]) { const q = d(u); if (q < least - 1e-12) { least = q; m = u; } }
  if (least >= r) return null;
  const edge = (out) => { if (d(out) < r) return out; let [p, q] = [m, out]; for (let k = 0; k < 14; k++) { const c = (p + q) / 2; if (d(c) < r) p = c; else q = c; } return p; };
  return [edge(0), edge(1)];
}

/**
 * o: {res, setup: the part as made and as it lies, segments: the program's moves, tools: [{tool, diameter, comment, profile}] in inches, block: {min, max} or null: what it is cut from, when that is
 *   known and nothing was cut off it before, places: [[x, y]] where the part is, of several}
 * -> null when no such cutter moves and the part has no such slot, else
 *   {deep: [{tool, depth, at: [x, y, z], part: 'head' | 'neck' | 'shank', rapid, way: 'down' | 'up' | '', i: which move, slot}], the deepest first, one for each tool and slot,
 *    metal: [{tool, at, i, what: 'rapid' | 'down' | 'neck'}]: what it runs into that still stands,
 *    left: [{slot, depth, at, none: it isn't cut at all}], other: [{tool, at}]: where it cuts under a ledge that is none of a straight slot's, so that nobody knows what has to go there, corners: how much a round cutter leaves in the corners of closed ends,
 *    more: it may be deeper still elsewhere, blind: [{tool, what: 'head' | 'angle' | 'size'}], guess: [{tool, H}], slots: how many the part has here, types: what they are, as undercutsOf() says, cutters: [tool]}
 */
export function checkUndercuts({ res, setup, segments, tools, block = null, places = [[0, 0]] }) {
  const bored = withoutGrooves(res), all = undercutsOf(bored, setup), slots = all.filter((q) => !cutBefore(bored, setup, q)), rings = boreGrooves(res, setup), heads = headsOf(new Set(segments.map((s) => s.tool)), tools);
  if (!slots.length && !heads.size && !rings.length) return null;
  const v = viewOf(res, setup), out = { deep: [], metal: [], left: [], other: [], corners: 0, blind: [], guess: [], slots: slots.length, types: [...new Set(slots.map((q) => q.type))], cutters: [...heads.keys()] };
  const moves = movesOf(segments, heads, Math.max(v.topZ, block ? block.max[2] : -Infinity));
  const used = new Set(moves.map((m) => m.h));
  for (const h of used) { if (h.blind) out.blind.push({ tool: h.tool, what: h.blind }); if (h.guess) out.guess.push({ tool: h.tool, H: h.H }); }
  for (const [px, py] of places) at(px, py);
  // a groove in a bore: how far out the heads went at its height
  out.rings = places.flatMap(([px, py]) => rings.map((g) => {
    const got = Math.max(0, ...moves.filter((m) => !m.h.blind && !m.rapid && Math.min(m.a[2], m.b[2]) > g.floor - 0.01 && Math.max(m.a[2], m.b[2]) < g.top).flatMap((m) => [m.a, m.b].map((p) => Math.hypot(p[0] - px - g.x, p[1] - py - g.y)).filter((d) => d < g.R).map((d) => d + m.h.R)));
    return { key: g.key, at: [g.x + px + g.R, g.y + py, (g.top + g.floor) / 2], depth: g.R - got, none: got < g.B + 0.3 * (g.R - g.B) };
  })).filter((q) => q.none || q.depth > LEFT);
  // (as deep in two places, to a ten thousandth: the one in a slot says more)
  out.deep.sort((a, b) => Math.round(b.depth * 1e4) - Math.round(a.depth * 1e4) || !!b.slot - !!a.slot || b.depth - a.depth);
  out.left.sort((a, b) => (b.none || 0) - (a.none || 0) || b.depth - a.depth);
  if (block && moves.length) out.metal = standing(segments, moves, heads, block, tools);
  return out;

  function at(px, py) {
    const here = moves.filter(({ a, b, h }) => { const r = Math.max(h.R, h.shank) + 0.01; return Math.max(a[0], b[0]) + r > v.X0 + px && Math.min(a[0], b[0]) - r < v.X1 + px && Math.max(a[1], b[1]) + r > v.Y0 + py && Math.min(a[1], b[1]) - r < v.Y1 + py; })
      .map((m) => (px || py ? { ...m, a: [m.a[0] - px, m.a[1] - py, m.a[2]], b: [m.b[0] - px, m.b[1] - py, m.b[2]] } : m));
    if (!here.length && !slots.length) return;
    // where they are, and the slots
    const box = [Infinity, Infinity, -Infinity, -Infinity], grow = (x, y, r) => { box[0] = Math.min(box[0], x - r); box[1] = Math.min(box[1], y - r); box[2] = Math.max(box[2], x + r); box[3] = Math.max(box[3], y + r); };
    for (const { a, b, h } of here) for (const p of [a, b]) grow(p[0], p[1], Math.max(h.R, h.shank) + 0.02);
    for (const q of slots) for (const s of q.ends) for (const t of [q.lo, q.hi, q.n0, q.n1]) if (Number.isFinite(t)) grow(...q.F.xy(Math.max(q.F.s0, Math.min(q.F.s1, s)), t), 0.05);
    const near = partNear(v, box), low = Math.max(v.bottom, here.reduce((n, m) => Math.min(n, m.a[2], m.b[2]), slots.reduce((n, q) => Math.min(n, q.floor), Infinity)));
    // the heights: between each two where something begins or ends it is the same, or slants
    const cuts = new Set([round5(low), round5(v.topZ)]), keep = new Set(), add = (z, must) => { if (z > low && z < v.topZ) { cuts.add(round5(z)); if (must) keep.add(round5(z)); } }, slant = [];
    for (const f of v.faces) {
      if (f.hi < low || !f.pts.length) continue;
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of f.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      if (x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3]) continue;
      add(f.lo, f.hi - f.lo < 1e-5); add(f.hi, f.hi - f.lo < 1e-5);
      if (f.hi - f.lo > 1e-4 && !v.isUp.get(f.index)) slant.push([f.lo, f.hi]);
    }
    const tilt = here.some((m) => m.h.alpha), ends = new Set();
    for (const { a, b, h } of here) for (const z of [a[2], b[2]]) for (const up of h.neck ? [0, h.H, h.neck] : [0, h.H]) if (ends.size < 2 * MOST || ends.has(round5(z + up))) { ends.add(round5(z + up)); add(z + up, true); } else add(z + up);
    for (const q of slots) { add(q.floor, true); add(q.roof, true); }
    let zs = [...cuts].sort((a, b) => a - b).filter((z, i, l) => !i || z - l[i - 1] > 2e-5);
    // (of very many only some, but all where a cutter's end or head is, or a flat face)
    if (zs.length > MOST) { const step = (v.topZ - low) / MOST; zs = zs.filter((z, i, l) => !i || i === l.length - 1 || keep.has(z) || Math.floor(z / step) !== Math.floor(l[i - 1] / step)); }
    const slabs = [];
    for (let i = 1; i < zs.length; i++) {
      const [a, b] = [zs[i - 1], zs[i]], lean = slant.some(([p, q]) => p < b - 1e-5 && q > a + 1e-5) || (tilt && here.some((m) => m.h.alpha && Math.min(m.a[2], m.b[2]) < b && Math.max(m.a[2], m.b[2]) + m.h.H > a)), n = lean ? Math.max(1, Math.min(Math.ceil((b - a) / CLOSE), 12)) : 1;
      for (let k = 0; k < n; k++) { const [p, q] = [a + (b - a) * k / n, a + (b - a) * (k + 1) / n], e = Math.min(2e-4, (q - p) / 5); slabs.push({ lo: p, hi: q, z: (p + q) / 2, also: lean ? [...(k ? [] : [p + e]), ...(k < n - 1 ? [] : [q - e])] : [] }); }
    }
    /** whose place this is: in the slot, just beside or under it, or in what hangs over it */
    const slotAt = (x, y, z) => slots.find((q) => { if (z < q.floor - 0.1) return false; const [s, t] = q.F.st(x, y); return s > q.ends[0] - 0.1 && s < q.ends[1] + 0.1 && t > q.lo - 0.1 && t < q.hi + 0.1; }) || null;

    // ---- into the part
    const worst = new Map();
    let spent = 0, work = 0;
    into: for (const { z: mid, also, lo: s0, hi: s1 } of slabs) for (const z of [mid, ...also]) {
      const E = here.length ? near.edges(z) : null;
      for (const m of here) for (const [ax, ay, bx, by, r, lo, hi, what] of widthsAt(m, z)) {
        if (spent + work > ENOUGH && worst.size) { out.more = true; break into; }
        work += 1;
        let hit = false;
        const cand = [], [x0, y0, x1, y1] = [Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.max(ax, bx) + r, Math.max(ay, by) + r];
        E.near(x0, y0, x1, y1, (i) => {
          work += 1;
          const { S } = E, t0 = between(ax, ay, bx, by, S[i], S[i + 1], S[i + 2], S[i + 3]) < r - DEEP && within(S, i, ax, ay, bx, by, r - DEEP);
          if (!t0) return;
          hit = true;
          // along the piece of the wall that it reaches over
          for (const t of [0.03, 0.27, 0.5, 0.73, 0.97]) {
            const u = t0[0] + (t0[1] - t0[0]) * t, qx = S[i] + (S[i + 2] - S[i]) * u, qy = S[i + 1] + (S[i + 3] - S[i + 1]) * u, [cx, cy] = onto(qx, qy, ax, ay, bx, by), e = Math.hypot(qx - cx, qy - cy);
            if (e > 1e-6) cand.push([cx + (qx - cx) / e * (r - 1e-5), cy + (qy - cy) / e * (r - 1e-5)]);
            const l = Math.hypot(S[i + 2] - S[i], S[i + 3] - S[i + 1]) || 1, nx = (S[i + 3] - S[i + 1]) / l * (r - 1e-5), ny = -(S[i + 2] - S[i]) / l * (r - 1e-5);
            if (e <= 1e-6 || Math.abs((qx - cx) * nx + (qy - cy) * ny) < 0.9 * e * r) cand.push([cx + nx, cy + ny], [cx - nx, cy - ny]);
          }
        });
        const deepIn = near.inside(ax, ay, z);
        if (!hit && !deepIn) continue;
        // all over the cutter there: the deepest place of what it cuts away is what counts
        const L = Math.hypot(bx - ax, by - ay), n = Math.min(60, Math.ceil(L / 0.05)), [ux, uy] = L > 1e-9 ? [(bx - ax) / L, (by - ay) / L] : [1, 0];
        const pts = cand.length > 60 ? cand.filter((_c, i) => i % Math.ceil(cand.length / 60) === 0) : cand;
        for (let k = 0; k <= n; k++) { const [x, y] = [ax + (bx - ax) * k / Math.max(1, n), ay + (by - ay) * k / Math.max(1, n)]; for (const w of [0, 0.55, -0.55, 0.98, -0.98]) pts.push([x - uy * w * r, y + ux * w * r]); }
        for (const [x, y] of [[ax, ay], [bx, by]]) for (let k = 0; k < 12; k++) pts.push([x + 0.98 * r * Math.cos(k * Math.PI / 6), y + 0.98 * r * Math.sin(k * Math.PI / 6)]);
        // (a tool that is wrong altogether is known soon: then a rougher look will do)
        const rough = spent > 20000 ? 3 : 1;
        for (let c = 0; c < pts.length; c += rough) {
          const [x, y] = pts[c], metal = near.inside(x, y, z);
          spent += 1;
          if (!metal) continue;
          const [p, q] = [Math.max(lo, s0), Math.min(hi, s1)], zq = Math.max(p, Math.min(q, (metal[0] + metal[1]) / 2)), up = Math.min(metal[1] - zq, zq - metal[0]);
          if (up <= DEEP) continue;
          let depth = Math.min(up, apart(E, x, y, up));
          if (depth <= DEEP) continue;
          const slot = slotAt(x, y, z), key = `${m.h.tool} ${slots.indexOf(slot)} ${px} ${py}`, was = worst.get(key), least = was ? was.depth + 1e-5 : DEEP;
          if (depth <= least) continue;
          // the way out may be aside and then up or down
          for (const d of [0.002, 0.01, 0.03, 0.08]) for (let k = 0; k < 8 && depth > least && d < depth; k++) { spent += 1; const g = near.inside(x + d * Math.cos(k * Math.PI / 4), y + d * Math.sin(k * Math.PI / 4), zq); depth = Math.min(depth, g ? Math.hypot(d, Math.min(g[1] - zq, zq - g[0])) : d); }
          if (depth > least) worst.set(key, { tool: m.h.tool, depth, at: [x + px, y + py, zq], part: what, rapid: m.rapid, way: Math.hypot(m.a[0] - m.b[0], m.a[1] - m.b[1]) > 1e-6 ? '' : m.b[2] < m.a[2] ? 'down' : 'up', i: m.i, slot });
        }
      }
    }
    out.deep.push(...worst.values());

    // ---- under a ledge that is not a straight slot's: what has to go there is not known here
    if (!out.other.length) for (const m of here) {
      if (m.h.blind || m.rapid) continue;
      const { a, b, h } = m, L = Math.hypot(b[0] - a[0], b[1] - a[1]), z = Math.min(a[2], b[2]) + Math.min(h.H, 0.04) / 2, r = 0.96 * h.at(Math.min(h.H, 0.04) / 2);
      if (L < 0.01 || z >= v.topZ) continue;
      const p = [[1, 0.5], [-1, 0.5], [1, 0.1], [-1, 0.9]].map(([w, t]) => [a[0] + (b[0] - a[0]) * t - (b[1] - a[1]) / L * r * w, a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) / L * r * w]).find(([x, y]) => { const l = near.hits(x, y), n = l.filter((q) => q > z).length; return n && n % 2 === 0 && !rings.some((g) => Math.hypot(x - g.x, y - g.y) < g.R + 0.02 && z > g.floor - 0.02 && z < g.top + 0.02) && !all.some((q) => { const [s, t] = q.F.st(x, y); return z > q.floor - 0.02 && z < q.roof + 0.02 && s > q.ends[0] - 0.1 && s < q.ends[1] + 0.1 && t > q.lo - 0.05 && t < q.hi + 0.05; }); });
      if (p) { out.other.push({ tool: h.tool, at: [p[0] + px, p[1] + py, z] }); break; }
    }

    // ---- what stays under the ledges
    const cutting = here.filter((m) => !m.h.blind);
    for (const q of slots) {
      // (one whose head nobody knows may have cut it: nothing is said of what is left)
      const gets = (m) => { if (Math.min(m.a[2], m.b[2]) > q.roof) return false; const [[s0, t0], [s1, t1]] = [m.a, m.b].map((p) => q.F.st(p[0], p[1])), R = m.h.R; return Math.max(s0, s1) + R > q.from && Math.min(s0, s1) - R < q.to && Math.max(t0, t1) + R > (q.side > 0 ? q.n1 : q.lo) && Math.min(t0, t1) - R < (q.side < 0 ? q.n0 : q.hi); };
      if (here.some((m) => m.h.blind && gets(m))) continue;
      if (!cutting.some(gets)) { out.left.push(whole(q, px, py)); continue; }
      const mine = slabs.filter((s) => s.z > q.floor && s.z < q.roof).map((s) => ({ ...s, E: near.edges(s.z), W: cutting.flatMap((m) => widthsAt(m, s.z).filter((w) => w[7] === 'head').map((w) => [...w, m.h])) }));
      if (!mine.length) continue;
      const in1 = (z) => (q.alpha ? (z - q.floor) / tanOf(q.alpha) : 0);
      // (a round end goes on a little further in line with the mouth than beside it)
      const R1 = (q.hi - q.lo) / 2, cap = q.side ? 0 : R1 - Math.sqrt(Math.max(0, R1 * R1 - ((q.n1 - q.n0) / 2) ** 2)), [from, to] = q.ends.map((s, i) => s + (i ? 1 : -1) * (1e-3 + (q.open[i] ? 0 : cap)));
      const inSlot = (x, y, z) => { const [s, t] = q.F.st(x, y), e = 5e-4; return s > from && s < to && t > (q.side > 0 ? q.n1 : q.lo + in1(z)) - e && t < (q.side < 0 ? q.n0 : q.hi - in1(z)) + e; };
      /** how far a place is from what the cutters take there: 0 when they do; null: it isn't in the slot under its ledge */
      const gap = (s, x, y) => { if (!inSlot(x, y, s.z)) return null; const l = near.hits(x, y), k = l.filter((h) => h > s.z).length; if (!k || k % 2) return null; return missed(s, x, y); };
      const missed = (s, x, y) => { let d = Infinity; for (const w of s.W) { const g = off(x, y, w[0], w[1], w[2], w[3]) - w[4]; if (g < d) { d = g; if (d <= 0) return 0; } } return d; };
      let [points, cut, best, corner] = [0, 0, null, 0];
      const look = (n, x, y, e = 0, wall = null) => {
        const g = gap(mine[n], x, y);
        if (g === null) return;
        points += 1;
        if (g < 0.02) cut += 1;
        if (g + e <= LEFT) return;
        // as far as it goes on above and below
        const col = mine.map((s, k) => (k === n ? g + e : (gap(s, x, y) ?? -1) + e));
        let [depth, a, b] = [0, n, n], least = col[n];
        for (;;) {
          depth = Math.max(depth, Math.min(least, mine[b].hi - mine[a].lo));
          const [p, r] = [a > 0 ? col[a - 1] : -1, b < col.length - 1 ? col[b + 1] : -1];
          if (Math.max(p, r) <= LEFT) break;
          if (p >= r) a -= 1; else b += 1;
          least = Math.min(least, Math.max(p, r));
        }
        if (depth <= LEFT || (best && depth <= best.depth + 1e-6)) return;
        if (Number.isFinite(g) && corners(mine[n], x, y, g, wall)) { corner = Math.max(corner, g); return; }
        best = { slot: q, depth, at: [x + px, y + py, mine[n].z] };
      };
      mine.forEach((s, n) => {
        // beside its walls
        s.E.near(-Infinity, -Infinity, Infinity, Infinity, (i) => {
          const [ax, ay, bx, by] = s.E.S.subarray(i, i + 4), l = Math.hypot(bx - ax, by - ay);
          if (l < 1e-5) return;
          const k1 = Math.min(200, Math.max(1, Math.ceil(l / 0.05))), nx = -(by - ay) / l * 1e-3, ny = (bx - ax) / l * 1e-3;
          for (let k = 0; k <= k1; k++) { const t = Math.max(Math.min(0.5, 1.5e-3 / l), Math.min(1 - Math.min(0.5, 1.5e-3 / l), k / k1)), x = ax + (bx - ax) * t, y = ay + (by - ay) * t; for (const w of [1, -1]) look(n, x + w * nx, y + w * ny, 1e-3, [x, y, w * nx * 1e3, w * ny * 1e3]); }
        });
        // and in between
        const N = Math.max(4, Math.min(120, Math.ceil((q.to - q.from) / 0.05)));
        for (let k = 0; k < N; k++) for (const w of [0.2, 0.6]) for (const side of [1, -1]) if (!q.side || q.side === side) look(n, ...q.F.xy(q.from + (q.to - q.from) * (k + 0.5) / N, side > 0 ? q.n1 + w * (q.hi - q.n1) : q.n0 - w * (q.n0 - q.lo)));
      });
      out.corners = Math.max(out.corners, corner);
      const none = points > 0 && cut < 0.03 * points;
      if (none || best) out.left.push(none ? whole(q, px, py) : best);

      /** is this what a round cutter can't take out of a corner: nowhere has its head room to get there (its neck is no excuse) */
      function corners(s, x, y, g, wall) {
        const tried = new Set();
        for (const w of s.W) {
          // (one with slanted edges that goes down as it cuts is there with ever other widths: a few of them will do)
          const h = w[8], r = w[4], much = h.alpha ? Math.round(r * 50) : r;
          if (tried.has(much) || g > 0.6 * h.R + 0.01) continue;
          tried.add(much);
          // (first where it touches the wall there: a round end may be as wide as the cutter, and has one such place)
          for (let k = wall ? -1 : 0; k < 48; k++) {
            const c = k < 0 ? [wall[0] + r * wall[2], wall[1] + r * wall[3]] : [x + (r - 1.6e-3) * Math.cos(k * Math.PI / 24), y + (r - 1.6e-3) * Math.sin(k * Math.PI / 24)];
            if (apart(s.E, ...c, r) >= r - 8e-4 && !near.inside(...c, s.z)) return false;
          }
        }
        return tried.size > 0;
      }
    }
  }
}
/** none of it is cut */
const whole = (q, px, py) => ({ slot: q, depth: Math.min(q.roof - q.floor, q.side >= 0 ? q.hi - q.n1 : q.n0 - q.lo), at: middle(q, px, py), none: true });
const middle = (q, px = 0, py = 0) => { const [x, y] = q.F.xy((q.from + q.to) / 2, q.side === 0 ? q.hi : q.side > 0 ? q.hi : q.lo); return [x + px, y + py, (q.floor + q.roof) / 2]; };

/** What these cutters run into that nothing has cut yet: in a rapid move, straight down, or with their necks. From the block and all moves before; where that is only a hair it is not said */
function standing(segments, moves, heads, block, tools) {
  const GRID = 0.1, SURE = 0.012, places = [], bins = new Map(), key = (i, j) => i * 1e5 + j, top = block.max[2];
  const inBlock = (x, y) => x > block.min[0] + SURE && x < block.max[0] - SURE && y > block.min[1] + SURE && y < block.max[1] - SURE;
  for (const m of moves) {
    const { a, b, h } = m, L = Math.hypot(b[0] - a[0], b[1] - a[1]), still = L < 1e-6, down = still && b[2] < a[2], up = still && !down, low = Math.min(a[2], b[2]);
    if (up || low >= top) continue;
    const n = Math.max(1, Math.min(80, Math.ceil(L / 0.05))), [ux, uy] = still ? [1, 0] : [(b[0] - a[0]) / L, (b[1] - a[1]) / L], whole = m.rapid || down;
    for (let k = still ? n : 0; k <= n; k++) {
      const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n, z = still ? low : a[2] + (b[2] - a[2]) * k / n;
      if (z >= top - SURE) continue;
      const put = (px, py, from, neck) => { if (!inBlock(px, py) || from >= top) return; const p = { x: px, y: py, z: from, neck, m, low: top }; places.push(p); const c = key(Math.floor(px / GRID), Math.floor(py / GRID)); if (!bins.has(c)) bins.set(c, []); bins.get(c).push(p); };
      if (!h.blind) for (const w of h.rn > SURE ? [0, h.rn - SURE, SURE - h.rn] : [0]) put(x - uy * w, y + ux * w, z + h.H, true);
      if (whole) for (let c = 0; c < 9; c++) { const w = c ? h.R - SURE : 0; if (w >= 0) put(x + w * Math.cos(c * Math.PI / 4), y + w * Math.sin(c * Math.PI / 4), z, false); }
    }
  }
  if (!places.length) return [];
  // how low it is cut there before that move, from above; and under a ledge by a head that went by
  const shapes = new Map(), shapeOf = (n) => { if (!shapes.has(n)) { const t = tools.find((q) => q.tool === n) || {}, p = t.profile || {}, R = (t.diameter || 0) / 2, tip = (p.tip_dia || 0) / 2, slope = p.shape === 'drill' || p.shape === 'chamfer' ? tanOf((p.tip_angle || (p.shape === 'drill' ? 118 : 90)) / 2) : 0; shapes.set(n, { R, rise: p.shape === 'round' ? (d) => roundOver({ small: 2 * tip, r: p.corner_radius || 0, straight: 0 }, d) : p.shape === 'ball' ? (d) => R - Math.sqrt(Math.max(0, R * R - d * d)) : slope ? (d) => Math.max(0, d - tip) / slope : () => 0 }); } return shapes.get(n); };
  segments.forEach((s, i) => {
    if (s.type === 'rapid' || s.type === 'probe') return;
    const h = heads.get(s.tool), { R, rise } = shapeOf(s.tool), { start: a, end: b } = s;
    if (!(R > 0) || Math.min(a[2], b[2]) >= top) return;
    for (let u = Math.floor((Math.min(a[0], b[0]) - R) / GRID), u1 = Math.floor((Math.max(a[0], b[0]) + R) / GRID); u <= u1; u++) for (let w = Math.floor((Math.min(a[1], b[1]) - R) / GRID), w1 = Math.floor((Math.max(a[1], b[1]) + R) / GRID); w <= w1; w++) for (const p of bins.get(key(u, w)) || []) {
      if (p.m.i <= i) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l)) : 1, d = Math.hypot(p.x - a[0] - dx * t, p.y - a[1] - dy * t);
      if (d > R + 5e-3) continue;
      const z = (l ? a[2] + (b[2] - a[2]) * t : Math.min(a[2], b[2])) + (h ? 0 : rise(Math.min(d, R)));
      if (!h || d < h.rn) p.low = Math.min(p.low, z);
      // (under its ledge: that height is free there from then on)
      else if (!p.neck && z <= p.z + 0.01 && z + h.H >= p.z - 0.01) p.free = true;
    }
  });
  const found = new Map();
  for (const p of places) {
    const high = p.low - p.z;
    if (high <= SURE || p.free) continue;
    const what = p.neck ? 'neck' : p.m.rapid && Math.hypot(p.m.a[0] - p.m.b[0], p.m.a[1] - p.m.b[1]) > 1e-6 ? 'rapid' : 'down', k = `${p.m.h.tool} ${what}`;
    if (!found.has(k)) found.set(k, { tool: p.m.h.tool, at: [p.x, p.y, p.z], i: p.m.i, what, n: 0 });
    found.get(k).n += 1;
  }
  return [...found.values()].sort((a, b) => a.i - b.i);
}

// ------------------------------------------------------------------ in words
const short = (v, mm) => String(+(v * (mm ? 25.4 : 1)).toFixed(mm ? 1 : 2) + 0), spot = (p, mm) => `X${short(p[0], mm)} Y${short(p[1], mm)}`;
const NAMES = { tee: 'T-slot', dovetail: 'dovetail slot', groove: 'groove' };
/** what is wrong, the worst first: [{kind: 'deep' | 'metal' | 'left' | 'none' | 'out': not made, as somebody wanted it, text: 'cuts 0.02 in too deep under the ledge of the T-slot', at, i, slot}]. len(v): a
 *  length in words, mm: places in mm, leftOut: the names of the cuts that somebody left out */
export function undercutFaults(r, len, mm = false, leftOut = []) {
  if (!r || r.failed) return [];
  const n = (v) => short(v, mm), at = (p) => spot(p, mm), out = [];
  const where = (q) => { const p = q.side ? middle(q) : q.F.xy((q.from + q.to) / 2, (q.lo + q.hi) / 2); return Math.abs(q.F.dy) < 1e-6 ? `Y${n(p[1])}` : Math.abs(q.F.dx) < 1e-6 ? `X${n(p[0])}` : at(p); }, name = (q) => `the ${NAMES[q.type]}${r.slots > 1 ? ` at ${where(q)}` : ''}`;
  const deep = (d) => len(d.depth) + (r.more ? ' or more' : '');
  for (const d of r.deep.slice(0, 1)) {
    const more = d.way ? `, on its way ${d.way}` : d.rapid ? ', in a rapid move' : '';
    out.push({ kind: 'deep', at: d.at, i: d.i, slot: d.slot, text: d.part !== 'head' ? `T${d.tool}'s ${d.part} goes ${deep(d)} into the part at ${at(d.at)}${more}` : `cuts ${deep(d)} ${d.slot && d.at[2] > d.slot.roof + 1e-3 ? `into the ledge of ${name(d.slot)}` : d.slot ? `too deep under the ledge of ${name(d.slot)}` : `too deep at ${at(d.at)}, where T${d.tool} is wider than its neck`}${more}` });
  }
  const said = new Set();
  for (const m of r.metal) if (!said.has(m.what) && said.add(m.what)) out.push({ kind: 'metal', at: m.at, i: m.i, slot: null, text: `T${m.tool}${m.what === 'neck' ? '\'s neck runs into metal that nothing has cut yet' : m.what === 'rapid' ? ' goes through metal in a rapid move' : ' goes straight down into metal'}, at ${at(m.at)}` });
  const asked = (q) => leftOut.some((key) => isCutOf(key, q.slot));
  for (const [kind, none] of [['none', r.left.filter((q) => q.none && !asked(q))], ['out', r.left.filter((q) => q.none && asked(q))]]) if (none.length) out.push({ kind, at: none[0].at, i: -1, slot: none[0].slot, text: none.length > 1 && none.length === r.slots ? `${none.every((q) => q.slot.type === none[0].slot.type) ? `the ${NAMES[none[0].slot.type]}s` : 'the undercut slots'} are not made` : `${name(none[0].slot)}${none.length > 1 ? ` and ${none.length - 1} more are` : ' is'} not made` });
  // (what is cut too far on one side is mostly missing on the other: that is one fault)
  for (const q of r.rings || []) { const wanted = leftOut.some((key) => String(key).replace(/^\d+\|/, '') === q.key), text = `the groove in the bore at ${at(q.at)}`; out.push({ kind: q.none ? (wanted ? 'out' : 'none') : 'left', at: q.at, i: -1, slot: null, text: q.none ? `${text} is not made` : `leaves ${len(q.depth)} in ${text}` }); }
  const some = r.left.filter((q) => !q.none && !r.deep.some((d) => d.slot === q.slot && q.depth < 2 * d.depth + 0.005));
  if (some.length) out.push({ kind: 'left', at: some[0].at, i: -1, slot: some[0].slot, text: `leaves ${len(some[0].depth)} under the ledge of ${name(some[0].slot)}` });
  return out;
}
/** and what can't be known, with what to write about the tool; '' when all is known. table: the lengths of the tool table are 'mm' or 'inch' */
export function undercutAsks(r, len, mm = false, table = 'inch') {
  if (!r) return '';
  if (r.failed) return 'What is cut under a ledge could not be checked';
  const metric = table === 'mm', [H, N] = metric ? ['H5', 'N6'] : ['H0.2', 'N0.25'];
  const T = (l) => l.map((q) => `T${q.tool}`).join(', '), head = r.blind.filter((q) => q.what === 'head'), angle = r.blind.filter((q) => q.what === 'angle'), size = r.blind.filter((q) => q.what === 'size'), out = [];
  if (size.length) out.push(`What ${T(size)} does under a ledge is not checked, as its diameter is not on Tools`);
  if (head.length) out.push(`What ${T(head)} does under a ledge is not checked, as nobody has said how high its head and how thick its neck is: write that in its words on Tools, as [TSLOT ${H} ${N}]`);
  if (angle.length) out.push(`What ${T(angle)} does under a ledge is not checked, as nobody has said its angle: write that in its words on Tools, as [TSLOT ${H}] 60-deg dovetail cutter`);
  if (r.other.length) out.push(`What T${r.other[0].tool} leaves under the ledge at ${spot(r.other[0].at, mm)} is not checked, as that is no straight slot`);
  for (const g of r.guess) out.push(`T${g.tool}'s edges are taken to be ${len(g.H)} high, as nobody has said it: measure them, and write that in its words on Tools, as [TSLOT H${+(g.H * (metric ? 25.4 : 1)).toFixed(metric ? 1 : 2)}]`);
  return out.join('. ');
}
const upper = (t) => t.charAt(0).toUpperCase() + t.slice(1), lower = (t) => (/^T\d/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));
/** the slots that some of these checks looked at, by name: 'T-slots', 'T-slot and groove'; '' when there are none */
export function slotNames(all) {
  const some = all.filter((r) => r && r.slots), types = [...new Set(some.flatMap((r) => r.types))], many = some.reduce((n, r) => n + r.slots, 0) > types.length;
  return types.map((t) => NAMES[t] + (many ? 's' : '')).join(' and ').replace(/ and (?=.* and )/g, ', ');
}
/** what is right under its ledges too is said so, in the words for all of it */
export function sayUnder(text, all) {
  const name = slotNames(all);
  if (!name) return text;
  const whole = /^((?:The cut matches the part|All \d+ match (?:the part|their parts)|From this side (?:the cut matches|all \d+ match) the part|All of it is made(?:, in \d+ holdings)?))(?=[.,]|$)/.exec(text);
  return whole ? `${whole[1]}, under the ledges of ${/\bmatch\b/.test(whole[1]) ? 'their' : 'its'} ${name} too${text.slice(whole[1].length)}` : /^From above the cut matches/.test(text) ? `${text.replace(/\.$/, '')}. It is right under the ledges of its ${name} too` : text;
}
/** COMPARE looks from above: said beside what it finds */
export const mouthOnly = (all) => { const name = slotNames(all); return name ? `   Of its ${name} it shows the mouth${/s\b(?! and)$/.test(name) ? 's' : ''} only` : ''; };
/** the check from above ({ok, text, ...}) with this one: what is wrong under a ledge is said in the same words. leftOut: the names of the cuts that somebody left out. Then: under: the
 *  fault to look at first, above: the look from above has found something too, unsure: not all under a ledge could be checked */
export function judgeUndercut(verdict, r, len, { mm = false, leftOut = [], table = 'inch' } = {}) {
  if (!r || !verdict) return verdict;
  const faults = undercutFaults(r, len, mm, leftOut), asks = undercutAsks(r, len, mm, table), bad = faults.filter((f) => f.kind !== 'out'), out = faults.find((f) => f.kind === 'out');
  let v = verdict;
  // somebody wanted it so: it is said, and that is all
  if (out && !bad.length && !v.asked && v.ok !== false) v = { ...v, ok: null, asked: true, text: `${upper(out.text)}: you left ${/ are not/.test(out.text) ? 'them' : 'it'} out. ${v.text}`, show: true, under: out };
  if (bad.length) {
    const said = bad.length > 1 ? `${bad.slice(0, -1).map((f) => f.text).join(', ')} and ${bad.at(-1).text}` : bad[0].text, first = v.ok === false, half = v.ok === null && v.show;
    v = { ...v, ok: false, show: true, asked: false, under: bad[0], above: !!v.show, text: first ? `${v.text}. Besides, ${/^(cuts|leaves)/.test(said) ? 'it ' : ''}${lower(said)}` : `${upper(said)}${half ? `. ${v.text}` : ''}` };
    // what this side cuts has to be right before another one is made
    if (bad.some((f) => f.kind === 'deep' || f.kind === 'metal')) { delete v.then; delete v.turn; }
  }
  const unsure = !!r.failed || r.blind.length > 0 || r.other.length > 0;
  if (r.slots && !faults.length && !unsure && v.ok !== false) v = { ...v, text: sayUnder(v.text, [r]) };
  if (asks) v = { ...v, unsure, ok: unsure && v.ok ? null : v.ok, text: `${v.text.replace(/\.$/, '')}. ${asks}` };
  return v;
}
/** which way to look at such a place: {az, el, half: how much to show}: along the slot from its nearer open end, from a little above */
export function lookingAt(f) {
  const q = f.slot;
  if (!q) return { az: -60, el: 22, half: 0.9 };
  const { F } = q, [s] = F.st(f.at[0], f.at[1]), end = q.open[0] === q.open[1] ? (s - F.s0 < F.s1 - s ? 0 : 1) : q.open[0] ? 0 : 1, az = Math.atan2(F.dy, F.dx) * 180 / Math.PI + (end ? 0 : 180);
  return { az: az + 14, el: 14, half: Math.max(0.35, 1.2 * Math.min(2, (Number.isFinite(q.hi - q.lo) ? q.hi - q.lo : 0.6))) };
}
