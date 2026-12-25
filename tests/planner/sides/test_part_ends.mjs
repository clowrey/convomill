// Cuts through a wall into a room that another side makes (planner/sides/part_ends.js): from each side only as deep as there is metal of its own to take away.
// tests/test-data/parts/part_walls.json: eight parts of for-developers/side_parts.py, as tests/test-data/parts/part_sides.json has them.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as make from '../../../planner/part_make.js';
import * as geom from '../../../planner/part_geom.js';
import * as holes from '../../../planner/holes/part_holes.js';
import * as cam from '../../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { endsOf } from '../../../planner/sides/part_ends.js';
import { viewOf } from '../../../planner/pockets/part_pockets.js';
import { cutAll } from '../../../for-developers/check_sides.mjs';

const TOOLS = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [28, 0.25, '[DRILL 118] 1/4'], [31, 0.375, '[DRILL 118] 3/8'], [33, 1, '[DRILL 118] 1 in drill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const read = (name) => JSON.parse(fs.readFileSync(fileNamed(`${name}.json`), 'utf8'));
const PARTS = read('part_walls'), mods = { ...make, ...geom, ...holes, ...cam };
const whole = (name, o = {}) => makeWhole(PARTS[name].part, { ...PARTS[name].options, tools: TOOLS, partial: true, few: false, ...o });
/** the cuts of a side with how deep they go */
const cutsOf = (w, side) => { const h = w.holdings.find((q) => q.side === side); return w.list.cuts.filter((c) => c.holding === h.n && !c.skip); };
const deepest = (w, side) => -Math.min(...cutsOf(w, side).map((c) => c.z));
/** all of it is made, nothing is cut out of the part, and nothing goes through metal at rapid: in a model that knows nothing of the planner */
function good(name, w) {
  assert.deepEqual([w.ok, w.check.done, w.check.words], [true, true, 'All of it is made'], name);
  const lines = w.program.split('\n'), does = w.holdings.filter((h) => h.ok && !h.fixture), r = cutAll(mods, { ...PARTS[name].part, setups: does.map((h) => ({ name: h.setup, face: h.face, origin: h.origin })) },
    { programs: does.map((h) => ({ ok: true, side: h.side, face: h.face, program: lines.slice(h.lines[0].stop, h.lines[0].to).join('\n') })), block: w.block }, TOOLS, { cell: 0.02 });
  assert.deepEqual([r.gouge, r.left, r.rapid < 0.03], [0, 0, true], `${name}: ${JSON.stringify(r)}`);
}

test('a slot, a window and a hole through one wall into a pocket that was cut before: a little out of the wall, and no further', () => {
  const w = whole('thin_walls');
  good('thin_walls', w);
  // (the walls are 0.6 thick, the one the hole goes through 0.5)
  for (const side of ['Left', 'Right']) assert.ok(deepest(w, side) > 0.61 && deepest(w, side) < 0.66, `${side} ${deepest(w, side)}`);
  assert.ok(deepest(w, 'Front') < 0.62);
  for (const t of w.list.tools) assert.ok(t.out < 0.8 && !t.short, `T${t.tool} sticks out ${t.out}`);
  assert.equal(whole('thin_walls').program, w.program, 'the same program every time');
});

test('nobody cuts the pocket behind the wall: the slot is cut as deep as the part is open there, and what stays is said', () => {
  const w = whole('thin_walls', { without: ['+Z'] });
  // (the two slots meet in it: one of them takes it)
  assert.ok(Math.max(deepest(w, 'Right'), deepest(w, 'Left')) > 3.3);
  assert.equal(w.check.done, false);
  assert.match(w.check.words, /its top is left out/);
});

test('the room behind a wall is cut later, from another side: it is left to that, no rib stays', () => {
  const w = whole('side_rooms');
  good('side_rooms', w);
  assert.equal(w.holdings[0].side, 'Top');
  assert.ok(deepest(w, 'Top') > 0.41 && deepest(w, 'Top') < 0.46);
  assert.ok(deepest(w, 'Right') > 0.61 && deepest(w, 'Right') < 0.66);
  // a program for the top alone has nobody to leave it to
  const one = make.makeProgram(geom.freshPart(PARTS.side_rooms.part), { tools: TOOLS, few: false, partial: true });
  assert.ok(Math.abs(Math.min(...one.cuts.map((c) => c.z)) + 1.6) < 1e-3);
});

test('slots and a hole into a bore, from two sides, before it and after it', () => {
  const w = whole('into_bore', { begin: 'own' });
  good('into_bore', w);
  // (at its ends the top one meets the bore 0.743 down, at its edges the right one 1.008)
  assert.ok(deepest(w, 'Top') > 0.743 && deepest(w, 'Top') < 0.8, `${deepest(w, 'Top')}`);
  assert.ok(-cutsOf(w, 'Right').find((c) => c.kind === 'pocket').z < 1.07);
});

test('two walls one behind the other: a hole in one stroke, a slot with a quick way through the gap', () => {
  const w = whole('two_legs'), side = w.holdings[1].side, cuts = cutsOf(w, side);
  good('two_legs', w);
  assert.deepEqual(cuts.filter((c) => c.kind === 'drill').map((c) => [c.n, c.z < -2]), [[1, true]]);
  const z = cuts.filter((c) => c.kind === 'pocket').map((c) => -c.z).sort((a, b) => a - b);
  assert.ok(z.length === 2 && z[0] < 0.46 && Math.abs(z[1] - 2.02) < 1e-6, `${z}`);
  // no metal is said to be in the gap: at feed the end mill is only in the walls
  const h = w.holdings[1], lines = w.program.split('\n').slice(h.lines[0].stop, h.lines[0].to), feeds = lines.filter((l) => /^G1 /.test(l) && /Z-(0\.[6-9]|1\.[0-4])/.test(l));
  assert.ok(feeds.length < 3, feeds.join(' | '));
});

test('a wall that is thinner at one end, as there are two rooms behind it: one slot, as deep as the thicker end needs', () => {
  const w = whole('bore_and_pocket');
  good('bore_and_pocket', w);
  assert.deepEqual(cutsOf(w, 'Front').map((c) => c.kind), ['pocket', 'walls']);
  assert.ok(deepest(w, 'Front') > 1.067 && deepest(w, 'Front') < 1.13, `${deepest(w, 'Front')}`);
});

test('a slot partly into a room and partly beside it: as deep as its own floor there, not through the room', () => {
  const w = whole('beside_room');
  good('beside_room', w);
  assert.ok(Math.abs(deepest(w, 'Right') - 1) < 0.003, `${deepest(w, 'Right')}`);
});

test('where walls cross behind a slot no specks of it are looked at as pockets of their own', () => {
  const w = whole('pocket_and_bore');
  good('pocket_and_bore', w);
  assert.deepEqual([w.list.cuts.filter((c) => c.skip).length, w.warnings.filter((t) => /Not made/.test(t)).length], [0, 0]);
  for (const t of w.list.tools) assert.ok(t.out < 2.1, `T${t.tool} sticks out ${t.out}`);
});

test('what a round cutter really left in the corners of the room behind a wall is cut through the wall', () => {
  const fresh = geom.freshPart(PARTS.sloped_room.part), [top, right] = ['+Z', '+X'].map((face) => ({ name: face, face, origin: 'corner' }));
  fresh.setups = [top, right];
  const v = viewOf(fresh, top), least = (made) => Math.min(...endsOf(fresh, right, [top], [], [], [], '', made).floors.map((f) => f.z));
  const map = (z) => ({ lo: [v.X0, v.Y0], span: [v.X1 - v.X0, v.Y1 - v.Y0], w: v.nx, h: v.ny, z }), left = Float32Array.from(v.height);
  // (as it is drawn, and with 0.15 of metal left on the floor of the window, up to 1.15 in)
  for (let c = 0; c < left.length; c++) { const x = v.X0 + (c % v.nx + 0.5) * v.cx, y = v.Y0 + (Math.floor(c / v.nx) + 0.5) * v.cy; if (x > 2.85 && Math.abs(y - 1.5) < 0.38) left[c] = Math.max(left[c], -0.8); }
  assert.equal(least([map(v.height)]), least([]));
  assert.ok(least([map(left)]) < least([]) - 0.03, `${least([map(left)])} ${least([])}`);
});

test('what is no wall with a room behind it stays as it is', () => {
  const fresh = (p, faces) => { const part = geom.freshPart(p); part.setups = faces.map((face) => ({ name: face, face, origin: 'corner' })); return part; };
  const ends = (p, before, face, after) => { const part = fresh(p, [...before, face]), s = part.setups; return endsOf(part, s[s.length - 1], s.slice(0, -1), after); };
  const { crossing, under_and_front } = read('part_sides');
  assert.equal(ends(crossing.part, [], '+Z', []), null, 'one side alone');
  assert.equal(ends(crossing.part, ['+Z'], '-Y', []), null, 'a blind slot');
  assert.equal(ends(under_and_front.part, ['+Z', '-Z'], '-Y', []), null, 'blind holes');
  // the pocket on top is the first side's, whatever comes later through its walls
  assert.equal(ends(PARTS.thin_walls.part, [], '+Z', ['+X', '-X', '-Y']), null);
  const part = fresh(PARTS.thin_walls.part, ['+Z', '+X']), e = endsOf(part, part.setups[1], [part.setups[0]], ['-X']), v = viewOf(part, part.setups[1]);
  assert.ok(e.floors.some((f) => f.z < -0.61 && f.z > -0.66));
  assert.equal(e.under((v.X0 + v.X1) / 2 - 0.225, 1.25, -2), true);
});

// tests/test-data/parts/part_crossed.json: a block with a dovetail below that is open at both ends and threads from behind, and one with threads through the roof of a slot in its front
const CROSSED = read('part_crossed'), TAIL = [...TOOLS, ...[[24, 0.201, '[DRILL 118] #7'], [26, 0.25, '1/4-20 tap'], [37, 0.75, '3/4 60-deg dovetail cutter']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }))];
const crossed = (name) => makeWhole(CROSSED[name].part, { ...CROSSED[name].options, tools: TAIL, few: false });

test('a dovetail that is cut from its mouth is not cut again from its end, and nothing is said to stay there', () => {
  const w = crossed('dovetail_below'), at = (side) => cutsOf(w, side).map((c) => c.title).join();
  assert.deepEqual([w.ok, w.check.words], [true, 'All of it is made']);
  assert.match(at('Bottom'), /DOVETAIL SLOT/);
  assert.ok(!/WINDOW|POCKET/.test(at('Back')), at('Back'));
  assert.deepEqual(w.holdings.flatMap((h) => h.left), []);
});

test('a hole that comes out in a slot which another side cuts later: what is under the slot\'s roof is not said to stay, and no reason to make nothing', () => {
  const w = crossed('screws_into_slot');
  assert.deepEqual([w.ok, w.check.words, w.holdings.flatMap((h) => h.left)], [true, 'All of it is made', []]);
  assert.ok(Math.min(...cutsOf(w, 'Top').filter((c) => /DRILL|TAP/.test(c.title)).map((c) => c.z)) > -0.75);
});
