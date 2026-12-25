// cutters that give a shape in one pass (planner/tools/tool_forms.js, planner/edges/part_forms.js): node --test test_part_forms.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { roundIn, roundShape, roundAt, roundOver, formUse, pilotIn } from '../../../planner/tools/tool_forms.js';
import { toolUse } from '../../../planner/part_cam.js';
import { makeProgram } from '../../../planner/part_make.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { profileHeight, toolParams } from '../../../simulator/metal/stock_hd.js';
import { normalizeToolProfile } from '../../../simulator/metal/stock_sim.js';
import { stepsOf, nearOnly } from '../../../planner/edges/part_forms.js';

const near = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const tool = (n, d, comment) => ({ tool: n, diameter: d, comment, profile: parseToolCommentProfile(comment, d) });

// (the service reads them the same way: test_tool_forms.py)
test('the same words mean the same to the page and to the service', () => {
  const { rounds, uses } = JSON.parse(fs.readFileSync(new URL('../../test-data/tool_forms.json', import.meta.url)));
  for (const [words, d, r, small, straight] of rounds) { const q = roundShape(words, d); assert.equal(!!q, !!r, words); if (q) { near(q.r, r); near(q.small, small); near(q.straight, straight); } }
  for (const [words, use] of uses) assert.equal(formUse(words), use, words);
  near(roundShape('1/8 R corner rounding mill', 0.625).small, 0.375);
});

test('a corner rounding cutter is read from its words, in inches and in millimetres', () => {
  for (const [words, d, r, small, straight = 0] of [
    ['1/8 R corner rounding mill, 1/4 small end', 0.625, 0.125, 0.25], ['corner rounding end mill 1/16 radius, pilot 0.25, 3/8 shank', 0.4375, 0.0625, 0.25], ['1/8-R corner-rounding, 1/4" pilot', 0.5, 0.125, 0.25],
    ['round over cutter R=.125 pilot .25', 0.5, 0.125, 0.25], ['1/4 corner rounding end mill, 3/8 pilot dia, 1 in wide', 1, 0.25, 0.375], ['1/8 R corner rounder, 1/4 small end, 0.145 to shoulder', 0.625, 0.125, 0.25, 0.02],
    ['R3 corner rounding cutter, 6 mm small end', 12 / 25.4, 3 / 25.4, 6 / 25.4], ['3mm radius corner rounding, tip 7mm', 15.9 / 25.4, 3 / 25.4, 7 / 25.4], ['concave cutter R1.5, small end 6', 9 / 25.4, 1.5 / 25.4, 6 / 25.4],
    ['corner rounding cutter R12, end dia 8, 14 mm to shoulder', 32 / 25.4, 12 / 25.4, 8 / 25.4, 2 / 25.4], ['quarter round cutter 0.5 mm radius, 5 mm pilot', 6 / 25.4, 0.5 / 25.4, 5 / 25.4]]) {
    const q = roundIn(words, d);
    assert.ok(q && !q.bad, words);
    near(q.r, r); near(q.small, small); near(q.straight, straight);
    assert.equal(toolUse(tool(1, d, words)), 'round', words);
  }
  // what isn't said is not made up, and what can't be true is no cutter
  assert.deepEqual([roundIn('1/8 R corner rounding mill', 0.625).small, roundIn('corner rounding mill, 1/4 pilot', 0.625).r], [0, 0]);
  assert.ok(roundIn('1/2 in corner rounding, 1/4 pilot', 0.5).bad);
  assert.ok(roundIn('1/8 R corner rounding, 1/2 small end', 0.625).bad);
  assert.ok(roundIn('1/8 R back side corner rounding, 1/4 small end', 0.625).back);
  assert.equal(roundIn('1/2 end mill with 0.06 corner radius', 0.5), null);
  assert.equal(roundIn('1/4 ball end mill', 0.25), null);
});

