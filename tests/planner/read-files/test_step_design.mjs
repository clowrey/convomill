import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { onlySpecks, thinLeft, openLeft, turnedPart, sideFacing, SIDES, fitsBetter, onlyCorners, cornerRadius, workElsewhere, workLeft, tooBig, blockAround, blockRound, roundAgain, roundFor, roundIn, blockSize, underPart, nameFor, sideChoice, stepScript, stepUnits, turnedBounds, waysToLie } from '../../../planner/read-files/step_design.js';

// a part as mill.py's collect() gives it, from boxes of triangles: [x0 y0 z0 x1 y1 z1, inside out?, sides left out]
function shape(boxes) {
  const verts = [], tris = [], faces = [];
  for (const [x0, y0, z0, x1, y1, z1, out = 1, skip = ''] of boxes) {
    const p = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    const sides = { b: [0, 3, 2, 1], t: [4, 5, 6, 7], f: [0, 1, 5, 4], k: [2, 3, 7, 6], l: [3, 0, 4, 7], r: [1, 2, 6, 5] };
    for (const [name, q] of Object.entries(sides)) {
      if (skip.includes(name)) continue;
      for (const i of q) verts.push(...p[i]);
      tris.push(...(out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]));
      faces.push({ type: 'PLANE', v: 4, t: 2 });
    }
  }
  const all = [0, 1, 2].map((a) => verts.filter((_v, i) => i % 3 === a));
  return { units: 'mm', verts, tris, faces, edges: [], bounds: { min: all.map((v) => Math.min(...v)), max: all.map((v) => Math.max(...v)) } };
}
/** a level face at z with an opening in it, as four flat boxes with one side each */
const ring = ([x0, y0, x1, y1], [a0, b0, a1, b1], z, side) => [[x0, y0, x1, b0], [x0, b1, x1, y1], [x0, b0, a0, b1], [a1, b0, x1, b1]]
  .map(([p, q, r, s]) => [p, q, z, r, s, z, 1, side === 't' ? 'bfklr' : 'tfklr']);
const pocketed = [[0, 0, 0, 80, 50, 20, 1, 't'], ...ring([0, 0, 80, 50], [20, 10, 60, 40], 20, 't'), [20, 10, 12, 60, 40, 20, -1, 't']];
const turned = (res, up) => {        // the same part drawn with another side up
  const m = { '-Z': (x, y, z) => [x, -y, -z], '-Y': (x, y, z) => [x, -z, y], '+X': (x, y, z) => [z, y, -x] }[up];
  const verts = [];
  for (let i = 0; i < res.verts.length; i += 3) verts.push(...m(...res.verts.slice(i, i + 3)));
  const all = [0, 1, 2].map((a) => verts.filter((_v, i) => i % 3 === a));
  return { ...res, verts, bounds: { min: all.map((v) => Math.min(...v)), max: all.map((v) => Math.max(...v)) } };
};

test('the side with the pocket goes up, however the part was drawn', () => {
  const pocket = shape(pocketed);
  assert.equal(sideChoice(pocket)[0].up, '+Z');
  assert.ok(sideChoice(pocket).find((s) => s.up === '-Z').hidden > 0.05);
  for (const up of ['-Z', '-Y', '+X']) assert.equal(sideChoice(turned(pocket, up))[0].up, up);
});

test('with work on two sides it is the one with more of it, never one with nothing to cut', () => {
  const two = shape([[0, 0, 0, 80, 50, 20, 1, 'tb'], ...pocketed.slice(1), ...ring([0, 0, 80, 50], [30, 15, 50, 35], 0, 'b'), [30, 15, 0, 50, 35, 6, -1, 'b']]);
  assert.deepEqual(sideChoice(two).slice(0, 2).map((s) => s.up), ['+Z', '-Z']);
  const through = shape([[0, 0, 0, 80, 50, 20, 1, 'tb'], ...ring([0, 0, 80, 50], [30, 15, 50, 35], 20, 't'), ...ring([0, 0, 80, 50], [30, 15, 50, 35], 0, 'b'), [30, 15, 0, 50, 35, 20, -1, 'tb']]);
  assert.equal(sideChoice(through)[0].up, '+Z');
  assert.equal(sideChoice(turned(through, '-Y'))[0].up, '-Y');           // a hole that goes from front to back
});

