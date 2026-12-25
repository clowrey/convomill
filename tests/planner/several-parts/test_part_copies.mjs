// Several of a part in one go (planner/several-parts/part_copies.js): every one of them comes out like the exact part, nothing runs into a
// neighbour, tabs hold them to the last, and no tool comes in more often than for one.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../../planner/part_make.js';
import { cleanCopies, placesOf, arrange, reachOf, moved, allOf, blockAgain, outOfPlate, ofFirst, askedCopies, ofMany, tooLong, planCopies } from '../../../planner/several-parts/part_copies.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { placePart } from '../../../planner/part_geom.js';
import { blockRound, roundAgain, roundFor } from '../../../planner/read-files/step_design.js';
import { programSteps, typedLength } from '../../../planner/read-program/next_steps.js';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const TABLE = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [9, 2, '2 in face mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [31, 0.25, '[DRILL 118] 1/4 drill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const K = 1 / 25.4, WAY = { plate: { way: 'plate', nx: 2, ny: 2 }, vises: { way: 'vises', nx: 3, ny: 1 } };

/** G-code as short steps in inches: [{fast, x, y, z, tool, part: which one it is at}] */
function steps(gcode) {
  const out = [];
  let [x, y, z, g, k, tool, skip, part] = [0, 0, 5, 0, 1, 0, false, 0];
  for (const raw of gcode.split('\n')) {
    const of = /^\(PART (\d+) OF \d+\)$/.exec(raw), s = raw.replace(/\([^)]*\)/g, ''), w = {};
    if (of) part = +of[1];
    if (/^o\d+ if/.test(s)) { skip = z >= 1; continue; }
    if (/^o\d+ else/.test(s)) { skip = !skip; continue; }
    if (/^o\d+ endif/.test(s)) { skip = false; continue; }
    if (skip) continue;
    for (const [, a, v] of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else if (a === 'G' && +v === 21) k = K; else w[a] = +v; }
    if (w.T) { tool = w.T; part = 0; }
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) continue;
    const to = [w.X === undefined ? x : w.X * k, w.Y === undefined ? y : w.Y * k, w.Z === undefined ? z : w.Z * k];
    if (g < 2) {
      const n = Math.max(1, Math.ceil(Math.hypot(to[0] - x, to[1] - y, to[2] - z) / 0.02));
      for (let i = 1; i <= n; i++) out.push({ fast: !g, tool, part, x: x + (to[0] - x) * i / n, y: y + (to[1] - y) * i / n, z: z + (to[2] - z) * i / n });
    } else {
      const c = [x + (w.I || 0) * k, y + (w.J || 0) * k], r = Math.hypot(x - c[0], y - c[1]), a = Math.atan2(y - c[1], x - c[0]);
      let t = Math.atan2(to[1] - c[1], to[0] - c[0]) - a;
      if (g === 3) while (t < 1e-6) t += 2 * Math.PI; else while (t > -1e-6) t -= 2 * Math.PI;
      const n = Math.max(4, Math.ceil(Math.abs(t) * r / 0.02));
      for (let i = 1; i <= n; i++) out.push({ fast: false, tool, part, x: c[0] + r * Math.cos(a + t * i / n), y: c[1] + r * Math.sin(a + t * i / n), z: z + (to[2] - z) * i / n });
    }
    [x, y, z] = to;
  }
  return out;
}
/** the program cut in a map of heights of all the blocks, each part held against the exact one: {deep, left: the most, rapid: the deepest one into
 *  metal, into: how far a cutter comes into the place of a part it is not at, bite: how deep each tool cuts at a time at each part, loose: how many parts nothing holds any more} */
