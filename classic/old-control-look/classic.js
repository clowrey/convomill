// classic.js - Classic: the original control's way of working. The core on the service still runs that
// control's modes, soft keys and one-word-at-a-time events; this page sends its keys (/api/classic) and
// draws its screen. Keys that would act on the machine go through the console's own checks (classic.py).
// Jogging is jog.js and the start button cut_button.js, the same as in the other pages.
import { createStage } from '../../simulator/next_stage.js';
import { createJog } from '../../page/get-ready/jog.js';
import { createCutButton } from '../../page/run/cut_button.js';
import { listen } from '../../page/link.js';
import { startLogin } from '../../page/login.js';

const $ = (id) => document.getElementById(id);
startLogin({ at: $('top'), before: document.querySelector('.ui-switch') });        // who may only look. First: a password's letters are not keys of the control
const all = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const get = async (url) => (await fetch(url)).json();
async function post(url, body) {
  try { return await (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json(); }
  catch { return { ok: false, message: 'NO CONNECTION TO THE MACHINE SERVICE' }; }
}
let state = null;
let scr = null;
let program = null;
let tools = null;
let setup = null;
let limits = null;
let note = '';             // over the control's own message for a few seconds
let asking = null;
const mm = () => String((state && state.units) || '').toLowerCase().startsWith('mm');
const coord = (v) => (v < 0 ? '-' : '+') + Math.abs(Number(v) || 0).toFixed(mm() ? 3 : 4).padStart(8, '0');
const isLive = (s) => !s.sim.on && (s.interp !== 'IDLE' || s.paused || s.tool_change);
const isCutting = (s) => isLive(s) && !s.paused && !s.tool_change;

function say(text) { note = String(text || '').toUpperCase(); clearTimeout(say.tid); say.tid = setTimeout(() => { note = ''; draw(); }, 6000); draw(); }
function ask(message) {
  if (asking) asking(false);
  return new Promise((done) => { asking = (v) => { asking = null; done(v); draw(); }; asking.text = message; draw(); });
}
async function cmd(name, value) { const r = await post('/api/cmd', { cmd: name, value }); if (!r.ok && !r.need_confirm) say(r.message); return r; }

// ------------------------------------------------------------------ keys
let queue = Promise.resolve();
function press(key) {
  if (asking) { if (key === 'ENTER' || key === 'SOFT 1') asking(true); else if (key === 'CLEAR' || key === 'SOFT 7' || key === 'MODE SELECT') asking(false); return; }
  queue = queue.then(async () => {
    const r = await post('/api/classic', { key });
    if (r.screen) take(r.screen);
    if (r.need_confirm) { if (await ask(r.message)) await cmd('home', { confirm: true }); } else if (!r.ok && r.message) say(r.message);
    else if (note) { note = ''; draw(); }
  });
}
document.addEventListener('click', (e) => {
  const k = e.target.closest('[data-key]');
  if (k && !k.disabled) { press(k.dataset.key); return; }
  const g = e.target.closest('[data-go]');
  if (g) press('GO ' + g.dataset.go);
});
const KEYS = { Enter: 'ENTER', Backspace: 'CLEAR', Delete: 'CLEAR', Tab: 'NEXT EVENT', F8: 'EVENT TYPE', F9: 'FAULT/STATUS', ' ': 'INCR' };
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.id === 'b-main' || e.target.type === 'range') return;
  const jogging = scr && scr.mode === 'JOG';
  let key = KEYS[e.key];
  if (/^F[1-7]$/.test(e.key)) key = 'SOFT ' + e.key.slice(1);
  else if (e.key === 'Escape') key = jogging && $('jog-stop-btn').classList.contains('live') ? null : 'MODE SELECT';     // the first Esc stops the jog
  else if (/^Arrow/.test(e.key) && !jogging) key = /Left|Up/.test(e.key) ? 'SOFT LEFT' : 'SOFT RIGHT';
  else if (e.key.length === 1 && /[0-9a-z./-]/i.test(e.key)) key = e.key.toUpperCase();
  if (!key) return;
  e.preventDefault();
  press(key);
}, true);
{
  const b = (k, text = k) => `<button data-key="${k}">${text}</button>`;
  $('k-abc').innerHTML = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => b(c)).join('') + b('/') + b('INCR', 'SPACE');
  $('k-123').innerHTML = [...'789456123-0.'].map((c) => b(c)).join('');
  $('softs').innerHTML = [1, 2, 3, 4, 5, 6, 7].map((n) => b('SOFT ' + n, '')).join('');
}

