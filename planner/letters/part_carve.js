// part_carve.js - shapes carved with a V tool, as a part's Python declares them (carve() in mill.py): letters with serifs, a logo, a
// ring. The tool goes along the middle of a shape, everywhere as deep as the shape is wide there, so that its slanting sides end
// right on the drawn outline and the corners come out sharp. Where that would be deeper than somebody wants the floor is flat: the tool
// goes round at that depth, and an end mill clears what is between, before it. Lengths are inches in the setup's program coordinates.
//
// The middle is worked out exactly, from the outline's own lines and arcs: for a point of the outline the biggest circle inside
// the shape that touches it there (ballAt). Going once round the outline its middle goes along all of the shape's middle lines, into
// every corner and out again, and the points at a distance d from the outline are on the way to it. No page here.
import { boxTree, distance, inBoxes, withBox, least as leastOf, most as mostOf } from '../pockets/part_offset.js';
import { clearPath, checkPath, follow } from '../pockets/part_pockets.js';
import { wayDone } from '../part_tally.js';

const TAU = 2 * Math.PI, HOP = 0.05, NEAR = 0.02;      // (as in part_engrave.js: how high it goes from stroke to stroke, and from where at feed)
const FINE = 2.5e-4;                // how far a straight move may be from the middle line
const EDGE = 6e-4;                  // how far short of the outline a cut may stay to save a way there and back
const RIDGE = 0.003;                // how high the ridges may be that a V tool leaves on a flat floor
const OUT = 0.0012;                 // no cut goes further over the outline than this
const BESIDE = 1.2e-4;              // two pieces that go over into one another can miss that by this angle: a circle that touches between them touches both
const FIRST = { engrave: 0, chamfer: 0.3, spot: 0.7 };
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ------------------------------------------------------------------ the shapes
const piecesIn = (s) => {
  const out = [];
  for (let k = 1; k < s.length; k++) {
    const [p, q] = [s[k - 1], s[k]];
    if (gap(p, q) < 1e-6 && !q.g) continue;
    if (!q.g) { const L = gap(p, q); out.push({ ax: p.x, ay: p.y, bx: q.x, by: q.y, L, ux: (q.x - p.x) / L, uy: (q.y - p.y) / L }); continue; }
    const R = Math.hypot(p.x - q.cx, p.y - q.cy), a0 = Math.atan2(p.y - q.cy, p.x - q.cx);
    let w = Math.atan2(q.y - q.cy, q.x - q.cx) - a0;
    if (q.g === 3) while (w <= 1e-9) w += TAU; else while (w >= -1e-9) w -= TAU;
    out.push({ ax: p.x, ay: p.y, bx: q.x, by: q.y, L: R * Math.abs(w), R, a0, w, cx: q.cx, cy: q.cy });
  }
  return out;
};
const back = (e) => (e.R ? { ...e, ax: e.bx, ay: e.by, bx: e.ax, by: e.ay, a0: e.a0 + e.w, w: -e.w } : { ...e, ax: e.bx, ay: e.by, bx: e.ax, by: e.ay, ux: -e.ux, uy: -e.uy });
const areaOf = (l) => l.reduce((n, e) => n + (e.ax * e.by - e.ay * e.bx) / 2 + (e.R ? e.R * e.R * (e.w - Math.sin(e.w)) / 2 : 0), 0);
const placeOn = (e, t) => { if (!e.R) return [e.ax + (e.bx - e.ax) * t, e.ay + (e.by - e.ay) * t]; const a = e.a0 + e.w * t; return [e.cx + e.R * Math.cos(a), e.cy + e.R * Math.sin(a)]; };
/** into the shape, which is on the left */
const inward = (e, t) => { if (!e.R) return [-e.uy, e.ux]; const a = e.a0 + e.w * t, s = e.w > 0 ? -1 : 1; return [s * Math.cos(a), s * Math.sin(a)]; };
const polygon = (l) => l.flatMap((e) => { const n = e.R ? Math.min(400, Math.max(1, Math.ceil(Math.abs(e.w) / (2 * Math.acos(Math.max(0, 1 - 1e-4 / Math.max(e.R, 2e-4))))))) : 1; return Array.from({ length: n }, (_v, i) => placeOn(e, i / n)); });
function crossings(rings, x, y) {
  let n = 0;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) n += 1;
  return n;
}
/** the same for many places in one shape: its edges by their height, so that few have to be looked at */
function insideOf(rings, { y0, y1 }) {
  const n = Math.max(1, Math.min(2000, Math.ceil(rings.reduce((m, r) => m + r.length, 0) / 8))), k = n / (y1 - y0 || 1), rows = Array.from({ length: n }, () => []), row = (y) => Math.max(0, Math.min(n - 1, Math.floor((y - y0) * k)));
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) for (let q = row(Math.min(r[i][1], r[j][1])); q <= row(Math.max(r[i][1], r[j][1])); q++) rows[q].push([r[i], r[j]]);
  return (x, y) => { if (y < y0 || y > y1) return false; let hit = false; for (const [a, b] of rows[row(y)]) if (a[1] > y !== b[1] > y && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit; return hit; };
}
/** Closed strokes as shapes, each with the holes in it: [{loops: lists of lines and arcs, the shape on their left, walls, box, inside(x, y)}] */
export function shapesOf(strokes) {
  const loops = strokes.map(piecesIn).filter((l) => l.length).map((l) => { const area = areaOf(l); return { l, area: Math.abs(area), left: area > 0, ring: polygon(l) }; }).filter((q) => q.area > 1e-9).sort((a, b) => b.area - a.area), out = [];
  loops.forEach((q, i) => {
    const e = q.l[0], [x, y] = placeOn(e, 0.5), n = inward(e, 0.5), s = (q.left ? 1 : -1) * Math.min(1e-4, e.L / 10), over = loops.filter((o, j) => j < i && crossings([o.ring], x + n[0] * s, y + n[1] * s) % 2);
    q.over = over;
    const solid = over.length % 2 === 0, run = q.left === solid ? q.l : q.l.map(back).reverse();
    if (solid) out.push(q.shape = { loops: [run], rings: [q.ring] });
    else { const host = over.reduce((a, b) => (b.area < a.area ? b : a)); if (host.shape) { host.shape.loops.push(run); host.shape.rings.push(q.ring); } }
  });
  for (const s of out) {
    s.walls = s.loops.flat().map((e) => withBox(e.R ? { cx: e.cx, cy: e.cy, r: e.R, a0: e.w > 0 ? e.a0 : e.a0 + e.w, sw: Math.abs(e.w) } : { x0: e.ax, y0: e.ay, x1: e.bx, y1: e.by }));
    const b = s.walls.reduce((m, w) => [Math.min(m[0], w.box[0]), Math.min(m[1], w.box[1]), Math.max(m[2], w.box[2]), Math.max(m[3], w.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    s.box = { x0: b[0], y0: b[1], x1: b[2], y1: b[3] };
    s.inside = insideOf(s.rings, s.box);
    s.tree = boxTree(s.walls.length, (i) => s.walls[i].box);
    s.elems = [];
    for (const l of s.loops) l.forEach((e, i) => {
      const p = l[(i + l.length - 1) % l.length], u = tangent(p, 1), v = tangent(e, 0);
      // how it turns where a piece begins: more than 0 is a corner that the shape runs into, less one that stands into the shape
      s.elems.push({ ...e, prev: s.elems.length + (i ? -1 : l.length - 1), next: s.elems.length + (i < l.length - 1 ? 1 : 1 - l.length), turn: Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) });
    });
  }
  return out;
}
const tangent = (e, t) => { const [x, y] = inward(e, t); return [y, -x]; };

/** The biggest circle in a shape that touches its outline at x, y, on the piece self, where n is the way in (before: at a corner that stands into the shape it is
 *  between self and the piece before it): {r, foot: where else it touches: [x, y, its place in the outline]} */
function ballAt(shape, x, y, nx, ny, self, before = -1) {
  const { elems, tree, box } = shape;
  if (elems.length < 30) return ballIn(shape, null, x, y, nx, ny, self, before);
  // of many pieces only those that can touch it: none that is further away than it is wide. (About as big as the one before it)
  for (let reach = 2.5 * (shape.last || 0.05), all = 2 * (box.x1 - box.x0 + box.y1 - box.y0); ;) {
    const it = ballIn(shape, inBoxes(tree, x, y, reach), x, y, nx, ny, self, before);
    if (2 * it.r <= reach || reach > all) { shape.last = Math.max(1e-4, Math.min(it.r, all)); return it; }
    reach = Math.min(2.01 * it.r, 4 * reach);
  }
}
function ballIn({ elems }, some, x, y, nx, ny, self, before) {
  let r = Infinity, foot = null;
  const own = elems[self], n = some ? some.length : elems.length;
  if (before < 0 && own.R && own.w > 0) { r = own.R; foot = [x, y, -1]; }
  for (let i = 0; i < n; i++) {
    const j = some ? some[i] : i, e = elems[j];
    if (e.turn < -1e-4) {
      const dx = e.ax - x, dy = e.ay - y, dn = dx * nx + dy * ny;
      if (dn > 1e-12) { const q = (dx * dx + dy * dy) / (2 * dn); if (q < r) { r = q; foot = [e.ax, e.ay, j]; } }
    }
    if (j === self || j === before) continue;
    if (!e.R) {
      const h = (y - e.ay) * e.ux - (x - e.ax) * e.uy, den = 1 + nx * e.uy - ny * e.ux;
      if (h < -1e-9 || den < 1e-12) continue;
      const q = Math.max(0, h) / den;
      if (q >= r) continue;
      const t = (x + q * nx - e.ax) * e.ux + (y + q * ny - e.ay) * e.uy;
      if (t < -1e-7 - BESIDE * q || t > e.L + 1e-7 + BESIDE * q) continue;
      r = q;
      foot = [e.ax + e.ux * t, e.ay + e.uy * t, j + Math.max(0, Math.min(1, t / e.L))];
    } else {
      const vx = x - e.cx, vy = y - e.cy, s = e.w > 0 ? 1 : -1, den = 2 * (vx * nx + vy * ny + s * e.R);
      if (Math.abs(den) < 1e-12) continue;
      const q = (e.R * e.R - vx * vx - vy * vy) / den;
      if (!(q > 0) || q >= r || (s > 0 && q > e.R + 1e-9)) continue;
      const cx = vx + q * nx, cy = vy + q * ny, d = Math.hypot(cx, cy);
      let t = 0.5;
      if (d > 1e-9) { const a = Math.atan2(cy, cx); t = ((s * (a - e.a0) % TAU) + TAU) % TAU; const more = 1e-6 + BESIDE * q / e.R; if (t > TAU - more) t = 0; if (t > Math.abs(e.w) + more) continue; t /= Math.abs(e.w); }
      r = q;
      foot = [e.cx + (d > 1e-9 ? cx / d : Math.cos(e.a0 + e.w / 2)) * e.R, e.cy + (d > 1e-9 ? cy / d : Math.sin(e.a0 + e.w / 2)) * e.R, j + Math.min(1, t)];
    }
  }
  return { r, foot };
}

/** All round a shape's outline, a list for each closed line: {sx, sy, nx, ny: a point of it and the way in, r: its circle's radius, x, y, q: the middle and radius of that
 *  circle, or of one that is no bigger than most, mine: this side of the middle line is the one that is cut along, fixed: a sharp corner} */
export function goRound(shape, most) {
  const { elems } = shape;
  const station = (i, t, a) => {
    const e = elems[i], [sx, sy] = a === undefined ? placeOn(e, t) : [e.ax, e.ay], [nx, ny] = a === undefined ? inward(e, t) : [Math.cos(a), Math.sin(a)], { r, foot } = ballAt(shape, sx, sy, nx, ny, i, a === undefined ? -1 : e.prev), q = Math.min(r, most);
    const pos = i + (a === undefined ? t : 0), other = foot ? foot[2] : -1;
    return { i, t, a, sx, sy, nx, ny, r, q, x: sx + nx * q, y: sy + ny * q, fx: foot && r <= most ? foot[0] : sx, fy: foot && r <= most ? foot[1] : sy, mine: r > most || other < 0 || pos <= other + 1e-9 };
  };
  const out = [];
  let from = 0;
  for (const l of shape.loops) {
    const all = [];
    for (let i = from; i < from + l.length; i++) {
      const e = elems[i], list = [];
      if (e.turn > 0.02) all.push({ i, t: 0, sx: e.ax, sy: e.ay, nx: 0, ny: 0, r: 0, q: 0, x: e.ax, y: e.ay, fx: e.ax, fy: e.ay, mine: true, corner: true, fixed: e.turn > 0.35 });
      else if (e.turn < -0.02) {
        const n = inward(elems[e.prev], 1), a = Math.atan2(n[1], n[0]), k = Math.max(1, Math.ceil(-e.turn / 0.2));
        list.push(Array.from({ length: k + 1 }, (_v, j) => station(i, 0, a + e.turn * j / k)));
      }
      const end = Math.min(5e-4 / e.L, 0.1), k = Math.min(4000, Math.max(e.R ? 4 : 2, Math.ceil(e.L / 0.02)));
      list.push(Array.from({ length: k + 1 }, (_v, j) => station(i, end + (1 - 2 * end) * j / k)));
      for (const row of list) row.forEach((s, j) => { if (j) between(all, row[j - 1], s, 0); all.push(s); });
    }
    from += l.length;
    out.push(all);
  }
  return out;
  function between(all, a, b, deep) {
    if (deep > 12 || (a.a === undefined ? Math.abs(a.t - b.t) * elems[a.i].L < 2e-5 : Math.abs(a.a - b.a) < 1e-4)) return;
    const m = station(a.i, (a.t + b.t) / 2, a.a === undefined ? undefined : (a.a + b.a) / 2), dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((m.x - a.x) * dx + (m.y - a.y) * dy) / l)) : 0;
    if (Math.hypot(m.x - a.x - dx * t, m.y - a.y - dy * t) + Math.abs(m.q - a.q - (b.q - a.q) * t) < FINE && a.mine === m.mine && m.mine === b.mine && (a.r > most) === (b.r > most)) return;
    between(all, a, m, deep + 1);
    all.push(m);
    between(all, m, b, deep + 1);
  }
}

