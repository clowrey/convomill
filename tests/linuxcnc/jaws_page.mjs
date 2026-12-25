// jaws_page.mjs - a part with five sides on the console's whole page, without a browser (page_here.mjs): it is made from a STEP file as one program with its soft jaws in it, the page says what to get
// ready and in which order, somebody has the jaws already, and has them cut again.   WHOLE_PAGE=jaws_page.mjs bash tests/linuxcnc/run-whole-page.sh
import fs from 'node:fs';
import * as module from 'node:module';
const [web] = process.argv.slice(2), PART = JSON.stringify(JSON.parse(fs.readFileSync(`${web}/tests/test-data/parts/part_five.json`, 'utf8')));
const ENGINE = `export const DOWNLOAD_MB = 1; export const known = async () => false; export const mayStay = () => false; export function createPartEngine() { return { loaded: true, warm() {}, stop() {}, async run() { const p = ${PART}; return { out: '', ...p, notes: p.notes || [], edges: p.edges || [], holding: p.holding || [], threads: p.threads || [] }; } }; }`;
module.registerHooks({ resolve: (s, c, next) => (/part_engine\.js$/.test(s) ? { url: `data:text/javascript,${encodeURIComponent(ENGINE)}`, shortCircuit: true } : next(s, c)) });
const { S, $, wait, until: untilIt, show, errors } = await import('./page_here.mjs');
const until = (what, f) => untilIt(what, f, 40000).catch((e) => { throw new Error(`${e.message} | made ${$('made').textContent.slice(0, 500)} | cuts ${$('cuts').textContent.slice(0, 900)} | ${$('b-main').textContent} | ${$('msg').textContent}`); });
Object.defineProperty(Object.getPrototypeOf(document.body), 'options', { get() { return this.querySelectorAll('option'); } });
globalThis.Worker = class { constructor() { throw new Error('none here'); } };
globalThis.FileReader = class { readAsDataURL(b) { b.arrayBuffer().then((a) => { this.result = `data:;base64,${Buffer.from(a).toString('base64')}`; this.onload(); }); } };
try {
  await import(`${S}page/page.js`);
  const app = globalThis.nextApp, state = () => app.getState(), main = $('b-main'), text = (id) => $(id).textContent, to = (level) => document.querySelector(`[data-level="${level}"]`).click();
  const must = (what, v) => { if (!v) throw new Error(`${what} | card ${text('card').slice(0, 400)} | holds ${text('holds').slice(0, 300)} | cuts ${text('cuts').slice(0, 1500)} | checks ${text('checks').slice(0, 900)} | ${main.textContent} | ${text('msg')}`); show(what); };
  const button = (id, t) => $(id).querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled), n = () => app.stage.stations.length, fixtures = () => app.stage.stations.filter((s) => s.h.fixture).length;
  await until('the program', () => state() && state().prog_version && !main.disabled);
  const f = new File(['ISO-10303-21; SI_UNIT($,.METRE.) not a real one'], 'five_sides.step');
  Object.defineProperty($('step-file'), 'files', { value: [f], configurable: true });
  // a new part, from a drawing: three steps, and Make it
  $('b-new').click();
  await until('the question', () => $('new').querySelector('[data-way=file]'));
  $('new').querySelector('[data-way=file]').click();
  $('step-file').fire('change');
  await until('it is read', () => $('main').dataset.begun === 'file' && !main.disabled);
  await wait(700);
  main.click();
  await until('it is made', () => /FIVE/i.test(text('prog-name')) && !$('card').hidden && n() === 3);
  await wait(800);
  must('one program with the jaws in it', fixtures() === 1 && $('sides').hidden);
  must('all of it is made', /All of it is made|By its plan all of it is made/.test(text('card')));
  to('cuts');
  await wait(300);
  must('its holdings in the list of cuts', /Soft jaws for bottom up/.test(text('cuts')) && /Get ready two aluminum bars/.test(text('cuts')) && /is that of the jaws: nothing has to be found/.test(text('cuts')));
  must('no button that makes them once more', !button('cuts', /^Make the soft jaws$/));
  main.click();
  await wait(500);
  const bars = () => /For holding 2, the soft jaws, have ready two aluminum bars/.test(text('checks'));
  for (let i = 0; i < 6 && !bars(); i += 1) { show(`press "${main.textContent}"`); main.click(); await wait(800); }
  must('Get ready: the bars are asked for before the start', bars());
  to('cuts');
  await wait(300);
  button('cuts', /^I have these jaws already$/).click();
  await until('made without them', () => n() === 2 && fixtures() === 0);
  await wait(500);
  must('it says so, and that its zero has to be found', /In the soft jaws you have for it/.test(text('cuts')) && /has to be found there/.test(text('cuts')) && /Its soft jaws are not cut: you have them/.test(text('cuts')));
  button('cuts', /^Cut them here$/).click();
  await until('they are cut again', () => n() === 3 && fixtures() === 1);
  show('and cut again');
} catch (e) { errors.push(e); }
for (const e of errors) console.log(`page error: ${e && e.stack}`);
process.exit(errors.length ? 1 : 0);
