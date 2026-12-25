// load_along.js - how hard the cutter works at every place of a program that is there, whoever wrote it: in the air, light, working, at its limit, over it. For the colours on its way in
// the 3D view and along the time line (page/cuts/next_load.js). It only looks: what the planner slows down is in part_load.js, and the measure is the same here: 1 is as much as easeCuts()
// lets a cutter take. for-developers/check_load.mjs draws its own line at OVER. No page here: it runs in planner/background/load_worker.js.
//
// The moves are gone through in a map of heights, holding by holding. The map lies a little askew to the axes: most walls run along X or Y, and a thin slice along one would lie between two
// rows of its squares and never be seen, or all at once. Lengths are inches.
import { SHARES, speedsOf, powerAt, forced, cleanSpindle, toolUse, MATERIALS } from '../part_cam.js';

/** from these shares on it is no longer light, it is at its limit, over it. At the usual depth and feed of a slot it is 0.8 */
export const LIGHT = 0.25, LIMIT = 0.85, OVER = 1.36;
export const AIR = 0, EASY = 1, WORKS = 2, FULL = 3, TOO_MUCH = 4, UNKNOWN = 5;
export const classOf = (load) => (load < 0 ? UNKNOWN : load === 0 ? AIR : load < LIGHT ? EASY : load < LIMIT ? WORKS : load <= OVER ? FULL : TOO_MUCH);
/** what stands in `load` where it is not known: a tool that is not in the table. Then `wide` of a move that cuts, but nobody knows how much: a tap, a thread mill, a T-slot cutter. Its load is
 *  what its speed and feed say, and `deep` is SPEED where that is only its speed: a tap's */
export const NOT_KNOWN = -1, NO_SIZE = -1, SPEED = 1;

const RAPID = 0, FEED = 1, PROBE = 2, TAU = 2 * Math.PI, NOMINAL = 1 / 1.25;           // NOMINAL: a drill at its usual feed, as a slot at its own
const NIP = 0.05, SHARP = 2 / 1.25;         // and over so short a bit of its way, in diameters, it may take so many times as much: as easeCuts() has it for the few bites into an inside corner
const COS = Math.cos(0.3649), SIN = Math.sin(0.3649), ASKEW = Math.abs(COS) + Math.abs(SIN);
const SQUARES = 2.4e6, WORK = 4e8;          // of the map; and looked at in all, at most: a long program gets a coarser map

/** The moves of the page as columns, which go to a worker quickly. pause(): waited for now and then, as a program can have a million of them -> {n, kind, tool, feed, rpm, at: where each begins and ends, mid: the middle of its circle} */
export async function packMoves(segments, pause = null) {
  const n = segments.length, out = { n, kind: new Uint8Array(n), tool: new Int32Array(n), feed: new Float32Array(n), rpm: new Float32Array(n), at: new Float32Array(6 * n), mid: new Float32Array(2 * n).fill(NaN) };
  for (let i = 0; i < n; i++) {
    if (pause && i && i % 8000 === 0) await pause();
    const s = segments[i];
    out.kind[i] = s.type === 'rapid' ? RAPID : s.type === 'probe' ? PROBE : FEED;
    out.tool[i] = Number(s.tool) || 0; out.feed[i] = Number(s.feed_ipm ?? s.feed) || 0; out.rpm[i] = Number(s.rpm) || 0;
    for (let a = 0; a < 3; a++) { out.at[6 * i + a] = s.start[a]; out.at[6 * i + 3 + a] = s.end[a]; }
    if (s.arc) { out.mid[2 * i] = s.arc[0]; out.mid[2 * i + 1] = s.arc[1]; }
  }
  return out;
}

