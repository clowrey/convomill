// From a part's faces to a program: finding holes, choosing cuts, and what the written moves really do.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findHoles, holesOfSetup } from '../../planner/holes/part_holes.js';
import { planHoles, SHARES, edgeOf, powerAt, cleanSpindle, SPINDLE, toolUse, threadIn, shortest, materialOf, speedsOf, MATERIALS } from '../../planner/part_cam.js';
import { writeGcode, writeDp, consoleOnly } from '../../planner/part_post.js';
import { planPart, cleanCam, stockFor, stockIn, writeProgram, programHtml } from '../../planner/part_program.js';
import { parseToolCommentProfile } from '../../page/tools/tools.js';
import { findPockets } from '../../planner/pockets/part_pockets.js';
import { placePart, outsideCells } from '../../planner/part_geom.js';
import { offsetLoops, at as onPiece } from '../../planner/pockets/part_offset.js';
import { facePath, faceRegion, overAll } from '../../planner/outside/part_face.js';
import { follow } from '../../planner/pockets/part_pockets.js';
import { minutesOf } from '../../planner/pockets/part_adaptive.js';
import { chamfersOfSetup } from '../../planner/edges/part_chamfer.js';

// ---- a part from pieces of skin, as part_engine gives it
const N = 24;
function part(units = 'inch', bounds = { min: [0, 0, -1], max: [6, 4, 0] }) {
  const res = { top: () => p.top(), units, bounds, faces: [], verts: [], tris: [], edges: [], threads: [], setups: [{ name: 'top', face: '+Z', origin: 'model' }], holding: [] };
  const add = (f, pts, tris) => { res.faces.push({ ...f, v: pts.length, t: tris.length }); res.verts.push(...pts.flat()); res.tris.push(...tris.flat()); };
  const ring = (x, y, r, z, n = N, a0 = 0, a1 = 2 * Math.PI) => Array.from({ length: n + 1 }, (_v, i) => [x + r * Math.cos(a0 + (a1 - a0) * i / n), y + r * Math.sin(a0 + (a1 - a0) * i / n), z]);
  // flat skin between outlines: strips from corner to corner in X
  const fill = (loops, z) => {
    const edges = loops.flatMap((l) => l.map((a, i) => [a, l[(i + 1) % l.length]])).map(([a, b]) => (a[0] <= b[0] ? [a, b] : [b, a]));
    const xs = [...new Set(loops.flat().map((q) => q[0]))].sort((a, b) => a - b), pts = [], tris = [];
    const y = ([a, b], x) => a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
    for (let i = 1; i < xs.length; i++) {
      const [a, b] = [xs[i - 1], xs[i]];
      if (b - a < 1e-9) continue;
      const on = edges.filter(([p, q]) => p[0] <= a + 1e-12 && q[0] >= b - 1e-12).sort((p, q) => y(p, (a + b) / 2) - y(q, (a + b) / 2));
      for (let j = 0; j + 1 < on.length; j += 2) { const n = pts.length; pts.push([a, y(on[j], a), z], [b, y(on[j], b), z], [b, y(on[j + 1], b), z], [a, y(on[j + 1], a), z]); tris.push([n, n + 1, n + 2], [n, n + 2, n + 3]); }
    }
    add({ type: 'PLANE' }, pts, tris);
  };
  const mouths = [];
  const band = (a, b) => [[...a, ...b], a.slice(1).flatMap((_p, i) => [[i, i + 1, a.length + i], [i + 1, a.length + i + 1, a.length + i]])];
  const p = {
    get res() { return p.raw(); }, raw: () => res,
    /** the top face, round everything open in it, and the sides */
    top() { const b = bounds; if (!res.topped) { res.topped = true; fill([[[b.min[0], b.min[1]], [b.max[0], b.min[1]], [b.max[0], b.max[1]], [b.min[0], b.max[1]]], ...mouths.filter((m) => !mouths.some((q) => q !== m && Math.hypot(q.x - m.x, q.y - m.y) < 1e-9 && q.r > m.r)).map((m) => m.l)], bounds.max[2]);
      const c = [[b.min[0], b.min[1]], [b.max[0], b.min[1]], [b.max[0], b.max[1]], [b.min[0], b.max[1]]];
      c.forEach((q, i) => { const r = c[(i + 1) % 4]; add({ type: 'PLANE' }, [[...q, b.min[2]], [...r, b.min[2]], [...r, b.max[2]], [...q, b.max[2]]], [[0, 1, 2], [0, 2, 3]]); }); } return p; },
    wall(x, y, r, z0, z1, a0, a1) { if (z1 === bounds.max[2] && a0 === undefined) mouths.push({ x, y, r, l: ring(x, y, r, 0).slice(0, N).map((q) => q.slice(0, 2)) }); add({ type: 'CYLINDER', hole: true, radius: r, axis: [x, y, 0, 0, 0, 1] }, ...band(ring(x, y, r, z0, N, a0, a1), ring(x, y, r, z1, N, a0, a1))); return p; },
    cone(x, y, r0, z0, r1, z1) { if (z1 === bounds.max[2]) mouths.push({ x, y, r: r1, l: ring(x, y, r1, 0).slice(0, N).map((q) => q.slice(0, 2)) }); add({ type: 'CONE' }, ...band(ring(x, y, r0, z0), ring(x, y, r1, z1))); return p; },
    disc(x, y, r, z, r0 = 0) { add({ type: 'PLANE' }, ...band(ring(x, y, r0, z), ring(x, y, r, z))); return p; },
    through(x, y, d) { return p.wall(x, y, d / 2, -1, 0); },
    blind(x, y, d, deep) { return p.wall(x, y, d / 2, -deep, 0).disc(x, y, d / 2, -deep); },
    pointed(x, y, d, deep) { const h = d / 2 / Math.tan(59 * Math.PI / 180); return p.wall(x, y, d / 2, -deep, 0).cone(x, y, 0, -deep - h, d / 2, -deep); },
    thread(o) { res.threads.push({ kind: 'un', face: '+Z', method: null, drill_depth: null, depth: null, ...o }); return p; },
  };
  return p;
}
const tool = (n, d, comment) => ({ tool: n, diameter: d, comment, profile: parseToolCommentProfile(comment, d) });
const TOOLS = [tool(1, 0.5, '1/2 end mill'), tool(2, 0.25, '1/4 end mill'), tool(3, 0.201, '[DRILL 118] #7'), tool(4, 0.257, '[DRILL 118] F'), tool(5, 0.25, '1/4-20 tap'),
  tool(6, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'), tool(7, 0.5, '[CHAMFER 90] spot drill'), tool(8, 0.75, '[CHAMFER 82] countersink'), tool(9, 0.375, 'something')];
const NO_MILL = TOOLS.filter((t) => t.tool !== 6);        // no thread mill
const T14 = { thread: '1/4-20', major: 0.25, pitch: 0.05, drill: 0.201 };
const plan = (res, cam = {}, tools = TOOLS, wp = null, setup = res.setups[0]) => {
  if (res.top) res.top();
  const b = setup.face === '+Z' ? res.bounds : { min: [...res.bounds.min], max: [...res.bounds.max] };
  const k = res.units === 'mm' ? 1 / 25.4 : 1;
  return planPart(res, setup, { min: b.min.map((v) => v * k), max: b.max.map((v) => v * k) }, tools, cleanCam({ spot: false, ...cam }), wp);
};
const titles = (p) => p.cuts.map((c) => c.title);

// ---- what a program does: every move as short straight steps, in inches
function moves(gcode) {
  const out = [];
  let pos = [0, 0, 5], g = 0, k = 1, feed = 0, tool = 0, skip = false;
  gcode.split('\n').forEach((raw, i) => {
    const s = raw.replace(/\([^)]*\)/g, '').trim();
    if (/^o\d+ if/.test(s)) { skip = pos[2] >= 1; return; }
    if (/^o\d+ else/.test(s)) { skip = !skip; return; }
    if (/^o\d+ endif/.test(s)) { skip = false; return; }
    if (!s || skip || /^o</.test(s)) return;
    const w = {};
    for (const m of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) (m[1] === 'G' ? (w.G ||= []) : (w[m[1]] = +m[2], [])).push(+m[2]);
    if (w.T) tool = w.T;
    for (const c of w.G || []) { if (c <= 3) g = c; if (c === 20) k = 1; if (c === 21) k = 1 / 25.4; }
    if ((w.G || []).some((c) => c > 3) && !('X' in w || 'Z' in w)) return;
    if (w.F) feed = w.F * k;
    if (!('X' in w || 'Y' in w || 'Z' in w || 'I' in w)) return;
    const to = ['X', 'Y', 'Z'].map((a, j) => (a in w ? w[a] * k : pos[j]));
    if (g < 2) {
      const n = Math.max(1, Math.ceil(Math.hypot(...to.map((v, j) => v - pos[j])) / 0.01));
      for (let j = 1; j <= n; j++) out.push({ g, tool, feed, line: i, p: pos.map((v, a) => v + (to[a] - v) * j / n) });
    } else {
      const c = [pos[0] + (w.I || 0) * k, pos[1] + (w.J || 0) * k];
      const [r0, r1] = [Math.hypot(pos[0] - c[0], pos[1] - c[1]), Math.hypot(to[0] - c[0], to[1] - c[1])];
      assert.ok(Math.abs(r0 - r1) < 0.0004, `line ${i + 1}: ${raw}: the arc's ends are at radius ${r0} and ${r1}`);
      const a0 = Math.atan2(pos[1] - c[1], pos[0] - c[0]);
      let a = Math.atan2(to[1] - c[1], to[0] - c[0]) - a0;
      if (g === 3) { while (a < 1e-6) a += 2 * Math.PI; } else while (a > -1e-6) a -= 2 * Math.PI;
      const n = Math.max(8, Math.ceil(Math.abs(a) * r0 / 0.01));
      for (let j = 1; j <= n; j++) out.push({ g, tool, feed, line: i, p: [c[0] + r0 * Math.cos(a0 + a * j / n), c[1] + r0 * Math.sin(a0 + a * j / n), pos[2] + (to[2] - pos[2]) * j / n] });
    }
    pos = to;
  });
  return out;
}
/** No step cuts outside its hole, and no rapid goes where no feed has been. holes: [{x, y, r, bottom, tool?}] */
function check(gcode, holes, tools = TOOLS, top = 0) {
  const at = moves(gcode);
  assert.ok(at.every((m) => m.g !== 2), 'climb milling with M3 runs counterclockwise inside a hole');
  const been = [];
  for (const m of at) {
    const tr = tools.find((t) => t.tool === m.tool)?.diameter / 2 || 0;
    const [x, y, z] = m.p;
    if (z >= top - 1e-9) continue;
    const drilling = /drill|tap|spot|counter/i.test(tools.find((t) => t.tool === m.tool).comment);
    const ok = holes.some((h) => (!h.tool || h.tool === m.tool) && z >= h.bottom - 1e-4 && Math.hypot(x - h.x, y - h.y) + (drilling ? 0 : tr) <= h.r + 2e-4);
    assert.ok(ok, `line ${m.line + 1}: T${m.tool} at ${m.p.map((v) => v.toFixed(4))} is outside every hole`);
    if (m.g === 0) assert.ok(been.some((q) => Math.hypot(q[0] - x, q[1] - y) < q[3] + 1e-3 && q[2] <= z + 1e-6), `line ${m.line + 1}: a rapid into metal at ${m.p.map((v) => v.toFixed(4))}`);
    else been.push([x, y, z, tr]);
  }
  return at;
}

test('holes: through, blind, drilled to a point, counterbored and countersunk', () => {
  const p = part().through(1, 1, 0.5).blind(2, 1, 0.5, 0.4).pointed(3, 1, 0.201, 0.6)
    .wall(4, 1, 0.133, -1, -0.3).disc(4, 1, 0.25, -0.3, 0.133).wall(4, 1, 0.25, -0.3, 0)
    .wall(5, 1, 0.133, -1, -0.117).cone(5, 1, 0.133, -0.117, 0.25, 0);
  const { holes, odd } = findHoles(p.res, p.res.setups[0]);
  const at = (x) => holes.find((h) => Math.abs(h.x - x) < 1e-6);
  assert.deepEqual([holes.length, odd.length], [5, 0]);
  assert.deepEqual([1, 2, 3, 4, 5].map((x) => at(x).end), ['open', 'flat', 'point', 'open', 'open']);
  assert.equal(at(1).gap, Infinity);
  assert.deepEqual(at(4).levels.map((l) => [l.type, +l.r.toFixed(4), +l.bottom.toFixed(4)]), [['cyl', 0.25, -0.3], ['cyl', 0.133, -1]]);
  assert.deepEqual(at(5).levels.map((l) => l.type), ['cone', 'cyl']);
});

test('a stepped hole stays one hole when a wide ring round the same middle begins where its narrow level does', () => {
  const p = part().wall(3, 2, 0.5, -0.25, 0).disc(3, 2, 0.5, -0.25, 0.375).wall(3, 2, 0.375, -1, -0.25).wall(3, 2, 1.5, -1, -0.25);
  const h = findHoles(p.res, p.res.setups[0]).holes.find((q) => Math.abs(q.levels[0].r - 0.5) < 1e-6);
  assert.deepEqual([h.levels.map((l) => l.r), h.end], [[0.5, 0.375], 'open']);
});

test('not holes: a slot\'s end, a ring round a boss, a hole under a roof', () => {
  const slot = part().wall(1, 1, 0.25, -0.5, 0, 0, Math.PI).disc(1, 1, 0.25, -0.5);
  assert.equal(findHoles(slot.res, slot.res.setups[0]).holes.length, 0);
  const ring = part().wall(1, 1, 0.5, -0.2, 0).disc(1, 1, 0.5, -0.2, 0.3).disc(1, 1, 0.3, 0);
  const r = findHoles(ring.res, ring.res.setups[0]);
  assert.deepEqual([r.holes.length, r.odd.length], [0, 1]);
  const roof = part().wall(1, 1, 0.25, -1, -0.5).disc(1, 1, 0.4, -0.2);
  assert.equal(findHoles(roof.res, roof.res.setups[0]).holes.length, 0);
});

test('a hole into a cavity knows how far the drill may come out', () => {
  const p = part().wall(1, 1, 0.1005, -0.5, 0).disc(1, 1, 0.5, -0.6);
  assert.ok(Math.abs(findHoles(p.res, p.res.setups[0]).holes[0].gap - 0.1) < 1e-6);
  assert.match(plan(p.res).cuts[0].error, '' || /^$/);
  const tight = part().wall(1, 1, 0.1005, -0.5, 0).disc(1, 1, 0.5, -0.55);
  assert.match(plan(tight.res).cuts[0].error, /point needs/);
});

test('a part turned over: through holes are made once, in the first setup that reaches them', () => {
  const p = part().through(1, 1, 0.257).wall(3, 1, 0.1005, -1, -0.5).disc(3, 1, 0.1005, -0.5);
  p.res.setups = [{ name: 'top', face: '+Z', origin: 'model' }, { name: 'bottom', face: '-Z', origin: 'corner' }];
  const [a, b] = p.res.setups.map((s) => holesOfSetup(p.res, p.res.setups, s));
  assert.deepEqual([a.holes.length, b.holes.length, b.elsewhere.length], [1, 1, 1]);
  assert.deepEqual([b.holes[0].x, b.holes[0].y, b.holes[0].levels[0].top].map((v) => +v.toFixed(4)), [3, 3, 0]);    // turned about X, zero at the new left front corner
});

test('tools are used for what their comment says, never by their diameter alone', () => {
  assert.deepEqual(TOOLS.map(toolUse), ['mill', 'mill', 'drill', 'drill', 'tap', 'threadmill', 'spot', 'chamfer', '']);
  assert.equal(toolUse(tool(1, 0.201, '#7 drill, 1/4-20 tap drill')), 'drill');
  assert.equal(toolUse(tool(1, 0.5, 'placeholder: set the real diameter')), '');
  const near = (t, major, pitch) => Math.abs(t.major - major) < 1e-6 && Math.abs(t.pitch - pitch) < 1e-6;
  assert.ok(near(threadIn('5/16-18 tap'), 0.3125, 1 / 18));
  assert.ok(near(threadIn('#10-32 spiral point tap'), 0.19, 1 / 32));
  assert.ok(near(threadIn('8-32 tap'), 0.164, 1 / 32));
  assert.ok(near(threadIn('M6x1 tap'), 6 / 25.4, 1 / 25.4));
  assert.ok(threadIn('1/4-18 NPT tap').npt);
  assert.equal(threadIn('1/2 end mill'), null);
  const p = part().through(1, 1, 0.375 * 1.0);
  const only = plan(p.res, {}, [tool(9, 0.375, 'something')]);
  assert.match(only.cuts[0].error, /No drill/);
  assert.equal(only.cuts[0].choices[0].tool, 9);                                    // but it can be picked
  assert.equal(plan(p.res, { over: { 'bore 0.375': { tool: 2 } } }, TOOLS).cuts[0].tool.tool, 2);
});

test('every declared thread is made, or there is no program', () => {
  const hole = () => part().pointed(1, 1, 0.201, 0.65).thread({ ...T14, at: [1, 1, 0], depth: 0.5, drill_depth: 0.65 });
  assert.deepEqual(titles(plan(hole().res)), ['DRILL 0.201', 'TAP 1/4-20']);                 // a tap does it in seconds
  assert.deepEqual(titles(plan(hole().res, {}, NO_MILL)), ['DRILL 0.201', 'TAP 1/4-20']);
  assert.deepEqual(titles(plan(hole().res, { threads: { '1/4-20': 'thread_mill' } }, TOOLS)), ['DRILL 0.201', 'THREAD MILL 1/4-20']);
  const noTap = TOOLS.filter((t) => t.tool !== 5);
  const none = plan(hole().res, {}, noTap.filter((t) => t.tool !== 6));
  assert.match(none.errors.join(), /Nothing in the tool table makes 1\/4-20/);
  assert.throws(() => writeGcode(none, {}), /errors/);
  // asked for by name, the other way is not taken instead
  const mill = hole(); mill.res.threads[0].method = 'machine_tap';
  assert.match(plan(mill.res, {}, noTap).errors.join(), /No 1\/4-20 tap/);
  const hand = hole(); hand.res.threads[0].method = 'hand_tap';
  const h = plan(hand.res, {}, noTap);
  assert.deepEqual([titles(h), h.errors, h.handTaps.length], [['DRILL 0.201'], [], 1]);
  assert.match(writeGcode(h, { name: 'x', setup: 'top', origin: 'o' }), /TAP BY HAND: 1\/4-20 AT X1 Y1/);
  // its hole can't be left out, a missing hole is told
  assert.match(plan(hole().res, { over: { 'drill 0.201': { skip: true } } }).errors.join(), /its hole is skipped/);
  const lost = part().thread({ ...T14, at: [2, 2, 0], depth: 0.5 });
  assert.match(plan(lost.res).errors.join(), /no open, round hole/);
  // found by its size, with others that can be made: those are
  for (const at of [[2, 2, 0], [1, 1, -9]]) { const by = part().thread({ ...T14, at, face: at[2] ? '-X' : '+Z', depth: 0.5, by_size: true }), p = plan(by.res); assert.deepEqual([p.errors.join(), p.warnings.filter((w) => /not made|a program of its own/.test(w)).length], ['', 1]); }
  const side = part().thread({ ...T14, at: [2, 0, -0.5], depth: 0.5, face: '-Y' });
  assert.deepEqual([plan(side.res).errors, plan(side.res).warnings], [[], ['1/4-20: made from the front, by a program of its own']]);        // another side's: said, not missed
});

test('a tap needs room under the thread; without it a thread mill is used', () => {
  const p = part().blind(1, 1, 0.201, 0.5).thread({ ...T14, at: [1, 1, 0], depth: 0.5, drill_depth: 0.5 });
  assert.equal(titles(plan(p.res))[1], 'THREAD MILL 1/4-20');
  assert.match(plan(p.res, {}, NO_MILL).errors.join(), /one pitch deeper/);
  p.res.threads[0].method = 'machine_tap';
  assert.match(plan(p.res).errors.join(), /one pitch deeper/);
});

test('a tap that the spindle can not turn is not run: the thread is milled, or left for tapping by hand', () => {
  const T12 = { thread: '1/2-13', name: '1/2-13', kind: 'un', major: 0.5, pitch: 1 / 13, drill: 0.4219 }, more = [{ tool: 31, diameter: 0.4219, comment: '27/64 drill' }, { tool: 32, diameter: 0.5, comment: '1/2-13 tap' }].map((t) => ({ ...t, profile: {} }));
  const hole = (method) => part().through(2, 2, 0.4219).thread({ ...T12, at: [2, 2, 0], ...(method ? { method } : {}) }).res, tools = [...NO_MILL, ...more], made = (o, list = tools, method = null) => plan(hole(method), { material: 'steel', ...o }, list);
  const last = (p) => p.cuts.filter((c) => /^T(AP|HREAD)/.test(c.title)).map((c) => [c.title, c.rpm])[0];
  const small = { hp: 1, full: 3000, low: 0 }, stout = { hp: 5, full: 3750, low: 420 };
  assert.deepEqual(last(made({ spindle: stout })), ['TAP 1/2-13', 190]);
  const weak = made({ spindle: small });
  assert.deepEqual([last(weak), weak.errors, weak.handTaps.length, weak.warnings.filter((w) => /too weak/.test(w)).length], [undefined, [], 1, 1]);
  assert.match(last(made({ spindle: small }, [...TOOLS, ...more]))[0], /^THREAD MILL 1\/2-13/);
  assert.equal(last(made({ spindle: small, material: 'plastic' }))[0], 'TAP 1/2-13');
  // what somebody asked for is made, and it is said
  const asked = made({ spindle: small }, tools, 'machine_tap');
  assert.equal(last(asked)[0], 'TAP 1/2-13');
  assert.match([...asked.cuts.find((c) => c.kind === 'tap').notes].join(), /too weak/);
  // in the low gear where the high one is too weak
  assert.deepEqual(last(made({ spindle: { hp: 2, full: 3000, low: 150 } })), ['TAP 1/2-13', 150]);
});

test('a tap keeps its pitch whatever speed is typed, and turns back before it comes out', () => {
  const p = part().pointed(1, 1, 0.201, 0.65).thread({ ...T14, at: [1, 1, 0], depth: 0.5, drill_depth: 0.65 });
  const c = plan(p.res, { over: { 'tap 1/4-20': { rpm: 333, feed: 99 } } }, NO_MILL).cuts[1];
  assert.deepEqual([c.rpm, +c.feed.toFixed(6)], [333, 16.65]);
  assert.ok(c.at[0].z <= -0.5 && c.at[0].z >= -0.6);
  const g = writeGcode(plan(p.res, {}, NO_MILL), { name: 'x', setup: 'top', origin: 'o' });
  assert.match(g, /M49\nG0 X1 Y1\nG0 Z0\.2\nG1 Z-0\.575 F30\nM4\nG1 Z0\.2 F30\nM3\nG0 Z0\.1\nM48/);
});

const FULL = () => part().through(1, 1, 0.257).pointed(2, 1, 0.201, 0.65).thread({ ...T14, at: [2, 1, 0], depth: 0.5, drill_depth: 0.65, method: 'machine_tap' })
  .wall(4, 2, 0.45, -0.3, 0).disc(4, 2, 0.45, -0.3, 0.25).wall(4, 2, 0.25, -1, -0.3).blind(1, 3, 0.75, 0.4)
  .through(5, 3, 0.257).thread({ thread: '5/16-18', major: 0.3125, pitch: 1 / 18, drill: 0.257, at: [5, 3, 0], method: 'thread_mill' });
const HOLES = [{ x: 1, y: 1, r: 0.1285, bottom: -1.2 }, { x: 2, y: 1, r: 0.125, bottom: -0.72 }, { x: 4, y: 2, r: 0.45, bottom: -0.3 }, { x: 4, y: 2, r: 0.25, bottom: -1.031 },
  { x: 1, y: 3, r: 0.375, bottom: -0.4 }, { x: 5, y: 3, r: 0.1285, bottom: -1.2 }, { x: 5, y: 3, r: 0.15625, bottom: -1.03, tool: 6 }];

for (const material of Object.keys(MATERIALS)) {
  test('the written G-code stays inside its holes and never rapids into metal: ' + material, () => {
    const p = plan(FULL().res, { material, spot: true });
    assert.deepEqual(p.errors, []);
    const g = writeGcode(p, { name: 'x', setup: 'top', origin: 'o', coolant: true });
    const at = check(g, HOLES);
    // it reaches every wall and floor
    for (const h of HOLES.filter((q) => q.r > 0.2 || q.tool)) {
      const inside = at.filter((m) => (h.tool ? m.tool === h.tool : m.g === 3) && Math.hypot(m.p[0] - h.x, m.p[1] - h.y) < h.r);
      const tr = (m) => TOOLS.find((t) => t.tool === m.tool).diameter / 2;
      const wall = Math.max(...inside.filter((m) => Math.abs(m.p[2] - h.bottom) < 0.2).map((m) => Math.hypot(m.p[0] - h.x, m.p[1] - h.y) + tr(m)).filter((r) => r <= h.r + 2e-4));
      assert.ok(Math.abs(wall - h.r) < 5e-4, `the ${h.r * 2} hole is cut to ${wall * 2}`);
    }
    assert.ok(at.filter((m) => m.g).every((m) => m.feed > 0 && m.feed <= 60));
    assert.ok([...g.matchAll(/S(\d+) M3/g)].every((m) => +m[1] >= 20 && +m[1] <= 3750));
  });
}

test('an end mill of the hole\'s own size goes straight down only over a drilled hole', () => {
  const cb = part().wall(1, 1, 0.1285, -1, -0.3).disc(1, 1, 0.25, -0.3, 0.1285).wall(1, 1, 0.25, -0.3, 0);
  assert.deepEqual(plan(cb.res).cuts.map((c) => [c.kind, c.tool.tool]), [['drill', 4], ['plunge', 1]]);
  const two = part().wall(1, 1, 0.1285, -1, -0.3).disc(1, 1, 0.25, -0.3, 0.1285).wall(1, 1, 0.25, -0.3, 0).blind(3, 1, 0.5, 0.3);
  assert.deepEqual(plan(two.res).cuts.map((c) => [c.kind, c.tool.tool]), [['drill', 4], ['bore', 2]]);
});

test('a counterbore left out is not passed through at rapid', () => {
  const p = plan(FULL().res, { over: { 'bore 0.900': { skip: true } } });
  assert.deepEqual(p.errors, []);
  check(writeGcode(p, { name: 'x', setup: 'top', origin: 'o' }), HOLES.filter((h) => h.r !== 0.45));
});

test('stock above the part, and a clamp: feeds start above the metal, travel is above the clamp', () => {
  const { res } = FULL();
  res.holding = [{ kind: 'clamp', at: [2.6, 2.4, 0], size: [0.7, 0.7, 0.5], setup: 'top' }];
  const high = { min: [-0.1, -0.1, -1], max: [6.1, 4.1, 0.2], estimated: false };
  const kept = plan(res, {}, TOOLS, high);
  assert.deepEqual(kept.errors, []);
  assert.match(kept.warnings.join(), /The top stays as it is, as the clamp at X2\.6 Y2\.4 stands on it/);
  const p = plan(res, { over: { face: { skip: true } } }, TOOLS, high);
  assert.ok(Math.abs(p.clear - 0.6) < 1e-9 && !p.stock.own);
  assert.ok(p.cuts.every((c) => c.at.every((q) => q.from >= 0.3 - 1e-9 || ['face', 'bore', 'plunge', 'outline', 'edge'].includes(c.kind))));
  const at = moves(writeGcode(p, { name: 'x', setup: 'top', origin: 'o' }));
  at.forEach((m, i) => { if (i && m.g === 0 && Math.hypot(m.p[0] - at[i - 1].p[0], m.p[1] - at[i - 1].p[1]) > 1e-3 && m.p[2] < 0.6 - 1e-6) assert.fail('travel under the clamp, line ' + (m.line + 1)); });
  assert.ok(stockFor({ min: [0, 0, -1], max: [6, 4, 0] }, { min: [0, 0, -1], max: [5, 4, 0] }).own);              // the part is not in it
});

test('a metric part: G21, the same holes', () => {
  const k = 25.4, p = part('mm', { min: [0, 0, -25.4], max: [152.4, 101.6, 0] });
  p.wall(25.4, 25.4, 0.375 * k, -25.4, 0).pointed(50.8, 25.4, 5, 16).thread({ thread: 'M6x1', kind: 'metric', major: 6, pitch: 1, drill: 5, at: [50.8, 25.4, 0], depth: 12, drill_depth: 16 });
  const tools = [TOOLS[0], tool(3, 5 / k, '5 mm drill'), tool(4, 6 / k, 'M6x1 tap')];
  const q = plan(p.res, {}, tools);
  assert.deepEqual(q.errors, []);
  const g = writeProgram(q, p.res, p.res.setups[0], cleanCam({ name: 'm' }));
  assert.match(g, /\nG21\n/);
  assert.match(g, /T4 M6/);
  assert.match(g, /\(BORE 19\.05: 1\)/);
  assert.match(g, /\(T3 5\.00 5 MM DRILL\)/);
  check(g, [{ x: 1, y: 1, r: 0.375, bottom: -1.04 }, { x: 2, y: 1, r: 3 / k, bottom: -0.7 }], tools);
});

test('the conversational program makes the same cuts with the control\'s events', () => {
  const p = plan(FULL().res, { out: 'dp' });
  const dp = writeDp(p, { name: 'my part', setup: 'top', origin: 'o', coolant: true });
  const lines = dp.trim().split('\n');
  assert.equal(lines[0], '(MYPART)');
  assert.equal(lines.at(-1), 'END');
  assert.ok(lines.slice(1, -1).every((l) => /^N\d+\([0-9TX]\)[^$()]*\$$/.test(l)), lines.find((l) => !/^N\d+\([0-9TX]\)[^$()]*\$$/.test(l)));
  assert.match(dp, /\(0\)X2\.Y1\.Z-0\.575W0\.2O0\.1G4F30\.000\$/);
  assert.match(dp, /\(4\)X4\.Y2\.R0\.45Z-0\.3W0\.1O0\.1C1D1/);
  assert.match(dp, /\(X\)G14X5\.Y3\.L0\.3125K0\.05556/);
  assert.ok(consoleOnly(p));
});

test('holes are visited in a short order', () => {
  const grid = [];
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) grid.push({ x: (x * 3) % 5, y: (y * 2) % 5 });
  const o = shortest(grid);
  assert.equal(o.length, 25);
  assert.ok(o.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - o[i].x, p.y - o[i].y), 0) < 28);
});

