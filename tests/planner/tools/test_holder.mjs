// Tool holders: what a tool sits in and how far it can stick out (planner/tools/holder.js), what the planner does with that (planner/tools/part_holder.js), the look at a finished program (planner/check/holder_check.js),
// and what the page shows of it (page/tools/next_holder.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { SHAPES, usualShape, holderOf, ringsOf, canStick, cleanHolders, rowsFrom, rowsText, NOSE_USUAL } from '../../../planner/tools/holder.js';
import { thinWords, tooShort } from '../../../planner/tools/part_holder.js';
import { setTools, checkHolders, hitWords } from '../../../planner/check/holder_check.js';
import { ringMesh } from '../../../simulator/holder_view.js';
import { reachOf, stickOut, splitLong, withLong } from '../../../planner/tools/part_reach.js';
import { makeProgram } from '../../../planner/part_make.js';
import { cleanMachine } from '../../../planner/speeds-and-feeds/machine_time.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { viseBoxes } from '../../../simulator/vise-and-clamps/vise_view.js';
import { readNgc } from '../../helpers/read_ngc.mjs';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href;
const DEEP = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_deep.json', import.meta.url), 'utf8'));
const t = (tool, diameter, comment) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }), near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`), len = (v) => `${+v.toFixed(2)} in`;

test('which holder a tool gets by itself, and one that somebody has said', () => {
  const is = (d, words) => usualShape(t(1, d, words));
  assert.deepEqual([is(0.25, '1/4 end mill'), is(0.625, '5/8 end mill'), is(1, '1 in end mill'), is(0.25, '[DRILL 118] 1/4 drill'), is(2.5, '2 1/2 face mill'), is(0.25, '1/4-20 tap'), is(0.125, '1/8 end mill, 3/4 shank')], ['small', 'large', 'mill', 'drill', 'face', 'small', 'large']);
  const h = cleanHolders({ nose: { d: 4, long: 2 }, tools: { 1: { d: 0.25, is: 'large' }, 2: { d: 0.5, is: [[1, 1.5, 2]] }, 3: { d: 0.5, is: 'magic' }, x: { d: 1, is: 'small' }, 4: { d: 0.5, is: [[1, 1]] } } });
  assert.deepEqual(Object.keys(h.tools), ['1', '2']);
  assert.deepEqual([holderOf(t(1, 0.25, '1/4 end mill'), h).is, holderOf(t(1, 0.25, '1/4 end mill'), h).sure, holderOf(t(1, 0.25, '1/4 end mill'), h).nose], ['large', true, { d: 4, long: 2, sure: true }]);
  // another cutter under that number has another holder
  assert.deepEqual([holderOf(t(1, 0.5, '1/2 end mill'), h).is, holderOf(t(1, 0.5, '1/2 end mill'), h).sure], ['small', false]);
  assert.deepEqual(holderOf(t(9, 0.5, '1/2 end mill')).nose, { ...NOSE_USUAL, sure: false });
  assert.equal(cleanHolders({ tools: {} }), null);
  // it goes along with the machine to the planner; without it the machine is what it was
  assert.deepEqual(cleanMachine({ holders: { nose: { d: 4, long: 2 } } }).holders, { nose: { d: 4, long: 2 }, tools: {} });
  assert.ok(!('holders' in cleanMachine({})));
  // rings: wider and wider only, a cone never narrower than it is
  const rings = ringsOf(holderOf(t(2, 0.5, '1/2 end mill'), h));
  assert.deepEqual(rings.map((q) => [+q.r.toFixed(4), +q.up.toFixed(4)]), [[0.5625, 0], [0.625, 0.5], [0.6875, 1], [0.75, 1.5], [2, 2]]);
  for (const s of Object.keys(SHAPES)) for (const q of ringsOf(holderOf(t(1, 0.5, '1/2 end mill'), { tools: { 1: { d: 0.5, is: s } } }))) assert.ok(q.r > 0 && q.up >= 0, s);
});

test('a holder that is typed', () => {
  assert.deepEqual(rowsFrom('1.34 x 0.95, 1.34 to 1.75 x 0.6'), [[1.34, 1.34, 0.95], [1.34, 1.75, 0.6]]);
  assert.deepEqual(rowsFrom('1 3/4 x 2'), [[1.75, 1.75, 2]]);
  assert.deepEqual(rowsFrom('50.8 x 25.4, 50.8 to 63.5 x 12.7', true), [[2, 2, 1], [2, 2.5, 0.5]]);
  for (const bad of ['', 'round', '1.34', '1.34 x', '0 x 1', '1 x 99', '-1 x 2']) assert.equal(rowsFrom(bad), null, bad);
  for (const text of ['1.34 x 0.95, 1.34 to 1.75 x 0.6', '2 x 3']) assert.equal(rowsText(rowsFrom(text)), text);
});

test('how far a tool can stick out: by its whole length, or as long as its size mostly is', () => {
  const a = canStick(t(1, 0.375, '3/8 end mill, 3 oal'));
  assert.deepEqual([a.long, a.sure], [3, true]);
  near(a.most, 3 - 0.5625);
  assert.deepEqual([canStick(t(1, 0.5, '1/2 end mill')).long, canStick(t(1, 0.5, '1/2 end mill')).sure], [3, false]);
  // one with long edges is longer all over, and always sticks out as far as those
  assert.ok(canStick(t(1, 0.5, '1/2 end mill, 4 loc')).most >= 4);
  assert.ok(canStick(t(1, 0.25, '[DRILL 118] 1/4 drill')).most > 2.8);
  assert.deepEqual(splitLong('1/2 end mill, 3 oal, carbide', 0.5), { words: '1/2 end mill, carbide', long: '3' });
  assert.deepEqual(splitLong('12 mm end mill, 75 mm oal', 12, true), { words: '12 mm end mill', long: '75' });
  assert.equal(withLong('1/2 end mill, 1.25 loc', '3'), '1/2 end mill, 1.25 loc, 3 oal');
  assert.equal(withLong('1/2 end mill', ''), '1/2 end mill');
});

const cut = (z, tool, x = 0) => ({ key: 'p', kind: 'pocket', tool, at: [{ x, y: 0, from: 0, z, path: [{ g: 0, x, y: 0 }, { g: 1, z, f: 'down' }, { g: 1, x: x + 0.1, y: 0 }] }] });
const stock = { min: [-2, -2, -1], max: [2, 2, 0] }, ground = (o) => ({ view: null, stock, jaws: null, guard: [], clamps: -Infinity, ...o });

test('a wider holder and the nose ask for more, as far as the tool can; then it is said what they hit', () => {
  const mill = t(7, 0.5, '1/2 end mill, 6 oal'), clamp = { x0: 1.2, y0: -0.5, x1: 1.9, y1: 0.5 }, out = (tool, o) => { const [r] = reachOf([cut(-0.5, tool)], ground(o)); return [+r.out.toFixed(2), r.cuts[0].hit]; };
  assert.deepEqual(out(mill, { guard: [clamp], clamps: 0.8 }), [0.53, null]);
  // (the clamp is 1.2 from the cut's beginning and 1.1 from its end)
  const wide = { tools: { 7: { d: 0.5, is: [[2.6, 2.6, 2]] } } };
  assert.deepEqual(out(mill, { guard: [clamp], clamps: 0.8, holders: wide }), [1.33, null]);
  const [need, hit] = out(t(7, 0.5, '1/2 end mill, 1.8 oal'), { guard: [clamp], clamps: 0.8, holders: wide });
  assert.deepEqual([need, hit.what, hit.nose, hit.sure, +hit.most.toFixed(2)], [1.33, 'beside', false, true, 1.05]);
  // a tall thing further out: only the nose is that wide, and it is known that far out
  const tall = { x0: 1.6, y0: -0.5, x1: 1.9, y1: 0.5 };
  assert.deepEqual(out(mill, { guard: [tall], clamps: 3 }), [+(3.5 + 0.03 - 2.35).toFixed(2), null]);
  const [, nose] = out(t(7, 0.5, '1/2 end mill, 1.5 oal'), { guard: [tall], clamps: 3 });
  assert.deepEqual([nose.nose, nose.sure, nose.long], [true, false, true]);
  // the jaws
  const [, jaw] = out(t(7, 0.5, '1/2 end mill, 1.5 oal'), { stock: { min: [-2, -0.4, -1], max: [2, 0.4, 0] }, jaws: { top: 0.9, x: false, y: true } });
  assert.equal(jaw.what, 'vise');
});

const DRILL = t(24, 0.201, '[DRILL 118] #7 drill'), TABLE = [t(3, 0.25, '1/4 end mill, carbide, 4 oal'), t(5, 0.375, '3/8 end mill, carbide'), t(7, 0.5, '1/2 end mill, carbide'), DRILL];
const make = (tools, o = {}) => makeProgram(DEEP, { tools, out: 'ngc', partial: true, spot: false, ...o }), wallOf = (m) => m.cuts.find((c) => c.title.startsWith('WALLS OF POCKET')).tool;
/** the look at a finished program, with what it says of its tools */
function look(m, tools, holders = null, more = {}) {
  const segments = readNgc(m.program), set = setTools(tools, holders, (n) => { const q = m.list.tools.find((x) => x.tool === n); return q ? stickOut(q.out, false) : 0; });
  return { set, ...checkHolders({ segments, set, places: [{ from: 0, to: segments.length, block: { min: [-2, -1.5, -2], max: [2, 1.5, 0] }, boxes: [], ...more }] }) };
}

test('a tool that is too short for a deep pocket: a longer one is taken, and the finished program is clear', () => {
  const free = make(TABLE), n = wallOf(free), short = TABLE.map((q) => (q.tool === n ? { ...q, comment: `${q.comment.replace(/, 4 oal/, '')}, 1.8 oal` } : q)), of = short.find((q) => q.tool === n), long = { ...of, tool: 40, comment: of.comment.replace('1.8 oal', '4 oal') };
  assert.ok(free.ok && !free.list.tools.some((q) => q.short), JSON.stringify(free.list.tools));
  const m = make([...short, long]);
  assert.ok(m.ok, m.errors.join());
  assert.ok(!m.list.tools.some((q) => q.short), JSON.stringify(m.list.tools));
  assert.notEqual(wallOf(m), n);
  assert.deepEqual(look(m, [...short, long]).hits, []);
  // without another one it is made as it was, and both say so: the plan and the look at its text
  const alone = short.filter((q) => q.tool === n || q.tool === 24), was = TABLE.filter((q) => q.tool === n || q.tool === 24), a = make(alone), b = make(was), bad = a.list.tools.find((q) => q.short);
  assert.equal(bad.tool, n);
  assert.deepEqual(readNgc(a.program).map((q) => q.end), readNgc(b.program).map((q) => q.end));
  const r = look(a, alone);
  assert.deepEqual(r.hits.map((h) => [h.tool, h.what]), [[n, 'block']]);
  assert.ok(Math.abs(r.hits[0].need - bad.short.need) < 0.06, `${r.hits[0].need} ${bad.short.need}`);
  assert.ok(r.bad.size > 0 && r.bad.has(r.hits[0].i));
  // a guess is said as one, a fact as one
  assert.match(hitWords(r.hits[0], r.set.get(n), `T${n}`, len), /^T\d+: its holder \(collet chuck, small\) hits the block\. It would have to stick out 1\.\d+ in, and it can 1\.\d+ in\. Assumed: its holder$/);
  const said = { tools: { [n]: { d: of.diameter, is: 'small' } } }, sure = make(alone, { machine: { rapid: 100, accel: 10, change: 2, holders: said } });
  assert.ok(sure.warnings.some((w) => /is too short: its holder \(collet chuck, small\) would hit the (?:block|part)\. It must stick out/.test(w)), sure.warnings.join('\n'));
  assert.ok(!a.warnings.some((w) => /too short: its holder/.test(w)));
  assert.doesNotMatch(hitWords(r.hits[0], look(a, alone, said).set.get(n), 'T', len), /Assumed/);
  // chosen by hand it stays
  const key = m.list.cuts.find((c) => c.title.startsWith('WALLS OF POCKET')).key, own = make([...short, long], { over: { [key]: { tool: n } } });
  assert.equal(wallOf(own), n);
});

test('the look at a program: what is cut away is gone, rapid moves count, and so do the vise and clamps', () => {
  const tool = t(1, 0.5, '1/2 end mill, 1.5 oal'), set = setTools([tool, t(2, 3, '3 in face mill, 3 oal')], null, () => 0), block = { min: [0, 0, -2], max: [4, 4, 0] }, s = (type, a, b, tool = 1) => ({ type, start: a, end: b, tool, line: 1 });
  near(set.get(1).out, 0.75);
  const run = (segments, more = {}) => checkHolders({ segments, set, places: [{ from: 0, to: segments.length, block, boxes: [], ...more }] });
  const down = [s('rapid', [1, 2, 1], [1, 2, 0.1]), s('feed', [1, 2, 0.1], [1, 2, -1]), s('feed', [1, 2, -1], [3, 2, -1])];
  const r = run(down);
  assert.deepEqual([r.hits.length, r.hits[0].what, r.hits[0].rapid], [1, 'block', false]);
  near(r.hits[0].need, 1.03, 0.02);
  assert.deepEqual([...r.bad], [1, 2]);
  // a hair above is none, and nothing had to be looked at
  assert.deepEqual([run([s('feed', [1, 2, 0], [3, 2, -0.75])]).hits.length, run([s('feed', [1, 2, 0], [3, 2, -0.7])]).looked], [0, 0]);
  // the top is faced off first: then there is room
  const faced = [0, 1, 2, 3, 4].flatMap((y) => [s('feed', [-2, y, -0.5], [6, y, -0.5], 2)]);
  assert.equal(run([...faced, ...down]).hits.length, 0);
  assert.equal(run([...down, ...faced]).hits.length, 1);
  // a rapid move over nothing but a clamp
  const over = [s('rapid', [-1, -1, 0.2], [5, -1, 0.2])], clamp = { lo: [2, -1.5, 0], hi: [3, -1.2, 1.2], tone: 'set' };
  assert.deepEqual(run(over, { boxes: [clamp] }).hits.map((h) => [h.what, h.rapid]), [['clamp', true]]);
  assert.match(hitWords(run(over, { boxes: [clamp] }).hits[0], set.get(1), 'T1', len), /hits a clamp on a rapid move/);
  // the vise as it is drawn
  const jaws = viseBoxes({ box: { min: [0, 0, -1], max: [2, 1, 0] }, how: { kind: 'vise', jaws: 'Y', grip: 0.5, at: [0, 1], lies: { z: -1 }, high: 1.75, wide: 6, touch: { at: [0, 1, -1] } } });
  assert.deepEqual(run([s('feed', [1, 0.5, 0], [1.2, 0.5, -1.4])], { block: null, boxes: jaws }).hits.map((h) => h.what), ['vise']);
  // round moves are looked at all the way, and a move into the next holding begins there
  assert.equal(run([{ ...s('rapid', [1, -3, 0.2], [4, -3, 0.2]), arc: [2.5, -3, 1.5] }], { block: null, boxes: [clamp] }).hits.length, 1);
  assert.equal(checkHolders({ segments: [s('rapid', [0, 0, 5], [0, 0, 5]), s('rapid', [2.5, -1.3, -1], [9, 9, 5])], set, places: [{ from: 1, to: 2, block: null, boxes: [clamp] }] }).hits.length, 0);
});

test('the picture: closed all round, each side looks outwards', () => {
  const m = ringMesh([[1, 1, 1], [1, 2, 0.5]], 0.7);
  let volume = 0;
  for (let i = 0; i < m.length; i += 18) {
    const [a, b, c] = [0, 6, 12].map((k) => [m[i + k], m[i + k + 1], m[i + k + 2]]), n = [m[i + 3], m[i + 4], m[i + 5]], u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]), x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...x) > 1e-6) assert.ok(x.reduce((s, v, k) => s + v * n[k], 0) > 0);
    volume += a.reduce((s, v, k) => s + v * x[k], 0) / 6;
  }
  near(volume, Math.PI * (0.25 + 0.5 / 3 * (0.25 + 0.5 + 1)), 0.02);
});

// ------------------------------------------------------------------ the page
async function page(o = {}) {
  const { createHolders } = await import('../../../page/tools/next_holder.js'), { document } = createPage('<html><body></body></html>');
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, waits = [];
  const tool = t(1, 0.5, '1/2 end mill, 1.5 oal'), segments = [{ type: 'feed', tool: 1, start: [1, 2, 0.1], end: [1, 2, -1], line: 1 }];
  const p = { document, el, shop: { holders: o.holders }, saved: [], looks: [], opened: 0, news: 0, set: null, program: { result: { segments } } };
  p.stage = { holds: () => [{ from: 0, to: 1, block: { min: [0, 0, -2], max: [4, 4, 0] }, boxes: [] }], setHolders: (of, bad) => { p.set = { of, bad }; }, lookAt: (at, q) => p.looks.push([at, q]) };
  p.h = createHolders({ el, mm: () => !!o.mm, len, stage: p.stage, program: () => p.program, tools: () => [tool], holders: () => p.shop.holders, asked: () => 0.5, name: (n) => `T${n}`, open: () => { p.opened += 1; }, show: async (w) => { p.shown = w; }, found: () => { p.news += 1; }, idle: () => true,
    save: async (b) => { p.saved.push(b); return ''; }, later: (f) => waits.push(f) });
  p.run = () => { while (waits.length) waits.shift()(); };
  return p;
}
test('on the card: which one hits what, "Show me" goes there; and nothing is worked out twice', async () => {
  const p = await page();
  assert.deepEqual(p.h.rows(), []);
  p.h.look();
  p.h.look();
  p.run();
  assert.equal(p.news, 1);
  const [row] = p.h.rows();
  assert.match(row.textContent, /^T1: its holder \(collet chuck, small\) hits the block\. It would have to stick out 1\.03 in, and it can 0\.75 in\. Assumed: its holder/);
  assert.equal(row.className, 'verdict');
  // the tool list and the setup sheet ask for that much, too: whoever set it by them had the crash that the card warns of
  const asks = p.h.needs(1);
  assert.deepEqual([+asks.need.toFixed(2), asks.can, asks.what, p.h.needs(2)], [1.03, false, 'its holder hits', null]);
  const [show, say] = row.querySelectorAll('button');
  await show.onclick();
  p.run();
  assert.deepEqual([p.shown, p.looks.length, p.looks[1][1].seg], ['stock', 2, 0]);
  say.onclick();
  assert.equal(p.opened, 1);
  // drawn as far out as it can, with the nose over it, and red at that move
  const q = p.set.of(1);
  assert.deepEqual([+q.up.toFixed(3), q.rows.at(-1), p.set.bad.has(0), p.set.of(9)], [0.5, [3.5, 3.5, 3], true, null]);
  p.h.look();
  p.run();
  assert.equal(p.news, 1);
  // somebody says what it is: then it is a fact
  p.shop.holders = { tools: { 1: { d: 0.5, is: 'small' } } };
  p.h.look();
  p.run();
  assert.equal(p.news, 2);
  assert.equal(p.h.rows()[0].className, 'verdict bad');
  assert.doesNotMatch(p.h.rows()[0].textContent, /Assumed/);
  // another program: nothing is said of it before it was looked at
  p.program = { result: { segments: [] } };
  assert.deepEqual(p.h.rows(), []);
});
test('in the form of a tool, and the spindle\'s nose', async () => {
  const p = await page(), form = p.el('form'), row = { tool: 1, diameter: 0.5, comment: '1/2 end mill' }, f = p.h.field(row, form), [pick] = form.querySelectorAll('select'), [own] = form.querySelectorAll('input');
  assert.match(pick.querySelectorAll('option')[0].textContent, /^Not said: collet chuck, small assumed$/);
  assert.equal(await f.keep(1, 0.5), '');
  assert.deepEqual(p.saved, []);
  pick.value = 'own';
  pick.onchange();
  assert.equal(own.hidden, false);
  own.value = 'wide';
  assert.match(f.read().wrong, /type wide x high/);
  own.value = '1.5 x 2';
  assert.equal(await f.keep(1, 0.5), '');
  assert.deepEqual(p.saved, [{ action: 'holder', tool: 1, d: 0.5, is: [[1.5, 1.5, 2]] }]);
  // it is there again, and goes along when the diameter is corrected
  p.shop.holders = { tools: { 1: { d: 0.5, is: [[1.5, 1.5, 2]] } } };
  const g = p.h.field(row, p.el('form'));
  assert.equal(await g.keep(1, 0.5), '');
  assert.equal(p.saved.length, 1);
  await g.keep(1, 0.49);
  assert.equal(p.saved[1].d, 0.49);
  assert.match(p.h.noseWords(), /^3\.5 in wide \(assumed: say what yours is\)$/);
  const n = p.h.noseForm(), [d, l] = n.querySelectorAll('input');
  d.value = '4';
  await n.onsubmit({ preventDefault() {} });
  assert.match(n.querySelector('.verdict').textContent, /^Type both/);
  l.value = '2 1/2';
  await n.onsubmit({ preventDefault() {} });
  assert.deepEqual(p.saved.at(-1), { action: 'holder', nose: { d: 4, long: 2.5 } });
});

test('what is said of a tool that is too short or too thin for how far down it goes', () => {
  // a usual length is no fact, but one that is half as long again as is usual is hardly to be had
  assert.deepEqual([{ sure: false, need: 1.2, most: 1 }, { sure: false, need: 1.65, most: 1 }, { sure: true, need: 1.05, most: 1 }, { sure: false, long: true, need: 1.65, most: 1 }].map(tooShort), [false, true, true, false]);
  const cut = (use = 'mill') => ({ use, tool: { tool: 4, diameter: 0.125 } }), len = (v) => `${v} in`;
  assert.match(thinWords(cut(), [{ tool: 4, wall: 1.7 }], len), /^T4 has to reach 13 times its diameter down beside a wall, 1\.7 in: /);
  assert.deepEqual([thinWords(cut(), [{ tool: 4, wall: 1.5 }], len), thinWords(cut('drill'), [{ tool: 4, wall: 1.7 }], len)], ['', '']);
});
