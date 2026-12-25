// Cutters with inserts (planner/tools/part_inserts.js): what their words say, how they come down, and that nothing ever lies under their middle, where
// they don't cut: node --test test_part_inserts.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { insertOf, asksCenter, withCenter, comesFlat, limitsOf, layerFor, insertSpeeds, longestUnder, slopeOn, windPath, checkMiddle } from '../../../planner/tools/part_inserts.js';
import { toolUse, edgeOf, powerAt, MATERIALS } from '../../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { makeProgram } from '../../../planner/part_make.js';
import { soonestOf, specialOf } from '../../../planner/tools/part_special.js';
import { centerField } from '../../../page/tools/next_inserts.js';

const PART = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_inserts.json', import.meta.url), 'utf8'));
const tool = (n, d, comment) => ({ tool: n, diameter: d, comment, profile: parseToolCommentProfile(comment, d) });
const SMALL = [[0.25, '1/4 end mill, 4 flute, hss'], [0.375, '3/8 end mill, 4 flute, hss'], [0.5, '1/2 end mill, 4 flute, hss'], [0.75, '3/4 end mill, 4 flute, hss']].map(([d, c], i) => tool(i + 1, d, c));
const SHOULDER = tool(41, 1, '[BULL R0.031] 1 in indexable shoulder mill, 2 inserts, no center, carbide'), ROUND = tool(42, 1, '[BULL R0.197] 1 in round insert mill, 2 inserts, no center, carbide'), FEED = tool(43, 1, '1 in high feed mill, 2 inserts, no center, [BULL R0.08]');
const SHOP = { hp: 5, full: 1750, low: 0 }, make = (tools, more = {}) => makeProgram(structuredClone(PART), { tools, material: 'steel', maxRpm: 3750, spindle: SHOP, machine: { change: 1 }, partial: true, ...more });
const circle = (r) => [{ cx: 0, cy: 0, r, a0: 0, sw: 2 * Math.PI }];

test('what the words of a cutter with inserts say', () => {
  const said = (d, c) => { const t = tool(1, d, c), i = insertOf(t); return [toolUse(t), i && i.kind, i && +i.corner.toFixed(3), !!i && i.center]; };
  assert.deepEqual(said(1, SHOULDER.comment), ['insert', 'shoulder', 0.031, false]);
  assert.deepEqual(said(1, ROUND.comment), ['insert', 'round', 0.197, false]);
  assert.deepEqual(said(1, FEED.comment), ['insert', 'feed', 0.08, false]);
  assert.deepEqual(said(0.63, '16 mm end mill APKT1003, 2 inserts'), ['insert', 'shoulder', 0.031, false]);
  assert.deepEqual(said(2, '2 in shoulder mill APMT160408, 4 inserts'), ['insert', 'shoulder', 0.031, false]);
  assert.deepEqual(said(1.25, '1 1/4 mill, RPMT1204, 3 inserts'), ['insert', 'round', 0.236, false]);
  assert.deepEqual(said(2.5, '2 1/2 indexable mill, SEKT 1204, 5 inserts'), ['face', 'face45', 0, false]);
  assert.deepEqual(said(2, '2 in shoulder mill'), ['insert', 'shoulder', 0.031, false]);
  assert.deepEqual(said(0.5, '1/2 end mill, 4 flute, non-center cutting'), ['insert', 'plain', 0, false]);
  assert.deepEqual(said(1, '1 in indexable end mill, center cutting'), ['mill', 'shoulder', 0.031, true]);
  assert.deepEqual(said(1, '1 in indexable drill, 2 inserts'), ['drill', 'drill', 0, true]);
  assert.deepEqual(said(0.75, '[CHAMFER 90 T0.3] 3/4 indexable chamfer mill, 2 inserts'), ['chamfer', 'chamfer', 0, false]);
  // these are what they were
  assert.deepEqual(said(2, '2 in face mill, 4 inserts'), ['face', 'face', 0, false]);
  for (const [d, c, use] of [[0.5, '1/2 end mill, 4 flute, carbide', 'mill'], [0.5, '1/2 end mill, center cutting', 'mill'], [0.5, '[BULL R0.03] 1/2 end mill with 0.03 corner radius', 'bull'], [1, '1 in indexable thread mill, 1 insert', 'threadmill'], [0.5, '1/2 spot drill, 1 insert', 'spot'], [1, '[BALL] 1 in ball end mill, 2 inserts', 'ball']]) assert.deepEqual(said(d, c), [use, null, null, false], c);
  assert.equal(edgeOf(SHOULDER), 'carbide');
});

