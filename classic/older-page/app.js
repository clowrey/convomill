// ConvoMill web console (trial): run screen. State arrives by Server-Sent Events from server.py;
// buttons POST commands. The toolpath preview is the simulator's viewer (viewer.js).
import { createViewer } from '../../simulator/viewer.js';
import { createEditor } from '../../page/program/editor.js';
import { createCatalog } from './catalog.js';
import { createTools } from '../../page/tools/tools.js';
import { createMdi } from './mdi.js';
import { createSetup } from './setup.js';
import { createStatus } from './status.js';
import { createAi } from './ai.js';
import { createJog } from '../../page/get-ready/jog.js';
import { fitEventColumns } from '../../page/program/listcols.js';
import { installDragScroll } from '../../page/dragscroll.js';
import { createProg2 } from '../../page/program/prog2.js';
import { listen } from '../../page/link.js';
import { startLogin } from '../../page/login.js';
import { createPart } from '../../page/part-engine/part.js';
import { createPartView } from '../../simulator/compare/part_view.js';
import { createStockHd } from '../../simulator/metal/stock_hd.js';
import { createSplit } from './split.js';
import { STOP_KEYS, holesPath } from './stop_holes.js';
import { simPctFromPos, simPosFromPct, nextPct, snapPos, typesSpace } from '../../simulator/simspeed.js';
import { createFinishControls, HELIX_DEG, sameSimulation } from '../../simulator/tool-marks/finish.js';

startLogin({ at: document.getElementById('modes'), dress: 'mode' });      // who may only look, and logging in
installDragScroll();   // press and drag scrolls the panes, also when the touch screen arrives as a mouse

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v) => (v < 0 ? '-' : ' ') + Math.abs(v).toFixed(4);
const fmtS = (v) => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(4);

// the running / selected event's moves: amber and 3 px so they stand out from the path
const viewer = createViewer($('disp-path'), { controls: false, background: '#0d1218', highlightColor: '#fbbf24', webgl2: true, bottomInset: 56 });
viewer.setView('iso');
// the display took the view away (viewer.js): what stock_hd.js and part_view.js had is gone with it. SOLID, which needs neither, goes on by itself
let never = false;            // the page began without one
viewer.onLife = (is) => {
  if (is === 'here' && never) { never = false; toast('The 3D view is here now. Load this page again for SOLID HD'); }
  if (is === 'away' && stockHd) {
    if (comparing) setCompare(false);
    stockHd.destroy();
    stockHd = partView = null;
    viewer.setSolidPainter(null);
    if (isHd(dispMode)) setDisplayMode('solid');
    toast('The display stopped SOLID HD. Load this page again to have it back');
  }
};
// SOLID HD (trial): the stock drawn from the tools' shapes on the GPU; needs WebGL2
let stockHd = null;
try { stockHd = createStockHd(viewer.gl, { ready: () => viewer.requestRedraw() }); } catch (e) { console.warn('SOLID HD off:', e); stockHd = null; }
never = !stockHd && !viewer.gl;
if (stockHd) viewer.setSolidPainter(stockHd);
// the finished part (PART page): drawn on its own there, and what COMPARE holds the cut stock against
let partView = null;
try { if (stockHd) partView = createPartView(viewer.gl); } catch (e) { console.warn('PART view off:', e); partView = null; }

let state = null;
let program = null;
let programGen = 0;
let editorPreviewGen = 0;
let previewGen = 0;
let progVersion = -1;
let toolsVersion = -1;
let cadVersion = -1;
let fetchingProgKey = '';
let lastLine = -1;
let lastNgc = -1;

// ------------------------------------------------------------------ solid stock state & worker
let dispMode = stockHd ? 'hd' : 'solid';   // the preview opens on SOLID HD (SOLID without WebGL2)
let solidScope = 'all';
let solidShowPath = true;
let finishShowPath = false;
const usesFlutes = mode => mode === 'finish' || mode === 'flute';
const isHd = mode => mode === 'hd' || usesFlutes(mode);
const showPath = () => partShown() ? false : usesFlutes(dispMode) ? finishShowPath : solidShowPath;
if (stockHd) stockHd.onScale = inches => {
  const bar = $('flute-ruler');
  const um = inches*25400;
  const base = 10**Math.floor(Math.log10(um*125));
  const length = [5,2,1].find(x => x*base <= um*125)*base;
  bar.style.width = Math.round(length/um)+'px';
  bar.textContent = length >= 1000 ? Number((length/1000).toPrecision(3))+' mm' : Number(length.toPrecision(3))+' µm';
};
const finish = stockHd && createFinishControls(stockHd, () => {
  if (state) updateTool(state);
  viewer.requestRedraw();
});
let solidBusy = false;
let solidPending = null;
let solidBuildKey = '';
let solidJobId = 0;
let solidMinJobId = 0;
let solidActiveJobId = 0;
let solidLastUpto = -1;
let solidLastFrac = -1;
let solidForcedReset = false;
let liveSegCursor = 0;
let wasRunning = false;
let lastSimRunId = -1;
let lastSolidFrameAt = 0;
let lastSolidMeshStats = null;
let lastSolidGouges = [];

const stockWorker = typeof Worker !== 'undefined'
  ? new Worker(new URL('./stock_worker.js', import.meta.url), { type: 'module' })
  : null;

if (stockWorker) {
  stockWorker.onmessage = (e) => {
    const msg = e && e.data;
    const jid = msg && msg.jobId != null ? Number(msg.jobId) : 0;
    if (jid > 0 && jid < solidMinJobId) {
      if (jid === solidActiveJobId) {
        solidBusy = false;
        solidActiveJobId = 0;
      }
      if (!solidBusy && solidPending && dispMode === 'solid') {
        const pending = solidPending;
        solidPending = null;
        syncSolid(pending.forceRebuild);
      }
      return;
    }
    if (jid === 0 || jid >= solidActiveJobId) {
      solidBusy = false;
      solidActiveJobId = 0;
    }
    if (msg && msg.type === 'mesh' && dispMode === 'solid' && jid >= solidMinJobId) {
      viewer.updateSolidTiles(msg.tiles || [], {
        clear: !!msg.clear,
        coarseVerts: msg.coarseVerts ?? null,
      });
      lastSolidMeshStats = msg.stats || null;
      lastSolidGouges = Array.isArray(msg.gouges) ? msg.gouges : [];
      updateSolidStat(lastSolidMeshStats, lastSolidGouges);
    }
    if (!solidBusy && solidPending && dispMode === 'solid') {
      const pending = solidPending;
      solidPending = null;
      syncSolid(pending.forceRebuild);
    } else if (!solidBusy) {
      solidPending = null;
    }
  };
  stockWorker.onerror = () => {
    solidBusy = false;
    solidActiveJobId = 0;
    solidPending = null;
  };
}

// ------------------------------------------------------------------ commands
async function cmd(name, value) {
  try {
    const r = await fetch('/api/cmd', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd: name, value }),
    });
    const res = await r.json();
    if (!res.ok) { if (!res.need_confirm) toast(res.message || 'Not possible now'); }
    else {
      if (name === 'reset') { liveSegCursor = 0; clearFault(); }
      if (name === 'cycle_start' && previewing !== null) showPreview(null);
    }
    return res;
  } catch (e) {
    toast('No connection to the machine service');
    return { ok: false };
  }
}
// A yes/no question in the page itself, so it looks and works the same in the kiosk window and
// in a browser. CANCEL has the focus: Enter or Esc never answers yes. The layer covers the page
// except E-STOP, MOTION STOP and RESET (stop_holes.js); pressing one of them also cancels.
function askConfirm(message, yesLabel = 'YES') {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'confirm-ov';
    const box = document.createElement('div');
    box.className = 'confirm-box';
    const p = document.createElement('p');
    p.textContent = message;
    const row = document.createElement('div');
    row.className = 'confirm-row';
    const no = document.createElement('button');
    no.textContent = 'CANCEL';
    const yes = document.createElement('button');
    yes.textContent = yesLabel;
    yes.className = 'confirm-yes';
    const onKey = (e) => { if (e.key === 'Escape') done(false); };   // not stopped: Esc still stops a jog
    // a stop key pressed through its hole: the question is moot. Not stopped: the key acts too.
    const onStop = (e) => { if (e.target.closest && e.target.closest(STOP_KEYS.map((k) => '#' + k).join(','))) done(false); };
    const clip = () => {
      const rects = STOP_KEYS.map((k) => $(k)?.getBoundingClientRect());
      ov.style.clipPath = `path(evenodd, '${holesPath(innerWidth, innerHeight, rects)}')`;
    };
    function done(v) {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('click', onStop, true);
      removeEventListener('resize', clip);
      ov.remove();
      resolve(v);
    }
    no.onclick = () => done(false);
    yes.onclick = () => done(true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('click', onStop, true);
    addEventListener('resize', clip);
    row.append(no, yes);
    box.append(p, row);
    ov.append(box);
    document.body.append(ov);
    clip();
    no.focus();
  });
}
// The deck HOME key. A real machine asks back first; the answer is sent with confirm.
async function homeKey() {
  const r = await cmd('home');
  if (r && r.need_confirm && await askConfirm(r.message, r.yes || 'YES: SET ZERO HERE')) await cmd('home', { confirm: true });
}
// Messages go in the header beside the state banner (never over the controls); a refused
// button also flashes red where it was pressed.
let toastTid = 0;
let lastPressed = null;
document.addEventListener('pointerdown', (e) => { lastPressed = e.target.closest('button'); }, true);
// A LinuxCNC error (following error, drive fault, soft limit, interpreter error) stays in the
// header in red until RESET or a tap on it. Another message may cover it for a few seconds.
let faultMsg = '';
let faultSeen = -1;      // state.fault_count at the last look (-1: page just loaded)
function showFault() {
  const m = $('hdr-msg');
  m.textContent = faultMsg;
  m.title = faultMsg + ' (tap to dismiss; all messages are on STATUS)';
  m.className = 'hdr-msg err';
  m.hidden = false;
  $('hint').hidden = true;
}
function clearFault() {
  if (!faultMsg) return;
  faultMsg = '';
  if ($('hdr-msg').classList.contains('err')) { $('hdr-msg').hidden = true; $('hint').hidden = false; }
}
function noteFaults(s) {
  const n = Number(s.fault_count || 0);
  if (faultSeen >= 0 && n > faultSeen && s.faults && s.faults.length) {
    faultMsg = s.faults[s.faults.length - 1];
    clearTimeout(toastTid);
    showFault();
  }
  faultSeen = n;
}
$('hdr-msg').addEventListener('click', () => { if ($('hdr-msg').classList.contains('err')) clearFault(); });
function toast(msg, kind = 'warn') {
  const m = $('hdr-msg');
  m.textContent = msg;
  m.title = msg;
  m.className = `hdr-msg ${kind}`;
  m.hidden = false;
  $('hint').hidden = true;
  clearTimeout(toastTid);
  toastTid = setTimeout(() => {
    if (faultMsg) { showFault(); return; }
    m.hidden = true; $('hint').hidden = false;
  }, kind === 'warn' ? 6000 : 3500);
  if (kind === 'warn' && lastPressed && document.body.contains(lastPressed)) {
    const b = lastPressed;
    b.classList.remove('refused');
    void b.offsetWidth;            // restart the animation
    b.classList.add('refused');
    setTimeout(() => b.classList.remove('refused'), 900);
  }
}

