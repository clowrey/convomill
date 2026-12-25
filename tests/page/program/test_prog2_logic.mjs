import test from 'node:test';
import assert from 'node:assert/strict';
import { seqBetween, lineSeq, neighbourSeqs, describeLine, tidyLine, wordRange, normText, keepBlankLines, blockingErrors } from '../../../page/program/prog2.js';

const EVENTS = [
  { id: '0', title: 'POSITION', fields: ['X', 'Y', 'Z', 'F', 'G', 'W', 'K', 'P'].map((letter) => ({ letter, desc: '' })), required: [] },
  { id: '3', title: 'FRAME MILL', fields: ['X', 'Y', 'Z', 'W', 'R', 'D', 'C', 'K', 'P', 'F'].map((letter) => ({ letter, desc: '' })), required: ['X', 'Y', 'Z', 'W', 'R'] },
  { id: '9', title: 'M FUNCTIONS', fields: ['M', 'S', 'T', 'E'].map((letter) => ({ letter, desc: '' })), required: [] },
  { id: 'T', title: 'TEXT', fields: [{ letter: 'T', desc: '' }], required: [] },
];
const specOf = (id) => EVENTS.find((e) => e.id === id) || null;
const cycleOf = () => null;

test('seqBetween gives the next whole number, or the midpoint when there is no room', () => {
  assert.equal(seqBetween(null, null), '1');
  assert.equal(seqBetween(10, null), '11');
  assert.equal(seqBetween(10, 20), '11');
  assert.equal(seqBetween(10, 11), '10.5');
  assert.equal(seqBetween(null, 1), '0.5');
  assert.equal(seqBetween(10.5, 11), '10.75');
});

test('line numbers and their neighbours', () => {
  const ls = ['(P1)', 'N10(0)X0Y0$', '', '3 X1', 'N20(9)M30$'];
  assert.equal(lineSeq(ls[1]), 10);
  assert.equal(lineSeq(ls[3]), null);
  assert.deepEqual(neighbourSeqs(ls, 3), [10, 20]);
});

test('Enter tidies a line typed short, as on the control', () => {
  const ls = ['(P1)', 'N10(0)X0Y0Z.5$', '3 x2 y1.5 z-.1 w.1 r.25 f12', 'N20(9)M30$'];
  assert.deepEqual(tidyLine(ls, 2, specOf, cycleOf), { text: 'N11(3)X2Y1.5Z-.1W.1R.25F12$' });
  ls[2] = 'n15 9 m3 s1200 t2';
  assert.deepEqual(tidyLine(ls, 2, specOf, cycleOf), { text: 'N15(9)M3S1200T2$' });
  ls[2] = 'T NEW PART';
  assert.deepEqual(tidyLine(ls, 2, specOf, cycleOf), { text: 'N11(T)NEW PART$' });
});

test('a full line gets only what it lacks: N, $ and upper case', () => {
  const ls = ['(P1)', 'N10(0)X0Y0$', '(0)x1y1', 'N11(0)X2Y2$'];
  assert.deepEqual(tidyLine(ls, 2, specOf, cycleOf), { text: 'N10.5(0)X1Y1$' });
  ls[2] = 'N10.2(0)X1Y1$';
  assert.deepEqual(tidyLine(ls, 2, specOf, cycleOf), { text: 'N10.2(0)X1Y1$' });
});

test('EIA lines, the name, END and unreadable lines', () => {
  const ls = ['(bracket)', 'g01 x1. y1.', 'end', 'hello there', '7 X1'];
  assert.equal(describeLine(ls, 0, specOf, cycleOf).kind, 'name');
  assert.deepEqual(tidyLine(ls, 0, specOf, cycleOf), { text: '(BRACKET)' });
  assert.deepEqual(tidyLine(ls, 1, specOf, cycleOf), { text: 'G01 X1. Y1.' });
  assert.equal(describeLine(ls, 1, specOf, cycleOf).kind, 'eia');
  assert.deepEqual(tidyLine(ls, 2, specOf, cycleOf), { text: 'END' });
  const bad = tidyLine(ls, 3, specOf, cycleOf);
  assert.equal(bad.text, 'HELLO THERE');
  assert.ok(bad.error);
  assert.equal(describeLine(ls, 4, specOf, cycleOf).kind, 'bad');     // 7 is not an event here
});

test('describeLine reads the words of a full or a short line', () => {
  const ls = ['N5(3)X2.Y1.5Z-0.1W0.1R0.25F12.$', '3 X2 Y1.5'];
  const a = describeLine(ls, 0, specOf, cycleOf);
  assert.equal(a.eid, '3');
  assert.equal(a.seq, '5');
  assert.deepEqual(a.fields, { X: '2.', Y: '1.5', Z: '-0.1', W: '0.1', R: '0.25', F: '12.' });
  const b = describeLine(ls, 1, specOf, cycleOf);
  assert.equal(b.short, true);
  assert.deepEqual(b.fields, { X: '2', Y: '1.5' });
});

test('wordRange finds a value after the event tag', () => {
  assert.deepEqual(wordRange('N5(3)X2.Y1.5Z-0.1$', 'Y'), [9, 12]);
  assert.deepEqual(wordRange('N5(3)X2.Y1.5Z-0.1$', 'Z'), [13, 17]);
  assert.equal(wordRange('N5(3)X2.$', 'R'), null);
  assert.deepEqual(wordRange('3 X2 Y1.5', 'X'), [3, 4]);
});

test('a blank line or outer spaces are not a change to the program', () => {
  assert.equal(normText('(P1)\nN10(0)X0$\n\n  N20(9)M30$  \n'), normText('(P1)\nN10(0)X0$\nN20(9)M30$'));
  assert.notEqual(normText('(P1)\nN10(0)X0$'), normText('(P1)\nN10(0)X1$'));
});

test('after a change goes in, the blank line the cursor is on stays where it was', () => {
  const sent = '(P1)\nN10(0)X0$\nN11(3)X2Y1.5Z-.1W.1R.25F12$\n\nEND';
  const prog = '(P1)\nN10(0)X0.$\nN11(3)X2.Y1.5Z-0.1W0.1R0.25F12.$\nEND';
  assert.equal(keepBlankLines(sent, prog), '(P1)\nN10(0)X0.$\nN11(3)X2.Y1.5Z-0.1W0.1R0.25F12.$\n\nEND');
  // the program adds END: it comes last
  assert.equal(keepBlankLines('(P1)\nN10(0)X0$\n', '(P1)\nN10(0)X0.$\nEND'), '(P1)\nN10(0)X0.$\n\nEND');
});

test('only errors on new or changed lines keep the text out of the program', () => {
  const base = '(P1)\nN10(0)X0$\nN20(3)X1$\nEND';
  const lines = ['(P1)', 'N10(0)X0$', 'N20(3)X1$', 'N21(3)X2$', 'END'];
  const msgs = [
    { line: 3, level: 'error', text: 'Z is needed' },     // the program had it already
    { line: 4, level: 'error', text: 'Z is needed' },     // the new line
    { line: 4, level: 'warning', text: 'slow' },
    { line: null, level: 'error', text: 'no tool' },
  ];
  assert.deepEqual(blockingErrors(msgs, lines, base).map((m) => m.line), [4]);
  assert.deepEqual(blockingErrors(msgs.slice(0, 1), lines, base), []);
});