// (the service reads them the same way: test_inserts.py)
test('whatever words say that nothing cuts at its center, it is no end mill', () => {
  for (const [words, center] of JSON.parse(fs.readFileSync(new URL('../../test-data/tool_forms.json', import.meta.url))).center) {
    const t = tool(1, 1, words);
    assert.equal(comesFlat(t), !center, words);
    assert.ok(center ? ['mill', 'rougher'].includes(toolUse(t)) : toolUse(t) === 'insert', `${words}: ${toolUse(t)}`);
    assert.ok(center || !comesFlat(tool(1, 1, withCenter(words, true))), withCenter(words, true));
  }
  // a wavy edge leaves waves: as much stays on the walls as after a round corner
  assert.equal(limitsOf(tool(1, 0.75, '3/4 roughing end mill, 4 flute, no center')).corner, 0.015);
});

test('whether it cuts straight down is asked of those where it matters, and kept in the words', () => {
  assert.deepEqual([SHOULDER, ROUND, FEED, tool(1, 1, '1 in indexable end mill'), tool(1, 0.5, '1/2 end mill, 4 flute'), tool(1, 2, '2 in face mill, 4 inserts'), tool(1, 1, '1 in indexable drill'), tool(1, 0.25, '1/4-20 tap')].map(asksCenter), [true, true, true, true, false, false, false, false]);
  const yes = withCenter(SHOULDER.comment, true);
  assert.equal(yes, '[BULL R0.031] 1 in indexable shoulder mill, 2 inserts, carbide, center cutting');
  assert.ok(insertOf(tool(1, 1, yes)).center && !comesFlat(tool(1, 1, yes)));
  assert.equal(withCenter(yes, false), '[BULL R0.031] 1 in indexable shoulder mill, 2 inserts, carbide, no center');
  assert.equal(withCenter('1/2 end mill, non-center-cutting', true), '1/2 end mill, center cutting');
  // the form: the question comes and goes with the words, and answers in them
  const el = (tag, cls = '', text = '') => { const e = { tag, text, kids: [], on: {}, value: '', previousElementSibling: null, isConnected: false, append(...l) { this.kids.push(...l); }, addEventListener(k, f) { this.on[k] = f; }, remove() { this.isConnected = false; }, after(o) { o.isConnected = true; o.previousElementSibling = this; this.next = o; } }; return e; };
  const words = el('input'), dia = el('input');
  words.parentElement = el('label'); words.value = '1/2 end mill, 4 flute'; dia.value = '1';
  centerField(words, dia, el);
  assert.ok(!words.parentElement.next);
  words.value = '1 in indexable end mill, 2 inserts'; words.on.input();
  const row = words.parentElement.next, pick = row.kids[0];
  assert.ok(row.isConnected && row.text === 'Can it cut straight down?' && pick.value === '');
  pick.value = '1'; pick.onchange();
  assert.equal(words.value, '1 in indexable end mill, 2 inserts, center cutting');
  words.value = '1 in drill'; words.on.input();
  assert.ok(!row.isConnected);
});

