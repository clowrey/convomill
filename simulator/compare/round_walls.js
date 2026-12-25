// round_walls.js - the part is drawn with flat pieces, and a wall with a big round, as under the bow of a drawer pull, then stands as much as 0.004 in beside where it really is:
// hollow walls stand out of the metal in the middle of each piece, the others stay behind. A cut along the true round is neither too deep nor is metal left on there. Which cells
// those are is worked out from how much the wall turns from one piece to the next: only what lies between a piece and its round, nothing further in. For COMPARE and the card
// (part_view.js, compareHeights() in part_geom.js). No page and no GPU here (tested with node --test). Lengths are inches.
const LEAST = 1e-4, TURN = 0.6, LEANS = 2;          // less than this beside its place is nothing; a corner is no round; what leans further than this is a floor
const known = new WeakMap();

/** The pieces of round walls, upright or steep: [{a, b: its ends from above, n: which way is away from the metal, off: how far the true wall is from its middle, above 0: behind it (a hollow
 *  wall), below 0: in front of it}]. placed: placePart()'s */
export function roundWalls(placed) {
  const { mesh, index, faces } = placed;
  if (!known.has(mesh)) known.set(mesh, faces ? walls(mesh, index, faces) : []);
  return known.get(mesh);
}
function walls(mesh, index, faces) {
  const out = [];
  let t0 = 0;
  for (const f of faces) {
    const from = t0;
    t0 += f.t;
    if (f.type === 'PLANE') continue;
    const mine = new Map(), ends = new Map(), key = (p) => `${Math.round(p[0] * 1e5)} ${Math.round(p[1] * 1e5)}`;
    for (let t = from; t < t0; t++) {
      const p = [0, 1, 2].map((k) => index[t * 3 + k] * 7).map((o) => [mesh[o], mesh[o + 1], mesh[o + 2]]), u = p[1].map((v, k) => v - p[0][k]), w = p[2].map((v, k) => v - p[0][k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], flat = Math.hypot(n[0], n[1]);
      if (!(flat > 1e-12) || Math.abs(n[2]) > LEANS * flat) continue;
      // (an upright one: its width. One that leans, as in the rounded edge over such a wall, which is divided at other places than the wall is: its level edges)
      const long = ([q, r]) => Math.hypot(q[0] - r[0], q[1] - r[1]), all = [[0, 1], [1, 2], [2, 0]].map(([i, j]) => [p[i], p[j]]);
      for (const [a, b] of Math.abs(n[2]) > 0.02 * flat ? all.filter(([q, r]) => Math.abs(q[2] - r[2]) < 1e-5) : [all.reduce((q, r) => (long(r) > long(q) ? r : q))]) {
        const id = [key(a), key(b)].sort().join();
        if (mine.has(id) || key(a) === key(b)) continue;
        const s = { a: [a[0], a[1]], b: [b[0], b[1]], n: [n[0] / flat, n[1] / flat] };
        mine.set(id, s);
        for (const k of [key(a), key(b)]) ends.set(k, [...(ends.get(k) || []), s]);
      }
    }
    for (const s of mine.values()) {
      const turns = [];
      for (const p of [s.a, s.b]) for (const q of ends.get(key(p))) {
        const turn = Math.acos(Math.max(-1, Math.min(1, s.n[0] * q.n[0] + s.n[1] * q.n[1])));
        // (the piece beside a hollow one leans over to where this one looks)
        if (q !== s && turn > 1e-6 && turn < TURN) turns.push(Math.sign((q.a[0] + q.b[0] - s.a[0] - s.b[0]) * s.n[0] + (q.a[1] + q.b[1] - s.a[1] - s.b[1]) * s.n[1]) * turn);
      }
      if (!turns.length) continue;
      const off = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) / 2 * Math.tan(turns.reduce((m, v) => m + v, 0) / turns.length / 4);
      if (Math.abs(off) > LEAST) out.push({ ...s, off });
    }
  }
  return out;
}

/**
 * What may be cut, and what may stand, between the pieces of a round wall and the wall itself. f: {lo, span, w, h, z}: the part's heights as they are drawn; floors: how deep each cell may
 * be cut (threadFloors()), which gets those behind a hollow wall; near: [cells to each side, along X and Y] a wall may be off in any case; places: where the part is, of several
 * -> tops: how high each cell may stand, in front of the others, or null: nowhere more than the part
 */
export function trueWalls(placed, f, floors, near, places = [[0, 0]]) {
  const { lo, span, w, h, z } = f, cx = span[0] / w, cy = span[1] / h;
  let tops = null;
  for (const { a, b, n, off } of roundWalls(placed)) for (const [px, py] of places) {
    const [ax, ay] = [a[0] + px - lo[0], a[1] + py - lo[1]], [dx, dy] = [b[0] - a[0], b[1] - a[1]], l2 = dx * dx + dy * dy, way = off > 0 ? 1 : -1;
    // (seen across the wall: how far a cell reaches, and how far the look around each cell does)
    const cell = Math.abs(n[0]) * cx + Math.abs(n[1]) * cy, more = Math.abs(n[0]) * near[0] * cx + Math.abs(n[1]) * near[1] * cy, room = Math.abs(off) + more + cell, past = Math.hypot(cx, cy) / Math.sqrt(l2);
    for (let j = Math.max(0, Math.floor((Math.min(ay, ay + dy) - room) / cy)); j <= Math.min(h - 1, Math.floor((Math.max(ay, ay + dy) + room) / cy)); j++) for (let i = Math.max(0, Math.floor((Math.min(ax, ax + dx) - room) / cx)); i <= Math.min(w - 1, Math.floor((Math.max(ax, ax + dx) + room) / cx)); i++) {
      const x = (i + 0.5) * cx - ax, y = (j + 0.5) * cy - ay, u = (x * dx + y * dy) / l2;
      // (behind a hollow wall there is a gap between one piece and the next)
      if (u < -past || u > 1 + past) continue;
      const deep = -(x * n[0] + y * n[1]) * way, wide = Math.max(0, Math.abs(off) * 4 * u * (1 - u));
      if (deep < -cell || deep > wide + more) continue;
      // what is on the other side of the wall as it is drawn: from there on it may go on to the true wall
      const step = (deep + 1.5 * cell) * way, i1 = Math.floor(((i + 0.5) * cx + n[0] * step) / cx), j1 = Math.floor(((j + 0.5) * cy + n[1] * step) / cy), c = j * w + i;
      const there = i1 < 0 || j1 < 0 || i1 >= w || j1 >= h ? -Infinity : z[j1 * w + i1];
      if (way > 0) { if (there < z[c]) floors[c] = Math.min(floors[c], there); } else if (there > z[c]) { tops ||= new Float32Array(w * h).fill(-Infinity); tops[c] = Math.max(tops[c], there); }
    }
  }
  return tops;
}
