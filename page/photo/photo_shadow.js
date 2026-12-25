// photo_shadow.js - the shadow that a part throws on its sheet, told from the part itself (photo_edges.js asks; tested with node --test: test_photo_shadow.mjs). Under one lamp the shadow's edge is often sharper and stronger
// than the part's own beside it: then the outline comes out too big on that side, and every hole too small. But a shadow is the part's edge once more, all of it moved the same way by the same distance. So:
//   castOf(chains, g, w, h, {far, wall})   which way and how far, [x, y] in pixels; null: there is none that is plain to see
//   lit(chains, g, w, h, cast, wall)       the chains without those of their points that are the shadow's edge and not the part's: what is left of each, in pieces;
//                                         head, tail: that end was cut off here, and goes on some way further
// chains: {list, gx, gy, m, lo} of photo_edges.js, g: the picture they were found in. wall: {n, k}: a thick part's face lies nearer to the camera than the sheet does (photo_edges.js, lifted()).
const unit = (f, w, p) => { const i = Math.floor(p[1]) * w + Math.floor(p[0]), l = f.m[i] || 1; return [f.gx[i] / l, f.gy[i] / l]; };
/** every edge point's direction, also written into the pixels beside it */
function near(f, w, h, list) {
  const x = new Float32Array(w * h), y = new Float32Array(w * h);
  for (const c of list) for (const p of c.pts) { const u = unit(f, w, p), i0 = Math.floor(p[0]), j0 = Math.floor(p[1]); for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const q = (j0 + j) * w + i0 + i; if ((!i && !j) || !(x[q] || y[q])) { x[q] = u[0]; y[q] = u[1]; } } }
  return { x, y };
}
const bright = (g, w, h, x, y) => g[Math.max(0, Math.min(h - 1, Math.floor(y))) * w + Math.max(0, Math.min(w - 1, Math.floor(x)))];
/** where on the part's face lies what threw this point of the sheet's shadow, but for the cast */
const over = (p, wall) => (wall ? [(p[0] - wall.n[0] * wall.k) / (1 - wall.k), (p[1] - wall.n[1] * wall.k) / (1 - wall.k)] : p);
const level = (g) => { const some = []; for (let i = 0; i < g.length; i += 37) some.push(g[i]); some.sort((a, b) => a - b); return some[Math.floor(0.85 * some.length)] || 0; };
/** (an edge is not its own shadow: over a thick part's upper rim it would meet itself) */
const own = (p, x, y) => Math.abs(x + 0.5 - p[0]) < 3 && Math.abs(y + 0.5 - p[1]) < 3;
const BESIDE = 4, LEAST = 3.4;          // so far beside an edge its brightness is asked; and so far apart, across, the two edges have to lie

export function castOf(f, g, w, h, { far = 20, wall = null, within = () => true } = {}) {
  const list = f.list.filter((c) => c.pts.length > 11), all = list.flatMap((c) => c.pts).filter(within), strong = (p) => f.m[Math.floor(p[1]) * w + Math.floor(p[0])], most = all.map(strong).sort((a, b) => a - b)[Math.floor(0.9 * all.length)];
  // (the shadow's edge against the sheet is one of the strong ones; the grain of the paper is not)
  const some = all.filter((p) => strong(p) > 0.3 * most), step = Math.max(1, Math.ceil(some.length / 1500)), pts = some.filter((_p, i) => i % step === 0);
  if (pts.length < 60) return null;
  const at = near(f, w, h, list), paper = level(g), R = Math.ceil(far), W = 2 * R + 1, votes = new Float32Array(W * W);
  for (const p of pts) {
    const u = unit(f, w, p), q = over(p, wall);
    // (brighter on the side its gradient goes to: there the sheet is, and the shadow went that way)
    if (bright(g, w, h, p[0] + BESIDE * u[0], p[1] + BESIDE * u[1]) < 0.72 * paper) continue;
    for (let b = -R; b <= R; b += 1) for (let a = -R; a <= R; a += 1) {
      const across = a * u[0] + b * u[1];
      if (across < LEAST || a * a + b * b > R * R) continue;
      const x = Math.floor(q[0] - a), y = Math.floor(q[1] - b);
      if (x < 3 || y < 3 || x > w - 4 || y > h - 4 || own(p, x, y)) continue;
      const i = y * w + x;
      if (Math.abs(at.x[i] * u[0] + at.y[i] * u[1]) > 0.96) votes[(b + R) * W + a + R] += 1;
    }
  }
  let best = 0, k = -1;
  // (a shadow that is thrown further is softer at its edge: its votes lie further apart)
  const sum = (i) => { const a = i % W, b = Math.floor(i / W), r = Math.max(1, Math.round(0.045 * Math.hypot(a - R, b - R))); let s = 0, k1 = 0; for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) if (a + x >= 0 && a + x < W && b + y >= 0 && b + y < W) { s += votes[i + y * W + x]; k1 += 1; } return s / Math.sqrt(Math.max(1, k1)); };
  for (let i = 0; i < votes.length; i += 1) { const v = sum(i); if (v > best) { best = v; k = i; } }
  if (k < 0) return null;
  // a chamfer is a second edge, too, but on all sides: then the other way round there are as many
  if (best < Math.max(25, 0.09 * pts.length) || sum(votes.length - 1 - k) > 0.5 * best) return null;
  let [x, y, n] = [0, 0, 0];
  for (let b = -2; b <= 2; b += 1) for (let a = -2; a <= 2; a += 1) { const i = k + b * W + a, v = votes[i] || 0; if (v > 0.6 * best) { x += v * (i % W - R); y += v * (Math.floor(i / W) - R); n += v; } }
  return n ? [x / n, y / n] : [k % W - R, Math.floor(k / W) - R];
}