/** how far a place is outside of what two circles and all those between them cover, less than 0 inside */
function offCapsule(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy), k = b.q - a.q;
  if (l < 1e-9 || Math.abs(k) >= l) return Math.min(Math.hypot(px - a.x, py - a.y) - a.q, Math.hypot(px - b.x, py - b.y) - b.q);
  const along = ((px - a.x) * dx + (py - a.y) * dy) / l, h = Math.abs((px - a.x) * dy - (py - a.y) * dx) / l, c = k / l, t = Math.max(0, Math.min(l, along + h * c / Math.sqrt(1 - c * c)));
  return Math.hypot(along - t, h) - a.q - k * t / l;
}
/** a way with fewer points: what lies between two that stay is cut by them, outline and floor, and they go nowhere over the outline */
function fewer(shape, list) {
  const good = (i, j) => {
    const a = list[i], b = list[j];
    for (let k = i + 1; k < j; k++) { const s = list[k]; if (offCapsule(s.sx, s.sy, a, b) > EDGE || offCapsule(s.fx, s.fy, a, b) > EDGE || offCapsule(s.x, s.y, a, b) > 2 * EDGE - s.q) return false; }
    const n = Math.max(2, Math.ceil(gap(a, b) / 0.03));
    for (let k = 1; k < n; k++) { const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n; if (distance(shape.walls, x, y) < a.q + (b.q - a.q) * k / n - 3e-4) return false; }
    // nor may a corner that stands into the shape lie between those places
    const { elems, tree } = shape, near = elems.length < 30 ? null : inBoxes(tree, (a.x + b.x) / 2, (a.y + b.y) / 2, gap(a, b) / 2 + Math.max(a.q, b.q));
    for (let k = 0; k < (near ? near.length : elems.length); k++) { const e = elems[near ? near[k] : k]; if (e.turn < -1e-4 && offCapsule(e.ax, e.ay, a, b) < -4e-4) return false; }
    return true;
  };
  const out = [list[0]];
  for (let i = 0; i < list.length - 1;) {
    let stop = i + 1;
    while (stop < list.length - 1 && !(list[stop].fixed)) stop++;
    let j = i + 1, step = 1;
    while (j + step <= stop && good(i, j + step)) { j += step; step *= 2; }
    for (; step >= 1; step = Math.floor(step / 2)) if (j + step <= stop && good(i, j + step)) j += step;
    out.push(list[j]);
    i = j;
  }
  return out.filter((p, i) => !i || gap(p, out[i - 1]) > 1e-5 || Math.abs(p.q - out[i - 1].q) > 1e-5);
}
/** the stretches of a closed list where on() holds, each as a list; those with less than `join` between them are one. more: this many points longer at both ends */
function stretches(list, on, join, more) {
  const n = list.length, yes = list.map(on);
  if (!yes.includes(true)) return [];
  for (let i = 0; i < n; i++) if (yes[i] === true && !yes[(i + 1) % n]) {
    let way = 0, k = 1;
    for (; k < n && !yes[(i + k) % n]; k++) way += gap(list[(i + k - 1) % n], list[(i + k) % n]);
    way += gap(list[(i + k - 1) % n], list[(i + k) % n]);
    if (way < join) for (let j = 1; j < k; j++) yes[(i + j) % n] = 1;
  }
  if (yes.every(Boolean)) return [[...list, list[0]]];
  const first = yes.findIndex((v, i) => v && !yes[(i + n - 1) % n]), out = [];
  for (let i = 0; i < n;) {
    if (!yes[(first + i) % n]) { i += 1; continue; }
    let k = 1;
    while (k < n - i && yes[(first + i + k) % n]) k++;
    out.push(Array.from({ length: Math.min(n, k + 2 * more) }, (_v, j) => list[(first + i + j - more + n) % n]));
    i += k;
  }
  return out;
}

