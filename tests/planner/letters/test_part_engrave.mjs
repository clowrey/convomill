// Engraving in the planner (planner/letters/part_engrave.js): which tool, in which order, where it is refused, what COMPARE lets it cut,
// and that the groove shows in the simulator. The strokes on LinuxCNC's own interpreter: test_engrave.py.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../../planner/part_make.js';
import { planHoles, toolUse, MATERIALS } from '../../../planner/part_cam.js';
import { planPart, cleanCam, programHtml } from '../../../planner/part_program.js';
import { placePart, threadFloors, compareHeights, outsideCells } from '../../../planner/part_geom.js';
import { engraveFloors, engravingsOf, inOrder, lineWidth, pointsOn } from '../../../planner/letters/part_engrave.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { buildInstances, toolParams, profileHeight, pieceLowestZ, PIECE } from '../../../simulator/metal/stock_hd.js';
import { createDexelGrid, sweepSegment } from '../../../simulator/metal/stock_sim.js';

const tool = (n, d, comment) => ({ tool: n, diameter: d, comment, profile: parseToolCommentProfile(comment, d) });
const MILLS = [tool(1, 0.5, '1/2 end mill'), tool(2, 0.25, '1/4 end mill'), tool(3, 0.25, '[DRILL 118] 1/4 drill')];
const V90 = tool(4, 0.25, '[CHAMFER 90] 1/4 chamfer mill'), V60 = tool(5, 0.125, '[CHAMFER 60] engraving tool'), SPOT = tool(6, 0.5, '[CHAMFER 90] 1/2 spot drill'), SINK = tool(7, 0.25, '[CHAMFER 60] 1/4 countersink'),
  BALL = tool(8, 0.03125, '[BALL] 1/32 ball end mill'), CENTER = tool(9, 0.125, '[CHAMFER 60 T0.047] #1 center drill');
const read = (name) => JSON.parse(fs.readFileSync(fileNamed(`${name}.json`), 'utf8'));
const TAG = read('part_engrave');
/** the fixture with other engravings: [text, more] of the ones it has */
const only = (names, change = (e) => e) => ({ ...TAG, engravings: TAG.engravings.filter((e) => names.includes(e.text)).map((e) => change({ ...e })) });
const make = (part, tools, o = {}) => makeProgram(part, { tools, ...o });
const cutsOf = (r) => r.cuts.filter((c) => /^ENGRAVE/.test(c.title));

test('what a tool leaves: a V its width by depth and angle, a ball by its round; not one that has no point', () => {
  const use = (t) => ({ ...t, use: toolUse(t) }), w = (t, d) => +lineWidth(use(t), d).toFixed(4);
  assert.equal(w(V90, 0.005), 0.01);
  assert.equal(w(V60, 0.005), 0.0058);
  assert.equal(w(BALL, 0.005), 0.0229);
  assert.equal(w(CENTER, 0.005), 0.0528);
  assert.equal(w(SPOT, 0.01), 0.02);
  assert.equal(lineWidth(use(SINK), 0.005), Infinity);
  assert.equal(lineWidth(use(MILLS[1]), 0.005), Infinity);
  assert.equal(lineWidth(use(V60), 0.12), Infinity);            // deeper than its point is long
  // an engraving tool by its words alone
  const said = (c, d = 0.125) => { const t = tool(1, d, c); return [toolUse(t), t.profile.shape, t.profile.tip_angle, t.profile.tip_dia]; };
  assert.deepEqual(said('1/8 engraving cutter, 30 deg, 0.005 tip'), ['engrave', 'chamfer', 30, 0.005]);
  assert.deepEqual(said('carbide engraver tip 0.01'), ['engrave', 'chamfer', 60, 0.01]);
  assert.deepEqual(said('[CHAMFER 45 T0.004] engraving tool'), ['engrave', 'chamfer', 45, 0.004]);
  assert.deepEqual(said('0.010 engraving end mill', 0.01), ['engrave', 'flat', 0, 0]);
  assert.deepEqual(said('1/2 end mill, "B" engraved on its shank', 0.5), ['mill', 'flat', 0, 0]);
});

