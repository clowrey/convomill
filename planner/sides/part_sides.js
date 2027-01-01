// part_sides.js - all the sides a part needs: which ones, in what order, how the part stands for each, and how much of the
// metal each has to cut when the ones before it are done. No page and no GPU here (tested with node --test).
import { heightsAt } from '../holes/part_holes.js';
import { otherFace, turnWords, setupFrame, blankSetup } from '../part_geom.js';
import { viewOf } from '../pockets/part_pockets.js';
import { heldRound, fromBelow, rimsOf } from './part_piece.js';
import { undercutsOf, inUndercut } from '../grooves/part_undercut.js';
import { withoutGrooves } from '../grooves/part_bore_groove.js';
import { SIDES } from '../read-files/step_design.js';
import { roundOver } from '../tools/tool_forms.js';
import { hypot, hypot3 } from '../length.js';

export const sideName = (face) => (SIDES.find(([f]) => f === face) || ['', 'Side'])[1];
/** the ending of a side's program name; first: the first program's setup */
export const sideEnd = (first, face) => ({ Bottom: '_B', Front: '_F', Back: '_K', Left: '_L', Right: '_R', Top: '_T' }[sideOf(first, face)]);

// ------------------------------------------------------------------ which sides
const OFF = 0.004;                 // inches: how far off the skin is looked from, on a small part less: what hangs over by less is no undercut
const DEEP = 5, LONG = 2;          // how many times its own width a cutter goes down without trouble, and how many inches (a drill goes further)
const PART = 0.12;                 // this much of a face has to be out of sight: a sliver beside an edge is only the way it is looked at
const looks = new WeakMap();
/** the part's skin at many places: [{face, area, see: a bit for each of SIDES that sees it, fit: those from where it is not too
 *  narrow for how far down it is, near: and where a cutter needs no very long reach, at}]. A place on the block's own surface is left out: there is nothing to cut. A hole at an
 *  angle is seen from a side only when that sees all of it */
export function skinSeen(res) {
  if (looks.has(res)) return looks.get(res);
  // all triangles in inches, and the same with each axis in turn as the upright one: a line along it meets the part or not
  const k = res.units === 'mm' ? 1 / 25.4 : 1, tri = new Float64Array(res.tris.length * 3), faces = [];
  let v0 = 0, t0 = 0;
  for (const f of res.faces) {
    for (let i = t0 * 3; i < (t0 + f.t) * 3; i++) for (let a = 0; a < 3; a++) tri[i * 3 + a] = res.verts[(v0 + res.tris[i]) * 3 + a] * k;
    faces.push({ ...f, t0 });
    v0 += f.v;
    t0 += f.t;
  }
  const ways = [0, 1].map((a) => { const t = new Float64Array(tri.length); for (let i = 0; i < tri.length; i += 3) { t[i] = tri[i + (a + 1) % 3]; t[i + 1] = tri[i + (a + 2) % 3]; t[i + 2] = tri[i + a]; } return t; }).concat([tri]);
  const box = { min: res.bounds.min.map((v) => v * k), max: res.bounds.max.map((v) => v * k) };
  const off = Math.min(OFF, 0.003 * Math.hypot(...box.min.map((v, i) => box.max[i] - v)));
  const size = faces.map((f) => { let a = 0; for (let t = f.t0; t < f.t0 + f.t; t++) a += areaOf(tri, t * 9); return a; }), all = size.reduce((n, a) => n + a, 0) || 1;
  /** where a line along an axis (0 to 2) through q meets the skin */
  const along = (q, a) => heightsAt(ways[a], q[(a + 1) % 3], q[(a + 2) % 3]);
  const out = [];
  faces.forEach((f, n) => {
    if (!(size[n] > 0)) return;
    const some = Math.max(faces.length > 2000 ? 10 : 20, Math.min(240, Math.ceil(size[n] / all * 3000))), each = size[n] / some, mine = [], hollow = f.type === 'CYLINDER' && !!f.hole, D = hollow ? 2 * f.radius * k : 0;
    let gone = 0, next = each / 2, i = 0;
    for (let t = f.t0; t < f.t0 + f.t; t++) {
      const o = t * 9, a = areaOf(tri, o);
      gone += a;
      if (!(a > 0)) continue;
      for (; next < gone; next += each, i += 1) {
        // spread over the triangle, the same places every time, and not right on its edges
        let [u, v] = [(0.5 + i * 0.7548776662) % 1, (0.5 + i * 0.5698402909) % 1];
        if (u + v > 1) [u, v] = [1 - u, 1 - v];
        [u, v] = [u, v].map((w) => 0.01 + 0.97 * w);
        const p = [0, 1, 2].map((j) => tri[o + j] + u * (tri[o + 3 + j] - tri[o + j]) + v * (tri[o + 6 + j] - tri[o + j])), m = normalOf(tri, o), q = p.map((c, j) => c + off * m[j]);
        if (q.some((c, j) => c < box.min[j] - off / 2 || c > box.max[j] + off / 2)) continue;
        // what is over it and under it along each axis, and how far it is to the wall it faces
        let see = 0, fit = 0, near = 0, wide = Infinity, long = LONG;
        const axis = [0, 1, 2].find((j) => Math.abs(m[j]) > 0.99), free = [];
        for (let j = 0; j < 3; j++) {
          let [over, under] = [Infinity, -Infinity];
          for (const h of along(q, j)) if (h > q[j]) over = Math.min(over, h); else under = Math.max(under, h);
          if (over === Infinity) free.push([`+${'XYZ'[j]}`, box.max[j] - q[j]]);
          if (under === -Infinity) free.push([`-${'XYZ'[j]}`, q[j] - box.min[j]]);
          if (j === axis) wide = m[j] > 0 ? over - q[j] : q[j] - under;
        }
        if (hollow) {
          wide = D;
          // round all the way: beyond the wall across from it there is metal. That is drilled, however deep
          const far = p.map((c, j) => c + (D + 2 * off) * m[j]);
          if (along(far, 2).filter((h) => h > far[2]).length % 2) wide = long = Infinity;
        }
        for (const [face, deep] of free) { const b = bit(face); see |= b; if (deep <= DEEP * wide + 0.05) { fit |= b; if (deep <= long + 0.05) near |= b; } }
        mine.push({ face: n, type: f.type, area: each, see, fit, near, at: p, n: m, slant: hollow && Math.max(...f.axis.slice(3).map(Math.abs)) < 1 - 1e-5 });
      }
    }
    // a face is cut from one side down to its bottom: easily, or not
    for (const [face] of SIDES) for (const is of ['fit', 'near']) { const b = bit(face), mark = mine.filter((q) => q.see & b), most = mark.filter((q) => q[is] & b).length > 0.8 * mark.length; for (const q of mark) if (most) q[is] |= b; else q[is] &= ~b; }
    // a hole at an angle: what is seen of its mouth is no reason to drill it from there
    if (hollow) for (const [face] of SIDES) {
      const a = Math.abs(f.axis['XYZ'.indexOf(face[1]) + 3]), b = bit(face);
      if (a > 1 - 1e-5 || mine.filter((q) => q.see & b).length > 0.97 * mine.length) continue;
      for (const q of mine) for (const is of ['see', 'fit', 'near']) q[is] &= ~b;
    }
    out.push(...mine);
  });
  // a T-slot, a dovetail or a groove is cut from the side its mouth is on. (There is one only where something looks down on a floor)
  const tails = [];
  for (const [face] of SIDES) {
    const b = bit(face), a = 'XYZ'.indexOf(face[1]), up = face[0] === '+' ? 1 : -1;
    if (!out.some((q) => q.type === 'PLANE' && q.n[a] * up < -0.1 && !(q.see & bit(otherFace(face))))) continue;
    const setup = blankSetup(res, face), slots = undercutsOf(res, setup), { rows, zero } = setupFrame(setup, res.bounds);
    if (slots.some((q) => q.type === 'dovetail')) tails.push(face);
    if (slots.length) for (const q of out) if (inUndercut(slots, ...rows.map((r, i) => r[0] * q.at[0] + r[1] * q.at[1] + r[2] * q.at[2] - zero[i] * k))) { q.see |= b; q.fit |= b; q.near |= b; }
  }
  // (seen along it, a dovetail's sharp corners are there for no round cutter: it is always made from its mouth)
  out.tails = tails;
  looks.set(res, out);
  return out;
}
const bit = (face) => 1 << SIDES.findIndex(([f]) => f === face);
const cross = (tri, o) => {
  const [a, b, c, x, y, z] = [tri[o + 3] - tri[o], tri[o + 4] - tri[o + 1], tri[o + 5] - tri[o + 2], tri[o + 6] - tri[o], tri[o + 7] - tri[o + 1], tri[o + 8] - tri[o + 2]];
  return [b * z - c * y, c * x - a * z, a * y - b * x];
};
const areaOf = (tri, o) => Math.hypot(...cross(tri, o)) / 2;
const normalOf = (tri, o) => { const n = cross(tri, o), l = Math.hypot(...n) || 1; return n.map((v) => v / l); };

