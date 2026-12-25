// find_piece.js - "Find it with the probe", after every new clamping of a program for the whole part: what a touch probe should touch on the piece as it is
// then (a raw block, a faced top, a finished side, a bore), and what the touches say about where it sits. The place is worked out from the vise's stop, its
// fixed jaw and its parallels (part_hold.js); the probe says how far off that is. Lengths are inches in the program of this holding. No page here.
//
//   const plan = findPiece(piece, o)                 what to touch: the top, then a side in X and one in Y, or a bore
//   orderFor('piece', plan, plan.items)              (touch_plan.js) what the service gets: {action: 'inspect', do: 'start', ...}
//   (for holding n of part_whole.js's makeWhole(): const { piece, o } = holdingToFind(res, made, n))
//   const f = foundPiece(plan, got, o)               got: the service's rows; "0.004 in off in X: take the measured one?"
//   {action: 'inspect', do: 'take', axes: f.take}    moves this work offset by what was measured
// next_inspect.js has all of that as one box for the page: createInspect(ctx).find(...).
import { HOW, metalOf, against, roomiest, inOrder } from './touch_plan.js';
import { facesOf } from './part_measures.js';
import { pieceIn } from '../holding/part_hold.js';

/** gap: a side is felt for from so far before its place; allow: to so far behind it. little: so far off is nothing; much: more than this is no small error:
 *  the piece does not sit where it should; turned: so much askew in one inch is too much; apart: two touches on one side, at least so far from each other */
export const FIND = { gap: 0.3, allow: 0.3, little: 0.0015, much: 0.05, turned: 0.002, apart: 1 };
const CELLS = 220;

/** The piece as heights seen from above. piece: {min, max, solid(x, y, z), column(x, y)} as part_hold.js's pieceIn() gives it; without column() it is felt for in steps, which go past a thin wall in a high piece. What hangs over is taken for solid below. */
export function heightsOfPiece(piece) {
  const { min, max, solid } = piece, cell = Math.max(max[0] - min[0], max[1] - min[1]) / CELLS, w = Math.max(2, Math.round((max[0] - min[0]) / cell)), h = Math.max(2, Math.round((max[1] - min[1]) / cell));
  const z = new Float32Array(w * h).fill(min[2]), high = max[2] - 1e-4, deep = high - min[2], N = Math.max(8, Math.min(60, Math.ceil(deep / 0.03)));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = min[0] + (i + 0.5) / w * (max[0] - min[0]), y = min[1] + (j + 0.5) / h * (max[1] - min[1]);
    if (piece.column) { const runs = piece.column(x, y); z[j * w + i] = runs.length ? runs[runs.length - 1][1] : min[2]; continue; }
    let up = high, down = null;
    if (solid(x, y, high)) { z[j * w + i] = max[2]; continue; }
    for (let n = 1; n < N; n++) { const q = high - n / N * deep; if (solid(x, y, q)) { down = q; break; } up = q; }
    if (down === null) continue;
    for (let n = 0; n < 10; n++) { const q = (up + down) / 2; if (solid(x, y, q)) down = q; else up = q; }
    z[j * w + i] = down;
  }
  return { lo: [min[0], min[1], min[2]], span: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], w, h, z, bottom: min[2] };
}
/** the first metal from outside along an axis, or null */
function meets({ min, max, solid }, p, axis, sign) {
  const q = [...p], step = Math.max(0.004, (max[axis] - min[axis]) / 300), from = sign > 0 ? min[axis] : max[axis], far = max[axis] - min[axis];
  for (let d = 1e-4; d < far; d += step) {
    q[axis] = from + sign * d;
    if (!solid(...q)) continue;
    let [out, inn] = [Math.max(0, d - step), d];
    for (let n = 0; n < 12; n++) { q[axis] = from + sign * (out + inn) / 2; if (solid(...q)) inn = (out + inn) / 2; else out = (out + inn) / 2; }
    return from + sign * inn;
  }
  return null;
}
const SIDE = { left: [0, 1], right: [0, -1], front: [1, 1], back: [1, -1] };

