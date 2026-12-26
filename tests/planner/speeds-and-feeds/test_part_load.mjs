// The programs hold what a machinist would look for: no cutter takes more than it stands, no tap goes where there is no hole (node --test).
// for-developers/check_load.mjs does the looking, from the G-code alone; here it is seen first that it sees what is wrong, and then what the planner makes.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkLoad, checkPart, modules, wordsOf } from '../../../for-developers/check_load.mjs';
import { cutAll, ofWhole } from '../../../for-developers/check_sides.mjs';
import { easeCuts, layered } from '../../../planner/speeds-and-feeds/part_load.js';

const m = await modules(new URL('../../..', import.meta.url).href);
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const part = (name) => ({ notes: [], edges: [], holding: [], threads: [], reams: [], engravings: [], ...JSON.parse(fs.readFileSync(fileNamed(`part_${name}.json`), 'utf8')) });
const FINS = part('fins'), SHOP = { tools: TOOLS, material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 } };
const said = (r) => r.finds.map(wordsOf).join('\n'), kinds = (r) => [...new Set(r.finds.map((f) => f.kind))].sort().join(' ');
/** a program by hand in a solid block of 3 x 2.5 x 1 */
const byHand = (program, material = 'aluminum') => checkLoad(m, FINS, { block: { min: [0, 0, -1], max: [3, 2.5, 0] }, programs: [{ ok: true, side: 'Top', face: '+Z', program }] }, TOOLS, { ...SHOP, material });
const tool = (words) => { const t = TOOLS.find((q) => words.test(q.comment)); assert.ok(t, `${words}`); return t.tool; };
const MILL = tool(/^(carbide )?1\/2 end mill/i), DRILL = tool(/#7 drill/i), TAP = tool(/^1\/4-20 tap/i);

test('it sees a slot ploughed through solid metal, and none where that is done in layers', () => {
  const slot = (z, f) => `G0 X-0.4 Y1.2\nG0 Z${z + 0.02}\nG1 Z${z} F20\nG1 X3.4 F${f}\nG0 Z0.1\nG0 X-0.4 Y1.2\n`;
  const bad = byHand(`T${MILL} M6\nS3750 M3\nG0 Z0.1\n(SLOT: 1)\n${slot(-0.75, 45)}`, 'steel');
  assert.equal(kinds(bad), 'deep heavy', said(bad));
  assert.ok(bad.finds[0].bad > 5);
  const good = byHand(`T${MILL} M6\nS1200 M3\nG0 Z0.1\n(SLOT: 1)\n${[1, 2, 3, 4, 5, 6].map((n) => slot(-0.125 * n, 6)).join('')}`, 'steel');
  assert.equal(kinds(good), '', said(good));
});

test('a last lap that goes on below the block is cut in layers from where its metal begins, not from as far over the end of the cut', () => {
  // the metal stands from -0.05 down to the bottom of the block at -0.08, and the lap goes to -0.1: three layers of 0.01
  const lap = [{ g: 0, x: 0, y: 0 }, { g: 0, z: 0.1 }, { g: 1, z: -0.1, f: 'down' }, { g: 1, x: 1, y: 0, f: 'slot' }], downs = (bottom) => layered(lap, [{ from: 3, to: 3, z: -0.1, x: 0, y: 0, down: 0.03, n: 3 }], { x: 0, y: 0 }, 0.1, bottom).filter((m) => m.g && m.z !== undefined).map((m) => +m.z.toFixed(4));
  assert.deepEqual(downs(-0.08), [-0.06, -0.07, -0.1]);
  assert.deepEqual(downs(-0.2), [-0.08, -0.09, -0.1], 'with metal under it');
});

test('a thin cutter in a big block is weighed with squares fine enough for it: a light slice along a wall is none too much, one four times as wide is', () => {
  // a slot is cut with it in layers, and then one of its walls is moved over by `wide`, all of its depth at once. (Straight into that wall slowly, over its whole width; and it ends just before the slot does: into the
  // round end of it it would take 3.3 for a moment, reckoned by hand)
  const thin = tool(/^(carbide )?1\/16 end mill/i), at = (y, z, f) => `G0 X1 Y${y}\nG1 Z${z} F2\nG1 X1.6 F${f}\nG0 Z0.1\n`, slot = Array.from({ length: 10 }, (_v, n) => at(1, -0.0115 * (n + 1), 2)).join('');
  const look = (wide) => byHand(`T${thin} M6\nS3750 M3\nG0 Z0.1\n(SLOT: 1)\n${slot}(WALLS: 1)\nG0 X1 Y1\nG1 Z-0.115 F5\nG1 Y${1 + wide} F0.4\nG1 X1.58 F2.6\nG0 Z0.1\n`, 'steel').finds.filter((f) => f.kind === 'heavy' && f.title === 'WALLS');
  assert.deepEqual(look(0.007).map(wordsOf), []);
  const bad = look(0.03);
  assert.ok(bad.length === 1 && bad[0].bad > 2.5, bad.map(wordsOf).join());
});

// What a 1/4 cutter takes that goes straight at a flat wall and 0.012 into it, as in the corners between the teeth of a gear, reckoned by hand: a sliver 2 * sqrt(2 * 0.125 * 0.012) = 0.11 long and 0.012 thick, two
// thirds of that: 0.00088 sq in, all of it within 0.012 of its way. Over 0.15 of its diameter, which is what counts for the check, that is as wide a slice as 0.0234
const DIG = 0.012, SLIVER = 2 / 3 * DIG * 2 * Math.sqrt(2 * 0.125 * DIG), QUARTER = TOOLS.find((t) => /^(carbide )?1\/4 end mill/i.test(t.comment)), DOWN = 0.345;
const digs = (feed) => { const u = m.speedsOf(m.MATERIALS.steel, 'mill', 0.25, QUARTER, 3750, m.cleanSpindle(SHOP.spindle), DOWN); return SLIVER / 0.0375 * DOWN * feed / (3750 * ((QUARTER.profile || {}).flutes || 2)) / (m.MATERIALS.steel.deep * 0.25 * 0.25 * 0.6 * u.tooth); };

test('a cutter that goes straight at the metal for a few bites is weighed for what it takes there, not for how the squares lie', () => {
  // (with squares as big as the check has them for a gear of 5 or 7 inches: these found nothing where it is 2.3, and half as much again in a gear where it is 1.35)
  const at = (feed, cell) => checkLoad(m, FINS, { block: { min: [0, 0, -0.5], max: [3, 2.5, 0] }, programs: [{ ok: true, side: 'Top', face: '+Z', program: `T${QUARTER.tool} M6\nS3750 M3\nG0 Z0.1\n(WALLS: 1)\n${Array.from({ length: 22 }, (_v, n) => `G0 X${(0.15 + 0.1237 * n).toFixed(4)} Y-0.2\nG0 Z-${DOWN}\nG1 Y${(DIG - 0.125).toFixed(4)} F${feed}\nG1 Y-0.2\nG0 Z0.1\n`).join('')}` }] }, TOOLS, { ...SHOP, material: 'steel', cell }).finds.filter((f) => f.kind === 'heavy');
  const one = digs(1);
  for (const cell of [0.0105, 0.0125]) {
    assert.deepEqual(at(1.35 / one, cell).map(wordsOf), [], 'as much as in the gear');
    const bad = at(2.3 / one, cell);
    assert.ok(bad.length === 1 && bad[0].bad > 2.1 && bad[0].bad < 2.6, bad.map(wordsOf).join() || 'too much, and not seen');
  }
});

test('on a way of very short moves, as along the teeth of a gear, all that the cutter takes counts, and a second lap of the same way finds nothing', () => {
  // A hole is made wider by 0.02 all round, from a way of 0.01 round its middle to one of 0.03: the rim goes 0.155 / 0.03 as far as the middle. By hand: 0.02 * (0.155 - 0.01) / 0.03 = 0.0967 square inches on each inch of way
  // and inch of depth. Every step used to take a hair in front of itself that was not counted: on moves of 0.002 a sixth of all
  const share = 0.02 * 0.145 / 0.03 / (SLIVER / 0.0375), N = 94, on = (r, n) => `X${(1.5 + r * Math.cos(n * 2 * Math.PI / N)).toFixed(5)} Y${(1.25 + r * Math.sin(n * 2 * Math.PI / N)).toFixed(5)}`;
  const lap = (r, feed, round) => (round ? `G3 ${on(r, N / 2)} I-${r} J0 F${feed}\nG3 ${on(r, 0)} I${r} J0\n` : Array.from({ length: N }, (_v, n) => `G1 ${on(r, n + 1)} F${feed}\n`).join(''));
  for (const round of [false, true]) for (const laps of [1, 3]) for (const [load, cell] of [[1.55, 0.0105], [2, 0.0105], [2, 0.0125], [2, 0.005]]) {
    const feed = (load / digs(1) / share).toFixed(3), program = `T${QUARTER.tool} M6\nS3750 M3\nG0 Z0.1\n(POCKET: 1)\nG0 ${on(0.01, 0)}\nG1 Z-${DOWN} F1\n${lap(0.01, 1, round)}(WALLS: 1)\nG1 ${on(0.03, 0)} F${(feed / 4).toFixed(3)}\n${lap(0.03, feed, round).repeat(laps)}G0 Z0.1\n`;
    const r = checkLoad(m, FINS, { block: { min: [0, 0, -0.5], max: [3, 2.5, 0] }, programs: [{ ok: true, side: 'Top', face: '+Z', program }] }, TOOLS, { ...SHOP, material: 'steel', cell }), bad = r.finds.filter((f) => f.kind === 'heavy' && f.title === 'WALLS');
    if (load < 1.7) assert.deepEqual(bad.map(wordsOf), []); else assert.ok(bad.length === 1 && Math.abs(bad[0].bad - load) < 0.08 * load, `${load}, in squares of ${cell}, ${round ? 'round' : 'short'} moves, ${laps} laps: ${bad.map(wordsOf).join() || 'too much, and not seen'}`);
  }
});

test('where a cutter goes straight at the metal it is slowed down for those few bites, and not along a wall where it takes as much all the way', () => {
  const feed = 0.9 / digs(1), z = -DOWN, now = { min: [0, 0, -0.5], max: [3, 2, 0] };
  const eased = (moves, look = () => {}) => {
    const path = [{ g: 0, x: 1, y: -0.2 }, { g: 0, z }, ...moves, { g: 0, z: 0.1 }], plan = { cuts: [{ use: 'mill', kind: 'edge', key: 'a', tool: QUARTER, rpm: 3750, feed, at: [{ x: 1, y: -0.2, z, path }] }], now, clear: 0.1, errors: [] };
    easeCuts(plan, { mat: m.MATERIALS.steel, limit: 3750, spindle: m.cleanSpindle(SHOP.spindle), standing: null });
    look(plan.cuts[0].at[0].path);
    return Math.min(...plan.cuts[0].at[0].path.filter((q) => q.g).map((q) => q.s ?? 1));
  };
  const at = eased([{ g: 1, y: DIG - 0.125, f: 'cut' }, { g: 1, y: -0.2, f: 'cut' }]);
  assert.ok(at < 0.9 && at > 0.5, `${at}`);
  assert.equal(eased([{ g: 1, x: -0.2, f: 'cut' }, { g: 1, y: SLIVER / 0.0375 - 0.125, f: 'cut' }, { g: 1, x: 3.2, f: 'cut' }]), 1);
  // (nor is a way cut in layers for its corners: into each of six of them only a moment over its whole width, which is slowed down)
  const nose = 0.085, comb = Array.from({ length: 6 }, (_v, n) => [{ g: 1, x: 1.2 + 0.3 * n, f: 'cut' }, { g: 1, y: nose - 0.125, f: 'cut' }, { g: 1, y: -0.2, f: 'cut' }]).flat();
  let downs = 0;
  eased(comb, (path) => { downs = path.filter((q) => q.g && q.f === 'down').length; });
  assert.equal(downs, 0, 'one depth');
  // (and each place counts by itself: six short slots, 0.3 apart, on one way are no longer slot than one of them, and six ways would not be cut in layers for them either. A long one is)
  const into = (deep, n) => { eased(Array.from({ length: n }, (_v, k) => [{ g: 1, x: 1.2 + 0.3 * k, f: 'cut' }, { g: 1, y: deep - 0.125, f: 'cut' }, { g: 1, y: -0.2, f: 'cut' }]).flat(), (path) => { downs = path.filter((q) => q.g && q.f === 'down').length; }); return downs; };
  assert.equal(into(0.105, 1), 0);
  assert.equal(into(0.105, 6), 0);
  assert.ok(into(0.25, 1) > 0, 'a slot');
});

test('it sees a tap that goes deeper than its hole, or without one, and what is cut twice', () => {
  const head = (t, s) => `T${t} M6\nS${s} M3\nG0 Z0.1\nG0 X0.5 Y0.5\n`, drill = (z) => `${head(DRILL, 3000)}(DRILL 0.201: 1)\nG1 Z${z} F12\nG0 Z0.1\n`, tap = `${head(TAP, 300)}(TAP 1/4-20: 1)\nG1 Z-0.6 F15\nG1 Z0.1\n`;
  assert.equal(kinds(byHand(tap)), 'solid', 'no hole');
  assert.equal(kinds(byHand(drill(-0.6) + tap)), 'solid', 'not deep enough');
  assert.equal(kinds(byHand(drill(-0.75) + tap)), '');
  assert.equal(kinds(byHand(drill(-0.75) + drill(-0.75).replace('0.201', '0.201 AGAIN'))), 'nothing');
});

test('it sees a reamer without a hole, a drill that is fed too fast, a neck in full metal and a rapid move through metal', () => {
  const ream = TOOLS.find((t) => m.toolUse(t) === 'ream'), tee = TOOLS.find((t) => m.toolUse(t) === 'undercut' && m.headOf(t)), mill = `T${MILL} M6\nS3750 M3\nG0 Z0.1\n(SLOT: 1)\n`;
  if (ream) assert.match(kinds(byHand(`T${ream.tool} M6\nS500 M3\nG0 Z0.1\nG0 X1 Y1\n(REAM: 1)\nG1 Z-0.4 F4\nG0 Z0.1\n`)), /solid/);
  assert.equal(kinds(byHand(`T${DRILL} M6\nS3000 M3\nG0 Z0.1\nG0 X1 Y1\n(DRILL 0.201: 1)\nG1 Z-0.5 F60\nG0 Z0.1\n`)), 'heavy');
  if (tee) assert.match(kinds(byHand(`T${tee.tool} M6\nS500 M3\nG0 Z0.1\nG0 X-1.5 Y1.2\n(T-SLOT: 1)\nG1 Z-0.7 F20\nG1 X1.5 F1\n`)), /neck/);
  assert.match(kinds(byHand(`${mill}G0 X-0.4 Y1.2\nG0 Z-0.1\nG0 X3.4\nG0 Z0.1\n`)), /rapid/);
  assert.ok(ream || tee);
});

test('a plate that is turned over gets its last cut round the outside from both sides, down to where the first holding has made it', () => {
  // (what the last cut takes is ten thousandths wide: no thicker than a sliver on the map that says what is cut in the air)
  for (const under of [0.05, 0.2]) {
    const r = checkPart(m, FINS, { ...SHOP, block: { min: [-0.25, -0.25, -0.75 - under], max: [3.25, 2.75, 0.05] } }), of = (n, words) => r.cuts.filter((c) => c.holding === n && words.test(c.title));
    assert.ok(!r.error && of(2, /^OUTLINE/).length === 1, r.error);
    for (const n of [1, 2]) assert.ok(of(n, /^FINISH THE OUTLINE/).length === 1 && of(n, /^FINISH THE OUTLINE/)[0].metal > 0.001, `holding ${n}, ${under} under it`);
    assert.deepEqual(r.finds.map(wordsOf), []);
  }
});

test('a thread right through a part with more block under it: the hole is drilled deeper than its tap goes, and stays in the block', () => {
  // (the holes in the middle slot are a 1/4-20 thread's)
  const hole = m.findHoles(FINS, FINS.setups[0]), at = (hole.holes || hole).map((h) => [h.x, h.y, h.levels[h.levels.length - 1].top]);
  assert.ok(at.length);
  const zero = m.setupFrame(FINS.setups[0], FINS.bounds).zero, threads = at.map((p) => ({ thread: '1/4-20', name: '1/4-20', kind: 'un', major: 0.25, pitch: 0.05, drill: 0.201, at: p.map((v, i) => v + zero[i]), face: '+Z', depth: null, drill_depth: null, method: 'machine_tap' })), size = [3, 2.5, 0.75];
  for (const under of [0, 0.12, 0.3]) {
    const r = checkPart(m, { ...FINS, threads }, { ...SHOP, block: { min: [-0.1, -0.1, -size[2] - under], max: [3.1, 2.6, 0.05] } });
    assert.ok(!r.error && r.cuts.some((c) => c.use === 'tap'), r.error);
    assert.deepEqual(r.finds.filter((f) => ['solid', 'narrow', 'wide', 'deep', 'heavy'].includes(f.kind)).map(wordsOf), [], `${under} under it`);
  }
});

test('a slot hardly wider than its cutter goes down in layers, however much quicker light cuts would be beside it', () => {
  const r = checkPart(m, FINS, { ...SHOP, material: 'steel' });
  assert.deepEqual(r.finds.filter((f) => ['deep', 'heavy', 'packs', 'plunge'].includes(f.kind)).map(wordsOf), []);
});

const json = (f) => JSON.parse(fs.readFileSync(fileNamed(`${f}.json`), 'utf8')), MORE = { ...json('load_parts'), ...json('part_sides') };
const made = (name, more = {}) => checkPart(m, m.freshPart(MORE[name].part), { ...SHOP, ...MORE[name].options, ...more });
/** the cuts of a holding by their names, and whether all of the program cut in a model is the part, with no rapid through metal */
const titles = (r, n) => r.cuts.filter((c) => c.holding === n && c.minutes > 0.001).map((c) => c.title);
const whole = (name, r) => { const p = m.freshPart(MORE[name].part), { part: at, all } = ofWhole(p, r.made); return cutAll(m, at, all, TOOLS, { cell: 0.025 }); };

test('a slot of 0.530 with a 1/2 end mill, and a tap into metal that a slot from another side takes later: nothing is too much, and there is a hole for the tap', () => {
  for (const material of ['aluminum', 'steel']) {
    const r = made('narrow_slot', { material });
    assert.ok(!r.error, r.error);
    assert.deepEqual(r.finds.filter((f) => f.kind !== 'air').map(wordsOf), [], material);
    if (material === 'aluminum') assert.equal(whole('narrow_slot', r).rapid, 0);
  }
  const tapped = made('under_and_front');
  assert.ok(tapped.cuts.some((c) => c.use === 'tap'));
  assert.deepEqual(tapped.finds.filter((f) => f.kind !== 'air').map(wordsOf), []);
});

test('holes through a foot beside a high wall are drilled from underneath, once, and nothing goes along the open side of the room in the air', () => {
  const r = made('foot_holes');
  assert.ok(!titles(r, 1).some((t) => /DRILL|SPOT/.test(t)) && titles(r, 2).some((t) => /^DRILL/.test(t)), `${titles(r, 1)} | ${titles(r, 2)}`);
  assert.deepEqual([r.made.check.done, r.finds.map(wordsOf)], [true, []]);
});

test('soft jaws take a round hub as deep as it goes on, not only the usual quarter of the height', () => {
  const r = made('hub_plate'), last = r.made.holdings[r.made.holdings.length - 1];
  assert.deepEqual([last.how.kind, r.made.check.done], ['soft', true]);
  assert.ok(last.how.cut >= 0.375 && last.how.cut < 0.42, `${last.how.cut}`);
});

test('what is left out of a path: the way along an open side, never the way back along the other wall of a slot hardly wider than its cutter', () => {
  // a slot 0.25 wide in X, open at both ends, cleared to 0.004 of its walls by a cutter of 0.236; then there along one wall, back along the other, and once more out over the cleared floor in front of it
  const R = 0.236 / 2, mill = TOOLS.find((t) => t.tool === 145), top = 0, z = -0.25, line = (y, z1 = z) => [{ g: 0, x: -0.3, y }, { g: 0, z: 0.1 }, { g: 1, z: z1, f: 'down' }, { g: 1, x: 3.3, f: 'cut' }];
  const of = { open: { x0: true, x1: true }, walls: [{ x0: 0, y0: 1, x1: 3, y1: 1 }, { x0: 3, y0: 1.25, x1: 0, y1: 1.25 }] }, own = { use: 'mill', tool: mill, rpm: 3750, feed: 30, key: 'a', of };
  const floor = Array.from({ length: 6 }, (_v, i) => line(0.2 + i * 0.1)).flat(), way = [{ g: 0, x: -0.3, y: 1 + R }, { g: 0, z: 0.1 }, { g: 1, z, f: 'down' }, { g: 1, x: 3.3, f: 'wall' }, { g: 1, y: 1.25 - R, f: 'wall' }, { g: 1, x: 2, f: 'wall' }, { g: 1, x: -0.3, f: 'wall' }, { g: 0, z: 0.1 }, { g: 0, x: -0.3, y: 0.45 }, { g: 1, z, f: 'down' }, { g: 1, x: 3.3, f: 'wall' }];
  const at = (path) => [{ x: -0.3, y: path[0].y, z, path }], cuts = [{ ...own, kind: 'pocket', at: at([...floor, ...line(1.125)]) }, { ...own, key: 'b', kind: 'walls', at: at(way) }];
  const plan = { cuts, now: { min: [0, 0, -0.75], max: [3, 2, top] }, clear: 0.1, errors: [] };
  easeCuts(plan, { mat: m.MATERIALS.aluminum, limit: 3750, spindle: m.cleanSpindle(SHOP.spindle), standing: null });
  const ys = [];
  let y = null, low = 0;
  for (const q of plan.cuts[1].at[0].path) { y = q.y ?? y; low = q.z ?? low; if (q.g && q.x !== undefined && low < -0.2) ys.push(+y.toFixed(3)); }
  assert.equal(ys.length, 3, `${ys}`);
  assert.deepEqual([...new Set(ys)], [+(1 + R).toFixed(3), +(1.25 - R).toFixed(3)]);
});

test('what clears an open pocket in a later holding leaves out where the block is gone already, and all of it where nothing is found', () => {
  // (a coupling that lies on its side: what the first holding has cut away round it was gone over once more, layer by layer)
  const min = [0, 0, -0.75], max = [3, 2, 0], w = 300, h = 200, mill = TOOLS.find((t) => t.tool === MILL), z = -0.3, of = { open: { y1: true }, walls: [{ x0: 0, y0: 0, x1: 3, y1: 0 }] };
  const planned = (gone, ys) => {
    const path = [{ g: 0, x: -0.4, y: ys[0] }, { g: 0, z: 0.05 }, { g: 1, z, f: 'down' }, ...ys.flatMap((y, i) => [{ g: 1, x: i % 2 ? 3.4 : -0.4, y, f: 'cut' }, { g: 1, x: i % 2 ? -0.4 : 3.4, f: 'cut' }]), { g: 0, z: 0.1 }];
    const plan = { cuts: [{ use: 'mill', kind: 'pocket', key: 'a', tool: mill, rpm: 3750, feed: 20, of, at: [{ x: -0.4, y: ys[0], z, path }] }], now: { min, max }, clear: 0.1, errors: [] };
    const heights = new Float32Array(w * h).fill(0);
    for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) if ((j + 0.5) / h * 2 > gone) heights[j * w + i] = min[2];
    easeCuts(plan, { mat: m.MATERIALS.aluminum, limit: 3750, spindle: m.cleanSpindle(SHOP.spindle), standing: () => ({ w, h, z: heights, up: new Float32Array(w * h).fill(-1e9), lo: min, span: [3, 2, 0.75] }) });
    let y = null, low = 1;
    return plan.cuts.map((c) => { const out = new Set(); for (const q of c.at[0].path) { y = q.y ?? y; low = q.z ?? low; if (q.g && q.x !== undefined && low < -0.2) out.add(y); } return [...out].sort(); });
  };
  assert.deepEqual(planned(1, [0.3, 0.6, 0.9, 1.4, 1.7]), [[0.3, 0.6, 0.9]]);
  assert.deepEqual(planned(1, [1.4, 1.7]), []);
  assert.deepEqual(planned(3, [0.3, 0.9, 1.4]), [[0.3, 0.9, 1.4]]);
});

