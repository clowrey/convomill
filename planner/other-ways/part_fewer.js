// part_fewer.js - fewer tool changes. The planner takes the quickest cutter for each cut, one after the other; on a mill whose tools
// are changed by hand a program with thirteen of them stands still longer than it cuts. Here the finished plan is looked at as a
// whole: can the cuts of one tool be made by others that are in the program anyway, and is that done sooner, the change counted in?
// Where a shop has said which tools are at hand (part_cost.js), a tool that has to be fetched costs that too, and it is also tried with others that are at hand and not in
// the program yet. swap: when nothing more comes of that, one end mill, or two, is tried for all plain holes together (part_bored.js), and bigger cutters where most of the time goes,
// also for a hole that a thin one winds itself down into for minutes.
// Nothing may get worse by it: no metal more that stays, no corner rounder, nothing refused. No page here (node --test).
//
// fewerTools() plans nothing itself. It is given the plan, and again(over), which plans with other tools for some cuts: over is {cut's key: {tool, ...}}, as in
// makeProgram()'s choices ({mill: true} for a drill's: these holes with an end mill). Two plans are held against each other by totalOf(), and by nothing else once neither is worse than the other.
import { MACHINE, pathSeconds } from '../speeds-and-feeds/machine_time.js';
import { fetchOf, orderOf } from './part_cost.js';
import { holeWays } from '../holes/part_bored.js';
import { doomed, placeOf } from './part_doomed.js';

