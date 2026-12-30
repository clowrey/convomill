// How a program ends in the view (planner/read-program/ending.js): the time line with its last stretch, and where the finished part is on its way: it begins as the last holding has it
// in its vise and ends where home shows it, to the last digit, so that nothing jumps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeWhole } from '../../../planner/sides/part_whole.js';
import { placePart } from '../../../planner/part_geom.js';
import { keptWhole } from '../../../planner/sides/part_whole_text.js';
import { movesOf } from '../../helpers/moves_of.mjs';
import { timeline } from '../../../planner/read-program/next_steps.js';
import { stationsOf, endedIn, showLine, frameAt, posed, at } from '../../../planner/read-program/whole_view.js';
import { apartIn, back } from '../../../planner/read-program/holdings.js';
import { endOf, endAt, roundAt, onWay, together, around, roomFor, END_SECONDS } from '../../../planner/read-program/ending.js';

const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'], [28, 0.25, '[DRILL 118] 1/4'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const { part, options } = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url), 'utf8')).under_and_front;
const w = makeWhole(part, { ...options, tools: TOOLS, partial: true }), program = { gcode: w.program, result: { segments: movesOf(w.program) } };
const stations = stationsOf(program, JSON.parse(JSON.stringify(keptWhole(w).whole))), ended = endedIn(stations), box = stations[0].box, line = timeline(program.result.segments), e = endOf(stations, ended, box);
const near = (a, b, say = '') => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${say} ${a} is not ${b}`));
const corners = Array.from({ length: 8 }, (_q, i) => [0, 1, 2].map((a) => (i >> a & 1 ? box.max[a] : box.min[a])));
const same = (p, q, say) => { for (const c of corners) near(at(p, c), at(q, c), say); };
const moves = (f, from = 0, to = 1, n = 400) => { let most = 0, was = null; for (let i = 0; i <= n; i += 1) { const { pose } = f(from + (to - from) * i / n); if (pose && was) for (const c of corners) most = Math.max(most, Math.hypot(...at(pose, c).map((v, a) => v - at(was, c)[a]))); was = pose || was; } return most; };

test('the time line has a last stretch behind the last cut: in it nothing is cut, and there and back is the same place', () => {
  const plain = showLine(line, stations), show = showLine(line, stations, END_SECONDS.over);
  assert.equal(plain.end, null);
  assert.ok(Math.abs(show.seconds - plain.seconds - END_SECONDS.over) < 1e-9);
  assert.ok(Math.abs((show.end.to - show.end.at) * show.seconds - END_SECONDS.over) < 1e-9);
  // every cut, and every turn, at the seconds where it was
  for (const s of [0, 0.2, 0.55, 0.9, 1]) { const p = show.to(s); assert.ok(Math.abs(p * show.seconds - plain.to(s) * plain.seconds) < 1e-9); if (s < 1) assert.ok(Math.abs(show.from(p + 1e-12).share - s) < 1e-6); }
  assert.deepEqual([show.to(1, true), plain.to(1, true)], [show.end.at, 1]);
  assert.ok(Math.abs(show.to(1) - show.end.at) < 1e-9);
  assert.deepEqual(show.from(show.end.at), { share: 1, turn: null, end: 0 });
  assert.deepEqual(show.from(1), { share: 1, turn: null, end: 1 });
  assert.equal(show.from(show.end.at - 1e-6).end, undefined);
  assert.equal(show.from((show.marks[0].at + show.marks[0].to) / 2).turn.k, 1);
  // and one with a single holding
  const one = showLine(line, [], END_SECONDS.one);
  assert.ok(Math.abs(one.from(one.end.at / 2).share - 0.5) < 1e-9);
  assert.equal(one.from(1).end, 1);
});
const HOME = { rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shift: [0, 0, 0] };
/** the first place in the stretch where the part itself moves */
const begins = (q) => { let s = 0; while (endAt(q, s).lines !== undefined) s += 1e-4; return s; };
test('it begins just as the last holding has it in its vise, and ends at home', () => {
  // a point of the last holding's program, there and as the finished part is drawn: the same place in the room
  const last = stations.at(-1), lies = last.before.find((b) => b.h === stations[0].h), off = stations.reduce((n, s) => n.map((v, a) => v + s.off[a]), [0, 0, 0]);
  for (const p of [[0, 0, 0], [1, 2, -0.5]]) near(at(e.first, at(lies, p)), p.map((v, a) => v + off[a]), 'in the vise');
  assert.deepEqual(e.off, off);
  // (first only the cutter goes)
  assert.deepEqual(endAt(e, 0), { lines: 0 });
  const s = begins(e), q = endAt(e, s), z = endAt(e, 1);
  same(q.pose, e.first, 'the first picture of it');
  assert.ok(q.open < 0.01 && q.gone === 0 && q.out < 0.01 && q.block === 0);
  assert.deepEqual([q.tone.own, q.tone.was, q.tone.k].map((v) => Math.round(v * 1e3) / 1e3), [1, 1, stations.length - 1], 'in the colours that it has there');
  assert.ok(moves((v) => endAt(e, v)) < 0.2);
  same(z.pose, HOME, 'at home');
  assert.deepEqual([z.gone, z.out, z.block, z.tone.own, z.tone.was], [1, 0, 1, 0, 0]);
});
test('a round when a part is opened begins and ends at home, and shows its other side; where it is stopped it goes home the shortest way', () => {
  same(roundAt(e, 0).pose, HOME); same(roundAt(e, 1).pose, HOME);
  assert.ok(roundAt(e, 0.5).pose.rows[2][2] < -0.99, 'its other side up in the middle of it');
  assert.ok(moves((s) => roundAt(e, s)) < 0.2);
  same(onWay(e.first, HOME, e.mid, 1), HOME);
});
test('one holding: nothing turns over, the vise goes and the part is a little nearer; too many holdings for one picture: nothing at all', () => {
  const one = endOf([], null, box);
  assert.equal(one.one, true);
  assert.equal(endAt(one, 0.6).pose, endAt(one, 1).pose);
  assert.deepEqual([endAt(one, 1).near, endAt(one, 1).gone], [1, 1]);
  assert.equal(endOf(stations, null, box), null);
});

// ---------------------------------------------------------------- several of them
const own = placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds, tight = { min: [...own.min], max: [...own.max] };
const several = (copies, more = {}, which = part) => { const m = makeWhole(which, { ...options, block: tight, tools: TOOLS, partial: true, copies, ...more }); assert.ok(m.ok, m.errors[0]); return stationsOf({ gcode: m.program, result: { segments: movesOf(m.program) } }, JSON.parse(JSON.stringify(keptWhole(m).whole))); };
const flat = (v) => v.map((x) => Math.round(x * 1e4) / 1e4);
test('a plate whose parts are taken out of it for their other sides: they are drawn as single parts, each where it was, without the rim between them', () => {
  for (const copies of [{ way: 'plate', nx: 2, ny: 1, count: 2 }, { way: 'plate', nx: 2, ny: 2, count: 3 }]) {
    const st = several(copies), q = apartIn(st), done = endedIn(st), [first] = st, places = first.h.copies;
    assert.ok(done && done.every((d) => st.some((s) => s.h === d.h && (s.part || 1) === 1)), 'what is cut in the first part');
    assert.equal(q.at.length, copies.count);
    assert.deepEqual(flat(q.at[1]), flat([places.stepX, 0, 0]));
    // the first one, and next to nothing round it: the next one is much further away
    near(q.box.min.slice(0, 2), places.from.map((v) => v - 0.01)); near(q.box.max.slice(0, 2), places.from.map((v, a) => v + own.max[a] - own.min[a] + 0.01));
    // each comes back to its own place, and the last one comes to the others, out of its vise
    const f = endOf(st, done, q.box, q), last = st.at(-1), lies = last.before.find((b) => b.h === first.h), s = begins(f), n = copies.count - 1;
    assert.equal(f.n, n);
    const there = endAt(f, s).all, then = endAt(f, 0.6).all, off = st.reduce((v, x) => v.map((y, a) => y + x.off[a]), [0, 0, 0]);
    assert.deepEqual([there.length, then.length], [1, copies.count], 'the others are seen when it is up');
    // (a place of the first part, as the last one has it)
    const p = q.box.max, inLast = at(back(lies), p.map((v, a) => v + q.at[n][a]));
    near(at(there[0], p), inLast.map((v, a) => v + off[a]), 'in its vise');
    for (let i = 0; i < n; i += 1) near(at(then[i], p), p.map((v, a) => v + q.at[i][a]), 'at rest');
    endAt(f, 1).all.forEach((x, i) => near(at(x, p), p.map((v, a) => v + q.at[i][a]), 'at home'));
    // on its way it goes through none of them
    const grid = Array.from({ length: 9 ** 3 }, (_q, i) => [i % 9, Math.floor(i / 9) % 9, Math.floor(i / 81)].map((v, a) => q.box.min[a] + (q.box.max[a] - q.box.min[a]) * v / 8));
    for (let v = s; v < 1; v += 0.02) { const { all } = endAt(f, v), turns = all[n] ? grid.map((g) => at(all[n], g)) : []; for (let i = 0; i < n; i += 1) assert.ok(!turns.some((g) => g.every((x, a) => x > q.box.min[a] + q.at[i][a] + 1e-6 && x < q.box.max[a] + q.at[i][a] - 1e-6)), `through part ${i + 1} at ${v.toFixed(2)}`); }
    // opened: all of them go round as one, and never through each other
    const half = roundAt(f, 0.4), dist = (list) => Math.hypot(...at(list[0], p).map((v, a) => v - at(list[1], p)[a]));
    assert.ok(Math.abs(dist(half.all) - Math.hypot(...q.at[1])) < 1e-9);
    near(around(q).max, q.box.max.map((v, a) => v + Math.max(...q.at.map((d) => d[a]))));
  }
});
test('out of a plate that is thicker than they are, and bigger: what the saw leaves of the way round them is not in the picture', () => {
  const st = several({ way: 'plate', nx: 2, ny: 1, count: 2 }, { block: { min: [-6, -4, own.min[2] - 0.3], max: [27, 14, 0.05] } }), q = apartIn(st), { from } = st[0].h.copies;
  assert.ok(st.find((s) => s.part).box.max[0] - st.find((s) => s.part).box.min[0] > 3 * (own.max[0] - own.min[0]), 'it goes into the vise with all that');
  near(q.box.min.slice(0, 2), from.map((v) => v - 0.01)); near(q.box.max.slice(0, 2), from.map((v, a) => v + own.max[a] + 0.01));
});
test('a plate that is only turned over as a whole stays one: all of it turns, with its parts and its rim', () => {
  const st = several({ way: 'plate', nx: 2, ny: 1, count: 2 }), two = st.filter((s) => !s.part), done = endedIn(two), f = endOf(two, done, two[0].box, apartIn(two));
  assert.deepEqual([two.length, apartIn(two), done.length, f.parts, endAt(f, 1).all], [2, null, 1, undefined, undefined]);
  same(endAt(f, begins(f)).pose, f.first);
});
test('in vises of their own: each comes out of its vise and turns over there, and they lie side by side', () => {
  const st = several({ way: 'vises', nx: 2, ny: 1, count: 2, stepX: 8 }), q = apartIn(st), f = endOf(st, endedIn(st), q.box, q), s = begins(f), p = [1, 1, -0.5];
  assert.deepEqual([q.box, q.at, f.n], [st[0].box, [[0, 0, 0], [8, 0, 0]], -1]);
  for (const v of [s, 0.4, 0.7, 1]) { const { all, pose } = endAt(f, v); near(at(all[0], p), at(pose, p)); near(at(all[1], p), at(pose, p).map((x, a) => x + q.at[1][a])); }
  // (a zero for each: the view shows one of them all along)
  assert.equal(apartIn(several({ way: 'vises', nx: 2, ny: 1, count: 2, wcs: true })), null);
  assert.equal(apartIn(stations), null);
});
test('drawn elsewhere it is lit from above all the same, where that is asked for; the view hears of all its corners; several are drawn from the back to the front', () => {
  const f = { M: new Float32Array(16), origin: [0, 0, 0], keyDir: [0, 0, 1], fillDir: [0, 0, 1], viewDir: [0.6, 0, 0.8] };
  assert.equal(frameAt(f, e.first).up, undefined);
  near(frameAt(f, { ...e.first, lit: true }).up, e.first.rows[2]);
  assert.equal(roomFor(box, [e.first, HOME]).length, 16);
  const drawn = [], all = together([[0, 0, 0], [5, 0, 0], [-5, 0, 0]], HOME), p = posed({ version: 1, fine: true, draw: (q) => drawn.push(Math.round(q.origin[0])) }, () => ({ ...HOME, all, lit: true }));
  p.draw(f);
  assert.deepEqual(drawn.map(String), ['5', '0', '-5']);
  assert.equal(p.fine, undefined);
  assert.notEqual(p.version, posed({ version: 1 }, () => HOME).version);
});
