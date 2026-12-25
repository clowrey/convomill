import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, SCREWS, apart, asks, away, buildScript, copyShape, countFrom, drawn, inUnits, isBuilt, layOut, look, measures, newForm, newShape, pulled, readScript, screwSizes, strangeIn, textLength, typed, whole, within } from '../../../page/build-by-hand/build_design.js';
import { buildBehind, buildBox, createDraft, newBuild, plateSize, pythonOf, stopping, warnings, writtenAnew } from '../../../page/build-by-hand/next_build.js';
import { pictureNodes } from '../../../page/build-by-hand/build_picture.js';
import { hands, windowOf } from '../../helpers/build_window.mjs';
import { resizeScript, scriptSizes, withSetup } from '../../../page/part/part_sizes.js';
import { sayHoles } from '../../../planner/read-program/part_cuts.js';
import { randomForm } from '../../helpers/built_parts.mjs';
import { createPage } from '../../helpers/fake_page.mjs';

const plate = (over = {}, units = 'inch') => { const f = newForm(units); Object.assign(f.plate, over); return f; };
/** a form with these shapes: [kind, its fields that are other ones than at the start] */
const form = (list, over = {}, units = 'inch') => { const f = plate(over, units); for (const [kind, more] of list) f.shapes.push({ ...newShape(kind, f), ...more }); return f; };
const errors = (f) => look(f).wrong.filter((q) => !q.warn).map((q) => q.text), warns = (f) => look(f).wrong.filter((q) => q.warn).map((q) => q.text);
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
const hole = (more) => ['hole', { lay: 'one', x: '2', y: '1.5', ...more }], pocket = (more) => ['pocket', { x: '2', y: '1.5', w: '2', h: '1', r: '0.25', deep: 'depth', depth: '0.25', ...more }];

// ------------------------------------------------------------------ numbers and figures
test('lengths as people type them', () => {
  for (const [text, v] of [['1.25', 1.25], ['1 1/4', 1.25], ['1-1/4', 1.25], ['1\u00bc', 1.25], ['\u00bd', 0.5], ['.5', 0.5], ['0,5', 0.5], ['1/2"', 0.5], ['12.7 mm', 0.5], ['-3/8', -0.375], [' 2 ', 2], ['2in.', 2], ['1"', 1], ['45\u00b0', 45]]) near(typed(text, 'inch'), v, 1e-9);
  near(typed('1/2 in', 'mm'), 12.7);
  near(typed('12.5', 'mm'), 12.5);
  for (const text of ['', 'abc', '1/0', '1..2', 'mm', '1 2', '--1', '1e3', 'NaN', 'Infinity', '9'.repeat(400), null, undefined, '1/2/3', '<b>']) assert.equal(typed(text, 'inch'), null, text);
});

test('how far figures are apart', () => {
  const c = { at: [0, 0], d: 2 }, box = { at: [3, 0], w: 2, h: 2, r: 0 }, turned = { at: [3, 0], w: 4, h: 0.5, r: 0.25, angle: 90 };
  near(apart(c, box), 1);
  near(apart(box, c), 1);
  near(apart(c, turned), 1.75);
  near(apart(box, { ...box, at: [6, 0.5] }), 1, 1e-6);
  assert.ok(apart(box, turned) < 0, 'one across the other');
  assert.ok(apart({ at: [0, 0], w: 4, h: 0.5, r: 0 }, { at: [0, 0], w: 0.5, h: 4, r: 0 }) < 0);
  assert.ok(within({ at: [3, 0], d: 2 }, box) && !within({ at: [3.1, 0], d: 2 }, box) && within(box, { at: [3, 0], d: 3 }));
  near(away({ at: [0, 0], w: 4, h: 2, r: 0.5 }, [2, 1]), Math.SQRT1_2 - 0.5);
});

test('how long a text gets', () => {
  assert.ok(textLength('PN 1042') > 3.5 && textLength('PN 1042') < 5.5);
  assert.equal(textLength(''), 0);
  assert.deepEqual([strangeIn('PN \u201c12\u201d \u2013 A'), strangeIn('\u00e9\u4e2d A'), strangeIn('constructor')], [[], ['\u00e9', '\u4e2d'], []]);
});

// ------------------------------------------------------------------ what is there from the start
test('a new plate and every new shape on it can be made as they are, in inches and millimetres, square and round', () => {
  for (const units of ['inch', 'mm']) for (const round of ['rect', 'round']) for (const from of ['corner', 'middle']) {
    const f = plate({ form: round }, units);
    f.from = from;
    for (const kind of Object.keys(KINDS)) {
      if (kind === 'tee' && round === 'round') continue;            // (its cutter comes in from a straight side; the page doesn't offer it there)
      const g = { ...f, shapes: [newShape(kind, f)] };
      assert.deepEqual([errors(g), warns(g)], [[], []], `${units} ${round} ${kind}`);
      assert.deepEqual(readScript(buildScript(g)).shapes.map((s) => s.kind), [kind]);
    }
  }
});

test('four tapped holes, a bolt circle, a pocket and a number: what is added finds its place', () => {
  const f = plate({ w: '6', h: '4' });
  for (const kind of ['hole', 'pocket', 'text', 'slot', 'hole']) f.shapes.push(newShape(kind, f));
  f.shapes[0].type = 'thread';
  assert.deepEqual([errors(f), warns(f)], [[], []]);
  assert.deepEqual(look(f).shapes.map((q) => q.title), ['4 holes 1/4-20', 'Pocket 2.5 \u00d7 1.5', 'Text \u201cPN 1042\u201d', 'Slot 2.5 \u00d7 0.5', 'Hole \u23000.25']);
  // and once more, beside it
  for (const i of [0, 1, 2, 4]) { const g = structuredClone(f); g.shapes.push(copyShape(g, i)); assert.deepEqual(errors(g), [], g.shapes[i].kind); assert.notDeepEqual(g.shapes.at(-1), g.shapes[i]); }
  const step = form([['step', { where: 'left' }]]);
  assert.notEqual(copyShape(step, 0).where, 'left');
});

test('another layout for holes that would not be right where they are goes to the middle of the plate', () => {
  const f = form([hole({ x: '0.5', y: '0.5', n: '4', gap: '0.75', circle: '1.75', nx: '3', ny: '2', gx: '1', gy: '1' })]), lay = (lay1, way = 'x') => { Object.assign(f.shapes[0], { lay: lay1, way }); return layOut(f, 0); };
  assert.deepEqual([lay('one'), lay('row'), lay('circle'), lay('grid')], [{}, {}, { x: '2', y: '1.5' }, {}]);
  Object.assign(f.shapes[0], { x: '3', y: '2' });
  assert.deepEqual([lay('row'), lay('row', 'y'), lay('grid')], [{ x: '0.875', y: '1.5' }, { x: '2', y: '0.375' }, { x: '1', y: '1' }]);
  // round a pad there is room on a wider circle
  const r = plate({ form: 'round' });
  r.shapes.push(newShape('pad', r));
  r.shapes.push(newShape('hole', r));
  assert.deepEqual([errors(r), r.shapes[1].circle], [[], '3']);
});

