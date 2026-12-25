// The same part with the same options gets the same program, to the letter: whatever the clock says, whatever was planned before in the same process, in a
// new one and in the page's worker. And what is taken from the shelf while a part is planned again is what working it out again gives.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeProgram, budget, SEARCH } from '../../planner/part_make.js';
import { fewerTools, totalOf, toolsIn } from '../../planner/other-ways/part_fewer.js';
import { spend, spent } from '../../planner/part_effort.js';
import { Shelf, Sum } from '../../planner/part_shelf.js';
import { distances, dropper, alone } from '../../planner/surfaces/part_surface.js';
import { freshPart, placePart } from '../../planner/part_geom.js';
import { afresh, kept, setReached, clearedUnder, findPockets, fence, rings, checkPath } from '../../planner/pockets/part_pockets.js';
import { spaceOf, reachOf } from '../../planner/pockets/part_rough.js';
import { lightPocket } from '../../planner/pockets/part_adaptive.js';
import { nearestOn } from '../../planner/pockets/part_offset.js';
import { planPart, writeProgram, cleanCam } from '../../planner/part_program.js';
import { joined } from '../../planner/several-parts/part_nest.js';
import { withoutShared } from '../../planner/several-parts/part_shared.js';

const HERE = new URL('.', import.meta.url), FIXTURE = (n) => { const all = JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8')); return { edges: [], ...(all.part || all) }; };
const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill, 0.75 loc'], [4, 0.25, '1/4 carbide end mill, 1.5 loc'], [7, 0.5, '1/2 end mill'], [15, 0.25, '[DRILL 118] 1/4 drill'], [16, 0.201, '[DRILL 118] #7'], [18, 0.25, '1/4-20 tap'], [22, 0.5, '[CHAMFER 90] spot drill'],
  [31, 0.25, '[BALL] 1/4 ball end mill'], [32, 0.125, '[BALL] 1/8 ball end mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment })), machine = { rapid: 100, accel: 10, change: 3 };
/** a plate with clamps on the way round it */
const held = (name, rim, up) => { const part = { ...FIXTURE(name), holding: [] }, { min, max } = placePart(part, part.setups[0], 'inch').bounds, y = (min[1] + max[1]) / 2; return [part, { block: { min: [min[0] - rim, min[1] - rim, min[2]], max: [max[0] + rim, max[1] + rim, max[2] + up] }, clamps: { size: [0.5, 0.75, 0.5], at: [[min[0] - rim + 0.125, y], [max[0] + rim - 0.125, y]], second: { at: null } } }]; };
/** the jobs: one part, one with curved faces, clamps moved halfway, several on a plate, several in vises, and a plate of different parts */
const JOBS = () => {
  const screws = FIXTURE('part_screws'), [clamped, clamps] = held('part_screws', 0.3, 0.05), nest = joined([{ name: 'one', res: thick(screws) }, { name: 'other', res: thick(FIXTURE('part_pads')) }], 'inch');
  return [['one part', screws, {}], ['curved faces', FIXTURE('part_bay'), { partial: true }], ['conversational', FIXTURE('part_pockets'), { out: 'dp' }], ['clamps moved halfway', clamped, clamps], ['copies on a plate', screws, { partial: true, fast: false, copies: { way: 'plate', count: 4, nx: 2, ny: 2 } }],
    ['copies in vises', screws, { copies: { way: 'vises', count: 2, nx: 2, ny: 1, stepX: 9 } }], ['a plate of different parts', nest, { partial: true, fast: false, nest: { parts: [{ count: 2, only: true }, { count: 1, only: true }] } }]].map(([name, part, o]) => [name, part, { tools: TOOLS, material: 'aluminum', maxRpm: 6000, machine, ...o }]);
};
/** without what a plate can't have */
function thick(part) { return { ...part, holding: [], notes: part.notes || [], setups: [{ name: 'top', face: '+Z', origin: 'corner' }] }; }
const all = (m) => JSON.stringify([m.ok, m.program, m.errors, m.warnings, m.tools, m.cuts, m.list, m.fewer]);

const short = (text) => createHash('sha256').update(text).digest('hex');
// (in a process of its own: only that)
if (process.argv[2] === 'plan') { fs.writeSync(1, JOBS().map(([, part, o]) => short(all(makeProgram(part, o)))).join(' ')); process.exit(0); }

const first = JOBS().map(([, part, o]) => all(makeProgram(part, o)));
test('these jobs are programs, and tools are saved in some of them', () => {
  JOBS().forEach(([name], i) => { const [ok, program, errors] = JSON.parse(first[i]); assert.ok(ok && program.length > 500, `${name}: ${errors}`); });
  assert.ok(first.filter((t) => (JSON.parse(t)[7] || {}).changes > 0).length > 1);
});

test('a clock that runs slower, quicker or jumps changes nothing', () => {
  const [now, date, random] = [performance.now, Date.now, Math.random];
  for (const [name, clock] of [['100 times slower', (t) => t / 100], ['100 times quicker', (t) => t * 100], ['jumps', (() => { let n = 0; return (t) => t + ((n += 1) % 3 ? 0 : 6e4 * n); })()]]) {
    const t0 = now.call(performance);
    performance.now = () => clock(now.call(performance) - t0);
    Date.now = () => 1.7e12 + clock(now.call(performance) - t0);
    Math.random = () => 0.5;
    try { JOBS().forEach(([job, part, o], i) => assert.ok(all(makeProgram(part, o)) === first[i], `${job}, a clock that is ${name}`)); } finally { performance.now = now; Date.now = date; Math.random = random; }
  }
});

test('nor does what was planned before: the same parts again and in another order, and what is planned is not written into them', () => {
  const jobs = JOBS(), was = jobs.map(([, part]) => JSON.stringify(part));
  for (const i of [6, 2, 0, 4, 3, 0]) { const [job, part, o] = jobs[i]; assert.ok(all(makeProgram(part, o)) === first[i], job); }
  // with other choices in between
  const [, part, o] = jobs[0];
  makeProgram(part, { ...o, few: false, fast: false });
  makeProgram(part, { ...o, tools: TOOLS.slice(0, 9), maxRpm: 3000 });
  assert.ok(all(makeProgram(part, o)) === first[0]);
  jobs.forEach(([job, p], i) => assert.ok(JSON.stringify(p) === was[i], job));
});

test('a new process gives the same', () => {
  const r = execFileSync(process.execPath, [fileURLToPath(import.meta.url), 'plan']).toString().split(' ');
  JOBS().forEach(([job], i) => assert.equal(r[i], short(first[i]), job));
});

test('and the page\'s worker, a new one and one that has worked before', async () => {
  const told = [];
  globalThis.self = { postMessage: (m) => { if (m.share === undefined) told.push(structuredClone(m)); } };
  try {
    await import('../../planner/background/make_worker.js');
    for (const round of [1, 2]) JOBS().forEach(([job, part, o], i) => {
      if (round > 1 && i === 1) return;
      // (as it comes over from the page: its points in typed lists)
      self.onmessage({ data: structuredClone({ id: i, what: 'makeProgram', args: [{ ...part, ...(part.nest ? {} : { verts: Float64Array.from(part.verts), tris: Uint32Array.from(part.tris) }) }, o] }) });
      const { id, done, error } = told.pop();
      assert.equal(id, i);
      assert.ok(!error && all(done) === first[i], `${job}, the ${round}. time: ${error}`);
    });
  } finally { delete globalThis.self; }
});

test('nothing the planner is made of asks what time it is, or rolls dice', () => {
  const seen = new Set(), todo = ['part_make.js', 'make_worker.js'];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const text = fs.readFileSync(fileNamed(f), 'utf8');
    for (const [, name] of text.matchAll(/^import .*?from '\.\.?\/(?:[^']*\/)?([^'/]+)'/gms)) todo.push(name);
    if (f === 'make_worker.js') continue;           // (it tells the page how far it is, not too often)
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/ .*$/gm, '');
    assert.ok(!/\bperformance\b|\bDate\b|Math\.random|crypto\b|hrtime|setTimeout|setInterval/.test(code), `${f}: ${(/.*(?:\bperformance\b|\bDate\b|Math\.random|crypto\b|hrtime|setTimeout|setInterval).*/.exec(code) || [''])[0].trim().slice(0, 100)}`);
  }
  assert.ok(seen.size > 25 && seen.has('part_fewer.js') && seen.has('part_nest_make.js'), [...seen].join());
});

