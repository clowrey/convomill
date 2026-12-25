// tool_money.js - what tools cost: how long a cutter lasts in a material and kind of work, what one of its edges costs, and from that each job's share of it;
// what breaks, how often, and what that adds to later jobs; the month's report. The shop's own numbers are in shop.json (tool_costs.py), the minutes come from
// the run log (run_log.py, shop_facts.py). What nobody has said is a plain guess from the tables here, and every answer says that it is one (from: 'guess', guess: true).
// Reckoned simply, so that it can be followed: a job pays minutes / life x the price of an edge. No page here (node --test test_tool_money.mjs).
//
// book, what all of it goes by: {costs: what /api/shop says of costs, wear: the same of wear or null, tool(n) -> {tool, diameter: inches, comment, edge: as part_cam.js's edgeOf() takes it} or null}
// usage, what a job asks of its tools: [{tool, group: a kind of work as in machine_time.js, '': not known, minutes: at a feed}]
import { toolUse, edgeOf } from '../part_cam.js';
import { insertOf } from '../tools/part_inserts.js';
import { parseToolCommentProfile } from '../tools/tool_comment.js';
import { timesOf } from './part_fewer.js';
import { wordOf } from '../speeds-and-feeds/part_materials.js';

const FINISH = new Set(['finish', 'surface', 'chamfer', 'bevel', 'vee', 'broken', 'engrave', 'carve', 'thread']), HOLE = new Set(['drill', 'ream', 'tap', 'spot', 'sink']), ROUGH = new Set(['clear', 'light', 'face', 'bore', 'under']);
const HOLERS = new Set(['drill', 'ream', 'tap', 'spot', 'counterbore']);
export const WORK_WORDS = { rough: 'roughing', finish: 'finishing', hole: 'making holes' };
export const FAILS = new Set(['broken', 'chipped']);

// ------------------------------------------------------------------ guesses, until the shop knows better
// Minutes an end mill takes metal off at the planner's speeds before it is dull, roughing. Round numbers on the careful side, from no maker's list
const LIFE = {
  hss: { aluminum: 120, brass: 120, plastic: 400, acrylic: 400, wood: 60, board: 90, copper: 90, bronze: 75, steel: 60, alloy: 45, prehard: 25, toolsteel: 30, stainless: 30, iron: 40, titanium: 15, composite: 5 },
  carbide: { aluminum: 240, brass: 240, plastic: 600, acrylic: 600, wood: 240, board: 300, copper: 150, bronze: 150, steel: 90, alloy: 60, prehard: 45, toolsteel: 45, stainless: 45, iron: 75, titanium: 30, composite: 20 },
};
const OF_USE = { drill: 0.5, tap: 0.4, ream: 0.7, engrave: 0.5, threadmill: 0.7, spot: 1.5, chamfer: 1.5, undercut: 0.6 }, LIGHT = 2;         // (a finishing cut takes little: twice as long)
const kinds = new Map();
/** {use, made: 'hss' | 'carbide' | 'insert', teeth}: what counts of a tool here */
export function kindOf(t) {
  const key = `${t.comment}|${t.diameter}|${t.edge || ''}`;
  if (!kinds.has(key)) {
    if (kinds.size > 3000) kinds.clear();
    const q = { ...t, profile: t.profile || parseToolCommentProfile(t.comment, t.diameter) };
    kinds.set(key, { use: toolUse(q), made: insertOf(q) && /\binsert|\bindexable\b|face\s*-?\s*mill/i.test(t.comment) ? 'insert' : edgeOf(q), teeth: Math.round(q.profile.flutes) || 0 });
  }
  return kinds.get(key);
}
/** rough | finish | hole: how a kind of work wears a cutter */
export function workOf(group, t = null) { const u = t ? kindOf(t).use : ''; return HOLE.has(group) ? 'hole' : FINISH.has(group) ? 'finish' : ROUGH.has(group) ? 'rough' : HOLERS.has(u) ? 'hole' : 'rough'; }
/** the kinds of work that a tool has a life for */
export const worksOf = (t) => (HOLERS.has(kindOf(t).use) ? ['hole'] : ['rough', 'finish']);
export function guessLife(t, material, work) {
  const k = kindOf(t), base = LIFE[k.made === 'hss' ? 'hss' : 'carbide'], m = base[material] || base.steel;             // (not known in what: as in steel)
  return Math.max(1, Math.round(m * (k.made === 'insert' ? 0.5 : 1) * (OF_USE[k.use] || 1) * (work === 'finish' ? LIGHT : 1)));
}
const round = (v) => (v < 20 ? Math.round(v) : v < 100 ? 5 * Math.round(v / 5) : 10 * Math.round(v / 10));
/** what such a tool usually costs, in dollars: {new, ...} or {insert, inserts, corners, new}; null: no idea. For a shop that has not said it: only one press puts it in */
export function guessPrice(t) {
  const { use, made, teeth } = kindOf(t), d = t.diameter;
  if (!(d > 0 && d < 12) || ['probe', 'other', 'boring', ''].includes(use)) return null;
  if (made === 'insert') return { new: round(60 + 60 * d), insert: 12, inserts: Math.min(12, teeth || Math.max(1, Math.round(1.5 * d))), corners: 2 };
  const plain = { drill: 2 + 8 * d + 50 * d * d, tap: 12 + 40 * d, ream: 20 + 50 * d, spot: 12 + 40 * d, chamfer: 20 + 60 * d, engrave: 18 + 20 * d, threadmill: 60 + 150 * d, counterbore: 25 + 50 * d, undercut: 40 + 60 * d, dovetail: 40 + 60 * d, face: 40 + 40 * d }[use];
  if (plain) return { new: round(plain * (made === 'carbide' && ['drill', 'spot', 'chamfer', 'ream'].includes(use) ? 4 : 1)) };
  return { new: round(made === 'carbide' ? 14 + 20 * d + 230 * d * d : 10 + 12 * d + 45 * d * d) };
}

