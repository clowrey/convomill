// The colors of the cutter's load in the 3D view (simulator/next_stage.js, viewer.js), on a pretend graphics card: which move lies under a place of the view, in each holding, only as far as
// it is cut, and nothing is drawn that a card would refuse, also after the display took the view away.   node --test tests/simulator/test_load_view.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { viewRun, programsHere, pause } from '../helpers/view_run.mjs';
import { packMoves, loadAlong, classOf, TOO_MUCH } from '../../planner/speeds-and-feeds/load_along.js';
import { placesFor } from '../../planner/background/load_away.js';

const make = await programsHere();
/** its load, with one move that is too much, as the thick lines are drawn on their own */
async function loadOf(v, p) {
  const { segments } = p.program.result, tools = Object.entries(p.program.tool_table).map(([n, d]) => ({ tool: Number(n), diameter: d, comment: 'end mill', profile: {} }));
  const found = loadAlong({ moves: await packMoves(segments), places: await placesFor({ segments, workpiece: p.program.workpiece, stations: v.stage.stations }), tools, material: 'aluminum' }), kind = Uint8Array.from(found.load, classOf);
  kind[found.first[segments.findIndex((s) => s.type !== 'rapid')]] = TOO_MUCH;
  return { ...found, kind };
}
/** the middle of a long level move that cuts, in the holding that is shown */
const aMove = (v, segments, from, to, load) => { for (let i = from; i < to; i++) { const s = segments[i], l = Math.hypot(...s.end.map((e, a) => e - s.start[a])); if (s.type !== 'rapid' && l > 0.4 && load.first[i + 1] > load.first[i]) return { i, p: s.start.map((q, a) => q + 0.5 * (s.end[a] - q)) }; } return null; };

for (const [kind, name] of [['plain', 'five'], ['turned', 'under_and_front']]) test(`${name}: the way in colors, and what lies under a place of it`, async () => {
  const v = await viewRun(), p = make[kind](name);
  v.open(p); await v.frames(4);
  const load = await loadOf(v, p), { segments } = p.program.result;
  assert.equal(v.stage.loadAt(10, 10), null);
  v.stage.setLoad(load, true); await v.frames(4);
  const here = () => { const s = v.stage.stations[v.stage.at]; return s ? [s.from, s.to] : [0, segments.length]; };
  const under = (m) => { const [x, y] = v.stage.viewer.placeOf(m.p); return v.stage.loadAt(x, y); };
  const m = aMove(v, segments, ...here(), load), q = under(m), at = segments[q.i];
  assert.ok(q.i >= here()[0] && q.i < here()[1] && at.type !== 'rapid');
  const seen = v.stage.viewer.placeOf(at.start.map((a, i) => a + q.t * (at.end[i] - a))), want = v.stage.viewer.placeOf(m.p);
  assert.ok(Math.hypot(seen[0] - want[0], seen[1] - want[1]) < 1.5, `${seen}, not ${want}`);
  // at the start of the time line nothing is cut yet, and so nothing lies there
  v.stage.scrubTo(1e-6); await v.frames(4);
  assert.equal(under(m), null);
  if (v.stage.stations.length) { v.stage.scrubTo(v.stage.startOf(1) + 0.999 * (1 - v.stage.startOf(1))); await v.frames(4); const [a, b] = here(), n = aMove(v, segments, a, b, load); assert.ok(a > 0); if (n) { const r = under(n); assert.ok(r && r.i >= a && r.i < b); } }
  // a press there is for the scale, one beside it for the part; the part itself and Compare have their own colors
  const told = []; v.stage.onLoadPick((r) => { told.push(r); return !!r; });
  v.stage.show('part'); await v.frames(2); assert.equal(under(m), null);
  v.stage.show('stock'); await v.frames(2);
  // the cut that is open in the list, alone and among the others, also half cut
  v.stage.mark([segments[m.i].line], true); await v.frames(2); v.stage.onlyMarked(true); await v.frames(2); v.stage.scrubTo(0.3); await v.frames(3); v.stage.onlyMarked(false); v.stage.mark([]); v.stage.scrubTo(null); await v.frames(3);
  v.card.lose(); await pause(5); await v.frames(3); v.card.restore(); await pause(20); await v.frames(20, 5);
  v.stage.setLoad(load, false); await v.frames(2); assert.equal(under(m), null);
  v.stage.setLoad(load, true); await v.frames(2);
  v.open(p); await v.frames(3); assert.equal(under(m), null, 'another program has its own');
  assert.deepEqual(v.card.wrong, []);
});