/** cuts whose tool is picked by the hole's size, or by nothing that takes long */
const HOLES = new Set(['drill', 'tap', 'ream', 'spot', 'sink', 'plunge', 'bore', 'thread', 'npt', 'face']);
/** a cut's title as it stands in a program's text (part_post.js) */
const headOf = (title) => String(title).toUpperCase().replace(/\u00d7/g, 'X').replace(/[^A-Z0-9]+/g, '');
/** minutes a G-code program of ours takes (part_post.js: G90, G91.1, no cycles), and how often it changes the tool */
export function minutesOf(text, machine = MACHINE) { const { minutes, changes } = timesOf(text, machine); return { minutes, changes }; }
const WORDS = Object.fromEntries([...'XYZIJF'].map((c) => [c, new RegExp(`${c}\\s*(-?[\\d.]+)`)]));
/** a pipe thread is one line of the program and many moves of its subprogram (linuxcnc/subroutines/dp_npt_thread_mill.ngc): what takes time of them. wide: the cutter's diameter */
function pipeThread(line, wide, k, moves) {
  const v = [...line.matchAll(/\[(-?[\d.]+)\]/g)].map((q) => Number(q[1])), [major, pitch, top, low, from] = v.slice(2, 7).map((q) => q * k), taper = Math.tan(v[8] * Math.PI / 180), [passes, spring, feed, down] = [v[11], v[12], v[13] * k, v[14] * k];
  if (!(pitch > 0 && passes > 0 && feed > 0 && down > 0)) return;
  const out = Math.min(top + pitch / 2, from), turns = Math.max(1, (out - low) / pitch), mid = (low + out) / 2;
  for (let p = 1; p <= passes + spring; p++) {
    const r = Math.max(0.005, major / 2 - taper * (top - mid) - 0.8 * pitch * (1 - Math.sqrt(Math.min(1, p / passes))) - wide / 2), curve = { feed, radius: r }, straight = [0, 0, -1];
    moves.push({ length: from - low, feed: down, from: straight, to: straight }, { ...curve, length: Math.PI * r / 2 });
    moves.push({ ...curve, length: Math.hypot(2 * Math.PI * r, pitch) * turns }, { ...curve, length: Math.PI * r / 2 }, { length: from - low, feed: 0, from: [0, 0, 1], to: [0, 0, 1] });
  }
}
/** the same, and by: Map(tool's number -> minutes it cuts), cuts: Map(tool's number and a cut's title -> its minutes) */
export function timesOf(text, machine = MACHINE) {
  const moves = [], at = [0, 0, 0], whose = [], by = new Map(), heads = [], cuts = new Map();
  const wide = new Map();            // the tools' diameters, as the program says them
  let [g, feed, k, changes, waits, now] = [0, 10, 1, 0, 0, 0];
  for (const row of text.split('\n')) {
    const line = row.replace(/\([^)]*\)/g, '');
    if (!line) { const m = /^\((.+): \d+\)$/.exec(row), t = /^\(T(\d+) ([\d.]+) /.exec(row); if (m) heads.push([moves.length, headOf(m[1])]); if (t) wide.set(Number(t[1]), Number(t[2]) * k); continue; }
    if (line.startsWith('o<dp_npt_thread_mill> call')) { pipeThread(line, wide.get(whose[moves.length] ?? now) || 0, k, moves); continue; }
    if (/\bG21\b/.test(line)) k = 1 / 25.4; else if (/\bG20\b/.test(line)) k = 1;
    if (/\bM0?6\b/.test(line)) { changes += 1; moves.push(null); whose[moves.length] = now = Number((/\bT(\d+)/.exec(line) || [])[1] || 0); }
    const wait = /\bG0?4 ?P([\d.]+)/.exec(line);
    if (wait) { waits += Number(wait[1]); continue; }
    if (/G53|G92|G10|G28|G30/.test(line)) continue;
    const m = /(?:^|\s)G0*([0-3])(?![\d.])/.exec(line);
    if (m) g = Number(m[1]);
    const word = (c) => { const q = line.includes(c) ? WORDS[c].exec(line) : null; return q ? Number(q[1]) : null; }, f = word('F');
    if (f !== null) feed = f * k;
    const to = ['X', 'Y', 'Z'].map((c, i) => { const v = word(c); return v === null ? at[i] : v * k; }), d = to.map((v, i) => v - at[i]);
    if (!['X', 'Y', 'Z', 'I', 'J'].some((c) => word(c) !== null)) continue;
    if (g < 2) {
      const length = Math.hypot(...d), way = length ? d.map((v) => v / length) : null;
      if (length > 1e-9) moves.push({ length, feed: g ? feed : 0, from: way, to: way });
    } else {
      const [i, j] = [(word('I') || 0) * k, (word('J') || 0) * k], r = Math.hypot(i, j), a0 = Math.atan2(-j, -i), a1 = Math.atan2(to[1] - at[1] - j, to[0] - at[0] - i), s = g === 3 ? 1 : -1;
      let turn = ((a1 - a0) * s) % (2 * Math.PI);
      if (turn <= 1e-9) turn += 2 * Math.PI;
      const flat = r * turn, length = Math.hypot(flat, d[2]), up = d[2] / (length || 1), c = flat / (length || 1), way = (a) => [-Math.sin(a) * s * c, Math.cos(a) * s * c, up];
      if (length > 1e-9) moves.push({ length, feed, radius: r, from: way(a0), to: way(a1) });
    }
    at.splice(0, 3, ...to);
  }
  let seconds = waits, h = -1;
  for (let i = 0; i < moves.length;) { let j = i; while (j < moves.length && moves[j]) j += 1; if (j > i) { let mine = 0; for (const [n, t] of pathSeconds(moves.slice(i, j), machine).entries()) { seconds += t; mine += t; while (h + 1 < heads.length && heads[h + 1][0] <= i + n) h += 1; if (heads[h]) { const id = `${whose[i] || 0} ${heads[h][1]}`; cuts.set(id, (cuts.get(id) || 0) + t / 60); } } by.set(whose[i] || 0, (by.get(whose[i] || 0) || 0) + mine / 60); } i = j + 1; }
  return { minutes: seconds / 60, changes, by, cuts };
}

