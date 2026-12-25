// turn_probe_page.mjs - the console's whole page against a running service, without a browser, and an operator who begins with the second holding of a part that is cut from two sides: "Find it with the
// probe", the measured zero is taken, the cutter comes in in the place of the probe and cuts. Python has no place here: the part is one of tests/test-data/parts/part_sides.json, as if it had just been built.
// turn_check.py starts it (its test "probe_page").   node turn_probe_page.mjs WEBDIR PORT
import fs from 'node:fs';
import * as module from 'node:module';
const [web] = process.argv.slice(2), { part, options } = JSON.parse(fs.readFileSync(`${web}/tests/test-data/parts/part_sides.json`, 'utf8')).crossing;
const ENGINE = `export const DOWNLOAD_MB = 1; export const known = async () => false; export const mayStay = () => false; export function createPartEngine() { return { loaded: true, warm() {}, stop() {}, async run() { const p = ${JSON.stringify(part)}; return { out: '', ...p, notes: p.notes || [], edges: p.edges || [], holding: p.holding || [], threads: p.threads || [], setups: [{ ...p.setups[0], name: 'top' }] }; } }; }`;
module.registerHooks({ resolve: (s, c, next) => (/part_engine\.js$/.test(s) ? { url: `data:text/javascript,${encodeURIComponent(ENGINE)}`, shortCircuit: true } : next(s, c)) });
const { S, $, wait, until, show, errors, get, base } = await import('./page_here.mjs');
Object.defineProperty(Object.getPrototypeOf(document.body), 'options', { get() { return this.querySelectorAll('option'); } });
globalThis.Worker = class { constructor() { throw new Error('none here'); } };
const { makeWhole } = await import(`${S}planner/sides/part_whole.js`), { keptWhole } = await import(`${S}planner/sides/part_whole_text.js`), { parseToolCommentProfile } = await import(`${S}page/tools/tools.js`);
const post = async (path, body) => (await get(`${base}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
try {
  const TOOLS = (await (await get(`${base}/api/tools`)).json()).tools.filter((t) => t.diameter > 0 && t.tool < 40).map((t) => ({ tool: t.tool, diameter: t.diameter, comment: t.comment, profile: parseToolCommentProfile(t.comment, t.diameter) }));
  const made = makeWhole({ ...part, setups: [{ ...part.setups[0], name: 'top' }] }, { ...options, tools: TOOLS, partial: true, begin: 'own', few: false, name: 'CROSS' }), cam = { name: 'CROSS', out: 'ngc' };
  if (!made.ok) throw new Error(made.errors.join());
  const r = await post('part', { title: '', script: '# as built', setup: 'top', cam, notes: [], cuts: { ...made.list, ...keptWhole(made) }, make: { name: 'CROSS', kind: 'ngc', text: made.program, units: part.units, stock: made.block, overwrite: true } });
  if (!r.ok) throw new Error(r.message);
  await post('setup', { action: 'probe', do: 'settings', tool: 99, tip: 0.25 });
  await import(`${S}page/page.js`);
  const app = globalThis.nextApp, state = () => app.getState(), main = $('b-main'), checks = () => $('checks').textContent, box = () => $('checks').querySelector('.inspect'), s = () => state().inspect;
  const must = (what, v) => { if (!v) throw new Error(`${what} | ${checks().slice(0, 1500)} | ${main.textContent} | ${$('msg').textContent} | ${JSON.stringify(state().turns)}`); show(what); };
  const button = (t, root = $('checks')) => root && root.querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled), hold = async (b) => { b.fire('pointerdown'); await wait(750); b.fire('pointerup'); };
  await until('the program with its part', () => state() && /CROSS/i.test($('prog-name').textContent) && app.stage.stations.length === made.holdings.length);
  await until('its card', () => main.textContent === 'Get ready to cut' && !main.disabled);
  const from = await post('setup', { action: 'turn_from', holding: 1 });
  if (!from.ok) throw new Error(from.message);
  await until('it is known where the next start is', () => state().turns && state().turns.next === 1);
  await until('nothing else is being done', () => main.textContent === 'Get ready to cut' && !main.disabled);
  main.click();
  await until('Get ready, at the second holding', () => /Its zero, G55/.test(checks()));
  // (what comes before the turn is said to be done; the vise is asked for once)
  const early = async () => { for (let i = 0; i < 12 && !/^(It is in, and clamped|It sits against the stop)$/.test(main.textContent); i += 1) { show(`press "${main.textContent}"`); main.click(); await wait(600); if (!$('ask').hidden) { $('ask-yes').click(); await wait(300); } } };
  await early();
  main.click();
  await wait(400);
  must('against the stop, or with the probe', main.textContent === 'It sits against the stop' && button(/^Find it with the probe$/));
  button(/^Find it with the probe$/).click();
  await until('the box', box);
  must('it says which holding', /Find it with the probe: Front up/.test(box().textContent));
  for (let i = 0; i < 8 && !/It touches the top/.test(box().textContent); i += 1) {
    const b = button(/is in the spindle$/, box()) || button(/A finger touches it/, box()) || button(/^Keep it$/, box());
    if (!(s().stem > 0) && box().querySelector('input')) { const q = box().querySelector('input'); q.value = '1.2'; q.oninput({ target: q }); }
    if (b) { show(`press "${b.textContent}"`); b.click(); }
    await wait(900);
  }
  must('what it touches follows from the piece as it is then', /It touches the top, (the (left|right|front|back)( and )?)+\./.test(box().textContent));
  show(`${box().querySelectorAll('p').map((p) => p.textContent).filter(Boolean).join(' ').slice(0, 400)}`);
  let n = s().done ? s().done.n : 0;
  await until('the tip may go', () => /^Hold: the tip goes over it/.test(main.textContent) && !main.disabled);
  await hold(main);
  await wait(500);
  $('ask-yes').click();
  await until('it is over the place', () => s().done && s().done.n > n && !s().busy, 60000);
  must('it stands over its first place', s().done.ok);
  const p = await post('mdi', { action: 'run', cmd: 'G53 G0 Z-1' });
  if (!p.ok) throw new Error(p.message);
  await wait(400);
  await until('it stands lower', () => state().interp === 'IDLE' && /^Hold to find it/.test(main.textContent) && !main.disabled);
  button(/Put a pretend piece here/, box()).click();
  await wait(700);
  n = s().done.n;
  await hold(main);
  await until('it is found', () => s().done && s().done.n > n && !s().busy, 120000);
  must('what it found is said', s().done.ok && /off in|sits where it should/.test(box().textContent));
  const b = button(/^(Take the measured one|Go on)$/, box()), took = /^Take/.test(b.textContent);
  show(`press "${b.textContent}": ${box().textContent.slice(0, 300)}`);
  b.click();
  await until('the zero is taken', () => state().turns.holdings[1].zero === (took ? 'found' : 'stop') && !box());
  await wait(500);
  must('the list goes on with the length of the next tool', /T\d+ length/.test(checks()) && !/Its zero, G55/.test(main.textContent) && !/It sits against/.test(main.textContent));
  must('what was found stays said', /With the probe: /.test(checks()));
  for (let i = 0; i < 8 && main.textContent !== 'Hold to cut'; i += 1) { const q = button(/^Use its length from the tool table$/) || main; show(`press "${q.textContent}"`); q.click(); await wait(700); }
  await until('all is set', () => main.textContent === 'Hold to cut' && !main.disabled);
  await wait(500);
  await hold(main);
  await until('a tool is asked for, or it cuts', () => state().tool_change || (state().wcs === 'G55' && state().spindle_dir !== 'STOP'), 30000);
  if (state().tool_change) { must('the cutter comes in in the place of the probe', / is in: hold$/.test(main.textContent)); await wait(300); await hold(main); }
  await until('it cuts in the second holding', () => state().wcs === 'G55' && state().spindle_dir !== 'STOP' && state().ngc_line > made.holdings[1].lines[0].change, 40000);
  must(`it cuts there, with T${state().tool}`, state().tool === made.holdings[1].tools[0] || made.holdings[1].tools.includes(state().tool));
  $('b-estop').click();
  await wait(800);
} catch (e) { errors.push(e); }
for (const e of errors) console.log(`page error: ${e && e.stack}`);
process.exit(errors.length ? 1 : 0);
