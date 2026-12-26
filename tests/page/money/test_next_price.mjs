// "Price" on the card (page/money/next_price.js): the numbers, what they are made of, and the box on a page made of nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { guessOf, handlingOf, numberIn, money, roughOf, sideWork, stuffOf, poundsOf, changesIn, programsOf, costOf, offerText, timeWords, createPrice } from '../../../page/money/next_price.js';
import { changeWords } from '../../../planner/speeds-and-feeds/machine_time.js';
import { createPage } from '../../helpers/fake_page.mjs';

const segs = (...tools) => tools.map((tool, i) => ({ type: 'feed', tool, line: i + 1, start: [0, 0, 0], end: [1, 0, 0] }));
const block = (x, y, z, more = {}) => ({ min: [0, 0, -z], max: [x, y, 0], material: '', units: 'inch', ...more });

test('numbers as people type them, and money', () => {
  assert.deepEqual(['90', ' 4,50 ', '$1,250.00', '1,250', '1 250', '.5', '12.', '15 %', '0', '0,125'].map(numberIn), [90, 4.5, 1250, 1250, 1250, 0.5, 12, 15, 0, 0.125]);
  assert.deepEqual(['', '  ', null, undefined].map(numberIn), [null, null, null, null]);
  assert.ok(['x', '-3', '1.2.3', '1.250,00', '5 or 6', '9'.repeat(400)].every((t) => Number.isNaN(numberIn(t))));
  assert.deepEqual([money(125000), money(5, '€'), money(25000, 'kr'), money(25000, 'EUR'), money(100, 'R$')], ['$1,250.00', '€0.05', '250.00 kr', '250.00 EUR', 'R$1.00']);
});

test('what a block weighs', () => {
  // 4 x 3 x 0.5 in of 6061: 6 cubic inches of 2.70 g/cm3; the same in steel
  assert.ok(Math.abs(poundsOf(block(4, 3, 0.5), stuffOf('6061 aluminum', 'aluminum').density) - 0.5853) < 1e-3);
  assert.ok(Math.abs(poundsOf(block(4, 3, 0.5), stuffOf('', 'steel').density) - 1.7016) < 1e-3);
  assert.equal(poundsOf(null, 2.7), 0);
  assert.deepEqual(stuffOf('6061 aluminum', 'aluminum'), { key: 'aluminum', name: '6061 aluminum', density: 2.7 });
  assert.deepEqual(stuffOf('1018', ''), { key: 'steel', name: '1018', density: 7.85 });
  assert.deepEqual(stuffOf('aluminum', 'steel'), { key: 'steel', name: 'steel', density: 7.85 });          // changed on the card since
  // a plastic by its name, where that says more; it has a price of its own
  assert.deepEqual(stuffOf('Nylon 6', 'plastic'), { key: 'nylon 6', name: 'Nylon 6', density: 1.14 });
  assert.equal(stuffOf('delrin', '').density, 1.41);
  // not in the table, or nobody has said what it is: it has to be weighed
  assert.deepEqual(stuffOf('Inconel 718', ''), { key: 'inconel 718', name: 'Inconel 718', density: 0 });
  assert.equal(stuffOf('inconel', 'steel').density, 0);
  // the others that can be cut: one key is no word, and is said in one
  assert.deepEqual(stuffOf('Ti-6Al-4V', ''), { key: 'titanium', name: 'Ti-6Al-4V', density: 4.43 });
  assert.deepEqual(stuffOf('', 'iron'), { key: 'iron', name: 'cast iron', density: 7.2 });
  assert.deepEqual([stuffOf('aluminum bronze', '').density, stuffOf('C932', '').density, stuffOf('carbon fiber plate', '').density, stuffOf('pine', '').key], [7.5, 8.9, 1.55, 'pine']);
  assert.ok(guessOf('inconel', '', '$') > 0);
  assert.deepEqual([roughOf('Ti-6Al-4V', ''), roughOf('', 'steel'), roughOf('inconel', ''), roughOf('', '')], [30, 2, 0, 0]);
  assert.deepEqual(stuffOf('', ''), { key: 'material', name: 'material', density: 0 });
});

