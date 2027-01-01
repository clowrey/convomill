// part_pockets.js - the pockets of a finished part, seen from above: flat floors with walls round them,
// with islands, open sides and other pockets inside them, and windows right through. And the paths that
// clear them. Lengths are inches in the setup's program coordinates. No page and no GPU here.
import { skinOf, heightsAt } from '../holes/part_holes.js';
import { distances } from '../surfaces/part_surface.js';
import { at, lengthOf, heading, part, isArc, withBox, distance, offsetLoops, nearestOn, nearestOnLoop, startAt, flipLoop, circle, joinUp, traceLoops, DRAWN, boxTree, nearIndex, inBoxes, flip, least as leastOf, most as mostOf, within, justOver } from './part_offset.js';
import { spend } from '../part_effort.js';
import { moved } from '../part_tally.js';
import { exact } from '../part_shelf.js';
import { hypot, hypot3 } from '../length.js';

const TAU = 2 * Math.PI;
const NEAR = 2e-4;
const BREAK = 0.02;                // a window is cut this far out of the bottom

// ---------------------------------------------------------------- finding them
/** runs of a set of [from, to] joined where they touch */
function joined(runs, gap) {
  const out = [];
  for (const [a, b] of runs.map(([p, q]) => (p < q ? [p, q] : [q, p])).sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** the part cut at height z: its outline as exact lines and arcs, in any order */
function section(skin, z, upright, cones, isUp) {
  const out = [];
  for (const f of skin.faces) {
    const first = out.length;
    if (!(f.lo < z && f.hi > z)) continue;
    const segs = [];
    let under = true;                        // is it an underside, all of it
    for (let t = f.t0 * 9; t < (f.t0 + f.t) * 9; t += 9) {
      const p = [];
      for (let i = 0; i < 3; i++) {
        const a = t + i * 3, b = t + ((i + 1) % 3) * 3;
        const [za, zb] = [skin.tri[a + 2], skin.tri[b + 2]];
        if ((za < z) === (zb < z)) continue;
        const s = (z - za) / (zb - za);
        p.push([skin.tri[a] + s * (skin.tri[b] - skin.tri[a]), skin.tri[a + 1] + s * (skin.tri[b + 1] - skin.tri[a + 1])]);
      }
      if (p.length === 2) { segs.push(p); if ((skin.tri[t + 3] - skin.tri[t]) * (skin.tri[t + 7] - skin.tri[t + 1]) - (skin.tri[t + 6] - skin.tri[t]) * (skin.tri[t + 4] - skin.tri[t + 1]) >= 0) under = false; }
    }
    if (!segs.length) continue;
    let round = upright.get(f.index) || cones.get(f.index), flat = f.type === 'PLANE';
    if (!round && !flat) {
      // other faces are often cut in a line or a circle too: a fillet along an edge, a dome
      const pts = segs.flat(), a = pts[0], b = pts.reduce((m, p) => (hypot(p[0] - a[0], p[1] - a[1]) > hypot(m[0] - a[0], m[1] - a[1]) ? p : m)), l = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      flat = pts.every((p) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l < 5e-5);
      const c = !flat && segs.length > 2 && circle(pts);
      if (c && c[2] < 50 && pts.every((p) => Math.abs(hypot(p[0] - c[0], p[1] - c[1]) - c[2]) < 2e-4)) round = { x: c[0], y: c[1], r: c[2] };
    }
    if (round) {
      const { x, y } = round, r = round.at ? round.at(z) : round.r;
      const runs = segs.map(([p, q]) => {
        const a = Math.atan2(p[1] - y, p[0] - x);
        let w = Math.atan2(q[1] - y, q[0] - x) - a;
        w = w > Math.PI ? w - TAU : w < -Math.PI ? w + TAU : w;
        return w < 0 ? [a + w, a] : [a, a + w];
      }).map(([a, b]) => { const n = Math.floor(a / TAU) * TAU; return [a - n, b - n]; });
      const arcs = joined(runs, 1e-6);
      const [first, last] = [arcs[0], arcs[arcs.length - 1]];
      if (arcs.length > 1 && last[1] >= first[0] + TAU - 1e-6) { last[1] = Math.max(last[1], first[1] + TAU); arcs.shift(); }
      for (const [a, b] of arcs) out.push({ cx: x, cy: y, r, a0: a, sw: Math.min(TAU, b - a) });
    } else if (flat) {
      // one straight cut, perhaps in several runs
      const far = segs.flat().reduce((m, p) => { const d = hypot(p[0] - segs[0][0][0], p[1] - segs[0][0][1]); return d > m.d ? { d, p } : m; }, { d: 0, p: segs[0][1] }).p;
      const o = segs[0][0];
      const l = hypot(far[0] - o[0], far[1] - o[1]) || 1;
      const u = [(far[0] - o[0]) / l, (far[1] - o[1]) / l];
      const s = (p) => (p[0] - o[0]) * u[0] + (p[1] - o[1]) * u[1];
      for (const [a, b] of joined(segs.map(([p, q]) => [s(p), s(q)]), 1e-6)) if (b - a > 1e-6) out.push({ x0: o[0] + u[0] * a, y0: o[1] + u[1] * a, x1: o[0] + u[0] * b, y1: o[1] + u[1] * b });
    } else {
      for (const [p, q] of segs) if (hypot(p[0] - q[0], p[1] - q[1]) > 1e-7) out.push({ x0: p[0], y0: p[1], x1: q[0], y1: q[1] });
    }
    // what is no upright wall is only there at this height
    if (isUp && !isUp.get(f.index)) for (let i = first; i < out.length; i++) { out[i].slant = true; if (under) out[i].under = true; }
  }
  return out;
}

const keyOf = (e) => {
  const n = (v) => Math.round(v * 2e4);
  if (isArc(e)) return ['a', n(e.cx), n(e.cy), n(e.r), n(((e.a0 % TAU) + TAU) % TAU), n(e.sw)].join();
  const [a, b] = [[n(e.x0), n(e.y0)].join(), [n(e.x1), n(e.y1)].join()].sort();
  return ['l', a, b].join();
};

/**
 * The pockets a setup can clear from above, highest floor first:
 *   {id, z, through, open: {x0, x1, y0, y1} (which sides of the part it runs out of), walls, blocked(x, y),
 *    box, area, corner (the tightest inside corner's radius, 0: sharp, Infinity: none), parent (the pocket
 *    whose floor it starts from), rect: {x, y, w, h, r} for a plain upright rectangle, rounds: a round one}
 * clamps: [{x0, y0, x1, y1}] stay clear of these. round: also what is open right through and at a side, which else is the outline's
 * ends: where cuts end over the part's floor, as another side makes the room under that (endsOf() in part_ends.js), or null
 */
export function findPockets(res, setup, clamps = [], windows = true, round = false, ends = null) {
  const { faces, tri, X0, Y0, X1, Y1, bottom, topZ, nx, ny, cx, cy, cellAt, over, height: floorZ, wallsOver, standsOver, isUp, busy } = viewOf(res, setup), height = ends ? ends.height : floorZ;

  // floors: flat faces with nothing over them, below the top
  const floors = [];
  for (const f of faces) {
    if (f.type !== 'PLANE' || f.hi - f.lo > 1e-5 || f.lo > topZ - NEAR || f.lo < bottom + NEAR) continue;
    const seeds = [];
    for (let t = f.t0 * 9; t < (f.t0 + f.t) * 9; t += 9) {
      over(t, (c) => { if (height[c] <= f.lo + NEAR) seeds.push(c); });
      const c = cellAt((tri[t] + tri[t + 3] + tri[t + 6]) / 3, (tri[t + 1] + tri[t + 4] + tri[t + 7]) / 3);
      if (height[c] <= f.lo + NEAR) seeds.push(c);
    }
    if (!seeds.length) continue;
    // seen past the rim of what is over it, an underside is no floor: there is nothing of the part below it
    const some = [0, 0.25, 0.5, 0.75, 1].map((t) => seeds[Math.round(t * (seeds.length - 1))]);
    if (!some.some((c) => heightsAt(tri, X0 + (c % nx + 0.5) * cx, Y0 + (Math.floor(c / nx) + 0.5) * cy).some((h) => h < f.lo - NEAR))) continue;
    const same = floors.find((q) => Math.abs(q.z - f.lo) < NEAR);
    if (same) same.seeds.push(...seeds); else floors.push({ z: f.lo, seeds, through: false });
  }
  // where a fillet or a slant begins under an upright wall, the wall is cut down to there first
  const upright = faces.filter((f) => isUp.get(f.index));
  for (const f of faces) {
    if (isUp.get(f.index) || f.hi - f.lo < NEAR || f.hi > topZ - NEAR || f.hi < bottom + NEAR || floors.some((q) => Math.abs(q.z - f.hi) < NEAR)) continue;
    const rim = f.pts.filter((p) => p[2] > f.hi - NEAR);
    if (rim.length < 2 || !upright.some((u) => Math.abs(u.lo - f.hi) < NEAR && u.pts.filter((p) => p[2] < u.lo + NEAR && rim.some((q) => hypot(p[0] - q[0], p[1] - q[1]) < NEAR)).length > 1)) continue;
    const seeds = [];
    for (let t = f.t0 * 9; t < (f.t0 + f.t) * 9; t += 9) over(t, (c, z) => { if (height[c] <= z + NEAR && z <= f.hi) seeds.push(c); });
    if (seeds.length) floors.push({ z: f.hi, seeds, through: false, soft: true });
  }
  if (windows) {
    const seeds = [];
    for (let c = 0; c < height.length; c++) if (height[c] === -Infinity) seeds.push(c);
    if (seeds.length) floors.push({ z: bottom, seeds, through: true });
  }
  for (const f of ends ? ends.floors : []) { const same = floors.find((q) => Math.abs(q.z - f.z) < NEAR && !q.through && !q.soft); if (same) same.seeds.push(...f.seeds); else floors.push({ ...f, through: false, ended: true }); }
  floors.sort((a, b) => b.z - a.z);

  const out = [];
  for (const floor of floors) {
    const { z } = floor;
    const stands = standsOver(z), rough = busy(z), walls = rough ? [] : plainWalls(floor.ended ? whole(wallsOver(z).filter((w) => !w.under && beside(w, stands))) : wallsOver(z), stands, Math.max(cx, cy) / 4);
    const free = (c) => height[c] <= z + NEAR, over1 = nearShadow(res, viewOf(res, setup), z, (x, y) => x > X0 && x < X1 && y > Y0 && y < Y1 && stands(x, y));

    const label = new Uint8Array(nx * ny);
    for (const s of floor.seeds) {
      if (label[s] || !free(s)) continue;
      const cells = [s];
      label[s] = 1;
      const open = { x0: false, x1: false, y0: false, y1: false };
      let [i0, i1, j0, j1] = [nx, 0, ny, 0];
      for (let n = 0; n < cells.length; n++) {
        const c = cells[n], i = c % nx, j = (c - i) / nx;
        if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j;
        if (!i) open.x0 = true; if (i === nx - 1) open.x1 = true; if (!j) open.y0 = true; if (j === ny - 1) open.y1 = true;
        for (const [q, ok] of [[c - 1, i > 0], [c + 1, i < nx - 1], [c - nx, j > 0], [c + nx, j < ny - 1]]) if (ok && !label[q] && free(q)) { label[q] = 1; cells.push(q); }
      }
      const isOpen = open.x0 || open.x1 || open.y0 || open.y1;
      if ((floor.through || (floor.ended && cells.every((c) => floorZ[c] === -Infinity))) && isOpen && !round) continue;             // the air round the part, also where a cut there would end higher up: the way round it is the outline's
      const mine = new Uint8Array(nx * ny);
      for (const c of cells) mine[c] = 1;
      const nearby = (x, y) => {
        const i = Math.floor((x - X0) / cx), j = Math.floor((y - Y0) / cy);
        for (let b = Math.max(0, j - 2); b <= Math.min(ny - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(nx - 1, i + 2); a++) if (mine[b * nx + a]) return true;
        return false;
      };
      // an open one can be left over the part's edge, so all of the part counts there
      const inBox = (x, y) => x > X0 && x < X1 && y > Y0 && y < Y1, g = { X0, Y0, nx, ny, cx, cy };
      // the edge of its cells, found exactly place by place: closed curves of a few lines and arcs
      const traced = () => (isOpen ? traceLoops(g, (i, j) => !free(j * nx + i), (x, y) => inBox(x, y) && stands(x, y)) : traceLoops(g, (i, j) => mine[j * nx + i], (x, y) => inBox(x, y) && !stands(x, y)))
        .flat().map((e) => withBox(isArc(e) && e.sw < 0 ? flip(e) : e));
      let own = rough ? traced() : joinUp((isOpen ? walls : walls.filter((w) => { const n = Math.min(400, Math.ceil(lengthOf(w) / cx) + 1); for (let i = 0; i <= n; i++) if (nearby(...at(w, i / n))) return true; return false; })));
      // (a ring with teeth inside has many hundreds, and most are true arcs: those are taken as they are. Found place by place it gets sharp corners that it has not)
      // (what is widest somewhere between two heights, as a ball on its stalk, has no outline there: where the cells end with no wall near, the edge is found place by place)
      const bulges = () => {
        const far = 3 * Math.max(cx, cy);
        let [n, no] = [0, 0];
        for (const c of cells) {
          const i = c % nx, j = (c - i) / nx;
          if (![[c - 1, i > 0], [c + 1, i < nx - 1], [c - nx, j > 0], [c + nx, j < ny - 1]].some(([q, ok]) => ok && !free(q)) || (n += 1) % 4) continue;
          if (distance(own, X0 + (i + 0.5) * cx, Y0 + (j + 0.5) * cy, far + 1e-3) > far) no += 1;
        }
        return no > Math.max(3, 0.02 * n / 4);
      };
      const plain = !rough && (own.length <= 400 || (!isOpen && own.length <= 2000 && own.filter(isArc).length > 0.5 * own.length)) && !bulges();
      if (!plain && !rough) own = traced();
      // (a thread of single places with no wall anywhere beside them is no window: two faces of the skin don't quite meet there, as along a long rounded edge)
      if (floor.through && !isOpen && !own.length && cells.length <= 2 * (i1 - i0 + j1 - j0 + 1)) continue;
      // clamps are walls too, with room round them. Those far from a closed one are none of its business; the way in an open one may go round the part
      const close = isOpen ? clamps : clamps.filter((q) => q.x1 > X0 + i0 * cx - 0.2 && q.x0 < X0 + (i1 + 1) * cx + 0.2 && q.y1 > Y0 + j0 * cy - 0.2 && q.y0 < Y0 + (j1 + 1) * cy + 0.2);
      for (const q of close) {
        const [a, b, c, d] = [q.x0 - 0.1, q.y0 - 0.1, q.x1 + 0.1, q.y1 + 0.1];
        own.push(...[[a, b, c, b], [c, b, c, d], [c, d, a, d], [a, d, a, b]].map(([x0, y0, x1, y1]) => withBox({ x0, y0, x1, y1, clamp: true })));
      }
      const blocked = (x, y) => {
        for (const q of close) if (x > q.x0 - 0.1 && x < q.x1 + 0.1 && y > q.y0 - 0.1 && y < q.y1 + 0.1) return true;
        if (x < X0 || x > X1 || y < Y0 || y > Y1) return !isOpen;
        // another pocket may lie across a wall: a closed one ends at its own cells
        if (distance(own, x, y, 3 * Math.max(cx, cy)) > 2 * Math.max(cx, cy)) return isOpen ? !free(cellAt(x, y)) : !mine[cellAt(x, y)];
        return stands(x, y);
      };
      // the same without a look at the walls, for a place that is measured against what stands there. known: whether the part stands there, from raster()
      const solid = (x, y, known) => {
        for (const q of close) if (x > q.x0 - 0.1 && x < q.x1 + 0.1 && y > q.y0 - 0.1 && y < q.y1 + 0.1) return true;
        if (x < X0 || x > X1 || y < Y0 || y > Y1) return !isOpen;
        if (isOpen) return known === undefined ? stands(x, y) : known;
        const i = Math.floor((x - X0) / cx), j = Math.floor((y - Y0) / cy);
        for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (mine[b * nx + a]) return known === undefined ? stands(x, y) : known;
        return true;
      };
      const ends = own.filter((w) => !w.clamp).flatMap((w) => (isArc(w) ? (w.sw > TAU - 1e-6 ? [[w.cx - w.r, w.cy - w.r], [w.cx + w.r, w.cy + w.r]] : [0, 0.25, 0.5, 0.75, 1].map((t) => at(w, t))) : [at(w, 0), at(w, 1)]));
      const exact = ends.length && !isOpen;
      const box = exact ? { x0: leastOf(ends.map((p) => p[0])), x1: mostOf(ends.map((p) => p[0])), y0: leastOf(ends.map((p) => p[1])), y1: mostOf(ends.map((p) => p[1])) }
        : { x0: X0 + i0 * cx, x1: X0 + (i1 + 1) * cx, y0: Y0 + j0 * cy, y1: Y0 + (j1 + 1) * cy };
      const p = { z, ...(floor.next !== undefined ? { next: floor.next } : {}), near: over1, traced: { yes: false }, through: floor.through, open: isOpen ? open : null, walls: own, blocked, solid, raster: stands.raster, box, area: cells.length * cx * cy, cells: mine, count: cells.length, cellAt,
        grid: { nx, ny, cx, cy, X0, Y0 }, bounds: { x0: X0, y0: Y0, x1: X1, y1: Y1 }, height };
      // where only wider pockets have been before it, it starts from the deepest of their floors
      p.parent = out.filter((q) => { let n = 0; for (const c of cells) if (!q.cells[c]) n += 1; return q.z > z + NEAR && n <= cells.length * 0.02; }).pop() || null;
      // the widest cutter that could stand anywhere in it, as a diameter
      let room = 0, spot = null;
      const every = Math.max(1, Math.floor(Math.sqrt(cells.length / 4000)));
      for (let n = 0; n < cells.length; n += every) { const c = cells[n], i = c % nx, q = [X0 + (i + 0.5) * cx, Y0 + ((c - i) / nx + 0.5) * cy], d = distance(own, ...q); if (d > room) { room = d; spot = q; } }
      // from the best cell to the very middle
      for (let e = Math.max(cx, cy); spot && e > 1e-6;) {
        const [a, b] = spot, better = [[e, 0], [-e, 0], [0, e], [0, -e], [e, e], [-e, e], [e, -e], [-e, -e]].map(([u, v]) => [a + u, b + v]).map((q) => ({ q, d: distance(own, ...q) })).reduce((m, q) => (q.d > m.d ? q : m));
        if (better.d > room + 1e-6 && !blocked(...better.q) && better.q[0] > X0 && better.q[0] < X1 && better.q[1] > Y0 && better.q[1] < Y1) { room = better.d; spot = better.q; } else e /= 2;
      }
      p.cell = Math.max(cx, cy);
      const ways = narrowest(p);
      // over an open side there is room for more than what is over the part
      p.room = isOpen ? Math.max(2 * room, Math.min(ways.narrow, 0.75)) : 2 * room;
      p.narrow = Math.min(ways.narrow, p.room);
      p.thin = isOpen ? ways.thin : Infinity;
      p.free = (x, y) => (x < X0 || x > X1 || y < Y0 || y > Y1 ? isOpen : free(cellAt(x, y)));
      p.corner = tightest(p);
      p.shadow = !plain;
      p.soft = !plain || own.some((w) => w.slant);               // a hollow runs up from its floor: a ball end mill makes its corners
      p.rect = isOpen || close.length ? null : rectangle(own, box);
      p.round = !isOpen && own.length && own.every((w) => isArc(w) && hypot(w.cx - own[0].cx, w.cy - own[0].cy) < NEAR && Math.abs(w.r - own[0].r) < NEAR) ? { x: own[0].cx, y: own[0].cy, r: own[0].r } : null;
      out.push(p);
    }
  }
  return out;
}

/** does something stand on one side of this wall and nothing on the other? Behind a wall there are those of the room under it, too */
const beside = (w, stands) => [0.02, 0.2, 0.35, 0.5, 0.65, 0.8, 0.98].some((t) => { const [x, y] = at(w, t), [a, b] = isArc(w) ? [(x - w.cx) / w.r, (y - w.cy) / w.r] : [(w.y1 - w.y0) / (lengthOf(w) || 1), (w.x0 - w.x1) / (lengthOf(w) || 1)]; return stands(x + 1e-3 * a, y + 1e-3 * b) !== stands(x - 1e-3 * a, y - 1e-3 * b); });

/** walls without the pieces of a longer one: where a wall is cut through further down, the outlines there have only parts of it */
function whole(walls) {
  const E = 1e-5, size = walls.map(lengthOf), holds = (q, w) => {
    if (isArc(q) !== isArc(w)) return false;
    if (isArc(q)) { if (hypot(q.cx - w.cx, q.cy - w.cy) > E || Math.abs(q.r - w.r) > E) return false; const e = E / q.r, d = (((w.a0 - q.a0 + e) % TAU) + TAU) % TAU - e; return q.sw > TAU - e || d + w.sw <= q.sw + e; }
    const l = lengthOf(q) || 1, [ux, uy] = [(q.x1 - q.x0) / l, (q.y1 - q.y0) / l];
    return [[w.x0, w.y0], [w.x1, w.y1]].every(([x, y]) => { const [a, b] = [x - q.x0, y - q.y0], s = a * ux + b * uy; return Math.abs(a * uy - b * ux) < E && s > -E && s < l + E; });
  };
  return walls.filter((w, i) => !walls.some((q, j) => i !== j && (size[j] > size[i] + 1e-9 || (Math.abs(size[j] - size[i]) <= 1e-9 && j < i)) && holds(q, w)));
}

const views = new WeakMap(), seenFrom = new WeakMap();          // seenFrom: the heights and the walls of a skin, by its triangles: the same for all parts that lie like that
/** a setup's look at the part from above: its height over a grid, and the exact outline of all that stands over a height */
export function viewOf(res, setup) {
  if (!views.has(res)) views.set(res, new Map());
  const mine = views.get(res);
  if (!mine.has(setup)) mine.set(setup, look(res, setup));
  return mine.get(setup);
}
function look(res, setup) {
  const skin = skinOf(res, setup);
  const { faces, tri } = skin;
  const all = faces.reduce((b, f) => f.pts.reduce((q, p) => [Math.min(q[0], p[0]), Math.min(q[1], p[1]), Math.max(q[2], p[0]), Math.max(q[3], p[1]), Math.min(q[4], p[2]), Math.max(q[5], p[2])], b),
    [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity]);
  const [X0, Y0, X1, Y1, bottom, topZ] = all;
  const cell = Math.max(X1 - X0, Y1 - Y0) / 400;
  const nx = Math.max(1, Math.round((X1 - X0) / cell)), ny = Math.max(1, Math.round((Y1 - Y0) / cell));
  const [cx, cy] = [(X1 - X0) / nx, (Y1 - Y0) / ny];
  const cellAt = (x, y) => Math.max(0, Math.min(ny - 1, Math.floor((y - Y0) / cy))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((x - X0) / cx)));

  // the part's height over a grid, and which cells each flat floor covers
  const over = (t, visit) => {
    const [ax, ay, az, bx, by, bz, px, py, pz] = tri.subarray(t, t + 9);
    const d = (bx - ax) * (py - ay) - (px - ax) * (by - ay);
    if (Math.abs(d) < 1e-14) return;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, px) - X0) / cx - 0.5)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, px) - X0) / cx));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, py) - Y0) / cy - 0.5)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by, py) - Y0) / cy));
    for (let j = j0; j <= j1; j++) {
      const y = Y0 + (j + 0.5) * cy;
      for (let i = i0; i <= i1; i++) {
        const x = X0 + (i + 0.5) * cx;
        const u = ((x - ax) * (py - ay) - (px - ax) * (y - ay)) / d, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
        if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) visit(j * nx + i, az + u * (bz - az) + v * (pz - az));
      }
    }
  };
  let known = seenFrom.get(tri);
  if (!known) {
    seenFrom.set(tri, known = { height: new Float32Array(nx * ny).fill(-Infinity), walls: new Map() });
    for (let t = 0; t < tri.length; t += 9) over(t, (c, z) => { if (z > known.height[c]) known.height[c] = z; });
  }
  const { height } = known;

  const upright = new Map();
  for (const f of faces) {
    if (f.type !== 'CYLINDER' || !f.axis || Math.abs(skin.turn(f.axis.slice(3))[2]) < 1 - 1e-6) continue;
    const [x, y] = skin.put(f.axis.slice(0, 3));
    upright.set(f.index, { x, y, r: f.radius * skin.k });
  }
  // an upright cone is cut in circles too
  const cones = new Map();
  for (const f of faces) {
    if (f.type !== 'CONE' || f.hi - f.lo < NEAR) continue;
    const [low, high] = [f.lo, f.hi].map((z) => f.pts.filter((p) => Math.abs(p[2] - z) < NEAR));
    const tip = (q) => (q.length && q.every((p) => hypot(p[0] - q[0][0], p[1] - q[0][1]) < NEAR) ? [q[0][0], q[0][1], 0] : q.length > 2 ? circle(q) : null);
    const [a, b] = [tip(low), tip(high)];
    if (!a || !b || hypot(a[0] - b[0], a[1] - b[1]) > 5 * NEAR) continue;
    const [x, y] = a[2] > b[2] ? a : b, r = (z) => a[2] + (b[2] - a[2]) * (z - f.lo) / (f.hi - f.lo);
    if (f.pts.every((p) => Math.abs(hypot(p[0] - x, p[1] - y) - r(p[2])) < 5 * NEAR)) cones.set(f.index, { x, y, at: r });
  }
  const straight = (f) => upright.has(f.index) || (f.type === 'PLANE' && f.hi - f.lo > NEAR && (() => {
    const [a, b, c] = [tri.subarray(f.t0 * 9, f.t0 * 9 + 3), tri.subarray(f.t0 * 9 + 3, f.t0 * 9 + 6), tri.subarray(f.t0 * 9 + 6, f.t0 * 9 + 9)];
    const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    return Math.abs(n[2]) < 1e-6 * Math.hypot(...n);
  })());
  const isUp = new Map(faces.map((f) => [f.index, straight(f)]));

  const breaks = [...new Set(faces.flatMap((f) => [f.lo, f.hi]).map((z) => Math.round(z * 1e5) / 1e5))].sort((a, b) => a - b);
  /** everything that stands higher than z, as walls: the outlines at every height above it */
  const wallsOver = (z) => {
    if (!known.walls.has(z)) { if (known.walls.size > 60) known.walls.clear(); known.walls.set(z, wallsAt(z)); }
    return known.walls.get(z).map((w) => ({ ...w }));
  };
  const wallsAt = (z) => {
    const seen = new Set(), walls = [];
    const zs = [z, ...breaks.filter((b) => b > z + NEAR)];                // (rounded: the top one may be a hair over the part)
    for (let i = 1; i < zs.length; i++) {
      const [a, b] = [zs[i - 1], zs[i]];
      if (b - a < 1e-5) continue;
      const e = Math.min(NEAR, (b - a) / 4);
      const even = faces.every((f) => !(f.lo < b - e && f.hi > a + e) || isUp.get(f.index));
      for (const h of even ? [(a + b) / 2] : [a + e, b - e]) for (const w of section(skin, h, upright, cones, isUp)) { const k = keyOf(w); if (!seen.has(k)) { seen.add(k); walls.push(w); } }
    }
    return walls;
  };
  /** does the part stand over z at this very place? */
  const standsOver = (z) => {
    // the triangles that reach over it, by where they are
    const B = Math.max(40, Math.min(200, Math.ceil(Math.sqrt(tri.length / 90)))), bins = Array.from({ length: B * B }, () => []);
    const binX = (x) => Math.max(0, Math.min(B - 1, Math.floor((x - X0) / (X1 - X0) * B))), binY = (y) => Math.max(0, Math.min(B - 1, Math.floor((y - Y0) / (Y1 - Y0) * B)));
    for (let t = 0; t < tri.length; t += 9) {
      if (Math.max(tri[t + 2], tri[t + 5], tri[t + 8]) <= z + NEAR) continue;
      const d = (tri[t + 3] - tri[t]) * (tri[t + 7] - tri[t + 1]) - (tri[t + 6] - tri[t]) * (tri[t + 4] - tri[t + 1]);
      if (Math.abs(d) < 1e-14) continue;
      const [i0, i1] = [binX(Math.min(tri[t], tri[t + 3], tri[t + 6]) - 1e-6), binX(Math.max(tri[t], tri[t + 3], tri[t + 6]) + 1e-6)];
      const [j0, j1] = [binY(Math.min(tri[t + 1], tri[t + 4], tri[t + 7]) - 1e-6), binY(Math.max(tri[t + 1], tri[t + 4], tri[t + 7]) + 1e-6)];
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) bins[j * B + i].push(t);
    }
    const stands = (x, y) => {
      for (const t of bins[binY(y) * B + binX(x)]) {
        const ax = tri[t], ay = tri[t + 1], az = tri[t + 2], bx = tri[t + 3], by = tri[t + 4], bz = tri[t + 5], px = tri[t + 6], py = tri[t + 7], pz = tri[t + 8];
        const d = (bx - ax) * (py - ay) - (px - ax) * (by - ay);
        const u = ((x - ax) * (py - ay) - (px - ax) * (y - ay)) / d, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
        if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9 && az + u * (bz - az) + v * (pz - az) > z + NEAR) return true;
      }
      return false;
    };
    /** the same for the middles of all squares of a grid at once, triangle by triangle: 1 where it stands */
    stands.raster = (g) => {
      const on = new Uint8Array(g.nx * g.ny), w = (X1 - X0) / B, h = (Y1 - Y0) / B;
      for (let t = 0; t < tri.length; t += 9) {
        const ax = tri[t], ay = tri[t + 1], az = tri[t + 2], bx = tri[t + 3], by = tri[t + 4], bz = tri[t + 5], px = tri[t + 6], py = tri[t + 7], pz = tri[t + 8];
        if (Math.max(az, bz, pz) <= z + NEAR) continue;
        const d = (bx - ax) * (py - ay) - (px - ax) * (by - ay);
        if (Math.abs(d) < 1e-14) continue;
        let x0 = Math.min(ax, bx, px) - 1e-6, x1 = Math.max(ax, bx, px) + 1e-6, y0 = Math.min(ay, by, py) - 1e-6, y1 = Math.max(ay, by, py) + 1e-6;
        // (of a sliver these numbers are not exact: as far as it is asked about above)
        if (Math.abs(d) < 1e-9) { x0 = X0 + binX(x0) * w; x1 = X0 + (binX(x1) + 1) * w; y0 = Y0 + binY(y0) * h; y1 = Y0 + (binY(y1) + 1) * h; }
        const i0 = Math.max(0, Math.ceil((x0 - g.X0) / g.cx - 0.5)), i1 = Math.min(g.nx - 1, Math.floor((x1 - g.X0) / g.cx - 0.5)), j0 = Math.max(0, Math.ceil((y0 - g.Y0) / g.cy - 0.5)), j1 = Math.min(g.ny - 1, Math.floor((y1 - g.Y0) / g.cy - 0.5));
        for (let j = j0; j <= j1; j++) for (let i = i0, c = j * g.nx + i0; i <= i1; i++, c++) {
          if (on[c]) continue;
          const x = g.X0 + (i + 0.5) * g.cx, y = g.Y0 + (j + 0.5) * g.cy, u = ((x - ax) * (py - ay) - (px - ax) * (y - ay)) / d, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
          if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9 && az + u * (bz - az) + v * (pz - az) > z + NEAR) on[c] = 1;
        }
      }
      return on;
    };
    return stands;
  };
  /** the outlines at all heights over z would be very many pieces: a part with many round faces */
  const busy = (z) => { let n = 0; for (const b of breaks) if (b > z) n += 1; return n * tri.length / 9 > 4e6; };
  return { skin, busy, faces, tri, X0, Y0, X1, Y1, bottom, topZ, nx, ny, cx, cy, cellAt, over, height, breaks, isUp, sectionAt: (z) => section(skin, z, upright, cones), wallsOver, standsOver };
}

