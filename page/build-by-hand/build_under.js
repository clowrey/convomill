// build_under.js - what lies under the pointer when a part is put together by hand (Build in the big window), and so what a press there will do: make a shape or the plate another size, move the
// shape, or move the view. Nothing here knows a page: the window (next_build_big.js) says where things are seen, and the picture (build_picture.js) lights up what is said here. Tests: test_build_under.mjs.
//   under(r, how)            {do: 'size' | 'move' | 'view' | 'none', i: the shape, -1: the plate, id: the grip or the side, cursor: the pointer's form, at: from where a pull at a grip is counted}
//   arrowOf(dx, dy)          the two-way arrow for a direction on the screen
//   sidesOf(r, i)            what can be taken all along: [{id, lines: [[place, ..]], turn: which way it goes in degrees, null: outward from `mid`, wide: how far it is to the other side}]
//   seenGrips(r, i, px, big) the grips that are there at this size of the picture
import { area, away, boxOf } from './build_design.js';
import { bodyOf, depthOf, figuresOf, grips, rims } from './build_hands.js';

/** in pixels: how big a grip is drawn, how near it is met, and a side from outside and from inside */
export const MOUSE = { big: 9, reach: 9, out: 6, in: 5 }, FINGER = { big: 14, reach: 20, out: 12, in: 7 };
const SMALL = 40, DOT = 2.4;           // a shape that is smaller than so many pixels has its grips beside it; one that is smaller than so many grips has only one for each way

/** The grips that are there at this size of the picture: a small shape has only some of them, and beside it, or there would be no place to take the shape itself. Those of the plate as long as it is not in the way.
 *  held: the one that is being pulled, which stays however small the shape gets */
export function seenGrips(r, i, px, big = 9, held = '') {
  const it = i >= 0 ? r.shapes[i] : null, plate = grips(r, -1).map((g) => ({ ...g, i: -1 }));
  if (!it) return plate;
  const all = grips(r, i).map((g) => ({ ...g, i })), wide = (...ids) => { const [p, q] = ids.map((id) => all.find((g) => g.id === id)); return p && q ? Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1]) / px : Infinity; };
  const long = Math.min(wide('e', 'w'), wide('a', 'b')), high = wide('n', 's'), few = Math.min(long, high) < 4.4 * big, off = 0.9 * big * px, round = it.s.kind === 'hole' || it.s.form === 'round';
  const beside = (g) => ({ ...g, at: [g.at[0] + off * Math.cos(g.turn * Math.PI / 180), g.at[1] + off * Math.sin(g.turn * Math.PI / 180)] });
  // (which way a side's grip goes outward: grips() says it for both of them alike)
  const outward = (g) => (/^[wsa]$/.test(g.id) ? { ...beside({ ...g, turn: g.turn + 180 }), turn: g.turn } : beside(g));
  return [...plate, ...all.filter((g) => !few || g.id === held || it.s.kind === 'text' || !/^(ne|nw|sw|se)$/.test(g.id)).flatMap((g) => {
    if (!/^[enwsab]$/.test(g.id)) return [g];
    const own = /^[ns]$/.test(g.id) ? high : long;
    if (g.id !== held && own < DOT * big && (/^[wsa]$/.test(g.id) || (round && g.id === 'n'))) return [];
    return [own < SMALL ? outward(g) : g];
  })];
}

