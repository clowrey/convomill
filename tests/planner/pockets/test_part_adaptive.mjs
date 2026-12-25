// Quick roughing: the bite along its paths measured in a map of its own, on plain shapes; how much at a time; which way is chosen.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { regionMap, lightWay, lightMoves, lightRest, lightCut, fluteOf, minutesOf, drawn } from '../../../planner/pockets/part_adaptive.js';
import { spaceOf, reachOf, bestWay } from '../../../planner/pockets/part_rough.js';
import { follow, findPockets, clearPath } from '../../../planner/pockets/part_pockets.js';
import { at, distance } from '../../../planner/pockets/part_offset.js';
import { planPart, cleanCam, writeProgram } from '../../../planner/part_program.js';
import { makeProgram } from '../../../planner/part_make.js';
import { placePart } from '../../../planner/part_geom.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { MACHINE } from '../../../planner/speeds-and-feeds/machine_time.js';

// ---- plain shapes: closed outlines, what is inside the first and outside the others is to be cleared; stock: where metal is at all
const rect = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]], round = (x, y, r, n = 72) => Array.from({ length: n }, (_v, i) => [x + r * Math.cos(i * 2 * Math.PI / n), y + r * Math.sin(i * 2 * Math.PI / n)]);
const SHAPES = {
  square: { loops: [rect(0, 0, 2, 2)] },
  ell: { loops: [[[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]]] },
  island: { loops: [rect(0, 0, 3, 3), round(1.5, 1.5, 0.5)] },
  islands: { loops: [rect(0, 0, 4, 2.5), rect(0.9, 0.9, 1.6, 1.6), round(2.9, 1.3, 0.35)] },
  channel: { loops: [rect(0, 0, 3, 0.8)] },
  slot: { loops: [rect(0, 0, 3, 0.66)] },
  neck: { loops: [[[0, 0], [1.5, 0], [1.5, 0.45], [2.3, 0.45], [2.3, 0], [4, 0], [4, 1.6], [2.3, 1.6], [2.3, 1.1], [1.5, 1.1], [1.5, 1.6], [0, 1.6]]] },
  corner: { loops: [[[0, 0], [3, 0], [0, 2.5]]] },
  open: { loops: [rect(-1, 0, 3, 2)], stock: [0, -1, 5, 5] },
  'open slot': { loops: [rect(-1, 0.5, 2.5, 1.4)], stock: [0, -1, 5, 5] },
  'round a part': { loops: [rect(-1, -1, 4, 3), round(1.5, 1, 0.9)], stock: [0, 0, 3, 2] },
};
const D = 0.5, R = D / 2, FIN = 0.01, DEEP = 1;
function region({ loops, stock = [-99, -99, 99, 99] }) {
  const edges = loops.flatMap((l) => l.map((a, i) => [a, l[(i + 1) % l.length]])), [s0, s1, s2, s3] = stock;
  const inside = (x, y) => { let k = false; for (const [a, b] of edges) if ((a[1] > y) !== (b[1] > y) && x < a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])) k = !k; return k; };
  const wall = (x, y) => { let m = Infinity; for (const [a, b] of edges) { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy))); m = Math.min(m, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t)); } return m; };
  const xs = loops[0].map((p) => p[0]), ys = loops[0].map((p) => p[1]);
  return { inside, wall, metal: (x, y, e = 0) => inside(x, y) && x > s0 - e && x < s2 + e && y > s1 - e && y < s3 + e, off: (x, y) => Math.hypot(Math.max(s0 - x, 0, x - s2), Math.max(s1 - y, 0, y - s3)),
    box: { x0: Math.max(s0, Math.min(...xs)), x1: Math.min(s2, Math.max(...xs)), y0: Math.max(s1, Math.min(...ys)), y1: Math.min(s3, Math.max(...ys)) } };
}
const roughed = (q, bite) => {
  const g = regionMap({ box: q.box, R, bite, off: R + FIN, solid: (x, y) => !q.inside(x, y), near: (x, y) => (q.inside(x, y) ? q.wall(x, y) : 0), along: () => {}, metal: q.metal, inside: (x, y) => 1.45 * R - q.off(x, y) });
  const way = lightWay(g, { R, bite, up: DEEP, quick: 1.5 });
  return way && lightMoves(way, { from: 0, z: -DEEP, layer: DEEP, gap: 0.1, clear: 0.1, ramp: 0.05 });
};
/** the path once more, in a finer map that knows nothing of how it was made. R, FIN, DEEP: the cutter's radius, what stays on the walls, the depth of the (only) layer */
function walked(q, moves, { R, FIN, DEEP } = { R: D / 2, FIN: 0.01, DEEP: 1 }) {
  const cell = R / 40, pad = R + 0.15, X0 = q.box.x0 - pad, Y0 = q.box.y0 - pad, nx = Math.ceil((q.box.x1 - q.box.x0 + 2 * pad) / cell), ny = Math.ceil((q.box.y1 - q.box.y0 + 2 * pad) / cell), M = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) M[j * nx + i] = q.metal(X0 + (i + 0.5) * cell, Y0 + (j + 0.5) * cell) ? 1 : 0;
  const out = { bites: [], angles: [], rapid: 0, left: 0, right: 0, wrong: 0, wall: Infinity, slots: 0 };
  let [last, since, got] = [null, 0, 0];
  const take = (x, y, r, ux, uy) => {
    let n = 0;
    for (let j = Math.max(0, Math.ceil((y - r - Y0) / cell - 0.5)); j < ny && Y0 + (j + 0.5) * cell <= y + r; j++) {
      const dy = Y0 + (j + 0.5) * cell - y, half = Math.sqrt(Math.max(0, r * r - dy * dy));
      for (let i = Math.max(0, Math.ceil((x - half - X0) / cell - 0.5)); i < nx && X0 + (i + 0.5) * cell <= x + half; i++) { const c = j * nx + i; if (!M[c]) continue; M[c] = 0; n += 1; if (ux !== undefined) { if (ux * dy - uy * (X0 + (i + 0.5) * cell - x) < 0) out.right += 1; else out.wrong += 1; } }
    }
    return n;
  };
  follow(moves, (m) => {
    const d = last ? Math.hypot(m.x - last.x, m.y - last.y) : 0, low = m.z < -DEEP + 0.03, was = last;
    last = m;
    if (m.z < 0) out.wall = Math.min(out.wall, q.inside(m.x, m.y) ? q.wall(m.x, m.y) : 0);
    if (!low) { since = 0; got = 0; return; }
    if (!m.g) { out.rapid += take(m.x, m.y, R - 0.002); since = 0; got = 0; return; }
    if (m.f === 'ramp') { take(m.x, m.y, R); return; }
    if (d < 1e-9) return;
    const ux = (m.x - was.x) / d, uy = (m.y - was.y) / d;
    let n = 0;
    for (let k = -30; k <= 30; k++) { const a = k * Math.PI / 60, x = m.x + (Math.cos(a) * ux - Math.sin(a) * uy) * (R - 0.5 * cell), y = m.y + (Math.sin(a) * ux + Math.cos(a) * uy) * (R - 0.5 * cell); if (M[Math.floor((y - Y0) / cell) * nx + Math.floor((x - X0) / cell)]) n += 1; }
    out.angles.push(3 * n);
    got += take(m.x, m.y, R, ux, uy);
    since += d;
    if (since >= 0.25 * R) { out.bites.push({ w: got * cell * cell / since, s: moves[m.line].s ?? 1 }); since = 0; got = 0; }
  }, 2.2 * cell);
  // what still stands where the cutter could have got at it (in the very corners a square of its map is left to the way along the walls)
  const reached = (x, y) => { for (const r of [0, 0.5 * R, R - 0.006]) for (let k = 0; k < 90; k++) { const a = k * Math.PI / 45, [u, v] = [x + r * Math.cos(a), y + r * Math.sin(a)]; if (q.inside(u, v) && q.off(u, v) < R && q.wall(u, v) > R + FIN + 0.02) return true; } return false; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (M[j * nx + i] && q.wall(X0 + (i + 0.5) * cell, Y0 + (j + 0.5) * cell) > 0.1 * R && reached(X0 + (i + 0.5) * cell, Y0 + (j + 0.5) * cell)) out.left += 1;
  out.angles.sort((a, b) => a - b);
  return out;
}

