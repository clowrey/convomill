// SOLID HD (WebGL2). Trace the swept cuts in screen space at every playback
// position. The depth map is a fallback for oversized indexes and a test
// probe, and has one height at each place: of a T-slot, key seat or dovetail cutter it shows what the neck opens. What the head of such a
// cutter takes away under the metal is traced by a shader of its own (HEADS), built when a program has one.
import { WHOLE_GLSL } from '../compare/whole_compare.js';
import { normalizeToolProfile, DEFAULT_PALETTE } from './stock_sim.js';
import { slotOf } from '../tool_colours.js';
import { finishData, HELIX_DEG, DEFAULT_FLUTES } from '../tool-marks/finish.js';
import { createCutter, rotationAt, spindleTurns } from './cutter.js';
import { fluteProgram, FLUTE_SWEEP, wearDepth } from '../tool-marks/flute_sweep.js';
import { createPeakLines } from './peak_lines.js';

const HALF_PI = Math.PI / 2;
export const BAND_SAMPLES = 16;       // outline samples from the tool's bottom (0) to its side (90 deg)
export const CAP_RINGS = 12;
export const CAP_SEGS = 48;
export const GOUGE_TAG = 255;
// Two surfaces at the very same height come out as speckles, by rounding alone: a cut that ends just at the bottom of the block, or just where the
// side before ended. So a cut is drawn this much deeper than it is, inches, and what is thinner is gone. Not a move at rapid: it must not seem to touch.
export const SKIN = 0.0005;
export const MOST_BEFORE = 5;           // holdings before this one whose cuts are drawn (a part has six sides)
export const PIECE = 15;              // floats a move piece takes (see buildInstances)

// a tool as the shaders take it: [shape, R, p1, p2]. shape 0 flat (and a T-slot cutter's neck), 1 ball, 2 bull nose
// (p1 corner radius), 3 V / drill (p1 tip radius, p2 tan of half the point angle), 4 corner rounding (p1 the small end's
// radius, p2 the round's: hollow)
export function toolParams(profile) {
  const p = profile || {};
  const R = p.radius || (p.diameter || 0.25) / 2;
  if (p.shape === 'ball') return [1, R, 0, 0];
  if (p.shape === 'tslot') return [0, (p.neckDia || 0.9 * R) / 2, 0, 0];
  if (p.shape === 'bull') return [2, R, Math.min(p.cornerRadius || 0, R), 0];
  if (p.shape === 'chamfer' || p.shape === 'drill') {
    return [3, R, Math.min((p.tipDia || 0) / 2, R), Math.tan(((p.tipAngle || 90) * Math.PI) / 360)];
  }
  if (p.shape === 'round') return [4, R, Math.min((p.tipDia || 0) / 2, R), Math.min(p.cornerRadius || 0, R)];
  return [0, R, 0, 0];
}

/** The head of a T-slot, key seat, slitting or dovetail cutter, wider than the neck over it: {R: its radius at its end, H: how high it is, top: its radius up there, neck: that of the neck}, or null: it is no such
 *  cutter, or nobody has said how high its head is. raw: a tool's profile as the service has it; profile: normalizeToolProfile() of it. (Thread mills are left out: theirs is a tooth, not a disk) */
export function headOf(raw, profile) {
  if (!raw || !profile || profile.shape !== 'tslot' || raw.from === 'thread') return null;
  const R = profile.radius, said = Number(raw.head_height ?? raw.headHeight) || 0, neck = Number(raw.neck_dia ?? raw.neckDia) > 0 ? profile.neckDia / 2 : 0, angle = Number(raw.tip_angle ?? raw.tipAngle) || 0;
  if (angle >= 30 && angle <= 80) { const H = said > 0 ? said : profile.headHeight, top = R - H / Math.tan(angle * Math.PI / 180); return top > 0.01 ? { R, H, top, neck: neck || top } : null; }
  return said > 0 ? { R, H: said, top: R, neck: neck || toolParams(profile)[1] } : null;
}

// the profile point (radius, height above the tip) where the surface normal is al from straight down (not of a corner
// rounding cutter: its side is hollow, see VS_HOLLOW)
export function profilePoint(t, al) {
  const [shape, R, p1, p2] = t;
  if (shape === 1) return [R * Math.sin(al), R * (1 - Math.cos(al))];
  if (shape === 2) return [R - p1 + p1 * Math.sin(al), p1 * (1 - Math.cos(al))];
  if (shape === 3) {
    const alc = Math.atan(p2);                 // the side's normal: 90 deg - half the point angle
    return al < alc ? [p1, 0] : [R, (R - p1) / Math.max(p2, 1e-6)];
  }
  return [R, 0];
}

// the tool's height above its tip at radius r
export function profileHeight(t, r) {
  const [shape, R, p1, p2] = t;
  if (shape === 1) return R - Math.sqrt(Math.max(R * R - r * r, 0));
  if (shape === 2) { const f = R - p1; return r <= f ? 0 : p1 - Math.sqrt(Math.max(p1 * p1 - (r - f) * (r - f), 0)); }
  if (shape === 3) return r <= p1 ? 0 : (r - p1) / Math.max(p2, 1e-6);
  if (shape === 4) { const q = p2 - (r - p1); return r <= p1 ? 0 : q <= 0 ? p2 : Math.sqrt(Math.max(p2 * p2 - q * q, 0)); }
  return 0;
}

// the exact view's maths (the shader's pieceZ, in JavaScript for tests): the lowest point a tool
// moving from a to b reaches over q, or Infinity where it does not reach
export function pieceLowestZ(a, b, t, q) {
  const [shape, R, p1, p2] = t;
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const L2 = d[0] * d[0] + d[1] * d[1];
  const w = [q[0] - a[0], q[1] - a[1]];
  let tl = 0, dd2;
  if (L2 > 1e-14) { tl = (w[0] * d[0] + w[1] * d[1]) / L2; const px = w[0] - tl * d[0], py = w[1] - tl * d[1]; dd2 = px * px + py * py; }
  else dd2 = w[0] * w[0] + w[1] * w[1];
  if (dd2 > R * R) return Infinity;
  let tLo = 0, tHi = 1;
  const L = Math.sqrt(L2);
  if (L2 > 1e-14) {
    const hc = Math.sqrt(R * R - dd2) / L;
    tLo = Math.max(0, tl - hc); tHi = Math.min(1, tl + hc);
    if (tLo > tHi) return Infinity;
  }
  const zAt = (s) => a[2] + d[2] * s + profileHeight(t, Math.min(Math.hypot(a[0] + d[0] * s - q[0], a[1] + d[1] * s - q[1]), R));
  let ts;
  if (shape === 0 || L2 <= 1e-14) ts = d[2] >= 0 ? tLo : tHi;
  else if (shape === 1) {
    const u = (-d[2] * Math.sqrt(Math.max(R * R - dd2, 0))) / (L * Math.sqrt(L2 + d[2] * d[2]));
    ts = Math.min(tHi, Math.max(tLo, tl + u));
  } else {
    let lo = tLo, hi = tHi;
    for (let k = 0; k < 16; k++) {
      const m1 = lo + (hi - lo) * 0.381966, m2 = lo + (hi - lo) * 0.618034;
      if (zAt(m1) < zAt(m2)) hi = m2; else lo = m1;
    }
    ts = 0.5 * (lo + hi);
  }
  return zAt(ts);
}

// the same along a true arc (the shader's arcZ): centre c, radius rho, from a to b the short way
export function arcLowestZ(a, b, t, arc, q) {
  const [shape, R] = t;
  const [cx, cy, rho] = arc;
  const wrap = (x) => (x > Math.PI ? x - 2 * Math.PI : (x < -Math.PI ? x + 2 * Math.PI : x));
  const th0 = Math.atan2(a[1] - cy, a[0] - cx);
  const dlt = wrap(Math.atan2(b[1] - cy, b[0] - cx) - th0);
  if (Math.abs(dlt) < 1e-7) return pieceLowestZ(a, b, t, q);
  const rq0 = Math.hypot(q[0] - cx, q[1] - cy);
  const s = wrap(Math.atan2(q[1] - cy, q[0] - cx) - th0);
  const gap = Math.abs(rq0 - rho);
  if (gap > R) return Infinity;
  const sin2 = (R - gap) * (R + gap) / Math.max(4 * rq0 * rho, 1e-20);
  const h = sin2 >= 1 ? Math.PI : 2 * Math.atan2(Math.sqrt(sin2), Math.sqrt(1 - sin2));
  const uA = (s - h) / dlt, uB = (s + h) / dlt;
  let uLo = Math.max(0, Math.min(uA, uB)), uHi = Math.min(1, Math.max(uA, uB));
  if (Math.hypot(q[0] - a[0], q[1] - a[1]) <= R) { uLo = 0; uHi = Math.max(0, uHi); }
  if (Math.hypot(q[0] - b[0], q[1] - b[1]) <= R) { uHi = 1; uLo = Math.min(1, uLo); }
  if (uLo > uHi) return Infinity;
  const dz = b[2] - a[2];
  const zAt = (u) => {
    const th = th0 + dlt * u;
    return a[2] + dz * u + profileHeight(t, Math.min(Math.hypot(cx + rho * Math.cos(th) - q[0], cy + rho * Math.sin(th) - q[1]), R));
  };
  let us;
  if (shape === 0) us = dz > 1e-9 ? uLo : (dz < -1e-9 ? uHi : Math.min(uHi, Math.max(uLo, s / dlt)));
  else if (Math.abs(dz) < 1e-9) us = Math.min(uHi, Math.max(uLo, s / dlt));
  else {
    let lo = uLo, hi = uHi;
    for (let k = 0; k < 16; k++) {
      const m1 = lo + (hi - lo) * 0.381966, m2 = lo + (hi - lo) * 0.618034;
      if (zAt(m1) < zAt(m2)) hi = m2; else lo = m1;
    }
    us = 0.5 * (lo + hi);
  }
  return zAt(us);
}

// the point of the outline a move from A along d sweeps: the outline is where the tool's normal is
// square to d. side +1 / -1 is the left / right half, al the sample (0 bottom .. 90 deg side).
export function bandPoint(t, A, d, al, side) {
  const dxy = Math.hypot(d[0], d[1]);
  if (dxy < 1e-9) return null;
  const beta = Math.atan2(Math.abs(d[2]), dxy);
  const a = Math.max(al, beta);
  const [r, h] = profilePoint(t, a);
  const ta = Math.tan(a);
  const c = ta > 1e-6 ? Math.max(-1, Math.min(1, (d[2] / dxy) / ta)) : 0;
  const phi = Math.atan2(d[1], d[0]) + side * Math.acos(c);
  return [A[0] + r * Math.cos(phi), A[1] + r * Math.sin(phi), A[2] + h];
}

const lookupDia = (toolTable, n) => {
  const e = toolTable ? (toolTable[n] ?? toolTable[String(n)]) : null;
  const d = typeof e === 'number' ? e : (e && typeof e === 'object' ? Number(e.diameter) : NaN);
  return Number.isFinite(d) && d > 0 ? d : 0.25;
};

// What a program is made into for the graphics card takes seconds with a long one. So each part of that work is a function that stops after every small piece of it (function*): whoever needs
// all of it at once goes through() it, and createStockHd()'s ahead() does a few steps of it while the page has nothing else to do. The same is made either way.
/** all steps of a job at once, and what comes out of it */
export function through(steps) { for (;;) { const r = steps.next(); if (r.done) return r.value; } }
const STEP_PIECES = 4000, STEP_SQUARES = 60000;          // a millisecond or so of each

// every move as straight pieces (one GPU instance each): a, b (xyz), tool params, colour tag; and
// first[k] = the first piece of move k (first[segments.length] = the count)
export const buildInstances = (segments, toolTable, toolProfiles) => through(instanceSteps(segments, toolTable, toolProfiles));
function* instanceSteps(segments, toolTable, toolProfiles) {
  const profs = new Map();
  const params = (n) => {
    const k = Number(n) || 0;
    if (!profs.has(k)) {
      const raw = toolProfiles ? (toolProfiles[k] ?? toolProfiles[String(k)] ?? null) : null;
      const profile = normalizeToolProfile(raw, lookupDia(toolTable, k)), head = headOf(raw, profile);
      profs.set(k, head ? [0, head.neck, head.R, head.H, head.top] : [...toolParams(profile), 0]);
    }
    return profs.get(k);
  };
  let n = 0;
  for (const s of segments) {
    if (!s || s.type === 'probe') continue;
    n += s.points && s.points.length >= 2 ? s.points.length - 1 : 1;
  }
  yield;
  // ax ay az bx by bz shape R p1 p2 tag arcCx arcCy arcR top. A cutter with a head under its neck: shape 0, R its neck's radius, p1 the head's at its end, p2 how high the head is, top its radius up there
  const data = new Float32Array(n * PIECE);
  let heads = false;
  const first = new Int32Array(segments.length + 1);
  let i = 0;
  for (let k = 0; k < segments.length; k++) {
    if (k % STEP_PIECES === STEP_PIECES - 1) yield;
    const s = segments[k];
    first[k] = i;
    if (!s || s.type === 'probe') continue;
    const pts = s.points && s.points.length >= 2 ? s.points : null, many = pts ? pts.length - 1 : 1;
    const t = params(s.tool);
    const tag = s.type === 'rapid' ? GOUGE_TAG : slotOf(s.tool) + 1;
    // a chord of a G2/G3 arc (XY) carries its arc: centre and radius (0: a straight move)
    const arc = Array.isArray(s.arc) && s.arc.length === 3 && many === 1 ? s.arc : null;
    if (t[4]) heads = true;
    for (let j = 0; j < many; j++) {
      const o = i * PIECE, a = pts ? pts[j] : s.start, b = pts ? pts[j + 1] : s.end;
      for (let c = 0; c < 3; c++) { data[o + c] = a[c]; data[o + 3 + c] = b[c]; if (arc) data[o + 11 + c] = arc[c]; }
      for (let c = 0; c < 4; c++) data[o + 6 + c] = t[c];
      data[o + 10] = tag;
      data[o + 14] = t[4];
      i++;
    }
  }
  first[segments.length] = i;
  return { data, first, count: i, heads };
}

/** How deep the height map goes under a stock that ends at z0 and is dz high: well below it, and lower than every tool in there: the point of
 *  an inch drill comes out 0.33 deep (never more than 2 further than usual: a wild depth must not cost all of the map's fineness) */
export function mapFloor(inst, z0, dz) {
  let deep = z0;
  for (let i = 0; i < inst.count; i++) deep = Math.min(deep, inst.data[i * PIECE + 2], inst.data[i * PIECE + 5]);
  return Math.max(Math.min(z0 - Math.max(0.5 * dz, 0.25), deep - 0.02), z0 - Math.max(0.5 * dz, 0.25) - 2);
}

// the pieces of move k cut up to frac of its length, as instance data (the last piece shortened)
export function partialInstances(inst, k, frac, followArc = true) {
  const a = inst.first[k];
  const b = inst.first[k + 1];
  if (!(frac > 0) || b <= a) return new Float32Array(0);
  const len = [];
  let total = 0;
  for (let i = a; i < b; i++) {
    const o = i * PIECE;
    const l = Math.hypot(inst.data[o + 3] - inst.data[o], inst.data[o + 4] - inst.data[o + 1], inst.data[o + 5] - inst.data[o + 2]);
    len.push(l);
    total += l;
  }
  const want = total * Math.min(frac, 1);
  const out = [];
  let acc = 0;
  for (let i = a; i < b; i++) {
    const o = i * PIECE;
    const l = len[i - a];
    const piece = Array.from(inst.data.subarray(o, o + PIECE));
    if (acc + l >= want) {
      const f = l > 0 ? (want - acc) / l : 1;
      if (followArc && piece[13] > 0) {
        const [cx, cy, rho] = piece.slice(11);
        const x = piece[0] - cx, y = piece[1] - cy;
        const u = piece[3] - cx, v = piece[4] - cy;
        const angle = Math.atan2(y, x) + f * Math.atan2(x * v - y * u, x * u + y * v);
        piece[3] = cx + rho * Math.cos(angle);
        piece[4] = cy + rho * Math.sin(angle);
      } else {
        piece[13] = 0;
        for (let c = 0; c < 2; c++) piece[3 + c] = piece[c] + (piece[3 + c] - piece[c]) * f;
      }
      piece[5] = piece[2] + (piece[5] - piece[2]) * f;
      out.push(...piece);
      break;
    }
    out.push(...piece);
    acc += l;
  }
  return new Float32Array(out);
}

/** the pieces as rows of a texture, 1024 of them in each, 4 texels a piece */
export const pieceRows = (inst) => through(rowSteps(inst));
function* rowSteps(inst) {
  const rows = Math.max(1, Math.ceil(inst.count / 1024)), data = new Float32Array(4096 * rows * 4), d = inst.data;
  for (let i = 0, s = 0, o = 0; i < inst.count; i++, s += PIECE, o += 16) {
    if (i % (4 * STEP_PIECES) === 4 * STEP_PIECES - 1) yield;
    data[o] = d[s]; data[o + 1] = d[s + 1]; data[o + 2] = d[s + 2]; data[o + 3] = d[s + 6];
    data[o + 4] = d[s + 3]; data[o + 5] = d[s + 4]; data[o + 6] = d[s + 5]; data[o + 7] = d[s + 7];
    data[o + 8] = d[s + 8]; data[o + 9] = d[s + 9]; data[o + 10] = d[s + 10]; data[o + 11] = i;
    data[o + 12] = d[s + 11]; data[o + 13] = d[s + 12]; data[o + 14] = d[s + 13]; data[o + 15] = d[s + 14];
  }
  return { rows, data };
}
/** The cuts of several programs one under the other, as three textures: {made: [{rows, shift, lo, size, at}], pieces, bins, list: {w, h, data}, heads: one of them has a cutter with a head}. What a bin says of its list, and the
 *  list of its pieces, counts in the whole texture. all: as set() takes `before` */