test('choices from a file are cleaned, and shown as text', () => {
  const c = cleanCam({ out: 'exe', material: 'cheese', maxRpm: 99999, name: '../x', over: { a: { tool: 'x', rpm: -1 }, b: { rpm: 500, skip: true } } }, 'my part.v2', 3750);
  assert.deepEqual([c.out, c.material, c.maxRpm, c.name, c.over], ['ngc', 'aluminum', 3750, 'my_part_v2_part', { b: { rpm: 500, skip: true } }]);
  const evil = [tool(3, 0.201, '<img src=x> drill')];
  const p = part().pointed(1, 1, 0.201, 0.6);
  assert.doesNotMatch(programHtml(plan(p.res, {}, evil), c, false, '', false), /<img/);
});

// ---- pockets: a real build123d part (tests/fixtures/part_pockets.py), 8 x 5 x 1
const POCKETS = () => JSON.parse(fs.readFileSync(new URL('../test-data/parts/part_pockets.json', import.meta.url), 'utf8'));
const MILLS = [...TOOLS, tool(10, 0.375, '3/8 end mill'), tool(11, 0.1875, '3/16 end mill')];

/** Cut a block with a program and hold it against the part's height from above. drilled: its holes are there already */
function cutBlock(res, gcode, tools, cell = 0.02, block = res.bounds, drilled = false) {
  const { min, max } = block, floor = res.bounds.min[2];
  const [nx, ny] = [Math.round((max[0] - min[0]) / cell), Math.round((max[1] - min[1]) / cell)];
  const stock = new Float32Array(nx * ny).fill(max[2]), part = new Float32Array(nx * ny).fill(-99);
  let v = 0, t = 0;
  for (const f of res.faces) {
    for (let k = t; k < t + f.t; k++) {
      const [a, b, c] = [0, 1, 2].map((j) => { const i = (v + res.tris[k * 3 + j]) * 3; return res.verts.slice(i, i + 3); });
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(d) < 1e-14) continue;
      for (let j = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - min[1]) / cell - 1)); j < ny && min[1] + (j + 0.5) * cell <= Math.max(a[1], b[1], c[1]) + 1e-9; j++) {
        for (let i = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - min[0]) / cell - 1)); i < nx && min[0] + (i + 0.5) * cell <= Math.max(a[0], b[0], c[0]) + 1e-9; i++) {
          const [x, y] = [min[0] + (i + 0.5) * cell, min[1] + (j + 0.5) * cell];
          const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d, w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d;
          if (u >= -1e-9 && w >= -1e-9 && u + w <= 1 + 1e-9) part[j * nx + i] = Math.max(part[j * nx + i], a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]));
        }
      }
    }
    v += f.v; t += f.t;
  }
  // a thread is cut out to its outside
  for (const h of res.threads) for (let c = 0; c < part.length; c++) if (Math.hypot(min[0] + (c % nx + 0.5) * cell - h.at[0], min[1] + (Math.floor(c / nx) + 0.5) * cell - h.at[1]) <= h.major / 2 + 1e-6) { part[c] = min[2]; stock[c] = min[2]; }
  if (drilled) {
    const out = outsideCells(part.map((v) => (v === -99 ? -Infinity : v)), nx, ny);
    for (let c = 0; c < part.length; c++) if (part[c] === -99 && !out[c]) stock[c] = min[2];
  }
  let deepest = 0, deepAt = '';
  for (const m of moves(gcode)) {
    const q = tools.find((s) => s.tool === m.tool);
    if (!q || m.p[2] >= max[2]) continue;
    const r = q.diameter / 2, [x, y, z] = m.p;
    const pointed = /drill|spot|counter/i.test(q.comment), half = Math.tan((q.profile.tip_angle || 118) / 2 * Math.PI / 180);
    for (let j = Math.max(0, Math.floor((y - r - min[1]) / cell)); j <= Math.min(ny - 1, Math.floor((y + r - min[1]) / cell)); j++) {
      for (let i = Math.max(0, Math.floor((x - r - min[0]) / cell)); i <= Math.min(nx - 1, Math.floor((x + r - min[0]) / cell)); i++) {
        const d = Math.hypot(min[0] + (i + 0.5) * cell - x, min[1] + (j + 0.5) * cell - y);
        if (d > r - (m.g ? 0 : 2e-3)) continue;               // a hair's width between two passes is no metal
        const c = j * nx + i, bottom = pointed ? z + d / half : z;
        if (stock[c] <= bottom) continue;
        if (m.g === 0) assert.ok(stock[c] - bottom < 1e-3, `line ${m.line + 1}: a rapid into ${(stock[c] - bottom).toFixed(4)} of metal at ${m.p.map((s) => s.toFixed(3))}`);
        if (!pointed && m.g && d < r - 2e-3 && (stock[c] - bottom) / q.diameter > deepest) { deepest = (stock[c] - bottom) / q.diameter; deepAt = `T${m.tool} at ${m.p.map((s) => s.toFixed(3))}, line ${m.line + 1}`; }
        stock[c] = bottom;
      }
    }
  }
  let gouge = 0, left = 0, where = null;
  for (let c = 0; c < stock.length; c++) {
    if (block !== res.bounds && part[c] === -99) continue;                // round the part: see around()
    const want = part[c] === -99 ? min[2] : part[c];
    if (want - Math.max(stock[c], min[2]) > gouge) { gouge = want - Math.max(stock[c], min[2]); where = [min[0] + (c % nx + 0.5) * cell, min[1] + (Math.floor(c / nx) + 0.5) * cell]; }
    if (stock[c] - want > 0.002) left += cell * cell;
  }
  // what is left beside the part, and whether it still holds the part: metal over the underside from cell to cell
  let beside = 0;
  const seen = new Uint8Array(nx * ny), go = [];
  for (let c = 0; c < stock.length; c++) {
    if (part[c] !== -99) { if (!seen[c]) { seen[c] = 1; go.push(c); } } else if (stock[c] > floor + 1e-3) beside += cell * cell;
  }
  let held = false;
  for (let c; (c = go.pop()) !== undefined;) {
    const i = c % nx, j = (c - i) / nx;
    if (!i || !j || i === nx - 1 || j === ny - 1) held = true;
    for (const [q, ok] of [[c - 1, i > 0], [c + 1, i < nx - 1], [c - nx, j > 0], [c + nx, j < ny - 1]]) if (ok && !seen[q] && stock[q] > floor + 1e-3) { seen[q] = 1; go.push(q); }
  }
  return { gouge, where, left, deepest, deepAt, beside, held };
}

