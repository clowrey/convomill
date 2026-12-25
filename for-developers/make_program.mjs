// make_program.mjs - MAKE PROGRAM from a command line: parts in, programs out.
//   node make_program.mjs < jobs.json > results.json
// jobs.json: [{part: what mill.py's collect() gives, options: makeProgram()'s (planner/part_make.js), sides: true for the programs of all
// its sides, makeAll()'s, each with how it is turned from the first, whole: true for one program of all of them, makeWhole()'s,
// with `kept`, what the page keeps of its holdings}, ...]
// Or {shop: options for all of them, jobs: that list}, so that thousands of tools are said once: shop.library is /api/tools/library's answer
// (planner/tools/tool_levels.js), shop.free the numbers that its tools can get. What the planner answers (load, take, places) comes out as it is.
import fs from 'node:fs';
import v8 from 'node:v8';
import { makeProgram, makeAll } from '../planner/part_make.js';
import { makeWhole } from '../planner/sides/part_whole.js';
import { keptWhole } from '../planner/sides/part_whole_text.js';
import { turnBetween } from '../planner/part_program.js';
import { withLibrary } from '../planner/tools/tool_levels.js';

// (node 24.22.3 can mix up the numbers of objects that a loop makes, when it compiles that loop a second time while it runs. When it does is a matter of time, and so one part
// was planned in more than one way. Without the first of those two it does not)
v8.setFlagsFromString('--no-maglev-osr');

// (not readFileSync(0, 'utf8'): node 24.22.3 damages its memory with that on a large pipe, and dies now and then)
const read = JSON.parse(fs.readFileSync(0).toString('utf8')), { shop = {}, jobs } = Array.isArray(read) ? { jobs: read } : read, program = withLibrary(makeProgram), whole = withLibrary(makeAll);
fs.writeFileSync(1, JSON.stringify(jobs.map(({ part, options: own, sides, whole: all1 }) => {
  const options = own || Object.keys(shop).length ? { ...shop, ...own } : own;
  try {
    if (all1) { const { cutBy, ...made } = withLibrary(makeWhole)(part, options); return { ...made, kept: keptWhole(made).whole }; }
    if (!sides) return program(part, options);
    const all = whole(part, options), first = part.setups[0], at = (p) => part.setups.find((s) => s.name === p.setup) || { name: p.setup, face: p.face, origin: 'corner' };
    return { ...all, programs: all.programs.map(({ heights, ...p }) => (p.face === first.face ? p : { ...p, turn: turnBetween({ ...part, setups: [first, at(p)] }, at(p), first) })) };
  } catch (e) { return { ok: false, program: '', errors: ['It failed: ' + e.message], warnings: [], tools: [], cuts: [] }; }
})));
