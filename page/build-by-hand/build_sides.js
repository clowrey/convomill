// build_sides.js - the six sides of a part that is put together in Build. Each is drawn as somebody sees it who looks at it: X goes to the right and Y up, from its own lower left corner.
// Here is how long and high each side is, where a place on it lies on the part, how far what was cut from another side has taken the metal away under a place, and what of the others is
// seen faintly on a side. What is on a side, and what can't be: build_design.js. No page here (tested with node --test: test_build_sides.mjs).
//   sideOf(s)                       which side a shape is on; a form keeps nothing of it for the top, as older ones know no other
//   flatSides(form)                 the sides that something can be put on: a round part, or one with an outline, has only its top and its bottom
//   sizeOf(on, block)               [how long, how high, how deep] a side of a block [x, y, z] is
//   onPart(P, p, down)              a place of a side (P: look()'s plate) as a place of the part, whose left front corner at the top is 0, 0, 0; fromPart(P, m): the other way round
//   leftBy(cut, P, p, z)            how deep the metal begins at a place of the side P, whose first z are gone, when `cut` was cut from another side
//   piecesLeft(P, cuts)             how many pieces are left when all of that is cut out
//   seenFrom(cut, P)                that cut as lines on the side P: {pts, box, at}
export const SIX = [['top', 'Top'], ['bottom', 'Bottom'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right']];
/** on the part, for each side: where its X goes, its Y, and what it looks to. As LOOKS of planner/python/mill.py has them */
export const SEEN = { top: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], bottom: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], front: [[1, 0, 0], [0, 0, 1], [0, -1, 0]], back: [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], left: [[0, -1, 0], [0, 0, 1], [-1, 0, 0]], right: [[0, 1, 0], [0, 0, 1], [1, 0, 0]] };
export const sideOf = (s) => (s && Object.hasOwn(SEEN, s.on || '') ? s.on : 'top');
export const sideName = (on) => (SIX.find(([q]) => q === on) || SIX[0])[1];
export const flatSides = (form) => SIX.map(([q]) => q).filter((q) => (form.plate.form || 'rect') === 'rect' || /^(top|bottom)$/.test(q));
export const sizeOf = (on, [L, W, T]) => ({ front: [L, T, W], back: [L, T, W], left: [W, T, L], right: [W, T, L] }[on] || [L, W, T]);
/** the names of these three in the script, and what its lower and its upper edge is */
export const NAMES = { top: ['length', 'width', 'thickness'], bottom: ['length', 'width', 'thickness'], front: ['length', 'thickness', 'width'], back: ['length', 'thickness', 'width'], left: ['width', 'thickness', 'length'], right: ['width', 'thickness', 'length'] };
export const EDGES = { top: ['front', 'back'], bottom: ['back', 'front'] };
/** a place along a step, as one says it on this side: a step's `where` always counts from the side's own lower left */
export const edgeWord = (on, where) => where.replace(/front|back/, (q) => (EDGES[on] || ['bottom', 'top'])[q === 'front' ? 0 : 1]);

const corners = new WeakMap();
/** where the lower left corner of a side is on the part (asked for thousands of places, so it is kept) */
function cornerOf(P) {
  let c = corners.get(P);
  if (!c) { const [r, u, n] = SEEN[P.on], [L, W, T] = P.block, lo = [0, 0, -T], hi = [L, W, 0]; corners.set(P, c = lo.map((v, a) => (r[a] + u[a] > 0 || n[a] < 0 ? v : hi[a]))); }
  return c;
}
export function onPart(P, [x, y], down = 0) {
  const [r, u, n] = SEEN[P.on], c = cornerOf(P);
  return c.map((v, a) => v + r[a] * (x - P.left) + u[a] * (y - P.front) - n[a] * down);
}
export function fromPart(P, m) {
  const [r, u, n] = SEEN[P.on], c = cornerOf(P), d = m.map((v, a) => v - c[a]), dot = (q) => q[0] * d[0] + q[1] * d[1] + q[2] * d[2];
  return [dot(r) + P.left, dot(u) + P.front, -dot(n)];
}
/** a direction, the same */
export const wayOn = (on, d) => { const [r, u, n] = SEEN[on], dot = (q) => q[0] * d[0] + q[1] * d[1] + q[2] * d[2]; return [dot(r), dot(u), dot(n)]; };