/**
 * How far a place is from the shadow of all that stands over z, 0 on it: near(x, y, no further than). Exact, however thin
 * what stands there is: it is measured to the edges that can be the shadow's border, those of a face's rim, those where a
 * face turns under, and where it is cut at z.
 */
export function nearShadow(res, v, z, stands) {
  let root = null, S = [];                   // x0, y0, x1, y1 of each edge
  const start = () => {
    const { tri } = v, seen = new Set(), over = z + NEAR;
    const put = (ax, ay, bx, by) => {
      const n = [ax, ay, bx, by].map((x) => Math.round(x * 1e6)), k = n[0] < n[2] || (n[0] === n[2] && n[1] < n[3]) ? n.join() : [n[2], n[3], n[0], n[1]].join();
      if (seen.has(k)) return;
      seen.add(k);
      S.push(ax, ay, bx, by);
    };
    for (const f of v.faces) {
      if (f.hi <= over) continue;
      const edges = new Map(), N = f.pts.length;
      for (let t = f.t0; t < f.t0 + f.t; t++) {
        const o = t * 9;
        if (Math.max(tri[o + 2], tri[o + 5], tri[o + 8]) <= over) continue;
        const d = (tri[o + 3] - tri[o]) * (tri[o + 7] - tri[o + 1]) - (tri[o + 6] - tri[o]) * (tri[o + 4] - tri[o + 1]), up = Math.abs(d) < 1e-13 ? 0 : Math.sign(d), cut = [];
        for (let e = 0; e < 3; e++) {
          const [a, b] = [res.tris[t * 3 + e], res.tris[t * 3 + (e + 1) % 3]], k = a < b ? a * N + b : b * N + a, was = edges.get(k), [p, q] = [f.pts[a], f.pts[b]];
          if ((p[2] > over) !== (q[2] > over)) { const s = (over - p[2]) / (q[2] - p[2]); cut.push([p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1])]); }
          // one that lies between two triangles seen from the same side is inside of the shadow
          edges.set(k, was ? { a, b, up: was.up === up && up ? 'in' : 'rim' } : { a, b, up });
        }
        if (cut.length === 2 && z > v.bottom + NEAR) put(...cut[0], ...cut[1]);
      }
      for (const { a, b, up } of edges.values()) {
        if (up === 'in') continue;
        let [p, q] = [f.pts[a], f.pts[b]];
        if (z > v.bottom + NEAR) {          // (all that stands over the bottom stands with all of it)
          if (p[2] <= over && q[2] <= over) continue;
          const s = (over - p[2]) / (q[2] - p[2]), m = [p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1])];
          if (p[2] <= over) p = m; else if (q[2] <= over) q = m;
        }
        put(p[0], p[1], q[0], q[1]);
      }
    }
    S = Float64Array.from(S);
    const n = S.length / 4, N = new Float64Array(n * 5);
    for (let i = 0; i < n; i++) { const o = i * 4, k = i * 5, ux = S[o + 2] - S[o], uy = S[o + 3] - S[o + 1]; N[k] = S[o]; N[k + 1] = S[o + 1]; N[k + 2] = ux; N[k + 3] = uy; N[k + 4] = ux * ux + uy * uy; }
    root = nearIndex(n, (i) => [Math.min(S[i * 4], S[i * 4 + 2]), Math.min(S[i * 4 + 1], S[i * 4 + 3]), Math.max(S[i * 4], S[i * 4 + 2]), Math.max(S[i * 4 + 1], S[i * 4 + 3])], N);
  };
  const near = (x, y, most = Infinity) => {
    if (!root) start();
    return stands(x, y) ? 0 : root(x, y, most);
  };
  /** near(x, y, r) < r, sooner: its border first */
  near.within = (x, y, r) => r > 0 && (near.beside(x, y, r) || stands(x, y));
  /** the same for a place where nothing stands, that is known already */
  near.border = (x, y, most = Infinity) => { if (!root) start(); return root(x, y, most); };
  /** is its border nearer than r? */
  near.beside = (x, y, r) => { if (!root) start(); return root.within(x, y, r); };
  /** visit(x, y) all along its border, in steps of c; within: [x0, y0, x1, y1]: what lies outside of that may be left out */
  near.along = (c, visit, within = null) => {
    if (!root) start();
    const [x0, y0, x1, y1] = within ? [within[0] - c, within[1] - c, within[2] + c, within[3] + c] : [-Infinity, -Infinity, Infinity, Infinity];
    for (let i = 0; i < S.length; i += 4) { if ((S[i] < x0 && S[i + 2] < x0) || (S[i] > x1 && S[i + 2] > x1) || (S[i + 1] < y0 && S[i + 3] < y0) || (S[i + 1] > y1 && S[i + 3] > y1)) continue; const n = Math.max(1, Math.ceil(Math.max(Math.abs(S[i + 2] - S[i]), Math.abs(S[i + 3] - S[i + 1])) / c)); for (let k = 0; k <= n; k++) visit(S[i] + (S[i + 2] - S[i]) * k / n, S[i + 1] + (S[i + 3] - S[i + 1]) * k / n); }
  };
  return near;
}

