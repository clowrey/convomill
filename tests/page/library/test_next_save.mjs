// Saved or not, "Save it first?" and the way back (page/library/next_save.js, next_back.js, next_waiting.js): the sheet and the browser's Back on a page made of nothing, then the whole page
// against a demo service: what each press does to what somebody was working on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage, Element0 } from '../../helpers/fake_page.mjs';
import { runPage, serveDemo } from '../../helpers/page_run.mjs';
import { createSaveSheet, savedWord, listed, cleanName } from '../../../page/library/next_save.js';
import { createWayBack, createBefore } from '../../../page/next_back.js';

for (const k of ['focus', 'select']) Element0.prototype[k] ||= () => {};
const made = (html) => { const { document: doc } = createPage(html), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }; return { doc, el }; };
const pressIn = (box, t) => { const b = box.querySelectorAll('button').find((q) => t.test(q.textContent)); assert.ok(b, `${t} in ${box.textContent}`); b.click(); };

test('one sheet: Save, Don\u2019t save, Cancel, and a name only where there is none', async () => {
  const { doc, el } = made('<div id="s" hidden></div>'), box = doc.getElementById('s'), page = {}, sheet = createSaveSheet(box, { el, page });
  let got = sheet.ask({ name: 'BOX', what: ['the new sizes', 'how it is held'] });
  assert.match(box.textContent, /^Save BOX first\?Not saved: the new sizes and how it is held\.SaveDon\u2019t saveCancel$/);
  assert.deepEqual([box.hidden, page.inert, box.querySelector('input')], [false, true, null]);
  pressIn(box, /^Don/);
  assert.deepEqual([await got, box.hidden, page.inert], [{ save: false }, true, false]);
  got = sheet.ask({ name: 'BOX', what: ['x'] }); pressIn(box, /^Cancel/); assert.equal(await got, null);
  got = sheet.ask({ name: 'this part', what: ['x'], newName: 'PART', only: true });
  assert.doesNotMatch(box.textContent, /Don\u2019t save|first/);
  box.querySelector('input').value = ' my lid! ';
  box.querySelector('form').onsubmit({ preventDefault() {} });
  assert.deepEqual(await got, { save: true, name: 'my_lid' });
  assert.deepEqual([listed(['a', 'b', 'c']), cleanName('  '), savedWord({ open: false, what: [] }), savedWord({ open: true, what: [] }).text, savedWord({ open: true, what: ['a'] }).text], ['a, b and c', '', null, 'Saved', 'Not saved']);
});
test('the browser\u2019s Back is one step back in a new part, and else goes where it always goes', () => {
  let heard, on = true; const did = [], win = { addEventListener: (_n, f) => { heard = f; }, history: { pushState: () => did.push('held'), back: () => did.push('left') } }, w = createWayBack({ win, on: () => on, back: () => did.push('step') });
  w.tell(); w.tell(); heard();
  assert.deepEqual(did, ['held', 'step', 'held']);
  on = false; w.tell(); heard(); heard();
  assert.deepEqual(did, ['held', 'step', 'held', 'left']);
});
test('the project from before is one press away, and is seen as it was then', () => {
  const { doc, el } = made('<div id="b" hidden></div>'), box = doc.getElementById('b'), did = [], b = createBefore(box, { el, open: (n) => did.push(n) });
  b.was('BOX.ngc', 0.4, 'LID.ngc');
  assert.equal(box.textContent, '\u2039 Back to BOX');
  pressIn(box, /Back to/);
  assert.deepEqual([did, b.take('BOX.ngc'), b.take('BOX.ngc')], [['BOX.ngc'], 0.4, null]);
  b.was('BOX.ngc', null, 'BOX.dp'); assert.ok(box.hidden);
});

