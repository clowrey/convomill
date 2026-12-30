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
import { stationsOf, endedIn, showLine, turnPose, isSwap, swapPose, posed, axisOf, at as turned, back, underneath, roomOf, createStuckClock, ease } from '../planner/read-program/whole_view.js';
import { endOf, endAt, roundAt, onWay, together, around, roomFor, waysHome, END_SECONDS, OPEN_SECONDS, NEARER } from '../planner/read-program/ending.js';
import { NONE, apartIn } from '../planner/read-program/holdings.js';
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
/** a program runs, or is simulated. (A move that was typed in, or that measures something, is none: it cuts nothing of what is shown) */
const runningNow = (s) => !!s && (s.sim.active || (!s.sim.on && !s.by_hand && (s.interp !== 'IDLE' || s.paused)));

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

const FADE_MS = 220, STEP_MS = 50, SMALL_MS = 15, STUCK_MS = 400;          // of the curtain. STEP_MS: one picture counts for so much at most, and SMALL_MS once the display could not follow; STUCK_MS: so long one that shows nothing is waited for

/** What the view showed last, laid over it while the next program is made ready behind it: nothing half made is seen, and the new picture comes in softly. Without a page around it (a test) there is none,
 *  and all goes on without it. box: the element the view is in; canvas(): the view's own; redraw(): draws it now, as it was: a canvas can only be read right after that;
 *  behind(): the card is still busy, so the last picture is not seen yet */
export function createCurtain(box, canvas, redraw, page = globalThis.document, behind = () => false) {
  let cover = null, left = 0, was = 0, step = STEP_MS, most = STEP_MS, moved = 0;          // left: how much of it is there, 1 to 0; under 1 it is on its way out
  const away = () => { if (cover) cover.remove(); cover = null; left = 0; };
  return {
    /** it hides the view */
    get on() { return left === 1; },
    /** it is there, or some of it still */
    get any() { return left > 0; },
    /** down: it shows what is in the view just now. false: there is none */
    down() {
      if (left === 1) return true;
      if (!page || !page.createElement || !box.appendChild) return false;
      const from = canvas();
      if (!from || !from.width) return false;
      const next = page.createElement('canvas'), pen = next.getContext && next.getContext('2d');
      if (!pen) return false;
      redraw();
      Object.assign(next, { width: from.width, height: from.height });
      pen.drawImage(from, 0, 0);
      // (it was going up just now: what is left of it is in the picture, too)
      if (cover) { pen.globalAlpha = left; pen.drawImage(cover, 0, 0); }
      away();
      next.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
      next.setAttribute('aria-hidden', 'true');
      box.appendChild(next);
      cover = next;
      left = 1;
      return true;
    },
    /** up, softly; now: when that begins */
    up(now) { if (left === 1) { left = 0.999; was = moved = now; step = most = STEP_MS; } },
    off: away,
    /** each picture */
    tick(now) {
      if (!cover || left === 1) return;
      // (Where the display was stuck, it goes on from there in steps as small as before. What it can't show yet does not count: else a third of the way was made in one picture)
      const ms = Math.max(0, Math.min(STEP_MS, now - was)), last = step;
      was = now;
      step = ms;
      if (behind()) { most = SMALL_MS; if (now - moved < STUCK_MS) return; }
      moved = now;
      left -= Math.min(ms, last, most) / FADE_MS;
      if (left <= 0) away(); else cover.style.opacity = String(left * left * (3 - 2 * left));
    },
  };
}

/** vise(): the shop's, or null: an ordinary one; onLedges(): `ledges`, `unseen` or `colours` is another now; onLife(state, missed): the display took the 3D view away ('away'), gave it back ('here'), or only
 *  lines are drawn ('plain'); missed: something was asked of it meanwhile that it could not say, such as check(). onLine(): the time line is another one.
 *  still(): nothing may move by itself, may(): the page has room for a part that shows itself, calm(): nothing heavy is worked out (page/shows_itself.js) */
