// The usual parts whose sizes come out of tables (page/new-part/part_kinds.js): each has an example with choices, and is found by the words that people have for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KINDS, NOT_HERE, kindsFor, notHereFor, wordsOf } from '../../../page/new-part/part_kinds.js';
import { WAYS } from '../../../page/new-part/new_part.js';
import { scriptSizes } from '../../../page/part/part_sizes.js';

const ALL = KINDS.flatMap(([, list]) => list), found = (text) => kindsFor(text).flatMap(([, list]) => list.map(([id]) => id));

test('every kind has an example with choices, each group of sizes belongs to a choice that there is, and what is not made is said', () => {
  assert.ok(WAYS.some(([id]) => id === 'kind'));
  assert.equal(new Set(ALL.map(([id]) => id)).size, ALL.length);
  for (const [stem] of ALL) {
    const groups = scriptSizes(fs.readFileSync(new URL(`../../../examples/parts/${stem}.py`, import.meta.url), 'utf8')), cells = groups.flatMap((g) => g.rows.map((r) => r.cells[0]));
    assert.ok(cells.length > 2 && cells.some((c) => c.pick), stem);
    for (const c of cells) if (c.pick) assert.equal(new Set(c.pick).size, c.pick.length, `${stem}: ${c.id}`);
    for (const g of groups) {
      assert.ok(g.title, `${stem}: a group without a title`);
      if (g.when) { const c = cells.find((q) => q.id === g.when.id); assert.ok(c && g.when.is.every((v) => c.pick.includes(v)), `${stem}: ${g.title}`); }
    }
    assert.ok(fs.existsSync(new URL(`../../../examples/programs/${stem}.cad.json`, import.meta.url)), `${stem} has no program: examples/make_parts.py ${stem}`);
  }
  for (const what of [/helical/i, /V-belt/, /bevel/]) assert.ok(NOT_HERE.some((t) => what.test(t)));
});
test('they are found by what people call them, by more than one word, and in the plural', () => {
  for (const [text, id] of [
    ['flange', 'pipe_flange'], ['PN16', 'pipe_flange'], ['ansi', 'pipe_flange'], ['collars', 'shaft_collar'], ['pillow block', 'bearing_housing'], ['608', 'bearing_housing'], ['nema 23', 'motor_plate'], ['stepper', 'motor_plate'],
    ['timing', 'belt_pulley'], ['chain', 'sprocket'], ['T-nut', 't_nut'], ['tee nuts', 't_nut'], ['vice', 'vise_jaw'], ['coupler', 'shaft_coupling'], ['2 inch flange', 'pipe_flange'], ['3/4 collar', 'shaft_collar'],
    ['bearing 6305', 'bearing_housing'], ['6205', 'bearing_housing'], ['enclosure', 'enclosure'], ['arduino', 'enclosure'], ['rack', 'front_panel'], ['busbar', 'bus_bar'], ['ssr', 'heat_sink'], ['18650', 'cell_holder'],
    ['bspp', 'port_manifold'], ['hinges', 'hinge'], ['kart', 'axle_hub'], ['go kart', 'brake_disc'], ['kart', 'sprocket'], ['axle', 'axle_hub'], ['box', 'enclosure'], ['case', 'enclosure'],
    ['battery', 'cell_holder'], ['batteries', 'cell_holder'], ['bus bar', 'bus_bar'], ['heatsink', 'heat_sink'], ['spanner', 'wrench'], ['open end wrench', 'wrench'], ['rotor', 'brake_disc'], ['disk', 'brake_disc'],
    ['washer', 'spacer'], ['bushings', 'spacer'], ['standoff', 'spacer'], ['shim', 'spacer'], ['spline', 'drive_plate'], ['hex', 'drive_plate'], ['bell crank', 'lever'], ['link', 'lever'],
    ['arm', 'lever'], ['eccentric', 'cam'], ['cams', 'cam'], ['faceplate', 'front_panel'], ['manifold', 'port_manifold'], ['wheel hub', 'axle_hub'],
  ]) assert.ok(found(text).includes(id), `${text}: ${found(text)}`);
  assert.ok(KINDS.length <= 6, 'groups that are seen at once');
  assert.deepEqual(found('gt2'), ['belt_pulley']);
  assert.equal(found('').length, ALL.length);
  assert.deepEqual(found('teapot'), []);
  assert.deepEqual(found('pipe'), ['pipe_flange']);
  assert.deepEqual(found('3/4'), []);
  // (v belt found the motor plate: a servo, and its belt)
  for (const [text, what] of [['v belt', /^V-belt/], ['V-belt pulley', /^V-belt/], ['helical gear', /^Helical/], ['worm', /^Helical/], ['bevel', /bevel/i]]) { assert.deepEqual(found(text), [], text); assert.match(notHereFor(text)[0], what); }
  assert.deepEqual([notHereFor(''), notHereFor('flange')], [[], []]);
  assert.match(wordsOf('pipe_flange'), /b16\.5/);
  assert.equal(wordsOf('star_knob'), '');
});
