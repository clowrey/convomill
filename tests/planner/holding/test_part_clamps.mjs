// Clamps on the block (planner/holding/part_clamps.js): where they are put, what is said and left out because of them, that no cutter of either kind of
// program comes near one, their lines in the part's Python, and the look at a finished program that finds the ones that do.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram, makeAll } from '../../../planner/part_make.js';
import { placeClamps, clampOn, boxOf, holdingOf, clampsAt, clampsBack, withClamps, withoutClamps, clampWords, clampHits, hitWords, stickOut, clampsAgain, scriptWith } from '../../../planner/holding/part_clamps.js';
import { placePart } from '../../../planner/part_geom.js';
import { stepScript, undressed, dressed, blockWith } from '../../../planner/read-files/step_design.js';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const TABLE = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [9, 2, '2 in face mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [31, 0.25, '[DRILL 118] 1/4 drill'], [32, 0.266, '[DRILL 118] 17/64 drill'], [33, 0.332, '[DRILL 118] Q drill'], [34, 0.3543, '[DRILL 118] 9 mm drill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const K = 1 / 25.4, D = new Map(TABLE.map((t) => [t.tool, t.diameter])), SIZE = [1, 1.5, 0.75];

/** G-code as moves in inches: [{type, tool, start, end, line}], arcs in short pieces */
function segments(gcode) {
  const out = [];
  let [p, g, k, tool, skip] = [[0, 0, 5], 0, 1, 0, false];
  gcode.split('\n').forEach((raw, line) => {
    const s = raw.replace(/\([^)]*\)/g, ''), w = {};
    if (/^o\d+ if/.test(s)) { skip = p[2] >= 1; return; }
    if (/^o\d+ else/.test(s)) { skip = !skip; return; }
    if (/^o\d+ endif/.test(s)) { skip = false; return; }
    if (skip) return;
    for (const [, a, v] of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else if (a === 'G' && +v === 21) k = K; else w[a] = +v; }
    if (w.T) tool = w.T;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) return;
    const to = ['X', 'Y', 'Z'].map((a, i) => (w[a] === undefined ? p[i] : w[a] * k)), put = (q) => { out.push({ type: g ? 'feed' : 'rapid', tool, start: p, end: q, line }); p = q; };
    if (g < 2) { put(to); return; }
    const c = [p[0] + (w.I || 0) * k, p[1] + (w.J || 0) * k], r = Math.hypot(p[0] - c[0], p[1] - c[1]), a = Math.atan2(p[1] - c[1], p[0] - c[0]), z = p[2];
    let t = Math.atan2(to[1] - c[1], to[0] - c[0]) - a;
    if (g === 3) while (t < 1e-6) t += 2 * Math.PI; else while (t > -1e-6) t -= 2 * Math.PI;
    const n = Math.max(4, Math.ceil(Math.abs(t) * r / 0.05));
    for (let i = 1; i <= n; i++) put([c[0] + r * Math.cos(a + t * i / n), c[1] + r * Math.sin(a + t * i / n), z + (to[2] - z) * i / n]);
  });
  return out;
}
/** how near the cutters come to the clamps, lower than their tops, and how close over them they pass */
function nearest(moves, clamps) {
  let [gap, over] = [9, 9];
  for (const s of moves) for (const c of clamps) {
    const n = Math.max(1, Math.ceil(Math.hypot(...s.end.map((v, i) => v - s.start[i])) / 0.02)), b = boxOf(c), top = c.z + c.h;
    for (let i = 0; i <= n; i++) {
      const [x, y, z] = s.start.map((v, a) => v + (s.end[a] - v) * i / n), d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1)) - (D.get(s.tool) || 0) / 2;
      if (z < top - 1e-6) gap = Math.min(gap, d); else if (d < 0) over = Math.min(over, z - top);
    }
  }
  return { gap, over };
}
const okay = (made) => { const r = nearest(segments(made.program), made.clamps); assert.ok(r.gap > 0.098 && r.over > 0.098, JSON.stringify(r)); };
const bounds = (x, y, z) => ({ min: [0, 0, -z], max: [x, y, 0] }), around = (part, m, up = 0) => ({ min: [part.min[0] - m[0], part.min[1] - m[1], part.min[2]], max: [part.max[0] + m[0], part.max[1] + m[1], part.max[2] + up] });