for (const share of [0.15, 0.07]) for (const [name, shape] of Object.entries(SHAPES)) test(`an even bite of ${share} diameters: ${name}`, () => {
  const q = region(shape), bite = share * D, moves = roughed(q, bite);
  assert.ok(moves, 'there is a way');
  const w = walked(q, moves), part = (p) => w.angles[Math.floor(p * (w.angles.length - 1))], most = Math.max(...w.bites.map((b) => b.w * b.s)) / bite;
  assert.equal(w.rapid, 0, 'a rapid move through metal');
  assert.ok(w.wall > R + FIN - 0.002, `${w.wall - R} from a wall`);
  assert.equal(w.left, 0, 'metal stays in the middle');
  // the metal it takes a minute: what a plain side cut takes, for a moment up to twice that
  assert.ok(most < (name === 'slot' ? 3 : 2), `${most} times the metal`);
  // how much of its round is in the metal: never near a slot (180), and most of the time what a straight side gives
  const plain = Math.acos(1 - bite / R) * 180 / Math.PI;
  assert.ok(part(1) <= (name === 'slot' ? 110 : 100), `${part(1)} degrees in the metal`);
  assert.ok(part(0.9) < plain + (name === 'slot' ? 45 : 18), `${part(0.9)} degrees in the metal, ${plain} on a straight side`);
  assert.ok(w.wrong < 0.03 * w.right, `climb milling: ${w.wrong} of ${w.right} on the wrong side`);
});

