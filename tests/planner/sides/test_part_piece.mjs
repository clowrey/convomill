// The two sides of a piece together (planner/sides/part_piece.js): what the first one leaves standing, what of that the other side
// is good for, a second program that reckons with it, and what is left after both.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../../planner/part_make.js';
import { placePart } from '../../../planner/part_geom.js';
import { skinOf } from '../../../planner/holes/part_holes.js';
import { chamfersOfSetup } from '../../../planner/edges/part_chamfer.js';
import { stockIn, turnBetween, planPart, cleanCam } from '../../../planner/part_program.js';
import { pieceLeft } from '../../../page/part/part_sizes.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { onlyCorners } from '../../../planner/read-files/step_design.js';
import { stillStands, heldRound, fromBelow, cellsOf, afterBoth } from '../../../planner/sides/part_piece.js';

const near = (a, b, e = 1e-3) => Math.abs(a - b) < e;
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [25, 0.266, '[DRILL 118] H'], [26, 0.25, '1/4-20 tap'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));

// ---- a piece 4 x 3 x 1 as its first side left it, in cells of 0.05: a window 1 x 1 not cut, one cut, a notch at the edge not cut
const W = 80, H = 60, C = 0.05;
const grid = (f) => Float32Array.from({ length: W * H }, (_v, c) => f((c % W + 0.5) * C, (Math.floor(c / W) + 0.5) * C));
const inBox = (x, y, [x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1;
const WIN = [0.5, 0.5, 1.5, 1.5], CUT = [2, 0.5, 3, 1.5], NOTCH = [1, 2.5, 3, 3];
const open = (x, y) => inBox(x, y, WIN) || inBox(x, y, CUT) || inBox(x, y, NOTCH);
const turn = { rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 3, -1] };          // turned over front to back
const pieceOf = (f) => ({ lo: [0, 0, -1.25], span: [4, 3, 1.25], w: W, h: H, z: grid(f), bottom: -1, ...turn });
const seen = { nx: W, ny: H, cx: C, cy: C, X0: 0, Y0: 0, height: grid((x, y) => (open(x, 3 - y) ? -Infinity : 0)) };

test('what the first side did not cut right through still stands there; corners and what is gone do not count', () => {
  const s = stillStands(pieceOf((x, y) => (inBox(x, y, CUT) ? -1.25 : 0)), seen, 0);
  const at = (x, y) => s.under[Math.floor((3 - y) / C) * W + Math.floor(x / C)];
  assert.ok(near(at(1, 1), -1) && at(2.5, 1) === Infinity && near(at(2, 2.75), -1) && at(0.2, 0.2) === Infinity);
  assert.equal(s.outside, 1);
  // partly cut: what stands begins higher up as this side sees it
  const half = stillStands(pieceOf((x, y) => (inBox(x, y, CUT) || inBox(x, y, NOTCH) ? -1.25 : inBox(x, y, WIN) ? -0.7 : 0)), seen, 0);
  assert.ok(near(half.under[Math.floor(2 / C) * W + Math.floor(1 / C)], -0.3));
  assert.equal(half.outside, 0);
  // a round cutter's radius in the window's corners, and tabs in the notch
  const r = 0.25, corner = (x, y) => { if (!inBox(x, y, WIN)) return false; const [a, b] = [Math.min(x - 0.5, 1.5 - x), Math.min(y - 0.5, 1.5 - y)]; return a < r && b < r && Math.hypot(r - a, r - b) > r; };
  assert.ok(stillStands(pieceOf((x, y) => (corner(x, y) ? 0 : inBox(x, y, [1.9, 2.5, 2.2, 3]) ? -0.94 : open(x, y) ? -1.25 : 0)), seen, 0) === null);
  // what the jaws had stands all along the notch; in its sharp corners a radius stands further down: that does not count, a place of some width does
  const skirt = (more) => stillStands(pieceOf((x, y) => (inBox(x, y, NOTCH) ? (more(x, y) ? 0 : -0.8) : open(x, y) ? -1.25 : 0)), seen, 0), round = (x, y) => y < 2.7 && (x < 1.2 || x > 2.8);
  assert.ok(near(skirt(() => false).low, -0.2) && near(skirt(round).low, -0.2) && near(skirt((x) => x > 2).low, -1));
});

test('a piece is free of its block only when that is cut all the way round it', () => {
  const box = { min: [0.5, 0.5, -1], max: [3.5, 2.5, 0] }, block = { min: [0, 0, -1], max: [4, 3, 0] };
  const slot = (x, y) => !inBox(x, y, [0.5, 0.5, 3.5, 2.5]) && inBox(x, y, [0.2, 0.2, 3.8, 2.8]);
  const own = (f) => ({ lo: [0, 0, -1.25], span: [4, 3, 1.25], w: W, h: H, z: grid(f), bottom: -1 });
  assert.equal(heldRound(own((x, y) => (slot(x, y) ? -1.25 : 0)), box, block).share, 0);
  assert.equal(heldRound(own((x, y) => (slot(x, y) ? (x > 1.9 && x < 2.1 ? -0.94 : -1.25) : 0)), box, block).share, 0);      // tabs are sawn through
  assert.ok(near(heldRound(own((x, y) => (slot(x, y) && y < 2.5 ? -1.25 : 0)), box, block).share, 0.3, 0.1));
  assert.deepEqual(heldRound(own(() => 0), box, block), { share: 1, high: 0 });
  assert.ok(near(heldRound(own((x, y) => (slot(x, y) ? -0.7 : 0)), box, block).high, -0.7));           // cut down to a vise
  // a move out there down to the block's bottom is not enough
  const moves = [{ type: 'feed', start: [0.3, 0.3, -1.02], end: [3.7, 0.3, -1.02] }];
  assert.deepEqual(pieceLeft(block, box, moves).max, [3.5, 2.5, 0]);
  assert.deepEqual(pieceLeft(block, box, moves, own((x, y) => (slot(x, y) && y < 1 ? -1.25 : 0))).max, [4, 3, 0]);
});

test('what turning it over is good for: what is open from below, never what stands on the part', () => {
  const part = grid((x, y) => (open(x, y) ? -Infinity : inBox(x, y, [3.2, 1.8, 3.8, 2.4]) ? -0.5 : 0)), low = grid((x, y) => (open(x, y) ? Infinity : inBox(x, y, [0.4, 1.7, 0.9, 2.3]) ? -0.8 : -1));
  const ask = (f, more = {}) => fromBelow({ stock: grid(f), part, low, w: W, h: H, cx: C, cy: C, bottom: -1, r: 0.0625, tol: 0.005, ...more });
  const done = (x, y) => (open(x, y) ? -1.25 : inBox(x, y, [3.2, 1.8, 3.8, 2.4]) ? -0.5 : 0);
  let b = ask(done);
  assert.deepEqual([b.left, b.gone, b.stays], [0, 0, 0]);
  assert.ok(near(b.under, 0.2));                                    // the pocket in its underside
  b = ask((x, y) => (inBox(x, y, WIN) ? 0 : done(x, y)));
  assert.ok(near(b.gone, 1) && b.stays === 0, JSON.stringify(b));
  b = ask((x, y) => (inBox(x, y, [3.2, 1.8, 3.8, 2.4]) ? -0.2 : done(x, y)));
  assert.ok(b.gone === 0 && near(b.stays, 0.3), JSON.stringify(b));
  // a cutter that does not fit in there gets nothing
  assert.equal(ask((x, y) => (inBox(x, y, WIN) ? 0 : done(x, y)), { r: 0.7 }).gone, 0);
  // what stands round the part counts only when that is asked
  const round = (x, y) => (inBox(x, y, NOTCH) ? 0 : done(x, y)), skip = Uint8Array.from(grid((x, y) => (inBox(x, y, NOTCH) ? 1 : 0)));
  assert.ok(near(ask(round).gone, 1) && ask(round, { skip }).gone === 0);
});

test('after both sides: what neither has cut is left on, with its place; what one of them has cut is right', () => {
  const low = Float32Array.from(seen.height, (z) => (z === -Infinity ? Infinity : -1));
  const second = (f) => ({ lo: [0, 0, -1.25], span: [4, 3, 1.25], w: W, h: H, z: grid(f) });
  const both = (first, cut) => { const piece = pieceOf(first); assert.deepEqual([cellsOf(piece).lo.map((v) => +v.toFixed(6)), cellsOf(piece).at(0)], [[0, 0], (H - 1) * W]); return afterBoth({ cut, piece, low, top: 0, tol: 0.005 }); };
  const all = (x, y) => (open(x, y) ? -1.25 : 0), none = second(() => 0);
  // where the first side has gone right through the second one is open too (cutThrough() in stock_hd.js)
  let r = both(all, second((x, y) => all(x, 3 - y)));
  assert.deepEqual([r.left, r.outline, r.raw], [0, 0, 0]);
  const but = (x, y) => (inBox(x, y, WIN) ? 0 : all(x, y));
  r = both(but, none);
  assert.ok(near(r.left, 1) && r.through && inBox(...r.leftAt, WIN), JSON.stringify(r));
  assert.equal(onlyCorners(r, 0.25), false);
  // the second one cuts it, all or the upper part of it
  assert.equal(both(but, second((x, y) => (open(x, 3 - y) ? -1.25 : 0))).left, 0);
  assert.ok(near(both(but, second((x, y) => (inBox(x, 3 - y, WIN) ? -0.6 : 0))).left, 0.4));
  // metal on the part on the first side stays, whatever the second one does
  r = both((x, y) => (inBox(x, y, [3.2, 1.8, 3.8, 2.4]) ? 0.3 : all(x, y)), second((x, y) => all(x, 3 - y)));
  assert.ok(near(r.left, 0.3) && !r.through, JSON.stringify(r));
  // the way round it: neither has cut the notch
  r = both((x, y) => (inBox(x, y, NOTCH) ? 0 : all(x, y)), none);
  assert.ok(r.outline > 0.5 && r.raw > 0.15, JSON.stringify(r));
});

// ---- whole programs, both cut in one map of heights
const K = 1 / 25.4, BACK = { name: 'back', face: '-Z', origin: 'corner' };
/** the G-code cut in got: how deep it goes at rapid into metal */
function run(gcode, g, got) {
  let [x, y, z, m, tool, k, skip, rapid] = [0, 0, 5, 0, 0, 1, false, 0];
  const top = Math.max(...got.filter((v) => v > -Infinity));
  const stamp = (px, py, pz, fast) => {
    if (pz >= top) return;
    const t = TOOLS.find((q) => q.tool === tool), p = t.profile, R = t.diameter / 2, slope = p.tip_angle ? Math.tan(p.tip_angle * Math.PI / 360) : 0;
    if (/\btap\b/.test(t.comment)) return;
    for (let j = Math.max(0, Math.ceil((py - R - g.y0) / g.d - 0.5)); j < g.h && g.y0 + (j + 0.5) * g.d <= py + R; j++) for (let i = Math.max(0, Math.ceil((px - R - g.x0) / g.d - 0.5)); i < g.w && g.x0 + (i + 0.5) * g.d <= px + R; i++) {
      const r = Math.hypot(g.x0 + (i + 0.5) * g.d - px, g.y0 + (j + 0.5) * g.d - py), c = j * g.w + i;
      if (r > R - (fast ? 2e-3 : 0)) continue;
      const low = p.shape === 'ball' ? pz + R - Math.sqrt(Math.max(0, R * R - r * r)) : slope ? pz + r / slope : pz;
      if (got[c] > low) { if (fast) rapid = Math.max(rapid, got[c] - low); got[c] = low; }
    }
  };
  for (const raw of gcode.split('\n')) {
    const s = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(s)) { skip = z >= 1; continue; }
    if (/^o\d+ else/.test(s)) { skip = !skip; continue; }
    if (/^o\d+ endif/.test(s)) { skip = false; continue; }
    if (skip) continue;
    const w = {};
    for (const [, a, v] of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) m = +v; else if (a === 'G' && +v === 21) k = K; else w[a] = +v; }
    if (w.T) tool = w.T;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) continue;
    const to = [w.X === undefined ? x : w.X * k, w.Y === undefined ? y : w.Y * k, w.Z === undefined ? z : w.Z * k];
    if (m < 2) { const n = Math.max(1, Math.ceil(Math.hypot(to[0] - x, to[1] - y, to[2] - z) / 0.012)); for (let i = 1; i <= n; i++) stamp(x + (to[0] - x) * i / n, y + (to[1] - y) * i / n, z + (to[2] - z) * i / n, !m); } else {
      const c = [x + (w.I || 0) * k, y + (w.J || 0) * k], r = Math.hypot(x - c[0], y - c[1]), a = Math.atan2(y - c[1], x - c[0]);
      let t = Math.atan2(to[1] - c[1], to[0] - c[0]) - a;
      if (m === 3) while (t < 1e-6) t += 2 * Math.PI; else while (t > -1e-6) t -= 2 * Math.PI;
      const n = Math.max(4, Math.ceil(Math.abs(t) * r / 0.012));
      for (let i = 1; i <= n; i++) stamp(c[0] + r * Math.cos(a + t * i / n), c[1] + r * Math.sin(a + t * i / n), z + (to[2] - z) * i / n, false);
    }
    [x, y, z] = to;
  }
  return rapid;
}
const gridOf = (b, d = 0.02) => ({ x0: b.min[0], y0: b.min[1], d, w: Math.round((b.max[0] - b.min[0]) / d), h: Math.round((b.max[1] - b.min[1]) / d) });
/** the part's highest places over a grid */
function topOf(part, setup, g) {
  const top = new Float32Array(g.w * g.h).fill(-Infinity), { tri } = skinOf(part, setup);
  for (let t = 0; t < tri.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = tri.subarray(t, t + 9), d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-14) continue;
    for (let j = Math.max(0, Math.floor((Math.min(ay, by, cy) - g.y0) / g.d - 1)); j < Math.min(g.h, (Math.max(ay, by, cy) - g.y0) / g.d + 1); j++) for (let i = Math.max(0, Math.floor((Math.min(ax, bx, cx) - g.x0) / g.d - 1)); i < Math.min(g.w, (Math.max(ax, bx, cx) - g.x0) / g.d + 1); i++) {
      const x = g.x0 + (i + 0.5) * g.d, y = g.y0 + (j + 0.5) * g.d, u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / d, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
      if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) top[j * g.w + i] = Math.max(top[j * g.w + i], az + u * (bz - az) + v * (cz - az));
    }
  }
  return top;
}
/** first side (o: what it is made with), then the second for the piece as it is (blind: without a look at it; over: what is
 *  left out of it): {first, second, titles: the second's cuts, rapid, deep, left: its block, both: afterBoth()'s} */