test('they go on the rim: two for a small block, on both ends, four or more for a big one', () => {
  const small = bounds(4, 2, 0.5), r = placeClamps({ block: around(small, [1.5, 0.1]), part: small, size: SIZE });
  assert.deepEqual(r.list.map((c) => [c.x, c.y, c.w, c.d]), [[-1.75, 1, 1.5, 1], [5.75, 1, 1.5, 1]]);
  const big = bounds(9, 6, 0.5), four = placeClamps({ block: around(big, [1.5, 1.5]), part: big, size: SIZE }).list;
  assert.equal(four.length, 4);
  assert.deepEqual(new Set(four.map((c) => (c.w > c.d ? (c.x < 0 ? 'left' : 'right') : c.y < 0 ? 'front' : 'back'))).size, 4);
  const long = bounds(24, 4, 0.5), many = placeClamps({ block: around(long, [1.5, 1.5]), part: long, size: SIZE }).list;
  assert.ok(many.length >= 6, String(many.length));
  // all of them far enough from the slot round the part, with some of each on the block, and on a grid that can be measured
  for (const [part, list] of [[small, r.list], [big, four], [long, many]]) for (const c of list) {
    const b = boxOf(c);
    assert.ok(Math.hypot(Math.max(part.min[0] - b.x1, 0, b.x0 - part.max[0]), Math.max(part.min[1] - b.y1, 0, b.y0 - part.max[1])) >= 0.85 - 1e-9, JSON.stringify(c));
    assert.ok(Math.abs(c.x * 20 - Math.round(c.x * 20)) < 1e-6 && Math.abs(c.y * 20 - Math.round(c.y * 20)) < 1e-6, JSON.stringify(c));
  }
  // only at both ends of a long bar: two on each
  assert.equal(placeClamps({ block: around(big, [1.5, 0.1]), part: big, size: SIZE }).list.length, 4);
});

test('a rim that is too narrow: how big the block has to be, and with that size they fit', () => {
  const part = bounds(4, 2, 0.5), r = placeClamps({ block: around(part, [0.125, 0.125]), part, size: SIZE });
  assert.equal(r.list, null);
  assert.deepEqual(r.need.map((v) => +v.toFixed(3)), [6.7, 2.25]);
  assert.equal(placeClamps({ block: around(part, [(r.need[0] - 4) / 2, 0.125]), part, size: SIZE }).list.length, 2);
  // the next size that is sold, or can be sawn
  assert.deepEqual(blockWith('part', [4, 2, 0.5], 'inch', r.need), [6.75, 2.25, 0.5]);
  assert.deepEqual(blockWith('bar', [4, 2, 0.5], 'inch', [6.7, 4.7]), [6.75, 5, 0.625]);
  assert.deepEqual(blockWith('bar', [100, 50, 12], 'mm', [168.6, 57]), [169, 60, 15]);
});

test('a program with clamps: put by itself, round them with both kinds of program, and with their places in it', () => {
  const part = FIXTURE('part_pads'), b = { min: [0, 0, -1], max: [5, 2, 0] };
  for (const out of ['ngc', 'dp']) {
    const made = makeProgram(part, { tools: TABLE, out, block: around(b, [1.5, 1.5], 0.1), clamps: { size: SIZE, at: null } });
    assert.deepEqual([made.ok, made.errors, made.clamps.length], [true, [], 4], out);
    assert.match(made.program, out === 'dp' ? /\(T\)4 CLAMPS UNDER 0\.75 IN HIGH AT X[-\d.]+ Y[-\d.]+, X[-\d.]+ Y[-\d.]+,\$\nN\d+\(T\)X/ : /\n\(4 CLAMPS UNDER 0\.75 IN HIGH AT X[-\d.]+ Y[-\d.]+, X[-\d.]+ Y[-\d.]+, X[-\d.]+ Y[-\d.]+, X[-\d.]+ Y[-\d.]+\)\n/);
    // a face mill would take all of the block: an end mill goes round between them
    assert.equal(made.cuts.find((c) => /^FACE/.test(c.title)).tool, 7);
    if (out === 'ngc') okay(made);
  }
  const no = makeProgram(part, { tools: TABLE, block: around(b, [0.1, 0.1]), clamps: { size: SIZE, at: null } });
  assert.match(no.errors.join(), /^The rim round the part is too narrow for clamps\. The block has to be [\d.]+ × [\d.]+ in or more$/);
  assert.ok(no.need[0] > 6);
});

