// part_cost.js - what a tool costs a program before it cuts anything: its change, and fetching it when it is not at hand. A shop has a few tools it takes
// for most jobs ('here': on its short list, or in the changer), some more on a shelf ('reserve') and a long list of all it could take ('rest'). The planner
// picks by all of the time: cutting, changes and fetching, each tool once. Never less accurate for it: a tool that is nearer is only taken where it makes
// the cut as well (near()). A shop without a short list has every tool here, and is planned for as if there were no levels at all.
// The last part gives the tools of the library their numbers and says what has to be loaded. No page here.
import { MACHINE } from '../speeds-and-feeds/machine_time.js';

/** minutes to fetch a tool and set it up, as long as nobody has said it (machine.fetch) */
export const FETCH = { reserve: 5, rest: 20 };
/** minutes one clamping more counts for, for turning the part and all that can go wrong with it, and how many more it counts for where it is held loosely or in soft jaws: as long as nobody has said it (machine.clamp) */
export const CLAMP = { again: 10, loose: 10 };
/** what a holding counts for, in minutes, beside its cutting. how: its kind of hold (part_whole.js) */
export const clampOf = (machine, how = null) => { const c = { ...CLAMP, ...((machine || {}).clamp || {}) }; return c.again + (how && (how.kind === 'loose' || how.kind === 'soft') ? c.loose : 0); };
/** numbers from here on stand for tools of the library while a program is planned: none of them ever gets into one */
export const NO_NUMBER = 10000;
const ORDER = { here: 0, reserve: 1, rest: 2 };
export const levelOf = (t) => (t && t.level in ORDER ? t.level : 'here');
/** has the shop said which tools are at hand, or somebody which ones to take for this job? Without that nothing here changes anything */
export const hasLevels = (tools) => tools.some((t) => levelOf(t) !== 'here' || t.named);
/** minutes it takes to fetch it: 0 when it is here, or when somebody wants it for this job */
export const fetchOf = (t, machine) => (!t || t.named || levelOf(t) === 'here' ? 0 : ((machine || {}).fetch || FETCH)[levelOf(t)] ?? FETCH[levelOf(t)]);
/** What a tool costs a program, in minutes: this is the one place that says it. has: the program has got it already */
export const costOf = (t, machine, has = false) => (has ? 0 : ((machine || MACHINE).change ?? MACHINE.change) + fetchOf(t, machine));
/** which comes first: one named for this job, then the short list and what the program has got already, the reserve, the rest */
export const orderOf = (t, has = false) => (t.named ? -1 : has ? 0 : ORDER[levelOf(t)]);

/**
 * The tool that is taken instead of best, which is what is picked without looking where the tools are: the nearest one that makes the cut as well.
 * good: the tools for it, the best first; as(t, best): does t make it as accurately; has(t): the program has got it. Of one order the first in good.
 * minutes(t): about how long the cut takes with it, and what it costs to have it: then one further away is taken where that is sooner, all in all
 */
export function near(good, best, as, has = () => false, minutes = null) {
  if (minutes && best && !good.some((t) => t.named && as(t, best))) {
    const first = new Map();
    for (const t of good) { const q = orderOf(t, has(t)); if (!first.has(q) && (t === best || as(t, best))) first.set(q, t); }
    return [...first].sort((a, b) => a[0] - b[0]).map(([, t]) => ({ t, m: minutes(t) })).reduce((a, b) => (b.m < a.m - 0.05 ? b : a)).t;
  }
  let [it, o] = [best, best ? orderOf(best, has(best)) : 0];
  if (best) for (const t of good) { const q = t === best ? o : orderOf(t, has(t)); if (q < o && as(t, best)) { it = t; o = q; } }
  return it;
}

/** Of sizes that are only there to be quicker: all that are at hand, and of those that have to be fetched some, a tenth apart. A catalog has hundreds of sizes, and to look at each
 *  takes longer than the next one of them saves. (With a hundred sizes or fewer all of them.) list: the biggest first; far(t): it has to be fetched; keep: these in any case */
export function thin(list, far, keep = []) {
  let last = Infinity;
  const some = list.filter(far), least = some.at(-1);
  if (some.length <= 100) return list;
  return list.filter((t) => { if (!far(t)) return true; if (t.diameter > last / 1.1 && t !== least && !keep.includes(t)) return false; last = Math.min(last, t.diameter); return true; });
}

// ---------------------------------------------------------------- what the program says of its tools
const FROM = { here: 'on the short list', reserve: 'from the reserve', rest: 'from the long list' };
/** a cut in a sentence: "the 5/16-18 thread", "the 0.332 hole" */
export function cutWords(c) {
  const t = String(c.title || '').replace(/^\d+ OF \d+ /, ''), low = (s) => s.toLowerCase().replace(/\bnpt\b/g, 'NPT').replace(/\bm(?=\d)/g, 'M').replace(/\br(?=\d)/g, 'R');
  const thread = /^(?:THREAD MILL|THREAD|TAP) (.*)$/.exec(t), hole = /^(?:DRILL|BORE|COUNTERBORE|REAM) (\S+)$/.exec(t);
  return thread ? `the ${thread[1]} thread` : hole ? `the ${hole[1]} ${/^C/.test(t) ? 'counterbore' : /^R/.test(t) ? 'reamed hole' : 'hole'}` : `"${low(t)}"`;
}
const minutes = (v) => { const n = Math.max(1, Math.round(v)); return `${n} minute${n > 1 ? 's' : ''}`; };
/**
 * Why a tool that is not here is in the program, in one line. cuts: those it makes; how: what the search over the plan found (fewerTools()):
 * {saves: minutes more it would take without it}, {needed: true: nothing nearer makes them as well}, or nothing, when it wasn't looked at
 */
