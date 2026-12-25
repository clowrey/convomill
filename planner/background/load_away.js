// load_away.js - loadAlong() (load_along.js) in a worker of its own: how hard the cutter works along a program. It has nothing to do with the planner's worker: a part can be planned while the
// open program is looked at. Where a browser has no workers it is not reckoned at all, as it would hold up the page.
import { packMoves } from '../speeds-and-feeds/load_along.js';

/** what lies in the vise for which moves. src: {segments, workpiece, stations: stationsOf(), before: a program that cut the other side before: {result, workpiece, rows, shift, tools}} */
export async function placesFor({ segments, workpiece, stations = [], before = null }, pause = null) {
  if (!workpiece) return [{ from: 0, to: segments.length, box: null }];
  if (!stations.length) return [{ from: 0, to: segments.length, box: { min: workpiece.min, max: workpiece.max }, before: before ? [{ moves: await packMoves(before.result.segments, pause), box: { min: before.workpiece.min, max: before.workpiece.max }, rows: before.rows, shift: before.shift, tools: before.tools }] : [] }];
  return Promise.all(stations.map(async (s) => ({ from: s.from, to: s.to, box: { min: s.box.min, max: s.box.max }, ...(s.h && s.h.fixture ? { material: 'aluminum' } : {}),          // (soft jaws: part_whole.js)
    before: await Promise.all((s.before || []).map(async (b) => ({ from: b.from, to: b.to, box: b.box, rows: b.rows, shift: b.shift, ...(b.segments ? { moves: await packMoves(b.segments, pause), tools: b.tool ? [{ tool: b.tool.tool, diameter: b.tool.diameter, comment: '', profile: {} }] : null } : {}) }))) })));
}

/** o: loadAlong()'s; live(): is it still wanted -> its answer, or null: not wanted any more, or no worker here */
export function loadAway(o, live = () => true) {
  let worker = null;
  try { worker = new Worker(new URL('./load_worker.js', import.meta.url), { type: 'module' }); } catch { return Promise.resolve(null); }
  return new Promise((ok, no) => {
    const watch = setInterval(() => { if (!live()) { stop(); ok(null); } }, 250), stop = () => { clearInterval(watch); worker.terminate(); };
    // (it goes on for a moment after its answer, to keep it for the next time)
    worker.onmessage = ({ data }) => { if (data.done) { clearInterval(watch); ok(data.done); } else stop(); if (data.error) no(new Error(data.error)); };
    worker.onerror = (e) => { stop(); no(new Error((e && e.message) || 'the worker did not start')); };
    worker.postMessage({ o });
  });
}
