// bolted.js - a flat part bolted down on a plate of its own: through its bore, with a washer and a screw in the middle, or through two or more of its holes. For thin parts whose
// other side no vise can hold: every cutter may go all the way round them. No page and no GPU here (tested with node --test). Lengths are inches, in the program of the holding.
//
// The plate has a low raised pad under the part, smaller than the part all round, so that the cutters end in the air beside it. The part's place on it: a round spigot in its bore and a
// pin in another hole of it, or two pins. A part with one hole only can still be turned on its spigot: then a straight edge of its raw block lies against two pins that come out again
// when the screw is tight. What stands on the part, washers and heads, are clamps to the planner (part_clamps.js): each a box that no cutter comes near.
//
//   planBolts(res, setup, piece, o) -> [shape, ...]: the ways to bolt it down, the best first, or [] with .why. shape: {
//        bolts: [{x, y, hole: how wide the part's hole is, screw: its name, d, od, t: the washer, head, high: the screw's head, z: what the washer lies on, custom: that washer has to be made, stud: beside the hole, in the middle of a wide bore}],
//        finds: [{x, y, d, high, by: 'spigot' | 'pin'}], edge: null or {y, at: [x, x], side: 'back' | 'front'}: that edge of the raw block lies against two pins there,
//        pad: {discs: [{x, y, r}], rect: null or [x0, y0, x1, y1], z: its top, where the part lies, high}, relief: [{x, y, r, deep}]: holes in it under cuts that go through, plate: {min, max}, metric,
//        table: null or [{x, y, d, od, high}]: a plate that no vise takes: the bolts that hold it on the table, beside everything that is cut}
//   boltClamps(shape)      -> the washers and heads as clamps for the planner
//   intoBolts(cuts, shape) -> {deep, what, at}: how far a cutter would get into a washer, a head, the spigot, a pin, the pad, the plate or its bolts on the table; deep 0: they all stay clear. It knows nothing of how the moves were planned
//   relieved(cuts, shape)  -> the shape with holes in its pad under the drills that go through the part, and with the bolts for the table outside of every cutter's way
//   boltWords(shape, len)  -> how it is held, what to get ready, what to do, in words
//   boltBoxes(shape)       -> what the 3D view draws: [{lo, hi, tone, mesh, off: true: it is off while the part comes and goes}]
//   plateScript(shape, o)  -> the plate as a part of its own, in Python, for a program of its own: {python, units}
import { usual } from '../usual.js';
import { viewOf, follow } from '../pockets/part_pockets.js';
import { setupFrame } from '../part_geom.js';
import { ROOM } from './part_clamps.js';

const TAU = 2 * Math.PI;
/** screws: [name, its thread, the hole it goes through, the washer's width and thickness, the head's width and height] */
const INCH = [['#6-32', 0.138, 0.15, 0.375, 0.05, 0.226, 0.138], ['#10-32', 0.19, 0.201, 0.5, 0.05, 0.312, 0.19], ['1/4-20', 0.25, 0.266, 0.625, 0.065, 0.375, 0.25], ['5/16-18', 0.3125, 0.332, 0.688, 0.065, 0.469, 0.3125],
  ['3/8-16', 0.375, 0.397, 0.813, 0.065, 0.5625, 0.375], ['1/2-13', 0.5, 0.531, 1.063, 0.095, 0.75, 0.5]];
const METRIC = [['M4x0.7', 4, 4.5, 9, 0.8, 7, 4], ['M5x0.8', 5, 5.5, 10, 1, 8.5, 5], ['M6x1', 6, 6.6, 12, 1.6, 10, 6], ['M8x1.25', 8, 9, 16, 1.6, 13, 8], ['M10x1.5', 10, 11, 20, 2, 16, 10], ['M12x1.75', 12, 13.5, 24, 2.5, 18, 12]].map(([n, ...v]) => [n, ...v.map((q) => q / 25.4)]);
export const screwsFor = (mm) => (mm ? METRIC : INCH).map(([name, d, clear, od, t, head, high]) => ({ name, d, clear, od, t, head, high }));
const LEAST = 0.03;                // ... and at the least, where a cutter has to come by near it
const BESIDE = 0.04;               // between a washer and a cutter: it is screwed down in the middle of its hole, so where it is is known
const LAP = 0.1;                   // so far a washer has to reach over the edge of the hole, all round
const INSET = 0.05;                // so much smaller than the part the pad is, all round
const CLOSE = 0.001;               // the spigot and the pins are so much smaller than their holes
const PIN = 0.25;                  // the loose pins
const k0 = (mm) => (mm ? 6.35 / 6 : 1);          // 6 mm ones
const WALL = 0.03;                 // so much is left of the spigot round the thread in it
const SLOTS = usual('table', 'slots');          // the table's T-slots, which run from left to right: one to the next, as long as nobody has said it
const WIDE = 1.75;                 // a bore wider than this is held at its edge, by screws inside of it

