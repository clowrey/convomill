// "Find it with the probe" after every new clamping (page/get-ready/next_found.js): which holding, which vise, and what becomes of the zero: node --test test_next_found.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href;
const { createFound, NOWHERE, roomFor } = await import('../../../page/get-ready/next_found.js'), { sharedPiece } = await import('../../../planner/touch-probe/find_piece.js');
const { document } = createPage('<html><body></body></html>'), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
const settle = () => new Promise((r) => { setTimeout(r, 2); });

/** a program with two holdings, in one vise or in two with zeros of their own; found: what the probe says, one after the other */
function bench({ zeros = [['G54'], ['G55']], against = true, found = [], next = 1, zero = '' } = {}) {
  const log = [], shared = [], pieces = [], box = { min: [0, 0, -1], max: [3, 2, 0] }, how = { kind: 'vise', jaws: 'Y', at: [0, 2], grip: 0.25, lies: { z: -1 }, stop: 'left', fixed: 'back' }, h = zeros.map((all, i) => ({ n: i + 1, box, how, zero: { all, wcs: all[0] } }));
  const state = { wcs: 'G55', inspect: { can: true }, probe: { tool: 99 }, turns: { next, holdings: zeros.map((all, i) => ({ words: i ? 'Bottom up' : 'Top up', wcs: all[0], stop: i ? 40 : 0, against: i ? against : false, zero })) } };
  const list = h.map((q, k) => ({ h: q, k, box, before: [], from: 0, to: 0 }));
  const f = createFound({ el, inspect: { find(piece, o, done) { shared.push(o.shared); pieces.push(piece); log.push(['find', o.title, o.boxes.length, piece.solid(1, 1, -0.5)]); const r = found.shift(); if (r) setTimeout(() => done(r), 0); } }, stations: () => list, program: () => ({ version: 7, result: { segments: [] } }), whole: () => null, made: () => null, tools: () => [],
    post: async (_p, b) => { log.push([b.action, b.index ?? b.how]); if (b.action === 'select_wcs') state.wcs = `G${53 + b.index}`; return { ok: true }; }, turned: async (b) => { log.push(['taken', b.holding, b.how]); return true; }, say: (t) => log.push(['say', t]), info: (t) => log.push(['info', t]), state: () => state, show() {}, set: () => log.push(['set']), redraw() {} });
  return { f, log, state, shared, pieces, stations: list };
}
const FITS = { taken: false, say: 'fits', text: 'It sits where it should' }, OFF = { taken: true, say: 'take', text: '0.004 in off in X, to the right: take the measured one?' };

test('at a turn: it begins from where the stop has it, and what was measured is the zero', async () => {
  const b = bench({ found: [OFF] });
  assert.equal(await b.f.open(1), true);
  await settle();
  assert.deepEqual(b.log.slice(0, 3), [['turn_zero', 'stop'], ['find', 'Bottom up', 2, true], ['taken', 1, 'found']]);
  assert.match(b.log[3][1], /0\.004 in off in X, to the right, put right\. Its zero is where it was measured\. Take the probe out/);
  assert.match(b.f.said(1), /put right/);
  assert.equal(b.f.said(0), '');
  // it sits as computed: that is what is taken
  const c = bench({ found: [FITS] });
  await c.f.open(1);
  await settle();
  assert.deepEqual(c.log[2], ['taken', 1, 'stop']);
});
test('two vises with zeros of their own: one after the other, each in its own offset', async () => {
  const b = bench({ zeros: [['G54', 'G55'], ['G56', 'G57']], found: [FITS, OFF] });
  await b.f.open(1);
  await settle(); await settle();
  assert.deepEqual(b.log.slice(0, -1).map((q) => q.slice(0, 2)), [['turn_zero', 'stop'], ['select_wcs', 3], ['find', 'Bottom up, vise 1 (G56)'], ['select_wcs', 4], ['find', 'Bottom up, vise 2 (G57)'], ['taken', 1]]);
  assert.match(b.f.said(1), /Vise 1: It sits where it should\. Vise 2: 0\.004/);
});
test('the first clamping: a check of its zero, offered once that is set and there is a probe', async () => {
  const b = bench({ next: null, found: [OFF] });
  assert.equal(b.f.row(b.state, false), null);
  const li = b.f.row(b.state, true);
  assert.match(li.textContent, /^Check with the probe how it lies/);
  li.querySelector('button').click();
  await settle(); await settle();
  assert.deepEqual(b.log.map((q) => q[0]), ['select_wcs', 'find', 'set', 'info']);
  b.state.probe.tool = 0;
  assert.equal(b.f.row(b.state, true), null);
});
test('vises that share one zero: every piece is looked at, and one that lies too far off is named', async () => {
  const far = { taken: false, far: true, text: '0.03 in off in X: too far to be cut with the zero that all vises share' }, b = bench({ found: [OFF, FITS, far] });
  b.stations.forEach((s) => { s.h.copies = { way: 'vises', nx: 3, ny: 1, count: 3, stepX: 8, stepY: 0, from: [0, 0] }; });
  await b.f.open(1);
  await settle(); await settle(); await settle();
  assert.deepEqual(b.log.filter((q) => q[0] === 'find').map((q) => q[1]), ['Bottom up, vise 1 of 3', 'Bottom up, vise 2 of 3', 'Bottom up, vise 3 of 3']);
  assert.deepEqual(b.shared.map((q) => q && q.X), [undefined, 0.005, 0.005]);
  // the zero is moved for the first one only, and taken once
  assert.deepEqual(b.log.filter((q) => q[0] === 'taken'), [['taken', 1, 'found']]);
  assert.match(b.f.said(1), /Vise 1: 0\.004 .*put right\. Vise 2: It sits where it should\. Vise 3: 0\.03 in off in X/);
  assert.match(b.log.at(-1)[1], /^Vise 3 is too far off/);
  // the probe goes to that vise, and the pieces in the others are in the way
  assert.deepEqual(b.pieces.map((p) => p.min[0]), [0, 8, 16]);
  // round a raw block there is metal to spare
  const room = roomFor({ n: 1, box: { min: [-0.15, -0.1, -1], max: [3.15, 2.2, 0.05] } }, { min: [0, 0, -0.8], max: [3, 2, 0] });
  assert.deepEqual([+room.X.toFixed(6), +room.Y.toFixed(6), room.Z], [0.14, 0.09, undefined]);
  const f = { lines: [{ axis: 'X', off: 0.02, say: 'take' }, { axis: 'Y', off: 0, say: 'fits' }], turned: null };
  assert.deepEqual([sharedPiece(f, { X: 0.1, Y: 0.1 }).ok, sharedPiece(f, { X: 0.005, Y: 0.005 }).ok, sharedPiece({ ...f, turned: 0.1 }, { X: 0.1 }).ok], [true, false, false]);
  assert.match(sharedPiece(f, { X: 0.005 }).text, /^0\.02 in off in X: too far to be cut with the zero that all vises share\. Move that vise, or make the program with a zero for each vise$/);
});
test('nobody knows where it lies: that is said, and nothing moves', async () => {
  const b = bench({ against: false });
  assert.equal(await b.f.open(1), false);
  assert.deepEqual(b.log, [['say', NOWHERE]]);
  assert.equal(b.f.row(b.state, true), null);
  assert.match(bench().f.row(bench().state, true).textContent, /^Find it with the probe/);
});
