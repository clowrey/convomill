// Faults that were found by cutting programs in a fine map of heights: rapid moves through ribs a few thousandths wide, chamfers that were a reason to make
// nothing, a wall whose way only just touched it. And a mill whose table's screws have play: all milling the other way round. The parts: tests/test-data/parts-in-python/part_faults.py.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../planner/part_make.js';
import { cleanMachine } from '../../planner/speeds-and-feeds/machine_time.js';
import { slowDown } from '../../planner/check/part_down.js';
import { checked, another } from '../../planner/outside/part_again.js';
import { parseToolCommentProfile } from '../../page/tools/tools.js';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8')), PARTS = FIXTURE('part_faults');
const table = (rows) => rows.map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const TOOLS = table([[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill, carbide'], [9, 2, '2 in face mill'], [31, 0.25, '[BALL] 1/4 ball end mill, carbide'], [32, 0.266, '[DRILL 118] 17/64 drill'], [45, 0.5, '[CHAMFER 90] 1/2 chamfer mill']]);
const sizeOf = (p) => p.bounds.max.map((v, i) => (v - p.bounds.min[i]) * (p.units === 'mm' ? 1 / 25.4 : 1));
const around = (p, by, up = 0) => { const [x, y, z] = sizeOf(p); return { min: [-by, -by, -z], max: [x + by, y + by, up] }; };
const make = (p, o = {}) => makeProgram(p, { tools: TOOLS, material: 'aluminum', partial: true, few: false, name: 'P', ...o });
const AGAINST = { rapid: 100, accel: 10, change: 1, against: true };

/** the moves of a G-code program in inches, arcs in short straight pieces: {g, a, b, tool, cut: its title} */
function movesOf(text) {
  const out = [];
  let [g, k, tool, cut, at, skip] = [0, 1, 0, '', [0, 0, 9], false];
  for (const raw of text.split('\n')) {
    const head = /^\((.+): \d+\)$/.exec(raw), line = raw.replace(/\([^)]*\)/g, ''), w = {};
    if (head) [, cut] = head;
    if (/^o\d+ if/.test(line)) skip = true; else if (/^o\d+ e/.test(line)) skip = false;
    if (skip || /^o/.test(line)) continue;
    for (const [, a, v] of line.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) if (a === 'G' && +v < 4) g = +v; else if (a === 'G' && v === '21') k = 1 / 25.4; else w[a] = +v;
    if (w.T) tool = w.T;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) continue;
    const to = ['X', 'Y', 'Z'].map((a, i) => (w[a] === undefined ? at[i] : w[a] * k)), put = (b) => { out.push({ g, a: at, b, tool, cut }); at = b; };
    if (g < 2) { put(to); continue; }
    const c = [at[0] + (w.I || 0) * k, at[1] + (w.J || 0) * k], r = Math.hypot(at[0] - c[0], at[1] - c[1]), a0 = Math.atan2(at[1] - c[1], at[0] - c[0]), z0 = at[2];
    let s = Math.atan2(to[1] - c[1], to[0] - c[0]) - a0;
    if (g === 3) while (s < 1e-6) s += 2 * Math.PI; else while (s > -1e-6) s -= 2 * Math.PI;
    const n = Math.max(3, Math.ceil(Math.abs(s) * r / 0.02));
    for (let i = 1; i <= n; i++) put(i === n ? to : [c[0] + r * Math.cos(a0 + s * i / n), c[1] + r * Math.sin(a0 + s * i / n), z0 + (to[2] - z0) * i / n]);
  }
  return out;
}
/** Cut in a map of heights of a window of the block. -> {rapid: how deep a rapid move went through metal, left, right: by cut, how much came off only on that side of the cutter's way} */
function cutIn(moves, block, [x0, y0, x1, y1], cell, tools) {
  const D = new Map(tools.map((t) => [t.tool, { r: t.diameter / 2, p: parseToolCommentProfile(t.comment, t.diameter) }])), nx = Math.round((x1 - x0) / cell), ny = Math.round((y1 - y0) / cell), map = new Float32Array(nx * ny), out = { rapid: 0, sides: {} };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell; map[j * nx + i] = x > block.min[0] && x < block.max[0] && y > block.min[1] && y < block.max[1] ? block.max[2] : -9; }
  for (const { g, a, b, tool, cut } of moves) {
    const { r, p } = D.get(tool) || { r: 0 }, dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (!r || p.shape === 'drill' || Math.min(a[2], b[2]) >= block.max[2] || Math.max(a[0], b[0]) + r < x0 || Math.min(a[0], b[0]) - r > x1 || Math.max(a[1], b[1]) + r < y0 || Math.min(a[1], b[1]) - r > y1) continue;
    const slope = p.tip_angle ? Math.tan(p.tip_angle * Math.PI / 360) : 0, tip = (p.tip_dia || 0) / 2, R = r - (g ? 0 : 5e-4), n = Math.max(1, Math.ceil(l / 0.02)), came = [0, 0];
    for (let q = 1; q <= n; q++) {
      const [px, py, h] = a.map((v, i) => v + (b[i] - v) * q / n), [ox, oy] = [px - dx / n, py - dy / n], ll = (dx * dx + dy * dy) / n / n;
      for (let j = Math.max(0, Math.floor((Math.min(py, oy) - r - y0) / cell)); j < Math.min(ny, (Math.max(py, oy) + r - y0) / cell); j++) for (let i = Math.max(0, Math.floor((Math.min(px, ox) - r - x0) / cell)); i < Math.min(nx, (Math.max(px, ox) + r - x0) / cell); i++) {
        const x = x0 + (i + 0.5) * cell - ox, y = y0 + (j + 0.5) * cell - oy, u = ll ? Math.max(0, Math.min(1, (x * dx + y * dy) / n / ll)) : 0, d = Math.hypot(x - u * dx / n, y - u * dy / n), c = j * nx + i;
        if (d > R) continue;
        const low = p.shape === 'ball' ? h + r - Math.sqrt(r * r - d * d) : slope ? h + Math.max(0, d - tip) / slope : h, off = map[c] - low;
        if (!(off > 1e-4)) continue;
        if (!g) out.rapid = Math.max(out.rapid, off); else came[dx * y - dy * x > 0 ? 0 : 1] += off;
        map[c] = low;
      }
    }
    const all = came[0] + came[1], s = out.sides[cut.replace(/ [\d.].*$/, '')] ||= { left: 0, right: 0, all: [0, 0] };
    if (l) { s.all[0] += came[0] * cell * cell; s.all[1] += came[1] * cell * cell; }
    if (l && came[0] > 0.8 * all) s.left += all * cell * cell; else if (l && came[1] > 0.8 * all) s.right += all * cell * cell;
  }
  return { ...out, map, nx, ny };
}

