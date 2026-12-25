// measure.mjs - does a program make the part an example asks for?
//
// The example says what the finished part is ("part", below), independent of any model an assistant made.
// The program's moves are followed one by one: how deep they cut at a place is worked out exactly, without
// a grid, so a wall is held to the same few thousandths on every part. So this finds what the page's own
// check can't: a part that matches the assistant's model but not the request.
// It also finds rapid moves through metal still standing, and cuts far below the block.
//
//   part: {units: "inch"|"mm", stock: [x, y, z], features: [...]}
// Positions are from the block's left front corner (X right, Y back); depths are down from its top; no
// depth (or null) means through. Features, cut in this order:
//   {type: "hole", at: [[x, y], ...], dia, depth?, cbore?: {dia, depth}, csink?: {dia, angle}}
//                                                    depth: at the full diameter; csink dia: at the surface the hole is in
//   {type: "pocket", center: [x, y], size: [w, h], r?, depth?, angle?}   r: largest corner radius asked for
//   {type: "slot", from: [x, y], to: [x, y], width, depth?}              round ends; from, to: their centres
//   {type: "ring", center: [x, y], outer, inner, depth}                  a round groove, by its two diameters
//   {type: "step", sides: ["left"|"right"|"front"|"back", ...], width, depth}   an edge cut lower
//   {type: "face", depth}                                                the whole top taken down
//   {type: "outside", center, size, r?, depth?} | {type: "outside", center, dia, depth?}   all but this is cut away
//   {type: "chamfer"|"note", text}                                       said, not measured
import { normalizeToolProfile } from '../../simulator/metal/stock_sim.js';

export const TYPES = ['hole', 'pocket', 'slot', 'ring', 'step', 'face', 'outside', 'chamfer', 'note'];
const WALL = 0.0035;           // inches a wall may be out of place, about
const FLOOR = 0.005;           // and a floor
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const xy = (p) => Array.isArray(p) && p.length === 2 && p.every(num);
const rad = (a) => (a * Math.PI) / 180;

/** what is wrong with a part's description: [] when it can be measured */
export function partErrors(part) {
  const bad = [];
  if (!part || !['inch', 'mm'].includes(part.units)) return ['units must be "inch" or "mm"'];
  if (!Array.isArray(part.stock) || part.stock.length !== 3 || !part.stock.every((v) => num(v) && v > 0)) return ['stock must be three sizes'];
  const [X, Y, Z] = part.stock;
  const e = part.units === 'mm' ? 0.05 : 0.002;
  if (!Array.isArray(part.features) || !part.features.length) bad.push('no features');
  (part.features || []).forEach((f, i) => {
    const say = (m) => bad.push(`feature ${i + 1} (${f.type}): ${m}`);
    const inside = (p, m = 0) => p[0] > m - e && p[1] > m - e && p[0] < X - m + e && p[1] < Y - m + e;
    if (!TYPES.includes(f.type)) { say('unknown type'); return; }
    if (f.depth != null && !(num(f.depth) && f.depth > 0 && f.depth <= Z + e)) say(`depth ${f.depth} is not in the block`);
    if (f.type === 'hole') {
      if (!Array.isArray(f.at) || !f.at.length || !f.at.every(xy)) say('at must be a list of [x, y]');
      else if (!f.at.every((p) => inside(p))) say('a hole is outside the block');
      if (!(num(f.dia) && f.dia > 0)) say('dia missing');
      if (f.cbore && !(f.cbore.dia > f.dia && f.cbore.depth > 0 && f.cbore.depth < Z)) say('cbore needs a dia above the hole\'s and a depth');
      if (f.csink && !(f.csink.dia > f.dia && f.csink.angle > 0)) say('csink needs a dia above the hole\'s and an angle');
    } else if (f.type === 'pocket') {
      if (!xy(f.center) || !xy(f.size) || !f.size.every((v) => v > 0)) say('center and size missing');
      else if (!inside(f.center)) say('its middle is outside the block');
      if (f.r != null && !(num(f.r) && f.r >= 0 && f.r <= Math.min(...f.size) / 2 + e)) say('r does not fit');
    } else if (f.type === 'slot') { if (!xy(f.from) || !xy(f.to) || !(f.width > 0)) say('from, to and width missing');
    } else if (f.type === 'ring') { if (!xy(f.center) || !(f.outer > f.inner && f.inner > 0) || f.depth == null) say('center, outer, inner and depth missing');
    } else if (f.type === 'step') { if (!Array.isArray(f.sides) || !f.sides.length || !f.sides.every((s) => ['left', 'right', 'front', 'back'].includes(s)) || !(f.width > 0) || f.depth == null) say('sides, width and depth missing');
    } else if (f.type === 'face') { if (f.depth == null) say('depth missing');
    } else if (f.type === 'outside') { if (!xy(f.center) || !(f.dia > 0 || xy(f.size))) say('center and dia or size missing');
    } else if (!f.text) say('text missing');
  });
  return bad;
}

