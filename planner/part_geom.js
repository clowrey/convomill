// part_geom.js - the finished part in program coordinates, and how the cut stock differs from it.
// No page and no GPU here (tested with node --test).
import { engravingsOf, linesOfMarks } from './letters/part_engrave.js';

// rows that turn a model so the setup's face is up. The bottom comes up by turning the part over
// front to back (about X), so its left side stays on the left.
const TURN = {
  '+Z': [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  '-Z': [[1, 0, 0], [0, -1, 0], [0, 0, -1]],
  '+Y': [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  '-Y': [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  '+X': [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  '-X': [[0, 0, 1], [0, 1, 0], [-1, 0, 0]],
};
const FACE = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
const mul = (m, p) => m.map((r) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2]);

function turnedBox(m, b) {
  const a = mul(m, b.min), c = mul(m, b.max);
  return { min: a.map((v, i) => Math.min(v, c[i])), max: a.map((v, i) => Math.max(v, c[i])) };
}

/** {rows, zero}: a model point p is at rows * p - zero in the setup's program (model units). */
export function setupFrame(setup, bounds) {
  const rows = TURN[(setup && setup.face) || '+Z'];
  const o = (setup && setup.origin) || 'model';
  const b = turnedBox(rows, bounds);
  const zero = Array.isArray(o) ? mul(rows, o)
    : o === 'corner' ? [b.min[0], b.min[1], b.max[2]]
      : o === 'center' ? [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]] : [0, 0, 0];
  return { rows, zero };
}

/** The same part, with nothing that was worked out for it before: that is kept by the part's own objects, and a program must not depend on what was
 *  planned earlier. (Long lists of numbers are not copied: nobody writes into them) */
export function freshPart(q) {
  if (Array.isArray(q)) return q.length && q[0] && typeof q[0] === 'object' ? q.map(freshPart) : q;
  return q && Object.getPrototypeOf(q) === Object.prototype ? Object.fromEntries(Object.entries(q).map(([k, v]) => [k, freshPart(v)])) : q;
}

/** The tools of a table as the planner has them, by their numbers: of two that do as well the lower number is taken, however the table was sorted.
 *  read(comment, diameter): what its comment says of its shape */
export const toolsInOrder = (tools, read) => (tools || []).map((t) => ({ ...t, comment: t.comment || '', profile: t.profile || read(t.comment, t.diameter) })).sort((a, b) => a.tool - b.tool);

/** a plain setup with this face up, always the same one, so that what is worked out for it is worked out once */
const blanks = new WeakMap();
export function blankSetup(res, face) {
  if (!blanks.has(res)) blanks.set(res, new Map());
  if (!blanks.get(res).has(face)) blanks.get(res).set(face, { name: '', face, origin: 'corner' });
  return blanks.get(res).get(face);
}

const FACING = { '+Z': '-Z', '-Z': '+Z', '+Y': '-Y', '-Y': '+Y', '+X': '-X', '-X': '+X' };
/** the face that is up when this one is down, and how the part gets there: as the rows above turn it */
export const otherFace = (face) => FACING[face] || '-Z';
export const turnWords = (face) => (/X/.test(face) ? 'left to right, so that its front stays in front' : 'front to back, so that its left side stays on the left');

/** The setup before this one that cut from the other side, or null: what goes right through the part, and its
 *  outline, is that one's work and is checked with its program. */
export function setupBefore(res, setup) {
  const all = res.setups || [], n = all.findIndex((s) => s === setup || s.name === (setup || {}).name);
  return all.slice(0, Math.max(0, n)).find((s) => s.face === FACING[(setup || {}).face || '+Z']) || null;
}

const threadOf = (face, res) => face.hole && (res.threads || []).findIndex((t) => {
  if (Math.abs(face.radius - t.drill / 2) > 1e-4 * (res.units === 'mm' ? 25.4 : 1)) return false;
  const [px, py, pz, dx, dy, dz] = face.axis;
  const v = [t.at[0] - px, t.at[1] - py, t.at[2] - pz];
  const s = v[0] * dx + v[1] * dy + v[2] * dz;
  return Math.hypot(v[0] - s * dx, v[1] - s * dy, v[2] - s * dz) < 1e-3 * (res.units === 'mm' ? 25.4 : 1);
}) >= 0;

/** only the box round it: placePart()'s bounds, in inches */
export function boundsIn(res, setup) {
  const k = res.units === 'mm' ? 1 / 25.4 : 1, { rows, zero } = setupFrame(setup, res.bounds), box = turnedBox(rows, res.bounds);
  return { min: box.min.map((v, i) => (v - zero[i]) * k), max: box.max.map((v, i) => (v - zero[i]) * k) };
}

/** The part (part_engine's result) as a setup's program sees it, in the program's units:
 *  {mesh: x y z nx ny nz thread per vertex, index, edges, bounds, threads, engravings}. */
export function placePart(res, setup, units) {
  const k = (res.units === 'mm' ? 1 / 25.4 : 1) * (units === 'mm' ? 25.4 : 1);
  const { rows, zero } = setupFrame(setup, res.bounds);
  const put = (src, i, out, o) => {
    for (let a = 0; a < 3; a++) out[o + a] = (rows[a][0] * src[i] + rows[a][1] * src[i + 1] + rows[a][2] * src[i + 2] - zero[a]) * k;
  };
  const n = res.verts.length / 3;
  const mesh = new Float32Array(n * 7);
  for (let i = 0; i < n; i++) put(res.verts, i * 3, mesh, i * 7);
  // smooth over each face, sharp between faces (their points are not shared)
  const index = new Uint32Array(res.tris.length);
  let v0 = 0, t0 = 0;
  for (const f of res.faces) {
    const thread = threadOf(f, res) ? 1 : 0;
    for (let i = 0; i < f.v; i++) mesh[(v0 + i) * 7 + 6] = thread;
    for (let t = t0; t < t0 + f.t; t++) {
      const [a, b, c] = [0, 1, 2].map((j) => (index[t * 3 + j] = res.tris[t * 3 + j] + v0));
      const p = (i, j) => mesh[i * 7 + j];
      const u = [0, 1, 2].map((j) => p(b, j) - p(a, j)), w = [0, 1, 2].map((j) => p(c, j) - p(a, j));
      const m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      for (const i of [a, b, c]) for (let j = 0; j < 3; j++) mesh[i * 7 + 3 + j] += m[j];
    }
    v0 += f.v;
    t0 += f.t;
  }
  for (let i = 0; i < n; i++) {
    const o = i * 7 + 3;
    const l = Math.hypot(mesh[o], mesh[o + 1], mesh[o + 2]) || 1;
    mesh[o] /= l; mesh[o + 1] /= l; mesh[o + 2] /= l;
  }
  // (what is engraved or carved is not in the shape: its lines are shown with the edges)
  const engravings = engravingsOf(res, setup, { zero }, k), marks = res.edges.length ? linesOfMarks(engravings) : [], edges = new Float32Array(res.edges.length + marks.length);
  for (let i = 0; i < res.edges.length; i += 3) put(res.edges, i, edges, i);
  edges.set(marks, res.edges.length);
  // threads made from this setup's top: cutting out to the thread's outside is right down to its floor
  const threads = [];
  for (const t of res.threads || []) {
    const up = mul(rows, FACE[t.face])[2];
    if (up < 0.999 && !(up < -0.999 && (t.depth == null || setupBefore(res, setup)))) continue;
    const at = mul(rows, t.at).map((v, i) => (v - zero[i]) * k);
    // a tap's lead and the drill's point go below the thread, whether or not they are in the model
    // one from the other side is open where this side comes down to it: its outside is right all the way
    const deep = t.depth == null || up < 0 ? Infinity : (t.drill_depth ? t.drill_depth + t.drill / 2 / Math.tan(59 * Math.PI / 180) : t.depth);
    const r = (t.major / 2) * k, floor = at[2] - deep * k;
    // (where it ends in a slit or another hollow of the part, the tap goes on into that, also when a later side is to cut it: as far as nothing of the part is there)
    threads.push({ x: at[0], y: at[1], r, ...(deep < Infinity ? { flat: at[2] - (t.drill_depth || t.depth) * k, point: t.drill / 2 / Math.tan(59 * Math.PI / 180) * k } : {}), floor: deep < Infinity ? Math.min(floor, hollowUnder(mesh, index, at[0], at[1], 0.98 * r, floor)) : floor });
  }
  const box = turnedBox(rows, res.bounds);
  const bounds = { min: box.min.map((v, i) => (v - zero[i]) * k), max: box.max.map((v, i) => (v - zero[i]) * k) };
  return { mesh, index, faces: res.faces, edges, bounds, threads, broken: (res.broken || 0) * k, engravings, turned: !!setupBefore(res, setup) };
}

/** 1 for the cells with no part in them that reach the map's edge: outside the part, where a hole
 *  through it is not. z[j * w + i] is -Infinity where there is no part. */
export function outsideCells(z, w, h, turned = false) {
  const out = new Uint8Array(w * h);
  if (turned) { for (let c = 0; c < w * h; c++) if (z[c] === -Infinity) out[c] = 1; return out; }      // nothing there is this side's
  const todo = [];
  const add = (c) => { if (!out[c] && z[c] === -Infinity) { out[c] = 1; todo.push(c); } };
  for (let i = 0; i < w; i++) { add(i); add((h - 1) * w + i); }
  for (let j = 0; j < h; j++) { add(j * w); add(j * w + w - 1); }
  while (todo.length) {
    const c = todo.pop(), i = c % w;
    if (i > 0) add(c - 1);
    if (i < w - 1) add(c + 1);
    if (c >= w) add(c - w);
    if (c < (h - 1) * w) add(c + w);
  }
  return out;
}

/** how far down from z nothing of the part is in a round of radius r: to the highest of what comes next all round, -Infinity: nothing comes; z itself where metal of the part is */
function hollowUnder(mesh, index, x, y, r, z) {
  const at = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [x + r * Math.cos(i * Math.PI / 4 + 0.1), y + r * Math.sin(i * Math.PI / 4 + 0.1)]), next = at.map(() => -Infinity), over = at.map(() => 0);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 7, index[t + 1] * 7, index[t + 2] * 7], [ax, ay, bx, by, cx, cy] = [mesh[a], mesh[a + 1], mesh[b], mesh[b + 1], mesh[c], mesh[c + 1]];
    if (Math.max(ax, bx, cx) < x - r || Math.min(ax, bx, cx) > x + r || Math.max(ay, by, cy) < y - r || Math.min(ay, by, cy) > y + r) continue;
    const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-12) continue;
    at.forEach(([px, py], i) => {
      const u = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / d, v = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / d;
      if (u < 0 || v < 0 || u + v > 1) return;
      const q = mesh[a + 2] + u * (mesh[b + 2] - mesh[a + 2]) + v * (mesh[c + 2] - mesh[a + 2]);
      if (q >= z - 1e-6) over[i] += Math.sign(d);
      else if (q > next[i]) next[i] = q;
    });
  }
  // (over z as many faces look up as down: then no metal is there)
  return over.some((n) => n > 0) ? z : Math.max(...next);
}

