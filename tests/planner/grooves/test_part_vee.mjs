// V grooves (planner/grooves/part_vee.js): which are found, with what they are cut, and what the G-code leaves: it is cut here in a map of heights of its own and held
// against the part's own height at the same places. The parts: tests/test-data/parts-in-python/part_vee.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { veesOf, pointOf } from '../../../planner/grooves/part_vee.js';
import { makeProgram } from '../../../planner/part_make.js';
import { toolUse } from '../../../planner/part_cam.js';
import { heightsAt, skinOf } from '../../../planner/holes/part_holes.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_vee.json', import.meta.url), 'utf8'));
const tool = (n, diameter, comment) => { const t = { tool: n, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }; return { ...t, use: toolUse(t) }; };
const MILLS = [tool(1, 0.125, '1/8 end mill'), tool(2, 0.1875, '3/16 end mill'), tool(3, 0.25, '1/4 end mill'), tool(5, 0.375, '3/8 end mill'), tool(7, 0.5, '1/2 end mill')], BALLS = [tool(30, 0.125, '[BALL] 1/8 ball end mill'), tool(31, 0.0625, '[BALL] 1/16 ball end mill'), tool(32, 0.25, '[BALL] 1/4 ball end mill')];
const V90 = tool(45, 0.5, '[CHAMFER 90] 1/2 chamfer mill'), V60 = tool(50, 0.5, '[CHAMFER 60] 1/2 chamfer mill'), SMALL = tool(43, 0.25, '[CHAMFER 90] 1/4 chamfer mill'), BLUNT = tool(46, 0.5, '[CHAMFER 90 T0.03] 1/2 chamfer mill'), SPOT = tool(22, 0.5, '[CHAMFER 90] 1/2 spot drill'), SINK = tool(61, 0.5, '[CHAMFER 90] 1/2 countersink'), V120 = tool(51, 0.5, '[CHAMFER 120] 1/2 chamfer mill'), WIDE = tool(48, 0.75, '[CHAMFER 90] 3/4 chamfer mill'), CENTER = tool(62, 0.25, '[CHAMFER 90 T0.1] #3 center drill');
const TOOLS = [...MILLS, ...BALLS, V90, V60, SMALL], BLOCKS = [0, 0.4];
const make = (name, o = {}) => makeProgram(PARTS[name], { tools: TOOLS, material: 'aluminum', name, partial: true, few: false, ...o });
const sizeOf = (name) => { const { min, max } = PARTS[name].bounds, k = PARTS[name].units === 'mm' ? 1 / 25.4 : 1; return max.map((v, i) => (v - min[i]) * k); };
const around = (name, by) => { const [x, y, z] = sizeOf(name); return { min: [-by, -by, -z], max: [x + by, y + by, 0] }; };
const grooves = (m) => m.cuts.filter((c) => /V GROOVE/.test(c.title)), titles = (m) => m.cuts.map((c) => `${c.title} T${c.tool}`);

