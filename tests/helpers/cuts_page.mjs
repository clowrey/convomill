// cuts_page.mjs - "How it is cut" with a real planner behind it and nothing else, for tests in node: the list of cuts (next_cuts.js), what makes the
// program again (next_sizes.js) and the worker that tries other tools, for one of the parts in fixtures/. The service is a stand-in: it keeps what it gets.
import { fileNamed } from './where.mjs';
import fs from 'node:fs';
import * as module from 'node:module';
import { Worker as Thread } from 'node:worker_threads';
import { createPage } from './fake_page.mjs';
import { makeProgram } from '../../planner/part_make.js';
import { cleanCam } from '../../planner/part_program.js';
import { placePart } from '../../planner/part_geom.js';

const S = new URL('../../', import.meta.url).href;
export const can = typeof module.registerHooks === 'function';
export const PART = (name) => { const p = JSON.parse(fs.readFileSync(fileNamed(`part_${name}.json`), 'utf8')); return { notes: [], ...p, edges: p.edges || [], holding: p.holding || [], threads: p.threads || [] }; };

/** a browser's worker, as much of it as is needed: the very file of the page, in a thread */
export class PageWorker {
  constructor(url) {
    PageWorker.made += 1;
    this.t = new Thread(`const { parentPort } = require('node:worker_threads'); globalThis.self = { postMessage: (d) => parentPort.postMessage(d) };
      import(${JSON.stringify(fileNamed(url.replace(/^.*\//, '')).href)}).then(() => parentPort.on('message', (data) => self.onmessage({ data })));`, { eval: true });
    this.t.on('message', (data) => { if (this.onmessage) this.onmessage({ data }); });
    this.t.on('error', (e) => { if (this.onerror) this.onerror(e); });
    this.t.unref();
  }
  postMessage(d) { this.t.ref(); this.t.postMessage(d); }
  terminate() { PageWorker.ended += 1; this.t.unref(); this.t.terminate(); }
}
Object.assign(PageWorker, { made: 0, ended: 0 });

/** an open cut looks now and then whether anything has changed, and that keeps node alive: they are closed when the tests are done */
const pages = [];
export const closeAll = () => { for (const p of pages.splice(0)) { p.closed = true; p.cuts.render(); } };

/** opts: {name or res: the part, tools, machine, out: 'dp' or 'ngc', cam: more wishes, script, options(cut): the planner's few for a cut, levels: what the service says of short lists, worker: another one, ways: () -> a worker for whole ways to make it (none: the list has no such rows),
 *  here: true: with the panel of the view (phone: as on a phone) (next_here.js), page.here, its marks in page.marks,
 *  fits(room): '' or why that is too big for the machine, before(face): how the programs before this side leave the piece} */