test('without anything to tell them apart the flat side and the drawing\'s own top win; the long way goes along X', () => {
  assert.equal(sideChoice(shape([[0, 0, 0, 80, 50, 20]]))[0].up, '+Z');
  assert.deepEqual([sideChoice(shape([[0, 0, 0, 20, 50, 80]]))[0].up, sideChoice(shape([[0, 0, 0, 50, 80, 20]]))[0].turn], ['-X', 90]);
});

test('it does not stand on its corners when it can lie on something flat', () => {
  // a pyramid on its square base: from the front it is seen just as well, but would stand on an edge
  const verts = [], tris = [], faces = [], P = [[0, 0, 0], [80, 0, 0], [80, 80, 0], [0, 80, 0], [40, 40, 60]];
  for (const q of [[0, 3, 2, 1], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]]) { for (const i of q) verts.push(...P[i]); tris.push(0, 1, 2, ...(q.length > 3 ? [0, 2, 3] : [])); faces.push({ type: 'PLANE', v: q.length, t: q.length - 2 }); }
  const sides = sideChoice({ units: 'mm', verts, tris, faces, edges: [], bounds: { min: [0, 0, 0], max: [80, 80, 60] } });
  assert.equal(sides[0].up, '+Z');
  assert.deepEqual(sides.filter((s) => s.stands).map((s) => s.up), ['+Z']);
});

test('turning the box', () => {
  const b = { min: [0, 0, 0], max: [1, 2, 3] };
  assert.deepEqual(turnedBounds(b, '+Z', 90), { min: [-2, 0, 0], max: [0, 1, 3] });
  assert.deepEqual(turnedBounds(b, '-Y').max.map((v) => v + 0), [1, 3, 0]);
  for (const [up] of SIDES) for (const t of [0, 90, 180, 270]) assert.equal(turnedBounds(b, up, t).max.reduce((n, v, i) => n * (v - turnedBounds(b, up, t).min[i]), 1), 6);
});

test('the script', () => {
  assert.match(stepScript({ name: 'a.step', units: 'inch' }), /units\("inch"\)\npart = step\(\) {6}# a.step\n\nsetup\("top", origin="corner"\)\n$/);
  assert.match(stepScript({ up: '-Y', turn: 90, origin: [1, 2.00001, -3] }), /step\(up="-Y", turn=90\)[^]*origin=\(1, 2, -3\)/);
  assert.ok(!/\n.*evil/.test(stepScript({ name: 'a\nevil' }).split('\n').slice(5).join('\n')));
});

test('the block round the part', () => {
  const b = { min: [-10, -5, 0], max: [10, 5, 4] };
  assert.deepEqual(blockAround(b, null, 'mm'), { origin: 'corner', block: null });
  assert.deepEqual(blockAround(b, [10, 10, 4], 'mm'), { origin: 'corner', block: null });          // never smaller than the part
  const r = blockAround(b, [25.4, 12, 5], 'mm');
  assert.deepEqual(r.origin.map((v) => +v.toFixed(6)), [-12.7, -6, 5]);
  assert.deepEqual(r.block.max.map((v) => +v.toFixed(6)), [1, +(12 / 25.4).toFixed(6), 0]);
});

test('the block a program was made in stays round the part when it is made again', () => {
  const at = (origin) => `units("inch")\n\nsetup("top", origin=${origin})\n`, wp = { min: [-0.25, -0.25, -0.8], max: [4.75, 4.75, 0.06] }, near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-5, `${a} ${b}`));
  const r = blockRound(at('"corner"'), [4.5, 4.5, 0.75], wp, 'inch');
  assert.deepEqual(r, { origin: 'corner', units: 'inch', part: [4.5, 4.5, 0.75], size: ['5', '5', '0.86'], block: wp, plate: '' });
  assert.equal(roundAgain(r, [4.5, 4.5, 0.75], 'inch'), r);
  const more = roundAgain(r, [6, 4.5, 1], 'inch');          // as much more than the part as before
  assert.deepEqual([more.size, more.part], [['6.5', '5', '1.11'], [6, 4.5, 1]]);
  near(more.block.min, [-0.25, -0.25, -1.05]);
  near(more.block.max, [6.25, 4.75, 0.06]);
  const mm = blockRound(at('"center"'), [60, 40, 20], { min: [-31 / 25.4, -21 / 25.4, -21 / 25.4], max: [31 / 25.4, 21 / 25.4, 1 / 25.4] }, 'mm');
  assert.deepEqual([mm.size, mm.origin], [['62', '42', '22'], 'center']);
  near(roundAgain(mm, [80, 40, 20], 'mm').block.max, [41 / 25.4, 21 / 25.4, 1 / 25.4]);
  // as big as the part, its own corner is the zero, smaller than the part, or none
  assert.equal(blockRound(at('"corner"'), [5, 4, 1], { min: [0, 0, -1], max: [5, 4, 0] }, 'inch'), null);
  assert.equal(blockRound(at('(-0.25, -0.25, 0.06)'), [4.5, 4.5, 0.75], wp, 'inch'), null);
  assert.equal(blockRound(at('"corner"'), [5, 4.5, 0.75], wp, 'inch'), null);
  assert.equal(blockRound(at('"corner"'), [4.5, 4.5, 0.75], null, 'inch'), null);
});

