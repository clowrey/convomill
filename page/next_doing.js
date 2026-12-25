// next_doing.js - what is being made, over all sections: the steps one after the other, a tick at each that is done, and the seconds. The names are those that the
// planner says with say(share, words) and the part's engine while it starts.

const MOST = 6;            // ticks shown; those before are counted
/** a step's name without how far it is: "Loading Python, 30 %" is one step, not a hundred */
export const nameOf = (words) => String(words || '').replace(/, \d+ %$/, '');

/** The steps so far, as they come in: [{name, done}]. title: what is being made on the whole, words: the step it is at, or '' */
export function stepsWith(steps, title, words, titled = '') {
  const name = nameOf(words) || title, last = steps.at(-1);
  if (last && last.name === name && !last.done) return steps;
  // (what is made was a step of its own only as long as nothing better was known)
  const before = (last && !last.done && last.name === titled && titled === title ? steps.slice(0, -1) : steps).map((s) => ({ ...s, done: true }));
  const again = before.find((s) => s.name === name);
  // a step it comes back to, as when a plan is tried with fewer tools, is not written twice
  return [...before.filter((s) => s !== again), { name, done: false }];
}

export function createDoing(box, { el, now = () => performance.now(), every = (f) => setInterval(f, 1000), stop = clearInterval }) {
  let job = null, begun = 0, steps = [], title = '', drawn = '', timer = 0;
  const head = el('span'), secs = el('span', 'dim'), list = el('ul'), foot = el('div', 'extras');
  secs.setAttribute('aria-hidden', 'true');
  const tick = () => { const s = Math.round((now() - begun) / 1000), text = s > 1 ? `${s} s` : ''; if (secs.textContent !== text) secs.textContent = text; };
  /** what: null when nothing is being made, else {job: another one begins anew, title, words, buttons: [[text, title, act]], more: a line under it} */
  function show(what) {
    if (!what) {
      if (job === null) return;
      job = null;
      stop(timer);
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    if (what.job !== job) {
      if (job !== null) stop(timer);
      [job, begun, steps, title, drawn] = [what.job, now(), [], '', ''];
      const top = el('p', 'verdict wait');
      top.append(head, ' ', secs);
      box.replaceChildren(top, list, foot);
      box.hidden = false;
      timer = every(tick);
      tick();
    }
    steps = stepsWith(steps, what.title, what.words, title);
    title = what.title;
    const said = JSON.stringify([title, steps, what.words, what.more || '', (what.buttons || []).map((b) => b[0])]);
    if (said === drawn) return;
    drawn = said;
    head.textContent = title;
    const done = steps.filter((s) => s.done), cur = steps.at(-1), hidden = Math.max(0, done.length - MOST);
    list.replaceChildren(...(hidden ? [el('li', 'done', `${hidden} more`)] : []), ...done.slice(hidden).map((s) => el('li', 'done', s.name)), ...(cur.name === title ? [] : [el('li', 'now', what.words)]));
    const sum = (what.buttons || []).map(([text, hint, act]) => { const b = el('button', 'quiet', text); if (hint) b.title = hint; b.onclick = act; return b; });
    foot.replaceChildren(...(what.more ? [el('span', 'dim grow', what.more)] : []), ...sum);
  }
  return { show };
}

/** what the view says when a part built by hand can't be drawn yet. stop: stopping() of next_build.js. seen: an earlier form of the part is in the view.
 *  A block that nothing is cut into has nothing red on its form */
export function stopSaid(stop, seen = false) {
  const bare = stop.i < 0 && !stop.key;
  if (seen) return bare ? 'The part as it was. Add a hole or a pocket' : 'The part as it was: what is red can\'t be made';
  return bare ? 'The part comes when a hole or a pocket is on it' : 'The part comes when nothing is red';
}