export const stacked = (all, maxRows = 4096) => through(stackSteps(all, maxRows));
function* stackSteps(all, maxRows, tally = { bytes: 0 }) {
  const parts = [];
  for (const b of all) { const inst = yield* instanceSteps(b.segments || [], b.toolTable, b.toolProfiles), bins = yield* binSteps(inst, inst.count, b.bounds, maxRows, tally); parts.push({ b, bins, heads: inst.heads, ...(yield* rowSteps(inst)) }); }
  const wide = Math.max(...parts.map((p) => p.bins.nx)), sum = (f) => parts.reduce((n, p) => n + f(p), 0);
  const pieces = { w: 4096, h: sum((p) => p.rows), data: null }, bins = { w: wide, h: sum((p) => p.bins.ny), data: null }, list = { w: 4096, h: sum((p) => p.bins.rows), data: null };
  pieces.data = new Float32Array(pieces.w * pieces.h * 4); bins.data = new Uint32Array(bins.w * bins.h * 4); list.data = new Uint32Array(list.w * list.h * 2);
  let [p0, b0, l0] = [0, 0, 0];
  const made = [];
  for (const { b, bins: q, rows, data } of parts) {
    pieces.data.set(data, p0 * 4096 * 4);
    yield;
    for (let j = 0; j < q.ny; j++) for (let i = 0; i < q.nx; i++) { const from = (j * q.nx + i) * 4, to = ((b0 + j) * wide + i) * 4; bins.data[to] = q.data[from] + l0 * 4096; bins.data[to + 1] = q.data[from + 1]; bins.data[to + 2] = q.data[from + 2]; bins.data[to + 3] = q.data[from + 3]; }
    for (let i = 0, to = l0 * 4096 * 2, add = p0 * 1024; i < q.list.length;) { yield; for (const end = Math.min(q.list.length, i + 1e6); i < end; i++) list.data[to + i] = q.list[i] + add; }
    made.push({ rows: b.rows, shift: b.shift, lo: [b.bounds.min[0], b.bounds.min[1]], size: q.size, at: [b0, q.nx, q.ny, 0] });
    p0 += rows; b0 += q.ny; l0 += q.rows;
  }
  return { made, pieces, bins, list, heads: parts.some((p) => p.heads), load: sum((p) => p.bins.load.at(-1)) };
}

// Whole pieces before the playhead, plus at most one unfinished sweep.
// A polyline move can contain several complete pieces before that sweep.
// A straight lift from where the same tool just arrived cuts nothing: whatever is above its edge
// went when it got there. Swept as a smooth disk it would shave the tooth marks off the floor and,
// being a rapid, paint them red as a gouge.
export function isLift(inst, i) {
  const D = inst.data, s = i * PIECE, q = s - PIECE;
  if (D[s + 14] > 0) return false;          // (under its neck it cuts on its way up)
  if (i < 1 || D[s] !== D[s + 3] || D[s + 1] !== D[s + 4] || D[s + 5] < D[s + 2]) return false;
  // (an arc's end is worked out, and a program gives four digits: the way from its middle to its end is up to 0.0001 longer or shorter than to its beginning, and the next move begins that far off)
  for (let c = 0; c < 3; c++) if (Math.abs(D[q + 3 + c] - D[s + c]) > 1.6e-4) return false;
  for (let c = 6; c < 10; c++) if (D[q + c] !== D[s + c]) return false;
  return true;
}

/** The pieces for the height map: without such lifts, which would lie in it a hair lower than the cut they come from, and red. (They stay in the list, over the stock, so that the count is the same) */
export function mapPieces(inst, top) {
  let out = null;
  for (let i = 0; i < inst.count; i++) if (isLift(inst, i)) { out ||= inst.data.slice(); out[i * PIECE + 2] = out[i * PIECE + 5] = top + 1; }
  return out || inst.data;
}

export function traceTarget(inst, upto, frac) {
  const k = Math.min(upto, inst.first.length - 1);
  const first = inst.first[k];
  if (!(frac > 0) || k === inst.first.length - 1) return { whole: first, part: null };
  if (frac >= 1) return { whole: inst.first[k + 1], part: null };
  const pieces = partialInstances(inst, k, frac);
  if (!pieces.length) return { whole: first, part: null };
  return { whole: first + pieces.length / PIECE - 1, part: pieces.subarray(-PIECE) };
}

// Conservative XY index for the ray tracer. A map sample can miss an entire
// ledge, so it must never decide which cuts to keep. Enclose the arc in its
// chord expanded by the sagitta, then reject bins too far from that chord.
export const cutBins = (inst, upto, bounds, maxRows = 4096) => through(binSteps(inst, upto, bounds, maxRows));
/** (tally: told how many bytes the index and the pieces take, before they are made) -> also load: how many pieces a ray meets on its way, on the average, when so many times 256 of them are cut */
function* binSteps(inst, upto, bounds, maxRows, tally = { bytes: 0 }) {
  const [x0, y0] = bounds.min, [x1, y1, top] = bounds.max;
  const size = Math.max(0.05, Math.max(x1 - x0, y1 - y0) / 512);
  const nx = Math.max(1, Math.ceil((x1 - x0) / size));
  const ny = Math.max(1, Math.ceil((y1 - y0) / size));
  // Each bin stores its offset, full count, reduced count and the first
  // playback position at which its deepest complete cover is guaranteed.
  const data = new Uint32Array(nx * ny * 4);
  const ceiling = new Float64Array(nx * ny).fill(top), load = new Float64Array((inst.count >> 8) + 1);
  const D = inst.data;
  /** the pieces from this one on, as many as one step takes. -> the next one */
  function visit(list, from) {
    let left1 = STEP_SQUARES;
    for (let i = from; i < upto; i++) {
      if (left1 < 0) return i;
      const s = i * PIECE;
      const zmin = Math.min(D[s + 2], D[s + 5]);
      if (zmin >= top || isLift(inst, i)) continue;
      const tool = [D[s + 6], D[s + 7], D[s + 8], D[s + 9]];
      const ax = D[s], ay = D[s + 1], bx = D[s + 3], by = D[s + 4];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const rho = D[s + 13];
      const sag = rho > 0 ? Math.max(0, rho - Math.sqrt(Math.max(0, rho * rho - len2 / 4))) : 0;
      const r = (D[s + 14] > 0 ? Math.max(D[s + 7], D[s + 8]) : D[s + 7]) + sag + 1e-6;
      const reach = r + size * Math.SQRT1_2;
      const left = Math.max(0, Math.floor((Math.min(ax, bx) - r - x0) / size));
      const right = Math.min(nx - 1, Math.floor((Math.max(ax, bx) + r - x0) / size));
      const bottom = Math.max(0, Math.floor((Math.min(ay, by) - r - y0) / size));
      const upper = Math.min(ny - 1, Math.floor((Math.max(ay, by) + r - y0) / size));
      left1 -= 20 + Math.max(0, upper - bottom + 1) * Math.max(0, right - left + 1);
      for (let y = bottom; y <= upper; y++) for (let x = left; x <= right; x++) {
        const u = x0 + (x + 0.5) * size - ax, v = y0 + (y + 0.5) * size - ay;
        const t = len2 ? Math.min(1, Math.max(0, (u * dx + v * dy) / len2)) : 0;
        const dist2 = (u - dx * t) ** 2 + (v - dy * t) ** 2;
        if (dist2 > reach * reach) continue;
        const cell = y * nx + x, b = cell * 4;
        const dist = Math.sqrt(dist2), pad = size * Math.SQRT1_2 + sag + 1e-6;
        if (!list) {
          // A single tool position covering the entire bin gives an upper
          // bound on its remaining height. Allow for the full arc bulge.
          if (dist + pad <= tool[1]) {
            const z = !len2 ? zmin : rho > 0 ? Math.max(D[s + 2], D[s + 5]) : D[s + 2] + t * (D[s + 5] - D[s + 2]);
            const cover = z + profileHeight(tool, dist + pad);
            if (cover < ceiling[cell]) {
              ceiling[cell] = cover;
              data[b + 3] = i + 1;
            }
          }
          data[b + 1]++;
          load[i >> 8] += 1;
        } else {
          // Both channels are in program order. Until the covering move
          // finishes, earlier shallow cuts must still be visible.
          list[2 * (data[b] + data[b + 1]++)] = i;
          if (zmin + profileHeight(tool, Math.max(0, dist - pad)) > ceiling[cell] + 1e-6) continue;
          list[2 * (data[b] + data[b + 2]++) + 1] = i;
        }
      }
    }
    return upto;
  }
  for (let i = 0; i < upto;) { i = visit(null, i); yield; }
  let total = 0;
  for (let b = 0; b < data.length; b += 4) {
    data[b] = total;
    total += data[b + 1];
    data[b + 1] = 0;
  }
  const rows = Math.max(1, Math.ceil(total / 4096));
  if (rows > maxRows) throw new Error('stock_hd: cut index too large');
  tally.bytes += data.byteLength + rows * 4096 * 8 + Math.ceil(inst.count / 1024) * 65536;
  yield;
  const list = new Uint32Array(rows * 4096 * 2);
  for (let i = 0; i < upto;) { i = visit(list, i); yield; }
  // (from its covering cut on a bin has only its short list)
  for (let b = 0; b < data.length; b += 4) if (data[b + 3]) load[Math.min(load.length - 1, data[b + 3] >> 8)] -= data[b + 1] - data[b + 2];
  for (let k = 0, sum = 0; k < load.length; k++) { sum += load[k]; load[k] = sum / (nx * ny); }
  return { size, nx, ny, data, rows, list, load };
}

// base meshes: the band (outline samples, left half from the side down to the bottom and the right
// half back up, joined A to B) and the tool's lower surface at both ends
export function bandMesh(K = BAND_SAMPLES) {
  const curve = [];
  for (let k = K - 1; k >= 0; k--) curve.push([(k / (K - 1)) * HALF_PI, 1]);
  for (let k = 0; k < K; k++) curve.push([(k / (K - 1)) * HALF_PI, -1]);
  const v = [];
  for (let j = 0; j + 1 < curve.length; j++) {
    const [a0, s0] = curve[j];
    const [a1, s1] = curve[j + 1];
    v.push(a0, s0, 0, a1, s1, 0, a1, s1, 1, a0, s0, 0, a1, s1, 1, a0, s0, 1);
  }
  return new Float32Array(v);   // al side end
}
export function capMesh(rings = CAP_RINGS, segs = CAP_SEGS) {
  const v = [];
  const u = (i) => Math.sin((i / rings) * HALF_PI);
  for (const end of [0, 1]) {
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a0 = (j / segs) * 2 * Math.PI;
        const a1 = ((j + 1) / segs) * 2 * Math.PI;
        const p = [[u(i), a0], [u(i + 1), a0], [u(i + 1), a1], [u(i), a1]];
        for (const q of [0, 1, 2, 0, 2, 3]) v.push(p[q][0], p[q][1], end);
      }
    }
  }
  return new Float32Array(v);   // u (radius / R) azimuth end
}

// ------------------------------------------------------------------ GPU
const GLSL_PROFILE = `
const float HALF_PI = 1.5707963;
vec2 profilePoint(vec4 t, float al) {
  if (t.x > 2.5) { float alc = atan(t.w); return al < alc ? vec2(t.z, 0.0) : vec2(t.y, (t.y - t.z) / max(t.w, 1e-6)); }
  if (t.x > 1.5) return vec2(t.y - t.z + t.z * sin(al), t.z * (1.0 - cos(al)));
  if (t.x > 0.5) return vec2(t.y * sin(al), t.y * (1.0 - cos(al)));
  return vec2(t.y, 0.0);
}
float profileHeight(vec4 t, float r) {
  if (t.x > 3.5) { float q = t.w - (r - t.z); return r <= t.z ? 0.0 : q <= 0.0 ? t.w : sqrt(max(t.w * t.w - q * q, 0.0)); }
  if (t.x > 2.5) return r <= t.z ? 0.0 : (r - t.z) / max(t.w, 1e-6);
  if (t.x > 1.5) { float f = t.y - t.z; return r <= f ? 0.0 : t.z - sqrt(max(t.z * t.z - (r - f) * (r - f), 0.0)); }
  if (t.x > 0.5) return t.y - sqrt(max(t.y * t.y - r * r, 0.0));
  return 0.0;
}
uniform vec3 uLo; uniform vec3 uSpan;
// (what goes deeper than the map does is as deep as the map: clipped away it would leave its metal standing)
vec4 toClip(vec3 p) { vec3 q = (p - uLo) / uSpan * 2.0 - 1.0; return vec4(q.xy, max(q.z, -0.999), 1.0); }
`;
const VS_BAND = `#version 300 es
in vec3 aBase; in vec3 iA; in vec3 iB; in vec4 iTool; in float iTag;
flat out float vTag;
${GLSL_PROFILE}
void main() {
  vTag = iTag;
  vec3 d = iB - iA;
  float dxy = length(d.xy);
  if (dxy < 1e-9 || iTool.x > 3.5) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float beta = atan(abs(d.z), dxy);
  float al = max(aBase.x, beta);
  vec2 rh = profilePoint(iTool, al);
  float ta = tan(al);
  float c = ta > 1e-6 ? clamp((d.z / dxy) / ta, -1.0, 1.0) : 0.0;
  float phi = atan(d.y, d.x) + aBase.y * acos(c);
  vec3 p = mix(iA, iB, aBase.z) + vec3(rh.x * cos(phi), rh.x * sin(phi), rh.y);
  gl_Position = toClip(p);
}`;
const VS_CAP = `#version 300 es
in vec3 aBase; in vec3 iA; in vec3 iB; in vec4 iTool; in float iTag;
flat out float vTag;
${GLSL_PROFILE}
void main() {
  vTag = iTag;
  if (iTool.x > 3.5) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float r = aBase.x * iTool.y;
  vec3 p = mix(iA, iB, aBase.z) + vec3(r * cos(aBase.y), r * sin(aBase.y), profileHeight(iTool, r));
  gl_Position = toClip(p);
}`;
const FS_TAG = `#version 300 es
precision highp float;
flat in float vTag;
out vec4 oCol;
void main() { oCol = vec4(vTag / 255.0, 0.0, 0.0, 1.0); }`;

// the height map in the 3D view: a grid that follows the map, lit from the full-detail map
const VS_SHOW = `#version 300 es
in vec3 aGrid;                 // u v kind (0 top, 1 side top edge, 2 side bottom edge, 3 bottom)
uniform sampler2D uDepth; uniform sampler2D uTag; uniform mat4 uMvp; uniform vec3 uOrigin;
uniform vec3 uLo; uniform vec3 uSpan; uniform float uZ0; uniform float uZ1; uniform vec2 uCell;
out vec3 vWorld; out vec2 vUv; flat out float vKind; out float vHole;
flat out float vWallTag;       // a wall's colour: the cut at the lowest point around this one
float hV(vec2 uv) { return max(uLo.z + texture(uDepth, uv).r * uSpan.z, uZ0); }
void main() {
  vec2 uv = aGrid.xy;
  float z = uLo.z + texture(uDepth, uv).r * uSpan.z;
  vec2 c = uCell;
  // Colour a steep drop with the lowest nearby cut.
  float lowH = hV(uv);
  vWallTag = texture(uTag, uv).r;
  for (int ring = 1; ring <= 2; ring++) {
    float rr = 1.5 * float(ring);
    for (int k = 0; k < 12; k++) {
      float a = float(k) * 0.523599;
      vec2 d = vec2(cos(a), sin(a));
      vec2 q = uv + d * c * rr;
      float hq = hV(q);
      if (hq < lowH - 1e-5) { lowH = hq; vWallTag = texture(uTag, q).r; }
    }
  }
  vHole = z < uZ0 + ${SKIN.toFixed(6)} ? 1.0 : 0.0;
  z = clamp(z, uZ0, uZ1);
  if (aGrid.z > 1.5) z = uZ0;
  vKind = aGrid.z;
  vUv = uv;
  vWorld = vec3(uLo.xy + uv * uSpan.xy, z);
  gl_Position = uMvp * vec4(vWorld - uOrigin, 1.0);
}`;
const LIGHTING = `
uniform vec3 uKeyDir; uniform vec3 uFillDir; uniform vec3 uViewDir; uniform vec3 uUp;
uniform vec3 uPal[12];
// (up: how far a face looks up, 0 to 1. For the raw block: as it lies in the room, or its top would be another shade in the moment when it is drawn from another side's program)
vec3 tagRgb(float tg, float up) {
  if (tg < 0.5) return mix(vec3(0.23, 0.27, 0.33), vec3(0.27, 0.32, 0.38), up);
  if (tg > 254.5) return vec3(0.95, 0.2, 0.2);
  int i = int(mod(tg - 1.0, 12.0) + 0.5);
  return vec3(0.74, 0.79, 0.85) * 0.8 + uPal[i] * 0.2;
}
vec3 shade(vec3 n, vec3 col) {
  float key = max(dot(n, uKeyDir), 0.0) * 0.62;
  float fill = max(dot(n, uFillDir), 0.0) * 0.24;
  float amb = 0.22 + 0.14 * (0.5 + 0.5 * dot(n, uUp));
  vec3 hv = normalize(uKeyDir + uViewDir);
  float ndh = max(dot(n, hv), 0.0);
  float spec = ndh > 0.0 ? pow(ndh, 28.0) * 0.22 : 0.0;
  vec3 lit = col * (amb + key) + col * fill * vec3(0.88, 0.94, 1.04) + mix(vec3(1.0), col, 0.5) * spec;
  // half a level of noise: a slow, dark gradient (a bore's wall) would show the 8-bit steps as bands
  float dith = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  return clamp(lit + dith / 255.0, 0.0, 1.0);
}`;
const FS_SHOW = `#version 300 es
precision highp float;
uniform sampler2D uDepth; uniform sampler2D uTag; uniform vec2 uTexel; uniform vec2 uCell;
uniform vec3 uLo; uniform vec3 uSpan; uniform float uZ0; uniform bool uRed;
${LIGHTING}
uniform mat4 uMvp; uniform vec3 uOrigin;
in vec3 vWorld; in vec2 vUv; flat in float vKind; in float vHole;
flat in float vWallTag;
out vec4 oCol;
float hAt(vec2 uv) { return max(uLo.z + texture(uDepth, uv).r * uSpan.z, uZ0); }
vec2 uvOf(vec2 xy) { return (xy - uLo.xy) / uSpan.xy; }
// a wall's direction: a least-squares plane through three rings of the fine map around p (8, 16
// and 24 map pixels out), the same whichever way the wall faces, so it turns smoothly round a curve
vec2 ringSlope(vec2 uv) {
  float h0 = hAt(uv);
  vec2 g = vec2(0.0);
  for (int ring = 1; ring <= 3; ring++) {
    float rr = 8.0 * float(ring);
    for (int k = 0; k < 24; k++) {
      float a = float(k) * 0.261799;
      vec2 d = vec2(cos(a), sin(a));
      g += (hAt(uv + d * uTexel * rr) - h0) * d / (rr * length(d * uTexel * uSpan.xy));
    }
  }
  return g / 36.0;
}
void main() {
  vec3 n;
  vec3 col;
  if (vKind > 0.5) {
    // the stock's sides and bottom: square to the block
    if (vKind > 2.5) n = vec3(0.0, 0.0, -1.0);
    else if (vUv.x < 2.0 * uTexel.x) n = vec3(-1.0, 0.0, 0.0);
    else if (vUv.x > 1.0 - 2.0 * uTexel.x) n = vec3(1.0, 0.0, 0.0);
    else if (vUv.y < 2.0 * uTexel.y) n = vec3(0.0, -1.0, 0.0);
    else n = vec3(0.0, 1.0, 0.0);
    col = tagRgb(0.0, 0.0);
    gl_FragDepth = gl_FragCoord.z;
  } else {
    if (vHole > 0.5) discard;
    vec2 uv = vUv;
    vec3 P = vWorld;
    float cellW = length(uCell * uSpan.xy);
    float off = vWorld.z - hAt(vUv);
    bool onWall = false;
    if (abs(off) > 0.2 * cellW) {
      // the mesh spans a drop here (a wall between its points): follow the view ray through the fine
      // map, two display cells either side, to where it really meets the stock
      vec3 R = -normalize(uViewDir);
      if (R.z > 0.0) R = -R;
      float hxy = max(length(R.xy), 0.05);
      float L = min(2.0 * cellW / hxy, 6.0 * cellW + 2.0 * abs(off));
      vec3 a = vWorld - R * L;
      int N = 48;
      vec3 prev = a;
      bool hit = prev.z <= hAt(uvOf(prev.xy));
      vec3 b = a;
      if (!hit) {
        for (int i = 1; i <= 48; i++) {
          vec3 p = a + R * (2.0 * L * float(i) / float(N));
          if (p.z <= hAt(uvOf(p.xy))) { b = p; hit = true; break; }
          prev = p;
        }
        if (!hit) discard;
        // refine between the last point in the air and the first in the stock
        for (int k = 0; k < 8; k++) {
          vec3 m = 0.5 * (prev + b);
          if (m.z <= hAt(uvOf(m.xy))) b = m; else prev = m;
        }
        P = b;
        // came in through a wall (the map was well below the ray just before) or onto a top
        onWall = hAt(uvOf(prev.xy)) < P.z - 0.5 * cellW;
      } else {
        P = a;
      }
      uv = uvOf(P.xy);
      vec4 cp = uMvp * vec4(P - uOrigin, 1.0);
      gl_FragDepth = clamp(cp.z / cp.w * 0.5 + 0.5, 0.0, 1.0);
    } else {
      gl_FragDepth = gl_FragCoord.z;
    }
    vec2 e = uTexel;
    float tg = texture(uTag, uv).r * 255.0;
    if (onWall) {
      vec2 g = ringSlope(uv);
      vec2 dn = length(g) > 1e-6 ? -normalize(g) : vec2(1.0, 0.0);
      n = normalize(vec3(dn, 0.0));
      // its colour is the cut's at its foot
      for (int k = 1; k <= 4 && tg < 0.5; k++) tg = texture(uTag, uv + dn * e * float(k) * 1.5).r * 255.0;
      if (tg < 0.5) tg = vWallTag * 255.0;
    } else {
      float h00 = hAt(uv + vec2(-e.x, -e.y)), h10 = hAt(uv + vec2(0.0, -e.y)), h20 = hAt(uv + vec2(e.x, -e.y));
      float h01 = hAt(uv + vec2(-e.x, 0.0)), h21 = hAt(uv + vec2(e.x, 0.0));
      float h02 = hAt(uv + vec2(-e.x, e.y)), h12 = hAt(uv + vec2(0.0, e.y)), h22 = hAt(uv + vec2(e.x, e.y));
      vec2 st = e * uSpan.xy;
      float gx = ((h20 + 2.0 * h21 + h22) - (h00 + 2.0 * h01 + h02)) / (8.0 * st.x);
      float gy = ((h02 + 2.0 * h12 + h22) - (h00 + 2.0 * h10 + h20)) / (8.0 * st.y);
      n = normalize(vec3(-gx, -gy, 1.0));
    }
    // (red is only for what the exact picture would have in red, too)
    col = tg > 254.5 && !uRed ? vec3(0.68, 0.73, 0.78) : tagRgb(tg, 1.0);
  }
  oCol = vec4(shade(n, col), 1.0);
}`;