/** walls without what a chamfer adds to them: its outlines lie on the metal that stands beside the wall, or on the wall */
export function plainWalls(walls, stands, step) {
  const upright = walls.filter((w) => !w.slant);
  if (upright.length === walls.length) return walls;
  const T = [0.02, 0.25, 0.5, 0.75, 0.98];
  const boxes = upright.map((q) => (q.box ? q : withBox(q)).box), tree = upright.length ? boxTree(upright.length, (i) => boxes[i]) : null;
  const beside = (w) => { if (!tree) return false; const p = T.map((t) => at(w, t)); return inBoxes(tree, ...p[0], 1e-3).some((i) => p.every((q) => nearestOn(upright[i], ...q).d < 1e-3)); };
  return walls.filter((w) => !w.slant || (!beside(w)
    && T.some((t) => { const [x, y] = at(w, t), [hx, hy] = heading(w, t); return [step, -step].some((s) => !stands(x - hy * s, y + hx * s)); })));
}

/** the radius of the tightest inside corner: 0 for a sharp one */
export function tightest(p) {
  let r = Infinity;
  // of this pocket, not of another one in the metal beside it
  const mine = (x, y) => { if (!p.cells) return true; const q = p.bounds; if (x < q.x0 || x > q.x1 || y < q.y0 || y > q.y1) return !!p.open; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) if (p.cells[p.cellAt(x + a * p.cell, y + b * p.cell)]) return true; return false; };
  const inside = (x, y) => !p.blocked(x, y) && mine(x, y);
  for (const w of p.walls) {
    if (w.clamp || w.seam || !isArc(w) || w.sw < 0.05) continue;
    const m = at(w, 0.5), e = Math.min(1e-3, w.r / 10);
    // the pocket is on the arc's own side: it is hollow
    if (inside(m[0] + (w.cx - m[0]) / w.r * e, m[1] + (w.cy - m[1]) / w.r * e)) r = Math.min(r, w.r);
  }
  const ends = p.walls.filter((w) => !w.clamp && !w.seam && !(isArc(w) && w.sw > TAU - 1e-6)).flatMap((w) => [[at(w, 0), heading(w, 0), w], [at(w, 1), heading(w, 1).map((v) => -v), w]]);
  // sorted along X, only those next to each other can meet
  if (ends.length > 200) ends.sort((s, t) => s[0][0] - t[0][0]);
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const [[a, h], [b, g]] = [ends[i], ends[j]];
      if (ends.length > 200 && b[0] - a[0] > 2e-5) break;
      if (hypot(a[0] - b[0], a[1] - b[1]) > 2e-5) continue;
      const c = h[0] * g[0] + h[1] * g[1];             // -1: straight on
      if (c < -0.985) continue;
      // hollow when the way between the two walls is free and the way behind them is not
      const m = [h[0] + g[0], h[1] + g[1]], l = Math.hypot(...m) || 1;
      if (inside(a[0] + m[0] / l * 1e-3, a[1] + m[1] / l * 1e-3) && !inside(a[0] - m[0] / l * 1e-3, a[1] - m[1] / l * 1e-3)) return 0;
    }
  }
  // (a wall may also end somewhere along another one, as an arm's side on a round boss that goes on under it: a corner all the same)
  // (Of the outline only: among a pocket's walls are pieces from many heights that end on each other where there is no corner at all)
  if (p.outline && ends.length <= 400) for (const [a, h, w] of ends) for (const q of p.walls) {
    if (q === w || q.clamp || q.seam) continue;
    const s = nearestOn(q, ...a);
    if (s.d > 2e-5 || (!(isArc(q) && Math.abs(q.sw) > TAU - 1e-6) && Math.min(s.t, 1 - s.t) * lengthOf(q) < 1e-4)) continue;
    const g0 = heading(q, s.t);
    for (const g of [g0, g0.map((v) => -v)]) {
      if (h[0] * g[0] + h[1] * g[1] < -0.985) continue;
      const m = [h[0] + g[0], h[1] + g[1]], l = Math.hypot(...m) || 1;
      if (inside(a[0] + m[0] / l * 1e-3, a[1] + m[1] / l * 1e-3) && !inside(a[0] - m[0] / l * 1e-3, a[1] - m[1] / l * 1e-3)) return 0;
    }
  }
  return r;
}

/** The same for walls that are drawn as a free curve, such as the lobes of a cycloid gear, and come as many short lines that hardly bend from one to the next: how tightly such a chain
 *  bends inward, over a third of a radian of it at least (what bends less than that is no corner to a cutter). Infinity: there is none */
