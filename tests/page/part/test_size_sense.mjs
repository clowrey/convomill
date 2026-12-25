// The sizes somebody types for a part: what can't be meant, what is said when no part comes of them, and how many pieces one is in (page/part/size_sense.js); and the
// fields themselves (page/part/next_sizes.js) on a page that is none (node --test test_size_sense.mjs)
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';
import { isCount, oddSizes, whyNot, piecesOf } from '../../../page/part/size_sense.js';
import { scriptSizes } from '../../../page/part/part_sizes.js';
import { cleanCam } from '../../../planner/part_program.js';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function';
const SCRIPT = 'units("mm")\n# Fins\nslots = 5   # Slots\nwide = 6   # Width\nlow = -3   # Offset\npart = Box(1, 1, 1) - [Pos(i, 0) for i in range(slots)]\nsetup("top")\n';

test('a number that says how many is known by its use', () => {
  assert.ok(isCount(SCRIPT, 'slots', '5') && isCount('PolarLocations(r / 2, teeth)', 'teeth', '20') && isCount('GridLocations(a, a, columns, rows)', 'rows', '2'));
  assert.ok(!isCount(SCRIPT, 'wide', '6') && !isCount('GridLocations(apart, apart, 2, 2)', 'apart', '31') && !isCount('range(teeth)', 'tee', '2') && !isCount('range(x)', 'x', '1.5'));
  // the examples' own
  for (const [name, id] of [['sprocket', 'teeth'], ['heat_sink', 'slots'], ['collet_rack', 'columns']]) {
    const s = fs.readFileSync(new URL(`../../../examples/parts/${name}.py`, import.meta.url), 'utf8'), all = scriptSizes(s).flatMap((g) => g.rows.flatMap((r) => r.cells));
    assert.ok(isCount(s, id, all.find((c) => c.id === id).text), `${name} ${id}`);
  }
});

test('what can not be meant is said at its field, and nothing else is', () => {
  const cells = scriptSizes(SCRIPT).flatMap((g) => g.rows.flatMap((r) => r.cells.map((c) => ({ ...c, label: r.label, title: g.title })))), odd = (o) => oddSizes(cells, new Map(Object.entries(o)), SCRIPT);
  assert.deepEqual(odd({ slots: 7, wide: 8, low: -4 }), []);
  assert.deepEqual(odd({ wide: -5 }), [{ id: 'wide', text: 'Fins, Width: type a number over 0' }]);
  assert.deepEqual(odd({ slots: 5.5 }), [{ id: 'slots', text: 'Fins, Slots: type a whole number' }]);
  assert.deepEqual(odd({ wide: 0 }), [], 'whether 0 works is for the part to say');
});

