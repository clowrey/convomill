// "Move the clamps halfway" on the card (page/part/next_clamps.js) with stand-ins for the page and the 3D view: asked for, made, the second places looked
// at, dragged and made again, what stands where while the program runs, and what is said at the stop, on the setup sheet and by the check of the cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { makeProgram } from '../../../planner/part_make.js';
import { clampsBack, clampsAt } from '../../../planner/holding/part_clamps.js';
import { stopLine } from '../../../planner/holding/part_moved.js';
import { stepScript, turnedBounds, blockAround } from '../../../planner/read-files/step_design.js';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function';
const part0 = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_screws.json', import.meta.url), 'utf8'));
const TABLE = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [31, 0.25, '[DRILL 118] 1/4 drill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
class El {
  constructor(tag, text = '') { Object.assign(this, { tag, own: text, kids: [], hidden: false, dataset: {} }); const names = new Set(); this.classList = { add: (n) => names.add(n), remove: (n) => names.delete(n), contains: (n) => names.has(n), toggle: (n, on) => (on ? names.add(n) : names.delete(n)) }; }
  append(...k) { this.kids.push(...k); }
  setAttribute(k, v) { this[k] = v; }
  blur() {}
  get all() { return [this, ...this.kids.flatMap((k) => k.all)]; }
  says() { return this.all.map((k) => k.own).filter(Boolean).join('|'); }
  button(text) { return this.all.find((k) => k.tag === 'button' && text.test(k.own)); }
  field(label) { return this.all.find((k) => k.tag === 'input' && k['aria-label'] === label); }
}

test('asked for on the card, made, the second places dragged, and what stands where', { skip: !can && 'needs a newer node' }, async () => {
  const { createClamps } = await import(`${S}page/part/next_clamps.js`), kept = new Map([['clamp.inch', '0.5,0.75,0.5']]), said = [], b0 = part0.bounds, inch = part0.units === 'mm' ? 25.4 : 1, own = b0.max.map((v, i) => v - b0.min[i]);
  let d = { file: 'a.step', units: part0.units, up: '+Z', turn: 0, by: '1', size: own.map((v, i) => String(+(v + (i < 2 ? 0.6 * inch : 0)).toFixed(3))), way: 'own', own: true, busy: '', name: 'A', raw: { bounds: b0 } }, card = null, shown = null, hand = null, past = 0;
  if (inch > 1) kept.set('clamp.mm', '13,19,13');
  let program = { title: 'A.ngc', version: 1, workpiece: null, origin: { step: 'a.step' } };
  const thePart = { title: 'A.ngc', script: '', made: null, ownSetup: 'top' }, sizeOf = (q) => turnedBounds(q.raw.bounds, q.up, q.turn);
  const clamps = createClamps({ el: (tag, _c, text) => new El(tag, text), keep: { get: (k, v) => kept.get(k) ?? v, set: (k, v) => kept.set(k, v) }, part: thePart, info: (t) => said.push(t), stage: { setClamps(list, by) { shown = list; hand = by; } },
    program: () => program, block: () => program.workpiece, mm: () => inch > 1, idle: () => true, drawing: () => d, shown: () => true, sizeOf, copies: () => null, past: () => past, redraw: () => { card = clamps.rows(d); } });
  const make = () => {
    const b = sizeOf(d), typed = d.size.map((x, i) => (x ? Number(x) : b.max[i] - b.min[i])), around = blockAround(b, typed, d.units), script = stepScript({ name: d.file, units: d.units, origin: around.origin }), r = { ...part0, holding: [], setups: [{ name: 'top', face: '+Z', origin: around.origin }] };
    const made = makeProgram(r, { tools: TABLE, partial: true, few: false, ...(around.block ? { block: around.block } : {}), ...clamps.ask(d) });
    assert.ok(made.ok, made.errors.join());
    const seg = (line, tool, start, end) => ({ type: 'feed', line, tool, start, end });
    program = { ...program, version: program.version + 1, workpiece: around.block, gcode: made.program, tool_table: Object.fromEntries(TABLE.map((t) => [t.tool, t.diameter])), result: { segments: [seg(5, 7, [0, 0, 3], [0, 0, 3])] } };
    Object.assign(thePart, { script: clamps.made(d, script, made, r), made: null });
    clamps.show();
    return made;
  };
  clamps.choose(d, true);
  // a rim too narrow for them needs a bigger block, or they are moved halfway
  card = clamps.rows(d);
  assert.match(card.says(), /The rim round the part is too narrow for them/);
  d.clamps = { ...d.clamps, second: { list: null, moved: false } };
  assert.match(clamps.rows(d).says(), /The rim is narrow: they stand on the way round the part, which is cut in two halves/);
  d.clamps = { ...d.clamps, second: null };
  // on the rim's middle, where they stand on the way round the part
  const block = d.size.map((v) => Number(v)), set = [[0.1 * inch, block[1] / 2], [block[0] - 0.1 * inch, block[1] / 2]].map(([x, y]) => ({ x, y }));
  d.clamps = { ...d.clamps, list: set, moved: true, of: [block[0] / inch, block[1] / inch] };
  card = clamps.rows(d);
  const tick = () => card.all.find((k) => k.tag === 'input' && k.type === 'checkbox');
  assert.equal(tick().checked, false);
  const before = JSON.stringify(clamps.wish(d));
  tick().checked = true;
  tick().onchange();
  assert.notEqual(JSON.stringify(clamps.wish(d)), before);
  assert.deepEqual(clamps.ask(d).clamps.second, { at: null });
  assert.match(card.says(), /Move the clamps halfway\|The machine stops and waits, and what was under them is cut\. The second places are found when it is made\./);

  let made = make();
  assert.ok(made.second && made.second.length >= 2, made.warnings.join('\n'));
  const n = stopLine(program.gcode);
  assert.ok(n > 0 && clamps.stop > 0 && clamps.stop < n);
  // the script says both; the card shows one of them, the other one is there faintly
  assert.equal((thePart.script.match(/^clamp\(/gm) || []).length, 2 + made.second.length);
  assert.equal(clampsBack(thePart.script).second.list.length, made.second.length);
  assert.deepEqual(shown.map((q) => q.tone), ['set', 'set', ...made.second.map(() => 'faint')]);
  card = clamps.rows(d);
  assert.match(card.says(), /First places\|Second places/);
  card.button(/^Second places$/).onclick();
  assert.equal(card.all.filter((k) => /^Clamp \d+, X$/.test(k['aria-label'] || '')).length, made.second.length);
  assert.deepEqual(shown.map((q) => q.tone), [...made.second.map(() => 'set'), 'faint', 'faint']);
  // dragged like the first ones
  const [p] = made.second, to = [p.x + (p.w < p.d ? 0.5 : 0), p.y + (p.w < p.d ? 0 : 0.25)];
  hand.move(0, to);
  hand.done(0);
  assert.equal(shown[0].tone === 'moved' || shown[0].tone === 'bad', true);
  assert.equal(d.clamps.second.moved, true);
  assert.deepEqual(d.clamps.list, set.map((q) => ({ x: +q.x.toFixed(4), y: +q.y.toFixed(4) })));
  assert.deepEqual(clamps.ask(d).clamps.second.at.length, made.second.length);
  const mid = [(shown[0].lo[0] + shown[0].hi[0]) / 2, (shown[0].lo[1] + shown[0].hi[1]) / 2];
  made = make();
  assert.ok(made.second.some((c) => Math.hypot(c.x - mid[0], c.y - mid[1]) < 1e-3));

  // in a bigger block those put by hand stay at its edges, like the first ones
  const before2 = clamps.ask(d).clamps, size0 = d.size, a1 = made.second[0].w < made.second[0].d ? 1 : 0;
  d.size = d.size.map((v, i) => (i < 2 ? String(+(Number(v) + inch).toFixed(3)) : v));
  const after2 = clamps.ask(d).clamps, middle = (Number(size0[a1]) / inch) / 2;
  before2.second.at.forEach((p, i) => assert.ok(Math.abs(after2.second.at[i][a1] - p[a1] - (p[a1] > middle ? 1 : 0)) < 1e-3, JSON.stringify([before2, after2])));
  d.size = size0;

  // where no second places are found they can be put by hand: beside the first ones, as many as those
  const was = d.clamps;
  d.clamps = { ...was, look: 1, second: { list: null, moved: false, none: true } };
  card = clamps.rows(d);
  assert.match(card.says(), /It is made without that: why is said with the program\.\|.*Put them by hand/);
  card.button(/^Put them by hand$/).onclick();
  assert.equal(clamps.ask(d).clamps.second.at.length, 2);
  assert.match(card.says(), /First places\|Second places/);
  for (const p of clamps.ask(d).clamps.second.at) for (const c of made.clamps) assert.ok(Math.hypot(p[0] - c.x, p[1] - c.y) > 0.8, JSON.stringify([p, c]));
  d.clamps = was;
  card = clamps.rows(d);

  // Get ready asks for the first ones, the setup sheet has both, and at the stop it is said what to do
  assert.match(clamps.words(), /^ with 2 clamps: .*Have \d more ready: halfway the machine stops, they go to other places, and these come off$/);
  assert.match(clamps.words(true), / with 2 clamps: X.*\. The machine stops halfway: then \d more go to X.*, and the first ones come off, one after the other, never all at once$/);
  assert.match(clamps.moving, /^Put clamps at X.* and tighten them\. Then take the first ones off, one after the other, never all at once$/);
  const stop = clamps.stop;
  // (LinuxCNC, waiting in an M0, says it is on the last move before that: here the one that takes the tool aside)
  const m0 = stopLine(program.gcode), text = program.gcode.split('\n');
  assert.match(text[stop - 1], /^G0 X\S+ Y\S+$/);
  assert.ok(stop < m0 && text.slice(stop, m0 - 1).every((l) => /^\(/.test(l)));
  assert.deepEqual([stop, m0, m0 + 1, stop - 1, m0 + 9, 0].map((n) => clamps.waits(n)), [true, true, true, false, false, false]);
  // a start in the middle says where they have to be
  assert.match(clamps.places(stop - 9), /^The clamps have to be at the first places for that: X.*, and nowhere else$/);
  assert.match(clamps.places(m0 + 2), /^The clamps have to be at the second places for that: X.*, and nowhere else$/);
  // while it runs: the ones that stand there now
  d = null;
  clamps.tick();
  const xs = () => shown.filter((q) => q.tone !== 'faint').map((q) => +((q.lo[0] + q.hi[0]) / 2).toFixed(3)), firsts = made.clamps.map((c) => +c.x.toFixed(3)), later = made.second.map((c) => +c.x.toFixed(3));
  assert.deepEqual(xs(), firsts);
  past = stop;
  clamps.tick();
  assert.deepEqual(xs(), later);
  // the check: a cutter where the first ones stood is fine once they are gone, and not before; and the other way round
  const c = made.clamps[0], s = made.second[0], seg = (line, at) => ({ type: 'feed', line, tool: 7, start: [at.x + 0.01, at.y, 0.1], end: [at.x, at.y, 0.1] }), judged = (segments) => { program = { ...program, version: program.version + 1, result: { segments } }; return clamps.judge({ ok: true, text: 'The cut matches the part' }).text; };
  assert.equal(judged([seg(stop + 9, c), seg(stop - 9, s)]), 'The cut matches the part');
  assert.match(judged([seg(stop - 9, c)]), /^T7 runs into the clamp at X/);
  assert.match(judged([seg(stop + 9, s)]), /^T7 runs into the clamp at X/);
});
