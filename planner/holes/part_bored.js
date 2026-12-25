// part_bored.js - all plain holes of a program with one end mill, or with two, instead of a drill for each size. On a mill whose tools are changed by hand seven
// sizes of holes are eight changes with the spot drill, and one end mill that goes round in each of them is done sooner. Which of them are worth a try is
// only reckoned here, from what the planner says of each drill's cut (its instead(): the end mills that make all of its holes as well, and minutes);
// part_fewer.js then has the whole program planned with each and takes one only when it is better. No page here.
import { fetchOf, orderOf } from '../other-ways/part_cost.js';

/** end mills that are looked at two by two, at most */
const PAIRS = 14;
/**
 * plan: a finished one; own: the keys of cuts whose tool somebody chose; change, machine: as fewerTools() has them
 * all: for "one end mill for the holes": one that makes as many sizes as can be, also where it is a little less exact, and whatever it takes
 * -> [{cuts: the drills' cuts that are bored instead, tools: the end mill for each, saves: about so many minutes}], the best first, at most `most`
 */
export function holeWays(plan, { change, machine = null, own = new Set(), most = 3, all: every = false }) {
  const cuts = plan.cuts.filter((c) => !c.skip && c.tool), price = (t) => change + fetchOf(t, machine), users = (t, but) => cuts.filter((c) => c.tool === t && !but.has(c)).length;
  const holes = cuts.filter((c) => c.kind === 'drill' && c.instead && !own.has(c.key)).map((c) => ({ c, k: plan.copies && !c.once ? plan.copies.count : 1, ...c.instead(every) })).filter((h) => h.mills && h.mills.length);
  if (!holes.length) return [];
  const none = new Set(), spot = cuts.find((c) => c.kind === 'spot'), drills = cuts.filter((c) => c.kind === 'drill'), has = (t) => cuts.some((c) => c.tool === t);
  // one tool of each size: one that is in the program, else what is at hand and quickest
  const best = new Map(), rank = (q) => [has(q.tool) ? 0 : 1, orderOf(q.tool), q.minutes, q.tool.tool], before = (a, b) => { const [p, r] = [rank(a), rank(b)], i = p.findIndex((v, n) => v !== r[n]); return i >= 0 && p[i] < r[i]; };
  for (const h of holes) for (const q of h.mills) { const was = best.get(q.tool.diameter); if (!was || before(q, was)) best.set(q.tool.diameter, q); }
  const mills = [...best.values()].map((q) => q.tool), by = (h, t) => { const q = h.mills.find((m) => m.tool === t); return q ? h.k * q.minutes : Infinity; };
  /** what comes of these end mills: every hole that one of them makes, or only those where that is sooner than its drill with its change */
  const ways = (set) => {
    const of = holes.map((h) => { const t = set.reduce((a, b) => (by(h, b) < by(h, a) ? b : a)); return { h, t, minutes: by(h, t), drill: h.k * h.drilling + (users(h.c.tool, new Set([h.c])) ? 0 : price(h.c.tool)) }; }).filter((q) => q.minutes < Infinity);
    return [of, of.filter((q) => q.minutes < q.drill)].filter((list) => list.length).map((list) => {
      const gone = new Set(list.map((q) => q.h.c)), left = drills.filter((c) => !gone.has(c)), tools = [...new Set(list.map((q) => q.t))];
      const drilled = [...new Set([...gone].map((c) => c.tool))].filter((t) => !users(t, gone)).reduce((n, t) => n + price(t), 0);
      const spots = !spot ? 0 : list.reduce((n, q) => n + 0.1 * q.h.k * q.h.c.at.length, 0) + (!left.length && !users(spot.tool, new Set([spot])) ? price(spot.tool) : 0);
      return { cuts: list.map((q) => q.h.c), tools: list.map((q) => q.t), saves: drilled + spots + list.reduce((n, q) => n + q.h.k * q.h.drilling - q.minutes, 0) - tools.reduce((n, t) => n + (users(t, none) ? 0 : price(t)), 0) };
    });
  };
  if (every) {
    const one = mills.map((t) => ways([t])[0]), wide = Math.max(...one.map((w) => w.cuts.length));
    return one.filter((w) => w.cuts.length === wide).sort((a, b) => b.saves - a.saves || a.tools[0].tool - b.tools[0].tool).slice(0, most);
  }
  const alone = mills.map((t) => ({ t, ways: ways([t]) })), most1 = (q) => Math.max(...q.ways.map((w) => w.saves), -Infinity), few = [...alone].sort((a, b) => most1(b) - most1(a) || a.t.tool - b.t.tool).slice(0, PAIRS).map((q) => q.t);
  const all = [...alone.flatMap((q) => q.ways), ...few.flatMap((a, i) => few.slice(i + 1).flatMap((b) => ways([a, b])))], seen = new Set(), said = (w) => w.cuts.map((c, i) => `${c.key}>${w.tools[i].tool}`).sort().join();
  return all.filter((w) => w.saves > -0.5).sort((a, b) => b.saves - a.saves || a.tools.length - b.tools.length || (said(a) < said(b) ? -1 : 1)).filter((w) => { const id = said(w); return !seen.has(id) && seen.add(id); }).slice(0, most);
}