test('each try with other tools is what a planning from nothing gives', () => {
  let n = 0;
  for (const name of ['part_pockets', 'part_curves', 'part_fillet', 'part_pads', 'part_screws', 'part_bay']) {
    makeProgram(FIXTURE(name), { tools: TOOLS, material: 'aluminum', machine, partial: true, twin: (again, whole) => { n += 1; assert.ok(again === whole, `${name}, try ${n}`); } });
  }
  assert.ok(n > 12, `${n} tries`);
  const [part, o] = held('part_screws', 0.3, 0.05);
  makeProgram(part, { tools: TOOLS, machine, ...o, twin: (again, whole) => { n += 1; assert.ok(again === whole, 'clamps'); } });
});

test('a plan of the page is the same when others were made of the same part before it', () => {
  const part = FIXTURE('part_curves'), setup = part.setups[0], bounds = placePart(part, setup, 'inch').bounds, cam = (o) => cleanCam({ material: 'aluminum', ...o }, 'x');
  const plan = (p, o, tools = TOOLS.map((t) => ({ ...t, profile: { shape: /BALL/.test(t.comment) ? 'ball' : /DRILL/.test(t.comment) ? 'drill' : /CHAMFER/.test(t.comment) ? 'chamfer' : 'flat', tip_angle: /DRILL/.test(t.comment) ? 118 : /CHAMFER/.test(t.comment) ? 90 : 0 } }))) => writeProgram(planPart(p, p.setups[0], bounds, tools, cam(o), null), p, p.setups[0], cam(o));
  const o = { over: {} }, alone1 = plan(freshPart(part), o);
  for (const other of [{ fast: false }, { finish: 'quick' }, { material: 'steel' }, { over: { outline: { tool: 3 } } }, { over: { edge: { tool: 1 } } }]) plan(part, other);
  assert.ok(plan(part, o) === alone1);
});

