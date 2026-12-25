// setter_page.mjs - an operator who measures tools on the simulator's pretend setter with the page's own buttons, against a running service
// (live_page.mjs). setter_check.py starts it (its test "page").   node setter_page.mjs WEBDIR PORT
import { open } from './live_page.mjs';
const { $, wait, until, button, press, hold, errors, get, base, state, main, checks, said, show, end } = await open();
const post = async (body) => (await get(`${base}/api/${body.cmd ? 'mdi' : 'setup'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body.cmd ? { action: 'run', cmd: body.cmd } : body) })).json();
/** by hand: the nose goes there. The page has a pad for it; a line typed in is the same to the machine */
const jog = async (line) => { const r = await post({ cmd: line }); if (!r.ok) throw new Error(`${line}: ${r.message}`); await wait(300); await until(line, () => state().interp === 'IDLE'); await wait(300); };
const box = () => checks().querySelector('div.setter'), about = () => checks().querySelector('details.setter'), s = () => state().setter;
const fill = (label, value) => { const row = about().querySelectorAll('label').find((q) => q.textContent.includes(label)), q = row.querySelector('input'); q.value = value; q.oninput({ target: q }); };
const measured = async (n) => { await until(`T${n} is measured`, () => state().lengths.known.includes(n) && !s().busy, 150000); await wait(300); };
/** hold the dock's button until the tool is measured, as the page says what comes: up, across, jogged near, down */
async function follow(n, near) {
  for (let i = 0; i < 4; i += 1) {
    const way = await until('the way', () => s().tools[n] && !s().busy && s().tools[n].next), before = s().done ? s().done.n : 0;
    if (way === 'down' && near !== undefined) await jog(`G53 G0 Z${near.toFixed(4)}`);
    await until('the button', () => !main.disabled && /^Hold/.test(main.textContent));
    show(`${main.textContent} | ${box() ? box().querySelectorAll('p').filter((p) => !p.hidden && !/simulation only/.test(p.textContent)).map((p) => p.textContent).filter(Boolean).join(' ').slice(0, 230) : ''}`);
    await hold(main);
    await until('it ended', () => s().done && s().done.n > before && !s().busy, 150000);
    await wait(300);
    if (!s().done.ok) throw new Error(s().done.text);
    if (way === 'down' || way === 'all') return;
  }
}
try {
  await until('the program', () => state() && state().prog_version && main.textContent === 'Get ready to cut' && !main.disabled);
  await wait(500);
  main.click();
  await until('Get ready', () => /Stock/.test(checks().textContent));
  for (let i = 0; i < 8 && !/Jog it|jog it|jog T1|Zero is already set/.test(`${checks().textContent}${main.textContent}`); i += 1) { main.click(); await wait(600); }
  await until('the zero step', () => /already set/.test(main.textContent));
  // T1 touches the block: X, Y and Z zero
  await jog('G53 G0 Z-1.5');
  document.querySelectorAll('[data-zero-axis]').filter((b) => b.dataset.zeroAxis === 'XY' || b.dataset.zeroAxis === 'Z').forEach((b) => b.click());
  await wait(900);
  if (/already set/.test(main.textContent)) main.click();
  await until('the zero is done', () => state().lengths.known.includes(1), 8000).catch(async () => { const r = await post({ action: 'tool_zero', tool: 1 }); if (!r.ok) throw new Error(r.message); });
  await wait(600);
  show(`after the zero: ${main.textContent}`);
  // the setter is shown to the console in the first step of a tool that is open: that of T1 is done, so it is opened
  const step = checks().querySelectorAll('.item').find((b) => /T1 length/.test(b.textContent));
  if (step) { step.click(); await wait(300); }
  if (!about()) { await press(/Another cutter is in T1/, checks); await until('the step of T1', about); }
  about().open = true;
  if (button(/^Change$/, about())) { await press(/^Change$/, about); await press(/Fixed on the table/, about); }
  fill('How wide its top is', '0.75');
  await press(/Keep it/, about);
  await until('its place is asked for', () => /Show its place once/.test(about().textContent));
  await jog('G53 G0 Z-1.2');
  await jog('G53 G0 X6 Y-4');
  await press(/It is here/, about);
  await until('its place', () => s().placed);
  if (!/Measure T1 by hand this time/.test(about().textContent)) throw new Error(`it does not say what comes first: ${about().textContent}`);
  // by hand, as without a setter
  await jog('G53 G0 X0 Y0');
  await jog('G53 G0 Z-1.5');
  await until('the button for by hand', () => /T1 touches/.test(main.textContent) && !main.disabled);
  await wait(500);
  main.click();
  await wait(500);
  show(`T1 by hand: ${said()} | ${main.textContent}`);
  await measured(1);
  await until('the setter\'s own step', () => /Now T1 touches the setter once/.test(checks().textContent) && box());
  await press(/A finger presses it/, box);
  await until('the finger is seen', () => s().tested);
  await follow(1, -1.2);
  await until('tied', () => s().tied);
  show(`tied: ${said()}`);
  // all of them before the run
  if (!state().lengths.holders) { button(/Measure the tools of this program now/, checks()).click(); await wait(300); $('ask-yes').click(); } else await press(/Measure the tools of this program now/, checks);
  await until('T2 is asked for', () => /Put in T2/.test(checks().textContent) && /^Hold/.test(main.textContent));
  await follow(2, -1.2 + (1.5 + 2 * 0.3719) - (1.5 + 0.3719));
  await measured(2);
  await until('ready', () => /Hold the green button to cut/.test(checks().textContent));
  show(`T2: ${main.textContent}`);
  // a stop in the middle, then the check: as long as before; then it broke
  await press(/Is T2 still as long/, checks);
  await hold(box().querySelector('.hold-go'));
  await until('it measures', () => s().busy && main.textContent === 'Stop' && $('pill').textContent === 'Measuring');
  await wait(1500);
  main.fire('pointerdown');
  await until('stopped', () => !s().busy && /Stopped\. Nothing was changed/.test(box().textContent));
  await hold(box().querySelector('.hold-go'));
  await until('as long as before', () => /as long as before/.test(box().textContent), 150000);
  await press(/Pretend it broke/, box);
  await hold(box().querySelector('.hold-go'));
  await until('it is seen', () => s().done && !s().done.ok && /shorter than before/.test(s().done.text), 150000);
  await until('T2 has to be measured again, and nothing is cut before', () => !state().lengths.known.includes(2) && /Hold/.test(main.textContent) && !/to cut/.test(main.textContent) && /Put in T2/.test(checks().textContent));
  show(`broken: ${s().done.text} Next: ${main.textContent}`);
} catch (e) { errors.push(e); }
end();
