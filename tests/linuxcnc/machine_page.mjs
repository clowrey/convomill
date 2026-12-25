// machine_page.mjs - "Check the machine" with the console's whole page, against a running service with LinuxCNC: an operator who goes from
// the button under Machine to a result, holding and letting go. machine_check.py starts it (its test "page").   node machine_page.mjs WEBDIR PORT
import { S, $, wait, until, show, errors } from './page_here.mjs';
try {
  await import(`${S}page/page.js`);
  const state = () => globalThis.nextApp.getState();
  await until('the program', () => state() && state().prog_version && $('b-main').textContent === 'Get ready to cut' && !$('b-main').disabled);
  await wait(500);
  const box = $('check'), button = (t) => box.querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled), text = () => box.textContent;
  $('b-machine').click();
  $('b-check').click();
  await until('the list', () => /Lost motion/.test(text()));
  if ($('main').dataset.view !== 'check') throw new Error('not on its own page');
  box.querySelectorAll('summary').find((q) => /Lost motion/.test(q.textContent)).click();
  button(/^Y$/).click();
  box.querySelectorAll('label').find((q) => /How often/.test(q.textContent)).querySelector('input').type('3');
  button(/^Start$/).click();
  await until('the first step', () => button(/It is pushed in/));
  if ($('jogbox').hidden || !box.contains($('jogbox'))) throw new Error('nothing to jog with');
  button(/It is pushed in/).click();
  // let go in the middle: it stops, and says so
  let b = await until('the button', () => box.querySelector('.hold-go'));
  b.fire('pointerdown');
  await until('it moves', () => state().check.busy && $('pill').textContent === 'Checking');
  b.fire('pointerup');
  await until('it stopped', () => !state().check.busy && /You let go/.test(text()));
  show('let go: it stopped');
  for (let i = 0; i < 40 && !/when it turns round/.test(text()); i += 1) {
    const at = text();
    b = box.querySelector('.hold-go');
    for (let t = 0; t < 4 && b && !box.querySelector('form') && !/when it turns round/.test(text()); t += 1) {      // (a computer that is busy elsewhere may miss the button's word: then it is held again)
      b.fire('pointerdown'); await until('the step is done', () => !state().check.busy && box.querySelector('.hold-go') !== b, 30000);
      b = box.querySelector('.hold-go');
    }
    const form = await until('the numbers', () => box.querySelector('form'));
    if (/turn the dial to 0|dial to 0/.test(at) === false) {
      const low = /from the Y− side/.test(at);                  // what a mill that loses 0.0025 shows
      form.querySelector('input').type(low ? '0' : '0.0025');
      if (!low) form.querySelectorAll('button').find((q) => /Pushed in more/.test(q.textContent)).click();
    }
    form.fire('submit');
    await until('the next step', () => text() !== at);
    await wait(50);
  }
  show(text().slice(0, 300));
  if (!/BACKLASH = /.test(text()) || !/does not change this file/.test(text())) throw new Error('it does not say what to change');
  button(/Back to the list/).click();
  await until('the list again, with the result', () => /last on \d{4}-/.test(text()));
} catch (e) { errors.push(e); }
for (const e of errors) console.log(`page error: ${e && e.stack}`);
process.exit(errors.length ? 1 : 0);
