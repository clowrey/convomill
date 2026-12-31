// The frame round the new page (page/next_sections.js, next_doing.js, next_pick.js and the order in page.html): the three steps, the menu, the one line that
// is seen in every section, the steps with ticks while something is made, and which cut a press in the 3D view means.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPage } from '../helpers/fake_page.mjs';
import { stepOf, lineFor, createTop, NOT_YET } from '../../page/next_sections.js';
import { stepsWith, nameOf, createDoing, farther, figuresOf } from '../../page/next_doing.js';
import { moveAt, onLevel } from '../../planner/read-program/next_pick.js';
import { startLogin } from '../../page/login.js';

const read = (name) => fs.readFileSync(fileNamed(name), 'utf8'), html = read('page.html');
const page = () => { const { document: doc } = createPage(html); return { doc, $: (id) => doc.getElementById(id) }; };

test('every element that page.js looks up is on the page, once', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]), made = new Set(['login', 'who', 'help', 'w', 'g']);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of new Set([...read('page.js').matchAll(/(?:\$|press|setText)\('([a-z][\w-]*)'/g)].map((m) => m[1]))) assert.ok(ids.includes(id) || made.has(id), id);
});

test('each box stands in one section, and what is said everywhere in none', () => {
  const { $ } = page(), of = (id) => { const l = $(id).closest('.level'); return l && l.dataset.for; };
  for (const [level, list] of Object.entries({ idea: ['card', 'block', 'shelf-piece', 'sizes', 'copies', 'nest', 'bodies', 'ai-form', 'begin-in', 'b-python'], new: ['new'], cuts: ['cut-tools', 'ways', 'hints', 'cuts', 'tight', 'sides', 'held', 'job'], gcode: ['day', 'shelf-done', 'times', 'tools', 'files', 'price', 'runs', 'measure', 'photos', 'steps', 'ng', 'typed'] })) for (const id of list) assert.equal(of(id), level, id);
  for (const id of ['begin', 'begin-foot', 'doing', 'made', 'before', 'said']) { assert.equal(of(id), null, id); assert.equal($(id).closest('.tab').dataset.for, 'make'); }
  assert.deepEqual($('ways').parentElement.children.slice(0, 2).map((e) => e.id), ['cut-tools', 'ways']);          // at the top of the cuts: the tools it takes, then ways to make it
  // what is seldom needed is in the menu, and there alone
  assert.ok($('b-help').closest('#menu') && $('b-shop').closest('#menu') && $('b-papers').closest('#menu') && $('b-shelf').closest('#menu') && $('b-first').closest('#menu') && $('b-full').closest('#menu'));
  assert.equal($('tl-shop').closest('.tab').dataset.for, 'shop');
  assert.deepEqual($('top').children.map((e) => e.id || e.className), ['logo', 'prog-btn', 'b-save', 'b-lib', 'b-new', 'levels', 'grow', 'top-views', 'b-more', 'b-estop']);
});

