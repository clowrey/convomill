// next_help.js - help inside the page: a quiet "?" beside what it is about, which opens the handbook (handbook.html) at that page, and twenty words that
// say in one sentence what they mean when they are tapped, or when the mouse rests on them.
// It looks at what the page has drawn and adds to it; nothing else has to know of it: startHelp() is all that page.js calls. A word is marked in few
// places (WHERE), once in each, never in a button, and never more than three in one place.

/** [the word's name in the handbook (its dt is w-NAME), what it looks like in a text, what it means: the handbook's own first sentence, the page that has more] */
export const WORDS = [
  ['floating', /\bfloating holders?\b/i, 'A holder for taps that gives a little up and down, so that the tap follows its own thread and doesn\'t break.', 't-tap'],
  ['holder', /\bholders?\b/i, 'What sits in the spindle and grips the tool: the further the tool sticks out of it, the more it bends.', 'holder'],
  ['offset', /\bwork offset\b/i, 'One of the machine\'s nine places to keep a zero, named G54, G55 and so on: with one block it is always the first.', 'zero'],
  ['finder', /\bedge finder\b/i, 'A pin with a tip that jumps aside when it touches, to find out where a side of the block is.', 'sides'],
  ['table', /\btool table\b/i, 'The machine\'s list of tools: the number, the width and the length of each, T1, T2 and so on.', 'shop'],
  ['threadmill', /\bthread mill(?:s|ed|ing)?\b/i, 'A small cutter that goes round in a hole and cuts its thread bit by bit.', 't-threadmill'],
  ['hss', /\bhigh-speed steel\b/i, 'A tough steel for cutters, cheaper and slower than carbide.', 'carbide'],
  ['carbide', /\bcarbide\b/i, 'A very hard material for cutters, much faster than high-speed steel, but it chips easily.', 'carbide'],
  ['home', /\bhomed?\b/i, 'The machine\'s own starting point, found once after it is switched on, so that it knows where it is and how far it can go.', 'home'],
  ['jog', /\bjog\b/i, 'To move the machine by hand with its buttons, a step at a time or as long as one is held.', 'by-hand'],
  ['zero', /\bzero\b/i, 'The one point of the block from which the program counts every distance.', 'zero'],
  ['stock', /\bstock\b/i, 'The block of metal before it is cut.', 'vise'],
  ['jaws', /\bjaws?\b/i, 'The two parts of a vise that grip the block.', 'vise'],
  ['tabs', /\btabs\b/i, 'Small bridges that hold the part in its block until the end, about a quarter inch wide: you saw them through afterwards.', 'clamps'],
  ['rapid', /\brapids?\b/i, 'The quick moves between the cuts, through the air.', 'cutting'],
  ['feed', /\bfeed\b/i, 'How fast the tool goes through the metal, in inches or millimetres a minute.', 'speed'],
  ['spindle', /\bspindle\b/i, 'The part of the machine that turns the tool.', 'speed'],
  ['coolant', /\bcoolant\b/i, 'What cools the tool, makes it slide and washes the chips out.', 'coolant'],
  ['reamer', /\bream(?:er|ed)?\b/i, 'A tool that takes a drilled hole to its exact size.', 't-reamer'],
  ['gcode', /\bG-code\b/i, 'The language the machine reads: every move as a line of letters and numbers.', 'words'],
];
/** the page for each step of Get ready, by its name */
export const STEPS = [[/^Power/, 'estop'], [/^Home/, 'home'], [/^Check/, 'check'], [/^(Tools|Other tools)/, 'shop'], [/^Carbide/, 'carbide'], [/^Stock/, 'vise'], [/^Your vise$/, 'turn'], [/ up$/, 'turn'], [/^Its zero/, 'turn'], [/^(Work offset|Zero)/, 'zero'], [/ length$/, 'lengths']];
/** where words are marked */
export const WHERE = ['#checks li.open > p', '#card > p', '#hints > p', '#by-hand .lbl', '#ovr-rapid'];
const MOST = 3, LONG = 2;            // words in one place, and in one text

