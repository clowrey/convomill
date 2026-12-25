// sharp edges broken (planner/edges/part_edges.js): node --test test_part_edges.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileNamed } from '../../helpers/where.mjs';
import { modules } from '../../../for-developers/check_load.mjs';
import { cutAll } from '../../../for-developers/check_sides.mjs';
import { makeProgram } from '../../../planner/part_make.js';
import { breakFloors, compareHeights } from '../../../planner/part_geom.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

// a block 2 x 1.5 x 0.5 with a hole of 0.4 right through and a step 0.2 down along its right side, as the engine gives it
function plate() {
  const faces = [], verts = [], tris = [], add = (type, pts, t, more = {}) => { faces.push({ type, v: pts.length, t: t.length, ...more }); for (const p of pts) verts.push(...p); for (const q of t) tris.push(...q); };
  const quad = (a, b, c, d) => add('PLANE', [a, b, c, d], [[0, 1, 2], [0, 2, 3]]);
  const n = 96, C = [0.7, 0.75], r = 0.2, ring = (z) => Array.from({ length: n }, (_v, i) => [C[0] + r * Math.cos(2 * Math.PI * i / n), C[1] + r * Math.sin(2 * Math.PI * i / n), z]);
  const flat = (z, x0, x1, hole, up) => {
    if (!hole) { const q = [[x0, 0, z], [x1, 0, z], [x1, 1.5, z], [x0, 1.5, z]]; quad(...(up ? q : q.reverse())); return; }
    const outer = Array.from({ length: n }, (_v, i) => { const a = 2 * Math.PI * i / n, c = Math.cos(a), s = Math.sin(a), k = Math.min(...[[c, x1 - C[0]], [-c, C[0] - x0], [s, 1.5 - C[1]], [-s, C[1]]].filter(([d]) => d > 1e-9).map(([d, w]) => w / d)); return [C[0] + k * c, C[1] + k * s, z]; });
    // the corners lie between two of the rays
    for (const [x, y] of [[x0, 0], [x1, 0], [x1, 1.5], [x0, 1.5]]) { const i = outer.reduce((b, p, j) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(outer[b][0] - x, outer[b][1] - y) ? j : b), 0); outer[i] = [x, y, z]; }
    const pts = [...ring(z), ...outer], t = [];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; t.push(...(up ? [[i, n + i, n + j], [i, n + j, j]] : [[i, n + j, n + i], [i, j, n + j]])); }
    add('PLANE', pts, t);
  };
  flat(0, 0, 1.4, true, true); flat(-0.5, 0, 2, true, false); flat(-0.2, 1.4, 2, false, true);
  quad([1.4, 0, -0.2], [1.4, 1.5, -0.2], [1.4, 1.5, 0], [1.4, 0, 0]);
  quad([2, 0, -0.5], [2, 1.5, -0.5], [2, 1.5, -0.2], [2, 0, -0.2]);
  quad([0, 1.5, -0.5], [0, 0, -0.5], [0, 0, 0], [0, 1.5, 0]);
  for (const y of [0, 1.5]) { const p = [[0, y, -0.5], [2, y, -0.5], [2, y, -0.2], [1.4, y, -0.2], [1.4, y, 0], [0, y, 0]], t = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]]; add('PLANE', p, y ? t.map((q) => [...q].reverse()) : t); }
  { const pts = [...ring(-0.5), ...ring(0)], t = []; for (let i = 0; i < n; i++) { const j = (i + 1) % n; t.push([i, n + j, j], [i, n + i, n + j]); } add('CYLINDER', pts, t, { radius: r, axis: [C[0], C[1], 0, 0, 0, 1], hole: true }); }
  return { units: 'inch', bounds: { min: [0, 0, -0.5], max: [2, 1.5, 0] }, faces, verts, tris, edges: [], threads: [], reams: [], holding: [], setups: [{ name: 'top', face: '+Z', origin: 'model' }], volume: 1 };
}
const TOOLS = [{ tool: 7, diameter: 0.5, comment: '1/2 end mill, carbide' }, { tool: 3, diameter: 0.25, comment: '1/4 end mill, carbide' }, { tool: 44, diameter: 0.375, comment: '[CHAMFER 90] 3/8 chamfer mill' }];