const roundRect = (dx, dy, w, h, r) => {       // distance outside a rectangle with round corners (below 0: inside)
  const qx = Math.abs(dx) - w / 2 + r;
  const qy = Math.abs(dy) - h / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const slotOff = (f, x, y) => {                 // distance from a slot's centre line
  const [ax, ay] = f.from;
  const [bx, by] = [f.to[0] - ax, f.to[1] - ay];
  const t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1)));
  return Math.hypot(x - ax - bx * t, y - ay - by * t);
};
const turned = (f, x, y) => {                  // a place in the feature's own directions, from its middle
  const a = rad(f.angle || 0);
  const [dx, dy] = [x - f.center[0], y - f.center[1]];
  return [dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a)];
};
/** how deep one feature goes at (x, y): {d, more, loose}; more: a drill's point may go this much deeper;
 *  loose: the request leaves it open. top(p): the finished surface around a hole there */
function oneAt(part, f, x, y, corner, top) {
  const [X, Y, Z] = part.stock;
  const deep = f.depth == null ? Z : Math.min(Z, f.depth);
  const mm = part.units === 'mm' ? 25.4 : 1;
  const none = { d: 0, more: 0, loose: false };
  if (f.type === 'face') return { ...none, d: deep };
  if (f.type === 'hole') {
    let best = none;
    for (const p of f.at) {
      const d = Math.hypot(x - p[0], y - p[1]);
      if (d < f.dia / 2) {
        // a drill leaves its point below the full diameter; holes over an inch are milled
        const more = f.depth != null && f.dia <= 1.02 * mm ? (f.dia / 2 - d) / Math.tan(rad(59)) : 0;
        if (deep > best.d) best = { d: deep, more, loose: false };
      }
      if (f.cbore && d < f.cbore.dia / 2 && f.cbore.depth > best.d) best = { ...none, d: f.cbore.depth };
      if (f.csink && d < f.csink.dia / 2) { const s = top(f, p) + (f.csink.dia / 2 - d) / Math.tan(rad(f.csink.angle / 2)); if (s > best.d) best = { ...none, d: Math.min(Z, s) }; }
    }
    return best;
  }
  if (f.type === 'pocket' || (f.type === 'outside' && f.size)) {
    const [u, v] = turned(f, x, y);
    const [w, h] = f.size;
    const sharp = roundRect(u, v, w, h, 0) < 0;
    const least = Math.min(corner, w / 2, h / 2);
    const r = f.r == null ? least : f.r;
    const inside = roundRect(u, v, w, h, r) < 0;
    if (f.type === 'pocket') {
      if (inside) return { ...none, d: deep };
      if (!sharp) return none;
      // an inside corner may have any radius up to the one asked for; a side on the block's edge is open
      const e = 0.002 * mm;
      const c = [f.center[0] + Math.sign(x - f.center[0]) * w / 2, f.center[1] + Math.sign(y - f.center[1]) * h / 2];
      if (!f.angle && (c[0] < e || c[0] > X - e || c[1] < e || c[1] > Y - e)) return { ...none, d: deep };
      return { ...none, loose: true };
    }
    if (!sharp || (f.r != null && !inside)) return { ...none, d: deep };
    return inside ? none : { ...none, loose: true };
  }
  if (f.type === 'outside') return Math.hypot(x - f.center[0], y - f.center[1]) >= f.dia / 2 ? { ...none, d: deep } : none;
  if (f.type === 'slot') return slotOff(f, x, y) < f.width / 2 ? { ...none, d: deep } : none;
  if (f.type === 'ring') { const d = Math.hypot(x - f.center[0], y - f.center[1]); return d < f.outer / 2 && d >= f.inner / 2 ? { ...none, d: deep } : none; }
  if (f.type === 'step') return (f.sides.includes('left') && x < f.width) || (f.sides.includes('right') && x > X - f.width) || (f.sides.includes('front') && y < f.width) || (f.sides.includes('back') && y > Y - f.width) ? { ...none, d: deep } : none;
  return none;
}
/** depth asked for at (x, y), in the part's units: {depth, more, loose} */
export function wantedAt(part, x, y, corner = 0) {
  const mm = part.units === 'mm' ? 25.4 : 1;
  // what faces, steps, pockets and wider holes took off around a hole: its countersink starts there
  const top = (h, p) => part.features.reduce((s, g) => {
    if (g === h || g.depth == null || (g.type === 'hole' && g.dia <= h.dia)) return s;
    return Math.max(s, oneAt(part, g.type === 'hole' ? { ...g, csink: null, cbore: null } : g, p[0], p[1], corner, () => 0).d);
  }, 0);
  let out = { depth: 0, more: 0, loose: false };
  for (const f of part.features) {
    const o = oneAt(part, f, x, y, corner, top);
    if (o.d > out.depth + 1e-9 * mm) out = { depth: o.d, more: o.more, loose: out.loose || o.loose };
    else if (o.loose) out.loose = true;
  }
  if (out.loose && out.depth >= part.stock[2]) out.loose = false;
  return out;
}

