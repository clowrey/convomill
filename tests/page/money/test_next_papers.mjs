// "Quotes and invoices" (page/money/next_papers.js, quote_parts.js, paper_html.js): the numbers of a part, the page to print, the CSV, and the list, a draft and a finished paper on
// a page made of nothing. The service is the real one, papers.py, asked by a Python for each request; its own tests are in test_papers.py.
import { folderOf } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { costOf, createPrice } from '../../../page/money/next_price.js';
import { centsIn, centsText, itemOf, madeOf, numbersIn, ownLines, partOf, priced, reckon, setupOf, withNumbers } from '../../../page/money/quote_parts.js';
import { amount, dayWords, listCsv, paperCsv, paperHtml, standing } from '../../../page/money/paper_html.js';
import { createPapers } from '../../../page/money/next_papers.js';
import { createPage } from '../../helpers/fake_page.mjs';

const DAY = '2026-12-23', PIC = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString('base64')}`;
const own = (more = {}) => ({ hour: 91.75, setup: 20, next: 2, percent: 17.5, change: 2, per: 4.5, pounds: 0.59, guess: false, sides: [{ minutes: 10.123, changes: 3, many: 1, plate: false }], ...more });

test('amounts and numbers as people type them', () => {
  assert.deepEqual(['47.74', '1,250.00', '4,50', '', '0.29', '1.005', 'x', '-3', '19.99'].map(centsIn), [4774, 125000, 450, null, 29, NaN, NaN, NaN, 1999]);
  assert.deepEqual([4774, 5, 0, -120, null].map(centsText), ['47.74', '0.05', '0.00', '-1.20', '']);
  for (let c = 0; c < 300000; c += 37) assert.equal(centsIn(centsText(c)), c);
  assert.deepEqual(['1, 10, 50', '10', '5 5 2', '', '0', '1.5', 'a'].map(numbersIn), [[1, 10, 50], [10], [5, 2], null, null, null, null]);
});

test('a part costs what Price says, for every number, and with its set-up apart', () => {
  const o = own(), p = partOf({ name: 'BRACKET', many: 10, own: o }), price = { hour: o.hour, setup: 20, next: 2, percent: 17.5 }, job = (many) => ({ many, change: 2, sides: o.sides, pounds: 0.59, per: 4.5 });
  assert.equal(p.steps[0].one, costOf(price, job(10)).one);
  withNumbers(p, [1, 10, 50]);
  assert.deepEqual(p.steps.map((s) => s.one), [1, 10, 50].map((n) => costOf(price, job(n)).one));
  assert.equal(p.pick, 1);                                  // the one that counted still does
  assert.ok(p.steps[0].one > p.steps[1].one && p.steps[1].one > p.steps[2].one);
  // set-up apart: 20 minutes at 91.75 and 17.5 % on top, once; the pieces are cheaper by about that
  assert.equal(setupOf(o), Math.round(Math.round(20 * 91.75 / 60 * 100) * 1.175));
  const with10 = p.steps[1].one * 10;
  p.setup = setupOf(o);
  priced(p);
  assert.ok(Math.abs(p.steps[1].one * 10 + p.setup - with10) <= 20, `${p.steps[1].one * 10 + p.setup} ${with10}`);
  // what somebody typed stays
  Object.assign(p.steps[2], { one: 999, hand: true });
  withNumbers(p, [50, 100]);
  assert.deepEqual([p.steps[0].one, p.pick], [999, 0]);
  assert.equal(p.steps[1].one, reckon(o, 100, true).one);
  const said = ownLines(o, { many: 50, one: 99999 }, false, '$').flat().join(' ');
  assert.match(said, /Setting up, 20 minutes .*Cutting, .*150 tool changes, .*Clamping 49 more, .*17\.5 % on top .*at \$91\.75 an hour .*more by \$/);
});

test('a part that is turned over: the turns are in every piece, the soft jaws in the set-up', () => {
  const o = own({ hour: 60, setup: 20, next: 3, percent: 0, change: 0, per: 0, sides: [{ minutes: 10, changes: 0, many: 1, plate: false, turns: 2, jaws: 1 }] }), five = reckon(o, 5), apart = reckon(o, 5, true);
  assert.deepEqual(five.lines.filter((l) => /setup|jaws|turns|next/.test(l.what)).map((l) => [l.what, l.minutes]), [['setup', 20], ['jaws', 20], ['turns', 30], ['next', 12]]);
  assert.deepEqual([setupOf(o), apart.all + setupOf(o)], [4000, five.all]);
  assert.match(ownLines(o, { many: 5, one: five.one }, false, '$').flat().join(' '), /Making soft jaws, 20 minutes .*Turning them over 10 times, 30 minutes/);
  const seg = { type: 'feed', tool: 1, line: 1, start: [0, 0, 0], end: [50, 0, 0], feed_ipm: 10 }, h = { ok: true, times: 1 }, pre = { ok: true, workpiece: { min: [0, 0, -1], max: [1, 1, 0] }, result: { segments: [seg] }, gcode: '(HOLDING 1 OF 3: TOP UP)', kept: { whole: { holdings: [h, { ...h, fixture: true }, h] } } };
  const { item } = itemOf({ ok: true, name: 'ARM', material: '', sides: [{ name: 'ARM', file: 'ARM.ngc', many: 1 }] }, [pre], {}, { machine: {}, real: (m) => m });
  assert.deepEqual([item.own.sides[0].turns, item.own.sides[0].jaws], [1, 1]);
});

test('a program of the list, as Price would reckon it', () => {
  const seg = (tool, x) => ({ type: 'feed', tool, line: 1, start: [0, 0, 0], end: [x, 0, 0], feed_ipm: 10, rpm: 1000 }), wp = { min: [0, 0, -0.5], max: [4, 3, 0], material: '6061 aluminum' }, pre = { ok: true, workpiece: wp, result: { segments: [seg(1, 50), seg(2, 50)] } };
  const got = { ok: true, name: 'ARM', material: '', sides: [{ name: 'ARM', file: 'ARM.ngc', many: 1, plate: false }, { name: 'ARM_B', file: 'ARM_B.ngc', many: 1, plate: false }] }, how = { machine: { change: 1 }, real: (m) => m * 2 };
  const shop = { hour: 60, setup: 10, per: { aluminum: [4, 'lb'] }, parts: { ARM: { many: 6 } } }, { item, unread } = itemOf(got, [pre, pre], shop, how);
  assert.deepEqual([item.program, item.material, item.many, unread, item.without, item.own.guess, item.own.per], ['ARM.ngc', '6061 aluminum', 6, [], false, false, 4]);
  assert.deepEqual(item.own.sides.map((s) => [+s.minutes.toFixed(6), s.changes]), [[20, 2], [20, 2]]);
  assert.ok(Math.abs(item.own.pounds - 0.5853) < 1e-3);
  assert.equal(partOf(item).steps[0].one, costOf({ hour: 60, setup: 10, next: 0, percent: 0 }, { many: 6, change: 1, sides: item.own.sides, pounds: item.own.pounds, per: 4 }).one);
  // a side that can't be read: no price, and it is typed. In any money there is one
  assert.equal(partOf(itemOf(got, [pre, null], shop, how).item).steps[0].one, null);
  assert.equal(itemOf(got, [pre, pre], { sign: 'kr' }, how).item.own.hour, 900);
  // the shop has said nothing yet: by the usual numbers
  assert.deepEqual((({ hour, setup, next, percent }) => [hour, setup, next, percent])(itemOf(got, [pre, pre], {}, how).item.own), [90, 20, 2, 10]);
  assert.equal(itemOf(got, [pre, pre], { hour: 60 }, how).item.own.guess, true);                // a rough guess is said to be one
  assert.equal(itemOf(got, [pre, pre], { hour: 60, sign: 'EUR' }, how).item.without, false);
});

// ------------------------------------------------------------------ the page to print
const paper = (more = {}) => ({ id: 1, rev: 3, kind: 'quote', state: 'sent', no: 'Q1001', from: 0, head: { name: 'Little <Shop>', address: '1 Main St\nTown', terms: 'Net 30', pay: 'By check' }, date: DAY, until: '2027-01-22', paid: [], paid_sum: 0, open: 0, invoices: [], chosen: [1], ordered: [], pictures: { a: PIC },
  body: { customer: { name: 'Hill & Co', address: 'Road 5', tax_no: '' }, ref: 'PO 7', sign: '$', text: '', tax_name: 'Sales tax', tax_rate: 8.875, extras: [{ text: 'Discount', less: true, sum: null, percent: 5 }],
    parts: [{ name: 'ARM', picture: 'a', size: '4 \u00d7 3 \u00d7 0.5 in', material: '6061', note: '', pick: 1, setup: 3000, steps: [{ many: 1, one: 9000 }, { many: 10, one: 4774 }], own: own({ hour: 91.75 }) }] },
  sums: { parts: [{ many: 10, one: 4774, goods: 47740, setup: 3000, sum: 50740 }], extras: [{ of: 50740, sum: -2537 }], net: 48203, tax: 4278, total: 52481 }, ...more });

test('the page to print has what the customer needs and nothing of what the shop reckons with', () => {
  const html = paperHtml(paper()), text = html.replace(/<style>[^]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const t of ['Quote Q1001', 'December 23, 2026', 'Valid until January 22, 2027', 'PO 7', 'Hill &amp; Co', 'ARM', '4 \u00d7 3 \u00d7 0.5 in', '$47.74', '$477.40', 'Set-up for ARM, once', '$30.00', 'Other numbers: 1 at $90.00 each', 'Discount, 5 % of $507.40', '\u2212$25.37', 'Sales tax, 8.875 %', '$42.78', 'Total $524.81', 'Net 30']) assert.ok(text.includes(t), `${t}: ${text}`);
  assert.doesNotMatch(text, /91\.75|17\.5|minute|hour|on top|By check/i);
  assert.ok(html.includes(PIC) && !html.includes('<Shop>'));
  // the same whether a price was reckoned or typed
  const bare = paper();
  bare.body.parts[0].own = null;
  assert.equal(paperHtml(bare), html);
  assert.doesNotMatch(html, /size:\s*(A4|letter)/i);                   // the paper is the printer's
  assert.match(html, /<button onclick="print\(\)">/);
  assert.doesNotMatch(paperHtml(paper(), true), /<button/);
  assert.match(paperHtml(paper({ state: 'draft', no: '' })), /this is no quote yet/);
  const bad = paper();
  bad.pictures.a = 'data:image/jpeg;base64,AA"onerror="x';
  assert.doesNotMatch(paperHtml(bad), /onerror/);
});

test('with the cost breakdown each part says what its price is made of, and the lines add up to it', () => {
  const p = paper();
  p.body.breakdown = true;
  p.body.parts.push({ ...p.body.parts[0], name: 'By <hand>', setup: 0, own: null });
  p.sums.parts.push({ many: 10, one: 4774, goods: 47740, setup: 0, sum: 47740 });
  const html = paperHtml(p), text = html.replace(/<style>[^]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const t of ['Cost breakdown: $507.40 for 10, at $91.75 an hour', 'Setting up, 20 minutes $30.58', 'Cutting, 1 h 41 min', '30 tool changes, 60 minutes $91.75', 'Clamping 9 more, 18 minutes', 'Material $26.55', '17.5 % on top']) assert.ok(text.includes(t), `${t}: ${text}`);
  assert.equal(html.match(/class="made"/g).length, 1);                 // nothing is known of the one typed by hand
  // after the set-up's own line: it is of both
  assert.ok(html.indexOf('Set-up for ARM, once') < html.indexOf('class="made"') && html.indexOf('class="made"') < html.indexOf('By &lt;hand&gt;'));
  assert.doesNotMatch(paperCsv(p), /91\.75|17\.5|breakdown/i);
  // below the part's name, with pictures and without
  assert.match(html, /class="made"><td class="pic"><\/td><td colspan="4">/);
  p.pictures = {};
  assert.match(paperHtml(p), /class="made"><td colspan="4">/);
});

test('the lines of a breakdown always add up to what the paper asks for: rounded, typed over, set-up apart, for nothing', () => {
  const add = (made) => made.rows.reduce((n, r) => n + r[1], 0), last = (made) => made.rows.at(-1)[0];
  for (const o of [own(), own({ percent: 0 }), own({ per: null, guess: true }), own({ sides: [{ minutes: 3.3, changes: 2, many: 4, plate: true, tools: 1.27, turns: 1, jaws: 1 }, { minutes: 7, changes: 1, many: 1, plate: false }] })]) for (const many of [1, 3, 7, 250]) {
    const one = reckon(o, many).one, apart = reckon(o, many, true).one, setup = setupOf(o), at = (each, once = 0) => ({ many, one: each, goods: each * many, setup: once, sum: each * many + once });
    const plain = madeOf(o, at(one), '$'), split = madeOf(o, at(apart, setup), '$');
    for (const [made, sum] of [[plain, one * many], [split, apart * many + setup]]) { assert.equal(add(made), sum); assert.doesNotMatch(last(made), /agreed/); assert.ok(made.rows.every((r) => Number.isInteger(r[1]))); }
    for (const each of [one + 500, Math.max(0, one - 500), 0]) { const made = madeOf(o, at(each), '$'); assert.equal(add(made), each * many); assert.equal(last(made), 'Adjusted to the price agreed'); }
  }
  assert.equal(madeOf(null, { many: 1, sum: 5 }, '$'), null);
  assert.equal(madeOf(own(), null, '$'), null);
});

test('a set-up that somebody has typed is called one, on the paper and in the panel', () => {
  const sum = (made) => made.rows.reduce((n, r) => n + r[1], 0), at = (o, many, setup, one = reckon(o, many, true).one) => ({ many, one, goods: one * many, setup, sum: one * many + setup });
  const bare = own({ setup: 0 }), with20 = own();
  for (const [o, many, setup, words] of [[bare, 1, 5000, 'Set-up, once'], [bare, 600, 500, 'Set-up, once'], [with20, 1, 10000, 'More for the set-up, as agreed'], [with20, 7, 100, 'Less for the set-up, as agreed']]) {
    const once = setupOf(o), a = at(o, many, setup), made = madeOf(o, a, '$'), row = made.rows.find((r) => r[0] === words), said = ownLines(o, a, setup, '$');
    assert.deepEqual([row[1], sum(made)], [setup - once, a.sum], words);
    assert.ok(made.rows.every((r) => !/Adjusted/.test(r[0]) && (r[0] !== 'Rounding' || Math.abs(r[1]) <= many + 1)), JSON.stringify(made.rows));
    assert.ok(said.some((r) => r[0] === words && r[1] === amount(setup - once, '$')), JSON.stringify(said));
    assert.ok(said.every((r) => !/another one/.test(r[0])));
  }
  // and a price typed beside it is still that
  const a = at(bare, 1, 5000, 99999), made = madeOf(bare, a, '$');
  assert.deepEqual([made.rows.at(-1)[0], made.rows.at(-2)[0], sum(made)], ['Adjusted to the price agreed', 'Set-up, once', a.sum]);
  // as reckoned: neither
  assert.ok(madeOf(with20, at(with20, 3, setupOf(with20)), '$').rows.every((r) => !/set-up, as|once/.test(r[0])));
});

test('in print a part stays with its set-up and its breakdown', () => {
  const p = paper();
  p.body.breakdown = true;
  const html = paperHtml(p);
  assert.match(html, /<tr class="setup"><td/);
  assert.match(html, /tr:has\(\+ \.made\), tr:has\(\+ \.setup\) \{ break-after: avoid; \}/);
});

test('an invoice says how to pay, what was paid and what is open', () => {
  const p = paper({ kind: 'invoice', no: '1001', paid: [{ at: DAY, sum: 10000 }], paid_sum: 10000, open: 42481 }), text = paperHtml(p).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const t of ['Invoice 1001', 'Due January 22, 2027', 'How to pay By check', 'Paid, December 23, 2026 \u2212$100.00', 'Still to pay $424.81']) assert.ok(text.includes(t), t);
  assert.match(paperHtml({ ...p, state: 'cancelled' }), /Cancelled: nothing is to be paid/);
  assert.deepEqual([standing({ ...p, paid: 1 }, DAY).word, standing(p, '2027-02-01').word, standing({ ...p, open: 0 }, '2027-02-01').word, standing(paper(), '2027-02-01').word, standing(paper({ state: 'draft' }), DAY).word], ['Paid in part', 'Overdue', 'Paid', 'Run out', 'Not finished']);
  assert.deepEqual([amount(-5, 'EUR'), dayWords('x')], ['\u22120.05 EUR', '']);
});

test('CSV: numbers are numbers, the lines of a paper add up to its total, and a name is never a formula', () => {
  const p = paper();
  p.body.customer.name = '=1+1, "x"';
  const rows = paperCsv(p).trim().split('\r\n');
  assert.equal(rows.length, 5);
  assert.ok(rows[1].startsWith('Quote,Q1001,2026-12-23,2027-01-22,"\'=1+1, ""x""",PO 7,ARM,'));
  assert.equal(rows.slice(1).reduce((n, r) => n + Math.round(Number(r.split(',').at(-2)) * 100), 0), p.sums.total);
  assert.equal(rows[3].split(',').at(-2), '-25.37');
  assert.doesNotMatch(rows.join(), /91\.75|17\.5/);
  const list = listCsv([{ kind: 'invoice', no: '1001', date: DAY, until: '', customer: 'Hill', ref: '', parts: ['A', 'B'], net: 48203, tax_name: '', tax_rate: 7, tax: 4278, total: 52481, paid: 0, open: 52481, sign: '$', state: 'sent' }], DAY).trim().split('\r\n');
  assert.equal(list[1], 'Invoice,1001,2026-12-23,,Hill,,A; B,482.03,Tax,7,42.78,524.81,0.00,524.81,$,Sent');
  assert.equal(list[0].split(',').length, list[1].split(',').length);
});

// ------------------------------------------------------------------ on the page
/** papers.py itself: one Python for each request, with a folder of its own. Today's jobs take what is in the list */
const ASK = `import sys, json; sys.path.insert(0, sys.argv[1]); import folders; folders.import_all(); from pathlib import Path; from papers import Papers
class J:
    def action(self, r): open(sys.argv[2] + ".jobs", "a").write(json.dumps([r["name"], r["many"]]) + "\\n"); return {"ok": True, "message": ""}