export function tightestCurve(p) {
  const SAME = 2e-5, MOST = 0.3, OVER = 0.35, lines = p.walls.filter((w) => !w.clamp && !w.seam && !isArc(w) && lengthOf(w) > 1e-6), key = (x, y) => `${Math.round(x / 1e-4)} ${Math.round(y / 1e-4)}`, ends = new Map();
  if (lines.length < 6) return Infinity;
  for (const w of lines) for (const t of [0, 1]) { const k = key(...at(w, t)); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([w, t]); }
  /** the line that goes on where this one ends, and which of its ends is there; null: none, or more than one */
  const next = (w, t) => {
    const [x, y] = at(w, t), [i, j] = [Math.round(x / 1e-4), Math.round(y / 1e-4)], found = [];
    for (let a = i - 1; a <= i + 1; a += 1) for (let b = j - 1; b <= j + 1; b += 1) for (const q of ends.get(`${a} ${b}`) || []) if (q[0] !== w && hypot(at(...q)[0] - x, at(...q)[1] - y) < SAME) found.push(q);
    return found.length === 1 ? found[0] : null;
  };
  const way = (w, t) => heading(w, 0).map((v) => (t ? v : -v)), free = (x, y) => !p.blocked(x, y) && (!p.outside || p.outside(x, y));          // (as it is gone along toward its end t)
  let r = Infinity;
  for (const w of lines) {
    // (each chain is seen from both of its ends: one of the ways round is enough)
    let [now, t, turn, sign, long] = [w, 1, 0, 0, 0];
    const spots = [];
    for (let n = 0; n < 200 && turn < OVER; n += 1) {
      const go = next(now, t);
      if (!go) break;
      const [h, g] = [way(now, t), way(go[0], 1 - go[1])], bend = Math.atan2(h[0] * g[1] - h[1] * g[0], h[0] * g[0] + h[1] * g[1]), least = Math.min(lengthOf(now), lengthOf(go[0]));
      if (Math.abs(bend) > MOST || Math.abs(bend) < 1e-4 || (sign && Math.sign(bend) !== sign)) break;
      sign = Math.sign(bend);
      long += spots.length ? lengthOf(now) : least / 2;
      turn += Math.abs(bend);
      spots.push([at(now, t), h]);
      if (turn >= OVER) long += least / 2;
      [now, t] = [go[0], 1 - go[1]];
    }
    if (turn < OVER || long / turn >= r) continue;
    // the side that it bends to is free: it is hollow
    const [[x, y], [hx, hy]] = spots[spots.length >> 1], e = 1e-3 * sign;
    if (free(x - hy * e, y + hx * e) && !free(x + hy * e, y - hx * e)) r = long / turn;
  }
  return r;
}

/** narrow: the narrowest way between two walls that face each other; thin: from a wall straight out over the part's edge (Infinity: there are none) */
export function narrowest(p) {
  const walls = p.walls, ts = walls.length > 300 ? [0.5] : [0.15, 0.5, 0.85], e = 1e-3;
  // walls of other things in the part (a hole beside it) are not in question: the way has to begin in this one
  const here = (x, y, u, v) => !p.cells || [0.5, 1, 1.6].some((s) => { const [a, b] = [x + u * s * p.cell, y + v * s * p.cell], q = p.bounds; return a < q.x0 || a > q.x1 || b < q.y0 || b > q.y1 ? !!p.open : !!p.cells[p.cellAt(a, b)]; });
  // (where a boss comes nearest to a wall or to another boss: that is seldom at the places looked at along it)
  const nearestTo = (w) => {
    if (!isArc(w) || walls.length > 300) return [];
    const more = new Set();
    for (const q of walls) { if (q === w || q.clamp || q.seam) continue; const s = nearestOn(q, w.cx, w.cy), [a, b] = at(q, s.t); if (hypot(a - w.cx, b - w.cy) < w.r + e) continue; const turn = ((Math.atan2(b - w.cy, a - w.cx) - w.a0) * Math.sign(w.sw) % TAU + TAU) % TAU; if (turn < Math.abs(w.sw)) more.add(turn / Math.abs(w.sw)); }
    return [...more];
  };
  let least = Infinity, thin = Infinity;
  for (const w of walls) {
    if (w.clamp || w.seam || lengthOf(w) < 1e-3) continue;
    for (const t of [...ts, ...nearestTo(w)]) {
      const [x, y] = at(w, t), [hx, hy] = heading(w, t);
      for (const [u, v] of [[-hy, hx], [hy, -hx]]) {
        if (p.blocked(x + u * e, y + v * e) || !here(x, y, u, v)) continue;
        // the nearest wall straight ahead, when it is about square to the way there
        let near = Infinity, square = false;
        const hit = (s, nx, ny) => { if (s > e && s < near) { near = s; square = Math.abs(nx * u + ny * v) > 0.9; } };
        for (const q of walls) {
          if (isArc(q)) {
            const [dx, dy] = [q.cx - x, q.cy - y], along = dx * u + dy * v, off = dx * dx + dy * dy - along * along, half = q.r * q.r - off;
            if (half < 0) continue;
            for (const s of [along - Math.sqrt(half), along + Math.sqrt(half)]) { const [a, b] = [x + u * s, y + v * s]; if (s > e && nearestOn(q, a, b).d < 1e-6) hit(s, (a - q.cx) / q.r, (b - q.cy) / q.r); }
          } else {
            const [dx, dy] = [q.x1 - q.x0, q.y1 - q.y0], den = u * dy - v * dx, l = hypot(dx, dy);
            if (Math.abs(den) < 1e-9 * l) continue;
            const s = ((q.x0 - x) * dy - (q.y0 - y) * dx) / den, k = ((q.x0 - x) * v - (q.y0 - y) * u) / den;
            if (k > -1e-6 && k < 1 + 1e-6) hit(s, -dy / l, dx / l);
          }
        }
        if (square) least = Math.min(least, near);
      }
    }
  }
  // straight out over an open side: from the ends of a line, and from where an arc comes nearest to it
  const b = p.bounds;
  for (const w of p.open ? walls : []) {
    if (w.clamp) continue;
    const pts = [at(w, 0), at(w, 1)];
    if (isArc(w)) for (let i = 0; i < 4; i++) { const a = ((i * Math.PI / 2 - w.a0) % TAU + TAU) % TAU; if (a <= Math.abs(w.sw)) pts.push([w.cx + w.r * Math.cos(i * Math.PI / 2), w.cy + w.r * Math.sin(i * Math.PI / 2)]); }
    for (const [x, y] of pts) {
      for (const [side, u, v, d] of [['x0', -1, 0, x - b.x0], ['x1', 1, 0, b.x1 - x], ['y0', 0, -1, y - b.y0], ['y1', 0, 1, b.y1 - y]]) {
        if (p.open[side] && d > 2e-3 && d < thin && here(x, y, u, v) && ![e, d / 2, d - e / 2].some((s) => p.blocked(x + u * s, y + v * s))) thin = d;
      }
    }
  }
  return { narrow: least, thin };
}

/** How wide the narrowest bay between walls is that lean away from each other or run into one round end, as the space between two teeth of a gear or a belt pulley's groove: the biggest circle
 *  that lies at its bottom. narrowest() looks straight across, and does not see those. Infinity: there are none. (Not with sharp inside corners: any acute one would be such a bay) */
export function bayOf(p) {
  if (p.bay !== undefined) return p.bay;
  const walls = p.walls.filter((w) => !w.clamp && !w.seam && lengthOf(w) > 1e-3);
  if (!p.corner || !Number.isFinite(p.corner) || walls.length < 3 || walls.length > 4000) return (p.bay = Infinity);
  const e = 1e-3, pts = [], here = (x, y) => { if (!p.cells) return true; const q = p.bounds; return x < q.x0 || x > q.x1 || y < q.y0 || y > q.y1 ? !!p.open : !!p.cells[p.cellAt(x, y)]; };
  let least = Infinity;
  for (const w of walls) {
    for (const t of walls.length > 600 ? [0.5] : [0.03, 0.5, 0.97]) {
      const [x, y] = at(w, t), [hx, hy] = heading(w, t), side = [[-hy, hx], [hy, -hx]].find(([u, v]) => !p.blocked(x + u * e, y + v * e) && [0.5, 1, 1.6].some((s) => here(x + u * s * (p.cell || 0.01), y + v * s * (p.cell || 0.01))));
      if (!side) continue;
      pts.push([x, y, ...side]);
      // (one arc that goes round far enough is a bay by itself)
      if (isArc(w) && Math.abs(w.sw) > 2.1 && Math.abs(w.sw) < 3.5 && (w.cx - x) * side[0] + (w.cy - y) * side[1] > 0) least = Math.min(least, 2 * w.r);
    }
  }
  // a circle that touches one wall at such a point goes through another one's: the smallest is how much room there is. It is a bay when the two face each other by 120 degrees or more
  pts.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < pts.length; i++) {
    const [x, y, u, v] = pts[i];
    let room = Math.min(least / 2, 0.5), facing = false;
    const look = (q) => { const dx = q[0] - x, dy = q[1] - y, n = dx * u + dy * v; if (n < 1e-6) return; const r = (dx * dx + dy * dy) / (2 * n); if (r < room - 1e-7) { room = r; facing = q[2] * u + q[3] * v < -0.5; } };
    for (let j = i + 1; j < pts.length && pts[j][0] - x < 2 * room; j++) look(pts[j]);
    for (let j = i - 1; j >= 0 && x - pts[j][0] < 2 * room; j--) look(pts[j]);
    if (facing && room > 0.98 * p.corner) least = Math.min(least, 2 * room);
  }
  return (p.bay = least);
}

/** {x, y, w, h, r} (its lower left corner) when the walls are one upright rectangle with alike corners */
export function rectangle(walls, b) {
  const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
  const arcs = walls.filter(isArc);
  const r = arcs.length ? arcs[0].r : 0;
  if (r > Math.min(w, h) / 2 + NEAR) return null;
  const on = (x, y) => {
    const dx = Math.max(b.x0 + r - x, x - (b.x1 - r), 0), dy = Math.max(b.y0 + r - y, y - (b.y1 - r), 0);
    if (dx > 0 && dy > 0) return Math.abs(hypot(dx, dy) - r) < NEAR;
    return Math.min(Math.abs(x - b.x0), Math.abs(x - b.x1), Math.abs(y - b.y0), Math.abs(y - b.y1)) < NEAR;
  };
  if (!walls.every((q) => q.seam || (!isArc(q) || Math.abs(q.r - r) < NEAR) && [0, 0.2, 0.5, 0.8, 1].every((t) => on(...at(q, t))))) return null;
  const round = walls.reduce((s, q) => s + lengthOf(q), 0);
  return Math.abs(round - (2 * (w + h) - 8 * r + TAU * r)) < 0.002 ? { x: b.x0, y: b.y0, w, h, r } : null;
}

/** the curves a cutter's middle really went round a pocket, d off its walls: a grid can miss a small place where it just fits */
const wentBy = (list, d) => list.find((q) => Math.abs(q.d - d) < 4e-4) || null, withOne = (list, q) => [...list.filter((o) => Math.abs(o.d - q.d) >= 4e-4), q];
const reachedBy = (p, d) => { const q = wentBy(p.reached || [], d); if (trail && !(trail.p === p && trail.d === d)) { trail.p = p; trail.d = d; if (!trail.since.some((a) => a.p === p && a.d === d)) { const a = { p, d, q, went: false }; trail.since.push(a); trail.log.push(a); } } return q; };
const goneRound = (p, q) => { p.reached = withOne(p.reached || [], q); if (trail) { trail.log.push({ p, q, went: true }); trail.since = []; trail.p = null; } };
export const setReached = (p, d, loops) => goneRound(p, { d, loops, lines: null });
// What is worked out for a pocket, or the outline, is kept with it: a part is planned many times. Two things in there hang on what was worked out before: the
// curves above, and whether its outline had to be found place by place (traced). So it is noted, in its order, what of that a piece of work asked for and what it left
// behind. It is taken from the shelf only when it would find the same again, and then leaves the same behind: a plan never hangs on the plans before it
let trail = null;
/** a pocket or an outline as it is before anything is planned for it */
export const afresh = (p) => { p.reached = []; if (p.traced) p.traced.yes = false; };
/** would work with these notes find the same curves again? What it leaves behind itself on the way counts too: of two that are nearly as far off the walls the older one is found */
function finds(log) {
  const now = new Map(), at = (p) => now.get(p) || p.reached || [];
  for (const { p, d, q, went } of log) if (went) now.set(p, withOne(at(p), q)); else if (wentBy(at(p), d) !== q) return false;
  return true;
}
/** run()'s answer for this key, which says all it depends on but for that; of: the pockets it is about, kept with the first */
export function kept(of, key, run) {
  const [p] = of, yes = () => of.map((q) => !!(q.traced && q.traced.yes)), before = yes();
  p.kept ||= new Map();
  if (!p.kept.has(key)) p.kept.set(key, []);
  const list = p.kept.get(key), was = list.find((r) => r.before.every((v, i) => v === before[i]) && finds(r.log));
  if (was) {
    for (const { p: o, d, q, went } of was.log) if (went) goneRound(o, q); else if (trail) reachedBy(o, d);
    was.after.forEach((v, i) => { if (v) of[i].traced.yes = true; });
    return was.r;
  }
  const outer = trail, mine = trail = { log: [], since: [], p: null, d: 0 };
  let r;
  try { r = run(); } finally { trail = outer; }
  if (outer) { outer.log.push(...mine.log); outer.since = []; outer.p = null; }
  list.push({ r, before, after: yes(), log: mine.log });
  return r;
}
/** whether a place is inside of those curves, or on one */
function insideOf(q, x, y) {
  q.flat ||= q.loops.flat().map(withBox);
  if (within(q.flat, x, y, 2e-3)) return true;
  q.lines ||= rowsOf(q.loops.flat().flatMap((e) => { const n = isArc(e) ? Math.max(2, Math.ceil(lengthOf(e) / 0.01)) : 1; return Array.from({ length: n }, (_v, i) => [...at(e, i / n), ...at(e, (i + 1) / n)]); }));
  const { rows, y0, high } = q.lines, r = Math.floor((y - y0) / high);
  let inside = false;
  if (r >= 0 && r < rows.length) for (const [ax, ay, bx, by] of rows[r]) if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
  return inside;
}
/** lines by how high they are: only those in a place's row can be beside it */
function rowsOf(lines) {
  const y0 = leastOf(lines.map((l) => Math.min(l[1], l[3]))), y1 = mostOf(lines.map((l) => Math.max(l[1], l[3]))), n = Math.max(1, Math.min(2000, lines.length)), high = (y1 - y0) / n || 1, rows = Array.from({ length: n + 1 }, () => []);
  for (const l of lines) for (let r = Math.floor((Math.min(l[1], l[3]) - y0) / high), e = Math.floor((Math.max(l[1], l[3]) - y0) / high); r <= e; r++) if (rows[r]) rows[r].push(l);
  return { rows, y0, high };
}
/** the floor a pocket leaves under a disc at x, y: true when a cutter of radius tool has cleared all of it */
export const clearedUnder = (p, tool, x, y, r) => !!p.cells[p.cellAt(x, y)] && x > p.bounds.x0 && x < p.bounds.x1 && y > p.bounds.y0 && y < p.bounds.y1 && distance(p.walls, x, y) >= Math.max(r, tool) - 1e-6
  && (!reachedBy(p, tool) || insideOf(reachedBy(p, tool), x, y));

