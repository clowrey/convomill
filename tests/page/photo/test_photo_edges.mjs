// What is found in a photo (page/photo/photo_edges.js, photo_work.js): photos drawn in code (tests/helpers/drawn_photo.mjs) of a plate whose sizes are known, at an angle, with noise, a shadow, uneven light and the lens's bend.
// Held to: sizes within 0.5 percent, middles of holes within 0.01 in on a part 6 in long. A 1/4 in hole in a hard shadow is the worst of it: 3 percent small.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bySheet, whichSheet } from '../../../page/photo/photo_flat.js';
import { circleOf, findSheet, greyOf, outlineOf } from '../../../page/photo/photo_edges.js';
import { createPhotoWork } from '../../../page/photo/photo_work.js';
import { PLATE, dice, drawPhoto, disc, plate, slab, without } from '../../helpers/drawn_photo.mjs';

const IN = 25.4;
/** as the page does it: open, take the sheet, draw it anew, find: {sheet, map, found} */
function read(photo, thick = 0) {
  const got = [], work = createPhotoWork((m) => got.push(m));
  work({ do: 'open', no: 1, w: photo.w, h: photo.h, data: photo.data.buffer.slice(0) });
  const { sheet } = got.pop();
  assert.ok(sheet, 'the sheet is found');
  photo.corners.forEach((c) => assert.ok(Math.min(...sheet.quad.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1]))) < 0.5, `a corner is off: ${c}`));
  const which = whichSheet(photo, sheet.quad, 26, sheet.bend), map = bySheet(photo, sheet.quad, which.size, { bend: sheet.bend, focal: 26, thick });
  assert.equal(which.id, 'letter');
  work({ do: 'flat', no: 2, map, thick, quad: sheet.quad });
  return { sheet, map, found: got.pop().found };
}
const off = (is, was) => Math.abs(is / was - 1) * 100;
/** the plate of the tests in what was found; small: how many percent a 17/64 hole may be off */
function held({ found }, { small = 1, wide = 0.015 } = {}) {
  const outer = found.find((q) => q.inside < 0 && q.rect), rounds = found.filter((q) => q.kind === 'round');
  assert.ok(outer, 'the outline is found');
  assert.ok(off(outer.rect.w, PLATE.w) < 0.5 && off(outer.rect.h, PLATE.h) < 0.5, `outline ${outer.rect.w / IN} x ${outer.rect.h / IN}`);
  assert.ok(Math.abs(outer.rect.r - PLATE.r) < 0.6, `corners ${outer.rect.r / IN}`);
  for (const [x, y, d] of PLATE.holes) {
    const h = rounds.find((q) => Math.hypot(q.c[0] - x, q.c[1] - y) < 0.01 * IN);
    assert.ok(h, `the hole at ${x / IN}, ${y / IN} is there, to a hundredth: ${rounds.map((q) => q.c.map((v) => (v / IN).toFixed(3))).join(' | ')}`);
    assert.ok(off(2 * h.r, d) < (d > 20 ? 0.5 : small), `a hole of ${d / IN} came out ${2 * h.r / IN}`);
  }
  for (const [name, [x, y, w, h]] of Object.entries({ slot: PLATE.slot, pocket: PLATE.pocket })) {
    const q = found.find((o) => o.rect && Math.hypot(o.rect.at[0] - x, o.rect.at[1] - y) < 0.02 * IN);
    assert.ok(q, `the ${name} is there`);
    const [a, b] = [q.rect.w, q.rect.h].sort((u, v) => u - v);
    assert.ok(Math.abs(a - Math.min(w, h)) < wide * IN && Math.abs(b - Math.max(w, h)) < 0.012 * IN, `${name} ${a / IN} x ${b / IN}`);
  }
}

test('from nearly straight above, in good light', () => { const r = read(drawPhoto({ w: 1200, h: 900, part: plate(), camera: { lean: 2, turn: 3 } })); held(r); assert.equal(r.found.length, 8, 'the outline, five holes, a slot, a pocket, and nothing else'); });

test('at an angle, with noise, a hard shadow and half of the light gone at one side', () => held(read(drawPhoto({ w: 1600, h: 1200, part: plate(), camera: { lean: 18, way: 200, turn: 7 }, light: { uneven: 0.45, shadow: 0.5 }, noise: 6 })), { small: 3, wide: 0.02 }));

test('at 30 degrees, through a lens that bends its lines', () => { const r = read(drawPhoto({ w: 1600, h: 1200, part: plate(), camera: { lean: 30, way: 60, turn: -12, high: 450 }, light: { uneven: 0.4 }, noise: 4, bend: 0.03 })); assert.ok(Math.abs(r.sheet.bend - 0.03) < 0.006, `${r.sheet.bend}`); held(r, { small: 1.2 }); });

test('a part half an inch thick: its upper rims count, not the lower ones that stand out more', () => {
  const photo = drawPhoto({ w: 2000, h: 1500, part: plate(), thick: 12.7, camera: { lean: 15, way: 120, high: 500 } });
  held(read(photo, 12.7), { small: 2.5 });
  // when nobody says how thick it is, it comes out too big, by as much as the page says it will
  const outer = read(photo).found.find((q) => q.inside < 0);
  assert.ok(Math.max(outer.rect ? outer.rect.w : 0, ...outer.pts.map((p) => 2 * Math.abs(p[0]))) > 1.02 * PLATE.w);
});

