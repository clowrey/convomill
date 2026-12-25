// part_shared.js - several parts out of one plate, with one slot between two of them (part_copies.js). Each is gone round in
// it: where the neighbour's way round has been already, on its left and in front, the cutter would go through air. That is
// taken out of the way round the later one. What still takes metal off stays as it was, the same way round and as deep; only
// down a ramp it need not go, as it comes into each layer from the slot that is there.
// Lengths are inches. No page here.
import { spend } from '../part_effort.js';

const TAU = 2 * Math.PI;
const CELL = 0.004, RIM = 0.008;   // the map of what is cut, and how much may still stand at the cutter's edge: the finishing cut takes it
const STEP = 0.02, LEAD = 0.06;    // how fine the way is looked at, and how long before the metal it is down again
const RAPID = 200, TURN = 0.02;    // in/min, and the minutes that going up, stopping and starting take

/** a path's moves as pieces, each from a to b: {g, f, a, b, cx, cy, a0, w} ([x, y, z]; null: not known yet) */
function piecesOf(path) {
  let at = [null, null, null];
  return path.map((m) => {
    const a = at, b = [m.x ?? a[0], m.y ?? a[1], m.z ?? a[2]], p = { g: m.g, f: m.f, a, b };
    at = b;
    if (m.g > 1) {
      p.a0 = Math.atan2(a[1] - m.cy, a[0] - m.cx);
      p.w = Math.atan2(b[1] - m.cy, b[0] - m.cx) - p.a0;
      if (m.g === 3) while (p.w <= 1e-9) p.w += TAU; else while (p.w >= -1e-9) p.w -= TAU;
      Object.assign(p, { cx: m.cx, cy: m.cy, r: Math.hypot(a[0] - m.cx, a[1] - m.cy) });
    }
    p.long = m.g ? Math.hypot(p.r ? p.r * p.w : Math.hypot(b[0] - a[0], b[1] - a[1]), b[2] - a[2]) : 0;
    return p;
  });
}
const on = (p, t) => { const z = p.a[2] + (p.b[2] - p.a[2]) * t; return t >= 1 ? p.b : t <= 0 ? p.a : p.g > 1 ? [p.cx + p.r * Math.cos(p.a0 + p.w * t), p.cy + p.r * Math.sin(p.a0 + p.w * t), z] : [p.a[0] + (p.b[0] - p.a[0]) * t, p.a[1] + (p.b[1] - p.a[1]) * t, z]; };

/** the heights this way round leaves in a rectangle beside the part: at(x, y), Infinity outside of it */
function strip(pieces, R, [x0, y0, x1, y1], top) {
  const W = Math.ceil((x1 - x0) / CELL), H = Math.ceil((y1 - y0) / CELL), map = new Float32Array(W * H).fill(top);
  let looks = W * H / 8;
  for (const p of pieces) {
    if (!p.g || Math.min(p.a[2], p.b[2]) >= top) continue;
    const n = Math.max(1, Math.ceil(p.long / Math.min(0.025, 0.1 * R)));
    for (let k = 0; k <= n; k++) {
      const [x, y, z] = on(p, k / n);
      if (x < x0 - R || x > x1 + R || y < y0 - R || y > y1 + R) continue;
      for (let j = Math.max(0, Math.ceil((y - R - y0) / CELL - 0.5)), q = Math.min(H - 1, Math.floor((y + R - y0) / CELL - 0.5)); j <= q; j++) {
        const half = Math.sqrt(Math.max(0, R * R - (y0 + (j + 0.5) * CELL - y) ** 2)), to = Math.min(W - 1, Math.floor((x + half - x0) / CELL - 0.5));
        const from = Math.max(0, Math.ceil((x - half - x0) / CELL - 0.5));
        looks += 3 + Math.max(0, to - from);
        for (let c = j * W + from; c <= j * W + to; c++) if (map[c] > z) map[c] = z;
      }
    }
  }
  spend(looks);
  return (x, y) => { const i = Math.floor((x - x0) / CELL), j = Math.floor((y - y0) / CELL); return i < 0 || j < 0 || i >= W || j >= H ? Infinity : map[j * W + i]; };
}
/** places all over a round cutter, those at its edge first and closer together */
function disc(R) {
  const out = [[0, 0]];
  for (let n = Math.ceil(R / 0.02), k = n; k > 0; k--) for (let i = 0, m = Math.ceil(TAU * R * k / n / (k === n ? 0.01 : 0.02)); i < m; i++) out.push([R * k / n * Math.cos(TAU * i / m), R * k / n * Math.sin(TAU * i / m)]);
  return out;
}

const known = new WeakMap();       // by the way itself: with other tools for the rest of the part it is the very same list of moves again, and this takes seconds
/**
 * The way round a part (path) without what its neighbours have cut before it. o: {R: the cutter's radius, box: the part's {x0, y0, x1, y1},
 *   step: [x, y] from one part to the next, gap: [x, y] between them, n: [x, y]: how many there are, top: the metal's, clear, feed}
 * -> {left, front, both}: for a part with a neighbour on its left, in front of it, or both; null where there is nothing to gain
 */
