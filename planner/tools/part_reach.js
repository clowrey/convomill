// part_reach.js - how far a tool has to reach: how long its edges (or a neck no wider than it) must be so that its shank meets
// nothing, and how far it must stick out so that the end of its holder meets nothing. The comment of a tool may say how long its
// edges are and how thick its shank is: by that a cut gets another tool, a warning or an error. What it doesn't say is taken as is
// usual, and then nothing is chosen by it, only told. Lengths are inches in the setup's program coordinates. No page and no GPU
// here (test_part_reach.mjs). Each tool's own holder and the spindle's nose: holder.js, part_holder.js.
import { needOf } from './part_holder.js';

/** the end of a holder: an ER collet nut or an end mill holder is no wider than this, mostly */
export const NOSE = 1.75;
const AIR = 0.03;                             // between it and the metal
const RUB = 0.015;                            // as near as this beside the cutter its shank rubs, with what stays for the last cut
const FAR = 12, FAR_DRILL = 45;               // no edges are longer than so many diameters
const THIN = 8;                               // an end mill longer than so many diameters is no way out

// ---------------------------------------------------------------- what the comment says
// A length stands before its word ("1.25 loc, 1/2 shank") or after it ("OAL 3 LOC 1.25"). Numbers and words that touch are a row, and a row
// that ends with a number has all of them behind their words: so no number belongs to two words. "2 flute", "90 deg" and "1/2 end mill" are no lengths.
const N = /(?<![\w./-])(\d+[\s-]+\d+\/\d+|\d+\/\d+|\d*\.?\d+)(?![\d/]|\.\d)\s*("|in\b\.?|inch(?:es)?\b|mm\b)?/gi;
const WORD = new RegExp(['(?<neck>length below (?:the )?shank\\b|neck length\\b|of neck\\b|(?<!\\b(?:long|extra|extended)\\s+)(?:reach|lbs)\\b)', '(?<thin>neck\\b(?:\\s*dia(?:meter)?\\b)?)',
  '(?<edge>length of cut\\b|(?:flute|cutting|edge|cut)\\s*length\\b(?!\\s*of\\s*cut)|of (?:flute|edge)s?\\b|loc\\b)', '(?<shank>(?:dia(?:meter)?\\.?\\s*)?sh(?:an)?k\\b(?:\\s*dia(?:meter)?\\b)?)', '(?<all>oal\\b|overall(?: length)?\\b|length overall\\b)'].map((w) => `(?<![a-z])${w}`).join('|'), 'gi');
// (what else a number can be of)
const OTHER = /^\s*-?\s*(?:fl(?:utes?)?\b|teeth\b|tooth\b|inserts?\b|deg|\u00b0|tpi\b|dia|end\b|em\b|ball\b|bull\b|drill|ream|tap\b|mill)/i;
const value = (text) => text.trim().split(/[\s-]+/).reduce((t, p) => { const [a, b] = p.split('/'); return t + (b ? a / b : +a); }, 0);
/** the lengths that are said: [{kind: 'edge', 'shank', 'neck', 'thin' (how thick a neck is) or 'all', index, text: the word with its number, n: the number as written, unit}]; D: the cutter's diameter */
function lengthsIn(said, D) {
  const out = [], own = (q) => [1, 25.4].some((k) => Math.abs(value(q.n) / k - D) < 0.011), text = said.replace(/(?<![\d.,/])(\d+),(?=\d+(?![\d.,/]|\s*-\s*\d|\s+\d+\/))/g, '$1.');       // (2,8 mm)
  let named = false;                                 // its diameter was there already
  const words = [...text.matchAll(WORD)].map((m) => ({ kind: Object.keys(m.groups).find((k) => m.groups[k] !== undefined), at: m.index, to: m.index + m[0].length })), rows = [];
  const numbers = [...text.matchAll(N)].map((m) => ({ n: m[1], unit: m[2] || '', at: m.index, to: m.index + m[0].trimEnd().length })).filter((q) => {
    const next = /^\s*/.exec(text.slice(q.to))[0].length + q.to;
    if (words.some((w) => w.at === next)) return true;
    if (!/^\w/.test(text.slice(q.to)) && !OTHER.test(text.slice(q.to))) return true;
    named ||= own(q);
    return false;
  });
  for (const q of [...words, ...numbers].sort((a, b) => a.at - b.at)) {
    const row = rows.at(-1), last = row && row.at(-1), between = last && !last.kind !== !q.kind ? text.slice(last.to, q.at) : null;
    if (between === null || !/^\s*[:=]?\s*$/.test(between) || row.told) rows.push([q]);
    else if (/[:=]/.test(between) && last.kind) { row.pop(); rows.push(Object.assign([last, q], { told: true })); } else row.push(q);
  }
  for (const row of rows.filter((r) => r.length > 1)) {
    // one number too many: the first is the cutter's diameter or how many flutes it has, or else the last one is something else's
    if (row.length > 2 && !row[0].kind && !row.at(-1).kind) { if ((own(row[0]) && !named) || (/^flute/i.test(text.slice(row[1].at)) && /^[1-9]$/.test(row[0].n) && !row[0].unit)) row.shift(); else row.pop(); }
    for (let i = row.at(-1).kind ? row.length % 2 : 0; i + 1 < row.length; i += 2) { const [a, b] = [row[i], row[i + 1]], [w, q] = a.kind ? [a, b] : [b, a]; out.push({ kind: w.kind, index: a.at, text: text.slice(a.at, b.to), n: q.n, unit: q.unit, bare: /^neck$/i.test(text.slice(w.at, w.to)) }); }
  }
  return out;
}
/** the first of a kind that makes sense: {v: inches, m: where it is said} or null. A number without a unit is in the tool's own */
function find(kind, text, D, sense) {
  const metric = /\d\s*mm\b|\bm\d/i.test(text);
  for (const m of lengthsIn(text, D)) {
    if (m.kind !== kind && !(kind === 'neck' && m.bare)) continue;
    // (a neck that is thicker than the cutter is none: "1.25 neck" is how long it is, "17/64 neck" how thick)
    const n = value(m.n), v = (m.unit ? [/^mm/i.test(m.unit) ? n / 25.4 : n] : metric ? [n / 25.4, n] : [n, n / 25.4]).find(sense);
    if (v && !(m.bare && v <= D + 1e-6)) return { v, m };
  }
  return null;
}
export const isDrill = (tool) => ((tool.profile || {}).shape || '') === 'drill' || /drill|\bream|\btap\b/i.test(tool.comment || '');
// (inserts cut less deep than half of a wide cutter. As deep as 1/25 of it, so that no inches are taken for millimetres)
const edgeIn = (text, D, drill) => find('edge', text, D, (v) => v > (/\binserts?\b/i.test(text) ? 0.03938 : 0.5) * D && v < (drill ? FAR_DRILL : FAR) * D), shankIn = (text, D) => find('shank', text, D, (v) => v >= 0.04 && v <= 3 && v > 0.2 * D);
const known = new Map(), ofTool = new WeakMap();
/**
 * {edge: how long its cutting edges (or flutes) are, said: its comment says so, shank: how thick, wide: it is known to be thicker than
 *  the cutter, free: how far up from the tip nothing is as wide as the cutter or wider, but its edges and neck; neck: that is said}
 */
export function lengthsOf(tool) {
  if (!tool) return lengthsIn1(tool);
  let r = ofTool.get(tool);
  if (!r || r.d !== tool.diameter || r.c !== tool.comment) ofTool.set(tool, r = { d: tool.diameter, c: tool.comment, l: lengthsIn1(tool) });
  return r.l;
}
function lengthsIn1(tool) {
  const text = String((tool && tool.comment) || ''), D = Number(tool && tool.diameter) || 0, key = `${D}|${text}`;
  if (known.has(key)) return known.get(key);
  const drill = isDrill(tool || {}), e = edgeIn(text, D, drill), s = shankIn(text, D), n = find('neck', text, D, (v) => v > 0.5 * D && v < FAR_DRILL * D);
  // (a jobber drill's flutes, or an end mill of the usual length)
  const usual = drill ? (D > 0.5 + 1e-6 ? 3 : Math.min(14 * D, 1.1 + 6.8 * D)) : Math.min(2.5 * D, 1.5 * D + 0.5), edge = e ? e.v : usual, shank = s ? s.v : D;
  const neck = !!n && n.v > edge + 1e-6, r = { edge, said: !!e, shank, wide: shank > D + 0.002, free: shank < D - 0.01 ? Infinity : neck ? n.v : edge, neck };
  if (known.size > 60000) known.clear();
  known.set(key, r);
  return r;
}
/** A cutter with a wide head on a thin neck, for T-slots and the like: {neck: how far it is from its end to its shank, 0: nobody has said, shank: how thick
 *  that is, as thick as the head when nobody has said}. Its neck stands in the slot's mouth (part_undercut.js), its shank has no room there */
export function neckOf(tool) { const text = String((tool && tool.comment) || ''), D = Number(tool && tool.diameter) || 0, n = find('neck', text, D, (v) => v > 0.2 * D && v < FAR * D), s = shankIn(text, D); return { neck: n ? n.v : 0, shank: s ? s.v : D }; }
/** how long it is all over, as its comment says ("3 oal"); 0: nobody has said */
export function longOf(tool) {
  if (!tool) return longIn(tool);
  let r = longs.get(tool);
  if (!r || r.d !== tool.diameter || r.c !== tool.comment) longs.set(tool, r = { d: tool.diameter, c: tool.comment, long: longIn(tool) });
  return r.long;
}
const longs = new WeakMap();
function longIn(tool) { const D = Number(tool && tool.diameter) || 0, n = find('all', String((tool && tool.comment) || ''), D, (v) => v > Math.max(0.4, 0.5 * D) && v < 40); return n ? n.v : 0; }
/** does the comment say anything a tool can be chosen by */
const tells = (l) => l.said || l.neck || l.wide;
/** how deep a pass may be: no deeper than the edges are long, where that is known */
export const passFor = (tool, deep) => { const l = lengthsOf(tool); return l.said ? Math.min(deep, 0.95 * l.edge) : deep; };
/** The same for the last cut along a wall: all of it at once where the cutter's edges are as long, or as long as an end mill's usually are (3 diameters at the most, as with tight sizes). Between two
 *  layers a step stays on the wall, as the cutter gives way a little differently in each. Deeper walls in layers of `deep` */
const ONCE = 3;
const onceFor = (tool) => { const l = lengthsOf(tool); return Math.min(ONCE * ((tool && tool.diameter) || 0), (l.said ? 0.95 : 1) * l.edge); };
export const lastPass = (tool, high, deep) => (high <= onceFor(tool) + 1e-6 ? Math.max(high, passFor(tool, deep)) : passFor(tool, deep));
/** a shank that is thicker than the cutter stays over a wall of this height */
export const staysOver = (tool, deep) => { const l = lengthsOf(tool); return !l.wide || l.free >= deep - 1e-3; };
/** and its edges are as long as this, as far as anybody has said */
export const goesDown = (tool, deep) => { const l = lengthsOf(tool); return staysOver(tool, deep) && !(l.said && l.edge < deep - 1e-3); };

/** of two the one that reaches further comes first */
export const longer = (a, b) => { const [p, q] = [a, b].map((t) => lengthsOf(t).free); return p === q ? 0 : q - p; };

/** a comment in pieces, for the fields of the tools page: {words, edge, shank}: the lengths as text in the table's unit, '' where nothing is said */
export function splitLengths(comment, diameter, mm = false) {
  const text = String(comment || ''), k = mm ? 25.4 : 1, D = (Number(diameter) || 0) / k, e = edgeIn(text, D, isDrill({ comment: text })), s = shankIn(text, D);
  const say = (q) => (!q ? '' : (!q.m.unit || /^mm/i.test(q.m.unit) === mm) && Math.abs(value(q.m.n) / k - q.v) < 1e-9 ? q.m.n.trim() : String(+(q.v * k).toFixed(mm ? 2 : 4)));
  // (the later one first: its place moves otherwise)
  const words = [e, s].filter(Boolean).sort((a, b) => b.m.index - a.m.index).reduce((t, { m }) => t.slice(0, m.index).replace(/,?\s*$/, '') + t.slice(m.index + m.text.length), text);
  return { words: words.replace(/^[\s,]+/, '').trim(), edge: say(e), shank: say(s) };
}
/** and together again: "1/2 end mill, 1.25 loc, 1/2 shank" */
export function withLengths(words, edge, shank, mm = false) {
  const say = (t, name) => (String(t || '').trim() ? `, ${String(t).trim()}${mm ? ' mm' : ''} ${name}` : '');
  return String(words || '').trim().replace(/[\s,]+$/, '') + say(edge, 'loc') + say(shank, 'shank');
}

/** the same for how long it is all over: {words, long} */
export function splitLong(comment, diameter, mm = false) {
  const text = String(comment || ''), k = mm ? 25.4 : 1, D = (Number(diameter) || 0) / k, q = find('all', text, D, (v) => v > Math.max(0.4, 0.5 * D) && v < 40);
  return q ? { words: (text.slice(0, q.m.index).replace(/,?\s*$/, '') + text.slice(q.m.index + q.m.text.length)).replace(/^[\s,]+/, '').trim(), long: String(+(q.v * k).toFixed(mm ? 2 : 4)) } : { words: text, long: '' };
}
export const withLong = (comment, long, mm = false) => (String(long || '').trim() ? `${String(comment).trim().replace(/[\s,]+$/, '')}, ${String(long).trim()}${mm ? ' mm' : ''} oal` : comment);

// ---------------------------------------------------------------- what stands round it
/** the highest of a map under a disc; g: {X0, Y0, cx, cy, nx, ny} */
function highest(g, map, x, y, r, enough = Infinity) {
  let h = -Infinity;
  const j0 = Math.max(0, Math.ceil((y - r - g.Y0) / g.cy - 0.5)), j1 = Math.min(g.ny - 1, Math.floor((y + r - g.Y0) / g.cy - 0.5));
  for (let j = j0; j <= j1; j++) {
    const dy = g.Y0 + (j + 0.5) * g.cy - y, half = Math.sqrt(Math.max(0, r * r - dy * dy));
    const i0 = Math.max(0, Math.ceil((x - half - g.X0) / g.cx - 0.5)), i1 = Math.min(g.nx - 1, Math.floor((x + half - g.X0) / g.cx - 0.5));
    for (let c = j * g.nx + i0, e = j * g.nx + i1; c <= e; c++) if (map[c] > h) h = map[c];
    if (h >= enough) return h;
  }
  return h;
}
const HOLES = ['drill', 'bore', 'plunge', 'ream', 'tap', 'thread', 'npt'], POINTED = ['spot', 'sink', 'chamfer', 'bevel', 'broken', 'engrave', 'carve', 'rounding', 'vee'];
/** how far from its place a hole's cutter goes round */
const orbit = (c) => (c.kind === 'bore' ? Math.max(0, (c.d - c.tool.diameter) / 2) : c.kind === 'thread' || c.kind === 'npt' ? Math.max(0, ((c.major || c.d) - c.tool.diameter) / 2) : 0);
/** how deep it goes into the metal that a hole begins in */
const holeDeep = (c) => Math.max(0, ...c.at.map((p) => (p.metal ?? p.top ?? p.face ?? p.from - (c.kind === 'tap' ? Math.max(0.2, 4 * c.pitch) : p.gap ?? 0.1)) - p.z));
/** how deep its edges are in the metal at once */
const biteOf = (c) => (['drill', 'plunge'].includes(c.kind) || (c.kind === 'bore' && !c.at.some((p) => p.path)) ? holeDeep(c) : c.light ? c.light.layer
  : c.layer ? Math.min(c.layer, Math.max(...c.at.map((p) => (p.from ?? Infinity) - p.z))) : 0);
const live = (c) => !c.skip && !c.error && c.tool && c.at.length > 0;

/** every place its middle comes to, a step apart: visit(x, y, z) */
function everyPlace(c, step, visit) {
  for (const p of c.at) {
    if (!p.path) { visit(p.x, p.y, p.z); continue; }
    let [x, y, z] = [p.x, p.y, Infinity];
    for (const m of p.path) {
      const X = m.x ?? x, Y = m.y ?? y, Z = m.z ?? z;
      if (m.g > 1 && z < Infinity) {
        const r = Math.hypot(x - m.cx, y - m.cy), a = Math.atan2(y - m.cy, x - m.cx);
        let w = Math.atan2(Y - m.cy, X - m.cx) - a;
        if (m.g === 3) { while (w <= 1e-9) w += 2 * Math.PI; } else while (w >= -1e-9) w -= 2 * Math.PI;
        const n = Math.max(2, Math.ceil(Math.abs(w) * r / step));
        for (let i = 1; i <= n; i++) visit(m.cx + r * Math.cos(a + w * i / n), m.cy + r * Math.sin(a + w * i / n), z + (Z - z) * i / n);
      } else if (z < Infinity) {
        const n = Math.max(1, Math.ceil(Math.hypot(X - x, Y - y) / step));
        for (let i = 1; i <= n; i++) visit(x + (X - x) * i / n, y + (Y - y) * i / n, z + (Z - z) * i / n);
      } else if (Z < Infinity) visit(X, Y, Z);
      [x, y, z] = [X, Y, Z];
    }
  }
}

/** the metal as it is cut away, on a coarse map: never less of it than there is.
 *  g: {view: viewOf() of the finished part or null, stock: {min, max}, jaws: {top, x, y} or null, guard: [{x0, y0, x1, y1}] the clamps, clamps: how high they are}; more: how far round the part it is known */
function groundOf(g, more = NOSE / 2 + 0.6) {
  const s = g.stock, v = g.view, b = v ? { x0: v.X0, y0: v.Y0, x1: v.X0 + v.nx * v.cx, y1: v.Y0 + v.ny * v.cy } : { x0: s.min[0], y0: s.min[1], x1: s.max[0], y1: s.max[1] };
  // round the part as far as a holder beside its edge reaches
  const rim = more, X0 = b.x0 - rim, Y0 = b.y0 - rim, w = b.x1 - b.x0 + 2 * rim, h = b.y1 - b.y0 + 2 * rim;
  const cell = Math.max(0.02, Math.max(w, h) / 150), nx = Math.ceil(w / cell), ny = Math.ceil(h / cell), m = { X0, Y0, cx: cell, cy: cell, nx, ny }, top = s.max[2];
  const part = new Float32Array(nx * ny).fill(-Infinity), metal = new Float32Array(nx * ny).fill(-Infinity), clamp = new Float32Array(nx * ny).fill(-Infinity);
  if (v) {
    const col = Int32Array.from({ length: v.nx }, (_q, i) => Math.floor((v.X0 + (i + 0.5) * v.cx - X0) / cell));
    for (let j = 0, c = 0; j < v.ny; j++) { const row = Math.floor((v.Y0 + (j + 0.5) * v.cy - Y0) / cell) * nx; for (let i = 0; i < v.nx; i++, c++) { const z = v.height[c], q = row + col[i]; if (z > part[q]) part[q] = z; } }
  }
  const raise = (map, [x0, y0, x1, y1, z]) => { for (let j = Math.max(0, Math.floor((y0 - Y0) / cell)); j <= Math.min(ny - 1, Math.floor((y1 - Y0) / cell)); j++) for (let i = Math.max(0, Math.floor((x0 - X0) / cell)); i <= Math.min(nx - 1, Math.floor((x1 - X0) / cell)); i++) if (z > map[j * nx + i]) map[j * nx + i] = z; };
  raise(metal, [s.min[0], s.min[1], s.max[0], s.max[1], top]);
  // what holds it is never cut away. (How long the jaws are nobody has said.)
  const held = (g.guard || []).map((q) => [q.x0, q.y0, q.x1, q.y1, q.top ?? g.clamps ?? top]);
  for (const q of held) raise(clamp, q);
  if (g.jaws && g.jaws.y) held.push([X0, Y0, X0 + w, s.min[1] - cell, g.jaws.top], [X0, s.max[1] + cell, X0 + w, Y0 + h, g.jaws.top]);
  if (g.jaws && g.jaws.x) held.push([X0, Y0, s.min[0] - cell, Y0 + h, g.jaws.top], [s.max[0] + cell, Y0, X0 + w, Y0 + h, g.jaws.top]);
  for (const q of held) if (q[4] > -Infinity) { raise(metal, q); raise(part, q); }
  const high = Math.max(top, ...held.map((q) => q[4])), low = new Float32Array(nx * ny).fill(Infinity), goesOn = s.min[0] < X0 || s.min[1] < Y0 || s.max[0] > X0 + w || s.max[1] > Y0 + h;
  let cells = [], beyond = Infinity, deepest = Infinity, seen = -1;          // seen: the place that under() went by
  return {
    high,
    /** where this cut's cutter comes to -> how deep it gets */
    follow(c) {
      for (const q of cells) low[q] = Infinity;
      cells = [];
      beyond = deepest = Infinity;
      everyPlace(c, cell, (x, y, z) => {
        const i = Math.floor((x - X0) / cell), j = Math.floor((y - Y0) / cell);
        if (z < deepest) deepest = z;
        if (i < 0 || j < 0 || i >= nx || j >= ny) { if (z < beyond) beyond = z; return; }
        const q = j * nx + i;
        if (low[q] === Infinity) cells.push(q);
        if (z < low[q]) low[q] = z;
      });
      return deepest;
    },
    /** how far its tip ever is below the highest thing within r of its middle, or a little more */
    under(r) {
      const R = r + 1.42 * cell;
      let best = beyond < Infinity ? top - beyond : -Infinity;
      seen = -1;
      const take = (q) => { const h = look(q) - low[q]; if (h > best) { best = h; seen = q; } };
      const look = (q) => {
        const i = q % nx, x = X0 + (i + 0.5) * cell, y = Y0 + ((q - i) / nx + 0.5) * cell, z = highest(m, metal, x, y, R, high);
        return goesOn && (x - R < X0 || y - R < Y0 || x + R > X0 + w || y + R > Y0 + h) ? Math.max(top, z) : z;
      };
      // the deepest places first: mostly the block's top is beside one of them, and that is all there is to know
      for (const q of cells) if (low[q] < deepest + 1e-5) { take(q); if (best >= high - deepest - 1e-5) return best; }
      for (const q of cells.filter((c) => low[c] >= deepest + 1e-5 && high - low[c] > best).sort((a, c) => low[a] - low[c])) { if (high - low[q] <= best) break; take(q); }
      return best;
    },
    /** where that was, for a disc of this radius: {at: [x, y, z] of the tip, what stands there} */
    spot(r) {
      if (seen < 0) return { at: null, what: 'block' };
      const i = seen % nx, x = X0 + (i + 0.5) * cell, y = Y0 + ((seen - i) / nx + 0.5) * cell, R = r + 1.42 * cell;
      let k = -1;
      for (let q = 0; q < metal.length; q++) if ((k < 0 || metal[q] > metal[k]) && Math.hypot(X0 + (q % nx + 0.5) * cell - x, Y0 + (Math.floor(q / nx) + 0.5) * cell - y) < R) k = q;
      const px = X0 + (k % nx + 0.5) * cell, py = Y0 + (Math.floor(k / nx) + 0.5) * cell, out = px < s.min[0] || px > s.max[0] || py < s.min[1] || py > s.max[1];
      return { at: [x, y, low[seen]], what: k < 0 ? 'block' : clamp[k] >= metal[k] - 1e-6 ? 'beside' : out && g.jaws ? 'vise' : part[k] >= metal[k] - 0.01 ? 'part' : 'block' };
    },
    /** what it takes is gone */
    cut(c) {
      // (what a head takes is under metal that stays)
      if (POINTED.includes(c.kind) || ['tap', 'thread', 'npt', 'under'].includes(c.kind)) return;
      const R = (c.kind === 'bore' ? c.d : c.tool.diameter) / 2 - 0.71 * cell, bull = c.kind === 'surface' && (c.tool.profile || {}).shape === 'bull' ? c.tool.profile.corner_radius : 0, ball = bull || (c.kind === 'surface' ? c.tool.diameter / 2 : 0), flat = bull ? c.tool.diameter / 2 - bull : 0;
      if (R <= 0) return;
      const n = Math.floor(R / cell), half = Array.from({ length: 2 * n + 1 }, (_v, b) => Math.floor(Math.sqrt(R * R - (b - n) ** 2 * cell * cell) / cell));
      for (const q of cells) {
        const z = low[q], i = q % nx, j = (q - i) / nx;
        for (let b = Math.max(-n, -j); b <= Math.min(n, ny - 1 - j); b++) {
          const mid = q + b * nx, a = half[b + n], e = mid + Math.min(a, nx - 1 - i);
          for (let k = mid - Math.min(a, i); k <= e; k++) if (metal[k] > z) {
            const t = Math.max(part[k], ball ? z + ball - Math.sqrt(Math.max(0, ball * ball - Math.max(0, Math.sqrt((k - mid) ** 2 + b * b) * cell - flat) ** 2)) : z);
            if (metal[k] > t) metal[k] = t;
          }
        }
      }
    },
    /** as under(), but as exactly as the part is known, and only when it is more than this: for a shank */
    beside(c, r, more) {
      if (!v) return Math.max(more, this.under(r - 0.71 * cell));
      const at = new Map(), xs = [], ys = [], zs = [], step = 1.5 * v.cx;
      everyPlace(c, step, (x, y, z) => { if (high - z <= more) return; const k = Math.floor((y - Y0) / step) * 65536 + Math.floor((x - X0) / step), q = at.get(k); if (q === undefined) { at.set(k, xs.length); xs.push(x); ys.push(y); zs.push(z); } else if (z < zs[q]) { xs[q] = x; ys[q] = y; zs[q] = z; } });
      // what stands there and is no part: the map says it, a square off at most
      const stock = metal.map((z, q) => (z > part[q] + 0.01 ? z : clamp[q]));
      let best = more;
      for (const q of zs.map((_z, n) => n).sort((a, c2) => zs[a] - zs[c2])) {
        const [x, y, z] = [xs[q], ys[q], zs[q]];
        if (high - z <= best) break;
        if (highest(m, metal, x, y, r + 1.42 * cell, high) - z <= best) continue;
        best = Math.max(best, highest(v, v.height, x, y, r + 0.3 * v.cx, high) - z, highest(m, stock, x, y, r, high) - z);
      }
      return best;
    },
  };
}

/** does this ball's shank stay clear of the finished part, all over these curved faces? view: viewOf(), r: one of regionsOf() (part_surface.js) */
export function clearOf(view, r, ball) {
  const l = lengthsOf(ball);
  if (!l.wide) return true;
  r.clear ||= new Map();
  const key = `${l.shank} ${l.free}`, { nx, X0, Y0, cx, cy, height } = view;
  // (what a thicker shank that begins lower is clear of, this one is too; and where a thinner one that begins higher hits, this one does)
  if (!r.clear.has(key)) for (const [k, ok] of r.clear) { const [shank, free] = k.split(' ').map(Number); if (ok ? shank >= l.shank && free <= l.free : shank <= l.shank && free >= l.free) { r.clear.set(key, ok); break; } }
  if (!r.clear.has(key)) {
    let ok = true;
    for (const f of view.faces) if (ok && r.faces.some((q) => q.index === f.index)) for (let t = f.t0 * 9; ok && t < (f.t0 + f.t) * 9; t += 9) {
      view.over(t, (c, z) => { const i = c % nx, j = (c - i) / nx; if (ok && !((i + 2 * j) % 5) && highest(view, height, X0 + (i + 0.5) * cx, Y0 + (j + 0.5) * cy, l.shank / 2) > z + l.free) ok = false; });
    }
    r.clear.set(key, ok);
  }
  return r.clear.get(key);
}

/** how high the finished part stands within r of a place */
export const standsBeside = (view, x, y, r) => highest(view, view.height, x, y, r);

/**
 * For the cuts of a finished plan, in their order: how far each tool must stick out of a holder this wide, and of its own, and how long its edges, or
 * a neck no wider than it, must be. g: as groundOf() has it, and holders: what the shop has said of them (holder.js).
 * -> [{tool, out, edge, bite: the deepest its edges are in the metal at once, deep: how far below the block's top it goes, of: the tool, cuts: [{c, out, edge, hit: it is too short for its holder to stay clear, or null (needOf() in part_holder.js)}]}]
 */
export function reachOf(cuts, g, nose = NOSE) {
  const tools = new Map(), all = cuts.filter(live), rows = [];
  let far = 0;
  const wide = (r) => { if (r > nose / 2 + 0.55) far = Math.max(far, r); }, own = (c, at, base, deep, wide) => needOf(c.tool, at, { deep, base, orbit: orbit(c), air: AIR, holders: g.holders, wide });
  const at = groundOf(g);
  for (const c of all) {
    const low = at.follow(c), D = c.tool.diameter, base = Math.max(0, at.under(Math.max(nose, D) / 2 + orbit(c))) + AIR, mine = own(c, at, base, low, wide);
    const bite = biteOf(c), edge = POINTED.includes(c.kind) || c.kind === 'under' ? 0 : HOLES.includes(c.kind) ? holeDeep(c) : null;
    rows.push({ c, base, low, bite, edge, mine });
    at.cut(c);
    if (edge === null) rows[rows.length - 1].edge = Math.max(bite, at.under(D / 2 + RUB));
  }
  // (something wide gets below what stands round the part: that has to be known further out)
  if (far) { const at = groundOf(g, far + 0.1); for (const r of rows) { r.low = Math.min(r.low, at.follow(r.c)); r.mine = own(r.c, at, r.base, r.low, () => {}); at.cut(r.c); } }
  for (const { c, low, bite, edge, mine: { out, hit } } of rows) {
    const r = { out, edge, bite, deep: Math.max(0, g.stock.max[2] - low) }, t = tools.get(c.tool.tool) || { tool: c.tool.tool, out: 0, edge: 0, bite: 0, deep: 0, of: c.tool, cuts: [] };
    for (const k of Object.keys(r)) t[k] = Math.max(t[k], r[k]);
    t.cuts.push({ c, out, edge, hit });
    tools.set(t.tool, t);
  }
  return [...tools.values()];
}
/** A length to set a tool by: up to the next 0.05 in, or the next whole millimetre, and never less than 1/4 in or 6 mm: nobody sets a cutter 0.05 out, for a letter that is hardly deeper than that */
export const stickOut = (v, mm) => (mm ? Math.max(6, Math.ceil(v * 25.4 - 1e-6)) : Math.max(0.25, Math.ceil(v * 20 - 1e-6) / 20));
const text = (v, mm) => (mm ? `${+(v * 25.4).toFixed(1)} mm` : `${+v.toFixed(2)} in`);
/** what is kept with a program of each of its tools: [{tool, out, deep, say: what nobody has said of it but it must have, or '', short: only where its holder would hit something even so: {key: the cut's, need, most: how far it can stick out, sure, at, what, name, nose}}] */
export function sticksOf(cuts, g, mm) {
  return reachOf(cuts, g).map((t) => {
    const neck = Math.max(0, ...t.cuts.map(({ c }) => c.neck || 0)), bad = t.cuts.filter((q) => q.hit).sort((a, b) => (b.hit.need - b.hit.most) - (a.hit.need - a.hit.most))[0], short = bad ? { short: { key: bad.c.key || '', ...bad.hit, need: +bad.hit.need.toFixed(4), most: +bad.hit.most.toFixed(4), at: bad.hit.at && bad.hit.at.map((v) => +v.toFixed(4)) } } : {};
    if (neck || t.cuts.every(({ c }) => c.kind === 'under')) return { tool: t.tool, out: +t.out.toFixed(4), deep: +t.deep.toFixed(4), say: neck ? `its neck must be ${text(Math.ceil(neck * 100 - 1e-4) / 100, mm)} long` : '', ...short };
    const l = lengthsOf(t.of), drill = isDrill(t.of), quiet = tells(l) || t.cuts.every(({ c }) => ['tap', 'thread', 'npt', 'ream'].includes(c.kind));
    const say = quiet ? '' : t.bite > l.edge + 0.005 ? `its ${drill ? 'flutes' : 'edges'} must be ${text(t.bite, mm)} long` : t.edge > l.edge + 0.005 ? `it goes ${text(t.edge, mm)} down beside a wall: its edges, or a neck no thicker than it, must be that long` : '';
    return { tool: t.tool, out: +t.out.toFixed(4), deep: +t.deep.toFixed(4), wall: +t.edge.toFixed(4), say, ...short };
  });
}

// ---------------------------------------------------------------- what follows from it
const kept = new WeakMap();
/** The tools that are not taken for a cut: never (the shank would hit), or rather not (there is a longer one). They are kept for the next
 *  plan of the same setup when that is the very same one: sign is all that this depends on, what was chosen by hand too. (Found for other
 *  choices they could leave out a tool that these ones never made too short: then a program would hang on what was planned before) */
export function barsOf(setup = null, sign = '') {
  const was = setup && kept.get(setup);
  if (was && was.sign === sign) return was;
  const sets = { never: new Map(), rather: new Map() }, id = (t) => `${t.tool} ${t.diameter} ${t.comment}`, has = (what) => (key, t) => { const s = sets[what].get(key); return !!s && s.has(id(t)); };
  const bars = { sign, rounds: 0, never: has('never'), rather: has('rather'), add: (what, key, tools) => { if (!sets[what].has(key)) sets[what].set(key, new Set()); for (const t of tools) sets[what].get(key).add(id(t)); } };
  if (setup) kept.set(setup, bars);
  return bars;
}

const ROUGH = ['pocket', 'rest', 'outline', 'trim', 'bulk', 'face', 'hollow', 'trough'];
/**
 * Looks at the cuts whose tools are known to be short, or to have a thick shank. Another tool is taken where there is one: then this is
 * true, and the plan is to be made again with the same bars. Else the cut gets a note (c.rubs: a warning too), or an error.
 * o: {g: as groundOf() has it, bars, over: what was chosen by hand, warnings, mm, early: not all is planned yet: only what makes another tool or an error}
 */
export function checkReach(list, o) {
  const cuts = list.filter(live), { bars, g } = o, high = Math.max(g.stock.max[2], (g.guard || []).length ? g.clamps ?? -Infinity : -Infinity), say = (v) => text(v, o.mm);
  const doubt = new Set(cuts.filter((c) => { if (c.kind === 'under') { const { neck } = neckOf(c.tool); return neck > 0 && neck < high - Math.min(...c.at.map((p) => p.z)); } const l = lengthsOf(c.tool); return tells(l) && ((l.free < high - Math.min(...c.at.map((p) => p.z))) || (l.said && l.edge < Math.max(biteOf(c), HOLES.includes(c.kind) ? holeDeep(c) : 0))); }));
  if (!doubt.size) return false;
  const at = groundOf(g), last = Math.max(...[...doubt].map((c) => cuts.indexOf(c)));
  const may = bars.rounds < 8;
  let again = false;
  for (const c of cuts.slice(0, last + 1)) {
    at.follow(c);
    at.cut(c);
    if (doubt.has(c)) look(c);
  }
  if (again) bars.rounds += 1;
  return again;

  function look(c) {
    const t = c.tool, l = lengthsOf(t), D = t.diameter, T = `T${t.tool}`, hole = HOLES.includes(c.kind), deep = hole ? holeDeep(c) : 0, bite = biteOf(c);
    // a wide head's neck stands in the slot's mouth: it has to be long enough for the shank to stay over all that is beside it
    if (c.kind === 'under') {
      const { neck, shank } = neckOf(t), need = shank > ((t.profile || {}).neck_dia || 0) + 1e-3 ? at.beside(c, shank / 2, neck) : 0;
      return need > neck + 1e-3 ? never(need, `${T}'s neck ends ${say(neck)} over its end. ${say(need)} down its shank would hit the metal beside it: that takes one with a longer neck`, (q, n) => { const k = neckOf(q); return !k.neck || k.neck >= n - 1e-3; }) : undefined;
    }
    const long = l.neck ? `${T}'s neck is ${say(l.free)} long` : `${T}'s edges are ${say(l.edge)} long`;
    // a shank that is thicker than the cutter, in its way anywhere
    if (l.wide) {
      const need = at.beside(c, l.shank / 2 + orbit(c), Math.max(l.free, deep));
      if (need > l.free + 1e-3) return never(need, `${T}'s shank is ${say(l.shank)} thick and begins ${say(l.free)} over its tip${l.said || l.neck ? '' : ' (its comment doesn\'t say, that is usual)'}. ${say(need)} down it would hit the metal beside it: that takes one with a longer neck or longer edges`, staysOver);
    }
    if (POINTED.includes(c.kind)) return undefined;
    // what goes round in a hole does so as deep as the hole is; and nothing is cut above the edges
    if (c.kind === 'bore' && l.said && bite > l.edge + 1e-3 && !(c.pilot && (c.d - D) / 2 <= 0.03)) return never(bite, `${long}, this hole is ${say(bite)} deep: that takes a longer end mill`, goesDown);
    if (!hole && l.said && bite > l.edge + 1e-3) return never(bite, `${long}: too short for a layer of ${say(bite)}`, goesDown);
    if (c.kind === 'drill' || (c.kind === 'plunge' && c.use !== 'counterbore')) {
      if (!l.said || deep <= l.edge + 1e-3) return undefined;
      const words = `${T}'s ${c.kind === 'drill' ? 'flutes' : 'edges'} are ${say(l.edge)} long and it goes ${say(deep)} down: `;
      if (deep > l.edge + D) return rather(deep, `${words}the chips can't get out. That takes a longer one`, true);
      return rather(deep, `${words}chips pack in it`);
    }
    if (c.kind === 'ream') return l.said && deep > l.edge + 1e-3 ? rather(deep, `${T}'s flutes are ${say(l.edge)} long and it goes ${say(deep)} down`) : undefined;
    if (c.kind === 'tap') return l.said && l.free < Infinity && l.shank >= D && !l.neck && deep > l.edge + 1e-3 ? rather(deep, `${T}'s threads are ${say(l.edge)} long and it goes ${say(deep)} deep: its shank must be thinner than the hole`) : undefined;
    if (c.kind === 'bore' && l.said && deep > l.free + 1e-3) return rather(deep, `${long}, this hole is ${say(deep)} deep: its shank would rub`);
    if (hole || l.free === Infinity) return undefined;
    const need = at.beside(c, D / 2 + RUB, l.free);
    if (need <= l.free + 1e-3) return undefined;
    if (ROUGH.includes(c.kind)) { if (!o.early) c.notes = new Set([`its ${l.neck ? 'neck' : 'edges'} reach${l.neck ? 'es' : ''} ${say(l.free)} up and it goes ${say(need)} down: its shank rubs a little on what stays for the last cut`, ...c.notes]); return undefined; }
    return rather(need, `${long}, this wall is ${say(need)} deep: its shank would rub`);

    /** does: what another one must do to be any better */
    function never(need1, words, does) {
      const key = c.kind === 'hollow' ? 'hollow' : c.key.replace(/ rest \d$/, ''), others = (c.choices || []).filter((q) => q !== t && q.use === t.use && !bars.never(key, q)), bad = others.filter((q) => !does(q, need1));
      // (another ball for curved faces takes long to work out: once)
      if (may && !mine() && !bars.never(key, t) && others.length > bad.length && (c.kind !== 'surface' || !bars.balls)) { if (c.kind === 'surface') bars.balls = true; bars.add('never', key, [t, ...bad]); again = true; } else c.error = words;
    }
    function rather(need1, words, bad = false) {
      const reach = (q) => { const k = lengthsOf(q); return hole ? k.edge : k.free; }, corner = c.kind === 'walls' && c.of ? 2 * (c.of.corner || 0) : 0;
      const others = (c.choices || []).filter((q) => q !== t && q.use === t.use && !bars.never(c.key, q) && !bars.rather(c.key, q));
      // no bigger one than its corners allow, and none that is thin for that length
      const good = others.filter((q) => reach(q) >= need1 && !(lengthsOf(q).wide && lengthsOf(q).free < need1) && (hole || (THIN * q.diameter >= need1 && q.diameter <= Math.max(D, corner) + 1e-3)));
      // (one that was taken all the same is the only way)
      if (may && !mine() && !bars.rather(c.key, t) && good.length && c.kind !== 'surface') { bars.add('rather', c.key, [t, ...others.filter((q) => reach(q) < need1)]); again = true; return; }
      if (bad) { c.error = words; return; }
      if (o.early) return;
      c.rubs = words;
      c.notes = new Set([words, ...c.notes]);
      o.warnings.push(`${c.title}: ${words}`);
    }
    function mine() { const own = (o.over || {})[c.key]; return !!own && own.tool === t.tool; }
  }
}
