// Tight sizes (planner/tight-sizes/part_tight.js): what the program cuts is measured on its own moves, not on what the plan says of them.
//   node --test test_part_tight.mjs
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../../planner/part_make.js';
import { askedOf, tightOf, corrected, machineSays, reamsFor, SPLIT } from '../../../planner/tight-sizes/part_tight.js';
import { measurable } from '../../../planner/read-program/part_cuts.js';
import { readNgc } from '../../helpers/read_ngc.mjs';

const FIXTURE = (n) => JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8')), PART = FIXTURE('part_tight');
const TOOLS = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [15, 0.25, '[DRILL 118] 1/4 drill'], [18, 0.3594, '[DRILL 118] 23/64 drill'], [17, 0.375, '[DRILL 118] 3/8 drill'], [19, 0.75, '[DRILL 118] 3/4 drill'], [20, 0.5, '[SPOT 90] spot drill'], [21, 0.375, '3/8 reamer']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const O = { tools: TOOLS, block: { min: [-2.1, -1.6, -0.75], max: [2.1, 1.6, 0.03] }, name: 'T', few: false }, make = (part, o = {}) => makeProgram(part, { ...O, ...o });
const same = (a, b, off, text) => assert.ok(Math.abs(a - b) <= off, `${text}: ${a}, not ${b}`);
/** the moves under each heading of a program, and how far the cutter's edge gets where it is as deep as it goes: {x0, x1, y0, y1} of its middle */
function heads(program) {
  const rows = program.split('\n'), at = rows.map((r, i) => [i + 1, r]).filter(([, r]) => /^\([A-Z0-9 .:,#×X-]+: \d+\)$/.test(r)), moves = readNgc(program);
  return at.map(([line, r], i) => { const mine = moves.filter((m) => m.line > line && m.line < (at[i + 1] || [1e9])[0] && m.type === 'feed'), low = Math.min(...mine.map((m) => m.end[2])), deep = mine.filter((m) => m.end[2] < low + 1e-4 && m.start[2] < low + 1e-4).flatMap((m) => [m.start, m.end]);
    return { title: r.slice(1, -1), deep, low, x0: Math.min(...deep.map((p) => p[0])), x1: Math.max(...deep.map((p) => p[0])), y0: Math.min(...deep.map((p) => p[1])), y1: Math.max(...deep.map((p) => p[1])) }; });
}
const head = (list, re) => list.find((h) => re.test(h.title));

const made = make(PART), list = heads(made.program);
test('each tight size is cut twice by the same tool, and comes out in the middle of what is allowed', () => {
  assert.ok(made.ok, made.errors.join());
  assert.deepEqual(made.warnings, []);
  const tool = Object.fromEntries(made.cuts.map((c) => [c.title, c.tool]));
  // what the cutter's middle spans, and its width, is the size: [title of the last cut, the first one's, inside, X, Y]
  for (const [last, first, D, inside, X, Y] of [[/^TO SIZE: BORE 0\.750/, /^BORE 0\.750/, 0.5, true, 0.7504, 0.7504], [/^TO SIZE: POCKET 0\.900/, /^WALLS OF POCKET 0\.900/, 0.25, true, 0.9, 0.8], [/^TO SIZE: SLOT/, /^WALLS OF SLOT/, 0.375, true, 1.2005, 0.4005],
    [/^TO SIZE: POCKET 1\.600/, /^WALLS OF POCKET 1\.600/, 0.25, true, 1.6002, 1.2002], [/^TO SIZE: OUTLINE/, /^FINISH THE OUTLINE/, 0.5, false, 4, 3]]) {
    const [a, b] = [head(list, last), head(list, first)], s = inside ? 1 : -1;
    assert.ok(a && b, String(last));
    assert.equal(tool[a.title.replace(/: \d+$/, '')], tool[b.title.replace(/: \d+$/, '')]);
    same(a.x1 - a.x0 + s * D, X, 2e-4, `${a.title} in X`);
    // (round the outside it comes on and off at the back, further out)
    same((inside ? a.y1 - a.y0 : -2 * a.y0) + s * D, Y, 2e-4, `${a.title} in Y`);
    same(b.x1 - b.x0 + s * D, X - s * 0.01, 3e-4, `${b.title} in X leaves 0.005 each side`);
    same(a.low, b.low, 1e-6, 'as deep');
  }
  // the round boss: nearest to its middle the cutter's middle gets
  const boss = head(list, /^TO SIZE: POCKET 1\.600/).deep.map(([x, y]) => Math.hypot(x + 0.8, y + 0.6)), near = Math.min(...boss.filter((d) => d < 0.5));
  same(2 * near - 0.25, 0.5998, 3e-4, 'the boss');
});
test('they come together, after all that is heavy, and the hole of a fit is reamed there too', () => {
  const t = made.cuts.map((c) => c.title), first = t.findIndex((x) => /^TO SIZE/.test(x));
  assert.equal(t.slice(first).every((x) => /^(TO SIZE|REAM)/.test(x)), true, t.join(' | '));
  assert.ok(t.slice(0, first).some((x) => /^OUTLINE/.test(x)));
  assert.match(made.program, /G64 P0\.0002/);
  assert.ok(!t.some((x) => /^DRILL 0\.75|^DRILL 0\.375/.test(x)));
  const rows = made.sizes;
  assert.deepEqual(rows.map((r) => r.how).sort(), ['cut', 'finish', 'finish', 'finish', 'finish', 'finish', 'ream']);
});
test('the same part gives the same program, and conversational output has the same last cuts', () => {
  assert.equal(make(PART).program, made.program);
  const dp = make(PART, { out: 'dp' });
  assert.ok(dp.ok, dp.errors.join());
  assert.equal(dp.program.match(/TO SIZE: /g).length, 5);
  assert.ok(!/\(3\)/.test(dp.program.slice(dp.program.indexOf('TO SIZE'))), 'no frame cycle, which cuts to what is drawn');
});
test('a stop to measure only when it is asked for: the program ends there, and the last cuts are another one', () => {
  assert.equal(made.mayStop, true);
  assert.equal(made.stop, undefined);
  const a = make(PART, { measure: true }), rest = make(PART, { sized: { 'hole 0.750': [0.7396], outside: [4.0106, 3.0106] } });
  assert.ok(a.ok && a.stop && !/TO SIZE/.test(a.program));
  assert.match(a.program, /\(MEASURE NOW[^\n]*\)\n\(HOLE: 0\.7404 IN\)[\s\S]*M30\n$/);
  assert.ok(rest.ok && !/POCKET 0\.900 X 0\.800: 1\)\n[\s\S]*\(TO SIZE: POCKET 0\.900/.test(rest.program));
  assert.equal(rest.cuts.length + a.cuts.length, made.cuts.length);
  // the first cuts are those of the program in one piece
  assert.deepEqual(a.cuts, made.cuts.slice(0, a.cuts.length));
  // 0.0008 too narrow after the first cut: the cutter takes too little by so much, and the last way is that much wider. Outside 0.0006 too big: narrower
  const h = heads(rest.program);
  same(head(h, /BORE 0\.750/).x1 - head(h, /BORE 0\.750/).x0 + 0.5, 0.7504 + 0.0008, 2e-4, 'the bore');
  same(head(h, /OUTLINE/).x1 - head(h, /OUTLINE/).x0 - 0.5, 4 - 0.0006, 2e-4, 'the outside');
  same(head(h, /POCKET 0\.900/).x1 - head(h, /POCKET 0\.900/).x0 + 0.25, 0.9, 2e-4, 'what was not measured stays as planned');
});
test('a speed typed for a last cut is taken, and measuring the finished part speaks of the size that is asked for', () => {
  const m = make(PART, { over: { 'size drill 0.750': { feed: 7, rpm: 1500 } }, was: made.list.cuts }), c = m.cuts.find((q) => q.key === 'size drill 0.750');
  assert.deepEqual([c.rpm, c.feed], [1500, 7]);
  const rows = measurable(made.list, null);
  same(rows.find((r) => r.what === 'Bore').want, 0.7504, 1e-4, 'the bore');
  assert.equal(rows.filter((r) => r.what === 'Bore').length, 1);
  assert.ok(rows.some((r) => /^Slot 1\.200/.test(r.what)) && !rows.some((r) => /to size/i.test(r.what)), rows.map((r) => r.what).join());
});
test('a measured size that can\'t be right makes no program', () => {
  const r = make(PART, { sized: { 'hole 0.750': [0.72] } });
  assert.equal(r.ok, false);
  assert.equal(r.program, '');
  assert.match(r.errors[0], /0\.7200 in was measured where 0\.7404 in should be/);
});
test('what is measured says how much more or less comes off', () => {
  const hole = [{ side: 'in', size: 0.5, lo: 0, hi: 0.001 }], s = -0.00025, was = 0.00475;
  same(corrected(hole, [0.4905], s, was).s, s, 1e-9, 'as expected');
  same(corrected(hole, [0.4895], s, was).s, s - 0.0005, 1e-9, 'the cutter leaves half a thousandth each side');
  same(corrected([{ side: 'out', size: 2, lo: -0.001, hi: 0 }], [2.0101], -0.00025, 0.00475).s, -0.00025 - 0.0003, 1e-9, 'outside');
  assert.equal(corrected(hole, [0.5004], s, was).done, true);
  assert.match(corrected(hole, [0.5012], s, was).why, /more is gone already/);
  assert.match(corrected(hole, [0.4988], s, was).s === undefined ? corrected(hole, [0.4988], s, was).why : 'cut', /too little|cut/);
  assert.match(corrected([hole[0], { ...hole[0] }], [0.4925, 0.4885], s, was).why, /don't agree/);
  assert.equal(corrected(hole, [null], s, was).off, null);
});
test('without a reamer of its size a hole is bored, and with no cutter for it that is said', () => {
  const a = make(PART, { tools: TOOLS.filter((t) => t.tool !== 21) });
  assert.ok(a.ok, a.errors.join());
  assert.ok(a.cuts.some((c) => /^TO SIZE: BORE 0\.375/.test(c.title)), a.cuts.map((c) => c.title).join(' | '));
  const h = head(heads(a.program), /^TO SIZE: BORE 0\.375/);
  same(h.x1 - h.x0 + 0.25, 0.3753, 2e-4, 'bored with the 1/4');
  const small = { ...PART, tight: [{ what: 'hole', size: 0.25, lo: 0, hi: 0.0005, said: 'H7' }] }, b = make(small, { tools: TOOLS.filter((t) => t.tool > 2) });
  assert.ok(b.ok);
  assert.ok(b.warnings.some((w) => /^Hole 0\.2500 may not come out as asked for: there is no reamer/.test(w)), b.warnings.join());
  const none = make({ ...PART, tight: [{ what: 'slot', size: 0.77, lo: 0, hi: 0.0005, said: '' }] });
  assert.match(none.warnings.join(), /Not held: slot 0\.7700 in/);
});
test('a deep bore that is held is drilled first, like any other, and not spiralled down in full metal for an hour', () => {
  const deep = (i, v) => (i % 3 === 2 ? 4 * v : v), part = { ...PART, volume: 4 * PART.volume, bounds: { min: [-2, -1.5, -3], max: [2, 1.5, 0] }, verts: PART.verts.map((v, i) => deep(i, v)), edges: PART.edges.map((v, i) => deep(i, v)), tight: PART.tight.filter((q) => q.what === 'hole' && q.size === 0.75) };
  const tools = [...TOOLS, { tool: 8, diameter: 0.625, comment: '5/8 end mill' }, { tool: 22, diameter: 0.6563, comment: '[DRILL 118] 21/32 drill' }], r = makeProgram(part, { ...O, tools, block: { min: [-2.1, -1.6, -3], max: [2.1, 1.6, 0.03] }, partial: true });
  const titles = r.cuts.map((c) => c.title), at = (re) => titles.findIndex((t) => re.test(t));
  assert.ok(at(/^PILOT DRILL .* FOR 0\.750/) >= 0 && at(/^PILOT DRILL .* FOR 0\.750/) < at(/^BORE 0\.750/), titles.join(' | '));
  assert.ok(at(/^TO SIZE: BORE 0\.750/) > at(/^BORE 0\.750/), titles.join(' | '));
  assert.ok(r.cuts[at(/^BORE 0\.750/)].tool === 8, 'a stout end mill with room to go round twice');
  // the end mill that somebody chose spirals, as before
  const mine = makeProgram(part, { ...O, tools, block: { min: [-2.1, -1.6, -3], max: [2.1, 1.6, 0.03] }, partial: true, over: { 'drill 0.750': { tool: 7 } } });
  assert.ok(!mine.cuts.some((c) => /^PILOT DRILL .* FOR 0\.750/.test(c.title)));
});
test('a slot as wide as its cutter gets a narrower one', () => {
  const all = [...TOOLS, { tool: 9, diameter: 0.4, comment: '0.4 end mill' }], a = make(PART, { tools: all }), c = a.cuts.find((q) => /^TO SIZE: SLOT/.test(q.title));
  assert.ok(c && c.tool !== 9, a.warnings.join());
});
test('a wide tolerance, or none, changes nothing', () => {
  const plain = { ...PART }; delete plain.tight;
  const a = make(plain), b = make({ ...PART, tight: [{ what: 'all', size: 0, lo: -0.005, hi: 0.005, said: '±0.005' }] });
  assert.equal(a.program, b.program);
  assert.equal(a.sizes, undefined);
  assert.equal(a.list.tight, undefined);
  assert.equal(b.sizes.length > 4 && b.sizes.every((r) => r.how !== 'finish'), true);
  // a general one that is tight holds all of it
  const c = make({ ...plain, tight: [{ what: 'all', size: 0, lo: -0.001, hi: 0.001, said: '±0.001' }] });
  assert.ok(c.cuts.filter((q) => /^TO SIZE/.test(q.title)).length >= 6, c.cuts.map((q) => q.title).join(' | '));
});
test('out of a block that tabs hold, what is inside is to size before the way round it; clamps that are moved leave all in its half', () => {
  const part = { ...PART, holding: [] }, block = { min: [-3, -2.5, -0.75], max: [3, 2.5, 0.05] }, m = make(part, { block }), t = m.cuts.map((c) => c.title), at = (re) => t.findIndex((x) => re.test(x));
  assert.ok(m.ok, m.errors.join());
  assert.ok(at(/^TO SIZE: POCKET/) < at(/^OUTLINE/) && at(/^REAM/) < at(/^OUTLINE/) && at(/^TO SIZE: OUTLINE/) > at(/^FINISH THE OUTLINE/), t.join(' | '));
  const stop = make(part, { block, measure: true }).cuts.map((c) => c.title);
  assert.ok(!stop.some((x) => /^TO SIZE/.test(x)) && stop.some((x) => /^FINISH THE OUTLINE/.test(x)));
  const two = make(part, { block, clamps: { size: [1, 1.5, 0.75], at: null, second: { at: null } } });
  assert.ok(two.ok, two.errors.join());
  assert.ok(two.warnings.some((w) => /clamps are moved halfway/.test(w)));
  assert.ok(two.program.indexOf('(REAM 0.375') > 0 && two.program.indexOf('(REAM 0.375') < two.program.indexOf('(MOVE THE CLAMPS'), 'reamed while the clamps stand where they were when it was drilled');
});
test('several at once are held as well, without a stop', () => {
  const m = make(PART, { block: undefined, copies: { way: 'vises', count: 2, nx: 2, ny: 1, stepX: 9 }, measure: true });
  assert.ok(m.ok, m.errors.join());
  assert.ok(m.program.match(/\(TO SIZE: BORE/g).length === 2 && !m.stop);
  assert.match(m.warnings.join(), /No stop to measure/);
});
test('millimetres, reamers and what the machine can do', () => {
  const t = tightOf({ units: 'mm', tight: [{ what: 'hole', size: 12, lo: 0, hi: 0.018, said: 'H7' }] });
  same(t.list[0].hi, 0.018 / 25.4, 1e-9, 'in inches');
  assert.equal(t.fits.length, 1);
  const f = [{ size: 0.5, lo: 0, hi: 0.0007 }];
  assert.ok(reamsFor(f, { diameter: 0.5 }, 0.5) && !reamsFor(f, { diameter: 0.4995 }, 0.5) && !reamsFor(f, { diameter: 0.5007 }, 0.5));
  assert.equal(machineSays({ lo: -0.001, hi: 0.001 }, { repeat: 0.0002, lost: [0.0003, 0.0001] }), '');
  assert.match(machineSays({ lo: 0, hi: 0.0006 }, { repeat: 0.0002, lost: [0.001] }), /luck/);
  assert.ok(SPLIT < 0.0025);
});

test('two sizes near each other: each gets what is said of the nearest, and of two lines for one size the last', () => {
  const plan = (sizes) => ({ holes: [{ levels: sizes.map((d) => ({ type: 'cyl', r: d / 2 })) }], cuts: sizes.map((d) => ({ kind: 'bore', d, key: `bore ${d}`, title: `BORE ${d}`, tool: { diameter: 0.5 }, at: [{ x: d, y: 0, z: -1 }] })) }), row = (size, lo, hi) => ({ what: 'hole', size, lo, hi, said: 'x' });
  const list = [row(1.574, -5e-4, 5e-4), row(1.5745, -4e-4, 4e-4)], of = (rows) => askedOf(plan([1.574, 1.5745]), { all: null, list: rows }).features.map((f) => f.sizes[0].hi);
  assert.deepEqual([of(list), of([...list].reverse())], [[5e-4, 4e-4], [5e-4, 4e-4]]);
  assert.deepEqual(askedOf(plan([1.574]), { all: null, list: [row(1.574, 0, 1e-3), row(1.574, -1e-3, 0)] }).features[0].sizes[0].hi, 0);
  // (typed from the list with its four decimals, it still is the same one)
  assert.deepEqual(askedOf(plan([1.574803]), { all: null, list: [row(1.574803, 0, 1e-3), row(1.5748, -1e-3, 0)] }).features[0].sizes[0].hi, 0);
  // and a reamer goes by the nearest, too
  const fits = [row(0.2498, -2.5e-4, 2.5e-4), row(0.25, 0, 5e-4)];
  assert.deepEqual([reamsFor(fits, { diameter: 0.2496 }, 0.2498), reamsFor(fits, { diameter: 0.2496 }, 0.25)], [true, false]);
});
test('a bore with a keyway is milled as one opening and then bored to its size: no reamer goes where all is open already', () => {
  // (the fixture's 1.5 bore, made as small as a 5/8 one)
  const part = structuredClone(FIXTURE('part_key_seats').bore), k = 0.625 / 1.5, less = (l) => l.map((v) => v * k);
  Object.assign(part, { verts: less(part.verts), edges: less(part.edges), bounds: { min: less(part.bounds.min), max: less(part.bounds.max) }, tight: [{ what: 'hole', size: 0.625, lo: 0, hi: 0.0007, said: 'H7' }] });
  for (const f of part.faces) if (f.radius) { f.radius *= k; f.axis = f.axis.map((v, i) => (i < 3 ? v * k : v)); }
  const tools = [...TOOLS, ...[[71, 0.6094, '[DRILL 118] 39/64 drill'], [72, 0.625, '5/8 reamer']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }))];
  const m = makeProgram(part, { ...O, tools, block: { min: [-0.95, -0.95, -0.8], max: [0.95, 0.95, 0.05] } }), t = m.cuts.map((c) => c.title);
  assert.ok(m.ok, m.errors.join());
  assert.ok(t.some((x) => /^WINDOW/.test(x)) && t.some((x) => /^TO SIZE: BORE 0\.625/.test(x)), t.join(' | '));
  assert.ok(!t.some((x) => /^REAM/.test(x)), t.join(' | '));
});

test('with narrow slots near each other in one side, that side has its tight size all along: the thin cutter for the slots comes after the last cut', () => {
  // (3 x 2 x 0.5 with five slots 0.2 wide, 0.4 apart. The thin cutter goes from one to the next along the wall: before the last cut it took there what was left for that, 0.0012 too much on 2.0025)
  const table = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3] })), wide = new Map(table.map((q) => [q.tool, q.diameter]));
  const slots = { ...FIXTURE('part_slots_beside'), tight: [{ what: 'outside', size: 2, lo: 0.002, hi: 0.003, said: '+0.002 +0.003' }] }, o = { tools: table, material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 }, block: { min: [-1.6, -1.1, -0.75], max: [1.6, 1.1, 0.03] } };
  /** how far it is over the part in Y at these places when the programs are done */
  const sizes = (...programs) => {
    const at = [-1.2, -0.69, -0.6, -0.51, -0.29, -0.2, -0.11, 0.11, 0.2, 0.29, 0.51, 0.6, 0.69, 1.2], back = at.map(() => 9), front = at.map(() => 9);
    for (const program of programs) {
      const rows = program.split('\n');
      let line = 0, R = 0;
      for (const q of readNgc(program)) {
        for (; line < q.line; line++) { const t = /\bT(\d+) M6/.exec(rows[line] || ''); if (t) R = wide.get(+t[1]) / 2; }
        if (q.type !== 'feed' || q.start[2] > -0.49 || q.end[2] > -0.49 || Math.abs(q.start[1] - q.end[1]) > 1e-6) continue;
        at.forEach((x, i) => { if (x < Math.min(q.start[0], q.end[0]) || x > Math.max(q.start[0], q.end[0])) return; const y = Math.abs(q.start[1]) - R; if (y > 0.9) (q.start[1] > 0 ? back : front)[i] = Math.min((q.start[1] > 0 ? back : front)[i], y); });
      }
    }
    return at.map((_x, i) => back[i] + front[i]);
  };
  for (const few of [false, undefined]) {
    const r = make(slots, { ...o, few }), t = r.cuts.map((c) => c.title), last = t.findIndex((x) => /^TO SIZE: OUTLINE/.test(x));
    assert.ok(r.ok, r.errors.join());
    assert.ok(last > 0 && t.findIndex((x) => /ONLY NARROW PLACES$/.test(x)) > last, t.join(' | '));
    for (const v of sizes(r.program)) same(v, 2.0025, 2.5e-4, 'to size');
  }
  const stop = make(slots, { ...o, measure: true }), stands = sizes(stop.program), rest = make(slots, { ...o, sized: { outside: [null, stands[0]] } });
  assert.ok(stop.stop && rest.ok, [...stop.errors, ...rest.errors].join());
  for (const v of stands) same(v, 2.0125, 2.5e-4, 'at the stop');
  for (const v of sizes(stop.program, rest.program)) same(v, 2.0025, 2.5e-4, 'after it');
  assert.ok(!stop.cuts.some((c) => /NARROW/.test(c.title)) && rest.cuts.some((c) => /NARROW/.test(c.title)));
});
