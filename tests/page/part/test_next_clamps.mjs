// "With clamps" on the card of a drawing (page/part/next_clamps.js) with stand-ins for the page and the 3D view: from the choice to a program with
// clamps, moved by hand and by typing, made again, and read back from its script.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';
import { makeProgram } from '../../../planner/part_make.js';
import { clampsBack } from '../../../planner/holding/part_clamps.js';
import { dragBoxes, hitBox } from '../../../simulator/vise-and-clamps/clamp_view.js';
import { stepScript, turnedBounds, blockAround } from '../../../planner/read-files/step_design.js';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function';
const part0 = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_pads.json', import.meta.url), 'utf8'));
const TABLE = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));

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

test('the choice, the rim, the program, a clamp moved, and all of it read back', { skip: !can && 'needs a newer node' }, async () => {
  const { createClamps } = await import(`${S}page/part/next_clamps.js`), kept = new Map(), said = [];
  const bounds = part0.bounds, shift = { min: bounds.min.map((v) => v), max: bounds.max.map((v) => v) };
  // the drawing: a plate of 5 x 2 x 1 in, in a block of its own size
  let d = { file: 'pads.step', units: 'inch', up: '+Z', turn: 0, by: '1', size: ['', '', ''], way: 'part', own: true, busy: '', name: 'PADS', raw: { bounds: shift } }, card = null, shown = null, hand = null, look = null;
  let program = { title: 'PADS.dp', version: 1, workpiece: null, origin: { step: 'pads.step' } };
  const thePart = { title: 'PADS.dp', script: '', made: null, ownSetup: 'top' }, sizeOf = (q) => turnedBounds(q.raw.bounds, q.up, q.turn);
  const clamps = createClamps({ el: (tag, _c, text) => new El(tag, text), keep: { get: (k, v) => kept.get(k) ?? v, set: (k, v) => kept.set(k, v) }, part: thePart, info: (t) => said.push(t), stage: { setClamps(list, by, on) { shown = list; hand = by; look = on; } },
    program: () => program, block: () => program.workpiece, mm: () => d.units === 'mm', idle: () => true, drawing: () => d, shown: () => true, sizeOf, copies: () => null, redraw: () => { card = clamps.rows(d); } });
  /** what cutDrawing() in page.js does with them */
  const make = () => {
    const b = sizeOf(d), typed = d.size.map((x, i) => (x ? Number(x) : b.max[i] - b.min[i])), around = blockAround(b, typed, d.units);
    let script = stepScript({ name: d.file, units: d.units, origin: around.origin });
    const r = { ...part0, holding: [], setups: [{ name: 'top', face: '+Z', origin: around.origin }] };
    const made = makeProgram(r, { tools: TABLE, partial: true, ...(around.block ? { block: around.block } : {}), ...clamps.ask(d) });
    if (made.ok) script = clamps.made(d, script, made, r); else { clamps.failed(d, made); return made; }
    const stock = around.block || { min: [0, 0, -typed[2]], max: [typed[0], typed[1], 0] };
    program = { ...program, version: program.version + 1, workpiece: stock, tool_table: Object.fromEntries(TABLE.map((t) => [t.tool, t.diameter])), result: { segments: [] } };
    Object.assign(thePart, { script, made: null });
    clamps.show();
    return made;
  };

  assert.equal(clamps.rows(d).hidden, true);
  clamps.choose(d, true);
  card = clamps.rows(d);
  assert.deepEqual(['across', 'long', 'high'].map((w) => card.field(`A clamp, ${w}`).value), ['1', '1.5', '0.75']);
  assert.match(card.says(), /The block is as big as the part, so they stand on the part itself, where nothing is cut/);
  // a little bigger: no room, and a button that takes the size there is room on
  Object.assign(d, { way: 'saw', size: ['5.25', '2.25', '1'] });
  card = clamps.rows(d);
  assert.match(card.says(), /The rim round the part is too narrow for them: the block has to be 7\.7 × 2\.25 in or more\./);
  card.button(/^Take a block of 7\.75 × 2\.25 in$/).onclick();
  assert.deepEqual([d.size, d.way], [['7.75', '2.25', '1.0625'], 'own']);
  assert.match(card.says(), /Clamp 1: X, Y.*Clamp 2: X, Y.*One more clamp/);

  // the program is made: they stand where the card said, and its script says it
  let made = make();
  assert.deepEqual([made.ok, made.clamps.length, shown.length, shown.map((b) => b.tone)], [true, 2, 2, ['set', 'set']]);
  assert.match(thePart.script, /\nsetup\("top", origin=\([^)]*\)\)\nclamp\(at=\([^)]*\), size=\(1\.5, 1, 0\.75\)\)      # X-0?\.?\d+ Y[\d.]+\nclamp\(at=\([^)]*\), size=\(1\.5, 1, 0\.75\)\)      # X[\d.]+ Y[\d.]+\n$/);
  assert.match(clamps.words(), /^ with 2 clamps: X-0?\.?[\d.]+ Y[\d.]+, X[\d.]+ Y[\d.]+\. Keep them under 0\.75 in high$/);
  const [first] = made.clamps, places = () => shown.map((b) => [0, 1].map((a) => +((b.lo[a] + b.hi[a]) / 2).toFixed(4)));
  assert.deepEqual(places()[0], [first.x, first.y].map((v) => +v.toFixed(4)));

  // the finished part stands there without them, but as long as their lines are open on the card
  const looks = [undefined, true, false].map((open) => { d.open = open; clamps.show(); return look; });
  assert.deepEqual(looks, [false, true, false]);

  // by hand in the view: on the grid, the fields follow, and the card asks for it to be made again
  card = clamps.rows(d);
  hand.move(0, [first.x + 0.31, first.y + 0.6]);
  assert.equal(look, true);
  assert.deepEqual([shown[0].tone, places()[0]], ['moved', [Math.round((first.x + 0.31) * 4) / 4, Math.round((first.y + 0.6) * 4) / 4]]);
  assert.equal(Number(card.field('Clamp 1, X').value), places()[0][0]);
  hand.done(0);
  assert.match(said.pop(), /^Clamp 1 is at X[-\d.]+ Y[-\d.]+ now\. Make it again/);
  assert.match(card.says(), /Make it again, so that the program goes round them where they are now\./);
  const at = places()[0];
  made = make();
  assert.deepEqual([made.ok, places()[0], shown[0].tone], [true, at, 'set']);
  // typed; one more; one less; and by itself again
  card = clamps.rows(d);
  const x = card.field('Clamp 2, X'), y = card.field('Clamp 2, Y');
  y.value = '0.5';
  y.onchange();
  assert.equal(card.field('Clamp 2, Y').value, '0.5');
  x.value = 'here';
  x.onchange();
  assert.ok(x.classList.contains('bad'));
  card.button(/One more clamp/).onclick();
  assert.equal(shown.length, 3);
  card.all.filter((k) => k.own === '\u00d7')[2].onclick();
  assert.equal(shown.length, 2);
  card.button(/Place them by itself/).onclick();
  assert.equal(d.clamps.moved, false);

  // what is asked for is something else than the program has, until it is made: the big button makes it then
  const wish = JSON.stringify(clamps.wish(d));
  made = make();
  assert.equal(JSON.stringify(clamps.wish(d)), wish);
  assert.notEqual(JSON.stringify(clamps.wish({ ...d, clamps: { ...d.clamps, moved: true } })), wish);

  // opened again later: the card says the same as the script
  made = make();
  const again = { ...d, clamps: clampsBack(thePart.script) };
  assert.deepEqual(again.clamps.list.map((c) => [c.x, c.y]), made.clamps.map((c) => [c.x, c.y].map((v) => +v.toFixed(4))));
  // and in a longer block the right one stays at its end
  again.size = ['9.75', '2.25', '1.0625'];
  d = again;
  clamps.rows(d);
  d.size = ['11.75', '2.25', '1.0625'];
  const moved = clamps.ask(d).clamps.at;
  assert.deepEqual([moved[0][0], +(moved[1][0] - made.clamps[1].x).toFixed(4)], [made.clamps[0].x, 2]);
  // a size is typed once
  card = clamps.rows(d);
  const high = card.field('A clamp, high');
  high.value = '1/2';
  high.onchange();
  assert.deepEqual([d.clamps.size[2], kept.get('clamp.inch')], [0.5, '1,1.5,0.5']);
  clamps.choose(d, true);
  assert.equal(d.clamps.size[2], 0.5);
});