/** how deep each cell may be cut for a thread (Infinity: no thread there) */
export function threadFloors(threads, lo, span, w, h) {
  const out = new Float32Array(w * h).fill(Infinity);
  const [cx, cy] = [span[0] / w, span[1] / h];
  for (const t of threads || []) {
    const r = t.r + Math.hypot(cx, cy);
    for (let j = Math.max(0, Math.floor((t.y - r - lo[1]) / cy)); j <= Math.min(h - 1, Math.floor((t.y + r - lo[1]) / cy)); j++) {
      for (let i = Math.max(0, Math.floor((t.x - r - lo[0]) / cx)); i <= Math.min(w - 1, Math.floor((t.x + r - lo[0]) / cx)); i++) {
        if (Math.hypot(lo[0] + (i + 0.5) * cx - t.x, lo[1] + (j + 0.5) * cy - t.y) <= r) out[j * w + i] = Math.min(out[j * w + i], t.floor);
      }
    }
  }
  return out;
}

/** How high each cell may stand at the bottom of a thread's hole. In the part it ends in a drill's point; bored with an end mill it ends flat where that point begins, and what then
 *  stands in the point is no metal that anybody misses. Nothing above it, and nothing beside the point, as where another hole comes in:
 *  but for the cells right at that one's wall, which may be a cell off as any wall. f: {lo, span, w, h, z}: the part's heights,
 *  tops: trueWalls()'s, or null -> the same, with these */
