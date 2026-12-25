// no_hole.js - a tap, a reamer or a boring bar that goes into metal where the program has made no hole before: it breaks, or the part is lost. For any program that has moves, also one
// typed by hand or written in the conversational language; one from elsewhere is looked at closer. What a tool is, the program's own words say first, then its cycle, then
// the tool table. A hole may be there already, from a casting or an earlier program: so it is asked, and nothing is forbidden. Lengths are inches. Pure: no page (test_no_hole.mjs).
import { toolsInRemarks, toolsSaid } from '../tools/tool_remarks.js';
import { toolUse } from '../part_cam.js';
import { parseToolCommentProfile } from '../tools/tool_comment.js';

const NAMES = { tap: 'a tap', ream: 'a reamer', boring: 'a boring bar' };

/** the lines that tap or bore by a cycle: Map line -> 'tap' | 'boring'. A cycle goes on over the lines after it, until another one or a plain move */
function cyclesOf(text) {
  const out = new Map();
  let on = '';
  text.split('\n').forEach((l, i) => {
    const code = l.replace(/\([^)]*\)|;.*$/g, '').toUpperCase(), sub = /O<DP_HOLE>\s*CALL((?:\s*\[[^\]]*\])+)/.exec(code);
    // (the conversational language's hole cycle: its sixth number is 4 for a tap, 5 and 7 for a bore)
    if (sub) { const n = Number((sub[1].match(/\[([^\]]*)\]/g)[5] || '').slice(1, -1)), use = { 4: 'tap', 5: 'boring', 7: 'boring' }[n]; if (use) out.set(i + 1, use); return; }
    for (const m of code.matchAll(/G0*(\d+(?:\.\d)?)(?![\d.])/g)) { const g = m[1]; if (g === '84' || g === '74') on = 'tap'; else if (['85', '86', '88', '89'].includes(g)) on = 'boring'; else if (['0', '1', '2', '3', '80', '81', '82', '83', '73', '76', '87'].includes(g) || /^33/.test(g)) on = ''; if (g === '33.1') out.set(i + 1, 'tap'); }
    if (on && /[XYZ]/.test(code)) out.set(i + 1, on);
  });
  return out;
}

