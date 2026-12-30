// next_stage.js - the new page's 3D view: the stock cut up to any point of the program. While something
// runs the point comes from the service; standing still it is wherever the time line was put. Moving
// the time line only redraws: it never moves the machine.
import { oneVise, oneHold, heldSaid, boardUnder } from './vise-and-clamps/one_hold.js';
import { startView, startMetal, heightsOnly, wholeCuts, movesOfHolding, moveOf, signOf } from './view_start.js';
import { createPartView } from './compare/part_view.js';
import { createClampView, dragBoxes } from './vise-and-clamps/clamp_view.js';
import { cutAt, placesIn, onLevel } from '../planner/read-program/next_pick.js';
import { marksOf } from '../planner/read-program/part_feature.js';
import { timeline, segAtShare, shareAtSeg, pointOn } from '../planner/read-program/next_steps.js';
import { stationsOf, endedIn, showLine, turnPose, isSwap, swapPose, posed, at as turned, back, underneath, roomOf } from '../planner/read-program/whole_view.js';
import { createWholeMaps, SIDES_MOST } from './compare/whole_compare.js';
import { heldByAll } from './compare/whole_held.js';
import { createFinish } from './tool-marks/next_finish.js';
import { visesOf } from './vise-and-clamps/vise_view.js';
import { createHolderView } from './holder_view.js';
import { placesOf } from '../planner/several-parts/part_copies.js';
import { slotOf, useTools, toolsOf } from './tool_colours.js';
import { LOAD_RGB } from './load_colours.js';
import { TOO_MUCH } from '../planner/speeds-and-feeds/load_along.js';

const DELAY_MS = 70;      // drawn this far behind the samples, so there is always one to move towards
const TOL = 0.005;        // inch, for Compare
const runningNow = (s) => !!s && (s.sim.active || (!s.sim.on && (s.interp !== 'IDLE' || s.paused)));

/** which way the nearest surface of a part looks that a line of sight meets, or null. placed: placePart()'s mesh and index */
export function facing(placed, ray) { const hit = meets(placed, ray); return hit && hit.n; }
/** and where: {n: which way it looks, p: the place} */
export function meets({ mesh, index }, { o, dir }) {
  let best = Infinity, n = null;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 7, index[t + 1] * 7, index[t + 2] * 7], ux = mesh[b] - mesh[a], uy = mesh[b + 1] - mesh[a + 1], uz = mesh[b + 2] - mesh[a + 2], wx = mesh[c] - mesh[a], wy = mesh[c + 1] - mesh[a + 1], wz = mesh[c + 2] - mesh[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, den = nx * dir[0] + ny * dir[1] + nz * dir[2];
    if (Math.abs(den) < 1e-15) continue;
    const s = (nx * (mesh[a] - o[0]) + ny * (mesh[a + 1] - o[1]) + nz * (mesh[a + 2] - o[2])) / den;
    if (s <= 0 || s >= best) continue;
    const px = o[0] + dir[0] * s - mesh[a], py = o[1] + dir[1] * s - mesh[a + 1], pz = o[2] + dir[2] * s - mesh[a + 2], l2 = nx * nx + ny * ny + nz * nz;
    const v = ((uy * pz - uz * py) * nx + (uz * px - ux * pz) * ny + (ux * py - uy * px) * nz) / l2, u = ((py * wz - pz * wy) * nx + (pz * wx - px * wz) * ny + (px * wy - py * wx) * nz) / l2;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    best = s;
    const l = -Math.sign(den) * Math.sqrt(l2);
    n = [nx / l, ny / l, nz / l];
  }
  return n && { n, p: o.map((v, i) => v + dir[i] * best) };
}

/** vise(): the shop's, or null: an ordinary one; onLedges(): `ledges`, `unseen` or `colours` is another now; onLife(state, missed): the display took the 3D view away ('away'), gave it back ('here'), or only
 *  lines are drawn ('plain'); missed: something was asked of it meanwhile that it could not say, such as check() */
