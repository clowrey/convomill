// A program is opened (simulator/next_stage.js), on a pretend graphics card: the picture that was there stays until the new one can be shown as it is, comes in softly, and nobody waits
// for ever. And the last stretch of the time line (planner/read-program/ending.js) is as quick as a turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { viewRun, programsHere, pause } from '../helpers/view_run.mjs';
import { createCurtain } from '../../simulator/next_stage.js';

const make = await programsHere(), A = make.plain('curves'), B = make.turned('under_and_front');
const covers = (v) => v.canvases().slice(1), drawn = (v) => v.card.draws.some((d) => d.heavy);
/** as the page does it: first the moves, and a moment later its holdings */
const opens = (v, p, waits) => { v.stage.setSource({ ...p.program, made: true, turns: !!p.program.whole, ...(waits ? { whole: null } : {}) }, { home: true, softly: true, waits }); v.stage.goHome(); };
const begun = async (o) => { const v = await viewRun(o); opens(v, A, false); v.stage.setPart(A.placed); await v.until(() => drawn(v) && !v.stage.covered && covers(v).length === 0); return v; };

test('the picture before stays until the holdings are known and all of them are drawn; then the finished part comes in softly', async () => {
  const v = await begun(), n = v.stage.kept.programs;
  assert.equal(n, 1);
  opens(v, B, true);
  assert.deepEqual([v.stage.covered, covers(v).length, v.stage.timed.length], [true, 1, B.program.result.segments.length]);
  v.card.draws.length = 0;
  await v.frames(20);
  // (without its holdings its moves are no part: they were cut into one block, all sides from above)
  assert.deepEqual([v.stage.covered, v.stage.kept.programs, v.stage.stations.length, drawn(v)], [true, 0, 0, false]);
  opens(v, B, false);
  v.stage.setPart(B.placed, B.placeFor);
  assert.equal(v.stage.covered, true);
  await v.until(() => !v.stage.covered);
  assert.deepEqual([v.stage.home, v.stage.homeDone, v.stage.unseen, drawn(v)], [true, true, '', true]);
  const seen = [];
  await v.until(() => { const [c] = covers(v); if (c) seen.push(Number(c.style.opacity || 1)); return !c; });
  assert.ok(seen.length > 4 && seen.every((o, i) => !i || (o <= seen[i - 1] && seen[i - 1] - o < 0.35)), seen.join(' '));
  assert.deepEqual(v.card.wrong, []);
});

test('whoever keeps the page busy for long waits until it has come in', async () => {
  const v = await begun(); let there = false;
  opens(v, B, false);
  v.stage.there().then(() => { there = true; assert.deepEqual([v.stage.covered, covers(v).length], [false, 0]); });
  await v.frames(2);
  assert.equal(there, false);
  await v.until(() => there);
});

test('a ray tracer that is still being built: the picture before stays for a while, then the new part is shown as far as it goes and says so, and the rest comes in softly', async () => {
  let slow = false;
  const v = await begun({ options: { slowBuild: () => slow } }), t0 = performance.now();
  slow = true;
  opens(v, B, false);
  await v.frames(100);
  assert.equal(v.stage.covered, true);
  await v.until(() => !v.stage.covered);
  assert.ok(performance.now() - t0 > 2000);
  assert.deepEqual([v.stage.unseen, v.stage.home, v.stage.homeDone], ['coming', true, false]);
  await v.until(() => !covers(v).length);
  slow = false;
  await v.until(() => v.stage.covered);
  await v.until(() => !v.stage.covered && v.stage.homeDone);
  await v.until(() => !covers(v).length);
  assert.deepEqual(v.card.wrong, []);
});

test('holdings that are said late: the view is empty after a while, and never has all sides cut into one block from above', async () => {
  const v = await begun(), t0 = performance.now();
  opens(v, B, true);
  v.card.draws.length = 0;
  await v.until(() => !v.stage.covered);
  assert.ok(performance.now() - t0 > 2000);
  await v.frames(20);
  // (somebody asks for a place in it meanwhile)
  v.stage.scrubTo(0.5);
  await v.frames(20);
  assert.deepEqual([v.stage.unknown, v.stage.arriving, v.stage.stations.length, v.stage.kept.programs, drawn(v), v.stage.heldSays], [true, true, 0, 0, false, '']);
  v.stage.goHome();
  opens(v, B, false);
  v.stage.setPart(B.placed, B.placeFor);
  assert.deepEqual([v.stage.unknown, v.stage.covered], [false, true]);
  await v.until(() => !v.stage.covered);
  assert.deepEqual([v.stage.stations.length, v.stage.homeDone, v.stage.unseen], [B.program.whole.holdings.length, true, '']);
  await v.until(() => !v.stage.arriving);
  assert.deepEqual(v.card.wrong, []);
  // a run waits for nothing, and shows what there is of it
  opens(v, B, true);
  await v.until(() => !v.stage.covered);
  assert.equal(v.stage.kept.programs, 0);
  v.stage.onState({ sim: { on: false, active: true }, interp: 'READING', paused: false, pos_work: [0, 0, 1], tool: 1, t: performance.now() / 1000 });
  await v.frames(2);
  assert.deepEqual([v.stage.covered, v.stage.unknown, v.stage.kept.programs], [false, false, 1]);
});