test('what a clamp is in the way of is left out and named with its place, and all the rest is made', () => {
  const part = FIXTURE('part_pads'), b = { min: [0, 0, -1], max: [5, 2, 0] }, block = around(b, [1.5, 1.5]), all = makeProgram(part, { tools: TABLE, block });
  const at = (x, y) => makeProgram(part, { tools: TABLE, block, clamps: { size: SIZE, at: [[x, y], [-1.75, 1]] } });
  // in the slot round the part
  const slot = at(2.5, -0.75);
  assert.deepEqual([slot.ok, slot.errors], [true, []]);
  assert.match(slot.warnings.join('\n'), /The way round the part is not cut: the clamp at X2\.5 Y-0\.75 stands in it/);
  assert.ok(slot.cuts.length > 0 && slot.cuts.length < all.cuts.length && !slot.cuts.some((c) => /OUTLINE/.test(c.title)));
  okay(slot);
  // and with nothing else to do that is the reason
  const block1 = JSON.parse(JSON.stringify(part));
  block1.holding = [];
  const top = makeProgram(part, { tools: TABLE, block: around(b, [0, 0], 0.1), clamps: { size: [1, 1.5, 0.5], at: [[-0.25, 1], [5.25, 1]] } });
  assert.match(top.warnings.join('\n'), /The top stays as it is, as the clamp at X(?:-0\.25|5\.25) Y1 stands on it/);
  okay(top);
});

test('holes under a clamp, and beside one, are not drilled; the others are', () => {
  const part = FIXTURE('part_screws'), made = makeProgram(part, { tools: TABLE, partial: true }), k = part.units === 'mm' ? K : 1, own = part.bounds, size = [0, 1].map((a) => (own.max[a] - own.min[a]) * k);
  assert.ok(made.ok, made.errors.join());
  const points = (m) => { const out = new Set(); for (const s of segments(m.program)) if (s.type === 'feed' && s.start[0] === s.end[0] && s.start[1] === s.end[1] && s.end[2] < s.start[2]) out.add(`${s.end[0].toFixed(3)} ${s.end[1].toFixed(3)}`); return [...out].map((p) => p.split(' ').map(Number)); };
  const holes = points(made);
  assert.ok(holes.length > 1);
  const [x, y] = holes[0], held = makeProgram(part, { tools: TABLE, partial: true, clamps: { size: [0.5, 0.6, 0.5], at: [[x, y]] } });
  assert.ok(held.ok, held.errors.join());
  assert.match(held.warnings.join('\n'), /Not made: the .* at X[-\d.]+ Y[-\d.]+, as the clamp at X[-\d.]+ Y[-\d.]+ is over it or too near/);
  assert.ok(!points(held).some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.1), JSON.stringify([size, [x, y], points(held), held.warnings]));
  okay(held);
});

test('several out of one plate: the clamps go on its rim, which grows for them', () => {
  const part = FIXTURE('part_pads'), way = { way: 'plate', nx: 2, ny: 2 }, bare = makeProgram(part, { tools: TABLE, copies: way }), made = makeProgram(part, { tools: TABLE, copies: way, clamps: { size: SIZE, at: null } });
  assert.deepEqual([made.ok, made.errors], [true, []]);
  const wide = (m) => [0, 1].map((a) => m.block.max[a] - m.block.min[a]);
  assert.ok(wide(made).some((v, a) => v > wide(bare)[a] + 0.5), JSON.stringify([wide(made), wide(bare)]));
  assert.ok(made.clamps.length >= 4);
  okay(made);
  // where somebody has put them they stay, when that is out of the way, and else they go where there is room
  const first = made.clamps.map((c) => [c.x, c.y]), again = makeProgram(part, { tools: TABLE, copies: way, clamps: { size: SIZE, at: first } }), moved = makeProgram(part, { tools: TABLE, copies: way, clamps: { size: SIZE, at: [[5, 2.5], [-0.5, 1]] } });
  assert.deepEqual(again.clamps.map((c) => [c.x, c.y].map((v) => +v.toFixed(4))), first.map((p) => p.map((v) => +v.toFixed(4))));
  assert.match(moved.warnings.join('\n'), /The clamps are put on the rim of the plate/);
  okay(moved);
  // asked for with a program for one part in hand: they are in its Python, and go to the rim of the plate
  const { min, max } = part.bounds, one = { min: [min[0] - 1.5, min[1] - 0.1, min[2]], max: [max[0] + 1.5, max[1] + 0.1, max[2]] }, single = makeProgram(part, { tools: TABLE, block: one, clamps: { size: SIZE, at: null } });
  const held = { ...part, holding: holdingOf(single.clamps, part, part.setups[0]) }, plate = makeProgram(held, { tools: TABLE, copies: way });
  assert.deepEqual([single.ok, plate.ok, plate.clamps.length >= 4], [true, true, true]);
  okay(plate);
  // a plate that is typed and too small
  assert.match(makeProgram(part, { tools: TABLE, copies: { ...way, given: true }, block: { min: [0, 0, -1], max: [11.9, 6, 0] }, clamps: { size: SIZE, at: null } }).errors.join(), /rim of the plate is too narrow for clamps|fit in this block/);
});

