// part.js - PART: the finished part as a build123d script (Python), typed or pasted here.
//
// RUN makes it in the browser (part_engine.js), never on the machine's service. The part is drawn in
// the 3D view, and COMPARE colours the cut stock by how it differs from it. mill.py adds what a shape
// can't say: units, threads, setups and how it is held. SAVE keeps the script with the program
// (NAME.cad.json). A program that starts on the machine stops the part's Python: they share the computer.
import { byOf } from '../../planner/speeds-and-feeds/machine_time.js';
import { createPartEngine, DOWNLOAD_MB } from './part_engine.js';
import { placePart } from '../../planner/part_geom.js';
import { cleanCam, planPart, stockIn, programHtml, writeProgram } from '../../planner/part_program.js';
import { materialOf } from '../../planner/part_cam.js';
import { sideWork, mainSetups } from '../../planner/sides/part_sides.js';
import { placesOf, allOf } from '../../planner/several-parts/part_copies.js';
import { asOne } from '../../planner/several-parts/part_nest.js';
import { cleanStop } from '../../planner/tight-sizes/part_tight.js';
import { askTill } from '../link.js';
import { levelsIn, libraryOf, freeNumbers, cleanJob, jobHere, jobNow } from '../../planner/tools/tool_levels.js';

const num = (v, d = 4) => String(+Number(v).toFixed(d));
/** cleanCam(), and the tools somebody named for this program, which go through all that is made of it */
const camOf = (c, ...more) => { const job = cleanJob(c && c.job), hold = cleanHold(c && c.hold); return { ...cleanCam(c, ...more), ...cleanStop(c), ...(job ? { job } : {}), ...(hold ? { hold } : {}) }; };
/** how somebody wants a whole part held (part_whole.js): {way, without: [faces]}, or null: as the planner thinks best */
export function cleanHold(h) {
  const way = h && /^(own|one|bolted|from [+-][XYZ])$/.test(h.way) ? h.way : '', without = [...new Set((h && Array.isArray(h.without) ? h.without : []).filter((f) => /^J?[+-][XYZ]$/.test(f)))];
  return way || without.length ? { ...(way ? { way } : {}), ...(without.length ? { without } : {}) } : null;
}

/** a script to start from: the program's stock block */
export function starter(units, box) {
  const d = units === 'mm' ? 2 : 4;
  const b = box || (units === 'mm' ? { min: [0, 0, -20], max: [100, 75, 0] } : { min: [0, 0, -0.75], max: [4, 3, 0] });
  const size = [0, 1, 2].map((i) => num(b.max[i] - b.min[i], d)).join(', ');
  const at = [b.min[0], b.min[1], b.max[2]].map((v) => num(v, d)).join(', ');
  return 'from build123d import *\nfrom mill import *\n\nunits("' + (units === 'mm' ? 'mm' : 'inch') + '")\n\n'
    + '# X0 Y0 Z0 here is the program\'s zero.\n# The block is the stock: change it to the finished part.\n'
    + 'part = Pos(' + at + ') * Box(' + size + ', align=(Align.MIN, Align.MIN, Align.MAX))\n\nsetup("top")\n';
}

/** lines to insert: [key, title, text]; sizes suit the units */
export function snippets(units) {
  const mm = units === 'mm';
  const v = (inch, met) => (mm ? met : inch);
  const top = 'align=(Align.CENTER, Align.CENTER, Align.MAX)';
  return [
    ['HOLE', 'A plain hole: radius, depth', 'part -= Pos(' + v('1, 1', '25, 25') + ', 0) * Cylinder(' + v('0.125, 0.5', '3, 12') + ', ' + top + ')'],
    ['TAPPED HOLE', 'The tap drill\'s hole, with its thread declared', 'part -= tapped_hole("' + v('1/4-20', 'M6x1') + '", at=[(' + v('1, 1', '25, 25') + ')], depth=' + v('0.5', '12') + ')'],
    ['REAMED HOLE', 'A hole with a fit, for a dowel or a pin: drilled under size, then reamed', 'part -= reamed_hole(' + v('0.2505', '6') + ', at=[(' + v('1, 1', '25, 25') + ')], depth=' + v('0.5', '12') + ')'],
    ['ENGRAVE', 'Letters of single lines in a flat face: the text, its middle, how high and how deep', 'engrave("PN 1042", at=(' + v('2, 1', '50, 25') + '), height=' + v('0.125', '3') + ', depth=' + v('0.005', '0.13') + ')'],
    ['SIGN', 'A text in the letters of a font, carved with a V tool: "Sans" or "Serif", its middle, how high, the depth at most', 'carve_text("ALOHA", at=(' + v('2, 1', '50, 25') + '), height=' + v('0.5', '12') + ', depth=' + v('0.06', '1.5') + ', font="Serif")'],
    ['CARVE', 'Flat shapes cut into a face with a V tool: a ring here, or letters of a font with Text("A8", 0.5); its middle, the depth at most', 'carve(Circle(' + v('0.5', '12') + ') - Circle(' + v('0.35', '8') + '), at=(' + v('2, 1', '50, 25') + '), depth=' + v('0.1', '2.5') + ')'],
    ['HOLE CIRCLE', 'Holes round a circle: radius, count', 'for p in PolarLocations(' + v('1.0', '25') + ', 6):\n    part -= Pos(' + v('2, 2', '50, 50') + ', 0) * p * Cylinder(' + v('0.125, 0.5', '3, 12') + ', ' + top + ')'],
    ['POCKET', 'A rectangle with round corners: X, Y, corner radius, depth', 'part -= Pos(' + v('2, 2', '50, 50') + ', 0) * extrude(RectangleRounded(' + v('1.5, 1, 0.25', '40, 25, 6') + '), -' + v('0.25', '6') + ')'],
    ['SLOT', 'A slot with round ends: length, width, depth', 'part -= Pos(' + v('2, 2', '50, 50') + ', 0) * extrude(SlotOverall(' + v('1.5, 0.375', '40, 10') + '), -' + v('0.25', '6') + ')'],
    ['CORNERS', 'Round the upright outside corners', 'part = fillet(part.edges().filter_by(Axis.Z), ' + v('0.25', '6') + ')'],
    ['CHAMFER', 'Break the top\'s edges', 'part = chamfer(part.faces().sort_by(Axis.Z)[-1].edges(), ' + v('0.02', '0.5') + ')'],
    ['SETUP', 'Another clamping: which face is up, and its zero', 'setup("bottom", face="-Z", origin="corner")'],
    ['VISE', 'How it is held in the setup above it', 'vise(jaws="Y", grip=' + v('0.25', '6') + ')'],
  ];
}

