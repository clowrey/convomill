// part_tally.js - what the planning has done so far, in numbers, for whoever waits for it: they stand in the box over the page while a program is being made (page/next_doing.js).
// Counted where it is really done, also for what is tried and not taken. Nothing in the planner asks for these numbers, so no program hangs on them. No page and no clock here.
const none = () => {};
let beat = none;
/** moves: the moves of all paths that were worked out; cuts, plans: the cuts in all finished plans, each for one side of a part; side, sides: which side of the part is planned, of how many (0: only one) */
export const tally = { moves: 0, cuts: 0, plans: 0, side: 0, sides: 0 };
/** another job begins. f() is called every now and then while paths are worked out, so that somebody can look at the numbers */
export function begin(f = none) { Object.assign(tally, { moves: 0, cuts: 0, plans: 0, side: 0, sides: 0 }); beat = f; }
/** one more move of a path */
export function moved() { tally.moves += 1; if (tally.moves % 256 === 0) beat(); }
/** a path that is there as a whole */
export function wayDone(moves) { tally.moves += moves.length; beat(); return moves; }
/** one side of a part is planned to its end */
export function planDone(plan) { tally.plans += 1; for (const c of plan.cuts) if (c.tool && !c.skip && !c.error) tally.cuts += 1; beat(); }
export function onSide(side, sides) { tally.side = side; tally.sides = sides; }
