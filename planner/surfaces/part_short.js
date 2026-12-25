// part_short.js - a ball's way over a face in as few pieces as the face allows. A pass that says every flat bit of the measured
// face again makes a program too long to be used. Here one straight piece, or one arc that climbs or falls as it goes round, stands
// for as many of them as it can while it keeps to a band round the part: hardly deeper than the ball may lie there, no higher over
// it than a share of the ridge that stays between two passes anyway, and no further to the side than a small part of the way to the
// next pass. Every piece is looked at on the part itself, all along it.
// Lengths are inches. No page here.
import { hypot } from '../length.js';

const DEEP = 2e-4;                 // so far into the part it may come between its points: less than the passes did when they said each of them
const HAIR = 4e-4;                 // how exactly the part is measured (HAIR in part_surface.js)
const SIDE = 0.08;                 // of the way from one pass to the next: so far to the side
const HIGH = 0.55;                 // of the ridge between two passes: so far over the part
const LOOK = 0.01;                 // how close together a piece is looked at
const TAU = 2 * Math.PI;

/** the band for a ball of radius R where the ridge between two passes is cusp */
export const bandOf = (R, cusp) => ({ deep: DEEP, hair: HAIR, high: Math.max(2e-4, Math.min(0.0015, HIGH * cusp)), side: SIDE * Math.sqrt(8 * R * cusp) });
/** between two passes: the metal there is gone, or goes with the passes beside it */
export const linkBand = { deep: DEEP, hair: HAIR, high: 0.004, side: 1e-6 };

/**
 * pts: [[x, y, z]], a way over the part that shows its shape
 * o: {drop(x, y, R) -> {z, nz}: part_surface.js's, R: the ball's radius, low: it never goes lower, deep, hair, high, side: bandOf()'s}
 * -> [{x, y, z, sure} | {x, y, z, sure, cx, cy, r, a0, sw}]: the pieces one after the other, each from where the one before it ended, the
 *    first one from pts[0]; sure: it was looked at all along (else it is what the way itself said there)
 */