test('never a tool whose lines are too wide for the letters, and a clear word when there is none', () => {
  const small = only(['S/N 0017']), big = only(['PN 1042-B']);
  assert.equal(cutsOf(make(big, [...MILLS, V90, V60, SPOT, BALL]))[0].tool, 4);
  assert.equal(cutsOf(make(small, [...MILLS, V90, V60, SPOT, BALL]))[0].tool, 5);
  assert.equal(cutsOf(make(big, [...MILLS, SPOT, CENTER, SINK]))[0].tool, 6);
  for (const r of [make(small, [...MILLS, CENTER, BALL]), make(big, [...MILLS, SINK])]) {
    assert.equal(r.ok, false);
    assert.equal(r.program, '');
    assert.match(r.errors[0], /^ENGRAVE ".*", 0\.\d+ HIGH: Nothing in the tool table cuts lines 0\.\d+ wide or less at 0\.005 deep.*on TOOLS, add one with "\[CHAMFER 60\] engraving tool" in its comment/);
  }
  assert.match(make(small, [...MILLS, BALL]).errors[0], /T8 makes them 0\.023 wide/);
  // no less with one picked by hand; and one that fits is taken when it is
  const key = planPart(small, small.setups[0], placePart(small, small.setups[0], 'inch').bounds, [...MILLS, V60, SPOT], cleanCam({}), null).cuts.find((c) => c.kind === 'engrave');
  assert.equal(make(small, [...MILLS, V60, BALL], { over: { [key.key]: { tool: 8 } } }).cuts.find((c) => /ENGRAVE/.test(c.title)).tool, 5);
  assert.equal(make(small, [...MILLS, V60, V90], { over: { [key.key]: { tool: 4 } } }).cuts.find((c) => /ENGRAVE/.test(c.title)).tool, 4);
  assert.match(cutsOf(make(big, [...MILLS, V90]))[0].notes.join(), /lines 0\.010 wide.*T4's point is taken as sharp/);
});

test('after facing and the pockets, before the part is cut free; one tool does all of its engravings', () => {
  const r = make(TAG, [...MILLS, V90, V60], { block: { min: [-0.5, -0.5, -0.8], max: [5.5, 3.5, 0.06] } });
  assert.deepEqual(r.errors, []);
  const order = r.cuts.map((c) => c.title.split(' ')[0]);
  assert.equal(order[0], 'FACE');
  assert.ok(order.lastIndexOf('ENGRAVE') < order.indexOf('OUTLINE') && order.indexOf('ENGRAVE') > order.lastIndexOf('POCKET'), order.join());
  const tools = cutsOf(r).map((c) => c.tool);
  assert.equal(tools.filter((t, i) => t !== tools[i - 1]).length, new Set(tools).size, tools.join());
  assert.match(cutsOf(r).find((c) => /Rev/.test(c.title)).notes.join(), /in 2 passes/);              // 0.012 deep in aluminum
  assert.match(cutsOf(make(TAG, [...MILLS, V60], { material: 'stainless' })).find((c) => /Rev/.test(c.title)).notes.join(), /in 3 passes/);
  // the side that is up is the one that is engraved
  assert.deepEqual(cutsOf(make(TAG, [...MILLS, V60], { setup: 'bottom' })).map((c) => c.title), ['ENGRAVE "THIS SIDE DOWN", 0.200 HIGH']);
  const lost = make({ ...TAG, setups: TAG.setups.slice(0, 1) }, [...MILLS, V60]);
  assert.ok(lost.errors.includes('No setup() has -Z up, where "THIS SIDE DOWN" is engraved'), lost.errors.join());
});

test('refused where it would hit something or cut air', () => {
  const pn = only(['PN 1042-B']), rev = only(['Rev: a+b & 10%']), high = { min: [0, 0, -0.75], max: [5, 3, 0.1] };
  const keyOf = (part, kind) => planPart(part, part.setups[0], placePart(part, part.setups[0], 'inch').bounds, [...MILLS, V60], cleanCam({}), null).cuts.filter((c) => c.kind === kind).map((c) => c.key);
  assert.match(make(pn, [...MILLS, V60], { block: high, over: { face: { skip: true } } }).errors.join(), /FACE the top, or skip this too/);
  assert.deepEqual(make(pn, [...MILLS, V60], { block: { ...high, max: [5, 3, 0.0018] } }).errors, []);              // as good as the part's own top
  const [pocket, walls] = [keyOf(rev, 'pocket')[0], keyOf(rev, 'walls')[0]];
  assert.match(make(rev, [...MILLS, V60], { over: { [pocket]: { skip: true }, ...(walls ? { [walls]: { skip: true } } : {}) } }).errors.join(), /What stands over it is not cut/);
  const clamp = { ...pn, holding: [{ kind: 'clamp', at: [1.1, 2.9, 0], size: [0.5, 0.5, 0.5], setup: 'top' }] };
  assert.match([make(clamp, [...MILLS, V60])].flatMap((m) => [...m.errors, ...m.warnings]).join(), /Not engraved: PN 1042-B, as the clamp at X1\.1 Y2\.9 stands there/);
  // on a floor close to its wall: a thin tool gets there, a stout one doesn't
  const near = only(['Rev: a+b & 10%'], (e) => ({ ...e, strokes: [[[3, 0.78], [3.6, 0.78]]] }));
  assert.equal(cutsOf(make(near, [...MILLS, tool(4, 0.25, '[CHAMFER 60] engraving tool'), V60]))[0].tool, 5);
  assert.match(make(near, [...MILLS, tool(4, 0.25, '[CHAMFER 60] engraving tool')]).errors.join(), /The walls beside it leave the tool no room/);
  // in a corner that the cutter of the walls (1/4) left round, metal still stands
  const corner = only(['Rev: a+b & 10%'], (e) => ({ ...e, strokes: [[[2.29, 0.79], [2.6, 1.1]]] })), sharp = { ...corner };
  assert.match(make(sharp, [MILLS[0], MILLS[2], V60]).errors.join(), /What stands over it is not cut|leave the tool no room/);
  // left out by hand it is no reason to stop, and the page says how
  const [key] = keyOf(pn, 'engrave'), left = make(pn, MILLS, { over: { [key]: { skip: true } } });
  assert.equal(left.ok, true);
  const plan = planPart(pn, pn.setups[0], placePart(pn, pn.setups[0], 'inch').bounds, MILLS, cleanCam({}), null);
  assert.match(programHtml(plan, cleanCam({}), false, '', false), /ENGRAVE &quot;PN 1042-B&quot;, 0\.125 HIGH[\s\S]*Nothing in the tool table/);
});

test('its way: down at the plunge feed, a little up between strokes, short travel, no stroke twice', () => {
  const r = make(only(['PN 1042-B']), [...MILLS, V90]), text = r.program.slice(r.program.indexOf('(ENGRAVE')), lines = text.split('\n');
  const [cut] = cutsOf(r), plunge = lines.filter((l) => /^G1 Z/.test(l));
  assert.ok(plunge.length && plunge.every((l) => l === `G1 Z-0.005 F${+(cut.feed * 0.4).toFixed(2)}`), plunge.join());
  assert.ok(lines.slice(0, lines.indexOf('G0 Z0.1')).filter((l) => /^G0 Z/.test(l)).every((l) => ['G0 Z0.05', 'G0 Z0.02'].includes(l)), text);
  assert.ok(lines.some((l) => /^G[23] X/.test(l)));
  assert.equal(cut.rpm, 3750);
  // strokes from either end, and the travel between them no longer than as they are given
  const scale = Array.from({ length: 21 }, (_v, i) => [{ x: i / 10, y: 0 }, { x: i / 10, y: 1 }]), gap = (l) => l.reduce((n, s, i) => n + (i ? Math.hypot(s[0].x - l[i - 1].at(-1).x, s[0].y - l[i - 1].at(-1).y) : 0), 0);
  assert.ok(Math.abs(gap(inOrder(scale)) - 2) < 1e-9);
  const arc = [{ x: 0, y: 0 }, { x: 1, y: 1, cx: 1, cy: 0, g: 2 }], far = inOrder([[{ x: 5, y: 5 }, { x: 1, y: 1.1 }], arc])[1];
  assert.deepEqual(far, [{ x: 1, y: 1 }, { x: 0, y: 0, cx: 1, cy: 0, g: 3 }]);
  for (const [a, b] of [[arc, far]]) assert.ok(pointsOn(a, 0.1).every((p) => pointsOn(b, 0.001).some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.002)));
});

