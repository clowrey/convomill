// part_engrave.js - letters and lines cut into a flat face, as a part's Python declares them (engrave() and engrave_lines() in
// mill.py; the shapes of its carve() come the same way, and are cut by part_carve.js): where they are in a setup's program, which tool of the table cuts them, its way along them, and how deep COMPARE
// lets a program cut there. Lengths are inches in the setup's program coordinates. No page here.
import { wayDone } from '../part_tally.js';

const HOP = 0.05;                  // between two strokes it travels this far over the face
const NEAR = 0.02;                 // from here down it goes at feed
const FINE = { engrave: 0, chamfer: 0.3, spot: 0.5, ball: 1.2 };      // which kind of tool is taken first

/** The engravings on the face that is up in a setup: [{text, kind: 'text' | 'lines' | 'carve' (then the strokes are closed outlines), of: as the part has it, height, z: the face, depth, wide: the widest
 *  line allowed, strokes: [[{x, y}, {x, y} or {x, y, cx, cy, g: 2 | 3}, ...]]}]. frame: setupFrame()'s, k: from the script's units */
export function engravingsOf(res, setup, { zero }, k) {
  const put = (x, y) => [(x - zero[0]) * k, (y - zero[1]) * k];
  return (res.engravings || []).filter((e) => e.face === ((setup && setup.face) || '+Z')).map((e) => ({
    text: e.text, kind: e.kind, of: e, height: (e.height || 0) * k, z: (e.z - zero[2]) * k, depth: e.depth * k, wide: e.wide * k,
    strokes: e.strokes.map((s) => s.map((p) => { const [x, y] = put(p[0], p[1]); if (p.length < 5) return { x, y }; const [cx, cy] = put(p[2], p[3]); return { x, y, cx, cy, g: p[4] > 0 ? 3 : 2 }; })),
  }));
}
/** this setup cuts them: the first one with their side up */
export const engravedHere = (res, setup) => res.setups.find((s) => s.face === setup.face) === setup;
/** those that no setup has up. (everySide: the part gets a holding for each side that needs one, sidesNeeded() in part_sides.js sees to them) */
export const engravedNowhere = (res) => (res.everySide ? [] : res.engravings || []).filter((e) => !res.setups.some((s) => s.face === e.face)).map((e) => `No setup() has ${e.face} up, where ${e.kind === 'carve' ? `${nameOf(e)} ${/^(1 |")/.test(e.text) ? 'is carved' : 'are carved'}` : `${nameOf(e)} is engraved`}`);
const nameOf = (e) => (e.kind === 'text' ? `"${e.text}"` : e.text);

const slopeOf = (t) => Math.tan(t.profile.tip_angle * Math.PI / 360);
/** how wide a line a tool leaves on the face when its tip is this deep; Infinity: it is not one to engrave with */
export function lineWidth(t, depth) {
  const p = t.profile || {}, D = t.diameter;
  if (!(t.use in FINE) || /counter\s*-?\s*sink/i.test(t.comment)) return Infinity;        // (a countersink has no point that cuts)
  if (p.shape === 'chamfer' && p.tip_angle > 5) return (D - (p.tip_dia || 0)) / 2 / slopeOf(t) >= depth + 0.005 ? (p.tip_dia || 0) + 2 * depth * slopeOf(t) : Infinity;
  if (p.shape === 'ball') return D < 0.13 && depth <= D ? 2 * Math.sqrt(Math.max(0, Math.min(depth, D / 2) * (D - Math.min(depth, D / 2)))) : Infinity;
  return p.shape === 'flat' && t.use === 'engrave' && depth <= 2 * D ? D : Infinity;
}

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const outOf = (b, x, y) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
/** points along a stroke, no further apart than step */
export function pointsOn(s, step) {
  const out = [{ x: s[0].x, y: s[0].y }];
  for (let k = 1; k < s.length; k++) {
    const p = s[k - 1], q = s[k], r = q.g ? Math.hypot(p.x - q.cx, p.y - q.cy) : 0, a = q.g ? Math.atan2(p.y - q.cy, p.x - q.cx) : 0;
    let w = q.g ? Math.atan2(q.y - q.cy, q.x - q.cx) - a : 0;
    if (q.g === 3) { while (w <= 1e-9) w += 2 * Math.PI; } else if (q.g === 2) while (w >= -1e-9) w -= 2 * Math.PI;
    const n = Math.max(1, Math.ceil((q.g ? r * Math.abs(w) : gap(p, q)) / step - 1e-9), Math.ceil(Math.abs(w) / 0.3));
    for (let i = 1; i <= n; i++) out.push(i === n ? { x: q.x, y: q.y } : q.g ? { x: q.cx + r * Math.cos(a + w * i / n), y: q.cy + r * Math.sin(a + w * i / n) } : { x: p.x + (q.x - p.x) * i / n, y: p.y + (q.y - p.y) * i / n });
  }
  return out;
}
/** the lines of all of them as pieces from point to point, x y z x y z, for a picture */
export const linesOfMarks = (marks) => marks.flatMap((e) => e.strokes.flatMap((s) => pointsOn(s, 1e9).flatMap((p, i, all) => (i ? [all[i - 1].x, all[i - 1].y, e.z, p.x, p.y, e.z] : []))));
const turned = (s) => { const out = [{ x: s[s.length - 1].x, y: s[s.length - 1].y }]; for (let i = s.length - 1; i > 0; i--) out.push(s[i].g ? { x: s[i - 1].x, y: s[i - 1].y, cx: s[i].cx, cy: s[i].cy, g: 5 - s[i].g } : { x: s[i - 1].x, y: s[i - 1].y }); return out; };
/** The strokes in an order, and each from the end, with little travel between them. back: each ends where it began */
export function inOrder(strokes, back = false) {
  const end = (s) => (back ? s[0] : s[s.length - 1]), way = (list) => list.reduce((n, s, i) => n + (i ? gap(end(list[i - 1]), s[0]) : 0), 0);
  const nearer = (at, s) => (at && gap(at, s[s.length - 1]) < gap(at, s[0]) - 1e-9 ? turned(s) : s);
  const asGiven = [], greedy = [], left = [...strokes];
  for (const s of strokes) asGiven.push(nearer(asGiven.length ? end(asGiven[asGiven.length - 1]) : null, s));
  while (left.length) {
    const at = greedy.length ? end(greedy[greedy.length - 1]) : null, far = (s) => (at ? Math.min(gap(at, s[0]), gap(at, s[s.length - 1])) : 0);
    let best = 0;
    for (let i = 1; i < left.length; i++) if (far(left[i]) < far(left[best]) - 1e-9) best = i;
    greedy.push(nearer(at, left.splice(best, 1)[0]));
  }
  const list = way(greedy) < way(asGiven) ? greedy : asGiven;
  // a run of them the other way round, as long as that saves something
  for (let again = !back && list.length < 400, n = 0; again && n < 20; n++) {
    again = false;
    for (let i = 0; i < list.length; i++) for (let j = i; j < list.length; j++) {
      const before = list[i - 1], after = list[j + 1], cost = (a, b) => (before ? gap(end(before), a) : 0) + (after ? gap(b, after[0]) : 0);
      if (cost(end(list[j]), list[i][0]) < cost(list[i][0], end(list[j])) - 1e-9) { list.splice(i, j - i + 1, ...list.slice(i, j + 1).reverse().map(turned)); again = true; }
    }
  }
  return list;
}

/** The way along the strokes: {path} or {error}. o: {passes, clear, room(x, y): '' or why the tool can't be there} */
function wayOf(e, o) {
  const bottom = e.z - e.depth, moves = [];
  for (const s of e.strokes) for (const p of pointsOn(s, 0.03)) { const why = o.room(p.x, p.y); if (why) return { error: why }; }
  let at = null;
  for (const s of inOrder(e.strokes, o.passes % 2 === 0)) {
    if (!at || gap(at, s[0]) > 1e-5) {
      if (at) {
        const n = Math.ceil(gap(at, s[0]) / 0.03);
        let low = true;
        for (let i = 1; low && i < n; i++) low = !o.room(at.x + (s[0].x - at.x) * i / n, at.y + (s[0].y - at.y) * i / n);
        moves.push({ g: 0, z: low ? e.z + HOP : o.clear });
      }
      moves.push({ g: 0, x: s[0].x, y: s[0].y }, { g: 0, z: e.z + NEAR });
    }
    const closed = gap(s[0], s[s.length - 1]) < 1e-5;
    for (let i = 1; i <= o.passes; i++) {
      const run = i % 2 || closed ? s : turned(s);
      moves.push({ g: 1, z: e.z - e.depth * i / o.passes, f: 'down' }, ...run.slice(1).map((p) => ({ g: 1, f: '', ...p })));
      at = run[run.length - 1];
    }
  }
  moves.push({ g: 0, z: o.clear });
  if (moves.some((m) => m.z < (m.g ? bottom : e.z + NEAR) - 1e-9)) throw new Error('an engraving went too deep');
  return { path: wayDone(moves) };
}

/**
 * The cuts that make them, those of one depth and size together:
 *   [{key, title, tool, choices, edge: the line's width, at: [{x, y, from, z, path, passes}], error, notes}]
 * o: {table: the tools with their use, over: the operator's choices, used: numbers of tools this program has anyway, deep: a pass
 *     as a share of the tool (part_cam.js MATERIALS), near(list, best, as): the one at hand that does as well (part_cost.js), top: the metal's top, high: that is over the part, clear,
 *     low(x, y, r): how high metal stands under a circle, stock: {min, max}, jaws, guard: the clamps, size(v): a length in words}
 */
export function engraveCuts(marks, o) {
  const groups = new Map(), { size } = o;
  for (const e of marks) {
    const key = `engrave ${e.kind === 'lines' ? 'lines ' : ''}${[e.depth, e.wide, -e.z].map((v) => v.toFixed(4)).join(' ')}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  // the finest first: a tool that is good for those does the others too, unless its lines are much too thin for them
  const mine = new Set();
  return [...groups].sort((a, b) => a[1][0].wide - b[1][0].wide).map(([key, list]) => {
    const { depth, wide, z, kind, height } = list[0], n = list.reduce((k, e) => k + e.strokes.length, 0), all = list.map(nameOf).join(', '), names = all.length <= 40 ? all : list.length > 1 ? `${list.length} TEXTS` : `${all.slice(0, 36)}..."`;
    const title = kind === 'lines' ? `ENGRAVE ${n} LINE${n > 1 ? 'S' : ''}` : `ENGRAVE ${names}, ${size(height)} HIGH`;
    const at = list.map((e) => ({ x: e.strokes[0][0].x, y: e.strokes[0][0].y, from: z + NEAR, z: z - depth })), c = { key, title, tool: null, choices: [], edge: wide, at, error: '', notes: [] };
    // a line about a twelfth of a letter's height reads best
    const rank = (t) => FINE[t.use] + Math.abs(Math.log2(lineWidth(t, depth) / (0.45 * wide))) + 0.15 * Math.abs(Math.log2(t.diameter / 0.25)) - (mine.has(t.tool) ? 0.7 : o.used.has(t.tool) ? 0.3 : 0);
    c.choices = o.table.filter((t) => lineWidth(t, depth) <= wide + 1e-6).sort((a, b) => rank(a) - rank(b));
    const own = o.over[key] && c.choices.find((t) => t.tool === o.over[key].tool);
    // one that is at hand comes first where its lines look as good (part_cost.js)
    const looks = (t) => FINE[t.use] + Math.abs(Math.log2(lineWidth(t, depth) / (0.45 * wide))), at1 = o.near && c.choices.length ? o.near(c.choices, c.choices[0], (a, b) => looks(a) <= looks(b) + 0.1) : null;
    if (at1 && at1 !== c.choices[0]) c.choices = [at1, ...c.choices.filter((t) => t !== at1)];
    if (!c.choices.length) {
      const next = o.table.filter((t) => lineWidth(t, depth) < Infinity).sort((a, b) => lineWidth(a, depth) - lineWidth(b, depth))[0];
      c.error = `Nothing in the tool table cuts lines ${size(wide)} wide or less at ${size(depth)} deep${next ? ` (T${next.tool} makes them ${size(lineWidth(next, depth))} wide)` : ''}: on TOOLS, add one with "[CHAMFER 60] engraving tool" in its comment${kind === 'text' ? ', or make the letters bigger' : ''}`;
      return c;
    }
    if (o.high > 0.002) { c.tool = own || c.choices[0]; c.error = 'The stock still stands over it: FACE the top, or skip this too'; return c; }
    let first = '';
    for (const t of own ? [own] : c.choices) {
      const cone = t.profile.shape === 'chamfer', pass = o.deep * (cone ? 0.02 : t.diameter / 2), passes = Math.max(1, Math.ceil(depth / pass - 1e-6));
      // how wide it is where the metal beside a lower face ends
      const reach = cone ? Math.min(t.diameter / 2, (t.profile.tip_dia || 0) / 2 + (o.top - z + depth) * slopeOf(t)) : t.diameter / 2;
      const room = (x, y) => {
        const g = (o.guard || []).find((q) => outOf(q, x, y) < t.diameter / 2 + 0.1);
        if (g) return `${g.name} stands in the tool's way`;
        if (o.jaws && o.jaws.top > z - depth - 0.01 && ((o.jaws.x && (x - reach < o.stock.min[0] || x + reach > o.stock.max[0])) || (o.jaws.y && (y - reach < o.stock.min[1] || y + reach > o.stock.max[1])))) return 'A vise jaw stands in the tool\'s way';
        // (a hair more stock is not faced off: part_cam.js)
        if (z < o.top - 2.5e-3 && o.low(x, y, reach) > z + 1e-3) return o.low(x, y, 1e-3) > z + 1e-3 ? 'What stands over it is not cut' : 'The walls beside it leave the tool no room';
        return '';
      };
      const made = list.map((e) => wayOf(e, { passes, clear: o.clear, room })), error = (made.find((q) => q.error) || {}).error || '';
      if (error) { if (!first) { first = error; c.tool = t; c.error = error; } continue; }
      const w = lineWidth(t, depth);
      Object.assign(c, { tool: t, edge: w, error: '', notes: [`lines ${size(w)} wide${passes > 1 ? `, in ${passes} passes` : ''}`], at: at.map((p, i) => ({ ...p, x: made[i].path[0].x, y: made[i].path[0].y, path: made[i].path, passes })) });
      if (cone && !t.profile.tip_dia && !mine.has(t.tool)) c.notes.push(`T${t.tool}'s point is taken as sharp: if it is flat, say how wide in its comment, as [CHAMFER ${+t.profile.tip_angle.toFixed(1)} T0.01]`);
      mine.add(t.tool);
      return c;
    }
    return c;
  });
}

/** How deep each cell of a map may be cut for them, put into floors (threadFloors()): as deep as declared, no wider than a
 *  line may be, and all inside a shape that is carved. marks: engravingsOf()'s, in the map's units */
export function engraveFloors(marks, lo, span, w, h, floors) {
  const [cx, cy] = [span[0] / w, span[1] / h];
  for (const e of marks || []) {
    const r = e.wide / 2 + Math.hypot(cx, cy), floor = e.z - e.depth;
    if (e.kind === 'carve') {
      const rings = e.strokes.map((s) => pointsOn(s, 0.02));
      for (let j = 0; j < h; j++) {
        const y = lo[1] + (j + 0.5) * cy, xs = [];
        for (const q of rings) for (let i = 1; i < q.length; i++) { const [a, b] = [q[i - 1], q[i]]; if (a.y > y !== b.y > y) xs.push(a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)); }
        xs.sort((a, b) => a - b);
        for (let n = 0; n + 1 < xs.length; n += 2) for (let i = Math.max(0, Math.ceil((xs[n] - lo[0]) / cx - 0.5)); i < w && lo[0] + (i + 0.5) * cx < xs[n + 1]; i++) floors[j * w + i] = Math.min(floors[j * w + i], floor);
      }
    }
    for (const s of e.strokes) {
      const piece = (a, b) => {
        const [x, y] = [b.x - a.x, b.y - a.y], long = x * x + y * y || 1;
        const span1 = (p, q, from, cell, most) => [Math.max(0, Math.floor((Math.min(p, q) - r - from) / cell)), Math.min(most - 1, Math.floor((Math.max(p, q) + r - from) / cell))];
        const [j0, j1] = span1(a.y, b.y, lo[1], cy, h), [i0, i1] = span1(a.x, b.x, lo[0], cx, w);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const [px, py] = [lo[0] + (i + 0.5) * cx - a.x, lo[1] + (j + 0.5) * cy - a.y], t = Math.max(0, Math.min(1, (px * x + py * y) / long));
          if (Math.hypot(px - t * x, py - t * y) <= r) floors[j * w + i] = Math.min(floors[j * w + i], floor);
        }
      };
      pointsOn(s, 8 * r).forEach((p, i, all) => { if (i) piece(all[i - 1], p); });
    }
  }
  return floors;
}
