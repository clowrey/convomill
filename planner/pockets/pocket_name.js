// pocket_name.js - what a pocket is called in the program and on the page where its box alone says nothing: a slot that lies at an angle by its length, its width and that angle, and
// which part of a pocket a cutter gets to that is wider than its narrowest place. No page here (test_pocket_name.mjs).

/** A straight slot with round ends that lies at an angle, by the box round it, how wide it is and how much there is of it. p: a pocket of part_pockets.js {box: {x0, x1, y0, y1}, narrow, area, cells, cellAt}, inches
 *  -> {long, wide, angle: degrees, 0 to 180}, or null */
export function slantedSlot(p) {
  const { x0, x1, y0, y1 } = p.box, W = p.narrow, [a, b] = [x1 - x0 - W, y1 - y0 - W], way = Math.hypot(a, b), at = Math.atan2(b, a) * 180 / Math.PI;
  if (!(W > 0) || !Number.isFinite(W) || p.rect || a < 0.02 || b < 0.02 || at < 2 || at > 88 || way < 0.5 * W) return null;
  if (Math.abs(p.area - (way * W + Math.PI * W * W / 4)) > 0.04 * p.area) return null;
  // which of the two ways it leans: there is metal in one pair of its box's corners, and a round end in the other
  const inside = (s) => !!p.cells[p.cellAt((x0 + x1) / 2 + a / 2, (y0 + y1) / 2 + s * b / 2)] && !!p.cells[p.cellAt((x0 + x1) / 2 - a / 2, (y0 + y1) / 2 - s * b / 2)], [up, down] = [inside(1), inside(-1)];
  return up === down ? null : { long: way + W, wide: W, angle: up ? at : 180 - at };
}
/** its name, or ''. what: SLOT, WINDOW ..., size(v): a length as the program writes it */
export function slantName(p, what, size) { const q = slantedSlot(p); return q ? `${what} ${size(q.long)} × ${size(q.wide)} AT ${+q.angle.toFixed(1)}°` : ''; }

// (short enough that the control has all of it in one line; the longer one stands in programs made before)
const [WIDE, NARROW, NARROW0] = [', ITS WIDE PLACES', ', AND NARROW PLACES', ', AND ITS NARROW PLACES'];
/** what is added to the last cut round the part where a thick cutter has made most of it (outline() in part_cam.js) */
export const ONLY = ', ONLY NARROW PLACES';
/** [what the clearing cut is called, what the one round the walls is]: a clearing cutter that is wider than the narrowest place leaves that to the other one */
export const sharedNames = (name, d, narrow) => (d > narrow + 5e-4 ? [name + WIDE, `WALLS OF ${name}${NARROW}`] : [name, `WALLS OF ${name}`]);
/** How long and wide an open pocket is said to be. Its box is as fine as the map it was found on (2.4975 for 2.5): a side that runs out of the part ends where the part does,
 *  and any other one at the straight wall that is there. p: as above, with {open: {x0, x1, y0, y1}, bounds, walls: [{x0, y0, x1, y1}], cell} -> [x, y] */
export function openSize(p) {
  const near = 2 * p.cell, side = (key) => {
    const v = p.box[key], [a, b] = key[0] === 'x' ? ['x0', 'x1'] : ['y0', 'y1'];
    if (p.open[key]) return Math.abs(p.bounds[key] - v) < near ? p.bounds[key] : v;
    const at = p.walls.filter((w) => Math.abs(w[a] - w[b]) < 1e-6 && Math.abs(w[a] - v) < near && !w.sw).sort((q, r) => Math.abs(q[a] - v) - Math.abs(r[a] - v))[0];
    return at ? at[a] : v;
  };
  return [side('x1') - side('x0'), side('y1') - side('y0')];
}
/** How long and wide the outline is said to be. A round side is measured on flat pieces, a little inside of it: box: {x0, x1, y0, y1}, and where the part itself is only that much bigger, across: [x, y], it is the part's size that is said */
export const outlineSize = (box, across) => [box.x1 - box.x0, box.y1 - box.y0].map((v, i) => (across && across[i] > v && across[i] - v < 0.01 ? across[i] : v));
/** the pocket's own name again, out of one of those */
export const ofPocket = (title) => String(title).replace(WIDE, '').replace(ONLY, '').replace(NARROW, '').replace(NARROW0, '');