export function withoutShared(path, o) {
  const key = JSON.stringify(o);
  if (!known.has(path)) known.set(path, new Map());
  if (!known.get(path).has(key)) known.get(path).set(key, ways(path, o));
  return { ...known.get(path).get(key) };
}
function ways(path, o) {
  const pieces = piecesOf(path), b = o.box;
  const left = o.n[0] > 1 ? strip(pieces, o.R, [b.x1, b.y0 - o.gap[1], b.x1 + o.gap[0], b.y1 + o.gap[1]], o.top) : null, front = o.n[1] > 1 ? strip(pieces, o.R, [b.x0 - o.gap[0], b.y1, b.x1 + o.gap[0], b.y1 + o.gap[1]], o.top) : null;
  return { left: left && without(path, pieces, left, null, o), front: front && without(path, pieces, null, front, o), both: left && front && without(path, pieces, left, front, o) };
}
/** left, front: the heights that neighbour's way round leaves, as strip() gives them; null: there is none */
function without(path, pieces, left, front, o) {
  const b = o.box, [px, py] = o.step;
  let looks = 0;
  const cut = (x, y, z) => (left !== null && left(x + px, y) <= z) || (front !== null && front(x, y + py) <= z);
  const free = (places, x, y, z) => { for (const p of places) { looks += 4; if (!cut(x + p[0], y + p[1], z + 1.5e-3)) return false; } return true; };
  const inner = disc(o.R - RIM), whole = disc(o.R + 0.003), edge = disc(o.R - 0.001), near = (x, y) => (left && x < b.x0) || (front && y < b.y0);
  /** a place beside the way, at the height it goes on at, where the cutter can come down quickly */
  const landing = (p, t) => {
    const [x, y, z] = on(p, t), [u, v] = [-0.01, 0.01].map((d) => on(p, Math.max(0, Math.min(1, t + d)))), l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1, side = [-(v[1] - u[1]) / l, (v[0] - u[0]) / l];
    for (const d of [0, 0.015, -0.015, 0.03, -0.03, 0.05, -0.05, 0.08, -0.08]) { const q = [x + side[0] * d, y + side[1] * d]; if (free(whole, ...q, z)) return [...q, z]; }
    return null;
  };

  /** is all under the cutter at this place gone, by a neighbour or by what this way itself has cut before its stretch k? */
  const gone = (k, x, y, z) => {
    let mine = null;
    for (const p of edge) {
      const [u, v] = [x + p[0], y + p[1]];
      looks += 4;
      if (cut(u, v, z + 1.5e-3)) continue;
      if (!mine) looks += 20 * k;
      mine ||= bits.slice(0, k).filter((q) => !q.out && !q.rapid).flatMap((q) => [q.s, (q.s + q.t) / 2, q.t].map((t) => on(q.p, t))).filter((q) => q[2] <= z + 1.5e-3 && Math.hypot(q[0] - x, q[1] - y) < 2 * o.R);
      looks += mine.length / 2;
      if (!mine.some((q) => Math.hypot(q[0] - u, q[1] - v) <= o.R + 1e-4)) return false;
    }
    return true;
  };

  // the way in short stretches, and which of them take nothing off
  let bits = [];
  pieces.forEach((p, i) => {
    if (!p.g) { bits.push({ i, p, rapid: true }); return; }
    const n = Math.max(1, Math.ceil(p.long / STEP)), air = Array.from({ length: n + 1 }, (_v, k) => { const [x, y, z] = on(p, k / n); return near(x, y) && free(inner, x, y, z); });
    for (let k = 0; k < n; k++) bits.push({ i, p, s: k / n, t: (k + 1) / n, long: p.long / n, air: air[k] && air[k + 1] });
  });
  bits = fromTheSlot(bits, landing);
  // runs of them are left out where that is sooner done; the last bit of a run stays when metal comes after it
  for (let k = 0; k < bits.length; k++) {
    if (!bits[k].air) continue;
    let e = k;
    while (e < bits.length && bits[e].air) e += 1;
    let to = e, land = null;
    if (e < bits.length && !bits[e].rapid) {
      for (let back = 0; to > k && back < LEAD; to -= 1) back += bits[to - 1].long;
      while (to > k && !(land = landing(bits[to].p, bits[to].s))) to -= 1;
    }
    let long = 0, low = Infinity;
    for (let q = k; q < to; q++) { long += bits[q].long; low = Math.min(low, bits[q].p.a[2], bits[q].p.b[2]); }
    if (long / (0.7 * o.feed) > (2 * (o.clear - low) + long) / RAPID + TURN) { for (let q = k; q < to; q++) bits[q].out = true; if (land) bits[to].land = land; }
    k = e - 1;
  }
  if (!bits.some((q) => q.out)) { spend(looks); return null; }

  const out = [];
  let at = null, wait = [], less = false;        // where the tool is, null: elsewhere than the way says; the quick moves since it was cut with last; something is left out already
  const up = () => { if (out.length) out.push({ g: 0, z: o.clear }); };
  for (let k = 0; k < bits.length; k++) {
    const q = bits[k];
    if (q.rapid) { wait.push(path[q.i]); continue; }
    if (q.out) { at = null; wait = []; less = true; continue; }
    const from = on(q.p, q.s);
    // as they were, when they begin above everything or where the tool is
    if (q.fresh) { at = null; wait = []; }
    const over = wait.some((m) => m.x !== undefined), same = wait.length && (at || (over && (!out.length || wait[0].z >= o.clear - 1e-9)));
    // (down beside the neighbour's slot: its edge is no wall as straight as this one's own way would have made it, and a hair of metal may stand there)
    const thin = same && over && less && near(from[0], from[1]) && !gone(k, ...from);
    if (same && !thin) out.push(...wait);
    else if (!at || thin) {
      const l = q.land || (thin && landing(q.p, q.s)) || from, slow = thin && l === from;
      up();
      out.push({ g: 0, x: l[0], y: l[1] }, { g: 0, z: slow ? Math.max(l[2], o.top + 0.02) : l[2] });
      if (slow && l[2] < o.top + 0.02) out.push({ g: 1, z: l[2], f: 'down' });
      if (Math.hypot(l[0] - from[0], l[1] - from[1]) > 1e-9) out.push({ g: 1, x: from[0], y: from[1], f: 'cut' });
    }
    if (q.join) out.push({ g: 1, x: from[0], y: from[1], z: from[2], f: q.p.f });
    wait = [];
    let e = k;
    while (e + 1 < bits.length && bits[e + 1].i === q.i && bits[e + 1].s === bits[e].t && !bits[e + 1].out && !bits[e + 1].fresh) e += 1;
    if (!q.s && bits[e].t === 1) out.push(path[q.i]);
    else {
      const to = on(q.p, bits[e].t), m = { g: q.p.g, x: to[0], y: to[1], f: q.p.f, ...(q.p.g > 1 ? { cx: q.p.cx, cy: q.p.cy } : {}) };
      if (q.p.a[2] !== q.p.b[2]) m.z = to[2];
      out.push(m);
    }
    at = q.p.b;
    k = e;
  }
  if (wait.length) out.push(...(at ? wait : [{ g: 0, z: o.clear }]));
  spend(looks);
  return out;
}