const NONE = { rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shift: [0, 0, 0] };
/**
 * o: {moves: packMoves(), places: [{from, to: which moves, box: {min, max} what lies there, before: [{from, to: moves of an earlier place, or moves: packed ones of their own, box, rows, shift: where a
 *      point of this place is there, tools}], material: another one than the rest's}], tools: [{tool, diameter, comment, profile}], material, spindle, maxRpm, force}
 * -> {first: of each move the first of its pieces, till: how far along the move each piece goes (0 to 1), load, wide, deep, spun: 1 where it is the spindle's power that sets the limit, not the cutter, unknown: the tools that nobody knows, cell}
 */
export function loadAlong(o) {
  const { moves, places } = o, metal1 = (id) => forced(MATERIALS[id] || MATERIALS.aluminum, o.force || 1), spindle = cleanSpindle(o.spindle), limit = o.maxRpm || 3750, known = new Map(), unknown = new Set();
  let mat = metal1(o.material);
  const table = new Map((o.tools || []).filter((t) => t.diameter > 0).map((t) => [t.tool, t]));
  /** what a tool takes away, and what it stands */
  const cutter = (n, own) => {
    const key = own ? `own ${n} ${own.diameter}` : n;
    if (known.has(key)) return known.get(key);
    const t = own || table.get(n);
    if (!t) { known.set(key, null); return null; }
    // (a shape that was only guessed from what the program does with it, `from`, is not what the tool table says of it)
    const p = t.profile && !t.profile.from ? t.profile : { shape: 'flat', flutes: (t.profile || {}).flutes }, use = toolUse({ ...t, comment: t.comment || '', profile: p }) || 'mill', D = t.diameter, R = D / 2, slope = p.tip_angle > 0 && p.tip_angle < 180 ? Math.tan(p.tip_angle * Math.PI / 360) : 0, tip = (p.tip_dia || 0) / 2;
    const ball = use === 'ball' || p.shape === 'ball', cr = !ball && p.shape === 'bull' ? Math.min(R, p.corner_radius || 0) : 0;
    const up = ball ? (d2) => R - Math.sqrt(Math.max(0, R * R - d2)) : cr ? (d2) => { const s = Math.sqrt(d2) - R + cr; return s <= 0 ? 0 : cr - Math.sqrt(Math.max(0, cr * cr - s * s)); } : slope ? (d2) => Math.max(0, Math.sqrt(d2) - tip) / slope : null;
    // (and how wide it is, so far over its tip: more of it is in no metal)
    const reach = ball ? (h) => (h >= R ? R : Math.sqrt(Math.max(0, h * (2 * R - h)))) : cr ? (h) => (h >= cr ? R : R - cr + Math.sqrt(Math.max(0, h * (2 * cr - h)))) : slope ? (h) => Math.min(R, tip + h * slope) : () => R;
    const q = { t: { ...t, comment: t.comment || '', use }, use, D, R, up, reach, teeth: p.flutes || (use === 'threadmill' ? 1 : 2), mills: ['mill', 'rougher', 'bull', 'ball'].includes(use), usual: new Map() };
    known.set(key, q);
    return q;
  };
  /** the speeds that such a cutter should have, so far down: {turn: its feed in a turn, rpm, stands: what a tooth takes off at once at the limit} */
  const usualOf = (q, reach) => {
    const at = `${mat.name} ${Math.round(reach * 20)}`, deep1 = Math.round(reach * 20) / 20, had = q.usual.get(at);
    if (had) return had;
    const { use, D, t } = q, wavy = use === 'rougher', name = ['mill', 'rougher', 'bull', 'ball', 'insert'].includes(use) ? 'mill' : use, s = speedsOf(mat, name === 'boring' ? 'ream' : name, D, t, limit, spindle, deep1);
    const tooth = s.tooth || s.feed / Math.max(1, s.rpm) / q.teeth, most = use === 'ball' ? 1.25 : 1.25 - 0.45 * Math.max(0, Math.min(1, (deep1 / D - 4.5) / 3));
    // (wide cutters for faces and those with inserts take a wide thin layer, not a slot half as deep as they are wide)
    const area = use === 'face' || use === 'insert' ? 0.07 * D * D : mat.deep * D * D * SHARES.slot * (wavy ? 1.5 * 1.25 : 1), now = { turn: s.feed / Math.max(1, s.rpm), rpm: s.rpm, tooth, stands: area * tooth * most };
    q.usual.set(at, now);
    return now;
  };

  const n = moves.n, first = new Uint32Array(n + 1);
  let room = n + 1024, count = 0, till = new Float32Array(room), load = new Float32Array(room), wide = new Float32Array(room), deep = new Float32Array(room), spun = new Uint8Array(room), coarsest = 0;
  const put = (t, l, w, d, s = 0) => {
    if (count === room) { room = Math.ceil(room * 1.6); [till, load, wide, deep] = [till, load, wide, deep].map((a) => { const b = new Float32Array(room); b.set(a); return b; }); const b = new Uint8Array(room); b.set(spun); spun = b; }
    till[count] = t; load[count] = l; wide[count] = w; deep[count] = d; spun[count] = s;
    count += 1;
  };

  const made = [];                    // the map that each place leaves behind
  for (const place of places) {
    const { box } = place;
    mat = metal1(place.material || o.material);
    for (let i = place.from; i < place.to; i++) if (moves.kind[i] !== RAPID && !cutter(moves.tool[i])) unknown.add(moves.tool[i]);
    if (!box) { for (let i = place.from; i < place.to; i++) { first[i] = count; put(1, moves.kind[i] === RAPID ? 0 : NOT_KNOWN, 0, 0); } made.push(null); continue; }
    const befores = (place.before || []).map((b) => { const k = b.moves ? -1 : places.findIndex((q) => q.from === b.from && q.to === b.to); return { ...NONE, ...b, map: b.moves ? alone(b) : made[k] }; }).filter((b) => b.map).map((b) => ({ ...b, low: b.map.low - 1e-4, high: (x, y) => b.map.at(x, y, (b.map.less ||= lessOf(b.map))) }));
    const map = mapFor(box, moves, place.from, place.to);
    if (befores.length) stand(map, box, befores);
    walk(map, moves, place.from, place.to, null, true);
    made.push(map);
    coarsest = Math.max(coarsest, map.cell);
  }
  // (what no place has: moves between two of them)
  first[n] = count;
  return { first, till: till.slice(0, count), load: load.slice(0, count), wide: wide.slice(0, count), deep: deep.slice(0, count), spun: spun.slice(0, count), unknown: [...unknown].filter(Boolean).sort((a, b) => a - b), cell: coarsest };

  /** an earlier program, or the gap of soft jaws: only what it leaves is of interest */
  function alone(b) { const map = mapFor(b.box, b.moves, 0, b.moves.n); walk(map, b.moves, 0, b.moves.n, b.tools || null, false); return map; }

  /** squares fine enough for the thinnest cutter, and no more of them than can be looked at in a moment */
  function mapFor({ min, max }, m, from, to) {
    const W = max[0] - min[0], H = max[1] - min[1], ways = new Map();
    for (let i = from; i < to; i++) { if (m.kind[i] !== FEED) continue; const a = 6 * i, z = Math.min(m.at[a + 2], m.at[a + 5]), q = z < max[2] && cutter(m.tool[i]); if (!q) continue; const l = Math.hypot(m.at[a + 3] - m.at[a], m.at[a + 4] - m.at[a + 1], m.at[a + 5] - m.at[a + 2]), e = q.up ? q.reach(max[2] - z) ** 2 : 0, w = ways.get(q); if (w) { w[0] += l; w[1] += 1; w[2] += l * e; } else ways.set(q, [l, 1, l * e]); }
    const mine = [...ways].map(([q, w]) => [q, ...w]), thin = Math.min(1, ...mine.filter(([q]) => q.mills).map(([q]) => q.D));
    let cell = Math.max(0.0015, Math.min(0.02, thin / 40), Math.sqrt(ASKEW * ASKEW * Math.max(W, H) * Math.max(W, H) / SQUARES / 1.2));
    const work = (c) => mine.reduce((sum, [q, long, many, ends]) => sum + Math.max(many, long / Math.max(0.06 * q.D, 0.7 * c)) * (q.up ? 0.5 * Math.PI * ends / Math.max(long, 1e-9) / (c * c) : (q.D / c) * (5 + Math.max(0.06 * q.D, 0.7 * c) / c)), 0);
    while (work(cell) > WORK && cell < 0.05) cell *= 1.15;
    const corners = [[min[0], min[1]], [max[0], min[1]], [min[0], max[1]], [max[0], max[1]]].map(([x, y]) => [x * COS + y * SIN, y * COS - x * SIN]), U0 = Math.min(...corners.map((q) => q[0])), V0 = Math.min(...corners.map((q) => q[1]));
    const w = Math.ceil((Math.max(...corners.map((q) => q[0])) - U0) / cell) + 1, h = Math.ceil((Math.max(...corners.map((q) => q[1])) - V0) / cell) + 1, z = new Float32Array(w * h).fill(min[2]);
    const map = { cell, w, h, U0, V0, z, up: null, low: min[2], top: max[2], xy: (i, j) => { const u = U0 + (i + 0.5) * cell, v = V0 + (j + 0.5) * cell; return [u * COS - v * SIN, u * SIN + v * COS]; },
      at(x, y, of = z) { const i = Math.floor((x * COS + y * SIN - U0) / cell), j = Math.floor((y * COS - x * SIN - V0) / cell); return i < 0 || j < 0 || i >= w || j >= h ? -Infinity : of[j * w + i]; } };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const u = U0 + (i + 0.5) * cell, v = V0 + (j + 0.5) * cell, x = u * COS - v * SIN, y = u * SIN + v * COS; if (x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1]) z[j * w + i] = max[2]; }
    return map;
  }

  /** the same map with every square as low as the lowest beside it: two maps have their squares at other places, and all along a wall that one of them has cut the other would find slivers */
  function lessOf({ z, w, h }) {
    const out = z.slice();
    for (let j = 1; j < h - 1; j++) for (let i = 1, c = j * w + 1; i < w - 1; i++, c++) out[c] = Math.min(z[c], z[c - 1], z[c + 1], z[c - w], z[c + w]);
    return out;
  }

  /** the piece as the places before this one have left it: how high it stands, and up to what height it is hollow from below */
  function stand(map, { min, max }, befores) {
    const solid = (x, y, z) => { for (const b of befores) { const [r, s, t] = b.rows, X = r[0] * x + r[1] * y + r[2] * z + b.shift[0], Y = s[0] * x + s[1] * y + s[2] * z + b.shift[1], Z = t[0] * x + t[1] * y + t[2] * z + b.shift[2]; if (Z < b.low || Z > b.high(X, Y)) return false; } return true; };
    const hi = max[2] - 1e-3, lo = min[2] + 1e-3, N = Math.max(8, Math.min(40, Math.ceil((hi - lo) / 0.03)));
    const edge = (x, y, a, b) => { for (let n1 = 0; n1 < 8; n1++) { const z = (a + b) / 2; if (solid(x, y, z)) b = z; else a = z; } return b; };          // from a, where nothing is, to b
    for (let j = 0; j < map.h; j++) for (let i = 0; i < map.w; i++) {
      const c = j * map.w + i;
      if (map.z[c] <= min[2]) continue;
      const [x, y] = map.xy(i, j);
      let k = 0;
      while (k <= N && !solid(x, y, hi + (lo - hi) * k / N)) k += 1;
      if (k > N) { map.z[c] = min[2]; continue; }
      if (k) map.z[c] = edge(x, y, hi + (lo - hi) * (k - 1) / N, hi + (lo - hi) * k / N);
      if (solid(x, y, lo)) continue;
      let e = 1;
      while (e <= N && !solid(x, y, lo + (hi - lo) * e / N)) e += 1;
      map.up ||= new Float32Array(map.w * map.h).fill(-1e9);
      map.up[c] = edge(x, y, lo + (hi - lo) * (e - 1) / N, lo + (hi - lo) * Math.min(N, e) / N);
    }
  }

  function walk(map, m, from, to, own, say) {
    const { cell, w, h, U0, V0, z: metal, up: hollow, low, top } = map, far = cell * cell, G = low + 1e-6;
    let [vol, vh] = [0, 0], q = null, tool = NaN, [pu, pv, pz] = [0, 0, Infinity];           // the last place this tool has cut at
    const take = (u, v, z, feeds) => {
      vol = vh = 0;
      if (z >= top) { pz = Infinity; return; }
      const { up } = q, R = up ? q.reach(top - z) : q.R, j0 = Math.max(0, Math.ceil((v - R - V0) / cell - 0.5)), j1 = Math.min(h - 1, Math.floor((v + R - V0) / cell - 0.5)), RR = R * R;
      // (what the place before has taken needs no second look: of a flat end all that was under it, of a round one what is nearer to that place)
      const near = pz <= z, du = u - pu, dv = v - pv, mid = (u * u + v * v - pu * pu - pv * pv) / 2;
      for (let j = j0; j <= j1; j++) {
        const y = V0 + (j + 0.5) * cell, dy = y - v, half = Math.sqrt(Math.max(0, RR - dy * dy));
        let i0 = Math.max(0, Math.ceil((u - half - U0) / cell - 0.5)), i1 = Math.min(w - 1, Math.floor((u + half - U0) / cell - 0.5)), s0 = 1, s1 = 0;
        if (near) {
          if (!up) { const dp = y - pv, hp = RR - dp * dp; if (hp > 0) { const l = Math.sqrt(hp); s0 = Math.ceil((pu - l - U0) / cell - 0.5); s1 = Math.floor((pu + l - U0) / cell - 0.5); } } else if (Math.abs(du) > 1e-9) { const x = (mid - y * dv) / du, e = (x - U0) / cell - 0.5; if (du > 0) i0 = Math.max(i0, Math.floor(e)); else i1 = Math.min(i1, Math.ceil(e)); } else if (dv * y < mid) continue;
        }
        for (let i = i0, c = j * w + i0; i <= i1; i++, c++) {
          if (i >= s0 && i <= s1) { c += s1 - i; i = s1; continue; }
          const was = metal[c];
          if (was <= z || was <= G) continue;
          let to1 = z;
          if (up) { const dx = U0 + (i + 0.5) * cell - u; to1 = z + up(dx * dx + dy * dy); if (was <= to1) continue; }
          if (to1 < low) to1 = low;
          const under = hollow ? hollow[c] : -1e9, d = was - (under > to1 ? under : to1);
          metal[c] = under > -1e8 && to1 <= under + 1e-3 ? low : to1;
          if (d > 0 && feeds) { vol += d; vh += d * d; }
        }
      }
      vol *= far; vh *= far;
      [pu, pv, pz] = [u, v, z];
    };
    /** does metal stand beside it at this height: for a tap, a thread mill, a cutter under a ledge */
    const beside = (x, y, z, r) => { for (let a = 0; a < 8; a++) if (map.at(x + r * Math.cos(a * TAU / 8), y + r * Math.sin(a * TAU / 8)) > z + 1e-3) return true; return false; };

    /** the circle that this move is a piece of, [x, y, radius], also where a way round comes as many short straight ones; null: it is straight */
    const roundOf = (m1, i, from1, to1, arc) => {
      const p1 = (k, e) => [m1.at[6 * k + 3 * e], m1.at[6 * k + 3 * e + 1]], [x0, y0] = p1(i, 0);
      if (arc) { const [x, y] = [m1.mid[2 * i], m1.mid[2 * i + 1]]; return [x, y, Math.hypot(x0 - x, y0 - y)]; }
      const with1 = i > from1 && m1.kind[i - 1] === FEED ? p1(i - 1, 0) : i + 1 < to1 && m1.kind[i + 1] === FEED ? p1(i + 1, 1) : null;
      if (!with1) return null;
      const [x1, y1] = p1(i, 1), [ax, ay, bx, by] = [x1 - x0, y1 - y0, with1[0] - x0, with1[1] - y0], det = 2 * (ax * by - ay * bx), A2 = ax * ax + ay * ay, B2 = bx * bx + by * by;
      if (Math.abs(det) < 0.02 * Math.sqrt(A2 * B2) || !det) return null;
      const u = (by * A2 - ay * B2) / det, v = (ax * B2 - bx * A2) / det;
      return [x0 + u, y0 + v, Math.hypot(u, v)];
    };
    const win = new Float64Array(4 * 512);          // what it took over the last bit of its way: volume, volume times height, way, over the ends of moves
    let [head, tail, sv, sh, ss] = [0, 0, 0, 0, 0], over = [], overLong = 0, sank = false, [hu, hv, hz] = [0, 0, 0];
    const empty = () => { head = tail = 0; sv = sh = ss = 0; };
    // (one moment's peak, as where two ways cross, is no cut that is too much for it)
    const settle = () => { if (over.length && overLong < Math.max(3 * cell, 0.3 * (q ? q.D : 0))) for (const k of over) load[k] = OVER - 1e-3; over = []; overLong = 0; };
    for (let i = from; i < to; i++) {
      const kind = m.kind[i], a = 6 * i;
      if (say) first[i] = count;
      if (m.tool[i] !== tool || !q) { settle(); tool = m.tool[i]; q = own ? cutter(tool, own.find((t) => t.tool === tool)) : cutter(tool); pz = Infinity; empty(); }
      if (kind === PROBE || !q) { if (say) put(1, kind === FEED ? NOT_KNOWN : 0, 0, 0); continue; }
      const X0 = m.at[a], Y0 = m.at[a + 1], Z0 = m.at[a + 2], X1 = m.at[a + 3], Y1 = m.at[a + 4], Z1 = m.at[a + 5], cx = m.mid[2 * i], cy = m.mid[2 * i + 1], arc = cx === cx && (X0 !== X1 || Y0 !== Y1);
      const u0 = X0 * COS + Y0 * SIN, v0 = Y0 * COS - X0 * SIN, u1 = X1 * COS + Y1 * SIN, v1 = Y1 * COS - X1 * SIN, dz = Z1 - Z0;
      let cu = 0, cv = 0, r = 0, w0 = 0, sweep = 0, flat = Math.hypot(u1 - u0, v1 - v0);
      if (arc) { cu = cx * COS + cy * SIN; cv = cy * COS - cx * SIN; r = Math.hypot(u0 - cu, v0 - cv); w0 = Math.atan2(v0 - cv, u0 - cu); sweep = ((Math.atan2(v1 - cv, u1 - cu) - w0 + 3 * Math.PI) % TAU) - Math.PI; flat = Math.abs(sweep) * r; }
      const long = Math.hypot(flat, dz), { D, R, use } = q;
      if (Math.min(Z0, Z1) >= top || long < 1e-9) { if (say) put(1, 0, 0, 0); if (Z1 >= top) pz = Infinity; if (long >= 1e-9) { empty(); settle(); } continue; }
      const steps = Math.max(1, Math.ceil(long / Math.max(0.06 * D, 0.7 * cell))), ds = long / steps, steep = dz < 0 && -dz > 0.6 * flat, odd = use === 'tap' || use === 'threadmill' || use === 'undercut' || use === 'dovetail';
      if (kind === RAPID || !say) { for (let s = 1; s <= steps; s++) { const f = s / steps; if (!odd) if (arc) take(cu + r * Math.cos(w0 + sweep * f), cv + r * Math.sin(w0 + sweep * f), Z0 + dz * f, false); else take(u0 + (u1 - u0) * f, v0 + (v1 - v0) * f, Z0 + dz * f, false); } if (say) put(1, 0, 0, 0); empty(); settle(); continue; }
      const F = m.feed[i] || 0, rpm = m.rpm[i] || 1000, bite = F / (rpm * q.teeth), bin = Math.max(0.15 * D, 3 * cell), nip = Math.max(NIP * D, 2.5 * cell), usual = usualOf(q, Math.max(0, top - Math.min(Z0, Z1))), power = powerAt(spindle, rpm) * mat.power, fast = rpm > 1.02 * usual.rpm ? rpm / usual.rpm : 0;          // (fast: turning slower than it could is no work)
      if (odd) {
        // (what it takes is under the metal, or a thread: the map does not know. What can be reckoned: is it in there, and does it turn and go faster than such a one should. A tap's feed is its
        // thread's, and it cuts nothing on its way out)
        const chunks = Math.max(1, Math.min(40, Math.ceil(long / Math.max(0.25 * D, 4 * cell)))), out = use === 'tap' && dz > 0, wide1 = R * (use === 'tap' ? 1.12 : 1.02) + cell, cuts = Array.from({ length: chunks }, (_q, s) => {
          const w = sweep * (s + 0.5) / chunks, f = (s + 0.5) / chunks, x = arc ? cx + (X0 - cx) * Math.cos(w) - (Y0 - cy) * Math.sin(w) : X0 + (X1 - X0) * f, y = arc ? cy + (X0 - cx) * Math.sin(w) + (Y0 - cy) * Math.cos(w) : Y0 + (Y1 - Y0) * f;
          return !out && beside(x, y, Z0 + dz * f, wide1);
        });
        // (a thread mill's edge goes a longer way than its middle in a hole, and a shorter one round a post)
        const c = use === 'threadmill' && cuts.some(Boolean) ? roundOf(m, i, from, to, arc) : null, allRound = (d) => { for (let a1 = 0; a1 < 8; a1++) if (!(map.at(c[0] + d * Math.cos(a1 * TAU / 8), c[1] + d * Math.sin(a1 * TAU / 8)) > Math.min(Z0, Z1) + 1e-3)) return false; return true; };
        const edge = !c ? 1 : map.at(c[0], c[1]) > Math.min(Z0, Z1) + 1e-3 ? (c[2] > R && allRound(Math.max(0, 0.98 * (c[2] - R) - cell)) ? 1 - R / c[2] : 1) : allRound(c[2] + 1.02 * R + cell) ? 1 + R / c[2] : 1;
        const works = use === 'tap' ? NOMINAL * rpm / usual.rpm : Math.max(1e-3, NOMINAL * Math.max(F * edge / rpm / usual.turn, fast)), tell = (f, on) => put(f, on ? works : 0, on ? NO_SIZE : 0, on && use === 'tap' ? SPEED : 0);
        for (let s = 1; s < chunks; s++) if (cuts[s] !== cuts[s - 1]) tell(s / chunks, cuts[s - 1]);
        tell(1, cuts[chunks - 1]);
        continue;
      }
      // (straight down is another kind of cut than along; and where it goes back the way it came, what it took there does not count here)
      const du = arc ? -Math.sin(w0) * sweep : u1 - u0, dv = arc ? Math.cos(w0) * sweep : v1 - v0;
      if (steep !== sank || du * hu + dv * hv + dz * hz < 0) empty();
      sank = steep; [hu, hv, hz] = arc ? [-Math.sin(w0 + sweep) * sweep, Math.cos(w0 + sweep) * sweep, dz] : [du, dv, dz];
      let was = -1, wl = 0, ww = 0, wd = 0, ws = 0, piece = 0, l1 = 0, w1 = 0, d1 = 0, s1 = 0, part = 0;
      const end = (f) => { put(f, wl, ww, wd, ws); if (was === TOO_MUCH) { over.push(count - 1); overLong += (f - piece) * long; } else settle(); piece = f; };
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        if (arc) take(cu + r * Math.cos(w0 + sweep * f), cv + r * Math.sin(w0 + sweep * f), Z0 + dz * f, true); else take(u0 + (u1 - u0) * f, v0 + (v1 - v0) * f, Z0 + dz * f, true);
        const at = 4 * (head % 512);
        if (head - tail === 512) { const b = 4 * (tail % 512); sv -= win[b]; sh -= win[b + 1]; ss -= win[b + 2]; tail += 1; }
        win[at] = vol; win[at + 1] = vh; win[at + 2] = ds; head += 1; sv += vol; sh += vh; ss += ds;
        while (head - tail > 1 && ss - win[4 * (tail % 512) + 2] > bin) { const b = 4 * (tail % 512); sv -= win[b]; sh -= win[b + 1]; ss -= win[b + 2]; tail += 1; }
        // (over just so much of its way, of the oldest bit only the part that is in it, as easeCuts() weighs it)
        const old = 4 * (tail % 512), more = Math.max(0, ss - bin), A = Math.max(0, sv - win[old] * more / win[old + 2]) / Math.max(ss - more, 0.6 * bin), high = sv > 1e-15 ? sh / sv : 0, across = high ? Math.min(D, A / high) : 0;
        let l = 0, sp = 0;
        if (Math.min(high, across) > 2e-4) {
          if (q.mills || use === 'face' || use === 'insert' || use === 'chamfer' || use === 'engrave' || use === 'round') l = steep ? NOMINAL * Math.min(1, A / (Math.PI * R * R)) * bite / (usual.tooth * SHARES.down) : A * bite / usual.stands;
          else l = NOMINAL * Math.min(1, A / (Math.PI * R * R)) * Math.max(F / rpm / usual.turn, fast);
          if (q.mills && !steep && nip < bin) {
            let [v1, s2] = [0, 0];
            for (let e = head - 1; e >= tail && s2 < nip - 1e-9; e--) { const b = 4 * (e % 512), share = Math.min(1, (nip - s2) / win[b + 2]); v1 += win[b] * share; s2 += win[b + 2] * share; }
            l = Math.max(l, v1 / nip * bite / usual.stands / SHARP);
          }
          const turned = A * F / power;
          if (turned > l) { l = turned; sp = 1; }
          l = Math.max(l, 1e-3);
        }
        if (l > l1) { l1 = l; w1 = across; d1 = high; s1 = sp; }
        part += ds;
        if (part < 0.5 * bin && s < steps) continue;
        const k = classOf(l1), before = (s - part / ds) / steps;
        if (was >= 0 && k !== was) { end(Math.max(piece, before)); wl = 0; }
        if (l1 >= wl) { wl = l1; ww = w1; wd = d1; ws = s1; }
        was = k; l1 = w1 = d1 = s1 = 0; part = 0;
      }
      end(1);
    }
    settle();
  }
}

