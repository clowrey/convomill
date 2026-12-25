// A program for a part with nobody there to choose (planner/part_make.js): it is right, or it says what it can't make.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../planner/part_make.js';
import { minutesOf } from '../../planner/other-ways/part_fewer.js';
import { toolUse } from '../../planner/part_cam.js';
import { narrowest } from '../../planner/pockets/part_pockets.js';
import { withBox, traceLoops, at, distance } from '../../planner/pockets/part_offset.js';
import { findOutline } from '../../planner/outside/part_outline.js';
import { parseToolCommentProfile } from '../../page/tools/tools.js';
import { placePart } from '../../planner/part_geom.js';
import { viewOf } from '../../planner/pockets/part_pockets.js';
import { dropper, metalMap, curvesAt, distances } from '../../planner/surfaces/part_surface.js';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const TABLE = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [15, 1, '1 in end mill'], [22, 0.5, '[CHAMFER 90] spot drill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const K = 1 / 25.4;
const TRICKY = { min: [0, 0, -20 * K], max: [90 * K, 60 * K, 0] }, PADS = { min: [0, 0, -1], max: [5, 2, 0] };
const only = (...n) => TABLE.filter((t) => n.includes(t.tool));

/** the G-code's moves in inches, as short steps: [{g, x, y, z, tool}] */
function steps(gcode) {
  const out = [];
  let [x, y, z, g, k, tool, skip] = [0, 0, 5, 0, 1, 0, false];
  for (const raw of gcode.split('\n')) {
    const s = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(s)) { skip = z >= 1; continue; }
    if (/^o\d+ else/.test(s)) { skip = !skip; continue; }
    if (/^o\d+ endif/.test(s)) { skip = false; continue; }
    if (skip) continue;
    const w = {};
    for (const [, a, v] of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else if (a === 'G' && +v === 21) k = K; else w[a] = +v; }
    if (w.T) tool = w.T;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) continue;
    const to = [w.X === undefined ? x : w.X * k, w.Y === undefined ? y : w.Y * k, w.Z === undefined ? z : w.Z * k];
    if (g < 2) {
      const n = Math.max(1, Math.ceil(Math.hypot(to[0] - x, to[1] - y, to[2] - z) / 0.01));
      for (let i = 1; i <= n; i++) out.push({ g, tool, x: x + (to[0] - x) * i / n, y: y + (to[1] - y) * i / n, z: z + (to[2] - z) * i / n });
    } else {
      const c = [x + (w.I || 0) * k, y + (w.J || 0) * k], r = Math.hypot(x - c[0], y - c[1]), a = Math.atan2(y - c[1], x - c[0]);
      let t = Math.atan2(to[1] - c[1], to[0] - c[0]) - a;
      if (g === 3) while (t < 1e-6) t += 2 * Math.PI; else while (t > -1e-6) t -= 2 * Math.PI;
      const n = Math.max(4, Math.ceil(Math.abs(t) * r / 0.01));
      for (let i = 1; i <= n; i++) out.push({ g, tool, x: c[0] + r * Math.cos(a + t * i / n), y: c[1] + r * Math.sin(a + t * i / n), z: z + (to[2] - z) * i / n });
    }
    [x, y, z] = to;
  }
  return out;
}

/** the block cut by the program, held against the part: {deep, left: the most, and where; rapid: the deepest one into metal} */
function cut(part, program, tools, block, cell = 0.01) {
  const k = part.units === 'mm' ? K : 1, { min, max } = block, W = Math.round((max[0] - min[0]) / cell), H = Math.round((max[1] - min[1]) / cell);
  const [dx, dy] = [(max[0] - min[0]) / W, (max[1] - min[1]) / H];
  const want = new Float32Array(W * H).fill(-Infinity), got = new Float32Array(W * H).fill(max[2]);
  let v0 = 0, t0 = 0;
  for (const f of part.faces) {
    for (let t = t0; t < t0 + f.t; t++) {
      const [a, b, c] = [0, 1, 2].map((j) => [0, 1, 2].map((q) => part.verts[(v0 + part.tris[t * 3 + j]) * 3 + q] * k));
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(d) < 1e-14) continue;
      for (let j = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - min[1]) / dy - 1)); j < Math.min(H, (Math.max(a[1], b[1], c[1]) - min[1]) / dy + 1); j++) {
        for (let i = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - min[0]) / dx - 1)); i < Math.min(W, (Math.max(a[0], b[0], c[0]) - min[0]) / dx + 1); i++) {
          const [x, y] = [min[0] + (i + 0.5) * dx, min[1] + (j + 0.5) * dy];
          const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d, w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d;
          if (u >= -1e-9 && w >= -1e-9 && u + w <= 1 + 1e-9) want[j * W + i] = Math.max(want[j * W + i], a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]));
        }
      }
    }
    v0 += f.v; t0 += f.t;
  }
  let rapid = 0;
  for (const m of steps(program)) {
    if (m.z >= max[2]) continue;
    const q = tools.find((t) => t.tool === m.tool), R = q.diameter / 2, prof = parseToolCommentProfile(q.comment, q.diameter), slope = prof.tip_angle ? Math.tan(prof.tip_angle * Math.PI / 360) : 0;
    for (let j = Math.max(0, Math.ceil((m.y - R - min[1]) / dy - 0.5)); j < H && min[1] + (j + 0.5) * dy <= m.y + R; j++) {
      for (let i = Math.max(0, Math.ceil((m.x - R - min[0]) / dx - 0.5)); i < W && min[0] + (i + 0.5) * dx <= m.x + R; i++) {
        const r = Math.hypot(min[0] + (i + 0.5) * dx - m.x, min[1] + (j + 0.5) * dy - m.y);
        if (r > R - (m.g ? 0 : 2e-3)) continue;
        const low = slope ? m.z + r / slope : m.z, c = j * W + i;
        if (got[c] > low) { if (!m.g) rapid = Math.max(rapid, got[c] - low); got[c] = low; }
      }
    }
  }
  const s = { deep: 0, left: 0, rapid };
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      // a wall may be a cell out
      let [low, high] = [Infinity, -Infinity];
      for (let b = Math.max(0, j - 1); b <= Math.min(H - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(W - 1, i + 1); a++) { low = Math.min(low, want[b * W + a]); high = Math.max(high, want[b * W + a]); }
      const h = Math.max(got[j * W + i], min[2]);
      if (Math.max(low, min[2]) - h > s.deep) { s.deep = Math.max(low, min[2]) - h; s.deepAt = [i, j]; }
      if (h - Math.max(high, min[2]) > s.left) { s.left = h - Math.max(high, min[2]); s.leftAt = [i, j]; }
    }
  }
  return s;
}
const right = (part, m, tools, block) => { const s = cut(part, m.program, tools, block); assert.ok(s.deep < 0.003 && s.left < 0.003 && s.rapid < 0.003, JSON.stringify(s)); };