test('what a bigger cutter left in the corners: the same thin slice, and only there', () => {
  const part = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_pockets.json', import.meta.url), 'utf8')), p = findPockets(part, part.setups[0]).filter((q) => !q.open && q.corner === 0 && q.room > 0.6).sort((a, b) => b.area - a.area)[0];
  assert.ok(p, 'a pocket with corners');
  const B = 0.25, r = 0.0625, fin = 0.00625, from = p.parent ? p.parent.z : 0, floor = p.through ? p.z - 0.02 : p.z, deep = from - floor, o = { from, gap: 0.1, clear: 0.2, ramp: 0.05, fin };
  const big = clearPath(p, { ...o, tool: 2 * B, step: 0.2, deep }), been = new Set(), cell = 0.004, key = (x, y) => Math.round(x / cell) * 1e5 + Math.round(y / cell);
  follow(big, (m) => { if (m.z < floor + 1e-6) for (let a = -Math.ceil(B / cell); a <= B / cell; a++) for (let b = -Math.ceil(B / cell); b <= B / cell; b++) if (Math.hypot(a, b) * cell < B - 0.003) been.add(key(m.x + a * cell, m.y + b * cell)); }, 0.02);
  const s = part.bounds, moves = lightRest(p, { ...o, tool: 2 * r, rough: 2 * B, left: fin, cleared: 2 * B, bite: 0.15 * 2 * r, layer: deep, quick: 1.5, stock: { x0: s.min[0], y0: s.min[1], x1: s.max[0], y1: s.max[1] } });
  assert.ok(moves && moves.length > 20);
  const q = { inside: (x, y) => !p.solid(x, y), wall: (x, y) => distance(p.walls, x, y), metal: (x, y) => !p.solid(x, y) && !been.has(key(x, y)), off: () => 0, box: p.box }, down = moves.map((m) => (m.z === undefined ? m : { ...m, z: m.z - from }));
  const w = walked(q, down, { R: r, FIN: fin, DEEP: deep }), most = Math.max(...w.bites.map((b) => b.w * b.s)) / (0.3 * r);
  assert.equal(w.rapid, 0, 'a rapid move through metal');
  assert.ok(w.wall > r + fin - 0.001, `${w.wall - r} from a wall`);
  assert.ok(most < 2.2, `${most} times the metal`);
  assert.ok(w.angles[Math.floor(0.99 * (w.angles.length - 1))] < 80, `${w.angles[Math.floor(0.99 * (w.angles.length - 1))]} degrees in the metal`);
  // hardly anywhere but in the corners
  let [air, all] = [0, 0], last = null;
  follow(moves, (m) => { if (last && m.g && m.z < floor + 0.001) { const d = Math.hypot(m.x - last.x, m.y - last.y); all += d; if (distance(p.walls, m.x, m.y) > 1.2 * B) air += d; } last = m; });
  assert.ok(all > 0.2 && air < 0.1 * all, `${air} of ${all}`);
});