test('every sharp edge on top gets its chamfer, last of all, and nothing else is touched', () => {
  for (const out of ['ngc', 'dp']) {
    const plain = makeProgram(plate(), { tools: TOOLS, out, name: 'P' }), m = makeProgram({ ...plate(), broken: 0.02 }, { tools: TOOLS, out, name: 'P' });
    assert.deepEqual(m.errors, []);
    assert.equal(plain.cuts.some((c) => /SHARP/.test(c.title)), false);
    assert.match(m.cuts.at(-1).title, /^BREAK SHARP EDGES 0\.02/);
    assert.equal(m.cuts.at(-1).tool, 44);
    assert.equal(m.cuts.length, plain.cuts.length + 1);
  }
  const m = makeProgram({ ...plate(), broken: 0.02 }, { tools: TOOLS, out: 'ngc', name: 'P' }), lines = m.program.split('\n'), from = lines.findIndex((l) => /BREAK SHARP EDGES/.test(l));
  // where the tip runs, and how deep: its cone is 0.02 in from the wall at the top of the edge
  let [x, y, z, near] = [0, 0, 1, Infinity];
  const reach = { hole: 0, step: 0, outside: 0 };
  for (const l of lines.slice(from + 1)) {
    const w = Object.fromEntries([...l.replace(/\([^)]*\)/g, '').matchAll(/([A-Z])(-?[\d.]+)/g)].map(([, a, v]) => [a, Number(v)]));
    const [px, py] = [x, y];
    x = w.X ?? x; y = w.Y ?? y; z = w.Z ?? z;
    if (!(w.G === 1 || w.G === 2 || w.G === 3 || (w.G === undefined && (w.X !== undefined || w.Y !== undefined))) || z > -0.02) continue;
    // never nearer to a wall, at any height above the chamfer's foot, than the cone is wide there
    const d = Math.min(Math.abs(Math.hypot(x - 0.7, y - 0.75) - 0.2), 9), inHole = Math.hypot(x - 0.7, y - 0.75) < 0.2;
    if (inHole) { reach.hole += 1; assert.ok(Math.abs((d + z) - (-0.02)) < 0.003 || Math.hypot(x - px, y - py) < 0.15, `hole ${d} ${z}`); }
    near = Math.min(near, z);
    if (x > 1.4 && x < 1.55) reach.step += 1;
    if (x < 0 || y < 0 || y > 1.5 || x > 2) reach.outside += 1;
  }
  assert.ok(reach.hole && reach.step && reach.outside, JSON.stringify(reach));
  assert.ok(near > -0.3, String(near));
});

test('without a pointed tool there is no program, and with a big hole in the way nothing is lost', () => {
  const m = makeProgram({ ...plate(), broken: 0.02 }, { tools: TOOLS.slice(0, 2), out: 'ngc', name: 'P' });
  assert.match(m.errors.join(), /BREAK SHARP EDGES.*chamfer tool/);
});