/** the moves of a G-code program in inches, arcs as straight pieces: [{g, a, b, tool}] */
function movesOf(text) {
  const out = [];
  let [g, k, t, at, skip] = [0, 1, 0, [0, 0, 9], false];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(line)) skip = true; else if (/^o\d+ e/.test(line)) skip = false;
    if (skip || /^o/.test(line)) continue;
    const w = {};
    for (const [, a, v] of line.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) if (a === 'G' && +v < 4) g = +v; else if (a === 'G' && v === '21') k = 1 / 25.4; else w[a] = +v;
    if (w.T) t = w.T;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) continue;
    const to = ['X', 'Y', 'Z'].map((a, i) => (a in w ? w[a] * k : at[i]));
    if (g < 2) out.push({ g, a: at, b: to, tool: t }); else {
      const c = [at[0] + (w.I || 0) * k, at[1] + (w.J || 0) * k], r = Math.hypot(at[0] - c[0], at[1] - c[1]), a0 = Math.atan2(at[1] - c[1], at[0] - c[0]);
      let sw = Math.atan2(to[1] - c[1], to[0] - c[0]) - a0;
      if (g === 3) while (sw < 1e-6) sw += 2 * Math.PI; else while (sw > -1e-6) sw -= 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(sw) * 12));
      for (let i = 1, was = at; i <= n; i++) { const p = i < n ? [c[0] + r * Math.cos(a0 + sw * i / n), c[1] + r * Math.sin(a0 + sw * i / n), at[2] + (to[2] - at[2]) * i / n] : to; out.push({ g, a: was, b: p, tool: t }); was = p; }
    }
    at = to;
  }
  return out;
}
/** {deep: how far it cuts into the part, left: how much stands over it in the end, where: at X, Y, fast: rapid through metal}, looked at in places all over it, none of them on an edge */
function measured(name, m, by = 0, cell = 0.031) {
  const part = PARTS[name], { tri } = skinOf(part, part.setups[0]), [x1, y1] = sizeOf(name), nx = Math.round((x1 + 2 * by) / cell), ny = Math.round((y1 + 2 * by) / cell), map = new Float64Array(nx * ny), X = (i) => -by + (i + 0.4871) * (x1 + 2 * by) / nx, Y = (j) => -by + (j + 0.5133) * (y1 + 2 * by) / ny, r = { deep: 0, left: 0, fast: 0, where: '' };
  const TINY = 1e-3;
  for (const { g, a, b, tool: n } of movesOf(m.program)) {
    if (Math.min(a[2], b[2]) >= 0) continue;
    const t = TOOLS.concat(BLUNT, SPOT, V120, WIDE, tool(9, 0.75, '3/4 end mill')).find((q) => q.tool === n), R = t.diameter / 2, p = pointOf(t), ball = t.use === 'ball', [dx, dy, dz] = [0, 1, 2].map((i) => b[i] - a[i]), steps = Math.abs(dz) < 1e-6 ? 1 : Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 0.02));
    for (let s = 0; s < steps; s++) {
      const ax = a[0] + dx * s / steps, ay = a[1] + dy * s / steps, ex = dx / steps, ey = dy / steps, l2 = ex * ex + ey * ey, z = Math.max(a[2] + dz * s / steps, a[2] + dz * (s + 1) / steps);
      for (let j = Math.max(0, Math.floor((Math.min(ay, ay + ey) - R + by) / (y1 + 2 * by) * ny - 1)); j < Math.min(ny, (Math.max(ay, ay + ey) + R + by) / (y1 + 2 * by) * ny + 1); j++) for (let i = Math.max(0, Math.floor((Math.min(ax, ax + ex) - R + by) / (x1 + 2 * by) * nx - 1)); i < Math.min(nx, (Math.max(ax, ax + ex) + R + by) / (x1 + 2 * by) * nx + 1); i++) {
        const u = l2 ? Math.max(0, Math.min(1, ((X(i) - ax) * ex + (Y(j) - ay) * ey) / l2)) : 0, d = Math.hypot(X(i) - ax - u * ex, Y(j) - ay - u * ey), c = j * nx + i;
        if (d > R) continue;
        const h = ball ? z + R - Math.sqrt(R * R - d * d) : p ? z + Math.max(0, d - p.e) / p.k : z;
        if (map[c] - h > TINY) { if (!g && d < R - 2e-3) r.fast = Math.max(r.fast, map[c] - h); map[c] = h; }
      }
    }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const [x, y] = [X(i), Y(j)], hs = heightsAt(tri, x, y);
    if (!hs.length) continue;
    const want = Math.max(...hs), d = map[j * nx + i] - want;
    if (-d > r.deep) { r.deep = -d; r.where = `X${x.toFixed(3)} Y${y.toFixed(3)}`; }
    if (d > r.left) r.left = d;
  }
  return r;
}
/** made to size, without a fault, out of a block of its own size and out of a bigger one */
const right = (name, o = {}, left = 0.004) => BLOCKS.map((by) => {
  const m = make(name, { ...o, block: around(name, by) });
  assert.ok(m.ok, `${name}: ${m.errors}`);
  const r = measured(name, m, by);
  assert.ok(r.deep < 0.0015 && r.fast < 0.002 && r.left < left, `${name}, ${by} bigger all round: ${JSON.stringify(r)} ${titles(m)}`);
  return m;
});