function bar(phone = false) {
  const { doc, $ } = page(), heard = [], went = [];
  const narrow = { matches: phone, addEventListener: (_n, f) => heard.push(f) };
  const top = createTop({ go: (l) => went.push(l), doc, win: { matchMedia: () => narrow } });
  return { doc, $, top, went, turn(on) { narrow.matches = on; for (const f of heard) f(); } };
}
test('the steps: one press each, and the one that is open is lit and said', () => {
  const p = bar(), steps = p.doc.querySelectorAll('#levels button'), lit = () => steps.filter((b) => b.getAttribute('aria-current') === 'step').map((b) => b.dataset.level);
  for (const b of steps) b.click();
  assert.deepEqual(p.went, ['idea', 'cuts', 'gcode']);
  assert.deepEqual(steps.map((b) => b.textContent), ['1 Part', '2 Cuts', '3 Program']);
  for (const [view, level, at] of [['make', 'cuts', ['cuts']], ['make', 'python', ['idea']], ['ready', 'idea', ['gcode']], ['machine', 'idea', []], ['tools', 'cuts', []]]) { p.top.mark(view, level); assert.deepEqual(lit(), at); }
  assert.equal(stepOf('shop', 'idea'), '');
  assert.equal(stepOf('make', 'new'), 'idea');
  // while a new part is begun the other two say that there is nothing in them yet
  const says = steps[1].getAttribute('title');
  p.top.grey(true);
  assert.deepEqual(steps.map((b) => b.classList.contains('wait')), [false, true, true]);
  assert.equal(steps[1].getAttribute('title'), NOT_YET);
  p.top.grey(false);
  assert.deepEqual([steps[1].classList.contains('wait'), steps[1].getAttribute('title')], [false, says]);
});
test('the menu: opened and shut by its button, shut by Esc, by a press beside it and by what leads elsewhere', () => {
  const p = bar(), menu = p.$('menu'), more = p.$('b-more'), open = () => { more.click(); assert.equal(menu.hidden, false); assert.equal(more.getAttribute('aria-expanded'), 'true'); };
  assert.ok(menu.hidden);
  open(); more.click(); assert.ok(menu.hidden);
  open(); p.doc.activeElement = null; p.$('b-shop').fire('keydown', { key: 'Escape' }); assert.ok(menu.hidden); assert.equal(p.doc.activeElement, more);
  open(); p.$('view3d').fire('pointerdown'); assert.ok(menu.hidden);
  open(); p.$('menu-units').querySelector('button').click(); assert.equal(menu.hidden, false);
  // G-code or conversational is said there too, once for the machine
  assert.deepEqual([...p.$('menu-kind').querySelectorAll('button')].map((b) => b.dataset.kind), ['ngc', 'dp']);
  p.$('b-shop').click(); assert.ok(menu.hidden);
});
test('on a phone Tools and Machine are in the menu, and come back into the bar on a wide screen', () => {
  const p = bar(true);
  assert.equal(p.$('b-tools').closest('#menu').id, 'menu');
  p.turn(false);
  assert.equal(p.$('b-machine').closest('#top').id, 'top');
  assert.equal(p.$('top-views').nextElementSibling.id, 'b-more');
  p.turn(true);
  assert.equal(p.$('menu').firstElementChild.id, 'top-views');
});

test('the one line: what is wrong or not made yet, in the sections that do not say it in full', () => {
  const bad = { ok: false, text: 'Cuts 0.020 in too deep' };
  assert.equal(lineFor({ level: 'idea', verdict: bad }), null);
  assert.deepEqual(lineFor({ level: 'cuts', verdict: bad }), { text: bad.text, tone: 'bad' });
  assert.equal(lineFor({ level: 'gcode', verdict: { ok: true, text: 'The cut matches the part' } }), null);
  assert.equal(lineFor({ level: 'gcode', verdict: { ok: null, text: 'Not checked' } }).tone, 'wait');
  assert.deepEqual(lineFor({ level: 'gcode', typed: ['the new sizes'], verdict: bad }), { text: `Not made yet: the new sizes. ${bad.text}`, tone: 'bad' });
  assert.equal(lineFor({ level: 'idea', typed: ['the new sizes'] }).text, 'Not made yet: the new sizes');
  assert.equal(lineFor({ level: 'cuts', wrong: ['T5 is not in the shop', 'T7 is not in the shop'], verdict: bad }).text, 'T5 is not in the shop, and 1 more');
  assert.equal(lineFor({ level: 'cuts', card: 'PLATE.dxf', verdict: bad }).text, 'Not made yet: PLATE.dxf');
  assert.equal(lineFor({ level: 'cuts', card: 'PLATE.dxf', busy: true }), null);
  assert.equal(lineFor({ level: 'cuts', finished: true, verdict: bad }).tone, 'done');
});

