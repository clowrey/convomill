// length.js - how long two or three numbers at right angles are: what Math.hypot() says, to its last bit (as Chrome and node have it), in a quarter of the time. The planner asks
// for hundreds of millions of them. In every browser it is the same number then, too. No page here.
const { abs, sqrt, hypot: slow } = Math;
export function hypot(a, b) {
  a = abs(a); b = abs(b);
  const m = a > b ? a : b;
  if (!(m > 0 && m < Infinity)) return slow(a, b);
  const p = a / m, q = b / m, s = p * p, t = q * q, u = s + t;
  return sqrt(u) * m;
}
/** the same of three: what is lost in adding up the first two is given to the third */
export function hypot3(a, b, c) {
  a = abs(a); b = abs(b); c = abs(c);
  let m = a > b ? a : b;
  if (c > m) m = c;
  if (!(m > 0 && m < Infinity)) return slow(a, b, c);
  const p = a / m, q = b / m, r = c / m, s = p * p, t = q * q, u = s + t;
  return sqrt(u + (r * r - ((u - s) - t))) * m;
}
