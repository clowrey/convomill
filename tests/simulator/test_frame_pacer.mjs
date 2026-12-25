// node test_frame_pacer.mjs: the 3D view leaves a slow GPU time for the browser's own window
import assert from 'node:assert/strict';
import { createFramePacer, PACE_MAX_REST_MS } from '../../simulator/viewer.js';

function rig(costMs) {
  let t = 0;
  const timers = [];
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, live: 0,
    fenceSync() { this.live++; return { done: t + costMs }; },
    getSyncParameter(f) { return t >= f.done ? 3 : 4; },
    deleteSync() { this.live--; },
    flush() {},
  };
  const pacer = createFramePacer(gl, () => t, (fn, ms) => timers.push({ at: t + ms, fn }));
  const advance = (ms) => {
    for (const end = t + ms; t < end;) {
      t++;
      for (const x of timers.filter((y) => y.at <= t)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
    }
  };
  // a program running for 2 s on a 60 Hz display: how many frames are drawn
  const run = () => {
    let n = 0;
    for (let i = 0; i < 120; i++) { if (pacer.ready()) { pacer.drawn(); n++; } advance(i % 3 ? 17 : 16); }
    return n;
  };
  return { gl, pacer, advance, run };
}

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok', name); };

test('a fast GPU draws every refresh', () => assert.equal(rig(6).run(), 120));
test('a slow GPU is busy about half the time at most', () => {
  const drawn = rig(70).run();
  assert.ok(drawn * 70 <= 0.55 * 2000 && drawn >= 10, `${drawn} frames`);
});
test('never a second frame while one is on the GPU', () => {
  const r = rig(70);
  r.pacer.drawn();
  r.advance(60);
  assert.equal(r.pacer.ready(), false);
});
test('a fence that never signals does not stop the view', () => {
  const r = rig(Infinity);
  r.pacer.drawn();
  r.advance(1010 + PACE_MAX_REST_MS);
  assert.equal(r.pacer.ready(), true);
  assert.equal(r.gl.live, 0);
});
test('forced redraws leak no fences', () => {
  const r = rig(10);
  for (let i = 0; i < 5; i++) r.pacer.drawn();
  r.advance(40);
  assert.equal(r.gl.live, 0);
});
test('without WebGL2 nothing is held back', () => {
  const p = createFramePacer({}, () => 0, () => {});
  p.drawn();
  assert.equal(p.ready(), true);
});
console.log(`${n} passed, 0 failed`);
