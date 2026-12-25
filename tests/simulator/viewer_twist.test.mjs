// node --test tests/simulator/viewer_twist.test.mjs: a two-finger twist turns the view in the screen's plane
import test from 'node:test';
import assert from 'node:assert/strict';
import { viewBasis, twistDeg, orbitAbout, pixelRay, TWIST_START_DEG } from '../../simulator/viewer.js';

const deg = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((v, i) => v - b[i]);
const near = (a, b, eps = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < eps);

test('no roll gives the old azimuth and elevation axes', () => {
  const az = -45 * deg, el = 35.264 * deg;
  const b = viewBasis(-45, 35.264);
  assert.ok(near(b.d, [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]));
  assert.ok(near(b.r, [-Math.sin(az), Math.cos(az), 0]));
});

test('rolled axes stay orthonormal and keep the view direction', () => {
  for (const roll of [-170, -30, 10, 90, 179]) {
    const b0 = viewBasis(-60, 20);
    const b = viewBasis(-60, 20, roll);
    assert.ok(near(b.d, b0.d));
    for (const v of [b.r, b.u]) assert.ok(Math.abs(dot(v, v) - 1) < 1e-12);
    assert.ok(Math.abs(dot(b.r, b.u)) < 1e-12 && Math.abs(dot(b.r, b.d)) < 1e-12 && Math.abs(dot(b.u, b.d)) < 1e-12);
  }
});

test('a larger roll turns what is on screen clockwise', () => {
  const b0 = viewBasis(-90, 90);
  const b = viewBasis(-90, 90, 30);
  // the point that was straight right of the centre
  const p = b0.r;
  const x = dot(p, b.r), yUp = dot(p, b.u);
  assert.ok(Math.abs(x - Math.cos(30 * deg)) < 1e-12);
  assert.ok(Math.abs(yUp + Math.sin(30 * deg)) < 1e-12, 'moved down: clockwise');
});

test('twistDeg is clockwise-positive on a y-down screen and wraps at 180', () => {
  // second finger from right of the first to below it: clockwise on screen
  assert.ok(Math.abs(twistDeg([0, 0], [10, 0], [0, 0], [0, 10]) - 90) < 1e-12);
  assert.ok(Math.abs(twistDeg([0, 0], [10, 0], [0, 0], [0, -10]) + 90) < 1e-12);
  // from 170 to -170 degrees is a 20 degree turn, not -340
  const a = [0, 0];
  const at = (t) => [Math.cos(t * deg) * 10, Math.sin(t * deg) * 10];
  assert.ok(Math.abs(twistDeg(a, at(170), a, at(-170)) - 20) < 1e-9);
  assert.ok(Math.abs(twistDeg(a, at(-170), a, at(170)) + 20) < 1e-9);
  // moving both fingers without turning the line between them is no twist
  assert.ok(Math.abs(twistDeg([0, 0], [10, 5], [30, 40], [40, 45])) < 1e-12);
  assert.ok(TWIST_START_DEG > 0 && TWIST_START_DEG < 20);
});

// the CSS pixel where world point p is drawn (inverse of pixelRay)
function toScreen(cam, b, p, cw, ch) {
  const s = (cam.scale * 2) / ch;
  const v = sub(p, cam.target);
  let x = dot(v, b.r), y = dot(v, b.u);
  if (cam.persp) {
    const dist = cam.scale / Math.tan((35 * Math.PI) / 360);
    const z = dist - dot(v, b.d);
    x *= dist / z;
    y *= dist / z;
  }
  return [cw / 2 + x / s, ch / 2 - y / s];
}

test('a roll about the point under the fingers keeps that point still on screen', () => {
  for (const persp of [false, true]) {
    const cam = { target: [1, -2, 0.5], scale: 4, persp };
    const before = viewBasis(-50, 40, 15);
    const px = 610, py = 140, cw = 800, ch = 600;
    const ray = pixelRay(cam, before, px, py, cw, ch, 80);
    const t = dot(sub(cam.target, ray.o), ray.dir);
    const p = ray.o.map((v, i) => v + ray.dir[i] * t);
    assert.ok(near(toScreen(cam, before, p, cw, ch), [px, py], 1e-6), 'inverse is right');
    const after = viewBasis(-50, 40, 15 + 37);
    const moved = { ...cam, target: orbitAbout(cam.target, before, after, p) };
    assert.ok(near(toScreen(moved, after, p, cw, ch), [px, py], 1e-6), 'still under the fingers');
    // and another point turned clockwise about it by the roll
    const q = p.map((v, i) => v + before.r[i]);
    const [qx0, qy0] = toScreen(cam, before, q, cw, ch);
    const [qx1, qy1] = toScreen(moved, after, q, cw, ch);
    if (!persp) {
      const turn = twistDeg([px, py], [qx0, qy0], [px, py], [qx1, qy1]);
      assert.ok(Math.abs(turn - 37) < 1e-6, 'turned 37 degrees clockwise: ' + turn);
    }
  }
});
