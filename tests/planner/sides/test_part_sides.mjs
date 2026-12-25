// All the sides of a part (planner/sides/part_sides.js, makeAll() in part_make.js): which ones it needs, how it stands for each, and what
// comes out when their programs are cut one after the other in a 3D model (for-developers/check_sides.mjs).
// The parts of tests/test-data/parts/part_sides.json are five of for-developers/side_parts.py's.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as make from '../../../planner/part_make.js';
import * as geom from '../../../planner/part_geom.js';
import * as holes from '../../../planner/holes/part_holes.js';
import * as cam from '../../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { viewOf } from '../../../planner/pockets/part_pockets.js';
import { SIDES } from '../../../planner/read-files/step_design.js';
import { withSetup } from '../../../page/part/part_sizes.js';
import { sidesNeeded, neverWords, sideOf, sideEnd, sideSaid, standWords, setupName, seenAfter, sideWork, cutHeights, sideRows, chainFor } from '../../../planner/sides/part_sides.js';
import { cutAll, eachMove } from '../../../for-developers/check_sides.mjs';

const { makeAll, makeProgram } = make, { compareHeights, setupFrame, placePart } = geom, TOP = { name: 'top', face: '+Z', origin: 'corner' };
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [8, 0.0625, '1/16 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'],
  [28, 0.25, '[DRILL 118] 1/4'], [29, 0.3125, '[DRILL 118] 5/16'], [31, 0.375, '[DRILL 118] 3/8'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill'], [32, 0.125, '[BALL] 1/8 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url), 'utf8'));
const mods = { ...make, ...geom, ...holes, ...cam, parseToolCommentProfile }, names = (list) => list.map((q) => SIDES.find(([f]) => f === q.face)[1]);
const made = new Map();
const all = (name, o = {}) => { const k = JSON.stringify([name, o]); if (!made.has(k)) made.set(k, makeAll(PARTS[name].part, { ...PARTS[name].options, tools: TOOLS, partial: true, ...o })); return made.get(k); };
const cut = (name, a) => cutAll(mods, PARTS[name].part, a, TOOLS, { cell: 0.02 });

test('which sides a part needs, and in what order they are cut', () => {
  const need = (name, ...more) => sidesNeeded(PARTS[name].part, ['+Z'], ...more);
  assert.deepEqual([names(need('crossing').sides), need('crossing').never], [['Front'], []]);                 // the slot in its front; the one across its top is open there, and is cut
  assert.deepEqual(names(need('under_and_front').sides), ['Bottom', 'Front']);                                // the opposite side first
  assert.deepEqual(names(need('vee_block').sides), ['Left', 'Right', 'Front']);                               // the long grooves from beside them, before the hole's side sees them end on
  assert.deepEqual(names(need('thread_far_side').sides), ['Bottom', 'Back', 'Front']);                        // threads that go part of the way into holes from there
  // a hole right through is needed from one side only, and one the part's Python has a setup for is taken
  assert.deepEqual(names(need('slant_hole').sides), ['Front']);
  assert.deepEqual(names(need('slant_hole', { given: ['+Y'] }).sides), ['Back']);
  assert.deepEqual(names(need('crossing', { over: true }).sides), ['Bottom', 'Front']);                       // turned over for what stands under it
  // a plain block needs none
  const b = { min: [0, 0, 0], max: [1, 1, 1] }, plain = { units: 'inch', bounds: b, verts: [], tris: [], faces: [], threads: [], reams: [] };
  for (const [a, at] of [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]]) { for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p = [0, 0, 0]; p[a] = at; p[(a + 1) % 3] = u; p[(a + 2) % 3] = v; plain.verts.push(...p); } plain.tris.push(...(at ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2])); plain.faces.push({ type: 'PLANE', v: 4, t: 2 }); }
  assert.deepEqual([sidesNeeded(plain, ['+Z']), names(sidesNeeded(plain, ['+Z'], { over: true }).sides)], [{ sides: [], never: [] }, ['Bottom']]);
  // a hole at an angle: seen from the front and the bottom, made from neither
  const never = need('slant_hole').never;
  assert.ok(never.length && never.every((q) => q.type === 'CYLINDER' ? q.slant : true));
  assert.match(neverWords(never), /^No side gets to all of it: a hole at an angle/);
  assert.equal(neverWords([]), '');
});