p = Papers(lambda: Path(sys.argv[2]), lambda: J(), lambda: [Path("ARM.ngc"), Path("ROD.ngc")]); r = json.loads(sys.stdin.read()); print(json.dumps(p.says(**r["get"]) if "get" in r else p.action(r["post"])))`;
function page(t, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'papers-')), file = path.join(dir, 'papers.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { document } = createPage('<html><head></head><body><div id="papers"></div></body></html>');
  globalThis.document = document;
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const ask = (req) => { const r = spawnSync('python3', ['-B', '-c', ASK, folderOf('folders.py'), file], { input: JSON.stringify(req), encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); return JSON.parse(r.stdout); };
  const seg = (tool, x) => ({ type: 'feed', tool, line: 1, start: [0, 0, 0], end: [x, 0, 0], feed_ipm: 10, rpm: 1000 });
  const s = { said: [], told: [], posts: [], sheets: [], files: [], asked: [], yes: true, shown: null, shows: 0, jobs: 0, price: { hour: 60, setup: 10, per: { aluminum: [4, 'lb'] } }, open: { name: 'ARM.ngc', size: '4 \u00d7 3 \u00d7 0.5 in', picture: async () => PIC }, ...more };
  const box = document.getElementById('papers'), p = createPapers(box, { el, today: () => DAY, shrink: async (u) => { if (typeof u !== 'string') throw new Error('no picture'); return u; }, say: (x) => s.said.push(x), info: (x) => s.told.push(x), ask: async (q) => { s.asked.push(q); return s.yes; }, show: () => { s.shows += 1; }, price: () => s.price, machine: () => ({ change: 1 }), real: (m) => m, here: () => s.open,
    sheet: (o) => { s.shown = o; s.sheets.push(o.html(true)); }, shown: (o) => s.shown === o, save: (...f) => s.files.push(f), changed: () => { s.jobs += 1; }, ready: s.ready, tools: s.tools,
    post: async (url, body) => { assert.equal(url, '/api/papers'); if (s.off) return { ok: false, message: 'No connection to the machine service' }; s.posts.push(body.action); const text = JSON.stringify(body); await null; return ask({ post: JSON.parse(text) }); },
    get: async (url) => {
      const u = new URL(url, 'http://x'), q = Object.fromEntries(u.searchParams);
      if (s.shut) throw new Error('not logged in');
      if (u.pathname === '/api/catalog') return { items: [{ name: 'ARM.ngc', origin: {} }, { name: 'ARM_B.ngc', origin: { other_side: true } }, { name: 'ROD.ngc' }] };
      if (u.pathname === '/api/catalog/preview' && s.lost) { s.lost -= 1; throw new Error('no link'); }
      if (u.pathname === '/api/catalog/preview') return { ok: true, workpiece: { min: [0, 0, -1], max: [1, 1, 0], material: 'steel' }, result: { segments: [seg(1, 50)] } };
      if (q.program) return /^(ARM|ROD)/.test(q.program) ? { ok: true, name: q.program.slice(0, 3), material: '', sides: [{ name: q.program.slice(0, 3), file: q.program, many: 1, plate: false }] } : { ok: false, message: 'not in the list' };
      return ask({ get: { wanted: q.id || '', today: q.today } });
    } });
  const wait = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => { setTimeout(r, 0); }); }, at = (id) => box.querySelector(`[data-id="${id}"]`);
  const btn = (text) => box.querySelectorAll('button').find((b) => b.textContent === text);
  return { s, p, box, wait, at, btn, document, kept: () => JSON.parse(fs.readFileSync(file, 'utf8')), jobs: () => fs.readFileSync(`${file}.jobs`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), async press(text) { assert.ok(btn(text), `no button ${text}: ${box.querySelectorAll('button').map((b) => b.textContent).join(' | ')}`); btn(text).click(); await wait(); }, async type(id, text) { at(id).type(text); at(id).fire('change'); await wait(); }, sums: () => box.querySelector('.paper-sums').textContent };
}

test('with nothing typed it goes to the end, and says that it is a sample', async (t) => {
  for (const open of [{ name: 'ARM.ngc', size: '4 in', picture: () => PIC }, null]) {
    const q = page(t, { open, price: {} });
    await q.p.load();
    for (const kind of ['quote', 'invoice']) {
      await q.press(`New ${kind}`);
      const grey = (id) => q.at(id).placeholder;
      assert.deepEqual([q.at('c-name').value, grey('c-name'), grey('h-name'), grey('h-terms'), grey('h-dq'), grey('tax-rate')], ['', 'Sample customer', 'Test shop', 'Payment within 30 days of the invoice.', '30', '0']);
      assert.deepEqual([q.at('date').value, q.at('until').value, q.at('date').classList.contains('usual'), q.at('sign').value], [DAY, '2027-01-22', true, '$']);
      if (!open) assert.deepEqual([q.at('p0-name').value, grey('p0-name'), q.at('p0-one0').value, q.at('p0-one0').classList.contains('usual')], ['', 'Part 1', '90.00', true]);
      assert.equal(q.box.querySelectorAll('.verdict').length, 0);
      await q.press('Look at it');
      assert.match(q.s.sheets.at(-1), /Test shop[^]*Sample customer[^]*Sample: put in your shop&#39;s name/);
      await q.press('Finish it');
      assert.match(q.s.sheets.at(-1), /SAMPLE-\d[^]*Payment within 30 days[^]*Sample: put in your shop&#39;s name/);
      assert.deepEqual(q.s.said, []);
      await q.press('All');
    }
    assert.equal(q.box.querySelectorAll('.paper-row').length, 2);
  }
});

test('a program whose answer is lost on its way is asked for again: it can be read', async (t) => {
  const q = page(t, { lost: 1 });
  await q.p.load();
  q.btn('New quote').click();
  for (let i = 0; i < 300 && !q.at('p0-one0'); i += 1) await new Promise((r) => { setTimeout(r, 10); });
  const [part] = q.kept().papers[0].body.parts;
  assert.deepEqual([q.s.lost, q.s.said, part.own.sides[0].minutes, part.steps[0].one > 0], [0, [], 5, true]);
});

test('what is typed takes the place of what is made up, and stays', async (t) => {
  const q = page(t, { open: null });
  await q.p.load();
  await q.press('New quote');
  await q.type('date', '2026-12-01');
  assert.deepEqual([q.at('date').classList.contains('usual'), q.at('until').value, q.at('until').classList.contains('usual')], [false, '2026-12-31', true]);
  await q.type('p0-one0', '12');
  await q.type('h-name', 'Little Shop');
  await q.type('h-terms', 'none');
  await q.press('Look at it');
  assert.match(q.s.sheets.at(-1), /Little Shop[^]*\$12\.00[^]*Sample: put in the customer&#39;s name/);
  assert.doesNotMatch(q.s.sheets.at(-1), /Payment within|Terms/);
  await q.type('c-name', 'Ann');
  assert.doesNotMatch(q.s.sheets.at(-1), /class="sample"/);
  await q.type('p0-one0', '');
  assert.equal(q.at('p0-one0').value, '60.00');                        // an hour of this shop
});

test('from the first word to a paid invoice', async (t) => {
  const q = page(t);
  await q.p.load();
  assert.match(q.box.textContent, /None yet\. A quote begins here/);
  await q.press('New quote');
  assert.match(q.box.querySelector('.paper-bar').textContent, /Quote, not finished/);
  // the open program, with its picture and size; then one from the list, and one by hand
  assert.match(q.box.textContent, /Add ARM/);
  assert.deepEqual([q.at('p0-name').value, q.at('p0-size').value, q.at('p0-material').value, q.at('p0-many').value], ['ARM', '4 \u00d7 3 \u00d7 0.5 in', 'steel', '1']);
  assert.equal(q.box.querySelector('.paper-top img').src, PIC);
  await q.press('Add a program');
  assert.equal(q.btn('ARM_B'), undefined);                             // another side is no part
  q.at('pick').type('ro');
  await q.press('ROD');
  assert.equal(q.at('p1-name').value, 'ROD');
  await q.type('p0-many', '1, 10, 50');
  const ones = [0, 1, 2].map((k) => Number(q.at(`p0-one${k}`).value));
  assert.ok(ones[0] > ones[1] && ones[1] > ones[2], ones.join());
  // the second number counts
  const radio = q.box.querySelectorAll('.paper-step input').filter((e) => e.getAttribute('type') === 'radio')[1];
  radio.fire('change');
  await q.wait();
  await q.type('p0-one1', '12.34');
  await q.type('p1-one0', '20');
  assert.match(q.sums(), /^Total\$143\.40/);
  await q.press('Add a line');
  await q.type('x0-text', 'Regular customer');
  q.box.querySelector('.paper-extra select').choose('1');
  await q.wait();
  await q.type('x0-sum', '10 %');
  await q.type('tax-rate', '8.875');
  assert.match(q.sums(), /^Sum\$129\.06Tax, 8\.875 %\$11\.45Total\$140\.51December 23, 2026/);
  await q.type('h-name', 'Little Shop');
  await q.type('h-dq', '30');
  await q.type('c-name', 'Hill Pumps');
  await q.type('c-address', '1 Main St');
  await q.press('Look at it');
  assert.match(q.s.sheets.at(-1), /this is no quote yet/);
  assert.doesNotMatch(q.s.sheets.at(-1), /class="sample"/);
  await q.type('ref', 'PO 7');
  assert.match(q.s.sheets.at(-1), /PO 7/);                             // what is looked at goes along with what is typed
  assert.equal(q.kept().papers[0].body.ref, 'PO 7');
  await q.press('Finish it');
  assert.match(q.s.told.at(-1), /quote Q1001/);
  assert.match(q.s.sheets.at(-1), /<h1>Quote<\/h1>.*Q1001/);
  assert.match(q.sums(), /valid until January 22, 2027/);
  assert.deepEqual(q.box.querySelectorAll('input').map((e) => e.dataset.id), ['breakdown']);             // nothing to change on it, but for what is shown
  // they take 50 of the first
  const s = q.at('take0');
  s.choose('2');
  await q.wait();
  await q.press('Put it on today\u2019s jobs');
  assert.deepEqual([q.jobs(), q.s.jobs, q.kept().papers[0].state], [[['ARM.ngc', 50], ['ROD.ngc', 1]], 1, 'accepted']);
  await q.press('Make the invoice');
  assert.match(q.box.querySelector('.paper-bar').textContent, /Invoice, not finished/);
  assert.equal(q.at('p0-many').value, '50');
  await q.press('Finish it');
  assert.match(q.box.querySelector('.paper-bar').textContent, /Invoice 1001Sent/);
  // paid in two goes
  const open = q.at('paid').value;
  await (async () => { q.at('paid').type('10'); q.box.querySelector('form').fire('submit'); await q.wait(); })();
  assert.match(q.box.querySelector('.paper-bar').textContent, /Paid in part/);
  assert.equal(centsIn(q.at('paid').value), centsIn(open) - 1000);
  q.box.querySelector('form').fire('submit');
  await q.wait();
  assert.match(q.box.querySelector('.paper-bar').textContent, /Paid$/);
  await q.press('From quote Q1001');
  await q.press('Invoice 1001');
  await q.press('CSV');
  assert.equal(q.s.files.at(-1)[0], 'Invoice_1001.csv');
  // the list, and what is found in it
  await q.press('All');
  const names = () => q.box.querySelectorAll('.paper-row').map((r) => r.querySelector('em').textContent.split(' \u00b7 ')[0]);
  assert.deepEqual(names(), ['Invoice 1001', 'Quote Q1001']);
  for (const [text, found] of [['paid', ['Invoice 1001']], ['hill', ['Invoice 1001', 'Quote Q1001']], ['q100', ['Quote Q1001']], ['rod', ['Invoice 1001', 'Quote Q1001']], ['nobody', []]]) { q.at('find').type(text); assert.deepEqual(names(), found, text); }
  q.at('find').type('');
  await q.press('Invoices');
  assert.deepEqual(names(), ['Invoice 1001']);
  await q.press('Save as CSV');
  assert.equal(q.s.files.at(-1)[1].trim().split('\r\n').length, 2);
});

test('the box for the cost breakdown: off at first, from the quote to its invoice, and on a finished one too', async (t) => {
  const q = page(t), tick = async (on) => { const b = q.at('breakdown'); b.checked = on; b.fire('change'); await q.wait(); }, sheet = () => q.s.sheets.at(-1);
  await q.p.load();
  await q.press('New quote');
  assert.equal(q.at('breakdown').checked, false);
  assert.match(q.box.textContent, /Show the cost breakdown on the quote/);
  assert.match(q.box.textContent, /Only for the shopThis is not on the quote\./);
  await q.press('Look at it');
  assert.doesNotMatch(sheet(), /Cost breakdown/);
  await tick(true);
  assert.match(sheet(), /Cost breakdown: \$[^]*Cutting, /);             // what is looked at goes along
  assert.match(q.box.textContent, /Cost breakdownThe quote shows this too\./);
  assert.doesNotMatch(q.box.textContent, /only its price/);
  await q.press('Add by hand');
  assert.match(q.box.textContent, /A part without a program has none: only its price\./);
  const total = q.p.open.sums.total;
  await q.press('Finish it');
  assert.match(sheet(), /Cost breakdown/);
  await tick(false);
  assert.doesNotMatch(sheet(), /Cost breakdown/);
  await tick(true);
  assert.deepEqual([q.p.open.sums.total, q.p.open.state, q.at('breakdown').checked], [total, 'sent', true]);
  await q.press('Make the invoice');
  assert.equal(q.at('breakdown').checked, true);
  assert.match(q.box.textContent, /cost breakdown on the invoice/);
  // the next one for somebody else begins without
  await q.press('All');
  await q.press('New invoice');
  assert.equal(q.at('breakdown').checked, false);
  assert.deepEqual(q.s.said, []);
});

test('a part from Price goes on a new quote, or on one that is not finished', async (t) => {
  const q = page(t), item = { name: 'ARM', program: 'ARM.ngc', material: '6061', many: 10, sign: '$', without: true, own: own() };
  await q.p.add(item);
  assert.deepEqual([q.s.shows, q.at('p0-many').value, q.at('p0-note').value, centsIn(q.at('p0-one0').value)], [1, '10', 'Without the material', reckon(own(), 10).one]);
  await q.p.add({ ...item, name: 'LID' });
  await q.p.load(0);
  assert.match(q.box.textContent, /Where does LID go\?/);
  await q.press('With ARM, for Sample customer');
  assert.deepEqual([q.at('p0-name').value, q.at('p1-name').value], ['ARM', 'LID']);
  // another currency is another paper
  await q.p.add({ ...item, sign: 'EUR' });
  assert.equal(q.at('sign').value, 'EUR');
  // set-up on its own line, and back
  const before = q.at('p0-one0').value;
  q.at('p0-apart').fire('change');
  await q.wait();
  assert.equal(centsIn(q.at('p0-setup').value), setupOf(own()));
  assert.ok(centsIn(q.at('p0-one0').value) < centsIn(before));
  q.at('p0-apart').fire('change');
  await q.wait();
  assert.equal(q.at('p0-one0').value, before);
  assert.match(q.box.textContent, /This is not on the quote\..*Setting up, 20 minutes/);
});

test('fields that are left one after the other are all kept, and a refusal puts back what was there', async (t) => {
  const q = page(t, { open: null });
  await q.p.load();
  await q.press('New invoice');
  for (const [id, text] of [['p0-name', 'Shaft'], ['p0-size', '10 mm'], ['c-name', 'Ann'], ['p0-one0', '5.5']]) { q.at(id).type(text); q.at(id).fire('change'); }
  await q.wait();
  const b = q.kept().papers[0].body;
  assert.deepEqual([b.parts[0].name, b.parts[0].size, b.customer.name, b.parts[0].steps[0].one], ['Shaft', '10 mm', 'Ann', 550]);
  assert.ok(q.s.posts.filter((a) => a === 'save').length <= 4);
  // what can't be read is marked, not kept, and stands in the way of finishing
  await q.type('p0-one0', '5.555');
  assert.ok(q.at('p0-one0').classList.contains('bad'));
  await q.press('Finish it');
  assert.match(q.s.said.at(-1), /it is marked/);
  await q.type('p0-one0', '6');
  // what is being typed stays while the rest is drawn anew, and is kept when the field is left
  q.at('text').type('Thank y');
  await q.p.load();
  assert.equal(q.at('text').value, 'Thank y');
  q.at('text').onblur();
  await q.wait();
  assert.equal(q.kept().papers[0].body.text, 'Thank y');
  // a customer that was there before comes back with the address
  await q.type('c-address', 'Hill 5');
  await q.press('All');
  await q.press('New quote');
  await q.type('c-name', 'ann');
  assert.deepEqual([q.at('c-name').value, q.at('c-address').value], ['Ann', 'Hill 5']);
  q.s.yes = false;
  await q.press('Throw it away');
  assert.equal(q.kept().papers.length, 2);
  q.s.yes = true;
  await q.press('Throw it away');
  assert.equal(q.kept().papers.length, 1);
});

test('who only looks is told so', async (t) => {
  const q = page(t, { shut: true });
  await q.p.load();
  assert.equal(q.box.textContent, 'Quotes and invoices are there after the login');
});

test('what is typed while the service is not there is kept before the quote is finished, and else it is not', async (t) => {
  const q = page(t);
  await q.p.load();
  await q.press('New quote');
  q.s.off = true;
  await q.type('p0-one0', '77');
  q.at('breakdown').checked = true;
  q.at('breakdown').fire('change');
  await q.wait();
  assert.match(q.s.said.at(-1), /No connection/);
  await q.press('Finish it');                               // still not there: nothing is finished
  assert.equal(q.kept().papers[0].state, 'draft');
  await q.press('All');                                     // and nobody goes away from it without knowing
  assert.equal(q.at('p0-one0').value, '77.00');
  q.s.off = false;
  await q.press('Finish it');
  const [p] = q.kept().papers;
  assert.deepEqual([p.state, p.body.parts[0].steps[0].one, p.body.breakdown], ['sent', 7700, true]);
});

test('on a finished quote: the box is pressed once at a time, and the panel says what the paper shows', async (t) => {
  const q = page(t);
  await q.p.load();
  await q.press('New quote');
  await q.type('p0-many', '1, 10, 50');
  await q.press('Finish it');
  const box = q.at('breakdown');
  box.checked = true;
  box.fire('change');
  assert.equal(box.disabled, true);                         // until it is known what is so now
  await q.wait();
  assert.deepEqual([q.at('breakdown').checked, !!q.at('breakdown').disabled, q.kept().papers[0].body.breakdown], [true, false, true]);
  assert.match(q.box.textContent, /The quote shows this too\./);
  q.at('take0').choose('2');
  await q.wait();
  assert.match(q.box.textContent, /The quote shows it for 1, not for the 50 they take\./);
  assert.doesNotMatch(q.box.textContent, /The quote shows this too/);
});

test('nothing is put on a quote before the tools and the prices have arrived', async (t) => {
  let there = false;
  const q = page(t, { open: null, ready: async () => { if (there) q.s.open = { name: 'ARM.ngc', size: '', picture: async () => PIC }; return there; } });          // (the program comes late as well)
  await q.p.load();
  await q.press('New quote');
  assert.match(q.s.said.at(-1), /have not arrived yet/);
  assert.deepEqual(q.s.posts, []);
  there = true;
  q.btn('New quote').click();
  await q.press('New quote');                               // pressed twice while it is waited for: one quote
  assert.deepEqual([q.at('p0-name').value, q.s.posts], ['ARM', ['new']]);
});

test('an added part and Reckon again have the cost of its cutters', async (t) => {
  const q = page(t, { tools: (work, material) => ({ sum: material === 'steel' ? [...work.needs.values()].reduce((a, b) => a + b, 0) : 99 }) });
  await q.p.load();
  await q.press('New quote');
  const first = q.at('p0-one0').value, tools = () => q.p.open.body.parts[0].own.sides[0].tools;
  assert.equal(tools(), 5);
  await q.press('Reckon again');
  assert.deepEqual([q.at('p0-one0').value, tools()], [first, 5]);
});

test('the button in Price hands over what the shop reckoned with', async () => {
  const { document } = createPage('<html><body><div id="price"></div></body></html>'), got = [];
  globalThis.document = document;
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, box = document.getElementById('price');
  const seg = (tool) => ({ type: 'feed', tool, line: 1, start: [0, 0, 0], end: [1, 0, 0] });
  const p = createPrice(box, { el, get: async () => ({ ok: false }), post: async () => ({ ok: true }), say() {}, info() {}, shop: () => ({ price: { hour: 90, setup: 20, per: { aluminum: [4, 'lb'] }, parts: { ARM: { many: 5 } } } }), took() {}, program: () => ({ title: 'ARM.ngc', workpiece: { min: [0, 0, -0.5], max: [4, 3, 0], material: '6061 aluminum' }, result: { segments: [seg(1), seg(2)] } }), block: () => null,
    line: () => ({ total: 10, at: [0, 5, 10] }), machine: () => ({ change: 2 }), real: (m) => m, kept: () => ({ material: 'aluminum' }), family: () => null, missing: () => [], copies: () => null, mm: () => false, covered: () => false, quote: (i) => got.push(i) });
  const d = (p.render(), box.querySelector('details'));
  d.open = true;
  d.fire('toggle');
  box.querySelectorAll('button').find((b) => b.textContent === 'Put in a quote').click();
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].name, got[0].program, got[0].many, got[0].material, got[0].without, got[0].own.sides], ['ARM', 'ARM.ngc', 5, '6061 aluminum', false, [{ minutes: 10, changes: 2, many: 1, plate: false }]]);
  // what the tools cost goes along, and a new quote takes the open part at this very price
  assert.equal(p.item().program, 'ARM.ngc');
  const o = own(), dear = own({ sides: [{ ...o.sides[0], tools: 3 }] });
  assert.ok(reckon(dear, 1).all > reckon(o, 1).all + 300);
  assert.match(ownLines(dear, { many: 1, one: reckon(dear, 1).one }, false, '$').flat().join(' '), /Tools \$3\.00/);
  // the quote says the same price
  assert.ok(box.querySelector('.price-one').textContent.startsWith(`$${centsText(partOf(got[0]).steps[0].one)} each`));
});
