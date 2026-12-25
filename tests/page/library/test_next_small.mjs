// The small pictures of the parts: the painter (page/library/small_paint.js), and when the page draws, asks and hands in (page/library/next_small.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { HIGH, WIDE, meshOfField, paint, png, smallOf } from '../../../page/library/small_paint.js';
import { createSmall } from '../../../page/library/next_small.js';

/** a block x y z, each face with its own points */
function box([x, y, z]) {
  const c = [[0, 0, 0], [x, 0, 0], [x, y, 0], [0, y, 0], [0, 0, z], [x, 0, z], [x, y, z], [0, y, z]], sides = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  return { units: 'mm', bounds: { min: [0, 0, 0], max: [x, y, z] }, verts: Float64Array.from(sides.flat().flatMap((i) => c[i])), tris: Uint32Array.from(sides.flatMap(() => [0, 1, 2, 0, 2, 3])), edges: [], faces: sides.map(() => ({ kind: 'plane', v: 4, t: 2 })),
    setups: [{ name: 'top', face: '+Z', origin: 'corner' }, { name: 'end', face: '+X', origin: 'corner' }], threads: [], holding: [], notes: [], engravings: [] };
}
const at = (s, x, y) => s[y * WIDE + x], seen = (s) => { let [a, b, c, d] = [WIDE, -1, HIGH, -1]; s.forEach((v, i) => { if (v) { const x = i % WIDE, y = (i - x) / WIDE; a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); } }); return [a, b, c, d]; };

test('a part fills the picture, light on dark, its top the lightest', () => {
  const s = smallOf(box([60, 40, 20]), 'top'), [a, b, c, d] = seen(s);
  assert.equal(s.length, WIDE * HIGH);
  assert.ok((a <= 5 && b >= WIDE - 6) || (c <= 5 && d >= HIGH - 6), 'it reaches from edge to edge');
  assert.ok(a >= 2 && c >= 2 && b <= WIDE - 3 && d <= HIGH - 3, 'with a little room round it');
  assert.equal(at(s, 1, 1), 0);
  const all = [...s].filter(Boolean), top = at(s, WIDE >> 1, c + 14);
  assert.ok(top >= 24 && top === Math.max(...all), 'the top is light');
  assert.ok(at(s, a + 8, (c + d) >> 1) < top - 5 && at(s, b - 8, (c + d) >> 1) < top - 5, 'both walls are darker than it');
  assert.ok(new Set(all).size > 6, 'soft edges');
  assert.notDeepEqual(smallOf(box([60, 40, 20]), 'end'), s, 'another setup: another side is up');
  assert.deepEqual(smallOf(box([60, 40, 20]), 'gone'), s, 'one that is not there any more: the first');
});

test('a cut block: a pocket is seen, and through a hole the ground', () => {
  const w = 60, h = 40, z = new Float32Array(w * h).fill(1), put = (x0, x1, y0, y1, v) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) z[y * w + x] = v; };
  const field = { lo: [0, 0, -5], span: [6, 4, 6], w, h, z }, plain = paint({ field, bottom: 0.7 });
  put(10, 30, 10, 30, 0.8);
  const pocket = paint({ field, bottom: 0.7 });
  put(35, 55, 10, 30, -5);
  const hole = paint({ field, bottom: 0.7 }), ground = (s) => [...s].filter((v) => !v).length;
  assert.ok(pocket.some((v, i) => v < plain[i] - 4));
  assert.ok(Math.abs(ground(pocket) - ground(plain)) < 5 && ground(hole) > ground(plain) + 300, `${ground(plain)} ${ground(pocket)} ${ground(hole)}`);
  assert.ok(Math.min(...meshOfField(field, 0.7).mesh.filter((_v, i) => i % 3 === 2)) > 0.69, 'nothing hangs under the block');
  assert.equal(paint({ field: { ...field, z: z.map(() => -5) }, bottom: 0.7 }), null);
});

test('its file is a small PNG with the very shades', async () => {
  const s = smallOf(box([60, 40, 20])), b = Buffer.from(await png(s));
  assert.equal(b.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20), b[24], b[25]], [WIDE, HIGH, 8, 3]);
  assert.ok(b.length < 3000, `${b.length}`);
  const i = b.indexOf('IDAT'), rows = inflateSync(b.subarray(i + 4, i + 4 + b.readUInt32BE(i - 4)));
  assert.deepEqual([...rows.subarray(1, WIDE + 1)], [...s.subarray(0, WIDE)]);
  assert.equal(rows.length, (WIDE + 1) * HIGH);
});

// ------------------------------------------------------------------ the page
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => { setImmediate(r); }); };
function page(more = {}) {
  const tile = () => ({ img: null, querySelector() { return this.img; }, append(i) { i.remove = () => { this.img = null; }; this.img = i; }, get src() { return this.img ? this.img.src : ''; } });
  globalThis.document = { createElement: () => ({}) };
  const log = [], it = { tile, log, button: tile(), said: { ok: true, v: 'aa', of: 'part', there: false, draw: true }, now: { name: 'A.ngc', version: 1 }, built: { v: 'aa', made: box([3, 2, 1]), setup: 'top' }, cut: null, may: true, timers: [], ...more };
  it.ctx = { get: async (u) => { log.push(u); return it.said; }, post: async (_u, b) => { log.push([b.name, b.v, b.data.length > 200]); return { ok: true }; }, may: () => it.may, open: () => it.now, part: () => it.built, cut: () => it.cut,
    later: (f) => it.timers.push(f), wait: async () => {}, load: async (u) => { log.push(u); return `blob:${u}`; } };
  it.small = createSmall(it.button, it.ctx);
  return it;
}
const ASK = '/api/catalog/small?name=A.ngc';

