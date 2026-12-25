// Faster where there is nothing to cut, and where a tooth hardly bites (planner/speeds-and-feeds/part_quicken.js). Run: node --test tests/planner/speeds-and-feeds/test_part_quicken.mjs
// What it may not do is looked for from the written program: for-developers/check_ribs.mjs finds the feeds that are only for the air, and cuts it in a map of its own.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { modules, movesOf } from '../../../for-developers/check_load.mjs';
import { ribsIn, fasterThan } from '../../../for-developers/check_ribs.mjs';
import { easeCuts } from '../../../planner/speeds-and-feeds/part_load.js';
import { quickenCuts } from '../../../planner/speeds-and-feeds/part_quicken.js';
import { timesOf } from '../../../planner/other-ways/part_fewer.js';
import { minutesOf } from '../../../planner/pockets/part_adaptive.js';

const m = await modules(new URL('../../..', import.meta.url).href);
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const SHOP = { tools: TOOLS, material: 'steel', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 100, accel: 10, change: 2 } };
const HALF = TOOLS.find((t) => m.toolUse(t) === 'mill' && Math.abs(t.diameter - 0.5) < 1e-6), HOW = { mat: m.MATERIALS.steel, limit: 3750, spindle: m.cleanSpindle(SHOP.spindle), machine: SHOP.machine, standing: null, finished: 0, out: 'ngc' };

/** a 1/2 in cutter in a block of 4 x 3 x 1, by hand: ways along X at these places in Y, 0.25 deep, each from outside to outside, or [y, to which x]: a pocket, then another cut. -> the plan, quickened */
function byHand(ys, { kind = 'outline', feed = 10, z = -0.25, more = {}, after = true, through = true } = {}) {
  const of = { through, walls: [] }, own = { use: 'mill', tool: HALF, rpm: 1000, feed, plan: [1000, feed], of }, way = (q) => { const [y, x] = [q].flat(); return [{ g: 0, x: -0.4, y }, { g: 0, z: 0.1 }, { g: 1, z, f: 'down' }, { g: 1, x: x ?? 4.4, f: 'cut' }, { g: 0, z: 0.1 }]; };
  const cuts = ys.map((list, i) => ({ ...own, kind: i ? kind : 'pocket', key: `k${i}`, at: [{ x: -0.4, y: [list[0]].flat()[0], z, path: list.flatMap(way) }], ...(i ? more : {}) }));
  if (after) cuts.push(...['walls', 'edge'].map((kind) => ({ ...own, kind, key: kind, at: [{ x: -0.4, y: 3.2, z, path: way(3.2) }] })));
  const plan = { cuts, now: { min: [0, 0, -1], max: [4, 3, 0] }, clear: 0.1, errors: [] };
  easeCuts(plan, HOW);
  const won = quickenCuts(plan, HOW);
  return { plan, won };
}
/** the feeds along a cut's way, as [from x, to x, inches a minute] */
function feedsOf(c) { const out = []; let x = c.at[0].x; for (const q of c.at[0].path) { if (q.g && q.x !== undefined) out.push([+x.toFixed(3), +q.x.toFixed(3), c.feed * (q.s || 1)]); x = q.x ?? x; } return out; }

test('over a floor that is cut it goes fast, and is back at its feed before the metal comes', () => {
  // (the third way goes over the first two, which leave a wall from X 2.5 on: they end there)
  const { plan, won } = byHand([[[1, 2.5], [1.3, 2.5]], [1.15]]), [first, second] = plan.cuts.map(feedsOf);
  assert.ok(won.air > 5, JSON.stringify(won));
  // in solid metal, and out of it again, there is only the short way before and behind the block
  assert.ok(first.filter(([a, b]) => b > 0.1 && a < 3.9).every(([, , f]) => f <= 10 + 1e-6), JSON.stringify(first));
  // (the pocket's end is round, and over 2.5 by a quarter: between its two ways at 1.15 it stands from 2.7 on)
  assert.ok(second.some(([a, b, f]) => a < 0 && b > 2.2 && b < 2.45 && f === 80), JSON.stringify(second));
  assert.ok(second.filter(([a, b]) => b > 2.45 && a < 3.9).every(([, , f]) => f <= 10 + 1e-6), JSON.stringify(second));
});

