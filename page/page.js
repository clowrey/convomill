// page.js - the new interface, over the same machine service as the current page (app.js). You say what
// you want; the part, its program and a check of the one against the other follow by themselves. One
// main button always holds the next thing to do, up to the cut. The panel has three sections, 1 Part, 2 Cuts and 3 Program: what stands in which is said in page.html, the
// bar over them is next_sections.js. Jogging (jog.js) and the Python part (part.js) are the very
// modules the older page (app.js, current.html) uses, so their safety rules and results are the same in both.
import { heldAs } from '../planner/sides/part_whole.js';
import { BUT, sharpKept } from '../planner/sides/part_left.js';
import { createStage } from '../simulator/next_stage.js';
import { createFinishBox } from '../simulator/tool-marks/next_finish.js';
import { holdingHud, doneWords, lackWords, uncoloured } from './part/next_whole_hud.js';
import { shutsByItself, wayBack } from '../simulator/view_menu.js';
import { placeFor, wholeLeft } from '../simulator/compare/whole_held.js';
import { plainWords, programSteps, segAtShare, clock, longTime, zeroParts, surfaceLeft, typedLength, codeUnder, ANOTHER_BLOCK, newBlock, sameBlock } from '../planner/read-program/next_steps.js';
import { PALETTE } from '../simulator/viewer.js';
import { slotOf, useTools, toolsOf } from '../simulator/tool_colours.js';
import { createJog } from './get-ready/jog.js';
import { createPart } from './part-engine/part.js';
import { createProg2 } from './program/prog2.js';
import { createGcodeText } from './program/gcode_text.js';
import { madeJust } from './cuts/next_ways.js';
import { needAway, makeAway, bestAway, sidesAway, leftAway, whenLong, restNow } from '../planner/background/make_away.js';
import { createSides } from './part/next_sides.js';
import { createBodies } from './new-part/next_bodies.js';
import { sideSaid, mainSetups, sideOf } from '../planner/sides/part_sides.js';
import { linesOfCuts } from '../planner/read-program/part_cuts.js';
import { cleanVise } from '../planner/holding/part_hold.js';
import { holdingsIn, programAt, stationsOf, createPlayTime } from '../planner/read-program/whole_view.js';
import { jawsPart } from '../planner/holding/soft_jaws.js';
import { plateScript } from '../planner/holding/bolted.js';
import { createHolds, titleOf, toMake, viseForm, viseLine, viseWords, viseSteps, firstWords, countsOn, turnNow, turnSays, turnButton, turnSteps, renderTurn, pagesOf, linesByHolding } from './part/next_whole.js';
import { placePart, setupBefore, otherFace, turnWords } from '../planner/part_geom.js';
import { FALLBACK_RPM, turnBetween } from '../planner/part_program.js';
import { materialOf, edgeOf, cleanSpindle } from '../planner/part_cam.js';
import { MATERIALS as METALS, wordOf, labelOf as metalName } from '../planner/speeds-and-feeds/part_materials.js';
import { materialPick } from './part/next_material.js';
import { SIDES, SIZES, BLOCKS, blockSize, underPart, dressed, tooBig, blockAround, blockRound, roundAgain, roundFor, nameFor, stepScript, stepUnits, turnedBounds, waysToLie, fitsBetter, workLeft, onlyCorners, cornerRadius, thinLeft, openLeft, onlySpecks, turnedPart, sideFacing } from '../planner/read-files/step_design.js';
import { createSizes } from './part/next_sizes.js';
import { createCopies } from './part/next_copies.js';
import { createNest, ownCuts, partIn } from './part/next_nest.js';
import { beginBatch } from './today/next_day.js';
import { pictureButtons } from './drawing/next_pictures.js';
import { sheetPictures } from './drawing/picture_draw.js';
import { PAPERS, SHEET_DOTS, pictureName } from './drawing/picture_file.js';
import { apartOf, ofMany, otherZeros, placesOf, saysCopies } from '../planner/several-parts/part_copies.js';
import { noteWords, createCuts, sentence } from './cuts/next_cuts.js';
import { createHere } from './cuts/next_here.js';
import { createLoad } from './cuts/next_load.js';
import { createPlan } from './assistant/next_plan.js';
import { createRuns, keepOption } from './run/next_runs.js';
import { createWear, needsOf } from './tools/next_wear.js';
import { createJobs } from './today/next_jobs.js';
import { DAY_LIST } from './switches.js';
import { createSaveSheet, savedWord, listed, cleanName } from './library/next_save.js';
import { createWayBack, createBefore } from './next_back.js';
import { createGreeting, touchEnds, wantsStill } from './shows_itself.js';
import { createAlerts } from './run/next_alerts.js';
import { createPrice } from './money/next_price.js';
import { createPapers } from './money/next_papers.js';
import { createToolMoney } from './money/next_tool_money.js';
import { createFinder } from './get-ready/next_finder.js';
import { createProbe, topOf } from './get-ready/next_probe.js';
import { createSetter } from './get-ready/next_setter.js';
import { createInspect } from './get-ready/next_inspect.js';
import { createFound } from './get-ready/next_found.js';
import { createWholeCheck, STALE } from './part/next_whole_check.js';
import { holdBoxes } from '../planner/touch-probe/part_measures.js';
import { createCheck } from './get-ready/next_check.js';
import { createClamps } from './part/next_clamps.js';
import { createFree, ringOf, heldFree, proposed } from './part/next_free.js';
import { createAir } from './get-ready/next_air.js';
import { createUndercut } from './part/next_undercut.js';
import { mouthOnly } from '../planner/check/undercut_check.js';
import { createHolders } from './tools/next_holder.js';
import { addOn } from './add_ons.js';
import { otherThanSaid } from '../planner/tools/tool_remarks.js';
import { withoutHole, noHoleWords, noHoleTold } from '../planner/check/no_hole.js';
import { clampsBack } from '../planner/holding/part_clamps.js';
import { parseToolCommentProfile } from '../planner/tools/tool_comment.js';
import { KIND_WORDS, changeWords } from '../planner/speeds-and-feeds/machine_time.js';
import { toolName } from '../planner/tools/tool_name.js';
import { createMeasure } from './part/next_measure.js';
import { createTight, machineOf } from './part/next_tight.js';
import { tightLines } from '../planner/tight-sizes/tight_text.js';
import { holesSaid, edgesSaid, textSaid, sizesToCheck, forMaterial, otherTools } from '../planner/read-program/part_cuts.js';
import { readDxf, dxfBehind, scriptOf, saidOf, lacking, askRows, readRows, waitBuild, pictureOf, newBuild, isBegun, buildBehind, buildBox, sendAlong, createDraft, pythonOf, linesInBlock, plateSize, stopping, warnings, writtenAnew, createSheet, createReport, createSets, createSmall, createDrawing } from './next_later.js';
import { bringAll, later } from './later.js';
import { createBreath } from './breath.js';
import { dragTimeline } from './timeline_drag.js';
import { STILL, goodLine, isPhone, unasked, whenStill } from './part-engine/soon.js';
import { known as builderKnown, mayStay } from './part-engine/part_engine.js';
import { programOf } from './program/moves.js';
import { toolUse, sheetHtml, sticksOut, warningsOf } from './program/setup_sheet.js';
import { squareAlready, worthSaying, plateSold, underBlock, boardWords, parallelsWords, ofBoard } from '../planner/holding/block_words.js';
import { NOSE, stickOut, lengthsOf, splitLengths, withLengths, splitLong, withLong, longOf } from '../planner/tools/part_reach.js';
import { readTools, besides, sheetOf, wentWhere } from './tools/tool_lists.js';
import { placeOf, libraryOf, madeWith, madeList, loadNow, loadWords, whyWords } from '../planner/tools/tool_levels.js';
import { createToolList, createPlaces, createJob, loadStep, shelfOf, facts } from './tools/next_levels.js';
import { toolUse as kindUse, threadIn } from '../planner/part_cam.js';
import { centerField } from './tools/next_inserts.js';
import { createCutButton } from './run/cut_button.js';
import { askTill, listen } from './link.js';
import { startLogin } from './login.js';
import { typesSpace } from '../simulator/simspeed.js';
import { installDragScroll } from './dragscroll.js';
import { startHelp } from './help/next_help.js';
import { stamped, versionIn } from './help/version.js';
import { createTop, lineFor, NOT_YET } from './next_sections.js';
import { createDoing, farther, stopSaid } from './next_doing.js';
import { inPlain } from './plain_texts.js';
import { createKeys, overWords } from './assistant/next_keys.js';
import { createTalk } from './assistant/next_talk.js';
import { createLive } from './assistant/next_live.js';
import { createHistory } from './library/next_history.js';
import { createWaiting } from './next_waiting.js';
import { createShelf, toKeep, toTell } from './shop/next_shelf.js';
import { createFirst } from './shop/next_first.js';
import { viseWithPicture } from './shop/vise_picture.js';
import { createWelcome, viseHere } from './new-part/welcome.js';
import { createNewPart, renamed, wordsFor } from './new-part/new_part.js';
import { wordsOf } from './new-part/part_kinds.js';
import { checksOf, saysOf } from '../planner/part_says.js';
import { changedOn, createProgramList, shownName } from './library/program_list.js';
import { createCutTools } from './cuts/cut_tools.js';
import { createRun } from './run/next_run.js';
import { gaveUp } from './run/run_now.js';
import { createStopShown } from './run/stop_shown.js';
import { createPhotos } from './get-ready/next_photos.js';

const $ = (id) => document.getElementById(id);
// who may only look (login.js). Before anything else listens to the keys: what is typed there is nobody else's
const login = startLogin({ at: $('top'), before: $('b-more'), runs: $('menu-login'), changed: () => { aiVer = -1; if (state) { render(state); photos.render(); } } });
installDragScroll();
const help = startHelp();
const all = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
const setClass = (e, name) => { if (e.className !== name) e.className = name; };
const setText = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
const keep = {
  get(k, d) { try { return localStorage.getItem('next.' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('next.' + k, v); } catch { /* private window */ } },
};
const colour = (tool) => PALETTE[slotOf(tool)];

let state = null;
let noLink = false;        // the service has not been heard of: only a stop is worth trying
const stopShown = createStopShown($('b-estop'));          // (on a phone the bar has it when something moves, or could)
let program = null;
let preview = null;        // a program looked at in the list, not loaded
let tools = { units: 'inch', tools: [] };

async function post(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const said = await r.json();
    if (url === '/api/part' && said.tools) { tools = said.tools; keepLevels(said.tools); }           // the program took a tool out of the library: it has a number now
    return said;
  } catch { return { ok: false, message: 'No connection to the machine service' }; }
}
const get = async (url) => { const r = await fetch(url); if (r.status === 401) throw new Error('not logged in'); return r.json(); };

// ------------------------------------------------------------------ messages: in the dock, over nothing
let note = null;           // {text, kind, until}
let fault = '';
let faults = -1;
let asking = null;
function say(text, kind = 'warn') { note = { text: inPlain(text), kind }; clearTimeout(say.tid); say.tid = setTimeout(() => { note = null; renderStatus(); }, kind === 'warn' ? 7000 : 3500); renderStatus(); }
const info = (t) => say(t, 'info');
/** one press took something away: it is said, and Undo brings it back */
function undoable(text, undo) { say(text, 'info'); note.undo = undo; clearTimeout(say.tid); say.tid = setTimeout(() => { note = null; renderStatus(); }, 12000); renderStatus(); }
$('b-undo').onclick = () => { const undo = note && note.undo; note = null; renderStatus(); if (undo) undo(); };
// the public copy shows its first picture before its service has started (online-copy/offline.js): what was asked of that is done as soon as it is there
const LOADS = 'One moment, still loading';
addEventListener('service-waits', () => { info(LOADS); clearTimeout(say.tid); });
addEventListener('service-here', () => { if (note && note.text === LOADS) { note = null; renderStatus(); } });
async function cmd(name, value) {
  stopShown.sent();                 // before anything can move
  const r = await post('/api/cmd', { cmd: name, value });
  stopShown.sent();
  if (!r.ok && !r.need_confirm) say(r.message || 'Not possible now');
  if (r.ok && name === 'reset') fault = '';
  return r;
}
/** a yes/no question in the dock: true or false, null when it was left (Esc, another question). Cancel has the focus, and E-STOP stays free */
function ask(message, yes, no = 'Cancel') {
  if (asking) asking(null);
  return new Promise((done) => {
    asking = (v) => { asking = null; $('ask').hidden = true; $('status').classList.remove('asking'); renderStatus(); done(v); };
    $('ask-yes').textContent = yes.charAt(0) + yes.slice(1).toLowerCase();
    $('ask-no').textContent = no;
    $('ask').hidden = false;
    $('status').classList.add('asking');
    $('msg').className = '';
    $('msg').textContent = inPlain(message);
    $('ask-no').focus();
  });
}
$('ask-no').onclick = () => asking && asking(false);
$('ask-yes').onclick = () => asking && asking(true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && asking) asking(null); }, true);
$('msg').onclick = () => { fault = ''; renderStatus(); };

const isLive = (s) => !s.sim.on && (s.interp !== 'IDLE' || s.paused || s.tool_change);
const isCutting = (s) => isLive(s) && !s.paused && !s.tool_change;
function condition(s) {
  if (s.estop) return ['E-stop', 'bad', 'Release the E-stop, then turn the power on'];
  if (!s.machine_on) return ['Power off', 'amber', 'Turn the power on to cut'];
  if (s.tool_change && !s.tool_change_number) return ['Tool change', 'amber', `Take the tool out, then ${s.change_there ? 'press Continue or OK in LinuxCNC\'s own window' : 'continue'}`];
  if (s.change_there) return ['Tool change', 'amber', `Put in ${toolText(s.tool_change_number)}${outText(s.tool_change_number)}, then press Continue or OK in LinuxCNC's own window${mustMeasure(s) ? '. Its length is the one in the tool table: is that not right, measure it here instead' : ''}`];
  if (s.tool_change) return ['Tool change', 'amber', `Put in ${toolText(s.tool_change_number)}${outText(s.tool_change_number)}, then ${mustMeasure(s) ? 'set its length' : knows(s.tool_change_number, s) ? 'continue' : 'continue. Its length is the one in the tool table'}`];
  if (s.sim.active) return [s.sim.held ? 'Simulation paused' : 'Simulating', '', 'Nothing moves on the machine'];
  if (s.sim.on) return ['Simulation', '', s.sim.done ? 'Finished. Nothing moved on the machine' : 'Nothing moves on the machine'];
  if (s.probe && s.probe.busy) return ['Probing', 'ok', s.probe.text];
  if (s.inspect && s.inspect.busy) return ['Probing', 'ok', s.inspect.text];
  if (s.setter && s.setter.busy) return ['Measuring', 'ok', s.setter.text];
  const up = air.says(s, clamps.waits(Number(s.ngc_line)));
  if (up) return up;
  if (s.check && s.check.busy) return ['Checking', 'ok', s.check.text];
  { const q = turnNow(s, wholeNow()); if (q) return ['Turn the part', 'amber', turnSays(q)]; }
  if (s.paused && clamps.waits(Number(s.ngc_line))) return ['Move the clamps', 'amber', clamps.moving];
  if (s.paused) return ['Stopped', 'amber', 'Hold to continue, or reset to give up this run'];
  if (s.interp !== 'IDLE') return ['Cutting', 'ok', ''];
  if (!s.all_homed) return ['Not homed', 'amber', s.backend === 'linuxcnc' ? 'No travel limits yet: jog slowly to the marks, then home' : 'Home the machine to cut'];
  if (playing) return ['Playing', '', window.publicCopy ? '' : 'Nothing moves on the machine'];
  return ['Ready', 'ok', ''];
}
function renderStatus() {
  if (!state && !noLink) return;
  // (without a link nobody knows how the machine is: the last state says nothing about now)
  const [name, tone, hint] = noLink ? ['No link', 'bad', state && state.backend === 'linuxcnc' ? 'Trying again. Was LinuxCNC closed? Start it, and then ConvoMill again' : 'Reconnecting to the machine service'] : condition(state);
  setText('pill', name);
  setClass($('pill'), 'pill ' + tone);
  $('b-undo').hidden = !!asking || !(note && note.undo);
  if (asking) return;
  const m = $('msg');
  const [text, kind] = note ? [note.text, note.kind] : fault && !noLink ? [fault, 'err'] : [hint, ''];
  setText('msg', text);
  setClass(m, kind);
  const title = fault && !note && !noLink ? fault + ' (tap to dismiss)' : text;
  if (m.title !== title) m.title = title;
}

// ------------------------------------------------------------------ views, code levels, panel
let view = 'make';         // make | ready | machine | programs
let before = 'make', shopFrom = 'make', shelfFrom = 'make', firstFrom = 'make';
let level = /^(cuts|gcode|python)$/.test(keep.get('section', '')) ? keep.get('section', '') : 'idea';          // what 'make' shows: idea (1 Part) | cuts (2 Cuts) | gcode (3 Program) | python (from 1 Part)
/** auto: the page goes there by itself. Only a tap of the operator's leaves typed text out, and nothing is asked during a cut */
function showView(name, auto = false) {
  if (name === 'ready') run.leave();
  if (typing && !auto && !(state && isLive(state)) && !(name === 'make' && level === 'gcode') && !setTyping(false)) return;       // a line with an error asks first
  if (view !== name && !$('jogbox').hidden) jog.stopAll();
  if (!auto) closeSheet();
  if (name !== 'make' && !$('here').hidden) here.close();
  if (/^(programs|project)$/.test(view) && name !== view) endPreview();
  if (/^(programs|project)$/.test(name) && !/^(programs|project|runs|jobs)$/.test(view)) before = view;
  if (name === 'jobs' && view !== 'jobs') jobsFrom = view;
  if (name === 'runs' && view !== 'runs') runsFrom = view;
  if (name === 'shop' && view !== 'shop') shopFrom = view;
  if (name === 'shelf' && view !== 'shelf') shelfFrom = view;
  if (name === 'first' && !/^(first|tools|shelf|shop)$/.test(view)) firstFrom = view;
  const came = view;
  if (name === 'papers' && view !== 'papers') papersFrom = view;
  view = name;
  stopShown.tell({ view });
  $('main').dataset.view = name;
  stage.atMachine = name === 'ready' || name === 'machine';
  top.menu(false);
  for (const t of all('.tab')) t.hidden = t.dataset.for !== name;
  side(true);
  press('b-machine', name === 'machine');
  press('b-tools', name === 'tools');
  top.mark(name, level);
  placeJog();
  // (there the block lay as it is clamped: back on the other pages the finished part is in front again)
  if (came === 'ready' && name !== 'ready' && !stage.busy && !playing) stage.goHome();
  if (name === 'ready') { stage.view('iso');         // so that left and front are where the words say
    if (playing) play(false); showSeat(); mark(null, false); ready.open = ''; checksKey = ''; renderReady(); }
  if (name === 'ready') loadZeros().catch(() => {});
  if (name === 'programs' && !/^(programs|runs|jobs)$/.test(came)) $('cat-find').value = '';          // (what was looked for last time would hide the rest)
  if (name === 'programs') loadCatalog();
  if (name === 'project') { renderSaved(); history.load().catch(() => {}); } else history.shut();
  if (name === 'examples') loadExamples();
  if (name === 'tools') renderTools();
  if (name === 'shop') renderShop();
  if (name === 'shelf') stockShelf.list();
  if (name === 'first') firstSetup.open(!/^(tools|shelf)$/.test(came));
  if (name === 'check') check.show(); else check.hide();
  if (name === 'runs') runs.renderAll($('runs-all'));
  if (name === 'toolcost') toolMoney.render($('tc-all'));
  if (name === 'jobs') { jobs.render(true); jobs.load(); }
  if (name === 'papers') papers.load();
  if (name === 'make') showLevel(level);
  if (state) render(state);
}
function press1(b, on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
const press = (id, on) => press1($(id), on);
function showLevel(name) {
  if (typing && name !== 'gcode' && !setTyping(false)) return;
  name = levelFor(name);
  level = name;
  keep.set('section', name === 'new' ? 'idea' : name);
  $('main').dataset.section = name;
  top.mark(view, name);
  for (const l of all('.level')) l.hidden = l.dataset.for !== name;
  if (name === 'idea' || name === 'new') loadAi();
  if (name === 'python') part.load();
  if (name === 'gcode') { showLines(lines); follow(true); } else gtext.show(false);
  renderSaid();
}
/** while a new part is begun there is its page, or its form: the sections are those of a program */
const levelFor = (name) => (begun.on ? (begun.kind && begun.kind !== 'like' ? 'idea' : 'new') : name === 'new' ? 'idea' : name);
/** to one of the sections, or to the Python page, from wherever the panel is; false: there is a line of text that can't stay as it is */
function go(name) {
  if (typing && name !== 'gcode' && !setTyping(false)) return false;
  level = name;
  showView('make');
  return true;
}
function side(on) {
  $('main').classList.toggle('noside', !on);
  setText('hide', on ? '‹' : '›');
  setTimeout(() => stage.viewer.redraw(), 0);
  if (on && level === 'python') part.showing = part.showing;      // what it left out while nobody saw it
}
// the bar over all of it, and its menu (next_sections.js)
const top = createTop({ go: (name) => { if (begun.on && name !== 'idea') { say(NOT_YET, 'info'); showView('make'); } else go(name); }, opened: () => { renderShop(); showKind(); for (const b of all('#menu-units button')) press1(b, b.dataset.unit === unitNow()); } });
/** the unit a part begins with that is built here */
const unitNow = () => keep.get('unit', mm() ? 'mm' : 'inch');
function showKind() {
  for (const b of all('#menu-kind button')) press1(b, b.dataset.kind === kindNow());
  setText('menu-kind-says', kindNow() === 'dp' ? 'Each cut is an event that can be read and changed; the G-code is made from it' : 'Straight from the part: the quickest cuts');
}
async function kindIs(kind, tell = true) {
  const r = await post('/api/tools', { action: 'kind', kind });
  if (r.tools) { tools = r.tools; keep.set('tools-kind', kind === 'dp' ? 'dp' : ''); }
  if (!r.ok) say(r.message); else if (tell) info(kind === 'dp' ? 'New programs are conversational. Those that are there stay as they are' : 'New programs are G-code. Those that are there stay as they are');
  showKind();
}
for (const b of all('#menu-kind button')) b.onclick = () => kindIs(b.dataset.kind);
for (const b of all('#menu-units button')) b.onclick = () => { keep.set('unit', b.dataset.unit); for (const q of all('#menu-units button')) press1(q, q === b); };
$('b-shop').onclick = () => showView('shop');
$('shop-close').onclick = () => showView(shopFrom);
$('b-shelf').onclick = () => showView('shelf');
$('shelf-close').onclick = () => showView(shelfFrom);
$('b-first').onclick = () => showView('first');
$('first-close').onclick = () => showView(firstFrom);
$('b-python').onclick = () => go('python');
$('python-back').onclick = () => go('idea');
$('b-machine').onclick = () => showView(view === 'machine' ? 'make' : 'machine');
$('ready-back').onclick = () => showView('make');
// the words over the view end where its buttons begin, however many of them are there
if (window.ResizeObserver) new ResizeObserver(([q]) => $('stage').style.setProperty('--bar', `${Math.ceil(q.contentRect.width) + 26}px`)).observe($('viewbar').querySelector('.extras'));
$('hide').onclick = () => { watched = false; side($('main').classList.contains('noside')); };
{
  const width = (w) => { const v = Math.max(340, Math.min(innerWidth * 0.6, w)); document.documentElement.style.setProperty('--pw', v + 'px'); return v; };
  if (Number(keep.get('width', 0))) width(Number(keep.get('width', 0)));
  $('grip').onpointerdown = (e) => { $('grip').setPointerCapture(e.pointerId); $('grip').onpointermove = (m) => { keep.set('width', width(m.clientX)); stage.viewer.redraw(); }; };
  $('grip').onpointerup = $('grip').onpointercancel = () => { $('grip').onpointermove = null; };
}

// ------------------------------------------------------------------ 3D view and time line
let run = null, loads = null, cutAt = 0;          // the big view (next_run.js), and where the view is, 0 to 1 of the cutting time
const greeting = createGreeting();
const stage = createStage($('view3d'), {
  still: () => wantsStill(window), may: () => view === 'make' && !begun.on && !aside && !preview && !(drawing && drawing.busy), calm: () => !checking,
  onLine: () => renderBands(),
  early: window.firstLook ? window.firstLook.take() : null,          // (the online copy has the part in the view already: first_look.js)
  vise: () => viseHere(((typeof tools === 'object' && tools && tools.machine) || {}).vise, window.publicCopy),
  // (the display took the 3D view away and gave it back: a check that could not look at the cut meanwhile looks now)
  onLife(is, missed) {
    renderHud();
    if (is !== 'here' || !missed || aside || stage.busy) return;
    small.changed();
    if (hasCuts() && !checking) checkCut();
  },
  // (share: the place on the time line, where a turn has room of its own; cut: the share of the cutting time)
  onShare(share, line, cut = share) {
    // (the finished part is the end of the time line, whichever holding it is shown in)
    const done = stage.home;
    if (done) share = cut = 1;
    doneButton();
    cutAt = cut;
    if (playing && run.on) run.render();
    $('tl-head').style.setProperty('--at', (share * 100).toFixed(3) + '%');
    $('tl').setAttribute('aria-valuenow', Math.round(share * 100));
    setText('tl-time', line.total ? `${clock(cut * line.total)} / ${clock(line.total)}` : '');
    $('tl').dataset.share = share;
    if (loads) loads.now(done || (share >= 1 && !stage.busy) ? null : cut);
    if (hudSeen() !== hudAt) renderHud();
  },
  onCompare(r) { compared = r; renderHud(); },
  onFinish: (q) => finishBox.told(q),
  onLedges: () => renderHud(),
});
touchEnds(document, (now) => { greeting.over(); stage.settle(now); });
const finishBox = createFinishBox({ row: $('finish-row'), line: $('finish-line') }, { el, keep, stage });
let compared = null, hudAt = '', drawnWhole = null;          // (drawnWhole: the holdings the view was given: those of the part may come later than the program)
/** what the words over the view go by, of where it is. hudAt: what it was when they were written last */
const hudSeen = () => [stage.at, stage.turning, stage.out, stage.alone, stage.home].join();
function renderBands() {
  const line = stage.line, { shown: show, stations } = stage;
  $('this-cut').hidden = !line.bands.length;          // (the block of a new part: there is no cut yet)
  const box = $('tl-bands'), room = $('tl').clientWidth || 770;
  // (a tool that stays in over a turn has a piece on either side of it)
  const cutsAt = stations.slice(1).map((s) => s.from), bands = line.bands.flatMap((b) => { const at = [b.from, ...cutsAt.filter((c) => c > b.from && c < b.to), b.to]; return at.slice(1).map((to, i) => ({ ...b, from: at[i], to })); });
  box.replaceChildren(...bands.map((b) => {
    const d = el('div', '', b.tool ? `T${b.tool}` : '');
    const from = show.to(line.at[b.from] / (line.total || 1), true);
    const width = show.to(line.at[b.to] / (line.total || 1)) - from;
    d.style.cssText = `left:${from * 100}%;width:${width * 100}%;--c:${colour(b.tool)}`;
    const t = toolInfo(b.tool);
    if (b.tool && width > 0.12 && t) d.textContent += ' ' + t;
    if (width * room < 38) d.textContent = '';          // (a T with nothing behind it says nothing: its colour, and its title, do)
    d.title = `T${b.tool} ${t}, ${clock(line.at[b.to] - line.at[b.from])}`;
    return d;
  }), ...show.marks.map((m) => { const d = el('div', 'over', '\u21bb'); d.style.cssText = `left:${m.at * 100}%;width:${(m.to - m.at) * 100}%`; d.title = stations[m.k].h.stand || 'The next part goes in'; return d; }), ...(show.end ? [show.end].map((m) => { const d = el('div', 'rest', '\u2713'); d.style.cssText = `left:${m.at * 100}%;width:${(m.to - m.at) * 100}%`; d.title = 'The finished part'; return d; }) : []));
  if (loads) loads.band();
}
/** back to the finished part, from anywhere on the time line */
function doneButton() { $('b-done').hidden = !wayBack({ cuts: hasCuts(), playing, busy: stage.busy, preview, home: stage.home, showing: stage.showing }); }
$('b-done').onclick = () => { if (playing) play(false); if (stage.showing !== 'stock') show('stock'); mark(null, false); stage.goHome(); };          // (no cut stays marked: its way alone would stand out on the finished part)
function seek(share) {
  asThen = null;
  if (stage.busy && !preview) return;                        // a run shows where the tool is
  if (playing) play(false);
  stage.uncover();
  if (share < 0.998) { stage.scrubTo(share); mark(stepAtShare(share), false); } else { mark(null, false); stage.goHome(); }
}
// ▶ shows the cut in 6 to 24 seconds, on this page only
let playing = 0;
let watched = false;          // the panel made way for the cut (watchIt)
function play(on) {
  asThen = null;
  if (on) closeSheet();                          // the cut is to be seen
  if (on && stage.busy && !preview) return;
  if (!on) { cancelAnimationFrame(playing); playing = 0; } else if (stage.arriving) {
    // (the program was just opened, and the view does not have it yet: its first cuts are to be seen, so it begins when they can be. What comes into the view is its beginning)
    const soon = () => {
      if (!stage.arriving || (stage.busy && !preview)) { playing = 0; play(!(stage.busy && !preview)); return; }
      if (stage.home) stage.scrubTo(0);
      playing = requestAnimationFrame(soon);
    };
    if (stage.showing !== 'stock') show('stock');
    if (stage.home) stage.scrubTo(0);
    playing = requestAnimationFrame(soon);
  } else {
    const at = stage.ended ? 1 : Number($('tl').dataset.share || 1);          // (from the finished part, and from the end of a run: from the beginning)
    const secs = stage.shown.seconds;
    const from = at >= 0.9999 ? 0 : at * secs, t0 = performance.now() - from * 1000, goes = createPlayTime(stage.shown, from, () => stage.pictures);
    let was = performance.now();
    const frame = (now) => {
      const film = window.convomillFilm, time = goes(Math.max(0, now - was));
      let share = Math.min(1, Math.max(0, film && film.pace ? film.pace((now - t0) / 1000) : time / secs));          // (a film goes by what there is to see: online-copy/make-films/pace.mjs)
      was = Math.max(was, now);
      // (in COMPARE's colours, and where the part itself is shown, nothing moves behind the last cut: it ends there)
      if (!film && stage.showing !== 'stock' && stage.shown.end && share >= stage.shown.end.at) share = 1;
      stage.scrubTo(share);
      const st = stepAtShare(share);
      if (st !== shown) mark(share >= 1 ? null : st, false);
      if (share >= 1) { stage.goHome(); play(false); setTimeout(() => { if (watched && !playing) { watched = false; side(true); } }, 1500); return; }          // (a look at the finished part, then the panel comes back)
      playing = requestAnimationFrame(frame);
    };
    if (stage.showing !== 'stock') show('stock');
    if (at >= 0.9999) stage.scrubTo(0);          // (what the part does by itself is over at once)
    playing = requestAnimationFrame(frame);
  }
  $('b-play').classList.toggle('playing', !!playing);
  doneButton();
  $('b-play').firstElementChild.textContent = playing ? 'Pause' : 'Simulate';
  renderStatus();
  renderDock(state);
}
$('b-play').onclick = () => play(!playing);
{
  const t = $('tl');
  dragTimeline(t, seek, (on) => stage.hold(on));
  t.onkeydown = (e) => {
    const d = { ArrowLeft: -0.01, ArrowRight: 0.01, Home: -1, End: 1 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); seek(Math.max(0, Math.min(1, Number(t.dataset.share || 1) + d))); }
  };
}
for (const b of all('#views button')) b.onclick = () => stage.view(b.dataset.view);
function viewPop(on) { $('viewpop').hidden = !on; $('b-view').setAttribute('aria-expanded', on); $('b-view').classList.toggle('on', on); }
$('b-view').onclick = () => viewPop($('viewpop').hidden);
shutsByItself(document, $('viewpop'), $('b-view'), () => viewPop(false));
const showVise = (on) => { $('b-vise').classList.toggle('on', on); $('b-vise').setAttribute('aria-pressed', on); stage.setVise(on); };
$('b-vise').onclick = () => { const on = !$('b-vise').classList.contains('on'); keep.set('vise', on ? '' : 'off'); showVise(on); };
if (keep.get('vise', '') === 'off') showVise(false);
const showHolder = (on) => { $('b-holder').classList.toggle('on', on); $('b-holder').setAttribute('aria-pressed', on); stage.showHolders(on); };
$('b-holder').onclick = () => { const on = !$('b-holder').classList.contains('on'); keep.set('holder', on ? '' : 'off'); showHolder(on); };
if (keep.get('holder', '') === 'off') showHolder(false);
$('path').onclick = () => { const on = !$('path').classList.contains('on'); $('path').classList.toggle('on', on); $('path').setAttribute('aria-pressed', on); if (!on && loads.on) loads.set(false); stage.setPath(on); };
// the cut that is picked, or that is being cut, strong; the others faint
$('this-cut').onclick = () => { const on = !$('this-cut').classList.contains('on'); press('this-cut', on); stage.onlyMarked(on); };
// a press on a hole or a pocket says what it is and what can be changed for it, right there; where the steps of the program are in front, its step is picked
stage.onPick((line, place) => {
  if (view !== 'make' || preview || aside || begun.on || !program) return;
  if (level === 'gcode' && lines === 'cuts') { const st = steps.find((s) => s.ngc.includes(line)); if (st && st !== shown) pick(st); } else here.press(line, place);
});
async function show(what) {
  closeSheet();
  if (what !== 'stock' && !stage.hasPart) {
    if (!stage.canCompare) { say(stage.linesWhy); renderHud(); return; }
    info('Making the finished part');
    if (!(await part.ensure())) { if (!stage.hasPart) say('There is no part behind this program, so there is nothing to compare it with'); return; }
  }
  stage.show(what);
  part.showing = what === 'compare' ? 'compare' : 'part';
  loads.render();
  for (const b of all('#shows button')) b.classList.toggle('on', b.dataset.show === what);
  renderHud();
}
for (const b of all('#shows button')) b.onclick = () => show(b.dataset.show);

// the program's units; without one, those the machine is in
const mm = () => String((program && program.units) || (state && state.units) || '').toLowerCase().startsWith('mm');
const len = (inches, d = mm() ? 2 : 3) => (inches * (mm() ? 25.4 : 1)).toFixed(d) + (mm() ? ' mm' : ' in');
function renderHud() {
  let t = '';
  hudAt = hudSeen();
  const hidden = stage.covered && !aside && !preview;          // (the picture is still that of the program before)
  const unknown = stage.unknown && !hidden && !aside && !preview ? 'This part is still being read' : '';
  $('main').classList.toggle('behind', behindNew());
  if (firstOnly && drawing && drawing.busy && aside) t = 'The first holding. Its other sides follow';
  else if (newSizes && aside && !preview) t = 'The part with its new sizes. Its program follows';
  else if (preview) t = `Looking at ${shownName(preview.name)}, not opened`;
  else if (behindNew()) t = `${shownName(program.file || program.title)} is still open`;
  else if (blank && aside) t = drawing && drawing.form && stopping(drawing) ? stopSaid(stopping(drawing)) : engineSays ? '' : unbuilt || 'Your part shows here in a moment';
  else if (aside && drawing && drawing.form && !drawing.raw && stage.previewing) t = stopping(drawing) ? stopSaid(stopping(drawing), true) : 'The part with your changes comes in a moment';
  else if (aside && drawing && drawing.raw && !stage.canCompare) t = `Its block. ${stage.linesWhy}`;
  else if (hidden) t = '';
  else if (unknown && view !== 'ready') t = `${unknown}. It shows here in a moment`;
  else if (stage.showing === 'part') t = `The finished part${aside && drawing && drawing.raw && lyingIn ? ' in its block' : ''}${aside && drawing && drawing.form && (drawing.form.shapes || []).some((s) => s.kind === 'text') ? '. Its text comes with the program' : ''}`;
  else if ((stage.stations.length > 1 ? stage.out : stage.alone && stage.showing === 'stock') && view !== 'ready') t = stage.unseen ? '' : 'Finished';
  else if (stage.stations.length && stage.home && (stage.homeDone || stage.unseen) && stage.showing === 'stock' && view !== 'ready') t = doneWords(stage.stations[0], stage.unseen);
  else if (stage.stations.length && stage.stations[stage.at] && (view !== 'ready' || stage.turning)) t = holdingHud({ stage, compared, check: drawnWhole && drawnWhole.check, len });
  else if (stage.showing === 'compare' && compared) {
    const slab = under(), both = compared.both && verdict && /neither side cuts it/.test(verdict.text) ? compared.both.left : 0;
    t = `From this side: ${[compared.gouge ? `${len(compared.gouge)} too deep (red)` : '', compared.left ? `${len(compared.left)} left on (blue)${cornersLeft(compared) ? ', the round of the cutter in sharp inside corners' : onlySpecks(compared) ? ', only specks' : ''}` : ''].filter(Boolean).join('   ') || (verdict && verdict.under ? 'matches the part, but not under the ledge: see the card' : verdict && verdict.unsure ? 'matches the part, but not all under the ledge is checked: see the card' : 'matches the part')}${slab >= 0.002 ? `   For the other side: ${len(slab)} underneath (striped)` : ''}${both ? `   Neither side: ${len(both)} left on` : ''}`;
  }
  else if (state && view === 'ready') t = `${'XYZ'.split('').map((a, i) => `${a} ${(state.pos_work[i] * (mm() ? 25.4 : 1)).toFixed(mm() ? 3 : 4).padStart(9)}`).join('   ')}  ${mm() ? 'mm' : 'in'}`;
  if (!t && !preview && !blank && !hidden) t = stage.heldSays || '';
  if (stage.showing === 'compare' && compared && !stage.turning) t += mouthOnly(stage.stations.length ? wholeCheck.unders(stage.at) : [undercut.look()]);
  // (words and picture say the same at every moment: until the shader is there, one holding is drawn alone)
  const lacks = !aside && !hidden && (preview || !stage.home || stage.out) && view !== 'ready' ? lackWords(stage) : '';
  if (unknown && view === 'ready') t = `${t}. ${unknown}`;
  if (stage.showing === 'compare' && !unknown) t = uncoloured(t, stage);
  if (lacks) t = t ? `${t.replace(/\.$/, '')}. ${lacks}` : lacks;
  const more = { coming: 'What is cut under the ledges is still being drawn: up to a minute the first time', missing: 'What is cut under the ledges is not in this picture' }[hidden ? '' : stage.ledges];
  if (more) t = t ? `${t.replace(/\.$/, '')}. ${more}` : more;
  setText('hud-text', t);
  // the first part of a visit waits for what builds it: the steps, in the view where it will be. The form beside it is free all the while
  coming.show(blank && aside && engineSays && drawing && !drawing.busy && !(drawing.form && stopping(drawing)) ? { job: 'first', title: 'Your part shows here soon', words: engineSays, more: 'Go on with it meanwhile. Only the first part takes this long' } : null);
}

// ------------------------------------------------------------------ the program and its steps
const NOTHING = 'No program open. Begin a new part with + New at the top, or open a program with the button beside it.';
/** ... but LinuxCNC runs one that this console has not read: it was started again in the middle of a run */
const nothing = () => (state && isLive(state) && state.program_file ? `LinuxCNC runs ${String(state.program_file).split('/').pop()}. This console was started after it, and shows the program when it has ended` : NOTHING);
let sections = [];
let steps = [];
let shown = null;          // the step picked
let current = null;        // the step being run
const toolInfo = (n) => nameOf(tools.tools.find((x) => x.tool === n));
const nameOf = (t) => toolName(t, tools.units);
/** ', carbide' for a tool that is: its speeds are for that */
const madeOf = (n) => { const t = tools.tools.find((x) => x.tool === n); return t && edgeOf({ ...t, edge: tools.mills }) === 'carbide' ? ', carbide' : ''; };
/** how far tool n must stick out of its holder for the open program, as text, and what it must be besides: {out: '1.65 in', say}, or null (part_reach.js) */
let goes = { of: null, by: new Map(), key: '' };
function outOf(n) {
  const q = outAsked(n), h = holders.needs(n);
  // (the card says that its holder hits something so far out: then the list and the sheet ask for more, too)
  return !h || (q && q.inches >= h.need) ? q : { out: `${stickOut(h.need, mm())} ${mm() ? 'mm' : 'in'}`, say: [h.can ? '' : `it can't stick out that far: ${h.what} something, see 1 Part`, (q && q.say) || ''].filter(Boolean).join('. '), inches: stickOut(h.need, mm()) / (mm() ? 25.4 : 1) };
}
/** the same as the program itself asks for it: this is what the holders are looked at with */
function outAsked(n) {
  if (!program || !program.result) return null;
  const q = part.title === program.title && part.cuts ? (part.cuts.tools || []).find((t) => t.tool === n) : null, key = `${clamps.key()} ${stage.stations.length}`;
  if (goes.of !== program || goes.key !== key) goes = { of: program, key, by: new Map(toolUse(program, { at: [] }, stage.stations).map((t) => [t.tool, t])), far: new Map(clamps.far().map((t) => [t.tool, t.out + 0.03])) };
  // (one number a tool: a clamp that was moved since may ask for more)
  const v = sticksOut(goes.by.get(n), q, goes.far.get(n));
  return v ? { out: `${stickOut(v, mm())} ${mm() ? 'mm' : 'in'}`, say: (q && q.say) || '', inches: stickOut(v, mm()) / (mm() ? 25.4 : 1) } : null;
}
const outText = (n) => { const q = outOf(n); return q ? `, at least ${q.out} out of its holder${q.say ? ` (${q.say})` : ''}` : ''; };
/** tools the open program has carbide speeds for, and of which the table doesn't say that they are */
const softTools = () => usedTools().filter((n) => !madeOf(n) && new RegExp(`^\\(T${n} [\\d.]+ CARBIDE\\b`, 'm').test((program && program.gcode) || ''));
// two changes in a row are two requests, and the older answer may come last: only the newest one counts
let loadNo = 0;
let tapped = '';             // the program that somebody asked for last
const AGAIN_MS = 400;
let holdsKnown = null;       // the program whose part, and so whose holdings, are known
async function loadProgram() {
  const no = (loadNo += 1);
  const key = progKey;
  const got = programOf(await get('/api/program?short=1'));
  if (got.result && got.result.segments.length > 50000) await nextFrame();        // (a million moves: what was touched meanwhile is answered first)
  if (no !== loadNo) return;
  const other = !program || program.title !== got.title, had = !!program, anew = had && (other || program.version !== got.version);
  // somebody opened another program, or the assistant's part is there: what was begun is over, and what of it is no program is kept
  if (begun.on && had && (other || (begun.sent && got.version !== program.version && hasCuts(got)))) { if (begun.sent) { keep.set('new.words', ''); ideaPic = null; } else if (!(drawing && drawing.busy) && !nest.working) putAside(begun.kind, begun.step); begun.end(); }
  const left = other && had && hasCuts() ? { name: program.file || program.title, place: begun.on || aside ? stoodAs && stoodAs.of === program && stoodAs : where() } : null;
  waiting.gone();
  if (left && dropped && dropped.name === left.name && dropped.set !== undefined) waiting.other(left.name, dropped.set).catch(() => {});          // (Don't save: what was set up for it and never saved goes with it)
  if (!begun.on) dropped = null;
  program = beside.now.take(got);
  if (isLoaded(nameless({ file: tapped }))) stage.another(false);          // (tapped quickly one after the other: only the last one comes into the view)
  const here = arrived = { part: false, runs: false, sides: false }, came = (what) => () => { if (here !== arrived) return; here[what] = true; price.render(); };
  if (other && had) before1.was(left && left.name, left && left.place, program.file || program.title);
  useTools(toolsOf(((program || {}).result || {}).segments));
  if (hasCuts()) keep.set('opened', JSON.stringify([program.file || program.title, ...openedBefore().filter((n) => n !== (program.file || program.title))].slice(0, 12)));
  // (who has opened something else, or changed this one, knows what the page is for)
  if (hasCuts() && (anew || (!had && openedBefore().length > 1))) welcome.done();
  heldKey = key;
  gtext.load({ title: got.title || '', gcode: got.gcode, made: got.is_dp ? 'the conversational program' : '', locked: !!state && state.prog_inhibit === 'PI1' });
  // a G-code program was opened: the text was of the one before it
  typed.refresh().catch(() => {}).then(() => { if (typing && no === loadNo && !got.is_dp && !typed.unsaved()) showLines('ngc'); });
  // (each part is read from its top; one that was just made with other sizes stays where they are typed)
  if (other && !sizes.busy) for (const q of all('.level .scroll')) q.scrollTop = 0;
  if (other) { trying = ''; if (drawing && !drawing.busy && onCard()) { if (drawing.form) leaveBuild(drawing); drawing = null; } }      // what was said of the one before
  // somebody opened another program while a drawing was read or planned: that one stays, and the planning ends
  if (other && had && drawing && ['Reading the drawing', 'Building the part', 'Making the program', 'Loading the program'].includes(drawing.busy) && !(drawing.name && isLoaded(drawing.name))) { info(`${drawing.file} was left: another program was opened`); drawing = null; }
  if (drawing && drawing.busy && drawing.name && String(got.title).replace(/\.[^.]*$/, '').toLowerCase() === drawing.name.toLowerCase()) drawing.busy = '';
  ready.anyway = false;
  part.onProgram(program.title || '');
  sections = beside.now.steps(program);
  steps = sections.flatMap((s) => s.steps);
  shown = current = null;
  if (playing) play(false);
  // (which holdings it has is known with its part, and comes into the view with them: else it would be drawn twice, and the first time not as it is, or with the holdings from before it was made again. Where another program still stands in the view the page goes on, and only the view waits: the picture of the other one stays in it so long)
  const several = holdingsIn(program.gcode).length > 0, may = () => !preview && (!begun.on || !aside || (!drawing && !nest.open));
  // (of parts tapped quickly the answer may be of the next one already, and says nothing of this one's holdings: then this one stays out of the view. The next one comes, and if not, it is asked again)
  const mine1 = program, told = (async () => {
    for (;;) {
      await part.known().catch(() => {});
      if (no !== loadNo) return;
      if (!part.title || part.title === mine1.title) break;
      await new Promise((r) => { setTimeout(r, AGAIN_MS); });
      if (no !== loadNo) return;
      part.onProgram(mine1.title);
    }
    holdsKnown = mine1;
  })();
  if (several && (!had || aside)) { const of = program; await Promise.race([told, new Promise((r) => { setTimeout(r, 1500); })]); if (program !== of || no !== loadNo) return; }
  if (may()) useProgram();
  if (other && had) { const at = before1.take(program.file || program.title); if (at) { asThen = { ...at, of: program }; seeAgain(asThen); setTimeout(() => { asThen = null; }, 8000); } }
  if (several) { const of = program, waits = holdsKnown !== program; told.then(() => { if (program === of && holdsKnown === of && !preview && !aside && (waits || wholeNow() !== drawnWhole)) { const at = asThen || stage.home ? null : stage.place; useProgram(); if (part.placed) showsPart(part.placed); if (view === 'ready') showSeat(); else if (at !== null) stage.scrubTo(stage.shown.to(at)); } }); }          // (at: somebody was quicker on the time line, which has a place for each turn now)
  renderSteps();
  const wp = block();
  const same = JSON.stringify([String(program.file || program.title).toUpperCase(), wp && wp.min, wp && wp.max]);
  if (same !== ready.key) { Object.assign(ready, { key: same, stock: false, tools: false, load: '', zero: false, zeroed: '', vises: {}, another: null, wish: 0, faced: 0 }); finder.forget(); setter.forget(); }
  finished = false;
  renderReady();
  renderDock(state);
  part.onState(state);
  renderAi();
  bringEarlier();
  checkCut();
  const of1 = program;
  part.known().then(came('part')).catch(() => {});
  const own = [sizes.load(), copies.load()].map((q) => q.catch(() => {}));
  nest.load().catch(() => {});
  measure.load().catch(() => {});
  photos.onState(state);
  own.push(tight.load().catch(() => {}));
  own.push(cuts.load().catch(() => {}));
  // (all that is on its card is there: then what was set up for it and not made yet, and what is new about this state of it)
  Promise.all(own).then(() => { if (program !== of1) return null; if (!lying || lying.asIsOf !== of1.version) renderCard(); return Promise.all([waiting.arrived(), history.arrived()]); }).catch((e) => console.warn('earlier states:', e));
  sides.load().catch(() => {});
  sides.known().then(came('sides')).catch(() => {});
  bodies.load().catch(() => {});
  runs.load().then(came('runs')).catch(() => {});
  if (jobs.any) jobs.load();           // (it may be one of today's jobs that was made again)
  if (!had) { bringBuild(); setTimeout(() => window.dispatchEvent(new Event('page-stands')), 0); }          // (online-copy/offline.js begins with its Python then)
  // nothing is there to be cut yet: a new part, or one that was open last
  if (!had && !hasCuts() && !(program.title && program.gcode) && !begun.on && !typing) begun.open();
}
function useProgram() {
  const sized = !!newSizes;
  firstOnly = false;
  newSizes = null;
  aside = blank = false;
  stage.askFace(null);
  stage.setSource(hasCuts() ? { ...program, turns: holdingsIn(program.gcode).length > 1, whole: (drawnWhole = wholeNow()), before: earlier.of === program ? earlier.cuts : null, made: fromOf(program.origin).some((k) => k !== 'gcode') } : null, { home: true, softly: true, waits: holdsKnown !== program && holdingsIn(program.gcode).length > 0 });
  const left = !!state && hasCuts() && stage.asLeft(state);          // (its last run was stopped in the middle: that is what lies in the vise)
  if (!left) stage.goHome();
  if (sized && stage.showing !== 'stock') show('stock');
  if (hasCuts() && greeting.again(program.file || program.title) && !left) stage.greet();
  if (asThen) seeAgain(asThen);          // (its holdings are known a moment later than the program)
  hudAt = -1;
  cuts.load().catch(() => {});           // (their minutes are read off the view)
  renderBands();
  showFrom();
}
/** a second side starts from the piece as its first side left it: that program's cuts, turned over with the part */
let earlier = { of: null, cuts: null, wait: null };
/** built: the part in hand is this program's, so how it was turned can be told from it */
function bringEarlier(built = false) {
  const of = program, from = of.origin || {}, own = part.own;
  if (earlier.of === of && earlier.wait) return earlier.wait;
  if (earlier.of !== of) earlier = { of, cuts: null, wait: null };
  if (!from.other_side || from.stale || !hasCuts() || !block()) return null;
  // how it was turned is kept with the program; one made before that was has to wait for its part
  const now = built && own && part.made.setups.find((s) => s.name === own.setup), first = now && setupBefore(part.made, now), turn = from.turn || (first && turnBetween(part.made, now, first));
  if (!turn) return null;
  const mine = earlier, stemmed = (name) => name.replace(/\.[^.]*$/, '').toLowerCase();
  mine.wait = (async () => {
    const file = (await get('/api/catalog')).items.find((f) => stemmed(f.name) === from.based.toLowerCase());
    const p = file ? await get('/api/catalog/preview?name=' + encodeURIComponent(file.name)) : null;
    if (earlier !== mine || program !== of || !p || !p.ok || !p.workpiece || !p.result || !p.result.segments.length) return;
    mine.cuts = { ...p, rows: turn.rows, shift: turn.shift };
    if (!preview) stage.setBefore(mine.cuts);
    if (from.left) part.again();
  })().catch((e) => { console.warn('first side:', e); });
  return mine.wait;
}
function showFrom() {
  if (begun.on) {
    $('prog-from').className = 'from pic';
    $('prog-from').hidden = false;
    $('prog-btn').title = 'The part you have begun';
    renderSaved();
    setText('prog-name', 'New part');
    small.changed();
    const url = (drawing && drawing.small) || '';
    if (url) { const i = el('img'); i.src = url; i.alt = ''; $('prog-from').replaceChildren(i); }
    return;
  }
  renderSaved();
  $('prog-from').className = 'from pic ' + (hasCuts() ? fromOf(program.origin)[0] : '');
  $('prog-from').hidden = !hasCuts();
  $('prog-btn').title = hasCuts() ? `The open project (${fromOf(program.origin).map((k) => FROM[k]).join(', ')}): saved or not, and its earlier states` : 'Open one from the library';
  {
    // (on a phone it stands in two lines: they part after a word of the name, not in the middle of one)
    const name = hasCuts() ? shownName(program.file || program.title) : 'No project', at = $('prog-name');
    if (at.textContent !== name) at.replaceChildren(...name.split(/(?<=[_-])/).flatMap((q, i) => (i ? [el('wbr'), q] : [q])));
  }
  small.changed();
}
function renderSteps() {
  const box = $('steps');
  const rows = [];
  for (const s of sections) {
    if (s.title) {
      const h = el('h3');
      const n = stage.toolOf(s.steps.flatMap((x) => x.ngc));
      if (n) { const dot = el('i'); dot.style.background = colour(n); h.append(dot); }
      h.append(s.title.charAt(0) + s.title.slice(1).toLowerCase());
      rows.push(h);
    }
    for (const st of s.steps) {
      const d = el('div', 'step' + (st.minor ? ' minor' : ''));
      const b = el('button');
      b.append(el('b', '', st.title), el('span', '', st.detail));
      b.title = [st.title, st.codes || st.detail].join('  ');
      b.onclick = () => pick(st);
      b.onpointerenter = () => stage.mark(st.ngc, true);
      b.onpointerleave = () => stage.mark((current || shown || { ngc: [] }).ngc);
      d.append(b);
      st.row = d;
      rows.push(d);
    }
  }
  if (!rows.length) rows.push(el('div', 'empty', nothing()));
  box.replaceChildren(...rows);
  const main = steps.filter((x) => !x.minor).length;
  setText('st-count', program && program.gcode ? `${main} cut${main === 1 ? '' : 's'}, ${program.gcode.trimEnd().split('\n').length} lines` : '');
  all('#lines button').find((b) => b.dataset.lines === 'dp').hidden = !typing && !(program && program.is_dp);
  if (level === 'gcode') showLines(lines);
}
// the program as text, in the place of its steps. The editor checks each line as it is typed and puts it in the program
let typing = false;
const typed = createProg2({
  toast: (m) => say(m), info,
  onSelect: (seq) => { if (typing) mark(stepOfSeq(seq), false); },
  onChange: () => { if (typing && typed.dirty()) armed = false; renderReady(); renderDock(state); },       // what is changed by hand the assistant does not correct unasked
  onKept: () => { if (!state || !isLive(state)) openText(); },
  save: () => saveProject(),
});
// the G-code as text: typed over when it is the program itself, only read when it is made from a conversational one
const gtext = createGcodeText({
  post, say: (m) => say(m), info,
  latest: () => get('/api/program'),
  onCopy: () => { if (program && !fromOf(program.origin).includes('gcode')) say('Copied text lacks the safety stops of the saved file: Print or save, G-code (.ngc)'); },
  onChange: () => { if (gtext.dirty()) armed = false; renderReady(); renderDock(state); },
  onPick(n) {
    const st = steps.find((s) => s.ngc.includes(n)), end = stage.endOf([n]);
    stage.mark(end === null && st ? st.ngc : [n], true);
    if (state && (isLive(state) || state.sim.on)) return;
    if (end !== null) stage.scrubTo(end); else if (st) stage.scrubTo(stage.endOf(st.ngc));
  },
});
const unsavedText = () => typed.unsaved() || gtext.unsaved(), dirtyText = () => typed.dirty() || gtext.dirty();
/** what 3 Program shows: 'sum' (time, tools, price and so on), 'cuts', 'dp' (the conversational lines) or 'ngc' (the G-code) */
let lines = 'sum';
function showLines(name) {
  if (name === 'dp' && !typing && !(program && program.is_dp)) name = 'ngc';
  if (typing && name !== 'dp' && !setTyping(false)) return false;
  const was = lines;
  lines = name;
  for (const b of all('#lines button')) { b.classList.toggle('on', b.dataset.lines === name); b.setAttribute('aria-pressed', b.dataset.lines === name); }
  $('sum').hidden = name !== 'sum';
  $('steps').hidden = name !== 'cuts';
  $('ng').hidden = name !== 'ngc';
  $('st-count').hidden = name !== 'cuts';
  if (name === 'dp' && !typing) setTyping(true);
  gtext.show(name === 'ngc');
  if (was === 'ngc' && name !== 'ngc') stage.mark((shown || { ngc: [] }).ngc);
  if (was !== name && name === 'ngc' && shown && shown.ngc.length) gtext.goTo(shown.ngc[0]);      // where the cuts were looked at
  return true;
}
for (const b of all('#lines button')) b.onclick = () => showLines(b.dataset.lines);
/** the conversational text, wherever the page is */
function openText() { go('gcode'); showLines('dp'); typed.focus(); }
/** the G-code, wherever the page is */
function openGcode(why) { go('gcode'); showLines('ngc'); say(why); }
/** true: there is G-code typed that is not saved, and it was said. Then no other program takes its place */
function gcodeWaits() {
  if (!gtext.unsaved()) return false;
  openGcode('The G-code has changes that are not saved: save them, or put them back');
  return true;
}
/** typed text into the program; when it can't, back to it */
async function finishText() {
  if (gcodeWaits()) return false;
  if (await typed.put()) return true;
  openText();
  return false;
}
/** the step that event number is in */
function stepOfSeq(seq) {
  const n = seq === null || !program ? -1 : (program.lines || []).findIndex((l) => { const m = String(l && l.text !== undefined ? l.text : l).match(/^\s*\/?\s*N\s*([\d.]+)/i); return !!m && Number(m[1]) === Number(seq); });
  return n < 0 ? null : steps.find((s) => s.lines.includes(n + 1)) || null;
}
/** open or close it; false: there is a line that can't stay as it is */
function setTyping(on) {
  if (!on && typing && !typed.mayLeave()) return false;
  typing = on;
  $('typed').hidden = !on;
  if (on) typed.load().catch(() => say('The program did not arrive: try again')); else if (shown) mark(null, false);
  return true;
}
function openCode(st) {
  if (st.pre || !st.ngc.length) return;
  const { rows, more } = codeUnder(st.ngc, program.gcode);
  st.pre = el('pre');
  for (const [n, text] of rows) { const d = el('div'); d.dataset.n = n; d.append(el('i', '', n), text); st.pre.append(d); }
  if (more) { const b = el('button', 'quiet', `${more} more lines`); b.onclick = () => { showLines('ngc'); gtext.goTo(st.ngc[rows.length]); }; st.pre.append(b); }
  st.row.append(st.pre);
}
function closeCode(st) { if (st.pre) { st.pre.remove(); st.pre = null; } }
// a step picked: its moves, its G-code, and the stock as it is when the step is done
function pick(st) {
  const off = shown === st;
  mark(off ? null : st, true);
  if (state && (isLive(state) || state.sim.on)) return;
  stage.uncover();
  stage.scrubTo(off ? stage.rest() : stage.endOf(st.ngc));
}
function mark(st, code) {
  if (shown === st) return;
  if (shown) { shown.row.classList.remove('sel'); closeCode(shown); }
  shown = st;
  if (st) { st.row.classList.add('sel'); if (code) openCode(st); else st.row.scrollIntoView({ block: 'nearest' }); }
  stage.mark(st ? st.ngc : []);
  follow(true);
}
function stepAtShare(share) {
  const seg = program && program.result && program.result.segments[segAtShare(stage.line, stage.shown.from(share).share).idx];
  return (seg && !preview && stepOfLine(seg.line)) || null;
}
/** the step that a line of the G-code is in. (Asked at each picture while the time line is dragged, and a long program has tens of thousands of lines) */
let linesIn = { of: null };
function stepOfLine(line) {
  if (linesIn.of !== steps) { linesIn = { of: steps, by: new Map() }; for (const s of steps) for (const n of s.ngc) if (!linesIn.by.has(n)) linesIn.by.set(n, s); }
  return linesIn.by.get(line);
}
function follow(force = false) {
  const s = state;
  const going = s && (s.sim.active || isLive(s));
  gtext.now(going && !preview ? Number(s.ngc_line) || 0 : 0);
  if (!steps.length && !force) return;
  const st = going ? steps.find((x) => (program.is_dp ? x.lines.includes(s.line) : x.ngc.includes(s.ngc_line))) || null : null;
  if (st !== current) {
    if (current) current.row.classList.remove('now');
    current = st;
    if (st) st.row.classList.add('now');
    stage.mark((st || shown || { ngc: [] }).ngc);
  } else if (!force) return;
  if (st && st.row.offsetParent) st.row.scrollIntoView({ block: 'center' });
  const i = steps.indexOf(st);
  const next = steps.slice(i + 1).find((x) => !x.minor);
  const now = $('now');
  now.replaceChildren(el('b', '', st ? st.title : 'Nothing is running'), el('p', 'dim', st ? st.detail || ' ' : program && program.title ? program.title : 'No program open'));
  if (st && next) now.append(el('p', 'dim', `Next: ${next.title}`));
}

// ------------------------------------------------------------------ Design: idea
let ai = null;
let aiBusy = false;
let seen = null;           // the number of the last turn there was when this page opened
let allTurns = false;
const STARTERS = ['A 4 by 3 aluminum plate 0.5 thick with a 1.5 inch center bore and 4 quarter inch holes on a 2.4 inch circle', 'A 3 by 2 aluminum plate 0.5 thick with a 1 inch center bore'];
const modelName = (id) => String(id).replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
const keys = createKeys({ el, pick: $('ai-model'), before: $('ai-form'), ai: () => ai, send: sendAi, say, info, name: modelName, safe: window.isSecureContext });
const talk = createTalk({ win: window, box: $('ai-text'), say, ask, redraw: () => renderAi(), safe: window.isSecureContext });
const live = createLive({ el, box: $('ai-text'), before: $('ai-text'), ask: () => get('/api/ai?live=1'), send: sendAi, go: () => sendText(), redraw: () => renderAi(), hidden: () => document.hidden, gone: () => !$('ai-text').offsetParent, place: () => (begun.on ? `new ${begun.kind}` : '') });
let wanted = null;         // {text, typed, at, url, example}: what this page asked the assistant for last
let armed = false;         // the next check may send a part back to be corrected: once for each turn of ours
let aiNo = 0, asked0 = null;       // asked0: the page of a new part was drawn with an assistant, or without
async function loadAi() { const no = (aiNo += 1); const got = await get('/api/ai'); if (no !== aiNo) return; ai = got; if (seen === null) seen = lastTurn(); renderAi(); if (ai.change_plan && ai.state === 'IDLE') plans.take(ai.change_plan).catch((e) => say(e.message)); if (ai.model_part && ai.state === 'IDLE') makeModel(ai.model_part); else if (drawing && drawing.busy === CORRECTS && ai.state === 'IDLE') dropDrawing(); }
const lastTurn = () => ((ai && ai.turns || []).at(-1) || {}).turn_index || 0;
const plain = (t) => String((t && t.user_text) || '').replace(/^\[picture\] /, '');
/** nothing is being made any more for this page: another request, Undo or another chat came */
function letGo() { wanted = null; example = null; rest = []; armed = false; }
async function sendAi(body) {
  aiBusy = true;
  renderAi();
  const r = await post('/api/ai', body);
  aiNo += 1;                                     // what was asked for before this is older
  aiBusy = false;
  if (r.ai) ai = r.ai;
  if (ai && ai.state === 'BUSY') setTimeout(() => { if (ai.state === 'BUSY') loadAi().catch(() => {}); }, 1500);          // (an answer that came at once was there before this)
  renderAi();
  if (r.over && await ask(overWords(r.over), 'Make it')) return sendAi({ ...body, go_on: true });
  if (!r.ok && !r.over) say(r.message || 'The assistant did not take that');
  return r;
}
/** what was asked; url: its picture, '' when it had one that is not here any more */
function asked1(text, url = null) {
  const d = el('div', 'you');
  if (url) { const i = el('img'); i.src = url; i.alt = 'The picture sent'; d.append(i); } else if (url === '') d.append(el('span', 'dim', 'With a picture. '));
  d.append(text);
  return d;
}
/** Make is the bright button only while there is something for the assistant to make; on a phone the rest of its box comes with a touch */
function lightMake() { $('ai-send').classList.toggle('solid', !!$('ai-text').value.trim() || !!pic || (!!ai && ai.state === 'BUSY')); }
$('ai-text').addEventListener('input', lightMake);
$('ai-form').addEventListener('focusin', () => $('ai-form').classList.add('open'));
addEventListener('pointerdown', (e) => { if (!$('ai-form').contains(e.target) && !$('ai-text').value && !pic) $('ai-form').classList.remove('open'); }, true);
function renderAi() {
  if (!ai) return;
  const busy = ai.state !== 'IDLE';
  keys.menu(ai, busy);
  live.watch(ai.state);
  $('ai-mic').textContent = ai.state === 'REC' || talk.on || live.mine ? 'Done talking' : 'Talk';
  $('ai-mic').classList.toggle('danger', ai.state === 'REC' || talk.on || !!live.mine);
  $('ai-mic').disabled = !ai.available || ai.state === 'BUSY' || /^(starts|ends)$/.test(live.mine);
  $('ai-send').textContent = ai.state === 'BUSY' ? 'Stop' : 'Make';
  const canRead = (ai.providers || []).some((p) => p.ok && p.id === ai.provider);      // an AI is chosen, not the reader of simple commands
  const last = (ai.turns || []).at(-1);
  const asksBack = !busy && !!wanted && !!last && !madeName() && /\?/.test(last.reply || '');
  const fresh = begun.kind === 'idea';
  $('ai-text').placeholder = asksBack ? 'Your answer' : innerWidth <= 760 ? (fresh ? 'Describe the part' : 'Change this part') : fresh ? (canRead ? 'A 4 by 3 aluminum plate, half an inch thick, with a hole in each corner' : STARTERS[1]) : 'Change it: two more holes, 1/4 deeper, hold it with clamps';
  $('ai-send').disabled = !ai.available || aiBusy;
  lightMake();
  // no assistant here: what works without one
  $('ai-form').classList.toggle('off', !ai.available);
  if (begun.on && !begun.kind && asked0 !== ai.available) { asked0 = ai.available; begun.render(); } else if (begun.kind === 'idea' && !begun.sent && !ai.available) { begun.open(); return; }
  const log = $('ai-log');
  const rows = [];
  const turns = ai.turns || [];
  // the last request on this page, with its corrections
  let first = turns.length - 1;
  while (first > 0 && plain(turns[first]).startsWith(FOUND)) first -= 1;
  const here = ai.state === 'BUSY' ? [] : turns.slice(Math.max(0, first)).filter((t) => (t.turn_index || 0) > (seen || 0));       // asked since this page opened; the last one only
  const older = turns.length - here.length;
  if (older && !(fresh && !begun.sent)) {
    const bar = el('div', 'extras');
    const b = el('button', 'quiet', allTurns ? 'Hide earlier messages' : `Earlier messages (${older})`);
    b.onclick = () => { allTurns = !allTurns; renderAi(); };
    bar.append(b);
    if (!busy) { const c = el('button', 'quiet', 'New chat'); c.title = 'The assistant starts without what was said before'; c.onclick = async () => { if ((await sendAi({ action: 'new_session' })).ok) { letGo(); allTurns = false; seen = 0; renderAi(); } }; bar.append(c); }
    rows.push(bar);
  }
  for (const t of fresh && !begun.sent ? [] : allTurns ? turns : here) {
    const d = el('div', 'turn');
    const said = plain(t);
    if (said.startsWith(FOUND)) d.append(el('div', 'ans dim', said.slice(FOUND.length).split('. Correct the program')[0].replace(/^ compared with the part's own model, /, 'The check found that ').replace(/^ the part /, 'The part ') + '.'));
    else if (said) d.append(asked1(said, said === t.user_text ? null : sentPics.get(t.turn_index) || ''));
    const acts = (t.actions || []).filter((a) => a && (a.tool || a.message) && !(a.tool === 'answer_operator_question' && a.ok !== false && String(t.reply || '').includes(a.message)));          // (what it answers is its reply, not a step)
    // many replies are only their actions' messages joined: those are under the steps already
    const echo = acts.length && t.reply && String(t.reply).includes(String(acts[0].message || '').slice(0, 30));
    const reply = String((t.type === 'summary' ? t.summary || t.reply : echo ? '' : t.reply) || '').replace(/\*\*/g, '');
    if (reply) d.append(el('div', 'ans', reply));
    const thought = (t.thoughts || []).join('\n\n').replace(/\*\*/g, '').trim();
    if (thought) { const b = el('details', 'thoughts'); b.append(el('summary', '', 'What it thought'), el('div', '', thought)); d.append(b); }
    if (acts.length) {
      const bad = acts.filter((a) => a.ok === false).length;
      const more = el('details');
      const list = el('ul');
      for (const a of acts) list.append(el('li', a.ok === false ? 'err' : '', a.message || a.tool));
      more.append(el('summary', '', `${acts.length} step${acts.length > 1 ? 's' : ''}${bad ? `, ${bad} failed` : ''}`), list);
      d.append(more);
      for (const a of acts) {
        const made = String(a.message || '').match(/^Built ([\w-]+) /);
        if (!made || (program && String(program.title).replace(/\.[^.]*$/, '').toLowerCase() === made[1].toLowerCase())) continue;
        const b = el('button', 'made', `Open ${shownName(made[1])}`);
        b.onclick = async () => { const f = (await get('/api/catalog')).items.find((q) => q.name.replace(/\.[^.]*$/, '').toLowerCase() === made[1].toLowerCase()); openProgram(f ? f.name : `${made[1]}.dp`); };
        d.append(b);
      }
    }
    if (t.error) d.append(el('div', 'err', t.error));
    if (t === turns.at(-1) && !busy) {
      // an example that lacks something: asking is the right answer
      if (example && example.expect === 'ask' && wanted && wanted.example && !rest.length && !t.error && asksBack && !acts.some((a) => MAKES.test(a.tool))) d.append(el('p', 'verdict ok', `Example: right to ask. ${example.missing || ''}`));
      if (ai.undo_turn && ai.undo_turn === t.turn_index) { const b = el('button', 'quiet undo', 'Undo'); b.onclick = () => { if (gcodeWaits()) return; letGo(); sendAi({ action: 'undo' }); }; d.append(b); }
    }
    if (d.childElementCount) rows.push(d);
  }
  if (ai.state === 'BUSY') {
    const d = el('div', 'turn');
    if (wanted) d.append(asked1(wanted.text, wanted.url));
    if (wanted && wanted.note) d.append(el('div', 'ans', wanted.note));
    d.append(live.row(wanted && wanted.at));
    rows.push(d);
  }
  if (fresh && !begun.sent) {
    const d = el('div', 'empty');
    d.append(el('h2', '', 'What are you making?'), el('div', '', canRead ? 'Say its shape, its sizes and the material in your own words. A picture of a sketch can go with it.' : 'No AI is chosen here, so only simple parts can be made from words: a plate with a hole or a pocket in the middle, and holes on a circle. For anything else choose an AI below, or go Back and build it from numbers.'));
    if (!canRead) for (const s of STARTERS) { const b = el('button', '', s); b.onclick = () => { $('ai-text').value = s; $('ai-text').focus(); begun.follow(); }; d.append(b); }
    rows.push(d);
  }
  if (ai.available && ai.state !== 'BUSY' && canRead && fresh && !begun.sent) { const b = el('button', 'quiet try', 'Try an example'); b.onclick = () => showView('examples'); rows.push(b); }
  const panel = log.parentElement, stood = panel.scrollTop, atEnd = panel.scrollHeight - stood - panel.clientHeight < 60, begins = busy && !renderAi.busy;
  renderAi.busy = busy;
  log.replaceChildren(...rows);
  // a new answer: the part it made is at the top, a question at the end
  if (busy && !begins && !atEnd) panel.scrollTop = stood;          // somebody has scrolled up to read
  else if (busy || (wanted && asksBack && renderAi.turns !== turns.length)) log.parentElement.scrollTop = log.parentElement.scrollHeight;
  else if (wanted && renderAi.turns !== turns.length) log.parentElement.scrollTop = 0;
  if (!busy) renderAi.turns = turns.length;
  renderDock(state);
}
// a picture with the request: chosen, pasted or dropped; made smaller here, so a phone's photo goes too
const PIC_SIDE = 1800;
let pic = null;            // {mime, data, url, name}
const sentPics = new Map();       // number of the turn -> the picture that went with it
function setPic(p) {
  pic = p;
  $('ai-pic').hidden = !p;
  if (p) { $('ai-pic').querySelector('img').src = p.url; setText('ai-pic-name', p.name); }
  begun.follow();
}
async function takePic(blob, name = 'Picture') {
  if (!blob || !/^image\//.test(blob.type)) { say('That is not a picture'); return; }
  try {
    const img = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const k = Math.min(1, PIC_SIDE / Math.max(img.width, img.height));
    const c = el('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';                                    // a see-through drawing is drawn on white
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.92);
    setPic({ mime: 'image/jpeg', data: url.slice(url.indexOf(',') + 1), url, name });
    $('ai-text').focus();
  } catch { say('That picture can\'t be read'); }
}
$('ai-add').onclick = () => $('ai-file').click();
// a picture of one's own is no example any more
const ownPic = (f, name) => { example = null; rest = []; if (f) takePic(f, name); else setPic(null); };
$('ai-file').onchange = () => { const f = $('ai-file').files[0]; $('ai-file').value = ''; if (f) ownPic(f, f.name); };
$('ai-pic-off').onclick = () => ownPic(null);
$('ai-text').addEventListener('paste', (e) => { const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => /^image\//.test(x.type)); if (f) { e.preventDefault(); ownPic(f, 'Pasted picture'); } });
document.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer ? e.dataTransfer.types : [])].includes('Files')) builderSoon(); });
for (const n of ['dragover', 'drop']) document.addEventListener(n, (e) => { if (![...(e.dataTransfer ? e.dataTransfer.types : [])].includes('Files')) return; e.preventDefault(); const f0 = e.dataTransfer.files[0]; if (n === 'drop' && nest.open && [...e.dataTransfer.files].some(isDrawing)) { nest.files([...e.dataTransfer.files].filter(isDrawing)); return; } if (n === 'drop' && openAll([...e.dataTransfer.files])) return; if (n === 'drop' && f0 && (isDrawing(f0) || /\.(dp|ngc|nc|tap|millpart)$/i.test(f0.name))) { openFile(f0); return; } if (n === 'drop' && view === 'make' && f0 && /^image\//.test(f0.type) && begun.on && begun.kind !== 'idea' && ai && ai.available) begun.is('idea'); if (n === 'drop' && view === 'make' && e.dataTransfer.files[0]) ownPic(e.dataTransfer.files[0], e.dataTransfer.files[0].name); });
$('ai-form').onsubmit = (e) => { e.preventDefault(); sendText(); };
async function sendText() {
  // (what was asked is in the box again, to be put right)
  if (ai && ai.state === 'BUSY') {
    const w = wanted, anew = begun.kind === 'idea' && begun.sent;
    if (w && !anew && !$('ai-text').value && !pic) { $('ai-text').value = w.typed || ''; if (w.pic) setPic(w.pic); lightMake(); }
    await sendAi({ action: 'cancel' });
    if (anew && begun.kind === 'idea' && begun.sent) { begun.sent = false; begun.to(1); }          // (its words and its picture come back there)
    return;
  }
  if (!ai) return;
  if (live.mine) { live.end(); return; }
  if (ai.state === 'REC') { say('Somebody is talking to the assistant on another page: wait for that, or press Done talking'); return; }
  const typed0 = $('ai-text').value.trim(), first = begun.kind === 'idea' && !begun.sent, text = first && !(example && typed0 === (example.say[0] || '')) ? wordsFor(typed0 || (pic ? 'Make this part.' : ''), begun.said, hasCuts() && (ai.providers || []).some((p) => p.ok && p.id === ai.provider)) : typed0;
  // (nothing is typed: the sizes that are changed above the box are meant, else it is the place to type)
  if (!typed0 && !pic && !begun.on) { if (typedHere().length && !$('b-main').disabled) $('b-main').click(); else $('ai-text').focus(); return; }
  if (!(typed0 || pic) || aiBusy || gcodeWaits()) return;
  talk.end();
  const image = pic && { mime: pic.mime, data: pic.data };
  // an example counts as one only when it is sent as it is
  const next = !!(wanted && wanted.example && example && rest.length && text === rest[0]);
  const mine = !!example && (next || text === (example.say[0] || ''));
  if (next) rest = rest.slice(1);
  if (!mine) { example = null; rest = []; }
  wanted = { text: text || 'Make this part', typed: typed0, pic, at: performance.now(), url: pic && pic.url, example: mine };
  fixes = 0;
  fixing = '';
  if (first) { keep.set('new.words', typed0); ideaPic = pic; sentWords = typed0; begun.sent = true; }          // (kept until the part is there)
  if ((await sendAi({ action: 'send', text, mode: 'auto', ...(image ? { image } : {}) })).ok) { $('ai-text').value = ''; setPic(null); } else if (first && begun.kind === 'idea') { begun.sent = false; begun.to(1); }
}
$('ai-text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (ai && ai.state !== 'BUSY') $('ai-form').requestSubmit(); } };
$('ai-mic').onclick = () => {
  const on = ai && ai.state === 'REC';
  if (!on && talk.takes(ai)) { talk.press(); return; }
  if (on || live.mine) live.end(); else live.start();
};

// ------------------------------------------------------------------ examples: requests whose right answer is known
let examples = null;
let example = null;        // the one in the box or being made: {part, expect, say, ...}
let rest = [];             // what it says next, once the first is made
let exKind = 'words';
async function loadExamples() {
  if (!examples) { try { examples = (await get(new URL('../examples/ask-the-assistant/examples.json', import.meta.url).href)).examples; } catch { examples = []; } }
  const list = examples.filter((x) => x.kind === exKind);
  $('ex-list').replaceChildren(...(list.length ? list.map((x) => {
    const b = el('button', 'file ex');
    if (x.image) { const i = el('img'); i.src = new URL('../examples/ask-the-assistant/' + x.image, import.meta.url).href; i.alt = ''; i.loading = 'lazy'; b.append(i); }
    const t = el('div');
    t.append(el('b', '', x.title), el('span', '', x.image ? x.say[0] || 'The picture says it all' : x.say.join(' … ')));
    b.append(t);
    b.onclick = () => useExample(x);
    return b;
  }) : [el('div', 'empty', 'No examples here')]));
  for (const b of all('#ex-kind button')) b.classList.toggle('on', b.dataset.kind === exKind);
}
for (const b of all('#ex-kind button')) b.onclick = () => { exKind = b.dataset.kind; loadExamples(); };
$('ex-close').onclick = () => showView('make');
async function useExample(x) {
  if (!begun.on && !await leaveFirst()) return;
  const typed0 = begun.kind === 'idea' ? $('ai-text').value : '', pic0 = begun.kind === 'idea' ? pic : null;
  if (!begun.is('idea') || !go('idea')) return;
  setPic(null);
  if (x.image) await takePic(await (await fetch(new URL('../examples/ask-the-assistant/' + x.image, import.meta.url))).blob(), x.title);
  $('ai-text').value = x.say[0] || '';
  example = x;
  rest = x.say.slice(1);
  begun.follow();
  $('ai-send').focus();
  if ((typed0.trim() && typed0 !== $('ai-text').value) || pic0) undoable('The example took the place of what you had written', () => { example = null; rest = []; $('ai-text').value = typed0; setPic(pic0); keep.set('new.words', typed0.trim()); begun.follow(); });
}
/** the result held against the example's own answer: a line for the card, or null */
async function measured() {
  if (!example || !wanted || !wanted.example || rest.length || !ai || ai.state !== 'IDLE' || !madeName() || madeName() !== stem(program)) return null;
  if (example.expect === 'ask') return { ok: false, text: `Example: it should have asked. ${example.missing || ''}` };
  const { measure } = await import('../examples/ask-the-assistant/measure.mjs');
  const r = measure(program, example.part);
  if (r.ok) return { ok: true, text: 'Example: this is the part that was asked for' };
  const f = r.faults[0];
  return { ok: false, text: `Example: not what was asked for. ${f.kind.charAt(0).toUpperCase() + f.kind.slice(1)}${f.by !== undefined ? ` by ${f.by}` : ''}${f.at ? ` at X${f.at[0]} Y${f.at[1]} from the left front corner` : ''}` };
}

// ------------------------------------------------------------------ Design: Python
const block = () => { const w = program && program.workpiece; return w && w.min && w.max ? w : null; };
/** what is kept with a program for the whole part (keptWhole() in part_whole_text.js): its holdings and what comes of them; null for any other, also when its text has no holdings any more */
const wholeNow = () => { const w = program && part.title === program.title ? part.whole : null; return w && holdingsIn(program.gcode).length ? w : null; };
/** the block as the part's own first side has it: a program for the whole part may begin from another one */
const rawBlock = () => { const b = block(), w = b && wholeNow(); return w && w.raw ? { ...b, min: w.raw.min, max: w.raw.max } : b; };
/** the finished part as one of its holdings has it */
const partFor = (h) => placeFor(part.made, part.whole, h);
let stationsOfNow = { p: null, w: null, list: [] };
/** the holdings of the open program with their moves (whole_view.js), whatever the view shows; [] for any other program */
const stationsNow = () => { const w = wholeNow(); if (stationsOfNow.p !== program || stationsOfNow.w !== w) stationsOfNow = { p: program, w, list: w ? stationsOf(program, w) : [] }; return stationsOfNow.list; };
/** the cutters the open program is drawn with, in inches */
const inchTools = () => Object.entries((program || {}).tool_table || {}).map(([n, d]) => ({ tool: Number(n), diameter: Number(d) || 0, comment: (tools.tools.find((t) => t.tool === Number(n)) || {}).comment || '', profile: (program.tool_profiles || {})[n] || {} }));
const showsPart = (placed) => stage.setPart(placed, placed && placed === part.placed && wholeNow() ? partFor : null);
/** Makes the program for a part: for all of its sides when that takes more than one holding. Programs that were made one for each side stay so */
async function planFor(r, o, far, live) {
  // (a program of another side, from before there was one for all of them, stays that; its first side becomes the whole part)
  const old = program && (program.origin || {}).other_side;
  if (o.piece || o.setup && o.setup !== r.setups[0].name || (old && (!drawing || drawing.name))) return makeAway(r, o, far, live);
  // (with choices for its cuts the same side stays first: they are named by it)
  const w = wholeNow(), taken = w && w.ways.find((q) => q.taken), begin = o.begin || (taken && Object.keys(o.over || {}).length && taken.id) || '';
  const own = { ...o, ...(begin ? { begin } : {}) }, best = await bestAway(r, own, toolMoney.byCost && !o.way ? toolMoney.ways(o.material) : null, far, live);
  if (best) madeJust(r, own, best);
  return best;
}
/** in the view the piece as it goes in for the next start: the raw block, or as the holding finds it at which that begins */
function showSeat() { const q = turnNow(state, null, 'next'); stage.scrubTo(stage.stations.length ? stage.startOf(q ? q.k : 0) : 0, true); }          // (the block as it is clamped, nothing cut yet)
/** what lies in the vise for the next start, in that holding's own program */
const seatBlock = () => { const b = block(), q = view === 'ready' ? turnNow(state, wholeNow(), 'next') : null; return b && q && q.h ? { ...b, min: q.h.box.min, max: q.h.box.max } : b; };
/** for the other side of a part that was sawn out of its plate: the finished part, {min, max}. Its block says only what can be left on it */
const sawn = () => (part.title === (program || {}).title && part.camKnown && part.cam.sawn) || null;
const part = createPart({
  waits: () => gcodeWaits(),
  onPython: () => restNow(),
  toast: say,
  info,
  canCompare: stage.canCompare,
  stockBox: block,
  workpiece: () => { const w = block(); return w && { min: w.min, max: w.max, estimated: !!w.estimated }; },
  onPart(placed, fresh) {
    if (aside) return;
    showsPart(placed);
    if (!placed && stage.showing !== 'stock') show('stock');
    else if (fresh && level === 'python' && !checking) show('part');
    if (placed && !checking) checkCut();
    if (placed) small.changed();
  },
  onShow: show,
  onSaved: () => { small.changed(); sizes.load(); copies.load(); cuts.load(); measure.load(); tight.load(); },
  piece: (which) => (which === 'first' || (verdict && verdict.leaves) ? stage.piece(which === 'first') : null),
  // the first part of a day loads its Python, which can take a while on a busy computer
  onStatus(now) {
    engineSays = now ? `${now[0]}${now[1] < 1 ? `, ${Math.round(now[1] * 100)} %` : ''}` : '';
    if (trying || (checking && !sizes.busy)) renderCard(); else renderDoing();
    if (blank) renderHud();
  },
});

// ------------------------------------------------------------------ where a program comes from
const FROM = { prompt: 'Prompt', step: 'STEP', dxf: 'DXF', svg: 'SVG', built: 'Built here', plate: 'One plate', python: 'Python', gcode: 'G-code only' };
const FROM_IS = { prompt: 'The assistant made it from words or a picture', step: 'Its part is a STEP file', dxf: 'Its part is made from a flat drawing', svg: 'Its part is made from a drawing of a drawing program', built: 'Its part was put together on this page', plate: 'Several parts that are cut out of one plate', python: 'Its part is a build123d script', gcode: 'There is no part behind it: nothing to compare the cut with' };
const fromOf = (origin) => (origin && origin.from && origin.from.length ? origin.from : ['gcode']);
const fromChips = (origin) => fromOf(origin).map((k) => { const c = el('span', 'from ' + k, FROM[k]); c.title = FROM_IS[k]; return c; });
/** the program it was made from; not itself, after its own sizes were changed */
const basedOn = (origin, f) => (origin.based && origin.based.toLowerCase() !== String((f && (f.file || f.title || f.name)) || '').replace(/\.[^.]*$/, '').toLowerCase() ? origin.based : '');
/** the card's line: the colour, and the words, the picture or the file it began with */
/** what it is, or was made from, in words */
function originSaid(origin) {
  return (origin.other_side ? sideSaid(origin) : origin.step || origin.dxf || origin.svg) || (basedOn(origin, program) ? `Made from ${shownName(origin.based)}` : '') || (origin.prompt ? `\u201c${origin.prompt.length > 140 ? origin.prompt.slice(0, 140).trimEnd() + '\u2026' : origin.prompt}\u201d` : origin.title || '');
}
function sourceRow(origin) {
  const row = el('p', 'src');
  row.append(...fromChips(origin));
  const said = originSaid(origin);
  if (said) row.append(el('span', 'said', said));
  return row;
}

// ------------------------------------------------------------------ a new part: what there is to begin from, and its three steps (new_part.js)
let typed1 = { words: '', pic: null };       // what was typed for the open part, while a new one is begun
let sentWords = '';                          // what the assistant got last for a new part: it is there again when somebody goes back to change it
let ideaPic = null;                          // the picture that goes with the words of a new part that was left
let begunLeft = [];                          // drawings and Python that were begun and left, the last one first: [{d, kind, step}]
const openedBefore = () => { try { const l = JSON.parse(keep.get('opened', '[]')); return Array.isArray(l) ? l : []; } catch { return []; } };
const pythonFirst = (units) => `length, width, height = ${units === 'mm' ? '100, 75, 12' : '4, 3, 0.5'}\nhole = ${units === 'mm' ? 25 : 1}\n\npart = Box(length, width, height) - Cylinder(hole / 2, height)\n`;
/** Python for a new part, with what goes before and after it */
const pythonHere = (d, origin) => `from build123d import *\nfrom mill import *\n\nunits("${d.units}")\n${d.python.trim()}\n\nsetup("top", origin=${Array.isArray(origin) ? `(${origin.map((v) => +v.toFixed(5)).join(', ')})` : `"${origin}"`})\n`;
/** what is on the card or in the box of a new part goes aside, to be taken up again */
function putAside(kind, step) {
  if (kind === 'idea') { keep.set('new.words', $('ai-text').value.trim()); ideaPic = pic; }
  if (drawing && !drawing.name && !drawing.model && !drawing.compare) { if (drawing.form) leaveBuild(drawing); else if (drawing.raw || drawing.plate || drawing.python !== undefined) begunLeft = [{ d: { ...drawing, busy: '', errors: [], on: null, asks: true }, kind, step }, ...begunLeft.filter((q) => q.d.file !== drawing.file)].slice(0, 3); }
  if (nest.open) nest.away();
  drawing = null;
}
const begun = createNewPart({
  el, box: $('new'), bar: $('begin'), foot: $('begin-foot'), more: $('begin-in'), main: $('main'), has: () => hasCuts(), was: () => ({ name: shownName(program.file || program.title), pic: stoodPic }), library: () => showView('programs'), assistant: () => !ai || !!ai.available, picture: (tile, f) => small.row(tile, f), open: (name) => openProgram(name),
  may() {
    if (state && (isLive(state) || state.sim.active)) { say('A program is running: begin a new part when it has ended'); return false; }
    if (sizes.busy || (nest.working && !begun.on)) { say('The part is being made: begin a new one when that is done'); return false; }
    return !gcodeWaits() && !(typing && !setTyping(false));
  },
  begins(kind) {
    builderSoon();
    if (begun.on) { if (kind !== 'plate' || !nest.open) putAside(begun.kind, begun.step); } else {
      typed1 = { words: $('ai-text').value, pic };
      if (playing) play(false);
      if (!$('here').hidden) here.close();
      waiting.hold();
      stoodLevel = level;
      stoodAs = null;
      // (it was played, or stands somewhere in its program: the finished part stays behind, without the cutter and its holder. On the way back it is there as it was)
      if (!preview && hasCuts() && !stage.busy && !stage.home) { stoodAs = where(); mark(null, false); stage.goHome(); }
      { const i = $('prog-from').querySelector('img'); stoodPic = i ? i.src : ''; }
      if (preview) aside = true;          // (another one is in the view)
      preview = null;
      drawing = null;
    }
    $('ai-text').value = '';
    setPic(null);
    letGo();
    // the part that is open stays in the view, until the new one has something of its own to show (newInView())
    blank = firstOnly = false;
    stage.askFace(null);
    if (hasCuts()) { if (aside) oldInView(); return; }
    aside = true; verdict = null; checking = false;
    stage.setSource(null);
    renderBands();
    setText('tl-time', '');
    if (stage.showing !== 'stock') show('stock');
  },
  ends(back, was) {
    if (back) { if (was.kind === 'idea' && was.sent) { if (ai && ai.state === 'BUSY') sendAi({ action: 'cancel' }); } else putAside(was.kind, was.step); letGo(); }
    $('ai-text').value = typed1.words;
    setPic(typed1.pic);
    typed1 = { words: '', pic: null };
    top.grey(false);
    if (level === 'new') { level = 'idea'; if (view === 'make') showLevel('idea'); }
    if (!back) return;
    drawing = null;
    if (aside || !hasCuts()) oldInView(); else { showFrom(); if (stoodAs) seeAgain(stoodAs); }
    renderCard(); cuts.render(); sizes.render(); underPlate();
    waiting.let();
    dropped = null;
    if (stoodLevel && stoodLevel !== 'new') level = stoodLevel;
    showView('make');
    renderHud();
  },
  moved() {
    browserBack.tell();
    if (note && note.kind === 'warn') { note = null; renderStatus(); }          // (it was about the step before)
    top.grey(true);
    if (view !== 'make' || level !== levelFor(level)) showView('make');
    showFrom();
    underPlate();
    if (begun.kind !== 'idea') sentWords = ''; else if (!begun.sent && sentWords && !$('ai-text').value) { $('ai-text').value = sentWords; sentWords = ''; if (ideaPic) setPic(ideaPic); }
    if (begun.step === 2) proposeHold(drawing);
    clamps.show();
    renderAi();
    renderDock(state);
    renderHud();
  },
  left() {
    const out = [];
    for (const q of keptParts()) out.push({ words: q.name, go: () => openKept(q) });
    for (const q of begunLeft) out.push({ words: q.d.python !== undefined ? 'your Python' : q.d.file, go() { const { d, kind, step } = q; if (!begun.is(kind)) return; begunLeft = begunLeft.filter((o) => o !== q); drawing = d; sayDrawing(d, ''); if (d.raw && !d.plate) showLying(d); else showForm(d, 0); begun.to(step); } });
    if (keep.get('new.python', '') && !begunLeft.some((q) => q.d.python !== undefined)) out.push({ words: 'your Python', go: () => openPython() });          // (the page was opened anew)
    if (draft.any) { const soon = waitBuild(); if (soon) soon.then(() => begun.render(), () => {}); else { const old = draft.load(); if (old && !old.d.name && isBegun(old.d)) out.push({ words: `the part you were building${old.d.file === 'Plate' ? '' : `, ${old.d.file}`}`, go: () => openBuild() }); } }
    const words = keep.get('new.words', '');
    if ((words || ideaPic) && ai && ai.available) out.push({ words: words ? `\u201c${words.length > 60 ? `${words.slice(0, 60).trimEnd()}\u2026` : words}\u201d` : 'your picture', go() { const p = ideaPic; if (!begun.is('idea')) return; $('ai-text').value = words; if (p) setPic(p); begun.follow(); $('ai-text').focus(); } });
    if (nest.waits) out.push({ words: `the plate with ${nest.waits} part${nest.waits > 1 ? 's' : ''}`, go() { if (begun.is('plate')) nest.start([], true); } });
    return out;
  },
  files: async () => (await get('/api/catalog')).items, recent: (files) => openedBefore().map((n) => files.find((f) => f.name === n)).filter(Boolean),
  async copy(name, as) {
    const r = await get(`/api/catalog/pack?name=${encodeURIComponent(name)}`).catch((e) => ({ ok: false, message: e.message }));
    if (!r.ok) return r.message || 'It could not be read';
    const got = await post('/api/catalog', { action: 'add_pack', text: renamed(r.file, as) });
    if (!got.ok) return got.message || 'It was not copied';
    await openProgram(got.name);
    if (!begun.on) info(`${as} is your copy. Change it here, then make it`);
    return '';
  },
  way(id) {
    if (id === 'file') pickStep(openDrawing); else if (id === 'program') $('cat-file').click(); else if (id === 'block') openBuild(); else if (id === 'photo') { openBuild(); const box = $('card').querySelector('.build'); if (box) box.photo.begin(); } else if (id === 'python') openPython();
    else if (id === 'plate') { if (begun.is('plate')) nest.start([], true); } else if (id === 'idea' && begun.is('idea')) $('ai-text').focus();
  },
  ready() {
    if (begun.kind === 'idea') return !!ai && !!ai.available && !!($('ai-text').value.trim() || pic);          // (just after the page has opened nobody knows yet whether there is an assistant)
    if (begun.kind === 'plate') return nest.open && nest.filled;
    const d = drawing;
    return !!d && !d.busy && (!!d.form || !!d.plate || (d.python !== undefined ? !!d.python.trim() : !!d.raw));
  },
  goesOn(step) {
    const l = nest.open ? nest.lacks : null;
    if (l && l.step < step) { begun.to(l.step, true); nest.tell(l); return false; }
    const d = nest.open ? null : drawing, stop = begun.kind === 'block' && d ? stopping(d) : null;
    if (stop && (stop.i >= 0 || stop.key)) { say(stop.text); const box = $('card').querySelector('.build'); if (box) box.show(stop); return false; }
    if (d && d.plate && lacking(d).length) { sayDrawing(d, '', lacking(d)); askFirst(); return false; }
    // (Python that can't be read is put right where it is typed)
    if (d && d.python !== undefined && d.wrong) { begun.to(1); say(d.wrong); const t = $('card').querySelector('textarea.py'); if (t) t.focus(); return false; }
    if (d && d.errors.length && begun.step === 1) sayDrawing(d, '');
    return true;
  },
  busy: () => !!(drawing && drawing.busy) || !!nest.working || (begun.sent && !!ai && ai.state === 'BUSY'),
  make() {
    // (Don't save was said of the text of the open program: it goes back to what is in its file now, not before)
    if (program && program.unsaved === 'text' && !program.givenUp) { const p = program; p.givenUp = true; post('/api/catalog', { action: 'load', name: p.file || p.title }).then(() => this.make(), (e) => say(e.message)); return; }
    if (begun.kind === 'idea') { sendText(); return; }
    if (nest.open) { if (nest.busy || !this.goesOn(4)) return; begun.to(3, true); nest.main.act(); return; }
    const d = drawing;
    if (!d || d.busy) return;
    if (d.python !== undefined && !this.goesOn(4)) return;
    if (d.form) makeBuilt(d); else if (d.plate) makeFlat(d); else cutDrawing(d);
  },
  last() {
    if (nest.open) return nest.says;
    const d = drawing;
    if (begun.kind === 'idea') { const t = $('ai-text').value.trim(), { material, block: b, held } = begun.said; return [t ? `\u201c${t}\u201d` : 'What the picture shows', [material && `Material: ${material}.`, b && `Block: ${b}.`, held && `Held ${held}.`].filter(Boolean).join(' '), 'The assistant makes the part and its program, and the cut is checked against the part.'].filter(Boolean); }
    if (!d) return [];
    const b = boxOf(d), u = drawingUnit(d), own = b && b.max.map((v, i) => v - b.min[i]), say1 = (list) => list.map((v) => +Number(v).toFixed(u === 'mm' ? 2 : 3)).join(' \u00d7 '), what = d.form ? 'Built from numbers' : d.python !== undefined ? 'From your Python' : d.file;
    const typed0 = own && d.size.map((x, i) => typedLength(x) || own[i]), same = own && typed0.every((v, i) => Math.abs(v - own[i]) < 1e-6);
    const known = own && own.every(Number.isFinite);
    return [known ? `${say1(own)} ${u}` : what, `${known ? `${what}. ` : ''}${same || !own ? 'Its block is as big as the part' : `Out of a block of ${say1(typed0)} ${u}`}, ${wordOf(d.material)}. ${d.clamps ? 'Held with clamps.' : d.grip ? `Held in a vise, gripped ${d.grip} ${u}.` : 'Held in a vise, or on a board if the cutter would run into the jaws.'}`];
  },
  name(set) {
    const d = drawing;
    if (begun.kind === 'plate') { if (set !== undefined) nest.called = set; return { value: nest.called, hint: 'PLATE' }; }
    if (!d) return null;
    if (set !== undefined) { if (d.form) { d.file = set.trim() || 'Plate'; keepDraft(d); } else d.called = set.trim(); }
    return { value: d.form ? (d.file === 'Plate' ? '' : d.file) : d.called || '', hint: d.form ? 'PLATE' : d.python !== undefined ? 'PART' : nameFor(d.file, '', d.out || kindNow()) };
  },
});
$('main').addEventListener('input', () => { if (begun.on && begun.kind === 'idea' && !begun.sent) keep.set('new.words', $('ai-text').value.trim()); if (begun.on) setTimeout(() => { begun.follow(); mainButton.render(); }); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !begun.on || view !== 'make' || run.on || !$('sheet').hidden || !$('ask').hidden || !$('menu').hidden || !$('here').hidden || ($('help') && !$('help').hidden) || report.shown || begun.sent || (drawing && drawing.busy) || nest.working) return;
  e.preventDefault();
  begun.back();
});
/** its small picture in the button at the top, as soon as there is one */
async function pictured(d) {
  if (!begun.on || d !== drawing || !d.raw || d.smallOf === `${d.rawBy} ${d.up} ${d.turn}`) return;
  d.smallOf = `${d.rawBy} ${d.up} ${d.turn}`;
  const url = await pictureOf(turnedPart(d.raw, d.up, d.turn)).catch(() => '');
  if (url && begun.on && d === drawing) { d.small = url; showFrom(); }
}
/** how a new part is held, as the planner proposes it, before anybody says something else: clamps and a bigger block where no vise holds it */
const holdOf = (d) => `${d.rawBy} ${d.up} ${d.turn}`;
/** what was proposed for another shape of it goes away again */
function oldHold(d) {
  if (!d.whyHeld || d.heldSaid || d.holdFor === holdOf(d) || (d.way === 'own' && String(d.size) !== d.holdSize)) return;
  Object.assign(d, { whyHeld: '', clamps: null, size: ['', '', ''], way: 'part' });
}
async function proposeHold(d) {
  if (!d || d.name || d.busy || d.model || (d.plate && lacking(d).length) || (d.form && stopping(d) && !d.raw)) return;
  try {
    await lookAt(d);
    if (d !== drawing || begun.step !== 2) return;
    const was = d.whyHeld;
    oldHold(d);
    if (d.holdFor !== holdOf(d)) {
      const lying1 = turnedPart(d.raw, d.up, d.turn), q = await proposed(d, lying1, { open: (viseCtx.vise() || {}).open, alone: () => needAway(lying1, ['+Z'], {}, () => d === drawing).then((r) => !r.sides.length) });
      if (d !== drawing) return;
      d.holdFor = holdOf(d);
      if (q) { clamps.choose(d, true); Object.assign(d, { size: q.size.map(String), way: 'own', whyHeld: q.words, holdSize: String(q.size.map(String)) }); }
    }
    if (d.whyHeld !== was && !(document.activeElement && $('card').contains(document.activeElement))) lieAnew();
    clamps.show();
  } catch { /* it is said when it is made */ }
}
// (a long planning needs the memory that Python holds)
whenLong(() => part.rest());
/** what builds a part comes now. sure: it will be needed; else somebody has begun a new part, and may still choose something else: not over a slow or a counted line */
function builderSoon(sure = false) { if (!(state && isLive(state))) part.warm(sure || goodLine() !== false); }
/** Python for a new part: typed on its card, and seen in the view */
function openPython(own = null) {
  if (!begun.is('python')) return;
  builderSoon(true);
  const units = own ? own.units : unitNow() === 'mm' ? 'mm' : 'inch';
  drawing = { python: own ? own.python : keep.get('new.python', '') || pythonFirst(units), file: own ? own.file : 'Part', ...(own ? { given: true, called: own.file } : {}), bytes: null, units, up: '+Z', turn: 0, by: '1', size: ['', '', ''], material: 'aluminum', name: '', own: true, busy: '', errors: [], asks: true };
  sayDrawing(drawing, '');
  showForm(drawing, 0);
}
/** the plate that a flat part is bolted down on, as a part of its own (bolted.js). given: nobody has typed it: what is kept of somebody's own Python stays */
async function plateFor(h) {
  if (!begun.on && !await leaveFirst()) return;
  const vise = (tools.machine || {}).vise || {};
  openPython({ ...plateScript(h.how.bolt, { name: nameless(program), slots: vise.slots || 0 }), file: `${nameless(program)}-plate`.toUpperCase().replace(/[^A-Z0-9_-]/g, '_') });
}
function pythonRows(d) {
  const t = el('textarea', 'py'), oops = el('p', 'verdict bad'), unit = el('p', 'dim', `Sizes are in ${d.units === 'mm' ? 'millimetres' : 'inches'}. The part is called "part", and its top looks up. This is build123d.`);
  Object.assign(t, { value: d.python, spellcheck: false, autocomplete: 'off' });
  t.setAttribute('aria-label', 'The part in Python');
  oops.hidden = true;
  d.oops = (why) => { d.wrong = why; oops.textContent = why; oops.hidden = !why; };
  t.oninput = () => { d.python = t.value; d.raw = null; d.wrong = ''; if (!d.given) keep.set('new.python', t.value); showForm(d, 900); };
  t.onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); t.setRangeText('    ', t.selectionStart, t.selectionEnd, 'end'); t.oninput(); } };
  for (const q of [t, oops, unit]) q.classList.add('at-first');
  return [unit, t, oops];
}

// ------------------------------------------------------------------ a STEP file or a DXF or SVG drawing: the design comes from a CAD program
// A STEP file is read like a part's Python (step() in mill.py), so setups, zero, checking and cutting are the same for both. A
// DXF or SVG drawing is flat: how thick and how deep is asked (next_dxf.js), then its part is written as Python and goes the same way.
let drawing = null;        // {file, bytes, units, raw: the part as drawn, up, turn, size: [text x3], material, name, busy, errors}, of a flat drawing also {doc, plate, asked, asks: not made yet}, of one built here {form, asks} and no bytes
/** something is on the card that is no program yet */
const onCard = () => begun.on || nest.open || (!!drawing && !!(drawing.busy || drawing.errors.length || drawing.asks));
const isDrawn = (origin) => !!origin && !!(origin.step || origin.dxf || origin.svg || origin.built || fromOf(origin).includes('plate'));
const DATA = (bytes) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([bytes])); });
const isStep = (f) => /\.(step|stp)$/i.test(f.name), isFlat = (f) => /\.(dxf|dwg|svgz?)$/i.test(f.name), flatKind = (f) => (/\.svgz?$/i.test(f.name) ? 'svg' : 'dxf'), isDrawing = (f) => isStep(f) || isFlat(f);
const nextFrame = () => new Promise((r) => { setTimeout(r, 40); });
/** how new programs are written: 'ngc' as G-code, 'dp' as the control's events */
/** what new programs are where nobody chose for the part: said once for this machine, in the menu */
const kindNow = () => ((tools.machine || {}).kind === 'dp' ? 'dp' : 'ngc');
const drawingUnit = (d) => (d.units === 'mm' ? 'mm' : 'in');
async function readDrawing(f) {
  if (!isDrawing(f)) { say('That is not a STEP file (.step or .stp) or a drawing (.dxf or .svg)'); return null; }
  if (state && isLive(state)) { say('A program is running: bring the drawing in when it has ended'); return null; }
  if (sizes.busy) { say('The part is being made with its new sizes: bring the drawing in when that is done'); return null; }
  const bytes = await f.arrayBuffer();
  const asked = { file: f.name, bytes, up: '+Z', turn: 0, by: '1', size: ['', '', ''], material: 'aluminum', name: '', own: true, busy: '', errors: [] };
  if (isFlat(f)) try { return { ...asked, ...await readDxf(bytes), asks: true }; } catch (e) { return { ...asked, units: 'inch', errors: [e.message] }; }
  builderSoon(true);
  const text = new TextDecoder('latin1').decode(bytes);
  if (!text.slice(0, 2000).includes('ISO-10303-21')) { say(`${f.name} is not a STEP file`); return null; }
  return { ...asked, units: stepUnits(text) };
}
/** what the person should know about a program made from a drawing; kept with it */
const notesOn = (r, made) => [...r.notes.filter((x) => /bodies/.test(x) && !r.bodies).map((x) => x.replace(/ step\(body=2\).*/, '')), ...made.warnings].slice(0, 10);
const sayDrawing = (d, busy, errors = []) => { d.busy = busy; d.errors = errors; d.far = null;
  // (a new part goes to the step where it is made, or where something has to be put right)
  if (begun.on && d === drawing && !d.compare) { if (/^(Making|Loading) /.test(busy)) begun.to(3, true); else if (errors.length && begun.step === 3) begun.to((d.plate && lacking(d).length) || (d.python !== undefined && !d.raw) ? 1 : errors.some((x) => /size of the block|clamps|machine reaches|vise/.test(x)) ? 2 : 3); }
  renderCard(); cuts.render(); sizes.render(); renderDock(state); };
/** how far the planning is, on the card: farther()'s */
const howFar = (d) => (share, words, more, count) => {
  if (d !== drawing || !d.busy) return;
  if (more && more.first) showFirst(d, more.first);
  d.far = farther(d.far, share, words, count);
  renderDoing();
};
/** the first holding of a part as it is planned, while the others are still worked on. (Not where the part with its new sizes is in the view: that is more than a block half cut) */
function showFirst(d, { segments, block: b, tools: table, profiles }) {
  if (newSizes || (!aside && !begun.on) || view !== 'make' || playing || !segments.length || (state && (state.sim.active || isLive(state)))) return;
  newInView();
  blank = false;
  firstOnly = true;
  stage.setSource({ title: d.file, preview: true, result: { segments, bounds: b }, workpiece: { ...b, edges: [] }, tool_table: table, tool_profiles: profiles, tool_changes: [] }, { softly: true });
  renderBands();
  show('stock');
}
let firstOnly = false;
/** the Python of a part that needs no file: a flat drawing's, or one built here; '' of a STEP file's */
const writtenFor = (d, origin) => (d.python !== undefined ? pythonHere(d, origin) : d.form ? pythonOf(d, origin) : d.plate ? dressed(scriptOf(d, origin), d) : '');
async function lookAt(d) {        // the part as drawn, once
  const own = writtenFor(d, 'corner'), by = own || `${d.by} ${d.body || 1}`;
  if (!d.raw || d.rawBy !== by) {
    const r = await part.apart(own || stepScript({ name: d.file, units: d.units, size: d.by, body: d.body || 1, origin: 'model' }), own ? null : d.bytes, () => d === drawing || d.compare || d === readBack.d);
    if (r.error) throw new Error(r.error);
    Object.assign(d, { raw: r, rawBy: by });
  }
  return d.raw;
}
/** The part of the open program with other sizes is in the view as soon as it is built: planning its program takes many times as long. {of: the program, was: where the view stood}; null: it is not there */
let newSizes = null;
function showNew(made, setup) {
  if (!made) {                          // nothing came of it: the program is there again as it was
    const n = newSizes;
    newSizes = null;
    if (!n || !aside || n.of !== program) return;
    showsPart(part.placed);
    useProgram();
    seeAgain(n.was);
    if (!verdict && !checking) checkCut();
    return;
  }
  if (aside || preview || begun.on || view !== 'make' || playing || drawing || !hasCuts() || stage.busy) return;
  newSizes = { of: program, was: where() };
  if (checking) { checkNo += 1; checking = false; }
  aside = true;
  const placed = placePart(made, setup, 'inch'), b = placed.bounds;
  stage.setSource({ title: program.title, preview: true, result: { segments: [], bounds: b }, workpiece: { min: b.min, max: b.max, edges: [] }, tool_table: {}, tool_changes: [] }, { fit: false, softly: true });
  stage.setPart(placed);
  renderBands();
  show('part');
}
/** the view shows a part that is not the loaded program's: nothing is checked against that */
let aside = false;
/** the open part stays in the view, dimmed, while a new one is begun, until that has something of its own to show; on the way back it is there again as it was: the place on the time line, the finished part or the cut, the section */
let asThen = null, stoodAs = null, stoodLevel = '', stoodPic = '';
const where = () => ({ of: program, at: stage.place, showing: stage.showing });
const behindNew = () => begun.on && !aside && !preview && hasCuts();
function newInView() {
  if (begun.on && !aside && hasCuts()) { stoodAs ||= where(); if (checking) { checkNo += 1; checking = false; verdict = null; } }
  aside = true;
}
function seeAgain(was) {
  if (!was || was.of !== program) return;
  if (!stage.busy) stage.scrubTo(was.at);
  if (stage.showing !== was.showing) show(was.showing);
}
function oldInView() {
  showsPart(part.placed);
  useProgram();
  if (!verdict && !checking) checkCut();
  if (stoodAs) seeAgain(stoodAs); else if (stage.showing !== 'stock') show('stock');
}
/** a part's plain block in the view, until what builds the part is loaded: never another part beside its form */
let blank = false;
function showBlank(d) {
  const size = plateSize(d);
  if (!size || d.raw || view !== 'make' || (state && (state.sim.active || isLive(state)))) return;
  const k = d.units === 'mm' ? 1 / 25.4 : 1, [x, y, z] = size.map((v) => v * k), lines = linesInBlock(d).map((l) => l.map((v) => v * k)), b = { min: [0, 0, -z], max: [x, y, 0] };
  const fit = !blank;
  newInView();
  blank = true;
  stage.setSource({ title: d.file, preview: true, result: { segments: [], bounds: b }, workpiece: { ...b, edges: lines, clear: 'bare' }, tool_table: {}, tool_changes: [] }, { fit });
  renderBands();
  show('stock');
}
/** a drawing's part in the view as it is to lie, without any cuts */
let lyingIn = '';          // the block that is in the view with it
/** the block of a new part as it is said so far, where that is bigger than the part: {origin, block}, or null */
function blockSaid(d) {
  const size = sizesOf(d), a = size && size.every((v) => v > 0) ? blockAround(turnedBounds(d.raw.bounds, d.up, d.turn), size, d.units, underPart(d.grip, d.units)) : null;
  return a && a.block ? a : null;
}
/** the new part whose block and clamps are asked about, with its block in the view as it is said now; null: there is none */
function freshBlock() {
  const d = begun.on && begun.kind !== 'plate' && begun.step > 1 && view === 'make' && drawing;
  if (!d || !d.raw || d.name || d.busy || d.model || isLive(state) || state.sim.active) return null;
  const own = blockSaid(d);
  if ((own ? JSON.stringify(own) : '') !== lyingIn || !stage.previewing) showLying(d);
  return d;
}
/** its edges, for the block that is seen through where the part is not drawn as a body */
const linesOfPart = ({ edges }) => Array.from({ length: Math.min(20000, Math.floor(edges.length / 6)) }, (_v, i) => Array.from(edges.subarray(6 * i, 6 * i + 6)));
function showLying(d, fit = true) {
  firstOnly = false;
  newInView();
  blank = false;
  const own = begun.on && !d.name ? blockSaid(d) : null, placed = placePart(turnedPart(d.raw, d.up, d.turn), { name: 'top', face: '+Z', origin: own ? own.origin : 'corner' }, 'inch'), b = own ? own.block : placed.bounds;
  lyingIn = own ? JSON.stringify(own) : '';
  stage.setSource({ title: d.file, preview: true, result: { segments: [], bounds: b }, workpiece: { min: b.min, max: b.max, edges: linesOfPart(placed), clear: own ? 'around' : 'bare' }, tool_table: {}, tool_changes: [] }, { fit });
  stage.setPart(placed);
  renderBands();
  show('part');
  pictured(d);
}
/** a new part from a drawing, step by step; how: {body, material}: one of several, each made at once */
async function openDrawing(f, how = null) {
  if (!how && !begun.on && !await leaveFirst()) return null;
  const d = await readDrawing(f);
  if (!d) return null;
  Object.assign(d, how || {});
  if (!how && !begun.is('file')) return null;
  begun.to(1);
  if (!go('idea') || gcodeWaits()) return null;       // there is text to finish first
  letGo();
  showView('make');
  drawing = d;
  if (isFlat(f)) {
    builderSoon(true);                           // while somebody reads and types
    sayDrawing(d, '', d.errors);
    askFirst();
    showForm(d, 0);
    return d;
  }
  sayDrawing(d, 'Reading the drawing');
  try {
    const best = (await sidesAway(await lookAt(d)))[0];
    Object.assign(d, { up: best.up, turn: best.turn });
  } catch (e) { if (d === drawing) sayDrawing(d, '', [e.message]); return d; }
  if (d !== drawing) return d;
  if (!how) d.asks = true;
  if (!(state && (state.sim.active || isLive(state)))) showLying(d);          // something to look at while its program is planned
  if (!how) { sayDrawing(d, ''); return d; }
  await cutDrawing(d);
  return d;
}
/** several drawings one after the other, each with a program of its own: files, or the parts in one. jobs: [{file, called, how: what openDrawing() takes}] */
let several = null;
const isLoaded = (name) => String((program || {}).file || (program || {}).title).replace(/\.[^.]*$/, '').toLowerCase() === name.toLowerCase();
async function openSeveral(jobs) {
  if (several || !jobs.length || !await leaveFirst()) return;
  if (begun.on) begun.end(true);
  const r = several = { jobs, at: 0, made: [], wrong: [], stop: false };
  for (; r.at < jobs.length && !r.stop; r.at += 1) {
    const j = jobs[r.at], d = await openDrawing(j.file, j.how || {}).catch((e) => ({ errors: [e.message] }));
    if (!d) break;
    if (d.errors.length) { r.wrong.push(`${j.called}: ${d.errors[0]}`); continue; }
    if (!d.name) break;                          // somebody stopped it, or opened something else
    r.made.push(d.name);
    // the next one only when this one has arrived
    for (let i = 0; i < 250 && (d.busy || !isLoaded(d.name)); i++) await new Promise((ok) => { setTimeout(ok, 100); });
    if (!isLoaded(d.name)) break;                // somebody opened another program meanwhile: that one stays
  }
  several = null;
  renderCard();
  const made = r.made.length ? `${r.made.length} program${r.made.length > 1 ? 's' : ''} made: ${r.made.join(', ')}` : '';
  if (r.wrong.length) say([made, `Not made: ${r.wrong.slice(0, 3).join('; ')}${r.wrong.length > 3 ? ` and ${r.wrong.length - 3} more` : ''}`].filter(Boolean).join('. ')); else if (made && jobs.length > 1) info(made);
}
/** the part as it lies, in the drawing's units; null: not known yet. A flat drawing's thickness may still be missing */
function boxOf(d) {
  if (d.form) { const size = plateSize(d); return size && { min: [0, 0, 0], max: size }; }
  if (d.plate) return { min: [0, 0, 0], max: [...d.plate.size, typedLength(d.asked.thickness) || NaN] };
  return d.raw ? turnedBounds(d.raw.bounds, d.up, d.turn) : null;
}
/** the block it was made in lies round the part (blockRound()), and nobody has said another one since */
const roundStays = (d) => !!d.round && d.way === 'own' && String(d.size) === String(d.round.size);
/** how the block comes and how it is held say how big it is, until somebody types a size; false: it stays */
function fitBlock(d) {
  const b = boxOf(d);
  if (roundStays(d) && b) { d.round = roundAgain(d.round, b.max.map((v, i) => v - b.min[i]), d.units); d.size = [...d.round.size]; return true; }
  if ((d.way || 'part') === 'own' || !b || !b.max.every(Number.isFinite)) return false;
  const size = blockSize(d.way || 'part', b.max.map((v, i) => +(v - b.min[i]).toFixed(4)), d.units, underPart(d.grip, d.units));
  d.size = size ? size.map(String) : ['', '', ''];
  return true;
}
function sizesOf(d) {             // the block as typed, in the drawing's units; null: the part's own size
  if (d.size.every((x) => !String(x).trim())) return null;
  const b = turnedBounds(d.raw.bounds, d.up, d.turn);
  return d.size.map((x, i) => (String(x).trim() ? typedLength(x) : b.max[i] - b.min[i]));
}
/** the first field of a flat drawing that is still empty */
function askFirst() { const q = $('card').querySelector('.shape input'); if (q && !q.value) q.focus({ preventScroll: true }); }
/** a program from a flat drawing, once all that is asked is there */
function makeFlat(d) {
  const wrong = lacking(d);
  drawing = d;
  if (wrong.length) sayDrawing(d, '', wrong); else cutDrawing(d);
}
async function machineTravel() {  // inches in X, Y, Z; null when it can't be told
  try {
    const s = await get('/api/status');
    const k = /mm/i.test(s.machine_units || '') ? 1 / 25.4 : 1;
    return ['X', 'Y', 'Z'].map((a) => { const q = s.limits.find((x) => x.axis === a); return (q.max - q.min) * k; });
  } catch { return null; }
}
// d.name is the program it may replace: '' for a new one, and it stays so until that one is made, whatever is tried between
async function cutDrawing(d, partial = false, tries = 0) {
  const job = jobOf(d);
  sayDrawing(d, 'Making the program');
  await nextFrame();
  let made, script, placed, around, notes, size, shop, many = copiesOf(d);
  oldHold(d);
  try {
    await lookAt(d);
    let new1 = d.clamps && d.whyHeld || '';
    if (!many) { const q = await proposed(d, turnedPart(d.raw, d.up, d.turn), { open: (viseCtx.vise() || {}).open, alone: () => needAway(turnedPart(d.raw, d.up, d.turn), ['+Z'], {}, () => d === drawing).then((r) => !r.sides.length) }); if (d !== drawing) return; if (q) { clamps.choose(d, true); Object.assign(d, { size: q.size.map(String), way: 'own' }); new1 = q.words; } }
    fitBlock(d);
    size = sizesOf(d);
    if (size && size.some((v) => !(v > 0))) { sayDrawing(d, '', ['The size of the block: type numbers, such as 4.25 or 1/2']); return; }
    if (many) {
      // (the plate's size is in the fields: when it was worked out, it is worked out again)
      const wp = rawBlock(), k = d.units === 'mm' ? 25.4 : 1;
      if (size && many.way === 'plate' && (d.way !== 'own' || (!many.given && wp && [0, 1].every((a) => Math.abs(size[a] - (wp.max[a] - wp.min[a]) * k) < 0.002 * k)))) size = [0, 0, size[2]];
      many = { ...many, given: true };
    }
    around = roundStays(d) ? roundFor(d.round, many) : blockAround(turnedBounds(d.raw.bounds, d.up, d.turn), size, d.units, underPart(d.grip, d.units));
    const k = d.units === 'mm' ? 1 / 25.4 : 1, b = turnedBounds(d.raw.bounds, d.up, d.turn);
    const big = tooBig(b.max.map((v, i) => (v - b.min[i]) * k), await machineTravel());
    if (big) { sayDrawing(d, '', [big]); return; }
    script = writtenFor(d, around.origin) || stepScript({ name: d.file, units: d.units, up: d.up, turn: d.turn, body: d.body || 1, size: d.by, origin: around.origin, holes: d.holes || [], broken: d.broken || '', text: d.text || '', grip: d.grip || 0, tight: d.tight || [] });
    // what was chosen for its cuts stays when it is made again the same way up
    const lies = (s) => (String(s).match(/^part = step\([^)]*\)/m) || [''])[0], again = !!d.name && part.camKnown && String(part.cam.name).toLowerCase() === d.name.toLowerCase();
    const over = again && lies(part.script) === lies(script) ? forMaterial(part.cam.over, part.cam.material, d.material) : {};
    d.cam = { out: d.out || (again ? part.cam.out : kindNow()), material: d.material, partial, over, ...(job ? { job } : {}), ...(again ? { finish: part.cam.finish, threads: part.cam.threads, ...(part.cam.hold && lies(part.script) === lies(script) ? { hold: part.cam.hold } : {}) } : {}), ...freely.ask(d, again && part.cam.cutFree) };
    const r = (d.plate || !d.bytes) && script === d.rawBy ? d.raw : await part.apart(script, d.plate || d.form ? null : d.bytes, () => d === drawing);
    if (d !== drawing) return;
    if (r.error) throw new Error(r.error);
    placed = placePart(r, r.setups[0], 'inch');
    await part.load();
    shop = await part.shop(job);
    made = await (d.second ? makeAway : planFor)(r, { ...d.cam, ...heldAs(d.cam.hold), copies: many, ...clamps.ask(d), ...shop, name: d.name || 'PART', leave: true, ...(around.block ? { block: around.block } : {}),
      ...(Object.values(over).some((q) => q.skip) ? { partial: true } : {}), was: again ? (part.cuts || {}).cuts || null : null }, howFar(d), () => d === drawing);
    if (d !== drawing) return;
    if (made.over) d.cam.over = made.over;
    if (made.way) d.cam.way = made.way;
    if (made.leaves) d.cam.partial = true;               // (made again with other sizes it isn't refused for that either)
    if (made.ok) script = clamps.made(d, script, made, r); else clamps.failed(d, made);
    notes = [...(new1 ? [new1] : []), ...notesOn(r, made), ...(d.form ? warnings(d) : d.plate ? saidOf(d) : [])].slice(0, 10);
  } catch (e) { if (d === drawing) sayDrawing(d, '', [e.message]); return; }
  if (!made.ok) {
    const b = placed.bounds;                  // the view is the drawing's now, not the program's before
    stage.setSource({ title: d.file, preview: true, result: { segments: [], bounds: b }, workpiece: { min: b.min, max: b.max, edges: [] }, tool_table: {}, tool_changes: [] });
    stage.setPart(placed);
    renderBands();
    show('part');
    sayDrawing(d, '', made.errors);
    return;
  }
  const k = d.units === 'mm' ? 25.4 : 1;
  const stock = made.block || around.block || { min: [0, 0, placed.bounds.min[2]], max: [placed.bounds.max[0], placed.bounds.max[1], 0] };
  const body = (name, overwrite, sure = false) => ({ title: part.title, script, setup: made.holdings ? 'top' : made.setup, cam: { ...d.cam, name, copies: made.copies || null }, ...(d.form || !d.bytes ? {} : { [d.plate ? (d.plate.svg ? 'svg' : 'dxf') : 'step']: { name: d.file, data: d.data } }),
    notes, cuts: madeList(made), make: { ...madeWith(made, shop.tools, shop.library), switch: true, name, kind: made.kind, text: made.program, units: d.units, stock: { min: stock.min.map((v) => v * k), max: stock.max.map((v) => v * k) }, overwrite, ask_edited: true, replace_edited: sure, ...(d.beside ? { same: 'no' } : d.revised ? { same: d.revised } : {}) } });
  if (!d.form && d.bytes) d.data = d.data || await DATA(d.bytes);
  if (d !== drawing) return;
  sayDrawing(d, 'Loading the program');              // no Stop from here on: it is being written
  let r = null;
  if (d.name) {                                                           // the same drawing cut another way
    r = await post('/api/part', body(d.name, true));
    if (/already uses this name/.test(r.message || '')) [d.name, r] = ['', null];          // an example stays as it is: this one goes beside it
    else
    if (r.edited) {
      const over = await ask(`${d.name} was changed by hand. Making it again loses those changes`, 'Replace it', 'Keep both');
      if (d !== drawing) return;
      if (over === null) { sayDrawing(d, '', [`${d.name} was changed by hand, and stays as it is`]); return; }
      if (over) r = await post('/api/part', body(d.name, true, true)); else [d.name, r] = ['', null];
    }
  }
  if (!d.name) for (let i = 1; i < 100 && (!r || r.exists || /already uses this name/.test(r.message || '')); i++) {
    const end = (d.second ? `_${SIDES.find(([q]) => q === d.up)[1][0].toUpperCase()}` : '') + (i > 1 ? `${d.second ? '' : '_'}${i}` : '');
    // (a part of an assembly goes by its own name, where the drawing has one)
    const mine = (d.raw && d.raw.bodies || []).find((q) => q.n === (d.body || 1)), name = d.called ? nameFor(d.called, end, made.kind) : mine && mine.name ? nameFor(mine.name, end, made.kind) : nameFor(d.file, `${d.body > 1 ? `-${d.body}` : ''}${end}`, made.kind);
    r = await post('/api/part', body(name, false));
    // (a drawing of that name was made before: a newer one of the same part is a new state of it)
    if (r.revised) { const same = await ask(`${name} was made from another drawing called ${d.file}. Is this the same part? Then ${name} is made anew, and how it was before stays in its list`, 'The same part', 'Another part'); if (d !== drawing) return; if (same === null) { sayDrawing(d, '', ['It is not made: say whether it is the same part']); return; } d.revised = same ? 'yes' : 'no'; r = await post('/api/part', body(name, false)); }
    if (r.ok) d.name = name;
  }
  if (r.retake && tries < 3) { await cutDrawing(d, partial, tries + 1); return; }             // (a number that one of its tools was to get is another one's by now)
  if (!r.ok) { sayDrawing(d, '', [r.message || 'The program was not kept']); return; }
  Object.assign(d, { notes, script, many: made.copies || null, second: false, asks: false, job: undefined });
  jobTools.made();
  if (d.form) { if (!d.wasText) draft.drop(); if (d.savedAs) putKept(keptParts().filter((q) => q.name !== d.savedAs)); if (d.form.photo) sendAlong(d.form.photo, d.name, post).then(() => photos.render(), () => {}); }
  if (d.python !== undefined && !d.given) keep.set('new.python', '');
  begunLeft = begunLeft.filter((q) => q.d.file !== d.file);
  if (begun.on) d.open = false;
  begun.end();
  show('stock');
  // until it has arrived the card would be the program before
  d.waits = state.prog_version;
  setTimeout(() => { if (d.busy) sayDrawing(d, ''); }, 15000);
  if (heldKey && Number(heldKey.split(':')[0]) !== d.waits) sayDrawing(d, '');
  info(r.again ? `${d.name} is made again. How it was before is in its list` : d.form || d.python !== undefined ? `${d.name} is made` : `${d.name} is made from ${d.file}`);
}
// ------------------------------------------------------------------ a part put together here from a few numbers (next_build.js)
const draft = createDraft(keep);
// (one that is made already is kept with its program, by next_waiting.js: here it would take the place of a part that is only begun)
const keepDraft = (d, open = true) => { if (!d.name) draft.save(d, open); };
const formText = (d) => { let s = ''; createDraft({ set: (_k, v) => { s = v; }, get: () => '' }).save(d); return s; };
const formOfText = (s) => { const got = createDraft({ set() {}, get: () => s }).load(); return got && got.d; };
/** what of the form of the open part is changed and not made yet, for next_waiting.js */
const formWaits = {
  get() {
    const d = drawing;
    if (!d || !d.form || !d.name || !d.asks || waitBuild() || !isLoaded(d.name)) return null;
    const t = formText(d);
    d.wasText ??= t;
    return t === d.wasText ? null : { text: t, was: d.wasText };
  },
  put(v) {
    if (!v) { if (drawing && drawing.form && drawing.name) dropDrawing(); return true; }
    if (waitBuild()) { waitBuild().then(() => renderDock(state), () => {}); return false; }
    const d = formOfText(v.text);
    if (!d || (drawing && drawing.busy)) return !d;
    d.wasText = v.was;
    drawing = d;
    sayDrawing(d, '');
    showForm(d, 0);
    return true;
  },
};
// ---- parts that were begun and saved under a name, before there is a program of them: in the browser, offered under + New
const keptParts = () => { try { const l = JSON.parse(keep.get('begun.saved', '[]')); return Array.isArray(l) ? l.filter((q) => q && typeof q.name === 'string' && typeof q.text === 'string') : []; } catch { return []; } };
const putKept = (l) => { const t = JSON.stringify(l.slice(0, 20)); keep.set('begun.saved', t); return keep.get('begun.saved', '') === t; };
function openKept(q) {
  const soon = waitBuild();
  if (soon) { soon.then(() => openKept(q), (e) => say(e.message)); return; }
  const d = formOfText(q.text);
  if (d) { d.savedAs = q.name; d.savedText = q.text; openBuild(d); }
}
/** its form on the card: the one given, else the one that was not finished, else a new one */
function openBuild(d = null) {
  const soon = waitBuild();
  if (soon) { soon.then(() => openBuild(d), (e) => say(e.message)); return; }
  if (sizes.busy) { say('The part is being made with its new sizes: wait until that is done'); return; }
  if (drawing && drawing.form && onCard() && !d) { showView('make'); return; }
  const old = d ? null : draft.load();
  if (!(d && d.name) && !begun.is('block')) return;
  if (!go('idea') || gcodeWaits()) return;            // there is text to finish first
  letGo();
  showView('make');
  builderSoon(true);
  drawing = d || (old && !old.d.name ? old.d : newBuild(unitNow()));
  keepDraft(drawing);
  sayDrawing(drawing, '');
  showForm(drawing, 0);
  if (ai) renderAi();
  $('card').scrollIntoView({ block: 'start' });
}
/** the page was opened anew with a form on its card */
function bringBuild() {
  const soon = draft.any && waitBuild();
  if (soon) { soon.then(bringBuild, () => {}); return; }
  const old = draft.load();
  if (!old || !old.open || drawing) return;
  if (old.d.name && old.d.name.toLowerCase() !== String(program.file || program.title).replace(/\.[^.]*$/, '').toLowerCase()) { draft.drop(); return; }
  if (!old.d.name && !begun.is('block')) return;
  drawing = old.d;
  sayDrawing(drawing, '');
  showForm(drawing, 0);
}
/** it goes off the card: a new part waits for the next time, changes to one that is made already don't */
function leaveBuild(d) { if (!d.name) { if (!isBegun(d) || (d.savedAs && formText(d) === d.savedText)) draft.drop(); else draft.save(d, false); } if (ai) setTimeout(renderAi, 0); }
function makeBuilt(d) {
  const stop = stopping(d);
  if (stop) { if (begun.kind === 'block') begun.to(1); say(stop.text); const box = $('card').querySelector('.build'); if (box) box.show(stop); return; }
  if (state && isLive(state)) { say('A program is running: make the part when it has ended'); return; }
  if (gcodeWaits()) return;
  drawing = d;
  cutDrawing(d);
}
let formTid = 0, formNo = 0, formOf = null, unbuilt = '';
/** the part in the view while its form, or what a flat drawing asks, is filled in: built anew soon after each change, unless something in it can't be made */
function showForm(d, wait = 450) {
  stockShelf.render();
  clearTimeout(formTid);
  // (a part that is there stays in the view until the next one is ready, as long as its plate is the same)
  if (d.form && !d.raw && !(formOf === d && d.sizeSeen === String(plateSize(d)) && stage.previewing)) showBlank(d);
  if (d.form) renderHud();
  const no = (formNo += 1);
  const here = () => no === formNo && d === drawing && d.asks && !d.busy && view === 'make' && !(state && (state.sim.active || isLive(state)));
  formTid = setTimeout(async () => {
    if (!here() || (d.form ? stopping(d) : d.plate ? lacking(d).length : !d.python.trim())) return;
    try {
      const script = writtenFor(d, 'corner'), r = d.raw && d.rawBy === script ? d.raw : await part.apart(script, null, here);
      if (here() && d.oops) d.oops(r.error ? String(r.error).split('\n').at(-1) : '');
      if (!here() || r.error) return;
      Object.assign(d, { raw: r, rawBy: script });
      showLying(d, formOf !== d);
      formOf = d;
      if (d.form) d.sizeSeen = String(plateSize(d));
    } catch (e) {          // the engine is at something else: the next change shows it. Or what builds the part did not come: that is said where the part would be
      unbuilt = /could not be fetched/.test(e.message) ? e.message : '';
      if (unbuilt && here()) renderHud();
    }
  }, wait);
}
/** its form as it goes on the card; what follows from the plate's size is drawn anew with it */
const buildFields = (d) => buildBox(el, d, { win: { host: $('big'), view: $('view3d'), viewer: stage.viewer, fit: () => stage.view('fit'), turn: (side) => stage.view(`on-${side}`), say, undo: undoable, save: (...x) => saveFile(...x), service: { get, post } }, go: () => makeBuilt(d), changed(what) {
  keepDraft(d);
  waiting.tell();          // (of a part that is made already; the machine's state, that tells it too, may not come for a while)
  renderSaved();
  if (what === 'photo') return;
  showForm(d);
  keep.set('unit', d.units);
  if (what !== 'plate') return;
  fitBlock(d);
  const lie = $('card').querySelector('.lie');
  if (lie) lie.replaceWith(lieBox(d, false));
} });
/** the big window is where a part is built by hand, unless the machine runs: then it shows what is cut */
function byHand(s) { $('main').classList.toggle('by-hand', !!drawing && !!drawing.form && !!drawing.asks && !drawing.busy && !(s && (s.sim.active || isLive(s)))); }
let builtOf = { key: '', d: null };
/** its program makes as many as when this was made from the card: else its block is another one by now, and is read from the program. A plate that was typed always is */
const asManyAs = (d) => !(part.cam.copies || {}).given && saysCopies(part.cam.copies) === saysCopies(d.many);
/** the form behind the loaded program; null when its Python was changed in other ways than the form does */
function builtHere(name) {
  if (part.title !== program.title) return null;                  // its script is still on its way
  if (drawing && drawing.form && !drawing.asks && drawing.name.toLowerCase() === name.toLowerCase() && drawing.script === part.script && asManyAs(drawing)) return drawing;
  // (what its program says of itself is another matter when that is made again, with a cut left out: the Python is the same one then)
  const key = JSON.stringify([program.title, state && state.prog_version, part.script, part.notes]);
  if (builtOf.key === key) return builtOf.d;
  const got = part.script && buildBehind(part.script, () => { builtOf = { key: '', d: null }; renderCard(); }), wp = rawBlock(), k = got && got.units === 'mm' ? 25.4 : 1, there = got && wp && !wp.estimated, bigger = there && /\nsetup\("top", origin=\(/.test(part.script), round = there && !bigger ? blockRound(part.script, plateSize(got), wp, got.units, part.cam.copies) : null, own = String(part.cam.name).toLowerCase() === name.toLowerCase();
  builtOf = { key, d: got && Object.assign(got, { name: own ? name : '', file: name, script: part.script, material: part.cam.material, notes: part.notes, ...(bigger ? { way: 'own', size: wp.max.map((v, i) => String(+((v - wp.min[i]) * k).toFixed(4))) } : round ? { way: 'own', size: [...round.size], round } : {}) }) };
  return builtOf.d;
}
/** the same to be changed: a copy, so that the one that is made stays what it is */
const formAgain = (d) => ({ ...d, form: structuredClone(d.form), size: [...d.size], asks: true, busy: '', errors: [], on: null, picked: -1 });
/** a program that is there already, held against a STEP file */
async function compareWith(f) {
  if (!isStep(f)) { say('A program is compared with a STEP file (.step or .stp)'); return; }
  const d = await readDrawing(f);
  const wp = block();
  if (!d || !wp) return;
  d.compare = true;
  const mine = program.title;
  const here = () => program && program.title === mine;
  sayTrying(`Looking for where ${d.file} lies in this program`);
  try {
    await part.load();
    const sides = await sidesAway(await lookAt(d));
    const ways = waysToLie(d.raw.bounds, wp, d.units, { level: surfaceLeft(program, Infinity).z });
    let best = null;
    for (const way of ways) {
      if (!here()) return;
      const script = stepScript({ name: d.file, units: d.units, ...way });
      const r = await part.apart(script, d.bytes, here);
      if (!here()) return;
      if (r.error) throw new Error(r.error);
      stage.setPart(placePart(r, r.setups[0], 'inch'));
      await nextFrame();
      const c = stage.check() || { gouge: way.off, left: 0 };
      const fit = { gouge: c.gouge, left: c.left, hidden: sides.find((q) => q.up === way.up).hidden, script };
      if (!best || fitsBetter(fit, best)) best = fit;
    }
    // a drawing of something else is no design for this program
    if (best.gouge + best.left > 0.02 && ways[0].off > 0.12 && !await ask(`${d.file} is not the size of what this program cuts. Keep it as its design all the same?`, 'KEEP IT')) return;
    if (!here()) return;
    const r = await post('/api/part', { title: part.title, script: best.script, setup: 'top', step: { name: d.file, data: await DATA(d.bytes) } });
    if (!r.ok) { say(r.message); return; }
    await part.load();
    if (!here()) return;
    program = { ...program, origin: r.origin };
    holdsKnown = program;
    showFrom();
  } catch (e) { say(e.message); } finally {
    trying = '';
    showsPart(part.placed);
    if (here()) checkCut(); else renderCard();
  }
}
let trying = '';
let engineSays = '';
function sayTrying(text) { trying = text; renderCard(); }
let stepFor = openDrawing;
function pickStep(what) { stepFor = what; $('step-file').multiple = what !== compareWith; $('step-file').accept = what !== compareWith ? '.step,.stp,.dxf,.svg,.STEP,.STP,.DXF,.SVG' : '.step,.stp,.STEP,.STP'; $('step-file').click(); }
$('step-file').onchange = () => { const list = [...$('step-file').files]; $('step-file').value = ''; if (stepFor === openDrawing && openAll(list)) return; if (stepFor !== openDrawing && stepFor !== compareWith) stepFor(list); else if (list[0]) stepFor(list[0]); };
/** several STEP files at once: a program for each. false: that is not what these are */
function openAll(files) {
  const list = files.filter((f) => isDrawing(f) && !isFlat(f));
  if (files.length > 1 && files.every(isDrawing) && (list.length < files.length || list.length > 1)) { severalAre(files, list); return true; }
  if (list.length < 2) return false;
  openSeveral(list.map((file) => ({ file, called: file.name })));
  return true;
}
/** several drawings at once: a program for each, or all of them out of one plate */
async function severalAre(files, list) {
  const one = await ask(`${files.length} drawings`, list.length === files.length ? 'A program for each' : 'Out of one plate', list.length === files.length ? 'Out of one plate' : 'Leave them');
  if (list.length === files.length ? one === null : !one) return;
  if (list.length === files.length && one) openSeveral(list.map((file) => ({ file, called: file.name }))); else if (begun.is('plate')) nest.start(Promise.all(files.map(plateParts)).then((all) => all.flat()));
}
/** a drawing's parts for a plate, each with its best side up: [{name, script, step, units, material, count, flat}], or what is wrong with it */
async function plateParts(f) {
  const d = await readDrawing(f), called = (q) => nameFor(q, '', 'ngc');
  if (!d) return [{ wrong: `${f.name} can't be used` }];
  if (d.errors.length) return [{ wrong: `${f.name}: ${d.errors[0]}` }];
  if (d.plate) return [{ name: called(f.name), script: '', setup: '', step: null, units: d.units, material: d.material, count: 1, flat: d }];
  const out = [];
  d.compare = true;                 // (it is on nobody's card)
  for (let n = 1, all = [null]; n <= all.length; n++) {
    d.body = n;
    const r = await lookAt(d).catch((e) => ({ error: e.message }));
    if (r.error) return [{ wrong: `${f.name}: ${r.error}` }];
    if (n === 1 && r.bodies) all = r.bodies;
    const [best] = await sidesAway(r), mine = all[n - 1];
    out.push({ name: called((mine && mine.name) || (all.length > 1 ? `${f.name.replace(/\.[^.]*$/, '')}-${n}` : f.name)), script: stepScript({ name: d.file, units: d.units, up: best.up, turn: best.turn, body: n, origin: 'corner' }), setup: '', step: d.bytes, units: d.units, material: '', count: (mine && mine.count) || 1 });
  }
  return out;
}
/** what is said of the loaded program goes away under a new plate, and comes back */
const underPlate = () => { renderCard(); for (const q of [cuts, sizes, copies, measure]) q.render(); };
const nest = createNest($('nest'), { el, keep, part, post, info, say, mm, block, program: () => program, notesOn, kind: kindNow, waits: () => gcodeWaits(),
  idle: () => !!state && !isLive(state), covered: () => !hasCuts() || onCard(), fits: (b) => tooBig(b.max.map((v, i) => v - b.min[i]), travel),
  scriptOf: (d, thickness) => { d.asked.thickness = thickness; const wrong = lacking(d); if (wrong.length) throw new Error(`${d.file}: ${wrong[0]}`); return dressed(scriptOf(d, 'corner'), d); },
  read: plateParts, pick: () => pickStep((f) => nest.files(f)),
  undo: undoable, show(placed, wp) { newInView(); stage.setSource({ title: 'Plate', preview: true, result: { segments: [], bounds: wp }, workpiece: { ...wp, edges: [] }, tool_table: {}, tool_changes: [] }); stage.setPart(placed); renderBands(); show('part'); },
  far: () => renderDock(state),
  open() { letGo(); drawing = null; go('idea'); underPlate(); renderDock(state); $('nest').scrollIntoView({ block: 'start' }); },
  job: () => jobLoaded(), close() { underPlate(); }, leave: () => dropDrawing(), foot: () => { if (state) renderDock(state); },
  mayReplace: (name) => ask(`${name} was changed by hand. Making it again loses those changes`, 'Replace it', 'Keep both'),
  made(r) { drawing = null; jobTools.made(); letGo(); begun.end(); show('stock'); info(r.message); } });
// a part of sheet metal can go to a laser shop instead (next_sheet.js): the drawing on the card, else the loaded program's part
const laser = createSheet($('card'), { el, part, keep, say, info, may: (r) => mayStay(0, r.tris.length / 3), asks: () => !sizes.busy && mayStay(0, part.made ? part.made.tris.length / 3 : 0), save: (...x) => saveFile(...x), source() {
  const d = onCard() ? drawing : null, script = d ? d.raw && (d.form || d.plate || d.python !== undefined ? d.rawBy : stepScript({ name: d.file, units: d.units, size: d.by, body: d.body || 1, origin: 'model' })) : part.script;
  if (nest.open || (begun.on && !d) || !script || (!d && (!program || part.title !== program.title || !part.made || part.made.laid || fromOf(program.origin).includes('gcode')))) return null;
  if (d) return { key: `${d.file} ${d.bytes ? d.bytes.byteLength : ''} ${script}`, name: d.name || nameFor(d.file, '', 'ngc'), from: d.file, script, bytes: async () => (d.form || d.plate ? null : d.bytes), res: d.raw, units: d.raw.units, material: d.material };
  return { key: `${part.title} ${(part.step || {}).stamp || ''} ${script}`, name: fileStem(), from: (program.origin || {}).step || '', script, bytes: async () => (await loadedPart())[0].step, res: part.made, units: part.made.units, material: part.camKnown ? part.cam.material : '' };
} });
/** a new plate, with this program's part in it */
async function plateWith(name) {
  if (!begun.on && !await leaveFirst()) return;
  if (name && !begun.is('plate')) return;
  const mine = program && String(program.file || program.title).toLowerCase() === String(name).toLowerCase() && part.title === program.title && part.script;
  nest.start(mine ? loadedPart() : [], true);
  if (name && !mine) nest.add(name);
}
/** the part behind the loaded program, whoever wrote its Python */
async function loadedPart() {
  const q = { name: fileStem(), script: part.script, setup: part.setup, units: /^units\("inch"\)/m.test(part.script) ? 'inch' : 'mm', material: part.camKnown ? part.cam.material : '', count: 1, own: ownCuts(part.camKnown ? part.cam : null, part.cuts) };
  return [{ ...q, step: part.step && /\bstep\s*\(/.test(q.script) ? new Uint8Array(await (await fetch('/api/part/step')).arrayBuffer()) : null }];
}
let readBack = { key: '', d: null };
/** the drawing behind the loaded program, also after the page was opened anew; null when its Python is somebody's own */
function loadedDrawing() {
  const o = program && program.origin;
  if (!isDrawn(o)) return null;
  if (String(part.title).toLowerCase() !== String(program.file || program.title).toLowerCase() && String(part.title).toLowerCase() !== String(program.title).toLowerCase()) return null;          // the part is still that of the program before
  const name = String(program.file || program.title).replace(/\.[^.]*$/, '');
  if (o.built) return builtHere(name);
  if (o.dxf || o.svg) return flatBehind(o, name);
  // Python that somebody changed since is theirs: what the page remembers of the drawing is not that part any more
  if (drawing && drawing.name.toLowerCase() === name.toLowerCase() && drawing.script === part.script) return drawing;
  // (what is being chosen for it stays while the card is drawn anew)
  const key = JSON.stringify([program.title, state && state.prog_version, part.script, o.step, part.cam, part.notes]);
  if (readBack.key === key && readBack.d) return readBack.d;
  const s = part.script.match(/^from build123d import \*\nfrom mill import \*\n\nunits\("(mm|inch)"\)\npart = step\((?:up="([-+][XYZ])")?(?:, )?(?:turn=(\d+))?(?:, )?(?:body=(\d+))?(?:, )?(?:size=(25\.4|1\/25\.4))?\) .*\n(?:(?:thread_holes|ream_holes|break_edges|hold_size|tolerance|engrave|carve_text)\([^\n]*\)\n)*\nsetup\("top", origin=([^\n]*)\)\n(?:vise\(jaws="Y", grip=([\d.]+)\)\n)?(?:clamp\(at=[^\n]*\n)*$/);
  if (!s || !part.step || (/^clamp\(/m.test(part.script) && !clampsBack(part.script))) return null;
  // a zero that is a point of the drawing: the block is bigger than the part, and is the program's own
  const wp = rawBlock(), k = s[1] === 'mm' ? 25.4 : 1;
  const size = s[6][0] === '(' && wp && !wp.estimated ? wp.max.map((v, i) => String(+((v - wp.min[i]) * k).toFixed(4))) : ['', '', ''];
  const d = { file: o.step, bytes: null, units: s[1], up: s[2] || '+Z', turn: Number(s[3] || 0), body: Number(s[4] || 1), by: s[5] || '1', size, material: part.cam.material, name, script: part.script, holes: [...holesSaid(part.script)], broken: edgesSaid(part.script), text: textSaid(part.script), tight: tightLines(part.script).lines, grip: Number(s[7] || 0), clamps: clampsBack(part.script), way: size.some(Boolean) ? 'own' : 'part', busy: '', errors: [], raw: null, notes: part.notes,
    own: String(part.cam.name).toLowerCase() === name.toLowerCase() };          // made from the drawing, not somebody's program it was held against
  readBack = { key, d };
  return d;
}
/** the same of a flat drawing: it is fetched and read once, then the card is drawn again. Its script says what was asked */
let flatOf = { key: '', d: null };
function flatBehind(o, name) {
  if (drawing && drawing.plate && drawing.name.toLowerCase() === name.toLowerCase() && drawing.script === part.script && asManyAs(drawing)) return drawing;
  if (!part.dxf || !part.script) return null;
  const many = part.cam.copies || null, key = JSON.stringify([part.title, part.dxf.stamp, part.script, many, many && rawBlock(), part.notes]);
  if (flatOf.key === key) return flatOf.d;
  const mine = flatOf = { key, d: null }, script = part.script, wp = rawBlock();
  (async () => {
    const bytes = await (await fetch(`/api/part/${part.dxf.kind}`)).arrayBuffer(), got = await dxfBehind(bytes, script);
    if (!got || flatOf !== mine) return;
    const k = got.units === 'mm' ? 25.4 : 1, bigger = /\nsetup\("top", origin=\(/.test(script) && wp && !wp.estimated, round = wp && !wp.estimated && !bigger ? blockRound(script, boxOf(got).max, wp, got.units, many) : null;
    mine.d = { file: o.dxf || o.svg, bytes, up: '+Z', turn: 0, by: '1', size: bigger ? wp.max.map((v, i) => String(+((v - wp.min[i]) * k).toFixed(4))) : round ? [...round.size] : ['', '', ''], way: bigger || round ? 'own' : 'part', material: part.cam.material, name, script, busy: '', errors: [], raw: null, notes: part.notes, ...got, ...(round ? { round } : {}),
      own: String(part.cam.name).toLowerCase() === name.toLowerCase() };
    renderCard();
  })().catch((e) => console.warn('drawing:', e));
  return null;
}
/** the loaded part once more with the tools that are here now, and what came of it: {of: the program it was asked for, now, wrong, some} */
let tried = null;
function madeHere(some) {
  if (lieChanged()) { makeAgain(lying); return; }          // (another material or side was chosen on the card: with that, and the tools here as well)
  const p = program;
  sizes.again(null, (now, wrong) => {
    if (p !== program || (tried && tried.of === p && tried.now === now && !wrong.length && !tried.wrong.length)) return;
    tried = { of: p, now, wrong, some };
    renderCard();
  }, some);
}
/** the drawing whose fields are on the card, and all that they say */
let lying = null;
const wishes = (d) => JSON.stringify([d.up, d.turn, d.body || 1, d.by, d.material, d.grip || 0, d.way || 'part', d.size, d.plate ? [d.asked, d.plate.unit, d.plate.turn, d.plate.outline, d.plate.scale, d.plate.rim] : 0, d.out || '', clamps.wish(d), freely.wish(d)]);
const lieChanged = () => !!lying && !lying.busy && !!program && lying.asIsOf === program.version && wishes(lying) !== lying.asIs;
async function makeAgain(d) {
  if (sizes.dirty && !await ask('What you changed in the sizes or the cuts is not made yet. Make it again without that?', 'YES: WITHOUT IT')) return;
  if (!d.bytes && !d.form) { d.bytes = await (await fetch('/api/part/step')).arrayBuffer(); }
  drawing = d;
  d.open = true;
  if (d.form) makeBuilt(d); else if (d.plate) makeFlat(d); else cutDrawing(d);
}
/** how the drawing lies, its block and material: to change and make again */
function lieBox(d, open) {
  const box = el('details', 'lie');
  const fresh = begun.on && !d.name;
  let step = 'what';                 // (at which step of a new part a line is seen: new_part.css)
  box.open = open || !!d.open || fresh;
  box.ontoggle = () => { d.open = box.open; clamps.show(); };          // (the clamps stand there as long as their lines are open)
  if (d.form) for (const n of ['input', 'change']) box.addEventListener(n, () => draft.save(d));
  box.append(el('summary', '', d.form ? 'Block, vise or clamps, material' : !d.plate ? 'Side up, block and material' : d.asks ? 'Units, block and material' : 'Thickness, depths, block and material'));
  const row = (name, ...x) => { const r = el('div', `two ${step}`); r.append(el('span', 'lbl', name), ...x); box.append(r); };
  const pick = (list, now, set) => { const q = el('select'); q.append(...list.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; })); q.value = now; q.onchange = () => set(q.value); return q; };
  if (d.form) {
    const at = d.units === 'mm' ? ['0.2', '0.4', '0.8'] : ['0.01', '0.015', '0.03'];
    row('Sharp edges', pick([['', 'Left sharp'], ...[...new Set([...at, ...(d.broken ? [d.broken] : [])])].sort((a, b) => a - b).map((v) => [v, `Taken off, ${v} ${drawingUnit(d)}`])], d.broken, (v) => { d.broken = v; d.raw = null; }));
  } else if (d.plate) {
    if (!d.asks) box.append(...askRows(el, d, { go: () => makeFlat(d) }));
    readRows(d, { row, pick, type: (text, label, set) => { const q = el('input'); Object.assign(q, { value: text, inputMode: 'decimal', autocomplete: 'off', spellcheck: false, onchange: () => set(q.value) }); q.setAttribute('aria-label', label); return q; }, changed: () => { d.open = true; fitBlock(d); renderCard(); if (d.asks) showForm(d); }, failed: (why) => { say(why); renderCard(); } });
  } else if (d.python === undefined) {
    const up = pick(SIDES, d.up, (v) => { d.up = v; d.turn = turned.value = 0; clamps.anew(d); look(fit); lies(); });
    const turned = pick([[0, 'As drawn'], [90, '90\u00b0'], [180, '180\u00b0'], [270, '270\u00b0']], d.turn, (v) => { d.turn = Number(v); clamps.anew(d); look(fit); lies(); });
    // the part as it lies now, in the view; as the program has it: the program again
    const lies = () => look(() => { if (d.name && d.lay && d.lay === `${d.up} ${d.turn}`) { showsPart(part.placed); useProgram(); show('stock'); if (!verdict && !checking) checkCut(); } else showLying(d); });
    d.lay ||= d.name ? `${d.up} ${d.turn}` : '';
    row('Side up, as drawn', up);
    const byClick = el('button', 'quiet', 'Pick it in the view');
    byClick.onclick = () => look(() => {
      showLying(d);
      info('Click the side that goes up');
      stage.askFace((n) => {
        const side = sideFacing(n, d.up, d.turn);
        if (!side) { say('That one looks between two sides: click a flat one'); return; }
        stage.askFace(null);
        up.value = side;
        up.onchange();
        renderDock(state);
        info(`${SIDES.find(([q]) => q === side)[1]} is up now`);
      });
    });
    const bar1 = el('div', 'extras what');
    bar1.append(byClick);
    box.append(bar1);
    row('Turned', turned);
    row('Size', pick(SIZES, d.by, (v) => { d.by = v; look(fit); }));
  }
  step = 'last';
  // plain G-code can cut deep and lightly, spiral and open holes from the side; the control's events are there to be read and typed over
  row('Program', pick([['ngc', 'G-code, the quickest cuts'], ['dp', 'Conversational events']], d.out ||= d.name && part.title === (program || {}).title ? part.cam.out : kindNow(), (v) => { d.out = v; }));
  step = 'held';
  if (fresh && d.whyHeld && d.clamps) box.append(el('p', 'why-held', d.whyHeld));
  row('Material', materialPick(el, d.material, (v) => { d.material = v; }));
  const trio = el('div', 'trio');
  const own = boxOf(d);
  const fields = ['X', 'Y', 'Z'].map((a, i) => { const q = el('input'); q.inputMode = 'decimal'; q.value = d.size[i]; q.placeholder = own && own.max[i] - own.min[i] > 0 ? String(+(own.max[i] - own.min[i]).toFixed(3)) : a; q.setAttribute('aria-label', `Block, ${a}`); q.oninput = () => { d.size[i] = q.value; d.way = how.value = 'own'; clamps.again(); }; trio.append(q); return q; });
  // how it comes and how it is held say how big it is, until somebody types a size
  const fit = () => { if (fitBlock(d) && boxOf(d)) fields.forEach((q, i) => { const b = boxOf(d); q.value = d.size[i]; q.placeholder = String(+(b.max[i] - b.min[i]).toFixed(3)); }); clamps.again(); };
  const look = async (after) => { if (!boxOf(d) && !d.plate && !d.form) { try { if (!d.bytes) d.bytes = await (await fetch('/api/part/step')).arrayBuffer(); await lookAt(d); } catch (e) { say(e.message); return; } } after(); };
  const how = pick(BLOCKS, d.way || 'part', (v) => { d.way = v; if (v !== 'own') look(fit); });
  const mmHere = d.units === 'mm', held = pick([['', fresh ? 'As it is planned' : 'Not said'], ['vise', fresh ? 'In a vise, gripped as I say' : 'In a vise'], ['clamps', 'With clamps']], d.grip ? 'vise' : d.clamps ? 'clamps' : '', (v) => { d.grip = v === 'vise' ? (mmHere ? 6 : 0.25) : 0; grip.value = d.grip || ''; gripRow.hidden = v !== 'vise'; d.heldSaid = !fresh || !!v; clamps.choose(d, v === 'clamps');
    // (a new part: the block that was proposed goes with the clamps it was for, and as it is planned is asked of the planner again)
    if (fresh && v !== 'clamps') { if (d.whyHeld && d.way === 'own' && String(d.size) === d.holdSize) { d.way = how.value = 'part'; d.size = ['', '', '']; } d.whyHeld = ''; for (const q of box.querySelectorAll('.why-held')) q.remove(); if (!v) { d.holdFor = ''; held.blur(); proposeHold(d); } }
    const now = freely.rows(d); freeRow.replaceWith(now); freeRow = now; look(fit); });
  const grip = el('input');
  Object.assign(grip, { inputMode: 'decimal', value: d.grip || '' });
  grip.oninput = () => { const v = typedLength(grip.value); if (v > 0) { d.grip = v; look(fit); } };
  row('Held', held);
  row(`Gripped, ${drawingUnit(d)}`, grip);
  const gripRow = box.lastChild;
  gripRow.hidden = !d.grip;
  box.append(clamps.rows(d));
  let freeRow = freely.rows(d);
  box.append(freeRow);
  row('Block', how);
  row(`Its size, ${drawingUnit(d)}`, trio);
  const goesIn = viseLine({ el, mm: mmHere, vise: viseCtx.vise, held: () => held.value, size: () => { const b = boxOf(d); return [0, 1, 2].map((i) => (typedLength(String(d.size[i] || '')) || (b ? b.max[i] - b.min[i] : 0)) * (mmHere ? 1 / 25.4 : 1)); } });
  box.append(goesIn);
  for (const e of ['input', 'change']) box.addEventListener(e, () => setTimeout(() => { goesIn.update(); stockShelf.render(); if (fresh) clamps.show(); }));
  if (d.asks) return box;                          // (its button stands below)
  const bar = el('div', 'bar');
  const again = el('button', 'solid', 'Make it again');
  again.hidden = !d.own;
  again.onclick = () => makeAgain(d);
  if (d.own && d.name) {
    // what is changed here is what the big button makes, too
    if (d.asIs === undefined || d.asIsOf !== program.version) Object.assign(d, { asIs: wishes(d), asIsOf: program.version });
    lying = d;
    for (const e of ['input', 'change']) box.addEventListener(e, () => setTimeout(() => renderDock(state)));
  }
  bar.append(again);
  if (d.name && !d.plate) {
    const b = el('button', d.own ? 'quiet' : 'solid', d.own ? 'As a second program' : 'Make a new program from it');
    b.title = 'Keeps this program and makes another one from the same drawing';
    b.onclick = async () => {
      if (sizes.dirty && !await ask('What you changed in the sizes or the cuts is not made yet. Go on without that?', 'YES: WITHOUT IT')) return;
      const was = (/^part = step\((?:up="([-+][XYZ])")?/m.exec(d.script || '') || [])[1] || '+Z';
      // with the other side up it is that side of the piece as this program leaves it
      if (d.own && d.up === otherFace(was)) { if (await besideIt({ side: true, partial: !!(verdict && verdict.leaves) }) === 'nothing') say('Nothing is left to cut from there'); return; }
      if (!d.bytes) { d.bytes = await (await fetch('/api/part/step')).arrayBuffer(); }
      if (d.own && d.up === was) { drawing = { ...d, open: false, own: true, name: '', beside: true, size: [...d.size] }; cutDrawing(drawing); return; }          // another block or material
      // a side of a piece the first program has cut to size: no raw block any more
      drawing = { ...d, open: false, own: true, name: '', beside: true, second: d.own, ...(d.own ? { clamps: null, size: ['', '', ''], way: 'own' } : {}) };
      cutDrawing(drawing);
    };
    bar.append(b);
  }
  box.append(bar);
  return box;
}

// ------------------------------------------------------------------ a part the assistant wrote as Python (model_part)
// It is built and cut here like a drawing. What does not work goes back to the assistant, as the check of a cut does.
let modelId = '';
const CORRECTS = 'The assistant corrects it';
/** the assistant answered instead of making it again: its answer is in the chat, and the program is the one before */
function dropDrawing() { drawing = null; if (begun.on) { if (hasCuts() && aside) oldInView(); renderCard(); renderDock(state); return; } showsPart(part.placed); useProgram(); if (!verdict && !checking) checkCut(); renderCard(); cuts.render(); sizes.render(); renderDock(state); }
async function makeModel(m) {
  if (modelId === m.id || (state && isLive(state))) return;
  modelId = m.id;
  if (!(await post('/api/ai', { action: 'model_take', id: m.id })).ok) return;
  const d = { model: m, file: m.name, units: m.units, busy: '', errors: [] };
  drawing = d;
  sayDrawing(d, 'Building the part');
  const back = async (what) => {
    if (d !== drawing) return;
    if (wanted && fixes < FIXES && ai && ai.state === 'IDLE') {
      fixes += 1;
      sayDrawing(d, CORRECTS);
      const r = await sendAi({ action: 'send', mode: 'auto', text: `${FOUND} the part ${m.name} could not be made: ${what.slice(0, 5).join('; ').slice(0, 1200)}. Correct the program: call model_part again with the whole corrected Python, under the same name. If no side gets straight to what has to be cut, say so instead. The request was: ${wanted.text}` });
      if (r.ok) return;
    }
    if (d === drawing) sayDrawing(d, '', what);
  };
  const head = `from build123d import *\nfrom mill import *\n\nunits("${m.units}")\n`;
  const script = `${head}${m.python}\n\nsetup("top", origin="model")\n`;
  const k = m.units === 'mm' ? 1 / 25.4 : 1;
  const block = { min: [0, 0, -m.stock[2] * k], max: [m.stock[0] * k, m.stock[1] * k, 0] };
  let made, placed;
  try {
    const bytes = /\bstep\s*\(/.test(m.python) && part.step ? await (await fetch('/api/part/step')).arrayBuffer() : null;
    const r = await part.apart(script, bytes, () => d === drawing);
    if (d !== drawing) return;
    if (r.error) { await back([`the Python stopped${r.line ? ` at line ${r.line - head.split('\n').length + 1}` : ''}: ${r.error.split('\n').at(-1)}`]); return; }
    placed = placePart(r, r.setups[0], 'inch');
    const over = placed.bounds.max.some((v, i) => v > block.max[i] + 0.002) || placed.bounds.min.some((v, i) => v < block.min[i] - 0.002);
    if (over) { await back(['the part reaches outside the block: its left front top corner is X0 Y0 Z0, and all of the part lies at Z0 and below']); return; }
    const big = tooBig(block.max.map((v, i) => v - block.min[i]), await machineTravel());
    if (big) { sayDrawing(d, '', [big]); return; }
    await part.load();
    await nextFrame();
    const material = materialOf(m.material);
    if (!material) { sayDrawing(d, '', [`There is no cutting data here for ${m.material}: name a material that cuts like it`]); return; }
    sayDrawing(d, 'Making the program');
    const shop = await part.shop();
    made = await planFor(r, { ...shop, material, out: kindNow(), name: m.name, block }, howFar(d), () => d === drawing);
    if (d !== drawing) return;
    if (!made.ok) { await back(made.errors); return; }
    if (d !== drawing) return;
    const out = await post('/api/part', { title: part.title, script, setup: 'top', cam: { out: made.kind, material, name: m.name }, notes: notesOn(r, made), cuts: madeList(made),
      make: { ...madeWith(made, shop.tools, shop.library), model: m.id, name: m.name, kind: made.kind, text: made.program, units: m.units, stock: made.holdings ? { min: made.block.min.map((v) => v / k), max: made.block.max.map((v) => v / k) } : { min: [0, 0, -m.stock[2]], max: [m.stock[0], m.stock[1], 0] } } });
    if (!out.ok) { sayDrawing(d, '', [out.message]); return; }
    jobTools.made();
    d.name = String(out.part.title).replace(/\.[^.]*$/, '');
    show('stock');
    sayDrawing(d, 'Loading the program');
    setTimeout(() => { if (d.busy) sayDrawing(d, ''); }, 15000);
    if (program && program.title === out.part.title && String(program.version) !== String(state.prog_version)) return;
    info(`${d.name} is made`);
  } catch (e) { if (d === drawing) sayDrawing(d, '', [e.message]); }
}

// ------------------------------------------------------------------ its sizes, to change by hand
let travel = null;         // what the machine reaches, inches in X, Y, Z
machineTravel().then((t) => { travel = t; });
const AHEAD_MOST = 2000;          // ms: a part that takes longer to build is not begun before it is asked for
/** this page runs on the machine's own computer */
const ownComputer = () => !!state && state.backend === 'linuxcnc' && /^(localhost|127\.|\[?::1)/.test(location.hostname);
const sizes = createSizes($('sizes'), {
  el, keep, post, part, block: rawBlock, whole: () => wholeNow(), plan: planFor, info, notesOn, said: $('made'), far: () => renderDock(state),
  program: () => program,
  idle: () => !!state && !isLive(state),
  typing: () => builderSoon(), ahead: (made) => !!made && !isPhone() && !ownComputer() && goodLine() !== false && (made.took ?? made.ms) < AHEAD_MOST,
  covered: () => !hasCuts() || onCard(), takes: () => runs.real(stage.line.total),
  fits: (b) => tooBig(b.max.map((v, i) => v - b.min[i]), travel),
  open: (name) => openProgram(name),
  waits: () => gcodeWaits(),
  piece: (which) => stage.piece(which === 'first'),
  before: (face) => sides.before(face),
  mayReplace: (name) => ask(`${name} was changed by hand. Making it again loses those changes`, 'Replace it', 'Keep both'),
  changed: () => { renderDock(state); copies.render(); cuts.render(); holds.render(); sides.render(); bodies.render(); measure.render(); tight.render(); inspect.card(); runs.render(); jobTools.render(); here.marks(); },
  choices: () => tight.choices(cuts.choices()),
  job: () => jobLoaded(),
  plate: (choices, tools, more) => nest.again(choices, tools, more),
  anew: (script) => writtenAnew(script), checked: () => (checking ? { ok: null, text: 'Checking the cut against the part' } : verdict),
  show: showNew, first: (what) => showFirst({ file: program.title }, what),
  // (the part with its new sizes stays in the view until its program is there: useProgram())
  made(r) { drawing = null; jobTools.made(); letGo(); if (!newSizes) show('stock'); info(r.message); },
});
const copies = createCopies($('copies'), { el, part, sizes, block: rawBlock, mm, program: () => program, changed: () => renderDock(state), idle: () => !!state && !isLive(state), minutes: () => runs.real(stage.line.total),
  covered: () => !hasCuts() || onCard() || nest.on, others: () => plateWith(program.file || program.title) });
/** the drawing's program that is loaded makes several: so does the one that takes its place */
const copiesOf = (d) => (d.name && part.camKnown && stem(program) === d.name.toUpperCase().slice(0, 8) && String(part.cam.name).toLowerCase() === d.name.toLowerCase() ? copies.now : null);

const undercut = createUndercut({ part, stage, len, mm, show, block: () => block(), program: () => program, words: (n) => (tools.tools.find((t) => t.tool === n) || {}).comment, table: () => tools.units, leftOut: () => cuts.leftKeys() });
const holders = createHolders({ el, mm, len, stage, show, program: () => program, tools: () => inchTools(), holders: () => (tools.machine || {}).holders, asked: (n) => (outAsked(n) || {}).inches || 0, name: (n) => toolText(n), idle: () => !!state && !stage.busy && !stage.previewing, later: (f) => { stage.there().then(() => setTimeout(f, 60)); },          // (the picture of a program that was opened comes first)
  open: (n) => { toolOpen = n; showView('tools'); renderTools(); }, found: () => { renderCard(); if (hasCuts() && !$('tools').hidden) $('tools').replaceChildren(toolBox()); }, save: async (body) => { const r = await post('/api/tools', body); if (r.tools) { tools = r.tools; keep.set('tools-holders', JSON.stringify((tools.machine || {}).holders || null)); renderCard(); } return r.ok ? '' : r.message; } });
// how hard the cutter works: on its way in the view, along the time line, in the list of cuts (next_load.js)
loads = createLoad({ scale: $('load-scale'), band: $('tl-load'), button: $('b-load') }, { el, keep, stage, view: $('view3d'), program: () => (hasCuts() ? program : null), shown: () => !stage.previewing && !aside && !begun.on, known: () => part.known().catch(() => {}),
  inputs: () => { const material = cutsNow(), was = earlier.of === program ? earlier.cuts : null, toolsIn = (p) => Object.entries(p.tool_table || {}).map(([n, d]) => ({ tool: Number(n), diameter: Number(d) || 0, comment: (tools.tools.find((t) => t.tool === Number(n)) || {}).comment || '', profile: (p.tool_profiles || {})[n] || {} }));
    return { tools: inchTools(), material: material || 'aluminum', sure: !!material, spindle: part.spindle, maxRpm: part.maxRpm || tools.max_rpm || FALLBACK_RPM, force: (tools.machine || {}).force || 1, before: was ? { result: was.result, workpiece: was.workpiece, rows: was.rows, shift: was.shift, tools: toolsIn(was) } : null }; },
  waits: () => checking || !!sizes.busy, toolName: (n) => toolInfo(n), cutOf: (line) => { const c = cuts.cutAt(line); return c ? sentence(c.title) : ''; }, len, feed: (v) => (mm() ? `${Math.round(v * 25.4)} mm/min` : `${+v.toFixed(1)} in/min`), stock: () => show('stock'),
  // (what is being typed in the list stays: it says the new words once that is done)
  changed() { const at = document.activeElement; if (at && at.tagName === 'INPUT' && $('cuts').contains(at)) at.addEventListener('blur', () => setTimeout(() => cuts.render(), 0), { once: true }); else cuts.render(); if (hasCuts() && !onCard()) renderCard(); } });          // (and the card: whether a cutter works too hard)
if (window.ResizeObserver) new ResizeObserver(() => loads.band()).observe($('tl'));
// programs from elsewhere: only where the folder add-ons/programs-from-elsewhere is there
const beside = addOn('programs-from-elsewhere', { on: false, take: (p) => p, steps: programSteps, render() {}, ready: () => [] }, (m) => m.begin($, { el, post, say, info, program: () => program, again: () => loadProgram(), covered: () => onCard() || !program || !!preview, idle: () => !!state && !isLive(state), waits: () => gcodeWaits(), tools: () => tools, travel: () => travel, len, mm, show, stage,
  toLine(n) { if (go('gcode') === false) return; showLines('ngc'); gtext.goTo(n); stage.mark([n], true); }, changed() { renderReady(); renderDock(state); },
  relist() { if (!state || isLive(state) || state.sim.active) return; sections = beside.now.steps(program); steps = sections.flatMap((s) => s.steps); shown = current = null; renderSteps(); } }), () => { if (program) loadProgram(); });
const wholeCheck = createWholeCheck({ program: () => program, whole: () => wholeNow(), stations: () => stationsNow(), made: () => (part.title === (program || {}).title ? part.made : null), tools: () => inchTools(), len, mm, table: () => tools.units, leftKeys: () => cuts.leftKeys(),
  cuts: () => (part.cuts || {}).cuts || [], without: () => (part.cam.hold || {}).without || [], worker: (o) => leftAway(o, () => o.whole === wholeNow()), stage, show });
/** the ring that cuts the loaded program's part free (part_free.js), or null */
const ringNow = () => (part.title === (program || {}).title && !wholeNow() ? ringOf((part.cuts || {}).cuts) : null);
const freely = createFree({ el, cuts: (d) => (d.name && part.title === (program || {}).title && fileStem().toLowerCase() === d.name.toLowerCase() ? (part.cuts || {}).cuts : null), redraw: () => lieAnew() });
/** the card, and on that of a new part the box of how it is held, too */
function lieAnew() { renderCard(); const lie = drawing && drawing.asks && onCard() && $('card').querySelector('.lie'); if (lie) lie.replaceWith(lieBox(drawing, false)); renderDock(state); }
const clamps = createClamps({ moves: () => { const s = stationsNow(); return !program || !program.result ? [] : s.length ? program.result.segments.slice(s[0].from, s[0].to) : program.result.segments; }, el, keep, part, stage, info, mm, block, program: () => program, idle: () => !!state && !isLive(state) && !stage.busy, copies: (d) => (d ? copiesOf(d) : copies.now), sizeOf: (d) => boxOf(d), redraw: () => lieAnew(),
  // (what stands on a new plate is not known before it is made)
  fresh: () => freshBlock(), drawing: () => (nest.open ? null : onCard() ? drawing : hasCuts() ? loadedDrawing() : null), shown: () => hasCuts() && !nest.open && !preview && !stage.previewing,
  past: () => (state && (state.sim.active || isLive(state)) ? Number(state.ngc_line) || 0 : stage.atLine || (lengths().from ? lengths().from.line : 0)) });
// ---- 2 Cuts, at the top: the tools it takes (cut_tools.js)
const cutTools = createCutTools($('cut-tools'), $('cuts'), {
  el, used: () => usedTools(), cuts: () => cuts.touched.rows, colour, clock, name: (n) => toolInfo(n) + madeOf(n), time: (n) => { const { at, bands } = stage.line; return bands.reduce((m, b) => m + (b.tool === n ? at[b.to] - at[b.from] : 0), 0); },
  lines: (n) => [...new Set((((program || {}).result || {}).segments || []).filter((s) => s.tool === n).map((s) => s.line))], mark: (lines) => stage.mark(lines, true), open: { get: () => toolsOpen, set: (v) => { toolsOpen = v; } },
});
const cuts = createCuts($('cuts'), {
  el, keep, part, colour, mm,
  taps: () => (tools.machine || {}).taps !== false,          // (threads are tapped, unless this shop mills them or something else is said for one)
  program: () => program,
  sections: () => sections,
  line: () => stage.line,
  hard: (ngc) => (loads ? loads.says(ngc) : null),
  toolName: (n) => toolInfo(n) + madeOf(n),
  // (in inches, whatever the table is in: a speed is kept with the size it was typed for)
  tools: () => tools.tools.map((t) => (tools.units === 'mm' ? { ...t, diameter: t.diameter / 25.4 } : t)),
  toolSize: (n) => { const t = tools.tools.find((x) => x.tool === n); return t ? t.diameter : 0; },
  // (of a whole part the view goes to the holding of the cut, where it has just been made)
  // (stay: pressed in the view, which stays where it is)
  mark(lines, stay) { stage.mark(lines, true); if (!stay && stage.stations.length && !(state && (isLive(state) || state.sim.on))) stage.scrubTo(lines.length ? stage.endOf(lines) : stage.rest()); },
  whole: { heading: (n) => holds.heading(n), leftOut: () => holds.leftOut((f) => sideOf(part.made ? part.made.setups[0] : { face: '+Z', origin: 'corner' }, f)) },
  linesOf: (list, all) => { const h = wholeNow() ? holdingsIn(program.gcode) : []; return h.length ? linesByHolding(list, all, h, linesOfCuts) : linesOfCuts(list, all); },
  drawn: () => cutTools.faint(),
  loaded: () => renderCard(),
  make: () => sizes.make(),
  take: (way, made, wish) => sizes.take(way, made, wish),
  money: () => toolMoney.ways(part.cam.material), moneyWords: (v) => toolMoney.cash(v),
  changed: () => { renderDock(state); renderCard(); copies.render(); here.marks(); },
  here: { on: () => here.on(), render: () => here.render(), away: () => here.away() },
  busy: () => !!sizes.busy,
  covered: () => !hasCuts() || onCard(),
  always: (q, words) => always(q, words),
  // what other tools would do to the job is worked out while somebody looks at the list, and never beside a program that runs
  tries: {
    // (a planner of its own begins: what the last one kept of a long planning goes first. And none beside Python: each of them can take some hundred megabytes)
    asked: async (changed, live) => { restNow(); const got = await sizes.asked(changed, live), w = got && wholeNow(); return w ? { ...got, o: { ...got.o, whole: (w.ways.find((q) => q.taken) || { id: 'own' }).id } } : got; },
    // (first the check of the cut: that is what somebody waits for)
    waits: () => (sizes.busy || part.building || checking || document.hidden || view !== 'make' || (level !== 'cuts' && !here.on()) || preview || !state || gtext.unsaved() ? '' : isLive(state) ? 'What each would change is worked out when the program has ended'
      : sizes.typed ? 'What each would change is worked out when the new sizes are made' : part.cam.nest ? 'What each would change is not worked out for a plate with different parts' : null),
    // (whole ways to make it: also while another section is looked at, so that they are there when somebody comes to the list)
    wholeWaits: () => (sizes.busy || part.building || checking || document.hidden || preview || !state || gtext.unsaved() || isLive(state) || sizes.typed ? '' : null),
    gentle: () => ownComputer(),
  },
  levels: () => (login.may() === 'run' ? tools.levels : undefined),
  short: (n) => sendLevels({ action: 'level', tools: [n], level: 'here' }).then(() => cuts.render()),
  job: () => jobLoaded(),
});
// what somebody has said in words about how it is cut (next_plan.js)
const plans = createPlan({ post, say, part, cuts: () => cuts, sizes: () => sizes, program: () => program, idle: () => !!state && !isLive(state) && !preview && !onCard(), front: () => showLevel('cuts') });
// what was pressed in the view, and what can be changed for it (next_here.js): the same choices as in the list
const here = createHere($('here'), { el, touched: () => cuts.touched, cells: () => (hasCuts() && !onCard() ? sizes.cells : []), type: (id, text) => sizes.type(id, text), spec: () => (hasCuts() && !onCard() ? part.spec : null), units: () => (((part.spec || {}).units || (part.made || {}).units) === 'mm' ? 1 / 25.4 : 1), say: (v) => String(+(v * (mm() ? 25.4 : 1)).toFixed(mm() ? 2 : 3)), toolName: (n) => toolInfo(n), colour,
  dirty: () => sizes.dirty, busy: () => !!sizes.busy, make: () => sizes.make(), drop() { cuts.touched.drop(); if (sizes.typed) sizes.drop(); }, marks: (list) => stage.setMarks(list), may: () => login.may() === 'run',
  phone: () => (window.matchMedia('(max-width: 760px)').matches ? { room: document.body, low: $('dock').offsetHeight } : null),
  list(key) { showLevel('cuts'); if (key) { cuts.touched.look(key); $('cuts').querySelector('[data-open]')?.scrollIntoView({ block: 'nearest' }); } } });
// how a whole part is held: the ways to choose from, and what stands over the cuts of each holding (next_whole.js)
/** minutes on the time line, of holding n (one of its parts, where it is made part by part) or of the whole program */
const holdingTakes = (n) => { const { at, total } = stage.line, s = n && stage.stations.find((q) => q.h.n === n); return !n ? total || 0 : s && s.to < at.length ? at[s.to] - at[s.from] : 0; };
const holds = createHolds($('holds'), { el, doubted: () => !checking && !!verdict && verdict.ok === false, whole: () => (hasCuts() && !onCard() ? wholeCheck.as(wholeNow()) : null), hold: () => part.cam.hold || null, busy: () => !!sizes.busy || sizes.dirty || (!!state && isLive(state)), minutes: (m) => longTime(m), takes: (n) => holdingTakes(n),
  make: async (hold) => { if (await withoutIt()) sizes.held(hold); }, runs: () => login.may() === 'run', files: asFiles, vise: () => (tools.machine || {}).vise || null, tellVise: () => { showView('shop'); $('tl-vise').open = true; $('tl-vise').scrollIntoView({ block: 'nearest' }); },
  jaws: (h) => besideIt({ jaws: h }),
  plate: (h) => plateFor(h),
  go(k) { if (!(state && (isLive(state) || state.sim.on))) stage.scrubTo(stage.startOf(stage.stations.findIndex((s) => s.h.n === k + 1))); } });
/** the vise of this shop, kept with its tools; '' or what is wrong with it */
async function viseIs(vise) {
  const r = await post('/api/tools', { action: 'vise', vise });
  if (r.tools) { tools = r.tools; keep.set('tools-vise', JSON.stringify((tools.machine || {}).vise || null)); }
  if (r.ok) { stage.setVise(); renderShop(); cuts.render(); holds.render(); renderReady(); renderDock(state); }
  return r.ok ? '' : r.message;
}
const viseCtx = { el, mm: () => tools.units === 'mm', vise: () => (tools.machine || {}).vise || null, save: viseIs };
/** a tool's speed for good, in this material and for this kind of work; false: not kept */
async function always(q, words) {
  const r = await post('/api/tools', { action: 'mine', dia: (tools.tools.find((t) => t.tool === q.tool) || {}).diameter / (tools.units === 'mm' ? 25.4 : 1), ...q });
  if (r.tools) { tools = r.tools; keep.set('tools-mine', JSON.stringify((tools.machine || {}).mine || {})); }
  if (!r.ok) { say(r.message); return false; }
  if (q.rpm || q.feed) { info(`New programs take that for ${words}`); return true; }
  await part.newTools();
  info(`The planner's speed again for ${words}`);
  sizes.again(null);
  return true;
}

const runs = createRuns($('runs'), {
  el, post,
  get: (url) => askTill(() => get(url), (r) => !!r && Array.isArray(r.runs)),
  program: () => program,
  idle: () => !!state && !isLive(state) && !sizes.busy,
  covered: () => !hasCuts() || onCard(),
  stops: () => lengths().stops || [],
  begun: () => !!lengths().from,
  moved: () => [clamps.stop, ...holdingsIn((program || {}).gcode).map((h) => h.stop)],
  // the zero has to be set, as for any start in the middle: without it that comes first, and then this is asked
  async begin(at) { if (!ready.zero) ready.wish = at.line; else if (!await beginWith(at)) return; showView('ready'); },
  cutsOf: (tool) => cuts.madeBy(tool),
  material: () => part.cam.material,
  use: (list) => cuts.speeds(list),
  always,
  line: () => stage.line,
  change: () => (tools.machine || {}).change ?? 2,
  broke: (run) => toolMoney.broke(run),
  takes: (minutes) => changeTakes(minutes).then(() => { if (view === 'runs') runs.renderAll($('runs-all')); }),
  all: () => showView('runs'),
  open: (name) => openProgram(name),
  changed() { renderCard(); $('cat-runs').hidden = !runs.any; if (view === 'runs') runs.renderAll($('runs-all')); renderTook(); loadShop(); },
});
// ---- what only the shop can say (shop_facts.py): what its work costs, and how long a cutter has been in and is good for
let shop = null, shopNo = 0;           // {price, wear}; an answer that was asked for before a newer one came is not used
const soldAs = () => (part.title === (program || {}).title && part.camKnown ? part.cam.material : ''), cutsNow = () => soldAs() || (block() && block().material && materialOf(block().material)) || '';
function tookShop(got) {
  const had = !!shop && Object.keys(shop.price).length > 0;
  if (state && state.backend === 'mock') for (const [k, v] of Object.entries(toKeep(shop, got))) keep.set(k, v);
  shop = got;
  shopNo += 1;
  if (state && state.backend === 'mock' && (had || Object.keys(got.price).length)) keep.set('shop-price', JSON.stringify(got.price));       // (the online copy starts anew each time: what is kept is not written over with nothing)
  // (and what its tools cost, how long they last)
  if (state && state.backend === 'mock' && got.costs && (Object.keys(got.costs.tools).length || keep.get('shop-costs', ''))) keep.set('shop-costs', JSON.stringify({ tools: got.costs.tools, life: got.costs.life, by: got.costs.by }));
  price.render();
  stockShelf.render();
  if (view === 'shelf') stockShelf.list();
  firstTime();
  if (view === 'tools' && toolOpen === null && !toolMoney.busy()) keepScroll(renderTools);
  if (view === 'toolcost') toolMoney.render($('tc-all'));
  renderReady();
  renderDock(state);
}
async function loadShop() {
  const no = (shopNo += 1);
  let got = await askTill(() => get('/api/shop'), (r) => !!(r && r.price), () => no === shopNo);
  if (!got || no !== shopNo) return;
  const kept = state && state.backend === 'mock' && !Object.keys(got.price).length ? keep.get('shop-price', '') : '';
  if (kept && kept !== '{}') try { got = (await post('/api/shop', { ...JSON.parse(kept), action: 'price' })).shop || got; } catch { /* nothing that can be read */ }
  if (state && state.backend === 'mock' && login.may() === 'run') for (const body of toTell(got, (k) => keep.get(k, ''))) got = (await post('/api/shop', body)).shop || got;
  const said = state && state.backend === 'mock' && got.costs && !Object.keys(got.costs.tools).length ? keep.get('shop-costs', '') : '';
  if (said) try { got = (await post('/api/shop', { ...JSON.parse(said), action: 'costs' })).shop || got; } catch { /* nothing that can be read */ }
  tookShop(got);
}
const wear = createWear({ el, post, say, info, ask, shop: () => shop, took: tookShop, program: () => program, line: () => stage.line, from: () => (lengths().from || {}).line || 0, real: (m) => runs.real(m), measured: (n) => knows(n), why: (n, done) => toolMoney.why(n, done) });
// what the tools cost, what wears and what breaks (next_tool_money.js)
const toolMoney = createToolMoney({ el, post, say, info, shop: () => shop, took: tookShop, tools: () => tools.tools.map((t) => ({ tool: t.tool, diameter: t.diameter / (tools.units === 'mm' ? 25.4 : 1), comment: t.comment, edge: tools.mills })), out: () => tools.out || [], name: (n) => toolInfo(n),
  needs: () => { const segs = ((program || {}).result || {}).segments || []; return stage.line.at.length === segs.length + 1 ? needsOf(stage.line, segs) : new Map(); }, cutsOf: (n) => cuts.madeBy(n), cutAt: (line) => cuts.cutAt(line), material: cutsNow, runs: () => runs.mill, own: () => runs.own, real: (...a) => runs.real(...a), program: () => program,
  always, mine: (n, material, group) => ((tools.machine || {}).mine || {})[`${n} ${material} ${group}`] || null, piece: (m) => price.piece(m), measured: (n) => knows(n), prices: () => { $('tl-find').value = ''; toolOpen = null; showView('tools'); }, redraw: () => { if (view === 'tools') keepScroll(renderTools); } });
/** what a price goes by comes in several answers: until all of them are there, none is said. arrived: which of them are, for the program that was opened last (one that gets a design meanwhile is still the same) */
let arrived = { part: false, runs: false, sides: false };
const keptNow = () => (program && Object.values(arrived).every(Boolean) && 'machine' in tools && shop ? { ...keptOf(program), material: soldAs() } : null);
const keptOf = (p) => (part.title === p.title ? { cuts: (part.cuts || {}).cuts || null, whole: wholeNow() } : { cuts: null, whole: null });
/** all of it is there: the shop's own numbers, too. false: it did not come */
async function priceReady() {
  const there = () => 'machine' in tools && !!shop && !!program && (!hasCuts() || !!keptNow());
  for (const until = Date.now() + 20000; !there(); await new Promise((r) => { setTimeout(r, 60); })) if (Date.now() > until) return false;
  return true;
}
const price = createPrice($('price'), { el, get, post, say, info, shop: () => shop, took: tookShop, program: () => program, block, line: () => (stage.timed === ((program || {}).result || {}).segments ? stage.line : null), machine: () => tools.machine, real: (...a) => runs.real(...a), kept: keptNow,
  family: () => sides.family, missing: () => sides.missing, quote: (item) => papers.add(item), copies: () => copies.now, mm, covered: () => !hasCuts() || onCard(), tools: { cost: (...a) => toolMoney.cost(...a), rows: (...a) => toolMoney.rows(...a) } });
// ---- the shelf: bars, plates and offcuts (next_shelf.js), and the piece that the part on the card is best cut from
const inUnit = (d) => (d.units === 'mm' ? 25.4 : 1);
const stockShelf = createShelf({ piece: $('shelf-piece'), done: $('shelf-done'), list: $('shelf-list') }, {
  el, post, say, info, ask, mm: () => unitNow() === 'mm', shop: () => shop, took: tookShop, vise: () => viseCtx.vise(), travel: () => machineTravel(), may: () => login.may() === 'run', busy: () => !!sizes.busy || (!!state && isLive(state)),
  need() {
    const fresh = onCard(), d = nest.open ? null : fresh ? drawing : program && !(program.origin || {}).other_side && !copies.now ? loadedDrawing() : null;
    if (!d || d.busy || d.model || d.second || (!fresh && !d.own && !(d.form && d.name)) || copiesOf(d)) return null;
    const b = boxOf(d) || (!fresh && part.own ? part.own.bounds : null), k = boxOf(d) ? inUnit(d) : 1;
    return b && [...b.min, ...b.max].every(Number.isFinite) && { of: d, part: b.max.map((v, i) => (v - b.min[i]) / k), under: underPart(d.grip, d.units) / inUnit(d), material: d.material, held: d.grip ? 'vise' : d.clamps ? 'clamps' : '', mm: d.units === 'mm', made: !fresh };
  },
  make(d, size) { d.size = size.map((v) => String(+(v * inUnit(d)).toFixed(d.units === 'mm' ? 2 : 4))); d.way = 'own'; clamps.again(); makeAgain(d); },
  now: () => (hasCuts() && part.title === program.title ? { name: String(program.file || program.title).replace(/\.[^.]*$/, '').toUpperCase(), block: rawBlock(), version: program.version, material: soldAs(), whole: !!wholeNow(), program } : null),
  run: () => runs.newest,
});
// ---- the first set-up (next_first.js): it opens by itself where there is a machine and nobody has said anything of the shop yet
const firstSetup = createFirst($('first'), $('first-offer'), {
  el, say, info, tools: () => tools, shop: () => shop, unit: () => unitNow(), setUnit: (u) => keep.set('unit', u), state: () => state, real: () => !!state && state.backend === 'linuxcnc', travel: () => machineTravel(), may: () => login.may() === 'run',
  get vise() { return viseCtx; },
  set: { change: (m) => changeTakes(m, false), places: (count) => sendLevels({ action: 'places', count }), spindle: (q) => spindleIs(q), force: (v) => cutsHard(v, false), against: (on) => cutsAgainst(on, false), coolant: (of) => coolantIs(of, false) },
  async keep(said) { const r = await post('/api/shop', { action: 'first', ...said }); if (r.shop) tookShop(r.shop); if (!r.ok) say(r.message); },
  setup: (body) => post('/api/setup', body),
  haveTools: (some, on) => haveTools(some, on),
  openTools(what) { toolsFrom = 'first'; showView('tools'); bringing = { sets: { sets: true }, file: {} }[what] || null; renderBring(); if (what === 'add') { toolOpen = 0; renderTools(); } },
  shelf: { words: () => stockShelf.words(), show: () => showView('shelf') }, close: () => showView(firstFrom), show: () => showView('first'),
});
// ---- the public page: what this is, and what to try (welcome.js)
/** plays the cut; somebody who was quicker than the page sees it as soon as the program is there, until they press something else */
function watchIt() {
  let sure = 0, tries = 0;
  const t = setInterval(() => { if (playing) sure += 1; else { sure = 0; play(true); } if (sure > 5 || (tries += 1) > 60) clearInterval(t); }, 500);
  addEventListener('pointerdown', () => clearInterval(t), { once: true, capture: true });
  // (on a phone the view has the whole height for it, and what lies under it comes back when it is done)
  if (innerWidth <= 760 && !$('main').classList.contains('noside')) { side(false); watched = true; }
  play(true);
}
const welcome = createWelcome($('welcome'), {
  el, here: !!window.publicCopy, keep, watch: watchIt, own: () => newPart(), open: (name) => openProgram(name),
  size() { showView('make'); showLevel('idea'); const all = [...$('sizes').querySelectorAll('input')], q = all.find((i) => /height/i.test(i.getAttribute('aria-label') || i.closest('label')?.textContent || '')) || all[0]; if (q) { q.scrollIntoView({ block: 'center' }); q.focus(); q.select(); } },
});
welcome.render();
let offered = false;
function firstTime() {
  if (!window.publicCopy) firstSetup.offer();          // (there it is in the menu: nobody who only looks has a shop here)
  if (offered || !state || !shop || !tools.said) return;
  offered = true;
  if (state.backend === 'linuxcnc' && login.may() === 'run' && firstSetup.isNew && view === 'make' && !drawing && !isLive(state) && !state.sim.active) showView('first');
}
// ---- quotes and invoices (papers.py), from Price and from the menu
let papersFrom = 'make';
const papers = createPapers($('papers'), { el, get, post, say, info, ask, save: saveFile, show: () => showView('papers'), price: () => (shop || {}).price || {}, machine: () => tools.machine, real: (...a) => runs.real(...a), tools: (...a) => toolMoney.cost(...a), ready: priceReady,
  here: () => (program && program.title ? { name: program.file || program.title, size: part.title === program.title && part.own && !nest.on ? sizeText(part.own.bounds, mm()) : '', picture: () => wholePicture(() => ($('stage').getClientRects().length ? stage.picture() : (part.title === program.title && part.small) || '')) } : null),          // (on a phone the paper covers the view)
  sheet: (own) => ownSheet(own), shown: (own) => !!sheet && sheet.own === own, changed: () => jobs.load(), dayList: DAY_LIST, item: () => price.item(), toPrice: () => { showView('make'); go('gcode'); showLines('sum'); price.change(); } });
$('b-papers').onclick = () => showView('papers');
$('papers-close').onclick = () => showView(papersFrom);
// ---- today's jobs (jobs.py): a line over the card while there is a list, and the list under Programs
let jobsFrom = 'make';
// (hidden for now: switches.js. Then nothing of it is on the page, and nothing asks for it)
for (const q of all('[data-day-list]')) if (!DAY_LIST) q.remove(); else if (q.id === 'cat-day') q.hidden = false;
const jobs = !DAY_LIST ? { any: false, day: null, load() {}, render() {}, renderLine() {}, tools() {}, onState() {} } : createJobs({ line: $('day'), list: $('day-list') }, { el, get, post, say, info, ask, state: () => state, program: () => program, idle: () => !!state && !isLive(state) && !sizes.busy, may: () => login.may() === 'run',
  machine: () => tools.machine, mm: () => tools.units === 'mm', toolName: (n) => (tools.tools.some((t) => t.tool === n) ? toolInfo(n) + madeOf(n) + ((tools.out || []).includes(n) ? ', not in the shop' : '') : 'not in the tool table'), others: (was, rows) => othersNow(was, rows.map(([t]) => t), Object.fromEntries(rows.map(([t, , deep]) => [t, deep]))), open: (file) => openProgram(file), show: () => showView('jobs'), sheet: (q) => ownSheet(q),
  fits: (size) => !tooBig(size, travel) && (!!travel || Math.max(...size) <= 24), inside: () => nest.inside, placed: (at) => sendLevels({ action: 'places', in: at, loaded: true }).then((ok) => ok && jobs.load()),
  begin: (q) => beginBatch(q, { get, partIn, nest, copies, say, open: (file) => openProgram(file), program: () => program, wait: (ms) => new Promise((ok) => { setTimeout(ok, ms); }) }).catch((e) => say(e.message)),
  changed() { $('day-sheet').disabled = !jobs.any; run.render(); } });
if (DAY_LIST) {
  $('cat-day').onclick = () => showView('jobs');
  $('cat-for-day').onclick = () => jobs.add(chosen);
  $('day-close').onclick = () => showView(jobsFrom);
  $('day-sheet').onclick = () => jobs.sheet();
  setInterval(() => { if (jobs.any && !document.hidden) { if (state && isLive(state)) jobs.load(); else jobs.render(); } }, 60000);         // (what is left, and until when)
}
let runsFrom = 'make';
$('cat-runs').onclick = () => showView('runs');
$('runs-close').onclick = () => showView(runsFrom);
$('tc-close').onclick = () => showView('tools');
$('tc-save').onclick = () => saveFile('tool costs.csv', toolMoney.csv(), 'text/csv');
$('tl-cost').onclick = () => showView('toolcost');
$('tl-prices').onclick = () => { toolMoney.quick = !toolMoney.quick; toolOpen = null; renderTools(); };
$('runs-save').onclick = () => saveFile('runs.csv', runs.csv(), 'text/csv');

const alerts = createAlerts($('call-bar'), $('call-me'), { el, keep, post, get, say, info, may: () => login.may(), awake: () => !!run && run.on && !!state && isLive(state) });
// photos of the clamped part (next_photos.js): in Get ready, at a turn, in the big view, and all of them in 3 Program
const photos = createPhotos($('photos'), { el, get, post, say, info, ask, may: () => login.may() === 'run', program: () => (hasCuts() ? program.file || program.title : ''), many: () => (wholeNow() ? wholeNow().holdings.filter((h) => h.ok).length : 1),
  changed() { renderReady(); if (view === 'machine' && state) renderRun(state); run.render(); if (sheet && !sheet.own) setupSheet(); } });
// what a size may be off, the stop to measure before the last cuts, and the size report (next_tight.js)
const tight = createTight($('tight'), {
  el, keep, part, sizes, program: () => program, stem: () => fileStem(), busy: () => !!sizes.busy,
  covered: () => !hasCuts() || onCard() || nest.on, changed: () => { renderDock(state); renderCard(); },
  report: (own) => ownSheet(own), checks: async () => machineOf((await get('/api/check')).results),
});
const measure = createMeasure($('measure'), {
  el, part, sizes, mm, post, info, plate: () => nest.measurable(),
  program: () => program,
  tools: () => tools,
  toolName: (n) => toolInfo(n),
  took: (t) => { tools = t; renderBands(); },
  async settled() { for (let i = 0; i < 60 && (i < 3 || (state && tools.version !== undefined && state.tools_version !== tools.version) || heldKey !== progKey); i++) await new Promise((r) => setTimeout(r, 100)); },
  idle: () => !!state && !isLive(state),
  covered: () => !hasCuts() || onCard(),
});
const sides = createSides($('sides'), {
  el, part, info,
  program: () => program,
  sizes: () => sizes,
  // what the first program leaves for the opposite side is known when its cut is checked
  turn: () => (verdict && !(program.origin || {}).other_side ? { needed: !!verdict.turn, partial: !!verdict.leaves } : null),
  checked: () => !!verdict && !checking,
  open: (file) => openProgram(file),
  one: () => sizes.again(null),
  waits: () => gcodeWaits(),
  whole: () => !!wholeNow(),
  idle: () => !!state && !isLive(state),
  covered: () => !hasCuts() || onCard() || nest.on || !!wholeNow(),
  arrived: () => price.render(), may: () => mayLeave(),
  changed: () => { renderCard(); renderDock(state); },
});
/** what was typed or chosen for this program and is not made yet: it would be gone with another program */
const typedHere = () => [tight.dirty && 'sizes that must be right', nest.waiting.get() && 'the plate', formWaits.get() && 'the part\u2019s form', copies.waits && copies.waits.replace(/^Make /, ''), sizes.dirty && (cuts.dirty ? 'the changes in the list of cuts' : sizes.called), jobTools.dirty && 'the tools for this job', lieChanged() && 'how it is held'].filter(Boolean);
/** and it is kept with its part (next_waiting.js) */
const LIES = ['up', 'turn', 'body', 'by', 'material', 'grip', 'way', 'size', 'out', 'clamps', 'asked'];
let liesLast = { of: null, v: null };          // (while something else is on the card nothing can be read there: it is as it was)
const liesNow = () => (lieChanged() ? Object.fromEntries(LIES.filter((k) => lying[k] !== undefined).map((k) => [k, lying[k]])) : null);
const lies = { get() { if (lying && program && lying.asIsOf === program.version) liesLast = { of: program.version, v: liesNow() }; return program && liesLast.of === program.version ? liesLast.v : null; }, put(v) {
  if (!v) { readBack = { key: '' }; flatOf = { key: '', d: null }; renderCard(); return true; }
  if (!lying || lying.busy || !program || lying.asIsOf !== program.version) return false;
  for (const k of LIES) if (k in v) lying[k] = v[k];
  lying.open = true;
  renderCard();
  renderDock(state);
  return true;
} };
const waiting = createWaiting({ get, post, box: { get: (n) => { try { return JSON.parse(keep.get(`waits ${n}`, 'null')); } catch { return null; } }, put: (n, v) => keep.set(`waits ${n}`, v ? JSON.stringify(v) : ''), of: () => { let h = 0; for (const c of program.gcode || '') h = (h * 31 + c.charCodeAt(0)) | 0; return h; } }, title: () => (program && hasCuts() ? program.file || program.title : ''), version: () => program.version, may: () => login.may() === 'run', busy: () => !!sizes.busy || !!nest.working || !!(drawing && drawing.busy),
  aside: () => begun.on, told: (name) => info(`What you set up for ${shownName(name)} is here again. It is not made yet`),
  parts: { form: formWaits, tight: tight.waiting, plate: nest.waiting, sizes: sizes.waiting, cuts: cuts.waiting, copies: copies.waiting, job: { get: () => jobTools.waiting.get(), put: (v) => jobTools.waiting.put(v) }, lies } });
const history = createHistory($('hist'), { el, get, post, ask, say, info, title: () => (program && hasCuts() ? program.file || program.title : ''), may: () => login.may() === 'run', idle: () => !!state && !isLive(state), showing: () => view === 'project',
  leave: () => !gcodeWaits() && withoutIt(),
  planned: () => ({ minutes: stage.line.total || 0, tools: usedTools().map((n) => [n, toolInfo(n)]) }), picture: () => wholePicture(() => (preview || aside || stage.busy || playing || /^(programs|project)$/.test(view) ? '' : stage.picture())),
  look: (p, name) => (p ? lookAtState(p, name) : endPreview()), brief: () => false, open: (file) => openProgram(file), changed: () => { if (view === 'programs') loadCatalog(); } });
/** a picture of the cut that is kept: with what every holding cuts in it, so it waits until the view can draw that; '' when another program is open by then */
// (never beside the check of the cut: for either the display has to be done with all it was given, and with a long program that takes seconds. Who wants a picture asks again)
async function wholePicture(take) { const was = program; if (checking) return ''; await stage.whole(); if (checking) return ''; return program === was ? take() : ''; }
/** the small picture of the finished part, in the button at the top and beside each program (small_pictures.py) */
const small = createSmall($('prog-from'), { get, post, may: () => login.may() === 'run', open: () => (hasCuts() && !begun.on ? { name: program.file || program.title, version: program.version } : null),
  part: () => (part.title === program.title || part.title === program.file ? part.small : null), cut: () => (preview || aside || playing || checking || stage.busy ? null : stage.cutField(160)) });
const nameless = (p) => String(p.file || p.title || '').replace(/\.[^.]*$/, '');
/** an earlier state in the view, as a program of the list is looked at */
function lookAtState(p, name) {
  if (view !== 'project' || (state && (state.sim.active || isLive(state)))) return;
  if (playing) play(false);
  if (stage.showing !== 'stock') show('stock');
  chosen = '';
  renderCatalog();
  preview = { name };
  stage.setSource(p.result && p.result.segments.length ? { ...p, preview: true } : null);
  renderBands();
  render(state);
}
/** a program beside this one, for another side or its jaws; null: they stay with what is not made yet */
const besideIt = async (how) => (await mayLeave() ? sizes.beside(how) : null);
const mayLeave = () => leaveFirst();
/** the same project is made again, or goes back to an earlier state, and what is typed would not be in it */
async function withoutIt() { const list = typedHere(); return !list.length || ask(`Not made yet: ${list.join(', ')}. Go on without that?`, 'YES: WITHOUT IT'); }

// ------------------------------------------------------------------ saved or not (next_save.js): one word beside the name, one sheet before another project takes its place
const saveSheet = createSaveSheet($('save-first'), { el, page: $('app'), file: () => saveAsFile() });
let dropped = null;          // Don't save was said: {name, key: of what, set: what was saved of it before}
/** a part that is begun and that nobody has saved */
const begunHere = () => (begun.on && begun.kind === 'block' && drawing && drawing.form && !drawing.busy && !waitBuild() && isBegun(drawing) && formText(drawing) !== drawing.savedText ? drawing : null);
/** what of the open project is not saved, in words; []: all of it is */
function notSaved() {
  if (begun.on) return begunHere() ? ['the part you have begun'] : [];
  if (!program || (!hasCuts() && !program.unsaved)) return [];
  const list = waiting.unsaved ? typedHere() : [];
  return [gtext.unsaved() && 'what you typed in the G-code', (typed.unsaved() || program.unsaved === 'text') && !program.givenUp && 'the changes in its text', program.unsaved === 'new' && 'the program', ...(list.length ? list : waiting.unsaved ? ['what you set up for it'] : [])].filter(Boolean);
}
function renderSaved() {
  const word = login.may() === 'run' ? savedWord({ open: begun.on ? !!begunHere() || !!(drawing && drawing.savedText) : hasCuts(), what: notSaved() }) : null, at = $('prog-saved');
  at.hidden = !word;
  setText('prog-saved', word ? word.text : '');
  setClass(at, word ? word.tone : '');
  $('b-save').hidden = !word || !word.tone;
  if (view !== 'project') return;
  setText('own-name', hasCuts() ? shownName(program.file || program.title) : '');
  $('own-name').title = hasCuts() ? program.file || program.title : '';
  setText('own-saved', !word ? '' : word.tone ? `Not saved: ${listed(notSaved())}` : 'Saved');
  setClass($('own-saved'), word ? word.tone : '');
  $('own-save').hidden = !word || !word.tone;
}
let savedTid = 0;
function savedSoon() { if (!savedTid) savedTid = setTimeout(() => { savedTid = 0; renderSaved(); }, 200); }          // (the state comes many times a second)
const askName = () => (begun.on ? (drawing.file && drawing.file !== 'Plate' ? cleanName(drawing.file) : 'PART') : program.unsaved === 'new' ? cleanName(nameless(program)) || 'PART' : undefined);
/** all of the open project is kept as it is now; name: for one that has none. true: it is */
async function saveAll(name = '') {
  if (begun.on) {
    const d = begunHere();
    if (!d) return true;
    let called = name;
    if (called !== d.savedAs) for (let i = 2, all = keptParts().map((q) => q.name.toLowerCase()); all.includes(called.toLowerCase()); i += 1) called = `${name}_${i}`;
    d.file = called;
    const text = formText(d);
    if (!putKept([{ name: called, text }, ...keptParts().filter((q) => q.name !== called && q.name !== d.savedAs)])) { say('The browser has no room to keep it'); return false; }
    [d.savedAs, d.savedText] = [called, text];
    draft.save(d);
    info(`${called} is saved. It is under + New`);
    return true;
  }
  if (gtext.unsaved() && !await gtext.put()) { openGcode('It is not saved: this line has to be put right first'); return false; }
  if (typed.unsaved() && !await typed.put()) { openText(); return false; }
  if (program.is_dp) {
    const r = await post('/api/catalog', { action: 'save_open', name: program.unsaved === 'new' ? name : '' });
    if (!r.ok) { say(r.message || 'It is not saved'); return false; }
    program.unsaved = '';
    // (an example's text goes into a program of its own, and that one is open then: what comes next waits for it)
    for (let i = 0; i < 80 && r.name && !isLoaded(nameless({ file: r.name })); i += 1) await new Promise((ok) => { setTimeout(ok, 100); });
  }
  if (!await waiting.save()) { say('What you set up is not saved: no answer from the service'); return false; }
  return true;
}
async function saveProject() {
  if (login.may() !== 'run') return;
  if (askName() !== undefined && !(begun.on && drawing.savedAs)) { const got = await saveSheet.ask({ name: begun.on ? 'this part' : shownName(program.file || program.title), what: notSaved(), newName: askName(), only: true }); if (!got || !got.save) return; if (await saveAll(got.name) && !begun.on) info('Saved'); } else if (await saveAll(begun.on ? drawing.savedAs : '') && !begun.on) info(typedHere().length ? 'Saved, with what is not made yet' : 'Saved');
  renderDock(state);
}
/** Another project is about to take the place of this one, or a new one is begun: true: go on. It asks once, and only where something is not saved */
async function leaveFirst() {
  const what = notSaved();
  if (!what.length || login.may() !== 'run') return true;
  const key = JSON.stringify([program && program.version, begun.on, what, begun.on ? formText(drawing) : waiting.snap()]);
  if (dropped && dropped.key === key) return true;
  if (!$('here').hidden) here.close();
  const got = await saveSheet.ask({ name: begun.on ? 'the part you have begun' : shownName(program.file || program.title), what, newName: begun.on && drawing.savedAs ? undefined : askName(), file: !begun.on && !!window.publicCopy });
  if (!got) return false;
  if (got.save) { const ok = await saveAll(got.name || (begun.on ? drawing.savedAs : '')); renderDock(state); return ok; }
  if (begun.on) { draft.drop(); drawing = null; renderCard(); return true; }
  await gtext.drop();
  if (typed.unsaved()) typed.drop();
  dropped = { name: program.file || program.title, key: JSON.stringify([program.version, false, notSaved(), waiting.snap()]), set: waiting.savedSet };
  return true;
}
async function saveAsFile() {
  const r = await get(`/api/catalog/pack?name=${encodeURIComponent(program.file || program.title)}`);
  if (r.ok) saveFile(r.name, JSON.stringify(r.file), 'application/json'); else say(r.message);
}
/** the G-code as it is saved: with the version that made it, unless somebody brought it in from elsewhere */
const gcodeFile = () => (!program.is_dp && fromOf(program.origin).includes('gcode') ? program.gcode : stamped(program.gcode));
// "Report a problem", in the menu: what goes with it (help/next_report.js)
setText('about-version', `Version ${versionIn()}${/-test/.test(versionIn()) ? ', a test version' : ''}`);
const report = createReport({ el, keep, main: $('main'), agent: navigator.userAgent, close: () => help.close(),
  now() {
    const where = window.publicCopy ? 'online' : state && state.backend === 'mock' ? 'demo' : state && state.real === false ? 'pretended' : 'mill';
    if (begun.on) return { where, name: (drawing && (drawing.savedAs || drawing.name)) || 'a new one', kind: 'begun, not made yet', gcode: '', file: '' };
    if (!program || !program.title) return { where, name: '', gcode: '', file: '' };
    return { where, name: program.file || program.title, kind: program.is_dp ? 'conversational' : 'G-code', gcode: program.gcode, file: fromOf(program.origin).includes('gcode') ? 'program' : 'part' };
  },
  // (GitHub takes no .millpart and no .ngc: with .json and .txt behind it, it does)
  async save(what) {
    if (what === 'program') { saveFile(`${program.file || program.title}.txt`, program.is_dp ? (program.lines || []).join('\n') : gcodeFile()); return; }
    const r = await get(`/api/catalog/pack?name=${encodeURIComponent(program.file || program.title)}`);
    if (r.ok) saveFile(`${r.name}.json`, JSON.stringify(r.file), 'application/json'); else say(r.message);
  }, say });
$('b-report').onclick = () => report.open();
$('b-save').onclick = $('own-save').onclick = () => saveProject();
$('own-file').onclick = saveAsFile;
const before1 = createBefore($('before'), { el, open: (name) => openProgram(name) });
const browserBack = createWayBack({ win: window, on: () => begun.on && !begun.sent && !(drawing && drawing.busy), back: () => { if (view === 'make') begun.back(); else showView('make'); } });
/** a new part, from wherever: asks first about the open one */
async function newPart() { if ((state && (isLive(state) || state.sim.active)) || sizes.busy || nest.working || !notSaved().length) { begun.open(); return; } if (await leaveFirst()) begun.open(); }
// what is opened at the foot of a list opens out of sight, and it looks as if nothing had come of the press: the list goes up as far as it is needed
document.addEventListener('click', (e) => {
  const d = e.target.closest && e.target.closest('summary') && e.target.closest('details'), box = d && !d.open && d.closest('.scroll');
  if (box) setTimeout(() => { if (d.open && d.isConnected) d.scrollIntoView({ block: d.offsetHeight > box.clientHeight ? 'start' : 'nearest', behavior: 'smooth' }); }, 120);
});
// "Leave it as it was", wherever it stands, takes away in one press what was typed or chosen: Undo brings it back
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button');
  if (!b || !/^Leave (it|them) as (it was|they were)$/.test(b.textContent)) return;
  const was = waiting.snap(), t = JSON.stringify(was);
  if (was) setTimeout(() => { if (JSON.stringify(waiting.snap()) !== t) undoable('It is as it was', () => waiting.again(was)); });
}, true);

const bodies = createBodies($('bodies'), {
  el, part,
  program: () => program,
  covered: () => !hasCuts() || onCard(),
  busy: () => !!several || !!sizes.busy || sizes.dirty || sides.busy || (!!state && isLive(state)),
  open: (file) => openProgram(file),
  several: () => (copies.now ? null : (n) => copies.want(n)),
  async make(list) {
    const name = program.origin.step, material = part.camKnown ? part.cam.material : 'aluminum', data = await (await fetch('/api/part/step')).arrayBuffer();
    await openSeveral(list.map((q) => ({ file: new File([data], name), called: q.name, how: { body: q.n, material } })));
  },
});

// ------------------------------------------------------------------ the result: is it what was asked for?
let checking = false;
let answer = null;         // how the result compares with the example it was made from
let verdict = null;        // {ok, text, show} once the cut was held against the finished part
/** makes the finished part from its script and holds the finished cut against it, by itself */
// A part the assistant has just made and that does not come out as its own model goes back to it with
// what the check found, twice at most: nobody should have to find and pass on such a thing.
const FIXES = 2;
const FOUND = 'CHECK OF THE FINISHED CUT:';
const MAKES = /^(generate_cad_and_cam_part|model_part|write_dp_program)$/;
let fixes = 0;
let fixing = '';           // the part being corrected
const stem = (p) => String((p && (p.file || p.title)) || '').replace(/\.[^.]*$/, '').toUpperCase().slice(0, 8);
function madeName() {
  const t = (ai && ai.turns || []).at(-1);
  const a = t && (t.actions || []).findLast((x) => x.ok !== false && MAKES.test(x.tool));
  const m = a && String(a.message || '').match(/(?:Built|Building|Program|Wrote|Saved) ([\w-]+)/);
  return m ? m[1].toUpperCase().slice(0, 8) : '';
}
const mayFix = () => armed && !!wanted && fixes < FIXES && !!ai && ai.state === 'IDLE' && ai.available && (ai.providers || []).some((p) => p.ok) && madeName() === stem(program);
async function fix(r) {
  const at = (p) => `X${(p[0] * (mm() ? 25.4 : 1)).toFixed(3)} Y${(p[1] * (mm() ? 25.4 : 1)).toFixed(3)}`;
  const found = [r.gouge ? `it cuts ${len(r.gouge)} too deep, deepest at ${at(r.gougeAt)}` : '', r.left ? `it leaves ${len(r.left)} of metal on, most at ${at(r.leftAt)}` : '', undercut.faults()].filter(Boolean).join('; ');
  fixes += 1;
  armed = false;
  fixing = stem(program);
  const seconds = wanted.at;
  const said = wanted.text;
  wanted = { ...wanted, text: said, at: seconds, note: `The check found that ${found}. Correcting it.` };
  verdict = null;
  checking = false;
  renderCard();
  const ok = await sendAi({ action: 'send', mode: 'auto', text: `${FOUND} compared with the part's own model, ${found}. Correct the program so that the cut gives the model (keep the model unless it is what is wrong), under the same name. The request was: ${said}` });
  if (!ok.ok) { fixes = FIXES; checkCut(); }
}
/** the person asks for the correction */
async function correct() {
  const r = stage.check();
  if (!r || !(r.gouge || r.left || undercut.faults())) return;
  if (!wanted) wanted = { text: `the part ${stem(program)} as its model is`, at: performance.now() };
  fixes = 0;
  fix(r);
}
/** is the way round the part not cut free? Tabs that hold it are a few percent of its outline, with several out of one plate more */
const notFree = (r) => { if ((ringNow() || {}).hold === 'skin') return false; if (nest.on) { const h = nest.holds((n) => (tools.tools.find((q) => q.tool === n) || {}).diameter); return r.outline > h.share || r.raw > h.long; } const more = (part.cam.copies || {}).way === 'plate' ? 2.6 : 1, held = 1.3 * tabsHold().share; return r.outline > Math.max(0.12 * more, held) || r.raw > Math.max(0.15 * more, held); };
/** what builds the part could not be fetched. As soon as there is a network again the check is made */
const noNet = () => navigator.onLine === false && !!part.error && !part.error.line;
addEventListener('online', () => { if (hasCuts() && part.error && !part.error.line) checkCut(); });
/** the tabs that this program leaves round the part: {n, share: of its outline, with the cutter's round ends beside each} */
function tabsHold() {
  const c = part.title === (program || {}).title && ((part.cuts || {}).cuts || []).find((q) => q.kind === 'outline' && !q.skip), n = Number((/^(\d+) tabs /.exec(((c || {}).notes || []).find((x) => /^\d+ tabs /.test(x)) || '') || [])[1] || 0);
  if (!n || !part.placed) return { n: 0, share: 0 };
  const { min, max } = part.placed.bounds, t = tools.tools.find((q) => q.tool === c.tool);
  // (a ring goes round shapes that no vise holds: a round one is that much shorter than the box about it)
  return { n, share: n * (0.25 + (t ? t.diameter : 0.5)) / ((ringNow() ? 0.75 : 1) * 2 * (max[0] - min[0] + max[1] - min[1])) };
}
let checkNo = 0;           // only the newest check counts
let checkedOnce = false;
const breath = createBreath({ held: () => !!playing || stage.moves });
async function checkCut() {
  if (aside) { checkNo += 1; verdict = null; checking = false; return; }          // once the program is in the view again
  const no = (checkNo += 1);
  verdict = null;
  answer = null;
  checking = hasCuts() && !stage.busy;
  renderCard();
  renderDock(state);
  if (!checking) return;
  const made = await part.ensure().catch(() => false);
  if (no !== checkNo) return;
  await stage.there();          // (the check keeps the page busy: the picture comes first)
  if (no !== checkNo) return;
  checking = false;
  if (stage.busy) { renderCard(); return; }        // a run started meanwhile: checked again when it ends
  if (made) { copies.render(); nest.ready(); measure.load(); await bringEarlier(true); } else if (!part.placed && !aside) stage.setPart(null, null, true);
  if (no !== checkNo) return;
  if (aside) return;
  // what was shown in between, such as a part being built, is not what it is held against
  if (made && part.placed && (stage.part !== part.placed || wholeNow())) showsPart(part.placed);
  // (a program for the whole part is looked at holding by holding: that takes a phone some seconds, so it is done in steps, and the page answers between them)
  const byHolding = !!wholeNow() && !!(made || part.placed);
  if (byHolding) {
    checking = true;
    renderCard();
    // (who comes to the online copy for the first time wants to turn the part and to see it cut: that comes first)
    // (firstWork: on a quick line, when the exact picture and the service are there: offline.js)
    if (window.publicCopy && !checkedOnce) { const work = window.firstWork; if (work) await work; await breath.still(work ? 500 : 2500); }
    checkedOnce = true;
    if (no === checkNo && !stage.busy && !aside) await stage.checkSoon(breath);
    if (no === checkNo && !stage.busy && !aside && wholeNow()) await wholeCheck.lookSoon(breath);
    if (no !== checkNo) return;
    checking = false;
    if (stage.busy || aside) { renderCard(); return; }
  }
  const r = !byHolding && (made || part.placed) ? stage.check() : null;
  answer = await measured().catch((e) => { console.warn('example:', e); return null; });
  if (no !== checkNo) return;
  if (rest.length && wanted && wanted.example && ai && ai.state === 'IDLE' && !$('ai-text').value) $('ai-text').value = rest[0];
  if (byHolding && wholeNow()) {
    const left = await wholeCheck.left();
    if (no !== checkNo) return;
    verdict = wholeCheck.judge(clamps.judge(wholeVerdict(wholeNow(), left)));
    sides.load().catch(() => {});
    bodies.load().catch(() => {});
  } else if (r && tight.judge(r)) verdict = clamps.judge(tight.judge(r));
  else if (r) {
    const drawn = isDrawn(program.origin);         // the drawing is what counts: nobody corrects towards it unasked
    if (!drawn && (r.gouge || r.left || undercut.faults()) && mayFix()) { fix(r); return; }
    if (ai && ai.state === 'IDLE') armed = false;
    const low = below();
    const corners = !r.gouge && !low && r.left > 0 && cornersLeft(r), specks = !corners && !r.gouge && !low && onlySpecks(r);
    const thin = r.left ? thinLeft(r) : 0;
    const bad = corners || specks ? '' : [r.gouge ? `cuts ${len(r.gouge)} too deep` : '', r.left ? (thin ? `leaves a skin of metal along a wall, up to ${len(thin)} thick and ${len(r.left)} high` : `leaves ${len(r.left)} of metal on`) : '', low ? `goes ${len(low)} below the block` : ''].filter(Boolean).join(' and ');
    const other = elsewhere();
    // the part's own script says where that work is done
    const its = other && (part.made.setups || []).find((q) => q.face === (SIDES.find(([, n]) => n.toLowerCase() === other) || [])[0]);
    const before = part.made && setupBefore(part.made, part.setupNow);
    const through = before ? ` What goes right through is checked with the program for the setup "${before.name}".` : '';
    const asked = bad && !r.gouge && !low ? cuts.leftOut() : [];
    if (bad) verdict = { ok: asked.length ? null : false, text: `${bad.charAt(0).toUpperCase() + bad.slice(1)}${asked.length ? `. You left out: ${asked.slice(0, 3).join(', ')}${asked.length > 3 ? ` and ${asked.length - 3} more` : ''}` : ''}`, show: true, asked: asked.length > 0 };
    else {
      const but = corners ? BUT : specks ? `, but for specks of up to ${len(r.left)}` : fixes ? ', after a correction' : !part.nest && part.title === (program || {}).title ? sharpKept((part.cuts || {}).cuts) : '';
      // what lies underneath or in a side can't be seen from above: it is not called right
      // tabs that hold the part are a few percent of its outline
      const n = copies.now || nest.on ? 0 : tabsHold().n, tabs = n ? `. ${n} tabs hold it in the block: saw them through` : (ringNow() || {}).hold === 'skin' ? '. A thin skin holds it in the block: break it out and sand that off' : '';
      const round = notFree(r) ? `From above the cut matches the part${but}. But ${r.outline > 0.9 ? 'the outside is' : `${Math.max(1, Math.round(r.outline * 100))} % of its outline is`} not cut free` : '';
      if (round) verdict = { ok: null, text: round + (other ? `, and the work on its ${other} is not in this program` : ''), show: true };
      else if (its || (before && !other)) verdict = { ok: true, text: `From above the cut matches the part${but}.${its ? ` The work on its ${other} is done in the setup "${its.name}".` : ''}${through}`.replace(/\.$/, '') };
      else verdict = other ? { ok: null, text: `From above the cut matches the part${but}. The part also has work on its ${other}, which this program does not do` } : { ok: true, text: `The cut matches the part${but}${tabs}` };
    }
    if (nest.on) verdict = nest.judge(verdict, r); else nextSide(other, r, !!bad);
    verdict = ofMany(verdict, copies.now);
    verdict = clamps.judge(verdict);
    verdict = undercut.judge(verdict);
    sides.load().catch(() => {});
    bodies.load().catch(() => {});
  } else verdict = clamps.judge({ ok: null, text: part.error ? `Not checked: the part's Python stopped${part.error.line ? ` at line ${part.error.line}` : ''}. ${String(part.error.text).split('\n').at(-1).slice(0, 160)}` : 'Not checked: this program has no finished part to compare with' });
  if (part.error && noNet()) verdict = { ok: null, text: 'Not checked yet: that needs the network, and there is none' };
  renderCard();
  sizes.told();
  renderHud();
  renderReady();
  renderDock(state);
}
/** The check of a program for the whole part: no holding cuts into the part, each looked at from its own side, and what the plan says is left when all of them are done */
function wholeVerdict(all, { check, anew = false, stale = false }) {
  const w = { ...all, check }, since = anew ? '. The program was changed by hand, so this is worked out from its moves' : '';
  const seen = stage.checkAll(), rows = seen || [], deep = rows.filter((q) => q.gouge).sort((a, b) => b.gouge - a.gouge)[0], ok = w.holdings.filter((h) => h.ok).length, out = ((part.cam.hold || {}).without || []).length > 0 || cuts.leftOut().length > 0;
  if (deep) return { ok: false, text: `With its ${deep.h.side.toLowerCase()} up it cuts ${len(deep.gouge)} too deep`, show: true, look: () => { stage.scrubTo(deep.k < stage.stations.length - 1 ? stage.shown.marks[deep.k].at - 1e-6 : null); show('compare'); } };
  if (stale) return { ok: null, text: `${STALE}: make it again, or compare it` };
  if (anew && w.check.into && !seen) return { ok: false, text: `It cuts into the part${since}` };
  if (w.check.done && !seen) return { ok: null, text: `By its ${anew ? 'moves' : 'plan'} all of it is made${ok > 1 ? `, in ${ok} holdings` : ''}. This display can't look at the cut itself${since}` };
  if (w.check.done && rows.missed) return { ok: null, text: `By its ${anew ? 'moves' : 'plan'} all of it is made, in ${ok} holdings. ${rows.missed} of them could not be looked at here${since}` };
  const jaws = toMake(w);
  if (w.check.done) {
    // (thinner than the grid of that check, and still metal: the look from above in every holding finds it, and COMPARE says the same)
    const { left, row, but } = wholeLeft(rows, w.check, len);
    if (left) return { ok: out ? null : false, asked: out, text: `Leaves ${len(left)} of metal on, seen with its ${row.h.side.toLowerCase()} up${out ? '. Something is left out by hand' : ''}${since}`, show: true, look: () => { stage.scrubTo(null); show('compare'); } };
    return { ok: jaws ? null : true, text: `${ok > 1 ? `All of it is made, in ${ok} holdings` : 'All of it is made'}${but}${jaws}${since}` };
  }
  const at = w.check.left.find((q) => q.at);
  return { ok: out ? null : false, text: `Not all of it is made: ${w.check.words}${out ? '. Something is left out by hand' : ''}${since}`, asked: out, show: !!at, look: at && (async () => { await show('stock'); stage.scrubTo(null); requestAnimationFrame(() => requestAnimationFrame(() => stage.lookAt(stage.fromFirst(at.at), { half: 2.5 * Math.max(0.2, ...at.size) }))); }) };
}
/** Every check looks from this program's side only. What it leaves for the other one is said beside it, with the button for
 *  that. r: what the check found; bad: that is said already, and stays said */
function nextSide(other, r, bad) {
  const from = program.origin || {};
  if (from.other_side) { bothSides(from, r, bad); return; }
  const own = part.own, first = own && part.made.setups[0];
  if (!own || first.name !== own.setup || (bad && (r.gouge || below()))) return;      // what this side cuts has to be right first
  const name = SIDES.find(([q]) => q === otherFace(first.face))[1].toLowerCase(), slab = under(), over = `Turn it over ${turnWords(first.face)}.`;
  const todo = () => [slab >= 0.002 ? `${len(slab)} of the block is left under the part` : '', other === name ? `there is work on the part's ${name}` : ''].filter(Boolean).join(', and ');
  const round = notFree(r), some = (part.notes || []).some((x) => /^Not made: /.test(x));
  if (bad || round || some) {
    // it leaves metal on, or makes only what it can: is the other side of any help? That is planned for the piece as it is
    const b = stage.turnOver(Math.min(0.125, ...part.tools.filter((t) => /^(mill|ball)$/.test(kindUse(t))).map((t) => t.diameter)) / 2, round), few = 0.005;
    if (!b) return;
    other = b.under > few ? name : '';
    const gone = b.gone > few, more = todo();
    verdict.leaves = true;
    if (!gone && !more) { if ((bad || round) && !verdict.asked) verdict.then = bad && openLeft(r) ? 'It lies open on this side: a cut that goes deeper or further, or a wider cutter, takes it off. Turning the part over does not help.' : 'Turning the part over does not help: what is left can\'t be reached from the other side either.'; return; }
    verdict.turn = true;
    verdict.then = gone ? `${b.stays > few ? `Some of what is left can be reached from the other side, ${len(b.stays)} stays on even so.` : 'What is left can be reached from the other side.'}${more ? ` Also ${more}.` : ''} ${over}`
      : `The other side is still to do: ${more}. ${over}${bad ? ' What this side leaves on can\'t be reached from there.' : ''}`;
    return;
  }
  if (slab < 0.002 && other !== name) {
    // work in one of the other sides: that is a program of its own, on the list below
    const at = / The part also has work on its ([\w ]+), which this program does not do$/.exec(verdict.text);
    if (at) Object.assign(verdict, { ok: true, text: verdict.text.replace(/^From above/, 'From this side').replace(/\. The part also has work on its .*$/, ''), then: `There is work on its ${at[1]} too: see Sides under Cuts.` });
    return;
  }
  if (other === name && / The part also has work on its [\w ]+, which this program does not do$/.test(verdict.text)) Object.assign(verdict, { ok: true, text: verdict.text.replace(/^From above/, 'From this side').replace(/\. The part also has work on its .*$/, '') });      // said below
  if (verdict.ok) verdict.text = verdict.text.replace(/^The cut matches the part/, 'From this side the cut matches the part').replace(/ The work on its .* is done in the setup ".*"\.?$/, '');
  verdict.turn = true;
  verdict.then = `The other side is still to do: ${todo()}. ${over}`;
}
/** the check of a second side: what the first one cut is right, and what neither of them cuts is said here too */
function bothSides(from, r, bad) {
  if (from.stale) {
    const text = `${shownName(from.based)} has been changed since this was made: open it and make ${from.called && from.called !== 'bottom' ? 'this side' : 'its other side'} again`;
    if (bad) verdict.then = `${text}.`; else Object.assign(verdict, { ok: null, text });
    return;
  }
  const b = r.both, R = Math.max(cornerRadius(part.notes, program.tool_table, (part.cuts || {}).cuts), cornerRadius((earlier.cuts || {}).notes, (earlier.cuts || {}).tool_table));
  const left = b && b.left && !onlyCorners(b, R) ? b.left : 0, round = !!b && (b.outline > 0.12 || b.raw > 0.15);
  if (!left && !round) { if (verdict.ok) verdict.text = `From this side the cut matches the part. The rest of it is cut ${from.called && from.called !== 'bottom' ? 'from its other sides, and its sizes are changed in' : 'by'} ${from.based}${from.called && from.called !== 'bottom' ? '' : ', and its sizes are changed there'}`; return; }
  const what = [left ? (b.through ? `${len(left)} of metal stays where the part has nothing` : `the ${len(left)} that ${from.based} leaves on is still there`) : '', round ? 'the outside is not cut free' : ''].filter(Boolean).join(', and ');
  if (bad) verdict.text += ` from this side, and ${what}: neither side cuts it`;
  else Object.assign(verdict, { ok: false, show: round || !!(left && b.through), text: `From this side the cut matches the part. But ${what}: neither side cuts it` });
}
/** what is left is what the engine said would be: the radius of a cutter in sharp inside corners */
function cornersLeft(r) {
  const R = cornerRadius(part.notes, program.tool_table, (part.cuts || {}).cuts);
  return R > 0 && onlyCorners(r, R);
}
/** the side of the part, 'front' or 'bottom', whose work no program from above can do; '' when all of it is seen */
let lookedAt = { of: null, name: '' };
function elsewhere() {
  const made = part.made;
  if (!made || made.laid || !mainSetups(made.setups).includes(part.setupNow)) return '';            // (one of its other sides cuts only what is its own)
  const up = (part.setupNow || {}).face || '+Z';
  if (lookedAt.of !== made || lookedAt.up !== up) lookedAt = { of: made, up, name: workLeft(made, up) };
  return lookedAt.name;
}
/** how far the cuts go below the block, beyond what a hole needs to come through; 0: not */
function below() {
  const wp = block();
  if (!wp || wp.estimated) return 0;
  let low = 0;
  for (const s of program.result.segments) {
    if (s.type === 'rapid') continue;
    const [a, b] = [s.start, s.end];
    const d = Number((program.tool_table || {})[s.tool]) || 0;
    const z = wp.min[2] - Math.min(a[2], b[2]);
    if (z > 0.12 + 0.35 * d && Math.max(a[0], b[0]) > wp.min[0] && Math.min(a[0], b[0]) < wp.max[0] && Math.max(a[1], b[1]) > wp.min[1] && Math.min(a[1], b[1]) < wp.max[1]) low = Math.max(low, z);
  }
  return low;
}
/** how much of the block is still under the part when this program is done, in inches; 0 for a second side */
function under() {
  const wp = block(), own = part.own;
  return wp && !wp.estimated && own && !setupBefore(part.made, part.made.setups.find((s) => s.name === own.setup)) ? Math.max(0, own.bounds.min[2] - wp.min[2]) : 0;
}
// the block in the units it was asked for in
const sizeText = (wp, m = wp.units ? wp.units === 'mm' : mm()) => [0, 1, 2].map((i) => String(+((wp.max[i] - wp.min[i]) * (m ? 25.4 : 1)).toFixed(m ? 1 : 3))).join(' × ') + (m ? ' mm' : ' in');
// ------------------------------------------------------------------ to take along: a sheet for the mill, the program as a file
function saveFile(name, text, type = 'text/plain') {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
/** how far the tools go under what lies in the vise, inches, in holding n; 0: not at all, or it is held in another way */
let underOf = { p: null, key: '', by: new Map() };
function underVise(n = 1) {
  const s = wholeNow() ? stationsNow().find((q) => q.h.n === n) : null, wp = s ? s.box : block();
  if (!hasCuts() || !wp || (s ? s.h.fixture || s.h.how.kind !== 'vise' : n > 1 || wholeNow() || clamps.words() || /board|clamps/.test(stage.heldLong(mm()) || ''))) return 0;
  const all = program.result.segments, key = JSON.stringify([wp.min, wp.max, stationsNow().length]);
  if (underOf.p !== program || underOf.key !== (s ? 'whole' : key)) underOf = { p: program, key: s ? 'whole' : key, by: new Map() };
  if (!underOf.by.has(n)) underOf.by.set(n, underBlock(s ? all.slice(s.from, s.to) : all, wp));
  return underOf.by.get(n);
}
/** a page of the handbook's kind that a note names (docs/first-cut.md): on GitHub, as nobody who only has this page has that folder. In words for the sheet, and as a link on the card */
const DOCS = /\bdocs\/([\w-]+\.md)\b/, docAt = (name) => `https://github.com/clowrey/convomill/blob/main/docs/${name}`, docWords = (t) => t.replace(DOCS, (_q, name) => docAt(name));
function docRow(t) {
  const m = DOCS.exec(t), p = el('p', 'dim', m ? t.slice(0, m.index) : t);
  if (m) { const a = el('a', '', m[1]); Object.assign(a, { href: docAt(m[1]), target: '_blank', rel: 'noopener noreferrer' }); p.append(a, t.slice(m.index + m[0].length)); }
  return p;
}
/** what the block has to be besides its size: squared already, on a board; and what must not lie under it */
function blockSays() {
  const wp = block(), own = part.title === (program || {}).title && !nest.on && !copies.now && !((program || {}).origin || {}).other_side ? part.own : null;
  return [own ? squareAlready(own.bounds, wp) : '', !wholeNow() && clamps.words() ? boardWords(underBlock(((program || {}).result || {}).segments, wp), len) : '', parallelsWords(underVise(), len)].filter(Boolean);
}
const sold = () => (part.title === (program || {}).title && !(program.origin || {}).other_side ? plateSold(block(), mm(), (v) => (mm() ? `${+(v * 25.4).toFixed(1)} mm` : `${+v.toFixed(4)} in`)) : '');
/** With no LinuxCNC behind this page the program is taken to the mill as files, one for each side, all from G54 (take_along.js): zeroWords()'s, else null */
function asFiles() { return state && state.backend === 'linuxcnc' ? null : { mm: mm() }; }
const fileStem = () => String(program.file || program.title).replace(/\.[^.]*$/, '');
/** the fastest that a tool cuts, inches a minute: as it was planned. The program is quicker where nothing is in its way, and that is no feed to judge it by. Changed by hand: the fastest there is */
function inMetal(t) { const own = part.title === program.title && !program.by_hand ? ((part.cuts || {}).cuts || []).filter((c) => c.tool === t.tool && !c.skip && c.feed > 0).map((c) => c.feed) : []; return own.length ? Math.min(t.feed, Math.max(...own)) : t.feed; }
// (least: how many dots its pictures of the view have at least)
function sheetNow(inside, least = 0) {
  const k = mm() ? 25.4 : 1, d = mm() ? 1 : 3;
  const wp = block(), picture = stage.picture(stage.stations.length ? -1 : 0, least);          // (with one holding there is no other picture that says how it is held)
  const zero = wp ? zeroParts(wp, len, sawn()).join(', ') : '';
  return sheetHtml({
    name: shownName(program.file || program.title), file: `${fileStem()}.ngc`, from: (program.origin || {}).step || (program.origin || {}).dxf || (program.origin || {}).svg || (program.origin || {}).prompt || '', date: new Date().toLocaleDateString(), picture,
    size: wp ? sizeText(wp) + (wp.estimated ? ' (a guess from the tool path)' : '') : '', blockSays: [...blockSays().filter((t) => !ofBoard(t)), sold()].filter(Boolean).map((t) => `${t}.`).join(' '), material: wp ? metalSaid(wp).trim() : '',
    held: wholeNow() && stage.stations.length > 1 ? `In ${wholeNow().holdings.filter((h) => h.ok).length} holdings, each on a page of its own` : wholeNow() ? (wholeNow().holdings.find((h) => h.ok) || { how: {} }).how.words || '' : heldWords(true).replace(/^ ./, (x) => x.trim().toUpperCase()), zero: zero.charAt(0).toUpperCase() + zero.slice(1), minutes: longTime(runs.real(stage.line.total)) + copies.perPart() + (changesNow() ? ` to cut${changesNow()}` : ''), many: copies.now ? (part.notes || []).find((x) => /^\d+ parts /.test(x)) || '' : '', ...(nest.sheet || {}), checked: verdict ? verdict.text : '', warn: [...(numbersSaid(alongNow()) ? [`${numbersSaid(alongNow())}. Compare them with your tool table`] : []), ...cardWarned],
    units: { feed: mm() ? 'mm/min' : 'in/min', len: mm() ? 'mm' : 'in' }, load: loadWords(loadNow(loadOf(), tools), toolText),
    tools: toolUse(program, stage.line, stage.stations).map((t) => ({ tool: t.tool, name: toolInfo(t.tool) + madeOf(t.tool), rpm: t.rpm[1] ? (t.rpm[0] === t.rpm[1] ? String(Math.round(t.rpm[1])) : `${Math.round(t.rpm[0])} to ${Math.round(t.rpm[1])}`) + (t.reversed && !/\btap\b/i.test(toolInfo(t.tool)) ? ', reversed' : '') : '',
      feed: t.feed ? String(+(inMetal(t) * k).toFixed(mm() ? 0 : 1)) : '', reach: (Math.max(0, t.reach) * k).toFixed(d), low: Number.isFinite(t.low) ? (t.low * k).toFixed(d).replace(/^-(0\.?0*)$/, '$1') : '', place: (tools.places || {}).count ? String(placeOf(tools, t.tool) || '') : '', out: ((outOf(t.tool) || {}).out || '').replace(/ \D+$/, ''), say: (outOf(t.tool) || {}).say || '', time: clock(t.minutes) })), nose: mm() ? `${Math.floor(NOSE * 25.4)} mm` : `${NOSE} in`,
    pages: wholeNow() && stage.stations.length ? pagesOf({ whole: wholeNow(), stations: stage.stations, picture: (k) => stage.picture(k, least), photos: photos.onSheet, cuts: (part.cuts || {}).cuts || [], name: (n) => toolInfo(n) + madeOf(n), sentence, takes: (n) => runs.real(holdingTakes(n)), size: (b) => sizeText(b, mm()), files: asFiles(), mind: (n) => parallelsWords(underVise(n), len) }) : [],
    photos: photos.onSheet(wholeNow() && stage.stations.length ? 0 : null), side: sides.said(), notes: part.title === program.title ? (part.notes || []).filter((x) => !sides.said() || !/^(Turn the part over|Stand it) /.test(x)).map(noteWords).concat(saysOf(part.made).map(docWords)) : [],
    sizes: nest.on ? nest.toCheck((v) => (v * k).toFixed(mm() ? 2 : 3)) : part.title === program.title && part.cuts && part.own ? [...tight.toCheck(), ...checksOf(part.made, mm()), ...sizesToCheck(part.cuts, part.own.bounds, (v) => (v * k).toFixed(mm() ? 2 : 3), (program.origin || {}).other_side ? null : block())] : [],
    cuts: sections.map((s) => ({ title: plainWords(s.title || ''), steps: s.steps.filter((x) => !x.minor).map((x) => ({ title: x.title, detail: x.detail })) })).filter((s) => s.steps.length),
  }, inside);
}
// it is looked at here, over the 3D view, and printed or saved from there
const sheetKey = () => JSON.stringify([program.title, program.version]);
let sheet = null;          // what is shown: {key, checked, bare: its pictures are still to come}
// the dimensioned drawing of the part, and the measuring report (next_drawing.js)
const drawn = createDrawing({ el, keep, say, info, get, post, save: (...x) => saveFile(...x), measured: () => inspect.measured,
  source: () => (program && part.made && !part.made.laid && part.title === program.title ? { title: part.title, name: fileStem(), res: part.made, material: cutsNow() } : null) });
// each page of the setup sheet as a picture, on the paper that goes with its unit; its revision is the one that stands on the drawing
const sheetPics = pictureButtons({ el, say, info, save: (...x) => saveFile(...x), make: async (type, each) => {
  await stage.whole();
  const html = sheetNow(true, 900), name = fileStem(), { title } = program, paper = mm() ? PAPERS.a4 : PAPERS.letter, kept = await get('/api/part').catch(() => null);
  const rev = kept && kept.title === title && kept.drawing && kept.drawing.title ? kept.drawing.title.rev : '', made = await sheetPictures(html, paper, SHEET_DOTS, type, { each });
  return made.map((q, i) => ({ ...q, name: pictureName(name, 'setup', type, { rev, page: i + 1, pages: made.length }) }));
} });
$('sheet-print').after(...sheetPics.buttons);
const sheetSays = () => JSON.stringify([verdict && verdict.text, cardWarned]);
/** a page that is not about the open program: {title, file, html(inside)} */
function ownSheet(own) { sheet = { own }; setText('sheet-title', own.title); $('sheet-page').srcdoc = own.html(true); $('sheet').hidden = false; sheetPics.show(false); }
function setupSheet() {
  const now = sheet = { key: sheetKey(), checked: sheetSays(), bare: !stage.wholeReady };
  setText('sheet-title', 'Setup sheet');
  $('sheet-page').srcdoc = sheetNow(true);
  $('sheet').hidden = false;
  sheetPics.show(true); sheetPics.forget();
  // (a picture that would have only one of the holdings in it is left out, and comes as soon as all of them can be drawn)
  if (now.bare) stage.whole().then(() => { if (sheet === now) setupSheet(); });
}
/** before it is printed or saved: with its pictures, and on the page */
async function sheetWhole() { if (sheet && sheet.bare) { await stage.whole(); if (sheet && sheet.bare) setupSheet(); if (sheet) await new Promise((ok) => { $('sheet-page').addEventListener('load', ok, { once: true }); }); } }
function closeSheet() { drawn.close(); if (!sheet) return; sheet = null; $('sheet').hidden = true; $('sheet-page').removeAttribute('srcdoc'); }
/** another program: it is not its sheet any more; the check of this one has ended: it says so */
function followSheet() { drawn.follow(); if (sheet && sheet.own) return; if (sheet && sheetKey() !== sheet.key) closeSheet(); else if (sheet && !checking && sheetSays() !== sheet.checked) setupSheet(); }
$('sheet-close').onclick = closeSheet;
$('sheet-print').onclick = async () => { await sheetWhole(); if (!sheet) return; const w = $('sheet-page').contentWindow; w.focus(); w.print(); };
$('sheet-save').onclick = async () => (await sheetWhole(), !sheet ? null : sheet.own ? saveFile(sheet.own.file, sheet.own.html(false), 'text/html') : saveFile(`${fileStem()}_setup.html`, sheetNow(false), 'text/html'));
const sheetEscape = (e) => { if (e.key === 'Escape' && sheet) { e.preventDefault(); closeSheet(); } };
document.addEventListener('keydown', sheetEscape);
$('sheet-page').onload = () => { if (sheet) $('sheet-page').contentDocument.addEventListener('keydown', sheetEscape); };
let filesOpen = keep.get('files', '1') === '1';
// the G-code as a file for another LinuxCNC (take_along.js): whose T numbers it has, and how many files it becomes
const along = later(new URL('./program/take_along.js', import.meta.url).href), inchRows = () => { const given = new Set(state && state.backend === 'mock' ? givenHere() : []); return (tools.tools || []).map((t) => ({ ...t, diameter: t.diameter / (tools.units === 'mm' ? 25.4 : 1), given: given.has(t.tool) })); };
let alongOf = {};
function alongNow() {
  if (!program || !program.gcode || fromOf(program.origin).includes('gcode')) return null;          // (one that somebody brought in has their own numbers)
  if (!along.now) { along.need().then(() => { if (program) renderFiles(); }, () => {}); return null; }
  if (alongOf.gcode !== program.gcode || alongOf.table !== tools.tools) alongOf = { gcode: program.gcode, table: tools.tools, ...along.now.glance(program.gcode, inchRows()) };
  return alongOf;
}
async function saveGcode(k) {
  const { gcode } = program, name = fileStem();
  if (fromOf(program.origin).includes('gcode')) { saveFile(`${name}.ngc`, gcode); return; }
  try {
    const m = await along.need(), { files } = m.takeAlong(gcode, { name, rows: inchRows(), subs: await m.bringSubs(gcode), whole: wholeNow(), under: (n) => underVise(n), hard: tooHardCuts() });
    saveFile(files[k].name, stamped(files[k].text));
  } catch (e) { say(`It is not saved: ${e.message}`); }
}
/** Whose numbers they are, when they are not this shop's */
const numbersSaid = (q) => (q && !q.own ? `Its T numbers are ConvoMill's own: ${q.tools.slice(0, 8).map((t) => `T${t.tool}`).join(', ')}${q.tools.length > 8 ? ' and more' : ''}. In your LinuxCNC these are other tools, or none` : '');
function renderFiles() {
  $('files').hidden = false;
  const box = el('details', 'lie');
  box.open = filesOpen;
  box.ontoggle = () => { filesOpen = box.open; keep.set('files', filesOpen ? '1' : ''); };
  box.append(el('summary', '', 'Print or save'));
  const bar = el('div', 'extras');
  const add = (text, title, act) => { const b = el('button', '', text); b.title = title; b.onclick = act; bar.append(b); };
  add('Setup sheet', 'One page with the block, zero, the tools and the cuts, to look at, print or save', setupSheet);
  if (part.script && part.title === program.title && !(part.made && part.made.laid)) add('Drawing', 'The part with its sizes, for a customer to sign and an inspector to measure by: print it, or save it as PDF, SVG or DXF', async () => {
    closeSheet();
    // (that may take a while the first time: it is said until the drawing is there)
    const tell = () => { if (!part.made) info('The part is worked out first, then its drawing opens'); }, tid = setInterval(tell, 3000), of = program;
    tell();
    try { await part.ensure(); } finally { clearInterval(tid); }
    if (program === of) drawn.open();
  });
  if (DAY_LIST && login.may() === 'run') add('For today', 'Puts this program on the list of today\'s jobs', () => jobs.add(program.file || program.title));
  if (!fromOf(program.origin).includes('gcode')) add('All of it (.millpart)', 'The program with its part, its drawing and the programs of its other sides, to open on another computer or on the one at the mill', async () => {
    const r = await get(`/api/catalog/pack?name=${encodeURIComponent(program.file || program.title)}`);
    if (r.ok) saveFile(r.name, JSON.stringify(r.file), 'application/json'); else say(r.message);
  });
  if (part.made && !part.made.laid && part.title === program.title) add('For a laser shop (.dxf)', 'A sheet metal part laid flat, with its bends, for a shop that cuts it with a laser', laser.open);
  const taken = alongNow(), parts = taken ? taken.parts : [''];
  parts.forEach((words, k) => add(parts.length > 1 ? `G-code ${k + 1} of ${parts.length}: ${words} (.ngc)` : 'G-code (.ngc)', 'The G-code as a file, to open in the LinuxCNC of a mill', () => saveGcode(k)));
  if (program.is_dp) add('Conversational (.dp)', 'The conversational program as a file. Only a LinuxCNC with ConvoMill beside it can open that: for any other take the G-code', () => saveFile(`${fileStem()}.dp`, `${(program.lines || []).join('\n').trimEnd()}\n${program.args ? `(READ WITH ${program.args})\n` : ''}`));      // after END nothing counts: it says the units to _add_file
  box.append(bar);
  const said = (cls, text, name, act) => { const p = el('p', cls, `${text}. `), b = el('button', '', name); b.disabled = sizes.dirty || !!sizes.busy; b.onclick = act; if (name) p.append(b); box.append(p); }, theirs = inchRows().some((t) => !t.given && !/\bsim tool\b/i.test(t.comment));
  // (after a shop's own table has come in, the program is made again with it. Before, that table is what is missing)
  if (numbersSaid(taken) && theirs) said('verdict bad', `It was made for other tools than those here: ${taken.tools.slice(0, 8).map((t) => `T${t.tool}`).join(', ')}${taken.tools.length > 8 ? ' and more' : ''} are other ones in your tool table, or none`, makable() ? 'Make it again with the tools here' : '', () => madeHere(false));
  else if (numbersSaid(taken)) said('verdict', `${numbersSaid(taken)}. Bring in your tool table (tool.tbl), and make the program again: then it has yours`, 'Bring in my tools', () => { openTools(); bringing = {}; renderBring(); });
  if (tooHard().length) box.append(el('p', 'verdict bad', `${tooHard().join('. ')}.`));
  if (tooFast()) said('verdict bad', tooFast(), makable() ? 'Make it again' : '', () => madeHere(false));
  else if (makable() && !(numbersSaid(taken) && theirs)) { const b = el('button', 'quiet', 'Make it again'), row = el('div', 'extras'); b.title = 'With the tools and with This shop as they are now'; b.disabled = sizes.dirty || !!sizes.busy; b.onclick = () => madeHere(false); row.append(b); box.append(row); }
  const guessed = [taken && taken.rpm && !tools.max_rpm ? `turns up to ${taken.rpm} rpm` : '', taken && taken.rpm && !motorSaid() ? `counts on a motor of ${cleanSpindle(tools.spindle).hp} hp` : ''].filter(Boolean);
  if (guessed.length) said('verdict', `It ${guessed.join(' and ')}: that yours can is assumed. With less, a cutter breaks. Type what yours is in the menu, This shop, and make it again`, 'This shop', () => { showView('shop'); $('tl-spindle').open = true; });
  if (parts.length > 1) box.append(el('p', 'dim', 'A file for each way it is held: set zero anew before each, as its first lines say'));
  if (program.is_dp && !fromOf(program.origin).includes('gcode')) {
    const b = el('button', 'quiet', 'Make plain G-code from the part');
    b.title = 'A second program: G-code only, with cuts that conversational events can\'t say. It is checked against the part as well.';
    b.disabled = sizes.dirty || sizes.busy;
    b.onclick = () => besideIt({ out: 'ngc' });
    const row = el('div', 'extras');
    row.append(b);
    box.append(row);
  }
  $('files').replaceChildren(box);
}

/** the tools in the order they come in, each with its minutes */
let toolsOpen = true;
function toolBox() {
  const box = el('details', 'lie tools');
  box.open = toolsOpen;
  box.ontoggle = () => { toolsOpen = box.open; };
  box.append(el('summary', '', 'Tools'));
  const { at, bands } = stage.line;
  for (const n of usedTools()) {
    const row = el('div', 'tool');
    const dot = el('i');
    dot.style.background = colour(n);
    const name = el('span', '', toolInfo(n) + madeOf(n)), out = outOf(n);
    if (out) name.append(el('small', '', `sticks out ${out.out} or more${out.say ? `, ${out.say}` : ''}`));
    row.append(dot, el('b', '', `T${n}`), name, el('span', 'dim', clock(bands.reduce((m, b) => m + (b.tool === n ? at[b.to] - at[b.from] : 0), 0))));
    box.append(row);
  }
  const load = loadWords(loadNow(loadOf(), tools), toolText);
  if (load.length) box.append(el('h3', '', 'Load these tools'), ...load.map((x) => el('p', '', x)));
  return box;
}
/** ', and 34 tool changes: about ... more by hand': the minutes beside it are only those that it cuts */
const changesNow = () => changeWords(((program && program.tool_changes) || []).map(([, t]) => t), (tools.machine || {}).change ?? 2, longTime);
/** 3 Program: how long it takes, and what is known of it */
function renderTimes() {
  const used = usedTools(), far = whyWords(loadOf(), tools, toolText);
  $('times').replaceChildren(el('p', '', `${longTime(runs.real(stage.line.total))} to cut${copies.perPart()} with ${used.length === 1 ? 'one tool' : `${used.length} tools`}${stage.stations.length > 1 ? `, in ${stage.stations.length} holdings` : ''}${changesNow()}`), ...(runs.words() ? [el('p', 'dim', runs.words())] : []), ...far.map((x) => el('p', 'dim', x)));
}
/** 2 Cuts: what would be quicker, and how it is held, which is chosen in 1 Part */
/** what the part's Python says of it: how a gear runs with its mate, and what to measure on it */
function whatItIs() {
  const out = saysOf(part.made).map(docRow), sizes1 = checksOf(part.made, mm());
  if (sizes1.length) { const d = el('details', 'lie'), t = el('table', 'checks'); d.append(el('summary', '', `Sizes to check, ${mm() ? 'mm' : 'in'}`)); for (const q of sizes1) { const r = el('tr'); r.append(el('td', '', q.what), el('td', '', q.size)); t.append(r); } d.append(t); out.push(d); }
  return out;
}
function renderHints() {
  holds.render();
  const box = $('hints'), rows = [], slow = !checking && !sizes.busy ? cuts.slowThreads() : null;
  if (slow) {
    const p = el('p', 'verdict next', `Milling the ${slow.count > 1 ? `${slow.count} threads` : 'thread'} ${slow.names.join(', ')} takes ${longTime(slow.minutes)} of it. A tap in a floating holder does that in about ${longTime(Math.max(1, 0.15 * slow.count))}.${slow.one.length ? ` (T${slow.one[0]} is counted as having one tooth: if it has three, write "3 flute" in its comment on Tools.)` : ''}`), b = el('button', '', 'Tap them');
    b.onclick = () => cuts.tapThem();
    p.append(b);
    rows.push(p);
  }
  // the drill that would save time, the edges that are left for a file: said wherever the part comes from
  if (part.title === program.title) for (const x of worthSaying(part.notes)) rows.push(el('p', 'dim', noteWords(x)));
  const it = begun.on || drawing || part.title !== (program || {}).title ? [] : whatItIs();
  $('says').hidden = !it.length;
  $('says').replaceChildren(...it);
  box.hidden = !rows.length;
  box.replaceChildren(...rows);
  const held = wholeNow() ? '' : heldWords(true).trim(), at = $('held'), d = loadedDrawing();          // (of a whole part each holding says it)
  at.hidden = !held;
  if (!held) return;
  const b = el('button', 'quiet', 'Change');
  b.title = 'In 1 Part, with the block';
  b.onclick = () => { if (!go('idea')) return; d.open = true; renderCard(); $('block').scrollIntoView({ block: 'nearest' }); };
  at.replaceChildren(el('span', 'dim', `Held ${held}`), ...(d && d.own ? [b] : []));
}
/** what is said in every section: what is being made, and in one line what is wrong or not made yet. A press on that leads to where it is said in full */
let cardWrong = [], cardWarned = [], saidKey = '';
function renderDoing() {
  const d = drawing, job = d && d.busy ? { job: d, title: d.busy, words: d.far ? d.far.words : engineSays, far: d.far, buttons: [], ...(engineSays && !d.far ? { more: 'Only the first part takes this long. Tools and handbook can be opened meanwhile' } : {}) } : null;
  if (job) {
    if (!d.model && d.busy !== 'Loading the program') {
      // (a flat drawing goes back to what was asked: a copy of it, so that what is being made ends)
      job.buttons.push(['Stop', '', () => { show('stock'); if (d.plate || d.form || d.asks) { drawing = { ...d }; sayDrawing(drawing, ''); if (d.raw && !d.plate && !d.form) showLying(drawing); } else dropDrawing(); }]);
      if (several && several.jobs.length > 1 && !several.stop) job.buttons.push(['Stop after this one', '', () => { several.stop = true; renderDoing(); }]);
    }
    if (several && several.jobs.length > 1) job.more = `${several.jobs[several.at].called}, ${several.at + 1} of ${several.jobs.length}`;
  }
  // (what builds the part may have to be fetched first: that is said here too, and beside the check of a part that is only looked at)
  const plate = nest.working, w = sizes.working, again = w && !w.words && engineSays ? { ...w, words: engineSays, more: 'Only the first part takes this long' } : w;
  doing.show(job || (plate && again ? { ...plate, job: again.job, title: again.title } : plate || again));
}
function renderSaid() {
  if (!state) return;
  const d = drawing, card = !onCard() || begun.on ? '' : nest.open ? 'a plate with several parts' : d.name || (d.form ? 'the part that is built' : d.file) || 'a part';
  const q = view !== 'make' || begun.on ? null : lineFor({ level, finished, card, busy: !!sizes.working || !!nest.working || !!(d && d.busy), typed: card ? [] : typedHere(), wrong: hasCuts() ? cardWrong : [], verdict: hasCuts() && !checking ? verdict : null });
  // (what just came of a change stands right over it, and may say the same)
  const twice = !!q && !$('made').hidden && $('made').textContent.includes(q.text);
  const none = !hasCuts() && !onCard(), bare = hasCuts() && !onCard() && $('cuts').hidden, key = JSON.stringify([level, q, twice, none, bare]);
  if (key === saidKey) return;
  saidKey = key;
  const b = $('said');
  b.hidden = !q || twice;
  if (q) { b.className = q.tone; b.title = q.text; setText('said', q.text); }
  $('cuts-none').hidden = !none && !bare;
  setText('cuts-none', none ? nothing() : 'There is no list for this one: only programs that are made from a part here have one. What it cuts is under Program.');
  $('sum-none').hidden = !none;
  setText('sum-none', nothing());
}
$('said').onclick = () => { if (finished) return; if (go('idea')) $('card').scrollIntoView({ block: 'start' }); };
function renderCard() { drawCard(); stockShelf.render(); renderDoing(); renderSaid(); }
/** the material, in the words of the lists: what the program says, else what its part was planned for */
const metalSaid = (wp) => { const id = wp.material || (part.title === (program || {}).title && part.camKnown ? part.cam.material : ''), name = (METALS[id] ? metalName(id) : id).split(':')[0]; return name ? ` ${name.charAt(0).toLowerCase()}${name.slice(1)}` : ''; };
const readLies = () => lies.get();
function drawCard() {
  readLies();
  lying = null;
  cardWrong = [];
  $('main').classList.toggle('building', !!drawing && !!drawing.form && !!drawing.asks);
  byHand(state);
  followSheet();
  sides.render();
  bodies.render();
  runs.render();
  price.render();
  beside.now.render();
  jobs.renderLine();
  laser.render();
  const card = $('card');
  for (const id of ['tools', 'files', 'times', 'block', 'hints', 'held', 'holds']) $(id).hidden = true;
  if (nest.open && drawing) nest.away();          // a drawing or a part to build took its place
  nest.render(true);
  jobTools.render();
  if (nest.open || (begun.on && !drawing)) { card.hidden = true; return; }
  if (onCard()) {      // a drawing that is no program yet
    const d = drawing;
    // (its fields are there already, and somebody may be typing in them)
    if (d.asks && !d.busy && d.on && d.on[0] === (d.form || d.plate) && d.on[1] === d.errors && card.querySelector('.shapes, .lie')) return;
    d.on = [d.form || d.plate, d.errors];
    card.hidden = false;
    const b = d.raw && turnedBounds(d.raw.bounds, d.up, d.turn);
    const size = b || d.plate ? (b ? b.max.map((v, i) => v - b.min[i]) : d.plate.size).map((v) => +v.toFixed(d.units === 'mm' ? 2 : 3)).join(' × ') : '';
    if (d.form) card.replaceChildren(el('h2', '', d.name ? `Change ${d.name}` : 'Build it from numbers'), ...(d.name ? [sourceRow({ from: ['built'] })] : []));
    else if (d.python !== undefined) card.replaceChildren(el('h2', '', 'Write it in Python'));
    else card.replaceChildren(el('h2', '', size ? `${size} ${drawingUnit(d)}` : d.file), sourceRow(d.model ? { from: ['prompt'], prompt: d.model.prompt } : isFlat({ name: d.file }) ? { from: [flatKind({ name: d.file })], [flatKind({ name: d.file })]: d.file } : { from: ['step'], step: d.file }));
    if (d.busy) return;                 // (what is being made stands over all sections: renderDoing())
    const lacks = !!d.plate && lacking(d).length > 0, fresh = begun.on && !d.name && !d.model, first = (...list) => { for (const q of list) q.classList.add('at-first'); return list; };
    if (d.errors.length) card.append(el('p', 'verdict bad', lacks ? 'Still missing:' : d.plate || (d.raw && b) ? 'It can\'t be made like this:' : 'It can\'t be used:'), ...d.errors.slice(0, 5).map((x) => toolWanted(el('p', 'dim', noteWords(x)), x, d.units === 'mm')));
    if (d.errors.length > 5) card.append(el('p', 'dim', `and ${d.errors.length - 5} more`));
    if (lacks) for (const q of [...card.children].slice(2)) q.classList.add('lacks');
    const bar = el('div', 'extras');
    if (d.raw && d.errors.length && !lacks && !d.errors.some((x) => /machine reaches|nothing to cut|None of it can be cut|size of the block|for clamps|Not made:/.test(x))) { const c = el('button', 'quiet', 'Make what can be cut from this side'); c.onclick = () => cutDrawing(d, true); bar.append(c); }
    if (d.plate) {
      card.append(...first(...d.plate.notes.slice(0, 6).map((x) => el('p', x.warn ? 'verdict bad' : 'dim', x.text))));
      if (d.asks) {
        card.append(...first(...askRows(el, d, { go: () => makeFlat(d) })));
        for (const e of ['input', 'change']) card.querySelector('.shapes').addEventListener(e, () => { showForm(d); if (lacks && !lacking(d).length) for (const q of card.querySelectorAll('.lacks')) q.hidden = true; });
      }
      if (d.asks && !fresh) { const c = el('button', 'solid', 'Make it'); c.onclick = () => makeFlat(d); bar.prepend(c); }
    }
    if (d.form) {
      card.append(buildFields(d));
      const c = el('button', 'solid', 'Make it'), anew = el('button', 'quiet at-first', 'Start over');
      c.onclick = () => makeBuilt(d);
      anew.title = d.name ? 'All of it as it was when it was made' : 'An empty plate';
      anew.onclick = () => { const was = d.name && loadedDrawing(), next = was && was.form ? formAgain(was) : newBuild(d.units), put = (q) => { drawing = q; q.on = null; keepDraft(q); sayDrawing(q, ''); showForm(q, 0); }; next.past = d.past; put(next); undoable(d.name ? 'It is as it was made again' : 'An empty plate', () => { if (drawing === next) put(d); }); };
      bar.prepend(...(fresh ? [anew] : [c, anew]));
    }
    if (d.python !== undefined) card.append(...pythonRows(d));
    const off = el('button', 'quiet', hasCuts() ? `Back to ${shownName(program.title)}` : 'Leave it');
    off.onclick = () => { show('stock'); if (d.form) leaveBuild(d); dropDrawing(); };
    if (!fresh) bar.append(off);
    card.append(...(d.raw || d.plate || d.form ? [lieBox(d, !d.plate && !d.form)] : []), bar);
    return;
  }
  card.hidden = !hasCuts();
  if (card.hidden) return;
  const wp = block();
  const used = usedTools();
  const missing = missingTools();
  const rows = [];
  // what it is and where it comes from, and then two sizes: the part's, and the block's that it is cut from
  const head = el('div', 'card-head'), said = originSaid(program.origin || {}), facts = el('dl', 'facts2');
  head.append(el('h2', '', shownName(program.file || program.title)), ...fromChips(program.origin || { from: ['gcode'] }));
  rows.push(head);
  if (said) rows.push(el('p', 'dim said', said));
  const own = wp && part.title === program.title && part.own && !nest.on ? sizeText(part.own.bounds, mm()) : '', fact = (name, text) => facts.append(el('dt', '', name), el('dd', '', text));
  if (own) fact('Part', own);
  if (wp) fact('Block', `${own && own === sizeText(wp) ? 'the same' : sizeText(wp)}${metalSaid(wp) ? `,${metalSaid(wp)}` : ''}`);
  if (wp) rows.push(facts);
  if (own && own === sizeText(wp) && blockSays()[0]) rows.push(el('p', 'dim', blockSays()[0]));
  const v = trying ? { text: trying + (engineSays ? `. ${engineSays}` : ''), wait: true } : checking ? { text: `Checking the cut against the part${engineSays ? `. ${engineSays}` : ''}`, wait: true } : verdict;
  const lies = loadedDrawing();
  if (v) {
    const p = el('p', 'verdict ' + (v.wait ? 'wait' : v.ok ? 'ok' : v.ok === null ? '' : 'bad'), v.text);
    if (v.show) {
      const b = el('button', '', 'Show me');
      b.onclick = () => (v.look ? v.look() : v.under && !v.above ? undercut.show(v.under) : show('compare'));
      p.append(b);
      if (!lies && !isDrawn(program.origin) && ai && ai.state === 'IDLE' && ai.available && (ai.providers || []).some((q) => q.ok && q.id === ai.provider)) { const c = el('button', '', 'Correct it'); c.title = 'The assistant gets what the check found'; c.onclick = correct; p.append(c); }
    }
    rows.push(p);
    if (v.then) {
      // with several sides the list below says it better
      const q = el('p', 'verdict next', sides.shown && /^(The other side is still to do|There is work on its)\b/.test(v.then) ? sides.todo() : v.then);
      if (sides.shown) q.append(sides.oneButton());
      if (v.turn && !sides.shown) {
        const b = el('button', '', 'Make the other side');
        b.title = 'A second program, for the piece as this one leaves it';
        b.disabled = sizes.dirty || sizes.busy;
        b.onclick = async () => {
          if (await besideIt({ side: true, partial: !!v.leaves }) !== 'nothing' || verdict !== v) return;
          Object.assign(v, { turn: false, then: 'Turning the part over does not help: no tool here gets to what is left from the other side.' });
          renderCard();
        };
        q.append(b);
      }
      rows.push(q);
    }
  }
  if (answer && !checking) rows.push(el('p', 'verdict ' + (answer.ok ? 'ok' : 'bad'), answer.text));
  // not in the shop, without a diameter, or other tools than those it was made for (on another machine, or since somebody changed the table)
  const named = (list) => `T${list.join(', T').replace(/, (T\d+)$/, ' and $1')}`, out1 = missing.filter((n) => (tools.out || []).includes(n)), bare = missing.filter((n) => !out1.includes(n)), wrong = [];
  if (out1.length) wrong.push(`${named(out1)} ${out1.length > 1 ? 'are' : 'is'} not in the shop: make the program again without ${out1.length > 1 ? 'them, or tick them' : 'it, or tick it'} under Tools`);
  const known1 = bare.filter((n) => tools.tools.some((t) => t.tool === n)), gone = bare.filter((n) => !known1.includes(n));
  if (known1.length) wrong.push(`${named(known1)} ${known1.length > 1 ? 'have' : 'has'} no diameter in the tool table`);
  if (gone.length) wrong.push(`${named(gone)} ${gone.length > 1 ? 'are' : 'is'} not in the tool table`);
  const changed = changedTools(), undone = notMade();
  const fast = tooFast();
  wrong.push(...changed, ...undone.slice(0, 8).map(noteWords));
  if (undone.length > 8) wrong.push(`Not made: ${undone.length - 8} more, see the list of cuts`);
  if (fast) wrong.push(fast);
  cardWrong = wrong;
  wrong.forEach((text, i) => {
    const p = el('p', 'verdict bad', text), b = el('button', '', text === fast && !missing.length && !changed.length && !undone.length ? 'Make it again' : 'Make it again with the tools here');
    b.disabled = sizes.dirty || sizes.busy;
    b.onclick = () => madeHere(false);
    const can = i === wrong.length - 1 && part.script && part.title === program.title && (missing.length || changed.length || undone.length || fast), t = can && tried && tried.of === program ? tried : null;
    if (/^Not made: /.test(text)) toolWanted(p, text);
    if (can) p.append(b);
    rows.push(p);
    if (t && t.now) rows.push(el('p', 'dim', `${t.now}\u2026`));
    // what the tools here can't do is said where it was asked for
    if (t && t.wrong.length) {
      const q = el('p', 'verdict bad', `With the tools here it can't be made whole. ${t.wrong.map(noteWords).join('. ')}`), c = el('button', '', 'Make what can be made');
      c.title = 'The rest is left out of the program, and the check says what is still there';
      c.disabled = sizes.dirty || sizes.busy;
      c.onclick = () => madeHere(true);
      if (!t.some) q.append(c);
      toolWanted(q, t.wrong[0]);
      rows.push(q);
    }
  });
  for (const q of noHoles()) {
    const p = el('p', 'verdict bad', noHoleWords(q, spot)), b = el('button', '', 'Show me');
    b.onclick = () => { show('stock'); stage.lookAt(q.at, { seg: q.seg }); };
    p.append(b);
    rows.push(p);
  }
  holders.look();
  loads.look();
  rows.push(...holders.rows());
  for (const t of tooHard()) rows.push(el('p', 'verdict bad', `${t}. Where it is, is in red in the time line. Turn the feed down there`));
  // (the check sees the shape, not whether there is a cutter that long)
  for (const q of (part.title === program.title && (part.cuts || {}).tools) || []) {
    const t = tools.tools.find((x) => x.tool === q.tool);
    if (q.say && t && used.includes(q.tool) && q.wall > 8 * t.diameter / (tools.units === 'mm' ? 25.4 : 1)) rows.push(el('p', 'verdict bad', `${toolText(q.tool)}: ${q.say}. That is over 8 times its diameter, and hardly any is that long: look at how thick the part is, and which side is up`));
  }
  const soft = softTools();
  if (soft.length) rows.push(el('p', 'verdict bad', `This program turns T${soft.join(', T')} at the speed of carbide. The tool table doesn't say ${soft.length > 1 ? 'they are' : 'it is'}: with high-speed steel, make the program again`));
  const apart = (program.origin || {}).other_side && !lies && !copies.now ? apartOf(part.notes) : 0;
  if (apart > 1) {
    const p = el('p', 'verdict next', `${apart} pieces, one at a time: cut this side ${apart} times`), b = el('button', '', `${apart} at a time, in vises`);
    b.onclick = () => copies.want(apart);
    p.append(b);
    rows.push(p);
  }
  if ((program.origin || {}).other_side && !lies) for (const x of (part.notes || []).filter((q) => !/^Not made: |earlier setup|drill in the tool table/.test(q) && !(apart && apartOf([q]))).slice(0, 6)) rows.push(el('p', 'dim', noteWords(x)));
  if ((program.origin || {}).other_side && verdict && !checking && verdict.ok !== false && !/\bsoft_jaws\s*\(/.test(part.script)) {
    const bar = el('div', 'extras'), b = el('button', 'quiet', 'Soft jaws to hold it');
    b.title = 'A program for aluminum jaws with the part\'s own shape in them, for this side';
    b.disabled = sizes.dirty || sizes.busy;
    b.onclick = () => besideIt({ jaws: true });
    bar.append(b);
    rows.push(bar);
  }
  if (lies && lies.notes) for (const x of lies.notes.filter((q) => !/^Not made: |drill in the tool table/.test(q)).filter((q, i) => i < 3 || /\bclamps?\b/.test(q))) rows.push(el('p', 'dim', noteWords(x)));
  if (lies) {
    if (lies.own && !lies.plate && !lies.form && verdict && !verdict.then && /has work on its/.test(verdict.text)) rows.push(el('p', 'dim', 'For the other side, pick it below and make it as a second program. Its block is the piece as this program leaves it.'));
    if (lies.form) {
      const bar = el('div', 'extras'), b = el('button', '', 'Change the part');
      b.title = 'One more hole, another size: the numbers it was built from';
      b.disabled = sizes.dirty || sizes.busy;
      b.onclick = () => openBuild(formAgain(lies));
      bar.append(b);
      rows.push(bar);
    } else { $('block').replaceChildren(lieBox(lies, false)); $('block').hidden = false; }
  }
  else if ((program.origin || {}).built && !program.origin.other_side && part.title === program.title && part.script) rows.push(el('p', 'dim', 'Its Python was changed by hand, so the form it was built with does not fit it any more. All of it is under Python'));
  else if (fromOf(program.origin).includes('gcode') && block() && !trying) {
    const bar = el('div', 'extras');
    const c = el('button', 'quiet', 'Compare it with a STEP file');
    c.onclick = () => pickStep(compareWith);
    bar.append(c);
    rows.push(bar);
  }
  card.replaceChildren(...rows);
  cardWarned = checking || trying ? [] : warningsOf(rows, [v && v.text, answer && answer.text]);
  if (sheet && !sheet.own) followSheet();
  clamps.show();
  renderFiles();
  $('tools').hidden = $('times').hidden = false;
  $('tools').replaceChildren(toolBox());
  cutTools.render();
  renderTimes();
  renderHints();
}

// ------------------------------------------------------------------ Get ready: what is missing before the cut
const jog = createJog({ toast: say, info, confirm: ask, getState: () => state, active: () => !$('jogbox').hidden && !!$('jogbox').offsetParent });
const hasCuts = (p = program) => !!(p && p.title && p.result && p.result.segments.some((q) => q.type !== 'rapid'));
const usedTools = () => [...new Set(((program && program.tool_changes) || []).map(([, t]) => t))].filter(Boolean);
// Every length counts from the tool Z zero was set with (tool_lengths.py). A tool nobody measured is not cut with.
const NO_LENGTHS = { known: [], holders: false, from: null, again: null, whole: false, stops: [], stop: 0, wcs: '' };
const lengths = (s = state) => (s && s.lengths) || NO_LENGTHS;
const knows = (n, s = state) => lengths(s).known.includes(n);
const mustMeasure = (s) => lengths(s).stop > 0 && !knows(s.tool_change_number, s) && !trusts(s);
/** at this tool change somebody has said that the length in the tool table is right */
let trusted = '';
const changeKey = (s) => `${s.prog_version} ${lengths(s).stop} ${s.tool_change_number}`, trusts = (s) => trusted === changeKey(s);
/** the tool that is asked for has a length in the tool table, which nobody has touched off here */
const hasLength = (s) => mustMeasure(s) && Math.abs((tools.tools.find((t) => t.tool === s.tool_change_number) || {}).z_offset || 0) > 1e-6;
const toolText = (n) => (toolInfo(n) ? `T${n}, ${toolInfo(n)}${madeOf(n)}` : `T${n}`);
let changing = false;      // the run is being ended to measure a tool
async function lengthAct(req) {
  const r = await post('/api/setup', req);
  if (!r.ok) say(r.message);
  return r.ok;
}
async function measureNow() {
  changing = true;
  try {
    const n = state && state.tool_change_number, r = await post('/api/setup', { action: 'tool_stop' });
    ready.same = r.ok ? n : 0;                  // (stopped only to measure it: the clamps are where they were)
    if (!r.ok || /from the beginning/.test(r.message)) say(r.message);       // the place was lost with a change of the program
    if (r.ok) showView('ready', true);
  } finally { changing = false; }
}
/** the step that gives tool n its length: it touches a surface of known height */
function lengthStep(n, s) {
  const from = lengths(s).from;
  const key = `${n}:${from ? from.line : 0}:${s.prog_version}`;
  if (ready.touch.key !== key) {
    const left = program ? surfaceLeft(programAt(program, stage.stations, from ? from.line : 0), from ? from.line : 0) : { z: 0, raw: true };
    ready.touch = { key, ...left, text: String(+(left.z * (mm() ? 25.4 : 1)).toFixed(4)) };
  }
  const { z, raw } = ready.touch;
  return setter.step({ id: 'length' + n, tool: n, name: `T${n} length`, done: knows(n, s), put: `Put in ${toolText(n)}${outText(n)}.`,
    tell: `Put in ${toolText(n)}${outText(n)}. ${from && raw ? 'Beside the cuts, bring it down' : 'Bring it down'} until it just touches ${raw ? 'the top of the part' : 'the top as it is now, faced'}, at Z ${len(z)}.`,
    act: [`T${n} touches`, async () => {
      const v = typedLength(ready.touch.text);
      if (v === null) { say('Height it touches: type a number, such as 0.25 or 1/4'); return; }
      if (await lengthAct({ action: 'tool_measure', tool: n, at: v / (mm() ? 25.4 : 1) })) info(`T${n} is measured. Raise it clear of the part and the clamps, then cut.`);
    }],
    also: ['Use its length from the tool table', () => lengthAct({ action: 'tool_trust', tool: n })] }, n);
}
/** below the pad: where it touches when that is somewhere else, and whether lengths last */
function lengthExtras() {
  const box = el('div', 'length-more');
  const row = el('label', 'two');
  row.append(el('span', 'lbl', `Height it touches, ${mm() ? 'mm' : 'in'}`));
  const inp = el('input');
  inp.inputMode = 'decimal';
  inp.value = ready.touch.text;
  inp.oninput = () => { ready.touch.text = inp.value; };
  row.append(inp);
  const keep = el('label', 'keep');
  const c = el('input');
  c.type = 'checkbox';
  c.checked = lengths().holders;
  c.onchange = () => lengthAct({ action: 'tool_holders', on: c.checked });
  keep.append(c, el('span', '', 'My tools stay in their holders: remember their lengths'));
  box.append(row, keep);
  return box;
}
/** a ticked length: the cutter may have been changed since */
function otherCutter(n) {
  const row = el('div', 'extras');
  const b = el('button', 'quiet', `Another cutter is in T${n}`);
  b.onclick = () => step(() => lengthAct({ action: 'tool_forget', tool: n }));
  row.append(b);
  return row;
}
/** what has to be loaded for the open program, by who planned it; null: nobody has said */
const loadOf = () => (program && part.title === program.title && (part.cuts || {}).load) || null;
/** the open program's tools that are others in the table now than those it was made for, in words */
function changedTools() {
  if (!program || beside.now.on) return [];
  // (one that was not planned here says itself what it was made for, such as LOAD 3IN FLY CUTTER IN T20)
  if (part.title !== program.title || !part.with || !Object.keys(part.with).length) { const k = tools.units === 'mm' ? 25.4 : 1; return tools.tools.length ? otherThanSaid(usedTools(), program.gcode || '', tools.tools.map((t) => ({ ...t, diameter: (Number(t.diameter) || 0) / k })), len, mm()).map((t) => t.replace(/\.$/, '')) : []; }
  return othersNow(part.with, usedTools(), Object.fromEntries(((part.cuts || {}).tools || []).map((t) => [t.tool, t.deep])));
}
/** The open program turns faster than this spindle: LinuxCNC turns that down without a word and feeds on as fast. '' or the words. (3 %: as the saved file itself reckons it, take_along.js) */
let fastOf = { p: null, rpm: 0 };
function tooFast() {
  if (!program || !program.gcode || !tools.max_rpm) return '';
  if (fastOf.p !== program) fastOf = { p: program, rpm: [...program.gcode.matchAll(/^\s*(?:N\d+\s*)?S(\d+)/gm)].reduce((n, m) => Math.max(n, Number(m[1])), 0) };
  return fastOf.rpm > tools.max_rpm * 1.03 ? `This program turns up to ${fastOf.rpm} rpm, your spindle ${tools.max_rpm}. It would turn slower and feed on as fast, which breaks the cutter` : '';
}
/** can the open program be made again here, from its part? */
const makable = () => !!program && !!part.script && part.title === program.title && !fromOf(program.origin).includes('gcode');
/** the cutters that somewhere take too much, as it is reckoned under 2 Cuts, in words */
const tooHardCuts = () => (loads && hasCuts() ? loads.tooMuch() : []).slice(0, 4).map((q) => { const c = cuts.cutAt(q.line); return { tool: q.tool, words: `T${q.tool} ${toolInfo(q.tool)} works too hard${c ? ` in ${sentence(c.title)}` : ''}: ${q.load < 1.95 ? q.load.toFixed(1) : Math.round(q.load)} times what ${q.spun ? 'the spindle should give' : 'it stands'}` }; }), tooHard = () => tooHardCuts().map((q) => q.words);
/** the same for any program. was: {T: [diameter, words]} as they were, numbers: those it uses, deep: {T: how far it goes down} */
function othersNow(was, numbers, deep) {
  const used = new Set(numbers), k = tools.units === 'mm' ? 25.4 : 1, now = tools.tools.filter((t) => used.has(t.tool)).map((t) => ({ ...t, diameter: t.diameter / k }));
  const size = (d) => (mm() ? `${+(d * 25.4).toFixed(2)} mm` : `${+d.toFixed(4)} in`), all1 = (w) => String(w || '').replace(/, sim tool.*$/, ''), plain1 = (w) => all1(w).replace(/^\[[^\]]*\]\s*/, '');
  return otherTools(was, now, (t) => kindUse({ ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }), deep).map((q) => {
    // (what is in the brackets is said when the rest is the same)
    const say = plain1(q.was[1]) === plain1(q.now[1]) ? all1 : plain1;
    return `T${q.tool} was ${say(q.was[1]) || 'another tool'}, ${size(q.was[0])}, when this was made. In the tool table here it is ${say(q.now[1]) || 'something else'}, ${size(q.now[0])}`;
  });
}
/** taps, reamers and boring bars of the open program that go into metal where it has made no hole before (no_hole.js), looked for once. Not where an earlier program has made it: for another side, or after another setup */
let holesOf = { p: null, t: null, list: [] };
function noHoles() {
  if (!hasCuts() || beside.now.on || (program.origin || {}).other_side || (part.title === program.title && part.made && setupBefore(part.made, part.setupNow))) return [];
  if (holesOf.p !== program || holesOf.t !== tools.tools) holesOf = { p: program, t: tools.tools, list: withoutHole({ segs: program.result.segments, text: program.gcode, table: inchTools(), stock: block(), until: (holdingsIn(program.gcode)[1] || {}).stop || 0, mm: mm() }) };
  return holesOf.list;
}
const spot = (v) => String(+(v * (mm() ? 25.4 : 1)).toFixed(mm() ? 2 : 3));
/** what no tool here could make when the open program was made */
const notMade = () => (program && part.title === program.title ? (part.notes || []).filter((q) => /^Not made: /.test(q)) : []);
const missingTools = () => usedTools().filter((n) => tools.tools.length && ((tools.out || []).includes(n) || !(tools.tools.find((t) => t.tool === n) || {}).diameter));
const ready = { key: '', stock: false, tools: false, zero: false, zeroed: '', vises: {}, open: '', touch: {}, wish: 0, same: 0, faced: 0 };       // faced: the holding whose raw top is cut off already, in a run before; vises: 2 -> 'XY', the axes set at the second one; wish: the line to begin at, once the zero is set; same: a run was stopped only to measure this tool
Object.assign(ready, { seat: '', axes: '' });          // at a turn: that the piece lies as said, and which axes were set there by hand or with the probe
let finished = false;      // the last cut ran to its end
let cutting = false;
let stopped = false;
let faultsThen = 0;        // how many faults there had been when it began
async function home() {
  const r = await cmd('home');
  if (r.need_confirm && await ask(r.message, r.yes || 'YES: SET ZERO HERE')) await cmd('home', { confirm: true });
}
/** the things to do before cutting, in order: {id, name, done, tell, act: [button text, action]} */
function todo(s = state) {
  const wp = block();
  const missing = missingTools(), changed = changedTools();
  if (!s.all_homed) { ready.zero = false; ready.zeroed = ''; ready.vises = {}; ready.another = null; finder.forget(); }
  const from = lengths(s).from;
  const first = usedTools()[0];
  // kept lengths can all be set before a program that can't be started in its middle; else each is set at its change
  const need = ((lengths(s).whole || setter.all) && lengths(s).holders ? usedTools() : [first]).filter(Boolean);
  const wcs = lengths(s).wcs, whole = wholeNow(), turned = turnNow(s, whole, 'next');
  return [
    { id: 'power', name: 'Power', done: s.machine_on && !s.estop, tell: s.estop ? 'The E-stop is on. Release it first.' : '', act: ['Turn power on', () => cmd('power')] },
    { id: 'home', name: 'Home', done: s.all_homed, tell: s.home_moves ? 'The axes go to their home switches by themselves. Is the way clear?' : s.backend === 'linuxcnc' ? 'Jog each axis slowly to its mark, then home. There are no travel limits until then.' : 'So the machine knows where its axes are.', act: ['Home the machine', home] },
    ...air.steps(s),
    ...(verdict && verdict.ok === false ? [{ id: 'check', name: 'Check', done: !!ready.anyway, tell: `The check found: ${verdict.text}.`, act: ['See what is wrong', () => { go('idea'); if (verdict && verdict.look) verdict.look(); else if (verdict && verdict.under && !verdict.above) undercut.show(verdict.under); else show('compare'); }], also: ['Cut anyway', () => { ready.anyway = true; }] }] : []),
    ...beside.now.ready(ready, () => go('idea')),
    ...(noHoles().length ? [{ id: 'nohole', name: 'No hole', done: ready.nohole === noHoleTold(noHoles(), spot), tell: noHoleTold(noHoles(), spot), act: ['See where', () => { go('idea'); show('stock'); stage.lookAt(noHoles()[0].at, { seg: noHoles()[0].seg }); }], also: ['The holes are there', () => { ready.nohole = noHoleTold(noHoles(), spot); }] }] : []),
    ...(missing.length ? [{ id: 'tools', name: 'Tools', done: ready.tools === missing.join(), tell: `T${missing.join(', T')}: not in the shop, or without a diameter in the tool table.`, act: ['Cut anyway', () => { ready.tools = missing.join(); }] }] : []),
    ...(tooFast() ? [{ id: 'fast', name: 'Spindle', done: false, tell: `${tooFast()}.`, act: makable() ? ['Make it again', () => { go('idea'); madeHere(false); }] : ['Back to the program', () => go('idea')] }] : []),
    ...(changed.length ? [{ id: 'others', name: 'Other tools', done: ready.others === changed.join(), tell: `${changed.join('. ')}. ${/The program (?:says|was made for) /.test(changed[0]) ? 'Put that tool in and say so in the tool table, or make the program again with the tools here.' : 'Make the program again with the tools here.'}`, act: ['Back to the program', () => go('idea')], also: ['Cut anyway', () => { ready.others = changed.join(); }] }] : []),
    ...(softTools().length ? [{ id: 'made', name: 'Carbide', done: ready.made === softTools().join(), tell: `T${softTools().join(', T')} must be carbide: the speeds are for that, and high-speed steel would burn.`, act: ['It is carbide', () => { ready.made = softTools().join(); }] }] : []),
    ...loadStep({ load: loadOf(), tools, name: toolText, ticked: ready.load, tick: (words) => { ready.load = words; }, send: sendLevels }),
    ...wear.steps(),
    ...viseSteps(whole, { vise: viseCtx.vise, keep: () => viseBox().onsubmit({ preventDefault() {} }), again: async () => { showView('make'); await sizes.again(null); } }),
    ...(from ? [...turnSteps(turned, { ready, act: turnAct, where: () => (!whole ? '' : rawTop() ? `${zeroParts(seatBlock(), len)[0]}, and for Z touch the raw top: what comes off it is counted in` : zeroParts(seatBlock(), len).join(', ')) }), ...(clamps.stop && ready.same !== from.tool ? [stockStep(`${clamps.places(from.line)}.`)] : []), lengthStep(from.tool, s), ...setter.steps()] : [
    stockStep((program.origin || {}).other_side ? `Clamp the part from ${shownName(program.origin.based)}${/^(|bottom)$/.test(program.origin.called || '') ? ' with its other side up' : ''}. ${(part.notes || []).find((x) => /^(Turn the part over|Stand it) /.test(x)) || ''}` : wp && whole ? [firstWords(whole, sizeText(wp), metalSaid(wp).trim()), ...blockSays().map((t) => `${t}.`), countsOn(whole)].filter(Boolean).join(' ') : wp ? `${/^ on a board, stuck/.test(heldWords()) ? 'Put' : 'Clamp'} a ${sizeText(wp)} block${metalSaid(wp) ? ` of${metalSaid(wp)}` : ''}${heldWords()}${copies.now && copies.now.way === 'vises' ? `, one in each of the ${copies.now.count} vises${copies.apart()}` : ''}.${wp.estimated ? ' The size is a guess from the tool path.' : ''}${blockSays().filter((t) => !/^Lay it on a board/.test(t)).map((t) => ` ${t}.`).join('')}` : 'Clamp the stock.'),
    ...(wcs ? [{ id: 'wcs', name: 'Work offset', done: false, tell: `This program is in ${wcs}, the machine is in ${s.wcs}.`, act: [`Go to ${wcs}`, () => post('/api/setup', { action: 'select_wcs', index: WCS.indexOf(wcs) + 1 })] }] : []),
    zeroStep(wp),
    ...otherZeros(copies.now).map((name, i) => ({ id: `vise${i + 2}`, vise: i + 2, name: `Zero of vise ${i + 2} (${name})`, done: !ready.zero ? false : (ready.vises[i + 2] || '').length === 3,
      tell: s.probe && s.probe.z_set ? `With the probe again, below: find X, Y and Z of the block in vise ${i + 2}.` : `With the same tool${first ? `, ${toolText(first)}` : ''}: jog it to ${wp ? rawTop() ? `${zeroParts(wp, len, sawn())[0]}, on the raw top` : zeroParts(wp, len, sawn()).join(', ') : 'the zero'} of the block in vise ${i + 2} and set X, Y and Z there.`, act: ['It is set already', () => { ready.vises[i + 2] = 'XYZ'; }] })),
    ...(ready.zero ? [...need.slice(0, 1).map((n) => lengthStep(n, s)), ...setter.steps(), ...need.slice(1).map((n) => lengthStep(n, s))] : [])]),
  ];
}
/** the form of the vise in the list, kept while that is drawn again */
let viseEl = null;
const viseBox = () => { if (!viseEl) { viseEl = viseForm(viseCtx, () => { viseEl = null; }); viseEl.querySelector('button').hidden = true; } return viseEl; };
/** what the service does at a turn (turned_zero.py) */
async function turnAct(body) { const r = await post('/api/setup', body); if (r.ok) { ready.axes = ''; info(r.message); } else say(r.message); return r.ok; }
/** the run is ended at the turn it waits at, so that the zero can be found; how: 'probe' or 'hand' */
async function endAtTurn(how) {
  changing = true;
  try {
    // (it lies there: said before the machine answers, or the page asks for it once more until then)
    const q = turnNow(state, wholeNow()), was = ready.seat;
    ready.seat = q ? `${q.k} ${q.t.words}` : '';
    const r = await post('/api/setup', { action: 'turn_stop' });
    if (!r.ok) { ready.seat = was; say(r.message); return; }
    Object.assign(ready, { axes: '', open: 'turned' });
    showView('ready', true);
    ready.open = 'turned';
    if (how === 'probe' && q) await finds.open(q.k);
    renderReady();
  } finally { changing = false; }
}
/** the next start is at this holding; false: it is not in like that */
async function beginAt(k) {
  const q = state.turns && state.turns.holdings[k];
  if (!q || (q.stop && !await ask(`Does the part lie as for holding ${q.n} of ${q.of}, ${q.words.toLowerCase()}${q.part ? `, part ${q.part}` : ''}? All that comes before that has to be cut already.`, `YES: BEGIN THERE`))) return false;
  Object.assign(ready, { same: 0, axes: '', seat: `${k} ${q.words}` });
  await step(() => turnAct({ action: 'turn_from', holding: k }));
  showSeat();
  return true;
}
/** it is ticked for these very words: with other clamps, another vise or another distance between vises it has to be read again */
const stockStep = (words) => { const tell = [words, ...(part.title === (program || {}).title ? (part.notes || []).filter((x) => /goes down beside the block|^The tools go .* under the plate/.test(x)) : [])].join(' '); return { id: 'stock', name: 'Stock', done: ready.stock === tell, tell, act: ['Stock is clamped', () => { ready.stock = tell; }] }; };
/** ', in the vise, ...' when the part's Python says so for the first side */
const heldWords = (all) => {
  const m = part.title === (program || {}).title && !((program || {}).origin || {}).other_side ? /^vise\(jaws="([XY])", grip=([\d.]+)/m.exec(part.script) : null;
  const own = clamps.words(all), free = all ? heldFree(ringNow(), !!own) : '', seen = m || own || free || copies.now || nest.on || ((program || {}).origin || {}).other_side ? '' : stage.heldLong(mm());
  if (seen) return ` ${seen}`;
  const [table] = own ? blockSays().filter(ofBoard) : [];
  if (table) return `${own}. ${table}${free}`;
  return m ? ` in the vise, ${+m[2]} ${/^units\("inch"\)/m.test(part.script) ? 'in' : 'mm'} deep in the jaws, which close ${m[1] === 'Y' ? 'front to back' : 'left to right'}` : own + free;
};
// X and Y can come from a kept zero (the one this part was last cut with, else the default); Z moves
// with the stock and is always set by hand
const WCS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59', 'G59.1', 'G59.2', 'G59.3'];
/** How far the raw top lies over the program's zero, inches, for the holding that is next: a tool can touch only the raw top, so Z is set to that when it does. 0: the zero is on top, or nobody knows */
const holdingNow = () => { const q = turnNow(state, wholeNow(), 'next'); return q ? q.t.n : 1; };
const rawTop = () => { const wp = view === 'ready' ? seatBlock() : null; return wp && ready.faced !== holdingNow() && !wp.estimated && !sawn() && wp.max[2] > 0.0005 ? wp.max[2] : 0; };
function zeroStep(wp) {
  const [at, on] = wp ? zeroParts(wp, len, sawn()) : ['the program\'s zero', ''];
  const xy = ready.zeroed.includes('X') && ready.zeroed.includes('Y');
  const kept = zeros.part ? 'part' : zeros.default ? 'default' : '';
  const asIs = () => { ready.zero = true; };
  const it = { id: 'zero', name: 'Zero', done: ready.zero };
  // the last piece is out and another block is in its place
  if (ready.another && !ready.zeroed) return { ...it, tell: ANOTHER_BLOCK, act: ['It sits just the same', () => sameBlock(ready)] };
  const first = usedTools()[0];
  const tool = first ? toolText(first) : 'the tool';
  if (xy) return { ...it, tell: `X and Y are set. ${state && state.probe && state.probe.in && !state.probe.no_z ? 'Find the top with the probe below. Or: ' : ''}${first ? `Put in ${tool}${outText(first)}${outText(first) && ','} and bring it down` : 'Bring the tool down'} ${rawTop() ? `until it touches the raw top, then press Z. The page counts in the ${len(rawTop())} that are faced off` : on ? `until it touches: Z is zero ${on}` : 'to Z zero'}.`, act: ['Z is already set', asIs] };
  if (kept) return { ...it, tell: `The part's zero is ${at}. ${kept === 'part' ? 'You have cut this part before.' : 'The default zero can be used if the stock sits there.'} Or jog ${first ? `${tool},` : 'the tool'} there.`,
    act: [kept === 'part' ? 'Same zero as last time' : 'Use the default zero', () => useZero(kept)] };
  return { ...it, tell: `${first ? `Put in ${tool}${outText(first)}${outText(first) && ','} and jog it` : 'Jog the tool'} to ${at}${rawTop() ? '. For Z touch the raw top: what is faced off it is counted in' : on ? `, ${on}` : ''}.`, act: ['Zero is already set', asIs] };
}
// the whole program so much higher that nothing is touched (next_air.js, air_run.py)
const air = createAir({ el, box: $('air'), mm, show: len, post, say, version: () => (program || {}).version, clamps: () => clamps.all(), from: () => (lengths().from || {}).line || 0, live: (s) => isLive(s), redraw: () => { renderReady(); renderDock(state); }, places: () => (state && !isLive(state) && state.pos_mach ? [(state.pos_mach[2] - state.pos_work[2]).toFixed(3), state.table_version, lengths().known] : 0) });
let zeros = { default: null, part: null };
async function loadZeros() { zeros = (await get('/api/setup')).zeros || zeros; renderReady(); renderDock(state); }
async function useZero(which) {
  const r = await post('/api/setup', { action: 'use_zero', which });
  if (!r.ok) { say(r.message); return; }
  info(r.message);
  ready.zeroed = 'XY';
}
const nextTodo = (s) => todo(s).find((x) => !x.done) || null;
function nowZero(axes) {
  if (turnNow(state, null, 'next')) { ready.axes = [...new Set((ready.axes || '') + axes)].join(''); renderReady(); renderDock(state); return; }          // (at a turn it is that holding's zero, not the first one's)
  for (const a of axes) if (!ready.zeroed.includes(a)) ready.zeroed += a;
  if (ready.zeroed.length === 3) { ready.zero = true; ready.another = null; ready.open = ''; }
  renderReady();
  renderDock(state);
}
// Z zero says which tool it was set with: the lengths of the others count from it
{
  const b = document.querySelector('[data-zero-axis="Z"]');
  const plain = b.onclick;
  b.onclick = async (e) => {
    const n = view === 'ready' ? (turnNow(state, null, 'next') ? lengths().from.tool : usedTools()[0]) : state.tool;          // by hand: the one that is in
    // (another work offset than the program's is in use by hand: that one is meant. A tool's zero would go to the program's)
    if (!n || (view !== 'ready' && lengths().wcs)) { plain(e); setTimeout(() => { if (Math.abs(state.pos_work[2]) < 1e-3) nowZero('Z'); }, 500); return; }
    if (state.tool && state.tool !== n && !await ask(`The machine has T${state.tool} in the spindle. Is ${toolText(n)} in it now?`, `YES: T${n} IS IN`)) return;
    const at = rawTop();
    if (await lengthAct({ action: 'tool_zero', tool: n, at })) { info(at ? `Z is ${len(at)} where T${n} touches, the raw top` : `Z is zero where T${n} touches`); nowZero('Z'); }
  };
}
// a zero counts once the service shows the axis at zero after the press
for (const b of all('[data-zero-axis]')) if (!b.dataset.zeroAxis.includes('Z')) b.addEventListener('click', () => {
  setTimeout(() => nowZero([...b.dataset.zeroAxis].filter((a) => Math.abs(state.pos_work['XYZ'.indexOf(a)]) < 1e-3)), 500);
});
// Several vises, each with its own zero: the buttons set that of the vise whose step is open. The offset in use stays the first
// one: with another one in use, Z zero of a tool would go back to the program's own and be set there, at the wrong height
const atVise = () => { if (view !== 'ready') return 0; const list = todo(state), at = list.find((x) => x.id === ready.open && x.vise) || list.find((x) => !x.done); return (at && at.vise) || 0; };
async function viseZero(n, axes, body) {
  const first = usedTools()[0];
  if (axes.includes('Z') && state.probe && state.probe.z_set && !(state.tool === first && knows(first))) { say('Z of the first vise was set with the probe: set it here with the probe too, below'); return false; }
  if (axes.includes('Z') && state.tool && first && state.tool !== first) { say(`Z zero is set with ${toolText(first)}, as at the first vise. T${state.tool} is in the spindle`); return false; }
  const r = await post('/api/setup', { ...body, index: n });
  if (!r.ok) { say(r.message); return false; }
  ready.vises[n] = [...new Set((ready.vises[n] || '') + axes)].join('');
  info(`${axes.split('').join(' and ')} set for vise ${n}`);
  if (ready.vises[n].length === 3) ready.open = '';
  renderReady();
  renderDock(state);
  return true;
}
document.querySelector('.zeros').addEventListener('click', (e) => {
  const b = e.target.closest('[data-zero-axis]'), n = b && atVise();
  if (!n) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  viseZero(n, b.dataset.zeroAxis, { action: 'zero_axis', axis: b.dataset.zeroAxis, ...(b.dataset.zeroAxis === 'Z' ? { at: rawTop() } : {}) });
}, true);
// what the main button does not offer now
/** a run that was stopped may have cut the raw top off: whoever sets Z again then touches the faced one */
function topExtras() {
  const n = holdingNow(), off = ready.faced === n;
  if (!rawTop() && !off) return [];
  const row = el('div', 'extras'), b = el('button', 'quiet', off ? 'The raw top is still on it' : 'The top is faced already');
  b.onclick = () => step(() => { ready.faced = off ? 0 : n; });
  row.append(b);
  return [row];
}
function zeroExtras() {
  const row = el('div', 'extras');
  const add = (text, act) => { const b = el('button', 'quiet', text); b.onclick = () => step(act); row.append(b); };
  const xy = ready.zeroed.includes('X') && ready.zeroed.includes('Y');
  if (ready.another && !xy) { add('Same corner, but set Z again', () => { ready.zeroed = 'XY'; }); return row; }
  if (!xy && zeros.part && zeros.default) add('Use the default zero', () => useZero('default'));
  if (!xy && (zeros.part || zeros.default)) add('Zero is already set', () => { ready.zero = true; });
  if (xy) add('Make this X and Y the default', async () => { const r = await post('/api/setup', { action: 'keep_zero', which: 'default' }); if (r.ok) { info(r.message); zeros = r.setup.zeros; } else say(r.message); });
  return row;
}
const finder = createFinder({
  el, keep, mm, block: seatBlock, post, say, info, ask,
  sawn: () => !!sawn(),
  place: (axis) => state.pos_mach['XYZ'.indexOf(axis)],
  zeroed: (axis) => { const n = atVise(); if (!n) { nowZero(axis); return; } ready.vises[n] = [...new Set((ready.vises[n] || '') + axis)].join(''); renderReady(); renderDock(state); },
  index: () => atVise(),
});
// the same with a touch probe: the control finds the place itself (touch_probe.py)
const probe = createProbe({
  el, keep, mm, block: seatBlock, post, say, info, ask,
  sawn: () => !!sawn(), version: () => (program || {}).version, index: () => atVise(), state: () => state, idle: () => !!state && !state.sim.on && !isLive(state) && !noLink,
  stop: () => cmd('motion_stop'), set: () => (atVise() ? ready.vises[atVise()] || '' : ready.zeroed),
  zeroed: (axes, n) => { if (n === WCS.indexOf(state.wcs) + 1) { nowZero(axes); return; } ready.vises[n] = [...new Set((ready.vises[n] || '') + axes)].join(''); if (ready.vises[n].length === 3) ready.open = ''; renderReady(); renderDock(state); },
});
{ const forget = finder.forget; finder.forget = () => { forget(); probe.forget(); }; }
// the tools' lengths on a tool setter (tool_setter.py)
const setter = createSetter({
  el, keep, mm, post, say, info, ask, knows, state: () => state, idle: () => !!state && !state.sim.on && !isLive(state) && !noLink, stop: () => cmd('motion_stop'), version: () => (program || {}).version,
  redraw: () => { renderReady(); renderDock(state); }, dock: () => renderDock(state), wants: () => usedTools().filter((n) => !knows(n)), holders: () => lengths().holders, from: () => !!lengths().from, hold: () => lengthAct({ action: 'tool_holders', on: true }),
  at: () => { const v = typedLength(ready.touch.text); return v === null ? null : v / (mm() ? 25.4 : 1); }, top: () => (program ? topOf(block(), sawn()) : null),
  high: () => { const b = block(), c = clamps.top; return c !== null ? { z: Math.max(c, b ? b.max[2] : c), what: 'the clamps' } : b && !b.estimated ? { z: b.max[2], what: 'the block' } : null; },
  zeroed: (axes, n) => { if (n === WCS.indexOf(state.wcs) + 1) nowZero(axes); },
});
// the finished part measured with the probe, still clamped (next_inspect.js, part_probe.py); the same box finds a piece that was clamped anew: inspect.find()
const inspect = (() => {
  const box = el('div');
  let drawn = '', shown = '';
  $('measure').before(box);
  const x = createInspect({
    el, keep, mm, post, say, info, ask, state: () => state, idle: () => !!state && !state.sim.on && !isLive(state) && !noLink, stop: () => cmd('motion_stop'), version: () => (program || {}).version,
    redraw: () => { x.card(); renderReady(); renderDock(state); }, dock: () => renderDock(state), measured: (rows) => { if (!go('gcode')) return; showLines('sum'); measure.take(rows); }, tight: { wants: () => tight.wants(), take: (rows) => { showView('make'); if (go('cuts')) tight.take(rows); } },
    job() {
      const map = stage.piece(), wp = block(), at = placesOf(copies.now)[0], setup = part.setupNow;
      if (!part.made || !setup || !map) return { why: 'The finished cut has to be shown here first: bring the time line to its end' };
      const own = { min: [map.lo[0], map.lo[1], map.bottom], max: [map.lo[0] + map.span[0], map.lo[1] + map.span[1], wp ? wp.max[2] : map.lo[2] + map.span[2]] };
      return { res: part.made, setup, map, at, list: part.cuts, ...holdBoxes(part.made, setup, own, clamps.all()) };
    },
  });
  /** the line on the card: there is a part, a machine with a probe, and nothing else is being made */
  x.card = () => {
    const can = x.can() && !!part.made && part.title === (program || {}).title && hasCuts() && !onCard() && !nest.on && !!verdict, key = String(can);
    if (key === shown) return;
    shown = key;
    box.hidden = !can;
    if (!can) { box.replaceChildren(); return; }
    const row = el('div', 'extras'), b = el('button', 'quiet', 'Measure it with the probe');
    b.title = 'The finished part, still clamped: the machine measures its sizes itself';
    b.onclick = async () => { await endSim(); x.open(); showView('ready'); };
    row.append(b);
    box.append(row);
  };
  /** instead of the list of Get ready, with the pad for jogging below it */
  x.draw = (s) => {
    const key = JSON.stringify(x.key(s));
    if (key === drawn && checksKey === 'inspect') return;
    drawn = key; checksKey = 'inspect';
    document.body.append($('jogbox'));
    const li = el('li', 'open length'), pad = el('div'), d = x.box();
    pad.dataset.jog = '';
    li.append(d, ...(s.inspect && s.inspect.can && (s.probe || {}).in ? [pad] : []));
    $('checks').replaceChildren(li);
    placeJog();
  };
  const { close } = x;
  x.close = () => { if (x.on) { checksKey = ''; close(); } };
  return x;
})();
// the same for a piece that was clamped anew, in a program for the whole part (next_found.js)
const finds = createFound({ el, inspect, stations: () => stationsNow(), program: () => program, whole: () => wholeNow(), made: () => (part.title === (program || {}).title ? part.made : null), tools: () => inchTools(), post, turned: turnAct, say, info, state: () => state,
  show: () => { if (view !== 'ready') showView('ready', true); renderReady(); }, set: () => { ready.zero = true; }, redraw: () => { checksKey = ''; renderReady(); renderDock(state); } });
/** the next start is at this tool change; false: the piece is not cut up to there */
async function beginWith(at) {
  const turns = (state.turns || {}).holdings || [], k = turns.findIndex((h) => h.stop && h.change === at.line), lies = [...turns].reverse().find((h) => h.stop && h.change < at.line);
  if (k > 0) return beginAt(k);
  if (!await ask(`Is this piece cut already by all the tools before T${at.tool}? It goes straight down to where they left off${lies ? `. The part has to lie as for holding ${lies.n}, ${lies.words.toLowerCase()}` : ''}${clamps.stop ? `. ${clamps.places(at.line)}` : ''}`, `YES: BEGIN WITH T${at.tool}`)) return false;
  ready.same = 0;
  await step(() => lengthAct({ action: 'tool_from', line: at.line }));
  return true;
}
// how true the mill itself is: measured step by step (check_machine.py)
const check = createCheck($('check'), {
  el, mm, post, get, say, info, ask, placeJog: () => placeJog(), state: () => state, idle: () => !!state && !state.sim.on && !isLive(state) && !noLink, may: () => login.may() === 'run',
  made: () => showView('make'), save: (name, html) => saveFile(name, html, 'text/html'),
  print(html) { const f = el('iframe'); f.hidden = true; f.srcdoc = html; f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }; document.body.append(f); },
});
$('b-check').onclick = () => showView('check');
$('check-close').onclick = () => showView('machine');
let checksKey = '';
function placeJog() {
  const home = view === 'machine' && $('by-hand').open ? $('jog-here') : null;
  const step = view === 'ready' ? document.querySelector('#checks [data-jog]') : view === 'check' ? document.querySelector('#check [data-check-jog]') : null;
  const at = home || step;
  const box = $('jogbox');
  if (!at) { if (!box.hidden) jog.stopAll(); box.hidden = true; document.body.append(box); return; }
  if (box.parentElement !== at) at.append(box);
  if (box.hidden) { box.hidden = false; jog.load(); }
}
$('by-hand').ontoggle = () => { placeJog(); jog.load(); };
function renderReady(s = state) {
  if (!s || view !== 'ready') return;
  if (inspect.on) { inspect.draw(s); return; }
  const list = todo(s);
  const next = list.find((x) => !x.done);
  const key = JSON.stringify([list.map((x) => [x.id, x.done, x.tell]), ready.zeroed, ready.axes, ready.seat, ready.vises, ready.open, zeros, lengths(s), mm(), probe.key(s), setter.key(s), !next && [(mainNow(s) || {}).kind, (mainNow(s) || {}).off, dirtyText(), s.kept_back], air.key(s), finds.key(s), photos.key()]);
  if (key === checksKey) return;
  checksKey = key;
  setter.clear();
  document.body.append($('jogbox'));          // kept while the list is drawn again
  $('checks').replaceChildren(...list.map((x) => {
    const open = x === next || ready.open === x.id;
    const li = el('li', (x.done ? 'ok' : '') + (open ? ' open' : ''));
    const b = el('button', 'item');
    b.append(el('span', 'tick', x.done ? '✓' : ''), el('b', '', x.name));
    b.onclick = () => { ready.open = ready.open === x.id ? '' : x.id; renderReady(); };
    li.append(b);
    if (open && x.tell) li.append(el('p', '', x.tell));
    if (open && (x.id === 'stock' || x.id === 'seat')) { const r = photos.row(x.id === 'seat' ? turnNow(s, null, 'next').t.n : 1, 'ready'); if (r) li.append(r); }
    if (open && x.hold) li.append(setter.box(x.what, x.tool || x.n));
    if (open && (x.id === 'zero' || x.id === 'turned' || x.vise || (x.tool && !x.done) || x.hold || (x.id === 'home' && s.backend === 'linuxcnc'))) { const d = el('div'); d.dataset.jog = ''; li.append(d); }
    if (x.tool) li.classList.add('length');
    if (x.hold) li.classList.add('length');
    if (open && x.tool) li.append(...(x.done ? [otherCutter(x.tool)] : [...(x.hold && s.setter.kind === 'fixed' ? [] : [lengthExtras()]), setter.about(x.tool)]));
    if (open && x.id === 'zero' && (!x.done || !atVise())) li.append(finder(), probe());         // (opened again, too: the next block lies a bit elsewhere)
    if (open && x.id === 'turned' && !x.done) li.append(probe());
    if (open && x.form) li.append(viseBox());
    if (open && !x.done && (x.id === 'zero' || x.id === 'turned' || x.vise)) li.append(...topExtras());
    if (open && x.id === 'zero' && !x.done) li.append(zeroExtras(), ...[setter.zero(usedTools()[0])].filter(Boolean));
    if (x.id === 'zero' && probe.said()) li.append(el('p', 'dim', probe.said()));
    if (open && x.vise) { li.classList.add('vise'); if (!x.done) li.append(finder(), probe()); }
    if (open && x.also && !x.done) { const row = el('div', 'extras'); const c = el('button', 'quiet', x.also[0]); c.onclick = () => step(x.also[1]); row.append(c); li.append(row); }
    return li;
  }));
  const { from, again } = lengths(s), more = next && next.hold ? null : setter.extras();
  if (more) { const li = el('li', 'extras'); li.append(more); $('checks').append(li); }
  { const li = finds.row(s, !!ready.zero); if (li) $('checks').append(li); }
  if (air.said(s)) $('checks').prepend(el('li', 'go', air.said(s)));
  if (from || again) {
    const li = el('li', 'extras');
    const b = el('button', 'quiet', from ? 'Start from the beginning instead' : `Start again at T${again.tool} instead`);
    b.onclick = () => { ready.same = 0; return step(() => lengthAct({ action: 'tool_from', line: from ? 0 : again.line })); };
    li.append(b);
    $('checks').append(li);
  }
  // one cutter once more, or all from one on: for a piece that is cut up to there and still clamped
  const stops = lengths(s).stops || [];
  if (!from && (stops.length || ((s.turns || {}).holdings || []).length > 1) && ready.zero) {          // (the zero has to be set: this goes on from there)
    const li = el('li', 'extras begin'), q = el('select');
    q.append(...[['0', 'Begin with the first tool'], ...((s.turns || {}).holdings || []).flatMap((h, k) => (h.stop ? [[`h${k}`, `Begin with holding ${h.n}, ${h.words.toLowerCase()}${h.part ? `, part ${h.part}` : ''}`]] : [])), ...stops.map((t) => [String(t.line), `Begin with ${toolText(t.tool)}`])].map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; }));
    q.setAttribute('aria-label', 'Which tool to begin with');
    q.onchange = async () => { if (q.value[0] === 'h') { if (!await beginAt(Number(q.value.slice(1)))) q.value = '0'; return; } const at = stops.find((t) => String(t.line) === q.value); if (at && !await beginWith(at)) q.value = '0'; };
    const wish = stops.find((t) => t.line === ready.wish);
    if (wish) { ready.wish = 0; setTimeout(() => beginWith(wish), 0); }
    li.append(q);
    $('checks').append(li);
  }
  const m = mainNow(s);
  if (!next) $('checks').append(dirtyText() ? el('li', '', 'What was typed is not in the program yet: finish the edit.') : s.kept_back && m.kind === 'tap' ? el('li', '', s.kept_back)
    : isLive(s) ? el('li', '', 'The program runs.') : m.off || m.kind !== 'hold' ? el('li', '', 'The program is being changed or checked.') : el('li', 'go', `Everything is set. ${from ? `It goes on with T${from.tool}. ` : ''}Hold the green button ${air.on(s) ? 'to run it in the air' : 'to cut'}.`));
  if (!next && !dirtyText() && !s.kept_back) $('checks').append(air.rows(s));
  for (const b of all('.zeros button')) b.classList.toggle('set', [...b.dataset.zeroAxis].every((a) => (atVise() ? ready.vises[atVise()] || '' : ready.zeroed).includes(a)));
  placeJog();
}

// ------------------------------------------------------------------ Machine
function slider(id, name) {
  const r = $(id);
  r.oninput = () => { r.hold = performance.now() + 700; setText(id + '-v', r.value + '%'); clearTimeout(r.tid); r.tid = setTimeout(() => cmd(name, Number(r.value)), 120); };
  return (v) => { if (performance.now() < (r.hold || 0)) return; r.value = v; setText(id + '-v', v + '%'); };
}
const setFeed = slider('o-feed', 'feed');
const setSpdl = slider('o-spdl', 'spindle');
for (const b of all('#rapids button')) b.onclick = () => cmd('rapid', Number(b.dataset.rapid));
$('o-single').onclick = () => cmd('single_block', !state.single_block);
$('o-m01').onclick = async () => { const r = await post('/api/setup', { action: 'optional_stop', on: !state.optional_stop }); if (!r.ok) say(r.message); };
$('m-power').onclick = () => cmd('power');
$('mdi').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('mdi-text').value.trim();
  if (!text) return;
  const r = await post('/api/mdi', { action: 'run', cmd: text });
  setText('mdi-out', r.ok ? `Ran ${r.entry ? r.entry.normalized : text}` : '');
  if (r.ok) $('mdi-text').select(); else say(r.message || 'That line can\'t run');
};
/** the move that is simulated, as programmed; undefined: none is */
const simulated = (s) => (s.sim.active && program ? program.result.segments[s.sim.seg_idx] : undefined), played = () => (playing && program ? program.result.segments[segAtShare(stage.line, cutAt).idx] : undefined);
/** feed and spindle in words: those of this move, or as the machine has them now */
function numbers(s, cut = simulated(s)) {
  const feed = (cut ? cut.feed_ipm || 0 : s.feed_rate) * (mm() ? 25.4 : 1);
  return { feed: cut && cut.type === 'rapid' ? 'Rapid move' : `${feed.toFixed(1)} ${mm() ? 'mm/min' : 'in/min'}`, spindle: cut ? `${Math.round(cut.rpm || 0)} rpm` : s.spindle_dir === 'STOP' ? 'stopped' : `${s.spindle_rpm} rpm ${s.spindle_dir}` };
}
function renderRun(s) {
  { const q = turnNow(s, wholeNow()), key = q ? JSON.stringify([q.k, q.goes, photos.key()]) : ''; if ($('turn').dataset.key !== key) { $('turn').dataset.key = key; renderTurn($('turn'), q, { el, end: endAtTurn, photo: q && photos.row(q.t.n, 'turn') }); } }
  const d = mm() ? 3 : 4;
  const p = s.sim.on && s.sim.pos ? s.sim.pos : s.pos_work;
  const u = mm() ? 25.4 : 1;                    // the machine speaks inches; what is shown is in the program's units
  'xyz'.split('').forEach((a, i) => { setText('w' + a, (p[i] * u).toFixed(d)); setText('g' + a, (s.dtg[i] * u).toFixed(d)); });
  setText('pos-head', `Position, ${mm() ? 'mm' : 'in'}`);
  const cut = simulated(s), n = numbers(s, cut);
  setText('f-feed', cut && cut.type === 'rapid' ? n.feed : `Feed ${n.feed}`);
  setText('f-spdl', `Spindle ${n.spindle}`);
  const tool = cut ? cut.tool : s.tool;
  setText('f-tool', tool ? `T${tool}` : 'No tool');
  setText('f-wcs', s.wcs);
  $('o-feed').disabled = s.sim.on;                // there it would be the simulation's speed: the dock has that
  setFeed(s.feed_override);
  setSpdl(s.spindle_override);
  for (const b of all('#rapids button')) b.classList.toggle('on', Number(b.dataset.rapid) === s.rapid_override);
  $('o-single').classList.toggle('on', s.single_block);
  $('o-m01').classList.toggle('on', s.optional_stop);
  setText('m-power', s.machine_on && !s.estop ? 'Power off' : 'Power on');
  $('m-power').disabled = isLive(s);
}

// ------------------------------------------------------------------ programs
let files = [];
let chosen = '';
async function loadCatalog() {
  const c = await get('/api/catalog');
  // the person's own newest work first: what is clearly newer than the examples that came with the page. Then those with
  // a part behind them: there is something to change and to compare
  const came = c.items.filter((f) => (f.origin || {}).example).map((f) => f.mtime).sort((a, b) => a - b);
  const old = (f) => (came.length && f.mtime > came[came.length >> 1] + 10 ? 0 : 1);
  const bare = (f) => (fromOf(f.origin).includes('gcode') ? 1 : 0);
  files = c.items.sort((a, b) => old(a) - old(b) || (old(a) && bare(a) - bare(b)) || (b.changed || b.mtime) - (a.changed || a.mtime) || a.name.localeCompare(b.name));
  chosen = '';
  renderCatalog();
  if (innerWidth > 760) $('cat-find').focus({ preventScroll: true });          // (on a phone the keyboard would lie over the pictures)
}
let fromPick = '';         // one origin only, or '' for all
const isOpen = (f) => !!program && f.name.toLowerCase() === String(program.title).toLowerCase();
const programList = createProgramList({ el, picture: (tile, f) => small.row(tile, f), row: (f) => programRow(f), open: (name) => openProgram(name), opened: isOpen,
  changed() { const at = $('cat-list').scrollTop; renderCatalog(); $('cat-list').scrollTop = at; } });
/** a program as a line of the list */
function programRow(f) {
  const b = el('button', 'file' + (f.name === chosen ? ' sel' : ''));
  const row = el('div', 'row');
  const name = el('div', '', shownName(f.name) + ' ');
  if (isOpen(f)) name.append(el('em', '', 'open'));
  const chips = el('div');
  chips.append(...fromChips(f.origin));
  row.append(name, chips);
  const o = f.origin || {};
  const kept = history.said(f);
  const pic = el('i', 'pic');
  small.row(pic, f);
  const when = changedOn(f);
  if (when) { const t = el('time', '', when.text); t.title = when.title; chips.prepend(t); }
  b.append(pic, row, el('span', '', o.prompt ? `\u201c${o.prompt}\u201d` : (o.other_side ? sideSaid(o) : o.step || o.dxf || o.svg) || o.title || (basedOn(o, { file: f.name }) ? `Made from ${shownName(o.based)}` : /MADE FROM THE PART$/.test(f.title) ? '' : f.title) || (o.block ? '' : `${f.count} lines`)));
  if (o.block) { const said = b.lastChild, what = said.textContent; said.textContent = what ? `${what}. ${o.block}` : o.block.charAt(0).toUpperCase() + o.block.slice(1); }
  if (kept) b.append(el('span', '', kept.charAt(0).toUpperCase() + kept.slice(1)));
  b.onclick = () => look(f.name);
  b.ondblclick = () => openProgram(f.name);
  return b;
}
function renderCatalog() {
  const q = $('cat-find').value.trim().toLowerCase();
  const found = files.filter((f) => !q || `${f.name} ${shownName(f.name)} ${shownName((f.origin || {}).based)} ${f.title} ${(f.origin || {}).prompt || ''} ${(f.origin || {}).step || ''} ${(f.origin || {}).dxf || (f.origin || {}).svg || ''} ${(f.origin || {}).title || ''} ${(f.origin || {}).based || ''} ${(f.origin || {}).example ? wordsOf(f.name.replace(/\.[^.]+$/, '')) : ''}`.toLowerCase().includes(q));
  const has = (f, k) => fromOf(f.origin).includes(k);
  const chip = (k, name, n) => {
    const b = el('button', fromPick === k ? 'on' : '');
    b.append(k ? el('span', 'from ' + k, name) : name, el('span', '', n));
    b.title = k ? FROM_IS[k] : '';
    b.setAttribute('aria-pressed', String(fromPick === k));
    b.onclick = () => { fromPick = k; renderCatalog(); };
    return b;
  };
  $('cat-from').replaceChildren(chip('', 'All', found.length), ...Object.entries(FROM).map(([k, name]) => [k, name, found.filter((f) => has(f, k)).length]).filter(([k, , n]) => n || k === fromPick).map((q) => chip(...q)));
  const list = found.filter((f) => !fromPick || has(f, fromPick));
  // (all of them, and nothing is looked for: one's own, the examples as cards, the rest behind a line)
  const plain = !!q || !!fromPick;
  $('cat-from').hidden = !plain && !programList.more;
  if (plain) $('cat-list').replaceChildren(...(list.length ? list.map(programRow) : [el('p', 'dim', q ? `Nothing here is called \u201c${$('cat-find').value.trim()}\u201d` : 'None of these')])); else programList.draw($('cat-list'), list);
  const picked = chosen && list.some((f) => f.name === chosen);
  setText('cat-info', picked ? chosen : `${list.length} program${list.length === 1 ? '' : 's'}`);
  $('cat-open').hidden = !picked;
  if (DAY_LIST) $('cat-for-day').hidden = !chosen || login.may() !== 'run';
}
async function look(name) {
  if (playing) play(false);
  history.shut();
  chosen = name;
  renderCatalog();
  const p = await get('/api/catalog/preview?name=' + encodeURIComponent(name));
  if (chosen !== name || view !== 'programs') return;
  if (!p.ok) say(p.error || 'This program does not translate');
  if (!p.result) { endPreview(); return; }          // (it could not be read: what is open stays in the view)
  if (state && (state.sim.active || isLive(state))) return;
  if (stage.showing !== 'stock') show('stock');
  preview = { name };
  stage.setSource(p.result && p.result.segments.length ? { ...p, preview: true, tool_table: p.tool_table || (program && program.tool_table) } : null);
  renderBands();
  render(state);
}
function endPreview() {
  if (!preview) return;
  preview = null;
  useProgram();
}
async function openProgram(name) {
  if (state && isLive(state)) { say('A program is running: open another one when it has ended'); return; }
  if (!sides.busy && !await leaveFirst()) return;
  // (what is set up for this one is kept with it, and is here again when it is opened)
  const typed1 = typedHere().length > 0 && !dropped, from = program && shownName(program.file || program.title);
  await waiting.flush().catch(() => {});
  const slow = setTimeout(() => { info(`Opening ${shownName(name)}…`); clearTimeout(say.tid); }, 400);          // (a long one takes seconds in the copy in the browser)
  tapped = name;
  stage.another(true);
  const r = await post('/api/catalog', { action: 'load', name }).finally(() => clearTimeout(slow));
  if (!r.ok) { if (tapped === name) stage.another(false); say(r.message || 'Not opened'); return; }
  if (begun.on) begun.end(true);
  info(`${shownName(name)} is open${typed1 ? `. What you set up for ${from} waits there` : ''}`);
  // (one that somebody opens begins with the part, wherever the one before was left. While the programs of its other sides are made, the page opens them by itself)
  if (sides.busy || !go('idea')) showView('make');
}
$('b-lib').onclick = () => showView(view === 'programs' ? before : 'programs');
$('prog-btn').onclick = () => { if (begun.on) showView('make'); else if (!hasCuts()) showView('programs'); else showView(view === 'project' ? before : 'project'); };
$('own-close').onclick = () => showView(before);
/** a file of the person's own: a drawing, or a program that is added to the list and opened */
async function openFile(f) {
  if (isDrawing(f)) { openDrawing(f); return; }
  if (state && isLive(state)) { say('A program is running: open the file when it has ended'); return; }
  if (!await leaveFirst()) return;
  if (/\.millpart$/i.test(f.name)) {
    const got = await post('/api/catalog', { action: 'add_pack', text: await f.text() });
    if (!got.ok) { say(got.message); return; }
    await openProgram(got.name);
    return;
  }
  const file = { action: 'add', name: f.name, text: await f.text() };
  let r = await post('/api/catalog', file);
  if (r.ask === 'units') {
    const metric = await ask(`${r.message}. Which are they?`, 'Millimetres', 'Inches');
    if (metric === null) return;
    r = await post('/api/catalog', { ...file, units: metric ? 'mm' : 'inch' });
  }
  if (!r.ok) { say(r.message); return; }
  await openProgram(r.name);
}
$('cat-add').onclick = () => $('cat-file').click();
$('b-new').onclick = newPart;
$('cat-file').onchange = () => { const f = $('cat-file').files[0]; $('cat-file').value = ''; if (f) openFile(f); };
$('cat-close').onclick = () => showView(before);
$('cat-open').onclick = () => openProgram(chosen);
$('cat-find').oninput = renderCatalog;

// ------------------------------------------------------------------ the tools: all of the table, and which of them this shop has
const kindOf = (t) => facts(t).kind;
let library = null;        // the tools without a number, once somebody looks at them or plans with them (tool_levels.js)
async function loadLibrary() {
  const had = library;
  library = await libraryOf(tools, undefined, true).catch((e) => { say(e.message); return had; });
  return library !== had;
}
/** what is at hand, where and at what cost: said to the service; true: it is kept */
async function sendLevels(body) {
  const had = ((tools.levels || {}).here || []).length, r = await post('/api/tools', body);
  if (r.tools) { tools = r.tools; keepLevels(tools); }
  if (!r.ok) say(r.message); else if (r.message) info(r.message); else if (!had && ((tools.levels || {}).here || []).length) info('Programs take what is on the short list first. Another tool has to save more than it takes to fetch');
  await loadLibrary();
  if (view === 'tools') keepScroll(renderTools);
  renderCard();
  renderReady();
  return r.ok;
}
const toolList = createToolList({ find: $('tl-find'), kinds: $('tl-kinds'), info: $('tl-info'), list: $('tl-list'), all: $('tl-all'), none: $('tl-none') }, {
  el, ask, tools: () => tools, books: () => shelfOf(library), name: nameOf, made: (t) => edgeOf({ ...t, edge: tools.mills }) === 'carbide', send: sendLevels, have: (some, on) => haveTools(some, on),
  open: (n) => { toolOpen = toolOpen === n ? null : n; keepScroll(renderTools); }, form: (t) => (toolOpen === t.tool ? toolFormOf(t) : null), wear: (t) => [...(toolMoney.quick ? [] : wear.row(t)), ...toolMoney.row(t)] });
const places = createPlaces({ holds: $('tl-holds'), fetch: $('tl-fetch'), clamp: $('tl-clamp'), places: $('tl-places'), says: $('tl-places-says'), into: $('tl-places-in') }, { el, say, tools: () => tools, send: sendLevels, name: toolInfo });
/** the tools named for the open program: what was changed of them on its card, else what is kept with it */
const jobLoaded = () => jobTools.of({ key: `made ${(program || {}).title}`, job: part.cam.job }), jobOf = (d) => (d.job !== undefined ? d.job : d.name || d.own ? jobLoaded() : null);
const remakeJob = () => (lieChanged() ? makeAgain(lying) : sizes.dirty ? sizes.make() : sizes.again(null));
const jobTools = createJob($('job'), {
  el, tools: () => tools, books: () => shelfOf(library), name: nameOf, make: remakeJob, busy: () => !!sizes.busy || (!!state && isLive(state)), changed: () => renderDock(state), drawing: (job) => { if (drawing) drawing.job = job; },
  ready: () => loadLibrary(), taken: () => (library || {}).taken,
  now() {
    if (nest.open || preview) return null;
    if (onCard()) return !drawing || drawing.busy || drawing.model ? null : { key: `new ${drawing.file || ''} ${drawing.name || ''}`, job: jobOf(drawing), made: false };
    return hasCuts() && part.title === program.title && part.script ? { key: `made ${(program || {}).title}`, job: part.cam.job, made: true } : null;
  },
});
function renderTools() {
  const all = tools.tools, at = document.activeElement;
  loadLibrary().then((other) => { if (other && view === 'tools') keepScroll(renderTools); });
  toolList.draw();
  $('tl-costs').replaceChildren(...toolMoney.bar());
  $('tl-cost').hidden = $('tl-prices').hidden = !toolMoney.any;
  press('tl-prices', toolMoney.quick);
  if (toolOpen === 0) $('tl-list').prepend(toolFormOf(null));
  if (toolOpen === null) form1 = { of: '', el: null };
  if (at && form1.el && form1.el.contains(at)) at.focus();
  places.draw();
  // the words of a tool come first; this is for the ones that are silent
  $('tl-made').hidden = !all.some((t) => ['mill', 'ball', 'bull'].includes(kindOf(t)) && edgeOf({ ...t, edge: 'carbide' }) === 'carbide' && edgeOf(t) === 'hss');
  for (const b of document.querySelectorAll('#tl-made button')) { b.classList.toggle('on', (tools.mills === 'carbide') === (b.dataset.made === 'carbide')); b.setAttribute('aria-pressed', b.classList.contains('on')); }
  renderShop();
}
/** has somebody said how strong the motor is, or does the machine's file? */
const motorSaid = () => !!tools.spindle && !tools.spindle.assumed;
/** This shop, from the menu, and what the menu says of it */
function renderShop() {
  places.draw();
  setText('shelf-says', stockShelf.words());
  setText('tl-vise-says', viseWords(viseCtx.vise(), tools.units === 'mm') || 'not said, an ordinary 6 in one is assumed');
  if (!$('tl-vise-in').contains(document.activeElement)) $('tl-vise-in').replaceChildren(viseWithPicture(viseCtx, () => { if (document.activeElement) document.activeElement.blur(); info('Programs for whole parts count on this vise from now on'); renderShop(); }));
  setText('tl-nose-says', holders.noseWords());
  if (!$('tl-nose-in').contains(document.activeElement)) $('tl-nose-in').replaceChildren(holders.noseForm(() => { if (document.activeElement) document.activeElement.blur(); renderShop(); }));
  const sp = cleanSpindle(tools.spindle);
  setText('tl-power', `${sp.hp} hp from ${sp.full} rpm${sp.low ? `, low gear up to ${sp.low}` : ''}${motorSaid() ? '' : ' (assumed: say what yours is)'}${tools.max_rpm ? `, ${tools.max_rpm} rpm at most` : `, ${FALLBACK_RPM} rpm at most (assumed: say what yours turns)`}`);
  $('tl-spindle').querySelector('[name=hp]').placeholder = `${sp.hp}, assumed`;
  $('tl-spindle').querySelector('[name=top]').placeholder = String(tools.max_rpm || FALLBACK_RPM);
  const shop = tools.machine || {}, takes1 = shop.change ?? 2;
  setText('tl-shop-says', [takes1 < 0.5 ? 'a tool changer' : `${takes1} min a tool change`, shop.taps !== false ? 'threads tapped' : 'threads milled', { mist: 'mist', none: 'no coolant' }[shop.coolant] || 'flood', shop.force ? (shop.force < 1 ? 'cuts gently' : 'cuts hard') : '', shop.against ? 'cuts against the feed' : '', ...places.words(), `${sp.hp} hp${motorSaid() ? '' : ' assumed'}`].filter(Boolean).join(', '));
  $('tl-taps').querySelector('select').value = (tools.machine || {}).taps !== false ? '1' : '';
  $('tl-by').hidden = !toolMoney.any;
  $('tl-by').querySelector('select').value = toolMoney.byCost ? 'cost' : '';
  $('tl-against').querySelector('select').value = (tools.machine || {}).against ? '1' : '';
  $('tl-cool').querySelector('select').value = (tools.machine || {}).coolant || 'flood';
  $('tl-force').querySelector('select').value = String([0.6, 1, 1.35].reduce((a, b) => { const f = (tools.machine || {}).force || 1; return Math.abs(b - f) < Math.abs(a - f) ? b : a; }));
  const takes = (tools.machine || {}).change ?? 2, by = $('tl-change').querySelector('select');
  renderTook();
  if (document.activeElement !== by) keepOption(by, takes, el);
  if (document.activeElement !== by) by.value = [...by.options].reduce((a, b) => (Math.abs(b.value - takes) < Math.abs(a.value - takes) ? b : a)).value;
  if (!$('tl-spindle').contains(document.activeElement)) for (const q of ['hp', 'full', 'low', 'top']) $('tl-spindle').querySelector(`[name=${q}]`).value = { ...sp, ...(motorSaid() ? {} : { hp: '' }), top: (tools.spindle || {}).top }[q] || '';
}
/** what tool changes really took, when that is something else */
function renderTook() { const row = runs.changeRow(); $('tl-took').replaceChildren(...(row ? [row] : [])); }
const keepScroll = (f) => { const at = $('tl-list').scrollTop; f(); $('tl-list').scrollTop = at; };
/** the tool whose words and diameter are being changed; 0: a new one */
let toolOpen = null;
/** its form: the same one, with what is typed in it, as long as the tool itself is the same */
let form1 = { of: '', el: null };
function toolFormOf(t) {
  const of = JSON.stringify(t ? [t.tool, t.diameter, t.comment] : 0);
  if (form1.of !== of || !form1.el) form1 = { of, el: toolForm(t) };
  return form1.el;
}
function toolForm(t) {
  const f = el('form'), mm = tools.units === 'mm', free = [...Array(999).keys()].map((n) => n + 1).find((n) => !tools.tools.some((q) => q.tool === n)) || '';
  const field = (name, value, wide, hint = '') => { const l = el('label', wide ? 'wide' : '', name), i = el('input'); i.value = value; i.autocomplete = 'off'; i.placeholder = hint; l.append(i); f.append(l); return i; };
  const all = splitLong(t ? t.comment : '', t ? t.diameter : 0, mm), is = splitLengths(all.words, t ? t.diameter : 0, mm), usual = t ? lengthsOf({ ...t, diameter: t.diameter / (mm ? 25.4 : 1) }) : null, unit = mm ? 'mm' : 'in';
  const no = t ? null : field('Number', free), words = field('What it is', is.words, true, '1/2 end mill, 3 flute, carbide'), dia = field(`Diameter, ${mm ? 'mm' : 'in'}`, t ? String(+Number(t.diameter).toFixed(5)) : '', false, mm ? '12' : '1/2');
  centerField(words, dia, el);
  // how far down it can go: with that the planner takes no tool that is too short, and says how far each must stick out
  const edge = field(`Edges, how long, ${unit}`, is.edge, false, usual ? `usual ${+(usual.edge * (mm ? 25.4 : 1)).toFixed(mm ? 0 : 2)}` : mm ? '26' : '1.25'), shank = field(`Shank, ${unit}`, is.shank, false, mm ? '12' : '1/2'), long1 = field(`All of it, how long, ${unit}`, all.long, false, mm ? '75' : '3'), good = wear.field(t, field), sits = holders.field(t, f), cost = toolMoney.form(t);
  if (cost) f.append(cost.box);
  const save = el('button', 'solid', t ? 'Save' : 'Add it');
  f.append(save);
  // the speeds somebody has said for it
  for (const [key, [rpm, feed, dia]] of Object.entries((tools.machine || {}).mine || {})) {
    const [n, material, group] = key.split(' ');
    if (!t || Number(n) !== t.tool) continue;
    const p = el('p', 'dim mine', `In ${wordOf(material)}${KIND_WORDS[group] ? `, ${KIND_WORDS[group]}` : ''}: ${[rpm ? `${+rpm.toFixed(2)} times the planned speed` : '', feed ? `${+feed.toFixed(2)} times the planned feed` : ''].filter(Boolean).join(', ')}${Math.abs(dia * (mm ? 25.4 : 1) / t.diameter - 1) < 0.03 ? '' : `. Not used: it was ${+(dia * (mm ? 25.4 : 1)).toFixed(mm ? 2 : 4)} ${mm ? 'mm' : 'in'} wide then`} `), b = el('button', 'quiet', 'Forget it');
    b.type = 'button';
    b.onclick = async () => { const r = await post('/api/tools', { action: 'mine', tool: t.tool, material, group, rpm: 0, feed: 0, dia }); if (r.tools) { tools = r.tools; keep.set('tools-mine', JSON.stringify((tools.machine || {}).mine || {})); } p.remove(); };
    p.append(b);
    f.append(p);
  }
  if (t) {
    const del = el('button', 'quiet', 'Delete');
    del.type = 'button';
    del.onclick = async () => { if (await ask(`Take T${t.tool} out of the table?`, 'Take it out')) sent({ action: 'delete', tool: t.tool }); };
    f.append(del);
  }
  const sent = async (body) => {
    const r = await post('/api/tools', body);
    if (r.tools) tools = r.tools;
    if (!r.ok) { say(r.message); return; }
    if (body.action !== 'delete') { await wear.good(body.tool, good); await toolMoney.save(body.tool, cost); const wrong = await sits.keep(body.tool, body.diameter / (mm ? 25.4 : 1)); if (wrong) say(wrong); }
    const mine = (r.tools.tools || []).filter((t) => t.tool === body.tool && body.action !== 'delete');
    keepTools(mine, body.tool);
    keepLevels(tools);            // (another tool under its number is on no list)
    info(r.message + (state && state.backend === 'mock' && !mine.length ? '. In this copy it lasts until the page is loaded again' : ''));
    toolOpen = null;
    keepScroll(renderTools);
    renderCard();
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    const d = typedLength(dia.value.trim()), n = t ? t.tool : Number(no.value);
    if (!(d > 0)) { say('The diameter: type a number, such as 0.5 or 1/2'); return; }
    if (!wear.right(good)) { say('How long it is good for: type minutes, such as 60, or nothing'); return; }
    if (cost && cost.wrong()) { say(cost.wrong()); cost.box.open = true; return; }
    if (!words.value.trim()) { say('Say what it is, such as "1/2 end mill": programs are planned by that'); return; }
    if (!t && tools.tools.some((q) => q.tool === n)) { say(`T${n} is in the table already`); return; }
    const typed = splitLong(words.value, d, mm), over = long1.value.trim().replace(',', '.') || typed.long, own = splitLengths(typed.words, d, mm), [long, thick] = [[edge, own.edge], [shank, own.shank]].map(([q, said]) => q.value.trim().replace(',', '.') || said), same = t && [[words, is.words], [edge, is.edge], [shank, is.shank], [long1, all.long]].every(([q, was]) => q.value === was), comment = same ? t.comment : withLong(withLengths(own.words, long, thick, mm), over, mm), now = splitLengths(comment, d, mm);
    if (sits.read().wrong) { say(sits.read().wrong); return; }
    if (over && !longOf({ comment, diameter: d / (mm ? 25.4 : 1) })) { say(`How long all of it is: type a number, such as ${mm ? '75' : '3'}`); return; }
    if ((long && !now.edge) || (thick && !now.shank)) { say(`${long && !now.edge ? 'The length of its edges' : 'Its shank'}: type a number that goes with its diameter, such as ${mm ? '26' : '1.25 or 1 1/4'}`); return; }
    const now0 = t && (tools.tools.find((q) => q.tool === n) || t);         // (its length may have been measured since the form was opened)
    sent({ action: t ? 'update' : 'add', orig_tool: n, tool: n, ...(now0 ? { pocket: now0.pocket, z_offset: now0.z_offset } : {}), diameter: d, comment });
  };
  return f;
}
/** sets of cutters that are bought together (next_sets.js) */
const sets = createSets({ el, tools: () => tools, say, bring: (some, shelf) => bringIn(some, false, shelf, some.map((t) => t.tool)), have: haveTools, send: async (body) => { const r = await post('/api/tools', body); if (r.tools) { tools = r.tools; keepLevels(tools); renderTools(); } return r; },
  show: (on) => { bringing = on ? { sets: true } : null; renderBring(); } });
// a list of tools from elsewhere (tool_lists.js): what is in it is said first, then somebody says what it is to this table
let bringing = null;       // {name, tools, left} the file that was read; {}: none yet
function renderBring() {
  const box = $('tl-box'), b = bringing, act = (words, run, kind = '', title = '') => { const q = el('button', kind, words); q.type = 'button'; q.title = title; q.onclick = run; return q; }, bar = (...list) => { const d = el('div', 'bar'); d.append(...list); return d; };
  if (b && b.sets) { box.hidden = false; sets.render(box); return; }
  box.hidden = !b;
  if (!b) { box.replaceChildren(); return; }
  if (b.said) { box.replaceChildren(...b.said.map((x) => el('p', '', x)), bar(act('All right', () => { bringing = null; renderBring(); }, 'solid'))); return; }
  const drop = act('Cancel', () => { bringing = null; renderBring(); }, 'quiet');
  if (!b.tools) {
    box.replaceChildren(el('p', '', "The shop's own tools, from a file: a tool table (tool.tbl), a spreadsheet saved as CSV, or a CAM program's tool library (.json, .tools)"),
      el('p', 'dim', 'The columns of a spreadsheet: Number, What it is, Diameter, Edges, Shank. Save this table as CSV to see how'),
      bar(act('Choose a file', () => $('tl-file').click(), 'solid'), act('Save this table as CSV', () => saveFile('tools.csv', sheetOf(tools.tools, tools.units === 'mm'), 'text/csv')), act('Common sets', () => { bringing = { sets: true }; renderBring(); }, '', 'The cutters that small shops buy, by what they are for'), drop));
    return;
  }
  const taken = new Set(tools.tools.map((t) => t.tool));
  const toShelf = act('Into the library', () => bringIn([], false, [...b.tools, ...(b.more || [])]), b.more ? 'solid' : '', 'Without numbers, beside the tool table: a tool gets a number when a program takes it');
  if (b.more) {            // more than the tool table can take
    const free = b.tools.filter((t) => !taken.has(t.tool)), left = [...b.tools.filter((t) => taken.has(t.tool)), ...b.more], all = [...b.tools, ...b.more];
    box.replaceChildren(el('p', '', `${b.name}: ${all.length} tools. That is more than LinuxCNC's tool table holds. The library beside it takes them: programs can use all of them, and one that is taken gets a number then`),
      ...(b.left.length ? [el('p', 'dim', `${b.left.length} left out, since nothing here is planned with them: ${b.left.slice(0, 6).join('; ')}${b.left.length > 6 ? ` and ${b.left.length - 6} more` : ''}`)] : []),
      el('p', 'dim', `Read as: ${all.slice(0, 3).map((t) => `${t.comment.slice(0, 60)}, ${+t.diameter.toFixed(4)} ${tools.units === 'mm' ? 'mm' : 'in'} wide`).join('; ')}; and so on`),
      bar(toShelf, ...(free.length ? [act(`${free.length} into the tool table, the others into the library`, () => bringIn(free, false, left), '', 'Those whose number is free in the table keep it')] : []), drop));
    return;
  }
  const same = b.tools.filter((t) => taken.has(t.tool)).length, more = besides(b.tools, taken), some = (list) => `${list.slice(0, 6).join('; ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
  box.replaceChildren(el('p', '', `${b.name}: ${`${b.tools.length} tool${b.tools.length === 1 ? '' : 's'}`}`), ...(b.left.length ? [el('p', 'dim', `${b.left.length} left out, since nothing here is planned with them: ${some(b.left)}`)] : []),
    el('p', 'dim', `Read as: ${b.tools.slice(0, 3).map((t) => `T${t.tool} ${t.comment.slice(0, 60)}, ${+t.diameter.toFixed(4)} ${tools.units === 'mm' ? 'mm' : 'in'} wide`).join('; ')}${b.tools.length > 3 ? '; and so on' : ''}`),
    ...((b.guessed || []).length ? [el('p', 'dim', `No width in the table, so taken from their words: ${some(b.guessed)}`)] : []),
    ...(b.tools.some((t) => !t.comment) ? [el('p', '', `${b.tools.filter((t) => !t.comment).length} of them don't say what they are. Programs take such a tool only when you have said it: press it in the list, and type "end mill" or "drill"`)] : []),
    ...(b.given ? [el('p', 'dim', `${b.given === b.tools.length ? 'It has no tool numbers: they are' : `${b.given} without a number: ${b.given === 1 ? 'it is' : 'they are'}`} numbered here`)] : []),
    ...((b.unread || []).length ? [el('p', 'dim', `Can't be read, and left out: ${some(b.unread)}`)] : []),
    ...((b.look || []).length ? [el('p', 'dim', `Look whether the chamfer mills are read right: ${some(b.look)}`)] : []),
    ...(b.renumbered ? [el('p', 'dim', `${b.renumbered === 1 ? 'One number' : `${b.renumbered} numbers`} came twice or can't be one: ${b.renumbered === 1 ? 'that tool has another' : 'those tools have others'} now`)] : []),
    ...(same ? [el('p', 'dim', `${same === b.tools.length ? 'All' : same} of their numbers are in the table already. The shop's own take these places, and programs made with the old ones have to be made again`)] : []),
    bar(act("These are the shop's tools", () => bringIn(b.tools, true, [], b.numbered), 'solid', 'All others are unticked'), ...(more.length === b.tools.length && !(b.table && same) ? [act('Add them to the others', () => bringIn(more, false, [], [...(b.numbered || []), ...more.filter((t) => t.was).map((t) => t.tool)]), '', same ? 'Those whose numbers are taken get other ones' : '')] : []), toShelf, drop));
}
/** some: into the tool table; shelf: into the library; given: the numbers that are ConvoMill's own */
async function bringIn(some, only, shelf = [], given = []) {
  let went = null;
  if (shelf.length) {
    const had = (tools.library || {}).count || 0, q = await post('/api/tools', { action: 'library', add: shelf.map(({ diameter, comment }) => ({ diameter, comment })) });
    if (q.tools) tools = q.tools;
    if (!q.ok) { say(q.message); return; }
    const said = wentWhere({ table: some.length, added: tools.library.count - had, had: shelf.length - (tools.library.count - had) });
    if (!some.length) { bringing = { said }; toolList.clear(); keepLevels(tools, true); renderBring(); renderTools(); renderCard(); return; }
    went = said;
  }
  const r = await post('/api/tools', { action: 'bring', tools: some.map(({ tool, diameter, comment, pocket }) => ({ tool, diameter, comment, pocket })), only });
  if (r.tools) tools = r.tools;
  if (!r.ok) { if (shelf.length) { bringing = { said: ['The others are in the library. Those with a number did not get into the tool table:', r.message] }; renderBring(); renderTools(); } else say(r.message); return; }
  bringing = went ? { said: went } : null;
  keepTools(some);
  numbersGiven(some.map((t) => t.tool), given);
  keepLevels(tools, shelf.length > 0);
  keep.set('tools-out', JSON.stringify(tools.out || []));
  const own = new Set(some.map((t) => t.tool)), odd = tools.tools.filter((t) => own.has(t.tool) && kindOf(t) === 'other' && !kindUse(t)).length;
  info(`${r.message}${odd ? `. Of ${odd} the words don't say what they are: see Other, and say it there` : ''}`);
  toolList.clear();
  renderBring();
  renderTools();
  renderCard();
}
/** The numbers that no list of the shop had: they were given here, so its LinuxCNC has other tools under them. own: these are the shop's from now on; more: these are not */
const givenHere = () => { try { const l = JSON.parse(keep.get('tools-given', '[]')); return Array.isArray(l) ? l : []; } catch { return []; } };
function numbersGiven(own, more) { keep.set('tools-given', JSON.stringify([...new Set([...givenHere().filter((n) => !own.includes(n)), ...more])])); alongOf = {}; }
/** the online copy starts anew each time: tools that were brought in, added or changed are in this browser (and which of all are in the shop as well) */
function keepTools(some, gone = 0) {
  if (!state || state.backend !== 'mock') return;
  const had = new Map(broughtBefore().filter((t) => t.tool !== gone).map((t) => [t.tool, t]));
  for (const { tool, diameter, comment } of some) had.set(tool, { tool, diameter, comment });
  keep.set('tools-brought', JSON.stringify([...had.values()]));
}
/** ... and so are the lists: what is at hand, the changer's places, the library */
function keepLevels(t, all = false) {
  if (!state || state.backend !== 'mock' || !toldTools) return;
  keep.set('tools-levels', JSON.stringify({ levels: t.levels, places: t.places, fetch: (t.machine || {}).fetch, clamp: (t.machine || {}).clamp }));
  if (all || (t.library || {}).rev !== keptRev) { keptRev = (t.library || {}).rev; libraryOf(t, undefined, true).then((lib) => { const text = lib ? JSON.stringify({ next: lib.next, taken: lib.taken, tools: lib.tools }) : ''; keep.set('tools-library', text.length < 2e6 ? text : ''); }).catch(() => {}); }
  // (rows that a program has given to tools of the library)
  const had = new Set(broughtBefore().map((q) => q.tool)), took = t.tools.filter((q) => !stood.has(q.tool) && !had.has(q.tool));
  if (took.length) { keepTools(took); numbersGiven([], took.map((q) => q.tool)); }
}
let keptRev = 0, stood = new Set();       // stood: the numbers of the table as the copy brings it along
async function bringLevels() {
  const read = (k) => { try { return JSON.parse(keep.get(k, '') || 'null'); } catch { return null; } }, tell = async (body) => { const r = await post('/api/tools', body); if (r.tools) tools = r.tools; };
  const shelf = read('tools-library'), said = read('tools-levels') || {};
  if (shelf && !(tools.library || {}).rev) await tell({ action: 'library', back: shelf });          // (with its ids: programs name tools by them)
  for (const of of ['fetch', 'clamp']) if (said[of]) await tell({ action: of, ...said[of] });
  if (tools.levels || (tools.places || {}).count || (!said.levels && !(said.places || {}).count)) return;          // (a demo that somebody else has said it to)
  if ((said.places || {}).count) { await tell({ action: 'places', count: said.places.count }); await tell({ action: 'places', in: Object.fromEntries(Object.entries(said.places.in || {}).filter(([, n]) => tools.tools.some((t) => t.tool === n))), loaded: true }); }
  for (const l of ['reserve', 'here']) { const some = ((said.levels || {})[l] || []).filter((n) => tools.tools.some((t) => t.tool === n)); if (some.length) await tell({ action: 'level', tools: some, level: l }); }
}
const broughtBefore = () => { try { const l = JSON.parse(keep.get('tools-brought', '[]')); return Array.isArray(l) ? l : []; } catch { return []; } };
$('tl-bring').onclick = () => { bringing = bringing ? null : {}; renderBring(); };
$('tl-file').onchange = async () => {
  const f = $('tl-file').files[0];
  $('tl-file').value = '';
  if (!f) return;
  const got = f.size > 2e7 ? { error: 'It is too big for a list of tools' } : await readTools(f.name, new Uint8Array(await f.arrayBuffer()), tools.units === 'mm');
  if (got.error) { say(`${f.name}: ${got.error}`); return; }
  bringing = { name: f.name, ...got };
  renderBring();
};
$('tl-add').onclick = () => { toolOpen = toolOpen === 0 ? null : 0; $('tl-list').scrollTop = 0; renderTools(); };
async function spindleIs(said) {
  const r = await post('/api/tools', { action: 'spindle', ...said });
  if (r.tools) { tools = r.tools; keep.set('tools-spindle', said.hp ? JSON.stringify(said) : ''); }
  if (!r.ok) { say(r.message); return; }
  if (document.activeElement) document.activeElement.blur();
  info('New programs go by this spindle');
  renderTools();
}
/** how long a tool change takes: programs are planned with as many tools as that is worth */
async function changeTakes(minutes, tell = true) {
  const r = await post('/api/tools', { action: 'change', minutes });
  if (r.tools) { tools = r.tools; keep.set('tools-change', String(minutes)); }
  if (!r.ok) say(r.message); else if (tell) info(minutes < 0.5 ? 'New programs take the quickest tool for each cut' : 'New programs use fewer tools');
  renderTools();
}
/** how hard the machine may cut: how deep at a time, and how much a tooth takes */
async function cutsHard(force, tell = true) {
  const r = await post('/api/tools', { action: 'force', force });
  if (r.tools) { tools = r.tools; keep.set('tools-force', String(force)); }
  if (!r.ok) say(r.message); else if (tell) info(force < 1 ? 'New programs cut less deep and with smaller bites' : force > 1 ? 'New programs cut deeper and with bigger bites' : 'New programs cut as usual');
  renderTools();
}
/** threads tapped where there is a tap for them, or milled, unless something else is said for one */
async function threadsAre(taps, tell = true) {
  const r = await post('/api/tools', { action: 'taps', on: taps });
  if (r.tools) { tools = r.tools; keep.set('tools-taps', taps ? '1' : '0'); }
  if (!r.ok) say(r.message); else if (tell) info(taps ? 'New programs tap threads, where there is a tap for them' : 'New programs mill threads');
  renderTools();
}
/** the table's screws have play: all milling goes against the feed */
async function cutsAgainst(on, tell = true) {
  const r = await post('/api/tools', { action: 'against', on });
  if (r.tools) { tools = r.tools; keep.set('tools-against', on ? '1' : ''); }
  if (!r.ok) say(r.message); else if (tell) info(on ? 'New programs cut against the feed' : 'New programs cut with the feed, as usual');
  renderTools();
}
async function coolantIs(of, tell = true) {
  const r = await post('/api/tools', { action: 'coolant', of });
  if (r.tools) { tools = r.tools; keep.set('tools-cool', of); }
  if (!r.ok) say(r.message); else if (tell) info({ flood: 'New programs switch the flood coolant on', mist: 'New programs switch mist on (M7)', none: 'New programs switch no coolant on' }[of]);
  renderTools();
}
$('tl-cool').querySelector('select').onchange = (e) => coolantIs(e.target.value);
$('tl-against').querySelector('select').onchange = (e) => cutsAgainst(!!e.target.value);
$('tl-by').querySelector('select').onchange = (e) => toolMoney.choose(e.target.value).then(renderShop);
$('tl-taps').querySelector('select').onchange = (e) => threadsAre(!!e.target.value);
$('tl-force').querySelector('select').onchange = (e) => cutsHard(Number(e.target.value));
$('tl-change').querySelector('select').onchange = async (e) => {
  const minutes = Number(e.target.value), byHand = /^By hand/.test((e.target.selectedOptions[0] || {}).textContent || '');
  await changeTakes(minutes);
  if (byHand && (tools.places || {}).count) sendLevels({ action: 'places', count: 0 });         // (what is in which place comes back with the changer)
};
$('tl-spindle').querySelector('form').onsubmit = (e) => { e.preventDefault(); const said = Object.fromEntries(['hp', 'full', 'low', 'top'].map((q) => [q, Number(e.target.elements[q].value.replace(',', '.')) || 0])); spindleIs(said.hp ? said : { ...said, hp: cleanSpindle(tools.spindle).hp, assumed: true }); };          // (no motor typed: the usual one, and it is still said to be assumed)
$('tl-power-own').onclick = () => spindleIs({});
async function millsAre(of) {
  const r = await post('/api/tools', { action: 'mills', of });
  if (r.tools) { tools = r.tools; keep.set('tools-mills', tools.mills || ''); }
  if (!r.ok) say(r.message); else info(of === 'carbide' ? 'New programs run those end mills at the speeds of carbide' : 'New programs run those end mills at the speeds of high-speed steel');
  renderTools();
  renderCard();
}
async function haveTools(some, have) {
  const r = await post('/api/tools', { action: 'have', tools: some, have });
  if (r.tools) { tools = r.tools; keep.set('tools-out', JSON.stringify(tools.out || [])); }
  if (!r.ok) say(r.message);
  const at = $('tl-list').scrollTop;
  renderTools();
  $('tl-list').scrollTop = at;
}
$('tl-find').oninput = () => { toolList.draw(); if (toolOpen === 0) $('tl-list').prepend(toolFormOf(null)); };
$('tl-all').onclick = () => haveTools(toolList.asked(), true);
$('tl-none').onclick = () => haveTools(toolList.asked(), false);
$('tl-close').onclick = () => showView(toolsFrom);
for (const b of all('#tl-made button')) b.onclick = () => millsAre(b.dataset.made);
let toolsFrom = 'make';
/** the online copy starts anew each time: what was unticked is in this browser */
let telling = false, toldTools = false;
async function tellTools() {
  if (telling || !state || state.backend !== 'mock' || login.may() !== 'run') return;
  telling = true;
  stood = new Set(tools.tools.map((t) => t.tool));
  const brought = broughtBefore();
  const has = new Map(tools.tools.map((t) => [t.tool, t]));
  if (brought.some((t) => { const h = has.get(t.tool); return !h || h.comment !== t.comment || Math.abs(h.diameter - t.diameter) > 1e-5; })) { const r = await post('/api/tools', { action: 'bring', tools: brought, only: false }); if (r.tools) tools = r.tools; }
  await bringLevels();
  toldTools = true;
  let out = [];
  try { out = JSON.parse(keep.get('tools-out', '[]')); } catch { /* nothing kept */ }
  if (Array.isArray(out) && out.length && !(tools.out || []).length) haveTools(out, false);
  if (keep.get('tools-mills', '') === 'carbide' && !tools.mills) millsAre('carbide');
  try { const said = JSON.parse(keep.get('tools-spindle', '') || 'null'); if (said) spindleIs(said); } catch { /* nothing kept */ }
  if (keep.get('tools-taps', '') === '0') threadsAre(false, false);
  if (keep.get('tools-kind', '') === 'dp') kindIs('dp', false);
  if (keep.get('tools-against', '') === '1') cutsAgainst(true, false);
  if (['mist', 'none'].includes(keep.get('tools-cool', ''))) coolantIs(keep.get('tools-cool', ''), false);
  { const said = Number(keep.get('tools-force', '') || NaN); if (said > 0 && said !== 1) cutsHard(said, false); }
  { const said = Number(keep.get('tools-change', '') || NaN); if (said >= 0) changeTakes(said, false); }
  try { const said = JSON.parse(keep.get('tools-vise', '') || 'null'); if (said) viseIs(said); } catch { /* nothing kept */ }
  try { const said = JSON.parse(keep.get('tools-holders', '') || 'null'); if (said) post('/api/tools', { action: 'holder', all: said }).then((r) => { if (r.tools) tools = r.tools; }).catch(() => {}); } catch { /* nothing kept */ }
  { const said = keep.get('tools-mine', ''); if (said && said !== '{}') post('/api/tools', { action: 'mine', all: JSON.parse(said) }).then((r) => { if (r.tools) tools = r.tools; }).catch(() => {}); }
}
/** a button for a tool that these words ask for ('on TOOLS, add a tool with "0.2505 reamer" in its comment'): Tools, with all of it filled in */
function toolWanted(p, text, metric = mm()) {
  const m = /(?:add a tool with|add one with|put) "([^"]+)"/.exec(text);
  if (!m) return p;
  // (one that is in the table, but not in the shop, is ticked)
  const ream = /^([\d.]+) reamer$/.exec(m[1]), k = tools.units === 'mm' ? 25.4 : 1, want = ream ? Number(ream[1]) / (metric ? 25.4 : 1) : 0;
  // (a tap drill is no tap, and a thread mill has to go into the hole)
  const use = kindUse({ comment: m[1], profile: parseToolCommentProfile(m[1]) }), under = /thread mill under ([\d.]+) for (.+?) in the tool table/.exec(text), pitch = (s) => (threadIn(s) || {}).pitch || 0;
  const fits = (t) => kindUse(t) === use && (use !== 'tap' || Math.abs(pitch(t.comment) - pitch(m[1])) < 1e-4) && (!under || (t.diameter / k < Number(under[1]) / (metric ? 25.4 : 1) && (/single/i.test(t.comment) || !pitch(t.comment) || Math.abs(pitch(t.comment) - pitch(under[2])) < 1e-4)));
  const is = (t) => (t.comment.includes(m[1]) && fits(t)) || (want > 0 && kindUse(t) === 'ream' && Math.abs(t.diameter / k - want) < 3e-4), out = new Set(tools.out || []);
  // (in the shop by now: the program only has to be made again)
  if (/^(ream|tap|threadmill)$/.test(use) && tools.tools.some((t) => !out.has(t.tool) && is(t))) return p;
  const there = ((tools.tools.find((t) => out.has(t.tool) && is(t))) || {}).tool, b = el('button', '', there ? `We have it: tick T${there}` : 'Add that tool');
  b.title = there ? toolText(there) : `Tools, with "${m[1]}" filled in`;
  b.onclick = async () => { if (!there) { newTool(m[1], metric); return; } await haveTools([there], true); renderCard(); };
  p.append(b);
  return p;
}
function newTool(words, metric = mm()) {
  const thread = /\btap$/.test(words) ? threadIn(words) : null, r = /^([\d.]+) reamer$/.exec(words), d = thread ? thread.major : r ? Number(r[1]) / (metric ? 25.4 : 1) : 0;
  bringing = null;
  renderBring();
  openTools();
  toolList.clear();
  toolOpen = 0;
  form1 = { of: '', el: null };
  renderTools();
  $('tl-list').scrollTop = 0;
  const [, what, dia] = $('tl-list').querySelectorAll('form input');
  what.value = r && metric ? `${+r[1]} mm reamer` : words;
  if (d) dia.value = String(+(d * (tools.units === 'mm' ? 25.4 : 1)).toFixed(5)); else dia.focus();
}
const openTools = () => { toolsFrom = view === 'tools' ? toolsFrom : view; showView('tools'); };
$('b-tools').onclick = () => (view === 'tools' ? showView(toolsFrom) : openTools());

// ------------------------------------------------------------------ the main button: the next thing to do
if (window.publicCopy) { $('b-estop').classList.add('no-mill'); $('b-estop').textContent = 'STOP'; $('b-estop').title = 'Stops the simulation and the practice machine on this page. It stops no mill'; $('b-estop').setAttribute('aria-label', 'Stop the simulation'); }
$('b-estop').onclick = () => { stopped = true; const sent = cmd('estop'); if ((window.publicCopy || stage.arriving) && playing) play(false); stage.uncover(); return sent; };
// a simulation the current page left on
async function endSim() { if (state.sim.on) { await cmd('reset'); await cmd('simulate', false); } }
$('b-measure').onclick = () => { if (!hasLength(state)) return measureNow(); trusted = changeKey(state); renderStatus(); return renderDock(state); };
$('b-reset').onclick = async () => { stopped = true; if (state.sim.on) await endSim(); else await cmd('reset'); };
// Starting to cut needs it held, stopping acts at the touch: cut_button.js, shared with Classic.
function mainNow(s) {
  if (!s) return null;
  if (isCutting(s)) return { kind: 'stop', text: 'Stop' };
  if (noLink) return { kind: 'tap', text: 'No link', off: true };
  if (s.tool_change && !s.sim.on && mustMeasure(s)) return { kind: 'tap', text: `Measure T${s.tool_change_number}`, act: measureNow };
  if (s.change_there) return { kind: 'tap', text: 'Continue in LinuxCNC', act: () => say(`${s.tool_change_number ? `Put T${s.tool_change_number} in` : 'Take the tool out'}, then press Continue or OK in LinuxCNC's own window. It asks for the tool there, and only it can go on`) };
  { const q = turnNow(s, wholeNow()); if (q) return q.goes ? { kind: 'hold', text: turnButton(q) } : { kind: 'tap', text: 'Find its zero', act: () => endAtTurn('probe') }; }
  if (isLive(s)) return { kind: 'hold', text: !s.tool_change ? (s.paused && !air.says(s) && clamps.waits(Number(s.ngc_line)) ? 'Clamps are moved: hold' : 'Hold to continue') : s.tool_change_number ? `T${s.tool_change_number} is in: hold` : 'Tool is out: hold' };
  const has = hasCuts();
  if (begun.on && !preview && view === 'make') return begun.main;
  if (nest.open && !preview && view === 'make' && level === 'idea') return nest.main;
  if (drawing && (drawing.form || drawing.plate) && drawing.asks && !drawing.busy && !preview && view === 'make' && level === 'idea') return { kind: 'tap', text: 'Make it', act: () => (drawing.form ? makeBuilt : makeFlat)(drawing) };
  // never the program without what was typed for it
  if (view === 'ready' && inspect.on) return inspect.face();
  if (view === 'ready' && has && unsavedText()) return { kind: 'tap', text: dirtyText() ? 'Finish the edit' : 'One moment', act: finishText, off: !dirtyText() };
  // an edit with an error is not loaded: what would be cut is the program from before it
  if (has && s.kept_back) return { kind: 'tap', text: 'Finish the edit', act: () => { openText(); say(s.kept_back); } };
  if (view === 'ready' && has && !sizes.dirty && !sizes.busy && !jobTools.dirty && !copies.waits) {
    const n = nextTodo(s);
    const waits = checking || (ai && ai.state === 'BUSY') || s.ai_state === 'BUSY' || heldKey !== progKey;
    if (n) return n.hold ? n.hold() : { kind: 'tap', text: n.act[0], act: () => step(n.act[1]) };
    return { kind: 'hold', text: waits || air.waits(s) ? 'One moment' : air.on(s) ? 'Hold to run in the air' : 'Hold to cut', off: s.sim.active || waits || air.waits(s) };
  }
  if (has && !preview && view === 'make' && !sizes.busy && !onCard() && lieChanged()) return { kind: 'tap', text: 'Make it with the changes', act: () => { if (go('idea')) return makeAgain(lying); } };
  if (has && !preview && !sizes.busy && !sizes.dirty && !onCard() && jobTools.dirty) return { kind: 'tap', text: 'Make it with the changes', act: () => { showView('make'); return remakeJob(); } };
  if (has && !preview && !onCard() && !sizes.busy && !sizes.dirty && copies.waits) return { kind: 'tap', text: copies.waits, act: () => { if (go('idea')) return copies.make(); } };
  if (has && !preview && (sizes.dirty || sizes.busy)) return { kind: 'tap', text: sizes.busy ? 'One moment' : `Make it with ${cuts.dirty ? 'the changes' : sizes.called}`, act: () => { showView('make'); return sizes.make(); }, off: sizes.busy };
  const off = !has || !!preview || (ai && ai.state === 'BUSY') || onCard();
  // a file that only calls subroutines, or warms the spindle up: nothing here could be looked at before it is cut
  if (!has && program && program.title && !program.is_dp && program.gcode) return { kind: 'tap', text: 'Get ready to cut', act: () => say('This program has no moves that can be shown here. It can be started on the full page: current.html') };
  return { kind: 'tap', text: finished ? 'Cut another' : 'Get ready to cut', act: async () => { inspect.close(); await endSim(); if (!unsavedText() || await finishText()) showView('ready'); }, off };
}
async function step(act) { await act(); renderReady(); renderDock(state); }
const mainDoes = {
  now: () => mainNow(state),
  async start() {
    const own = mainNow(state);
    if (own && own.start) { own.start(); return; }           // (a tool goes to the setter, and no cut begins)
    // what is started is what the page showed when the button was held, whatever comes in meanwhile
    const live = isLive(state), prog_version = program && program.version, from = lengths().from, high = live ? {} : air.start(state);
    if (!high) return;
    if (state.sim.on && !(await cmd('simulate', false)).ok) return;
    if (!live) await post('/api/setup', { action: 'keep_zero', which: 'part' });      // offered the next time this part is cut
    if (!live && unsavedText()) return;
    cmd('cycle_start', live ? { resume: true } : { prog_version, tools: true, from: from ? from.line : 0, plan: runs.plan(from ? from.line : 0), material: cutsNow(), work: toolMoney.work(), ...high });
  },
  stop() { stopped = true; cmd('motion_stop'); },
};
const mainButton = createCutButton($('b-main'), mainDoes);
// the big view: it asks here for all that it says, and its button is this same one
run = createRun($('run'), {
  el, get, state: () => state, live: isLive, cutting: isCutting, playing: () => !!playing, pause: () => play(false), finished: () => finished, noLink: () => noLink, condition, button: mainDoes, may: () => login.may(),
  program: () => (hasCuts() ? program : null), at: () => cutAt, line: () => stage.line, segments: () => program.result.segments, stations: () => stage.stations, changer: () => ((tools || {}).machine || {}).change < 0.5, pace: () => runs.real(1),
  name: (n) => toolInfo(n) + madeOf(n), out: (n) => (outOf(n) || {}).out || '',
  cut() {
    const going = state.sim.active || isLive(state), st = going ? current : stepAtShare(Number($('tl').dataset.share || 0)), after = steps.slice(steps.indexOf(st) + 1).find((x) => !x.minor), move = simulated(state) || played();
    return { title: st ? st.title : '', next: st && after ? after.title : '', tool: move ? move.tool : state.tool, station: stage.at };
  },
  numbers: (s) => numbers(s, simulated(s) || played()), turn: (k) => { const q = stage.stations[k]; return q ? { words: titleOf(q.h), say: q.h.say || '' } : null; }, clamps: () => clamps.moving, photos, day: () => jobs.day, said: () => (note ? note.text : fault), air: (s) => air.said(s),
  turning(s) { const q = turnNow(s, wholeNow()); return q ? { n: q.t.n, of: q.t.of, words: `${q.t.words}${q.t.part ? `, part ${q.t.part} of ${q.t.parts}` : ''}`, say: `${turnSays(q)}${q.goes ? '' : ' Where its zero is has to be found then.'}` } : null; },
  estop: () => $('b-estop').click(), reset: () => $('b-reset').onclick(), opened: (on) => { $('app').inert = on; }, picture: $('view3d'), redraw: () => stage.viewer.redraw(),
});
for (const id of ['b-run', 'run-open']) $(id).onclick = () => run.open();
/** N begins a new part: true when that key was it */
function newByKey(e) {
  if (!/^n$/i.test(e.key) || /^select$/i.test(e.target.tagName || '') || !$('sheet').hidden || !$('ask').hidden || saveSheet.open || (begun.on && view === 'make')) return false;
  e.preventDefault(); e.stopPropagation();
  if (!e.repeat) newPart();
  return true;
}
// Space plays and pauses the cut on the screen. Typing goes to the box when nothing has the focus.
document.addEventListener('keydown', (e) => {
  if (saveSheet.open) return;
  if (e.target.id === 'b-main' && !e.ctrlKey && !e.altKey && !e.metaKey && !run.on && newByKey(e)) return;          // (it keeps the focus after a press)
  if (e.ctrlKey || e.altKey || e.metaKey || typesSpace(e.target) || e.target.id === 'b-main' || run.on) return;
  if (e.key === ' ') { if (!e.repeat) play(!playing); e.preventDefault(); e.stopPropagation(); } else if (!newByKey(e) && e.key.length === 1 && view === 'make' && level === 'idea' && $('ai-text').offsetParent && !$('ai-form').contains(e.target) && !(drawing && drawing.form && onCard())) $('ai-text').focus();
}, true);
document.addEventListener('keyup', (e) => { if (e.key === ' ' && !typesSpace(e.target) && e.target.id !== 'b-main' && !run.on) e.preventDefault(); }, true);

function renderDock(s) {
  if (!s) return;
  byHand(s);
  mainButton.render();
  waiting.tell();
  savedSoon();
  $('run-open').hidden = !(isLive(s) || s.sim.active || playing);
  run.render();
  renderDoing();
  renderSaid();
  begun.follow();
  $('b-play').disabled = !stage.line.total || (stage.busy && !preview);
  $('b-reset').hidden = !(s.sim.on || (isLive(s) && !isCutting(s)) || fault);
  $('b-measure').hidden = !(isLive(s) && !s.change_there && lengths(s).stop > 0 && (!mustMeasure(s) || hasLength(s)));      // known, but perhaps not the same cutter. Or the other way round: not measured here, and its length is in the table
  setText('b-measure', hasLength(s) ? 'Its length is in the tool table' : 'Measure it');
  setText('b-reset', s.sim.on ? 'End simulation' : 'Reset');
  $('b-estop').classList.toggle('on', s.estop);
  $('tl').classList.toggle('locked', stage.busy && !preview);
}

// ------------------------------------------------------------------ state
let progKey = '';
let heldKey = '';          // and of the program that has arrived
let toolsVer = null, runsVer = null;
let aiVer = -1;
function render(s) {
  if (!s) return;
  const was = state;
  stopShown.tell({ s, view });
  const wasBusy = stage.busy;
  const key = `${s.prog_version}:${s.table_version ?? s.tools_version}:${s.cad_version}`;          // (a tool put on the short list, or another price of a change, is no other program)
  state = s;
  alerts.onState(s, isLive(s));
  if (was && isLive(s) && (!isLive(was) || (was.by_hand && was.air && was.air.up)) && !s.by_hand) { if (begun.on) begun.end(true); if (playing) play(false); cutting = true; stopped = false; trusted = ''; faultsThen = was.fault_count; run.begins(); showView('machine', true); return; }
  if (s.paused || s.estop) stopped = true;
  else if (isCutting(s)) stopped = false;
  if (cutting && !isLive(s) && gaveUp(was, s, faultsThen, stage.line)) stopped = true;
  if (cutting && air.over(was, s)) { cutting = false; if (view !== 'ready') { showView('ready', true); return; } }          // nothing was cut: all that was set stays set
  if (cutting && !isLive(s) && (changing || lengths(s).from)) { cutting = false; if (view !== 'ready') { showView('ready', true); return; } }      // ended to measure a tool
  if (cutting && !isLive(s)) { cutting = false; finished = !stopped; ready.stock = false; finder.forget(); if (finished) { newBlock(ready); ready.faced = 0; renderCard(); if (!typing) { level = 'gcode'; if (lines === 'cuts') lines = 'sum'; } showView('make', true); return; } }          // (what the run was like stands in 3 Program)
  if (preview && (s.sim.active || isLive(s))) endPreview();
  // no machine behind this page (the online copy opens ready to simulate): the cut is shown finished. With a real one the
  // mode is left alone: it decides what a start does on every other page
  if (!was && s.backend !== 'linuxcnc' && s.sim.on && !s.sim.active && login.may() === 'run') endSim().then(() => { fault = ''; renderStatus(); });
  if (runsVer !== null && s.runs_version !== runsVer) runs.load().catch(() => {});       // (not by the state before: the end of a run and its row in the log can come in one and the same)
  runsVer = s.runs_version;
  jobs.onState(s);
  waiting.onVersion(s.history_version).catch(() => {});
  history.onVersion(s.history_version);
  photos.onState(s);
  if (faults >= 0 && s.fault_count > faults && s.faults.length) fault = s.faults.at(-1);
  faults = s.fault_count;
  if (was && lengths(was).from && !lengths(s).from && was.prog_version !== s.prog_version && !isLive(s)) say(`The program was changed before T${lengths(was).from.tool}: the next start is from the beginning`);
  inspect.card();
  renderStatus();
  renderDock(s);
  renderHud();
  air.line(s);
  if (view === 'machine') renderRun(s);
  if (view === 'ready') renderReady(s);
  probe.onState();
  setter.onState();
  inspect.onState();
  check.onState(s);
  stage.onState(s);
  clamps.tick();
  part.onState(s);
  if (wasBusy && !stage.busy && !verdict) checkCut();
  // the assistant is done: only now is it known what it made, and may it be asked to correct it
  if (was && was.ai_state === 'BUSY' && s.ai_state === 'IDLE') loadAi().then(() => {
    const t = (ai.turns || []).at(-1);
    const said = plain(t);
    // a request by speech or from another page is nothing of ours
    if (wanted && t && !said.startsWith(FOUND) && !said.startsWith(wanted.text.slice(0, 200))) letGo();       // long texts are kept shortened
    if (wanted && t && wanted.url && !said.startsWith(FOUND)) sentPics.set(t.turn_index, wanted.url);
    armed = !!wanted && !dirtyText();
    renderAi();
    if (wanted && heldKey === progKey) checkCut();            // else the program on its way is checked when it is here
    renderDock(state);
  }).catch(() => {});
  jog.onState(s);
  if (key !== progKey) { progKey = key; loadProgram().then(() => follow(true)).catch(() => { progKey = ''; setTimeout(() => render(state), 1000); }); }      // asked again, also when the machine has no news
  else if (program) follow();
  if (s.tools_version !== toolsVer) { toolsVer = s.tools_version; get('/api/tools').then((t) => { tools = t; if (!shop) loadShop(); firstTime(); if (verdict && undercut.old) checkCut(); if (stage.setMachine(t.machine)) cuts.load(true); renderBands(); renderReady(); renderCard(); if (view === 'tools') renderTools(); else if (view === 'shop') renderShop(); tellTools(); jobs.tools(); }).catch(() => { toolsVer = null; }); }
  if (view === 'make' && s.ai_version !== aiVer) { aiVer = s.ai_version; loadAi().catch(() => {}); }
}
function connect() {
  listen('/api/events', {
    state: (s) => { const back = noLink; noLink = false; render(s); if (back) renderStatus(); },
    lost: () => { noLink = true; renderStatus(); renderDock(state); },
    known: (known) => stopShown.tell({ known }),
  });
}
const doing = createDoing($('doing'), { el }), coming = createDoing($('coming'), { el });
showView('make');
connect();
// what builds a part is loaded as soon as somebody is likely to need it (soon.js), and otherwise while nobody does anything, never before the first picture
builderKnown().then((known) => whenStill({ shown: () => !!state && heldKey === progKey, ms: () => (state && !isLive(state) && unasked({ known }) ? (known ? STILL.known : STILL.fresh) : null), act: () => { if (!part.used) part.warm(true); } }));          // (it has been here: then it was sent away for its memory, and comes again when a size is typed)
setTimeout(() => bringAll().then(() => { small.changed(); drawn.ready(); }), 1200);           // what was not needed for the first picture (later.js)
// typed text that is not in the program: the browser asks before the page is left
addEventListener('beforeunload', (e) => { if (unsavedText() || gtext.left() || (hasCuts() && !begun.on && typedHere().length && !waiting.safe) || (begun.on && ((drawing && !drawing.form && !drawing.model && drawing.python === undefined && !!(drawing.raw || drawing.plate)) || !!(nest.open && nest.filled) || (begun.kind === 'idea' && !!pic)))) e.preventDefault(); });
window.nextApp = { stage, showView, go, getState: () => state, inspect };
