// Tracing a photo and the ready-made shapes together, in the one big window of Build (page/build-by-hand/next_build_big.js), on a page made of nothing: a gasket is traced, and motors, bearings and rings are put on it.
// What each of them does by itself is in test_next_photo.mjs, test_build_free.mjs and test_next_ready.mjs; here it is that neither is in the other's way. test_build_both.py builds and cuts such parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage, Element0 } from '../../helpers/fake_page.mjs';
import { hands, windowOf } from '../../helpers/build_window.mjs';
import { dice, drawPhoto, gasket } from '../../helpers/drawn_photo.mjs';
import { buildBehind, buildBox, createDraft, newBuild, pythonOf, stopping } from '../../../page/build-by-hand/next_build.js';
import { buildScript, look } from '../../../page/build-by-hand/build_design.js';
import { grips, move } from '../../../page/build-by-hand/build_hands.js';
import { onPlate } from '../../../page/photo/photo_shapes.js';

const SHOT = drawPhoto({ w: 1200, h: 900, part: gasket(), camera: { lean: 6, way: 40, turn: 0 }, light: { uneven: 0.1 } }), kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); } };
Element0.prototype.getContext = function getContext() { return this.ctx1 || (this.ctx1 = { fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, drawImage: (img) => { this.img = img.img || img; }, getImageData: () => ({ data: new Uint8ClampedArray(this.img.data) }), putImageData() {} }); };
Element0.prototype.toBlob = function toBlob(ok) { ok(new Blob(['x'], { type: 'image/jpeg' })); };
const later = (ms = 1) => new Promise((ok) => { setTimeout(ok, ms); }), settle = async () => { for (let i = 0; i < 8; i += 1) await later(); }, until = async (what, f) => { for (let i = 0; i < 1500; i += 1) { if (f()) return; await later(20); } assert.fail(`never came: ${what}`); };
const FILE = { type: 'image/jpeg', size: 1000, arrayBuffer: async () => new ArrayBuffer(8) };