test('the kernel\'s words are not shown to anybody', () => {
  const say = (e, ...typed) => whyNot(e, typed), seat = { title: 'Bearing', label: 'Bearing seat', now: '60' };
  assert.equal(say('width and height must be > 2*radius', { title: 'Block', label: 'Corner radius', now: '40' }), 'The part can\'t be made with Block, Corner radius 40: a corner radius is more than half of its side');
  assert.match(say('"BRG 608-22" is not on the part\'s surface: at (-16.01, -18.85, 0) no flat face looks to +Z. The face there is at Z-8: give it z=-8', seat), /^The part can't be made with Bearing seat 60: the text “BRG 608-22” has no flat face/);
  for (const e of ['Standard_ConstructionError', 'Standard_DomainError: ', 'BRepSweep_Translation::Constructor', 'Cannot build face(s): wires not planar', 'gp_Circ() - radius should be positive number', '2D offset failed with distance 0.0', 'list index out of range', 'cone with negative or null height', '']) assert.match(say(e, seat), /: its shapes do not go together any more/, e);
  assert.match(say('Traceback\n  x\nValueError: At least 1 elements required, requested 1, 0'), /with these sizes: there has to be at least one of each$/);
  assert.match(say('Unable to find a tangent arc'), /a corner radius of 0 does not work here/);
  assert.match(say('Fillet algorithm failed for Vertex(-25.0, 19.0, 0.0) with radius 4'), /a rounded corner is too big/);
  assert.match(say('Slot requires that width > height. Got: width=0, height=6'), /a slot has to be longer than it is wide/);
  assert.match(say('ValueError: dia must be a positive number'), /: a diameter comes out as 0 or less$/);
  // what a part's own Python says about itself stays as it is
  assert.equal(say('ValueError: The keyway is deeper than the hub'), 'The part can\'t be made with these sizes: The keyway is deeper than the hub');
  assert.match(say('x', seat, seat, seat), /with these sizes/);
});

/** a box as the part has one: six faces, each with its own points */
function boxes(...list) {
  const res = { verts: [], tris: [], faces: [] };
  for (const [lo, hi, inside] of list) for (let a = 0; a < 3; a += 1) for (const end of [0, 1]) {
    const [b, c] = [(a + 1) % 3, (a + 2) % 3], p = (u, v) => { const q = [0, 0, 0]; q[a] = (end ? hi : lo)[a]; q[b] = (u ? hi : lo)[b]; q[c] = (v ? hi : lo)[c]; return q; };
    res.verts.push(...p(0, 0), ...p(1, 0), ...p(1, 1), ...p(0, 1));
    res.tris.push(...((!!end !== !!inside) ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]));
    res.faces.push({ v: 4, t: 2 });
  }
  return res;
}
test('a part that falls apart is counted', () => {
  assert.equal(piecesOf(boxes([[0, 0, 0], [1, 1, 1]])), 1);
  assert.equal(piecesOf(boxes([[0, 0, 0], [1, 1, 1]], [[2, 0, 0], [3, 1, 1]], [[0, 5, 0], [3, 6, 1]])), 3);
  assert.equal(piecesOf(boxes([[0, 0, 0], [9, 9, 9]], [[2, 2, 2], [3, 3, 3], true])), 1, 'a hollow is no piece');
  assert.equal(piecesOf(null), 1);
  for (const name of ['part_notch', 'part_pockets', 'part_flange', 'part_edges']) assert.equal(piecesOf(JSON.parse(fs.readFileSync(fileNamed(`${name}.json`), 'utf8'))), 1, name);
});

