// part_fillet.js - the fillet where a pocket's walls meet its floor, cut with a corner-radius ("bull nose") end mill that has
// that very radius: once round the wall, where a ball end mill climbs it in many passes. Only where that is exact: the
// fillet is measured all along the wall, and so is the finished path; with any doubt the answer is null and the ball stays.
// Lengths are inches in the setup's program coordinates. No page and no GPU here.
import { rings, pen, turned, openSide, quarters, lapped, follow, clearedUnder, checkPath } from '../pockets/part_pockets.js';
import { at, heading, lengthOf, distance, nearestOnLoop } from '../pockets/part_offset.js';

const HAIR = 5e-4;             // how far the cutter may be into the part as it is measured: its walls' flat pieces lie that near to it

/** visit(x, y, u, v) all along a pocket's walls, u, v: the way into the pocket; false from it ends the walk with false */
function alongWalls(p, step, visit) {
  for (const w of p.walls) {
    const n = Math.max(2, Math.ceil(lengthOf(w) / step));
    for (let k = 0; k < n; k++) {
      const [x, y] = at(w, (k + 0.5) / n), [hx, hy] = heading(w, (k + 0.5) / n);
      const s = [1, -1].find((q) => !p.blocked(x - hy * q * 1e-3, y + hx * q * 1e-3));
      if (!s || !visit(x, y, -hy * s, hx * s)) return false;
    }
  }
  return true;
}

/**
 * up: a pocket down to where the fillet begins, low: the flat floor inside of it, faces: the skin's, drop: where a ball stops
 * on the part (part_surface.js). -> {r, long: the walls' length, faces: the numbers of the fillet's own}, or null when anything else is there
 */
export function floorFillet(up, low, faces, drop) {
  const r = up.z - low.z, bad = (p) => p.open || p.through || p.shadow || p.walls.some((w) => w.clamp || w.seam);
  if (!(r > 0.01 && r < 0.26) || bad(up) || up.traced.yes || bad(low)) return null;
  const b = r / 50, own = new Set();                       // felt with a very small ball
  const good = alongWalls(up, 0.03, (x, y, u, v) => [0.1, 0.3, 0.55, 0.8, 1.15].every((q) => {
    const d = q * r, px = x + u * d, py = y + v * d, h = Math.max(0, r - d);
    if (distance(up.walls, px, py) < d - 1e-5) return true;               // nearer to another wall: it is asked from there
    const t = drop(px, py, b), z = low.z + (h ? r - Math.sqrt((r - b) ** 2 - h * h) - b : 0), steep = h / Math.sqrt(r * r - h * h);
    if (q < 0.9) own.add(t.face);
    return Math.abs(t.z - z) < 4e-4 * Math.max(1, steep);
  }));
  if (!good || [...own].some((i) => i < 0 || faces[i].lo < low.z - 5e-4 || faces[i].hi > up.z + 5e-4)) return null;
  return { r, long: up.walls.reduce((n, w) => n + lengthOf(w), 0), faces: own };
}

/**
 * Once round the walls of up on the floor of low. o: {tool: diameter, round: its corner radius, from: the metal's top, clear,
 * cleared: the radius low's floor is cleared for, drop}. -> the path, or null where it can't get everywhere or has no room to come in
 */
export function filletPath(up, low, o) {
  const R = o.tool / 2, z = low.z, r = up.z - z, flat = R - o.round, moves = [], go = pen(moves);
  // what a bigger cutter left in the corners of the floor has to be in this one's reach
  if (o.cleared > up.corner - r + 1e-3 && r + 0.3 * o.cleared > R + 0.7 * flat) return null;
  const loops = rings(up, up, R).map((l) => turned(l, o));
  // all of the wall has the cutter's middle just its radius away
  if (!loops.length || !alongWalls(up, 0.03, (x, y) => Math.min(...loops.map((l) => nearestOnLoop(l, x, y).d)) < R + 4e-4)) return null;
  const free = (x, y) => distance(up.walls, x, y) >= R - 1e-6 && !up.blocked(x, y);
  for (const loop of loops) {
    // down where the floor is cleared already, then on and off the wall along a quarter circle
    let on = null;
    const a = r + Math.max(0.02, o.cleared - R + 0.01);
    for (const { e, i } of loop.map((q, n) => ({ e: q, i: n })).sort((p, q) => lengthOf(q.e) - lengthOf(p.e)).slice(0, 12)) {
      for (const t of [0.5, 0.25, 0.75, 0.1, 0.9]) {
        const { come } = quarters(at(e, t), heading(e, t), a, openSide(o)), { way, end, h } = lapped(loop, i, t, o.tool), { leave } = quarters(end, h, a, openSide(o));
        if (!on && clearedUnder(low, o.cleared, ...at(come, 0), R) && [0, 0.25, 0.5, 0.75].every((k) => free(...at(come, k)) && free(...at(leave, 1 - k)))) on = { way, come, leave };
      }
      if (on) break;
    }
    if (!on) return null;
    if (go.pos) go.up(o.clear);
    go.over(...at(on.come, 0));
    go.up(z + 0.05);
    go.down(z);
    go.along(on.come, 'wall');
    for (const e of on.way) go.along(e, 'wall');
    go.along(on.leave, 'wall');
  }
  go.up(o.clear);

  // a last look: against the walls, and the cutter let down on the part itself, as balls all round its corner
  checkPath({ ...up, z }, moves, o.tool, o.from);
  const stands = low.traced.yes ? (x, y) => low.near(x, y, R) : (x, y) => distance(low.walls, x, y);
  follow(moves, (m) => {
    if (m.z >= o.from) return;
    if (stands(m.x, m.y) < flat - 5e-4) throw new Error('it would touch what stands on the floor');
    const w = nearestOnLoop(up.walls, m.x, m.y), to = Math.atan2(w.p[1] - m.y, w.p[0] - m.x);
    for (let i = 0; i < 24; i++) { const q = to + i * Math.PI / 12; if (o.drop(m.x + flat * Math.cos(q), m.y + flat * Math.sin(q), o.round - HAIR).z > m.z + HAIR + 2e-4) throw new Error('it would cut into the part'); }
  });
  return moves;
}
