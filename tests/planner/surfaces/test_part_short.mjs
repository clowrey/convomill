// Long ways over curved faces said in few pieces (part_short.js), and the G-code of a long program: node --test test_part_short.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { piecesOf, bandOf, linkBand } from '../../../planner/surfaces/part_short.js';
import { dropper, tidy, afterBall, surfacePath, CUSP } from '../../../planner/surfaces/part_surface.js';
import { writeGcode } from '../../../planner/part_post.js';
import { makeProgram } from '../../../planner/part_make.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const TOOLS = [...fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').matchAll(/^T(\d+) .*?D([\d.]+).*?;(.*)$/gm)].map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3], profile: parseToolCommentProfile(m[3], +m[2]) }));

let seed = 11;
const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
/** a face from a height at each place, on flat pieces e apart, each corner a hair off as a measured one is */
function sheet(z, size = 3, n = 150, hair = 0) {
  const tri = [], at = new Map(), p = (a, b) => { const k = a * 1000 + b; if (!at.has(k)) at.set(k, [a * size / n, b * size / n, z(a * size / n, b * size / n) + rnd(-hair, hair)]); return at.get(k); };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) tri.push(...p(i, j), ...p(i + 1, j), ...p(i + 1, j + 1), ...p(i, j), ...p(i + 1, j + 1), ...p(i, j + 1));
  return dropper({ tri: Float64Array.from(tri), faces: [{ index: 0, t0: 0, t: tri.length / 9 }], X0: 0, Y0: 0, X1: size, Y1: size });
}
const DOME = (x, y) => 2 - 0.35 * ((x - 1.5) ** 2 + (y - 1.5) ** 2);
/** a way over it in very many points */
const way = (drop, R, xy, n = 1500) => Array.from({ length: n + 1 }, (_v, i) => { const [x, y] = xy(i / n); return [x, y, drop(x, y, R).z]; });
/** all along the pieces: visit(x, y, z) */
function along(from, pieces, visit) {
  let [x, y, z] = from;
  for (const p of pieces) {
    const l = p.r ? Math.abs(p.sw) * p.r : Math.hypot(p.x - x, p.y - y), n = Math.max(1, Math.ceil(l / 0.003));
    for (let i = 1; i <= n; i++) { const t = i / n, a = p.r && p.a0 + p.sw * t; visit(p.r ? p.cx + p.r * Math.cos(a) : x + (p.x - x) * t, p.r ? p.cy + p.r * Math.sin(a) : y + (p.y - y) * t, z + (p.z - z) * t); }
    [x, y, z] = [p.x, p.y, p.z];
  }
}

test('a way over a dome is said in few pieces, none deeper in it or higher over it than its band', () => {
  const R = 0.125, drop = sheet(DOME, 3, 150, 1e-4), band = bandOf(R, CUSP);
  for (const xy of [(t) => [0.3 + 2.4 * t, 1.1], (t) => [0.4 + 2 * t, 0.5 + 1.7 * t], (t) => [1.5 + Math.cos(5 * t), 1.5 + Math.sin(5 * t)]]) {
    const pts = way(drop, R, xy), few = piecesOf(pts, { drop, R, low: -9, ...band }), was = tidy(pts, 1.5e-4);
    assert.ok(few.length < 0.6 * was.length, `${few.length} pieces for ${was.length} points`);
    assert.deepEqual([few.at(-1).x, few.at(-1).y, few.at(-1).z], pts.at(-1));
    assert.ok(few.every((p) => p.sure));
    along(pts[0], few, (x, y, z) => {
      const d = drop(x, y, R);
      // (a hair more between the places that are looked at)
      assert.ok((d.z - z) * d.nz < band.deep + 1.5e-4, `${d.z - z} deep`);
      assert.ok((z - d.z) * d.nz < band.high + 1.5e-4, `${z - d.z} high`);
    });
  }
});