test('no place stays under the middle for longer than its end is hollow there', () => {
  const g = limitsOf(SHOULDER);
  assert.deepEqual([g.flat, g.hollow, g.hole].map((v) => +v.toFixed(3)), [0.938, 0.4, 1.8]);
  assert.ok(Math.atan(g.slope) * 180 / Math.PI < 1.2);
  // round and round: a place at sqrt(r² - h²) from the middle is under the hollow for the longest, 2 r asin(h / r) of the way
  for (const r of [0.45, 0.6, 1, 3]) { const exact = 2 * r * Math.asin(g.hollow / r), got = longestUnder(circle(r), g.hollow); assert.ok(got >= exact - 1e-3 && got < 1.12 * exact, `${r}: ${got} ${exact}`); }
  // on a smaller circle than the hollow a post stays in the middle
  assert.equal(slopeOn(circle(0.39), g, 0.03), 0);
  assert.ok(slopeOn(circle(0.45), g, 0.03) < slopeOn(circle(1), g, 0.03) && slopeOn(circle(1), g, 0.03) < g.slope && slopeOn(circle(1), g, 0.001) === 0.001);
  // and the last look at a path finds it: straight down, too steep, too tight
  const stock = { x0: -3, y0: -3, x1: 3, y1: 3 }, o = { from: 0, stock }, down = (r, slope) => { const m = [{ g: 0, x: r, y: 0 }, { g: 0, z: 0.05 }]; for (let z = 0.05; z > -0.2;) { z = Math.max(-0.2, z - slope * Math.PI * r); m.push({ g: 3, x: m.at(-1).x === -r ? r : -r, y: 0, cx: 0, cy: 0, z }); } m.push({ g: 3, x: -r, y: 0, cx: 0, cy: 0 }, { g: 3, x: r, y: 0, cx: 0, cy: 0 }); return m; };
  assert.ok(checkMiddle(down(0.46, slopeOn(circle(0.46), g, 0.03)), g, o));
  assert.throws(() => checkMiddle([{ g: 0, x: 0, y: 0 }, { g: 0, z: 0.1 }, { g: 1, z: -0.05 }], g, o), /straight down/);
  assert.throws(() => checkMiddle(down(0.46, 0.05), g, o), /middle/);
  assert.throws(() => checkMiddle(down(0.25, 0.005), g, o), /middle/);
  assert.ok(checkMiddle([{ g: 0, x: -4, y: 0 }, { g: 0, z: -0.2 }, { g: 1, x: 4, y: 0 }], g, o));                    // (in from the side)
  assert.equal(windPath(0, 0, 1.78, g, { from: 0, z: -0.5, gap: 0.1, clear: 0.2, layer: 0.15, ramp: 0.03 }), null);
  for (const hole of [1.9, 2.6, 5]) assert.ok(checkMiddle(windPath(0, 0, hole, g, { from: 0, z: -0.5, gap: 0.1, clear: 0.2, layer: 0.15, ramp: 0.03 }), g, o));
});

test('speeds and depth go by the insert, and the spindle can turn it', () => {
  for (const [name, mat] of Object.entries(MATERIALS)) for (const hp of [1, 3, 5]) for (const t of [SHOULDER, ROUND, FEED, tool(1, 2, '2 in indexable shoulder mill, 4 inserts')]) {
    const o = { limit: 3750, low: 0, power: (r) => powerAt({ hp, full: 1750, low: 0 }, r) }, deep = layerFor(mat, t, o), area = 0.6 * t.diameter * deep, s = insertSpeeds(mat, 'mill', t, area, o);
    assert.ok(deep > 0.01 && deep <= 0.35 && s.rpm <= 3750 && s.feed > 1 && s.feed <= 90, name);
    assert.ok(s.feed * area <= o.power(s.rpm) * mat.power * 1.0001, `${name} ${hp}: more than the spindle has`);
    // in a metal that no table of theirs has: never faster than solid carbide goes there
    if (['TITANIUM', 'TOOL STEEL, ANNEALED'].includes(mat.name)) assert.ok(s.rpm * Math.PI * (t.diameter - 0.4) / 12 < 155 && deep <= 0.15, `${name}: ${s.rpm}`);
    if (t === FEED) assert.ok(deep <= 0.04 && s.tooth > 2 * insertSpeeds(mat, 'mill', SHOULDER, area, o).tooth);
  }
});