function twoSides(part, o, { blind = false, over = {} } = {}) {
  const top = part.setups[0], two = { ...part, setups: [top, BACK] }, bounds = placePart(part, top, 'inch').bounds, block = o.block || bounds;
  const first = makeProgram(part, { tools: TOOLS, partial: true, name: 'A', ...o });
  assert.ok(first.ok, first.errors.concat(first.warnings).join());
  const g = gridOf(block), got = new Float32Array(g.w * g.h).fill(block.max[2]);
  run(first.program, g, got);
  const piece = { lo: [g.x0, g.y0, block.min[2] - 0.25], span: [g.w * g.d, g.h * g.d, 1], w: g.w, h: g.h, z: got, bottom: block.min[2] };
  // (a move out of the part down to the block's bottom, so that only the piece itself says whether it is free)
  const moves = [{ type: 'feed', start: [bounds.min[0] - 0.3, 0, block.min[2] - 0.02], end: [bounds.min[0] - 0.3, 1, block.min[2] - 0.02] }];
  const left = stockIn(two, top, BACK, pieceLeft(block, bounds, moves, piece)), t = turnBetween(two, BACK, top);
  const second = makeProgram(two, { tools: TOOLS, partial: true, name: 'B', setup: 'back', block: left, over, ...(blind ? {} : { piece }) });
  // turned over: the metal that is there from this side
  const b2 = stockIn(two, top, BACK, block), g2 = gridOf(b2), cut = new Float32Array(g2.w * g2.h), want = topOf(two, BACK, g2), { at } = cellsOf({ ...piece, ...t });
  for (let c = 0; c < cut.length; c++) cut[at(c)] = got[c] <= block.min[2] + 1e-4 ? -Infinity : b2.max[2];
  const had = cut.slice(), rapid = second.ok ? run(second.program, g2, cut) : 0;
  let deep = 0;
  for (let c = 0; c < cut.length; c++) {
    const i = c % g2.w, j = (c - i) / g2.w;
    let low = Infinity;
    for (let b = Math.max(0, j - 1); b <= Math.min(g2.h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(g2.w - 1, i + 1); a++) low = Math.min(low, want[b * g2.w + a]);
    if (had[c] > -Infinity && low > -Infinity) deep = Math.max(deep, low - Math.max(cut[c], b2.min[2]));
  }
  const underside = topOf(part, top, g), low = new Float32Array(cut.length);
  for (let c = 0; c < cut.length; c++) low[at(c)] = underside[c] === -Infinity ? Infinity : t.shift[2] - underside[c];
  const both = afterBoth({ cut: { lo: [g2.x0, g2.y0, b2.min[2] - 0.25], span: [g2.w * g2.d, g2.h * g2.d, 1], w: g2.w, h: g2.h, z: cut.map((v) => (v === -Infinity ? b2.min[2] - 0.25 : v)) }, piece: { ...piece, ...t }, low, top: placePart(two, BACK, 'inch').bounds.max[2], tol: 0.005 });
  return { first, second, rapid, deep, both, left, titles: second.cuts.map((c) => c.title) };
}
const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const right = (both) => !both.left || onlyCorners(both, 0.25);
const safe = (r) => assert.ok(r.rapid < 0.004 && r.deep < 0.004, `rapid ${r.rapid}, deep ${r.deep}`);

test('a window and a hole that the first side did not make are made from the other one, and only then', () => {
  const part = { ...FIXTURE('part_pockets'), holding: [] };
  const all = twoSides(part, {});
  assert.ok(all.first.cuts.some((c) => /^WINDOW/.test(c.title)));
  assert.ok(!all.titles.some((t) => /WINDOW|OUTLINE|DRILL/.test(t)), all.titles.join());                              // nothing of that is left to do
  assert.ok(right(all.both), JSON.stringify(all.both.spots));
  // left out on the first side
  const over = Object.fromEntries(planPart(part, part.setups[0], placePart(part, part.setups[0], 'inch').bounds, TOOLS, cleanCam({ name: 'A' }), null).cuts.filter((c) => /WINDOW|0\.266/.test(c.title)).map((c) => [c.key, { skip: true }]));
  const less = twoSides(part, { over });
  assert.ok(!less.first.cuts.some((c) => /WINDOW|0\.266/.test(c.title)), less.first.cuts.map((c) => c.title).join());
  assert.ok(less.titles.some((t) => /^WINDOW/.test(t)) && less.titles.some((t) => /0\.266/.test(t)), less.titles.join());
  safe(less);
  assert.ok(right(less.both), JSON.stringify([less.both.left, less.both.spots]));
  // the same without a look at the piece: they are taken for made, and the check of both says that they are not
  const blind = twoSides(part, { over }, { blind: true });
  assert.ok(!blind.titles.some((t) => /WINDOW|0\.266/.test(t)));
  assert.ok(near(blind.both.left, 1, 0.01) && blind.both.through && !right(blind.both));
});

test('the way round the part that the first side did not cut is cut from the other one; nothing takes it for cut', () => {
  const part = { ...FIXTURE('part_pockets'), holding: [] }, block = { min: [-0.3, -0.3, -1], max: [8.3, 5.3, 0] }, over = { outline: { skip: true }, edge: { skip: true } };
  const r = twoSides(part, { block, over });
  assert.deepEqual(r.left.max.map((v, i) => +(v - r.left.min[i]).toFixed(3)), [8.6, 5.6, 1]);           // still in its block
  assert.ok(r.titles.some((t) => /^OUTLINE/.test(t)) && r.titles.some((t) => /^FINISH THE OUTLINE/.test(t)), r.titles.join());
  safe(r);
  assert.ok(r.both.outline < 0.12 && r.both.raw < 0.15, JSON.stringify([r.both.outline, r.both.raw]));
  // left out there too: said by the check
  const never = twoSides(part, { block, over }, { over });
  assert.ok(!never.titles.some((t) => /OUTLINE/.test(t)));
  assert.ok(never.both.outline > 0.9, String(never.both.outline));
});

test('what the vise of the first side held is cut from the other one, and no more', () => {
  const part = FIXTURE('part_pockets'), block = { min: [-0.2, -0.2, -1], max: [8.2, 5.2, 0] }, r = twoSides(part, { block });       // it grips 0.25
  const c = r.second.cuts.find((q) => /^OUTLINE/.test(q.title));
  assert.ok(c && near(c.z, -0.3, 0.02), JSON.stringify(r.second.cuts.map((q) => [q.title, q.z])));
  safe(r);
  assert.ok(r.both.outline < 0.12, String(r.both.outline));
});

/** a bar along Y with this cross-section [[x, z]], counterclockwise seen from the front */
function bar(section, long) {
  const verts = [], tris = [], faces = [], n = section.length;
  section.forEach(([x, z], i) => { const [u, w] = section[(i + 1) % n]; verts.push(x, 0, z, x, long, z, u, long, w, u, 0, w); tris.push(0, 1, 2, 0, 2, 3); faces.push({ type: 'PLANE', v: 4, t: 2 }); });
  for (const y of [0, long]) { for (const [x, z] of section) verts.push(x, y, z); for (let i = 1; i < n - 1; i++) tris.push(...(y ? [0, i + 1, i] : [0, i, i + 1])); faces.push({ type: 'PLANE', v: n, t: n - 2 }); }
  const all = [0, 1, 2].map((q) => verts.filter((_v, i) => i % 3 === q));
  return { units: 'inch', verts, tris, faces, edges: [], threads: [], holding: [], notes: [], bounds: { min: all.map((v) => Math.min(...v)), max: all.map((v) => Math.max(...v)) }, setups: [{ name: 'top', face: '+Z', origin: 'model' }] };
}
test('a chamfer on the other side is not cut through metal that still stands round the part', () => {
  const part = bar([[0.1, -0.75], [3, -0.75], [3, 0], [0, 0], [0, -0.65]], 2), block = { min: [-0.2, -0.2, -0.75], max: [3.2, 2.2, 0.05] };
  const chamfer = (r) => r.titles.some((t) => /^CHAMFER/.test(t));
  assert.ok(chamfer(twoSides(part, { block })));
  const over = { outline: { skip: true }, edge: { skip: true } }, cut = twoSides(part, { block, over });
  assert.ok(chamfer(cut) && cut.titles.some((t) => /^OUTLINE/.test(t)), cut.titles.join());           // it cuts its way round first
  safe(cut);
  const stands = twoSides(part, { block, over }, { over: { ...over } });
  assert.ok(!chamfer(stands), stands.titles.join());
  assert.match(stands.second.warnings.concat(stands.second.errors).join(), /The stock is still round it|nothing to cut/);
});

test('a rounded side that the first side sees more of: the rest of it, below its widest place, is cut from the other one', () => {
  const n = 40, arc = Array.from({ length: n + 1 }, (_v, i) => { const a = -Math.PI / 5 + (Math.PI / 5 + Math.PI / 2) * i / n; return [2 + 0.5 * Math.cos(a), -0.5 + 0.5 * Math.sin(a)]; }), low = arc[0][1];
  // one face all along the arc
  const part = bar([[0, low], ...arc, [0, 0]], 2), verts = [], tris = [];
  arc.forEach(([x, z]) => verts.push(x, 0, z, x, 2, z));
  for (let i = 0; i < n; i++) tris.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
  // the first flat of the section is the bottom, then come the arc's n pieces: they become the one round face
  const at = 4 * 3, m = n * 12;
  part.verts.splice(at, m, ...verts);
  part.tris.splice(6, n * 6, ...tris);
  part.faces.splice(1, n, { type: 'CYLINDER', v: verts.length / 3, t: 2 * n, axis: [2, 0, -0.5, 0, 1, 0], radius: 0.5 });
  const two = { ...part, setups: [part.setups[0], BACK] };
  assert.equal(chamfersOfSetup(two, two.setups, BACK).other.length, 0);
  assert.deepEqual(chamfersOfSetup(two, two.setups, BACK, true).other, [1]);
  const r = twoSides(part, {}), blind = twoSides(part, {}, { blind: true });
  assert.ok(r.titles.some((t) => /^BALL MILL/.test(t)) && !blind.titles.some((t) => /^BALL MILL/.test(t)), r.titles.join());
  safe(r);
});
