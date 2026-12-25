// draw_notes.js - the notes beside a view of the drawing: how high each stands in its row, which place of the part its leader ends at, and which way that runs, so that no
// leader goes through words, engraved letters, the marks of the section, another hole or another leader, and none lies along a line of the view. draw_layout.js says what
// is there; here is only looked for the best way. No page, no clock: the same notes always come out the same. Everything is millimetres on the paper.
// (Plain numbers go from hand to hand here, no pairs of them: it is asked some hundred thousand times for one drawing.)
import { overlap, spread } from './draw_layout.js';

const GAP = 2.6, WAY = 2.6, FAULT = 3;            // between two notes, from the leader's bend to the words; what costs so much is a fault, all under it is only a wish
/** do the lines a b and c d cross? */
function cut(ax, ay, bx, by, cx, cy, dx, dy) {
  const x = bx - ax, y = by - ay, u = dx - cx, v = dy - cy;
  return (x * (cy - ay) - y * (cx - ax)) * (x * (dy - ay) - y * (dx - ax)) < 0 && (u * (ay - cy) - v * (ax - cx)) * (u * (by - cy) - v * (bx - cx)) < 0;
}
/** how far the place p is from the line a b */
function beside(px, py, ax, ay, bx, by) { const x = bx - ax, y = by - ay, l = x * x + y * y; let t = l > 0 ? ((px - ax) * x + (py - ay) * y) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const u = px - ax - t * x, v = py - ay - t * y; return Math.sqrt(u * u + v * v); }
/** is the one line further than e beside, over or under the other? */
const apart = (ax, ay, bx, by, cx, cy, dx, dy, e) => Math.max(ax, bx) + e < Math.min(cx, dx) || Math.max(cx, dx) + e < Math.min(ax, bx) || Math.max(ay, by) + e < Math.min(cy, dy) || Math.max(cy, dy) + e < Math.min(ay, by);
/** do two lines run beside each other for three millimetres, so near that they look like one? */
function along(ax, ay, bx, by, cx, cy, dx, dy) {
  const x = bx - ax, y = by - ay, u = dx - cx, v = dy - cy, l = Math.sqrt(x * x + y * y), m = Math.sqrt(u * u + v * v);
  if (l < 3 || m < 3 || Math.abs(x * v - y * u) > 0.3 * l * m) return false;
  const all = Math.ceil(l / 0.5);
  let n = 0;
  for (let k = 0; k <= all && n < 6; k++) if (beside(ax + k / all * x, ay + k / all * y, cx, cy, dx, dy) < 0.5) n += 1;
  return n > 5;
}
/** does the line a b go through the box of these four numbers, grown by e? */
function through(ax, ay, bx, by, x0, y0, x1, y1, e) {
  let t0 = 0, t1 = 1;
  const x = bx - ax, y = by - ay;
  if (Math.abs(x) < 1e-9) { if (ax <= x0 - e || ax >= x1 + e) return false; } else { const p = (x0 - e - ax) / x, q = (x1 + e - ax) / x; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
  if (Math.abs(y) < 1e-9) { if (ay <= y0 - e || ay >= y1 + e) return false; } else { const p = (y0 - e - ay) / y, q = (y1 + e - ay) / y; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
  return t0 < t1 - 1e-9;
}

const DEG = 180 / Math.PI, turned = (a, c) => Math.abs((((a - c) * DEG + 540) % 360 + 360) % 360 - 180);
/** The places a leader may end at when it comes from b: [{p, off: how far from straight at it, in degrees}]. spot: {c, r} something round | {c, r, on: [angles of an arc]} | {p, out: which way is out, or null} */
function tipsOf(spot, b) {
  if (spot.p) return [{ p: spot.p, off: spot.out ? Math.max(0, turned(Math.atan2(b[1] - spot.p[1], b[0] - spot.p[0]), Math.atan2(spot.out[1], spot.out[0])) - 30) : 0 }];
  const at = (a) => [spot.c[0] + spot.r * Math.cos(a), spot.c[1] + spot.r * Math.sin(a)], to = Math.atan2(b[1] - spot.c[1], b[0] - spot.c[0]);
  if (spot.on) return spot.on.map((a) => { const p = at(a), q = turned(Math.atan2(b[1] - p[1], b[0] - p[0]), a); return { p, off: Math.min(q, 180 - q) }; });
  return [0, 25, -25, 50, -50, 70, -70].map((q) => { const a = to + q / DEG, p = at(a); return { p, off: turned(Math.atan2(b[1] - p[1], b[0] - p[0]), a) }; });
}

/**
 * list: [{h: how high, first: from its middle up to the middle of its first line, w, spots: as in tipsOf, own: numbers of the words it is about}], right: where the words may begin.
 * there: {boxes: words that stand there, words: engraved ones, tags, marks: [[a, b]] of the section, rounds: [{c, r}], lines: [[a, b, seen: an edge of the part]] straight ones, sizes: [[a, b]] lines of sizes}
 * -> {X, notes: [{y: its middle, tip, elbow}] in the order of list, cost}
 */
export function placeNotes(list, right, there) {
  const n = list.length, flat = (all, f) => Float64Array.from(all.flatMap(f)), ends = ([p, q]) => [p[0], p[1], q[0], q[1]];
  const boxes = flat(there.boxes, (b) => b), words = flat(there.words, (b) => b), tags = flat(there.tags, (b) => b), marks = flat(there.marks, ends), sizes = flat(there.sizes, ends), edges = flat(there.lines.filter((l) => l[2]), ends), thin = flat(there.lines.filter((l) => !l[2]), ends), rounds = flat(there.rounds, (q) => [q.c[0], q.c[1], q.r]);
  let X = right, known = new Map();
  function single(i, ax, ay, bx, by, off) {
    const L = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2), own = list[i].own;
    let c = (off > 75 ? 30 : 0.012 * Math.max(0, off - 20)) + 0.012 * L + (Math.abs(bx - ax) < 0.2 * L ? 2 : 0);
    for (let k = 0; k < boxes.length; k += 4) if (through(ax, ay, bx, by, boxes[k], boxes[k + 1], boxes[k + 2], boxes[k + 3], 0.5) || through(bx, by, X - 0.8, by, boxes[k], boxes[k + 1], boxes[k + 2], boxes[k + 3], 0.5)) c += 12;
    for (let k = 0; k < words.length; k += 4) { const mine = !!own && own.includes(k / 4); if (through(ax, ay, bx, by, words[k], words[k + 1], words[k + 2], words[k + 3], mine ? -0.4 : 0.2)) c += mine ? 6 : 12; }
    for (let k = 0; k < tags.length; k += 4) if (through(ax, ay, bx, by, tags[k], tags[k + 1], tags[k + 2], tags[k + 3], 0.2)) c += 8;
    for (let k = 0; k < marks.length; k += 4) if (cut(ax, ay, bx, by, marks[k], marks[k + 1], marks[k + 2], marks[k + 3]) || beside(marks[k], marks[k + 1], ax, ay, bx, by) < 0.5 || beside(marks[k + 2], marks[k + 3], ax, ay, bx, by) < 0.5) c += 12;
    for (const [all, cost] of [[thin, 0], [edges, 0.3], [sizes, 0.5]]) for (let k = 0; k < all.length; k += 4) {
      const p = all[k], q = all[k + 1], r = all[k + 2], s = all[k + 3];
      if (apart(ax, ay, bx, by, p, q, r, s, 0.5)) continue;
      if (along(ax, ay, bx, by, p, q, r, s)) c += 8; else if (cost && cut(ax, ay, bx, by, p, q, r, s)) c += cost;
    }
    for (let k = 0; k < rounds.length; k += 3) if (beside(rounds[k], rounds[k + 1], ax, ay, bx, by) < rounds[k + 2] && Math.hypot(ax - rounds[k], ay - rounds[k + 1]) > rounds[k + 2] + 0.15) c += 6;
    return c;
  }
  /** the places a note's leader can end at when it stands at y, the best first */
  function ways(i, y) {
    const key = i * 1e5 + Math.round(2 * y) + 5e4;
    let all = known.get(key);
    if (!all) { const b = [X - WAY, y + list[i].first]; all = list[i].spots.flatMap((s) => tipsOf(s, b)).map((t) => ({ a: t.p, b, c: single(i, t.p[0], t.p[1], b[0], b[1], t.off) })).sort((p, q) => p.c - q.c || q.a[0] - p.a[0] || q.a[1] - p.a[1]).slice(0, 10); known.set(key, all); }
    return all;
  }
  function pair(p, q) {
    const ax = p.a[0], ay = p.a[1], bx = p.b[0], by = p.b[1], cx = q.a[0], cy = q.a[1], dx = q.b[0], dy = q.b[1];
    if (apart(ax, ay, bx, by, cx, cy, dx, dy, 0.7)) return 0;
    return (cut(ax, ay, bx, by, cx, cy, dx, dy) ? 12 : 0) + (beside(ax, ay, cx, cy, dx, dy) < 0.7 || beside(cx, cy, ax, ay, bx, by) < 0.7 ? 6 : 0) + (along(ax, ay, bx, by, cx, cy, dx, dy) ? 4 : 0);
  }
  const boxOf = (i, y) => [X, y - list[i].h / 2 - 0.2, X + list[i].w, y + list[i].h / 2 + 0.2], stood = new Map();
  /** what it costs that a note's own words stand at y */
  function standing(i, y) {
    const key = i * 1e5 + Math.round(2 * y) + 5e4;
    if (stood.has(key)) return stood.get(key);
    const [x0, y0, x1, y1] = boxOf(i, y);
    let c = 0;
    for (let k = 0; k < boxes.length; k += 4) if (x0 < boxes[k + 2] + 1.1 && x1 > boxes[k] - 1.1 && y0 < boxes[k + 3] + 1.1 && y1 > boxes[k + 1] - 1.1) c += 50;
    for (const all of [sizes, marks]) for (let k = 0; k < all.length; k += 4) if (through(all[k], all[k + 1], all[k + 2], all[k + 3], x0, y0, x1, y1, 0)) c += 12;
    stood.set(key, c);
    return c;
  }
  /** all of them for an order and the height each would like to have; not looked at to its end when it costs more than most */
  function lay(order, want, most = Infinity) {
    const ys = spread(order.map((i) => ({ at: want[i], size: list[i].h + GAP }))), at = [], out = { order, want, at, c: 0 };
    let least = 0;
    order.forEach((i, k) => { const y = Math.round(2 * ys[k]) / 2, all = ways(i, y); at[i] = { y, ways: all, way: all[0] }; out.c += standing(i, y) + 0.004 * Math.abs(y - want[i]); least += all[0].c; });
    if (out.c + least >= most) { out.c = Infinity; return out; }
    const against = (i, w) => { let s = w.c; for (const j of order) if (j !== i) s += pair(w, at[j].way); return s; };
    for (let more = n < 40, t = 0; more && t < 4; t++) { more = false; for (const i of order) { let best = at[i].way, c = against(i, best); for (const w of at[i].ways) { if (w === at[i].way || w.c >= c) continue; const v = against(i, w); if (v < c - 1e-6) { c = v; best = w; } } if (best !== at[i].way) { at[i].way = best; more = true; } } }
    order.forEach((i, k) => { out.c += at[i].way.c; for (let m = k + 1; m < n; m++) out.c += pair(at[i].way, at[order[m]].way); });
    return out;
  }
  const usual = list.map((q) => { const s = [...q.spots].map((t) => (t.p ? t.p : [t.c[0] + t.r, t.c[1]])).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0]; return s[1] - q.first; });
  let best = null;
  for (let more = 0; more < 6; more++) {
    known = new Map();
    stood.clear();
    let now = lay(usual.map((_y, i) => i).sort((a, b) => usual[a] - usual[b] || list[b].spots.length - list[a].spots.length || a - b), usual);
    const take = (order, want) => { const t = lay(order, want, now.c); if (t.c < now.c - 1e-6) { now = t; return true; } return false; };
    for (let round = 0, better = true; better && round < 6 && now.c > FAULT && n < 40; round++) {
      better = false;
      // one goes to another place in the row, two change places, one or all go up or down
      if (n < 16) for (let i = 0; i < n; i++) for (let j = 0; j <= n; j++) { if (j === i || j === i + 1) continue; const who = now.order[i], o = now.order.filter((x) => x !== who), k = j > i ? j - 1 : j, w = [...now.want]; o.splice(k, 0, who); w[who] = k === 0 ? now.at[o[1]].y - 1 : k === n - 1 ? now.at[o[k - 1]].y + 1 : (now.at[o[k - 1]].y + now.at[o[k + 1]].y) / 2; if (take(o, w)) better = true; }
      for (let i = 0; i + 1 < n; i++) for (let j = i + 1; j < Math.min(n, i + (n < 13 ? n : 3)); j++) { const o = [...now.order], w = [...now.want]; [o[i], o[j]] = [o[j], o[i]]; [w[o[i]], w[o[j]]] = [w[o[j]], w[o[i]]]; if (take(o, w)) better = true; }
      for (let i = 0; i < n; i++) for (const d of [3, -3, 7, -7, 14, -14, 24, -24]) { const w = [...now.want]; w[i] += d; if (take([...now.order].sort((a, b) => w[a] - w[b] || a - b), w)) better = true; }
      for (const d of [2, -2, 5, -5, 9, -9, 15, -15, 24, -24]) if (take(now.order, now.want.map((y) => y + d))) better = true;
    }
    if (!best || now.c < best.now.c - 1e-6) best = { X, now };
    const hit = there.boxes.filter((b) => now.at.some((q, i) => overlap(boxOf(i, q.y), b, 0.6)));
    if (!hit.length) break;
    X = Math.max(...hit.map((b) => b[2])) + 3;
  }
  return { X: best.X, notes: best.now.at.map((q) => ({ y: q.y, tip: q.way.a, elbow: q.way.b })), cost: best.now.c };
}
