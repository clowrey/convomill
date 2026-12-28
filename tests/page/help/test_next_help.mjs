// Help inside the page (page/help/next_help.js): where a "?" stands and which page it opens, and the words that say what they mean.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPage, Element0 } from '../../helpers/fake_page.mjs';
import { startHelp, wordsIn, pageFor, WORDS } from '../../../page/help/next_help.js';

if (!('childNodes' in Element0.prototype)) Object.defineProperty(Element0.prototype, 'childNodes', { get() { return this.nodes; } });
const next = fs.readFileSync(new URL('../../../page/page.html', import.meta.url), 'utf8');

function setup(width = 1400) {
  const { document: doc } = createPage(next.replace(/<br>/g, ''));
  const seen = [], waits = [];
  class MutationObserver { constructor(fn) { this.fn = fn; } observe(e, how) { seen.push([e, how, this.fn]); } }
  const win = { innerWidth: width, MutationObserver, setTimeout: (f) => waits.push(f), clearTimeout() { waits.length = 0; } };
  const help = startHelp(doc, win), $ = (id) => doc.getElementById(id);
  /** the open step of Get ready, as page.js draws it */
  const step = (name, tell) => { $('checks').innerHTML = `<li class="open"><button class="item"><span class="tick"></span><b>${name}</b></button><p>${tell}</p></li>`; help.look(); return $('checks').querySelector('li'); };
  return { doc, win, help, $, step, seen, rest: () => { for (const f of waits.splice(0)) f(); }, at: () => { const f = $('help'); return f && !f.hidden ? f.querySelector('iframe').getAttribute('src') : null; } };
}

test('one "?" for the whole handbook, which opens and closes it', () => {
  const p = setup(), b = p.$('b-help');
  assert.equal(b.closest('#menu').id, 'menu');                 // in the menu, and nowhere else
  assert.equal(p.doc.querySelectorAll('[aria-label="Handbook"], #b-help').length, 1);
  assert.equal(p.$('help'), null);                              // nothing is loaded before somebody asks
  b.click();
  assert.equal(p.at(), 'handbook.html#contents');
  assert.equal(b.getAttribute('aria-expanded'), 'true');
  b.click();
  assert.equal(p.at(), null);
  b.click();
  p.doc.fire('keydown', { key: 'Escape' });
  assert.equal(p.at(), null);
  b.click();
  p.$('b-play').click();                                        // the cut is to be seen
  assert.equal(p.at(), null);
  // it lies in the middle part: E-STOP and the button that stops a cut are outside of that
  assert.equal(p.$('help').parentElement.id, 'main');
  assert.equal(p.$('b-estop').closest('#main'), null);
  assert.equal(p.$('b-main').closest('#main'), null);
});

test('each step of Get ready has its page, once', () => {
  const p = setup();
  for (const [name, page] of [['Power', 'estop'], ['Home', 'home'], ['Stock', 'vise'], ['Your vise', 'turn'], ['Bottom up', 'turn'], ['Its zero, G55', 'turn'], ['Zero', 'zero'], ['Zero of vise 2 (G55)', 'zero'], ['T12 length', 'lengths'], ['Other tools', 'shop'], ['Something new', 'ready']]) {
    const li = p.step(name, 'Do it.');
    p.help.look();
    const all = li.querySelectorAll('.help');
    assert.deepEqual(all.map((b) => b.dataset.page), [page], name);
    assert.equal(all[0].closest('.item'), null);                // a button in a button is none
  }
  // the names are those that page.js gives them
  const js = fs.readFileSync(new URL('../../../page/page.js', import.meta.url), 'utf8');
  for (const name of ['Power', 'Home', 'Check', 'Tools', 'Other tools', 'Carbide', 'Stock', 'Work offset', 'Zero']) assert.ok(js.includes(`name: '${name}'`), name);
  assert.ok(js.includes('name: `T${n} length`'));
});