/** The V tool's strokes in a shape: lists of {x, y, q: the radius it is to have at the face}. tip: the radius of its point */
export function strokesIn(shape, most, tip = 0) {
  return goRound(shape, most).flatMap((all) => stretches(all, (s) => s.mine, 0.25, 1)).map((l) => fewer(shape, l)).flatMap((l) => wider(l, tip));
}
/** the parts of a way where the circle is bigger than the tool's point: no more can it get into */
function wider(list, tip) {
  if (!(tip > 0)) return [list];
  const out = [];
  let now = [];
  const cross = (a, b) => { const t = (tip - a.q) / (b.q - a.q); return { ...b, fixed: false, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, q: tip }; };
  list.forEach((p, i) => {
    const a = list[i - 1], was = a && a.q > tip, is = p.q > tip;
    if (is) { if (a && !was) now.push(cross(a, p)); now.push(p); } else if (was) { now.push(cross(a, p)); out.push(now); now = []; }
  });
  if (now.length) out.push(now);
  return out;
}

// ------------------------------------------------------------------ the V tool's way
const slopeOf = (t) => Math.tan(t.profile.tip_angle * Math.PI / 360);
const tipOf = (t) => (t.profile.tip_dia || 0) / 2;
/** the stretches of a way that are deeper than what is cut already, no deeper than low: [{x, y, z}] */
function deeper(list, cut, low) {
  const out = [], put = (now, p, z) => { const q = { x: p.x, y: p.y, z: Math.max(z, low) }, l = now[now.length - 1]; if (!l || gap(l, q) > 1e-6 || Math.abs(l.z - q.z) > 1e-6) now.push(q); };
  let now = [];
  const at = (a, b, z) => { const t = (z - a.z) / (b.z - a.z); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; };
  list.forEach((p, i) => {
    const a = list[i - 1], is = p.z < cut - 1e-7;
    if (a) {
      const was = a.z < cut - 1e-7, steps = [];
      if (was !== is) steps.push([cut, was]);
      if ((a.z < low) !== (p.z < low)) steps.push([low, null]);
      if (a.z > p.z) steps.sort((u, v) => v[0] - u[0]); else steps.sort((u, v) => u[0] - v[0]);
      for (const [z, ends] of steps) { put(now, at(a, p, z), z); if (ends) { out.push(now); now = []; } }
    }
    if (is) put(now, p, p.z);
  });
  if (now.length) out.push(now);
  return out.filter((l) => l.some((p) => p.z < cut - 4e-4)).map(plainer);          // (not for a hair)
}
/** the same way without the points that lie on the straight line between others: at the depth of a layer most of them do */
function plainer(l) {
  const out = [l[0]], off = (p, a, b) => { const d = [b.x - a.x, b.y - a.y, b.z - a.z], v = [p.x - a.x, p.y - a.y, p.z - a.z], n = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], t = n ? (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / n : 0; return t < 0 || t > 1 ? 1 : Math.hypot(v[0] - d[0] * t, v[1] - d[1] * t, v[2] - d[2] * t); };
  for (let i = 0; i < l.length - 1;) {
    let j = i + 1;
    while (j + 1 < l.length && j - i < 80 && l.slice(i + 1, j + 1).every((p) => off(p, l[i], l[j + 1]) < 1e-4)) j++;
    out.push(l[j]);
    i = j;
  }
  return out;
}
const turned = (l) => [...l].reverse();
/** All strokes, a layer at a time, each begun where it is least deep, with little travel between them; then the lines on the floor.
 *  o: {z: the face, pass: a layer, clear, room(x, y, z): why the tool can't be there, or ''} */