for (const [name, block] of [['part_tricky', TRICKY], ['part_pads', PADS]]) {
  test(`${name}: right with many tools and with few`, () => {
    const part = FIXTURE(name);
    for (const tools of [TABLE, only(1, 3, 22), only(1, 2, 5, 22), only(1, 7, 22)]) {
      const m = makeProgram(part, { tools, block });
      const why = tools.map((t) => 'T' + t.tool).join(' ');
      if (!m.ok) { assert.ok(m.errors.length && !m.program, why); continue; }
      assert.ok(m.tools.every((n) => tools.some((t) => t.tool === n)));
      right(part, m, tools, block);
      // (light, quick cuts may want another cutter; without them both have the same ones, and with them a conversational program is never slower)
      const dp = makeProgram(part, { tools, block, out: 'dp', clock: true }), slow = makeProgram(part, { tools, block, out: 'dp', fast: false, clock: true }), all = (q) => q.clock.minutes + q.clock.changes;
      assert.deepEqual([dp.ok, dp.kind, slow.tools], [true, 'dp', makeProgram(part, { tools, block, fast: false }).tools]);
      assert.ok(dp.tools.every((n) => tools.some((t) => t.tool === n)) && all(dp) <= all(slow) + 0.01, `${why}: ${all(dp)} and ${all(slow)} minutes`);
    }
    assert.ok(makeProgram(part, { tools: TABLE, block }).ok);
  });
}

test('a cutter just as wide as the slot or the groove goes through on its middle line', () => {
  const part = FIXTURE('part_tricky'), m = makeProgram(part, { tools: only(1, 3, 5, 22), block: TRICKY });
  assert.deepEqual(m.errors, []);
  right(part, m, TABLE, TRICKY);
  // and when there is nothing smaller
  const n = makeProgram(part, { tools: [...only(3, 5, 22), { tool: 30, diameter: 5 * K, comment: '[DRILL 118] 5 mm' }], block: TRICKY });
  assert.deepEqual(n.errors, []);
  right(part, n, [...TABLE, { tool: 30, diameter: 5 * K, comment: '[DRILL 118] 5 mm' }], TRICKY);
  assert.ok(n.cuts.some((c) => c.title.startsWith('POCKET 27.00') && c.tool === 3));
});

test('a hole hardly wider than its end mill: down the middle, then round the wall', () => {
  const part = FIXTURE('part_tricky'), m = makeProgram(part, { tools: only(2, 3, 22), block: TRICKY }), bore = m.cuts.find((c) => c.title === 'BORE 5.00');
  assert.deepEqual([m.errors, bore.tool], [[], 2]);
  assert.match(bore.notes.join(), /must cut to its centre/);
  right(part, m, TABLE, TRICKY);
});

test('what no tool can make is named, and there is no program', () => {
  const say = (n, tools, block, more = {}) => { const m = makeProgram(FIXTURE(n), { tools, block, ...more }); assert.deepEqual([m.ok, m.program], [false, '']); return m.errors.join('\n'); };
  assert.match(say('part_tricky', only(7, 22), TRICKY), /POCKET 27\.00 × 27\.00: No end mill in the tool table fits in it: it is 6\.35 wide/);
  assert.match(say('part_tricky', only(1, 3), TRICKY), /COUNTERSINK 12\.00 × 90°: No 90° countersink of 12\.00 or more/);
  // a tool that nobody has said what it is
  assert.match(say('part_tricky', [{ tool: 9, diameter: 0.125, comment: 'sim tool' }, ...only(7, 22)], TRICKY), /T9 3\.17 would fit: if it is an end mill, say so in its comment on TOOLS/);
  assert.match(say('part_pads', TABLE, { min: [0, 0, -1], max: [4, 2, 0] }), /does not fit in the block/);
  assert.match(say('part_pads', TABLE, PADS, { setup: 'side' }), /no setup called side/);
});

test('metal that stays is found whatever the planner thinks; a corner\'s radius is no reason to make nothing', () => {
  const part = FIXTURE('part_pockets'), tools = [...TABLE, { tool: 24, diameter: 0.201, comment: '[DRILL 118] #7' }, { tool: 25, diameter: 0.266, comment: '[DRILL 118] H' }, { tool: 26, diameter: 0.25, comment: '1/4-20 tap' }];
  const all = makeProgram(part, { tools });
  assert.deepEqual(all.errors, []);
  assert.match(all.warnings.join('\n'), /WINDOW 1\.000 × 2\.000: T\d+ leaves its radius in the inside corners/);
  const slot = all.cuts.find((c) => c.title.startsWith('SLOT'));
  const key = (o) => makeProgram(part, { tools, ...o });
  // skipped by hand: said, unless a part of it is all that is wanted
  const cam = { over: {} };
  cam.over['pocket 2.000 4.000 0.300'] = { skip: true };
  const less = key(cam);
  assert.equal(less.ok, false, slot.title);
  assert.match(less.errors.join('\n'), /0\.300 stays uncut at X/);
  const some = key({ ...cam, partial: true });
  assert.ok(some.ok && some.program);
  assert.match(some.warnings.join('\n'), /0\.300 stays uncut at X/);
});