/**
 * The sides a part still needs when the ones in `done` ('+Z', ...) are cut:
 *   {sides: [{face, area: how much of the skin it is needed for}], in the order they are made, never: [{type, area, at}]: the
 *    faces, or the part of one, that no side gets to}
 * given: faces the part's own Python has setups for: they are taken before others; over: the opposite side is needed anyway, for
 * what stands under the part or round it; share, inches: another side is worth it from this share of the whole skin on, or from this many square inches
 */
export function sidesNeeded(res, done, { given = [], over = false, share = 0.0004, inches = 0.004 } = {}) {
  res = withoutGrooves(res);
  const seen = skinSeen(res), sum = (list) => list.reduce((n, q) => n + q.area, 0), least = Math.min(share * sum(seen), inches), had = done.reduce((m, f) => m | bit(f), 0);
  const count = new Map();
  for (const q of seen) count.set(q.face, (count.get(q.face) || 0) + 1);
  const whole = (list) => { const n = new Map(); for (const q of list) n.set(q.face, (n.get(q.face) || 0) + 1); return list.filter((q) => n.get(q.face) > Math.max(1, PART * count.get(q.face))); };
  // from where a cutter gets there easily, else from where it is seen at all. (Round the part it goes as far down from the opposite side as from the first)
  const first = done[0] ? otherFace(done[0]) : '', from = (q) => q.near | (first && q.fit & bit(first)) || q.see, want = whole(seen.filter((q) => !(q.see & had))), sides = [];
  // a thread or a fit that goes in only part of the way is made from its own side, also in a hole that is open right through
  const deep = [...(over && first ? [first] : []), ...seen.tails, ...[...(res.threads || []), ...(res.reams || [])].filter((t) => t.depth != null && t.method !== 'hand_tap').map((t) => t.face)];
  // so are letters and lines on a side: nothing of the shape says that they are there
  const anyway = [...new Set([...deep, ...(res.engravings || []).map((e) => e.face)])].filter((f) => !done.includes(f));
  let todo = want;
  for (;;) {
    let best = null;
    // (what a side gets to is its work, when it is needed anyway)
    const must = anyway.find((f) => !sides.some((q) => q.face === f));
    if (must) best = { face: must, area: Math.max(least, sum(todo.filter((q) => (deep.includes(must) ? q.see : from(q)) & bit(must)))), sure: true, easy: !deep.includes(must) };
    const own = given.filter((f) => !done.includes(f) && !sides.some((q) => q.face === f) && sum(todo.filter((q) => from(q) & bit(f))) >= least);
    if (!best) for (const [face] of SIDES) { if (done.includes(face) || sides.some((q) => q.face === face) || (own.length && !own.includes(face))) continue; const area = sum(todo.filter((q) => from(q) & bit(face))); if (!best || area > best.area * 1.02) best = { face, area }; }
    if (!best || (!best.sure && (best.area < least || !(best.area > 0)))) break;
    sides.push(best);
    todo = whole(todo.filter((q) => !((best.sure && !best.easy ? q.see : from(q)) & bit(best.face))));
  }
  // one that those after it make needless is left out
  for (const s of sides) {
    if (s.sure) continue;
    const others = sides.filter((q) => q !== s && !q.no).reduce((n, q) => n | bit(q.face), 0);
    if (sum(whole(want.filter((q) => from(q) & bit(s.face) && !(from(q) & others)))) < least) s.no = true;
  }
  // the opposite side first: then the part has its size, and is held by that
  const never = [];
  for (const q of whole(want.filter((o) => !o.see))) { const f = never.find((o) => o.face === q.face); if (f) f.area += q.area; else never.push({ face: q.face, type: q.type, area: q.area, at: q.at, slant: q.slant }); }
  // the others so that none cuts with a long reach what another one gets to easily
  const list = sides.filter((s) => !s.no), out = [], far = (s, t) => sum(want.filter((q) => q.near & bit(t.face) && !(q.near & bit(s.face)) && q.see & bit(s.face)));
  for (const s of list) if (s.face === first) out.push(...list.splice(list.indexOf(s), 1));
  while (list.length) { const next = list.find((s) => list.every((t) => t === s || far(s, t) < least)) || list[0]; out.push(...list.splice(list.indexOf(next), 1)); }
  return { sides: out.map(({ face, area }) => ({ face, area })), never: never.filter((q) => q.area >= least).sort((a, b) => b.area - a.area) };
}
/** what no side gets to, in words; '' when there is nothing */
export function neverWords(never) {
  if (!never.length) return '';
  const holes = never.filter((q) => q.type === 'CYLINDER' && q.slant).length, what = [holes ? (holes > 1 ? 'holes at an angle' : 'a hole at an angle') : '', never.some((q) => !q.slant) ? 'an undercut' : ''].filter(Boolean).join(' and ');
  return `No side gets to all of it: ${what} can't be cut with the part square in the vise.`;
}
/** how much of its skin no side gets to, as a share; of: of what of it */
const outOfSight = (res, of) => { const seen = skinSeen(withoutGrooves(res)); return seen.reduce((n, q) => n + (q.see || !of(q) ? 0 : q.area), 0) / (seen.reduce((n, q) => n + q.area, 0) || 1); };
/** a part that is far from finished whatever is done, for its holes at an angle as well: a long search for better tools is for nothing */
export const neverWhole = (res) => outOfSight(res, () => true) >= HIDDEN;
/** has it nothing but the six sides of its own box? */
export const plainBlock = (res) => !skinSeen(withoutGrooves(res)).length;
const HIDDEN = 0.08;                // from this share of its skin on, what no side gets to is no corner of a part any more (of the 121 real parts looked at it was under 2 % in all that can be milled, and over 14 % in the others)
/** A part that is no work for a mill, in words; '' for all others: a good deal of its skin (its holes at an angle aside) lies where no cutter gets to from any side, as in a ball bearing, a ball nut, or a tube that is pressed flat */
export function hiddenWords(res) {
  const share = outOfSight(res, (q) => !q.slant);
  return share < HIDDEN ? '' : `It can't be milled whole: ${Math.round(share * 100)} % of its surface lies inside or under other metal, where no cutter gets from any side. So it is when several pieces are saved as one, as in a bearing, or a thread or a ball groove is drawn in full`;
}
/** A part that lies aslant in its drawing, as it does in the machine it was drawn for: its large flat faces are square to each other, and to nothing else. In words, with what to do; '' when it lies straight */
export function asDrawn(res) {
  const by = [], v = res.verts, t = res.tris;
  let [t0, v0, all] = [0, 0, 0];
  for (const f of res.faces) {
    if (f.type === 'PLANE') for (let i = t0; i < t0 + f.t; i += 1) {
      const [a, b, c] = [0, 1, 2].map((j) => 3 * (v0 + t[3 * i + j])), u = [0, 1, 2].map((k) => v[b + k] - v[a + k]), w = [0, 1, 2].map((k) => v[c + k] - v[a + k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
      if (l < 1e-12) continue;
      all += l;
      const e = n.map((q) => q / l), same = by.find((q) => Math.abs(q.n[0] * e[0] + q.n[1] * e[1] + q.n[2] * e[2]) > 0.9999);
      if (same) same.area += l; else if (by.length < 60) by.push({ n: e, area: l });
    }
    t0 += f.t;
    v0 += f.v;
  }
  by.sort((a, b) => b.area - a.area);
  if (!by.length || by[0].area < 0.35 * all) return '';
  const off = ({ n }) => Math.acos(Math.min(1, Math.max(...n.map(Math.abs)))) * 180 / Math.PI, straight = by.filter((q) => off(q) < 0.3).reduce((s, q) => s + q.area, 0), square = by.filter((q) => { const d = Math.abs(q.n.reduce((s, x, i) => s + x * by[0].n[i], 0)); return d > 0.999 || d < 0.02; }).reduce((s, q) => s + q.area, 0);
  if (off(by[0]) < 0.5 || straight > 0.4 * all || square < 0.7 * all) return '';
  return `It lies aslant in its drawing: its largest flat face leans by ${+off(by[0]).toFixed(1)} degrees. Turn it there so that this face lies flat, save it again, and all of it is easier to hold and to cut`;
}
/** the part's lowest places over the cells of viewOf(res, setup); Infinity: nothing there */
function lowest(res, setup) {
  const back = blankSetup(res, otherFace(setup.face)), v = viewOf(res, setup), w = viewOf(res, back), { rows, shift } = turnBetween(res, setup, back), low = new Float32Array(v.nx * v.ny).fill(Infinity);
  for (let c = 0; c < low.length; c++) {
    const x = v.X0 + (c % v.nx + 0.5) * v.cx, y = v.Y0 + (Math.floor(c / v.nx) + 0.5) * v.cy, z = w.height[w.cellAt(rows[0][0] * x + rows[0][1] * y + shift[0], rows[1][0] * x + rows[1][1] * y + shift[1])];
    if (z !== -Infinity) low[c] = shift[2] - z;
  }
  return low;
}
/** where the part has nothing, how far down it reaches round that place, over the same cells (rimsOf()) */
export const rimOf = (res, setup) => { const v = viewOf(res, setup); return (v.rim ||= rimsOf(lowest(res, setup), v.nx, v.ny)); };
/** What the first program leaves for the opposite side: {face, needed: is that needed at all, for what stands under the part, round it
 *  or in it, left: it leaves metal on that this side should have cut, block: the piece as it is then, {min, max} in the first one's
 *  program}. heights: the piece as it was cut (makeProgram()'s), block: the one it was cut from, r: the smallest cutter's radius */
export function afterFirst(res, first, heights, block, r) {
  const v = viewOf(res, first), n = v.nx * v.ny, stock = new Float32Array(n), bounds = { min: [v.X0, v.Y0, v.bottom], max: [v.X1, v.Y1, v.topZ] };
  const at = (x, a, m) => Math.min(m - 1, Math.max(0, Math.floor((x - heights.lo[a]) / heights.span[a] * m)));
  for (let c = 0; c < n; c++) stock[c] = heights.z[at(v.Y0 + (Math.floor(c / v.nx) + 0.5) * v.cy, 1, heights.h) * heights.w + at(v.X0 + (c % v.nx + 0.5) * v.cx, 0, heights.w)];
  // (what is left for a side behind a wall is not the opposite one's)
  if (heights.ends) for (let c = 0; c < n; c++) if (heights.ends.to[c] > -Infinity && stock[c] < heights.ends.to[c] + 0.005) stock[c] = v.height[c];
  const round = heldRound(heights, bounds, block), b = fromBelow({ stock, part: v.height, low: lowest(res, first), w: v.nx, h: v.ny, cx: v.cx, cy: v.cy, bottom: v.bottom, r, tol: 0.005 }), side = round.share > 0 ? block : bounds;
  return { face: otherFace(first.face), needed: v.bottom - block.min[2] > 0.002 || round.share > 0.12 || b.gone > 0.005, left: b.left > 0.005 || round.share > 0.12,
    block: { min: [side.min[0], side.min[1], block.min[2]], max: [side.max[0], side.max[1], Math.min(block.max[2], bounds.max[2])] } };
}

// ------------------------------------------------------------------ how it stands, in words
/** a side's name as somebody sees it who has the first program's part before them: 'Front', whatever the model calls it */
export function sideOf(first, face) {
  const up = setupFrame({ face }, ZERO).rows[2], d = setupFrame(first, ZERO).rows.map((r) => Math.round(r[0] * up[0] + r[1] * up[1] + r[2] * up[2]));
  return sideName(SIDES.find(([f]) => ['X', 'Y', 'Z'].every((a, i) => d[i] === (f[1] === a ? (f[0] === '+' ? 1 : -1) : 0)))[0]);
}
/** whose side a program is, in words, by its origin (server.py): 'The other side of PLATE', 'The front of PLATE' */
export const sideSaid = (o) => `The ${!o.called || o.called === 'bottom' ? 'other side' : /left|right/.test(o.called) ? `${o.called} side` : o.called} of ${o.based}`;
/** what its setup() is called in the part's Python */
export const setupName = (first, face) => ({ Bottom: 'back', Back: 'rear' }[sideOf(first, face)] || sideOf(first, face).toLowerCase());
const ZERO = { min: [0, 0, 0], max: [1, 1, 1] };
/** how the part gets from the first program's place to this side's: exactly as setupFrame() turns it. size: what it measures then,
 *  [x, y, z] in inches: one that is tall for its base needs more than a vise */
export function standWords(first, face, size = null, mm = false) {
  const name = sideOf(first, face).toLowerCase(), a = setupFrame(first, ZERO).rows, b = setupFrame({ face }, ZERO).rows;
  if (name === 'bottom') return `Turn the part over ${turnWords(first.face || '+Z')}.`;
  if (name === 'top') return 'Its top is up, as at first.';
  // where the first program's axis is now: [x, y, z] in this one's
  const long = (v) => (mm ? `${+(v * 25.4).toFixed(1)} mm` : `${+v.toFixed(3)} in`), at = (i) => b.map((r) => Math.round(r[0] * a[i][0] + r[1] * a[i][1] + r[2] * a[i][2])), [x, y, z] = at(2);
  const top = y > 0 ? 'towards the back' : y < 0 ? 'towards you' : x > 0 ? 'to the right' : 'to the left';
  const stays = at(0)[0] === 1 ? 'Its left side stays on the left' : at(1)[1] === 1 ? 'Its front stays in front' : '';
  return z ? '' : `Stand it with its ${name}${/left|right/.test(name) ? ' side' : ''} up and its top ${top}.${stays ? ` ${stays}.` : ''}${size && size[2] > 2.5 * Math.min(size[0], size[1]) ? ` It stands ${long(size[2])} high and is only ${long(Math.min(size[0], size[1]))} thick: hold it against something upright.` : ''}`;
}

// ------------------------------------------------------------------ what is left for a side
/** the turn from one setup's program to another's: {rows, shift}, a point p is at rows * p + shift there (inches) */
export function turnBetween(res, from, to) {
  const k = res.units === 'mm' ? 1 / 25.4 : 1, [a, b] = [setupFrame(from, res.bounds), setupFrame(to, res.bounds)];
  const rows = b.rows.map((r) => a.rows.map((q) => r[0] * q[0] + r[1] * q[1] + r[2] * q[2]));
  return { rows, shift: rows.map((r, i) => (r[0] * a.zero[0] + r[1] * a.zero[1] + r[2] * a.zero[2] - b.zero[i]) * k) };
}
/** the numbers of the cells that the middles of a grid's cells and heights fall in, in a map seen from another side: per axis
 *  of the grid what it adds to the number, and to the height there. far: nothing is there */
export function through({ rows, shift }, map, X, Y, Z) {
  const axis = (r) => [0, 1, 2].find((i) => Math.abs(r[i]) > 0.5), P = [X, Y, Z], add = [X, Y, Z].map((q) => new Int32Array(q.length)), high = [X, Y, Z].map((q) => new Float64Array(q.length)), off = [X, Y, Z].map((q) => new Uint8Array(q.length));
  for (const [d, n, by] of [[0, map.w, 1], [1, map.h, map.w]]) {
    const a = axis(rows[d]);
    P[a].forEach((v, i) => { const c = Math.floor((rows[d][a] * v + shift[d] - map.lo[d]) / map.span[d] * n); if (c < 0 || c >= n) off[a][i] = 1; else add[a][i] += c * by; });
  }
  const a = axis(rows[2]);
  P[a].forEach((v, i) => { high[a][i] = rows[2][a] * v + shift[2]; });
  return { add, high, off, z: map.z };
}
const works = new WeakMap(), heaped = new WeakMap();          // heaped: how high the metal is when these programs are done, by their list: a side is planned many times
/**
 * What a side has to cut when the setups before it are done: the metal round and in the part that none of them sees from
 * above. Over the cells of viewOf(res, setup):
 *   {v, from, to: the lowest and the highest of it in each cell (from = Infinity: none), core: 1 where that is no sliver
 *    beside what is cut already, has(p): is there any in this pocket, gone(x, y, z): is there none of it over z at a place,
 *    metal: the highest metal, part or not, in each cell, as the programs before it really left it, null when that is not known}
 * made: [{setup: its name, lo, span, w, h, z, ends}]: the heights those programs leave, each in its own coordinates (cutHeights())
 * ends: for each of `before` where its cuts end over the part's floor (endsOf() in part_ends.js), or null: what is under that is not gone
 */
export function workFor(res, before, setup, made = null, ends = before.map((s) => ((made || []).find((m) => m.setup === s.name) || {}).ends || null)) {
  const key = JSON.stringify([before.map((s, i) => [s.face, s.origin, ends[i] ? ends[i].key : '']), setup.face, setup.origin]);
  if (!works.has(res)) works.set(res, new Map());
  const mine = works.get(res);
  if (!mine.has(key)) mine.set(key, look(res, before, setup, ends));
  const work = mine.get(key), maps = (made || []).map((m) => ({ ...m, setup: before.find((s) => s.name === m.setup) })).filter((m) => m.setup);
  if (!made || maps.length !== before.length) return { ...work, metal: null };
  if (!heaped.has(made)) heaped.set(made, []);
  const list = heaped.get(made);
  let was = list.find((q) => q.v === work.v && q.key === key);
  if (!was) list.push(was = { v: work.v, key, metal: highest(res, work.v, setup, maps) });
  return { ...work, metal: was.metal };
}
export const gridOf = (v) => {
  const nz = Math.max(20, Math.min(240, Math.ceil((v.topZ - v.bottom) / Math.max(v.cx, v.cy)))), cz = (v.topZ - v.bottom) / nz;
  return { nz, cz, X: Array.from({ length: v.nx }, (_q, i) => v.X0 + (i + 0.5) * v.cx), Y: Array.from({ length: v.ny }, (_q, j) => v.Y0 + (j + 0.5) * v.cy), Z: Array.from({ length: nz }, (_q, n) => v.bottom + (n + 0.5) * cz) };
};
export const mapOf = (v) => ({ lo: [v.X0, v.Y0], span: [v.X1 - v.X0, v.Y1 - v.Y0], w: v.nx, h: v.ny, z: v.height });

function look(res, before, setup, ends = []) {
  const v = viewOf(res, setup), { nx, ny, height } = v, { nz, cz, X, Y, Z } = gridOf(v), n = nx * ny;
  const views = before.map((s, i) => ({ view: viewOf(res, s), turn: turnBetween(res, setup, s), at: ends[i] || null })), ways = views.map(({ view, turn, at }) => through(turn, at ? { ...mapOf(view), z: at.height } : mapOf(view), X, Y, Z));
  const coarse = Math.max(v.cx, v.cy, ...views.map(({ view }) => Math.max(view.cx, view.cy))), thin = 1.6 * coarse + cz;
  /** does none of the setups before it see this very place? */
  const hidden = (x, y, z) => views.every(({ view, turn: { rows, shift }, at }) => {
    const [a, b, c] = rows.map((r, i) => r[0] * x + r[1] * y + r[2] * z + shift[i]);
    return (at && at.under(a, b, c)) || heightsAt(view.tri, a, b).some((h) => h > c);
  });
  // (under a hole that comes out in a pocket or a wider hole of the side across is that one's metal)
  const rim = rimOf(res, setup), from = new Float32Array(n).fill(Infinity), to = new Float32Array(n).fill(-Infinity), some = new Uint8Array(n), at = new Int32Array(ways.length), up = new Float64Array(ways.length);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, floor = height[c] > -Infinity ? height[c] : rim[c] < Infinity ? Math.max(rim[c], v.bottom) : v.bottom, low = Math.max(0, Math.ceil((floor - v.bottom) / cz - 0.5));
    let off = false;
    for (let q = 0; q < ways.length; q++) { const w = ways[q]; at[q] = w.add[0][i] + w.add[1][j]; up[q] = w.high[0][i] + w.high[1][j]; if (w.off[0][i] || w.off[1][j]) off = true; }
    if (off) continue;
    let run = 0;
    const end = (k) => {                       // a run of `run` samples from the one numbered k up
      const [a, b] = [Math.max(floor, v.bottom + k * cz), v.bottom + (k + run) * cz];
      // hardly thicker than a cell: it may only be where a wall runs through one. That is looked at exactly
      if (run * cz > thin || hidden(X[i], Y[j], (a + b) / 2)) { if (a < from[c]) from[c] = a; if (b > to[c]) to[c] = b; some[c] = 1; }
      run = 0;
    };
    for (let k = nz - 1; k >= low; k--) {
      let gone = false;
      for (let q = 0; q < ways.length && !gone; q++) { const w = ways[q]; gone = w.off[2][k] === 1 || w.z[at[q] + w.add[2][k]] < up[q] + w.high[2][k]; }
      if (!gone) run += 1; else if (run) end(k + 1);
    }
    if (run) end(low);
  }
  // a row of cells beside what is cut is only the grid
  const core = new Uint8Array(n), r = Math.max(1, Math.ceil(coarse / Math.min(v.cx, v.cy) - 0.01));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let all = some[j * nx + i];
    for (let b = -r; b <= r && all; b++) for (let a = -r; a <= r && all; a++) { const [p, q] = [i + a, j + b]; if (p >= 0 && q >= 0 && p < nx && q < ny && !some[q * nx + p] && height[q * nx + p] < to[j * nx + i] - 2 * cz) all = 0; }
    core[j * nx + i] = all;
  }
  return { v, from, to, core,
    has(p) {
      let on = 0, all = 0, core1 = 0, any = 0;
      const every = Math.max(1, Math.floor(p.count / 70));
      for (let c = 0, m = 0; c < n; c++) {
        if (!p.cells[c]) continue;
        if (some[c] && to[c] > p.z + cz) { any += 1; core1 += core[c]; }
        if (m++ % every) continue;
        all += 1;
        if (hidden(X[c % nx], Y[(c - c % nx) / nx], Math.max(p.z, v.bottom) + OFF / 2)) on += 1;
      }
      // (a narrow one has no core; a shallow one hardly any depth)
      return core1 > 0.02 * p.count || any > 0.5 * p.count || on > PART * all;
    },
    gone(x, y, z) { const c = v.cellAt(x, y); return !some[c] || to[c] <= z + 2 * cz; } };
}
/** the highest metal in each cell when these maps are cut into a block of the part's size */
function highest(res, v, setup, maps) {
  const { nx, ny, height } = v, { nz, cz, X, Y, Z } = gridOf(v), ways = maps.map((m) => through(turnBetween(res, setup, m.setup), m, X, Y, Z)), out = new Float32Array(nx * ny);
  const n = ways.length, at = new Int32Array(n), up = new Float64Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i;
    let off = false;
    for (let q = 0; q < n; q++) { const w = ways[q]; at[q] = w.add[0][i] + w.add[1][j]; up[q] = w.high[0][i] + w.high[1][j]; if (w.off[0][i] || w.off[1][j]) off = true; }
    out[c] = height[c];
    for (let k = nz - 1; !off && k >= 0 && v.bottom + (k + 1) * cz > height[c]; k--) {
      let gone = false;
      for (let q = 0; q < ways.length && !gone; q++) { const w = ways[q]; gone = w.off[2][k] === 1 || w.z[at[q] + w.add[2][k]] < up[q] + w.high[2][k]; }
      if (!gone) { out[c] = v.bottom + (k + 1) * cz; break; }
    }
  }
  return out;
}
/** is there nothing in these cells between two heights, as the programs before it really left the piece? maps: [{setup, lo, span, w, h, z}] */
export function airIn(res, v, setup, maps, cells, low, high) {
  const { nz, cz, X, Y, Z } = gridOf(v), ways = maps.map((m) => through(turnBetween(res, setup, m.setup), m, X, Y, Z)), k0 = Math.max(0, Math.floor((low - v.bottom) / cz - 0.5)), k1 = Math.min(nz - 1, Math.ceil((high - v.bottom) / cz - 0.5));
  for (let c = 0; c < cells.length; c++) if (cells[c]) { const i = c % v.nx, j = (c - i) / v.nx; for (let k = k0; k <= k1; k++) if (!ways.some((w) => !w.off[0][i] && !w.off[1][j] && !w.off[2][k] && w.z[w.add[0][i] + w.add[1][j] + w.add[2][k]] < w.high[0][i] + w.high[1][j] + w.high[2][k])) return false; }
  return ways.length > 0;
}
/** The same for a hole that begins in a room which a holding before this one made: (x, y, r, z) -> how high the metal really begins under z within r of there, or z itself where nothing is known to be gone.
 *  maps: as for airIn(). (A cell more is kept on every side: what is said to be air is gone through quickly) */