test('a rapid move at depth from one place to the next goes over what still stands between them, and down there at feed', () => {
  // two short slots, 0.6 apart, and the cutter goes from one to the other on their floor
  const mill = TOOLS.find((t) => t.tool === MILL), z = -0.1, path = [{ g: 0, x: 0.5, y: 1 }, { g: 0, z: 0.1 }, { g: 1, z, f: 'down' }, { g: 1, x: 0.8, y: 1, f: 'slot' }, { g: 0, x: 2, y: 1 }, { g: 1, x: 2.3, y: 1, f: 'slot' }, { g: 0, z: 0.1 }];
  const plan = { cuts: [{ use: 'mill', kind: 'pocket', key: 'a', tool: mill, rpm: 3750, feed: 20, of: {}, at: [{ x: 0.5, y: 1, z, path }] }], now: { min: [0, 0, -0.75], max: [3, 2, 0] }, clear: 0.1, errors: [] };
  easeCuts(plan, { mat: m.MATERIALS.aluminum, limit: 3750, spindle: m.cleanSpindle(SHOP.spindle), standing: null });
  let [x, low] = [0.5, 0.1];
  const downs = [];
  for (const q of plan.cuts[0].at[0].path) {
    assert.ok(q.g || low > 0 || q.x === undefined || q.x === x, JSON.stringify(q));          // (never along at rapid down there)
    if (q.z !== undefined && q.z < 0) { assert.ok(q.g, JSON.stringify(q)); downs.push(+(q.x ?? x).toFixed(2)); }
    x = q.x ?? x; low = q.z ?? low;
  }
  assert.deepEqual([...new Set(downs)], [0.5, 2]);
});