/** the words in a text: [{at, long, word: its name}], in their order; known: names that are not marked again */
export function wordsIn(text, known = new Set(), most = LONG) {
  const got = [];
  for (const [word, form] of WORDS) {
    if (known.has(word)) continue;
    const m = form.exec(text);
    if (m && !got.some((q) => m.index < q.at + q.long && q.at < m.index + m[0].length)) got.push({ at: m.index, long: m[0].length, word });
  }
  return got.sort((a, b) => a.at - b.at).slice(0, most);
}
/** the page for what the card says is wrong */
export const pageFor = (text) => (/can't be (made|used)|^Not made|tool table|in the shop|^None of|missing/i.test(text) ? 'refused' : 'check');

export function startHelp(doc = document, win = window) {
  const $ = (id) => doc.getElementById(id), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  // ---- the handbook, beside the panel; on a phone over it. The header with E-STOP and the button that stops a cut stay free
  let box = null, frame = null;
  const isOpen = () => !!box && !box.hidden;
  function open(page = 'contents') {
    hush();
    if ($('report')) $('report').hidden = true;             // (next_report.js: it stands in the same place)
    if (!box) {
      box = el('section');
      box.setAttribute('id', 'help');
      box.setAttribute('aria-label', 'Handbook');
      const shut = el('button', 'out', 'Close'), bar = el('div', 'bar');
      shut.type = 'button';
      shut.onclick = close;
      bar.append(el('h2', '', 'Handbook'), el('span', 'grow'), shut);
      frame = el('iframe');
      frame.setAttribute('title', 'Handbook');
      frame.setAttribute('src', `handbook.html#${page}`);
      frame.onload = () => { try { frame.contentDocument.addEventListener('keydown', escape); } catch { /* its own page did not come */ } };
      box.append(bar, frame);
      $('main').append(box);
    } else {
      try { frame.contentWindow.location.replace(`handbook.html#${page}`); } catch { frame.setAttribute('src', `handbook.html#${page}`); }
      box.hidden = false;
    }
    if (top) top.setAttribute('aria-expanded', 'true');
  }
  function close() {
    hush();
    if (box) box.hidden = true;
    if (top) top.setAttribute('aria-expanded', 'false');
  }
  const ask = (page, about, cls = 'quiet help') => {
    const b = el('button', cls, '?');
    b.type = 'button';
    b.title = `Help: ${about}`;
    b.setAttribute('aria-label', b.title);
    b.setAttribute('data-page', page);
    b.onclick = (e) => { e.stopPropagation(); e.preventDefault(); open(page); };
    return b;
  };
  // the whole book, from the menu
  const top = $('b-help');
  if (top) top.onclick = () => (isOpen() ? close() : open());
  if ($('tl-close')) $('tl-close').before(ask('tools', 'which tool does what'));
  if ($('jog-here')) $('jog-here').before(ask('by-hand', 'moving it by hand'));

  // ---- a word's meaning, in a small box under it
  let says = null, sayer = null, timer = 0;
  function hush() { win.clearTimeout(timer); if (says) says.hidden = true; if (sayer) sayer.setAttribute('aria-expanded', 'false'); sayer = null; }
  function tell(span) {
    const [, , text, page] = WORDS.find(([w]) => w === span.dataset.word);
    hush();
    if (!says) {
      says = el('div');
      says.setAttribute('id', 'word-says');
      says.setAttribute('role', 'status');
      says.addEventListener('pointerenter', () => win.clearTimeout(timer));
      says.addEventListener('pointerleave', leave);
      doc.body.append(says);
    }
    const more = el('button', 'quiet', 'More');
    more.type = 'button';
    more.onclick = () => open(page);
    says.replaceChildren(el('span', '', text), more);
    says.hidden = false;
    sayer = span;
    span.setAttribute('aria-expanded', 'true');
    // inside the middle part: never over E-STOP, nor over the button that stops a cut
    const r = span.getBoundingClientRect(), all = $('main').getBoundingClientRect(), own = says.getBoundingClientRect();
    says.style.left = `${Math.max(8, Math.min(r.left, all.right - own.width - 8))}px`;
    says.style.top = `${Math.max(all.top + 4, r.bottom + 6 + own.height > all.bottom ? r.top - own.height - 6 : r.bottom + 6)}px`;
  }
  const leave = (e) => { if (e.pointerType === 'mouse') { win.clearTimeout(timer); timer = win.setTimeout(hush, 300); } };
  function wordEl(word, text) {
    const s = el('span', 'word', text);
    s.setAttribute('data-word', word);
    s.setAttribute('role', 'button');
    s.setAttribute('tabindex', '0');
    s.setAttribute('aria-expanded', 'false');
    s.onclick = (e) => { e.stopPropagation(); e.preventDefault(); if (sayer === s && !s.rests) hush(); else { s.rests = false; tell(s); } };
    s.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); s.onclick(e); } };
    s.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; win.clearTimeout(timer); timer = win.setTimeout(() => { if (s.isConnected) { tell(s); s.rests = true; } }, 350); });
    s.addEventListener('pointerleave', leave);
    return s;
  }
  /** marks the words in one text that stands on the page; known: those that are marked beside it already */
  function mark(p, known) {
    for (const node of [...p.childNodes]) {
      if (node.nodeType !== 3 || known.size >= MOST) continue;
      const text = node.textContent, got = wordsIn(text, known, Math.min(LONG, MOST - known.size));
      if (!got.length) continue;
      const parts = [];
      let at = 0;
      for (const q of got) { known.add(q.word); if (q.at > at) parts.push(text.slice(at, q.at)); parts.push(wordEl(q.word, text.slice(q.at, q.at + q.long))); at = q.at + q.long; }
      if (at < text.length) parts.push(text.slice(at));
      node.replaceWith(...parts);
    }
  }
  /** what the page has drawn anew gets its words and its "?" */
  function look() {
    if (sayer && !sayer.isConnected) hush();
    for (const where of WHERE) {
      const found = [...doc.querySelectorAll(where)], known = new Set(found.flatMap((p) => [...p.querySelectorAll('.word')].map((w) => w.dataset.word)));
      for (const p of found) if (!p.querySelector('.word') && !p.classList.contains('src')) mark(p, known);
    }
    for (const li of doc.querySelectorAll('#checks li.open')) {
      const name = li.querySelector('.item b');
      if (!name || li.querySelector('.help')) continue;
      const at = STEPS.find(([is]) => is.test(name.textContent));
      li.querySelector('.item').after(ask(at ? at[1] : 'ready', name.textContent));
    }
    const begin = doc.querySelector('#begin > .bar');
    if (begin && !begin.querySelector('.help')) begin.append(ask('describe', 'beginning a new part'));
    const bad = doc.querySelector('#card > .verdict.bad');
    if (bad && !doc.querySelector('#card .help')) bad.append(ask(pageFor(bad.textContent), 'what to do about it'));
  }
  const seen = new win.MutationObserver(look);
  for (const id of ['checks', 'card', 'hints', 'by-hand', 'begin']) if ($(id)) seen.observe($(id), { childList: true, subtree: true });
  look();

  // ---- out of the way again
  const escape = (e) => { if (e.key !== 'Escape') return; if (says && !says.hidden) hush(); else if (isOpen()) close(); };
  doc.addEventListener('keydown', escape);
  doc.addEventListener('pointerdown', (e) => { if (sayer && !(e.target.closest && e.target.closest('#word-says, .word'))) hush(); }, true);
  doc.addEventListener('scroll', hush, true);
  if ($('b-play')) $('b-play').addEventListener('click', close);          // the cut is to be seen
  // on a phone it lies over all: when the page goes somewhere else, as at the start of a cut, that is to be seen
  const main = $('main');
  if (main) new win.MutationObserver(() => { if (win.innerWidth <= 760) close(); else hush(); }).observe(main, { attributes: true, attributeFilter: ['data-view', 'data-section'] });
  return { open, close, look, isOpen };
}