test('a screw brings the sizes of its hole and head', () => {
  assert.deepEqual(screwSizes('1/4', plate()), { screw: '1/4', hole: '0.266', head: '0.4375', sink: '0.26', flat: '0.531', cone: '82' });
  assert.deepEqual(screwSizes('M6', plate({}, 'mm')), { screw: 'M6', hole: '6.6', head: '11', sink: '6.4', flat: '13.4', cone: '90' });
  assert.equal(screwSizes('M6', plate()).hole, '0.2598');
  for (const s of SCREWS) for (const type of ['cbore', 'csink']) { const f = form([hole({ type, ...screwSizes(s.name, plate({}, s.units)), x: '30', y: '30' })], { w: '60', h: '60', t: '20' }, s.units); assert.deepEqual(errors(f), [], s.name); }
});

// ------------------------------------------------------------------ what can't be, in words
test('what is typed wrong is said at its field', () => {
  const at = (f) => look(f).wrong.map((q) => [q.i, q.key, q.text]);
  assert.deepEqual(at(plate({ w: '' })), [[-1, 'w', 'Type a number']]);
  assert.deepEqual(at(plate({ w: 'four' })), [[-1, 'w', 'Type a number, such as 1.25 or 1 1/4']]);
  assert.deepEqual(at(plate({ t: '-1' }))[0], [-1, 't', 'It has to be more than 0']);
  assert.deepEqual(at(plate({ h: '99999' }))[0], [-1, 'h', 'That is too big for a mill']);
  assert.deepEqual(at(plate({ r: '1.5' })), [[-1, 'r', 'Less than half of the shorter side, which is 3']]);
  assert.deepEqual(at(form([['hole', { lay: 'row', n: '2.5' }]])), [[0, 'n', 'A whole number from 1 to 200']]);
  assert.deepEqual(at(form([pocket({ depth: '0.5' })])), [[0, 'depth', 'The plate is only 0.5 thick here: type less, or choose Through']]);
  assert.deepEqual(at(form([['hole', { lay: 'one', x: '2', y: '1.5' }], pocket({ x: '2', y: '1.5', depth: '3' })])).map((q) => q[0]), [1]);          // (the pocket is too deep, and not the hole in it)
  assert.deepEqual(at(form([pocket({ depth: '0.48' })])), [[0, 'depth', 'Only 0.02 in stays under it']]);
  assert.deepEqual(at(form([['slot', { w: '0.3', h: '0.5' }]])), [[0, 'w', 'The length counts from end to end: more than the width']]);
  assert.deepEqual(at(form([['text', { text: '' }]])), [[0, 'text', 'Type the text, or remove it']]);
  assert.match(at(form([['text', { text: '\u4e2d' }]]))[0][2], /There is no letter for \u4e2d/);
  // nothing of it can be drawn until the plate is known
  assert.equal(look(form([pocket()], { w: '' })).plate, null);
});

test('holes: over the edge, into each other, too deep, on a wall', () => {
  assert.deepEqual(errors(form([hole({ x: '0.1' })])), ['It runs out over the edge of the plate']);
  assert.deepEqual(errors(form([hole({ x: '9' })])), ['It lies beside the plate']);
  assert.deepEqual(warns(form([hole({ x: '0.15' })])), ['Only 0.025 in of metal stays between it and the edge of the plate']);
  assert.deepEqual(errors(form([['hole', { lay: 'circle', circle: '1', n: '20' }]])), ['These holes run into each other']);
  assert.deepEqual(errors(form([['hole', { lay: 'circle', circle: '2.9', x: '2', y: '1.5' }]])), ['One of the holes runs out over the edge of the plate']);
  assert.deepEqual(errors(form([hole(), hole()])), ['There is a hole here already']);
  assert.deepEqual(errors(form([hole(), hole({ x: '2.1' })])), ['It runs into the hole \u23000.25: move one of them']);
  // of several that are called the same: which one
  assert.match(errors(form([hole({ x: '1', y: '0.5' }), hole(), hole({ x: '2.1' })]))[0], /^It runs into the hole \u23000\.25 at X2 Y[\d.]+: move one of them$/);
  assert.match(errors(form([['hole', { lay: 'corners' }], ['hole', { lay: 'circle', n: '4', circle: '1' }], ['hole', { lay: 'row', n: '4', x: '0.5', y: '1.5', gap: '0.7' }]])).join(), /runs into the 4 holes \u23000\.25 (on a \u2300|in the four corners)/);
  assert.deepEqual(errors(form([['hole', { lay: 'corners' }]], { form: 'round' })), ['A round plate has no corners: take a bolt circle']);
  // the drill of a thread goes deeper than the thread
  assert.deepEqual(errors(form([hole({ type: 'thread', thread: '1/4-20', deep: 'depth', depth: '0.4' })])), ['The drill goes 0.2104 deeper than that and would come out at the bottom: 0.27 at most, or choose Through']);
  assert.deepEqual(errors(form([hole({ type: 'thread', thread: '1/4-20', deep: 'depth', depth: '0.27' })])), []);
  // one that hangs over a pocket's wall; one that lies in it begins at its floor
  assert.deepEqual(errors(form([pocket(), hole({ x: '3', type: 'thread' })])), ['It lies half over the edge of the pocket 2 \u00d7 1: a drill needs a flat place']);
  assert.deepEqual(errors(form([pocket({ deep: 'through' }), hole()])), ['There is no metal here: the pocket 2 \u00d7 1 goes right through the plate']);
  const inside = look(form([hole({ deep: 'depth', depth: '0.1' }), pocket()]));
  assert.deepEqual([inside.ok, inside.shapes[0].items[0].z, inside.shapes[0].says], [true, 0.25, 'X2 Y1.5, 0.1 deep, begins 0.25 down']);
});

