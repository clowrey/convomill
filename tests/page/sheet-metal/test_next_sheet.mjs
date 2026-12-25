// The laser drawing on the page (page/sheet-metal/next_sheet.js) with a page that is none (tests/helpers/fake_page.mjs): the line on the card, the numbers of the bending shop,
// several on a sheet, the files, and nothing at all for a part that is no sheet
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function';
const { parts, refused } = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/sheet_parts.json', import.meta.url), 'utf8'));
const tick = () => new Promise((ok) => { setTimeout(ok, 5); });
/** a plate w x h x t as the engine gives one; round: a bend's two faces are said to be there as well */
function plate(w, h, t, units, bend = false) {
  const q = [[0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0], [0, 0, t], [w, 0, t], [w, h, t], [0, h, t]], sides = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const faces = sides.map(() => ({ type: 'PLANE', v: 4, t: 2 }));
  if (bend) for (const [r, hole] of [[t, true], [2 * t, false]]) faces.push({ type: 'CYLINDER', v: 0, t: 0, radius: r, axis: [w, 0, 2 * t, 0, 1, 0], hole });
  return { units, volume: w * h * t, bounds: { min: [0, 0, 0], max: [w, h, t] }, faces, verts: sides.flat().flatMap((i) => q[i]), tris: sides.flatMap(() => [0, 1, 2, 0, 2, 3]), edges: [], engravings: [] };
}