// ------------------------------------------------------------------ pages (ConvoMill modes)
let page = 'auto';
const split = createSplit($('body'), $('split'));
function showPage(name) {
  if (page === 'jog' && name !== 'jog') jog.stopAll();
  if (page === 'program' && name !== 'program' && !editor.mayLeave()) return;
  if (page === 'prog2' && name !== 'prog2' && !prog2.mayLeave()) return;
  if (page === 'tools' && name !== 'tools' && !tools.mayLeave()) return;
  if (page === 'setup' && name !== 'setup' && !setup.mayLeave()) return;
  page = name;
  for (const b of document.querySelectorAll('#modes .mode[data-page]')) b.classList.toggle('on', b.dataset.page === name);
  for (const p of document.querySelectorAll('#left .page')) p.hidden = p.id !== `page-${name}`;
  $('body').classList.toggle('full', name === 'view');
  split.page(name);
  if (name === 'gcode') fillGcode();
  if (name !== 'catalog') showPreview(null);
  if (name === 'part') { part.showing = comparing ? 'compare' : 'part'; part.load(); }
  syncPart();
  if (name !== 'tools' && previewCutterProfile != null) {
    previewCutterProfile = null;
    lastTool = -1;
    lastToolSig = '';
  }
  solidForcedReset = false;
  showMain();
  if (name === 'jog') jog.load();
  if (name === 'catalog') catalog.load();
  if (name === 'tools') tools.load();
  if (name === 'mdi') mdi.load();
  if (name === 'setup') setup.load();
  if (name === 'status') status.load();
  if (name === 'ai') ai.load();
  if (name === 'program') editor.load(true).then(() => { highlightSeq(editor.selected()); syncSolid(false); });
  else if (name === 'prog2') prog2.load().then(() => { highlightSeq(prog2.selected()); syncSolid(false); prog2.focus(); });
  else { lastLine = -1; if (state) markLine(state.line, state.ngc_line); syncSolid(false); }
  if (state) updateTool(state);
  setTimeout(() => viewer.redraw(), 0);
}
for (const b of document.querySelectorAll('#modes .mode[data-page]')) b.onclick = () => showPage(b.dataset.page);

// moves of one ConvoMill event (by its N number) drawn white in the preview
// PROG 1 and PROG 2 both edit the program: the one open draws its text and highlights its event
const editPage = () => page === 'program' || page === 'prog2';
const editSel = () => (page === 'prog2' ? prog2.selected() : editor.selected());
function highlightSeq(seq) {
  const ep = editorView();
  if (ep) {   // the editor's own (not yet loaded) program is shown
    const ngcs = new Set(seq == null ? [] : ep.seq_to_ngc[String(seq)] || []);
    viewer.highlightSegments(ep.result.segments.filter((s) => ngcs.has(s.line)).map((s) => s.index));
    return;
  }
  if (!program || !program.is_dp || seq == null) { viewer.highlightSegments([]); return; }
  // event numbers may arrive as text or numbers (catalog files vs the core's own program)
  const line = Object.keys(program.events || {}).find((ln) => String(program.events[ln].seq) === String(seq));
  highlightDpLine(line);
}
// moves of one source line (null clears): a ConvoMill event's G-code lines, or for a G-code
// program the line itself
function highlightDpLine(line) {
  if (!program || line == null) { viewer.highlightSegments([]); return; }
  const ngcs = new Set(program.is_dp ? (program.dp_to_ngc || {})[line] || [] : [Number(line)]);
  viewer.highlightSegments((program.result.segments || []).filter((s) => ngcs.has(s.line)).map((s) => s.index));
}
// Hovering an event (editor list, AUTO listing) highlights it; leaving goes back to the
// selected event (PROGRAM) or the one running (AUTO).
// With PATH off the solid shows no path at all, the running / selected event's included; hovering a
// line still shows its moves.
let hovering = false;
function applyPathVisibility() {
  $('sol-path').classList.toggle('on', showPath());
  viewer.setSolidOptions({ showPath: showPath(), showHighlight: showPath() || hovering });
  viewer.redraw();
}
function restoreHighlight() {
  hovering = false;
  applyPathVisibility();
  if (previewing !== null) return;
  const running = !!(state && (state.sim.active || state.interp !== 'IDLE' || state.paused));
  if (editPage() && !running) highlightSeq(editSel());
  else highlightDpLine(lastLine || null);
}
$('listing').addEventListener('mouseover', (e) => {
  const li = e.target.closest('li[data-line]');
  if (li && previewing === null) {
    if (!hovering) { hovering = true; applyPathVisibility(); }
    highlightDpLine(li.dataset.line);
  }
});
$('listing').addEventListener('mouseleave', restoreHighlight);
// (this page saves no file: what is copied here has none of the checks that a saved one has, page/program/take_along.js)
$('listing').addEventListener('copy', () => toast('Copied text lacks the safety stops of a file saved on the new page', 'warn'));
$('gc-list').addEventListener('mouseover', (e) => {
  const row = e.target.closest('div[data-line]');
  if (row && previewing === null && program) {
    if (!hovering) { hovering = true; applyPathVisibility(); }
    const n = Number(row.dataset.line);
    viewer.highlightSegments((program.result.segments || []).filter((s) => s.line === n).map((s) => s.index));
  }
});
$('gc-list').addEventListener('mouseleave', restoreHighlight);
$('ed-list').addEventListener('mouseover', (e) => {
  const li = e.target.closest('li[data-seq]');
  if (li && previewing === null) {
    if (!hovering) { hovering = true; applyPathVisibility(); }
    highlightSeq(li.dataset.seq);
  }
});
$('ed-list').addEventListener('mouseleave', restoreHighlight);

// The PROGRAM page draws the editor's program while it differs from the loaded one (events with
// errors are left out), so new events show at once; elsewhere the loaded program is drawn.
let editorPreview = null;
function editorView() {
  return editPage() && previewing === null && editorPreview && editorPreview.ok ? editorPreview : null;
}
function showMain(fit = true) {
  if (previewing !== null) return;
  if (!program) {
    viewer.setResult(null);
    viewer.setWorkpiece(null);
    setText('disp-label', '');
    $('chips').hidden = false;
    return;
  }
  const ep = editorView();
  const res = ep ? ep.result : program.result;
  viewer.setResult(partShown() ? { ...res, bounds: unionBounds(res.bounds, partView.bounds) } : res, { fit });
  viewer.setWorkpiece(program.workpiece);
  let label = '';
  let left = '';
  if (editPage() && editorPreview) {
    left = (editorPreview.skipped || []).map((s) => 'N' + s).join(' ');
    label = editorPreview.ok ? `NOT LOADED${left ? ' · SKIP ' + left : ''}`
      : 'CANNOT DRAW: ' + (editorPreview.error || '').slice(0, 80);
  }
  if (partShown()) label = 'FINISHED PART';
  setText('disp-label', label);
  $('disp-label').title = partShown() ? 'The part the PART page made, not the cut stock' : !label ? '' : editorPreview.ok
    ? `The program being edited, not yet loaded into LinuxCNC${left ? '. Events with errors are left out: ' + left : ''}`
    : editorPreview.error || '';
  $('chips').hidden = !!label;   // the note needs the toolbar's room (as the catalog preview)
}

// A catalog or MDI preview shown without loading it; null goes back to the machine's program.
let previewing = null;
let previewMeta = null;
function showPreview(result, name = '', workpiece = null, meta = null) {
  if (result) {
    previewing = name;
    previewGen += 1;
    previewMeta = {
      gen: previewGen,
      result,
      name,
      workpiece: workpiece || (meta && meta.workpiece) || null,
      catalog: (meta && meta.catalogName) || null,   // a catalog file: WORKPIECE edits its stock
      tool_table: (meta && meta.tool_table) || null,
      tool_profiles: (meta && meta.tool_profiles) || null,
    };
    viewer.setResult(result);
    viewer.setWorkpiece(previewMeta.workpiece);
    viewer.setTool(null);
    viewer.highlightSegments([]);
    setText('disp-label', `PREVIEW · ${name}`);
    $('chips').hidden = true;
    solidForcedReset = false;
    syncSolid(true);
  } else if (previewing !== null) {
    previewing = null;
    previewMeta = null;
    setText('disp-label', '');
    $('chips').hidden = false;
    showMain();
    lastTool = -1;
    lastToolSig = '';
    lastLine = -1;
    if (state) {
      markLine(state.line, state.ngc_line);
      updateTool(state);
    }
    solidForcedReset = false;
    syncSolid(true);
  }
}

