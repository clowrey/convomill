// What films of the page are made with (online-copy/make-films/): the clock that stands until it is told, how things move, how fast a cut goes by, and that the 3D view draws every picture whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { installClock } from '../../../online-copy/make-films/clock.js';
import { FPS, largest, looks, reach, soft, swell, typing, way } from '../../../online-copy/make-films/ease.mjs';
import { STEP, TURN, paceOf } from '../../../online-copy/make-films/pace.mjs';
import { have, srt } from '../../../online-copy/make-films/film.mjs';
import { flashesIn } from '../../../online-copy/make-films/flashes.mjs';
import { chaptersOf, uploadText } from '../../../online-copy/make-films/upload_text.mjs';
import { createPage } from '../../helpers/fake_page.mjs';
import { createViewer, unevenSpots } from '../../../simulator/viewer.js';

/** as much of a window as the clock takes */
function world() {
  const shown = [], class0 = class extends Date {}, w = { performance: { now: () => performance.now() }, setTimeout, clearTimeout, setInterval, clearInterval, Date: class0, location: { origin: 'http://here' }, console: { error() {} }, document: { getAnimations: () => shown } };
  return { w, shown };
}

test('the clock stands until it is told, and goes on by exactly one picture', async () => {
  const { w } = world(), c = installClock(w, { begins: 1000 }), said = [];
  w.setTimeout((x) => said.push([x, w.performance.now()]), 40, 'late');
  w.setTimeout(() => { said.push(['soon', w.performance.now()]); w.setTimeout(() => said.push(['after it', w.performance.now()]), 3); }, 5);
  const every = w.setInterval(() => said.push(['every', w.performance.now()]), 10), off = w.setTimeout(() => said.push(['never']), 6);
  w.clearTimeout(off);
  await new Promise((ok) => { setTimeout(ok, 60); });
  assert.deepEqual([w.performance.now(), said], [0, []]);
  await c.step();
  assert.ok(Math.abs(w.performance.now() - 1000 / 60) < 1e-9);
  assert.deepEqual(said, [['soon', 5], ['after it', 8], ['every', 10]]);
  await c.step(); await c.step();
  w.clearInterval(every);
  assert.deepEqual(said.slice(3), [['every', 20], ['every', 30], ['late', 40], ['every', 40], ['every', 50]].filter((q) => q[1] <= 50));
  assert.equal(w.Date.now(), 1000 + w.performance.now());
  assert.equal(new w.Date().getTime(), Math.floor(1050));
  assert.equal(new w.Date(5).getTime(), 5);
});

test('each picture calls each frame function once, with the time of that picture; what goes wrong in one is said and stops nothing', async () => {
  const { w } = world(), c = installClock(w), at = [];
  const again = (t) => { at.push(t); w.requestAnimationFrame(again); };
  w.requestAnimationFrame(again);
  const no = w.requestAnimationFrame(() => at.push('never'));
  w.requestAnimationFrame(() => { throw new Error('broken'); });
  w.cancelAnimationFrame(no);
  for (let i = 0; i < 120; i += 1) await c.step();
  assert.equal(at.length, 120);
  assert.ok(at.every((t, i) => Math.abs(t - (i + 1) * 1000 / 60) < 1e-6));
  assert.match(c.faults()[0], /broken/);
  assert.deepEqual(c.faults(), []);
  // (a timer that asks for itself again at once ends with its picture; far too many of them are said)
  const q = world().w, few = installClock(q, { most: 50 }), f = () => q.setTimeout(f, 0);
  f();
  await few.step();
  for (let i = 0; i < 60; i += 1) q.setTimeout(() => {}, 1);
  await assert.rejects(few.step(), /without an end/);
});

test('styles that move stand where the clock has them, and come to their end', async () => {
  const { w, shown } = world(), c = installClock(w), a = { playState: 'running', currentTime: 0, playbackRate: 1, effect: { getComputedTiming: () => ({ endTime: 100 }) }, pause() { this.playState = 'paused'; }, finish() { this.playState = 'finished'; shown.splice(0); } };
  shown.push(a);
  const been = [];
  for (let i = 0; i < 8; i += 1) { await c.step(); been.push([a.playState, Math.round(a.currentTime)]); }
  assert.deepEqual(been.slice(0, 6), [0, 17, 33, 50, 67, 83].map((t) => ['paused', t]));
  assert.equal(been[6][0], 'finished');
});