test('from the card to the files', { skip: !can && 'needs a newer node' }, async () => {
  const { document } = createPage('<html><head></head><body><div id="main"><div id="card"></div></div></body></html>'), kept = { document: globalThis.document, fetch: globalThis.fetch, matchMedia: globalThis.matchMedia };
  Object.assign(globalThis, { document, matchMedia: () => ({ matches: false }), fetch: async (u) => ({ ok: true, text: async () => fs.readFileSync(new URL(u), 'utf8') }) });
  try {
    const { createSheet } = await import(`${S}page/sheet-metal/next_sheet.js`);
    const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
    const store = new Map(), saved = [], said = [], ran = [];
    let src = null, answer = null;
    const part = { apart: async (code, bytes) => { ran.push([code, bytes]); if (/flat_step/.test(code) && !/look\(_mill/.test(code)) return { sheet: { step: 'ISO-10303-21;', volume: answer.flat } }; return { ...plate(4, 3, 0.125, answer.units), sheet: answer.look }; } };
    const sheet = createSheet(document.getElementById('card'), { el, part, keep: { get: (k, d) => store.get(k) ?? d, set: (k, v) => store.set(k, v) }, say: (t) => said.push(t), info() {}, save: (...x) => saved.push(x), source: () => src });
    const line = document.getElementById('sheet-line'), of = (n, more = {}) => ({ key: n, name: n.toUpperCase(), from: `${n}.step`, script: 'part = step()', bytes: async () => new Uint8Array([1]), units: parts[n] && parts[n].known.inch ? 'inch' : 'mm', material: 'aluminum', ...more });
    // nothing there, and a block: no line, and no Python is run for it
    sheet.render();
    src = of('block', { res: plate(60, 40, 30, 'mm') });
    sheet.render();
    await tick();
    assert.equal(line.hidden, true);
    assert.equal(ran.length, 0);
    // a flat plate with a pocket is a part for the mill: nothing is said. A bent one says why not
    answer = { look: refused.pocket.look, units: 'mm' };
    src = of('pocket', { res: plate(60, 40, 4, 'mm') });
    sheet.render();
    await tick();
    assert.equal(line.hidden, true);
    answer = { look: refused.hem.look, units: 'mm' };
    src = of('hem', { res: plate(60, 40, 2, 'mm', true) });
    sheet.render();
    await tick();
    assert.match(line.textContent, /^Bent sheet part.*a hem/);
    assert.equal(line.querySelector('button'), null);
    // nor one that would lie on itself
    answer = { look: refused.overlap.look, units: 'mm' };
    src = of('overlap', { res: plate(60, 45, 1, 'mm', true) });
    sheet.render();
    await tick();
    assert.match(line.textContent, /^Bent sheet part.*lie on top of itself/);
    // a real one
    answer = { look: parts.tab_inch.look, units: 'inch' };
    src = of('tab_inch', { res: plate(4, 3, 0.125, 'inch', true) });
    sheet.render();
    await tick();
    assert.match(line.textContent, /^Sheet part, 0\.125 in, 1 bend/);
    const runs = ran.length;
    sheet.render();
    line.querySelector('button').click();
    await tick();
    assert.equal(ran.length, runs, 'it is asked once');
    const page = document.getElementById('laser'), text = () => page.textContent, field = (l) => page.querySelector(`[aria-label="${l}"]`), button = (t) => page.querySelectorAll('button').find((b) => b.textContent === t), enter = (l, v) => { const q = field(l); q.value = v; q.fire('change'); };
    assert.match(text(), /Sheet part, 0\.125 in, 1 bend\. Flat: 5\.261 × 3/);          // aluminum, K 0.33
    assert.match(text(), /90°, radius 0\.125/);
    assert.match(text(), /1 thing|One thing to look at/);
    assert.match(page.querySelector('iframe').srcdoc, /K-factor/);
    // what the bending shop says, kept for the next part
    enter('Its number', '1.4');
    assert.ok(field('Its number').classList.contains('bad'));
    enter('Its number', '0.45');
    assert.match(text(), /Flat: 5\.285 × 3/);
    assert.match(store.get('bends'), /"aluminum\|0\.125\|90\|0\.125":\{"k":0\.45\}/);
    button('Save DXF').click();
    assert.equal(saved[0][0], 'TAB_INCH_flat.dxf');
    assert.match(saved[0][1], /K-factor 0\.450/);
    // some shops want nothing but what is cut
    field('In the DXF').choose('1');
    button('Save DXF').click();
    assert.ok(!/\n(LINE|POLYLINE)\n8\nBEND\n/.test(saved[1][1]) && /\n(LINE|POLYLINE)\n8\nBEND\n/.test(saved[0][1]));
    saved.pop();
    field('In the DXF').choose('');
    // four of them on a sheet, then on one that is too small
    enter('How many of TAB_INCH', '4');
    assert.match(text(), /One sheet of [\d.]+ × [\d.]+, \d+ % of it used/);
    enter('Sheet across', '12');
    enter('Sheet up', '8');
    assert.match(text(), /of 12 × 8/);
    button('Save DXF').click();
    assert.equal(saved[1][0], 'TAB_INCH_sheet.dxf');
    assert.equal(saved[1][1].split('\nBEND\n').length - 2, 4);
    enter('Sheet up', '2');
    assert.match(text(), /too big for a sheet of 12 × 2/);
    assert.equal(button('Save DXF').disabled, true);
    enter('Sheet up', '');
    // another part of the same thickness, one of another, and what is no STEP file
    const file = (name, body) => Object.assign(new Blob([body]), { name, lastModified: 1 }), pick = page.querySelectorAll('input').find((q) => q.accept);
    pick.files = [file('two.step', 'ISO-10303-21;')];
    pick.fire('change');
    for (let i = 0; i < 20; i++) await tick();
    assert.match(text(), /two/);
    pick.files = [file('photo.step', 'JPEG')];
    pick.fire('change');
    answer = { look: parts.short_inch.look, units: 'inch' };
    for (let i = 0; i < 20; i++) await tick();
    page.querySelectorAll('input').find((q) => q.accept).files = [file('thin.step', 'ISO-10303-21;')];
    page.querySelectorAll('input').find((q) => q.accept).fire('change');
    for (let i = 0; i < 20; i++) await tick();
    assert.match(said.join('\n'), /photo\.step: that is not a STEP file/);
    assert.match(said.join('\n'), /thin\.step: it is 0\.075 thick, and this sheet 0\.125/);
    // the drawing's program comes: the same part, the page stays, and nothing is asked again. In between there is no part for a moment
    const asked = ran.length, { res } = src;
    src = null;
    sheet.render();
    src = of('tab_inch', { key: 'as a program', res: { ...res } });
    sheet.render();
    await tick();
    assert.ok(document.getElementById('laser'));
    assert.equal(ran.length, asked);
    assert.match(line.textContent, /^Sheet part/);
    // another program on the card: the page goes
    src = of('block', { res: plate(60, 40, 30, 'mm') });
    sheet.render();
    assert.equal(document.getElementById('laser'), null);
    // asked for a part that is none (from "Print or save"): it says so
    answer = { look: { other: 'too thick' }, units: 'mm' };
    await sheet.open();
    assert.match(document.getElementById('laser').textContent, /It is no sheet part: it has to be one thickness/);
  } finally { Object.assign(globalThis, kept); }
});

test('another part is another part: the other hand, a file saved again, its threads; and what is left out is said', { skip: !can && 'needs a newer node' }, async () => {
  const { document } = createPage('<html><head></head><body><div id="main"><div id="card"></div></div></body></html>'), kept = { document: globalThis.document, fetch: globalThis.fetch, matchMedia: globalThis.matchMedia };
  Object.assign(globalThis, { document, matchMedia: () => ({ matches: false }), fetch: async (u) => ({ ok: true, text: async () => fs.readFileSync(new URL(u), 'utf8') }) });
  try {
    const { createSheet, samePart } = await import(`${S}page/sheet-metal/next_sheet.js`);
    const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
    const one = { ...plate(4, 3, 0.125, 'inch', true) }, moved = (f) => ({ ...one, verts: Array.from({ length: one.verts.length / 3 }, (_v, i) => f(one.verts.slice(3 * i, 3 * i + 3))).flat() });
    // the same part turned and moved; its mirror image; one point (of a hole, say) in another place
    assert.ok(samePart(one, moved(([x, y, z]) => [5 - y, x + 1, z - 2])));
    assert.ok(!samePart(one, moved(([x, y, z]) => [-x, y, z])));
    assert.ok(!samePart(one, moved(([x, y, z]) => [x === 4 && y === 3 ? 3.9 : x, y, z])));
    let src = null, ran = 0, marks = [];
    const part = { apart: async () => { ran += 1; return { ...one, engravings: marks, sheet: parts.tab_inch.look }; } }, store = new Map();
    const sheet = createSheet(document.getElementById('card'), { el, part, keep: { get: (k, d) => store.get(k) ?? d, set: (k, v) => store.set(k, v) }, say() {}, info() {}, save() {}, source: () => src });
    const show = async (res, key = 'a.step 9000') => { src = { key, name: 'A', from: 'a.step', script: 'part = step()', bytes: async () => new Uint8Array([1]), units: 'inch', material: 'steel', res }; sheet.render(); await tick(); };
    await show(one);
    assert.equal(ran, 1);
    // the right hand part after the left hand one, then a file of the same name and length with something else in it: both are looked at
    await show({ ...moved(([x, y, z]) => [-x, y, z]), tris: one.tris.map((_v, i, t) => t[[0, 2, 1][i % 3] + i - (i % 3)]) }, 'right.step 9000');
    assert.equal(ran, 2);
    await show(moved(([x, y, z]) => [x === 4 && y === 3 ? 3.9 : x, y, z]), 'right.step 9000');
    assert.equal(ran, 3);
    // its program has the threads that were chosen after the drawing was opened: the open page names them, and nothing is asked again
    await show(one);
    await sheet.open();
    const html = () => document.getElementById('laser').querySelector('iframe').srcdoc;
    assert.doesNotMatch(html(), /Tap/);
    const asked = ran;
    await show({ ...one, threads: [{ thread: '1/4-20', drill: 0.201 }] }, 'as a program');
    assert.equal(ran, asked);
    assert.match(html(), /Tap 1\/4-20, hole 0\.201/);
    // one number of the sheet's size alone
    const page = document.getElementById('laser'), enter = (l, v) => { const q = page.querySelector(`[aria-label="${l}"]`); q.value = v; q.fire('change'); };
    enter('How many of A', '3');
    enter('Sheet across', '12');
    assert.match(page.textContent, /size of the sheet needs both numbers/);
    enter('Sheet up', '20');
    assert.doesNotMatch(page.textContent, /needs both numbers/);
    // another part on the sheet: the page to print has its bends as well
    const pick = page.querySelectorAll('input').find((q) => q.accept);
    pick.files = [Object.assign(new Blob(['ISO-10303-21;']), { name: 'second.step', lastModified: 1 })];
    marks = [{ face: '+Z', kind: 'carve', z: 0, strokes: [] }];
    pick.fire('change');
    for (let i = 0; i < 20; i++) await tick();
    assert.equal(html().split('<h2>Bends</h2>').length - 1, 2);
    assert.match(html(), /<h1>second<\/h1>/);
    assert.match(page.textContent, /second: Carved letters or shapes are left out/);
  } finally { Object.assign(globalThis, kept); }
});

test('a part of another metal is never sent off as mild steel without a word', { skip: !can }, async () => {
  const { metals } = await import(`${S}page/sheet-metal/next_sheet.js`), names = (own) => metals(own).list.map(([k]) => k);
  assert.deepEqual([metals('titanium').now, names('titanium').at(-1), metals('titanium').list.at(-1)[1]], ['titanium', 'titanium', 'Titanium']);
  assert.deepEqual([metals('copper').now, metals('stainless').now, metals('').now, metals('moon dust').now], ['brass', 'stainless', 'steel', 'steel']);
  assert.equal(names('copper').length, 4);
});
