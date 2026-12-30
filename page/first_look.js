// first_look.js - the finished part in the 3D view, before the rest of the page is there. Only in the online copy (online-copy/build.py names it in place of page.js, which it then
// brings): its first answers lie beside the page, and page.js with all that it needs is ten times as much to fetch and to read. page.js takes over what it finds here (take()):
// the same view, with the same metal, so that nothing is made or drawn twice.
// Only what this first picture needs may be imported here: tests/online-copy/test_first_chain.py counts it.
import { startView, startMetal, wholeCuts, movesOfHolding, signOf } from '../simulator/view_start.js';
import { useTools, toolsOf } from '../simulator/tool_colours.js';
import { stationsOf, endedIn, apartIn } from '../planner/read-program/holdings.js';
import { programOf } from './program/moves.js';

/** the finished part of this program into the view. false: it is none with several holdings that can be drawn at once, or there are several parts */
export function show({ viewer, hd }, program, whole) {
  const stations = stationsOf(program, whole), ended = endedIn(stations), [first] = stations;
  if (!ended || apartIn(stations) || !program.result.segments.length) return false;
  useTools(toolsOf(program.result.segments));
  const mine = movesOfHolding(first, 0, program.result.segments), room = 0.3 * Math.hypot(...first.box.max.map((v, a) => v - first.box.min[a])), zero = [0, 0, 0];
  const fit = stations.map((s) => { s.off.forEach((v, a) => { zero[a] += v; }); return { min: s.box.min.map((v, a) => v + zero[a]), max: s.box.max.map((v, a) => v + zero[a]) }; });
  viewer.setSolidOptions({ showPath: false, showHighlight: false, faint: false, showTool: false });
  viewer.setResult({ ...program.result, segments: mine, bounds: { min: first.box.min.map((v) => v - room), max: first.box.max.map((v) => v + room) }, fit }, { fit: true });
  viewer.setWorkpiece({ min: first.box.min, max: first.box.max, edges: (program.workpiece || {}).edges || [] });
  hd.set(wholeCuts({ key: 'first', program, first, mine, ended }));
  hd.target(first.to - first.from, 0);
  viewer.requestRedraw();
  return true;
}
/** when what was drawn is on the glass, too: a long script that began before would hold it back. (Behind another tab nothing is drawn) */
export const onTheGlass = () => new Promise((r) => { if (document.hidden) r(); else { requestAnimationFrame(() => { setTimeout(r, 0); }); setTimeout(r, 100); } });
/** box: where the view goes; ask(url): an answer as JSON, or null; painted(): when the page around it is seen. done: when the part is in the view, or will not be;
 *  take(): what is there of it, once: {viewer, hd, sign: of what it shows, or ''}, or null: nothing */
export function firstLook(box, ask, { start = startView, metal = startMetal, painted = onTheGlass, pressed = () => false } = {}) {
  let there = null, taken = false;
  async function look() {
    const all = Promise.all([ask('/api/program?short=1'), ask('/api/part')]);
    all.catch(() => {});
    await painted();
    const [p, part] = await all, whole = p && part && part.title === p.title && part.cuts && part.cuts.whole;
    if (taken || !whole || !p.result) return;
    const viewer = start(box), hd = metal(viewer, true), program = programOf(p);
    there = { viewer, hd, sign: '', pressed };
    if (!hd) return;
    viewer.setSolidPainter(hd);
    hd.setActive(true);
    if (!show(there, program, whole)) return;
    there.sign = signOf(program, whole);
    viewer.redraw();
    await painted();
    window.dispatchEvent(new Event('part-seen'));          // (online-copy/offline.js)
  }
  return { done: look().catch((e) => console.warn('first look:', e)), take() { taken = true; const q = there; there = null; return q; } };
}
/** Who is quicker than the page: the last button pressed before page.js was there is pressed for them as soon as the page stands. ready(): page.js hears for itself from now on */
export function heldPress(page = document, win = window) {
  let id = '';
  const note = (e) => {
    const b = e.target && e.target.closest && e.target.closest('button[id]'), m = page.getElementById('msg');
    if (!b) return;
    id = b.id;
    if (m) m.textContent = 'One moment, still loading';
  };
  page.addEventListener('click', note, true);
  win.addEventListener('page-stands', () => { const b = id && page.getElementById(id); id = ''; if (b && !b.disabled) b.click(); }, { once: true });
  return { ready() { page.removeEventListener('click', note, true); }, pressed: () => !!id };
}
if (globalThis.publicCopy) {
  const held = heldPress();
  if (globalThis.firstAnswer) window.firstLook = firstLook(document.getElementById('view3d'), globalThis.firstAnswer, { pressed: held.pressed });
  // (4 s: whatever holds the picture up, the page comes)
  Promise.race([window.firstLook ? window.firstLook.done : null, new Promise((r) => { setTimeout(r, 4000); })]).then(() => import('./page.js')).then(() => held.ready()).catch((e) => { console.error(e); window.dispatchEvent(new Event('page-missing')); });
}
