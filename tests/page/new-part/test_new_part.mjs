// Beginning a new part (page/new-part/new_part.js): the cards, the three steps, what is kept, a copy under a name of its own. At the end the same on the whole page against a demo service.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPage } from '../../helpers/fake_page.mjs';
import { runPage, serveDemo } from '../../helpers/page_run.mjs';

const S = new URL('../../../', import.meta.url).href, { registerHooks } = await import('node:module');
const { WAYS, stepsOf, freeName, wordsFor, renamed, createNewPart } = await import(`${S}page/new-part/new_part.js`);

const FILES = [{ name: 'star_knob.ngc', origin: { example: true, from: ['python'] } }, { name: 'MINE.ngc', mtime: 2, origin: { from: ['step'] } }, { name: 'BARE.ngc', mtime: 3, origin: { from: ['gcode'] } }];
async function make({ files = async () => FILES, ...more } = {}) {
  const { document: doc } = createPage('<div id="main"><div id="new"></div><div id="in"><div id="more"></div></div><div id="bar"></div><div id="foot"></div></div>'), $ = (id) => doc.getElementById(id), did = [], is = { open: true, help: true, may: true, ready: false, goes: true, busy: false, left: [], ...more };
  const el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const name = { value: '', hint: 'PLATE' };
  const n = createNewPart({ el, box: $('new'), bar: $('bar'), foot: $('foot'), more: $('more'), main: $('main'), has: () => is.open, was: () => ({ name: 'BOX', pic: '' }), library: () => did.push('library'), assistant: () => is.help, may: () => is.may, begins: (k) => did.push(`begins ${k}`), ends: (back, was) => did.push(`ends ${back} ${was.kind}`), moved: () => {}, left: () => is.left,
    files, recent: () => [], picture() {}, open: (f) => did.push(`open ${f}`), copy: async (f, as) => { did.push(`copy ${f} ${as}`); return ''; }, way: (id) => did.push(id), ready: () => is.ready, goesOn: () => is.goes, make: () => did.push('make'), busy: () => is.busy, last: () => ['4 × 3', 'Held in a vise'], name(set) { if (set !== undefined) name.value = set; return name; } });
  const press = (t, where = 'main') => { const b = $(where).querySelectorAll('button').find((q) => t.test(q.textContent)); assert.ok(b, `${t}`); b.click(); }, steps = () => $('bar').querySelectorAll('.three button').map((b) => (b.classList.contains('now') ? 'now' : b.classList.contains('done') ? 'done' : b.disabled ? 'off' : 'can'));
  return { n, $, did, is, press, steps, name, quiet: () => new Promise((r) => { setTimeout(r); }) };
}

