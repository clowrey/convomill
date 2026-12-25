// tool_levels.js - which tools are at hand, for whoever plans with them and for the page: 'here' (on the short list, or in the changer),
// 'reserve' (in the shop, takes a while to fetch), 'rest' (the long list). Without a short list every tool that isn't in reserve is at hand.
// The library is the longer half of the long list: tools without a number, in a file of the service's own (tool_levels.py). They are asked
// for once and kept by their rev, here and in the worker that plans (make_away.js). A program that takes one gives it the lowest free number.
// No page here: next_levels.js draws what is said with this.
import { parseToolCommentProfile } from './tool_comment.js';
import { toolsOf } from '../read-program/part_cuts.js';
import { keptWhole } from '../sides/part_whole_text.js';

export const FETCH = { reserve: 5, rest: 20 };         // minutes, as long as nobody has said it
/** the numbers that stand for tools of the library while a program is planned: none of them ever gets into one */
export const NO_NUMBER = 10000;
const numberOf = (lib) => NO_NUMBER + Number((/^L([1-9]\d*)$/.exec(lib) || [])[1] || NaN);

/** t: what /api/tools says -> (T) => 'here' | 'reserve' | 'rest' */
export function levelsIn(t) {
  const l = (t && t.levels) || {}, inIt = new Set(Object.values(((t && t.places) || {}).in || {})), here = new Set(l.here || []), reserve = new Set(l.reserve || []);
  return (n) => (here.has(n) || inIt.has(n) ? 'here' : reserve.has(n) ? 'reserve' : here.size ? 'rest' : 'here');
}
/** which place of the changer a tool is in; 0: in none */
export const placeOf = (t, n) => Number((Object.entries(((t && t.places) || {}).in || {}).find(([, q]) => q === n) || [0])[0]);
/** the numbers that tools of the library can get, the lowest first; those of unticked tools are taken as well */
export function freeNumbers(t, most = 100) {
  const taken = new Set(((t && t.tools) || []).map((q) => q.tool)), out = [];
  for (let n = 1; n <= 999 && out.length < most; n++) if (!taken.has(n)) out.push(n);
  return out;
}

// ---------------------------------------------------------------- the library
let books = { rev: 0, wait: null };
/** the library that goes with t, {rev, units, tools: [[id, diameter, words], ...], taken: {id: the number it has got}, next}: loaded when it is another one than
 *  the last time; null: there is none. empty: also when there was one and nothing is left in it, for what it says of those that were taken */
export function libraryOf(t, get = async (url) => (await fetch(url)).json(), empty = false) {
  const says = (t && t.library) || {};
  if (!says.count && !(empty && says.rev)) return Promise.resolve(null);
  if (books.rev !== says.rev) {
    const mine = books = { rev: says.rev, wait: get(`/api/tools/library?rev=${says.rev}`).then((r) => { if (!r || !Array.isArray(r.tools)) throw new Error('The library of tools did not arrive'); return r; }) };
    mine.wait.catch(() => { if (books === mine) books = { rev: 0, wait: null }; });
  }
  return books.wait;
}
const MEASURES = ['tip_dia', 'corner_radius', 'head_height', 'neck_dia'];
/** its tools as the planner takes them, in inches; edge: what the shop says of end mills whose words don't tell what they are made of */
export function libraryTools(lib, edge = '') {
  const k = lib.units === 'mm' ? 1 / 25.4 : 1;
  return lib.tools.map(([id, d, comment]) => { const p = parseToolCommentProfile(comment, d); return { tool: numberOf(id), lib: id, diameter: d * k, comment, profile: k === 1 ? p : { ...p, ...Object.fromEntries(MEASURES.map((w) => [w, (p[w] || 0) * k])) }, level: 'rest', edge }; });
}
let kept = { key: '', tools: [] };
const keyOf = (q) => `${q.rev} ${q.units} ${q.edge || ''}`;
/** what goes to the worker once, and then only its name: library is what part.js puts into the options, {rev, units, tools, edge} */
export const nameOnly = ({ rev, units, edge }) => ({ rev, units, edge });
export function keepLibrary(library) { if (kept.key !== keyOf(library)) kept = { key: keyOf(library), tools: libraryTools(library, library.edge) }; }
/** the options for a planner that gets no library: a tool of it that is named for the job can't be used then, and that is said. none: nothing is left of what was named */
function besidesIt(o, why) {
  const { first = [], only = false } = o.job || {}, some = first.filter((q) => typeof q !== 'string');
  if (some.length === first.length) return { o, none: false, said: '' };
  return { o: { ...o, job: some.length ? { first: some, only } : undefined }, none: only && !some.length, said: `A tool of the library, named under Tools for this job, was not used: ${why}` };
}
/**
 * makeProgram() or makeAll() with the library's tools among o.tools. A number of theirs that got into a program all the same is no program: it is
 * planned again without them (a planner that doesn't give numbers yet: o.free).
 */
export const withLibrary = (make) => (part, options = {}, say = () => {}) => {
  const { library, ...o } = options || {};
  if (!library) return make(part, o, say);
  if (library.tools) keepLibrary(library);
  const without = (why) => {
    const q = besidesIt(o, why);
    if (q.none) return { ok: false, program: '', errors: [q.said], warnings: [], tools: [], cuts: [] };
    const made = make(part, q.o, say);
    return q.said && made.ok ? { ...made, warnings: [...(made.warnings || []), q.said] } : made;
  };
  if (!(o.free || []).length) return without('the tool table is full, so it can get no number. Delete tools there that you don\'t use');
  if (kept.key !== keyOf(library)) return without('the library did not arrive');
  const made = make(part, { ...o, tools: [...(o.tools || []), ...kept.tools] }, say), unnamed = (m) => (m.tools || []).some((n) => n >= NO_NUMBER);
  return unnamed(made) || (made.programs || []).some(unnamed) ? without('it has no number yet. The star on the Tools page gives it one') : made;
};