/** The program's moves on the block, to be asked how deep they cut at a place (inches, from the block's corner, up from its top). */
function movesOn(program, size, zero) {
  const N = 48;
  const cell = [size[0] / N, size[1] / N];
  const bins = Array.from({ length: N * N }, () => []);
  const list = [];
  const tools = new Map();
  const tool = (n) => {
    if (!tools.has(n)) {
      const p = normalizeToolProfile((program.tool_profiles || {})[String(n)] || { diameter: (program.tool_table || {})[n] }, 0.25);
      const R = p.diameter / 2;
      const tan = Math.tan(rad(p.tipAngle / 2));
      // how far above the tip the tool's edge is at d from its middle
      const lift = p.shape === 'ball' ? (d) => R - Math.sqrt(Math.max(0, R * R - d * d))
        : p.shape === 'bull' ? (d) => (d <= R - p.cornerRadius ? 0 : p.cornerRadius - Math.sqrt(Math.max(0, p.cornerRadius ** 2 - (d - R + p.cornerRadius) ** 2)))
          : p.shape === 'drill' || p.shape === 'chamfer' ? (d) => Math.max(0, d - p.tipDia / 2) / tan : null;
      tools.set(n, { R, lift, tip: lift ? lift(R) : 0 });
    }
    return tools.get(n);
  };
  const add = (a, b, s) => {
    const t = tool(s.tool);
    const m = { a, b, t, rapid: s.type === 'rapid', line: s.line, no: list.length };
    list.push(m);
    if (Math.min(a[2], b[2]) >= 0) return;
    const lo = [0, 1].map((i) => Math.floor((Math.min(a[i], b[i]) - t.R) / cell[i]));
    const hi = [0, 1].map((i) => Math.floor((Math.max(a[i], b[i]) + t.R) / cell[i]));
    m.over = lo[0] < N && lo[1] < N && hi[0] >= 0 && hi[1] >= 0;
    for (let j = Math.max(0, lo[1]); j <= Math.min(N - 1, hi[1]); j += 1) for (let i = Math.max(0, lo[0]); i <= Math.min(N - 1, hi[0]); i += 1) bins[j * N + i].push(m);
  };
  for (const s of program.result.segments) {
    const [a, b] = [s.start, s.end].map((p) => [p[0] + zero[0], p[1] + zero[1], p[2] + zero[2] - size[2]]);
    const arc = s.arc && s.arc[2] > 0 ? [s.arc[0] + zero[0], s.arc[1] + zero[1], s.arc[2]] : null;
    const half = arc ? Math.min(1, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 / arc[2]) : 0;
    const parts = arc ? Math.ceil(Math.sqrt((arc[2] * (1 - Math.sqrt(1 - half * half))) / 0.0003)) : 1;      // chords this close to the arc
    if (parts <= 1) { add(a, b, s); continue; }
    const from = Math.atan2(a[1] - arc[1], a[0] - arc[0]);
    let turn = Math.atan2(b[1] - arc[1], b[0] - arc[0]) - from;
    turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
    let p = a;
    for (let i = 1; i <= parts; i += 1) {
      const w = from + (turn * i) / parts;
      const q = i === parts ? b : [arc[0] + arc[2] * Math.cos(w), arc[1] + arc[2] * Math.sin(w), a[2] + ((b[2] - a[2]) * i) / parts];
      add(p, q, s);
      p = q;
    }
  }
  /** height of the metal at (x, y) after the moves before number `upto`: 0 is the block's top */
  const height = (x, y, upto = Infinity) => {
    const c = Math.min(N - 1, Math.max(0, Math.floor(y / cell[1]))) * N + Math.min(N - 1, Math.max(0, Math.floor(x / cell[0])));
    let z = 0;
    for (const m of bins[c]) {
      if (m.no >= upto) break;
      if (Math.min(m.a[2], m.b[2]) >= z) continue;
      const [ux, uy, uz] = [m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]];
      const [px, py] = [x - m.a[0], y - m.a[1]];
      const L = ux * ux + uy * uy;
      const R2 = m.t.R * m.t.R;
      let t0 = 0;
      let t1 = 1;
      if (L < 1e-14) { if (px * px + py * py > R2) continue; } else {
        const k = (px * ux + py * uy) / L;
        const off = px * px + py * py - k * k * L;
        if (off > R2) continue;
        const w = Math.sqrt((R2 - off) / L);
        t0 = Math.max(0, k - w);
        t1 = Math.min(1, k + w);
        if (t0 > t1) continue;
      }
      if (!m.t.lift) { z = Math.min(z, m.a[2] + uz * (uz < 0 ? t1 : t0)); continue; }
      const at = (t) => m.a[2] + uz * t + m.t.lift(Math.min(m.t.R, Math.hypot(px - ux * t, py - uy * t)));
      if (L < 1e-14) { z = Math.min(z, at(uz < 0 ? 1 : 0)); continue; }
      for (let i = 0; i < 24; i += 1) { const [p, q] = [t0 + (t1 - t0) / 3, t1 - (t1 - t0) / 3]; if (at(p) < at(q)) t1 = q; else t0 = p; }
      z = Math.min(z, at((t0 + t1) / 2));
    }
    return z;
  };
  return { list, height };
}