test('a side\'s name, and how the part stands for it, are what its setup does', () => {
  const box = { min: [0, 0, 0], max: [3, 2, 1] };
  for (const first of ['+Z', '-Y', '+X']) for (const [face] of SIDES) {
    if (face === first) { assert.equal(sideOf({ face: first }, face), 'Top'); continue; }
    const a = setupFrame({ face: first }, box).rows, b = setupFrame({ face }, box).rows, words = standWords({ face: first }, face), name = sideOf({ face: first }, face);
    // where a direction of the first program's points now
    const now = (d) => { const p = [0, 1, 2].map((i) => a.reduce((n, r, k) => n + r[i] * d[k], 0)); return b.map((r) => Math.round(r[0] * p[0] + r[1] * p[1] + r[2] * p[2])).join(); };
    const way = { Bottom: [0, 0, -1], Front: [0, -1, 0], Back: [0, 1, 0], Left: [-1, 0, 0], Right: [1, 0, 0] }[name];
    assert.equal(now(way), '0,0,1', `${first} ${face} ${name}`);
    if (name === 'Bottom') { assert.match(words, /^Turn the part over/); continue; }
    assert.match(words, new RegExp(`^Stand it with its ${name.toLowerCase()}( side)? up`));
    const top = /its top (towards the back|towards you|to the right|to the left)/.exec(words)[1];
    assert.equal(now([0, 0, 1]), { 'towards the back': '0,1,0', 'towards you': '0,-1,0', 'to the right': '1,0,0', 'to the left': '-1,0,0' }[top], `${first} ${face}: ${words}`);
    if (/Its left side stays on the left/.test(words)) assert.equal(now([-1, 0, 0]), '-1,0,0');
    if (/Its front stays in front/.test(words)) assert.equal(now([0, -1, 0]), '0,-1,0');
  }
  assert.equal(standWords(TOP, '-Y'), 'Stand it with its front up and its top towards the back. Its left side stays on the left.');
  assert.match(standWords(TOP, '-X', [1, 1, 4]), /It stands 4 in high and is only 1 in thick: hold it against something upright\.$/);
  assert.match(standWords(TOP, '-X', [1, 1, 4], true), /101\.6 mm high/);
  assert.deepEqual(['-Z', '-Y', '+Y', '-X', '+X'].map((f) => sideEnd(TOP, f)), ['_B', '_F', '_K', '_L', '_R']);
  assert.deepEqual(['-Z', '-Y', '+Y'].map((f) => setupName(TOP, f)), ['back', 'front', 'rear']);
  assert.deepEqual([sideSaid({ based: 'P' }), sideSaid({ based: 'P', called: 'bottom' }), sideSaid({ based: 'P', called: 'front' }), sideSaid({ based: 'P', called: 'left' })], ['The other side of P', 'The other side of P', 'The front of P', 'The left side of P']);
});

for (const [name, sides] of Object.entries({ crossing: 'Top Front', under_and_front: 'Top Bottom Front', vee_block: 'Top Left Right Front', thread_far_side: 'Top Bottom Back Front' })) {
  test(`${name}: the programs of all sides one after the other make the part`, () => {
    const a = all(name);
    assert.ok(a.ok, JSON.stringify(a.programs.map((p) => p.errors)));
    assert.equal(a.programs.map((p) => p.side).join(' '), sides);
    assert.ok(a.programs.every((p) => p.name.length <= (p.kind === 'dp' ? 8 : 20)));
    const r = cut(name, a);
    assert.deepEqual([r.gouge, r.left, r.rapid < 0.03], [0, 0, true], JSON.stringify(r));
    // nothing twice: what one has cut no other one makes again
    const twice = a.programs.flatMap((p) => p.cuts.filter((c) => /POCKET|SLOT|WINDOW/.test(c.title) && !/WALLS/.test(c.title)).map((c) => c.title));
    assert.equal(new Set(twice).size, twice.length - (name === 'vee_block' ? 1 : 0), twice.join());          // (its two grooves are alike)
    // the model sees what is wrong: one program less, and one that cuts too deep
    if (name === 'crossing') {
      assert.ok(cut(name, { ...a, programs: a.programs.slice(0, 1) }).left > 100);
      assert.ok(cut(name, { ...a, programs: a.programs.map((p) => (p.side === 'Front' ? { ...p, program: p.program.replace(/Z-0\.5\b/g, 'Z-0.6') } : p)) }).gouge > 100);
    }
  });
}

test('threads: each from its own side, once, also in a hole that was drilled from the other end', () => {
  const a = all('thread_far_side'), of = (side) => a.programs.find((p) => p.side === side).cuts.map((c) => c.title);
  assert.deepEqual([of('Top'), of('Bottom')], [['SPOT', 'DRILL 0.201'], ['TAP 1/4-20']]);
  assert.ok(of('Back').some((t) => /5\/16-18/.test(t)));
  assert.match(a.programs[0].warnings.join(), /1\/4-20: made from the bottom, by a program of its own/);
  assert.equal(all('under_and_front').programs.flatMap((p) => p.cuts).filter((c) => /1\/4-20/.test(c.title)).length, 1);
});