export async function cutsPage(opts) {
  const { createCuts } = await import(`${S}page/cuts/next_cuts.js`), { createSizes } = await import(`${S}page/part/next_sizes.js`);
  const res = opts.res || PART(opts.name), { document } = createPage('<html><body><div id="cuts"></div><div id="sizes"></div><div id="made"></div><div><div id="here"></div></div></body></html>'), $ = (id) => document.getElementById(id);
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const kept = new Map([['cuts', '1']]), setup = res.setups[0].name, page = { posts: [], said: [], asked: 0, waits: null, levels: opts.levels, table: opts.tools };
  const own = { setup, bounds: placePart(res, res.setups[0], 'inch').bounds };
  const part = { title: 'PART.ngc', script: opts.script || `units("${res.units}")\npart = step()\nsetup("${setup}")\n`, spec: null, setup, step: null, notes: [], error: null, camKnown: true, maxRpm: 0, spindle: null, made: res, own,
    machine: opts.machine || { rapid: 100, accel: 10, change: 2 }, get tools() { return page.table; }, known: async () => {}, ensure: async () => true, load: async () => {}, apart: async () => ({ ...res }),
    shop: async (job) => ({ tools: page.table, maxRpm: 0, spindle: null, machine: part.machine, ...(job ? { job } : {}) }) };
  let program = null;
  const load = (body) => {
    part.cam = { ...cleanCam(body.cam, 'PART', 0, null, part.machine), ...(body.cam.job ? { job: body.cam.job } : {}) };
    part.script = body.script;
    part.cuts = opts.options ? { ...body.cuts, cuts: body.cuts.cuts.map((c) => ({ ...c, options: opts.options(c) })) } : body.cuts;
    program = { title: part.title, version: (program ? program.version : 0) + 1, is_dp: opts.out === 'dp', gcode: body.make.text, origin: { from: ['prompt'] }, result: { segments: [] } };
  };
  const none = () => {}, block = () => null, ctx = { el, part, keep: { get: (k, v) => kept.get(k) ?? v, set: (k, v) => kept.set(k, v) }, program: () => program, covered: () => !!page.closed };
  const sizes = createSizes($('sizes'), { ...ctx, said: $('made'), block, idle: () => true, fits: opts.fits || (() => ''), waits: () => false, piece: () => null, before: opts.before || (async () => null), mayReplace: async () => true, notesOn: (_r, made) => made.warnings, info: (t) => page.said.push(t), open: none,
    changed: () => { if (cuts) cuts.render(); if (page.here) page.here.marks(); }, choices: () => cuts.choices(),
    async post(url, body) { page.posts.push({ url, body }); if (!body.make) return { ok: false, message: 'no' }; load(body); return { ok: true, part: { title: part.title } }; },
    made() { page.loading = Promise.all([sizes.load(), cuts.load()]); } });
  let cuts = null;
  cuts = createCuts($('cuts'), { ...ctx, mm: () => res.units === 'mm', colour: (n) => `c${n}`, mark: none, loaded: none, changed: () => { if (page.here) page.here.marks(); }, here: { on: () => !!page.here && page.here.on(), render: () => page.here.render(), away: () => { if (page.here) page.here.away(); } }, busy: () => sizes.busy, make: () => sizes.make(), always: null, line: () => ({ at: [], total: 0 }),
    sections: () => [{ title: '', steps: part.cuts.cuts.map((c, i) => ({ title: c.title, ngc: [i + 1] })) }],
    toolName: (n) => (page.table.find((t) => t.tool === n) || { comment: 'gone' }).comment, toolSize: (n) => (page.table.find((t) => t.tool === n) || { diameter: 0 }).diameter, tools: () => page.table,
    tries: { asked: (...a) => { page.asked += 1; return sizes.asked(...a); }, waits: () => (sizes.busy ? '' : sizes.typed ? 'new sizes' : page.waits), gentle: () => !!opts.gentle, worker: opts.worker || (() => new PageWorker('/try_worker.js')), waysWorker: opts.ways },
    ...(opts.ways ? { take: (...a) => sizes.take(...a) } : {}),
    job: () => page.job || part.cam.job || null, levels: () => page.levels, short: (n) => page.said.push(`short ${n}`) });
  if (opts.here) {
    const { createHere } = await import(`${S}page/cuts/next_here.js`), k = res.units === 'mm' ? 25.4 : 1;
    page.phone = !!opts.phone;
    page.here = createHere($('here'), { el, touched: () => cuts.touched, cells: () => sizes.cells, type: (id, text) => sizes.type(id, text), spec: () => part.spec, units: () => 1 / k, say: (v) => String(+(v * k).toFixed(k > 1 ? 2 : 3)), toolName: (n) => (page.table.find((t) => t.tool === n) || { comment: 'gone' }).comment, colour: (n) => `c${n}`,
      dirty: () => sizes.dirty, busy: () => !!sizes.busy, make: () => sizes.make(), drop() { cuts.touched.drop(); if (sizes.typed) sizes.drop(); }, marks: (list) => { page.marks = list; }, may: () => true, phone: () => (page.phone ? { room: document.body, low: 120 } : null), list: (key) => { page.listed = key; cuts.touched.look(key); } });
  }
  const cam = { out: opts.out || 'ngc', material: 'aluminum', name: 'PART', ...opts.cam }, made = makeProgram(res, { ...cam, tools: page.table, machine: part.machine });
  if (!made.ok) throw new Error(made.errors.join('; '));
  load({ script: part.script, cam, cuts: made.list, make: { text: made.program } });
  await sizes.load();
  await cuts.load();
  const wait = async (f, ms = 60000) => { for (const t = Date.now(); !f(); await new Promise((r) => { setTimeout(r, 20); })) if (Date.now() - t > ms) throw new Error('nothing came of it'); };
  Object.defineProperties(page, Object.getOwnPropertyDescriptors({ document, $, part, res, cuts, sizes, made, wait,
    get program() { return program; },
    row: (i) => $('cuts').querySelectorAll('.cut')[i],
    /** opens the cut with this key, or closes it */
    press(key) { page.row(part.cuts.cuts.findIndex((c) => c.key === key)).querySelector('.head').click(); },
    /** the lines of the cut that is open: [{tool, on, off, says, worse, el}] */
    get lines() { return $('cuts').querySelectorAll('.way').map((e) => ({ tool: Number(/^T(\d+)/.exec(e.querySelector('b').textContent)[1]), on: e.classList.contains('on'), off: e.disabled, says: e.querySelector('em').textContent, worse: (e.querySelector('.warn') || { textContent: '' }).textContent, el: e })); },
    button: (text) => $('cuts').querySelectorAll('button').find((b) => text.test(b.textContent) && !b.closest('.way')),
    /** until every line of the open cut says something */
    done: () => wait(() => page.lines.every((q) => !/^[\u2026\u00a0]$/.test(q.says))) }));
  pages.push(page);
  return page;
}
