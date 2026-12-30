// What was made of a program for the graphics card is kept while it is the same one (simulator/metal/stock_hd.js), so that nobody who drags the time line over a turn waits for it: what
// is kept, what is made beforehand, and when all of it goes. On a pretend graphics card (tests/helpers/pretend_gl.mjs), which keeps the books.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pretendGl } from '../../helpers/pretend_gl.mjs';
import { viewRun, programsHere } from '../../helpers/view_run.mjs';
import { createStockHd, buildInstances, cutBins, stacked, pieceRows } from '../../../simulator/metal/stock_hd.js';
import { roomHere } from '../../../simulator/view_start.js';

const BLOCK = { min: [0, 0, -1], max: [2, 2, 0] }, OVER = { rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 2, -1] };
const rows = (n, y = 0) => Array.from({ length: n }, (_v, i) => ({ type: 'feed', tool: 1, start: [0, y + 2 * i / n, -0.2], end: [2, y + 2 * i / n, -0.2] }));
/** three holdings of one program: the first by itself, the second turned over, the third turned back */
const holdings = (n = 40) => { const of = {}, a = { segments: rows(n), bounds: BLOCK, toolTable: { 1: 0.25 } }, one = (k, before) => ({ ...a, of, key: `p:${k}`, segments: rows(n, k * 0.01), before: before.map(() => ({ ...a, ...OVER })) }); return [one(0, []), one(1, [0]), one(2, [0, 1])]; };
const metal = (o = {}) => { const card = pretendGl({}), calls = []; card.afterCall = (k) => calls.push(k); const hd = createStockHd(card.gl, { maxRes: 256, showRes: 16, ...o }); hd.setActive(true); return { card, hd, calls, made: () => card.made.Texture || 0, there: () => card.count().Texture || 0 }; };

test('a holding that comes back is not made again; another program sends all of them away', () => {
  const { card, hd, made, there } = metal(), [a, b, c] = holdings();
  for (const q of [a, b, c]) hd.set(q);
  const n = made(), had = there(), versions = new Set();
  assert.deepEqual([hd.kept.programs, had], [3, 3 + 6 + 6]);
  for (const q of [a, b, a, c, b]) { hd.set(q); versions.add(hd.version); assert.equal(hd.key, q.key); assert.equal(hd.moves, q.segments.length); }
  assert.deepEqual([made(), there(), versions.size], [n, had, 5], 'nothing new on the card, and each time another picture');
  // the same numbers, made anew: another program for all that anybody knows (a tool may have another diameter)
  const [again] = holdings();
  hd.set(again);
  assert.deepEqual([hd.kept.programs, there()], [1, 3]);
  // one that does not say what it belongs to is not kept
  hd.set({ ...a, of: undefined }); hd.set({ ...b, of: undefined });
  assert.deepEqual([hd.kept.programs, there()], [1, 6]);
  hd.clear();
  assert.deepEqual([hd.kept.programs, hd.kept.bytes, there(), hd.key, card.wrong], [0, 0, 0, '', []]);
});

test('made beforehand in small steps, and the same as at once', () => {
  const { hd, made } = metal(), [a, b, c] = holdings(3000);
  hd.set(a);
  let steps = 0;
  while (hd.ahead([b, c], 0)) { steps += 1; assert.ok(steps < 5000); assert.equal(hd.key, a.key, 'what is drawn stays'); }
  assert.ok(steps > 20, `${steps} steps`);
  assert.deepEqual([hd.kept.programs, hd.kept.coming], [3, false]);
  const n = made();
  hd.set(c); hd.set(b);
  assert.equal(made(), n);
  // one that is half done when somebody wants to see it is finished then, not begun again
  const half = metal(), [p, q, r] = holdings(3000);
  half.hd.set(p);
  for (let i = 0; i < 12; i++) half.hd.ahead([r, q], 0);
  assert.equal(half.hd.kept.coming, true);
  half.hd.set(q);          // (and another one meanwhile does not undo it)
  assert.equal(half.hd.kept.coming, true);
  half.hd.set(r);
  assert.deepEqual([half.hd.kept.programs, half.hd.kept.coming, half.there(), half.card.wrong], [3, false, 15, []]);
  // nothing of another program is made for this one
  const [other] = holdings();
  assert.equal(half.hd.ahead([other], 5), false);
  assert.equal(half.hd.kept.programs, 3);
});

