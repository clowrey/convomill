// jaws_block.js - the two bars of a pair of soft jaws as one block, for the 3D view (soft_jaws.js, which plans them). Apart, for the first picture waits for it (page/first_look.js).
/** both bars and the spacer as one block, as they go in: {min, max} */
export function barsBox(s) {
  const a = s.jaws === 'Y' ? 1 : 0, min = [0, 0, s.bottom], max = [0, 0, s.raw];
  [min[a], max[a]] = s.at;
  [min[1 - a], max[1 - a]] = s.along;
  return { min, max };
}
/** What the view cuts out of the block of both bars before anything else: the way between them, as one pass of a cutter that is as wide. {segments, tool} */
export function gapCut(s) {
  const a = s.jaws === 'Y' ? 1 : 0, p = [0, 0, s.bottom], q = [0, 0, s.bottom];
  p[a] = q[a] = (s.at[0] + s.at[1]) / 2;
  p[1 - a] = s.along[0] - s.gap;
  q[1 - a] = s.along[1] + s.gap;
  return { segments: [{ index: 0, type: 'feed', start: p, end: q, tool: 9999, line: 0, feed_ipm: 20 }], tool: { tool: 9999, diameter: s.gap, comment: '', profile: { shape: 'flat' } } };
}
