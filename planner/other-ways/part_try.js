// part_try.js - what another tool for one cut would do to the whole job: quicker or longer, more tool changes or fewer, rounder corners, metal
// that stays on. It is worked out by the very planning that "Make it with the changes" does, so what is said is what comes out. No page here: it
// runs in a worker (try_worker.js) and in node (test_part_try.mjs); next_choices.js asks for it and shows it.
import { makeProgram } from '../part_make.js';
import { minutesOf, roughNotes } from './part_fewer.js';
import { cleanMachine } from '../speeds-and-feeds/machine_time.js';

const CORNER = /^(?:(.*): )?T(\d+) leaves its radius in the inside corners/, KEEPS = /keep the cutter's radius/;
/** the name of a cut or a place as it goes into a sentence */
const low = (s) => String(s).replace(/^(?:WALLS|CORNERS) OF /, '').toLowerCase().replace(/\bnpt\b/g, 'NPT').replace(/\br(?=\d)/g, 'R').replace(/\bm(?=\d)/g, 'M').replace(/\bt(?=\d+\b)/g, 'T');
/** a message of the planner: what it is about not in capitals, and only its first sentence */
const plain = (s) => String(s).replace(/^([A-Z][A-Z0-9 \u00d7.,/\u00b0#-]{3,}): /, (_, a) => `${low(a)}: `).replace(/\. .*$/s, '');
/** metal that stays, by what it is said of: {'outline 2 × 3': {size: about how much, places}}. (Another way round it finds the same bit of it a hair beside, and with a hair more or less) */
const METAL = /([\d.]+) stays uncut at X\S+ Y[^\s,]+, ([\d.]+) \u00d7 ([\d.]+) wide(?: and at (\d+) more)?/g, metalOf = (w) => w.split(/: (?=[\d.]+ stays uncut)/).slice(0, -1).join(': ');
function metal(says) {
  const all = {};
  for (const w of says) for (const [, deep, x, y, more] of w.matchAll(METAL)) { const q = all[metalOf(w)] ||= { size: 0, places: 0 }; q.size += deep * x * y; q.places += 1 + Number(more || 0); }
  return all;
}
const noNumbers = (s) => String(s).replace(/\bT\d+\b/g, 'T');

/** minutes it takes to fetch what isn't at hand, once for each tool, where the machine says what that takes ({reserve, rest}) */
function fetching(made, o) {
  const f = (o.machine || {}).fetch, level = new Map((o.tools || []).map((t) => [t.tool, t.level]));
  return f ? (made.load || (made.tools || []).map((tool) => ({ level: level.get(tool) }))).reduce((n, q) => n + (Number(f[q.level]) || 0), 0) : 0;
}

/**
 * The job as it comes out with these wishes, in what two of them can be compared by. part, o: as makeProgram() takes them; make: another maker of programs
 * -> {ok, errors, minutes: of all cutting, changes, fetch: minutes, cuts: {key: its tool}, out: {key: title of what is left out}, corners: {name: the radius that
 *     stays in its inside corners, inches}, says: the other warnings, room: of several at once: all the place they take, {min, max}, plate: [x, y] of the plate they come out of}
 */
export function jobOf(part, o, make = makeProgram) {
  return jobSaid(make(part, { ...o, clock: true }), o);
}
/** the same of a program that is there: made: what makeProgram() gave for these wishes */
export function jobSaid(made, o) {
  const out = { ok: made.ok, errors: made.errors.slice(0, 5), minutes: 0, changes: 0, fetch: 0, cuts: {}, out: {}, corners: {}, says: [] };
  if (!made.ok) return out;
  const time = made.clock || minutesOf(made.program, cleanMachine(o.machine)), wide = new Map((o.tools || []).map((t) => [t.tool, t.diameter])), big = (name, tool) => { out.corners[name] = Math.max(out.corners[name] || 0, (wide.get(tool) || 0) / 2); };
  Object.assign(out, { minutes: time.minutes, changes: time.changes, fetch: fetching(made, o) });
  if (made.copies) Object.assign(out, { room: made.room, ...(made.copies.way === 'plate' ? { plate: [0, 1].map((a) => made.block.max[a] - made.block.min[a]) } : {}) });
  for (const c of (made.list && made.list.cuts) || []) if (c.skip) out.out[c.key] = c.title; else out.cuts[c.key] = c.tool;
  for (const w of made.warnings) { const m = CORNER.exec(w); if (m) big(low(m[1] || ''), Number(m[2])); }
  // (what was measured counts more than what the plan says of itself)
  const seen = new Set(Object.keys(out.corners));
  for (const c of made.cuts) if (!seen.has(low(c.title)) && [...(c.notes || [])].some((n) => KEEPS.test(n))) big(low(c.title), c.tool);
  out.notes = made.cuts.map((c) => ({ key: c.key, d: (c.size || [])[0] || 0, title: c.title, notes: [...(c.notes || [])] }));
  // (what is in the shop or not is no matter of this choice; how the parts lie in their plate is not worse or better)
  out.says = made.warnings.filter((w) => !CORNER.test(w) && !/^Not made: |^There is no |is not used any more$|^\d+ parts? out of one plate, |^The plate: /.test(w));
  return out;
}

/** Minutes more (or less) that the program takes when it is made again just as it is: now: jobOf() of that, text: the G-code that is there. Not 0 when that one is from an earlier
 *  planner, or was made with other tools or changed by hand: what is said of another tool comes on top of it */
export function madeAgain(now, text, o) {
  const m = cleanMachine(o.machine), was = minutesOf(text, m);
  return now.ok ? now.minutes - was.minutes + m.change * (now.changes - was.changes) : 0;
}

/** a length as somebody says it: 1/8, 0.134 in, 3 mm */
function lengthOf(v, mm) {
  if (mm) return `${+(v * 25.4).toFixed(2)} mm`;
  let [a, b] = [Math.round(v * 64), 64];
  if (a < 1 || Math.abs(a / 64 - v) > 2e-4) return `${+v.toFixed(3)} in`;
  while (a % 2 === 0 && b > 1) { a /= 2; b /= 2; }
  return b === 1 ? `${a} in` : a > b ? `${Math.floor(a / b)} ${a % b}/${b}` : `${a}/${b}`;
}

/** what is worse in the job b than in a, and what is better: {worse, better}, both in plain words or '' */
export function told(a, b, mm) {
  const bad = [], good = [], lost = Object.entries(b.out).filter(([key]) => key in a.cuts).map(([, title]) => low(title));
  if (lost.length) bad.push(`not made: ${lost.slice(0, 2).join(', ')}${lost.length > 2 ? ` and ${lost.length - 2} more` : ''}`);
  const corners = [...new Set([...Object.keys(a.corners), ...Object.keys(b.corners)])].map((name) => ({ was: a.corners[name] || 0, is: b.corners[name] || 0 })), most = (f) => corners.filter((q) => f(q) > 0.001).sort((p, q) => f(q) - f(p))[0];
  const round = most((q) => q.is - q.was), sharp = most((q) => q.was - q.is);
  if (round) bad.push(`rounder corners: radius ${lengthOf(round.is, mm)}${round.was ? ` instead of ${lengthOf(round.was, mm)}` : ', not as drawn'}`);
  if (sharp && !round) good.push(`sharper corners${sharp.is ? `: radius ${lengthOf(sharp.is, mm)} instead of ${lengthOf(sharp.was, mm)}` : ', as drawn'}`);
  // holes that an end mill makes only roughly, and curved faces with more left in their corners
  const rough = roughNotes(b.notes || [], a.notes || []), holes = [...new Set(rough.filter((q) => /^less exact/.test(q.note)).map((q) => q.cut.title))], ball = rough.find((q) => /doesn't get to/.test(q.note));
  if (holes.length) bad.push(`${holes.length > 1 ? `holes of ${holes.length} sizes` : `the ${low(holes[0]).replace(/^(?:bore|counterbore|drill) /, '')} hole`} a little less exact`);
  if (ball) bad.push(plain(ball.note).replace(/: blue in COMPARE$/, ''));
  // (a wider slot between them)
  if (a.plate && b.plate && b.plate.some((v, i) => v > a.plate[i] + 0.002)) bad.push(`takes a bigger plate: ${b.plate.map((v) => (mm ? `${+(v * 25.4).toFixed(1)}` : `${+v.toFixed(2)}`)).join(' \u00d7 ')} ${mm ? 'mm' : 'in'}`);
  const had = new Set(a.says.map(noNumbers)), was = metal(a.says), is = metal(b.says), wider = (q, p) => !p || q.places > p.places || q.size > 1.2 * p.size, more = b.says.filter((w) => { const q = is[metalOf(w)]; return q && w.includes('stays uncut') ? wider(q, was[metalOf(w)]) : !had.has(noNumbers(w)); });
  if (more.length) bad.push(`${!/stays uncut/.test(more[0]) ? '' : was[metalOf(more[0])] ? 'leaves more metal: ' : 'leaves metal: '}${plain(more[0])}${more.length > 1 ? `, and ${more.length - 1} more` : ''}`);
  return { worse: bad.join('; '), better: good.join('; ') };
}

/**
 * Each of these tools for the cut key (or for several at once: a list of keys), all else as in o.
 * o: as makeProgram() takes it; o.now: jobOf(part, o), where that is known already
 * -> [{tool, minutes: of all cutting, changes, fetch: minutes: the whole job with it, total: so many minutes more (or less) than now, all counted in, by: {minutes, changes, fetch}:
 *     more or less than now, each by itself, worse: '' or in plain words what gets worse, better: the same, no: true when no program comes of it: worse says why, room: jobOf()'s, of several at once}]
 */
export function tryTools(part, o, key, tools, make = makeProgram) {
  const { now: known, ...rest } = o, now = known || jobOf(part, rest, make), change = cleanMachine(o.machine).change, mm = part.units === 'mm', keys = [key].flat();
  return tools.map((tool) => {
    // (as the list of cuts has it when somebody picks this one: a speed that was typed was for the other)
    const it = jobOf(part, { ...rest, over: { ...rest.over, ...Object.fromEntries(keys.map((k) => [k, { ...(rest.over || {})[k], tool, rpm: 0, feed: 0 }])) } }, make), is = { tool, minutes: it.minutes, changes: it.changes, fetch: it.fetch, total: 0, by: { minutes: 0, changes: 0, fetch: 0 }, worse: '', better: '' };
    if (!it.ok) return { ...is, no: true, worse: plain(it.errors.find((e) => !now.errors.includes(e)) || it.errors[0] || '') };
    if (keys.some((k) => k in it.cuts && it.cuts[k] !== tool)) return { ...is, no: true, worse: 'it does not fit here' };
    if (!now.ok) return is;
    const by = { minutes: it.minutes - now.minutes, changes: it.changes - now.changes, fetch: it.fetch - now.fetch };
    return { ...is, by, total: by.minutes + change * by.changes + by.fetch, ...told(now, it, mm), ...(it.room ? { room: it.room } : {}) };
  });
}
