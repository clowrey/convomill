// next_plan.js - what somebody has said in words about how the part is cut ("hold it in clamps", "use the 1/4 for the pockets"), on its way into the program. The service has
// read it and held it against the list of cuts (plan_change.py); here it is chosen in the page's own list, as if it had been pressed there, and the program is made again.
import { CLAMP, withoutClamps } from '../../planner/holding/part_clamps.js';
import { askedCopies } from '../../planner/several-parts/part_copies.js';

/** What next_cuts.js's put() takes for it. plan: the service's {over, holes, cam, free, finish, broken, job, clamps, hold, count, words};
 *  mm: the part's units, size: [x, y] of one of it in inches. how in it: what next_sizes.js takes besides, for the block and how it is held */
export function changesOf(plan, mm, size) {
  const how = {}, put = { how, over: plan.over || {}, holes: plan.holes || [], cam: plan.cam || {}, free: plan.free || [], words: plan.words || '' };
  for (const k of ['finish', 'broken', 'job']) if (plan[k] !== undefined) put[k] = plan[k];
  if (plan.clamps === true) {
    how.clamps = { size: CLAMP[mm ? 'mm' : 'inch'].map((v) => v / (mm ? 25.4 : 1)), at: null };
    put.script = (s) => withoutClamps(String(s)).replace(/^vise\([^\n]*\n/gm, '');
  } else if (plan.clamps === false) put.script = withoutClamps;
  if (plan.hold) how.hold = plan.hold;
  if (plan.count) { const [n, way] = plan.count, q = askedCopies({ count: String(n), way, nx: '', ny: '' }, 1, () => null, size); how.copies = q.copies; how.plate = null; }
  return put;
}

/**
 * ctx: {post, say(text), part, cuts(), sizes(), program(), idle(), front(): the list of cuts comes to the front}
 * take(plan): it is this page's now, and is made. '' or why not, which is said as well
 */
export function createPlan(ctx) {
  let last = '', tid = 0, told = '';
  const stem = (t) => String(t || '').replace(/\.[^.]*$/, '').toLowerCase();
  async function take(plan) {
    clearTimeout(tid);
    if (!plan || plan.id === last) return '';
    // (while something is cut or made it waits. The service gives it up after a quarter of an hour)
    if (!ctx.idle() || ctx.sizes().busy) {
      if (told !== plan.id && !ctx.idle()) { told = plan.id; ctx.say('It is changed when the program has ended'); }
      tid = setTimeout(() => take(plan).catch((e) => ctx.say(e.message)), 1500);
      if (tid.unref) tid.unref();
      return '';
    }
    last = plan.id;
    if (!(await ctx.post('/api/ai', { action: 'plan_take', id: plan.id })).ok) return '';
    const no = (why) => { ctx.say(why); return why; }, p = ctx.program(), { part } = ctx;
    if (!p || stem(p.file || p.title) !== stem(plan.name)) return no('Another program is open now: that change was for ' + plan.name);
    await part.known().catch(() => {});
    if (plan.count && !(await part.ensure())) return no('The part can\'t be made as it is');
    const b = part.own && part.own.bounds, put = changesOf(plan, (part.made || {}).units === 'mm' || /^units\(["']mm/m.test(part.script), b ? [b.max[0] - b.min[0], b.max[1] - b.min[1]] : [1, 1]);
    ctx.front();
    await ctx.cuts().load();
    ctx.cuts().put(put);
    await ctx.sizes().make();
    return '';
  }
  return { take };
}
