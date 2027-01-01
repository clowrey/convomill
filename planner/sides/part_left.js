// part_left.js - what is still uncut when the last side of a part is done: every program's heights cut out of the block, held against the part, and the same in
// words, with why. For one program of all sides (makeWhole() in part_whole.js) and for a program for each side (makeAll() in part_make.js).
// No page and no GPU here (tested with node --test); lengths are inches in the first side's program.
import { setupFrame, otherFace } from '../part_geom.js';
import { viewOf } from '../pockets/part_pockets.js';
import { heightsAt } from '../holes/part_holes.js';
import { turnBetween, sideOf } from './part_sides.js';
import { undercutsOf, inUndercut } from '../grooves/part_undercut.js';
import { isSmall } from './part_piece.js';
import { hypot3 } from '../length.js';

/**
 * What is still uncut when all holdings are done: every cell of the block that is metal and none of the part. What the round of a cutter leaves in a corner is thin
 * and does not count, nor what stands beside the part's own box, which comes off with the stock.
 * -> {cell, places: [{at: [x, y, z] in the first program, size: [x, y, z], under: it is a slab on the part's own top or under it, sides: the faces from which it is seen, core: how big it is where it is thick, full: how much of that box it fills, against: for each axis whether the part is right beside it on its lower and on its upper side}], round: cells in inside corners that a round cutter leaves, into: cells that are gone out of the part, deeper than one}
 */