test('on the part itself, and the check that finds a cutter in a clamp', { skip: !can && 'needs a newer node' }, async () => {
  const { createClamps } = await import(`${S}page/part/next_clamps.js`);
  const script = 'units("inch")\npart = step()\n\nsetup("top", origin=(0, 0, 0))\nclamp(at=(0, 1, 0), size=(1.5, 1, 0.75))\n', seg = (tool, a, b) => ({ type: 'feed', tool, start: a, end: b, line: 1 });
  let shown = null, look = null;          // look: they stand round the finished part, too
  const program = { title: 'A.ngc', version: 1, origin: { step: 'a.step' }, workpiece: { min: [0, 0, -1], max: [5, 2, 0] }, tool_table: { 7: 0.5 }, result: { segments: [seg(7, [3, 1, -0.1], [2, 1, -0.1])] } };
  const clamps = createClamps({ el: (tag, _c, text) => new El(tag, text), keep: { get: (_k, v) => v, set() {} }, part: { title: 'A.ngc', script, made: null, ownSetup: 'top' }, info() {}, stage: { setClamps(list, _by, on) { shown = list; look = on; } },
    program: () => program, block: () => program.workpiece, mm: () => false, idle: () => true, drawing: () => null, shown: () => true, sizeOf: () => null, copies: () => null, redraw() {} });
  const fine = { ok: true, text: 'The cut matches the part' };
  clamps.tick();
  assert.deepEqual([shown.map((b) => [b.lo, b.hi, b.tone]), clamps.judge(fine)], [[[[-0.75, 0.5, 0], [0.75, 1.5, 0.75], 'set']], fine]);
  assert.equal(look, false);
  program.result = { segments: [seg(7, [3, 1, -0.1], [0.8, 1, -0.1])] };
  const other = createClamps({ el: null, keep: null, part: { title: 'A.ngc', script, made: null, ownSetup: 'top' }, stage: { setClamps(list, _by, on) { shown = list; look = on; } }, program: () => program, block: () => program.workpiece, mm: () => false, idle: () => true, drawing: () => null, shown: () => true, copies: () => null });
  other.tick();
  assert.deepEqual([shown[0].tone, look], ['bad', true]);
  assert.deepEqual(other.judge(fine), { ok: false, text: 'T7 runs into the clamp at X0 Y1', asked: false });
  assert.equal(other.judge({ ok: false, text: 'Leaves 0.1 in of metal on', show: true }).text, 'T7 runs into the clamp at X0 Y1. Besides, it leaves 0.1 in of metal on');
  assert.deepEqual(other.far().map((t) => [t.tool, +t.out.toFixed(3)]), [[7, 0.85]]);          // how far T7 has to stick out, for its holder
});

