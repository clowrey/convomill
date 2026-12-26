// "How it is cut" (next_cuts.js) while a page loads: the tools' answer may come before the view has the program. The minutes are its own ones in the end, and nothing that was
// chosen meanwhile is lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCuts } from '../../../page/cuts/next_cuts.js';
import { programSteps, timeline } from '../../../planner/read-program/next_steps.js';
import { createPage } from '../../helpers/fake_page.mjs';

test('the minutes of the cuts, whichever answer comes first', async () => {
  const { document } = createPage('<html><body><div id="cuts"></div></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  globalThis.document = document;
  const move = (line, x) => ({ type: 'feed', tool: 1, line, start: [0, 0, 0], end: [x, 0, 0], feed_ipm: 10 }), cut = (key, title, group) => ({ key, title, group, tool: 1, rpm: 900, feed: 10, n: 1, choices: [1], notes: [], kind: 'pocket' });
  const program = { title: 'A.ngc', version: 1, gcode: '(T1 END MILL)\nT1 M6\n(POCKET 1)\nG1 X10\n(WALLS OF POCKET 1)\nG1 X5', tool_changes: [[2, 1]], result: { segments: [move(4, 10), move(6, 5)] } };
  const part = { title: 'A.ngc', script: '', spec: {}, cam: { over: {}, threads: {}, finish: 'normal', material: 'steel' }, cuts: { cuts: [cut('a', 'POCKET 1', 'clear'), cut('b', 'WALLS OF POCKET 1', 'finish')] }, known: async () => {}, tools: [] };
  let line = timeline([]);
  const none = () => {}, cuts = createCuts(document.getElementById('cuts'), { el, part, keep: { get: (_, v) => v, set: none }, program: () => program, sections: () => programSteps(program), line: () => line, mm: () => false, colour: () => '', toolName: () => '', toolSize: () => 0.5, tools: () => [], mark: none, make: none, changed: none, covered: () => false, busy: () => false,
    tries: { asked: none, waits: () => true, gentle: () => true, worker: none } });
  const minutes = () => cuts.madeBy(1).map((c) => c.minutes);
  await cuts.load(true);                                    // the tools are there, the view has another program still
  assert.deepEqual(minutes(), [0, 0]);
  line = timeline(program.result.segments);
  await cuts.load();                                        // now it has this one: nothing else has changed
  assert.deepEqual(minutes(), [1, 0.5]);
  // the machine is quicker than was thought, while a cut is left out and not made yet: that stays
  cuts.put({ over: { b: { skip: true } } });
  line = { ...line, at: line.at.map((v) => v / 2), total: line.total / 2 };
  await cuts.load(true);
  assert.equal(cuts.dirty, true);
  cuts.touched.drop();
  assert.deepEqual(minutes(), [0.5, 0.25]);
});
