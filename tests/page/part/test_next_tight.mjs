// "Sizes that must be right" on the page (page/part/next_tight.js, planner/tight-sizes/tight_text.js), with a real planner behind it and stand-ins for the page and the service:
//   node --test test_next_tight.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPage } from '../../helpers/fake_page.mjs';
import { can } from '../../helpers/cuts_page.mjs';
import { makeProgram } from '../../../planner/part_make.js';
import { cleanCam } from '../../../planner/part_program.js';
import { cleanStop } from '../../../planner/tight-sizes/part_tight.js';
import { placePart } from '../../../planner/part_geom.js';

const S = new URL('../../../', import.meta.url).href, opt = { skip: !can && 'needs a newer node' };
const [T, N, Z] = can ? await Promise.all([import(`${S}planner/tight-sizes/tight_text.js`), import(`${S}page/part/next_tight.js`), import(`${S}page/part/next_sizes.js`)]) : [{}, {}, {}];
const RES = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_tight.json', import.meta.url), 'utf8')), wait = async (f) => { for (const t = Date.now(); !f(); await new Promise((r) => { setTimeout(r, 10); })) if (Date.now() - t > 30000) throw new Error('nothing came of it'); };
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [15, 0.25, '[DRILL 118] 1/4 drill'], [18, 0.3594, '[DRILL 118] 23/64 drill'], [17, 0.375, '[DRILL 118] 3/8 drill'], [21, 0.375, '3/8 reamer']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));

test('what is typed is one of three things, or it is said what is the matter', opt, () => {
  const code = (t) => (T.typedWithin(t) || {}).code;
  for (const [t, c] of [['H7', '"H7"'], ['h6', '"h6"'], ['js7', '"js7"'], ['0.001', 'tol(0.001)'], ['±.001', 'tol(0.001)'], ['+/-0.02', 'tol(0.02)'], ['+0.001 0', 'tol(0, 0.001)'], ['+0.001/-0.0005', 'tol(-0.0005, 0.001)'], ['0,01', 'tol(0.01)'], ['-0.002 0', 'tol(-0.002, 0)']]) assert.equal(code(t), c, t);
  assert.equal(T.typedWithin(' '), null);
  for (const t of ['close', 'H4', '0', '1 2 3', '0.001 0.001', 'P7']) assert.ok(T.typedWithin(t).wrong, t);
  assert.ok(T.typedWithin('H7', false).wrong);
});
test('it goes into the Python, once for each size, and comes back as it was typed', opt, () => {
  const script = 'units("inch")\npart = step()\nbreak_edges(0.01)\n\nsetup("top")\n';
  let s = T.sayTight(script, 'hole', 0.5, 'H7');
  assert.match(s, /break_edges\(0\.01\)\nhold_size\("hole", 0\.5, "H7"\)\n\nsetup/);
  s = T.sayTight(T.sayTight(s, 'all', 0, '0.005'), 'pocket', 2, '+0.001 0');
  assert.match(s, /tolerance\(tol\(0\.005\)\)\nhold_size\("hole", 0\.5, "H7"\)\nhold_size\("pocket", 2, tol\(0, 0\.001\)\)/);
  const said = T.tightSaid(s);
  assert.deepEqual([said.all, ...said.sizes], ['0.005', ['hole 0.5', 'H7'], ['pocket 2', '+0.001 0']]);
  s = T.sayTight(s, 'hole', 0.5, 'h6');
  assert.equal(s.match(/"hole"/g).length, 1);
  assert.equal(T.sayTight(T.sayTight(T.sayTight(s, 'hole', 0.5, ''), 'pocket', 2, ''), 'all', 0, ''), script);
  assert.equal(T.tightSaid('hold_size("hole", 0.5, fit("G7"))\ntolerance(0.01)').sizes.get('hole 0.5'), 'G7');
  assert.equal(T.tightSaid('tolerance(0.01)').all, '0.01');
});