test('the block round the part is the same metal in the other unit, and back again', () => {
  const wp = { min: [-0.25, -0.25, -0.8], max: [4.75, 4.75, 0.06] }, r = blockRound('\nsetup("top", origin="corner")', [4.5, 4.5, 0.75], wp, 'inch'), mm = roundIn(r, 'mm');
  assert.deepEqual([mm.size, mm.block, mm.units], [['127', '127', '21.844'], wp, 'mm']);
  assert.equal(roundAgain(mm, [114.3, 114.3, 19.05], 'mm'), mm);
  assert.deepEqual(roundIn(mm, 'inch').size, r.size);
  // the part's own sizes are rounded in the other unit: the rim stays
  assert.deepEqual(roundAgain(mm, [114, 114.3, 19], 'mm').size, ['126.7', '127', '21.794']);
  // a drawing that is read in the other unit, and whose thickness is still to be typed
  assert.equal(roundAgain(r, [4.5, 4.5, NaN], 'inch'), r);
  assert.deepEqual(roundAgain(r, [114.3, 114.3, NaN], 'mm').size, mm.size);
});

test('several out of one plate: the plate is not the block round one part', () => {
  const at = '\nsetup("top", origin="corner")', part = [2.5, 2, 0.5], plate = { min: [0, 0, -0.5], max: [4.5, 6.75, 0] }, thick = { min: [0, 0, -0.8], max: [4.5, 6.75, 0.06] }, two = { way: 'plate', nx: 1, ny: 2, count: 2, given: false };
  // worked out: it is worked out again
  assert.equal(blockRound(at, part, plate, 'inch', two), null);
  // the same, of thicker metal: that is kept, and nothing is said of its width
  const r = blockRound(at, part, thick, 'inch', two), more = roundAgain(r, [2.5, 3, 0.5], 'inch');
  assert.deepEqual([r.plate, r.size, more.size], ['free', ['', '', '0.86'], ['', '', '0.86']]);
  assert.deepEqual(roundFor(more, two), { origin: 'corner', block: { min: [0, 0, -0.8], max: [2.5, 3, 0.06] } });
  // typed: it stays as wide as it is, and the zero at its corner
  const typed = blockRound(at, part, plate, 'inch', { ...two, given: true }), wider = roundAgain(typed, [2.5, 3, 0.75], 'inch');
  assert.deepEqual([typed.plate, typed.size, wider.size], ['typed', ['4.5', '6.75', '0.5'], ['4.5', '6.75', '0.75']]);
  assert.deepEqual(roundFor(wider, two), { origin: 'corner', block: { min: [0, 0, -0.75], max: [4.5, 6.75, 0] } });
  assert.deepEqual(roundFor(wider, null).block, { min: [0, 0, -0.75], max: [2.5, 3, 0] });
  // in vises there is a block round each of them; and the rim of one is no plate for two
  const rim = { min: [-0.25, -0.25, -0.55], max: [2.75, 2.25, 0.06] }, one = blockRound(at, part, rim, 'inch'), vises = blockRound(at, part, rim, 'inch', { way: 'vises', nx: 2, ny: 1, count: 2 });
  assert.deepEqual(vises, one);
  assert.deepEqual([roundFor(one, null).block, roundFor(one, { way: 'vises' }).block, roundFor(one, two).block], [rim, rim, { min: [0, 0, -0.55], max: [2.5, 2, 0.06] }]);
});

