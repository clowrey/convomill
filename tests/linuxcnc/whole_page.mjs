// whole_page.mjs - a part that has to be cut from several sides, on the console's whole page against a running service, without a browser (page_here.mjs): it is made from
// a STEP file as one program, its holdings are looked at and changed, and it is opened again. Python has no place here: the part is one of tests/test-data/parts/part_sides.json, as if it had just been
// built.   node whole_page.mjs WEBDIR PORT [STEP ...]
import fs from 'node:fs';
import * as module from 'node:module';
const [web] = process.argv.slice(2);
const PART = JSON.stringify(JSON.parse(fs.readFileSync(`${web}/tests/test-data/parts/part_sides.json`, 'utf8')).under_and_front.part);
const ENGINE = `export const DOWNLOAD_MB = 1; export const known = async () => false; export const mayStay = () => false; export function createPartEngine() { return { loaded: true, warm() {}, stop() {}, async run(code) { const p = ${PART}; return { out: '', ...p, notes: p.notes || [], edges: p.edges || [], holding: p.holding || [], threads: p.threads || [], setups: [{ ...p.setups[0], name: 'top' }] }; } }; }`;
module.registerHooks({ resolve: (s, c, next) => (/part_engine\.js$/.test(s) ? { url: `data:text/javascript,${encodeURIComponent(ENGINE)}`, shortCircuit: true } : next(s, c)) });
const { S, $, wait, until: untilIt, show, errors } = await import('./page_here.mjs');
const until = (what, f) => untilIt(what, f, 25000).catch((e) => { throw new Error(`${e.message} | made ${$('made').textContent.slice(0, 500)} | doing ${$('doing').textContent.slice(0, 200)} | ${$('main').dataset.view} ${$('b-main').textContent} | asks ${!$('ask').hidden}`); });
Object.defineProperty(Object.getPrototypeOf(document.body), 'options', { get() { return this.querySelectorAll('option'); } });
globalThis.Worker = class { constructor() { throw new Error('none here'); } };
globalThis.FileReader = class { readAsDataURL(b) { b.arrayBuffer().then((a) => { this.result = `data:;base64,${Buffer.from(a).toString('base64')}`; this.onload(); }); } };
if (process.env.WHOLE_KIND) localStorage.setItem('next.kind', process.env.WHOLE_KIND);
// what the assistant gave is waiting when the page opens: a part as Python (model_part), as if somebody had asked for it in words. Nobody is asked anything here
const WORDS = process.env.WHOLE_FROM === 'words';
if (WORDS) {
  const real = globalThis.fetch, model = { id: 'w1', name: 'TWOSIDES', units: 'inch', material: 'aluminum', stock: [3, 2, 1], prompt: 'a block with work on top, underneath and in front', python: 'part = 1' }, says = (o) => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } });
  let taken = false;
  globalThis.fetch = async (u, o = {}) => {
    if (!/\/api\/ai$/.test(String(u))) return real(u, o);
    if (o.method === 'POST') { if (JSON.parse(o.body).action === 'model_take') taken = true; return says({ ok: true, message: '' }); }
    return says({ state: 'IDLE', available: true, provider: 'pretend', providers: [{ id: 'pretend', name: 'Pretend', ok: true }], turns: [], model_part: taken ? null : model });
  };
}
try {
  await import(`${S}page/page.js`);
  const app = globalThis.nextApp, state = () => app.getState(), main = $('b-main'), text = (id) => $(id).textContent, to = (level) => document.querySelector(`[data-level="${level}"]`).click();
  const must = (what, v) => { if (!v) throw new Error(`${what} | card ${text('card').slice(0, 400)} | made ${text('made').slice(0, 300)} | holds ${text('holds').slice(0, 500)} | cuts ${text('cuts').slice(0, 700)} | ${main.textContent} | ${text('msg')}`); show(what); };
  const button = (id, t) => $(id).querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled);
  await until('the program', () => state() && state().prog_version && !main.disabled);
  if (WORDS) {
    await until('it is made', () => /TWOSIDES/i.test(text('prog-name')) && !$('card').hidden && app.stage.stations.length > 1);
    await until('it is looked at', () => /All of it is made|By its plan all of it is made/.test(text('card')));
    must(`words, or Python: one program with ${app.stage.stations.length} holdings`, /in \d holdings/.test(text('card')) && $('sides').hidden && !button('card', /other side/i));
    // an example that is cut from four sides, out of the list
    $('prog-btn').click();
    await until('the list', () => $('cat-list').querySelectorAll('button').length > 3);
    await wait(300);
    $('cat-list').querySelectorAll('button').find((b) => /^Sensor.mount/i.test(b.textContent)).click();
    await until('the example is looked at', () => app.stage.stations.length === 4);
    $('cat-open').click();
    await until('it is open', () => /sensor_mount/i.test(text('prog-name')) && /By its plan all of it is made, in 4 holdings/.test(text('card')));
    to('cuts');
    await wait(300);
    must('the example has its four holdings in the list of cuts', $('cuts').querySelectorAll('.holding').length === 4 && $('sides').hidden);
    process.exit(errors.length ? 1 : 0);
  }
  // ---- made from a drawing: one program for all sides
  const f = new File(['ISO-10303-21; SI_UNIT($,.METRE.) not a real one'], 'corner_block.step');
  Object.defineProperty($('step-file'), 'files', { value: [f], configurable: true });
  // a new part, from a drawing: three steps, and Make it
  $('b-new').click();
  await until('the question', () => $('new').querySelector('[data-way=file]'));
  $('new').querySelector('[data-way=file]').click();
  $('step-file').fire('change');
  await until('it is read', () => $('main').dataset.begun === 'file' && !main.disabled);
  await wait(700);
  main.click();
  await until('it is made', () => /CORNER/i.test(text('prog-name')) && !$('card').hidden && app.stage.stations.length > 1);
  await wait(600);
  const n = () => app.stage.stations.length;
  must(`one program with ${n()} holdings`, n() === 2 && $('sides').hidden);
  must('it is said to be as it was made', (await (await fetch('/api/program')).json()).by_hand === false);
  must('no button for the other side', !button('card', /other side/i));
  to('cuts');
  await wait(200);
  const way = (t) => $('holds').querySelectorAll('.way-to-hold').find((b) => t.test(b.textContent));
  must('the quickest way is taken, and said', way(/^Begun from its bottom, turned once/).classList.contains('on'));
  way(/^Begun from its top/).click();
  await until('begun from its top', () => n() === 3);
  await wait(500);
  must('the holdings are headings in the list of cuts', $('cuts').querySelectorAll('.holding').length === 3 && /1\. In the vise, top up.*Turn (it|the part) over.*2\. In the vise, bottom up.*3\. In the vise, front up/i.test(text('cuts')));
  must('the ways to hold it', $('holds').querySelectorAll('.way-to-hold').length >= 2 && /all of it made/.test(text('holds')));
  must('an ordinary vise is said to be assumed', /assumed/.test(text('holds')));
  if (process.env.WHOLE_KIND === 'dp') must('conversational', /\(T\)HOLDING 2 OF 3: BOTTOM UP/.test((await (await fetch('/api/program')).json()).lines.join('\n')));
  // ---- two at a time, out of one plate, and one again
  if (process.env.WHOLE_MANY) {
    to('idea');
    await wait(100);
    const q = $('copies').querySelector('input');
    q.type('2');
    q.fire('change');
    await wait(900);
    show(`${main.textContent} | ${text('copies').slice(0, 300)}`);
    main.click();
    await until('two at a time', () => (app.stage.stations[0] || { h: {} }).h.copies && !$('card').hidden);
    await wait(500);
    show(app.stage.stations.map((s) => `${s.h.words} ${s.h.how.kind} part ${s.part} of ${s.h.times}, ${s.before.length} before`).join(' | '));
    show(`${text('card').slice(0, 200)} | ${text('times')} | ${text('made')}`);
    to('cuts');
    await wait(200);
    show(text('cuts').slice(0, 900));
    process.exit(errors.length ? 1 : 0);
  }
  // ---- a cut that is opened is shown in its holding
  const heads = $('cuts').querySelectorAll('.cut .head');
  heads.at(-1).click();
  await wait(200);
  must('a cut of the last holding is shown there', app.stage.at === 2);
  heads[0].click();
  await wait(300);
  must('one of the first holding there', app.stage.at === 0);
  $('cuts').querySelectorAll('.cut[data-open] .head, .cut .head')[0].click();
  // ---- a holding is left out, and cut again
  const name = text('prog-name');
  $('cuts').querySelectorAll('.holding').at(-1).querySelectorAll('button').at(-1).click();
  await until('made without it', () => n() === 2 && !$('cuts').hidden && /Left out: front up/.test(text('cuts')));
  await wait(500);
  must('the same program, and it says what is missing', text('prog-name') === name && /its front is left out/.test(text('holds')));
  button('cuts', /^Cut it again$/).click();
  await until('all three again', () => n() === 3 && !/Left out/.test(text('cuts')));
  await wait(500);
  // ---- only from its top, and back
  way(/^Only from its top/).click();
  await until('only from its top', () => n() === 1);
  await wait(500);
  must('that way is marked', way(/^Only from its top/).classList.contains('on'));
  way(/^Begun from its top/).click();
  await until('all of it again', () => n() === 3);
  await wait(500);
  // ---- the vise of the shop
  button('holds', /^Say what yours is$/).click();
  await wait(200);
  const form = $('tl-vise-in').querySelector('form'), field = (t) => form.querySelectorAll('label').find((l) => t.test(l.textContent)).querySelector('input, select');
  must('the vise is asked for under This shop', $('main').dataset.view === 'shop' && !!form);
  field(/parallels/).type('1 1/4, abc');
  form.fire('submit');
  await wait(300);
  must('what is no length is said', /type their heights/.test(form.textContent));
  field(/stop/).choose('right');
  field(/parallels/).type('1 1/4, 1 1/2, 1 5/8');
  form.fire('submit');
  await wait(500);
  must('it is kept', /stop on the right/.test(text('tl-vise-says')));
  // ---- get ready: made for another vise
  to('gcode');
  await wait(100);
  must('the time says how many holdings', /in 3 holdings/.test(text('times')));
  main.click();
  await until('Get ready', () => /Your vise/.test(text('checks')));
  for (let i = 0; i < 6 && main.textContent !== 'Make it again'; i++) { main.click(); await wait(500); if (!$('ask').hidden) $('ask-yes').click(); }
  must('it was made for another vise', /made for another vise: the side of its stop/.test(text('checks')) && main.textContent === 'Make it again');
  await wait(700);
  main.click();
  await until('made again', () => { const s = app.stage.stations; return s.length === 3 && s[0].h.how.stop === 'right'; });
  await wait(500);
  to('gcode');
  main.click();
  await until('Get ready again', () => /Stock/.test(text('checks')) && !/Your vise/.test(text('checks')));
  must('what goes in first, and what the turns count on', /goes into the vise/.test(text('checks')) && /at the side by the stop \(right\)/.test(text('checks')));
  must('the view shows the raw block', app.stage.at === 0);
  // ---- the setup sheet
  $('ready-back').click();
  to('gcode');
  button('files', /^Setup sheet$/).click();
  await wait(200);
  const sheet = $('sheet-page').srcdoc;
  must('a page for each holding on the setup sheet', (sheet.match(/class="holding"/g) || []).length === 3 && /2\. In the vise, bottom up/.test(sheet));
  $('sheet-close').click();
  // ---- the drawing of the part beside it, and what is changed on it
  button('files', /^Drawing$/).click();
  await until('the drawing', () => $('drawing') && /scale \d/.test(text('drawing')));
  must('the part with its views and its hole', /TOP/.test(text('drawing')) && /BOTTOM/.test(text('drawing')) && /1\/4-20 UNC/.test(text('drawing')));
  button('drawing', /^Write a note$/).click();
  await wait(1200);
  must('the note is kept with the part', ((await (await fetch('/api/part')).json()).drawing.notes || []).length === 1);
  button('drawing', /^Measuring report$/).click();
  must('the measuring report', /Measuring report: /.test($('drawing').querySelector('iframe').srcdoc));
  button('drawing', /^Close$/).click();
  must('it is closed', !$('drawing'));
  // ---- opened again
  $('prog-btn').click();
  await until('the list', () => $('cat-list').querySelectorAll('button').length > 3);
  const row = (t) => $('cat-list').querySelectorAll('button').find((b) => t.test(b.textContent));
  must('one entry in the list', $('cat-list').querySelectorAll('button').filter((b) => /^CORNER/i.test(b.textContent)).length === 1);
  if (process.env.WHOLE_STEPS === 'run') { console.log(`ready ${name}`); } else {
    row(/^CORNER/i).click();
    await until('looked at in the list, with its holdings', () => /not opened/.test(text('hud-text')) && n() === 3);
    row(/compass.rose/i).click();          // (an example is a card, and opens at once)
    await until('another program', () => /compass_rose/i.test(text('prog-name')));
    await wait(800);
    must('that one has no holdings', n() === 0 && $('holds').hidden);
    $('prog-btn').click();
    await wait(500);
    row(/^CORNER/i).click();
    await wait(300);
    $('cat-open').click();
    await until('the first one again', () => /CORNER/i.test(text('prog-name')) && n() === 3);
    to('cuts');
    await wait(300);
    must('with all of its holdings', $('cuts').querySelectorAll('.holding').length === 3);
    // ---- somebody changes the G-code: the last holding cuts nothing any more
    if (process.env.WHOLE_KIND !== 'dp') {
      to('gcode');
      await until('what the plan says of it', () => /By its plan all of it is made, in 3 holdings/.test(text('card')));
      const p = await (await fetch('/api/program')).json(), l = p.gcode.split('\n'), from = l.findIndex((q) => /^\(HOLDING 3/.test(q)), edited = l.map((q, i) => (i > from + 8 ? q.replace(/Z-[\d.]+/, 'Z0.3') : q)).join('\n');
      const r = await (await fetch('/api/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'set_gcode', title: p.title, base: p.gcode, text: edited }) })).json();
      if (!r.ok) throw new Error(r.message);
      await until('the check looks at what it does now', () => /Not all of it is made: .* worked out from its moves/.test(text('card')));
      show(text('card').slice(0, 330));
    }
  }
} catch (e) { errors.push(e); }
for (const e of errors) console.log(`page error: ${e && e.stack}`);
process.exit(errors.length ? 1 : 0);
