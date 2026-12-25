// part_bull.js - which cutters go over a curved face: the balls that were found for it, or an end mill with round corners among them.
// Along the heights of a face such a cutter leaves the ridge of a ball as big as its corner, and gets as far into the corner between
// a slope and a floor. But it is a wide, stiff cutter with a quick feed, where that ball would be a needle with a slow one. So the
// biggest ball goes over the face, the round-cornered end mill along what that leaves at its foot, and a small ball only where neither
// gets. It is taken when the whole of it is done sooner, tool changes counted, and never when more would stay than after the balls.
// Lengths are inches. No page here.
import { levelAll, stretchOf } from './part_surface.js';

/** the radius that a cutter's corner has: a ball's is all of it */
export const cornerOf = (t) => (t.use === 'bull' ? t.profile.corner_radius : t.diameter / 2);
/** how far from its axis it is flat */
export const flatOf = (t) => t.diameter / 2 - cornerOf(t);
/** the part as this cutter feels it: drop: dropper() in part_surface.js */
export const dropOf = (drop, t) => { const a = flatOf(t); if (!a) return drop; drop.rings ||= new Map(); const k = a.toFixed(6); if (!drop.rings.has(k)) drop.rings.set(k, drop.ring(a)); return drop.rings.get(k); };
/** the end mills with round corners that may go over a face: one of each size */
export const bullsOf = (table) => { const seen = new Set(); return table.filter((t) => { if (t.use !== 'bull' || !t.profile || !(t.profile.corner_radius > 0.004) || flatOf(t) < 0.01 || t.diameter > 1.01) return false; const k = `${t.diameter} ${t.profile.corner_radius}`; if (seen.has(k)) return false; seen.add(k); return true; }); };

/**
 * r: a region, least: {ways: the balls found for it, the last one gets as far as any, time}, bulls: bullsOf(), balls: those that may go before,
 * left(t): the share of it that a cutter doesn't get to, exactly(t): the same, looked at in ten times as many places: a few inside corners are soon missed, inside(t, before, long): minutes, with having it, over what the one before leaves (null: over all of it), its way so many times as long as the lines on the face, clear(t): its shank stays off the part
 * seen(ways, minutes): each that was looked at
 * -> least, or a quicker one
 */
export function withBull(r, least, bulls, balls, { left, exactly, inside, clear, seen = null }) {
  const last = least.ways[least.ways.length - 1];
  if (!bulls.length || !last || !levelAll(r)) return least;
  const long = (t) => stretchOf(r, cornerOf(t), flatOf(t)), far = left(last), alone = inside(last, null, long(last));
  let best = { ways: least.ways, time: total(least.ways) };
  const now = best.time;
  function total(ways) { return ways.reduce((n, t, k) => n + inside(t, k ? ways[k - 1] : null, long(t)), 0); }
  const look = (ways) => { const time = total(ways), end = ways[ways.length - 1]; if (time < 0.9 * now - 0.05 && time < best.time - 1e-6 && (end === last || exactly(end) <= exactly(last) + 1e-9)) best = { ways, time }; if (seen) seen(ways, time); };
  for (const b of bulls) {
    if (inside(b, null, long(b)) > 40 * alone || left(b) > 0.6 || !clear(b)) continue;
    // as far as the last ball or not at all; else that one still goes after it, into the corners where it has no room
    const ends = [...(left(b) <= far + 1e-9 ? [[b]] : []), ...(cornerOf(last) < 0.8 * cornerOf(b) ? [[b, last]] : [])];
    for (const end of ends) {
      look(end);
      for (const a of balls) if (cornerOf(a) > 1.3 * cornerOf(b) && left(a) < 0.7) look([a, ...end]);
    }
  }
  return best.ways === least.ways ? least : best;
}
