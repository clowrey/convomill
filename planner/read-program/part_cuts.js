// part_cuts.js - what the list of a program's cuts is made of: which move belongs to which cut, which threads a plain hole
// could have, and the lines in the part's Python that say so. Pure functions: no DOM (test_part_cuts.mjs).
import { THREADS } from '../holes/screw_sizes.js';
import { carvedLine, carvedSaid } from '../letters/text_on_part.js';

export { THREADS };

import { threadIn } from '../part_cam.js';
import { ofPocket } from '../pockets/pocket_name.js';
import { lengthsOf } from '../tools/part_reach.js';
import { parseToolCommentProfile } from '../tools/tool_comment.js';

const plain = (s) => String(s).toUpperCase().replace(/\bNO\.(?=\d)/g, '').replace(/×/g, 'X').replace(/[^A-Z0-9.X]/g, '');
/** for each cut of the plan ({title, skip}) the G-code lines it became, in the program's sections (programSteps());
 *  [] for one that is left out or not found (somebody changed the program by hand) */
export function linesOfCuts(cuts, sections) {
  const heads = sections.flatMap((s) => [{ title: s.title, ngc: s.steps.flatMap((q) => q.ngc) }, ...s.steps.map((q) => ({ title: q.title, ngc: q.ngc }))]).map((h) => ({ ...h, title: plain(h.title.replace(/^\d+ × /, '')), short: plain(h.title.replace(/^\d+ × /, '').replace(/(?: -|:) \d+$/, '')), used: false }));          // ('4 × Drill 0.201': plainWords() in next_steps.js)
  const titles = cuts.map((c) => plain(c.title));
  return cuts.map((c) => {
    if (c.skip) return [];
    // (a text event of the control ends at a '#': THREAD MILL is all it has of THREAD MILL #10-32)
    const want = plain(c.title), short = c.title.includes('#') ? plain(c.title.split('#')[0]) : null, h = heads.find((q) => !q.used && q.ngc.length && (q.title.startsWith(want) || q.title === short || (q.short.length > 36 && want.startsWith(q.short))));
    if (!h) return [];
    h.used = true;
    // (a ring says when its last layer begins, and goes on under that: it is the same cut. Of a conversational program that is said in two texts, and the moves are under the second)
    const from = heads.indexOf(h), on = heads.findIndex((q, i) => i > from && q.title.startsWith('THELASTLAYER')), other = on < 0 ? -1 : heads.findIndex((q, i) => i > from && i < on && titles.some((t) => q.title.startsWith(t)));
    const more = on < 0 || other >= 0 ? null : heads.slice(on).find((q) => q.ngc.length);
    return more ? [...h.ngc, ...more.ngc] : h.ngc;
  });
}
/** minutes of these lines on the time line (timeline(segments)) */
export function minutesOf(lines, segments, line) {
  const mine = new Set(lines);
  let sum = 0;
  segments.forEach((s, i) => { if (mine.has(s.line)) sum += line.at[i + 1] - line.at[i]; });
  return sum;
}

// ------------------------------------------------------------------ threads for a hole of a size
/** the threads a hole of this size (inches) may be drilled for, the likeliest first; mm: metric ones before inch ones.
 *  From a thread's smallest core to a drill a little over the usual one: drawings have either */
export function threadsFor(d, mm = false) {
  const fits = (t) => d > t.major - 1.0825 * t.pitch - 0.0015 && d < t.drill + Math.max(0.003, 0.02 * t.drill);
  return THREADS.filter((t) => (t.pipe ? Math.abs(d - t.drill) < 0.004 : fits(t)))
    .sort((a, b) => (!!b.metric === mm) - (!!a.metric === mm) || Math.abs(a.drill - d) - Math.abs(b.drill - d)).map((t) => t.name);
}

/**
 * What was chosen for the cuts, for the same part in another block or with other sizes: a pocket's key is its place in the program, and that moves.
 * was, now: the rows {key, kind, title} of both. Those of one kind with one name are the same ones when they moved alike, or when there is only one.
 * -> {over, lost: the names of cuts that were left out and are not found any more}
 */
