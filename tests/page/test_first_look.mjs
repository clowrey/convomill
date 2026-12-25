// The part in the view before the page's own scripts are there (page/first_look.js), and what it hands over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstLook, heldPress } from '../../page/first_look.js';
import { signOf } from '../../simulator/view_start.js';

globalThis.window ||= { dispatchEvent() {} };
const box = (min, max) => ({ min, max }), turn = { rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 3, -1] };
const PROGRAM = { title: 'A', version: 7, gcode: '(HOLDING 1 OF 2: TOP UP)\nG1\n(HOLDING 2 OF 2: BOTTOM UP)\nM0\nG1\n', tool_table: { 1: 0.5 }, workpiece: { ...box([0, 0, -1], [4, 3, 0]), edges: [] },
  result: { bounds: {}, segments: [[2, 1], [2, 1], [5, 1]].map(([line, tool], index) => ({ index, line, tool, type: 'feed', start: [0, 0, 0], end: [1, index, -0.5] })) } };
const WHOLE = { holdings: [{ n: 1, ok: true, face: '+Z', box: box([0, 0, -1], [4, 3, 0]) }, { n: 2, ok: true, face: '-Z', box: box([0, 0, -1], [4, 3, 0]), turn }] };
function look({ program = PROGRAM, part = { title: 'A', cuts: { whole: WHOLE } }, metal = true } = {}) {
  const did = [], v = new Proxy({}, { get: (_t, k) => (...a) => { did.push([k, ...a]); } }), hd = { set(s) { this.src = s; this.key = s.key; }, setActive() {}, target(...a) { this.at = a; } };
  const asked = [], l = firstLook({}, async (u) => { asked.push(u); return structuredClone(u === '/api/part' ? part : program); }, { start: () => v, metal: () => (metal ? hd : null), painted: async () => { did.push(['painted']); } });
  return { l, did, hd, v, asked, names: () => did.map((d) => d[0]) };
}
test('the finished part, with what both holdings cut, and drawn before anything else is begun', async () => {
  const p = look();
  await p.l.done;
  assert.deepEqual([p.hd.key, p.hd.src.segments.length, p.hd.src.before.length, p.hd.src.before[0].segments.length, p.hd.at], ['first:0:whole', 2, 1, 1, [2, 0]]);
  assert.equal(p.names()[0], 'painted', 'the page round it is seen first');
  assert.deepEqual(p.names().slice(-2), ['redraw', 'painted']);
  const got = p.l.take();
  assert.deepEqual([got.viewer === p.v, got.hd === p.hd, got.sign], [true, true, signOf(PROGRAM, WHOLE)]);
  assert.equal(p.l.take(), null, 'once');
});
test('a button that is pressed before the page is there is pressed once it stands, the last one, and once', () => {
  const heard = {}, did = [], msg = {}, on = (n, f) => { (heard[n] ||= new Set()).add(f); }, fire = (n, e = {}) => { for (const f of [...(heard[n] || [])]) f(e); };
  const button = (id, disabled = false) => ({ id, disabled, closest() { return this; }, click: () => did.push(id) }), all = { 'b-play': button('b-play'), 'b-lib': button('b-lib'), msg };
  const h = heldPress({ addEventListener: on, removeEventListener: (n, f) => heard[n].delete(f), getElementById: (id) => all[id] }, { addEventListener: on });
  fire('click', { target: all['b-lib'] }); fire('click', { target: all['b-play'] }); fire('click', { target: { closest: () => null } });
  assert.deepEqual([did, msg.textContent], [[], 'One moment, still loading']);
  assert.equal(h.pressed(), true);
  h.ready();
  fire('click', { target: all['b-lib'] });          // (page.js has done this one)
  fire('page-stands'); fire('page-stands');
  assert.deepEqual(did, ['b-play']);
});
test('the same words only for the same picture', () => {
  assert.notEqual(signOf(PROGRAM, WHOLE), signOf({ ...PROGRAM, version: 8 }, WHOLE));
  assert.notEqual(signOf(PROGRAM, WHOLE), signOf(PROGRAM, { holdings: [WHOLE.holdings[0]] }));
});
test('where there is no such picture the page begins by itself', async () => {
  for (const o of [{ program: null, part: null }, { part: { title: 'A', cuts: null } }, { part: { title: 'B', cuts: { whole: WHOLE } } }]) { const p = look(o); await p.l.done; assert.equal(p.l.take(), null); }
  const flat = look({ metal: false }); await flat.l.done;
  assert.deepEqual([flat.l.take().sign, flat.names().includes('setResult')], ['', false], 'a display that draws no solid parts: the page takes the view as it is');
  const late = look(); late.l.take(); await late.l.done;          // (the page was quicker)
  assert.deepEqual([late.hd.src, late.l.take()], [undefined, null]);
});