test('round a steep wall it goes in arcs that climb', () => {
  // the outside of a cone, 80 degrees steep, on a way that goes up as it goes round
  const R = 0.1, m = 5.67, nz = 1 / Math.hypot(1, m), drop = (x, y, r) => { const l = Math.hypot(x - 1.5, y - 1.5), k = m * nz / l; return { z: (1 - l + r * m * nz) * m + r * nz - r, nz, nx: (x - 1.5) * k, ny: (y - 1.5) * k }; };
  const pts = way(drop, R, (t) => [1.5 + (1 - 0.02 * t) * Math.cos(4 * t), 1.5 + (1 - 0.02 * t) * Math.sin(4 * t)], 800), few = piecesOf(pts, { drop, R, low: -9, ...bandOf(R, CUSP) }), arcs = few.filter((p) => p.r);
  assert.ok(arcs.length >= 3, `${arcs.length} arcs of ${few.length}`);
  assert.ok(arcs.every((p) => Math.abs(p.r - 0.99) < 0.05 && p.sw > 0.15 && p.z > pts[0][2]));
  assert.ok(few.length < 20, `${few.length}`);
  along(pts[0], few, (x, y, z) => assert.ok(Math.abs(z - drop(x, y, R).z) * nz < 4e-4));
});

test('at the foot of a steep wall it is no deeper in the floor than on the wall', () => {
  // the floor falls and rises along the way, and the wall beside it is 80 degrees steep: the ball touches both
  const R = 0.1, floor = (y) => 0.004 * Math.cos(9 * y), drop = sheet((x, y) => floor(y) + Math.max(0, x - 1.5) * 5.67, 3, 150), foot = 1.5 - R * Math.tan((40 * Math.PI) / 180);
  for (const off of [-2e-4, 0, 1e-4, 3e-4, 6e-4]) {
    const pts = way(drop, R, (t) => [foot + off, 0.4 + 2.2 * t]);
    along(pts[0], piecesOf(pts, { drop, R, low: -9, ...bandOf(R, CUSP) }), (x, y, z) => assert.ok(z > drop(x, y, R - 5.5e-4).z - 5.5e-4, `${off}: ${(drop(x, y, R).z - z).toFixed(5)} down at ${y.toFixed(3)}`));
  }
});

test('what stands between two points is never cut through', () => {
  // a thin rib that a way of few points would go through: the points say it, the pieces keep to it
  const R = 0.06, drop = sheet((x) => (Math.abs(x - 1.5) < 0.03 ? 0.3 : 0), 3, 300), pts = way(drop, R, (t) => [1 + t, 1.5], 400);
  const few = piecesOf(pts, { drop, R, low: -9, ...linkBand });
  let deep = 0, high = 0;
  along(pts[0], few, (x, y, z) => { deep = Math.max(deep, drop(x, y, R - 7e-4).z - 15e-4 - z); high = Math.max(high, z); });
  assert.ok(deep <= 0, `${deep}`);
  assert.ok(high > 0.29);
});

test('a pass round a dome: fewer moves with the ridge known, the same metal gone, and never in the part', () => {
  const R = 0.125, drop = sheet(DOME, 3, 150, 1e-4), nx = 300, g = { X0: 0, Y0: 0, cx: 0.01, cy: 0.01, cell: 0.01, nx, ny: nx };
  const passes = Array.from({ length: 6 }, (_v, k) => ({ level: k, closed: true, pts: tidy(way(drop, R, (t) => [1.5 + (0.6 + 0.03 * k) * Math.cos(2 * Math.PI * t), 1.5 + (0.6 + 0.03 * k) * Math.sin(2 * Math.PI * t)], 600), 1.5e-4) }));
  const run = (cusp) => { const metal = new Float32Array(nx * nx).fill(2.02), m = { ...g, metal, most: metal.slice(), part: new Float32Array(nx * nx) }; return { m, moves: surfacePath(passes, m, { R, deep: 0.1, edge: Infinity, clear: 2.2, ramp: 0.05, drop, ok: () => true, low: 0, cusp }) }; };
  const [few, all] = [run(CUSP), run(0)];
  assert.ok(few.moves.length < 0.6 * all.moves.length, `${few.moves.length} for ${all.moves.length}`);
  let off = 0;
  few.m.metal.forEach((z, i) => { const r = Math.hypot((i % nx + 0.5) * 0.01 - 1.5, (Math.floor(i / nx) + 0.5) * 0.01 - 1.5); if (r > 0.6 && r < 0.75) off = Math.max(off, Math.abs(z - all.m.metal[i])); });
  assert.ok(off < 9e-4, `${off}`);
});