test('tool changes: the number that the page says beside the minutes, and one less from the second go on where the first tool is still in', () => {
  assert.deepEqual([segs(), segs(1, 1), segs(1, 2, 2, 3), segs(1, 2, 1), segs(0, 4)].map(changesIn), [{ changes: 0 }, { changes: 0 }, { changes: 3 }, { changes: 3, stays: 1 }, { changes: 0 }]);
  assert.deepEqual(changesIn(undefined), { changes: 0 });
  for (const order of [[1, 2, 3, 1], [1, 2, 3], [4, 4, 5, 4, 6, 4]]) assert.match(changeWords(order, 2, String), new RegExp(`^, and ${changesIn(segs(...order)).changes} tool changes`));
  const line = (many) => { const l = costOf({ hour: 60 }, { many, change: 2, sides: [{ minutes: 10, many: 1, ...changesIn(segs(1, 2, 3, 1)) }] }).lines.find((q) => q.what === 'changes'); return timeWords(many).changes(l); };
  assert.deepEqual([line(1), line(10)], ['4 tool changes, 8 minutes', '31 tool changes, 62 minutes: the first tool stays in from the part before']);
});

test('one program for each side', () => {
  const f = { name: 'A', file: 'A.ngc', many: 4, plate: true, there: [{ name: 'A_B', file: 'A_B.ngc', face: '-Z', at: 5, stale: true }, { name: 'A_B2', file: 'A_B2.ngc', face: '-Z', at: 3, stale: false, many: 2 }, { name: 'A_F', file: 'A_F.ngc', face: '-Y', at: 9 }] };
  assert.deepEqual(programsOf(f, 'A').map((q) => q.name), ['A', 'A_B2', 'A_F']);
  assert.deepEqual(programsOf(f, 'a_b').map((q) => q.name), ['A', 'A_B', 'A_F']);         // the one that is open
  assert.deepEqual([programsOf(f, 'A')[0].many, programsOf({ ...f, file: '' }, 'A_F').map((q) => q.name)], [4, ['A_B2', 'A_F']]);
});

test('what it costs, and what that is made of', () => {
  const price = { hour: 90, setup: 20, next: 2, percent: 10 }, side = (minutes, changes = 0, many = 1, plate = false) => ({ minutes, changes, many, plate });
  // one part, one side: 20 min to set up, 10 to cut, 3 changes of 2 minutes, half a pound at $4
  const a = costOf(price, { many: 1, change: 2, sides: [side(10, 3)], pounds: 0.5, per: 4 });
  assert.deepEqual(a.lines.map((l) => [l.what, l.sum]), [['setup', 3000], ['cutting', 1500], ['changes', 900], ['material', 200], ['percent', 560]]);
  assert.deepEqual([a.one, a.all], [6160, 6160]);
  // ten of them with two sides: each side is set up once, and clamped nine times more
  const b = costOf(price, { many: 10, change: 2, sides: [side(10, 3), side(4)], pounds: 0.5, per: 4 });
  assert.deepEqual(b.lines.map((l) => [l.what, l.minutes, l.count, l.sum]), [['setup', 40, 2, 6000], ['cutting', 140, 0, 21000], ['changes', 60, 30, 9000], ['next', 36, 18, 5400], ['material', 0, 0, 2000], ['percent', 0, 0, 4340]]);
  assert.deepEqual([b.one, b.all, b.weight], [4774, 47740, 5]);
  // four from a plate, ten wanted: three plates, whole ones
  const c = costOf(price, { many: 10, change: 2, sides: [side(40, 0, 4, true), side(4, 0, 2)], pounds: 6, per: 1 });
  assert.deepEqual([c.goes, c.weight, c.lines.find((l) => l.what === 'cutting').minutes], [[3, 5], 18, 140]);
  // so many in vises: a block each, and the third time all four are cut as well: twelve are made and take twelve blocks
  assert.equal(costOf(price, { many: 10, change: 2, sides: [side(40, 0, 4)], pounds: 6, per: 1 }).weight, 72);
  assert.equal(costOf(price, { many: 12, change: 2, sides: [side(40, 0, 4), side(3)], pounds: 6, per: 1 }).weight, 72);
  // the lines are what the whole is, to the cent, and so is the price of one times how many
  for (let many = 1; many < 60; many += 7) for (const minutes of [0.31, 7.77, 61.3]) {
    const d = costOf({ hour: 87.5, setup: 13, percent: 17 }, { many, change: 1.3, sides: [side(minutes, 2, 3), side(1.11)], pounds: 0.333, per: 3.99 });
    assert.equal(d.lines.reduce((n, l) => n + l.sum, 0), d.all);
    assert.equal(d.one * many, d.all);
    assert.ok((d.lines.find((l) => l.what === 'rounded') || { sum: 0 }).sum < many);
  }
  // an hour that costs nothing is $0.00, not $-0.00
  const free = costOf({ hour: 0 }, { many: 3, change: 2, sides: [side(10, 2)], pounds: 0.5, per: null });
  assert.deepEqual([money(free.one), money(free.all), Object.is(free.all, 0)], ['$0.00', '$0.00', true]);
  // without a price for the material it is not in it; for nothing it is
  assert.equal(costOf(price, { many: 1, change: 2, sides: [side(10)], pounds: 0.5, per: null }).lines.some((l) => l.what === 'material'), false);
  assert.equal(costOf(price, { many: 1, change: 2, sides: [side(10)], pounds: 0.5, per: 0 }).lines.some((l) => l.what === 'material'), true);
});