test('nothing to be found: no sheet, no part, a blank picture', () => {
  const blank = { w: 300, h: 200, data: new Uint8ClampedArray(300 * 200 * 4).fill(200) }, got = [], work = createPhotoWork((m) => got.push(m));
  assert.equal(findSheet(greyOf(blank.data, 300, 200), 300, 200), null);
  // only noise, and a bench without paper
  const rnd = dice(5), noisy = Uint8ClampedArray.from({ length: 300 * 200 * 4 }, () => 120 + 30 * rnd());
  assert.equal(findSheet(greyOf(noisy, 300, 200), 300, 200), null);
  const bare = drawPhoto({ w: 500, h: 380, part: disc(0, 0, 60), sheet: [0.1, 0.1] });
  assert.equal(findSheet(greyOf(bare.data, 500, 380), 500, 380), null, 'a round part is no sheet');
  // a sheet with nothing on it
  const only = drawPhoto({ w: 800, h: 600, camera: { lean: 8 } });
  assert.deepEqual(read(only).found.map((q) => q.pts[0]), []);
  work({ do: 'flat', no: 1, map: null });
  assert.deepEqual(got, [{ no: 1, none: true }], 'no picture was opened');
});

test('corners put by hand go to the edges that are near them; where there are none they stay', () => {
  const p = drawPhoto({ w: 1000, h: 750, camera: { lean: 14 } }), got = [], work = createPhotoWork((m) => got.push(m));
  work({ do: 'open', no: 1, w: p.w, h: p.h, data: p.data.buffer, look: false });
  assert.equal(got.pop().sheet, null);
  work({ do: 'snap', no: 2, quad: p.corners.map(([x, y], i) => [x + [7, -6, 5, -8][i], y + [-5, 6, 7, 4][i]]), reach: 14 });
  const { quad } = got.pop().sheet;
  p.corners.forEach((c) => assert.ok(Math.min(...quad.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1]))) < 0.3));
  work({ do: 'snap', no: 3, quad: [[300, 300], [700, 300], [700, 450], [300, 450]], reach: 14 });
  assert.equal(got.pop().sheet, null);
});

test('lines and arcs out of points that jump about', () => {
  const rnd = dice(3), jump = (p) => [p[0] + 0.3 * (rnd() - 0.5), p[1] + 0.3 * (rnd() - 0.5)], along = (a, b) => { const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])); return Array.from({ length: n }, (_v, i) => jump([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n])); }, round = (c, r, a, b) => { const n = Math.round(Math.abs(b - a) * r); return Array.from({ length: n }, (_v, i) => jump([c[0] + r * Math.cos(a + (b - a) * i / n), c[1] + r * Math.sin(a + (b - a) * i / n)])); };
  // a D: three straight sides and half a circle; an L with sharp corners; a round corner of 40
  const D = outlineOf([...along([0, 0], [200, 0]), ...round([200, 60], 60, -Math.PI / 2, Math.PI / 2), ...along([200, 120], [0, 120]), ...along([0, 120], [0, 0])]);
  assert.equal(D.nodes.length, 4);
  const [arc] = D.nodes.filter((n) => n.b);
  assert.ok(Math.abs(arc.b - 1) < 0.05 && Math.hypot(arc.x - 200, arc.y) < 4, JSON.stringify(D.nodes));
  const L = outlineOf([[0, 0], [180, 0], [180, 70], [80, 70], [80, 160], [0, 160]].flatMap((p, i, a) => along(p, a[(i + 1) % 6])));
  assert.equal(L.nodes.length, 6);
  for (const [x, y] of [[0, 0], [180, 0], [180, 70], [80, 70], [80, 160], [0, 160]]) assert.ok(L.nodes.some((n) => Math.hypot(n.x - x, n.y - y) < 0.7 && !n.b), `${x} ${y}`);
  const R = outlineOf([...along([0, 0], [160, 0]), ...round([160, 40], 40, -Math.PI / 2, 0), ...along([200, 40], [200, 150]), ...along([200, 150], [0, 150]), ...along([0, 150], [0, 0])]);
  assert.equal(R.nodes.length, 4);
  assert.ok(R.nodes.some((n) => Math.abs(n.r - 40) < 1.5 && Math.hypot(n.x - 200, n.y) < 1.5), JSON.stringify(R.nodes));
  const c = circleOf(round([50, -30], 25, 0, 2));
  assert.ok(Math.abs(c.r - 25) < 0.6 && Math.hypot(c.c[0] - 50, c.c[1] + 30) < 0.7);
  assert.equal(circleOf([[0, 0], [1, 1], [2, 2]]), null);
});

test('a bright part, a ring, and a hole near the edge', () => {
  const part = without(disc(0, 0, 90), disc(0, 0, 40), slab(33, 0, 8, 8, 0, 45)), { found } = read(drawPhoto({ w: 1200, h: 900, part, paint: [150, 152, 158], light: { uneven: 0.2 }, camera: { lean: 6 } })), rounds = found.filter((q) => q.kind === 'round').sort((a, b) => b.r - a.r);
  assert.ok(off(2 * rounds[0].r, 90) < 0.5 && off(2 * rounds[1].r, 40) < 0.6, rounds.map((q) => 2 * q.r).join());
  assert.equal(rounds[1].inside, rounds[0].id);
  assert.equal(found.filter((q) => q.rect).length, 1);
});