export function emptyUnder(res, v, setup, maps) {
  const { nz, cz, X, Y, Z } = gridOf(v), ways = maps.map((m) => through(turnBetween(res, setup, m.setup), m, X, Y, Z)), known = new Map();
  const gone = (i, j, k) => ways.some((w) => !w.off[0][i] && !w.off[1][j] && !w.off[2][k] && w.z[w.add[0][i] + w.add[1][j] + w.add[2][k]] < w.high[0][i] + w.high[1][j] + w.high[2][k]);
  const look = (x, y, r, z) => {
    const R = r + 1.5 * Math.max(v.cx, v.cy), i0 = Math.floor((x - R - v.X0) / v.cx), i1 = Math.floor((x + R - v.X0) / v.cx), j0 = Math.floor((y - R - v.Y0) / v.cy), j1 = Math.floor((y + R - v.Y0) / v.cy);
    if (!ways.length || i0 < 0 || j0 < 0 || i1 >= v.nx || j1 >= v.ny) return z;
    let k = Math.min(nz - 1, Math.floor((z - v.bottom) / cz));
    const from = k, all = (k) => { for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (hypot(v.X0 + (i + 0.5) * v.cx - x, v.Y0 + (j + 0.5) * v.cy - y) <= R && !gone(i, j, k)) return false; return true; };
    while (k >= 0 && all(k)) k -= 1;
    return k < 0 ? z : from - k < 3 ? z : Math.min(z, v.bottom + (k + 2) * cz);
  };
  return (x, y, r, z) => { const key = [x, y, r, z].map((n) => n.toFixed(5)).join(' '); if (!known.has(key)) known.set(key, look(x, y, r, z)); return known.get(key); };
}
/** the highest of such a map under a disc, a little wider than that */
export function metalOver(v, metal, x, y, r) {
  let high = -Infinity;
  const R = r + 1.5 * Math.max(v.cx, v.cy), i0 = Math.max(0, Math.floor((x - R - v.X0) / v.cx)), i1 = Math.min(v.nx - 1, Math.floor((x + R - v.X0) / v.cx)), j0 = Math.max(0, Math.floor((y - R - v.Y0) / v.cy)), j1 = Math.min(v.ny - 1, Math.floor((y + R - v.Y0) / v.cy));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (hypot(v.X0 + (i + 0.5) * v.cx - x, v.Y0 + (j + 0.5) * v.cy - y) <= R) high = Math.max(high, metal[j * v.nx + i]);
  return high;
}

