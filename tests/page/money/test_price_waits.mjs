// What a price goes by comes to the page in several answers: the whole page in node against a demo service (tests/helpers/page_run.mjs), with answers that are late or lost,
// and with a program that gets a design from a STEP file while it is open. No price is said before all of it is there, and then it is the right one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runPage, serveDemo } from '../../helpers/page_run.mjs';

/** a box as the part's Python gives it, in inches: its top is Z0 */
function boxOf([x, y, z]) {
  const verts = [], tris = [], faces = [];
  for (let a = 0; a < 3; a += 1) for (const s of [0, 1]) {
    for (const [i, j] of s ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1], [1, 0]]) { const p = [0, 0, 0]; p[a] = s; p[(a + 1) % 3] = i; p[(a + 2) % 3] = j; verts.push(p[0] * x, p[1] * y, (p[2] - 1) * z); }
    tris.push(0, 1, 2, 0, 2, 3);
    faces.push({ v: 4, t: 2, kind: 'plane' });
  }
  return { units: 'inch', bounds: { min: [0, 0, -z], max: [x, y, 0] }, verts, tris, faces, edges: [], threads: [], setups: [{ name: 'top', face: '+Z', origin: 'corner', at: null }] };
}

test('a price waits for all it goes by, also when an answer is lost, and it stays with a program that gets a design', { timeout: 60000 }, async (t) => {
  const service = await serveDemo();
  t.after(() => { service.end(); setTimeout(() => process.exit(process.exitCode || 0), 300).unref(); });
  // (what this service has none of: a second side, and three runs that took 1.7 times as long as planned)
  const more = {
    '/api/part/sides': (f) => ({ ...f, there: [{ name: 'SECOND', file: f.file, plate: false, many: 1, face: '-Z', setup: 'back', script: f.script, stale: false, at: 1 }] }),
    '/api/runs': (f) => ({ ...f, runs: [1, 2, 3].map((id) => ({ id, program: f.now.program, mark: f.now.mark, sim: f.sim, start: id * 1e5, end: id * 1e5 + 1020, ended: 'finished', cut: 17, plan: 10, held: 0, waited: 0, tools: [], changes: [] })) }),
  };
  // (what a STEP file is comes from Python in the browser: here from the lines above)
  const p = await runPage({ ...service, texts: { 'page.js': (s) => `${s}\nglobalThis.inPage = { price, papers, part, compareWith, program: () => program, ready: priceReady, drawn(raw) { readDrawing = async (f) => ({ file: f.name, bytes: new TextEncoder().encode('ISO-10303-21; END-ISO-10303-21;').buffer, units: 'inch', raw }); lookAt = async (d) => d.raw; part.apart = async () => raw; } };\n` } }), $ = (id) => document.getElementById(id);
  const net = globalThis.fetch, held = new Map(), lost = new Map();           // answers that wait, and how often one is lost
  globalThis.fetch = async (url, o) => {
    const at = String(url).split('?')[0], n = (o && o.method === 'POST' ? 0 : lost.get(at)) || 0;
    if (n) { lost.set(at, n - 1); throw new Error('no link'); }
    if (held.has(at)) await held.get(at).wait;
    const r = await net(url, o);
    return more[at] && !(o && o.method === 'POST') ? { ok: r.ok, status: r.status, json: async () => more[at](await r.json()) } : r;
  };
  const hold = (at) => { let go; const wait = new Promise((r) => { go = r; }); held.set(at, { wait, go: () => { held.delete(at); go(); } }); };
  const says = () => { const q = $('price').querySelector('.price-out'); return q ? q.textContent : ''; };
  // the shop's own numbers come last: until then no usual ones stand there as if they were its own
  assert.ok((await (await net(`${service.base}/api/shop`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'price', hour: 87, sign: '€' }) })).json()).ok);
  hold('/api/shop');
  lost.set('/api/catalog/preview', 1);          // (what the second side takes: lost the first time)
  p.state(await service.state());
  await p.wait(() => $('price').querySelector('details'));
  const d = $('price').querySelector('details');
  d.open = true;
  d.ontoggle();
  await new Promise((r) => { setTimeout(r, 1500); });
  assert.equal(says(), 'One moment');
  assert.equal($('price').querySelector('.price-shop').hidden, true, 'nor is said what an hour costs');
  assert.equal(inPage.price.item(), null);
  held.get('/api/shop').go();
  await p.wait(() => says().includes('€'));
  assert.equal($('price').querySelector('.price-shop').hidden, false);
  assert.equal(await inPage.ready(), true);
  const right = inPage.price.item();
  assert.equal(right.own.hour, 87);
  assert.ok(right.own.sides[0].tools > 0, 'its tools cost something');
  assert.deepEqual([right.own.sides.length, lost.get('/api/catalog/preview')], [2, 0]);
  // it is opened again, and one of the answers is lost: it is asked for once more, and there is no other price meanwhile
  for (const at of ['/api/part', '/api/part/sides', '/api/runs', '/api/shop']) {
    const was = inPage.program(), name = was.title;
    lost.set(at, 1);
    p.state({ ...await service.state(), cad_version: `again ${at}` });
    await p.wait(() => inPage.program() !== was);
    const seen = new Set();
    await p.wait(() => { const i = inPage.price.item(); if (i) seen.add(JSON.stringify(i)); return i && lost.get(at) === 0; });
    assert.equal(inPage.program().title, name);
    assert.deepEqual([...seen], [JSON.stringify(right)], at);
  }
  // a design from a STEP file: the program is the same, and so is its price
  globalThis.FileReader = class { readAsDataURL(f) { f.arrayBuffer().then((b) => { this.result = `data:;base64,${Buffer.from(b).toString('base64')}`; this.onload(); }); } };
  const b = inPage.program().workpiece, was = inPage.program();
  inPage.drawn(boxOf([0, 1, 2].map((i) => b.max[i] - b.min[i])));
  await inPage.compareWith({ name: 'box.step' });
  assert.ok(inPage.program() !== was, `it has a design now: ${$('msg').textContent}`);
  assert.equal(await inPage.ready(), true);
  const now = inPage.price.item();
  assert.ok(now, 'its price is there');
  assert.deepEqual([now.program, now.own.sides[0].minutes, says().includes('€')], [right.program, right.own.sides[0].minutes, true]);
  assert.deepEqual(p.errors.map(String), []);
});