test('steps with ticks: each name once, how far it is changes no name', () => {
  assert.equal(nameOf('Loading Python, 30 %'), 'Loading Python');
  let s = [];
  const at = (...a) => { s = stepsWith(s, ...a); return s.map((q) => `${q.done ? '+' : ''}${q.name}`).join(); };
  assert.equal(at('Reading', ''), 'Reading');
  assert.equal(at('Reading', 'Loading Python, 10 %', 'Reading'), 'Loading Python');
  assert.equal(at('Reading', 'Loading Python, 90 %', 'Reading'), 'Loading Python');
  assert.equal(at('Making', '', 'Reading'), '+Loading Python,Making');
  assert.equal(at('Making', 'Pockets', 'Making'), '+Loading Python,Pockets');
  assert.equal(at('Making', 'Edges', 'Making'), '+Loading Python,+Pockets,Edges');
  assert.equal(at('Making', 'Pockets', 'Making'), '+Loading Python,+Edges,Pockets');
});
test('what is being made: the seconds, a button to stop, and gone when it is done', () => {
  const { doc, $ } = page(), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  let t = 0, beat = null, stopped = 0;
  const doing = createDoing($('doing'), { el, now: () => t, every: (f) => { beat = f; return 1; }, stop: () => { beat = null; } });
  const what = (words) => ({ job: 'a', title: 'Making the program', words, buttons: [['Stop', '', () => { stopped += 1; }]] });
  doing.show(null);
  doing.show(what(''));
  doing.show(what('Planning its pockets'));
  doing.show(what('Planning its edges'));
  assert.equal($('doing').hidden, false);
  assert.deepEqual($('doing').querySelectorAll('li').map((q) => [q.className, q.textContent]), [['done', 'Planning its pockets'], ['now', 'Planning its edges']]);
  t = 4000; beat();
  assert.match($('doing').textContent, /^Making the program 4 s/);
  $('doing').querySelector('button').click();
  assert.equal(stopped, 1);
  doing.show({ job: 'b', title: 'Making it', words: '' });
  assert.equal($('doing').querySelectorAll('li').length, 0);
  doing.show(null);
  assert.deepEqual([$('doing').hidden, beat], [true, null]);
});

test('what is being made: how far it is never goes back, and what was worked out stands there in numbers', () => {
  const { doc, $ } = page(), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const doing = createDoing($('doing'), { el, now: () => 0, every: () => 1, stop: () => {} }), one = (cls) => $('doing').querySelector(`.${cls}`), nums = () => one('nums').children.map((q) => q.textContent.trim());
  let far = null;
  const say = (words, share, count) => { if (share !== undefined) far = farther(far, share, words, count); doing.show({ job: 'a', title: 'Making it', words, far }); };
  // (nothing is known yet of how far it is: no number for that is made up)
  say('Loading Python, 30 %');
  assert.deepEqual([one('bar1').hidden, one('pct').hidden, one('nums').hidden, $('doing').querySelector('.now').textContent], [true, true, true, 'Loading Python, 30 %']);
  const count = { job: 1, moves: 12430, cuts: 9, plans: 1, side: 1, sides: 3 };
  say('Planning its pockets, 3 of 12', 0.31, count);
  assert.deepEqual([one('bar1').hidden, one('pct').textContent, one('bar1').children[0].style.width, $('doing').querySelector('.now').textContent], [false, '31 %', '31%', 'Planning its pockets, 3 of 12']);
  assert.deepEqual(nums(), ['12,430 moves', '9 cuts', '1 plan', 'side 1 of 3']);
  const row = $('doing').querySelector('.now');
  say('Planning its pockets, 4 of 12', 0.2, { ...count, moves: 12431, side: 2 });
  assert.equal($('doing').querySelector('.now'), row, 'the same step: only its number is another one');
  assert.deepEqual([one('pct').textContent, row.textContent, nums()[0], nums()[3]], ['31 %', 'Planning its pockets, 4 of 12', '12,431 moves', 'side 2 of 3']);
  // the next job for the same program counts from nothing, and what it is called is another title with no share of its own
  say('Looking for what costs least', 0.9, { job: 2, moves: 69, cuts: 1, plans: 1, side: 0, sides: 0 });
  assert.deepEqual(nums(), ['12,500 moves', '10 cuts', '2 plans', '']);
  doing.show({ job: 'a', title: 'Loading the program', words: '' });
  assert.deepEqual([one('pct').textContent, nums()[0]], ['90 %', '12,500 moves']);
  // what changes all the time is not read out
  for (const q of ['bar1', 'nums', 'pct', 'dim']) assert.equal(one(q).getAttribute('aria-hidden'), 'true', q);
  assert.equal(row.children[0].getAttribute('aria-hidden'), 'true');
  // another program begins at nothing
  doing.show({ job: 'b', title: 'Making it', words: '' });
  assert.deepEqual([one('bar1').hidden, one('nums').hidden], [true, true]);
  assert.deepEqual([figuresOf(null), nameOf('Trying it with fewer tools, try 12'), nameOf('Planning its pockets, 3 of 12')], [[], 'Trying it with fewer tools', 'Planning its pockets']);
});