/** does metal as wide as half of this pocket's narrowest place still stand in it, over the floor of the one that it starts from? That one's cutter, of radius rough with what it left, may have been too wide
 *  for a slot that goes on from there: then this one begins at the top of that metal, and not under it */
export function stillFull(p, up, rough) {
  if (!(p.narrow < 2 * rough)) return false;
  const { nx, X0, Y0, cx, cy } = p.grid, half = 0.25 * p.narrow, every = Math.max(1, Math.floor(Math.sqrt(p.count / 600)));
  const swept = (x, y) => { for (const k of [0, 0.5, 1]) for (let i = 0; i < (k ? 24 : 1); i++) if (clearedUnder(up, rough, x + k * rough * Math.cos(i * TAU / 24), y + k * rough * Math.sin(i * TAU / 24), 0)) return true; return false; };
  for (let c = 0; c < p.cells.length; c++) {
    const i = c % nx, j = (c - i) / nx;
    if (!p.cells[c] || i % every || j % every) continue;
    const x = X0 + (i + 0.5) * cx, y = Y0 + (j + 0.5) * cy, round = [[0, 0], [half, 0], [-half, 0], [0, half], [0, -half]].map(([a, b]) => [x + a, y + b]);
    if (round.every(([a, b]) => a > p.bounds.x0 && a < p.bounds.x1 && b > p.bounds.y0 && b < p.bounds.y1 && p.cells[p.cellAt(a, b)] && !swept(a, b))) return true;
  }
  return false;
}

// ---------------------------------------------------------------- the paths
// A path is a list of moves: {g: 0|1|2|3, x, y, z, cx, cy, f}: f is 'cut', 'slot' (full width: slower),
// 'ramp', 'wall' or 'down'. g 0 moves are up or down, or sideways over what is cleared.

/** How far out of an open side the middle of a cutter goes that is r from what it may not touch: a little, or as far as the narrowest strip there needs. Between the wall and that line
 *  its way has to be wider than the places a curve is drawn by, 0.015 apart at most: a thousandth wide it broke off there, and the wall kept a ridge. But never past the part's own edge
 *  by all of r: its way would go round the part then */
export const hangsOut = (p, r, R) => Math.max(0.1 * R, r - p.thin + Math.min(0.03, 0.5 * p.thin));
/** what a cutter of radius R may not come nearer than d to: the walls, and for an open pocket a line outside the part */
export function fence(p, d, R) {
  if (p.outline) return p;
  if (!p.open) return { walls: p.walls, blocked: p.blocked, solid: p.solid, raster: p.raster };
  // the cutter hangs out over the open side a little, or as far as the narrowest strip there needs
  const e = exact(d + hangsOut(p, d, R)), b = p.bounds;
  const [x0, y0, x1, y1] = [b.x0 - e, b.y0 - e, b.x1 + e, b.y1 + e];
  const lines = [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]].map(([a, c, q, f]) => withBox({ x0: a, y0: c, x1: q, y1: f, air: true }));
  return { e, walls: [...p.walls, ...lines], blocked: (x, y) => x < x0 || x > x1 || y < y0 || y > y1 || p.blocked(x, y), solid: (x, y, known) => x < x0 || x > x1 || y < y0 || y > y1 || p.solid(x, y, known), raster: p.raster };
}

/** how far a place is from what a cutter in this pocket, or round this part, has to stay off */
const roomIn = (p, f) => {
  if (!(p.traced && p.traced.yes)) return (x, y) => distance(f.walls, x, y);
  if (p.outline) return p.near;
  f.others ||= f.walls.filter((w) => w.clamp || w.air);
  const off = p.near.border || p.near, near = (x, y, most = Infinity) => (f.solid(x, y) ? 0 : off(x, y, f.others.length ? Math.min(most, distance(f.others, x, y)) : most));
  // (all that stands is solid here too)
  near.within = p.near.beside ? (x, y, r) => r > 0 && (p.near.beside(x, y, r) || (f.others.length > 0 && distance(f.others, x, y) < r) || f.solid(x, y)) : (x, y, r) => near(x, y, r) < r;
  return near;
};
const maps = new WeakMap();
/**
 * A grid over a pocket, or round a part and further than d from it, that says of each place whether it is nearer than d to
 * what stands there: under(d), 1 or 0 for each square, row by row. Far from that line a look at the cells is enough; beside it near.within(x, y, d) is
 * asked, that knows it exactly.
 */
function farMap(f, d, near, along, round) {
  if (!f.walls.length) throw new Error('the cutter does not fit in it');
  const q = f.walls.reduce((m, w) => [Math.min(m[0], w.box[0]), Math.min(m[1], w.box[1]), Math.max(m[2], w.box[2]), Math.max(m[3], w.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const big = Math.max(q[2] - q[0], q[3] - q[1]);
  const reach = round ? Math.ceil(d / 0.4) * 0.4 : 0, c = Math.max(Math.min(0.015, d / 5), (big + 2 * reach) / 900), g = { reach: round ? reach : Infinity, X0: q[0] - reach - 2 * c, Y0: q[1] - reach - 2 * c, cx: c, cy: c };
  // (one that was made for another cutter would do as well where it is as fine, but not give quite the same curves: only the very same one)
  const id = `${reach} ${c}`, old = maps.get(f.walls) || new Map();
  if (old.has(id)) return old.get(id);
  Object.assign(g, { nx: Math.ceil((q[2] + reach - g.X0) / c) + 2, ny: Math.ceil((q[3] + reach - g.Y0) / c) + 2 });
  const on = new Uint8Array(g.nx * g.ny), stands = f.raster && f.raster(g);
  spend(6 * g.nx * g.ny);
  for (let j = 0, k = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++, k++) if (f.solid(g.X0 + (i + 0.5) * c, g.Y0 + (j + 0.5) * c, stands ? stands[k] === 1 : undefined)) on[k] = 1;
  // what is thinner than a cell is there too
  along(c / 2, (x, y) => { const i = Math.floor((x - g.X0) / c), j = Math.floor((y - g.Y0) / c); if (i >= 0 && j >= 0 && i < g.nx && j < g.ny) on[j * g.nx + i] = 1; });
  const far = distances(on, g.nx, g.ny, c);
  g.under = (r) => {
    const is = new Uint8Array(far.length), lo = r - 2.5 * c, hi = r + 2.5 * c;
    for (let j = 0, k = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++, k++) { const n = far[k]; if (n < lo || (n <= hi && near.within(g.X0 + (i + 0.5) * c, g.Y0 + (j + 0.5) * c, r))) is[k] = 1; }
    return is;
  };
  old.set(id, g);
  maps.set(f.walls, old);
  return g;
}

const ringsKnown = new WeakMap();
/** closed curves at distance d inside this pocket, run so that the wall is on the right: climb milling with M3. (Several cutters
 *  are tried on one pocket: the same curves are asked for again and again) */
export function rings(p, f, d) {
  d = exact(d);
  if (!ringsKnown.has(p.walls)) ringsKnown.set(p.walls, new Map());
  const mine = ringsKnown.get(p.walls), key = `${d} ${f.e === undefined ? '' : f.e}`;
  // (when they had to be found place by place, that is known from there on)
  if (!mine.has(key)) { const yes = p.traced && p.traced.yes; if (p.traced) p.traced.yes = false; try { const loops = ringsAt(p, f, d); mine.set(key, { loops, traced: !!(p.traced && p.traced.yes) }); } finally { if (yes) p.traced.yes = true; } }
  const r = mine.get(key);
  if (r.traced) p.traced.yes = true;
  return r.loops;
}
function ringsAt(p, f, d) {
  // in a slot just as wide as the cutter its way is there and back on one line: a hair less keeps the two apart
  // very many pieces, as where something round stands in it: place by place is far quicker
  const many = p.near && (p.shadow || f.walls.length > 120);
  let { loops, broken } = many ? { broken: true } : offsetLoops(f.walls, d, f.blocked);
  for (const less of many ? [] : [1e-4, 1.8e-4]) if (broken) ({ loops, broken } = offsetLoops(f.walls, d - less, f.blocked));
  // an outline measured on the model's flat pieces may meet itself only nearly
  for (const near of many ? [] : [6e-5, 1.2e-4]) if (broken) ({ loops, broken } = offsetLoops(f.walls, d, f.blocked, near));
  // where a hole comes out in a wall that wall's ends lie further apart than that: this closes the way, which stays as far from every wall as it should
  for (const near of p.soft && !many ? [1e-3, 3e-3] : []) if (broken) ({ loops, broken } = offsetLoops(f.walls, d, f.blocked, near));
  // round a floor that runs up into a hollow the outline is no exact one, and a ball end mill cuts there after this
  for (const more of p.soft && !many ? [1e-3, 2.5e-3, 5e-3, 8e-3] : []) if (broken) ({ loops, broken } = offsetLoops(f.walls, d + more, f.blocked));
  // what is round all along its sides has no exact outline: the way along it is found place by place
  if (broken && p.near) {
    p.traced.yes = true;                      // from here on its paths are held against the shadow itself
    const far = d + DRAWN, near = roomIn(p, f), m = farMap(f, far, near, p.near.along, p.outline);
    loops = traceLoops(m, m.under(far), (x, y) => near.within(x, y, far));
    if (!p.outline) loops = loops.filter((l) => { const [x, y] = at(l[0], 0.5); return x > m.X0 + 2 * m.cx && y > m.Y0 + 2 * m.cy && x < m.X0 + (m.nx - 2) * m.cx && y < m.Y0 + (m.ny - 2) * m.cy; });
    broken = p.outline && !loops.length;
  }
  if (broken) throw new Error('its outline does not close');
  const b = p.bounds;
  return loops.filter((l) => {
    const m = at(l[0], 0.5);
    if (p.outline) return p.outside(m[0], m[1]);
    return p.cells[p.cellAt(Math.max(b.x0, Math.min(b.x1, m[0])), Math.max(b.y0, Math.min(b.y1, m[1])))];
  }).map((l) => {
    const e = l.reduce((a, q) => (lengthOf(q) > lengthOf(a) ? q : a));
    const m = at(e, 0.5), h = heading(e, 0.5), s = Math.min(1e-3, d / 10);
    return distance(f.walls, m[0] + h[1] * s, m[1] - h[0] * s) < distance(f.walls, m[0] - h[1] * s, m[1] + h[0] * s) ? l : flipLoop(l);
  });
}

/**
 * The parts of a closed curve where the cutter has something to do: [{pieces, closed}], in the curve's order,
 * each longer by about `more` at both ends to come down and go up beside the metal. on(x, y): true where it has.
 * over: {long, may(x, y), bit: how finely it is looked at, 0.02, beside(pieces): the way in between, instead of the curve itself}: two of them no further apart than that are one, where it may go in between:
 * it is there sooner along the wall than up, over and down again
 */
export function runsOf(loop, on, more = 0, over = null) {
  const bits = loop.flatMap((e, i) => { const n = Math.max(1, Math.ceil(lengthOf(e) / ((over && over.bit) || 0.02))); return Array.from({ length: n }, (_v, k) => ({ e, i, a: k / n, b: (k + 1) / n })); });
  const yes = bits.map((b) => [b.a, (b.a + b.b) / 2, b.b].some((t) => on(...at(b.e, t)))), between = new Set();
  if (!yes.some(Boolean)) return [];
  if (over) {
    const from = yes.indexOf(true), was = [...yes];
    for (let i = 1, gap = []; i <= bits.length; i++) {
      const k = (from + i) % bits.length;
      if (!was[k]) { gap.push(k); continue; }
      if (gap.length && gap.reduce((l, j) => l + lengthOf(bits[j].e) * (bits[j].b - bits[j].a), 0) < over.long && gap.every((j) => over.may(...at(bits[j].e, (bits[j].a + bits[j].b) / 2)))) for (const j of gap) { yes[j] = true; between.add(j); }
      gap = [];
    }
  }
  // (bits put together to pieces again. Between two places perhaps a hair beside the curve)
  const joined = (list) => {
    const out = [];
    let run = [], over1 = false;
    const put = () => {
      const pieces = [];
      for (const b of run) { const last = pieces[pieces.length - 1]; if (last && last.i === b.i && Math.abs(last.b - b.a) < 1e-9) last.b = b.b; else pieces.push({ ...b }); }
      const mine = pieces.map((q) => part(q.e, q.a, q.b));
      out.push(...((over1 && mine.length && over.beside(mine)) || mine));
      run = [];
    };
    for (const b of list) { const is = !!(over && over.beside) && between.has(b.n); if (is !== over1) { put(); over1 = is; } run.push(b); }
    put();
    return out;
  };
  const N = bits.length, first = yes.findIndex((v, i) => v && !yes[(i + N - 1) % N]);
  bits.forEach((b, n) => { b.n = n; });
  if (yes.every(Boolean)) { const k = bits.findIndex((_b, i) => between.has(i) && !between.has((i + N - 1) % N)); return [{ pieces: over && over.beside && k >= 0 ? joined([...bits.slice(k), ...bits.slice(0, k)]) : loop, closed: true }]; }
  const out = [];
  for (let i = 0; i < N;) {
    if (!yes[(first + i) % N]) { i += 1; continue; }
    let n = 1;
    while (n < N - i && yes[(first + i + n) % N]) n += 1;
    const [before, after] = [[], []];
    const long = (l) => l.reduce((s, b) => s + lengthOf(b.e) * (b.b - b.a), 0);
    while (long(before) < more && before.length + n < N) before.unshift(bits[(first + i - before.length - 1 + 2 * N) % N]);
    while (long(after) < more && before.length + after.length + n < N) after.push(bits[(first + i + n + after.length) % N]);
    out.push({ pieces: joined([...before, ...Array.from({ length: n }, (_v, j) => bits[(first + i + j) % N]), ...after]), closed: false });
    i += n;
  }
  return out;
}

const ASIDE = 0.025;               // so long a way from the wall to beside it, and back
/**
 * A way h beside these pieces of a curve, on their open side (side: 1 its left), which comes off the curve and back onto it gently at its ends: along a wall that is made, where the cutter
 * has nothing to do. free(x, y): may its middle be there. null: too short for that, or no room
 */
export function besideWall(pieces, h, side, free) {
  const ends = [0];
  for (const e of pieces) ends.push(ends[ends.length - 1] + lengthOf(e));
  const L = ends[ends.length - 1], out = [];
  if (L < 2 * ASIDE + 0.1) return null;                    // (0.1: SHORT in part_quicken.js, no shorter stretch gets faster)
  const place = (s, off) => { let i = 0; while (i < pieces.length - 1 && ends[i + 1] < s) i += 1; const e = pieces[i], t = Math.min(1, Math.max(0, (s - ends[i]) / (lengthOf(e) || 1))), q = at(e, t), d = heading(e, t); return [q[0] - side * d[1] * off, q[1] + side * d[0] * off]; };
  const line = (a, b) => { if (hypot(b[0] - a[0], b[1] - a[1]) > 1e-7) out.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1] }); }, N = 6, soft = (t) => h * t * t * (3 - 2 * t);
  for (let i = 0; i < N; i++) line(place(ASIDE * i / N, soft(i / N)), place(ASIDE * (i + 1) / N, soft((i + 1) / N)));
  for (const [i, e] of pieces.entries()) {
    const l = ends[i + 1] - ends[i], a = Math.max(0, ASIDE - ends[i]), b = Math.min(l, L - ASIDE - ends[i]);
    if (!(b > a + 1e-9)) continue;
    const q = part(e, a / l, b / l), d = heading(q, 0), m = isArc(q) ? { ...q, r: q.r - h * side * Math.sign(q.sw) } : { x0: q.x0 - side * d[1] * h, y0: q.y0 + side * d[0] * h, x1: q.x1 - side * d[1] * h, y1: q.y1 + side * d[0] * h };
    if (isArc(m) && m.r < h) return null;
    const last = out[out.length - 1], from = at(last, 1), to = at(m, 0), gap = hypot(to[0] - from[0], to[1] - from[1]);
    if (gap > 0.5 * h) return null;                        // (a sharp corner: no way beside it without a jerk)
    if (gap > 1e-7) line(from, to);
    out.push(m);
  }
  for (let i = N; i > 0; i--) { const to = place(L - ASIDE * (i - 1) / N, soft((i - 1) / N)), from = at(out[out.length - 1], 1); line(from, to); }
  return out.every((e) => [0.25, 0.5, 0.75, 1].every((t) => free(...at(e, t)))) ? out : null;
}

