// Tests for the colours of a program's tools. Run: node --test test_tool_colours.mjs
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLOURS, slotsOf, useTools, slotOf, toolsOf } from '../../simulator/tool_colours.js';
import { DEFAULT_PALETTE } from '../../simulator/metal/stock_sim.js';

test('no two tools of a program look the same, whatever their numbers are', () => {
  // (each of these had two tools of one colour)
  for (const tools of [[154, 22, 8], [113, 629, 701, 214, 22, 154], [218, 152, 380], [214, 118, 22, 27], Array.from({ length: COLOURS }, (_q, i) => 1 + 12 * i)]) assert.equal(new Set(slotsOf(tools).values()).size, tools.length, tools.join());
});
test('the colours are those of the program in the view, and a tool of no program still has one', () => {
  useTools(toolsOf([{ tool: 10 }, { tool: 10 }, { tool: 0 }, { tool: 22 }]));
  assert.notEqual(slotOf(10), slotOf(22));
  assert.equal(slotOf(35), 35 % COLOURS);
  useTools([]);
  assert.equal(slotOf(22), 10);
});
test('list, paths and cut take their colours from one place', () => {
  assert.equal(DEFAULT_PALETTE.length, COLOURS);
  const read = (f) => readFileSync(fileNamed(f), 'utf8');
  assert.match(read('page.js'), /PALETTE\[slotOf\(tool\)\]/);
  assert.match(read('stock_hd.js'), /slotOf\(s\.tool\) \+ 1/);
  assert.match(read('view_start.js'), /viewer\.setToolSlots\(slotOf\)/);
});
