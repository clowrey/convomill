// turn_page.mjs - the console's whole page against a running service, without a browser (page_here.mjs), and an operator who cuts a program with two holdings: goes on at the turn the first time, and the
// second time ends the run there, sets the zero by hand and starts the rest. turn_check.py starts it (its test "page").   node turn_page.mjs WEBDIR PORT
import { S, $, wait, until, show, errors } from './page_here.mjs';
try {
  await import(`${S}page/page.js`);
  const app = globalThis.nextApp, state = () => app.getState(), main = $('b-main'), checks = () => $('checks').textContent;
  const button = (id, t) => $(id).querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled);
  const hold = async (b) => { b.fire('pointerdown'); await wait(750); b.fire('pointerup'); };
  const must = (what, v) => { if (!v) throw new Error(`${what} | ${checks().slice(0, 1200)} | ${main.textContent} | ${$('msg').textContent} | turn ${$('turn').hidden ? 'hidden' : $('turn').textContent} | ${JSON.stringify(state().turns)}`); show(what); };
  await until('the program', () => state() && state().prog_version && main.textContent === 'Get ready to cut' && !main.disabled);
  await wait(500);
  const set = () => main.textContent === 'Hold to cut' && !main.disabled;
  const ready = async () => { for (let i = 0; i < 16 && !set(); i += 1) { const b = button('checks', /^Use its length from the tool table$/) || button('checks', /^Zero is already set$/) || main; show(`press "${b.textContent}"`); b.click(); await wait(700); if (!$('ask').hidden) { $('ask-yes').click(); await wait(400); } } };
  /** puts the tools in until something else comes */
  const on = async (done) => { for (const end = Date.now() + 60000; !done();) { if (Date.now() > end) throw new Error(`it did not come that far | ${main.textContent} | ${$('msg').textContent} | ${$('pill').textContent}`); const t = main.textContent; if (!main.disabled && / is in: hold$/.test(t)) { await hold(main); await wait(400); } else if (/^Measure T/.test(t)) { main.click(); await wait(700); } else if (/ touches$/.test(t)) { button('checks', /^Use its length from the tool table$/).click(); await wait(700); } else if (t === 'Hold to cut' && !main.disabled) { await hold(main); await wait(500); } else await wait(50); } };
  main.click();
  await until('Get ready', () => /Stock/.test(checks()));
  await ready();
  must('all is set', set());
  await hold(main);
  await on(() => /It is turned/.test(main.textContent));
  must('at the turn: what to do is said, in the pill, in the dock and in a box of its own', $('pill').textContent === 'Turn the part' && /Turn the part over/i.test($('msg').textContent) && !$('turn').hidden && /Bottom up/.test($('turn').textContent) && /Its zero is set already/.test($('turn').textContent));
  must('it goes on when the button is held', main.textContent === 'It is turned: hold');
  await wait(800);
  await hold(main);
  await until('it goes on', () => state().turns.waiting === null);
  must('the box is gone', $('turn').hidden || (await wait(300), $('turn').hidden));
  await on(() => main.textContent === 'Cut another');
  await wait(800);
  must('all of it is cut', !/It is in, and clamped/.test(checks()));
  // ---- the next part: at the turn its zero is touched off by hand
  if ($('main').dataset.view !== 'ready') main.click();
  await wait(500);
  await ready();
  must('the next part: all is set', set());
  await wait(700);
  await hold(main);
  await on(() => /It is turned/.test(main.textContent));
  button('turn', /^Touch it off by hand$/).click();
  await until('Get ready, at the turn', () => $('main').dataset.view === 'ready' && /Its zero, G55/.test(checks()));
  must('the part is in, the zero is asked', main.textContent === 'It sits against the stop' && state().turns.next === 1 && state().wcs === 'G55');
  for (const a of ['X', 'Y']) { document.querySelector(`[data-zero-axis="${a}"]`).click(); await wait(900); }
  document.querySelector('[data-zero-axis="Z"]').click();
  await wait(900);
  if (!$('ask').hidden) { show(`asked: ${$('msg').textContent}`); $('ask-yes').click(); await wait(900); }
  must('all three set by hand: it is taken as it was set', main.textContent === 'Take it as I set it');
  main.click();
  await until('taken', () => state().turns.holdings[1].zero === 'found');
  await wait(400);
  must('it says how far off the computed place it is', /from where it was thought to be/.test($('msg').textContent));
  $('b-estop').click();
  await wait(800);
} catch (e) { errors.push(e); }
for (const e of errors) console.log(`page error: ${e && e.stack}`);
process.exit(errors.length ? 1 : 0);