const catalog = createCatalog({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  active: () => page === 'catalog',
  showPreview,
  openEditor: () => showPage('program'),
});

const editor = createEditor({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  getState: () => state,
  active: () => page === 'program',
  onSelect: (seq) => {
    if (page === 'program') {
      highlightSeq(seq);
      solidForcedReset = false;
      syncSolid(false);
    }
  },
  onPreview: (p) => {
    if (p !== editorPreview && p && p.ok) editorPreviewGen += 1;
    editorPreview = p;
    showMain();
    if (page === 'program' && previewing === null) highlightSeq(editor.selected());
    solidForcedReset = false;
    syncSolid(false);
  },
});

const part = createPart({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  canCompare: !!partView,
  stockBox: () => (program && validBounds(program.workpiece)) || null,
  workpiece: () => { const b = program && validBounds(program.workpiece); return b && { ...b, estimated: !!program.workpiece.estimated }; },
  onPart: (placed, fresh) => {
    if (partView) partView.set(placed);
    if (!placed && comparing) setCompare(false);
    else if (comparing) { syncCompare(); hdLast = { upto: -1, frac: -1 }; syncSolid(false); }
    syncPart();
    showMain(!!fresh && page === 'part');
  },
  onShow: (what) => setCompare(what === 'compare'),
});

const prog2 = createProg2({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  onSelect: (seq) => {
    if (page === 'prog2') {
      highlightSeq(seq);
      solidForcedReset = false;
      syncSolid(false);
    }
  },
  onPreview: (p) => {
    if (page !== 'prog2') return;
    if (p !== editorPreview && p && p.ok) editorPreviewGen += 1;
    editorPreview = p;
    showMain();
    if (previewing === null) highlightSeq(prog2.selected());
    solidForcedReset = false;
    syncSolid(false);
  },
});

const tools = createTools({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  getState: () => state,
  active: () => page === 'tools',
  previewCutter: (prof) => {
    if (prof == null) previewCutterProfile = null;
    else if (typeof prof === 'number') previewCutterProfile = prof > 0 ? { diameter: prof, shape: 'flat' } : null;
    else if (typeof prof === 'object' && Number(prof.diameter) > 0) previewCutterProfile = { ...prof, diameter: Number(prof.diameter) };
    else previewCutterProfile = null;
    if (state) updateTool(state);
  },
});

const mdi = createMdi({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  getState: () => state,
  active: () => page === 'mdi',
  onPreview: (pv) => {
    if (page !== 'mdi') return;
    if (pv && pv.result) showPreview(pv.result, 'MDI PREVIEW', pv.workpiece || null, pv);
    else showPreview(null);
  },
});

const jog = createJog({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  confirm: (m, yes) => askConfirm(m, yes),
  getState: () => state,
  active: () => page === 'jog',
});

const setup = createSetup({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  getState: () => state,
  active: () => page === 'setup',
});

const status = createStatus({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  active: () => page === 'status',
});

const ai = createAi({
  toast: (m) => toast(m, 'warn'),
  info: (m) => toast(m, 'info'),
  active: () => page === 'ai',
});

$('b-estop').onclick = () => cmd('estop');
$('b-power').onclick = () => cmd('power');
$('b-home').onclick = () => homeKey();
$('b-sim').onclick = () => cmd('simulate', true);
$('b-live').onclick = () => cmd('simulate', false);
// CYCLE START. Changes that are typed but not in the program stop it: it would cut the program without them
let noLink = false;
async function startCycle() {
  if (!state || noLink) { toast('No connection to the machine service: what it does now is not known here', 'warn'); return; }
  const busy = state.interp !== 'IDLE' || state.paused || !!state.tool_change;
  if (!busy && !state.sim.active) {
    if (prog2.unsaved()) {
      if (await prog2.put()) toast('The typed text is in the program now: look at it, then start', 'warn');
      // (put() has said why not; from a page with changes of its own nobody is taken away)
      else if (prog2.unsaved() && !['prog2', 'program', 'tools', 'setup'].includes(page)) showPage('prog2');
      return;
    }
    if (editor.unapplied()) { toast('PROG 1 has a change that is not applied: APPLY it or REVERT it', 'warn'); return; }
  }
  // in SIMULATE the command that can only simulate: the machine may have been switched to LIVE by another page
  if (state.sim.on) { if (!state.sim.active || state.sim.held) { showPreview(null); cmd('sim_pause'); } return; }
  // a cut that goes on says so, and a start says which program is shown here: the service takes neither for the other
  cmd('cycle_start', busy ? { resume: true } : { prog_version: program && program.version });
}
$('b-start').onclick = startCycle;
// it never keeps the focus: the space bar or Enter would press it again
$('b-start').addEventListener('pointerdown', (e) => e.preventDefault());
$('b-start').addEventListener('focus', () => $('b-start').blur());
$('b-hold').onclick = () => cmd('motion_stop');
// Space pauses and resumes the simulation, whatever was clicked last (a focused key must not take it
// as a press). Only in SIMULATE: the server refuses it in LIVE, so it can never start the machine.
for (const type of ['keydown', 'keyup']) {
  document.addEventListener(type, (ev) => {
    if (ev.key !== ' ' || ev.ctrlKey || ev.altKey || ev.metaKey || !state?.sim.on || typesSpace(ev.target)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (type === 'keydown' && !ev.repeat) { if (state.sim.active) cmd('sim_pause'); else startCycle(); }
  }, true);
}
$('b-reset').onclick = () => cmd('reset');
$('b-sblk').onclick = () => cmd('single_block', !(state && state.single_block));
for (const b of document.querySelectorAll('#rapids button')) b.onclick = () => cmd('rapid', Number(b.dataset.rapid));

// Sliders are drawn by the page (app.css): --f is the filled fraction, --tickf where 100 % is.
function paintRange(el) {
  const lo = Number(el.min), hi = Number(el.max);
  const tick = el.dataset.tick != null ? Number(el.dataset.tick) : 100;
  el.style.setProperty('--f', String((Number(el.value) - lo) / (hi - lo)));
  el.style.setProperty('--tickf', String((tick - lo) / (hi - lo)));
}
let simMode = false;      // the feed slider is SIM SPEED (its scale: simspeed.js)
const fmtT = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
};
function sliderBusy(el) {
  return !!el.dataset.drag || performance.now() < (el.holdUntil || 0);
}
function slider(el, name, label, toValue = null, snap = null) {
  let tid = 0;
  paintRange(el);
  // only a slider being dragged is left alone by state updates (not one that merely has focus,
  // which kept FEED's 0-150 range after switching to SIMULATE)
  el.addEventListener('pointerdown', () => { el.dataset.drag = '1'; });
  // after release, wait for the sent value to come back before taking updates again
  const release = () => { if (el.dataset.drag) { delete el.dataset.drag; el.holdUntil = performance.now() + 600; } };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  el.addEventListener('change', release);
  el.addEventListener('input', () => {
    // a drag only: the arrow keys must be able to step off the snap
    if (snap && el.dataset.drag) el.value = snap(Number(el.value));
    paintRange(el);
    el.holdUntil = performance.now() + 600;   // also covers keyboard / wheel changes
    const v = toValue ? toValue(Number(el.value)) : Number(el.value);
    label.textContent = v + '%';
    clearTimeout(tid);
    tid = setTimeout(() => cmd(name, v), 120);
  });
}
slider($('r-feed'), 'feed', $('feedpct'), (p) => (simMode ? simPctFromPos(p) : p),
  (p) => (simMode ? snapPos(p) : p));
// in SIMULATE the arrow keys go by round speeds (1 % near 100 %), not by slider units
$('r-feed').addEventListener('keydown', (ev) => {
  const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key];
  if (!simMode || !dir || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  ev.preventDefault();
  const el = ev.currentTarget;
  el.value = simPosFromPct(nextPct(simPctFromPos(Number(el.value)), dir));
  el.dispatchEvent(new Event('input'));
});
// TIME (SIMULATE): drag to put the simulation anywhere in the program
{
  const el = $('r-scrub');
  let tid = 0;
  let total = 0;
  el.addEventListener('pointerdown', () => { el.dataset.drag = '1'; });
  const release = () => { if (el.dataset.drag) { delete el.dataset.drag; el.holdUntil = performance.now() + 800; } };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  el.addEventListener('change', release);
  el.addEventListener('input', () => {
    paintRange(el);
    el.holdUntil = performance.now() + 800;
    total = Number(el.dataset.total || 0);
    $('scrubtxt').textContent = fmtT((Number(el.value) / 1000) * total) + ' / ' + fmtT(total);
    clearTimeout(tid);
    tid = setTimeout(() => cmd('sim_seek', Number(el.value) / 1000), 120);
  });
}
slider($('r-spdl'), 'spindle', $('spdlpct'));

// toolbar: display tabs, solid HUD, and views
function updateSolidStat(stats, gouges) {
  const el = $('solid-stat');
  if (!el) return;
  if (gouges && gouges.length) {
    el.classList.remove('dim');
    el.classList.add('gouge');
    el.textContent = `! RAPID GOUGE (${gouges.length}) · line ${gouges[0].line}`;
    el.title = gouges
      .map((g) => `Line ${g.line}: depth ${Number(g.depth || 0).toFixed(4)}`)
      .join('\n');
  } else {
    el.classList.remove('gouge');
    el.classList.add('dim');
    el.title = '';
    if (stats && stats.nx > 0) {
      el.textContent = `${stats.nx}×${stats.ny} · ${stats.sweptCount}/${stats.totalSegs} moves · ${Math.round(stats.elapsedMs)}ms`;
    } else {
      el.textContent = '';
    }
  }
}

