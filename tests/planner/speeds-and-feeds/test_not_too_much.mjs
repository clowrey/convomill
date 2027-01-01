// No more at once than a cutter or the spindle stands, in places that were missed at first: a ball beside an upright wall, the floor of a bore that was drilled before, the control's own pockets and circles.
// And what the program's head says of how long a tool's edges have to be (node --test).
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MATERIALS, SHARES, planHoles, finerCuts, powerAt } from '../../../planner/part_cam.js';
import { makeProgram } from '../../../planner/part_make.js';
import { boreWay, writeDp, writeGcode } from '../../../planner/part_post.js';
import { easeCuts, inSteps } from '../../../planner/speeds-and-feeds/part_load.js';
import { parseToolCommentProfile } from '../../../planner/tools/tool_comment.js';

const tool = (n, diameter, comment) => ({ tool: n, diameter, comment, profile: parseToolCommentProfile(comment, diameter) });
const WEAK = { hp: 1, full: 2500, low: 0 };

test('a ball with far more beside it than it stands goes there in steps, and never lower than it went before', () => {
  const now = { min: [0, 0, -1.5], max: [2, 1, 0] }, ball = tool(1, 0.1875, '[BALL] 3/16 ball end mill'), R = ball.diameter / 2, z = -1.2;
  const eased = (y) => {
    // (along the block's side, with that much of it in the way, all of 1.2 high)
    const path = [{ g: 0, x: -0.2, y }, { g: 0, z }, { g: 1, x: 1, f: 'cut' }, { g: 1, x: 2.2, z: z + 0.1, f: 'cut' }, { g: 0, z: 0.1 }];
    const plan = { cuts: [{ use: 'ball', kind: 'surface', key: 'a', tool: ball, rpm: 2500, feed: 5, at: [{ x: -0.2, y, z, path }] }], now, clear: 0.1, errors: [] };
    easeCuts(plan, { mat: MATERIALS.stainless, limit: 2500, spindle: { hp: 5, full: 2500, low: 0 }, standing: null });
    return plan.cuts[0].at[0].path;
  };
  const lowest = (path) => { let [x, at, low] = [0, 9, 9]; for (const m of path) { x = m.x ?? x; at = m.z ?? at; low = Math.min(low, at - (x > 1 ? z + 0.1 * (x - 1) / 1.2 : z)); } return low; };
  const much = eased(0.05 - R + 0.03), runs = much.filter((m) => m.g && m.x === 2.2 || m.g && Math.abs((m.x ?? 0) - 2.2) < 1e-9).length;
  assert.ok(runs > 5, `${runs} times along it`);
  assert.ok(lowest(much) > -1e-9, 'lower than it was');
  assert.ok(much.every((m) => m.g || m.z === undefined || m.z <= 0.1 + 1e-9), 'in the air it goes as high as it may');
  // what it only grazes it cuts at once, as ever
  assert.equal(eased(-R + 0.002).filter((m) => m.g && Math.abs((m.x ?? 0) - 2.2) < 1e-9).length, 1);
});

test('steps are only for a stretch at a feed: no rapid move is gone along lower down, and from each step it comes back over the top', () => {
  const path = [{ g: 0, x: 0, y: 0 }, { g: 0, z: -0.5 }, { g: 1, x: 1, f: 'cut' }, { g: 1, x: 2, f: 'cut' }, { g: 0, z: 0.1 }, { g: 0, x: 3 }], p = { x: 0, y: 0 };
  const way = inSteps(path, [{ from: 2, to: 3, low: -0.5, top: 0, load: 3.5 }], p, 0.1), down = way.filter((m) => m.g && m.f === 'down').map((m) => +m.z.toFixed(4));
  assert.deepEqual(down, [-0.125, -0.25, -0.375]);
  assert.deepEqual(way.slice(-path.length + 2), path.slice(2));
  assert.deepEqual(inSteps(path, [{ from: 4, to: 4, low: -0.5, top: 0, load: 3 }], p, 0.1), path);
});

test('at the floor of a bore that was drilled before the cutter goes out to the side as slowly as it came down: the drill\'s cone stands all round it', () => {
  const open = { r0: 0.065, rr: 0.072, rf: 0.08, fin: 0.008, halves: 1, layer: 0.3 }, way = boreWay({ kind: 'bore', tool: tool(1, 0.25, '1/4 end mill'), d: 0.41, feed: 7.6, plunge: 3, open }, { x: 0, y: 0, z: -0.6, from: 0.1, metal: 0 });
  const out = way.map((m, i) => ({ m, was: way[i - 1] })).filter(({ m, was }) => was && was.g === 1 && was.x === undefined && m.g === 1 && m.x !== undefined).map(({ m }) => m.s * 7.6);
  assert.equal(out.length, 2);
  assert.ok(out[0] > 7.5 && out[1] <= 3, out.join());
});

const hole = (d, x) => ({ x, y: 0, end: 'flat', gap: 0, levels: [{ type: 'cyl', r: d / 2, top: 0, bottom: -0.5, faces: [] }] });
const MILL = tool(1, 0.5, '1/2 end mill 4 flute HSS'), ofHoles = (material, spindle) => planHoles({ holes: [hole(0.8, 0), hole(0.8, 2)], odd: [], elsewhere: [], lost: [], missing: [] }, [MILL], { stock: { min: [-1, -1, -0.75], max: [3, 1, 0] }, bottom: -0.75, top: 0, material, maxRpm: 2500, spindle, pockets: [], outline: null });
const powerDown = (mat, feed, d) => feed * Math.PI / 4 * d * d / mat.power;
const dp = (plan) => writeDp({ ...plan, stock: { min: [-1, -1, -0.75], max: [3, 1, 0] } }, { name: 'try', setup: 1, origin: 'here' });
const word = (line, letter) => +new RegExp(`${letter}(-?[\\d.]+)`).exec(line)[1];