// ---- the cut stock, by its heights: what the tool's cone leaves
const N = 700;
function cutStock(program, tools, lo, span) {
  const z = new Float32Array(N * N), k = 1;
  let [x, y, at, t] = [0, 0, 1, null], g = 0;
  for (const raw of program.split('\n')) {
    const s = raw.replace(/\([^)]*\)/g, ''), w = Object.fromEntries([...s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)].map((m) => [m[1], +m[2]]));
    if (/M6/.test(s)) t = tools.find((q) => q.tool === w.T);
    const m = s.match(/^G([0-3])\b/);
    if (!m) continue;
    g = +m[1];
    const [X, Y, Z] = [w.X ?? x, w.Y ?? y, w.Z ?? at];
    const pts = g < 2 ? [{ x, y }, { x: X, y: Y }] : pointsOn([{ x, y }, { x: X, y: Y, cx: x + w.I, cy: y + w.J, g }], 0.002);
    if (g && t && toolUse(t) === 'engrave' && Math.min(at, Z) < 0) for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]], slope = Math.tan(t.profile.tip_angle * Math.PI / 360), r = -Z * slope, dx = b.x - a.x, dy = b.y - a.y, ll = dx * dx + dy * dy || 1;
      for (let j = Math.max(0, Math.floor((Math.min(a.y, b.y) - r - lo[1]) / span[1] * N)); j <= Math.min(N - 1, Math.floor((Math.max(a.y, b.y) + r - lo[1]) / span[1] * N)); j++) for (let c = Math.max(0, Math.floor((Math.min(a.x, b.x) - r - lo[0]) / span[0] * N)); c <= Math.min(N - 1, Math.floor((Math.max(a.x, b.x) + r - lo[0]) / span[0] * N)); c++) {
        const px = lo[0] + (c + 0.5) * span[0] / N - a.x, py = lo[1] + (j + 0.5) * span[1] / N - a.y, u = Math.max(0, Math.min(1, (px * dx + py * dy) / ll)), h = Z + Math.hypot(px - u * dx, py - u * dy) / slope;
        if (h < z[j * N + c]) z[j * N + c] = h;
      }
    }
    [x, y, at] = [X, Y, Z];
  }
  return z;
}