function lookupToolDia(toolNum, toolTable, toolProfiles) {
  const k = String(toolNum || 0);
  const p = toolProfiles && (toolProfiles[toolNum] || toolProfiles[k]);
  if (p && Number(p.diameter) > 0) return Number(p.diameter);
  const t = toolTable && (toolTable[toolNum] ?? toolTable[k]);
  const d = typeof t === 'number' ? t : (t && typeof t === 'object' ? Number(t.diameter) : 0);
  return Number.isFinite(d) && d > 0 ? d : 0;
}

function validBounds(b) {
  if (!b || !b.min || !b.max) return null;
  const min = b.min.map(Number);
  const max = b.max.map(Number);
  if (min.some((v) => !Number.isFinite(v)) || max.some((v) => !Number.isFinite(v))) return null;
  if (!(max[0] - min[0] > 1e-6 && max[1] - min[1] > 1e-6 && max[2] - min[2] > 1e-6)) return null;
  return { min, max };
}

function estimateStockBounds(segments, toolTable, toolProfiles) {
  if (!segments || !segments.length) return null;
  const cuts = segments.filter((s) => s && s.type !== 'rapid');
  const srcSegs = cuts.length ? cuts : segments;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let maxDia = 0;
  for (let i = 0; i < srcSegs.length; i++) {
    const seg = srcSegs[i];
    const pts = seg.points && seg.points.length >= 2 ? seg.points : [seg.start, seg.end];
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j];
      if (!p) continue;
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
      if (p[2] < minZ) minZ = p[2];
      if (p[2] > maxZ) maxZ = p[2];
    }
  }
  for (let i = 0; i < segments.length; i++) {
    const d = lookupToolDia(segments[i].tool, toolTable, toolProfiles);
    if (d > maxDia) maxDia = d;
  }
  if (!Number.isFinite(minX)) return null;
  if (!(maxDia > 0)) maxDia = 0.25;
  const padXY = maxDia * 0.6 + 0.1;
  const topZ = cuts.length
    ? (minZ < 0 ? 0 : Math.max(0.01, maxZ))
    : Math.max(0, maxZ);
  const botZ = Math.min(minZ - 0.1, topZ - 0.01);
  return {
    min: [minX - padXY, minY - padXY, botZ],
    max: [maxX + padXY, maxY + padXY, topZ],
  };
}

function solidSource() {
  if (previewing !== null && previewMeta && previewMeta.result) {
    const segments = previewMeta.result.segments || [];
    const toolTable = previewMeta.tool_table || (program && program.tool_table) || {};
    const toolProfiles = previewMeta.tool_profiles || {};
    const bounds = validBounds(previewMeta.workpiece) || estimateStockBounds(segments, toolTable, toolProfiles);
    return {
      key: `pv:${previewMeta.gen}:${previewMeta.name}`,
      segments,
      bounds,
      toolTable,
      toolProfiles,
      dpToNgc: null,
      seqToNgc: null,
    };
  }
  const ep = editorView();
  if (ep && ep.result) {
    const segments = ep.result.segments || [];
    const toolTable = (program && program.tool_table) || {};
    const toolProfiles = ep.tool_profiles || (program && program.tool_profiles) || {};
    const wp = program && program.workpiece ? validBounds(program.workpiece) : null;
    const est = estimateStockBounds(segments, toolTable, toolProfiles);
    let bounds = wp || est;
    if (wp && program.workpiece.estimated && est) {
      bounds = {
        min: [Math.min(wp.min[0], est.min[0]), Math.min(wp.min[1], est.min[1]), Math.min(wp.min[2], est.min[2])],
        max: [Math.max(wp.max[0], est.max[0]), Math.max(wp.max[1], est.max[1]), Math.max(wp.max[2], est.max[2])],
      };
    }
    return {
      key: `ed:${editorPreviewGen}`,
      segments,
      bounds,
      toolTable,
      toolProfiles,
      dpToNgc: null,
      seqToNgc: ep.seq_to_ngc || null,
    };
  }
  if (program && program.result) {
    const segments = program.result.segments || [];
    const toolTable = program.tool_table || {};
    const toolProfiles = program.tool_profiles || {};
    const bounds = validBounds(program.workpiece) || estimateStockBounds(segments, toolTable, toolProfiles);
    return {
      key: `prog:${programGen}`,
      segments,
      bounds,
      toolTable,
      toolProfiles,
      dpToNgc: program.dp_to_ngc || null,
      seqToNgc: null,
    };
  }
  return null;
}

function projectPointOnSegment(seg, pos) {
  const pts = seg && seg.points && seg.points.length >= 2 ? seg.points : (seg ? [seg.start, seg.end] : null);
  if (!pts || pts.length < 2 || !pts[0] || !pts[1] || !pos) {
    return { dist2: Infinity, frac: 0 };
  }
  let totalLen = 0;
  const cumLen = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    totalLen += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    cumLen.push(totalLen);
  }
  let bestDist2 = Infinity;
  let bestAlong = 0;
  const px = pos[0], py = pos[1], pz = pos[2];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2];
    const len2 = vx * vx + vy * vy + vz * vz;
    let t = 0;
    if (len2 > 1e-12) {
      t = ((px - a[0]) * vx + (py - a[1]) * vy + (pz - a[2]) * vz) / len2;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const cx = a[0] + vx * t - px;
    const cy = a[1] + vy * t - py;
    const cz = a[2] + vz * t - pz;
    const d2 = cx * cx + cy * cy + cz * cz;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestAlong = cumLen[i - 1] + (cumLen[i] - cumLen[i - 1]) * t;
    }
  }
  const frac = totalLen > 1e-9 ? Math.max(0, Math.min(1, bestAlong / totalLen)) : 1;
  return { dist2: bestDist2, frac };
}

function maxNgcUpTo(map, key, numLimit) {
  if (!map) return 0;
  const direct = map[String(key)] || map[key];
  if (direct && direct.length) return Math.max(...direct);
  let bestMax = 0;
  for (const [k, lines] of Object.entries(map)) {
    const kn = parseFloat(k);
    if (Number.isFinite(numLimit) && Number.isFinite(kn) && kn <= numLimit && lines && lines.length) {
      const m = Math.max(...lines);
      if (m > bestMax) bestMax = m;
    }
  }
  return bestMax;
}

function maxNgcForSelection(src) {
  if (previewing !== null) return Infinity;
  if (editPage()) {
    const seq = editSel();
    if (seq == null) return Infinity;
    if (src.seqToNgc) return maxNgcUpTo(src.seqToNgc, seq, parseFloat(String(seq)));
    if (!program || !program.is_dp) return Infinity;
    const lineStr = Object.keys(program.events || {}).find((ln) => String(program.events[ln].seq) === String(seq));
    if (!lineStr) return Infinity;
    return maxNgcUpTo(src.dpToNgc, lineStr, Number(lineStr));
  }
  if (lastLine <= 0) return Infinity;
  if (!program || !program.is_dp) return Number(lastLine);
  return maxNgcUpTo(src.dpToNgc, lastLine, Number(lastLine));
}

function segPathLength(seg) {
  const pts = seg && seg.points && seg.points.length >= 2 ? seg.points : (seg ? [seg.start, seg.end] : null);
  if (!pts || pts.length < 2 || !pts[0] || !pts[1]) return 0;
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    len += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return len;
}