test('which grooves are found: how wide, how deep, their angle and their bottom', () => {
  const all = (name) => veesOf(PARTS[name], PARTS[name].setups[0]).map((g) => [g.kind, +g.wide.toFixed(3), Math.round(g.deg), +g.flat.toFixed(3), +(g.hi - g.lo).toFixed(3)]);
  assert.deepEqual(all('block'), [['sharp', 0.315, 90, 0, 0.157]]);
  assert.deepEqual([all('angled'), all('oneend'), all('closed')], Array(3).fill([['sharp', 0.4, 90, 0, 0.2]]));
  assert.deepEqual([all('vee60').length, all('vee60')[0], all('vee75')[0][2], all('five').length], [2, ['sharp', 0.3, 60, 0, 0.26], 75, 5]);
  assert.deepEqual([all('flat'), all('narrow')], [[['flat', 0.6, 90, 0.25, 0.175]], [['flat', 0.4, 90, 0.05, 0.175]]]);
  assert.deepEqual(all('vblock'), [['slot', 1.6, 90, 0.125, 0.738]]);
  // cut in two by another one it is still one, from side to side
  assert.deepEqual([all('cross').length, veesOf(PARTS.cross, PARTS.cross.setups[0]).map((g) => +(g.to - g.from).toFixed(3))], [2, [3, 3]]);
  const [q] = veesOf(PARTS.unequal, PARTS.unequal.setups[0]);
  assert.deepEqual([q.even, Math.round(q.deg)], [false, 105]);
  // two chamfers over a slot or a pocket, or one slope at the part's edge, are none
  assert.deepEqual([all('slot'), all('pocket'), all('edge')], [[], [], []]);
});

test('which cutters may go along one: a chamfer mill, an engraving cutter or a spot drill, no countersink and no center drill', () => {
  assert.ok([V90, V60, BLUNT, SPOT, tool(9, 0.125, '1/8 engraving cutter 60 deg')].every(pointOf));
  assert.deepEqual([SINK, CENTER, MILLS[0], BALLS[0], tool(8, 0.25, '[DRILL 90] 1/4 drill')].map(pointOf), [null, null, null, null, null]);
  for (const t of [SINK, CENTER]) assert.match(titles(make('block', { tools: [...MILLS, ...BALLS, t] })).join(), /BALL MILL V GROOVE 8\.00 × 90°/, t.comment);
});

test('a V groove is one cut, named for what it is, and right to its bottom: along X, along Y, at an angle, several, crossing', () => {
  for (const name of ['block', 'alongy', 'angled', 'vee60', 'cross', 'five']) for (const m of right(name)) {
    const mine = grooves(m);
    assert.deepEqual([mine.length, mine[0].count], [1, { vee60: 2, cross: 2, five: 5 }[name] || 1], titles(m).join());
    assert.ok(!m.cuts.some((c) => /CHAMFER|BALL|SLOPE/.test(c.title)) && !m.warnings.filter((w) => !/^Nothing holds the part at the end/.test(w)).length, `${titles(m)} ${m.warnings}`);
    assert.match(mine[0].notes.join(), /times through it, the last one light/);
  }
  assert.equal(grooves(make('block'))[0].title, 'V GROOVE 8.00 × 90°');
  assert.deepEqual(right('fine', {}, 0.0005).map((m) => grooves(m)[0].title), Array(2).fill('V GROOVE 0.50 × 90°'));
});