// ------------------------------------------------------------------ the check of a side's program
/** the two setups that shape the outside: the first, and the first one from the other side */
export function mainSetups(all) {
  const axis = (s) => s.face.slice(1);
  return [all[0], all.find((s) => axis(s) === axis(all[0]) && s.face !== all[0].face)];
}
/** what a setup has to cut (workFor()) when it is neither of these, else null */
export const sideWork = (res, setup) => (mainSetups(res.setups).includes(setup) ? null : workFor(res, res.setups.slice(0, res.setups.indexOf(setup)), setup));
/**
 * The heights a side's check has to hold against each other: what the setups before it have cut away, or cut and left on, is
 * not this program's. f: the part's heights over a rectangle {lo, span, w, h, z}; stock: the heights the program leaves of a full
 * block, over the same cells -> {stock: the same without that, outside: cells with nothing to say, past: 1 for those where
 * the others have been}. What is cut into the part stays in it, wherever it is
 */
export function seenAfter(work, f, stock) {
  const { v, from, to, core } = work, { lo, span, w, h, z } = f, out = Float32Array.from(stock), outside = new Uint8Array(w * h), past = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const y = lo[1] + (j + 0.5) / h * span[1];
    for (let i = 0; i < w; i++) {
      const c = j * w + i, x = lo[0] + (i + 0.5) / w * span[0], q = x < v.X0 || x > v.X1 || y < v.Y0 || y > v.Y1 ? -1 : v.cellAt(x, y), mine = q >= 0 && core[q] === 1;
      if (!mine) { past[c] = 1; if (z[c] === -Infinity) outside[c] = 1; }
      const high = Math.max(z[c], v.bottom);
      if (out[c] > high) out[c] = !mine || out[c] <= from[q] + 0.002 ? high : Math.min(out[c], to[q]);
    }
  }
  return { stock: out, outside, past };
}

