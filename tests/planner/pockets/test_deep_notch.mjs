// A deep window with a narrow notch (tests/test-data/parts-in-python/part_notch_deep.py): the walls' cutter is stout enough for that depth, and still gets into the notch (node --test).
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { modules } from '../../../for-developers/check_load.mjs';

const m = await modules(new URL('../../..', import.meta.url).href), { makeProgram } = await import('../../../planner/part_make.js'), PARTS = JSON.parse(fs.readFileSync(fileNamed('part_notch_deep.json'), 'utf8'));
const mill = (tool, diameter) => ({ tool, diameter, comment: `${diameter} end mill, carbide`, profile: m.parseToolCommentProfile(`${diameter} end mill, carbide`, diameter) });
/** without partial, as somebody gets it who presses the button: what stays uncut is refused */
const made = (...widths) => ({ widths, ...makeProgram(m.freshPart(PARTS.notch), { tools: widths.map((d, i) => mill(i + 1, d)), material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, out: 'ngc', few: false }) }), wide = (w) => Math.min(...w.cuts.filter((c) => /WINDOW/.test(c.title) && c.tool).map((c) => w.widths[c.tool - 1]));

test('the thinnest cutter that is stout enough cuts the walls, not a wider one that the notch is too narrow for', () => {
  const w = made(0.0625, 0.1575, 0.25, 0.375);
  assert.ok(w.ok, w.errors.join());
  assert.equal(wide(w), 0.1575);
});

test('where no stout one gets into the notch a thin one does, up to where it would break, and that is said', () => {
  const w = made(0.0625, 0.25, 0.375);
  assert.ok(w.ok, w.errors.join());
  assert.equal(wide(w), 0.0625);
  assert.match(w.warnings.join(), /has to reach 1\d times its diameter down/);
  const none = made(0.04, 0.25, 0.375);
  assert.ok(!none.ok && /stays uncut/.test(none.errors.join()), none.errors.join());
});