test('work is counted, and the search ends by that', () => {
  const from = spent();
  makeProgram(FIXTURE('part_pockets'), { tools: TOOLS, machine });
  const one = spent() - from;
  makeProgram(FIXTURE('part_pockets'), { tools: TOOLS, machine });
  assert.equal(spent() - from, 2 * one);
  assert.ok(one > 1e5 && Number.isInteger(one));
  // a first try always, others as long as there is some of it left, and none goes on for ever
  const b = budget(100), asked = [];
  for (let i = 0; i < 9 && b.may(); i++) { asked.push(i); spend(24); b.watch(); }
  assert.deepEqual(asked, [0, 1, 2, 3, 4]);
  assert.equal(b.over(), false);
  spend(60);
  assert.ok(b.over());
  assert.throws(() => b.watch(), (e) => b.broke(e));
  const T = [1, 2, 3].map((tool) => ({ tool, diameter: tool / 4, use: 'mill' })), plan = { errors: [], left: [], cuts: T.map((t) => ({ key: `cut ${t.tool}`, tool: t, choices: T, notes: [] })) };
  let made = 0;
  const r = fewerTools(plan, {}, { change: 2, clock: () => ({ minutes: 1, changes: 3 }), again: () => { made += 1; return plan; }, may: () => made < 2 });
  assert.equal(made, 2);
  assert.equal(r.tries, 2);
  assert.ok(SEARCH.second <= SEARCH.all && SEARCH.all < SEARCH.start);
});

test('what two plans are held against each other by is one number, and a plan\'s tools are known for it', () => {
  const t = { tool: 4 }, plan = { cuts: [{ tool: t }, { tool: { tool: 2 }, skip: true }, { tool: null }, { tool: { tool: 9 } }, { tool: t }] };
  assert.equal(totalOf(plan, { minutes: 10, changes: 2 }, { change: 1.5 }), 13);
  assert.deepEqual(toolsIn(plan).map((q) => q.tool), [4, 9]);
});

test('how far each square is from the nearest marked one, held against a look at all of them', () => {
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let n = 0; n < 60; n++) {
    const nx = 1 + Math.floor(rnd() * 22), ny = 1 + Math.floor(rnd() * 22), mark = new Uint8Array(nx * ny), at = [];
    for (let c = 0; c < mark.length; c++) if (rnd() < [0, 0.02, 0.2, 0.7][n % 4]) { mark[c] = 1; at.push([c % nx, Math.floor(c / nx)]); }
    const d = distances(mark, nx, ny, 0.1);
    for (let c = 0; c < d.length; c++) assert.equal(d[c], at.length ? Math.fround(Math.sqrt(Math.min(...at.map(([i, j]) => (i - c % nx) ** 2 + (j - Math.floor(c / nx)) ** 2))) * 0.1) : Infinity);
  }
});

