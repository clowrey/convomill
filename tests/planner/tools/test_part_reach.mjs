// How far tools must reach (planner/tools/part_reach.js): what a tool's comment says of its edges and its shank, how far each must stick out, and what is
// taken, warned of or refused. The programs are walked once more here, with a cylinder for the shank and one for the holder's end.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { neckOf, lengthsOf, splitLengths, withLengths, passFor, stickOut, reachOf, checkReach, barsOf, NOSE } from '../../../planner/tools/part_reach.js';
import { makeProgram } from '../../../planner/part_make.js';
import { sticksOut, sheetHtml } from '../../../page/program/setup_sheet.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const DEEP = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_deep.json', import.meta.url), 'utf8'));
const t = (tool, diameter, comment) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) });
const TABLE = [t(3, 0.25, '1/4 end mill, carbide'), t(5, 0.375, '3/8 end mill, carbide'), t(7, 0.5, '1/2 end mill, carbide'), t(24, 0.201, '[DRILL 118] #7 drill')];
const with1 = (...own) => [...TABLE.filter((q) => !own.some((o) => o.tool === q.tool)), ...own].sort((a, b) => a.tool - b.tool);
const make = (tools, o = {}) => makeProgram(DEEP, { tools, out: 'ngc', partial: true, spot: false, ...o });
const toolOf = (m, title) => (m.cuts.find((c) => c.title.startsWith(title)) || {}).tool;

test('what a comment says of the edges, the shank and the neck', () => {
  const l = (comment, diameter = 0.5) => { const { edge, said, shank, wide, free } = lengthsOf(t(1, diameter, comment)); return [+edge.toFixed(3), said, +shank.toFixed(3), wide, +free.toFixed(3)]; };
  assert.deepEqual(l('1/2 end mill, 1.25 loc, 1/2 shank'), [1.25, true, 0.5, false, 1.25]);
  assert.deepEqual(l('1/2 end mill, 1.25 loc 1/2 shank'), [1.25, true, 0.5, false, 1.25]);
  assert.deepEqual(l('1/8 end mill, .25 loc, on a 1/4" shank', 0.125), [0.25, true, 0.25, true, 0.25]);
  assert.deepEqual(l('1/8 end mill, 0.25 loc, 1 in reach, 1/4 dia. shank', 0.125), [0.25, true, 0.25, true, 1]);
  assert.deepEqual(l('6 mm end mill, 13 loc, 8 shank', 6 / 25.4), [0.512, true, 0.315, true, 0.512]);
  assert.deepEqual(l('6 mm end mill, 3/4 in loc, 1/4 in shank', 6 / 25.4), [0.75, true, 0.25, true, 0.75]);
  assert.deepEqual(l('2-1/2 face mill, R8 shank', 2.5), [4.25, false, 2.5, false, 4.25]);
  assert.deepEqual(l('3/4 end mill, 1 1/2 loc, shank 1/2', 0.75), [1.5, true, 0.5, false, Infinity]);          // thinner than its cutter: it meets nothing
  // nothing is said: the usual, and nothing follows from it
  assert.deepEqual(l('1/2 end mill, 4 flute, carbide, length 0'), [1.25, false, 0.5, false, 1.25]);
  assert.deepEqual(l('long reach 1/4 ball end mill', 0.25).slice(0, 4), [0.625, false, 0.25, false]);
  assert.equal(lengthsOf(t(1, 0.25, '[DRILL 118] 1/4 drill')).edge, 2.8);
  assert.equal(passFor(t(1, 0.5, '1/2 end mill, 5/8 loc'), 0.75), 0.95 * 0.625);
  assert.equal(passFor(t(1, 0.5, '1/2 end mill'), 0.75), 0.75);
});