test('a phone has little room: the one that was not looked at the longest goes, and nothing is sent away for what may never be asked for', () => {
  const big = metal(), [a, b, c] = holdings(400);
  const size = [a, b, c].map((q) => { const was = big.hd.kept.bytes; big.hd.set(q); return big.hd.kept.bytes - was; });
  const { hd, there, card } = metal({ room: size[0] + size[1] + 1000 });
  hd.set(a);
  while (hd.ahead([b, c], 1)) { /* as far as there is room */ }
  assert.deepEqual([hd.kept.programs, there()], [2, 9]);
  assert.equal(hd.ahead([b, c], 1), false, 'it is not tried again and again');
  hd.set(b); hd.set(c);
  assert.ok(hd.kept.bytes <= size[0] + size[1] + 1000 || hd.kept.programs === 1);
  assert.equal(hd.key, c.key);
  // what is in the view stays, however big it is
  const tiny = metal({ room: 1 });
  for (const q of [a, b, c]) { tiny.hd.set(q); assert.deepEqual([tiny.hd.kept.programs, tiny.hd.key], [1, q.key]); }
  assert.deepEqual([card.wrong, tiny.card.wrong], [[], []]);
  assert.deepEqual([roomHere({ navigator: { deviceMemory: 4 } }) < 1e8, roomHere({ navigator: {}, matchMedia: () => ({ matches: true }) }) < 1e8, roomHere({ navigator: { deviceMemory: 8 }, matchMedia: () => ({ matches: false }) }), roomHere({})], [true, true, undefined, undefined]);
});

test('the heights of the opposite side are read back when somebody asks for them, once', () => {
  const { hd, calls, card } = metal(), [a, b] = holdings(), reads = () => calls.filter((k) => k === 'readPixels').length;
  card.pixels = (px) => px.fill(90);
  hd.set(b); hd.target(5, 0);
  assert.equal(reads(), 0);
  hd.heightField(512, true);
  assert.equal(reads(), 1, 'to turn the view about a place this side alone is enough');
  const piece = hd.piece;
  assert.deepEqual([reads(), piece.rows, piece.shift, piece.bottom, piece.w, hd.done], [2, OVER.rows, OVER.shift, -1, 256, 5]);
  assert.equal(hd.piece.z, piece.z);
  hd.set(a); assert.equal(hd.piece, null);
  hd.set(b); assert.equal(hd.piece.z, piece.z);
  assert.equal(reads(), 2);
  assert.deepEqual(card.wrong, []);
});

test('the same heights a little at a time, for a check beside the picture', async () => {
  const at = metal({ heights: true }), slow = metal({ heights: true }), [, , c] = holdings(3000);
  for (const m of [at, slow]) { m.card.pixels = (px) => { for (let i = 0; i < px.length; i++) px[i] = (i * 7) % 251; }; m.hd.set(c); }
  at.hd.target(c.segments.length, 0);
  let rests = 0;
  const field = await slow.hd.heightFieldSoon(128, async () => { rests += 1; }), now = at.hd.heightField(128);
  assert.deepEqual([field.w, field.h, field.lo, field.span, [...field.z]], [now.w, now.h, now.lo, now.span, [...now.z]]);
  assert.deepEqual([slow.hd.piece.z, slow.hd.piece.rows], [at.hd.piece.z, at.hd.piece.rows]);
  const most = (m) => Math.max(...m.card.draws.map((d) => d.verts));
  // each job no larger than when it is drawn at once, never more than six that the card has not done yet, and every mark is taken away again
  assert.ok(rests >= 2 && most(slow) <= most(at), `${most(slow)} of ${most(at)}`);
  const marks = slow.calls.filter((k) => /^(fence|delete)Sync$/.test(k));
  let open = 0, highest = 0;
  for (const k of marks) { open += k === 'fenceSync' ? 1 : -1; highest = Math.max(highest, open); }
  assert.ok(open === 0 && highest > 1 && highest <= 6, `${marks.length} marks, ${highest} at once, ${open} left`);
  // given something else to do in the middle of it: no answer, and nothing half drawn is taken for one
  const [d, e] = holdings(3000), late = slow.hd.heightFieldSoon(128, async () => {});
  slow.hd.set(d);
  assert.equal(await late, null);
  slow.hd.set(e);
  slow.card.lose();
  assert.equal(await slow.hd.heightFieldSoon(128, async () => {}), null);
  assert.deepEqual(slow.card.wrong, []);
});

