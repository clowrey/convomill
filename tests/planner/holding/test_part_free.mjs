// A part that no vise holds is cut free by a ring (planner/holding/part_free.js): the ring is the last cut, the metal outside of it stays, its last layer goes slowly, and tabs or a skin really
// stand at the end. The programs' own moves, of both kinds, are cut in a map of heights here, which knows nothing of how they were planned.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram } from '../../../planner/part_make.js';
import { makeNeeded } from '../../../planner/sides/part_whole.js';
import { PageWorker } from '../../helpers/cuts_page.mjs';
import { checkPart, modules, wordsOf } from '../../../for-developers/check_load.mjs';
import { cutAll as cutSides, ofNeeded } from '../../../for-developers/check_sides.mjs';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { clampHits } from '../../../planner/holding/part_clamps.js';
import { findOutline } from '../../../planner/outside/part_outline.js';
import { cleanFree, noVise, ringWide, planRing } from '../../../planner/holding/part_free.js';

const TOOLS = [[31, 0.25, '[BALL] 1/4 ball end mill'], [1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] 1/2 90-deg spot drill'], [23, 0.257, '[DRILL 118] F drill'], [40, 2, '2 in face mill']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
const SHAPES = Object.fromEntries(TOOLS.map((t) => { const p = parseToolCommentProfile(t.comment, t.diameter) || {}; return [t.tool, { d: t.diameter, ...(p.tip_angle ? { tip: p.tip_dia || 0, slope: Math.tan(p.tip_angle * Math.PI / 360) } : {}) }]; }));
const ROUND = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_round.json', import.meta.url)));
const OVAL = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_oval.json', import.meta.url)));         // (in mm: 80 x 50 x 8, its edge chamfered: a ball end mill makes that)
const block = (r, rim, top = 0) => ({ min: [r.bounds.min[0] - rim, r.bounds.min[1] - rim, r.bounds.min[2]], max: [r.bounds.max[0] + rim, r.bounds.max[1] + rim, r.bounds.max[2] + top] });
const make = (r, o = {}) => makeProgram(r, { tools: TOOLS, name: 'FREE', out: 'ngc', block: block(r, 1.25), ...o });

/** The moves of a G-code program, or of the paths in a conversational one, in inches: [{g, a, b, c: an arc's middle, f, tool, title, says}] */
function movesOf(text) {
  const out = [], mm = /^G21$/m.test(text) || /\(S\)P1/.test(text), k = mm ? 1 / 25.4 : 1;
  let [x, y, z, g, f, tool, title, says] = [0, 0, 9, 0, 0, 0, '', ''];
  const go = (how, w) => { const b = [w.X ?? x, w.Y ?? y, w.Z ?? z]; if (w.F) f = w.F; out.push({ g: how, a: [x, y, z], b, ...(how > 1 ? { c: w.at } : {}), f, tool, title, says }); [x, y, z] = b; };
  for (const line of text.split('\n')) {
    const dp = /^N\d+\((\w)\)(.*)\$$/.exec(line), words = (s) => Object.fromEntries([...s.matchAll(/([A-Z])(-?[\d.]+)/g)].map(([, a, v]) => [a, a === 'D' || a === 'T' || a === 'S' || a === 'G' || a === 'M' ? +v : v * k]));
    if (dp) {
      const w = words(dp[2]);
      if (dp[1] === 'T') { if (/ - \d+$/.test(dp[2])) { title = dp[2]; says = ''; } else says = dp[2]; } else if (dp[1] === '9') { if (w.M === 6) tool = w.T; } else if (dp[1] === '0') go(0, w); else if (dp[1] === '1') go(1, w); else if (dp[1] === '2') go(w.D ? 3 : 2, { ...w, at: [w.I, w.J] });
      continue;
    }
    if (line.startsWith('(')) { if (/: \d+\)$/.test(line)) { title = line.slice(1, -1); says = ''; } else says = line.slice(1, -1); continue; }
    if (/^[oN(]/.test(line)) continue;
    const w = words(line), n = /^G([0-3])\b/.exec(line);
    if (w.T) tool = w.T;
    if (n) g = +n[1]; else if (!/^[XYZIJ]/.test(line)) continue;
    if (w.X === undefined && w.Y === undefined && w.Z === undefined && w.I === undefined) continue;
    go(g, { ...w, ...(g > 1 ? { at: [x + (w.I || 0), y + (w.J || 0)] } : {}) });
  }
  return out;
}
/** places along a move, no further apart than this */
function along({ g, a, b, c }, step) {
  if (g < 2) { const n = Math.max(1, Math.ceil(Math.hypot(...a.map((v, i) => b[i] - v)) / step)); return Array.from({ length: n + 1 }, (_v, i) => a.map((v, q) => v + (b[q] - v) * i / n)); }
  const r = Math.hypot(a[0] - c[0], a[1] - c[1]), t0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
  let w = Math.atan2(b[1] - c[1], b[0] - c[0]) - t0;
  if (g === 3 && w <= 1e-9) w += 2 * Math.PI; if (g === 2 && w >= -1e-9) w -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(w) * r / step));
  return Array.from({ length: n + 1 }, (_v, i) => [c[0] + r * Math.cos(t0 + w * i / n), c[1] + r * Math.sin(t0 + w * i / n), a[2] + (b[2] - a[2]) * i / n]);
}
/** The moves cut in a map of heights of the block. tools: {number: {d, tip, slope}}; before(m, high): is asked at each new move. -> {at(x, y), rapid: how deep a rapid went into metal, where, metal(x, y), straight: how deep one went straight down into full metal} */
function cutIn(moves, block, tools, { cell = 0.0125, seen = () => {} } = {}) {
  const [x0, y0] = block.min, nx = Math.round((block.max[0] - x0) / cell), ny = Math.round((block.max[1] - y0) / cell), high = new Float32Array(nx * ny).fill(block.max[2]), out = { high, nx, ny, cell, rapid: 0, down: 0, at: (x, y) => high[Math.floor((y - y0) / cell) * nx + Math.floor((x - x0) / cell)] };
  for (const m of moves) {
    seen(m, out);
    const t = tools[m.tool]; if (!t || Math.min(m.a[2], m.b[2]) >= block.max[2]) continue;
    const R = t.d / 2, steep = m.g === 1 && Math.hypot(m.a[0] - m.b[0], m.a[1] - m.b[1]) < 1e-6 && m.b[2] < m.a[2];
    for (const [x, y, z] of along(m, Math.min(cell, 0.01))) {
      if (z >= block.max[2]) continue;
      for (let j = Math.max(0, Math.ceil((y - R - y0) / cell - 0.5)); j < ny && y0 + (j + 0.5) * cell <= y + R; j++) for (let i = Math.max(0, Math.ceil((x - R - x0) / cell - 0.5)); i < nx && x0 + (i + 0.5) * cell <= x + R; i++) {
        const r = Math.hypot(x0 + (i + 0.5) * cell - x, y0 + (j + 0.5) * cell - y); if (r > R - (m.g ? 0 : 3e-3)) continue;
        const h = z + (t.slope ? Math.max(0, r - (t.tip || 0) / 2) / t.slope : 0), q = j * nx + i;
        if (high[q] <= h) continue;
        if (!m.g && high[q] - h > out.rapid) Object.assign(out, { rapid: high[q] - h, where: [m.title, x, y, z] });
        if (steep && high[q] - h > out.down) Object.assign(out, { down: high[q] - h, downAt: [m.title, x, y, z] });
        high[q] = h;
      }
    }
  }
  return out;
}