export function pointTops(threads, { lo, span, w, h, z }, tops = null) {
  const [cx, cy] = [span[0] / w, span[1] / h], [ri, rj] = asideOf(span, w, h);
  for (const t of threads || []) {
    if (!(t.point > 0)) continue;
    for (let j = Math.max(0, Math.floor((t.y - t.r - lo[1]) / cy)); j <= Math.min(h - 1, Math.floor((t.y + t.r - lo[1]) / cy)); j++) for (let i = Math.max(0, Math.floor((t.x - t.r - lo[0]) / cx)); i <= Math.min(w - 1, Math.floor((t.x + t.r - lo[0]) / cx)); i++) {
      const c = j * w + i, cone = (q) => z[q] < t.flat && z[q] >= t.flat - t.point - 1e-3;
      if (!(z[c] < t.flat) || Math.hypot(lo[0] + (i + 0.5) * cx - t.x, lo[1] + (j + 0.5) * cy - t.y) > t.r) continue;
      if (!cone(c)) { let by = false; for (let b = Math.max(0, j - rj); b <= Math.min(h - 1, j + rj) && !by; b++) for (let a = Math.max(0, i - ri); a <= Math.min(w - 1, i + ri) && !by; a++) by = cone(b * w + a); if (!by) continue; }
      tops ||= new Float32Array(w * h).fill(-Infinity);
      tops[c] = Math.max(tops[c], t.flat);
    }
  }
  return tops;
}

