// What holds the piece, while it goes away (simulator/vise-and-clamps/vise_view.js): soft jaws are made once and moved, and screws and washers go out of the picture little by little.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { visesOf } from '../../../simulator/vise-and-clamps/vise_view.js';
import { barsMesh } from '../../../planner/holding/soft_jaws.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { stationsOf } from '../../../planner/read-program/whole_view.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { fileNamed } from '../../helpers/where.mjs';

const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [28, 0.25, '[DRILL 118] 1/4']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const box = { min: [-1, -1, -1], max: [1, 1, 0] };

test('soft jaws open: the same two bars in every picture, each where it is then', () => {
  const five = JSON.parse(fs.readFileSync(fileNamed('part_five.json'), 'utf8')), w = makeWhole(five, { tools: TOOLS, material: 'aluminum', few: false, partial: true, block: { min: [-1.3, -1.35, -0.9], max: [1.3, 1.35, 0.05] } });
  const vises = visesOf(stationsOf({ gcode: w.program, result: { segments: [] } }, JSON.parse(JSON.stringify(keptWhole(w).whole)))), { shape } = w.holdings[1];
  const bars = (open) => vises(2, open).filter((b) => b.tone === 'bars'), shut = bars(0);
  assert.equal(shut.length, 2);
  for (const open of [0.1, 0.5, 1]) {
    const now = bars(open);
    now.forEach((b, i) => assert.equal(b.mesh, shut[i].mesh, 'made anew'));
    const off = now.map((b) => Math.hypot(...b.by)).sort((p, q) => p - q);
    assert.ok(off[0] === 0 && Math.abs(off[1] - 0.35 * open) < 1e-9, `${off}`);
  }
  // together they are what was one mesh
  assert.equal(shut[0].mesh.length + shut[1].mesh.length, barsMesh(shape).length);
  assert.ok(Buffer.from(Float32Array.from([...shut[0].mesh, ...shut[1].mesh]).buffer).equals(Buffer.from(barsMesh(shape).buffer)));
});
test('bolted down: screws and washers go up and out of the picture, and not in one step', () => {
  const bolt = { pad: { z: 0, high: 0.5, rect: [-1, -1, 1, 1], discs: [] }, plate: { min: [-2, -2, -1], max: [2, 2, -0.5] }, finds: [], bolts: [{ x: 0.5, y: 0.5, d: 0.25, t: 0.06, od: 0.6, head: 0.4, high: 0.25, z: 0.5 }] };
  const vises = visesOf([{ h: { n: 1, how: { kind: 'bolts', jaws: 'Y', bolt }, box }, off: [0, 0, 0], box }]), all = vises(0), off = (open) => vises(0, open).filter((b) => b.off);
  assert.equal(off(0).length, 3);
  assert.ok(all.every((b) => !b.gone));
  let was = 0;
  for (const open of [0.2, 0.5, 0.9]) { const now = off(open); assert.equal(now.length, 3); for (const b of now) assert.ok(b.gone > was && b.gone < 1 && b.by[2] > 0, JSON.stringify(b.by)); was = now[0].gone; }
  assert.deepEqual([off(1).length, vises(0, 1).length], [0, all.length - 3]);
});
