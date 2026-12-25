// "Change the part" and the fields under Sizes begin with what the part was made with, and "Make it" with nothing changed makes the same part: for every example, for every kind of part
// that is chosen by its sizes at all the sizes of its table, and for every ready-made shape of Build with each of its answers, with what may be empty left empty. Nothing is built:
// the same Python is the same part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as data from '../../../page/build-by-hand/shapes_data.js';
import { newMade, rowsOf } from '../../../page/build-by-hand/shapes.js';
import { newOwn, rowOf } from '../../../page/build-by-hand/own_blocks.js';
import { KINDS, asks, buildScript, isBuilt, look, newForm, newShape, readScript } from '../../../page/build-by-hand/build_design.js';
import { buildBehind, buildBox, createDraft, newBuild, plateSize, pythonOf, stopping, writtenAnew } from '../../../page/build-by-hand/next_build.js';
import { KINDS as USUAL } from '../../../page/new-part/part_kinds.js';
import { resizeScript, scriptSizes } from '../../../page/part/part_sizes.js';
import { oddSizes } from '../../../page/part/size_sense.js';
import { blockRound } from '../../../planner/read-files/step_design.js';
import { typedLength } from '../../../planner/read-program/next_steps.js';
import { createPage } from '../../helpers/fake_page.mjs';
import { windowOf } from '../../helpers/build_window.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url)), PROGRAMS = `${root}examples/programs/`;
const examples = readdirSync(PROGRAMS).filter((f) => f.endsWith('.cad.json')).map((f) => [f.slice(0, -9), JSON.parse(readFileSync(PROGRAMS + f, 'utf8')).part_script || '']).filter(([, s]) => s.trim());
/** a script without its line for the page: what builds the part */
const python = (s) => s.replace(/^# form .*\n/m, '').trim();
const said = (s) => String(s ?? '').trim(), zeroOf = (s) => { const m = /\nsetup\("top", origin=(?:"(\w+)"|\(([^)\n]*)\))\)/.exec(s); return m[1] || m[2].split(',').map(Number); };
/** what Python itself reads: [{name: the first plain value of each name at the top level}] for these scripts */
const readByPython = (scripts) => JSON.parse(execFileSync('python3', ['-c', `
import ast, json, sys
def value(v):
    try: return ast.literal_eval(v)
    except ValueError: pass
    if isinstance(v, ast.BinOp) and isinstance(v.op, ast.Div):
        a, b = value(v.left), value(v.right)
        return None if a is None or b is None else a / b
def names(s):
    out = {}
    for q in ast.parse(s).body:
        if isinstance(q, ast.Assign) and len(q.targets) == 1 and isinstance(q.targets[0], ast.Name):
            v = value(q.value)
            if isinstance(v, (int, float, str)): out.setdefault(q.targets[0].id, v)
    return out
print(json.dumps([names(s) for s in json.load(sys.stdin)]))`], { input: JSON.stringify(scripts), maxBuffer: 1 << 28 }).toString());
const cellsOf = (script) => scriptSizes(script).flatMap((g) => g.rows.flatMap((r) => r.cells.map((c) => ({ ...c, label: r.label, title: g.title }))));
/** a field as the page takes it (make() in next_sizes.js) */
const taken = (c) => (c.words ? c.text : typedLength(c.text));
function fieldsHold(name, script, py) {
  const groups = scriptSizes(script), cells = cellsOf(script), values = new Map(cells.map((c) => [c.id, taken(c)]));
  for (const c of cells) {
    if (c.id.startsWith('engrave ')) continue;
    const is = py[c.id], want = is === true ? 'yes' : is === false ? 'no' : typeof is === 'string' ? is.replace(/\n/g, '\\n') : is;
    assert.ok(c.words ? c.text === want : values.get(c.id) === want, `${name}: ${c.id} shows ${c.text}, the part has ${is}`);
    if (c.pick) assert.ok(c.pick.includes(c.text), `${name}: ${c.id}`);
  }
  // (a group that comes with a choice: there is such a choice, or its sizes would never be seen)
  for (const g of groups) if (g.when) { const c = cells.find((q) => q.id === g.when.id); assert.ok(c && c.pick && g.when.is.every((v) => c.pick.includes(v)), `${name}: "${g.title}" is for ${g.when.id} = ${g.when.is}`); }
  assert.deepEqual(oddSizes(cells, values, script), [], name);
  return resizeScript(script, values);
}
/** a form of Build opened again: nothing in it is another one than in the script, nothing stops it, and the same script comes out */
function formHolds(name, script) {
  const d = buildBehind(script), raw = JSON.parse(script.match(/^# form \w+: (\{.*\})$/m)[1]);
  assert.ok(d, `${name}: its form is not found`);
  raw.shapes.forEach((q, i) => { if (q.kind !== 'own') for (const a of asks(d.form, d.form.shapes[i])) if (a.kind !== 'pick' || a.key in q) assert.equal(said(d.form.shapes[i][a.key]), said(q[a.key]), `${name}: ${a.label}`); });
  assert.equal(stopping(d), null, name);
  assert.equal(python(pythonOf(d, zeroOf(script))), python(script), name);
  const anew = writtenAnew(script);
  assert.deepEqual([anew.wrong, python(anew.script)], [[], python(script)], name);
}

/** its unit is switched on the card: the block stays the same metal round the part, there, back, and after a step back */
function unitThereAndBack(name, d) {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const was = d.round, win = windowOf(document), box = buildBox(el, d, { win, go() {}, changed() {} }), press = (text) => box.querySelectorAll('button').find((b) => b.textContent === text).fire('click');
  const stays = (unit) => { assert.deepEqual([d.units, String(d.size), d.round.units], [unit, String(d.round.size), unit], name); assert.deepEqual(d.round.block, was.block, name); };
  if (!box.querySelectorAll('button').some((b) => b.textContent === 'mm')) box.querySelector('.bd-row button').fire('click');
  press('mm'); stays('mm');
  press('in'); stays('inch');
  assert.deepEqual(d.size, was.size, name);
  press('mm'); win.host.querySelector('.bb-side .back').fire('click'); stays('inch');
  assert.deepEqual(d.size, was.size, name);
}

test('every example: what the page fills in is what its Python says, and made again it is the same', () => {
  assert.ok(examples.length >= 67, String(examples.length));
  const read = readByPython(examples.map(([, s]) => s)), same = examples.map(([name, s], i) => fieldsHold(name, s, read[i]));
  readByPython(same).forEach((q, i) => assert.deepEqual(q, read[i], examples[i][0]));
  const built = examples.filter(([, s]) => isBuilt(s));
  assert.deepEqual(built.map(([n]) => n), ['motor_adapter', 'motor_bearing_plate', 'window_cover']);
  for (const [name, s] of built) {
    formHolds(name, s);
    // the block it was made in as well: it is bigger than the part, and stays so
    const { x, y, z } = JSON.parse(readFileSync(`${PROGRAMS}${name}.cad.json`, 'utf8')).stock_bbox, wp = { min: [x[0], y[0], z[0]], max: [x[1], y[1], z[1]] }, d = buildBehind(s), round = blockRound(s, plateSize(d), wp, d.units);
    assert.deepEqual(round && round.block, wp, name);
    let kept = '';
    createDraft({ set: (_k, v) => { kept = v; } }).save({ ...d, round, way: 'own', size: round.size });
    assert.deepEqual(createDraft({ get: () => kept }).load().d.round, round);
    unitThereAndBack(name, { ...d, round, way: 'own', size: [...round.size], asks: true, picked: -1 });
  }
});

test('the plate for a motor and a bearing has no hole for a shaft, and gets none', () => {
  const [, s] = examples.find(([n]) => n === 'motor_bearing_plate'), d = buildBehind(s);
  assert.equal(d.form.shapes[0].shaft, '');
  // said under Sizes, which writes the script anew as well
  const other = writtenAnew(resizeScript(s, new Map([['thickness', 0.8]])));
  assert.deepEqual(other.wrong, []);
  assert.doesNotMatch(other.script, /shaft_hole/);
  // through the browser's store, half changed
  let kept = '';
  createDraft({ set: (_k, v) => { kept = v; } }).save(d);
  assert.equal(createDraft({ get: () => kept }).load().d.form.shapes[0].shaft, '');
  // one that has such a hole keeps its size, and one that was sunk only now is offered one
  const f = structuredClone(d.form);
  f.shapes = [{ ...f.shapes[0], shaft: '0.42' }];
  assert.equal(readScript(buildScript(f)).shapes[0].shaft, '0.42');
  f.shapes[0] = { ...f.shapes[0], ring: 'through' };
  assert.equal(readScript(buildScript(f)).shapes[0].shaft, '0.375');
});

test('every kind of part that is chosen by its sizes, at all the sizes of the tables', () => {
  const list = JSON.parse(execFileSync('python3', ['-c', `
import json, sys
from unittest.mock import MagicMock
sys.modules['mill'] = MagicMock()          # (it needs the kernel, and only the tables are read here)
sys.path.insert(0, 'examples')
import gears, makers_table, motion_parts, sprockets
out = [(kind, r[1]) for table in (motion_parts.TABLE, makers_table.TABLE) for kind, rows in table.items() for r in rows]
out += [('sprocket', {'chain': r[0], 'teeth': r[1], 'bore': r[2], **r[3]}) for r in sprockets.TABLE] + [(r[0], r[1]) for r in gears.TABLE]
print(json.dumps(out))`], { cwd: root, maxBuffer: 1 << 28 }).toString());
  const of = new Map(examples), kinds = USUAL.flatMap(([, l]) => l.map(([id]) => id)), made = list.map(([kind, sizes]) => {
    const yes = (v) => (v === true ? 'yes' : v === false ? 'no' : v);
    return [`${kind} ${JSON.stringify(sizes)}`, resizeScript(of.get(kind), new Map(Object.entries(sizes).map(([k, v]) => [k, yes(v)]))), sizes];
  });
  for (const id of kinds) assert.ok(of.has(id), id);
  assert.deepEqual(kinds.filter((id) => !list.some(([k]) => k === id)), [], 'a kind without a table');
  const read = readByPython(made.map(([, s]) => s));
  made.forEach(([name, , sizes], i) => { for (const [k, v] of Object.entries(sizes)) assert.ok(typeof v === 'number' ? Math.abs(read[i][k] - v) < 6e-6 : read[i][k] === v, `${name}: ${k} is ${read[i][k]}`); });
  const same = made.map(([name, s], i) => fieldsHold(name, s, read[i]));
  readByPython(same).forEach((q, i) => assert.deepEqual(q, read[i], made[i][0]));
});

test('every ready-made shape and every other one of Build, with each answer, full and with what may be empty left empty', () => {
  const all = rowsOf(data);
  let n = 0, empty = 0;
  for (const units of ['inch', 'mm']) for (const what of [...Object.keys(KINDS), ...all]) {
    const f = newForm(units), plain = typeof what === 'string', name = `${units} ${plain ? what : what.id}`;
    Object.assign(f.plate, units === 'mm' ? { w: '5000', h: '5000', t: '40' } : { w: '200', h: '200', t: '1.6' });
    const s0 = plain ? newShape(what, f) : newMade(f, what, look(f).plate), ways = new Map();
    // (two answers at a time that are another one)
    ways.set(JSON.stringify(s0), s0);
    for (let deep = 0; deep < 2; deep += 1) for (const s of [...ways.values()]) for (const q of asks({ ...f, shapes: [s] }, s)) if (q.kind === 'pick') for (const [v] of q.list) { const o = { ...s, [q.key]: v }; ways.set(JSON.stringify(o), o); }
    let some = 0;
    for (const s of ways.values()) for (const blank of [false, true]) {
      const may = asks({ ...f, shapes: [s] }, s).filter((q) => q.none !== undefined);
      if (blank && !may.length) continue;
      const form = { ...f, shapes: [blank ? { ...s, ...Object.fromEntries(may.map((q) => [q.key, ''])) } : s] };
      if (!look(form).ok) continue;
      formHolds(`${name} ${JSON.stringify(form.shapes[0])}`, buildScript(form));
      [n, some, empty] = [n + 1, some + 1, empty + Number(blank)];
    }
    assert.ok(some, name);
  }
  assert.ok(n > 6000 && empty > 800, `${n} ${empty}`);
});

test('a block of one\u2019s own, and what is said beside the shapes, come back as they were', () => {
  const motor = { ...newMade(newForm('inch'), rowsOf(data).find((r) => r.id === 'nema-23'), { T: 1, mid: [0, 0] }), ring: 'depth', depth: '0.15', shaft: '' }, f = newForm('inch');
  Object.assign(f.plate, { w: '8', h: '8', t: '1' });
  f.shapes = [newOwn(f, rowOf({ name: 'Motor', units: 'inch', t: '1', shapes: [motor, { ...newShape('pocket', f), x: '0', y: '3', w: '1', h: '1', r: '', depth: '0.2' }] }), { T: 1, mid: [4, 4] })];
  const s = buildScript(f);
  assert.doesNotMatch(s, /shaft_hole|_corner = .*\n.*pocket/);
  assert.deepEqual(readScript(s).shapes[0].shapes.map((q) => [q.shaft, q.r]), [['', undefined], [undefined, '']]);
  formHolds('a block', s);
  const g = newForm('inch');
  g.shapes = [{ ...newShape('hole', g), type: 'drill', dia: '0.25' }];
  for (const more of [{ broken: '' }, { broken: '0.02' }, { grip: 0.3 }, { broken: '', grip: 0.25, holes: [['0.25', 'thread 1/4-20']] }, { tight: ['hold_size("hole", 0.25, tol(0, 0.001))'] }]) {
    const d = { ...newBuild('inch'), form: g, ...more }, script = pythonOf(d, 'corner'), back = buildBehind(script);
    for (const key of ['broken', 'grip', 'tight']) assert.deepEqual(back[key], key === 'tight' ? more.tight : d[key], `${JSON.stringify(more)}: ${key}`);
    formHolds(JSON.stringify(more), script);
  }
});

test('a part of an older page, in whose form something is not said yet: its Python says it', () => {
  const rows = rowsOf(data), f0 = (what) => { const f = newForm('inch'); Object.assign(f.plate, { w: '16', h: '16', t: '1.6' }); const row = rows.find((r) => r.id === what), s = row ? newMade(f, row, look(f).plate) : newShape(what, f); f.shapes = [s]; return f; };
  const without = (script, key) => script.replace(/^(# form \w+: )(\{.*\})$/m, (_all, a, b) => { const o = JSON.parse(b); assert.ok(key in o.shapes[0], key); delete o.shapes[0][key]; return a + JSON.stringify(o); });
  for (const [what, answers] of [['nema-23', { ring: 'depth', shaft: '0.5' }], ['nema-23', { ring: 'depth', shaft: '', holes: 'through', screw: '#8' }], ['nema-17', { ring: 'through' }], ['6203', { seat: 'shoulder', fit: 'press' }], ['6203', { seat: 'through', fit: 'loose' }],
    ['hole', { lay: 'row', gap: '1', type: 'ream', deep: 'depth', depth: '0.7' }], ['hole', { lay: 'grid', gx: '1', gy: '1', type: 'thread', thread: '3/8-16' }], ['pocket', { r: '', deep: 'through' }], ['pocket', { form: 'round' }], ['slot', { angle: '30' }], ['text', { cut: 'line' }], ['step', { where: 'back left', r: '' }]]) {
    const f = f0(what);
    Object.assign(f.shapes[0], answers);
    if (!look(f).ok) assert.fail(`${what} ${JSON.stringify(look(f).wrong)}`);
    const s = buildScript(f), o = JSON.parse(s.match(/^# form \w+: (\{.*\})$/m)[1]).shapes[0];
    for (const key of Object.keys(o)) if (!['kind', 'row'].includes(key)) { const d = buildBehind(without(s, key)); assert.deepEqual([stopping(d), python(pythonOf(d, 'corner'))], [null, python(s)], `${what} without ${key}`); }
  }
});
