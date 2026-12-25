// tip_walk.mjs - for tests: walks the ways of a probing plan (planner/touch-probe/touch_plan.js) with a ball and its stem over the piece's heights, cell by cell, without
// anything of the planner's own arithmetic. -> [what it ran into]. Where a touch is meant to come is no fault, everything before it is.
export function walk(map, tip, plan, items) {
  const { lo, span, w, h, z, bottom } = map, cx = span[0] / w, cy = span[1] / h, r = tip.d / 2, bad = [];
  /** does the ball with its end at (x, y, e) touch metal, or its stem or body? */
  const hits = (x, y, e) => {
    const R = Math.max(r, 0.75);
    for (let j = Math.max(0, Math.floor((y - R - lo[1]) / cy)); j <= Math.min(h - 1, Math.floor((y + R - lo[1]) / cy)); j++) for (let i = Math.max(0, Math.floor((x - R - lo[0]) / cx)); i <= Math.min(w - 1, Math.floor((x + R - lo[0]) / cx)); i++) {
      const top = z[j * w + i], d = Math.hypot(lo[0] + (i + 0.5) * cx - x, lo[1] + (j + 0.5) * cy - y);
      if (top <= bottom + 1e-3) continue;
      if (d < r && top > e + r - Math.sqrt(r * r - d * d)) return true;
      if (d < 0.75 && top > e + tip.stem + 1e-6) return true;               // the probe above its stem
    }
    return false;
  };
  for (const q of items) for (const t of q.touches) {
    const a = 'XYZ'.indexOf(t.axis), say = (what) => bad.push(`${q.what || q.id}: ${what} at X${t.x.toFixed(3)} Y${t.y.toFixed(3)} Z${t.z.toFixed(3)}`);
    for (let e = plan.high; e > t.z; e -= 0.04) if (hits(t.x, t.y, e)) { say(`down at ${e.toFixed(2)}`); break; }
    if (hits(t.x, t.y, t.z)) say('at the bottom of its way down');
    if (t.z < bottom) say('below the block');
    const p = [t.x, t.y, t.z], end = a === 2 ? t.to : t.to - t.sign * r, spare = 1.5 * Math.max(cx, cy) + 0.002;
    for (; t.sign * (end - p[a]) > spare; p[a] += t.sign * 0.01) if (hits(...p)) { say(`on the way ${t.axis}${t.sign > 0 ? '+' : '-'}, ${Math.abs(end - p[a]).toFixed(3)} too early`); break; }
    // and there is something to touch
    p[a] = end + t.sign * (a === 2 ? 0.01 : 0.02 + 1.5 * Math.max(cx, cy));
    if (!hits(...p)) say(`nothing to touch, ${t.axis}`);
  }
  return bad;
}