function wayOf(strokes, lines, o) {
  const moves = [], bottom = Math.min(leastOf(strokes.flat().map((p) => p.z)), leastOf(lines.flat().map((p) => p.z))), layers = Math.max(1, Math.ceil((o.z - bottom) / o.pass - 1e-6));
  let at = null, why = '';
  // (on the way to a point as well as there)
  const look = (p, a = p) => { for (let n = Math.ceil(gap(a, p) / 0.04), k = n ? 1 : 0; !why && k <= n; k++) { const t = n ? k / n : 1; why = o.room(a.x + (p.x - a.x) * t, a.y + (p.y - a.y) * t, a.z + (p.z - a.z) * t); } };
  const go = (l, cut, stay) => {
    const p = l[0];
    look(p);
    if (at && gap(at, p) < 1e-5) { if (Math.abs(at.z - p.z) > 1e-6) moves.push({ g: 1, z: p.z, f: at.z > p.z ? 'down' : '' }); } else if (stay && at && gap(at, p) < stay && at.z === p.z && o.floor(at, p)) moves.push({ g: 1, x: p.x, y: p.y, f: 'slot' });
    else {
      if (at) moves.push({ g: 0, z: o.low(at, p) ? o.z + HOP : o.clear });
      moves.push({ g: 0, x: p.x, y: p.y }, { g: 0, z: o.z + NEAR });
      // (down to where it was before it is only air)
      if (cut < o.z - 1e-6 && p.z < cut - 1e-6) moves.push({ g: 1, z: cut, f: '' });
      moves.push({ g: 1, z: p.z, f: p.z < cut - 1e-6 ? 'down' : '' });
    }
    for (let i = 1; i < l.length; i++) { look(l[i], l[i - 1]); moves.push({ g: 1, x: l[i].x, y: l[i].y, f: '', ...(Math.abs(l[i].z - l[i - 1].z) > 1e-7 ? { z: l[i].z } : {}) }); }
    at = l[l.length - 1];
  };
  /** the nearest one next; free: from either end, else from the end that is less deep */
  const inTurn = (list, cut, free, stay) => {
    for (const left = [...list]; left.length;) {
      let best = null;
      left.forEach((l, i) => { const e = l[l.length - 1]; for (const way of !free && Math.abs(l[0].z - e.z) > 1e-4 ? [l[0].z > e.z ? l : turned(l)] : [l, turned(l)]) { const d = at ? gap(at, way[0]) : 0; if (!best || d < best.d - 1e-9) best = { d, i, way }; } });
      left.splice(best.i, 1);
      go(best.way, cut, stay);
    }
  };
  for (let k = 1; k <= layers; k++) { const cut = o.z - o.pass * (k - 1); inTurn(strokes.flatMap((l) => deeper(l, cut, k === layers ? -Infinity : o.z - o.pass * k)), cut, false, 0); }
  inTurn(lines, o.z, true, 0.05);
  moves.push({ g: 0, z: o.clear });
  return { path: wayDone(moves), layers, why };
}

