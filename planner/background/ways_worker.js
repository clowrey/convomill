// ways_worker.js - works out beside the page the few whole ways to make the loaded part (part_ways.js), one after the other; what is known so far is told each time.
// First the program that is there is planned once more, as the others are held against it, but for one that the page has just made: made. gentle: this is the machine's own computer, so it rests as long as it works.
// Nothing here can be asked to stop: next_ways.js ends all of it.
import { makeProgram } from '../part_make.js';
import { makeNeeded } from '../sides/part_whole.js';
import { waysOf } from '../other-ways/part_ways.js';
import { withLibrary } from '../tools/tool_levels.js';

// o.whole: the loaded program is one for the whole part, held that way: then so is each of these
const make = withLibrary((part, { whole, ...o }, say) => (whole ? makeNeeded(part, { ...o, begin: o.begin || whole }, say) : makeProgram(part, o, say)));          // the maker of make_worker.js: the same one, or what is shown is not what comes out
const rest = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* no way to rest here */ } };
self.onmessage = ({ data: { id, part, o, gentle, money, made: had } }) => {
  const one = (...a) => { const began = performance.now(), made = make(...a); if (gentle) rest(Math.min(20000, performance.now() - began)); return made; };
  // (what was worked out to compare them stays here)
  const say = (rows, more) => self.postMessage({ id, rows: rows.map(({ job, program, ...r }) => r), ...more });
  try {
    const made = had || one(part, { ...o, clock: true });
    self.postMessage({ id, began: true });
    say(waysOf(part, o, made, (rows) => say(rows, {}), one, money || null), { done: true });
  } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); }
};