test('a rib of a thousandth between two ways is never met at that feed, though no square of a map is as thin', () => {
  for (const rib of [0.001, 0.003, 0.02]) {
    const { plan } = byHand([[1, 1.5 + rib], [1.25, 0.2]]), across = feedsOf(plan.cuts[1]);
    // (a cutter that goes along on the rib has it under it all the way)
    assert.ok(across.filter(([a, b]) => b > 0.1 && a < 3.7).every(([, , f]) => f < 25), `${rib}: ${JSON.stringify(across)}`);
  }
  // and one that crosses it is slow there, and fast on both sides
  const { plan } = byHand([[0.3, 0.7, 1.1, 1.5, 1.9001 + 0.1, 2.4, 2.8], [1.2]]), c = plan.cuts[1];
  c.at[0].path = [{ g: 0, x: 2, y: -0.4 }, { g: 0, z: 0.1 }, { g: 1, z: -0.25, f: 'down' }, { g: 1, y: 3.4, f: 'cut' }]; c.at[0].x = 2; c.at[0].y = -0.4;
  plan.cuts[0].at[0].path.forEach((q) => { delete q.s; });
  quickenCuts(plan, HOW);
  let y = -0.4; const legs = []; for (const q of c.at[0].path) if (q.y !== undefined) { if (q.g) legs.push([y, q.y, c.feed * (q.s || 1)]); y = q.y; }
  // (the ways at 1.5 and 2.0 are a half apart: their rims touch at 1.75, and nobody knows whether a hair stands there)
  assert.ok(legs.some(([a, b, f]) => b < 1.5 && b - a > 0.5 && f >= 60), JSON.stringify(legs));
  for (const [a, b, f] of legs) if (a < 1.751 && b > 1.5) assert.ok(f <= 10 + 1e-6, `${a} to ${b} at ${f}`);
});

test('a thin slice goes at the feed of its usual chip, but not on the last cut of a wall, nor on a floor, nor where a feed was typed', () => {
  // (first right through metal, then a slice of a twentieth of an inch: it may not take more there than in the first)
  const fast = (o) => { const { plan } = byHand([[0.6], [2, 0.65]], { feed: 5, z: -0.1, ...o }), all = feedsOf(plan.cuts[1]); return Math.max(...all.slice(all.findLastIndex(([a]) => a === -0.4)).filter(([a, b]) => a < 3.7 && b > 0.1).map((q) => q[2])); };
  // (the usual tooth takes 0.003: 6 inches a minute; and at the most 1.8 times that)
  assert.ok(fast({}) >= 6.25 && fast({}) <= 10.8, `${fast({})}`);
  assert.equal(fast({ kind: 'walls' }), 5);
  assert.equal(fast({ after: false }), 5, 'nothing comes after it');
  assert.equal(fast({ kind: 'rest', through: false }), 5, 'on the floor');
  assert.ok(fast({ kind: 'rest' }) > 6, 'a window has none');
  assert.equal(fast({ more: { plan: [1000, 4] } }), 5, 'typed');
  assert.equal(fast({ more: { close: true } }), 5, 'a tight size');
});

test('a top that is faced in layers: a narrow strip of a layer goes faster, of the last one it does not', () => {
  const t = TOOLS.find((q) => m.toolUse(q) === 'face' && q.diameter >= 2), R = t.diameter / 2, s = m.speedsOf(HOW.mat, 'face', t.diameter, t, 3750, HOW.spindle, 0, 0.07 * t.diameter ** 2);
  // (a wide way, then one that takes only a quarter of an inch beside it)
  const way = (z) => [1, 1.25].flatMap((y) => [{ g: 0, x: -R - 0.1, y }, { g: 0, z }, { g: 1, x: 6 + R + 0.1, f: 'cut' }, { g: 0, z: 0.1 }]), c = { kind: 'face', use: 'face', tool: t, rpm: s.rpm, feed: 0.6 * s.rpm * s.tooth * ((t.profile || {}).flutes || 2), key: 'face', at: [{ x: -R - 0.1, y: 1, z: -0.08, path: [...way(-0.04), ...way(-0.08)] }] };
  c.plan = [c.rpm, c.feed];
  const plan = { cuts: [c], now: { min: [0, 0, -1], max: [6, 1.25 + R, 0] }, clear: 0.1, errors: [] };
  quickenCuts(plan, HOW);
  let [x, z] = [0, 0]; const most = [0, 0]; for (const q of c.at[0].path) { z = q.z ?? z; if (q.g && x < 3 && q.x > 3) most[z < -0.05 ? 1 : 0] = Math.max(most[z < -0.05 ? 1 : 0], q.s || 1); x = q.x ?? x; }          // (half way along)
  assert.ok(most[0] > 1.25 && most[1] === 1, `${most} of ${c.feed}`);
});

