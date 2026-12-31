// next_sections.js - the frame round the page: the bar at the top with its three steps (1 Part, 2 Cuts, 3 Program), the menu, and the one line that says in
// every section what is wrong or not made yet. What stands where is said in page.html: every box is an element of its own, and page.js fills it wherever it
// stands. How the frame looks: next_sections.css.

/** Which of the three steps is lit. view: what the panel shows (page.js), level: the section, or the Python page that belongs to the first one; '': none, the panel shows something else */
export const stepOf = (view, level) => (view === 'ready' ? 'gcode' : view !== 'make' ? '' : level === 'python' || level === 'new' ? 'idea' : level);

/** 2 Cuts and 3 Program while a new part is begun: there is nothing in them yet */
export const NOT_YET = 'There is nothing to see there yet: make the part first';

/**
 * The one line: {text, tone: 'done' | 'bad' | 'wait'}, or null. A press on it leads to 1 Part, where it is said in full.
 * q: {level, finished: a cut has just ended, card: what is on the card that is no program yet, or '', busy: it is being made, typed: [what is typed and not made yet],
 *     failed: why the last change could not be made, wrong: [what the card says of its tools], verdict: the check of the cut, {ok, text}}
 */
export function lineFor({ level, finished = false, card = '', busy = false, typed = [], wrong = [], verdict = null }) {
  if (busy) return null;                         // (what is being made stands over it)
  if (finished) return { text: 'Done. Take the part out.', tone: 'done' };
  if (card) return level === 'idea' ? null : { text: `Not made yet: ${card}`, tone: 'bad' };
  const list = typed.length ? [`Not made yet: ${typed.join(', ')}`] : [];
  // (1 Part says the rest in full)
  if (level !== 'idea') {
    if (wrong.length) list.push(wrong.length > 1 ? `${wrong[0]}, and ${wrong.length - 1} more` : wrong[0]);
    else if (verdict && verdict.ok !== true) list.push(verdict.text);
  }
  return list.length ? { text: list.join('. '), tone: typed.length || wrong.length || verdict.ok === false ? 'bad' : 'wait' } : null;
}

/**
 * The bar and its menu. go(level): a step was pressed; opened(): the menu is about to be seen.
 * Gives {mark(view, level), menu(on)}
 */
export function createTop({ go, opened = () => {}, doc = document, win = window }) {
  const $ = (id) => doc.getElementById(id), steps = [...doc.querySelectorAll('#levels button')], menu = $('menu'), more = $('b-more'), views = $('top-views'), beside = more.previousElementSibling === views ? views.previousElementSibling : null;
  for (const b of steps) b.onclick = () => go(b.dataset.level);

  function show(on, back = false) {
    if (on) opened();
    menu.hidden = !on;
    more.setAttribute('aria-expanded', String(on));
    more.classList.toggle('on', on);
    if (!on && back) more.focus();
  }
  more.onclick = () => show(menu.hidden);
  // (a choice in it leaves it open, a button that leads somewhere shuts it)
  menu.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button, #menu > a'); if (b && !b.closest('.seg')) show(false); });
  doc.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !more.contains(e.target)) show(false); }, true);
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); show(false, true); } }, true);

  // on a phone Tools and Machine stand in the menu, so that the bar stays one row
  const narrow = win.matchMedia('(max-width: 760px)');
  const place = () => { if (narrow.matches) menu.prepend(views); else if (beside) beside.after(views); show(false); };
  narrow.addEventListener('change', place);
  if (narrow.matches) place();

  const full = $('b-full');
  if (doc.fullscreenEnabled) {
    full.hidden = false;
    full.onclick = () => (doc.fullscreenElement ? doc.exitFullscreen() : doc.documentElement.requestFullscreen()).catch(() => {});
    doc.addEventListener('fullscreenchange', () => { full.textContent = doc.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
  }
  return {
    mark(view, level) {
      const at = stepOf(view, level);
      for (const b of steps) { const on = b.dataset.level === at; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); }
    },
    menu: show,
    /** 2 Cuts and 3 Program have nothing in them yet, and say so */
    grey(on) { for (const b of steps) { if (b.dataset.level === 'idea') continue; b.classList.toggle('wait', on); if (on) { if (!b.dataset.says) b.dataset.says = b.getAttribute('title') || ''; b.setAttribute('title', NOT_YET); b.setAttribute('aria-disabled', 'true'); } else if (b.dataset.says) { b.setAttribute('title', b.dataset.says); b.removeAttribute('aria-disabled'); } } },
  };
}