test('curves at a distance: a corner stays a corner, a boss gets round corners, a slot of the cutter\'s width a line', () => {
  const box = (x0, y0, x1, y1) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]].map(([a, b, c, d]) => ({ x0: a, y0: b, x1: c, y1: d }));
  const inBox = (x, y, [a, b, c, d]) => x > a && x < c && y > b && y < d;
  const walls = [...box(0, 0, 4, 3), ...box(1.5, 1, 2.5, 2)];
  const { loops, broken } = offsetLoops(walls, 0.25, (x, y) => !inBox(x, y, [0, 0, 4, 3]) || inBox(x, y, [1.5, 1, 2.5, 2]));
  assert.equal(broken, false);
  assert.deepEqual(loops.map((l) => [l.filter((e) => e.r === undefined).length, l.filter((e) => e.r !== undefined).length]).sort(), [[4, 0], [4, 4]]);
  // closed, piece to piece
  for (const l of loops) l.forEach((e, i) => { const [a, b] = [onPiece(e, 1), onPiece(l[(i + 1) % l.length], 0)]; assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4); });
  assert.equal(offsetLoops(box(0, 0, 2, 0.4), 0.21, (x, y) => !inBox(x, y, [0, 0, 2, 0.4])).loops.length, 0);
});

test('pockets: nested, with an island, slots, an open side, a window; holes are not pockets', () => {
  const r = POCKETS();
  const ps = findPockets(r, r.setups[0]);
  const at = (x, y, z) => ps.find((p) => x > p.box.x0 && x < p.box.x1 && y > p.box.y0 && y < p.box.y1 && Math.abs(p.z - z) < 1e-6);
  const size = (p) => [p.box.x1 - p.box.x0, p.box.y1 - p.box.y0].map((v) => +v.toFixed(3));
  assert.deepEqual(size(at(1.5, 1.5, -0.4)), [2, 2]);
  assert.equal(at(1.5, 1.5, -0.7).parent, at(1.5, 1.5, -0.4));
  assert.deepEqual([at(4.5, 0.8, -0.5).corner, at(4.5, 0.8, -0.5).rect].map((v) => v && +v.toFixed(4)), [0.3, null]);      // not a plain one: the island
  assert.deepEqual(Object.values(at(2, 4, -0.3).rect).map((v) => +v.toFixed(4)), [0.75, 3.8, 2.5, 0.4, 0.2]);
  assert.equal(at(4.5, 4, -0.3).rect, null);                                                                                 // at 30 degrees
  assert.deepEqual([at(7.6, 4.2, -0.35).open, at(7.6, 4.2, -0.35).corner], [{ x0: false, x1: true, y0: false, y1: false }, 0]);
  assert.deepEqual([at(6.9, 1.5, -1).through, at(6.9, 1.5, -1).corner], [true, 0]);
  const p = plan(r, {}, MILLS);
  assert.deepEqual(p.errors, []);
  assert.equal(p.cuts.filter((c) => c.kind === 'pocket').length, 7);
  assert.deepEqual(p.cuts.filter((c) => c.use !== 'mill' || c.kind === 'bore').map((c) => c.kind), ['drill', 'bore', 'tap']);
});