test('what comes from outside waits while the gate is shut, and then comes in its order', async () => {
  const { w } = world();
  w.MessagePort = class { set onmessage(f) { this.f = f; } get onmessage() { return this.f; } };
  w.fetch = async (url) => ({ headers: { get: () => 'application/json' }, clone: () => ({ arrayBuffer: async () => 0 }), url });
  const c = installClock(w), said = [], port = new w.MessagePort();
  port.onmessage = (e) => said.push(e);
  port.f(1);
  c.gate(true);
  port.f(2); port.f(3);
  const asked = w.fetch('/api/x').then((r) => said.push(r.url));
  assert.equal(await c.quiet(500), true);
  for (let i = 0; i < 3; i += 1) await c.step();
  assert.deepEqual(said, [1]);
  c.gate(false);
  await asked;
  port.f(4);
  assert.deepEqual(said, [1, 2, 3, '/api/x', 4]);
});

test('while nothing is filmed it can go by itself, and stands again after', async () => {
  const { w } = world(), c = installClock(w);
  let n = 0;
  w.setInterval(() => { n += 1; }, 10);
  await c.live(true);
  await new Promise((ok) => { setTimeout(ok, 200); });
  await c.live(false);
  const t = w.performance.now(), was = n;
  assert.ok(t > 80 && t < 400 && was >= 7, `${t} ${was}`);
  await new Promise((ok) => { setTimeout(ok, 40); });
  assert.deepEqual([w.performance.now(), n], [t, was]);
});

test('the pointer, the typing and the camera move softly', () => {
  assert.deepEqual([soft(0), soft(0.5), soft(1)], [0, 0.5, 1]);
  for (const [a, b] of [[[0, 0], [1500, 800]], [[700, 400], [720, 410]], [[1590, 20], [30, 850]]]) {
    const p = [a, ...way(a, b)], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    assert.deepEqual(p.at(-1), b);
    assert.ok(largest(p) < Math.max(4, 0.045 * d), `${largest(p)} of ${d}`);              // never a leap: at 1700 pixels less than 75 between two pictures
    assert.ok(largest(p.slice(0, 4)) < 0.01 * d + 0.5 && largest(p.slice(-4)) < 0.01 * d + 0.5, 'it starts and ends slowly');
  }
  assert.deepEqual(way([5, 5], [5, 5]), []);
  assert.ok(reach([0, 0], [1500, 0]) < 1.3);
  const t = typing('0.625 and so on');
  assert.ok(t.every((v, i) => !i || v > t[i - 1]) && t.at(-1) / FPS > 0.8 && t.at(-1) / FPS < 2.5);
  const l = looks({ az: -45, el: 35, half: 2, p: [0, 0, 0] }, { az: 45, el: 20, half: 1, p: [1, 0, 0] }, 2);
  assert.equal(l.length, 120);
  assert.deepEqual(l.at(-1), { az: 45, el: 20, half: 1, p: [1, 0, 0] });
  assert.ok(largest(l.map((q) => [q.az])) < 1.6);
});

test('the view goes back for a turn before it begins, and comes back after it, all of it softly', () => {
  const on = Array.from({ length: 400 }, (_v, i) => i >= 150 && i < 290), v = swell(on);
  assert.ok(on.every((x, i) => !x || v[i] === 1));
  assert.deepEqual([v[0], v[100], v[399]], [0, 0, 0]);
  assert.ok(v[149] > 0.99 && v[290] > 0.99 && largest(v.map((x) => [x])) < 0.05);
});

