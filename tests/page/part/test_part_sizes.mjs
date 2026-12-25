import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { scriptSizes, resizeScript, sizesTypedIn, turnScript, specSizes, resizeSpec, blockFor, withSetup, pieceLeft, withJaws } from '../../../page/part/part_sizes.js';

const PY = `from build123d import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# The housing
length = 5          # Length
bore = 1.375 / 2    # Bearing seat, radius
deep_end = .35

# Screws
count = 4
part = Box(length, 4, 1)
bore = 2
for x in (1, 2):
    y = 3
`;

test('the numbers a script gives names to are its sizes, in its own words', () => {
  const g = scriptSizes(PY);
  assert.deepEqual(g.map((x) => [x.title, x.rows.map((r) => [r.label, r.cells[0].id, r.cells[0].text])]), [
    ['The housing', [['Length', 'length', '5'], ['Bearing seat, radius', 'bore', '1.375/2'], ['Deep end', 'deep_end', '.35']]],
    ['Screws', [['Count', 'count', '4']]],
  ]);
  assert.deepEqual(scriptSizes('part = Box(1, 2, 3)\n'), []);
  assert.deepEqual(scriptSizes("TO_INCH = 1.0\ndef build_part():\n    pass\n"), []);          // made from a list of features
});

test('only the first line of a name is changed, and its comment stays', () => {
  const out = resizeScript(PY, new Map([['length', 6.25], ['bore', 1 / 3]]));
  assert.match(out, /^length = 6\.25          # Length$/m);
  assert.match(out, /^bore = 0\.33333    # Bearing seat, radius$/m);
  assert.match(out, /^bore = 2$/m);
  assert.equal(resizeScript(PY, new Map()), PY);
});

const SPEC = { name: 'P', units: 'inch', stock: { x: 4, y: 3, z: 0.5 }, features: [
  { type: 'hole', at: [[0.5, 0.5], [3.5, 0.5], [3.5, 2.5], [0.5, 2.5]], dia: 0.25, depth: 'through', cbore: { dia: 0.4, depth: 0.2 } },
  { type: 'pocket', center: [2, 1.5], size: [1, 0.75], r: 0.125, depth: 0.25 },
  { type: 'slot', from: [3, 1], to: [3.4, 1], width: 0.25, depth: 0.1 },
  { type: 'hole', at: [[1, 0.6]], dia: 0.2, depth: 0.3 }] };
const cells = (spec) => Object.fromEntries(specSizes(spec).flatMap((g) => g.rows).flatMap((r) => r.cells).map((c) => [c.id, c.text]));

test('a list of features gives its sizes by name, four corner holes one distance', () => {
  const g = specSizes(SPEC);
  assert.deepEqual(g.map((x) => x.title), ['', '4 holes', 'Pocket', 'Slot', 'Hole']);
  const c = cells(SPEC);
  assert.equal(c['0.depth'], 'through');
  assert.equal(c['0.inset.0'], '0.5');
  assert.equal(c['0.at.0.0'], undefined);
  assert.equal(c['0.cbore.dia'], '0.4');
  assert.equal(c['3.at.0.1'], '0.6');
});

test('a longer block keeps the middle in the middle and the edges where they were', () => {
  const out = resizeSpec(SPEC, new Map([['stock.x', 6]]));
  assert.deepEqual(out.features[0].at, [[0.5, 0.5], [5.5, 0.5], [5.5, 2.5], [0.5, 2.5]]);
  assert.deepEqual(out.features[1].center, [3, 1.5]);
  assert.deepEqual([out.features[2].from, out.features[2].to], [[5, 1], [5.4, 1]]);
  assert.deepEqual(out.features[3].at, [[1, 0.6]]);
  assert.equal(SPEC.stock.x, 4);
});

test('one size changes nothing else', () => {
  const out = resizeSpec(SPEC, new Map([['0.dia', 0.3125], ['0.inset.0', 0.75], ['1.size.0', 1.5], ['3.depth', 'through']]));
  assert.deepEqual(out.features[0].at[1], [3.25, 0.5]);
  assert.deepEqual([out.features[0].dia, out.features[0].cbore, out.features[1].size, out.features[3].depth], [0.3125, { dia: 0.4, depth: 0.2 }, [1.5, 0.75], 'through']);
  assert.deepEqual(resizeSpec(SPEC, new Map()), SPEC);
});

test('a text that is engraved is a size too, in the Python and in a list of features', () => {
  const py = 'units("inch")\nserial = 17      # Serial number\ntext = "PN \\"7\\""  # Text on top\nface = "+Z"\npart = Box(1, 2, 3)\nengrave(text, at=(0, 0))\n# engrave("NOT THIS")\nengrave(\'REV A\\nB\', at=(0, 1)); engrave(f"S/N {serial:04d}")\n';
  const rows = scriptSizes(py).flatMap((g) => g.rows).map((r) => [r.label, r.cells[0].id, r.cells[0].text, !!r.cells[0].words]);
  assert.deepEqual(rows, [['Serial number', 'serial', '17', false], ['Text on top', 'text', 'PN "7"', true], ['Text', 'engrave 0', 'REV A\\nB', true]]);
  const out = resizeScript(py, new Map([['serial', 18], ['text', 'PN "8" \\ x'], ['engrave 0', 'REV B\\nC']]));
  assert.match(out, /^serial = 18      # Serial number$/m);
  assert.ok(out.includes('text = "PN \\"8\\" \\\\ x"  # Text on top\n'), out);
  assert.ok(out.includes('engrave("REV B\\nC", at=(0, 1)); engrave(f"S/N {serial:04d}")\n') && out.includes('# engrave("NOT THIS")\n'), out);
  assert.equal(resizeScript(py, new Map()), py);
  assert.deepEqual(scriptSizes(out).flatMap((g) => g.rows).map((r) => r.cells[0].text), ['18', 'PN "8" \\ x', 'REV B\\nC']);

  const spec = { ...SPEC, features: [{ type: 'engrave', text: 'PN 1042', at: [[2, 1]], height: 0.125, depth: 0.005, align: 'center' }] };
  const [, g] = specSizes(spec);
  assert.equal(g.title, 'Engraving');
  assert.deepEqual(g.rows.map((r) => [r.label, ...r.cells.map((c) => c.id)]), [['Text', '0.text'], ['Height of the letters', '0.height'], ['Depth', '0.depth'], ['At', '0.at.0.0', '0.at.0.1']]);
  const next = resizeSpec(spec, new Map([['0.text', 'PN 1043'], ['0.height', 0.1], ['stock.x', 5]])).features[0];
  assert.deepEqual(next, { type: 'engrave', text: 'PN 1043', at: [[2.5, 1]], height: 0.1, depth: 0.005, align: 'center' });
});

test('the block grows and shrinks with the part', () => {
  const b = blockFor({ min: [-0.125, -0.125, -1.05], max: [5.125, 4.125, 0.05] }, { min: [0, 0, -0.75], max: [5, 4, 0] }, { min: [0, 0, -1], max: [6, 4, 0] });
  assert.deepEqual(b, { min: [-0.125, -0.125, -1.3], max: [6.125, 4.125, 0.05] });
});

test('the other side: the setup the script has for it, else one more', () => {
  const s = 'part = 1\nsetup("top")\n', top = { name: 'top', face: '+Z' };
  assert.deepEqual(withSetup(s, [top, { name: 'flip', face: '-Z' }], '-Z'), { script: s, setup: 'flip' });
  assert.deepEqual(withSetup(s, [top], '-Z'), { script: s + 'setup("back", "-Z", origin="corner")\n', setup: 'back' });
  assert.deepEqual(withSetup('part = 1\n', [{ ...top, origin: 'model' }], '-Z'), { script: 'part = 1\nsetup("top", "+Z", origin="model")\nsetup("back", "-Z", origin="corner")\n', setup: 'back' });
  assert.equal(withSetup(s, [top, { name: 'back', face: '+Y' }], '-Z').setup, 'other side');
});

test('the piece a program leaves: its own outline once it is cut free, the block\'s sides while they are held', () => {
  const part = { min: [0, 0, -0.75], max: [4, 3, 0] }, cut = (z, x = -0.25) => [{ type: 'feed', start: [x, 0, z], end: [x, 3, z] }];
  const thin = { min: [-0.125, -0.125, -0.75], max: [4.125, 3.125, 0.05] }, thick = { ...thin, min: [-0.125, -0.125, -1.05] };
  assert.deepEqual(pieceLeft(thin, part, cut(-0.77)), { min: [0, 0, -0.75], max: [4, 3, 0] });
  assert.deepEqual(pieceLeft(thick, part, cut(-0.77)), { min: thick.min, max: [4.125, 3.125, 0] });
  assert.deepEqual(pieceLeft(thin, part, cut(-0.9, 2)), { min: thin.min, max: [4.125, 3.125, 0] });          // a hole through it frees nothing
  assert.deepEqual(pieceLeft(thin, part, cut(-0.5)), { min: thin.min, max: [4.125, 3.125, 0] });
});

test('soft jaws for a part, by its height', () => {
  const s = 'units("mm")\npart = step()\n\nsetup("top")\nsetup("back", "-Z")\n';
  assert.match(withJaws(s, '-Z', 12.7, true), /setup\("back", "-Z"\)\n\n# Soft jaws\njaw_deep = 3 +# How deep the part sits in them\npart = soft_jaws\(part, "-Z", jaw_deep\)\nsetup\("jaws"\)\n$/);
  assert.match(withJaws(s, '-Z', 90, true), /jaw_deep = 8 /);
  // that side's program has its zero in the part's middle: so has the jaws'
  assert.match(withJaws(s, '-Z', 90, true, [-50.8, -25.4]), /setup\("jaws", origin=\(50\.8, 25\.4, 0\)\)\n$/);
  assert.match(withJaws(s, '-Y', 0.9, false), /jaw_deep = 0\.25 /);
  assert.equal(withJaws('result = Box(1, 1, 1)\n', '-Z', 1, false), null);
  assert.equal(withJaws(withJaws(s, '-Z', 12, true), '-Z', 12, true), null);          // no jaws for jaws
  assert.equal(scriptSizes(withJaws(s, '-Z', 12.7, true)).flatMap((g) => g.rows).some((r) => r.label === 'How deep the part sits in them'), true);
});

const PICKS = `units("inch")
# Teeth
chain = "40"            # Chain: 25 | 35 | 40 | 08B
teeth = 20              # How many
bevel = True            # Sides bevelled
debug = False
kind = "x"              # Kind of thing, any text

# Hub
hub = "usual"           # Hub on one side: usual | none | own

# Own hub, for hub = own
hub_wide = 1.5          # Diameter

# Size of the holes, for hub = none or own
hole = 0.375            # Diameter

# More: rarely wanted
odd = "z"               # Odd one: a | b
part = Box(1, 1, 1)
`;

test('choices and yes or no in the Python are fields with a list, and groups are folded away or there only with a choice', () => {
  const g = scriptSizes(PICKS);
  assert.deepEqual(g.map((x) => [x.title, x.fold, x.when, x.rows.map((r) => [r.label, r.cells[0].id, r.cells[0].text, r.cells[0].pick])]), [
    ['Teeth', undefined, undefined, [['Chain', 'chain', '40', ['25', '35', '40', '08B']], ['How many', 'teeth', '20', undefined], ['Sides bevelled', 'bevel', 'yes', ['yes', 'no']]]],
    ['Hub', undefined, undefined, [['Hub on one side', 'hub', 'usual', ['usual', 'none', 'own']]]],
    ['Own hub', undefined, { id: 'hub', is: ['own'] }, [['Diameter', 'hub_wide', '1.5', undefined]]],
    ['Size of the holes', undefined, { id: 'hub', is: ['none', 'own'] }, [['Diameter', 'hole', '0.375', undefined]]],
    ['Rarely wanted', true, undefined, [['Odd one', 'odd', 'z', ['z', 'a', 'b']]]],
  ]);
  const out = resizeScript(PICKS, new Map([['chain', '08B'], ['bevel', 'no'], ['hub', 'own'], ['hub_wide', 2]]));
  assert.match(out, /^chain = "08B" {12}# Chain: 25 \| 35 \| 40 \| 08B$/m);
  assert.match(out, /^bevel = False {12}# Sides bevelled$/m);
  assert.match(out, /^debug = False$/m);
  assert.deepEqual(scriptSizes(out).slice(0, 3).flatMap((q) => q.rows).map((r) => r.cells[0].text), ['08B', '20', 'no', 'own', '2']);
  assert.equal(resizeScript(PICKS, new Map()), PICKS);
});

test('a part that was kept when its maker still went by the unit gets a line with its unit and its bore when mm is chosen, once, and its fields stay as they are', () => {
  const old = 'typed_in = "inch"  # Lengths are typed in: inch | mm\nthick = 1/2  # Thickness\nbore = 3/4  # Bore\nteeth = 12  # How many\n\none, said, step = typed(typed_in)\n', mm = turnScript(old, 'typed_in', 'mm');
  assert.match(mm, /^teeth = 12 .*\ntyped_in, bore, thick = as_made\("inch", 3\/4, typed_in, bore, thick\) .*\n\none, said/m);
  assert.deepEqual(scriptSizes(mm).flatMap((g) => g.rows.map((r) => `${r.cells[0].id} ${r.cells[0].text}`)), ['typed_in mm', 'thick 12.7', 'bore 19.05', 'teeth 12']);
  assert.equal(turnScript(turnScript(mm, 'typed_in', 'inch'), 'typed_in', 'mm'), mm);
  assert.doesNotMatch(resizeScript(old, new Map([['bore', 1]])), /as_made/, 'another size in the same unit');
  // (one that goes by the size, and one that has nothing that is usual)
  for (const other of [old.replace('typed(typed_in)', 'typed(typed_in, by=bore)') + 'metric = made_in(bore, typed_in) == "mm"\n', old.replace('said, step', 'said, _')]) assert.doesNotMatch(turnScript(other, 'typed_in', 'mm'), /as_made/);
});

test('mm chosen in place of inch: the lengths that are typed in it are the same ones, and come back as they were', () => {
  const says = 'high = 38\n# typed_in is for: high, own_long; measured is for: pressure\n';
  assert.deepEqual([sizesTypedIn(says, 'typed_in'), sizesTypedIn(says, 'measured'), sizesTypedIn(says, 'bars')], [['high', 'own_long'], ['pressure'], []]);
  // in the script they are exact, and a field shows them short
  const py = 'units("inch")\ntyped_in = "mm"  # Typed in: mm | inch\nbore = 6  # Bore\nteeth = 12  # How many\nlong = 25.4  # Length\nthin = 0.396875  # Thin\n# typed_in is for: bore, long, thin\n', inch = turnScript(py, 'typed_in', 'inch');
  assert.match(inch, /^typed_in = "inch"  # Typed in: mm \| inch\nbore = 0\.236220472  # Bore\nteeth = 12  # How many\nlong = 1  # Length\nthin = 0\.015625  # Thin$/m);
  assert.deepEqual(scriptSizes(inch)[0].rows.map((r) => r.cells[0]).map((c) => [c.id, c.text, c.exact]), [['typed_in', 'inch', undefined], ['bore', '0.2362', 0.236220472], ['teeth', '12', undefined], ['long', '1', undefined], ['thin', '0.015625', undefined]]);
  assert.equal(turnScript(inch, 'typed_in', 'mm'), py);
  // in the examples every one that is named is a size, and the page would find the same ones in a part that was kept before they were named
  const dir = new URL('../../../examples/parts/', import.meta.url);
  let n = 0;
  for (const f of fs.readdirSync(dir).filter((q) => q.endsWith('.py'))) {
    const text = fs.readFileSync(new URL(f, dir), 'utf8'), ids = scriptSizes(text).flatMap((g) => g.rows.flatMap((r) => r.cells.map((c) => c.id))), before = text.replace(/^#.*\bis for: .*$/m, '#');
    for (const by of ['typed_in', 'own_in', 'bore_in', 'bolts_in', 'measured']) {
      const list = sizesTypedIn(text, by);
      for (const id of list) { n += 1; assert.ok(ids.includes(id) && ids.includes(by), `${f}: ${id}`); }
      if (by !== 'measured') assert.deepEqual(sizesTypedIn(before, by).sort(), [...list].sort(), `${f}: ${by}`);
    }
  }
  assert.ok(n > 120, `${n}`);
});
