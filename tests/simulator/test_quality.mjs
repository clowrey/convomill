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
test('a display that is too slow even at that gets fewer dots yet, as many as hold nobody up; any other never does', () => {
  const go = (full, last) => { let t = 0; const q = createQuality(() => t, 0.196, 0, {}, last), out = []; for (let i = 0; i < 200; i++) { const s = q.moving, ms = 9 + full * s * s; t += Math.max(17, ms); q.measured(ms, s, true); out.push(s); } return out.slice(20); };
  assert.ok(go(4000).every((s) => s >= 0.196), 'as long as nobody says so');
  assert.ok(go(4000, 0.09).filter((s) => 4000 * s * s <= 45).length > 170, `${[...new Set(go(4000, 0.09))]}`);
  for (const full of [5, 100, 400, 800]) assert.ok(go(full, 0.09).every((s) => s >= 0.196), `${full}`);
});
test('what is told of a program that was never drawn, and of a place with more cuts, counts before the first slow picture', () => {
  const q = createQuality(() => 0, 0.196, 0, { full: 900, lag: 20 }, 0.09);
  assert.ok(900 * q.moving ** 2 < 40 && q.lag === 20, `${q.moving}`);
  const p = createQuality(() => 0, 0.196);
  assert.equal(p.moving, 1);
  p.heavier(100);
  assert.equal(p.moving, 1, 'where nothing is known yet nothing follows from it');
  let t = 0;
  const r = createQuality(() => t, 0.196);
  for (let i = 0; i < 40; i++) { t += 17; r.measured(8 + 5, r.moving, true); }
  assert.equal(r.moving, 1);
  r.heavier(60);
  assert.ok(r.moving < 0.3, `${r.moving}`);
  r.heavier(1 / 60);
  while (r.moving < 1 && t < 5000) { t += 17; r.measured(8 + 5 * r.moving ** 2, r.moving, true); }
  assert.ok(t < 2500, `${t}`);
});
test('a few dots that take very long: fewer dots help little there, and the sharp picture is not tried for it', () => {
  // (a gear: 85 ms with a fifth of the dots along each side, 100 with twice as many, 1.7 s with all and every ray)
  let t = 0;
  const q = createQuality(() => t, 0.196, 0, { full: 150 }, 0.09), took = [];          // (it was thought to be ten times as light)
  for (let i = 0; i < 400; i++) { const s = q.moving, ms = Math.max(80, 1700 * s * s) + 9; t += Math.max(17, ms); q.measured(ms, s, true); took.push(ms); }
  assert.ok(took.slice(8).filter((ms) => ms > 1000).length === 0, `${took.slice(8).filter((ms) => ms > 400).map(Math.round)}`);
});
test('rows that take as long one by one as ten together are not drawn one by one', () => {
  // (the teeth of a gear with the marks of the cutter on them: 40 ms for a strip there, however narrow it is)
  const s = createStrips(), h = 750;
  let y = 0, n = 0, ms = 0, longest = 0;
  s.start(h, 600, 8, true);
  while (y < h) { const rows = Math.min(h - y, s.rows), hard = y + rows > 250 && y < 560, one = 12 + (hard ? 40 : 0) + rows * 0.3; y += rows; n += 1; ms += one; longest = Math.max(longest, one); s.took(one); }
  assert.ok(ms < 4000 && longest < 130, `${n} strips, ${Math.round(ms)} ms, ${Math.round(longest)} at the most`);
});
