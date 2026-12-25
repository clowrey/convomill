// part_doomed.js - which tries of the search for a better program (part_fewer.js) need no planning, as it is known already that they can't win. Two thirds of
// all tries used to be like that: a bigger cutter along a wall whose corners need the small one, the same swap once more after something else had got
// better, or a cutter so much smaller that no saved change makes up for it. To plan one of them takes as long as to plan a good one.
//
// It knows what the plan says of its own cuts (a cut's shape, ends: part_cam.js), remembers what the tries of this very search have come to, and reckons
// carefully with both: what is in doubt is planned. Nothing here knows of a clock, so the same part gives the same program. No page here (test_part_doomed.mjs).
import { fetchOf } from './part_cost.js';
import { MACHINE } from '../speeds-and-feeds/machine_time.js';
import { minutesOf } from '../pockets/part_adaptive.js';
import { SHARES } from '../part_cam.js';

const HAIR = 1e-6, NEAR = 0.3;          // NEAR: minutes that such a reckoning may be off
/** a pocket by its place, whichever of its cuts it is, and the way round the part as well */
export const placeOf = (key) => String(key).replace(/^(\d+\|)?(?:pocket|walls) /, '$1').replace(/^(\d+\|)?(?:edge|trim)\b/, '$1outline').replace(/ (?:rest \d|wide)$/, '');
const isRest = (key) => / rest \d$/.test(key);
/** the cutters between the first and the last that somebody, or the search, has set for the same place: with a small one for its corners a big one along its walls is something else */
const cornersOf = (key, over) => Object.keys(over).filter((k) => isRest(k) && over[k].tool && placeOf(k) === placeOf(key)).sort().map((k) => `${k}=${over[k].tool}`).join();
const toolsOf = (cuts) => new Set(cuts.filter((c) => !c.skip && c.tool).map((c) => c.tool));

/** a ball as wide as one that goes over the curved faces before it: there may be nothing left for it, and then nothing stays */
const covered = (cut, to, cuts) => cut.kind === 'surface' && cuts.some((c) => c !== cut && !c.skip && c.kind === 'surface' && c.tool && c.tool.diameter > to.diameter - HAIR);
/** ... and one that a smaller one comes after, which makes the corners */
const followed = ({ curves = [], ends = [] }) => ends.length < curves.length;
/** Does this cutter, as the last one there, leave a rounder corner than the one that is planned, or does a ball get to less? cut: as the plan has it, to: the other tool, over: the choices of the try, exact: held to that cut by cut, others: all cuts of the plan */
export function leavesMore(cut, to, over = {}, exact = true, others = []) {
  const was = cut.tool, { shape, ends } = cut;
  if (!(to.diameter > was.diameter + HAIR)) return false;
  if (shape && !shape.soft && to.use === 'mill' && was.use === 'mill') {
    // (in a slot just as wide as the one before it the small one after that makes the corners)
    if (cornersOf(cut.key, over)) return false;
    if (shape.corner === 0) return exact && to.diameter - was.diameter > 0.0012;
    return to.diameter / 2 > shape.corner + 1e-3 + HAIR && was.diameter / 2 <= shape.corner + 1e-3;
  }
  if (exact && ends && ends.length && was.use === 'ball' && to.use === 'ball') {
    if (covered(cut, to, others)) return false;
    const known = (d) => ends.every((r) => r.left && r.left.has(d)), share = (d) => ends.reduce((n, r) => n + r.area * r.left.get(d), 0) / ends.reduce((n, r) => n + r.area, 0);
    if (!known(was.diameter) || !known(to.diameter)) return false;
    const [a, b] = [share(was.diameter), share(to.diameter)];
    return b > 0.01 && Math.max(1, Math.round(100 * b)) > (a > 0.01 ? Math.max(1, Math.round(100 * a)) : 0);
  }
  return false;
}

