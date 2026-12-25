// draw_pick.js - a size that somebody adds to a drawing: which edge lies under the finger, and what lies between two of them. No page here (tested with node --test).
// Lengths of the part are inches, places on the paper millimetres, as in draw_layout.js.
import { VIEWS, viewOf } from './draw_views.js';

const MM = 25.4, NEAR = 4e-4, axisOf = (d) => d.findIndex((v) => Math.abs(v) > 0.999), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const PLAIN = Object.keys(VIEWS).filter((k) => k !== 'iso');

/** The edge nearest to a place on the paper, no further than reach (mm) from it: {view, edge: a line or an arc in the view's own lengths, paper: a point on it}, or null */
export function pickAt(solid, d, at, reach = 3) {
  let best = null;
  for (const b of d.blocks) {
    if (!PLAIN.includes(b.name)) continue;
    const seen = viewOf(solid, b.name), M = MM * d.scale, p = [(at[0] - b.at[0]) / M + seen.box[0], (at[1] - b.at[1]) / M + seen.box[1]];
    for (const edge of seen.lines) {
      if (edge.k === 'poly') continue;
      let q;
      if (edge.k === 'line') { const v = [edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]], t = Math.max(0, Math.min(1, ((p[0] - edge.a[0]) * v[0] + (p[1] - edge.a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2))); q = [edge.a[0] + t * v[0], edge.a[1] + t * v[1]]; } else {
        let t = Math.atan2(p[1] - edge.c[1], p[0] - edge.c[0]);
        while (t < edge.a0 - 1e-9) t += 2 * Math.PI;
        if (t > edge.a1 + 1e-9) t = t - edge.a1 < edge.a0 + 2 * Math.PI - t ? edge.a1 : edge.a0;
        q = [edge.c[0] + edge.r * Math.cos(t), edge.c[1] + edge.r * Math.sin(t)];
      }
      const off = far(p, q) * M + (edge.hidden ? 0.4 : 0);
      if (off <= reach && (!best || off < best.off)) best = { off, view: b.name, edge, paper: [(q[0] - seen.box[0]) * M + b.at[0], (q[1] - seen.box[1]) * M + b.at[1]] };
    }
  }
  return best;
}
/** the same edge? */
export const sameEdge = (p, q) => p.view === q.view && p.edge.k === q.edge.k && (p.edge.k === 'line' ? far(p.edge.a, q.edge.a) + far(p.edge.b, q.edge.b) < NEAR : far(p.edge.c, q.edge.c) < NEAR && Math.abs(p.edge.r - q.edge.r) < NEAR && Math.abs(p.edge.a0 - q.edge.a0) < 1e-6);

const upright = (e) => Math.abs(e.a[0] - e.b[0]) < NEAR, level = (e) => Math.abs(e.a[1] - e.b[1]) < NEAR;
/** where an edge lies along one direction of its view (0: to the right, 1: up): {at, from: where along the other one}, or null: it lies at no one place */
function placeOf(e, k) {
  if (e.k === 'arc') return { at: e.c[k], from: [e.c[1 - k], e.c[1 - k]] };
  return (k ? level(e) : upright(e)) ? { at: e.a[k], from: [e.a[1 - k], e.b[1 - k]].sort((a, b) => a - b) } : null;
}
/**
 * The size between two edges, or of one that was picked twice: {size: as draw_sizes.js has them, without an id} or {why}. o: {items: the sizes that are there, so that none is given twice}
 */
export function sizeBetween(p, q, o = {}) {
  if (p.view !== q.view) return { why: 'Both edges have to be in the same view' };
  const view = VIEWS[p.view], axes = [axisOf(view.u), axisOf(view.v)], way = [view.u[axes[0]], view.v[axes[1]]], [e, f] = [p.edge, q.edge];
  const dist = (k, a, b, ao, bo) => {
    const side = (t) => t.map((v) => v * way[1 - k]).sort((x, y) => x - y), [from, to] = way[k] > 0 ? [a, b] : [-a, -b], size = { kind: 'dist', view: p.view, axis: axes[k], a: Math.min(from, to) || 0, b: Math.max(from, to) || 0, oa: from <= to ? side(ao) : side(bo), ob: from <= to ? side(bo) : side(ao) };
    if (size.b - size.a < NEAR) return { why: 'They lie in one line: there is nothing between them' };
    if ((o.items || []).some((x) => x.kind === 'dist' && x.axis === size.axis && Math.abs(x.a - size.a) < NEAR && Math.abs(x.b - size.b) < NEAR)) return { why: 'That size is on the drawing already' };
    return { size };
  };
  if (sameEdge(p, q)) {
    if (e.k === 'arc') {
      const c = [0, 0, 0], full = e.a1 - e.a0 > 2 * Math.PI - 1e-6, m = (e.a0 + e.a1) / 2, turn = [0, 0, 0];
      axes.forEach((a, k) => { c[a] = e.c[k] * way[k]; turn[a] = [Math.cos(m), Math.sin(m)][k] * way[k]; });
      return { size: { kind: 'note', of: 'radius', view: p.view, full, r: e.r, at: [{ p: c, r: e.r, ...(full ? {} : { turn }) }] } };
    }
    if (level(e)) return dist(0, e.a[0], e.b[0], [e.a[1], e.a[1]], [e.a[1], e.a[1]]);
    if (upright(e)) return dist(1, e.a[1], e.b[1], [e.a[0], e.a[0]], [e.a[0], e.a[0]]);
    return { why: 'This edge is slanted: pick the two edges or circles it goes between' };
  }
  const both = [0, 1].map((k) => { const a = placeOf(e, k), b = placeOf(f, k); return a && b ? { k, a, b, wide: Math.abs(a.at - b.at) } : null; }).filter((x) => x && x.wide > NEAR).sort((x, y) => y.wide - x.wide);
  if (!both.length) return { why: e.k === 'line' && f.k === 'line' ? 'They do not run the same way, across or up. Pick two that do, or a circle' : 'There is no straight distance between these two' };
  const { k, a, b } = both[0];
  return dist(k, a.at, b.at, a.from, b.from);
}