/** a program's moves cut in a map of heights of its own: the worst that lies under the middle, and that is under any of it when it goes straight down */
function core(text, tools, bounds) {
  const cell = 0.03, nx = Math.ceil((bounds.x1 - bounds.x0) / cell), ny = Math.ceil((bounds.y1 - bounds.y0) / cell), map = new Float64Array(nx * ny).fill(bounds.top), by = new Map(tools.map((t) => [t.tool, t])), worst = { middle: 0, down: 0, moves: 0, rapid: 0 };
  let [x, y, z, g, T] = [0, 0, 5, 0, 0];
  const to = (X, Y, Z) => {
    const t = by.get(T), inserts = /no center/.test(t.comment), R = t.diameter / 2, rc = t.profile.shape === 'bull' ? t.profile.corner_radius : 0, hollow = inserts ? (/round/.test(t.comment) ? 0.26 : 0.36) * t.diameter : 0, high = 0.8 * t.diameter * (/round/.test(t.comment) ? 0.05 : 0.02) / t.diameter + 0.004, down = Math.hypot(X - x, Y - y) < 1e-6 && Z < z - 1e-9;
    if (inserts) worst.moves += 1;
    if (Z < bounds.top) for (let j = Math.max(0, Math.ceil((Y - R - bounds.y0) / cell - 0.5)); j < ny && bounds.y0 + (j + 0.5) * cell < Y + R; j++) for (let i = Math.max(0, Math.ceil((X - R - bounds.x0) / cell - 0.5)); i < nx && bounds.x0 + (i + 0.5) * cell < X + R; i++) {
      const d = Math.hypot(bounds.x0 + (i + 0.5) * cell - X, bounds.y0 + (j + 0.5) * cell - Y), c = j * nx + i, over = map[c] - Z;
      if (d > R || over <= 0) continue;
      if (inserts && down && d < R - rc - cell) worst.down = Math.max(worst.down, over);
      if (inserts && d < hollow - cell) { worst.middle = Math.max(worst.middle, over - high); continue; }
      const h = Z + (d > R - rc ? rc - Math.sqrt(Math.max(0, rc * rc - (d - R + rc) ** 2)) : 0);
      if (g === 0 && inserts && map[c] - h > 0.004 && d < R - cell) worst.rapid = Math.max(worst.rapid, map[c] - h);
      map[c] = Math.min(map[c], h);
    }
    [x, y, z] = [X, Y, Z];
  };
  for (const raw of text.split('\n')) {
    const w = {};
    for (const [, a, v] of raw.replace(/\([^)]*\)/g, '').matchAll(/([A-Z])(-?\d*\.?\d+)/g)) { if (a === 'G' && +v <= 3) g = +v; else w[a] = +v; }
    if (w.T) T = w.T;
    if (!['X', 'Y', 'Z', 'I', 'J'].some((a) => a in w) || w.G > 3) continue;
    const [X, Y, Z] = [w.X ?? x, w.Y ?? y, w.Z ?? z], [x0, y0, z0] = [x, y, z];
    if (g < 2) { const n = Math.max(1, Math.ceil(Math.hypot(X - x, Y - y, Z - z) / 0.03)); for (let i = 1; i <= n; i++) to(x0 + (X - x0) * i / n, y0 + (Y - y0) * i / n, z0 + (Z - z0) * i / n); continue; }
    const cx = x + (w.I || 0), cy = y + (w.J || 0), r = Math.hypot(x - cx, y - cy), a = Math.atan2(y - cy, x - cx);
    let s = Math.atan2(Y - cy, X - cx) - a;
    if (g === 3) while (s <= 1e-6) s += 2 * Math.PI; else while (s >= -1e-6) s -= 2 * Math.PI;
    const n = Math.max(4, Math.ceil(Math.abs(s) * r / 0.03));
    for (let i = 1; i <= n; i++) to(cx + r * Math.cos(a + s * i / n), cy + r * Math.sin(a + s * i / n), z0 + (Z - z0) * i / n);
  }
  return worst;
}