/** a program: a pocket cleared in many passes, six holes, a last way round; with n holdings, that again for each */
function program(n = 1) {
  const moves = [], add = (len, tool, o = {}) => moves.push({ len, dz: 0, rapid: false, tool, ...o }), stations = [];
  for (let h = 0; h < n; h += 1) {
    const from = moves.length;
    for (let i = 0; i < 60; i += 1) { add(2, 1); add(0.1, 1); }
    for (let i = 0; i < 6; i += 1) { add(1, 2, { rapid: true }); add(0.6, 2, { dz: 0.6 }); add(0.6, 2, { rapid: true }); }
    for (let i = 0; i < 40; i += 1) add(0.3, 3);
    stations.push({ from, to: moves.length });
  }
  const at = [0];
  for (const m of moves) at.push(at.at(-1) + m.len / (m.rapid ? 100 : 12));
  return { moves, at, stations: n > 1 ? stations : [], diag: 5 };
}

test('a cut goes by evenly: always onward, to its end, and never a leap of the tool', () => {
  const p = program(), got = paceOf(p, { seconds: 20 }), total = p.at.at(-1);
  assert.equal(got.share.at(-1), 1);
  assert.ok(got.share.every((v, i) => !i || v >= got.share[i - 1]));
  assert.ok(got.step <= STEP, String(got.step));
  assert.ok(Math.abs(got.seconds - 20) < 0.1);
  // where the tool is by those shares, measured anew
  const lens = [0]; for (const m of p.moves) lens.push(lens.at(-1) + m.len);
  const along = (s) => { const t = s * total; let i = 0; while (i < p.moves.length - 1 && p.at[i + 1] <= t) i += 1; return lens[i] + p.moves[i].len * (t - p.at[i]) / (p.at[i + 1] - p.at[i]); };
  const where = got.share.map((s) => [along(s)]);
  assert.ok(largest(where) <= STEP * p.diag * 1.0001, `${largest(where)}`);
  const speeds = where.map((v, i) => (i ? v[0] - where[i - 1][0] : v[0]));
  assert.ok(largest(speeds.map((v) => [v])) < 0.45 * Math.max(...speeds), 'its speed does not change from one picture to the next');
  // a hole is seen for longer than its share of the way
  const inHole = where.filter(([v]) => { let i = 0; while (i < p.moves.length - 1 && lens[i + 1] <= v) i += 1; return p.moves[i].dz > 0; }).length;
  assert.ok(inHole / where.length > 2 * 3.6 / lens.at(-1), `${inHole} of ${where.length}`);
});
test('it takes longer where it would leap otherwise, up to what it may take', () => {
  const p = program(), short = paceOf(p, { seconds: 2, most: 30 });
  assert.ok(short.seconds > 3 && short.step <= STEP);
  assert.ok(paceOf(p, { seconds: 2, most: 2 }).step > STEP);
  // where the time is short, what goes quicker goes less so
  const q = { ...p, moves: p.moves.map((m, i) => ({ ...m, len: m.rapid ? 6 : m.len })) }, some = paceOf(q, { seconds: 14, most: 14 }), lens = q.moves.reduce((n, m) => n + m.len, 0) / q.diag / (14 * FPS);
  assert.ok(some.step < 2 * lens, `${some.step} ${lens}`);
});
test('a part that is turned over: each turn has its time, and no cut goes on meanwhile', () => {
  const p = program(3), got = paceOf(p, { seconds: 24 }), n = Math.round(TURN * FPS);
  for (const k of [1, 2]) {
    const mine = got.turn.map((t, i) => [t, i]).filter(([t]) => t && t.k === k);
    assert.equal(mine.length, n);
    assert.equal(mine.at(-1)[0].s, 1);
    assert.ok(mine.every(([, i]) => Math.abs(got.share[i] - p.at[p.stations[k].from] / p.at.at(-1)) < 1e-12));
  }
  assert.ok(got.share.every((v, i) => !i || v >= got.share[i - 1]));
});

test('a film goes on where it stopped: at the first picture that is missing or empty', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'film-'));
  assert.equal(have(d), 0);
  for (const [n, text] of [[0, 'a'], [1, 'b'], [2, ''], [3, 'd']]) fs.writeFileSync(path.join(d, `${String(n).padStart(6, '0')}.png`), text);
  assert.equal(have(d), 2);
  fs.writeFileSync(path.join(d, '000002.png'), 'c');
  assert.equal(have(d), 4);
  fs.rmSync(d, { recursive: true });
});
test('the words beside the film', () => {
  assert.equal(srt([{ at: 0, text: 'One.' }, { at: 90, text: 'Two.' }], 4000), '1\n00:00:00,000 --> 00:00:01,450\nOne.\n\n2\n00:00:01,500 --> 00:00:07,500\nTwo.\n');
});

