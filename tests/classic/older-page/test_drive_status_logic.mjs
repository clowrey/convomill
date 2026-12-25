// node --test tests/classic/older-page/test_drive_status_logic.mjs : the SERVO DRIVES card's text helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { busSummary, driveStateSummary, driveAlarmText, driveTorqueText, driveFerrText } from '../../../classic/older-page/status.js';

test('busSummary: in OP, not in OP with the drive count, no link, nothing for demo', () => {
  assert.deepEqual(busSummary({ mode: 'ok', bus: { all_op: true, link_up: true, slaves_responding: 3, expected: 3 } }),
    { text: 'BUS IN OP · 3/3 DRIVES', cls: 'ok' });
  assert.deepEqual(busSummary({ mode: 'ok', bus: { all_op: false, link_up: true, slaves_responding: 2, expected: 3 } }),
    { text: 'BUS NOT IN OP · 2/3 DRIVES', cls: 'bad' });
  assert.deepEqual(busSummary({ mode: 'ok', bus: { all_op: false, link_up: false, slaves_responding: 0, expected: 3 } }),
    { text: 'BUS: NO LINK', cls: 'bad' });
  assert.deepEqual(busSummary({ mode: 'demo', note: 'no drives (demo)' }), { text: '', cls: '' });
});

test('driveStateSummary: offline and fault come before enabled', () => {
  assert.equal(driveStateSummary({ online: false, enabled: false }).text, 'OFFLINE');
  assert.equal(driveStateSummary({ online: true, op: true, state: 7 }).text, 'FAULT');
  assert.equal(driveStateSummary({ online: true, op: false, state: 1 }).text, 'NOT IN OP');
  assert.deepEqual(driveStateSummary({ online: true, op: true, state: 4, enabled: true }), { text: 'ENABLED', cls: 'ok' });
  assert.deepEqual(driveStateSummary({ online: true, op: true, state: 2, enabled: false }), { text: 'OFF', cls: 'amber' });
});

test('driveAlarmText: present code, then the last failed POWER, then no alarm', () => {
  const al13 = { text: 'AL013 Emergency stop', hex: '5441h', al: 'AL013', candidates: ['AL013'] };
  assert.equal(driveAlarmText({ error: al13 }), 'AL013 Emergency stop (5441h)');
  assert.equal(driveAlarmText({ error: null, last_power: { kind: 'did_not_enable', error: al13 } }),
    'did not enable at the last POWER: AL013 Emergency stop (5441h)');
  assert.equal(driveAlarmText({ error: null, last_power: { kind: 'did_not_enable', error: null } }),
    'did not enable at the last POWER: no error code');
  assert.match(driveAlarmText({ error: null, state: 7 }), /read the AL number on the drive display/);
  assert.equal(driveAlarmText({ error: null, state: 4 }), 'no alarm');
  assert.equal(driveAlarmText({ error: null, state: 1, neg_limit: true }), 'no alarm · NEG LIMIT INPUT');
});

test('torque and following error show -- for a value that could not be read', () => {
  assert.equal(driveTorqueText({ torque_pct: 12.4, torque_peak_pct: 87 }), '12 % · peak 87 %');
  assert.equal(driveTorqueText({ torque_pct: null, torque_peak_pct: null }), '-- % · peak -- %');
  assert.equal(driveFerrText({ ferr_drive: 0.00025, ferr_peak: 0.0012, ferr: 0.0002, ferr_lim: 0.02 }),
    '0.0003 · peak 0.0012 · LCNC 0.0002 / 0.020');
});
