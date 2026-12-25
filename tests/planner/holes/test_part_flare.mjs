// A hole that opens into a wider one from the other side, whose drill left a point there (flare of planner/holes/part_holes.js): it is drilled as far as the wider one is wide.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findHoles, holesOfSetup } from '../../../planner/holes/part_holes.js';
import { planHoles, toolUse } from '../../../planner/part_cam.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const N = 48;
/** a round plate 2 in across and 2 high, a hole of radius r down its middle to `end`, there a cone down to `floor` and from it on a hole of radius R */
function plate(r, R, end, floor) {
  const faces = [], verts = [], tris = [];
  const ring = (rad, z) => Array.from({ length: N }, (_q, i) => [rad * Math.cos(2 * Math.PI * i / N), rad * Math.sin(2 * Math.PI * i / N), z]);
  const face = (type, a, b, more = {}) => { tris.push(...Array.from({ length: N }, (_q, i) => [i, (i + 1) % N, N + i, (i + 1) % N, N + (i + 1) % N, N + i]).flat()); verts.push(...a.flat(), ...b.flat()); faces.push({ type, v: 2 * N, t: 2 * N, ...more }); };
  const round = (radius, hole) => ({ radius, hole, axis: [0, 0, 0, 0, 0, 1] });
  face('PLANE', ring(r, 0), ring(1, 0));
  face('CYLINDER', ring(r, 0), ring(r, end), round(r, true));
  if (floor < end) face('CONE', ring(r, end), ring(R, floor)); else face('PLANE', ring(r, end), ring(R, end));
  face('CYLINDER', ring(R, floor), ring(R, -2), round(R, true));
  face('PLANE', ring(R, -2), ring(1, -2));
  face('CYLINDER', ring(1, 0), ring(1, -2), round(1, false));
  return { units: 'inch', faces, verts: Float64Array.from(verts), tris, bounds: { min: [-1, -1, -2], max: [1, 1, 0] }, threads: [], reams: [], setups: [{ name: 'top', face: '+Z', origin: 'model' }] };
}
const TOOLS = [[22, 0.5, '[CHAMFER 90] spot drill'], [29, 0.3125, '[DRILL 118] 5/16'], [3, 0.25, '1/4 end mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const point = 0.15625 / Math.tan(59 * Math.PI / 180), R = 0.21875, cone = (R - 0.15625) / Math.tan(59 * Math.PI / 180);
const deep = (p) => { const [s] = p.setups, plan = planHoles(holesOfSetup(p, p.setups, s), TOOLS, { material: 'aluminum', maxRpm: 4000, top: 0, bottom: -2, stock: { min: [-1, -1, -2], max: [1, 1, 0] }, spot: false }); return plan.cuts.find((c) => /^DRILL 0.3125/.test(c.title)).at[0].z; };

test('the drill goes on through the point of the wider one, down to where that is cut flat', () => {
  const p = plate(0.15625, R, -1.2, -1.2 - cone), [h] = findHoles(p, p.setups[0]).holes;
  assert.ok(Math.abs(h.flare - cone) < 1e-3, `${h.flare}`);
  const z = deep(p);
  assert.ok(z + point < -1.2 - cone - 0.005, `its full width ends at ${z + point}`);
  assert.ok(z + point > -1.2 - cone - 0.03);
});
test('nothing changes where the wider one is flat, or tapers like a countersink', () => {
  for (const floor of [-1.2, -1.4]) {
    const p = plate(0.15625, R, -1.2, floor), [h] = findHoles(p, p.setups[0]).holes;
    assert.equal(h.flare, undefined);
    assert.ok(Math.abs(deep(p) - (-1.2 - point - 0.03)) < 1e-3, `${deep(p)}`);
  }
});

test('a hole that begins in a room an earlier holding made: no spot in the air, and the drill goes slowly from just over the metal, not from the top', () => {
  const { part, options } = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_walls.json', import.meta.url), 'utf8')).bore_and_pocket;
  const w = makeWhole(part, { ...options, tools: [...TOOLS, ...[[7, 0.5, '1/2 end mill'], [5, 0.375, '3/8 end mill'], [1, 0.125, '1/8 end mill'], [16, 0.1875, '3/16 end mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }))], partial: true, few: false, out: 'ngc' });
  assert.ok(w.ok && w.check.done, w.check && w.check.words);
  const drill = w.cuts.find((c) => /^DRILL 0\.31/.test(c.title)), own = w.cuts.filter((c) => c.holding === drill.holding);
  assert.deepEqual(own.filter((c) => /^SPOT/.test(c.title)), []);
  // seen from the right the bore's far wall is 2.125 down, 2.105 under the drill's edge: at rapid to a little over that, no more air than that is drilled, and no rapid gets to the metal
  const moves = [...w.program.slice(w.program.indexOf('(DRILL 0.3125')).matchAll(/^G([01]) Z(-?[\d.]+)/gm)].map((m) => [+m[1], +m[2]]), first = moves.findIndex(([g]) => g === 1), from = moves[first - 1];
  assert.ok(from[0] === 0 && from[1] > -2.105 && from[1] < -1.9, `${from}`);
  assert.ok(moves[first][1] < -2.2, `${moves[first]}`);
});

test('what is left of a drill\'s point where a hole ends in another one is made by the drill, and by nothing else', () => {
  // a strip of a cone under the hole's end, as a hole that crosses it leaves it. half: the angle of its slope to the axis
  const strip = (half) => {
    const p = plate(0.15625, R, -1.2, -1.2), at = (r, z) => Array.from({ length: 9 }, (_q, i) => [r * Math.cos(i / 9), r * Math.sin(i / 9), z]), low = 0.1;
    p.verts = Float64Array.from([...p.verts, ...at(0.15625, -1.2).flat(), ...at(low, -1.2 - (0.15625 - low) / Math.tan(half * Math.PI / 180)).flat()]);
    p.tris.push(...Array.from({ length: 8 }, (_q, i) => [i, i + 1, 9 + i, i + 1, 10 + i, 9 + i]).flat());
    p.faces.push({ type: 'CONE', v: 18, t: 16 });
    return p;
  };
  const p = strip(59), [h] = findHoles(p, p.setups[0]).holes;
  assert.deepEqual([h.end, h.tip], ['point', [p.faces.length - 1]]);
  assert.ok(Math.abs(deep(p) - (-1.2 - point)) < 1e-3, `no deeper than its own point: ${deep(p)}`);
  const q = strip(45), [other] = findHoles(q, q.setups[0]).holes;
  assert.deepEqual([other.end, other.tip], ['open', undefined]);
});
