// part_outline.js - round the outside of a part: what is cut away between it and its stock, how deep, and
// the paths. Lengths are inches in the setup's program coordinates. No page and no GPU here.
//
// Seen from above the cutter's centre runs on curves at a distance from the part. Stock little bigger than the
// part is cut away from outside in: every cut comes in from the air. Out of a big block a slot is cut round the
// part's box first, and the rest (corners, notches) from that slot in.
import { at, lengthOf, heading, isArc, withBox, distance, nearestOn, startAt, joinUp, flip, traceLoops, offsetLoops } from '../pockets/part_offset.js';
import { viewOf, nearShadow, plainWalls, rings, runsOf, trace, onTab, behind, around, pen, turned, openSide, layersOf, tightest, tightestCurve, narrowest, rectangle, SKIM } from '../pockets/part_pockets.js';
import { hypot } from '../length.js';

const NEAR = 2e-4;
const TAU = 2 * Math.PI;
const HOLD = 1e-3;                 // the cutter is off the stock when it is this close to only touching it
/** how far a point is outside a box */
export const outOf = (b, x, y) => hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));

/**
 * The part's outside as a setup sees it: {walls, blocked(x, y), outside(x, y), box, corner, rect, bare, sides}
 *   bare: the area inside the part's box that is not part; corner, rect: as a pocket's
 *   sides: where the part touches its box, for tabs: [{nx, ny, from, to, at(s) -> [x, y]}]
 */
