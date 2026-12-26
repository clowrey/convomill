// next_doing.js - what is being made, over all sections: the steps one after the other, a tick at each that is done, the seconds, how far it is, and
// what has been worked out so far, in numbers. It has its whole room from the beginning (.long in next_sections.css), so that nothing under it moves. The names are those that the planner says with say(share, words) and the part's engine while it starts; the numbers are the planner's own (part_tally.js).

const MOST = 2;            // lines for the steps that are done: when there are more, the first line counts them
const SHORT = /^(?:Reading|Loading) /;          // done in a moment. Whatever else is made gets its whole room at once, so that nothing on the page moves while it is made
/** a step's name without how far it is: "Loading Python, 30 %" is one step, not a hundred */
export const nameOf = (words) => String(words || '').replace(/, (?:\d+ %|\d+ of \d+|try \d+)$/, '');
/** How far it is, from one thing said to the next: {share, words, count}. The share never goes back */
export const farther = (was, share, words, count) => ({ share: Math.max(share, was ? was.share : 0), words, ...(count || (was && was.count) ? { count: count || was.count } : {}) });
const many = (n, one, more) => [n.toLocaleString('en-US'), n === 1 ? one : more];
/** The numbers as they stand in the box: [[what, number, word]]. count: tally of part_tally.js, before: what the jobs before this one have done for the same program */
export function figuresOf(count, before = null) {
  const all = (k) => count[k] + (before ? before[k] : 0);
  return !count ? [] : [['moves', 'move'], ['cuts', 'cut'], ['plans', 'plan']].map(([k, one]) => [k, ...many(all(k), one, k)]).concat([['side', count.sides > 1 ? `side ${count.side} of ${count.sides}` : '', '']]);
}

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
  let job = null, begun = 0, steps = [], title = '', drawn = '', timer = 0, share = 0, count = null, before = null, round = false, pressed = [];
  // (what changes many times a second is not read out: the steps are)
  const quiet = (e) => { e.setAttribute('aria-hidden', 'true'); return e; };
  const head = el('span'), secs = quiet(el('span', 'dim')), pct = quiet(el('b', 'pct')), bar = quiet(el('div', 'bar1')), full = el('i'), list = el('ul'), nums = quiet(el('div', 'nums')), foot = el('div', 'extras'), room = el('div', 'room'), cells = new Map(), at = quiet(el('span'));
  bar.append(full);
  nums.title = 'What has been worked out so far, also for what was only tried';
  const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
  /** the bar and the numbers. far: {share, count}, or nothing: then they stay as they are */
  function measure(far) {
    if (far && far.share > share) share = far.share;
    if (far && far.count) {
      // (another job for the same program counts from nothing: it goes on from here)
      if (count && count.job !== far.count.job) before = Object.fromEntries(['moves', 'cuts', 'plans'].map((k) => [k, count[k] + (before ? before[k] : 0)]));
      // (another way to hold it goes through its sides anew: that is no step back, so from then on they aren't told)
      round ||= !!count && (far.count.side < count.side || (count.sides > 0 && far.count.sides !== count.sides));
      count = far.count;
    }
    bar.hidden = pct.hidden = !share;
    nums.hidden = !count;
    const p = Math.min(99, Math.floor(100 * share));
    put(pct, `${p} %`);
    if (full.style.width !== `${p}%`) full.style.width = `${p}%`;
    for (const [id, n, word] of figuresOf(count && round ? { ...count, side: 0, sides: 0 } : count, before)) {
      let c = cells.get(id);
      if (!c) { const e = el('span', `n-${id}`); c = { e, n: el('b'), word: el('span') }; e.append(c.n, ' ', c.word); cells.set(id, c); nums.append(e); }
      put(c.n, n); put(c.word, word);
    }
  }
  const tick = () => { const s = Math.round((now() - begun) / 1000), text = s > 1 ? `${s} s` : ''; if (secs.textContent !== text) secs.textContent = text; };
  /** what: null when nothing is being made, else {job: another one begins anew, title, words, far: farther()'s, buttons: [[text, title, act]], more: a line under it} */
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
      [job, begun, steps, title, drawn, share, count, before, round, pressed] = [what.job, now(), [], '', '', 0, null, null, false, []];
      const top = el('p', 'top1');
      top.append(head, ' ', secs, ' ', pct);
      nums.replaceChildren(); cells.clear();
      box.classList.remove('long');
      box.replaceChildren(top, bar, room, foot);
      box.hidden = false;
      timer = every(tick);
      tick();
    }
    steps = stepsWith(steps, what.title, what.words, title);
    title = what.title;
    if (!SHORT.test(title)) box.classList.add('long');
    measure(what.far);
    const how = String(what.words || '').slice(nameOf(what.words).length);
    put(at, how);
    const said = JSON.stringify([title, steps, !!how, what.more || '', (what.buttons || []).map((b) => b[0])]);
    if (said === drawn) return;
    drawn = said;
    head.textContent = title;
    const now1 = (name) => { const e = el('li', 'now', name); if (how) e.append(at); return e; };
    const done = steps.filter((s) => s.done), cur = steps.at(-1), hidden = done.length > MOST ? done.length - MOST + 1 : 0;
    list.replaceChildren(...(hidden ? [el('li', 'done', `${hidden} more`)] : []), ...done.slice(hidden).map((s) => el('li', 'done', s.name)), ...(cur.name === title ? [] : [now1(nameOf(what.words))]));
    // (a button that can't be pressed any more leaves its place empty)
    const has = what.buttons || [], gone = !has.length && pressed.length > 0, more = what.more ? [el('span', 'dim grow', what.more)] : [];
    if (!gone) pressed = has;
    const sum = pressed.map(([text, hint, act]) => { const b = el('button', 'quiet', text); if (hint) b.title = hint; if (gone) { b.disabled = true; b.style.visibility = 'hidden'; } else b.onclick = act; return b; });
    room.replaceChildren(list, ...(sum.length ? [] : more), nums);
    foot.replaceChildren(...(sum.length ? more : []), ...sum);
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