function cut(part, made, blocks, tools = TABLE, cell = 0.02) {
  const { mesh, index, bounds: B } = placePart(part, part.setups[0], 'inch'), at = placesOf(made.copies), low = (a) => Math.min(...blocks.map((b) => b.min[a])), high = (a) => Math.max(...blocks.map((b) => b.max[a]));
  const [x0, y0, top] = [low(0), low(1), high(2)], W = Math.round((high(0) - x0) / cell), H = Math.round((high(1) - y0) / cell), want = new Float32Array(W * H).fill(-Infinity), got = new Float32Array(W * H).fill(-Infinity);
  for (const b of blocks) for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const [x, y] = [x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell]; if (x > b.min[0] && x < b.max[0] && y > b.min[1] && y < b.max[1]) got[j * W + i] = top; }
  for (const [ox, oy] of at) for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((n) => { const v = index[t + n] * 7; return [mesh[v] + ox, mesh[v + 1] + oy, mesh[v + 2]]; }), d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(d) < 1e-12) continue;
    const span = (k, o) => [Math.max(0, Math.floor((Math.min(a[k], b[k], c[k]) - o) / cell - 1)), Math.ceil((Math.max(a[k], b[k], c[k]) - o) / cell + 1)], [i0, i1] = span(0, x0), [j0, j1] = span(1, y0);
    for (let j = j0; j < Math.min(H, j1); j++) for (let i = i0; i < Math.min(W, i1); i++) {
      const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell, u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d, v = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d;
      if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) want[j * W + i] = Math.max(want[j * W + i], a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]));
    }
  }
  const r = { deep: 0, left: 0, rapid: 0, into: 0, loose: 0, bite: {} }, was = new Map(), profile = new Map(tools.map((t) => [t.tool, { R: t.diameter / 2, ...parseToolCommentProfile(t.comment, t.diameter) }]));
  for (const s of steps(made.program)) {
    if (!s.fast) was.clear();
    if (s.z >= top) continue;
    const q = profile.get(s.tool), slope = q.tip_angle ? Math.tan(q.tip_angle * Math.PI / 360) : 0;
    if (s.part) at.forEach(([ox, oy], n) => { if (n !== s.part - 1) r.into = Math.max(r.into, q.R - Math.hypot(Math.max(B.min[0] + ox - s.x, 0, s.x - B.max[0] - ox), Math.max(B.min[1] + oy - s.y, 0, s.y - B.max[1] - oy))); });
    for (let j = Math.max(0, Math.ceil((s.y - q.R - y0) / cell - 0.5)); j < H && y0 + (j + 0.5) * cell <= s.y + q.R; j++) for (let i = Math.max(0, Math.ceil((s.x - q.R - x0) / cell - 0.5)); i < W && x0 + (i + 0.5) * cell <= s.x + q.R; i++) {
      const far = Math.hypot(x0 + (i + 0.5) * cell - s.x, y0 + (j + 0.5) * cell - s.y), z = slope ? s.z + Math.max(0, far - (q.tip_dia || 0) / 2) / slope : s.z, c = j * W + i;
      if (far > q.R - (s.fast ? 2e-3 : 0) || !(got[c] > z)) continue;
      if (s.fast) { if (!was.has(c)) was.set(c, got[c]); r.rapid = Math.max(r.rapid, was.get(c) - z); }
      else if (s.part) { const k = `${s.tool} ${s.part}`; r.bite[k] = Math.max(r.bite[k] || 0, got[c] - z); }
      got[c] = z;
    }
  }
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    let [lo, hi] = [Infinity, -Infinity];
    for (const c of [0, 1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1]) { lo = Math.min(lo, want[j * W + i + c]); hi = Math.max(hi, want[j * W + i + c]); }
    const h = Math.max(got[j * W + i], B.min[2]);
    r.deep = Math.max(r.deep, Math.max(lo, B.min[2]) - h);
    if (want[j * W + i] > -Infinity) r.left = Math.max(r.left, h - Math.max(hi, B.min[2]));
  }
  // what still hangs together with the plate's corner, over most of a tab's height
  const metal = (c) => got[c] > Math.min(B.min[2] + 0.045, ...(blocks[0].min[2] < B.min[2] - 0.01 ? [blocks[0].min[2] + 0.005] : [])), seen = new Uint8Array(W * H), todo = [0];
  while (todo.length) { const c = todo.pop(); if (seen[c] || !metal(c)) continue; seen[c] = 1; if (c % W) todo.push(c - 1); if (c % W < W - 1) todo.push(c + 1); if (c >= W) todo.push(c - W); if (c < W * (H - 1)) todo.push(c + W); }
  r.loose = at.filter(([ox, oy]) => { for (let c = 0; c < W * H; c++) if (seen[c] && want[c] > -Infinity && Math.abs(x0 + (c % W + 0.5) * cell - ox - (B.min[0] + B.max[0]) / 2) < (B.max[0] - B.min[0]) / 2 && Math.abs(y0 + (Math.floor(c / W) + 0.5) * cell - oy - (B.min[1] + B.max[1]) / 2) < (B.max[1] - B.min[1]) / 2) return false; return true; }).length;
  return r;
}
const changes = (gcode) => (gcode.match(/ M6 /g) || []).length;
const good = (r, name) => { assert.ok(r.deep < 0.004, `${name}: ${r.deep} too deep`); assert.ok(r.rapid < 0.002, `${name}: at rapid ${r.rapid} into metal`); assert.ok(r.into < 1e-3, `${name}: ${r.into} into a neighbour's place`); };