test('its profile is hollow: narrow at its end, and as wide as it is at its shoulder', () => {
  const q = roundIn('1/8 R corner rounding mill, 1/4 small end, 0.145 to shoulder', 0.625);
  for (const [h, r] of [[0, 0.125], [0.02, 0.125], [0.145, 0.3125], [0.2, 0.3125], [0.02 + 0.125 * Math.SQRT1_2, 0.125 + 0.125 * (1 - Math.SQRT1_2)]]) near(roundAt(q, h), r);
  near(roundOver(q, 0.1), 0); near(roundOver(q, 0.3), 0.145);
  for (const h of [0.03, 0.06, 0.1, 0.14]) near(roundOver(q, roundAt(q, h)), h);
  // the pictures of the stock have the same shape
  const p = parseToolCommentProfile('1/8 R corner rounding mill, 1/4 small end', 0.625), t = toolParams(normalizeToolProfile(p)), o = roundIn('1/8 R corner rounding mill, 1/4 small end', 0.625);
  assert.equal(p.shape, 'round');
  for (const r of [0.05, 0.126, 0.16, 0.2, 0.24, 0.3]) near(profileHeight(t, r), roundOver(o, r));
});

test('other cutters with a shape are known by their words, and none is taken for an end mill or a drill', () => {
  for (const [words, d, use] of [['1/2 roughing end mill, 4 flute', 0.5, 'rougher'], ['12 mm corncob end mill', 0.4724, 'rougher'], ['3/4 rougher, cobalt', 0.75, 'rougher'], ['1/2 end mill for roughing', 0.5, 'rougher'],
    ['1/2 roughing and finishing end mill', 0.5, 'mill'], ['1/2 end mill', 0.5, 'mill'], ['1/2 ball end mill for roughing', 0.5, 'ball'], ['step drill 3/16 to 1/2', 0.5, 'step'], ['M6 step drill 5 x 9', 0.354, 'step'],
    ['1 in annular cutter', 1, 'annular'], ['1 1/2 hole saw', 1.5, 'annular'], ['20 mm core drill', 0.787, 'annular'], ['1/2 spot facer', 0.5, 'spotface'], ['3/8 spot drill', 0.375, 'spot'], ['2 1/2 fly cutter', 2.5, 'face'], ['60 mm flycutter', 2.36, 'face'],
    ['1/4 socket head screw counterbore', 0.4375, 'counterbore'], ['M6 socket head screw counterbore', 0.433, 'counterbore'], ['#404 woodruff cutter', 0.5, 'undercut'], ['2 x 1/32 slitting saw', 2, 'undercut'], ['3 in side milling cutter', 3, 'undercut'],
    ['#606 key seat cutter', 0.75, 'undercut'], ['1/4-20 tap', 0.25, 'tap'], ['[DRILL 118] 1/4 drill', 0.25, 'drill']]) assert.equal(toolUse(tool(1, d, words)), use, words);
  assert.equal(formUse('1/2 end mill, carbide'), '');
});

test('its passes: the last takes a hair, those before it about the same each', () => {
  const small = stepsOf(0.125, 0.02), big = stepsOf(0.5, 0.01);
  assert.equal(small.steps.length, 2);
  near(small.steps[0], 0.01); assert.equal(small.steps[1], 0);
  assert.ok(big.steps.length > 4 && big.steps.every((e, i, l) => !i || e < l[i - 1]) && big.area < 0.0125, JSON.stringify(big));
});