export function findOutline(res, setup) {
  const v = viewOf(res, setup);
  const { X0, Y0, X1, Y1, nx, ny, cx, cy, cellAt, height } = v;
  const free = (c) => height[c] <= v.bottom + NEAR;
  const mine = new Uint8Array(nx * ny), cells = [];
  const add = (c) => { if (!mine[c] && free(c)) { mine[c] = 1; cells.push(c); } };
  for (let i = 0; i < nx; i++) { add(i); add((ny - 1) * nx + i); }
  for (let j = 0; j < ny; j++) { add(j * nx); add(j * nx + nx - 1); }
  for (let n = 0; n < cells.length; n++) {
    const c = cells[n], i = c % nx, j = (c - i) / nx;
    if (i > 0) add(c - 1); if (i < nx - 1) add(c + 1); if (j > 0) add(c - nx); if (j < ny - 1) add(c + nx);
  }
  const inBox = (x, y) => x > X0 && x < X1 && y > Y0 && y < Y1;
  const nearby = (x, y) => {
    if (x < X0 + cx / 2 || x > X1 - cx / 2 || y < Y0 + cy / 2 || y > Y1 - cy / 2) return true;
    const i = Math.floor((x - X0) / cx), j = Math.floor((y - Y0) / cy);
    for (let b = Math.max(0, j - 2); b <= Math.min(ny - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(nx - 1, i + 2); a++) if (mine[b * nx + a]) return true;
    return false;
  };
  const stands = v.standsOver(v.bottom), step = Math.max(cx, cy) / 4;
  const near = v.busy(v.bottom) ? [] : plainWalls(v.wallsOver(v.bottom), (x, y) => inBox(x, y) && stands(x, y), step).filter((w) => { const n = Math.min(400, Math.ceil(lengthOf(w) / cx) + 1); for (let i = 0; i <= n; i++) if (nearby(...at(w, i / n))) return true; return false; }).map(withBox);
  // of all the outlines at all heights only what is seen from outside, and no piece that lies on a longer one
  // (a slanted face's outline touches the outside at an end only where it runs out over it)
  const seen = near.filter((w) => [0.02, 0.25, 0.5, 0.75, 0.98].filter((t) => {
    const [x, y] = at(w, t), [hx, hy] = heading(w, t);
    return [step, -step].some((s) => { const [a, b] = [x - hy * s, y + hx * s]; return !inBox(a, b) || !stands(a, b); });
  }).length > (w.slant ? 3 : 0)).sort((a, b) => !!a.slant - !!b.slant || lengthOf(b) - lengthOf(a));
  const walls = [];
  // (thousands of them: its shadow is the outline. But a wheel with many teeth has thousands that lie on some hundred others)
  for (const w of seen.length < 6000 ? seen : []) if (seen.length >= 1500 && walls.length > 800) { walls.length = 0; break; } else if (!walls.some((q) => [0, 0.25, 0.5, 0.75, 1].every((t) => nearestOn(q, ...at(w, t)).d < (w.slant ? 1.5 * step : 1e-6)))) walls.push(w);
  walls.splice(0, walls.length, ...joinUp(walls));
  const blocked = (x, y) => {
    if (!inBox(x, y)) return false;
    if (distance(walls, x, y) > 2 * Math.max(cx, cy)) return !mine[cellAt(x, y)];
    return stands(x, y);
  };
  // where the part is widest somewhere on a rounded side there is no edge there: the pieces of outlines at some heights
  // do not meet, or lie inside of its widest place. Then its shadow is the outline
  let shadow = false;
  if (!walls.length || walls.some((w) => w.slant) || v.faces.some((f) => f.type !== 'PLANE' && !v.isUp.get(f.index) && f.hi - f.lo > NEAR)) {
    const shade = traceLoops(v, (i, j) => !mine[j * nx + i], (x, y) => inBox(x, y) && stands(x, y)).flat().map((e) => withBox(isArc(e) && e.sw < 0 ? flip(e) : e));
    // (a round face is measured on flat pieces, a little inside of it)
    const off = () => shade.some((e) => { const n = Math.min(60, Math.ceil(lengthOf(e) / 0.03) + 1); for (let i = 0; i <= n; i++) if (distance(walls, ...at(e, i / n)) > 4e-3) return true; return false; });
    // (loose ends can still be as good: what counts is whether there is a way round them)
    const loose = () => walls.some((w) => w.slant) && !closed(walls) && (walls.length > 150 || [0.13, 0.26].some((d) => offsetLoops(walls, d, blocked).broken));
    if (shade.length && (!walls.length || off() || loose())) { walls.splice(0, walls.length, ...shade); shadow = true; }
  }
  const box = { x0: X0, y0: Y0, x1: X1, y1: Y1 };
  const p = { outline: true, shadow, near: nearShadow(res, v, v.bottom, (x, y) => inBox(x, y) && stands(x, y)), traced: { yes: false }, walls, blocked, solid: (x, y, known) => inBox(x, y) && (known === undefined ? stands(x, y) : known), raster: stands.raster, outside: (x, y) => !inBox(x, y) || !!mine[cellAt(x, y)], box, bare: cells.length * cx * cy };
  p.corner = Math.min(tightest(p), tightestCurve(p));
  p.narrow = narrowest(p).narrow;
  p.free = p.outside;
  p.cell = Math.max(cx, cy);
  p.rect = rectangle(walls, box);

  p.sides = [[0, -1, Y0], [1, 0, X1], [0, 1, Y1], [-1, 0, X0]].map(([a, b, edge]) => {
    const along = a ? 1 : 0, runs = [];
    let point = null;
    for (const w of walls) {
      if (isArc(w)) {
        const s = a ? w.cx + a * w.r : w.cy + b * w.r;
        if (Math.abs(s - edge) < NEAR) {
          const t = ((Math.atan2(b, a) - w.a0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
          if (t <= w.sw + 1e-6) point = along ? w.cy : w.cx;
        }
      } else if (Math.abs((a ? w.x0 : w.y0) - edge) < NEAR && Math.abs((a ? w.x1 : w.y1) - edge) < NEAR) runs.push(along ? [w.y0, w.y1] : [w.x0, w.x1]);
    }
    const long = runs.map(([s, t]) => [Math.min(s, t), Math.max(s, t)]).sort((s, t) => (t[1] - t[0]) - (s[1] - s[0]));
    const kept = [];
    for (const r of long) if (!kept.some((q) => r[0] < q[1] - 1e-6 && r[1] > q[0] + 1e-6)) kept.push(r);
    // a rounded or pointed side touches its box somewhere on a short piece
    if (shadow && !kept.length && point === null) { let least = 2e-3; for (const w of walls) for (let i = 0; i <= 8; i++) { const q = at(w, i / 8), d = Math.abs((a ? q[0] : q[1]) - edge); if (d < least) { least = d; point = along ? q[1] : q[0]; } } }
    return { nx: a, ny: b, runs: kept, point, at: (s) => (along ? [edge, s] : [s, edge]) };
  });
  return p;
}

/** every end of these walls has another one's at it */
function closed(walls, gap = 1.2e-4) {
  const ends = walls.flatMap((w, k) => (isArc(w) && Math.abs(w.sw) > TAU - 1e-6 ? [] : [0, 1].map((t) => ({ k, p: at(w, t) }))));
  return ends.every((e) => ends.some((q) => q !== e && hypot(e.p[0] - q.p[0], e.p[1] - q.p[1]) < gap));
}

/** Do tabs on all four sides leave a cutter of radius R a place to come down beside them? A small part has them on two sides
 *  that face each other: 0 the left and right ones, 1 front and back; null: all four */
export function tabPair(box, width, R) {
  const [w, h] = [box.x1 - box.x0, box.y1 - box.y0];
  return 0.4 * Math.max(w, h) > width / 2 + R + 0.2 ? null : h >= w - 1e-6 ? 0 : 1;
}
/** tabs to hold the part in its stock: in the middle of each side, more on long ones. pair: only on two of the sides (tabPair()) */
export function tabsOf(p, width = 0.25, pair = null) {
  const out = [];
  for (const s of p.sides) {
    if (pair !== null && !s.nx !== !!pair) continue;
    const put = (v) => { const [x, y] = s.at(v); out.push({ x, y, nx: s.nx, ny: s.ny, half: width / 2 }); };
    const long = s.runs.filter(([a, b]) => b - a > 3 * width);
    for (const [a, b] of long) { const n = Math.max(1, Math.round((b - a) / 5)); for (let i = 0; i < n; i++) put(a + (b - a) * (i + 0.5) / n); }
    if (!long.length) { if (s.point !== null) put(s.point); else if (s.runs.length) put((s.runs[0][0] + s.runs[0][1]) / 2); }
  }
  return out;
}

/** the widest place between the part and the edge of box q, as a distance from the part's walls */
export function farthest(p, q) {
  let far = 0;
  const n = 90;
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = q.x0 + (q.x1 - q.x0) * i / n, y = q.y0 + (q.y1 - q.y0) * j / n;
      if (x > p.box.x0 && x < p.box.x1 && y > p.box.y0 && y < p.box.y1 && !p.bare) continue;
      if (p.outside(x, y) && !p.blocked(x, y)) far = Math.max(far, distance(p.walls, x, y));
    }
  }
  return far;
}

/**
 * Cut away what is round the part, leaving fin on it.
 * o: {tool: diameter, fin, step: stepover, deep: a layer from the side, lane: a layer of a slot, ramp, from: the
 *     stock's top, gap, clear, stock: {x0, y0, x1, y1}, made(x, y, r): is all of a circle of radius r there where a bore has been made, frame: cut a slot round the part's box first, tabs, tabTop, against: turned()}
 */
export function outlinePath(p, o) {
  const R = o.tool / 2, d0 = R + o.fin, side = openSide(o);
  const moves = [], go = pen(moves);
  const hold = { tabs: o.tabs, tabTop: o.tabTop, R, ramp: o.ramp };
  const touching = (q) => (x, y) => outOf(q, x, y) < R - HOLD;
  // metal: something stands there still, down from this height
  const enter = (q, z, metal = z) => {
    if (go.pos) go.up(o.clear);
    go.over(...q);
    const by = behind(hold, z), up = onTab(hold, z, ...q, by), low = up ? o.tabTop : z;
    go.up(Math.max(metal, up || onTab(hold, z, ...q, by, by) ? o.tabTop : z));      // (round a corner from a tab its slope may still stand)
    // over a tab down to its top, too: trace() goes on from there. Left higher it would come down a long ramp, and all that is under that ramp would stay
    if (go.z > low + 1e-9) go.down(low);
  };
  // where to begin on a closed curve: on its longest pieces, clear of the tabs
  const places = (l, z) => l.map((e, i) => ({ e, i })).sort((a, b) => lengthOf(b.e) - lengthOf(a.e)).flatMap(({ e, i }) => [0.5, 0.25, 0.1].map((t) => ({ e, i, t }))).filter(({ e, t }) => !onTab(hold, z, ...at(e, t), 0.2));
  const total = (l) => l.reduce((s, e) => s + lengthOf(e), 0);

  let rest = o.stock;
  if (o.frame) {
    // a slot round the box, wider than the cutter so the chips get out and the next cuts can start in it
    const b = p.box;
    const lines = [[b.x0, b.y0, b.x1, b.y0], [b.x1, b.y0, b.x1, b.y1], [b.x1, b.y1, b.x0, b.y1], [b.x0, b.y1, b.x0, b.y0]].map(([x0, y0, x1, y1]) => withBox({ x0, y0, x1, y1 }));
    const block = { outline: true, walls: lines, blocked: (x, y) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1, outside: () => true };
    let before = o.from;
    for (const z of layersOf(o.from, p.z, o.lane)) {
      [d0 + 0.4 * o.tool, d0].forEach((d, k) => {
        for (const loop of rings(block, block, d)) {
          for (const r of runsOf(turned(loop, o), touching(o.stock), 0.04)) {
            if (!r.closed) { const s = at(r.pieces[0], 0); enter(s, z, touching(o.stock)(...s) ? before + (before === o.from ? o.gap : 0.02) : z); trace(go, r.pieces, k ? 'cut' : 'slot', z, hold); continue; }
            // the first goes down a ramp; the second starts beside it, where the first has been
            const [begin] = places(r.pieces, p.z);
            if (!begin) throw new Error('there is no place to start round it');
            const turn = startAt(r.pieces, begin.i, begin.t), s = at(turn[0], 0);
            if (k === 0) {
              const low = before === o.from ? before + o.gap : before + SKIM;
              if (go.pos && hypot(go.pos[0] - s[0], go.pos[1] - s[1]) < 1e-6) go.up(low); else enter(s, low);
              trace(go, around(turn, (go.z - z) / o.ramp + total(turn)), 'slot', z, hold);
            } else {
              const h = heading(turn[0], 0), q = [s[0] - side * h[1] * 0.4 * o.tool, s[1] + side * h[0] * 0.4 * o.tool];
              enter(q, z);
              go.line(s[0], s[1], 'cut');
              trace(go, turn, 'cut', z, hold);
            }
          }
        }
      });
      before = z;
    }
    rest = { x0: b.x0 - o.fin, y0: b.y0 - o.fin, x1: b.x1 + o.fin, y1: b.y1 + o.fin };
  }

  const far = farthest(p, rest);
  const K = Math.max(0, Math.ceil((far - o.step - d0 + R) / o.step - 1e-6));
  if (K > 3000) throw new Error('there is far too much round it');
  const near = touching(rest), on = (x, y) => near(x, y) && !(o.made && o.made(x, y, R)), levels = [];
  // beside the part's box: is the whole cutter in the slot there? A small one can stand half in the block
  const open = (q) => !on(...q) && (!o.frame || outOf(p.box, ...q) + R <= 1.4 * o.tool + o.fin + 1e-6);
  if (far > o.fin + 1e-6) {
    for (let k = K; k >= 0; k--) levels.push(rings(p, p, d0 + k * o.step).flatMap((loop) => runsOf(turned(loop, o), on, 0.04)));
  }
  if (levels.some((l) => l.length)) {
    let above = o.from + o.gap;
    let before = o.from;
    for (const z of layersOf(o.from, p.z, o.deep)) {
      levels.forEach((level, k) => {
        for (const r of level) {
          if (!r.closed) { const s = at(r.pieces[0], 0); enter(s, z, open(s) ? z : above); trace(go, r.pieces, 'cut', z, hold); continue; }
          // all the way round: in from the place the cut before it went, or from the air
          const away = o.step + (k ? 0 : 0.02);
          const starts = places(r.pieces, z).map(({ e, i, t }) => {
            const s = at(e, t), h = heading(e, t);
            return { i, t, s, q: [s[0] - side * h[1] * away, s[1] + side * h[0] * away] };
          });
          const good = starts.find(({ q }) => !p.blocked(...q) && distance(p.walls, ...q) > d0 + (K - k) * o.step + away - 1e-3 && (k || !on(...q)));
          if (!good) {
            // a bay that is narrower at its mouth than further in: no way leads there, so down a ramp along the curve, no deeper at once than in a slot
            if (!starts.length) throw new Error('there is no place to start round it');
            const turn = startAt(r.pieces, starts[0].i, starts[0].t), [x, y] = starts[0].s;
            let high = before;
            for (const low of layersOf(before, z, o.lane)) {
              enter([x, y], high === o.from ? high + o.gap : high + SKIM);
              trace(go, around(turn, (go.z - low) / o.ramp + total(turn)), 'slot', low, hold);
              high = low;
            }
            continue;
          }
          enter(good.q, z, k || open(good.q) ? z : above);
          go.line(good.s[0], good.s[1], 'cut');
          trace(go, startAt(r.pieces, good.i, good.t), 'cut', z, hold);
        }
      });
      above = z + 0.02;
      before = z;
    }
  }
  if (go.pos) go.up(o.clear);
  return moves;
}