/** is the cutter over one of the tabs when it is at height z? o as in trace, more: room round them */
/** round: how far it counts round the part's corner beside it, too: on a small part the slope behind a tab reaches past that */
export function onTab(o, z, x, y, more = 0, round = 0) {
  if (!o.tabs || z >= o.tabTop - 1e-6) return false;
  return o.tabs.some((q) => { const [dx, dy] = [x - q.x, y - q.y], s = dx * q.nx + dy * q.ny; return s > -round && s < 4 * o.R && Math.abs(dx * q.ny - dy * q.nx) < q.half + o.R + more; });
}

/** how far the slope behind a tab reaches */
export const behind = (o, z) => (o.tabs ? Math.max(0, o.tabTop - z) / (o.slope || SLOPE) + 0.02 : 0);
const SLOPE = 0.577;               // 30 degrees

/**
 * Along pieces at height z: down to it no steeper than o.ramp when it starts higher, and up over the tabs that
 * hold a part in its stock. o: {ramp, tabs: [{x, y, nx, ny, half}], tabTop, R}: a tab stands on the outline at
 * x, y, its way out is nx, ny, and it is 2 half wide. slope: how steep it goes down behind one, if not as usual.
 */
export function trace(go, pieces, f, z, o = {}) {
  const tabs = o.tabs && z < o.tabTop - 1e-6 ? o.tabs : [];
  if (!tabs.length && go.z <= z + 1e-9) { for (const e of pieces) go.along(e, f); return; }
  const over = (x, y) => onTab(o, z, x, y);
  // (begun over a tab or beside it: as steep as behind one, so that behind() holds)
  let steep = tabs.length && go.z <= o.tabTop + 1e-9 && onTab(o, z, ...at(pieces[0], 0), behind(o, z), behind(o, z)) ? o.slope || SLOPE : o.ramp || 0.05;
  for (const e of pieces) {
    const len = lengthOf(e), n = Math.max(1, Math.ceil(len / 0.01));
    let seg = null;                         // {a, b, z, kind}: a stretch at one slope
    const put = () => { if (seg) go.along(part(e, seg.a, seg.b), seg.kind === 'flat' ? f : 'ramp', seg.kind === 'flat' ? undefined : seg.z); seg = null; };
    for (let i = 0; i < n; i++) {
      const [a, b] = [i / n, (i + 1) / n];
      const on = tabs.length && [a, (a + b) / 2, b].some((t) => over(...at(e, t)));
      let h = seg ? seg.z : go.z;
      const low = on ? o.tabTop : z;
      if (h < low - 1e-9) { put(); go.down(low); h = low; }
      const to = Math.max(low, h - steep * len / n);
      const kind = to > h - 1e-9 ? 'flat' : to > low + 1e-9 ? 'ramp' : 'end';
      if (on && to <= o.tabTop + 1e-9) steep = o.slope || SLOPE;            // down again behind a tab
      if (seg && seg.kind === kind && kind !== 'end') { seg.b = b; seg.z = to; } else { put(); seg = { a, b, z: to, kind }; }
    }
    put();
  }
}
/** a closed curve from its start on, for a length: more than once round if need be */
export function around(loop, length) {
  const out = [];
  let left = length;
  for (let i = 0; left > 1e-9; i++) {
    const e = loop[i % loop.length], len = lengthOf(e);
    out.push(len <= left + 1e-9 ? e : part(e, 0, left / len));
    left -= len;
  }
  return out;
}

/**
 * Which way round it is cut. Usually the metal is on the cutter's right: climb milling with M3. The feed screws of an old table have play, and climbing pulls the
 * table through that, into the cut. o.against: true: all of it the other way round, against the feed (conventional), said once for the shop (machine_time.js).
 * The curves are the same ones and so is what is cut; only their direction and the side of leads change
 */
export const turned = (loop, o) => (o.against ? flipLoop(loop) : loop);
/** the side of a curve that is open, as seen along it: 1 its left, -1 its right */
export const openSide = (o) => (o.against ? -1 : 1);
/** a quarter circle of radius a from the open side onto a curve at s, where it goes h, and one off it again */
export function quarters(s, h, a, k = 1) {
  const c = [s[0] - k * h[1] * a, s[1] + k * h[0] * a], t0 = Math.atan2(s[1] - c[1], s[0] - c[0]);
  return { come: { cx: c[0], cy: c[1], r: a, a0: t0 - k * Math.PI / 2, sw: k * Math.PI / 2 }, leave: { cx: c[0], cy: c[1], r: a, a0: t0, sw: k * Math.PI / 2 } };
}

const LAP = 0.06;                  // so far over its beginning the last cut round a wall goes, and no further than a quarter of its cutter
/** Once round a closed curve from a place on it, and a little over its beginning before it comes off: where both are at one place a mark stays on the wall. {way: its pieces, end, h: where they end, and where it goes there} */
export function lapped(loop, i, t, tool) {
  const turn = startAt(loop, i, t), way = around(turn, turn.reduce((n, e) => n + lengthOf(e), 0) + Math.min(LAP, 0.25 * tool)), last = way[way.length - 1];
  return { way, end: at(last, 1), h: heading(last, 1) };
}

export function pen(moves) {
  const go = {
    pos: null, z: null,
    up(z) { moved(); moves.push({ g: 0, z }); go.z = z; },
    over(x, y) { moved(); moves.push({ g: 0, x, y }); go.pos = [x, y]; },
    line(x, y, f, z) { moved(); moves.push({ g: 1, x, y, f, ...(z === undefined ? {} : { z }) }); go.pos = [x, y]; if (z !== undefined) go.z = z; },
    down(z, f = 'down') { moved(); moves.push({ g: 1, z, f }); go.z = z; },
    /** along a piece, ending at height z */
    along(e, f, z) {
      if (isArc(e) && Math.abs(e.sw) > Math.PI * 0.999) { const m = z === undefined ? undefined : (go.z + z) / 2; go.along(part(e, 0, 0.5), f, m); go.along(part(e, 0.5, 1), f, z); return; }
      const q = at(e, 1);
      // an arc of a hair's radius or length is nothing once its numbers are rounded, or comes out as a full turn: straight on
      if (isArc(e) && e.r > 1e-3 && lengthOf(e) > 3e-4) { moved(); moves.push({ g: e.sw > 0 ? 3 : 2, x: q[0], y: q[1], cx: e.cx, cy: e.cy, f, ...(z === undefined ? {} : { z }) }); go.pos = q; if (z !== undefined) go.z = z; }
      else go.line(q[0], q[1], f, z);
    },
  };
  return go;
}
/** so far over a floor that it has just cut itself a cutter still goes at rapid */
export const SKIM = 0.01;
const OVER = 0.02;                 // and sideways over it: a thin rib may stand a little higher than that floor
export const layersOf = (from, z, step) => { const n = Math.max(1, Math.ceil((from - z) / step - 1e-6)); return Array.from({ length: n }, (_v, i) => (i === n - 1 ? z : from + (z - from) * (i + 1) / n)); };

/**
 * Clear a pocket with a cutter, leaving fin on the walls: rings from the inside out, down a ramp at the
 * innermost ones, a layer at a time.
 * o: {tool: diameter, fin, step: stepover, deep: a layer, ramp: slope, from: the metal's top, gap, clear,
 *     sure(x, y): true where the metal over from is known to be gone, top: how high it stands elsewhere,
 *     flat: how wide its flat end is, for one with round corners, enter(loop): for one with nothing in its middle: how steep it may go down along
 *     that curve, 0: not there; then the next curve round it is taken, and what is inside comes after that, against: turned(),
 *     floor: how far down, when that is not the pocket's own floor: something stays on that for skimmed()}
 */
