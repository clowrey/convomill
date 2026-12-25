// A photo becomes a true plan (page/photo/photo_flat.js): corners, sheets, the lens, how high the part's face lies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { apply3, bendOf, bent, byLine, bySheet, distanceSays, filmFocal, flatten, homography, inverse3, looksBigger, ordered, rasterFor, fromRaster, inRaster, sameLook, straight, toPicture, toPlan, whichSheet } from '../../../page/photo/photo_flat.js';
import { drawPhoto, dice } from '../../helpers/drawn_photo.mjs';

const near = (a, b, tol, say = '') => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${say} ${a} is not ${b}`));
/** only where the corners are, without a picture */
function corners(more) { const p = drawPhoto({ ...more, w: 40, h: 30, noise: 0, fine: 1 }), k = 50; return { pic: { w: 2000, h: 1500 }, quad: p.corners.map((c) => c.map((v) => v * k)), see: (q) => p.see(q).map((v) => v * k) }; }

test('four places to four others and back, also when they are far apart', () => {
  const from = [[-100, 80], [100, 80], [100, -80], [-100, -80]], to = [[310, 205], [1480, 260], [1390, 1120], [240, 1010]], H = homography(from, to);
  from.forEach((p, i) => near(apply3(H, p), to[i], 1e-6));
  to.forEach((p, i) => near(apply3(inverse3(H), p), from[i], 1e-6));
  assert.equal(homography([[0, 0], [1, 1], [2, 2], [3, 3]], to), null);
  // of more than four the best for all
  const rnd = dice(4), many = Array.from({ length: 30 }, () => [200 * rnd() - 100, 160 * rnd() - 80]), G = homography(many, many.map((p) => apply3(H, p).map((v) => v + 0.4 * (rnd() - 0.5))));
  many.forEach((p) => near(apply3(G, p), apply3(H, p), 0.4));
});

test('a line of a known length: straight from above everything is in scale', () => {
  const m = byLine({ w: 1000, h: 800 }, [200, 400], [700, 400], 100);
  near(toPlan(m, [500, 400]), [0, 0], 1e-9);
  near(toPlan(m, [700, 300]), [40, 20], 1e-9);
  near(toPicture(m, [40, 20]), [700, 300], 1e-9);
  assert.equal(byLine({ w: 1000, h: 800 }, [200, 400], [200, 401], 100), null);
  assert.equal(byLine({ w: 1000, h: 800 }, [200, 400], [500, 400], 0), null);
});

test('a sheet at an angle: which one it is, which way it lies, and true places on it', () => {
  for (const [sheet, id] of [[[279.4, 215.9], 'letter'], [[215.9, 279.4], 'letter'], [[297, 210], 'a4'], [[210, 297], 'a4']]) for (const lean of [0, 12, 28, 40]) {
    const { pic, quad, see } = corners({ sheet, camera: { lean, way: 70, turn: 9, high: 520 } }), which = whichSheet(pic, quad, 26), m = bySheet(pic, quad, which.size, { focal: 26 });
    assert.deepEqual([which.id, which.sure, which.size], [id, true, sheet], `${id} at ${lean}`);
    assert.ok(Math.abs(m.high - 520) < 0.5 && Math.abs(m.lean - lean) < 0.1, `${m.high} ${m.lean}`);
    for (const p of [[0, 0], [60, -80], [-90, 40]]) near(toPlan(m, see(p)), p, 1e-3);
  }
  // the corners may be said in any order; what is no sheet is none
  const { pic, quad } = corners({ camera: { lean: 20 } });
  assert.deepEqual(ordered([quad[2], quad[0], quad[3], quad[1]]), ordered(quad));
  assert.equal(ordered([[0, 0], [100, 0], [50, 20], [50, 100]]), null);
  assert.equal(bySheet(pic, [[0, 0], [1, 0], [1, 1], [0, 1]], [100, 100]), null);
});

test('a thick part stands nearer to the camera: with its thickness its face is true, by the lens or by how far away the phone was', () => {
  const thick = 19, { pic, quad, see } = corners({ camera: { lean: 22, way: 140, high: 400 } }), size = [279.4, 215.9], at = [[-70, -45, thick], [75, 50, thick]], far = (m) => { const [a, b] = at.map((p) => toPlan(m, see(p))); return Math.hypot(a[0] - b[0], a[1] - b[1]); }, truth = Math.hypot(145, 95);
  const flat = bySheet(pic, quad, size, { focal: 26 });
  assert.ok(Math.abs(100 * (far(flat) / truth - 1) - looksBigger(400, thick)) < 0.6, 'as much too big as it says');
  for (const more of [{ focal: 26 }, { far: 400 }, { far: 400, focal: 50 }]) { const m = bySheet(pic, quad, size, { ...more, thick }); at.forEach((p) => near(toPlan(m, see(p)), p.slice(0, 2), 0.02)); }
  // a guess that is off by a tenth leaves a tenth of it
  assert.ok(Math.abs(far(bySheet(pic, quad, size, { far: 440, thick })) / truth - 1) < 0.007);
});

test('the lens: its bend comes out of the edges of the sheet, and goes back and forth', () => {
  const pic = { w: 2000, h: 1500 };
  for (const bend of [-0.08, 0.04, 0.12]) {
    for (const p of [[10, 20], [1900, 1400], [1000, 760]]) near(straight(pic, bend, bent(pic, bend, p)), p, 1e-5);
    const rnd = dice(9), sides = [[[200, 150], [1800, 220]], [[1800, 220], [1700, 1380]], [[1700, 1380], [260, 1300]], [[260, 1300], [200, 150]]].map(([a, b]) => Array.from({ length: 90 }, (_v, i) => bent(pic, bend, [a[0] + (b[0] - a[0]) * i / 89, a[1] + (b[1] - a[1]) * i / 89]).map((v) => v + 0.3 * (rnd() - 0.5))));
    const got = bendOf(pic, sides);
    assert.ok(Math.abs(got.bend - bend) < 0.004, `${bend}: ${got.bend}`);
  }
  const line = [[[0, 0], [100, 0]], [[100, 0], [100, 80]]].map(([a, b]) => Array.from({ length: 30 }, (_v, i) => [a[0] + (b[0] - a[0]) * i / 29, a[1] + (b[1] - a[1]) * i / 29]));
  assert.equal(bendOf(pic, line).bend, 0);
});

test('the picture drawn anew: as fine as it is, no further than the sheet and what is round it, empty where nothing is seen', () => {
  const p = drawPhoto({ w: 400, h: 300, camera: { lean: 25 }, noise: 0, fine: 1 }), m = bySheet(p, p.corners, [279.4, 215.9], { focal: 26 }), r = rasterFor(m), out = flatten(m, p.data, r);
  assert.ok(r.w / r.s < 1.15 * 279.4 && r.w <= 1600 && out.length === 4 * r.w * r.h);
  near(inRaster(r, fromRaster(r, [33, 44])), [33, 44], 1e-9);
  const at = (q) => { const [x, y] = inRaster(r, q).map(Math.floor); return out[4 * (y * r.w + x)]; };
  assert.ok(at([0, 0]) > 200 && at([-130, 100]) > 200 && at([-147, 0]) < 150);
  const line = byLine(p, [0, 0], [100, 0], 50), r2 = rasterFor(line, 200);
  assert.deepEqual([r2.w, r2.h], [200, 150]);
});

test('the lens that a phone writes into its picture', () => {
  // a JPEG's beginning with the one note that is read
  const b = new Uint8Array(200), v = new DataView(b.buffer);
  v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1); v.setUint16(4, 120); v.setUint32(6, 0x45786966);
  const t = 12; v.setUint16(t, 0x4949); v.setUint16(t + 2, 42, true); v.setUint32(t + 4, 8, true);
  v.setUint16(t + 8, 1, true); v.setUint16(t + 10, 0x8769, true); v.setUint16(t + 12, 4, true); v.setUint32(t + 14, 1, true); v.setUint32(t + 18, 40, true);
  v.setUint16(t + 40, 1, true); v.setUint16(t + 42, 0xa405, true); v.setUint16(t + 44, 3, true); v.setUint32(t + 46, 1, true); v.setUint16(t + 50, 24, true);
  assert.equal(filmFocal(b), 24);
  assert.equal(filmFocal(new Uint8Array([1, 2, 3])), 0);
  assert.equal(filmFocal(b.subarray(0, 30)), 0);
});

test('a sheet that is another one: which look alike, and what the distance of the phone says', () => {
  assert.deepEqual([sameLook('a4'), sameLook('letter')].map((l) => l.map(([id]) => id).join()), ['a3,a5', '']);
  // an A5 pad, the phone 300 mm over it, taken for an A4 sheet
  const { pic, quad } = corners({ sheet: [210, 148], camera: { lean: 6, way: 100, high: 300 } }), t = (mm) => `${Math.round(mm / 10)} cm`, says = (more, focal = 26) => distanceSays({ ...pic, focal }, quad, { how: 'sheet', size: [297, 210], sheet: 'a4', bend: 0, far: 0, ...more }, t);
  assert.equal(says({}), '', 'nobody has said how far it was, and 42 cm can be');
  assert.equal(says({ far: 300 }), 'With this sheet the phone was 42 cm away, not 30 cm. With A5 it fits. Check it by one size that you know.');
  assert.equal(says({ far: 415 }), '');
  assert.equal(says({ far: 300, size: [210, 148], sheet: 'a5' }), '');
  assert.match(says({ size: [2100, 1480], sheet: 'own' }), /^Was the phone really 300 cm away\? If not, it is another sheet\./);
  assert.equal(distanceSays(pic, null, { how: 'line' }, t), '');
});