test('an edge deep beside what stands stays sharp where the small cutter is too short for its holder to stay clear', () => {
  const part = plate(), low = (b) => b.map((v, i) => (i % 3 === 2 ? 8 * v : v)), deep = { ...part, broken: 0.02, verts: low(part.verts), bounds: { min: [0, 0, -4], max: [2, 1.5, 0] } }, mills = [{ tool: 7, diameter: 0.5, comment: '1/2 end mill, 3 in long edges, carbide' }];
  const lowest = (tool) => { const m = makeProgram(deep, { tools: [...mills, tool], out: 'ngc', name: 'P', partial: true }), lines = m.program.split('\n'), from = lines.findIndex((l) => /^\(BREAK SHARP EDGES/.test(l)); assert.ok(from > 0, m.warnings.join()); return Math.min(...lines.slice(from).map((l) => /^G[123].*Z(-[\d.]+)/.exec(l)).filter(Boolean).map((q) => Number(q[1]))); };
  assert.ok(lowest({ tool: 21, diameter: 0.125, comment: '[CHAMFER 90] 1/8 spot drill' }) > -0.2);
  assert.ok(lowest({ tool: 44, diameter: 0.375, comment: '[CHAMFER 90] 3/8 chamfer mill' }) < -1.6);
});
test('the check lets a broken edge be lower, by its width and no more', () => {
  const n = 200, cell = 0.01, part = Float32Array.from({ length: n * n }, (_v, c) => ((c % n) < 100 ? 0 : -0.4));
  const cut = (wide) => Float32Array.from(part, (z, c) => { const d = (100 - (c % n) - 0.5) * cell; return d > 0 && d < wide ? z - (wide - d) : z; });
  const check = (stock, broken) => compareHeights({ stock, part, outside: new Uint8Array(n * n), floors: breakFloors(new Float32Array(n * n).fill(Infinity), part, n, n, cell, cell, broken), w: n, h: n, lo: [0, 0], span: [2, 2], bottom: -0.5, tol: 0.005 });
  assert.equal(check(cut(0.04), 0.04).gouge, 0);
  assert.ok(check(cut(0.09), 0.04).gouge > 0.02);
});

// ---- where no edge is to be broken, or not by this cutter: a real build123d part (tests/test-data/parts-in-python/part_edges.py), cut in a map of heights
const EDGES = (broken = 0.015) => ({ ...JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_edges.json', import.meta.url), 'utf8')), broken });
const MILLS = [...TOOLS, { tool: 1, diameter: 0.375, comment: '3/8 end mill' }, { tool: 2, diameter: 0.0625, comment: '[DRILL 118] 1/16' }, { tool: 4, diameter: 0.127, comment: '[DRILL 118] #30' }];
const make = (part, o = {}) => makeProgram(part, { tools: MILLS, out: 'ngc', name: 'P', spot: false, partial: true, ...o });
/** {rapid: the most metal that it goes into at G0, at(x, y): how high it is there at the end, tips: [x, y, z] of the last cut's way} */
function cutMap(part, m, tools = MILLS, cell = 0.01) {
  const { min, max } = part.bounds, nx = Math.round((max[0] - min[0]) / cell), ny = Math.round((max[1] - min[1]) / cell), got = new Float32Array(nx * ny), last = m.cuts.at(-1).title;
  const out = { rapid: 0, tips: [], at: (x, y) => got[Math.floor((y - min[1]) / cell) * nx + Math.floor((x - min[0]) / cell)] };
  let [x, y, z, g, tool, mine] = [0, 0, 5, 0, null, false];
  const was = new Map();                    // what stood there before this fast move
  const stamp = (px, py, pz, fast) => {
    const q = tool.profile || parseToolCommentProfile(tool.comment, tool.diameter), R = tool.diameter / 2, slope = q.tip_angle ? Math.tan(q.tip_angle * Math.PI / 360) : 0;
    for (let j = Math.max(0, Math.ceil((py - R - min[1]) / cell - 0.5)); j < ny && min[1] + (j + 0.5) * cell <= py + R; j++) for (let i = Math.max(0, Math.ceil((px - R - min[0]) / cell - 0.5)); i < nx && min[0] + (i + 0.5) * cell <= px + R; i++) {
      const r = Math.hypot(min[0] + (i + 0.5) * cell - px, min[1] + (j + 0.5) * cell - py), low = pz + (slope ? Math.max(0, r - (q.tip_dia || 0) / 2) / slope : 0), c = j * nx + i;
      if (r > R - (fast ? 2e-3 : 0) || got[c] <= low) continue;
      if (fast) { if (!was.has(c)) was.set(c, got[c]); out.rapid = Math.max(out.rapid, was.get(c) - low); }
      got[c] = low;
    }
  };
  for (const raw of m.program.split('\n')) {
    if (raw.startsWith(`(${last.replace('×', 'X')}`)) mine = true;
    const w = {}; for (const [, a, v] of raw.replace(/\([^)]*\)/g, '').matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else if (a !== 'G') w[a] = +v; }
    if (w.T) tool = tools.find((t) => t.tool === w.T);
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w) || /^o/.test(raw)) continue;
    const to = [w.X ?? x, w.Y ?? y, w.Z ?? z], go = [];
    if (g < 2) { const n = Math.max(1, Math.ceil(Math.hypot(to[0] - x, to[1] - y, to[2] - z) / 0.01)); for (let i = 1; i <= n; i++) go.push([x + (to[0] - x) * i / n, y + (to[1] - y) * i / n, z + (to[2] - z) * i / n]); } else {
      const c = [x + (w.I || 0), y + (w.J || 0)], R = Math.hypot(x - c[0], y - c[1]), a = Math.atan2(y - c[1], x - c[0]); let b = Math.atan2(to[1] - c[1], to[0] - c[0]) - a;
      if (g === 3) while (b < 1e-6) b += 2 * Math.PI; else while (b > -1e-6) b -= 2 * Math.PI;
      const n = Math.max(6, Math.ceil(Math.abs(b) * R / 0.01)); for (let i = 1; i <= n; i++) go.push([c[0] + R * Math.cos(a + b * i / n), c[1] + R * Math.sin(a + b * i / n), z + (to[2] - z) * i / n]);
    }
    if (g) was.clear();
    if (tool) for (const p of go) if (p[2] < 1e-6) { stamp(...p, !g); if (mine && g) out.tips.push(p); }
    [x, y, z] = to;
  }
  return out;
}
const near = (m, x, y, d) => m.tips.some((p) => Math.abs(p[0] - x) < d && Math.abs(p[1] - y) < d);