/** the heights a program leaves of its block, from its moves, for planning the sides after it (workFor()'s made); never
 *  lower than they are. p: {result: {segments}, workpiece: {min, max}, tool_table, tool_profiles} as the service gives a program */
export function cutHeights(p, cells = 500) {
  const { min, max } = p.workpiece, cell = Math.max(max[0] - min[0], max[1] - min[1]) / cells, w = Math.max(1, Math.round((max[0] - min[0]) / cell)), h = Math.max(1, Math.round((max[1] - min[1]) / cell)), cx = (max[0] - min[0]) / w, cy = (max[1] - min[1]) / h;
  const z = new Float32Array(w * h).fill(max[2]), shapes = new Map();
  const shapeOf = (n) => {
    if (!shapes.has(n)) { const q = (p.tool_profiles || {})[n], t = { ...(q && typeof q === 'object' ? q : {}) }, d = Number(t.diameter) || Number((p.tool_table || {})[n]) || 0; shapes.set(n, { shape: t.shape || 'flat', R: d / 2 - 0.5 * cell, slope: Math.tan((Number(t.tipAngle ?? t.tip_angle) || (t.shape === 'drill' ? 118 : 90)) * Math.PI / 360), tip: (Number(t.tipDia ?? t.tip_dia) || 0) / 2, round: Number(t.cornerRadius ?? t.corner_radius) || 0 }); }
    return shapes.get(n);
  };
  const stamp = (x, y, low, { shape, R, slope, tip, round }) => {
    const j0 = Math.max(0, Math.ceil((y - R - min[1]) / cy - 0.5)), j1 = Math.min(h - 1, Math.floor((y + R - min[1]) / cy - 0.5));
    for (let j = j0; j <= j1; j++) {
      const dy = min[1] + (j + 0.5) * cy - y, half = Math.sqrt(Math.max(0, R * R - dy * dy)), i0 = Math.max(0, Math.ceil((x - half - min[0]) / cx - 0.5)), i1 = Math.min(w - 1, Math.floor((x + half - min[0]) / cx - 0.5));
      for (let i = i0; i <= i1; i++) {
        const d = hypot(min[0] + (i + 0.5) * cx - x, dy), up = shape === 'ball' ? R - Math.sqrt(Math.max(0, R * R - d * d)) : shape === 'bull' ? round - Math.sqrt(Math.max(0, round * round - Math.max(0, d - R + round) ** 2)) : shape === 'drill' || shape === 'chamfer' ? Math.max(0, d - tip) / slope : shape === 'round' ? roundOver({ small: 2 * tip, r: round, straight: 0 }, d) : 0;
        if (low + up < z[j * w + i]) z[j * w + i] = low + up;
      }
    }
  };
  for (const s of p.result.segments) {
    if (!s || s.type === 'rapid' || s.type === 'probe') continue;
    const t = shapeOf(s.tool), pts = s.points && s.points.length >= 2 ? s.points : [s.start, s.end];
    // (a thread's cutter leaves a neck's width standing over its tooth)
    if (!(t.R > 0) || t.shape === 'tslot') continue;
    const pace = Math.max(cell, Math.min(t.R / 3, 0.05));
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]], n = Math.max(1, Math.ceil(hypot3(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / pace));
      if (Math.min(a[2], b[2]) >= max[2]) continue;
      for (let k = 1; k <= n; k++) stamp(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, a[2] + (b[2] - a[2]) * k / n, t);
    }
  }
  return { lo: [min[0], min[1], min[2]], span: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], w, h, z };
}