test('taken away and given back while nobody knows the holdings yet: the view stays empty', async () => {
  const v = await begun();
  opens(v, B, true);
  v.card.lose();
  await v.frames(3);
  opens(v, B, true);
  v.card.restore();
  await v.until(() => v.stage.life === 'here');
  v.card.draws.length = 0;
  await v.frames(20);
  assert.deepEqual([v.stage.unknown, v.stage.kept.programs, drawn(v)], [true, 0, false]);
});

test('whoever acts on the new program does not look at the one before: the time line, a cut that is picked, or the machine page', async () => {
  for (const [knows, act] of [[true, (s) => s.uncover()], [false, (s) => s.uncover()], [false, (s) => { s.atMachine = true; }]]) {
    const v = await begun();
    opens(v, B, !knows);
    act(v.stage);
    v.stage.scrubTo(0.3);
    await v.frames(2);
    assert.deepEqual([v.stage.covered, v.stage.unknown, v.stage.kept.programs > 0], [false, !knows, knows]);
    if (!knows) continue;
    // and the next one that is opened stays covered again
    await v.until(() => !v.stage.arriving);
    opens(v, A, false);
    await v.frames(1);
    assert.equal(v.stage.covered, true);
  }
});

test('one is asked for while another is still on its way: that one stays out of the view, but not for ever', async () => {
  const v = await begun(), t0 = performance.now();
  opens(v, B, true);
  v.stage.another(true);
  opens(v, B, false);
  await v.frames(120);
  assert.equal(v.stage.covered, true);
  await v.until(() => !v.stage.covered);
  assert.ok(performance.now() - t0 > 2000);
  await v.until(() => !v.stage.arriving);
  opens(v, B, true);
  v.stage.another(true);
  v.stage.another(false);
  opens(v, A, false);
  const t1 = performance.now();
  await v.until(() => !v.stage.covered);
  assert.ok(performance.now() - t1 < 1500);
});

test('without the exact view, and without a view that can draw at all, something is shown all the same', async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const plain = await viewRun({ options: { refuses: () => true } });
    opens(plain, B, false);
    await plain.until(() => !plain.stage.covered && plain.card.draws.length > 0);
    assert.equal(plain.stage.unseen, 'missing');
    const none = await viewRun({ knows: false, may: () => false });
    opens(none, B, true);
    opens(none, B, false);
    await none.until(() => !none.stage.covered);
  } finally { console.warn = warn; }
});

test('a run is seen at once, and a view that is taken away has no curtain before it', async () => {
  const v = await begun(), state = (on) => ({ sim: { on: false, active: on }, interp: on ? 'READING' : 'IDLE', paused: false, pos_work: [0, 0, 1], tool: 1, t: performance.now() / 1000 });
  opens(v, B, true);
  v.stage.onState(state(true));
  await v.frames(2);
  assert.deepEqual([v.stage.covered, v.stage.kept.programs], [false, 1]);
  opens(v, B, false);
  assert.equal(v.stage.covered, false);
  v.stage.onState(state(false));
  opens(v, A, false);
  assert.equal(v.stage.covered, true);
  v.card.lose();
  await v.frames(3);
  assert.deepEqual([v.stage.covered, covers(v).length], [false, 0]);
  v.card.restore();
  await v.until(() => v.stage.life === 'here' && drawn(v));
});

test('a program with one holding whose part is still made: no vise meanwhile. (It stood there for a second)', async () => {
  const v = await begun(), said = [], C = make.plain('curves');
  opens(v, C, false);
  v.stage.setPart(null);          // (that of the program before is over)
  await v.until(() => { if (!v.stage.covered) said.push(v.stage.alone); return said.length > 5; });
  assert.deepEqual([...new Set(said)], [true]);
  // nothing came of it: it has no part
  v.stage.setPart(null, null, true);
  await v.frames(2);
  assert.equal(v.stage.alone, false);
});