test('what was chosen for a cut stays with it when the program\'s zero is somewhere else, and a typed speed with its tool and material', () => {
  const tools = [...TABLE, { tool: 24, diameter: 0.201, comment: '[DRILL 118] #7' }, { tool: 25, diameter: 0.266, comment: '[DRILL 118] H' }, { tool: 26, diameter: 0.25, comment: '1/4-20 tap' }], key = 'pocket 2.000 4.000 0.300', over = { [key]: { skip: true } };
  const first = makeProgram(FIXTURE('part_pockets'), { tools, over, partial: true }), moved = FIXTURE('part_pockets'), at = moved.setups[0];
  assert.ok(first.list.cuts.find((c) => c.key === key).skip);
  const b = moved.bounds;
  at.origin = [(at.origin === 'corner' || at.origin === 'model' ? b.min[0] : 0) - 0.5, b.min[1] - 0.5, b.max[2]];
  const lostIt = makeProgram(moved, { tools, over, partial: true }), kept = makeProgram(moved, { tools, over, partial: true, was: first.list.cuts });
  assert.equal(lostIt.list.cuts.filter((c) => c.skip).length, 0);
  assert.deepEqual(kept.list.cuts.filter((c) => c.skip).map((c) => c.title), first.list.cuts.filter((c) => c.skip).map((c) => c.title));
  assert.equal(Object.keys(kept.over).length, 1);
  // a speed and a feed
  const c = makeProgram(FIXTURE('part_pockets'), { tools, partial: true }).list.cuts.find((q) => q.kind === 'pocket'), typed = { [c.key]: { rpm: 1234, feed: 5, by: `T${c.tool} aluminum` } }, now = (o) => { const m = makeProgram(FIXTURE('part_pockets'), { tools, over: typed, partial: true, ...o }), q = m.list.cuts.find((x) => x.key === c.key); return [q.rpm, q.feed, m.warnings.some((w) => /typed for .* is not used/.test(w))]; };
  assert.deepEqual(now({}), [1234, 5, false]);
  const steel = now({ material: 'steel' });
  assert.ok(steel[0] !== 1234 && steel[1] !== 5 && steel[2]);
});

test('a speed somebody wants for good counts for that tool, material and kind of work', () => {
  const tools = [...TABLE, { tool: 24, diameter: 0.201, comment: '[DRILL 118] #7' }, { tool: 25, diameter: 0.266, comment: '[DRILL 118] H' }, { tool: 26, diameter: 0.25, comment: '1/4-20 tap' }];
  const made = (mine, o = {}) => makeProgram(FIXTURE('part_pockets'), { tools, machine: { rapid: 100, accel: 10, change: 0, mine }, ...o }).list.cuts, plain = made(undefined), c = plain.find((q) => q.group === 'clear'), key = `${c.tool} aluminum clear`;
  assert.ok(!plain.some((q) => q.mine));
  const wide = tools.find((t) => t.tool === c.tool).diameter, mine = made({ [key]: [0.5, 1.2, wide], 'rubbish': [1, 2, 1], '7 aluminum clear x': [5, 5, 1] });
  for (const q of mine) assert.equal(!!q.mine, q.tool === c.tool && q.group === 'clear', q.title);
  // so many times what is planned for each cut: one that takes more metal at once stays the slower one
  for (const q of mine.filter((v) => v.mine)) { const was = plain.find((v) => v.key === q.key); assert.deepEqual([q.plan, q.rpm], [was.plan, Math.round(was.rpm / 2)]); assert.ok(Math.abs(q.feed / was.feed - 1.2) < 0.03, `${q.feed} ${was.feed}`); }
  assert.ok(!made({ [key]: [0.5, 1.2, wide] }, { material: 'steel' }).some((q) => q.mine));
  // under this number there is another cutter by now; one that was measured is still the same
  assert.ok(!made({ [key]: [0.5, 1.2, wide * 0.5] }).some((q) => q.mine) && made({ [key]: [0.5, 1.2, wide * 0.99] }).some((q) => q.mine));
  // what is typed for one cut goes before it, as long as it is for this cutter
  const one = (by) => made({ [key]: [0.5, 1.2, wide] }, { over: { [c.key]: { rpm: 2222, by } } }).find((q) => q.key === c.key);
  assert.deepEqual([`T${c.tool} aluminum`, `T${c.tool} aluminum ${wide}`, `T${c.tool} aluminum ${wide * 2}`, `T${c.tool} steel ${wide}`].map((by) => [one(by).rpm === 2222, !!one(by).mine]), [[true, false], [true, false], [false, true], [false, true]]);
});

test('where a drill\'s point just comes out underneath is no window to be milled', () => {
  const m = makeProgram(FIXTURE('part_tip'), { tools: [...TABLE, { tool: 30, diameter: 0.159, comment: '[DRILL 118] #21 drill' }, { tool: 31, diameter: 0.19, comment: '#10-32 tap' }, { tool: 32, diameter: 0.02, comment: '0.02 end mill' }] });
  assert.deepEqual([m.errors, m.cuts.map((c) => c.title).filter((t) => !/^SPOT/.test(t))], [[], ['DRILL 0.159', 'TAP #10-32']]);
});

test('corners tighter than any end mill: said, and no program', () => {
  const part = FIXTURE('part_pockets'), m = makeProgram(part, { tools: only(7).concat({ tool: 24, diameter: 0.201, comment: '[DRILL 118] #7' }, { tool: 25, diameter: 0.266, comment: '[DRILL 118] H' }, { tool: 26, diameter: 0.25, comment: '1/4-20 tap' }) });
  assert.equal(m.ok, false);
  assert.match(m.errors.join('\n'), /corners of radius 0\.2\d* need an end mill of 0\.4\d* or less|No end mill in the tool table fits/);
});