/** the places to look at, each with the feature it is about: a net over the block, and both sides of every wall */
function placesOf(part, net) {
  const [X, Y] = part.stock;
  const u = part.units === 'mm' ? 25.4 : 1;
  const e = 1.4 * WALL * u;
  const out = [];
  const add = (x, y, f = null, hole = null) => { if (x > e && y > e && x < X - e && y < Y - e) out.push({ x, y, f, hole }); };
  const n = Math.max(net, Math.ceil(Math.max(X, Y) / (0.2 * u)));
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) add(((i + 0.5 + 0.21 * Math.sin(7 * j)) / n) * X, ((j + 0.5 + 0.21 * Math.sin(5 * i)) / n) * Y);
  const circle = (c, d, f, hole, m = 24) => { for (const o of [-e, e]) for (let i = 0; i < m; i += 1) { const a = (2 * Math.PI * (i + 0.37)) / m; const r = d / 2 + o; if (r > 0) add(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), f, hole); } };
  const line = (a, b, f) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const m = Math.max(5, Math.min(60, Math.ceil(L / (0.1 * u)))); for (const o of [-e, e]) for (let i = 0; i < m; i += 1) { const t = (i + 0.5) / m; add(a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / L) * o, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / L) * o, f); } };
  for (const f of part.features) {
    if (f.type === 'hole') for (const p of f.at) {
      add(p[0], p[1], f, p);
      for (const q of [0.12, 0.3, 0.42]) for (let i = 0; i < 6; i += 1) add(p[0] + q * f.dia * Math.cos(i + q), p[1] + q * f.dia * Math.sin(i + q), f, p);
      circle(p, f.dia, f, p);
      if (f.cbore) { circle(p, f.cbore.dia, f, p); circle(p, (f.dia + f.cbore.dia) / 2, f, p, 6); }
      if (f.csink) { circle(p, f.csink.dia, f, p); circle(p, (f.dia + f.csink.dia) / 2, f, p, 8); }
    } else if (f.type === 'pocket' || (f.type === 'outside' && f.size)) {
      const a = rad(f.angle || 0);
      const at = (p, q) => [f.center[0] + p * Math.cos(a) - q * Math.sin(a), f.center[1] + p * Math.sin(a) + q * Math.cos(a)];
      const [w, h] = [f.size[0] / 2, f.size[1] / 2];
      const r = f.r || 0;
      line(at(-w + r, -h), at(w - r, -h), f); line(at(w, -h + r), at(w, h - r), f); line(at(w - r, h), at(-w + r, h), f); line(at(-w, h - r), at(-w, -h + r), f);
      if (r) for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (const o of [-e, e]) for (const g of [15, 30, 45, 60, 75]) add(...at(sx * (w - r + (r + o) * Math.cos(rad(g))), sy * (h - r + (r + o) * Math.sin(rad(g)))), f);
      add(...at(0, 0), f);
    } else if (f.type === 'outside') circle(f.center, f.dia, f, null, 60);
    else if (f.type === 'ring') { circle(f.center, f.outer, f, null, 48); circle(f.center, f.inner, f, null, 48); circle(f.center, (f.outer + f.inner) / 2, f, null, 48); } else if (f.type === 'slot') {
      const L = Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1]);
      const [nx, ny] = [(-(f.to[1] - f.from[1]) / L) * (f.width / 2), ((f.to[0] - f.from[0]) / L) * (f.width / 2)];
      for (const s of [-1, 1]) line([f.from[0] + s * nx, f.from[1] + s * ny], [f.to[0] + s * nx, f.to[1] + s * ny], f);
      circle(f.from, f.width, f); circle(f.to, f.width, f);
      line(f.from, f.to, f);
    } else if (f.type === 'step') for (const s of f.sides) line(...{ left: [[f.width, 0], [f.width, Y]], right: [[X - f.width, 0], [X - f.width, Y]], front: [[0, f.width], [X, f.width]], back: [[0, Y - f.width], [X, Y - f.width]] }[s], f);
  }
  return out;
}