test('a finger on a clamp slides it, beside it the view turns', () => {
  const on = {}, went = [], canvas = { tagName: 'CANVAS', style: {}, getBoundingClientRect: () => ({ left: 10, top: 20 }) }, box = { querySelector: () => canvas, addEventListener: (k, f, first) => { assert.ok(first); on[k] = f; }, setPointerCapture() {} };
  const boxes = [{ lo: [0, 0, 0], hi: [1, 1.5, 0.75] }];
  // seen from straight above: 100 pixels an inch
  dragBoxes(box, { ray: (x, y) => ({ o: [x / 100, y / 100, 50], dir: [0, 0, -1] }), boxes: () => boxes, may: () => true, move: (i, at) => went.push([i, ...at.map((v) => +v.toFixed(3))]), done: (i) => went.push(`done ${i}`) });
  const event = (x, y, more = {}) => { const e = { pointerId: 1, button: 0, clientX: x + 10, clientY: y + 20, target: canvas, stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {}, ...more }; return e; };
  const beside = event(300, 300);
  on.pointerdown(beside);
  assert.equal(beside.stopped, false);
  const down = event(20, 30);
  on.pointerdown(down);
  on.pointermove(event(120, 30));
  on.pointermove(event(900, 30, { pointerId: 2 }));
  on.pointerup(event(120, 30));
  assert.deepEqual([down.stopped, went], [true, [[0, 1.5, 0.75], 'done 0']]);
  // from the side a clamp can't be slid along
  assert.equal(hitBox({ o: [-5, 0.5, 0.3], dir: [1, 0, 0] }, boxes).t, 5);
  assert.equal(hitBox({ o: [-5, 0.5, 0.8], dir: [1, 0, 0] }, boxes), null);
});

test('on a new part that is no program yet: the clamps and the edges of its block are in the view, and can be moved', { skip: !can && 'needs a newer node' }, async () => {
  const { createClamps, barsOf } = await import(`${S}page/part/next_clamps.js`), said = [];
  let shown = [], hand = null, fresh = true;
  const d = { file: 'pads.step', units: 'inch', up: '+Z', turn: 0, by: '1', size: ['8', '2.25', '1'], way: 'own', own: true, busy: '', name: '', asks: true, raw: { bounds: part0.bounds } };
  const clamps = createClamps({ el: (tag, _c, text) => new El(tag, text), keep: { get: (k, v) => v, set() {} }, part: {}, info: (t) => said.push(t), stage: { setClamps(list, by) { shown = list; hand = by; } },
    program: () => null, block: () => null, mm: () => false, idle: () => true, fresh: () => (fresh ? d : null), drawing: () => d, shown: () => false, sizeOf: (q) => turnedBounds(q.raw.bounds, q.up, q.turn), copies: () => null, redraw() {} });
  clamps.show();
  assert.deepEqual([shown, hand], [[], null]);
  clamps.choose(d, true); clamps.show();
  const own = shown.filter((b) => b.tone === 'set');
  assert.ok(own.length >= 2);
  assert.equal(shown.length, own.length + 12);          // (the twelve edges of the block)
  const x = own[0].lo[0];
  hand.move(0, [own[0].lo[0] + 0.5, 1.4]); hand.done(0);
  assert.ok(d.clamps.moved);
  assert.match(said[0], /^Clamp 1 is at X[-\d.]+ Y[\d.]+ now$/);          // (there is nothing yet to be made again)
  assert.notEqual(shown[0].lo[0], x);
  fresh = false; clamps.show();
  assert.deepEqual(shown, []);
  const bars = barsOf({ min: [0, 0, -1], max: [4, 2, 0] });
  assert.ok(bars.every((b) => b.hi.every((v, a) => v > b.lo[a])) && bars.filter((b) => b.hi[0] - b.lo[0] >= 4).length === 4);
});