export function leftOfWhole(res, first, block, maps, cells = 3e6) {
  const v = viewOf(res, first), size = [0, 1, 2].map((a) => block.max[a] - block.min[a]), cell = Math.max(0.003, Math.cbrt(size[0] * size[1] * size[2] / cells)), N = size.map((s) => Math.max(3, Math.round(s / cell))), D = size.map((s, a) => s / N[a]), at = (a, i) => block.min[a] + (i + 0.5) * D[a];
  const [A, B] = [N[0], N[0] * N[1]], all = B * N[2], want = new Uint8Array(all), metal = new Uint8Array(all).fill(1), e = 1.7e-5;
  for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++) {
    const zs = heightsAt(v.tri, at(0, i) + e, at(1, j) + 1.3 * e).slice().sort((a, b) => a - b);
    for (let q = 0; q + 1 < zs.length; q += 2) for (let l = Math.max(0, Math.ceil((zs[q] - block.min[2]) / D[2] - 0.5)); l < N[2] && at(2, l) < zs[q + 1]; l++) want[l * B + j * A + i] = 1;
  }
  for (const m of maps) {
    const { rows, shift } = turnBetween(res, first, m.setup), axis = rows.map((r) => [0, 1, 2].find((a) => Math.abs(r[a]) > 0.5));
    const X = rows.map((r, i) => Float64Array.from({ length: N[axis[i]] }, (_q, c) => r[axis[i]] * at(axis[i], c) + shift[i])), I = X[0].map((x) => Math.floor((x - m.lo[0]) / m.span[0] * m.w)), J = X[1].map((y) => Math.floor((y - m.lo[1]) / m.span[1] * m.h));
    const p = [0, 0, 0], [ai, aj, ak] = axis, K = X[2];
    for (let l = 0, q = 0; l < N[2]; l++) for (let b = 0; b < N[1]; b++) for (let a = 0; a < A; a++, q++) {
      if (!metal[q]) continue;
      p[0] = a; p[1] = b; p[2] = l;
      const i = I[p[ai]], j = J[p[aj]];
      if (i >= 0 && j >= 0 && i < m.w && j < m.h && K[p[ak]] > m.z[j * m.w + i]) metal[q] = 0;
    }
  }
  const box = [0, 1, 2].map((a) => [a ? (a === 1 ? v.Y0 : v.bottom) : v.X0, a ? (a === 1 ? v.Y1 : v.topZ) : v.X1]), R = Math.max(0.032, Math.min(0.25, 0.25 * Math.min(...box.map(([a, b]) => b - a))));
  // threads are wider than their hole is drawn, and a drill's point goes on below it: that is no fault
  const k = res.units === 'mm' ? 1 / 25.4 : 1, model = setupFrame(first, res.bounds), holes = [...(res.threads || []), ...(res.reams || [])].map((t) => ({ p: model.rows.map((r, i) => (r[0] * t.at[0] + r[1] * t.at[1] + r[2] * t.at[2] - model.zero[i]) * k), a: [0, 1, 2].find((i) => Math.abs(model.rows[i]['XYZ'.indexOf(t.face[1])]) > 0.5), r: (t.major || t.dia) / 2 * k + 1.5 * Math.max(...D) }));
  const free = (p) => holes.some((h) => { const d = [0, 1, 2].filter((a) => a !== h.a).map((a) => p[a] - h.p[a]); return Math.hypot(...d) < h.r; });
  // (a T-slot or a groove under its mouth is no matter of heights: whether that is cut its own check says)
  const under = maps.map((m) => ({ slots: undercutsOf(res, m.setup), ...turnBetween(res, first, m.setup) })).filter((u) => u.slots.length), hollow = (p) => under.some((u) => inUndercut(u.slots, ...u.rows.map((r, i) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + u.shift[i])));
  let [thick, into, intoAt] = [new Uint8Array(all), 0, null];
  const cutBy = new Uint8Array(all), [inX, inY] = [0, 1].map((a) => Uint8Array.from({ length: N[a] }, (_q, i) => (at(a, i) < box[a][0] || at(a, i) > box[a][1] ? 0 : 1)));
  for (let l = 0; l < N[2]; l++) for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++) {
    const q = l * B + j * A + i;
    if (want[q] && !metal[q]) { cutBy[q] = 1; continue; }
    if (!metal[q] || want[q] || !inX[i] || !inY[j] || (under.length && hollow([at(0, i), at(1, j), at(2, l)]))) continue;
    thick[q] = 1;
  }
  const inner = (map) => { const next = new Uint8Array(all); for (let l = 0; l < N[2]; l++) for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++) { const q = l * B + j * A + i; if (map[q]) next[q] = (!i || map[q - 1]) & (i === N[0] - 1 || map[q + 1]) & (!j || map[q - A]) & (j === N[1] - 1 || map[q + A]) & (!l || map[q - B]) & (l === N[2] - 1 || map[q + B]); } return next; };
  const gone = inner(cutBy);
  for (let q = 0; q < all; q++) if (gone[q]) { const p = [at(0, q % A), at(1, Math.floor(q / A) % N[1]), at(2, Math.floor(q / B))]; if (!free(p)) { into += 1; intoAt ||= p; } }
  const slab = (z) => z < box[2][0] - 0.2 * D[2] || z > box[2][1] + 0.2 * D[2], was = thick;
  // (in a round cutter's corner there are walls near by along two of the axes. What is left along one wall is no corner, however thin it is)
  const far = Math.ceil(R / Math.max(...D)) + 1, one = inner(was), corner = (q) => { const p = [q % A, Math.floor(q / A) % N[1], Math.floor(q / B)]; let on = 0; for (const [a, d] of [[0, 1], [1, A], [2, B]]) if ([-1, 1].some((w) => { for (let s = 1; s <= far; s++) { const c = p[a] + w * s; if (c < 0 || c >= N[a]) return false; if (want[q + w * s * d]) return true; } return false; })) on += 1; return on > 1; };
  for (let n = Math.max(1, Math.ceil(0.18 * R / Math.max(...D))); n; n--) thick = inner(thick);
  for (let q = 0; q < all; q++) if (one[q] && !thick[q] && !corner(q)) thick[q] = 1;
  // (how much stays in such corners, off the part's skin: a cell beside that is only the grid)
  let round = 0;
  for (let l = 1; l < N[2] - 1; l++) for (let j = 1; j < N[1] - 1; j++) for (let i = 1; i < N[0] - 1; i++) {
    const q = l * B + j * A + i;
    if (!was[q] || thick[q] || !corner(q)) continue;
    let skin = false;
    for (let c = -1; c < 2 && !skin; c++) for (let b = -1; b < 2 && !skin; b++) for (let a = -1; a < 2 && !skin; a++) skin = want[q + a + b * A + c * B] === 1;
    if (!skin && !free([at(0, i), at(1, j), at(2, l)])) round += 1;
  }
  // a slab on it is no corner, however thin
  for (let q = 0; q < all; q++) if (was[q] && slab(at(2, Math.floor(q / B)))) thick[q] = 1;
  const places = [], seen = new Uint8Array(all);
  for (let s = 0; s < all; s++) {
    if (!thick[s] || seen[s]) continue;
    const go = [s], lo = [Infinity, Infinity, Infinity], hi = [-1, -1, -1], lo1 = [...lo], hi1 = [...hi];          // (lo1, hi1, m: of what is thick alone, without the squares along the walls beside it)
    let [n, high, m] = [0, 0, 0];
    seen[s] = 1;
    const cells = [];
    while (go.length) {
      const q = go.pop(), p = [q % A, Math.floor(q / A) % N[1], Math.floor(q / B)];
      n += 1;
      cells.push(q);
      if (slab(at(2, p[2]))) high += 1;
      if (thick[q]) { m += 1; for (const a of [0, 1, 2]) { lo1[a] = Math.min(lo1[a], p[a]); hi1[a] = Math.max(hi1[a], p[a]); } }
      for (const a of [0, 1, 2]) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
      for (const [a, d] of [[0, 1], [1, A], [2, B]]) for (const w of [-1, 1]) { const c = p[a] + w; if (c >= 0 && c < N[a] && was[q + w * d] && !seen[q + w * d]) { seen[q + w * d] = 1; go.push(q + w * d); } }
    }
    if (n < 4) continue;
    // (what it lies against, on both sides along each axis: a corner's metal has the part on one side along two of them and room on the other)
    const c0 = lo1.map((c, a) => (c + hi1[a]) / 2), near = cells.filter((q) => thick[q]).reduce((b, q) => { const d = hypot3(q % A - c0[0], Math.floor(q / A) % N[1] - c0[1], Math.floor(q / B) - c0[2]); return d < b[0] ? [d, q] : b; }, [Infinity, s])[1];
    const against = [[0, 1], [1, A], [2, B]].map(([a, d]) => [-1, 1].map((w) => { let c = [near % A, Math.floor(near / A) % N[1], Math.floor(near / B)][a], q = near; while (c >= 0 && c < N[a] && was[q]) { c += w; q += w * d; } return c >= 0 && c < N[a] && want[q] === 1; }));
    // from which sides it is seen: nothing of the part is over it
    const mid = [s % A, Math.floor(s / A) % N[1], Math.floor(s / B)], sides = [];
    for (const [a, d] of [[0, 1], [1, A], [2, B]]) for (const w of [-1, 1]) { let open = true; for (let c = mid[a] + w, q = s + w * d; c >= 0 && c < N[a] && open; c += w, q += w * d) if (want[q]) open = false; if (open) sides.push([a, w]); }
    places.push({ at: mid.map((c, a) => +at(a, c).toFixed(3)), size: lo.map((c, a) => +((hi[a] - c + 1) * D[a]).toFixed(3)), core: lo1.map((c, a) => (hi1[a] - c + 1) * D[a]), full: m / lo1.reduce((v, c, a) => v * (hi1[a] - c + 1), 1), against, under: high > 0.15 * n, high: at(2, mid[2]) > box[2][1], n, sides });
  }
  const turn = ({ rows, shift }, p) => rows.map((r, i) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + shift[i]);
  /** is a place of the first program cut in this one? e: so many cells round it count, too */
  const cutAt = (m, p, e) => {
    const [x, y, z] = turn(turnBetween(res, first, m.setup), p), i = Math.floor((x - m.lo[0]) / m.span[0] * m.w), j = Math.floor((y - m.lo[1]) / m.span[1] * m.h);
    if (i < 0 || j < 0 || i >= m.w || j >= m.h) return false;
    for (let b = Math.max(0, j - e); b <= Math.min(m.h - 1, j + e); b++) for (let a = Math.max(0, i - e); a <= Math.min(m.w - 1, i + e); a++) if (z > m.z[b * m.w + a] + 1e-3) return true;
    return false;
  };
  /** does what one side leaves uncut stand when all of them are done? What is thinner than a cell here a side sees by itself, in its own finer map. q: {x, y, z: its top, by} in the program of `setup`,
   *  or with much: so thick is it there, square to its face (heldUp() in part_surface.js) */
  const stands = (setup, q) => {
    const back = turnBetween(res, setup, first), n = 9;
    // (thinner than a cell of any map, on a face that looks up: the opposite side has the part itself in the way, and another one has been all over it or not)
    if (q.much) { const p = turn(back, [q.x, q.y, q.z]), up = (s) => s.face[1]; return { by: maps.every((m) => up(m.setup) === up(setup) || !cutAt(m, p, 1)) ? q.much : 0, at: p }; }
    let still = 0;
    for (let k = 0; k < n; k++) {
      const p = turn(back, [q.x, q.y, q.z - (k + 0.5) / n * q.by]);
      if (free(p) || hollow(p) || [0, 1, 2].some((a) => p[a] < block.min[a] || p[a] > block.max[a])) continue;
      // (a wall may be a cell off in the other's map)
      if (maps.every((m) => !cutAt(m, p, m.setup === setup ? 0 : 1))) still += 1;
    }
    return { by: still / n * q.by, at: turn(back, [q.x, q.y, q.z]) };
  };
  return { cell, places: places.sort((a, b) => b.n - a.n), metal: places.reduce((n, p) => n + p.n, 0), round, into, intoAt, stands };
}
const SEEN = 0.005;                // what COMPARE lets pass, inches
/** a program's own words for corners that are drawn rounder than its cutter is */
export const ROUNDER = / corners of radius .* need an end mill of /;
/** what is no fault, and is said all the same */
export const BUT = ', but for sharp inside corners: a round cutter leaves its radius there';
/** what is no fault and is said: check: {corners, known: [{face, x0, y0, w, h, by, ream, wide}]: places that the plan knows of} */
export function butOf(check) {
  const n = ((check && check.known) || []).filter((q) => q.ream).length, holes = n > 1 ? `the bottoms of its ${n} reamed holes` : 'the bottom of its reamed hole';
  return `${check && check.corners ? BUT : ''}${!n ? '' : `${check.corners ? ', and for ' : ', but for '}${holes}: under the depth that is reamed ${n > 1 ? 'they keep' : 'it keeps'} the drill's size`}`;
}
/** The same for a program of one side, out of its own list of cuts: what the check from above calls a match may still have a corner that is drawn sharp and is not. '' when there is none. cuts: the list's, with their notes */
export function sharpKept(cuts) {
  const r = (cuts || []).filter((c) => !c.skip).flatMap((c) => (c.notes || []).map((t) => /^its sharp inside corners keep the cutter's radius, ([\d.]+)$/.exec(t)).filter(Boolean)).map((m) => m[1]).sort((a, b) => b - a);
  return r.length ? `${BUT}, R${r[0]}` : '';
}
/** the same in words: {done, words, left: [{text, at, size, side}], corners: true when a cutter leaves its radius in inside corners, known: places that COMPARE sees and that are no fault: butOf()} */
export function checked(r, way, res, own, mm, leave = []) {
  let rounds = 0;
  const { first, never } = way, holdings = way.holdings.filter((h) => !h.fixture), rows = setupFrame(first, res.bounds).rows, len = (v) => (v * (mm ? 25.4 : 1)).toFixed(mm ? 1 : 3), left = [];
  const faceOf = ([a, w]) => { const m = rows[a].map((q) => Math.round(q * w)), i = m.findIndex((q) => q); return `${m[i] > 0 ? '+' : '-'}${'XYZ'[i]}`; };
  // (a thin web beside the part, open above and below, where both sides went round it)
  const ways = [first.face, otherFace(first.face)].every((f) => holdings.some((h) => h.made.ok && h.face === f && (h.made.cuts || []).some((c) => /OUTLINE/.test(c.title || '')))), web = (p) => ways && !!p.against && !p.against[2][0] && !p.against[2][1] && p.core[2] < 0.25;
  for (const p of r.places) {
    if (left.length > 11) break;
    const from = p.sides.filter(([a, w]) => !p.under || (a === 2 && w === (p.high ? 1 : -1))).map(faceOf), been = holdings.filter((h) => h.made.ok && from.includes(h.face)), side = (from[0] && sideOf(own, from[0])) || '', skip = been.some((h) => h.made.list && h.made.list.cuts.some((c) => c.skip && !c.error)) || [...(way.bare || new Map()).values()].some((q) => from.includes(q.face));          // (way.bare: the cuts of a side that is not held, as all of them are left out)
    const not = been.flatMap((h) => h.made.warnings.filter((w) => /^Not made: |stays uncut|too long|no tool/i.test(w)));
    // (a sharp inside corner keeps the radius of the cutter that goes round there: that is said, with how big it is)
    let inCorner = false;
    const round = been.map((h) => { const up = (p.sides.find((s) => faceOf(s) === h.face) || [2])[0], wide = Math.max(...[0, 1, 2].filter((a) => a !== up).map((a) => (p.core || p.size)[a])); return (h.made.cuts || h.made.list.cuts.filter((c) => !c.skip)).map((c) => ({ c, m: /inside corners keep the cutter's radius, ([\d.]+)/.exec([...(c.notes || [])].join('; ')) })).find((q) => q.m && wide < q.m[1] / (mm ? 25.4 : 1) + 2 * r.cell && ((inCorner = !!p.against && [0, 1, 2].every((a) => a === up || p.against[a][0] !== p.against[a][1])) || true)); }).find(Boolean);
    // (it lies in a corner, with room on its other two sides, and is what a cutter of up to half an inch leaves there: no fault, on a thin part as little as on a thick one)
    if (round && !skip && round.m[1] / (mm ? 25.4 : 1) <= 0.2505 && inCorner && p.full < 0.85) { rounds += 1; continue; }
    const why = round ? `T${round.c.tool} leaves its radius, ${round.m[1]}${mm ? ' mm' : ''}, in the sharp inside corner` : !from.length ? 'no side gets to it' : !been.length ? `its ${from.map((f) => sideOf(own, f).toLowerCase()).slice(0, 2).join(' or ')} is ${from.some((f) => leave.includes(f)) ? 'left out' : 'not cut'}` : (skip && !not.some((w) => /^Not made: /.test(w))) ? 'a cut is left out' : not.length ? (not.find((w) => /^Not made: /.test(w)) || not[0]).replace(/^Not made: /, '') : web(p) ? `it is gripped so high from both sides that the two ways round it don't meet. Take a block ${mm ? '6 mm' : '1/4 in'} higher` : 'no cutter here gets into it';
    left.push({ text: `${p.under ? `${len(p.size[2])} is left on it` : `${p.size.map(len).join(' × ')} is left`} at X${len(p.at[0])} Y${len(p.at[1])} Z${len(p.at[2])}: ${why}`, at: p.at, size: p.size, side });
  }
  // (thinner than a cell: the last of the two that go round the part has looked at both)
  // (but not for what COMPARE lets pass: the foot of a wall that is rounded with R0.005, say, where no ball is so small)
  const more = (made) => !(made.uncut || []).length || made.uncut.some((q) => (q.much || q.by) > SEEN + 1e-4);
  const end = holdings[holdings.length - 1], thin = !left.length && end && end.made.ok && end.opposite && more(end.made) && end.made.warnings.find((w) => /stays uncut/.test(w));
  if (thin) left.push({ text: thin, at: null, size: null, side: end.side });
  // (a strip along a wall that is thinner than a cell: the side that left it has seen it, and none of the others has taken it)
  if (!left.length && r.stands) for (const h of holdings) for (const q of (h.made.ok && h.made.uncut) || []) {
    if (!q.much && isSmall(q, q.cell)) continue;          // (what a round cutter leaves in a corner)
    const s = r.stands(h.setup, q);
    if (s.by > (q.much ? 0 : SEEN)) left.push({ text: `${len(s.by)} stays uncut on the ${h.side.toLowerCase()} at X${len(q.x)} Y${len(q.y)}, ${len(q.w)} × ${len(q.h)} wide: no cutter here gets to it as it is held`, at: s.at.map((v) => +v.toFixed(3)), size: [q.w, q.h, s.by].map((v) => +v.toFixed(3)), side: h.side, by: s.by });
  }
  left.sort((a, b) => (b.by || 0) - (a.by || 0));
  // (what is under a ledge is no matter of heights: one of those that is not cut is said by its name)
  for (const c of holdings.flatMap((h) => (h.made.ok && h.made.list ? h.made.list.cuts.filter((q) => q.kind === 'under' && q.skip) : []))) left.push({ text: `The ${c.title.toLowerCase().replace(/^t-/, 'T-').replace(/ [\d.].*$/, '')} is not made${c.error ? `: ${c.error}` : ': it is left out'}`, at: null, size: null, side: '' });
  // (corners that are drawn rounder than the cutter that goes round there: too little of it for a cell, and not as it is drawn)
  for (const h of left.length ? [] : holdings.filter((q) => q.made.ok)) for (const w of h.made.warnings) if (ROUNDER.test(w)) left.push({ text: w, at: null, size: null, side: h.side });
  const bad = holdings.filter((h) => !h.made.ok), done = !left.length && !never && !bad.length, corners = rounds > 0 || holdings.some((h) => h.made.ok && h.made.warnings.some((w) => /leaves its radius in the inside corners/.test(w) || (r.round > 9 && /stays uncut/.test(w))) || (h.made.ok && !!h.made.list && !!sharpKept(h.made.list.cuts)));
  const known = holdings.filter((h) => h.made.ok).flatMap((h) => (h.made.known || []).filter((q) => q.ream || corners).map((q) => ({ face: h.face, ...q })));
  return { done, cell: r.cell, left, ...(corners ? { corners } : {}), ...(known.length ? { known } : {}), words: done ? `All of it is made${butOf({ corners, known })}` : [...bad.map((h) => `The ${h.side.toLowerCase()} is not made: ${h.made.errors[0]}`), ...left.slice(0, 1).map((q) => q.text), never].filter(Boolean)[0], ...(r.into ? { into: r.into, intoAt: r.intoAt } : {}) };
}