// ---------------------------------------------------------------- the tools somebody names for one job
/** {first: [T or id of the library], only} as it is kept with a program; null: none are named */
export function cleanJob(job) {
  const first = [...new Set(((job && Array.isArray(job.first) && job.first) || []).filter((q) => (Number.isInteger(q) && q > 0 && q < 1000) || (typeof q === 'string' && numberOf(q) > 0)))].slice(0, 40);
  return first.length ? { first, only: job.only === true } : null;
}
/** a job with the numbers that tools of the library have got since. taken: {id: T} */
export function jobNow(job, taken) {
  const j = cleanJob(job);
  return j && cleanJob({ ...j, first: j.first.map((q) => (typeof q === 'string' && taken && taken[q]) || q) });
}
/** the same for the planner: those that are in this shop. have: Set of numbers and ids. Throws when nothing but these is wanted, or anything of them, and none is here */
export function jobHere(job, have) {
  const j = cleanJob(job);
  if (!j) return null;
  const first = j.first.filter((q) => have.has(q)), gone = j.first.filter((q) => !have.has(q));
  if (!first.length) throw new Error(`${gone.map((q) => (typeof q === 'string' ? 'A tool of the library' : `T${q}`)).slice(0, 5).join(', ')}, chosen under Tools for this job, ${gone.length > 1 ? 'are' : 'is'} not in the shop any more`);
  return { first, only: j.only };
}

// ---------------------------------------------------------------- what comes with a program
/** for the service: what the program's tools are, and which it takes from the library. tools: those it was planned with, in inches; library: as above */
export function madeWith(made, tools, library = null) {
  const take = made.take || [], some = new Map(take.length && library ? library.tools.filter(([id]) => take.some((q) => q.lib === id)).map(([id, d, comment]) => [id, { diameter: d / (library.units === 'mm' ? 25.4 : 1), comment }]) : []);
  return { with: toolsOf(made.tools, [...take.filter((q) => some.has(q.lib)).map((q) => ({ ...some.get(q.lib), tool: q.tool })), ...tools]), ...(take.length ? { take: take.map(({ lib, tool }) => ({ lib, tool })) } : {}) };
}
/** what is kept of a program for its card: the list of its cuts, and what has to be loaded for it. (A tool of the library can't be picked for one cut) */
export const madeList = (made) => (made.list ? { ...made.list, ...(made.list.cuts ? { cuts: made.list.cuts.map((c) => (c.choices && c.choices.some((n) => n >= NO_NUMBER) ? { ...c, choices: c.choices.filter((n) => n < NO_NUMBER) } : c)) } : {}), ...(made.load ? { load: made.load } : {}), ...(made.places ? { places: made.places } : {}), ...keptWhole(made) } : made.list);

/**
 * What to do before the program can run, by where its tools are now. load: the planner's, in the order the tools are first used; null: nothing is known of it.
 * -> {rows: [{tool, level, place, out}], hand: [tools that find no place], in: the places as they are then}. place: which one it goes into, 0: there is no changer;
 * out: what comes out for it, 0: the place is empty. What this program uses stays in, then what is on the short list, where it can be so
 */
export function loadNow(load, t) {
  if (!Array.isArray(load) || !t) return null;
  const level = levelsIn(t), { count = 0, in: now = {} } = t.places || {}, used = [...new Set(load.map((q) => q.tool))].filter((n) => n > 0 && n < NO_NUMBER), rows = [], hand = [], then = { ...now };
  if (!count) return { rows: used.filter((n) => level(n) !== 'here').map((tool) => ({ tool, level: level(tool), place: 0, out: 0 })), hand, in: then };
  const list = new Set((t.levels || {}).here || []), mine = new Set(used), inIt = new Set(Object.values(now)), places = [...Array(count).keys()].map((i) => i + 1);
  const free = [...places.filter((p) => !now[p]), ...places.filter((p) => now[p] && !mine.has(now[p])).sort((a, b) => list.has(now[a]) - list.has(now[b]) || a - b)];
  for (const tool of used) {
    if (inIt.has(tool)) continue;
    const place = free.shift();
    if (!place) { hand.push(tool); continue; }
    rows.push({ tool, level: level(tool), place, out: now[place] || 0 });
    then[place] = tool;
  }
  return { rows, hand, in: then };
}
/** the same in words, a line for each tool. name(T): 'T5, 1/2 end mill' */
export function loadWords(plan, name) {
  const from = { reserve: ', from the reserve', rest: ', from the long list' };
  return !plan ? [] : [...plan.rows.map((r) => (r.place ? `${name(r.tool)}: into place ${r.place}${r.out ? `, where T${r.out} can come out` : ''}${from[r.level] || ''}` : `${name(r.tool)}${from[r.level] || ''}`)), ...plan.hand.map((n) => `${name(n)}: no place is left, so it goes in by hand at its change`)];
}
/** why the program takes tools that are not at hand, for its card: the planner's own words, as long as they are not at hand */
export function whyWords(load, t, name) {
  if (!Array.isArray(load) || !t) return [];
  const level = levelsIn(t);
  return load.filter((q, i) => q.tool < NO_NUMBER && level(q.tool) !== 'here' && load.findIndex((r) => r.tool === q.tool) === i).map((q) => q.why || `${name(q.tool)} is ${level(q.tool) === 'reserve' ? 'in reserve' : 'not on the short list'}`);
}