// ------------------------------------------------------------------ screens
const T = (x) => `<span class="tag">${esc(x)}</span>`;
const P = (x, cls = '', attr = '') => `<p class="${cls}" ${attr}>${esc(x) || ' '}</p>`;
const pick = (on, x, key) => `<p ${key ? `data-key="${esc(key)}"` : ''}>${on ? `<b>${esc(x)}</b>` : ` ${esc(x)}`}</p>`;
const AX = ['X', 'Y', 'Z'];
const axes = (v, star = false) => AX.map((a, i) => P(`${a}${coord(v[i])}${star && state.homed[i] ? ' *' : ''}`)).join('');
const position = () => (scr.coord === 'WORK' ? (state.sim.on && state.sim.pos ? state.sim.pos : state.pos_work) : state.pos_mach);
const VIEW = () => (scr.coord === 'WORK' ? 'PROGRAM' : 'MACHINE');
const blocks = (rows) => {
  const from = Math.max(0, Math.min(scr.blocks.length - rows, scr.at - scr.first - Math.floor(rows / 3)));
  return scr.blocks.slice(from, from + rows).map((t, i) => P(t, scr.first + from + i === scr.at ? 'on' : 'g', `data-go="${scr.first + from + i}"`)).join('');
};
const part = () => T(`PART ID: ${scr.name}`);

