// probe_page.mjs - an operator who zeroes with the simulator's pretend touch probe, with the page's own buttons, against a running service
// (live_page.mjs). probe_check.py starts it (its test "page").   node probe_page.mjs WEBDIR PORT
import { open } from './live_page.mjs';
const { $, wait, until, button: find, press: click, hold, errors, document, state, main, said, show, end } = await open();
try {
  const box = () => document.querySelector('.probe');
  const button = (t) => find(t, box()), press = (t) => click(t, box);
  await until('the program', () => state() && state().prog_version && $('b-main').textContent === 'Get ready to cut' && !main.disabled);
  await wait(500);
  main.click();
  await until('Get ready', () => /Stock/.test($('checks').textContent));
  for (let i = 0; i < 8 && !box(); i += 1) { show(`press "${main.textContent}"`); main.click(); await wait(600); }        // what comes before the zero
  await until('the box in the zero step', box);
  box().open = true;
  await press(/T99, the probe, is in/);
  await press(/A finger touches it/);
  await until('the finger is seen', () => box().querySelector('.hold-go'));
  const on = () => box().querySelector('.on').textContent;
  show(`offered first: ${on()}`);
  if (on() !== 'Corner') throw new Error('the zero is at a corner, and that is not offered first');
  await press(/pretend block/);
  const text = box().textContent;
  for (const t of [/simulation only/, /front left corner, at most 0\.5 in inside/, /0\.875 in out to the left, 0\.2 in down/]) if (!t.test(text)) throw new Error(`it does not say ${t}: ${text}`);
  // a stop in the middle, with the big button of the dock
  await hold(box().querySelector('.hold-go'));
  await until('it measures', () => state().probe.busy && main.textContent === 'Stop' && $('pill').textContent === 'Probing');
  await wait(1200);
  main.fire('pointerdown');
  await until('it stopped', () => !state().probe.busy && /Stopped. Nothing was changed|jog it free/.test(box().textContent));         // (the block lies a bit elsewhere each time: it may stop just at a touch)
  show(`stopped: ${said()}`);
  // it stands beside or above the block now: the pretend block is put anew under it
  await press(/pretend block/);
  await hold(box().querySelector('.hold-go'));
  await until('the corner', () => state().probe.done && state().probe.done.ok);
  await until('X and Y are done on the page', () => /X and Y are set/.test($('checks').textContent) && /Measured with the probe/.test($('checks').textContent));
  show(`after the corner it offers: ${on()}`);
  if (on() !== 'Top') throw new Error('X and Y are set, and the top is not offered next');
  const n = state().probe.done.n;
  await hold(await until('the button', () => button(/Hold to probe/)));
  await until('the top', () => state().probe.done && state().probe.done.n > n);
  if (!state().probe.done.ok) throw new Error(state().probe.done.text);
  await until('the zero is done, the length of the first cutter is next', () => /T1 length/.test($('checks').textContent) && /T1 touches/.test(main.textContent));
  show(`then: ${main.textContent}; ${JSON.stringify(state().probe.done)}`);
  // the next block: the zero is opened again and its top found once more
  const zero = () => $('checks').querySelectorAll('.item').find((b) => /Zero$/.test(b.textContent)), m = state().probe.done.n;
  if (box()) throw new Error('the probe is still offered, with the zero done');
  zero().click();
  await until('the box in the zero step that is done', () => box() && /Top/.test(on()));
  await hold(await until('the button', () => button(/Hold to probe/)));
  await until('the top again', () => state().probe.done && state().probe.done.n > m);
  if (!state().probe.done.ok) throw new Error(state().probe.done.text);
  await until('the zero step is closed again', () => !box() && /Measured with the probe/.test($('checks').textContent));
  show(`opened again: ${JSON.stringify(state().probe.done)}`);
} catch (e) { errors.push(e); }
end();