test('out of a big block no thin rib is left where the cutter goes down at rapid to cut round the tabs', () => {
  const block = around(PARTS.slot, 1.5, 0.1), asked = { block, material: 'steel', clamps: { size: [0.8, 1.5, 0.5], at: null } }, m = make(PARTS.slot, { ...asked, cutFree: false });
  assert.ok(m.ok && m.clamps.length === 2 && m.cuts.some((c) => /^OUTLINE/.test(c.title) && c.notes.some((t) => /^light/.test(t)) && c.notes.some((t) => /tabs/.test(t))), JSON.stringify(m.cuts));
  // (the rib was 0.003 wide and as high as the block)
  assert.ok(cutIn(movesOf(m.program), block, [0.6, 2.64, 0.9, 2.74], 0.001, TOOLS).rapid < 1e-3);
  // (and as it is held by clamps now: cut free by a ring)
  const ring = make(PARTS.slot, asked);
  assert.ok(ring.ok && ring.ring && /^CUT IT FREE/.test(ring.cuts.at(-1).title), JSON.stringify(ring.cuts.map((c) => c.title)));
  assert.ok(cutIn(movesOf(ring.program), block, [0.6, 2.64, 0.9, 2.74], 0.001, TOOLS).rapid < 1e-3);
});
test('round a part in a block hardly bigger the quick clearing goes past metal it has not cut at feed', () => {
  const tools = table([[15, 0.98425, '25 mm end mill, carbide']]), block = around(PARTS.box, 0.05), m = make(PARTS.box, { block, tools });
  assert.ok(m.ok && m.cuts[0].notes.some((t) => /^light/.test(t)));
  for (const w of [[9.99, 1, 10.06, 7], [-0.06, 1, 0.01, 7]]) assert.ok(cutIn(movesOf(m.program), block, w, 0.002, tools).rapid < 1e-3, w.join());
});
test('over curved faces a cutter does not come down at rapid on a rib that its map of heights can not see', () => {
  // a rib 0.01 wide and 1 high beside a place that is clear for the map
  const nx = 200, ny = 100, cell = 0.01, m = { X0: 0, Y0: 0, nx, ny, cx: cell, cy: cell, cell, metal: new Float32Array(nx * ny).fill(-1), most: new Float32Array(nx * ny).fill(-1) };
  for (let j = 0; j < ny; j++) m.most[j * nx + 75] = 0;
  const moves = [{ g: 0, x: 1, y: 0.5 }, { g: 0, z: 0.1 }, { g: 0, z: -0.95 }, { g: 1, z: -1.1, f: 'down' }, { g: 1, x: 1.5, y: 0.5, f: 'cut' }, { g: 0, z: 0.1 }, { g: 0, x: 1.5, y: 0.5 }, { g: 0, z: -0.95 }];
  const out = slowDown(moves, m, 0.5);
  assert.deepEqual(out.slice(2, 4).map(({ g, z, f }) => [g, +z.toFixed(3), f]), [[0, 0.02, undefined], [1, -0.95, 'cut']]);
  assert.deepEqual(out.slice(-1), moves.slice(-1));                 // clear there: at rapid as before
  assert.equal(slowDown(null, m, 0.5), null);
  // standing on more than a rib: slowly
  const full = { ...m, most: new Float32Array(nx * ny).fill(0) };
  assert.equal(slowDown(moves, full, 0.5)[3].f, 'down');
});

