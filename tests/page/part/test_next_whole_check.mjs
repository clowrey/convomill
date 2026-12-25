// The card's checks of a program for a whole part, holding by holding (page/part/next_whole_check.js): under the ledges, into the vise, and what is left once somebody has
// changed the text by hand: node --test test_next_whole_check.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { placePart } from '../../../planner/part_geom.js';
import { stationsOf } from '../../../planner/read-program/whole_view.js';
import { leftNow } from '../../../planner/read-program/whole_now.js';
import { movesOf } from '../../helpers/moves_of.mjs';

const S = new URL('../../../', import.meta.url).href;
const { createWholeCheck, keysOf, STALE } = await import('../../../page/part/next_whole_check.js');
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [20, 0.25, '1/4 drill'], [21, 0.5, '1/2 drill'], [71, 0.5625, '[TSLOT H0.234 N0.25] 1/4 T-slot cutter'], [81, 0.75, '[TSLOT H0.3] 3/4 60-deg dovetail cutter']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_undercut.json', import.meta.url), 'utf8')), made = new Map();
/** the part, first with its bottom up when that is wanted: then the slot is the second holding's */
const partOf = (name, { under }) => (under ? { ...PARTS[name], setups: [{ name: 'bottom', face: '-Z', origin: 'corner' }] } : PARTS[name]);
/** a slotted part out of a block that is higher than it, so that it has to be turned */
function whole(name, { under, ...more } = {}) {
  const key = JSON.stringify([name, !!under, more]);
  if (!made.has(key)) { const p = partOf(name, { under }), b = placePart({ ...p, edges: [] }, p.setups[0], 'inch').bounds; made.set(key, makeWhole(p, { tools: TOOLS, partial: true, few: false, block: { min: [b.min[0], b.min[1], b.min[2] - 0.1], max: [b.max[0], b.max[1], b.max[2] + (under ? 0.1 : 0)] }, ...(under ? { begin: 'own' } : {}), ...more })); }
  return made.get(key);
}
function page(name, more = {}, edit = (l) => l, o = {}) {
  const w = whole(name, more);
  assert.ok(w.ok && w.holdings.length === 2, `${name}: ${w.errors} ${w.holdings.length}`);
  const gcode = edit(w.program.split('\n'), w).join('\n'), kept = JSON.parse(JSON.stringify(keptWhole(w).whole)), program = { gcode, by_hand: gcode !== w.program, result: { segments: movesOf(gcode) } }, stations = stationsOf(program, kept), asked = [];
  const c = createWholeCheck({ program: () => program, whole: () => kept, stations: () => stations, made: () => partOf(name, more), tools: () => TOOLS, len: (v) => `${v.toFixed(3)} in`, mm: () => false, table: () => 'inch', leftKeys: () => o.left || [], cuts: () => w.list.cuts, without: () => [], worker: async (q) => { asked.push(1); if (o.dead) throw new Error('no worker'); return leftNow(q); }, stage: { stations } });
  return { w, c, kept, asked, stations };
}
/** the T-slot cutter's moves of the program so much lower */
const lower = (d) => (lines) => { let on = false; return lines.map((l) => { const t = /^T(\d+) M6/.exec(l); if (t) on = t[1] === '71'; return on ? l.replace(/Z(-[\d.]+)/, (_q, z) => `Z${(Number(z) - d).toFixed(4)}`) : l; }); };
const FINE = { ok: true, text: 'All of it is made, in 2 holdings' };

test('what is planned is right in every holding, whichever of them cuts the slot', async () => {
  for (const [name, more] of [['t14', {}], ['t14', { under: true }], ['d60', {}]]) {
    const p = page(name, more), k = p.w.holdings.findIndex((h) => h.tools.some((t) => t > 70));
    assert.equal(k, more.under ? 1 : 0);
    const v = p.c.judge(FINE), rows = p.c.look().rows;
    assert.deepEqual([v.ok, v.text.replace(/\. T81's edges.*$/, '')], [true, `${FINE.text}, under the ledges of its ${name === 't14' ? 'T' : 'dovetail '}${name === 't14' ? '-slots' : 'slot'} too`], `${name}: ${v.text}`);
    assert.deepEqual(rows.map((r) => !!(r.under && r.under.slots)), [k === 0, k === 1], 'the slot belongs to the holding that has it on top');
    assert.deepEqual(await p.c.left(), { check: p.kept.check });
    assert.equal(p.asked.length, 0);
  }
});
test('too deep under the ledge: it is said with its holding, and the button goes there', () => {
  for (const more of [{}, { under: true }]) {
    const p = page('t14', more, lower(0.01)), v = p.c.judge(FINE);
    assert.equal(v.ok, false);
    assert.match(v.text, /^With its (top|bottom) up it cuts 0\.010 in too deep under the ledge of the T-slot/);
    assert.equal(typeof v.look, 'function');
    assert.match(p.c.judge({ ok: false, text: 'It cuts too deep', look: 7 }).text, /^It cuts too deep\. Besides, with its (top|bottom) up it cuts/);
  }
});
test('the slot is left out: so it was wanted, and that is what it says', () => {
  const key = whole('t14', { under: true }).list.cuts.find((c) => c.tool === 71).key;
  assert.match(key, /^\+Z /);
  const w = whole('t14', { under: true, over: { [key]: { skip: true } } });
  assert.ok(w.ok);
  assert.deepEqual([w.check.done, w.check.words], [false, 'The T-slot is not made: it is left out']);
  const p = page('t14', { under: true, over: { [key]: { skip: true } } }, undefined, { left: [key] }), v = p.c.judge(FINE);
  assert.deepEqual([v.ok, v.asked], [null, true]);
  assert.match(v.text, /^The T-slots are not made: you left them out/);
  assert.deepEqual([keysOf(['a', '-Z b'], { face: '-Z' }, '+Z'), keysOf(['a', '-Z b'], { face: '+Z' }, '+Z')], [['b'], ['a']]);
});
test('the G-code was changed by hand: what is left is worked out anew, once', async () => {
  // the last cut of the bottom goes on in the air
  const p = page('t14', {}, (l, w) => l.map((q, i) => (i > w.holdings[1].lines[0].change ? q.replace(/Z-?[\d.]+/, 'Z0.4') : q)));
  const got = await p.c.left();
  assert.deepEqual([p.w.check.done, got.anew, got.check.done], [true, true, false]);
  assert.match(got.check.words, /is left on it/);
  assert.equal(p.c.as(p.kept).check.words, got.check.words);
  await p.c.left();
  assert.equal(p.asked.length, 1);
  // and where that can't be done it is not said that all is made
  const q = page('t14', {}, (l) => [...l.slice(0, -2), 'G0 Z2', ...l.slice(-2)], { dead: true }), r = await q.c.left();
  assert.equal(r.stale, true);
  assert.deepEqual([q.c.as(q.kept).check.done, q.c.as(q.kept).check.words], [false, STALE]);
});