const SCREENS = {
  MENU() {
    const item = ([k, text, off]) => `<p class="${off ? 'off' : ''}" data-key="${k}">${k}-${text}</p>`;
    const l = [['0', 'JOG'], ['1', 'AUTO'], ['2', 'SINGLE EVENT'], ['3', 'PROGRAM'], ['4', 'EDIT'], ['5', 'SET UP'], ['6', 'TOOL TABLES'], ['7', 'LEARN'], ['8', 'TRANSMIT/RECEIVE', 1]];
    const r = [['C', 'CATALOG'], ['D', 'DELETE PROGRAM'], ['G', 'GRAPHICS'], ['T', 'TERMINAL', 1]];
    return `<div class="head">${T('MODE SELECT')}${part()}</div><div class="cols big" style="grid-template-columns:1fr 1fr"><div>${l.map(item).join('')}</div><div>${r.map(item).join('')}</div></div>`;
  },
  JOG() {
    const u = limits && limits.ini_units === 'mm' ? 'MM' : 'INCH';
    const steps = (limits && limits.steps) || [];
    const menu = [['0', 'SLOW'], ['1', 'MEDIUM'], ['2', 'FAST'], ['3', 'RAPID'], ...steps.map((s, i) => [String(4 + i), `${Number(s).toFixed(u === 'MM' ? 3 : 4)} ${u}`]), ['9', 'ZERO SET'], ['H', 'HOME'], ['M', 'MACHINE ZERO'], ['R', 'REFERENCE ZERO']];
    const on = (k) => k === scr.step || (k === scr.rate && !scr.step) || (k === '9' && scr.zero) || (k === 'M' && scr.coord === 'MACH');
    const p = position();
    return `<div class="head">${T('JOG MODE')}<span>POS: ${VIEW()}</span></div><div class="cols" style="grid-template-columns:22ch 1fr 1fr"><div>${menu.map(([k, t]) => pick(on(k), `${k}-${t}`, k)).join('')}</div>
      <div class="big"><p>POSITION:</p>${axes(p, true)}</div><div class="big"><p>DISTANCE MOVED:</p>${axes(p.map((v, i) => v - scr.origin[i]))}</div></div>
      ${scr.zero ? '<p><b>ZERO SET: PRESS X, Y, Z, OR ENTER FOR X AND Y</b></p>' : ''}<p class="big">SPINDLE SPEED: ${String(state.spindle_rpm).padStart(4, '0')} RPM</p>`;
  },
  AUTO() {
    const s = state;
    const lines = (program && program.lines) || [];
    const at = s.line || 0;
    const from = Math.max(0, Math.min(lines.length - 16, at - 5));
    const cut = s.sim.active && program ? program.result.segments[s.sim.seg_idx] : null;
    const rpm = cut ? cut.rpm || 0 : s.spindle_rpm;
    const feed = (cut ? cut.feed_ipm || 0 : s.feed_rate) * (mm() ? 25.4 : 1);
    const tool = cut ? cut.tool : s.tool;
    const main = scr.big ? `<div class="big"><p>POSITION (${VIEW()}):</p>${axes(position(), true)}<p> </p><p>DIST TO GO:</p>${axes(s.dtg)}</div>`
      : `<div class="list">${lines.length ? lines.slice(from, from + 16).map((t, i) => P(t, from + i + 1 === at ? 'on' : '')).join('') : P('NO PART PROGRAM LOADED', 'g') + P('PRESS MODE SELECT, THEN C FOR CATALOG OR 3 FOR PROGRAM', 'g')}</div>`;
    return `<div class="head">${T(scr.mode === 'SINGLE' ? 'SINGLE EVENT' : 'AUTO MODE')}<b>N${at ? String(at).padStart(4, '0') : '    '}</b>${s.sim.on ? '<span>DRY RUN: NOTHING MOVES</span>' : ''}${T(`PART ID: ${((program && program.title) || '').replace(/\.\w+$/, '')}`)}</div>
      <div class="cols" style="grid-template-columns:1fr 21ch">${main}<div>${scr.big ? '' : `<p>POSITION:</p>${axes(position(), true)}<p> </p><p>DIST TO GO:</p>${axes(s.dtg)}`}</div></div>
      <div class="row g"><span>S${String(Math.round(rpm)).padStart(4, '0')}</span><span>F${feed.toFixed(mm() ? 1 : 3).padStart(8, '0')}</span><span>OVR ${s.feed_override}%</span><span>T${tool}</span><span>E${(s.wcs.match(/\d+(\.\d)?/) || [54])[0] - 53}</span><b>${esc(s.banner)}</b></div>`;
  },
  SINGLE() { return SCREENS.AUTO(); },
  PROGRAM() {
    const ev = scr.events.map(([id, text]) => pick(!scr.picker && id === scr.event, text, scr.picker ? id : '')).join('');
    const words = scr.picker ? `<p>${T('SELECT EVENT TYPE:')}</p><p> </p><p>PRESS ITS KEY, OR EVENT TYPE</p><p>TO KEEP ${esc(scr.title)}</p>`
      : `<p><b>${esc(scr.title)}</b></p>` + scr.words.map((w) => (['T', 'E'].includes(w.l) && scr.words.length === 1 ? P(`${w.val}${w.on || !w.val ? '_' : ''}`)
        : `<div class="word ${w.on ? 'on' : w.val ? '' : 'no'}" data-key="${w.l}"><span>${w.l}</span><span>${esc(w.val || '')}${w.on ? '_' : !w.val && w.def ? `<i>(${esc(w.def)})</i>` : ''}</span><i>${esc(w.text)}</i></div>`)).join('');
    return `<div class="head">${T('PROGRAM MODE')}<b>N${esc(scr.seq)}</b><span class="g">EVENT ${scr.at + 1} OF ${scr.count}</span>${part()}</div>
      <div class="cols" style="grid-template-columns:18ch 1.15fr 1fr"><div>${ev}</div><div>${words}</div><div class="list"><p class="g">PROGRAM:</p>${blocks(19)}</div></div>`;
  },
  EDIT() {
    const b = scr.buf;
    return `<div class="head">${T('EDIT MODE')}<b>N${esc(scr.seq)}</b>${part()}</div><p class="big">${esc(b.slice(0, scr.cur))}<span class="cursor">${esc(b[scr.cur] || ' ')}</span>${esc(b.slice(scr.cur + 1))}</p><div class="list">${blocks(18)}</div>`;
  },
  SETUP() {
    const s = setup || {};
    const l = limits ? limits.limits : null;
    const codes = (title, list) => `<p>${title}</p>` + list.map(([c, t, on, off]) => (off ? `<p class="off"> ${c}-${t}</p>` : pick(on, `${c}-${t}`))).join('');
    const o = (s.wcs_table || []).find((r) => r.active) || { x: 0, y: 0, z: 0, name: '' };
    return `<div class="head">${T('SET UP MODE')}<span>INPUT: <b>${esc(scr.buf) || ' '}</b></span>${part()}</div><div class="cols" style="grid-template-columns:1fr 1fr 1fr"><div>
      ${codes('INCH-METRIC:', [['SM0', 'INCH', s.units !== 'mm'], ['SM1', 'METRIC', s.units === 'mm']])}<p> </p>${codes('PROGRAM INPUT:', [['PI0', 'ALLOW', s.prog_inhibit === 'PI0'], ['PI1', 'INHIBIT', s.prog_inhibit === 'PI1']])}<p> </p>
      ${codes('TEST MODE:', (s.test_modes || []).map((t) => [t.code, t.label, t.code === s.test_mode, !t.available]))}</div>
      <div><p>PART OFFSET (${esc(o.name)}):</p>${P(` PX${coord(o.x)}`)}${P(` PY${coord(o.y)}`)}${P(` PZ${coord(o.z)}`)}<p> </p>${codes('FIXTURE OFFSET:', (s.wcs_table || []).map((r) => [r.e_code, r.name, r.active]))}</div>
      <div><p>TRAVEL LIMITS:</p>${l ? AX.map((a) => P(` ${a} ${l[a][0]} TO ${l[a][1]}`)).join('') : ''}<p> </p><p class="g">TYPE A CODE, THEN ENTER</p><p class="g">PX2.5 MAKES X 2.5 HERE</p></div></div>`;
  },
  TOOLS() {
    if (scr.view === 'MENU') return `<div class="head">${T('TOOL TABLES')}${part()}</div><div class="cols big"><div>${[['H', 'TOOL LENGTH'], ['D', 'CUTTER DIAMETER'], ['E', 'FIXTURE OFFSETS']].map(([k, t]) => `<p data-key="${k}">${k}-${t}</p>`).join('')}</div></div>`;
    if (scr.view === 'E') return `<div class="head">${T('FIXTURE OFFSETS')}${part()}</div><table>${((setup && setup.wcs_table) || []).map((r, i) => `<tr class="${i === scr.wcs ? 'on' : ''}" data-go="${i}"><td>${esc(r.e_code)}</td><td>${esc(r.name)}${r.active ? ' *' : ''}</td><td>X${coord(r.x)}</td><td>Y${coord(r.y)}</td><td>Z${coord(r.z)}</td></tr>`).join('')}</table>`;
    const list = (tools && tools.tools) || [];
    const from = Math.max(0, Math.min(list.length - 18, scr.cursor - 6));
    return `<div class="head">${T(scr.view === 'H' ? 'TOOL LENGTH' : 'CUTTER DIAMETER')}<span>TOOL: <b>${esc(scr.num) || ' '}</b></span><span class="g">IN SPINDLE T${state.tool}</span>${part()}</div><table>${list.slice(from, from + 18).map((t, i) => `<tr class="${from + i === scr.cursor ? 'on' : ''}" data-go="${from + i}"><td>${scr.view}${t.tool}</td><td>${coord(scr.view === 'H' ? t.z_offset : t.diameter)}</td><td style="text-align:left">${esc(t.comment.slice(0, 40))}</td></tr>`).join('')}</table>`;
  },
  LEARN() {
    return `<div class="head">${T('LEARN / MDI')}<span>POS: ${VIEW()}</span></div><div class="row big">${AX.map((a, i) => `<span>${a}${coord(position()[i])}</span>`).join('')}</div><p class="g">TYPE A LINE OF G-CODE OR AN EVENT, THEN ENTER. TEACH POS ADDS THIS POSITION TO THE PROGRAM.</p><p class="big"><b>${esc(scr.buf)}_</b></p><div class="list">${scr.history.slice().reverse().map((h) => P(h, 'g')).join('')}</div>`;
  },
  CATALOG() {
    const page = 80;
    const from = Math.floor(scr.cursor / page) * page;
    const pages = Math.max(1, Math.ceil(scr.files.length / page));
    const f = scr.files[scr.cursor];
    return `<div class="head">${T(scr.mode === 'DELETE' ? 'DELETE PROGRAM' : 'CATALOG MODE')}<span>PARTS: ${scr.files.length}</span><span>PAGE ${from / page + 1} OF ${pages}</span>${T(f ? `${f[0]}.${f[1]}`.toUpperCase().slice(0, 28) : '')}</div>
      <div class="cat">${scr.files.slice(from, from + page).map((x, i) => P(`${x[0].toUpperCase().slice(0, 12).padEnd(12)} ${String(x[2]).padStart(5, '0')}`, from + i === scr.cursor ? 'inv' : '', `data-go="${from + i}"`)).join('')}</div>${scr.confirm && f ? `<p><b>DELETE ${esc(f[0].toUpperCase())}? IT CAN BE PUT BACK FROM THE .DELETED FOLDER</b></p>` : ''}`;
  },
  DELETE() {
    if (!scr.events) return SCREENS.CATALOG();
    const [a, b, on] = scr.span;
    return `<div class="head">${T('DELETE EVENTS')}${part()}</div><div>${pick(on === 'F', `F ${a.padEnd(8)} FIRST N VALUE`, 'F')}${pick(on === 'L', `L ${b.padEnd(8)} LAST N VALUE`, 'L')}</div><div class="list">${blocks(17)}</div>`;
  },
  GRAPHICS() { return `<div class="head">${T('GRAPHICS')}<span>PLANE: ${esc(scr.view)}</span>${part()}</div>`; },
  FAULT() {
    const s = state;
    if (scr.view === 'STATUS') return `<div class="head">${T('STATUS')}</div>${P(`MACHINE: ${s.banner}`)}${P(`SPINDLE: ${s.spindle_dir} ${s.spindle_rpm} RPM, OVERRIDE ${s.spindle_override}%`)}${P(`OPTIONAL STOP: ${s.optional_stop ? 'ON' : 'OFF'}`)}${P(`BLOCK DELETE: ${s.block_delete ? 'ON' : 'OFF'}`)}`;
    return `<div class="head">${T('FAULTS')}</div><div class="list">${s.faults.length ? s.faults.slice().reverse().map((f) => P(f)).join('') : P('NO FAULTS')}</div>`;
  },
};
SCREENS.START = SCREENS.MENU;

