// The card, COMPARE for each holding and COMPARE for the whole piece say the same of a program for a whole part (simulator/compare/whole_held.js). No page: tests/helpers/held_by_all.mjs
// has the heights from the G-code. tests/test-data/parts/part_tslot.json is examples/parts/tslot_plate.py as built, its program the one of the list of examples.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lookAll, saysOf, len } from '../../helpers/held_by_all.mjs';
import { heldByAll, wholeLeft } from '../../../simulator/compare/whole_held.js';
import { placePart, pointTops, compareHeights } from '../../../planner/part_geom.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8')), PARTS = { ...json('../../test-data/parts/part_sides.json'), ...json('../../test-data/parts/part_walls.json') };
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3], profile: parseToolCommentProfile(m[3], +m[2]) }));
const all = 'all of it is made, nothing is too deep';
function planned(name, more = {}) {
  const { part, options } = PARTS[name], w = makeWhole(part, { material: 'aluminum', maxRpm: 3750, ...options, tools: TOOLS, partial: true, ...more });
  return { part, tools: TOOLS, program: w.program, whole: JSON.parse(JSON.stringify(keptWhole(w).whole)) };
}

test('the T-slot plate: the screw holes are cut from the top, and the other side does not call them left on, on any grid', () => {
  const at = (f) => fileNamed(`tslot_plate.${f}`), one = { part: json('../../test-data/parts/part_tslot.json'), tools: TOOLS, program: fs.readFileSync(at('ngc'), 'utf8'), whole: JSON.parse(fs.readFileSync(at('cad.json'), 'utf8')).part_cuts.whole };
  assert.deepEqual([one.whole.check.done, one.whole.holdings.length], [true, 2]);
  for (const raw of [false, true]) {
    const says = saysOf(lookAll({ ...one, raw }), one.whole.check);
    const words = 'All of it is made, but for the bottoms of its 2 reamed holes: under the depth that is reamed they keep the drill\'s size';
    assert.deepEqual([one.whole.check.words, says.card], [words, words]);
    assert.equal(says.whole, `The whole piece, after all 2 holdings: ${words.replace('All', 'all')}`);
    assert.match(says.holdings[1], /matches the part from this side$/);
  }
  // a hole that nobody drills is left on, and both say so
  const less = one.program.split('\n'), from = less.findIndex((l) => /^T25 M6/.test(l)), to = less.findIndex((l, i) => i > from && /^T\d+ M6/.test(l)), look = lookAll({ ...one, program: less.map((l, i) => (i > from && i < to && /^(G|X|Y|Z)/.test(l) ? '' : l)).join('\n') }), says = saysOf(look, one.whole.check);
  const { left } = wholeLeft(look.rows, one.whole.check, len);
  assert.ok(left > 0.4, `${left}`);
  assert.ok(says.whole.includes(`${len(left)} left on (blue)`) && says.card === `Leaves ${len(left)} of metal on`, JSON.stringify(says));
});
test('what a later holding cuts is said with its number, and is not left on at the end', () => {
  for (const [name, holding, later] of [['crossing', 0, 2], ['into_bore', 0, 2], ['bore_and_pocket', 1, 3]]) {
    const one = planned(name), look = lookAll({ ...one, cells: 500 }), says = saysOf(look, one.whole.check);
    assert.match(says.holdings[holding], new RegExp(`: \\d\\.\\d+ in left for holding ${later} \\(blue\\)$`), name);
    assert.ok(says.holdings.at(-1).endsWith('matches the part from this side'), `${name}: ${says.holdings.at(-1)}`);
    assert.deepEqual([says.card, says.whole], ['All of it is made', `The whole piece, after all ${one.whole.holdings.length} holdings: ${all}`]);
  }
});
test('without the other holding what it would have cut stays', () => {
  const full = planned('crossing'), look = lookAll({ ...full, cells: 500 }), alone = look.rows.slice(0, 1), [q] = heldByAll(look.stations, alone, 0.005);
  assert.deepEqual([q.later, q.left > 0.3, q.now === q.left], [0, true, true]);
});
test('in millimetres, with sharp corners, and with a slab that is turned over: one answer everywhere', () => {
  for (const [name, but] of [['pocket_and_bore', ''], ['sloped_room', ', but for sharp inside corners: a round cutter leaves its radius there'], ['under_and_front', '']]) {
    const one = planned(name), says = saysOf(lookAll(one), one.whole.check);
    assert.equal(says.card, `All of it is made${but}`, name);
    assert.equal(says.whole, `The whole piece, after all 3 holdings: ${but ? `all of it is made${but}` : all}`, name);
  }
});

