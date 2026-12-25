// node --test tests/classic/older-page/test_status_logic.mjs : STATUS page pure helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { axisLimitSummary, formatCanSummary } from '../../../classic/older-page/status.js';

test('axisLimitSummary reports overtravel, near limit, unhomed, or OK', () => {
  assert.deepEqual(axisLimitSummary({ overtravel: true, near_limit: false, homed: true }), { text: 'OVERTRAVEL', cls: 'warn' });
  assert.deepEqual(axisLimitSummary({ overtravel: false, near_limit: true, homed: true }), { text: 'NEAR LIMIT', cls: 'amber' });
  assert.deepEqual(axisLimitSummary({ overtravel: false, near_limit: false, homed: false }), { text: 'UNHOMED', cls: 'amber' });
  assert.deepEqual(axisLimitSummary({ overtravel: false, near_limit: false, homed: true }), { text: 'OK', cls: 'ok' });
});

test('formatCanSummary formats unattached and active CAN bridges', () => {
  assert.match(formatCanSummary({ interface: 'none' }), /not attached/);
  assert.equal(
    formatCanSummary({ interface: 'can0', connected: true, rx_frames: 42, tx_frames: 7, nodes_present: [12, 13] }),
    'CAN can0: LINK UP · RX 42 / TX 7 · nodes 12,13',
  );
});