function computeSolidTarget(src) {
  const segs = src.segments || [];
  const running = !!(state && (state.sim.active || state.interp !== 'IDLE' || state.paused));
  if (running) {
    if (!segs.length) return { uptoSeg: 0, partialFrac: 0, live: true };

    // In SIMULATE mode, ConsoleCore streams exact 0-based segment index + fraction (seg_idx, seg_t)
    // locked to the same PLAYBACK_DELAY_MS timeline as the cutter marker, avoiding all geometric
    // ambiguity on multi-pass canned cycles that share one ngc_line.
    // LIVE: the service sends live_seg, found from the machine position (LinuxCNC's own line runs
    // ahead of the motion, so it can't say how far the cut has got)
    const liveSeg = !(state.sim && state.sim.on) && state.live_seg ? state.live_seg : null;
    if ((state.sim && state.sim.on && state.sim.seg_idx != null) || liveSeg) {
      const uRaw = track.shownSeg != null
        ? track.shownSeg.u
        : (liveSeg
          ? Number(liveSeg.idx || 0) + Number(liveSeg.t || 0)
          : Number(state.sim.seg_idx || 0) + (state.sim.done ? 0 : Number(state.sim.seg_t || 0)));
      const u = Math.max(0, Math.min(segs.length, Number.isFinite(uRaw) ? uRaw : 0));
      let uptoSeg = Math.floor(u);
      let partialFrac = u - uptoSeg;
      if (uptoSeg >= segs.length) {
        uptoSeg = segs.length;
        partialFrac = 0;
      } else if (!usesFlutes(dispMode) && partialFrac >= 0.999) {
        uptoSeg = Math.min(segs.length, uptoSeg + 1);
        partialFrac = 0;
      } else if (!usesFlutes(dispMode) && partialFrac <= 0.001) {
        partialFrac = 0;
      }
      liveSegCursor = Math.max(liveSegCursor, Math.min(segs.length, uptoSeg));
      return { uptoSeg, partialFrac, live: true };
    }

    const ngcLine = Number(state.ngc_line || 0);
    const pos = track.shown || (state.sim.on && state.sim.pos ? state.sim.pos : state.pos_work);
    if (liveSegCursor === 0 && ngcLine > 0 && ngcLine < segs[0].line) {
      return { uptoSeg: 0, partialFrac: 0, live: true };
    }
    if (!pos) {
      return { uptoSeg: liveSegCursor, partialFrac: 0, live: true };
    }

    // LIVE mode: advance cursorFloor to first segment >= ngcLine, then search a bounded
    // forward lookahead window with a tiny index tie-breaker so repeated cycle coordinates
    // cannot jump straight to the final retract.
    let cursorFloor = Math.max(0, Math.min(segs.length - 1, liveSegCursor));
    if (ngcLine > 0 && segs[cursorFloor].line < ngcLine) {
      for (let i = cursorFloor; i < segs.length; i++) {
        if (segs[i].line >= ngcLine) {
          cursorFloor = i;
          break;
        }
      }
    }
    const feedIpm = Number(state.feed_rate) || 60;
    const maxLookaheadDist = Math.max(1.5, (feedIpm / 60) * 0.8);
    const maxSearchIdx = Math.min(segs.length, cursorFloor + 28);
    const startIdx = Math.max(0, cursorFloor - 2);
    let bestK = -1;
    let bestScore = Infinity;
    let bestFrac = 0;

    if (ngcLine > 0) {
      let inRun = false;
      let cumDist = 0;
      for (let i = startIdx; i < maxSearchIdx; i++) {
        if (segs[i].line === ngcLine) {
          inRun = true;
          const pr = projectPointOnSegment(segs[i], pos);
          const score = pr.dist2 + Math.max(0, i - cursorFloor) * 1e-6;
          if (score < bestScore - 1e-9) {
            bestScore = score;
            bestK = i;
            bestFrac = pr.frac;
          }
          if (i >= cursorFloor) {
            cumDist += segPathLength(segs[i]);
            if (i > cursorFloor && cumDist > maxLookaheadDist) break;
          }
        } else if (inRun) {
          break;
        }
      }
    }
    if (bestK < 0) {
      if (ngcLine > 0 && ngcLine > segs[segs.length - 1].line && liveSegCursor >= Math.max(0, segs.length - 3)) {
        liveSegCursor = segs.length;
        return { uptoSeg: segs.length, partialFrac: 0, live: true };
      }
      let cumDist = 0;
      for (let i = cursorFloor; i < maxSearchIdx; i++) {
        const pr = projectPointOnSegment(segs[i], pos);
        const score = pr.dist2 + Math.max(0, i - cursorFloor) * 1e-6;
        if (score < bestScore - 1e-9) {
          bestScore = score;
          bestK = i;
          bestFrac = pr.frac;
        }
        cumDist += segPathLength(segs[i]);
        if (i > cursorFloor && cumDist > maxLookaheadDist) break;
      }
    }
    if (bestK < 0) {
      return { uptoSeg: liveSegCursor, partialFrac: 0, live: true };
    }
    let uptoSeg = bestK;
    let partialFrac = bestFrac;
    if (partialFrac >= 0.999) {
      uptoSeg = bestK + 1;
      partialFrac = 0;
    } else if (partialFrac <= 0.001) {
      partialFrac = 0;
    }
    liveSegCursor = Math.max(liveSegCursor, bestK);
    return { uptoSeg, partialFrac, live: true };
  }

  if (solidForcedReset) {
    return { uptoSeg: 0, partialFrac: 0, live: false };
  }
  if (solidScope === 'all') {
    return { uptoSeg: segs.length, partialFrac: 0, live: false };
  }
  const maxNgc = maxNgcForSelection(src);
  if (!Number.isFinite(maxNgc)) {
    return { uptoSeg: segs.length, partialFrac: 0, live: false };
  }
  let lastIdx = -1;
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].line <= maxNgc) lastIdx = i;
  }
  return { uptoSeg: lastIdx + 1, partialFrac: 0, live: false };
}

// SOLID HD: the same program and cut position as SOLID, drawn by stockHd
let hdLast = { upto: -1, frac: -1 };
function syncHd(forceRebuild = false) {
  if (!stockHd) return;
  const src = solidSource();
  if (!src || !src.bounds) {
    finish.closeWall();
    stockHd.clear();
    updateSolidStat(null, []);
    viewer.redraw();
    return;
  }
  const fresh = forceRebuild || src.key !== stockHd.key;
  if (src.key !== stockHd.key) {
    liveSegCursor = 0;
    solidForcedReset = false;
  }
  const target = computeSolidTarget(src);
  // Simulation can seek backwards. Only clamp noisy live machine positions.
  if (!fresh && target.live && !state.sim.on && hdLast.upto >= 0
    && (target.uptoSeg < hdLast.upto || (target.uptoSeg === hdLast.upto && target.partialFrac < hdLast.frac))) {
    target.uptoSeg = hdLast.upto;
    target.partialFrac = hdLast.frac;
  }
  if (fresh) {
    stockHd.set(src);
    syncCompare();
    if (usesFlutes(dispMode)) finish.set(src, dispMode === 'flute');
  }
  const finishing = usesFlutes(dispMode) && stockHd.exact;
  if (finishing) finish.follow(target.live ? target.uptoSeg : -1, !!state?.sim.active, !!state?.sim.held);
  if (!fresh && target.uptoSeg === hdLast.upto && Math.abs(target.partialFrac - hdLast.frac) < (finishing ? 1e-8 : 1e-4)) return;
  hdLast = { upto: target.uptoSeg, frac: target.partialFrac };
  stockHd.target(target.uptoSeg, target.partialFrac);
  if (finishing && fresh && state) updateTool(state);
  // Coalesce cutter, highlight and stock updates into the same frame.
  viewer.requestRedraw();
  const el = $('solid-stat');
  if (comparing) {
    compareStat();
  } else if (el) {
    el.classList.remove('gouge', 'cmp');
    el.classList.add('dim');
    el.title = '';
    const mode = stockHd.exact ? (dispMode === 'flute' ? 'FLUTE 3D' : dispMode === 'finish' ? 'FINISH' : 'HD') : 'HD map ' + stockHd.size.join('×');
    const label = `${mode} · ${Math.min(target.uptoSeg, stockHd.moves)}/${stockHd.moves} moves`;
    if (el.textContent !== label) el.textContent = label;
  }
}

function syncSolid(forceRebuild = false) {
  if (isHd(dispMode)) { syncHd(forceRebuild); return; }
  if (dispMode !== 'solid') return;
  if (!stockWorker) return;
  const src = solidSource();
  if (!src || !src.bounds) {
    if (!solidBusy) {
      if (solidBuildKey !== '__empty__') {
        solidBuildKey = '__empty__';
        solidLastUpto = 0;
        solidLastFrac = 0;
        lastSolidMeshStats = null;
        lastSolidGouges = [];
        viewer.clearSolid();
        stockWorker.postMessage({ type: 'clear' });
        updateSolidStat(null, []);
      }
    } else {
      solidMinJobId = Math.max(solidMinJobId, solidJobId + 1);
      solidPending = { forceRebuild: true };
    }
    return;
  }

  if (src.key !== solidBuildKey) {
    liveSegCursor = 0;
    solidForcedReset = false;
  }

  const target = computeSolidTarget(src);
  const needBuild = forceRebuild || src.key !== solidBuildKey;
  if (!needBuild && target.live && solidLastUpto >= 0) {
    if (target.uptoSeg < solidLastUpto || (target.uptoSeg === solidLastUpto && target.partialFrac < solidLastFrac)) {
      target.uptoSeg = solidLastUpto;
      target.partialFrac = solidLastFrac;
    }
  }
  const sameTarget = !needBuild
    && target.uptoSeg === solidLastUpto
    && Math.abs(target.partialFrac - solidLastFrac) < 1e-4;
  if (sameTarget) return;

  if (solidBusy) {
    if (needBuild) {
      solidMinJobId = Math.max(solidMinJobId, solidJobId + 1);
    }
    solidPending = { forceRebuild: !!(solidPending && solidPending.forceRebuild) || needBuild };
    return;
  }

  const jobId = ++solidJobId;
  solidBusy = true;
  solidActiveJobId = jobId;
  solidLastUpto = target.uptoSeg;
  solidLastFrac = target.partialFrac;

  if (needBuild) {
    if (solidBuildKey && src.key !== solidBuildKey) viewer.clearSolid();
    solidBuildKey = src.key;
    solidMinJobId = jobId;
    stockWorker.postMessage({
      type: 'build',
      jobId,
      bounds: src.bounds,
      segments: src.segments,
      toolTable: src.toolTable,
      toolProfiles: src.toolProfiles,
      renderer: viewer.renderer,
      uptoSeg: target.uptoSeg,
      partialFrac: target.partialFrac,
    });
  } else {
    stockWorker.postMessage({
      type: 'advance',
      jobId,
      uptoSeg: target.uptoSeg,
      partialFrac: target.partialFrac,
    });
  }
}

