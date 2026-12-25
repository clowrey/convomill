// A piece that stands high in the vise (planner/holding/part_hold.js, part_whole.js): it sits as deep in the jaws as no cut comes near them, and where it can't that is said.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanVise, deeperOf, roomFor, tallNote, bridgeNote, inVise, pieceIn } from '../../../planner/holding/part_hold.js';
import { makeWhole, makeNeeded } from '../../../planner/sides/part_whole.js';
import { heldInOne } from '../../../simulator/vise-and-clamps/one_hold.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8')), PARTS = { ...json('../../test-data/parts/part_sides.json'), ...json('../../test-data/parts/part_walls.json') };
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [28, 0.25, '[DRILL 118] 1/4'], [31, 0.375, '[DRILL 118] 3/8'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const len = (v) => `${+v.toFixed(3)} in`, bar = (x, y, h, solid = () => true) => ({ min: [0, 0, -h], max: [x, y, 0], exact: (_a, v) => v, solid: (a, b, c) => a > 0 && a < x && b > 0 && b < y && c > -h && c < 0 && solid(a, b, c) });

test('how deep: a third of its height, with the parallels there are; a low piece as ever', () => {
  const vise = cleanVise({});
  assert.deepEqual([deeperOf(vise, 1.25, 9), deeperOf(vise, 2, 9)[0], deeperOf(vise, 3, 9)[0], deeperOf(vise, 4, 9)[0], deeperOf(vise, 12, 9)[0]], [[], 0.75, 1, 1.25, 1.25]);
  assert.deepEqual([deeperOf(vise, 4, 0.6)[0], deeperOf(vise, 4, 0.2)], [0.5, []]);
  assert.deepEqual(deeperOf(cleanVise({ high: 2, parallels: [1, 1.5, 1.75] }), 4, 9), [1, 0.5]);
});
test('it sits deeper where its sides go on, not over a step, a hole or a thin wall, and no deeper than its cuts let it', () => {
  const res = PARTS.under_and_front.part, setup = res.setups[0], hold = (piece, tall = Infinity) => inVise(res, setup, piece, { vise: cleanVise({}), tall });
  // (that part itself lies far below: nothing of it is in the way)
  const low = (p) => ({ ...p, min: [p.min[0] + 20, p.min[1], p.min[2]], max: [p.max[0] + 20, p.max[1], p.max[2]], solid: (x, y, z) => p.solid(x - 20, y, z) });
  assert.equal(hold(low(bar(1, 1, 4))).grip, 1.25);
  assert.equal(hold(low(bar(1, 1, 4)), 0.7).grip, 0.625);
  assert.equal(hold(low(bar(1, 1, 4, (x, y, z) => z < -3.4 || (Math.abs(x - 0.5) < 0.3 && Math.abs(y - 0.5) < 0.3)))).grip, 0.625);            // (a step at 0.6)
  assert.equal(hold(low(bar(1, 1, 4, (x, y, z) => z < -3.6 || Math.min(x, y, 1 - x, 1 - y) < 0.05))).grip, 0.375);
  // a box on its side, a hollow behind walls of 0.1: no more of it in the jaws than must be; with walls of 0.25, and a plate that is solid all through, as deep as any
  const box = (t) => bar(2, 1.5, 3, (x, y, z) => z < -3 + t || z > -t || x < t || x > 2 - t);
  assert.deepEqual([box(0.1), box(0.25), bar(2, 0.15, 3)].map((p) => hold(low(p)).grip ?? 0), [0, 1, 1]);
  const how = { jaws: 'Y', grip: 1.25, at: [0, 1], lies: { z: -4 } }, cut = (y, z) => [{ tool: { diameter: 0.25 }, at: [{ x: 0, y, start: { x: 0, y, z: 1 }, path: [{ g: 1, z }, { g: 1, x: 1 }] }] }];
  assert.equal(roomFor(cut(0.5, -3.5), how, 0), 0);                             // between the jaws, well away from them
  assert.ok(Math.abs(roomFor(cut(0.1, -3.2), how, 0) - 0.75) < 1e-9);               // over a jaw: it may sit 0.75 deep
  assert.equal(roomFor(cut(0.5, -2.72), how, 0), -1);                             // the cut ends there because of the jaws
});
test('it is said where it stands high all the same, and why', () => {
  const how = { grip: 0.25, lies: { z: -4 } };
  assert.equal(tallNote({ ...how, grip: 1.25 }, bar(1, 1, 4), len), '');
  assert.equal(tallNote({ grip: 0.25, lies: { z: -2 } }, bar(3, 2, 2), len), '');
  assert.match(tallNote({ grip: 0.125, lies: { z: -2 } }, bar(3, 2, 2), len), /only 0\.125 in is held/);
  assert.equal(tallNote({ grip: 0.125, lies: { z: -1 } }, bar(3, 2, 1), len), '');
  assert.equal(tallNote(how, bar(1, 1, 4), len, 'cuts'), '3.75 in of it stands above the jaws and only 0.25 in is held: deeper, a cutter would come near the jaws. Put an angle plate or a jack against it, and take light cuts');
  assert.match(tallNote(how, bar(1, 1, 4), len), /nothing flat and solid to hold/);
  assert.match(tallNote(how, bar(1, 1, 4), len, 'asked'), /is held, as it was chosen\. Put/);
  assert.equal(tallNote(how, bar(1, 1, 4), len, 'round'), '3.75 in of it stands above the jaws and only 0.25 in is held. A block 1.125 in higher can sit deeper. With this one take light cuts');
});
test('a bow on its two ends: that its middle hangs free is said, not of one that lies on all of it', () => {
  const how = { jaws: 'X', at: [0, 4], lies: { z: -1 } }, bow = bar(4, 0.6, 1, (x, _y, z) => x < 0.6 || x > 3.4 || z > -0.4);
  assert.match(bridgeNote(how, bow), /^Its middle hangs free between the jaws/);
  assert.deepEqual([bridgeNote(how, bar(4, 0.6, 1)), bridgeNote({ ...how, at: [0, 1.5] }, bow)], ['', '']);
});
test('a whole part: its ends stand deep in the jaws, the cuts are the same, and none is given up for it', () => {
  const plan = (name, held) => makeWhole(PARTS[name].part, { ...PARTS[name].options, tools: TOOLS, partial: true, few: false, ...(held ? { held } : {}) });
  for (const [name, faces] of [['under_and_front', ['-Y']], ['side_rooms', ['-Y', '+X']]]) {
    const w = plan(name), was = plan(name, Object.fromEntries(faces.map((f) => [f, { grip: 0.25 }])));
    for (const f of faces) { const h = w.holdings.find((q) => q.face === f), high = h.box.max[2] - h.box.min[2]; assert.ok(h.how.grip >= high / 5, `${name} ${h.words}: ${h.how.grip} of ${high}`); assert.ok(Math.abs(h.how.parallels + h.how.grip - 1.75) < 1e-9); }
    assert.deepEqual(w.cuts.map((c) => [c.title, c.z]), was.cuts.map((c) => [c.title, c.z]), name);
    assert.equal(w.check.done, was.check.done);
  }
  // here a ball gets out of the wall lower than the jaws would be
  const f = plan('beside_room'), was = plan('beside_room', { '-Y': { grip: 0.25 } });
  assert.equal(f.warnings.filter((q) => /Not made/.test(q)).length, was.warnings.filter((q) => /Not made/.test(q)).length);
});
/** a post, x by y and h high; c: its upright edges are cut off so far */
function post(x, y, h, c = 0) {
  const p = c ? [[c, 0], [x - c, 0], [x, c], [x, y - c], [x - c, y], [c, y], [0, y - c], [0, c]] : [[0, 0], [x, 0], [x, y], [0, y]], res = { units: 'inch', bounds: { min: [0, 0, -h], max: [x, y, 0] }, faces: [], verts: [], tris: [], edges: [], threads: [], reams: [], setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [] };
  const add = (v, t) => { res.faces.push({ type: 'PLANE', v: v.length, t: t.length }); res.verts.push(...v.flat()); res.tris.push(...t.flat()); };
  for (const z of [0, -h]) add(p.map(([a, b]) => [a, b, z]), p.slice(2).map((_q, i) => (z ? [0, i + 2, i + 1] : [0, i + 1, i + 2])));
  p.forEach(([ax, ay], i) => { const [bx, by] = p[(i + 1) % p.length]; add([[ax, ay, -h], [bx, by, -h], [bx, by, 0], [ax, ay, 0]], [[0, 1, 2], [0, 2, 3]]); });
  return res;
}
test('a post out of a block that is bigger all round: each side cuts about its share of the way round, so that it sits deep both times', () => {
  const w = makeWhole(post(1.25, 1.25, 3), { tools: TOOLS, partial: true, few: false, block: { min: [-0.125, -0.125, -3], max: [1.375, 1.375, 0.05] } });
  assert.deepEqual([w.ok, w.check.done, w.holdings.length], [true, true, 2]);
  for (const h of w.holdings) assert.ok(h.how.kind === 'vise' && h.how.grip >= 0.6, `${h.words}: ${h.how.grip}`);
  assert.doesNotMatch(w.warnings.join(), /stands above the jaws/);
  // a low one as ever: all but what the jaws have is cut in the first holding
  const low = makeWhole(post(3, 2, 1), { tools: TOOLS, partial: true, few: false, block: { min: [-0.125, -0.125, -1], max: [3.125, 2.125, 0.05] } });
  assert.deepEqual(low.holdings.map((h) => h.how.grip), [0.25, 0.25]);
});
test('a post out of a block of its own size whose edges are cut: the same, when the other side has its turn', () => {
  // (under: what the block is higher underneath, for the other side to take off)
  const plan = (under) => makeWhole(post(1.25, 1.25, 3.5, 0.15), { tools: TOOLS, partial: true, few: false, block: { min: [0, 0, -3.5 - under], max: [1.25, 1.25, 0] } }), w = plan(0.05);
  assert.deepEqual([w.ok, w.check.done, w.holdings.length], [true, true, 2]);
  for (const h of w.holdings) assert.ok(h.how.kind === 'vise' && h.how.grip >= 0.8, `${h.words}: ${h.how.grip}`);
  assert.doesNotMatch(w.warnings.join(), /stands above the jaws/);
  // nobody cuts the rest: as little as can be stays
  assert.equal(plan(0).holdings[0].how.grip, 0.25);
  // half an inch to spare under it is not enough for the jaws: it sits deeper than that, and the other side cuts what the jaws were round
  const slab = makeWhole(post(1.25, 1.25, 3.5), { tools: TOOLS, partial: true, few: false, block: { min: [-0.25, -0.25, -4], max: [1.5, 1.5, 0.05] } });
  assert.deepEqual([slab.ok, slab.check.done], [true, true]);
  for (const h of slab.holdings) assert.ok(h.how.grip >= 0.8, `${h.words}: ${h.how.grip}`);
  assert.ok(slab.program.split('\n').filter((l) => /^\(OUTLINE /.test(l)).length === 2 && !/stands above the jaws/.test(slab.warnings.join()));
});
test('a little to spare under a high part is no reason to hold it by that alone', () => {
  const plan = (p, under, o) => makeWhole(p, { tools: TOOLS, partial: true, few: false, block: { min: [-0.25, -0.25, p.bounds.min[2] - under], max: [p.bounds.max[0] + 0.25, p.bounds.max[1] + 0.25, 0.05] }, ...o }), tall = () => post(1.25, 1.25, 3.5);
  for (const under of [0.2, 0.5]) {
    const w = plan(tall(), under);
    assert.deepEqual([w.ok, w.check.done, w.holdings.length], [true, true, 2]);
    for (const h of w.holdings) assert.ok(h.how.grip >= 1, `${under} ${h.words}: ${h.how.grip}`);
    assert.doesNotMatch(w.warnings.join(), /stands above the jaws/);
  }
  // so much that it stands well on that alone: then all of the way round is cut at once
  const high = plan(tall(), 1.3);
  assert.ok(high.holdings[0].how.grip >= 1 && high.holdings[0].how.grip <= 1.25);
  assert.ok(Math.min(...high.cuts.filter((c) => /^OUTLINE/.test(c.title)).map((c) => c.z)) < -3.5);
  // nobody cuts the rest from the other side: all of the way round is cut at once, too, and what little is held is said
  const once = plan(tall(), 0.5, { without: ['-Z'] });
  assert.ok(Math.min(...once.cuts.filter((c) => /^OUTLINE/.test(c.title)).map((c) => c.z)) < -3.5);
  assert.match(once.holdings[0].how.notes.join(), /only 0\.375 in is held\. A block [\d.]+ in higher can sit deeper/);
});
test('a high part whose other side offers the jaws only a low boss is not held by that to cut it free: it stays stuck down, and that is said', () => {
  // 3 x 3 x 2 with a boss of 1.5 x 1.5 on it, so high
  const bossed = (up) => {
    const r = post(3, 3, 2), add = (v, t) => { r.faces.push({ type: 'PLANE', v: v.length, t: t.length }); r.verts.push(...v.flat()); r.tris.push(...t.flat()); };
    r.faces = []; r.verts = []; r.tris = [];
    const square = (a, b, z) => [[a, a, z], [b, a, z], [b, b, z], [a, b, z]], out = square(0, 3, -up), foot = square(0.75, 2.25, -up), top = square(0.75, 2.25, 0), low = square(0, 3, -2);
    add(top, [[0, 1, 2], [0, 2, 3]]); add(low, [[0, 2, 1], [0, 3, 2]]);
    add([...out, ...foot], [0, 1, 2, 3].flatMap((i) => { const j = (i + 1) % 4; return [[i, j, 4 + j], [i, 4 + j, 4 + i]]; }));
    for (const [a, b] of [[low, out], [foot, top]]) for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; add([a[i], a[j], b[j], b[i]], [[0, 1, 2], [0, 2, 3]]); }
    return r;
  };
  const o = { tools: TOOLS, name: 'BOSS', out: 'ngc', block: { min: [-0.25, -0.25, -2], max: [3.25, 3.25, 0.05] } }, low = makeNeeded(bossed(0.157), o), high = makeNeeded(bossed(0.4), o);
  assert.equal(low.holdings, undefined);
  assert.match(low.warnings.join(), /Nothing holds the part at the end: .*Stick it down flat/);
  assert.deepEqual(high.holdings.map((h) => h.how.grip), [0.25, 0.375]);
  // the whole part in one program is held like that all the same where somebody wants it: then it is said
  const whole = makeWhole(bossed(0.157), { ...o, partial: true });
  assert.match(whole.warnings.join(), /Bottom up: 1\.875 in of it stands above the jaws and only 0\.125 in is held/);
});
test('a tool that is too short for its holder either way is no reason to sit less deep', () => {
  // a post 110 mm high with a hole down through it: the end mill that finishes the hole is too short however the post is held, and so is the one that goes round it
  const { part } = json('../../test-data/parts/part_post.json').post_mm, w = makeWhole(part, { tools: TOOLS, partial: true, few: false, block: { min: [0, 0, -110 / 25.4], max: [30 / 25.4, 30 / 25.4, 0.05] } });
  assert.deepEqual([w.ok, w.check.done], [true, true]);
  for (const h of w.holdings.slice(0, 2)) assert.ok(h.how.grip >= 1, `${h.words}: ${h.how.grip}`);
  assert.doesNotMatch(w.warnings.join(), /stands above the jaws/);
});
test('one clamping: the picture and the setup sheet have it as deep as nothing is cut there', () => {
  const p = (z) => ({ segments: [{ type: 'feed', tool: 1, start: [-1, 0, z], end: [2, 0, z] }], workpiece: { min: [0, 0, -4], max: [1, 1, 0] }, tool_table: { 1: 0.5 } });
  assert.deepEqual([-1, -3.4, -3.6].map((z) => heldInOne(p(z)).how.grip), [1.25, 0.5, 0.25]);
});