test('a flash is found; what moves, and a page that changes once, is none', () => {
  const calm = Array.from({ length: 60 }, () => 0.1), at = (list) => { const s = [...calm]; for (const [i, v] of list) s[i] = v; return flashesIn(s); };
  assert.deepEqual(at([[20, 32], [21, 26]]), [[20, 21]]);
  assert.deepEqual(at([[20, 5], [30, 5]]), [[20, 30]]);
  assert.deepEqual(at([[20, 32]]), []);
  assert.deepEqual(at([[20, 5], [50, 5]]), []);
  assert.deepEqual(flashesIn(Array.from({ length: 60 }, (_v, i) => 4 + Math.sin(i))), []);
});
test('what is written for the upload: chapters only where they count', () => {
  const c = [{ at: 0.4, title: 'A' }, { at: 7, title: 'too soon' }, { at: 12.7, title: 'B' }, { at: 30, title: 'C' }, { at: 55, title: 'too late' }];
  assert.deepEqual(chaptersOf(c, 60).map((q) => q.title), ['A', 'B', 'C']);
  assert.deepEqual(chaptersOf(c.slice(0, 3), 60), []);
  const text = uploadText({ title: 'T', about: 'One. Two.', chapters: c, seconds: 60 });
  assert.match(text, /^T\n\nOne\. Two\.\n\nTry it in the browser: https:\/\/convomill\.pages\.dev\n\n0:00 A\n0:12 B\n0:30 C\n$/);
});