// how deep a piece reaches over a point: the picture and the map of heights both ask this
const REACH_MATH = `
float profH(vec4 t, float r) {        // t = (shape, R, p1, p2)
  if (t.x > 3.5) { float q = t.w - (r - t.z); return r <= t.z ? 0.0 : q <= 0.0 ? t.w : sqrt(max(t.w * t.w - q * q, 0.0)); }
  if (t.x > 2.5) return r <= t.z ? 0.0 : (r - t.z) / max(t.w, 1e-6);
  if (t.x > 1.5) { float f = t.y - t.z; return r <= f ? 0.0 : t.z - sqrt(max(t.z * t.z - (r - f) * (r - f), 0.0)); }
  if (t.x > 0.5) return t.y - sqrt(max(t.y * t.y - r * r, 0.0));
  return 0.0;
}
float profSlope(vec4 t, float r) {
  if (t.x > 3.5) { float q = t.w - (r - t.z); return r <= t.z || q <= 0.0 ? 0.0 : q / sqrt(max(t.w * t.w - q * q, 1e-10)); }
  if (t.x > 2.5) return r <= t.z ? 0.0 : 1.0 / max(t.w, 1e-6);
  if (t.x > 1.5) { float f = t.y - t.z; if (r <= f) return 0.0; float u = r - f; return u / sqrt(max(t.z * t.z - u * u, 1e-10)); }
  if (t.x > 0.5) return r / sqrt(max(t.y * t.y - r * r, 1e-10));
  return 0.0;
}
// Nearest point on a level line or short arc. No angular interpolation or
// trigonometry is needed, including for arcs crossing the +/- pi seam.
float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
vec2 nearestOn(vec2 a, vec2 b, vec3 arc, vec2 p) {
  vec2 d = b - a;
  if (arc.z <= 0.0) return a + d * clamp(dot(p - a, d) / max(dot(d,d), 1e-20), 0.0, 1.0);
  vec2 w = p - arc.xy, u = a - arc.xy, v = b - arc.xy;
  float dir = sign(cross2(u, v));
  if (dir != 0.0 && cross2(u, w) * dir >= 0.0 && cross2(w, v) * dir >= 0.0 && dot(w,w) > 0.0)
    return arc.xy + arc.z * normalize(w);
  return dot(p - 0.5 * (a + b), d) > 0.0 ? b : a;
}
// the lowest point of a piece (tool from a to b) over q: its z (1e9 outside its reach), the radius
// there and the point of its axis it is cut from
float pieceZ(vec3 a, vec3 b, vec4 t, vec2 q, out float rq, out vec2 axisQ, out float tsOut) {
  vec3 d = b - a;
  float L2 = dot(d.xy, d.xy);
  float R = t.y;
  vec2 w = q - a.xy;
  float tl = 0.0, dd2;
  if (L2 > 1e-14) { tl = dot(w, d.xy) / L2; vec2 pp = w - tl * d.xy; dd2 = dot(pp, pp); }
  else dd2 = dot(w, w);
  if (dd2 > R * R) return 1e9;
  float tLo, tHi;
  float L = sqrt(L2);
  if (L2 > 1e-14) {
    float hc = sqrt(R * R - dd2) / L;
    tLo = max(0.0, tl - hc); tHi = min(1.0, tl + hc);
    if (tLo > tHi) return 1e9;
  } else { tLo = 0.0; tHi = 1.0; }
  float ts;
  if (t.x < 0.5 || L2 <= 1e-14) {
    ts = d.z >= 0.0 ? tLo : tHi;             // a flat bottom (or a plunge): the lower end
  } else if (t.x < 1.5) {
    // a ball: where its sphere's lowest point over q is (closed form), held inside its reach
    float A = max(R * R - dd2, 0.0);
    float u = -d.z * sqrt(A) / (L * sqrt(L2 + d.z * d.z));
    ts = clamp(tl + u, tLo, tHi);
  } else {
    // bull nose, V: golden-section search (the height along the move is convex)
    float lo = tLo, hi = tHi;
    for (int k = 0; k < 16; k++) {
      float m1 = lo + (hi - lo) * 0.381966, m2 = lo + (hi - lo) * 0.618034;
      vec2 p1 = a.xy + d.xy * m1 - q, p2 = a.xy + d.xy * m2 - q;
      float z1 = a.z + d.z * m1 + profH(t, length(p1));
      float z2 = a.z + d.z * m2 + profH(t, length(p2));
      if (z1 < z2) hi = m2; else lo = m1;
    }
    ts = 0.5 * (lo + hi);
  }
  axisQ = a.xy + d.xy * ts;
  tsOut = ts;
  rq = min(length(q - axisQ), R);
  return a.z + d.z * ts + profH(t, rq);
}

// the same along a true arc (a chord of a G2/G3 in XY): centre arc.xy, radius arc.z, from a to b the
// short way round, the height changing evenly with the angle (a helix when it changes)
float arcZ(vec3 a, vec3 b, vec4 t, vec3 arc, vec2 q, out float rq, out vec2 axisQ, out float tsOut) {
  const float PI = 3.14159265;
  vec2 C = arc.xy;
  float rho = arc.z, R = t.y;
  float th0 = atan(a.y - C.y, a.x - C.x);
  float dlt = atan(b.y - C.y, b.x - C.x) - th0;
  if (dlt > PI) dlt -= 2.0 * PI;
  if (dlt < -PI) dlt += 2.0 * PI;
  if (abs(dlt) < 1e-7) return pieceZ(a, b, t, q, rq, axisQ, tsOut);
  vec2 w = q - C;
  float rq0 = length(w);
  float s = rq0 > 0.0 ? atan(w.y, w.x) - th0 : 0.0;
  if (s > PI) s -= 2.0 * PI;
  if (s < -PI) s += 2.0 * PI;
  // the tool reaches q where the angle is within h of q's: |dlt u - s| <= h
  // Half-angle form avoids acos near 1 at the inner and outer rims.
  float gap = abs(rq0 - rho);
  if (gap > R) return 1e9;
  float sin2 = (R - gap) * (R + gap) / max(4.0 * rq0 * rho, 1e-20);
  float h = sin2 >= 1.0 ? PI : 2.0 * atan(sqrt(sin2), sqrt(max(0.0, 1.0 - sin2)));
  float uA = (s - h) / dlt, uB = (s + h) / dlt;
  float uLo = max(0.0, min(uA, uB)), uHi = min(1.0, max(uA, uB));
  // Keep endpoint disks closed even when atan rounds the interval
  // just past an end. Otherwise a grazing ray can stop short of a wall.
  if (distance(q, a.xy) <= R) { uLo = 0.0; uHi = max(0.0, uHi); }
  if (distance(q, b.xy) <= R) { uHi = 1.0; uLo = min(1.0, uLo); }
  if (uLo > uHi) return 1e9;
  float dz = b.z - a.z;
  float us;
  if (t.x < 0.5) us = dz > 1e-9 ? uLo : (dz < -1e-9 ? uHi : clamp(s / dlt, uLo, uHi));
  else if (abs(dz) < 1e-9) us = clamp(s / dlt, uLo, uHi);      // level: where it passes closest
  else {
    float lo = uLo, hi = uHi;
    for (int k = 0; k < 16; k++) {
      float m1 = lo + (hi - lo) * 0.381966, m2 = lo + (hi - lo) * 0.618034;
      float a1 = th0 + dlt * m1, a2 = th0 + dlt * m2;
      float z1 = a.z + dz * m1 + profH(t, length(C + rho * vec2(cos(a1), sin(a1)) - q));
      float z2 = a.z + dz * m2 + profH(t, length(C + rho * vec2(cos(a2), sin(a2)) - q));
      if (z1 < z2) hi = m2; else lo = m1;
    }
    us = 0.5 * (lo + hi);
  }
  float th = th0 + dlt * us;
  axisQ = C + rho * vec2(cos(th), sin(th));
  tsOut = us;
  rq = min(length(q - axisQ), R);
  return a.z + dz * us + profH(t, rq);
}
`;
const CUT_MATH = `${REACH_MATH}
// an arc reaches us as short chords; its walls and floors are lit as the arc: the light direction turns
// along a chord from half way with the chord before to half way with the next (bends under 20 deg;
// real corners stay sharp)
vec4 pieceTexel(int i, int k) { return texelFetch(uPieces, ivec2((i % 1024) * 4 + k, i / 1024), 0); }
float smoothTurn(int i, float ts) {
  if (i < 0) return 0.0;
  if (pieceTexel(i, 3).z > 0.0) return 0.0;        // a true arc is lit as itself
  vec4 a = pieceTexel(i, 0), b = pieceTexel(i, 1);
  vec2 d = b.xy - a.xy;
  if (dot(d, d) < 1e-12) return 0.0;
  float turnIn = 0.0, turnOut = 0.0;
  if (i > 0) {
    vec4 pa = pieceTexel(i - 1, 0), pb = pieceTexel(i - 1, 1);
    vec2 dp = pb.xy - pa.xy;
    if (distance(pb.xyz, a.xyz) < 1e-5 && pa.w == a.w && pb.w == b.w && dot(dp, dp) > 1e-12) {
      float th = atan(dp.x * d.y - dp.y * d.x, dot(dp, d));
      if (abs(th) < 0.35) turnIn = th;
    }
  }
  if (i + 1 < uUpto) {
    vec4 na = pieceTexel(i + 1, 0), nb = pieceTexel(i + 1, 1);
    vec2 dn = nb.xy - na.xy;
    if (distance(na.xyz, b.xyz) < 1e-5 && na.w == a.w && nb.w == b.w && dot(dn, dn) > 1e-12) {
      float th = atan(d.x * dn.y - d.y * dn.x, dot(d, dn));
      if (abs(th) < 0.35) turnOut = th;
    }
  }
  return mix(-0.5 * turnIn, 0.5 * turnOut, clamp(ts, 0.0, 1.0));
}
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
`;

// The head of a T-slot, key seat or dovetail cutter: under the neck it is wider, and it cuts between two heights only, so that the metal over it stays. m.tool is
// (0, the neck's radius, the head's at its end, how high the head is), m.top its radius up there. The neck, and what is right under it, is cut like by any cutter with a flat end.
const HEAD_MATH = `
float headSlope(Move m) { return (m.top - m.tool.z) / m.tool.w; }
// (drawn SKIN deeper at its end, its upper end is where it is; one at rapid a hair thinner: it must not seem to touch)
float headHigh(Move m) { return m.tool.w + under(m.tag).z; }
float headWide(Move m, float up) { return m.tool.z - (m.tag > 254.5 ? 1e-5 : 0.0) + headSlope(m) * (up - under(m.tag).z); }
// how far inside of what it sweeps p is, below 0: outside; at: where the head is then
float headOver(Move m, vec3 p, out vec3 at) {
  float low = min(m.a.z, m.b.z), top = max(m.a.z, m.b.z), high = headHigh(m), dz = m.b.z - m.a.z;
  if (p.z < low || p.z > top + high) return -1.0;
  vec2 d = m.b.xy - m.a.xy;
  if (dot(d, d) < 1e-14) at = vec3(m.a.xy, clamp(p.z, low, top));
  else if (dz == 0.0) at = vec3(nearest(m, p.xy), low);
  else {
    // on a slope: the part of the way where its height fits, and the nearest place there
    float t0 = (p.z - m.a.z) / dz, t1 = t0 - high / dz, lo = max(0.0, min(t0, t1)), hi = min(1.0, max(t0, t1));
    if (lo > hi) return -1.0;
    vec2 c = m.arc.z > 0.0 ? m.arc.xy : m.a.xy, w = p.xy - c, u = m.a.xy - c, v = m.b.xy - c;
    float turn = m.arc.z > 0.0 ? atan(cross2(u, v), dot(u, v)) : 0.0, len = turn != 0.0 ? m.arc.z * abs(turn) : length(d);
    float off = turn != 0.0 ? length(w) - m.arc.z : cross2(w, d) / len, t = turn != 0.0 ? atan(cross2(u, w), dot(u, w)) / turn : dot(w, d) / (len * len);
    float near = clamp(t, lo, hi), r = headWide(m, p.z - m.a.z - dz * near), away = turn != 0.0 ? 2.0 * sqrt(m.arc.z * length(w)) * abs(sin(0.5 * turn * (near - t))) : len * (near - t);
    float in1 = r - length(vec2(off, away));
    if (in1 < 0.0) return in1;
    // (not at the nearest but in the middle of all those that reach p: from there a ray gets on)
    float more = max(r * r - off * off, 0.0), reach = turn != 0.0 ? 2.0 * asin(sqrt(min(more / max(4.0 * m.arc.z * length(w), 1e-12), 1.0))) / abs(turn) : sqrt(more) / len;
    float s = 0.5 * (max(lo, t - reach) + min(hi, t + reach)), c1 = cos(turn * s), s1 = sin(turn * s);
    at = vec3(turn != 0.0 ? c + vec2(c1 * u.x - s1 * u.y, s1 * u.x + c1 * u.y) : m.a.xy + d * s, m.a.z + dz * s);
    return in1;
  }
  return headWide(m, p.z - at.z) - distance(p.xy, at.xy);
}`;
const HEAD_EXIT = `
// how far from inside a round that grows by g along the way: |w + s d| = r + g s
float roundExit(vec2 w, vec2 d, float r, float g) {
  float a = dot(d, d) - g * g, b = dot(w, d) - r * g, c = min(dot(w, w) - r * r, 0.0), q = b * b - a * c;
  if (q < 0.0) return 1e20;
  q = sqrt(q);
  return b > 0.0 ? -c / (b + q) : a > 1e-18 ? (q - b) / a : 1e20;
}
float headExit(Move m, vec3 at, vec3 p, vec3 d, float limit, out vec3 normal) {
  float g = headSlope(m), low = at.z, high = at.z + headHigh(m), top = max(m.a.z, m.b.z), r = headWide(m, p.z - at.z);
  vec2 way = m.b.xy - m.a.xy, w = p.xy - at.xy;
  bool down = dot(way, way) < 1e-14, level = m.a.z == m.b.z;
  if (down && !level) {
    // straight down: a round as wide as its end all the way, and the head on top of it
    low = min(m.a.z, m.b.z);
    high = top + headHigh(m);
    if (g != 0.0 && (d.z > 0.0 ? p.z < top : p.z <= top)) { high = top; g = 0.0; }
    else if (g != 0.0) low = top;
  }
  float g1 = g * d.z, side = roundExit(w, d.xy, r, g1);
  if (level && !down) {
    if (m.arc.z <= 0.0) {
      float len = length(way), s, v, off, rate;
      way /= len; w = p.xy - m.a.xy;
      s = dot(w, way); v = dot(d.xy, way); off = cross2(way, w); rate = cross2(way, d.xy);
      if (s >= 0.0 && s <= len) side = max(side, min(min(halfPlaneExit(s, v), halfPlaneExit(len - s, -v)), min(halfPlaneExit(r + off, rate + g1), halfPlaneExit(r - off, g1 - rate))));
    } else {
      vec2 u = m.a.xy - m.arc.xy, v = m.b.xy - m.arc.xy;
      w = p.xy - m.arc.xy;
      float dir = sign(cross2(u, v)), left = dir * cross2(u, w), right = dir * cross2(w, v);
      if (dir != 0.0 && left >= 0.0 && right >= 0.0) {
        float end = min(min(halfPlaneExit(left, dir * cross2(u, d.xy)), halfPlaneExit(right, dir * cross2(d.xy, v))), roundExit(w, d.xy, m.arc.z + r, g1));
        // and into the island inside
        float in1 = m.arc.z - r, a = dot(d.xy, d.xy) - g1 * g1, b = dot(w, d.xy) + in1 * g1, c = max(dot(w, w) - in1 * in1, 0.0), q = b * b - a * c;
        if (in1 > 0.0 && q > 0.0 && sqrt(q) > b) end = min(end, c / (sqrt(q) - b));
        side = max(side, end);
      }
    }
  }
  float flat1 = d.z < 0.0 ? max(p.z - low, 0.0) / -d.z : d.z > 0.0 ? max(high - p.z, 0.0) / d.z : 1e20;
  if (flat1 < side) normal = vec3(0.0, 0.0, -sign(d.z));
  else {
    vec2 q = p.xy + min(side, limit) * d.xy, c = (level && !down ? nearest(m, q) : at.xy) - q;
    normal = normalize(vec3(c / max(length(c), 1e-10), g));
  }
  return min(limit, min(side, flat1));
}`;