/** an upright part T high round these points, counterclockwise, its zero in the drawing's */
function upright(points, T) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), n = points.length, res = { units: 'inch', bounds: { min: [Math.min(...xs), Math.min(...ys), -T], max: [Math.max(...xs), Math.max(...ys), 0] }, faces: [], verts: [], tris: [], edges: [], threads: [], setups: [{ name: 'top', face: '+Z', origin: 'model' }], holding: [] };
  const add = (v, t) => { res.faces.push({ type: 'PLANE', v: v.length, t: t.length }); res.verts.push(...v.flat()); res.tris.push(...t.flat()); };
  const caps = ears(points);
  for (const z of [0, -T]) add(points.map(([x, y]) => [x, y, z]), caps.map((t) => (z ? [t[0], t[2], t[1]] : t)));
  points.forEach(([ax, ay], i) => { const [bx, by] = points[(i + 1) % n]; add([[ax, ay, -T], [bx, by, -T], [bx, by, 0], [ax, ay, 0]], [[0, 1, 2], [0, 2, 3]]); });
  return res;
}
function ears(p) {
  const left = p.map((_q, i) => i), out = [], turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  while (left.length > 3) {
    const i = left.findIndex((q, k) => { const a = p[left[(k + left.length - 1) % left.length]], b = p[q], c = p[left[(k + 1) % left.length]]; return turn(a, b, c) > 1e-9 && !left.some((o) => { const m = p[o]; return m !== a && m !== b && m !== c && turn(a, b, m) >= -1e-9 && turn(b, c, m) >= -1e-9 && turn(c, a, m) >= -1e-9; }); });
    out.push([left[(i + left.length - 1) % left.length], left[i], left[(i + 1) % left.length]]);
    left.splice(i, 1);
  }
  return [...out, left];
}
/** all of a program cut: before: the heights when only the ring is still to come; end: at the end; ring: its moves */
function cutAll(m, b) {
  const all = movesOf(m.program), from = all.findIndex((q) => /^CUT IT FREE/.test(q.title)), before = cutIn(all.slice(0, from), b, SHAPES), end = cutIn(all, b, SHAPES);
  return { all, before, end, ring: all.slice(from) };
}

