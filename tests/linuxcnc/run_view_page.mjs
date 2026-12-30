// run_view_page.mjs - the big view (page/run/next_run.js) on the console's whole page against a running service, without a browser (page_here.mjs): opened with the menu, by itself on a small screen,
// at /run, for who only looks, over a run with its tool changes to the end; and photos, kept by the real service.   run-view-page.sh starts it.   node run_view_page.mjs WEBDIR PORT
import { S, $, wait, until as untilIt, show, errors, base, get } from './page_here.mjs';
const until = (what, f) => untilIt(what, f, 20000).catch((e) => { throw new Error(`${e.message} | ${$('run').dataset.face} | ${$('run').textContent.slice(0, 600)} | ${$('msg').textContent}`); });
const LOOK = process.env.VIEW_AS === 'look', PHONE = process.env.VIEW_AS === 'phone';
if (PHONE) { globalThis.matchMedia = () => ({ matches: true, addEventListener() {} }); }
if (LOOK) globalThis.location = new URL('/run', base);
// a picture that somebody takes: what is drawn into the canvas is this little JPEG
const JPEG = '/9j/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
Object.assign(Object.getPrototypeOf(document.body), { toDataURL: () => `data:image/jpeg;base64,${JPEG}` });
globalThis.URL.createObjectURL = () => 'blob:x';
globalThis.URL.revokeObjectURL = () => {};
globalThis.Image = class { constructor() { this.naturalWidth = 4032; this.naturalHeight = 3024; } async decode() {} };
const post = (u, body) => get(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
try {
  await import(`${S}page/page.js`);
  const app = globalThis.nextApp, state = () => app.getState(), run = $('run'), go = () => $('run-main'), said = () => run.querySelector('.run-says').textContent, face = () => run.dataset.face;
  const button = (root, t) => root.querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled && b.offsetParent), part = (c) => run.querySelector(`.run-${c}`);
  const hold = async (b) => { b.fire('pointerdown'); await wait(750); b.fire('pointerup'); };
  const must = (what, v) => { if (!v) throw new Error(`${what} | ${face()} | ${run.textContent.slice(0, 900)} | ${$('main').dataset.view} | ${$('msg').textContent}`); show(what); };
  await until('the program', () => state() && state().prog_version && $('prog-name').textContent !== 'Programs');
  if (process.env.VIEW_PROGRAM && !LOOK) { const r = await post('/api/catalog', { action: 'load', name: process.env.VIEW_PROGRAM }); show(r.message); await until('it is open', () => $('prog-name').textContent.toLowerCase() === process.env.VIEW_PROGRAM.replace(/\..*/, '').replace(/_+/g, ' ').toLowerCase()); }
  await wait(400);
  let ready = null, byRunner = null;
  const pic = $('view3d'), whole = () => pic.parentElement === $('stage') && $('app').inert === false;
  if (LOOK) {
    must('/run opens with it', !run.hidden && face() === 'idle' && pic.parentElement === part('pic'));
    must('nothing runs: its program, no button that starts one', /Nothing is running/.test(said()) && go().hidden);
  } else {
    must('it is shut as the page comes', run.hidden && $('run-open').hidden);
    $('b-run').click();
    must('the menu opens it', !run.hidden && face() === 'idle' && $('app').inert === true && go().hidden);
    button(run, /^On a phone$/).click();
    await until('the phone box', () => /own computer only|http/.test(part('qr').textContent));
    must('at 127.0.0.1 it says why a phone can\'t', /DP_WEB_HOST/.test(part('qr').textContent) && !part('qr').querySelector('svg'));
    button(run, /^Whole page$/).click();
    must('and back: the 3D view is where it was', run.hidden && whole() && $('stage').firstElementChild === pic);
    // the cut on the screen
    $('b-play').click();
    await until('a button while it plays', () => !$('run-open').hidden);
    $('run-open').click();
    await until('it follows the simulation', () => face() === 'play' && /min|sec/.test(part('time').textContent) && part('nums').textContent.length > 20);
    must('nothing moves, and that is said', /Nothing moves on the machine/.test(said()) && go().textContent === 'Pause');
    show(run.textContent.slice(0, 500));
    await wait(400);
    go().click();
    await until('paused', () => face() === 'idle');
    button(run, /^Whole page$/).click();
    // a photo of how it is clamped, at Get ready
    $('b-main').click();
    await until('Get ready', () => $('main').dataset.view === 'ready');
    ready = async (stop) => { for (let i = 0; i < 16 && !stop(); i += 1) { const b = button($('checks'), /^(Use its length from the tool table|Zero is already set|Cut anyway)$/) || $('b-main'); show(`press "${b.textContent}"`); b.click(); await wait(450); if (!$('ask').hidden) { $('ask-yes').click(); await wait(400); } } };
    await ready(() => button($('checks'), /^Take a photo$/));
    must('no photo yet', !$('checks').querySelector('.photo'));
    button($('checks'), /^Take a photo$/).click();
    const pick = document.body.querySelectorAll('input').find((q) => q.type === 'file' && q.getAttribute('capture'));
    must('the phone\'s camera is asked for', !!pick);
    pick.files = [{ name: 'IMG_1.jpg' }];
    pick.onchange();
    await until('it is kept, and shown', () => { const i = $('checks').querySelector('.photo img'); return i && i.getAttribute('src').startsWith('data:image/jpeg'); });
    must('as how it was clamped the last time', /So it was clamped last time, /.test($('checks').textContent) && !/changed since/.test($('checks').querySelector('.photo').textContent));
    const name = app.getState() && (await (await get(`${base}/api/program`)).json()).file, kept = await (await get(`${base}/api/photos?program=${encodeURIComponent(name)}`)).json();
    must('by the service, for the first holding', kept.photos.length === 1 && kept.photos[0].holding === 1 && kept.photos[0].same);
    // on the setup sheet
    const box = $('photos').querySelector('details');
    box.open = true; box.ontoggle();
    button2($('photos'), /^On the setup sheet$/).click();
    await until('on the sheet', () => { const b = button2($('photos'), /^On the setup sheet$/); return b && b.getAttribute('aria-pressed') === 'true'; });
    app.go('gcode');
    button2($('files'), /^Setup sheet$/).click();
    must('its photo is on the setup sheet', /class="photos"><figure><img src="data:image\/jpeg/.test($('sheet-page').srcdoc));
    $('sheet-close').click();
    app.showView('ready');
    await ready(() => $('b-main').textContent === 'Hold to cut' && !$('b-main').disabled);
  }
  function button2(root, t) { return root.querySelectorAll('button').find((b) => t.test(b.textContent)); }
  // ---- a run
  if (!LOOK) await hold($('b-main'));
  else {
    byRunner = (u, b) => get(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: process.env.RUN_COOKIE }, body: JSON.stringify(b) }).then((r) => r.json());
    await byRunner('/api/catalog', { action: 'load', name: process.env.VIEW_PROGRAM });
    for (let i = 0; i < 8 && !(state().machine_on && state().all_homed); i += 1) { await byRunner('/api/cmd', { cmd: state().machine_on ? 'home' : 'power', value: { confirm: true } }); await wait(500); }
    must('somebody else gets it ready', state().machine_on && state().all_homed);
    show(JSON.stringify(await byRunner('/api/cmd', { cmd: 'cycle_start', value: { prog_version: (await (await get(`${base}/api/program`)).json()).version, tools: true, from: 0 } })));
  }
  await until('it runs', () => state().interp !== 'IDLE' || state().tool_change);
  if (PHONE) must('on a small screen it opens by itself', !run.hidden);
  else if (!LOOK) { await until('a button while it runs', () => !$('run-open').hidden); must('on a large one it does not', run.hidden); $('run-open').click(); }
  const seen = new Set(), texts = new Map();
  for (const end = Date.now() + 60000; Date.now() < end && !/^(done|over)$/.test(face());) {
    const f = face();
    if (!texts.has(f)) { texts.set(f, run.textContent.replace(/\s+/g, ' ')); show(`${f}: ${texts.get(f).slice(0, 520)}`); }
    seen.add(f);
    if (f === 'tool' || f === 'wait') {
      if (LOOK) { must('who only looks sees no button that goes on', go().hidden && /Only looking/.test(part('note').textContent)); await byRunner('/api/cmd', { cmd: 'cycle_start', value: { resume: true } }); await wait(500); }
      else { must(`its button says ${go().textContent}`, !go().hidden && !go().disabled); if (/^Measure/.test(go().textContent)) {
        must('what comes after it is not the same again', !/After that[^]*Put in T2/.test(part('next').textContent));
        await wait(500);
        go().click();
        await until('it leads to the whole page, where a tool is measured', () => run.hidden && whole() && $('main').dataset.view === 'ready');
        await ready(() => $('b-main').textContent === 'Hold to cut' && !$('b-main').disabled);
        await hold($('b-main'));
        await until('it goes on', () => state().interp !== 'IDLE');
        if (!PHONE) $('run-open').click();
        must('and the big view with it', !run.hidden);
        continue;
      } go().fire('pointerdown'); await wait(100); go().fire('pointerup'); await wait(300); must('a tap does not go on', face() === f); await hold(go()); await wait(500); }
    } else await wait(60);
  }
  must('it was seen while it cut, and where a tool goes in', seen.has('run') && seen.has('tool'));
  if (LOOK) { await until('the end', () => face() === 'done'); must('at its end nobody who only looks is asked for a photo', !button(run, /^Take a photo$/)); } else {
    await until('the end', () => face() === 'done');
    must('done: a photo of the finished part can be taken', !!button(run, /^Take a photo$/) && /Done/.test(said()));
    show(run.textContent.slice(0, 300));
    button(run.querySelector('.run-foot'), /^Whole page$/).click();
    must('back on the whole page', run.hidden && whole());
    // Stop acts at the touch, and E-stop is its own
    if (PHONE) {
      $('b-main').click();
      await wait(400);
      for (let i = 0; i < 16 && $('b-main').textContent !== 'Hold to cut'; i += 1) { (button($('checks'), /^It sits just the same$/) || $('b-main')).click(); await wait(450); }
      await wait(400);
      await hold($('b-main'));
      await until('it runs again, and is open again', () => !run.hidden && face() !== 'done');
      for (let i = 0; i < 6 && face() !== 'run'; i += 1) { await hold(go()); await wait(300); }
      await until('it cuts', () => face() === 'run' && go().textContent === 'Stop');
      go().fire('pointerdown');
      await until('Stop at the touch', () => face() === 'wait');
      must('it says so, and Reset is there', /Stopped|waits for you/.test(said()) && !!button(run, /^Reset$/) && go().textContent === 'Hold to continue');
      part('estop').click();
      await until('E-stop', () => state().estop && face() === 'estop');
    }
  }
} catch (e) { errors.push(e); }
for (const e of errors) console.log(`page error: ${e && e.stack}`);
process.exit(errors.length ? 1 : 0);