// ------------------------------------------------------------------ what an edge costs, and how long it lasts here
const costsOf = (book, n) => ((book.costs || {}).tools || {})[n] || {}, eventsOf = (book) => (book.costs || {}).events || [];
export const hasInserts = (q) => q.inserts > 0 && q.insert !== undefined;
/** one life of this tool: a set of corners of its inserts, or the tool with its regrinds shared out. null: nobody has said what it costs */
export function edgeOfTool(q) {
  if (hasInserts(q)) return q.inserts * q.insert / (q.corners || 1);
  return q.new === undefined ? null : (q.new + (q.grinds || 0) * (q.grind || 0)) / (1 + (q.grinds || 0));
}
const other = { rough: 'finish', finish: 'rough' };
/** what the cutters that were taken out say: how many times the guessed life they lasted in this material, {times, n: about how many of them say it}. The guess counts as one more,
 *  so that one cutter doesn't turn it over. One that broke or chipped early says nothing of wear, one that had cut longer than the guess by then does */
export function learnt(book, n, material) {
  const t = book.tool(n);
  let [sum, weight] = [1, 1];
  if (!t) return { times: 1, n: 0 };
  for (const e of eventsOf(book)) {
    if (e.t !== n || e.gone || !(e.why === 'worn' || FAILS.has(e.why))) continue;
    const parts = Object.entries(e.by).map(([k, m]) => { const [of, group] = k.split(' '); return [of, m / guessLife(t, of, workOf(group, t))]; }), all = parts.reduce((s, [, v]) => s + v, 0), mine = parts.reduce((s, [of, v]) => s + (of === material ? v : 0), 0);
    if (!(all > 0) || (FAILS.has(e.why) && all < 1)) continue;
    sum += mine / all * Math.min(10, Math.max(0.1, all));
    weight += mine / all;
  }
  return { times: sum / weight, n: weight - 1 };
}
/** {minutes, from}: how long an edge lasts. from: said (for this material and work, or from the other work of it), good ("Good for" of the tool), here (as the ones that were taken out lasted), guess.
 *  fixed: without what was learnt: for choosing between programs, which must not change by themselves */
