// touch_plan.js - where a touch probe can go on a piece that is clamped, and where it can't: what part_measures.js (sizes of the finished part) and
// find_piece.js (where a piece sits after it was clamped) are both made of. No page and no machine here (tested with node --test).
//
// The piece is known as heights seen from above, as its cuts have left it: what is still uncut stands in them. Clamps and jaws are boxes beside them.
// Lengths are inches in the program's coordinates; Z of the tip is that of its lowest point. part_probe.py in the service makes the moves, each of them
// one that ends where something is touched.
//
// A touch: {x, y, z: the tip goes down there, axis: 'X' | 'Y' | 'Z', sign: which way it then goes, to: where the surface should be, gap: from so far
//   before it the quick touch begins, allow: so far past it is the end}. With axis Z it goes down at x, y, and z is where the quick touch begins.

/** over: above all that is known, on the ways across; room: beside and below the tip on its ways; body: the probe above its stem is so wide (radius);
 *  gap, allow: as above, for a finished part; near: the first touch is made so near to its place, at most; down: from at most so high */
export const HOW = { over: 0.2, room: 0.03, body: 0.8, gap: 0.1, allow: 0.06, near: 0.4, down: 0.5 };

/** Heights to ask. map: {lo, span, w, h, z, bottom}: the piece as it is cut (next_stage.js's piece(), makeProgram()'s heights);
 *  boxes: [{x0, y0, x1, y1, top, what: 'a clamp'}] */
export function metalOf(map, boxes = []) {
  const { lo, span, w, h, z, bottom } = map, cx = span[0] / w, cy = span[1] / h;
  /** the highest metal over a rectangle; -Infinity: nothing there */
  const over = (x0, y0, x1, y1) => {
    let top = -Infinity;
    const i0 = Math.max(0, Math.floor((x0 - lo[0]) / cx)), i1 = Math.min(w - 1, Math.floor((x1 - lo[0]) / cx)), j0 = Math.max(0, Math.floor((y0 - lo[1]) / cy)), j1 = Math.min(h - 1, Math.floor((y1 - lo[1]) / cy));
    for (let j = j0; j <= j1; j++) for (let i = i0, c = j * w + i0; i <= i1; i++, c++) if (z[c] > top) top = z[c];
    return top <= bottom + 1e-3 ? -Infinity : top;
  };
  /** is it level there, at this height? */
  const level = (x, y, e, at) => {
    for (const [a, b] of [[0, 0], [-e, -e], [e, -e], [-e, e], [e, e]]) { const i = Math.floor((x + a - lo[0]) / cx), j = Math.floor((y + b - lo[1]) / cy); if (i < 0 || j < 0 || i >= w || j >= h || Math.abs(z[j * w + i] - at) > 0.006) return false; }
    return true;
  };
  const boxOver = (x0, y0, x1, y1) => boxes.filter((b) => b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0).reduce((a, b) => (a && a.top >= b.top ? a : b), null);
  let top = -Infinity;
  for (const v of z) if (v > top) top = v;
  return { over, level, boxOver, cell: Math.max(cx, cy), bottom, top, high: Math.max(top, ...boxes.map((b) => b.top)) + HOW.over, min: [lo[0], lo[1]], max: [lo[0] + span[0], lo[1] + span[1]] };
}
/** May the tip be anywhere with its middle in this rectangle, its end at z? '' or what is against it: 'metal', 'stem', 'low', or a box's name.
 *  tip: {r, stem}; but: [axis, from, to]: along this axis only what is between counts: beyond it is the wall that is to be touched */