test('a chamfer that ends right on a floor is cut; one that can not be is left out and named, and the rest is made', () => {
  const m = make(PARTS.ring, { partial: false }), c = m.cuts.find((q) => /^CHAMFER/.test(q.title)), [x, y] = sizeOf(PARTS.ring);
  assert.ok(m.ok && c && Math.abs(c.z + 0.1) < 1e-6, JSON.stringify([m.errors, m.warnings, c]));
  // the ring as it was drawn: 0.4 wide at the top, 0.5 on the floor, and that floor untouched beside it
  const { map, nx } = cutIn(movesOf(m.program), around(PARTS.ring, 0), [x / 2 - 0.7, y / 2 - 0.7, x / 2 + 0.7, y / 2 + 0.7], 0.005, TOOLS), at = (d) => map[Math.round(0.7 / 0.005) * nx + Math.round((0.7 + d) / 0.005)];
  for (const [d, z] of [[0.3, 0], [0.45, -0.05], [0.55, -0.1], [-0.45, -0.05], [-0.6, -0.1]]) assert.ok(Math.abs(at(d) - z) < 0.006, `${d}: ${at(d)}`);
  const cuts = make(PARTS.ring).list.cuts, over = Object.fromEntries(cuts.filter((q) => ['pocket', 'rest', 'walls'].includes(q.kind)).map((q) => [q.key, { skip: true }]));
  const n = make(PARTS.ring, { partial: false, leave: true, over, block: around(PARTS.ring, 0.2) });
  assert.ok(n.ok && n.cuts.some((q) => /^OUTLINE/.test(q.title)) && !n.cuts.some((q) => /^CHAMFER/.test(q.title)), JSON.stringify(n.errors));
  assert.ok(n.warnings.some((t) => /^Not made: CHAMFER .*What is beside it is not cut$/.test(t)), n.warnings.join('\n'));
});

test('a way that only just touches a wall is made again a hair further off, or with another cutter', () => {
  // a wall along x = 0, what is under it stays; the way leans in by a little
  const p = { z: -1, walls: [{ x0: 0, y0: 0, x1: 0, y1: 2 }], blocked: (x) => x < 0 }, way = (by) => (more) => [{ g: 0, x: 0.125 - by + more / 2, y: 0.5 }, { g: 0, z: -1 }, { g: 1, x: 0.125 - by + more / 2, y: 1.5, f: 'wall' }];
  const r = checked(p, way(0.0006), 0.25, 0);
  assert.ok(Math.abs(r.hair - 0.0008) < 1e-6 && Math.abs(r.path[0].x - 0.1252) < 1e-6);
  assert.equal(checked(p, way(0), 0.25, 0).hair, 0);
  assert.throws(() => checked(p, way(0.01), 0.25, 0), /touched a wall/);
  assert.throws(() => checked(p, () => way(0.0006)(0), 0.25, 0), /touched a wall/);       // (nothing to make it further off with)
  const mill = (tool, diameter) => ({ tool, diameter, use: 'mill' }), all = [mill(1, 0.125), mill(2, 0.1875), mill(3, 0.25), mill(5, 0.375)], v = { tool: all[2] }, run = (good) => () => (good.includes(v.tool.tool) ? { path: [] } : { error: 'its path touched a wall' });
  assert.equal(another(v, all, all[3], run([1, 5])).instead.tool, 3);
  assert.equal(v.tool.tool, 1);
  v.tool = all[2];
  assert.ok(another(v, all, all[2], run([5])).r.error && v.tool.tool === 3);              // no bigger than the one that clears it
  assert.equal(another(v, all, all[3], run([3])).instead, null);
});

