// planned_once.js - the same holding with the same choices is planned once. A part that did not come out whole is planned again in another way (makeWhole() in part_whole.js): without anything left to
// the sides that come later, or deeper in the jaws. Most of its holdings are the same ones then, to the letter. No page here (node --test).
//
// What makeProgram() gives hangs on the part, on the choices, and on what was planned with that very part object before: what was worked out for it is there already, and so the search for fewer tools gets further.
// So a program is taken from before only where all three are the same: the same calls in the same order. (One without the search that planned it no more than once doesn't count: the search begins with that very plan.) When a call comes that was not made before, those that were left out until then are made up for first:
// nothing ever comes out in another way than if each had been planned, only sooner.
import { makeProgram } from '../part_make.js';
import { freshPart } from '../part_geom.js';
import { Sum } from '../part_shelf.js';

const MOVES = 6e5;           // so many moves are kept, of all holdings together: a big one's are megabytes
/** choices as a short text that says whether they are the same ones; null: that can't be said */
function saying(o) {
  let sure = true;
  const text = JSON.stringify(o, (key, v) => {
    if (typeof v === 'function') { if (v.of) return v.of; if (key === 'under') return 'under'; sure = false; return null; }
    if (ArrayBuffer.isView(v)) return v.byteOffset % 4 || v.byteLength % 4 ? [...v] : `${v.constructor.name} ${new Sum().map(v)}`;
    if (typeof v === 'number' && !Number.isFinite(v)) return String(v);
    return v instanceof Map || v instanceof Set ? [...v] : v;
  });
  return sure ? `${text.length} ${new Sum().words(text)}` : null;
}
/** the same without all that says nothing: what is not there, empty, or as it is anyway */
const plainly = (o, setup) => saying(Object.fromEntries(Object.entries(o).filter(([k, v]) => !(v === undefined || v === null || k === 'partial' || k === 'show' || (typeof v === 'object' && !ArrayBuffer.isView(v) && !Object.keys(v).length) || ((k === 'finished' || k === 'last') && !v) || (k === 'setup' && v === setup))).sort(([a], [b]) => (a < b ? -1 : 1))));
/** a program as it was made: whoever asked for it may take things out of it, and strike cuts and warnings off its lists */
const own = (made) => ({ ...made, errors: [...made.errors], warnings: [...made.warnings], tools: [...made.tools], cuts: made.cuts.map((c) => ({ ...c })), ...(made.heights ? { heights: { ...made.heights } } : {}) });

export class Planned {
  constructor() { this.at = new Map(); this.first = new Map(); this.alone = new Map(); this.moves = 0; this.top = null; }
  /** the same part's program from its top alone, as makeProgram(part, o) has made it, heights, clock and paths too. The first holding is that very program when nothing holds the part but what o says, and nothing was
   *  left out or could not be made: whether that is an error or a warning (`partial`) is then the only thing that could have been another one */
  start(part, o, made) {
    const none = (list) => !(list || []).length, whole = made.ok && !made.warnings.some((w) => /^Not made/.test(w)) && made.list.cuts.every((c) => !c.skip && !c.error);
    if (whole && !o.was && part.setups.length === 1 && none(part.threads) && none(part.reams) && none(part.engravings)) this.top = { setup: part.setups[0], holding: JSON.stringify(part.holding || []), key: plainly(o, part.setups[0].name), made };
  }
  fromTop(at, o, free) {
    const { top } = this;
    if (!top || at.setups.length !== 1 || JSON.stringify(at.setups[0]) !== JSON.stringify(top.setup) || JSON.stringify(at.holding) !== top.holding || top.key === null) return null;
    this.top = null;
    return plainly(Object.fromEntries(Object.entries(o).filter(([k]) => !free.includes(k))), top.setup.name) === top.key ? top.made : null;
  }
  /** what is known of a part that stands like this, with these faces to come after it */
  of(at, after) {
    const same = JSON.stringify([at.setups, at.holding]), key = JSON.stringify([at.setups, at.holding, after]);
    let e = this.at.get(key);
    if (!e) {
      // (with nothing after it, it is the one that was planned with some, when those made no difference)
      this.at.set(key, e = { part: null, at, calls: [], done: 0, saw: { after: false, ends: [] }, like: after.length ? null : this.first.get(same) || null });
      if (after.length && !this.first.has(same)) this.first.set(same, e);
    }
    return e;
  }
  /** makeProgram() of it. o: its choices, all but `fresh` and `saw`; free: those of them that say nothing to it */
  make(at, after, o, free, say) {
    const e = this.of(at, after), { after: _a, ...rest } = o, key = saying(Object.fromEntries(Object.entries(rest).filter(([k]) => !free.includes(k)))), n = e.calls.length;
    const was = e.like && !e.done && key !== null && e.like.calls.filter((c) => !c.light)[n];
    if (was && was.key === key && was.made && !this.matters(e.like)) { e.calls.push({ key, o, made: null }); return own(was.made); }
    const top = !n && !after.length && this.fromTop(at, rest, free);
    if (top) { const { leaves, ...same } = top; e.calls.push({ key, o, made: null }); return own(same); }
    e.part ||= freshPart(at);
    const call = (o, say) => makeProgram(e.part, { ...o, fresh: true, saw: e.saw }, say);
    for (; e.done < n; e.done += 1) call(e.calls[e.done].o, () => {});
    e.saw.plans = 0;
    const made = call(o, say), long = (made.paths || []).reduce((n, c) => n + c.at.reduce((m, p) => m + (p.path ? p.path.length : 1), 0), 0), keep = after.length > 0 && this.moves + long < MOVES;
    if (keep) this.moves += long;
    e.calls.push({ key, o: after.length ? null : o, made: keep ? own(made) : null, light: o.few === false && e.saw.plans === 1 });
    e.done += 1;
    return made;
  }
  /** makeProgram() of a part that nothing else is planned with, as soft jaws */
  jaws(part, o, free, say) {
    const key = saying([part, Object.fromEntries(Object.entries(o).filter(([k]) => !free.includes(k)))]), was = key !== null && this.alone.get(key);
    if (was) return own(was);
    const made = makeProgram(part, o, say);
    if (key !== null) this.alone.set(key, own(made));
    return made;
  }
  /** did it make a difference that sides come after this one? */
  matters(e) {
    if (e.saw.after) return true;
    if (e.saw.ends.some((is) => is())) e.saw.after = true;
    e.saw.ends = [];
    return e.saw.after;
  }
}