test('out of one plate every part is like the exact one, held by its tabs, with no more tool changes than for one', () => {
  // pads and pockets; an outline with round corners; a part drawn in mm with holes
  for (const [name, up, copies] of [['part_pads', 0, { nx: 2, ny: 2 }], ['part_outline', 0.05, { nx: 2, ny: 2, count: 3 }], ['part_tricky', 0, { nx: 3, ny: 1 }]]) {
    const part = FIXTURE(name), { min, max } = placePart(part, part.setups[0], 'inch').bounds, block = { min, max: [max[0], max[1], max[2] + up] };
    const made = makeProgram(part, { tools: TABLE, partial: true, block, copies: { way: 'plate', ...copies } }), one = makeProgram(part, { tools: TABLE, partial: true, block });
    const alone = makeProgram(part, { tools: TABLE, partial: true, block: { min: [min[0] - 2, min[1] - 2, min[2]], max: [max[0] + 2, max[1] + 2, max[2] + up] } });
    assert.equal(made.errors.join(), '', name);
    const r = cut(part, made, [made.block]);
    good(r, name);
    assert.equal(r.loose, 0, name);
    assert.ok(r.left <= cut(part, { ...one, copies: null }, [block]).left + 0.006, `${name}: ${r.left} left on`);
    // each tool does all of them before the next one: as often as the cuts of one part change the tool
    assert.equal(changes(made.program), made.cuts.filter((c, i, all) => !i || c.tool !== all[i - 1].tool).length, name);
    assert.ok(changes(made.program) <= changes(alone.program) + 1, name);
    assert.deepEqual([made.block.min[0], made.block.min[1]], [0, 0]);
    // faced once, all of it
    assert.equal((made.program.match(/^\(FACE /gm) || []).length, up ? 1 : 0);
  }
});

test('in vises the same program is said for each of them, as far apart as typed', () => {
  const part = FIXTURE('part_pads'), made = makeProgram(part, { tools: TABLE, copies: { ...WAY.vises, stepX: 9 } }), one = makeProgram(part, { tools: TABLE });
  assert.equal(made.errors.join(), '');
  const blocks = placesOf(made.copies).map(([x]) => ({ min: [made.block.min[0] + x, ...made.block.min.slice(1)], max: [made.block.max[0] + x, ...made.block.max.slice(1)] }));
  assert.deepEqual(blocks.map((b) => b.min[0]), [0, 9, 18]);
  good(cut(part, made, blocks), 'three vises');
  assert.equal(changes(made.program), changes(one.program));
  assert.deepEqual(made.room.max.slice(0, 2), [23, 2]);
  // each moves as the first one does
  const at = { 1: [], 2: [], 3: [] };
  let now = 0;
  for (const l of made.program.split('\n')) { const m = /^\(PART (\d) OF 3\)$/.exec(l); if (m) now = +m[1]; else if (/M6|M9/.test(l)) now = 0; else if (now && /^G[0-3] /.test(l) && l !== 'G0 Z1') at[now].push(l.replace(/X(-?[\d.]+)/, (_t, x) => `X${+(x - 9 * (now - 1)).toFixed(4)}`)); }
  assert.ok(at[1].length > 100, String(at[1].length));
  const x = (l) => Number((/X(-?[\d.]+)/.exec(l) || [0, 0])[1]);
  for (const n of [2, 3]) {
    // (the last digit of a number may be rounded the other way so far from the first one)
    const words = (l) => l.replace(/X[-\d.]+/, 'X').split(/(-?\d*\.\d+)/), same = (p, q) => p.length === q.length && p.every((w, i) => (i % 2 ? Math.abs(w - q[i]) < 1.5e-4 : w === q[i]));
    assert.equal(at[n].length, at[1].length);
    assert.deepEqual(at[n].filter((l, i) => !same(words(l), words(at[1][i]))), []);
    at[n].forEach((l, i) => assert.ok(Math.abs(x(l) - x(at[1][i])) < 1.5e-4, `${l} for ${at[1][i]}`));
  }
});

test('vises with zeros of their own: another work offset for each, up over both before it goes across, and back for the next tool', () => {
  const part = FIXTURE('part_pads'), made = makeProgram(part, { tools: TABLE, copies: { ...WAY.vises, wcs: true } }), lines = made.program.split('\n');
  assert.equal(made.errors.join(), '');
  assert.deepEqual([...new Set(made.program.match(/^G5\d$/gm))].sort(), ['G54', 'G55', 'G56']);
  let zero = 'G54';
  // (after the last cut it stays where it is)
  const end = lines.lastIndexOf('G54');
  lines.slice(0, end).forEach((l, i) => {
    if (/^G5[4-9]$/.test(l) && i > 12) { assert.match(lines[i + 1], /^o\d+ if \[#5422 LT 1\]$/); assert.deepEqual([lines[i + 2], lines[i + 3].slice(-5)], ['G0 Z1', 'endif']); }
    if (/^G5[4-9]$/.test(l)) zero = l;
    if (/ M6 /.test(l)) assert.equal(zero, 'G54', `line ${i + 1}`);
  });
  assert.deepEqual(lines.slice(end - 1).filter(Boolean), ['G0 Z1', 'G54', 'M9', 'M5', 'M30']);
  const dp = makeProgram(part, { tools: TABLE, out: 'dp', copies: { ...WAY.vises, wcs: true } }).program;
  assert.deepEqual([...new Set(dp.match(/\(9\)E\d/g))].sort(), ['(9)E1', '(9)E2', '(9)E3']);
});

test('the conversational program says it once and repeats it, row by row, with what is left of the last one', () => {
  const part = FIXTURE('part_pads'), of = (copies) => makeProgram(part, { tools: TABLE, out: 'dp', copies: { way: 'plate', ...copies } });
  const full = of({ nx: 3, ny: 2 }), one = makeProgram(part, { tools: TABLE, out: 'dp', block: { min: [-2, -2, -1], max: [7, 4, 0] } }), lines = full.program.split('\n'), rep = lines.filter((l) => /\(6\)/.test(l));
  assert.equal(full.errors.join(), '');
  assert.equal(rep.length, 2 * changes(makeProgram(part, { tools: TABLE, fast: false, copies: { way: 'plate', nx: 3, ny: 2 } }).program));
  assert.match(rep[0], new RegExp(`^N\\d+\\(6\\)F(\\d+)T2X${full.copies.stepX}\\$$`));
  assert.match(rep[1], new RegExp(`^N\\d+\\(6\\)F${/F(\d+)/.exec(rep[0])[1]}T1Y${full.copies.stepY}\\$$`));
  // from the first event after the tool has come in: no tool change is said again
  for (const l of rep) { const from = lines.findIndex((q) => q.startsWith(`N${/F(\d+)/.exec(l)[1]}(`)); assert.ok(from > 0 && !lines.slice(from, lines.indexOf(l)).some((q) => /M6T/.test(q)), l); }
  // (only the way round the part is there four times: what a neighbour on the left or in front has cut before is not gone through again)
  assert.ok(lines.length < 4 * one.program.split('\n').length, `${lines.length} lines`);
  const some = of({ nx: 3, ny: 2, count: 5 }).program.split('\n').filter((l) => /\(6\)/.test(l));
  assert.deepEqual(some.slice(0, 2).map((l) => l.replace(/^N\d+\(6\)F\d+/, '')), [`T2X${full.copies.stepX}$`, `T1X${full.copies.stepX}$`]);
});

/** an upright part with this outline (counterclockwise corners of a shape without inside corners), as mill.py's collect() gives it */
function prism(corners, height) {
  const n = corners.length, faces = [], verts = [], tris = [];
  const face = (pts) => { faces.push({ type: 'PLANE', v: pts.length, t: pts.length - 2 }); verts.push(...pts.flat()); for (let i = 1; i < pts.length - 1; i++) tris.push(0, i, i + 1); };
  face(corners.map(([x, y]) => [x, y, 0]));
  face([...corners].reverse().map(([x, y]) => [x, y, -height]));
  corners.forEach(([x, y], i) => { const [u, v] = corners[(i + 1) % n]; face([[x, y, -height], [u, v, -height], [u, v, 0], [x, y, 0]]); });
  const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
  return { units: 'inch', bounds: { min: [Math.min(...xs), Math.min(...ys), -height], max: [Math.max(...xs), Math.max(...ys), 0] }, faces, verts, tris, edges: [], threads: [], notes: [], holding: [], setups: [{ name: 'top', face: '+Z', origin: 'corner' }] };
}
test('neighbours that share a slot have their tabs at the same place, and where they can\'t a rib stays between them', () => {
  // slanted: its left side touches its box in front, its right one at the back, but front and back sides face each other in the middle
  const slant = prism([[0, 0], [2, 0], [3, 1.5], [1, 1.5]], 0.5), made = makeProgram(slant, { tools: TABLE, copies: WAY.plate }), [x, y] = [made.copies.stepX - 3, made.copies.stepY - 1.5];
  assert.equal(made.errors.join(), '');
  assert.ok(x > 2 * y - 0.05, `${x} and ${y} between them`);
  const r = cut(slant, made, [made.block]);
  good(r, 'slanted');
  assert.deepEqual([r.loose, r.left < 0.01], [0, true]);
  assert.match(makeProgram(slant, { tools: TABLE, copies: { ...WAY.plate, gapX: 0.8 } }).errors.join(), /^With 0\.8 between them no tab holds two neighbours at once: leave [\d.]+ or more in X$/);
  // the size a drill gauge has: too small for four tabs, held by two
  const small = prism([[0, 0], [0.5, 0], [0.5, 0.4], [0, 0.4]], 0.25), many = makeProgram(small, { tools: TABLE, copies: { way: 'plate', nx: 4, ny: 3 } }), q = cut(small, many, [many.block], TABLE, 0.01);
  assert.equal(many.errors.join(), '');
  good(q, 'small');
  assert.equal(q.loose, 0);
});

test('no rib between two slots is thin: one slot, or two and a tenth of an inch', () => {
  // the plan is only pretended: a cutter that goes round the part so far out, and another one that goes further, higher up
  const bounds = { min: [0, 0, -0.5], max: [2, 1.5, 0] }, tool = { tool: 1, diameter: 0.25 };
  const round = (d, z) => ({ x: -d, y: -d, z, path: [{ g: 0, x: -d, y: -d }, { g: 0, z }, { g: 1, x: 2 + d, y: -d }, { g: 1, x: 2 + d, y: 1.5 + d }, { g: 1, x: -d, y: 1.5 + d }, { g: 1, x: -d, y: -d }] });
  const gapOf = (slot, more, units, typed = 0) => {
    const cuts = [{ kind: 'bulk', tool, at: [round(more - 0.125, -0.1)] }, { kind: 'outline', tool, at: [round(slot - 0.125, -0.52)] }], res = { units, setups: [{ name: 'top', origin: 'corner' }] };
    const plan = planCopies(() => ({ cuts, errors: [], warnings: [], handTaps: [], clear: 0.1 }), res, res.setups[0], bounds, [], { copies: cleanCopies({ way: 'plate', nx: 2, ny: 1, gapX: typed }) }, null, () => {}, null);
    return { gap: plan.copies.stepX - 2, words: [...plan.errors, ...plan.warnings.filter((x) => /rib/.test(x))].join() };
  };
  let ribs = 0;
  for (const units of ['inch', 'mm']) for (const slot of [0.18, 0.3625, 0.725]) for (let more = slot; more < 3.2 * slot; more += 0.013) {
    const { gap, words } = gapOf(slot, more, units), rib = gap - 2 * slot;
    assert.ok(gap >= more && words === '' && (rib < 0.0021 || rib > 0.0999), `${units}: ${gap} between slots of ${slot}, with one out to ${more}`);
    ribs += rib > 0;
    // a distance that leaves a thin one is said, and those that are named instead leave none
    const typed = Math.max(more + 0.011, 2 * slot + 0.05), k = units === 'mm' ? 25.4 : 1, said = gapOf(slot, more, units, typed).words;
    if (typed - 2 * slot > 0.099) continue;
    assert.match(said, /^Only a thin rib of /);
    for (const [, v] of said.replace(/^.*break off: /, '').matchAll(/([\d.]+)(?= or| between)/g)) { const g = v / k, left = g - 2 * slot; assert.ok(g >= more && (left < 0.0021 || left > 0.099), `${said}: ${left}`); }
  }
  assert.ok(ribs > 50);
});

test('a slot that a neighbour has cut before is not gone through again, and all the metal comes off all the same', () => {
  for (const [part, nx, ny, name] of [[prism([[0, 0], [3, 0], [3, 2.5], [0, 2.5]], 0.75), 3, 2, 'a block'], [FIXTURE('part_outline'), 2, 2, 'part_outline'], [prism([[0, 0], [2, 0], [3, 1.5], [1, 1.5]], 0.5), 2, 2, 'slanted']]) {
    const made = makeProgram(part, { tools: TABLE, partial: true, copies: { way: 'plate', nx, ny } }), r = cut(part, made, [made.block]);
    assert.equal(made.errors.join(), '', name);
    good(r, name);
    assert.deepEqual([r.loose, r.left < 0.35], [0, true], `${name}: ${r.left} left`);
    // how far each one is gone round, and no way straight down but those there are for the first one
    const long = [], down = [];
    let [n, on, p] = [0, false, [0, 0, 9]];
    for (const l of made.program.split('\n')) {
      const of = /^\(PART (\d+) /.exec(l);
      if (of) { n = +of[1]; on = false; } else if (/^\(/.test(l)) on = /^\(OUTLINE /.test(l);
      const g = /^G([0-3]) /.exec(l), at = (a, was) => { const m = new RegExp(`${a}(-?[\\d.]+)`).exec(l); return m ? +m[1] : was; }, q = [at('X', p[0]), at('Y', p[1]), at('Z', p[2])];
      if (g && on && g[1] !== '0') { long[n] = (long[n] || 0) + Math.hypot(q[0] - p[0], q[1] - p[1]); if (q[0] === p[0] && q[1] === p[1] && q[2] < p[2]) down[n] = (down[n] || 0) + 1; }
      if (g) p = q;
    }
    // (slanted ones have a rib between them on their sides: two slots)
    const [left, front] = [name === 'slanted' ? 1.001 : 0.8, 0.8];
    assert.ok(long[2] < left * long[1] && long[nx + 1] < front * long[1] && long[nx + 2] < (left + front - 1 - (name === 'slanted' ? 0 : 0.03)) * long[1], `${name}: ${long.map((v) => v.toFixed(0))}`);
    // it comes in from the slot that is there: not straight down, and no deeper at a time than at the first one
    for (const [k, v] of Object.entries(r.bite)) assert.ok(v < r.bite[`${k.split(' ')[0]} 1`] + 0.01, `${name}: T${k} takes ${v} at a time, the first ${r.bite[`${k.split(' ')[0]} 1`]}`);
    assert.ok(down.every((v) => v <= (down[1] || 0)), `${name}: straight down ${down}`);
  }
});

test('on a slab the conversational program goes round with the same moves, not with the control\'s narrower frame', () => {
  const plate = prism([[0, 0], [3, 0], [3, 2.5], [0, 2.5]], 0.75), block = { min: [0, 0, -1], max: [3, 2.5, 0] }, ways = (copies) => { const all = makeProgram(plate, { tools: TABLE, out: 'dp', block: copies ? block : { min: [-2, -2, -1], max: [5, 4.5, 0] }, copies }).program.split('\n'), i = all.findIndex((l) => /\(T\)OUTLINE /.test(l)); return all.slice(i, all.findIndex((l, k) => k > i && /\(T\)/.test(l))); };
  assert.ok(ways(null).some((l) => /\(3\)/.test(l)) && !ways(WAY.plate).some((l) => /\(3\)/.test(l)) && ways(WAY.plate).some((l) => /\(2\)/.test(l)));
});

test('what can\'t be done is refused in plain words', () => {
  const part = FIXTURE('part_pads'), why = (o) => { const m = makeProgram(part, { tools: TABLE, ...o }); assert.equal(m.program, ''); return m.errors.join(); };
  assert.match(why({ copies: { ...WAY.plate, gapX: 0.3 } }), /^0\.3 between them in X is too little: the cutters that go round a part need 0\.\d+$/);
  assert.match(why({ copies: { ...WAY.plate, nx: 3 }, block: { min: [0, 0, -1], max: [14, 8, 0] } }), /^4 fit in this block, 2 across and 2 deep, not 6\. For 3 across and 2 deep it has to be [\d.]+ × [\d.]+ or more$/);
  assert.match(why({ copies: { ...WAY.plate, nx: 1, ny: 4 }, block: { min: [0, 0, -1], max: [14, 8, 0] } }), /^They fit in this block 2 across and 2 deep, not 1 and 4$/);
  assert.match(why({ copies: WAY.vises }), /^How far is it from one vise to the next in X\?/);
  assert.match(why({ copies: { ...WAY.vises, stepX: 5.1 } }), /^5\.1 from one vise to the next in X is too little: .* It has to be [\d.]+ or more/);
  assert.match(why({ copies: { ...WAY.vises, nx: 10, wcs: true } }), /not more than 9 vises/);
  assert.match(why({ copies: WAY.plate, over: { outline: { skip: true } } }), /The way round the part is not cut/);
  assert.match(why({ copies: WAY.plate, block: { min: [0, 0, -0.5], max: [5, 2, 0] } }), /^The part does not fit in the block$/);
  const flange = FIXTURE('part_flange');
  assert.match(makeProgram(flange, { tools: TABLE, setup: flange.setups[1].name, copies: WAY.plate }).errors.join(), /^The other side can't be cut with the parts in one plate/);
  // what the control's Repeat makes of it counts, also one in another one
  const events = Array.from({ length: 5000 }, (_v, i) => `N${2 * i + 2}(0)X1$`).join('\n');
  assert.match(tooLong(`${events}\nN10002(6)F2T9X1$\nN10004(6)F2T4Y1$`, 'dp', { count: 50 }), /^The program for 50 of them would be too long/);
  assert.equal(tooLong(`${events}\nN10002(6)F2T9X1$\nN10004(6)F10002T2Y1$`, 'dp', { count: 14 }), '');
  assert.equal(tooLong(events, 'ngc', { count: 50 }), '');
});

test('a block that is typed takes them from its left front corner on', () => {
  const part = FIXTURE('part_pads'), made = makeProgram(part, { tools: TABLE, copies: { ...WAY.plate, given: true }, block: { min: [1, 2, -1.2], max: [21, 14, 0] } });
  assert.equal(made.errors.join(), '');
  assert.deepEqual(made.block, { min: [1, 2, -1.2], max: [21, 14, 0] });
  const r = reachOf([], 0), [x, y] = made.copies.from;
  assert.ok(r.x0 === Infinity && x > 1.9 && x < 2.6 && y > 2.9 && y < 3.6 && made.copies.given);
  assert.match(made.warnings.join(), /They stay on the 0\.2 of it that is left under them/);
  assert.equal(cut(part, made, [made.block]).loose, 0);
});

test('changed in its form, a part out of a plate gets a plate that is worked out again, and the zero stays at its corner', () => {
  const copies = { way: 'plate', nx: 1, ny: 2 }, slab = (deep) => prism([[0, 0], [2.5, 0], [2.5, deep], [0, deep]], 0.5), script = '\nsetup("top", origin="corner")';
  for (const [z, kept] of [[[-0.5, 0], false], [[-0.6, 0.05], true]]) {
    const first = makeProgram(slab(2), { tools: TABLE, partial: true, copies, block: { min: [0, 0, z[0]], max: [2.5, 2, z[1]] } }), round = blockRound(script, [2.5, 2, 0.5], first.block, 'inch', first.copies);
    assert.deepEqual([first.ok, !!round], [true, kept], first.errors.join());
    const { block = null } = round ? roundFor(roundAgain(round, [2.5, 3, 0.5], 'inch'), first.copies) : {}, made = makeProgram(slab(3), { tools: TABLE, partial: true, copies: { ...first.copies, given: true }, ...(block ? { block } : {}) });
    assert.ok(made.ok, made.errors.join());
    assert.equal(made.copies.given, false);
    assert.deepEqual([made.block.min, made.block.max[2]], [[0, 0, z[0]], z[1]]);
    assert.ok(made.block.max[1] > first.block.max[1] + 1.9, String(made.block.max));
  }
});

test('a second side in vises is cut for the piece as it is, one after the other', () => {
  const flange = FIXTURE('part_flange'), made = makeProgram(flange, { tools: TABLE, partial: true, setup: flange.setups[1].name, copies: { ...WAY.vises, nx: 2, stepX: 12 } });
  assert.ok(made.ok && made.program.includes('(PART 2 OF 2)'), made.errors.join());
});

test('the cuts are read as one step each, whichever part they are at', () => {
  const part = FIXTURE('part_pads'), gcode = (copies) => makeProgram(part, { tools: TABLE, ...(copies ? { copies } : {}), block: { min: [-2, -2, -1], max: [7, 4, 0] } }).program;
  const read = (text) => { const tools = text.split('\n').flatMap((l, i) => { const m = / M6 /.test(l) && /^T(\d+)/.exec(l); return m ? [[i + 1, +m[1]]] : []; }); return programSteps({ gcode: text, tool_changes: tools }); };
  const many = makeProgram(part, { tools: TABLE, copies: { way: 'plate', nx: 3, ny: 2 } }).program, [a, b] = [read(gcode(null)), read(many)], cuts = (s) => s.steps.filter((q) => q.parts && !/^T\d/.test(q.title)), main = (all) => all.map((s) => cuts(s).map((q) => q.title));
  assert.deepEqual(main(b).slice(1), main(a).slice(1));
  assert.ok(b.slice(1).flatMap(cuts).every((q) => q.parts === 6 && /^6 parts, \d+ lines$/.test(q.detail)));
  // and in the conversational program with a zero for each vise, where the events are there for every one of them
  const dp = (copies) => { const lines = makeProgram(part, { tools: TABLE, out: 'dp', ...(copies ? { copies } : {}) }).program.split('\n'), events = {}, to = {};
    lines.forEach((l, i) => { const m = /^N(\d+)\((\w)\)(.*)\$$/.exec(l); if (m) { events[i + 1] = { seq: m[1], event: m[2], title: 'E' + m[2], words: m[2] === 'T' ? [['T', '', m[3]]] : [...m[3].matchAll(/([A-Z])(-?[\d.]+)/g)].map((q) => [q[1], q[1], q[2]]) }; to[i + 1] = [i + 1]; } });
    return programSteps({ is_dp: true, lines, events, dp_to_ngc: to }); };
  const [u, v] = [dp(null), dp({ way: 'vises', nx: 3, ny: 1, wcs: true })], heads = (s) => s.map((q) => q.title).filter((t) => / - \d+$/.test(t)), size = (s) => s.filter((q) => / - \d+$/.test(q.title)).map((q) => q.steps.filter((x) => !x.minor).reduce((n, x) => n + x.ngc.length, 0));
  assert.deepEqual(heads(v), heads(u));
  assert.deepEqual(size(v), size(u).map((n) => 3 * n));
  const [five, six] = [dp({ way: 'plate', nx: 3, ny: 2, count: 5 }), dp({ way: 'plate', nx: 3, ny: 2 })];
  assert.deepEqual(heads(five), heads(six));
  const own = (s) => s.flatMap((q) => q.steps.flatMap((x) => x.ngc));
  for (const s of [five, six]) assert.equal(new Set(own(s)).size, own(s).length);
  assert.ok(size(five).every((n, i) => n >= size(six)[i]) && size(five)[0] > size(six)[0]);             // (the full row and the rest, each repeated by the control)
  // every line belongs to one step
  const lines = b.flatMap((s) => s.steps.flatMap((q) => q.ngc));
  assert.equal(new Set(lines).size, lines.length);
  assert.equal(lines.length, many.trimEnd().split('\n').length);
});

test('numbers from a file or a page are cleaned', () => {
  assert.equal(cleanCopies(null), null);
  assert.equal(cleanCopies({ nx: 1, ny: 1 }), null);
  assert.equal(cleanCopies({ nx: 'x', ny: -3 }), null);
  const c = cleanCopies({ nx: 3, ny: 4, count: 7, gapX: 'a', way: 'drop table', from: [1, 2], wcs: true });
  assert.deepEqual([c.nx, c.ny, c.count, c.gapX, c.way, c.wcs, c.from], [3, 3, 7, 0, 'plate', false, [1, 2]]);
  assert.equal(cleanCopies({ nx: 500, ny: 500 }).count, 10000);
  assert.deepEqual(placesOf(cleanCopies({ nx: 2, ny: 2, count: 3, stepX: 2, stepY: 3, from: [1, 1] })), [[1, 1], [3, 1], [1, 4]]);
  assert.deepEqual(placesOf(null), [[0, 0]]);
  assert.deepEqual([arrange(6, 5, 2), arrange(4, 2, 2), arrange(1, 1, 1)], [{ nx: 2, ny: 3 }, { nx: 2, ny: 2 }, { nx: 1, ny: 1 }]);
  const ask = (d) => askedCopies({ way: 'plate', ...d }, 1, typedLength, [5, 2]);
  assert.deepEqual([ask({ count: '6' }).copies.nx, ask({ count: '6', ny: '1' }).copies.nx, ask({ count: '7', nx: '3' }).copies.ny], [2, 6, 3]);
  assert.deepEqual([ask({ count: '1' }).copies, ask({ count: '' }).wrong, ask({ count: '6', gapX: 'wide' }).wrong, ask({ count: '4', plateX: '9' }).wrong], [null, ['count'], ['gapX'], ['plateY']]);
  assert.deepEqual([ask({ count: '4', plateX: '14', plateY: '8 1/2' }).plate, ask({ count: '4', plateX: '14', plateY: '8' }).copies.given], [[14, 8.5], true]);
  const v = askedCopies({ way: 'vises', count: '3', stepX: '203.2' }, K, typedLength, [5, 2]).copies;
  assert.ok(v.nx === 3 && Math.abs(v.stepX - 8) < 1e-9 && !v.wcs);
  assert.ok(askedCopies({ way: 'zeros', count: '3' }, 1, typedLength, [5, 2]).copies.wcs);
});

test('a distance is used as it was typed, to a thousandth of a millimetre, and the tabs are said as wide as they are', () => {
  const part = FIXTURE('part_tricky'), m = makeProgram(part, { tools: TABLE, partial: true, copies: { ...WAY.vises, stepX: 152.44 * K } });
  assert.match(m.warnings[0], /: 152\.44 in X from one to the next$/);
  assert.ok(m.program.includes('152.44 IN X') && Math.abs(placesOf(m.copies)[1][0] - 152.44 * K) < 1e-9);
  const small = makeProgram(prism([[0, 0], [0.5, 0], [0.5, 0.4], [0, 0.4]], 0.25), { tools: TABLE, copies: WAY.plate }), wide = makeProgram(FIXTURE('part_pads'), { tools: TABLE, copies: WAY.plate }), said = (q) => q.cuts.flatMap((c) => c.notes).filter((x) => /tabs/.test(x)).join();
  assert.match(said(small), /^2 tabs 0\.120 wide /);
  assert.match(said(wide), /^4 tabs 0\.250 wide /);
});

test('blocks, moves and words for the page', () => {
  const plate = cleanCopies({ way: 'plate', nx: 2, ny: 1, stepX: 5.75, stepY: 2.75, from: [1, 1] }), old = { min: [0, 0, -1], max: [5, 2, 0] }, now = { min: [0, 0, -1], max: [6, 2, 0] };
  // the plate's size goes, its thickness stays
  assert.deepEqual(blockAgain(plate, plate, { min: [0, 0, -1.2], max: [13, 4, 0.05] }, old, now), { min: [0, 0, -1.2], max: [6, 2, 0.05] });
  assert.deepEqual(blockAgain(plate, plate, { min: [0, 0, -1.2], max: [13, 4, 0.05] }, old, now, [20, 10]), { min: [0, 0, -1.2], max: [20, 10, 0.05] });
  assert.deepEqual(blockAgain(null, plate, { min: [-0.1, -0.1, -1], max: [5.1, 2.1, 0.1] }, old, old), { min: [0, 0, -1], max: [5, 2, 0.1] });
  assert.deepEqual(outOfPlate(plate, { min: [0, 0, -1], max: [13, 4, 0.05] }, old, false), { min: [0, 0, -1], max: [5, 2, 0] });
  assert.deepEqual(outOfPlate(plate, { min: [0, 0, -1.5], max: [13, 4, 0.05] }, old, false).max, [5.75, 2.75, 0]);
  const vises = cleanCopies({ ...WAY.vises, stepX: 9 }), seg = (x) => ({ start: [x, 1, 0], end: [x + 0.5, 1, 0] });
  assert.deepEqual(ofFirst(vises, [seg(-0.4), seg(5), seg(8.8), seg(12)], old).length, 2);
  assert.equal(ofFirst(plate, [seg(1), seg(9)], old).length, 2);
  assert.deepEqual(allOf({ bounds: old, threads: [{ x: 1, y: 1, r: 0.1, floor: -1 }] }, placesOf(vises)).bounds.max, [23, 2, 0]);
  assert.deepEqual(allOf({ bounds: old, threads: [{ x: 1, y: 1 }] }, placesOf(vises)).threads.map((t) => t.x), [1, 10, 19]);
  const m = moved({ rect: { x: 1, y: 1, w: 2 }, at: [{ x: 1, y: 2, z: -1, path: [{ g: 0, x: 1, y: 2 }, { g: 1, z: -1 }, { g: 2, x: 2, y: 2, cx: 1.5, cy: 2 }] }] }, 3, 4);
  assert.deepEqual([m.rect, m.at[0].x, m.at[0].path[1], m.at[0].path[2]], [{ x: 4, y: 5, w: 2 }, 4, { g: 1, z: -1 }, { g: 2, x: 5, y: 6, cx: 4.5, cy: 6 }]);
  assert.equal(ofMany({ ok: true, text: 'The cut matches the part, but for sharp inside corners' }, plate).text, 'All 2 match the part, but for sharp inside corners');
  assert.equal(ofMany({ ok: true, text: 'From this side the cut matches the part' }, plate).text, 'From this side all 2 match the part');
  assert.equal(ofMany({ ok: true, text: 'The cut matches the part' }, vises).text, 'The cut matches the part. This is the first one: the other 2 are cut with the same moves');
});

test('the other side of parts out of one plate says how many there are', async () => {
  const { apartNote, apartOf } = await import('../../../planner/several-parts/part_copies.js');
  assert.equal(apartOf(['Turn the part over', apartNote('PLATE_3', 3)]), 3);
  assert.equal(apartOf(['3 of them stay in the block']), 0);
  assert.equal(apartOf(undefined), 0);
});