test('no room to spiral down, or nowhere to go: none, so that rings do it', () => {
  assert.equal(roughed(region({ loops: [rect(0, 0, 3, 0.53)] }), 0.075), null);
  assert.equal(roughed(region({ loops: [rect(0, 0, 3, 0.4)] }), 0.075), null);
});

test('points as lines and arcs: few of them, and none far off', () => {
  const pts = [...Array.from({ length: 40 }, (_v, i) => [i * 0.02, 0]), ...Array.from({ length: 60 }, (_v, i) => [0.8 + 0.4 * Math.sin(i * Math.PI / 60), 0.4 - 0.4 * Math.cos(i * Math.PI / 60)])];
  const out = drawn(pts, 0.001, 0.02);
  assert.ok(out.length <= 5, `${out.length} pieces`);
  for (const p of pts) assert.ok(out.some((e) => { let d = Infinity; for (let i = 0; i <= 200; i++) { const q = at(e, i / 200); d = Math.min(d, Math.hypot(q[0] - p[0], q[1] - p[1])); } return d < 0.004; }));
});

test('how long a tool\'s edges are: what its comment says, else a usual length', () => {
  const f = (comment, diameter = 0.5) => +fluteOf({ comment, diameter }).toFixed(3);
  assert.deepEqual([f('1/2 end mill, 1.5 loc'), f('1/2 end mill LOC 1 1/4'), f('1/2 end mill, flute length 1"'), f('12 mm end mill, 26 mm flute length', 0.4724), f('1/2 em, cutting length: 0.75 in'), f('1/2 end mill, 3/4 in of flute')], [1.5, 1.25, 1, 1.024, 0.75, 0.75]);
  // no length of edge: a tool length of 0, the number of flutes, sizes
  assert.deepEqual([f('1/2 end mill, carbide, length 0 (see the table)'), f('1/2 end mill, 4 flute, carbide'), f('1/2 end mill, 0 loc')], [1.25, 1.25, 1.25]);
  assert.deepEqual([f('', 0.125), f('', 0.75), f('', 1)], [0.313, 1.625, 2]);
});

