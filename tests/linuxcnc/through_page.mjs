// through_page.mjs - the console's whole page against a running service, without a browser (page_here.mjs), and an operator who gets the open program ready, holds the button, puts every tool in and
// makes every turn, until it is done. through_check.py starts it.   node through_page.mjs WEBDIR PORT OUT.json
import fs from 'node:fs';
import { S, $, wait, until, errors, get, base } from './page_here.mjs';
const out = process.argv[4], told = { pressed: [], stops: [] };
let done = false;
Object.defineProperty(Object.getPrototypeOf(document.body), 'options', { get() { return this.querySelectorAll('option'); } });
try {
  await import(`${S}page/page.js`);
  const app = globalThis.nextApp, state = () => app.getState(), main = $('b-main'), text = (id) => ($(id).hidden ? '' : $(id).textContent.replace(/\s+/g, ' ').trim());
  const button = (t) => $('checks').querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled);
  const hold = async (b) => { b.fire('pointerdown'); await wait(750); b.fire('pointerup'); };
  await until('the program', () => state() && state().prog_version && main.textContent === 'Get ready to cut' && !main.disabled);
  await wait(500);
  main.click();
  await until('Get ready', () => /Stock/.test($('checks').textContent));
  const set = () => main.textContent === 'Hold to cut' && !main.disabled;
  for (let i = 0; i < 60 && !set(); i += 1) {
    const b = button(/^Cut anyway$/) || button(/^Use its length from the tool table$/) || button(/^Zero is already set$/) || main;
    told.pressed.push(b.textContent);
    if (!b.disabled) b.click();
    await wait(500);
    if (!$('ask').hidden) { told.pressed.push(`asked: ${text('msg')}`); $('ask-yes').click(); await wait(400); }
  }
  if (!set()) throw new Error(`it does not get ready: ${main.textContent} | ${text('msg')} | ${$('checks').textContent.slice(0, 1500)}`);
  told.planned = app.stage.line.total * 60;
  told.machine = state().machine || null;
  told.moves = Array.from(app.stage.line.at, (v) => +(v * 60).toFixed(4));
  told.time = text('tl-time');
  await hold(main);
  await until('it begins', () => state().interp !== 'IDLE' || state().tool_change || /can't go that far/.test(text('msg')), 15000);
  if (state().interp === 'IDLE' && !state().tool_change) { told.refused = text('msg'); throw new Error(`not started: ${told.refused}`); }
  // ---- to its end: whatever the button asks for is done
  const byHand = async () => {                    // the zero of a holding, found by hand: the tool is brought to a place where all of it is in the machine's travel, and is said to touch there
    const n = state().turns.next, segs = app.stage.stations[n] ? app.stage.stations[n].box : null, h = state().turns.holdings[n], post = (u, q) => get(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) }).then((r) => r.json());
    const mid = [0, 1].map((a) => [0, 2][a] - (segs ? (segs.min[a] + segs.max[a]) / 2 : 0)), long = Number(process.env.THROUGH_LENGTH || 0.6);
    told.zeroed = [...(told.zeroed || []), { n, wcs: h && h.wcs }];
    for (const text of ['G53 G0 Z3', `G53 G0 X${mid[0].toFixed(3)} Y${mid[1].toFixed(3)}`, `G53 G0 Z${(long - 0.5).toFixed(3)}`]) { const r = await post('/api/mdi', { action: 'run', cmd: text }); if (!r.ok) told.mdi = r.message; await wait(300); await until('the tool is there', () => state().interp === 'IDLE' && !(state().feed_rate > 0.01), 20000); await wait(200); }
    for (const a of ['X', 'Y', 'Z']) { const q = document.querySelector(`[data-zero-axis="${a}"]`); if (!q) throw new Error(`no zero for ${a}: ${$('checks').textContent.slice(0, 700)}`); q.click(); await wait(500); if (!$('ask').hidden) { $('ask-yes').click(); await wait(400); } }
    const r = await post('/api/mdi', { action: 'run', cmd: 'G53 G0 Z3' }); if (!r.ok) told.mdi = r.message; await wait(400);
  };
  let was = '', since = 0;
  for (let still = 0; ;) {
    const s = state(), t = main.textContent, live = s.interp !== 'IDLE' || s.paused || s.tool_change;
    if (/estop/i.test(s.task_state || '') || s.estop) throw new Error('E-stop');
    if (s.errors && s.errors.length && !told.errors) told.errors = s.errors;
    // (a tool that was measured in the middle ends the run there: the rest is started with the same button as the beginning)
    if (!live && !/ touches$|^Measure T/.test(t)) { still += 1; if (still <= 12) { await wait(60); continue; } if (t === 'Cut another' || main.disabled || told.stops.length > 400) break; }
    still = 0;
    // (nobody presses what has only just come up)
    if (t !== was) { was = t; since = Date.now(); }
    if (Date.now() - since < 500) { await wait(40); continue; }
    if (main.disabled || t === 'Stop' || t === 'One moment') { await wait(40); continue; }
    told.stops.push({ button: t, pill: text('pill'), msg: text('msg'), turn: text('turn'), tool: s.tool_change ? s.tool_change_number : null, line: s.ngc_line, pos: s.pos_work });
    if (/: hold$|^Hold to /.test(t)) await hold(main);
    else if (t === 'Find its zero') { main.click(); await until('Get ready, at the turn', () => $('main').dataset.view === 'ready' && state().interp === 'IDLE'); await wait(400); }
    else if (t === 'Take it as I set it') { await byHand(); await until('the zero is there to be taken', () => main.textContent === 'Take it as I set it' && !main.disabled, 15000); main.click(); }
    else if (!live && !/^Measure T| touches$/.test(t)) main.click();
    else if (/^Measure T/.test(t)) { const b = button(/^Use its length from the tool table$/); if (b) b.click(); else main.click(); } else { const b = button(/^Use its length from the tool table$/); if (!b) throw new Error(`what now: ${t} | ${text('msg')}`); b.click(); }
    await wait(350);
    if (told.stops.length > 400) throw new Error('it stops again and again');
  }
  await wait(600);
  told.end = { button: main.textContent, pill: text('pill'), msg: text('msg'), errors: state().errors || null, line: state().ngc_line };
  done = main.textContent === 'Cut another';
  if (!done) throw new Error(`it is not done: ${JSON.stringify(told.end)}`);
} catch (e) { errors.push(e); told.error = String(e && e.message).slice(0, 2500); }
told.page_errors = errors.slice(0, 5).map((e) => String(e && e.stack).slice(0, 800));
fs.writeFileSync(out, JSON.stringify(told));
for (const e of errors) console.log(`page error: ${e && e.stack}`);
process.exit(errors.length ? 1 : 0);