// ------------------------------------------------------------------ the finished part, COMPARE
let comparing = false;
let compareTol = 0.005;             // inch
let compareTid = 0;
const progMm = () => String((state && state.units) || '').toLowerCase().startsWith('mm');
const unionBounds = (a, b) => (a && b ? { min: a.min.map((v, i) => Math.min(v, b.min[i])), max: a.max.map((v, i) => Math.max(v, b.max[i])) } : a || b);
function partShown() {
  return page === 'part' && !comparing && previewing === null && !!(partView && partView.active);
}
// the view draws the finished part or the stock, whichever the page wants
function syncPart() {
  if (!stockHd) return;
  viewer.setSolidPainter(partShown() ? partView : stockHd);
  $('solid-hud').hidden = partShown() || (dispMode !== 'solid' && !isHd(dispMode));
  applyPathVisibility();
}
function syncCompare() {
  const on = comparing && previewing === null && partView && partView.active && stockHd.frame;
  stockHd.setCompare(on ? { ...partView.maps(stockHd.frame), tol: compareTol } : null);
}
function compareStat() {
  // the heights are read back from the graphics card, so not for every frame: at once when the cut
  // stands still, now and then while it moves
  const el = $('solid-stat');
  const moving = !!(state && (state.sim.active || state.interp !== 'IDLE'));
  if (moving && compareTid) return;
  clearTimeout(compareTid);
  compareTid = setTimeout(() => {
    compareTid = 0;
    if (!comparing || previewing !== null || !partView || !partView.active) return;
    const r = partView.compare(stockHd.heightField(1024), compareTol);
    if (!r) return;
    const d = progMm() ? 3 : 4;
    const show = (v, places = d) => (v * (progMm() ? 25.4 : 1)).toFixed(places);     // the view is in inches
    const at = (p) => `X${show(p[0], d - 1)} Y${show(p[1], d - 1)}`;
    el.classList.remove('gouge', 'dim');
    el.classList.add('cmp');
    el.innerHTML = [
      r.gouge ? `<span class="cut">CUT TOO DEEP ${show(r.gouge)}</span>` : '',
      r.left ? `<span class="left">LEFT ON ${show(r.left)}</span>` : '',
    ].filter(Boolean).join(' · ') || '<span class="same">MATCHES</span>';
    el.title = [r.gouge ? `Deepest ${show(r.gouge)} at ${at(r.gougeAt)}` : '', r.left ? `Most left on ${show(r.left)} at ${at(r.leftAt)}` : '',
      'Seen from above, so undercuts and the underside are not checked. Red: cut too deep. Blue: left on. Dark grey: stock outside the part.'].filter(Boolean).join('\n');
  }, moving ? 700 : 30);
}
async function setCompare(on) {
  if (on && !(await part.ensure())) {
    if (!part.placed) { toast('No finished part to compare with: make it on the PART page'); return; }
  }
  comparing = !!on;
  fillTolerances();
  $('sol-cmp').classList.toggle('on', comparing);
  $('view-foot').classList.toggle('cmp', comparing);
  $('cmp-tol').hidden = !comparing;
  clearTimeout(compareTid);
  compareTid = 0;
  if (page === 'part') part.showing = comparing ? 'compare' : 'part';
  // FLUTE 3D may still be compiling and would take the view back when it is ready
  if (comparing && (dispMode !== 'hd' || (requestedDisplay && requestedDisplay !== 'hd'))) setDisplayMode('hd');
  if (stockHd) syncCompare();
  syncPart();
  hdLast = { upto: -1, frac: -1 };
  showMain(false);
  syncSolid(false);
}
function fillTolerances() {
  const box = $('cmp-tol');
  const mm = progMm();
  if (box.dataset.units === String(mm)) return;
  box.dataset.units = String(mm);
  box.innerHTML = [0.001, 0.002, 0.005, 0.01, 0.02].map((v) => `<option value="${v}"${v === compareTol ? ' selected' : ''}>±${mm ? (v * 25.4).toFixed(2) + ' mm' : v.toFixed(3)}</option>`).join('');
}
$('cmp-tol').onchange = () => { compareTol = Number($('cmp-tol').value); syncCompare(); hdLast = { upto: -1, frac: -1 }; syncSolid(false); };
$('sol-cmp').onclick = () => setCompare(!comparing);
$('sol-cmp').hidden = !partView;

let requestedDisplay = null;
function setDisplayMode(mode) {
  requestedDisplay = mode;
  if (mode === 'flute' && stockHd && !stockHd.flutesReady) {
    const button = $('disp-flute');
    button.disabled = true;
    button.textContent = 'LOADING…';
    stockHd.prepareFlutes().then(() => {
      button.disabled = false;
      button.textContent = 'FLUTE 3D';
      if (requestedDisplay === mode) setDisplayMode(mode);
    }, err => {
      console.warn('Flute shader unavailable',err);
      button.textContent = 'FLUTE 3D';
      button.title = 'Cannot compile the tooth simulation on this GPU';
      toast('FLUTE 3D unavailable on this GPU');
    });
    return dispMode;
  }
  const next = isHd(mode) ? (stockHd ? mode : 'solid') : (mode === 'solid' || mode === 'gcode' ? mode : 'path');
  dispMode = next;
  if (next !== 'hd' && comparing) setCompare(false);
  if (next !== 'finish') finish?.closeWall();
  if (stockHd) stockHd.setActive(isHd(next));
  $('finish-bar').hidden = !usesFlutes(next);
  $('flute-ruler').hidden = next !== 'flute';
  if (state) updateTool(state);
  hdLast = { upto: -1, frac: -1 };
  for (const o of document.querySelectorAll('#toolbar [data-disp]')) {
    o.classList.toggle('on', o.dataset.disp === next);
  }
  const showCanvas = next !== 'gcode';
  $('disp-path').hidden = !showCanvas;
  $('disp-gcode').hidden = showCanvas;
  $('solid-hud').hidden = partShown() || (next !== 'solid' && !isHd(next));
  $('views').style.visibility = showCanvas ? 'visible' : 'hidden';
  if (next === 'solid' || isHd(next)) {
    if (isHd(next)) {
      solidMinJobId = Math.max(solidMinJobId, solidJobId + 1);
      solidBuildKey = '';
      viewer.clearSolid();
    }
    applyPathVisibility();
    syncSolid(true);
    viewer.redraw();
  } else {
    solidPending = null;
    solidBuildKey = '';
    solidLastUpto = -1;
    solidLastFrac = -1;
    solidMinJobId = Math.max(solidMinJobId, solidJobId + 1);
    viewer.clearSolid();
    if (next === 'path') viewer.redraw();
  }
  return dispMode;
}

function getSolidState() {
  return {
    dispMode,
    solidScope,
    solidShowPath: showPath(),
    solidBusy,
    solidBuildKey,
    solidJobId,
    solidLastUpto,
    solidLastFrac,
    solidForcedReset,
    liveSegCursor,
    stat: $('solid-stat') ? $('solid-stat').textContent : '',
    gouge: $('solid-stat') ? $('solid-stat').classList.contains('gouge') : false,
    lastMeshStats: lastSolidMeshStats,
    lastGouges: lastSolidGouges,
  };
}

if (!stockHd && $('disp-hd')) {
  $('disp-hd').disabled = true;
  $('disp-hd').title = 'SOLID HD needs WebGL2, which this browser does not offer';
  $('disp-finish').disabled = true;
  $('disp-finish').title = 'FINISH needs WebGL2, which this browser does not offer';
  $('disp-flute').disabled = true;
  $('disp-flute').title = 'FLUTE 3D needs WebGL2';
}
for (const b of document.querySelectorAll('#toolbar [data-disp]')) {
  b.onclick = () => setDisplayMode(b.dataset.disp);
}
setDisplayMode(dispMode);
// a build can open on FLUTE 3D (online-copy/build.py); SOLID HD shows until its shader is ready
if (stockHd && document.body.dataset.startView) setDisplayMode(document.body.dataset.startView);
$('sol-all').onclick = () => {
  solidScope = 'all';
  solidForcedReset = false;
  $('sol-all').classList.add('on');
  $('sol-sel').classList.remove('on');
  syncSolid(false);
};
$('sol-sel').onclick = () => {
  solidScope = 'sel';
  solidForcedReset = false;
  $('sol-sel').classList.add('on');
  $('sol-all').classList.remove('on');
  syncSolid(false);
};
$('sol-path').onclick = () => {
  if (usesFlutes(dispMode)) finishShowPath = !finishShowPath;
  else solidShowPath = !solidShowPath;
  applyPathVisibility();
};
$('sol-reset').onclick = () => {
  liveSegCursor = 0;
  solidForcedReset = true;
  solidLastUpto = -1;
  solidLastFrac = -1;
  syncSolid(true);
};
for (const b of document.querySelectorAll('[data-view]')) {
  b.onclick = () => (b.dataset.view === 'fit' ? viewer.fit() : viewer.setView(b.dataset.view));
}

// ------------------------------------------------------------------ program
// G-CODE page: the same text as the view's G-CODE tab, built when the page is first opened
let gcodeShown = null;
function fillGcode() {
  const text = (program && program.gcode) || '';
  const list = $('gc-list');
  if (gcodeShown !== text) {
    gcodeShown = text;
    const lines = text.replace(/\n$/, '').split('\n');
    list.replaceChildren(...(text ? lines : []).map((t, i) => {
      const row = document.createElement('div');
      row.dataset.line = i + 1;
      const no = document.createElement('i');
      no.textContent = i + 1;
      row.append(no, t);
      if (/^\s*(\(.*\)|;.*)\s*$/.test(t)) row.classList.add('cm');
      return row;
    }));
    $('gc-count').textContent = text ? `${lines.length} lines` : '';
  }
  $('gc-title').textContent = (program && program.title) || '(no program)';
  markGcode(lastNgc);
}
function markGcode(ngc) {
  const list = $('gc-list');
  for (const r of list.querySelectorAll('.cur')) r.classList.remove('cur');
  const row = ngc > 0 ? list.children[ngc - 1] : null;
  if (!row) return;
  row.classList.add('cur');
  // keep the running line in the middle, without moving a sideways scroll
  if (page === 'gcode') list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 2;
}