export function lifeOf(book, n, material, work, fixed = false) {
  const t = book.tool(n), life = (book.costs || {}).life || {}, said = life[`${n} ${material} ${work}`], also = life[`${n} ${material} ${other[work]}`], good = ((book.wear || {})[n] || {}).good;
  if (said > 0) return { minutes: said, from: 'said' };
  if (also > 0 && t) return { minutes: also * guessLife(t, material, work) / guessLife(t, material, other[work]), from: 'said' };
  if (good > 0) return { minutes: good, from: 'good' };
  if (!t) return { minutes: 60, from: 'guess' };
  const k = fixed ? { times: 1, n: 0 } : learnt(book, n, material);
  return { minutes: Math.max(1, guessLife(t, material, work) * k.times), from: k.n >= 0.5 ? 'here' : 'guess' };
}
/** {"steel clear": minutes} of a cutter -> the share of its life that is used, 0 to 1 and over */
export function usedOf(book, n, by) { return Object.entries(by || {}).reduce((s, [k, m]) => { const [of, group] = k.split(' '); return s + m / lifeOf(book, n, of, workOf(group, book.tool(n))).minutes; }, 0); }
const byNow = (book, n) => { const w = (book.wear || {})[n] || {}; return w.kinds || Object.fromEntries(Object.entries(w.by || {}).map(([k, m]) => [`${k} `, m])); };
export const usedNow = (book, n) => usedOf(book, n, byNow(book, n));
/** the money that is lost with a cutter that did not wear out, over what the jobs have paid for its minutes: what was given for it (with its regrinds) less that. body: of one with inserts, that is gone too */
export function lostOf(book, n, why, { body = false } = {}) {
  const q = costsOf(book, n), edge = edgeOfTool(q), used = Math.min(1, usedNow(book, n)), turn = q.turn || 0;
  if (edge === null || !FAILS.has(why)) return 0;
  const rest = edge * (1 - used);
  if (hasInserts(q)) return why === 'chipped' ? rest : Math.max(0, q.inserts * q.insert - edge * (turn + used)) + (body ? q.new || 0 : 0);
  return why === 'chipped' && turn < (q.grinds || 0) ? rest : Math.max(0, q.new + Math.min(turn, q.grinds || 0) * (q.grind || 0) - edge * (turn + used));
}

// ------------------------------------------------------------------ what breaks
const mainOf = (e) => e.material || (Object.entries(e.by).sort((a, b) => b[1] - a[1])[0] || [''])[0].split(' ')[0];
/** how often this tool breaks or chips in this material, and what that has cost: {n, minutes: that it has cut there in all, sum, rate: to be added for each minute}. One life more than it has
 *  really cut is counted, so that the first one that breaks doesn't make the next job dear */
