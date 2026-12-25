// part_effort.js - how much has been worked out so far. The planner may look for something better only for so long, and "so long" must be the same on
// every computer: a clock would give one part another program on a slow or busy one. So the loops where its time goes count what they do, and what
// is limited is that count. It is no measure of time, only about one: a hundred million is very roughly a second on a good desktop computer of 2026.
// Whole numbers only, so that a difference is the same however much was counted before. No page here.
let done = 0;
/** so much more was done: about one for each square, triangle or piece that a loop looked at */
export const spend = (n) => { if (n > 0) done += Math.floor(n); };
/** all of it since this was loaded: hold two of them against each other */
export const spent = () => done;