// ------------------------------------------------------------------ what is cut from another side. cut: {it, P: the side it is cut from, box: the room it takes there [x0, y0, x1, y1], from, to: how deep,
// far(x, y, down): how far a place is from it, less than 0: in it}
export const farFrom = (cut, m) => cut.far(...fromPart(cut.P, m));
export function leftBy(cut, P, p, z, hair) {
  const d = (t) => farFrom(cut, onPart(P, p, t));
  if (d(z + hair) > -hair / 10) return z;
  let a = z + hair, b = P.T;
  for (let n = 1; n <= 48; n += 1) { const t = z + hair + (P.T - z - hair) * n / 48; if (d(t) >= 0) { b = t; break; } a = t; }
  if (d(b) < 0) return P.T;
  for (let n = 0; n < 40; n += 1) { const t = (a + b) / 2; if (d(t) < 0) a = t; else b = t; }
  return +((a + b) / 2).toFixed(6);
}
/** the room of a cut on the part: [x0, y0, z0, x1, y1, z1] */
export function roomOf({ P, box: [x0, y0, x1, y1], from, to }) {
  const pts = [[x0, y0], [x1, y1]].flatMap((p) => [from, Math.min(to, P.T)].map((d) => onPart(P, p, d)));
  return [0, 1, 2].map((a) => Math.min(...pts.map((p) => p[a]))).concat([0, 1, 2].map((a) => Math.max(...pts.map((p) => p[a]))));
}
export function seenFrom(cut, P, edge) {
  const across = cut.P.on !== P.on && Math.abs(wayOn(P.on, SEEN[cut.P.on][2])[2]) < 0.5, q = roomOf(cut), a = fromPart(P, q.slice(0, 3)), b = fromPart(P, q.slice(3)), hold = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const box = [hold(Math.min(a[0], b[0]), P.left, P.right), hold(Math.min(a[1], b[1]), P.front, P.back), hold(Math.max(a[0], b[0]), P.left, P.right), hold(Math.max(a[1], b[1]), P.front, P.back)];
  const pts = across ? [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]] : edge.map((p) => fromPart(P, onPart(cut.P, p)).slice(0, 2)).map((p) => [hold(p[0], P.left, P.right), hold(p[1], P.front, P.back)]);
  // (how deep it goes there is no place where something catches)
  const deep = across ? SEEN[P.on].findIndex((d) => Math.abs(d.reduce((sum, v, n) => sum + v * SEEN[cut.P.on][2][n], 0)) > 0.5) : -1;
  return { pts, box, across, at: [0, 1].map((n) => (n === deep ? NaN : (box[n] + box[n + 2]) / 2)) };
}
/** Counted in cells, `cells` along the longest side of the part; when that says more than one, once more in cells half as big: a thin wall can be thinner than a cell */
export function piecesLeft(P, cuts, cells = 44) {
  const [L, W, T] = P.block, c = Math.max(L, W, T) / cells, [nx, ny, nz] = [L, W, T].map((v) => Math.max(1, Math.round(v / c))), on = new Uint8Array(nx * ny * nz), rooms = cuts.map(roomOf);
  let n = 0;
  for (let l = 0, q = 0; l < nz; l += 1) for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1, q += 1) {
    const m = [(i + 0.5) * L / nx, (j + 0.5) * W / ny, -(l + 0.5) * T / nz];
    if (!cuts.some((o, a) => m.every((v, b) => v > rooms[a][b] && v < rooms[a][b + 3]) && farFrom(o, m) < 0)) on[q] = 1;
  }
  for (let first = 0; first < on.length; first += 1) {
    if (!on[first]) continue;
    const todo = [first];
    let some = 0;
    for (on[first] = 0; todo.length;) {
      const q = todo.pop(), i = q % nx, j = Math.floor(q / nx) % ny;
      some += 1;
      for (const [by, ok] of [[1, i < nx - 1], [-1, i > 0], [nx, j < ny - 1], [-nx, j > 0], [nx * ny, q + nx * ny < on.length], [-nx * ny, q >= nx * ny]]) if (ok && on[q + by]) { on[q + by] = 0; todo.push(q + by); }
    }
    if (some > 2) n += 1;
  }
  return n > 1 && cells < 80 ? piecesLeft(P, cuts, 2 * cells) : n;
}
/** what is said of the plate, on another side than its top: there it is the part, and its thickness how much metal there is behind the side */
export function wordsOn(on, text, unit) {
  if (on === 'top') return text;
  const name = `${sideName(on).toLowerCase()}${on === 'bottom' ? '' : ' side'}`, s = text.replace(/the edge of the plate/g, `the edge of the ${name}`).replace(/beside the plate/g, `beside the ${name}`);
  return (on === 'bottom' ? s : s.replace(/The plate is only ([\d.]+) thick( here)?/g, `There is only $1 ${unit} of metal behind it`).replace(/the bottom/g, 'the other side').replace(/a thicker plate/g, 'a bigger part').replace(/make the plate thinner instead/g, 'make the part smaller instead')).replace(/the plate/g, 'the part').replace(/The plate/g, 'The part');
}