export function breaksOf(book, n, material) {
  const mine = eventsOf(book).filter((e) => e.t === n && !e.gone), bad = mine.filter((e) => FAILS.has(e.why) && mainOf(e) === material), t = book.tool(n);
  if (!bad.length || !t) return { n: 0, minutes: 0, sum: 0, rate: 0 };
  const cut = (by) => Object.entries(by).reduce((s, [k, m]) => s + (k.split(' ')[0] === material ? m : 0), 0), minutes = mine.reduce((s, e) => s + cut(e.by), 0) + cut(byNow(book, n)), sum = bad.reduce((s, e) => s + (e.cost || 0) + (e.scrap || 0), 0);
  return { n: bad.length, minutes, sum, rate: sum / (minutes + lifeOf(book, n, material, worksOf(t)[0]).minutes) };
}
/** what breaks often: a tool in a material, or one and the same cut of a program: [{tool, material, n, minutes, group, program, cut}], the worst first. Often: twice or more, and more than once in four lives */
export function troubles(book) {
  // (what broke before a gentler setting was taken for it says nothing about that one)
  const tried = (book.costs || {}).tried || {}, out = [], bad = eventsOf(book).filter((e) => FAILS.has(e.why) && !e.gone && book.tool(e.t) && !(e.id <= tried[`${e.t} ${mainOf(e)}`])), most = (list) => { const by = new Map(); for (const v of list) if (v) by.set(v, (by.get(v) || 0) + 1); return ([...by].sort((a, b) => b[1] - a[1])[0] || [''])[0]; };
  const heads = new Map(bad.map((e) => [`${e.t} ${mainOf(e)}`, e]));
  for (const e of heads.values()) {
    const material = mainOf(e), mine = bad.filter((q) => q.t === e.t && mainOf(q) === material), b = breaksOf(book, e.t, material);
    if (mine.length < 2 || b.minutes / mine.length > 4 * lifeOf(book, e.t, material, worksOf(book.tool(e.t))[0]).minutes) continue;
    const at = most(mine.map((q) => (q.program && q.cut ? `${q.program}\n${q.cut}` : ''))), n = mine.filter((q) => `${q.program}\n${q.cut}` === at).length;
    out.push({ tool: e.t, material, n: mine.length, minutes: b.minutes, group: most(mine.map((q) => q.group)), ...(n > 1 ? { program: at.split('\n')[0], cut: at.split('\n')[1] } : { program: '', cut: '' }) });
  }
  // (one cut that breaks whatever cutter it gets)
  for (const id of new Set(bad.filter((e) => e.program && e.cut).map((e) => `${e.program}\n${e.cut}`))) {
    const mine = bad.filter((e) => `${e.program}\n${e.cut}` === id);
    if (mine.length > 1 && new Set(mine.map((e) => e.t)).size > 1) { const last = mine.at(-1); if (!out.some((q) => q.cut === last.cut && q.program === last.program)) out.push({ tool: last.t, material: mainOf(last), n: mine.length, minutes: 0, group: last.group || '', program: last.program, cut: last.cut, tools: [...new Set(mine.map((e) => e.t))] }); }
  }
  return out.sort((a, b) => b.n - a.n);
}
/** a gentler setting for it: {rpm, feed: so many times the planned ones} of what it has now ([rpm, feed], 0: as planned), or null: it is as gentle as makes sense, something else is wrong */
export function gentler(group, now = [0, 0]) {
  const [rpm, feed] = now.map((v) => v || 1), slow = group === 'tap';              // (a tap's feed is its thread's)
  const next = +((slow ? rpm : feed) * 0.8).toFixed(3);
  return next < 0.5 ? null : slow ? { rpm: next, feed: now[1] || 0 } : { rpm: now[0] || 0, feed: next };
}
/** 'T7 broke 3 times in 140 minutes of steel, twice in the cut Pocket of BRACKET' */
export function troubleWords(q) {
  const times = (n) => (n === 2 ? 'twice' : `${n} times`), name = (s) => s.replace(/\.[^.]*$/, ''), cut = q.cut ? ` “${q.cut}” of ${name(q.program)}` : '';
  if (q.tools) return `${q.tools.map((t) => `T${t}`).join(' and ')} broke in the cut${cut}: ${times(q.n)} in all`;
  return `T${q.tool} broke or chipped ${times(q.n)} in ${Math.max(1, Math.round(q.minutes))} minutes${q.material ? ` of ${wordOf(q.material)}` : ''}${cut ? `, more than once in the cut${cut}` : ''}`;
}