test('the fields: another material, what is refused at once, what fell apart, and what came of it', { skip: !can && 'needs a newer node' }, async () => {
  const { createSizes } = await import(`${S}page/part/next_sizes.js`), page = createPage('<html><body><div id="sizes"></div><div id="made"></div></body></html>'), { document } = page, box = document.getElementById('sizes'), said = document.getElementById('made');
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const one = { units: 'mm', setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [], notes: [], bounds: { min: [0, 0, -1], max: [40, 30, 0] }, edges: [], ...boxes([[0, 0, -1], [40, 30, 0]]) }, two = { ...one, ...boxes([[0, 0, -1], [10, 30, 0]], [[20, 0, -1], [40, 30, 0]]) };
  let program = { title: 'SINK.ngc', file: 'SINK.ngc', version: 1, origin: { from: ['python'], example: true }, result: { segments: [] } }, made = one, planned = [], verdict = null, posts = [], makes = false, seen = [];
  const cam = { ...cleanCam({ material: 'aluminum' }), name: 'SINK', over: { a: { rpm: 3000, feed: 20 }, b: { tool: 7, feed: 9 } } };
  const part = { title: 'SINK.ngc', script: SCRIPT, cam, camKnown: true, made: one, notes: [], own: { setup: 'top', bounds: { min: [0, 0, -0.1], max: [1, 1, 0] } }, known: async () => {}, ensure: async () => true, apart: async () => made, shop: async () => ({ tools: [], library: null }) };
  const sizes = createSizes(box, { el, keep: { get: (_k, v) => v, set() {} }, part, program: () => program, block: () => ({ min: [0, 0, -0.04], max: [1.6, 1.2, 0] }), idle: () => true, covered: () => false, fits: () => '', waits: () => false, notesOn: () => [], info() {}, said, changed() {}, open() {}, made() {}, checked: () => verdict,
    show: (r, at) => seen.push(r ? [r === made, at.name, planned.length] : null), first: (q) => seen.push(q),
    plan: async (_r, o, far) => { planned.push(o); far(0.5, 'half', { first: 'its first holding' }); return makes ? { ok: true, program: 'M30', kind: 'dp', tools: [], cuts: [], warnings: [] } : { ok: false, errors: ['planned'] }; }, post: async (_u, b) => { posts.push(b); return { ok: true, part: { title: 'SINK_2.ngc' } }; } });
  await sizes.load();
  const field = (label) => box.querySelectorAll('input').find((q) => q.getAttribute('aria-label') === label), pick = box.querySelectorAll('select').at(-1);
  assert.equal(pick.value, 'aluminum');
  // refused before anything is built
  field('Fins, Slots').type('5.5');
  assert.equal(sizes.called, 'the new sizes');
  await sizes.make();
  assert.match(said.textContent, /Fins, Slots: type a whole number/);
  assert.ok(field('Fins, Slots').classList.contains('bad'));
  sizes.drop();
  assert.ok(!field('Fins, Slots').classList.contains('bad') && !sizes.dirty);
  // two walls with nothing between them
  made = two;
  field('Fins, Width').type('9');
  await sizes.make();
  assert.match(said.textContent, /the part falls into 2 pieces/);
  assert.equal(planned.length, 0);
  made = { error: 'ValueError: Unable to find a tangent arc' };
  await sizes.make();
  assert.match(said.textContent, /with Fins, Width 9: a corner radius of 0/);
  sizes.drop();
  // steel instead of aluminum: planned for steel, without the speeds that were typed for aluminum, and it waits like a size when the page is left
  made = one;
  pick.value = 'steel';
  pick.onchange({});
  assert.deepEqual([sizes.called, sizes.typed, sizes.waiting.get()], ['the new material', true, { '#material': 'steel' }]);
  assert.ok(!sizes.cells.some((c) => c.id === '#material'), 'it is no size that a hole or a pocket has');
  await sizes.make();
  assert.equal(planned.length, 1, said.textContent);
  assert.deepEqual([planned[0].material, planned[0].over], ['steel', { b: { tool: 7 } }]);
  assert.match(said.textContent, /planned/);
  assert.deepEqual(seen, [null, null, 'its first holding', null], 'the same part in steel looks as it did; and what came to nothing is taken back');
  // a new size: the part is seen as soon as it is built, before anything is planned
  seen = [];
  sizes.drop();
  field('Fins, Width').type('2.5');
  await sizes.make();
  assert.deepEqual(seen, [[true, 'top', 1], 'its first holding', null]);
  sizes.drop();
  // beside an example goes one with its name, not with the first letters of it, whichever kind of program it is
  program = { ...program, title: 'bearing_block.dp', file: 'bearing_block.dp', is_dp: true };
  part.title = 'bearing_block.dp';
  await sizes.load();
  box.querySelectorAll('select').at(-1).value = 'steel';
  box.querySelectorAll('select').at(-1).onchange({});
  makes = true;
  seen = [];
  await sizes.make();
  assert.deepEqual(seen, ['its first holding'], 'it stays until the program is there');
  assert.deepEqual([posts.at(-1).make.name, posts.at(-1).make.changed, posts.at(-1).make.kind], ['BEARING_BLOCK_2', true, 'dp']);
  assert.match(said.textContent, /Back to bearing_block|^$/);
  part.title = 'SINK.ngc';
  program = { title: 'SINK.ngc', file: 'SINK.ngc', version: 2, origin: {}, result: { segments: [] } };
  await sizes.load();
  sizes.waiting.put(null);
  assert.equal(sizes.typed, false);
  sizes.waiting.put({ '#material': 'brass' });
  assert.equal(box.querySelectorAll('select').at(-1).value, 'brass');
});

