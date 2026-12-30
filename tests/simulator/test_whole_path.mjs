// The ways of the cutter over the finished part at rest: those of all holdings, each where it ran (waysHome() in planner/read-program/ending.js, simulator/whole_path.js, next_stage.js, viewer.js),
// on a pretend graphics card.   node --test tests/simulator/test_whole_path.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { viewRun, programsHere, pause } from '../helpers/view_run.mjs';
import { movesOf } from '../helpers/moves_of.mjs';
import { waysHome } from '../../planner/read-program/ending.js';
import { stationsOf, endedIn, apartIn, at, NONE } from '../../planner/read-program/holdings.js';
import { placesOf } from '../../planner/several-parts/part_places.js';
import { makeWhole } from '../../planner/sides/part_whole.js';
import { keptWhole } from '../../planner/sides/part_whole_text.js';
import { placePart } from '../../planner/part_geom.js';
import { parseToolCommentProfile } from '../../page/tools/tools.js';
import { movedMatrix } from '../../simulator/viewer.js';
import { createWholePath } from '../../simulator/whole_path.js';
import { packMoves, loadAlong, classOf } from '../../planner/speeds-and-feeds/load_along.js';
import { placesFor } from '../../planner/background/load_away.js';

const make = await programsHere(), A = make.plain('curves'), B = make.turned('under_and_front');
const opens = (v, p) => { v.stage.setSource({ ...p.program, made: true, turns: !!p.program.whole }, { home: true, softly: true }); v.stage.goHome(); v.stage.setPart(p.placed, p.placeFor || null); };
/** the view, with all that it is told of lines written down */
async function begun(p = B, more = {}) {
  const v = await viewRun(more), { viewer } = v.stage, [options, others] = [viewer.setSolidOptions, viewer.setOthers];
  v.now = {}; v.fades = [];
  viewer.setSolidOptions = (o) => { Object.assign(v.now, o); if ('pathFade' in o) v.fades.push([o.showPath, o.pathFade]); return options(o); };
  viewer.setOthers = (l) => { v.others = l; return others(l); };
  opens(v, p);
  return v;
}
const there = (v) => v.now.showPath && v.now.pathFade === 0 && (!v.stage.stations.length || v.others.length > 0);
const corners = (l, which = 'ranges') => l.reduce((n, o) => n + o.places.reduce((m, q) => m + q[which].reduce((k, r) => k + r[1], 0), 0), 0);
const linesOf = (s) => (s.points && s.points.length > 1 ? s.points.length - 1 : 1);

// ---------------------------------------------------------------- where they are
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'], [28, 0.25, '[DRILL 118] 1/4'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill']]
  .map(([tool, diameter, comment]) => ({ tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }));