test('the conversational says that its numbers are mm, before it moves', () => {
  const lines = makeProgram(FIXTURE('part_tricky'), { tools: TABLE, block: TRICKY, out: 'dp' }).program.split('\n');
  assert.equal(lines[1], 'N2(S)P1$');
  assert.ok(!makeProgram(FIXTURE('part_pads'), { tools: TABLE, block: PADS, out: 'dp' }).program.includes('(S)'));
  // a frame's corner radius is never more than half its width, however the numbers round
  for (const l of lines) { const f = l.match(/\(3\)X([\d.]+)Y([\d.]+)R([\d.]+)/); if (f) assert.ok(+f[3] <= Math.min(+f[1], +f[2]) / 2 + 1e-9, l); }
});

test('the narrowest way is measured between walls that face each other', () => {
  const line = (x0, y0, x1, y1) => withBox({ x0, y0, x1, y1 });
  const p = { walls: [line(0, 0, 3, 0), line(3, 0, 3, 1), line(3, 1, 0, 1), line(0, 1, 0, 0), line(1, 0.7, 2, 0.7), line(2, 0.7, 2, 1), line(1, 1, 1, 0.7)], blocked: (x, y) => x <= 0 || x >= 3 || y <= 0 || y >= 1 || (x > 1 && x < 2 && y > 0.7) };
  assert.ok(Math.abs(narrowest(p).narrow - 0.7) < 1e-9);
});

test('a face mill is for facing, whatever else it could be', () => {
  const use = (comment, d = 2) => toolUse({ comment, profile: parseToolCommentProfile(comment, d) });
  assert.deepEqual(['2 in face mill', '[FLAT] shell mill', 'fly cutter', '1/2 end mill'].map((c) => use(c)), ['face', 'face', 'face', 'mill']);
});

// ---- curved faces
const BALLS = [[29, 0.125, '[BALL] 1/8 ball end mill'], [30, 0.25, '[BALL] 1/4 ball end mill'], [31, 0.5, '[BALL] 1/2 ball end mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));

test('a ball let down on a rounded edge stops where it touches it', () => {
  const part = FIXTURE('part_curves'), drop = dropper(viewOf(part, part.setups[0])), r = 0.125;
  for (const R of [0.0625, 0.125, 0.25]) {
    assert.ok(Math.abs(drop(1.6, 0.8, R).z) < 1e-9);                              // on the flat top
    for (const s of [0.03, 0.09, r, r + 0.6 * R, r + 0.95 * R]) {                 // over the front edge, whose round begins at Y -0.875
      const z = Math.sqrt((r + R) ** 2 - s ** 2) - r - R;
      assert.ok(Math.abs(drop(0, -0.875 - s, R).z - z) < 0.0012, `${R} ${s}`);
    }
    assert.equal(drop(0, -1 - R - 0.001, R).z, -Infinity);
  }
});

test('curved faces are cut with a ball end mill, to a few ten-thousandths and never into the part', () => {
  const part = FIXTURE('part_curves'), tools = [...TABLE, ...BALLS], m = makeProgram(part, { tools }), titles = m.cuts.map((c) => `${c.title} T${c.tool}`);
  assert.deepEqual(m.errors, []);
  for (const t of [/POCKET 1\.400 × 1\.000 T/, /CLEAR OVER THE CURVES T/, /BALL MILL .* T30/, /BALL MILL ROUNDED EDGES, 8 FACES T31/]) assert.ok(titles.some((q) => t.test(q)), `${t} in ${titles}`);
  // the rounds outside come after the outline, everything else before it
  const at = (t) => titles.findIndex((q) => t.test(q));
  assert.ok(at(/ROUNDED EDGES/) > at(/FINISH THE OUTLINE/) && at(/HOLLOW|CURVED/) < at(/^OUTLINE/), titles.join());
  assert.ok(m.program.split('\n').length < 2500, 'arcs, not thousands of short lines');

  const view = viewOf(part, part.setups[0]), drop = dropper(view), box = placePart(part, part.setups[0], 'inch').bounds, stock = { x0: box.min[0], y0: box.min[1], x1: box.max[0], y1: box.max[1] };
  const ways = new Map(), dia = new Map(tools.map((t) => [t.tool, t]));
  for (const s of steps(m.program)) {
    const t = dia.get(s.tool), R = t.diameter / 2, ball = s.tool >= 29;
    if (ball && s.g && s.z < 0.09) assert.ok(s.z > drop(s.x, s.y, R - 8e-4).z - 1.6e-3, `T${s.tool} at X${s.x} Y${s.y} Z${s.z}`);
    const last = ways.get(ways.size - 1);
    const now = last && last.tool === t ? last : (ways.set(ways.size, { kind: ball ? 'surface' : 'pocket', tool: t, at: [{ path: [] }] }), ways.get(ways.size - 1));
    now.at[0].path.push({ g: s.g ? 1 : 0, x: s.x, y: s.y, z: s.z });
  }
  const g = metalMap(view, stock, stock, 0, [...ways.values()]);
  let [left, cut] = [0, 0];
  for (let j = 1; j < g.ny - 1; j++) for (let i = 1; i < g.nx - 1; i++) {
    const near = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => g.part[(j + a) * g.nx + i + b]));
    if (near.includes(-Infinity)) continue;
    // the slope's and the groove's sharp corners at their upright ends keep the ball's radius
    const [x, y] = [g.X0 + (i + 0.5) * g.cell, Math.abs(g.Y0 + (j + 0.5) * g.cell)];
    if (x > 0.2 && x < 1.52 && y < 0.62 && (y > 0.42 || x > 1.41)) continue;
    left = Math.max(left, g.metal[j * g.nx + i] - Math.max(...near));
    cut = Math.max(cut, Math.min(...near) - g.metal[j * g.nx + i]);
  }
  assert.ok(left < 0.004 && cut < 6e-4, `${left} left, ${cut} into the part`);
});

