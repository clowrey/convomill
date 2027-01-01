// T-slots, dovetail slots and grooves in a wall (planner/grooves/part_undercut.js): which are found, how their cutter comes in, what is refused. What is cut is
// measured here from the G-code's text: at many heights the cutter's radius there, along all of its moves, against the part's cross section.
// The parts: tests/test-data/parts-in-python/part_undercut.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { undercutsOf, headOf } from '../../../planner/grooves/part_undercut.js';
import { sidesNeeded, neverWords } from '../../../planner/sides/part_sides.js';
import { sideChoice, workLeft } from '../../../planner/read-files/step_design.js';
import { makeProgram, makeAll } from '../../../planner/part_make.js';
import { toolUse } from '../../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { toolParams } from '../../../simulator/metal/stock_hd.js';

const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_undercut.json', import.meta.url), 'utf8'));
const tool = (n, diameter, comment) => { const t = { tool: n, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }; return { ...t, use: toolUse(t) }; };
const TOOLS = [tool(1, 0.125, '1/8 end mill'), tool(2, 0.1875, '3/16 end mill'), tool(3, 0.25, '1/4 end mill'), tool(5, 0.375, '3/8 end mill'), tool(7, 0.5, '1/2 end mill'), tool(71, 0.5625, '[TSLOT H0.234 N0.25] 1/4 T-slot cutter'), tool(72, 0.6875, '[TSLOT H0.266 N0.3125] 5/16 T-slot cutter'),
  tool(77, 0.5, '[TSLOT H0.125 N0.19] #404 key seat cutter'), tool(78, 2.5, '[TSLOT H0.0625 N1] slitting saw'), tool(81, 0.75, '[TSLOT H0.3] 3/4 60-deg dovetail cutter'), tool(82, 0.75, '3/4 45-deg dovetail cutter'), tool(90, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill')];
const make = (name, o = {}) => makeProgram(PARTS[name], { tools: TOOLS, material: 'aluminum', name, ...o });
const under = (m) => m.cuts.filter((c) => /T-SLOT|DOVETAIL|GROOVE/.test(c.title)), row = (m) => m.list.cuts.find((c) => c.kind === 'under');

/** the moves of a program with one of these cutters: [{g, a, b, tool}] in inches */
function movesOf(text) {
  const out = [];
  let [g, k, tool1, at, skip] = [0, 1, 0, [0, 0, 9], false];
  for (const raw of text.split('\n')) {
    const t = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(t)) skip = true; else if (/^o\d+ e/.test(t)) skip = false;
    if (skip || /^o/.test(t)) continue;
    const w = {};
    for (const [, a, v] of t.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) if (a === 'G' && +v < 4) g = +v; else if (a === 'G' && v === '21') k = 1 / 25.4; else w[a] = +v;
    if (w.T) tool1 = w.T;
    const to = ['X', 'Y', 'Z'].map((a, i) => (a in w ? w[a] * k : at[i]));
    if (TOOLS.find((q) => q.tool === tool1 && q.tool > 70)) out.push({ g, a: at, b: to, tool: tool1 });
    at = to;
  }
  return out;
}
/** {gouge: how deep the cutter goes into the part, left: how far what stays under a ledge is from it, fast: rapid moves or moves down where the block or the part is} */
function measured(part, m, block = null) {
  const k = part.units === 'mm' ? 1 / 25.4 : 1, lo = part.bounds.min, hi = part.bounds.max, tri = [], size = hi.map((v, i) => (v - lo[i]) * k), box = block || { min: [0, 0, -size[2]], max: [size[0], size[1], 0] };
  let [v0, t0] = [0, 0];
  for (const f of part.faces) { for (let t = t0 * 3; t < (t0 + f.t) * 3; t += 3) tri.push([0, 1, 2].map((i) => [0, 1, 2].map((a) => (part.verts[(v0 + part.tris[t + i]) * 3 + a] - (a < 2 ? lo[a] : hi[a])) * k))); v0 += f.v; t0 += f.t; }
  const cut = (z) => tri.map((t) => [0, 1, 2].filter((i) => (t[i][2] < z) !== (t[(i + 1) % 3][2] < z)).map((i) => { const [p, q] = [t[i], t[(i + 1) % 3]], u = (z - p[2]) / (q[2] - p[2]); return [p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])]; })).filter((s) => s.length === 2);
  const solid = (S, x, y) => S.filter(([p, q]) => p[1] > y !== q[1] > y && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0]).length % 2 === 1;
  const off = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); };
  const moves = movesOf(m.program), r = { gouge: 0, left: 0, fast: 0, moves: moves.length }, levels = [...new Set(tri.flat().map((p) => +p[2].toFixed(4)))].sort((a, b) => a - b), zs = levels.slice(1).flatMap((b, i) => [levels[i] + 1e-3, (levels[i] + b) / 2, b - 1e-3]), cuts = zs.map(cut);
  zs.forEach((z, i) => {
    const S = cuts[i], pts = S.flatMap(([p, q]) => { const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.03) + 1; return Array.from({ length: n + 1 }, (_v, j) => [p[0] + (q[0] - p[0]) * j / n, p[1] + (q[1] - p[1]) * j / n]); }), near = [];
    for (const { a, b, tool: n } of moves) {
      const low = Math.min(a[2], b[2]);
      if (low > z) continue;
      const h = headOf(TOOLS.find((q) => q.tool === n)), R = z - low < h.H + 1e-6 ? h.at(z - low) : h.rn;
      near.push([a, b, R]);
      for (const [x, y] of pts) r.gouge = Math.max(r.gouge, R - off(x, y, a, b));
      for (const t of [0, 0.31, 0.77, 1]) if (solid(S, a[0] + (b[0] - a[0]) * t + 1e-6, a[1] + (b[1] - a[1]) * t + 1e-6)) r.gouge = 9;
    }
    for (let x = 0.0151; x < size[0]; x += 0.131) for (let y = 0.0149; y < size[1]; y += 0.047) if (!solid(S, x, y) && cuts.some((q, j) => j > i && solid(q, x, y))) r.left = Math.max(r.left, Math.min(...near.map(([a, b, R]) => off(x, y, a, b) - R)));
  });
  // where it goes down, or fast: beside the block, or where nothing of the part is over it
  for (const { g, a, b, tool: n } of moves) {
    if (Math.min(a[2], b[2]) > box.max[2] || (g && b[2] >= a[2] - 1e-9)) continue;
    const R = TOOLS.find((q) => q.tool === n).diameter / 2, side = Math.hypot(Math.max(box.min[0] - b[0], 0, b[0] - box.max[0]), Math.max(box.min[1] - b[1], 0, b[1] - box.max[1]));
    if (side < R && (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-6 || zs.some((z, i) => z > b[2] && cuts[i].some(([p, q]) => off(b[0], b[1], p, q) < R)))) r.fast += 1;
  }
  return r;
}
const right = (name, m, block) => { const r = measured(PARTS[name], m, block); assert.ok(r.moves > 3 && r.gouge < 0.002 && r.left < 0.005 && r.fast === 0, `${name}: ${JSON.stringify(r)}`); };