test('a drawing whose card writes its Python anew keeps them', opt, async () => {
  const { dressed, undressed, stepScript } = await import(`${S}planner/read-files/step_design.js`);
  const plain = stepScript({ name: 'a.step', units: 'inch', holes: [['0.201', '1/4-20']], broken: '0.01', grip: 0.25 }), s = T.sayTight(T.sayTight(plain, 'hole', 0.5, 'H7'), 'all', 0, '0.005');
  const { script, ...more } = undressed(s);
  assert.deepEqual(more.tight, ['tolerance(tol(0.005))', 'hold_size("hole", 0.5, "H7")']);
  assert.equal(dressed(script, more), s);
  assert.equal(undressed(plain).tight, undefined);
});
/** the card with its sizes box and this one; the part's Python is only looked at for its tolerances */
async function page(script = 'units("inch")\npart = step()\nsetup("top")\n') {
  const { document } = createPage('<html><body><div id="tight"></div><div id="sizes"></div><div id="made"></div></body></html>'), $ = (id) => document.getElementById(id), kept = {}, posts = [], shown = [];
  Object.assign(globalThis, { document });
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const within = { H7: [0, 0.0008], 0.002: [-0.002, 0.002], 0.001: [-0.001, 0.001] };
  const resOf = (s) => { const { tight, ...r } = RES, said = T.tightSaid(s), rows = [...(said.all ? [['all', 0, said.all]] : []), ...[...said.sizes].map(([id, t]) => [...id.split(' '), t])].map(([what, size, t]) => ({ what, size: Number(size), lo: (within[t] || [-Number(t)])[0], hi: (within[t] || [0, Number(t)])[1], said: t })); return { ...r, notes: [], ...(rows.length ? { tight: rows } : {}) }; };
  const own = { setup: 'top', bounds: placePart({ ...RES, edges: [] }, RES.setups[0], 'inch').bounds }, part = { title: 'PART.ngc', spec: null, step: null, notes: [], error: null, camKnown: true, own, known: async () => {}, ensure: async () => true, load: async () => {}, apart: async (s) => resOf(s), shop: async () => ({ tools: TOOLS, maxRpm: 0, spindle: null, machine: { rapid: 100, accel: 10, change: 2 } }) };
  let program = null, tight = null, loading = null;
  const load = (b) => { part.cam = { ...cleanCam(b.cam, 'PART'), ...cleanStop(b.cam) }; part.script = b.script; part.made = resOf(b.script); part.cuts = JSON.parse(JSON.stringify(b.cuts)); program = { title: part.title, version: (program ? program.version : 0) + 1, origin: { from: ['prompt'] }, gcode: b.make.text, result: { segments: [] } }; };
  const ctx = { el, part, keep: { get: (k, v) => kept[k] ?? v, set: (k, v) => { kept[k] = v; } }, program: () => program, covered: () => false };
  const sizes = Z.createSizes($('sizes'), { ...ctx, said: $('made'), block: () => null, idle: () => true, fits: () => '', waits: () => false, piece: () => null, before: async () => null, mayReplace: async () => true, notesOn: (_r, m) => m.warnings, info() {}, plan: async (r, o) => makeProgram(r, o), changed() {}, choices: () => tight.choices(null),
    async post(_u, body) { posts.push(body); load(body); return { ok: true, part: { title: part.title } }; }, made() { loading = Promise.all([sizes.load(), tight.load()]); } });
  tight = N.createTight($('tight'), { ...ctx, sizes, busy: () => sizes.busy, changed() {}, report: (r) => shown.push(r), stem: () => 'PART', checks: async () => N.machineOf([{ kind: 'again', axis: 'X', value: 0.0006 }, { kind: 'again', axis: 'X', value: 0.003 }]) });
  const m = makeProgram(resOf(script), { out: 'ngc', material: 'aluminum', name: 'PART', tools: TOOLS, machine: { rapid: 100, accel: 10, change: 2 } });
  assert.ok(m.ok, m.errors.join());
  load({ script, cam: { out: 'ngc', material: 'aluminum', name: 'PART' }, cuts: m.list, make: { text: m.program } });
  await sizes.load(); await tight.load();
  const box = $('tight'), a = { box, part, posts, shown, kept, tight, sizes, text: () => box.textContent, get program() { return program; },
    field: (re) => box.querySelectorAll('input').find((q) => re.test(q.getAttribute('aria-label') || '')), button: (re) => box.querySelectorAll('button').find((q) => re.test(q.textContent)),
    type(re, t) { const q = a.field(re); assert.ok(q, `${re}: ${box.textContent}`); q.value = t; q.oninput(); },
    async press(re) { const n = posts.length, b = a.button(re); assert.ok(b, String(re)); b.onclick(); await wait(() => posts.length > n || $('made').textContent); assert.equal(posts.length, n + 1, $('made').textContent); await loading; await wait(() => !sizes.busy); } };
  return a;
}

