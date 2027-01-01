// Seven small parts that came back with something uncut on them though any machinist makes them whole (tests/test-data/parts-in-python/part_whole_round.py says what is difficult in each), cut in a 3D model that knows
// nothing of the planner; and a piece that is looked at from above: a thin wall far down in a high one is seen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as make from '../../../planner/part_make.js';
import * as geom from '../../../planner/part_geom.js';
import * as holes from '../../../planner/holes/part_holes.js';
import * as cam from '../../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeNeeded } from '../../../planner/sides/part_whole.js';
import { asDrawn, hiddenWords } from '../../../planner/sides/part_sides.js';
import { distance } from '../../../planner/pockets/part_offset.js';
import { spent } from '../../../planner/part_effort.js';
import { pieceIn } from '../../../planner/holding/part_hold.js';
import { heightsOfPiece } from '../../../planner/touch-probe/find_piece.js';
import { standingOf } from '../../../planner/speeds-and-feeds/part_load.js';
import { findOutline } from '../../../planner/outside/part_outline.js';
import { findPockets } from '../../../planner/pockets/part_pockets.js';
import { cutAll, ofWhole } from '../../../for-developers/check_sides.mjs';

const TOOLS = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [7, 0.5, '1/2 end mill'], [11, 0.75, '3/4 end mill'], [8, 0.0625, '1/16 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [28, 0.25, '[DRILL 118] 1/4'], [31, 0.375, '[DRILL 118] 3/8'],
  [30, 0.25, '[BALL] 1/4 ball end mill'], [32, 0.125, '[BALL] 1/8 ball end mill'], [33, 0.5, '[BALL] 1/2 ball end mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_whole_round.json', import.meta.url), 'utf8')), mods = { ...make, ...geom, ...holes, ...cam };
const made = new Map(), whole = (name) => { if (!made.has(name)) made.set(name, makeNeeded(PARTS[name], { tools: TOOLS, material: 'aluminum', out: 'ngc', few: false })); return made.get(name); };
/** all of it made, in the program's own words and in the model */
function allOf(name) {
  const w = whole(name), { part, all } = ofWhole(PARTS[name], w), r = cutAll(mods, part, all, TOOLS, { cell: 0.0125 });
  assert.deepEqual([w.ok, w.check.done, w.check.left], [true, true, []], `${name}: ${w.check.words}`);
  assert.deepEqual([r.gouge, r.left, r.rapid < 0.02], [0, 0, true], `${name}: ${JSON.stringify(r)}`);
  return w;
}

test('thin and round, with work on both sides: the soft jaws are no deeper than the first side has cut round it, and no web stays', () => {
  const w = allOf('ring_both_sides'), jaws = w.holdings.find((h) => h.fixture);
  assert.ok(jaws.shape.deep < 0.125 && jaws.shape.deep >= 0.075, `${jaws.shape.deep}`);
});

test('a shaft that lies, with a keyway on top, is cut round from both sides, down beside it as well', () => {
  const w = allOf('shaft_with_keyway');
  assert.ok(w.holdings.filter((h) => h.ok).every((h) => w.cuts.some((c) => c.holding === h.n && /^BALL MILL/.test(c.title))));
});

test('the hollow under an arm, lower than the way round the part from there', () => { allOf('arm_over_hollow'); });

test('a wide bore that opens wide underneath is cut right through: no lump stays in its middle', () => {
  const w = allOf('flared_bore'), [bore] = w.cuts.filter((c) => /^BORE/.test(c.title));
  assert.ok(bore.z <= -0.9, `${bore.z}`);
});

