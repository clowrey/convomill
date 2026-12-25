// part_bore_groove.js - grooves round the wall of a bore, as a circlip needs one: circlip_groove() in the part's Python. The part has them in its shape, so that they are seen and the
// check of the cut looks for them. The planner sees the bore without them (withoutGrooves(): no other side gets to them, and the bore is one hole), and cuts them last with a key seat
// cutter: down the middle of the bore, out to the wall along a quarter circle, once round, a bite at a time, back to the middle, and only then up. No page here (test_bore_groove.mjs).
// Lengths are inches in the setup's program coordinates, those of res in the script's unit.
import { skinOf } from '../holes/part_holes.js';
import { pen } from '../pockets/part_pockets.js';
import { neckOf } from '../tools/part_reach.js';
import { headOf } from './part_undercut.js';

const FREE = 0.004, NEAR = 2e-4;          // between the cutter's neck and the bore's edge; the same size or place
const plain = new WeakMap();
/** The same part with plain bores where it has such grooves: the groove's wall stands where the bore's does, and its two flat rings are gone */
export function withoutGrooves(res) {
  if (!res || !(res.grooves || []).length || res.filled) return res;
  if (plain.has(res)) return plain.get(res);
  const near = NEAR * (res.units === 'mm' ? 25.4 : 1), faces = [];
  let [v0, t0] = [0, 0];
  const across = (g, p) => { const a = 'XYZ'.indexOf(g.face[1]), d = [0, 1, 2].map((i) => (i === a ? 0 : p[i] - g.at[i])); return { r: Math.hypot(...d), d, a, h: (g.at[a] - p[a]) * (g.face[0] === '-' ? -1 : 1) }; };
  for (const f of res.faces) {
    const verts = res.verts.slice(3 * v0, 3 * (v0 + f.v)), tris = res.tris.slice(3 * t0, 3 * (t0 + f.t)), pts = Array.from({ length: f.v }, (_q, i) => [verts[3 * i], verts[3 * i + 1], verts[3 * i + 2]]), g = res.grooves.find((q) => pts.length && pts.every((p) => { const c = across(q, p); return c.h > -near && c.h < q.wide + near && c.r > q.bore / 2 - near && c.r < q.dia / 2 + near; }));
    v0 += f.v;
    t0 += f.t;
    if (!g) { faces.push({ f, verts, tris, at: Infinity }); continue; }
    // (its wall moved in; a ring has no width then)
    if (f.type !== 'CYLINDER' || Math.abs(f.radius - g.dia / 2) > near) { if (f.type === 'CYLINDER') faces.push({ f, verts, tris, at: Infinity }); continue; }
    pts.forEach((p, i) => { const { r, d } = across(g, p), by = g.bore / 2 / r; for (let k = 0; k < 3; k += 1) if (k !== 'XYZ'.indexOf(g.face[1])) verts[3 * i + k] = g.at[k] + d[k] * by; });
    faces.push({ f: { ...f, radius: g.bore / 2 }, verts, tris, g });
  }
  // (the bore is one wall again when its pieces come one under the other)
  const out = [], done = new Set(), axis = (g, q) => q.f.type === 'CYLINDER' && q.f.hole && Math.abs(q.f.radius - g.bore / 2) < near && across(g, q.verts.slice(0, 3)).r < g.bore / 2 + near && across(g, q.verts.slice(0, 3)).r > g.bore / 2 - near, high = (g, q) => { let m = Infinity; for (let i = 0; i < q.verts.length; i += 3) m = Math.min(m, across(g, q.verts.slice(i, i + 3)).h); return m; };
  for (const q of faces) {
    if (done.has(q)) continue;
    const g = res.grooves.find((c) => axis(c, q)), run = g ? faces.filter((c) => !done.has(c) && axis(g, c)).sort((a, b) => high(g, a) - high(g, b)) : [q];
    for (const c of run) { done.add(c); out.push(c); }
  }
  // (a worker's part has its points in arrays of numbers of one kind: they stay such)
  const joined = (key) => { const all = out.map((q) => q[key]); if (Array.isArray(res[key])) return all.flat(); const to = new res[key].constructor(all.reduce((n, q) => n + q.length, 0)); let i = 0; for (const q of all) { to.set(q, i); i += q.length; } return to; };
  const got = { ...res, faces: out.map((q) => q.f), verts: joined('verts'), tris: joined('tris'), filled: true };
  plain.set(res, got);
  return got;
}