test('a thin or a long cutter takes no more metal a tooth than a slot of the usual depth and a quarter; a thick one keeps its light, quick cuts', () => {
  const cut = (D, deep) => { const tooth = 0.0055 * D, full = 0.25, c = lightCut({ tool: { diameter: D, comment: 'end mill, carbide' }, material: 'steel', deep, full, slot: { rpm: 3750, feed: 2 * 3750 * tooth, tooth, teeth: 2 }, limit: 3750, carbide: true, power: () => 6 }); return c && { ...c, load: c.layer * c.bite * c.feed / (c.rpm * 2) / (full * D * D * 0.6 * tooth) }; };
  // what easeCuts() in part_load.js holds back to: thin cutters came to more than twice that at their planned slice, on maps too coarse to see it
  let n = 0;
  for (const [D, deeps] of [[0.0625, [0.1, 0.2, 0.4]], [0.098, [0.2, 0.4]], [0.125, [0.2, 0.25, 0.4, 0.9]], [0.1875, [0.375]], [0.25, [1.9, 2.5]], [0.5, [3.8]]]) for (const deep of deeps) { const c = cut(D, deep); if (c) { n += 1; assert.ok(c.load < 1.26, `${D} wide, ${deep} deep: ${c.load.toFixed(2)}`); } }
  assert.ok(n > 8);
  // 1/4 and more, two diameters deep: a tenth of its width from the side, not half of that
  for (const D of [0.25, 0.375, 0.5]) { const c = cut(D, 2 * D); assert.ok(c.layer === 2 * D && c.bite > 0.1 * D && c.load > 2, `${D}: ${JSON.stringify(c)}`); }
  // between them by degrees
  const of = [0.19, 0.2, 0.21, 0.23, 0.25].map((D) => cut(D, 2 * D).load);
  assert.ok(of.every((v, i) => !i || v >= of[i - 1] - 1e-9), of.join());
});
test('how much at a time: deep and thin, less from the side the deeper and the harder, never more than the spindle has', () => {
  const cut = (material, deep, o = {}) => lightCut({ tool: { diameter: 0.5, comment: '1/2 end mill' }, material, deep, slot: { rpm: 3000, feed: 30, tooth: 0.004, teeth: 3 }, limit: 3750, carbide: true, power: () => 6, ...o });
  for (const material of ['aluminum', 'brass', 'steel', 'stainless', 'plastic']) for (const deep of [0.3, 0.6, 1, 1.18, 2, 3.4]) {
    const c = cut(material, deep);
    assert.ok(c.layer <= 1.25 && Math.abs(deep / c.layer - Math.round(deep / c.layer)) < 1e-9, `${material} ${deep}: layers of ${c.layer}`);
    assert.ok(c.bite >= 0.03 * 0.5 && c.bite <= 0.25 * 0.5 + 1e-9, `${material} ${deep}: ${c.bite}`);
    assert.ok(c.bite * c.layer * c.feed <= 6 + 1e-9 && c.feed <= 90 && c.rpm <= 3750);
  }
  assert.ok(cut('aluminum', 1.18).bite < cut('aluminum', 0.6).bite && cut('steel', 1).bite < cut('aluminum', 1).bite && cut('stainless', 1).bite < cut('steel', 1).bite);
  assert.ok(Math.abs(cut('aluminum', 1).bite / 0.5 - 0.17) < 0.04 && Math.abs(cut('steel', 1).bite / 0.5 - 0.1) < 0.03);
  assert.ok(cut('steel', 1, { carbide: false }).bite < cut('steel', 1).bite && cut('steel', 1, { carbide: false }).rpm === 3000 && cut('steel', 1).rpm === 3750);
  // a thin chip may go in faster: 0.004 a tooth at a sixth of the diameter is 0.0053
  const c = cut('aluminum', 1, { power: () => 1e9 });
  assert.ok(c.feed > 1.2 * 3000 * 3 * 0.004 && c.feed < 1.6 * 3000 * 3 * 0.004);
});

test('the way that is done first: neither the biggest nor the smallest cutter, one between where the corners want a small one', () => {
  const tool = (diameter) => ({ tool: diameter, diameter }), space = spaceOf({ x0: 0, y0: 0, x1: 4, y1: 3 }, (x, y) => x > 0 && x < 4 && y > 0 && y < 3, () => true);
  assert.ok(Math.abs(space.area - 12) < 0.4);
  // four corners of radius 1 keep (1 - pi / 4) each
  assert.ok(Math.abs(reachOf(space, 2, 0)[0] - 4 * (1 - Math.PI / 4)) < 0.3 && reachOf(space, 0.05)[0] === 0);
  const asked = [], q = { space, down: 0.5, slope: 0.05, step: 0.4, deep: 0.5, tools: [2, 1, 0.5, 0.25].map(tool), last: tool(0.0625), mids: [0.25, 0.125].map(tool), between: 2, many: 2, margin: () => 1, change: () => 1,
    // the power is the limit from 1/2 in on
    feed: (t) => Math.min(60 * t.diameter / 0.5, 60 * 0.25 / t.diameter ** 2), rings: (t) => { asked.push(t.diameter); return { path: [{ x: 0 }], minutes: 12 / (0.4 * t.diameter) / Math.min(60 * t.diameter / 0.5, 60 * 0.25 / t.diameter ** 2) * Math.ceil(1 / t.diameter) + 1 }; },
    rest: (t, big) => ({ path: [{ x: 0 }], minutes: 0.2 * big.diameter / t.diameter }), after: (t) => 1 + 40 * Math.max(0, t.diameter - 0.0625) ** 2 };
  const way = bestWay(q);
  assert.equal(way.tool.diameter, 0.5);
  assert.equal(way.mids.length, 1);
  assert.ok(way.mids[0].tool.diameter > 0.0625 && way.mids[0].tool.diameter < 0.5);
  assert.ok(asked.length <= 2, 'only the likeliest are worked out');
  assert.deepEqual(bestWay({ ...q, mids: [] }).mids, []);
  assert.equal(bestWay({ ...q, rings: () => ({ error: 'no' }) }).error, 'no');
});