test('a program is made faster by its feeds alone: the same ways, hardly longer, and nothing is met at a feed for the air', () => {
  const PARTS = JSON.parse(fs.readFileSync(fileNamed('load_parts.json'), 'utf8')), lineOf = (text) => { const out = []; movesOf(text, (a, b, q) => out.push([a, b, q])); return out; };
  let [before, after, fast] = [0, 0, 0];
  for (const { part } of Object.values(PARTS).slice(0, 7)) {
    const size = part.bounds.max.map((v, i) => (v - part.bounds.min[i]) * (part.units === 'mm' ? 1 / 25.4 : 1)), [a, b] = [0, 1].map((i) => (part.setups[0].origin === 'center' ? -size[i] / 2 : 0)), block = { min: [a - 0.1, b - 0.1, -size[2]], max: [a + size[0] + 0.1, b + size[1] + 0.1, 0.05] };
    const make = (steady) => m.makeProgram(structuredClone(part), { ...SHOP, partial: true, out: 'ngc', block, steady }), [old, now, air] = [make(true), make(false), make('slices')];
    if (!old.ok) continue;
    assert.ok(now.ok, now.errors.join());
    const long = (text) => lineOf(text).reduce((n, [p, q, w]) => n + (w.arc ? Math.hypot(w.arc.sweep * w.arc.r, q[2] - p[2]) : Math.hypot(...q.map((v, i) => v - p[i]))), 0);
    assert.ok(Math.abs(long(old.program) - long(now.program)) < 0.002 * long(old.program), 'another way');
    assert.ok(now.program.length < 1.1 * old.program.length, `${old.program.length} ${now.program.length}`);
    const lines = fasterThan(old.program, air.program), r = ribsIn(air.program, block, TOOLS, 0.004, 5e-4, (q) => lines.has(q.line));
    assert.ok(r.quick.worst < 1e-3 && r.worst < 1e-3, JSON.stringify(r));
    fast += lines.size;
    before += timesOf(old.program, SHOP.machine).minutes; after += timesOf(now.program, SHOP.machine).minutes;
  }
  assert.ok(fast > 10 && after < before - 0.5, `${fast} moves, ${before} to ${after} minutes`);
});

test('a rib that stands in the way of a feed for the air is found by check_ribs.mjs', () => {
  const block = { min: [0, 0, -1], max: [4, 3, 0] }, way = (y, f) => `G0 Z0.1\nG0 X-0.4 Y${y}\nG1 Z-0.25 F5\nG1 X4.4 F${f}\n`, head = `T${HALF.tool} M6\nS1000 M3\nG0 Z0.1\n(CLEAR: 1)\n`;
  // two ways with a rib between them, or none, and then one in the middle: slowly, and by mistake as if nothing was there
  const look = (apart, feed) => { const text = (f) => `${head}${way(1, 10)}${way(1.5 + apart, 10)}(OVER IT: 1)\n${way(1.25, f)}G0 Z0.1\n`, lines = fasterThan(text(10), text(feed)); return ribsIn(text(feed), block, TOOLS, 0.004, 5e-4, (q) => lines.has(q.line)); };
  const wrong = look(0.003, 80);
  assert.ok(wrong.quick.worst > 0.2 && wrong.quick.at[4] === 'OVER IT' && wrong.worst === 0, JSON.stringify(wrong));
  assert.equal(look(-0.01, 80).quick.worst, 0);
  assert.equal(look(0.003, 10).quick.worst, 0, 'at its cutting feed it may');
});

test('a bore in G-code goes the same way as before, and faster only over the metal', () => {
  const c = { kind: 'bore', use: 'mill', tool: HALF, d: 1.5, rpm: 1000, feed: 10, plan: [1000, 10], plunge: 4, pitch: 0.05, step: 0.2, at: [{ x: 2, y: 1.5, z: -1.03, from: 0.1 }] }, plan = { cuts: [c], now: { min: [0, 0, -1], max: [4, 3, 0] }, clear: 0.1, errors: [] };
  quickenCuts(plan, HOW);
  assert.ok(c.at[0].way && !c.at[0].path);
  let z = 0.1; const legs = c.at[0].way.filter((q) => q.g).map((q) => { const from = z; z = q.z ?? z; return [from, z, 10 * q.s]; });
  // (nothing faster at the bottom but where it goes over to the wall, over what is cut already)
  assert.ok(legs.filter(([, to]) => to < 0.02).filter(([, , f]) => f > 10).length <= 2 && legs.length > 25, JSON.stringify(legs.slice(-8)));
  assert.ok(c.at[0].way.filter((q) => q.full).length >= 24, 'round and round');
  const plain = { ...c, at: [{ x: 2, y: 1.5, z: -1.03, from: 0.1 }] };
  quickenCuts({ ...plan, cuts: [plain] }, { ...HOW, out: 'dp' });
  assert.equal(plain.at[0].way, undefined, 'the control has a cycle of its own for it');
  assert.ok(minutesOf(c.at[0].way, 10, {}, SHOP.machine) > 0);
});