/** what is wrong at the places, against what is wanted there and WALL around: [{place, got, lo, hi}] */
function wrongAt(part, places, moves, stopAt = Infinity) {
  const u = part.units === 'mm' ? 25.4 : 1;
  const Z = part.stock[2];
  const out = [];
  const around = [[0, 0], ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [WALL * u * Math.cos((i * Math.PI) / 4), WALL * u * Math.sin((i * Math.PI) / 4)])];
  for (const p of places) {
    if (p.want === undefined) {
      const ws = around.map(([a, b]) => wantedAt(part, p.x + a, p.y + b, 0.26 * u));
      p.want = ws.some((w) => w.loose) ? null : [Math.min(...ws.map((w) => w.depth)), Math.max(...ws.map((w) => w.depth + w.more))];
      if (p.want && ws.every((w) => w.depth < Z)) p.blind = true;
    }
    if (!p.want) continue;
    const got = Math.min(Z, -moves.height(p.x / u, p.y / u) * u);
    const [lo, hi] = p.want;
    if (got < lo - FLOOR * u || got > hi + FLOOR * u || (p.blind && got > Z - 1e-4 * u)) { out.push({ ...p, got, lo, hi }); if (out.length >= stopAt) break; }
  }
  return out;
}

/** the first rapid move that goes through metal still standing: {by, at, line} (part units, from the corner), or null */
function rapidThrough(part, moves) {
  const u = part.units === 'mm' ? 25.4 : 1;
  const [X, Y] = part.stock.map((v) => v / u);
  for (const m of moves.list) {
    if (!m.rapid || Math.min(m.a[2], m.b[2]) >= -0.001) continue;
    const L = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
    const steps = L < 1e-6 ? 1 : Math.min(400, Math.ceil(L / 0.02));
    for (let i = L < 1e-6 ? steps : 0; i <= steps; i += 1) {
      const c = [0, 1, 2].map((k) => m.a[k] + (m.b[k] - m.a[k]) * (i / steps));
      // straight up is out of what it has just cut
      if (L < 1e-6 && m.b[2] >= m.a[2]) break;
      if (c[2] >= -0.001) continue;
      for (const q of [0, 0.5, 0.8, 1]) for (let a = 0; a < (q ? 12 : 1); a += 1) {
        const d = q === 1 ? Math.max(0, m.t.R - 0.004) : q * m.t.R;
        const [x, y] = [c[0] + d * Math.cos((a * Math.PI) / 6), c[1] + d * Math.sin((a * Math.PI) / 6)];
        if (x < 0.002 || y < 0.002 || x > X - 0.002 || y > Y - 0.002) continue;
        const by = moves.height(x, y, m.no) - c[2] - (m.t.lift ? m.t.lift(d) : 0);
        if (by > 0.004) return { by: by * u, at: [x * u, y * u], line: m.line };
      }
    }
  }
  return null;
}
/** the deepest a cutting move goes below the block, beyond what a hole needs to come through: {by, at, line} or null */
function belowBlock(part, moves) {
  const u = part.units === 'mm' ? 25.4 : 1;
  const Z = part.stock[2] / u;
  let worst = null;
  for (const m of moves.list) {
    const [z, at] = m.b[2] < m.a[2] ? [m.b[2], m.b] : [m.a[2], m.a];
    const by = -z - Z - 0.12 - m.t.tip;
    if (m.over && by > 0 && (!worst || by > worst.by)) worst = { by, z: -z - Z, at, line: m.line };
  }
  return worst && { by: worst.z * u, at: worst.at.slice(0, 2).map((v) => v * u), line: worst.line };
}
/** a hole's own diameter as cut: where its wall is, in the directions in which the rest of the part doesn't touch it */
function diameterAt(part, moves, f, [hx, hy]) {
  const u = part.units === 'mm' ? 25.4 : 1;
  const alone = { ...part, features: part.features.map((g) => (g === f ? { ...f, at: f.at.filter((p) => p[0] !== hx || p[1] !== hy), cbore: null, csink: null } : g)) };
  const goal = f.depth == null ? part.stock[2] : f.depth;
  const got = [];
  for (let i = 0; i < 16; i += 1) {
    const [cx, cy] = [Math.cos((i + 0.3) * Math.PI / 8), Math.sin((i + 0.3) * Math.PI / 8)];
    const free = (r) => { const [x, y] = [hx + r * cx, hy + r * cy]; return x > 0 && y > 0 && x < part.stock[0] && y < part.stock[1] && wantedAt(alone, x, y, 0).depth; };
    const base = Math.max(free(f.dia / 2 + 0.03 * u) || 0, f.cbore ? f.cbore.depth : 0);
    if (free(f.dia / 2 + 0.03 * u) === false || goal - base < 0.06 * u) continue;
    const level = f.csink ? goal - 0.03 * u : (goal + base) / 2;
    let [a, b] = [0, f.dia];
    for (let k = 0; k < 18; k += 1) { const r = (a + b) / 2; if (-moves.height((hx + r * cx) / u, (hy + r * cy) / u) * u > level) a = r; else b = r; }
    got.push(2 * a);
  }
  got.sort((p, q) => p - q);
  return got.length ? got[got.length >> 1] : null;
}