// ---- in the planner
const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
// the simulator's own table; word: what its end mills are made of
const TABLE = (word) => [...fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').matchAll(/^T(\d+) .*?D([\d.]+).*?;(.*)$/gm)].map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3].replace(/\bcarbide\b/, word) })).map((t) => ({ ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }));
const planned = (part, cam, word = 'carbide') => { const c = cleanCam({ name: 'x', spot: false, ...cam }), plan = planPart(part, part.setups[0], placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds, TABLE(word), c, null); return { plan, text: () => writeProgram(plan, part, part.setups[0], c) }; };
const minutes = (plan) => plan.cuts.filter((c) => !c.skip && c.tool && c.at[0].path).reduce((n, c) => n + c.at.reduce((m, p) => m + minutesOf(p.path, c.feed, c.light ? c.light.shares : { slot: 0.6, ramp: 0.5, down: 0.4 }, MACHINE), 0), 0);

test('the planner takes it where it is done sooner, in G-code only, and never when it is switched off', () => {
  const part = FIXTURE('part_pockets'), on = planned(part, {}).plan, off = planned(part, { fast: false }).plan;
  assert.ok(on.cuts.some((c) => c.light), 'some of it is quick');
  assert.ok(!off.cuts.some((c) => c.light));
  assert.ok(minutes(on) < 0.97 * minutes(off), `${minutes(on)} and ${minutes(off)} minutes`);
  for (const c of on.cuts.filter((q) => q.light)) {
    assert.ok(c.light.layer <= fluteOf(c.tool) && c.rpm <= 3750 && c.at[0].path.every((m) => m.f !== 'slot'), c.title);
    assert.match([...c.notes].join(), /edges/);
  }
  // corners that a bigger one leaves: a cutter or two in between can be left out, or be another one
  const deep = planned(FIXTURE('part_tricky'), {}).plan;
  assert.ok([...on.cuts, ...deep.cuts].some((c) => c.light && (c.kind === 'rest' || c.kind === 'walls' || c.kind === 'edge' || c.kind === 'trim')), 'corners too');
  assert.match(planned(part, {}).text(), /^\(T\d+ CUTS [\d.]+ DEEP AT ONCE: ITS EDGES MUST BE THAT LONG\)$/m);
  assert.doesNotMatch(planned(part, { fast: false }).text(), /EDGES/);
});

test('what stands over curved faces, and what a bigger cutter leaves in the corners, too', () => {
  const part = FIXTURE('part_curves'), on = planned(part, {}).plan, off = planned(part, { fast: false }).plan, bulk = (p) => p.cuts.find((c) => c.kind === 'bulk');
  assert.deepEqual([on.errors, off.errors], [[], []]);
  assert.ok(bulk(on).light && !bulk(off).light && minutes({ cuts: [bulk(on)] }) < minutes({ cuts: [bulk(off)] }));
  assert.ok(on.cuts.some((c) => c.kind === 'walls' && c.light));
  // and the ball after it has no more to do than before
  const curved = (p) => minutes({ cuts: p.cuts.filter((c) => ['bulk', 'surface'].includes(c.kind)) });
  assert.ok(curved(on) < curved(off), `${curved(on)} and ${curved(off)}`);
  // on a machine that hardly speeds up it is not worth it so often, and nowhere is a feed over what the machine does
  for (const machine of [{ rapid: 60, accel: 10 }, { rapid: 20, accel: 0.5 }]) for (const c of planned(part, { machine }).plan.cuts) assert.ok(c.feed <= 0.95 * machine.rapid + 1e-9 && (!c.light || c.at.every((p) => p.path.every((m) => c.feed * (m.s ?? 1) <= 1.02 * Math.max(0.95 * machine.rapid, c.feed)))), `${c.title}: ${c.feed}`);
});

test('a part planned again with another cutter for the pocket around: the same as one that is new', () => {
  const part = FIXTURE('part_pockets'), all = planned(part, { fast: false }).plan.cuts, outer = all.filter((c) => c.kind === 'pocket' && all.some((q) => q.of && q.of.parent === c.of));
  assert.ok(outer.length);
  const by = (tool, p) => planned(p, { fast: false, over: Object.fromEntries(outer.map((c) => [c.key, { tool }])) }).text();
  by(7, part);
  // (a small one leaves less, a big one more in the corners of the pocket around: over that no rapid move may go down)
  for (const t of [3, 7]) assert.equal(by(t, part), by(t, FIXTURE('part_pockets')));
});

test('cutters in between: made, left out by hand, or another one', () => {
  const part = FIXTURE('part_pockets');
  for (const fast of [true, false]) {
    // a big one for the clearing makes it worth while
    const first = planned(part, { fast }).plan.cuts.filter((c) => c.kind === 'pocket'), over = Object.fromEntries(first.map((c) => [c.key, { tool: c.choices.reduce((a, b) => (b.use === 'mill' && b.diameter > a.diameter && b.diameter < 0.76 ? b : a), c.tool).tool }]));
    const all = planned(part, { fast, over }).plan, rest = all.cuts.filter((c) => c.kind === 'rest');
    assert.deepEqual(all.errors, []);
    for (const c of rest) {
      const at = (kind) => all.cuts.findIndex((q) => q.kind === kind && q.of === c.of), me = all.cuts.indexOf(c);
      assert.ok(at('pocket') < me && me < at('walls'), 'after the clearing, before the walls');
      assert.ok(c.tool.diameter < all.cuts[at('pocket')].tool.diameter && c.tool.diameter > all.cuts[at('walls')].tool.diameter);
      assert.match(c.title, /^CORNERS OF /);
      const none = planned(part, { fast, over: { ...over, [c.key]: { skip: true } } }).plan;
      assert.deepEqual(none.errors, []);
      const made = (p) => p.cuts.filter((q) => q.of === c.of && q.kind === 'rest' && !q.skip).length;
      assert.ok(none.cuts.find((q) => q.key === c.key).skip && made(none) < made(all), c.key);
      const other = c.choices.find((t) => t.use === 'mill' && t !== c.tool && t.diameter < c.tool.diameter && t.diameter > all.cuts[at('walls')].tool.diameter);
      if (other) { const o = planned(part, { fast, over: { ...over, [c.key]: { tool: other.tool } } }).plan; assert.equal(o.cuts.find((q) => q.key === c.key).tool.tool, other.tool); assert.ok(o.errors.every((e) => /CORNERS OF .* can't be worked out/.test(e)), o.errors.join()); }
    }
  }
});

test('a conversational program is cut lightly too where the control has no event of its own for the shape, and is never slower for it', () => {
  const tools = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3] }));
  const make = (name, more) => makeProgram({ notes: [], edges: [], holding: [], threads: [], ...JSON.parse(fs.readFileSync(fileNamed(`part_${name}.json`), 'utf8')) }, { tools, material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 }, clock: true, ...more });
  const all = (m) => m.clock.minutes + 2 * m.clock.changes, [dp, slow, ngc] = [{ out: 'dp' }, { out: 'dp', fast: false }, { out: 'ngc', few: false }].map((o) => make('outline', o));
  // (a spiral of its own lets the G-code do without one of the drills: what is held against it has for each cut the tool that is quickest for it)
  const same = make('outline', { out: 'dp', few: false });
  assert.ok(dp.ok && all(dp) < all(slow) - 1 && all(same) < all(ngc) + 0.1, `${all(dp)}, ${all(slow)} and ${all(ngc)} minutes`);
  assert.match(dp.program, /^N\d+\(T\)T\d+ CUTS [\d.]+ DEEP AT ONCE: ITS EDGES MUST BE THAT LONG\$$/m);
  assert.doesNotMatch(slow.program, /EDGES/);
  // the control's own pockets stay as they are; where the light cuts would cost more than they save there are none
  const [pockets, before] = [make('pockets', { out: 'dp' }), make('pockets', { out: 'dp', fast: false })];
  assert.equal((pockets.program.match(/\(3\)/g) || []).length, (before.program.match(/\(3\)/g) || []).length);
  assert.ok((pockets.program.match(/\(3\)/g) || []).length > 0 && all(pockets) <= all(before) + 1e-6, `${all(pockets)} and ${all(before)}`);
  assert.equal(make('outline', { out: 'dp' }).program, dp.program);
});