/** the round holes right through the part, whatever cut them: [{x, y, d}], in the program of `setup` */
function throughHoles(res, setup, piece, v) {
  const { rows, zero } = setupFrame(setup, res.bounds), k = res.units === 'mm' ? 1 / 25.4 : 1, put = (p) => rows.map((r, i) => (r[0] * p[0] + r[1] * p[1] + r[2] * p[2] - zero[i]) * k), out = [];
  for (const f of res.faces) {
    if (f.type !== 'CYLINDER' || !f.axis || f.hole === false) continue;
    const dir = f.axis.slice(3);
    if (Math.abs(rows[2][0] * dir[0] + rows[2][1] * dir[1] + rows[2][2] * dir[2]) < 1 - 1e-6) continue;
    const [x, y] = put(f.axis.slice(0, 3)), r = f.radius * k, at = out.find((q) => Math.hypot(q.x - x, q.y - y) < 1e-3);
    if (at) { at.r = Math.min(at.r, r); continue; }
    out.push({ x, y, r });
  }
  // (a keyway in it is no matter, and the end of a slot is no hole)
  const off = 0.015, dirs = Array.from({ length: 24 }, (_q, i) => [Math.cos(i * TAU / 24), Math.sin(i * TAU / 24)]), zs = [0.05, 0.3, 0.5, 0.7, 0.95].map((t) => v.bottom + t * (v.topZ - v.bottom));
  return out.filter(({ x, y, r }) => r > 0.05 && zs.every((z) => !piece.solid(x, y, z) && dirs.every(([a, b]) => !piece.solid(x + a * Math.max(0, r - off), y + b * Math.max(0, r - off), z)))
    && dirs.filter(([a, b]) => zs.slice(1, 4).every((z) => piece.solid(x + a * (r + off), y + b * (r + off), z))).length >= 16).map(({ x, y, r }) => ({ x, y, d: 2 * r }));
}

/** the part from above as cells: which are beside it, not in a hole of it, and how far each place is from there */
function shadow(v) {
  const { nx, ny, cx, cy, X0, Y0, height } = v, out = new Uint8Array(nx * ny), go = [], add = (i, j) => { if (i < 0 || j < 0 || i >= nx || j >= ny) return; const c = j * nx + i; if (!out[c] && height[c] === -Infinity) { out[c] = 1; go.push(c); } };
  for (let i = 0; i < nx; i++) { add(i, 0); add(i, ny - 1); }
  for (let j = 0; j < ny; j++) { add(0, j); add(nx - 1, j); }
  while (go.length) { const c = go.pop(), i = c % nx, j = (c - i) / nx; add(i - 1, j); add(i + 1, j); add(i, j - 1); add(i, j + 1); }
  const rim = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (out[j * nx + i] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const p = i + a, q = j + b; return p >= 0 && q >= 0 && p < nx && q < ny && !out[q * nx + p]; })) rim.push([X0 + (i + 0.5) * cx, Y0 + (j + 0.5) * cy]);
  const cell = Math.max(cx, cy), X1 = X0 + nx * cx, Y1 = Y0 + ny * cy;
  /** how far a place on the part is from its outside, a little less than it is */
  const deep = (x, y) => Math.min(x - X0, X1 - x, y - Y0, Y1 - y, ...rim.map(([a, b]) => Math.hypot(a - x, b - y))) - cell;
  const sum = new Uint32Array((nx + 1) * (ny + 1));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) sum[(j + 1) * (nx + 1) + i + 1] = out[j * nx + i] + sum[j * (nx + 1) + i + 1] + sum[(j + 1) * (nx + 1) + i] - sum[j * (nx + 1) + i];
  const none = (x0, y0, x1, y1) => { const [a, b] = [x0, x1].map((x) => Math.max(0, Math.min(nx, Math.round((x - X0) / cx)))), [c, d] = [y0, y1].map((y) => Math.max(0, Math.min(ny, Math.round((y - Y0) / cy)))), q = (i, j) => sum[j * (nx + 1) + i]; return q(b, d) - q(a, d) - q(b, c) + q(a, c) === 0; };
  return { deep, none, box: [X0, Y0, X1, Y1], area: (nx * ny - out.reduce((n, q) => n + q, 0)) * cx * cy };
}
/** the pad under the part: a disc or a rectangle, whichever is bigger, and a small one under each screw that stands beside that */
function padFor(s, bolts, middle) {
  const [X0, Y0, X1, Y1] = s.box, mid = [(X0 + X1) / 2, (Y0 + Y1) / 2], [w, h] = [X1 - X0, Y1 - Y0], discs = [], c = middle || mid, r = s.deep(...c) - INSET;
  let rect = null, most = 0;
  for (let i = 20; i > 4; i--) for (let j = 20; j > 4; j--) { const [a, b] = [w * i / 20, h * j / 20], q = [mid[0] - a / 2, mid[1] - b / 2, mid[0] + a / 2, mid[1] + b / 2]; if (a * b > most && s.none(...q)) { rect = q.map((v, n) => v + (n < 2 ? INSET : -INSET)); most = a * b; } }
  const round = r > 0 ? Math.PI * r * r : 0;
  if (round && round >= 0.95 * most) { discs.push({ x: c[0], y: c[1], r }); rect = null; } else if (!rect || rect[2] - rect[0] < 0.2 || rect[3] - rect[1] < 0.2) { rect = null; if (r > 0.1) discs.push({ x: c[0], y: c[1], r }); }
  const on = (x, y) => Math.max(...discs.map((q) => q.r - Math.hypot(x - q.x, y - q.y)), rect ? Math.min(x - rect[0], rect[2] - x, y - rect[1], rect[3] - y) : -Infinity, -Infinity);
  for (const b of bolts) { const need = b.stud ? b.d / 2 + 0.1 : b.hole / 2 + 0.06; if (on(b.x, b.y) >= need) continue; const far = Math.min(b.od / 2 + 0.1, s.deep(b.x, b.y) - INSET); if (far < need) return null; discs.push({ x: b.x, y: b.y, r: far }); }
  return discs.length || rect ? { discs, rect } : null;
}