/** touches on one side of the piece, all where there is a flat upright wall and a free way to it: [{at along the side, touch}] */
function onSide(piece, m, tip, side) {
  const [axis, sign] = SIDE[side], b = 1 - axis, { min, max } = piece, exact = piece.exact || ((_a, v) => v), out = [];
  for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88]) {
    const t = min[b] + f * (max[b] - min[b]);
    let put = null;
    // from the top down: the higher, the further from jaws and the shorter the stem
    for (let c = max[2] - Math.max(0.12, tip.r + 0.05); !put && c > min[2] + 0.05; c -= 0.06) {
      const p = [0, 0, c];
      p[b] = t;
      const v = meets(piece, p, axis, sign);
      if (v === null) continue;
      const flat = [[-tip.r, 0], [tip.r, 0], [0, 0.03], [0, -0.03]].every(([dt, dz]) => { const q = [0, 0, c + dz]; q[b] = t + dt; const g = meets(piece, q, axis, sign); return g !== null && Math.abs(g - v) < 0.004; }), to = flat ? exact(axis, v) : null;
      if (to === null) continue;
      const z = c - tip.r, s = to - sign * (tip.r + FIND.gap + 0.05), rect = [0, 0, 0, 0];
      rect[axis] = Math.min(s, to - sign * tip.r);
      rect[axis + 2] = Math.max(s, to - sign * tip.r);
      rect[b] = rect[b + 2] = t;
      if (against(m, tip, rect, z, sign > 0 ? [axis, -Infinity, to - 1.5 * m.cell] : [axis, to + 1.5 * m.cell, Infinity])) continue;
      put = { x: axis ? t : s, y: axis ? s : t, z, axis: 'XY'[axis], sign, to, gap: FIND.gap, allow: FIND.allow };
    }
    if (put) out.push({ at: t, touch: put });
  }
  return out;
}
/** Round ones that are there already, the widest first: [{x, y, r, touches}]. hole: bores that the tip gets into; else what is round outside and stands free */
function roundOnes(piece, m, tip, res, setup, hole) {
  if (!res || !setup) return [];
  const { solid } = piece, out = [];
  for (const q of facesOf(res, setup).rounds) {
    const reach = q.r - tip.r;
    if (q.hole !== hole || (hole && reach < 0.04) || (!hole && q.r < 0.2)) continue;
    for (let c = Math.min(q.hi, piece.max[2]) - Math.max(0.1, tip.r + 0.04); c > Math.max(q.lo, piece.min[2]) + 0.03; c -= 0.08) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      // (it has to be cut by now, and its wall there all round)
      const at = (a, b, d) => solid(q.x + a * (q.r + d), q.y + b * (q.r + d), c);
      if ((hole && solid(q.x, q.y, c)) || !dirs.every(([a, b]) => at(a, b, -0.012) !== hole && at(a, b, 0.012) === hole)) continue;
      if (!hole) {
        const far = q.r + tip.r + FIND.gap + 0.05, z = c - tip.r, touches = dirs.map(([a, b]) => ({ x: q.x - a * far, y: q.y - b * far, z, axis: a ? 'X' : 'Y', sign: a || b, to: a ? q.x - a * q.r : q.y - b * q.r, gap: FIND.gap, allow: FIND.allow }));
        if (dirs.some(([a, b]) => { const [p, e] = [[q.x - a * far, q.y - b * far], [q.x - a * (q.r + tip.r), q.y - b * (q.r + tip.r)]], i = a ? 0 : 1, s = a || b, wall = (i ? q.y : q.x) - s * q.r; return against(m, tip, [Math.min(p[0], e[0]), Math.min(p[1], e[1]), Math.max(p[0], e[0]), Math.max(p[1], e[1])], z, s > 0 ? [i, -Infinity, wall - 1.5 * m.cell] : [i, wall + 1.5 * m.cell, Infinity]); })) continue;
        out.push({ x: q.x, y: q.y, r: q.r, touches });
        break;
      }
      const wall = Math.sqrt(Math.max(0, q.r ** 2 - (tip.r + HOW.room) ** 2)) - 1.5 * m.cell, z = c - tip.r;
      if (against(m, tip, [q.x - reach, q.y, q.x + reach, q.y], z, [0, q.x - wall, q.x + wall]) || against(m, tip, [q.x, q.y - reach, q.x, q.y + reach], z, [1, q.y - wall, q.y + wall])) continue;
      out.push({ x: q.x, y: q.y, r: q.r, touches: dirs.map(([a, b]) => ({ x: q.x, y: q.y, z, axis: a ? 'X' : 'Y', sign: a || b, to: a ? q.x + a * q.r : q.y + b * q.r, gap: reach, allow: 0.1 })) });
      break;
    }
  }
  // (a wide one finds a piece that is further off)
  return out.sort((a, b) => b.r - a.r);
}

