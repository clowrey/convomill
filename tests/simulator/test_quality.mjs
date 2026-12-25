// The 3D view's sharpness follows what its frames take: never down on a GPU that keeps up, quickly on one that does not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createQuality, createStrips, QUALITY, LOOKS } from '../../simulator/viewer.js';

/** a display that moves for n frames; full: ms a frame takes with every pixel. -> the shares it was drawn with */
function run(full, n = 200, { hiccup = () => 0, least = 0, lag = 9 } = {}) {
  let t = 0;
  const q = createQuality(() => t, least), out = [];
  for (let i = 0; i < n; i++) { const s = q.moving, ms = lag + full * s * s + hiccup(i); t += Math.max(17, ms); q.measured(ms, s, true); out.push(s); }
  return { out, q, t };
}

test('a GPU that keeps up is always sharp, also with a late frame now and then', () => {
  assert.ok(run(6).out.every((s) => s === 1));
  assert.ok(run(6, 400, { hiccup: (i) => (i % 25 === 0 ? 300 : i % 9 === 0 ? 40 : 0) }).out.every((s) => s === 1));
});
test('one that has kept up rides out a second of trouble, but not more', () => {
  const trouble = (from, to) => run(6, 300, { hiccup: (i) => (i >= from && i < to ? 120 : 0) }).out;
  assert.ok(trouble(100, 110).every((s) => s === 1));
  assert.ok(trouble(100, 130).some((s) => s < 1));
});
test('a late frame before a pause and one after it are not one long trouble', () => {
  let t = 0;
  const q = createQuality(() => t), frames = (n, ms) => { for (let i = 0; i < n; i++) { t += Math.max(17, ms); q.measured(ms, q.moving, true); } };
  frames(60, 12);
  for (let i = 0; i < 6; i++) { frames(2, 160); t += 1500; }
  assert.equal(q.moving, 1);
});
test('a slow one is down within a few frames and then stays where it keeps up', () => {
  for (const full of [60, 200, 900]) {
    const { out } = run(full, 300), end = out.slice(12);
    assert.ok(out.slice(0, 6).some((s) => s < 1), `${full}: ${out.slice(0, 8)}`);
    // (now and then it tries the next level, for a few frames)
    assert.ok(end.filter((s) => 9 + full * s * s < 40 || s === QUALITY.at(-1)).length > 0.96 * end.length, `${full}: ${[...new Set(end)]}`);
    let changes = 0;
    for (let i = 1; i < end.length; i++) if (end[i] !== end[i - 1]) changes++;
    assert.ok(changes <= 8, `${full}: ${changes} changes`);
  }
});
test('one that was only busy for a while is sharp again within a second', () => {
  let t = 0;
  const q = createQuality(() => t);
  for (let i = 0; i < 12; i++) { t += 200; q.measured(200, q.moving, true); }
  assert.ok(q.moving < 0.5);
  const from = t;
  while (q.moving < 1 && t - from < 5000) { t += 17; q.measured(9 + 4 * q.moving ** 2, q.moving, true); }
  assert.ok(t - from < 2500, `${t - from} ms`);
});
test('at rest it is as sharp as the device manages in time, and no blurrier than told while it moves', () => {
  assert.equal(run(300).q.still, 1);
  const { q } = run(2200, 60);
  assert.ok(q.still < 0.5 && q.still >= q.moving);
  assert.ok(run(5000, 60, { least: 0.35 }).out.every((s) => s >= 0.35));
});
test('where a frame is late for other reasons than its pixels, the view is not made blurry for nothing', () => {
  for (const lag of [16, 20, 25, 30, 36, 50]) for (const full of [2, 4, 10]) for (const busy of [0, 12]) {
    const { out, q } = run(full, 500, { lag, hiccup: (i) => (i < busy ? 200 : 0) }), end = out.slice(-150);
    assert.ok(end.reduce((n, s) => n + s, 0) / end.length > 0.75, `lag ${lag}, ${full}, ${busy}: ${[...new Set(end)]}`);
    assert.equal(q.still, 1);
  }
});
test('frames that take longer than the pacer waits for them count one after the other', () => {
  let t = 0;
  const q = createQuality(() => t);
  for (let i = 0; i < 3; i++) { t += 2350; q.measured(1000, q.moving, true); }
  assert.ok(q.moving < 0.5, `${q.moving}`);
});
test('late frames and many pixels together: it still goes down as far as that helps', () => {
  for (const lag of [9, 20, 30]) for (const full of [100, 400]) {
    const end = run(full, 500, { lag }).out.slice(-200);
    assert.ok(end.filter((s) => full * s * s < 30 || s === QUALITY.at(-1)).length > 180, `${lag} ${full}: ${[...new Set(end)]}`);
  }
});
test('rays go before pixels: with a quarter of the work every pixel is still there', () => {
  assert.deepEqual(LOOKS[QUALITY.indexOf(0.5)], [1, 1]);
  LOOKS.forEach(([q, rays], i) => { if (i) assert.ok(QUALITY[i] < QUALITY[i - 1] && q <= LOOKS[i - 1][0], `${i}`); assert.ok(q === 1 || rays === 1); });
});
test('a phone starts with a quarter of the work, and one that keeps up is sharp within a second', () => {
  let t = 0;
  const q = createQuality(() => t, 1 / 6 - 0.004, 2);
  assert.equal(q.moving, 0.5);
  assert.equal(q.free, false);
  while (q.moving < 1 && t < 5000) { t += 17; q.measured(9 + 5 * q.moving ** 2, q.moving, true); }
  assert.ok(t < 1000 && q.free, `${t}`);
});
/** traces h rows; dense(y): work of a row, ms; -> strips, ms in all, ms of work in the longest */
function sharpen(h, dense, lag, guess) {
  const s = createStrips();
  let whole = 0, y = 0, n = 0, ms = 0, longest = 0;
  for (let i = 0; i < h; i++) whole += dense(i);
  s.start(h, whole * guess, Math.min(lag, 8));
  while (y < h) {
    const rows = Math.min(h - y, s.rows);
    let work = 0;
    for (let i = 0; i < rows; i++) work += dense(y + i);
    y += rows; n += 1; ms += work + lag; longest = Math.max(longest, work);
    s.took(work + lag);
  }
  return { n, ms, longest };
}
test('sharpening strip by strip is soon done, also where the GPU is heard of late', () => {
  for (const lag of [9, 25, 30, 45, 80]) for (const full of [50, 200, 800]) for (const guess of [0.6, 1, 2]) {
    const r = sharpen(1838, () => full / 1838, lag, guess);
    assert.ok(r.ms < 1.5 * full + 200 + lag * (full / 20) * 2.2 * guess, `lag ${lag}, ${full}, ${guess}: ${JSON.stringify(r)}`);
    assert.ok(r.n <= Math.ceil(full * guess / 20 * 2) + 1, `lag ${lag}, ${full}, ${guess}: ${r.n} strips`);
  }
});
test('empty background does not make a strip that holds the page up', () => {
  for (const full of [200, 800, 2000]) {
    const r = sharpen(1838, (y) => (y > 640 && y < 1290 ? full / 650 : 0), 9, 1);
    assert.ok(r.longest < 125, `${full}: ${JSON.stringify(r)}`);
  }
});
