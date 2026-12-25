// What a part needs from sides that nothing of its shape says, or that come later: letters on a side, a hole that ends in a split cut from another one,
// a bore that comes out in a chamfer underneath. tests/test-data/parts/part_later.json: lettered and split_ears of for-developers/side_parts.py,
// stem, which is examples/parts/bicycle_stem.py, and pull, examples/parts/drawer_pull.py with holes = 128.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as make from '../../../planner/part_make.js';
import * as geom from '../../../planner/part_geom.js';
import * as holes from '../../../planner/holes/part_holes.js';
import * as cam from '../../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { cutAll, ofWhole } from '../../../for-developers/check_sides.mjs';

const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_later.json', import.meta.url), 'utf8')), mods = { ...make, ...geom, ...holes, ...cam };
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [11, 0.6875, '11/16 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [25, 0.266, '[DRILL 118] H'],
  [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [40, 0.25, '[CHAMFER 90] chamfer mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const made = new Map(), whole = (name) => { if (!made.has(name)) made.set(name, makeWhole(PARTS[name].part, { ...PARTS[name].options, tools: TOOLS, few: false })); return made.get(name); };
const right = (name, w) => {
  assert.deepEqual([w.ok, w.errors, w.check.words], [true, [], 'All of it is made'], name);
  const { part, all } = ofWhole(PARTS[name].part, w), r = cutAll(mods, part, all, TOOLS, { cell: 0.03 });
  assert.deepEqual([r.gouge, r.left, r.rapid < 0.045], [0, 0, true], `${name}: ${JSON.stringify(r)}`);
};

test('letters on a side get a holding for that side, though nothing else is to be cut there', () => {
  const w = whole('lettered');
  right('lettered', w);
  const on = (side) => w.cuts.filter((c) => w.holdings.find((h) => h.n === c.holding).side === side).map((c) => c.title).join();
  assert.match(on('Front'), /ENGRAVE "A"/);
  assert.match(on('Right'), /ENGRAVE "B"/);
  // a program for one side still says that nobody cuts them
  assert.match(make.makeProgram(PARTS.lettered.part, { ...PARTS.lettered.options, tools: TOOLS }).errors.join(), /No setup\(\) has -Y up, where "A" is engraved/);
  // and a program for each side has them as well
  const all = make.makeAll(PARTS.lettered.part, { ...PARTS.lettered.options, tools: TOOLS });
  assert.deepEqual([all.ok, all.programs.map((p) => p.side).sort()], [true, ['Bottom', 'Front', 'Right', 'Top']]);
});

test('a seat over a narrower bore is two round holes, whatever their sizes are to each other', () => {
  const { holes: found, odd } = holes.findHoles(PARTS.lettered.part, PARTS.lettered.part.setups[0]);
  assert.deepEqual([odd.length, found.length, found[0].levels.map((l) => +(2 * l.r).toFixed(4))], [0, 1, [1.25, 0.6875]]);
});

test('a bore that comes out in a chamfer goes out of that too: no skin is left for the other side', () => {
  const w = whole('lettered'), first = w.cuts.filter((c) => c.holding === 1 && /^(BORE|DRILL) 0\.6875/.test(c.title)).pop();
  assert.ok(first.z <= -1.0 - 0.01, `${first.title} to ${first.z}`);
  assert.deepEqual(w.cuts.filter((c) => c.holding === 2).map((c) => c.title.split(' ')[0]), ['FACE', 'CHAMFER']);
});

test('what is under a hole that ends in a split is cut with the split', () => {
  const w = whole('split_ears');
  right('split_ears', w);
  assert.ok(w.holdings.some((h) => h.side === 'Left'));
});

test('a split hardly wider than an end mill is cut from its own side with the next thinner one, and what lies under it is no warning', () => {
  // (nothing goes round in 4 mm with 9/64 and what that leaves for its last cut: the split was then cut from the front, 54 mm deep with that thin one)
  const tools = [...fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').matchAll(/^T(\d+) .*?D([\d.]+).*?;(.*)$/gm)].map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: parseToolCommentProfile(q[3], +q[2]) }));
  const w = makeWhole(PARTS.stem.part, { ...PARTS.stem.options, tools, partial: true, material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 } }), left = w.holdings.find((h) => h.side === 'Left'), split = w.cuts.filter((c) => /^OPEN POCKET 4\.00/.test(c.title));
  assert.deepEqual([w.ok, w.errors, w.check.words, split.length, !!left && split[0].holding === left.n], [true, [], 'All of it is made', 1, true], JSON.stringify(w.cuts.map((c) => [c.holding, c.title, c.tool])));
  assert.deepEqual(w.cuts.filter((c) => c.z < -1 && !/^DRILL/.test(c.title) && tools.find((t) => t.tool === c.tool).diameter < 0.25).map((c) => [c.holding, c.title, c.tool]), [], 'no thin end mill goes far down');
  assert.deepEqual(w.warnings.filter((q) => /stays uncut/.test(q)), []);
  const { part, all } = ofWhole(PARTS.stem.part, w), r = cutAll(mods, part, all, tools, { cell: 0.03 });
  assert.deepEqual([r.gouge, r.left, r.rapid < 0.045], [0, 0, true], JSON.stringify(r));
});

test('where two faces of a long rounded edge do not quite meet there is no window', () => {
  const r = make.makeProgram(PARTS.pull.part, { ...PARTS.pull.options, tools: TOOLS, partial: true });
  assert.deepEqual([r.ok, [...r.errors, ...r.warnings].filter((w) => /WINDOW/.test(w))], [true, []]);
});
