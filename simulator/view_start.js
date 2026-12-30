// view_start.js - how the 3D view of the page begins: its viewer, the metal in it, and the finished part of a program with several holdings (the first picture there is). Shared by
// next_stage.js, which has all the rest of it, and page/first_look.js, which has only this and shows it while the rest still comes: both must begin alike, or the picture jumps.
import { createViewer } from './viewer.js';
import { createStockHd } from './metal/stock_hd.js';
import { slotOf } from './tool_colours.js';

export function startView(box) {
  const viewer = createViewer(box, { controls: false, background: '#0f1012', highlightColor: '#fbbf24', webgl2: true });
  if (viewer.setToolSlots) viewer.setToolSlots(slotOf);
  viewer.setView('iso');
  return viewer;
}
const built = () => { if (globalThis.window && window.dispatchEvent && globalThis.Event) window.dispatchEvent(new Event('exact-view')); };          // (the online copy's Python waits for that: offline.js)
/** How much of the graphics card's memory and of the page's own the holdings may take that are made beforehand and kept (bytes); undefined: as much as usual. A phone has little of either, and ends a page that takes too much */
export const roomHere = (page = globalThis) => { const most = (page.navigator || {}).deviceMemory; return (most && most <= 4) || (page.matchMedia && page.matchMedia('(pointer: coarse)').matches) ? 48e6 : undefined; };
export const startMetal = (viewer, hold = false) => createStockHd(viewer.gl, { ready: () => { viewer.requestRedraw(); built(); }, wait: 2500, hold, room: roomHere() });
/** another one, beside the picture: only for the heights of a cut */
export const heightsOnly = (viewer) => createStockHd(viewer.gl, { heights: true });
/** all of the cuts at once, the top up: what stock_hd.js is given. key: the program's; ended: endedIn() in holdings.js; mine: the moves of the first holding; box: what of its block is drawn */
export function wholeCuts({ key, program, first, mine, ended, box = first.box }) {
  const tables = { toolTable: program.tool_table || {}, toolProfiles: program.tool_profiles || {} };
  return { key: `${key}:0:whole`, segments: mine, bounds: { min: [...box.min], max: box.max }, ...tables,
    before: ended.map((s, i) => ({ key: `${key}:0:whole:${i}`, segments: program.result.segments.slice(s.from, s.to), bounds: s.box, rows: s.rows, shift: s.shift, ...tables })) };
}
/** the moves of the k-th holding. (The move that leads there from the place it stopped at counts in the zero before) */
export const movesOfHolding = (s, k, segments) => segments.slice(s.from, s.to).map((q, i) => moveOf(s, k, q, i));
/** the i-th of them */
export const moveOf = (s, k, q, i) => ({ ...q, index: i, ...(!i && k && q.end ? { start: [q.end[0], q.end[1], Math.max(q.end[2], s.box.max[2] + 1)] } : {}) });
/** which program this is, with what is kept of its holdings: the same words for the same picture */
export const signOf = (program, whole) => JSON.stringify([program.version, program.title, ((whole || {}).holdings || []).map((h) => [h.n, h.ok, h.box, h.turn, h.zero, h.copies, h.fixture && h.shape])]);