test('a card for each way; no card for the assistant where there is none, but a line', async () => {
  const p = await make();
  assert.equal(p.n.on, false);
  assert.ok(p.n.open());
  assert.deepEqual(p.$('new').querySelectorAll('[data-way]').map((b) => b.dataset.way), WAYS.map(([id]) => id));
  assert.deepEqual([p.$('main').dataset.begun, p.$('main').dataset.step, p.steps()], ['start', '1', ['now', 'off', 'off']]);
  assert.ok(p.$('foot').hidden);
  for (const id of ['file', 'idea', 'block', 'plate', 'program']) { p.$('new').querySelector(`[data-way=${id}]`).click(); assert.equal(p.did.at(-1), id); }
  p.press(/^Write it in Python/); assert.equal(p.did.at(-1), 'python');
  p.press(/^Open one from the library/); assert.equal(p.did.at(-1), 'library');
  const q = await make({ help: false }); q.n.open();
  assert.ok(!q.$('new').querySelector('[data-way=idea]'));
  assert.match(q.$('new').textContent, /no assistant here/);
});
test('three steps: Next, a press on one, a step back, Make it at any of them, and the way back at each', async () => {
  const p = await make(); p.n.open(); p.n.is('block');
  assert.deepEqual([p.steps(), p.n.main.off, p.$('main').dataset.begun], [['now', 'off', 'off'], true, 'block']);
  p.is.ready = true; p.n.follow();
  assert.deepEqual([p.steps(), p.n.main.off, p.n.main.text], [['now', 'can', 'can'], false, 'Make it']);
  for (const n of [1, 2, 3]) { p.n.to(n); assert.match(p.$('bar').textContent, /Back to BOX/, `step ${n}`); }
  p.n.to(1);
  p.n.main.act(); assert.equal(p.did.at(-1), 'make');
  p.is.goes = false; p.press(/^Next/, 'foot'); assert.equal(p.n.step, 1);                // (something typed is wrong: it is said, and nobody goes on)
  p.is.goes = true; p.press(/^Next/, 'foot'); assert.deepEqual(p.steps(), ['done', 'now', 'can']);
  p.is.goes = false; p.press(/^Next/, 'foot'); assert.equal(p.n.step, 2); p.is.goes = true;          // (nor from the second one)
  p.press(/Make it/, 'bar'); assert.deepEqual([p.n.step, p.steps()], [3, ['done', 'done', 'now']]);
  assert.match(p.$('more').textContent, /This will be made.*Held in a vise/);
  p.$('more').querySelector('input').type('lid'); assert.equal(p.name.value, 'lid');
  p.is.ready = false; p.n.back(); assert.equal(p.n.step, 2); p.is.ready = true;          // (back always goes, also when the words are with the assistant)
  p.n.back(); assert.equal(p.n.step, 1); p.n.back(); assert.deepEqual([p.n.kind, p.n.on], ['', true]);
  p.press(/^Back to BOX/, 'bar'); assert.deepEqual([p.n.on, p.did.at(-1), p.$('main').dataset.begun, p.$('bar').hidden], [false, 'ends true ', undefined, true]);
});
test('while it is made no step can be pressed; not now is not now; without an open part there is no way back to one', async () => {
  const p = await make({ ready: true, open: false }); p.n.is('file'); p.is.busy = true; p.n.to(3, true);
  assert.ok(p.$('foot').hidden && p.$('bar').querySelectorAll('.three button').every((b) => b.disabled) && p.n.main.off);
  assert.doesNotMatch(p.$('bar').textContent, /Back to/);
  p.n.cancel(); assert.ok(p.n.on);
  const q = await make({ may: false }); assert.equal(q.n.open(), false); assert.equal(q.n.on, false);
});
test('what was begun before is offered on top', async () => {
  let went = 0;
  const p = await make({ left: [{ words: 'lid.step', go: () => { went += 1; } }] }); p.n.open();
  p.press(/^Go on with lid\.step/); assert.equal(went, 1);
});
test('something like it: parts only, a free name, and a copy', async () => {
  const p = await make(); p.n.open(); await p.quiet(); p.$('new').querySelector('[data-way=like]').click(); await p.quiet();
  assert.deepEqual(p.$('new').querySelectorAll('.card').map((b) => b.textContent), ['MINE', 'Star knob']);
  p.press(/^Star knob/, 'new'); assert.equal(p.$('new').querySelector('input').value, 'star_knob_2');
  p.$('new').querySelector('input').type('mine'); p.press(/^Open it to change/, 'foot'); await p.quiet(); assert.match(p.$('new').textContent, /mine is there already/);
  p.$('new').querySelector('input').type('my knob'); p.press(/^Open it to change/, 'foot'); await p.quiet(); assert.equal(p.did.at(-1), 'copy star_knob.ngc my_knob');
  assert.equal(freeName('LID_2', ['lid_2', 'LID', 'lid_3']), 'LID_4');
  assert.deepEqual(stepsOf('plate')[0], 'Which parts, how many');
});
test('a usual part by its sizes: groups with a name and a line, found by a word, and a copy of the one that was pressed', async () => {
  const usual = { files: async () => [...FILES, { name: 'pipe_flange.ngc', origin: { example: true, from: ['python'] } }, { name: 'spur_gear.ngc', origin: { example: true, from: ['python'] } }] };
  const p = await make(usual); p.n.open(); await p.quiet(); p.$('new').querySelector('[data-way=kind]').click(); await p.quiet();
  const kinds = () => p.$('new').querySelectorAll('[data-usual]').map((b) => b.dataset.usual), find = p.$('new').querySelector('input');
  assert.match(p.$('new').textContent, /What kind of part\?/);
  assert.deepEqual(kinds(), ['pipe_flange', 'spur_gear']);
  find.type('asme'); assert.deepEqual(kinds(), ['pipe_flange']);
  find.type('teapot'); assert.deepEqual(kinds(), []); assert.match(p.$('new').textContent, /None of these is called that/);
  find.type(''); p.$('new').querySelector('[data-usual=spur_gear]').click();
  assert.equal(p.$('new').querySelector('input').value, 'spur_gear_2');
  p.press(/^Open it to change/, 'foot'); await p.quiet(); assert.equal(p.did.at(-1), 'copy spur_gear.ngc spur_gear_2');
});
test('the assistant hears that it is a new part, and what was said of the block', () => {
  assert.equal(wordsFor('A plate with a hole', { material: 'steel', block: '4 x 3 x 1 in', held: 'in a vise' }, true), 'A new part, not a change of the open one: A plate with a hole. Material: steel. The block is 4 x 3 x 1 in. It is held in a vise.');
  assert.equal(wordsFor(' A plate '), 'A plate');
});
test('a copy has another name everywhere, is no example any more, and leaves the other sides behind', () => {
  const side = JSON.stringify({ name: 'BOX', example: true, part_cam: { name: 'BOX', material: 'steel' } });
  const r = JSON.parse(renamed({ millpart: 1, first: 'BOX.ngc', files: [{ name: 'BOX.ngc', text: 'G0' }, { name: 'BOX.cad.json', text: side }, { name: 'BOX.cad.step', data: 'AA==' }, { name: 'BOX_B.ngc', text: 'G1' }] }, 'LID'));
  assert.deepEqual([r.first, r.files.map((f) => f.name), JSON.parse(r.files[1].text)], ['LID.ngc', ['LID.ngc', 'LID.cad.json', 'LID.cad.step'], { name: 'LID', part_cam: { name: 'LID', material: 'steel' } }]);
});