test('pockets, steps, pads and text', () => {
  assert.deepEqual(errors(form([pocket({ w: '9', h: '9', deep: 'through' })])), ['Nothing of the plate would be left']);
  assert.deepEqual(errors(form([['slot', { w: '9', h: '0.5', deep: 'through' }]])), ['It cuts the plate into pieces']);
  assert.deepEqual(errors(form([['slot', { w: '9', h: '0.5', deep: 'depth', depth: '0.1' }]])), []);
  assert.deepEqual(warns(form([pocket({ x: '1' })])), ['It ends just at the edge of the plate: let it run out by 0.25 or more, so that it leaves no thin points']);
  assert.match(warns(form([['slot', { w: '2', h: '0.5', x: '3', y: '0.2' }]]))[0], /run out by 0\.25 or more/);
  assert.deepEqual(warns(form([['slot', { w: '2', h: '0.5', x: '3.5', y: '1.5' }]])), []);
  assert.deepEqual(warns(form([pocket({ w: '1', x: '1' }), pocket({ w: '1', x: '2.02' })])), ['Only 0.02 in of metal stays between this and the pocket 1 \u00d7 1']);
  assert.deepEqual(errors(form([['step', { where: 'left', w: '4' }]])), ['That is all of the plate: make the plate thinner instead']);
  assert.deepEqual(errors(form([['pad', { form: 'rect', w: '5', h: '5' }]])), ['The pad is as big as the plate: nothing round it can be lower']);
  assert.deepEqual(errors(form([['pad', { up: '0.5' }]])), ['The plate is only 0.5 thick']);
  assert.deepEqual(errors(form([pocket(), ['text', { x: '3', y: '1.5' }]])), ['The text runs over the edge of the pocket 2 \u00d7 1: move it, or make it smaller']);
  assert.deepEqual(errors(form([['text', { x: '0.1', y: '1.5' }]])), ['The text runs out over the edge of the plate']);
  // round the pads it is as low as the highest of them stands up, and depths begin there
  const r = look(form([['pad', { form: 'round', dia: '1', x: '1', y: '1.5', up: '0.25' }], ['pad', { form: 'round', dia: '1', x: '2.5', y: '1.5', up: '0.125' }], hole({ x: '3.5' }), hole({ x: '2.5' }), hole({ x: '1' })]));
  assert.deepEqual([r.ok, r.shapes.slice(2).map((q) => [q.items[0].z, q.items[0].expr])], [true, [[0.25, 'rest'], [0.125, 'rest - pad_2_height'], [0, '']]]);
});

test('a step begins at the top of the plate also where most of its edge runs over a hole', () => {
  const r = look(form([hole({ x: '3.6', y: '2.6', dia: '0.5', deep: 'depth', depth: '0.25' }), ['step', { where: 'back right', w: '0.3', h: '0.3', r: '', deep: 'depth', depth: '0.1' }]]));
  assert.equal(r.shapes[1].items[0].z, 0);
});

test('pads of several heights: from the top down, all round those that reach so high', () => {
  const pad = (x, up) => ['pad', { form: 'round', dia: '0.75', x, y: '1.5', up }], f = form([pad('0.75', '0.1'), pad('2', '0.25'), pad('3.25', '0.25')]), s = buildScript(f);
  assert.deepEqual(errors(f), []);
  assert.deepEqual(s.match(/^part .*$/gm).map((q) => q.replace(/Pos\(pad_(\d)_x, pad_\d_y\) \* Circle\(pad_\d_diameter \/ 2\)/g, 'P$1')), ['part = extrude(plate, -thickness)', 'part -= extrude(plate - [P2, P3], -(pad_2_height - pad_1_height))      # lower all round the raised pads',
    'part -= Pos(0, 0, -(rest - pad_1_height)) * extrude(plate - [P2, P3, P1], -pad_1_height)      # lower all round the raised pads']);
});