for (const material of Object.keys(MATERIALS)) for (const fast of [true, false]) {
  test('a cut block is the part: ' + material + (fast ? '' : ', without light, quick cuts'), () => {
    const r = POCKETS();
    const p = plan(r, { material, spot: true, fast }, MILLS);
    assert.deepEqual(p.errors, []);
    const s = cutBlock(r, writeProgram(p, r, r.setups[0], cleanCam({ name: 'x', material })), MILLS);
    assert.ok(s.gouge < 0.002, `cut ${s.gouge} too deep at ${s.where}`);
    assert.ok(s.left < 0.03, `${s.left} square inches left on`);                      // the sharp corners' share
    assert.ok(s.deepest < (fast ? 2.4 : 1.8), `a cut ${s.deepest} diameters deep: ${s.deepAt}`);
  });
}

test('a pocket left out: what is inside it is cut from the top, at feed', () => {
  const r = POCKETS();
  const all = plan(r, {}, MILLS).cuts.filter((c) => c.kind === 'pocket');
  const outer = all.find((c) => c.title === 'POCKET 2.000 × 2.000');
  const p = plan(r, { over: { [outer.key]: { skip: true } } }, MILLS);
  assert.deepEqual(p.errors, []);
  assert.ok(!p.cuts.some((c) => c.title === 'WALLS OF POCKET 2.000 × 2.000'));
  assert.ok(cutBlock(r, writeProgram(p, r, r.setups[0], cleanCam({ name: 'x' })), MILLS).gouge < 0.002);
});

test('a spot drill stays out of a slot that its hole fits in and it does not', () => {
  const r = JSON.parse(fs.readFileSync(new URL('../test-data/parts/part_fins.json', import.meta.url), 'utf8'));          // 1/4 slots, #7 holes in the middle one
  const tools = [...MILLS.filter((t) => t.use !== 'spot' && t.tool !== 7), tool(12, 0.201, '[DRILL 118] #7 drill'), tool(16, 0.2, '0.2 end mill')];
  for (const [d, spots] of [[0.5, 0], [0.1875, 2]]) {
    const table = [...tools, tool(7, d, '[CHAMFER 90] spot drill')], p = plan(r, { spot: true }, table), spot = p.cuts.find((c) => c.kind === 'spot');
    assert.deepEqual(p.errors, []);
    assert.equal(spot ? spot.at.length : 0, spots, `${d}`);
    if (!spots) assert.match(p.cuts.find((c) => c.kind === 'drill').notes.join(), /no spot first: T7 is too wide/);
    const s = cutBlock(r, writeProgram(p, r, r.setups[0], cleanCam({ name: 'x' })), table);
    assert.ok(s.gouge < 0.002, `${d}: cut ${s.gouge} too deep at ${s.where}`);
  }
});

test('a big cutter clears, a small one takes the corners it left', () => {
  const r = POCKETS();
  const base = plan(r, {}, MILLS).cuts.filter((c) => c.kind === 'walls');
  const over = Object.fromEntries(base.map((c) => [c.key, { tool: 11 }]));
  const p = plan(r, { over }, MILLS);
  assert.deepEqual(p.errors, []);
  const s = cutBlock(r, writeProgram(p, r, r.setups[0], cleanCam({ name: 'x' })), MILLS);
  assert.ok(s.gouge < 0.002 && s.left < 0.012, JSON.stringify(s));
});

test('a clamp and a vise jaw are kept clear of', () => {
  const r = POCKETS();
  r.holding = [{ kind: 'clamp', at: [1.5, 0.4, 0], size: [0.6, 0.6, 0.5], setup: 'top' }, { kind: 'vise', jaws: 'X', grip: 0.7, setup: 'top' }];
  const p = plan(r, {}, MILLS);
  assert.match(p.errors.join(), /runs out over a vise jaw/);
  r.holding.pop();
  const q = plan({ ...r }, {}, MILLS);
  assert.deepEqual(q.errors, []);
  for (const m of moves(writeProgram(q, r, r.setups[0], cleanCam({ name: 'x' })))) {
    const R = MILLS.find((t) => t.tool === m.tool)?.diameter / 2 || 0;
    if (m.p[2] < 0.5) assert.ok(Math.hypot(Math.max(1.2 - m.p[0], 0, m.p[0] - 1.8), Math.max(0.1 - m.p[1], 0, m.p[1] - 0.7)) > R, 'into the clamp at ' + m.p);
  }
});

test('conversational pockets: the control\'s own frame event for plain ones, moves for the others', () => {
  const r = POCKETS();
  const p = plan(r, { out: 'dp' }, MILLS);
  const dp = writeDp(p, { name: 'p', setup: 'top', origin: 'o', coolant: true });
  assert.match(dp, /\(0\)X0\.51Y0\.51\$\nN\d+\(3\)X1\.98Y1\.98R0\.24Z-0\.4W0\.1O0\.1C1D1K0\.\d+J0\.\d+F[\d.]+P[\d.]+G7\$/);
  assert.match(dp, /\(0\)X0\.5Y0\.5\$\nN\d+\(3\)X2\.Y2\.R0\.25Z-0\.4W0\.1O0\.1C1D1K[\d.]+F[\d.]+P[\d.]+G0\$/);
  assert.match(dp, /\(2\)X[-\d.]+Y[-\d.]+I[-\d.]+J[-\d.]+D1F/);
  assert.ok(dp.split('\n').slice(1, -2).every((l) => /^N\d+\([0-9TX]\)[^$()]*\$$/.test(l)));
});

// ---- outlines: tests/fixtures/part_outline.py (rounded corners, a notch, a lobe) and part_flange.py (round, two setups)
const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const block = (x0, y0, x1, y1, z0, z1 = 0) => ({ min: [x0, y0, z0], max: [x1, y1, z1], estimated: false });
const planOf = (r, wp, cam = {}, setup = r.setups[0], tools = MILLS) => planPart(r, setup, placePart({ ...r, edges: new Float64Array() }, setup, 'inch').bounds, tools, cleanCam({ spot: false, ...cam }), wp);
const cutOf = (p, kind) => p.cuts.find((c) => c.kind === kind);
const run = (r, p, wp, setup = r.setups[0], tools = MILLS) => cutBlock(r, writeProgram(p, r, setup, cleanCam({ name: 'x' })), tools, 0.02, wp || r.bounds);

test('stock of the part\'s own size: only corners, notch and lobe are cut, not the straight edges', () => {
  const r = FIXTURE('part_outline'), p = planOf(r, null);
  assert.deepEqual(p.errors, []);
  const s = run(r, p, null);
  assert.ok(s.gouge < 0.002 && s.left < 0.01, JSON.stringify(s));
  // nothing runs along the front edge between its corners
  for (const m of moves(writeProgram(p, r, r.setups[0], cleanCam({ name: 'x' })))) if (m.p[2] < 0 && m.p[1] < 0) assert.ok(m.p[0] < 0.6 || m.p[0] > 4.2, 'on the front edge at X' + m.p[0].toFixed(3));
  const plain = part().through(1, 1, 0.5).res;
  assert.equal(cutOf(plan(plain), 'outline'), undefined);                                                  // a plain block of its own size has none
});

for (const [material, most] of [['aluminum', 1.1], ['steel', 0.6]]) {
  test('stock a little bigger: all of it goes, from outside in: ' + material, () => {
    const r = FIXTURE('part_outline'), wp = block(-0.155, -0.155, 5.865, 3.165, -0.75), p = planOf(r, wp, { material, fast: false });
    for (const q of [planOf(r, wp, { material })]) { const s = run(r, q, wp); assert.ok(s.gouge < 0.002 && s.left < 0.02 && s.beside < 0.03, JSON.stringify(s)); }
    assert.deepEqual(p.errors, []);
    const s = run(r, p, wp);
    assert.ok(s.gouge < 0.002 && s.left < 0.02, JSON.stringify(s));
    assert.ok(s.beside < 0.03, `${s.beside} square inches stay beside the part`);
    const { path } = cutOf(p, 'outline').at[0];
    assert.ok(!path.some((m) => m.f === 'ramp' || m.f === 'slot'), 'it comes in from the air');
    const zs = [...new Set(path.filter((m) => m.g === 0 && m.z < 0).map((m) => m.z))].sort((a, b) => b - a);
    assert.ok(-zs[0] <= most * 0.5 + 1e-6, 'its first layer is ' + zs[0]);
  });
}

test('out of a big block: a slot round it, and tabs that hold it', () => {
  const r = FIXTURE('part_outline'), wp = block(-1.005, -1.205, 7.005, 4.005, -0.75);
  const p = planOf(r, wp);
  assert.deepEqual([p.errors, p.tabbed], [[], true]);
  assert.match(cutOf(p, 'outline').notes.join(), /5 tabs 0\.250 wide/);
  const s = run(r, p, wp);
  assert.ok(s.gouge < 0.002 && s.left < 0.02 && s.held && s.beside > 5, JSON.stringify(s));
  const loose = planOf(r, wp, { tabs: false });
  assert.match(cutOf(loose, 'outline').notes.join(), /nothing holds the part/);
  assert.equal(run(r, loose, wp).held, false);
  // a small cutter for the corners keeps the same tabs
  const small = planOf(r, wp, { over: { edge: { tool: 11 } } });
  const t = run(r, small, wp);
  assert.ok(t.gouge < 0.002 && t.held && t.left < s.left + 1e-6, JSON.stringify(t));
});

