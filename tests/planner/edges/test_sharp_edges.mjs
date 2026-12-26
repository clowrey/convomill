// Edges that no holding has on top: planner/edges/sharp_edges.js. node --test test_sharp_edges.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { neverOnTop, sharpUnder, sharpWords } from '../../../planner/edges/sharp_edges.js';

function block(w, h, t) {
  const q = [[0, 0, -t], [w, 0, -t], [w, h, -t], [0, h, -t], [0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0]], sides = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  return { units: 'inch', bounds: { min: [0, 0, -t], max: [w, h, 0] }, setups: [{ name: 'top', face: '+Z', origin: 'model' }], faces: sides.map(() => ({ type: 'PLANE', v: 4, t: 2 })), verts: sides.flat().flatMap((i) => q[i]), tris: sides.flatMap(() => [0, 1, 2, 0, 2, 3]), edges: [], threads: [], holding: [], notes: [], broken: 0.015 };
}
test('from the top and from below the four upright edges are never on top; every other side takes those round it', () => {
  const b = block(3, 1.5, 1);
  assert.deepEqual([['+Z', '-Z'], ['+Z', '-Z', '+X'], ['+Z', '-Y', '+Y'], ['+Z', '-Z', '+X', '-X'], ['+Z']].map((f) => neverOnTop(b, f)), [4, 2, 2, 0, 8]);
  assert.equal(sharpWords(2), '2 edges of it are never on top and stay sharp: break them with a file');
  assert.equal(sharpWords(0), '');
});
test('the underside of a plate has sharp edges when all are to be broken, and none is asked for otherwise', () => {
  const b = block(3, 1.5, 1), top = b.setups[0];
  assert.equal(sharpUnder(b, top), true);
  assert.equal(sharpUnder({ ...b, broken: 0 }, top), false);
  // a pin with no room for them has none
  assert.equal(sharpUnder(block(0.02, 0.02, 1), top), false);
});