function page(units = 'inch', d = newBuild(units)) {
  const { document } = createPage('<html><body></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  document.defaultView = { Blob, createImageBitmap: async () => ({ width: SHOT.w, height: SHOT.h, data: SHOT.data }), ImageData: class { constructor(data, w, h) { Object.assign(this, { data, width: w, height: h }); } }, matchMedia: () => ({ matches: false }) };
  const win = windowOf(document), box = buildBox(el, d, { win, go() {}, changed() {} }), $ = (sel) => win.host.querySelector(sel), begins = (root, text) => root.querySelectorAll('button').find((b) => b.textContent.startsWith(text));
  document.body.append(box);
  const c = { document, win, d, box, $, photo: box.photo, plate: () => look(d.form).plate, h: () => { const P = c.plate(); return hands(document, win, P ? Math.max(P.L, P.W) : 4); },
    click: (root, text) => { const b = begins(root, text); assert.ok(b, `no button ${text}: ${root.textContent}`); b.fire('click', { detail: 1 }); }, has: (root, text) => !!begins(root, text), key: (k, more) => { win.host.focus(); c.h().key(k, more); },
    open: async () => { $('.ready').fire('click', { detail: 1 }); await settle(); }, shown: () => !!$('.rd') && !$('.rd').hidden,
    /** one of the table is held, to be put by the next press */
    hold: async (text) => { await c.open(); const f = $('.rd-find'); f.value = text; f.fire('input'); const b = $('.rd').querySelector('.rd-one'); assert.ok(b, `nothing is called ${text}`); b.fire('click', { detail: 1 }); await settle(); },
    /** where one that was found in the photo is, in the form's numbers */
    spot: (q) => onPlate(d.form.photo, d.form, q.kind === 'round' ? q.c : q.rect ? q.rect.at : q.pts[0]),
    edge: (on = true) => { if ((c.photo.mode === 'edge') !== on) $('.bp-edge').fire('click', { detail: 1 }); },
    /** the photo comes in, by its sheet, and its outline becomes the plate */
    traced: async () => { await c.photo.take(FILE); c.click(box.querySelector('.bp-row'), 'Use it'); await until('the edges', () => c.photo.found && !c.photo.busy); const q = c.photo.found.find((o) => o.inside < 0); c.h().press(...onPlate(d.form.photo, d.form, q.pts[0])); c.click($('.bp-offer'), 'Take it'); await later(20); return c; } };
  return c;
}
// (the photo of its own: the same numbers may stand in another order)
const plain = (form) => buildScript({ ...form, photo: undefined });
const errors = (form) => look(form).wrong.filter((q) => !q.warn).map((q) => q.text), near = (a, b, t, what = '') => assert.ok(Math.abs(a - b) <= t, `${what} ${a} is not ${b}`);

test('a bearing on a traced plate, a traced hole beside a motor: each is put, caught at and pressed as if the other were not there', async () => {
  const c = await page().traced(), { d } = c, round = c.photo.found.filter((q) => q.kind === 'round');
  assert.deepEqual([d.form.plate.form, c.photo.mode, round.length], ['free', 'edge', 4]);
  // the panel ends the pressing of edges, and Edge puts away the panel and what is held from it
  await c.open();
  assert.deepEqual([c.shown(), c.photo.mode], [true, '']);
  c.edge();
  assert.deepEqual([c.shown(), c.photo.mode, c.$('.ready').getAttribute('aria-expanded')], [false, 'edge', 'false']);
  const [mx, my] = c.plate().mid;
  await c.hold('608');
  assert.deepEqual([c.photo.mode, c.$('.bb-hint').textContent], ['', '608 bearing: press where its middle is']);
  c.edge();
  assert.deepEqual([c.$('.bb-hint').textContent, c.$('.ready').classList.contains('on')], ['Press an edge or a hole in the photo', false]);
  c.h().press(...c.spot(round[0]));
  assert.equal(d.form.shapes.length, 0, 'a press is for the photo, not for the bearing');
  c.key('Escape'); c.key('Escape');
  await c.hold('608');
  c.h().press(mx, my);
  assert.deepEqual([d.form.shapes.map((s) => s.kind), errors(d.form)], [['made'], []]);
  // a hole of the photo beside it
  c.edge();
  c.h().press(...c.spot(round[0]));
  if (c.has(c.$('.bp-offer'), 'Only this one')) c.click(c.$('.bp-offer'), 'Only this one');
  c.click(c.$('.bp-offer'), 'Take it');
  assert.deepEqual([d.form.shapes.map((s) => s.kind), errors(d.form)], [['made', 'hole'], []]);
  c.edge(false);
  // a ready-made one catches at the traced hole, a hole at the bearing, both at the middle of the outline
  const r = look(d.form), it = r.shapes[0], hole = r.shapes[1], tol = 0.05;
  assert.equal(Number(move(r, 0, [hole.v.x - it.v.x + 0.02, -0.4], [it.v.x, it.v.y], { tol }).set.x), Number(hole.s.x));
  assert.equal(Number(move(r, 1, [it.v.x - hole.v.x - 0.02, 0.3], [hole.v.x, hole.v.y], { tol }).set.x), Number(it.s.x));
  // a corner of the outline is pulled out: the plate's zero goes along, what lies on it stays where it is on the photo
  const before = c.photo.found.map((q) => c.spot(q)), at0 = d.form.shapes.map((s) => [Number(s.x), Number(s.y)]), P = c.plate(), low = [...grips(look(d.form), -1)].filter((g) => /^c/.test(g.id)).sort((a, b) => a.at[0] - b.at[0])[0];
  c.key('Escape');
  c.h().pull(low.at, [low.at[0] - 0.3, low.at[1]]);
  assert.ok(c.plate().L > P.L + 0.1);
  const by = d.form.shapes.map((s, i) => [Number(s.x) - at0[i][0], Number(s.y) - at0[i][1]]);
  assert.ok(by[0][0] > 0.1);
  near(by[1][0], by[0][0], 2e-4); near(c.spot(c.photo.found[0])[0] - before[0][0], by[0][0], 2e-4, 'the photo');
  c.key('z', { ctrlKey: true });
  assert.deepEqual(d.form.shapes.map((s) => [Number(s.x), Number(s.y)]), at0);
});

test('taken apart, a plain hole that has no limits of its own can be opened; its Python has both and is read back', async () => {
  const c = await page('mm').traced(), { d } = c;
  await c.hold('608');
  c.h().press(...c.plate().mid);
  const row = () => c.box.querySelector('.bd-rows');
  c.click(row(), 'Take apart');
  assert.deepEqual([d.form.shapes.map((s) => s.kind), d.tight.length], [['pocket', 'hole'], 1]);
  c.click(row(), look(d.form).shapes[1].title);
  assert.equal(d.picked, 1);
  await c.hold('nema 17');
  c.h().press(c.plate().mid[0] - 30, c.plate().mid[1]);
  const script = pythonOf(d, 'corner');
  for (const s of ['outline = drawn_face([', '# read from a photo, check it: ', 'motor = dict(', 'hold_size("hole", 22, tol(0, 0.021))']) assert.ok(script.includes(s), `${s}\n${script}`);
  const back = buildBehind(script);
  assert.equal(plain(back.form), plain(d.form));
  assert.deepEqual(back.form.photo, d.form.photo);
  assert.deepEqual(back.form.shapes.map((s) => s.kind), ['pocket', 'hole', 'made']);
});

test('one list at a time: the photo\u2019s menu, the panel and More put each other away; a photo that is dropped does, too', async () => {
  const c = page();
  await c.open();
  c.$('[data-tool="photo"]').fire('click', { detail: 1 });
  assert.deepEqual([c.shown(), c.$('.bp-menu').hidden], [false, false]);
  c.key('Escape');
  assert.equal(c.$('.bp-menu').hidden, true);
  c.$('[data-tool="more"]').fire('click', { detail: 1 });
  c.$('[data-tool="photo"]').fire('click', { detail: 1 });
  assert.deepEqual([c.win.host.querySelectorAll('.bb-more').map((e) => e.hidden)], [[true, false]]);
  c.key('Escape');
  await c.open();
  await c.photo.take(FILE);
  assert.deepEqual([c.shown(), c.photo.mode], [false, 'set']);
  // while its size is asked no other thing comes in its way
  await c.open();
  assert.equal(c.shown(), false);
  c.key('Escape');
  assert.equal(c.photo.mode, '');
  await c.open();
  assert.equal(c.shown(), true);
  c.key('Escape');
  assert.equal(c.shown(), false);
});

test('to the next page and back, and loaded anew: the outline, the photo, the motor and what was taken apart are all there', async () => {
  const c = await page().traced(), { d } = c, el = (tag, cls = '', text = '') => { const e = c.document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, shapes = () => d.form.shapes.map((s) => s.kind);
  await c.hold('608');
  c.h().press(...c.plate().mid);
  c.click(c.box.querySelector('.bd-rows'), 'Take apart');
  await c.hold('nema 17');
  c.h().press(c.plate().mid[0] - 1.2, c.plate().mid[1]);
  await c.open();
  const was = JSON.stringify([d.form, d.tight]);
  // (the list is made anew, the window is the same one)
  const again = buildBox(el, d, { win: c.win, go() {}, changed() {} });
  c.box.replaceWith(again);
  assert.deepEqual([c.shown(), JSON.stringify([d.form, d.tight]), again.querySelector('.bp-row').hidden, again.querySelectorAll('.bd-rows .bd-head').length], [false, was, false, 3]);
  assert.ok(c.photo.found.length > 4, 'its edges need not be looked for once more');
  c.edge();
  c.h().press(...c.spot(c.photo.found.find((q) => q.kind === 'round')));
  c.click(c.$('.bp-offer'), 'Take it');
  assert.ok(shapes().length > 3);
  c.key('Escape');
  while (shapes().length > 3) c.key('z', { ctrlKey: true });
  assert.equal(JSON.stringify([d.form, d.tight]), was);
  // out of the browser's store
  const store = new Map(), draft = createDraft({ get: (k, v) => store.get(k) ?? v, set: (k, v) => store.set(k, v) });
  draft.save(d);
  const n = page('inch', draft.load().d);
  await until('word of the photo', () => /not in this browser any more/.test(n.box.querySelector('.bp-row').textContent));
  assert.deepEqual([n.d.form.shapes, n.d.tight, n.d.form.plate.path], [d.form.shapes, d.tight, d.form.plate.path]);
  await n.hold('6001');
  n.h().press(n.plate().mid[0] + 1.2, n.plate().mid[1]);
  assert.equal(n.d.form.shapes.length, 4);
});

test('the bar: Ready-made and Photo are the first two, all the others follow, and it says where it goes on', () => {
  const c = page(), bar = c.$('.bb-tools'), names = bar.querySelectorAll('button').map((b) => b.textContent);
  assert.deepEqual(names, ['Ready-made', 'Photo', 'Hole', 'Row / circle of holes', 'Pocket', 'Slot', 'Step', 'Raised pad', 'Text', 'More']);
  Object.assign(bar, { clientWidth: 360, scrollWidth: 560 });
  const seen = () => ['before', 'after'].map((k) => bar.classList.contains(k));
  bar.onscroll();
  assert.deepEqual(seen(), [false, true]);
  bar.scrollLeft = 100; bar.onscroll();
  assert.deepEqual(seen(), [true, true]);
  bar.scrollLeft = 200; bar.onscroll();
  assert.deepEqual(seen(), [true, false]);
});

const THINGS = ['608', '6001', 'nema 17', 'nema 23', 'o-ring 20 x 2', 'fan 40', 'dowel', 'M5'];
test('put, turned, traced, undone, in the other unit, read back: in any order', async (t) => {
  const c = await page().traced(), { d } = c, SEEDS = Number(process.env.SEEDS || 3), STEPS = Number(process.env.STEPS || 45), state = () => JSON.stringify({ form: d.form, tight: d.tight || [] });
  const store = new Map(), draft = createDraft({ get: (k, v) => store.get(k) ?? v, set: (k, v) => store.set(k, v) });
  const rounds = c.photo.found.filter((q) => q.inside >= 0);
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const rnd = dice(1000 + seed), any = (l) => l[Math.floor(rnd() * l.length)], done = [], count = {}, first = state();
    let steps = 0;
    const row = () => c.box.querySelector('.bd-rows'), pick = (i) => { c.edge(false); if (d.picked !== i) c.box.querySelectorAll('.bd-head').filter((b) => !b.parentNode.classList.contains('bp-row'))[i + 1].click(); }, some = () => Math.floor(rnd() * d.form.shapes.length);
    const WAYS = {
      async put() { await c.hold(any(THINGS)); const P = c.plate(); c.h().press(P.left + (0.15 + 0.7 * rnd()) * P.L, P.front + (0.15 + 0.7 * rnd()) * P.W); },
      turn() { if (!d.form.shapes.length) return; pick(some()); c.key('r'); },
      trace() { c.edge(); c.h().press(...c.spot(any(rounds))); if (!c.$('.bp-offer').hidden) { if (rnd() < 0.7 && c.has(c.$('.bp-offer'), 'Only this one')) c.click(c.$('.bp-offer'), 'Only this one'); c.click(c.$('.bp-offer'), 'Take it'); } },
      undo() { for (let n = 1 + Math.floor(3 * rnd()); n > 0 && !c.$('.back').disabled && state() !== first; n -= 1) c.key('z', { ctrlKey: true }); },
      both() { const was = state(); if (c.$('.back').disabled || was === first) return; c.key('z', { ctrlKey: true }); c.key('y', { ctrlKey: true }); assert.equal(state(), was, 'undone and done again'); },
      unit() { pick(-1); c.click(c.box, d.form.units === 'mm' ? 'in' : 'mm'); },
      zero() { pick(-1); c.click(c.box, d.form.from === 'middle' ? 'Left front corner' : 'Middle'); },
      move() { const i = d.form.shapes.findIndex((s) => s.kind === 'made'); if (i < 0) return; pick(i); const { v } = look(d.form).shapes[i], P = c.plate(); if (v.x > P.left && v.x < P.right) c.h().pull([v.x, v.y], [v.x + 0.1 * P.L * (rnd() - 0.5), v.y + 0.1 * P.W * (rnd() - 0.5)]); },
      copy() { if (!d.form.shapes.length || d.form.shapes.length > 14) return; pick(some()); c.click(row(), 'Copy'); },
      apart() { const i = d.form.shapes.findIndex((s) => s.kind === 'made'); if (i < 0) return; pick(i); if (c.has(row(), 'Take apart')) c.click(row(), 'Take apart'); },
      remove() { if (!d.form.shapes.length) return; pick(some()); c.key('Delete'); },
      look() { c.edge(false); const b = c.$('.bb-side').querySelectorAll('button'); b[1].click(); b[0].click(); },
      back() {
        const again = draft.save(d) || draft.load().d;
        assert.deepEqual([JSON.parse(JSON.stringify(again.form)), again.tight || []], [JSON.parse(JSON.stringify(d.form)), d.tight || []], 'kept in the browser');
        // (what lies wrong is left out: such a part has no Python yet)
        const good = { ...d, form: { ...d.form, shapes: [...d.form.shapes] } };
        for (let q = look(good.form).wrong.find((o) => !o.warn && o.i >= 0); q; q = look(good.form).wrong.find((o) => !o.warn && o.i >= 0)) good.form.shapes.splice(q.i, 1);
        if (stopping(good)) return;
        const got = buildBehind(pythonOf(good, 'corner'));
        assert.ok(got, 'its Python is read back');
        assert.equal(plain(got.form), plain(good.form));
        count.shapes = (count.shapes || 0) + good.form.shapes.length;
        assert.deepEqual(got.form.photo, d.form.photo);
        count.read = (count.read || 0) + 1;
      },
    };
    for (let n = 0; n < STEPS; n += 1) {
      const what = any(['put', 'put', 'turn', 'trace', 'trace', 'undo', 'both', 'unit', 'zero', 'move', 'copy', 'apart', 'remove', 'look', 'back', 'back']);
      done.push(what); count[what] = (count[what] || 0) + 1;
      try {
        await WAYS[what]();
        await later(0);
        steps += 1;
        const r = look(d.form), k = d.form.units === 'mm' ? 25.4 : 1;
        assert.ok(r.plate && r.plate.fig.free, 'the outline is still there');
        assert.equal(c.box.querySelectorAll('.bd-rows .bd-head').length, d.form.shapes.length);
        // where a hole was read, there it still is in the photo, whatever the unit and wherever the zero
        for (const it of r.shapes) if (it.s.read && it.kind === 'hole' && it.s.lay === 'one') { const off = Math.min(...rounds.map((q) => { const p = c.spot(q); return Math.hypot(p[0] - it.v.x, p[1] - it.v.y); })); if (off < 0.2 * k) assert.ok(off < 0.02 * k, `a traced hole lies ${off} beside the photo`); }
      } catch (e) { e.message = `seed ${seed}, ${done.join(' ')}: ${e.message}`; throw e; }
    }
    WAYS.back();
    // all the way back, and forth again
    c.edge(false);
    const last = state();
    let n = 0;
    while (!c.$('.back').disabled && state() !== first && n < 300) { c.key('z', { ctrlKey: true }); n += 1; }
    assert.equal(state(), first, `seed ${seed}: undone to the beginning`);
    for (; n > 0; n -= 1) c.key('y', { ctrlKey: true });
    assert.equal(state(), last, `seed ${seed}: and done again`);
    while (!c.$('.back').disabled && state() !== first) c.key('z', { ctrlKey: true });
    t.diagnostic(`seed ${seed}: ${steps} steps, ${JSON.stringify(count)}`);
  }
});