export const floorOf = (p) => (p.through ? p.z - BREAK : p.z);
export function clearPath(p, o) {
  const R = o.tool / 2, d0 = R + o.fin;
  const f = fence(p, d0, R);
  const levels = [];
  let first = null;
  for (let d = d0; levels.length < 2000; d += o.step) {
    const loops = rings(p, f, d);
    if (!loops.length) break;
    first ||= loops;
    levels.push(loops.map((segs) => ({ segs: turned(segs, o), d, kids: [], late: [] })));
  }
  if (!levels.length) throw new Error('the cutter does not fit in it');
  setReached(p, d0, first);
  const room = roomIn(p, f);
  const safe = (a, b, d) => {
    const n = Math.max(1, Math.ceil(hypot(a[0] - b[0], a[1] - b[1]) / 0.02));
    for (let i = 0; i <= n; i++) { const [x, y] = [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]; if (room(x, y) < d - 1e-5 || f.blocked(x, y)) return false; }
    return true;
  };
  for (let k = levels.length - 1; k > 0; k--) {
    for (const l of levels[k]) {
      const m = at(l.segs[0], 0.5);
      const near = levels[k - 1].map((q) => ({ q, n: nearestOnLoop(q.segs, m[0], m[1]) })).filter(({ q, n }) => safe(m, n.p, q.d)).sort((a, b) => a.n.d - b.n.d)[0];
      if (!near) l.root = true;
      else if (o.enter && !l.kids.length && !o.enter(l.segs)) near.q.late.push(l);
      // a very small one in the middle is cut by the ring round it, which is better to ramp down on
      else if (l.kids.length || l.segs.reduce((n, e) => n + lengthOf(e), 0) > o.tool / 2) near.q.kids.push(l);
    }
  }
  const roots = [...levels.slice(1).flat().filter((l) => l.root), ...levels[0]];
  const moves = [], go = pen(moves);
  const zs = layersOf(o.from, o.floor ?? floorOf(p), o.deep);
  let before = o.from;                     // the metal's top in this layer
  // out of an open side the block may go on: there only what the layer above has cut is free, not all that has room
  let above = [], mark = 0;
  const free = (a, b) => {
    if (!p.open) return true;
    const L = hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / (R / 2))), F = o.flat ? o.flat / 2 : R, r = F - 0.004, x0 = Math.min(a[0], b[0]) - 2 * R, x1 = Math.max(a[0], b[0]) + 2 * R, y0 = Math.min(a[1], b[1]) - 2 * R, y1 = Math.max(a[1], b[1]) + 2 * R;
    const segs = above.filter((q) => Math.min(q[0], q[2]) < x1 && Math.max(q[0], q[2]) > x0 && Math.min(q[1], q[3]) < y1 && Math.max(q[1], q[3]) > y0);
    const cutAt = (x, y) => segs.some(([c, d, e, g]) => { const l = (e - c) ** 2 + (g - d) ** 2, t = l ? Math.max(0, Math.min(1, ((x - c) * (e - c) + (y - d) * (g - d)) / l)) : 0; return hypot(x - c - t * (e - c), y - d - t * (g - d)) < F; });
    for (let i = 0; i <= n; i++) for (let k = 0; k < 12; k++) if (!cutAt(a[0] + (b[0] - a[0]) * i / n + r * Math.cos(k * Math.PI / 6), a[1] + (b[1] - a[1]) * i / n + r * Math.sin(k * Math.PI / 6))) return false;
    return true;
  };
  const travel = (q, first) => {
    const low = first ? before + o.gap : before + SKIM;
    if (go.pos && safe(go.pos, q, d0) && (first || free(go.pos, q)) && (!first || !o.sure || [0, 0.25, 0.5, 0.75, 1].every((t) => o.sure(go.pos[0] + (q[0] - go.pos[0]) * t, go.pos[1] + (q[1] - go.pos[1]) * t)))) { const over = first ? low : before + OVER; if (Math.abs(go.z - over) > 1e-9) go.up(over); go.over(...q); if (over !== low) go.up(low); return; }
    if (go.pos) go.up(o.clear);
    go.over(...q);
    // what the pocket round it has left on its walls may reach under a cutter that just fits in: down at feed there
    if (first && o.sure && o.top > low && !o.sure(...q)) { go.up(o.top + o.gap); go.down(low); return; }
    go.up(low);
  };
  zs.forEach((z, layer) => {
    const ring = (l) => {
      // the rings inside it first; it is reached from the last of them
      l.kids.forEach((k, i) => { ring(k); if (i < l.kids.length - 1) k.done = true; });
      const segsFrom = (q) => startAt(l.segs, q.i, q.t);
      const n = go.pos && l.kids.length ? nearestOnLoop(l.segs, go.pos[0], go.pos[1]) : null;
      if (n && n.d < 1.6 * o.step + 1e-6 && Math.abs(go.z - z) < 1e-9 && safe(go.pos, n.p, l.d)) {
        go.line(n.p[0], n.p[1], 'cut');
        for (const e of segsFrom(n)) go.along(e, 'cut');
        inside(l);
        return;
      }
      const s = go.pos ? nearestOnLoop(l.segs, go.pos[0], go.pos[1]) : { i: 0, t: 0, p: at(l.segs[0], 0) };
      let segs = segsFrom(s);
      const ramp = o.enter ? o.enter(l.segs) : o.ramp;
      if (o.enter && (!ramp || (layer === 0 && o.sure && !segs.every((e) => [0, 0.5, 1].every((t) => o.sure(...at(e, t))))))) throw new Error('there is no room for it to come down in a ramp, and nothing cuts at its middle');
      travel(s.p, layer === 0);
      // down along the ring, round and round, no steeper than the ramp; over metal that may stand higher, at feed
      if (layer === 0 && o.sure && !segs.every((e) => [0, 0.5, 1].every((t) => o.sure(...at(e, t))))) { if (moves[moves.length - 1].x === undefined) moves.pop(); go.up(o.clear); go.down(before + 0.02, 'ramp'); }
      const drop = go.z - z;
      let left = drop / ramp;
      const total = segs.reduce((a, e) => a + lengthOf(e), 0);
      // hardly more than a point, twice as deep as it is round or forty times round: straight down there, slowly
      if ((left > total * 40 || drop > 2 * total) && !o.enter) { go.down(z); left = 0; }
      const zAt = () => z + left * ramp;
      for (let i = 0; left > 1e-9; i++) {
        const e = segs[i % segs.length], len = lengthOf(e);
        if (len <= left + 1e-9) { left = Math.max(0, left - len); go.along(e, 'ramp', left < 1e-9 ? z : zAt()); if (left <= 1e-9) segs = [...segs.slice((i % segs.length) + 1), ...segs.slice(0, (i % segs.length) + 1)]; } else {
          const t = left / len, k = i % segs.length;
          left = 0;
          go.along(part(e, 0, t), 'ramp', z);
          segs = [part(e, t, 1), ...segs.slice(k + 1), ...segs.slice(0, k), part(e, 0, t)];
        }
      }
      for (const e of segs) go.along(e, 'slot');
      inside(l);
    };
    /** on along a curve that is cut already, to a place on it */
    const onTo = (loop, q) => {
      if (hypot(go.pos[0] - q[0], go.pos[1] - q[1]) < 1e-6) return;
      const s = nearestOnLoop(loop, go.pos[0], go.pos[1]), way = startAt(loop, s.i, s.t), n = nearestOnLoop(way, q[0], q[1]);
      for (const e of way.slice(0, n.i)) go.along(e, 'cut');
      if (n.t > 1e-9) go.along(part(way[n.i], 0, n.t), 'cut');
    };
    /** the curves inside this one that it could not come down on: from here, now that it is down, and back */
    const inside = (l) => {
      for (const k of l.late) {
        // where the two are nearest to each other
        const at1 = k.segs.flatMap((e, i) => [0, 0.5].map((t) => { const p = at(e, t), n = nearestOnLoop(l.segs, p[0], p[1]); return { i, t, p, q: n.p, d: n.d }; })).filter((w) => safe(w.q, w.p, l.d)).sort((v, w) => v.d - w.d)[0];
        if (!at1) throw new Error('there is no way to its middle');
        onTo(l.segs, at1.q);
        go.line(at1.p[0], at1.p[1], 'slot');
        for (const e of startAt(k.segs, at1.i, at1.t)) go.along(e, 'cut');
        inside(k);
        onTo(k.segs, at1.p);
        go.line(at1.q[0], at1.q[1], 'cut');
      }
    };
    for (const l of roots) ring(l);
    if (p.open && layer < zs.length - 1) {
      above = [];
      let last = null;
      follow(moves.slice(mark), (m) => { if (m.g && m.z < z + 1e-6) { if (last) above.push([...last, m.x, m.y]); last = [m.x, m.y]; } else last = null; }, 0.05);
    }
    mark = moves.length;
    before = z;
  });
  go.up(o.clear);
  return moves;
}

/**
 * A pocket that was cleared down to o.skim over its floor, and then that floor in a light pass of its own, half the cutter's width at a time: what clears comes down in many places, and each of them would
 * stay to be seen on the floor. moves: the way that cleared it, f: what the feed of this pass is called, o: as clearPath's for the same cutter
 */
export function skimmed(p, moves, o, f = 'cut') {
  const last = clearPath(p, { ...o, sure: undefined, floor: undefined, from: floorOf(p) + o.skim, step: 0.48 * o.tool, deep: 1 });
  return [...moves, ...last.map((m) => (m.f === 'cut' || m.f === 'slot' ? { ...m, f } : m))];
}

/**
 * What a bigger cutter before this one left to it: {went(x, y): its middle was here, left(q): metal stands under this one at q, bare(q): none does for certain, not even the hair that left() takes for none,
 * runs(d): the stretches of the curves at d from the walls that have some, reach: the curves its middle went round}
 * o: {tool, fin, rough: its diameter, left: what it left on the walls, cleared: its diameter as it really went}
 */
export function leftBy(p, o) {
  const R = o.tool / 2, rest = o.left ?? o.fin;
  // the clearing went only where its curves were found: a grid can miss a small chamber
  const big = (o.cleared || Math.max(o.rough || o.tool, o.tool)) / 2;
  let found = null;
  const went = (x, y) => {
    if (p.outline) return true;
    found ||= reachedBy(p, big + rest) || { loops: rings(p, fence(p, big + rest, big), big + rest), lines: null };
    return insideOf(found, x, y);
  };
  if (!(o.rough > o.tool + 1e-6)) return { went, left: () => false, bare: () => true, runs: () => [], reach: [] };
  const R1 = o.rough / 2, f1 = fence(p, R1 + rest, R1), reach = rings(p, f1, R1 + rest), f = fence(p, R + o.fin, R);
  // metal is left under the cutter unless the whole of it is under some place the big one went
  const room1 = roomIn(p, f1);
  // (curves found place by place are drawn a hair further out: that hair is no metal to go back for)
  const hair = p.traced && p.traced.yes ? 4 * DRAWN : 1e-4, under = reach.flat().map(withBox), wide = R1 - R + hair;
  // (how far off its curves one is asked: at 0 or less none is that near, but for a place on them)
  const beside = (q, far) => { const d = room1(q[0], q[1]); return !(d < R1 + rest - 1e-6 || f1.blocked(...q) || !went(...q)) || (under.length > 0 && (far > 0 ? within(under, q[0], q[1], justOver(far)) : distance(under, q[0], q[1], 2 * wide + 1e-3) <= far)); };
  const left = (q) => !beside(q, wide), bare = (q) => beside(q, R1 - R - 3e-4);
  const runs = (d) => rings(p, f, d).flatMap((loop) => {
    // (a little longer at both ends; where these meet it goes all the way round)
    // (round a part a thin cutter needs only half of that: the spaces between teeth are open there, and it comes down clear of the metal. In a window with teeth it came down in it, slower than the way is long)
    const more = Math.min(0.04, p.outline ? o.tool / 2 : o.tool), over = p.outline ? { long: 2 * more + Math.min(0.05, 0.01 + R) / 0.4, may: o.near || o.touches || (() => true), bit: Math.min(0.02, more / 2) } : null;
    const some = runsOf(loop, (x, y) => (!o.touches || o.touches(x, y)) && left([x, y]), more, over), long = (l) => l.reduce((n, e) => n + lengthOf(e), 0);
    return some.length && some.reduce((n, r) => n + long(r.pieces), 0) > 0.95 * long(loop) ? [{ pieces: loop, closed: true }] : some;
  });
  return { went, left, bare, runs, reach };
}

/** where a cutter's middle went on a path at its lowest, as lines and arcs: all over that is gone there */
export function wentLow(path) {
  let x, y, z, low = Infinity;
  for (const m of path) if (m.g && m.z < low) low = m.z;
  const out = [];
  for (const m of path) {
    const [x1, y1, z1] = [m.x ?? x, m.y ?? y, m.z ?? z];
    if (m.g && z1 < low + 1e-6 && Math.abs(z1 - z) < 1e-9 && hypot(x1 - x, y1 - y) > 1e-7) {
      if (m.g === 1) out.push(withBox({ x0: x, y0: y, x1, y1 }));
      else {
        const a0 = Math.atan2(y - m.cy, x - m.cx), way = m.g === 3 ? 1 : -1, sw = way * ((((way * (Math.atan2(y1 - m.cy, x1 - m.cx) - a0)) % TAU) + TAU) % TAU), e = { cx: m.cx, cy: m.cy, r: hypot(x - m.cx, y - m.cy), a0, sw };
        out.push(withBox(sw < 0 ? flip(e) : e));
      }
    }
    [x, y, z] = [x1, y1, z1];
  }
  return out;
}

/**
 * Cut a pocket's walls to size, after clearPath with another (or the same) cutter: first what the bigger one
 * left in the corners, then once round each wall.
 * o: as clearPath, and rough: the diameter that cleared it, deep: a layer in the corners, pass: a layer on the wall;
 *    left: what the bigger one left on the walls, when that isn't fin; rest: only what it left, not the walls (false: only the walls);
 *    for an outline touches(x, y): whether there is anything to cut there, the tabs (trace), and within(x, y): whether the cutter
 *    has room there in the slot round the part; near(x, y): is the block there at all, so that it may go along from one place to the next; aside: so far off the wall it
 *    goes between them, where part_quicken.js can hurry it
 */
