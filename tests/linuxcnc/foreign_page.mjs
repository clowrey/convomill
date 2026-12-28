// foreign_page.mjs - the whole page (page_here.mjs) beside somebody else's LinuxCNC (foreign_check.py): an example with ConvoMill's own T numbers, a part that is made there, and the tool
// change that only LinuxCNC's own window can answer. The part is one of tests/test-data/parts/part_sides.json, as if it had just been built.   node foreign_page.mjs WEBDIR PORT [change LABEL | asks]
import fs from 'node:fs';
import * as module from 'node:module';
const [web] = process.argv.slice(2);
const PART = JSON.stringify(JSON.parse(fs.readFileSync(`${web}/tests/test-data/parts/part_sides.json`, 'utf8')).under_and_front.part);
const ENGINE = `export const DOWNLOAD_MB = 1; export const known = async () => false; export const mayStay = () => false; export function createPartEngine() { return { loaded: true, warm() {}, stop() {}, async run(code) { const p = ${PART}; return { out: '', ...p, notes: p.notes || [], edges: p.edges || [], holding: p.holding || [], threads: p.threads || [], setups: [{ ...p.setups[0], name: 'top' }] }; } }; }`;
module.registerHooks({ resolve: (s, c, next) => (/part_engine\.js$/.test(s) ? { url: `data:text/javascript,${encodeURIComponent(ENGINE)}`, shortCircuit: true } : next(s, c)) });
const { S, $, wait, until, show, errors } = await import('./page_here.mjs');
Object.defineProperty(Object.getPrototypeOf(document.body), 'options', { get() { return this.querySelectorAll('option'); } });
globalThis.history = { pushState() {}, replaceState() {}, back() {} };
globalThis.Worker = class { constructor() { throw new Error('none here'); } };
globalThis.FileReader = class { readAsDataURL(b) { b.arrayBuffer().then((a) => { this.result = `data:;base64,${Buffer.from(a).toString('base64')}`; this.onload(); }); } };
try {
  await import(`${S}page/page.js`);
  const app = globalThis.nextApp, state = () => app.getState(), main = $('b-main'), text = (id) => $(id).textContent, tools = await (await fetch('/api/tools')).json(), has = new Set(tools.tools.map((t) => t.tool));
  const must = (what, v) => { if (!v) throw new Error(`${what} | ${main.textContent} | ${text('msg')} | checks ${text('checks').slice(0, 900)} | made ${text('made').slice(0, 300)} | card ${text('card').slice(0, 300)}`); show(what); };
  const program = async () => (await fetch('/api/program')).json(), used = (p) => [...new Set(p.tool_changes.map(([, t]) => t))];
  const hold = async (b) => { b.fire('pointerdown'); await wait(750); b.fire('pointerup'); };
  const ended = () => { for (const q of errors) console.log(`    page: error ${q && q.stack}`); process.exit(errors.length ? 1 : 0); };
  if (process.argv[4] === 'change') {         // it waits for a tool: what the page says, and what its button does
    await until('the change', () => state() && state().tool_change && /^(Continue in|Measure)/.test(main.textContent));
    must(`the button: ${main.textContent}. Over it: ${text('pill')}: ${text('msg')}`, main.textContent === process.argv[5] && /then press Continue or OK in LinuxCNC's own window/.test(text('msg')));
    if (main.textContent === 'Continue in LinuxCNC') { await wait(400); await hold(main); main.click(); await wait(500); must(`pressed: ${text('msg')}`, state().tool_change && /press Continue or OK in LinuxCNC's own window/.test(text('msg'))); }
    ended();
  }
  await until('the program', () => state() && state().prog_version && main.textContent === 'Get ready to cut' && !main.disabled);
  await wait(800);
  main.click();
  await until('Get ready', () => /Stock/.test(text('checks')));
  if (process.argv[4] === 'asks') {           // something that only who stands there can know: said at the first press, started at the second
    const button = (t) => $('checks').querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled), set = () => main.textContent === 'Hold to cut' && !main.disabled;
    for (let i = 0; i < 40 && !set(); i += 1) { const b = button(/^Cut anyway$/) || button(/^Use its length from the tool table$/) || button(/^Zero is already set$/) || main; if (!b.disabled) b.click(); await wait(500); if (!$('ask').hidden) $('ask-yes').click(); }
    must('ready to cut', set());
    await hold(main);
    await until('it is said', () => /Press again to start/.test(text('msg')), 8000);
    must(`the first press: ${text('msg')}`, state().interp === 'IDLE' && !state().tool_change);
    await wait(1200);
    await until('it can be pressed', set, 8000);
    await hold(main);
    await until('the second press starts it', () => state().interp !== 'IDLE' || state().tool_change, 8000);
    must('the second press starts it', true);
    ended();
  }
  must(`an example with the tools T${used(await program())}: the page says before the cut which are not these`, /T475: not in the shop|T\d+.* not in the shop/.test(text('checks')) || /was .* when this was made/.test(text('checks')));
  show(text('checks').slice(0, 700));
  // ---- a part that is made here
  $('b-new').click();
  await until('the question', () => $('new').querySelector('[data-way=file]'));
  Object.defineProperty($('step-file'), 'files', { value: [new File(['ISO-10303-21; SI_UNIT($,.METRE.) not a real one'], 'corner_block.step')], configurable: true });
  $('new').querySelector('[data-way=file]').click();
  $('step-file').fire('change');
  await until('it is read', () => $('main').dataset.begun === 'file' && !main.disabled);
  await wait(700);
  main.click();
  await until('it is made', () => /CORNER/i.test(text('prog-name')) && !$('card').hidden && app.stage.stations.length > 1);
  await wait(600);
  const p = await program(), rpm = Math.max(...p.gcode.split('\n').map((l) => Number((/^S(\d+)/.exec(l) || [])[1] || 0)));
  must(`made here, with T${used(p)} only, at ${rpm} rpm at most`, used(p).length > 0 && used(p).every((t) => has.has(t)) && rpm > 0 && rpm <= tools.max_rpm);
  show(text('card').slice(0, 600));
  ended();
} catch (e) { console.log(`    page: FAIL ${e.stack}`); for (const q of errors.slice(0, 5)) console.log(`    page: error ${q && q.stack}`); process.exit(1); }