test('how a drawing lies under a program that is there', () => {
  const b = { min: [0, 0, 0], max: [20, 50.8, 101.6] };                 // standing up; the program's block is 4 x 2 x 0.787 in
  const ways = waysToLie(b, { min: [0, 0, -20 / 25.4], max: [4, 2, 0] }, 'mm');
  const faced = waysToLie({ min: [0, 0, 0], max: [80, 50, 20] }, { min: [0, 0, -21 / 25.4], max: [80 / 25.4, 50 / 25.4, 0] }, 'mm', { level: -1 / 25.4 });
  assert.ok(faced.some((q) => q.up === '+Z' && Math.abs(q.origin[2] - 21) < 1e-6));         // its top a millimetre below the raw block's
  assert.ok(ways.length >= 2 && ways.every((w) => w.off < 1e-6 && /X/.test(w.up) && w.origin === 'corner'));
  const mid = waysToLie({ min: [0, 0, 0], max: [4, 2, 1] }, { min: [-2, -1, -1], max: [2, 1, 0] }, 'inch')[0];
  assert.deepEqual([mid.up, mid.turn, mid.origin], ['+Z', 0, 'center']);
  const big = waysToLie({ min: [0, 0, 0], max: [4, 2, 1] }, { min: [0, 0, -1.1], max: [4.2, 2.2, 0] }, 'inch')[0];
  assert.deepEqual(big.origin.map((v) => +v.toFixed(6)), [-0.1, -0.1, 1]);
});

test('a drawing with inches and millimetres mixed up', () => {
  assert.equal(tooBig([4, 3, 1], [30, 20, 18]), '');
  assert.match(tooBig([101.6, 3, 1], [30, 20, 18]), /101\.6 .*2581 .* reaches in X\./);
  assert.equal(tooBig([101.6, 3, 1], null), '');
  assert.match(stepScript({ up: '-Y', size: '1/25.4' }), /step\(up="-Y", size=1\/25\.4\)/);
});

test('units and names', () => {
  assert.equal(stepUnits("#10=(CONVERSION_BASED_UNIT('INCH',#11) LENGTH_UNIT() NAMED_UNIT(#12));"), 'inch');
  assert.equal(stepUnits("#10=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.)); #11=(CONVERSION_BASED_UNIT('DEGREE',#9)"), 'mm');
  assert.deepEqual(['Bracket v2 (final).STEP', 'ü.stp', '..', 'a'.repeat(60) + '.step'].map((x) => nameFor(x)), ['BRACKET', 'U', 'PART', 'AAAAAAAA']);
  assert.deepEqual([nameFor('Clamp body, left hand.step', '_B', 'ngc'), nameFor('Bracket v2 (final).STEP', '', 'ngc')], ['CLAMP_BODY_LEFT_HA_B', 'BRACKET_V2_FINAL']);
  assert.deepEqual([nameFor('Clamp body.step', '_B'), nameFor('Clamp body.step', '_B12')], ['CLAMP_B', 'CLAM_B12']);
});

test('work on another side is named, however small', () => {
  const through = [[0, 0, 0, 80, 50, 20, 1, 'tb'], ...ring([0, 0, 80, 50], [30, 15, 50, 35], 20, 't'), [30, 15, 0, 50, 35, 20, -1, 'tb']];
  const plain = shape([...through, ...ring([0, 0, 80, 50], [30, 15, 50, 35], 0, 'b')]);
  assert.equal(workElsewhere(sideChoice(plain), '+Z'), '');
  const small = shape([...pocketed.slice(0, 1).map((q) => [...q.slice(0, 7), 'tb']), ...pocketed.slice(1), ...ring([0, 0, 80, 50], [5, 5, 9, 9], 0, 'b'), [5, 5, 0, 9, 9, 3, -1, 'b']]);
  assert.equal(workElsewhere(sideChoice(small), '+Z'), 'bottom');
});

test('missing work is not turned out of sight, and a program for the other side is still found', () => {
  assert.ok(fitsBetter({ gouge: 0, left: 0.3, hidden: 0 }, { gouge: 0, left: 0, hidden: 0.1 }));       // a pocket nobody cut
  assert.ok(fitsBetter({ gouge: 0, left: 0, hidden: 0.1 }, { gouge: 0.3, left: 0.2, hidden: 0 }));     // cut where there is metal: it lies the other way
  assert.ok(fitsBetter({ gouge: 0, left: 0.1, hidden: 0 }, { gouge: 0, left: 0.2, hidden: 0 }));
});

