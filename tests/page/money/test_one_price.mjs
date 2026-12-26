// One part has one price, to the cent: open on the page (createPrice()), added to a quote from the library (itemOf()), and as another side of a part, for G-code and for conversational
// programs. A demo service of its own answers, as it does the page. ALL=1 looks at every example and prints what each costs; else a few of each kind.
import { folderOf } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createPrice } from '../../../page/money/next_price.js';
import { createToolMoney } from '../../../page/money/next_tool_money.js';
import { itemOf, reckon } from '../../../page/money/quote_parts.js';
import { previewOf } from '../../../page/money/next_price.js';
import { programOf } from '../../../page/program/moves.js';
import { createPage } from '../../helpers/fake_page.mjs';

const SOME = ['hydraulic_manifold.dp', 'bearing_block.dp', 'bearing_seal_housing.dp', 'hinge.ngc', 'gearbox_cover.ngc', 'drive_plate.ngc', 'axle_hub.ngc'], root = path.dirname(folderOf('server.py'));
const free = () => new Promise((done) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });

test('open, from the library and as another side: the same price', { timeout: 600000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'one-price-')), port = await free(), at = `http://127.0.0.1:${port}`;
  const p = spawn('python3', ['-B', path.join(root, 'server', 'server.py'), '--demo', '--host', '127.0.0.1', '--port', String(port)], { stdio: 'ignore', env: { ...process.env, HOME: dir, CONVOMILL_DATA: path.join(dir, 'data'), DP_WEB_HISTORY: path.join(dir, 'history'), DP_WEB_DEMO_TOOLS: path.join(dir, 'tools.tbl'), DP_WEB_LOGIN: path.join(dir, 'login.json') } });
  t.after(() => { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  const get = async (url) => (await fetch(at + url)).json(), post = async (url, body) => (await fetch(at + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  for (let i = 0; i < 300; i += 1) { try { await get('/api/tools'); break; } catch { await new Promise((r) => { setTimeout(r, 100); }); } }
  const { document } = createPage('<html><body><div id="price"></div></body></html>');
  globalThis.document = document;
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const tools = await get('/api/tools'), shop = await get('/api/shop'), names = process.env.ALL ? (await get('/api/catalog')).items.filter((f) => /\.(dp|ngc)$/.test(f.name)).map((f) => f.name) : SOME, real = (m) => m, out = [];
  const money = createToolMoney({ el, shop: () => shop, tools: () => tools.tools.map((q) => ({ tool: q.tool, diameter: q.diameter, comment: q.comment, edge: tools.mills })), real });
  assert.equal(tools.units, 'inch');
  for (const name of names) {
    assert.ok((await post('/api/catalog', { action: 'load', name })).ok, name);
    const program = programOf(await get('/api/program?short=1')), part = await get('/api/part'), many = Math.max(1, ((part.cam || {}).copies || {}).count || 1), plate = ((part.cam || {}).copies || {}).way === 'plate';
    const kept = { cuts: (part.cuts || {}).cuts || null, whole: (part.cuts || {}).whole || null, material: (part.cam || {}).material || '' }, how = { machine: tools.machine, real, tools: money.cost };
    const price = createPrice(document.getElementById('price'), { el, get, shop: () => shop, program: () => program, block: () => program.workpiece, line: () => null, machine: () => tools.machine, real, kept: () => kept, family: () => null, missing: () => [], copies: () => ({ count: many, way: plate ? 'plate' : 'vises' }), mm: () => false, covered: () => false, tools: money });
    const open = price.item(), got = await get(`/api/papers?program=${encodeURIComponent(name)}`), previews = [];
    for (const q of got.sides) previews.push(await get(previewOf(q.file)));
    const { item, unread } = itemOf(got, previews, shop.price, how), cents = (own, n) => reckon(own, n).one;
    assert.deepEqual([got.sides.length, unread], [1, []], name);
    assert.deepEqual([[1, 10].map((n) => cents(item.own, n)), item.material, item.own.sides[0].tools], [[1, 10].map((n) => cents(open.own, n)), open.material, open.own.sides[0].tools], name);
    // as the other side of another part: what look() asks for is worked out in the same way
    const other = { title: name, name: 'FIRST', file: 'FIRST.ngc', many: 1, there: [{ name: name.replace(/\.[^.]*$/, ''), file: name, at: 1, many, plate, face: '-Z' }] }, first = { title: 'FIRST.ngc', version: 1, workpiece: program.workpiece, result: { segments: program.result.segments.slice(0, 3) } };
    const side = createPrice(document.getElementById('price'), { el, get, shop: () => shop, program: () => first, block: () => first.workpiece, line: () => null, machine: () => tools.machine, real, kept: () => ({ cuts: null, whole: null, material: '' }), family: () => ({ ...other, title: 'FIRST.ngc' }), missing: () => [], copies: () => null, mm: () => false, covered: () => false, tools: money });
    const d = document.getElementById('price');
    d.replaceChildren();
    side.render();
    d.querySelector('details').open = true;
    d.querySelector('details').fire('toggle');
    for (let i = 0; i < 400 && !side.item(); i += 1) await new Promise((r) => { setTimeout(r, 10); });
    assert.deepEqual(side.item().own.sides[1], open.own.sides[0], name);
    out.push([name, open.own.sides[0].tools || 0, cents(open.own, 1) / 100, cents(item.own, 1) / 100, cents(open.own, 10) / 100, cents(item.own, 10) / 100]);
  }
  const kinds = out.filter(([, sum]) => sum > 0).length;
  assert.ok(kinds >= Math.min(names.length, SOME.length) - 1, `cutters cost something: ${kinds}`);
  if (process.env.ALL) for (const [name, sum, a, b, c, d] of out) console.log(`${name.padEnd(34)} tools ${sum.toFixed(2).padStart(6)} | one ${a.toFixed(2).padStart(8)} ${b.toFixed(2).padStart(8)} ${(b - a).toFixed(2)} | ten ${c.toFixed(2).padStart(8)} ${d.toFixed(2).padStart(8)} ${(d - c).toFixed(2)}`);
});
