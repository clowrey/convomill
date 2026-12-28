// run_now.js - what the big view says of a run (next_run.js): when somebody is needed next and for what, and how long that is and until the end. Pure functions over
// what the page has already: the time line (timeline() in next_steps.js), the program's tool changes, and the places where it waits, which the service finds
// for the calls too (stops_of() in alerts.py). No page here (node --test test_next_run.mjs). Times are minutes of cutting, as programmed, until pace makes them real.

import { shareAtSeg } from '../../planner/read-program/next_steps.js';

/** The run was given up in the middle. The service says so (run_over: had it come to its end?), also while nobody has heard yet of an E-stop or a fault. Or a fault has come since it began (faults: how many there had been), and the last place it was seen at is well before the end. was, s: the state before and
 *  this one, in which nothing runs any more. Such a run is no finished part */
export const gaveUp = (was, s, faults, line) => !!was && was.prog_version === s.prog_version && (s.run_over === false || (s.fault_count > faults && !!was.live_seg)) && (s.run_over === false || line.total * (1 - shareAtSeg(line, was.live_seg.idx, was.live_seg.t)) > 0.05);

/** the first move at or after this line of the G-code */
export function moveAtLine(segments, line) {
  let lo = 0, hi = segments.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (Number(segments[mid].line) < line) lo = mid + 1; else hi = mid; }
  return lo;
}
/**
 * Every moment at which somebody is needed, in their order: [{at: minutes from the top, kind: 'tool' | 'turn' | 'clamps' | 'stop' | 'end', line, tool, k: which holding a turn leads to}].
 * o: {line: the time line, segments, changes: [[line, tool]], stops: [[line, kind, only with optional stops on]], stations: stationsOf()'s or [], optional: they are on, changer: the
 * machine changes tools itself, and nobody is needed for that}
 */
export function needsOf({ line, segments = [], changes = [], stops = [], stations = [], optional = false, changer = false }) {
  if (!segments.length || !line || !(line.total > 0)) return [];
  const out = [], put = (ln, more) => { const seg = moveAtLine(segments, ln); out.push({ at: line.at[Math.min(seg, segments.length)], line: ln, ...more }); };
  let tool = null;
  for (const [ln, t] of changes) { if (t !== tool && !changer) put(Number(ln), { kind: 'tool', tool: Number(t) }); tool = t; }
  for (const [ln, kind, only] of stops) if (!only || optional) { const k = kind === 'turn' ? stations.findIndex((s) => s.stop === ln) : -1; put(Number(ln), { kind, ...(k > 0 ? { k } : {}) }); }
  out.sort((a, b) => a.at - b.at || a.line - b.line);
  return [...out, { at: line.total, kind: 'end', line: Infinity }];
}
const HERE = 1e-4;          // minutes: what is so near is the one it stands at
/**
 * Where a run is: {left: minutes until somebody is needed, next: for what (needsOf()'s), also: what comes right with it, end: minutes until the end, share: 0 to 1, changes: how many times
 * a tool is put in by hand until the end}. at: minutes from the top; pace: how many times as long it really takes, Infinity: the feed is at 0
 */
export function whereIs(needs, total, at, pace = 1) {
  const ahead = needs.filter((q) => q.at > at + HERE), next = ahead[0] || null;
  return { left: next ? (next.at - at) * pace : 0, next, also: next && next.kind !== 'end' ? ahead.slice(1).filter((q) => q.kind !== 'end' && q.at - next.at < HERE) : [], end: Math.max(0, total - at) * pace, share: total > 0 ? Math.min(1, at / total) : 0, changes: ahead.filter((q) => q.kind === 'tool').length };
}
/** the moment it stands at while it waits, minutes from the top; 0: at none of the program's own. at: where it is by its place; tool: the one it asks for, or null; line: of the G-code */
export function standsAt(needs, at, { tool = null, line = 0 }) {
  const q = tool !== null ? needs.find((n) => n.kind === 'tool' && n.tool === tool && n.at >= at - HERE) : needs.find((n) => /^(turn|clamps|stop)$/.test(n.kind) && Math.abs(n.line - line) <= 2);
  return q ? q.at : 0;
}
/** minutes to be read from three steps away: no seconds that run */
export function roughly(minutes) {
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'under 1 min';
  const m = Math.round(minutes);
  return m < 90 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
/** what the time is until */
export const untilWords = (q) => ({ tool: q.tool ? `until T${q.tool} goes in` : 'until the tool comes out', turn: 'until the part is turned', clamps: 'until the clamps are moved', stop: 'until it stops for you', end: 'until it is done' }[q.kind] || '');
/** what somebody will have to do then: {title, tell}. o: {name(tool), out(tool): '1.65 in' or '', turn(k): {words, say} or null, clamps(): in words} */
export function needWords(q, o) {
  if (q.kind === 'tool') { const out = q.tool && o.out(q.tool); return q.tool ? { title: `Put in T${q.tool}`, tell: [o.name(q.tool), out ? `at least ${out} out of its holder` : ''].filter(Boolean).join(', ') } : { title: 'Take the tool out', tell: '' }; }
  if (q.kind === 'turn') { const t = q.k ? o.turn(q.k) : null; return { title: 'Turn the part', tell: t ? t.words : '' }; }
  if (q.kind === 'clamps') return { title: 'Move the clamps', tell: o.clamps() };
  if (q.kind === 'stop') return { title: 'It stops for you', tell: 'The program waits there' };
  return { title: 'It is done', tell: 'Take the part out' };
}