// ------------------------------------------------------------------ a job's share
/** the usage of a program: needs: Map(tool -> minutes at a feed) (next_wear.js), of(tool) -> [{group, minutes}] of its cuts, [] when they are not known; real(minutes): as they turn out here */
export function usageOf(needs, of = () => [], real = (m) => m) {
  const out = [];
  for (const [tool, minutes] of needs) {
    const cuts = of(tool).filter((c) => c.minutes > 0), all = cuts.reduce((s, c) => s + c.minutes, 0), by = new Map();
    for (const c of cuts) by.set(c.group || '', (by.get(c.group || '') || 0) + c.minutes / all);
    for (const [group, share] of by.size ? by : [['', 1]]) out.push({ tool, group, minutes: real(minutes) * share });
  }
  return out;
}
/** the usage of a run in the log: what it really cut */
export const usageOfRun = (r) => r.tools.filter((t) => t.t > 0 && t.cut > 0).flatMap((t) => Object.entries(t.work && Object.keys(t.work).length ? t.work : { '': 1 }).map(([group, share]) => ({ tool: t.t, group, minutes: t.cut * share })));
/**
 * What so much cutting costs in cutters: {rows: [{tool, minutes, used: how many of its lives, edge: price of one, sum: of its wear, work: [{work, minutes, life, from}], guess: its price is one,
 *  broke: {n, minutes, sum, share: added for that} or null}], wear, broke, sum: both, unknown: [tools whose price nobody has said], guess: one of the prices or lives is a guess}. In the shop's money
 */
export function toolsCost(book, usage, material, { breaks = true, fixed = false, usual = false } = {}) {
  const rows = [], unknown = [], by = new Map();
  for (const u of usage) { if (!by.has(u.tool)) by.set(u.tool, new Map()); const w = workOf(u.group, book.tool(u.tool)), m = by.get(u.tool); m.set(w, (m.get(w) || 0) + u.minutes); }
  for (const [tool, works] of [...by].sort((a, b) => a[0] - b[0])) {
    let q = costsOf(book, tool), edge = edgeOfTool(q);
    // (usual: what such a tool costs as a rule, where nobody has said it)
    if (edge === null && usual && book.tool(tool)) { const g = guessPrice(book.tool(tool)); if (g) { q = { ...q, ...g, ...Object.fromEntries(['new', 'insert', 'grind'].filter((k) => g[k] !== undefined).map((k) => [k, g[k] * usual])), guess: true }; edge = edgeOfTool(q); } }
    const work = [...works].map(([w, minutes]) => { const l = lifeOf(book, tool, material, w, fixed); return { work: w, minutes, life: l.minutes, from: l.from }; });
    const minutes = work.reduce((s, w) => s + w.minutes, 0), used = work.reduce((s, w) => s + w.minutes / w.life, 0), b = breaks ? breaksOf(book, tool, material) : null;
    if (edge === null) unknown.push(tool);
    rows.push({ tool, minutes, used, edge, sum: edge === null ? 0 : used * edge, work, guess: !!q.guess, broke: b && b.n ? { n: b.n, minutes: b.minutes, sum: b.sum, share: b.rate * minutes } : null });
  }
  const wear = rows.reduce((s, r) => s + r.sum, 0), broke = rows.reduce((s, r) => s + (r.broke ? r.broke.share : 0), 0);
  return { rows, wear, broke, sum: wear + broke, unknown, guess: rows.some((r) => r.edge !== null && (r.guess || r.work.some((w) => w.from === 'guess'))) };
}
/** the cutters of several programs, each so many times: [[toolsCost()'s or null, times]] -> the same, all together */
export function addCosts(some) {
  const by = new Map(), all = some.filter(([c]) => c);
  for (const [c, times] of all) for (const r of c.rows) {
    const had = by.get(r.tool), more = { ...r, minutes: r.minutes * times, used: r.used * times, sum: r.sum * times, work: r.work.map((w) => ({ ...w, minutes: w.minutes * times })), broke: r.broke && { ...r.broke, share: r.broke.share * times } };
    if (!had) { by.set(r.tool, more); continue; }
    for (const w of more.work) { const same = had.work.find((q) => q.work === w.work); if (same) same.minutes += w.minutes; else had.work.push(w); }
    Object.assign(had, { minutes: had.minutes + more.minutes, used: had.used + more.used, sum: had.sum + more.sum, broke: had.broke && more.broke ? { ...had.broke, share: had.broke.share + more.broke.share } : had.broke || more.broke });
  }
  const sum = (k) => all.reduce((s, [c, times]) => s + c[k] * times, 0);
  return { rows: [...by.values()].sort((a, b) => a.tool - b.tool), wear: sum('wear'), broke: sum('broke'), sum: sum('sum'), unknown: [...new Set(all.flatMap(([c]) => c.unknown))].sort((a, b) => a - b), guess: all.some(([c]) => c.guess) };
}
/** what a program's finished runs have really cost in cutters: {n, each: of one run, broke: what was lost with those that broke, in all}, null: none has run through. runs: its own, as it is now */
export function actualOf(book, runs, material) {
  const done = runs.filter((r) => r.ended === 'finished' && !r.from).slice(0, 10);
  if (!done.length) return null;
  const ids = new Set(runs.map((r) => r.id)), sum = done.reduce((s, r) => s + toolsCost(book, usageOfRun(r), r.material || material, { breaks: false }).sum, 0);
  return { n: done.length, each: sum / done.length, broke: eventsOf(book).filter((e) => ids.has(e.run)).reduce((s, e) => s + (e.cost || 0) + (e.scrap || 0), 0) };
}