test('corners are told from holes and pockets nobody made', () => {
  const cell = 0.003, of = (...spots) => ({ cell, spots });
  assert.ok(onlyCorners(of({ w: 0.09, h: 0.09, area: 0.0018 }, { w: 0.006, h: 0.003, area: 1e-5 }), 0.094));
  assert.ok(!onlyCorners(of({ w: 0.09, h: 0.09, area: 0.0018 }, { w: 0.2, h: 0.2, area: 0.031 }), 0.094));        // a 0.2 hole
  assert.ok(!onlyCorners(of({ w: 0.1, h: 0.1, area: 0.00785 }), 0.094));                                           // a small one
  assert.ok(!onlyCorners(of({ w: 1, h: 0.01, area: 0.01 }), 0.094));                                               // a strip along a wall
});

test('a hole down in a narrow slot is no work for another side', () => {
  const fins = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_fins.json', import.meta.url), 'utf8'));
  assert.equal(workLeft(fins, '+Z'), '');
  assert.notEqual(workLeft(fins, '+Y'), '');
});

test('the block as it comes, and what a vise needs under the part', () => {
  const part = [80, 47, 11.5];
  assert.equal(blockSize('part', part, 'mm'), null);
  assert.deepEqual(blockSize('saw', part, 'mm'), [86, 53, 13]);
  assert.deepEqual(blockSize('bar', part, 'mm'), [86, 50, 15]);
  assert.equal(underPart(0, 'mm'), 0);
  const u = underPart(6, 'mm');
  assert.equal(u, 7.3);
  assert.deepEqual(blockSize('part', part, 'mm', u), [80, 47, 18.8]);
  assert.deepEqual(blockSize('bar', part, 'mm', u), [86, 50, 20]);
  assert.deepEqual(blockSize('bar', [3.1, 1.9, 0.45], 'inch'), [3.375, 2.25, 0.5]);
  assert.deepEqual(blockSize('saw', [3.1, 1.9, 0.45], 'inch'), [3.375, 2.25, 0.5]);
  assert.deepEqual(blockSize('bar', [30, 20, 9], 'inch').map((v, i) => v > [30, 20, 9][i]), [true, true, true]);       // bigger than any bar
  // the part lies that much over the bottom, and the rest is to face off
  const r = blockAround({ min: [0, 0, 0], max: part }, [86, 50, 20], 'mm', u);
  assert.deepEqual(r.origin.map((v) => +v.toFixed(3)), [-3, -1.5, 12.7]);
  assert.match(stepScript({ units: 'mm', origin: r.origin, grip: 6 }), /setup\("top", origin=\(-3, -1\.5, 12\.7\)\)\nvise\(jaws="Y", grip=6\)\n$/);
});

test('the side that is clicked in the view is the one that goes up, however the part lies now', async () => {
  const { placePart } = await import('../../../planner/part_geom.js');
  // a box with a mark: each of its faces as two triangles
  const P = [[0, 0, 0], [4, 0, 0], [4, 3, 0], [0, 3, 0], [0, 0, 2], [4, 0, 2], [4, 3, 2], [0, 3, 2]], quads = { '-Z': [0, 3, 2, 1], '+Z': [4, 5, 6, 7], '-Y': [0, 1, 5, 4], '+X': [1, 2, 6, 5], '+Y': [2, 3, 7, 6], '-X': [3, 0, 4, 7] };
  const verts = [], tris = [], faces = [];
  for (const q of Object.values(quads)) { for (const i of q) verts.push(...P[i]); tris.push(0, 1, 2, 0, 2, 3); faces.push({ type: 'PLANE', v: 4, t: 2 }); }
  const box = { units: 'inch', verts, tris, faces, edges: [], bounds: { min: [0, 0, 0], max: [4, 3, 2] }, threads: [], setups: [] };
  // (the one function of the view that has no view in it)
  const src = fs.readFileSync(new URL('../../../simulator/next_stage.js', import.meta.url), 'utf8'), body = src.slice(src.indexOf('export function facing('), src.indexOf('export function createStage(')), { facing } = await import(`data:text/javascript,${encodeURIComponent(body)}`);
  for (const [up] of SIDES) for (const turn of [0, 90, 180, 270]) {
    const placed = placePart(turnedPart(box, up, turn), { name: 'top', face: '+Z', origin: 'corner' }, 'inch'), b = placed.bounds, mid = [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2);
    assert.deepEqual(b.min.slice(0, 2).map((v) => Math.abs(+v.toFixed(6))), [0, 0]);
    // from above: the side that is up
    assert.equal(sideFacing(facing(placed, { o: [mid[0], mid[1], 50], dir: [0, 0, -1] }), up, turn), up);
    // from the front: that side then goes up, and is seen from above
    const front = sideFacing(facing(placed, { o: [mid[0], -50, mid[2]], dir: [0, 1, 0] }), up, turn), then = placePart(turnedPart(box, front, 0), { name: 'top', face: '+Z', origin: 'corner' }, 'inch');
    assert.notEqual(front, up);
    assert.equal(sideFacing(facing(then, { o: [(then.bounds.min[0] + then.bounds.max[0]) / 2, (then.bounds.min[1] + then.bounds.max[1]) / 2, 9], dir: [0, 0, -1] }), front, 0), front);
    assert.equal(facing(placed, { o: [mid[0] + 90, mid[1], 50], dir: [0, 0, -1] }), null);
  }
  assert.equal(sideFacing([0.7, 0, 0.7], '+Z', 0), null);
});