// The intersection of the camera ray with the stock box is the whole search
// interval. Advance only through material known to have been removed. A cut
// that exits into another cut continues there, even across bin boundaries.
const VS_TRACE = `#version 300 es
in vec2 aP;
uniform mat4 uMvp;
out vec4 vNear, vFar;
void main() {
  mat4 inv = inverse(uMvp);
  vNear = inv * vec4(aP, -1.0, 1.0);
  vFar = inv * vec4(aP, 1.0, 1.0);
  // Keep the ray origin close to the part under high magnification.
  // Interpolating from a distant clipping plane loses several microns.
  if (uMvp[3][3] == 1.0) {
    vNear = inv * vec4(aP, 0.0, 1.0);
    vFar = vec4(normalize(inv[2].xyz),0.0);
  }
  gl_Position = vec4(aP, 0.0, 1.0);
}`;
const FS_TRACE = `#version 300 es
precision highp float;
precision highp int;
in vec4 vNear, vFar;
uniform vec3 uLo, uSpan, uOrigin;
uniform float uZ0, uZ1;
uniform mat4 uMvp;
uniform highp sampler2D uPieces;
uniform highp sampler2D uFinish;
uniform bool uShowFinish;
uniform float uPixel;
uniform highp usampler2D uBins, uList;
uniform float uBinSize;
uniform int uUpto;
uniform bool uPartOn;
uniform vec4 uPartA, uPartB, uPartC;
uniform vec3 uPartArc;
// the cuts of the sides before this one, for a part that was turned: a point p here is at uTurn[k] * p + uShift[k] in the k-th of them. All of their pieces stand
// in one texture, and so do their bins: uAt2[k] is (its first row of bins, how many across, how many up, 0)
uniform vec4 uTone;
uniform int uBefore; uniform mat3 uTurn[${MOST_BEFORE}]; uniform vec3 uShift[${MOST_BEFORE}]; uniform vec2 uLo2[${MOST_BEFORE}]; uniform float uBinSize2[${MOST_BEFORE}]; uniform ivec4 uAt2[${MOST_BEFORE}];
uniform highp sampler2D uPieces2; uniform highp usampler2D uBins2, uList2;
layout(location=0) out vec4 oCol;
#ifdef FLUTE_MODE
#ifdef FLOAT_PEAKS
uniform bool uPackPeaks;
#else
layout(location=1) out vec4 oSlope;
#endif
vec3 visibleSlope;
#endif
uniform int uRays;
${LIGHTING}
${CUT_MATH}

#ifdef HEADS
struct Move { vec3 a; vec3 b; vec4 tool; vec3 arc; float tag; float top; };
#define TOP(x) , x
#else
struct Move { vec3 a; vec3 b; vec4 tool; vec3 arc; float tag; };
#define TOP(x)
#endif
vec3 under(float tag) { return vec3(0.0, 0.0, tag > 254.5 ? 0.0 : ${SKIN.toFixed(6)}); }          // (SKIN)
Move moveAt(int i) {
  if (i == uUpto) { vec3 skin = under(uPartC.z); return Move(uPartA.xyz - skin, uPartB.xyz - skin, vec4(uPartA.w, uPartB.w, uPartC.xy), uPartArc, uPartC.z TOP(uPartC.w)); }
  vec4 a = pieceTexel(i, 0), b = pieceTexel(i, 1), c = pieceTexel(i, 2), e = pieceTexel(i, 3);
  vec3 skin = under(c.z);
  return Move(a.xyz - skin, b.xyz - skin, vec4(a.w, b.w, c.xy), e.xyz, c.z TOP(e.w));
}
/** the i-th cut of this side, or of those before it */
Move moveOf(bool own, int i) {
#ifdef BEFORE
  if (!own) {
    ivec2 o = ivec2((i % 1024) * 4, i / 1024);
    vec4 a = texelFetch(uPieces2, o, 0), b = texelFetch(uPieces2, o + ivec2(1, 0), 0), c = texelFetch(uPieces2, o + ivec2(2, 0), 0), e = texelFetch(uPieces2, o + ivec2(3, 0), 0);
    vec3 skin = under(c.z);
    return Move(a.xyz - skin, b.xyz - skin, vec4(a.w, b.w, c.xy), e.xyz, c.z TOP(e.w));
  }
#endif
  return moveAt(i);
}
#ifdef FLUTE_MODE
${FLUTE_SWEEP}
uniform int uRefine;
uniform float uRelief;                 // how much more than true the slopes of a wall's marks are lit
#endif
vec2 nearest(Move m, vec2 p) { return nearestOn(m.a.xy, m.b.xy, m.arc, p); }
float heightAt(Move m, vec2 p, out vec2 axis, out float r, out float t) {
  if (m.a.z == m.b.z || all(equal(m.a.xy, m.b.xy))) {
    axis = nearest(m, p);
    r = distance(p, axis);
    t = distance(axis, m.a.xy) / max(distance(m.b.xy, m.a.xy), 1e-10);
    return r <= m.tool.y ? min(m.a.z, m.b.z) + profH(m.tool, r) : 1e9;
  }
  if (m.arc.z > 0.0) {
    if (distance(p, nearest(m, p)) > m.tool.y) return 1e9;
    return arcZ(m.a, m.b, m.tool, m.arc, p, r, axis, t);
  }
  return pieceZ(m.a, m.b, m.tool, p, r, axis, t);
}

#ifdef HEADS
${HEAD_MATH}
vec3 headAt;                 // where the head is that covering() found: over it there may be metal
bool inHead;                 // (it found no cut that is open to the top)
void tryHead(Move m, int i, vec3 p, inout float best, inout int found) {
  // (no early return in here: inside a loop some drivers get that wrong)
  vec3 at = vec3(0.0);
  float in1 = m.top > 0.0 ? headOver(m, p, at) : -1.0;
  if (in1 >= 0.0) {
    // the one that p is deepest in. One at rapid only where no other has cut: it must not turn that red
    if (m.tag > 254.5) in1 -= 100.0;
    if (in1 > best) { best = in1; found = i; headAt = at; }
  }
}
#endif

// At this point in the air, pick the deepest covering cut. On a tie keep
// the first tool (a rapid retracing the floor must not turn it red).
// k0: -1 among the cuts of this side; else among those of the k0-th side before it, which are all done, with p in its coordinates.
// One search for both: as two of them the driver needs more than twice as long to build all this.
int covering(int k0, vec3 p, out vec2 axis) {
#ifdef BEFORE
  bool own = k0 < 0;
  int s = max(k0, 0);
  ivec2 bin = own ? clamp(ivec2((p.xy - uLo.xy) / uBinSize), ivec2(0), textureSize(uBins, 0) - 1)
                  : clamp(ivec2(floor((p.xy - uLo2[s]) / uBinSize2[s])), ivec2(0), uAt2[s].yz - 1) + ivec2(0, uAt2[s].x);
  ivec4 range = own ? ivec4(texelFetch(uBins, bin, 0)) : ivec4(texelFetch(uBins2, bin, 0));
#else
  const bool own = true;
  ivec2 bin = clamp(ivec2((p.xy - uLo.xy) / uBinSize), ivec2(0), textureSize(uBins, 0) - 1);
  ivec4 range = ivec4(texelFetch(uBins, bin, 0));
#endif
  bool reduced = !own || uUpto >= range.w;
#ifdef FLUTE_MODE
  // A nominal covering pass can still leave cusps from earlier passes.
  reduced = !own;
#endif
  float best = p.z, bestGap = -1.0, tag = -1.0;
  int winner = -1;
#ifdef HEADS
  float deepest = -1e9;
  int head = -1;
#endif
  int count = reduced ? range.z : range.y;
  for (int k = 0; k < count; ++k) {
    int j = range.x + k;
#ifdef BEFORE
    uvec2 ids = own ? texelFetch(uList, ivec2(j % 4096, j / 4096), 0).rg : texelFetch(uList2, ivec2(j % 4096, j / 4096), 0).rg;
#else
    uvec2 ids = texelFetch(uList, ivec2(j % 4096, j / 4096), 0).rg;
#endif
    int i = int(reduced ? ids.y : ids.x);
    // The unfinished piece is indexed by its full footprint. moveAt()
    // substitutes the shortened sweep only in bins that can see it.
    if (own && (i > uUpto || (i == uUpto && !uPartOn))) break;
    Move m = moveOf(own, i);
    float bottom = min(m.a.z, m.b.z);
    bool same = !own || m.tag == tag;
    if (bottom > best || (bottom == best && !same)) continue;
#ifdef HEADS
    if (winner < 0) tryHead(m, i, p, deepest, head);
#endif
    vec2 ax; float r, t;
    float z = heightAt(m, p.xy, ax, r, t);
    // Among equal floors of the same tool prefer the widest crossing.
    // This avoids tiptoeing along overlapping caps at grazing angles.
    if (z < best || (z == best && same && m.tool.y - r > bestGap)) {
#ifdef FLUTE_MODE
      vec4 cut = own ? fluteAt(i) : vec4(0.0);
      vec3 unused;
      if (cut.y != 0.0 && m.tool.x < 2.5 && !removed(m,cut,p,false,unused)) continue;
#endif
      best = z; winner = i; axis = ax; tag = m.tag; bestGap = m.tool.y - r;
    }
  }
#ifdef HEADS
  inHead = winner < 0 && head >= 0;
  if (inHead) winner = head;
#endif
  return winner;
}

// Positive exit distance from a disk containing the start. The direction
// is in world units per unit ray length (no division on a vertical ray).
float diskExit(vec2 w, vec2 d, float r) {
  float a = dot(d,d), b = dot(w,d);
  if (a < 1e-18) return 1e20;
  return (sqrt(max(b*b + a*(r*r - dot(w,w)), 0.0)) - b) / a;
}
float halfPlaneExit(float inside, float rate) {
  return rate < 0.0 ? max(inside, 0.0) / -rate : 1e20;
}
// Also skip the straight strip or annular sector between the two caps.
// Stopping at the *first* inner-circle crossing preserves narrow islands.
float wallExit(Move m, vec2 axis, vec2 p, vec2 d) {
  float r = m.tool.y;
  float cap = diskExit(p - axis, d, r);
  vec2 delta = m.b.xy - m.a.xy;
  if (dot(delta,delta) < 1e-18) return cap;
  if (m.arc.z <= 0.0) {
    vec2 u = normalize(delta), w = p - m.a.xy;
    float s = dot(w,u), v = dot(d,u), len = length(delta);
    if (s < 0.0 || s > len) return cap;
    float side = cross2(u,w), rate = cross2(u,d);
    float end = min(halfPlaneExit(s,v), halfPlaneExit(len-s,-v));
    return max(cap, min(end, min(halfPlaneExit(r+side,rate), halfPlaneExit(r-side,-rate))));
  }
  vec2 w = p - m.arc.xy, u = m.a.xy - m.arc.xy, v = m.b.xy - m.arc.xy;
  float dir = sign(cross2(u,v));
  float left = dir * cross2(u,w), right = dir * cross2(w,v);
  if (dir == 0.0 || left < 0.0 || right < 0.0) return cap;
  float end = min(halfPlaneExit(left, dir*cross2(u,d)), halfPlaneExit(right, dir*cross2(d,v)));
  float outer = diskExit(w,d,m.arc.z+r);
  float inner = m.arc.z-r, b = dot(w,d), a = dot(d,d);
  float disc = a*inner*inner - cross2(w,d)*cross2(w,d);
  if (inner > 0.0 && b < 0.0 && disc > 0.0) end = min(end, (-b-sqrt(disc))/a);
  return max(cap, min(outer,end));
}

float exitCut(Move m, vec2 axis, vec3 p, vec3 d, float limit, out vec3 normal, out float t) {
  float bottom = min(m.a.z, m.b.z);
  float floorDist = halfPlaneExit(p.z - bottom, d.z);
  bool level = m.a.z == m.b.z || all(equal(m.a.xy, m.b.xy));
  float side = limit;
  if (level || m.arc.z > 0.0) side = wallExit(m, level ? axis : nearest(m, p.xy), p.xy, d.xy);
  float hi = min(limit, min(side, floorDist));
  float lo = 0.0;
  vec2 ax; float r;
  vec3 q;
  // Flat level cuts have a closed-form exit. For a rounded profile on
  // an arc use one convex tool position, so a ray cannot skip a ridge.
  bool fixedAxis = level && m.arc.z > 0.0 && m.tool.x > 0.5;
  if (fixedAxis) hi = min(hi, diskExit(p.xy-axis, d.xy, m.tool.y));
  if (!level || m.tool.x > 0.5) {
    q = p + hi*d;
    float z = fixedAxis ? bottom + profH(m.tool, min(distance(q.xy,axis),m.tool.y)) : heightAt(m,q.xy,ax,r,t);
    // The side of a corner rounding cutter is hollow: a ray can leave it through the round it makes and be in the air again
    // behind that, so its end says nothing. Step along until the first place in the metal.
    bool march = m.tool.x > 3.5;
    if (march || q.z < z) {
      float all = hi;
      // Refine only the selected move, never the whole bin.
      for (int k = march ? 0 : 32; k < 50; ++k) {
        if (march && k > 31) { lo = hi = all; break; }
        float mid = march ? all * (float(k) + 1.0) / 32.0 : (lo + hi) * 0.5;
        q = p + mid*d;
        z = fixedAxis ? bottom + profH(m.tool, min(distance(q.xy,axis),m.tool.y)) : heightAt(m,q.xy,ax,r,t);
        if (q.z > z) lo = mid; else { hi = mid; march = false; k = max(k, 31); }
      }
    } else {
      lo = hi;
    }
  }
  // Evaluate on the inside of the bracket. Outside the cutter the
  // minimizer (and therefore the wall normal) is undefined.
  q = p + hi*d;
  // At the outside of the swept footprint the wall normal is radial
  // even on a helix. The ramp minimizer can be on another end cap.
  vec2 closest = nearest(m, q.xy);
  // (a side's program that was turned, and an arc's middle, put it some millionths inside)
  bool atRim = distance(q.xy, closest) >= m.tool.y - 2e-5;
  vec2 radial;
  if (level) {
    ax = closest;
    r = min(distance(ax, q.xy), m.tool.y);
    t = distance(ax, m.a.xy) / max(distance(m.b.xy, m.a.xy), 1e-10);
    radial = q.xy - ax;
  } else {
    vec2 inside = p.xy + lo*d.xy;
    heightAt(m, inside, ax, r, t);
    radial = inside - ax;
  }
  vec2 unit = radial / max(length(radial), 1e-10);
  float slope = profSlope(m.tool, r);
  // On a flat ramp the cutting edge itself sweeps the sloping floor.
  // Differentiate |q - axis(t)| = R for the gradient along the move.
  if (!level && t > 0.0 && t < 1.0 && (m.tool.x < 0.5 || r >= m.tool.y - 2e-6)) {
    vec2 tangent = m.b.xy - m.a.xy;
    if (m.arc.z > 0.0) {
      vec2 u = m.a.xy - m.arc.xy, v = m.b.xy - m.arc.xy;
      tangent = vec2(m.arc.y - ax.y, ax.x - m.arc.x) * atan(cross2(u,v),dot(u,v));
    }
    slope = max(slope, abs(m.b.z-m.a.z) / max(abs(dot(unit,tangent)), 1e-10));
  }
  float surface = (level ? bottom : mix(m.a.z, m.b.z, t)) + profH(m.tool, r);
  // (a micron over the floor is the floor: the same one of another tool, or of a side that was turned, lies that far off by the last digits, and a ray that comes out there between the two gave dark specks)
  bool wall = atRim && q.z > surface + 4e-5;
  normal = wall ? vec3(normalize(closest-q.xy), 0.0) : normalize(vec3(-unit*slope, 1.0));
  return hi;
}

#ifdef HEADS
${HEAD_EXIT}
#endif

// Model the phase of the edge contacting this spot. On a flat face the
// leading rim crosses it before the tool centre passes abreast. On a wall
// the helix delays contact up the shank. The workpiece and depth stay HD:
// microscopic scallops affect the light, never the nominal dimensions.
vec3 finishShade(int i, vec3 p, vec3 n, vec3 albedo, float pixel) {
  vec4 cut = texelFetch(uFinish, ivec2(i % 1024, i / 1024), 0);
  if (cut.y == 0.0) return shade(n, albedo);
  Move m = moveAt(i);
  float radius = m.tool.y;
  vec3 delta = m.b - m.a;
  vec2 q = p.xy - m.a.xy;
  float len = length(delta.xy);
  float along, theta;
  vec3 tangent;
  bool wall = abs(n.z) < 0.001;
  if (len < 1e-7) {
    if (!wall || abs(delta.z) < 1e-7) return shade(n, albedo);
    along = (p.z - m.a.z) * sign(delta.z);
    tangent = vec3(0.0, 0.0, sign(delta.z));
    theta = atan(q.y, q.x);
  } else {
    vec2 dir = delta.xy / len;
    along = dot(q, dir);
    float across = cross2(dir, q);
    float faceR = m.tool.x < 0.5 ? radius : (m.tool.x == 2.0 ? radius - m.tool.z : 0.0);
    bool face = n.z > 0.999 && faceR > 0.0;
    float lead = face ? sqrt(max(0.0, faceR*faceR - across*across)) : 0.0;
    if (m.arc.z > 0.0) {
      vec2 a = m.a.xy - m.arc.xy, b = m.b.xy - m.arc.xy, w = p.xy - m.arc.xy;
      float rho = m.arc.z, r = length(w);
      if (r < 1e-7) return shade(n, albedo);
      float angle = atan(cross2(a,b), dot(a,b));
      float turn = sign(angle);
      len = max(abs(angle) * rho, 1e-7);
      along = atan(cross2(a,w), dot(a,w)) * turn * rho;
      dir = turn * vec2(-w.y, w.x) / r;
      across = (rho-r)*turn;
      if (face) {
        // First intersection of the rotating rim with the path circle.
        float h = 2.0 * asin(sqrt(clamp((faceR*faceR-across*across)/(4.0*r*rho),0.0,1.0)));
        along -= h*rho;
        lead = rho*sin(h);
        across = turn*(rho*cos(h)-r);
      }
    } else {
      along -= lead;
    }
    float slope = delta.z / len;
    float height = max(0.0, p.z - m.a.z - along*slope);
    along *= sqrt(1.0 + slope*slope);
    tangent = normalize(vec3(dir, slope));
    theta = atan(dir.y, dir.x);
    if (face && lead > 1e-7) {
      theta += atan(across, lead);
      tangent.xy = dir + vec2(-dir.y,dir.x)*across/lead;
    } else if (wall) {
      theta = atan(-n.y, -n.x) - height * ${Math.tan(HELIX_DEG * Math.PI / 180)} / radius;
    }
  }
  float phase = cut.x + cut.y*along + theta * cut.z / 6.28318531;
  // Fade unresolved teeth into the average sheen instead of aliasing
  // into stationary stripes when zoomed out or looking along the wall.
  vec3 grad = tangent - n*dot(n,tangent);
  float footprint = pixel * abs(cut.y) * length(grad) / max(abs(dot(n,uViewDir)), 0.12);
  float resolved = 1.0 - smoothstep(0.23, 0.6, footprint);
  float x = fract(phase + 0.5) - 0.5;
  float edgeR = m.tool.x == 2.0 && !wall && m.tool.z > 0.0 ? m.tool.z : radius;
  float load = cut.w / max(edgeR, 1e-6);
  // x * pitch is distance from a tooth pass. The slope of the local
  // circular scallop is approximately that distance / edge radius.
  float relief = min(0.46, 2.2*sqrt(load));
  vec3 brushed = normalize(n - grad/max(length(grad),1.0)*sign(cut.y)*x*resolved*relief);
  float ridge = cos(6.28318531*x) * (0.055 + 0.24*relief);
  float sheen = 1.04 - min(0.16, 1.3*sqrt(load));
  return shade(brushed, albedo) * (sheen + resolved*ridge);
}

#if !defined(FLUTE_MODE) && !defined(HEADS)
// COMPARE: the cut against the finished part seen from above (part_view.js makes its height map,
// 0 where there is no part). A point is right when its height is among the part's heights within
// the tolerance around it, so an upright wall counts as right when it stands within the tolerance.
uniform bool uCompare, uLater; uniform highp sampler2D uPartMap; uniform sampler2D uPartOut; uniform vec2 uPartZ; uniform float uTol;
vec3 compareRgb(vec3 p, bool side) {
  vec2 size = vec2(textureSize(uPartMap, 0));
  vec2 uv = (p.xy - uLo.xy) / uSpan.xy;
  vec2 pace = max(vec2(0.5), 0.5 * uTol / uSpan.xy * size);
  float low = 1e9, high = -1e9;
  for (int j = -2; j <= 2; ++j) for (int i = -2; i <= 2; ++i) {
    vec2 q = uv * size + vec2(i, j) * pace;
    float d = any(lessThan(q, vec2(0.0))) || any(greaterThanEqual(q, size)) ? 0.0 : texelFetch(uPartMap, ivec2(q), 0).r;
    float z = d < 0.01 ? -1e9 : uPartZ.x + (d - 0.02) / 0.96 * uPartZ.y;
    low = min(low, z); high = max(high, z);
  }
  vec2 kind = texture(uPartOut, uv).rg;      // 1 outside the part, about 0.5 where another side's program has been; a thread's floor (cutting to its outside is right)
  if (kind.g > 0.0) low = min(low, uPartZ.x + (kind.g * 255.0 - 1.0) / 254.0 * uPartZ.y);
  if (!side && p.z < low - uTol) return vec3(0.95, 0.2, 0.2);
  if (p.z > max(high, uPartZ.x) + uTol)
    return (high < -1e8 && kind.r > 0.4) || (kind.r > 0.4 && kind.r < 0.6) ? vec3(0.33, 0.36, 0.44) : vec3(0.22, 0.55, 1.0);
  // under the part: right for this side, and still to be cut from the other one. Plain when the same program does that later (uLater)
  if (p.z < uPartZ.x - uTol)
    return uLater ? vec3(0.45, 0.50, 0.57) : fract((p.x + p.y + p.z) * 34.0 / (uSpan.x + uSpan.y)) < 0.5 ? vec3(0.22, 0.45, 0.78) : vec3(0.33, 0.36, 0.44);
  return vec3(0.70, 0.76, 0.80);
}
#endif
#ifdef WHOLE_PIECE
${WHOLE_GLSL}
#endif

bool traceStock(vec3 eye, vec3 d, out vec3 color, out float depth) {
  vec3 v = mix(vec3(1e-20), d, greaterThan(abs(d), vec3(1e-20)));
  vec3 a = (vec3(uLo.xy,uZ0) - eye) / v, b = (vec3(uLo.xy+uSpan.xy,uZ1) - eye) / v;
  vec3 nearT = min(a,b), farT = max(a,b);
  float enter = max(nearT.x, max(nearT.y, nearT.z));
  float leave = min(farT.x, min(farT.y, farT.z));
  if (vFar.w != 0.0) enter = max(enter,0.0);
  if (enter >= leave) return false;
  vec3 n = enter == nearT.z ? vec3(0.0,0.0,-sign(d.z)) :
           enter == nearT.x ? vec3(-sign(d.x),0.0,0.0) : vec3(0.0,-sign(d.y),0.0);
  vec3 p = eye + enter*d;
  p = clamp(p, vec3(uLo.xy,uZ0), vec3(uLo.xy+uSpan.xy,uZ1));
  float remaining = leave - enter;
  float tag = 0.0, ts = 0.0;
  int last = -1;
  bool early = false;                  // it is the first side that cut here
  float earlyTag = 0.0; int earlyBy = -1;   // for uTone: that cut's tag, and which side
#ifdef WHOLE_PIECE
  int who = -1; float whoTag = 0.0;    // which of them, and its cut's tag
#endif
  // Bound work on nearly tangent rays and pathological overlapping cuts.
  for (int step = 0; step < 256; ++step) {
    vec2 axis;
    int i = -1;
    vec3 q = p, dq = d;
    mat3 turn = mat3(1.0);
    int which = -1;
#ifdef BEFORE
    for (int k = -1; k < ${MOST_BEFORE}; ++k) {
      if (i >= 0 || k >= uBefore) break;
      if (k >= 0) {
        turn = uTurn[k];
        q = turn * p + uShift[k];
        dq = turn * d;
        which = k;
      }
      i = covering(k, q, axis);
    }
#else
    i = covering(-1, p, axis);
#endif
    if (i < 0) break;
    early = which >= 0;
    Move m = moveOf(!early, i);
#ifdef HEADS
    float travel;
    if (inHead) { travel = headExit(m, headAt, q, dq, remaining, n); ts = 0.5; }
    else travel = exitCut(m, axis, q, dq, remaining, n, ts);
#else
    float travel = exitCut(m, axis, q, dq, remaining, n, ts);
#endif
    if (early) n = n * turn;
#ifdef FLUTE_MODE
    vec4 cut = early ? vec4(0.0) : fluteAt(i);
    if (cut.y != 0.0 && m.tool.x < 2.5) {
      // Bracket the actual exit inside the nominal swept cutter. The upper
      // bound can also be an internal boundary, e.g. one disk of an arc.
      bool plane = (m.tool.x == 0.0 && uDish == 0.0 && cut.w == 0.0) || m.tool.x == 2.0;
      float a = 0.0, b = travel;
      bool floorHit = plane && p.z+b*d.z-m.a.z < 1e-7;
      // Share one copy of the edge solver between the end test, bisection
      // and normal calculation. This keeps shader compilation manageable.
      for (int j=0; j<=uRefine; j++) {
        bool finalProbe = j>0 && (b-a<3e-8 || j==uRefine);
        float t = j==0 ? (floorHit ? max(0.0,b-1e-7) : b) : (finalProbe ? a : (a+b)*0.5);
        vec3 toothNormal;
        bool air = removed(m,cut,p+t*d,finalProbe,toothNormal);
        if (j==0 && air) {
          if (floorHit) n = vec3(0.0,0.0,1.0);
          break;
        }
        if (!finalProbe) {
          if (air) a=t; else b=t;
          continue;
        }
        if (air) {
          // Average unresolved facets. Raking light accentuates the measured
          // change in slope as each tooth becomes visible, without changing
          // the intersection or adding any procedural surface pattern.
          float resolved = 1.0-smoothstep(0.12,0.52,uPixel*abs(cut.y));
          vec3 delta = toothNormal-n;
          float ampl = min(24.0,0.22*m.tool.y*abs(cut.y)) * (n.z < 0.5 ? uRelief : 1.0);
          if (length(delta) < 0.3) {
            float gain = resolved * (1.0+ampl*(1.0-smoothstep(0.005,0.04,length(delta))));
            n = normalize(n + gain*delta);
          // (no floor of a flat end is that steep: the tooth was not told right. But over the floor, where the ray only came from one piece of the way into the next and stopped at a ridge between them,
          // as in the round ends of a slot, there is a wall: lit as a floor it was a white fleck)
          } else if (n.z < 0.9 || m.tool.x > 0.5 || p.z+b*d.z > min(m.a.z,m.b.z)+5e-4) n = toothNormal;
        }
        if (plane && p.z+b*d.z-m.a.z < 1e-7) n = vec3(0.0,0.0,1.0);
        travel = b;
        break;
      }
    }
#endif
    if (travel >= remaining) return false;
    last = early ? -1 : i;
    tag = early ? 0.0 : m.tag;
    if (early) { earlyTag = m.tag; earlyBy = which; }
#ifdef WHOLE_PIECE
    who = which; whoTag = m.tag;
#endif
#ifdef FLUTE_MODE
    // (out of a cut without marks as in the plain picture: on its very edge a ray is caught between inside and outside)
    float advance = travel + (cut.y == 0.0 || m.tool.x > 2.5 ? 1e-6 : travel > 1e-7 ? 0.0 : 5e-7);
#else
    float advance = travel + 1e-6;
#endif
    p += d*advance;
    remaining -= advance;
  }
#ifndef FLUTE_MODE
  if (last >= 0 && last < uUpto && dot(n.xy,n.xy) > 0.0)
    n.xy = rot2(n.xy, smoothTurn(last, ts));
#endif
  vec4 clip = uMvp * vec4(p - uOrigin, 1.0);
  // (uTone: the cuts of the side in front are coloured by their tools, those before it gray. On the way from one side to another the colours go over, too)
  const vec3 gray = vec3(0.50, 0.55, 0.61);
  vec3 base = early ? gray : tagRgb(tag, last < 0 ? smoothstep(0.0, 1.0, dot(n, uUp)) : 1.0);
  if (early) base = mix(gray, tagRgb(earlyTag, 1.0), earlyBy == int(uTone.z) ? uTone.y : uTone.w); else if (last >= 0) base = mix(base, gray, uTone.x);
#ifdef FLUTE_MODE
  color = shade(n, base);
  if (last >= 0 && tag < 254.5) {
    vec4 edge = fluteAt(last);
    if (edge.y != 0.0) {
      vec3 right = normalize(vec3(uMvp[0].x,uMvp[1].x,uMvp[2].x));
      vec3 up = normalize(vec3(uMvp[0].y,uMvp[1].y,uMvp[2].y));
      float visibility = 1.0-smoothstep(0.09,0.26,uPixel*abs(edge.y));
      if (edge.w>0.0 && n.z>0.8) {
        color *= wipeSheen(moveAt(last),edge,p.xy);
        visibility *= 0.58;
      }
      visibleSlope = vec3(vec2(dot(n,right),dot(n,up))*0.5+0.5, visibility);
    }
  }
#elif defined(WHOLE_PIECE)
  color = shade(n, wholeRgb(p, n, who, whoTag, last < 0 && !early));
#else
#ifndef HEADS
  if (uCompare) color = shade(n, n.z < -0.5 && p.z > uPartZ.x - uTol ? base : compareRgb(last >= 0 && n.z > 0.5 ? p + under(tag) : p, last < 0 && (early || n.z < 0.5)));
  else
#endif
  if (uShowFinish && last >= 0 && tag < 254.5)
    color = finishShade(last, p, n, base, uPixel * clip.w);
  else color = shade(n, base);
#endif
  depth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  return true;
}
void main() {
  // A full-screen primitive gets no MSAA at internal boundaries. Trace
  // a rotated four-sample grid in pixel space, including at through holes.
  vec3 a = vNear.xyz / vNear.w;
  vec3 b = vFar.w == 0.0 ? vFar.xyz : vFar.xyz / vFar.w;
  vec3 ax = dFdx(a), ay = dFdy(a), bx = dFdx(b), by = dFdy(b);
  vec3 sum = vec3(0.0);
  float nearestDepth = 1.0, hits = 0.0;
#ifdef FLUTE_MODE
  vec3 slopes = vec3(0.0);
#endif
  // At inspection scale the teeth already span many pixels. Spend more
  // rays on coverage at part scale where individual teeth are subpixel.
  int rays = uRays;
  vec2 offset = rays == 1 ? vec2(0.0) : vec2(-0.375, 0.125);
  for (int sampleId = 0; sampleId < rays; ++sampleId) {
    vec3 eye = a + offset.x*ax + offset.y*ay;
    vec3 farPoint = b + offset.x*bx + offset.y*by;
    vec3 col; float depth;
#ifdef FLUTE_MODE
    visibleSlope = vec3(0.5,0.5,0.0);
#endif
    if (traceStock(eye + uOrigin, vFar.w == 0.0 ? b : normalize(farPoint-eye), col, depth)) {
#ifdef FLUTE_MODE
      slopes += visibleSlope;
#endif
      sum += col;
      nearestDepth = min(nearestDepth, depth);
      hits += 1.0;
    }
    offset = rays == 2 ? -offset : vec2(offset.y, -offset.x);
  }
  if (hits == 0.0) discard;
  gl_FragDepth = nearestDepth;
  oCol = vec4(sum / hits, hits / float(rays));
#ifdef FLUTE_MODE
#ifdef FLOAT_PEAKS
  if (uPackPeaks) {
    // One float can store all 24 integer bits of two projected normal
    // components, a six-bit visibility and two bits of sample coverage.
    vec3 packedSlope = round(clamp(slopes/hits,0.0,1.0)*vec3(255.0,255.0,63.0));
    oCol.a = dot(packedSlope,vec3(1.0,256.0,65536.0)) + (4.0*oCol.a-1.0)*4194304.0;
  }
#else
  oSlope = vec4(slopes/hits,1.0);
#endif
#endif
}`;