/** a last look at a finished way: throws when the tool would cut over the outline, or not at feed. t: {slope, tip} */
export function checkCarve(shape, path, z0, slope, tip) {
  let at = null;
  for (const m of path) {
    const to = { x: m.x ?? (at || {}).x, y: m.y ?? (at || {}).y, z: m.z ?? (at ? at.z : z0 + 1) };
    if (at && Math.min(at.z, to.z) < z0 - 1e-6) {
      if (!m.g && (to.z < at.z || m.x !== undefined)) throw new Error('a carving went through metal in a hurry');
      const n = Math.max(1, Math.ceil(gap(at, to) / 0.008));
      for (let i = 0; i <= n; i++) {
        const x = at.x + (to.x - at.x) * i / n, y = at.y + (to.y - at.y) * i / n, z = at.z + (to.z - at.z) * i / n;
        if (z < z0 - 1e-6 && (distance(shape.walls, x, y) < tip + (z0 - z) * slope - OUT || (z0 - z > 0.004 && !shape.inside(x, y)))) throw new Error('a carving went over its outline');
      }
    }
    at = to;
  }
  return path;
}

// ------------------------------------------------------------------ what it is cut with
/** is it a tool to carve with? One with a point that cuts, whose angle is known */
export const carves = (t) => t.use in FIRST && !!t.profile && t.profile.shape === 'chamfer' && t.profile.tip_angle > 5 && t.profile.tip_angle < 151 && !/counter\s*-?\s*sink/i.test(t.comment);
/** how deep a tool goes in a place this wide to either side, and no deeper than most */
const depthIn = (t, wide, most) => Math.max(0, Math.min(most, (wide - tipOf(t)) / slopeOf(t)));
const longEnough = (t, deep) => (t.diameter / 2 - tipOf(t)) / slopeOf(t) >= deep + 0.004;

const known = new WeakMap();        // what was worked out for a declared shape: the same is asked for with every plan
const keep = (of, key, make) => { if (!of) return make(); if (!known.has(of)) known.set(of, new Map()); const m = known.get(of); if (!m.has(key)) m.set(key, make()); return m.get(key); };
/** how much of the flat floor (further in than most) a cutter of radius R gets, and how much is left to the V tool, square inches */
function floorShare(round, most, R) {
  let [got, left] = [0, 0];
  for (const all of round) all.forEach((s, i) => { const n = all[(i + 1) % all.length], ds = Math.hypot(n.sx - s.sx, n.sy - s.sy), r = Math.min(s.r, 1e3); if (r <= most) return; if (R && r >= most + R) got += ds * (r - most); else left += ds * (Math.min(r, R ? most + R : r) - most); });
  return { got, left };
}
/** where an end mill has been at the height z: (x, y) -> the floor there is clear, and not just so */
function clearedBy(path, R, z) {
  const cells = new Map(), key = (i, j) => i * 1e6 + j, near = R - Math.min(0.01, 0.2 * R), n2 = near * near;
  follow(path, (m) => { if (m.g && m.z < z + 1e-6) { const k = key(Math.floor(m.x / R), Math.floor(m.y / R)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(m.x, m.y); } }, Math.min(0.01, R / 4));
  return (x, y) => {
    const i = Math.floor(x / R), j = Math.floor(y / R);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const l = cells.get(key(a, b)); if (l) for (let k = 0; k < l.length; k += 2) if ((l[k] - x) ** 2 + (l[k + 1] - y) ** 2 < n2) return true; }
    return false;
  };
}
/** The V tool's lines on the flat floor, step apart, where no end mill of radius R gets, or only just (0: there was none); z: the floor; clear(x, y): the
 *  end mill was there all the same */
