// photo_work.js - what is reckoned with a photo's pixels, beside the page: finding the sheet, drawing the picture anew as seen from above, finding edges. It keeps the picture that was opened last.
// photo_worker.js runs it as a worker; without one the page runs it itself. Messages: {do: 'open' | 'snap' | 'flat', no, ...}; answers go to tell({no, ...}, [what is handed over]).
import { fromRaster, flatten, inRaster, rasterFor, toPlan } from './photo_flat.js';
import { findSheet, findShapes, greyOf, holds, measured } from './photo_edges.js';

export function createPhotoWork(tell) {
  let pic = null, grey = null;
  return (m) => {
    if (m.do === 'open') {
      pic = { w: m.w, h: m.h, data: new Uint8ClampedArray(m.data) };
      grey = greyOf(pic.data, pic.w, pic.h);
      tell({ no: m.no, sheet: m.look === false ? null : findSheet(grey, pic.w, pic.h) });
    } else if (m.do === 'snap') tell({ no: m.no, sheet: pic ? measured(grey, pic.w, pic.h, m.quad, m.reach) : null });
    else if (m.do === 'flat' && pic) {
      const from = Date.now(), r = rasterFor(m.map, m.most), data = flatten(m.map, pic.data, r), g = greyOf(data, r.w, r.h), seen = new Uint8Array(r.w * r.h);
      for (let i = 0; i < seen.length; i += 1) seen[i] = data[4 * i + 3] ? 1 : 0;
      tell({ no: m.no, raster: r, data: data.buffer }, [data.buffer]);
      const at = (p) => inRaster(r, p), wall = m.thick > 0 && m.map.high > 4 * m.thick ? { n: at(m.map.under), k: m.thick / m.map.high } : null;
      const sheet = m.quad ? m.quad.map((p) => at(toPlan(m.map, p))) : null, got = findShapes(g, r.w, r.h, { seen, wall, far: Math.max(6, Math.min(40, r.s * (3 + (m.thick || 0)))), pen: Math.max(3, 1.1 * r.s), cast: Math.max(10, Math.min(80, r.s * (3 + 1.6 * (m.thick || 0)))), without: sheet ? [sheet] : [] }).filter((q) => !sheet || q.pts.filter((p) => holds(sheet, p)).length > 0.5 * q.pts.length || holds(q.pts, sheet[0]) || holds(q.pts, sheet[2]));             // (what lies beside the sheet is the bench)
      tell({ no: m.no, ms: Date.now() - from, found: got.map((q) => inPlan(q, r)) });
    } else tell({ no: m.no, none: true });
  };
}
/** what was found in the raster in the plan's millimetres; Y goes up there, so that arcs bulge to the other side */
export function inPlan(q, r) {
  const p = (v) => fromRaster(r, v), out = { id: q.id, kind: q.kind, inside: q.inside, whole: q.whole, off: q.off / r.s, area: q.area / r.s / r.s, pts: q.pts.map(p) };
  if (q.kind === 'round') return { ...out, c: p(q.c), r: q.r / r.s };
  return { ...out, nodes: q.nodes.map((n) => { const [x, y] = p([n.x, n.y]); return { x, y, r: n.r / r.s, b: n.b ? -n.b : 0 }; }), ...(q.rect ? { rect: { at: p(q.rect.at), w: q.rect.w / r.s, h: q.rect.h / r.s, r: q.rect.r / r.s, angle: -q.rect.angle } } : {}) };
}