// ---- a plate with rounded top edges, and in it a pocket whose rim is rounded too
const N = 12;
/** a rectangle with round corners, w x h, its edge moved in by d (d < 0: out): in 8 pieces, a side and a corner by turns: [[points], ...], each piece ends where the next begins */
function rounded(cx, cy, w, h, c, d) {
  const r = c - d, out = [], k = [[w / 2 - c, h / 2 - c], [-(w / 2 - c), h / 2 - c], [-(w / 2 - c), -(h / 2 - c)], [w / 2 - c, -(h / 2 - c)]];
  const arc = k.map(([x, y], i) => Array.from({ length: N + 1 }, (_v, j) => { const a = (i + j / N) * Math.PI / 2; return [cx + x + r * Math.cos(a), cy + y + r * Math.sin(a)]; }));
  for (let i = 0; i < 4; i++) out.push(arc[i], [arc[i][N], arc[(i + 1) % 4][0]]);
  return out;
}
function plate({ R = 0.125, W = 5, H = 3, T = 0.75, C = 0.4, pocket = null } = {}) {
  const faces = [], verts = [], tris = [], add = (type, pts, t, more = {}) => { faces.push({ type, v: pts.length, t: t.length, ...more }); for (const p of pts) verts.push(...p); for (const q of t) tris.push(...q); };
  const steps = Array.from({ length: 13 }, (_v, i) => { const a = i / 12 * Math.PI / 2; return [R * (1 - Math.cos(a)), -R + R * Math.sin(a)]; });       // how far in, how high
  /** strips between rings, piece by piece; way 1: the metal is inside of it */
  const skin = (rings, types, way) => { for (let k = 0; k < 8; k++) { const pts = rings.flatMap(({ at, z }) => at[k].map((p) => [...p, z])), n = rings[0].at[k].length, t = []; for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j + 1 < n; j++) { const [a, b] = [i * n + j, (i + 1) * n + j]; t.push(...(way > 0 ? [[a, a + 1, b + 1], [a, b + 1, b]] : [[a, b + 1, a + 1], [a, b, b + 1]])); } add(types[k % 2], pts, t); } };
  const flat = (z, outer, inner, up) => { const o = outer.flatMap((p) => p.slice(0, -1)), i = inner ? inner.flatMap((p) => p.slice(0, -1)) : null, n = o.length, pts = [...o, ...(i || [[0, 0]])].map((p) => [...p, z]), t = []; for (let a = 0; a < n; a++) { const b = (a + 1) % n, q = i ? [[a, b, n + b], [a, n + b, n + a]] : [[a, b, n]]; t.push(...(up ? q : q.map((v) => [...v].reverse()))); } add('PLANE', pts, t); };
  const out = (d) => rounded(0, 0, W, H, C, d), into = pocket ? (d) => rounded(0, 0, pocket.w, pocket.h, pocket.c, -d) : null;
  skin([{ at: out(0), z: -T }, { at: out(0), z: -R }], ['SPLINE', 'PLANE'], 1);
  skin(steps.map(([d, z]) => ({ at: out(d), z })), ['TORUS', 'SPLINE'], 1);
  flat(0, out(R), into && into(R), true); flat(-T, out(0), null, false);
  if (into) { skin([{ at: into(0), z: -pocket.deep }, { at: into(0), z: -R }], ['SPLINE', 'PLANE'], -1); skin(steps.map(([d, z]) => ({ at: into(d), z })), ['TORUS', 'SPLINE'], -1); flat(-pocket.deep, into(0), null, true); }
  /** the part's height at a place */
  const inset = (x, y, w, h, c) => { const [a, b] = [Math.abs(x) - (w / 2 - c), Math.abs(y) - (h / 2 - c)]; return c - (a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b)); }, over = (d) => (d <= 0 ? -Infinity : d >= R ? 0 : -R + Math.sqrt(R * R - (R - d) ** 2));
  const height = (x, y) => { const d = inset(x, y, W, H, C); if (d <= 0) return -Infinity; if (!pocket) return over(d); const p = inset(x, y, pocket.w, pocket.h, pocket.c); return p >= 0 ? -pocket.deep : Math.min(over(d), over(-p)); };
  return { part: { units: 'inch', bounds: { min: [-W / 2, -H / 2, -T], max: [W / 2, H / 2, 0] }, faces, verts, tris, edges: [], threads: [], reams: [], holding: [], setups: [{ name: 'top', face: '+Z', origin: 'model' }], volume: 1 }, height };
}
const TOOLS = [tool(7, 0.5, '1/2 end mill, carbide'), tool(3, 0.25, '1/4 end mill, carbide'), tool(31, 0.5, '[BALL] 1/2 ball end mill, carbide'), tool(29, 0.125, '[BALL] 1/8 ball end mill, carbide')];
const ROUNDS = [tool(744, 0.625, '1/8 R corner rounding mill, 1/4 small end, carbide'), tool(753, 12 / 25.4, 'R3 corner rounding cutter, 6 mm small end')];
/** the G-code's moves with a tool: [{g, x, y, z, from: [x, y, z]}], arcs as short lines */
function movesOf(program, T) {
  const out = [];
  let [x, y, z, g, now] = [0, 0, 9, 0, 0];
  for (const l of program.split('\n')) {
    const w = Object.fromEntries([...l.replace(/\([^)]*\)/g, '').matchAll(/([A-Z])(-?\d*\.?\d+)/g)].map(([, a, v]) => [a, +v]));
    if (/^o\d+/.test(l)) continue;
    if (w.T) now = w.T;
    if (w.G !== undefined && w.G < 4) g = w.G; else if (w.G !== undefined) continue;
    if (!['X', 'Y', 'Z'].some((a) => a in w)) continue;
    const to = [w.X ?? x, w.Y ?? y, w.Z ?? z];
    if (now === T) {
      if (g < 2) { const n = Math.max(1, Math.ceil(Math.hypot(to[0] - x, to[1] - y) / 0.02)); for (let i = 1; i <= n; i++) out.push({ g, x: x + (to[0] - x) * i / n, y: y + (to[1] - y) * i / n, z: z + (to[2] - z) * i / n }); } else {
        const c = [x + (w.I || 0), y + (w.J || 0)], r = Math.hypot(x - c[0], y - c[1]), a = Math.atan2(y - c[1], x - c[0]);
        let b = Math.atan2(to[1] - c[1], to[0] - c[0]) - a;
        if (g === 3) while (b < 1e-6) b += 2 * Math.PI; else while (b > -1e-6) b -= 2 * Math.PI;
        const n = Math.max(4, Math.ceil(Math.abs(b) * r / 0.02));
        for (let i = 1; i <= n; i++) out.push({ g, x: c[0] + r * Math.cos(a + b * i / n), y: c[1] + r * Math.sin(a + b * i / n), z });
      }
    }
    [x, y, z] = to;
  }
  return out;
}