test('no step is deeper than the cutter may go, and the last one is light', () => {
  const steps = (o) => { const m = make('angled', o), t = grooves(m)[0].tool; return [...new Set(movesOf(m.program).filter((q) => q.tool === t && q.g && Math.abs(q.a[2] - q.b[2]) < 1e-6 && q.b[2] < -1e-4).map((q) => +q.b[2].toFixed(4)))]; };
  for (const [material, most] of [['aluminum', 0.125], ['steel', 0.0625]]) {
    const zs = steps({ material, tools: [V90] }), deep = zs.map((z, i) => (i ? zs[i - 1] : 0) - z);
    assert.ok(Math.abs(zs.at(-1) + 0.2) < 1e-4 && Math.abs(deep.at(-1) - 0.006) < 2e-4 && deep.every((d) => d > 0 && d <= most + 1e-6), `${material}: ${zs}`);
  }
});

test('a wide one is cleared in stairs with an end mill first, then both sides are cut', () => {
  for (const name of ['wide', 'wide60', 'vblock']) for (const m of right(name)) {
    const order = titles(m).filter((t) => /V GROOVE/.test(t));
    assert.ok(/^CLEAR V GROOVE .* T[1-7]$/.test(order[0]) && /^V GROOVE .* T(45|50|43)$/.test(order[1]) && order.length === 2, titles(m).join());
  }
  // over a slot, open at both ends: the groove first, as the slot is hardly deep then
  const m = make('vblock');
  assert.match(titles(m).map((t) => t.split(' ')[0]).join(), /^CLEAR,V,OPEN/);
  // the groove without the end mill's work, when that is left out by hand: none of these cutters is long enough
  const key = m.list.cuts.find((c) => c.kind === 'trough').key;
  assert.ok(!titles(make('vblock', { over: { [key]: { skip: true } } })).some((t) => /CLEAR V/.test(t)));
});

test('a flat bottom: a pocket\'s floor when it is wide, else made by the pointed cutter as well', () => {
  for (const m of right('flat')) assert.ok(titles(m).some((t) => /^OPEN POCKET/.test(t)) && grooves(m)[0].title === 'V GROOVE 0.600 × 90°, 0.250 FLAT', titles(m).join());
  for (const m of right('narrow', {}, 0.006)) assert.ok(!titles(m).some((t) => /POCKET|BALL/.test(t)), titles(m).join());
});

test('in a pocket\'s floor, on a step, under a wall', () => {
  for (const name of ['step', 'keel', 'wall']) for (const m of right(name)) assert.ok(grooves(m).length && !titles(m).some((t) => /BALL|CHAMFER/.test(t)), titles(m).join());
  const m = make('floor'), r = measured('floor', m);
  assert.ok(m.ok && r.deep < 0.0015 && r.fast < 0.002 && grooves(m).some((c) => c.title === 'V GROOVE 0.300 × 90°'), JSON.stringify(r));
  // what is over it is left out: then it is, too
  const over = Object.fromEntries(m.list.cuts.filter((c) => /POCKET/.test(c.title)).map((c) => [c.key, { skip: true }]));
  assert.ok(make('floor', { over }).warnings.some((w) => /^Not made: V GROOVE.*Something over it is not cut/.test(w)));
});

test('a closed end keeps the cutter\'s round shape when the part has it so, else a ball cuts what is left', () => {
  for (const m of right('rounds')) assert.deepEqual(titles(m).filter((t) => /BALL|HOLLOW/.test(t)), []);
  for (const name of ['oneend', 'closed']) {
    // (beside an upright wall its radius stays)
    for (const m of right(name, {}, 0.05)) assert.ok(titles(m).some((t) => /^BALL MILL ENDS OF V GROOVE/.test(t)), titles(m).join());
    const bare = make(name, { tools: [...MILLS, V90, SMALL] });
    assert.ok(bare.ok && bare.warnings.some((w) => /V GROOVE.*closed ends keep up to 0\.\d+, where a pointed cutter leaves its own round shape/.test(w)), bare.warnings.join());
    // (and where nobody reads that, there is no program)
    assert.equal(make(name, { tools: [...MILLS, V90, SMALL], partial: false }).ok, false);
  }
});