/** the minutes of each cut of a plan, by what its program says (those of the same name share theirs); null: that isn't known. time: timesOf() that */
const takesIn = (plan, { cuts }) => (cuts ? (c) => (cuts.get(`${c.tool.tool} ${headOf(c.title)}`) || 0) / Math.max(1, plan.cuts.filter((q) => !q.skip && q.tool === c.tool && headOf(q.title) === headOf(c.title)).length) : null);

/** what a plan leaves or can't do, without the numbers of its tools */
const words = (list) => list.map((t) => String(t).replace(/\bT\d+\b/g, 'T')).sort(), cutTroubles = (plan) => plan.cuts.filter((c) => !c.skip).flatMap((c) => [c.error, c.lacks, c.rubs]).filter(Boolean);
/** the same place, and no more of it: a bit that stays beside a corner is called after another cutter when another one comes nearest to it */
const more = (q) => Number((/ and at (\d+) more place/.exec(q.text) || [])[1] || 0);
const samePlace = (q, p) => q.of === p.of && more(q) <= more(p) && Math.abs(q.x - p.x) <= Math.max(q.w, p.w) / 2 + 0.02 && Math.abs(q.y - p.y) <= Math.max(q.h, p.h) / 2 + 0.02 && Math.max(q.w, q.h) <= 1.02 * Math.max(p.w, p.h) + 0.004;
const worse = (a, b, exact) => {
  const list = (plan) => words([...plan.errors, ...(exact ? [] : (plan.left || []).map((q) => q.text)), ...cutTroubles(plan)]), was = list(b), now = list(a);
  if (now.length > was.length || now.some((t) => !was.includes(t))) return true;
  if (!exact) return false;
  // (a corner that keeps a cutter's radius: no bigger a cutter than the one that was there)
  const wide = (plan) => { const m = new Map(plan.cuts.filter((c) => c.tool).map((c) => [c.tool.tool, c.tool.diameter])); return (q) => m.get(q.tool) || 0; }, [d, e] = [wide(a), wide(b)], round = (q) => /leaves its radius in the inside corners/.test(q.text), near = (q, p) => q.of === p.of && Math.hypot(q.x - p.x, q.y - p.y) < Math.max(e(p), d(q)) + 0.02;
  if ((a.left || []).some((q) => { const at = round(q) ? (b.left || []).filter((p) => round(p) && near(q, p)) : []; return at.length && d(q) > Math.max(...at.map(e)) + 1e-6; })) return true;
  const plain = (q) => words([q.text.replace(/(leaves its radius in the inside corners), as at .*$/, '$1')])[0], had = new Set((b.left || []).map(plain));
  return (a.left || []).some((q) => !had.has(plain(q)) && !(b.left || []).some((p) => samePlace(q, p)));
};
/** does it leave something out that the other one makes? (With clamps a cut that a bigger cutter has no room for is left out and named: that is no time saved) */
const lessMade = (p, was) => { const made = new Set(was.cuts.filter((c) => !c.skip).map((c) => c.key)); return (p.lost || []).length > (was.lost || []).length || p.cuts.some((c) => c.skip && made.has(c.key)) || (!!p.blocked && !was.blocked) || (!!was.tabbed && !p.tabbed && !p.ring) || (!!p.ring && !!was.ring && p.ring.wide > was.ring.wide + 1e-6); };          // (a part that hangs in its block by tabs goes on doing so: with a wider cutter, that leaves no rim, it would lie loose; and a ring round the part is no wider than it has to be: part_free.js)
/** the biggest cutter that leaves its radius in inside corners, sharp ones or such as are rounder than drawn by it */
const roundest = (plan) => Math.max(0, ...plan.cuts.filter((c) => !c.skip && c.tool && [...(c.notes || [])].some((n) => /keep the cutter's radius|leaves its radius|corners of radius .* need an end mill/.test(n))).map((c) => c.tool.diameter));
/** does it leave more of a curved face out of reach than the other one? (Up to 0.06 of it, that is its inside corners, may be what a change less is worth: it is said) */
const missed = (p, was) => { const stays = (q) => (q.rests || []).reduce((n, o) => n + o.by, 0); if (stays(p) > stays(was) + 5e-4) return true; const had = new Map(was.cuts.flatMap((c) => (c.skip ? [] : c.misses || []))); return p.cuts.some((c) => !c.skip && (c.misses || []).some(([face, share]) => had.has(face) && share > had.get(face) + 0.06)); };
const ROUGHER = /keeps? the (?:cutter|size)|too narrow|no spot|sharp: |out of this cutter|drill point's cone|doesn't get to|not cut|of them (?:is|are) narrower|keep the .* of its point|corners of radius .* need an end mill|less exact/;
/** the notes of cuts [{key, notes, skip}] that say of one that it comes out less exact than in another plan: a rounder corner here, though not the roundest of all, or more that a ball doesn't get to */
export function roughNotes(cuts, than) {
  const notes = (list) => { const m = new Map(); for (const c of list) if (!c.skip) for (const n of c.notes || []) if (ROUGHER.test(n)) { const words = `${/radius/.test(n) ? placeOf(c.key) : c.key} ${n.replace(/\bT\d+\b/g, 'T').replace(/\d*\.?\d+/g, '#')}`, v = Math.max((m.get(words) || {}).v || 0, ...(n.replace(/\bT\d+\b/g, '').match(/\d*\.?\d+/g) || []).map(Number)); m.set(words, { v, note: n, cut: c }); } return m; };
  const had = notes(than);
  return [...notes(cuts)].filter(([words, q]) => !had.has(words) || q.v > had.get(words).v + 5e-4).map(([, q]) => q);
}
/** does the plan make less than the other one, or can it make something only roughly? (Where the other one happens to be more exact than was asked for, with a small cutter that was near, this one needn't be) */
export const lessGood = (p, was) => cutTroubles(p).length > cutTroubles(was).length || p.errors.length > was.errors.length || lessMade(p, was);
/** several out of one plate: does a wider cutter between them take a bigger one? */
const morePlate = (p, was) => [p, was].every((q) => q.copies && q.copies.way === 'plate' && q.stock) && [0, 1].some((a) => p.stock.max[a] - p.stock.min[a] > was.stock.max[a] - was.stock.min[a] + 0.002);
/** and is a tool that somebody named for this job in less of the cuts? */
const lessNamed = (p, was) => { const now = new Map(p.cuts.map((c) => [c.key, c])); return was.cuts.some((c) => !c.skip && c.tool && c.tool.named && !((now.get(c.key) || {}).tool || {}).named); };

/**
 * What a program takes all in all, in minutes: the one number two plans are held against each other by, the smaller the better.
 * plan: the cuts, whose tools they are; time: clock()'s {minutes, changes} of it; change: minutes a tool change takes; machine: what fetching a tool takes
 * that is not at hand (part_cost.js): that counts once for each tool
 */
export const totalOf = (plan, time, { change, machine = null }) => time.minutes + change * time.changes + toolsIn(plan).reduce((n, t) => n + fetchOf(t, machine), 0);
/** the tools a plan really uses, each once, in the order of its cuts */
export const toolsIn = (plan) => [...new Map(plan.cuts.filter((c) => !c.skip && c.tool).map((c) => [c.tool.tool, c.tool])).values()];

/**
 * plan: a finished one; over: what was chosen for its cuts (those with a tool of somebody's own choice stay);
 * again(over, peek) -> a plan with these choices, or null when that was too much work: then it was the last. peek(cuts): asked once, when all but the curved faces is planned: true: it is given up, and {given: true} comes back; clock(plan) -> {minutes, changes, by: minutes by tool, for swap}; change: minutes a tool change takes;
 * most: how many plans may be made for it; may() -> is there work left for another one, asked before each (never a clock: part_effort.js); say(share, tries)
 * machine: with levels, what fetching takes; levels: some tools are not at hand; swap: end mills are tried for the drilled holes, and bigger cutters where most of the time goes;
 * strict: fewer tools may cost nothing at all either: where changes take next to no time; bored: false: the drilled holes stay with their drills; offers: [(over) -> the plan as it would be if a tool change took longer, or no time at all, with these choices, or null]: other tools worth a try; last: the number of the tool that is in the spindle when it begins (clock() counts no change for it); grow(): called once before that: there is work left for it, however much was done until then
 * -> {plan, over, saved: tool changes less, minutes: less of all it takes, tries: plans that were made, why: Map(tool -> {saves: minutes more without it} or {needed: true, cut}) of those that are fetched}
 * The same plan, choices and answers always give the same: what is tried, and in which order, hangs on nothing else.
 */
export function fewerTools(plan, over, { again, clock, change, most = 30, may = () => true, say = () => {}, machine = null, levels = false, swap = false, strict = false, bored = true, grow = () => {}, offers = [], last = 0 }) {
  const own = new Set(Object.entries(over || {}).filter(([, v]) => v && (v.tool || v.rpm || v.feed)).map(([k]) => k)), rated = (p) => { const time = clock(p); return { time: { ...time, takes: takesIn(p, time) }, total: totalOf(p, time, { change, machine }) }; };
  // (what fewer tools may cost of a corner is said by the roundest of the program; what comes after that may cost nothing at all)
  let exact = levels || strict;
  let best = { plan, over: { ...over }, ...rated(plan) }, tries = 0;
  const known = doomed({ change, machine, round: roundest }), first = best, seen = new Map();          // what came of each try: its total, or Infinity: something was worse
  const byTool = (p) => { const m = new Map(); for (const c of p.cuts) if (!c.skip && c.tool && c.key) { if (!m.has(c.tool.tool)) m.set(c.tool.tool, []); m.get(c.tool.tool).push(c); } return m; };
  const idOf = (next) => JSON.stringify(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const nextOf = (cuts, way) => { const next = { ...best.over }; cuts.forEach((c, i) => { if (way[i]) next[c.key] = { ...next[c.key], ...(way[i].mill ? { mill: true } : { tool: way[i].tool }) }; }); return next; };
  const costly = (cuts) => levels && fetchOf(cuts[0].tool, machine) > 0;
  /** the ways to do without this tool: each a tool for each of its cuts. missing: a cut that no other one is there for */
  function without(tool, cuts, used) {
    const size = (c) => (a, b) => Math.abs(Math.log(a.diameter / c.tool.diameter)) - Math.abs(Math.log(b.diameter / c.tool.diameter)) || a.tool - b.tool, ways = [];
    const from = (ok) => {
      const others = cuts.map((c) => (c.choices || []).filter((t) => t.tool !== tool && ok(t) && t.use === c.tool.use).sort(size(c)));
      if (others.some((q) => !q.length)) return cuts[others.findIndex((q) => !q.length)];
      // the nearest in size, then the nearest smaller ones, then the nearest bigger ones
      const pick = (f) => cuts.map((c, i) => others[i].find((t) => f(t, c)) || others[i][0]);
      ways.push(pick(() => true), pick((t, c) => t.diameter <= c.tool.diameter), pick((t, c) => t.diameter >= c.tool.diameter));
      return null;
    };
    let missing = from((t) => used.has(t.tool));
    // one that has to be fetched is also tried with what is at hand and not in the program yet; and its holes with an end mill
    if (costly(cuts)) { const order = orderOf(cuts[0].tool), none = from((t) => used.has(t.tool) || orderOf(t) < order); if (cuts.every((c) => c.kind === 'drill' && /^(?:\d+\|)?drill /.test(c.key))) { ways.push(cuts.map(() => ({ mill: true }))); missing = null; } else missing = none; }
    return { ways, missing };
  }
  /** one try: true: it is the best now, false: it isn't, null: no more of them */
  function look(next) {
    const id = idOf(next);
    if (seen.has(id)) return false;
    const no = known.cant(best, next, exact);
    // (where tools have to be fetched it is said what each of them saves: that is no matter of about)
    if (no && !(levels && no.about)) { seen.set(id, no.bad ? Infinity : best.total + no.more); return false; }
    if (tries >= most || !may()) return null;
    seen.set(id, NaN);
    tries += 1;
    say(tries / most, tries);
    // (halfway through its planning it is looked at once: when it is lost by then the rest is not planned)
    let lost = null;
    const p = again(next, (cuts) => { lost = known.lost(best, next, cuts, (list) => roundest({ cuts: list })); return !!lost && !(levels && lost.about); });
    if (!p) return null;
    if (p.given) { seen.set(id, lost.bad ? Infinity : best.total + lost.more); if (lost.bad) known.learn(best, next, { bad: true, exact }); return false; }
    // (what the plan says of itself first, then the time: what it leaves is looked at cell by cell, and only when it is sooner)
    const soon = !p.errors.length && p.cuts.every((c) => c.skip || (c.tool && !c.error)), rough = exact ? roughNotes(p.cuts, best.plan.cuts) : [];
    let now = null;
    let bad = rough.length > 0 || lessMade(p, best.plan) || roundest(p) > roundest(best.plan) + 1e-6 || missed(p, first.plan) || (exact && (lessNamed(p, best.plan) || morePlate(p, best.plan)));
    if (!bad && soon && !levels) { now = rated(p); if (now.total > best.total - 0.05) { seen.set(id, now.total); known.learn(best, next, { minutes: now.time.minutes }); return false; } }
    bad ||= worse(p, best.plan, exact);
    if (bad) { seen.set(id, Infinity); known.learn(best, next, { bad, exact, keys: rough.map((q) => q.cut.key), alone: soon }); return false; }
    now ||= rated(p);
    seen.set(id, now.total);
    if (now.total > best.total - 0.05) { known.learn(best, next, { minutes: now.time.minutes }); return false; }
    best = { plan: p, over: next, ...now };
    return true;
  }
  const wide = (cuts) => Math.max(...cuts.map((c) => c.tool.diameter));
  /** true: something was better, false: nothing was, null: no more tries */
  function fewer() {
    // (first what has to be fetched, then what does least; of two the smaller, then the one with the lower number)
    const used = byTool(best.plan), price = (cuts) => (levels ? fetchOf(cuts[0].tool, machine) : 0), list = [...used].sort(([s, a], [t, b]) => price(b) - price(a) || a.length - b.length || wide(a) - wide(b) || s - t);
    for (const [tool, cuts] of list) {
      if ((used.size < 2 && !costly(cuts)) || cuts.some((c) => own.has(c.key))) continue;
      for (const way of without(tool, cuts, used).ways) { const r = look(nextOf(cuts, way)); if (r !== false) return r; }
    }
    return false;
  }
  /** one end mill, or two, for the holes that are drilled */
  function milled() {
    if (!bored) return false;
    for (const { cuts, tools } of holeWays(best.plan, { change, machine, own })) { const r = look(nextOf(cuts, tools)); if (r !== false) return r; }
    return false;
  }
  /** the tool that is in the spindle from the holding before this one: for all that the first tool here does, or for the first cut */
  function carried() {
    const c = last && best.plan.cuts.find((q) => !q.skip && q.tool && q.at && q.at.length);
    if (!c || c.tool.tool === last || own.has(c.key)) return false;
    for (const cuts of [byTool(best.plan).get(c.tool.tool) || [c], [c]]) {
      const way = cuts.map((q) => (own.has(q.key) ? null : (q.choices || []).find((t) => t.tool === last && t.use === q.tool.use)));
      if (way.every(Boolean)) { const r = look(nextOf(cuts, way)); if (r !== false) return r; }
    }
    return false;
  }
  /** What the planner takes for each cut when a change costs another time than here: some of that can be better here, too, and it is no more than one planning to ask. All of it, then each other tool by itself */
  function offered() {
    let any = false;
    for (const ask of offers) {
      const p = tries < most && may() ? ask(best.over) : null;
      if (!p || p.errors.length) continue;
      const at = new Map(p.cuts.filter((c) => !c.skip && !c.error && c.tool && c.key).map((c) => [c.key, c])), sets = new Map(), own1 = (key) => own.has(key) || [...own].some((k) => placeOf(k) === placeOf(key));
      for (const c of best.plan.cuts) {
        const q = at.get(c.key);
        if (c.skip || !c.tool || !q || q.tool === c.tool || own1(c.key) || !(c.choices || []).includes(q.tool)) continue;
        const id = `${c.tool.tool}>${q.tool.tool}`;
        if (!sets.has(id)) sets.set(id, []);
        sets.get(id).push([c, q.tool]);
      }
      const list = [...sets.values()], all = list.flat();
      for (const set of list.length > 1 ? [all, ...list] : list) {
        const now = set.filter(([c, t]) => best.plan.cuts.some((q) => q.key === c.key && q.tool === c.tool && q.tool !== t));
        if (now.length < set.length) continue;
        const r = look(nextOf(set.map(([c]) => c), set.map(([, t]) => t)));
        if (r === null) return null;
        any ||= r;
      }
    }
    return any;
  }
  /** other cutters for what takes longest: for all that one of them does, then for the longest cuts by themselves. Bigger ones, step by step, and those that are in the program anyway */
  function bigger() {
    const by = best.time.by, order = (t) => orderOf(t, byTool(best.plan).has(t.tool)), price = (t) => (byTool(best.plan).has(t.tool) ? 0 : change + fetchOf(t, machine));
    if (!by) return false;
    const takes = (c) => best.time.takes(c);
    const can = (c) => c && c.tool && !c.skip && c.key && !own.has(c.key) && !HOLES.has(c.kind), now = (key) => best.plan.cuts.find((c) => c.key === key), first = (list) => list.sort((a, b) => order(a) - order(b) || a.diameter - b.diameter || a.tool - b.tool)[0] || null;
    const wider = (c, more, long) => first((c.choices || []).filter((t) => t.use === c.tool.use && t.diameter >= more * c.tool.diameter && t.diameter < 1.7 * more * c.tool.diameter && price(t) < 0.7 * long));
    let any = false;
    // (Holes that a thin cutter winds itself down into for minutes: the widest that goes in goes straight down and once round. The planner takes that one by itself only where no other fits)
    for (const c of best.plan.cuts.filter((q) => q.kind === 'bore' && q.use === 'mill' && !q.skip && q.tool && q.key && q.d && !own.has(q.key) && takes(q) > 1).sort((a, b) => takes(b) - takes(a) || (a.key < b.key ? -1 : 1)).slice(0, 2)) {
      const fits = (c.choices || []).filter((t) => t.use === 'mill' && t.diameter > 0.9 * c.d && t.diameter <= c.d - 0.002 && t.diameter > c.tool.diameter && price(t) < 0.7 * takes(c)), wide = Math.max(0, ...fits.map((t) => t.diameter)), t = first(fits.filter((q) => q.diameter === wide));
      const r = t ? look(nextOf([c], [t])) : false;
      if (r === null) return null;
      any ||= r;
    }
    for (const [tool, cuts] of [...byTool(best.plan)].sort(([s], [t]) => (by.get(t) || 0) - (by.get(s) || 0) || s - t).slice(0, 4)) {
      const long = best.time.by.get(tool) || 0, of = cuts.map((c) => now(c.key)).filter((c) => can(c) && c.tool.tool === tool);
      if (long < 0.75 || of.length < 2) continue;
      for (const more of [1.2, 1.9]) {
        const way = of.map((c) => wider(c, more, long));
        if (!way.some(Boolean)) continue;
        const r = look(nextOf(of, way));
        if (r === null) return null;
        if (r) { any = true; break; }
      }
    }
    for (const { key } of best.plan.cuts.filter(can).map((c) => ({ key: c.key, long: takes(c) })).filter((q) => q.long > 0.5).sort((a, b) => b.long - a.long || (a.key < b.key ? -1 : 1)).slice(0, 5)) {
      // (a narrow pocket or window, and its walls, with a cutter that just goes in: once through, and a small one only for the corners)
      const pocket = now(key), walls = can(pocket) && pocket.kind === 'pocket' && best.plan.cuts.find((c) => can(c) && c.kind === 'walls' && placeOf(c.key) === placeOf(key)), wide = walls && Math.max(...pocket.choices.filter((t) => t.use === 'mill').map((t) => t.diameter));
      if (walls && wide > pocket.tool.diameter && wide < 3.5 * pocket.tool.diameter) {
        for (const d of [...new Set(pocket.choices.filter((q) => q.use === 'mill' && q.diameter >= 0.85 * wide && q.diameter > pocket.tool.diameter).map((q) => q.diameter))].sort((a, b) => b - a).slice(0, 3)) {
          const t = first(pocket.choices.filter((q) => q.use === 'mill' && q.diameter === d)), corners = `${key} rest 1`, both = nextOf([pocket, walls], [t, t]);
          if (price(t) >= 0.7 * takes(now(key)) || !walls.choices.includes(t)) continue;
          let r = look(both);
          if (r === false && !own.has(corners) && walls.tool.diameter < d - 1e-6) r = look({ ...both, [corners]: { ...best.over[corners], tool: walls.tool.tool } });
          if (r === null) return null;
          any ||= r;
          if (r) break;
        }
      }
      for (const more of [1.001, 1.2, 1.9, 3, 5, 0]) {
        const c = now(key), long = can(c) ? takes(c) : 0;
        if (long < 0.5) break;
        // (0: one that is in the program for something else, the nearest in size)
        const t = more ? wider(c, more, long) : (c.choices || []).filter((q) => q !== c.tool && q.use === c.tool.use && byTool(best.plan).has(q.tool) && q.diameter < c.tool.diameter && q.diameter > 0.4 * c.tool.diameter).sort((a, b) => b.diameter - a.diameter || a.tool - b.tool)[0];
        if (!t) continue;
        const r = look(nextOf([c], [t]));
        if (r === null) return null;
        any ||= r;
      }
    }
    return any;
  }
  for (let more = true; more;) more = fewer();
  if (swap) {
    grow();
    most += 40;
    exact = true;
    for (let more = true; more;) { more = milled(); if (more === false) more = bigger(); if (more === false) more = offered(); if (more === false) more = carried(); if (more) for (let less = true; less;) less = fewer(); }
  }
  const why = new Map();
  if (levels) for (const [tool, cuts] of byTool(best.plan)) {
    if (!costly(cuts)) continue;
    const { ways, missing } = without(tool, cuts, byTool(best.plan)), came = ways.map((way) => seen.get(idOf(nextOf(cuts, way)))), least = Math.min(Infinity, ...came.filter((v) => v < Infinity));
    if (missing) why.set(tool, { needed: true, cut: missing }); else if (least < Infinity) why.set(tool, { saves: Math.max(0, least - best.total) + fetchOf(cuts[0].tool, machine) }); else if (came.length && came.every((v) => v === Infinity)) why.set(tool, { needed: true });
  }
  return { plan: best.plan, over: best.over, saved: first.time.changes - best.time.changes, minutes: first.total - best.total, tries, why };
}