test('all rounded edges of a plate and of its pocket in two passes each, exactly round, and nothing cut into', () => {
  const { part, height } = plate({ pocket: { w: 2.4, h: 1.4, c: 0.25, deep: 0.35 } }), plain = makeProgram(part, { tools: TOOLS, out: 'ngc', name: 'P' }), m = makeProgram(part, { tools: [...TOOLS, ...ROUNDS], out: 'ngc', name: 'P' });
  assert.deepEqual(m.errors, []);
  assert.ok(plain.cuts.some((c) => /BALL MILL/.test(c.title)));
  assert.equal(m.cuts.some((c) => /BALL MILL/.test(c.title)), false);
  const cuts = m.cuts.filter((c) => c.title === 'ROUND EDGES R0.125');
  assert.deepEqual(cuts.map((c) => [c.tool, c.count]), [[744, 2], [744, 2]]);
  assert.match(m.program, /T744 LENGTH: TO ITS SMALL END/);
  const q = roundIn(ROUNDS[0].comment, 0.625), moves = movesOf(m.program, 744);
  // the cutter let down over places all round: never into the part, and in the end right on the round
  for (const [x, y] of [[2.45, 0.3], [2.48, -1], [1, 1.45], [2.3, 1.36], [1.23, 0.2], [0.4, 0.74], [1.15, 0.66]]) {
    let low = Infinity;
    for (const p of moves) { const d = Math.hypot(p.x - x, p.y - y); if (d < q.wide / 2) { const z = p.z + roundOver(q, d); if (p.g) low = Math.min(low, z); else assert.ok(z > -0.0305 + 0.0005 || z > height(x, y), 'at rapid'); } }
    near(low, height(x, y), 1e-3);
  }
  // beside the pocket's wall and the outside its small end just touches
  assert.ok(moves.every((p) => p.z > -0.1255));
  // letter for letter as before where the shop has no such cutter that says enough
  const blind = makeProgram(part, { tools: [...TOOLS, tool(744, 0.625, '1/8 R corner rounding mill'), tool(745, 0.625, '1/16 R corner rounding mill, 1/4 small end')], out: 'ngc', name: 'P' });
  assert.equal(blind.program, plain.program);
  assert.ok(blind.cuts.some((c) => c.notes.some((t) => /how wide its small end is/.test(t))));
});