/**
 * o: {mm, open: how far the vise opens, slots: how far the table's T-slots are apart, 0: not known, most: no more screws than that, side: 'back' | 'front': which edge of the raw block lies against the loose pins: the one that Y zero was touched off from, as only that one is known to a hair}
 * piece: pieceIn()'s, as it goes on the plate
 */
export function planBolts(res, setup, piece, { mm = false, most = 4, side = 'back', open = 6, slots = 0 } = {}) {
  const none = (why) => Object.assign([], { why }), v = viewOf(res, setup), s = shadow(v), thick = v.topZ - v.bottom, [w, h] = [s.box[2] - s.box[0], s.box[3] - s.box[1]], size = Math.min(w, h), screws = screwsFor(mm);
  if (piece.min[2] < v.bottom - 0.004 && piece.solid((s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2, v.bottom - 0.004)) return none('there is metal under it still');
  const holes = throughHoles(res, setup, piece, v);
  if (!holes.length) return none('it has no hole right through it for a screw');
  const step = mm ? 1 / 25.4 : 0.0625, up = (q, e = step) => Math.ceil(q / e - 1e-6) * e, dirs = Array.from({ length: 24 }, (_q, i) => [Math.cos(i * TAU / 24), Math.sin(i * TAU / 24)]);
  /** where a washer from r0 to r1 round a place lies flat: how high, or null */
  const seat = (x, y, r0, r1, all = 1) => {
    const zs = [];
    for (const r of [Math.min(r0 + 0.02, (r0 + r1) / 2), (r0 + r1) / 2, r1 - 0.01]) for (const [a, b] of dirs) { const p = [x + a * r, y + b * r]; if (p[0] > v.X0 && p[0] < v.X1 && p[1] > v.Y0 && p[1] < v.Y1) zs.push(v.height[v.cellAt(...p)]); }
    const z = Math.max(...zs), good = zs.filter((q) => q > z - 0.003);
    return Number.isFinite(z) && good.length >= 0.8 * all * zs.length && !piece.solid(x + (r0 + r1) / 2 * dirs[2][0], y + (r0 + r1) / 2 * dirs[2][1], z + 0.006) ? z : null;
  };
  /** The screw and washer for a hole; room: how wide they may be. tight: hardly wider than the hole, where there is no room for more: the head alone when that is wide enough */
  const boltFor = ({ x, y, d }, room, big = Infinity, tight = false, wall = 0) => {
    for (const q of screws.filter((c) => c.clear <= d + 1e-4 && c.d + 2 * wall <= d + 1e-4 && c.d <= big).reverse()) {
      if (q.head > Math.min(room, 0.6 * size)) continue;
      const own = !tight && q.od >= d + 2 * LAP - 0.02, head = tight && q.head >= d + 2 * LEAST, od = head ? q.head : own ? q.od : tight ? Math.max(q.head, up(d + 2 * LEAST)) : up(d + 2 * LAP + 0.05 * d), t = head ? 0 : own ? q.t : up(Math.max(0.125, 0.1 * d));
      if (od > room) continue;
      const z = seat(x, y, d / 2, od / 2);
      if (z === null) continue;
      return { x, y, hole: d, screw: q.name, d: q.d, od, t, head: q.head, high: q.high, z, ...(own || head ? {} : { custom: true }) };
    }
    return null;
  };
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), room = (q) => 2 * (s.deep(q.x, q.y) - BESIDE), c = { x: (s.box[0] + s.box[2]) / 2, y: (s.box[1] + s.box[3]) / 2 };
  const middle = [...holes].sort((a, b) => far(a, c) - far(b, c) || b.d - a.d)[0], bore = middle && far(middle, c) < 0.12 * size ? middle : null, others = holes.filter((q) => q !== bore), sets = [];
  // through the bore, with one screw in the middle
  if (bore && bore.d <= WIDE) for (const tight of [false, true]) { const b = boltFor(bore, room(bore), Math.max(0.2, 0.25 * size), tight, WALL); if (b && !(tight && sets.length && b.od > sets[0].bolts[0].od - 0.05)) sets.push({ bolts: [b], bore }); }
  // a wide bore: at its edge, all round, by screws that stand in it
  if (bore && bore.d > WIDE) for (const q of screws.filter((e) => e.d > 0.2 && e.d < 0.4).reverse()) {
    const away = bore.d / 2 - q.head / 2 - 0.03, n = bore.d > 4 ? 6 : bore.d > 2.5 ? 4 : 3, od = up(2 * (bore.d / 2 - away + 0.18)), z = seat(bore.x, bore.y, bore.d / 2, away + od / 2);
    if (z === null || sets.length) continue;
    sets.push({ bore, bolts: Array.from({ length: n }, (_e, i) => { const a = TAU * (i + 0.5) / n; return { x: bore.x + away * Math.cos(a), y: bore.y + away * Math.sin(a), hole: q.clear, screw: q.name, d: q.d, od, t: up(Math.max(q.t, 0.125)), head: q.head, high: q.high, z, stud: true, ...(od > q.od + 1e-6 ? { custom: true } : {}) }; }) });
  }
  // through its other holes: those that are furthest from each other
  const apart = (list) => { let best = null; for (const a of list) for (const b of list) if (a !== b && (!best || far(a.q, b.q) > best.d + 1e-6)) best = { d: far(a.q, b.q), a, b }; return best; };
  for (const tight of [false, true]) {
    const good = others.map((q) => ({ q, b: boltFor(q, room(q), 0.4, tight) })).filter((e) => e.b), pair = apart(good.slice(0, 60)), last = sets[sets.length - 1];
    if (!pair || pair.d <= 0.35 * size) continue;
    const take = [pair.a, pair.b];
    while (take.length < Math.min(most, good.length)) { const next = good.filter((e) => !take.includes(e)).map((e) => ({ e, d: Math.min(...take.map((t) => far(t.q, e.q))) })).sort((a, b) => b.d - a.d)[0]; if (!next || next.d < 0.2 * size) break; take.push(next.e); }
    if (tight && last && last.used && last.used.length >= take.length && last.bolts[0].od <= take[0].b.od + 0.03) continue;
    sets.push({ bore: bore && bore.d <= 3 ? bore : null, bolts: take.map((e) => e.b), used: take.map((e) => e.q) });
  }
  if (!sets.length) return none('no washer lies flat round a hole of it');
  // (nothing but its raw block tells how it was turned, when it has no second hole. Of a round part out of a block no wider than itself the corners are enough: that is where the pins are)
  const behind = side !== 'front', y1 = piece[behind ? 'max' : 'min'][1], in1 = behind ? -0.01 : 0.01, back = (behind ? y1 > v.Y1 - 1e-4 : y1 < v.Y0 + 1e-4) && [0.1, 0.15, 0.2, 0.8, 0.85, 0.9].every((t) => piece.solid(v.X0 + t * (v.X1 - v.X0), y1 + in1, v.topZ - 0.02)) ? y1 : null;
  const out = [];
  for (const { bolts, bore: b0, used = [] } of sets) {
    const pad = padFor(s, bolts, b0 ? [b0.x, b0.y] : null);
    if (!pad) continue;
    const tall = Math.min(0.3, 0.6 * thick), finds = [], put = (q, by) => finds.push({ x: q.x, y: q.y, d: q.d - CLOSE, high: tall, by });
    if (b0) put(b0, 'spigot');
    const free = others.filter((q) => !used.includes(q) && q.d < 1.05 && bolts.every((b) => far(q, b) > (b.od + q.d) / 2 + 0.02)).sort((a, b) => (finds.length ? far(b, finds[0]) - far(a, finds[0]) : s.deep(a.x, a.y) - s.deep(b.x, b.y)) || a.x - b.x || a.y - b.y);
    // (no pin where the pad does not reach)
    const over = (q) => Math.max(...pad.discs.map((e) => e.r - Math.hypot(q.x - e.x, q.y - e.y)), pad.rect ? Math.min(q.x - pad.rect[0], pad.rect[2] - q.x, q.y - pad.rect[1], pad.rect[3] - q.y) : -Infinity) - q.d / 2 - 0.02;
    const stands = free.filter((q) => over(q) > 0);
    if (stands.length) put(stands[0], 'pin');
    if (finds.length < 2 && !b0 && stands.length > 1) { const [a] = finds, q = stands.slice(1).sort((e, f) => far(f, a) - far(e, a))[0]; if (far(q, a) > 0.3 * size) put(q, 'pin'); }
    const edge = finds.length < 2 && back !== null ? { y: back, at: [v.X0 + 0.15 * w, v.X1 - 0.15 * w], side: behind ? 'back' : 'front' } : null;
    // (one spigot alone, and nothing to turn it by: only a part that is alike all round may be put on like that)
    if (finds.length < 2 && !edge) continue;
    const high = mm ? 5 / 25.4 : 0.1875, e = mm ? 10 / 25.4 : 0.5, over1 = (q) => up(q, e), H = over1(h + 1), far1 = edge ? Math.abs(back - c.y) + 0.75 : 0, y0 = c.y - (behind ? H / 2 : Math.max(H / 2, over1(far1))), H1 = (behind ? Math.max(H / 2, over1(far1)) : H / 2) + c.y - y0, bottom = v.bottom - (b0 ? (mm ? 25 / 25.4 : 1) - tall : mm ? 20 / 25.4 : 0.75);          // (with its spigot as thick as plate is sold)
    // (wider than the vise opens: bolts at its two ends, so far out that the cutters pass between them and the part, and that they are under no corner of its raw block)
    const onTable = Math.min(over1(w + 1), H1) > open - 0.01, bolt = screws.find((q) => q.name === (mm ? 'M10x1.5' : '3/8-16')), away = Math.max(w / 2 + 1.3, c.x - piece.min[0] + 0.6, piece.max[0] - c.x + 0.6), W = over1(onTable ? 2 * away + 1 : w + 1), rows = rowsOf(H1, slots);
    const table = onTable ? [-away, away].flatMap((x) => (rows ? [-rows / 2, rows / 2] : [0]).map((y) => ({ x: c.x + x, y: y0 + H1 / 2 + y, d: bolt.d, od: bolt.od, high: bolt.t + bolt.high }))) : null;
    out.push({ bolts, finds, edge, pad: { ...pad, z: v.bottom, high }, relief: [], table, plate: { min: [c.x - W / 2, y0, bottom], max: [c.x + W / 2, y0 + H1, v.bottom - high] }, bore: b0 ? { x: b0.x, y: b0.y, d: b0.d } : null, thick, metric: mm });
  }
  return out.length ? out : none('nothing tells how it was turned, or no pad fits under it');
}