test('every film has its name, its title, a few plain sentences and a storyboard', async () => {
  const at = new URL('../../../online-copy/make-films/films/', import.meta.url), list = fs.readdirSync(at).filter((f) => f.endsWith('.mjs')), told = fs.readFileSync(new URL('../../../online-copy/make-films/README.md', import.meta.url), 'utf8');
  assert.equal(list.length, 6);
  for (const f of list) {
    const q = (await import(new URL(f, at))).default;
    assert.ok(q.title.length < 100 && q.about.split(/[.!?] /).length >= 3, f);
    assert.doesNotMatch(q.name, /[\\/:*?"<>|]/);
    assert.ok(told.includes(q.name), `${q.name} has no storyboard`);
  }
});

// ------------------------------------------------------------------ the 3D view
function view(film, light = () => 40) {
  const did = [], consts = { FRAMEBUFFER_COMPLETE: 1 }, page = createPage('<div id="v"></div>'), doc = page.document, due = [];
  const gl = new Proxy({}, { get: (_t, k) => (k in consts ? consts[k] : typeof k === 'string' && /^[A-Z0-9_]+$/.test(k) ? k : k === 'getExtension' ? () => null : k === 'getShaderParameter' || k === 'getProgramParameter' ? () => true : k === 'getError' ? () => 0 : k === 'getSyncParameter' ? () => 'UNSIGNALED' : (...a) => { did.push([k, ...a]); if (k === 'readPixels' && a[2] > 1) for (let j = 0; j < a[3]; j += 1) for (let i = 0; i < a[2]; i += 1) a[6].fill(light(a[0] + i, a[1] + j), 4 * (j * a[2] + i), 4 * (j * a[2] + i) + 4); return /^(create|fence|getUniform)/.test(String(k)) ? { k } : /^getAttrib/.test(String(k)) ? 0 : undefined; }) });
  doc.defaultView = { devicePixelRatio: 2, requestAnimationFrame: (f) => { due.push(f); return due.length; }, cancelAnimationFrame() {}, ...(film ? { convomillFilm: film } : {}) };
  const make = doc.createElement.bind(doc);
  doc.createElement = (t) => { const e = make(t); if (t === 'canvas') Object.assign(e, { getContext: (kind) => (/webgl/.test(kind) ? gl : null), clientWidth: 400, clientHeight: 250, width: 0, height: 0, addEventListener() {} }); return e; };
  const v = createViewer(doc.getElementById('v'), { controls: false, webgl2: true }), traced = [];
  let version = 0;
  v.setSolidPainter({ active: true, layered: true, get version() { return version; }, draw: (f) => { traced.push({ spots: f.spots || null, rays: f.rays, layer: !!f.layer, w: f.w, h: f.h, cut: did.filter((q) => q[0] === 'scissor').at(-1) }); } });
  return { v, traced, due, did, next: () => { version += 1; } };
}
test('where a picture is not even: at every step, also between two squares, and not where a wall only gets darker', () => {
  const w = 40, h = 24, px = new Uint8Array(4 * w * h), put = (x, y, v) => px.set([v, v, v, 255], 4 * (y * w + x));
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) put(x, y, 60 + 2 * x);
  assert.deepEqual(unevenSpots(px, w, h, { side: 8 }), []);
  put(10, 3, 255);
  assert.deepEqual(unevenSpots(px, w, h, { side: 8 }), [[8, 0, 8, 8]]);
  put(10, 3, 80); put(16, 12, 0);                // at the edge of its square: the one beside it, too
  assert.deepEqual(unevenSpots(px, w, h, { side: 8 }), [[8, 8, 16, 8]]);
  put(16, 12, 92); put(39, 23, 0);
  assert.deepEqual(unevenSpots(px, w, h, { side: 16 }), [[32, 16, 8, 8]]);          // (no farther than the picture goes)
});
test('for a film the view draws every picture whole: a ray for every pixel, in strips that are waited for, and all four wherever it is not even', () => {
  const film = { rows: 180 }, { v, traced, due, next, did } = view(film, (x, y) => (x === 500 && y === 300 ? 200 : 40));
  traced.length = 0; did.length = 0; next();
  v.redraw();
  assert.deepEqual(traced.map((t) => [t.rays, t.layer, t.w, t.h, t.spots]), [[1, true, 800, 500, null], [1, true, 800, 500, null], [1, true, 800, 500, null], [4, true, 800, 500, [[500, 296, 4, 4], [496, 300, 8, 4]]]]);
  assert.deepEqual(traced.slice(0, 3).map((t) => t.cut.slice(1)), [[0, 0, 800, 180], [0, 180, 800, 180], [0, 360, 800, 140]]);
  assert.equal(did.filter((q) => q[0] === 'readPixels').length, 4);
  assert.equal(v.filmed, true);
  // the same picture again takes nothing; the next one is drawn although the display has not said that it is done with the last
  v.redraw();
  assert.equal(traced.length, 4);
  next(); v.requestRedraw();
  due.splice(0).forEach((f) => f(0));
  assert.equal(traced.length, 8);
  // what is skipped is not drawn; four rays everywhere, to hold it against
  film.skip = true; next(); v.redraw();
  assert.equal(traced.length, 8);
  Object.assign(film, { skip: false, rays: 4 }); v.redraw();
  assert.deepEqual(traced.slice(8).map((t) => t.rays), [4, 4, 4]);
  // while nothing is taken all goes as always
  film.free = true; next(); v.redraw();
  assert.equal(v.filmed, false);
  v.destroy();
});
test('without a film nothing of that: the view is drawn as it always was', () => {
  const { v, traced, due, next } = view(null);
  traced.length = 0; next();
  v.redraw();
  assert.equal(v.filmed, false);
  assert.ok(traced.length <= 1 && traced.every((t) => t.h <= 500));
  // the display is not done with it: the next refresh asks again
  next(); v.requestRedraw();
  const n = traced.length;
  due.splice(0).forEach((f) => f(0));
  assert.equal(traced.length, n);
  assert.equal(due.length, 1);
  const was = v.looking;
  v.lookAt([1, 2, 3], { az: 10, el: 20, half: 4 });
  assert.deepEqual(v.looking, { p: [1, 2, 3], az: 10, el: 20, half: 4 });
  assert.equal(typeof was.half, 'number');
  v.destroy();
});