export function createStage(box, { onShare = () => {}, onCompare = () => {}, onFinish = () => {}, onLedges = () => {}, onLife = () => {}, onLine = () => {}, vise: shopVise = () => null, early = null, still = () => false, may = () => true, calm = () => true } = {}) {
  let begun = early;          // {viewer, hd, sign, pressed(): somebody waits for a button}: the view with a part in it that was there before this script (page/first_look.js)
  const viewer = begun ? begun.viewer : startView(box);
  let hd = null;
  let partView = null;
  // a program for a whole part (whole_view.js): its holdings, the one that is shown, and where its piece is on the way to the next
  let byHand = false, atMachine = false, resting = false;          // atMachine: somebody is setting up or jogging. Else the tool that hangs over the part at rest says nothing, and is in the way
  let stations = [], ended = null, apart = null, here = -1, vises = null, pose = null, places = null, placed = new Map(), turning = -1, vise = [], marked = null, viseOn = true;          // viseOn: the vise is shown
  let solid = null, whole = null;
  let given = null;         // what the solid view was given to cut
  const FIRST_MS = 600;     // a press that waited for the page is seen before the display is busy with the long shader
  /** (what lies there already, from the first look, is not cut again) */
  const give = (cuts) => { given = cuts; const same = begun && begun.sign && hd === begun.hd && hd.key === cuts.key, held = begun; begun = null; if (!same) hd.set(cuts); else if (hd.same) hd.same(cuts); if (held && hd.go) { const it = hd; setTimeout(() => it.go(), held.pressed && held.pressed() ? FIRST_MS : 0); } };
  let finish = null, wholeMaps = null;
  let judged = null, wholly = false;          // checkAll()'s last answer: {of, by, rows}; COMPARE shows the whole piece
  // clamps: drawn with whatever is shown, and moved by hand
  let clampView = null, boxes = [], hand = null, looked = false, spot = null, waiting = [];          // looked: somebody looks at the clamps just now, see setClamps(); waiting: setMarks()'s
  // the holder over the cutter, while the view is somewhere in the program (not at rest: it would hide the finished cut). of(n): {rows, up} of a tool, or null; bad: the moves where it hits something
  let wholePath = null;          // the ways of the cutter in the other holdings, over the finished part (whole_path.js)
  let holder = null, holders = { of: () => null, bad: new Set(), on: true };
  // (that script comes with the first program that has several holdings: the first picture does not wait for it. lost: it could not be had, and only the first holding's ways are there)
  let createWays = null, waysComing = null, waysLost = false;
  /** (what is marked is marked in them, too, also when the display took the view away meanwhile) */
  const newWays = () => { const w = createWays(viewer); w.mark(marked); return w; };
  const bringWays = () => (waysComing ||= import('./whole_path.js').then((m) => { createWays = m.createWholePath; if (!hd || wholePath) return; wholePath = newWays(); options(); }, (e) => { waysLost = true; console.warn('the tool path of the other holdings:', e); }));
  // ---------------------------------------------------------------- all that draws, made at the start, and made anew when the display gives the view back
  /** The part is in the air, and what draws all of its sides is built anew, as after the display took the view away: its first holding alone would be the plain block, seen from below. Nothing is drawn of it until then */
  const inAirUnmade = () => lifted && !!pose && !!hd && hd.others === 'coming', NOWHERE = { all: [], lit: true };
  function makePainters() {
    try { hd = begun && begun.hd ? begun.hd : startMetal(viewer); if (hd) partView = createPartView(viewer.gl); } catch (e) { console.warn('solid view off:', e); }
    solid = hd && posed(hd, () => (inAirUnmade() ? NOWHERE : pose || (free() ? lying : null)));
    whole = partView && posed(partView, () => pose);
    if (hd) { viewer.setSolidPainter(solid); hd.setActive(true); }
    finish = createFinish(hd, { viewer, given: () => (hd && hd.key ? given : null), seen: () => showing === 'stock' && !pose && !(free() && lying), told: onFinish });
    wholeMaps = hd && createWholeMaps(viewer.gl);
    wholePath = hd && createWays ? newWays() : null;
    try { clampView = createClampView(viewer.gl); } catch (e) { console.warn('clamps are not drawn:', e); }
    try { holder = createHolderView(viewer.gl); } catch (e) { console.warn('holders are not drawn:', e); }
  }
  let marksOn = false, missed = false;          // Surface finish was ticked; see onLife
  /** nothing is drawn, asked or read back while the view is away: this stage is then as on a display that draws no solid parts, and goes on */
  function dropPainters() {
    marksOn = marksOn || finish.on;
    for (const p of [hd]) if (p && p.destroy) p.destroy();
    second = begun = null;
    if (wholePath) wholePath.drop();
    wholePath = null;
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
      if (partView) partView.set(owed ? null : partNow());
      feed();
      if (showing === 'part') viewer.setSolidPainter(whole);
      if (marksOn) finish.set(true);
      marksOn = false;
    }
    drawBoxes();
    compareMaps();
    options();
    // (cut as far as it was, before anything is drawn)
    if (src) step(placed1)(frameAt1);
  }
  viewer.onLife = (is) => {
    curtain.off();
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
  dragBoxes(box, { ray: (x, y) => viewer.rayAt(x, y), boxes: () => (clampsOff() ? [] : boxes), may: () => !!hand && !!clampView && !runningNow(state), move: (i, at) => hand.move(i, at), done: (i) => hand.done(i) });

  /** the clamps, and a place somebody asked to see */
  /** what is under a block that clamps hold: a board, that may be cut into */
  const under = () => (src && src.workpiece && !src.workpiece.estimated && !src.before ? [boardUnder(src.workpiece)] : []);
  /** nothing holds the finished part of one holding, or it is just coming out of what did; clamps that somebody looks at hold it all the same */
  const unheld = () => (quiet || lifted) && !(looked && boxes.length);
  /** nothing holds the finished part, no clamps either: they come back with the first cut that is looked at, or with their lines on the card. (And of a program that nobody knows the holdings of yet none are shown) */
  const clampsOff = () => !!owed || freed >= 1 || free() || (quiet && !looked) || (stations.length > 0 && !!stations[here] && stations[here].h.n > 1);
  /** ... or are taken off, up and away, as the jaws of a vise open */
  const comeOff = (list, v) => (v ? list.map((b) => ({ ...b, gone: v, lo: b.lo.map((q, a) => q + (a === 2 ? 0.4 * v * (b.hi[2] - b.lo[2]) : 0)), hi: b.hi.map((q, a) => q + (a === 2 ? 0.4 * v * (b.hi[2] - b.lo[2]) : 0)) })) : list);
  function drawBoxes() { if (!clampView) return; const all = [...(leaving || (!viseOn || free() || unheld() ? [] : stations.length || !boxes.length ? vise : under())), ...(clampsOff() ? [] : comeOff(boxes, freed)), ...marks(), ...(spot ? [spot] : [])]; clampView.set(all); viewer.setAlso(all.length || holder ? (f) => { clampView.draw(f); if (holder) holder.draw(f); } : null); }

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
  let lying = null;         // several parts that are single pieces in the end (apartIn()): where they lie, for posed()
  // how it ends, and how a part that was opened shows itself (planner/read-program/ending.js)
  let fate = null;          // endOf() of what is shown
  let act = null;           // {t, secs, at(t): where it is then}, settles: it is on its way back to rest: what it does by itself, at home
  let lifted = false;       // lay() has it somewhere else than where it was cut
  let leaving = null;       // the vise it comes out of, or the board
  let freed = 0;            // how much of the clamps is gone, 0 to 1: at a turn, and at the end
  let ran = false;          // a run was the last that was in the view: the part stays in its vise, as it does on the machine, until somebody asks for another place
  let halt = null;          // that run was given up in the middle: {u: so far it came (as in drawAt()), k: in this holding}
  let going = null;         // the run that is in the view: {sim, air: nothing is cut in it, and where it was last: as cut_to}
  let toldEnd = '', passed = '';          // what the service said last of how far a run came (cut_to), and of which of these somebody has gone on to another place
  let greets = 0;           // it was just opened: since then, ms
  let near = 0;             // how much nearer the finished part of one holding is by now, or the view to several parts without their plate, 0 to 1
  let quiet = false;        // the finished part of one holding, at rest: no vise is round it, as round one of several holdings
  let toldLines = '';       // how much of the ways of the cutter the view was told to draw, see linesCome()
  const linesNow = () => `${linesGone} ${through()}`;
  function options() {
    // (as long as no program was given, what is in the view is the first look's part: clean, page/first_look.js)
    const p = !!src && showing !== 'part' && !pose && (path || dyed()) && (!lifted || oneOnly());
    toldLines = linesNow();
    if (wholePath) wholePath.show(free() && !pose && !lifted && (p || hover));
    // (with one holding nothing turns over at the end: only its cutter goes)
    viewer.setSolidOptions({ showPath: p, showHighlight: p || hover, faint, showTool: !pose && !resting && !owed, pathFade: linesGone, through: through(), rapids: RAPIDS_AT_REST + (1 - RAPIDS_AT_REST) * through(), linesStay: oneOnly() });
  }
  // ---------------------------------------------------------------- the ways of the cutter over the finished part
  // With the tool path on they are there at rest, too: those of all holdings, each where it ran. They come in softly once the part lies there and has come in itself, for they are away while it turns, and what the metal hides of them is
  // not drawn: seen through it from all sides at once they were a tangle
  const LINES_MS = 300, LINES_WAIT_MS = 3500, LINES_AT_ONCE_MS = 4, RAPIDS_AT_REST = 0.3;          // (the rapid moves of all holdings lie round it on every side, and would hide it more than they tell)
  let linesGone = 1, linesGoing = false, rested = false;          // rested: it did at the last picture. linesGone: how much of them is not there yet, at home; linesGoing: the part is about to turn round
  const through = () => (oneOnly() ? 1 - ease(near) : free() ? 0 : 1);
  const restsNow = () => toHome() && showing === 'stock' && (quiet || (!!ended && !!hd && !waysLost));
  /** they are written for the graphics card a little at each picture: at rest, and before that as soon as nothing happens */
  function writesLines() {
    if (!wholePath || stations.length < 2 || !ended || !hd.key || !(path || dyed() || marked) || runningNow(state) || since !== null || curtain.any) return;
    if (!isHome() && !(viewer.calmFor >= CALM_MS)) return;
    wholePath.set(stations, () => waysHome(stations, ended, apart), segs(), dyed() ? { first: load.first, till: load.till, kind: load.kind, colours: LOAD_RGB, strong: TOO_MUCH } : null, dyed() ? load : null);
    wholePath.more(LINES_AT_ONCE_MS);
  }
  const linesClock = createStuckClock(() => viewer.painted, STEP_MS);          // (by the pictures that are drawn: while the display is busy they would come all at once)
  function linesCome(time, now) {
    writesLines();
    const ms = linesClock.take(time);
    // (it is on its way over: they are away, see options(), and not there for one picture either when it lies down)
    if (act) { rested = false; linesGone = 1; return; }
    // (anywhere else they are there as ever, and with one holding they stay on the way)
    const rest = restsNow();
    if (!rest) linesGone = 0; else if (!rested && !oneOnly()) linesGone = 1;
    rested = rest;
    if (rest) {
      const all = oneOnly() || (!!wholePath && wholePath.ready), there = since === null && !curtain.any && !(greets && (greets === true || now - greets < LINES_WAIT_MS));
      linesGone = !all ? 1 : linesGoing ? Math.min(1, linesGone + ms / LINES_MS) : there ? Math.max(0, still() ? 0 : linesGone - ms / LINES_MS) : linesGone;
      if (all && !ms && (linesGoing || (there && linesGone))) viewer.requestRedraw();
    }
    if (linesNow() !== toldLines) options();
  }
  // ---------------------------------------------------------------- the colours of the cutter's load
  const dyed = () => loadOn && !!load && !!src && !src.preview && showing === 'stock' && load.first.length === segs().length + 1;
  const dye = (from = stations[here] ? stations[here].from : 0) => (dyed() ? { first: load.first, till: load.till, kind: load.kind, colours: LOAD_RGB, strong: TOO_MUCH, from } : null);
  /** the view is somewhere in the program, with some of it not cut yet */
  const within = () => (scrub === null ? !!halt : scrub !== restAt()) || runningNow(state);
  /** the way as far as it is cut by now, all of it at rest */
  const wayTo = (at) => { if (dyed()) viewer.setTime(within() ? at - (stations[here] ? stations[here].from : 0) : Infinity); };
  const about = (list) => [{ min: src.workpiece.min, max: src.workpiece.max }, ...list.map((b) => ({ min: b.lo, max: b.hi }))];
  // ---------------------------------------------------------------- a program is opened
  // Until the new one can be shown as it is, the picture of the one before stays, on a curtain (createCurtain()): it is not known at once which holdings a program has, the kind of the ray tracer that draws all sides
  // may still be built, and the first picture of a long program takes the card a moment. Nobody waits long for that: then it is shown as far as it goes, and says so
  const KNOWN_MS = 2500, EXACT_MS = 2500, PICTURE_MS = 1000, SHARP_MS = 700;
  const curtain = createCurtain(box, () => box.querySelector('canvas'), () => viewer.redraw(), undefined, () => viewer.behind && viewer.behind());
  let since = null;          // when it was opened, ms; true: just now; null: it is there
  let owed = null;           // {next, o}: what setSource() was given, as long as its holdings are not known: until then nothing of it is shown
  let hurried = false;       // somebody acts on the new program already: the picture of the one before is in the way
  let coming = null;         // another program is asked for, since then, ms; true: just now. The one on its way is not brought in any more
  let pictures = -1;         // how many pictures there were when all was there for the first one of it
  let asks = [], gone = 0;    // there()'s, and since when it is all in the view, ms
  function answer(now) {
    if (since !== null || curtain.any) { gone = 0; return; }
    gone ||= now || 1;
    // (as sharp as it gets, unless that takes long. And not in the middle of this picture: it is seen first)
    if (asks.length && (viewer.sharp !== false || now - gone > SHARP_MS)) for (const done of asks.splice(0)) setTimeout(done, 0);
  }
  let roughly = '';          // the program that is drawn without the ray tracer that it needs, by its key
  const filmed = () => { const f = globalThis.window && window.convomillFilm; return !!f && !f.free; };
  function opens(now) {
    if (since === true) since = now || 1;
    if (coming === true) coming = now || 1;
    const waited = now - since, run = runningNow(state), all = viewer.away || run || hurried || atMachine;
    // (a run is seen at once, whatever is known of it. Else the moves of all sides, cut into one block from above, are no picture of it: the view is empty, and the page says what it waits for)
    if (owed && run) { const { next, o } = owed, at = scrub, whole1 = at === restAt(0); setSource(next, { ...o, waits: false }); if (!whole1) scrub = at; pictures = -1; return; }
    if (since === null || (!all && coming !== null && now - coming < KNOWN_MS)) return;
    if (owed && !all && waited < KNOWN_MS) return;
    if (owed) { since = null; curtain.up(now); return; }
    if (!all && hd && hd.key && hd.coming && waited < EXACT_MS) { pictures = -1; return; }
    if (!all && pictures < 0) { pictures = viewer.painted || 0; viewer.requestRedraw(); return; }
    if (!all && viewer.finished <= pictures && waited < EXACT_MS + PICTURE_MS) return;
    since = null;
    curtain.up(now);
  }
  /** what is under the metal, or what the other sides cut, can be drawn from now on: that comes in softly, too */
  function sharpens(now) {
    const rough = hd && hd.key && hd.coming ? hd.key : '', was = roughly;
    roughly = rough;
    if (!was || rough || since !== null || curtain.any || !hd || hd.key !== was || !isHome() || pose || filmed()) return;
    hd.asBefore(() => { if (curtain.down()) { since = now || 1; pictures = -1; } });
  }
  /** home: it is shown finished, as goHome() has it, from the first picture on: then its holdings are not drawn one after the other before.
   *  softly: what is in the view stays there until this can be shown; waits: its holdings (whole) are not known yet, and it is given once more in a moment */
  function setSource(next, { fit = true, home = false, softly = false, waits: later = false } = {}) {
    const same = !!owed && !!next && owed.next.title === next.title && owed.next.version === next.version;
    if (!softly || !next || !next.result || runningNow(state) || viewer.away || filmed() || (begun && begun.sign && begun.sign === signOf(next, next.whole))) { curtain.off(); since = null; } else {
      if (!same || since === null) since = true;
      curtain.down();
    }
    pictures = -1;
    hurried = false;
    owed = later && (since !== null || viewer.away) ? { next, o: { fit, home, softly } } : null;
    if (owed && partView) partView.set(null);
    src = next && next.result ? { ...next, key: begun && begun.sign && begun.sign === signOf(next, next.whole) ? 'first' : `next:${gen += 1}` } : null;
    useTools(toolsOf(segs()));
    line = timeline(segs(), machine);
    scrub = null;
    drawn = null;
    toolNo = null;
    fate = act = leaving = null;
    lifted = ran = linesGoing = false;
    halt = null;
    freed = 0;
    linesGone = 1;
    rested = true;
    if (wholePath) wholePath.drop();
    fadeTo(0);
    if (hd && hd.setTone) hd.setTone(null);
    greets = near = 0;
    if (viewer.ease) viewer.ease(null);
    load = null;
    marked = pose = null;
    here = turning = -1;
    stations = src ? stationsOf(src, src.whole) : [];
    moves = { of: null, by: [] };
    vises = stations.length ? visesOf(stations, placesOf, (shopVise() || {}).kind) : null;
    vise = stations.length || owed ? [] : oneVise(src, shopVise());
    if (spot || clampView) { spot = null; drawBoxes(); }
    bare = '';               // (what was left off the one before is no matter of this one)
    ended = endedIn(stations);
    apart = ended && apartIn(stations);
    if (ended && hd) bringWays();
    lying = apart && { ...NONE, all: together(apart.at, NONE) };
    show = showLine(line, stations, lastSeconds());
    // (one that is only looked at rests as one that was opened does: the finished part, and not its last holding, bottom up in the vise)
    if (stations.length && src.preview) scrub = restAt(0);
    if (stations.length && home && !src.preview && ended && !runningNow(state)) { scrub = restAt(0); enter(0, fit, showing === 'stock'); return; }
    if (stations.length) { enter(src.preview ? 0 : stations.length - 1, fit); return; }
    if (owed) {
      viewer.setResult(null);
      viewer.setWorkpiece(null);
      viewer.highlightSegments([]);
      feed();
      if (hd && hd.expects && src.turns) hd.expects();
      compareMaps();
      options();
      return;
    }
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
    const cuts = owed ? null : stations.length ? s && cutsIn(here) : src && src.workpiece && segs().length ? { ...cutsOf(src), turns: !!src.turns, before: src.before ? { ...cutsOf(src.before), rows: src.before.rows, shift: src.before.shift } : null } : null;
    if (cuts) give(cuts); else { given = null; hd.clear(); }
  }
  // What the metal is given for each place of the time line is written once, and it is the same object each time: by that, and by `of`, the metal knows what it has made already (stock_hd.js)
  let given1 = { of: null };
  const once = (name, make) => { if (given1.of !== stations) given1 = { of: stations }; return name in given1 ? given1[name] : (given1[name] = make()); };
  /** the cuts of the k-th holding, and those before it; null: it has none */
  const cutsIn = (k) => once(k, () => cutsNow(k)), cutsWhole = () => once('whole', () => ({ ...wholeCuts({ key: src.key, program: src, first: stations[0], mine: movesIn(0), ended, ...(apart ? { box: apart.box } : {}) }), of: src }));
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
  const toHome = () => !!src && !runningNow(state) && !(ran && scrub === null) && scrub === restAt(0);          // the time line is there. (On its way over it may still be drawn, until the next picture)
  const isHome = () => (!pose || !!act) && toHome();
  // there it is drawn as the whole program leaves it, by itself: what the later holdings cut is off, too, and no vise is round it, for it lies in none any more. Where they can't
  // all be drawn at once (there are too many), only the metal underneath is left out that one of them takes away
  const free = () => bare === 'whole';
  function bared(on, anew = false) {
    const want = on && ended ? 'whole' : on ? 'under' : '';
    if (bare === want || !hd || (!hd.key && !anew) || here !== 0 || stations.length < 2) return;
    const { box: b, h } = stations[0], q = want === 'under' && places ? partOf(h) : null, low = q && q.bounds ? q.bounds.min[2] : -Infinity;
    if (want === 'under' && !(low > b.min[2] + 1e-3 && low < b.max[2] && underneath(stations, 0))) return;
    const had = bare;
    bare = want;
    if (apart && (want === 'whole' || had === 'whole')) viewer.setWorkpiece(blockHere());
    if (want === 'whole') give(cutsWhole());
    else if (want) give(once(`under ${low}`, () => ({ ...cutsIn(0), key: `${src.key}:0:under`, bounds: { min: [b.min[0], b.min[1], low], max: b.max }, before: [] })));
    else give(cutsIn(0));
    drawn = null;
    drawBoxes();
    options();
  }
  /** the lines of the block of the holding that is shown. (Not round parts that were taken out of it) */
  const blockHere = () => { const { box: b } = stations[here]; return apart && free() ? null : { min: b.min, max: b.max, edges: here ? [] : (src.workpiece || {}).edges || [] }; };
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
    freed = 0;
    drawn = null;
    bare = '';
    const mine = movesIn(k), room = 0.3 * Math.hypot(...s.box.max.map((v, a) => v - s.box.min[a]));
    viewer.setResult({ ...src.result, segments: mine, bounds: { min: s.box.min.map((v) => v - room), max: s.box.max.map((v) => v + room) }, fit: roomOf(stations, vises, k), ...(viseOn ? { all: roomOf(stations, vises, k, true) } : {}) }, { fit, ...(dyed() ? { paint: dye(s.from) } : {}) });
    if (!fit && was >= 0) { const [a, b] = was < k ? [was, k] : [k, was], off = [0, 1, 2].map((i) => stations.slice(a + 1, b + 1).reduce((n, q) => n + q.off[i], 0) * (was < k ? -1 : 1)); viewer.carry(off); }
    viewer.setWorkpiece(blockHere());
    lit();
    feed(done);
    if (partView && places) partView.set(partOf(s.h));
    vise = vises(k);
    drawBoxes();
    compareMaps();
    options();
  }
  /** the piece on its way to holding k: s, 0 to 1. (Somebody who stops there looks at one picture, and that gets sharp as any other at rest) */
  let halfway = '';
  function turn(k, s) {
    putDown();
    const there = `${k} ${s}`;
    if (pose && there === halfway) return;
    halfway = there;
    const swap = isSwap(stations[k - 1], stations[k]) ? swapPose(stations[k - 1], stations[k], s) : null, on = swap ? k - 1 + swap.k : k - 1;
    if (here !== on) enter(on);
    if (hd && hd.key) hd.target(on === k ? 0 : stations[k - 1].to - stations[k - 1].from, 0);
    const first = !pose || !!bare, now = swap || turnPose(stations[k - 1], stations[k], s);
    if (bare) bared(false);          // (from the finished part straight into a turn: the piece as its first holding leaves it, in its vise)
    pose = { ...(swap ? swap.pose : now), lit: true };
    turning = k;
    drawn = null;
    freed = s >= 0.5 ? 1 : now.open;
    vise = swap ? vises(on, now.open) : now.half ? vises(k, now.open).map((b) => ({ ...b, lo: b.lo.map((v, a) => v + stations[k].off[a]), hi: b.hi.map((v, a) => v + stations[k].off[a]) })) : vises(k - 1, now.open);
    // (what holds it next is another thing, as a plate after a vise: the one goes softly, and then the other comes)
    const [a1, b1] = [k - 1, k].map((j) => { const { kind } = stations[j].h.how || {}; return kind === 'soft' ? 'vise' : kind; }), away = swap || a1 === b1 ? 0 : s < 0.5 ? ease((s - 0.3) / 0.2) : 1 - ease((s - 0.5) / 0.2);
    if (away) vise = vise.map((b) => ({ ...b, gone: away }));
    drawBoxes();
    if (holder) holder.at(null);
    makesRoom(k, on, s);
    if (first) { viewer.setTool(null); toolNo = null; viewer.setToolPosition(null); viewer.setWorkpiece(null); options(); }
    viewer.requestRedraw();
  }
  /** it lies in the vise again */
  function seated() {
    if (!pose) return;
    pose = null;
    turning = -1;
    freed = 0;
    vise = vises(here);
    viewer.setWorkpiece(blockHere());
    drawBoxes();
    options();
  }
  // ---------------------------------------------------------------- how it ends
  let turnRoom = { key: '', list: [] };
  /** on its way over the piece is higher than anything the view was fitted to: the view goes back softly for a turn, and comes nearer again before the piece lies there. on: the holding that is drawn. Where one thing
   *  goes out and another comes in, there is room for both all the while: the view would jump when they change places */
  function makesRoom(k, on, s) {
    const key = `${k} ${on}`, [was, now] = [stations[k - 1], stations[k]];
    if (turnRoom.key !== key || turnRoom.of !== stations) {
      const by = (j) => (j === on ? [0, 0, 0] : now.off.map((v) => (j === k ? v : -v))), seen = (j, v) => { const { shift, rows } = swapPose(was, now, v).pose, d = by(j); return roomFor(stations[j].box, [{ rows, shift: shift.map((q, a) => q + d[a]) }]); };
      turnRoom = { key, of: stations, list: isSwap(was, now) ? [...seen(k - 1, 0.4), ...seen(k, 0.55)] : roomFor(was.box, [0.3, 0.5, 0.7].map((v) => turnPose(was, now, v))) };
    }
    if (viewer.ease) viewer.ease({ boxes: turnRoom.list, out: ease(s / 0.3) - ease((s - 0.7) / 0.3), near: 0, nearer: 1 });
  }
  const oneOnly = () => stations.length < 2;
  /** it has a finished part, whether that is here already or still made (made: the page knows that there is one) */
  const hasPart = () => !!placedNow || !!(src && src.made);
  /** what the finished part does behind the last cut, in seconds on the time line. (A program of one holding that nobody knows the part of keeps its ways of the cutter, and its vise) */
  const lastSeconds = () => (still() || !hd || !src || src.preview || !segs().length || (oneOnly() ? !hasPart() : !fateNow()) ? 0 : END_SECONDS[oneOnly() ? 'one' : 'over']);
  /** the finished part, as the metal has it: a plate that stays one piece is seen with all of its parts, and of parts that lie by themselves it is the first one */
  const bodyBox = () => { const q = apart ? { bounds: apart.box } : oneOnly() ? placedNow : places && !stations[0].h.copies ? partOf(stations[0].h) : null; return (q && q.bounds) || (stations[0] || {}).box || src.workpiece; };
  /** null: home is not the finished part, there are too many holdings for one picture: nothing moves then */
  const fateNow = () => (fate ||= endOf(stations, ended, bodyBox(), apart));
  let fade = 0;             // how much of the lines and the cutter is gone, where they go softly
  function fadeTo(v) { if (v === fade) return; fade = v; viewer.setSolidOptions({ fade: v }); if (holder && holder.fade) holder.fade(v); }
  /** the finished part lies somewhere else than at home: q: endAt() and the like; room: what the view makes room for meanwhile */
  function lay(q, room) {
    if (q.lines !== undefined) { cutterGoes(q.lines); return; }
    const e = fateNow(), first = !lifted, on = oneOnly() ? -1 : 0;
    // (its rim goes softly, and so do the others come that were not in the view)
    const many = (q.all || []).length;
    if (apart && (first ? here !== on : many !== seenParts) && curtain.down()) curtain.up(frameAt1);
    seenParts = many;
    if (on >= 0 && here !== on) enter(on, false, true);
    if (on >= 0) bared(true);
    if (hd && hd.key) hd.target(on >= 0 ? stations[on].to - stations[on].from : segs().length, 0);
    lifted = true;
    pose = e.one ? null : { ...q.pose, all: q.all, lit: true };
    turning = -1;
    // (clamps go as a vise does, and their board. Those that somebody looks at stay, as they do at rest)
    const clamped = e.one && boxes.length > 0, stays = clamped && looked;
    freed = clamped && !stays ? q.gone : 0;
    leaving = stays ? null : q.gone === undefined || !viseOn || q.gone >= 1 ? [] : clamped && !stations.length ? under().map((b) => ({ ...b, gone: q.gone })) : viseGoes(e, q);
    near = e.one || apart ? q.near ?? near : 0;
    drawBoxes();
    if (holder) holder.at(null);
    if (first) { viewer.setTool(null); toolNo = null; viewer.setToolPosition(null); }
    // (the lines of its block are there again when it is)
    const block = q.block || 0;
    if (first || !!block !== blockOn) { blockOn = !!block; viewer.setWorkpiece(!block ? null : stations[here] ? blockHere() : src.workpiece); }
    fadeTo(1 - block);
    if (hd && hd.setTone) hd.setTone(q.tone ? { ...q.tone, k: q.tone.k > 0 ? ended.findIndex((s) => s.h === stations[q.tone.k].h) : -1 } : null);
    options();
    if (viewer.ease) viewer.ease(q.out > 0 || near ? { boxes: room, out: q.out || 0, ...nearest(near) } : null);
    drawn = null;
    viewer.requestRedraw();
  }
  let seenParts = 0;
  const nearest = (v) => ({ near: v, nearer: NEARER, ...(apart ? { close: around(apart) } : {}) });
  let blockOn = false;
  /** all is cut: the cutter goes up out of the picture and its lines fade, before anything else moves */
  function cutterGoes(v) {
    const n = segs().length, seg = segs()[n - 1], own = scrub !== restAt(0) || oneOnly();
    const z = v * v * 1.5 * Math.max(1, Math.hypot(...bodyBox().max.map((q, a) => q - bodyBox().min[a])) / 4), p = own && seg ? pointOn(seg, 1) : null;
    if (stations.length && here !== stations.length - 1) enter(stations.length - 1);
    drawAt(n, null);
    if (p) { rests(false); setTool(seg.tool); viewer.setToolPosition([p[0], p[1], p[2] + z]); if (holder) holder.at([p[0], p[1], p[2] + z]); }
    fadeTo(v);
    viewer.requestRedraw();
  }
  let opened = null;          // the vise of one holding, with its jaws open: {of, list}
  function viseGoes(e, { open, gone }) {
    const k = stations.length - 1, off = e.off;
    if (!e.one) return vises(k, open).map((b) => ({ ...b, gone: 1 - (1 - gone) * (1 - (b.gone || 0)), lo: b.lo.map((v, a) => v + off[a]), hi: b.hi.map((v, a) => v + off[a]), ...(b.mesh ? { by: (b.by || [0, 0, 0]).map((v, a) => v + off[a]) } : {}) }));
    if (!opened || opened.of !== vise) opened = { of: vise, list: stations.length ? vise : oneVise(src, shopVise(), undefined, 1) };
    const to = opened.list;
    return vise.map((b, i) => { const c = to.length === vise.length && !b.mesh ? to[i] : b; return { ...b, gone, lo: b.lo.map((v, a) => v + (c.lo[a] - v) * open), hi: b.hi.map((v, a) => v + (c.hi[a] - v) * open) }; });
  }
  /** what the view makes room for while at(s) goes from s = 0 to 1 */
  const roomOn = (at) => roomFor(bodyBox(), [0.1, 0.3, 0.5, 0.7, 0.9].map(at).flatMap((q) => q.all || (q.pose ? [q.pose] : [])));
  /** it lies where it was cut, or at home, again */
  function putDown() {
    if (!lifted) return;
    lifted = false;
    leaving = null;
    freed = 0;
    if (hd && hd.setTone) hd.setTone(null);
    if (oneOnly() && !blockOn) viewer.setWorkpiece(stations[here] ? blockHere() : src ? src.workpiece : null);
    if (stations.length && stations[here]) seated();
    pose = null;
    drawn = null;
    drawBoxes();
    options();
  }
  let stretchRoom = { of: null, list: [] };
  /** behind the last cut, s of the way: 0 to 1 */
  function leaves(s) {
    // (somebody who stops there looks at one picture, as in turn())
    const there = `end ${s}`;
    if (there === halfway && drawn !== null && stretchRoom.of === fate) return;
    const e = fateNow();
    if (stretchRoom.of !== e) stretchRoom = { of: e, list: roomOn((t) => endAt(e, t)) };
    lay(endAt(e, s), stretchRoom.list);
    halfway = there;
    if (lifted) drawn = stations.length ? stations[0].to : segs().length;
  }
  /** the finished part is in the view, at home, and nothing else is */
  const inView = () => !!hd && !!hd.key && !viewer.away && !!src && !src.preview && showing === 'stock' && !atMachine && isHome();
  /** from wherever it is to rest, quickly and the shortest way */
  function settle(now = false) {
    greets = 0;
    linesGoing = false;
    if (!act || (act.settles && !now)) return;
    if (now || !pose || still()) { act = null; putDown(); viewer.requestRedraw(); return; }
    const from = { rows: pose.rows, shift: pose.shift }, e = fateNow(), secs = 0.22 + 0.3 * axisOf(from.rows).angle / Math.PI, { out, tone, room } = act;
    act = { t: 0, room, secs, settles: true, at(t) {
      const s = Math.min(1, t / secs), q = s * (2 - s), left = 1 - q, to = s >= 1 ? NONE : onWay(from, NONE, e.whole.mid, q);
      return { pose: to, all: together(e.parts, to), out: out * left, block: Math.max(0, 1 - 5 * left), tone: { ...tone, own: tone.own * left, was: tone.was * left, rest: tone.rest * left } };
    } };
  }
  function performs(now) {
    const ms = act.now === undefined ? 0 : (act.clock ||= createStuckClock(() => viewer.painted)).take(now - act.now);
    act.now = now;
    act.t = Math.min(act.secs, act.t + ms / 1000);
    // (where it can't be drawn in time, it is not done. What was slow before it began is no part of that: the display may have had a new program to read)
    const late = viewer.late || 0;
    act.late = Math.min(late, act.late ?? late);
    if (late - act.late > 5 && !act.settles) { settle(true); return; }
    const q = act.at(act.t);
    Object.assign(act, { out: q.out, tone: q.tone });
    lay(q, act.room);
    drawn = stations[0].to;
    if (act.t >= act.secs) { act = null; putDown(); }
    onShare(1, line, 1);
  }
  /** a part that was just opened shows itself, once its picture is whole. (One that is cut from one side has nothing to show underneath) */
  function greeting(now) {
    if (greets === true) greets = now || 1;
    const waited = now - greets, there1 = inView() && may() && !act;
    linesGoing = false;
    if (waited > 9000 || still() || (there1 && (oneOnly() || !fateNow()))) { greets = 0; return; }
    if (!there1 || since !== null || curtain.any || waited < 350 || unseen() || hd.traced === false || (waited < 2500 && !calm())) return;
    // (the ways of the cutter are over it already: they go first)
    linesGoing = rested && (path || dyed()) && linesGone < 1;
    if (linesGoing) return;
    greets = 0;
    const e = fateNow();
    act = { t: 0, room: roomOn((s) => roundAt(e, s)), secs: OPEN_SECONDS, at: (t) => roundAt(e, t / OPEN_SECONDS) };
    drawn = null;
    viewer.requestRedraw();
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
    if (wholePath) wholePath.mark(marked);
  }
  function setTool(n) {
    if (n === toolNo) return;
    toolNo = n;
    const d = Number(((src && src.tool_table) || {})[n]) || 0;
    const q = holder && holders.on && d > 0 ? holders.of(n) : null;
    if (holder) holder.set(q && q.rows, q ? q.up : 0);
    viewer.setTool(d > 0 ? { ...(((src.tool_profiles) || {})[String(n)] || {}), diameter: d, length: q ? q.up : Math.max(0.75, d * 3), flutes: 0 } : null);
  }
  // cut up to move u (its whole part: moves done, the rest: how far along the next one). at the end of holding k and not turned over yet, when that is said
  function drawAt(u, pos, k1 = -1) {
    putDown();
    halfway = '';
    const n = segs().length;
    const at = Math.max(0, Math.min(n, u));
    const i = Math.floor(at);
    if (stations.length) { let k = k1; if (k < 0) for (k = stations.length - 1; k && stations[k].from > i;) k -= 1; if (k !== here) enter(k); seated(); bared(showing === 'stock' && isHome()); }
    if (pos) viewer.setToolPosition(pos);
    if (holder) { holder.at(pos && within() ? pos : null); holder.bad(holders.bad.has(Math.min(i, n - 1))); }
    if (drawn !== null && Math.abs(drawn - at) < 1e-6) return;
    drawn = at;
    if (hd && hd.key) hd.target(stations.length ? i - stations[here].from : i, at - i);
    wayTo(at);
    viewer.requestRedraw();
    { const share = shareAtSeg(line, i, at - i); onShare(scrub ?? show.to(share, !(k1 >= 0 && k1 < stations.length - 1 && at >= stations[k1].to)), line, share); }
    if (showing === 'compare') { if (finished() !== wholly) compareMaps(); compareSoon(); }
  }
  /** Where a run was given up: in this move, so far along it. turn: it waited for this holding, so the piece was not turned over yet. The end of a holding's last move is still that holding */
  function reached({ idx, t, turn = null }) {
    let k = stations.length - 1;
    while (k > 0 && stations[k].from > idx) k -= 1;
    return stations[turn - 1] && turn ? { u: stations[turn].from, k: turn - 1 } : { u: Math.max(0, Math.min(segs().length, idx + t)), k };
  }
  /** somebody asks for another place than the one where it was given up */
  const goesOn = () => { if (halt) passed = toldEnd; halt = null; };
  const cutTo = (s) => { const c = s.cut_to; return c && src && !src.preview && c.version === src.version ? reached(c) : null; };
  /** No program runs. Of one that ran till now all is cut, or only as much as was: the service knows that of the machine, also when this page did not see it; a simulation was where it was last.
   *  What nobody knows is not shown as cut */
  function runEnds(s) {
    const was = going, key = JSON.stringify(s.cut_to || null);
    if (!was && (key === toldEnd || (!s.cut_to && s.run_over === false))) return;
    toldEnd = key;
    going = null;
    if (scrub !== null || !ran) return;          // (somebody looks at another place)
    if (was && was.air) { scrub = restAt(0); ran = false; } else halt = was && was.sim ? (s.sim.done ? null : reached(was)) : cutTo(s) || (was && s.run_over === false ? reached(was) : null);
    drawn = null;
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
    if (inAirUnmade()) return 'coming';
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
  let frameAt1 = 0;
  /** the finished part of one holding is a little nearer, softly, once nothing holds it any more; so are several parts, once their plate is gone */
  function nearer(now) {
    const ms = Math.max(0, Math.min(100, now - frameAt1)), to = quiet || (apart && free()) ? 1 : 0;
    frameAt1 = now;
    if (!lifted && !pose && viewer.ease) {
      near = still() ? to : near + Math.max(-ms / 350, Math.min(ms / 350, to - near));
      viewer.ease(near ? { out: 0, ...nearest(ease(near)) } : null);
    }
    // (after that: with one holding, how much of them is seen through the metal goes by how near it is)
    linesCome(ms, now);
  }
  function picture1(now) {
    if (act && !inView()) { act = null; putDown(); } else if (act && !may()) settle();
    if (fade && !act && !(scrub !== null && show.end && scrub >= show.end.at)) fadeTo(0);
    if (greets) greeting(now); else linesGoing = false;
    const alone = oneOnly() && !owed && hasPart() && !!src && !src.preview && !atMachine && isHome();
    if (alone !== quiet) { quiet = alone; drawn = null; options(); drawBoxes(); viewer.requestRedraw(); }
    nearer(now);
    placed1(now);
    finish.tick(now);
    beforehand();
    if (since !== null || (owed && runningNow(state))) opens(now); else if (hd) sharpens(now);
    curtain.tick(now);
    viewer.patient = curtain.any && !curtain.on;          // (the card has all its time for that)
    answer(now);
    const lacks = `${ledges()} ${unseen()} ${colours()} ${curtain.on} ${!!owed} ${unheld()}`;
    if (lacks !== toldLedges || readUnseen !== unseen()) { toldLedges = lacks; readUnseen = unseen(); onLedges(); }
  }
  /** the piece, the cutter and the vise as they are at this place of the time line, or on the machine */
  function placed1(now) {
    if (waits(now)) { /* the machine waits for this turn */ } else if (src && !src.preview && runningNow(state) && buf.length) {
      const s = sampled(now);
      const seg = segs()[Math.min(segs().length - 1, Math.floor(s.u))];
      rests(false);
      if (seg) setTool(seg.tool);
      drawAt(s.u, s.pos);
    } else if (src) {
      const place = scrub == null ? { share: 1, turn: null } : show.from(scrub), c = segAtShare(line, place.share);
      const seg = segs()[c.idx];
      // (at rest, wherever that is on the time line, nothing hangs over the part)
      if (scrub != null) rests(!atMachine && (scrub === restAt() || place.end !== undefined));
      // (in COMPARE's colours, and where the finished part itself is shown, nothing moves behind the last cut)
      if (act) { rests(true); performs(now); } else if (place.end !== undefined && showing === 'stock') { leaves(place.end); onShare(scrub, line, 1); } else if (scrub != null && place.turn) { turn(place.turn.k, place.turn.s); onShare(scrub, line, place.share); } else if (scrub != null && seg) { const own = byHand && !src.preview && state; setTool(own ? state.tool || 0 : seg.tool); drawAt(c.idx + c.t, own ? state.pos_work : pointOn(seg, c.t)); if (place.end !== undefined) onShare(scrub, line, 1); }
      else {
        const there = atMachine && !src.preview && state;
        rests(!there);
        setTool(there ? state.tool || 0 : 0);
        drawAt(halt && scrub === null ? halt.u : c.idx + c.t, there ? state.pos_work : null, halt && scrub === null ? halt.k : -1);
      }
    } else rests(!atMachine);          // nothing is in the view: no tool either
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
    putDown();
    seated();
    bared(false);
    hd.target(stations.length ? stations[here].to - stations[here].from : segs().length, 0);
    return true;
  }

  /** where a line of sight meets the finished part first, and how far away: meets()'s, and far; null: beside it. At rest that may be any of several parts: one that is drawn in several places is the first of them */
  function meetsPart({ o, dir }) {
    const now = partNow(), places1 = free() && now && now.copies ? now.copies : [[0, 0]];
    let best = null;
    if (now) for (const [x, y] of places1) {
      const from = [o[0] - x, o[1] - y, o[2]], hit = meets(now, { o: from, dir }), far = hit ? hit.p.reduce((n, v, a) => n + (v - from[a]) * dir[a], 0) : Infinity, [x1, y1] = apart ? places1[0] : [x, y];
      if (hit && (!best || far < best.far)) best = { n: hit.n, p: [hit.p[0] + x1, hit.p[1] + y1, hit.p[2]], far };
    }
    return best;
  }
  /** the line of any holding that is drawn at this place over the finished part of several: nearest()'s of whole_path.js, or null. Not one behind the metal */
  function lineAt(x, y) {
    const ray = viewer.rayAt(x, y), hit = meetsPart(ray), slack = 0.01 + 8 * viewer.perPixel;
    return wholePath.nearest(x, y, { first: stations[0], hides: (p) => !!hit && p.reduce((n, v, a) => n + (v - ray.o[a]) * ray.dir[a], 0) > hit.far + slack });
  }
  /** a press that nobody asked for: the move that made the place, in whichever holding, and the place itself go to whoever wants to know (next_here.js). Through a hole one sees nothing: there the top counts */
  function press(ray) {
    if (!src || src.preview || !src.workpiece || pose || runningNow(state) || owed || curtain.on) return;
    if (dyed() && loadPick && loadPick(loadAt(...pressed))) return;
    const now = partNow(), s = stations[here], block = s ? s.box : src.workpiece, hit = meetsPart(ray), beside = !hit && path && s && free() && wholePath ? lineAt(...pressed) : null, p = hit ? hit.p : onLevel(ray, block.max[2]);
    // (beside the part, but on one of the lines round it: that says which cut it is, whichever holding made it)
    if (beside) { const q = stations[beside.k]; picked(Number(segs()[beside.i].line), { p: beside.p, h: q.h, bounds: places ? partOf(q.h).bounds : null, places: placesIn(stations, beside.k, beside.p, { at: turned, back }), seen: false, raw: false, x: pressed[0], y: pressed[1] }); return; }
    if (!p) { picked(0, null); return; }
    const places1 = s ? placesIn(stations, here, p, { at: turned, back }) : [{ h: null, p, from: 0, to: segs().length }], cut = cutAt(places1, segs(), src.tool_table || {}, src.tool_profiles || {}), q = cut ? cut.q : places1[0], of = q.h && places ? partOf(q.h) : now;
    picked(cut ? cut.line : 0, { p: q.p, h: q.h, bounds: of ? of.bounds : null, places: places1, seen: !!hit, x: pressed[0], y: pressed[1],
      raw: !!hit && [0, 1, 2].some((a) => Math.abs(hit.n[a]) > 0.99 && [block.min[a], block.max[a]].some((v) => Math.abs(v - p[a]) < 0.003)) });
  }
  viewer.onRay = (ray) => { if (picked) press(ray); };
  /** the move whose way is drawn at this place of the view, and where on it: {i, t}, or null. No rapid ones */
  function loadAt(x, y) {
    if (!dyed() || pose) return null;
    if (free() && wholePath) { const q = lineAt(x, y); return q && { i: q.i, t: q.t }; }
    const from = stations[here] ? stations[here].from : 0, all = stations[here] ? stations[here].to - from : segs().length, q = viewer.nearestTo(x, y, within() && drawn !== null ? Math.min(all, Math.ceil(drawn - from)) : all, true);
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
    /** the view still shows what was there before, until the program that was opened can be shown */
    get covered() { return curtain.on; },
    /** it is not known yet how the open program is held and cut, and nothing of it is in the view: so the view is empty when it is not covered */
    get unknown() { return !!owed; },
    /** the open program is not in the view yet, or still comes in: who plays it waits for that. (A film has its own times) */
    get arriving() { return !filmed() && (curtain.any || !!owed); },
    /** somebody acts on the open program: the picture of the one before goes at once */
    uncover() { hurried = true; },
    /** on: another program is asked for, and comes in a moment. Until then the one before it that is still on its way stays out of the view */
    another(on) { coming = on ? true : null; },
    /** done when it is shown, and has come in: whatever keeps the page busy for long waits for that. (Behind another tab no picture is drawn, and nobody waits longer than it can take) */
    there: () => new Promise((done) => { asks.push(done); setTimeout(done, KNOWN_MS + EXACT_MS); }),
    /** how many pictures were drawn so far */
    get pictures() { return viewer.painted; },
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
      if (!runningNow(s)) { buf.length = 0; runEnds(s); return; }
      // (a machine is at work: nothing moves in the view but what it does, not in a moment either, and not when it has ended)
      ran = true;
      act = halt = null;
      greets = 0;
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
      going = { sim: !!s.sim.on, air: !!(s.air && s.air.up), idx: Math.floor(at), t: at % 1, turn: s.turns ? s.turns.waiting : null };
      if (last && t - last.t > 150) buf.push({ ...last, t: t - 34 });
      buf.push({ t, pos, u: at });
      while (buf.length > 60) buf.shift();
    },
    /** how fast the machine moves: the times are counted anew */
    setMachine(m) { if (JSON.stringify(m || null) === JSON.stringify(machine)) return false; machine = m || null; line = timeline(segs(), machine); show = showLine(line, stations, lastSeconds()); return true; },
    /** the time line as it is drawn: with a gap for every turn (showLine() in whole_view.js) */
    get shown() { return show; },
    /** the holdings of a program for a whole part (stationsOf()), and the one that is shown: its place among them, or -1 */
    get stations() { return stations; },
    get at() { return pose && !lifted ? turning : here; },
    /** the piece is on its way there */
    get turning() { return !!pose && !lifted; },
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
    /** The machine gave a run of the open program up, and this page has it anew since: it is seen as that left it, in the holding it was in. false: nothing of that, or somebody has gone on from there already */
    asLeft(s) {
      const at = s && !runningNow(s) ? cutTo(s) : null, key = JSON.stringify((s && s.cut_to) || null);
      if (!at || key === passed) return false;
      toldEnd = key;
      ran = true;
      scrub = act = drawn = null;
      greets = 0;
      halt = at;
      return true;
    },
    goHome() {
      if (ran) drawn = null;
      goesOn();
      scrub = restAt(0);
      byHand = ran = false;
      act = null;
    },
    /** the finished part is out of its vise, or shows itself */
    get out() { return lifted || !!act; },
    /** the finished part of a program with one holding is there, or on its way, and nothing holds it any more */
    get alone() { return oneOnly() && unheld(); },
    /** it does something by itself just now */
    get moves() { return !!act; },
    /** a part was opened: it shows itself as soon as it can be seen */
    greet() { greets = true; },
    settle,
    set atMachine(on) { atMachine = !!on; viewer.requestRedraw(); },
    /** the very end of the program, with what was cut last in front */
    get ended() { return scrub === null && !halt && !runningNow(state); },
    startOf(k) { const s = stations[k]; return !s ? 0 : k ? show.marks[k - 1].to + 1e-6 : 0; },
    /** put the time line at a share of the program (null: all of it). live: the tool is shown where the machine has it, as while it is jogged to zero */
    scrubTo(share, live = false) { act = null; if (ran) drawn = null; goesOn(); ran = false; greets = 0; scrub = share == null || share >= 1 ? null : Math.max(0, share); byHand = live && scrub !== null; },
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
    /** (k: of one of its holdings, as the piece goes into the vise for it, and 0 of a program without any: the finished part as it is held; least: how many dots its lower side has at least, for a picture that is printed) */
    picture: asked((k = -1, least = 0) => {
      const canvas = box.querySelector('canvas'), at = here;
      if (!canvas || !hd || !hd.key) return '';
      putDown();
      fadeTo(0);
      if (viewer.ease) viewer.ease(null);          // (it is back at the next frame)
      seated();
      // (wherever the view is in the program: the finished part, not the holding that was looked at last)
      // (at rest the first holding is in the view already, but as the finished part)
      if (stations[k]) { enter(k); bared(false); } else { if (stations.length > 1) enter(0); bared(true); }
      if (hd.others) { drawn = null; if (stations[at]) enter(at); return ''; }
      // (the finished part fills its picture: the view keeps room for all holdings, and a small part stood far up in it)
      const unframe = !stations[k] && stations.length > 1 && viewer.frame ? viewer.frame(free() && apart ? around(apart) : stations[here].box) : null;
      const was = path, [wide, high] = [canvas.clientWidth, canvas.clientHeight], more = Math.min(4, least / (Math.min(wide, high) * (globalThis.devicePixelRatio || 1) || 1)), style = canvas.getAttribute('style');
      if (more > 1) Object.assign(canvas.style, { width: `${Math.round(wide * more)}px`, height: `${Math.round(high * more)}px`, maxWidth: 'none', maxHeight: 'none' });      // (the same view, only bigger, and back again before anybody sees it)
      path = false;
      const look = looked, rest1 = quiet;
      looked = true;          // (what is printed says how it is held)
      quiet = k < 0 && oneOnly() && hasPart();          // (the same from every place of the time line)
      drawBoxes();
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
      looked = look;
      quiet = rest1;
      drawBoxes();
      toolNo = null;
      drawn = null;                 // the view goes back to where it was at the next frame
      if (stations[at]) enter(at);
      viewer.setSolidPainter(showing === 'part' ? whole : solid);
      options();
      placed1(frameAt1);          // (it may have been on its way over: it goes on from there, and nobody sees it lie still or is told that it does)
      compareMaps();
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
      putDown();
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
    /** boxes: [{lo, hi, tone}] in inches; by: {move(i, [x, y]), done(i)} when they may be moved by hand, else null; look: they are what somebody looks at: then they stand round the finished part, too */
    setClamps(list, by = null, look = false) {
      boxes = list;
      hand = by;
      looked = look;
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
    /** (only while it is seen like that: nothing is said of what is not in the picture) */
    get heldSays() { return !src || owed || stations.length || !viseOn || unheld() ? '' : boxes.length ? `On a board, held by ${boxes.length} clamp${boxes.length > 1 ? 's' : ''}` : vise.length ? oneHold(src, shopVise()).says : ''; },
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
    /** placeFor(holding): the same part as one of the holdings has it, for a program with several; none: there is no part, and none will come */
    setPart: step((part, placeFor = null, none = false) => { placedNow = part; if (none && src) src.made = false; places = part ? placeFor : null; placed = new Map(); fate = null; if (partView) partView.set(partNow()); compareMaps(); const was1 = show.seconds; show = showLine(line, stations, lastSeconds()); if (show.seconds !== was1) onLine(); viewer.redraw(); }),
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