/**
 * Down to each layer the first way round goes along a ramp, and then once all the way round. Where some of that is a slot already, it
 * begins there instead, as deep as it goes: the ramp is not needed, and the way round is the same from another place on.
 * bits: the way in stretches; landing(p, t): where the cutter can come down
 */
function fromTheSlot(bits, landing) {
  const out = [];
  for (let k = 0; k < bits.length; k++) {
    if (bits[k].rapid) { out.push(bits[k]); continue; }
    let e = k;
    while (e < bits.length && !bits[e].rapid) e += 1;
    const way = bits.slice(k, e), now = () => { out.push(...way); k = e - 1; };
    const first = way[0], [ex, ey, ez] = on(way[way.length - 1].p, way[way.length - 1].t), start = (q) => on(q.p, q.s);
    if (first.p.f !== 'ramp' || first.s || !(start(first)[2] > ez + 0.02)) { now(); continue; }
    // where the last time round begins: it ends there too
    let long = 0, near = -1, least = 0.03;
    for (let q = way.length - 1; q > 0; q--) { long += way[q].long; const [x, y, z] = start(way[q]), d = Math.hypot(x - ex, y - ey); if (long > 1 && d < least && Math.abs(z - ez) < 3e-3) { least = d; near = q; } else if (near >= 0 && d > 0.1) break; }
    if (near < 0) { now(); continue; }
    // of what is a slot already the longest stretch: it begins a little before that ends
    const round = way.slice(near), n = round.length, air = (q) => round[(q + n) % n].air;
    let best = null;
    for (let q = 0; q < n; q++) if (air(q) && !air(q + 1)) { let m = 0, l = 0; while (m < n && air(q - m)) { l += round[(q - m + n) % n].long; m += 1; } if (!best || l > best.l) best = { q, l, m }; }
    if (!best || best.l < 3 * LEAD) { now(); continue; }
    let back = 0, m = 0, land = null;
    for (; m < best.m && back < LEAD; m += 1) back += round[(best.q - m + n) % n].long;
    for (; m < best.m && !(land = landing(round[(best.q - m + n) % n].p, round[(best.q - m + n) % n].s)); m += 1);
    if (!land) { now(); continue; }
    const at = (best.q - m + n) % n;
    out.push({ ...round[at], air: false, fresh: true, land }, ...round.slice(at + 1), ...(at ? [{ ...round[0], join: true }, ...round.slice(1, at)] : []));
    k = e - 1;
  }
  return out;
}