test('another side has none of them', () => {
  const { part } = FIXTURE('part_sides').under_and_front, { min, max } = placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds, made = makeAll({ ...part, holding: [] }, { tools: [...TABLE, { tool: 40, diameter: 0.25, comment: '1/4-20 tap' }, { tool: 41, diameter: 0.201, comment: '[DRILL 118] #7 drill' }], partial: true, block: { min: [min[0] - 1.5, min[1] - 1.5, min[2]], max: [max[0] + 1.5, max[1] + 1.5, max[2]] }, clamps: { size: SIZE, at: null } });
  assert.ok(made.programs.length > 1, JSON.stringify(made.programs.map((p) => [p.side, p.errors])));
  assert.deepEqual(made.programs.map((p) => (p.clamps || []).length > 0), made.programs.map((_p, i) => !i));
});

test('their lines in the part\'s Python, and back', () => {
  const list = [clampOn(-1, 2, SIZE, { min: [0, 0, -1], max: [8, 5, 0] }), clampOn(4, 5.5, SIZE, { min: [0, 0, -1], max: [8, 5, 0] })], res = { units: 'mm', bounds: { min: [10, 20, 0], max: [150, 100, 25.4] }, holding: [] };
  const script = stepScript({ name: 'a.step', units: 'mm', origin: [-25.4, -20, 25.4], broken: '0.3' }), setup = { name: 'top', face: '+Z', origin: [-25.4, -20, 25.4] };
  const said = withClamps(script, list, res, setup);
  assert.match(said, /\nsetup\("top", origin=\(-25\.4, -20, 25\.4\)\)\nclamp\(at=\(-50\.8, 30\.8, 25\.4\), size=\(38\.1, 25\.4, 19\.05\)\) +# X-25\.4 Y50\.8\nclamp\(at=\(76\.2, 119\.7, 25\.4\), size=\(25\.4, 38\.1, 19\.05\)\) +# X101\.6 Y139\.7\n$/);
  assert.deepEqual(clampsBack(said), { size: [25.4, 38.1, 19.05], list: [{ x: -25.4, y: 50.8 }, { x: 101.6, y: 139.7 }], moved: true });
  assert.equal(withoutClamps(said), script);
  // with the zero at the part's own corner the lines say it as well; a line that somebody has changed is no longer ours
  const corner = said.replace(/origin=\([^)]*\)/, 'origin="corner"');
  assert.deepEqual(clampsBack(corner), clampsBack(said));
  assert.equal(clampsBack(corner.replace('at=(76.2', 'at=(80')), null);
  const bare = undressed(said);
  assert.deepEqual([bare.clamps.list.length, bare.broken, bare.grip], [2, '0.3', 0]);
  assert.equal(withoutClamps(withClamps(dressed(bare.script, bare), list, res, setup)), script);
  // other ones take their place, a vise stays, and what stands under another setup() is not touched
  const two = `${said}setup("back", "-Z", origin="corner")\nclamp(at=(1, 2, 3), size=(1, 1, 1))\n`, one = withClamps(two, list.slice(0, 1), res, setup);
  assert.equal((one.match(/^clamp/gm) || []).length, 2);
  assert.match(one, /size=\(38\.1, 25\.4, 19\.05\)\) +# X-25\.4 Y50\.8\nsetup\("back"/);
  assert.equal(withClamps('part = Box(1, 1, 1)\n', list, res, setup), null);
  // what mill.py makes of such a line is the same clamp again; from another side as well
  for (const s of [setup, { name: 'top', face: '-Y', origin: 'corner' }]) {
    const back = clampsAt({ ...res, holding: withClampsHolding(list, res, s) }, s);
    back.forEach((c, i) => ['x', 'y', 'z', 'w', 'd', 'h'].forEach((q) => assert.ok(Math.abs(c[q] - list[i][q]) < 1e-3, `${s.face} ${q}`)));
  }
});
/** the lines, as mill.py's clamp() keeps them */
function withClampsHolding(list, res, setup) {
  const text = withClamps(`setup("${setup.name}")\n`, list, res, setup);
  return [...text.matchAll(/^clamp\(at=\(([^)]*)\), size=\(([^)]*)\)\)/gm)].map(([, a, s]) => ({ kind: 'clamp', setup: setup.name, at: a.split(',').map(Number), size: s.split(',').map(Number) }));
}