test('in a vise: down to just over the jaws, the rest from the other side', () => {
  const r = FIXTURE('part_flange'), wp = block(-2.105, -2.105, 2.105, 2.105, -0.75);
  const a = planOf(r, wp), b = planOf(r, stockIn(r, r.setups[0], r.setups[1], wp), {}, r.setups[1]);
  assert.deepEqual([a.errors, b.errors], [[], []]);
  assert.ok(Math.abs(cutOf(a, 'outline').at[0].z - -0.52) < 1e-6);
  assert.match(cutOf(a, 'outline').notes.join(), /the bottom 0\.230 stays, for the vise: the other side cuts it/);
  assert.ok(Math.abs(cutOf(b, 'outline').at[0].z - -0.25) < 1e-6);                          // and a little more
  assert.ok(run(r, a, wp).gouge < 0.002);
  r.setups.pop();
  assert.match(cutOf(planOf(r, wp), 'outline').notes.join(), /in a second setup\(\)/);
  // gripped by all of its height
  const high = FIXTURE('part_flange');
  high.holding = [{ kind: 'vise', jaws: 'Y', grip: 0.75, setup: 'top' }];
  assert.match(planOf(high, wp).warnings.join(), /can't be cut/);
});

test('a block turned over keeps its place round the part', () => {
  const r = FIXTURE('part_flange'), wp = block(-2.1, -2.3, 2.2, 2.4, -0.8, 0.1);
  const b = stockIn(r, r.setups[0], r.setups[1], wp);
  assert.deepEqual([b.min, b.max].map((q) => q.map((v) => +v.toFixed(4) + 0)), [[-2.1, -2.4, -0.85], [2.2, 2.3, 0.05]]);
  const back = stockIn(r, r.setups[1], r.setups[0], b);
  assert.deepEqual([back.min, back.max].map((q) => q.map((v) => +v.toFixed(4) + 0)), [wp.min, wp.max]);
});

test('a clamp in the way of the outline: that is left out and said, one on the part is in nobody\'s way', () => {
  const r = FIXTURE('part_outline'), wp = block(-1.005, -1.205, 7.005, 4.005, -0.75);
  r.holding = [{ kind: 'clamp', at: [3.5, -0.3, 0], size: [0.8, 1, 0.5], setup: 'top' }];
  const p = planOf(r, wp);
  assert.deepEqual([p.errors, cutOf(p, 'outline').skip], [[], true]);
  assert.match(p.warnings.join(), /The way round the part is not cut: the clamp at X3\.5 Y-0\.3 stands in it/);
  const q = FIXTURE('part_outline');
  q.holding = [{ kind: 'clamp', at: [3.4, 1.5, 0], size: [0.6, 0.6, 0.5], setup: 'top' }];
  assert.deepEqual(planOf(q, wp).errors, []);
});

test('a side setup has no outline', () => {
  const r = FIXTURE('part_outline');
  r.setups.push({ name: 'front', face: '-Y', origin: 'corner' });
  assert.equal(cutOf(planOf(r, null, {}, r.setups[1]), 'outline'), undefined);
});

test('a rectangle in the conversational is the control\'s frame with the cutter outside', () => {
  const r = POCKETS(), wp = block(-0.2, -0.2, 8.2, 5.2, -1);
  r.holding = [{ kind: 'vise', jaws: 'X', grip: 0.2, setup: 'top' }];
  const dp = writeDp(planOf(r, wp, { out: 'dp' }), { name: 'p', setup: 'top', origin: 'o' });
  assert.match(dp, /\(0\)X-0\.01Y-0\.01\$\nN\d+\(3\)X8\.02Y5\.02R0\.01Z-0\.77W0\.1O0\.1C1D0K[\d.]+F[\d.]+P[\d.]+G0\$/);
  assert.match(dp, /\(0\)X0\.Y0\.\$\nN\d+\(3\)X8\.Y5\.R0\.Z-0\.77/);
});

// ---- facing
test('facing: all of the top is cut, a rim that stays is not, and it is climb milling', () => {
  for (const D of [0.25, 0.5, 2]) {
    for (const [w, h] of [[0.3, 2], [2, 0.3], [0.4, 0.4], [1, 1], [3, 1.1], [5, 4], [1.33, 6]]) {
      for (let m = 0; m < 16; m++) {
        const open = { x0: !(m & 1), y0: !(m & 2), x1: !(m & 4), y1: !(m & 8) }, R = D / 2;
        const size = (a, b, s) => s >= (a && b ? 0 : a || b ? 1 : 1.3) * D;
        if (!size(open.x0, open.x1, w) || !size(open.y0, open.y1, h)) continue;
        const what = `T${D} on ${w} x ${h}, ${JSON.stringify(open)}`, at = [];
        const path = facePath({ x0: 0, y0: 0, x1: w, y1: h, open }, { tool: D, from: 0.1, z: 0, layer: 0.05, ramp: 0.05, clear: 0.3 });
        let last = null, turn = 0;
        follow(path, (p) => {
          const rim = (!open.x0 && p.x < R - 1e-6) || (!open.x1 && p.x > w - R + 1e-6) || (!open.y0 && p.y < R - 1e-6) || (!open.y1 && p.y > h - R + 1e-6);
          assert.ok(p.z >= 0.1 || !rim, what + ': into the rim');
          if (p.g === 0 && p.z < 0.1) assert.ok(p.x < -R || p.x > w + R || p.y < -R || p.y > h + R || at.some((q) => q.z <= p.z + 1e-6 && Math.hypot(q.x - p.x, q.y - p.y) < 0.03), what + ': a rapid into the metal');
          if (p.f === 'ramp') assert.ok(Math.abs(last.z - p.z) <= 0.051 * Math.hypot(last.x - p.x, last.y - p.y) + 1e-6, what + ': down too steeply');
          if (p.g && p.z < 0.1 && Math.hypot(last.x - p.x, last.y - p.y) < 1e-9) assert.ok(false, what + ': straight down into the metal');
          if (last && p.g) turn += (last.x - w / 2) * (p.y - h / 2) - (last.y - h / 2) * (p.x - w / 2);
          last = p;
          if (p.g) at.push(p);
        });
        assert.ok(turn < 1e-6, what + ': it goes clockwise, the metal on its right');
        const floor = at.filter((p) => p.z < 1e-6), e = 0.25 * R;
        for (let i = 0; i < 30; i++) {
          for (let j = 0; j < 30; j++) {
            const [x, y] = [(i + 0.5) * w / 30, (j + 0.5) * h / 30];
            const corner = ((!open.x0 && x < R) || (!open.x1 && x > w - R)) && ((!open.y0 && y < R) || (!open.y1 && y > h - R));
            if (corner || (!open.x0 && x < e) || (!open.x1 && x > w - e) || (!open.y0 && y < e) || (!open.y1 && y > h - e)) continue;
            assert.ok(floor.some((p) => Math.hypot(p.x - x, p.y - y) < R + 0.002), `${what}: ${x.toFixed(2)}, ${y.toFixed(2)} stays`);
          }
        }
      }
    }
  }
});

test('facing: open all round it goes no way twice, and never cuts wider than three quarters of the cutter', () => {
  const open = { x0: true, y0: true, x1: true, y1: true }, long = (path) => { let last = null, n = 0; follow(path, (p) => { if (last && p.g) n += Math.hypot(p.x - last.x, p.y - last.y); last = p; }); return n; };
  for (const [D, flat] of [[0.5], [0.75, 0.65], [2], [3], [3, 2.6]]) for (let w = 0.31; w < 9; w *= 1.31) for (const h of [0.7, 2.1, 4.25, 6.3]) {
    const q = { x0: 0, y0: 0, x1: w, y1: h, open }, what = `${D} (${flat}) on ${w.toFixed(3)} x ${h}`, path = facePath(q, { tool: D, flat, from: 0.05, z: 0, layer: 0.1, ramp: 0.05, clear: 0.3 }), at = [], R = (flat || D) / 2, N = 60, cell = Math.max(w, h) / N, metal = new Set();
    let last = null;
    follow(path, (p) => { if (last && p.g) { const n = Math.ceil(Math.hypot(p.x - last.x, p.y - last.y) / (D / 40)); for (let i = 1; i <= n; i++) at.push([last.x + (p.x - last.x) * i / n, last.y + (p.y - last.y) * i / n]); } last = p; });
    for (let i = 0; i <= Math.floor(w / cell); i++) for (let j = 0; j <= Math.floor(h / cell); j++) metal.add(i * 1000 + j);
    for (const [x, y] of at) for (let i = Math.max(0, Math.ceil((x - R) / cell)); i <= (x + R) / cell; i++) for (let j = Math.max(0, Math.ceil((y - R) / cell)); j <= (y + R) / cell; j++) if (Math.hypot(i * cell - x, j * cell - y) < R) metal.delete(i * 1000 + j);
    assert.equal(metal.size, 0, `${what}: some stays`);
    const all = overAll(q, { tool: D, flat });
    if (all) assert.ok(all.wide <= 0.751 * D && all.step <= 1.3 * R + 1e-9, `${what}: cuts ${all.wide} wide`);
  }
  for (const [x1, y1] of [[8, 1.6], [1.6, 8]]) assert.ok(long(facePath({ x0: 0, y0: 0, x1, y1, open }, { tool: 2, from: 0.05, z: 0, layer: 0.1, ramp: 0.05, clear: 0.3 })) < 17, `${x1} x ${y1}`);
  // a 3 in cutter on 5-1/4 x 4-1/4: along one side and back along the other, not round and round for a strip of 0.05 in the middle
  assert.ok(long(facePath({ x0: 0, y0: 0, x1: 5.25, y1: 4.25, open }, { tool: 3, from: 0.05, z: 0, layer: 0.1, ramp: 0.05, clear: 0.3 })) < 14);
});

test('a big block is faced only as far as the other cuts reach, a small one all over', () => {
  const box = { x0: 0, y0: 0, x1: 4, y1: 3 };
  const q = faceRegion(box, { x0: -2, y0: -0.1, x1: 4.75, y1: 5 }, 0.7, 0.5);
  assert.deepEqual(q, { x0: -0.7, y0: -0.1, x1: 4.75, y1: 3.7, open: { x0: false, y0: true, x1: true, y1: false } });     // a rim of 0.05 would not stand
  assert.deepEqual(faceRegion(box, { x0: -2, y0: -2, x1: 6, y1: 5 }, null, 0.5).open, { x0: true, y0: true, x1: true, y1: true });
  const r = FIXTURE('part_outline'), wp = block(-1, -1.2, 7, 4, -0.75, 0.15);
  r.holding = [{ kind: 'clamp', at: [-0.95, 1.5, 0.15], size: [0.1, 0.6, 0.4], setup: 'top' }];           // on the rim: in nobody's way
  const p = planOf(r, wp), f = cutOf(p, 'face');
  assert.deepEqual(p.errors, []);
  assert.equal(f.title, 'FACE 7.160 × 4.460, 0.150 OFF');
  assert.match(f.notes.join(), /the stock's top is at Z0\.150 in this program/);
  const s = run(r, p, wp);
  assert.ok(s.gouge < 0.002 && s.left < 0.02 && s.held, JSON.stringify(s));
  // a face mill can't be let down into the metal: it takes all of the block, so with a clamp there an end mill does it
  const big = [...MILLS, tool(12, 2, '2 in face mill')], g = planOf(r, wp, {}, r.setups[0], big);
  assert.deepEqual([g.errors, cutOf(g, 'face').tool.use, cutOf(g, 'face').path === undefined], [[], 'mill', true]);
  assert.ok(!g.cuts.some((c) => c.kind !== 'face' && c.choices.some((t) => t.tool === 12)), 'a face mill is for facing only');
  r.holding = [];
  const all = planOf(r, wp, {}, r.setups[0], big);
  assert.equal(cutOf(all, 'face').title, 'FACE 8.000 × 5.200, 0.150 OFF');
  const t = run(r, all, wp, r.setups[0], big);
  assert.ok(t.gouge < 0.002 && t.left < 0.02, JSON.stringify(t));
});

test('a wide top goes to the face mill that is done soonest, not to the biggest: that one turns slowly, where the spindle has little strength', () => {
  const faces = [[21, 1.5, 3], [22, 2, 4], [23, 3, 6]].map(([n, d, z]) => tool(n, d, `${d} in face mill, ${z} inserts`)), plan = (x, y, off, tools, over = {}) => {
    const q = part('inch', { min: [0, 0, -0.75], max: [x, y, 0] }), r = q.res;
    r.top();
    return cutOf(planOf(r, block(-0.1, -0.1, x + 0.1, y + 0.1, -0.75, off), { maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 0 }, material: 'aluminum', over }, r.setups[0], [...MILLS, ...tools]), 'face');
  };
  const minutes = (c) => minutesOf(c.at[0].path, c.feed, SHARES, { rapid: 60, accel: 10, change: 2 }), soonest = plan(4.3, 4.3, 0.3, faces), biggest = plan(4.3, 4.3, 0.3, [faces[2]]);
  assert.equal(biggest.tool.diameter, 3);
  assert.ok(soonest.tool.diameter < 3 && minutes(soonest) < 0.8 * minutes(biggest), `${soonest.tool.diameter}: ${minutes(soonest)} and ${minutes(biggest)} minutes`);
  // what one of them takes in one pass it still does, and a tool that somebody has chosen stays
  assert.equal(plan(4.3, 2, 0.3, faces).tool.diameter, 3);
  assert.equal(plan(4.3, 4.3, 0.3, faces, { face: { tool: 23 } }).tool.diameter, 3);
});

test('facing left out: the other cuts start from the stock\'s top', () => {
  const r = FIXTURE('part_outline'), wp = block(-0.16, -0.16, 5.86, 3.16, -0.76, 0.12), p = planOf(r, wp, { over: { face: { skip: true } } });
  assert.deepEqual(p.errors, []);
  assert.match(p.warnings.join(), /stands 0\.120 over the part and FACE is skipped/);
  assert.ok(cutOf(p, 'face').skip);
  assert.equal(cutOf(p, 'outline').at[0].from, 0.12);
  run(r, p, wp);                                                 // and none goes into the metal at rapid
});

// ---- chamfers: tests/fixtures/part_chamfer.py, 5 x 3.5 x 0.9
const CHAMFERED = (one = false) => { const r = FIXTURE('part_chamfer'); if (one) { r.holding = []; r.setups.pop(); } return r; };

test('chamfers are found by what they are: edges, corners, bores, from the side that sees them', () => {
  const r = CHAMFERED(), [top, bottom] = r.setups;
  const a = chamfersOfSetup(r, r.setups, top), b = chamfersOfSetup(r, r.setups, bottom);
  assert.deepEqual([a.other, b.other], [[], []]);
  assert.ok(a.bands.every((q) => Math.abs(q.wide - 0.04) < 1e-6 && Math.abs(q.angle - 45) < 1e-3 && q.hi < 1e-9));
  assert.ok(b.bands.every((q) => Math.abs(q.wide - 0.03) < 1e-6 && Math.abs(q.angle - 45) < 1e-3));
  assert.ok(!a.bands.some((q) => b.bands.some((s) => s.index === q.index)));
  // a pocket's chamfer does not make the pocket bigger
  const p = planOf(r, null);
  assert.ok(titles(p).includes('POCKET 1.600 × 1.200'));
  assert.ok(p.cuts.find((c) => c.kind === 'pocket' && c.title.includes('1.600')).rect);
  assert.equal(cutOf(p, 'outline').title, 'OUTLINE 5.000 × 3.500');
});

for (const [what, wp, cam] of [['its own size', null, {}], ['a little bigger', block(-0.12, -0.12, 5.12, 3.62, -1, 0.1), {}], ['a big block', block(-1, -1, 6, 4.5, -0.9, 0.1), {}], ['a big block of steel', block(-1, -1, 6, 4.5, -0.9, 0.1), { material: 'steel' }]]) {
  test('faced and chamfered out of stock of ' + what, () => {
    const r = CHAMFERED(what.includes('big block')), p = planOf(r, wp, cam);
    assert.deepEqual(p.errors, []);
    assert.equal(cutOf(p, 'chamfer').at.length, 4);                    // pocket, sharp pocket, bore and step: each in one go
    const order = p.cuts.map((c) => c.kind);
    assert.equal(order.includes('face'), !!wp);
    assert.ok(!wp || order[0] === 'face');
    assert.ok(order.indexOf('chamfer') < order.indexOf('outline') && order.indexOf('bevel') > order.indexOf('edge'));        // inside while it is still held well
    assert.match(cutOf(p, 'sink').title, /COUNTERSINK 0\.346/);                                       // the small hole; the bore is gone round
    const s = run(r, p, wp);
    assert.ok(s.gouge < 0.002 && s.left < (wp ? 0.04 : 0.16), JSON.stringify(s));                 // what the vise holds of the corners
    if (what.includes('big')) assert.ok(s.held);
  });
}

test('from the other side: its own top is faced, the rest of the outside and its chamfers are cut', () => {
  const r = CHAMFERED(), [top, bottom] = r.setups, wp = block(-0.12, -0.12, 5.12, 3.62, -1, 0.1);
  // the jaws hold the block, which goes 0.1 below the part
  assert.ok(Math.abs(cutOf(planOf(r, wp), 'outline').at[0].z - -0.67) < 1e-6);
  const turned = stockIn(r, top, bottom, wp), p = planOf(r, turned, {}, bottom);
  assert.deepEqual([p.errors, titles(p)], [[], ['FACE 5.240 × 3.740, 0.100 OFF', 'COUNTERSINK 0.326 × 90°', 'CHAMFER 0.030 × 45°', 'OUTLINE 5.000 × 3.500', 'FINISH THE OUTLINE 5.000 × 3.500', 'CHAMFER 0.030 × 45°']]);
  assert.ok(Math.abs(cutOf(p, 'outline').at[0].z - -0.25) < 1e-6);
  const f = placePart({ ...r, edges: new Float64Array() }, bottom, 'inch'), verts = [];
  for (let i = 0; i < f.mesh.length; i += 7) verts.push(f.mesh[i], f.mesh[i + 1], f.mesh[i + 2]);
  const s = cutBlock({ ...r, verts, bounds: f.bounds }, writeProgram(p, r, bottom, cleanCam({ name: 'x' })), MILLS, 0.02, turned, true);
  assert.ok(s.gouge < 0.002 && s.left < 0.01, JSON.stringify(s));
});

test('a chamfer that can\'t be cut says why', () => {
  const wp = block(-0.12, -0.12, 5.12, 3.62, -0.9, 0.1), errors = (r, cam, tools = MILLS) => planOf(r, wp, cam, r.setups[0], tools).errors.join('\n');
  assert.match(errors(CHAMFERED(true), {}, MILLS.filter((t) => t.tool !== 7)), /CHAMFER 0\.040 × 45°: No 90° chamfer tool or spot drill/);
  assert.match(errors(CHAMFERED(true), { over: { outline: { skip: true } } }), /still round it: cut the OUTLINE/);
  assert.match(errors(CHAMFERED(true), { over: { face: { skip: true } } }), /still stands over it: FACE the top/);
  assert.match(errors(CHAMFERED(true), { over: { 'bore 0.900': { skip: true } } }), /What is beside it is not cut/);
  const high = CHAMFERED(true);
  high.holding = [{ kind: 'vise', jaws: 'Y', grip: 0.8, setup: 'top' }];
  assert.match(planOf(high, null).errors.join('\n'), /too near the vise jaws|runs out over a vise jaw/);
  const held = CHAMFERED(true);
  held.holding = [{ kind: 'clamp', at: [2.5, 0, 0], size: [0.6, 0.3, 0.5], setup: 'top' }];
  // beside a clamp the edge stays, the rest of it is cut
  const beside = planOf(held, null), whole = planOf(CHAMFERED(true), null), long = (q) => cutOf(q, 'bevel').at.reduce((n, a) => n + a.path.length, 0);
  assert.deepEqual(beside.errors, []);
  assert.ok(!cutOf(beside, 'bevel').skip && long(beside) > 4 && long(whole) > 4 && beside.cuts.some((c) => c.notes.some((t) => /of its length is out of this cutter's reach/.test(t))), JSON.stringify([long(beside), long(whole)]));
});

test('a wide chamfer is cut in passes, and with a flat tipped cutter as with a pointed one', () => {
  const r = CHAMFERED(true), wide = FIXTURE('part_chamfer');
  assert.equal(cutOf(planOf(r, null), 'bevel').at[0].passes, 1);
  assert.equal(cutOf(planOf(r, null, { material: 'stainless' }), 'bevel').at[0].passes, 1);
  const mill = tool(13, 0.5, '[CHAMFER 90 T0.2] chamfer mill'), tools = [...MILLS.filter((t) => t.tool !== 7), mill];
  const p = planOf(r, null, { over: { 'sink 0.346 90': { skip: true } } }, r.setups[0], tools), c = cutOf(p, 'bevel');
  assert.deepEqual([p.errors, c.tool.tool], [[], 13]);
  // the flat tip runs wider of the edge by its own radius
  const far = (q, tip) => { const m = q.at[0].path.filter((s) => s.x !== undefined && s.y < 0).map((s) => -s.y); return Math.min(...m.filter((v) => v > 1e-6)) - tip; };
  assert.ok(Math.abs(far(c, 0.1) - far(cutOf(planOf(wide, null), 'bevel'), 0)) < 1e-6);
});

test('the conversational program has the same facing and chamfers, as moves', () => {
  const r = CHAMFERED(true), wp = block(-0.12, -0.12, 5.12, 3.62, -0.9, 0.1), p = planOf(r, wp, { out: 'dp' });
  const dp = writeDp(p, { name: 'p', setup: 'top', origin: 'o' });
  assert.match(dp, /\(T\)FACE 5\.240 X 3\.740, 0\.100 OFF - 1\$/);
  assert.match(dp, /\(T\)CHAMFER 0\.040 X 45 DEG - 4\$/);
  assert.equal(consoleOnly(p), false);
});

test('G-code bores with the cutter that is done first, among those stout enough for the depth', () => {
  const sizes = [0.125, 0.1875, 0.25, 0.3125, 0.375, 0.4, 0.4375, 0.5, 0.6, 0.625, 0.8, 1];
  const table = sizes.map((d, i) => ({ tool: i + 1, diameter: d, comment: `${d} end mill`, profile: parseToolCommentProfile(`${d} end mill`, d) }));
  const cutter = (holes, material, quick) => {
    const found = { holes: holes.map(([d, deep], i) => ({ x: 1 + 2 * i, y: 1, end: 'flat', gap: 0, levels: [{ type: 'cyl', r: d / 2, top: 0, bottom: -deep, faces: [] }] })), odd: [], elsewhere: [], lost: [], missing: [] };
    const p = planHoles(found, table, { stock: { min: [0, 0, -4], max: [8, 3, 0] }, bottom: -4, top: 0, material, quick, maxRpm: 3750, pockets: [], outline: null });
    const c = p.cuts.filter((q) => q.kind === 'bore' || q.kind === 'plunge');
    assert.equal(c.length, 1);
    return c[0].tool.diameter;
  };
  for (const material of Object.keys(MATERIALS)) {
    for (const d of [0.3, 0.5, 0.625, 0.75, 1, 1.375]) for (const deep of [0.1, 0.35, 0.75, 1.5, 2, 2.5, 3]) {
      const got = cutter([[d, deep]], material, true), before = cutter([[d, deep]], material, false), say = `${material} ${d} x ${deep}: ${got}, was ${before}`;
      if (sizes.some((t) => t <= 0.9 * d && 4 * t >= deep)) assert.ok(4 * got >= deep && got <= 0.9 * d, say);
      else assert.equal(got, before, say);                       // nothing stout enough: as thick as before, never thinner for speed
    }
    for (const [d, a, b] of [[0.625, 0.1, 2], [0.5, 0.1, 1.5]]) {
      assert.equal(cutter([[d, a], [d, b]], material, true), cutter([[d, b], [d, a]], material, true));
      assert.equal(cutter([[d, a], [d, b]], material, true), cutter([[d, b]], material, true));
    }
  }
  assert.ok(cutter([[0.75, 0.75]], 'aluminum', true) < cutter([[0.75, 0.75]], 'aluminum', false));      // one that nearly fills the hole creeps
});

test('a material by its name or grade, as people write it; none is made up', () => {
  const is = { aluminum: ['', '6061', '6061T6', '6061-T6', '6061t651', 'AL6061', 'AL6061-T6', 'Al 6061', 'A6061', '7075T6', '6063T5', '5052-H32', '2024', 'MIC-6', 'aluminium'],
    steel: ['hot rolled steel 5 x 2000', 'aluminized steel', '1018', '1018 steel', 'CRS', 'A36', '12L14'], stainless: ['stainless steel', '304', '316L', '17-4', '1.4301'], brass: ['C360', 'brass 360'], plastic: ['Delrin', 'nylon 6', 'HDPE 2 x 2000 mm'] };
  for (const [key, names] of Object.entries(is)) for (const n of names) assert.equal(materialOf(n), key, n);
  for (const n of ['inconel 718', 'magnesium AZ31', 'beryllium copper', 'hardened D2', 'AR500 steel', 'unobtainium']) assert.equal(materialOf(n), null, n);
});

test('holes without a drill of their size: a smaller drill first, then an end mill, and the drill that is missing is named', () => {
  const tool = (n, d, c) => ({ tool: n, diameter: d, comment: c, profile: parseToolCommentProfile(c, d) });
  const mills = [[1, 0.125], [2, 0.1875], [3, 0.25], [4, 0.3125], [5, 0.375], [7, 0.5]].map(([n, d]) => tool(n, d, `${d} end mill`));
  const drills = [tool(23, 0.257, '[DRILL 118] F drill'), tool(24, 0.201, '[DRILL 118] #7 drill')], spot = tool(22, 0.5, '[CHAMFER 90] spot drill');
  const plan = (d, deep, { table = [...mills, ...drills, spot], end = 'open', gap = end === 'open' ? Infinity : 0, material = 'steel', quick = true, over = {} } = {}) => planHoles({
    holes: [[0.5, 0.5], [3.5, 0.5], [3.5, 2.5], [0.5, 2.5]].map(([x, y]) => ({ x, y, end, gap, levels: [{ type: 'cyl', r: d / 2, top: 0, bottom: -deep, faces: [] }] })), odd: [], elsewhere: [], lost: [], missing: [],
  }, table, { stock: { min: [0, 0, -4], max: [4, 3, 0] }, bottom: -4, top: 0, material, quick, over, maxRpm: 3750, pockets: [], outline: null, spot: true });
  const kinds = (p) => p.cuts.map((c) => [c.kind, c.tool.tool]);
  const p = plan(0.25, 0.5);
  assert.deepEqual(kinds(p), [['spot', 22], ['drill', 24], ['plunge', 3]]);
  assert.match(p.warnings.join(), /There is no 1\/4 \(0\.250\) drill in the tool table\. With one, the 4 holes .* about [23] minutes less/);
  // the pilot's point comes out below, and the end mill's edge after it; every tool is one of the table
  const [pilot, mill] = p.cuts.slice(1);
  assert.ok(pilot.at.every((q) => q.z + 0.201 / 2 / Math.tan(59 * Math.PI / 180) <= -0.5) && mill.at.every((q) => q.z <= -0.5));
  // nothing is pushed: the feeds are no more than what the same tools get elsewhere
  assert.ok(mill.feed <= 0.4 * mill.rpm * 2 * 0.005 * 0.25 + 0.05 && pilot.feed <= pilot.rpm * 0.012 * 0.201 + 0.05);
  // on a flat floor the drill's point only reaches it
  assert.deepEqual([...new Set(plan(0.25, 0.5, { end: 'flat' }).cuts.slice(1).flatMap((c) => c.at.map((q) => q.z)))], [-0.5]);
  assert.equal(plan(0.25, 0.5, { end: 'flat' }).warnings.join(), '');                             // no drill would make that one
  // deep ones go down in steps, and out for the chips
  const deep = plan(0.25, 1), g = writeGcode(deep, { name: 'X', setup: 'top', origin: 'o', mm: false, coolant: true }).split('(BORE 0.250')[1];
  assert.equal(deep.cuts.at(-1).kind, 'plunge');
  const steps = [...g.split('G4')[0].matchAll(/^G1 Z(-[\d.]+)/gm)].map((m) => +m[1]);
  assert.ok(steps.length >= 8 && steps.every((z, i) => (steps[i - 1] ?? 0) - z <= 0.5 * 0.25 + 1e-4), steps.join());
  // (3/16 in winds itself down as soon as 1/8 in, and bends less)
  // no room for the point below, no drill in the table, the drill left out, another tool chosen by hand: as before
  assert.deepEqual(kinds(plan(0.25, 0.5, { gap: 0.03 })), [['bore', 2]]);
  assert.deepEqual(kinds(plan(0.25, 0.5, { table: mills })), [['bore', 2]]);
  assert.match(plan(0.25, 0.5, { table: mills }).warnings.join(), /no 1\/4 .* minutes less/);
  const left = plan(0.25, 0.5, { over: { 'pilot 0.201 0.250': { skip: true } } });
  assert.deepEqual(left.cuts.map((c) => [c.kind, c.tool.tool, c.skip]), [['drill', 24, true], ['bore', 2, false]]);          // still listed, to be put back
  assert.ok(!left.cuts[1].pilot);
  assert.equal(plan(0.25, 0.5, { gap: 0.03 }).warnings.join(), '');                                  // that drill could not make it either
  // a shallow hole: neither the spot nor the pilot goes through its floor
  for (const c of plan(0.25, 0.05, { end: 'flat' }).cuts) assert.ok(c.at.every((q) => q.z >= -0.05 - 1e-9), c.title);
  assert.deepEqual(kinds(plan(0.25, 0.5, { over: { 'bore 0.250': { tool: 1 } } })), [['bore', 1]]);
  // with the drill itself there is nothing to say; the conversational keeps its own way
  assert.deepEqual([kinds(plan(0.25, 0.5, { table: [...mills, ...drills, spot, tool(33, 0.25, '[DRILL 118] 1/4 drill')] })), plan(0.25, 0.5, { table: [...mills, ...drills, spot, tool(33, 0.25, '[DRILL 118] 1/4 drill')] }).warnings], [[['spot', 22], ['drill', 33]], []]);
  assert.ok(!plan(0.25, 0.5, { quick: false }).cuts.some((c) => c.pilot || c.kind === 'drill'));
  // a wider hole is opened from the pilot by a cutter that fits inside it: it goes straight down only where the drill was
  const wide = plan(0.45, 0.75), b = wide.cuts.at(-1);          // (into 1/2 in a stouter one winds itself down from the top as soon, without the spot and the drill)
  assert.ok(b.kind === 'bore' && b.pilot === 0.257 && b.tool.diameter <= 0.257 - 0.004, JSON.stringify(kinds(wide)));
  // and layer by layer: no deeper and no wider at a time than makes the metal of a pocket's cut, in any material
  for (const [material, m] of Object.entries(MATERIALS)) for (const [d, deep] of [[0.45, 0.75], [0.5, 0.75], [0.75, 0.5], [0.6, 0.9]]) {
    const c = plan(d, deep, { material }).cuts.at(-1);
    if (c.kind !== 'bore' || !c.open) continue;
    const D = c.tool.diameter, wideAt = 2 * (c.open.rr - c.open.r0) / c.open.halves;
    assert.ok(c.open.layer <= 1.5 * D + 1e-9 && c.open.layer * wideAt <= m.deep * m.step * D * D + 1e-9 && wideAt <= 0.15 * D + 1e-9, `${material} ${d}`);
  }
});

test('holes drilled first and then opened come out right: nothing gouged, nothing left, no rapid into metal', () => {
  for (const material of ['steel', 'aluminum']) for (const [d, depth] of [[0.25, null], [0.25, 0.5], [0.45, null], [0.5, 0.6]]) {
    const q = part('inch', { min: [0, 0, -0.75], max: [3, 2, 0] });
    for (const [x, y] of [[0.8, 0.7], [2.2, 1.2]]) { if (depth) q.blind(x, y, d, depth); else q.through(x, y, d); }
    const r = q.res; r.top();
    const p = planOf(r, null, { material }), say = `${material} ${d} ${depth}: ${titles(p).join(', ')}`;
    assert.deepEqual(p.errors, [], say);
    const s = run(r, p, null);
    assert.ok(s.gouge < 0.002 && s.left < 0.02, say + JSON.stringify(s));
    if (d === 0.25) assert.match(say, /PILOT DRILL 0\.201 FOR 0\.250, BORE 0\.250/);
  }
});

test('a hole a little deeper than four of its end mill is still drilled first', () => {
  const tools = [...MILLS, tool(12, 0.201, '[DRILL 118] #7 drill')];
  const kindsAt = (deep) => planHoles({ holes: [{ x: 1, y: 1, end: 'open', gap: Infinity, levels: [{ type: 'cyl', r: 0.125, top: 0, bottom: -deep, faces: [] }] }], odd: [], elsewhere: [], lost: [], missing: [] }, tools,
    { stock: { min: [0, 0, -deep], max: [2, 2, 0] }, bottom: -deep, top: 0, material: 'steel', quick: true, maxRpm: 3750, pockets: [], outline: null, spot: false }).cuts.map((c) => c.kind).join();
  assert.match(kindsAt(1), /drill/);
  assert.equal(kindsAt(1.1), kindsAt(1));
  assert.equal(kindsAt(1.25), kindsAt(1));
});

test('an end mill goes straight down only where a drill of this program, or an earlier setup, has been', () => {
  const tools = [...MILLS.filter((t) => t.use !== 'drill'), tool(12, 0.266, '[DRILL 118] H drill'), tool(13, 0.3125, '5/16 end mill')];
  const stepped = (levels, more = {}) => ({ holes: [{ x: 1, y: 1, end: 'flat', gap: 0, levels: levels.map(([d, from, to]) => ({ type: 'cyl', r: d / 2, top: -from, bottom: -to, faces: [] })), ...more }], odd: [], elsewhere: [], lost: [], missing: [] });
  const go = (found, quick = true, material = 'steel') => planHoles(found, tools, { stock: { min: [0, 0, -1], max: [2, 2, 0] }, bottom: -1, top: 0, material, quick, maxRpm: 3750, pockets: [], outline: null, spot: false });
  for (const quick of [true, false]) for (const d of [0.35, 0.45, 0.375]) {
    // over a hole with a flat floor, which is milled, and later
    const p = go(stepped([[d, 0, 0.4], [0.266, 0.4, 0.8]]), quick), wide = p.cuts.find((c) => c.d === d);
    assert.ok(!wide.pilot || p.cuts.some((c) => c.kind === 'drill' && c.d === wide.pilot), `${d}: ${titles(p)}`);
    assert.ok(wide.kind !== 'plunge' || p.cuts.some((c) => c.kind === 'drill') || wide.notes.join().includes('cut to its centre'), `${d}: ${titles(p)}`);
    // over one that goes through and is drilled: its middle is open
    const q = go(stepped([[d, 0, 0.4], [0.266, 0.4, 1]], { end: 'open', gap: Infinity }), quick);
    assert.ok(q.cuts.some((c) => c.kind === 'drill' && c.d === 0.266));
  }
  // from the second side, over a hole the first one made: it has a floor there, and nothing is drilled into it
  const back = go(stepped([[0.45, 0, 0.3]], { end: 'open', gap: Infinity, cut: [{ type: 'cyl', r: 0.1005, top: -0.3, bottom: -1, faces: [] }] }));
  assert.ok(back.cuts.every((c) => c.at.every((q) => q.z >= -0.3 - 1e-9)), JSON.stringify(back.cuts.map((c) => [c.title, c.at])));
  assert.equal(back.warnings.join(), '');
  // and that floor's middle is solid from here: nothing goes straight down into it unless this program drills it first
  for (const [d, deep] of [[0.6, 0.75], [0.53, 0.4], [0.5, 0.3]]) for (const material of ['aluminum', 'steel']) {
    const p = go(stepped([[d, 0, deep]], { end: 'open', gap: Infinity, cut: [{ type: 'cyl', r: 0.133, top: -deep, bottom: -1, faces: [] }] }), true, material), c = p.cuts.find((q) => q.d === d);
    assert.ok(!c.pilot || p.cuts.some((q) => q.kind === 'drill' && q.d === c.pilot), `${d} ${material}: ${titles(p)}`);
    assert.ok(c.kind !== 'plunge' || c.pilot || c.notes.join().includes('cut to its centre'), `${d} ${material}: ${titles(p)} ${c.notes}`);
  }
  // under a wider one that is milled, the first layer starts at its floor
  const under = go(stepped([[0.8, 0, 0.3], [0.55, 0.3, 1]], { end: 'open', gap: Infinity })), b = under.cuts.find((c) => c.d === 0.55);
  if (b.open) {
    const g = writeGcode(under, { name: 'X', setup: 'top', origin: 'o', mm: false, coolant: true }).split('(BORE 0.550')[1];
    assert.ok(0.3 <= -Number(g.match(/^G1 Z(-[\d.]+)/m)[1]) && -Number(g.match(/^G1 Z(-[\d.]+)/m)[1]) - 0.3 <= b.open.layer + 1e-4, g.slice(0, 200));
  }
});

test('a pipe thread gets the tap of its own size', () => {
  const taps = [tool(81, 0.3125, '1/16-27 NPT tap'), tool(82, 0.405, '1/8-27 NPT tap'), tool(83, 0.54, '1/4-18 NPT tap'), tool(84, 0.675, '3/8-18 NPT tap')];
  for (const [thread, major, pitch, drill, no] of [['1/8-27 NPT', 0.405, 1 / 27, 0.339, 82], ['3/8-18 NPT', 0.675, 1 / 18, 0.578, 84]]) {
    const p = plan(part().through(2, 2, drill).thread({ thread, kind: 'npt', major, pitch, drill, method: 'machine_tap', at: [2, 2, 0] }).res, {}, [...TOOLS, ...taps]);
    assert.deepEqual(p.cuts.filter((c) => c.kind === 'tap').map((c) => c.tool.tool), [no], thread);
  }
  // it goes as deep as its size asks for, not as the part is thick: a tapered tap makes a wider thread the deeper it goes
  const deep = (d, more = {}, bounds) => { const q = part('inch', bounds); (more.depth ? q.pointed(2, 2, 0.339, d) : q.wall(2, 2, 0.1695, -d, 0)).thread({ thread: '1/8-27 NPT', kind: 'npt', major: 0.405, pitch: 1 / 27, drill: 0.339, method: 'machine_tap', at: [2, 2, 0], ...more }); return plan(q.res, {}, [...TOOLS, ...taps]); };
  const tapOf = (p) => p.cuts.find((c) => c.kind === 'tap');
  assert.deepEqual([deep(1).errors, tapOf(deep(1)).at[0].z], [[], -0.473]);
  const blind = deep(0.9, { depth: 0.8, drill_depth: 0.9 });
  assert.deepEqual([blind.errors, tapOf(blind).at[0].z], [[], -0.473]);
  assert.doesNotMatch(tapOf(blind).notes.join(), /bottoming/);
  assert.match(deep(0.4, { depth: 0.3, drill_depth: 0.4 }).errors.join(), /too shallow for a pipe tap, which goes 0\.473 deep: drill it 0\.510/);
  const thin = tapOf(deep(0.2, {}, { min: [0, 0, -0.2], max: [6, 4, 0] }));
  assert.ok(Math.abs(thin.at[0].z + 0.2 + 4 / 27) < 1e-6 && /stops 0\.125 early/.test(thin.lacks), thin.lacks);
  // a size whose depth nobody told it
  const odd = plan(part().through(2, 2, 0.339).thread({ thread: '5/8-27 NPT', kind: 'npt', major: 0.405, pitch: 1 / 27, drill: 0.339, method: 'machine_tap', at: [2, 2, 0] }).res, {}, [...TOOLS, tool(82, 0.405, '5/8-27 NPT tap')]);
  assert.match(odd.errors.join(), /is not known here: tap it by hand/);
});

test('the teeth of a pipe thread\'s mill go round the wall no faster than they should: its middle goes on a far smaller circle', () => {
  for (const [thread, major, pitch, drill, D] of [['1/4-18 NPT', 0.5361, 1 / 18, 0.4375, 0.37], ['1/2-14 NPT', 0.8356, 1 / 14, 0.7188, 0.495]]) {
    const p = plan(part('inch', { min: [0, 0, -1], max: [6, 4, 0] }).wall(2, 2, drill / 2, -1, 0).thread({ thread, kind: 'npt', major, pitch, drill, method: 'thread_mill', at: [2, 2, 0] }).res, {}, [...TOOLS, tool(85, D, 'single-point thread mill')]), c = p.cuts.find((q) => q.kind === 'npt');
    assert.ok(c && c.tool.tool === 85, `${thread}: ${p.errors}`);
    const v = /dp_npt_thread_mill> call (.*)/.exec(writeGcode(p, { name: 'X', setup: 'top', origin: 'o', mm: false }))[1].match(/-?[\d.]+/g).map(Number), [wide, , top, z, F] = [v[2], v[3], v[4], v[5], v[13]];
    // (the last pass, at the bottom and at the top)
    for (const at of [z, top]) { const wall = wide / 2 - Math.tan(1.7899 * Math.PI / 180) * (top - at), middle = wall - D / 2; assert.ok(F * wall / middle <= 1.02 * c.feed, `${thread} at ${at}: ${(F * wall / middle).toFixed(1)} of ${c.feed} in/min`); }
    assert.ok(F * wide / (wide - D) > 0.4 * c.feed, 'nor does it crawl');
  }
});

test('out of a big block: no finishing cutter wider than the slot, and a small one comes down at feed where it isn\'t all in it', () => {
  const r = FIXTURE('part_outline'), wp = block(-1, -1.2, 7, 4.2, -0.75), tools = [...MILLS, tool(15, 1, '1 in end mill'), tool(16, 0.625, '5/8 end mill'), tool(17, 0.125, '1/8 end mill')];
  const wide = planOf(r, wp, { over: { edge: { tool: 15 } } }, r.setups[0], tools);
  assert.match(wide.errors.join(), /FINISH THE OUTLINE.*T15 is wider than the slot that the 0\.500 cutter makes round the part: take one of 0\.700 or less/);
  // it is never the one that is taken by itself
  const small = planOf(r, wp, { over: { outline: { tool: 11 } } }, r.setups[0], tools.filter((t) => t.tool !== 17));
  assert.ok(cutOf(small, 'edge').tool.diameter <= 1.4 * 0.1875 && !small.errors.length);
  // the same cutter where all round the part is cleared, not only a slot
  assert.deepEqual(planOf(r, block(-0.2, -0.2, 6.2, 3.2, -0.75), { over: { edge: { tool: 15 } } }, r.setups[0], tools).errors, []);
  // (cutBlock() finds a rapid that takes metal off)
  for (const over of [{ edge: { tool: 16 } }, { outline: { tool: 17 }, edge: { tool: 17 } }, { outline: { tool: 11 } }]) {
    const p = planOf(r, wp, { over }, r.setups[0], tools), s = cutBlock(r, writeProgram(p, r, r.setups[0], cleanCam({ name: 'x' })), tools, 0.01, wp);
    assert.ok(!p.errors.length && s.gouge < 0.002, JSON.stringify([over, p.errors, s]));
  }
});

test('what a tool is made of: its own words, then what the shop says of silent end mills, else high-speed steel', () => {
  const of = (comment, edge) => edgeOf({ ...tool(1, 0.5, comment), edge });
  for (const c of ['1/2 carbide end mill', '1/2 end mill, solid carbide', '3 in face mill, 6 inserts', '[DRILL 140] 1/4 carbide drill']) assert.equal(of(c), 'carbide', c);
  for (const c of ['1/2 end mill', '1/2 HSS end mill', '1/2 cobalt end mill', '1/4-20 tap', '[DRILL 118] #7']) assert.equal(of(c), 'hss', c);
  assert.equal(of('1/2 end mill', 'carbide'), 'carbide');
  assert.equal(of('1/2 HSS end mill', 'carbide'), 'hss');
  assert.equal(of('1/4-20 tap', 'carbide'), 'hss');            // the shop's word is for end mills only
  assert.equal(of('[DRILL 118] #7', 'carbide'), 'hss');
});
test('carbide goes faster, never slower, and no cut asks more than the spindle has', () => {
  const r = FIXTURE('part_outline'), wp = block(-0.16, -0.16, 5.86, 3.16, -0.76, 0.12);
  const POWER = { aluminum: 4, steel: 1.2, stainless: 0.9 };
  for (const material of ['aluminum', 'steel', 'stainless']) for (const d of [0.125, 0.25, 0.5, 0.75, 1]) {
    const cut = (words) => cutOf(planOf(r, wp, { material, fast: false }, r.setups[0], [tool(7, d, words)]), 'outline'), soft = cut('end mill'), hard = cut('end mill, carbide');
    assert.ok(hard.rpm >= soft.rpm && hard.feed >= soft.feed - 0.05 && hard.rpm <= 3750, `${material} ${d}: ${soft.rpm}/${soft.feed} to ${hard.rpm}/${hard.feed}`);
    for (const c of [soft, hard]) assert.ok(c.feed * c.area <= powerAt(SPINDLE, c.rpm) * POWER[material] * 1.05 + 0.02, `${material} ${d}: ${c.rpm}/${c.feed}`);
  }
  // what a pass really takes counts: a thin layer goes at the feed the teeth can take
  const thin = (deep) => cutOf(planOf(r, block(-0.16, -0.16, 5.86, 3.16, -0.76, deep), { fast: false }, r.setups[0], [tool(7, 2, 'end mill, 4 flute, carbide')]), 'face');
  assert.ok(thin(0.02).feed > 1.5 * thin(0.12).feed || thin(0.02).feed >= 37, `${thin(0.02).feed} and ${thin(0.12).feed}`);
  // whoever puts the tools in is told
  const g = writeGcode(planOf(r, wp, {}, r.setups[0], MILLS.map((t) => ({ ...t, comment: `${t.comment}, carbide` }))), { name: 'X', setup: 'top', origin: '' });
  assert.match(g, /\(T\d+ [\d.]+ CARBIDE [\d/]+ END MILL\)/);
});

test('the spindle: less power below the speed its motor is made for, all of it again in the low gear', () => {
  const mill = { hp: 5, full: 3750, low: 420 };
  assert.ok(Math.abs(powerAt(mill, 3750) - 3.25) < 1e-9 && Math.abs(powerAt(mill, 1875) - 1.625) < 1e-9 && Math.abs(powerAt(mill, 420) - 3.25) < 1e-9);
  assert.ok(powerAt(mill, 430) < 0.4);
  assert.deepEqual(cleanSpindle({ hp: '5', full: '3750', low: 420 }), mill);
  assert.deepEqual(cleanSpindle({ hp: 5, full: 400, low: 420 }), { hp: 5, full: 400, low: 0 });
  for (const bad of [null, {}, { hp: 0, full: 1000 }, { hp: 'x', full: 1000 }]) assert.deepEqual(cleanSpindle(bad), SPINDLE);
  assert.deepEqual(cleanCam({ spindle: { hp: 50, full: 100 } }, 'x', 0, mill).spindle, mill);          // the machine's own, whatever the file says
  const r = FIXTURE('part_outline'), wp = block(-0.16, -0.16, 5.86, 3.16, -0.76, 0.12), POWER = { aluminum: 4, steel: 1.2 };
  for (const material of ['aluminum', 'steel']) for (const d of [0.25, 0.5, 1, 1.5]) {
    const p = planOf(r, wp, { material, spindle: mill }, r.setups[0], [tool(7, d, 'end mill, carbide')]);
    for (const c of p.cuts.filter((q) => q.tool && ['outline', 'edge'].includes(q.kind))) assert.ok(c.feed * (c.light ? c.light.bite * c.light.layer : c.area) <= powerAt(mill, c.rpm) * POWER[material] * 1.05 + 0.02, `${material} ${d}: ${c.rpm}/${c.feed}`);
    // the gear is changed by hand, at a tool change
    assert.equal(new Set(p.cuts.filter((q) => q.rpm).map((q) => q.rpm <= 420)).size, 1, `${material} ${d}`);
  }
  const low = planOf(r, wp, { material: 'steel', spindle: mill }, r.setups[0], [...MILLS.map((t) => ({ ...t, comment: `${t.comment}, carbide` })), tool(12, 3, '3 in face mill, 6 inserts')]);
  assert.equal(cutOf(low, 'face').rpm, 420);
  const info = { name: 'X', setup: 'top', origin: '', spindle: mill };
  assert.match(writeGcode(low, info), /\(LOW GEAR, 420 RPM\)\nT12 M6/);
  assert.match(writeGcode(low, info), /\(HIGH GEAR, \d+ RPM\)\nT\d+ M6/);
  assert.doesNotMatch(writeGcode(low, { ...info, spindle: SPINDLE }), /GEAR/);
});

test('a drill asks no more than the spindle has: less feed, the low gear, or a thinner drill first, and it says so where none of it is enough', () => {
  const drill = (n, d) => tool(n, d, `[DRILL 118] ${d}`), takes = (d, s, m, area = Math.PI * d * d / 4) => s.feed * area / (powerAt(SPINDLE, s.rpm) * MATERIALS[m].power), of = (d, m, spindle, area) => speedsOf(MATERIALS[m], 'drill', d, { ...drill(1, d), use: 'drill' }, 3750, spindle, 0, area);
  for (const m of ['aluminum', 'steel', 'stainless']) for (const d of [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]) {
    const s = of(d, m), usual = s.rpm * Math.min(0.01, Math.max(0.0008, MATERIALS[m].turn * d));
    assert.ok(s.feed <= usual + 1e-9 && s.feed >= Math.min(0.3, usual / 3), `${m} ${d}`);          // (never so thin that it only rubs)
    assert.ok(s.over ? Math.abs(takes(d, s, m) - s.over) < 1e-6 : takes(d, s, m) <= 1.011, `${m} ${d}: ${takes(d, s, m)}`);
    if (d <= 0.375) assert.ok(Math.abs(s.feed - usual) < 1e-9, 'a small one goes as ever');
  }
  assert.ok(of(1, 'steel').over > 1.5 && !of(1, 'steel', { hp: 5, full: 1500, low: 450 }).over);
  assert.deepEqual([750, 420], [of(1, 'aluminum', { hp: 5, full: 3750, low: 420 }).rpm, of(0.625, 'steel', { hp: 2, full: 3750, low: 420 }).rpm], 'the gear is changed by hand: not to save some seconds');
  // an inch in steel: a thinner one first, down to the same depth at its full width, and the wide one cuts the ring that is left
  const holes = part().through(1, 1, 1).through(3, 1, 1), drills = [drill(21, 0.25), drill(22, 0.5), drill(23, 0.75), drill(24, 1)], cuts = (cam, tools) => plan(holes.res, cam, tools).cuts.filter((c) => c.kind === 'drill');
  const [first, wide] = cuts({ material: 'steel' }, [tool(7, 0.5, '[CHAMFER 90] spot drill'), ...drills]);
  assert.match(first.title, /^PILOT DRILL 0\.750 FOR 1\.000/);
  assert.deepEqual([wide.title, first.at.length, wide.at.length], ['DRILL 1.000', 2, 2]);
  const point = (d) => d / 2 / Math.tan(59 * Math.PI / 180);
  assert.ok(Math.abs(first.at[0].z + point(0.75) - wide.at[0].z - point(1)) < 1e-6);
  assert.ok(takes(1, wide, 'steel', Math.PI * (1 - 0.75 ** 2) / 4) <= 1.05 && takes(0.75, first, 'steel') <= 1.05);
  assert.equal(cuts({ material: 'aluminum' }, drills).length, 1, 'in aluminum it goes in one');
  const alone = cuts({ material: 'steel' }, [drill(24, 1)]);
  assert.equal(alone.length, 1);
  assert.ok(alone[0].notes.some((n) => /more than the spindle has/.test(n)), alone[0].notes.join());
});
test('a hole with a chamfer round its flat floor: the drill stops on the floor, as deep as that is', () => {
  const p = plan(part().wall(2, 2, 0.1285, -0.4, 0).cone(2, 2, 0.09, -0.45, 0.1285, -0.4).disc(2, 2, 0.09, -0.45).res), c = p.cuts.find((q) => q.kind === 'drill');
  assert.equal(c.tool.tool, 4);
  assert.ok(Math.abs(c.at[0].z + 0.45) < 1e-6, `to ${c.at[0].z}`);
  // a drill's own cone goes as deep as it is drawn
  assert.ok(plan(part().pointed(2, 2, 0.257, 0.4).res).cuts.find((q) => q.kind === 'drill').at[0].z < -0.47);
});

test('a chamfer after the outline: where a round cutter has left metal in the inside corners it comes down at feed, from the top', () => {
  const r = FIXTURE('part_notch'), tools = [...MILLS, tool(20, 0.125, '[CHAMFER 90] 1/8 chamfer mill')], p = planOf(r, block(-1.6, -1.1, 1.6, 1.1, -0.5), {}, r.setups[0], tools), c = cutOf(p, 'bevel');
  assert.deepEqual([p.errors, c.at.length > 0], [[], true]);
  assert.ok(Math.min(...c.at.flatMap((q) => q.path.filter((m) => m.g === 0 && m.z !== undefined).map((m) => m.z))) > 0);
  assert.ok(Math.min(...c.at.map((q) => q.z)) < -0.03);
});

test('nothing is sunk, tapped or reamed to size where its hole, or what is over it, is left out', () => {
  const NO = 'Not made: ', cs = tool(10, 0.5, '[CHAMFER 90] 1/2 countersink'), table = [TOOLS[0], TOOLS[3], tool(11, 0.3125, '5/16-18 tap'), cs], cam = (over) => ({ partial: true, over: Object.fromEntries(over.map((k) => [k, { skip: true }])) });
  // a sunk hole at 1, one under a counterbore at 3, a thread under a counterbore at 5
  const sunk = (p, x, top) => p.cone(x, 2, 0.1285, top - 0.0715, 0.2, top).wall(x, 2, 0.1285, -1, top - 0.0715), make = () => { const p = part(); sunk(p, 1, 0); sunk(p.wall(3, 2, 0.25, -0.5, 0).disc(3, 2, 0.25, -0.5, 0.2), 3, -0.5); return p.wall(5, 2, 0.25, -0.5, 0).disc(5, 2, 0.25, -0.5, 0.1285).wall(5, 2, 0.1285, -1, -0.5).thread({ thread: '5/16-18', major: 0.3125, pitch: 1 / 18, drill: 0.257, at: [5, 2, -0.5] }).res; };
  const at = (p, kind) => p.cuts.filter((c) => c.kind === kind && !c.skip).flatMap((c) => c.at.map((q) => q.x)).sort();
  const all = plan(make(), cam([]), table);
  assert.deepEqual([all.errors, at(all, 'sink'), at(all, 'tap')], [[], [1, 3], [5]]);
  const noBore = plan(make(), cam(['bore 0.500']), table);
  assert.deepEqual([at(noBore, 'sink'), at(noBore, 'tap'), at(noBore, 'drill')], [[1], [], [1, 3, 5]]);
  assert.ok(noBore.warnings.includes(`${NO}COUNTERSINK 0.400 × 90°: what is over it is left out`) && noBore.warnings.includes(`${NO}THREAD 5/16-18: what is over it is left out`), noBore.warnings.join());
  const noDrill = plan(make(), cam(['drill 0.257']), table);
  assert.deepEqual([at(noDrill, 'sink'), at(noDrill, 'tap')], [[], []]);
  assert.ok(noDrill.warnings.includes(`${NO}COUNTERSINK 0.400 × 90°: its hole is left out`), noDrill.warnings.join());
  // and a countersink that is wider than the counterbore over it has no way down
  const fat = plan(make(), cam([]), [...table.slice(0, 3), tool(12, 0.75, '[CHAMFER 90] 3/4 countersink')]);
  assert.deepEqual(fat.errors, ['COUNTERSINK 0.400 × 90°: T12 is too wide to go down into the 0.500 hole over it']);
  // a fit whose hole is too shallow for the reamer that is there stays under size
  const fit = part().blind(1, 1, 0.25, 0.52).res, drills = [tool(2, 0.2344, '15/64 drill'), tool(3, 0.25, '1/4 drill'), tool(4, 0.25, '1/4 reamer')];
  fit.reams = [{ name: '0.250 reamed hole', dia: 0.25, face: '+Z', depth: 0.5, at: [1, 1, 0] }];
  assert.match(plan(fit, {}, drills).errors.join(), /REAM 0\.250: the hole must go 0\.\d+ deeper/);
  const under = plan(fit, cam(['ream 0.250']), drills), made = under.cuts.filter((c) => !c.skip);
  assert.deepEqual([under.errors, made.map((c) => c.tool.tool)], [[], [2]]);
  assert.match([...made[0].notes].join(), /left under size: ream it to 0\.250 by hand/);
});