test('from a size that is chosen to the report', opt, async () => {
  const a = await page();
  assert.match(a.text(), /^Sizes that must be right/);
  const pick = a.box.querySelector('select'), names = pick.children.map((o) => o.textContent);
  assert.ok(names.includes('Hole 0.75') && names.includes('3 × Hole 0.25') && names.includes('Slot 0.4'), names.join(' | '));
  assert.ok(!a.field(/measured/));
  pick.value = 'hole 0.75'; pick.onchange();
  a.type(/^Hole 0\.75 may/, 'H4');
  assert.match(a.text(), /known here from 5 to 11/);
  assert.equal(a.tight.choices(null), null);
  a.type(/^Hole 0\.75 may/, 'H7');
  a.type(/^All sizes/, '0.005');
  await a.press(/^Make it$/);
  assert.match(a.part.script, /tolerance\(tol\(0\.005\)\)\nhold_size\("hole", 0\.75, "H7"\)/);
  assert.match(a.program.gcode, /TO SIZE: BORE 0\.750/);
  assert.match(a.text(), /0\.7500 to 0\.7508 in, with a light last cut/);
  await wait(() => /This machine was measured to be 0\.0006 in off/.test(a.text()));
  // the stop: off until somebody says yes
  const tick = a.box.querySelectorAll('input').find((q) => q.type === 'checkbox');
  assert.equal(tick.checked, false);
  tick.checked = true; tick.onchange();
  await a.press(/^Make it$/);
  assert.equal(a.posts.at(-1).cam.measure, true);
  assert.ok(!/TO SIZE/.test(a.program.gcode) && /MEASURE NOW/.test(a.program.gcode));
  assert.match(a.text(), /At the stop/);
  assert.match(a.text(), /Hole 0\.7500: 0\.7404 now/);
  assert.equal(a.tight.judge({ left: 0.005 }).ok, null);
  assert.equal(a.tight.judge({ gouge: 0.01 }).ok, false);
  a.type(/^Hole 0\.7500, measured/, '0.7396');
  await a.press(/^Make the last cuts$/);
  assert.deepEqual(a.posts.at(-1).cam.sized, { 'hole 0.750': [0.7396] });
  assert.match(a.program.gcode, /TO SIZE: BORE 0\.750/);
  assert.ok(!/\(DRILL|\(OUTLINE/.test(a.program.gcode));
  assert.match(a.text(), /only the last cuts/);
  // the report
  assert.match(a.text(), /When it is cut/);
  a.type(/^Hole 0\.7500, measured/, '0.7511');
  assert.match(a.text(), /0\.7511 is not between 0\.7500 and 0\.7508/);
  a.type(/^Hole 0\.7500, measured/, '0.7503');
  assert.match(a.text(), /All of them are good/);
  a.button(/^Size report$/).onclick();
  const html = a.shown[0].html();
  assert.match(html, /PART: size report[\s\S]*0\.7500 to 0\.7508<\/td><td>0\.7503<\/td><td>good/);
  assert.match(html, /not measured/);
  assert.deepEqual(a.tight.toCheck(), [{ what: 'Hole, H7', size: '0.7500 to 0.7508' }]);
  // and the next part
  await a.press(/^All of it again/);
  assert.ok(/MEASURE NOW/.test(a.program.gcode) && !a.part.cam.sized);
});
test('what the probe has measured goes to the lines it belongs to', opt, async () => {
  const a = await page('units("inch")\npart = step()\nhold_size("hole", 0.75, "H7")\nhold_size("slot", 0.4, tol(0.001))\nsetup("top")\n');
  assert.equal(a.tight.wants(), true);
  assert.equal(a.tight.take([{ what: 'Hole 0.75 in', where: 'X1.2 Y0.8', want: 0.75, got: 0.7502 }, { what: 'Slot, Y 0.4 in', where: 'X0.2 Y0.95', want: 0.4, got: 0.4014 }, { what: 'Depth 0.25 in', where: '', want: 0.25, got: 0.25 }]), true);
  assert.equal(a.field(/^Hole 0\.7500, measured/).value, '0.7502');
  assert.match(a.text(), /0\.4014 is not between/);
  assert.equal(a.tight.take([{ what: 'Hole 0.3 in', want: 0.3, got: 0.3 }]), false);
});
test('several alike: the nearest one', opt, () => {
  const rows = [[0, 0], [2, 0]].map((at, i) => ({ key: `p${i}`, kind: 'pocket', axis: 'X', size: 1, at: [at] }));
  assert.deepEqual([...T.fromProbe(rows, [{ what: 'Pocket, X 1 in', where: 'X2 Y0', want: 1, got: 1.001 }], false)], [['p1', 1.001]]);
  assert.deepEqual([...T.fromProbe([{ ...rows[1] }], [{ what: 'Pocket, X 25.4 mm', where: 'X50.8 Y0', want: 1, got: 1 }], true)], [['p1', 1]]);
});