test('what is being made: the sides are told once, not again for each other way to hold it', () => {
  const { doc, $ } = page(), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const doing = createDoing($('doing'), { el, now: () => 0, every: () => 1, stop: () => {} });
  const side = (job, n, sides, moves) => { doing.show({ job: 'a', title: 'Making it', words: 'Planning its edges', far: { share: 0.5, words: '', count: { job, moves, cuts: 1, plans: 1, side: n, sides } } }); return $('doing').querySelector('.nums').children.map((q) => q.textContent.trim()).at(-1); };
  assert.deepEqual([side(1, 0, 0, 1), side(1, 1, 2, 2), side(1, 2, 2, 3), side(1, 2, 2, 4)], ['', 'side 1 of 2', 'side 2 of 2', 'side 2 of 2']);
  assert.deepEqual([side(1, 1, 2, 5), side(1, 2, 2, 6), side(2, 0, 0, 1), side(2, 1, 3, 2)], ['', '', '', '']);
  assert.match($('doing').textContent, /8 moves/);
  doing.show({ job: 'b', title: 'Making it', words: '' });
  assert.equal($('doing').querySelector('.nums').children.length, 0);
});
test('what is being made: the box has its whole room at once, and nothing in it takes a line away or adds one', () => {
  const { doc, $ } = page(), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const doing = createDoing($('doing'), { el, now: () => 0, every: () => 1, stop: () => {} }), lines = () => $('doing').querySelectorAll('li').map((q) => q.textContent), stop = () => $('doing').querySelector('button'), long = () => $('doing').classList.contains('long');
  let stopped = 0;
  const what = (words, more = {}) => ({ job: 'a', title: 'Making the program', words, buttons: [['Stop', '', () => { stopped += 1; }]], ...more });
  doing.show(what('', { title: 'Reading the drawing', job: 'r' }));
  assert.equal(long(), false, 'what is done in a moment needs no room for steps');
  doing.show(what(''));
  assert.equal(long(), true);
  for (const s of ['One', 'Two', 'Three']) doing.show(what(s));
  assert.deepEqual(lines(), ['One', 'Two', 'Three']);
  for (const s of ['Four', 'Five', 'Six']) { doing.show(what(s)); assert.equal(lines().length, 3); }
  assert.deepEqual(lines(), ['4 more', 'Five', 'Six']);
  // no Stop from here on: its place stays, and it can't be pressed
  doing.show(what('', { title: 'Loading the program', buttons: [] }));
  assert.deepEqual([long(), stop().style.visibility, stop().disabled], [true, 'hidden', true]);
  stop().click();
  assert.equal(stopped, 0);
  doing.show(what('One', { job: 'b' }));
  stop().click();
  assert.deepEqual([stop().style.visibility || '', stopped], ['', 1]);
  // the next one has none of it, and what it says beside takes the room of the steps
  doing.show({ job: 'c', title: 'Making it', words: 'Loading Python, 30 %', more: 'Only the first part takes this long' });
  assert.deepEqual([stop(), $('doing').querySelector('.room .dim').textContent, $('doing').querySelector('.extras').children.length], [null, 'Only the first part takes this long', 0]);
});