test('a small hole beside a wall stays sharp: the cutter is wider than the hole, and would take the wall', () => {
  const part = EDGES(), m = make(part);
  assert.deepEqual([m.errors, m.cuts.at(-1).title], [[], 'BREAK SHARP EDGES 0.015']);
  const s = cutMap(part, m);
  assert.ok(s.rapid < 0.002, `a rapid into ${s.rapid}`);
  assert.ok(!near(s, 1.63, 1, 0.02) && !near(s, 1.63, -1, 0.02));
  assert.ok(s.at(1.495, 1) > -0.017 && s.at(1.48, 1) > -0.002, 'the step\'s wall stands');
  assert.ok(near(s, -1, -0.7, 0.02) && near(s, -2, 0.44, 0.02) && near(s, -0.7, 0.94, 0.02));        // the others get theirs
  assert.match(m.cuts.at(-1).notes.join(), /stays? sharp: there is no room/);
});

test('beside what is left out, or can\'t be cut, there is no edge to break', () => {
  const part = EDGES(), all = make(part), keys = (is) => Object.fromEntries(all.list.cuts.filter((c) => is.test(c.key)).map((c) => [c.key, { skip: true }]));
  for (const [is, x, y, r] of [[/^(pocket|walls) -2/, -2, 0, 0.6], [/^(bore|pilot \S+) 0\.600|^bore 0\.600/, -0.7, 0.7, 0.4], [/^drill 0\.127/, -0.7, -0.7, 0.45]]) {
    const m = make(part, { over: keys(is) }), s = cutMap(part, m);
    assert.ok(all.cuts.length > m.cuts.length && m.cuts.at(-1).title === 'BREAK SHARP EDGES 0.015', String(is));
    assert.ok(s.rapid < 0.002, `${is}: a rapid into ${s.rapid}`);
    assert.equal(near(s, x, y, r), false, `${is}: it goes there all the same`);
    assert.ok(near(s, 1.56, 0, 0.1), 'the step gets its own');
    assert.match(m.cuts.at(-1).notes.join(), /what is beside them is not cut/);
  }
});

test('a thin wall keeps its sharp edges: both sides broken would leave a knife\'s edge', () => {
  const part = EDGES(), m = make(part), s = cutMap(part, m);
  assert.equal(s.at(0.765, 0.3), 0);                            // the wall is 0.03 wide
  assert.ok(near(s, 0.5, 0.3, 0.1) && s.at(0.445, 0.3) < -0.005);      // the grooves' other sides are broken
  assert.match(m.cuts.at(-1).notes.join(), /thin walls stays sharp/);
  const fine = EDGES(0.006), f = cutMap(fine, make(fine));
  assert.ok(f.at(0.747, 0.3) < -0.001 && f.at(0.765, 0.3) === 0);       // of a small chamfer enough is left
});