test('the fields of the tools page: a comment taken apart, and put together again', () => {
  assert.deepEqual(splitLengths('[BALL] 1/4 ball end mill, 1 1/4 loc, carbide, 1/4 shank', 0.25), { words: '[BALL] 1/4 ball end mill, carbide', edge: '1 1/4', shank: '1/4' });
  assert.deepEqual(splitLengths('12 mm end mill, 26 mm loc, 12 mm shank', 12, true), { words: '12 mm end mill', edge: '26', shank: '12' });
  assert.deepEqual(splitLengths('12 mm end mill, 1 in loc', 12, true), { words: '12 mm end mill', edge: '25.4', shank: '' });
  assert.deepEqual(splitLengths('1/2 end mill, 3 flute', 0.5), { words: '1/2 end mill, 3 flute', edge: '', shank: '' });
  assert.equal(withLengths('1/2 end mill, carbide', '1.25', '1/2'), '1/2 end mill, carbide, 1.25 loc, 1/2 shank');
  assert.equal(withLengths('12 mm end mill', '26', '', true), '12 mm end mill, 26 mm loc');
  for (const [d, mm, c] of [[0.5, false, '1/2 end mill, 1.25 loc, 1/2 shank'], [6, true, '6 mm end mill, 13 mm loc, 8 mm shank']]) { const s = splitLengths(c, d, mm); assert.equal(withLengths(s.words, s.edge, s.shank, mm), c); }
});

test('without a word about lengths the program is what it was, and it is said how far each tool must stick out', () => {
  const m = make(TABLE), by = new Map(m.list.tools.map((q) => [q.tool, q]));
  assert.ok(m.ok, m.errors.join());
  assert.ok(!m.warnings.some((w) => /edges|shank|flutes/.test(w)), m.warnings.join('\n'));
  // the drill goes right through 2 in, with its point; the walls of the pocket are 1.6 deep
  assert.ok(by.get(24).out > 2.05 && by.get(24).out < 2.25, by.get(24).out);
  assert.ok(m.list.tools.every((q) => q.out >= q.deep + 0.029), 'the block\'s top is beside every one of them here');
  assert.match(by.get(toolOf(m, 'WALLS OF POCKET')).say, /^(its edges must be|it goes) 1\.\d+ in/);
  assert.match(m.program, new RegExp(`\\(T24 0\\.201 #7 DRILL, STICKS OUT ${String(stickOut(by.get(24).out, false)).replace('.', '\\.')} OR MORE\\)`));
  assert.deepEqual([stickOut(1.601, false), stickOut(1.65, false), stickOut(1.6, true)], [1.65, 1.65, 41]);
});

