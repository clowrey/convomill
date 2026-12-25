// Grooves round the wall of a bore for circlips (planner/grooves/part_bore_groove.js), on tests/test-data/parts/part_clip.json: a 6202 bearing's seat with a groove of 37.125 x 1.67 mm, 3 mm down.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boreGrooves, withoutGrooves } from '../../../planner/grooves/part_bore_groove.js';
import { findHoles } from '../../../planner/holes/part_holes.js';
import { makeProgram } from '../../../planner/part_make.js';
import { sidesNeeded } from '../../../planner/sides/part_sides.js';
import { workLeft } from '../../../planner/read-files/step_design.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { checkUndercuts, undercutFaults } from '../../../planner/check/undercut_check.js';
import { layDrawing } from '../../../planner/make-drawings/draw_layout.js';
import { solidOf } from '../../../planner/make-drawings/draw_views.js';
import { eachMove } from '../../../for-developers/check_sides.mjs';

const part = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_clip.json', import.meta.url), 'utf8')), K = 25.4, near = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const TOOLS = [[1, 0.5, '1/2 end mill, 4 flute'], [2, 0.25, '1/4 end mill, 4 flute'], [3, 0.5, '[SPOT] 1/2 spot drill'], [4, 2, '2 in face mill'], [6, 0.5, '[TSLOT H0.0625 N0.19] #204 key seat cutter'], [7, 1.5, '[TSLOT H0.0625 N0.3] too wide for the bore'], [8, 0.5, '[TSLOT H0.125 N0.19] too high']].map(([tool, diameter, comment]) => ({ tool, diameter, comment })), withWords = (list) => list.map((t) => ({ ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }));
const block = { min: [0, 0, -1.1], max: [60 / K, 60 / K, 0.05] }, make = (more = {}) => makeProgram(part, { tools: TOOLS, maxRpm: 6000, out: 'ngc', name: 'P', block, ...more });
/** the program's moves as the check has them, arcs in little pieces */
function segments(gcode) {
  const out = [];
  eachMove(gcode, (a, b, m) => {
    const n = m.arc ? Math.max(4, Math.ceil(Math.abs(m.arc.sweep) / 0.04)) : 1;
    let p = a;
    for (let i = 1; i <= n; i += 1) { const w = m.arc && m.arc.a + m.arc.sweep * i / n, q = i === n ? b : [m.arc.cx + m.arc.r * Math.cos(w), m.arc.cy + m.arc.r * Math.sin(w), a[2] + (b[2] - a[2]) * i / n]; out.push({ start: p, end: q, tool: m.tool, type: m.rapid ? 'rapid' : 'feed' }); p = q; }
  });
  return out;
}
const check = (segs, tools = TOOLS) => checkUndercuts({ res: part, setup: part.setups[0], segments: segs, tools: withWords(tools), block }), words = (r, out = []) => undercutFaults(r, (v) => `${v.toFixed(3)} in`, true, out).map((f) => f.text);

test('the planner sees the bore as one hole', () => {
  const bare = withoutGrooves(part), [h] = findHoles(bare, part.setups[0]).holes;
  assert.deepEqual(h.levels.map((l) => [l.type, +(2 * l.r * K).toFixed(3), +(-l.bottom * K).toFixed(2)]), [['cyl', 35, 15.67], ['cyl', 30.8, 22]]);
  assert.equal(withoutGrooves(bare), bare);
  assert.equal(withoutGrooves(part), bare);
  assert.equal(part.faces.filter((f) => Math.abs(f.radius - 37.125 / 2) < 1e-6).length, 1);          // (the part itself keeps it)
  // the page's worker has the points as arrays of numbers of one kind
  const typed = withoutGrooves({ ...part, verts: Float64Array.from(part.verts), tris: Uint32Array.from(part.tris) });
  assert.ok(typed.verts instanceof Float64Array && typed.tris instanceof Uint32Array);
  assert.deepEqual([[...typed.verts], [...typed.tris]], [bare.verts, bare.tris]);
  assert.ok(makeProgram({ ...part, verts: Float32Array.from(part.verts), tris: Uint32Array.from(part.tris) }, { tools: TOOLS, maxRpm: 6000, out: 'ngc', name: 'P', block }).ok);
  const other = { ...part, grooves: [] };
  assert.equal(withoutGrooves(other), other);
  const [g] = boreGrooves(part, part.setups[0]);
  near(g.R, 37.125 / 2 / K); near(g.top, -3 / K); near(g.floor, -4.67 / K);
  assert.deepEqual(boreGrooves(part, { ...part.setups[0], face: '-Z' }), []);
  // no other side is needed for it
  assert.deepEqual(sidesNeeded(part, ['+Z']).never, sidesNeeded({ ...bare, grooves: [] }, ['+Z']).never);
  assert.equal(workLeft(part, '+Z'), '');
});