function floorLines(shape, round, most, R, step, z, clear = () => false) {
  const out = [], upTo = R ? most + R + step : Infinity, deep = mostOf(round.flat().map((s) => Math.min(s.r, upTo)));
  const point = (s, d) => ({ x: s.sx + s.nx * d, y: s.sy + s.ny * d, z });
  /** a stretch with one point more at both ends, d in from the outline; where there is less room than least it ends on the middle line, where that begins */
  const inFrom = (l, d, least) => l.flatMap((s, i) => {
    if (s.r >= least) return [point(s, Math.min(d, s.r))];
    const a = l[i ? i - 1 : 1];
    if (!a || a.r < least || !(a.r < 1e6)) return [];
    const t = (a.r - least) / (a.r - s.r), [p, q] = [point(a, a.r), point(s, s.r)];
    return [{ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z }];
  });
  const thin = (l) => { const p = [l[0]]; for (let i = 0; i < l.length - 1;) { let j = i + 1; for (; j + 1 < l.length; j++) { const [a, b] = [l[i], l[j + 1]], L = gap(a, b) || 1; if (l.slice(i + 1, j + 1).some((q) => Math.abs((q.x - a.x) * (b.y - a.y) - (q.y - a.y) * (b.x - a.x)) / L > 3e-4 || (q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y) < 0) || j - i > 60) break; } p.push(l[j]); i = j; } return p; };
  for (const all of round) {
    for (let d = most + step; d < deep; d += step) for (const l of stretches(all, (s) => s.r >= d && s.r < upTo && !clear(s.sx + s.nx * d, s.sy + s.ny * d), 0, 1)) out.push(inFrom(l, d, d));
    // the very middle of it
    for (const l of stretches(all, (s) => s.r > most + step / 4 && s.r < upTo && s.own && !clear(s.sx + s.nx * s.r, s.sy + s.ny * s.r), 0, 1)) out.push(inFrom(l, upTo, most));
  }
  return out.filter((l) => l.length > 1).map(thin).filter((l) => l.length > 1 && l.every((p) => distance(shape.walls, p.x, p.y) > most - 1e-3));
}
const lengthOf = (lists) => lists.reduce((n, l) => n + l.reduce((m, p, i) => m + (i ? gap(p, l[i - 1]) : 0), 0), 0);

/**
 * The cuts that carve them, those of one depth and height together: [{kind: 'hollow' (an end mill, the flat floors) | 'carve', key, title, tool, choices, edge: how wide it cuts, at: [{x, y, from, z, path}], error, notes}]
 * marks: engravingsOf()'s of kind 'carve'. o: as engraveCuts() has it, and mat: part_cam.js MATERIALS, feed(tool): inches a minute, skipped(key), change: minutes for another tool, cost(tool): the same for this one, fetching it counted in,
 *    near(list, best, as): the one at hand that does as well (part_cost.js)
 */
