// part_down.js - a last look at the rapid moves of an end mill that clears what stands over curved faces: none goes through metal. No page here.
//
// The planner knows that metal as a map of heights, and a square of it counts as cut when the cutter went over its middle. Between two ways, or between
// a way and the edge of what is cleared, a rib thinner than a square can stay that the map knows nothing of, as high as the block. So the path is gone
// through once more against the most that can stand in each square (m.most, see metalMap() in part_surface.js): where the cutter would come down at
// rapid beside or on such a rib, it stops over it and goes on at feed. Lengths are inches.
import { stampCuts } from './part_check.js';
import { spend } from '../part_effort.js';

const OVER = 0.02, HAIR = 0.002;

/** the most that can stand under a cutter of radius R at x, y */
function under(m, x, y, R) {
  const { nx, ny, cell, X0, Y0, most } = m;
  let high = -Infinity;
  const a = Math.max(0, Math.ceil((y - R - Y0) / cell - 0.5)), b = Math.min(ny - 1, Math.floor((y + R - Y0) / cell - 0.5));
  for (let j = a; j <= b; j++) {
    const dy = Y0 + (j + 0.5) * cell - y, half = Math.sqrt(Math.max(0, R * R - dy * dy));
    for (let c = j * nx + Math.max(0, Math.ceil((x - half - X0) / cell - 0.5)), e = j * nx + Math.min(nx - 1, Math.floor((x + half - X0) / cell - 0.5)); c <= e; c++) if (most[c] > high) high = most[c];
  }
  spend(4 * (R / cell) ** 2 + 20);
  return high;
}

/**
 * The same path, with its rapid moves at feed where something may stand. moves: of a flat end mill with this diameter, or null; m: metalMap()'s: its `most` goes
 * down with the path
 */
export function slowDown(moves, m, diameter) {
  if (!moves || !m.most) return moves;
  const R = diameter / 2, near = R + m.cell, less = { diameter: Math.max(0.2 * m.cell, diameter - 1.5 * m.cell) }, out = [];
  let [x, y, z] = [null, null, null], done = [], start = null;
  // what is cut up to here comes off the map
  const take = () => { if (done.length) stampCuts(m.most, m, [{ kind: 'bulk', tool: less, at: [{ path: done, start }] }], Infinity); done = []; };
  for (const q of moves) {
    const to = [q.x ?? x, q.y ?? y, q.z ?? z];
    if (q.g) { if (!done.length) start = { x, y, z }; done.push(q); out.push(q); [x, y, z] = to; continue; }
    if (x !== null && z !== null && to[2] < z - 1e-9) {
      take();
      const high = under(m, to[0], to[1], near);
      if (high > to[2] + HAIR) {
        if (high + OVER < z) out.push({ ...q, z: high + OVER });
        // (straight down on more than a rib: slowly)
        out.push({ g: 1, z: to[2], f: under(m, to[0], to[1], R - 3 * m.cell) > to[2] + HAIR ? 'down' : 'cut' });
      } else out.push(q);
    } else if (x !== null && z !== null && (to[0] !== x || to[1] !== y)) {
      take();
      const n = Math.ceil(Math.hypot(to[0] - x, to[1] - y) / Math.max(m.cell, 0.3 * R));
      let free = true;
      for (let i = 0; i <= n && free; i++) free = !(under(m, x + (to[0] - x) * i / n, y + (to[1] - y) * i / n, near) > to[2] - 1e-6);
      out.push(free ? q : { ...q, g: 1, f: 'cut' });
    } else out.push(q);
    [x, y, z] = to;
  }
  take();
  return out;
}