test('a shelf gives what was put there, and lets go of what was not asked for the longest', () => {
  const s = new Shelf(3), made = [], get = (k) => s.get(k, () => { made.push(k); return { k }; });
  const a = get('a');
  get('b'); get('c');
  assert.equal(get('a'), a);
  get('d');                                   // (b goes)
  assert.equal(get('a'), a);
  get('b');
  assert.deepEqual(made, ['a', 'b', 'c', 'd', 'b']);
  s.get('big', () => 1, 50);                  // too big for it: only that one stays, until the next
  assert.equal(s.at.size, 1);
  const sum = (...v) => { const q = new Sum(); for (const x of v) q.add(x); return String(q); };
  assert.equal(sum(1, 2.5, undefined), sum(1, 2.5, undefined));
  assert.equal(new Set([sum(1, 2), sum(2, 1), sum(1), sum(1, 2, 0), sum(1, 2 + 1e-15), sum(), sum(undefined, 2)]).size, 7);
  assert.notEqual(String(new Sum().map(Float32Array.of(1, 2, 3))), String(new Sum().map(Float32Array.of(1, 3, 2))));
  assert.equal(String(new Sum().path([{ g: 1, x: 1, y: 2, z: 3, f: 'cut' }])), String(new Sum().path([{ g: 1, x: 1, y: 2, z: 3, f: 'slot' }])));
});

test('what is kept of a pocket is used again only when it would find there what it found the first time', () => {
  const p = { walls: [], cells: [1], cellAt: () => 0, bounds: { x0: 0, y0: 0, x1: 9, y1: 9 }, traced: { yes: false } }, ring = (x) => [[{ cx: x, cy: 4, r: 1, a0: 0, sw: 2 * Math.PI }]];
  let runs = 0;
  const ask = () => kept([p], 'k', () => { runs += 1; return clearedUnder(p, 0.5, 4, 4, 0.1); });
  afresh(p);
  assert.equal(ask(), true);
  assert.equal(ask(), true);
  assert.equal(runs, 1);
  setReached(p, 0.5, ring(20));             // a cutter that went round somewhere else
  assert.equal(ask(), false);
  assert.equal(runs, 2);
  afresh(p);
  assert.equal(ask(), true);
  assert.equal(runs, 2);
  // and what it left behind is there again
  const go = () => kept([p], 'round', () => { setReached(p, 0.5, ring(4)); p.traced.yes = true; return 7; });
  go();
  const was = p.reached[0];
  afresh(p);
  assert.equal(p.traced.yes, false);
  assert.equal(go(), 7);
  assert.equal(p.reached[0], was);
  assert.equal(p.traced.yes, true);
});

test('nor when the curves of another cutter, nearly as far off the walls, would be found before its own', () => {
  const ring = (x) => [[{ cx: x, cy: 4, r: 1, a0: 0, sw: 2 * Math.PI }]], pocket = () => ({ walls: [], cells: [1], cellAt: () => 0, bounds: { x0: 0, y0: 0, x1: 9, y1: 9 }, traced: { yes: false } });
  const work = (p) => { setReached(p, 0.25, ring(4)); return clearedUnder(p, 0.2497, 4, 4, 0.1); }, p = pocket(), q = pocket();
  afresh(p);
  assert.equal(kept([p], 'k', () => work(p)), true);
  // now one that went round somewhere else, 0.0006 nearer to the walls
  for (const o of [p, q]) { afresh(o); setReached(o, 0.2494, ring(20)); }
  assert.equal(kept([p], 'k', () => work(p)), work(q));
  assert.deepEqual(p.reached.map((r) => r.d), q.reached.map((r) => r.d));
  // and again: both ways are kept now
  afresh(p);
  assert.equal(kept([p], 'k', () => assert.fail('it is kept')), true);
});

test('what is kept for a length is that length\'s own, not what one nearly the same got before it', () => {
  // the curves a cutter goes round, for the same distance added up in two ways: a last bit apart
  const pockets = () => { const part = freshPart(FIXTURE('part_pockets')); return findPockets(part, part.setups[0]); }, [was, fresh] = [pockets(), pockets()], a = 0.11155999999999998, b = 0.11155999999999999;
  let n = 0;
  was.forEach((p, i) => { const ask = (q, d) => { try { return JSON.stringify(rings(q, fence(q, d, d - 0.01), d)); } catch (e) { return e.message; } }; ask(p, a); const r = ask(p, b); if (r.length > 100) n += 1; assert.equal(r, ask(fresh[i], b), `pocket ${i + 1}`); });
  assert.ok(n > 1);
  // what a cutter gets at, for two that are nearly as wide: here one more row of squares is just too near a wall for the wider one
  const place = () => spaceOf({ x0: 0, y0: 0, x1: 2, y1: 1.3 }, (x, y) => x > 0 && y > 0 && x < 2 && y < 1.3 && Math.hypot(x - 0.8, y - 0.6) > 0.3 && y < 0.55 + 0.5 * x, () => true), s = place();
  for (const D of [0.2415, 0.24154]) assert.deepEqual(reachOf(s, D), reachOf(place(), D), `${D}`);
  // (and no two answers can have the same box for their numbers: see there)
  assert.ok(reachOf(s, 0.2415) instanceof Float64Array);
});