// ------------------------------------------------------------------ whole ways to make a part, by their money (part_ways.js)
/** what goes along to where programs are planned: {hour, rates: {tool: [money for a minute of roughing, of finishing, of holes]}}, or null: what an hour costs is not known, or no tool's price.
 *  By what somebody has said and the plain guesses only, never by what is worn or was learnt: the same part gets the same program */
export function moneyFor(book, hour, material, tools) {
  if (!(hour >= 0) || hour === null || hour === undefined) return null;
  const rates = {};
  for (const n of tools) { const edge = edgeOfTool(costsOf(book, n)); if (edge !== null) rates[n] = ['rough', 'finish', 'hole'].map((w) => +(edge / lifeOf(book, n, material, w, true).minutes).toFixed(6)); }
  return Object.keys(rates).length ? { hour, rates } : null;
}
const head = (s) => String(s).toUpperCase().replace(/×/g, 'X').replace(/[^A-Z0-9]+/g, '');
/** what one go of a program costs in time and cutters, {time, tools}: made: makeProgram()'s, minutes: with its tool changes. The minutes of a cutter are all that it moves, so its share is a little more than in the price of the part; null: what one of its tools costs is not known */
export function moneyOf(made, money, minutes, machine) {
  const clock = made.kind === 'dp' ? made.clock : timesOf(made.program, machine);
  if (!money || !clock || !clock.by || made.tools.some((n) => !money.rates[n])) return null;
  const group = new Map(((made.list || {}).cuts || []).filter((c) => !c.skip).map((c) => [`${c.tool} ${head(c.title)}`, c.group]));
  let sum = 0;
  for (const [n, all] of clock.by) {
    if (!money.rates[n]) continue;
    const cuts = [...(clock.cuts || [])].filter(([k]) => k.startsWith(`${n} `)), known = cuts.reduce((s, [, m]) => s + m, 0), rate = (g) => money.rates[n][{ rough: 0, finish: 1, hole: 2 }[workOf(g)]];
    const plain = [...group].find(([k]) => k.startsWith(`${n} `));
    sum += cuts.reduce((s, [k, m]) => s + m * rate(group.get(k) || (plain || [])[1] || ''), 0) + Math.max(0, all - known) * rate((plain || [])[1] || '');
  }
  return { time: minutes * money.hour / 60, tools: sum };
}

