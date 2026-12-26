// What the planner counts for whoever waits (planner/part_tally.js), and what a worker tells of it: node --test test_part_tally.mjs
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tally, begin } from '../../planner/part_tally.js';
import { makeProgram } from '../../planner/part_make.js';
import { makeNeeded } from '../../planner/sides/part_whole.js';

const PART = () => JSON.parse(fs.readFileSync(fileNamed('part_pockets.json'), 'utf8'));
const TOOLS = [[1, 0.5, '1/2 end mill'], [2, 0.25, '1/4 end mill'], [3, 0.125, '1/8 end mill'], [4, 0.25, '1/4 drill'], [5, 0.5, '1/2 spot drill, chamfer 90 deg'], [6, 2, '2 in face mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const O = { tools: TOOLS, partial: true };

test('the numbers are what was done: one plan has the cuts of its program, and no fewer moves than these', () => {
  let looks = 0;
  begin(() => { looks += 1; });
  const made = makeProgram(PART(), { ...O, few: false, paths: true });
  assert.ok(made.ok, made.errors.join());
  assert.ok(tally.plans >= 1 && tally.cuts % made.cuts.length === 0 && tally.cuts / made.cuts.length <= tally.plans, JSON.stringify([tally, made.cuts.length]));
  const moves = made.paths.flatMap((c) => c.at).reduce((n, p) => n + (p.path ? p.path.length : 0), 0);
  assert.ok(moves > 100 && tally.moves >= moves, `${tally.moves} counted, ${moves} in it`);
  assert.ok(looks > 0);
});

test('nothing in a program hangs on them, and how far it is ends at the end', () => {
  const said = [], plain = makeNeeded(PART(), O), first = tally.moves;
  begin(() => { for (let i = 0; i < 100; i++) Math.sqrt(i); });
  assert.deepEqual([tally.moves, tally.cuts, tally.plans, tally.sides], [0, 0, 0, 0]);
  const told = makeNeeded(PART(), O, (share, words) => said.push([share, words]));
  assert.equal(told.program, plain.program);
  assert.ok(first > 0 && tally.moves > 0);
  assert.ok(said.every(([share]) => share >= 0 && share <= 1), JSON.stringify(said.filter(([share]) => !(share >= 0 && share <= 1))));
  assert.ok(said.at(-1)[0] > 0.7, String(said.at(-1)));
  assert.ok(said.some(([, words]) => /^Planning its pockets, 1 of \d+$/.test(words)));
});