test('a part with wide places: these cutters clear it and never come down on metal', () => {
  const own = make([...SMALL, SHOULDER]), keys = own.list.cuts.filter((c) => c.key.startsWith('pocket')).map((c) => c.key);
  // left to itself the planner takes it where it is quicker: here for both wide places
  assert.ok(own.ok && keys.length === 2 && own.list.cuts.filter((c) => keys.includes(c.key)).every((c) => c.tool === 41), own.list.cuts.map((c) => `${c.key} ${c.tool}`).join());
  for (const t of [SHOULDER, ROUND, FEED]) {
    const m = t === SHOULDER ? own : make([...SMALL, t], { timed: true, over: Object.fromEntries(keys.map((k) => [k, { tool: t.tool }])) }), mine = m.list.cuts.filter((c) => c.tool === t.tool);
    assert.ok(m.ok && !m.errors.length, m.errors.join());
    assert.ok(mine.length >= 2 && mine.every((c) => /^(pocket|clear)/.test(c.key)), mine.map((c) => c.key).join());
    // its corner stays nowhere: the walls' cutter comes after it, and the page says which
    assert.ok(mine.every((c) => c.notes.some((n) => /T\d+ takes the radius of 0\.\d+ it leaves at the foot/.test(n))));
    assert.ok(!m.warnings.some((w) => /stays|uncut|is left/i.test(w)), m.warnings.join());
    const w = core(m.program, [...SMALL, t], { x0: 0, y0: 0, x1: 10, y1: 7, top: 0 });
    assert.ok(w.moves > 1000 && w.middle < 0.004 && w.down < 0.006 && w.rapid < 0.004, `${t.comment}: ${JSON.stringify(w)}`);
  }
});

test('the program without them is taken where that is done sooner, a kind at a time', () => {
  // minutes by what is left out: those with inserts cost more than they save here, the corner rounding cutter doesn't
  const run = (minutes, special) => { const asked = []; return [soonestOf((without) => { asked.push(without.join('+')); return { ok: true, takes: minutes[without.join('+')], special, warnings: [] }; }).takes, asked]; };
  assert.deepEqual(run({ '': 20, insert: 15, 'insert+round': 18 }, ['insert', 'round']), [15, ['', 'insert', 'insert+round']]);
  assert.deepEqual(run({ '': 20, insert: 25, round: 18 }, ['insert', 'round']), [18, ['', 'insert', 'round']]);
  assert.deepEqual(run({ '': 20 }, []), [20, ['']]);                                 // (it had none, or only where somebody has picked it)
  assert.deepEqual([SHOULDER, SMALL[0], tool(1, 0.5, '1/2 roughing end mill'), tool(1, 0.625, '1/8 R corner rounding mill, 1/4 small end')].map(specialOf), ['insert', '', 'rougher', 'round']);
});

test('out of a bigger block: over the top from beside it, and round it in from the air; the conversational program has the same moves', () => {
  const block = { min: [-0.3, -0.3, -1.25], max: [10.3, 7.3, 0.15] }, all = [...SMALL, SHOULDER];
  for (const out of ['ngc', 'dp']) {
    const m = make(all, { block, out, timed: true }), mine = m.list.cuts.filter((c) => c.tool === 41).map((c) => c.key.split(' ')[0]);
    assert.ok(m.ok && mine.includes('face') && mine.includes('pocket') && mine.includes('outline'), `${out}: ${mine} ${m.errors}`);
    if (out === 'ngc') { const w = core(m.program, all, { x0: -0.3, y0: -0.3, x1: 10.3, y1: 7.3, top: 0.15 }); assert.ok(w.middle < 0.004 && w.down < 0.006 && w.rapid < 0.004, JSON.stringify(w)); }
    // (the control's own frame would go straight down with it)
    else { const lines = m.program.split('\n'); let T = 0; for (const l of lines) { T = Number((/M6T(\d+)/.exec(l) || [0, T])[1]); assert.ok(!(T === 41 && /^\s*N?\d*\s*3[, ]/.test(l)), l); } }
  }
});