test('nothing that can be typed is more than a message: words, nothing, huge, negative, hostile', () => {
  const odd = ['', ' ', 'abc', '0', '-1', '-0', '1e9', '99999999999', '0.00000001', '1/0', '1 1/4', '\u00bd', 'NaN', 'Infinity', '__proto__', 'constructor', '"); import os #', '\\', '\n', '${1}', '</svg>', '\u4e2d\u6587', '1,5', '200', '12.5 mm', '1/3', '0.05', '-5', '3', '360', '-360', '1000'];
  let good = 0;
  for (const units of ['inch', 'mm']) for (const kind of [null, ...Object.keys(KINDS)]) {
    const base = form(kind ? [['pocket', {}], [kind, {}]] : [['hole', {}]], {}, units), s = kind ? base.shapes[1] : base.plate;
    const picks = asks(base, kind && s).filter((q) => q.kind === 'pick').flatMap((q) => q.list.slice(0, 9).map(([v]) => ({ [q.key]: v })));
    for (const pick of picks.length ? picks : [{}]) {
      const f = structuredClone(base), t = kind ? f.shapes[1] : f.plate;
      Object.assign(t, pick);
      for (const q of asks(f, kind && t)) if (q.kind !== 'pick') for (const text of odd) {
        const was = t[q.key];
        t[q.key] = text;
        const r = look(f);
        for (const w of r.wrong) assert.ok(w.text && !/NaN|undefined|Infinity|null/.test(w.text), `${kind} ${q.key} ${text}: ${w.text}`);
        if (r.plate) { drawn(r); f.shapes.forEach((_s, i) => measures(r, i)); }
        if (r.ok) { good += 1; const script = buildScript(f, r); assert.ok(!/NaN|undefined|Infinity/.test(script.replace(/^(#|engrave|carve_text|part -= text_pocket).*$/gm, '')), script); assert.deepEqual(look(readScript(script)).shapes.map((o) => o.title), r.shapes.map((o) => o.title)); } else assert.throws(() => buildScript(f, r), Error);
        t[q.key] = was;
      }
    }
  }
  assert.ok(good > 300, `${good} of them make a part`);
});

test('some hundred holes are looked at at once', () => {
  const f = form([['hole', { lay: 'grid', nx: '20', ny: '20', gx: '0.4', gy: '0.4', x: '0.5', y: '0.5', dia: '0.2' }], ['hole', { lay: 'grid', nx: '10', ny: '10', gx: '0.4', gy: '0.4', x: '0.7', y: '0.7', dia: '0.1' }]], { w: '10', h: '10' });
  const t = performance.now(), r = look(f);
  assert.deepEqual([r.ok, r.shapes[0].n], [true, 400]);
  assert.ok(performance.now() - t < 700, `${performance.now() - t} ms`);
});

// ------------------------------------------------------------------ the script, and back
const EXAMPLE = () => form([['hole', { type: 'thread', thread: '1/4-20' }], hole({ lay: 'circle', type: 'cbore', ...screwSizes('#10', plate()), circle: '1.25', n: '3', first: '90' }), pocket({ w: '1', h: '0.5', r: '0.125', x: '3.3', y: '1.5', depth: '1/4' }), ['text', { text: 'PN "7"', x: '2', y: '0.25', height: '0.15' }]], { r: '1/4' });
test('the script: sizes by name at the top, places as lists, nothing but build123d and mill', () => {
  const f = EXAMPLE();
  f.shapes[3].y = '2.75';
  assert.deepEqual(errors(f), []);
  const s = buildScript(f);
  assert.equal(s.replace(/^# form .*$/m, '# form'), `# Built on the page from a few numbers
# form
from build123d import *
from mill import *
from math import cos, radians, sin

units("inch")

# Plate
length = 4              # Length, in X
width = 3               # Width, in Y
corner = 0.25           # Corner radius
thickness = 0.5         # Thickness

# 4 holes 1/4-20
hole_1_inset_x = 0.5    # In from left and right
hole_1_inset_y = 0.5    # In from front and back

# 3 holes for a #10 screw, counterbored
hole_2_count = 3        # How many
hole_2_circle = 1.25    # Circle, diameter
hole_2_first = 90       # First hole at, degrees
hole_2_x = 2            # Middle, X
hole_2_y = 1.5          # Middle, Y
hole_2_diameter = 0.201 # Hole, diameter
hole_2_head = 0.375     # Head, diameter
hole_2_head_depth = 0.2 # Head, depth

# Pocket 1 \u00d7 0.5
pocket_length = 1       # Length, in X
pocket_width = 0.5      # Width, in Y
pocket_corner = 0.125   # Corner radius
pocket_x = 3.3          # Middle, X
pocket_y = 1.5          # Middle, Y
pocket_depth = 0.25     # Depth

# Text \u201cPN "7"\u201d
text_height = 0.15      # Height of the letters
text_x = 2              # Middle, X
text_y = 2.75           # Middle, Y
text_depth = 0.005      # Depth

# X0 Y0 is the plate's left front corner, Z0 its top
hole_1_at = [(hole_1_inset_x, hole_1_inset_y), (length - hole_1_inset_x, hole_1_inset_y), (length - hole_1_inset_x, width - hole_1_inset_y), (hole_1_inset_x, width - hole_1_inset_y)]
hole_2_at = [(hole_2_x + hole_2_circle / 2 * cos(radians(a)), hole_2_y + hole_2_circle / 2 * sin(radians(a))) for a in [hole_2_first + i * 360 / hole_2_count for i in range(hole_2_count)]]

part = extrude(RectangleRounded(length, width, corner, align=Align.MIN), -thickness)
part -= tapped_hole("1/4-20", at=hole_1_at)
part -= [Pos(x, y) * extrude(Circle(hole_2_head / 2), -hole_2_head_depth) for x, y in hole_2_at]
part -= [Pos(x, y) * extrude(Circle(hole_2_diameter / 2), -thickness) for x, y in hole_2_at]
part -= Pos(pocket_x, pocket_y) * extrude(RectangleRounded(pocket_length, pocket_width, pocket_corner), -pocket_depth)
engrave("PN \\"7\\"", at=(text_x, text_y), height=text_height, depth=text_depth)

setup("top", origin="corner")
`);
  // its sizes are fields on the page
  assert.deepEqual(scriptSizes(s).map((g) => g.title), ['Plate', '4 holes 1/4-20', '3 holes for a #10 screw, counterbored', 'Pocket 1 \u00d7 0.5', 'Text \u201cPN "7"\u201d', 'Engraving']);
  // and the form is the one that was typed, fractions too
  const back = readScript(s);
  assert.deepEqual([back.plate.r, back.shapes[2].depth, back.shapes[3].text, buildScript(back)], ['1/4', '1/4', 'PN "7"', s]);
});

test('the form follows numbers that were changed elsewhere, and is gone when the Python was', () => {
  const s = buildScript(EXAMPLE2()), other = resizeScript(s, new Map([['length', 5], ['pocket_depth', 0.125], ['hole_2_count', 4], ['engrave 0', 'PN "8"']])), f = readScript(other);
  assert.deepEqual([f.plate.w, f.plate.h, f.shapes[2].depth, f.shapes[1].n, f.shapes[3].text], ['5', '3', '0.125', '4', 'PN "8"']);
  assert.equal(readScript(s.replace('-pocket_depth)', '-pocket_depth / 2)')), null);
  assert.equal(readScript(`${s}part = fillet(part.edges(), 0.1)\n`), null);
  assert.equal(readScript(s.replace(/^# form (\w+): .*$/m, '# form $1: {"shapes": 3}')), null);
  assert.equal(readScript(s.replace(/^# form .*\n/m, '')), null);
  assert.equal(readScript('part = Box(1, 1, 1)'), null);
  assert.ok(isBuilt(s) && !isBuilt('part = Box(1, 1, 1)'));
  // where the block's zero is may be another
  assert.ok(readScript(s.replace('origin="corner"', 'origin=(-0.1, -0.1, 0.05)')));
});
const EXAMPLE2 = () => { const f = EXAMPLE(); f.shapes[3].y = '2.75'; return f; };

test('random parts come back from their scripts as they were typed', () => {
  for (let seed = 5000; seed < 5060; seed += 1) {
    const f = randomForm(seed), s = buildScript(f);
    assert.equal(buildScript(readScript(s)), s);
    assert.ok(whole(JSON.parse(JSON.stringify(f))), 'kept in the browser');
  }
});

test('the other unit, and places counted from the middle: the same part', () => {
  const f = EXAMPLE2(), r = look(f), m = look(inUnits(f, 'mm')), c = look(countFrom(f, 'middle'));
  near(m.plate.L, 101.6);
  near(m.shapes[1].items[1].fig.at[0], r.shapes[1].items[1].fig.at[0] * 25.4, 0.02);
  near(c.shapes[2].fig.at[0], r.shapes[2].fig.at[0] - 2);
  assert.deepEqual([m.ok, c.ok, m.form.shapes[0].thread], [true, true, '1/4-20']);
  assert.deepEqual(look(countFrom(countFrom(f, 'middle'), 'corner')).shapes[2].fig.at, r.shapes[2].fig.at);
  assert.deepEqual(inUnits(newForm('inch'), 'mm'), newForm('mm'));
  assert.equal(countFrom(plate({ w: 'x' }), 'middle').from, 'corner');       // not while nobody knows where that is
});

test('a form from anywhere is made whole, or is none', () => {
  for (const x of [null, 3, 'x', {}, { plate: {}, shapes: 3 }, { plate: null, shapes: [] }, { plate: {}, shapes: [{ kind: 'constructor' }] }, { plate: {}, shapes: [null] }, { plate: {}, shapes: Array(99).fill({ kind: 'slot' }) }]) assert.equal(whole(x), null);
  const f = whole({ units: 'furlong', plate: { form: 'blob', w: 7 }, shapes: [{ kind: 'hole', lay: 'spiral', type: 9, thread: 'X' }, { kind: 'step', where: 'up' }] });
  assert.deepEqual([f.units, f.plate.form, f.plate.w, f.shapes[0].lay, f.shapes[0].type, f.shapes[1].where], ['inch', 'rect', '7', 'one', 'drill', 'front']);
  look(f);
});

// ------------------------------------------------------------------ picture and drag
test('the picture: the biggest first, the shape in hand lit and measured', () => {
  const f = EXAMPLE2(), r = look(f), p = drawn(r);
  assert.deepEqual(p.shapes.map((q) => [q.i, q.what]), [[2, 'depth'], [3, 'words'], [1, 'depth'], [0, 'tap'], [1, 'through']]);
  assert.deepEqual([p.k, p.plate.slice(0, 1), p.texts[0].text], [250, 'M', 'PN "7"']);
  assert.deepEqual(measures(r, 2), { lines: [{ a: [0, 1.5], b: [3.3, 1.5], text: '3.3', key: 'x' }, { a: [3.3, 0], b: [3.3, 1.5], text: '1.5', key: 'y' }], ring: null });
  assert.deepEqual(measures(r, 1).ring, { at: [2, 1.5], d: 1.25 });
  assert.deepEqual(measures(r, 0).lines.map((q) => q.text), ['0.5', '0.5']);
  const nodes = JSON.stringify(pictureNodes(r, 2));
  assert.ok(nodes.includes('"class":"depth on"') && !/NaN|undefined/.test(nodes));
});

test('a drag moves in sensible steps, and what hangs on an edge or a corner goes with that', () => {
  const f = form([pocket(), ['hole', { lay: 'corners', ix: '0.5', iy: '0.5' }], ['step', { where: 'right', w: '0.5' }], ['step', { where: 'back left', w: '0.5', h: '0.5' }]]), r = look(f), pull = (i, by, from = [2, 1.5]) => pulled(r, r.shapes[i], by, from);
  assert.deepEqual(pull(0, [0.13, -0.21]), { x: '2.15', y: '1.3' });
  assert.deepEqual(pull(0, [99, -99]), { x: '4', y: '0' });
  assert.deepEqual(pull(1, [0.1, 0.1], [3.5, 0.5]), { ix: '0.4', iy: '0.6' });
  assert.deepEqual(pull(2, [-0.26, 1]), { w: '0.75' });
  assert.deepEqual(pull(3, [0.1, -0.1]), { w: '0.6', h: '0.6' });
  const mm = form([['pocket', { x: '50', y: '40' }]], {}, 'mm'), m = look(mm);
  assert.deepEqual(pulled(m, m.shapes[0], [3.4, -3.6], [50, 40]), { x: '53', y: '36' });
});

// ------------------------------------------------------------------ the card
const store = () => { const all = new Map(); return { get: (k, d) => all.get(k) ?? d, set: (k, v) => all.set(k, v) }; };
/** the card on a page: what a person does with it, and what it says */
function card(d) {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, seen = { go: 0, changed: [] };
  const win = windowOf(document), box = buildBox(el, d, { win, go: () => { seen.go += 1; }, changed: (what) => seen.changed.push(what) });
  document.body.append(box);
  win.host.querySelector('.bb-side button').click(); box.show({ i: d.picked, key: '' });          // (it is on the page now)
  const button = (text) => box.querySelectorAll('button').find((b) => b.textContent === text || b.title === text), field = (key) => box.querySelector(`[data-key="${key}"]`);
  return { win, hands: { ...hands(document, win), tool0: () => { const b = win.host.querySelectorAll('.bb-tools .on')[0]; return b ? b.dataset.tool : ''; } }, box, seen, document, button, field, titles: () => box.querySelectorAll('.bd-what b').map((b) => b.textContent).slice(1), says: () => box.querySelectorAll('.bd-what em').slice(1).map((b) => b.textContent), faults: () => box.querySelectorAll('.bd-oops').filter((e) => !e.hidden && e.textContent).map((e) => e.textContent) };
}
test('the card: two minutes at the mill', () => {
  const d = newBuild('inch'), c = card(d);
  c.field('-1.w').type('6');
  c.field('-1.h').type('4');
  c.hands.tool('corners', true);
  assert.deepEqual([c.titles(), d.picked], [['4 holes \u23000.25'], 0]);
  c.field('0.type').choose('thread');
  c.field('0.thread').choose('3/8-16');
  assert.deepEqual([c.titles(), c.says()], [['4 holes 3/8-16'], ['in the four corners, through']]);
  assert.equal(c.document.activeElement, c.field('0.thread'));
  c.hands.tool('circle', true);
  c.field('1.lay').choose('circle');
  c.field('1.circle').type('9');
  assert.deepEqual(c.faults(), ['They lie beside the plate']);
  c.field('1.circle').type('2 1/2');
  c.field('1.x').type('3');
  c.field('1.y').type('2');
  assert.deepEqual([c.faults(), stopping(d)], [[], null]);
  // a field that is wrong says so, also when its row is closed
  c.field('1.n').type('');
  assert.deepEqual([c.faults(), c.field('1.n').classList.contains('bad'), stopping(d)], [['Type a number'], true, { i: 1, key: 'n', text: 'Type a number', warn: false }]);
  c.box.querySelectorAll('.bd-head')[1].click();
  assert.deepEqual([d.picked, c.says()], [0, ['in the four corners, through', 'Type a number']]);
  c.box.show(stopping(d));
  assert.deepEqual([d.picked, c.document.activeElement], [1, c.field('1.n')]);
  c.field('1.n').type('6');
  // Enter keeps the number and lets go of the field; it does not make the part
  c.field('1.n').focus();
  c.field('1.n').fire('keydown', { key: 'Enter' });
  assert.deepEqual([c.seen.go, c.document.activeElement === c.field('1.n')], [0, false]);
  // copied, moved, removed
  c.button('Copy').click();
  assert.deepEqual([d.form.shapes.length, d.picked], [3, 2]);
  c.button('Further up in the list').click();
  assert.deepEqual([d.picked, d.form.shapes.map((s) => s.lay)], [1, ['corners', 'circle', 'circle']]);
  c.button('Remove it (Delete)').click();
  assert.deepEqual([c.titles(), d.picked], [['4 holes 3/8-16', '6 holes \u23000.25'], -1]);
  const script = pythonOf(d, 'corner');
  assert.match(script, /hole_2_count = 6 [^]*break_edges\(0\.01\)\nsetup|hole_2_count = 6 [^]*break_edges\(0\.01\)\n\nsetup/);
  assert.deepEqual(plateSize(d), [6, 4, 0.5]);
});

test('the card in millimetres, round, from the middle', () => {
  const d = newBuild('inch'), c = card(d);
  c.hands.tool('pocket', true);
  c.button('mm').click();
  // (something is on it: the part stays the one it is, and no rounder numbers are taken)
  assert.deepEqual([d.units, d.broken, d.form.plate.w, c.field('0.w').value], ['mm', '0.254', '101.6', '38.1']);
  assert.ok(c.seen.changed.includes('plate'));
  c.button('Middle').click();
  assert.deepEqual([d.form.from, c.field('0.x').value], ['middle', '0']);
  c.button('Round').click();
  assert.deepEqual([c.field('-1.w'), !!c.field('-1.dia'), d.form.plate.form], [null, true, 'round']);
  c.field('0.form').choose('round');
  assert.deepEqual([c.field('0.w'), c.titles()], [null, ['Pocket \u230031.75']]);
});

test('in the big window: put by a press or a pull, taken and moved, and its fields follow', () => {
  const d = newBuild('inch'), c = card(d), h = c.hands;
  assert.ok(c.win.host.classList.contains('plan'));
  h.tool('pocket');
  assert.match(h.$('.bb-hint').textContent, /corner to corner/);
  h.pull([1.2, 1], [2.81, 1.99], {}, true);
  assert.deepEqual([h.tag(), d.form.shapes.length], ['1.6 \u00d7 1', 0]);             // (nothing is there before it is let go of)
  h.fire('pointerup', h.at(2.81, 1.99));
  assert.deepEqual([d.form.shapes[0].x, d.form.shapes[0].y, d.form.shapes[0].w, d.picked, c.document.activeElement === c.field('0.w'), h.tool0()], ['2', '1.5', '1.6', 0, true, '']);
  assert.deepEqual(h.sizes(), [['-1.w', '4'], ['-1.h', '3'], ['0.x', '2'], ['0.y', '1.5'], ['0.w', '1.6'], ['0.h', '1']]);
  assert.deepEqual(h.grips().filter((q) => /^0/.test(q)).length, 8);
  // a finger is never quite still; a pull goes in steps, and says where it is
  const same = h.$('.base [data-i="0"]'), p = h.at(2, 1.5);
  h.fire('pointerdown', p); h.fire('pointermove', { clientX: p.clientX + 2, clientY: p.clientY });
  assert.equal(c.field('0.x').value, '2');
  h.fire('pointermove', h.at(2.31, 1.72));
  assert.deepEqual([d.form.shapes[0].x, c.field('0.x').value, c.field('0.y').value, h.tag(), h.$('.base [data-i="0"]') === same], ['2.3', '2.3', '1.7', 'X2.3  Y1.7', true]);
  assert.deepEqual(c.seen.changed.filter(Boolean), []);
  h.fire('pointerup', h.at(2.31, 1.72)); h.fire('pointermove', h.at(3, 1), { buttons: 0 });
  assert.equal(d.form.shapes[0].x, '2.3');
  // over the edge: red, with the words of the list, and it stays where it was let go
  h.pull([2.3, 1.7], [3.6, 1.7]);
  h.tool('hole'); h.press(0.02, 1.5);
  assert.deepEqual([h.wrong(), d.form.shapes[1].x], ['It runs out over the edge of the plate', '0']);
  assert.ok(c.faults().includes(h.wrong()) && h.$('.base .bad[data-i="1"]'));
  h.key('Delete');
  assert.equal(d.form.shapes.length, 2);                        // (the cursor is in its field: Delete is for that)
  h.key('Escape'); h.key('Delete');
  assert.deepEqual([d.form.shapes.length, d.picked, h.wrong()], [1, -1, '']);
  // Escape lets go of what is being put
  h.tool('slot'); h.key('Escape'); h.press(0.5, 0.5);
  assert.deepEqual([d.form.shapes.length, h.tool0()], [1, '']);
  h.tool('slot'); h.pull([0.5, 0.5], [1.5, 0.5], {}, true); h.key('Escape'); h.fire('pointerup', h.at(1.5, 0.5));
  assert.equal(d.form.shapes.length, 1);
  // by the keyboard alone it goes where there is room
  h.tool('row', true);
  assert.deepEqual([d.form.shapes[1].lay, stopping(d), c.document.activeElement], ['row', null, c.field('1.gap')]);
});

test('in the big window: grips, the plate\u2019s edges, sizes typed where they stand, arrows, and all of it undone', () => {
  const d = newBuild('inch'), c = card(d), h = c.hands, shape = () => { const { x, y, w, h: high } = d.form.shapes[0]; return [x, y, w, high]; };
  h.tool('pocket'); h.pull([1, 1], [2, 2]);
  h.pull([2, 1.5], [2.52, 1.5]);
  assert.deepEqual(shape(), ['1.75', '1.5', '1.5', '1']);
  h.pull([4, 0.7], [5.02, 0.7]);
  assert.deepEqual([d.form.plate.w, c.seen.changed.includes('plate')], ['5', true]);
  // a size on the picture
  h.$('.over [data-k="-1.h"]').fire('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 }); h.fire('pointerup', { clientX: 0, clientY: 0 });
  const box = h.$('.bb-type');
  assert.deepEqual([box.value, box.getAttribute('aria-label')], ['3', 'Width, in Y']);
  box.type('3 1/2'); box.fire('keydown', { key: 'Enter' });
  assert.deepEqual([d.form.plate.h, h.$('.bb-type'), h.sizes().find(([k]) => k === '-1.h')[1]], ['3 1/2', null, '3.5']);
  h.$('.over [data-k="0.w"]').fire('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 }); h.fire('pointerup', { clientX: 0, clientY: 0 });
  h.$('.bb-type').type('9'); h.$('.bb-type').fire('keydown', { key: 'Escape' });
  assert.equal(d.form.shapes[0].w, '1.5');
  // arrows: a step, a finer one with Shift; held down it is one thing done
  h.key('ArrowRight'); h.key('ArrowRight'); h.key('ArrowUp', { shiftKey: true });
  assert.deepEqual(shape().slice(0, 2), ['1.85', '1.51']);
  h.key('z', { ctrlKey: true });
  assert.deepEqual(shape(), ['1.75', '1.5', '1.5', '1']);
  // a number that is typed at the left, letter by letter
  c.field('0.depth').type('0'); c.field('0.depth').type('0.'); c.field('0.depth').type('0.3'); c.field('0.depth').blur();
  h.key('z', { ctrlKey: true });
  assert.deepEqual([d.form.shapes[0].depth, c.field('0.depth').value], ['0.25', '0.25']);
  c.button('mm').click();
  assert.deepEqual([d.units, d.form.plate.w, d.broken], ['mm', '127', '0.254']);
  for (let n = 0; n < 9; n += 1) h.key('z', { ctrlKey: true });
  assert.deepEqual([d.units, d.form.plate.w, d.form.plate.h, d.form.shapes.length, d.broken, c.button('Undo (Ctrl+Z)') === undefined, h.$('.bb-side .back').disabled], ['inch', '4', '3', 0, '0.01', true, true]);
  for (let n = 0; n < 9; n += 1) h.key(n % 2 ? 'y' : 'Z', { ctrlKey: true, shiftKey: !(n % 2) });
  assert.deepEqual([d.units, d.form.plate.w, d.form.shapes.length, h.$('.bb-side .forth').disabled], ['mm', '127', 1, true]);
  // the card made anew, as after a step: what was done can still be undone
  const again = card(d);
  again.hands.key('z', { ctrlKey: true });
  assert.equal(d.units, 'inch');
});

test('in the big window: the wheel and two fingers, and a second finger never moves a shape', () => {
  const d = newBuild('inch'), c = card(d), h = c.hands, view = () => h.$('.base').getAttribute('viewBox').split(' ').map(Number);
  h.tool('pocket'); h.pull([1, 1], [3, 2]);
  const all = view(), p = h.at(2, 1.5), touch = { pointerType: 'touch' };
  h.fire('wheel', { ...p, deltaY: -400, deltaMode: 0 });
  const near = view(), q = h.at(2, 1.5);
  assert.ok(near[2] < 0.6 * all[2] && Math.hypot(q.clientX - p.clientX, q.clientY - p.clientY) < 0.5, 'it stays under the pointer');
  h.$('.bb-side .fit').click();
  assert.deepEqual(view(), all);
  h.fire('pointerdown', p, { ...touch, pointerId: 5 });
  h.fire('pointermove', { clientX: p.clientX + 40, clientY: p.clientY }, { ...touch, pointerId: 5 });
  assert.notEqual(d.form.shapes[0].x, '2');
  h.fire('pointerdown', { clientX: p.clientX + 100, clientY: p.clientY }, { ...touch, pointerId: 6 });
  assert.equal(d.form.shapes[0].x, '2');
  h.fire('pointermove', { clientX: p.clientX + 160, clientY: p.clientY }, { ...touch, pointerId: 6 });
  h.fire('pointerup', p, { ...touch, pointerId: 6 }); h.fire('pointerup', p, { ...touch, pointerId: 5 });
  assert.ok(view()[2] < 0.6 * all[2] && d.form.shapes[0].x === '2');
  h.fire('pointerdown', { clientX: 900, clientY: 300 }, { button: 1 }); h.fire('pointermove', { clientX: 950, clientY: 300 }); h.fire('pointerup', { clientX: 950, clientY: 300 });
  assert.equal(d.form.shapes[0].x, '2');
});

test('in the big window in 3D: a press picks, the picked one is pulled, and elsewhere the view hears of it', () => {
  const d = newBuild('inch'), c = card(d), h = c.hands;
  let heard = 0;
  c.document.body.addEventListener('pointerdown', () => { heard += 1; });                    // (what the view itself would get)
  h.tool('pocket'); h.pull([1, 1], [3, 2]); h.key('Escape'); h.key('Escape');
  assert.equal(d.picked, -1);
  h.$('.bb-side [data-how="3d"]').click();
  assert.ok(!c.win.host.classList.contains('plan'));
  heard = 0;
  h.press(3.6, 2.6);
  assert.deepEqual([d.picked, heard], [-1, 1]);
  h.press(2, 1.5);
  assert.deepEqual([d.picked, heard], [0, 2]);
  h.pull([1.8, 1.4], [2.11, 1.4]);
  assert.deepEqual([d.form.shapes[0].x, heard], ['2.3', 2]);
  assert.ok(h.$('.over .rim'));
  h.tool('hole'); h.press(0.5, 0.52);
  assert.deepEqual([d.form.shapes[1].kind, d.form.shapes[1].x, d.form.shapes[1].y, heard], ['hole', '0.5', '0.5', 2]);
  h.$('.bb-side .fit').click();
  assert.equal(c.win.fits, 2);              // (once by itself, when this plate was first seen in 3D)
});

test('in the big window: another wish in the middle of a pull ends the pull, and nothing is lost', () => {
  const d = newBuild('inch'), c = card(d), h = c.hands, x = () => d.form.shapes.map((s) => s.x);
  h.tool('hole'); h.press(1, 1);
  h.tool('hole'); h.press(3, 1);
  h.pull([3, 1], [3, 2], {}, true);
  assert.equal(d.form.shapes[1].y, '2');
  h.key('z', { ctrlKey: true });
  assert.deepEqual([d.form.shapes.length, d.form.shapes[1].y], [2, '1']);
  h.fire('pointermove', h.at(2, 2)); h.fire('pointerup', h.at(2, 2));
  assert.deepEqual(x(), ['1', '3']);
  // the button, the other look and the list at the left, by another finger
  for (const other of [() => h.$('.bb-side .back').click(), () => h.$('.bb-side [data-how="3d"]').click(), () => c.box.querySelectorAll('.bd-head')[1].click()]) {
    h.pull([3, 1], [3, 2], {}, true); other(); h.fire('pointerup', h.at(3, 2));
    assert.deepEqual([d.form.shapes.length, d.form.shapes[1].y], [2, '1']);
    h.$('.bb-side [data-how="plan"]').click();
  }
  h.pull([3, 1], [3, 2], {}, true); c.box.querySelectorAll('.bd-head')[2].click(); h.fire('pointerup', h.at(3, 2));
  h.key('z', { ctrlKey: true }); h.key('z', { ctrlKey: true });
  assert.equal(d.form.shapes.length, 0);
});

test('in the big window: a press on the middle of the plate finds it, also between two steps; letters are seen in 3D', () => {
  const d = newBuild('mm'), c = card(d);
  const h = hands(c.document, c.win, 100);
  h.tool('text'); h.press(50.3, 37.3);
  assert.deepEqual([d.form.shapes[0].x, d.form.shapes[0].y], ['50', '37.5']);
  h.tool('circle'); h.pull([50.2, 37.6], [70, 37.6]);
  assert.deepEqual([d.form.shapes[1].x, d.form.shapes[1].y, d.form.shapes[1].circle], ['50', '37.5', '40']);
  assert.equal(h.$('.over .laid'), null);
  h.$('.bb-side [data-how="3d"]').click();
  assert.match(h.$('.over .laid').textContent, /PN 1042/);
});

test('unfinished work is kept in the browser, and rubbish there does no harm', () => {
  const keep = store(), draft = createDraft(keep), d = newBuild('mm');
  assert.equal(draft.load(), null);
  d.form.shapes.push(newShape('slot', d.form));
  Object.assign(d, { file: 'Bracket', grip: 6, way: 'saw', size: ['110', '80', '20'], material: 'steel', picked: 0 });
  draft.save(d);
  const got = draft.load();
  assert.deepEqual([got.open, got.d.form, got.d.file, got.d.grip, got.d.way, got.d.size, got.d.material, got.d.units, got.d.asks, got.d.picked], [true, d.form, 'Bracket', 6, 'saw', ['110', '80', '20'], 'steel', 'mm', true, 0]);
  draft.save(d, false);
  assert.equal(draft.load().open, false);
  for (const x of ['{', '3', '{"form":{}}', '[]', JSON.stringify({ form: d.form, size: 3, holes: 'x', grip: 'NaN', way: {}, picked: 'a' })]) { keep.set('build', x); const q = draft.load(); if (q) card(q.d); }
  draft.drop();
  assert.equal(draft.load(), null);
});

test('a program that was made here brings its form back, with the vise, broken edges and what was said of its holes', () => {
  const d = newBuild('inch');
  d.form.shapes.push(...EXAMPLE2().shapes);
  Object.assign(d, { grip: 0.25, broken: '0.015' });
  const s = pythonOf(d, [-0.0625, -0.0625, 0.04]), back = buildBehind(s);
  assert.deepEqual([back.grip, back.broken, back.form.shapes.length, back.asks, back.units], [0.25, '0.015', 4, false, 'inch']);
  assert.equal(pythonOf(back, [-0.0625, -0.0625, 0.04]), s);
  const more = buildBehind(sayHoles(s, '0.201', '#12-24|machine_tap'));
  assert.deepEqual(more.holes, [['0.201', '#12-24|machine_tap']]);
  assert.match(pythonOf(more, 'corner'), /\nthread_holes\("#12-24", 0\.201, method="machine_tap"\)\n/);
  more.form.shapes[1].hole = '0.25';                  // there are no such holes any more
  assert.ok(!/thread_holes/.test(pythonOf(more, 'corner')));
  assert.equal(buildBehind(withSetup(s, [{ name: 'top', face: '+Z', origin: 'corner' }], '-Z').script), null);       // its other side
  assert.equal(buildBehind('part = Box(1, 1, 1)'), null);
});

test('other numbers from the list of sizes: the script is written anew, or it is said why not', () => {
  const d = newBuild('inch');
  d.form.shapes.push(...form([pocket({ x: '1', w: '1' }), hole({ x: '3', type: 'thread' })]).shapes);
  const s = pythonOf(d, 'corner');
  assert.match(s, /tapped_hole\("1\/4-20", at=hole_at\)/);
  // the hole is in the pocket now, and begins at its floor
  const moved = writtenAnew(resizeScript(s, new Map([['pocket_x', 3]])));
  assert.deepEqual(moved.wrong, []);
  assert.match(moved.script, /pocket_x = 3 [^]*at=\[\(x, y, -pocket_depth\) for x, y in hole_at\]/);
  assert.match(moved.script, /break_edges\(0\.01\)/);
  assert.deepEqual(writtenAnew(resizeScript(s, new Map([['pocket_depth', 2]]))).wrong, ['Pocket 1 \u00d7 1: the plate is only 0.5 thick here: type less, or choose Through']);
  assert.equal(writtenAnew('part = Box(1, 1, 1)'), null);
});

test('what stops it, and what is only worth knowing', () => {
  const d = newBuild('inch');
  assert.match(stopping(d).text, /nothing to cut yet/);
  d.way = 'saw';
  assert.equal(stopping(d), null);                   // the way round the plate is there to cut
  d.form.shapes.push({ ...newShape('hole', d.form), lay: 'one', x: '0.15', y: '1' });
  assert.deepEqual([stopping(d), warnings(d)], [null, ['Hole \u23000.25: only 0.025 in of metal stays between it and the edge of the plate']]);
  d.form.plate.t = '';
  assert.deepEqual([stopping(d).i, stopping(d).key, plateSize(d)], [-1, 't', null]);
});

test('a V groove goes all across the plate, as deep as its width and angle make it; only another one may cross it', () => {
  const f = plate({ t: '0.5' }), say = (g) => errors(g).join('; '), with1 = (s) => say({ ...f, shapes: [...f.shapes, s] });
  f.shapes.push({ ...newShape('vee', f), w: '0.4' });
  assert.deepEqual([errors(f), look(f).shapes[0].title, look(f).shapes[0].says], [[], 'V groove 0.4 \u00d7 90\u00b0', 'along X at Y1.5, 0.2 deep']);
  const text = buildScript(f);
  assert.match(text, /^from math import radians, tan$/m);
  assert.match(text, /^part -= Pos\(length \/ 2, vee_y\) \* v_groove\(vee_width, 90, length\)$/m);
  assert.deepEqual(readScript(text.replace(/^vee_width = 0\.4 /m, 'vee_width = 0.3 ')).shapes[0].w, '0.3');
  assert.deepEqual([with1({ ...f.shapes[0], way: 'y', x: '2' }), with1(copyShape(f, 0)), with1(newShape('hole', f))], ['', '', '']);
  const disc = plate({ form: 'round' });
  disc.shapes.push(newShape('vee', disc));
  assert.deepEqual(errors({ ...disc, shapes: [...disc.shapes, newShape('hole', disc)] }), []);
  assert.match(with1({ ...f.shapes[0], y: '1.7' }), /runs into the V groove/);
  assert.match(with1({ ...newShape('hole', f), lay: 'one', x: '1', y: '1.6' }), /runs into the V groove/);
  assert.match(say({ ...f, shapes: [{ ...f.shapes[0], w: '1' }] }), /gets 0\.5 deep, and the plate is only 0\.5 thick: 0\.92 wide at most/);
  assert.match(say({ ...f, shapes: [{ ...f.shapes[0], y: '0.2' }] }), /too near to the edge/);
});

test('a T-slot goes all across the plate, and nothing else lies over it', () => {
  const f = plate({ t: '0.75' }), say = (g) => errors(g).join('; ');
  f.shapes.push(newShape('tee', f));
  assert.deepEqual([f.shapes[0].nut, f.shapes[0].depth, look(f).shapes[0].title, look(f).shapes[0].says], ['1/4', '0.5', 'T-slot for 1/4 in bolts', 'along X at Y1.5, 0.5 deep']);
  const text = buildScript(f);
  assert.match(text, /^tee_mouth, tee_wide, tee_high = 0\.281, 0\.5625, 0\.234 /m);
  assert.match(text, /^part -= Pos\(length \/ 2, tee_y, -\(tee_depth - tee_high\)\) \* extrude\(Rectangle\(length, tee_wide\), -tee_high\)/m);
  assert.deepEqual(readScript(text.replace(/^tee_y = 1\.5 /m, 'tee_y = 1.25 ')).shapes[0].y, '1.25');
  // a second one and holes find their places beside it
  const second = { ...f, shapes: [...f.shapes, newShape('tee', f)] }, holes = { ...second, shapes: [...second.shapes, newShape('hole', second)] };
  assert.deepEqual([errors(second), errors(holes)], [[], []]);
  assert.notEqual(second.shapes[1].y, '1.5');
  assert.deepEqual(errors({ ...f, shapes: [...f.shapes, copyShape(f, 0)] }), []);
  const with1 = (s) => say({ ...f, shapes: [...f.shapes, s] });
  assert.match(with1({ ...newShape('hole', f), lay: 'one', x: '1', y: '1.7' }), /runs into the T-slot/);
  assert.match(with1({ ...f.shapes[0], way: 'y', x: '2' }), /runs into the T-slot/);
  assert.match(with1({ ...newShape('step', f), where: 'left' }), /runs into the T-slot/);
  assert.match(with1(newShape('pad', f)), /raised pads/);
  assert.match(say({ ...f, shapes: [{ ...f.shapes[0], y: '0.2' }] }), /too near to the edge/);
  assert.match(say({ ...f, shapes: [{ ...f.shapes[0], depth: '0.74' }] }), /0\.71 at most/);
  assert.match(say({ ...f, shapes: [{ ...f.shapes[0], depth: '0.25' }] }), /0\.234 high: 0\.294 deep or more/);
  assert.match(say({ ...f, plate: { ...f.plate, form: 'round' } }), /straight sides/);
});

test('a block that nothing is cut into is not said to have something red', async () => {
  const { stopSaid } = await import('../../../page/next_doing.js'), d = newBuild('inch');
  assert.equal(stopping(d).key, '');
  for (const seen of [false, true]) { assert.doesNotMatch(stopSaid(stopping(d), seen), /red/); assert.match(stopSaid(stopping(d), seen), /hole/); }
  d.form.plate.w = 'x';
  assert.ok(stopping(d), 'a size that is none');
  for (const seen of [false, true]) assert.match(stopSaid(stopping(d), seen), /red/);
});