test('the chamfer round a pocket in a side goes all round, also at the ends, which are walls under a roof for the top; one that stops is still found', () => {
  // (tests/test-data/parts/part_rim.json is rim_pocket of for-developers/side_parts.py)
  const part = json('../../test-data/parts/part_rim.json'), w = makeWhole(part, { material: 'aluminum', maxRpm: 3750, tools: TOOLS, partial: true }), one = { part, tools: TOOLS, program: w.program, whole: JSON.parse(JSON.stringify(keptWhole(w).whole)) };
  const lines = one.program.split('\n'), from = lines.findIndex((l) => /^\(CHAMFER 0\.050 X 45 DEG/.test(l));
  assert.match(lines[from], /DEG: 1\)$/, 'in one go');
  const says = saysOf(lookAll({ ...one, cells: 'page' }), one.whole.check);
  assert.deepEqual([says.card, says.whole], ['All of it is made', `The whole piece, after all 2 holdings: ${all}`]);
  // the way along one of the short ends left out: over it instead of along it
  const i = lines.findIndex((l, k) => k > from && /^G1 X0\.56 Y0\.55/.test(l)), less = lines.flatMap((l, k) => (k === i ? ['G0 Z0.1', 'G0 X0.56 Y0.55', 'G1 Z-0.11 F5.2'] : [l]));
  assert.ok(i > 0);
  const bad = saysOf(lookAll({ ...one, program: less.join('\n'), cells: 'page' }), one.whole.check);
  assert.match(bad.card, /^Leaves 0\.0[45]\d in of metal on$/);
});
test('the round of a hinge\'s knuckle: each side goes on beside its jaws until the other one has the rest; what no cutter there gets to is said, by the plan, too', () => {
  // (tests/test-data/parts/part_hinge.json is hinge of for-developers/side_parts.py. The second side stopped where its way round the part ends, though the first one had cut all that is under that: two strips 1 in long stood
  // 0.07 in high at the knuckle, the plan saw them from that side and said of the whole part that all of it is made)
  const part = json('../../test-data/parts/part_hinge.json'), own = (l) => [...TOOLS.filter((t) => t.tool < 28 || t.tool === 28), ...TOOLS.filter((t) => l.includes(t.tool))];
  const make = (l) => { const tools = own(l), w = makeWhole(part, { material: 'aluminum', maxRpm: 3750, tools, partial: true }), one = { part, tools, program: w.program, whole: JSON.parse(JSON.stringify(keptWhole(w).whole)) }; return { w, says: saysOf(lookAll(one), one.whole.check) }; };
  const good = make([29, 31]);
  assert.deepEqual([good.w.check.done, /^All of it is made/.test(good.says.card), good.says.holdings.some((t) => /stays|left on/.test(t))], [true, true, false]);
  // from below: further down than its way round the part (0.175 in), and not into the jaws, which hold 0.125 in of the 0.5
  const L = good.w.program.split('\n'), side = L.slice(L.findIndex((l) => /^\(HOLDING 2 OF/.test(l)), L.findIndex((l) => /^\(HOLDING 3 OF/.test(l))), from = side.findLastIndex((l) => /^\(BALL MILL/.test(l)), low = Math.min(...side.slice(from).map((l) => /^G[0-3] .*Z(-[\d.]+)/.exec(l)).filter(Boolean).map((m) => +m[1]));
  assert.ok(low < -0.24 && low > -0.375, `${low}`);
  // with a big ball alone: a strip stays just over the jaws
  const bad = make([31]);
  assert.equal(bad.w.check.done, false);
  assert.match(bad.w.check.words, /^0\.00\d stays uncut on the top at X-?\d\.\d{3} Y\d\.\d{3}, .* wide: no cutter here gets to it as it is held$/);
  assert.ok(bad.w.holdings[0].left.some((t) => /stays uncut at X.*: T31 can go no lower there$/.test(t)));
});
test('the plan and the card say the same of a ball\'s radius all along the foot of a round face, and of a hole that is reamed less deep than it is drilled', () => {
  // (the knuckle again, with no ball under 1/4 in: what stays along the plate is 1 in long, too long for a corner of a pocket, and the card called it metal left on)
  const part = json('../../test-data/parts/part_hinge.json'), tools = TOOLS.filter((t) => t.tool < 26 || t.tool === 30), w = makeWhole(part, { material: 'aluminum', maxRpm: 3750, tools, partial: true }), one = { part, tools, program: w.program, whole: JSON.parse(JSON.stringify(keptWhole(w).whole)) };
  const look = lookAll(one), says = saysOf(look, one.whole.check), but = ', but for sharp inside corners: a round cutter leaves its radius there';
  assert.deepEqual([one.whole.check.done, one.whole.check.words, says.card], [true, `All of it is made${but}`, `All of it is made${but}`]);
  // what stands somewhere else, or higher, is no such foot
  const { known } = one.whole.check, stays = (p) => ({ h: { face: known[0].face }, stays: { left: p.by, leftVolume: 1, cell: 0.003, spots: [p] } }), foot = { x: known[0].x0 + known[0].w / 2, y: known[0].y0 + 0.5, w: 0.01, h: 0.9, area: 0.006, by: 0.02 }, left = (p) => wholeLeft([stays({ ...foot, ...p })], one.whole.check, len).left;
  assert.deepEqual([left({}), left({ x: foot.x - 0.3 }), left({ by: 0.4 }), left({ h: 1.5 })], [0, 0.02, 0.4, 0.02]);
  // the ring under a reamed depth, in words
  const reamed = { corners: false, known: [{ face: '-X', x0: 0, y0: 0, w: 0.25, h: 0.25, by: 0.08, ream: true }] }, ring = (by) => wholeLeft([{ h: { face: '-X' }, stays: { left: by, leftVolume: 1, cell: 0.0015, spots: [{ x: 0.125, y: 0.125, w: 0.248, h: 0.248, area: 0.002, by }] } }], reamed, len);
  assert.deepEqual([ring(0.022).left, ring(0.022).but], [0, ', but for the bottom of its reamed hole: under the depth that is reamed it keeps the drill\'s size']);
});
test('the bottom of a thread\'s hole may be flat where the part has a drill\'s point, and nothing else may stand there', () => {
  const N = 200, GRID = { lo: [-0.5, -0.5], span: [1, 1], w: N, h: N }, thread = { x: 0, y: 0, r: 0.27, floor: -0.84, flat: -0.7, point: 0.21875 / Math.tan(59 * Math.PI / 180) }, none = new Uint8Array(N * N);
  const map = (f) => Float32Array.from({ length: N * N }, (_v, c) => f(((c % N) + 0.5) / N - 0.5, (Math.floor(c / N) + 0.5) / N - 0.5)), hole = (bottom) => (x, y) => { const r = Math.hypot(x, y); return r > 0.21875 ? 0 : bottom(r); };
  // the part: a hole 0.7 deep with a point, and in its middle another hole that goes on
  const part = map(hole((r) => (r < 0.1 ? -2 : -0.7 - (0.21875 - r) / Math.tan(59 * Math.PI / 180)))), field = { ...GRID, z: part };
  const judge = (stock, tops = pointTops([thread], field)) => compareHeights({ ...GRID, stock: map(hole(stock)), part, outside: none, floors: null, tops, bottom: -3, tol: 0.005 });
  const flat = (r) => (r < 0.1 ? -2 : -0.7);
  assert.ok(judge(flat, null).left > 0.03, 'without it there is a false alarm');
  assert.deepEqual([judge(flat).left, judge(flat).gouge], [0, 0]);
  assert.deepEqual([judge((r) => (r < 0.095 ? -2 : -0.7)).left, judge((r) => (r < 0.095 ? -2 : -0.7)).gouge], [0, 0], 'the wall of the hole in its middle a cell off');
  assert.ok(judge((r) => (r < 0.085 ? -2 : -0.7)).left > 1, 'that hole too small');
  assert.ok(judge((r) => flat(r) + 0.01).left > 0.009, 'not deep enough');
  assert.ok(judge(() => -0.7).left > 1, 'the hole in its middle is not made');
  assert.ok(judge((r) => flat(r) - 0.12).gouge > 0.03, 'too deep');
});
test('a tap may go on into a slit of the part, down to where metal begins again, but not into metal', () => {
  const part = (boxes) => {
    const p = { units: 'inch', bounds: { min: [0, 0, -1], max: [1, 1, 0] }, setups: [{ name: 'top', face: '+Z', origin: 'model' }], faces: [], verts: [], tris: [], edges: [], holding: [], threads: [{ thread: '1/4-20', major: 0.25, pitch: 0.05, drill: 0.201, at: [0.5, 0.5, 0], face: '+Z', depth: 0.5, drill_depth: 0.5 }] };
    for (const [z0, z1] of boxes) for (const [z, t] of [[z1, [0, 1, 2, 0, 2, 3]], [z0, [0, 2, 1, 0, 3, 2]]]) { p.faces.push({ type: 'PLANE', v: 4, t: 2 }); p.verts.push(0, 0, z, 1, 0, z, 1, 1, z, 0, 1, z); p.tris.push(...t); }
    return p;
  }, floor = (boxes) => { const p = part(boxes); return placePart(p, p.setups[0], 'inch').threads[0].floor; }, point = 0.201 / 2 / Math.tan(59 * Math.PI / 180);
  assert.ok(Math.abs(floor([[-1, 0]]) - (-0.5 - point)) < 1e-6);                       // all metal: as deep as the drill
  assert.ok(Math.abs(floor([[-0.5, 0], [-1, -0.7]]) - -0.7) < 1e-6);                   // a slit under it
  assert.equal(floor([[-0.5, 0]]), -Infinity);                                         // nothing under it
});
