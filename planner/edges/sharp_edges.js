// sharp_edges.js - which sharp edges of a part no holding of its program has on top: only those round what lies on top are broken, and so an edge that stands upright each time stays
// as it is, although the drawing says that all are broken. And whether the underside has some. No page here (test_sharp_edges.mjs).
import { solidOf, dot, dirOf } from '../make-drawings/draw_views.js';
import { inMetal } from '../make-drawings/draw_sizes.js';
import { viewOf } from '../pockets/part_pockets.js';
import { heightsAt } from '../holes/part_holes.js';
import { otherFace } from '../part_geom.js';
import { sharpEdges } from './part_edges.js';

/** part: the built part, faces: the sides that are up in one holding or another ('+Z', ...) -> how many straight outside edges between two flat faces are on top in none of them */
export function neverOnTop(part, faces) {
  const solid = solidOf(part), ups = faces.map((f) => solid.turn(dirOf(f))), seen = new Set();
  for (const e of solid.edges) {
    if (e.k !== 'line' || e.smooth || !e.faces || e.faces.length !== 2) continue;
    const [f, g] = e.faces.map((k) => solid.faces[k]);
    if (!f || !g || !f.n || !g.n || ups.some((u) => dot(u, f.n) > 1 - 1e-6 || dot(u, g.n) > 1 - 1e-6)) continue;
    // an outside edge: beside it, under the one face and out of the other, is air. One between slanted faces is no corner that somebody breaks
    if (![f, g].every((q) => q.n.some((v) => Math.abs(v) > 1 - 1e-6)) || inMetal(solid, e.a.map((v, i) => (v + e.b[i]) / 2 + 0.004 * (f.n[i] - g.n[i]) + 1.3e-4 * Math.abs(e.b[i] - e.a[i])))) continue;
    const way = e.b.map((v, i) => v - e.a[i]), long = Math.hypot(...way);
    if (long < 0.03) continue;
    // (cut in pieces it is still one)
    const d = way.map((v) => v / long), at = dot(e.a, d);
    seen.add(e.a.map((v, i) => (v - at * d[i]).toFixed(3)).join(' ') + d.map((v) => Math.abs(v).toFixed(3)).join(' '));
  }
  return seen.size;
}
/** ... in words, '' when there are none */
export const sharpWords = (n) => (n ? `${n} edge${n > 1 ? 's' : ''} of it ${n > 1 ? 'are' : 'is'} never on top and stay${n > 1 ? '' : 's'} sharp: break ${n > 1 ? 'them' : 'it'} with a file` : '');

/** Are all sharp edges of this part to be broken (part.broken), and has its underside some, as it lies for this setup? They are on top only when it is turned over */
export function sharpUnder(part, setup) {
  if (!(part.broken > 0)) return false;
  const back = { name: 'under', face: otherFace(setup.face), origin: 'corner' }, v = viewOf({ ...part, setups: [setup, back] }, back), wide = part.broken / (part.units === 'mm' ? 25.4 : 1);
  return sharpEdges(v, wide, (x, y) => { const z = heightsAt(v.tri, x, y); return z.length ? Math.max(...z) : -Infinity; }).length > 0;
}
export const UNDER_SHARP = 'The edges of its underside stay sharp: break them with a file';
