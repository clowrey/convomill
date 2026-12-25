// air_page.mjs - the console's whole page against a running service, without a browser (page_here.mjs), and an operator who gets a program
// ready, runs it in the air first and is asked then whether it is to be cut. air_check.py starts it (its tests "page" and "demo").   node air_page.mjs WEBDIR PORT
import { S, $, wait, until, show, errors } from './page_here.mjs';
try {
  await import(`${S}page/page.js`);
  const app = globalThis.nextApp, state = () => app.getState(), main = $('b-main'), checks = () => $('checks').textContent, line = $('air');
  const button = (t) => $('checks').querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled);
  const hold = async (b) => { b.fire('pointerdown'); await wait(750); b.fire('pointerup'); };
  const must = (what, v) => { if (!v) throw new Error(`${what} | ${checks().slice(0, 1200)} | ${main.textContent} | ${$('msg').textContent}`); show(what); };
  await until('the program', () => state() && state().prog_version && main.textContent === 'Get ready to cut' && !main.disabled);
  await wait(500);
  main.click();
  await until('Get ready', () => /Stock/.test(checks()));
  const ready = async (last) => {
    for (let i = 0; i < 14 && !last(); i += 1) {
      const b = button(/^Use its length from the tool table$/) || button(/^Zero is already set$/) || main;
      show(`press "${b.textContent}"`);
      b.click();
      await wait(700);
    }
  };
  const set = () => main.textContent === 'Hold to cut' && !main.disabled;
  await ready(set);
  await until('all is set', set);
  must('no line says that anything is raised', line.hidden);
  button(/^Run it in the air first$/).click();
  await until('the button says so', () => main.textContent === 'Hold to run in the air' && !main.disabled);
  const inp = $('checks').querySelector('.air input');
  must('how high is there to be changed', Number(inp.value) >= 0.6);
  inp.type('0.1');
  await hold(main);
  await wait(500);
  must('too low is not started', state().interp === 'IDLE' && /Higher by .* to /.test($('msg').textContent));
  inp.type('0.75');
  await hold(main);
  await until('the line over every view', () => !line.hidden && /^In the air: everything runs 0\.75\d* in higher$|^In the air: the tool goes up first/.test(line.textContent));
  await until('it runs', () => /In the air|Tool change/.test($('pill').textContent));
  // every tool is put in, and measured where the page asks for it: then the rest runs in the air, too, and nothing else is offered
  const seen = new Set(), said = new Set();
  let last = '';
  for (const end = Date.now() + 240000; !/The run in the air is done\. Now for real\?/.test(checks());) {
    if (Date.now() > end) throw new Error(`it did not come to its end | ${checks().slice(0, 1200)} | ${main.textContent} | ${$('msg').textContent}`);
    seen.add(line.textContent);
    const t = main.textContent, off = main.disabled;
    if (!off && t !== last) { last = t; said.add(t); show(`the button: ${t}`); }
    if (!off && (/ is in: hold$/.test(t) || t === 'Hold to run in the air')) { await hold(main); await wait(700); } else if (!off && /^Measure T/.test(t)) { main.click(); await wait(700); } else if (!off && / touches$/.test(t)) { button(/^Use its length from the tool table$/).click(); await wait(700); } else await wait(50);
  }
  must('a cut for real was not offered on the way', !said.has('Hold to cut'));
  must('it said so all the time', [...seen].every((t) => /in the air|^$/i.test(t)) && seen.has('In the air: everything runs 0.750 in higher'));
  await until('the line is gone', () => line.hidden);
  const zero = $('checks').querySelectorAll('li').find((li) => li.querySelector('.item b') && li.querySelector('.item b').textContent === 'Zero');
  must('the zero stays set, and the stock', zero.classList.contains('ok') && $('checks').querySelectorAll('li').find((li) => li.querySelector('.item b') && li.querySelector('.item b').textContent === 'Stock').classList.contains('ok'));
  await ready(set);
  must('now it is held to cut', set());
  await hold(main);
  await until('for real: no line', () => state().interp !== 'IDLE' || state().tool_change);
  must('for real nothing is raised', line.hidden && state().air.h === 0 && state().air.shift === 0);
  await wait(300);
  $('b-estop').click();
  await wait(800);
} catch (e) { errors.push(e); }
for (const e of errors) console.log(`page error: ${e && e.stack}`);
process.exit(errors.length ? 1 : 0);
