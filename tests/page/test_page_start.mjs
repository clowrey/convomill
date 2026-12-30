// The whole new page, started in node against a demo service (tests/helpers/page_run.mjs): it comes up without an error, what the first picture does not need
// comes after it (page/later.js, next_later.js) and is there for whoever is quicker, and a state in which nothing changed touches next to nothing.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closure, overTheNet, readPage } from '../../for-developers/measure_page.mjs';
import { runPage, serveDemo } from '../helpers/page_run.mjs';
import { bringAll, later, GONE } from '../../page/later.js';

const LATE = ['next_build.js', 'next_dxf.js', 'next_sheet.js', 'next_sets.js', 'next_small.js', 'next_drawing.js', 'next_report.js'];

test('what the first picture does not need is not asked for before it', () => {
  const p = readPage(), all = closure(p, p.entry), name = (q) => q.split('/').pop(), first = new Set([...all.keys()].map(name));
  for (const n of [...LATE, 'build_design.js', 'dxf.js', 'svg.js', 'sheet_flat.js', 'tool_sets.js', 'small_paint.js']) assert.ok(!first.has(n), `${n} is loaded at the start again: import it through next_later.js`);
  assert.deepEqual(p.read([...all.keys()].find((q) => name(q) === 'next_later.js')).later.map(name).sort(), [...LATE].sort());
  // packed and listed is quicker than found one by one, and the second time is one question
  const net = { ms: 40, mbit: 20 }, was = overTheNet(p, net), now = overTheNet(p, { ...net, packed: true, listed: true }), again = overTheNet(p, { ...net, packed: true, kept: true });
  assert.ok(now.seconds < 0.8 * was.seconds && again.seconds < 0.1 && again.asked === 1, JSON.stringify([was, now, again]));
});

test('a part of the page that did not come is asked for again', async () => {
  const asked = [], warn = console.warn;
  console.warn = () => {};
  try {
    const it = later('/x.js', async (at) => { asked.push(at); if (asked.length < 2) throw new Error('no link'); return { a: 1 }; });
    await assert.rejects(it.need(), new RegExp(GONE.slice(0, 20)));
    assert.equal(it.now, null);
    assert.deepEqual([await it.need(), await it.need(), it.now], [{ a: 1 }, { a: 1 }, { a: 1 }]);
    assert.deepEqual(asked, ['/x.js', '/x.js?again=1']);
    const order = [], some = ['a', 'b'].map((n) => ({ need: async () => { order.push(n); if (n === 'a') throw new Error('gone'); } }));
    await bringAll(async () => { order.push('waits'); }, some);
    assert.deepEqual(order, ['waits', 'a', 'waits', 'b']);
  } finally { console.warn = warn; }
});

test('the page starts, and its later parts are there for whoever is quicker', async (t) => {
  const service = await serveDemo();
  t.after(() => { service.end(); setTimeout(() => process.exit(process.exitCode || 0), 300).unref(); });
  const p = await runPage(service), $ = (id) => document.getElementById(id), had = () => LATE.filter((n) => p.loaded.includes(n));
  assert.deepEqual(had(), []);
  p.state(await service.state());
  await p.wait(() => p.asked.includes('GET /api/part') && $('prog-name').textContent !== 'No program');
  assert.ok(p.asked.filter((q) => q === 'GET /api/part').length <= 2, 'one question for the part of the open program is enough');
  // somebody presses Build before it has come
  assert.equal($('this-cut').hidden, false, 'a program is in the view: one of its cuts can be shown strong');
  $('b-new').click();
  $('new').querySelector('[data-way=block]').click();
  await p.wait(() => $('card').querySelector('.build'));
  assert.ok($('card').querySelectorAll('input').length >= 3, 'its fields are there');
  // the block of a new part has no cuts yet, so there is no button for one of them
  await p.wait(() => globalThis.nextApp.stage.previewing);
  assert.equal($('this-cut').hidden, true);
  // the rest comes by itself
  await p.wait(() => had().length === LATE.length);
  assert.ok($('sheet-line'), 'sheet metal has its line under the card');
  // common sets of tools
  globalThis.nextApp.showView('tools');
  await p.wait(() => $('tl-list').children.length > 0);
  // a state in which nothing changed: no new text, no new elements
  const s = await service.state();
  for (let i = 0; i < 5; i += 1) p.state(s);
  p.touched();
  for (let i = 0; i < 10; i += 1) p.state(s);
  assert.deepEqual(p.touched().map(([e, what]) => `${e.id || e.className}.${what}`), []);
  // a new part was begun: what builds it is asked for at once, all of it but what hardly any part needs
  const far = p.asked.filter((q) => /^GET https:/.test(q)).join(' ');
  assert.ok(/numpy/.test(far) && /build123d/.test(far) && !/scipy|ezdxf/.test(far), far);
  // the link is lost: whatever is said meanwhile, nothing says that the machine is ready
  const says = () => [$('pill').textContent, $('b-main').textContent, /bad/.test($('pill').className)], es = p.streams.filter((q) => !q.closed).at(-1);
  es.onerror();
  await p.wait(() => $('pill').textContent === 'No link');
  $('b-play').onclick();
  $('b-play').onclick();
  $('msg').onclick();
  assert.deepEqual([says(), $('msg').textContent], [['No link', 'No link', true], 'Reconnecting to the machine service']);
  p.state(s);
  assert.notEqual($('pill').textContent, 'No link');
  assert.notEqual($('b-main').textContent, 'No link');
  assert.deepEqual(p.errors.map(String), []);
});

