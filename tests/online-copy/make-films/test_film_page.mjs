// The whole new page on the clock of a film (online-copy/make-films/clock.js): Simulate goes exactly by the film's own pace, a picture at a time, however long each one takes; and without a film as always.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runPage, serveDemo } from '../../helpers/page_run.mjs';
import { installClock } from '../../../online-copy/make-films/clock.js';

test('Simulate goes by the pace of the film', async (t) => {
  const service = await serveDemo(), later = setTimeout;
  t.after(() => { service.end(); later(() => process.exit(process.exitCode || 0), 300).unref(); });
  const p = await runPage(service), $ = (id) => document.getElementById(id);
  p.state(await service.state());
  await p.wait(() => p.asked.includes('GET /api/part') && $('prog-name').textContent !== 'No program' && nextApp.stage.line.at.length > 1);
  // (only what Simulate goes by: node's own requests need the real timers)
  const real = performance.now, w = { performance: { now: () => real.call(performance) }, setTimeout, clearTimeout, setInterval, clearInterval, Date, location: { origin: '' }, document: {} }, clock = installClock(w);
  Object.assign(globalThis, { requestAnimationFrame: w.requestAnimationFrame, cancelAnimationFrame: w.cancelAnimationFrame });
  performance.now = w.performance.now;
  const share = () => Number($('tl').dataset.share), n = 50, shares = Array.from({ length: n }, (_v, i) => ((i + 1) / n) ** 2);
  window.convomillFilm = { skip: false, pace: (s) => shares[Math.min(n - 1, Math.max(0, Math.round(s * 60) - 1))] };
  // (the 3D view asked for its next frame before the clock was there: it is given that one)
  for (const f of p.frames.splice(0)) requestAnimationFrame(f);
  nextApp.stage.scrubTo(null);
  await clock.step();
  $('b-play').onclick();
  const seen = [];
  for (let i = 0; i < n + 4; i += 1) { if (i % 9 === 0) await new Promise((ok) => { later(ok, 30); }); await clock.step(); seen.push(share()); }
  const from = seen.findIndex((v) => Math.abs(v - shares[0]) < 1e-6 || Math.abs(v - shares[1]) < 1e-6);
  assert.ok(from >= 0 && from < 4, seen.slice(0, 6).join());
  const first = shares.findIndex((v) => Math.abs(v - seen[from]) < 1e-6);
  for (let i = 0; first + i < n - 1; i += 1) assert.ok(Math.abs(seen[from + i] - shares[first + i]) < 1e-6, `picture ${i}: ${seen[from + i]} and not ${shares[first + i]}`);
  assert.deepEqual(clock.faults(), []);
  assert.deepEqual(p.errors.map(String), []);
  performance.now = real;
});