const { part, options } = JSON.parse(fs.readFileSync(new URL('../test-data/parts/part_sides.json', import.meta.url), 'utf8')).under_and_front, own = placePart(part, part.setups[0], 'inch');
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** the finished part as a holding has it */
const partIn = (h) => { const q = placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch'); return Array.from({ length: q.index.length / 3 }, (_v, t) => [0, 1, 2].map((k) => { const i = q.index[t * 3 + k] * 7; return [q.mesh[i], q.mesh[i + 1], q.mesh[i + 2]]; })); };
/** how far the place is from this triangle */
function off(p, [a, b, c]) {
  const n = cross(sub(b, a), sub(c, a)), l = Math.hypot(...n), edge = (u, v) => { const d = sub(v, u), t = Math.max(0, Math.min(1, dot(sub(p, u), d) / (dot(d, d) || 1))); return Math.hypot(...sub(p, u.map((q, i) => q + d[i] * t))); };
  if (l > 1e-12 && [[a, b], [b, c], [c, a]].every(([u, v]) => dot(cross(sub(v, u), sub(p, u)), n) >= 0)) return Math.abs(dot(sub(p, a), n)) / l;
  return Math.min(edge(a, b), edge(b, c), edge(c, a));
}
/** how deep in the finished part a place is, below 0: so far outside of it */
function deep(triangles, p) {
  let inside = 0;
  for (const dir of [[0.8123, 0.4171, 0.4079], [-0.3121, 0.7313, -0.6065], [0.1713, -0.5211, 0.8361]]) {
    let n = 0;
    for (const [a, b, c] of triangles) { const e = sub(b, a), g = sub(c, a), h = cross(dir, g), d = dot(e, h); if (Math.abs(d) < 1e-14) continue; const s = sub(p, a), u = dot(s, h) / d, q = cross(s, e), w = dot(dir, q) / d; if (u >= 0 && w >= 0 && u + w <= 1 && dot(g, q) / d > 0) n += 1; }
    inside += n & 1;
  }
  const near = triangles.reduce((m, t) => Math.min(m, off(p, t)), Infinity);
  return inside > 1 ? near : -near;
}
/** the deepest cutting move of a holding in the finished part, and how close the cutter's middle comes to it */
function held({ segments, triangles }, s, places, parts = [[0, 0, 0]], nearest = () => 0) {
  const cuts = segments.slice(s.from, s.to).filter((q) => q.type !== 'rapid'), few = Math.max(1, Math.floor(cuts.length / 60)), found = cuts.filter((_q, i) => i % few === 0).flatMap((q) => [q.end, q.start.map((v, a) => (v + q.end[a]) / 2)].map((p) => { const home = at(places[nearest(p)], p); return { r: TOOLS.find((t) => t.tool === q.tool).diameter / 2, d: Math.max(...parts.map((o) => deep(triangles, sub(home, o)))) }; }));
  return { deepest: Math.max(...found.map((q) => q.d)), touches: Math.min(...found.map((q) => -q.d - q.r)) };
}
const made = (copies) => { const box = own.bounds, w = makeWhole(part, { ...options, ...(copies ? { copies, block: { min: [...box.min], max: [...box.max] } } : {}), tools: TOOLS, partial: true }), segments = movesOf(w.program), stations = stationsOf({ gcode: w.program, result: { segments } }, JSON.parse(JSON.stringify(keptWhole(w).whole))); return { segments, stations, triangles: partIn(stations[0].h), ended: endedIn(stations), apart: apartIn(stations) }; };

test('each holding\'s cutting moves lie on the finished part or beside it, none in it, and its cutter touches the part; not turned back they went through it', () => {
  const m = made(), { stations, ended, apart } = m, ways = waysHome(stations, ended, apart);
  assert.deepEqual(ways.map((w) => [w.s, w.places.length]), stations.slice(1).map((s) => [s, 1]));
  for (const { s, places } of ways) {
    const { deepest, touches } = held(m, s, places);
    assert.ok(deepest < 0.002, `holding ${s.h.n}: ${deepest} deep in the part`);
    assert.ok(touches < 0.002, `holding ${s.h.n}: ${touches} from the part`);
  }
  assert.ok(ways.some(({ s }) => held(m, s, [NONE]).deepest > 0.02), 'the measure finds what lies wrong');
  // the same turns as the metal's, the other way round
  for (const [i, w] of ways.entries()) { const p = [0.3, -0.2, 0.7], q = at(ended[i], at(w.places[0], p)); assert.ok(q.every((v, a) => Math.abs(v - p[a]) < 1e-9)); }
  assert.deepEqual([waysHome(stations, null), waysHome([], null)], [[], []]);
});
test('several parts: out of one plate each has the ways of its own holding; in a vise each, a holding is laid on every one of them', () => {
  for (const way of [{ way: 'plate', nx: 2, ny: 1, count: 2 }, { way: 'vises', nx: 1, ny: 2, count: 2, stepX: 8, stepY: 8 }]) {
    const m = made(way), { stations, ended, apart } = m, ways = waysHome(stations, ended, apart), lies = placesOf(stations[0].h.copies)[0];
    assert.ok(apart && apart.at.length === 2, way.way);
    assert.equal(ways.length, stations.slice(1).filter((s) => !s.h.fixture).length);
    for (const { s, places } of ways) {
      assert.equal(places.length, way.way === 'plate' ? 1 : 2);
      const { deepest, touches } = held(m, s, places, apart.at.map(([x, y]) => [x + lies[0], y + lies[1], 0]), (p) => (places.length < 2 ? 0 : [0, 1].reduce((a, b) => (Math.hypot(p[0] - places[b].mid[0], p[1] - places[b].mid[1]) < Math.hypot(p[0] - places[a].mid[0], p[1] - places[a].mid[1]) ? b : a))));
      assert.ok(deepest < 0.002 && touches < 0.002, `${way.way}, holding ${s.h.n}, part ${s.part}: ${deepest} deep, ${touches} from it`);
      // (its lines are at the part that it cut)
      if (s.part) { const p = at(places[0], s.box.min.map((v, a) => (v + s.box.max[a]) / 2)), d = apart.at.map((o) => Math.hypot(...sub(p, own.bounds.min.map((v, a) => (v + own.bounds.max[a]) / 2 + o[a] + (lies[a] || 0))).slice(0, 2))); assert.equal(d.indexOf(Math.min(...d)), s.part - 1); }
    }
  }
});
test('the matrix for them: a place of their program is seen where its place here is', () => {
  const M = Float32Array.from([0.3, 0.1, 0, 0, -0.2, 0.4, 0.1, 0, 0, 0.2, -0.5, 0, 0.1, -0.1, 0.2, 1]), pose = { rows: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], shift: [1, 2, 3] }, from = [0.5, 0.2, -1], origin = [2, 1, 0.5], p = [0.7, -0.3, 0.4];
  const seen = (m, q) => [0, 1, 2, 3].map((i) => m[i] * q[0] + m[4 + i] * q[1] + m[8 + i] * q[2] + m[12 + i]), a = seen(movedMatrix(M, pose, from, origin), sub(p, from)), b = seen(M, sub(at(pose, p), origin));
  assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-5), `${a}, not ${b}`);
});

