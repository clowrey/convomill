// part_ways.js - the few whole ways to make this part that are worth a choice: with a drill for each size of hole, with one end mill for all of them, with the
// fewest tool changes, or with the quickest cutting. The program that comes first is the planner's own pick: what takes least time in all. The others are worked out after it, one
// after the other (ways_worker.js), by the same planner with another wish (makeProgram()'s way), so each is a whole program, checked as any other, and can be taken at once.
// Nothing is shown of a way that gains nothing in anything, and nothing at all when there is no real choice. No page here (node --test test_part_ways.mjs).
// Where the shop has said what an hour and its tools cost, each way has its money too (tool_money.js), and the cheapest is called "Lowest cost" when it isn't the quickest.
import { makeProgram } from '../part_make.js';
import { jobSaid, told } from './part_try.js';
import { cleanMachine } from '../speeds-and-feeds/machine_time.js';
import { toolUse } from '../part_cam.js';
import { parseToolCommentProfile } from '../tools/tool_comment.js';
import { moneyOf } from './tool_money.js';

/** the planner's own pick, and what else may be asked for: {id: makeProgram()'s way, name} */
export const WAYS = [{ id: '', name: 'Least time in all' }, { id: 'drills', name: 'A drill for each size of hole' }, { id: 'mill', name: 'One end mill for the holes' }, { id: 'few', name: 'Fewest tool changes' }, { id: 'quick', name: 'Quickest cutting' }];
export const MOST = 4;
const PICK = 'The planner\'s pick', EXACT = 'Least time, nothing less exact';
const DEAR = 12;             // minutes of cutting that nobody gives for one tool change less
const nameOf = (id) => WAYS.find((w) => w.id === id).name;
const holesIn = (made) => ((made.list || {}).cuts || []).filter((c) => !c.skip && c.plain);
const bored = (c) => c.kind === 'bore' || c.kind === 'plunge';

/** Which of them can come out otherwise for this program, in the order they are worked out. made: what makeProgram() gave for o */
export function waysToTry(made, o) {
  if (!made.ok || o.nest || made.cuts.length < 2) return [];
  const holes = holesIn(made), own = new Set(Object.entries(o.over || {}).filter(([, v]) => v && v.tool).map(([key]) => key)), free = holes.filter((c) => !own.has(c.key)), mills = new Set(free.filter(bored).map((c) => c.tool));
  const ids = ['', ...(free.some(bored) || o.way === 'mill' ? ['drills'] : []), ...(free.some((c) => !bored(c)) || mills.size > 1 || o.way === 'drills' ? ['mill'] : []), ...(made.tools.length > 1 || o.way ? ['few', 'quick'] : [])];
  return ids.filter((id) => id !== (o.way || ''));
}

/** one of them: {id, way: for makeProgram(), and with it kept with the part, name, program: the text, made: all that makeProgram() gave, tools: how many, changes, cutting: minutes, fetch, total: with this shop's change time, worse: '' or in plain words
 *  what is less good than in the planner's pick, better: the same, mine: it is the planner's pick, same: names of others that come out as this one, money: {time, tools} of one go, null: not known} */
function rowOf(id, made, o, money = null) {
  const job = jobSaid(made, o), { change } = cleanMachine(o.machine);
  const total = job.minutes + change * job.changes + job.fetch;
  return { id, way: id, name: nameOf(id), program: made.program, made, job, tools: made.tools.length, changes: job.changes, cutting: job.minutes, fetch: job.fetch, total, worse: '', better: '', mine: !id, same: [], money: money && moneyOf(made, money, total, cleanMachine(o.machine)) };
}
const alike = (a, b) => a.program === b.program || (a.changes === b.changes && Math.abs(a.cutting - b.cutting) < 0.05 && Math.abs(a.fetch - b.fetch) < 0.05 && !told(a.job, b.job).worse && !told(b.job, a.job).worse && [...a.made.tools].sort().join() === [...b.made.tools].sort().join());
/** is a at least as good as b in everything that is shown, and better in something or the same? (A few seconds are no gain) */
const costs = (r) => (r.money ? r.money.time + r.money.tools : NaN);
/** clearly cheaper: by a hundredth, and by more than a few cents */
const cheaper = (a, b) => costs(a) < 0.99 * costs(b) - 0.03;
const beats = (a, b) => !cheaper(b, a) && a.changes <= b.changes && a.tools <= b.tools && a.cutting <= b.cutting + Math.max(0.2, 0.03 * b.cutting) && a.total <= b.total + 0.1 && !told(b.job, a.job).worse;