function draw() {
  if (!scr || !state) return;
  const html = (SCREENS[scr.mode] || SCREENS.MENU)();
  const foot = asking ? `<p class="foot ask">${esc(asking.text.toUpperCase())}   ENTER = YES, CLEAR = NO</p>` : `<p class="foot">${esc(note || scr.notice)}</p>`;
  if (draw.last !== html + foot) { draw.last = html + foot; $('scr').innerHTML = html + foot; }
  const labels = asking ? ['YES', '', '', '', '', '', 'NO'] : scr.soft;
  all('#softs button').forEach((b, i) => { if (b.textContent !== labels[i]) b.textContent = labels[i]; b.disabled = !labels[i]; });
  const useful = scr.mode === 'PROGRAM' && scr.letters ? scr.letters : '';
  for (const b of all('#k-abc button')) b.classList.toggle('idle', !!useful && !useful.includes(b.dataset.key) && b.dataset.key.length === 1 && b.dataset.key !== '/');
}

// ------------------------------------------------------------------ what the screen needs besides the core
const jog = createJog({ toast: say, info: say, confirm: ask, getState: () => state, active: () => !$('jogkeys').hidden });
const stage = createStage($('view3d'));
let mode = '';
function take(next) {
  scr = next;
  if (scr.mode !== mode) {
    if (mode === 'JOG') jog.stopAll();
    if (mode === 'GRAPHICS') stage.view('iso');
    mode = scr.mode;
    $('jogkeys').hidden = mode !== 'JOG';
    $('keys').hidden = mode === 'JOG';
    document.body.classList.toggle('gfx', mode === 'GRAPHICS');
    if (mode === 'GRAPHICS') $('soft').before($('stage')); else $('c-right').prepend($('stage'));
    if (mode === 'JOG' || mode === 'SETUP') get('/api/jog').then((j) => { limits = j; jog.load(); draw(); });
    if (mode === 'SETUP' || mode === 'TOOLS') get('/api/setup').then((s) => { setup = s; draw(); });
    setTimeout(() => { stage.viewer.fit(); stage.viewer.redraw(); }, 0);
  }
  if (mode === 'GRAPHICS' && take.view !== scr.view) stage.view({ XY: 'top', XZ: 'front', YZ: 'side', ISO: 'iso' }[scr.view] || 'iso');
  take.view = mode === 'GRAPHICS' ? scr.view : '';
  if (mode === 'JOG') matchJog();
  if (mode === 'PROGRAM' || mode === 'EDIT') markEvent(); else if (!isLive(state || { sim: { on: true } })) stage.mark([]);
  if (['SETUP', 'TOOLS'].includes(mode) && take.version !== scr.version) get('/api/setup').then((s) => { setup = s; draw(); });
  take.version = scr.version;
  draw();
  cut.render();
}
// the pad jogs with the rate or step the screen shows
function matchJog() {
  const want = [scr.step ? all('#jog-steps button')[Number(scr.step) - 4] : document.querySelector('#jog-steps [data-inc="cont"]'), all('#jog-rates button')[Number(scr.rate) || 0]];
  if (!want[0] || !want[1]) { setTimeout(() => { if (mode === 'JOG') matchJog(); }, 150); return; }
  for (const b of want) if (!b.classList.contains('on')) b.click();
}
function markEvent() {
  if (!program || !program.is_dp || !scr.seq) return;
  const line = Object.keys(program.events || {}).find((l) => String(program.events[l].seq) === String(scr.seq));
  stage.mark(line ? (program.dp_to_ngc || {})[line] || [] : []);
}
let asked = 0;
async function refresh() {
  if (asked) { asked = 2; return; }
  asked = 1;
  try { take(await get('/api/classic')); } catch { /* the stream says when the service is back */ }
  setTimeout(() => { const again = asked === 2; asked = 0; if (again) refresh(); }, 80);
}