test('in a slot hardly wider than its small end it takes no more metal at once than elsewhere: there the ball does it', () => {
  const R12 = tool(815, 1.125, '3/8 R corner rounding mill, 3/8 small end'), all = [...TOOLS, tool(105, 0.125, '1/8 end mill, carbide'), R12];
  // the passes that stay further out of the shape have no room in the narrow one: its last pass would take the metal of all of them
  for (const [w, whole] of [[0.39, false], [0.9, true]]) {
    const { part } = plate({ R: 0.375, C: 0.6, pocket: { w: 2.4, h: w, c: w / 2 - 0.001, deep: 0.5 } }), plan = (over) => makeProgram(part, { tools: all, material: 'steel', out: 'ngc', name: 'P', few: false, over }), first = plan({}), over = {};
    for (const c of first.list.cuts) if (c.kind === 'surface') over[c.key] = { tool: 815 };
    const m = Object.keys(over).length ? plan(over) : first, at = movesOf(m.program, 815).filter((q) => q.g && q.z < -0.01 && Math.abs(q.x) < 1.1 && Math.abs(q.y) < 0.9);
    assert.deepEqual(m.errors, []);
    assert.equal(at.length > 0, whole, `${w} wide: ${at.length} moves in it`);
  }
});

test('the same in the conversational program', () => {
  const { part } = plate(), m = makeProgram(part, { tools: [...TOOLS, ...ROUNDS], out: 'dp', name: 'P' });
  assert.deepEqual(m.errors, []);
  assert.match(m.program, /ROUND EDGES R0\.125 - 2/);
  assert.match(m.program, /\(2\)X[\d.-]+Y[\d.-]+I[\d.-]+J[\d.-]+D[01]F/);
});

test('an inside corner smaller than its small end is left to the ball, and only that', () => {
  // (timed: as it is planned first. On so small a part the ball alone is done sooner, and that program would be taken)
  const { part } = plate({ pocket: { w: 2.4, h: 1.4, c: 0.0626, deep: 0.35 } }), all = [...TOOLS, tool(105, 0.125, '1/8 end mill, carbide')], m = makeProgram(part, { tools: [...all, ...ROUNDS], out: 'ngc', name: 'P', timed: true }), alone = makeProgram(part, { tools: all, out: 'ngc', name: 'P' });
  assert.deepEqual(m.errors, []);
  assert.ok(m.cuts.some((c) => /^ROUND EDGES/.test(c.title) && c.notes.some((t) => /is left to the ball/.test(t))));
  const ball = (p) => [31, 29].flatMap((T) => movesOf(p.program, T)).filter((q) => q.g && q.z < 0), left = ball(m);
  assert.ok(left.length && left.length < 0.6 * ball(alone).length, `${left.length} of ${ball(alone).length}`);
  // (from one corner to the next beside it it may stay down)
  for (const q of left) assert.ok(Math.abs(q.x) > 0.6 && Math.abs(q.x) < 1.7 && Math.abs(q.y) < 1.2, `the ball goes to ${q.x} ${q.y}`);
});