// ---------------------------------------------------------------- when they are there
test('at rest the ways of all holdings are over the finished part, softly; with the button off none, and in a picture that is kept none', async () => {
  const v = await begun(), { segments } = B.program.result, { stations } = v.stage;
  await v.until(() => there(v));
  assert.equal(v.stage.home, true);
  assert.equal(corners(v.others), 2 * segments.slice(stations[1].from).reduce((n, s) => n + linesOf(s), 0), 'every line of the later holdings, once');
  // (what the metal hides is not drawn: it was a tangle)
  assert.equal(v.now.through, 0);
  const seen = v.fades.slice(v.fades.findIndex(([, f]) => f < 1)).map(([, f]) => f);
  assert.ok(seen.length > 4 && seen.every((f, i) => !i || (f <= seen[i - 1] && seen[i - 1] - f < 0.34)), seen.join(' '));
  const drawn = () => { v.card.draws.length = 0; v.stage.viewer.redraw(); return v.card.draws.reduce((n, d) => n + (d.heavy ? 0 : d.verts), 0); }, all = drawn();
  v.stage.setPath(false); await v.frames(2);
  assert.equal(v.now.showPath, false);
  assert.ok(all - drawn() >= corners(v.others) + 2 * stations[0].to, 'they are off');
  v.stage.setPath(true); await v.frames(1);
  assert.deepEqual([there(v), drawn()], [true, all], 'on again at once');
  // a picture for the library, the setup sheet, a share: clean
  v.card.draws.length = 0; const at0 = v.fades.length;
  assert.ok(v.stage.picture());
  assert.equal(v.now.showPath, true);
  const redraw = v.stage.viewer.redraw, shot = []; v.stage.viewer.redraw = (full) => { if (full) shot.push(v.now.showPath); return redraw(full); };
  v.stage.picture(); assert.deepEqual(shot, [false]); assert.ok(v.fades.length >= at0);
  await v.frames(3); assert.equal(there(v), true, 'and in the view they never went');
  // in the middle of the program there are those of its holding alone, as ever
  v.stage.scrubTo(0.2); await v.frames(2);
  assert.deepEqual([v.others.length, v.now.showPath, v.now.pathFade, v.now.through], [0, true, 0, 1]);
  assert.deepEqual(v.card.wrong, []);
});
test('at the end of the time line: none while the part turns over, then they come softly, never for one picture at once; nobody waits for them', async () => {
  const v = await begun(); await v.until(() => there(v));
  const { end } = v.stage.shown, on = (s) => { v.stage.scrubTo(end.at + s * (1 - end.at)); };
  v.stage.scrubTo(0.5); await v.frames(2);
  for (const s of [0.3, 0.6, 0.95]) { on(s); await v.frames(2); assert.deepEqual([v.stage.out, v.now.showPath, v.others.length], [true, false, 0]); }
  v.fades.length = 0; const redraw = v.stage.viewer.gl; assert.ok(redraw);
  v.stage.goHome(); await v.frames(1);
  assert.deepEqual([v.now.showPath, v.now.pathFade > 0.8, v.others.length > 0], [true, true, true], 'they are written already');
  await v.until(() => there(v), 1500);
  const faded = v.fades.filter(([p]) => p).map(([, f]) => f); assert.ok(faded.every((f, i) => !i || f <= faded[i - 1]), faded.join(' '));
  // dragged there from the middle of the program, without the stretch
  v.stage.scrubTo(0.3); await v.frames(2); v.stage.goHome(); await v.frames(1);
  assert.ok(v.now.pathFade > 0.8);
  // less motion: at once
  const still = await begun(B, { stage: { still: () => true } });
  await still.until(() => there(still)); assert.ok(still.fades.every(([, f]) => f === 0 || f === 1));
});
test('a part that turns round when it is opened: the lines come after that, and those that were there already go first', async () => {
  const v = await viewRun(), said = [], was = v.stage.viewer.setSolidOptions; v.stage.viewer.setSolidOptions = (o) => { if ('pathFade' in o) said.push([v.stage.moves, o.showPath, o.pathFade]); return was(o); };
  opens(v, B); v.stage.greet();
  await v.until(() => v.stage.moves, 6000);
  assert.ok(said.filter(([m, p]) => !m && p).every(([, , f]) => f === 1), 'not for a moment before');
  assert.ok(said.filter(([m]) => m).every(([, p]) => !p));
  v.stage.settle(); await v.until(() => !v.stage.moves && said.at(-1)[1] && said.at(-1)[2] === 0, 4000);
  const after = said.slice(said.findLastIndex(([, p]) => !p) + 1).map(([, , f]) => f); assert.ok(after[0] > 0.8, `not for one picture at once: ${after.slice(0, 4)}`);
  // (with the button pressed on the way, too)
  v.stage.setPath(false); await v.frames(3); v.stage.greet(); await v.until(() => v.stage.moves, 6000); v.stage.setPath(true); said.length = 0; v.stage.settle(); await v.until(() => !v.stage.moves && said.at(-1)[1] && said.at(-1)[2] === 0, 4000);
  assert.ok(said.find(([, p]) => p)[2] > 0.8);
  said.length = 0; v.stage.greet();
  await v.until(() => v.stage.moves, 6000);
  const before = said.filter(([m, p]) => !m && p).map(([, , f]) => f);
  assert.ok(before.length > 4 && before.at(-1) === 1 && before.every((f, i) => !i || f >= before[i - 1]), before.join(' '));
});
test('one holding: its lines stay over the part from the last cut to its rest, without the vise, and a marked cut keeps it there', async () => {
  const v = await begun(A); await v.until(() => there(v));
  assert.deepEqual([v.stage.home, v.stage.alone], [true, true]);
  await v.until(() => v.now.through === 0);
  const { end } = v.stage.shown; v.fades.length = 0;
  for (let i = 0; i <= 10; i += 1) { v.stage.scrubTo(end.at - 0.001 + (1 - end.at) * i / 10); await v.frames(2); assert.deepEqual([v.now.showPath, v.now.pathFade, v.now.linesStay], [true, 0, true]); }
  v.stage.goHome(); await v.frames(3);
  assert.ok(v.fades.every(([p, f]) => p && f === 0), JSON.stringify(v.fades));
  v.stage.mark([A.program.result.segments.find((s) => s.type !== 'rapid').line], true); v.stage.onlyMarked(true); await v.frames(3);
  assert.deepEqual([v.stage.alone, v.now.showPath, v.now.faint], [true, true, true]);
});