test('the ring that clears the walls of an open pocket once more does not go round in the air, whatever the last bit of its distance is', () => {
  // the ring over the open sides is 0.001 further off than the walls': that was just what was asked, so a last bit decided whether it was cut too
  const part = freshPart(FIXTURE('part_deep')), p = findPockets(part, part.setups[0])[0], b = p.bounds, D = 0.5, fin = 0.01;
  for (const e of [0, 1e-13, -1e-13]) {
    const path = lightPocket(p, { from: 0, top: 0, gap: 0.1, clear: 0.5, ramp: 0.05, tool: D, fin: fin + e, bite: 0.03, layer: 1, quick: 60, next: D, stock: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } });
    let n = 0;
    path.forEach((m, i) => { const w = path[i - 1], far = () => Math.min(...p.walls.map((q) => nearestOn(q, (m.x + w.x) / 2, (m.y + w.y) / 2).d)) - D / 2 - fin; if (m.g === 1 && m.x !== undefined && w.x !== undefined && Math.hypot(m.x - w.x, m.y - w.y) > 2 && Math.abs(far() - 1e-3) < 1e-4) n += 1; });
    assert.equal(n, 0, `${e}`);
  }
});

test('a ball that lies on two faces alike says the same one, whatever it was let down on before', () => {
  // two squares that meet at x = 1, both flat
  const quad = (x0, x1) => [x0, 0, 0, x1, 0, 0, x1, 1, 0, x0, 0, 0, x1, 1, 0, x0, 1, 0], drop = dropper({ tri: Float64Array.from([...quad(0, 1), ...quad(1, 2)]), faces: [{ index: 3, t0: 0, t: 2 }, { index: 5, t0: 2, t: 2 }], X0: 0, Y0: 0, X1: 2, Y1: 1 });
  const face = () => alone(drop, () => drop(1, 0.5, 0.1).face), a = face();
  for (const x of [0.2, 1.8, 0.9, 1.1]) { drop(x, 0.5, 0.1); assert.equal(face(), a); }
  drop(1.3, 0.5, 0.1);
  face();
  assert.equal(drop(1, 0.5, 0.1).face, 5, 'what comes after it goes on where it was');
});

test('what is counted only grows, and by whole numbers', () => {
  const from = spent();
  for (const n of [3, 2.7, -5, NaN, 0, 3e9]) spend(n);
  assert.equal(spent() - from, 3 + 2 + 3e9);
});

test('the slots that parts on a plate share are counted too, and worked out once for one way round', () => {
  // round 4 x 3 in four layers: the search for fewer tools works this out again for each try, seconds of it on a real part, and it was not counted
  const corners = [[4.25, -0.25], [4.25, 3.25], [-0.25, 3.25], [-0.25, -0.25]], way = () => [{ g: 0, x: -0.25, y: -0.25 }, ...[-0.1, -0.2, -0.3, -0.4].flatMap((z) => [{ g: 1, z, f: 'down' }, ...corners.map(([x, y]) => ({ g: 1, x, y, z, f: 'slot' }))]), { g: 0, z: 0.5 }];
  const o = { R: 0.25, box: { x0: 0, y0: 0, x1: 4, y1: 3 }, step: [4.5, 3.5], gap: [0.5, 0.5], n: [2, 2], top: 0, clear: 0.5, feed: 20 }, path = way(), cost = (p) => { const from = spent(), r = withoutShared(p, o); return [spent() - from, r]; };
  const [first, a] = cost(path), [again, b] = cost(path), [other, c] = cost(way());
  assert.ok(a.left && a.both);
  assert.ok(first > 1e6 && Number.isInteger(first), `${first}`);
  assert.equal(other, first);
  assert.equal(again, 0);
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
  assert.notDeepEqual(withoutShared(path, { ...o, n: [2, 1] }), a);
});

test('the last look at a path is counted by its places: with a tiny cutter most of the work is there', () => {
  const p = { z: -1, walls: [], blocked: () => false }, path = [{ g: 0, x: 0, y: 0 }, { g: 1, z: -0.5, f: 'down' }];
  for (let i = 1; i <= 100; i++) path.push({ g: 1, x: i % 2 ? 2 : 0, y: i * 0.01, f: 'cut' });
  const from = spent();
  assert.equal(checkPath(p, path, 0.02, 0), path);
  assert.ok(spent() - from > 1.9e5, `${spent() - from}`);           // (10,000 places)
});
