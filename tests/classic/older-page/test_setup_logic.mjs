// node --test tests/classic/older-page/test_setup_logic.mjs : SET UP page pure helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSetupCode, shouldResetSetupDraft, validateOffsetDraft } from '../../../classic/older-page/setup.js';

test('parseSetupCode recognizes TM, PI, SM, E1-E9 and rejects invalid', () => {
  assert.deepEqual(parseSetupCode('tm3'), { action: 'test_mode', value: 'TM3' });
  assert.deepEqual(parseSetupCode('PI1'), { action: 'prog_inhibit', value: 'PI1' });
  assert.deepEqual(parseSetupCode('sm0'), { action: 'units', value: 'inch' });
  assert.deepEqual(parseSetupCode('SM1'), { action: 'units', value: 'mm' });
  assert.deepEqual(parseSetupCode('E5'), { action: 'select_wcs', value: 5 });
  assert.deepEqual(parseSetupCode('2'), { action: 'select_wcs', value: 2 });
  assert.match(parseSetupCode('TM9').error, /Unknown setup code/);
  assert.match(parseSetupCode('').error, /Enter a setup code/);
});

test('validateOffsetDraft validates partial coordinates cleanly', () => {
  assert.deepEqual(validateOffsetDraft({ x: '1.5', y: '', z: '-0.25' }), {
    ok: true, errors: [], fieldErrors: {}, values: { x: 1.5, z: -0.25 },
  });
  assert.equal(validateOffsetDraft({ x: '', y: '', z: '' }).ok, false);
  const bad = validateOffsetDraft({ x: 'abc', y: '0', z: '' });
  assert.equal(bad.ok, false);
  assert.equal(bad.fieldErrors.x, true);
});

test('shouldResetSetupDraft resets uninitialized first load and preserves real operator edits', () => {
  // First snapshot before initialization must always reset draft to base values
  assert.equal(shouldResetSetupDraft(false, { x: '', y: '', z: '' }, { x: '0', y: '0', z: '0' }), true);
  assert.equal(shouldResetSetupDraft(false, { x: '', y: '', z: '' }, null), true);
  // Clean draft after initialization resets to keep in sync with updated backend state
  assert.equal(shouldResetSetupDraft(true, { x: '0', y: '0', z: '0' }, { x: '0', y: '0', z: '0' }), true);
  // Dirty draft with an operator edit is preserved
  assert.equal(shouldResetSetupDraft(true, { x: '1.25', y: '0', z: '0' }, { x: '0', y: '0', z: '0' }), false);
});