test('the flat at a cutter\'s end stays in a sharp bottom, and it says how wide', () => {
  const m = make('angled', { tools: [...MILLS, BLUNT] }), r = measured('angled', m);
  assert.ok(m.ok && r.deep < 0.0015 && r.left > 0.004 && r.left < 0.0152, JSON.stringify(r));
  assert.match(grooves(m)[0].notes.join(), /its bottom keeps a flat 0\.030 wide, from the end of T46/);
  assert.ok(m.warnings.some((w) => /keeps a flat 0\.030 wide.*sharper/.test(w)));
  // a pointed one is taken instead, where there is one
  assert.equal(grooves(make('angled', { tools: [...MILLS, BLUNT, V90] }))[0].tool, 45);
});

test('no cutter of its angle, or two slopes that are not alike: a ball end mill makes it, and it says what stays at the bottom', () => {
  for (const [name, title, why] of [['vee75', 'BALL MILL V GROOVE 0.400 × 75°', /no pointed 75° cutter for it.*leaves its radius in the bottom, 0\.0\d+ high/], ['unequal', 'BALL MILL V GROOVE 0.546 × 105°', /slopes are not alike.*leaves its radius in the bottom/]]) {
    const m = make(name, { finish: 'quick' }), r = measured(name, m, 0, 0.047);
    assert.ok(m.ok && r.deep < 0.0015 && r.left < 0.03, `${m.errors} ${JSON.stringify(r)}`);
    assert.ok(m.cuts.some((c) => c.title === title && why.test(c.notes.join())), m.cuts.map((c) => `${c.title}: ${c.notes}`).join('\n'));
  }
  const none = make('vee75', { tools: [...MILLS, V90] });
  assert.match(none.errors.join(), /No 75° chamfer mill, engraving cutter or spot drill for it in the tool table, and no ball end mill: put \[CHAMFER 75\]/);
});

test('one in the bottom of another is cut after it, both with pointed cutters', () => {
  for (const m of right('stacked', { tools: [...TOOLS, V120] })) assert.deepEqual(grooves(m).filter((c) => !/CLEAR/.test(c.title)).map((c) => [c.title, c.tool]), [['V GROOVE 1.400 × 120°', 51], ['V GROOVE 0.4536 × 90°', 45]], titles(m).join());
  // the outer one left out by hand: the inner one is not cut through the metal over it with a pointed cutter
  const o = { tools: [...TOOLS, V120] }, key = make('stacked', o).list.cuts.find((c) => c.kind === 'vee' && /120/.test(c.title)).key, m = make('stacked', { ...o, over: { [key]: { skip: true } } });
  assert.ok(!grooves(m).some((c) => [45, 43].includes(c.tool)) && (!m.ok || measured('stacked', m).fast < 0.002), titles(m).join());
});

test('over a slot hardly deeper than its slopes: the slot\'s cutter begins over what the groove\'s leave in the middle', () => {
  const m = make('shallow', { tools: [...TOOLS, WIDE, tool(9, 0.75, '3/4 end mill')] }), r = measured('shallow', m);
  assert.ok(grooves(m).at(-1).tool === 48 && /^V GROOVE.*,OPEN POCKET/.test(titles(m).filter((t) => !/CLEAR/.test(t)).join()), titles(m).join());
  assert.ok(r.deep < 0.0015 && r.fast < 0.002 && r.left < 0.004, JSON.stringify(r));
});

