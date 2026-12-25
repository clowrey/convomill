// slow_in_time.js - the feeds of a finished way as LinuxCNC's motion needs them, so that it is as slow as it should be where a slower move begins, and does not leave the way where arcs meet.
// No page here. Both were measured on LinuxCNC's own motion (tests/linuxcnc/through_check.py): it only looks ahead as told by G64 P, and that has two weak places.
//
// A bend between two feeds. It slows down before the end of a move only if the next one goes on in exactly the same direction. Where there is a bend between them, however slight, it puts a
// round corner in their place, makes it at the faster of the two feeds, and has slowed down only at its end, inside the slower move: at a bend of 2 degrees 0.09 in behind it. A cutter that comes
// out of the air would go into the metal at its feed for the air. The other way round it is the same: it begins to go faster before the slower move is done.
// Such a corner can take the whole of a short slower move, and begin where the faster one ends; and moves that go straight on at one feed are made one by it first (its G64 also joins lines).
// So the faster move gets its last bit at the slower feed, in two pieces: the last one is there for the round corner, and the one before it is a trace slower still, so that the two stay two.
// Then it goes straight on from the fast part to the slow one, and there LinuxCNC slows down in time. An arc that was cut in two always has a bend there, by the rounding of its numbers: its bit
// is as long as it needs to slow down with half of its acceleration, as it does round corners. After the slower move the faster one has a bit at the slower feed, too.
//
// Which moves are one is LinuxCNC's own matter, too: under G64 it makes one straight line of moves that follow each other at the same feed and lie within P of that line, and an arc as flat as that is two
// straight bits to it (lined()). A bit with the very feed of the slower move would be joined to that, and be gone: so each has a trace less. And a faster move that goes straight on from a slower one
// can be made one with the moves after it, a little askew: a bend again.
//
// An arc that meets the next move at a slight bend, one that turns the same way as it does: a thousandth of a radian is enough, and arcs that were fitted to a curve meet like that. There LinuxCNC
// begins the next move while it still slows down in this one, over about as long a way as it needs to stop, v² / accel, and P does not hold it: the arc is left by up to that way squared / 3 radius.
// A mill that speeds up with 5 in/s² was 0.018 in beside an arc of 0.35 in at 53 in/min, and 0.0014 in at 26. So there it goes only as fast as leaves it within the tolerance.
// Bends of less than SLIGHT, and from WIDE on, it takes well.
//
//   slowInTime(plan, {accel}) changes the paths of plan.cuts; the ways stay the same -> how many bits. accel: how fast the machine speeds up, inches a second each second
//
// Lengths are inches in the setup's program coordinates.
import { SHARES } from '../part_cam.js';
import { wayOf } from './part_load.js';

const MUCH = 1.28;                // times the slower feed: less than that does no harm over so short a way (and 1.3 is a step that the planner makes)
const BIT = 0.015, NEAR = 0.003;  // how long the piece for the corner is; nearer to the bend than this nobody notices
const CALM = 0.05, TRACE = 0.98;  // how long the one before it is at least, and its share of the slower feed
const ROOM = 0.25;                // so long a slower move is not all taken by a corner at its other end
const SAME = 3e-3, WIDE = 0.04;   // so slight a bend between straight moves it takes like none
const SMALL = 0.25;               // an arc of so small a radius is not cut in two: where its halves meet is a bend again, once their numbers are rounded

/** how far a round corner may reach from a bend with this cosine between its two directions, and h the most it may cut the corner short */
export function cornerReach(c, h) { const half = Math.sqrt(Math.max(0, (1 + c) / 2)), turn = Math.acos(Math.max(-1, Math.min(1, c))); return turn < SAME || half < 1e-6 ? 0 : h * half / (1 - half) * Math.tan(turn / 2); }
/** the fastest, inches a minute, at which a slight bend beside an arc of this radius stays within h of the way */
export const bendFeed = (radius, h, accel) => (radius > 0 && Number.isFinite(radius) ? 60 * Math.sqrt(accel * Math.sqrt(3 * h * radius)) : Infinity);

export function slowInTime(plan, { accel = 10 } = {}) {
  let bits = 0;
  if (plan.errors && plan.errors.length) return bits;
  for (const c of plan.cuts) {
    if (c.skip || !(c.feed > 0)) continue;
    for (const p of c.at) for (const key of ['path', 'way']) for (const look of [bends, timely]) if (p[key] && p[key].length > 1 && (c.kind !== 'surface' || p[key].some((m) => m.g > 1))) {          // (passes over a curved face are hundreds of thousands of straight bits, at one feed)
      const made = look(c, p, p[key], plan.clear, accel); if (made) { p[key] = made.path; bits += made.bits; } }
  }
  return bits;
}