for (const out of ['ngc', 'dp']) {
  test(`${out}: the ring is the last cut, all round it stays, and tabs stand in it at the end`, () => {
    const b = block(ROUND, 1.25), m = make(ROUND, { out });
    assert.deepEqual(m.errors, []);
    assert.match(m.cuts.at(-1).title, /^CUT IT FREE/);
    assert.equal(m.cuts.filter((c) => /OUTLINE|FREE/.test(c.title)).length, 1);
    assert.ok(m.cuts.some((c) => /^CHAMFER/.test(c.title)) && m.cuts.some((c) => /DRILL/.test(c.title)));
    // (before it only the point of the chamfer's cutter has been in the metal round the part, right beside it)
    const { before, end, ring } = cutAll(m, b), far = 1.5 + ringWide(0.5);
    assert.ok(ring.every((q) => /^CUT IT FREE/.test(q.title)), 'nothing comes after it');
    for (let a = 0; a < 360; a += 3) for (const r of [1.62, 1.9, 2.05]) { const [x, y] = [r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)]; assert.ok(before.at(x, y) > (r < 1.7 ? -0.07 : -0.001), `${a} deg at ${r}: ${before.at(x, y)}`); }
    let tabs = 0, was = false, through = 0;
    for (let a = 0; a < 720; a++) {
      const t = a * Math.PI / 360, at = (r) => end.at(r * Math.cos(t), r * Math.sin(t));
      assert.ok(at(1.47) > -0.05, 'the part itself is whole');
      assert.ok(at(far + 0.03) > -1e-6, 'the rim stays');
      const z = Math.max(at(1.56), at(1.8), at(2.05)), on = Math.min(at(1.56), at(1.8), at(2.05)) > -0.375 + 0.055;
      assert.ok(z < -0.375 + 0.062, `no more than a tab stands there: ${z} at ${a / 2}`);
      if (on && !was) tabs += 1;
      if (z < -0.375) through += 1;
      was = on;
    }
    assert.equal(tabs, m.ring.tabs);
    assert.ok(tabs >= 3 && through > 360, `${tabs} tabs, ${through} of 720 through`);
    // (of the drilling cycles only the ends are in the events)
    const quick = cutIn(movesOf(m.program).filter((q) => out === 'ngc' || !/DRILL|SPOT/.test(q.title)), b, SHAPES);
    assert.ok(quick.rapid < 1e-3, `a rapid into metal: ${quick.rapid} at ${quick.where}`);
  });
  test(`${out}: the last layer goes slowly, down ramps, and slower over the tabs; that is said`, () => {
    const m = make(ROUND, { out }), { ring } = cutAll(m, block(ROUND, 1.25)), at = ring.findIndex((q) => /LAST LAYER/i.test(q.says) || /LAST LAYER/i.test(m.program.split('\n')[0])), last = ring.filter((q) => q.g && q.b[2] < -0.315 - 1e-4), rest = ring.filter((q) => q.g && q.b[2] >= -0.315 - 1e-4 && ring.indexOf(q) < ring.findIndex((p) => p.b[2] < -0.315 - 1e-4));
    assert.ok(at > 0 || out === 'dp');
    assert.match(m.program, /LAST LAYER/);
    assert.ok(Math.max(...last.map((q) => q.f)) <= 0.51 * Math.max(...rest.map((q) => q.f)), 'half the feed at most');
    // straight down only where the metal is gone, and never through the bottom: its way down is a ramp of a few degrees
    for (const q of last) { const go = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]), down = q.a[2] - q.b[2]; if (down > 1e-6 && go > 1e-6) assert.ok(down / go < 0.35, `${down} on ${go}`); }
    const slow = last.concat(ring).filter((q) => q.g && q.b[2] > -0.3751 && q.b[2] < -0.3149 && ring.indexOf(q) > ring.indexOf(last[0]));
    assert.ok(slow.length && Math.max(...slow.map((q) => q.f)) < Math.max(...last.map((q) => q.f)), 'over the tabs slower still');
    assert.ok(m.cuts.at(-1).notes.some((n) => /^the last 0\.080 goes at half the feed/.test(n)));
  });
}

test('climb milling, and the wall is to size before the last layer goes through', () => {
  const { ring } = cutAll(make(ROUND), block(ROUND, 1.25)), arcs = ring.filter((q) => q.g > 1 && Math.hypot(q.a[0], q.a[1]) > 1.7 && Math.abs(Math.hypot(q.a[0], q.a[1]) - Math.hypot(q.b[0], q.b[1])) < 1e-3 && Math.hypot(q.c[0], q.c[1]) < 1e-3);
  assert.ok(arcs.length && arcs.every((q) => q.g === 2), 'clockwise round the outside');
  const size = arcs.findIndex((q) => Math.abs(Math.hypot(q.a[0], q.a[1]) - 1.75) < 1e-3), thru = arcs.findIndex((q) => q.b[2] < -0.32);
  assert.ok(size >= 0 && size < thru);
});

test('a skin stays under it, as thick as is asked for; and all the way through comes with a warning', () => {
  const b = block(ROUND, 1.25);
  for (const [cutFree, thick] of [[{ hold: 'skin' }, 0.01], [{ hold: 'skin', thick: 0.02 }, 0.02]]) {
    const m = make(ROUND, { cutFree }), { end } = cutAll(m, b);
    assert.deepEqual(m.errors, []);
    for (let a = 0; a < 360; a++) { const t = a * Math.PI / 180; for (const r of [1.55, 1.8, 2.05]) assert.ok(Math.abs(end.at(r * Math.cos(t), r * Math.sin(t)) + 0.375 - thick) < 1e-4); }
    assert.ok(m.cuts.at(-1).notes[0].startsWith(`a skin of 0.0${thick * 100}`), m.cuts.at(-1).notes[0]);
  }
  const m = make(ROUND, { cutFree: { hold: 'through' } }), { end } = cutAll(m, b);
  assert.ok(m.ok && m.warnings.some((w) => /comes loose/.test(w)));
  for (let a = 0; a < 360; a++) { const t = a * Math.PI / 180; assert.ok(end.at(1.6 * Math.cos(t), 1.6 * Math.sin(t)) < -0.375); }
  const six = make(ROUND, { cutFree: { hold: 'tabs', count: 5, high: 0.1 } });
  assert.deepEqual([six.ring.tabs, six.ring.high], [5, 0.1]);
});

test('clamps stand outside of the ring, and nothing runs into them', () => {
  for (const out of ['ngc', 'dp']) {
    const m = make(ROUND, { out, clamps: { size: [1, 1.5, 0.75], at: null } });
    assert.deepEqual(m.errors, []);
    assert.ok(m.clamps.length >= 2 && m.ring.hold === 'tabs');
    const segments = movesOf(m.program).map((q, i) => ({ start: q.a, end: q.b, tool: q.tool, line: i }));
    assert.deepEqual(clampHits(segments.slice(3), m.clamps, (n) => SHAPES[n].d / 2), []);
  }
});

