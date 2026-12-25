// node --test tests/classic/older-page/test_ai_logic.mjs : AI page pure helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { aiStatusBadge, formatTurnActions } from '../../../classic/older-page/ai.js';

test('aiStatusBadge maps backend AI states cleanly', () => {
  assert.deepEqual(aiStatusBadge('IDLE'), { text: 'IDLE', cls: 'ok' });
  assert.deepEqual(aiStatusBadge('BUSY'), { text: 'THINKING', cls: 'amber' });
  assert.deepEqual(aiStatusBadge('REC'), { text: 'RECORDING', cls: 'bad' });
  assert.deepEqual(aiStatusBadge('LIVE'), { text: 'LIVE', cls: 'ok' });
});

test('formatTurnActions filters and normalizes tool call entries', () => {
  assert.deepEqual(
    formatTurnActions([
      { tool: 'insert_conversational_block', ok: true, message: 'Inserted N8' },
      { tool: 'bad_call', ok: false, message: 'Refused' },
      null,
    ]),
    [
      { tool: 'insert_conversational_block', ok: true, message: 'Inserted N8' },
      { tool: 'bad_call', ok: false, message: 'Refused' },
    ],
  );
});
