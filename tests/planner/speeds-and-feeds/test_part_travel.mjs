// Less way through the air (planner/speeds-and-feeds/part_travel.js). Run: node --test tests/planner/speeds-and-feeds/test_part_travel.mjs
// What it may not do is looked for in the written program: for-developers/check_ribs.mjs cuts it in a map of its own, in a block that is higher than was said, too.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { modules, movesOf } from '../../../for-developers/check_load.mjs';
import { ribsIn } from '../../../for-developers/check_ribs.mjs';
import { shortWays, lowWays, CLOSE } from '../../../planner/speeds-and-feeds/part_travel.js';

const m = await modules(new URL('../../..', import.meta.url).href);
const TOOLS = fs.readFileSync(new URL('../../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const SHOP = { tools: TOOLS, material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 } }, HOW = { machine: SHOP.machine, out: 'ngc' };
const HALF = TOOLS.find((t) => m.toolUse(t) === 'mill' && Math.abs(t.diameter - 0.5) < 1e-6), DRILL = TOOLS.find((t) => m.toolUse(t) === 'drill' && t.diameter < 0.3);

/** cuts in a block of 8 x 6 x 1 whose top is at 0. Each way: [[x, y, z, to which x], ...], a slot each, with a lift over all between them */
const slots = (list) => list.flatMap(([x, y, z, to]) => [{ g: 0, x, y }, { g: 0, z: 0.1 }, { g: 1, z, f: 'down' }, { g: 1, x: to, f: 'cut' }, { g: 0, z: 0.15 }]);
const milled = (list, more = {}) => ({ kind: 'pocket', use: 'mill', tool: HALF, rpm: 1000, feed: 10, key: 'k', title: 'P', at: [{ x: list[0][0], y: list[0][1], z: list[0][2], path: slots(list) }], ...more });
const planOf = (cuts, more = {}) => ({ cuts, now: { min: [0, 0, -1], max: [8, 6, 0] }, clear: 0.15, errors: [], ...more });
/** the slots of a way as they come now */
const order = (c) => { const out = []; let y = c.at[0].y, x = c.at[0].x; for (const q of c.at[0].path) { if (q.g && q.x !== undefined) out.push([x, y, q.z, q.x]); x = q.x ?? x; y = q.y ?? y; } return out.map(([a, b]) => `${a} ${b}`); };
const across = (c) => { let [n, x, y] = [0, c.at[0].x, c.at[0].y]; for (const q of c.at[0].path) { const [a, b] = [q.x ?? x, q.y ?? y]; if (!q.g) n += Math.hypot(a - x, b - y); x = a; y = b; } return n; };

test('what is made at two ends of a part in turn is made at one end and then at the other', () => {
  const c = milled([[1, 1, -0.2, 1.5], [6, 5, -0.2, 6.5], [1, 1.4, -0.2, 1.5], [6, 4.6, -0.2, 6.5], [1, 1.8, -0.2, 1.5], [6, 4.2, -0.2, 6.5]]), was = across(c), cut = c.at[0].path.filter((q) => q.g).length, plan = planOf([c]);
  assert.ok(shortWays(plan, HOW) > 15);
  assert.deepEqual(order(c), ['1 1', '1 1.4', '1 1.8', '6 5', '6 4.6', '6 4.2']);
  assert.ok(across(c) < 0.45 * was && c.at[0].path.filter((q) => q.g).length === cut);
  // (the same again: nothing more to win, and nothing changes)
  const path = JSON.stringify(c.at[0].path);
  assert.equal(shortWays(plan, HOW), 0);
  assert.equal(JSON.stringify(c.at[0].path), path);
});

test('no piece gets before one that it is near to, nor a deeper one before the wall beside it, nor a layer round the part before the one over it', () => {
  // two places far apart, each down in three layers: the layers of one place stay in their order
  const list = [-0.2, -0.4, -0.6].flatMap((z) => [[1, 1, z, 1.5], [6, 5, z, 6.5]]), zs = (c) => c.at[0].path.filter((q) => q.g && q.z !== undefined).map((q) => q.z);
  const pocket = milled(list);
  shortWays(planOf([pocket]), HOW);
  assert.deepEqual(zs(pocket), [-0.2, -0.4, -0.6, -0.2, -0.4, -0.6]);
  const outline = milled(list, { kind: 'outline' });
  shortWays(planOf([outline]), HOW);
  assert.deepEqual(zs(outline), [-0.2, -0.2, -0.4, -0.4, -0.6, -0.6]);
  // (by chance: whichever two are so near that one cuts what the other one finds come in the order they had)
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 20; k++) {
    const some = Array.from({ length: 24 }, () => { const x = 0.5 + Math.round(rnd() * 60) / 10; return [x, 0.5 + Math.round(rnd() * 50) / 10, -0.2, x + 0.5]; }), c = milled(some), name = ([x, y]) => `${x} ${y}`;
    shortWays(planOf([c]), HOW);
    const now = order(c), gap = (a, b) => Math.hypot(Math.max(0, a[0] - b[3], b[0] - a[3]), a[1] - b[1]);
    assert.equal(now.length, some.length);
    some.forEach((a, i) => some.slice(i + 1).forEach((b) => { if (gap(a, b) < 0.5 && name(a) !== name(b)) assert.ok(now.indexOf(name(a)) < now.lastIndexOf(name(b)), `${name(a)} and ${name(b)}`); }));
  }
});

test('a low way over a floor is only kept where that floor is there by then', () => {
  // 1 to 3 is cut first, then something far away; the last piece comes over that floor without a lift
  const path = [...slots([[1, 1, -0.2, 3], [6, 5, -0.2, 6.5]]).slice(0, -1), { g: 0, z: 0.15 }, { g: 0, x: 1, y: 1 }, { g: 0, z: -0.19 }, { g: 0, x: 3 }, { g: 1, x: 4, z: -0.2, f: 'cut' }, { g: 0, z: 0.15 }], c = { ...milled([[1, 1, -0.2, 3]]), at: [{ x: 1, y: 1, z: -0.2, path }] };
  shortWays(planOf([c]), HOW);
  let [x, y, z] = [1, 1, 0.15], done = false;
  for (const q of c.at[0].path) { const to = [q.x ?? x, q.y ?? y, q.z ?? z]; if (q.g && y === 1 && to[0] === 3) done = true; if (!q.g && Math.min(z, to[2]) < 0 && Math.hypot(to[0] - x, to[1] - y) > 1e-6) assert.ok(done, 'low over metal'); [x, y, z] = to; }
});

const faced = { kind: 'face', use: 'mill', tool: HALF, rpm: 1000, feed: 10, key: 'face', title: 'FACE', at: [{ x: -0.3, y: 0, z: -0.3, path: [{ g: 0, x: -0.3, y: 0 }, { g: 0, z: -0.3 }, ...Array.from({ length: 21 }, (_v, i) => [{ g: 1, y: i * 0.3, f: 'cut' }, { g: 1, x: i % 2 ? -0.3 : 8.3, f: 'cut' }]).flat(), { g: 0, z: 0.15 }] }] };
const hole = () => ({ kind: 'drill', use: 'drill', tool: DRILL, d: DRILL.diameter, rpm: 1000, feed: 5, peck: 0.25, key: 'd', title: 'D', at: [{ x: 2, y: 2, from: -0.2, z: -0.9, top: -0.3 }, { x: 6, y: 4, from: -0.2, z: -0.9, top: -0.3 }] });

test('over a top that is faced it goes lower, and the feed begins nearer to it; where clamps stand, or some of the block does, no lower', () => {
  const plan = planOf([structuredClone(faced), milled([[1, 1, -0.5, 3], [5, 5, -0.5, 6]]), hole()]);
  lowWays(plan, HOW);
  const [face, p, d] = plan.cuts;
  assert.ok(Math.abs(face.at[0].clear + 0.2) < 1e-6 && Math.abs(d.at[0].clear + 0.2) < 1e-6, JSON.stringify(d.at));
  assert.ok(p.at[0].path.filter((q) => !q.g && q.z !== undefined).every((q) => q.z < -0.19), JSON.stringify(p.at[0].path));
  assert.ok(Math.abs(d.at[0].from + 0.3 - CLOSE) < 1e-6 && d.at[0].gap === CLOSE);
  const text = m.writeGcode ? m.writeGcode({ ...plan, handTaps: [] }, { name: 'T', setup: 'S', origin: 'O', coolant: '' }) : '';
  if (text) assert.match(text, /X2 Y2\nG0 Z-0\.25\nG1 Z-0\.\d+ F5/);
  // (and the first bite is as deep as it was: it is counted from the metal)
  const held = planOf([structuredClone(faced), hole()], { held: [{ x: 1, y: 1, w: 1, d: 1, z: 0, h: 0.5 }] });
  lowWays(held, HOW);
  assert.ok(held.cuts.every((c) => c.at.every((q) => q.clear === undefined)));
  // a rim of the block that was not faced
  const rim = structuredClone(faced); rim.at[0].path = rim.at[0].path.slice(0, -6).concat({ g: 0, z: 0.15 });
  const some = planOf([rim, hole()]);
  lowWays(some, HOW);
  assert.ok(some.cuts.every((c) => c.at.every((q) => q.clear === undefined)));
  // and nothing of it for the conversational program, whose cycles say their own heights, nor for several parts beside each other
  for (const [more, how] of [[{}, { ...HOW, out: 'dp' }], [{ copies: { count: 2 } }, HOW]]) { const q = planOf([structuredClone(faced), hole()], more), was = JSON.stringify(q); lowWays(q, how); assert.equal(JSON.stringify(q), was); }
});

test('a way that comes down a ramp begins where that is near to the metal', () => {
  const ramp = (from) => ({ ...milled([[1, 1, -0.5, 3]]), at: [{ x: 1, y: 1, z: -0.5, path: [{ g: 0, x: 1, y: 1 }, { g: 0, z: from }, { g: 1, x: 5, z: from - 0.2, f: 'ramp' }, { g: 1, x: 1, f: 'cut' }, { g: 0, z: 0.15 }] }] });
  const plan = planOf([structuredClone(faced), ramp(-0.2)]);
  lowWays(plan, HOW);
  const [over, down, on] = plan.cuts[1].at[0].path;
  assert.ok(Math.abs(over.x - 2) < 0.02 && Math.abs(down.z + 0.25) < 1e-3 && !down.g && on.x === 5 && on.z === -0.4, JSON.stringify(plan.cuts[1].at[0].path));
  assert.equal(plan.cuts[1].at[0].x, over.x, 'and the tool goes there at once');
  // a raw block may be 0.05 higher
  const raw = planOf([{ ...ramp(0.1) }]);
  lowWays(raw, HOW);
  assert.ok(raw.cuts[0].at[0].path[1].z >= 0.06 - 1e-9 && raw.cuts[0].at[0].path[1].z < 0.075, JSON.stringify(raw.cuts[0].at[0].path));
});

test('whole programs always come out the same, and no rapid move meets metal, in a block 0.05 higher than was said either', () => {
  const PARTS = JSON.parse(fs.readFileSync(fileNamed('load_parts.json'), 'utf8'));
  for (const { part } of Object.values(PARTS).slice(0, 7)) {
    const size = part.bounds.max.map((v, i) => (v - part.bounds.min[i]) * (part.units === 'mm' ? 1 / 25.4 : 1)), [a, b] = [0, 1].map((i) => (part.setups[0].origin === 'center' ? -size[i] / 2 : 0));
    for (const off of [0, 0.05]) {
      const block = { min: [a - 0.1, b - 0.1, -size[2]], max: [a + size[0] + 0.1, b + size[1] + 0.1, off] }, make = () => m.makeProgram(structuredClone(part), { ...SHOP, partial: true, out: 'ngc', block }), got = make();
      if (!got.ok) continue;
      assert.equal(make().program, got.program);
      const r = ribsIn(got.program, block, TOOLS);
      assert.ok(r.worst < 1e-3, JSON.stringify(r.at));
      // (the face cut goes deeper into such a block than it should, and nothing else meets what stands higher: not at rapid)
      const high = ribsIn(got.program, { ...block, max: [block.max[0], block.max[1], off + 0.049] }, TOOLS);
      assert.ok(high.worst < 1e-3, `higher: ${JSON.stringify(high.at)}`);
    }
  }
});