export function wallPath(p, o) {
  const R = o.tool / 2;
  const moves = [], go = pen(moves);
  const zEnd = floorOf(p), rest = o.left ?? o.fin, before1 = leftBy(p, o), { went, left, bare } = before1;
  const hold = { tabs: o.tabs, tabTop: o.tabTop, R };
  // down beside the wall: quickly where the metal is gone, else at feed from the top of it
  const enter = (q, down, slow, above = o.from + o.gap) => { const by = behind(hold, down), z = onTab(hold, down, ...q, by) ? o.tabTop : down, low = z === down && onTab(hold, down, ...q, by, by) ? o.tabTop + 0.02 : z + Math.min(0.05, 0.01 + R); if (go.pos) go.up(o.clear); go.over(...q); if (o.sure && !o.sure(...q)) go.down(z + 0.05); else go.up(slow ? Math.max(above, low, z + 0.02) : low); go.down(z); };

  // o.only: {R, reach}: a thicker cutter has made the walls to size where it gets to, and that is where its middle went. How thick is what this one still finds along a
  // way, where that one has been, or this one itself on these other ways (gone)?
  const thick = o.only ? o.only.reach.map(withBox) : [], hair = 0.02 * o.tool, spots1 = [0, 0.5, 1].flatMap((k) => Array.from({ length: k ? 24 : 1 }, (_v, i) => [k * R * Math.cos(i * TAU / 24), k * R * Math.sin(i * TAU / 24)]));
  const finds = (gone, x, y) => { let most = 0; for (const [a, b] of spots1) { const u = x + a, v = y + b; if ((o.made && o.made(u, v, 0)) || (o.stock && (u < o.stock.x0 || u > o.stock.x1 || v < o.stock.y0 || v > o.stock.y1))) continue; most = Math.max(most, Math.min(distance(gone, u, v, R + 1) - R, distance(thick, u, v, o.only.R + 1) - o.only.R)); } return most; };
  const thickest = (gone, pieces) => { let most = 0; for (const e of pieces) { const n = Math.ceil(lengthOf(e) / (0.5 * R)); for (let i = 0; i <= n; i++) most = Math.max(most, finds(gone, ...at(e, i / n))); } return most; };
  if (o.rough > o.tool + 1e-6 && o.rest !== false) {
    const runs = [], deepest = (o.rough / 2 - R) + o.step;
    // (how much a way takes at the most. One that takes next to nothing, as where a big cutter went over the spaces between the teeth of a gear, is not gone: the next one nearer to the wall takes that with it)
    const under = before1.reach.flat().map(withBox), apart = o.rough / 2 - R, takes = (pieces) => { let most = 0; for (const e of pieces) for (let i = 0, n = Math.ceil(lengthOf(e) / (0.5 * R)); i <= n; i++) most = Math.max(most, distance(under, ...at(e, i / n), apart + o.step) - apart); return most; };
    for (let d = R + o.fin + Math.floor(deepest / o.step) * o.step; d > R + o.fin - 1e-9; d -= o.step) { try { runs.push(...before1.runs(d).filter((r) => !p.outline || d < R + o.fin + 1e-9 || takes(r.pieces) > 0.1 * o.step).map((r) => ({ ...r, pieces: turned(r.pieces, o) }))); } catch { continue; } }
    // place by place, each from the top down
    const spots = [];
    for (const r of runs) {
      const m = at(r.pieces[Math.floor(r.pieces.length / 2)], 0.5);
      const s = spots.find((q) => hypot(q.m[0] - m[0], q.m[1] - m[1]) < 2 * o.rough);
      if (s) s.runs.push(r); else spots.push({ m, runs: [r] });
    }
    for (const s of spots) {
      // in a slit hardly wider than the cutter the way along one wall takes the other one's metal too, but for a few thousandths that are the last cut's. Where a little more
      // stays, that comes off afterwards in slices as deep as those of the last cut: only the first way is a slot
      const gone = [], slices = [];
      if (o.only) s.runs = s.runs.filter((r) => { const w = thickest(gone, r.pieces); if (w <= hair) return false; gone.push(...r.pieces.map(withBox)); if (gone.length === r.pieces.length || r.closed || w > 0.12 * o.tool) return true; slices.push(r); return false; });
      for (const [some, deep] of [[s.runs, o.deep], [slices, o.pass]]) for (let above = o.from + o.gap, n = 0, zs = some.length ? layersOf(o.from, zEnd, deep) : []; n < zs.length; n++) {
        const over = above, z = zs[n];
        above = z + 0.02;
        for (const r of some) {
          const q = at(r.pieces[0], 0);
          const thin = o.from - z < 0.1 && o.tool > 0.1;       // no deeper than it takes no time to go all the way at feed
          enter(q, z, thin || r.closed || o.fin < (o.left ?? 0) - 1e-6 || !bare(q), bare(q) ? undefined : over);       // nearer to the wall than the big one was, or where it left a sliver
          trace(go, r.pieces, 'cut', z, hold);
        }
      }
    }
  }

  if (o.rest) { if (go.pos) go.up(o.clear); return moves; }

  const f = fence(p, R, R);
  // (a way that only follows the open side, as round a step that goes all round the part, has no wall beside it: nothing to cut to size there)
  const found = rings(p, f, R), beside = p.open && !p.outline ? found.filter((l) => l.some((e) => [0, 0.25, 0.5, 0.75, 1].some((t) => distance(p.walls, ...at(e, t), R + 1) < R + 3e-3))) : found, walls = (beside.length ? beside : found).map((l) => turned(l, o)), side = openSide(o);
  if (!walls.length) throw new Error('the cutter does not fit in it');
  if (!p.outline) setReached(p, R, found);
  /** how well the place where a cut begins and ends is seen on this piece: 0: there is no wall, as along an open side; 1: round a sharp corner of the part, where it is only on the edge; 2: on a wall */
  const seenAt = (e) => (p.open && [0.1, 0.25, 0.5].every((t) => distance(p.walls, ...at(e, t), R + 1) > R + 3e-3) ? 0 : isArc(e) && Math.abs(e.r - R) < 1e-4 && distance(p.walls, e.cx, e.cy, R) < 1e-4 ? 1 : 2);
  const room = roomIn(p, f), free = (x, y) => room(x, y) >= R - 1e-6 && !f.blocked(x, y) && (!o.within || o.within(x, y));
  // o.stays: metal stands on the walls beside such a stretch as well, for a cut of its own: nowhere down there at rapid
  // o.arcs: both ends of such a stretch lie on a wall that is made already, or where no more than the usual stays on it. It comes to that and leaves it along a quarter circle; and quickly
  // down only where all of the cutter is clear of what the one before it left (near a sharp corner the other wall's is there, too)
  const besides = (pieces, z) => {
    const [first, last] = [pieces[0], pieces[pieces.length - 1]], clear = (e) => [0, 0.25, 0.5, 0.75, 1].every((t) => { const s = at(e, t); return free(...s) && !o.touches(...s); }) && !onTab(hold, z, ...at(e, 0), 0.02) && !onTab(hold, z, ...at(e, 1), 0.02);
    const arc = (e, t, way) => { for (const a of [0.1, 0.05, 0.025].map((v) => Math.min(v, R))) { const q = quarters(at(e, t), heading(e, t), a, side)[way]; if (clear(q)) return q; } return null; };
    return { come: arc(first, 0, 'come'), leave: arc(last, 1, 'leave') };
  };
  // (between two narrow places: up, over and down again takes as long as a way at the wall's feed of the two ends that are longer than they need be, the two quarter circles, and down at 0.4 of that feed)
  const more = Math.min(0.04, o.tool), near1 = o.only && o.near ? { long: 2 * more + Math.min(0.05, 0.01 + R) / 0.4 + Math.PI * Math.min(0.1, R), may: o.near, ...(o.aside ? { beside: (pieces) => besideWall(pieces, o.aside, side, free) } : {}) } : null;
  let before = o.from + o.gap;                 // what the layer before it left: down to there it is free
  for (const z of layersOf(o.from, zEnd, o.pass)) {
    const above = before;
    before = z + 0.02;
    for (const whole of walls) {
      let loop = whole;
      if (o.touches) {
        // stock that is to size already on some sides: only where it isn't
        const some = runsOf(whole, o.touches, more, near1);
        if (!some.length) continue;
        if (!some[0].closed) { for (const r of some) { const { come, leave } = o.arcs ? besides(r.pieces, z) : {}, q = come ? at(come, 0) : at(r.pieces[0], 0), stands = !!o.stays || o.touches(...q) || (!!o.arcs && (!come || (!o.only && room(...q) < R + rest - 1e-6))); enter(q, z, stands, above); if (come) go.along(come, 'wall'); trace(go, r.pieces, 'wall', z, hold); if (leave) go.along(leave, 'wall'); } continue; }
        loop = some[0].pieces;
      }
      // start where there is room to come on and off the wall along a quarter circle: where nobody sees it, or else on a long piece
      // (round a corner right where that begins, after the longest side: so the way on and off lies along that side, where there is room)
      const order = loop.map((e, i) => { const seen = seenAt(e); return { e, i, seen, long: lengthOf(seen === 1 ? loop[(i + loop.length - 1) % loop.length] : e) }; }).sort((a, b) => a.seen - b.seen || b.long - a.long).slice(0, 12)
        .flatMap(({ e, i, seen }) => (seen === 1 ? [0.02, 0.25, 0.5] : [0.5, 0.25, 0.1]).map((t) => ({ e, i, t }))).filter(({ e, t }) => !onTab(hold, z, ...at(e, t), 0.2));
      let on = null;
      for (const a of [0.1, 0.05, 0.025].map((v) => Math.min(v, R))) {
        for (const { e, i, t: t1 } of order) {
          const { come } = quarters(at(e, t1), heading(e, t1), a, side), can = (arc, way) => [0, 0.25, 0.5, 0.75].every((t) => free(...at(arc, way ? 1 - t : t)));
          if (!can(come, 0)) continue;
          const { way, end, h } = lapped(loop, i, t1, o.tool), { leave } = quarters(end, h, a, side);
          if (can(leave, 1)) { on = { way, come, leave }; break; }
        }
        if (on) break;
      }
      // no room for that (a slot hardly wider than the cutter): straight onto the wall from where it is cleared
      let from = null;
      if (!on) for (const { e, i, t } of order) {
        const s = at(e, t), h = heading(e, t);
        const a = [0.03, 0.02, 0.0125, o.fin].find((v) => { const p = [s[0] - side * h[1] * v, s[1] + side * h[0] * v]; return room(...p) >= R + o.fin - 1e-6 && !f.blocked(...p) && (!o.within || o.within(...p)); });
        if (a) { from = { ...lapped(loop, i, t, o.tool), a, p: [s[0] - side * h[1] * a, s[1] + side * h[0] * a], s }; break; }
      }
      const start = on ? at(on.come, 0) : from ? from.p : at(loop[0], 0);
      const same = go.pos && hypot(go.pos[0] - start[0], go.pos[1] - start[1]) < 0.25 && Math.abs(go.z - z) < 1e-9;
      if (same && walls.length === 1) go.line(start[0], start[1], 'wall'); else { const stands = left(start) || !went(...start); enter(start, z, stands || room(...start) < R + rest - 1e-6, stands ? above : undefined); }
      if (on) go.along(on.come, 'wall');
      if (from) go.line(from.s[0], from.s[1], 'wall');
      trace(go, on || from ? (on || from).way : loop, 'wall', z, hold);
      if (on) go.along(on.leave, 'wall');
      // (and straight off it again: not up along a wall that is made)
      if (from) { const { end, h, a } = from, q = [end[0] - side * h[1] * a, end[1] + side * h[0] * a]; if (room(...q) >= R + o.fin - 1e-6 && !f.blocked(...q) && (!o.within || o.within(...q))) go.line(...q, 'wall'); }
    }
  }
  go.up(o.clear);
  return moves;
}

/** Follow a path in short steps: visit({x, y, z, g, f, line}) */
export const follow = (moves, visit, step = 0.02) => steps(moves, (x, y, z, g, f, line) => visit({ x, y, z, g, f, line }), step);
/** the same with plain numbers, for what goes over millions of them: go(x, y, z, g, f, line) */
export function steps(moves, go, step = 0.02) {
  let x = null, y = null, z = null;
  moves.forEach((m, line) => {
    const tx = m.x ?? x, ty = m.y ?? y, tz = m.z ?? z;
    if (x === null || z === null || m.g === 0) { if (tx !== null && tz !== null) { const n = x === null || z === null ? 1 : Math.max(1, Math.ceil(hypot3(tx - x, ty - y, tz - z) / step)); for (let i = 1; i <= n; i++) go(x === null ? tx : x + (tx - x) * i / n, y === null ? ty : y + (ty - y) * i / n, z === null ? tz : z + (tz - z) * i / n, 0, undefined, line); } } else if (m.g === 1) {
      const n = Math.max(1, Math.ceil(hypot3(tx - x, ty - y, tz - z) / step));
      for (let i = 1; i <= n; i++) go(x + (tx - x) * i / n, y + (ty - y) * i / n, z + (tz - z) * i / n, 1, m.f, line);
    } else {
      const r = hypot(x - m.cx, y - m.cy), a = Math.atan2(y - m.cy, x - m.cx);
      let w = Math.atan2(ty - m.cy, tx - m.cx) - a;
      if (m.g === 3) { while (w <= 1e-9) w += TAU; } else while (w >= -1e-9) w -= TAU;
      const n = Math.max(2, Math.ceil(Math.abs(w) * r / step));
      for (let i = 1; i <= n; i++) go(m.cx + r * Math.cos(a + w * i / n), m.cy + r * Math.sin(a + w * i / n), z + (tz - z) * i / n, m.g, m.f, line);
    }
    x = tx; y = ty; z = tz;
  });
}

/** a last look at a finished path: throws when the cutter would touch what has to stay (by: how far it would go in). -> the path */
export function checkPath(p, moves, tool, from) {
  const low = floorOf(p);
  // against the outlines, and apart from them against the part's height all round under the cutter
  const r = tool / 2 - 1.5 * (p.cell || 0), rim = r > 0 ? Array.from({ length: 16 }, (_v, i) => [r * Math.cos(i * TAU / 16), r * Math.sin(i * TAU / 16)]) : [];
  const held = (p.walls || []).filter((w) => w.clamp), near = p.traced && p.traced.yes ? (x, y) => (held.length ? Math.min(distance(held, x, y), p.near(x, y, tool / 2)) : p.near(x, y, tool / 2)) : (x, y) => distance(p.walls, x, y);
  // the same way again a layer deeper has been looked at
  // (with a tiny cutter these are millions, and most of the work there is: then one is looked up as slowly as a hundred squares of a map are looked at)
  let looks = 0;
  const seen = new Set(), known = (x, y) => { looks += seen.size < 1e5 ? 20 : 130; const k = (Math.round(x * 1e5) + 33554432) * 134217728 + Math.round(y * 1e5) + 33554432; if (seen.has(k)) return true; seen.add(k); return false; };
  steps(moves, (x, y, z) => {
    if (z < low - 1e-6) throw new Error('its path went below the floor');
    if (!(z < from) || known(x, y)) return;
    if (p.free) for (const q of rim) if (!p.free(x + q[0], y + q[1])) throw new Error('its path went over the part');
    const gap = near(x, y);
    if (gap < tool / 2 - 2e-4 || p.blocked(x, y)) throw Object.assign(new Error('its path touched a wall'), { by: tool / 2 - gap });
  });
  spend(looks);
  return moves;
}

/** how much a cutter leaves on a pocket's walls where it can't go through between two of them: the most of it, straight off the wall. The rounds of its corners aside, which are said by their radius */
export function ridgeLeft(p, tool) {
  const R = tool / 2, edge = rings(p, fence(p, R, R), R).flat().map(withBox);
  let most = 0;
  for (const w of p.walls) {
    if (w.clamp || w.seam) continue;
    const n = Math.max(2, Math.ceil(lengthOf(w) / Math.min(0.04, 0.15 * tool)));
    for (let i = 1; i < n; i++) { const [x, y] = at(w, i / n); most = Math.max(most, distance(edge, x, y) - R); }
  }
  return most;
}

/** how much of a pocket's floor a cutter can't get to, as an area */
export function outOfReach(p, tool) {
  const R = tool / 2, f = fence(p, R, R), g = p.grid;
  const edge = rings(p, f, R).flat().map(withBox), room = roomIn(p, f);
  let n = 0;
  const every = p.count > 20000 ? 2 : 1;
  for (let j = 0; j < g.ny; j += every) {
    for (let i = 0; i < g.nx; i += every) {
      if (!p.cells[j * g.nx + i]) continue;
      const x = g.X0 + (i + 0.5) * g.cx, y = g.Y0 + (j + 0.5) * g.cy;
      if (room(x, y) < R && distance(edge, x, y) > R + g.cx) n += every * every;
    }
  }
  return n * g.cx * g.cy;
}