test('a part that is turned over: one set-up, a turn for each holding more, and soft jaws a set-up of their own', async () => {
  const h = (more = {}) => ({ ok: true, times: 1, ...more }), jaws = h({ fixture: true }), vises = (count) => ({ copies: { way: 'vises', count } }), plate = { copies: { way: 'plate', count: 6 } };
  const of = (...holdings) => handlingOf({ holdings });
  assert.deepEqual([handlingOf(null), of(h()), of(h(), h()), of(h(), h(), h(), h({ ok: false })), of(h(), jaws, h())], [{ turns: 0, jaws: 0 }, { turns: 0, jaws: 0 }, { turns: 1, jaws: 0 }, { turns: 2, jaws: 0 }, { turns: 1, jaws: 1 }]);
  // three in vises: every one of them is turned; a plate is turned as a whole, and what is cut one part at a time is clamped as often
  assert.deepEqual([of(h(vises(3)), h(vises(3)), h(vises(3))), of(h(plate), h(plate)), of(h(plate), h(plate), h({ times: 6 }))], [{ turns: 6, jaws: 0 }, { turns: 1, jaws: 0 }, { turns: 7, jaws: 0 }]);
  const price = { hour: 90, setup: 20, next: 2, percent: 0 }, job = (many, more) => ({ many, change: 2, pounds: 0, per: null, sides: [{ minutes: 10, changes: 0, many: 1, plate: false, ...more }] }), lines = (c) => c.lines.map((l) => [l.what, l.count, l.minutes]);
  assert.deepEqual(lines(costOf(price, job(1, { turns: 1 }))), [['setup', 1, 20], ['cutting', 0, 10], ['turns', 1, 2]]);
  assert.deepEqual(lines(costOf(price, job(5, { turns: 2, jaws: 1 }))), [['setup', 1, 20], ['jaws', 1, 20], ['cutting', 0, 50], ['turns', 10, 20], ['next', 4, 8]]);
  // on the page, in plain words
  const q = page({ whole: { holdings: [h(), jaws, h()] } });
  q.p.render();
  await q.open();
  assert.deepEqual(q.table().map((r) => r[0]).filter((t) => /Setting|jaws|Turning/.test(t)), ['Setting up, 20 minutes', 'Making soft jaws, 20 minutes', 'Turning it over 1 time, 2 minutes']);
  assert.equal(q.field('next').parentElement.hidden, false);
  await q.type('many', '3');
  assert.ok(q.table().some((r) => r[0] === 'Turning them over 3 times, 6 minutes'), JSON.stringify(q.table()));
});