// ------------------------------------------------------------------ the list of them on the part's card
/**
 * The rows of the list: the first program, then the sides in the order they are cut.
 * o: {first: its setup, needed: [face], name, loaded: names without their endings, there: [{name, file, face, stale, at}], the
 *     programs for sides that are there; none: faces with nothing to cut}
 * -> [{face, side: 'Front', name, file, state: 'here' | 'there' | 'old' (made for the part as it was) | 'none', wait: true: the
 *     opposite side has to be made first}]
 */
export function sideRows({ first, needed, name, file, loaded, there = [], none = [] }) {
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), opposite = otherFace(first.face), of = new Map();
  // of two programs for one side the one that is open, else one that fits, else the newest
  const better = (a, b) => (same(b.name, loaded) - same(a.name, loaded) || a.stale - b.stale || b.at - a.at) > 0;
  for (const q of there) { const face = q.face || opposite; if (!of.has(face) || better(of.get(face), q)) of.set(face, { ...q, face }); }
  const row = (face) => { const q = of.get(face); return { face, side: sideOf(first, face), name: q ? q.name : '', file: q ? q.file : '', state: !q ? 'none' : same(q.name, loaded) ? 'here' : q.stale ? 'old' : 'there' }; };
  // those that are made in the order they were made for, then the others as they are needed
  const made = [...of.values()].filter((q) => !q.stale || needed.includes(q.face) || same(q.name, loaded)).sort((a, b) => steps(a) - steps(b) || a.at - b.at).map((q) => q.face);
  const fits = made.filter((f) => !of.get(f).stale), faces = [...new Set([...fits, ...needed])].filter((f) => f !== first.face && (of.has(f) || !none.includes(f))).sort((a, b) => (b === opposite) - (a === opposite));
  for (const f of made) if (!faces.includes(f)) faces.push(f);
  const rows = [{ face: first.face, side: sideOf(first, first.face), name, file, state: same(name, loaded) ? 'here' : 'there' }, ...faces.map(row)];
  const turn = rows.find((r) => r.face === opposite), open = !!turn && (turn.state === 'none' || turn.state === 'old');
  return rows.map((r) => (open && r !== turn && r.face !== first.face && r.state !== 'here' ? { ...r, wait: true } : r));
}

const steps = (q) => (String(q.script).match(/^[ \t]*setup[ \t]*\(/gm) || []).length;
const sets = (script, name) => script.includes(`setup("${name}"`);
/**
 * What the program of a side is made from: the script with the setups of all sides that are made before it, and those programs in
 * their order. there: as in sideRows(), each with its script and the name of its setup; script: the first program's; loaded: that
 * very program is made again, with the ones it was made after
 */
export function chainFor({ script, there, face, opposite, loaded = '' }) {
  const own = loaded && there.find((q) => q.name === loaded), fits = there.filter((q) => !q.stale && q !== own && (own || (q.face || opposite) !== face)).map((q) => ({ ...q, steps: steps(q) })).sort((a, b) => a.steps - b.steps || a.at - b.at);
  const last = own ? { ...own, steps: steps(own) } : fits[fits.length - 1];
  return last ? { script: last.script, before: fits.filter((q) => (own ? q.steps < last.steps : true) && sets(last.script, q.setup)) } : { script, before: [] };
}
