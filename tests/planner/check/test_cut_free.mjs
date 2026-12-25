// What the checks believe is still there once a part is cut free of its block (for-developers/cut_free.mjs): the frame goes where only tabs hold it, and stays where more does (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cutFree, sawnOut } from '../../../for-developers/cut_free.mjs';
import { checkLoad, modules, wordsOf } from '../../../for-developers/check_load.mjs';
import { cutAll } from '../../../for-developers/check_sides.mjs';
import { ribsWhole } from '../../../for-developers/check_ribs.mjs';

const m = await modules(new URL('../../..', import.meta.url).href);
const tool = (n, diameter, comment) => ({ tool: n, diameter, comment, profile: m.parseToolCommentProfile(comment, diameter) }), TOOLS = [tool(1, 0.25, '1/4 end mill, 3 flute'), tool(2, 1, '1 in end mill, 3 flute')];
/** a box from corner to corner as the planner's modules know a part: its skin and its faces' bounds */
const box = (a, b) => {
  const c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [0, 1, 2].map((e) => (i >> e & 1 ? b[e] : a[e]))), sides = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return Float64Array.from(sides.flatMap(([p, q, r, s]) => [p, q, r, p, r, s]).flatMap((i) => c[i]));
};
// a plate of 1 x 1 x 0.25 in a block of 3 x 3, a slot of 0.25 all round it; tabs: how high the bridges in that slot are
const N = [60, 60, 10], D = [0.05, 0.05, 0.025], lo = [-1, -1, -0.25], TRI = box([0, 0, -0.25], [1, 1, 0]);
const block = (tab, wide = 0.2) => {
  const out = new Uint8Array(N[0] * N[1] * N[2]).fill(1);
  for (let l = 0; l < N[2]; l++) for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++) { const [x, y, z] = [i, j, l].map((v, a) => lo[a] + (v + 0.5) * D[a]), off = Math.max(-x, x - 1, -y, y - 1); if (off > 0 && off < 0.25 && !(Math.abs(y - 0.5) < wide / 2 && z < -0.25 + tab)) out[(l * N[1] + j) * N[0] + i] = 0; }
  return out;
};
const count = (a) => a.reduce((n, v) => n + (v ? 1 : 0), 0), PART = 20 * 20 * 10;

test('a frame that nothing or only tabs hold goes, and one that more holds stays', () => {
  const look = (tab, tabs, wide) => { const metal = block(tab, wide), r = cutFree(metal, { lo, D, N, tri: TRI, ax: 2, tabs }); return [count(metal), r.held]; };
  assert.deepEqual(look(0, false), [PART, false], 'cut right round');
  assert.deepEqual(look(0.05, true), [PART, false], 'tabs, sawn through');
  assert.ok(look(0.05, false)[1], 'tabs that nobody said a word of hold it');
  const [all, held] = look(0.15, true);
  assert.ok(held && all > 3 * PART, 'a bridge of 0.15 is no tab');
});

test('a layer that was left all round is no tab: it stays, and is found', () => {
  const metal = block(0.05, 9), r = cutFree(metal, { lo, D, N, tri: TRI, ax: 2, tabs: true });
  assert.ok(r.held && count(metal) > 3 * PART, JSON.stringify(r));
  assert.ok(!cutFree(block(0.025, 9), { lo, D, N, tri: TRI, ax: 2, tabs: 'skin' }).held, 'but a skin that was meant to be left is sawn through');
});

test('only a stop that says so takes the part out of its block', () => {
  assert.ok(sawnOut('Saw it out of its block and file off what is left of the tabs. Turn the part over.'));
  assert.ok(!sawnOut('Turn the part over front to back. Clamp it.') && !sawnOut(undefined));
});

const FLAT = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_flat_plate.json', import.meta.url), 'utf8'));
test('the three checks: a wide cutter comes down beside a part that was sawn out of its frame, and through the frame when it was not', () => {
  // a plate of 3 x 2 x 0.15, X0 Y0 in its middle. The way round it with a 1/4 cutter, two bridges of 0.05 in the last lap; then, turned over, a cutter of 1 in down where the frame was
  const part = { ...m.freshPart(FLAT), broken: 0 }, setups = [part.setups[0], { name: 'back', face: '-Z', origin: 'center' }], both = { ...part, setups }, [X, Y] = [1.635, 1.135];
  const lap = (z, tab = false) => [0, 1].map((n) => { const s = n ? 1 : -1; return `G1 X${s * X} Y${s * Y}\nG1 Z${z}\n${tab ? `G1 X${-s * -0.3}\nG1 Z-0.1\nG1 X${-s * 0.3}\nG1 Z${z}\n` : ''}G1 X${-s * X}\nG1 Y${-s * Y}\n`; }).join('');
  const one = `T1 M6\nS3000 M3\nG0 Z0.1\n(OUTSIDE: 1)\nG0 X${-X} Y${-Y}\nF15\n${lap(-0.05)}${lap(-0.1)}${lap(-0.17, true)}G0 Z0.1\n(ONLY 2 TABS HOLD THE PART THEN)\n`, two = 'T2 M6\nS2000 M3\nG0 Z0.1\n(STEP: 1)\nG0 X-2.05 Y0\nG0 Z-0.05\nG1 Z-0.06 F10\nG1 Y0.3 F20\nG0 Z0.1\n';
  const all = (sawn) => ({ block: { min: [-2.7, -2.2, -0.15], max: [2.7, 2.2, 0] }, programs: [{ ok: true, side: 'Top', face: '+Z', program: one }, { ok: true, side: 'Bottom', face: '-Z', program: two, sawn }] });
  const load = (sawn) => checkLoad(m, both, all(sawn), TOOLS, { material: 'aluminum', spindle: { hp: 5, full: 3750, low: 420 } }).finds.filter((f) => f.holding === 2 && f.kind !== 'nothing');
  assert.ok(load(false).some((f) => f.kind === 'rapid'), 'the frame is there');
  assert.deepEqual(load(true).map(wordsOf), [], 'the frame is gone');
  const sides = (sawn) => cutAll(m, both, all(sawn), TOOLS, { cell: 0.0125 }).rapid;
  assert.ok(sides(false) > 0.04 && sides(true) < 0.019, `${sides(false)} ${sides(true)}`);
  // and in the fine map for ribs, from makeWhole()'s kind of answer
  const ribs = (say) => { const lines = [...one.split('\n'), ...two.split('\n')], n = one.split('\n').length, holdings = [[0, n, '+Z', ''], [n, lines.length, '-Z', say]].map(([stop, to, face, q], i) => ({ ok: true, n: i + 1, side: i ? 'Bottom' : 'Top', face, setup: setups[i].name, origin: 'center', say: q, lines: [{ stop, to }] })); return ribsWhole(m, part, { program: lines.join('\n'), block: all().block, holdings }, TOOLS)[1].worst; };
  assert.ok(ribs('Turn the part over.') > 0.04 && ribs('Saw it out of its block. Turn the part over.') < 1e-3);
});