test('on the whole page', async (t) => {
  const service = await serveDemo();
  t.after(() => { setTimeout(() => process.exit(process.exitCode || 0), 300); });          // (the service ends with this)
  const p = await runPage(service), $ = (id) => document.getElementById(id), main = $('main'), sheet = $('save-first'), stage = () => globalThis.nextApp.stage;
  const ask = async (url, body) => (await fetch(`${service.base}${url}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: service.base }, body: JSON.stringify(body) } : {})).json();
  const { shownName } = await import(new URL('../../../page/library/program_list.js', import.meta.url).href);
  const { renamed } = await import(new URL('../../../page/new-part/new_part.js', import.meta.url).href);          // (the page has it already)
  const name = () => $('prog-name').textContent, soon = (ms = 350) => new Promise((r) => { setTimeout(r, ms); }), news = async () => { p.state(await service.state()); };
  /** the state comes again and again, as it does on a real page */
  const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i += 1) { await news(); await soon(120); } assert.ok(ok(), String(ok)); };
  const waits = async (n) => JSON.parse(localStorage.getItem(`next.waits ${n}`) || 'null');
  await news();
  await p.wait(() => p.asked.includes('GET /api/part') && $('sizes').querySelector('input') && $('prog-saved').textContent === 'Saved');
  const was = name(), file = (await ask('/api/catalog')).items.find((f) => shownName(f.name) === was).name, other = (await ask('/api/catalog', { action: 'add_pack', text: renamed((await ask(`/api/catalog/pack?name=${file}`)).file, 'MINE') })).name;
  const field = () => $('sizes').querySelectorAll('input').find((q) => /^[\d.]+$/.test(q.value));
  const size0 = field().value, typeSize = (v) => { field().type(v); if (field().onchange) field().onchange(); };
  const open = async (n) => { $('b-lib').click(); await p.wait(() => $('cat-list').children.length > 0); $('cat-find').value = n.replace(/\..*/, ''); $('cat-find').oninput(); assert.equal($('cat-open').hidden, true); $('cat-list').querySelectorAll('button').find((b) => b.ondblclick).click(); await until(() => !$('cat-open').hidden); assert.ok(!$('cat-open').disabled && !$('cat-open').hasAttribute('disabled')); $('cat-open').click(); await soon(80); };

  await t.test('the library finds a project by the name it shows, and by that of its file', async () => {
    $('b-lib').click(); await p.wait(() => $('cat-list').textContent.includes(was));
    for (const q of [was.toLowerCase(), file.replace(/\..*/, '')]) { $('cat-find').value = q; $('cat-find').oninput(); assert.ok($('cat-list').textContent.startsWith(was), `${q}: ${$('cat-list').textContent.slice(0, 80)}`); }
    $('cat-find').value = 'no such thing'; $('cat-find').oninput(); assert.match($('cat-list').textContent, /Nothing here is called/); assert.equal($('cat-open').hidden, true);
    $('cat-find').value = ''; $('cat-find').oninput(); $('b-lib').click();
  });

  await t.test('saved: + New asks nothing, keeps the part and its place in the view, and leads back', async () => {
    assert.equal($('b-save').hidden, true);
    stage().scrubTo(0.4);
    $('b-new').click(); await soon(20);
    assert.deepEqual([sheet.hidden, main.dataset.begun, main.classList.contains('behind'), stage().previewing], [true, 'start', true, false]);
    assert.match($('hud-text').textContent, new RegExp(`^${was} is still open`));
    pressIn($('begin'), new RegExp(`^Back to ${was}$`));
    assert.deepEqual([main.dataset.begun, name(), stage().place, main.classList.contains('behind')], [undefined, was, 0.4, false]);
    // also when the new part had the view for itself meanwhile, and from the section somebody was in
    document.querySelector('[data-level="cuts"]').click();
    $('b-new').click(); await soon(20);
    $('new').querySelector('[data-way=block]').click();
    await p.wait(() => stage().previewing);
    assert.equal(main.classList.contains('behind'), false);
    pressIn($('begin'), /^Back to/);
    assert.deepEqual([stage().previewing, stage().place, main.dataset.section], [false, 0.4, 'cuts']);
    document.querySelector('[data-level="idea"]').click();
  });
  await t.test('sizes typed and not made: Not saved, asked once, Cancel changes nothing, Save keeps them', async () => {
    typeSize('2.345');
    await until(() => $('prog-saved').textContent === 'Not saved');
    assert.equal($('b-save').hidden, false);
    $('b-new').click(); await soon(20);
    assert.match(sheet.textContent, new RegExp(`^Save ${was} first\\?Not saved: `));
    pressIn(sheet, /^Cancel/); await soon(20);
    assert.deepEqual([main.dataset.begun, field().value], [undefined, '2.345']);
    $('b-lib').click(); await soon(50);
    assert.equal(sheet.hidden, true, 'a look into the library asks nothing');
    // (from the last section: the one that is opened begins with the part all the same)
    document.querySelector('[data-level="gcode"]').click();
    await open(other);
    assert.equal(sheet.hidden, false);
    sheet.querySelector('form').onsubmit({ preventDefault() {} });
    await until(() => name() !== was);
    assert.deepEqual([main.dataset.view, main.dataset.section, localStorage.getItem('next.section')], ['make', 'idea', 'idea']);
    assert.deepEqual((await waits(file)).set, (await waits(file)).saved);
    // and back: one press, with what was typed, and it counts as saved
    assert.equal($('before').textContent, `\u2039 Back to ${was}`);
    pressIn($('before'), /Back to/); await soon(20);
    assert.equal(sheet.hidden, true);
    await until(() => name() === was && field() && field().value === '2.345');
    await until(() => $('prog-saved').textContent === 'Saved');
    assert.ok(Math.abs(stage().place - 0.4) < 1e-9);
  });
  await t.test('Don\u2019t save: another one opens, and what was saved before is what is found again', async () => {
    typeSize('2.5'); await soon(700);
    assert.equal($('prog-saved').textContent, 'Not saved');
    await open(other); pressIn(sheet, /^Don/); await until(() => name() !== was); await soon(200);
    assert.ok(sheet.hidden);
    assert.match(JSON.stringify((await waits(file)).set), /2\.345/);
    pressIn($('before'), /Back to/); await until(() => name() === was && field() && field().value === '2.345');
  });
  await t.test('Leave it as it was can be undone', async () => {
    await soon(700);
    pressIn($('sizes'), /^Leave them as they were/); await soon(30);
    assert.equal(field().value, size0);
    assert.equal($('b-undo').hidden, false);
    $('b-undo').click(); await soon(30);
    assert.deepEqual([field().value, $('b-undo').hidden], ['2.345', true]);
    pressIn($('sizes'), /^Leave them as they were/); await soon(800);
    assert.equal($('prog-saved').textContent, 'Not saved');
    $('b-save').click(); await until(() => $('prog-saved').textContent === 'Saved');
    assert.equal(await waits(file), null);
  });
  await t.test('what is set up is still there after a new part was begun and left', async () => {
    typeSize('2.6'); await soon(700); $('b-save').click(); await until(() => $('prog-saved').textContent === 'Saved');
    $('b-new').click(); await soon(20); $('new').querySelector('[data-way=block]').click(); await p.wait(() => stage().previewing); await soon(700);
    assert.match(JSON.stringify((await waits(file)).set), /2\.6/);
    pressIn($('begin'), /^Back to/); await soon(300);
    assert.deepEqual([field().value, $('prog-saved').textContent], ['2.6', 'Saved']);
  });
  await t.test('a part begun by hand: saved under a name, and found under + New', async () => {
    $('b-new').click(); await soon(20); $('new').querySelector('[data-way=block]').click(); await p.wait(() => $('card').querySelector('.build'));
    $('big').querySelector('[data-tool=pocket]').dispatchEvent(Object.assign(new Event('click', { bubbles: true }), { detail: 0 }));
    await until(() => $('prog-saved').textContent === 'Not saved');
    await open(other);
    assert.match(sheet.textContent, /^Save the part you have begun first/);
    sheet.querySelector('input').value = 'LID';
    sheet.querySelector('form').onsubmit({ preventDefault() {} }); await until(() => name() !== 'New part' && name() !== was);
    $('b-new').click(); await p.wait(() => /Go on with LID/.test($('new').textContent));
    pressIn($('new'), /^Go on with LID/); await p.wait(() => $('card').querySelector('.bd-row'));
    assert.equal(sheet.hidden, true);
    // the browser's Back is one step back here
    window.dispatchEvent({ type: 'popstate' }); assert.equal(main.dataset.begun, 'start');
    pressIn($('begin'), /^Back to/);
  });
  await t.test('the project\u2019s own page: saved or not, and its earlier states', async () => {
    $('prog-btn').click();
    assert.deepEqual([main.dataset.view, $('own-saved').textContent, $('hist').closest('.tab').dataset.for], ['project', 'Saved', 'project']);
    $('own-close').click(); assert.equal(main.dataset.view, 'make');
  });
  assert.deepEqual(p.errors.map(String), []);
});
