// node --test tests/simulator/viewer_orbit.test.mjs: a drag turns the view about the point of the part under
// the pointer, and beside the part about its middle
import test from 'node:test';
import assert from 'node:assert/strict';
import { pixelRay, rayBox, rayHeightHit, orbitAbout, choosePivot, heightFieldHit } from '../../simulator/viewer.js';

const deg = Math.PI / 180;
function basis(az, el) {
  const a = az * deg, e = el * deg;
  const d = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
  const r = [-Math.sin(a), Math.cos(a), 0];
  const u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
  return { d, r, u };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((v, i) => v - b[i]);
const near = (a, b, eps = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < eps);

test('the centre pixel looks straight at the target (orthographic and perspective)', () => {
  const b = basis(-60, 35);
  for (const persp of [false, true]) {
    const cam = { target: [1, 2, -0.5], scale: 3, persp };
    const ray = pixelRay(cam, b, 400, 300, 800, 600, 50);
    assert.ok(near(ray.dir, b.d.map((v) => -v), 1e-12), 'looks along -d');
    // the target is on the ray
    const t = dot(sub(cam.target, ray.o), ray.dir);
    assert.ok(near(ray.o.map((v, i) => v + ray.dir[i] * t), cam.target, 1e-9));
  }
});

test('an off-centre pixel is offset along the screen axes by scale per half height', () => {
  const b = basis(30, 20);
  const cam = { target: [0, 0, 0], scale: 2, persp: false };
  // 100 px right and 50 px up of the centre of a 600 px high canvas: 2 * 2 / 600 per pixel
  const ray = pixelRay(cam, b, 500, 250, 800, 600, 10);
  const off = sub(ray.o, cam.target);
  assert.ok(Math.abs(dot(off, b.r) - 100 * 4 / 600) < 1e-12);
  assert.ok(Math.abs(dot(off, b.u) - 50 * 4 / 600) < 1e-12);
});

test('rayBox gives where a ray is inside a box, or null', () => {
  const ray = { o: [0.5, 0.5, 10], dir: [0, 0, -1] };
  assert.deepEqual(rayBox(ray, [0, 0, 0], [1, 1, 1]), [9, 10]);
  assert.equal(rayBox({ o: [2, 0.5, 10], dir: [0, 0, -1] }, [0, 0, 0], [1, 1, 1]), null);
  assert.equal(rayBox({ o: [0.5, 0.5, 10], dir: [0, 0, 1] }, [0, 0, 0], [1, 1, 1]), null);   // behind
});

test('rayHeightHit finds the first point at or below the surface: a pocket floor, not its rim', () => {
  // stock top at z 1, a pocket 0.5 deep for x > 1; the ray comes down at 45 degrees
  const h = (x) => (x > 1 ? 0.5 : 1);
  const ray = { o: [0, 0, 2.5], dir: [Math.SQRT1_2, 0, -Math.SQRT1_2] };
  const t = rayHeightHit(ray, 0, 10, h);
  const p = ray.o.map((v, i) => v + ray.dir[i] * t);
  assert.ok(Math.abs(p[0] - 2) < 1e-6 && Math.abs(p[2] - 0.5) < 1e-6, String(p));
  assert.equal(rayHeightHit({ o: [0, 0, 5], dir: [1, 0, 0] }, 0, 10, h), null);
});

test('turning about a point keeps it where it was on the screen and at the same distance', () => {
  const p = [3, -1, 0.25];
  const target = [0.5, 0.2, -0.3];
  const before = basis(-45, 30);
  const after = basis(-80, 55);
  const t2 = orbitAbout(target, before, after, p);
  const v1 = sub(p, target), v2 = sub(p, t2);
  assert.ok(Math.abs(dot(v1, before.r) - dot(v2, after.r)) < 1e-12);
  assert.ok(Math.abs(dot(v1, before.u) - dot(v2, after.u)) < 1e-12);
  assert.ok(Math.abs(dot(v1, before.d) - dot(v2, after.d)) < 1e-12);
  // with the pivot at the target nothing moves
  assert.ok(near(orbitAbout(target, before, after, target), target));
});

test('a drag on the part turns about the point under the pointer, beside it about its middle', () => {
  const surface = [1, 1, 0], block = [1, 1, 0.1], path = [1.1, 1, 0], middle = [2, 2, -0.5], spot = [9, 9, 0];
  const all = { middle, seen: true, spot };
  // solid views: the cut surface, else the middle, also with a toolpath in the air near the pointer
  assert.equal(choosePivot({ ...all, surface, block, solid: true }), surface);
  assert.equal(choosePivot({ ...all, surface: null, block: null, path, solid: true }), middle);
  assert.equal(choosePivot({ ...all, surface: null, block, solid: true }), middle, 'where the block is cut away');
  assert.equal(choosePivot({ ...all, block, path, solid: true }), block, 'no height map: the block');
  // the toolpath view: the path over the part, else the part
  assert.equal(choosePivot({ ...all, block, path }), path);
  assert.equal(choosePivot({ ...all, block }), block);
  assert.equal(choosePivot({ ...all, block: null, path }), middle, 'a rapid beside the part');
  assert.equal(choosePivot({ ...all, block: null }), middle);
  // without a workpiece the toolpath is the part
  assert.equal(choosePivot({ ...all, path }), path);
  assert.equal(choosePivot({ ...all }), middle);
});

test('zoomed in with the middle off the screen, a drag beside the part keeps what is under the pointer', () => {
  const path = [1.1, 1, 0], middle = [2, 2, -0.5], spot = [9, 9, 0];
  assert.equal(choosePivot({ surface: null, block: null, path, middle, seen: false, spot, solid: true }), path);
  assert.equal(choosePivot({ surface: null, block: null, middle, seen: false, spot, solid: true }), spot);
  assert.equal(choosePivot({ spot }), spot, 'nothing loaded');
});

test('a height map that reaches below the stock: under the block and through a hole is empty space', () => {
  // a block 4 x 4 x 1 with its top at z 0 (world), its map from 0.5 below it; x > 3 cut right through
  const w = 40, h = 40, z = new Float32Array(w * h).fill(0);
  for (let j = 0; j < h; j++) for (let i = 30; i < w; i++) z[j * w + i] = -1.02;
  const hf = { lo: [0, 0, -1.5], span: [4, 4, 1.5], w, h, z };
  const origin = [2, 2, -0.5];
  const hit = (x, y, zz, dir, bottom = -0.5) => heightFieldHit({ o: [x - 2, y - 2, zz + 0.5], dir }, hf, origin, bottom);
  const down = [0, 0, -1];
  assert.ok(Math.abs(hit(1, 1, 5, down) - 5) < 1e-6, 'the top');
  assert.equal(hit(3.5, 1, 5, down), null, 'through the cut');
  assert.equal(hit(1, 1, 5, [1, 0, 0]), null, 'above');
  const flat = [0, 1, 0];
  assert.ok(Math.abs(hit(1, -3, -0.9, flat) - 3) < 1e-6, 'the side of the block');
  assert.equal(hit(1, -3, -1.2, flat), null, 'just under the block');
  assert.ok(hit(1, -3, -1.2, flat, null) != null, 'without a bottom the map itself');
});