/** the threads, alike ones together: [{thread, count, depth, drill, method}] */
export function threadRows(threads) {
  const rows = new Map();
  for (const t of threads || []) {
    const k = [t.thread, t.depth, t.drill, t.method, t.face].join('|');
    if (rows.has(k)) rows.get(k).count += 1; else rows.set(k, { ...t, count: 1 });
  }
  return [...rows.values()];
}

/** what looks wrong between the part and the stock block it is cut from (program units), or '' */
export function boxNote(part, stock, units) {
  if (!part || !stock) return '';
  const e = units === 'mm' ? 0.05 : 0.002;
  if ([0, 1, 2].some((i) => part.max[i] <= stock.min[i] + e || part.min[i] >= stock.max[i] - e)) {
    return 'The part is not where the program cuts: check units() and the setup\'s origin.';
  }
  const over = ['X', 'Y', 'Z'].filter((_a, i) => part.min[i] < stock.min[i] - e || part.max[i] > stock.max[i] + e);
  return over.length ? 'The part reaches past the stock in ' + over.join(' and ') + '.' : '';
}

const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** ctx: {toast, info, onStatus([text, fraction] | null) while the part's Python loads, stockBox() -> bounds, onPart(placed|null, fresh), onShow('part'|'compare'), canCompare} */
export function createPart(ctx) {
  let tools = [];               // the tool table, in inches
  let toolsVer = null;
  let shopNow = null;           // /api/tools, as it was read last
  let cam = cleanCam();         // how to make the program (part_program.js)
  let savedCam = JSON.stringify(cam);
  let plan = null, stale = false, planned = '';          // stale: to be worked out when somebody looks at it; planned: its last HTML
  let maxRpm = 0;               // the machine's, 0: not known
  let spindle = null;           // and what its spindle can do: {hp, full, low}
  let machine = null;           // and how fast it moves: {rapid, accel}
  let sure = '';                // the file name a second tap may overwrite
  const $ = (id) => document.getElementById(id);
  const ta = $('part-text');
  const gutter = $('part-gutter');
  const side = $('part-side');
  const drafts = new Map();     // title -> text typed and not saved
  let title = null;             // the program the page is for
  let units = 'inch';
  let saved = '';
  let savedSetup = '';
  let setup = '';
  let res = null;               // the last part made
  let ranText = null;
  let error = null;             // {text, line}
  let placed = null;
  let placedAs = '';            // of how many, and where (cam.copies)
  let status = null;            // [text, fraction] while loading
  let busy = '';                // why RUN is off
  let working = false;
  let showing = 'part';
  let loading = null;
  let keeps = false;            // the service keeps every state of a part (part_history.py)
  let notes = [];               // what was said when the program was made from the part
  let cuts = null;              // its cuts and holes, as they were planned (part_make.js's list)
  let madeWith = {};            // {tool: [diameter, words]} when it was made
  let step = null;              // the STEP file kept with the program: {name, size, stamp, bytes once they are here}
  let dxf = null;               // or the flat drawing its script was written from: {name, size, stamp, kind: 'dxf' | 'svg'}
  let small = '';               // the mark of its small picture (small_pictures.py)
  let left = false;             // it is the second side of a piece whose first one leaves metal on

  let sheets = null;            // is a part that was just made to be looked at as sheet metal (next_sheet.js)
  const engine = createPartEngine({ onStatus: (t, f) => { status = t ? [t, f] : null; renderStatus(); if (ctx.onStatus) ctx.onStatus(status); }, onStart: () => { if (ctx.onPython) ctx.onPython(); }, sheets: (r) => (sheets ? sheets(r) : null) });
  const text = () => ta.value;
  // the 3D view, and so ctx.stockBox and placed, are in inches whatever the program's units are
  const view = () => (units === 'mm' ? 25.4 : 1);
  const starterText = () => {
    const b = ctx.stockBox(), k = view();
    return starter(units, b && { min: b.min.map((v) => v * k), max: b.max.map((v) => v * k) });
  };
  let mine = '';                // typed but not saved when the part was made anew
  let spec = null;              // the assistant's list of features, when the part is made from one
  let keptCam = '';
  let camKnown = false;         // its material for cutting was chosen and kept with it; else cam's is a guess, and is not kept
  let first = '';               // the starter as it was offered (the stock can change later)

  function changed() { return title != null && (saved ? text() !== saved || setup !== savedSetup || JSON.stringify(cam) !== savedCam : text() !== first); }

  // two changes in a row are two requests: an older answer that comes last does not count
  let asked = 0, newest = null;
  function load() { return (newest = loadNow(asked += 1)); }
  /** the first time: while the page opens eight of its parts want to know, and one question is enough for the program that is open now */
  let opening = null;
  function loadFirst() {
    const mine = opening ||= load().finally(() => { if (opening === mine) opening = null; });
    return mine;
  }
  async function loadNow(no) {
    const p = await askTill(async () => (await fetch('/api/part')).json(), (r) => !!r && typeof r.title === 'string', () => no === asked);
    if (no !== asked) return newest;
    spec = p.spec || null;
    small = p.small || '';
    // of another program, or of the same name made anew (in steel, say): they are read again
    const kept = JSON.stringify([p.title, p.cam, p.material, p.spindle, p.machine]), again = kept !== keptCam;
    keptCam = kept;
    if (again) {
      camKnown = !!(p.cam && p.cam.material);
      maxRpm = p.max_rpm;
      spindle = p.spindle || null;
      machine = p.machine || null;
      cam = camOf({ ...p.cam, ...(camKnown ? {} : { material: materialOf(p.material) }) }, String(p.title).replace(/\.[^.]*$/, ''), p.max_rpm, spindle, machine);
      savedCam = JSON.stringify(cam);
      sure = '';
    }
    const newStep = (p.step || {}).stamp !== (step || {}).stamp;
    if (newStep) step = p.step ? { ...p.step } : null;
    dxf = p.dxf ? { ...p.dxf, kind: 'dxf' } : p.svg ? { ...p.svg, kind: 'svg' } : null;
    notes = p.notes || [];
    keeps = !!p.keeps;
    cuts = p.cuts || null;
    madeWith = p.with || {};
    left = !!p.left;
    if (p.title !== title) {
      if (title != null && changed()) drafts.set(title, text());
      const same = res && p.script && p.script === ranText && !newStep;     // the program just made from this very part
      mine = '';
      title = p.title;
      units = p.units;
      saved = p.script;
      savedSetup = setup = p.setup;
      first = starterText();
      ta.value = drafts.get(title) ?? (saved || first);
      if (same) place(); else drop();
      gen += 1;
    } else if (p.script !== saved || newStep) {
      // the same name with another part: the assistant made it anew. What was typed meanwhile is kept, but isn't it
      if (changed() && text().trim()) { mine = text(); ctx.toast('The part was made anew. Your own changes to its Python are kept: MY CHANGES brings them back'); }
      units = p.units;
      saved = p.script;
      savedSetup = setup = p.setup;
      first = starterText();
      ta.value = saved || first;
      if (p.script !== ranText || newStep) { drop(); gen += 1; }
    } else if (p.units !== units) {
      units = p.units;
      if (!saved && text() === first) ta.value = first = starterText();
      place();
    }
    if (placed && placedAs !== placeKey()) place();         // the same part, more or fewer of them
    render();
  }
  // the loaded program changed: this page's part is for another one now
  function onProgram(newTitle) {
    if (title == null) { opening = null; return; }
    if (newTitle === title) {      // its stock block may only be known now
      if (!saved && text() === first && first !== starterText()) ta.value = first = starterText();
      replan();
      render();
    }
    loading = load().catch(() => {});
  }
  function drop() {
    res = null;
    ranText = null;
    error = null;
    if (placed) { placed = null; ctx.onPart(null); }
  }

  /** a program for the whole part may begin with a side that the part's own Python says nothing of */
  const wholeFirst = () => { const h = cuts && cuts.whole && cuts.whole.holdings && cuts.whole.holdings[0]; return h && !(res && res.setups.some((s) => s.name === h.setup && s.face === h.face)) ? (firstOf && firstOf.name === h.setup && firstOf.face === h.face ? firstOf : (firstOf = { name: h.setup, face: h.face, origin: h.origin })) : null; };
  let firstOf = null;
  const placeKey = () => JSON.stringify([cam.copies, cam.nest, wholeFirst()]);
  function setupNow() {
    const all = (res && res.setups) || [], begun = setup === savedSetup ? wholeFirst() : null;
    if (begun) return begun;
    return all.find((s) => s.name === setup) || all[0];
  }
  function place(fresh = false) {
    if (res && res.laid) res = asOne(res.laid.of, cam.nest);                // a plate with different parts: as they lie now
    placed = res ? (res.laid ? { ...res.laid.placed } : placePart(res, setupNow(), 'inch')) : null;
    // from a side the cuts of the other programs show too: they are not this one's
    if (placed && setupNow() !== wholeFirst() && !mainSetups(res.setups).includes(setupNow())) { const [r, s] = [res, setupNow()]; let work = null; placed.side = () => (work ||= sideWork(r, s)); }
    placedAs = placeKey();
    if (placed && cam.copies && setupNow() === (wholeFirst() || res.setups.find((s) => s.name === savedSetup) || res.setups[0])) placed.copies = placesOf(cam.copies);
    planned = '';
    replan();
    ctx.onPart(placed, fresh);
  }
  function replan() {
    plan = null;
    stale = !!placed && !res.laid;
  }
  /** the plan, worked out when the page shows it: for a part with many round faces that takes seconds */
  function planNow() {
    if (!stale || !placed) return;
    stale = false;
    try {
      // the program's block is where the program's own setup has it: for another setup it is turned with the part
      const own = res.setups.find((s) => s.name === savedSetup) || res.setups[0], block = ctx.workpiece();
      // (a second side whose first one leaves metal: that stands in its way)
      const piece = !ctx.piece ? null : setupNow() !== own ? own === res.setups[0] && ctx.piece('own') : left && ctx.piece('first');
      plan = planPart(res, setupNow(), placed.bounds, tools, cam, block && setupNow() !== own ? stockIn(res, own, setupNow(), block) : block, undefined, piece);
      if (left && setupNow() === own && !piece) plan.errors.push('The first side of this piece leaves metal on, and where it stands is not known here. The new page knows it once the first side is loaded');
    } catch (e) {
      console.error(e);
      ctx.toast('The holes could not be planned: ' + e.message);
    }
  }
  async function loadTools(always = true) {
    const t = await (await fetch('/api/tools')).json();
    if (!always && shopNow && t.version === shopNow.version) return;
    shopNow = t;
    const k = t.units === 'mm' ? 1 / 25.4 : 1;
    const out = new Set(t.out || []), level = levelsIn(t);         // this shop has not got them
    tools = t.tools.filter((q) => !out.has(q.tool)).map((q) => ({ ...q, diameter: q.diameter * k, profile: { ...q.profile, ...Object.fromEntries(['tip_dia', 'corner_radius', 'head_height', 'neck_dia'].map((w) => [w, (q.profile[w] || 0) * k])) }, edge: t.mills || '', level: level(q.tool) }));
    // (its top speed too: typed after the program was opened it was not planned with, and "make it again" made the same program)
    maxRpm = Number(t.max_rpm) || 0;
    spindle = t.spindle || null;
    machine = t.machine || null;
    cam = camOf(cam, '', maxRpm, spindle, machine);
    replan();
    if (title != null) renderSide();
  }

  // the engine makes one part at a time: whoever comes second waits
  let turn = Promise.resolve();
  function inTurn(fn) {
    const mine = turn.then(fn, fn);
    turn = mine.catch(() => {});
    return mine;
  }
  async function stepBytes() {
    const want = step;
    if (want && !want.bytes) {
      const r = await fetch('/api/part/step');
      if (!r.ok) throw new Error('The STEP file of this program is missing');
      want.bytes = await r.arrayBuffer();
    }
    return want ? want.bytes : null;
  }
  let current = null;           // the run under way
  let gen = 0;                  // counts the scripts loaded: a run for one before is dropped
  function run() {
    if (working) { engine.stop(); return Promise.resolve(false); }
    return (current = make1());
  }
  async function make1() {
    if (busy) { ctx.toast(busy); return false; }
    if (title == null) await load();
    const code = text();
    const of = gen;
    working = true;
    error = null;
    render();
    try {
      const bytes = await stepBytes();
      const r = await inTurn(() => (gen === of ? engine.run(code, bytes) : { error: 'Another part is loaded' }));
      if (gen !== of) { working = false; status = null; render(); return false; }   // another part is loaded by now
      ranText = code;
      if (r.error) {
        error = { text: r.error, line: r.line, out: r.out };
      } else {
        const fresh = !res;
        res = r.nest ? asOne(r, cam.nest) : r;
        place(fresh);
      }
    } catch (e) {
      if (gen === of) error = { text: e.message };
    }
    working = false;
    status = null;
    render();
    return !error;
  }

  async function save() {
    if (title == null) return;
    const script = text();
    const { material, ...rest } = cam;
    const out = await post({ title, script, setup, cam: camKnown ? cam : rest });
    if (!out.ok) { ctx.toast(out.message || 'Not saved'); return; }
    saved = out.part.script;
    small = out.part.small || '';
    savedSetup = setup;
    savedCam = JSON.stringify(cam);
    drafts.delete(title);
    spec = out.part.spec || null;
    keptCam = JSON.stringify([out.part.title, out.part.cam, out.part.material]);
    ctx.info(out.message);
    render();
    if (ctx.onSaved) ctx.onSaved();
  }

  async function post(body) {
    const r = await fetch('/api/part', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.json();
  }
  /** write the program for the part's holes and threads, and load it */
  async function make() {
    if (ctx.waits && ctx.waits()) return;
    planNow();
    if (!plan || plan.errors.length || busy || working) return;
    if (text() !== ranText) { ctx.toast('The script changed since RUN: run it again first'); return; }
    let program;
    try {
      program = writeProgram(plan, res, setupNow(), cam);
    } catch (e) {
      ctx.toast('No program: ' + e.message);
      return;
    }
    const k = res.units === 'mm' ? 25.4 : 1;
    const file = cam.name + '.' + cam.out;
    const out = await post({ title, script: ranText, setup: setupNow().name, cam: { ...cam, copies: plan.copies || null }, make: { name: cam.name, kind: cam.out, text: program, units: res.units,
      stock: { min: plan.stock.min.map((v) => v * k), max: plan.stock.max.map((v) => v * k) }, overwrite: sure === file } });
    sure = out.exists ? file : '';
    if (!out.ok) { ctx.toast(out.exists ? out.message + ': tap again to replace it' : out.message || 'No program was made'); renderSide(); return; }
    ctx.info(out.message);
    await (loading = load());
    show('compare');
  }

  // ---------------------------------------------------------------- drawing the page
  const line = () => ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
  function renderGutter() {
    const n = ta.value.split('\n').length;
    let html = '';
    for (let k = 1; k <= n; k++) html += '<div class="' + (error && error.line === k && text() === ranText ? 'error' : '') + '">' + k + '</div>';
    gutter.innerHTML = html + '<div class="pad"></div>';
    gutter.scrollTop = ta.scrollTop;
  }
  function renderCur() {
    $('part-curline').style.top = (line() * 26 + 6 - ta.scrollTop) + 'px';
    $('part-pos').textContent = 'LINE ' + (line() + 1) + ' of ' + ta.value.split('\n').length;
  }
  function renderBar() {
    $('part-name').textContent = title || '—';
    const stale = !!res && text() !== ranText;
    const v = $('part-valid');
    v.textContent = error ? 'ERROR' : res ? (stale ? 'CHANGED SINCE RUN' : 'MADE') : '';
    v.className = 'pill ' + (error ? 'bad' : stale ? 'amber' : 'ok');
    v.hidden = !v.textContent;
    $('part-dirty').hidden = !changed();
    let back = $('part-dirty').nextElementSibling;
    if (!back || !back.classList.contains('part-mine')) {
      back = document.createElement('button');
      back.className = 'part-mine';
      back.textContent = 'MY CHANGES';
      back.onclick = () => { ta.value = mine; mine = ''; render(); };
      $('part-dirty').after(back);
    }
    back.hidden = !mine;
    const b = $('part-run');
    b.textContent = working ? 'STOP' : 'RUN';
    b.classList.toggle('danger', working);
    b.disabled = !working && !!busy;
    b.title = busy || (working ? 'Stop making the part' : 'Make the part (Ctrl+Enter)');
    $('part-save').disabled = title == null;
  }
  function renderStatus() {
    const s = $('part-status');
    if (!s) return;
    const f = status && status[1];
    s.hidden = !working;
    s.innerHTML = '<b>' + esc(status ? status[0] : 'Making the part') + '</b>'
      + (status && status[0] !== 'Starting the part builder' ? '<progress max="1" value="' + (f || 0) + '"></progress>' : '')
      + (status ? '<span class="dim">The first RUN downloads ' + DOWNLOAD_MB + ' MB and keeps it in this browser.</span>' : '');
  }
  let later = 0;
  function renderSide() {
    const d = units === 'mm' ? 3 : 4;
    const u = units === 'mm' ? ' mm' : ' in';
    let h = '<div id="part-status" class="part-status" hidden></div>';
    if (error) {
      h += '<button class="part-err" data-line="' + (error.line || '') + '">' + (error.line ? '<b>LINE ' + error.line + '</b> ' : '') + esc(error.text) + '</button>';
    }
    if (placed) {
      const b = { min: placed.bounds.min.map((v) => v * view()), max: placed.bounds.max.map((v) => v * view()) };
      const note = boxNote(placed.copies ? allOf(placed, placed.copies.slice(0, 1)).bounds : placed.bounds, ctx.stockBox(), 'inch');
      if (note) h += '<div class="ed-msg warn">' + esc(note) + '</div>';
      h += '<div class="seg part-show"><button data-show="part" class="' + (showing === 'part' ? 'on' : '') + '" title="The finished part">PART</button>'
        + '<button data-show="compare" class="' + (showing === 'compare' ? 'on' : '') + '"' + (ctx.canCompare ? '' : ' disabled title="Needs SOLID HD, which this display has not got"')
        + ' title="The cut stock, coloured where it differs from the part">COMPARE</button></div>';
      h += '<table class="part-facts">' + ['X', 'Y', 'Z'].map((a, i) => '<tr><th>' + a + '</th><td>' + num(b.max[i] - b.min[i], d) + u + '</td><td class="dim">' + num(b.min[i], d) + ' to ' + num(b.max[i], d) + '</td></tr>').join('') + '</table>';
      const all = res.setups;
      h += '<div class="part-h">SETUP</div>' + (all.length > 1
        ? '<div class="seg part-setups">' + all.map((s) => '<button data-setup="' + esc(s.name) + '" class="' + (s === setupNow() ? 'on' : '') + '" title="This program cuts the ' + esc(s.name) + ' setup">' + esc(s.name.toUpperCase()) + '</button>').join('') + '</div>' : '')
        + '<div class="part-line">' + esc(setupNow().name) + ': ' + esc(setupNow().face) + ' up, zero at ' + esc(Array.isArray(setupNow().origin) ? setupNow().origin.map((v) => num(v, d)).join(', ')
          : { model: 'the model\'s own zero', corner: 'the left front top corner', center: 'the middle of the top' }[setupNow().origin]) + '</div>'
        + res.holding.filter((x) => x.setup === setupNow().name && !x.moved).map((x) => '<div class="part-line">' + (x.kind === 'vise' ? 'vise: jaws close in ' + esc(x.jaws) + ', grip ' + num(x.grip, d) : 'clamp at ' + x.at.map((v) => num(v, d)).join(', ')) + '</div>').join('');
      const th = threadRows(res.threads);
      const own = res.units === 'mm' ? 3 : 4;
      h += '<div class="part-h">THREADS</div>' + (th.length ? th.map((t) => '<div class="part-line"><b>' + t.count + '× ' + esc(t.thread) + '</b> ' + (t.depth == null ? 'through' : num(t.depth, own) + ' deep')
        + ', drill ' + num(t.drill, own) + (t.method ? ', ' + esc(t.method.replace('_', ' ')) : '') + '</div>').join('') : '<div class="part-line dim">none declared</div>');
      const fits = threadRows((res.reams || []).map((t) => ({ ...t, thread: t.name, drill: t.dia })));
      if (fits.length) h += '<div class="part-h">REAMED</div>' + fits.map((t) => '<div class="part-line"><b>' + t.count + '× ' + num(t.dia, own) + '</b> ' + (t.depth == null ? 'through' : num(t.depth, own) + ' deep') + '</div>').join('');
      if ((res.engravings || []).length) h += '<div class="part-h">ENGRAVED</div>' + res.engravings.map((e) => '<div class="part-line"><b>' + esc(e.text) + '</b> ' + (e.height ? num(e.height, own) + ' high, ' : '') + (e.kind === 'carve' ? 'carved, up to ' : '') + num(e.depth, own) + ' deep' + (e.face === '+Z' ? '' : ', on ' + esc(e.face)) + '</div>').join('');
      for (const n of res.notes) h += '<div class="ed-msg note">' + esc(n) + '</div>';
      if (stale && side.offsetParent) {
        // first the words, then the work, when it is much
        if (res.tris.length < 60000) planNow();
        else { h += '<div class="part-line dim">Working out the cuts</div>' + (planned || '<div class="part-h">PROGRAM</div>'); clearTimeout(later); later = setTimeout(() => { if (stale && side.offsetParent) { planNow(); renderSide(); } }, 60); }
      }
      if (plan) h += planned = programHtml(plan, cam, res.units === 'mm', busy, sure === cam.name + '.' + cam.out);
    } else if (!error && !working) {
      h += '<div class="part-intro">The finished part, in Python (<b>build123d</b>). Paste a script or type one, then RUN: it is made in this browser and drawn in the 3D view. COMPARE then colours what the program cuts too deep or leaves on.</div>';
    }
    const out = (error && error.out) || (res && res.out);
    if (out) h += '<div class="part-h">PRINTED</div><pre class="part-out">' + esc(out) + '</pre>';
    h += '<div class="part-h">INSERT</div><div class="part-snips">' + snippets(units).map((s, i) => '<button data-snip="' + i + '" title="' + esc(s[1]) + '">' + s[0] + '</button>').join('') + '</div>';
    // a field in use stays in use when the section is drawn again
    const now = side.contains(document.activeElement) ? [...document.activeElement.attributes].find((a) => a.name.startsWith('data-cam')) : null;
    side.innerHTML = h;
    if (now) { const f = side.querySelector('[' + now.name + '="' + CSS.escape(now.value) + '"]'); if (f) f.focus(); }
    renderStatus();
  }
  function render() {
    $('part-note').hidden = !busy;
    $('part-note').textContent = busy;
    renderGutter();
    renderCur();
    renderBar();
    renderSide();
  }

  // ---------------------------------------------------------------- typing
  function insert(a, b, t) {
    ta.focus();
    ta.setSelectionRange(a, b);
    if (!(document.execCommand && document.execCommand('insertText', false, t))) ta.setRangeText(t, a, b, 'end');
    onEdit();
  }
  function onEdit() { renderGutter(); renderCur(); renderBar(); }
  ta.addEventListener('input', onEdit);
  ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; renderCur(); });
  document.addEventListener('selectionchange', () => { if (document.activeElement === ta) renderCur(); });
  ta.addEventListener('keydown', (ev) => {
    const ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && ev.key === 'Enter') { ev.preventDefault(); if (!working) run(); return; }
    if (ctrl && ev.key === 's') { ev.preventDefault(); save(); return; }
    if (ctrl || ev.altKey) return;
    const [a, b] = [ta.selectionStart, ta.selectionEnd];
    const from = ta.value.lastIndexOf('\n', a - 1) + 1;
    if (ev.key === 'Tab' && !ev.shiftKey && a === b) {
      ev.preventDefault();
      insert(a, b, ' '.repeat(4 - ((a - from) % 4)));
    } else if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      const head = ta.value.slice(from, a);
      insert(a, b, '\n' + head.match(/^ */)[0] + (/:\s*(#.*)?$/.test(head) ? '    ' : ''));
    }
  });
  gutter.addEventListener('click', (ev) => {
    const i = [...gutter.children].indexOf(ev.target);
    if (i >= 0) goLine(i + 1);
  });
  function goLine(n) {
    const ls = ta.value.split('\n');
    const a = ls.slice(0, n - 1).reduce((s, l) => s + l.length + 1, 0);
    ta.focus();
    ta.setSelectionRange(a, a + (ls[n - 1] || '').length);
    ta.scrollTop = Math.max(0, (n - 6) * 26);
  }
  side.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.line) goLine(Number(b.dataset.line));
    else if (b.dataset.show) show(b.dataset.show);
    else if (b.dataset.setup != null) { setup = b.dataset.setup; place(); render(); }
    else if (b.id === 'cam-make') make();
    else if (b.dataset.cam) {
      const [f, v] = b.dataset.cam.split(':');
      setCam({ [f]: v || !cam[f] });
    } else if (b.dataset.camskip) setOver(b.dataset.camskip, { skip: !(cam.over[b.dataset.camskip] || {}).skip });
    else if (b.dataset.snip) {
      const s = snippets(units)[Number(b.dataset.snip)][2];
      const at = ta.value.indexOf('\n', ta.selectionStart);     // a line of its own below the cursor's
      const end = at < 0 ? ta.value.length : at;
      const empty = !ta.value.slice(ta.value.lastIndexOf('\n', end - 1) + 1, end).trim();
      insert(end, end, (empty ? '' : '\n') + s);
    }
  });
  function setCam(c) {
    if (c.material) camKnown = true;
    cam = camOf({ ...cam, ...c }, '', maxRpm, spindle, machine);
    sure = '';
    replan();
    renderBar();
    renderSide();
  }
  function setOver(key, o) {
    const c = plan && plan.cuts.find((q) => q.key === key);
    if ((o.rpm || o.feed) && c && c.tool) o = { ...o, by: byOf(c.tool, cam.material) };
    setCam({ over: { ...cam.over, [key]: { ...cam.over[key], ...o } } });
  }
  side.addEventListener('change', (ev) => {
    const d = ev.target.dataset;
    const v = ev.target.value.trim();
    const k = res && res.units === 'mm' ? 25.4 : 1;
    if (d.camf === 'name' && !/^[A-Za-z0-9_-]{1,40}$/.test(v)) { ctx.toast('Program names use letters, 0-9, - and _ (40 max)'); renderSide(); }
    else if (d.camf) setCam({ [d.camf]: v });
    // another tool brings its own speed and feed; an emptied field goes back to the suggested one
    else if (d.camtool) setOver(d.camtool, { tool: Number(v), rpm: 0, feed: 0 });
    else if (d.camrpm) setOver(d.camrpm, { rpm: Number(v) });
    else if (d.camfeed) setOver(d.camfeed, { feed: Number(v) / k });
  });
  function show(what) {
    showing = what;
    ctx.onShow(what);
    renderSide();
  }
  $('part-run').onclick = run;
  $('part-save').onclick = save;

  return {
    load,
    run,
    warm: (sure) => engine.warm(sure),
    rest: () => engine.rest(),
    /** f(part) -> a promise of the text of sheet_metal.py, or null: asked for each part that is made. sheetOf(): what that said, or null: not known */
    set sheets(f) { sheets = f; },
    sheetOf: (r, source) => engine.sheetOf(r, source),
    /** Python was here once, whether it still is or has given its memory back */
    get used() { return engine.used; },
    /** Python makes a part, or is on its way */
    get building() { return working || engine.running; },
    onProgram,
    get placed() { return placed; },
    /** the STEP file kept with the program: {name, size}, or null */
    get step() { return step; },
    /** the DXF or SVG file its script was written from, the same way */
    get dxf() { return dxf; },
    get notes() { return notes; },
    get keeps() { return keeps; },
    get cuts() { return cuts; },
    /** of a program for the whole part: its holdings, the ways to hold it, what its check says (keptWhole() in part_whole_text.js); null for any other */
    get whole() { return (cuts && cuts.whole && Array.isArray(cuts.whole.holdings) && cuts.whole.holdings.length && cuts.whole) || null; },
    /** what the program's tools were when it was made: {number: [diameter in inches, words]} */
    get with() { return madeWith; },
    get tools() { return tools; },
    /** all that a program is planned with, as it is in this moment (somebody else may have taken a number): for makeProgram(). job: the tools named for it */
    async shop(job = null) {
      await loadTools(false);
      // (one that was named by its id may have got a number since, also when the library is empty now)
      const some = ((cleanJob(job) || {}).first || []).some((q) => typeof q === 'string'), all = await libraryOf(shopNow, undefined, some), lib = all && all.tools.length ? all : null, wanted = jobHere(jobNow(job, (all || {}).taken), new Set([...tools.map((q) => q.tool), ...(lib ? lib.tools.map(([id]) => id) : [])]));
      return { tools, maxRpm, spindle, machine, free: freeNumbers(shopNow), ...((shopNow.machine || {}).vise ? { vise: shopNow.machine.vise } : {}), ...(lib ? { library: { ...lib, edge: shopNow.mills || '' } } : {}), job: wanted || undefined };
    },
    get maxRpm() { return maxRpm; },
    get spindle() { return spindle; },
    get machine() { return machine; },
    get title() { return title; },
    get script() { return saved; },
    get setup() { return savedSetup; },
    /** the tool table was changed: it is read before anything is planned with it */
    newTools: () => loadTools(),
    get cam() { return cam; },
    /** what a script makes of a STEP file, without touching the program's own part */
    async apart(code, bytes, still = () => true) {
      return inTurn(() => {
        if (busy) throw new Error(busy);
        return still() ? engine.run(code, bytes) : { error: 'Another drawing came' };
      });
    },
    /** the part that was made (the engine's answer), or null */
    get made() { return res; },
    /** what the small picture is drawn from: {v: its mark, made, setup}, or null: what was made is not (or not yet) the part that is kept with the program */
    get small() { return res && small && ranText === saved && !(res.laid && JSON.stringify(cam) !== savedCam) ? { v: small, made: res, setup: savedSetup } : null; },
    get setupNow() { return res ? setupNow() : null; },
    get spec() { return spec; },
    get camKnown() { return camKnown; },
    /** the setup the program is for, whichever is looked at, and the part's bounds in it (inches); null: not made yet */
    get own() {
      const at = res && (wholeFirst() || res.setups.find((s) => s.name === savedSetup) || res.setups[0]);
      return at ? { setup: at.name, bounds: placePart(res, at, 'inch').bounds } : null;
    },
    /** that setup's name, without the bounds, which take a while to find */
    get ownSetup() { return res ? (res.setups.find((s) => s.name === savedSetup) || res.setups[0]).name : ''; },
    /** resolves when the loaded program's part is known */
    async known() { if (loading) await loading; if (title == null) await loadFirst(); },
    /** why the last run made no part: {text, line}, or null */
    get error() { return error; },
    /** the plan rests on something that is known only now */
    again() { replan(); if (title != null) renderSide(); },
    get showing() { return showing; },
    set showing(v) { showing = v; if (title != null) renderSide(); },
    /** make the saved part if there is one and it isn't made yet; false: there is no part */
    async ensure() {
      for (;;) {
        if (loading) await loading;
        if (title == null) await loadFirst();
        // a run under way is the part of the program before, or another caller's: run() again would stop it
        if (working) { await current; continue; }
        if (placed) return true;
        if (!saved && !changed()) return false;
        const of = gen, ok = await run();
        if (gen === of) return ok;
      }
    },
    onState(s) {
      if (s.tools_version !== toolsVer) { toolsVer = s.tools_version; loadTools().catch(() => {}); }
      const why = s.interp !== 'IDLE' || s.paused ? 'A program is running: the part can be made when it ends' : '';
      if (why === busy) return;
      if (busy && !why) error = null;             // the run that stopped it is over
      busy = why;
      if (busy && engine.loaded) engine.stop('A program started, so the part was not made');
      if (title != null) render();
    },
  };
}