test('all the way through: no rapid and no straight plunge into the thin layer that is left till last', () => {
  for (const out of ['ngc', 'dp']) {
    const { all } = cutAll(make(ROUND, { out, cutFree: { hold: 'through' } }), block(ROUND, 1.25)), r = cutIn(all.filter((q) => /FREE/.test(q.title)), block(ROUND, 1.25), SHAPES);
    assert.ok(r.rapid < 1e-3 && r.down < 1e-3, `${out}: ${r.rapid} at ${r.where}, ${r.down} at ${r.downAt}`);
  }
});

test('edges that need the space beside the part come before the last layer, however it is held', () => {
  const T = 8 / 25.4, [w, h] = [40 / 25.4, 25 / 25.4], b = { min: [-w - 1.25, -h - 1.25, -T], max: [w + 1.25, h + 1.25, 0] }, ball = { ...SHAPES, 31: { d: 0 } };
  for (const [out, hold] of [['ngc', 'tabs'], ['dp', 'skin'], ['ngc', 'through']]) {
    const m = make(OVAL, { out, block: b, cutFree: { hold } }), names = m.cuts.map((c) => c.title.replace(/ [\d.].*/, '')), all = movesOf(m.program).filter((q, i, l) => out === 'ngc' || (!/BORE|DRILL|SPOT/.test(q.title) && i && l[i - 1].title === q.title)), from = all.findIndex((q) => /^CUT IT FREE/.test(q.title));        // (of the control's cycles only the ends are in the events)
    assert.deepEqual(m.errors, []);
    assert.equal(names.at(-1), 'CUT IT FREE');
    assert.ok(names.indexOf('RING ROUND IT') >= 0 && names.indexOf('RING ROUND IT') < names.findIndex((q) => /BALL MILL/.test(q)), names.join());
    assert.ok(all.slice(from).every((q) => /^CUT IT FREE/.test(q.title)));
    // all round it the metal is still there when all else is done: as high as the last layer
    const before = cutIn(all.slice(0, from), b, ball), end = cutIn(all, b, ball);
    for (let a = 0; a < 360; a += 5) { const at = before.at((w + 0.2) * Math.cos(a * Math.PI / 180), (h + 0.2) * Math.sin(a * Math.PI / 180)); assert.ok(at > -T + 0.0499, `${hold} ${a}: ${at}`); }
    assert.ok(end.rapid < 1e-3, `${end.rapid} at ${end.where}`);
    assert.ok(all.filter((q) => /BALL MILL/.test(q.title)).every((q) => q.b[2] > -T + 0.0499), 'nothing goes down into that layer before');
  }
});

test('the block that is asked for has room for the ring and the clamps', () => {
  const clamps = { size: [1, 1.5, 0.75], at: null }, no = make(ROUND, { block: block(ROUND, 0.05), clamps });
  assert.ok(!no.ok && no.need.every((v) => v > 5.4), `${no.errors} ${no.need}`);
  const [x, y] = no.need.map((v) => v / 2), m = make(ROUND, { block: { min: [-x, -y, -0.375], max: [x, y, 0] }, clamps });
  assert.deepEqual([m.errors, m.warnings, m.ring.hold], [[], [], 'tabs']);
});

test('metal in a bay with a narrow mouth would come loose: it is cut away with the ring', () => {
  // a C, whose mouth is narrower than two rings
  const c = [[0, 0], [5, 0], [5, 2.25], [4, 2.25], [4, 1], [1, 1], [1, 4], [4, 4], [4, 2.75], [5, 2.75], [5, 5], [0, 5]], r = upright(c, 0.25), b = block(r, 1.25), m = make(r, { cutFree: { hold: 'tabs' }, clamps: { size: [1, 1.5, 0.75], at: null }, leave: true });
  assert.deepEqual(m.errors, []);
  const { end } = cutAll(m, b);
  for (let x = 1.1; x < 3.9; x += 0.1) for (let y = 1.1; y < 3.9; y += 0.1) assert.ok(end.at(x, y) < -0.25 + 0.062, `${x} ${y}: ${end.at(x, y)}`);
  assert.ok(end.rapid < 1e-3, `${end.rapid} ${end.where}`);
  // it goes while the metal under the ring still holds it, and no tab stands against it
  const { ring } = cutAll(m, b), thru = ring.findIndex((q) => q.g && q.b[2] < -0.25 && (q.b[0] < -0.01 || q.b[1] < -0.01 || q.b[1] > 5.01)), then = cutIn(movesOf(m.program).slice(0, movesOf(m.program).findIndex((q) => /^CUT IT FREE/.test(q.title)) + thru), b, SHAPES);
  assert.ok(then.at(2.5, 2.5) < -0.25, `${then.at(2.5, 2.5)}`);
  assert.ok(then.at(1.1, 2.5) > -0.25 + 0.05, `${then.at(1.1, 2.5)}`);
  assert.ok(end.at(-0.9, 2.5) > -1e-6 && end.at(5.9, 2.5) > -1e-6, 'the rim stays');
});