test('for an offer', () => {
  assert.equal(offerText({ name: 'BRACKET', material: '6061 aluminum', many: 10, one: 4774, all: 47740, sign: '$' }), 'BRACKET, 6061 aluminum\n10 pieces at $47.74 each\nTotal: $477.40');
  assert.equal(offerText({ name: 'PIN', material: '', many: 1, one: 500, all: 500, sign: 'EUR', without: true }), 'PIN\n1 piece: 5.00 EUR\nWithout the material');
});

/** the box, with a service that keeps what it is told */
function page(more = {}) {
  const { document } = createPage('<html><body><div id="price" hidden></div></body></html>');
  globalThis.document = document;
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const s = { asked: [], said: [], copied: [], shop: { price: {}, wear: null }, program: { title: 'BRACKET.ngc', version: 1, result: { segments: segs(1, 2) } }, block: block(4, 3, 0.5, { material: '6061 aluminum' }), minutes: 10, material: 'aluminum', family: null, missing: [], copies: null, mm: false, covered: false, factor: 1, previews: {}, machine: { change: 2 }, ...more };
  const merge = (a, b) => { for (const [k, v] of Object.entries(b)) if (v && typeof v === 'object' && !Array.isArray(v)) a[k] = merge(a[k] || {}, v); else if (v === null) delete a[k]; else a[k] = v; return a; };
  const box = document.getElementById('price');
  const p = createPrice(box, { el, get: async (url) => { s.asked.push(url); return s.previews[new URL(url, 'http://x').searchParams.get('name')] || { ok: false }; }, post: async (url, { action, ...body }) => { s.asked.push([url, action, body]); s.shop = { ...s.shop, price: merge(structuredClone(s.shop.price), body) }; return { ok: true, shop: s.shop }; },
    say: (t) => s.said.push(t), info: (t) => s.said.push(t), shop: () => s.shop, took: (q) => { s.shop = q; p.render(); }, program: () => ({ workpiece: s.block, gcode: s.whole ? '(HOLDING 1 OF 3: TOP UP)' : '', ...s.program }), block: () => s.block, line: () => ({ total: s.minutes, at: s.program.result.segments.concat(0).map((_, i, l) => s.minutes * i / (l.length - 1)) }), machine: () => s.machine, real: (m) => m * s.factor, kept: () => (s.early ? null : { cuts: s.cuts || null, whole: s.whole || null, material: s.material }), family: () => s.family, missing: () => s.missing, copies: () => s.copies, tools: s.tools, mm: () => s.mm, covered: () => s.covered,
    copy: async (t) => { s.copied.push(t); return s.canCopy !== false; } });
  const wait = () => new Promise((ok) => { setTimeout(ok, 5); }), field = (id) => box.querySelector(`[data-id="${id}"]`);
  return { s, p, box, field, wait, document, async open() { const d = box.querySelector('details'); d.open = true; d.fire('toggle'); await wait(); }, async type(id, text) { field(id).type(text); field(id).fire('change'); await wait(); }, out: () => box.querySelector('.price-out').textContent, table: () => box.querySelectorAll('.price-of tr').map((r) => r.children.map((c) => c.textContent)) };
}

