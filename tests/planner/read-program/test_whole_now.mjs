// A program for a whole part as its moves are now (planner/read-program/whole_now.js): the piece that goes in at each turn, what is left at the end, and what runs into the vise. Held
// against the plan's own numbers, which are worked out in another way: node --test test_whole_now.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { stationsOf } from '../../../planner/read-program/whole_view.js';
import { pieceIn } from '../../../planner/holding/part_hold.js';
import { placesOf } from '../../../planner/several-parts/part_copies.js';
import { findPiece, heightsOfPiece } from '../../../planner/touch-probe/find_piece.js';
import { walk } from '../../helpers/tip_walk.mjs';
import { movesOf } from '../../helpers/moves_of.mjs';
import * as N from '../../../planner/read-program/whole_now.js';

const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'], [28, 0.25, '[DRILL 118] 1/4'], [29, 0.3125, '[DRILL 118] 5/16'], [31, 0.375, '[DRILL 118] 3/8'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const PARTS = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url), 'utf8')), kept = new Map();
/** a part's program with its moves, as the page has them */
function open(name, more = {}, edit = (t) => t) {
  const key = JSON.stringify([name, more]);
  if (!kept.has(key)) { const { block: _b, ...o } = PARTS[name].options || {}; kept.set(key, makeWhole(PARTS[name].part, { ...(more.copies && more.copies.way === 'plate' ? o : PARTS[name].options), tools: TOOLS, partial: true, few: false, ...more })); }
  const w = kept.get(key), program = edit(w.program), segments = movesOf(program), whole = JSON.parse(JSON.stringify(keptWhole(w).whole));
  return { w, whole, segments, stations: stationsOf({ gcode: program, result: { segments } }, whole), res: PARTS[name].part, tools: TOOLS, cuts: w.list.cuts };
}
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('the piece that goes in at each turn is what the holdings before it have left', () => {
  for (const name of ['under_and_front', 'crossing']) {
    const p = open(name), setups = p.whole.holdings.map(N.setupOf), all = { ...p.res, setups };
    p.stations.forEach((s, k) => {
      const now = N.pieceAt(p.stations, k, p.segments, TOOLS, all), plan = pieceIn(all, setups[0], p.w.block, p.w.cutBy.slice(0, p.w.holdings[k].before).map((m) => ({ ...m, setup: setups[m.holding - 1] })), setups[k]);
      let other = 0, metal = 0;
      for (let i = 0; i < 3000; i++) { const q = [0, 1, 2].map((a) => now.min[a] + (0.002 + 0.996 * rnd()) * (now.max[a] - now.min[a])); if (now.solid(...q)) metal += 1; if (now.solid(...q) !== plan.solid(...q)) other += 1; }
      assert.ok(other < 30 && metal > 500 && (k ? metal < 2990 : metal === 3000), `${name} ${k + 1}: ${other} of 3000 places are something else, ${metal} are metal`);
    });
  }
});
test('the probe finds its way to it, beside jaws and past the pieces in the other vises', () => {
  for (const more of [{}, { copies: { way: 'vises', nx: 2, ny: 1, stepX: 8 } }]) {
    const p = open('under_and_front', more), all = N.partIn(p.res, p.whole), tip = { d: 0.118, stem: 1 };
    p.stations.forEach((_s, k) => {
      const { piece, o } = N.pieceToFind(p.stations, k, p.segments, TOOLS, all), plan = findPiece(piece, { ...o, tip });
      assert.ok(!plan.why, `${k + 1}: ${plan.why}`);
      assert.deepEqual(walk(heightsOfPiece(piece), tip, plan, plan.items), [], `holding ${k + 1}`);
      assert.deepEqual(o.boxes.length, more.copies ? 5 : 2);
      // a side it touches is where the plan says that the piece touches the vise
      const { at, flat } = p.whole.holdings[k].how.touch, x = plan.items.find((q) => q.id === 'x' && q.side === 'left');
      if (x && flat[0]) assert.ok(Math.abs(x.touches[0].to - at[0]) < 0.13, `${x.touches[0].to} is not ${at[0]}`);
    });
  }
});
test('a plate that is turned over: what goes in is all of it, with every part cut from above', () => {
  const p = open('under_and_front', { copies: { way: 'plate', nx: 2, ny: 2, count: 3 } }), two = p.stations[1], piece = N.pieceAt(p.stations, 1, p.segments, TOOLS), size = [0, 1].map((a) => piece.max[a] - piece.min[a]);
  assert.ok(two.h.copies && size.every((v, a) => Math.abs(v - (two.h.block.max[a] - two.h.block.min[a])) < 1e-9));
  // round each of the three it is cut through but for its tabs, beside the fourth place it is not
  const low = piece.min[2] + 0.05, air = (x0, x1, y0, y1) => { let n = 0; for (let i = 0; i < 4000; i++) if (!piece.solid(x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), low)) n += 1; return n / 4000; }, [dx, dy] = [two.h.copies.stepX, two.h.copies.stepY], [cx, cy] = [0, 1].map((a) => (piece.min[a] + piece.max[a]) / 2);
  const quarters = [[cx - dx, cx, cy - dy, cy], [cx, cx + dx, cy - dy, cy], [cx - dx, cx, cy, cy + dy], [cx, cx + dx, cy, cy + dy]].map(([a, b, c, d]) => air(Math.max(a, piece.min[0]), Math.min(b, piece.max[0]), Math.max(c, piece.min[1]), Math.min(d, piece.max[1])));
  // (at the fourth only the slots of its neighbours)
  assert.deepEqual([quarters.filter((q) => q > 0.35).length, quarters.filter((q) => q < 0.25).length], [3, 1], quarters.map((q) => q.toFixed(3)).join());
});
test('what is left at the end, worked out from the moves: as the plan has it, also with several', () => {
  for (const [name, more] of [['under_and_front', {}], ['under_and_front', { without: ['-Z'] }], ['crossing', {}], ['slant_hole', {}], ['under_and_front', { copies: { way: 'vises', nx: 2, ny: 1, stepX: 8 } }], ['under_and_front', { copies: { way: 'vises', nx: 2, ny: 1, wcs: true } }], ['under_and_front', { copies: { way: 'plate', nx: 2, ny: 2, count: 3 } }]]) {
    const p = open(name, more), now = N.leftNow({ ...p, without: more.without });
    const plain = (t) => t.replace(/-?\d+\.\d+/g, 'n');
    assert.deepEqual([now.done, plain(now.words), now.into || 0], [p.w.check.done, plain(p.w.check.words), 0], `${name} ${JSON.stringify(more)}`);
    assert.deepEqual(N.intoVise(p.stations, p.segments, TOOLS), [], `${name}: nothing runs into the vise`);
  }
});
test('somebody edits the G-code: a cut that is taken out is missed, one that goes into the jaws is found', () => {
  // the bottom's first tool does nothing any more
  const less = open('under_and_front', {}, (t) => { const l = t.split('\n'), from = l.findIndex((q) => /^\(HOLDING 2/.test(q)), a = l.findIndex((q, i) => i > from && /^T\d+ M6/.test(q)), end = l.findIndex((q, i) => i > from + 1 && /^\(HOLDING 3/.test(q)); return l.map((q, i) => (i > a + 3 && i < end - 3 ? q.replace(/Z-[\d.]+/, 'Z0.2') : q)).join('\n'); }), now = N.leftNow(less);
  assert.deepEqual([less.w.check.done, now.done], [true, false]);
  assert.match(now.words, /is left/);
  // and one cut of the first holding goes on into the back jaw, below its top
  const into = open('under_and_front', {}, (t) => { const l = t.split('\n'), i = l.findIndex((q) => /^\(HOLDING 2/.test(q)); l.splice(i - 4, 0, 'G0 X1 Y3', 'G1 Z-1.08 F10', 'G1 Y2.2', 'G0 Z1'); return l.join('\n'); }), hit = N.intoVise(into.stations, into.segments, TOOLS);
  assert.deepEqual(hit.map((q) => [q.k, q.what]), [[0, 'jaws']]);
  assert.ok(hit[0].deep > 0.1);
});
test('several in vises: every piece touches its own vise at the same place in every holding, whether the vises have a zero each or stand a typed distance apart', () => {
  for (const copies of [{ way: 'vises', nx: 2, ny: 1, wcs: true }, { way: 'vises', nx: 2, ny: 1, stepX: 8 }, { way: 'vises', nx: 1, ny: 2, stepY: 9 }]) {
    const p = open('under_and_front', { copies }), own = [[0, 0, 0], [7.3, -0.4, 0.02]], zeros = new Map(), touch = [];             // (own: where the zeros of the first holding were set)
    for (const h of p.whole.holdings) {
      const places = placesOf(h.copies);
      h.zero.all.forEach((name, v) => { if (h.n < 2) { zeros.set(name, own[v]); return; } const m = new RegExp(`\\(ZERO ${name} IS (G5\\d) X(\\S+) Y(\\S+) Z(\\S+)\\)`).exec(p.w.program); zeros.set(name, zeros.get(m[1]).map((q, a) => q + Number(m[a + 2]))); });
      assert.equal(h.zero.all.length, copies.wcs ? 2 : 1);
      touch.push([0, 1].map((v) => { const z = zeros.get(copies.wcs ? h.zero.all[v] : h.zero.all[0]), d = copies.wcs ? [0, 0] : places[v], higher = h.how.parallels - p.whole.holdings[0].how.parallels; return h.how.touch.at.map((c, a) => c + z[a] + (d[a] || 0) - (a === 2 ? higher : 0)); }));
    }
    for (const t of touch.slice(1)) t.forEach((at, v) => at.forEach((c, a) => assert.ok(Math.abs(c - touch[0][v][a]) < 2e-4, `vise ${v + 1}: ${at} is not ${touch[0][v]}`)));
    // while the pieces are turned the tool waits beyond the last of them
    const last = Math.max(...placesOf(p.whole.holdings[0].copies).map((q) => q[0])) + p.whole.holdings[0].box.max[0], l = p.w.program.split('\n'), i = l.indexOf('M0');
    assert.ok(Math.abs(Number(/^G0 X(\S+)/.exec(l.slice(0, i).reverse().find((q) => /^G0 X/.test(q)))[1]) - last) < 1e-3);
  }
});
test('in vises a typed distance apart every move belongs to the piece it cuts', () => {
  const p = open('under_and_front', { copies: { way: 'vises', nx: 2, ny: 1, stepX: 8 } });
  for (const s of p.stations) {
    const [one, two] = N.byPlace(s, p.segments), cut = (q) => q.segments.filter((m) => m.type === 'feed' && m.end[2] < 0);
    assert.deepEqual(two.place, placesOf(s.h.copies)[1]);
    assert.ok(cut(one).length > 3 && cut(one).length === cut(two).length, `${cut(one).length} and ${cut(two).length}`);
    assert.deepEqual(N.unlike(p.stations, p.segments), []);
    cut(one).forEach((m, i) => assert.ok(Math.abs(cut(two)[i].end[0] - m.end[0] - 8) < 1e-3 && Math.abs(cut(two)[i].end[1] - m.end[1]) < 1e-3));
  }
  // one that is cut otherwise by hand is found
  let n = 0;
  const other = open('under_and_front', { copies: { way: 'vises', nx: 2, ny: 1, stepX: 8 } }, (t) => t.split('\n').map((q) => (/^G[01] X(8|9|10)\.\d+/.test(q) && (n += 1) === 5 ? q.replace(/X([\d.]+)/, (_q, x) => `X${Number(x) + 0.02}`) : q)).join('\n'));
  assert.deepEqual(N.unlike(other.stations, other.segments).map((q) => [q.k, q.n]), [[0, 2]]);
});

test('a countersink that only goes straight down leaves its cone', () => {
  const move = (type, a, b) => ({ type, tool: 22, start: [0, 0, a], end: [0, 0, b] });
  const { w, h, z } = N.heightsOf([move('rapid', 1, 0.1), move('feed', 0.1, -0.15), move('rapid', -0.15, 1)], TOOLS, { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0] }, 101);
  const at = (i) => z[Math.floor(h / 2) * w + i];
  assert.ok(Math.abs(at(50) + 0.15) < 0.01 && Math.abs(at(60) + 0.05) < 0.012 && at(80) === 0, [at(50), at(60), at(80)].join());
});
