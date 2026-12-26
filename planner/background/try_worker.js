// try_worker.js - works out beside the page what other tools would do to the job (part_try.js), one after the other; each is told as soon as it is
// known. The part comes once, after that only what is asked of it. text: the G-code that is there, to say how it differs from one made now. gentle: this is the machine's own computer, so it rests as long as it works.
// Nothing here can be asked to stop: next_choices.js ends all of it.
import * as tries from '../other-ways/part_try.js';
import { makeProgram } from '../part_make.js';
import { makeNeeded } from '../sides/part_whole.js';
import { withLibrary } from '../tools/tool_levels.js';

const make = withLibrary((part, o, say) => (o.whole ? makeNeeded(part, { ...o, partial: true, begin: o.begin || o.whole }, say) : makeProgram(part, o, say)));          // the maker of make_worker.js: the same one, or what is said is not what comes out
let part = null;
self.onmessage = async ({ data: { id, part: other, o, key, tools, text, gentle } }) => {
  if (other) part = other;
  let began = 0;
  const say = (what) => { self.postMessage({ id, ...what }); return new Promise((go) => { setTimeout(go, gentle ? performance.now() - began : 0); }); };
  try {
    began = performance.now();
    if (!o.now && tries.jobOf) { o.now = tries.jobOf(part, o, make); if (text && tries.madeAgain) o.now.again = tries.madeAgain(o.now, text, o); await say({ now: o.now }); }
    for (const tool of !o.now || o.now.ok ? tools : []) {
      began = performance.now();
      let one;
      try { [one] = tries.tryTools(part, o, key, [tool], make); } catch (e) { console.warn(`T${tool}:`, e); one = { tool, failed: true }; }
      await say({ one });
    }
    self.postMessage({ id, done: true });
  } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); }
};