export function carryOver(over, was, now) {
  const place = (key) => { const m = /^(\S+) (-?[\d.]+) (-?[\d.]+) -?[\d.]+(?:#\d+)?$/.exec(key); return m ? [Number(m[2]), Number(m[3])] : null; };
  const out = {}, lost = [], groups = new Map(), group = (r) => `${r.kind} ${r.title}`, to = new Map();
  for (const [rows, i] of [[was, 0], [now, 1]]) for (const r of rows) { const p = place(r.key); if (!p) continue; const g = group(r); if (!groups.has(g)) groups.set(g, [[], []]); groups.get(g)[i].push({ key: r.key, p }); }
  for (const [a, b] of groups.values()) {
    if (a.length !== b.length) continue;
    if (a.length === 1) { to.set(a[0].key, b[0].key); continue; }
    for (const first of b) {
      const by = [0, 1].map((k) => first.p[k] - a[0].p[k]), found = a.map((q) => b.find((r) => [0, 1].every((k) => Math.abs(r.p[k] - q.p[k] - by[k]) < 0.0025)));
      if (found.every(Boolean) && new Set(found).size === b.length) { a.forEach((q, i) => to.set(q.key, found[i].key)); break; }
    }
  }
  const there = new Set(now.map((r) => r.key));
  for (const [key, v] of Object.entries(over)) {
    // (the cutters between a pocket's two go with it)
    const [, base, step = ''] = /^(.*?)( rest \d)?$/.exec(key), old = was.find((r) => r.key === key), at = (to.has(base) && to.get(base) + step) || (there.has(key) && (!old || !place(key) || now.some((r) => r.key === key && group(r) === group(old))) ? key : '');
    // (a pocket that is left out has no walls to finish: they are not lost)
    const mine = !at && /^walls /.test(key) ? key.replace(/^walls/, 'pocket') : '', pocket = mine && (to.get(mine) || (there.has(mine) ? mine : ''));
    if (at) out[at] = v; else if (pocket && (over[mine] || {}).skip) out[pocket.replace(/^pocket/, 'walls')] = v; else if (v.skip) lost.push(old ? old.title : key);
  }
  return { over: out, lost };
}
/** the choices without the speeds and feeds, which were typed for another material */
export const forMaterial = (over, was, now) => (was === now ? over : Object.fromEntries(Object.entries(over || {}).map(([key, { rpm, feed, by, ...rest }]) => [key, rest]).filter(([, v]) => Object.keys(v).length)));

// ------------------------------------------------------------------ and what the script says of them
const HOLES = /^(thread_holes|ream_holes)\((?:"([^"\n]*)", )?([\d.]+)(?:, method="(\w+)")?\)[ \t]*(?:#.*)?$/;
/** what the script says of holes by their size: Map size as written -> 'ream', or a thread's name, with how it is made where that is said: '1/4-20|machine_tap' */
export function holesSaid(script) {
  const out = new Map();
  for (const row of String(script).split('\n')) { const m = row.match(HOLES); if (m && (m[1] === 'ream_holes') === (m[2] === undefined)) out.set(m[3], m[2] === undefined ? 'ream' : m[2] + (m[4] ? `|${m[4]}` : '')); }
  return out;
}
/** the script with another say about the holes of a size (in its units): '' plain, or as holesSaid() has it */
export function sayHoles(script, size, what) {
  const same = (t) => Math.abs(Number(t) - Number(size)) < 1e-6, rows = String(script).split('\n').filter((row) => { const m = row.match(HOLES); return !(m && same(m[3])); });
  if (!what) return rows.join('\n');
  const [name, how] = what.replace(/["\\\n]/g, '').split('|'), line = what === 'ream' ? `ream_holes(${size})` : `thread_holes("${name}", ${size}${how ? `, method="${how}"` : ''})`;
  rows.splice(placeFor(rows), 0, line);
  return rows.join('\n');
}
/** the first line that counts: soft jaws are made from the part, and drop all that was said of it before */
export const startOf = (rows) => rows.findLastIndex((row) => /^[^#]*\bsoft_jaws\s*\(/.test(row)) + 1;
/** where a line of these goes: beside the others, else before the first setup, which is how these scripts end */
export function placeFor(rows) {
  const from = startOf(rows);
  let at = rows.findLastIndex((row) => HOLES.test(row) || EDGES.test(row)) + 1;
  if (at > from) return at;
  at = rows.findIndex((row, i) => i >= from && /^setup\s*\(/.test(row));
  if (at < 0) at = rows.length;
  while (at > from && !rows[at - 1].trim()) at -= 1;
  return at;
}
const EDGES = /^break_edges\(([\d.]+)\)[ \t]*(?:#.*)?$/;
/** how wide the script says sharp edges are to be broken, in its units: '' not at all */
const said = (script, match) => { const rows = String(script).split('\n'); return (rows.slice(startOf(rows)).map(match).find(Boolean) || ['', ''])[1]; };
/** the lines without those that match, of those that count */
const without = (script, match) => { const rows = String(script).split('\n'), from = startOf(rows); return rows.filter((row, i) => i < from || !match(row)); };
export const edgesSaid = (script) => said(script, (row) => row.match(EDGES));
export function sayEdges(script, size) {
  const rows = without(script, (row) => EDGES.test(row));
  if (Number(size) > 0) rows.splice(placeFor(rows), 0, `break_edges(${size})`);
  return rows.join('\n');
}
const TEXT = /^engrave\("([^"\\\n]*)"(?:, face="([-+][XYZ])")?\)[ \t]*(?:#.*)?$/, onFace = (row, face) => { const m = row.match(TEXT); return m && (m[2] || '+Z') === face ? m : null; };
/** the text that finds its own place on a side of the part, as the page writes it; {text, font} when it is carved (text_on_part.js) */
export const textSaid = (script, face = '+Z') => said(script, (row) => onFace(row, face) || ((q) => q && ['', q])(carvedSaid(row, face)));
/** which side is up in the setup of this name, or in the first one */
export function faceUp(script, name) {
  const all = [...String(script).matchAll(/^setup\s*\(\s*(?:name\s*=\s*)?"([^"\n]*)"(?:\s*,\s*(?:face\s*=\s*)?"([-+][XYZxyz])")?/gm)], m = all.find((q) => q[1] === name) || all[0];
  return ((m && m[2]) || '+Z').toUpperCase();
}
export function sayText(script, text, face = '+Z') {
  const rows = without(script, (row) => onFace(row, face) || carvedSaid(row, face)), t = String(text.text ?? text).replace(/["\\\n\r]/g, '').trim().slice(0, 60);
  if (t && text.font) rows.splice(placeFor(rows), 0, carvedLine({ ...text, text: t }, face));
  else if (t) rows.splice(placeFor(rows), 0, `engrave("${t}"${face === '+Z' ? '' : `, face="${face}"`})`);
  return rows.join('\n');
}
/** one row for each size of round hole in a plan: {d, n, thread, ream, over: this is the wide part over a hole of that size, a counterbore: it is no hole of its own}, sizes in inches; found: holesOfSetup()'s holes */
export function holeSizes(found) {
  const out = [];
  for (const h of found) for (const [i, l] of h.levels.entries()) {
    if (l.type !== 'cyl') continue;
    const under = [...h.levels.slice(i + 1), ...(h.cut || [])].filter((q) => q.type === 'cyl' && q.r < l.r - 1e-4 && Math.abs(q.top - l.bottom) < 1e-3)[0];
    const thread = l.thread ? l.thread.name : '', ream = !!l.ream, over = under && !thread && !ream ? +(2 * under.r).toFixed(5) : 0, same = out.find((q) => Math.abs(q.d - 2 * l.r) < 4e-4 && q.thread === thread && q.ream === ream && !q.over === !over);
    if (same) same.n += 1; else out.push({ d: +(2 * l.r).toFixed(5), n: 1, thread, ream, ...(over ? { over } : {}) });
  }
  return out.sort((a, b) => a.d - b.d);
}

/** what a program's tools are now, to be kept with it: {number: [diameter, words]}. numbers: the ones it uses; tools: the table, in inches */
export const toolsOf = (numbers, tools) => Object.fromEntries([...new Set(numbers || [])].map((n) => [n, tools.find((t) => t.tool === n)]).filter(([, t]) => t).map(([n, t]) => [n, [+Number(t.diameter).toFixed(5), String(t.comment || '').slice(0, 80)]]));
/** what the words of two tools of one kind say differently: another thread, angle, corner or head. What only one of them says is no difference */
function otherShape(a, b, use) {
  const said = (p, q, by) => p > 0 && q > 0 && Math.abs(p - q) > by, [p, q] = [a, b].map((t) => parseToolCommentProfile(t.comment, t.diameter));
  if (use === 'tap' || use === 'threadmill') {
    const [s, t] = [a, b].map((x) => threadIn(x.comment)), [one, two] = [a, b].map((x) => /single/i.test(x.comment));
    return s && t ? Math.abs(s.pitch - t.pitch) > 1e-4 || Math.abs(s.major - t.major) > 2e-3 || s.npt !== t.npt : use === 'threadmill' && ((one && !!t && !two) || (two && !!s && !one));
  }
  return (p.shape === 'chamfer' && q.shape === 'chamfer' && said(p.tip_angle, q.tip_angle, 1)) || said(p.corner_radius, q.corner_radius, 0.003) || said(p.head_height, q.head_height, 0.003) || (p.neck_dia > 0 && q.neck_dia > p.neck_dia + 0.003);
}
/** Those of them that are other tools now: [{tool, was: [diameter, words], now: the same}]. kind(tool): what kind it is by its words. A cutter that was
 *  reground or measured again is still the same one; a drill, a tap or a reamer is another one when it is another size; and so is one whose words say another
 *  shape, or that its edges end (or a thicker shank begins) lower than the old one's did and than it goes down: deep: {number: how far, in inches} */
export function otherTools(was, tools, kind, deep = {}) {
  return Object.entries(was || {}).map(([n, w]) => ({ tool: Number(n), was: w, t: tools.find((q) => q.tool === Number(n)) })).filter(({ was: w, t }) => {
    if (!t || !(w[0] > 0)) return false;
    const same = kind({ comment: w[1], diameter: w[0] }), now = kind(t), mill = /^(mill|ball|bull|face)$/.test(same || '');
    if ((same && now && same !== now) || Math.abs(t.diameter - w[0]) > (mill ? Math.max(0.032, 0.02 * w[0]) : 0.0015)) return true;
    const old = { comment: w[1], diameter: w[0] }, [a, b] = [old, t].map(lengthsOf);
    return (same === now && otherShape(old, t, now)) || (/^(mill|ball|bull|drill)$/.test(now) && b.free < Math.min(a.free, deep[t.tool] || 0) - 0.005 && (b.said || b.wide));
  }).map(({ tool, was: w, t }) => ({ tool, was: w, now: [t.diameter, t.comment || ''] }));
}
/** sizes that say how big the cutter really is which cut them: [{what, want: inches, tool, keys: its cuts, outside}]. list: {cuts} as part_make.js gives them; box:
 *  the part's {min, max} in inches */
export function measurable(list, box) {
  const cuts = ((list && list.cuts) || []).filter((c) => !c.skip && c.tool), out = [], round = cuts.find((c) => c.kind === 'edge') || cuts.find((c) => c.kind === 'outline');
  if (round && box) for (const [i, what] of [[0, 'Length, X'], [1, 'Width, Y']]) out.push({ what, want: box.max[i] - box.min[i], tool: round.tool, keys: [round.key], outside: true });
  for (const c of cuts) {
    // (a pocket whose walls are cut by themselves has its size from that cut)
    if (!c.size || (c.kind === 'pocket' && cuts.some((q) => q.kind === 'walls' && q.key === c.key.replace(/^pocket/, 'walls')))) continue;
    const name = ofPocket(c.title).replace(/^(?:WALLS OF |TO SIZE: (?:BORE .*)?)/, ''), what = c.kind === 'bore' ? 'Bore' : `${name.charAt(0)}${name.slice(1).toLowerCase()}, in X`, same = out.find((q) => q.name === name && q.tool === c.tool);
    if (same) same.keys.push(c.key); else out.push({ what, name, want: c.size[0], tool: c.tool, keys: [c.key], outside: false });
  }
  return out.map(({ name, ...q }) => q);
}
/** What was measured says how big a cutter is: rows: [{want, got, outside}] of one tool, d: its diameter in the table, all in one unit; k: inches in that.
 *  -> {d: the diameter it cuts with, by: how much less that is}, or {why: words} when a worn cutter can't be the reason */
export function trueSize(rows, d, k = 1) {
  const off = rows.map((r) => (r.outside ? r.got - r.want : r.want - r.got)), by = off.reduce((a, b) => a + b, 0) / off.length;
  if (Math.max(...off) - Math.min(...off) > Math.max(0.004 / k, Math.abs(by))) return { why: 'These sizes don\'t agree: one of them says the cutter is bigger, the other smaller. Measure them again' };
  if (Math.abs(by) > Math.min(0.03 / k, Math.max(0.01 / k, 0.04 * d))) return { why: 'That is more than a worn cutter is off: look at the zero, the clamping, and which cutter is in' };
  return { d: d - by, by };
}

/** what to measure on the finished part: [{what, size}], sizes as text in the part's units. list: {cuts, holes} as part_make.js gives them; box: the part's
 *  {min, max} in inches; show(inches): a length as text; block: the raw one's box: a side that is as long there is not cut, and says nothing of the mill */
export function sizesToCheck(list, box, show, block = null) {
  const long = (b, i) => b.max[i] - b.min[i], raw = [0, 1, 2].map((i) => !!block && Math.abs(long(block, i) - long(box, i)) < 0.002);
  const out = ['Length, X', 'Width, Y', 'Height, Z'].map((what, i) => ({ what, size: show(long(box, i)) })).filter((_q, i) => !raw[i]);
  for (const h of (list && list.holes) || []) out.push({ what: `${h.n} ${h.over ? 'counterbore' : 'hole'}${h.n > 1 ? 's' : ''}${h.thread ? ', thread' : h.ream ? ', reamed' : ''}`, size: h.thread ? h.thread : `\u2300${show(h.d)}` });
  const seen = new Set();
  for (const c of (list && list.cuts) || []) {
    const m = c.kind === 'pocket' && !c.skip && /^(OPEN POCKET|ROUND POCKET|POCKET|WINDOW|SLOT) (.+)$/.exec(ofPocket(c.title));
    if (!m || !Number.isFinite(c.z)) continue;
    // (a step all round is called after the whole block. What is left standing in it is what one measures, and that is not known here)
    const round = m[1] === 'OPEN POCKET' && String(m[2]).split(/\s*\u00d7\s*/).every((v, i) => show(long(box, i)) === v || Number(v) >= Number(show(long(box, i)))), deep = box.max[2] - c.z, what = { 'OPEN POCKET': 'Step', 'ROUND POCKET': 'Round pocket', POCKET: 'Pocket', WINDOW: 'Window', SLOT: 'Slot' }[m[1]], size = round ? `${show(deep)} deep` : `${m[1] === 'ROUND POCKET' ? '\u2300' : ''}${m[2]}${what === 'Window' ? '' : `, ${show(deep)} deep`}`, key = `${what} ${size}`;
    if (seen.has(key)) { const was = out.find((q) => q.key === key); was.n += 1; was.what = `${was.n} ${what.toLowerCase()}s`; continue; }
    seen.add(key);
    out.push({ what, size, key, n: 1 });
  }
  return out.map(({ what, size }) => ({ what, size }));
}
