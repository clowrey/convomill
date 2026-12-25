// node --test tests/page/program/test_editor_parse.mjs : the editor's CODE line parser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCode, formatCode } from '../../../page/program/editor.js';

const SPECS = {
  0: { title: 'POSITION', fields: 'P X Y Z V D F G C W O K Q L'.split(' ').map((letter) => ({ letter })) },
  3: { title: 'FRAME MILL', fields: 'X Y Z W O R D C G K J L P F V'.split(' ').map((letter) => ({ letter })) },
  4: { title: 'CIRCLE MILL', fields: 'X Y Z W O R A D C G K J L P F V'.split(' ').map((letter) => ({ letter })) },
  C: { title: 'CAVITY MILL', fields: 'G T X Y Z R D I J L K F W'.split(' ').map((letter) => ({ letter })) },
  T: { title: 'TEXT', fields: [{ letter: 'T' }] },
  X: { title: 'EXTENDED CYCLE', fields: 'G X Y Z T R W L H I J C A S N M D K P U V E F Q B'.split(' ').map((letter) => ({ letter })) },
};
const CYCLES = {
  5: { g: 5, name: 'ROUNDED SLOT', fields: 'X Y L H Z R W A K P U F Q B D'.split(' ').map((letter) => ({ letter })) },
  13: { g: 13, name: 'HELIX BORE', fields: 'X Y L Z R W K U F Q B D'.split(' ').map((letter) => ({ letter })) },
};
const specOf = (id) => SPECS[id];
const cycleOf = (g) => CYCLES[g] || null;

test('event code forms', () => {
  assert.deepEqual(parseCode('3 X2 Y1.5 Z-.1', '0', specOf), { event_id: '3', fields: { X: '2', Y: '1.5', Z: '-.1' } });
  assert.deepEqual(parseCode('3X2Y1.5', '0', specOf), { event_id: '3', fields: { X: '2', Y: '1.5' } });
  assert.deepEqual(parseCode('N5(3)X2.Y1.5Z-0.1W0.1$', '0', specOf), { event_id: '3', fields: { X: '2.', Y: '1.5', Z: '-0.1', W: '0.1' } });
  assert.deepEqual(parseCode('<4> x1 y.75 r.3 z-.1', '0', specOf).fields, { X: '1', Y: '.75', R: '.3', Z: '-.1' });
});

test('letter event codes need a space or brackets; otherwise the letter is a word', () => {
  assert.equal(parseCode('C X0 Y0 L-.25 R.5', '0', specOf).event_id, 'C');
  assert.deepEqual(parseCode('C1 X2', '0', specOf), { event_id: '0', fields: { C: '1', X: '2' } });
  assert.deepEqual(parseCode('(T)CONVOMILL DEMO', '0', specOf), { event_id: 'T', fields: { T: 'CONVOMILL DEMO' } });
});

test('no event code keeps the current type', () => {
  assert.deepEqual(parseCode('X1 Y2', '3', specOf), { event_id: '3', fields: { X: '1', Y: '2' } });
});

test('errors name the problem', () => {
  assert.match(parseCode('3 Q5', '0', specOf).error, /Q is not a word of FRAME MILL/);
  assert.match(parseCode('3 X1 Y', '0', specOf).error, /Can't read "Y"/);
  assert.match(parseCode('Z9', '9', specOf).error, /Start with the event type/);
});

test('format follows the event word order and round-trips', () => {
  const s = formatCode('3', { Z: '-.1', X: '2', Y: '1.5' }, SPECS[3]);
  assert.equal(s, '(3) X2 Y1.5 Z-.1');
  assert.deepEqual(parseCode(s, '0', specOf), { event_id: '3', fields: { X: '2', Y: '1.5', Z: '-.1' } });
});

test('extended cycles parse with G word, bracket shorthand, or bad/missing G fallback', () => {
  assert.deepEqual(parseCode('X G5 X1 Y2 L2 H.5 Z-.25', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '1', Y: '2', L: '2', H: '.5', Z: '-.25' },
  });
  assert.deepEqual(parseCode('(X5) X1 Y2 Z-.25', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '1', Y: '2', Z: '-.25' },
  });
  assert.match(parseCode('X G13 H.5 Z-.25', '0', specOf, cycleOf).error, /H is not a word of X13 HELIX BORE/);
  assert.deepEqual(parseCode('X Z-.25', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { Z: '-.25' },
  });
  assert.deepEqual(parseCode('X G99 Z-.25', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '99', Z: '-.25' },
  });
  assert.equal(formatCode('X', { Z: '-.25', G: '13', X: '1' }, CYCLES[13]), '(X) G13 X1 Z-.25');
});

test('extended cycle shorthand X5, (X 5), (X)G5, (X) G5, X G5 keeps subsequent X coordinate', () => {
  assert.deepEqual(parseCode('X5 X2.0 Y1.0', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '2.0', Y: '1.0' },
  });
  assert.deepEqual(parseCode('X5 X2.0 Y1.0', '3', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '2.0', Y: '1.0' },
  });
  assert.deepEqual(parseCode('X5 L2 H.5 Z-.25', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', L: '2', H: '.5', Z: '-.25' },
  });
  assert.deepEqual(parseCode('(X 5) X2.0 Y1.0', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '2.0', Y: '1.0' },
  });
  assert.deepEqual(parseCode('(X)G5 X2.0 Y1.0', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '2.0', Y: '1.0' },
  });
  assert.deepEqual(parseCode('(X) G5 X2.0 Y1.0', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '2.0', Y: '1.0' },
  });
  assert.deepEqual(parseCode('(XG5) X2.0', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '2.0' },
  });
  assert.deepEqual(parseCode('/N10 X G5 X2.0 Y1.0$', '0', specOf, cycleOf), {
    event_id: 'X',
    fields: { G: '5', X: '2.0', Y: '1.0' },
  });
  assert.deepEqual(parseCode('X1.5 Y2.0', 'X', specOf, cycleOf), {
    event_id: 'X',
    fields: { X: '1.5', Y: '2.0' },
  });
});
