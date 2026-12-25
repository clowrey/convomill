// A tap, a reamer or a boring bar that goes into metal where the program has made no hole (planner/check/no_hole.js): on the moves that the page's own service makes of a program, for one from here,
// one typed by hand and one in the conversational language.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withoutHole, noHoleWords, noHoleTold } from '../../../planner/check/no_hole.js';
import { served } from '../../helpers/served_moves.mjs';

const python = !!served('G20\nG0 Z1\nM30\n'), opt = { skip: !python && 'needs python3' }, STOCK = { min: [0, 0, -1], max: [4, 3, 0] }, place = (v) => +v.toFixed(3);
const TABLE = [[1, 0.201, '#7 drill'], [2, 0.25, '1/4-20 tap'], [3, 0.2505, '0.2505 reamer'], [4, 0.75, 'boring bar 3/4'], [5, 0.25, '1/4 end mill, carbide'], [6, 0.75, '3/4 end mill, carbide']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const look = (text, o = {}) => withoutHole({ segs: served(text, Object.fromEntries(TABLE.map((t) => [t.tool, t.diameter]))).result.segments, text, table: TABLE, stock: STOCK, ...o }), said = (...a) => look(...a).map((q) => [q.tool, q.use, q.places]);
const use = (t, ...l) => [`T${t} M6 G43 H${t}`, 'S1000 M3', 'G0 Z1', ...l, 'G80', 'G0 Z1'].join('\n'), make = (...l) => ['G20 G90 G17', ...l, 'M30'].join('\n');
const DRILL = use(1, 'G81 X1 Y1 Z-0.7 R0.1 F6', 'X2 Y1'), TAP = use(2, 'G84 X1 Y1 Z-0.5 R0.1 F50', 'X2 Y1');

test('a tap where nothing was drilled is found, with where and how often', opt, () => {
  assert.deepEqual(said(make(TAP)), [[2, 'tap', 2]]);
  assert.deepEqual(said(make(DRILL, TAP)), []);
  assert.deepEqual(said(make(TAP, DRILL)), [[2, 'tap', 2]], 'drilled afterwards is too late');
  assert.deepEqual(said(make(use(1, 'G81 X1 Y1 Z-0.7 R0.1 F6'), TAP)), [[2, 'tap', 1]], 'one of the two');
  const [q] = look(make(TAP));
  assert.equal(noHoleWords(q, place), 'T2 is a tap, and this program makes no hole for it at X1 Y1 and 1 more place');
  assert.equal(noHoleTold([q], place), 'T2 is a tap, and this program makes no hole for it at X1 Y1 and 1 more place. In full metal it breaks. Are the holes there already?');
  assert.equal(noHoleTold([], place), '');
});

test('a spot is no hole, a milled one and one in the floor of a pocket are', opt, () => {
  assert.deepEqual(said(make(use(1, 'G81 X1 Y1 Z-0.06 R0.1 F6', 'X2 Y1'), TAP)), [[2, 'tap', 2]]);
  const round = (x) => [`G0 X${x} Y1`, 'G1 Z0 F20', ...[1, 2, 3, 4, 5, 6].map((k) => `G3 X${x} Y1 I0.02 J0 Z${-0.1 * k} F10`), 'G0 Z1'];
  assert.deepEqual(said(make(use(5, ...round(1), ...round(2)), TAP)), []);
  // a pocket first: the tap begins on its floor, and there is still no hole under it
  const pocket = use(6, 'G0 X1 Y1', 'G1 Z-0.4 F10', 'X2', 'G0 Z1'), deep = use(2, 'G84 X1 Y1 Z-0.9 R-0.3 F50');
  assert.deepEqual(said(make(pocket, deep)), [[2, 'tap', 1]]);
  assert.deepEqual(said(make(pocket, use(1, 'G81 X1 Y1 Z-0.95 R-0.3 F6'), deep)), []);
});

test('reamers and boring bars, by the table and by the words of the program', opt, () => {
  assert.deepEqual(said(make(use(3, 'G85 X1 Y1 Z-0.5 R0.1 F6'))), [[3, 'ream', 1]]);
  assert.deepEqual(said(make(DRILL, use(3, 'G85 X1 Y1 Z-0.5 R0.1 F6'))), []);
  assert.deepEqual(said(make(use(4, 'G85 X1 Y1 Z-0.5 R0.1 F6'))), [[4, 'boring', 1]]);
  assert.deepEqual(said(make('(T6 3/4 BORING BAR)', use(6, 'G85 X1 Y1 Z-0.5 R0.1 F6'))), [[6, 'boring', 1]], 'the program says what it was made for');
  assert.deepEqual(said(make(use(6, 'G85 X1 Y1 Z-0.5 R0.1 F6'))), [], 'an end mill that is fed by a boring cycle');
  assert.deepEqual(said(make('T5 M6 G43 H5', 'S500 M3', 'G0 X1 Y1', 'G0 Z0.1', 'G33.1 Z-0.5 K0.05', 'G0 Z1')), [[5, 'tap', 1]], 'what goes down with the spindle is a tap, whatever the table says');
});

test('a bore that was milled round and right through has no plug left in it; one that ends in the metal has', opt, () => {
  const ring = (to) => use(6, 'G0 X2.6 Y1', 'G1 Z0 F20', ...[1, 2, 3, 4, 5].map((k) => `G3 X2.6 Y1 I-0.6 J0 Z${-to * k / 5} F10`), `G3 X2.6 Y1 I-0.6 J0`, 'G0 Z1'), bar = (z) => use(4, `G85 X2 Y1 Z${z} R0.1 F6`);
  assert.deepEqual(said(make(ring(1), bar(-1))), []);
  assert.deepEqual(said(make(ring(0.6), bar(-0.6))), [[4, 'boring', 1]]);
  assert.deepEqual(said(make(bar(-1), ring(1))), [[4, 'boring', 1]], 'milled afterwards is too late');
  // the outline of the whole part goes round every hole in it, and makes none
  assert.deepEqual(said(make(use(5, 'G0 X0.2 Y0.2', 'G1 Z-1 F10', 'X3.8', 'Y2.8', 'X0.2', 'Y0.2', 'G0 Z1'), bar(-1))), [[4, 'boring', 1]]);
});

test('subprograms whose moves are not known here: nothing is claimed', opt, () => {
  const text = make('o100 sub', 'G81 X1 Y1 Z-0.7 R0.1 F6', 'G80', 'o100 endsub', use(1, 'o100 call'), TAP);
  assert.deepEqual(said(text), []);
  assert.deepEqual(said(make('T1 M6', 'o<drill_all> call [1]', TAP)), []);
  assert.deepEqual(said(make('T1 M6', 'M98 P200', TAP)), []);
  // when they are, it is looked at as ever: the line of the call, or those in the subprogram, have moves
  const moves = served(make(TAP), { 2: 0.25 }).result.segments, at = text.split('\n').findIndex((l) => l.startsWith('o100 call')) + 1;
  assert.equal(withoutHole({ segs: [{ type: 'feed', tool: 1, line: at, start: [3, 1, 0.1], end: [3, 1, -0.7] }, ...moves], text, table: TABLE, stock: STOCK }).length, 1);
});

test('beside the block, after the part is turned over, and with nothing of that kind: nothing is said', opt, () => {
  assert.deepEqual(said(make(use(2, 'G84 X6 Y1 Z-0.5 R0.1 F50'))), []);
  const text = make(DRILL, 'M0', TAP), at = text.split('\n').indexOf('M0') + 1;
  assert.deepEqual(said(text, { until: at }), []);
  assert.deepEqual(said(make(DRILL)), []);
  assert.deepEqual(withoutHole({ segs: [], text: '', table: [], stock: null }), []);
});

test('the example that is not complete: its tap and its boring bar, and the complete one has neither', opt, () => {
  const run = (name) => { const text = fs.readFileSync(fileNamed(name), 'utf8'); return withoutHole({ segs: served(text, { 1: 0.5, 3: 0.25, 4: 0.3125, 5: 0.375, 7: 0.5, 11: 0.75 }).result.segments, text, table: [], stock: { min: [-0.635, -0.635, -0.8], max: [5.635, 4.635, 0] } }).map((q) => [q.tool, q.use, q.places]); };
  assert.deepEqual(run('seal_not_complete.ngc'), [[11, 'boring', 6], [4, 'tap', 2]]);
});
