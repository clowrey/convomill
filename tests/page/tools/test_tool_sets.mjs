import test from 'node:test';
import assert from 'node:assert/strict';
import { SETS, groups, toolsOf, wordsOf, sizesOf, otherUnit } from '../../../page/tools/tool_sets.js';
import { parseToolCommentProfile, fluteCount } from '../../../page/tools/tools.js';
import { toolUse, edgeOf, threadIn, screwOf } from '../../../planner/part_cam.js';
import { lengthsOf, splitLengths, withLengths, passFor } from '../../../planner/tools/part_reach.js';
import { readTools, sheetOf, besides } from '../../../page/tools/tool_lists.js';
import { headOf } from '../../../planner/grooves/part_undercut.js';

const near = (a, b, what, by = 1e-4) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);
const every = (f) => { for (const set of SETS) for (const metric of [false, true]) { if (otherUnit(set, metric)) continue; const list = set[metric ? 'mm' : 'in']; for (const mm of [false, true]) toolsOf(set, metric, mm).forEach((t, i) => f(t, list[i], metric, mm, `${set.id}: ${t.comment}`)); } };

test('every tool of every set is read back as what it is, in both units and in a table of either', () => {
  let n = 0;
  every((t, q, metric, mm, what) => {
    n++;
    const own = metric ? 25.4 : 1, k = mm ? 25.4 : 1;                  // its own unit, the table's
    near(t.diameter / k, q.d / own, what);
    const profile = parseToolCommentProfile(t.comment, t.diameter), inch = { ...t, diameter: t.diameter / k, profile };
    assert.equal(profile.shape, q.shape, what);
    const use = toolUse(inch);
    assert.ok(use === q.use || (use === 'insert' && q.center === false), `${what}: ${use}`);          // ('insert': where the planner knows cutters that only come down in a ramp)
    near(profile.corner_radius / k, (q.r || 0) / own, `${what}, corner radius`);
    if (q.tag === 'CHAMFER' || q.tag === 'DRILL') assert.equal(profile.tip_angle, q.angle, what);
    if (q.tag === 'CHAMFER') near(profile.tip_dia / k, (q.tip || 0) / own, `${what}, tip`);
    near(profile.head_height / k, (q.h || 0) / own, `${what}, head`);
    near(profile.neck_dia / k, (q.neck || 0) / own, `${what}, neck`);
    assert.equal(fluteCount(t.comment), q.flutes || q.inserts || 0, what);
    assert.equal(edgeOf(inch), q.made === 'carbide' ? 'carbide' : 'hss', what);
    const l = lengthsOf(inch);
    assert.equal(l.said, !!q.edge, `${what}, edges`);
    if (q.edge) near(l.edge, q.edge / own, `${what}, edges`);
    near(l.shank, (q.shank || q.d) / own, `${what}, shank`);
    // (the fields of the Tools page, and out and in again as a spreadsheet)
    const s = splitLengths(t.comment, t.diameter, mm), again = lengthsOf({ diameter: inch.diameter, comment: withLengths(s.words, s.edge, s.shank, mm) });
    near(again.edge, l.edge, `${what}, in fields`, 1e-3);
    if (q.thread) near(threadIn(t.comment).major, q.d / own, what);
    assert.ok(/^[\x20-\x7e]+$/.test(t.comment) && t.comment.length < 110 && !t.comment.includes(';'), what);
    // one that must not go straight down says so, and is no end mill to anybody
    if (q.center === false) { assert.match(t.comment, /, no center\b/); assert.notEqual(toolUse(inch), 'mill', what); }
  });
  assert.ok(n > 700, `${n} tools`);
});

test('a few of them, word for word', () => {
  const at = (id, i, metric, mm) => { const t = toolsOf(SETS.find((q) => q.id === id), metric, mm)[i]; return `${t.diameter} ${t.comment}`; };
  assert.equal(at('steel', 5, false, false), '0.5 1/2 end mill, 4 flute, carbide, 1 loc, 0.5 shank');
  assert.equal(at('shoulder', 3, false, false), '1 [BULL R0.031] 1 in indexable shoulder mill, 3 inserts, no center, carbide, 0.39 loc, 1 shank');
  assert.equal(at('shoulder', 1, true, false), '0.62992 [BULL R0.0315] 16 mm indexable shoulder mill, 2 inserts, no center, carbide, 10 mm loc, 16 mm shank');
  assert.equal(at('shoulder', 1, true, true), '16 [BULL R0.8] 16 mm indexable shoulder mill, 2 inserts, no center, carbide, 10 mm loc, 16 mm shank');
  assert.equal(at('face', 0, false, false), '2 2 in face mill, 45-deg, 4 inserts, no center, carbide');
  assert.equal(at('tslot', 0, false, false), '0.5625 [TSLOT H0.2344 N0.2656] 1/4 T-slot cutter, hss, 0.5 shank');
  assert.equal(at('taps', 5, false, false), '0.25 1/4-20 tap, spiral point, for a #7 hole, hss');
});