test('a part without a picture is drawn once, shown and handed in', async () => {
  const p = page();
  p.small.changed();
  await p.small.changed();
  assert.deepEqual(p.log, [ASK, ['A.ngc', 'aa', true]]);
  assert.match(p.button.src, /^data:image\/png;base64,iVBOR/);
  await p.small.changed();
  assert.deepEqual(p.log.slice(2), [ASK], 'not drawn again');
  const row = p.tile();
  p.small.row(row, { name: 'A.ngc', small: 'aa' });
  assert.equal(row.src, p.button.src, 'and the list has it at once');
});

test('who may only look hands nothing in; one that is there is only asked for', async () => {
  const p = page({ may: false });
  await p.small.changed();
  assert.deepEqual([p.log, p.button.src.slice(0, 5)], [[ASK], 'data:']);
  const q = page({ said: { ok: true, v: 'bb', of: 'part', there: true, draw: false } });
  await q.small.changed();
  assert.deepEqual([q.log, q.button.src], [[ASK, `${ASK}&v=bb`], `blob:${ASK}&v=bb`]);
});

test('never the picture of another part', async () => {
  const p = page({ built: { v: 'old', made: box([3, 2, 1]), setup: 'top' } });
  await p.small.changed();
  assert.deepEqual([p.log, p.button.src], [[ASK], ''], 'the part that is built is not the one that is kept');
  p.built = { ...p.built, v: 'aa' };
  await p.small.changed();
  assert.ok(p.button.src);
  p.said = { ...p.said, v: 'cc' };                          // made anew
  p.built = null;
  await p.small.changed();
  assert.equal(p.button.src, '');
  p.built = { v: 'cc', made: box([1, 1, 1]), setup: 'top' };
  await p.small.changed();
  assert.ok(p.button.src);
  p.now = { name: 'B.ngc', version: 2 };                    // another program: gone at once
  p.small.changed();
  assert.equal(p.button.src, '');
  p.now = null;
  await p.small.changed();
  assert.equal(p.button.src, '');
});

test('a program without a part waits for its cut, and gives up', async () => {
  const p = page({ said: { ok: true, v: 'dd', of: 'cut', there: false, draw: true }, built: null });
  await p.small.changed();
  assert.deepEqual([p.button.src, p.timers.length], ['', 1]);
  p.cut = { field: { lo: [0, 0, 0], span: [2, 2, 1], w: 4, h: 4, z: new Float32Array(16).fill(1) }, bottom: 0 };
  await p.timers.pop()();
  assert.deepEqual([p.button.src.slice(0, 5), p.log.at(-1)], ['data:', ['A.ngc', 'dd', true]]);
  const q = page({ said: p.said, built: null });
  await q.small.changed();
  let n = 0;
  while (q.timers.length) { n += 1; await q.timers.pop()(); }
  assert.equal(n, 5);
});

test('only rows that are seen are asked for, each address once', async () => {
  let look = null;
  globalThis.IntersectionObserver = class { constructor(f) { look = f; this.on = new Set(); } observe(e) { this.on.add(e); } unobserve(e) { this.on.delete(e); } };
  try {
    const p = page(), a = p.tile(), b = p.tile(), none = p.tile(), again = p.tile();
    p.small.row(a, { name: 'A 1.ngc', small: 'a1' }); p.small.row(b, { name: 'B.ngc', small: 'b1' }); p.small.row(none, { name: 'C.ngc', small: '' });
    await settle();
    assert.deepEqual(p.log, []);
    look([{ target: a, isIntersecting: true }, { target: b, isIntersecting: false }]);
    await settle();
    assert.deepEqual([p.log, a.src, b.src, none.src], [['/api/catalog/small?name=A%201.ngc&v=a1'], 'blob:/api/catalog/small?name=A%201.ngc&v=a1', '', '']);
    p.small.row(again, { name: 'A 1.ngc', small: 'a1' });
    assert.equal(again.src, a.src, 'the list is drawn anew for each letter that is typed: they are there at once');
    assert.equal(p.log.length, 1);
  } finally { delete globalThis.IntersectionObserver; }
});

test('on a phone the name beside the picture has room for its words: in one line it was three letters', () => {
  const css = readFileSync(new URL('../../../page/next_sections.css', import.meta.url), 'utf8'), phone = css.slice(css.indexOf('@media (max-width: 420px)')), rule = /#top #prog-name \{([^}]*)\}/.exec(phone);
  assert.ok(rule);
  for (const q of [/line-clamp: 3/, /white-space: normal/, /overflow-wrap: anywhere/]) assert.match(rule[1], q);
});
