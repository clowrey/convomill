// The shadow of one lamp beside a part (page/photo/photo_shadow.js, and photo_edges.js that asks it): its edge is as sharp as the part's own and stronger, and moved the same way all round. Pictures drawn here, seen from
// straight above: paper 230, shadow 92, metal 100 with a bright chamfer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blurred, chains, comeRound, findShapes } from '../../../page/photo/photo_edges.js';
import { castOf } from '../../../page/photo/photo_shadow.js';
import { dice, disc, slab, without } from '../../helpers/drawn_photo.mjs';

const W = 700, H = 520;
/** part: in pixels; cast: where its shadow goes; rim: how wide its chamfer is */
function draw(part, cast, { metal = 100, rim = 1.6, noise = 2 } = {}) {
  const g = new Float32Array(W * H), rnd = dice(4), soft = (d) => Math.max(0, Math.min(1, 0.5 - d / 1.4));
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const p = [x + 0.5, y + 0.5], d = part(...p), s = cast ? soft(part(p[0] - cast[0], p[1] - cast[1])) : 0, on = soft(d), low = 230 - 138 * s, high = d > -rim ? metal + 26 : metal;
    g[y * W + x] = low * (1 - on) + high * on + noise * (rnd() - 0.5) * 2;
  }
  return g;
}
const PLATE = without(slab(340, 260, 400, 260, 24, 5), disc(300, 250, 110), slab(470, 270, 34, 130, 17, 5));
const near = (a, b, t, what) => assert.ok(Math.abs(a - b) <= t, `${what}: ${a} is not ${b}`);
const seen = (g, how) => chains(blurred(g, W, H, 1.25), W, H, how);

test('which way and how far a shadow is thrown', () => {
  for (const cast of [[22, -15], [-9, 12], [30, 21]]) { const g = blurred(draw(PLATE, cast), W, H, 1.25), got = castOf(chains(g, W, H), g, W, H, { far: 60 }); assert.ok(got, `${cast} is seen`); near(got[0], cast[0], 2.5, 'to the side'); near(got[1], cast[1], 2.5, 'up'); }
  // no shadow: a chamfer is a second edge as well, but on all sides
  const g = blurred(draw(PLATE, null, { rim: 6 }), W, H, 1.25);
  assert.equal(castOf(seen(draw(PLATE, null, { rim: 6 })), g, W, H, { far: 60 }), null);
});

test('the outline, a hole and a slot are as big as they are, not as big as with their shadow', () => {
  for (const cast of [[22, -15], [-14, 17]]) {
    const found = findShapes(draw(PLATE, cast), W, H, { cast: 60 }), outer = found.find((q) => q.inside < 0 && q.rect), bore = found.find((q) => q.kind === 'round' && Math.abs(q.r - 55) < 4), slot = found.find((q) => q.rect && q.inside >= 0 && Math.hypot(q.rect.at[0] - 470, q.rect.at[1] - 270) < 4);
    assert.ok(outer && bore && slot, 'all are found');
    near(outer.rect.w, 400, 3, 'long'); near(outer.rect.h, 260, 3, 'wide'); near(outer.rect.at[0], 340, 2, 'where'); near(2 * bore.r, 110, 3, 'the hole'); near(bore.c[0], 300, 2, 'its place');
    near(Math.min(slot.rect.w, slot.rect.h), 34, 3.5, 'the slot');
  }
});

test('no big circle out of a sliver between two edges, and a chain that goes on past its own beginning closes there', () => {
  // two shallow arcs that meet at their ends: a sliver
  const sliver = (x, y) => Math.max(Math.hypot(x - 350, y + 700) - 1000, 990 - Math.hypot(x - 350, y + 692));
  assert.ok(findShapes(draw(sliver, null, { rim: 0 }), W, H).every((q) => q.kind !== 'round' || q.r < 300));
  const ring = Array.from({ length: 400 }, (_v, i) => { const a = i / 340 * 2 * Math.PI; return [100 + (50 + (i > 340 ? (i - 340) * 0.1 : 0)) * Math.cos(a), 100 + 50 * Math.sin(a)]; }), got = comeRound({ pts: ring, closed: false });
  assert.ok(got.closed && got.pts.length > 330 && got.pts.length < 360, String(got.pts.length));
  assert.equal(comeRound({ pts: ring.slice(0, 200), closed: false }).closed, false);
});

test('a drawing: the middle of its lines counts, and its centre lines do not', () => {
  const pen = (f, wide = 2.6) => (x, y) => Math.abs(f(x, y)) - wide / 2, all = (...l) => (x, y) => Math.min(...l.map((f) => f(x, y)));
  const g = draw(all(pen(slab(340, 260, 400, 260, 24)), pen(disc(300, 250, 110)), pen(disc(460, 200, 40)), slab(340, 250, 440, 1.3), slab(300, 250, 1.3, 180)), null, { metal: 50, rim: 0 }), found = findShapes(g, W, H, { pen: 6 });
  assert.equal(found.length, 3, JSON.stringify(found.map((q) => [q.kind, q.area])));
  near(found[0].rect.w, 400, 0.8, 'long'); near(found[0].rect.h, 260, 0.8, 'wide'); near(2 * found[1].r, 110, 0.8, 'the big hole'); near(2 * found[2].r, 40, 0.8, 'the small one');
});