/** Sharp edges that are to be broken by this much may be lower there: floors gets that for the cells beside a drop */
export function breakFloors(floors, z, w, h, cx, cy, wide) {
  const [ri, rj] = [Math.min(60, Math.ceil(wide / cx) + 1), Math.min(60, Math.ceil(wide / cy) + 1)], far = 0.6 * wide;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = j * w + i, t = z[c];
    if (!(t > -Infinity)) continue;
    // (a slope beside it is a drop as well: the cutter runs out over its crest)
    const under = (a, b) => i + a < 0 || i + a >= w || j + b < 0 || j + b >= h || z[c + b * w + a] < t - far;
    if (!(under(1, 0) || under(-1, 0) || under(0, 1) || under(0, -1) || under(ri - 1, 0) || under(1 - ri, 0) || under(0, rj - 1) || under(0, 1 - rj))) continue;
    for (let b = Math.max(0, j - rj); b <= Math.min(h - 1, j + rj); b++) for (let a = Math.max(0, i - ri); a <= Math.min(w - 1, i + ri); a++) {
      const q = b * w + a;
      if (Math.abs(z[q] - t) < 1e-3 + wide && Math.hypot((a - i) * cx, (b - j) * cy) < wide + Math.max(cx, cy)) floors[q] = Math.min(floors[q], z[q] - wide - 1e-3);
    }
  }
  return floors;
}

const ASIDE = 0.001;               // inch
/** a wall may stand beside its place by as much as the paths are held to: a cell, and on a small part more of them: [along X, along Y] */
export const asideOf = (span, w, h) => [w / span[0], h / span[1]].map((n) => Math.max(1, Math.min(8, Math.ceil(ASIDE * n - 0.01))));
/** What is cut too deep and what is left on, seen from above. stock, part: heights of the same w x h
 *  cells ({z}); lo and span their XY; bottom the part's underside. A cell counts only when it is off
 *  from every part height around it, so a wall may be about one cell out. rim: where the part has nothing, how far down it
 *  reaches round that place (rimsOf() in part_piece.js): what is under that is the other side's, or null. tops: how high a cell may stand
 *  where a round wall is drawn behind its place (trueWalls() in round_walls.js) or at the bottom of a thread's hole (pointTops()), or null. */