test('specks are told from metal that is left on', () => {
  const r = (left, w, h, leftVolume = 2e-5) => ({ left, leftVolume, cell: 0.005, spots: [{ w: 0.005, h: 0.004, area: 2e-5 }, { w, h, area: w * h / 2 }] });
  assert.deepEqual([r(0.021, 0.02, 0.004), r(0.021, 0.2, 0.004), r(0.2, 0.02, 0.004), r(0.021, 0.02, 0.004, 0.01), { left: 0, leftVolume: 0, spots: [] }].map(onlySpecks), [true, false, false, false, false]);
});

test('a bar with work on two faces lies on one of them, and does not stand on its end', () => {
  const h = (long) => shape([[0, 19, 10, long, 57, 30, 1, 'fk'], ...[[0, 19, 'k'], [57, 76, 'f']].flatMap(([a, b, web]) => [[0, a, 0, long, b, 10, 1, 't'], [0, a, 10, long, b, 30, 1, `tb${web}`], [0, a, 30, long, b, 40, 1, 'b']])]);
  const sides = sideChoice(h(200));
  assert.deepEqual(sides.slice(0, 2).map((s) => s.up), ['+Z', '-Z']);
  assert.ok(sides[0].hidden > 0.1 && sides.find((s) => s.up === '-X').hidden < 1e-6);
  assert.equal(sideChoice(h(25))[0].up, '-X');                   // a slice of it is cut from its end
});

test('a hair along a wall is said as thin as it is, not as a lump as high as the wall; and what lies open on this side is told from what does not', () => {
  const cell = 0.00308, hair = { left: 0.315, leftVolume: 8e-4, cell, spots: [{ w: 0.0154, h: 0.246, area: 0.00158 }, { w: 0.178, h: 0.0092, area: 0.00106 }, { w: cell, h: cell, area: cell * cell }] };
  assert.ok(thinLeft(hair) > 0.005 && thinLeft(hair) < 0.008, String(thinLeft(hair)));
  assert.equal(openLeft(hair), false);
  const strips = { left: 0.2, leftVolume: 2, cell: 0.005, spots: [{ w: 1, h: 5, area: 5 }] };
  assert.equal(thinLeft(strips), 0);
  assert.equal(openLeft(strips), true);
  // (a whole face a hair too high is no skin along a wall)
  assert.equal(thinLeft({ left: 0.006, cell: 0.005, spots: [{ w: 6, h: 4, area: 24 }] }), 0);
  assert.equal(thinLeft({ left: 0.1, cell: 0.005, spots: [{ w: 0.05, h: 0.3, area: 0.015 }] }), 0);
});

test('the corners that keep a cutter\'s radius: said of the program, or only of one of its cuts', () => {
  const table = { 7: 0.5, 110: 0.2031 }, cuts = [{ tool: 7, notes: [] }, { tool: 110, notes: ["its sharp inside corners keep the cutter's radius, 0.1016"] }];
  // (a window with five corners said "Leaves 0.375 in of metal on", which is all of the plate's height, for the small rounds in them)
  assert.equal(cornerRadius([], table, cuts), 0.2031 / 2);
  assert.equal(cornerRadius(['WALLS: T7 leaves its radius in the inside corners, as at X1 Y1'], table, cuts), 0.25);
  assert.equal(cornerRadius(null, table), 0);
  assert.equal(cornerRadius([], table, [{ ...cuts[1], skip: true }]), 0);
});