// ---------------------------------------------------------------- no rapid into metal
/** a square part, this big and T high, its corner in the drawing's zero */
const square = (w, T) => upright([[0, 0], [w, 0], [w, w], [0, w]], T);
const CASES = [['the arc into the wall begins past the end of a side, when the cutter is wider than the part', 0.354, 7, 0.5, '1/2 end mill', false, {}], ['a tab lifts the last layer\'s way down, and it ends on the slope behind the tab', 0.6, 6, 0.1094, '7/64 end mill', true, { high: 0.1 }]];
for (const [what, w, id, D, comment, against, more] of CASES) {
  test(`small parts: ${what}; still no rapid and no straight way down into metal`, () => {
    const r = square(w, 10 / 25.4), b = block(r, 1.25);
    for (const [out, hold] of [['ngc', 'tabs'], ['dp', 'tabs'], ['dp', 'skin'], ['ngc', 'through']]) {
      const m = make(r, { out, block: b, machine: { against }, tools: [{ tool: id, diameter: D, comment }], cutFree: { hold, ...more }, clamps: { size: [1, 1.5, 0.75], at: null }, leave: true });
      assert.deepEqual([m.errors, m.ring.hold], [[], hold]);
      const cut = cutIn(movesOf(m.program), b, { [id]: { d: D } }, { cell: 0.0075 });
      assert.ok(cut.rapid < 1e-3 && cut.down < 1e-3, `${out} ${hold}: rapid ${cut.rapid} at ${cut.where}, straight down ${cut.down} at ${cut.downAt}`);
    }
  });
}

/** A ring's path cut in a map of heights, each move as one shape, so that a fine map takes no time. sizes: [x0, y0, x1, y1] of the map. -> {rapid, down: how deep a rapid, a straight way down goes into metal, their places, high(x, y), each(f)} */
function ringIn(path, D, [x0, y0, x1, y1], top, cell = 0.005) {
  const R = D / 2, nx = Math.ceil((x1 - x0) / cell), ny = Math.ceil((y1 - y0) / cell), map = new Float32Array(nx * ny).fill(top), out = { rapid: 0, down: 0 };
  let [x, y, z] = [null, null, top + 1];
  const sweep = (a, b, za, zb, r, kind) => {        // straight from a to b; its height between za and zb goes by the place along it, a little too high for a ramp
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]], l = dx * dx + dy * dy, low = Math.min(za, zb);
    if (low >= top) return;
    for (let j = Math.max(0, Math.ceil((Math.min(a[1], b[1]) - r - y0) / cell - 0.5)); j < ny && y0 + (j + 0.5) * cell <= Math.max(a[1], b[1]) + r; j++) for (let i = Math.max(0, Math.ceil((Math.min(a[0], b[0]) - r - x0) / cell - 0.5)); i < nx && x0 + (i + 0.5) * cell <= Math.max(a[0], b[0]) + r; i++) {
      const [px, py] = [x0 + (i + 0.5) * cell - a[0], y0 + (j + 0.5) * cell - a[1]], t = l ? Math.max(0, Math.min(1, (px * dx + py * dy) / l)) : 0;
      if ((px - dx * t) ** 2 + (py - dy * t) ** 2 > r * r) continue;
      const h = kind ? low : za + (zb - za) * t, q = j * nx + i;
      if (map[q] <= h) continue;
      if (kind && map[q] - h > out[kind]) { out[kind] = map[q] - h; out[`${kind}At`] = [a, b, low].flat().map((v) => +v.toFixed(4)); }
      map[q] = h;
    }
  };
  for (const m of path) {
    const [tx, ty, tz] = [m.x ?? x, m.y ?? y, m.z ?? z];
    if (tx === null) { z = tz; continue; }
    if (x === null) [x, y] = [tx, ty];
    const flat = Math.hypot(tx - x, ty - y) < 1e-7;
    if (!m.g) sweep([x, y], [tx, ty], z, tz, R - 1e-3, 'rapid');
    else if (m.g === 1 && flat) sweep([x, y], [tx, ty], z, tz, R - 1e-3, tz < z ? 'down' : '');
    else {
      const places = along({ g: m.g, a: [x, y, z], b: [tx, ty, tz], c: [m.cx, m.cy] }, m.g > 1 ? Math.min(0.02, 0.1 * R + 0.002) : Math.abs(tz - z) > 1e-9 ? 0.02 : 1e9);
      for (let i = 1; i < places.length; i++) sweep(places[i - 1], places[i], places[i - 1][2], places[i][2], R, '');
    }
    [x, y, z] = [tx, ty, tz];
  }
  return Object.assign(out, { each: (f) => { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f(x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell, map[j * nx + i]); } });
}
test('no rapid and no straight way down goes into metal: 12 sizes of part, 5 cutters, each way to hold it, both directions', () => {
  const T = 10 / 25.4, faults = [], seen = { rapids: 0, rings: 0 };
  for (const w of [0.25, 0.32, T, 0.5, 0.63, 0.75, 1, 1.4, 2, 2.5, 3, 4]) {
    const r = square(w, T), p = findOutline(r, r.setups[0]);
    for (const D of [0.1094, 0.125, 0.25, 0.5, 0.75]) for (const hold of ['tabs', 'skin', 'through']) for (const against of [false, true]) {
      const plan = planRing(p, { hold }, { tool: D, fin: Math.min(0.01, 0.05 * D), lane: 0.5 * D, pass: 1.5 * D, ramp: 0.05, from: 0, gap: 0.1, clear: 0.1, against, bottom: -T, loose: null, size: (v) => v.toFixed(3) });
      const far = ringWide(D) + 0.05, cut = ringIn(plan.path, D, [-far, -far, w + far, w + far], 0, w > 1.4 ? 0.015 : 0.0075), name = `${w.toFixed(2)} in, cutter ${D}, ${hold}${against ? ', against the feed' : ''}`;
      seen.rings += 1; seen.rapids += plan.path.filter((m) => !m.g).length;
      if (cut.rapid > 1e-4) faults.push(`${name}: a rapid ${cut.rapid.toFixed(4)} into metal at ${cut.rapidAt}`);
      if (cut.down > 1e-4) faults.push(`${name}: straight down ${cut.down.toFixed(4)} into metal at ${cut.downAt}`);
      // the part and the rim are whole, and what stands in the ring is the tabs with their slopes, or the skin
      let [part, rim, more] = [0, 0, 0];
      cut.each((x, y, h) => {
        const s = Math.hypot(Math.max(-x, 0, x - w), Math.max(-y, 0, y - w));
        if (Math.min(x, y, w - x, w - y) > 1e-3) part = Math.max(part, -h); else if (s > ringWide(D) + 2e-3) rim = Math.max(rim, -h);
        else if (s > 1e-3 && s < D - 2e-3 && h > plan.z + (plan.tabs.some((q) => Math.hypot(x - q.x, y - q.y) < q.half + (plan.high + 0.02) / 0.3 + D + 0.05) ? plan.high + 0.021 : 2e-3)) more = Math.max(more, h - plan.z);
      });
      if (part > 1e-6 || rim > 1e-6 || more) faults.push(`${name}: ${part.toFixed(4)} cut off the part, ${rim.toFixed(4)} off the rim, ${more.toFixed(4)} too much stands in the ring`);
    }
  }
  assert.deepEqual(faults, []);
  assert.ok(seen.rings === 360 && seen.rapids > 5000, `${seen.rings} rings, ${seen.rapids} rapids`);
});

