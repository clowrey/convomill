// The parts of a STEP file with several (page/new-part/next_bodies.js), and how a program says which one it is of
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyRows, bodySaid, bodySize } from '../../../page/new-part/next_bodies.js';
import { stepScript } from '../../../planner/read-files/step_design.js';

const BODIES = [{ n: 1, count: 1, name: 'Base plate', size: [80, 50, 10] }, { n: 2, count: 1, name: '', size: [80, 50, 8.25] }, { n: 3, count: 3, name: 'Post', size: [12, 12, 40] }];

test('a script says which body of its file it is of', () => {
  assert.equal(bodySaid(stepScript({ name: 'a.step' })), 1);
  assert.equal(bodySaid(stepScript({ name: 'a.step', up: '-Y', turn: 90, body: 3, size: '25.4' })), 3);
  assert.match(stepScript({ name: 'a.step', turn: 90, body: 3 }), /^part = step\(turn=90, body=3\) /m);
  assert.equal(bodySaid('part = Box(1, 1, 1)'), 1);
});

test('the list: which one is loaded, which have a program, which are missing', () => {
  const step = (name, body, mtime, more = {}) => ({ name, mtime, origin: { step: 'Stand.STEP', ...(body ? { body } : {}), ...more } });
  const rows = bodyRows({ bodies: BODIES, units: 'mm', now: 1, file: 'stand.step', programs: [step('POST_OLD.ngc', 3, 1), step('POST.ngc', 3, 2), step('BASE_PLATE.ngc', 0, 3), step('POST_B.ngc', 3, 9, { other_side: true, based: 'POST' }), { name: 'X.dp', mtime: 4, origin: { step: 'other.step', body: 2 } }] });
  assert.deepEqual(rows.map((r) => [r.name, r.state, r.file]), [['Base plate', 'here', 'BASE_PLATE.ngc'], ['Part 2', 'none', ''], ['Post', 'there', 'POST.ngc']]);
  // another drawing with the same name is not this one
  const two = [step('POST.ngc', 3, 2, { mark: 'old' })], state = (mark) => bodyRows({ bodies: BODIES, units: 'mm', now: 1, file: 'stand.step', mark, programs: two })[2].state;
  assert.deepEqual([state('old'), state('new'), state('')], ['there', 'none', 'there']);
  assert.deepEqual(rows.map((r) => r.says), ['80 \u00d7 50 \u00d7 10 mm', '80 \u00d7 50 \u00d7 8.3 mm', '12 \u00d7 12 \u00d7 40 mm, 3 of it']);
  assert.equal(bodySize(BODIES[2], 'inch'), '12 \u00d7 12 \u00d7 40 in');
  assert.deepEqual(bodyRows({ bodies: undefined, units: 'mm', now: 1, file: 'a', programs: [] }), []);
});