async function loadProgram(wantKey = '', wantToolsVer = null, wantCadVer = null) {
  if (wantKey) fetchingProgKey = wantKey;
  const r = await fetch('/api/program');
  const next = await r.json();
  const keepView = state?.sim.on && sameSimulation(program, next);
  program = next;
  if (!keepView) programGen += 1;
  progVersion = program.version;
  part.onProgram(program.title || '');
  if (wantToolsVer != null) toolsVersion = wantToolsVer;
  if (wantCadVer != null) cadVersion = wantCadVer;
  fetchingProgKey = '';
  $('prog-title').textContent = program.title || '(no program)';
  const nEv = Object.keys(program.events || {}).length;
  $('prog-count').textContent = program.is_dp ? `${nEv} events` : `${program.lines.length} lines`;
  const ol = $('listing');
  ol.textContent = '';
  let seqCh = 0;
  let evCh = 0;
  program.lines.forEach((text, i) => {
    const ln = i + 1;
    const li = document.createElement('li');
    li.dataset.line = ln;
    const ev = program.events && program.events[ln];
    if (ev) {
      const isXCycle = ev.event === 'X' && (ev.cycle_label || ev.cycle_g != null || /^X\d+\b/i.test(ev.title || ''));
      const evLabel = isXCycle ? (ev.cycle_label || ev.title) : `(${ev.event}) ${ev.title}`;
      const words = ev.event === 'T'
        ? ev.words.map(([, , v]) => v).join(' ')          // text event: just the message
        : ev.words.filter(([k]) => !(isXCycle && k === 'G')).map(([k, , v]) => `${k}${v}`).join(' ');
      li.innerHTML = `<span class="seq">N${esc(ev.seq)}</span><span class="ev" title="${esc(evLabel)}">${esc(evLabel)}</span><span class="w" title="${esc(words)}"></span>`;
      li.querySelector('.w').textContent = words;
      seqCh = Math.max(seqCh, String(ev.seq).length + 1);
      evCh = Math.max(evCh, evLabel.length);
    } else {
      li.className = 'raw';
      li.textContent = text;
    }
    ol.appendChild(li);
  });
  fitEventColumns(ol, seqCh, evCh);
  const pre = $('disp-gcode');
  pre.textContent = '';
  (program.gcode || '').split('\n').forEach((t, i) => {
    const s = document.createElement('span');
    s.dataset.line = i + 1;
    s.textContent = `${String(i + 1).padStart(4, ' ')}  ${t}\n`;
    pre.appendChild(s);
  });
  if (page === 'gcode') fillGcode();
  showMain(!keepView);
  lastTool = -1;
  lastToolSig = '';
  if (state) updateTool(state);
  renderWorkpieceForm();
  lastLine = -1;
  lastNgc = -1;
  syncSolid(true);
}

function showEvent(line) {
  const card = $('event-card');
  const ev = program && program.events && program.events[line];
  if (!ev) {
    card.innerHTML = '<div class="ev-title dim">No event running</div>';
    return;
  }
  const isXCycle = ev.event === 'X' && (ev.cycle_label || ev.cycle_g != null || /^X\d+\b/i.test(ev.title || ''));
  const evLabel = isXCycle ? (ev.cycle_label || ev.title) : `(${ev.event}) ${ev.title}`;
  card.innerHTML = `<div class="ev-title">N${esc(ev.seq)} · ${esc(evLabel)}</div><div class="ev-words"></div>`;
  const w = card.querySelector('.ev-words');
  for (const [k, label, v] of ev.words) {
    if (isXCycle && k === 'G') continue;
    const d = document.createElement('span');
    d.innerHTML = `<b>${esc(k)}</b> `;
    d.append(`${label ? label.toLowerCase() + ' ' : ''}${v}`);
    w.appendChild(d);
  }
}