test('made again: the same block keeps them, another one gets them anew', () => {
  const res = { units: 'inch', bounds: { min: [0, 0, -1], max: [5, 2, 0] }, holding: [{ kind: 'clamp', setup: 'top', at: [-0.5, 1, 0], size: [1.5, 1, 0.75] }] }, setup = { name: 'top', face: '+Z', origin: 'model' }, stock = { min: [-1, 0, -1], max: [6, 2, 0] };
  assert.deepEqual(clampsAgain(res, setup, stock, true), {});
  assert.deepEqual(clampsAgain(res, setup, stock, false), { clamps: { size: [1, 1.5, 0.75], at: null } });
  assert.deepEqual(clampsAgain({ ...res, holding: [] }, setup, stock, false), {});
  // a thicker plate: they would stand in the metal
  assert.ok(clampsAgain(res, setup, { max: [0, 0, 0.25] }, true).clamps);
  const script = 'part = Box(5, 2, 1)\nsetup("top")\nclamp(at=(-0.5, 1, 0), size=(1.5, 1, 0.75))\n';
  assert.equal(scriptWith(script, { clamps: clampsAt(res, setup) }, res, setup), script);
  assert.match(scriptWith(script, { clamps: [{ x: 6, y: 1, z: 0, w: 1.5, d: 1, h: 0.75 }] }, res, setup), /setup\("top"\)\nclamp\(at=\(6, 1, 0\), size=\(1\.5, 1, 0\.75\)\) +# X6 Y1\n$/);
});

test('a finished program that runs into a clamp is found, whoever wrote it', () => {
  const clamp = { x: 2, y: 1, z: 0, w: 1, d: 1.5, h: 0.75 }, r = (n) => ({ 7: 0.25, 8: 0.5 }[n]), move = (tool, start, end) => ({ type: 'feed', tool, start, end, line: 5 }), hit = (...s) => clampHits(s, [clamp], r);
  assert.deepEqual(hit(move(7, [0, 0, -0.1], [0, 5, -0.1]), move(7, [1.2, -3, 0.2], [1.2, 5, 0.2])), []);
  const [h] = hit(move(7, [0, 1, 0.5], [5, 1, 0.5]));
  assert.deepEqual([h.tool, h.line, hitWords([h]), hitWords([h, h], true)], [7, 5, 'T7 runs into the clamp at X2 Y1', 'T7 runs into the clamp at X50.8 Y25.4, and 1 more like that']);
  // a wider cutter meets it on the same way; over it there is room; and on the way down it is met only where it is low enough
  assert.equal(hit(move(8, [1.2, -3, 0.2], [1.2, 5, 0.2])).length, 1);
  assert.deepEqual(hit(move(8, [0, 1, 0.76], [5, 1, 0.76]), move(7, [2, 1, 2], [4, 1, 0.1])), []);
  assert.equal(hit(move(7, [2, 1, 2], [3, 1, 0.1])).length, 1);
  // only its corner is touched
  assert.equal(hit(move(7, [2, -1, 0], [4, 1, 0])).length, 0);
  assert.equal(hit(move(7, [2.4, 0, 0], [2.9, 0.5, 0])).length, 1);
  // the very first move comes from nowhere: up from where the machine stands
  assert.deepEqual(hit(move(7, [2, 1, 0], [2, 1, 3])), []);
  // a holder that is known counts too, and how far a tool has to stick out for one that is not
  assert.equal(clampHits([move(7, [1, 1, -1], [1, 3, -1])], [clamp], r, () => ({ r: 0.8, up: 1.5 }))[0].holder, true);
  assert.deepEqual(clampHits([move(7, [1, 1, -1], [1, 3, -1])], [clamp], r, () => ({ r: 0.8, up: 2 })), []);
  assert.deepEqual(stickOut([move(7, [1, 1, -1], [1, 3, -1]), move(8, [-3, 0, -2], [-3, 4, -2])], [clamp]), [{ tool: 7, out: 1.75 }]);
  assert.equal(clampWords([clamp, { ...clamp, x: -0.5 }], true), '2 clamps: X50.8 Y25.4, X-12.7 Y25.4. Keep them under 19 mm high');
});
