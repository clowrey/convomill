// Whatever is left out of a clearing cut, no later rapid goes into what then stands (for-developers/check_ribs.mjs): first that it sees a rib thinner than its squares, then what the planner
// makes (node --test). All examples and real parts: node for-developers/check_ribs.mjs static FOLDER
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ribsIn } from '../../../for-developers/check_ribs.mjs';
import { modules } from '../../../for-developers/check_load.mjs';
import { makeProgram } from '../../../planner/part_make.js';

const m = await modules(new URL('../../..', import.meta.url).href), FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'));
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const MILL = TOOLS.find((t) => /^1\/2 end mill|^carbide 1\/2 end mill/i.test(t.comment) && Math.abs(t.diameter - 0.5) < 1e-6).tool, block = { min: [0, 0, -1], max: [3, 2, 0] };
const passes = (apart) => `T${MILL} M6\nS3000 M3\nG0 Z0.1\n(TWO: 1)\nG0 X-0.4 Y0.6\nG1 Z-0.5 F20\nG1 X3.4 F20\nG0 Z0.1\nG0 X-0.4 Y${0.6 + 0.5 + apart}\nG1 Z-0.5 F20\nG1 X3.4 F20\nG0 Z0.1\n(DOWN: 1)\nG0 X1.5 Y0.85\nG0 Z-0.48\nG1 Z-0.6 F5\nG0 Z0.1\n`;

test('a rib of three thousandths between two passes is seen where a cutter comes down on it at rapid, and none where there is none', () => {
  const r = ribsIn(passes(0.003), block, TOOLS);
  assert.ok(r.worst > 0.4 && r.at[4] === 'DOWN', JSON.stringify(r));
  assert.equal(ribsIn(passes(-0.01), block, TOOLS).worst, 0);
});

test('a clearing cut that leaves moves out leaves no rib for the next one', () => {
  const PARTS = FIXTURE('part_faults'), MORE = FIXTURE('load_parts'), size = (p) => p.bounds.max.map((v, i) => (v - p.bounds.min[i]) * (p.units === 'mm' ? 1 / 25.4 : 1)), O = { tools: TOOLS, material: 'steel', out: 'ngc', partial: true, maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, name: 'R' };
  const jobs = [[PARTS.slot, 1.5, 0.1, { clamps: { size: [0.8, 1.5, 0.5], at: null }, cutFree: false }], [PARTS.slot, 0.3, 0.05, {}], [PARTS.box, 0.05, 0, {}], ...Object.values(MORE).slice(0, 6).flatMap((q) => [[m.freshPart(q.part), 0.1, 0.05, { material: 'aluminum' }], [m.freshPart(q.part), 1, 0, { material: 'aluminum' }]])];
  let made = 0;
  for (const [part, by, up, more] of jobs) {
    const [x, y, z] = size(part), [a, b] = [0, 1].map((i) => (part.setups[0].origin === 'center' ? -[x, y][i] / 2 : 0)), k = { min: [a - by, b - by, -z], max: [a + x + by, b + y + by, up] }, w = makeProgram(part, { ...O, ...more, block: k });
    if (!w.ok) continue;
    made += 1;
    const r = ribsIn(w.program, k, TOOLS, 0.004);
    assert.ok(r.worst < 1e-3, `${w.cuts.map((c) => c.title).join(' | ')}: ${JSON.stringify(r)}`);
  }
  assert.ok(made > 8, `${made}`);
});
