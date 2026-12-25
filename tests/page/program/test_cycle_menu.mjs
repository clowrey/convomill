// node --test tests/page/program/test_cycle_menu.mjs : type menu ordering and cycle spec selection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeSpecFor,
  blockBadgeTitle,
  buildTypeMenuSections,
  cycleGOf,
  draftIsDirty,
  feedFieldPlaceholder,
  formatCtxSummary,
  hasDirty,
  mayLeave,
} from '../../../page/program/editor.js';
import { formatCatalogEventLine } from '../../../classic/older-page/catalog.js';

const EVENTS = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', 'E', 'G', 'R', 'S', 'T', 'X',
].map((id) => ({ id, label: `EV_${id}`, title: `TITLE_${id}`, fields: [{ letter: 'X' }, { letter: 'G' }] }));

const GROUPS = ['Bowls & cones', 'Slots & profiles', 'Facing & bosses', 'Holes, threads & edges'];
const CYCLES = [
  { g: 1, code: 'X1', name: 'OVAL BOWL', group: 'Bowls & cones', fields: [{ letter: 'X' }, { letter: 'Z' }] },
  { g: 5, code: 'X5', name: 'ROUNDED SLOT', group: 'Slots & profiles', fields: [{ letter: 'X' }, { letter: 'L' }, { letter: 'Z' }] },
  { g: 10, code: 'X10', name: 'FACE MILL', group: 'Facing & bosses', fields: [{ letter: 'X' }, { letter: 'Z' }] },
  { g: 13, code: 'X13', name: 'HELIX BORE', group: 'Holes, threads & edges', fields: [{ letter: 'X' }, { letter: 'Z' }] },
  { g: 19, code: 'X19', name: 'NPT THREAD', group: 'Holes, threads & edges', fields: [{ letter: 'X' }, { letter: 'Z' }] },
];

test('buildTypeMenuSections keeps 16 ConvoMill events first, then 4 cycle groups in order', () => {
  const sec = buildTypeMenuSections(EVENTS, CYCLES, GROUPS);
  assert.equal(sec.convomill.length, 16);
  assert.deepEqual(sec.convomill.map((e) => e.id), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', 'E', 'G', 'R', 'S', 'T']);
  assert.deepEqual(sec.groups.map((g) => g.name), GROUPS);
  assert.deepEqual(sec.groups[3].items.map((c) => c.g), [13, 19]);
});

test('activeSpecFor and blockBadgeTitle handle valid G, missing G, and bad G fallback', () => {
  assert.equal(cycleGOf({ G: '5' }, CYCLES), 5);
  assert.equal(cycleGOf({ G: '99' }, CYCLES), null);
  assert.equal(cycleGOf({}, CYCLES), null);

  const s5 = activeSpecFor('X', { G: '5' }, EVENTS, CYCLES);
  assert.equal(s5.isCycle, true);
  assert.equal(s5.name, 'ROUNDED SLOT');

  const sMissing = activeSpecFor('X', { Z: '-0.2' }, EVENTS, CYCLES);
  assert.equal(sMissing.isCycle, false);
  assert.equal(sMissing.id, 'X');

  const sBad = activeSpecFor('X', { G: '99', Z: '-0.2' }, EVENTS, CYCLES);
  assert.equal(sBad.isCycle, false);
  assert.equal(sBad.id, 'X');

  assert.equal(blockBadgeTitle({ event_id: 'X', title: 'EXTENDED CYCLE', fields: { G: '19' } }, CYCLES), 'X19 NPT THREAD');
  assert.equal(blockBadgeTitle({ event_id: 'X', title: 'EXTENDED CYCLE', fields: { G: '99' } }, CYCLES), '(X) EXTENDED CYCLE');
});

test('context-aware F placeholders, modal ctx summary, and leave guard defaults', () => {
  assert.equal(feedFieldPlaceholder('X', { G: '5' }, { feed: 12 }), 'keep (F12)');
  assert.equal(feedFieldPlaceholder('3', {}, { feed: 0 }), 'required (no feed active)');
  assert.equal(feedFieldPlaceholder('0', { G: '0' }, { feed: 0 }), null);
  assert.equal(feedFieldPlaceholder('0', { G: '1' }, { feed: 0 }), 'required (no feed active)');
  assert.equal(feedFieldPlaceholder('6', {}, { feed: 0 }), null);

  const s = formatCtxSummary({ tool: 3, tool_dia: 0.25, rpm: 2400, feed: 12.5, units: 'inch' });
  assert.equal(s.toolLabel, 'T3 (Ø0.25)');
  assert.equal(s.rpmLabel, 'S2400');
  assert.equal(s.feedLabel, 'F12.5');
  assert.equal(formatCtxSummary(null).toolLabel, 'No tool');

  assert.equal(draftIsDirty({ mode: 'edit', seq: '5', event_id: '3', fields: { X: '2' } }, { event_id: '3', fields: { X: '2' } }), false);
  assert.equal(draftIsDirty({ mode: 'edit', seq: '5', event_id: '3', fields: { X: '3' } }, { event_id: '3', fields: { X: '2' } }), true);
  assert.equal(draftIsDirty({ mode: 'insert', after: '1', event_id: 'X', fields: {} }, null), true);
  assert.equal(hasDirty(), false);
  assert.equal(mayLeave(), true);
});

test('formatCatalogEventLine renders X<g> <NAME> for X cycles', () => {
  const preview = {
    titles: { X: 'EXTENDED CYCLE', '3': 'FRAME MILL' },
    cycles: { '5': 'ROUNDED SLOT', '19': 'NPT THREAD' },
    events: { 2: { seq: '6', event: 'X', cycle_g: 19, cycle_name: 'NPT THREAD', cycle_label: 'X19 NPT THREAD' } },
  };
  const r1 = formatCatalogEventLine('N6(X)G19X-2.0Y0.8L0.4032$', preview, 2);
  assert.equal(r1.evLabel, 'X19 NPT THREAD');
  assert.equal(r1.words, 'X-2.0 Y0.8 L0.4032');

  const r2 = formatCatalogEventLine('/N7(X5)X1.0Y1.0L2.0$', { titles: preview.titles, cycles: preview.cycles }, 3);
  assert.equal(r2.evLabel, 'X5 ROUNDED SLOT');
  assert.equal(r2.words, 'X1.0 Y1.0 L2.0');

  const r3 = formatCatalogEventLine('N8(X)G99Z-0.2$', preview, 4);
  assert.equal(r3.evLabel, '(X) EXTENDED CYCLE');
});