test('a dovetail that is open at its ends is made from its mouth all the same: seen along it, no round cutter gets into its corners', () => {
  for (const name of ['d60', 'd45']) for (const along of ['+X', '+Y']) assert.ok(sidesNeeded(PARTS[name], [along]).sides.some((q) => q.face === '+Z'), `${name} ${along}`);
  assert.ok(!sidesNeeded(PARTS.d60, ['+Z']).sides.some((q) => q.face === '+Z'));
});

test('which slots are found, and their sizes', () => {
  const all = (name) => undercutsOf(PARTS[name], PARTS[name].setups[0]).map((q) => [q.type, +(q.hi - q.lo).toFixed(3), +(q.n1 - q.n0).toFixed(3), +(q.roof - q.floor).toFixed(3), Math.round(q.alpha)]);
  assert.deepEqual(all('t14'), [['tee', 0.57, 0.281, 0.24, 0], ['tee', 0.57, 0.281, 0.24, 0]]);
  assert.deepEqual(all('t10mm').map((q) => q.slice(1, 4)), [[0.709, 0.394, 0.315], [0.709, 0.394, 0.315]]);
  for (const name of ['tdiag', 'tnofit', 'tentry', 'tblind']) assert.equal(all(name).length, 1, name);
  assert.equal(all('tcross').length, 2);
  assert.deepEqual([all('d60')[0][0], all('d60')[0][1], all('d60')[0][4], all('d45')[0][4]], ['dovetail', 0.8, 60, 45]);
  assert.deepEqual([all('gpocket').map((q) => q[0]), all('gsaw').map((q) => q[0])], [['groove'], ['groove']]);
  // closed at both ends, and nowhere to go down in: no cutter gets there. And none is seen in the other sides
  assert.deepEqual([all('tclosed'), all('tfront')], [[], []]);
  assert.match(neverWords(sidesNeeded(PARTS.tclosed, ['+Z']).never), /an undercut can't be cut/);
});

test('what is cut is what is drawn: from outside, from an entry hole, across, at an angle, in steps, in inches and mm', () => {
  for (const name of ['t14', 't10mm', 'tdiag', 'tcross', 'tentry', 'tblind', 'd60', 'gpocket', 'gsaw']) {
    const m = make(name);
    assert.ok(m.ok, `${name}: ${m.errors}`);
    assert.equal(under(m).length, 1, name);
    right(name, m);
  }
  // the head's height isn't said for this one: it is taken to be low, and that is said
  const m = make('d45');
  assert.ok(m.ok && under(m)[0].tool === 82);
  right('d45', m);
  assert.match(row(m).notes.join(), /T82 is taken to have edges 0\.2625 high/);
  assert.match(m.program, /T82: ARE ITS EDGES 0\.200 HIGH OR MORE\?/);
  assert.match(make('t14').program, /T71: ITS NECK MUST BE 0\.306 LONG OR MORE/);
  // in full metal it goes slower, and the conversational program goes the same way
  const g = make('t14').program, d = make('t14', { out: 'dp' });
  // (to X4.4, all of it slowly until its middle is well out of the block, which ends at X4. The short rest is air, and goes faster where the program may still get a line longer: part_quicken.js)
  const slowTo = /G0 Z-0\.534\nG1 X(4\.\d+) Y2\.2 F4\.5\n(?:G1 X4\.4 Y2\.2 F\d+\n)?G1 X4\.4 Y2\.2038 F7\.5\n/.exec(g);
  assert.ok(slowTo && +slowTo[1] > 4.2, g);
  const slowDp = /\(1\)X(4\.\d+)Y2\.2F4\.5\$\s*(?:N\d+)?\s*(?:\(1\)X4\.4Y2\.2F\d+\.?\$\s*(?:N\d+)?\s*)?\(1\)X4\.4Y2\.2038F7\.5\$/.exec(d.program);
  assert.ok(d.ok && slowDp && +slowDp[1] > 4.2, d.program);
});

test('the tool: what fits, what is chosen, and what is asked for when none does', () => {
  const m = make('t14'), [t] = under(m);
  assert.deepEqual([t.tool, t.count, row(m).choices], [71, 2, [71, 77]]);
  assert.equal(under(make('t14', { over: { [row(m).key]: { tool: 77 } } }))[0].tool, 77);
  assert.equal(under(make('t14', { over: { [row(m).key]: { skip: true } } })).length, 0);
  const no = make('tnofit');
  assert.match(no.errors[0], /^T-SLOT 0\.200 × 0\.570, 0\.240 HIGH: It needs a T-slot cutter with a head 0\.570 wide and 0\.240 high, or a little less, and a neck under 0\.192: there is none in the tool table/);
  const part = make('tnofit', { partial: true });
  assert.ok(part.ok && part.warnings.some((w) => /^Not made: T-SLOT/.test(w)));
  assert.match(make('t14', { tools: [...TOOLS.slice(0, 5), tool(9, 0.5625, '1/4 T-slot cutter')] }).errors[0], /T9 may do: say how high its head and how thick its neck is, as \[TSLOT H0\.2 N0\.25\]/);
  // a thread mill is none, nor is a cutter without its sizes
  assert.deepEqual([headOf(tool(1, 0.5, '1/2 T-slot cutter')), headOf(tool(1, 0.5, 'dovetail cutter'))], [null, null]);
  const h = headOf(TOOLS.find((q) => q.tool === 81));
  assert.ok(!h.guess && h.H === 0.3 && Math.abs(h.at(0.3) - (0.375 - 0.3 / Math.sqrt(3))) < 1e-9);
});

test('its neck stands in the mouth, its shank over it: how long that must be is told, or looked at when its comment says it', () => {
  const by = (...more) => make('t14', { tools: [...TOOLS.slice(0, 5), ...more.map((words, i) => tool(71 + i, 0.5625, `[TSLOT H0.234 N0.25] 1/4 T-slot cutter${words}`))] });
  const m = by('');
  assert.match(row(m).notes[0], /^T71's neck must be 0\.306 long or more, 0\.54 from its end to its shank: say how long it is in its comment, as "0\.54 reach"/);
  assert.match(m.program, /T71 0\.5625 1\/4 T-SLOT CUTTER, STICKS OUT 0\.6 OR MORE/);
  const long = by(', 0.75 reach, 1/2 shank');
  assert.ok(long.ok && !/NECK MUST BE/.test(long.program) && !row(long).notes.some((x) => /neck/.test(x)));
  assert.match(by(', 0.4 reach').errors[0], /^T-SLOT.*T71's neck ends 0\.4 in over its end\. 0\.54 in down its shank would hit the metal beside it/);
  assert.equal(under(by(', 0.4 reach', ', 0.75 reach'))[0].tool, 72);
});

test('where the top is lower than its ledge, it clears what an end mill leaves in the corners', () => {
  const m = make('tstep');
  assert.ok(m.ok, m.errors.join());
  right('tstep', m);
});

test('a bigger block, vise jaws and clamps', () => {
  const block = (e) => ({ min: [-e, -e, -1.25], max: [4 + e, 3 + e, 0.05] }), m = make('t14', { block: block(0.25) });
  assert.ok(m.ok, m.errors.join());
  assert.match(m.cuts.at(-1).title, /^T-SLOT/);                    // the way round is cut first: it comes in there
  right('t14', m, { min: [0, 0, -1.25], max: [4, 3, 0.05] });
  assert.match(make('t14', { block: block(1.2) }).errors[0], /The block goes on too far outside the slot's open end/);
  const held = (jaws, grip) => makeProgram({ ...PARTS.t14, holding: [{ kind: 'vise', setup: 'top', jaws, grip }] }, { tools: TOOLS });
  assert.ok(held('Y', 0.15).ok && held('X', 0.15).ok);
  assert.ok(held('X', 0.3).errors.some((e) => /^T-SLOT.*A vise jaw stands where the cutter comes in/.test(e)));
  const clamp = make('d60', { clamps: { size: [0.75, 1, 0.5], at: [[-0.1, 1.25]] } });
  assert.ok(!under(clamp).length && clamp.warnings.some((w) => /^Not cut: DOVETAIL SLOT.*clamp at/.test(w)));
  // the mouth is left out: then the cutter's neck has no way
  const [mouth] = make('t14').list.cuts.filter((c) => /^pocket/.test(c.key));
  assert.match(make('t14', { over: { [mouth.key]: { skip: true } } }).errors.join(), /What stands over it is not cut/);
});

test('the sides: none is needed for it, and one that has a slot gets it', () => {
  for (const name of ['t14', 'tentry', 'tblind', 'd60', 'gpocket', 'gsaw', 'tdiag']) assert.deepEqual(sidesNeeded(PARTS[name], ['+Z']), { sides: [], never: [] }, name);
  const a = makeAll(PARTS.tfront, { tools: TOOLS });
  assert.deepEqual([a.ok, a.never, a.programs.map((p) => [p.side, under(p).length])], [true, '', [['Top', 0], ['Front', 1]]]);
});

test('several of them: in vises it counts for the distance, in one plate there is no way in', () => {
  const copies = (c) => make('t14', { copies: { count: 2, nx: 2, ny: 1, ...c } });
  assert.match(copies({ way: 'vises', stepX: 4.3 }).errors.join(), /is too little: the cutters would reach the next block/);
  assert.ok(copies({ way: 'vises', stepX: 8 }).ok);
  assert.match(copies({ way: 'plate' }).errors.join(), /T-SLOT.*The block goes on too far outside the slot's open end/);
});

test('from above only its neck is seen', () => {
  assert.deepEqual(toolParams({ shape: 'tslot', radius: 0.28, neckDia: 0.25 }), [0, 0.125, 0, 0]);
  for (const words of ['1/2 60-deg dovetail cutter', '#404 key seat cutter', '2 x 1/32 slitting saw']) assert.equal(parseToolCommentProfile(words, 0.5).shape, 'tslot', words);
});

test('it goes up where it came down, never under a ledge', () => {
  const m = make('lslot', { tools: [...TOOLS, tool(20, 0.25, '1/4 drill'), tool(21, 0.5, '1/2 drill')], leave: true });
  assert.ok(m.ok && under(m).length, m.errors.join());
  const ups = movesOf(m.program).filter((q) => q.a[2] !== q.b[2] && Math.min(q.a[2], q.b[2]) < 0);
  assert.ok(ups.length >= 2);
  for (const q of ups) assert.deepEqual(q.b.slice(0, 2), ups[0].b.slice(0, 2));
});

test('a drawing with one lies with its mouth up, and work on another side is still said', () => {
  for (const name of ['t14', 't10mm', 'tblind', 'd60', 'd45', 'gsaw', 'gpocket']) { assert.equal(sideChoice(PARTS[name])[0].up, '+Z', name); assert.equal(workLeft(PARTS[name], '+Z'), '', name); }
  assert.equal(workLeft(PARTS.teehole, '+Z'), 'front');
});

test('where it comes down beside the block is said to whoever clamps it', () => {
  const m = make('t14');
  assert.match(m.warnings.join(), /^T71 goes down beside the block, left of it: no jaw or clamp within 0\.\d+ there, down to 0\.640 under the top$/);
  assert.match(m.program, /\(T71: KEEP 0\.\d+ CLEAR LEFT OF THE BLOCK\)/);
  assert.match(make('t14', { out: 'dp' }).program, /T71: KEEP 0\.\d+ CLEAR LEFT OF THE BLOCK\$/);
  assert.equal(make('tentry', { leave: true }).warnings.filter((w) => /beside the block/.test(w)).length, 0);
});