/** what both look at: each move's way and feed, and how much it bends after it. h: how far off its way it may be */
function read(c, p, path, clear) {
  const shares = c.light ? c.light.shares : SHARES, F = path.map((m) => (m.g ? c.feed * (shares[m.f] || 1) * (m.s || 1) : 0));
  let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z ?? clear] : [p.x, p.y, clear];
  const ways = path.map((m) => { const from = at, way = wayOf(at, m); at = way.b; return { from, way, long: way.long, radius: m.g > 1 ? Math.hypot(from[0] - m.cx, from[1] - m.cy) : 0, side: m.g > 1 ? (m.g === 3 ? 1 : -1) : 0 }; });
  const dir = (w, end) => { const e = Math.min(0.5, 1e-4 / Math.max(1e-9, w.long)), a = end ? w.way.at(1 - e) : w.from, b = end ? w.way.b : w.way.at(e), d = b.map((v, i) => v - a[i]), l = Math.hypot(...d) || 1; return d.map((v) => v / l); };
  // (from the cross product: a cosine knows nothing of a thousandth)
  const angle = (a, b) => Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
  const turn = (k) => { return angle(dir(ways[k], true), dir(ways[k + 1], false)); };
  let line = null;
  /** how much it bends where the feed changes, as LinuxCNC has the two */
  const bent = (k) => { line ||= lined(path, ways, F, c.close ? 0.0002 : 0.001, dir); return angle(line[k][1], line[k + 1][0]); };
  /** which way it bends, seen from above: 1: to the left */
  const to = (k) => { const a = dir(ways[k], true), b = dir(ways[k + 1], false); return Math.sign(a[0] * b[1] - a[1] * b[0]); };
  return { ways, F, turn, bent, to, h: c.close ? 0.0002 : 0.001, share: (m) => shares[m.f] || 1 };
}

/** the ways it goes in where each move begins and ends, once LinuxCNC has made one line of those that lie within h of one: [first, last] of each move */
function lined(path, ways, F, h, dir) {
  const out = path.map((_m, k) => [dir(ways[k], false), dir(ways[k], true)]);
  let start = null, points = [], first = null, last = null;          // (first, last: the moves that begin and end just there: half of an arc does not)
  const flush = () => {
    if (points.length) {
      const d = points.at(-1).map((v, i) => v - start[i]), l = Math.hypot(...d);
      if (l > 1e-9) { const go = d.map((v) => v / l); if (first !== null) out[first][0] = go; if (last !== null) out[last][1] = go; }
    }
    points = [];
  };
  const fits = (q) => {
    const m = q.map((v, i) => v - start[i]), mm = m.reduce((v, a) => v + a * a, 0);
    return points.length <= 100 && points.every((p) => { const b = p.map((v, i) => v - start[i]), s = mm ? Math.max(0, Math.min(1, b.reduce((v, a, i) => v + a * m[i], 0) / mm)) : 0; return Math.hypot(...b.map((v, i) => v - s * m[i])) <= h; });
  };
  for (let k = 0; k < path.length; k++) {
    const { from, way, long, radius } = ways[k];
    if (k && F[k] !== F[k - 1]) flush();
    if (!F[k] || !(long > 1e-9)) continue;
    if (radius && !(long < 3 * radius && radius * (1 - Math.cos(long / radius / 2)) < h)) { flush(); continue; }
    let begin = from;
    for (const q of radius ? [way.at(0.5), way.b] : [way.b]) {
      if (points.length && !fits(q)) flush();
      if (!points.length) { start = begin; first = begin === from ? k : null; }
      points.push(q); last = q === way.b ? k : null; begin = q;
    }
  }
  flush();
  return out;
}

/** the path with these feeds: now: each move's; head, tail: [how long its first and last bit are, their feeds, and how much of the last one is for the corner; undefined: it is one piece] */
function written(c, path, { ways, F, share }, now, head, tail) {
  const out = [];
  let bits = 0;
  path.forEach((m, i) => {
    const { from, way, long } = ways[i], s = (f) => f / c.feed / share(m), level = Math.abs(way.b[2] - from[2]) < 1e-9, first = head[i] && head[i][1] < now[i] ? head[i] : null, last = tail[i] && tail[i][1] < now[i] ? tail[i] : null;
    if (!first && !last) { if (now[i] !== F[i]) bits += 1; out.push(now[i] === F[i] ? m : { ...m, s: s(now[i]) }); return; }
    const parts = [...(first ? [first] : []), [long - (last ? last[0] : 0), now[i]], ...(last ? (last[2] === undefined ? [[long, last[1]]] : [[long - last[2], TRACE * last[1]], ...(last[2] ? [[long, last[1]]] : [])]) : [])];
    bits += parts.length - 1;
    for (const [to, f] of parts) {
      const end = to >= long - 1e-9, [x, y, z] = end ? way.b : way.at(to / long), q = { ...m, s: s(f) };
      delete q.full;
      if (!end || m.x !== undefined) q.x = x;
      if (!end || m.y !== undefined) q.y = y;
      if (!level) q.z = z;
      out.push(q);
    }
  });
  return bits ? { path: out, bits } : null;
}