/** the ray tracer's text with what it is built for: HEADS, FLUTE_MODE, FLOAT_PEAKS, WHOLE_PIECE */
export const tracer = (...what) => ({ vs: VS_TRACE, fs: FS_TRACE.replace('#version 300 es', ['#version 300 es', ...what.map((w) => `#define ${w}`)].join('\n')) });

/** the kinds of it that can draw a holding, the one that is built for it first. heads: a cutter of it, or of a side before it, takes metal away under the metal; before: other
 *  sides were cut before it. One without the sides before never stands in for one with them: it would draw the piece as if nothing had been cut there */
export const kindsFor = (heads, before) => { const wide = heads ? 'heads before' : 'before'; return before ? [wide] : [heads ? 'heads' : '', wide]; };
const DEFINES = { heads: ['HEADS'], before: ['BEFORE'], teeth: ['FLUTE_MODE', 'BEFORE'], whole: ['WHOLE_PIECE', 'BEFORE'] };
/** the text of one of its kinds: '', 'heads', 'before', 'heads before', 'teeth', 'teeth heads', 'whole'; floatPeaks: the display can draw into numbers */
export const tracerOf = (kind, floatPeaks = false) => tracer(...kind.split(' ').filter(Boolean).flatMap((k) => (k === 'teeth' && floatPeaks ? [...DEFINES[k], 'FLOAT_PEAKS'] : DEFINES[k])));

// debug: the height map packed into RGBA8 for reading back (tests)
const VS_QUAD = `#version 300 es
in vec2 aP; out vec2 vUv;
void main() { vUv = aP * 0.5 + 0.5; gl_Position = vec4(aP, 0.0, 1.0); }`;
const FS_PACK = `#version 300 es
precision highp float;
uniform highp sampler2D uDepth; in vec2 vUv; out vec4 oCol;
void main() {
  float d = min(texture(uDepth, vUv).r, 0.99999);
  vec4 enc = fract(d * vec4(1.0, 255.0, 65025.0, 16581375.0));
  enc -= enc.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
  oCol = enc;
}`;

