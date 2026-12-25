// "Several parts out of one plate" on the page (page/part/next_nest.js) with a page that is none (tests/helpers/fake_page.mjs): parts put in, how many, made, opened again,
// other numbers, and what is refused
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';
import { cleanCam } from '../../../planner/part_program.js';
import { asOne, joined, nestBehind } from '../../../planner/several-parts/part_nest.js';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function';
const FIXTURE = (n) => ({ edges: [], ...JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8')) });
const PADS = { ...FIXTURE('part_notch'), notes: [] }, SIDED = { ...FIXTURE('part_sides').under_and_front.part, edges: [], notes: [] };
const TABLE = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [15, 0.25, '1/4 drill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const wait = async (yes, says = () => '', n = 1200) => { for (; n > 0 && !yes(); n--) await new Promise((ok) => { setTimeout(ok, 50); }); assert.ok(yes(), `it did not come to that: ${says()}`); };

test('put together, made, opened again with other numbers', { skip: !can && 'needs a newer node' }, async () => {
  const page = createPage('<html><body><div id="nest"></div></body></html>'), { document } = page, box = document.getElementById('nest');
  const pack = (name, script, more = {}) => ({ millpart: 1, first: `${name}.ngc`, files: [{ name: `${name}.ngc`, text: 'M30' }, { name: `${name}.cad.json`, text: JSON.stringify({ part_script: script, part_setup: 'top', part_cam: { material: 'plastic', over: { 'bevel 0.030 45': { rpm: 900, by: 'T22 plastic' }, outline: { tool: 7 } } }, units: 'inch', ...more }) }, { name: `${name}.cad.step`, data: btoa('ISO-10303-21; pads') }] });
  const packs = { 'PADS.ngc': pack('PADS', 'part = step()'), 'SIDED.ngc': pack('SIDED', 'part = sided'), 'BACK.ngc': pack('BACK', 'part = 1', { made_from: { kind: 'side', text: 'PADS' } }), 'BARE.ngc': pack('BARE', '') };
  const kept = { document: globalThis.document, fetch: globalThis.fetch, FileReader: globalThis.FileReader };
  globalThis.document = document;
  globalThis.FileReader = class { readAsDataURL(b) { b.arrayBuffer().then((a) => { this.result = `data:;base64,${Buffer.from(a).toString('base64')}`; this.onload(); }); } };
  let stored = null, program = null, view = null, job = null, taken = 0;
  const shops = [];              // what was asked for with each planning: the tools named for the job
  globalThis.fetch = async (url) => ({ ok: true, json: async () => (/catalog\/pack/.test(url) ? { ok: true, file: packs[decodeURIComponent(url.split('name=')[1])] } : { items: [...Object.keys(packs).map((name) => ({ name, origin: { from: [name === 'BARE.ngc' ? 'gcode' : 'python'], other_side: name === 'BACK.ngc' } })), { name: 'PLATE.ngc', origin: { from: ['plate'] } }] }), arrayBuffer: async () => Uint8Array.from(atob(stored.step.data), (c) => c.charCodeAt(0)).buffer });
  const part = { title: '', script: '', cam: cleanCam({}), made: null, tools: TABLE, maxRpm: 3750, machine: { change: 0.15 }, shop: async (job) => { shops.push(job); return { tools: TABLE, maxRpm: 3750, machine: { change: 0.15 }, free: [9 + shops.length], job: job || undefined }; }, async known() {}, async load() {}, apart: async (code, step) => { if (/step\(/.test(code)) assert.equal(new TextDecoder().decode(step), 'ISO-10303-21; pads'); return code === 'part = sided' ? SIDED : PADS; } };
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, posts = [];
  try {
    const { createNest } = await import(`${S}page/part/next_nest.js`);
    const nest = createNest(box, { el, keep: { get: (_k, v) => v, set() {} }, part, info() {}, say() {}, mm: () => false, program: () => program, idle: () => true, waits: () => false, covered: () => false, block: () => null, fits: () => '', notesOn: (_r, m) => m.warnings.slice(0, 10), kind: () => 'ngc',
      read: async (f) => (f.flat ? [{ name: 'FLAT', script: '', setup: '', step: null, units: 'mm', count: 1, flat: { asked: { thickness: '25.4' } } }] : [{ wrong: 'that.step is not a STEP file' }]), scriptOf: (_d, t) => `flat = ${t}`, pick() {}, show: (placed, wp) => { view = { placed, wp }; }, open() {}, close() {}, leave() {}, mayReplace: async () => true, made() {}, job: () => job,
      post: async (_url, body) => {
        posts.push(body);
        if (taken > 0) { taken -= 1; return { ok: false, retake: true, message: 'T4 was given to another tool meanwhile: make the program again' }; }
        if (body.make.name === 'PLATE' && !body.make.overwrite && posts.length === 1) return { ok: false, exists: true, message: 'PLATE.ngc already exists' };
        stored = { ...(stored || {}), ...body };
        const cam = cleanCam(body.cam), of = nestBehind(body.script), res = joined(of.items.map((q) => ({ name: q.name, res: PADS })), of.units);
        Object.assign(part, { title: `${body.make.name}.ngc`, script: body.script, cam, notes: body.notes, cuts: body.cuts, made: asOne(res, cam.nest) });
        program = { title: part.title, version: posts.length };
        return { ok: true, message: 'made', part: { title: part.title } };
      } });
    const field = (id) => box.querySelector(`[data-id="${id}"]`), button = (t) => box.querySelectorAll('button').find((b) => t.test(b.textContent)), text = () => box.textContent;
    await nest.start();
    assert.equal(nest.open, true);
    await wait(() => box.querySelectorAll('option').some((o) => o.textContent === 'PADS'));
    // only programs with a part of their own are offered: no other sides, no plates, no G-code
    assert.deepEqual(box.querySelectorAll('select')[0].querySelectorAll('option').map((o) => o.textContent), ['A program from the list', 'PADS', 'SIDED']);
    await nest.add('PADS.ngc');
    await nest.add('PADS.ngc');
    assert.match(text(), /PADS3 × 2 × 0.5 in/);
    assert.match(text(), /PADS_2/);
    assert.ok(view && view.placed.bounds.max[0] < view.wp.max[0], 'it is in the view before it is made');
    assert.match(text(), /About [\d.]+ × [\d.]+ in/);
    // what is wrong with one that can't be used is said, and the others stay
    await nest.add('BACK.ngc');
    assert.match(text(), /BACK cuts another side of its part: take the program of its first side/);
    await nest.files([{}]);
    assert.match(text(), /that\.step is not a STEP file/);
    field('count0').type('2');
    assert.ok(button(/^Make 3$/));
    field('plateX').type('30');
    button(/^Make 3$/).click();
    assert.match(text(), /Type numbers, such as 12 or 7 1\/2/);
    field('plateY').type('2.6');
    assert.match(text(), /No room for .*PADS/);
    field('plateY').type('12 1/2');
    assert.match(text(), /About [\d.]+ × [\d.]+ in of the plate are used/);
    button(/^Make 3$/).click();
    await wait(() => part.title === 'PLATE_2.ngc' || box.querySelector('.bad'), text);
    assert.equal(part.title, 'PLATE_2.ngc', text());
    const [body] = posts.slice(-1);
    assert.deepEqual([body.cam.material, body.cam.nest.parts, body.cam.nest.plate, body.make.stock.max.slice(0, 2)], ['plastic', [{ count: 2 }, { count: 1 }], [30, 12.5], [30, 12.5]]);
    assert.equal(atob(body.step.data), 'ISO-10303-21; pads');
    assert.match(body.notes[0], /^2 PADS and 1 PADS_2 out of one plate$/);
    // what was changed in a part's own program is in the plate, but for the way round it
    assert.deepEqual([body.cam.over['0|bevel 0.030 45'], body.cam.over['1|bevel 0.030 45'].rpm, body.cam.over['0|outline']], [{ rpm: 900, by: 'T22 plastic' }, 900, undefined]);
    // it is the loaded program now: folded, nothing to make
    await nest.load();
    nest.ready();
    assert.deepEqual([nest.open, nest.on, box.hidden], [false, true, false]);
    assert.match(text(), /Parts out of this plate: 3/);
    assert.equal(button(/^Make it again$/), undefined);
    assert.match(nest.sheet.many, /2 PADS and 1 PADS_2/);
    // the check of the cut speaks of all of them, and says which one is wrong
    const at = part.made.laid.boxes[2];
    assert.equal(nest.judge({ ok: true, text: 'The cut matches the part' }, { gouge: 0, left: 0 }).text, 'All 3 match their parts');
    assert.match(nest.judge({ ok: false, show: true, text: 'Cuts 0.1 in too deep' }, { gouge: 0.1, gougeAt: [at.x0 + 0.2, at.y0 + 0.2], left: 0 }).text, /^Cuts 0\.1 in too deep\. Look at PADS/);
    // one that is not cut round is noticed, however many there are: tabs take a known share of the outlines
    const h = nest.holds((t) => (TABLE.find((q) => q.tool === t) || {}).diameter);
    assert.ok(h.share >= 0.12 && h.share < 0.4 && h.long < 1, JSON.stringify(h));
    // what is measured, and what the setup sheet says to measure, are the sizes of each part, and not those of all of them together (The thick cutter makes the sides: a thin one after it only the inside corners)
    assert.deepEqual(nest.measurable().filter((q) => q.outside).map((q) => [q.what, +q.want.toFixed(3), q.keys]), [['PADS: length', 3, ['0|edge wide']], ['PADS: width', 2, ['0|edge wide']], ['PADS_2: length', 3, ['1|edge wide']], ['PADS_2: width', 2, ['1|edge wide']]]);
    assert.deepEqual(nest.toCheck((v) => v.toFixed(3)).filter((q) => /^PADS_2: (length|width|height)/.test(q.what)).map((q) => q.size), ['3.000', '2.000', '0.500']);
    // what looks right from above is not called right while a side is left to do
    part.cam.nest.parts[1].undone = ['bottom', 'front'];
    const half = nest.judge({ ok: true, text: 'The cut matches the part' }, { gouge: 0, left: 0 });
    assert.deepEqual([half.ok, half.text], [null, 'From above all 3 match their parts. PADS_2 still needs its bottom and its front']);
    assert.equal(nest.judge({ ok: null, show: true, text: 'From above the cut matches the part. But 17 % of its outline is not cut free' }, {}).text.split('. ')[1], 'But 17 % of their outlines is not cut free');
    delete part.cam.nest.parts[1].undone;
    // another number, and it is made again under its name
    field('count1').type('2');
    button(/^Make it again$/).click();
    await wait(() => posts.length > 2 && part.cam.nest.parts[1].count === 2, text);
    assert.deepEqual([posts.at(-1).make.name, posts.at(-1).make.overwrite, part.cam.nest.places.length], ['PLATE_2', true, 4]);
    // a cut changed in the list goes the same way
    await nest.load();
    nest.ready();
    const r = await nest.again({ cam: { over: { '0|outline': { tool: 5 } }, threads: {} } }, null);
    assert.equal(r.ok, true);
    assert.deepEqual([posts.at(-1).cam.over['0|outline'], posts.at(-1).cuts.cuts.find((c) => c.key === '0|outline').tool], [{ tool: 5 }, 5]);
    // and so does the same as events of the control
    await nest.load();
    nest.ready();
    await nest.again(null, null, { out: 'dp' });
    assert.deepEqual([posts.at(-1).make.kind, posts.at(-1).make.name, posts.at(-1).cam.over['0|outline'].tool], ['dp', 'PLATE_2', 5]);
    // the tools that somebody has named for this plate go along; a number that is another tool's by now: it is planned again, and not for ever
    assert.ok(shops.every((q) => !q));
    [job, taken] = [{ first: [5], only: false }, 2];
    await nest.load();
    nest.ready();
    const [asked, sent] = [shops.length, posts.length];
    assert.equal((await nest.again(null, null)).ok, true);
    assert.deepEqual([shops.slice(asked), posts.length - sent, posts.at(-1).cam.job], [[job, job, job], 3, job]);
    [job, taken] = [null, 9];
    await nest.load();
    nest.ready();
    assert.deepEqual((await nest.again(null, null)).errors, ['T4 was given to another tool meanwhile: make the program again']);
    taken = 0;
    // a part is taken out and a cut of the other one changed: that stays with its part
    await nest.load();
    nest.ready();
    part.cam.over['1|bevel 0.030 45'] = { rpm: 800 };
    box.querySelectorAll('button').filter((b) => b.textContent === 'Take out')[0].click();
    await wait(() => /Parts out of this plate: 2/.test(text()), text);
    await nest.again({ cam: { over: { ...part.cam.over, '0|outline': { tool: 7 }, '1|outline': { tool: 3 } }, threads: {} } }, null);
    assert.deepEqual([posts.at(-1).cam.nest.parts, posts.at(-1).cam.over['0|outline'], posts.at(-1).cam.over['0|bevel 0.030 45'].rpm, Object.keys(posts.at(-1).cam.over).some((q) => /^1/.test(q))], [[{ count: 2 }], { tool: 3 }, 800, false]);
    // a flat drawing gives the plate its thickness, or gets the plate's
    await nest.start();
    await nest.files([{ flat: true }]);
    assert.deepEqual([field('thick').value, button(/^Make 1$/).disabled], ['25.4', false]);
    field('thick').type('');
    assert.deepEqual([nest.lacks.step, nest.lacks.ids], [2, ['thick']]);          // (a new part goes to the step where it is typed)
    button(/^Make 1$/).click();
    assert.match(text(), /How thick is the plate\? The drawings don't say it/);
    button(/^Leave it$/).click();
    // a part with work on another side: its reason, and only its top side when that is wanted
    await nest.start();
    // a part of another thickness is said at the list, where it is taken out, and nothing is planned
    await nest.add('PADS.ngc');
    await nest.add('SIDED.ngc');
    assert.match(box.querySelector('.nest-other').textContent, /^One plate has one thickness\. SIDED is [\d.]+ in, PADS is 0\.5: take it out, or make it from another plate$/);
    assert.deepEqual([nest.lacks.step, nest.lacks.ids], [1, ['count1']]);
    const before = posts.length;
    await nest.main.act();
    assert.equal(posts.length, before);
    assert.ok(field('count1').classList.contains('bad'));
    box.querySelectorAll('button').filter((b) => b.textContent === 'Take out')[0].click();
    await wait(() => /^$/.test(box.querySelector('.nest-other').textContent) && !!button(/^Make 1$/));
    assert.equal(nest.lacks, null);
    button(/^Make 1$/).click();
    await wait(() => /has work on its/.test(text()));
    assert.ok(button(/^Make only its top side$/));
    button(/^Leave it$/).click();
    assert.equal(nest.open, false);
    // another program is opened meanwhile: a new plate makes way for it
    await nest.start();
    await nest.load();
    assert.equal(nest.open, true);
    nest.away();
    assert.deepEqual([nest.open, box.hidden], [false, true]);
    await nest.start();
    program = { title: 'OTHER.ngc', version: 1 };
    await nest.load();
    assert.equal(nest.open, false);
    // and goes on from there with the next part that is put in; one that was left is gone
    await nest.start();
    await nest.add('PADS.ngc');
    field('count0').type('4');
    program = { title: 'PADS.ngc', version: 1 };
    await nest.load();
    assert.equal(nest.open, false);
    await nest.start([], true);
    await nest.add('PADS.ngc');
    assert.match(text(), /PADS_2/);
    assert.ok(button(/^Make 5$/), text());
    await nest.start([], true);                     // ("One plate" pressed while it is there)
    assert.ok(button(/^Make 5$/), text());
    button(/^Leave it$/).click();
    await nest.start([], true);
    assert.ok(!/PADS_2/.test(text()));
    await new Promise((ok) => { setTimeout(ok, 100); });
  } finally { Object.assign(globalThis, kept); }
});
