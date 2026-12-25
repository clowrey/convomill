// part_special.js - cutters that are quick at one thing: those with inserts (part_inserts.js), roughing end mills and corner rounding cutters
// (part_forms.js). They have to win by all of the time that a program takes, tool changes counted in. While it is planned that is only
// estimated, cut by cut: now and then one of them costs a change that saves less, or keeps a bigger cutter out of the program that goes
// round the part as well. So a program that has some is planned again without them, a kind at a time, and the quickest one is kept. No page here.
import { toolUse } from '../part_cam.js';

const KINDS = ['insert', 'rougher', 'round'];
/** which kind of these a tool is, or '' */
export const specialOf = (tool) => { const use = toolUse(tool); return KINDS.includes(use) ? use : ''; };
/** the kinds that a plan's cuts have (events: a conversational program, where light, quick cuts are such a kind too: most of its cuts can't be made so, and another cutter that is
 *  taken only for them can cost more than they save), those left out that somebody has picked by hand (over: makeProgram()'s) or named for the job */
export const specialIn = (plan, over = {}, events = false) => [...(events && plan.cuts.some((c) => !c.skip && c.light) ? ['light'] : []), ...KINDS.filter((k) => plan.cuts.some((c) => !c.skip && c.tool && specialOf(c.tool) === k && !c.tool.named && !(over[c.key] || {}).tool))];

/** make(without, say): one program, planned without these kinds: {ok, takes: minutes in all, special: the kinds it has, or had before the search for fewer tools, warnings} */
export function soonestOf(make, say = () => {}) {
  let best = make([], say), without = [];
  for (const kind of best.ok ? best.special : []) {
    const less = [...without, kind], b = make(less, (_share, words) => say(0.97, words));
    if (b.ok && b.takes < best.takes - 0.05 && b.warnings.length <= best.warnings.length) { best = b; without = less; }
  }
  return best;
}
