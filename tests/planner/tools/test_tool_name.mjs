// What a tool is called on the page (planner/tools/tool_name.js): node --test test_tool_name.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { toolName } from '../../../planner/tools/tool_name.js';

test('its name is in its comment; a size without a unit gets the one of the tool table', () => {
  const name = (comment, diameter, units = 'inch') => toolName({ comment, diameter }, units);
  assert.equal(name('[CHAMFER 90] 1/2 90-deg spot drill, sim tool', 0.5), '1/2 90-deg spot drill');
  assert.equal(name('0.6 end mill, carbide', 0.6), '0.6 in end mill');
  assert.equal(name('0.5 end mill', 0.5, 'mm'), '0.5 mm end mill');
  for (const s of ['1/4 end mill', '1 in end mill', '2.5 mm end mill', '0.6 in end mill', '#7 drill']) assert.equal(name(s, 0.25), s);
  assert.equal(name('2.5 end mill', 0.0984), '2.5 end mill');
});
test('a tool whose comment begins with no name is called by its diameter, and by what stands behind the colon', () => {
  assert.equal(toolName({ comment: 'sim tool, length 0: 60-deg single-point thread mill (1/4-18 NPT, NPT14BLK)', diameter: 0.3125 }, 'inch'), '0.3125 in 60-deg single-point thread mill');
  assert.equal(toolName({ comment: 'sim tool, length 0', diameter: 0.25 }, 'inch'), '0.25 in');
  assert.equal(toolName({ comment: '', diameter: 6 }, 'mm'), '6 mm');
  assert.equal(toolName(null), '');
});