/** Is it a choice that somebody could want: all of the part is made, and a tool change that it saves costs no more cutting than a slow change by hand takes, or the other way round */
const whole = (mine, r) => !/^(?:not made|leaves (?:more )?metal)|; (?:not made|leaves (?:more )?metal)/.test(told(mine.job, r.job).worse);
const sensible = (mine, r) => whole(mine, r) && (r.changes >= mine.changes || r.cutting - mine.cutting <= DEAR * (mine.changes - r.changes)) && (r.changes <= mine.changes || mine.cutting - r.cutting >= 0.1 * (r.changes - mine.changes));
/** the rows that are shown, out of those that are worked out: the planner's pick first, then by their time. now: the way the program that is there was made: it always stays */
export function realWays(rows, now = '', mm = false) {
  const mine = rows.find((r) => r.mine), out = [];
  if (!mine) return [];
  if (holesIn(mine.made).length > 1 && !holesIn(mine.made).some(bored)) mine.same = [nameOf('drills')];
  for (const r of [mine, ...rows.filter((q) => !q.mine)]) {
    const as = out.find((q) => alike(q, r));
    if (as) { if (!as.same.includes(r.name)) as.same.push(r.name); if (r.id === now) as.now = true; continue; }
    out.push({ ...r, same: [...(r.mine ? r.same : [])], now: r.id === now, ...(r.mine ? {} : told(mine.job, r.job, mm)) });
  }
  // the one that costs least, where that is known of all: it is shown even where it saves no time
  const known = out.every((r) => r.money), least = known ? out.filter((r) => whole(mine, r)).reduce((a, b) => (cheaper(b, a) ? b : a), out[0]) : null, quickest = out.reduce((a, b) => (b.total < a.total - 0.1 ? b : a), out[0]), cheap = least && least !== quickest && cheaper(least, quickest) ? least : null;
  const real = out.filter((r) => r.mine || r.now || r === cheap || (sensible(mine, r) && !out.some((q) => q !== r && beats(q, r) && !(beats(r, q) && out.indexOf(r) < out.indexOf(q)))));
  // (more than are shown: what takes longest goes)
  const some = [...real].sort((a, b) => (b.mine || b.now || b === cheap ? 1 : 0) - (a.mine || a.now || a === cheap ? 1 : 0) || a.total - b.total).slice(0, MOST);
  // (the search goes step by step and can miss a quicker one: then the first isn't called what it is not)
  const first = some.find((r) => r.mine);
  // (and where only one that makes something less exact is done sooner, that is what it is called by)
  const sooner = some.filter((r) => r.total < first.total - 0.1);
  if (sooner.length) first.name = sooner.every((r) => r.worse) ? EXACT : PICK;
  // (as few changes as another way that is shown has: then what sets it apart is said, or the name would be wrong)
  const few = some.find((r) => r.id === 'few'), level = few ? some.filter((r) => r !== few && r.changes <= few.changes) : [];
  if (level.length) few.name = level.every((r) => r.worse) && !few.worse ? 'Few tool changes, nothing less exact' : 'Few tool changes';
  if (cheap) Object.assign(cheap, { same: [cheap.name, ...cheap.same], name: 'Lowest cost', cheap: true });
  return some.length > 1 ? some.sort((a, b) => b.mine - a.mine || a.total - b.total) : [];
}

/**
 * The ways to make this part, each a whole program. o: as makeProgram() takes it, made: what it gave for that (with o.way: the way that was taken);
 * tell(rows): called each time one more is known; make: another maker of programs; money: moneyFor() of tool_money.js, null: not known
 * -> [{id, way, name, program, made, tools, changes, cutting, fetch, total, worse, better, mine, now: the program that is there, same, money}], at most MOST; [] when there is no real choice
 */
