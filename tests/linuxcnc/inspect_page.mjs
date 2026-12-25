// inspect_page.mjs - an operator who finds a piece that was clamped anew with the simulator's pretend probe, with the page's own buttons, against a running
// service (live_page.mjs): the box is that of next_inspect.js, which measures the finished part, too. probe_check.py starts it (its test "piece_page").
// node inspect_page.mjs WEBDIR PORT
import { open } from './live_page.mjs';
const { $, wait, until, press, hold, errors, get, base, state, main, checks, show, end } = await open();
const post = async (path, body) => (await get(`${base}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
const jog = async (line) => { const r = await post('mdi', { action: 'run', cmd: line }); if (!r.ok) throw new Error(`${line}: ${r.message}`); await wait(300); await until(line, () => state().interp === 'IDLE'); await wait(300); };
const box = () => checks().querySelector('.inspect'), s = () => state().inspect;
try {
  await until('the program', () => state() && state().prog_version && !main.disabled);
  await wait(500);
  const app = globalThis.nextApp, came = [];
  // a block, 4 x 2 x 1.5, its zero on top at the front left corner
  const piece = { min: [0, 0, -1.5], max: [4, 2, 0], exact: (_a, v) => v, solid: (x, y, z) => x >= 0 && y >= 0 && z >= -1.5 && x <= 4 && y <= 2 && z <= 0 };
  app.inspect.find(piece, { prefer: { X: 'left', Y: 'back' } }, (f) => came.push(f));
  app.showView('ready');
  await until('the box', box);
  if (!(s().stem > 0)) { const q = box().querySelector('input'); q.value = '1.2'; q.oninput({ target: q }); await press(/Keep it/, box); }
  await until('what it will touch', () => /It touches the top, the (left|back) and the (left|back)/.test(box().textContent));
  show(`${main.textContent} | ${box().querySelectorAll('p').map((p) => p.textContent).filter(Boolean).join(' ').slice(0, 420)}`);
  if (!/^Hold: the tip goes over it/.test(main.textContent)) throw new Error(main.textContent);
  let n = s().done ? s().done.n : 0;
  await hold(main);
  await until('the question', () => !$('ask').hidden || /straight up first/.test($('ask').textContent), 5000).catch(() => {});
  $('ask-yes').click();
  await until('it is over the place', () => s().done && s().done.n > n && !s().busy, 60000);
  if (!s().done.ok) throw new Error(s().done.text);
  await jog('G53 G0 Z-1');
  await until('it stands there', () => /^Hold to find it/.test(main.textContent) && !main.disabled);
  await press(/Put a pretend piece here/, box);
  n = s().done.n;
  await hold(main);
  await until('it measures', () => s().busy && main.textContent === 'Stop' && $('pill').textContent === 'Probing');
  await until('it is found', () => s().done && s().done.n > n && !s().busy, 120000);
  if (!s().done.ok) throw new Error(s().done.text);
  await wait(400);
  show(box().textContent.slice(0, 400));
  if (!/sits where it should|take the measured/.test(box().textContent)) throw new Error(box().textContent);
  await press(/Take the measured one|Go on/, box);
  await until('it is told', () => came.length === 1, 5000);
  await until('the list of Get ready again', () => !box() && /Stock|Zero/.test(checks().textContent), 5000);
  show(JSON.stringify(came[0].off));
} catch (e) { errors.push(e); }
end();
