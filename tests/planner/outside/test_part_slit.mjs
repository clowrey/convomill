// A slit in the outline, as a clamping collar has: a thick cutter makes the outside, the thin one that the slit needs works only there (node --test).
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { modules, checkLoad, wordsOf } from '../../../for-developers/check_load.mjs';
import { cutAll } from '../../../for-developers/check_sides.mjs';
import { ribsIn } from '../../../for-developers/check_ribs.mjs';
import { makeProgram } from '../../../planner/part_make.js';

const m = await modules(new URL('../../..', import.meta.url).href);
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const PART = JSON.parse(fs.readFileSync(fileNamed('part_slit.json'), 'utf8')), at = (s, t, under = 0) => ({ min: [-0.75 - s, -0.75 - s, -0.5 - under], max: [0.75 + s, 0.75 + s, t] });
const SHOP = { tools: TOOLS, material: 'steel', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 }, out: 'ngc', partial: true };
const made = (block, more = {}) => { const w = makeProgram(PART, { ...SHOP, block, ...more }); assert.deepEqual(w.errors, []); return w; };
const looked = (w, block) => ({ shape: cutAll(m, PART, { block, programs: [{ ...w, side: 'Top', face: '+Z' }] }, TOOLS, { cell: 0.01 }), load: checkLoad(m, PART, { block, programs: [{ ...w, side: 'Top', face: '+Z' }] }, TOOLS, SHOP) });
const round = (w) => w.cuts.filter((c) => /^FINISH THE OUTLINE/.test(c.title)), wide = (n) => TOOLS.find((t) => t.tool === n).diameter;

for (const [what, block] of [['a block of about its size', at(0.1, 0.05)], ['a big block', at(1, 0.05, 0.2)]]) test(`a collar out of ${what}: the thin cutter goes only into the slit`, () => {
  const w = made(block), [thick, thin] = round(w), { shape, load } = looked(w, block), minutes = (c) => load.cuts.filter((q) => q.title === c.title).reduce((n, q) => n + q.minutes, 0);
  assert.equal(round(w).length, 2, w.cuts.map((c) => c.title).join());
  assert.match(thin.title, /, ONLY NARROW PLACES$/);
  assert.ok(wide(thick.tool) >= 0.25 && wide(thin.tool) <= 0.13, `T${thick.tool} T${thin.tool}`);
  assert.ok(minutes(thin) < 5, `${minutes(thin)} min`);                  // (all the way round it took half an hour)
  // (with the time for its tool changes: the planner takes a minute more of cutting for two changes less)
  const changes = (w.program.match(/^T\d+ M6/gm) || []).length;
  assert.ok(load.cuts.reduce((n, q) => n + q.minutes, 0) + SHOP.machine.change * changes < 23.5, `${changes} tools`);
  assert.deepEqual(load.finds.map(wordsOf), []);
  assert.equal(shape.gouge, 0, `${shape.gougeAt}`);
  assert.ok(shape.rapid < 0.015, `${shape.rapidAt}`);
  const ribs = ribsIn(w.program, block, TOOLS, 0.004);
  assert.ok(ribs.worst < 1e-3, `${ribs.worst} at ${ribs.at}`);
});

test('both walls of the slit and the bore come out as they are drawn', () => {
  const block = at(0.1, 0.05), { shape } = looked(made(block), block);
  assert.equal(shape.left, 0, `${shape.leftAt}`);
});

test('the thick cutter left out by hand: the thin one makes all of it again, and the row stays', () => {
  const w = made(at(0.1, 0.05), { over: { 'edge wide': { skip: true } } }), [one] = round(w).filter((c) => !c.skip);
  assert.ok(w.list.cuts.some((c) => c.key === 'edge wide' && c.skip));
  assert.doesNotMatch(one.title, /NARROW/);
  assert.ok(wide(one.tool) <= 0.13);
});

test('a bay that gets narrow: the thick cutter goes in as far as it has cleared, and comes down fast only where it is clear', () => {
  // (near the end of its way the other wall still has what stays for the last cut: there it came down through that at rapid)
  const part = JSON.parse(fs.readFileSync(fileNamed('part_narrowing.json'), 'utf8')), block = { min: [-2.5, -2.5, -1], max: [2.5, 2.5, 0] }, w = makeProgram(part, { ...SHOP, material: 'aluminum', block });
  assert.deepEqual(w.errors, []);
  assert.equal(round(w).length, 2, w.cuts.map((c) => c.title).join());
  const ribs = ribsIn(w.program, block, TOOLS, 0.008), shape = cutAll(m, part, { block, programs: [{ ...w, side: 'Top', face: '+Z' }] }, TOOLS, { cell: 0.0125 });
  assert.ok(ribs.worst < 1e-3, `${ribs.worst} at ${ribs.at}`);
  assert.equal(shape.gouge, 0, `${shape.gougeAt}`);
  assert.equal(shape.left, 0, `${shape.leftAt}`);
});