test('a display that draws no solid parts does not promise the part for ever', async () => {
  const text = readFileSync(new URL('../../page/page.js', import.meta.url), 'utf8'), cut = (from) => { const at = text.indexOf(from); return text.slice(at, text.indexOf('\n}\n', at) + 3); };
  const it = new Function(`let preview = null, blank = true, aside = true, firstOnly = false, newSizes = null, hudAt = '', engineSays = '', unbuilt = '', compared = null, view = 'make', hud = '', said = '';
    const drawing = { form: {}, raw: null }, stage = { hasPart: false, canCompare: false, showing: 'stock', previewing: true, stations: [], forNow: false, get linesWhy() { return this.forNow ? 'Only lines are drawn for now' : 'This display can\\'t draw solid parts'; } }, stopping = () => null, stopSaid = () => '', coming = { show() {} }, $ = () => ({ classList: { toggle() {} } }), hudSeen = () => '', behindNew = () => false, closeSheet = () => {}, say = (t) => { said = t; }, setText = (_n, t) => { hud = t; };
    ${cut('async function show(what)')} ${cut('function renderHud()')}
    return { stage, before(no = '') { unbuilt = no; renderHud(); return hud; }, async after() { drawing.raw = {}; blank = false; await show('part'); return [hud, said]; } };`)();
  assert.match(it.before(), /in a moment/);
  assert.equal(it.before('What builds the part could not be fetched'), 'What builds the part could not be fetched');
  const [hud, said] = await it.after();
  assert.match(said, /can't draw/);
  assert.doesNotMatch(hud, /moment|soon/);
  assert.match(hud, /block/);
  // the browser gives none yet and is asked again: that is no word on the display
  it.stage.forNow = true;
  const [hud1, said1] = await it.after();
  assert.match(said1, /for now/);
  assert.match(hud1, /block.*for now/);
  assert.match(readFileSync(new URL('../../simulator/next_stage.js', import.meta.url), 'utf8'), /get linesWhy\(\)/);
});

test('one logo: the file, the browser tab and the top of the page', () => {
  const read = (f) => fs.readFileSync(fileNamed(f), 'utf8'), svg = read('logo.svg').trim(), inner = svg.replace(/^<svg[^>]*>|<\/svg>$/g, '');
  const icon = (html) => decodeURIComponent((html.match(/<link rel="icon" href="data:image\/svg\+xml,([^"]*)"/) || [])[1] || '').replaceAll("'", '"');
  for (const f of ['page.html', 'login.html']) assert.equal(icon(read(f)), svg, f);
  assert.ok(read('page.html').includes(inner) && read('login.html').includes(inner));
});

test('the card of a part from Build says what the program that is there says, also when that is made again from the same Python', () => {
  const text = readFileSync(new URL('../../page/page.js', import.meta.url), 'utf8'), at = text.indexOf('function builtHere('), js = text.slice(at, text.indexOf('\n}\n', at) + 3);
  const part = { title: 'PLATE', script: 'part = plate(4, 3, 0.5)', cam: { name: 'plate', material: 'aluminum' }, notes: ['4 edges stay'] }, program = { title: 'PLATE' };
  const built = new Function('part', 'program', 'state', 'drawing', 'buildBehind', 'rawBlock', 'renderCard', `let builtOf = { key: '', d: null };\n${js}\nreturn builtHere;`)(part, program, null, null, () => ({ units: 'inch' }), () => null, () => {});
  const first = built('plate');
  assert.deepEqual([first.notes, built('plate') === first], [['4 edges stay'], true]);
  part.notes = ['The edges of its underside stay sharp'];
  assert.deepEqual(built('plate').notes, part.notes);
});