test('beside a steep side the layers over a pass keep their points too: a hair off them would be in the part', () => {
  // round a cone, 80 degrees steep, as deep in it as the measured part allows, with thin layers over it
  const R = 0.1, m = 5.67, nz = 1 / Math.hypot(1, m), nx = 300;
  const drop = (x, y, r) => { const l = Math.hypot(x - 1.5, y - 1.5), k = m * nz / l; return { z: (1 - l + r * m * nz) * m + r * nz - r, nz, nx: (x - 1.5) * k, ny: (y - 1.5) * k }; };
  const pts = Array.from({ length: 401 }, (_v, i) => { const a = 2 * Math.PI * (i % 400) / 400, x = 1.5 + 0.9 * Math.cos(a), y = 1.5 + 0.9 * Math.sin(a); return [x, y, drop(x, y, R).z - 4e-4 / nz + 0.01 * nz * Math.sin(3 * a) ** 2]; });
  const metal = new Float32Array(nx * nx).fill(pts[0][2] + 0.03), g = { X0: 0, Y0: 0, cx: 0.01, cy: 0.01, cell: 0.01, nx, ny: nx, metal, most: metal.slice(), part: new Float32Array(nx * nx) };
  const moves = surfacePath([{ level: 0, closed: true, pts }], g, { R, deep: 0.1, edge: 0.002, clear: 3, ramp: 0.05, drop, ok: () => true, low: -9, cusp: CUSP });
  assert.ok(moves.length > 100);
});

test('a small ball goes back only where the bigger one stood off, not where a steep side moves it up a little', () => {
  // a plain steep side, hardly rough: the bigger ball lies on it everywhere
  const drop = sheet((x) => 4 * Math.max(0, x - 1), 3, 200, 1e-4), side = Array.from({ length: 200 }, (_v, i) => { const y = 0.5 + i / 100, x = 1.3 - 0.0787 * 0.97; return [x, y, drop(x, y, 0.0787).z]; });
  assert.equal(afterBall([{ pts: side, closed: false, level: 0 }], drop, 0.0787, 0.197, -9).length, 0);
  // the bottom of a V, where it can't get in
  const vee = sheet((x) => Math.abs(x - 1.5), 3, 200), low = Array.from({ length: 200 }, (_v, i) => { const y = 0.5 + i / 100; return [1.5, y, vee(1.5, y, 0.05).z]; });
  assert.equal(afterBall([{ pts: low, closed: false, level: 0 }], vee, 0.05, 0.2, -9).length, 1);
});

/** the places a program goes to, from its text */
function places(text) {
  let [g, x, y, z] = [0, 0, 0, 0];
  const out = [];
  for (const l of text.replace(/\([^)]*\)/g, '').split('\n')) {
    const w = Object.fromEntries([...l.matchAll(/([A-Z])(-?\d*\.?\d+)/g)].map((m) => [m[1], +m[2]]));
    if (/^o\d/.test(l) || /G43/.test(l)) continue;
    if (w.G !== undefined && w.G < 4) g = w.G;
    if (!['X', 'Y', 'Z'].some((k) => k in w)) continue;
    [x, y, z] = [w.X ?? x, w.Y ?? y, w.Z ?? z];
    out.push([g, x, y, z, w.I ?? null, w.J ?? null].join());
  }
  return out;
}
const tool = { tool: 9, diameter: 0.25, comment: '1/4 ball end mill' };
const planOf = (path) => ({ errors: [], clear: 0.1, handTaps: [], cuts: [{ kind: 'surface', title: 'BALL MILL 1 CURVED FACE', tool, rpm: 3000, feed: 20, at: [{ x: 1, y: 1, from: 0.1, z: -0.5, path }] }] });
const INFO = { name: 'LONG', setup: 'top', origin: 'corner', mm: false, coolant: '' };

