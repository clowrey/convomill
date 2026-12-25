// node --test tests/classic/older-page/test_mdi_logic.mjs : MDI page pure helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMdiReadyBadge, formatModalCodes, isConvoMillInput, normalizeMdiText } from '../../../classic/older-page/mdi.js';

test('isConvoMillInput detects shorthand digits and bracketed events', () => {
  assert.equal(isConvoMillInput('0 X1 Y2'), true);
  assert.equal(isConvoMillInput('(3) X2 Y1 Z-.1'), true);
  assert.equal(isConvoMillInput('N5(9) M3 S2000'), true);
  assert.equal(isConvoMillInput('G0 X1 Y2'), false);
  assert.equal(isConvoMillInput('M3 S2000'), false);
  assert.equal(isConvoMillInput(''), false);
});

test('normalizeMdiText converts shorthand digits and strips trailing $', () => {
  assert.equal(normalizeMdiText('0 x1 y2$'), '(0) X1 Y2');
  assert.equal(normalizeMdiText('(9) m3 s2000$'), '(9) M3 S2000');
  assert.equal(normalizeMdiText('g0 x1.5'), 'G0 X1.5');
});

test('formatModalCodes keeps unique modals and appends tool', () => {
  assert.deepEqual(
    formatModalCodes(['G0', 'G17', 'G54', 'G20', 'G90'], 'inch', 'G54', 3),
    ['G0', 'G17', 'G54', 'G20', 'G90', 'T3'],
  );
  assert.deepEqual(formatModalCodes([], 'mm', 'G55', 0), ['G55', 'G21']);
});

test('Extended cycle (X) and classic ConvoMill forms in MDI', () => {
  for (const dp of [
    '(X5) X1 Y2 Z-.25',
    '(X 5) X1 Y2',
    '(X)G5 X1 Y2 Z-.25',
    '(X) G5 X1 Y2 Z-.25',
    'X G5 X1 Y2 Z-.25',
    'X5 X2.0 Y1.0 Z-.25',
    'X5 L2 H.5 Z-.25',
    'C R.5 L2 I.1',
    'S P1',
    'R C45',
    'E G0 X1',
  ]) {
    assert.equal(isConvoMillInput(dp), true, dp);
  }
  for (const ngc of ['G0 X5', 'X5', 'X5 M6', 'S2000', 'T3 M6 G43 H3']) {
    assert.equal(isConvoMillInput(ngc), false, ngc);
  }
  assert.equal(normalizeMdiText('(X5) x1 y2$'), '(X)G5 X1 Y2');
  assert.equal(normalizeMdiText('(X 5) x1 z-.2'), '(X)G5 X1 Z-.2');
  assert.equal(normalizeMdiText('(X) G5 x1 y2'), '(X)G5 X1 Y2');
  assert.equal(normalizeMdiText('X G5 x1 y2'), '(X)G5 X1 Y2');
  assert.equal(normalizeMdiText('X5 x2.0 l1.5 z-.2$'), '(X)G5 X2.0 L1.5 Z-.2');
  assert.equal(normalizeMdiText('c r.5 l2 i.1$'), '(C) R.5 L2 I.1');
});

test('formatMdiReadyBadge maps idle pre-enable states to concise calm amber badges', () => {
  assert.deepEqual(formatMdiReadyBadge({ can_run: true }), { text: 'READY', cls: 'pill ok', title: '' });
  const estop = formatMdiReadyBadge({ can_run: false, block_reason: 'E-STOP is active — release E-STOP and click POWER' });
  assert.equal(estop.text, 'E-STOP');
  assert.equal(estop.cls, 'pill amber');
  assert.match(estop.title, /E-STOP/);
  assert.equal(formatMdiReadyBadge({ can_run: false, block_reason: 'Machine power is OFF — click POWER first' }).text, 'POWER OFF');
  assert.equal(formatMdiReadyBadge({ can_run: false, block_reason: 'Axes not homed (X, Y, Z) — click HOME first' }).text, 'NOT HOMED');
});