// ------------------------------------------------------------------ start, stop, state
let noLink = false;        // the service has not been heard of: only a stop is worth trying
const cut = createCutButton($('b-main'), {
  now() {
    const s = state;
    if (!s || !scr) return null;
    if (isCutting(s) || (s.sim.active && !s.sim.held)) return { kind: 'stop', text: 'MOTION STOP' };
    if (noLink) return { kind: 'tap', text: 'NO LINK', off: true };
    if (isLive(s)) return { kind: 'hold', text: s.tool_change ? `T${s.tool_change_number} IN: HOLD` : 'HOLD: CONTINUE' };
    const ready = ['AUTO', 'SINGLE'].includes(scr.mode) && program && program.title;
    if (s.sim.on) return { kind: 'tap', text: s.sim.held ? 'CONTINUE DRY RUN' : 'DRY RUN', act: () => cmd('sim_pause'), off: !ready };         // (it can only simulate)
    return { kind: 'hold', text: ready ? 'HOLD: CYCLE START' : 'START IN AUTO', off: !ready || !s.machine_on || s.estop || !s.all_homed };
  },
  start: () => cmd('cycle_start', isLive(state) ? { resume: true } : { prog_version: program && program.version }),
  stop: () => cmd('motion_stop'),
});
$('b-estop').onclick = () => cmd('estop');
{
  const r = $('o-feed');
  r.oninput = () => { r.hold = performance.now() + 700; $('o-feed-v').textContent = r.value + '%'; clearTimeout(r.tid); r.tid = setTimeout(() => cmd('feed', Number(r.value)), 120); };
}
let progKey = '';
let toolsVer = null;
let version = null;
let faults = -1;
function render(s) {
  state = s;
  if (s.classic_version !== version) { version = s.classic_version; refresh(); }
  if (faults >= 0 && s.fault_count > faults && s.faults.length) say(s.faults.at(-1));
  faults = s.fault_count;
  $('pill').textContent = s.banner;
  $('pill').className = 'pill ' + (s.estop ? 'bad' : !s.machine_on || !s.all_homed || s.paused ? 'amber' : 'ok');
  $('b-estop').classList.toggle('on', s.estop);
  const r = $('o-feed');
  r.disabled = s.sim.on;
  if (performance.now() > (r.hold || 0)) { r.value = s.feed_override; $('o-feed-v').textContent = s.feed_override + '%'; }
  stage.onState(s);
  jog.onState(s);
  const key = `${s.prog_version}:${s.tools_version}:${s.cad_version}`;
  if (key !== progKey) {
    progKey = key;
    const mine = key;
    get('/api/program').then((p) => { if (mine !== progKey) return; program = p; $('c-prog').textContent = p.file || p.title || ''; stage.setSource(p.result && p.result.segments.length ? p : null); if (scr) take(scr); }).catch(() => { progKey = ''; });
  }
  if (s.tools_version !== toolsVer) { toolsVer = s.tools_version; get('/api/tools').then((t) => { tools = t; draw(); }).catch(() => { toolsVer = null; }); }
  if (program && (s.sim.active || isLive(s)) && render.line !== s.line) { render.line = s.line; stage.mark(program.is_dp ? (program.dp_to_ngc || {})[s.line] || [] : [s.line]); }
  draw();
  cut.render();
}
listen('/api/events', {
  state: (s) => { noLink = false; render(s); },
  lost: () => { noLink = true; $('pill').className = 'pill bad'; $('pill').textContent = 'NO LINK'; cut.render(); },
});
get('/api/classic').then((s) => { if (s.mode === 'START') press('MODE SELECT'); });
window.classicApp = { press, stage, getState: () => state, getScreen: () => scr };