test('a vise keeps it as it was, a block that is too small says so, and the page gets the same', () => {
  const held = { ...ROUND, holding: [{ kind: 'vise', setup: 'top', jaws: 'Y', grip: 0.1 }] };
  assert.equal(make(held).program, make(held, { cutFree: false }).program);
  const small = make(ROUND, { block: block(ROUND, 0.1) });
  assert.ok(small.warnings.some((w) => /^The block is too small to hold the part by its rim.*5\.5 × 5\.5 in/.test(w)), small.warnings.join());
  assert.ok(!small.ring);
  assert.equal(makeNeeded(ROUND, { tools: TOOLS, name: 'FREE', out: 'ngc', block: block(ROUND, 1.25) }).program, make(ROUND).program);
});

test('a part that would lie loose at the end: held twice in the vise, or by tabs where the block leaves a rim; else that is said', () => {
  const r = upright([[0, 0], [4, 0], [4, 3], [0, 3]], 0.5), o = { tools: TOOLS, name: 'LOOSE', out: 'ngc' }, notes = (m) => m.cuts.flatMap((c) => [...(c.notes || [])]).join('; ');
  // only 1/4 in bigger all round: no cutter leaves a rim
  const two = makeNeeded(r, { ...o, block: block(r, 0.25) });
  assert.deepEqual([two.ok, two.holdings.map((h) => h.how.kind), two.check.done], [true, ['vise', 'vise'], true]);
  assert.match(two.ways.find((w) => w.id === 'one').why, /What the vise holds stays on/);
  assert.doesNotMatch(notes(two), /nothing holds the part/);
  // 1 mm bigger is no other case, and 0.004 in is a block of its own size
  assert.deepEqual(makeNeeded(r, { ...o, block: block(r, 0.04) }).holdings.map((h) => h.how.kind), ['vise', 'vise']);
  assert.match(make(r, { block: block(r, 0.04) }).warnings.join(), /^Nothing holds the part at the end/);
  // by itself, from one side, it says so, and what to do
  const one = make(r, { block: block(r, 0.25) });
  assert.match(notes(one), /nothing holds the part/);
  assert.ok(one.warnings.some((w) => w === 'Nothing holds the part at the end: all the metal round it is cut away. Stick it down flat, or take a block of 5.75 × 4.75 in or more: then tabs hold it in the rim'), one.warnings.join());
  assert.equal(makeNeeded(r, { ...o, block: block(r, 0.25), cutFree: { hold: 'tabs' } }).holdings, undefined, 'somebody has chosen how it is cut free');
  // a block of its own size is held some way by itself, and clamps on the part hold it
  const own = upright([[0, 0], [4, 0], [4, 2.5], [3.5, 3], [0, 3]], 0.5);
  assert.equal(makeNeeded(own, o).holdings, undefined);
  assert.doesNotMatch(make(own, { block: undefined }).warnings.join(), /Nothing holds/);
  // a bigger block: a cutter that leaves a rim, also where a wider one would be quicker
  const wide = { tool: 90, diameter: 1.5, comment: '1-1/2 end mill, carbide' }, big = makeNeeded(r, { ...o, tools: [...TOOLS, { ...TOOLS[0], ...wide, profile: { shape: 'flat', tip_dia: 1.5 } }], block: block(r, 0.9) });
  assert.match(notes(big), /4 tabs [\d.]+ wide and [\d.]+ high hold it/);
  assert.equal(big.holdings, undefined);
  // nor does the search for fewer tools take a wider one again, for both cuts round the part, that leaves no rim: 0.6 in is room for a 3/8 cutter only. In 0.53 there is room for none: then the vise
  const mills = [[91, 0.375, '3/8 end mill, carbide'], [92, 0.75, '3/4 end mill, carbide'], [93, 1.125, '1-1/8 end mill, carbide']].map(([tool, diameter, comment]) => ({ ...TOOLS[0], tool, diameter, comment, profile: { shape: 'flat', tip_dia: diameter } })), shop = { ...o, tools: [...TOOLS, ...mills] };
  const narrow = makeNeeded(r, { ...shop, block: block(r, 0.6) }), less = makeNeeded(r, { ...shop, block: block(r, 0.53) });
  assert.match(notes(narrow), /4 tabs [\d.]+ wide and [\d.]+ high hold it/);
  assert.doesNotMatch(narrow.warnings.join(), /Nothing holds/);
  assert.deepEqual(less.holdings.map((h) => h.how.kind), ['vise', 'vise']);
});