/**
 * change, machine: as fewerTools() has them; round(plan): the widest cutter that leaves its own radius in an inside corner
 * -> {movesOf(best, next): what is another tool in these choices than in the plan there is: [{key, cut, was, to}], or null when something else changes too,
 *     cant(best, next, exact): is it known that this is no better: {bad: true}: less exact, {more: minutes that it takes longer, about: only as it is reckoned}, or null,
 *     learn(best, next, r): what came of a try: {bad: it was less exact, exact: held to that cut by cut, keys: the cuts whose own notes say it, alone: nothing else was wrong with it, minutes: what all its cutting takes}}
 */
export function doomed({ change, machine = null, round = null }) {
  const least = new Map(), sets = new Map(), had = new Map(), price = (tools) => [...tools].reduce((n, t) => n + change + fetchOf(t, machine), 0);
  const movesOf = (best, next) => {
    const out = [];
    for (const [key, v] of Object.entries(next)) {
      const o = best.over[key] || {};
      if (o.tool === v.tool && o.mill === v.mill && o.skip === v.skip) continue;
      const cut = best.plan.cuts.find((c) => c.key === key && !c.skip);
      if (!cut || !cut.tool || v.mill || v.skip) return null;
      const to = v.tool === cut.tool.tool ? cut.tool : (cut.choices || []).find((t) => t.tool === v.tool);
      if (!to) return null;
      if (to !== cut.tool) out.push({ key, cut, was: cut.tool, to });
    }
    return out.sort((a, b) => (a.key < b.key ? -1 : 1));
  };
  const idOf = (moves, next) => moves.map((m) => `${m.key}:${m.was.tool}>${m.to.tool}[${cornersOf(m.key, next)}]`).join(';');
  const wideId = (key, next, exact) => `${exact ? 'exact ' : ''}${key}[${cornersOf(key, next)}]`;
  const setId = (moves, next, exact) => moves.map((m) => wideId(m.key, next, exact)).join(';');
  /** what the tools of the plan with these moves cost more than those it has */
  const dearer = (best, moves) => { const to = new Map(moves.map((m) => [m.key, m.to])); return price(toolsOf(best.plan.cuts.map((c) => (to.has(c.key) ? { ...c, tool: to.get(c.key) } : c)))) - price(toolsOf(best.plan.cuts)); };
  /** At least so many minutes more: what a much smaller cutter takes for the same work, less all that comes after it in the same place. (Less than it ever was in some hundred parts) */
  function longer(best, moves) {
    const { minutes } = best.time;
    if (!best.time.takes || !(minutes > 0)) return -Infinity;
    const mine = new Set(moves.map((m) => m.key)), places = new Set(moves.map((m) => placeOf(m.key))), curves = moves.some((m) => m.cut.kind === 'surface' || m.cut.kind === 'bulk');
    // (from about there on a wider one is no quicker: it turns slower)
    const wide = (t) => Math.min(t.diameter, 0.5);
    let more = 0;
    for (const m of moves) {
      if (m.was.use !== m.to.use || !['mill', 'ball'].includes(m.was.use)) return -Infinity;
      // (one a little smaller can be the quicker one, and of a bigger one it isn't known: as if they took no time at all)
      if (wide(m.to) > 0.62 * wide(m.was)) { more -= best.time.takes(m.cut); continue; }
      more += best.time.takes(m.cut) * (0.9 * (wide(m.was) / wide(m.to)) ** (/^(\d+\|)?pocket |rest \d$/.test(m.key) ? 0.6 : 1.2) - 1);
    }
    for (const c of best.plan.cuts) if (!c.skip && c.tool && !mine.has(c.key) && (places.has(placeOf(c.key)) || (curves && c.kind === 'surface'))) more -= best.time.takes(c);
    return more;
  }
  const PATHS = new Set(['pocket', 'rest', 'walls', 'outline', 'trim', 'edge']), known = new WeakMap();
  /** about the minutes of a cut that goes along a path */
  const minutesOn = (c) => { if (!known.has(c)) known.set(c, c.at.reduce((n, p) => n + (p.path ? minutesOf(p.path, c.feed, c.light ? c.light.shares : SHARES, machine || MACHINE) : 0), 0)); return known.get(c); };
  return {
    movesOf,
    /** A try whose pockets and outline are planned, and nothing else yet: is it known by those that it is no better? cuts: those it has so far; round(cuts): the biggest cutter that stays rounder than drawn in a corner
     *  (The curved faces come after them and are most of the work: as long as none of their own cutters is another one they take about as long as before) */
    lost(best, next, cuts, round) {
      const mine = cuts.filter((c) => !c.skip && c.tool), was = best.plan.cuts.filter((c) => !c.skip && c.tool), moves = movesOf(best, next);
      if (round(mine) > round(was) + HAIR) return { bad: true };
      if (!moves || !best.time.takes || mine.some((c) => c.error)) return null;
      const to = new Map(moves.map((m) => [m.key, m.to])), on = (c) => PATHS.has(c.kind), others = was.filter((c) => !on(c)), curved = others.filter((c) => c.kind === 'surface' || c.kind === 'bulk'), changed = curved.some((c) => to.has(c.key));
      const sum = (list, f) => list.reduce((n, c) => n + f(c), 0), tools = new Set(mine.filter(on).map((c) => c.tool)), then = (c) => to.get(c.key) || (['face', 'bulk'].includes(c.kind) && (c.choices || []).find((t) => t !== c.tool && tools.has(t))) || c.tool;          // (the stock over it may come off with one that is there now)
      for (const t of others.map(then)) tools.add(t);
      const more = sum(mine.filter(on), minutesOn) - sum(was.filter(on), minutesOn) + price(tools) - price(toolsOf(was)) - (changed ? 1 : 0.1) * sum(curved, best.time.takes);
      return more > NEAR ? { more, about: true } : null;
    },
    cant(best, next, exact) {
      const moves = movesOf(best, next);
      if (!moves || !moves.length) return null;
      if (moves.some((m) => leavesMore(m.cut, m.to, next, exact, best.plan.cuts))) return { bad: true };
      // (sharp corners that keep a wider radius than any in the program does)
      if (round && !exact && moves.some((m) => m.cut.shape && !m.cut.shape.soft && m.cut.shape.corner === 0 && m.was.use === 'mill' && m.to.use === 'mill' && !cornersOf(m.key, next) && m.to.diameter > round(best.plan) + HAIR)) return { bad: true };
      // the same cuts with wider ones, all of them, were worse already
      if ([exact, false].some((e) => { const was = sets.get(setId(moves, next, e)); return was && was.some((d) => moves.every((m, i) => m.to.diameter > d[i] - HAIR)); })) return { bad: true };
      // a cutter as wide as this one, or not even that, left more there: so does this one
      if (moves.some((m) => m.to.diameter > m.was.diameter + HAIR && !(m.cut.kind === 'surface' && (covered(m.cut, m.to, best.plan.cuts) || followed(m.cut))) && [exact, false].some((e) => m.to.diameter > (least.get(wideId(m.key, next, e)) ?? Infinity) - HAIR))) return { bad: true };
      const was = had.get(idOf(moves, next));
      if (was && was.bad && (exact || !was.exact)) return { bad: true };
      // the same swap as before, and only what the tools cost can be something else by now
      const same = was && !was.bad, more = (same ? was.more : longer(best, moves)) + dearer(best, moves);
      return more > NEAR ? { more, about: !same } : null;
    },
    learn(best, next, { bad, exact, keys = [], minutes = null, alone = true }) {
      const moves = movesOf(best, next);
      if (!moves || !moves.length) return;
      if (!bad) { if (minutes !== null) had.set(idOf(moves, next), { more: minutes - best.time.minutes }); return; }
      had.set(idOf(moves, next), { bad: true, exact });
      if (alone && moves.length > 1 && moves.every((m) => m.to.diameter > m.was.diameter + HAIR && m.cut.kind !== 'surface')) { const id = setId(moves, next, exact); sets.set(id, [...(sets.get(id) || []), moves.map((m) => m.to.diameter)]); }
      // which of them it was: the only one, or those whose own notes say it
      for (const m of moves) if (m.to.diameter > m.was.diameter + HAIR && ((moves.length === 1 && alone) || keys.includes(m.key))) { const id = wideId(m.key, next, exact); least.set(id, Math.min(least.get(id) ?? Infinity, m.to.diameter)); }
    },
  };
}