/** how long it is in each class, for some of the moves: {minutes, rapid, air: at feed, by: minutes of each class (0 to 5), under: at feed in metal and under a quarter, peak: the most, peakAt: which piece}.
 *  at: the time line's minutes at the start of each move; all: the numbers of the moves, or null: every one */
export function sumOf(found, at, rapids, all = null) {
  const by = new Float64Array(6), out = { minutes: 0, rapid: 0, air: 0, by, peak: 0, peakAt: -1 }, n = all ? all.length : found.first.length - 1;
  for (let k = 0; k < n; k++) {
    const i = all ? all[k] : k, long = at[i + 1] - at[i];
    out.minutes += long;
    if (rapids[i]) { out.rapid += long; by[AIR] += long; continue; }
    let f = 0;
    for (let p = found.first[i]; p < found.first[i + 1]; p++) { const l = found.load[p], t = found.till[p]; by[classOf(l)] += long * (t - f); if (l > out.peak) { out.peak = l; out.peakAt = p; } f = t; }
  }
  out.air = by[AIR] - out.rapid;
  return out;
}
/** the piece of a move at a share of it (0 to 1) */
export function pieceAt(found, i, t) { let p = found.first[i]; while (p < found.first[i + 1] - 1 && found.till[p] < t) p += 1; return p; }