test('a choice is a list, what goes with another one is hidden, and what the Python says of a size stands at its field', { skip: !can && 'needs a newer node' }, async () => {
  const { createSizes } = await import(`${S}page/part/next_sizes.js`), page = createPage('<html><body><div id="sizes"></div><div id="made"></div></body></html>'), { document } = page, box = document.getElementById('sizes'), said = document.getElementById('made');
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const script = `units("inch")\n# Bore\nbore = 0.5  # Diameter\nkey = "usual"  # Keyway: usual | none | own\nround = True  # Rounded\n\n# Own keyway, for key = own\nwide = 0.1  # Width\n\n# More: rarely wanted\nodd = 3  # Odd one\npart = 1\n`;
  const program = { title: 'P.ngc', file: 'P.ngc', version: 1, origin: { from: ['python'] }, result: { segments: [] } }, seen = [];
  const part = { title: 'P.ngc', script, cam: { ...cleanCam({ material: 'aluminum' }), name: 'P' }, camKnown: true, made: { units: 'inch', setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [], bounds: { min: [0, 0, -1], max: [1, 1, 0] }, ...boxes([[0, 0, -1], [1, 1, 0]]) }, own: { setup: 'top', bounds: { min: [0, 0, -1], max: [1, 1, 0] } }, notes: [],
    known: async () => {}, ensure: async () => true, apart: async (s) => { seen.push(s); return { error: 'Traceback\nValueError: At bore: too big for this hub: at most 0.4 in' }; }, shop: async () => ({ tools: [] }) };
  const sizes = createSizes(box, { el, keep: { get: (_k, v) => v, set() {} }, part, program: () => program, block: () => null, idle: () => true, covered: () => false, fits: () => '', waits: () => false, notesOn: () => [], changed() {}, info() {}, said, post: async () => ({ ok: true }) });
  await sizes.load();
  const list = (label) => box.querySelectorAll('select').find((q) => q.getAttribute('aria-label') === label), own = () => box.querySelectorAll('h3').find((q) => q.textContent === 'Own keyway').parentNode;
  assert.deepEqual(list('Bore, Keyway').querySelectorAll('option').map((o) => o.value), ['usual', 'none', 'own']);
  assert.equal(own().hidden, true);
  assert.equal(box.querySelectorAll('summary').at(-1).textContent, 'Rarely wanted');
  const set = (label, v) => { const q = list(label); q.value = v; q.onchange({}); };
  set('Bore, Keyway', 'own');
  assert.equal(own().hidden, false);
  set('Bore, Rounded', 'no');
  assert.deepEqual(sizes.waiting.get(), { key: 'own', round: 'no' });
  sizes.type('key', 'no such thing');
  assert.equal(sizes.waiting.get().key, 'own', 'only what is in the list');
  await sizes.make();
  assert.match(seen.at(-1), /^key = "own" {2}# Keyway: usual \| none \| own\nround = False {2}# Rounded$/m);
  assert.match(said.textContent, /^Bore, Diameter: too big for this hub: at most 0\.4 in/);
  assert.ok(box.querySelectorAll('input').find((q) => q.getAttribute('aria-label') === 'Bore, Diameter').classList.contains('bad'));
  sizes.drop();
  assert.equal(own().hidden, true);
});

test('sizes that make the part too big for the machine are marked, with what it has', { skip: !can && 'needs a newer node' }, async () => {
  const { createSizes } = await import(`${S}page/part/next_sizes.js`), { tooBig } = await import(`${S}planner/read-files/step_design.js`), page = createPage('<html><body><div id="sizes"></div><div id="made"></div></body></html>'), { document } = page, box = document.getElementById('sizes'), said = document.getElementById('made');
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const of = (w) => ({ units: 'inch', setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [], notes: [], edges: [], bounds: { min: [0, 0, -1], max: [w, 1, 0] }, ...boxes([[0, 0, -1], [w, 1, 0]]) }), program = { title: 'P.ngc', file: 'P.ngc', version: 1, origin: { from: ['python'] }, result: { segments: [] } };
  const part = { title: 'P.ngc', script: 'units("inch")\nteeth = 20  # Teeth\nbore = 1  # Bore\npart = 1\n', cam: { ...cleanCam({ material: 'aluminum' }), name: 'P' }, camKnown: true, made: of(1), own: { setup: 'top', bounds: { min: [0, 0, -1], max: [1, 1, 0] } }, notes: [], known: async () => {}, ensure: async () => true, apart: async () => of(40), shop: async () => ({ tools: [] }) };
  const sizes = createSizes(box, { el, keep: { get: (_k, v) => v, set() {} }, part, program: () => program, block: () => ({ min: [0, 0, -1], max: [1, 1, 0] }), idle: () => true, covered: () => false, fits: (b) => tooBig(b.max.map((v, i) => v - b.min[i]), [30, 16, 20]), waits: () => false, notesOn: () => [], changed() {}, info() {}, said, post: async () => ({ ok: true }) });
  await sizes.load();
  const field = (label) => box.querySelectorAll('input').find((q) => q.getAttribute('aria-label') === label);
  field('Teeth').type('60');
  await sizes.make();
  assert.match(said.textContent, /^Teeth 60: with its block it is too big for this machine\. It is 40 .* reaches in X\. It has 30 × 16 × 20 in\./);
  assert.ok(field('Teeth').classList.contains('bad') && !field('Bore').classList.contains('bad'));
});
test('a hole that is beside the part with a new size: said by its place, without the words of the script', () => {
  const said = whyNot('ValueError: The 0.2505 reamed hole at (2.7139, 1.12413, 0) is not in the part: subtract it (part -= reamed_hole(...)) and place it with at=, not by moving it', [{ label: 'Diameter', title: 'Cover, Diameter', now: '4.8' }]);
  assert.match(said, /the 0\.2505 reamed hole at X 2\.714 Y 1\.124 would be beside the part/);
  assert.doesNotMatch(said, /subtract|at=/);
  assert.match(whyNot('ValueError: The 1/4-20 hole at (1, 2, 0) is not in the part: subtract it (part -= tapped_hole(...)) and place it with at=, not by moving it'), /the 1\/4-20 hole at X 1 Y 2 would/);
});

test('what is typed is built before anybody asks for it, once, and only where that is quick', { skip: !can && 'needs a newer node' }, async () => {
  const { createSizes } = await import(`${S}page/part/next_sizes.js`), page = createPage('<html><body><div id="sizes"></div><div id="made"></div></body></html>'), { document } = page, box = document.getElementById('sizes'), said = document.getElementById('made');
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, soon = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const one = { units: 'mm', setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [], notes: [], bounds: { min: [0, 0, -1], max: [40, 30, 0] }, edges: [], ...boxes([[0, 0, -1], [40, 30, 0]]) }, program = { title: 'SINK.ngc', file: 'SINK.ngc', version: 1, origin: { from: ['python'], example: true }, result: { segments: [] } }, built = [], wanted = [];
  let quick = true;
  const part = { title: 'SINK.ngc', script: SCRIPT, cam: { ...cleanCam({ material: 'aluminum' }), name: 'SINK' }, camKnown: true, made: one, notes: [], own: { setup: 'top', bounds: { min: [0, 0, -0.1], max: [1, 1, 0] } }, known: async () => {}, ensure: async () => true, apart: async (code, _step, still) => { built.push(code); wanted.push(still); return one; }, shop: async () => ({ tools: [], library: null }) };
  const sizes = createSizes(box, { el, keep: { get: (_k, v) => v, set() {} }, part, program: () => program, block: () => null, idle: () => true, covered: () => false, fits: () => '', waits: () => false, notesOn: () => [], info() {}, said, changed() {}, open() {}, made() {}, ahead: (made) => made === one && quick, plan: async () => ({ ok: false, errors: ['planned'] }), post: async () => ({ ok: true }) });
  await sizes.load();
  const field = box.querySelectorAll('input').find((q) => q.getAttribute('aria-label') === 'Fins, Width');
  field.type('2');
  field.type('2.5');
  await soon(750);
  assert.equal(built.length, 1, 'one, when the last key was a moment ago');
  assert.match(built[0], /2\.5/);
  assert.equal(wanted[0](), true);
  await sizes.make();
  assert.deepEqual([built.length, built[1] === built[0]], [2, true], 'and that very script is what "Make it" asks for');
  // half a number, a size that makes no sense, and a part that takes long: nothing
  field.type('2.');  field.type('x');
  await soon(700);
  quick = false;
  field.type('3.5');
  await soon(700);
  quick = true;
  field.type('3.6');
  sizes.drop();
  await soon(700);
  assert.equal(built.length, 2);
  // one that waits for its turn while the next number is typed is not built any more: "Make it" waits for no more than the one that is begun
  field.type('4');
  await soon(700);
  field.type('4.5');
  await soon(700);
  assert.deepEqual([built.length, wanted[2](), wanted[3]()], [4, false, true]);
  field.type('5');
  await sizes.make();
  assert.deepEqual([built.length, wanted[3]()], [5, false]);
});