test('a hole that comes out in a pocket underneath leaves nothing on: what is under that is the other side\'s', () => {
  const first = all('under_and_front').programs[0];
  assert.ok(!first.warnings.some((w) => /stays uncut/.test(w)), first.warnings.join());
  assert.ok(makeProgram(PARTS.under_and_front.part, { ...PARTS.under_and_front.options, tools: TOOLS }).ok);
});

test('nothing to cut from the top, and what no side reaches: the other programs are there all the same', () => {
  const a = all('slant_hole');
  assert.deepEqual([a.ok, a.programs.map((p) => p.side)], [true, ['Front']]);
  assert.match(a.never, /a hole at an angle/);
  assert.equal(cut('slant_hole', a).gouge, 0);
});

test('the check of a side: only its own work counts as left on, a gouge counts everywhere', () => {
  const { part } = PARTS.crossing, a = all('crossing'), setups = [part.setups[0], { name: 'front', face: '-Y', origin: 'corner' }], res = { ...part, setups }, work = sideWork(res, setups[1]);
  assert.equal(sideWork(res, setups[0]), null);
  const v = viewOf(res, setups[1]), f = { lo: [v.X0, v.Y0], span: [v.X1 - v.X0, v.Y1 - v.Y0], w: v.nx, h: v.ny, z: v.height }, grid = (h) => Float32Array.from({ length: v.nx * v.ny }, (_v, c) => { const x = f.lo[0] + (c % v.nx + 0.5) * v.cx, y = f.lo[1] + (Math.floor(c / v.nx) + 0.5) * v.cy; return h.z[Math.min(h.h - 1, Math.floor((y - h.lo[1]) / h.span[1] * h.h)) * h.w + Math.min(h.w - 1, Math.floor((x - h.lo[0]) / h.span[0] * h.w))]; });
  const check = (stock) => { const s = seenAfter(work, f, stock); return compareHeights({ stock: s.stock, part: v.height, outside: s.outside, floors: null, w: v.nx, h: v.ny, lo: f.lo, span: f.span, bottom: v.bottom, tol: 0.005, turned: true }); };
  const done = grid(a.programs[1].heights), r = check(done);
  assert.deepEqual([r.gouge, r.left], [0, 0], JSON.stringify(r));
  // the slot in its front not cut: that is left on, and only that, not the end of the slot across the top
  const none = check(new Float32Array(done.length).fill(v.topZ));
  assert.ok(Math.abs(none.left - 0.5) < 0.01 && Math.abs(Math.max(...none.spots.map((q) => q.h)) - 0.4) < 0.04, JSON.stringify(none.spots));
  // too deep there, or in the open end of the other slot
  assert.ok(check(done.map((z) => (z < v.topZ - 0.1 ? z - 0.05 : z))).gouge > 0.04);
  assert.ok(check(done.map((z, c) => (Math.abs(v.X0 + (c % v.nx + 0.5) * v.cx - 1.5) < 0.2 ? v.bottom - 0.1 : z))).gouge > 0.04);
});

test('how a program leaves the piece, from its moves: never lower than it is, and hardly higher', () => {
  const a = all('under_and_front').programs[0], segments = [], at = (h, x, y) => h.z[Math.floor((y - h.lo[1]) / h.span[1] * h.h) * h.w + Math.floor((x - h.lo[0]) / h.span[0] * h.w)];
  eachMove(a.program, (p, q, { rapid, tool, arc }) => {
    const n = arc ? Math.max(4, Math.ceil(Math.abs(arc.sweep) * 20)) : 1, pts = Array.from({ length: n + 1 }, (_v, i) => (arc ? [arc.cx + arc.r * Math.cos(arc.a + arc.sweep * i / n), arc.cy + arc.r * Math.sin(arc.a + arc.sweep * i / n), p[2] + (q[2] - p[2]) * i / n] : i ? q : p));
    segments.push({ type: rapid ? 'rapid' : 'feed', tool, start: p, end: q, points: pts });
  });
  const h = cutHeights({ result: { segments }, workpiece: a.block, tool_table: Object.fromEntries(TOOLS.map((t) => [t.tool, t.diameter])), tool_profiles: Object.fromEntries(TOOLS.map((t) => [t.tool, t.profile])) });
  // (the first one is a drilled hole that ends in metal the front takes later: on its point's slope one square is not quite the other)
  for (const [x, y] of [[1.5, 1], [0.5, 1], [-0.06, 1], [1.5, -0.06]]) assert.ok(at(h, x, y) >= at(a.heights, x, y) - (x === 1.5 && y === 1 ? 0.02 : 0.004) && at(h, x, y) < at(a.heights, x, y) + 0.03, `${x} ${y}: ${at(h, x, y)} ${at(a.heights, x, y)}`);
});