const text3 = (v) => v.toFixed(3);
/** a setup's grooves: [{x, y, top, floor, R: the groove's radius, B: the bore's, wide, key: the name of its cut}] */
export function boreGrooves(res, setup) {
  const all = (res.grooves || []).filter((g) => g.face === setup.face);
  if (!all.length) return [];
  const { put, k } = skinOf(res, setup);
  return all.map((g) => { const [x, y, z] = put(g.at), q = { x, y, top: z, floor: z - g.wide * k, R: g.dia / 2 * k, B: g.bore / 2 * k, wide: g.wide * k }; return { ...q, key: `clip ${text3(2 * q.R)} ${text3(q.wide)} ${text3(-q.top)}` }; });
}
/** The cuts for a setup's grooves, those of one size together, as undercutCuts() of part_undercut.js gives its own; o: the same as there */
export function boreGrooveCuts(res, setup, o) {
  const out = [], groups = new Map(), { size } = o;
  for (const q of boreGrooves(res, setup)) { if (!groups.has(q.key)) groups.set(q.key, []); groups.get(q.key).push(q); }
  for (const [key, list] of groups) {
    const [q] = list, { floor } = q, over = q.R - q.B, c = { kind: 'under', key, title: `GROOVE ⌀${size(2 * q.R)} × ${size(q.wide)} IN A BORE`, use: 'undercut', tool: null, choices: [], at: list.map((p) => ({ x: p.x, y: p.y, from: o.top + 0.1, z: floor })), error: '', notes: [], edge: 0.5, area: 0, neck: 0, late: false };
    out.push(c);
    const heads = new Map();
    for (const t of o.table.filter((r) => r.use === 'undercut' && (!o.barred(key, r) || (o.over[key] || {}).tool === r.tool))) { const h = headOf(t); if (h && !h.alpha && h.H <= q.wide + 6e-4 && h.R <= q.B - 0.01 && h.R - h.rn >= over + FREE && Math.ceil((q.wide - 0.003) / h.H) <= 8) heads.set(t, h); }
    const times = (t) => Math.max(1, Math.ceil((q.wide - 0.003) / heads.get(t).H)), bites = (t) => Math.max(1, Math.ceil(over / o.bite(t) - 1e-6)), area = (t) => Math.max(1e-3, over / bites(t) * Math.min(q.wide, heads.get(t).H));
    const minutes = (t) => list.length * times(t) * bites(t) * 2 * Math.PI * q.R / o.feed(t, 'undercut', area(t)) + o.change(t);
    c.choices = [...heads.keys()].sort((a, b) => minutes(a) - minutes(b) || a.diameter - b.diameter);
    if (!c.choices.length) { c.error = `It needs a key seat cutter with a head ${size(q.wide)} high or less and at most ${size(2 * q.B - 0.02)} wide, that stands out ${size(over + FREE)} or more all round its neck: there is none in the tool table`; continue; }
    const own = o.over[key] && c.choices.find((t) => t.tool === o.over[key].tool), t = own || c.choices[0], h = heads.get(t), n = times(t);
    c.tool = t;
    c.edge = t.diameter;
    c.area = area(t);
    if (o.skipped(key)) continue;
    if (list.some((p) => o.low(p.x, p.y, h.R) > floor + 1e-3)) { c.error = 'The bore round it is not cut before it, or not as deep'; continue; }
    const zs = Array.from({ length: n }, (_v, i) => (n === 1 ? floor : q.top - h.H - (q.wide - h.H) * i / (n - 1)));
    c.at = list.map((p) => ({ x: p.x, y: p.y, from: o.top + 0.1, z: floor, path: wayRound(p, h, zs, bites(t), o), head: { H: h.H, alpha: 0 } }));
    const up = o.top - floor, words = o.mm ? `${Math.ceil(up * 254 - 1e-6) / 10} mm` : `${Math.ceil(up * 100 - 1e-4) / 100}`;
    if (up - h.H > 5e-3 && !neckOf(t).neck) { c.neck = up - h.H; c.notes.push(`T${t.tool}'s neck must be ${size(up - h.H)} long or more, ${words} from its end to its shank`); }
    if (n > 1) c.notes.push(`its head is thinner than the groove is wide: ${n} times, one under the other`);
    c.notes.push('it goes down the middle of the bore, once round, and back to the middle before it comes up');
  }
  return out;
}
/** down the middle, out along a quarter circle, all the way round and off again, a bite deeper each time; always back in the middle before it goes up or down */
function wayRound({ x, y, R, B }, h, zs, n, { top, clear, against }) {
  const path = [], go = pen(path), m = against ? -1 : 1;
  go.over(x, y);
  go.up(top + 0.1);
  zs.forEach((z, i) => {
    if (i) go.down(z); else go.up(z);          // (nothing is in the bore any more: it is held against that before)
    for (let b = 1; b <= n; b += 1) {
      const r = B + (R - B) * b / n - h.R, a = Math.min(r * 0.5, 0.1);
      go.line(x + r - a, y - m * a, '');
      go.along({ cx: x + r - a, cy: y, r: a, a0: -m * Math.PI / 2, sw: m * Math.PI / 2 }, 'down');
      go.along({ cx: x, cy: y, r, a0: 0, sw: 2 * m * Math.PI }, '');
      go.along({ cx: x + r - a, cy: y, r: a, a0: 0, sw: m * Math.PI / 2 }, '');
      go.line(x, y, '');
    }
  });
  go.up(clear);
  return path;
}