test('left out by hand the ball makes the edges; picked as the ball\'s tool the cutter makes them', () => {
  const { part } = plate({ W: 1.2, H: 1, C: 0.3 }), made = (over) => makeProgram(part, { tools: [...TOOLS, ...ROUNDS], out: 'ngc', name: 'P', over });
  // (a short way: the ball is as soon done, and says what else could be taken)
  const short = made({}), ball = short.list.cuts.find((c) => /BALL MILL/.test(c.title));
  if (ball) { assert.ok(ball.choices.some((t) => (t.tool ?? t) === 744)); assert.ok(made({ [ball.key]: { tool: 744 } }).cuts.some((c) => /^ROUND EDGES/.test(c.title))); }
  const long = plate(), off = makeProgram(long.part, { tools: [...TOOLS, ...ROUNDS], out: 'ngc', name: 'P', over: { 'round 0.125': { skip: true }, 'round late 0.125': { skip: true } } });
  assert.ok(off.cuts.some((c) => /BALL MILL/.test(c.title)) && !off.cuts.some((c) => /^ROUND EDGES/.test(c.title)));
});

test('a roughing end mill only clears round the part: it leaves more for the last cut, which another one makes', () => {
  const { part } = plate({ R: 0.05, W: 4, H: 3, C: 0.4 }), block = { min: [-2.2, -1.7, -0.75], max: [2.2, 1.7, 0] }, rough = tool(60, 0.5, '1/2 roughing end mill, 4 flute, carbide');
  for (const out of ['ngc', 'dp']) {
    const m = makeProgram(part, { tools: [...TOOLS, rough], block, out, name: 'P', partial: true, over: { outline: { tool: 60 } } }), of = (t) => m.cuts.filter((c) => c.tool === 60 && !t.test(c.title));
    assert.ok(m.cuts.some((c) => /^OUTLINE/.test(c.title) && c.tool === 60), JSON.stringify(m.errors));
    assert.deepEqual(of(/^OUTLINE/), []);
    assert.ok(m.cuts.some((c) => /^FINISH THE OUTLINE/.test(c.title) && c.tool !== 60));
    if (out === 'dp') continue;
    // never nearer than 0.02 to the finished side (its corners are measured on flat pieces here)
    for (const p of movesOf(m.program, 60)) { if (p.z > -0.06) continue; const [a, b] = [Math.abs(p.x) - 1.6, Math.abs(p.y) - 1.1], d = (a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b)) - 0.4 - 0.25; assert.ok(d > 0.0185, `${d} beside the wall`); }
  }
  // and where there is nothing else it is not taken for the walls
  const only = makeProgram(part, { tools: [rough, TOOLS[2], TOOLS[3]], block, out: 'ngc', name: 'P' });
  assert.equal(only.ok, false);
});

test('a counterbore cutter whose words say how thick its pilot is', () => {
  for (const [words, d, p] of [['1/2 counterbore, 17/64 pilot', 0.5, 17 / 64], ['counterbore 11 mm, pilot 6.6 mm', 11 / 25.4, 6.6 / 25.4], ['counterbore pilot 6.6', 11 / 25.4, 6.6 / 25.4], ['1/4 socket head screw counterbore', 0.4375, 0], ['1/2 counterbore, 5/8 pilot', 0.5, 0]]) near(pilotIn({ comment: words, diameter: d }), p);
});

test('of a ball\'s passes only what is near a place', () => {
  const pass = { closed: true, level: 1, pts: [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0], [0, 0, 0]] }, got = nearOnly([pass], [[0, 0]], 0.25);
  assert.equal(got.reduce((n, p) => n + p.pts.length, 0) > 10, true);
  assert.ok(got.every((p) => p.pts.every(([x, y]) => Math.hypot(x, y) < 0.26)));
  assert.equal(nearOnly([pass], [[9, 9]], 0.25).length, 0);
});