/** how far apart the two rows of bolts for the table stand on a plate that is H deep: as many T-slots as go in it; 0: one row */
const rowsOf = (H, slots) => { const s = slots || SLOTS; return Math.max(0, Math.floor((H - 1) / s + 1e-6)) * s; };
/** The thread for a screw in the plate, from the pad down: {drill, deep}. The drill's point stays in the plate */
const threadIn = (s, b) => { const all = s.pad.z - s.plate.min[2], drill = Math.min(2 * b.d + 0.1, all - 0.3 * b.d - 0.06); return { drill, deep: drill - Math.max(0.08, 0.2 * b.d) }; };
const LONG = [0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3], LONG_MM = [6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70];
/** How long the screw is: the longest one sold that does not stand on the bottom of its thread, where it would be tight and the part loose. cut: none is right, and one is sawn off to that */
export function screwLong(s, b) {
  const { deep } = threadIn(s, b), k = s.metric ? 25.4 : 1, over = b.t + b.z - s.pad.z, most = over + deep, long = Math.max(0, ...(s.metric ? LONG_MM : LONG).map((v) => v / k).filter((v) => v <= most + 1e-4));
  return long - over >= 0.7 * b.d ? { long } : { long: Math.floor(most * k * (s.metric ? 1 : 100)) / (s.metric ? 1 : 100) / k, cut: true };
}