test('a plate of its own size whose sharp edges are all broken is turned for those of its underside; where the vise does not hold it both ways, that is said', () => {
  const o = { tools: TOOLS, name: 'PLATE', out: 'ngc' }, STAY = 'The edges of its underside stay sharp: break them with a file', broken = (r) => ({ ...r, broken: 0.01 });
  // its corners cut off: with nothing said of its edges it is one side's work, as before
  const plate = upright([[0, 0], [4, 0], [4, 2.5], [3.5, 3], [0, 3]], 0.5), under = (m) => m.list.cuts.filter((c) => c.kind === 'broken' && c.holding === 2 && !c.skip).length;
  const plain = makeNeeded(plate, o);
  assert.deepEqual([plain.holdings, plain.warnings.includes(STAY)], [undefined, false]);
  const two = makeNeeded(broken(plate), o);
  assert.deepEqual([two.ok, two.holdings.map((h) => [h.side, h.how.kind]), two.check.words, under(two), two.warnings.includes(STAY)], [true, [['Top', 'vise'], ['Bottom', 'vise']], 'All of it is made', 1, false]);
  assert.doesNotMatch(two.cuts.flatMap((c) => [...(c.notes || [])]).join('; '), /nothing holds the part/);
  // somebody grips it otherwise underneath: it is still turned. Only from its top, or without that holding: as it was chosen
  assert.deepEqual(makeNeeded(broken(plate), { ...o, held: { '-Z': { grip: 0.2 } } }).holdings.map((h) => [h.side, h.how.grip])[1], ['Bottom', 0.2]);
  assert.equal(makeNeeded(broken(plate), { ...o, begin: 'one' }).holdings.length, 1);
  assert.ok(two.ways.some((w) => w.id === 'one'));
  // clamps hold it, or a ring is cut round it: it stays one holding, and the page says what is left to do by hand
  for (const more of [{ clamps: { size: [1.5, 1, 0.75] }, block: block(plate, 1.75) }, { block: block(plate, 1.25) }]) {
    const one = makeNeeded(broken(plate), { ...o, ...more });
    assert.deepEqual([one.ok, one.holdings, one.warnings.filter((w) => w === STAY).length], [true, undefined, 1], one.errors.join());
  }
});

test('a cut that is left out by hand, or gets another cutter, does not change how a plate is held: only that cut is missing', () => {
  const o = { tools: TOOLS, name: 'PLATE', out: 'ngc', partial: true }, STAY = 'The edges of its underside stay sharp: break them with a file', out = (...keys) => ({ over: Object.fromEntries(keys.map((k) => [k, { skip: true }])) });
  const plate = { ...upright([[0, 0], [4, 0], [4, 2.5], [3.5, 3], [0, 3]], 0.5), broken: 0.01 }, held = (m) => (m.holdings || []).map((h) => `${h.side} ${h.how.kind}`).join(), off = (m) => m.list.cuts.filter((c) => c.skip).map((c) => c.key).join();
  // its corner stays where one of the two ways round it is left out; it is not cut off from the top right through, with nothing that holds the part
  // (out of a block a little bigger, with nothing else to cut from its top, it is held from below only)
  for (const [p, block1] of [[plate, undefined], [{ ...plate, broken: 0 }, block(plate, 0.25)]]) for (const key of ['outline', '-Z outline']) {
    const q = { ...o, ...(block1 ? { block: block1 } : {}) }, all = makeNeeded(p, q), m = makeNeeded(p, { ...q, ...out(key) });
    assert.deepEqual([held(all), held(m), off(m), m.check.done, /a cut is left out/.test(m.check.words)], ['Top vise,Bottom vise', !block1 ? 'Top vise,Bottom vise' : key === 'outline' ? 'Bottom vise' : 'Top vise', key, false, true], `${key}: ${m.check && m.check.words}`);
    assert.doesNotMatch(m.cuts.flatMap((c) => [...(c.notes || [])]).join('; '), /nothing holds the part/);
    assert.equal(m.warnings.includes(STAY), false);
  }
  // nor does a cutter that leaves some of it
  const big = { ...TOOLS[0], tool: 95, diameter: 1, comment: '1 end mill, carbide', profile: { shape: 'flat', tip_dia: 1 } }, other = makeNeeded(plate, { ...o, tools: [...TOOLS, big], over: { '-Z outline': { tool: 95 } } });
  assert.deepEqual([held(other), other.list.cuts.find((c) => c.key === '-Z outline').tool], ['Top vise,Bottom vise', 95]);
  // a side with every cut left out is not held; its cuts stay on the list, to be cut again, and what stays sharp is said once
  const top = makeNeeded(plate, { ...o, ...out('-Z outline', '-Z edge', '-Z broken') }), rows = top.list.cuts.filter((c) => c.key.startsWith('-Z'));
  assert.deepEqual([held(top), top.warnings.filter((w) => w === STAY).length, rows.every((c) => c.skip && !c.holding && /^BOTTOM UP: /.test(c.title)), rows.some((c) => c.key === '-Z broken')], ['Top vise', 1, true, true]);
  assert.ok(top.warnings.every((w) => !/^\d+ edges? of it .* never on top/.test(w) || Number(w.split(' ')[0]) <= 5), top.warnings.join());
  assert.equal(held(makeNeeded(plate, { ...o, over: Object.fromEntries(rows.map((c) => [c.key, { skip: false }])) })), 'Top vise,Bottom vise');
  // where it is one holding with all of its cuts, it stays one
  for (const more of [{ clamps: { size: [1.5, 1, 0.75] }, block: block(plate, 1.75) }, { block: block(plate, 1.25) }]) assert.equal(makeNeeded(plate, { ...o, ...more, ...out('broken') }).holdings, undefined);
});