export function whyOf(t, cuts, how, machine) {
  const T = `T${t.tool} ${FROM[levelOf(t)]}`, c = cuts[0], nearer = levelOf(t) === 'rest' ? 'on the short list or in reserve' : 'on the short list', kinds = new Set(['drill', 'tap', 'thread', 'npt', 'ream', 'under']);
  if (cuts.some((q) => q.own)) return `${T} was chosen by hand`;
  if (how && how.saves !== undefined) return `${T} saves ${minutes(how.saves)}, and takes ${+fetchOf(t, machine).toFixed(1)} to fetch`;
  const only = cuts.find((q) => !(q.choices || []).some((o) => o.tool !== t.tool && o.use === t.use && orderOf(o) < orderOf(t))) || null;
  if (only && t.use === 'face') return `No face mill ${nearer}`;
  if (only) return `Nothing ${nearer} makes ${cutWords(only)}`;
  if (how && how.needed) return `Nothing ${nearer} makes ${cutWords(how.cut || c)} as ${kinds.has(c.kind) ? 'well' : 'accurately'}`;
  return `${T} is the quicker way for ${cutWords(c)}`;
}

/** the tools of the library that a program uses get the free numbers, in the order they are first used, and never one that a tool of the shop has (taken: all of its tools). -> {take: [{lib, tool}], names: Map(old number -> new one)}, or null: there are too few */
export function numbersFor(used, free = [], taken = used) {
  const had = new Set(taken.map((t) => t.tool)), libs = used.filter((t) => t.tool >= NO_NUMBER), left = [...new Set(free)].filter((n) => Number.isInteger(n) && n > 0 && n < NO_NUMBER && !had.has(n));
  if (libs.length > left.length) return null;
  return { take: libs.map((t, i) => ({ lib: t.lib, tool: left[i] })), names: new Map(libs.map((t, i) => [t.tool, left[i]])) };
}
/** a text without any number of the library's: those that have got one are said by it, the others by what they are */
export const withNumbers = (text, names) => String(text).replace(/\bT(\d{5,})\b/g, (all, n) => (names.has(Number(n)) ? `T${names.get(Number(n))}` : 'A tool of the library'));
/** ... and a whole plan: its tools, its notes and what it warns of */
export function renumber(plan, names) {
  const say = (s) => (typeof s === 'string' ? withNumbers(s, names) : s), tools = new Set();
  for (const c of plan.cuts) {
    for (const t of [c.tool, ...(c.choices || [])]) if (t) tools.add(t);
    for (const k of ['title', 'error', 'lacks', 'rubs', 'beside', 'tell']) if (c[k]) c[k] = say(c[k]);
    if (c.tap && names.has(c.tap)) c.tap = names.get(c.tap); else if (c.tap >= NO_NUMBER) delete c.tap;
    if (c.notes) c.notes = [...c.notes].map(say);
  }
  for (const t of tools) if (names.has(t.tool)) t.tool = names.get(t.tool);
  for (const k of ['errors', 'warnings']) if (plan[k]) plan[k] = plan[k].map(say);
  for (const q of plan.left || []) { q.text = say(q.text); if (names.has(q.tool)) q.tool = names.get(q.tool); }
}

/**
 * What to load, in the order it is first used: [{tool, lib, level, place, why}]. cuts: in the order of the program; why: Map(tool's number -> what the search found);
 * place: of those whose place is known (t.place), and for the others then the lowest place that is empty, or whose tool this program doesn't use. all: every tool of the shop
 */
export function loadOf(cuts, { machine, why = new Map(), all = [], own = () => false }) {
  const by = new Map();
  for (const c of cuts) if (c.tool) { if (!by.has(c.tool.tool)) by.set(c.tool.tool, { t: c.tool, cuts: [] }); by.get(c.tool.tool).cuts.push({ ...c, own: own(c) }); }
  const count = (machine || {}).places || 0, places = new Map(all.filter((t) => t.place > 0 && t.place <= count).map((t) => [t.place, t.tool])), mine = new Map([...places].map(([p, n]) => [n, p]));
  const free = !places.size ? [] : [...Array(count).keys()].map((i) => i + 1).filter((p) => !by.has(places.get(p))).sort((a, b) => places.has(a) - places.has(b) || a - b);
  return [...by.values()].map(({ t, cuts: list }) => {
    const level = levelOf(t), place = mine.get(t.tool) || free.shift() || 0;
    return { tool: t.tool, ...(t.lib ? { lib: t.lib } : {}), level, ...(place ? { place } : {}), ...(level !== 'here' ? { why: t.named ? `T${t.tool} ${FROM[level]} was named for this job` : whyOf(t, list, why.get(t.tool), machine) } : {}) };
  });
}
/** the lines at the head of a program: every tool it needs, and where it is */
export const loadLines = (load) => (load || []).map((q) => `load T${q.tool}${q.place ? ` in place ${q.place}` : ''}: ${FROM[q.level]}`);
/** more tools than the changer holds: {places: {needs, has}, warning}, or null */
export function tooMany(load, machine) {
  const has = (machine || {}).places || 0, needs = load.length;
  return has && needs > has ? { places: { needs, has }, warning: `The program needs ${needs} tools and the changer holds ${has}: ${needs - has > 1 ? `${needs - has} of them go` : 'one of them goes'} in by hand at ${needs - has > 1 ? 'their' : 'its'} change` } : null;
}