const unit = (deg) => [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)], put = (c, u, x, y) => [c[0] + u[0] * x - u[1] * y, c[1] + u[1] * x + u[0] * y];
export function sidesOf(r, i) {
  const P = r.plate, it = i >= 0 ? r.shapes[i] : null, out = [], add = (id, a, b, turn, wide) => out.push({ id, lines: [[a, b]], turn, wide });
  if (!P) return out;
  if (i < 0) { if (!P.round) { add('e', [P.right, P.front], [P.right, P.back], 0, P.L); add('n', [P.left, P.back], [P.right, P.back], 90, P.W); } return out; }
  const f = it && figuresOf(it)[0];
  if (!f || f.free || it.made || it.kind === 'text') return out;
  const { s, v } = it, has = new Map(grips(r, i).map((g) => [g.id, g]));
  if (s.kind === 'step') {
    const b = boxOf(f), [x0, y0, x1, y1] = [Math.max(b[0], P.left), Math.max(b[1], P.front), Math.min(b[2], P.right), Math.min(b[3], P.back)];
    for (const id of ['x', 'y']) if (has.has(id)) { const [x, y] = has.get(id).at; if (id === 'x') add(id, [x, y0], [x, y1], 0, x1 - x0); else add(id, [x0, y], [x1, y], 90, y1 - y0); }
  } else if (s.kind === 'vee') for (const id of ['n', 's']) { const [x, y] = has.get(id).at; if (s.way === 'y') add(id, [x, P.front], [x, P.back], 0, v.w); else add(id, [P.left, y], [P.right, y], 90, v.w); }
  else if (s.kind === 'slot') {
    const u = unit(v.angle || 0), l = Math.max(0, v.w / 2 - v.h / 2), h = v.h / 2;
    for (const [id, q] of [['n', 1], ['s', -1]]) add(id, put(f.at, u, -l, q * h), put(f.at, u, l, q * h), (v.angle || 0) + 90, v.h);
    for (const [id, q] of [['b', 1], ['a', -1]]) out.push({ id, lines: [Array.from({ length: 13 }, (_v, k) => { const a = (k - 6) * Math.PI / 12; return put(f.at, u, q * (l + h * Math.cos(a)), h * Math.sin(a)); })], turn: v.angle || 0, wide: v.w });
  } else if (f.d) { if (has.has('e')) out.push({ id: 'rim', lines: s.kind === 'ring' ? rims(it).slice(0, 1) : rims(it), turn: null, wide: f.d, mids: figuresOf(it).map((q) => q.at) }); }
  else if (s.kind === 'pocket' || s.kind === 'pad') {
    const x = f.w / 2, y = f.h / 2, k = Math.min(f.r || 0, x, y), [cx, cy] = f.at;
    for (const q of [1, -1]) { add(q > 0 ? 'e' : 'w', [cx + q * x, cy - y + k], [cx + q * x, cy + y - k], 0, f.w); add(q > 0 ? 'n' : 's', [cx - x + k, cy + q * y], [cx + x - k, cy + q * y], 90, f.h); }
    // (a round corner is taken where it is seen, not only where the sides would meet)
    if (k > 0) for (const [id, p, q, turn] of [['ne', 1, 1, 45], ['nw', -1, 1, 135], ['sw', -1, -1, 45], ['se', 1, -1, 135]]) out.push({ id, lines: [Array.from({ length: 9 }, (_v, n) => { const a = n * Math.PI / 16; return [cx + p * (x - k + k * Math.cos(a)), cy + q * (y - k + k * Math.sin(a))]; })], turn, wide: Math.min(f.w, f.h) });
  }
  return out;
}

/** as pointers are called: 0 degrees is to the right, and the screen counts downward */
export const arrowOf = (dx, dy) => ['ew-resize', 'nesw-resize', 'ns-resize', 'nwse-resize'][((Math.round(Math.atan2(-dy, dx) * 4 / Math.PI) % 4) + 4) % 4];
const HAND = { view: 'grab', move: 'move', none: 'default' }, says = (what, i = -1) => ({ do: what, i, id: '', cursor: HAND[what] });
/** how near a pixel is to a line of pixels: {d, k: at which piece, t: how far along it} */
function nearTo(line, [x, y]) {
  let best = { d: Infinity, k: 0, t: 0 };
  for (let k = 0; k + 1 < line.length; k += 1) {
    const [a, b] = [line[k], line[k + 1]], u = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((x - a[0]) * u[0] + (y - a[1]) * u[1]) / (u[0] ** 2 + u[1] ** 2 || 1))), d = Math.hypot(a[0] + t * u[0] - x, a[1] + t * u[1] - y);
    if (d < best.d) best = { d, k, t };
  }
  return best;
}
/** What a press would do. at: the pointer, in pixels; place(p, down): where a place of the plan is seen; spot(down): the place under the pointer, that deep; px: how long a pixel is; picked: the picked shape;
 *  met: the shape that is right under the pointer, near: the same or one just beside it, -1: none; solid: in 3D, where only the picked shape is moved and elsewhere the view turns; above: the plate is seen from above */