test('one quiet line, until somebody opens it: then a price is there, by the usual numbers', async () => {
  const q = page();
  q.p.render();
  assert.deepEqual([q.box.hidden, q.box.textContent, q.s.asked], [false, 'Price', []]);
  await q.open();
  assert.match(q.out(), /^\$59\.32Setting up, 20 minutes\$30\.00/);
  assert.doesNotMatch(q.out(), /usual/);                    // (said once: in the line below, which opens the fields)
  assert.deepEqual(q.table().at(-1), ['10 % on top', '$5.39']);
  assert.equal(q.box.querySelector('.price-shop').open, false);
  assert.match(q.box.querySelector('.price-shop').textContent, /^By usual numbers: \$90\.00 an hour, about \$5\.00 a pound, 20 min to set up, 10 % on top\. Change/);
  assert.deepEqual([q.field('hour').value, q.field('hour').placeholder, q.field('per').placeholder], ['', '90', 'about 5']);
  // the first number of its own: those beside it stay what they were
  await q.type('hour', '75');
  assert.deepEqual(q.s.asked, [['/api/shop', 'price', { hour: 75, setup: 20, next: 2, percent: 10 }]]);
  assert.match(q.box.querySelector('.price-shop').textContent, /^This shop: \$75\.00 an hour, about \$5\.00 a pound/);
  // and what is emptied then is nothing
  await q.type('setup', '');
  assert.doesNotMatch(q.out(), /Setting up/);
  await q.type('hour', '90');
  await q.type('next', '');
  await q.type('per', '4,50');
  await q.type('setup', '20');
  await q.type('percent', '10 %');
  await q.type('many', '10');
  assert.deepEqual(q.s.shop.price, { hour: 90, per: { aluminum: [4.5, 'lb'] }, setup: 20, percent: 10, parts: { BRACKET: { many: 10 } } });
  assert.deepEqual(q.table(), [['Setting up, 20 minutes', '$30.00'], ['Cutting, 1 h 40 min', '$150.00'], ['20 tool changes, 40 minutes', '$60.00'], ['5.9 lb of 6061 aluminum', '$26.34'], ['10 % on top', '$26.63'], ['Rounded up to a price for one', '$0.03']]);
  assert.match(q.out(), /^\$29\.30 each, \$293\.00 for 10/);
  assert.match(q.box.querySelector('.price-shop').textContent, /^This shop: \$90\.00 an hour, \$4\.50 a pound, 20 min to set up, 10 % on top/);
  q.box.querySelectorAll('button').find((b) => b.textContent === 'Copy as text').click();
  await q.wait();
  assert.deepEqual([q.s.copied, q.s.said], [['BRACKET, 6061 aluminum\n10 pieces at $29.30 each\nTotal: $293.00'], ['Copied']]);
  // where the browser doesn't let it be copied, it is there to be copied by hand
  q.s.canCopy = false;
  q.box.querySelectorAll('button').find((b) => b.textContent === 'Copy as text').click();
  await q.wait();
  assert.match(q.box.querySelector('textarea').value, /^BRACKET/);
  q.p.render();
  assert.match(q.box.querySelector('textarea').value, /^BRACKET/);          // and stays while other things on the card change
  q.s.covered = true;
  q.p.render();
  assert.equal(q.box.hidden, true);
});

test('what is typed counts at once, and only what is a number', async () => {
  const q = page({ shop: { price: { hour: 60, per: { aluminum: [0, 'lb'] } } } });
  q.p.render();
  await q.open();
  q.field('many').type('4');
  assert.match(q.out(), /^\$14\.00 each, \$56\.00 for 4/);
  assert.deepEqual(q.s.asked, []);                          // kept when the field is left
  assert.equal(q.field('next').parentElement.hidden, false);
  for (const bad of ['4.5', 'x', '0']) {
    await q.type('many', bad);
    assert.deepEqual([q.field('many').classList.contains('bad'), q.s.asked.length], [true, 0], bad);
  }
  assert.match(q.s.said.at(-1), /^How many are wanted: a whole number from 1 on/);
  await q.type('many', '');
  assert.match(q.out(), /^\$14\.00Cutting/);
  // Enter keeps it, once
  q.field('hour').type('120');
  q.field('hour').fire('keydown', { key: 'Enter' });
  await q.wait();
  assert.deepEqual(q.s.asked, [['/api/shop', 'price', { hour: 120 }]]);
  await q.type('sign', 'EUR');
  assert.match(q.out(), /^28\.00 EUR/);
  // there is a price in any money: what nobody has said is the usual number, about as much as it is worth there
  const says = () => q.box.querySelector('.price-shop').textContent;
  await q.type('per', '');
  await q.type('hour', '');
  assert.match(says(), /^By usual numbers: 90\.00 EUR an hour, about 5\.00 EUR a pound/);
  await q.type('sign', 'kr');
  assert.match(says(), /^By usual numbers: 900\.00 kr an hour, about 50\.00 kr a pound/);
  assert.match(q.out(), /^\d[\d.]+ kr/);
});