/** does the program call subprograms of its own, or in other files, whose moves are not among these? Then nobody knows here what they cut */
function unread(text, segs) {
  const lines = text.split('\n').map((l) => l.replace(/\([^)]*\)|;.*$/g, '').trim().toUpperCase()), at = new Map(), name = (l, word) => (new RegExp(`^O\\s*(\\d+|<[^>]+>)\\s*${word}\\b`).exec(l) || [])[1];
  lines.forEach((l, i) => { const a = name(l, 'SUB'), b = name(l, 'ENDSUB'); if (a) at.set(a, [i + 1, Infinity]); else if (b && at.has(b)) at.get(b)[1] = i + 1; });
  const read = new Set(segs.map((s) => s.line));
  return lines.some((l, i) => {
    if (/(^|[^A-Z<])M98(?!\d)/.test(l)) return true;
    const n = name(l, 'CALL');
    if (!n || /^<DP_/.test(n)) return false;                              // (those of the conversational language are known)
    const [from, to] = at.get(n) || [0, 0];
    if (!to) return !read.has(i + 1);
    for (let k = from + 1; k < to; k++) if (/[XYZ]\s*[-+.\d#[]/.test(lines[k - 1]) && read.has(k)) return false;
    return !read.has(i + 1);
  });
}

/**
 * o: {segs: the program's moves, text: its G-code, table: [{tool, diameter: inches, comment}], stock: {min, max} or null, until: the line where the part is turned over (how it lies from there on is another matter), or 0, mm}
 * -> [{tool, use: 'tap' | 'ream' | 'boring', line, at: [x, y, z], seg, deep, places: in how many}], by where they come
 */
export function withoutHole(o) {
  const text = String(o.text || ''), said = new Map([...toolsInRemarks(text, o.mm), ...toolsSaid(text, o.mm)]), cycles = cyclesOf(text), rows = new Map((o.table || []).map((t) => [t.tool, { ...t, profile: t.profile || parseToolCommentProfile(t.comment, t.diameter) }])), top = o.stock ? o.stock.max[2] : 0, uses = new Map(), found = new Map(), made = [];
  const useOf = (s) => {
    if (!uses.has(s.tool)) { const a = said.get(s.tool), b = rows.get(s.tool); uses.set(s.tool, (a && (/\bboring\b/i.test(a.words) ? 'boring' : a.use)) || (b ? toolUse(b) : '')); }
    const own = uses.get(s.tool), by = cycles.get(s.line);
    // (a boring cycle feeds a reamer as well, and an end mill or a drill may be fed by one)
    return NAMES[own] ? own : by === 'tap' ? 'tap' : '';
  };
  const radius = (n) => { const a = said.get(n), b = rows.get(n); return Math.max(a ? a.d : 0, b ? b.diameter : 0) / 2 || 0.05; };
  /** how deep the metal is gone at this place by now, as far as anything went there */
  const goneTo = (x, y) => {
    let z = Infinity;
    for (const { p, q, r } of made) {
      if (Math.min(p[0], q[0]) - r > x || Math.max(p[0], q[0]) + r < x || Math.min(p[1], q[1]) - r > y || Math.max(p[1], q[1]) + r < y) continue;
      const u = q[0] - p[0], v = q[1] - p[1], l = u * u + v * v, t = l ? Math.max(0, Math.min(1, ((x - p[0]) * u + (y - p[1]) * v) / l)) : 0;
      if (Math.hypot(p[0] + t * u - x, p[1] + t * v - y) < r) z = Math.min(z, p[2], q[2]);
    }
    return z;
  };
  /** is a plug that something has gone round, right through the block, smaller than this tool? Then it has fallen out, and there is a hole */
  const goneRound = (x, y, r0) => {
    if (!o.stock) return false;
    const seen = new Set(), all = 24;
    for (const { p, q, r } of made) {
      if (Math.max(p[2], q[2]) > o.stock.min[2] + 1e-3) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.02));
      if (n > 5000) continue;
      for (let k = 0; k <= n; k++) { const u = p[0] + k / n * (q[0] - p[0]) - x, v = p[1] + k / n * (q[1] - p[1]) - y; if (Math.hypot(u, v) - r < r0) seen.add(Math.floor(all * (Math.atan2(v, u) / (2 * Math.PI) + 1)) % all); }
      if (seen.size === all) return true;
    }
    return false;
  };
  if (unread(text, o.segs || [])) return [];
  for (const [i, s] of (o.segs || []).entries()) {
    if (o.until && s.line >= o.until) break;
    if (!s.tool || s.type === 'probe') continue;
    const use = useOf(s);
    if (!use) { if (s.type !== 'rapid') { const pts = s.points && s.points.length > 1 ? s.points : [s.start, s.end], r = radius(s.tool); for (let k = 1; k < pts.length; k++) if (Math.min(pts[k][2], pts[k - 1][2]) < top) made.push({ p: pts[k - 1], q: pts[k], r }); } continue; }
    const [x, y, z] = s.end;
    // (tapping with the spindle, G33.1, is drawn as a rapid move)
    if ((s.type === 'rapid' && cycles.get(s.line) !== 'tap') || z >= s.start[2] - 1e-6 || Math.hypot(x - s.start[0], y - s.start[1]) > 1e-4) continue;
    if (o.stock && (x < o.stock.min[0] || x > o.stock.max[0] || y < o.stock.min[1] || y > o.stock.max[1])) continue;
    // from where it goes in: over the metal, or in the bottom of a pocket
    const from = Math.min(s.start[2], top), deep = from - z;
    if (deep < 0.06 || goneTo(x, y) <= z + 0.6 * deep || (use !== 'tap' && goneRound(x, y, radius(s.tool)))) continue;
    const had = found.get(s.tool), key = `${x.toFixed(3)} ${y.toFixed(3)}`;
    if (had) had.keys.add(key); else found.set(s.tool, { tool: s.tool, use, line: s.line, at: [x, y, z], seg: i, deep, keys: new Set([key]) });
  }
  return [...found.values()].map(({ keys, ...q }) => ({ ...q, places: keys.size }));
}
/** one of them in words; place(v): a coordinate as the page writes it */
export const noHoleWords = (q, place) => `T${q.tool} is ${NAMES[q.use]}, and this program makes no hole for it at X${place(q.at[0])} Y${place(q.at[1])}${q.places > 1 ? ` and ${q.places - 1} more ${q.places > 2 ? 'places' : 'place'}` : ''}`;
/** all of them for Get ready: '' when there is nothing */
export const noHoleTold = (list, place) => (list.length ? `${list.map((q) => noHoleWords(q, place)).join('. ')}. In full metal ${list.length > 1 ? 'they break' : 'it breaks'}. Are the holes there already?` : '');