test('on the whole page: begun, left and taken up again, and nothing typed is lost', async (t) => {
  const service = await serveDemo();
  t.after(() => { setTimeout(() => process.exit(process.exitCode || 0), 300); });          // (the service ends with this)
  const p = await runPage(service), $ = (id) => document.getElementById(id), main = $('main');
  p.state(await service.state());
  await p.wait(() => p.asked.includes('GET /api/part') && !/^(No program|Programs|New part)$/.test($('prog-name').textContent));
  const was = $('prog-name').textContent, cancel = () => $('begin').querySelectorAll('button').find((b) => /^Back to /.test(b.textContent)).click();
  $('ai-text').value = 'two more holes';
  $('b-new').click();
  assert.deepEqual([main.dataset.begun, $('prog-name').textContent, $('ai-text').value, $('new').closest('.level').hidden], ['start', 'New part', '', false]);
  document.querySelector('[data-level="cuts"]').click();
  assert.match($('msg').textContent, /make the part first/);
  assert.equal(main.dataset.section, 'new');
  $('new').querySelector('[data-way=block]').click();
  await p.wait(() => $('card').querySelector('.build'));
  assert.ok(main.classList.contains('by-hand'));
  $('big').querySelector('[data-tool=pocket]').dispatchEvent(Object.assign(new Event('click', { bubbles: true }), { detail: 0 }));          // (by the keyboard: it goes where there is room)
  $('begin-foot').querySelectorAll('button').find((b) => /^Next/.test(b.textContent)).click();
  assert.equal(main.dataset.step, '2');
  cancel();
  assert.deepEqual([main.dataset.begun, $('prog-name').textContent, $('ai-text').value, main.dataset.section], [undefined, was, 'two more holes', 'idea']);
  $('b-new').click();
  await p.wait(() => /Go on with the part you were building/.test($('new').textContent));
  $('new').querySelectorAll('button').find((b) => /^Go on with the part/.test(b.textContent)).click();
  await p.wait(() => $('card').querySelector('.bd-row'));
  // the list is for opening; a program opened there ends what was begun
  $('b-lib').click();
  await p.wait(() => $('cat-list').children.length > 0);
  assert.ok($('cat-new'));
  assert.doesNotMatch($('cat-list').textContent, /own part/);
  // a plate whose size alone was typed is kept, and what is wrong in Python is said before the next step
  const press = (t, where) => { const b = $(where).querySelectorAll('button').find((q) => t.test(q.textContent)); assert.ok(b, `${t} in ${where}: ${$(where).textContent.slice(0, 200)}`); b.click(); };
  // (a part that is begun and not saved is asked about before the page for another one comes)
  $('b-new').click();
  assert.match($('save-first').textContent, /^Save the part you have begun first\?/);
  $('save-first').querySelectorAll('button').find((b) => b.textContent === 'Cancel').click();
  assert.equal(main.dataset.begun, 'block');
  $('prog-btn').click();
  $('begin-foot').querySelectorAll('button').find((b) => /^Back$/.test(b.textContent)).click();
  press(/^Go on with the part/, 'new'); await p.wait(() => $('card').querySelector('.bd-row'));
  press(/^Start over/, 'card');
  const long = () => $('card').querySelectorAll('.build input')[0];
  long().type('7.5'); press(/^Back/, 'begin-foot');
  press(/^Go on with the part/, 'new'); await p.wait(() => $('card').querySelector('.build'));
  assert.equal(long().value, '7.5');
  press(/^Back/, 'begin-foot');
  press(/^Write it in Python/, 'new'); await p.wait(() => $('card').querySelector('.py'));
  $('card').querySelector('.py').type('part = Box(1, 2'); press(/^Back/, 'begin-foot');
  assert.match($('new').textContent, /Go on with your Python/);
  cancel();
  // N also right after the big button was pressed
  $('b-main').dispatchEvent(Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key: 'n' }));
  assert.equal(main.dataset.begun, 'start');
  cancel();
  assert.deepEqual(p.errors.map(String), []);
});
