// The 3D check of a part's programs (for-developers/check_sides.mjs) and what the planner itself says is left (planner/sides/part_left.js): a cutter under its neck, a slot into
// a bore that comes later, and a sharp corner that keeps a big cutter's radius. What stays must be said, and what is said must be so.
// tests/test-data/parts/part_sharp.json: wide_plate of for-developers/side_parts.py as it is now, with sharp corners in its pocket (part_sides.json has an older one, with a radius of 0.5).
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as make from '../../../planner/part_make.js';
import * as geom from '../../../planner/part_geom.js';
import * as holes from '../../../planner/holes/part_holes.js';
import * as cam from '../../../planner/part_cam.js';
import { headOf } from '../../../planner/grooves/part_undercut.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { BUT, checked } from '../../../planner/sides/part_left.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { cutAll, ofWhole } from '../../../for-developers/check_sides.mjs';

const read = (name) => JSON.parse(fs.readFileSync(fileNamed(`${name}.json`), 'utf8')), mods = { ...make, ...geom, ...holes, ...cam, headOf };
const tool = (n, diameter, comment) => ({ tool: n, diameter, comment, profile: parseToolCommentProfile(comment, diameter) });
const MILLS = [tool(1, 0.125, '1/8 end mill'), tool(3, 0.25, '1/4 end mill'), tool(5, 0.375, '3/8 end mill'), tool(7, 0.5, '1/2 end mill')];
const SLOT = '[TSLOT H0.234 N0.25] 1/4 T-slot cutter', WALLS = [...MILLS, tool(22, 0.5, '[CHAMFER 90] spot drill'), tool(28, 0.25, '[DRILL 118] 1/4'), tool(33, 1, '[DRILL 118] 1 in drill')];

test('a T-slot cutter takes away what its head goes through, and not the ledges over it', () => {
  const part = read('part_undercut').t14, tools = [...MILLS, tool(71, 0.5625, SLOT)], m = make.makeProgram(part, { tools }), b = geom.placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds;
  assert.ok(m.ok && m.tools.includes(71), m.errors.join());
  const cut = (words, program = m.program) => cutAll(mods, part, { programs: [{ ...m, program, side: 'Top', face: '+Z' }], block: b }, [...MILLS, tool(71, 0.5625, words)], { cell: 0.015 });
  const r = cut(SLOT);
  assert.deepEqual([r.gouge, r.left, r.neck, r.rapid < 0.02], [0, 0, 0, true], JSON.stringify(r));
  // the same moves with a neck that is wider than the mouth, and with a head that is higher than the slot: both cut into the part
  const neck = cut('[TSLOT H0.234 N0.45] T-slot cutter'), head = cut('[TSLOT H0.4 N0.25] T-slot cutter');
  assert.ok(neck.gouge > 100 && neck.neck > 0.1, JSON.stringify(neck));
  assert.ok(head.gouge > 100, JSON.stringify(head));
  // the mouth is not cut before it: the neck goes through metal
  const lines = m.program.split('\n'), at = lines.findIndex((l) => /^T71\b/.test(l)), alone = cut(SLOT, lines.slice(at).join('\n'));
  assert.ok(at > 0 && alone.neck > 0.1, JSON.stringify(alone));
  // and its head at rapid where the metal is
  assert.ok(cut(SLOT, lines.map((l, i) => (i > at ? l.replace(/\bG[123]\b/, 'G0') : l)).join('\n')).rapid > 0.1);
});

test('a small part with broken edges: the chamfer that is asked for is no fault however fine the cells are, a wider one and a wall that is cut into are', () => {
  const part = { ...read('part_undercut').t14, broken: 0.02 }, tools = [...MILLS, tool(71, 0.5625, SLOT), tool(22, 0.5, '[CHAMFER 90] spot drill')], m = make.makeProgram(part, { tools }), b = geom.placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds;
  assert.ok(m.ok && m.cuts.some((c) => /^BREAK SHARP EDGES/.test(c.title)), m.errors.join());
  const cut = (program, off = {}) => cutAll(mods, { ...part, ...off }, { programs: [{ ...m, program, side: 'Top', face: '+Z' }], block: b }, tools, { cell: 0.007 }).gouge;
  assert.equal(cut(m.program), 0);
  assert.ok(cut(m.program, { broken: 0 }) > 100);
  const lines = m.program.split('\n'), at = lines.findIndex((l) => /^T22\b/.test(l)), low = (l, by) => l.replace(/Z(-\d*\.?\d+)/, (_all, z) => `Z${(z - by).toFixed(4)}`);
  assert.ok(at > 0 && cut(lines.map((l, i) => (i > at ? low(l, 0.02) : l)).join('\n')) > 100, 'a chamfer twice as wide');
  assert.ok(cut(lines.map((l, i) => (i < at ? l.replace(/\bY(-?\d*\.?\d+)/, (_all, y) => `Y${(+y + 0.02).toFixed(4)}`) : l)).join('\n')) > 100, 'walls 0.02 off');
});