test('a flat tip is not pressed on the face round a hole that is smaller', () => {
  const tools = [...MILLS.filter((t) => t.tool !== 44), { tool: 45, diameter: 0.375, comment: '[CHAMFER 90 T0.18] 3/8 chamfer mill' }], part = EDGES(), m = make(part, { tools }), s = cutMap(part, m, tools);
  assert.equal(m.cuts.at(-1).tool, 45);
  assert.equal(near(s, -0.7, -0.7, 0.45), false);
  assert.match(m.cuts.at(-1).notes.join(), /stays? sharp: there is no room/);
});

test('a cutter comes down fast only where all of it fits in what is cut: not in what stays on a pocket\'s walls, nor in the block beside an open side', () => {
  const part = EDGES(0), all = make(part).list.cuts, key = (kind, is) => all.find((c) => c.kind === kind && is.test(c.title)).key, block = { min: [-3.6, -2.1, -0.5], max: [3.6, 2.1, 0] };
  // the window's cutter is wider than the one that made the pocket over it, and that one left something on the walls they share
  const w = make(part, { over: { [key('pocket', /^POCKET 1\.200/)]: { tool: 3 }, [key('pocket', /WINDOW 0\.600/)]: { tool: 1 }, [key('walls', /POCKET 1\.200/)]: { skip: true } } }), lines = w.program.split('\n'), at = lines.findIndex((l) => /^\(WINDOW 0\.600/.test(l));
  assert.ok(at > 0, w.errors.join());
  assert.ok(+lines.slice(at).find((l) => /^G0 Z/.test(l)).slice(4) > 0, lines.slice(at, at + 5).join());
  // and that is asked again for the same part with other cutters: the way that was right for them before is not kept
  const [outer, inner, side] = [key('pocket', /^POCKET 1\.200/), key('pocket', /WINDOW 0\.600/), key('walls', /POCKET 1\.200/)], down = (n) => { const l = make(part, { over: { [outer]: { tool: n }, [inner]: { tool: 1 }, [side]: { tool: 3 } } }).program.split('\n'); return +l.slice(l.findIndex((q) => /^\(WINDOW 0\.600/.test(q))).find((q) => /^G0 Z/.test(q)).slice(4); };
  assert.ok(down(1) < 0 && down(3) > 0);
  // the step is open at three sides: a wide cutter for its wall would run into the block round the part
  const open = { [key('pocket', /OPEN POCKET/)]: { tool: 3 } }, walls = key('walls', /OPEN POCKET/), wide = make(part, { block, partial: false, over: { ...open, [walls]: { tool: 7 } } });
  assert.match(wide.errors.join(), /T7 is wider than the cutter that clears it, and the block goes on outside its open side: take one of 0\.250 or less/);
  const own = make(part, { block, over: open });
  assert.equal(own.list.cuts.find((c) => c.key === walls).tool, 3);
  assert.deepEqual(make(part, { over: { ...open, [walls]: { tool: 7 } } }).errors, []);          // without a block round it there is nothing to run into
});

test('no cutter for sharp edges goes down beside a wall whose top slants, where it is too wide for that', async () => {
  // (the room for a screw's head, with a V through its wall: a whole circle at its foot, and at its top nothing. A cone of 1 in went round the hole in its floor, through that wall)
  const m = await modules(new URL('../../..', import.meta.url).href), part = JSON.parse(fs.readFileSync(fileNamed('part_slant_bore.json'), 'utf8')), block = { min: [-1.2, -0.975, -1], max: [1.2, 0.975, 0.05] };
  const table = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: parseToolCommentProfile(q[3], +q[2]) }));
  const tools = table.filter((t) => t.tool === 247 || !/CHAMFER|SPOT/i.test(t.comment)), w = makeProgram(part, { tools, material: 'steel', maxRpm: 3750, block, out: 'ngc', partial: true });
  assert.ok(w.cuts.some((c) => /^BREAK SHARP EDGES/.test(c.title) && c.tool === 247), w.cuts.map((c) => `${c.title} T${c.tool}`).join());
  const r = cutAll(m, part, { block, programs: [{ ...w, side: 'Top', face: '+Z' }] }, tools, { cell: 0.01 });
  assert.equal(r.gouge, 0, `${r.gougeAt}`);
});