test('the list on the card: which programs are there, which are old, and what comes first', () => {
  const o = { first: TOP, needed: ['-Z', '-Y', '-X'], name: 'PART', file: 'PART.dp', loaded: 'part' }, says = (rows) => rows.map((r) => `${r.side} ${r.state}${r.wait ? ' wait' : ''}`).join(', ');
  assert.equal(says(sideRows(o)), 'Top here, Bottom none, Front none wait, Left none wait');
  const B = { name: 'PART_B', file: 'PART_B.dp', stale: false, at: 1, setup: 'back', script: 'setup("top")\nsetup("back", "-Z")' }, L = { name: 'PART_L', file: 'PART_L.dp', face: '-X', stale: false, at: 2, setup: 'left', script: B.script + '\nsetup("left", "-X")' };
  assert.equal(says(sideRows({ ...o, there: [B] })), 'Top here, Bottom there, Front none, Left none');         // (one from before faces were kept is the opposite one)
  assert.equal(says(sideRows({ ...o, loaded: 'PART_L', there: [L, B] })), 'Top there, Bottom there, Left here, Front none');            // in the order they are cut
  assert.equal(says(sideRows({ ...o, there: [{ ...B, stale: true }, { ...L, stale: true }] })), 'Top here, Bottom old, Front none wait, Left old wait');
  assert.equal(says(sideRows({ ...o, needed: [], there: [{ ...L, stale: true }] })), 'Top here');               // the part needs it no more
  assert.equal(says(sideRows({ ...o, needed: ['-Y'], none: ['-Y'] })), 'Top here');                             // there was nothing to cut
  assert.equal(sideRows({ ...o, there: [B, { ...B, name: 'PART_B2', at: 5 }] })[1].name, 'PART_B2');             // the newest of two
  // what the next one is made from: the setups of all that are there before it
  const c = (more) => chainFor({ script: 'setup("top")', there: [L, B], face: '-Y', opposite: '-Z', ...more });
  assert.deepEqual([c().script, c().before.map((q) => q.name)], [L.script, ['PART_B', 'PART_L']]);
  assert.deepEqual(c({ there: [{ ...L, stale: true }, B] }).before.map((q) => q.name), ['PART_B']);
  assert.deepEqual(c({ there: [] }), { script: 'setup("top")', before: [] });
  assert.deepEqual(c({ face: '-X', loaded: 'PART_L' }).before.map((q) => q.name), ['PART_B']);                  // that very one again
  assert.deepEqual(c({ face: '-X' }).before.map((q) => q.name), ['PART_B']);
  assert.deepEqual(withSetup(L.script, [TOP], '-Y', 'front'), { script: L.script + '\nsetup("front", "-Y", origin="corner")\n', setup: 'front' });
  assert.equal(withSetup('setup("top")\nsetup("front", "-Y", origin="corner")\nsetup("left", "-X", origin="corner")\n', [TOP], '-Y', 'front').setup, 'front');
});

test('conversational: the same sides with the same cuts', () => {
  const a = all('crossing'), b = all('crossing', { out: 'dp' });
  assert.ok(b.ok);
  assert.deepEqual(b.programs.map((p) => [p.side, p.kind, p.cuts.map((c) => c.title)]), a.programs.map((p) => [p.side, 'dp', p.cuts.map((c) => c.title)]));
  assert.match(b.programs[1].program, /SETUP FRONT, -Y UP/);
});

test('a hole the first side has left out is not tapped from the other side, however small it is in its plate', () => {
  const tool = (n, diameter, comment) => ({ tool: n, diameter, comment }), taps = (a) => a.programs.flatMap((p) => p.cuts.filter((c) => /^(TAP|THREAD)/.test(c.title)).map((c) => `${p.side} ${c.count}`)), mine = [tool(7, 0.5, '1/2 end mill'), tool(44, 0.112, '#4-40 tap')];
  const without = makeAll(PARTS.wide_plate.part, { tools: mine, partial: true }), whole = makeAll(PARTS.wide_plate.part, { tools: [...mine, tool(20, 0.089, '#43 drill')], partial: true });
  assert.ok(without.programs[0].ok && without.programs[0].warnings.some((w) => /^Not made: BORE 0\.089/.test(w)), without.programs[0].warnings.join());
  assert.deepEqual([taps(without), taps(whole)], [[], ['Bottom 2']]);
});