test('a thin plate: both ways round it meet, and what stays in its sharp corners is said to be the cutter\'s radius', () => {
  const w = allOf('thin_with_corners');
  assert.match(w.check.words, /but for sharp inside corners/);
  // but metal that nobody took away is no corner, however small it is: the same corners are none for a cutter that is bigger than half an inch
  assert.ok(w.cuts.every((c) => !(c.notes || []).some((t) => /keep the cutter's radius/.test(t)) || TOOLS.find((t) => t.tool === c.tool).diameter <= 0.5));
});

test('a round boss close to a rib: how narrow it is between them is known, and a cutter that fits goes through', () => {
  const p = findPockets(PARTS.boss_beside_rib, PARTS.boss_beside_rib.setups[0]).find((q) => q.open);
  assert.ok(Math.abs(p.narrow - 0.23) < 2e-3, `${p.narrow}`);
  const w = whole('boss_beside_rib');
  assert.deepEqual([w.ok, w.warnings.filter((t) => /stays uncut|Not made/.test(t))], [true, []]);
});

test('an outline that is a free curve in many short lines: how tight its hollows are is found, and the ring round it is cut with a cutter that goes into them', () => {
  const outline = findOutline(PARTS.lobed_disc, PARTS.lobed_disc.setups[0]);
  assert.ok(outline.walls.length > 300 && outline.walls.every((w) => w.r === undefined) && outline.corner > 0.05 && outline.corner < 0.12, `${outline.corner}`);
  const { min, max } = PARTS.lobed_disc.bounds, more = 1.3, x = max[0] - min[0] + 2 * more, y = max[1] - min[1] + 2 * more, part = { ...PARTS.lobed_disc, setups: [{ name: 'top', face: '+Z', origin: [min[0] - more, min[1] - more, max[2]] }] };
  const w = makeNeeded(part, { tools: TOOLS, material: 'aluminum', out: 'ngc', few: false, block: { min: [0, 0, min[2] - max[2]], max: [x, y, 0] }, clamps: { size: [1, 1.5, 0.75], at: null } }), ring = w.cuts.find((c) => /^CUT IT FREE/.test(c.title));
  assert.ok(w.ok && ring, w.errors.join());
  assert.ok(TOOLS.find((t) => t.tool === ring.tool).diameter / 2 <= outline.corner + 1e-3);
  assert.deepEqual(w.warnings.filter((t) => /stays uncut/.test(t)), []);
});

test('a thin wall far down in a high piece is seen from above, and from below', () => {
  // 1 x 1 x 9 in, cut from the side: hollow from 0.4 under its top on, but for a wall of 0.05 at 5
  const res = { ...PARTS.thin_with_corners, bounds: { min: [0, 0, 0], max: [1, 1, 9] }, units: 'inch', setups: [{ name: 'top', face: '+Z', origin: 'model' }] }, [first] = res.setups, front = { name: 'front', face: '-Y', origin: 'model' };
  const w = 20, h = 900, z = new Float32Array(w * h), frame = geom.setupFrame(front, res.bounds), up = frame.rows.map((r) => r[2]);
  assert.deepEqual(up, [0, 1, 0]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const high = (j + 0.5) * 9 / h; z[j * w + i] = high > 8.6 || (high > 5 && high < 5.05) ? 0 : -2; }
  const piece = pieceIn(res, first, { min: [0, 0, 0], max: [1, 1, 9] }, [{ setup: front, lo: [0, 0, -1], span: [1, 9, 1], w, h, z, bottom: -1 }], first), runs = piece.column(0.5, 0.5);
  assert.deepEqual(runs.map((q) => q.map((v) => +v.toFixed(3))), [[5, 5.05], [8.6, 9]]);
  // (what column() says is what solid() says)
  for (let k = 0; k < 400; k++) { const v = (k + 0.37) * 9 / 400; assert.equal(piece.solid(0.5, 0.5, v), runs.some(([a, b]) => v > a && v < b), `${v}`); }
  const turned = pieceIn(res, first, { min: [0, 0, 0], max: [1, 1, 8.5] }, [{ setup: front, lo: [0, 0, -1], span: [1, 9, 1], w, h, z, bottom: -1 }], first), top = heightsOfPiece(turned);
  assert.ok(Math.abs(Math.max(...top.z) - 5.05) < 1e-3, 'the wall is what is seen from above');
  assert.ok(Math.abs(standingOf(turned, heightsOfPiece).up[0] - 5) < 1e-3, 'and it is hollow up to it from below');
});

test('a spool: round all over, with a hub between two flanges. Each of its sides cuts down to the middle of it, and not on to what holds the piece', () => {
  const w = allOf('spool'), from = w.holdings.filter((h) => h.ok && /Front|Back|Left|Right/.test(h.side)).map((h) => h.n);
  assert.equal(new Set(from).size >= 2, true, w.holdings.map((h) => h.side).join());
  for (const n of from.filter((n) => !w.holdings[n - 1].fixture)) {
    const own = w.cuts.filter((c) => c.holding === n && c.tool);
    assert.ok(own.some((c) => /^BALL MILL/.test(c.title)), `${n}: ${own.map((c) => c.title).join()}`);
    assert.ok(Math.min(...own.map((c) => c.z)) > -1, 'half of it, and a little over that');
  }
  assert.ok(w.holdings.some((h) => h.fixture && h.ok && h.minutes < 15), `soft jaws are cut for it, in a time that somebody would take for them: ${w.holdings.map((h) => h.how.words).join(' | ')}`);
  assert.deepEqual(w.warnings.filter((t) => /Not made/.test(t)), []);
});

test('a ball on a stalk: what is round it is cleared from the top past its widest place, and its lower half is made from the sides', () => {
  const w = allOf('knob'), part = PARTS.knob, p = findPockets(part, part.setups[0]).find((q) => q.open), mid = [0, 1].map((a) => (part.bounds.max[a] - part.bounds.min[a]) / 2);
  assert.ok(Math.abs(Math.min(...p.walls.map((q) => distance([q], ...mid))) - 0.16) < 1e-3, 'the pocket round it ends at the ball, not at the stalk under it');
  assert.deepEqual(w.warnings.filter((t) => /Not made/.test(t)), []);
});

test('the foot of a step is rounded with R0.005: what a cutter leaves there is no more than a comparison lets pass, and no reason to call the part unfinished', () => {
  const w = allOf('tiny_foot');
  assert.ok(w.warnings.some((t) => /stays uncut/.test(t)), 'it is said all the same');
});

test('one end slopes down to where the jaws hold it: out of a block that is a little higher all of it is made, and that block is asked for', () => {
  const w = allOf('sloping_foot'), high = w.block.max[2] - w.block.min[2];
  assert.ok(high > 0.9 && high < 1, `${high}`);
  assert.match(w.warnings[0], /^It is cut out of a block 0\.938 in high, 0\.337 in more than the part: take that\./);
  // with another cutter for one cut, or with a cut left out, it is still that block
  const other = makeNeeded(PARTS.sloping_foot, { tools: TOOLS, material: 'aluminum', out: 'ngc', few: false, partial: true, over: { [w.list.cuts.find((c) => /^OUTLINE/.test(c.title)).key]: { tool: 11 } } });
  assert.deepEqual([other.warnings[0], other.list.cuts.find((c) => /^OUTLINE/.test(c.title)).tool], [w.warnings[0], 11]);
  // what somebody says of the block counts: then it is made of that one, as far as it goes
  const given = makeNeeded(PARTS.sloping_foot, { tools: TOOLS, material: 'aluminum', out: 'ngc', few: false, block: { min: [-0.1, -0.1, -0.61], max: [1.6, 0.9, 0] } });
  assert.ok(!given.warnings.some((t) => /out of a block/.test(t)) && Math.abs(given.block.min[2] + 0.61) < 1e-9, `${given.block.min[2]}`);
});

test('a part with a closed room in it is no work for a mill: that is said at once in a sentence, and what can be made comes only when it is asked for', () => {
  const t0 = spent(), w = makeNeeded(PARTS.closed_room, { tools: TOOLS, material: 'aluminum', out: 'ngc' });
  assert.deepEqual([w.ok, w.errors.length, w.program], [false, 1, '']);
  assert.match(w.errors[0], /^It can't be milled whole: \d+ % of its surface lies inside or under other metal/);
  assert.ok(spent() - t0 < 5e7, `${spent() - t0}`);
  const some = makeNeeded(PARTS.closed_room, { tools: TOOLS, material: 'aluminum', out: 'ngc', partial: true });
  assert.ok(some.ok && some.warnings.some((t) => t === w.errors[0]), some.errors.join());
  for (const name of Object.keys(PARTS)) assert.equal(hiddenWords(PARTS[name]) === '', name !== 'closed_room', name);
});

test('a plain block, out of one that is as big: that is said, and how it is cut to size', () => {
  const verts = [], tris = [], faces = [], size = [2, 1, 0.5];
  for (const a of [0, 1, 2]) for (const at of [0, 1]) { for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p = [0, 0, 0]; p[a] = at * size[a]; p[(a + 1) % 3] = u * size[(a + 1) % 3]; p[(a + 2) % 3] = v * size[(a + 2) % 3]; verts.push(...p); } faces.push({ type: 'PLANE', v: 4, t: 2 }); tris.push(...(at ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2])); }
  const plain = { ...PARTS.closed_room, units: 'inch', bounds: { min: [0, 0, 0], max: size }, verts, tris, faces }, o = { tools: TOOLS, material: 'aluminum', out: 'ngc', few: false }, w = makeNeeded(plain, o);
  assert.deepEqual([w.ok, w.errors.length], [false, 1]);
  assert.match(w.errors[0], /^There is nothing to cut: the part is a plain block/);
  assert.ok(makeNeeded(plain, { ...o, block: { min: [-0.1, -0.1, -0.6], max: [2.1, 1.1, 0.05] } }).ok);
});

test('a part that lies aslant in its drawing: that is said, with how to go on; one with a slanted face, or a round one, is not meant', () => {
  const lean = 0.35, turn = (p) => { const verts = []; for (let i = 0; i < p.verts.length; i += 3) { const [x, y, z] = p.verts.slice(i, i + 3); verts.push(x, y * Math.cos(lean) - z * Math.sin(lean), y * Math.sin(lean) + z * Math.cos(lean)); } return { ...p, verts }; };
  assert.match(asDrawn(turn(PARTS.thin_with_corners)), /leans by 20\.1 degrees\. Turn it there so that this face lies flat/);
  for (const name of Object.keys(PARTS)) assert.equal(asDrawn(PARTS[name]), '', name);
});