test('deep in the part, where the block stands higher round it: after the outline, so that no shank runs into that', () => {
  const [own, big] = BLOCKS.map((by) => titles(make('deep', { block: around('deep', by) }))), at = (l, t) => l.findIndex((q) => t.test(q));
  assert.ok(at(own, /V GROOVE/) > 0 && at(big, /^V GROOVE/) > at(big, /^FINISH THE OUTLINE/) && at(big, /OUTLINE/) > 0, big.join());
  const key = make('deep', { block: around('deep', 0.4) }).list.cuts.find((c) => c.kind === 'outline').key, m = make('deep', { block: around('deep', 0.4), over: { [key]: { skip: true } } });
  assert.ok(!grooves(m).length && m.warnings.some((w) => /V GROOVE.*The stock is still round it: cut the OUTLINE/.test(w)), `${titles(m)} ${m.warnings}`);
  // and what a ball makes at a closed end comes after it, too
  const l = titles(make('wallend', { block: around('wallend', 0.4) }));
  assert.ok(at(l, /^FINISH THE OUTLINE/) < at(l, /^V GROOVE/) && at(l, /^V GROOVE/) < at(l, /^BALL MILL ENDS OF V GROOVE/), l.join());
});

test('narrow flat bottoms that cross, or run into a pocket, are made by the pointed cutter as well', () => {
  for (const m of right('crossflat', {}, 0.006)) assert.ok(!titles(m).some((t) => /POCKET|BALL/.test(t)), titles(m).join());
  const m = make('flatpocket');
  assert.ok(m.ok && !titles(m).some((t) => /BALL/.test(t)) && !m.warnings.some((w) => /stays uncut/.test(w)), `${titles(m)} ${m.warnings}`);
});

test('what stands over it and is cut later, or bulges beside it, is kept clear of: then a ball makes it, or what is left', () => {
  for (const by of [0, 0.4]) { const m = make('widens', { finish: 'quick', block: around('widens', by) }), r = measured('widens', m, by, 0.017); assert.ok(m.ok && grooves(m).some((c) => c.tool === 45) && r.deep < 0.0035, `${by} ${JSON.stringify(r)} ${titles(m)}`); }
  // (without the 1/4 ball: the ends of its wide passes at a rim that falls are seen as a sliver)
  for (const name of ['bowl', 'bored']) {
    const m = make(name, { finish: 'quick', tools: TOOLS.filter((t) => t.tool !== 32) }), r = measured(name, m, 0, 0.023);
    assert.ok(m.ok && r.deep < 0.0035 && r.fast < 0.002 && !m.warnings.some((w) => /stays uncut|Not made/.test(w)) && titles(m).some((t) => /^BALL/.test(t)), `${m.errors} ${JSON.stringify(r)} ${titles(m)} ${m.warnings}`);
  }
});

test('chamfers stay chamfers: over a slot, round a pocket, at the part\'s edge', () => {
  for (const name of ['slot', 'pocket', 'edge']) { const m = make(name); assert.ok(m.ok && !grooves(m).length, titles(m).join()); }
  assert.ok(titles(make('slot')).some((t) => /^CHAMFER 0\.050 × 45°/.test(t)) && titles(make('edge')).some((t) => /^CHAMFER 0\.200 × 45°/.test(t)));
});

test('a cutter chosen by hand is taken, one that is left out stays in the list, and clamps and jaws are kept clear of', () => {
  const { key } = make('block').list.cuts.find((c) => c.kind === 'vee');
  assert.equal(grooves(make('block', { over: { [key]: { tool: 43 } } })).at(-1).tool, 43);
  const out = make('floor', { over: { [make('floor').list.cuts.find((c) => c.kind === 'vee').key]: { skip: true } } });
  assert.ok(out.list.cuts.some((c) => c.kind === 'vee' && c.skip) && !grooves(out).length);
  const vise = { ...PARTS.step, holding: [{ kind: 'vise', setup: 'top', jaws: 'X', grip: 0.45 }] }, m = makeProgram(vise, { tools: TOOLS, partial: true });
  assert.ok(m.warnings.some((w) => /V GROOVE.*It runs out over a vise jaw/.test(w)), m.warnings.join());
});

test('the conversational program has the same ways, as straight moves', () => {
  for (const name of ['block', 'wide']) {
    const m = make(name, { out: 'dp' });
    assert.ok(m.ok && /^N\d+\(T\)V GROOVE [\d.]+ X 90 DEG - 1\$$/m.test(m.program) && /^N\d+\(1\)/m.test(m.program), m.errors.join());
  }
});