test('what was left out as another holding has cut there: the next cutter goes down there at feed', () => {
  // the first holding has cut all but the left third of the block; a wide cutter would go over all of it again, a thin one comes after it
  const min = [0, 0, -0.5], max = [3, 2, 0], w = 300, h = 200, z = -0.52, wide = TOOLS.find((t) => t.tool === MILL), thin = tool(/^(carbide )?1\/4 end mill/i), heights = Float32Array.from({ length: w * h }, (_v, q) => (q % w < 100 ? 0 : min[2] - 0.1));
  const lap = (r) => [{ g: 0, x: 1.4 + r, y: -0.4 }, { g: 0, z: 0.1 }, { g: 1, z, f: 'down' }, { g: 1, y: 2.4, f: 'cut' }, { g: 0, z: 0.1 }], at = (path) => [{ x: path[0].x, y: path[0].y, z, path }];
  const plan = { cuts: [{ use: 'mill', kind: 'outline', key: 'outline', tool: wide, rpm: 3750, feed: 20, at: at(lap(0)) }, { use: 'mill', kind: 'trim', key: 'outline rest 1', tool: TOOLS.find((t) => t.tool === thin), rpm: 3750, feed: 20, at: at([{ g: 0, x: 1.3, y: 1 }, { g: 0, z: -0.5 }, { g: 1, z, f: 'cut' }, { g: 1, x: 0.9, f: 'cut' }, { g: 0, z: 0.1 }]) },
    { use: 'mill', kind: 'edge', key: 'edge', tool: TOOLS.find((t) => t.tool === thin), rpm: 3750, feed: 20, at: at([{ g: 0, x: 0.8, y: -0.4 }, { g: 0, z: 0.1 }, { g: 1, z, f: 'down' }, { g: 1, y: 2.4, f: 'wall' }, { g: 0, z: 0.1 }]) }], now: { min, max }, clear: 0.1, errors: [] };
  easeCuts(plan, { mat: m.MATERIALS.aluminum, limit: 3750, spindle: m.cleanSpindle(SHOP.spindle), standing: () => ({ w, h, z: heights, up: new Float32Array(w * h).fill(-1e9), lo: min, span: [3, 2, 0.5] }) });
  const rest = plan.cuts.find((c) => c.key === 'outline rest 1');
  assert.ok(!plan.cuts.some((c) => c.key === 'outline' && c.at[0].path.some((q) => q.g && q.y === 2.4)), 'the lap in the air is left out');
  // (at rapid no lower than it has been there at feed before)
  let been = 0;
  for (const q of rest.at[0].path) if (q.z !== undefined) { assert.ok(q.g || q.z > been, JSON.stringify([q, been])); if (q.g) been = Math.min(been, q.z); }
  assert.ok(been < -0.51);
});