test('letters are meant to be cut into the part: as deep and as wide as they were asked for, and no deeper', () => {
  const part = { ...read('part_engrave'), broken: 0 }, engraved = part.engravings, tools = [...MILLS, tool(22, 0.5, '[CHAMFER 90] spot drill')], m = make.makeProgram(part, { tools, partial: true }), b = geom.placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds, deep = Math.max(...engraved.map((e) => e.depth));
  assert.ok(m.cuts.some((c) => c.tool === 22), JSON.stringify(m.cuts.map((c) => c.title)));
  const cut = (by, engravings = engraved) => cutAll(mods, { ...part, engravings }, { programs: [{ ...m, side: 'Top', face: '+Z', program: m.program.split('\n').map((l, i, all) => (by && i > all.findIndex((q) => /^T22\b/.test(q)) ? l.replace(/Z(-\d*\.?\d+)/, (_q, z) => `Z${(z - by).toFixed(4)}`) : l)).join('\n') }], block: b }, tools, { cell: Math.min(0.0125, deep / 2.5) }).gouge;
  assert.equal(cut(0), 0);
  assert.ok(cut(0.05) > 100, 'too deep');
  assert.ok(cut(0, []) > 100, 'nobody asked for letters');
});

test('a slot into a bore that a later side makes: a program for each side cuts it too, a little into where the bore will be', () => {
  const { part, options } = read('part_walls').into_bore, o = { ...options, tools: WALLS, partial: true, few: false }, a = make.makeAll(part, o), w = makeWhole(part, o);
  assert.deepEqual([a.ok, a.programs.map((p) => p.side), a.check.done, a.check.words], [true, ['Top', 'Front', 'Right'], true, 'All of it is made']);
  assert.ok(a.programs[0].cuts[0].z < -0.6 && a.programs[0].cuts[0].z > -0.9, a.programs[0].cuts[0].z);
  const r = cutAll(mods, part, a, WALLS, { cell: 0.02 }), whole = ofWhole(part, w), q = cutAll(mods, whole.part, whole.all, WALLS, { cell: 0.02 });
  for (const c of [r, q]) assert.deepEqual([c.gouge, c.left, c.rapid < 0.03], [0, 0, true], JSON.stringify(c));
  assert.equal(w.check.words, 'All of it is made');
  // a program for the top alone has nobody to leave the bore to: it says what stays
  const one = make.makeProgram(part, o);
  assert.ok(!one.ok && one.warnings.some((t) => /stays uncut/.test(t)), JSON.stringify([one.errors, one.warnings]));
});

test('no cutter goes into the slot: neither way says that all of it is made', () => {
  const { part, options } = read('part_walls').into_bore, tools = WALLS.filter((t) => t.tool > 3), o = { ...options, tools, partial: true, few: false }, a = make.makeAll(part, o), w = makeWhole(part, o);
  assert.ok(cutAll(mods, part, a, tools, { cell: 0.02 }).left > 0);
  for (const c of [a.check, w.check]) { assert.equal(c.done, false); assert.ok(c.left.length && !/All of it/.test(c.words), c.words); }
  assert.ok(a.programs.some((p) => p.warnings.some((t) => /^Not made: |^Not all of it is made: |stays uncut/.test(t))));
});

test('a sharp corner keeps the radius of a big cutter: it is said with the cutter, and nothing else is excused by it', () => {
  const { part, options } = read('part_sharp').wide_plate, big = tool(17, 1.125, '1 1/8 end mill'), tools = [big, tool(20, 0.089, '[DRILL 118] #43'), tool(44, 0.112, '#4-40 tap')], o = { ...options, tools, partial: true, few: false }, a = make.makeAll(part, o), w = makeWhole(part, o);
  assert.ok(a.ok, a.programs.flatMap((p) => p.errors).join());
  for (const c of [a.check, w.check]) { assert.equal(c.done, false); assert.match(c.words, /T17 leaves its radius, 0\.56\d*, in the sharp inside corner/); }
  const cut = (all, table = tools) => cutAll(mods, part, all, table, { cell: 0.02 }), r = cut(a), change = (f) => ({ ...a, programs: a.programs.map(f) });
  assert.ok(r.round > 100 && !r.left && !r.gouge, JSON.stringify(r));
  // (it does not say so; it says so of a smaller one; and the pocket is not cut at all)
  assert.ok(cut(change((p) => ({ ...p, warnings: [] }))).left > 100);
  assert.ok(cut(change((p) => ({ ...p, warnings: p.warnings.map((t) => t.replace('T17', 'T20')) }))).left > 100);
  assert.ok(cut(change((p, i) => (i ? p : { ...p, program: '' }))).left > 10000);
  // a small one in the corners is no fault, and is said as well
  const small = make.makeAll(part, { ...o, tools: [...MILLS, ...tools.slice(1)] }).check;
  assert.deepEqual([small.done, small.words], [true, `All of it is made${BUT}`]);
  // the same pocket with corners that are drawn with a radius of 0.5, too little for this cutter: hardly anything stays, and it is not as drawn
  const drawn = read('part_sides').wide_plate, c = make.makeAll(drawn.part, { ...drawn.options, tools, partial: true, few: false }).check;
  assert.equal(c.done, false);
  assert.match(c.words, /its corners of radius 0\.500 need an end mill of 1\.000 or less/);
});

test('metal in the corners of an outline: said when it is really there, and not when another side has taken it', () => {
  const { part } = read('part_sharp').wide_plate, [first] = part.setups, made = { ok: true, errors: [], cuts: [], list: { cuts: [] }, warnings: ['FINISH THE OUTLINE 3.875 × 1.000: 0.468 stays uncut at X0.935 Y0.218, 0.048 × 0.029 wide'] };
  const words = (round) => checked({ places: [], cell: 0.01, round }, { first, never: '', holdings: [{ face: '+Z', side: 'Top', made }] }, part, first, false).words;
  assert.deepEqual([words(400), words(0)], [`All of it is made${BUT}`, 'All of it is made']);
});