export function createStage(box, { onShare = () => {}, onCompare = () => {}, onFinish = () => {}, onLedges = () => {}, onLife = () => {}, vise: shopVise = () => null, early = null } = {}) {
  let begun = early;          // {viewer, hd, sign, pressed(): somebody waits for a button}: the view with a part in it that was there before this script (page/first_look.js)
  const viewer = begun ? begun.viewer : startView(box);
  let hd = null;
  let partView = null;
  // a program for a whole part (whole_view.js): its holdings, the one that is shown, and where its piece is on the way to the next
  let byHand = false, atMachine = false, resting = false;          // atMachine: somebody is setting up or jogging. Else the tool that hangs over the part at rest says nothing, and is in the way
  let stations = [], ended = null, here = -1, vises = null, pose = null, places = null, placed = new Map(), turning = -1, vise = [], marked = null, viseOn = true;          // viseOn: the vise is shown
  let solid = null, whole = null;
  let given = null;         // what the solid view was given to cut
  const FIRST_MS = 600;     // a press that waited for the page is seen before the display is busy with the long shader
  /** (what lies there already, from the first look, is not cut again) */
  const give = (cuts) => { given = cuts; const same = begun && begun.sign && hd === begun.hd && hd.key === cuts.key, held = begun; begun = null; if (!same) hd.set(cuts); else if (hd.same) hd.same(cuts); if (held && hd.go) { const it = hd; setTimeout(() => it.go(), held.pressed && held.pressed() ? FIRST_MS : 0); } };
  let finish = null, wholeMaps = null;
  let judged = null, wholly = false;          // checkAll()'s last answer: {of, by, rows}; COMPARE shows the whole piece
  // clamps: drawn with whatever is shown, and moved by hand
  let clampView = null, boxes = [], hand = null, spot = null, waiting = [];          // waiting: setMarks()'s
  // the holder over the cutter, while the view is somewhere in the program (not at rest: it would hide the finished cut). of(n): {rows, up} of a tool, or null; bad: the moves where it hits something
  let holder = null, holders = { of: () => null, bad: new Set(), on: true };
  // ---------------------------------------------------------------- all that draws, made at the start, and made anew when the display gives the view back
  function makePainters() {
    try { hd = begun && begun.hd ? begun.hd : startMetal(viewer); if (hd) partView = createPartView(viewer.gl); } catch (e) { console.warn('solid view off:', e); }
    solid = hd && posed(hd, () => pose);
    whole = partView && posed(partView, () => pose);
    if (hd) { viewer.setSolidPainter(solid); hd.setActive(true); }
    finish = createFinish(hd, { viewer, given: () => (hd && hd.key ? given : null), seen: () => showing === 'stock' && !pose, told: onFinish });
    wholeMaps = hd && createWholeMaps(viewer.gl);
    try { clampView = createClampView(viewer.gl); } catch (e) { console.warn('clamps are not drawn:', e); }
    try { holder = createHolderView(viewer.gl); } catch (e) { console.warn('holders are not drawn:', e); }
  }
  let marksOn = false, missed = false;          // Surface finish was ticked; see onLife
  /** nothing is drawn, asked or read back while the view is away: this stage is then as on a display that draws no solid parts, and goes on */
  function dropPainters() {
    marksOn = marksOn || finish.on;
    for (const p of [hd]) if (p && p.destroy) p.destroy();
    second = begun = null;
    hd = partView = solid = whole = wholeMaps = clampView = holder = given = null;
    ahead = copying = null;          // (what was made beforehand is gone with them)
    bare = '';
    clearTimeout(compareTid);
    compareTid = 0;
    viewer.setSolidPainter(null);
    viewer.setAlso(null);
  }
  /** everything into painters that were made anew: the same program, the same place in it, the same thing shown */
  function refill() {
    bare = halfway = '';
    drawn = toolNo = null;
    if (hd) {
      if (partView) partView.set(partNow());
      feed();
      if (showing === 'part') viewer.setSolidPainter(whole);
      if (marksOn) finish.set(true);
      marksOn = false;
    }
    drawBoxes();
    compareMaps();
    options();
  }
  viewer.onLife = (is) => {
    dropPainters();
    if (is === 'here') { makePainters(); refill(); }
    const m = missed;
    if (is === 'here') missed = false;
    onLife(is, m);
  };
  /** a step that draws: when the display takes the view away in the middle of it, what is left of it is done by refill() */
  const step = (f) => (...a) => { try { return f(...a); } catch (e) { if (!viewer.away) throw e; return undefined; } };
  /** a question to the cut that is drawn: what is read back from a view that is away is no answer, and must not be taken for one */
  const asked = (f, none = null) => (...a) => { let r = none; if (!viewer.away) try { r = f(...a); } catch (e) { if (!viewer.away) throw e; } if (!viewer.away) { if (!hd && viewer.linesForNow) missed = true; return r; } missed = true; return none; };
  dragBoxes(box, { ray: (x, y) => viewer.rayAt(x, y), boxes: () => boxes, may: () => !!hand && !!clampView && !runningNow(state), move: (i, at) => hand.move(i, at), done: (i) => hand.done(i) });

  /** the clamps, and a place somebody asked to see */
  /** what is under a block that clamps hold: a board, that may be cut into */
  const under = () => (src && src.workpiece && !src.workpiece.estimated && !src.before ? [boardUnder(src.workpiece)] : []);
  function drawBoxes() { if (!clampView) return; const all = [...(!viseOn || free() || (quiet && !boxes.length) ? [] : stations.length || !boxes.length ? vise : under()), ...(free() || (stations.length && stations[here] && stations[here].h.n > 1) ? [] : boxes), ...marks(), ...(spot ? [spot] : [])]; clampView.set(all); viewer.setAlso(all.length || holder ? (f) => { clampView.draw(f); if (holder) holder.draw(f); } : null); }

  /** a mark at each place where something is changed and not made yet, of the holding that is shown */
  function marks() {
    const s = stations[here], box1 = s ? s.box : src && src.workpiece, r = box1 && waiting.length ? Math.max(0.03, 0.009 * Math.hypot(...box1.max.map((v, a) => v - box1.min[a]))) : 0;
    if (!r || pose || src.preview) return [];
    const own = s ? segs().slice(s.from, s.to) : segs(), at = (m) => (m.lines.size ? marksOf(own.filter((q) => m.lines.has(q.line)), m.holes) : !s || !m.holding || s.h.n === m.holding ? m.at : []);
    return waiting.flatMap(at).slice(0, 200).map((p) => ({ lo: p.map((v) => v - r), hi: p.map((v) => v + r), tone: 'new', over: true }));
  }
  // where in the view the last press was
  let pressed = [0, 0];
  if (box.addEventListener) box.addEventListener('pointerup', (e) => { const q = box.getBoundingClientRect(); pressed = [e.clientX - q.left, e.clientY - q.top]; }, true);

  let state = null;
  let src = null;           // what is drawn: {key, result, workpiece, tool_table, tool_profiles}
  let line = timeline([]), show = showLine(line);
  let gen = 0;
  let scrub = null;         // share of the time, or null: all of it
  let showing = 'stock';
  let path = true;
  let hover = false;
  let faint = false;        // the marked cut strong, the others faint
  let picked = null;        // told of a cut that is pressed
  let load = null, loadOn = false, loadPick = null;          // how hard the cutter works (page/cuts/next_load.js), is its way drawn in those colours, and who is told of a press on it
  let drawn = null;         // last cut position drawn
  let toolNo = null;
  let runId = null;
  let compareTid = 0;
  const buf = [];           // [{t, pos, u}] samples of a run
  let offset = null;
  let machine = null;       // {rapid, accel}: how fast it really moves
  let placedNow = null;     // the finished part, as setPart() got it
  makePainters();

  const cutsOf = (p) => ({ key: p.key, segments: p.result.segments, bounds: { min: p.workpiece.min, max: p.workpiece.max }, toolTable: p.tool_table || {}, toolProfiles: p.tool_profiles || {} });
  const segs = () => (src ? src.result.segments : []);
  let bare = '';           // what is left off the piece at rest: '', 'under' or 'whole', see bared()
  let wider = false;        // the view was made wider for a turn, see turn()
  const asBefore = () => { if (wider) { wider = false; viewer.fitOver(false); } };
  let quiet = false;        // the finished part of one holding, at rest: without all the ways of the cutter over it and no vise round it, as one of several holdings is
  function options() {
    const p = showing !== 'part' && !pose && ((path && !free() && !quiet) || dyed());
    viewer.setSolidOptions({ showPath: p, showHighlight: p || hover, faint, showTool: !pose && !resting });
  }
  // ---------------------------------------------------------------- the colours of the cutter's load
  const dyed = () => loadOn && !!load && !!src && !src.preview && showing === 'stock' && load.first.length === segs().length + 1;
  const dye = (from = stations[here] ? stations[here].from : 0) => (dyed() ? { first: load.first, till: load.till, kind: load.kind, colours: LOAD_RGB, strong: TOO_MUCH, from } : null);
  /** the way as far as it is cut by now, all of it at rest */
  const wayTo = (at) => { if (dyed()) viewer.setTime((scrub !== null && scrub !== restAt()) || runningNow(state) ? at - (stations[here] ? stations[here].from : 0) : Infinity); };
  const about = (list) => [{ min: src.workpiece.min, max: src.workpiece.max }, ...list.map((b) => ({ min: b.lo, max: b.hi }))];
  /** home: it is shown finished, as goHome() has it, from the first picture on: then its holdings are not drawn one after the other before */
  function setSource(next, { fit = true, home = false } = {}) {
    src = next && next.result ? { ...next, key: begun && begun.sign && begun.sign === signOf(next, next.whole) ? 'first' : `next:${gen += 1}` } : null;
    useTools(toolsOf(segs()));
    line = timeline(segs(), machine);
    scrub = null;
    drawn = null;
    toolNo = null;
    load = null;
    marked = pose = null;
    wider = false;
    here = turning = -1;
    stations = src ? stationsOf(src, src.whole) : [];
    moves = { of: null, by: [] };
    vises = stations.length ? visesOf(stations, placesOf, (shopVise() || {}).kind) : null;
    vise = stations.length ? [] : oneVise(src, shopVise());
    show = showLine(line, stations);
    if (spot || clampView) { spot = null; drawBoxes(); }
    bare = '';               // (what was left off the one before is no matter of this one)
    ended = endedIn(stations);
    // (one that is only looked at rests as one that was opened does: the finished part, and not its last holding, bottom up in the vise)
    if (stations.length && src.preview) scrub = restAt(0);
    if (stations.length && home && !src.preview && ended && !runningNow(state)) { scrub = restAt(0); enter(0, fit, showing === 'stock'); return; }
    if (stations.length) { enter(src.preview ? 0 : stations.length - 1, fit); return; }
    // (the piece fills the picture; its vise reaches out of it, and Fit once more has all of that too)
    viewer.setResult(src ? { ...src.result, ...(viseOn && vise.length ? { fit: about([]), all: about(vise) } : {}) } : null, { fit });
    viewer.setWorkpiece(src ? src.workpiece : null);
    viewer.highlightSegments([]);
    feed();
    compareMaps();
    options();
  }
  /** what is cut, to what draws it: the holding that is shown, or the program with one */
  function feed(done = false) {
    if (!hd) return;
    const s = stations[here];
    if (done) { bared(true, true); return; }
    if (wholeMaps && wholeMaps.drop) { hd.setCompare(null); wholeMaps.drop(); }
    const cuts = stations.length ? s && cutsIn(here) : src && src.workpiece && segs().length ? { ...cutsOf(src), turns: !!src.turns, before: src.before ? { ...cutsOf(src.before), rows: src.before.rows, shift: src.before.shift } : null } : null;
    if (cuts) give(cuts); else { given = null; hd.clear(); }
  }
  // What the metal is given for each place of the time line is written once, and it is the same object each time: by that, and by `of`, the metal knows what it has made already (stock_hd.js)
  let given1 = { of: null };
  const once = (name, make) => { if (given1.of !== stations) given1 = { of: stations }; return name in given1 ? given1[name] : (given1[name] = make()); };
  /** the cuts of the k-th holding, and those before it; null: it has none */
  const cutsIn = (k) => once(k, () => cutsNow(k)), cutsWhole = () => once('whole', () => ({ ...wholeCuts({ key: src.key, program: src, first: stations[0], mine: movesIn(0), ended }), of: src }));
  function cutsNow(k) {
    const s = stations[k], mine = movesIn(k), tables = { toolTable: src.tool_table || {}, toolProfiles: src.tool_profiles || {} };
    return !mine.length ? null : { of: src, key: `${src.key}:${k}`, segments: mine, bounds: { min: s.box.min, max: s.box.max }, ...tables, before: s.before.map((b, i) => ({ key: `${src.key}:${k}:${i}`, segments: b.segments || segs().slice(b.from, b.to), bounds: b.box, rows: b.rows, shift: b.shift, ...(b.tool ? { toolTable: { [b.tool.tool]: b.tool.diameter }, toolProfiles: {} } : tables) })) };
  }
  // ---------------------------------------------------------------- the holdings that are not in the view, made while nothing happens
  // To make one takes a long program half a second or more, and whoever drags over a turn of it stood still that long. So they are made beforehand, a few milliseconds of it at each picture: when the view has
  // its picture and is at rest, and never while something is dragged, played or cut
  const CALM_MS = 400, AHEAD_MS = 6, AHEAD_MOVES = 3000;
  let ahead = null, copying = null;          // the program that has all of it; {k, list}: a holding whose moves are being written
  function beforehand() {
    if (ahead === stations || stations.length < 2 || !hd || !hd.ahead || !hd.key || !hd.traced || src.preview || runningNow(state) || !(viewer.calmFor >= CALM_MS)) return;
    const n = stations.length, home = isHome(), far = (k) => (home ? (k ? n - k : 1.5) : Math.abs(k - here)), next = stations.map((_s, k) => k).sort((a, b) => far(a) - far(b));
    for (const k of next) {
      if (moves.of === stations && moves.by[k]) continue;
      const s = stations[k], all = segs();
      if (!copying || copying.of !== stations || copying.k !== k) copying = { of: stations, k, list: [] };
      const { list } = copying;
      for (let i = list.length, end = Math.min(s.to - s.from, i + AHEAD_MOVES); i < end; i++) list.push(moveOf(s, k, all[s.from + i], i));
      if (list.length < s.to - s.from) return;
      if (moves.of !== stations) moves = { of: stations, by: [] };
      moves.by[k] = list;
      copying = null;
      return;
    }
    const list = next.map(cutsIn), whole = ended ? cutsWhole() : null;
    if (whole) list.splice(home ? 0 : n - here, 0, whole);
    if (!hd.ahead(list.filter(Boolean), AHEAD_MS)) ahead = stations;
  }
  // ---------------------------------------------------------------- a program with several holdings
  /** the finished part as this holding has it */
  function partOf(h) {
    const key = `${h.fixture ? h.n : ''}${h.face} ${JSON.stringify(h.origin)}`;
    if (!placed.has(key)) placed.set(key, places ? places(h) : null);
    return placed.get(key);
  }
  /** the end of a holding, before the turn */
  const restAt = (k = here) => (stations.length > 1 && k >= 0 && k < stations.length - 1 ? show.marks[k].at - 1e-6 : null);
  /** the finished part, as a part that was just opened shows it: its first holding, all cut. For a program with one holding that is its end */
  const isHome = () => !!src && !runningNow(state) && !pose && scrub === restAt(0);
  // there it is drawn as the whole program leaves it, by itself: what the later holdings cut is off, too, and no vise is round it, for it lies in none any more. Where they can't
  // all be drawn at once (a plate with several parts), only the metal underneath is left out that one of them takes away
  const free = () => bare === 'whole';
  function bared(on, anew = false) {
    const want = on && ended ? 'whole' : on ? 'under' : '';
    if (bare === want || !hd || (!hd.key && !anew) || here !== 0 || stations.length < 2) return;
    const { box: b, h } = stations[0], q = want === 'under' && places ? partOf(h) : null, low = q && q.bounds ? q.bounds.min[2] : -Infinity;
    if (want === 'under' && !(low > b.min[2] + 1e-3 && low < b.max[2] && underneath(stations, 0))) return;
    bare = want;
    if (want === 'whole') give(cutsWhole());
    else if (want) give(once(`under ${low}`, () => ({ ...cutsIn(0), key: `${src.key}:0:under`, bounds: { min: [b.min[0], b.min[1], low], max: b.max }, before: [] })));
    else give(cutsIn(0));
    drawn = null;
    drawBoxes();
    options();
  }
  const partNow = () => (stations[here] && places ? partOf(stations[here].h) : placedNow);
  /** the moves of a holding. (Each is written anew for its holding, and with a third of a million of them that is 50 MB each time: the view, the metal and the check take the same ones) */
  let moves = { of: null, by: [] };
  const movesIn = (k) => { if (moves.of !== stations) moves = { of: stations, by: [] }; return (moves.by[k] ||= movesOfHolding(stations[k], k, segs())); };
  /** the view goes to one of the holdings: its moves, the piece as the ones before it left it, its vise. What stands still in the room stays where it is */
  function enter(k, fit = false, done = false) {
    const s = stations[k], was = here;
    if (!fit && was === k) return;
    here = k;
    pose = null;
    drawn = null;
    bare = '';
    const mine = movesIn(k), room = 0.3 * Math.hypot(...s.box.max.map((v, a) => v - s.box.min[a]));
    viewer.setResult({ ...src.result, segments: mine, bounds: { min: s.box.min.map((v) => v - room), max: s.box.max.map((v) => v + room) }, fit: roomOf(stations, vises, k), over: roomOf(stations, null, k, true), ...(viseOn ? { all: roomOf(stations, vises, k, true) } : {}) }, { fit, ...(dyed() ? { paint: dye(s.from) } : {}) });
    if (!fit && was >= 0) { const [a, b] = was < k ? [was, k] : [k, was], off = [0, 1, 2].map((i) => stations.slice(a + 1, b + 1).reduce((n, q) => n + q.off[i], 0) * (was < k ? -1 : 1)); viewer.carry(off); }
    viewer.setWorkpiece({ min: s.box.min, max: s.box.max, edges: k ? [] : (src.workpiece || {}).edges || [] });
    lit();
    feed(done);
    asBefore();
    if (partView && places) partView.set(partOf(s.h));
    vise = vises(k);
    drawBoxes();
    compareMaps();
    options();
  }
  /** the piece on its way to holding k: s, 0 to 1. (Somebody who stops there looks at one picture, and that gets sharp as any other at rest) */
  let halfway = '';
  function turn(k, s) {
    const there = `${k} ${s}`;
    if (pose && there === halfway) return;
    halfway = there;
    const swap = isSwap(stations[k - 1], stations[k]) ? swapPose(stations[k - 1], stations[k], s) : null, on = swap ? k - 1 + swap.k : k - 1;
    if (here !== on) enter(on);
    if (hd && hd.key) hd.target(on === k ? 0 : stations[k - 1].to - stations[k - 1].from, 0);
    const first = !pose || !!bare, now = swap || turnPose(stations[k - 1], stations[k], s);
    if (bare) bared(false);          // (from the finished part straight into a turn: the piece as its first holding leaves it, in its vise)
    pose = swap ? swap.pose : now;
    turning = k;
    drawn = null;
    vise = swap ? vises(on, now.open) : now.half ? vises(k, now.open).map((b) => ({ ...b, lo: b.lo.map((v, a) => v + stations[k].off[a]), hi: b.hi.map((v, a) => v + stations[k].off[a]) })) : vises(k - 1, now.open);
    drawBoxes();
    if (holder) holder.at(null);
    // (on its way over the piece is higher than anything the view was fitted to)
    if (first && viewer.fitOver && viewer.fitOver(true)) wider = true;
    if (first) { viewer.setTool(null); toolNo = null; viewer.setToolPosition(null); viewer.setWorkpiece(null); options(); }
    viewer.requestRedraw();
  }
  /** it lies in the vise again */
  function seated() {
    if (!pose) return;
    pose = null;
    turning = -1;
    const s = stations[here];
    asBefore();
    vise = vises(here);
    viewer.setWorkpiece({ min: s.box.min, max: s.box.max, edges: here ? [] : (src.workpiece || {}).edges || [] });
    drawBoxes();
    options();
  }
  /** the turn the machine waits for, shown again and again: up, over, in, and a moment to look at it */
  function waits(now) {
    const k = state && state.turns && !(src && src.preview) ? state.turns.waiting : null;
    if (!k || !stations[k]) return false;
    const t = (now % 4500) / 1000;
    turn(k, Math.max(0, Math.min(1, (t - 0.8) / 2)));
    onShare(show.to(shareAtSeg(line, stations[k].from)), line, shareAtSeg(line, stations[k].from));
    return true;
  }
  function lit() {
    const mine = stations[here], all = segs(), out = [];
    if (marked) for (let i = mine ? mine.from : 0, end = mine ? mine.to : all.length; i < end; i++) if (marked.has(all[i].line)) out.push(mine ? i - mine.from : all[i].index);
    viewer.highlightSegments(out);
  }
  function setTool(n) {
    if (n === toolNo) return;
    toolNo = n;
    const d = Number(((src && src.tool_table) || {})[n]) || 0;
    const q = holder && holders.on && d > 0 ? holders.of(n) : null;
    if (holder) holder.set(q && q.rows, q ? q.up : 0);
    viewer.setTool(d > 0 ? { ...(((src.tool_profiles) || {})[String(n)] || {}), diameter: d, length: q ? q.up : Math.max(0.75, d * 3), flutes: 0 } : null);
  }
  // cut up to move u (its whole part: moves done, the rest: how far along the next one)
  function drawAt(u, pos) {
    const n = segs().length;
    const at = Math.max(0, Math.min(n, u));
    const i = Math.floor(at);
    if (stations.length) { let k = stations.length - 1; while (k && stations[k].from > i) k -= 1; if (k !== here) enter(k); seated(); bared(showing === 'stock' && isHome()); }
    if (pos) viewer.setToolPosition(pos);
    if (holder) { holder.at(pos && ((scrub !== null && scrub !== restAt()) || runningNow(state)) ? pos : null); holder.bad(holders.bad.has(Math.min(i, n - 1))); }
    if (drawn !== null && Math.abs(drawn - at) < 1e-6) return;
    drawn = at;
    if (hd && hd.key) hd.target(stations.length ? i - stations[here].from : i, at - i);
    wayTo(at);
    viewer.requestRedraw();
    { const share = shareAtSeg(line, i, at - i); onShare(scrub ?? show.to(share, true), line, share); }
    if (showing === 'compare') { if (finished() !== wholly) compareMaps(); compareSoon(); }
  }
  function sampled(now) {
    const rt = now - offset - DELAY_MS;
    let k = buf.length - 1;
    while (k > 0 && buf[k - 1].t > rt) k -= 1;
    const b = buf[k];
    const a = buf[k - 1];
    if (!a || rt >= b.t) return b;
    const f = Math.max(0, (rt - a.t) / (b.t - a.t));
    return { pos: a.pos.map((v, i) => v + (b.pos[i] - v) * f), u: a.u + (b.u - a.u) * f };
  }
  const ledges = () => (hd && showing === 'stock' ? hd.ledges || '' : '');
  /** what of the other holdings' cuts is not in the picture though it belongs there, see `unseen` below */
  let wholeOff = false;
  const unseen = () => {
    if (!hd || !hd.key || stations.length < 2 || pose || showing === 'part') return '';
    return hd.others || (showing === 'stock' && ended && isHome() && bare !== 'whole' ? 'coming' : '');
  };
  /** COMPARE's colours in the picture: '' all of them, 'coming': none yet, 'others coming': only on this side, 'missing', 'others missing': this display can't */
  const colours = () => (!hd || !hd.key || showing !== 'compare' ? '' : hd.colours || (wholly && !hd.wholeReady ? `others ${wholeOff ? 'missing' : 'coming'}` : ''));
  let toldLedges = '  ', readUnseen = '';          // readUnseen: what the page was given when it last asked. It asks in the middle of a frame, too, when a program was just opened
  const rests = (on) => { if (on !== resting) { resting = on; options(); viewer.requestRedraw(); } };
  function frame(now) {
    // (whatever happens to one picture: the next one is asked for)
    try { step(picture1)(now); } finally { requestAnimationFrame(frame); }
  }
  function picture1(now) {
    const calm = !stations.length && !!placedNow && !marked && !faint && !!src && !src.preview && !atMachine && isHome();
    if (calm !== quiet) { quiet = calm; options(); drawBoxes(); viewer.requestRedraw(); }
    if (waits(now)) { /* the machine waits for this turn */ } else if (src && !src.preview && runningNow(state) && buf.length) {
      const s = sampled(now);
      const seg = segs()[Math.min(segs().length - 1, Math.floor(s.u))];
      rests(false);
      if (seg) setTool(seg.tool);
      drawAt(s.u, s.pos);
    } else if (src) {
      const place = show.from(scrub == null ? 1 : scrub), c = segAtShare(line, place.share);
      const seg = segs()[c.idx];
      // (at rest, wherever that is on the time line, nothing hangs over the part)
      if (scrub != null) rests(!atMachine && scrub === restAt());
      if (scrub != null && place.turn) { turn(place.turn.k, place.turn.s); onShare(scrub, line, place.share); } else if (scrub != null && seg) { const own = byHand && !src.preview && state; setTool(own ? state.tool || 0 : seg.tool); drawAt(c.idx + c.t, own ? state.pos_work : pointOn(seg, c.t)); }
      else {
        const there = atMachine && !src.preview && state;
        rests(!there);
        setTool(there ? state.tool || 0 : 0);
        drawAt(c.idx + c.t, there ? state.pos_work : null);
      }
    } else rests(!atMachine);          // nothing is in the view: no tool either
    finish.tick(now);
    beforehand();
    const lacks = `${ledges()} ${unseen()} ${colours()}`;
    if (lacks !== toldLedges || readUnseen !== unseen()) { toldLedges = lacks; readUnseen = unseen(); onLedges(); }
  }
  requestAnimationFrame(frame);

  // ---------------------------------------------------------------- the finished part
  /** the last of several holdings is in the view, all of it cut: then COMPARE is about the whole piece */
  const finished = () => stations.length > 1 && here === stations.length - 1 && !pose && (drawn === null || drawn >= stations[here].to);
  /** the part from the side of every holding, for the whole piece; null as long as the display is not ready for it */
  function wholeOf() {
    if (!hd.wholeReady) { hd.prepareWhole().then(() => { if (showing === 'compare') { compareMaps(); viewer.requestRedraw(); } }, (e) => { wholeOff = !viewer.away; console.warn('COMPARE of the whole piece is off:', e); }); return null; }
    const s = stations[here], sides = [{ h: s.h, box: { min: hd.frame.lo, max: hd.frame.lo.map((v, a) => v + hd.frame.span[a]) } }, ...s.before.slice(1 - SIDES_MOST)];
    const maps = wholeMaps.make(`${hd.key} ${gen}`, () => sides.map((q) => { partView.set(partOf(q.h)); return partView.field(q.box.min, q.box.max.map((v, a) => v - q.box.min[a])); }));
    partView.set(partNow());
    return maps;
  }
  function compareMaps() {
    if (!hd) return;
    const on = showing === 'compare' && partView && partView.active && hd.frame;
    wholly = !!on && !!places && finished();
    const whole = wholly ? wholeOf() : null, maps = on ? partView.maps(hd.frame, partView.aside ? null : hd.piece) : null;          // (in this order: the first one puts other sides of the part into partView)
    hd.setCompare(maps ? { ...maps, tol: TOL, later: !!underneath(stations, here), whole } : null);
    if (on) compareSoon(); else { if (partView && partView.rest) partView.rest(); onCompare(null); }
  }
  function compareSoon() {
    if (compareTid) return;           // reading the heights back is slow: not for every frame
    compareTid = setTimeout(() => {
      compareTid = 0;
      if (viewer.away || showing !== 'compare' || !partView || !partView.active || !hd.frame) return;
      const done = drawn === null || drawn >= (stations.length ? stations[here].to : segs().length), r = asked(held)(done), s = stations[here];
      if (viewer.away) return;
      if (!r || !s) { onCompare(r); return; }
      const next = underneath(stations, here), rows = done && !pose && stations.length > 1 && !runningNow(state) ? judge() : null;
      if (!viewer.away) onCompare({ ...r, under: Math.max(0, partOf(s.h) ? partOf(s.h).bounds.min[2] - s.box.min[2] : 0), later: next ? next.h.n : 0, mine: (rows || []).find((q) => q.h === s.h) || null, whole: finished() ? rows : null });
    }, 250);
  }
  /** the cut held against the part; both: of a second side that is all cut also what neither side has cut */
  function held(done) {
    const cut = hd.heightField(1024), r = cut && partView.compare(cut, TOL), piece = done && r && !partView.aside ? hd.piece : null;
    return r ? { ...r, both: piece && partView.both(cut, piece, TOL) } : null;
  }
  /** checkAll() */
  function judge() {
    if (judged && judged.of === src && judged.by === placed) return judged.rows;
    const at = here, out = [];
    out.missed = 0;          // holdings that cut something and could not be looked at: then nobody says that all of it is made
    for (const [k, s] of stations.entries()) { if (s.h.fixture || out.some((q) => q.h === s.h)) continue; enter(k); const r = allCut() ? held(true) : null, cut = r && hd.heightField(1024); if (r) out.push({ k, h: s.h, ...r, cut, part: partView.field(cut.lo, cut.span) }); else if (movesIn(k).length) out.missed += 1; }
    if (stations[at]) enter(at);
    if (viewer.away) return null;          // (taken away in the middle: what was read is no answer)
    return judgedOf(out);
  }
  /** out: the holdings, each held against its part by itself */
  function judgedOf(out) {
    // (the heights of all of them are needed only until it is known what each one leaves for the others)
    if (out.length) heldByAll(stations, out.map((q) => ({ ...q, bottom: q.part.low })), TOL).forEach((q, i) => { Object.assign(out[i], { now: q.now, stays: q.stays, then: q.later }); delete out[i].cut; delete out[i].part; });
    if (out.length) judged = { of: src, by: placed, rows: out };
    return out.length ? out : null;
  }
  let second = null;          // {hd, view}: the metal and the part once more, for judgeSoon()
  /** What checkAll() finds, worked out beside the picture in steps, each after breath(): so nobody who touches the page meanwhile waits for all of it. checkAll() has the answer at hand then. Where it
   *  can't be done like that, or the program was changed meanwhile, there is none, and checkAll() does it at once */
  let judging = Promise.resolve();
  const judgeSoon = (breath) => (judging = judging.then(() => judgeNext(breath)));          // (one after the other: they share the metal that they look at)
  async function judgeNext(breath) {
    const of = src, by = placed, all = stations, on = () => src === of && placed === by && !viewer.away && !!hd && !!partView && partView.active && !runningNow(state);
    if (!of || of.preview || !all.length || !places || !on() || (judged && judged.of === of && judged.by === by) || (globalThis.navigator && navigator.deviceMemory < 4)) return;
    try {
      const own = second ||= { hd: heightsOnly(viewer), view: createPartView(viewer.gl) }, out = [];
      for (const [k, s] of all.entries()) {
        if (s.h.fixture || all.findIndex((q) => q.h === s.h) !== k) continue;
        await breath();
        const cuts = on() && cutsIn(k);
        if (!on()) return;
        if (!cuts) continue;
        own.hd.set(cuts);
        await breath();
        if (!on()) return;
        const cut = await own.hd.heightFieldSoon(1024, breath);
        await breath();
        if (!on()) return;
        own.view.set(partOf(s.h));
        const part = cut && own.view.field(cut.lo, cut.span);
        await breath();
        if (!on()) return;
        const r = part && own.view.compare(cut, TOL), piece = r && !own.view.aside ? own.hd.piece : null;
        await breath();
        if (!on()) return;
        if (!r) return;          // (then checkAll() looks, and says what it could not see)
        out.push({ k, h: s.h, ...r, both: piece && own.view.both(cut, piece, TOL), cut, part });
      }
      await breath();
      if (on()) judgedOf(out);
    } catch (e) { if (!viewer.away) console.warn('the check beside the picture:', e); } finally {
      if (second && !viewer.away) { second.view.set(null); second.hd.clear(); second.hd.rest(); }
    }
  }
  /** for a look at all of the cut: the view goes back to where it was at the next frame */
  function allCut() {
    if (!hd || !hd.key || !src || src.preview || !partView || !partView.active || runningNow(state)) return false;
    drawn = null;
    seated();
    bared(false);
    hd.target(stations.length ? stations[here].to - stations[here].from : segs().length, 0);
    return true;
  }

  /** a press that nobody asked for: the move that made the place, in whichever holding, and the place itself go to whoever wants to know (next_here.js). Through a hole one sees nothing: there the top counts */
  function press(ray) {
    if (!src || src.preview || !src.workpiece || runningNow(state)) return;
    if (pose) return;
    if (dyed() && loadPick && loadPick(loadAt(...pressed))) return;
    const now = partNow(), s = stations[here], block = s ? s.box : src.workpiece, hit = now && meets(now, ray), p = hit ? hit.p : onLevel(ray, block.max[2]);
    if (!p) { picked(0, null); return; }
    const places1 = s ? placesIn(stations, here, p, { at: turned, back }) : [{ h: null, p, from: 0, to: segs().length }], cut = cutAt(places1, segs(), src.tool_table || {}, src.tool_profiles || {}), q = cut ? cut.q : places1[0], of = q.h && places ? partOf(q.h) : now;
    picked(cut ? cut.line : 0, { p: q.p, h: q.h, bounds: of ? of.bounds : null, places: places1, seen: !!hit, x: pressed[0], y: pressed[1],
      raw: !!hit && [0, 1, 2].some((a) => Math.abs(hit.n[a]) > 0.99 && [block.min[a], block.max[a]].some((v) => Math.abs(v - p[a]) < 0.003)) });
  }
  viewer.onRay = (ray) => { if (picked) press(ray); };
  /** the move whose way is drawn at this place of the view, and where on it: {i, t}, or null. No rapid ones */
  function loadAt(x, y) {
    if (!dyed() || pose) return null;
    const from = stations[here] ? stations[here].from : 0, all = stations[here] ? stations[here].to - from : segs().length, part = (scrub !== null && scrub !== restAt()) || runningNow(state), q = viewer.nearestTo(x, y, part && drawn !== null ? Math.min(all, Math.ceil(drawn - from)) : all, true);
    return q && { i: from + q.k, t: q.t };
  }

  return {
    viewer,
    // (while the view is away: as it was, and as it will be in a moment)
    get canCompare() { return !!partView || !!viewer.away; },
    get hasPart() { return partView ? !!partView.active : !!viewer.away && !!placedNow; },
    get line() { return line; },
    /** the moves it is of: the view may have the program later than the page, or another one for a while */
    get timed() { return segs(); },
    /** the G-code line of the move that is shown while the view is taken back in time, 0: all of it is */
    get atLine() { const s = scrub == null ? null : segs()[segAtShare(line, show.from(scrub).share).idx]; return s ? Number(s.line) || 0 : 0; },
    get showing() { return showing; },
    /** what the program cuts under the metal, as in a T-slot, when it is not in the picture of the cut: 'coming': in a moment, 'missing': this display can't; else '' */
    get ledges() { return ledges(); },
    /** what the other holdings cut, when it belongs in the picture and is not there: 'coming': in a moment, until then the picture shows one holding alone, 'missing': this display can't; else ''. colours: the same of COMPARE's */
    get unseen() { return (readUnseen = unseen()); },
    get colours() { return colours(); },
    /** done when picture() has all of the cut in it, or never will. Whoever keeps or prints one waits for that */
    whole: async () => { if (hd && stations.length > 1) await hd.prepareOthers(); },
    get wholeReady() { return !hd || stations.length < 2 || hd.othersReady; },
    /** what is in the view is not the loaded program */
    get previewing() { return !src || !!src.preview; },
    setSource: step(setSource),
    /** 'here', 'away' or 'plain' (viewer.js) */
    get life() { return viewer.life || 'here'; },
    /** why there are only lines, in words */
    get linesWhy() { return viewer.linesForNow ? 'Only lines are drawn for now' : 'This display can\'t draw solid parts'; },
    /** the program that cut the other side of this piece before: {result, workpiece, tool_table, tool_profiles, rows, shift} */
    setBefore: step((b) => {
      if ((!hd && !viewer.away) || !src || !src.workpiece || !segs().length) return;
      src.before = b;
      feed();
      drawn = null;
      compareMaps();
      viewer.redraw();
    }),
    onState(s) {
      state = s;
      const live = !s.sim.on && s.live_seg;
      const n = segs().length;
      const u = s.sim.on ? Number(s.sim.seg_idx || 0) + (s.sim.done ? 0 : Number(s.sim.seg_t || 0)) : live ? Number(live.idx) + Number(live.t || 0) : null;
      if (!runningNow(s)) { buf.length = 0; return; }
      if (s.sim.run_id !== runId) { runId = s.sim.run_id; buf.length = 0; scrub = null; }
      scrub = null;
      const now = performance.now();
      const t = s.t * 1000;
      if (offset == null || Math.abs(now - t - offset) > 500) { offset = now - t; buf.length = 0; }
      else offset = Math.min(now - t, offset + 0.02);
      const last = buf[buf.length - 1];
      if (last && t <= last.t) return;
      const pos = (s.sim.on && s.sim.pos ? s.sim.pos : s.pos_work).map(Number);
      const at = Math.min(n, u ?? (last ? last.u : 0));
      if (last && t - last.t > 150) buf.push({ ...last, t: t - 34 });
      buf.push({ t, pos, u: at });
      while (buf.length > 60) buf.shift();
    },
    /** how fast the machine moves: the times are counted anew */
    setMachine(m) { if (JSON.stringify(m || null) === JSON.stringify(machine)) return false; machine = m || null; line = timeline(segs(), machine); show = showLine(line, stations); return true; },
    /** the time line as it is drawn: with a gap for every turn (showLine() in whole_view.js) */
    get shown() { return show; },
    /** the holdings of a program for a whole part (stationsOf()), and the one that is shown: its place among them, or -1 */
    get stations() { return stations; },
    get at() { return pose ? turning : here; },
    /** the piece is on its way there */
    get turning() { return !!pose; },
    /** the marks of the teeth (next_finish.js): {kind, on, set(on)} */
    get finish() { return { get kind() { return finish.kind; }, get on() { return viewer.away ? marksOn : finish.on; }, set(on) { marksOn = !!on && !!viewer.away; if (!viewer.away) finish.set(on); } }; },
    /** close to a place where they can be seen */
    lookClose() { const q = finish.place(); if (q) viewer.lookAt(q.p, q); return !!q; },
    /** the place on the time line where one of them begins, its piece in the vise */
    /** where the view rests when nothing is played: the holding that is shown, all cut; null: the end of the program. (A program that was just loaded begins with its first one, the top up: rest(0)) */
    rest: (k = here) => restAt(k),
    get home() { return isHome(); },
    /** what is shown there is the part as the whole program leaves it, and not only its first holding. (A display that can't draw what is cut has only the ways of the cutter there) */
    get homeDone() { return !!ended && ((!!hd && !unseen()) || !!viewer.away); },
    /** where the time line is, for scrubTo(): null: all of it */
    get place() { return scrub; },
    goHome() { scrub = restAt(0); byHand = false; },
    set atMachine(on) { atMachine = !!on; viewer.requestRedraw(); },
    /** the very end of the program, with what was cut last in front */
    get ended() { return scrub === null && !runningNow(state); },
    startOf(k) { const s = stations[k]; return !s ? 0 : k ? show.marks[k - 1].to + 1e-6 : 0; },
    /** put the time line at a share of the program (null: all of it). live: the tool is shown where the machine has it, as while it is jogged to zero */
    scrubTo(share, live = false) { scrub = share == null || share >= 1 ? null : Math.max(0, share); byHand = live && scrub !== null; },
    /** the time line is being dragged, or is let go */
    hold(on) { if (viewer.hold) viewer.hold(on); },
    /** what is made of the program that is open, to be shown at once: {programs, bytes, coming}, and whether that is all; for measuring */
    get kept() { return hd && hd.kept ? { ...hd.kept, all: ahead === stations } : null; },
    /** mark the moves of these G-code lines; hovering shows them also with the path off */
    mark(ngc, hovering = false) {
      hover = hovering;
      options();
      const set = new Set(ngc || []);
      marked = set.size ? set : null;
      lit();
      viewer.requestRedraw();
    },
    /** share of the time when the last move of these G-code lines is done, or null */
    endOf(ngc) {
      const set = new Set(ngc);
      let last = -1;
      segs().forEach((s, i) => { if (set.has(s.line)) last = i; });
      return last < 0 ? null : show.to(shareAtSeg(line, last + 1));
    },
    get busy() { return runningNow(state); },
    /** the finished cut as a picture, drawn at once (nothing is drawn while another tab is in front); '' without a solid view, and as long as what the other holdings cut is not in it: see whole() */
    /** (k: of one of its holdings, as the piece goes into the vise for it; least: how many dots its lower side has at least, for a picture that is printed) */
    picture: asked((k = -1, least = 0) => {
      const canvas = box.querySelector('canvas'), at = here;
      if (!canvas || !hd || !hd.key) return '';
      seated();
      // (wherever the view is in the program: the finished part, not the holding that was looked at last)
      if (stations[k]) enter(k); else { if (stations.length > 1) enter(0); bared(true); }
      if (hd.others) { drawn = null; if (stations[at]) enter(at); return ''; }
      // (the finished part fills its picture: the view keeps room for all holdings, and a small part stood far up in it)
      const unframe = !stations[k] && stations.length > 1 && viewer.frame ? viewer.frame(stations[here].box) : null;
      const was = path, [wide, high] = [canvas.clientWidth, canvas.clientHeight], more = Math.min(4, least / (Math.min(wide, high) * (globalThis.devicePixelRatio || 1) || 1)), style = canvas.getAttribute('style');
      if (more > 1) Object.assign(canvas.style, { width: `${Math.round(wide * more)}px`, height: `${Math.round(high * more)}px`, maxWidth: 'none', maxHeight: 'none' });      // (the same view, only bigger, and back again before anybody sees it)
      path = false;
      viewer.setSolidPainter(solid);
      hd.setCompare(null);
      viewer.setSolidOptions({ showPath: false, showHighlight: false, showTool: false });
      viewer.setTool(null);
      if (holder) holder.at(null);
      hd.target(stations[k] ? 0 : stations.length ? stations[here].to - stations[here].from : segs().length, 0);
      viewer.setToolPosition(null);
      viewer.redraw(true);
      const url = canvas.toDataURL('image/jpeg', 0.85);
      if (more > 1) { if (style === null) canvas.removeAttribute('style'); else canvas.setAttribute('style', style); }
      if (unframe) unframe();
      path = was;
      toolNo = null;
      drawn = null;                 // the view goes back to where it was at the next frame
      if (stations[at]) enter(at);
      viewer.setSolidPainter(showing === 'part' ? whole : solid);
      compareMaps();
      options();
      viewer.redraw();
      return url;
    }, ''),
    /** the whole cut held against the finished part: {gouge, left, ..., both} in inches, or null when it can't be */
    check: asked(() => (allCut() ? held(true) : null)),
    /** the same for every holding of the whole part: [{k, h, ...compare()'s, now, stays, then: beside the others, as heldByAll() in whole_held.js says}], each seen from its own side; null when it can't be */
    checkAll: asked(judge),
    checkSoon: judgeSoon,
    /** a place of the first holding's program as the one that is shown has it */
    fromFirst: (p) => { const s = stations[here], b = s && s.before[0]; return b ? turned(back(b), p) : p; },
    /** what turning the piece over is good for: {left, gone, stays, under} (part_piece.js); r: the smallest cutter's radius */
    turnOver: asked((r, round) => (allCut() ? partView.turnOver(hd.heightField(384), r, round, TOL) : null)),
    /** the piece as this program leaves it, for planning its other side; or as its first side left it (first), when this is the other one */
    piece: asked((first = false) => {
      if (first) return (hd && hd.piece) || null;
      return allCut() ? { ...hd.heightField(1024), bottom: hd.bounds.min[2] } : null;
    }),
    /** the cut block of a program without a part, as a height map of n x n at most, for its small picture (small_paint.js); null: not now. The view itself stays as it is */
    cutField: asked((n) => {
      if (!hd || !hd.key || !src || src.preview || !src.workpiece || stations.length || runningNow(state)) return null;
      drawn = null;
      seated();
      bared(false);
      hd.target(segs().length, 0);
      return { field: hd.heightField(n), bottom: hd.bounds.min[2] };
    }),
    toolOf(ngc) {
      // (the moves are in the order of their lines: a long program is not gone through from the start for each of its tools)
      const set = new Set(ngc), all = segs(), first = ngc.reduce((a, b) => Math.min(a, b), Infinity);
      let lo = 0, hi = all.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (all[mid].line < first) lo = mid + 1; else hi = mid; }
      while (lo < all.length && !set.has(all[lo].line)) lo += 1;
      return (all[lo] || {}).tool ?? null;
    },
    /** boxes: [{lo, hi, tone}] in inches; by: {move(i, [x, y]), done(i)} when they may be moved by hand, else null */
    setClamps(list, by = null) {
      boxes = list;
      hand = by;
      drawBoxes();
    },
    setPath(on) { path = on; options(); viewer.redraw(); },
    /** how hard the cutter works along the program that is shown: {first, till, kind} of loadAlong(), or null; on: its way is drawn in those colours */
    setLoad(found, on) { const was = dyed(); load = found; loadOn = !!on; if (!was && !dyed()) return; viewer.setPaint(dye()); if (!dyed()) viewer.setTime(Infinity); drawn = null; options(); viewer.redraw(); },
    loadAt,
    /** fn({i, t} or null) is told of a press while those colours are shown; true: it was for the way there, and is no press on the part */
    onLoadPick(fn) { loadPick = fn; },
    /** the vise in the picture or not; with no word: it has changed in the shop */
    /** how a part that is cut in one clamping is held when it is in no vise and nobody has put clamps on it, in words; '' */
    get heldSays() { return src && !stations.length && boxes.length && viseOn ? `On a board, held by ${boxes.length} clamp${boxes.length > 1 ? 's' : ''}` : src && !stations.length && viseOn && vise.length ? oneHold(src, shopVise()).says : ''; },
    /** for the setup sheet and Get ready, whether the vise is shown or not: 'in a vise, 0.25 in deep in the jaws, ...' */
    heldLong: (mm) => (src && !stations.length ? heldSaid(src, shopVise(), mm) : ''),
    setVise(on = viseOn) { viseOn = on; halfway = ''; if (!stations.length) vise = oneVise(src, shopVise()); else { vises = visesOf(stations, placesOf, (shopVise() || {}).kind); if (here >= 0 && !pose) vise = vises(here); } drawBoxes(); viewer.redraw(); },
    /** what sits over each tool, and the moves where it hits something: as next_holder.js says; on: is it shown */
    setHolders(of, bad) { holders = { ...holders, of, bad }; toolNo = drawn = null; viewer.redraw(); },
    showHolders(on) { holders.on = on; toolNo = drawn = null; viewer.redraw(); },
    /** what stands there for each holding of the program: [{from, to: its moves, block, boxes}] (holder_check.js). A block that nobody has said is none */
    holds() {
      if (!src || !src.workpiece) return [];
      if (!stations.length) return [{ from: 0, to: segs().length, block: src.workpiece.estimated ? null : { min: src.workpiece.min, max: src.workpiece.max }, boxes: [...(boxes.length ? under() : vise), ...boxes] }];
      return stations.map((s, k) => ({ from: s.from, to: s.to, block: { min: s.box.min, max: s.box.max }, boxes: [...vises(k), ...(s.h.n > 1 ? [] : boxes)] }));
    },
    /** the cut that is marked strong, and all others faint */
    onlyMarked(on) { faint = on; options(); viewer.redraw(); },
    /** marks on the part: [{lines: a cut's G-code lines, holes: one for each hole, or at: [[x, y, z]] in the program of the holding with this number}] */
    setMarks(list) { if (!list.length && !waiting.length) return; waiting = list.map((m) => ({ ...m, lines: new Set(m.lines) })); drawBoxes(); viewer.redraw(); },
    /** fn(line, place) is told the G-code line of the cut that is pressed in the view, 0 when none made it, and where that is: {p, h, bounds, places, seen, raw, x, y}, or null beside all of it */
    onPick(fn) { picked = fn; },
    /** the next click on the part gives the way its surface faces there to done(normal); null: no more. A click beside it does nothing */
    askFace(done) {
      box.classList.toggle('asks', !!done);
      viewer.onRay = done ? (ray) => { const now = partNow(), n = now && facing(now, ray); if (n) done(n); } : (ray) => { if (picked) press(ray); };
    },
    get part() { return placedNow; },
    /** placeFor(holding): the same part as one of the holdings has it, for a program with several */
    setPart: step((part, placeFor = null) => { placedNow = part; places = part ? placeFor : null; placed = new Map(); if (partView) partView.set(partNow()); compareMaps(); viewer.redraw(); }),
    show: step((what) => {
      const was = dyed();
      showing = what;
      if (was !== dyed()) { viewer.setPaint(dye()); if (!dyed()) viewer.setTime(Infinity); }
      if (spot) { spot = null; drawBoxes(); }
      if (hd) viewer.setSolidPainter(what === 'part' ? whole : solid);
      compareMaps();
      options();
      drawn = null;
      viewer.redraw();
    }),
    /** a place in the middle of the view with a red mark on it, and the time line at the move that is there. o: {az, el, half, seg: which move, -1: none} */
    lookAt(p, { seg = -1, ...o }) {
      const r = 0.018 * (o.half || 1), s = segs()[seg];
      spot = { lo: p.map((v) => v - r), hi: p.map((v) => v + r), tone: 'bad', over: true };
      drawBoxes();
      if (s && !runningNow(state)) { const d = s.end.map((v, i) => v - s.start[i]), l = d.reduce((n, v) => n + v * v, 0); scrub = Math.max(0, Math.min(0.99999, show.to(shareAtSeg(line, seg, l ? Math.max(0, Math.min(1, d.reduce((n, v, i) => n + v * (p[i] - s.start[i]), 0) / l)) : 0), true))); }
      viewer.lookAt(p, o);
    },
    view(name) { if (name === 'fit') viewer.fitNext(); else viewer.setView(name); },
  };
}