function markLine(line, ngc) {
  if (line !== lastLine) {
    for (const li of document.querySelectorAll('#listing li.cur')) li.classList.remove('cur');
    const li = line ? document.querySelector(`#listing li[data-line="${line}"]`) : null;
    if (li) {
      li.classList.add('cur');
      li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    showEvent(line);
    // highlight this event's moves in the preview (the PROGRAM page highlights its selection while idle)
    const running = !!(state && (state.sim.active || state.interp !== 'IDLE' || state.paused));
    if (program && previewing === null) {
      if (!editPage() || running) highlightDpLine(line || null);
      else highlightSeq(editSel());
    }
    lastLine = line;
  }
  if (ngc !== lastNgc) {
    for (const s of document.querySelectorAll('#disp-gcode .cur')) s.classList.remove('cur');
    const s = ngc ? document.querySelector(`#disp-gcode span[data-line="${ngc}"]`) : null;
    if (s) {
      s.classList.add('cur');
      if (!$('disp-gcode').hidden) s.scrollIntoView({ block: 'center' });
    }
    if (page === 'gcode') markGcode(ngc);
    if (program && !program.is_dp) viewer.highlightLine(ngc || null);
    lastNgc = ngc;
  }
}

// ------------------------------------------------------------------ state
function setText(id, txt) {
  const el = $(id);
  if (el.textContent !== txt) el.textContent = txt;
}

function render(s) {
  state = s;
  const simRunId = Number((s.sim && s.sim.run_id) || 0);
  const running = !!(s.sim.active || s.interp !== 'IDLE' || s.paused);
  const newRunStarted = (running && !wasRunning)
    || (simRunId > 0 && simRunId !== lastSimRunId && !!(s.sim && s.sim.active));
  if (simRunId > 0) lastSimRunId = simRunId;
  if (newRunStarted) {
    hdLast = { upto: -1, frac: -1 };
    if (stockHd) stockHd.reset();
    track.buf.length = 0;
    track.shown = null;
    track.shownSeg = null;
    liveSegCursor = 0;
    solidForcedReset = false;
    solidLastUpto = -1;
    solidLastFrac = -1;
    solidMinJobId = Math.max(solidMinJobId, solidJobId + 1);
    solidBuildKey = '';
  }
  wasRunning = running;
  if (running && previewing !== null) showPreview(null);
  const banner = $('banner');
  setText('banner', s.banner);
  banner.className = `banner st-${s.state}`;
  setText('hint', s.hint);
  setText('chip-prog', s.program_file || '(no program)');
  setText('chip-wcs', s.wcs);
  setText('chip-backend', s.backend);

  noteFaults(s);
  const sim = s.sim.on;
  $('app').classList.toggle('sim', sim);
  $('b-sim').classList.toggle('on', sim);
  $('b-live').classList.toggle('on', !sim);
  setText('b-start', sim ? 'SIM START' : 'CYCLE START');
  $('b-start').classList.toggle('sim', sim);
  $('b-start').classList.toggle('go', s.hint.includes('CYCLE START'));
  $('b-estop').classList.toggle('latched', s.estop);
  $('b-power').classList.toggle('ok', s.machine_on && !s.estop);
  $('b-home').classList.toggle('ok', s.all_homed && s.machine_on);
  $('b-sblk').classList.toggle('on', s.single_block);
  for (const b of document.querySelectorAll('#rapids button')) b.classList.toggle('on', Number(b.dataset.rapid) === s.rapid_override);

  const workPos = sim && s.sim.pos ? s.sim.pos : s.pos_work;
  const ax = ['x', 'y', 'z'];
  ax.forEach((a, i) => {
    setText('w' + a, fmt(workPos[i]));
    setText('g' + a, fmtS(s.dtg[i]));
    setText('m' + a, fmt(s.pos_mach[i]));
  });
  setText('feedtxt', `F ${(s.feed_rate * (s.units === 'mm' ? 25.4 : 1)).toFixed(1)} ${s.units === 'mm' ? 'mm/min' : 'in/min'}`);
  setText('spdltxt', `S ${s.spindle_rpm} ${s.spindle_dir}`);

  // Feed slider is the simulation speed in SIMULATE (0.1 to 10,000 %)
  const feed = $('r-feed');
  if (!sliderBusy(feed)) {
    const max = sim ? '1000' : '150';
    if (feed.max !== max) feed.max = max;
    feed.step = sim ? '1' : '5';
    feed.dataset.tick = sim ? '500' : '100';
    feed.value = sim ? simPosFromPct(s.sim.speed) : s.feed_override;
    paintRange(feed);
    setText('feedpct', (sim ? s.sim.speed : feed.value) + '%');
  }
  simMode = !!sim;
  // TIME bar: where the simulation is in the program
  $('scrub-row').hidden = !sim;
  const scrub = $('r-scrub');
  if (sim && !sliderBusy(scrub)) {
    const total = Number(s.sim.t_total || 0);
    const at = Number(s.sim.t_at || 0);
    scrub.dataset.total = String(total);
    scrub.value = total > 0 ? String(Math.round((at / total) * 1000)) : '0';
    scrub.disabled = !(total > 0);
    paintRange(scrub);
    setText('scrubtxt', fmtT(at) + ' / ' + fmtT(total));
  }
  setText('feedlbl', sim ? 'SIM SPEED' : 'FEED');
  const sp = $('r-spdl');
  if (!sliderBusy(sp)) {
    sp.value = s.spindle_override;
    paintRange(sp);
    setText('spdlpct', sp.value + '%');
  }

  editor.onState(s);
  part.onState(s);
  jog.onState(s);
  catalog.onState(s);
  tools.onState(s);
  mdi.onState(s);
  setup.onState(s);
  status.onState(s);
  ai.onState(s);
  const wantKey = `${s.prog_version}:${s.tools_version ?? ''}:${s.cad_version ?? ''}`;
  const curKey = `${progVersion}:${toolsVersion}:${cadVersion}`;
  if (wantKey !== curKey && wantKey !== fetchingProgKey) {
    loadProgram(wantKey, s.tools_version, s.cad_version).then(() => {
      markLine(s.line, s.ngc_line);
      if (editPage()) highlightSeq(editSel());
      syncSolid(false);
    });
  } else {
    markLine(s.line, s.ngc_line);
  }
  // the segment being cut: SIMULATE streams it; a LIVE run gets it from the service's position
  // tracking (live_seg), so the solid view follows the tool on the same timeline as the marker
  const live = !s.sim.on && s.live_seg ? s.live_seg : null;
  const simSegIdx = s.sim && s.sim.on && s.sim.seg_idx != null ? Number(s.sim.seg_idx) : (live ? Number(live.idx) : null);
  const simSegT = s.sim && s.sim.on && s.sim.seg_t != null ? (s.sim.done ? 0 : Number(s.sim.seg_t)) : (live ? Number(live.t) : null);
  pushToolSample(s.sim.on && s.sim.pos ? s.sim.pos : s.pos_work, s.t, simSegIdx, simSegT);
  updateTool(s);
  syncSolid(false);
}

// The cutter at true size: the tool in use at the line being run or simulated (from the program's
// tool changes), else the one in the spindle; its diameter and profile from the machine's tool table.
let lastTool = -1;
let lastToolDia = -1;
let lastToolSig = '';
let previewCutterProfile = null;
function toolProfileSig(p) {
  if (!p || !(Number(p.diameter) > 0)) return '';
  return [
    Number(p.diameter),
    p.shape || 'flat',
    Number(p.tip_angle ?? p.tipAngle ?? 0),
    Number(p.tip_dia ?? p.tipDia ?? 0),
    Number(p.corner_radius ?? p.cornerRadius ?? 0),
    Number(p.head_height ?? p.headHeight ?? 0),
    Number(p.neck_dia ?? p.neckDia ?? 0),
    Number(p.flutes || 0),
  ].join(':');
}
function updateTool(s) {
  if (!program || previewing !== null) return;
  let tool = s.tool || 0;
  if (s.ngc_line && program.tool_changes && program.tool_changes.length) {
    let t = 0;
    for (const [line, tn] of program.tool_changes) if (line <= s.ngc_line) t = tn;
    if (t) tool = t;
  }
  const baseD = (program.tool_table || {})[tool] || 0;
  const prof = (program.tool_profiles || {})[String(tool)] || null;
  const usePreview = page === 'tools' && previewCutterProfile != null && s.interp === 'IDLE' && !s.sim.active;
  const activeProf = usePreview ? previewCutterProfile : prof;
  const drawD = usePreview ? Number(previewCutterProfile.diameter || 0) : baseD;
  const toolObj = drawD > 0 ? { ...(activeProf || {}), diameter: drawD, length: Math.max(0.75, drawD * 3) } : null;
  if (toolObj) {
    toolObj.flutes = !usesFlutes(dispMode) ? 0 : (usePreview ? activeProf.flutes || 2 : finish.flutes(tool));
    toolObj.helixDeg = HELIX_DEG;
  }
  const sig = toolProfileSig(toolObj);
  if (tool === lastTool && baseD === lastToolDia && sig === lastToolSig) return;
  lastTool = tool;
  lastToolDia = baseD;
  lastToolSig = sig;
  viewer.setTool(toolObj);
  setText('chip-tool', tool ? `T${tool}${baseD ? ' Ø' + baseD : ''}` : 'T0');
}

// WORKPIECE: the stock block shown in the preview; saved with the program (its .cad.json). It is
// the stock of the program on screen: the catalog file the CATALOG page shows, else the loaded one.
function workpieceTarget() {
  if (previewing !== null && previewMeta && previewMeta.catalog) {
    return { name: previewMeta.catalog, wp: previewMeta.workpiece, mm: previewMeta.units === 'mm' };
  }
  return { name: '', wp: program && program.workpiece, mm: progMm() };
}
function renderWorkpieceForm() {
  const { name, wp, mm } = workpieceTarget();
  const box = $('wp-pop');
  if (!box || !wp) return;
  const what = wp.estimated ? 'Estimated from the toolpath (not saved)'
    : `From ${wp.source}${wp.material ? ' · ' + wp.material : ''}${wp.edges && wp.edges.length ? ' · with part outline' : ''}`;
  $('wp-src').textContent = name ? `${name} · ${what}` : what;
  // the block comes in inches, as all the view shows; the form is in the program's units
  box.dataset.units = mm ? 'mm' : 'inch';
  $('wp-min').textContent = mm ? 'MIN mm' : 'MIN in';
  $('wp-max').textContent = mm ? 'MAX mm' : 'MAX in';
  const show = (v) => (mm ? (v * 25.4).toFixed(3) : (+v).toFixed(4));
  ['x', 'y', 'z'].forEach((a, i) => {
    $(`wp-${a}0`).value = show(wp.min[i]);
    $(`wp-${a}1`).value = show(wp.max[i]);
  });
}
async function saveWorkpiece(body) {
  const { name } = workpieceTarget();
  if (name) body.name = name;
  const r = await fetch('/api/workpiece', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const res = await r.json();
  if (!res.ok) { toast(res.message || 'Not saved'); return; }
  toast(res.message, 'info');
  program = res.program;
  programGen += 1;
  progVersion = program.version;
  const pv = res.preview;
  if (name && pv && previewing === name && previewMeta && previewMeta.catalog === name) {
    // redraw the catalog file with its new stock (showPreview rebuilds the solid views)
    showPreview(pv.result && pv.result.segments.length ? pv.result : null, name, pv.workpiece, { ...pv, catalogName: name });
  } else {
    showMain();
    syncSolid(true);
  }
  renderWorkpieceForm();
  part.onProgram(program.title || '');       // what its program cuts follows from the block
}
$('b-wp').onclick = () => { renderWorkpieceForm(); $('wp-pop').hidden = !$('wp-pop').hidden; };
$('wp-close').onclick = () => { $('wp-pop').hidden = true; };
$('wp-save').onclick = () => saveWorkpiece({
  units: $('wp-pop').dataset.units,
  min: ['x', 'y', 'z'].map((a) => Number($(`wp-${a}0`).value)),
  max: ['x', 'y', 'z'].map((a) => Number($(`wp-${a}1`).value)),
});
$('wp-clear').onclick = () => saveWorkpiece({ clear: true });

// Tool marker: each state carries "t", the time its position was sampled. Positions are kept in a
// short buffer and played back on that timeline, PLAYBACK_DELAY_MS behind, interpolating between
// the two samples around the playback time. So the tool moves at its real, even pace whatever the
// rhythm the updates arrive in (they come in uneven bursts). Redraws every display frame while the
// tool moves (the 2D fallback reuses the drawn path, so that is cheap too), never while it is still.
const PLAYBACK_DELAY_MS = 70;
const track = { buf: [], offset: null, shown: null, shownSeg: null, drawnAt: 0 };
function pushToolSample(pos, tSec, segIdx = null, segT = null) {
  if (!pos) return;
  const now = performance.now();
  const t = tSec != null ? tSec * 1000 : now;
  // client clock - sample clock: the smallest value seen is the one with the least transit delay;
  // let it creep up slowly so a clock drift is followed, and re-sync on large jumps (tab sleep / restart)
  const o = now - t;
  const buf = track.buf;
  if (track.offset == null || Math.abs(o - track.offset) > 500) {
    track.offset = o;
    buf.length = 0;
  } else {
    track.offset = Math.min(o, track.offset + 0.02);
  }
  const p = pos.map(Number);
  const last = buf[buf.length - 1];
  if (last && t <= last.t) return;
  // after a pause (no updates while nothing moved), the tool sat still until just before this sample
  if (last && t - last.t > 150) {
    buf.push({ t: t - 34, pos: last.pos, segIdx: last.segIdx, segT: last.segT });
  }
  buf.push({ t, pos: p, segIdx, segT });
  while (buf.length > 2 && buf[1].t < t - 1500) buf.shift();
}
function toolFrame(now) {
  const buf = track.buf;
  if (buf.length) {
    const rt = now - track.offset - PLAYBACK_DELAY_MS;
    const tail = buf[buf.length - 1];
    let p = tail.pos;
    let segInfo = tail.segIdx != null ? { u: tail.segIdx + (tail.segT || 0) } : null;
    if (rt <= buf[0].t) {
      p = buf[0].pos;
      segInfo = buf[0].segIdx != null ? { u: buf[0].segIdx + (buf[0].segT || 0) } : null;
    } else {
      for (let i = buf.length - 1; i > 0; i--) {
        if (buf[i - 1].t <= rt && rt < buf[i].t) {
          const a = (rt - buf[i - 1].t) / (buf[i].t - buf[i - 1].t);
          p = buf[i - 1].pos.map((v, k) => v + (buf[i].pos[k] - v) * a);
          if (buf[i - 1].segIdx != null && buf[i].segIdx != null) {
            const u0 = buf[i - 1].segIdx + (buf[i - 1].segT || 0);
            const u1 = buf[i].segIdx + (buf[i].segT || 0);
            segInfo = { u: u0 + (u1 - u0) * a };
          }
          break;
        }
      }
    }
    track.shownSeg = segInfo;
    const s = track.shown;
    if (!s || p.some((v, i) => Math.abs(v - s[i]) > 1e-6)) {
      viewer.setToolPosition(p);
      track.shown = p;
      track.drawnAt = now;
    }
  }
  if ((dispMode === 'solid' || isHd(dispMode)) && state && (state.sim.active || state.interp !== 'IDLE' || state.paused)) {
    if ((isHd(dispMode) && stockHd.exact) || now - lastSolidFrameAt >= 33) {
      lastSolidFrameAt = now;
      syncSolid(false);
    }
  }
  requestAnimationFrame(toolFrame);
}
requestAnimationFrame(toolFrame);

function connect() {
  listen('/api/events', {
    state: (s) => { noLink = false; render(s); },
    lost: () => {
      noLink = true;
      setText('banner', 'NO LINK');
      $('banner').className = 'banner st-off';
      setText('hint', 'Reconnecting to the machine service…');
    },
  });
}
if (typeof window !== 'undefined') {
  window.dpApp = { showPreview, showPage, setDisplayMode, getSolidState, getState: () => state, viewer, stockHd };
}

let leaving = false;
let askedAt = -Infinity, askedText = '';
$('b-newui').onclick = async () => {
  if (editor.unapplied() && !editor.mayLeave()) return;
  // the second tap is for the text that was asked about, not for what was put right since
  const again = performance.now() - askedAt < 4000 && $('p2-text').value === askedText;
  if (prog2.unsaved() && !again && !(await prog2.put())) {
    if (prog2.unsaved()) {
      askedAt = performance.now();
      askedText = $('p2-text').value;
      if (!['prog2', 'tools', 'setup'].includes(page)) showPage('prog2');
      toast('What was typed on PROG 2 is not in the program: fix it, or tap again to leave without it', 'warn');
    }
    return;                                      // (given up: that can be read here)
  }
  leaving = true;
  location.href = 'next.html';
};
addEventListener('beforeunload', (e) => { if (!leaving && (prog2.unsaved() || editor.unapplied())) e.preventDefault(); });
// /#prog2 opens on that page
if (document.querySelector(`#modes .mode[data-page="${CSS.escape(location.hash.slice(1))}"]`)) showPage(location.hash.slice(1));

connect();
