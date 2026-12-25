// A part is drawn with flat pieces, and a wall with a big round is not where they are (simulator/compare/round_walls.js): a cut along the true round is right, and one that really goes into the part is
// still found. tests/test-data/parts/part_bow.json is examples/parts/drawer_pull.py as built, its program the one of the list of examples, looked at over the cells that the page has.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lookAll, saysOf } from '../../helpers/held_by_all.mjs';
import { served } from '../../helpers/served_moves.mjs';
import { roundWalls, trueWalls } from '../../../simulator/compare/round_walls.js';
import { compareHeights, outsideCells, asideOf } from '../../../planner/part_geom.js';
import { stationsOf } from '../../../planner/read-program/whole_view.js';

const R = 4, HALF = 0.7;          // a wall 1.4 wide of a round of 4
/** the wall in n flat pieces, metal at +Y of it when hollow (its middle is at -Y), else at -Y. Its ends lie at y = 0 */
function wall(hollow, n = 4) {
  const w = Math.asin(HALF / R), y0 = R * Math.cos(w), at = (k) => { const a = -w + 2 * w * k / n; return [R * Math.sin(a), R * Math.cos(a) - y0]; }, mesh = [], index = [];
  for (let k = 0; k <= n; k++) for (const z of [0, -1]) mesh.push(...at(k), z, 0, 0, 0, 0);
  for (let k = 0; k < n; k++) { const [a, b, c, d] = [2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 3]; index.push(...(hollow ? [a, b, c, c, b, d] : [a, c, b, c, d, b])); }
  return { at, y0, off: R * (1 - Math.cos(w / n)), placed: { mesh: new Float32Array(mesh), index: new Uint32Array(index), faces: [{ type: 'CYLINDER', v: 2 * n + 2, t: 2 * n }] } };
}
/** the heights of the part as drawn, or as it is, with the wall moved by so much towards +Y; true: along the round */
function heights({ at }, hollow, { lo, span, w, h }, round, by = 0, n = 4) {
  const z = new Float32Array(w * h), y0 = R * Math.cos(Math.asin(HALF / R));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = lo[0] + (i + 0.5) / w * span[0], y = lo[1] + (j + 0.5) / h * span[1];
    let k = 0; while (k < n - 1 && at(k + 1)[0] < x) k += 1;
    const [a, b] = [at(k), at(k + 1)], edge = (round ? Math.sqrt(R * R - x * x) - y0 : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])) + by;
    z[j * w + i] = (y > edge) === hollow ? 0 : -1;
  }
  return z;
}
const GRID = { lo: [-0.69, -0.1], span: [1.38, 0.3], w: 400, h: 400 };

test('how far a round wall is from its flat pieces is known from how it turns, to which side too', () => {
  for (const hollow of [true, false]) {
    const q = wall(hollow), list = roundWalls(q.placed);
    assert.equal(list.length, 4);
    for (const s of list) assert.ok(Math.abs(s.off - (hollow ? 1 : -1) * q.off) < 1e-5, `${s.off} ${q.off}`);
  }
  // flat walls, and the corners between them, are where they are drawn
  const box = wall(true); box.placed = { ...box.placed, mesh: box.placed.mesh.slice(), faces: [{ type: 'PLANE', v: 10, t: 8 }] };
  assert.deepEqual(roundWalls(box.placed), []);
});
test('a cut along the true round is right on both kinds of wall, one along the flat pieces is too, and 0.006 in further in is too deep', () => {
  for (const hollow of [true, false]) {
    const q = wall(hollow, 4), part = heights(q, hollow, GRID, false), { lo, span, w, h } = GRID, none = new Uint8Array(w * h);
    const judge = (stock, known) => { const floors = new Float32Array(w * h).fill(Infinity), tops = known ? trueWalls(q.placed, { ...GRID, z: part }, floors, asideOf(span, w, h)) : null; return compareHeights({ stock, part, outside: none, floors, tops, w, h, lo, span, bottom: -1, tol: 0.005 }); };
    const true1 = heights(q, hollow, GRID, true), into = hollow ? 1 : -1;
    const was = judge(true1, false);
    assert.ok(hollow ? was.gouge > 0.9 : was.left > 0.9, 'without it there is a false alarm');
    for (const stock of [true1, part]) { const r = judge(stock, true); assert.deepEqual([r.gouge, r.left], [0, 0]); }
    assert.ok(judge(heights(q, hollow, GRID, true, 0.006 * into), true).gouge > 0.9);
    assert.ok(judge(heights(q, hollow, GRID, true, -0.006 * into), true).left > 0.9);
  }
});

const at = (f) => fileNamed(`drawer_pull.${f}`), json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3] }));
const program = fs.readFileSync(at('ngc'), 'utf8'), whole = json(at('cad.json')).part_cuts.whole, moves = served(program, Object.fromEntries(TOOLS.map((t) => [t.tool, t.diameter])));
const says = (segments) => saysOf(lookAll({ part: json(new URL('../../test-data/parts/part_bow.json', import.meta.url)), tools: TOOLS, program, whole, segments, cells: 'page' }), whole.check);
/** the cuts of one tool in one holding, somewhere else */
function moved(n, tool, v) {
  const { segments } = moves.result, s = stationsOf({ gcode: program, result: { segments } }, whole).find((q) => q.h.n === n), by = (p) => p.map((q, a) => q + v[a]);
  return segments.map((q, i) => (i < s.from || i >= s.to || q.tool !== tool || q.type === 'rapid' ? q : { ...q, start: by(q.start), end: by(q.end), ...(q.points ? { points: q.points.map(by) } : {}), ...(q.arc ? { arc: [q.arc[0] + v[0], q.arc[1] + v[1], q.arc[2]] } : {}) }));
}
test('the drawer pull: nothing is too deep under its bow', { skip: !moves }, () => {
  const q = says(moves.result.segments);
  assert.deepEqual([q.card, q.whole], ['All of it is made', 'The whole piece, after all 3 holdings: all of it is made, nothing is too deep']);
});
test('the same program made wrong on purpose, in every holding: too deep', { skip: !moves }, () => {
  for (const [n, tool, v] of [[1, 7, [0, 0.006, 0]], [1, 31, [0, 0, -0.02]], [2, 182, [0, 0, -10 / 25.4]], [3, 465, [0, 0, -0.06]]]) {
    const q = says(moved(n, tool, v));
    assert.equal(q.card, 'cuts too deep', `${n} T${tool} ${v}`);
    assert.match(q.holdings[n - 1], /too deep \(red\)/);
  }
});
