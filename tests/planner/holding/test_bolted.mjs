// A flat part whose other side is cut on a plate of its own, bolted down through its bore or its holes (planner/holding/bolted.js, planner/sides/part_whole.js): what the plate is like, that no
// cutter comes near washer, screw, spigot, pin, pad or plate, worked out from the program's text alone, and that this is seen in programs that were made wrong on purpose.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as geom from '../../../planner/part_geom.js';
import { viewOf } from '../../../planner/pockets/part_pockets.js';
import { heightsAt } from '../../../planner/holes/part_holes.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { cleanVise } from '../../../planner/holding/part_hold.js';
import { plateFrom } from '../../../planner/holding/block_words.js';
import { planBolts, boltClamps, intoBolts, relieved, boltWords, boltBoxes, plateScript, screwLong } from '../../../planner/holding/bolted.js';
import { intoVise } from '../../../planner/read-program/whole_now.js';
import { stationsOf } from '../../../planner/read-program/whole_view.js';
import { visesOf } from '../../../simulator/vise-and-clamps/vise_view.js';
import { createPage } from '../../helpers/fake_page.mjs';
import { readNgc } from '../../helpers/read_ngc.mjs';

const { titleOf, zeroWords, toMake, pagesOf, createHolds } = await import('../../../page/part/next_whole.js'), { cleanHold } = await import('../../../page/part-engine/part.js');
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [9, 2, '[INSERT] 2 in face mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [28, 0.201, '[DRILL 118] #7']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const FLAT = JSON.parse(fs.readFileSync(fileNamed('part_flat_plate.json'), 'utf8')), BLOCK = { min: [-1.6, -1.1, -0.45], max: [1.6, 1.1, 0.05] };          // a plate 3 x 2 x 0.15 with a 1/2 in bore and a hole, all its outer edges broken at top and bottom
const made = new Map(), flat = (o = {}) => { const k = JSON.stringify(o); if (!made.has(k)) made.set(k, makeWhole(FLAT, { tools: TOOLS, material: 'aluminum', few: false, partial: true, block: BLOCK, begin: 'bolted', ...o })); return made.get(k); };
const len = (v) => `${+v.toFixed(3)} in`;
/** the part turned over, as it goes on its plate: {setup, res, piece, v} */
function turned(edge = 0.1) {
  const res = geom.freshPart({ ...FLAT, setups: [...FLAT.setups, { name: 'bottom', face: '-Z', origin: 'corner' }] }), setup = res.setups[1], v = viewOf(res, setup);
  return { res, setup, v, piece: { min: [v.X0 - edge, v.Y0 - edge, v.bottom], max: [v.X1 + edge, v.Y1 + edge, v.topZ], solid: (x, y, z) => (y > v.Y1 || y < v.Y0 || x > v.X1 || x < v.X0 ? edge > 0 : heightsAt(v.tri, x, y).filter((q) => q > z).length % 2 === 1) } };
}

test('the plate: a pad smaller than the part, a spigot for its bore, a pin for its hole, and a screw that goes through', () => {
  const { res, setup, piece, v } = turned(), [s, tight] = planBolts(res, setup, piece), [b] = s.bolts;
  assert.equal(s.bolts.length, 1);
  assert.deepEqual([b.hole.toFixed(3), b.screw, b.x.toFixed(3), b.y.toFixed(3)], ['0.500', '3/8-16', '1.500', '1.000']);
  assert.ok(b.od > b.hole + 0.15 && b.z === v.topZ && tight.bolts[0].od < b.od);
  assert.deepEqual(s.finds.map((f) => [f.by, f.d.toFixed(3)]), [['spigot', '0.499'], ['pin', '0.200']]);
  assert.ok(s.finds.every((f) => f.high < 0.15), 'neither stands out over the part');
  assert.equal(s.edge, null, 'the pin says how it was turned');
  // the pad lies all under the part, and leaves the way round it free
  const [x0, y0, x1, y1] = s.pad.rect;
  assert.ok(x0 > 0.03 && y0 > 0.03 && x1 < 2.97 && y1 < 1.97 && x1 - x0 > 2);
  assert.ok(s.pad.z === v.bottom && s.plate.max[2] < v.bottom - 0.15);
  // mm: metric screws
  assert.match(planBolts(res, setup, piece, { mm: true })[0].bolts[0].screw, /^M\d+x/);
  // nothing goes through it: it says so
  assert.match(planBolts(res, setup, { ...piece, solid: () => true }).why, /no hole right through/);
});

test('one hole only: it is turned by the straight back edge of its block, and without that it is not taken', () => {
  const { res, setup, piece, v } = turned(), filled = (p) => ({ ...p, solid: (x, y, z) => (Math.hypot(x - 1.5, y - 1) > 0.4 && x < v.X1 && x > v.X0 && y < v.Y1 && y > v.Y0) || p.solid(x, y, z) }), [s] = planBolts(res, setup, filled(piece));
  assert.deepEqual([s.finds.map((f) => f.by), s.edge.y], [['spigot'], piece.max[1]]);
  assert.match(boltWords(s, len).doIt, /straight back edge of its block lies against the two loose pins behind it\. Put .* tighten\. Then take the two loose pins out/);
  // the edge in front, where that is the one that is known
  const [f] = planBolts(res, setup, filled(piece), { side: 'front' });
  assert.deepEqual([f.edge.y, f.edge.side, f.plate.min[1] < piece.min[1] - 0.25 - 0.2, s.plate.max[1] > piece.max[1] + 0.25 + 0.2], [piece.min[1], 'front', true, true]);
  assert.match(boltWords(f, len).doIt, /straight front edge of its block lies against the two loose pins in front of it/);
  const pinAt = (q) => Number(/Pos\(\S+ (-?[\d.]+), \S+\) \* Cylinder\(0\.125, .*loose pin/.exec(plateScript(q).python)[1]);
  assert.ok(Math.abs(pinAt(s) - (piece.max[1] - 1 + 0.125)) < 1e-3 && Math.abs(pinAt(f) - (piece.min[1] - 1 - 0.125)) < 1e-3, 'the pins touch the edge from outside');
  // a block no wider than the part tells it too, as long as it has corners
  const none = turned(0), all = filled(none.piece);
  assert.equal(planBolts(res, setup, all)[0].edge.y, v.Y1);
  assert.match(planBolts(res, setup, { ...all, solid: (x, y, z) => y < v.Y1 - 0.05 && all.solid(x, y, z) }).why, /nothing tells how it was turned/);
});

test('the whole part, both sides: all of it is made, and from the text alone no cutter comes near what holds it', () => {
  const w = flat(), [top, under] = w.holdings, whole = JSON.parse(JSON.stringify(keptWhole(w).whole)), segments = readNgc(w.program), stations = stationsOf({ gcode: w.program, result: { segments } }, whole);
  assert.deepEqual([w.ok, w.errors, w.check.words, w.holdings.map((h) => h.how.kind)], [true, [], 'All of it is made', ['vise', 'bolted']]);
  assert.deepEqual(intoVise(stations, segments, TOOLS), []);
  assert.ok(under.cuts.some((k) => /outline/.test(k)) && under.minutes > 0);
  // out of plate as it is sold, and its underside stays
  assert.equal(w.block.max[2] - w.block.min[2], plateFrom(0.15, false));
  assert.match(w.warnings.join('\n'), /cut out of plate 0\.188 in thick, not out of the higher block/);
  assert.deepEqual([plateFrom(0.1, false), plateFrom(0.25, false), (plateFrom(5.5 / 25.4, true) * 25.4).toFixed(1)], [0.125, 0.25, '6.0']);
  // no rapid goes lower than the washer's screw between the cuts, and none of them passes over it at less than that
  const s = under.how.bolt, high = Math.max(...s.bolts.map((b) => b.z + b.t + b.high));
  for (const q of segments.slice(stations[1].from, stations[1].to)) if (q.type === 'rapid' && Math.min(q.start[2], q.end[2]) < high) for (const p of [q.start, q.end]) assert.ok(Math.hypot(p[0] - s.bolts[0].x, p[1] - s.bolts[0].y) > s.bolts[0].od / 2 + 0.06, `${p}`);
  // what is said
  assert.match(under.say, /^Turn the part over front to back, .* Clean the pad\. Lay the part flat on it, the spigot in its bore and the pin in its hole at X\S+ Y\S+\. Put the washer and the screw in and tighten\.$/);
  assert.match(w.program.replace(/\n/g, ' '), /SPIGOT/);
  assert.equal(under.zero.add, null);
  assert.match(zeroWords(whole.holdings[1]), /has to be found there: with the probe or by hand\. It is set by its plate: the middle of the spigot is X1\.5 Y1, the pin is at .* and the top of the pad is Z-0\.15\./);
  assert.equal(titleOf(whole.holdings[1]), '2. Bolted on a plate, bottom up');
  assert.match(toMake(whole), /Holding 2 needs a plate of its own, with a pad, a spigot and threads/);
  const pages = pagesOf({ whole, stations: [], picture: () => '', cuts: w.list.cuts, name: () => '', sentence: (t) => t, size: () => 'big' });
  assert.deepEqual(pages.map((p) => p.facts.map((f) => f[0]).slice(0, 3)), [['Held', 'Goes in', 'Zero'], ['Held', 'Get ready', 'Goes in']]);
  assert.match(pages[1].facts[1][1], /the plate with its pad, a spigot 0\.499 in wide, a pin 0\.2 in wide, a 3\/8-16 screw 0\.75 in long and a washer/);
  assert.ok(w.ways.some((q) => q.id === 'bolted' && q.taken && q.done));
  assert.deepEqual(cleanHold({ way: 'bolted' }), { way: 'bolted' });
  assert.equal(top.how.stop, 'left');
});

test('programs made wrong on purpose: into washer, screw, spigot, pin, pad and plate, each is found', () => {
  const { holdings: [, under] } = flat(), s = under.how.bolt, [b] = s.bolts, [spigot, pin] = s.finds, mill = TOOLS[1], z0 = s.pad.z, run = (...way) => [{ tool: mill, at: [{ x: way[0][0], y: way[0][1], start: { x: way[0][0], y: way[0][1], z: way[0][2] }, path: way.slice(1).map(([x, y, z]) => ({ g: 1, x, y, z })) }] }], R = 0.125;
  const what = (cuts) => intoBolts(cuts, s).what;
  // beside each it is right, a hair nearer it is not
  const by = b.od / 2 + R, top = b.z + 0.02;          // (the washer is 0.065 thick)
  assert.equal(what(run([b.x - by - 0.01, b.y - 0.8, top], [b.x - by - 0.01, b.y + 0.8, top])), '');
  assert.equal(what(run([b.x - by + 0.01, b.y - 0.8, top], [b.x - by + 0.01, b.y + 0.8, top])), 'washer');
  assert.equal(what(run([b.x - 1, b.y, b.z + b.t + 0.05], [b.x + 1, b.y, b.z + b.t + 0.05])), 'screw');
  assert.equal(what(run([b.x - 1, b.y, b.z + b.t + b.high + 0.02], [b.x + 1, b.y, b.z + b.t + b.high + 0.02])), '', 'over all of it');
  assert.equal(what(run([pin.x + 0.6, pin.y, z0 + 0.03], [pin.x, pin.y, z0 + 0.03])), 'pin');
  assert.equal(intoBolts(run([spigot.x + 0.34, spigot.y + 0.1, z0 + 0.03], [spigot.x + 0.33, spigot.y + 0.1, z0 + 0.03]), { ...s, bolts: [] }).what, 'spigot');
  const [x0, y0] = s.pad.rect;
  assert.equal(what(run([x0 - R - 0.01, y0, z0 - 0.05], [x0 - R - 0.01, y0 + 1, z0 - 0.05])), '');
  assert.equal(what(run([x0 - R + 0.01, y0, z0 - 0.05], [x0 - R + 0.01, y0 + 1, z0 - 0.05])), 'pad');
  assert.equal(what(run([x0 - 0.3, y0, z0 - s.pad.high - 0.01], [x0 - 0.3, y0 + 1, z0 - s.pad.high - 0.01])), 'plate');
  // an arc and a drill
  assert.equal(what([{ tool: mill, at: [{ x: b.x + 0.5, y: b.y, start: { x: b.x + 0.5, y: b.y, z: top }, path: [{ g: 3, x: b.x - 0.5, y: b.y, z: top, cx: b.x, cy: b.y }] }] }]), 'washer');
  const drill = [{ tool: TOOLS[6], d: 0.201, at: [{ x: 2.4, y: 1.5, z: z0 - 0.08 }] }];
  assert.equal(what(drill), 'pad');
  // ... for which a hole in the pad is made, where nothing else is in the way
  const free = relieved(drill, s);
  assert.deepEqual([free.relief.length, intoBolts(drill, free).what], [1, '']);
  assert.equal(relieved([{ ...drill[0], at: [{ x: pin.x, y: pin.y, z: z0 - 0.08 }] }], s).relief.length, 0);
  // the same in the text of a program: one line lower, one line nearer
  const w = flat(), whole = keptWhole(w).whole, check = (text) => { const segments = readNgc(text); return intoVise(stationsOf({ gcode: text, result: { segments } }, whole), segments, TOOLS).map((q) => q.what); };
  const lines = w.program.split('\n'), at = lines.findLastIndex((l) => /^G0?1 .*Z-?[\d.]+/.test(l) || /^G1.*X/.test(l));
  assert.ok(at > 0);
  assert.deepEqual(check([...lines.slice(0, at + 1), 'G1 Z-0.45 F5', ...lines.slice(at + 1)].join('\n')).length, 1);
  assert.deepEqual(check([...lines.slice(0, at + 1), `G1 X${b.x} Y${b.y} F5`, ...lines.slice(at + 1)].join('\n')).length, 1);
});

test('in the 3D view: plate, pad, spigot, pin, washer and head; the washer is off while the part comes and goes', () => {
  const w = flat(), whole = JSON.parse(JSON.stringify(keptWhole(w).whole)), segments = readNgc(w.program), stations = stationsOf({ gcode: w.program, result: { segments } }, whole), vises = visesOf(stations), on = vises(1), off = vises(1, 1);
  assert.ok(on.some((b) => b.tone === 'steel') && !off.some((b) => b.tone === 'steel') && on.length > off.length && off.some((b) => b.tone === 'bars'));
  assert.ok(on.every((b) => b.lo.every((v, a) => v < b.hi[a]) && (!b.mesh || (b.mesh.length % 18 === 0 && b.mesh.every(Number.isFinite)))));
  assert.deepEqual(boltBoxes(w.holdings[1].how.bolt).length, on.length);
  assert.ok(vises(0).some((b) => b.tone === 'jaw'));
  // to the planner a washer is a box that is as much smaller as its place is known better than a clamp's
  const [c] = boltClamps(w.holdings[1].how.bolt), [b] = w.holdings[1].how.bolt.bolts;
  assert.ok(c.w < b.od && c.w > b.od - 0.13 && c.bolt === b.od && Math.abs(c.h - b.t - b.high) < 1e-9);
});

test('the plate as a part of its own, in its units, with the T-slots of the table where the vise is too small for it', () => {
  const s = flat().holdings[1].how.bolt, { python, units } = plateScript(s, { name: 'PLATE_7' });
  assert.equal(units, 'inch');
  for (const t of [/^spigot = 0\.499 /m, /^thick = 0\.91 /m, /tapped_hole\("3\/8-16", at=\(0, 0, spigot_high\)/, /a pin 0\.2 wide stands here/]) assert.match(python, t);
  assert.doesNotMatch(python, /slots/);
  // on the table: bolts at its two ends, where no cutter and no corner of the raw block comes
  const { res, setup, piece, v } = turned(), [b1] = planBolts(res, setup, piece, { open: 2, slots: 1.5 }), [b2] = planBolts(res, setup, piece, { open: 2 }), big = plateScript(b1, { slots: 1.5 }).python;
  assert.match(big, /^slots = 1\.5 +# T-slots of the table, from one to the next$/m);
  assert.match(plateScript(b2).python, /measure yours/);
  assert.deepEqual([s.table, b1.table.length, b2.table.length, b1.table[1].y - b1.table[0].y], [null, 4, 2, 1.5]);
  for (const q of b1.table) {
    assert.ok((q.x < v.X0 - 0.8 - q.od / 2 || q.x > v.X1 + 0.8 + q.od / 2) && (q.x + q.od / 2 < piece.min[0] || q.x - q.od / 2 > piece.max[0]) && q.x - q.od / 2 > b1.plate.min[0] && q.x + q.od / 2 < b1.plate.max[0]);
    assert.equal(intoBolts([{ tool: TOOLS[1], at: [{ x: q.x, y: q.y, z: b1.pad.z - 0.1 }] }], b1).what, 'bolt');
  }
  // a wide cutter goes round further out: the bolts stand further out then
  const wide = [{ tool: { diameter: 2 }, at: [{ x: v.X1 + 1, y: b1.table[0].y, z: b1.pad.z - 0.1 }] }], moved = relieved(wide, b1);
  assert.deepEqual([intoBolts(wide, b1).what, intoBolts(wide, moved).what, moved.table.length], ['bolt', '', 4]);
  assert.ok(moved.table.every((q) => q.x - 0.45 > moved.plate.min[0] && q.x + 0.45 < moved.plate.max[0]));
  assert.match(boltWords(b1, len).needs, /4 bolts hold it on the table/);
  // no screw is so long that it stands on the bottom of its thread
  for (const mm of [false, true]) for (const q of planBolts(res, setup, piece, { mm })) for (const b of q.bolts) { const { long } = screwLong(q, b), in1 = long - b.t - (b.z - q.pad.z); assert.ok(in1 >= 0.7 * b.d - 1e-6 && in1 < q.pad.z - q.plate.min[2] - 0.05, `${b.screw} ${long}`); }
  assert.deepEqual([cleanVise({ slots: 2.5 }).slots, cleanVise({}).slots], [2.5, undefined]);
  // nobody has said it: a usual table, whose slots run from left to right, so the bolts at one end stand over each other in Y. The same table in mm
  for (const [mm, line] of [[false, /^slots = 3\.75 /m], [true, /^slots = 95\.25 /m]]) {
    const { res, setup, piece } = turned(), [b] = planBolts(res, setup, piece, { open: 2 });
    assert.match(plateScript({ ...b, metric: mm }).python, line);
  }
});

test('by itself: only where vise and soft jaws leave something; what they hold well stays as it is', () => {
  const w = flat({ begin: undefined });
  assert.equal(w.check.done, true);
  const own = flat({ begin: 'own' });
  if (own.check.done && !own.holdings.some((h) => /soft|loose/.test(h.how.kind))) assert.equal(w.program, own.program); else assert.equal(w.holdings[1].how.kind, 'bolted');
  // with clamps, or several at once, there is no plate
  assert.ok(!flat({ begin: undefined, copies: { count: 2, way: 'plate' } }).holdings.some((h) => h.how.kind === 'bolted'));
});

test('on the page: it is one of the ways to hold it, says what to get ready, and its plate is made with one press', () => {
  const { document } = createPage('<html><body></body></html>'), make = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; }, box = make('div'), asked = [], plates = [], whole = JSON.parse(JSON.stringify(keptWhole(flat()).whole));
  const holds = createHolds(box, { el: make, whole: () => whole, hold: () => null, make: (h) => asked.push(h), busy: () => false, go() {}, minutes: (m) => `${m}`, vise: () => cleanVise({}), tellVise() {}, runs: () => true, plate: (h) => plates.push(h) });
  holds.render();
  assert.match(box.textContent, /Its other side on a plate, bolted down/);
  const head = holds.heading(2).at(-1), buttons = head.querySelectorAll('button');
  assert.match(head.textContent, /Bolted on a plate, bottom up.*through its bore.*Get ready the plate with its pad/);
  buttons.find((b) => b.textContent === 'Make this plate').click();
  assert.equal(plates[0].how.bolt.bolts.length, 1);
  assert.ok(!holds.heading(1).at(-1).querySelectorAll('button').some((b) => b.textContent === 'Make this plate'));
  // from another way it is one press to it
  const own = JSON.parse(JSON.stringify(whole));
  own.ways = own.ways.map((q) => ({ ...q, taken: q.id === 'own', planned: q.id === 'own' }));
  createHolds(box, { el: make, whole: () => own, hold: () => null, make: (h) => asked.push(h), busy: () => false, minutes: (m) => `${m}`, vise: () => cleanVise({}), runs: () => true }).render();
  box.querySelectorAll('button').find((b) => /on a plate/.test(b.textContent)).click();
  assert.deepEqual(asked, [{ way: 'bolted' }]);
});