export function lit(f, g, w, h, cast, wall = null) {
  const at = near(f, w, h, f.list.filter((c) => c.pts.length > 7)), paper = level(g), long = Math.hypot(...cast), give = 1 + 0.12 * long, out = [], met = new Map();
  /** is this point the shadow's edge: the sheet beyond it, and on the part's side, where it was thrown from, an edge that goes the same way */
  const thrown = (p) => {
    const u = unit(f, w, p), across = cast[0] * u[0] + cast[1] * u[1];
    if (across < 2.6 || bright(g, w, h, p[0] + BESIDE * u[0], p[1] + BESIDE * u[1]) < 0.72 * paper) return false;
    const q = over(p, wall);
    for (let e = -give; e <= give; e += 1) {
      if (across + e < 2.2) continue;
      const x = Math.floor(q[0] - cast[0] - e * u[0]), y = Math.floor(q[1] - cast[1] - e * u[1]), i = y * w + x;
      if (!own(p, x, y) && x > 2 && y > 2 && x < w - 3 && y < h - 3 && Math.abs(at.x[i] * u[0] + at.y[i] * u[1]) > 0.93) { for (const o of [0, 1, -1, w, -w]) met.set(i + o, u); return true; }
    }
    return false;
  };
  for (const c of f.list) {
    const n = c.pts.length, is = c.pts.map(thrown), R = 5;
    let some = 0;
    // (as most of those beside it say: a scratch in the metal is no shadow's edge)
    const who = (i) => (c.closed ? (i + n) % n : i), gone = is.map((_v, i) => { let on = 0, of = 0; for (let j = -R; j <= R; j += 1) { const v = is[who(i + j)]; if (v !== undefined) { of += 1; if (v) on += 1; } } if (on > 0.5 * of) { some += 1; return true; } return false; });
    if (!some) { out.push(c); continue; }
    // from the first one that is gone on, so that nothing is cut where a closed one begins
    const from = c.closed ? gone.indexOf(true) : 0;
    let run = [];
    // (where the two edges part, the last bit still leans to the shadow: it goes, too)
    const end = (first, last) => { const k = run.length > 40 ? 8 : 0, pts1 = run.slice(first ? 0 : k, last || !k ? undefined : -k); if (pts1.length > 6) out.push({ pts: pts1, closed: false, strong: c.strong, head: !first, tail: !last }); run = []; };
    let begun = !c.closed && !gone[0];
    for (let i = 0; i < n; i += 1) { const j = (from + i) % n; if (gone[j]) { end(begun, false); begun = false; } else run.push(c.pts[j]); }
    end(begun, !c.closed);
  }
  // Metal that is brighter than its shadow: there the edge goes from dark to bright the other way than it does round the rest of the part, and its chain runs the other way, too. It is turned round, so that it fits on
  for (const c of out) {
    if (c.closed) continue;
    let [same, other] = [0, 0];
    for (const p of c.pts) { const v = met.get(Math.floor(p[1]) * w + Math.floor(p[0])); if (v) { const u = unit(f, w, p); if (u[0] * v[0] + u[1] * v[1] > 0) same += 1; else other += 1; } }
    if (other > same && other > 0.3 * c.pts.length) { c.pts.reverse(); [c.head, c.tail] = [c.tail, c.head]; }
  }
  return { ...f, list: out };
}