/** The washers with the heads on them, as clamps are: {x, y, z, w, d, h}, and bolt: how wide it really is. A clamp is a square box, and the planner keeps so much more away from it (ROOM) than it has to from
 *  a round thing whose place is known: the box is as much smaller */
export const boltClamps = (shape) => shape.bolts.map((b) => { const w = Math.max(0.02, b.od - 2 * (ROOM - BESIDE)); return { x: b.x, y: b.y, z: b.z, w, d: w, h: b.t + b.high, bolt: b.od }; });

/** what stands in a cutter's way: round things, {what, x, y, r, top}, and how high the pad and the plate are at a place */
const rounds = (s) => [...s.bolts.flatMap((b) => [{ what: 'washer', x: b.x, y: b.y, r: b.od / 2, top: b.z + b.t }, { what: 'screw', x: b.x, y: b.y, r: b.head / 2, top: b.z + b.t + b.high }]), ...s.finds.map((f) => ({ what: f.by, x: f.x, y: f.y, r: f.d / 2, top: s.pad.z + f.high })), ...(s.table || []).map((b) => ({ what: 'bolt', x: b.x, y: b.y, r: b.od / 2, top: s.pad.z - s.pad.high + b.high })), ...s.pad.discs.map((d) => ({ what: 'pad', x: d.x, y: d.y, r: d.r, top: s.pad.z }))];
/** how far a place is from the pad's rectangle */
const outside = ([x0, y0, x1, y1], x, y) => Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, y0 - y, y - y1));
/** every place of the cutters: see(x, y, z, R, cut) */
function everywhere(cuts, see) {
  for (const c of cuts) {
    if (c.skip) continue;
    const R = c.tool ? c.tool.diameter / 2 : 0;
    for (const p of c.at) if (!p.path) see(p.x, p.y, p.z, Math.max(R, (c.d || 0) / 2), c, p); else follow(p.start && p.start.x != null ? [{ g: 0, x: p.start.x, y: p.start.y, z: p.start.z }, ...p.path] : p.path, (m) => see(m.x, m.y, m.z, R, c, p), 0.03);
  }
}
const TOUCH = 0.002;
export function intoBolts(cuts, shape) {
  const all = rounds(shape), { pad, relief } = shape, floor = pad.z - pad.high, worst = { deep: 0, what: '', at: null }, high = Math.max(...all.map((q) => q.top)), put = (deep, what, x, y, z) => { if (deep > worst.deep) Object.assign(worst, { deep, what, at: [x, y, z] }); };
  everywhere(cuts, (x, y, z, R) => {
    if (z > high || !Number.isFinite(z)) return;
    // (in a hole of the pad that was made for it)
    const free = relief.find((q) => Math.hypot(q.x - x, q.y - y) + R <= q.r + 1e-6);
    if (z < floor - (free ? free.deep : 0) + 0.01) put(floor - z + 0.01, 'plate', x, y, z);
    for (const q of all) if (z < q.top - TOUCH && !(free && q.what === 'pad')) { const d = q.r + R - Math.hypot(q.x - x, q.y - y); if (d > TOUCH) put(Math.min(d, q.top - z), q.what, x, y, z); }
    if (pad.rect && !free && z < pad.z - TOUCH) { const d = R - outside(pad.rect, x, y); if (d > TOUCH) put(Math.min(d, pad.z - z), 'pad', x, y, z); }
  });
  return worst;
}
export function relieved(cuts, shape) {
  const more = new Map(), floor = shape.pad.z - shape.pad.high;
  for (const c of cuts) if (!c.skip && c.tool) for (const p of c.at) {
    let [low, r] = [Infinity, 0];
    everywhere([{ ...c, at: [p] }], (x, y, z, R) => { if (z < shape.pad.z - TOUCH) { low = Math.min(low, z); r = Math.max(r, Math.hypot(x - p.x, y - p.y) + R); } });
    if (!(low < Infinity) || r > 0.6) continue;
    const key = `${p.x.toFixed(3)} ${p.y.toFixed(3)}`, q = more.get(key) || { x: p.x, y: p.y, r: 0, deep: 0 };
    more.set(key, { ...q, r: Math.max(q.r, r + 0.03), deep: Math.max(q.deep, floor - low + 0.05, 0) });
  }
  // (not where a screw goes into the plate, or a pin stands)
  const relief = [...more.values()].filter((q) => shape.bolts.every((b) => Math.hypot(b.x - q.x, b.y - q.y) > q.r + b.d / 2 + 0.06) && shape.finds.every((f) => Math.hypot(f.x - q.x, f.y - q.y) > q.r + f.d / 2 + 0.03));
  const out = relief.length ? { ...shape, relief } : shape;
  if (!shape.table) return out;
  let [low, far] = [Infinity, -Infinity];
  const [q] = shape.table, top = floor + q.high;
  everywhere(cuts, (x, _y, z, R) => { if (z < top) { low = Math.min(low, x - R); far = Math.max(far, x + R); } });
  const { min, max } = shape.plate, mid = (min[0] + max[0]) / 2, now = Math.abs(q.x - mid), more1 = Math.max(0, Math.ceil(((Math.max(far - mid, mid - low) + q.od / 2 + 0.05) - now) * 2) / 2);
  return more1 ? { ...out, table: shape.table.map((b) => ({ ...b, x: b.x + Math.sign(b.x - mid) * more1 })), plate: { min: [min[0] - more1, min[1], min[2]], max: [max[0] + more1, max[1], max[2]] } } : out;
}