export function piecesOf(pts, o) {
  const N = pts.length, { R, drop } = o;
  if (N < 3) return pts.slice(1).map(([x, y, z]) => ({ x, y, z }));
  // how high the part lets the ball down there, and the band round that. (On a steep side a hair to the side is much in height)
  let [L, H] = [0, 0];
  let steep = false;
  const band = (x, y) => {
    const d = drop(x, y, R), z = Math.max(d.z, o.low), n = Math.max(0.15, d.nz);
    steep = d.nz < 0.5; H = z + o.high / n; L = z - o.deep / n;
    // (at the foot of an upright side the ball is on the floor as well, and down is straight into that: what a ball so much smaller still finds)
    if (n < 0.7) L = Math.max(L, drop(x, y, R - o.deep).z - o.deep);
    L = Math.max(o.low, L);
    return z;
  };
  // the part is measured on flat pieces: a hair of that does not hold the ball up in a hollow of its own size or on an upright side
  const lower = (x, y) => Math.max(o.low, drop(x, y, R - o.hair).z - o.hair);
  const Z = new Float64Array(N), lo = new Float64Array(N), hi = new Float64Array(N), S = new Float64Array(N), under = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = pts[i], t = band(x, y);
    under[i] = (i ? under[i - 1] : 0) + (z < t - 2e-5 ? 1 : 0);          // (so many up to here lie a hair in the part, as it is measured)
    Z[i] = z; lo[i] = Math.min(z, L); hi[i] = Math.max(H, z);
    S[i] = i ? S[i - 1] + hypot(x - pts[i - 1][0], y - pts[i - 1][1]) : 0;
  }
  // (both ends stay where they are)
  for (const i of [0, N - 1]) lo[i] = hi[i] = Z[i];

  // a straight piece from a, at height za, to b: how steep it may be, as [least, most] of its rise; null: it leaves the band
  const straight = (a, za, b) => {
    const [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
    if (l < 1e-6) return null;
    let [p, q, was] = [lo[b] - za, hi[b] - za, 0];
    for (let k = a + 1; k < b; k++) {
      const ex = pts[k][0] - ax, ey = pts[k][1] - ay, t = (ex * dx + ey * dy) / l2;
      if (Math.abs(ex * dy - ey * dx) > o.side * l || t < was - o.side / l || t > 1 + o.side / l) return null;
      if (t > was) was = t;
      if (t < 1e-6) continue;
      p = Math.max(p, (lo[k] - za) / t); q = Math.min(q, (hi[k] - za) / t);
      if (p > q) return null;
    }
    return { p, q, l, at: (t) => [ax + dx * t, ay + dy * t], arc: null };
  };
  // the same along an arc: through both ends, and as near the points between them as one can be
  const round = (a, za, b) => {
    if (b < a + 2) return null;
    const [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, l = hypot(dx, dy);
    if (l < 0.01) return null;
    const ux = dx / l, uy = dy / l;
    // how far it stands off its chord in the middle: as the point there does, then as all of them do
    let h = 0, near = 2;
    for (let k = a + 1; k < b; k++) { const ex = pts[k][0] - ax, ey = pts[k][1] - ay, t = (ex * ux + ey * uy) / l; if (Math.abs(t - 0.5) < near) { near = Math.abs(t - 0.5); const w = 4 * t * (1 - t); if (w > 0.2) h = (ex * uy - ey * ux) / w; } }
    if (near > 0.3) return null;
    const off = (h1, t) => { const r = (l * l / 4 + h1 * h1) / (2 * h1), c = (t - 0.5) * l, q = r * r - c * c; return q > 0 ? h1 - (r - Math.sign(r) * Math.sqrt(q)) : h1; };
    if (Math.abs(h) > 1e-5 && Math.abs(h) < 0.5 * l) {
      let [s, w2] = [0, 0];
      for (let k = a + 1; k < b; k++) { const ex = pts[k][0] - ax, ey = pts[k][1] - ay, t = (ex * ux + ey * uy) / l; if (t <= 0 || t >= 1) continue; const w = 4 * t * (1 - t), long = S[k + 1] - S[k - 1]; s += w * long * ((ex * uy - ey * ux) - off(h, t)); w2 += w * w * long; }
      if (w2) h += s / w2;
    }
    if (Math.abs(h) < 1.5e-4 || Math.abs(h) > 0.45 * l) return null;                 // as good as straight, or more than half round
    const r = (l * l / 4 + h * h) / (2 * Math.abs(h)), side = Math.sign(h), [mx, my] = [ax + dx / 2, ay + dy / 2];
    if (r > 40 || r < 0.004) return null;
    // (it stands off to the right of the way where h is more than nothing: then its middle is on the left of it, and it goes round to the left)
    const cx = mx - side * uy * (r - Math.abs(h)) , cy = my + side * ux * (r - Math.abs(h)), a0 = Math.atan2(ay - cy, ax - cx), sw = side * 2 * Math.asin(Math.min(1, l / 2 / r)), slack = o.side / r;
    let [p, q, was] = [lo[b] - za, hi[b] - za, 0];
    for (let k = a + 1; k < b; k++) {
      const ex = pts[k][0] - cx, ey = pts[k][1] - cy, d = Math.sqrt(ex * ex + ey * ey);
      if (Math.abs(d - r) > o.side) return null;
      let g = Math.atan2(ey, ex) - a0;
      if (g > Math.PI) g -= TAU; else if (g < -Math.PI) g += TAU;
      g *= side;
      if (g < was - slack || g > side * sw + slack) return null;
      if (g > was) was = g;
      const t = g / (side * sw);
      if (t < 1e-6) continue;
      p = Math.max(p, (lo[k] - za) / t); q = Math.min(q, (hi[k] - za) / t);
      if (p > q) return null;
    }
    return { p, q, l: r * Math.abs(sw), at: (t) => [cx + r * Math.cos(a0 + sw * t), cy + r * Math.sin(a0 + sw * t)], arc: { cx, cy, r, a0, sw } };
  };
  // and on the part itself, where it really goes
  const sure = (za, w, a, b) => {
    const hairs = under[b] > (a ? under[a - 1] : 0), n = w.l < 0.003 ? 1 : Math.max(2, Math.ceil(w.l / LOOK));
    for (let k = 1; k < n; k++) {
      const t = k / n, [x, y] = w.at(t);
      band(x, y);
      w.q = Math.min(w.q, (H - za) / t);
      if (w.p > w.q) return null;
      if ((hairs || steep) && (L - za) / t > w.q) L = Math.min(L, lower(x, y));
      w.p = Math.max(w.p, (L - za) / t);
      if (w.p > w.q) return null;
    }
    return w;
  };
  /** the furthest point that one piece gets to */
  const furthest = (a, za, piece, from) => {
    let good = a, way = null, bad = N;
    for (let n = from; ; n *= 2) {
      const b = Math.min(N - 1, a + n), w = b > good ? piece(a, za, b) : null;
      if (w) { good = b; way = w; if (b === N - 1) break; } else { bad = b; break; }
    }
    if (!way) return null;
    while (bad - good > 1) { const b = (good + bad) >> 1, w = piece(a, za, b); if (w) { good = b; way = w; } else bad = b; }
    // (nearly always at once)
    for (let n = 0; way; n++) { if (sure(za, way, a, good)) return { b: good, way }; if (n > 5 || good - a <= from) return null; good = a + Math.max(from, Math.floor((good - a) * 0.75)); way = piece(a, za, good); }
    return null;
  };

  const out = [];
  let a = 0, za = Z[0];
  while (a < N - 1) {
    let best = furthest(a, za, straight, 1);
    // (an arc takes more to say: it has to go well further)
    let far = a + 2;
    if (best) while (far < N && S[far] - S[a] < 1.7 * (S[best.b] - S[a])) far += 1;
    if (far < N) best = furthest(a, za, round, far - a) || best;
    // (from one point to the next, as it was)
    if (!best) best = { b: a + 1, way: { p: Z[a + 1] - za, q: Z[a + 1] - za, arc: null } };
    const { b, way } = best;
    // where it goes on over a hill it is high, through a hollow low: the next piece then gets furthest
    let zb = Z[b];
    if (b < N - 1) {
      const m = Math.max(1, Math.round((b - a) / 2)), i = Math.max(0, b - m), j = Math.min(N - 1, b + m), li = S[b] - S[i], lj = S[j] - S[b];
      const bend = Z[b] - (Z[i] * lj + Z[j] * li) / (li + lj || 1);
      zb = lo[b] + (hi[b] - lo[b]) * Math.max(0, Math.min(1, 0.5 + bend / (o.deep + o.high)));
    }
    zb = Math.max(za + way.p, Math.min(za + way.q, zb));
    out.push({ x: pts[b][0], y: pts[b][1], z: zb, sure: !!way.l, ...(way.arc || {}) });
    a = b; za = zb;
  }
  return out;
}