test('the control\'s own circle goes at the whole feed all the way: in hard metal no deeper at a time than a cutter stands that, and straight down no faster than the spindle turns it', () => {
  for (const material of ['aluminum', 'steel', 'stainless', 'toolsteel', 'titanium']) for (const spindle of [WEAK, { hp: 5, full: 2500, low: 0 }]) {
    const mat = MATERIALS[material], plan = ofHoles(material, spindle), c = plan.cuts.find((q) => q.kind === 'bore'), line = dp(plan).split('\n').find((l) => /\(4\)/.test(l)), what = `${material}, ${spindle.hp} hp`;
    assert.ok(word(line, 'K') / (mat.deep * 0.5) < 1.26, `${what}: ${word(line, 'K')} deep`);
    assert.ok(powerDown(mat, word(line, 'P'), 0.5) < 1.01 * powerAt(spindle, c.rpm), `${what}: ${line}`);
  }
  // (and where that is no matter it is what it was)
  assert.equal(word(dp(ofHoles('aluminum', { hp: 5, full: 2500, low: 0 })).split('\n').find((l) => /\(4\)/.test(l)), 'K'), 0.125);
});

test('the same for its own pocket', () => {
  const part = { notes: [], edges: [], holding: [], threads: [], ...JSON.parse(fs.readFileSync(fileNamed('part_pockets.json'), 'utf8')) };
  let seen = 0;
  for (const [material, spindle] of [['aluminum', { hp: 5, full: 2500, low: 0 }], ['steel', WEAK]]) {
    const mat = MATERIALS[material], m = makeProgram(part, { tools: [MILL, tool(3, 0.25, '1/4 end mill 2 flute HSS'), tool(4, 0.125, '1/8 end mill 2 flute HSS'), tool(15, 0.25, '[DRILL 118] 1/4 drill')], material, spindle, maxRpm: 2500, few: false, out: 'dp', partial: true });
    let d = 0, rpm = 0;
    for (const line of m.program.split('\n')) {
      const t = /M6T(\d+)/.exec(line), s = /M3S(\d+)/.exec(line);
      if (t) d = { 1: 0.5, 3: 0.25, 4: 0.125 }[t[1]];
      if (s) rpm = +s[1];
      if (!/\(3\).*J[\d.]+.*G7/.test(line)) continue;
      seen += 1;
      assert.ok(word(line, 'K') / (mat.deep * d) / SHARES.slot < 1.26, `${material}: ${line}`);
      assert.ok(powerDown(mat, word(line, 'P'), d) < 1.02 * powerAt(spindle, rpm), `${material}: ${line}`);
    }
  }
  assert.ok(seen > 1, `${seen} of its own pockets`);
});

test('the program\'s head says how long a tool\'s edges must be for the deepest of its cuts, not only for its light ones', () => {
  const T = tool(115, 0.40625, '13/32 end mill'), path = (z) => [{ g: 0, x: 0, y: 0 }, { g: 1, z, f: 'down' }, { g: 1, x: 1, f: 'cut' }], at = (z) => [{ x: 0, y: 0, from: 0, z, path: path(z) }];
  const cut = (o) => ({ key: o.title, kind: 'edge', use: 'mill', tool: T, rpm: 3000, feed: 20, notes: [], ...o }), info = { name: 'x', setup: 1, origin: 'here' }, head = (cuts, write = writeGcode) => write({ cuts, errors: [], warnings: [], handTaps: [], clear: 0.1 }, info).split('\n').filter((l) => /DEEP AT ONCE/i.test(l)).map((l) => l.replace(/\D*?T(\d+) cuts ([\d.]+).*/i, '$1 $2').replace(/^.*?(\d+ [\d.]+)$/, '$1'));
  const light = cut({ kind: 'pocket', title: 'POCKET', at: at(-0.5), light: { layer: 0.25, shares: SHARES } }), wall = cut({ title: 'FINISH', layer: 0.6, at: at(-1.02) });
  wall.at[0].finer = { of: wall.at[0].path, make: () => ({ path: path(-1.02) }), layer: 1.02, most: 2 };
  finerCuts({ cuts: [wall], errors: [] });
  for (const write of [writeGcode, writeDp]) {
    assert.match(head([light, wall], write).join(), /1\.02$/);
    assert.match(head([light], write).join(), /0?\.25$/);
    // 2 1/2 times its diameter is what the edges of a usual end mill are long: nothing to say, and more is
    assert.equal(head([cut({ title: 'FINISH', layer: 1, at: at(-1) })], write).length, 0);
    assert.equal(head([cut({ title: 'FINISH', layer: 1.2, at: at(-1.2) })], write).length, 1);
  }
  // the last way round a bore comes in one as well
  assert.match(head([{ ...cut({ kind: 'bore', title: 'BORE 1.250' }), d: 1.25, plunge: 5, pitch: 0.06, step: 0.1, high: 9, at: [{ x: 0, y: 0, from: 0.1, metal: 0, z: -2.4 }] }]).join(), / 2\.4$/);
});