test('it never makes a wall to size, also where a wider end mill has no room outside an open side', () => {
  // two out of one plate: the block goes on outside the open side, so the walls' cutter may not be wider than the clearing one
  const small = tool(45, 0.625, '5/8 indexable end mill, 2 inserts'), copies = { way: 'plate', nx: 2, ny: 1 }, block = { min: [-0.3, -0.3, -1.25], max: [22.8, 9, 0.1] }, o = { copies, block, timed: true }, first = make([...SMALL, small], o);
  const open = first.list.cuts.find((c) => c.kind === 'pocket' && /^OPEN/.test(c.title)).key, m = make([...SMALL, small], { ...o, over: { [open]: { tool: 45 } } });
  assert.ok(m.ok && m.list.cuts.find((c) => c.key === open).tool === 45, m.errors.join());
  assert.deepEqual(m.cuts.filter((c) => c.tool === 45 && /^WALLS|^FINISH|^CORNERS/.test(c.title)), []);
  assert.equal(m.list.cuts.find((c) => c.key === open.replace('pocket', 'walls')).tool, 3);
});

test('named for the job it is taken wherever it makes the cut, also where a wide end mill is quicker; against the feed its ways are as safe', () => {
  const BIG = tool(9, 2, '2 in end mill, 4 flute, carbide'), all = [...SMALL, BIG, SHOULDER], named = make(all, { job: { first: [41] } }), back = make(all, { job: { first: [41] }, machine: { change: 1, against: true } });
  for (const m of [named, back]) { assert.ok(m.ok && m.tools.includes(41), m.errors.join()); const w = core(m.program, all, { x0: 0, y0: 0, x1: 10, y1: 7, top: 0 }); assert.ok(w.middle < 0.004 && w.down < 0.006 && w.rapid < 0.004, JSON.stringify(w)); }
  assert.notEqual(named.program, back.program);
});

test('a drill with inserts goes down in one stroke, fast, onto a flat face, with no more than the spindle has', () => {
  const drills = (t) => { const m = make([...SMALL, tool(30, 0.5, '[CHAMFER 90] 1/2 90-deg spot drill, hss'), t], { timed: true }), c = m.list.cuts.find((q) => q.key.startsWith('drill')); assert.ok(m.ok && c.tool === 31, m.errors.join()); return { m, c, spot: m.list.cuts.some((q) => q.key === 'spot'), downs: m.program.split(/\(DRILL [^\n]*\n/)[1].split('\nM')[0].split('\n').filter((l) => /^G1 Z/.test(l)).length }; };
  const now = drills(tool(31, 0.5, '1/2 indexable drill, 2 inserts')), was = drills(tool(31, 0.5, '[DRILL 118] 1/2 drill, hss'));
  assert.deepEqual([now.spot, now.downs, was.spot], [false, 1, true]);
  assert.ok(now.c.rpm > 3 * was.c.rpm && now.c.feed * Math.PI / 16 <= powerAt(SHOP, now.c.rpm) * MATERIALS.steel.power);
  assert.ok(now.c.z > was.c.z && now.c.z < -1.25);              // (its end is nearly flat: no long point to go out of the bottom)
});

test('where it has no room to come down it is not taken, and picked by hand it is refused in words', () => {
  const narrow = structuredClone(PART), small = tool(45, 2, '[BULL R0.031] 2 in indexable shoulder mill, 5 inserts, no center'), m = makeProgram(narrow, { tools: [...SMALL, small], material: 'steel', maxRpm: 3750, spindle: SHOP, partial: true }), key = m.list.cuts.find((c) => c.key.startsWith('pocket 3.6')).key;
  assert.ok(m.ok && m.list.cuts.every((c) => c.key !== key || c.tool !== 45));
  const asked = makeProgram(narrow, { tools: [...SMALL, small], material: 'steel', maxRpm: 3750, spindle: SHOP, over: { [key]: { tool: 45 } } });
  assert.ok(!asked.ok);
  assert.match(asked.errors.join(), /no room for it to come down|middle/);
  // a shop with nothing else: the walls can't be cut to size, and that is said
  const none = makeProgram(narrow, { tools: [SHOULDER], material: 'steel', maxRpm: 3750, spindle: SHOP });
  assert.ok(!none.ok && /No end mill/.test(none.errors.join()), none.errors.join());
});