test('a long way over a face is written short, a short one in full, and both say the same places', () => {
  const path = [{ g: 0, x: 1, y: 1 }, { g: 1, z: -0.5, f: 'down' }, ...Array.from({ length: 300 }, (_v, i) => ({ g: 1, x: 1 + i / 100, y: 1 + (i % 7 ? 0 : 0.01), z: -0.5 - i / 1000, f: 'cut' })), { g: 3, x: 4.09, y: 1, z: -0.7, cx: 4.04, cy: 1, f: 'cut' }, { g: 1, x: 4.2, y: 1, f: 'cut' }, { g: 0, z: 0.1 }];
  const long = writeGcode(planOf(path), INFO), full = path.length > 200 && writeGcode({ ...planOf(path), cuts: [{ ...planOf(path).cuts[0], kind: 'walls' }] }, INFO);
  assert.ok(long.length < 0.8 * full.length, `${long.length} letters for ${full.length}`);
  assert.match(long, /\nX1\.02Z-\.502\nX1\.03Z-\.503\n/);
  assert.match(full, /\nG1 X1\.02 Y1 Z-0\.502\nG1 X1\.03 Y1 Z-0\.503\n/);
  assert.deepEqual(places(long), places(full));
  assert.match(long, /\nG3X4\.09Y1Z-\.7I/);                       // an arc says what it is, and so does what comes after it
  assert.match(long, /I-?\.05J0\nG1X4\.2/);
  const short = writeGcode(planOf(path.slice(0, 40)), INFO);
  assert.match(short, /\nG1 X1\.02 Y1 Z-0\.502\n/);
});

test('a program of very many letters is written short all through', () => {
  const wall = (n) => ({ ...planOf([]).cuts[0], kind: 'walls', title: 'WALLS OF POCKET', at: [{ x: 1, y: 1, from: 0.1, z: -0.5, path: [{ g: 1, z: -0.5, f: 'down' }, ...Array.from({ length: n }, (_v, i) => ({ g: 1, x: 1 + (i % 1000) / 1000, y: 1 + (i % 7) / 100, f: 'cut' }))] }] });
  const plan = (n) => ({ ...planOf([]), cuts: [wall(n)] }), few = writeGcode(plan(1000), INFO), many = writeGcode(plan(300000), INFO);
  assert.match(few, /\nG1 X1\.002 Y1\.02\n/);
  assert.match(many, /\nX1\.002Y1\.02\n/);
});

test('a part of curved faces: its program is as good as before and shorter', () => {
  const part = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_curves.json', import.meta.url), 'utf8')), made = makeProgram(part, { tools: TOOLS, partial: true, few: false });
  assert.ok(made.ok, made.errors.join());
  assert.ok(made.cuts.some((c) => /^BALL MILL/.test(c.title)));
  assert.ok(!made.warnings.some((w) => /touched the part|worked out/.test(w)), made.warnings.join());
  // every number can be read again: no word twice in a line, none without its number
  for (const l of made.program.split('\n')) if (/^[GXYZ]/.test(l) && !/^G(17|20|21|54|64)/.test(l) && !/G43/.test(l)) assert.match(l, /^(?:[GXYZIJF] ?-?(?:\d+\.?\d*|\.\d+) ?|M\d+ ?|P[\d.]+)+$/);
});