// (a ball's passes that are no closed curves go there and back, one beside the other)
test('against the feed: the metal comes off on the other side of the cutter everywhere, and the same part comes out', () => {
  assert.equal(cleanMachine({ against: true }).against, true);
  assert.equal('against' in cleanMachine({ against: 'yes' }), false);
  const { against, ...USUAL } = AGAINST, kinds = new Set();
  let faced = 0;
  for (const [part, by] of [[PARTS.slot, 0.3], [PARTS.ring, 1], [FIXTURE('part_chamfer'), 0.1], [FIXTURE('part_fillet'), 0]]) {
    const block = around(part, by, 0.05), box = [...block.min.slice(0, 2), ...block.max.slice(0, 2)], cell = Math.max(0.012, (block.max[0] - block.min[0]) / 300), tools = [...TOOLS, ...table([[41, 0.25, '[BULL R0.0295] 1/4 end mill, corner radius 0.75 mm']])];
    const [usual, other] = [USUAL, AGAINST].map((machine) => make(part, { block, machine, tools })), [a, b] = [usual, other].map((m) => { assert.ok(m.ok, m.errors.join()); return cutIn(movesOf(m.program), block, box, cell, tools); });
    assert.equal(make(part, { block, machine: { ...USUAL, against: false }, tools }).program, usual.program);
    assert.deepEqual(other.cuts.map((c) => c.title), usual.cuts.map((c) => c.title));
    assert.match(other.program, /CUT AGAINST THE FEED/);
    assert.ok(a.rapid < 0.004 && b.rapid < 0.004, `${a.rapid} ${b.rapid}`);
    for (const [t, s] of Object.entries(a.sides)) if (!/^BALL/.test(t) && s.left + s.right > 1e-3) { kinds.add(t); assert.ok(s.left < 0.12 * s.right, `${t} usual: ${JSON.stringify(s)}`); }
    for (const [t, s] of Object.entries(b.sides)) if (!/^BALL/.test(t) && s.left + s.right > 1e-3) assert.ok(s.right < 0.12 * s.left, `${t} against: ${JSON.stringify(s)}`);
    // (a face mill has most of its width in the metal: the wider side of that counts)
    if (a.sides.FACE) { const [[l, r], [m, s]] = [a.sides.FACE.all, b.sides.FACE.all]; faced += 1; assert.ok(r > 1.5 * l && m > 1.5 * s, `FACE: ${[l, r, m, s]}`); }
    let off = 0;
    // (the part itself: beside it, on the tabs' slopes, and in corners the cutter comes the other way)
    const [px, py] = sizeOf(part), within = (c) => { const x = box[0] + (c % a.nx + 0.5) * cell, y = box[1] + (Math.floor(c / a.nx) + 0.5) * cell; return x > cell && x < px - cell && y > cell && y < py - cell; };
    for (let c = 0; c < a.map.length; c++) if (within(c) && Math.abs(a.map[c] - b.map[c]) > 0.01) off += 1;
    assert.ok(off < 0.004 * a.map.length, `${off} of ${a.map.length} squares are not the same, ${JSON.stringify(sizeOf(part))}`);
  }
  for (const t of ['OPEN POCKET', 'POCKET', 'WALLS OF POCKET', 'OUTLINE', 'FINISH THE OUTLINE', 'BORE', 'CHAMFER']) assert.ok(kinds.has(t), `${t}: ${[...kinds]}`);
  assert.ok(faced > 1);
  assert.ok([...kinds].some((t) => /^FILLET/.test(t)), [...kinds].join());
});
test('against the feed in the conversational program: its own cycles go the other way round, too', () => {
  const part = FIXTURE('part_chamfer'), [usual, other] = [{ ...AGAINST, against: false }, AGAINST].map((machine) => make(part, { out: 'dp', machine, block: around(part, 0.1) }).program), frames = (s) => [...s.matchAll(/\((3|4)\)[^$]*?(C\dD\d)/g)].map((m) => m[2]);
  const [a, b] = [frames(usual), frames(other)], turned = { C1D1: 'C2D0', C1D0: 'C2D1' };
  assert.ok(a.length > 2);
  assert.deepEqual(b, a.map((w) => turned[w]));
  assert.ok(/CUT AGAINST THE FEED/.test(other) && !/AGAINST/.test(usual));
});