test('115 drills, each once, and as long as such drills are', () => {
  const list = toolsOf(SETS.find((q) => q.id === 'drills'), false, false);
  assert.equal(list.length, 115);
  const of = (words) => { const t = list.find((q) => q.comment.includes(`] ${words} drill`)); return [t.diameter, lengthsOf({ ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }).edge]; };
  assert.deepEqual([of('1/4'), of('#7'), of('F'), of('1/2'), of('#60')], [[0.25, 2.75], [0.201, 2.3125], [0.257, 2.75], [0.5, 4.5], [0.04, 0.6]]);
  // numbers and letters go one way
  const size = list.slice(29, 89).map((t) => t.diameter), letter = list.slice(89).map((t) => t.diameter);
  assert.ok(size.length === 60 && size.every((d, i) => !i || d < size[i - 1]) && letter.length === 26 && letter.every((d, i) => !i || d > letter[i - 1]));
});

test('inserts cut no deeper than they are long', () => {
  const read = (id, i) => { const t = toolsOf(SETS.find((q) => q.id === id), false, false)[i]; return { ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }; };
  near(passFor(read('shoulder', 3), 1.5), 0.3705, 'a 1 in shoulder mill');
  near(passFor(read('highfeed', 2), 1.5), 0.038, 'a high-feed mill');
  // (a solid one so short is still taken for another number)
  assert.equal(lengthsOf({ diameter: 1, comment: '1 in end mill, 0.39 loc' }).said, false);
});

test('a neck that nobody knows is not guessed', () => {
  every((t, q, metric, mm, what) => {
    if (q.shape !== 'tslot') return;
    const k = mm ? 25.4 : 1, p = parseToolCommentProfile(t.comment, t.diameter), h = headOf({ ...t, use: q.use, diameter: t.diameter / k, profile: { ...p, head_height: p.head_height / k, neck_dia: p.neck_dia / k } });
    if (q.use === 'dovetail') assert.ok(h && h.alpha === q.angle && !h.guess && h.rn > 0, what); else assert.equal(!!h, q.neck > 0, what);
  });
});

test('counterbores know their screw', () => every((t, q, metric, mm, what) => { if (q.use === 'counterbore') assert.ok(screwOf({ ...t, diameter: t.diameter / (mm ? 25.4 : 1) }) > 0, what); }));

test('a set goes the way of any list: numbered, beside what is there, and back out of a spreadsheet', async () => {
  const set = SETS.find((q) => q.id === 'steel'), list = toolsOf(set, false, false), more = besides(list, new Set([1, 2, 9]));
  assert.deepEqual(more.map((t) => t.tool), [7, 8, 3, 4, 5, 6]);
  for (const mm of [false, true]) {
    const all = SETS.flatMap((s) => toolsOf(s, false, mm)).map((t, i) => ({ ...t, tool: i + 1 })), r = await readTools('tools.csv', new TextEncoder().encode(sheetOf(all, mm)), mm);
    assert.deepEqual([r.left, r.tools.length], [[], all.length]);
    r.tools.forEach((t, i) => { near(t.diameter, all[i].diameter, t.comment, 2e-5); assert.deepEqual(parseToolCommentProfile(t.comment, 1), { ...parseToolCommentProfile(all[i].comment, 1), cleanComment: parseToolCommentProfile(t.comment, 1).cleanComment }, t.comment); });
  }
});

test('what is said of a set is short and plain, and names nobody', () => {
  assert.ok(SETS.length >= 15 && SETS.length <= 30, `${SETS.length} sets`);
  assert.equal(new Set(SETS.map((s) => s.id)).size, SETS.length);
  for (const s of SETS) {
    assert.ok(groups.some(([g]) => g === s.group) && s.name.length < 40 && s.about.length < 190 && (s.look || '').length < 140, s.id);
    for (const metric of [false, true]) { assert.ok(sizesOf(s, metric).length < 90, sizesOf(s, metric)); const l = toolsOf(s, metric, false).map((t) => `${t.diameter} ${t.comment}`); assert.equal(new Set(l).size, l.length, s.id); }
  }
  const of = (id, metric) => sizesOf(SETS.find((s) => s.id === id), metric);
  assert.deepEqual([of('steel', false), of('drills', false), of('taps', true), of('shoulder', true), of('threadmill', true)],
    ['1/8, 3/16, 1/4, 5/16, 3/8, 1/2 in', '0.04 to 1/2 in', 'M3x0.5, M4x0.7, M5x0.8, M6x1, M8x1.25, M10x1.5, M12x1.75', '10, 16, 20, 25, 30 mm', 'M3+, M5+, M8+, M10+']);
});