export function against(m, tip, [x0, y0, x1, y1], z, but = null) {
  const g = tip.r + HOW.room, q = [x0 - g, y0 - g, x1 + g, y1 + g];
  if (but) { const a = but[0]; q[a] = Math.max(q[a], but[1]); q[a + 2] = Math.min(q[a + 2], but[2]); }
  if (z < m.bottom + HOW.room) return 'low';
  if (q[2] > q[0] && q[3] > q[1] && m.over(...q) > z - HOW.room) return 'metal';
  const b = m.boxOver(x0 - g, y0 - g, x1 + g, y1 + g);
  if (b && b.top > z - HOW.room) return b.what;
  const wide = [x0 - HOW.body, y0 - HOW.body, x1 + HOW.body, y1 + HOW.body], c = m.boxOver(...wide);
  return Math.max(m.over(...wide), c ? c.top : -Infinity) > z + tip.stem ? 'stem' : '';
}
/** the place of a flat face that has the most room round it: {x, y, r: so much}, or {why}. at: places on it [[x, y]]; z: how high it is */
export function roomiest(m, tip, at, z, most = 0.5) {
  if (!at.length) return { why: 'metal' };
  const mid = [0, 1].map((a) => at.reduce((n, p) => n + p[a], 0) / at.length), near = [...at].sort((p, q) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) - Math.hypot(q[0] - mid[0], q[1] - mid[1]));
  const least = tip.r + HOW.room;
  let why = 'metal';
  for (const r of [most, 0.35, 0.25, 0.18, least].filter((v) => v >= least)) for (const [x, y] of near) {
    // (it is cut there, flat under the ball's end, and nothing round it is higher)
    if (!m.level(x, y, Math.min(0.02, tip.r / 2), z) || m.over(x - r, y - r, x + r, y + r) > z + 0.006) continue;
    const no = against(m, tip, [x, y, x, y], z + 2 * HOW.room);
    if (!no) return { x, y, r };
    why = no;
  }
  return { why };
}
/** what is against a touch, in words. show(inches) -> text */
export const whyNot = (no, show, tip) => ({ metal: 'metal still stands in the way', low: 'it would go below the block', stem: `the stem is too short, ${show(tip.stem)}`, narrow: `no room for the tip, ${show(2 * tip.r)}`, shallow: 'too shallow: the middle of the tip has to get below the edge',
  round: 'it is not round all the way where the tip gets to', none: 'no place on it is free' }[no] || `${no} is in the way`);

/** A plan worked out for a part that lies `at` = [x, y] from where the program has it (the first of several): map and boxes seen from the part, and the plan put back */
export const seenFrom = (map, boxes, [x, y]) => ({ map: { ...map, lo: [map.lo[0] - x, map.lo[1] - y, map.lo[2]] }, boxes: boxes.map((b) => ({ ...b, x0: b.x0 - x, x1: b.x1 - x, y0: b.y0 - y, y1: b.y1 - y })) });
export function putAt(plan, [x, y]) {
  const item = (q) => ({ ...q, at: [q.at[0] + x, q.at[1] + y], touches: q.touches.map((t) => ({ ...t, x: t.x + x, y: t.y + y, to: t.to + { X: x, Y: y, Z: 0 }[t.axis] })), ...(q.more ? { more: q.more.map(item) } : {}) });
  return plan.why ? plan : { ...plan, first: { ...plan.first, x: plan.first.x + x, y: plan.first.y + y }, items: plan.items.map(item) };
}

/** in an order that saves way: always the nearest next. at(item) -> [x, y] */
export function inOrder(items, from, at) {
  const left = [...items], out = [], far = (q, p) => Math.hypot(at(q)[0] - p[0], at(q)[1] - p[1]);
  for (let p = from; left.length;) {
    let k = 0;
    left.forEach((q, i) => { if (far(q, p) < far(left[k], p) - 1e-9) k = i; });
    p = at(left[k]);
    out.push(...left.splice(k, 1));
  }
  return out;
}
/** how long that takes, minutes. how: the numbers of part_probe.py: {over, go, fast, slow}, inches a minute */
export function minutesFor(plan, items, how) {
  let t = 0.3 / how.fast + 0.1 / how.slow, p = [plan.first.x, plan.first.y];
  for (const q of items) for (const s of q.touches) {
    const way = s.axis === 'Z' ? 0 : Math.max(0, Math.abs(s.to - (s.axis === 'X' ? s.x : s.y)) - s.gap);
    t += (Math.abs(s.x - p[0]) + Math.abs(s.y - p[1])) / how.go + 2 * (plan.high - s.z) / how.go + 2 * way / how.go + 2 * s.gap / how.fast + 0.12 / how.slow + 0.02;
    p = [s.x, s.y];
  }
  return t;
}
/** what the service is asked to do (part_probe.py). what: 'part' | 'piece' */
export const orderFor = (what, plan, items) => ({ what, first: plan.first, high: plan.high, items: items.map(({ id, kind, name, touches }) => ({ id, kind, name, touches })) });