const many = (n, one, more = `${one}s`) => `${n === 1 ? (/^[aeiouM]/.test(one) ? 'an' : 'a') : n} ${n === 1 ? one : more}`;
/** len(v): a length in words */
export function boltWords(s, len) {
  const [b] = s.bolts, n = s.bolts.length, through = b.stud ? `at the edge of its bore, by ${n} screws that stand in it` : n > 1 ? `through ${n} of its holes` : 'through its bore', spigot = s.finds.find((f) => f.by === 'spigot'), pins = s.finds.filter((f) => f.by === 'pin'), top = Math.max(...s.bolts.map((q) => q.t + q.high));
  const { long, cut } = screwLong(s, b), place = (q) => `X${len(q.x).replace(/ (in|mm)$/, '')} Y${len(q.y).replace(/ (in|mm)$/, '')}`, washer = b.t ? ` and ${many(n, 'washer')} ${len(b.od)} wide and ${len(b.t)} thick` : ', no washer', screw = `${many(n, `${b.screw} screw`)} ${cut ? `cut to ${len(long)}` : `${len(long)} long`}`;
  const finds = [spigot ? `the spigot in its bore` : '', pins.length ? `${pins.length > 1 ? 'the pins in their holes' : `the pin in its hole at ${place(pins[0])}`}` : ''].filter(Boolean).join(' and ');
  const turn = s.edge ? ` Turn it until the straight ${s.edge.side} edge of its block lies against the two loose pins ${s.edge.side === 'back' ? 'behind it' : 'in front of it'}.` : '', out = s.edge ? ' Then take the two loose pins out.' : '';
  return {
    held: `Bolted down on a plate of its own, ${through}. ${b.t ? `The ${n > 1 ? 'washers with their screws stand' : 'washer with its screw stands'}` : `The screw${n > 1 ? 's stand' : ' stands'}`} ${len(top)} above it: the cutters go round ${n > 1 ? 'them' : 'it'}`,
    needs: `the plate with its pad${spigot ? `, a spigot ${len(spigot.d)} wide` : ''}${pins.length ? `, ${many(pins.length, 'pin')} ${len(pins[0].d)} wide` : ''}${s.edge ? `, two loose pins for its ${s.edge.side} edge` : ''}, ${screw}${washer}${b.custom ? ' (cut from flat bar, with a hole for the screw)' : ''}${s.table ? `. The plate is wider than the vise opens: ${s.table.length} bolts hold it on the table, at its left and right end` : ''}`,
    doIt: `Clean the pad. Lay the part flat on it${finds ? `, ${finds}` : ''}.${turn} Put the ${b.t ? (n > 1 ? 'washers and screws' : 'washer and the screw') : n > 1 ? 'screws' : 'screw'} in and tighten.${out}`,
    zero: `set by its plate: ${spigot ? `the middle of the spigot is ${place(spigot)}` : pins.length ? `the pin is at ${place(pins[0])}` : `the first screw is at ${place(b)}`}${pins.length && spigot ? `, the pin is at ${place(pins[0])}` : pins.length > 1 ? `, the other one at ${place(pins[1])}` : ''}, and the top of the pad is Z${len(s.pad.z).replace(/ (in|mm)$/, '')}`,
  };
}