test('two at once: what is left of the curtain goes into the next one, and one that is down stays as it is', () => {
  const pens = [], canvas = () => { const c = { width: 0, height: 0, style: {}, setAttribute() {}, remove() { box.has = box.has.filter((q) => q !== c); }, getContext: () => { const p = { drawn: [], drawImage: (from) => p.drawn.push([from, p.globalAlpha ?? 1]) }; pens.push(p); return p; } }; return c; };
  const own = { width: 8, height: 6 }, box = { has: [], appendChild(c) { this.has.push(c); } }; let redrawn = 0;
  const c = createCurtain(box, () => own, () => { redrawn += 1; }, { createElement: canvas });
  assert.deepEqual([c.down(), c.down(), redrawn, box.has.length, c.on], [true, true, 1, 1, true]);
  const first = box.has[0];
  c.up(0); assert.deepEqual([c.on, c.any], [false, true]);
  // (stuck for a second: it goes on from there)
  c.tick(1000); assert.ok(Number(first.style.opacity) > 0.7);
  c.down();
  assert.deepEqual([box.has.length, box.has[0] !== first, pens[1].drawn[0][0], pens[1].drawn[1][0]], [1, true, own, first]);
  assert.ok(pens[1].drawn[1][1] > 0.7 && pens[1].drawn[1][1] < 1);
  c.off(); assert.deepEqual([c.any, box.has.length], [false, 0]);
  assert.equal(createCurtain({}, () => own, () => {}, null).down(), false);
});

test('a display that is stuck while the curtain goes up: it goes on in steps as small as before, and what is not seen does not count', () => {
  const page = { createElement: () => ({ style: {}, setAttribute() {}, remove() {}, getContext: () => ({ drawImage() {} }) }) }; let cover = null, busy = false;
  const c = createCurtain({ appendChild(q) { cover = q; } }, () => ({ width: 8, height: 6 }), () => {}, page, () => busy), left = [1];
  c.down(); c.up(0);
  let now = 0; const tick = (ms) => { now += ms; c.tick(now); left.push(c.any ? Number(cover.style.opacity || 1) : 0); };
  for (let i = 0; i < 6; i++) tick(17);
  tick(180);
  busy = true; const at = left.at(-1); for (let i = 0; i < 10; i++) tick(17);
  assert.equal(left.at(-1), at);
  busy = false;
  while (c.any) tick(17);
  assert.ok(left.every((o, i) => !i || (o <= left[i - 1] && left[i - 1] - o < 0.13)), left.map((o) => o.toFixed(2)).join(' '));
  // (and one that never says that it is done is not waited for)
  c.down(); c.up(now); busy = true;
  for (let i = 0; i < 400 && c.any; i++) tick(17);
  assert.equal(c.any, false);
});

test('while a new part comes in, the card is asked whether it is done, and makes nothing sharper', async () => {
  let ms = 0;
  const v = await begun({ options: { gpuMs: (d) => (d.heavy ? ms : 0) } });
  opens(v, B, false);
  await v.until(() => v.stage.arriving && !v.stage.covered);
  const n = v.card.draws.length, was = Number(covers(v)[0].style.opacity || 1);
  // (it gets another job that takes 150 ms)
  ms = 150; v.stage.viewer.redraw();
  const t0 = performance.now(), left = () => { const [c] = covers(v); return c ? Number(c.style.opacity || 1) : 0; };
  await v.frames(3);
  while (performance.now() - t0 < 100) { await v.frames(1); assert.ok(was - left() < 0.35, String(left())); }
  const jobs = v.card.draws.length;
  assert.ok(jobs > n);
  ms = 0;
  await v.until(() => !v.stage.arriving);
  assert.ok(v.card.draws.length - jobs <= 1, `${v.card.draws.length - jobs} more`);
});

test('the last stretch behind the last cut: nothing is made while it is dragged over, and whoever stops in it gets one picture, sharp, and then no more', async () => {
  const v = await viewRun();
  v.open(B); v.stage.goHome();
  await v.until(() => v.stage.kept.all, 20000);
  const { end } = v.stage.shown, n = v.card.made.Texture, at = (s) => end.at + s * (1 - end.at);
  v.stage.hold(true);
  for (let i = 0; i <= 50; i++) { v.stage.scrubTo(at(0.98 - 0.98 * i / 50)); await v.frames(1); }
  v.stage.hold(false);
  assert.equal(v.stage.at, v.stage.stations.length - 1, 'its beginning is the last holding');
  assert.equal(v.card.made.Texture - n <= 4, true, `${v.card.made.Texture - n} made`);          // (the layers of the picture)
  for (const s of [0.05, 0.5]) {
    v.stage.scrubTo(at(s));
    await v.frames(150, 4);
    const draws = v.card.draws.length;
    await v.frames(30, 4);
    assert.equal(v.card.draws.length, draws, `at ${s}`);
  }
  // from there to a cut and back to the same place: it is drawn as it lies there
  v.stage.scrubTo(0.02); await v.frames(3);
  v.stage.scrubTo(at(0.5)); await v.frames(3);
  assert.equal(v.stage.out, true);
  assert.deepEqual(v.card.wrong, []);
});