export function under(r, { at, place, spot, px, picked = -1, met = -1, near = met, touch = false, solid = false, above = true }) {
  const P = r.plate, S = touch ? FINGER : MOUSE;
  if (!P) return says('none');
  const far = (p, d) => { const q = place(p, d); return Math.hypot(q[0] - at[0], q[1] - at[1]); }, deep = (i) => (i < 0 ? 0 : depthOf(r.shapes[i])), size = (i) => { const f = figuresOf(r.shapes[i])[0]; return f ? area(f) : Infinity; };
  const arrow = (p, turn, down) => { const u = unit(turn), l = 12 * px, [a, b] = [-1, 1].map((q) => place([p[0] + q * l * u[0], p[1] + q * l * u[1]], down)); return arrowOf(b[0] - a[0], b[1] - a[1]); };
  const sized = (i, id, from, turn) => ({ do: 'size', i, id, cursor: arrow(from, turn, deep(i)), at: from });
  /** the nearest one of these grips; right in the middle of a shape it is the shape that is meant */
  const taken = (list, i) => {
    const it = i >= 0 ? r.shapes[i] : null, body = it && it.kind !== 'step' && bodyOf(it), mid = body ? far(body.at, deep(i)) : Infinity;
    let best = null, least = S.reach;
    for (const g of list) { const d = far(g.at, deep(g.i)); if (d < least && (g.i < 0 || d < mid)) { best = g; least = d; } }
    // (one that stands beside a small shape is counted from where it belongs)
    return best && sized(best.i, best.id, grips(r, best.i).find((g) => g.id === best.id).at, best.turn);
  };
  let hit = taken(seenGrips(r, picked, px, S.big), picked);
  if (hit) return hit;
  // the shapes that are not picked, the smallest first: with a finger they are picked before their grips can be seen. What lies under a smaller one, or behind a pad, is not taken here
  const hides = (i) => met >= 0 && met !== i && (size(met) < size(i) || (solid && r.shapes[met].kind === 'pad' && away(r.shapes[met].fig, figuresOf(r.shapes[i])[0].at) > 0));
  const close = (it) => { const p = spot(depthOf(it)); return !!p && figuresOf(it).some((f) => away(f, p) < (solid ? 100 : 20) * px); };
  const others = touch || !above ? [] : r.shapes.filter((it) => it.i !== picked && !hides(it.i) && figuresOf(it).length && close(it)).map((it) => it.i).sort((a, b) => size(a) - size(b));
  for (const i of others) { hit = taken(seenGrips(r, i, px, S.big).filter((g) => g.i >= 0), i); if (hit) return hit; }
  // the plate's right and upper edge, all along: from outside always, further in where no shape lies
  const p = spot(0), n = (touch ? 12 : 6) * px;
  if (p && !P.round) {
    const right = Math.abs(p[0] - P.right) < n && p[1] > P.front && p[1] < P.back + n, upper = Math.abs(p[1] - P.back) < n && p[0] > P.left && p[0] < P.right + n;
    if ((right || upper) && (p[0] > P.right - n / 2 || p[1] > P.back - n / 2 || met < 0)) { const id = right && upper ? 'ne' : right ? 'e' : 'n', g = grips(r, -1).find((q) => q.id === id); return sized(-1, id, g.at, g.turn); }
  }
  // the sides of the shapes
  for (const i of [...(picked >= 0 && !hides(picked) ? [picked] : []), ...others]) {
    const list = sidesOf(r, i), down = deep(i);
    // (a dot has only its grip: right beside it the shape is meant)
    if (!list.length || Math.max(...list.map((q) => q.wide)) / px < DOT * S.big) continue;
    let best = null;
    for (const q of list) q.lines.forEach((line, c) => { const w = nearTo(line.map((k) => place(k, down)), at); if (w.d < (met === i ? (q.wide / px < SMALL ? 1 : S.in) : S.out) && (!best || w.d < best.w.d)) best = { q, c, w, line }; });
    if (!best) continue;
    const { q, c, w, line } = best;
    if (q.turn !== null) return sized(i, q.id, grips(r, i).find((g) => g.id === q.id).at, q.turn);
    // a round one goes outward from its middle; of several holes that grow together the first one is counted
    const e = [0, 1].map((k) => line[w.k][k] + (line[w.k + 1][k] - line[w.k][k]) * w.t), m = q.mids[c], turn = Math.atan2(e[1] - m[1], e[0] - m[0]) * 180 / Math.PI, u = unit(turn);
    return { ...sized(i, q.id, e, turn), at: [0, 1].map((k) => q.mids[0][k] + u[k] * q.wide / 2) };
  }
  const i = met >= 0 ? met : near;
  if (i < 0) return says('view');
  if (solid && i !== picked) return says('view', i);
  // (a step lies at its edge: wherever it is pulled, it gets wider or narrower)
  if (r.shapes[i].kind === 'step') { const g = grips(r, i).at(-1); if (g) return sized(i, g.id, g.at, g.turn); }
  return says('move', i);
}
/** what is lit for it, as lines of the plan: the side that would be pulled, or the shape that would be moved */
export function litLines(r, hit) {
  const it = hit.i >= 0 ? r.shapes[hit.i] : null;
  if (hit.do === 'move' || (hit.do === 'view' && it)) return it ? rims(it) : [];
  if (hit.do !== 'size') return [];
  const all = sidesOf(r, hit.i);
  return (all.find((q) => q.id === hit.id || (q.id === 'rim' && /^[enws]$/.test(hit.id))) || { lines: [] }).lines;
}