export function carveCuts(marks, o) {
  const groups = new Map(), { size } = o, outOf = (b, x, y) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
  for (const e of marks) { const key = `carve ${e.depth.toFixed(4)} ${(-e.z).toFixed(4)}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(e); }
  const out = [], mine = new Set();
  for (const [key, list] of groups) {
    const { depth, z } = list[0], shapes = list.flatMap((e) => keep(e.of, `shapes ${e.strokes[0][0].x} ${e.strokes[0][0].y}`, () => shapesOf(e.strokes)).map((s) => ({ s, of: e.of }))), n = shapes.length;
    const words = `${n} SHAPE${n > 1 ? 'S' : ''}`, c = { kind: 'carve', key, title: `CARVE ${words}, ${size(depth)} DEEP AT MOST`, tool: null, choices: [], edge: 0.05, at: [{ x: 0, y: 0, from: z + NEAR, z: z - depth }], error: '', notes: [] };
    out.push(c);
    if (!n) { c.error = 'There is no closed shape in it'; continue; }
    c.at = shapes.map(({ s }) => ({ x: s.loops[0][0].ax, y: s.loops[0][0].ay, from: z + NEAR, z: z - depth }));
    // the widest place says how deep a tool would go
    const freely = ({ s, of }) => keep(of, `free ${s.box.x0} ${s.box.y0} ${s.box.x1} ${s.box.y1}`, () => { const l = goRound(s, Infinity); for (const all of l) for (const q of all) q.own = q.mine; return l; });
    const wide = shapes.reduce((w, it) => freely(it).reduce((n, l) => l.reduce((m, q) => (q.r < 1e6 && q.r > m ? q.r : m), n), w), 0);
    const v = o.table.filter(carves), deepIn = (t) => depthIn(t, wide, depth), rank = (t) => FIRST[t.use] + 0.8 * Math.abs(Math.log2(t.profile.tip_angle / 75)) + Math.min(3, 3 * tipOf(t) / wide) + 0.15 * Math.abs(Math.log2(t.diameter / 0.25)) - (mine.has(t.tool) ? 0.7 : o.used.has(t.tool) ? 0.3 : 0);
    c.choices = v.filter((t) => tipOf(t) < 0.7 * wide && longEnough(t, deepIn(t))).sort((a, b) => rank(a) - rank(b));
    // (one at hand only where its groove looks the same: the same angle, and a point no wider. A wider one needs more room: only where nothing stands beside it)
    const free = z >= o.top - 2.5e-3 && !(o.guard || []).length && !o.jaws;
    const own = o.over[key] && c.choices.find((t) => t.tool === o.over[key].tool), t = c.tool = own || (o.near ? o.near(c.choices, c.choices[0], (a, b) => (a.diameter <= b.diameter + 1e-6 || free) && tipOf(a) <= tipOf(b) + 1e-5 && Math.abs(a.profile.tip_angle - b.profile.tip_angle) < 1) : c.choices[0]) || null;
    if (!t) {
      const most = v.filter((q) => tipOf(q) < 0.7 * wide).map((q) => ({ q, d: (q.diameter / 2 - tipOf(q)) / slopeOf(q) - 0.004 })).sort((a, b) => b.d - a.d)[0];
      c.error = most && most.d > 0.01 ? `No V tool in the tool table is long enough: T${most.q.tool} goes ${size(Math.floor(most.d * 1000) / 1000)} deep at most. Make the depth less, or add a wider one` : 'There is no V tool in the tool table that gets in: on TOOLS, add one with "[CHAMFER 60] engraving tool" or "[CHAMFER 90] chamfer mill" in its comment';
      continue;
    }
    if (o.high > 0.002) { c.error = 'The stock still stands over it: FACE the top, or skip this too'; continue; }
    mine.add(t.tool);
    const slope = slopeOf(t), tip = tipOf(t), most = tip + depth * slope, pass = o.mat.deep * Math.min(0.32 * t.diameter, 0.1), step = 2 * (tip + RIDGE * slope);
    const room = (T, reach) => (x, y, deep) => {
      if ((o.guard || []).some((g) => outOf(g, x, y) < T.diameter / 2 + 0.1)) return 'A clamp stands in the tool\'s way';
      const r = reach(o.top - deep);
      if (o.jaws && o.jaws.top > deep - 0.01 && ((o.jaws.x && (x - r < o.stock.min[0] || x + r > o.stock.max[0])) || (o.jaws.y && (y - r < o.stock.min[1] || y + r > o.stock.max[1])))) return 'A vise jaw stands in the tool\'s way';
      if (z < o.top - 2.5e-3 && o.low(x, y, r) > z + 1e-3) return o.low(x, y, 1e-3) > z + 1e-3 ? 'What stands over it is not cut' : 'The walls beside it leave the tool no room';
      return '';
    };
    const vRoom = room(t, (h) => Math.min(t.diameter / 2, tip + h * slope));
    const rounds = shapes.map(({ s, of }) => ({ ...keep(of, `round ${s.box.x0} ${s.box.y0} ${s.box.x1} ${s.box.y1} ${most}`, () => { const r = goRound(s, most); return { r, free: r.some((l) => l.some((q) => q.r > most)) ? freely({ s, of }) : null }; }) }));

    // the flat floors: an end mill first, when that is done sooner
    let hollow = null, mill = null;
    const flat = rounds.map((q) => q.free).filter(Boolean);
    if (flat.length && !o.skipped(key)) {
      const share = (R) => flat.map((f) => floorShare(f, most, R)).reduce((a, b) => ({ got: a.got + b.got, left: a.left + b.left }), { got: 0, left: 0 }), layers = (T) => Math.ceil(depth / (o.mat.deep * T.diameter) - 1e-6), feed = o.feed(t, 2 * (tip + depth * slope / 2));
      const minutes = (T) => { const q = share(T ? T.diameter / 2 : 0); return T && !(q.got > 0) ? Infinity : (T ? layers(T) * q.got / (0.4 * T.diameter) / o.feed(T) + (o.used.has(T.tool) ? 0 : o.cost ? o.cost(T) : o.change) : 0) + q.left / step / feed; };
      const hKey = `hollow ${key.slice(6)}`, mills = o.table.filter((T) => T.use === 'mill' && T.diameter < 1.01 && T.diameter * 4 >= depth).map((T) => ({ T, m: minutes(T) })).filter((q) => q.m < Infinity).sort((a, b) => a.m - b.m || a.T.tool - b.T.tool), pick = o.over[hKey] && mills.find((q) => q.T.tool === o.over[hKey].tool);
      const roomy = ({ free }, T) => !!free && free.some((l) => l.some((q) => q.r > most + T.diameter / 2 + 2e-3)), D0 = (T) => `${T.diameter} ${z} ${o.clear} ${o.mat.name}`;
      const clearing = ({ s, of }, T) => keep(of, `hollow ${s.box.x0} ${s.box.y0} ${s.box.x1} ${s.box.y1} ${most} ${D0(T)}`, () => {
        const D = T.diameter, fin = Math.max(0, most - 1e-3), p = { z: z - depth, through: false, open: null, walls: s.walls, blocked: (x, y) => !s.inside(x, y), solid: (x, y) => !s.inside(x, y), bounds: s.box, box: s.box, cells: [1], cellAt: () => 0, traced: { yes: false },
          // (with very many pieces, or when its curves don't close, they are found place by place)
          near: Object.assign((x, y) => (s.inside(x, y) ? distance(s.walls, x, y) : 0), { along: (step, visit) => { for (const r of s.rings) r.forEach((a, i) => { const b = r[(i + 1) % r.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step); for (let q = 0; q < n; q++) visit(a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n); }); } }) };
        // (curves that nearly meet may not close: then a hair further in, no further than the V tool's next line)
        for (const more of [0, 0.15, 0.6]) try { return checkPath(p, clearPath(p, { tool: D, fin: fin + more * step, step: 0.4 * D, deep: o.mat.deep * D, ramp: o.mat.ramp, from: z, gap: 0.1, clear: o.clear, against: o.against }), D + 2 * fin, z); } catch { /* the next one */ }
        return null;
      });
      // the quickest that all of them can be cleared with
      const quick = pick ? [pick] : mills.filter((q) => q.m < minutes(null) - 0.2).slice(0, 5), fails = (q) => shapes.filter((s, i) => roomy(rounds[i], q.T) && !clearing(s, q.T)).length;
      const best = quick.find((q) => !fails(q)) || quick.sort((a, b) => fails(a) - fails(b))[0] || null;
      if (best) {
        hollow = { kind: 'hollow', key: hKey, title: `CLEAR THE FLOOR OF ${words} TO CARVE`, tool: best.T, choices: mills.map((q) => q.T), edge: best.T.diameter, at: [], error: '', notes: [] };
        const D = best.T.diameter, mRoom = room(best.T, () => D / 2);
        shapes.forEach((it, i) => {
          const path = roomy(rounds[i], best.T) && clearing(it, best.T);
          if (!path) return;                            // (no room for it, or the V tool does it then)
          Object.assign(rounds[i], { by: D / 2, path });
          const f = path.find((m) => m.x !== undefined);
          follow(path, (m) => { if (m.g) hollow.error ||= mRoom(m.x, m.y, z); }, 0.04);
          hollow.at.push({ x: f.x, y: f.y, from: z + 0.1, z: z - depth, path });
        });
        if (!hollow.at.length) hollow = null; else { mill = best.T; if (o.skipped(hKey)) for (const r of rounds) r.by = 0; out.splice(out.length - 1, 0, hollow); }
      }
    }

    let [deepest, longest, layers, lost] = [0, 0, 1, 0];
    c.at = [];
    shapes.forEach(({ s, of }, i) => {
      if (c.error) return;
      const by = mill && rounds[i].by ? rounds[i].by : 0, face = (q) => ({ x: q.x, y: q.y, z: z - Math.min(depth, (q.q - tip) / slope) });
      const made = keep(of, `way ${s.box.x0} ${s.box.y0} ${s.box.x1} ${s.box.y1} ${[most, tip, slope, by, z, o.clear, pass].join(' ')}`, () => {
        const strokes = rounds[i].r.flatMap((all) => stretches(all, (q) => q.mine, 0.25, 1)).map((l) => fewer(s, l)).flatMap((l) => wider(l, tip)).map((l) => l.map(face)).filter((l) => l.some((p) => p.z < z - 1e-5));
        const lines = rounds[i].free ? floorLines(s, rounds[i].free, most, by, step, z - depth, by ? clearedBy(rounds[i].path, by, z - depth) : undefined) : [];
        return { strokes, lines, long: lengthOf(lines) };
      });
      if (!made.strokes.length) { lost += 1; return; }
      longest += made.long;
      const w = wayOf(made.strokes, made.lines, { z, pass, clear: o.clear, room: vRoom, low: (a, b) => { const n = Math.ceil(gap(a, b) / 0.03); for (let k = 1; k < n; k++) if (vRoom(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n, z)) return false; return true; },
        floor: (a, b) => [0.25, 0.5, 0.75].every((k) => distance(s.walls, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k) > most - 5e-4) });
      if (w.why) { c.error = w.why; return; }
      try { checkCarve(s, w.path, z, slope, tip); } catch (e) { c.error = `Not cut, as ${e.message}`; return; }
      const low = leastOf(w.path.map((m) => m.z ?? Infinity));
      deepest = Math.max(deepest, z - low);
      layers = Math.max(layers, w.layers);
      c.at.push({ x: w.path[0].x, y: w.path[0].y, from: z + NEAR, z: low, path: w.path, passes: w.layers });
    });
    if (!c.error && !c.at.length) c.error = `The shapes are narrower than T${t.tool}'s point, ${size(2 * tip)}`;
    if (c.error) { if (!c.at.length) c.at = [{ x: 0, y: 0, from: z + NEAR, z: z - depth }]; continue; }
    // (a point that is flat and not said to be cuts wider by that: whoever sets the tool up should know what the program counts on)
    c.tell = `T${t.tool} is taken as ${+t.profile.tip_angle.toFixed(1)}\u00b0, ${tip ? `${size(2 * tip)} flat at its point` : 'with a sharp point'}`;
    c.edge = Math.max(0.03, 2 * (tip + 0.6 * deepest * slope));
    c.notes.push(`${size(deepest)} deep in the widest place${layers > 1 ? `, in ${layers} layers` : ''}`);
    if (longest > 1) c.notes.push(`the ${mill ? 'corners of the flat floor' : 'flat floor'} with the V tool, ${Math.round(longest)} in of lines close together${longest > 100 && !mill ? ': an end mill that fits in, or a greater depth, is quicker' : ''}`);
    if (lost) c.notes.push(`${lost} of them ${lost > 1 ? 'are' : 'is'} narrower than the tool's point, and not cut`);
    if (tip) c.notes.push(`corners keep the ${size(2 * tip)} of its point`); else c.notes.push(`T${t.tool}'s point is taken as sharp: if it is flat, say how wide in its comment, as [CHAMFER ${+t.profile.tip_angle.toFixed(1)} T0.01]`);
  }
  return out;
}