// ---------------------------------------------------------------- which one it is
test('a press on a line of another holding goes to that very cut; the cutter\'s load and a cut marked in the list are there, too', async () => {
  const v = await begun(B, { stage: {} }), { segments } = B.program.result, { stations } = v.stage, told = [];
  await v.until(() => there(v));
  v.stage.onPick((line, place) => told.push([line, place]));
  const ways = waysHome(stations, endedIn(stations)), { viewer } = v.stage;
  let hits = 0;
  for (const { s, places: [pose] } of ways) for (let i = s.from; i < s.to; i += 1) {
    const m = segments[i], mid = m.start.map((q, a) => (q + m.end[a]) / 2), home = at(pose, mid);
    if (m.type === 'rapid' || Math.hypot(...sub(m.end, m.start)) < 0.3) continue;
    // (there may be another one right behind it)
    const [x, y] = viewer.placeOf(home), here = segments.filter((q, k) => { if (q.type === 'rapid') return false; const st = stations.find((z) => k >= z.from && k < z.to), w = ways.find((z) => z.s === st), P = [q.start, q.end].map((p) => viewer.placeOf(w ? at(w.places[0], p) : p)), d = sub([...P[1], 0], [...P[0], 0]), t = Math.max(0, Math.min(1, ((x - P[0][0]) * d[0] + (y - P[0][1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); return Math.hypot(P[0][0] + d[0] * t - x, P[0][1] + d[1] * t - y) < 0.5; }).map((q) => Number(q.line));
    told.length = 0; for (const e of ['pointerdown', 'pointerup']) viewer.canvas.fire(e, { offsetX: x, offsetY: y, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse' });
    if (told[0][1] && told[0][1].seen) continue;          // (the part is in front of it or behind it: that is pressed)
    assert.ok(here.includes(told[0][0]), `move ${i} of holding ${s.h.n}, line ${m.line}: ${told[0][0]}`); const by = stations.find((z) => segments.slice(z.from, z.to).some((q) => Number(q.line) === told[0][0])); assert.equal(told[0][1].h, by.h); if (by === s) hits += 1;
  }
  assert.ok(hits > 2, `${hits}`);
  // the load of the cutter: every holding has its colors, and the place on a line says which move it is
  const tools = Object.entries(B.program.tool_table).map(([n, d]) => ({ tool: Number(n), diameter: d, comment: 'end mill', profile: {} })), found = loadAlong({ moves: await packMoves(segments), places: await placesFor({ segments, workpiece: B.program.workpiece, stations }), tools, material: 'aluminum' }), load = { ...found, kind: Uint8Array.from(found.load, classOf) };
  v.stage.setLoad(load, true); await v.frames(2); await v.until(() => there(v));
  const own1 = (k) => (segments[k].type !== 'rapid' && linesOf(segments[k]) === 1 ? load.first[k + 1] - load.first[k] : linesOf(segments[k]));
  assert.equal(corners(v.others), 2 * segments.reduce((n, _s, k) => n + (k >= stations[1].from ? own1(k) : 0), 0));
  let looked = 0, right = 0;
  for (const { s, places: [pose] } of ways) for (let i = s.from; i < s.to; i += 1) { const m = segments[i]; if (m.type === 'rapid' || Math.hypot(...sub(m.end, m.start)) < 0.2) continue; const [x, y] = viewer.placeOf(at(pose, m.start.map((q, a) => (q + m.end[a]) / 2))), q = v.stage.loadAt(x, y); if (!q) continue; looked += 1; if (q.i === i) { right += 1; assert.ok(Math.abs(q.t - 0.5) < 0.05); } }
  assert.ok(right > 3 && looked >= right, `${right} of ${looked}`);
  v.stage.setLoad(load, false); await v.frames(2); await v.until(() => there(v));
  // marked in the list, with the tool path on and off
  const s = stations[2], m = segments.slice(s.from, s.to).find((q) => q.type !== 'rapid'), many = 2 * segments.slice(s.from, s.to).filter((q) => q.line === m.line).reduce((n, q) => n + linesOf(q), 0);
  v.stage.mark([m.line], true); await v.frames(2);
  assert.deepEqual([corners(v.others, 'marked'), corners(v.others.slice(1), 'marked')], [many, many]);
  v.stage.setPath(false); await v.frames(2); assert.deepEqual([v.now.showPath, v.now.showHighlight, corners(v.others, 'marked')], [false, true, many]);
  v.stage.mark([]); await v.frames(2); assert.equal(v.now.showHighlight, false);
  assert.deepEqual(v.card.wrong, []);
});

// ---------------------------------------------------------------- what it takes
test('a long program: they are written in small bites, all of each line, 40 bytes a line, and given back with the program', async () => {
  const gl = { ARRAY_BUFFER: 1, STATIC_DRAW: 2, live: 0, createBuffer() { this.live += 1; return { data: null }; }, deleteBuffer() { this.live -= 1; }, bindBuffer(_t, b) { this.b = b; }, bufferData(_t, n) { this.b.data = new Uint8Array(n); }, bufferSubData(_t, at1, d) { bites.push(d.length); this.b.data.set(d, at1); } }, bites = [];
  let list = []; const path = createWholePath({ gl, setOthers: (l) => { list = l; }, colourOf: (s) => (s.type === 'rapid' ? [0.5, 0.5, 0.5] : [1, 0, 0.2]) });
  // (a round move with more lines than one bite, too)
  const round = Array.from({ length: 4501 }, (_v, i) => [Math.cos(i / 50), Math.sin(i / 50), -i / 1e4]), segments = Array.from({ length: 30000 }, (_v, i) => ({ type: i % 10 ? 'feed' : 'rapid', tool: 1, line: i, start: [i / 1000, 0, 0], end: [(i + 1) / 1000, 1, 0] }));
  segments[20000] = { type: 'feed', tool: 1, line: 20000, start: round[0], end: round.at(-1), points: round };
  const s = { h: { n: 2 }, k: 1, from: 100, to: 30000, box: { min: [0, 0, -1], max: [2, 2, 0] } }, stations = [{}, s];
  path.set(stations, () => [{ s, places: [{ ...NONE, mid: [0, 0] }] }], segments, null); path.show(true);
  let t = 0, n = 0; while (!path.more(0, () => (t += 1))) { n += 1; assert.equal(list.length, 0, 'not a part of them'); }
  assert.ok(n > 10 && Math.max(...bites) <= 80000, `${n} bites, ${Math.max(...bites)}`);
  const lines = 29900 - 1 + 4500, { data } = gl.b; assert.deepEqual([data.length, corners(list), bites.reduce((a, b) => a + b, 0)], [lines * 40, 2 * lines, lines * 40]);
  const f = new Float32Array(data.buffer), corner = (i) => [f[i * 5] + 1, f[i * 5 + 1] + 1, f[i * 5 + 2] - 0.5, f[i * 5 + 3]], near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-4), first = 2 * (20000 - 100);
  assert.ok(near(corner(first).slice(0, 3), round[0]) && near(corner(first + 8999).slice(0, 3), round.at(-1)) && near(corner(first + 9000).slice(0, 3), segments[20001].start) && near(corner(2 * lines - 1).slice(0, 3), segments.at(-1).end));
  let far = 0; for (let i = 1; i < round.length; i += 1) far += Math.hypot(...sub(round[i], round[i - 1])); assert.ok(Math.abs(corner(first + 8999)[3] - far) < 0.01, 'the dashes of a rapid go on over the bites');
  assert.deepEqual([...data.subarray(16, 20), ...data.subarray(56, 60)], [127, 127, 127, 255, 255, 0, 51, 0]);
  path.set(stations, () => assert.fail('they are there'), segments, null);
  path.drop(); assert.deepEqual([gl.live, list.length, path.ready], [0, 0, false]);
});
test('one part after the other, and a view that is taken away and comes back: the lines are there, and nothing of the ones before is kept', async () => {
  const v = await begun(); await v.until(() => there(v));
  const buffers = v.card.count().Buffer;
  for (let i = 0; i < 3; i += 1) { opens(v, A); await v.until(() => there(v)); assert.equal(v.others.length, 0); opens(v, B); await v.until(() => there(v)); }
  assert.ok(v.card.count().Buffer <= buffers + 1, `${v.card.count().Buffer}, not ${buffers}`);
  v.card.lose(); await pause(5); await v.frames(3); v.card.restore(); await pause(20);
  await v.until(() => v.stage.life === 'here' && there(v));
  assert.deepEqual(v.card.wrong, []);
});
test('one holding: how much of the lines is seen through the metal goes by whether the part rests, whichever way it came there', async () => {
  const v = await begun(A), s = v.stage, settled = async () => { await v.until(() => there(v)); const end = performance.now() + 700; while (performance.now() < end) await v.frames(2, 4); return [v.now.through, Math.round(v.now.rapids * 1e6) / 1e6]; }, REST = [0, 0.3], CUT = [1, 1];
  assert.deepEqual(await settled(), REST);
  for (const back of [() => s.goHome(), () => s.scrubTo(null), async () => { s.scrubTo(0.2); await v.frames(1); s.scrubTo(0.9); await v.frames(1); s.goHome(); }, async () => { s.atMachine = true; await v.frames(3); s.atMachine = false; s.goHome(); }]) {
    s.scrubTo(0.5); assert.deepEqual(await settled(), CUT);
    await back(); assert.deepEqual(await settled(), REST);
  }
});
test('a cut of a later holding stays marked when the display takes the view away and gives it back', async () => {
  const v = await begun(); await v.until(() => there(v));
  const s = v.stage.stations.at(-1), line = B.program.result.segments.slice(s.from, s.to).find((q) => q.type !== 'rapid').line;
  v.stage.mark([line]); await v.frames(3);
  const n = corners(v.others, 'marked'); assert.ok(n > 0);
  v.card.lose(); await pause(5); await v.frames(3); v.others = []; v.card.restore(); await pause(20);
  await v.until(() => v.stage.life === 'here' && there(v));
  assert.equal(corners(v.others, 'marked'), n);
});