// A corner rounding cutter in the height map. Its side is hollow: a mesh with straight sides would stand in front of it, into
// the round, and near the foot, where the round is steep, a flat 0.001 in front is 0.015 too deep. So a flat plate is
// drawn round each piece, and every texel asks how deep the cutter reaches there, along the true arc, as the picture does.
const VS_HOLLOW = `#version 300 es
in vec3 aBase; in vec3 iA; in vec3 iB; in vec4 iTool; in float iTag; in vec3 iArc;
flat out float vTag; flat out vec3 vA; flat out vec3 vB; flat out vec4 vTool; flat out vec3 vArc; out vec2 vAt;
${GLSL_PROFILE}
void main() {
  vTag = iTag; vA = iA; vB = iB; vTool = iTool; vArc = iArc; vAt = vec2(0.0);
  if (iTool.x < 3.5) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec2 d = iB.xy - iA.xy;
  float l = length(d), wide = iTool.y + (iArc.z > 0.0 ? 0.5 * l : 0.0);        // (an arc stands out from its chord, never by more than half of it)
  vec2 u = l > 1e-9 ? d / l : vec2(1.0, 0.0);
  vAt = mix(iA.xy, iB.xy, 0.5 + 0.5 * aBase.x) + wide * (aBase.x * u + aBase.y * vec2(-u.y, u.x));
  gl_Position = toClip(vec3(vAt, uLo.z + 0.5 * uSpan.z));
}`;
const FS_HOLLOW = `#version 300 es
precision highp float;
flat in float vTag; flat in vec3 vA; flat in vec3 vB; flat in vec4 vTool; flat in vec3 vArc; in vec2 vAt;
uniform vec3 uLo; uniform vec3 uSpan;
out vec4 oCol;
${REACH_MATH}
void main() {
  float z, r, t;
  vec2 axis;
  if (vA.z == vB.z || vA.xy == vB.xy) {
    r = distance(vAt, nearestOn(vA.xy, vB.xy, vArc, vAt));
    z = r <= vTool.y ? min(vA.z, vB.z) + profH(vTool, r) : 1e9;
  } else {
    z = vArc.z > 0.0 ? arcZ(vA, vB, vTool, vArc, vAt, r, axis, t) : pieceZ(vA, vB, vTool, vAt, r, axis, t);
    // (on a slope a hollow side can be lowest at more than one place of the move, and that search finds one)
    vec2 u = vA.xy - vArc.xy, v = vB.xy - vArc.xy;
    float turn = vArc.z > 0.0 ? atan(cross2(u, v), dot(u, v)) : 0.0;
    for (int k = 0; k <= 128; k++) {
      float s = float(k) / 128.0, c = cos(turn * s), q = sin(turn * s);
      r = distance(vAt, vArc.z > 0.0 ? vArc.xy + vec2(c * u.x - q * u.y, q * u.x + c * u.y) : mix(vA.xy, vB.xy, s));
      if (r <= vTool.y) z = min(z, mix(vA.z, vB.z, s) + profH(vTool, r));
    }
  }
  if (z > 1e8) discard;
  gl_FragDepth = clamp((z - uLo.z) / uSpan.z, 0.0005, 1.0);
  oCol = vec4(vTag / 255.0, 0.0, 0.0, 1.0);
}`;
/** the pieces of corner rounding cutters among so many of these from the first: [first, count], from the first such to the last */
export function hollowIn(data, first, count) {
  let a = first, b = first + count;
  while (a < b && data[a * PIECE + 6] < 3.5) a += 1;
  while (b > a && data[(b - 1) * PIECE + 6] < 3.5) b -= 1;
  return [a, b - a];
}

function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** a height field of a second side, with what its first side has cut away underneath: where nothing is left between the
 *  two, it is open right through. first: the field of the first side, all cut; turn: {rows, shift} from the second's
 *  coordinates to the first's, whose top lies underneath */
export function cutThrough(f, first, { rows, shift }) {
  if (rows[2][2] > -0.999) return f;
  if (!first.most) {
    // the highest around each place: no hole is seen that only comes from the grid
    first.most = first.z.slice();
    for (let j = 0; j < first.h; j++) for (let i = 0; i < first.w; i++) {
      let m = -Infinity;
      for (let b = Math.max(0, j - 1); b <= Math.min(first.h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(first.w - 1, i + 1); a++) m = Math.max(m, first.z[b * first.w + a]);
      first.most[j * first.w + i] = m;
    }
  }
  // beside its block (one that is only guessed is no bigger than the cuts) nothing was cut
  const cell = (v, k, n) => { const c = Math.floor((v - first.lo[k]) / first.span[k] * n); return c < -1 || c > n ? -1 : Math.max(0, Math.min(n - 1, c)); };
  for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) {
    const x = f.lo[0] + (i + 0.5) / f.w * f.span[0], y = f.lo[1] + (j + 0.5) / f.h * f.span[1];
    const a = cell(rows[0][0] * x + rows[0][1] * y + shift[0], 0, first.w), b = cell(rows[1][0] * x + rows[1][1] * y + shift[1], 1, first.h);
    if (a < 0 || b < 0) continue;
    if (f.z[j * f.w + i] <= shift[2] - first.most[b * first.w + a] + 1e-4) f.z[j * f.w + i] = f.lo[2];
  }
  return f;
}

export function hdSupported(gl) {
  return !!gl && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
}

// the HD stock for one viewer: set(src) a program, target(upto, frac) how far it is cut,
// draw(frame) from the viewer's render (as its solid painter). The ray tracer's shader is built in the background: some drivers (Direct3D) take 20 s for it the
// first time a browser sees it, and whoever asks whether it is done stands still that long, the whole page with it. Until then the height map is drawn; ready() says that it is there
/** How many cells the height map of a block gets: its longer side as many as there may be, and its shorter one never fewer than it is held against the part with (part_view.js asks for
 *  LEAST by LEAST: with less a block over four times as long as wide was not checked at all, and called one without a part) */
export function mapCells(span, most) {
  const s = most / Math.max(span[0], span[1]), least = Math.min(LEAST, most);
  return [0, 1].map((a) => Math.max(least, Math.round(span[a] * s)));
}
const LEAST = 1024, REST_MS = 20000;
// How much one job for the graphics card may be. Windows stops a card that is at one job for about two seconds, and the view is gone then: nothing below hands it more than a weak one does in a small part of that
export const MAP_CORNERS = 4e6;          // of triangles, for the height map
const JOBS = 6;                          // so many of these lie ready for the card at once, while the map is drawn beside the picture
export const MOST_KINDS = 4;             // kinds of the ray tracer that are kept: a program needs four at most, and each takes a driver a lot of memory
const ROOM = 384e6;                      // bytes that the programs may take which are kept to be shown again at once, on a computer (view_start.js: how many on a phone)
const CHUNK = 1 << 21;                   // so many bytes of a texture are handed over in one step
const IDLE_MS = 8000;                    // the height map (128 MB for a square block) is given back when nobody has asked for it so long
/** so many pieces of `corners` each in one draw call */
export const mapBatch = (corners, most = MAP_CORNERS) => Math.max(1, Math.floor(most / corners));
/** wait: ms that the ray tracer waits for the first program, so that the kind which that one needs is built first; 0: the plain one at once. heights: only heights are asked of it (heightField(), piece), it draws nothing: no ray tracer.
 *  hold: the ray tracer is not begun before go(): while a display builds that long shader, whoever asks it for a short one waits behind it. room: bytes for the programs that are kept, see set() */