test('edges that are too short for a wall: one that is long enough is taken, and without one it is cut as before, with a warning', () => {
  const short = t(7, 0.5, '1/2 end mill, carbide, 1 loc'), long = t(40, 0.5, '1/2 end mill, long, carbide, 2 loc');
  const a = make(with1(short, t(5, 0.375, '3/8 end mill, 1 loc'), t(3, 0.25, '1/4 end mill, 3/4 loc'))), walls = a.cuts.find((c) => c.title.startsWith('WALLS OF POCKET'));
  assert.ok(a.ok && walls);
  assert.match(walls.notes[0], new RegExp(`^T${walls.tool}'s edges are [\\d.]+ in long, this wall is 1\\.6 in deep: its shank would rub$`));
  assert.ok(a.warnings.some((w) => w.startsWith('WALLS OF POCKET') && w.endsWith(walls.notes[0])), a.warnings.join('\n'));
  const b = make(with1(short, long, t(5, 0.375, '3/8 end mill, 1 loc'), t(3, 0.25, '1/4 end mill, 3/4 loc')));
  assert.equal(toolOf(b, 'WALLS OF POCKET'), 40);
  assert.ok(!b.warnings.some((w) => /would rub/.test(w)), b.warnings.join('\n'));
  // somebody's own choice stays, with its warning
  const key = b.list.cuts.find((c) => c.title.startsWith('WALLS OF POCKET')).key, c = make(with1(short, long), { over: { [key]: { tool: 7 } } });
  assert.equal(toolOf(c, 'WALLS OF POCKET'), 7);
  assert.ok(c.warnings.some((w) => /T7's edges are 1 in long/.test(w)));
});

test('a round hole is cut as deep as it is at once: never with edges that are shorter', () => {
  const m = make(with1(t(7, 0.5, '1/2 end mill, carbide, 1 loc'), t(5, 0.375, '3/8 end mill, 1 loc'), t(3, 0.25, '1/4 end mill, 3/4 loc')));
  assert.ok(m.warnings.some((w) => /^Not made: BORE 0\.75.*'s edges are [\d.]+ in long, this hole is 1\.3\d* in deep: that takes a longer end mill$/.test(w)), m.warnings.join('\n'));
  const n = make(with1(t(7, 0.5, '1/2 end mill, carbide, 1 loc'), t(5, 0.375, '3/8 end mill, 1.5 loc'), t(3, 0.25, '1/4 end mill, 3/4 loc')));
  assert.equal(toolOf(n, 'BORE 0.75'), 5);
});

test('a drill that is deeper than its flutes: a longer one, a warning, or an error', () => {
  const drill = (n, loc) => t(n, 0.201, `[DRILL 118] #7 drill, ${loc} loc`), said = (m) => [...m.warnings].filter((w) => /flutes/.test(w)).join();
  assert.match(said(make(with1(drill(24, 1.95)))), /DRILL 0\.201: T24's flutes are 1\.95 in long and it goes 2\.\d+ in down: chips pack in it/);
  assert.match(said(make(with1(drill(24, 1)))), /Not made: DRILL 0\.201: T24's flutes are 1 in long.*can't get out/);
  const m = make(with1(drill(24, 1.5), drill(25, 2.5)));
  assert.equal(toolOf(m, 'DRILL 0.201'), 25);
  assert.equal(said(m), '');
});

// ---- the program walked once more
/** every place the G-code goes to under the block's top: [{tool, x, y, z}], in the order it goes there */
function places(gcode) {
  const out = [];
  let [x, y, z, g, tool, skip] = [0, 0, 5, 0, 0, false];
  for (const raw of gcode.split('\n')) {
    const s = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(s)) { skip = z >= 1; continue; }
    if (/^o\d+ else/.test(s)) { skip = !skip; continue; }
    if (/^o\d+ endif/.test(s)) { skip = false; continue; }
    if (skip) continue;
    const w = {};
    for (const [, a, v] of s.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) if (a === 'G' && +v <= 3) g = +v; else if (a !== 'G') w[a] = +v;
    if (w.T) tool = w.T;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w)) continue;
    const to = [w.X ?? x, w.Y ?? y, w.Z ?? z], c = [x + (w.I || 0), y + (w.J || 0)], r = Math.hypot(x - c[0], y - c[1]), a0 = Math.atan2(y - c[1], x - c[0]);
    let turn = Math.atan2(to[1] - c[1], to[0] - c[0]) - a0;
    if (g === 3) while (turn < 1e-6) turn += 2 * Math.PI; else if (g === 2) while (turn > -1e-6) turn -= 2 * Math.PI;
    const n = Math.max(1, Math.ceil((g > 1 ? Math.abs(turn) * r : Math.hypot(to[0] - x, to[1] - y, to[2] - z)) / 0.02));
    for (let i = 1; i <= n; i++) { const f = i / n, p = g > 1 ? [c[0] + r * Math.cos(a0 + turn * f), c[1] + r * Math.sin(a0 + turn * f)] : [x + (to[0] - x) * f, y + (to[1] - y) * f]; out.push({ tool, x: p[0], y: p[1], z: z + (to[2] - z) * f }); }
    [x, y, z] = to;
  }
  return out.filter((p) => p.z < 0);
}
/** how high the finished part is, by its Python */
function height(x, y) {
  const q = [Math.max(0, Math.abs(x) - 0.75), Math.max(0, Math.abs(y - 0.4) - 0.45)];
  if (Math.abs(x) > 2 || Math.abs(y) > 1.5) return -Infinity;
  if (Math.hypot(x + 1.6, y + 1) < 0.1005) return -Infinity;
  if (Math.hypot(...q) < 0.25 && Math.abs(x) < 1 && Math.abs(y - 0.4) < 0.7) return -1.6;
  if (Math.hypot(x - 1.2, y + 0.95) < 0.375) return -1.3;
  return y > 1.3 ? -0.5 : 0;
}
/** what of the part is higher than this, within r */
const touches = (p, r, z) => { for (let a = 0; a < 24; a++) for (const f of [1, 0.6, 0.3]) if (height(p.x + r * f * Math.cos(a * Math.PI / 12), p.y + r * f * Math.sin(a * Math.PI / 12)) > z) return true; return false; };

test('no shank and no holder meets the finished part, also with thick shanks and necks in the table', () => {
  const tools = [t(1, 0.125, '1/8 end mill, 1/4 loc, 1/4 shank'), t(2, 0.25, '1/4 end mill, 1/2 loc, 3/8 shank'), t(3, 0.25, '1/4 end mill, 1/2 loc, 1.75 reach, 3/8 shank'), t(5, 0.375, '3/8 end mill, 1.5 loc, 3/8 shank'), t(7, 0.5, '1/2 end mill, 1 loc, 1/2 shank'), t(24, 0.201, '[DRILL 118] #7 drill, 2.5 loc, 0.201 shank')];
  for (const few of [2, false]) {
    const m = make(tools, { few }), outs = new Map(m.list.tools.map((q) => [q.tool, q.out])), at = places(m.program);
    assert.ok(m.ok && at.length > 500, m.errors.join());
    for (const p of at) {
      const l = lengthsOf(tools.find((q) => q.tool === p.tool));
      if (l.wide) assert.ok(!touches(p, l.shank / 2 - 0.005, p.z + l.free + 0.002), `T${p.tool}'s shank at ${p.x.toFixed(3)} ${p.y.toFixed(3)} ${p.z.toFixed(3)}`);
      assert.ok(!touches(p, NOSE / 2, p.z + outs.get(p.tool)), `T${p.tool}'s holder at ${p.x.toFixed(3)} ${p.y.toFixed(3)} ${p.z.toFixed(3)}`);
    }
  }
  // chosen by hand, it is refused in words
  const key = make(tools).list.cuts.find((c) => c.title.startsWith('BORE 0.75')).key, m = makeProgram(DEEP, { tools, out: 'ngc', spot: false, over: { [key]: { tool: 2 } } });
  assert.ok(!m.ok);
  assert.match(m.errors.join('\n'), /T2's shank is 0\.38 in thick and begins 0\.5 in over its tip\. 1\.\d+ in down it would hit the metal beside it/);
});

test('a clamp beside the cut, the vise next to it and a wide open place count for how far it must stick out', () => {
  const cut = (z, x = 0) => ({ kind: 'pocket', tool: TABLE[2], at: [{ x, y: 0, from: 0, z, path: [{ g: 0, x, y: 0 }, { g: 1, z, f: 'down' }, { g: 1, x: x + 0.1, y: 0 }] }] });
  const stock = { min: [-2, -2, -1], max: [2, 2, 0] }, out = (o, z = -0.5) => +reachOf([cut(z)], { view: null, stock, jaws: null, guard: [], clamps: -Infinity, ...o })[0].out.toFixed(3);
  assert.equal(out({}), 0.53);
  assert.equal(out({ guard: [{ x0: 0.6, y0: -0.5, x1: 1.5, y1: 0.5 }], clamps: 0.8 }), 1.33);
  assert.equal(out({ guard: [{ x0: 1.4, y0: -0.5, x1: 1.9, y1: 0.5 }], clamps: 0.8 }), 0.53);              // too far away for the holder
  // what an earlier cut has taken away is gone, all round
  const all = { kind: 'face', tool: { ...TABLE[2], diameter: 1 }, at: [{ x: -3, y: -3, from: 0, z: -0.4, path: [{ g: 0, x: -3, y: -3 }, { g: 0, z: -0.4 }, ...Array.from({ length: 14 }, (_v, i) => [{ g: 1, x: i % 2 ? -3 : 3, y: -3 + i * 0.45 }, { g: 1, x: i % 2 ? -3 : 3, y: -3 + (i + 1) * 0.45 }]).flat()] }] };
  assert.equal(+reachOf([all, { ...cut(-0.5), tool: TABLE[0] }], { view: null, stock, jaws: null, guard: [], clamps: -Infinity }).find((q) => q.tool === 3).out.toFixed(3), 0.13);
});

test('a thick shank over the part is fine, and beside a clamp it is not', () => {
  const plate = { X0: -2, Y0: -2, nx: 200, ny: 200, cx: 0.02, cy: 0.02, height: new Float32Array(40000).fill(0) }, thick = t(1, 0.125, '1/8 end mill, 1/4 loc, 3/8 shank'), thin = t(2, 0.125, '1/8 end mill, 1/4 loc, 1/8 shank');
  const look = (guard, choices = [thick], over = {}) => {
    const c = { key: 'pocket 1', title: 'POCKET', kind: 'pocket', tool: thick, choices, notes: new Set(), layer: 0.06, at: [{ x: 0, y: 0, from: 0, z: -0.2, path: [{ g: 0, x: 0, y: 0 }, { g: 1, z: -0.2 }, { g: 1, x: 0, y: 1 }] }] }, bars = barsOf();
    const again = checkReach([c], { g: { view: plate, stock: { min: [-2, -2, -1], max: [2, 2, 0] }, jaws: null, guard, clamps: 0.5 }, bars, over, warnings: [], mm: false });
    return [again, c.error || '', bars.never('pocket 1', thick)];
  };
  assert.deepEqual(look([]), [false, '', false]);
  assert.deepEqual(look([{ x0: 0.3, y0: 0, x1: 1, y1: 1 }]), [false, '', false]);
  const clamp = [{ x0: 0.165, y0: 0.2, x1: 1, y1: 1 }], [again, error] = look(clamp);
  assert.ok(!again && /^T1's shank is 0\.38 in thick and begins 0\.25 in over its tip\. 0\.7 in down it would hit/.test(error), error);
  assert.deepEqual(look(clamp, [thick, thin]), [true, '', true]);                  // there is another one
  assert.match(look(clamp, [thick, thin], { 'pocket 1': { tool: 1 } })[1], /T1's shank/);         // chosen by hand
});

test('clamps on the block count, each with its own height', () => {
  const block = { min: [-3.5, -2.5, -2.1], max: [3.5, 2.5, 0] }, far = (clamps) => { const m = make(TABLE, { block, ...(clamps ? { clamps } : {}) }); assert.ok(m.ok, m.errors.join()); return new Map(m.list.tools.map((q) => [q.tool, q.out])); };
  const without = far(null), beside = far({ size: [1, 1.5, 0.75], at: [[-3, -1], [3.25, 1]] });
  // the drill goes down 0.65 in beside the end of a clamp: its holder has to stay over that
  assert.ok(Math.abs(beside.get(24) - without.get(24) - 0.75) < 1e-3, JSON.stringify([[...without], [...beside]]));
});

test('on the setup sheet: how far each sticks out, and more where the program was made deeper since', () => {
  const q = { tool: 7, out: 1.63, deep: 1.6, say: 'its edges must be 1.3 in long' };
  assert.equal(sticksOut({ reach: 1.6 }, q), 1.63);
  assert.equal(+sticksOut({ reach: 1.8 }, q).toFixed(3), 1.83);
  assert.equal(sticksOut({ reach: 1.8 }, undefined), null);
  // one number a tool, the larger one: with a clamp that was moved since
  assert.deepEqual([sticksOut({ reach: 1.6 }, q, 2.1), sticksOut({ reach: 1.6 }, q, 1.2), sticksOut({ reach: 0.4 }, undefined, 0.9)], [2.1, 1.63, 0.9]);
  const d = { name: 'A', units: { feed: 'in/min', len: 'in' }, nose: '1.75 in', notes: [], cuts: [], tools: [{ tool: 7, name: '1/2 end mill', rpm: '', feed: '', reach: '1.600', low: '-1.550', out: '1.65', say: q.say, time: '' }] };
  assert.match(sheetHtml(d), /Sticks out at least, in<\/th>/);
  assert.match(sheetHtml(d), /1\/2 end mill<br><span class="dim">its edges must be 1\.3 in long<\/span>/);
  assert.match(sheetHtml(d), /<td class="r">-1\.550<\/td><td class="r">1\.65<\/td>/);
  assert.ok(!sheetHtml({ ...d, tools: [{ ...d.tools[0], out: '' }] }).includes('Sticks out at least'));
});

test('the conversational program has the same tools', () => {
  const tools = with1(t(7, 0.5, '1/2 end mill, carbide, 1 loc'), t(40, 0.5, '1/2 end mill, long, carbide, 2 loc')), a = make(tools, { out: 'dp', fast: false }), b = make(tools, { fast: false });
  assert.ok(a.ok && b.ok, [...a.errors, ...b.errors].join());
  assert.equal(toolOf(a, 'WALLS OF POCKET'), 40);
  assert.equal(toolOf(b, 'WALLS OF POCKET'), 40);
});

test('a length belongs to one word, before it or behind it', () => {
  const said = (comment, diameter) => { const l = lengthsOf({ comment, diameter }); return [l.said ? +l.edge.toFixed(3) : 0, l.wide ? +l.shank.toFixed(3) : 0, l.neck ? +l.free.toFixed(3) : 0]; };
  for (const [words, d, edge, shank, neck] of [['1/2 end mill OAL 3 LOC 1.25', 0.5, 1.25, 0, 0], ['1/4 end mill reach 2 loc 1/2', 0.25, 0.5, 0, 2], ['6mm end mill OAL 57 LOC 13 SHANK 6', 0.23622, 0.512, 0, 0], ['end mill 1/4 shank 3/8', 0.25, 0, 0.375, 0],
    ['1/4 end mill 3/4 loc 3/8 shank', 0.25, 0.75, 0.375, 0], ['1/2 end mill 1.25 loc 3 flute', 0.5, 1.25, 0, 0], ['1/2 em LOC: 1.25" OAL: 3"', 0.5, 1.25, 0, 0], ['1/2 end mill 3 oal 1.25 loc 1/2 dia shank', 0.5, 1.25, 0, 0]]) assert.deepEqual(said(words, d), [edge, shank, neck], words);
  assert.deepEqual(splitLengths('1/2 end mill, carbide, OAL 3 LOC 1.25 SHANK 1/2', 0.5), { words: '1/2 end mill, carbide, OAL 3', edge: '1.25', shank: '1/2' });
});

test('in whatever order and however tight it is written: no number goes to another word, and a thick shank is seen', () => {
  const l = (comment, diameter = 0.25) => { const { edge, said, shank } = lengthsOf(t(1, diameter, comment)); return [said ? +edge.toFixed(3) : null, +shank.toFixed(3)]; };
  for (const c of ['1/4 end mill 2 flute length of cut 1/2, 3/8 shank', '1/4 end mill 1/2 LOC 2-1/2 OAL shank 3/8', '1/4 end mill 1/2 LOC 3/8 shank OAL 2-1/2', '1/4 end mill shank 3/8 flute length 1/2', '1/4 end mill shank 3/8 1/2 LOC', '1/4 end mill .5LOC 3/8SHANK', '1/4 end mill 1/2 LOC 3/8 SHK 2-1/2 long', '1/4 EM,LOC 1/2,3/8 shank']) assert.deepEqual(l(c), [0.5, 0.375], c);
  assert.deepEqual(l('end mill 1/4 LOC 1/2 shank 3/8'), [0.5, 0.375]);
  assert.deepEqual(l('1/4 end mill 2 flute length 1/2'), [0.5, 0.25]);
  // a decimal comma
  assert.deepEqual(l('2 mm end mill, 6 mm shank, 2,8 mm LOC', 2 / 25.4), [0.11, 0.236]);
  assert.deepEqual(splitLengths('2 mm end mill, 6 mm shank, 2,8 mm LOC', 2, true), { words: '2 mm end mill', edge: '2.8', shank: '6' });
  // how thick a neck is, is not how long it is
  const neck = (c) => neckOf(t(1, 0.5625, `[TSLOT H0.234 N0.2656] 1/4 T-slot cutter, ${c}, 1/2 shank`)).neck;
  assert.equal(neckOf(t(1, 12 / 25.4, '[TSLOT H5 N5] 12 mm T-slot cutter, 5 neck')).neck, 0);
  assert.deepEqual(['17/64 neck', '17/64 neck dia', 'neck dia 17/64, neck length 5/8', '3/4 neck', '3/8 reach'].map(neck), [0, 0, 0.625, 0.75, 0.375]);
});
