// What is different between two states of a part, in words (page/library/history_words.js; node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { whatChanged, sizesApart, besides, rowWords } from '../../../page/library/history_words.js';
import { stepScript } from '../../../planner/read-files/step_design.js';
import { resizeScript } from '../../../page/part/part_sizes.js';

const built = 'from build123d import *\nfrom mill import *\nunits("inch")\nlength = 4  # Length\nheight = 0.75  # Height\npart = Box(length, 3, height)\nsetup("top")\n';
const cuts = [{ key: 'pocket 1', title: 'POCKET 1', tool: 5 }, { key: 'drill 0.25', title: 'DRILL 0.25', tool: 3, plain: true }, { key: 'thread M6', title: 'TAP M6', tool: 7 }];
const state = (more = {}) => ({ script: built, spec: null, cam: { material: 'aluminum', over: {} }, cuts, holdings: 1, material: '', units: 'inch', block: { x: [0, 4], y: [0, 3], z: [-0.8, 0] }, kind: 'ngc', hand: false, mark: 'a', drawing: '', ...more });
const cam = (more) => ({ cam: { material: 'aluminum', over: {}, ...more } });
const says = (a, b) => whatChanged(state(a), state({ mark: 'b', ...b }));

test('a size, by the name it has on the card', () => {
  assert.deepEqual(says({}, { script: resizeScript(built, new Map([['height', 0.8]])) }), ['height 0.75 to 0.8']);
  assert.deepEqual(sizesApart(state(), state({ script: built.replace('length = 4', 'length = 5') })), [{ label: 'length', was: '4', now: '5' }]);
});
test('by hand, and made again without that', () => {
  assert.deepEqual(says({}, { hand: true }), ['G-code changed by hand']);
  assert.deepEqual(says({ kind: 'dp' }, { how: 'hand', kind: 'dp' }), ['program changed by hand']);
  assert.deepEqual(says({ hand: true }, {}), ['without the changes that were made by hand']);
  assert.deepEqual(says({}, { how: 'found' }), ['changed outside this list']);
});
test('how it is made and held', () => {
  assert.deepEqual(says({}, cam({ way: 'mill' })), ['one end mill for the holes']);
  assert.deepEqual(says({}, { holdings: 2 }), ['held turned once']);
  assert.deepEqual(says({ holdings: 3 }, {}), ['cut in one holding']);
  assert.deepEqual(says({}, cam({ material: 'steel' })), ['steel instead of aluminum']);
  assert.deepEqual(says({}, { block: { x: [0, 4], y: [0, 3], z: [-1, 0] } }), ['block 4 \u00d7 3 \u00d7 0.8 to 4 \u00d7 3 \u00d7 1']);
  assert.deepEqual(says({}, { script: `${built.trimEnd()}\nvise(jaws="Y", grip=0.25)\n` }), ['held in a vise']);
});
test('several at a time is said once, not as another block as well', () => {
  const copies = { count: 6, way: 'plate', nx: 3, ny: 2, stepX: 4.75, stepY: 3.75 };
  const [first, ...rest] = says({}, { ...cam({ copies }), block: { x: [0, 15], y: [0, 8], z: [-0.8, 0] } });
  assert.match(first, /^6 from one plate$/);
  assert.deepEqual(rest, []);
});
test('single cuts by their names, and not more than can be read', () => {
  assert.deepEqual(says({}, cam({ over: { 'pocket 1': { tool: 9 }, 'thread M6': { skip: true } } })), ['T9 for pocket 1', 'tap M6 left out']);
  assert.deepEqual(says(cam({ over: { 'pocket 1': { rpm: 3000, feed: 10 } } }), cam({ over: { 'pocket 1': { rpm: 3200, feed: 10 } } })), ['pocket 1 at 3200 rpm']);
  assert.deepEqual(says({ units: 'mm' }, { units: 'mm', ...cam({ over: { 'pocket 1': { feed: 10 } } }) }), ['pocket 1 fed 254 mm/min']);
  const over = Object.fromEntries([...Array(7).keys()].map((i) => [`p${i}`, { skip: true }]));
  assert.equal(says({}, cam({ over })).at(-1), '3 more changes in the cuts');
});
test('a drawing: its other side, a newer one, what is said of its holes', () => {
  const step = (o) => ({ script: stepScript({ name: 'a.step', units: 'mm', ...o }), units: 'mm', drawing: 'x' });
  assert.deepEqual(says(step({}), step({ up: '-Z' })), ['its bottom up']);
  assert.deepEqual(says(step({}), { ...step({}), drawing: 'y' }), ['another version of the drawing']);
  assert.deepEqual(says(step({}), step({ holes: [['5', 'M6|machine_tap']] })), ['holes \u23005 M6']);
  assert.deepEqual(says(step({}), step({ broken: '0.4' })), ['sharp edges broken 0.4']);
  assert.deepEqual(says(step({}), step({ text: 'PN 1042' })), ['text \u201cPN 1042\u201d']);
});
test('nothing that has a name', () => {
  assert.deepEqual(says({}, {}), ['made again']);
  assert.deepEqual(says({}, { mark: 'a' }), ['the same cuts']);
  assert.deepEqual(says({}, { cuts: cuts.map((c) => ({ ...c, tool: c.tool + 1 })) }), ['made again, with other tools']);
  assert.deepEqual(says({}, { script: built.replace('Box(', 'Cylinder(') }), ['the shape of the part']);
  assert.deepEqual(whatChanged({ script: '', cam: {}, cuts: [] }, { script: '', cam: {}, cuts: [] }), ['made again']);
});
test('one beside the other: tools and cuts that only one of them has', () => {
  const r = besides(state(), state({ mark: 'b', cuts: cuts.slice(0, 2) }), [[5, '1/2 end mill'], [7, 'M6 tap']], [[5, '1/2 end mill']]);
  assert.deepEqual([r.tools.then, r.tools.now, r.cuts.then, r.cuts.now], [['T7 M6 tap'], [], ['tap M6'], []]);
});
test('tools that nobody has worked out yet are not called missing', () => {
  assert.deepEqual(besides(state(), state({ mark: 'b' }), undefined, [[5, '1/2 end mill']]).tools, { then: [], now: [] });
});
test('a row says what it is', () => {
  assert.equal(rowWords({ how: 'made', what: ['height 0.75 to 0.8', 'steel instead of aluminum'] }), 'Height 0.75 to 0.8, steel instead of aluminum');
  assert.equal(rowWords({ how: 'back', from: 5 }, () => 'yesterday, 14:05'), 'Back to yesterday, 14:05');
  assert.equal(rowWords({ how: 'made', of: 'BEARIN_2' }), 'From BEARIN_2');
  assert.equal(rowWords({ how: 'first' }), 'As it was when it was first opened here');
});
