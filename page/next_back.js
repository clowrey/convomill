// next_back.js - the way back to what somebody was working on: the browser's own Back while a new part is begun, and the project that was open before this one. Tests: test_next_save.mjs.

import { shownName } from './library/program_list.js';

/**
 * The browser's Back (on a phone a swipe from the side) goes one step back in a new part, as the button does, and does not leave the page.
 * ctx: {win, on(): a new part is begun, back(): one step back}. Call tell() whenever that may have changed.
 */
export function createWayBack({ win, on, back }) {
  let held = false;           // there is an entry of ours in the browser's history, to be gone back from
  const tell = () => { if (on() && !held) { held = true; win.history.pushState({ newPart: true }, ''); } };
  win.addEventListener('popstate', () => {
    if (!held) return;
    held = false;
    if (on()) { back(); tell(); } else win.history.back();          // (the entry was left over: this press goes where it would have gone)
  });
  return { tell };
}

/**
 * "Back to Stepped cube", a press away, after another project has taken its place. box: its line; ctx: {el, open(name)}
 * was(name, place): this one has made way, now(name): that one is open; place: how the view was, for whoever opens it again
 */
export function createBefore(box, ctx) {
  let last = null, back = null;
  const stem = (n) => String(n).replace(/\.[^.]*$/, '');
  function render(now = '') {
    box.hidden = !last || stem(last.name).toLowerCase() === stem(now).toLowerCase();
    if (box.hidden) { box.replaceChildren(); return; }
    const b = ctx.el('button', 'quiet', `\u2039 Back to ${shownName(last.name)}`), { name, place } = last;
    b.type = 'button';
    b.title = 'Opens it again, as it was';
    b.onclick = () => { back = { name, place }; ctx.open(name); };
    box.replaceChildren(b);
  }
  return {
    was(name, place, now) { last = name ? { name, place } : null; render(now); },
    /** it is open again by that press: how the view was then, once */
    take(name) { const b = back; back = null; return b && b.name === name ? b.place : null; },
    gone() { last = null; render(); },
  };
}