export function createStockHd(gl, { maxRes = 4096, showRes = 1024, ready = () => {}, wait = 0, heights = false, hold = false, room = ROOM } = {}) {
  if (!hdSupported(gl)) return null;
  const sh = (type, src, deferred) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!deferred && !gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('stock_hd shader: ' + gl.getShaderInfoLog(s));
    return s;
  };
  let dead = false;               // destroy(): the view is made anew, or gone
  const gone = () => dead || gl.isContextLost();
  const link = (vs, fs, deferred = false) => {
    if (gone()) throw new Error('WebGL context lost');
    const p = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER,vs], [gl.FRAGMENT_SHADER,fs]]) {
      const shader = sh(kind, text, deferred);
      gl.attachShader(p, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(p);
    if (!deferred && !gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('stock_hd link: ' + gl.getProgramInfoLog(p));
    return p;
  };
  const progBand = link(VS_BAND, FS_TAG);
  const progCap = link(VS_CAP, FS_TAG);
  let progHollow = null, uHollow = null;          // linked when a program has such a cutter
  const progShow = link(VS_SHOW, FS_SHOW);
  const progPack = link(VS_QUAD, FS_PACK);
  const uni = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
  const uBand = uni(progBand, ['uLo', 'uSpan']);
  const uCap = uni(progCap, ['uLo', 'uSpan']);
  const common = ['uMvp', 'uOrigin', 'uLo', 'uSpan', 'uZ0', 'uZ1', 'uKeyDir', 'uFillDir', 'uViewDir', 'uUp', 'uPal'];
  const uShow = uni(progShow, [...common, 'uDepth', 'uTag', 'uTexel', 'uCell', 'uRed']);
  const traceNames = [...common, 'uPieces', 'uBins', 'uList', 'uBinSize', 'uUpto', 'uPartOn', 'uPartA', 'uPartB', 'uPartC', 'uPartArc',
    'uCompare', 'uLater', 'uPartMap', 'uPartOut', 'uPartZ', 'uTol', 'uShowFinish', 'uFinish', 'uPixel', 'uDish', 'uRefine', 'uRelief', 'uLipGroups', 'uPackPeaks', 'uRays',
    'uTone', 'uBefore', 'uTurn', 'uShift', 'uLo2', 'uBinSize2', 'uAt2', 'uPieces2', 'uBins2', 'uList2'];
  const built = {};               // the ray tracer in its kinds, {program, u}: '' (see above: not there until it is built), 'heads': with what cutters take away under the metal, 'before': with
  // what the sides before this one cut, 'heads before', 'teeth', 'teeth heads', 'whole'
  let dish = null;
  let calm = false;               // the tooth marks only in the pictures of a view at rest ({fine: true}), the plain stock in all others
  let peaks = null, drawPeaks = true;
  // Keep a single output where possible. On ANGLE, adding a second
  // attachment can trigger a second synchronous compile on the first draw.
  const floatPeaks = !!gl.getExtension('EXT_color_buffer_float');
  const textOf = (kind) => tracerOf(kind, floatPeaks).fs;
  const making = {}, failed = {}, usedAt = {};
  let uses = 0;
  async function compile(text) {
    // Never block the controls on the driver compiling the inspection view
    // when the browser offers asynchronous compilation.
    const ext = gl.getExtension('KHR_parallel_shader_compile');
    const program = link(VS_TRACE,text,true);
    if (!ext) await new Promise(resolve => setTimeout(resolve,500));      // (it can only be waited for: not before the page stands)
    if (gone()) throw Error('WebGL context lost');
    while (ext && !gl.getProgramParameter(program,ext.COMPLETION_STATUS_KHR)) {
      if (gone()) throw Error('WebGL context lost');
      await new Promise(resolve => setTimeout(resolve,32));
    }
    if (gone()) throw Error('WebGL context lost');
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw Error(error);
    }
    return program;
  }
  // one long shader at a time: two at once take a driver longer than one after the other, and more memory. What draws the picture goes before the tooth marks and COMPARE
  let busy = false;
  const queue = [];
  function inTurn(job, soon) {
    const run = () => { busy = true; return job().finally(() => { busy = false; const next = queue.shift(); if (next) next(); }); };
    return busy ? new Promise((ok, no) => { queue[soon ? 'unshift' : 'push'](() => { run().then(ok, no); }); }) : run();
  }
  /** kinds that no picture has needed for the longest time go, when there are more than MOST_KINDS */
  function thin(but) {
    const needed = [tracerNow(), against && against.whole && built.whole, finishTex && dish != null && tracerNow(true)];
    for (const k of Object.keys(built).filter((q) => q !== but && !needed.includes(built[q])).sort((a, b) => (usedAt[a] || 0) - (usedAt[b] || 0))) {
      if (Object.keys(built).length <= MOST_KINDS) return;
      gl.deleteProgram(built[k].program);
      delete built[k];
    }
  }
  const keep = (kind, program) => { usedAt[kind] = (uses += 1); built[kind] = { program, u: uni(program, kind === 'whole' ? [...traceNames, 'uMaps', 'uRect', 'uLow'] : traceNames) }; thin(kind); return built[kind]; };
  /** one of its kinds, beside the page; the same one is only built once */
  function prepare(kind) {
    if (built[kind]) return Promise.resolve();
    return (making[kind] ||= inTurn(() => compile(textOf(kind)), !/teeth|whole/.test(kind)).then((program) => { keep(kind, program); edition += 1; }, (e) => { if (!gone()) failed[kind] = true; throw e; }).finally(() => { making[kind] = null; }));
  }
  // a program with a T-slot, key seat or dovetail cutter: those two that show what its head takes away, built when the first such program comes. No other program has to do with them,
  // and such a one needs the plain kind for COMPARE only: two at once take a driver longer, so that one waits until it is asked for, or for a while
  let headed = false, teethAsked = false;
  const teethKind = () => (headed ? 'teeth heads' : 'teeth');
  // The kind with the sides before takes a driver longer than the one without, and most programs have none: it is built when a program has some, and then draws all others too
  let begun = false, asks = 0;
  let turns = false;              // the program says that it has several holdings: the first of them may be loaded alone, the next ones follow
  const able = (heads, list = built, wide = !!before) => kindsFor(heads, wide).map((k) => list[k]).find(Boolean);
  function prepareNow() {
    if (hold) return;
    begun = true;
    if (gone()) return;
    const wide = !!before || turns, heads = headed && !able(true, failed, wide), there = (h) => able(h, built, wide) || able(h, making, wide), one = (h) => (there(h) || (!headed && there(true)) ? [] : [kindsFor(h, wide)[0]]);
    // (COMPARE's colours are in the kinds without the heads only: where one with them draws a holding that needs none, it is not enough for that)
    const colours = against && (heads || (!headed && !against.whole)) && !there(false) ? [kindsFor(false, wide)[0]] : [];
    for (const kind of [...one(heads), ...(headed && teethAsked ? ['teeth heads'] : []), ...colours]) {
      if (built[kind] || failed[kind] || making[kind]) continue;
      prepare(kind).then(() => { if (kind !== 'before') prepareRest(); ready(); }, (e) => { if (gone()) return; console.warn(/heads/.test(kind) ? 'what is cut under the metal is not drawn:' : 'SOLID HD stays with the depth map:', e); if (/^heads/.test(kind)) prepareNow(); });
    }
  }
  // the one with the sides before, without the heads, is likely to be needed some time (for the first program with turns, for COMPARE of one with heads): it is built beside the
  // page long after the first one is there, so that nobody waits for it then
  function prepareRest() { const t = setTimeout(() => { if (!Object.values(making).some(Boolean) && !built.before && !usedAt.before && !failed.before && !gone()) prepare('before').then(ready, () => {}); }, REST_MS); if (t.unref) t.unref(); }
  /** a program has come: with all that belongs to it, and as it is in a moment (a program with turns comes in two steps) */
  function prepareSoon() { if (heights) return; begun = true; clearTimeout(asks); asks = setTimeout(prepareNow, 15); }
  /** what the picture is drawn with now, or null: from the height map. COMPARE is about heights seen from above: under a ledge it would take the floor for a cut that is too deep */
  let again = false, drawnBy = null;          // drawnBy: what the last picture was drawn with; again: draw as that one was, see asBefore()
  function tracerNow(teeth = false) {
    if (again && !teeth) return drawnBy;
    if (teeth) return (headed && built['teeth heads']) || built.teeth || null;
    // (a holding without such a cutter, of a program that has one elsewhere: the kind with the heads finds none there and draws the same)
    return (headed && !against && able(true)) || able(false) || (!headed && able(true)) || null;
  }
  const dataTex = (w, h, fmt, type, data) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, type, data instanceof Uint32Array ? gl.UNSIGNED_INT : gl.FLOAT, data);
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  };
  /** the same as steps, a few rows in each; it is in list from the first one on */
  function* texSteps(w, h, fmt, type, data, list) {
    const t = gl.createTexture(), each = data.length / h, rows = Math.max(1, Math.floor(CHUNK / (each * 4)));
    list.push(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    for (let y = 0; y < h; y += rows) {
      if (y) { yield; if (gone()) break; gl.bindTexture(gl.TEXTURE_2D, t); }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, w, Math.min(rows, h - y), type, data instanceof Uint32Array ? gl.UNSIGNED_INT : gl.FLOAT, data, y * each);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    yield;
    return t;
  }
  // The exact view indexes the swept pieces by XY patch.
  let pieceTex = null, binTex = null, listTex = null;
  let finishTex = null;
  let cutter = null, spindle = null, spinDivisor = 100, spinActive = false, spinHeld = false;
  let binSize = 0;
  let exactReady = false;
  let sides = false;              // the program that is drawn has sides before it, whether they can be drawn or not
  let before = null;              // the sides before this one: {pieces, bins, list: their cuts, of all of them, all: [{size, lo, rows, shift, at}]}
  let part = null;                // the piece cut part way (exact view)
  let uptoPieces = 0;
  let against = null;             // COMPARE: {tex, out, z, tol} of the finished part
  let lastExactMs = 0;
  const uPack = uni(progPack, ['uDepth']);

  const bandBase = bandMesh();
  const capBase = capMesh();
  const bandBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bandBuf);
  gl.bufferData(gl.ARRAY_BUFFER, bandBase, gl.STATIC_DRAW);
  const capBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, capBuf);
  gl.bufferData(gl.ARRAY_BUFFER, capBase, gl.STATIC_DRAW);
  const plateBase = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]);
  const plateBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, plateBuf);
  gl.bufferData(gl.ARRAY_BUFFER, plateBase, gl.STATIC_DRAW);
  const instBuf = gl.createBuffer();
  const partBuf = gl.createBuffer();
  const gridBuf = gl.createBuffer();
  const gridIndices = gl.createBuffer();
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  const vao = gl.createVertexArray();
  const mostTex = gl.getParameter(gl.MAX_TEXTURE_SIZE), maxTex = Math.min(mostTex, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), maxRes);

  let depthTex = null, tagTex = null, fbo = null, texW = 0, texH = 0;
  let gridCount = 0;
  let cellUv = [0, 0];
  let inst = null;
  let bounds = null;
  let lo = [0, 0, 0], span = [1, 1, 1];
  let key = '';
  let active = false;
  let edition = 0;           // of what is drawn, for version
  let want = { upto: 0, frac: 0 };
  let drawnFull = -1;        // instances drawn whole into the map (-1: map not started)
  let drawnPartialK = -1;
  let drawnPartialFrac = 0;
  let lastMs = 0;
  const PLAIN = [0, 0, -1, 0];
  let tone = PLAIN;
  const palette = new Float32Array(DEFAULT_PALETTE.flatMap(hexRgb));

  function dropGrid() {
    if (!gridCount) return;
    gridCount = 0;
    gl.bindVertexArray(vao);
    for (const [kind, buf] of [[gl.ARRAY_BUFFER, gridBuf], [gl.ELEMENT_ARRAY_BUFFER, gridIndices]]) { gl.bindBuffer(kind, buf); gl.bufferData(kind, 0, gl.STATIC_DRAW); }
    gl.bindVertexArray(null);
  }
  /** the height map is given back; made again when somebody asks for it */
  function dropMap() {
    drawnFull = -1;
    dropGrid();
    if (!fbo) return;
    gl.deleteFramebuffer(fbo); gl.deleteTexture(depthTex); gl.deleteTexture(tagTex);
    fbo = depthTex = tagTex = null;
    gl.flush();                 // (a driver gives memory back when it gets to it, not when it is told)
  }
  let idle = 0, slowly = false;          // slowly: somebody is drawing it a little at a time, and is not done
  function useMap() { clearTimeout(idle); idle = setTimeout(() => { if (!gone() && !slowly) { dropMap(); dropPieces(); } }, IDLE_MS); if (idle.unref) idle.unref(); }
  // the pieces that the map is drawn from, on the graphics card: only of a program that somebody asked for heights of
  let mapOf = null;
  function dropPieces() { if (!mapOf) return; mapOf = null; gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, 0, gl.STATIC_DRAW); }
  function makeTargets(w, h) {
    dropMap();
    texW = w; texH = h;
    depthTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, w, h);
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    tagTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tagTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tagTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok && !gone()) throw new Error('stock_hd: framebuffer incomplete (' + w + 'x' + h + ', status ' + gl.checkFramebufferStatus(gl.FRAMEBUFFER) + ', gl error ' + gl.getError() + ')');
  }

  function makeGrid() {
    const gx = Math.max(8, Math.round(showRes * (span[0] >= span[1] ? 1 : span[0] / span[1])));
    const gy = Math.max(8, Math.round(showRes * (span[1] > span[0] ? 1 : span[1] / span[0])));
    cellUv = [1 / gx, 1 / gy];
    // texel centres, so a grid point reads one texel
    const U = (i) => (Math.min(texW - 1, Math.round((i / gx) * (texW - 1))) + 0.5) / texW;
    const V = (j) => (Math.min(texH - 1, Math.round((j / gy) * (texH - 1))) + 0.5) / texH;
    // Share vertices between triangles. Each preview vertex reads many
    // depth samples, and a boxed JS array of six copies was expensive.
    const faces = 2 * (gx + gy) + 1;
    const data = new Float32Array(3 * ((gx + 1) * (gy + 1) + 4 * faces));
    const indices = new Uint32Array(6 * (gx * gy + faces));
    let pos = 0, idx = 0;
    const vertex = (u, v, kind) => {
      data[pos++] = u;
      data[pos++] = v;
      data[pos++] = kind;
      return pos / 3 - 1;
    };
    const face = (a, b, c, d) => {
      indices[idx++] = a; indices[idx++] = b; indices[idx++] = c;
      indices[idx++] = a; indices[idx++] = c; indices[idx++] = d;
    };
    for (let j = 0; j <= gy; j++) for (let i = 0; i <= gx; i++) {
      const a = vertex(U(i), V(j), 0);
      if (i < gx && j < gy) face(a, a + 1, a + gx + 2, a + gx + 1);
    }
    const quad = (a, b, c, d) => face(vertex(...a), vertex(...b), vertex(...c), vertex(...d));
    // the stock's four sides and its bottom
    for (let i = 0; i < gx; i++) {
      quad([U(i + 1), V(0), 1], [U(i), V(0), 1], [U(i), V(0), 2], [U(i + 1), V(0), 2]);
      quad([U(i), V(gy), 1], [U(i + 1), V(gy), 1], [U(i + 1), V(gy), 2], [U(i), V(gy), 2]);
    }
    for (let j = 0; j < gy; j++) {
      quad([U(0), V(j), 1], [U(0), V(j + 1), 1], [U(0), V(j + 1), 2], [U(0), V(j), 2]);
      quad([U(gx), V(j + 1), 1], [U(gx), V(j), 1], [U(gx), V(j), 2], [U(gx), V(j + 1), 2]);
    }
    quad([U(0), V(0), 3], [U(0), V(gy), 3], [U(gx), V(gy), 3], [U(gx), V(0), 3]);
    gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gridIndices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    gridCount = indices.length;
  }

  // instance attributes start at instance first (WebGL2 has no base instance)
  function bindInstances(prog, buf, first) {
    const F = 4, S = PIECE * F, o = first * S;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const at = (name, size, off) => {
      const l = gl.getAttribLocation(prog, name);
      if (l < 0) return;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, S, o + off * F);
      gl.vertexAttribDivisor(l, 1);
    };
    at('iA', 3, 0); at('iB', 3, 3); at('iTool', 4, 6); at('iTag', 1, 10); at('iArc', 3, 11);
  }
  function bindBase(prog, buf) {
    const l = gl.getAttribLocation(prog, 'aBase');
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 12, 0);
    gl.vertexAttribDivisor(l, 0);
  }

  function* drawPieces(buf, data, first, count) {
    if (count <= 0) return;
    const hollow = hollowIn(data, first, count);
    if (hollow[1] && !progHollow) { progHollow = link(VS_HOLLOW, FS_HOLLOW); uHollow = uni(progHollow, ['uLo', 'uSpan']); }
    for (const [prog, u, base, n, from, many] of [[progCap, uCap, capBuf, capBase.length / 3, first, count], [progBand, uBand, bandBuf, bandBase.length / 3, first, count], [progHollow, uHollow, plateBuf, plateBase.length / 3, ...hollow]]) {
      if (!many) continue;
      // (a long program at once is a job of seconds)
      for (let k = 0, most = mapBatch(n); k < many; k += most) {
        ontoMap();
        gl.useProgram(prog);
        gl.uniform3fv(u.uLo, lo);
        gl.uniform3fv(u.uSpan, span);
        bindBase(prog, base);
        bindInstances(prog, buf, from + k);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, n, Math.min(most, many - k));
        if (many > most) gl.flush();
        offMap();
        yield;
      }
    }
  }

  // Only allocate the map for a debug height query or an oversized program.
  function ensureMap() {
    if (!fbo || texW !== mapW || texH !== mapH) {
      makeTargets(mapW, mapH);
    }
  }

  /** what is drawn goes into the map, and no more */
  function ontoMap() {
    gl.bindVertexArray(vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, texW, texH);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
  }
  function offMap() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null); gl.depthFunc(gl.LEQUAL); }
  // bring the map to the wanted cut: add the new pieces, or start again when going back
  function updateMap() { const t0 = performance.now(); through(mapSteps()); lastMs = performance.now() - t0; }
  /** the same in steps. (Between two of them the view may draw what it likes: each step says all that it needs) */
  function* mapSteps() {
    if (!inst || gone()) return;
    useMap();
    ensureMap();
    if (mapOf !== inst) { gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, mapPieces(inst, bounds.max[2]), gl.STATIC_DRAW); mapOf = inst; drawnFull = -1; }
    const fullTo = inst.first[Math.min(want.upto, inst.first.length - 1)];
    const k = want.upto;
    const frac = k < inst.first.length - 1 ? want.frac : 0;
    const same = drawnFull === fullTo && drawnPartialK === (frac > 0 ? k : -1) && Math.abs(drawnPartialFrac - frac) < 1e-6;
    if (same) return;
    const goingBack = drawnFull < 0 || fullTo < drawnFull || (drawnPartialK >= 0 && fullTo <= drawnFull && (frac < drawnPartialFrac || k !== drawnPartialK));
    let from = drawnFull;
    if (goingBack) {
      ontoMap();
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);   // the stock top (uLo.z + uSpan.z)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      offMap();
      from = 0;
    }
    drawnFull = -1;             // (nothing that is only half drawn is taken for a map)
    yield* drawPieces(instBuf, inst.data, from, fullTo - from);
    if (frac > 0 && !isLift(inst, inst.first[k])) {
      // Keep the partial preview on the same chord as the full instance.
      // The incremental depth buffer cannot undo a bulge from a prior frame.
      const part = partialInstances(inst, k, frac, false);
      gl.bindBuffer(gl.ARRAY_BUFFER, partBuf);
      gl.bufferData(gl.ARRAY_BUFFER, part, gl.DYNAMIC_DRAW);
      yield* drawPieces(partBuf, part, 0, part.length / PIECE);
    }
    drawnFull = fullTo;
    drawnPartialK = frac > 0 ? k : -1;
    drawnPartialFrac = frac;
  }

  // the depth map packed into RGBA8 at w x h (nearest samples when smaller) and read back
  let fieldCache = null;
  function packDepth(w, h, into = null) {
    const fb = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(vao);
    gl.useProgram(progPack);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.uniform1i(uPack.uDepth, 0);
    const l = gl.getAttribLocation(progPack, 'aP');
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 8, 0);
    gl.vertexAttribDivisor(l, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    const px = into ? null : new Uint8Array(w * h * 4);
    if (into) { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, into); gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); } else gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(tex);
    gl.enable(gl.DEPTH_TEST);
    return px;
  }

  let mapW = 0, mapH = 0;
  // ---------------------------------------------------------------- the programs that were made
  // Each is made once, uploaded once, and kept as long as the source stays the same (src.of: all holdings of a program, and the finished whole, say the same there) and there is room: to go from
  // one holding to the next only swaps what is drawn. Playback, scrubbing and camera changes only change uniforms.
  const kept = new Map();         // src -> what it was made into, the one that was used last at the end
  const large = new WeakMap();    // src -> how many bytes it takes, once that is known
  let of = null, now = null, coming = null;          // the source of all that is kept; the one that is drawn; the one that ahead() is at: {m, steps}
  const taken = () => { let n = 0; for (const m of kept.values()) n += m.bytes; return n; };
  function drop(m) { for (const t of m.tex) if (!gone()) gl.deleteTexture(t); m.tex = []; }
  function stopComing() { if (!coming) return; coming.steps.return(); drop(coming.m); coming = null; }
  /** what is drawn is over, and what was kept, too */
  function forget() {
    stopComing();
    for (const m of kept.values()) drop(m);
    kept.clear();
    if (finishTex) gl.deleteTexture(finishTex);
    finishTex = pieceTex = binTex = listTex = before = now = inst = null;
    if (!gone()) dropPieces();
    spindle = dish = fieldCache = part = null;
  }
  /** its pieces, and the rectangle and the depth that its height map covers */
  function* shapeSteps({ segments, toolTable, toolProfiles, bounds: { min: [x0, y0, z0], max: [x1, y1, z1] } }) {
    const inst = yield* instanceSteps(segments || [], toolTable, toolProfiles);
    // depth 0..1 maps z from well below the stock (a cut through it reads as a hole) to its top
    const lo = [x0, y0, mapFloor(inst, z0, z1 - z0)], span = [x1 - x0, y1 - y0, z1 - lo[2]];
    return { inst, lo, span, size: mapCells(span, maxTex) };
  }
  /** a program, as set() takes it, into what draws it: {m, steps}, m is done when the steps are */
  function madeOf(src) {
    const all = [].concat(src.before || []).slice(-MOST_BEFORE), most = Math.min(4096, mostTex);
    const m = { src, sides: all.length > 0, over: all.find((b) => b.rows[2][2] < -0.999) || null, field: undefined, before: null, exact: false, tex: [], bytes: 0 };
    return { m, steps: (function* () {
      if (all.length && !heights) try {
        const { made, pieces, bins, list, heads, load } = yield* stackSteps(all, most, m);
        if ([pieces.h, bins.h, list.h].some((h) => h > mostTex)) throw new Error('too many cuts');
        m.before = { all: made, heads, load, pieces: yield* texSteps(pieces.w, pieces.h, gl.RGBA32F, gl.RGBA, pieces.data, m.tex), bins: yield* texSteps(bins.w, bins.h, gl.RGBA32UI, gl.RGBA_INTEGER, bins.data, m.tex), list: yield* texSteps(list.w, list.h, gl.RG32UI, gl.RG_INTEGER, list.data, m.tex) };
      } catch (e) { m.before = null; console.warn('SOLID HD without the sides before:', e); }
      Object.assign(m, yield* shapeSteps(src));
      m.bytes += m.inst.data.byteLength;
      if (heights) return;
      // pieces as 4 RGBA32F texels each: (a, shape) (b, R) (p1, p2, tag, index) (arc centre x, y, arc radius, 0)
      const { rows, data } = yield* rowSteps(m.inst);
      m.pieces = yield* texSteps(4096, rows, gl.RGBA32F, gl.RGBA, data, m.tex);
      try {
        const bins = yield* binSteps(m.inst, m.inst.count, src.bounds, most, m);
        m.bins = yield* texSteps(bins.nx, bins.ny, gl.RGBA32UI, gl.RGBA_INTEGER, bins.data, m.tex);
        m.list = yield* texSteps(4096, bins.rows, gl.RG32UI, gl.RG_INTEGER, bins.list, m.tex);
        m.binSize = bins.size;
        m.load = bins.load;
        m.exact = true;
      } catch (e) { console.warn('SOLID HD using depth map:', e); }
    }()) };
  }
  /** the map is about this one from now on */
  function mapped(m) { ({ inst, lo, span, size: [mapW, mapH] } = m); bounds = m.src.bounds; drawnFull = drawnPartialK = -1; }
  /** What the opposite side left of the piece, as a height map, or null: there is none. A card takes up to a second to draw and give it, so that is done when somebody asks for it (COMPARE, the
   *  checks), and not whenever the holding comes into the view */
  function sideBefore() {
    if (!now || !now.over || gone()) return null;
    if (now.field === undefined) {
      const was = want, m = { src: now.over, ...through(shapeSteps(now.over)) };
      mapped(m);
      want = { upto: m.inst.first.length - 1, frac: 0 };
      try { updateMap(); const f = readField(1024); if (f) { now.field = f; now.bytes += 2 * f.z.byteLength; } } finally { want = was; mapped(now); }
    }
    return now.field || null;
  }
  /** a mark behind all that the card was given so far */
  const markHere = () => { const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); return fence; };
  /** when the card has done all that it was given before the mark: true, or false: the display has taken the view away */
  async function cardDone(fence = markHere()) {
    const from = performance.now();
    do await new Promise((r) => { setTimeout(r, 4); }); while (!gone() && fence && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() - from < 5000);
    if (gone()) return false;
    gl.deleteSync(fence);
    return true;
  }
  /** what `now` has cut by `upto` moves of m (it, or the side before it), a little at a time. null: something else is asked of this one meanwhile */
  async function fieldSoon(m, upto, maxCells, rest) {
    const mine = now, on = () => !gone() && now === mine && inst === m.inst;
    mapped(m);
    want = { upto, frac: 0 };
    slowly = true;
    const given = [];
    try {
      // Several jobs lie ready for the card at once (JOBS): each waits behind what the view gives it meanwhile, and one small one at a time took a long program half a minute
      const steps = mapSteps();
      for (let from = performance.now(), more = true; more || given.length;) {
        more = more && !steps.next().done;
        if (more) given.push(markHere());
        if (given.length < JOBS && more) continue;
        if (given.length && (!await cardDone(given.shift()) || !on())) return null;
        if (performance.now() - from > 60) { await rest(); from = performance.now(); if (!on()) return null; }
      }
    } finally { slowly = false; if (!gone()) { useMap(); for (const f of given) gl.deleteSync(f); } }
    const w = Math.min(mapW, maxCells), h = Math.min(mapH, maxCells), into = gl.createBuffer(), px = new Uint8Array(w * h * 4);
    packDepth(w, h, into);
    if (!await cardDone()) return null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, into);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(into);
    await rest();
    return on() ? heightsOf(px, w, h) : null;
  }
  /** the map as heights, w x h cells of it at most; null: the display has taken the view away */
  function readField(maxCells) {
    const w = Math.min(mapW, maxCells), h = Math.min(mapH, maxCells), px = packDepth(w, h);
    return gone() ? null : heightsOf(px, w, h);                       // (what was read back then is nothing, not a height)
  }
  function heightsOf(px, w, h) {
    const z = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      z[i] = lo[2] + (px[o] / 255 + px[o + 1] / 65025 + px[o + 2] / 16581375 + px[o + 3] / 4228250625) * span[2];
    }
    return { lo: [...lo], span: [...span], w, h, z };
  }
  function target(upto, frac = 0) {
    want = { upto: Math.max(0, upto | 0), frac: Math.max(0, Math.min(1, Number(frac) || 0)) };
    if (!inst || !exactReady) return;
    const start = performance.now();
    const cut = traceTarget(inst, want.upto, want.frac);
    uptoPieces = cut.whole;
    part = cut.part;
    lastMs = performance.now() - start;
  }

  if (heights) { /* nothing to prepare */ } else if (!wait) prepareNow(); else setTimeout(() => { if (!begun && !gone()) prepareNow(); }, wait);

  return {
    get active() { return active && !!inst; },
    get inspection() { return active && dish != null; },
    /** can be drawn into a layer, with fewer rays (viewer.js); not the teeth's outlines, which use one of their own */
    get layered() { return active && !!inst && exactReady && !!tracerNow() && (dish == null || calm); },
    /** the ray tracer is there: before that the cuts are drawn from the height map */
    get traced() { return !!tracerNow(); },
    /** what the program cuts under the metal, in the picture of the cut: '' it is there, or there is none, 'coming': the shader for it is being built, 'missing': this display can't show it */
    get ledges() { return !active || !inst || !headed || against || (exactReady && able(true)) ? '' : able(true, failed) || (!exactReady && inst.count) ? 'missing' : 'coming'; },
    /** what the sides before this one cut, in the picture: '' it is there, or there is none, 'coming': the shader for it is being built, and until then the picture shows this side's cuts alone, 'missing': this display can't show it */
    get others() { return !active || !inst || !sides ? '' : !before || (!exactReady && inst.count) ? 'missing' : tracerNow() ? '' : able(false, failed) && (!headed || able(true, failed)) ? 'missing' : 'coming'; },
    /** COMPARE's colours, in the picture: '' they are there, or nothing is compared, 'coming': their shader is being built, 'missing': this display can't show them */
    get colours() { return !active || !inst || !against || (exactReady && tracerNow()) ? '' : (!exactReady && inst.count) || able(false, failed) ? 'missing' : 'coming'; },
    /** the shader that draws them is there, or will not come: whatever is drawn now. prepareOthers(): done when that is so */
    get othersReady() { return gone() || !!able(headed, built, true) || !!able(false, built, true) || (!!failed.before && (!headed || !!failed['heads before'])); },
    async prepareOthers() { for (const kind of headed ? ['heads before', 'before'] : ['before']) if (!this.othersReady && !failed[kind]) await prepare(kind).catch(() => {}); },
    /** there is more to show once the view is at rest: the tooth marks (setCalm) */
    get fine() { return active && calm && !!finishTex && !against; },
    setCalm(on) { calm = !!on; },
    get finished() { return !!finishTex; },
    /** how much there is to trace for each dot, about: only to be held against that of another program, or of another place in this one */
    get weight() { return now && now.load ? 3 + (before ? before.load : 0) + Math.max(0, now.load[Math.min(uptoPieces >> 8, now.load.length - 1)]) : 0; },
    /** what is drawn is not all of the cut, or only its heights: the kind of the ray tracer that shows it is still being built */
    get coming() { return active && !!inst && exactReady && (tracerNow() ? this.ledges === 'coming' : !(able(false, failed) && (!headed || able(true, failed)))); },
    /** a program with several holdings comes in a moment: what draws it is built meanwhile */
    expects() { if (gone() || heights) return; turns = true; prepareSoon(); },
    /** f() draws as the last picture was drawn, although there is something better by now */
    asBefore(f) { const there = !drawnBy || Object.values(built).includes(drawnBy); if (!there) return; again = true; edition += 1; try { f(); } finally { again = false; edition += 1; } },
    /** changes with whatever a layer shows, the view aside */
    get version() { return [edition, want.upto, want.frac, ...(tone === PLAIN ? [] : tone)].join('/'); },
    /** whose cuts have the colours of their tools, 0 to 1 each: own: how gray the ones of this side are, was: how coloured those of the k-th of the sides before are, rest: those of all others; null: as ever */
    setTone(q) { tone = q && (q.own || q.was || q.rest) ? [q.own, q.was, q.k, q.rest] : PLAIN; },
    setPeaks(enabled) { drawPeaks = enabled; },
    get flutesReady() { return !!built[teethKind()]; },
    prepareFlutes() {
      teethAsked = true;
      return prepare(teethKind());
    },
    /** the shader that holds the whole piece against the part, for a compare with `whole` (whole_compare.js) */
    get wholeReady() { return !!built.whole; },
    prepareWhole() { return prepare('whole'); },
    setActive(on) { active = !!on; },
    get size() { return [mapW, mapH]; },
    get lastMs() { return lastMs; },
    get exact() { return exactReady; },
    get exactMs() { return lastExactMs; },
    /** Retained for callers that previously forced a delayed refinement. */
    buildExactNow() { return exactReady; },
    /** how many moves are cut */
    get done() { return want.upto; },
    get moves() { return inst ? inst.first.length - 1 : 0; },
    get key() { return key; },
    /** the rectangle the height maps cover */
    get frame() { return inst ? { key, lo: [...lo], span: [...span], size: [mapW, mapH] } : null; },
    /** colour the stock by how it differs from the finished part ({tex, out, z: [low, span], tol}), or null. later: what is under the part is cut later on in
     *  the same program; whole: {tex, rects, low} (whole_compare.js) when all sides are cut */
    setCompare(c) { if (c || against) edition += 1; against = c; if (c && (headed || (!c.whole && !able(false)))) prepareNow(); },
    get drawsTool() {
      const s = spindle?.src.segments[want.upto];
      return !!finishTex && (!spinDivisor || (spinActive && s && s.type !== 'probe' &&
        spindle.src.toolProfiles?.[s.tool]?.shape !== 'tslot'));
    },
    spin(divisor, active, held) {
      spinDivisor = divisor;
      spinActive = active;
      spinHeld = held;
    },
    setFinish(src, overrides, scale, dishDegrees = null) {
      edition += 1;
      if (finishTex) gl.deleteTexture(finishTex);
      finishTex = null;
      spindle = null;
      dish = null;
      if (!src || !inst || !exactReady) return;
      let values;
      if (dishDegrees != null) {
        teethAsked = true;
        if (!tracerNow(true)) keep('teeth', link(VS_TRACE, textOf('teeth')));
        prepareNow();
        dish = Math.tan(dishDegrees*Math.PI/180);
        const result = fluteProgram(src,inst,overrides,scale);
        spindle = { src, overrides, turns: result.turns };
        values = result.data;
      } else {
        spindle = { src, overrides, turns: spindleTurns(src.segments, overrides) };
        values = finishData(src, inst, overrides, scale);
      }
      finishTex = dataTex(1024, values.length / 4096, gl.RGBA32F, gl.RGBA, values);
    },
    /** the view is taken away, or made anew: nothing here is used any more */
    get gone() { return gone(); },
    destroy() { dead = true; clearTimeout(asks); clearTimeout(idle); coming = now = inst = null; kept.clear(); active = false; },
    /** the ray tracer may begin (hold) */
    go() { if (!hold) return; hold = false; if (inst) prepareSoon(); else prepareNow(); },
    /** the height map is given back now, and not only after a while */
    rest() { clearTimeout(idle); if (!gone()) { dropMap(); dropPieces(); } },
    clear() { edition += 1; forget(); of = null; sides = false; exactReady = false; headed = false; key = ''; drawnFull = -1; },
    /** a program: {key, bounds, segments, toolTable, toolProfiles, before, turns: it has several holdings, of}. before: the program that cut the other side of
     *  the piece first, or a list of those that cut other sides of it, the same way, each with {rows, shift}: a point p of this program is at rows * p + shift in that one.
     *  of: what it is a holding of, any object: as long as the next one says the same, the ones before are kept, and one that comes back (the same object once more) is there at once */
    set(src) {
      const t0 = performance.now();
      if (heights || !src.of || src.of !== of) forget();
      of = src.of || null;
      let m = kept.get(src);
      if (!m) {
        const { m: made, steps } = coming && coming.m.src === src ? coming : madeOf(src);
        if (coming && coming.m === made) coming = null;
        through(steps);
        m = made;
        large.set(src, m.bytes);
      }
      kept.delete(src);
      kept.set(src, m);
      for (const [k, q] of kept) { if (q === m || taken() <= room) break; kept.delete(k); drop(q); }
      this.setFinish(null);
      if (mapOf && mapOf !== m.inst) dropPieces();
      now = m;
      fieldCache = part = null;       // another program can have as many cuts on the same block (two holes moved)
      key = src.key;
      mapped(m);
      ({ sides, before, exact: exactReady, pieces: pieceTex = null, bins: binTex = null, list: listTex = null, binSize = 0 } = m);
      headed = inst.heads || !!(before && before.heads);
      turns = !!src.turns;
      prepareSoon();
      lastExactMs = performance.now() - t0;
      target(want.upto, want.frac);
    },
    /** what is drawn is this program, too: somebody else gave it, under the same key */
    same(src) { if (!now) return; kept.delete(now.src); now.src = src; of = src.of || null; kept.set(src, now); },
    /** Programs of the same source that may be asked for next, the likeliest first: they are made meanwhile, for so many ms, and as long as there is room. -> is there more to do? */
    ahead(list, ms) {
      if (heights || !now || !of || gone()) return false;
      const until = performance.now() + ms;
      for (const src of list) {
        if (kept.has(src) || src.of !== of) continue;
        const fits = (n) => taken() + n <= room;
        if (large.has(src) && !fits(large.get(src))) continue;
        if (!coming || coming.m.src !== src) { stopComing(); coming = madeOf(src); }
        for (;;) {
          const { done } = coming.steps.next();
          if (!fits(coming.m.bytes)) { large.set(src, coming.m.bytes); stopComing(); break; }
          if (done) { large.set(src, coming.m.bytes); const m = coming.m; coming = null; kept.delete(now.src); kept.set(src, m); kept.set(now.src, now); break; }
          if (performance.now() >= until) return true;
        }
        if (performance.now() >= until) return true;
      }
      return false;
    },
    /** what is kept: {programs, bytes, coming: ahead() is at another one} */
    get kept() { return { programs: kept.size, bytes: taken(), coming: !!coming }; },
    target,
    reset() { drawnFull = -1; target(0); },
    /** the viewer's solid painter: {M, origin, w, h, keyDir, fillDir, viewDir}; rays: 1, 2 or 4 a pixel; layer: into a
     * picture with its share of the stock in alpha, instead of over what is there, and without the cutter (drawTool) */
    draw(f) {
      if (!active || !inst || gone()) return;
      const marks = !!finishTex && (!calm || !!f.fine), teeth = marks && dish != null, all = !teeth && against && against.whole && built.whole ? against.whole : null;
      const kind = all ? built.whole : tracerNow(teeth);
      if (!teeth && !all) drawnBy = kind;
      const exact = exactReady && !!kind, program = kind && kind.program;
      if (!exact) { updateMap(); if (!gridCount) makeGrid(); } else { usedAt[Object.keys(built).find((k) => built[k] === kind)] = (uses += 1); dropGrid(); }
      gl.viewport(0, 0, f.w, f.h);
      gl.bindVertexArray(vao);
      const u = exact ? kind.u : uShow;
      gl.useProgram(exact ? program : progShow);
      gl.uniformMatrix4fv(u.uMvp, false, f.M);
      gl.uniform3fv(u.uOrigin, f.origin);
      gl.uniform3fv(u.uLo, lo);
      gl.uniform3fv(u.uSpan, span);
      gl.uniform1f(u.uZ0, bounds.min[2]);
      gl.uniform1f(u.uZ1, bounds.max[2]);
      gl.uniform3fv(u.uKeyDir, f.keyDir);
      gl.uniform3fv(u.uFillDir, f.fillDir);
      gl.uniform3fv(u.uViewDir, f.viewDir);
      gl.uniform3fv(u.uUp, f.up || [0, 0, 1]);          // (of the room, where the piece is drawn turned: frameAt())
      gl.uniform3fv(u.uPal, palette);
      if (exact) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, finishTex || pieceTex);
        gl.uniform1i(u.uFinish, 0);
        gl.uniform1i(u.uShowFinish, marks ? 1 : 0);
        if (teeth) {
          gl.uniform1f(u.uDish, dish);
          gl.uniform1f(u.uRelief, calm ? 3 : 1);
          gl.uniform1i(u.uLipGroups,2);
          // A uniform bound avoids unrolling the whole contact solver
          // for each bisection on drivers that translate GLSL to HLSL.
          gl.uniform1i(u.uRefine, 24);
        }
        const pixel = 2 / (f.h * Math.hypot(f.M[1], f.M[5], f.M[9]));
        gl.uniform1f(u.uPixel, pixel);
        const outline = teeth && drawPeaks && !calm;
        gl.uniform1i(u.uRays, f.rays || (teeth && pixel < 0.0001 ? 1 : 4));
        if (teeth) {
          gl.uniform1i(u.uPackPeaks,outline);
        }
        if (teeth && this.onScale) this.onScale(pixel * f.h / Math.max(1,gl.canvas.clientHeight));
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, pieceTex);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, binTex);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, listTex);
        if (!teeth) {
          gl.uniform1i(u.uCompare, against ? 1 : 0);
          gl.uniform1i(u.uPartMap, 1);
          gl.uniform1i(u.uPartOut, 5);
          if (against) {
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, against.tex);
            gl.activeTexture(gl.TEXTURE5);
            gl.bindTexture(gl.TEXTURE_2D, against.out);
            gl.uniform2fv(u.uPartZ, against.z);
            gl.uniform1f(u.uTol, against.tol);
            gl.uniform1i(u.uLater, against.later ? 1 : 0);
          }
        }
        if (all) {
          gl.activeTexture(gl.TEXTURE9);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, all.tex);
          gl.uniform1i(u.uMaps, 9);
          gl.uniform4fv(u.uRect, all.rects);
          gl.uniform1fv(u.uLow, all.low);
        }
        gl.uniform4fv(u.uTone, tone);
        gl.uniform1i(u.uBefore, before ? before.all.length : 0);
        [[6, before ? before.pieces : pieceTex, u.uPieces2], [7, before ? before.bins : binTex, u.uBins2], [8, before ? before.list : listTex, u.uList2]].forEach(([n, tex, at]) => {
          gl.activeTexture(gl.TEXTURE0 + n);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.uniform1i(at, n);
        });
        if (before) {
          gl.uniformMatrix3fv(u.uTurn, false, before.all.flatMap((b) => [0, 1, 2].flatMap((c) => b.rows.map((r) => r[c]))));
          gl.uniform3fv(u.uShift, before.all.flatMap((b) => b.shift));
          gl.uniform2fv(u.uLo2, before.all.flatMap((b) => b.lo));
          gl.uniform1fv(u.uBinSize2, before.all.map((b) => b.size));
          gl.uniform4iv(u.uAt2, before.all.flatMap((b) => b.at));
        }
        gl.uniform1i(u.uPieces, 2);
        gl.uniform1i(u.uBins, 3);
        gl.uniform1i(u.uList, 4);
        gl.uniform1f(u.uBinSize, binSize);
        gl.uniform1i(u.uUpto, uptoPieces);
        gl.uniform1i(u.uPartOn, part && !isLift(inst, uptoPieces) ? 1 : 0);   // a lift still moves the cutter
        if (part) {
          gl.uniform4f(u.uPartA, part[0], part[1], part[2], part[6]);
          gl.uniform4f(u.uPartB, part[3], part[4], part[5], part[7]);
          gl.uniform3f(u.uPartArc, part[11], part[12], part[13]);
          gl.uniform4f(u.uPartC, part[8], part[9], part[10], part[14]);
        }
        const l = gl.getAttribLocation(program, 'aP');
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.enableVertexAttribArray(l);
        gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 8, 0);
        gl.vertexAttribDivisor(l, 0);
        if (outline) {
          if (!peaks) peaks = createPeakLines(gl,link,floatPeaks);
          peaks.begin(f.w,f.h);
        } else if (f.layer) {
          gl.enable(gl.BLEND);
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);          // (over what stands behind it, when it is drawn in several places)
        } else {
          gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
          gl.colorMask(true, true, true, false);
        }
        // in stripes, each a job of its own (f.pieces; f.rows: only these rows, [from, how many])
        const [y0, high] = f.rows || [0, f.h], step = Math.max(1, Math.ceil(high / (f.pieces || 1))), cuts = step < high;
        if (cuts || f.spots) gl.enable(gl.SCISSOR_TEST);
        // (f.spots: only these places, [x, y, w, h])
        if (f.spots) for (const q of f.spots) { gl.scissor(...q); gl.drawArrays(gl.TRIANGLES, 0, 6); } else for (let y = 0; y < high; y += step) {
          if (cuts) gl.scissor(0, y0 + y, f.w, Math.min(step, high - y));
          gl.drawArrays(gl.TRIANGLES, 0, 6);
          if (cuts) gl.flush();
        }
        if (cuts || f.spots) gl.disable(gl.SCISSOR_TEST);
        if (outline) peaks.composite();
        if (all) { gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); }
        gl.colorMask(true, true, true, true);
        gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        gl.disable(gl.BLEND);
      } else {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, depthTex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, tagTex);
        gl.uniform1i(uShow.uDepth, 0);
        gl.uniform1i(uShow.uTag, 1);
        // a rapid through metal is red. While the exact picture is still to come this one says nothing of it, and never where what other sides have cut is not in it: a rapid down into their bore goes through no metal
        gl.uniform1i(uShow.uRed, !sides && (!exactReady || !!able(false, failed)) ? 1 : 0);
        gl.uniform2f(uShow.uTexel, 1 / texW, 1 / texH);
        gl.uniform2f(uShow.uCell, cellUv[0], cellUv[1]);
        const l = gl.getAttribLocation(progShow, 'aGrid');
        gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
        gl.enableVertexAttribArray(l);
        gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 12, 0);
        gl.vertexAttribDivisor(l, 0);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.0, 1.0);
        gl.drawElements(gl.TRIANGLES, gridCount, gl.UNSIGNED_INT, 0);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      for (const u of [gl.TEXTURE8, gl.TEXTURE7, gl.TEXTURE6, gl.TEXTURE5, gl.TEXTURE4, gl.TEXTURE3, gl.TEXTURE2, gl.TEXTURE1, gl.TEXTURE0]) {
        gl.activeTexture(u);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
      gl.bindVertexArray(null);
      if (!f.layer) this.drawTool(f);
    },
    /** the turning cutter, where there is one */
    drawTool(f) {
      if (spindle && spinActive && spinDivisor && uptoPieces < inst.count) {
        const k = want.upto, segment = spindle.src.segments[k];
        if (!segment || segment.type === 'probe') return;
        const profile = spindle.src.toolProfiles?.[segment.tool];
        if (profile?.shape === 'tslot') return;
        const flutes = spindle.overrides.get(segment.tool)?.flutes || profile?.flutes || DEFAULT_FLUTES;
        const s = uptoPieces * PIECE;
        const tip = part ? part.subarray(3, 6) : inst.data.subarray(s, s+3);
        const turns = rotationAt(spindle.turns, k, want.frac, spinDivisor);
        if (!cutter) cutter = createCutter(gl, link);
        const wear = dish == null ? 0 : wearDepth(spindle.overrides.get(segment.tool),profile);
        cutter(f, inst.data.subarray(s+6, s+10), tip, turns, flutes, spinHeld, dish || 0, wear);
      }
    },
    /** tests: the cut heights at world points [[x, y], ...] (reads the whole map back) */
    heightsAt(points) {
      if (!inst) return [];
      updateMap();
      const px = gone() ? null : packDepth(texW, texH);
      if (!px || gone()) return [];
      return points.map(([x, y]) => {
        const i = Math.min(texW - 1, Math.max(0, Math.floor(((x - lo[0]) / span[0]) * texW)));
        const j = Math.min(texH - 1, Math.max(0, Math.floor(((y - lo[1]) / span[1]) * texH)));
        const o = (j * texW + i) * 4;
        const d = px[o] / 255 + px[o + 1] / 65025 + px[o + 2] / 16581375 + px[o + 3] / 4228250625;
        return lo[2] + d * span[2];
      });
    },
    /** the piece as its first side left it, for part_piece.js; null when this is a first side, or that one isn't here */
    get piece() { const field = sideBefore(), o = field && now.over; return o ? { ...field, rows: o.rows, shift: o.shift, bottom: o.bounds.min[2] } : null; },
    /** the block, {min, max}: the height map below reaches under it */
    get bounds() { return bounds; },
    /** The cut surface as a coarse top-down height map for picking (the viewer turns the view
     *  about the point under the pointer): {lo, span, w, h, z} in world units, z[j * w + i] the
     *  height of cell (i, j). Read back once and kept until the cut changes. null: there is no program, or
     *  the display has taken the view away. roughly: what the opposite side cut right through is left out, as long as nobody has asked for that side */
    /** All of the cut as heightField() has it, for somebody who can wait: the card draws a little of it at a time, and is asked for it when it is done, so that neither the page nor the view stands still
     *  meanwhile. rest(): done when the page has had its turn. null: there is none, or this was given something else to do before it was done. Only for one that draws no picture (heights) */
    async heightFieldSoon(maxCells, rest) {
      if (!inst || gone()) return null;
      const m = now, all = m.inst.first.length - 1;
      if (m.over && m.field === undefined) { const q = { src: m.over, ...through(shapeSteps(m.over)) }, f = await fieldSoon(q, q.inst.first.length - 1, 1024, rest); if (!f) return null; m.field = f; }
      if (now !== m) return null;
      const field = await fieldSoon(m, all, maxCells, rest);
      return field && m.field ? cutThrough(field, m.field, m.over) : field;
    },
    heightField(maxCells = 512, roughly = false) {
      if (!inst || gone()) return null;
      const w = Math.min(mapW, maxCells), h = Math.min(mapH, maxCells), at = Math.min(want.upto, inst.first.length - 1), frac = at < inst.first.length - 1 ? want.frac : 0;
      const first = roughly && !now.field ? null : sideBefore(), k = [at, frac, w, h, !!first, ...lo, ...span].join();
      if (fieldCache && fieldCache.k === k) return fieldCache.field;
      updateMap();
      const field = readField(maxCells);
      if (!field) return null;
      fieldCache = { k, field: first ? cutThrough(field, first, now.over) : field };
      return fieldCache.field;
    },
  };
}