test('COMPARE lets it cut the grooves as deep and as wide as declared, and says when it is more', () => {
  const lo = [0.5, 2.4], span = [1.2, 0.4], tools = [...MILLS, V60], part = only(['PN 1042-B'], (e) => ({ ...e, depth: 0.012 })), placed = placePart(part, part.setups[0], 'inch');
  assert.equal(placed.engravings.length, 1);
  const flat = new Float32Array(N * N), floors = engraveFloors(placed.engravings, lo, span, N, N, threadFloors([], lo, span, N, N));
  const compare = (stock, f = floors) => compareHeights({ stock, part: flat, outside: outsideCells(flat, N, N), floors: f, w: N, h: N, lo, span, bottom: -0.75, tol: 0.002 });
  const cut = cutStock(make(part, tools).program, tools, lo, span);
  assert.ok(cut.reduce((a, b) => Math.min(a, b)) < -0.0115);
  assert.equal(compare(cut).gouge, 0);
  assert.ok(compare(cut, null).gouge > 0.009);                                                 // without being told of them it would be
  // deeper than declared, or beside where it was declared
  const deep = cut.map((z) => (z < 0 ? z - 0.004 : z)), aside = cut.map((_z, c) => (c % N > 40 ? cut[c - 40] : 0));
  assert.ok(Math.abs(compare(deep).gouge - 0.004) < 6e-4);
  assert.ok(compare(aside).gouge > 0.009);
  // from below the same grooves are not there
  assert.equal(placePart(part, part.setups[1], 'inch').engravings.length, 0);
  assert.equal(placePart({ ...part, engravings: undefined }, part.setups[0], 'inch').engravings.length, 0);
  // millimetres and a zero of its own
  const mm = read('part_engrave_mm'), here = placePart(mm, mm.setups[0], 'inch').engravings;
  assert.ok(Math.abs(here[0].depth - 0.13 / 25.4) < 1e-9 && Math.abs(here[0].z) < 1e-9 && here[2].strokes[0][0].x > 0.7);
  const [p, q] = [engravingsOf(mm, mm.setups[0], { zero: [-40, -20, 0] }, 1 / 25.4)[2].strokes[0][0], here[2].strokes[0][0]];
  assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-9);
});

test('the V groove shows in the simulator, per pixel and in the grid', () => {
  const seg = [{ type: 'feed', start: [0.2, 0.5, -0.005], end: [0.8, 0.5, -0.005], tool: 5 }], prof = V60.profile;
  const inst = buildInstances(seg, { 5: 0.125 }, { 5: prof }), t = toolParams({ shape: 'chamfer', radius: 0.0625, tipDia: 0, tipAngle: 60 });
  assert.deepEqual(Array.from(inst.data.subarray(6, 10), (v) => +v.toFixed(5)), t.map((v) => +v.toFixed(5)));
  assert.ok(Math.abs(profileHeight(t, 0.0058 / 2) - 0.005) < 3e-5);
  const at = (y) => pieceLowestZ([0.2, 0.5, -0.005], [0.8, 0.5, -0.005], t, [0.5, y]);
  assert.ok(Math.abs(at(0.5) + 0.005) < 2e-4 && Math.abs(at(0.5 + 0.00144) + 0.0025) < 2e-4 && at(0.5 + 0.004) > 0, [at(0.5), at(0.50144), at(0.504)].join());
  assert.ok(PIECE > 0);
  const grid = createDexelGrid({ min: [0, 0, -0.5], max: [1, 1, 0] }, { maxRes: 480 });
  sweepSegment(grid, seg[0], prof);
  let low = 0;
  for (let c = 0; c < grid.nx * grid.ny; c++) low = Math.min(low, grid.intervals[c * 6 + 1]);
  assert.ok(low < -0.002 && low >= -0.0051, String(low));
});

test('the planner asks nothing new of parts without engravings', () => {
  const r = planHoles({ holes: [], elsewhere: [], lost: [], missing: [], odd: [] }, MILLS, { stock: { min: [0, 0, -1], max: [1, 1, 0] }, material: 'aluminum', bottom: -1 });
  assert.deepEqual(r.cuts, []);
  assert.ok(MATERIALS.steel.deep < MATERIALS.aluminum.deep);
});
