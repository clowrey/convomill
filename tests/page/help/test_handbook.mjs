// The handbook (page/help/handbook.html): its links lead somewhere, its pages are short, what it quotes stands on the console, and it opens page by page.
import { fileNamed, pageNames } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPage } from '../../helpers/fake_page.mjs';
import { startBook, findIn, pageOf } from '../../../page/help/handbook.js';
import { WORDS, STEPS } from '../../../page/help/next_help.js';

const read = (name) => fs.readFileSync(fileNamed(name), 'utf8');
const html = read('handbook.html'), css = read('handbook.css');
const book = () => createPage(html).document;
const words = (e) => e.textContent.replace(/\s+/g, ' ').trim();

test('every link leads to a place in it, every page is in the contents once and in that order', () => {
  const doc = book(), ids = doc.querySelectorAll('[id]').map((e) => e.id), links = doc.querySelectorAll('a').map((a) => a.getAttribute('href')).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length, 'an id twice');
  for (const to of links) { assert.match(to, /^#./); assert.ok(ids.includes(to.slice(1)), `nothing is called ${to}`); }
  assert.deepEqual(doc.querySelectorAll('nav a').map((a) => a.getAttribute('href').slice(1)), doc.querySelectorAll('article').map((a) => a.id));
  // and what the page itself opens
  for (const id of [...WORDS.map((w) => w[3]), ...STEPS.map((s) => s[1]), 'contents', 'tools', 'by-hand', 'ready', 'refused', 'check']) assert.ok(pageOf(doc, id), id);
});

test('its tags are closed, and it needs nothing from anywhere else', () => {
  const open = [];
  for (const [, close, tag, self] of html.replace(/<!--[^]*?-->|<!DOCTYPE[^>]*>/g, '').matchAll(/<(\/?)([a-z][\w-]*)[^>]*?(\/?)>/gi)) {
    if (self || /^(meta|link|input|br|img)$/.test(tag)) continue;
    if (close) assert.equal(open.pop(), tag); else open.push(tag);
  }
  assert.deepEqual(open, []);
  assert.doesNotMatch(html.replace(/<!--[^]*?-->/g, '') + css, /https?:|url\(|@import|<img|\son\w+="/);
  assert.ok(html.length + css.length < 90000, `${html.length + css.length} letters`);
  for (const [, d] of html.matchAll(/ d="([^"]*)"/g)) assert.match(d, /^M[\d.]+ [\d.]+[MLHVAQZ\d.\s-]*$/);
});

test('short pages in short sentences', () => {
  for (const a of book().querySelectorAll('article')) {
    if (/^(tools|words)$/.test(a.id)) continue;                  // (these two are to look things up in)
    const n = words(a).split(' ').length;
    assert.ok(n >= 60 && n <= 260, `${a.id}: ${n} words`);
    for (const s of words(a).split(/[.?!:](?:\s|$)/)) assert.ok(s.split(' ').length <= 36, `${a.id}: ${s}`);
  }
});

test('what it quotes is written on the console', () => {
  const page = pageNames().filter((n) => /^((?:next|page).*\.(js|html)|jog\.js|setup_sheet\.js|part_cam\.js|part_left\.js|new_part\.js|build_hands\.js|shapes\.js)$/.test(n) && n !== 'next_help.js').map(read).join('\n').replace(/\\'/g, '\'').toLowerCase();
  const quotes = [...new Set([...html.matchAll(/<q>(.*?)<\/q>/g)].map((m) => m[1]))];
  assert.ok(quotes.length > 50);
  // (a tool's number is put in there)
  for (const q of quotes) for (const part of q.toLowerCase().split(/t2\b/).map((x) => x.trim()).filter(Boolean)) assert.ok(page.includes(part), `the page says nowhere: ${q}`);
});

test('no names of makers: no word with a capital in the middle of a sentence that is not known here', () => {
  const known = /^(O|I|E|X|Y|Z|G|T\d*|M\d*|HSS|STEP|DXF|SVG|CAD|Esc|Page|Rapids|Zero|Stock|Read|Else|Hold|Red|Blue|V|G\d+|Its?|N|Shift|Delete)$/;
  for (const e of book().querySelectorAll('article p, article li, dd, td')) {
    if (e.querySelector('p, li, td, svg, section')) continue;
    const text = e.innerHTML.replace(/<q>.*?<\/q>/g, 'it').replace(/<[^>]+>/g, '').replace(/"[^"]*"/g, 'it');
    for (const [, w] of text.matchAll(/[a-z,;)] ([A-Z][\w-]*)/g)) assert.match(w.replace(/-.*$/, ''), known, `${w}: ${text}`);
  }
});

test('the words of the page say the same as the handbook', () => {
  const doc = book();
  for (const [word, form, says] of WORDS) {
    const dt = doc.getElementById(`w-${word}`);
    assert.ok(dt, word);
    assert.ok(words(dt.nextElementSibling).startsWith(says), `${word}: ${words(dt.nextElementSibling)}`);
    assert.match(dt.textContent, form);
    assert.ok(says.split(' ').length <= 30 && /[^.]\.$/.test(says), says);
  }
});

function opened(hash = '') {
  const doc = book(), heard = {}, win = { location: { hash }, printed: 0, scrollTo() {}, print() { win.printed += 1; }, addEventListener: (n, f) => { heard[n] = f; } };
  startBook(doc, win);
  const now = () => doc.querySelectorAll('.now').map((e) => e.id);
  return { doc, win, now, $: (id) => doc.getElementById(id), go(to) { win.location.hash = to; heard.hashchange(); }, after: () => heard.afterprint() };
}
test('one page at a time: the contents first, from page to page, and to a word inside one', () => {
  const p = opened();
  assert.deepEqual(p.now(), ['contents']);
  assert.ok(p.$('hb-prev').hidden);
  p.go(p.$('hb-next').getAttribute('href'));
  assert.deepEqual(p.now(), ['start']);
  assert.match(p.$('hb-prev').textContent, /Contents/);
  p.go('#w-tabs');
  assert.deepEqual(p.now(), ['words']);
  assert.ok(p.$('hb-next').hidden);
  p.go('#t-ball');
  assert.deepEqual(p.now(), ['tools']);
  p.go('#nothing-like-that');
  assert.deepEqual(p.now(), ['contents']);
  assert.deepEqual(opened('#zero').now(), ['zero']);
});
test('finding a word, and printing one page or all of them', () => {
  const p = opened('#vise');
  p.$('hb-find').type('chatter');
  assert.deepEqual(p.now(), []);
  const found = p.$('hb-found').querySelectorAll('a').map((a) => a.getAttribute('href'));
  assert.ok(found.includes('#chatter') && found.includes('#words'), found.join());
  p.go('#chatter');
  assert.deepEqual([p.now(), p.$('hb-found').hidden, p.$('hb-find').value], [['chatter'], true, '']);
  p.$('hb-find').type('zzz');
  assert.match(p.$('hb-found').textContent, /Nothing found/);
  p.$('hb-find').type('');
  p.$('hb-print').click();
  assert.equal(p.doc.body.classList.contains('all'), false);
  p.go('#contents');
  p.$('hb-print').click();
  assert.deepEqual([p.win.printed, p.doc.body.classList.contains('all')], [2, true]);
  p.after();
  assert.equal(p.doc.body.classList.contains('all'), false);
  // those with it in their title come first
  assert.deepEqual(findIn([{ id: 'a', title: 'One', text: 'One zero' }, { id: 'b', title: 'Zero', text: 'Zero is here' }], 'zero').map((q) => q.id), ['b', 'a']);
});