/** {ok, faults: [{kind, by, at}], zero}: the program held against the part. Where the program puts its zero is
 *  its own affair: the saved block says, else the corners, the middle and the holes are tried, on the top, a
 *  faced top and the bottom. */
export function measure(program, part) {
  const wrong = partErrors(part);
  if (wrong.length) throw new Error('the example is wrong: ' + wrong.join('; '));
  if (!program || !program.result || !program.result.segments.some((s) => s.type !== 'rapid')) return { ok: false, faults: [{ kind: 'nothing is cut' }] };
  const mm = part.units === 'mm';
  const u = mm ? 25.4 : 1;
  const fix = (v) => Number(v.toFixed(mm ? 2 : 3));
  const size = part.stock.map((v) => v / u);
  const [X, Y, Z] = size;
  const wp = program.workpiece && !program.workpiece.estimated ? program.workpiece : null;
  const has = wp && [0, 1, 2].map((i) => wp.max[i] - wp.min[i]);
  const faults = [];
  if (has && has.some((v, i) => Math.abs(v - size[i]) > 0.003)) faults.push({ kind: 'block size', is: has.map((v) => fix(v * u)) });
  const zeros = {};
  if (wp && !faults.length) zeros.saved = wp.min.map((v) => -v);
  else {
    const face = part.features.filter((f) => f.type === 'face').reduce((d, f) => Math.max(d, f.depth / u), 0);
    const holes = part.features.filter((f) => f.type === 'hole').flatMap((f) => f.at.slice(0, 1)).slice(0, 3);
    const flat = { corner: [0, 0], middle: [X / 2, Y / 2], 'right front corner': [X, 0], 'left back corner': [0, Y], 'right back corner': [X, Y] };
    holes.forEach((p, i) => { flat[`hole ${i + 1}`] = [p[0] / u, p[1] / u]; });
    for (const [name, p] of Object.entries(flat)) {
      zeros[name] = [...p, Z];
      if (face) zeros[`${name}, faced top`] = [...p, Z - face];
      zeros[`${name}, bottom`] = [...p, 0];
    }
  }
  const names = Object.keys(zeros);
  let name = names[0];
  let moves = null;
  if (names.length > 1) {
    const few = placesOf(part, 9).filter((p, i) => !p.f || p.hole || i % 3 === 0);
    let best = Infinity;
    for (const k of names) {
      const m = movesOn(program, size, zeros[k]);
      const bad = wrongAt(part, few, m).length + (belowBlock(part, m) ? few.length / 4 : 0) + (rapidThrough(part, m) ? few.length / 8 : 0);
      if (bad < best - 1e-9) { best = bad; name = k; moves = m; }
      if (!bad) break;
    }
  }
  moves = moves || movesOn(program, size, zeros[name]);
  const bad = wrongAt(part, placesOf(part, 24), moves);
  // holes first: what is wrong with each, by its floor, then its size
  const said = new Map();          // holes with something said of them, and how far around
  const covered = (b) => [...said].some(([p, r]) => Math.hypot(b.x - p[0], b.y - p[1]) < r);
  part.features.filter((f) => f.type === 'hole').forEach((f) => f.at.forEach((p) => {
    const mine = bad.filter((b) => b.hole === p);
    if (!mine.length) return;
    const near = (b) => Math.hypot(b.x - p[0], b.y - p[1]);
    const at = p.map(fix);
    const floor = mine.filter((b) => near(b) < 0.45 * f.dia);
    const mid = floor.sort((a, b) => near(a) - near(b))[0];
    said.set(p, (Math.max(f.dia, f.cbore ? f.cbore.dia : 0, f.csink ? f.csink.dia : 0) / 2) + 2 * WALL * u);
    if (mid && f.depth == null && near(mid) < 0.2 * f.dia) { faults.push({ kind: 'hole not through', by: fix(part.stock[2] - mid.got), at }); return; }
    const dia = diameterAt(part, moves, f, p);
    if (mid && f.depth != null && (dia == null || Math.abs(dia - f.dia) < 3 * WALL * u || near(mid) < 0.2 * f.dia)) { faults.push({ kind: 'hole depth', by: fix(floor.reduce((d, b) => (b.got < b.lo ? Math.min(d, b.got - b.lo) : Math.max(d, b.got - b.hi)), 0) || mid.got - mid.hi), at }); return; }
    if (dia != null && Math.abs(dia - f.dia) > 1.5 * WALL * u) { faults.push({ kind: 'hole size', by: fix(dia - f.dia), is: fix(dia), at }); return; }
    const other = f.cbore || f.csink;
    if (other && mine.some((b) => near(b) > f.dia / 2 + 0.002 * u)) { faults.push({ kind: f.cbore ? 'counterbore' : 'countersink', by: fix(mine.reduce((d, b) => { const o = b.got < b.lo ? b.got - b.lo : b.got - b.hi; return Math.abs(o) > Math.abs(d) ? o : d; }, 0)), at }); return; }
    said.delete(p);
  }));
  for (const [kind, test, off] of [['deep', (b) => b.got > b.hi, (b) => b.got - b.hi], ['left', (b) => b.got < b.lo, (b) => b.lo - b.got]]) {
    const some = bad.filter((b) => !covered(b) && test(b));
    if (!some.length) continue;
    const w = some.reduce((a, b) => (off(b) > off(a) ? b : a));
    faults.push({ kind, by: fix(off(w)), at: [w.x, w.y].map(fix), ...(w.f ? { feature: w.f.type } : {}) });
  }
  if (names.length > 1 && bad.length > 0.3 * placesOf(part, 24).length) faults.unshift({ kind: 'another part, or its zero was not recognised' });
  const hit = rapidThrough(part, moves);
  if (hit) faults.push({ kind: 'rapid move through metal', by: fix(hit.by), at: hit.at.map(fix), line: hit.line });
  const low = belowBlock(part, moves);
  if (low) faults.push({ kind: 'cuts below the block', by: fix(low.by), at: low.at.map(fix), line: low.line });
  return { ok: !faults.length, faults, zero: name };
}

if (typeof process !== 'undefined' && process.argv && process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  // node measure.mjs < lines of {"program": ..., "part": ...}      or: node measure.mjs --check examples.json
  const { readFileSync } = await import('node:fs');
  if (process.argv[2] === '--check') {
    const list = JSON.parse(readFileSync(process.argv[3], 'utf8'));
    let bad = 0;
    for (const x of list.examples || list) for (const e of x.expect === 'ask' ? [] : partErrors(x.part)) { bad += 1; console.log(`${x.id}: ${e}`); }
    console.log(bad ? `${bad} problems` : 'all can be measured');
    process.exit(bad ? 1 : 0);
  }
  // one a line, an answer a line
  // (not readFileSync(0, 'utf8'): node 24.22.3 damages its memory with that on a large pipe, and dies now and then)
  for (const text of readFileSync(0).toString('utf8').split('\n').filter((x) => x.trim())) {
    const { program, part } = JSON.parse(text);
    console.log(JSON.stringify(measure(program, part)));
  }
}
