// The open program in columns (page/program/moves.js, _short_moves() in long_work.py): what comes out is the same as the long way, move by move.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serveDemo } from '../../helpers/page_run.mjs';
import { programOf } from '../../../page/program/moves.js';

for (const [name, args] of [['a long program', ['--letters', '400000']], ['a short one', []]]) {
  test(`${name}: both ways say the same`, async () => {
    const service = await serveDemo(...args);
    try {
      const [long, short] = await Promise.all(['', '?short=1'].map(async (q) => { const r = await fetch(`${service.base}/api/program${q}`), text = await r.text(); return { text, p: JSON.parse(text) }; }));
      if (args.length) assert.ok(short.p.result.short && short.text.length < 0.3 * long.text.length, `${short.text.length} of ${long.text.length}`);
      const p = programOf(short.p);
      assert.deepEqual(p.lines, long.p.lines);
      assert.deepEqual({ ...p }, long.p);
      const s = p.result.segments;
      if (args.length) assert.equal(s[7].start, s[6].end);
    } finally { service.end(); }
  });
}

test('arcs, a jump, and what has no spindle speed', () => {
  const p = programOf({ gcode: 'A\n\nB \n', result: { bounds: null, short: { n: 3, end: [1, 0, 0, 2, 0, 0, 3, 0, 0], turns: [null, 4, 5], start: { 0: [0, 0, 1], 2: [9, 9, 9] }, arc: { 1: [0, 0, 2] }, type: [['rapid', 1], ['feed', 2]], tool: [[3, 3]], rpm: [[null, 1], [100, 2]], feed: [[null, 2], [7, 1]], line: [[4, 1], [0, 1], [2, 1]] } } });
  assert.deepEqual(p.result.segments, [{ index: 0, type: 'rapid', start: [0, 0, 1], end: [1, 0, 0], line: 4, tool: 3 }, { index: 1, type: 'feed', start: [1, 0, 0], end: [2, 0, 0], line: 4, tool: 3, rpm: 100, turns: 4, arc: [0, 0, 2] },
    { index: 2, type: 'feed', start: [9, 9, 9], end: [3, 0, 0], line: 6, tool: 3, rpm: 100, turns: 5, feed_ipm: 7 }]);
  assert.deepEqual(p.lines, ['A', '', 'B']);
});