/**
 * What to touch to find a piece that was just clamped.
 * piece: {min, max, solid(x, y, z), exact(axis, v): the very place of a side found at about v, or null} in the program of this holding: part_hold.js's pieceIn()
 * o: {tip: {d, stem}, boxes: [{x0, y0, x1, y1, top, what}]: jaws, stop, clamps beside it, res, setup: the part and this holding, for its bores (or none),
 *     prefer: {X: 'left' | 'right', Y: 'front' | 'back'}: the sides at the stop and at the fixed jaw, way: 'sides' | 'bore' | 'round': one of `ways`, else the best}
 * -> {what: 'piece', way, ways, first: {x, y, z, near}: the top, where the tip is brought to, high, items: [{id: 'x' | 'x2' | 'y' | 'y2' | 'bore', kind, name, touches, at}], says: [lines]}
 *    or {why}: nothing can be found with a probe here
 */
export function findPiece(piece, o) {
  const tip = { r: o.tip.d / 2, stem: o.tip.stem }, map = heightsOfPiece(piece), m = metalOf(map, o.boxes || []), prefer = { X: 'left', Y: 'back', ...o.prefer }, exact = piece.exact || ((_a, v) => v);
  // the top: the highest level with room for the tip
  const at = new Map();
  for (let j = 0; j < map.h; j += 2) for (let i = 0; i < map.w; i += 2) { const z = map.z[j * map.w + i], k = Math.round(z / 0.004); if (z > map.bottom + 0.01) { if (!at.has(k)) at.set(k, { z, places: [] }); at.get(k).places.push([map.lo[0] + (i + 0.5) / map.w * map.span[0], map.lo[1] + (j + 0.5) / map.h * map.span[1]]); } }
  let first = null;
  for (const { z, places } of [...at.values()].sort((a, b) => b.z - a.z)) {
    if (places.length < 4) continue;
    const step = Math.ceil(places.length / 600), r = roomiest(m, tip, places.filter((_p, i) => i % step === 0), z);
    if (!r.why) { first = { x: r.x, y: r.y, z: exact(2, z) ?? z, near: Math.min(HOW.near, r.r - tip.r / 2) }; break; }
  }
  if (!first) return { why: 'There is no flat place on top with room for the tip' };
  const items = [], side = { X: null, Y: null };
  for (const [axis, two] of [['X', ['left', 'right']], ['Y', ['front', 'back']]]) for (const s of [prefer[axis], two.find((q) => q !== prefer[axis])]) {
    const list = side[axis] ? [] : onSide(piece, m, tip, s);
    if (list.length) side[axis] = { side: s, list, long: Math.max(...list.map((q) => q.at)) - Math.min(...list.map((q) => q.at)) };
  }
  const bore = roundOnes(piece, m, tip, o.res, o.setup, true)[0] || null, round = roundOnes(piece, m, tip, o.res, o.setup, false)[0] || null, ways = [side.X && side.Y ? 'sides' : '', round ? 'round' : '', bore ? 'bore' : ''].filter(Boolean);
  if (!ways.length && (side.X || side.Y)) ways.push('sides');
  if (!ways.length) return { why: 'No side stands free for the tip, and there is no bore it gets into', first, high: m.high };
  const way = ways.includes(o.way) ? o.way : ways[0];
  const ring = way === 'bore' ? bore : way === 'round' ? round : null;
  if (ring) items.push({ id: 'bore', kind: 'round', name: way === 'bore' ? 'bore' : 'round outside', touches: ring.touches, at: [ring.x, ring.y], want: 2 * ring.r });
  // the longer of the two sides is touched twice: that shows whether the piece is askew
  const twice = way === 'sides' ? ['X', 'Y'].filter((a) => side[a] && side[a].long >= FIND.apart).sort((a, b) => side[b].long - side[a].long)[0] : '';
  if (way === 'sides') for (const a of ['X', 'Y']) {
    if (!side[a]) continue;
    const { side: name, list } = side[a], ends = [...list].sort((p, q) => p.at - q.at), some = a === twice ? [ends[0], ends.at(-1)] : [list[0]];
    some.forEach((q, i) => items.push({ id: `${a.toLowerCase()}${i ? 2 : ''}`, kind: 'side', name: `the ${name}`, side: name, touches: [q.touch], at: [q.touch.x, q.touch.y] }));
  }
  const none = way === 'sides' ? ['X', 'Y'].filter((a) => !side[a]) : [];
  const what = way === 'bore' ? 'the top and the bore' : way === 'round' ? 'the top and the round outside on four sides' : `the top, ${[...new Set(items.map((q) => q.name))].join(' and ')}`;
  return { what: 'piece', way, ways, first, high: m.high, items: inOrder(items, [first.x, first.y], (q) => q.at), says: [`It touches ${what}.`, ...(none.length ? [`${none[0]} can't be found: no side stands free there.`] : [])] };
}

