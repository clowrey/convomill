// make_away.js - makeProgram() and sideChoice() in a worker: a part with many round faces takes a while to plan, and
// the page must neither stand still nor look as if it did. Without a worker they run here.
import { makeProgram } from '../part_make.js';
import { makeWhole, makeNeeded } from '../sides/part_whole.js';
import { leftNow } from '../read-program/whole_now.js';
import { sideChoice } from '../read-files/step_design.js';
import { sidesNeeded } from '../sides/part_sides.js';
import { withLibrary, nameOnly } from '../tools/tool_levels.js';
import { cheapestOf } from '../other-ways/part_ways.js';
import { tally, begin } from '../part_tally.js';

const cheapest = (part, { cheap: { made, whole, money }, ...o }, say) => cheapestOf(part, o, made, whole ? HERE.makeNeeded : HERE.makeProgram, money, say);
const HERE = { makeCheapest: cheapest, makeProgram: withLibrary(makeProgram), makeWhole: withLibrary(makeWhole), makeNeeded: withLibrary(makeNeeded), sideChoice: (res) => sideChoice(res), sidesNeeded: (res, done, o) => sidesNeeded(res, done, o), leftNow: (o) => leftNow(o) };
export const REST_MS = 120000;      // so long without work, and the worker ends: it holds all of the planner, and the library
export const LONG_MS = 3000;
let long = null, slow = false;
/** f() is called when a program is being planned for longer than that: whoever holds much memory gives it back then. A part with very many teeth needs it */
export const whenLong = (f) => { long = f; };
let worker = null, none = false, ids = 0, resting = 0, has = '';          // has: the library of tools that the worker has got
const jobs = new Map();
function end(error) {
  if (worker) worker.terminate();
  worker = null;
  has = '';
  for (const j of [...jobs.values()]) j.no(error);
  jobs.clear();
}
function start() {
  clearTimeout(resting);
  if (worker || none) return worker;
  try {
    worker = new Worker(new URL('./make_worker.js', import.meta.url), { type: 'module' });
  } catch { none = true; return null; }
  worker.onmessage = ({ data }) => {
    const j = jobs.get(data.id);
    if (!j) return;
    j.heard = true;
    if (data.share !== undefined) { j.say(data.share, data.words, data.more, data.count && { job: data.id, ...data.count }); return; }
    jobs.delete(data.id);
    if (data.error) j.no(new Error(data.error)); else j.ok(data.done);
  };
  // it did not load at all: the work is done here instead
  worker.onerror = (e) => { if (![...jobs.values()].some((j) => j.heard)) none = true; end(none ? null : new Error((e && e.message) || 'The planning stopped')); };
  return worker;
}
/** The worker ends now, if it has nothing to do and its last job was a long one: what it kept of that is some hundred megabytes */
export function restNow() { if (worker && !jobs.size && slow) end(); }
/** what: one of HERE; say(share, words, more, count): how far it is, and what it has done so far (part_tally.js; job: another one counts from nothing); live(): false when nobody waits for it any more -> its answer, or null then */
async function away(what, args, say = () => {}, live = () => true) {
  const w = start();
  if (w) {
    const id = (ids += 1);
    let watch = 0;
    const tid = /^make/.test(what) ? (slow = false, setTimeout(() => { slow = true; if (long) long(); }, LONG_MS)) : 0;
    if (tid.unref) tid.unref();
    try {
      return await new Promise((ok, no) => {
        jobs.set(id, { ok, no, say: (...a) => { if (live()) say(...a); }, heard: false });
        // it can't be asked to stop while it works: it is ended, and the next job gets a new one
        watch = setInterval(() => { if (!live()) { jobs.delete(id); ok(null); if (!jobs.size) end(); } }, 250);
        const library = /^make/.test(what) && args[1] && args[1].library, name = library && JSON.stringify(nameOnly(library));
        if (library && has !== name) { w.postMessage({ library }); has = name; }
        w.postMessage({ id, what, args: library ? [args[0], { ...args[1], library: nameOnly(library) }] : args });
      });
    } catch (e) { if (e || !none) throw e || new Error('The planning stopped'); } finally {
      clearInterval(watch);
      clearTimeout(tid);
      clearTimeout(resting);
      resting = setTimeout(() => { if (!jobs.size) end(); }, slow ? LONG_MS : REST_MS);          // (after a long one it holds some hundred megabytes, and the check of the cut comes next)
      if (resting.unref) resting.unref();            // (in node nothing waits for it)
    }
  }
  await new Promise((r) => { setTimeout(r, 40); });
  const job = (ids += 1);
  begin();
  return HERE[what](...args, (share, words, more) => say(share, words, more, { job, ...tally }));
}
export const makeAway = (part, o, say, live) => away('makeProgram', [part, o], say, live);
/** one program for the whole part, makeWhole()'s (part_whole.js); neededAway: makeProgram()'s when one holding does all of it */
export const neededAway = (part, o, say, live) => away('makeNeeded', [part, o], say, live);
/** the way that costs least, for a shop that chooses by cost (part_ways.js): made: what neededAway() (whole) or makeAway() gave for o, money: moneyFor() of tool_money.js */
export const cheapestAway = (part, o, made, whole, money, say, live) => away('makeCheapest', [part, { ...o, cheap: { made, whole, money } }], say, live);
const FIRST = 0.3;             // of the bar: the first program, when up to four others are planned after it
/** neededAway(), and where money is known (else null) cheapestAway() after it, with one share for both */
export async function bestAway(part, o, money, say = () => {}, live) {
  const made = await neededAway(part, { ...o, show: true, clock: true }, money ? (share, ...q) => say(FIRST * share, ...q) : say, live);
  return money && made && made.ok ? cheapestAway(part, o, made, true, money, (share, ...q) => say(FIRST + (1 - FIRST) * share, ...q), live) : made;
}
export const wholeAway = (part, o, say, live) => away('makeWhole', [part, o], say, live);
/** what a program for a whole part leaves uncut as its moves are now (whole_now.js) */
export const leftAway = (o, live) => away('leftNow', [o], undefined, live);
export const sidesAway = (res, live) => away('sideChoice', [res], undefined, live);
export const needAway = (res, done, o, live) => away('sidesNeeded', [res, done, o], undefined, live);