// ------------------------------------------------------------------ in the 3D view
/** a round thing as triangles: [x, y, z, nx, ny, nz, ...] */
function drum(x, y, r, z0, z1, n = 40) {
  const out = [], put = (p, q) => out.push(...p, ...q);
  for (let i = 0; i < n; i++) {
    const [a, b] = [i, i + 1].map((k) => [Math.cos(k * TAU / n), Math.sin(k * TAU / n)]), p = (u, z) => [x + r * u[0], y + r * u[1], z], na = [...a, 0], nb = [...b, 0];
    put(p(a, z0), na); put(p(b, z0), nb); put(p(b, z1), nb); put(p(a, z0), na); put(p(b, z1), nb); put(p(a, z1), na);
    put([x, y, z1], [0, 0, 1]); put(p(a, z1), [0, 0, 1]); put(p(b, z1), [0, 0, 1]);
  }
  return new Float32Array(out);
}
const kept = new WeakMap();
export function boltBoxes(s) {
  if (kept.has(s)) return kept.get(s);
  const out = [], round = (tone, x, y, r, z0, z1, off) => out.push({ lo: [x - r, y - r, z0], hi: [x + r, y + r, z1], tone, mesh: drum(x, y, r, z0, z1), ...(off ? { off: true } : {}) }), { pad, plate } = s;
  out.push({ lo: plate.min, hi: plate.max, tone: 'bars' });
  if (pad.rect) out.push({ lo: [pad.rect[0], pad.rect[1], pad.z - pad.high], hi: [pad.rect[2], pad.rect[3], pad.z], tone: 'bars' });
  for (const d of pad.discs) round('bars', d.x, d.y, d.r, pad.z - pad.high, pad.z);
  for (const f of s.finds) round('stop', f.x, f.y, f.d / 2, pad.z, pad.z + f.high);
  for (const b of s.bolts) { if (b.t) round('steel', b.x, b.y, b.od / 2, b.z, b.z + b.t, true); round('jaw', b.x, b.y, b.head / 2, b.z + b.t, b.z + b.t + b.high, true); round('jaw', b.x, b.y, b.d / 2, pad.z + 0.001, b.z, true); }
  for (const b of s.table || []) { const z = pad.z - pad.high, head = b.high - b.d; round('steel', b.x, b.y, b.od / 2, z, z + head); round('jaw', b.x, b.y, 0.75 * b.d, z + head, z + b.high); }
  kept.set(s, out);
  return out;
}