// ------------------------------------------------------------------ the month
/**
 * What tools cost from one moment to another (ms): {tools: [{tool, minutes, wear, broke, n: broken or chipped, out: taken out in all, sum}], jobs: [{name, runs, minutes, wear, broke, sum}], wear, broke, sum, unknown: [tools], guess, short: the log begins later than from}.
 * runs: the log's, of this machine. The dearest first
 */
export function reportOf(book, runs, from, to, full = 500) {
  const tools = new Map(), jobs = new Map(), at = (map, key, one) => { if (!map.has(key)) map.set(key, one); return map.get(key); }, stem = (s) => String(s || '').replace(/\.[^.]*$/, ''), unknown = new Set();
  const tool = (n) => at(tools, n, { tool: n, minutes: 0, wear: 0, broke: 0, n: 0, out: 0, sum: 0 }), job = (name) => at(jobs, name, { name, runs: 0, minutes: 0, wear: 0, broke: 0, sum: 0 });
  let guess = false;
  for (const r of runs) {
    if (r.start * 1000 < from || r.start * 1000 >= to) continue;
    const c = toolsCost(book, usageOfRun(r), r.material || '', { breaks: false }), j = job(stem(r.program));
    j.runs += 1;
    j.wear += c.wear;
    for (const q of c.rows) { const t = tool(q.tool); t.minutes += q.minutes; t.wear += q.sum; j.minutes += q.minutes; }
    for (const n of c.unknown) unknown.add(n);
    guess = guess || c.guess;
  }
  for (const e of eventsOf(book)) {
    if (e.id < from || e.id >= to) continue;
    const t = tool(e.t), lost = (e.cost || 0) + (e.scrap || 0);
    t.out += 1;
    if (!FAILS.has(e.why)) continue;
    t.n += 1;
    t.broke += lost;
    if (e.program && lost) job(stem(e.program)).broke += lost;
  }
  const done = (map) => [...map.values()].map((q) => ({ ...q, sum: q.wear + q.broke })).sort((a, b) => b.sum - a.sum || b.minutes - a.minutes), all = done(tools), sum = (f) => all.reduce((s, q) => s + f(q), 0);
  return { tools: all, jobs: done(jobs), wear: sum((q) => q.wear), broke: sum((q) => q.broke), sum: sum((q) => q.sum), unknown: [...unknown].sort((a, b) => a - b), guess, short: runs.length >= full && Math.min(...runs.map((r) => r.start * 1000)) > from };
}
/** what is to be ordered: [{tool, drawer, order}] */
export const toOrder = (book) => Object.entries((book.costs || {}).tools || {}).filter(([, q]) => q.order !== undefined && q.drawer !== undefined && q.drawer <= q.order).map(([n, q]) => ({ tool: Number(n), drawer: q.drawer, order: q.order, inserts: hasInserts(q) })).sort((a, b) => a.tool - b.tool);
/** the report as a file for a spreadsheet. name(tool): its words */
export function csvOfReport(rep, orders, name, title) {
  const cell = (v) => { const s = typeof v === 'number' ? String(+v.toFixed(2)) : String(v ?? ''), t = typeof v === 'string' && /^[=+\-@\t]/.test(s) ? `'${s}` : s; return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const rows = [['What tools cost', title], [], ['Tool', 'What it is', 'Minutes cut', 'Worn', 'Broken', 'How many broke', 'Taken out', 'In all'], ...rep.tools.map((q) => [`T${q.tool}`, name(q.tool), q.minutes, rep.unknown.includes(q.tool) ? 'price not said' : q.wear, q.broke, q.n, q.out, q.sum]), ['In all', '', '', rep.wear, rep.broke, '', '', rep.sum],
    [], ['Job', 'Runs', 'Minutes cut', 'Worn', 'Broken', 'In all'], ...rep.jobs.map((q) => [q.name, q.runs, q.minutes, q.wear, q.broke, q.sum]), ...(orders.length ? [[], ['To order', 'What it is', 'In the drawer', 'Order at'], ...orders.map((q) => [`T${q.tool}`, name(q.tool), q.drawer, q.order])] : [])];
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