test('steps or not, the index of the cuts is the one it was', () => {
  const [a, b] = holdings(700), inst = buildInstances(b.segments, b.toolTable), bins = cutBins(inst, inst.count, BLOCK), all = stacked([a, b]);
  assert.deepEqual([all.pieces.h, all.list.h, all.bins.h], [2 * pieceRows(inst).rows, 2 * bins.rows, 2 * bins.ny]);
  // the second of them, back to where it counts from
  const from = all.made[1].at[0] * all.bins.w * 4, list = bins.rows * 8192;
  for (let i = 0; i < bins.data.length; i += 4) assert.deepEqual([all.bins.data[from + i] - bins.rows * 4096, all.bins.data[from + i + 1], all.bins.data[from + i + 2]], [bins.data[i], bins.data[i + 1], bins.data[i + 2]]);
  for (let i = 0; i < list; i++) if (all.list.data[list + i] !== bins.list[i] + 1024) assert.fail(`${i}`);
});

test('the view: the other holdings are made while nothing happens, never while something is dragged, and then nothing is made at a turn', async () => {
  const make = await programsHere(), v = await viewRun(), p = make.turned('under_and_front');
  v.open(p); v.stage.goHome();
  await v.until(() => v.card.draws.some((d) => d.heavy));
  v.stage.hold(true);
  const before = v.stage.kept.programs;
  await v.frames(150, 4);
  assert.deepEqual([v.stage.kept.programs, v.stage.kept.coming, v.stage.kept.all], [before, false, false]);
  v.stage.hold(false);
  await v.until(() => v.stage.kept.all, 20000);
  assert.equal(v.stage.kept.programs, v.stage.stations.length + 1, 'each holding, and the finished whole');
  const n = v.card.made.Texture, keys = new Set();
  for (let i = 0; i <= 60; i++) { v.stage.scrubTo(1 - i / 60); await v.frames(1); keys.add(v.stage.at); }
  v.stage.goHome(); await v.frames(2);
  assert.equal(keys.size, v.stage.stations.length);
  assert.equal(v.card.made.Texture, n);
  // taken away by the display and given back: all of them are made once more
  v.card.lose(); await v.frames(3); v.card.restore(); await v.frames(3);
  assert.equal(v.stage.kept.all, false);
  await v.until(() => v.stage.kept.all, 20000);
  assert.equal(v.stage.kept.programs, v.stage.stations.length + 1);
  // made again with other sizes: a new program, and what was kept is gone
  v.stage.setSource({ ...p.program }, { home: true }); v.stage.goHome();
  await v.frames(3);
  assert.deepEqual([v.stage.kept.programs, v.stage.kept.all], [1, false]);
  assert.deepEqual(v.card.wrong, []);
});

test('in the middle of a turn, too, the picture is drawn until it is sharp, and then no more', async () => {
  const make = await programsHere(), v = await viewRun(), p = make.turned('under_and_front');
  v.open(p);
  await v.until(() => v.card.draws.some((d) => d.heavy));
  const [{ at, to }] = v.stage.shown.marks;
  v.stage.scrubTo((at + to) / 2);
  await v.frames(150, 4);
  assert.equal(v.stage.turning, true);
  const n = v.card.draws.length;
  await v.frames(30, 4);
  assert.equal(v.card.draws.length, n);
  v.stage.scrubTo(at + 0.3 * (to - at));
  await v.frames(3);
  assert.ok(v.card.draws.length > n);
  // the display takes the view away there and gives it back: the piece is still on its way
  v.card.lose(); await v.frames(3); v.card.restore(); await v.frames(12);
  assert.deepEqual([v.stage.life, v.stage.turning, v.card.wrong], ['here', true, []]);
  assert.ok(v.card.draws.length > 0);
});