export function waysOf(part, o, made, tell = () => {}, make = makeProgram, money = null) {
  // (clock: a conversational program's text doesn't say how long it takes, so each comes with its times)
  const timed = (more) => make(part, { ...more, clock: true }), mm = part.units === 'mm', rows = made.ok ? [rowOf(o.way || '', made.clock ? made : { ...made, clock: timed(o).clock }, o, money)] : [];
  for (const id of waysToTry(made, o)) {
    const { way, ...rest } = o, it = timed({ ...rest, ...(id ? { way: id } : {}) });
    if (it.ok) rows.push(rowOf(id, it, o, money));
    tell(realWays(rows, o.way || '', mm));
  }
  return realWays(rows, o.way || '', mm);
}

/** For a shop that chooses by cost: the way that costs least, out of all that are worked out: what makeProgram() gave for it, with way: which one it is; made itself when that is it, when a way was picked by
 *  somebody (o.way), or when not all of the money is known. The same part, tools and prices give the same one.
 *  say(share, words): how far this is, from 0 to 1 */
export function cheapestOf(part, o, made, make, money, say = () => {}) {
  if (!money || !made.ok || o.way || o.nest) return made;
  // (each other way is planned as long as the first one was: how far it is goes on within each)
  let n = 0;
  const most = waysToTry(made, o).length, at = (share) => { if (n < most) say((n + share) / most, `Looking for what costs least, ${n + 1} of ${most}`); };
  at(0);
  const rows = waysOf(part, o, made, () => { n += 1; at(0); }, (p, q) => make(p, q, at), money), mine = rows.find((r) => r.mine);
  if (!mine || rows.some((r) => !r.money)) return made;
  const best = rows.filter((r) => !told(mine.job, r.job).worse).reduce((a, b) => (cheaper(b, a) ? b : a), mine);          // (never one that is less good for it: that is somebody's choice)
  return best === mine ? made : { ...best.made, way: best.way };
}

/**
 * All plain holes of the part at once: with a drill for each size, or all with this end mill. list: made.list.cuts, tools: [{tool, diameter, comment, profile?}] in inches
 * -> {n: holes, sizes, now: 'drills', a tool's number when one end mill makes them all, or '', drills: {key: {tool}}, mills: [{tool, over: {key: {tool}}, exact: false: some a little less}]}: what to choose for the cuts, or null: there is nothing to choose
 */
export function holesAtOnce(list, tools) {
  const by = new Map(tools.map((t) => [t.tool, { ...t, use: toolUse(t.profile ? t : { ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }) }])), holes = (list || []).filter((c) => !c.skip && c.plain), can = (c, use) => c.choices.map((n) => by.get(n)).filter((t) => t && t.use === use);
  if (holes.length < 2) return null;
  const size = (c) => Number(c.key.split(' ').pop()), near = (c) => can(c, 'drill').sort((a, b) => Math.abs(a.diameter - size(c)) - Math.abs(b.diameter - size(c)) || a.tool - b.tool)[0], first = holes.map(near);
  const seen = new Set(), all = can(holes[0], 'mill').filter((t) => holes.every((c) => c.choices.includes(t.tool))).sort((a, b) => b.diameter - a.diameter || holes.some((c) => c.tool === b.tool) - holes.some((c) => c.tool === a.tool) || a.tool - b.tool).filter((t) => !seen.has(t.diameter) && seen.add(t.diameter));
  const over = (pick) => Object.fromEntries(holes.map((c, i) => [c.key, { tool: pick(c, i).tool }])), one = new Set(holes.map((c) => c.tool)), deep = Math.max(...holes.map((c) => -c.z));
  if (!all.length) return null;
  return { n: holes.reduce((n, c) => n + c.n, 0), sizes: holes.length, now: holes.every((c) => c.kind === 'drill') ? 'drills' : one.size === 1 && holes.every(bored) ? [...one][0] : '', drills: first.every(Boolean) ? over((_c, i) => first[i]) : null,
    mills: all.slice(0, 6).map((t) => ({ tool: t.tool, over: over(() => t), exact: 4 * t.diameter >= deep && holes.every((c) => t.diameter <= 0.9 * size(c)) })) };
}
