// A rounded edge along a curved wall comes out smooth (for-developers/check_rounds.mjs): first that notches are seen where a ball goes along flat pieces, and none where it goes round, then the
// programs of the list of examples, from their text alone (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { notchesIn, notchesOf, unitOf } from '../../../for-developers/check_rounds.mjs';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3], profile: parseToolCommentProfile(m[3], +m[2]) }));
const R = 3.5, LONG = 0.3, HIGH = LONG * LONG / 8 / R, BALL = () => true;
/** three passes along a round of 3.5 in, one under the other and further out: in flat pieces so long, or as arcs */
function round(long, arcs = false) {
  const moves = [];
  for (const [z, r] of [[-0.05, R], [-0.07, R + 0.01], [-0.09, R + 0.016]]) {
    const n = Math.round(1.2 / long), at = (i) => [r * Math.cos(i * long / R), r * Math.sin(i * long / R), z];
    moves.push({ from: [0, 0, 1], to: at(0), rapid: true, tool: 1 });
    for (let i = 0; i < n; i++) moves.push({ from: at(i), to: at(i + 1), rapid: false, tool: 1, line: i, arc: arcs ? { cx: 0, cy: 0, r, a: i * long / R, sweep: long / R } : null });
  }
  return moves;
}

test('a ball that goes along flat pieces leaves notches, as high as the pieces are off the round', () => {
  const q = notchesIn(round(LONG), BALL);
  assert.ok(q.times > 3 && q.high > 0.85 * HIGH && q.high < 1.05 * HIGH, JSON.stringify([q, HIGH]));
  assert.equal(notchesIn(round(0.05), BALL).times, 0);
  assert.equal(notchesIn(round(LONG, true), BALL).high, 0);
  assert.equal(notchesIn(round(LONG), () => false).high, 0, 'an end mill\'s wall is not what this is about');
});
test('a straight edge that goes over into a round corner is no notch, and neither is a corner of the part', () => {
  const way = [[0, 0], [2, 0], ...Array.from({ length: 30 }, (_v, i) => [2 + 0.25 * Math.sin((i + 1) * Math.PI / 60), 0.25 - 0.25 * Math.cos((i + 1) * Math.PI / 60)]), [2.25, 2], [0, 2], [0, 0]];
  const q = notchesIn(way.slice(1).map((p, i) => ({ from: [...way[i], -0.1], to: [...p, -0.1], rapid: false, tool: 1, line: i, arc: null })), BALL);
  assert.equal(q.times, 0, JSON.stringify(q));
});
test('the examples: every rounded edge is smooth', () => {
  const folder = new URL('../../../examples/programs/', import.meta.url), names = fs.readdirSync(folder).filter((n) => n.endsWith('.cad.json')).map((n) => n.slice(0, -9));
  let seen = 0;
  for (const name of names) {
    const file = ['ngc', 'dp'].map((e) => new URL(`${name}.${e}`, folder).pathname).find((f) => fs.existsSync(f)), text = file && fs.readFileSync(file, 'utf8');
    if (!text || !/BALL MILL|CORNER-RADIUS MILL/.test(text)) continue;
    const q = notchesOf(text, TOOLS, unitOf(file));
    seen += 1;
    assert.equal(q.times, 0, `${name}: ${JSON.stringify(q)}`);
  }
  assert.ok(seen >= 6, `${seen} looked at`);
});