/** slower where an arc and the next move meet at a slight bend */
function bends(c, p, path, clear, accel) {
  const o = read(c, p, path, clear), { ways, F } = o, n = path.length, now = F.slice(), head = new Array(n), tail = new Array(n);
  let some = false;
  for (let k = 0; k + 1 < n; k++) {
    if (!F[k] || !F[k + 1] || !(ways[k].radius || ways[k + 1].radius) || !(ways[k].long > 1e-9 && ways[k + 1].long > 1e-9)) continue;
    const slow = Math.min(F[k], F[k + 1]), radius = Math.min(ways[k].radius || Infinity, ways[k + 1].radius || Infinity), most = Math.floor(bendFeed(radius, o.h, accel) * 10) / 10;
    if (slow <= 1.02 * most) continue;
    const turn = o.turn(k), to = o.to(k), far = 0.005 + (most / 60) ** 2 / accel;
    if (turn > WIDE || turn < 5e-5 * accel / (slow / 60) || (to !== ways[k].side && to !== ways[k + 1].side)) continue;
    some = true;
    for (const step of [-1, 1]) for (let j = step < 0 ? k : k + 1, left = far; j >= 0 && j < n && F[j] && left > 1e-6; left -= ways[j].long, j += step) {
      if (ways[j].long > 2.5 * left && !(ways[j].radius > 0 && ways[j].radius < SMALL)) { const q = step < 0 ? tail : head; q[j] = [Math.max(left, (q[j] || [0])[0]), Math.min(most, (q[j] || [0, Infinity])[1])]; break; }
      now[j] = Math.min(now[j], most);
    }
  }
  return some ? written(c, path, o, now, head, tail) : null;
}

/** slow already where the slower of two moves begins, and until it ends */
function timely(c, p, path, clear, accel) {
  const o = read(c, p, path, clear), { ways, F } = o, n = path.length;
  let some = false;
  for (let i = 1; i < n && !some; i++) some = F[i] > 0 && F[i - 1] > 0 && (F[i - 1] > MUCH * F[i] || F[i] > MUCH * F[i - 1]);
  if (!some) return null;
  const now = F.slice(), head = new Array(n), tail = new Array(n);
  /** how much it bends after a move: where the feed changes, as LinuxCNC has it */
  const turn = (k) => (F[k] !== F[k + 1] ? o.bent(k) : o.turn(k));
  /** along one axis, and on along it */
  const straight = (k) => [k, k + 1].every((j) => !ways[j].radius && ways[j].way.b.filter((v, a) => Math.abs(v - ways[j].from[a]) > 1e-9).length === 1) && o.turn(k) < SAME && turn(k) < 1e-6;
  /** how far a round corner between the moves k and k + 1 reaches, if they are long enough: at a sharp one next to nothing */
  const reach = (k) => (straight(k) ? 0 : cornerReach(Math.cos(Math.max(1.1 * SAME, turn(k))), o.h));
  /** the way on which it slows down from one feed to another in a round corner */
  const brake = (from, to) => ((from / 60) ** 2 - (to / 60) ** 2) / accel;
  // the faster moves before a slower one: from the bend back, as far as it takes to slow down
  const before = (i) => {
    const slow = now[i], on = straight(i - 1), corner = on ? 0 : BIT;
    if (on ? ways[i].long >= ROOM : reach(i - 1) <= NEAR) return;
    for (let j = i - 1, far = 0; j >= 0 && now[j] > MUCH * slow; j--) {
      if (ways[j].long > 1e-9 && far && reach(j) <= NEAR && !straight(j)) return;
      const round = ways[j].radius > 0, left = (round ? Math.max(BIT, brake(now[j], slow) + 0.005) : corner + CALM) - far;          // (arcs are not joined: one piece does, and each more would be a bend more)
      if (left <= NEAR) return;
      if (ways[j].long > 1.3 * left + BIT) { tail[j] = [left, Math.min(tail[j] ? tail[j][1] : Infinity, round ? TRACE * slow : slow), ...(round ? [] : [far ? 0 : corner])]; return; }
      now[j] = TRACE * slow; far += ways[j].long;
    }
  };
  // and those after it: until no corner reaches back into it
  const after = (i) => {
    const slow = now[i];
    for (let j = i + 1, far = 0; j < n && now[j] > MUCH * slow; j++) {
      if (ways[j].long > 1e-9 && (reach(j - 1) <= NEAR || Math.min(ways[j - 1].long, ways[j].long) / 2 <= far + NEAR)) return;
      if (ways[j].long > 2.5 * BIT) { head[j] = [BIT, Math.min(head[j] ? head[j][1] : Infinity, TRACE * slow)]; return; }
      now[j] = TRACE * slow; far += ways[j].long;
    }
  };
  for (let i = 1; i < n; i++) if (F[i] > 0 && F[i - 1] > MUCH * F[i]) before(i);
  for (let i = n - 2; i >= 0; i--) if (F[i] > 0 && F[i + 1] > MUCH * F[i]) after(i);
  return written(c, path, o, now, head, tail);
}