test('kilograms for a metric part, with the price somebody typed by the pound', async () => {
  const q = page({ mm: true, shop: { price: { hour: 60, per: { aluminum: [4.5, 'lb'] } } } });
  q.p.render();
  await q.open();
  assert.equal(q.field('per').value, '9.92');
  assert.equal(q.field('per').getAttribute('aria-label'), '6061 aluminum, a kilogram');
  assert.deepEqual(q.table().at(-1), ['0.27 kg of 6061 aluminum', '$2.63']);
  q.field('per').fire('change');
  assert.deepEqual(q.s.asked, []);                          // looked at, and not changed
  await q.type('per', '10');
  assert.deepEqual(q.s.shop.price.per, { aluminum: [10, 'kg'] });
  assert.deepEqual(q.table().at(-1), ['0.27 kg of 6061 aluminum', '$2.65']);
});

test('a material that is not known is weighed, or left out', async () => {
  const q = page({ block: block(4, 3, 0.5, { material: 'Inconel', estimated: true }), material: '', shop: { price: { hour: 60 } } });
  q.p.render();
  await q.open();
  assert.match(q.out(), /1\.7 lb of Inconel\$17\.02.*Inconel is not in the list of materials here: reckoned as heavy as steel/);
  assert.deepEqual([q.field('weight').parentElement.hidden, q.field('weight').placeholder, q.field('per').placeholder], [false, 'about 1.7', 'about 10']);
  await q.type('weight', '2');
  assert.match(q.out(), /2 lb of Inconel\$20\.00/);
  assert.doesNotMatch(q.out(), /as heavy as steel/);
  await q.type('per', '30');
  assert.deepEqual(q.s.shop.price, { hour: 60, parts: { BRACKET: { weight: [2, 'lb'] } }, per: { inconel: [30, 'lb'] } });
  assert.deepEqual(q.table().at(-1), ['2 lb of Inconel', '$60.00']);
  assert.match(q.out(), /The size of the block is a guess/);
  // the next program is another part: nothing of this one's is in its fields
  Object.assign(q.s, { program: { title: 'OTHER.ngc', version: 2, result: { segments: segs(1) } }, block: block(1, 1, 1), material: 'steel' });
  q.p.render();
  await q.wait();
  assert.equal(q.field('weight').parentElement.hidden, true);
  assert.match(q.out(), /^\$10\.57Cutting, 10 minutes.*0\.28 lb of steel/);
});

test('a price waits until all that it goes by is there', async () => {
  const q = page({ early: true, tools: { cost: (work, material) => ({ sum: 1, rows: [], said: material }), rows: () => [] } });
  q.p.render();
  await q.open();
  assert.match(q.out(), /^One moment$/);                    // not 0 minutes, nor cutters reckoned as in steel
  assert.equal(q.p.item(), null);
  q.s.early = false;
  q.p.render();
  assert.match(q.out(), /Tools\$1\.00/);
  assert.equal(q.p.item().own.sides[0].minutes, 10);
});

test('what cutters cost goes by the kinds of work that the cuts are, whatever the view has by then', () => {
  const move = (line, x, more = {}) => ({ type: 'feed', tool: 1, line, start: [0, 0, 0], end: [x, 0, 0], feed_ipm: 10, ...more });
  const program = { gcode: '(T1 END MILL)\nT1 M6\n(POCKET 1)\nG1 X10\n(WALLS OF POCKET 1)\nG1 X5\n(LEFT OUT)\nG1 X5', tool_changes: [[2, 1]], result: { segments: [move(4, 10), move(6, 5), move(8, 5)] } };
  const cuts = [{ title: 'POCKET 1', tool: 1, group: 'clear', rpm: 900 }, { title: 'WALLS OF POCKET 1', tool: 1, group: 'finish', rpm: 900 }, { title: 'LEFT OUT', tool: 1, group: 'finish', rpm: 900, skip: true }];
  const is = sideWork(program, { cuts, material: 'steel', mark: 'm' }, null);
  assert.deepEqual([is.minutes, [...is.needs], [...is.kinds], is.cut, is.mark], [2, [[1, 2]], [[1, [{ group: 'clear', minutes: 1 }, { group: 'finish', minutes: 0.5 }]]], 'steel', 'm']);
  // a time line of other moves is not taken for its own
  assert.equal(sideWork({ ...program }, { cuts }, null, { at: [0], total: 0 }).minutes, 2);
  assert.equal(sideWork({ result: { segments: [] } }, null, null), null);
});