test('a place in the view: the hole, the floor and the wall of a pocket, the last cut of two, nothing beside them', () => {
  const m = (tool, start, end, type = 'cut') => ({ tool, start, end, type }), table = { 1: 0.5, 2: 0.25 };
  const segs = [m(1, [0, 0, -0.2], [2, 0, -0.2]), m(1, [0, 0, -0.4], [2, 0, -0.4]), m(2, [3, 1, 0.1], [3, 1, -0.5]), m(2, [3, 1, 0.1], [3, 1, 0.5], 'rapid'), m(1, [0, 0, -0.4], [2, 0, -0.4]),
    { ...m(2, [6, 0, -0.3], [6, 0, -0.3]), points: [...Array(33).keys()].map((i) => [5 + Math.cos(i * Math.PI / 16), Math.sin(i * Math.PI / 16), -0.3]) }];
  const at = (...p) => moveAt(p, segs, table);
  assert.equal(at(1, 0.1, -0.4), 4);                  // the floor: cut twice, the last one counts
  assert.equal(at(1, 0.25, -0.3), 4);                 // its wall
  assert.equal(at(3.125, 1, -0.3), 2);                // the wall of the hole
  assert.equal(at(3, 1, 0), 2);                       // looked at from above
  assert.equal(at(4, 0.875 * 0, -0.3), 5);            // a way round, in short pieces
  assert.equal(at(1, 1, 0), -1);
  assert.equal(at(1, 0, 0), -1);                      // over the pocket, on nothing
  assert.deepEqual(onLevel({ o: [0, 0, 5], dir: [0, 0.6, -0.8] }, 1), [0, 3, 1]);
  assert.equal(onLevel({ o: [0, 0, 5], dir: [0, 0, 1] }, 1), null);
});

test('Log out is in the menu, Log in in the bar', async () => {
  for (const [may, into] of [['run', 'menu-login'], ['look', 'top']]) {
    const { doc, $ } = page(), body = { set: true, may, real: true };
    doc.head ||= doc.querySelector('head');
    const win = { fetch: async () => ({ status: 200, json: async () => body }), addEventListener() {}, dispatchEvent() {} };
    await startLogin({ at: $('top'), before: $('b-more'), runs: $('menu-login'), win, doc }).ready;
    assert.equal($('who').parentElement.id, into);
  }
});

test('no box of the sections is still pulled up over the one before it, as the old layout had them', () => {
  const up = read('page.css').match(/([^{}]*)\{ padding: 0 2px; margin-top: -18px; \}/)[1].match(/#\w+/g), back = read('next_sections.css').match(/\.boxes > :is\(([^)]*)\) \{ margin-top: 0;/)[1].match(/#\w+/g);
  assert.deepEqual(up.filter((id) => !back.includes(id)), []);
});

test('at the foot of the menu: what this is, which version and its source code; above it where to say what went wrong', () => {
  const html = fs.readFileSync(new URL('../../page/page.html', import.meta.url), 'utf8'), about = html.slice(html.indexOf('<details id="about">'), html.indexOf('</details>', html.indexOf('<details id="about">')));
  assert.ok(html.indexOf('id="menu"') < html.indexOf('id="about"') && html.indexOf('id="about"') < html.indexOf('id="main"'));
  const links = [...about.matchAll(/<a href="([^"]+)"([^>]*)>/g)];
  assert.deepEqual(links.map((l) => l[1]), ['https://github.com/clowrey/convomill', 'https://convomill.pages.dev']);
  assert.ok(html.indexOf('id="menu"') < html.indexOf('id="b-report"') && html.indexOf('id="b-report"') < html.indexOf('id="about"') && about.includes('id="about-version"'));
  const discord = [...html.matchAll(/<a id="b-discord" href="([^"]+)"([^>]*)>/g)];                   // a plain link, and nothing else of Discord's
  assert.deepEqual(discord.map((l) => l[1]), ['https://discord.gg/bThvqv9whz']);
  assert.ok(html.indexOf('id="b-report"') < discord[0].index && discord[0].index < html.indexOf('id="about"'));
  assert.equal(html.match(/discord\.\w+/g).length, 1);
  for (const l of [...links, ...discord]) assert.match(l[2], /target="_blank" rel="noopener noreferrer"/);          // (the page with a part that is not made yet stays open)
  assert.match(about, /never run a real machine/);
});
