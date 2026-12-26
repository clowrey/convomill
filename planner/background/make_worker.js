// make_worker.js - planning a program beside the page, which stays alive meanwhile (make_away.js talks to it).
import { makeProgram } from '../part_make.js';
import { makeWhole, makeNeeded } from '../sides/part_whole.js';
import { leftNow } from '../read-program/whole_now.js';
import { sideChoice } from '../read-files/step_design.js';
import { sidesNeeded } from '../sides/part_sides.js';
import { withLibrary, keepLibrary } from '../tools/tool_levels.js';
import { cheapestOf } from '../other-ways/part_ways.js';
import { tally, begin } from '../part_tally.js';

const cheapest = (part, { cheap: { made, whole, money }, ...o }, say) => cheapestOf(part, o, made, whole ? WORK.makeNeeded : WORK.makeProgram, money, say);
const WORK = { makeCheapest: cheapest, makeProgram: withLibrary(makeProgram), makeWhole: withLibrary(makeWhole), makeNeeded: withLibrary(makeNeeded), sideChoice: (res) => sideChoice(res), sidesNeeded: (res, done, o) => sidesNeeded(res, done, o), leftNow: (o) => leftNow(o) };
self.onmessage = ({ data: { id, what, args, library } }) => {
  if (library) { keepLibrary(library); return; }          // (thousands of tools: they come once, not with every program)
  let last = 0, said = null;
  const say = (share, words, more) => { said = [share, words]; const now = Date.now(); if (more || now - last > 60) { last = now; self.postMessage({ id, share, words, count: { ...tally }, ...(more ? { more } : {}) }); } };
  // (where it says nothing for seconds, as within one long try, its numbers are told all the same)
  begin(() => { if (said && Date.now() - last > 150) say(...said); });
  try { self.postMessage({ id, done: WORK[what](...args, say) }); } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); } finally { begin(); }          // (nobody is told of what is worked out after it)
};