test('on a phone the handbook goes when the page goes somewhere else, on a wide screen it stays', () => {
  for (const [width, stays] of [[390, false], [1400, true]]) {
    const p = setup(width);
    p.help.open('zero');
    p.seen.find(([e, how]) => e.id === 'main' && how.attributes)[2]();
    assert.equal(p.help.isOpen(), stays);
  }
});

test('words in a text: few, the longer one first, none twice', () => {
  const names = (t, ...more) => wordsIn(t, ...more).map((q) => t.slice(q.at, q.at + q.long));
  assert.deepEqual(names('A tap in a floating holder does that'), ['floating holder']);
  assert.deepEqual(names('Put in T1, at least 1.65 in out of its holder, and jog it to the left front corner. Set zero there.'), ['holder', 'jog']);
  assert.deepEqual(names('Nothing to say'), []);
  assert.deepEqual(names('stockings, rejoging and zeroed'), []);
  assert.deepEqual(names('Jog to zero', new Set(['jog'])), ['zero']);
  assert.equal(WORDS.length, 20);
});

test('a tap on a word says what it means, another one takes it away; the text stays the same', () => {
  const p = setup(), tell = 'Put in T1, at least 1.65 in out of its holder, and jog it to the corner.', li = p.step('Zero', tell);
  assert.equal(li.querySelector('p').textContent, tell);
  const [holder, jog] = li.querySelectorAll('.word');
  p.help.look();
  assert.equal(li.querySelectorAll('.word').length, 2);          // looked at again: not marked again
  holder.click();
  assert.match(p.$('word-says').textContent, /grips the tool/);
  jog.click();
  assert.match(p.$('word-says').textContent, /by hand/);
  assert.equal(holder.getAttribute('aria-expanded'), 'false');
  jog.click();
  assert.ok(p.$('word-says').hidden);
  jog.fire('keydown', { key: 'Enter' });
  p.$('word-says').querySelector('button').click();              // more: the page in the handbook
  assert.equal(p.at(), 'handbook.html#by-hand');
  assert.ok(p.$('word-says').hidden);
  // the mouse rests on it
  holder.fire('pointerenter', { pointerType: 'mouse' });
  assert.ok(p.$('word-says').hidden);
  p.rest();
  assert.equal(p.$('word-says').hidden, false);
  holder.fire('pointerleave', { pointerType: 'mouse' });
  p.rest();
  assert.ok(p.$('word-says').hidden);
  // the step is drawn anew under it
  holder.click();
  p.step('Power', 'The E-stop is on. Release it first.');
  assert.ok(p.$('word-says').hidden);
});

test('the card: words in its lines, none in where the program comes from, and one "?" at what is wrong', () => {
  const p = setup();
  p.$('card').innerHTML = '<h2>4 in</h2><p class="src">tabs</p><p class="verdict bad">Not made: Ream 0.250: No reamer of 0.250 in the tool table<button>Add that tool</button></p><p class="verdict bad">T9 is not in the tool table</p><p class="dim">4 tabs hold it in the stock</p>';
  p.help.look();
  p.help.look();
  assert.deepEqual(p.$('card').querySelectorAll('.word').map((w) => w.textContent), ['Ream', 'tool table', 'tabs']);
  assert.deepEqual(p.$('card').querySelectorAll('.help').map((b) => b.dataset.page), ['refused']);
  assert.equal(p.$('card').querySelectorAll('h2 .word, .src .word, button .word').length, 0);
  assert.equal(pageFor('Cuts 0.020 in too deep'), 'check');
});

test('the lines in next.html and page.js that bring it in', () => {
  assert.match(next, /<link rel="stylesheet" href="[^"]*next_help\.css">/);
  const js = fs.readFileSync(new URL('../../../page/page.js', import.meta.url), 'utf8');
  assert.match(js, /\n(const help = )?startHelp\(\);\n/);
  assert.match(fs.readFileSync(new URL('../../../online-copy/build.py', import.meta.url), 'utf8'), /"handbook"/);          // the online copy has it too
});