// ------------------------------------------------------------------ the plate as a part of its own
/** The plate in Python (build123d and mill.py), without the lines that every part has at its head and its end: its zero is in the middle of the spigot, or of the pad, at the top of the pad.
 *  o: {name: of the part it is for, slots: how far the T-slots of the table are apart, inches, 0: not known} -> {python, units} */
export function plateScript(s, { name = 'the part', slots = 0 } = {}) {
  const mm = s.metric, k = mm ? 25.4 : 1, n = (v) => +(v * k).toFixed(mm ? 3 : 4) + 0, { pad, plate } = s, spigot = s.finds.find((f) => f.by === 'spigot'), o = spigot || (pad.rect ? { x: (pad.rect[0] + pad.rect[2]) / 2, y: (pad.rect[1] + pad.rect[3]) / 2 } : pad.discs[0]), X = (x) => n(x - o.x), Y = (y) => n(y - o.y);
  const [W, H] = [0, 1].map((a) => plate.max[a] - plate.min[a]), mx = X((plate.min[0] + plate.max[0]) / 2), my = Y((plate.min[1] + plate.max[1]) / 2), { table } = s, all = pad.z - plate.min[2], line = [];
  const say = (code, why = '') => line.push(why ? `${code.padEnd(30)} # ${why}` : code), up = 'align=(Align.CENTER, Align.CENTER, Align.MIN)', down = 'align=(Align.CENTER, Align.CENTER, Align.MAX)';
  say(`# A plate that holds ${String(name).replace(/[^\w .-]/g, '')} while its other side is cut`);
  say(`long, wide = ${n(W)}, ${n(H)}`, 'Plate');
  say(`thick = ${n(all)}`, 'Plate, with its pad');
  say(`pad = ${n(pad.high)}`, 'Pad: how high it stands over the plate');
  if (spigot) { say(`spigot = ${n(spigot.d)}`, 'Spigot: a sliding fit in the bore'); say(`spigot_high = ${n(spigot.high)}`, 'Its height'); }
  if (table) say(`slots = ${n(slots || SLOTS)}`, `T-slots of the table, from one to the next${slots ? '' : ': measure yours'}`);
  say('');
  say(`part = Pos(${mx}, ${my}, -pad) * Box(long, wide, thick - pad, ${down})`);
  if (pad.rect) say(`part += Pos(${X((pad.rect[0] + pad.rect[2]) / 2)}, ${Y((pad.rect[1] + pad.rect[3]) / 2)}, -pad) * Box(${n(pad.rect[2] - pad.rect[0])}, ${n(pad.rect[3] - pad.rect[1])}, pad, ${up})`);
  for (const d of pad.discs) say(`part += Pos(${X(d.x)}, ${Y(d.y)}, -pad) * Cylinder(${n(d.r)}, pad, ${up})`);
  if (spigot) say(`part += Cylinder(spigot / 2, spigot_high, ${up})`);
  const inIt = (b) => spigot && Math.hypot(b.x - spigot.x, b.y - spigot.y) + b.d / 2 < spigot.d / 2, { drill, deep } = threadIn(s, s.bolts[0]);
  for (const b of s.bolts) say(`part -= tapped_hole("${b.screw.replace(/x[\d.]+$/, '')}", at=(${X(b.x)}, ${Y(b.y)}, ${inIt(b) ? 'spigot_high' : 0}), depth=${n(deep + (inIt(b) ? spigot.high : 0))}, drill_depth=${n(drill + (inIt(b) ? spigot.high : 0))}, tip=False)`);
  const hole = (x, y, d, z, high, why) => say(`part -= Pos(${x}, ${y}, ${z}) * Cylinder(${n(d / 2)}, ${high}, ${down})`, why);
  for (const f of s.finds) if (f.by === 'pin') hole(X(f.x), Y(f.y), f.d, 0, n(0.4), `a pin ${n(f.d)} wide stands here, ${n(f.high)} over the pad`);
  if (s.edge) for (const x of s.edge.at) hole(X(x), Y(s.edge.y + (s.edge.side === 'back' ? 1 : -1) * PIN / 2 / k0(mm)), PIN / k0(mm), n(-pad.high), n(0.35), `a loose pin ${n(PIN / k0(mm))} wide, for the ${s.edge.side} edge of the block`);
  for (const q of s.relief) hole(X(q.x), Y(q.y), 2 * q.r, 0, n(pad.high + q.deep), 'a drill comes through the part here');
  if (table) {
    say(`apart = (wide - ${mm ? 25.4 : 1}) // slots * slots`, 'The bolts at one end, as many slots apart as go in it');
    say(`for x in (${X(table[0].x)}, ${X(table[table.length - 1].x)}):`);
    say('    for y in {-apart / 2, apart / 2}:');
    say(`        part -= Pos(x, ${my} + y, 0) * Cylinder(${mm ? 5.5 : 0.2031}, 3 * thick)`, `${mm ? 'M10' : '3/8'} bolts into the T-slots`);
  }
  return { python: `${line.join('\n')}\n`, units: mm ? 'mm' : 'inch' };
}