/**
 * What the touches say. got: [{id, got, at}], and {id: 'top', got}: how much higher the top is than it should be, when the probe's length is known
 * o: {show(inches) -> text}
 * -> {off: {X, Y, Z}: so far is the piece from where it should be, in the way the axes go (only what was found), turned: how much askew in one inch, or null,
 *     lines: [{axis, off, say: 'fits' | 'take' | 'seat', text}], say: the worst of them, text: one line for the page, take: {X, Y, Z} what to move the zero by, or null}
 */
export function foundPiece(plan, got, o = {}) {
  const show = o.show || ((v) => `${+v.toFixed(4)} in`), by = Object.fromEntries(got.map((r) => [r.id, r])), item = (id) => plan.items.find((q) => q.id === id), off = {};
  let turned = null;
  if (by.bore) { const q = item('bore'); off.X = by.bore.at[0] - q.at[0]; off.Y = by.bore.at[1] - q.at[1]; }
  for (const a of ['X', 'Y']) {
    const [one, two] = [a.toLowerCase(), `${a.toLowerCase()}2`].map((id) => (by[id] ? { v: by[id].got - item(id).touches[0].to, at: item(id).at[a === 'X' ? 1 : 0] } : null));
    if (one) off[a] = two ? (one.v + two.v) / 2 : one.v;
    if (one && two) turned = (two.v - one.v) / (two.at - one.at);
  }
  if (by.top) off.Z = by.top.got;
  const lines = Object.entries(off).map(([axis, v]) => {
    const far = Math.abs(v), way = { X: ['to the right', 'to the left'], Y: ['to the back', 'to the front'], Z: ['too high', 'too low'] }[axis][v > 0 ? 0 : 1];
    if (far <= FIND.little) return { axis, off: v, say: 'fits', text: `${axis} fits` };
    if (far <= FIND.much) return { axis, off: v, say: 'take', text: `${show(far)} off in ${axis}, ${way}: take the measured one?` };
    return { axis, off: v, say: 'seat', text: `${show(far)} off in ${axis}, ${way}: is it seated?` };
  });
  const askew = turned !== null && Math.abs(turned) > FIND.turned;
  const say = askew || lines.some((q) => q.say === 'seat') ? 'seat' : lines.some((q) => q.say === 'take') ? 'take' : 'fits';
  const some = lines.filter((q) => q.say === say), text = askew ? `It lies askew, ${show(Math.abs(turned) * 4)} in 4 in: is it seated?` : say === 'fits' ? 'It sits where it should' : some.length > 1 && say === 'take'
    ? `${some.map((q) => `${show(Math.abs(q.off))} off in ${q.axis}`).join(', ')}: take the measured place?` : some.map((q) => q.text).join(' ');
  return { off, turned, lines, say, text, take: say === 'fits' || askew ? null : off };
}

