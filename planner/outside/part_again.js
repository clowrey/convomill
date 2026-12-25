// part_again.js - when the way round a wall would touch it: another look before that cut is given up. No page here.
//
// Beside a wall that is only known by its shadow (a leaning or a free-form one) a way can come out a hair too near. It is made again that hair further
// away. And where one end mill doesn't get round without touching, another one may. What comes out has had checkPath()'s look every time.
import { checkPath } from '../pockets/part_pockets.js';

const HAIR = 0.002;                // the most that may stay on a wall because of this, in inches

/**
 * A path for a cutter of this size (tool), looked at. p: the pocket or outline, from: the metal's top, run(more): the way for a cutter bigger by that much; one that takes
 * no such number is made only once
 * -> {path, hair: how much further from the walls it had to be, 0: not at all}, or it throws as checkPath() does
 */
export function checked(p, run, tool, from) {
  for (let hair = 0; ;) {
    try { return { path: checkPath(p, run(2 * hair), tool, from), hair }; } catch (e) {
      const more = hair + e.by + 2e-4;
      if (!run.length || !(e.by > 0) || !(more <= Math.min(HAIR, 0.02 * tool))) throw e;
      hair = more;
    }
  }
}

/**
 * The last cut along a wall with v.tool, or, where that one would touch, with another: the next smaller ones first, then bigger ones, four at most.
 * v: the cut: its tool stays the one that is taken; choices: the tools there are for it, before: the cutter before it (none is bigger), run(): {path} or {error} with v.tool
 * -> {r: run()'s answer, instead: the tool that would have touched, or null}
 */
export function another(v, choices, before, run) {
  const was = v.tool, r = run();
  if (!r.error || !/touched a wall/.test(r.error)) return { r, instead: null };
  const far = (t) => (t.diameter < was.diameter ? was.diameter / t.diameter : 100 * t.diameter / was.diameter), other = (a, b) => Math.abs(a.diameter - b.diameter) > 1e-6;
  const list = choices.filter((t, i, l) => t.use === 'mill' && other(t, was) && t.diameter <= before.diameter + 1e-6 && l.findIndex((q) => !other(q, t)) === i).sort((a, b) => far(a) - far(b));
  for (const t of list.slice(0, 4)) { v.tool = t; const q = run(); if (q.path) return { r: q, instead: was }; }
  v.tool = was;
  return { r, instead: null };
}