test('cut last, with the head that fits, out from the middle and back to it, to its size', () => {
  const m = make();
  assert.deepEqual([m.ok, m.errors, m.warnings], [true, [], []]);
  const last = m.cuts.at(-1);
  assert.deepEqual([last.title, last.tool], ['GROOVE \u230037.13 \u00d7 1.67 IN A BORE', 6]);
  const mine = segments(m.program).filter((s) => s.tool === 6), c = [30 / K, 30 / K], off = (p) => Math.hypot(p[0] - c[0], p[1] - c[1]), down = mine.filter((s) => Math.min(s.start[2], s.end[2]) < -0.01);
  near(Math.max(...down.map((s) => off(s.end))) + 0.25, 37.125 / 2 / K, 2e-4);
  near(Math.min(...down.map((s) => s.end[2])), -4.67 / K, 1e-4);
  near(Math.max(...down.filter((s) => off(s.end) > 0.3).map((s) => s.end[2])) + 0.0625, -3 / K, 1e-4);
  // up and down only in the middle, and nothing in a hurry out there
  for (const s of down) { if (Math.abs(s.start[2] - s.end[2]) > 1e-6) assert.ok(off(s.start) < 1e-3 && off(s.end) < 1e-3); if (s.type === 'rapid') assert.ok(off(s.end) < 1e-3); }
  assert.deepEqual(words(check(segments(m.program))), []);
  const dp = make({ out: 'dp' });
  assert.deepEqual([dp.ok, dp.cuts.at(-1).title], [true, last.title]);
});

test('without a cutter for it that is said, and the rest is made', () => {
  const tools = TOOLS.filter((t) => t.tool !== 6), m = make({ tools, partial: true });
  assert.ok(m.ok);
  assert.match(m.warnings.join(), /Not made: GROOVE .*It needs a key seat cutter with a head 1\.67 high or less/);
  assert.deepEqual(make({ tools }).ok, false);
  assert.deepEqual(words(check(segments(m.program), tools)), ['the groove in the bore at X48.6 Y30 is not made']);
});

test('the check finds a groove that is too small, too deep or in the wrong place', () => {
  const right = segments(make().program), c = [30 / K, 30 / K], bent = (by, dz = 0) => right.map((s) => (s.tool !== 6 ? s : { ...s, ...Object.fromEntries(['start', 'end'].map((k) => { const p = s[k], d = Math.hypot(p[0] - c[0], p[1] - c[1]); return [k, [c[0] + (p[0] - c[0]) * (d > 0.3 ? 1 + by / d : 1), c[1] + (p[1] - c[1]) * (d > 0.3 ? 1 + by / d : 1), p[2] + (p[2] < -0.05 ? dz : 0)]]; })) }));
  assert.match(words(check(bent(0.012))).join(), /^cuts 0\.01\d in too deep/);
  assert.match(words(check(bent(-0.02))).join(), /^leaves 0\.020 in in the groove in the bore/);
  assert.match(words(check(bent(0, -0.02))).join(), /too deep/);
});

test('the drawing says it with the bore', () => {
  const notes = layDrawing(solidOf(part), { title: { part: 'CLIP' } }).sizes.items.filter((q) => q.kind === 'note').map((q) => q.lines.join(' | '));
  assert.deepEqual(notes, ['\u230030.8 THRU | \u2334\u230035 H7 (35.025/35.000) \u21a715.67 | GROOVE \u230037.125 \u00d7 1.67 WIDE, 3 DOWN']);
});