test('rounds that meet at a sharp corner: the ball rolls round it', () => {
  const part = FIXTURE('part_mitre'), drop = dropper(viewOf(part, part.setups[0])), [w, h] = [80 * K, 50 * K];
  for (const block of [undefined, { min: [-0.2, -0.2, -20 * K], max: [w + 0.2, h + 0.2, 0] }]) {
    for (const ball of BALLS) {
      const m = makeProgram(part, { tools: [...TABLE, ball], block });
      assert.deepEqual(m.errors, [], ball.comment);
      const ways = steps(m.program).filter((s) => s.tool === ball.tool && s.g && s.z < 0);
      for (const s of ways) assert.ok(s.z > drop(s.x, s.y, ball.diameter / 2 - 8e-4).z - 1.6e-3, `X${s.x} Y${s.y} Z${s.z}`);
      // it comes by all four corners
      for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h]]) assert.ok(ways.some((s) => Math.hypot(s.x - x, s.y - y) < ball.diameter), `${x} ${y}`);
    }
  }
});

test('the small ball says that it only cuts the corners when a bigger one really goes first', () => {
  const part = FIXTURE('part_curves'), tools = [...TABLE, { tool: 32, diameter: 0.125, comment: '[BALL] 1/8 ball end mill' }, { tool: 31, diameter: 0.25, comment: '[BALL] 1/4 ball end mill' }], ONLY = /only the corners that the bigger ball leaves/;
  const small = (over) => makeProgram(part, { tools, partial: true, over }).list.cuts.find((c) => c.key === 'ball 0.125');
  assert.match(small({}).notes.join(), ONLY);
  for (const o of [{ skip: true }, { tool: 32 }]) assert.doesNotMatch(small({ 'ball 0.250': o }).notes.join(), ONLY, JSON.stringify(o));
});

test('without a ball end mill curved faces are an error that says so; skipped they are named', () => {
  const part = FIXTURE('part_curves'), m = makeProgram(part, { tools: TABLE });
  assert.equal(m.ok, false);
  assert.match(m.errors.join('\n'), /BALL MILL .*: No ball end mill in the tool table: put \[BALL\] in its comment on TOOLS/);
});

test('a chamfer without a chamfer tool is made with a ball', () => {
  const tools = [...TABLE.filter((t) => t.tool !== 22), ...BALLS], m = makeProgram(FIXTURE('part_chamfer'), { tools });
  assert.ok(m.cuts.some((c) => /BALL MILL/.test(c.title)) && !m.cuts.some((c) => /^CHAMFER/.test(c.title)));
});

test('distances and curves over a map', () => {
  const n = 41, mark = new Uint8Array(n * n);
  mark[20 * n + 20] = 1;
  const away = distances(mark, n, n, 0.1), [ring, ...more] = curvesAt({ X0: 0, Y0: 0, nx: n, ny: n, cell: 0.1 }, away, 1);
  assert.ok(Math.abs(away[20 * n + 30] - 1) < 1e-6 && Math.abs(away[0] - 2 * Math.SQRT2) < 1e-6);
  assert.ok(ring.closed && !more.length);
  let turn = 0;
  ring.pts.forEach(([x, y], i) => { assert.ok(Math.abs(Math.hypot(x - 2.05, y - 2.05) - 1) < 0.01); const [a, b] = ring.pts[(i + 1) % ring.pts.length]; turn += (x - 2.05) * (b - 2.05) - (a - 2.05) * (y - 2.05); });
  assert.ok(turn < 0, 'the far side on the left: clockwise');
});

// ------------------------------------------------------------------ parts that are round all along their sides
test('curves traced on a grid: closed, exact, few lines and arcs, with their corners', () => {
  const g = { X0: -1.5, Y0: -1.5, cx: 0.0107, cy: 0.0107, nx: 281, ny: 281 };
  const trace = (off) => { const on = (x, y) => off(x, y) < 0; return traceLoops(g, (i, j) => on(g.X0 + (i + 0.5) * g.cx, g.Y0 + (j + 0.5) * g.cy), on); };
  const shapes = [[(x, y) => Math.hypot(x, y) - 1, 3], [(x, y) => Math.max(Math.abs(x), Math.abs(y)) - 0.9, 4], [(x, y) => Math.max(Math.abs(x + y), Math.abs(x - y)) / Math.SQRT2 - 0.8, 4],
    [(x, y) => Math.hypot(Math.max(Math.abs(x) - 0.6, 0), y) - 0.4, 6]];
  for (const [off, most] of shapes) {
    const loops = trace(off);
    assert.equal(loops.length, 1);
    const [l] = loops;
    assert.ok(l.length <= most, `${l.length} pieces`);
    l.forEach((e, i) => {
      const [p, q] = [at(e, 1), at(l[(i + 1) % l.length], 0)];
      assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9);
      for (let k = 0; k <= 20; k++) assert.ok(Math.abs(off(...at(e, k / 20))) < 1.6e-4);
    });
    // what is inside is on the left
    let area = 0;
    for (const e of l) for (let k = 0; k < 40; k++) { const [p, q] = [at(e, k / 40), at(e, (k + 1) / 40)]; area += (p[0] * q[1] - p[1] * q[0]) / 2; }
    assert.ok(area > 0);
  }
  assert.equal(trace((x, y) => Math.abs(Math.hypot(x, y) - 0.8) - 0.2).length, 2);      // a ring: outside and inside
});