test('a program without a block is weighed too, whatever it is of', async () => {
  const q = page({ block: null, shop: { price: { hour: 60, per: { aluminum: [3, 'lb'] } } } });
  q.p.render();
  await q.open();
  assert.match(q.out(), /Without the material: what it weighs is not said\./);
  await q.type('weight', '2');
  assert.deepEqual(q.table().at(-1), ['2 lb of aluminum', '$6.00']);
});

test('all sides that have programs, however the part is held', async () => {
  const there = [{ name: 'BRACKET_B', file: 'BRACKET_B.ngc', face: '-Z', at: 3, many: 1, stale: true }], feed = [{ type: 'feed', tool: 3, start: [0, 0, 0], end: [30, 0, 0], feed_ipm: 10 }];
  const q = page({ shop: { price: { hour: 60, setup: 15, per: { aluminum: [2, 'lb'] }, parts: { BRACKET: { many: 6 } } } }, factor: 2, copies: { count: 4, way: 'plate' }, missing: ['Front'], family: { title: 'BRACKET.ngc', name: 'BRACKET', file: 'BRACKET.ngc', plate: true, many: 4, there },
    previews: { 'BRACKET_B.ngc': { ok: true, workpiece: block(9, 9, 9), result: { segments: feed } }, 'BRACKET.ngc': { ok: true, workpiece: block(4, 3, 0.5, { material: '6061' }), result: { segments: feed } } } });
  q.p.render();
  await q.open();
  await q.wait();
  assert.deepEqual(q.s.asked, ['/api/catalog/preview?name=BRACKET_B.ngc&cuts=1']);
  const minutes = q.table().find((r) => /^Cutting/.test(r[0]));
  // two plates of 10 minutes, six backs of 3, and all of it takes twice as long here; the block is the first side's
  assert.deepEqual(q.table().slice(0, 2), [['Setting up 2 sides, 30 minutes', '$30.00'], minutes]);
  assert.match(minutes[0], /^Cutting, (7\d) minutes$/);
  assert.match(q.table().find((r) => / of /.test(r[0]))[0], /^1\.2 lb of 6061 aluminum$/);
  assert.match(q.out(), /BRACKET: 4 at a time, clamped 2 times\. That makes 2 more than those wanted\./);
  assert.match(q.out(), /Not in it: front\. There is no program for it yet\./);
  assert.match(q.out(), /BRACKET_B was made for the part as it was\./);
  // quicker rapid moves were set meanwhile: the other side's minutes are asked for again
  const asked = q.s.asked.length;
  q.s.machine = { change: 2, rapid: 400 };
  q.p.render();
  await q.wait();
  assert.equal(q.s.asked.length, asked + 1);
  // the back is open: the same part, the same price, and what was typed for it
  Object.assign(q.s, { program: { title: 'BRACKET_B.ngc', version: 2, result: { segments: feed } }, minutes: 3, copies: null, block: block(9, 9, 9), family: { ...q.s.family, title: 'BRACKET_B.ngc' } });
  q.p.render();
  await q.wait();
  assert.equal(q.s.asked.at(-1), '/api/catalog/preview?name=BRACKET.ngc&cuts=1');
  assert.equal(q.field('many').value, '6');
  assert.match(q.table().find((r) => / of /.test(r[0]))[0], /^1\.2 lb of 6061$/);
  // nobody has said how many: as many as come out of one clamping
  q.s.shop = { ...q.s.shop, price: { ...q.s.shop.price, parts: {} } };
  q.p.render();
  assert.equal(q.field('many').value, '4');
  assert.match(q.out(), /each, .* for 4/);
  // one that can't be read is named
  Object.assign(q.s, { program: { ...q.s.program, version: 3 }, previews: {} });
  q.p.render();
  await q.wait();
  assert.match(q.out(), /Not in it: BRACKET, which can't be read\./);
});