export function compareHeights({ stock, part, outside, floors, w, h, lo, span, bottom, tol, turned = false, rim = null, tops = null }) {
  const area = (span[0] / w) * (span[1] / h);
  const at = (c) => [lo[0] + ((c % w) + 0.5) * span[0] / w, lo[1] + (Math.floor(c / w) + 0.5) * span[1] / h];
  const r = { gouge: 0, gougeAt: null, gougeArea: 0, left: 0, leftAt: null, leftVolume: 0, outsideVolume: 0 };
  let g = -1, l = -1;
  const rest = new Uint8Array(w * h), over = new Float32Array(w * h);
  const [ri, rj] = asideOf(span, w, h);
  for (let c = 0; c < w * h; c++) {
    const s = stock[c];
    if (outside[c]) { r.outsideVolume += Math.max(0, s - bottom) * area; continue; }
    const i = c % w, j = (c - i) / w;
    let low = Infinity, high = -Infinity;
    for (let y = Math.max(0, j - rj); y <= Math.min(h - 1, j + rj); y++) {
      for (let x = Math.max(0, i - ri); x <= Math.min(w - 1, i + ri); x++) {
        const p = part[y * w + x];
        if (p < low) low = p;
        if (p > high) high = p;
      }
    }
    // a wall on the stock's very edge can fall to either side of the last cells
    if (!i || !j || i === w - 1 || j === h - 1) low = -Infinity;
    if (floors) low = Math.min(low, floors[c]);
    const deep = low - Math.max(s, bottom);
    const more = s - Math.max(high, bottom, rim && high === -Infinity && rim[c] < Infinity ? rim[c] : -Infinity, tops ? tops[c] : -Infinity);
    if (deep > tol) { r.gougeArea += area; if (deep > r.gouge) { r.gouge = deep; g = c; } }
    else if (more > tol) { rest[c] = 1; over[c] = more; r.leftVolume += more * area; if (more > r.left) { r.left = more; l = c; } }
  }
  if (g >= 0) r.gougeAt = at(g);
  if (l >= 0) r.leftAt = at(l);
  // the outline: how much of it still has metal standing against it on the outside, 0 to 1. Looked at three cells
  // out, as a wall may be one cell off; where that is off the block or in the part again there is nothing to say.
  // raw: the length of it where nothing was cut at all, up to the part's own height (a tab that holds it is lower)
  let line = 0, stands = 0, raw = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = j * w + i;
    if (outside[c]) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = i + dx, y = j + dy, X = i + 3 * dx, Y = j + 3 * dy;
      if (X < 0 || Y < 0 || X >= w || Y >= h || !outside[y * w + x] || !outside[Y * w + X]) continue;
      line += 1;
      if (stock[Y * w + X] - bottom > tol) stands += 1;
      if (stock[Y * w + X] > part[c] - tol) raw += dx ? span[1] / h : span[0] / w;
    }
  }
  r.outline = line > 8 && !turned ? stands / line : 0;
  r.raw = line > 8 && !turned ? raw : 0;
  // the places where metal is left: {x, y: their middle, w, h, area, by: how much stands there}, with cell: the size of a cell
  r.cell = Math.max(span[0] / w, span[1] / h);
  r.spots = [];
  const todo = [];
  for (let c = 0; l >= 0 && c < w * h; c++) {
    if (!rest[c]) continue;
    let [n, by] = [0, 0], [i0, i1, j0, j1] = [w, 0, h, 0];
    for (todo.push(c), rest[c] = 0; todo.length;) {
      const q = todo.pop(), i = q % w, j = (q - i) / w;
      n += 1;
      by = Math.max(by, over[q]);
      i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
      for (let y = Math.max(0, j - 1); y <= Math.min(h - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(w - 1, i + 1); x++) if (rest[y * w + x]) { rest[y * w + x] = 0; todo.push(y * w + x); }
    }
    r.spots.push({ w: (i1 - i0 + 1) * span[0] / w, h: (j1 - j0 + 1) * span[1] / h, area: n * area, x: lo[0] + (i0 + i1 + 1) / 2 * span[0] / w, y: lo[1] + (j0 + j1 + 1) / 2 * span[1] / h, by });
  }
  return r;
}