/** a pebble with a flat top and bottom, widest somewhere on its round side; n points round it */
function pebble(n = 90, rows = 16) {
  const verts = [], tris = [], faces = [], R = (a) => 1.3 + 0.25 * Math.cos(3 * a), low = -Math.PI / 6;
  // the side leans, so that it is widest at another height everywhere
  const point = (i, j) => { const a = i / n * 2 * Math.PI, b = low + (Math.PI / 2 - low) * j / rows, r = R(a) - 0.5 + 0.5 * Math.cos(b), z = 0.5 * Math.sin(b) - 0.5; return [2 + r * Math.cos(a) + 0.12 * z * Math.cos(2 * a), 2 + r * Math.sin(a), z]; };
  for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) verts.push(...point(i, j));
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const [a, b, c, d] = [j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i]; tris.push(a, b, c, a, c, d); }
  faces.push({ type: 'BSPLINE', v: n * (rows + 1), t: 2 * n * rows });
  for (const [j, up] of [[rows, true], [0, false]]) {
    for (let i = 0; i < n; i++) verts.push(...point(i, j));
    for (let i = 1; i < n - 1; i++) tris.push(...(up ? [0, i, i + 1] : [0, i + 1, i]));
    faces.push({ type: 'PLANE', v: n, t: n - 2 });
  }
  const all = [0, 1, 2].map((q) => verts.filter((_v, i) => i % 3 === q)), bounds = { min: all.map((v) => Math.min(...v)), max: all.map((v) => Math.max(...v)) };
  return { units: 'inch', verts, tris, faces, edges: [], threads: [], holding: [], notes: [], bounds, setups: [{ name: 'top', face: '+Z', origin: 'model' }] };
}

test('a part that is round all along its sides gets its outline: the cutter stays off its widest place, and near it', () => {
  const part = pebble(), p = findOutline(part, part.setups[0]);
  assert.ok(p.shadow);
  // the walls are the part's shadow: every point of the part is inside or on them, and they touch it
  let far = 0;
  const chords = p.walls.flatMap((w) => Array.from({ length: 16 }, (_v, i) => [at(w, i / 16), at(w, (i + 1) / 16)]));
  const inside = (x, y) => chords.reduce((n, [a, b]) => n + ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])), 0) % 2 === 1;
  for (let v = 0; v < part.verts.length; v += 3) { const [x, y] = [part.verts[v], part.verts[v + 1]]; if (!inside(x, y)) far = Math.max(far, distance(p.walls, x, y)); }
  assert.ok(far < 4e-4, `the part reaches ${far} out of its outline`);
  const tools = [...TABLE, { tool: 30, diameter: 0.25, comment: '[BALL] 1/4 ball end mill' }], seen = [];
  const block = { min: [part.bounds.min[0] - 0.1, part.bounds.min[1] - 0.1, part.bounds.min[2]], max: [part.bounds.max[0] + 0.1, part.bounds.max[1] + 0.1, 0] };
  const made = makeProgram(part, { tools, block, out: 'ngc', partial: true, name: 'PEBBLE' }, (share, words) => seen.push([share, words]));
  assert.ok(made.ok, made.errors.join());
  assert.ok(made.cuts.some((c) => /^OUTLINE/.test(c.title)) && made.cuts.some((c) => /^FINISH THE OUTLINE/.test(c.title)), made.cuts.map((c) => c.title).join());
  let least = Infinity;
  for (const s of steps(made.program)) if (s.g && s.z < -0.55 && s.tool !== 30) least = Math.min(least, distance(p.walls, s.x, s.y) - tools.find((t) => t.tool === s.tool).diameter / 2);
  assert.ok(least > -3e-4 && least < 1e-3, `the cutter comes ${least} from the part`);
  // whoever waits is told how far it is, never backwards
  assert.ok(seen.length > 5 && seen.every(([v, w], i) => v >= 0 && v <= 1 && w && (!i || v >= seen[i - 1][0] - 1e-9)), JSON.stringify(seen));
});

test('a rib far thinner than the planner looks is not milled off a rounded part', () => {
  const part = pebble(), y = 2.0137, half = 0.004;         // 0.008 in thick, out of its right side
  const [x0, x1] = [3.3, 4.2], v = [[x0, y - half, -0.7], [x1, y - half, -0.7], [x1, y + half, -0.7], [x0, y + half, -0.7], [x0, y - half, -0.2], [x1, y - half, -0.2], [x1, y + half, -0.2], [x0, y + half, -0.2]];
  for (const q of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5]]) { for (const i of q) part.verts.push(...v[i]); part.tris.push(0, 1, 2, 0, 2, 3); part.faces.push({ type: 'PLANE', v: 4, t: 2 }); }
  part.bounds.max[0] = Math.max(part.bounds.max[0], x1);
  const p = findOutline(part, part.setups[0]);
  assert.ok(p.shadow && Math.abs(p.near(3.9, y + 0.1) - 0.1 + half) < 1e-5 && p.near(3.9, y) === 0, String(p.near(3.9, y + 0.1)));
  const { min, max } = part.bounds, made = makeProgram(part, { tools: TABLE, out: 'ngc', partial: true, name: 'RIB', block: { min: [min[0] - 0.1, min[1] - 0.1, min[2]], max: [max[0] + 0.1, max[1] + 0.1, 0] } });
  let least = Infinity;
  for (const s of steps(made.program)) if (s.g && s.z < -0.3) least = Math.min(least, p.near(s.x, s.y) - TABLE.find((t) => t.tool === s.tool).diameter / 2);
  assert.ok(least > -3e-4 && least < 0.02, `the cutter comes ${least} from the part`);
});