test('a plate is turned for the edges of its underside however its first holding is chosen; held from its top alone, it is said that they stay', () => {
  const o = { tools: TOOLS, name: 'PLATE', out: 'ngc' }, STAY = 'The edges of its underside stay sharp: break them with a file', plate = { ...upright([[0, 0], [4, 0], [4, 2.5], [3.5, 3], [0, 3]], 0.5), broken: 0.01 };
  const top = makeNeeded(plate, { ...o, held: { '+Z': { grip: 0.2 } } });
  assert.deepEqual([top.holdings.map((h) => [h.side, h.how.kind]), top.holdings[0].how.grip, top.check.done, top.warnings.includes(STAY)], [[['Top', 'vise'], ['Bottom', 'vise']], 0.2, true, false]);
  for (const chosen of [{ begin: 'one' }, { without: ['-Z'] }]) assert.equal(makeNeeded(plate, { ...o, ...chosen }).warnings.filter((w) => w === STAY).length, 1);
});

test('what another cutter would do to a plate that is turned is worked out for both of its holdings', async () => {
  const plate = { ...upright([[0, 0], [4, 0], [4, 3], [0, 3]], 0.5), broken: 0.01 }, o = { tools: TOOLS, name: 'PLATE', out: 'ngc', clock: true, machine: { rapid: 100, accel: 10, change: 2 } }, made = makeNeeded(plate, o), w = new PageWorker('/try_worker.js');
  const now = await new Promise((ok, no) => { w.onerror = no; w.onmessage = ({ data }) => { if (data.error) no(new Error(data.error)); if (data.now) ok(data.now); }; w.postMessage({ id: 1, part: plate, o: { ...o, whole: 'own' }, key: '-Z broken', tools: [] }); });
  w.terminate();
  assert.deepEqual([made.holdings.length, now.ok], [2, true]);
  assert.ok(Math.abs(now.minutes - made.clock.minutes) < 1e-6 && now.changes === made.clock.changes, `${JSON.stringify([now.minutes, now.changes])} ${JSON.stringify(made.clock)}`);
});

test('the program that the page makes, cut in metal: a plate turned over, with one cut left out, and one that stays one holding', async () => {
  const m = await modules(new URL('../../..', import.meta.url).href), plate = { ...upright([[0, 0], [4, 0], [4, 2.5], [3.5, 3], [0, 3]], 0.5), broken: 0.01 }, tools = TOOLS.map((t) => ({ ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }));
  for (const [more, holdings, left] of [[{}, 2, false], [{ over: { '-Z outline': { skip: true } } }, 2, true], [{ clamps: { size: [1.5, 1, 0.75] }, block: block(plate, 1.75) }, undefined, false]]) {
    // (how long the ring round a clamped plate goes through the air is not looked at here)
    const o = { tools, name: 'PLATE', material: 'aluminum', ...more }, { made, finds, error } = checkPart(m, plate, o, { page: true, cell: 0.0125 });
    assert.deepEqual([error, (made.holdings || []).length || undefined, finds.filter((f) => f.kind !== 'air').map(wordsOf)], [undefined, holdings, []]);
    const { part, all } = ofNeeded(m, plate, made), r = cutSides(m, part, all, tools, { cell: 0.0125 });
    assert.deepEqual([r.gouge, r.left > 0, r.rapid < 0.02], [0, left, true], JSON.stringify([holdings, r.gouge, r.gougeAt, r.left, r.leftAt, r.rapid]));
  }
});

test('which parts no vise holds, and what a file may say', () => {
  const box = { x0: 0, y0: 0, x1: 4, y1: 3 }, flat = [[0, 4], [0, 3], [0, 4], [0, 3]].map((r) => ({ runs: [r] })), none = flat.map(() => ({ runs: [] }));
  assert.equal(noVise({ box, sides: none }, 1), 'round');
  assert.equal(noVise({ box, sides: flat }, 1), '');
  assert.equal(noVise({ box, sides: flat }, 0.25), 'thin');
  assert.equal(noVise({ box: { x0: 0, y0: 0, x1: 9, y1: 8 }, sides: [[0, 9], [0, 8], [0, 9], [0, 8]].map((r) => ({ runs: [r] })) }, 1), 'wide');
  assert.deepEqual([cleanFree(false), cleanFree({ hold: 'glue' }), cleanFree({ hold: 'tabs', count: 99, high: '0.1' })], [false, null, { hold: 'tabs', high: 0.1 }]);
});
