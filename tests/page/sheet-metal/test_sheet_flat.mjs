// Sheet metal parts laid flat (page/sheet-metal/sheet_flat.js), checked, written as DXF and drawn. tests/test-data/parts-in-python/sheet_parts.py drew the parts with build123d's own sheet tools
// from sizes that say what each flat has to be; test_sheet_metal.py holds that fixture, the files and the way back against the solids themselves
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { layFlat, CantLay, usualK, bendLength, kOf, kindOf, metalOn, sheetWords, sheetLike, marksOf, foldBack, inSheet, LAYERS } from '../../../page/sheet-metal/sheet_flat.js';
import { checks, sizesToMeasure, afterCutting } from '../../../page/sheet-metal/sheet_check.js';
import { dxfOf, nestFlats, inUnits } from '../../../page/sheet-metal/sheet_dxf.js';
import { drawingHtml, flatPicture } from '../../../page/sheet-metal/sheet_drawing.js';
import { parseDxf, loopsOf } from '../../../planner/read-files/dxf.js';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const { parts, refused } = FIXTURE('sheet_parts'), K = 0.4;
const unitsOf = (n) => (parts[n].known.inch ? 'inch' : 'mm'), lay = (n, o = {}) => layFlat(parts[n].look, { units: unitsOf(n), k: K, material: 'steel', ...o });
const close = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what}: ${a}, not ${b}`);

test('every flat has the size, the openings and the bends that it was drawn for', () => {
  assert.ok(Object.keys(parts).length >= 15);
  for (const [n, { known }] of Object.entries(parts)) {
    const f = lay(n), per = f.per;
    if (known.size) [...known.size].sort((a, b) => b - a).forEach((v, i) => close(f.size[i], v, 2e-5 * per, `${n} size`));
    if (known.area) close(f.area, known.area, 2e-5 * f.area, `${n} area`);
    // what build123d's own way of laying it flat comes to
    if (known.theirs) { [...known.theirs.size].sort((a, b) => b - a).forEach((v, i) => close(f.size[i], v, 2e-4 * per, `${n} size, theirs`)); close(f.area, known.theirs.area, 1e-5 * f.area, `${n} area, theirs`); }
    assert.equal(f.loops.length - 1, known.holes, `${n} openings`);
    const said = (l) => l.map(([a, r, up]) => `${a.toFixed(1)} ${r.toFixed(4)} ${up}`).sort();
    assert.deepEqual(said(f.bends.map((b) => [b.angle, b.r, b.up])), said(known.bends), `${n} bends`);
    assert.deepEqual(f.bends.map((b) => b.n), f.bends.map((_b, i) => i + 1));
    assert.equal(parts[n].look.sunk.length, known.sunk || 0);
    // no line of a bend outside of the metal, and none missing
    for (const b of f.bends) for (const [p, q] of b.lines) assert.ok(inSheet(f.loops, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]));
  }
});
test('its metal is that of the bent part: flats and bends times thickness are the volume', () => {
  for (const [n, { look, volume, known }] of Object.entries(parts)) {
    const f = lay(n);
    // the middle of the sheet keeps its volume: laid flat with K 0.5 it is area x thickness
    const half = lay(n, { k: 0.5 }), sunk = look.sunk.length ? null : half.area * half.t;
    if (sunk !== null) close(sunk, volume, 3e-5 * volume, `${n} volume`);
    assert.ok(f.area <= half.area + 1e-9 || !known.bends.length);
  }
});
test('holes are where they belong', () => {
  const f = lay('one_bend');
  for (const [r, x, y] of parts.one_bend.known.round) {
    // seen from either end it is the same part
    const at = f.loops.filter((l) => l.round && Math.abs(l.round.r - r) < 1e-6).map((l) => l.round.c);
    assert.ok(at.some((c) => [x, f.size[0] - x].some((v) => Math.abs(c[0] - v) < 1e-4) && [y, f.size[1] - y].some((v) => Math.abs(c[1] - v) < 1e-4)), `${r}: ${JSON.stringify(at)}, not ${x} ${y}`);
  }
});
test('K-factor, allowance and deduction say the same thing', () => {
  const b = parts.one_bend.look.bends[0], t = 3, one = bendLength(b, t, { k: K }), bd = 2 * (b.r + t) - one;
  close(one, Math.PI / 2 * (3 + K * 3), 1e-6);
  const kind = kindOf(b, 25.4), sizes = [{ k: K }, { ba: one }, { bd }].map((q) => lay('one_bend', { own: { [kind]: q }, k: 0 }).size[0]);
  sizes.forEach((v) => close(v, sizes[0], 1e-9));
  close(kOf(b, t, one), K, 1e-9);
  // the same with sizes measured outside: 80 + 3 + 3 and 25 + 3 + 3 less the deduction
  close(sizes[0], 86 + 31 - bd, 1e-6);
  assert.throws(() => lay('one_bend', { own: { [kind]: { ba: 40 } } }), /can't be the length/);
  assert.ok(usualK('aluminum', 1, 2) < usualK('steel', 1, 2) && usualK('steel', 1, 2) < usualK('steel', 4, 2) && usualK('steel', 40, 2) === 0.5);
});
test('what can\'t be laid flat is refused, and it says why', () => {
  for (const [n, { why, look }] of Object.entries(refused)) {
    let text = look.no || '';
    if (look.t) try { layFlat(look, { units: 'mm', k: K }); } catch (e) { assert.ok(e instanceof CantLay, e.stack); text = e.message; }
    assert.ok(text.includes(why), `${n}: "${text}", not "${why}"`);
  }
});
test('a DXF at true size: read back it is the same part', () => {
  // (dxf.js takes many short lines round a circle for that circle, on purpose: test_sheet_metal.py reads that one)
  for (const n of Object.keys(parts).filter((q) => q !== 'many_sides')) {
    const f = lay(n), units = unitsOf(n), text = dxfOf([{ flat: f }], { units, notes: ['K 0.4'] });
    assert.ok(!/NaN|undefined|Infinity/.test(text), n);
    // (its bend lines are on a layer that is not cut)
    const got = loopsOf(parseDxf(new TextEncoder().encode(text)), units), areas = got.loops.map((l) => l.area).sort((a, b) => b - a);
    assert.equal(got.loops.length, f.loops.length, n);
    close(areas[0] - areas.slice(1).reduce((s, v) => s + v, 0), f.area, 2e-5 * f.area, `${n} area`);
    assert.equal(parseDxf(new TextEncoder().encode(text)).unit, units);
    const layers = text.split('\n').filter((_l, i, all) => all[i - 1] === '8');
    assert.equal(layers.filter((l) => l === LAYERS.bend).length, f.bends.reduce((s, b) => s + b.lines.length, 0));
    // round holes are circles, and arcs are arcs: no hole is a row of short lines
    assert.equal((text.match(/\nCIRCLE\n/g) || []).length, f.loops.filter((l) => l.round).length);
  }
  assert.match(dxfOf([{ flat: lay('round_corners') }], { units: 'mm' }), /\n42\n0\.41421356\n/);          // a quarter of a circle
  assert.match(dxfOf([{ flat: lay('tab_inch') }], { units: 'inch' }), /\$INSUNITS\n70\n1\n/);
});
test('seen from the other side it is the mirror image, its bends the other way', () => {
  const a = lay('z'), b = lay('z', { over: true }), u = lay('u'), v = lay('u', { over: true });
  assert.deepEqual(a.size, b.size);
  assert.deepEqual([u, v].map((f) => f.bends.map((q) => q.up)), [[true, true], [false, false]]);
  const c = lay('cut_flange'), d = lay('cut_flange', { over: true }), first = (f) => f.loops[0].pts.map((p) => p.map((x) => x.toFixed(3)).join()).sort().join(' ');
  assert.notEqual(first(c), first(d));
  close(c.area, d.area, 1e-6);
});
test('folded back, a point of the flat is on the part', () => {
  // (test_sheet_metal.py holds many against the solids; here: the far edge of a 25 long flange stands 25 + 3 + 3 over the outside)
  const n = 'one_bend', f = lay(n), look = parts[n].look, ends = [[0.001, 25], [f.size[0] - 0.001, 25]].map((p) => foldBack(look, f, p));
  const [flange] = ends.filter((e) => Math.abs(e.n[2]) < 0.1);
  close(flange.p[2], 28, 0.01);
});
test('the usual rules, each where it belongs', () => {
  for (const [n, { known }] of Object.entries(parts)) {
    const says = checks(parts[n].look, lay(n), 'steel').join('\n');
    for (const want of (known.says || '').split(';').filter(Boolean)) assert.ok(says.includes(want), `${n}: ${want} in ${says}`);
    if (!known.says) assert.equal(says, '', n);
  }
  assert.match(checks(parts.u.look, lay('u'), 'aluminum').join(), /^$/);
  // a deduction that is counted another way (over 90 degrees some count to the curve, not to the sharp corner) comes out as an odd K-factor
  const b = parts.two_radii.look.bends.find((q) => q.angle > 100), bd = 2 * (b.r + 2) - bendLength(b, 2, { k: K }), wrong = lay('two_radii', { own: { [kindOf(b, 25.4)]: { ba: b.angle * Math.PI / 180 * (b.r + 0.9 * 2) } } });
  assert.throws(() => lay('two_radii', { own: { [kindOf(b, 25.4)]: { bd } } }), /can't be the length/);
  assert.match(checks(parts.two_radii.look, wrong, 'steel').join(), /K-factor of 0\.90\. Usual: 0\.3 to 0\.5/);
  assert.match(checks(parts.box.look, { ...lay('box'), t: 5 }, 'aluminum').join(), /tight radius/);
});
test('the sizes to measure on the bent part', () => {
  const of = (n, box) => sizesToMeasure(parts[n].look, lay(n), box).map((q) => [q.what, q.sizes || +q.size.toFixed(4)]);
  assert.deepEqual(of('u', [72, 40, 36]), [['From bend 1 to bend 2, outside', 72], ['Flange beyond bend 1, outside', 36], ['Flange beyond bend 2, outside', 36], ['Bent, over all', [72, 40, 36]]]);
  assert.deepEqual(of('flat'), []);
  assert.deepEqual(of('step').map((q) => q[1]).sort((a, b) => a - b), [25, 30, 65]);
  assert.deepEqual(afterCutting(lay('countersunk')), ['Countersink 90\u00b0 to 10, hole 5, from this side']);
  assert.deepEqual(afterCutting(lay('flat'), [{ thread: 'M6x1', drill: 5 }, { thread: 'M6x1', drill: 5 }, { name: 'reamed', dia: 6.012 }]), ['2 \u00d7 Tap M6x1, hole 5', 'Ream to 6.012: the DXF has the hole at this size, have it cut smaller']);
  assert.deepEqual(afterCutting(lay('countersunk_both')).sort(), ['Countersink 90\u00b0 to 7, hole 5, from this side', 'Countersink 90\u00b0 to 8, hole 5, from the other side']);
  // a flange with a round end is as long as its end reaches, not as its straight sides are: 40 + 3 + 2
  assert.deepEqual(of('round_end').map((q) => q[1]).sort((a, b) => a - b), [45, 65]);
  assert.deepEqual(afterCutting(lay('counterbored')), ['Counterbore 12, 3 deep, hole 6, from this side']);
});
test('several on a sheet: none over another, the gap between them, all at true size', () => {
  const flat = lay('one_bend'), other = lay('round_corners'), items = [{ flat, count: 5 }, { flat: other, count: 7 }], r = nestFlats(items, { units: 'mm', gap: 3, rim: 6, sheet: [400, 300] });
  assert.equal(r.sheets.length, 1);
  const boxes = r.sheets[0].places.map((q) => { const [w, h] = q.flat.size; return q.turn === 90 ? [q.x - h, q.y, q.x, q.y + w] : [q.x, q.y, q.x + w, q.y + h]; });
  assert.equal(boxes.length, 12);
  boxes.forEach((a, i) => {
    assert.ok(a[0] > 6 - 1e-6 && a[1] > 6 - 1e-6 && a[2] < 394 + 1e-6 && a[3] < 294 + 1e-6, JSON.stringify(a));
    boxes.slice(i + 1).forEach((b) => assert.ok(Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]) > 3 - 1e-6, `${a} and ${b}`));
  });
  const got = loopsOf(parseDxf(new TextEncoder().encode(dxfOf(r.sheets[0].places, { units: 'mm' }))), 'mm');
  assert.equal(got.loops.length, 5 * flat.loops.length + 7 * other.loops.length);
  // on a small sheet there are more sheets, and none of a part that is too big for it
  const small = nestFlats(items, { units: 'mm', gap: 3, rim: 6, sheet: [140, 130] });
  assert.equal(small.sheets.reduce((s, q) => s + q.places.length, 0), 12);
  assert.ok(small.sheets.length > 2 && !small.left.length);
  assert.deepEqual(nestFlats([items[0]], { units: 'mm', gap: 3, rim: 6, sheet: [60, 60] }).left, [{ i: 0, n: 5 }]);
  // four that lie two by two
  assert.equal(nestFlats([{ flat: lay('tab_inch'), count: 4 }], { units: 'inch', gap: 0.125, rim: 0.25, sheet: [12, 8] }).sheets.length, 1);
  assert.throws(() => nestFlats([{ flat, count: 101 }], { units: 'mm', gap: 3, rim: 6 }), /No more than 100/);
  close(Math.max(...nestFlats([{ flat, count: 1 }], { units: 'mm', gap: 3, rim: 6 }).sheets[0].size), flat.size[0] + 12, 1.01);
  close(inUnits(flat, 'inch').size[0] * 25.4, flat.size[0], 1e-9);
});
test('a flat drawing to mill: its bend lines are left out, its relief cuts are not', () => {
  const box = (layer, x, y, w) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w]].flatMap(([a, b], i, q) => { const [c, d] = q[(i + 1) % 4]; return ['0', 'LINE', '8', layer, '10', a, '20', b, '11', c, '21', d]; });
  const read = (...more) => loopsOf(parseDxf(new TextEncoder().encode(['0', 'SECTION', '2', 'ENTITIES', ...box('CUT', 0, 0, 100), ...more, '0', 'ENDSEC', '0', 'EOF'].join('\n'))), 'mm').loops.length;
  for (const l of ['BEND_RELIEF', 'Bend relief', 'BEND-NOTCH']) assert.equal(read(...box(l, 40, 40, 5)), 2, l);
  for (const l of ['BEND', 'BEND_LINES', 'BENDS', 'BEND UP']) assert.equal(read(...box(l, 40, 40, 5)), 1, l);
});
test('the page to print says it all', () => {
  const n = 'one_bend', flat = lay(n), sheets = nestFlats([{ flat, count: 3 }], { units: 'mm', gap: 3, rim: 6 }).sheets;
  const html = drawingHtml({ name: 'A <b>', from: 'a.step', date: 'today', material: 'Mild steel', flat, sheet: parts[n].look, box: [86, 50, 31], warnings: ['Look & see'], count: 3, sheets, names: ['A'] });
  for (const want of ['A &lt;b&gt;', 'Look &amp; see', '90\u00b0', 'Up', '0.400', 'Mild steel, 3 mm thick', 'true size', '86 \u00d7 50 \u00d7 31', '3 \u00d7 A']) assert.ok(html.includes(want), want);
  assert.ok(!/NaN|undefined/.test(html));
  for (const k of Object.keys(parts)) assert.ok(!/NaN|undefined|Infinity/.test(flatPicture(lay(k))), k);
});
test('engraving goes on a layer of its own, on the side that is up', () => {
  const look = parts.flat.look, line = { face: '+Z', kind: 'text', z: 3, strokes: [[[0, 0], [10, 0], [10, 10, 10, 5, 1]]] }, marks = marksOf({ engravings: [line, { ...line, kind: 'carve' }] });
  assert.equal(marks.length, 1);
  const top = layFlat(look, { units: 'mm', marks }), text = dxfOf([{ flat: top }], { units: 'mm' });
  assert.equal(top.marks.length, 1);
  assert.equal(top.hiddenMarks, 0);
  assert.ok(text.includes(`\nPOLYLINE\n8\n${LAYERS.mark}\n`));
  const w = (l) => Math.max(...l.map((p) => p[0])) - Math.min(...l.map((p) => p[0]));
  close(w(top.marks[0]), 15, 0.05);
  // it reads from left to right, whichever face is the bigger one
  assert.ok(top.marks[0][1][0] > top.marks[0][0][0]);
  const under = layFlat(look, { units: 'mm', marks: marksOf({ engravings: [{ ...line, face: '-Z', z: 0 }] }) });
  assert.equal(under.marks.length, 1);
  assert.ok(under.marks[0][1][0] > under.marks[0][0][0] && Math.abs(under.marks[0][1][1] - under.marks[0][0][1]) < 1e-9);
  // and beside a cut that is off its face nothing is made up
  assert.equal(layFlat(look, { units: 'mm', marks: marksOf({ engravings: [{ ...line, z: 1 }] }) }).marks.length, 0);
});
test('a quick look tells sheet from what is milled', () => {
  const like = (n) => sheetLike({ units: 'inch', volume: 1, ...FIXTURE(n) });
  for (const n of ['part_deep', 'part_curves', 'part_dowel']) assert.equal(like(n), null, n);
  assert.equal(sheetWords(0.125, 3, 'inch'), 'Sheet part, 0.125 in, 3 bends');
  assert.equal(sheetWords(3, 0, 'mm'), 'Sheet part, 3 mm, flat');
  assert.deepEqual(metalOn([[-1, 1], [5, 1]], [{ pts: [[0, 0], [4, 0], [4, 4], [0, 4]] }, { pts: [[1, 0.5], [2, 0.5], [2, 2], [1, 2]] }]).map((l) => l.map((p) => +p[0].toFixed(6))), [[0, 1], [2, 4]]);
});