// parts that were planned wrong once: tests/test-data/parts/part_awkward.json
const AWKWARD = FIXTURE('part_awkward');
const tool = (n, d, comment) => ({ tool: n, diameter: d, comment });
const MILLS = [tool(1, 0.125, '1/8 end mill'), tool(3, 0.25, '1/4 end mill'), tool(5, 0.375, '3/8 end mill'), tool(7, 0.5, '1/2 end mill'), tool(22, 0.5, '[CHAMFER 90] spot drill')];
test('threads are tapped where the shop does that and has a tap for them, and milled where the part says so', () => {
  const part = FIXTURE('part_pockets'), tools = [...TABLE.filter((t) => !/\btap\b|thread mill/i.test(t.comment || '')), tool(90, 0.25, '1/4-20 tap'), tool(91, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill')];
  const by = (method) => ({ ...part, threads: part.threads.map((t) => ({ ...t, method })) }), how = (p, machine) => makeProgram(p, { tools, few: false, machine }).list.cuts.filter((c) => ['tap', 'thread'].includes(c.kind)).map((c) => c.kind);
  assert.deepEqual([how(by('auto'), {}), how(by('auto'), { taps: false }), how(by('thread_mill'), {}), how(by('machine_tap'), { taps: false })], [['tap'], ['thread'], ['thread'], ['tap']]);
});

test('coolant: flood, mist or none, in both kinds of program', () => {
  const part = FIXTURE('part_pads'), codes = (out, coolant) => [...new Set(makeProgram(part, { tools: TABLE, few: false, out, machine: { coolant } }).program.match(/\bM[789]\b/g) || [])].sort().join(' ');
  for (const out of ['ngc', 'dp']) assert.deepEqual([undefined, 'mist', 'none', 'M5'].map((c) => codes(out, c)), ['M8 M9', 'M7 M9', '', 'M8 M9']);
});

test('a light machine cuts less deep and with smaller bites, a stout one more, and the part is the same', () => {
  const part = FIXTURE('part_pockets');
  for (const fast of [true, false]) {
    const made = [0.6, 1, 1.35].map((force) => makeProgram({ ...part, threads: [] }, { tools: TABLE, few: false, fast, machine: { force } }));
    assert.ok(made.every((m) => m.ok), JSON.stringify(made.map((m) => m.errors)));
    const time = made.map((m) => minutesOf(m.program).minutes);
    assert.ok(time[0] > 1.1 * time[1] && time[2] < time[1], `${fast} ${time}`);
    // (other ways to make its holes may be the quicker ones then: nothing more stays on for that)
    assert.ok(made.every((m) => !m.warnings.some((w) => /stays uncut/.test(w))));
  }
});

test('metal that stays is said and is no reason to make nothing, where the page asks for that', () => {
  // (only a wide cutter: the corners of the pockets stay)
  const part = FIXTURE('part_pockets'), tools = TABLE.filter((t) => !/end mill/i.test(t.comment || '') || t.diameter > 0.45);
  const no = makeProgram(part, { tools, few: false }), yes = makeProgram(part, { tools, few: false, leave: true });
  assert.ok(!no.ok && no.errors.length > 0);
  if (no.errors.every((e) => /stays uncut|need an end mill/.test(e))) {
    assert.ok(yes.ok && yes.leaves && yes.program.length > 100, JSON.stringify(yes.errors));
    assert.ok(no.errors.every((e) => yes.warnings.includes(e)));
  } else assert.deepEqual(yes.errors, no.errors.filter((e) => !/stays uncut|need an end mill/.test(e)));
});

const DRILLS = [tool(24, 0.266, '[DRILL 118] H'), tool(25, 0.65625, '[DRILL 118] 21/32'), tool(26, 1, '[DRILL 118] 1 in'), tool(6, 0.5, '[TSLOT H0.04 N0.3] single-point thread mill')];
const blockRound = (part, by) => { const b = placePart({ edges: [], ...part }, part.setups[0], 'inch').bounds; return { min: [b.min[0] - by, b.min[1] - by, b.min[2]], max: [b.max[0] + by, b.max[1] + by, b.max[2]] }; };
test('a part with round corners in a vise: what its jaws hold is no reason to make nothing', () => {
  for (const by of [0.1, 1.2]) { const m = makeProgram(AWKWARD.round, { tools: MILLS, block: blockRound(AWKWARD.round, by) }); assert.deepEqual(m.errors, []); assert.ok(m.ok); }
});
test('a notch no cutter gets into is not taken for the radius a cutter leaves in a corner', () => {
  const m = makeProgram(AWKWARD.notch, { tools: [tool(7, 0.5, '1/2 end mill')], block: blockRound(AWKWARD.notch, 0.1) });
  assert.ok(!m.ok);
  assert.match(m.errors.join(), /stays uncut/);
});
test('a tapped hole with a ledge inside is not drilled through it, and its thread is not forgotten', () => {
  const m = makeProgram(AWKWARD.tapped, { tools: [...MILLS, ...DRILLS], partial: true });
  assert.match([...m.errors, ...m.warnings].join(), /3\/4-10 at .* can't be made: no open, round hole/);
});
test('a hole partly under a lip is made from the other side', () => {
  const [top, bottom] = AWKWARD.lip.setups, tools = [...MILLS, ...DRILLS];
  assert.ok(!makeProgram(AWKWARD.lip, { tools, partial: true, setup: top.name }).cuts.some((c) => /^(DRILL|BORE)/.test(c.title)));
  assert.ok(makeProgram(AWKWARD.lip, { tools, partial: true, setup: bottom.name }).cuts.some((c) => /^(DRILL|BORE) 1\.000/.test(c.title)));
});
test('a drill may come out into a cross hole as far as its point has room', () => {
  const m = makeProgram(AWKWARD.crossed, { tools: [...MILLS, ...DRILLS] });
  assert.deepEqual(m.errors, []);
  assert.ok(m.cuts.some((c) => /^DRILL 0\.266/.test(c.title)));
});

test('how a declared thread is made can be said for the program alone', () => {
  const part = FIXTURE('part_pockets'), tools = [...TABLE.filter((t) => !/tap|thread/i.test(t.comment)), { tool: 91, diameter: 0.18, comment: 'single-point thread mill' }, { tool: 92, diameter: 0.25, comment: '1/4-20 tap' }];
  const made = (threads) => makeProgram(part, { tools, out: 'ngc', name: 'P', partial: true, threads });
  const says = (m) => m.cuts.map((c) => c.title).filter((t) => /1\/4-20/.test(t)).join();
  assert.match(says(made({})), /^TAP 1\/4-20/);
  assert.match(says(made({ '1/4-20': 'thread_mill' })), /^THREAD MILL 1\/4-20/);
  assert.match(says(made({ '1/4-20': 'machine_tap' })), /^TAP 1\/4-20/);
  assert.equal(says(made({ '1/4-20': 'hand_tap' })), '');
  assert.match(says(made({ '1/4-20': 'glue' })), /^TAP 1\/4-20/);
});

test('a round plate with a bay in its side that is narrower at the edge: cut from a ramp, and no ball on the upright side', () => {
  const part = FIXTURE('part_bay'), tools = [...TABLE, { tool: 30, diameter: 0.266, comment: '[DRILL 118] H drill' }, { tool: 31, diameter: 0.5, comment: '[BALL] 1/2 ball end mill' }, { tool: 32, diameter: 0.75, comment: '[CHAMFER 82] 3/4 82-deg countersink' }], size = new Map(tools.map((t) => [t.tool, t.diameter / 2]));
  const round = (x, y, r, keep) => Array.from({ length: 720 }, (_v, i) => [x + r * Math.cos(i * Math.PI / 360), y + r * Math.sin(i * Math.PI / 360)]).filter(keep);
  const edge = [...round(1.5, 1.5, 1.5, ([x, y]) => Math.hypot(x - 2.45, y - 1.5) > 0.6), ...round(2.45, 1.5, 0.6, ([x, y]) => Math.hypot(x - 1.5, y - 1.5) < 1.5)];
  for (const out of ['ngc', 'dp']) {
    const m = makeProgram(part, { tools, out });
    assert.deepEqual([m.errors, m.cuts.some((c) => c.tool === 31)], [[], false]);
    assert.deepEqual(m.cuts.filter((c) => /^COUNTERSINK|^OUTLINE/.test(c.title)).length, 2);
    if (out === 'dp') continue;
    let bay = 0;
    for (const s of steps(m.program)) {
      const R = size.get(s.tool), mid = Math.hypot(s.x - 2.45, s.y - 1.5);
      if (s.z > -0.13 || Math.hypot(s.x - 1.5, s.y - 0.6) < 0.01) continue;          // over the slot's floor, or in the hole
      assert.ok(edge.every(([x, y]) => Math.hypot(x - s.x, y - s.y) > R - 0.002) && !(Math.hypot(s.x - 1.5, s.y - 1.5) < 1.5 && mid > 0.6), `T${s.tool} at ${s.x} ${s.y} ${s.z}`);
      if (mid < 0.5) bay += 1;
    }
    assert.ok(bay > 50);
  }
});

test('what a shop has no tool for is left out when the rest is wanted all the same', () => {
  const words = (m) => m.cuts.map((c) => c.title), few = [tool(1, 0.125, '1/8 end mill'), tool(3, 0.25, '1/4 end mill'), tool(10, 0.1875, '3/16 drill'), tool(12, 0.25, '1/4 drill'), tool(17, 0.25, '1/4 90-deg spot drill')];
  const whole = makeProgram(FIXTURE('part_dowel'), { tools: few });
  assert.equal(whole.ok, false);
  assert.match(whole.errors[0], /REAM 0\.2495.*No reamer/);
  // the hole is there, under size: a drill of its full size would spoil the fit
  const some = makeProgram(FIXTURE('part_dowel'), { tools: few, partial: true });
  assert.ok(some.ok, some.errors.join());
  assert.ok(some.warnings.some((w) => /^Not made: REAM 0\.2495/.test(w)), some.warnings.join());
  assert.ok(!words(some).some((w) => /REAM|0\.2495|0\.250\b/.test(w)), words(some).join());
  assert.ok(some.cuts.some((c) => [...c.notes].some((n) => /left under size: ream it to 0\.2495 by hand/.test(n))));
  // a thread: its hole is made
  const tapped = makeProgram(FIXTURE('part_tip'), { tools: few, partial: true });
  assert.ok(tapped.ok && tapped.warnings.some((w) => /^Not made: THREAD #10-32/.test(w)) && words(tapped).some((w) => /0\.159/.test(w)), words(tapped).join());
  // and with the tool there nothing is left out, though it was before
  const full = makeProgram(FIXTURE('part_dowel'), { tools: [...few, tool(30, 0.2495, '0.2495 reamer')], partial: true, over: { 'ream 0.2495': { skip: true } } });
  assert.ok(words(full).some((w) => /^REAM 0\.2495/.test(w)), words(full).join());
});

test('when no tool here cuts any of it, that is said, and why', () => {
  const m = makeProgram(FIXTURE('part_pockets'), { tools: [tool(9, 3, '3 in end mill'), tool(8, 0.5, '1/2 drill')], partial: true });
  assert.equal(m.ok, false);
  assert.match(m.errors[0], /^None of it can be cut with the tools here\. .*(No end mill|fits)/);
});

test('a thread whose hole no tool here makes is left out with it, and the rest is made', () => {
  const m = makeProgram(FIXTURE('part_pockets'), { tools: [tool(5, 0.5, '1/2 end mill')], partial: true });
  assert.ok(m.ok, m.errors.join());
  assert.ok(m.warnings.some((w) => /^Not made: THREAD 1\/4-20: its hole is left out/.test(w)), m.warnings.join('; '));
  assert.ok(!m.cuts.some((c) => /1\/4-20|THREAD/.test(c.title)));
  // and when nothing may be left out it is still refused
  assert.equal(makeProgram(FIXTURE('part_pockets'), { tools: [tool(5, 0.5, '1/2 end mill')] }).ok, false);
});

test('what no tool here makes is left out once, and is no choice that stays with the program', () => {
  const part = FIXTURE('part_dowel'), mills = TABLE.filter((t) => !/ream/i.test(t.comment || '')), first = makeProgram(part, { tools: mills, partial: true }), other = first.list.cuts.find((c) => !c.skip && c.kind !== 'ream');
  const over = { [other.key]: { feed: 5, by: `T${other.tool} aluminum` } }, some = makeProgram(part, { tools: mills, partial: true, over, was: first.list.cuts });
  assert.match(some.warnings.join('\n'), /^Not made: /m);
  assert.deepEqual(Object.keys(some.over), [other.key]);
  assert.ok(!Object.values(some.over).some((q) => q.skip));
});