/** A piece in another vise that is cut with the zero of the first one, so that nothing can be put right for it alone: is it near enough? found: foundPiece()'s, room: {X, Y, Z}: so far off it may be
 *  (none for an axis: that is no matter there) -> {ok, text} */
export function sharedPiece(found, room, show = (v) => `${+v.toFixed(4)} in`) {
  const bad = found.lines.filter((q) => room[q.axis] !== undefined && Math.abs(q.off) > room[q.axis]), askew = found.turned !== null && found.turned !== undefined && Math.abs(found.turned) > FIND.turned, off = found.lines.filter((q) => q.say !== 'fits');
  const how = (list) => list.map((q) => `${show(Math.abs(q.off))} off in ${q.axis}`).join(', ');
  if (askew) return { ok: false, text: 'It lies askew. Seat it and find it again' };
  if (bad.length) return { ok: false, text: `${how(bad)}: too far to be cut with the zero that all vises share. Move that vise, or make the program with a zero for each vise` };
  return { ok: true, text: off.length ? `${how(off)}: near enough for the shared zero` : 'It sits where it should' };
}

/**
 * Holding n (0: the first one) of a program for the whole part, as findPiece() takes it: {piece, o: {boxes, res, setup, prefer}}.
 * res: the part, made: part_whole.js's makeWhole(): {block, holdings, cutBy}. The piece is what the holdings before it have left; the jaws are where this one has them
 */
export function holdingToFind(res, made, n) {
  const setups = made.holdings.map((q) => ({ name: q.setup || `holding ${q.n}`, face: q.face, origin: q.origin })), all = { ...res, setups }, h = made.holdings[n], how = h.how || {};
  const piece = h.fixture ? { ...h.box, exact: (a, v) => [h.box.min[a], h.box.max[a]].find((q) => Math.abs(q - v) < 0.01) ?? null, solid: (...p) => p.every((v, a) => v >= h.box.min[a] && v <= h.box.max[a]) } : pieceIn(all, setups[0], made.block, made.cutBy.slice(0, h.before).map((m) => ({ ...m, setup: setups[m.holding - 1] })), setups[n]), boxes = [], far = 100;
  if (how.kind === 'vise') {
    const a = how.jaws === 'X' ? 0 : 1, top = how.lies.z + how.grip, jaw = (lo, hi) => ({ x0: a ? -far : lo, x1: a ? far : hi, y0: a ? lo : -far, y1: a ? hi : far, top, what: "the vise's jaw" });
    boxes.push(jaw(how.at[0] - 3, how.at[0]), jaw(how.at[1], how.at[1] + 3));
  }
  for (const c of how.clamps || h.clamps || []) boxes.push({ x0: c.x - c.w / 2, x1: c.x + c.w / 2, y0: c.y - c.d / 2, y1: c.y + c.d / 2, top: (c.z ?? piece.max[2]) + c.h, what: 'a clamp' });
  return { piece, o: { boxes, res: all, setup: setups[n], prefer: { X: how.stop || 'left', Y: how.fixed || 'back' } } };
}
